// "What is this linked to?" for a blocked delete, and the Super Admin's "delete these too" (v1.169).
//
// A contact, property or lease that other records point at cannot simply be deleted: the database keeps those links.
// inspect() lists every linked record by name with a link and says what deleting it would do. forceDelete() is for the
// workspace Super Admin only and removes the record together with what is linked to it, in one transaction:
//   * Money is reversed or refused, never just dropped. Confirmed rent payments are voided first (their journals are
//     reversed, so the books stay balanced). Voided receipts are removed with their journal and its reversal (they net
//     to zero). A sale that still holds money (valid receipts, payment claims, developer payments, paid commission) is
//     refused and named; void or refund it first. Owner accounts that still hold money are refused the same way.
//   * Sales that never took money are cancelled (journal reversed) and then removed as purgeSale does.
// Everyone else gets the same list and can send a delete request to the Super Admin (services/deleteRequests.js).
import { all, get, run, tx } from '../db.js';
import { bad, forbidden, notFound, moneyText } from '../util.js';
import { audit, activity } from '../audit.js';
import { hasPerm } from '../rbac.js';
import { cancelSale, purgeSale } from './sales.js';
import { voidRentPayment, voidOwnerEntry, purgeLeaseRows, leaseTitle } from './rentals.js';
import { ownerHeld } from './rentRegister.js';
import { removeRef } from './storage.js';

const money = (n) => moneyText(Math.round(Number(n || 0)));
const tableExists = (t) => !!get("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", t);
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const names = (rows, k, max = 4) => rows.slice(0, max).map((r) => r[k]).join(', ') + (rows.length > max ? ` and ${rows.length - max} more` : '');
const REASON = 'Removed with a record the Super Admin deleted';

/** Which permission a normal delete of each kind needs (requests need edit or delete on the same area). */
export const KINDS = {
  contact: { module: 'crm', noun: 'contact', path: (id) => `/contacts/${id}` },
  property: { module: 'properties', noun: 'property', path: (id) => `/properties/${id}` },
  lease: { module: 'payments', noun: 'lease', path: (id) => `/rentals/leases/${id}` },
  // the Asset Library is shared by HR (who assign) and Finance (who buy), as in routes/staff.js
  asset: { module: 'hrm', also: 'accounting', noun: 'asset', path: () => '/assets' },
};
/** The record's area permission, or the shared area's where it has one (assets: HR or Finance). */
export const kindPerm = (user, kind, action) => {
  const k = kindOf(kind);
  return hasPerm(user, k.module, action) || (!!k.also && hasPerm(user, k.also, action));
};
export function kindOf(kind) {
  const k = KINDS[kind];
  if (!k) throw notFound('Unknown record type');
  return k;
}

// ---------------------------------------------------------------- the record itself
function target(kind, id) {
  if (kind === 'contact') {
    const c = get('SELECT id, full_name, agent_id FROM contacts WHERE id=?', id);
    if (!c) throw notFound('Contact not found');
    return { id: c.id, name: c.full_name, ref: null, row: c };
  }
  if (kind === 'property') {
    const p = get('SELECT id, code, title, status, agent_id FROM properties WHERE id=?', id);
    if (!p) throw notFound('Property not found');
    return { id: p.id, name: p.title || p.code, ref: p.code, row: p };
  }
  if (kind === 'asset') {
    const a = get('SELECT a.*, e.name employee_name FROM assets a LEFT JOIN employees e ON e.id=a.employee_id WHERE a.id=?', id);
    if (!a) throw notFound('Asset not found');
    return { id: a.id, name: `${a.asset_no} (${a.name})`, ref: a.asset_no, row: a };
  }
  const l = get(`SELECT l.*, c.full_name renter, p.title property_title, p.code property_code FROM leases l JOIN contacts c ON c.id=l.contact_id
    LEFT JOIN properties p ON p.id=l.property_id WHERE l.id=?`, id);
  if (!l) throw notFound('Lease not found');
  return { id: l.id, name: `${l.lease_no} (${l.renter})`, ref: l.lease_no, row: l };
}

// ---------------------------------------------------------------- sales
/** Why a sale cannot be removed (money or a request passed through it), or null. `removing` = sale ids going in the same delete. */
function saleMoneyBlock(s, removing) {
  const valid = all("SELECT r.receipt_no, rs.amount FROM receipt_sales rs JOIN receipts r ON r.id=rs.receipt_id WHERE rs.sale_id=? AND r.status='valid'", s.id);
  const direct = all("SELECT receipt_no, amount FROM receipts WHERE sale_id=? AND status='valid' AND id NOT IN (SELECT receipt_id FROM receipt_sales WHERE sale_id=?)", s.id, s.id);
  const receipts = [...valid, ...direct];
  if (receipts.length) return `received ${money(receipts.reduce((a, r) => a + r.amount, 0))} (${names(receipts, 'receipt_no')}). Void or refund those receipts first under Payments`;
  for (const [t, what] of [['payment_claims', 'payment claims from the customer'], ['developer_rebates', 'developer rebates'], ['developer_transfers', 'money sent to the developer'], ['expense_vouchers', 'expense vouchers'], ['complaints', 'customer complaints']]) {
    if (tableExists(t) && get(`SELECT 1 FROM ${t} WHERE sale_id=?`, s.id)) return `has ${what}, which are kept for the records`;
  }
  if (Number(s.paid_amount) > 0) return `shows ${money(s.paid_amount)} paid. Void or refund that money first under Payments`;
  const paidComm = get('SELECT SUM(paid_amount) n FROM commissions WHERE sale_id=? AND paid_amount>0', s.id)?.n;
  if (paidComm) return `commission of ${money(paidComm)} was paid on it. Delete that commission first under Commissions`;
  // a void receipt shared with a sale that stays cannot be removed here
  const shared = get(`SELECT r.receipt_no FROM receipt_sales rs JOIN receipts r ON r.id=rs.receipt_id WHERE rs.sale_id=? AND EXISTS
    (SELECT 1 FROM receipt_sales o WHERE o.receipt_id=r.id AND o.sale_id NOT IN (${[...removing].map(() => '?').join(',') || 'NULL'}))`, s.id, ...removing);
  if (shared) return `its voided receipt ${shared.receipt_no} also covers another sale that is not being deleted`;
  const outside = get(`SELECT sale_no FROM sales WHERE linked_sale_id=? AND id NOT IN (${[...removing].map(() => '?').join(',') || 'NULL'})`, s.id, ...removing);
  if (outside) return `sale ${outside.sale_no} is linked to it. Delete that sale first`;
  return null;
}

function saleItems(rows) {
  const removing = new Set(rows.map((s) => s.id));
  return rows.map((s) => {
    const block = saleMoneyBlock(s, removing);
    const voids = all("SELECT DISTINCT r.receipt_no FROM receipts r LEFT JOIN receipt_sales rs ON rs.receipt_id=r.id WHERE (rs.sale_id=? OR r.sale_id=?) AND r.status='void'", s.id, s.id);
    return {
      type: 'sale', id: s.id, ref: s.sale_no, label: `${s.sale_no}${s.title ? ` · ${s.title}` : ''}`, path: `/sales/${s.id}`,
      detail: `${s.status === 'cancelled' ? 'Cancelled' : 'Active'} sale of ${money(s.net_price)}`,
      action: block ? null : `${s.status === 'cancelled' ? 'Delete' : 'Cancel and delete'} (no money received${voids.length ? `; also removes voided receipt${voids.length > 1 ? 's' : ''} ${names(voids, 'receipt_no')}` : ''})`,
      blocked: block ? `This sale ${block}.` : null,
    };
  });
}

/** Remove a voided receipt with its journal and that journal's reversal (together they net to zero). */
function dropVoidReceipt(r) {
  const js = new Set();
  if (r.journal_id) { js.add(r.journal_id); for (const x of all('SELECT id FROM journals WHERE reversal_of=?', r.journal_id)) js.add(x.id); }
  for (const j of js) { run('DELETE FROM journal_lines WHERE journal_id=?', j); run('DELETE FROM journals WHERE id=?', j); }
  run('DELETE FROM receipt_allocations WHERE receipt_id=?', r.id);
  run('DELETE FROM receipt_sales WHERE receipt_id=?', r.id);
  run('DELETE FROM receipts WHERE id=?', r.id);
}

function removeSale(saleId, req) {
  for (const r of all("SELECT DISTINCT r.* FROM receipts r LEFT JOIN receipt_sales rs ON rs.receipt_id=r.id WHERE (rs.sale_id=? OR r.sale_id=?) AND r.status='void'", saleId, saleId)) dropVoidReceipt(r);
  const s = get('SELECT status FROM sales WHERE id=?', saleId);
  if (!s) return;
  if (s.status !== 'cancelled') cancelSale(saleId, REASON, req);
  purgeSale(saleId, req);
}

// ---------------------------------------------------------------- leases
function leaseMoney(leaseId) {
  const approved = all("SELECT id, receipt_no, amount FROM rent_payments WHERE lease_id=? AND status='approved'", leaseId);
  const pending = all("SELECT id, amount FROM rent_payments WHERE lease_id=? AND status IN ('pending','verifying')", leaseId);
  const entries = all("SELECT id, kind, amount FROM owner_entries WHERE lease_id=? AND status='active' AND payment_id IS NULL", leaseId);
  return { approved, pending, entries };
}
function leaseEffects(m) {
  const out = [];
  if (m.approved.length) out.push(`voids ${plural(m.approved.length, 'confirmed rent payment', 'confirmed rent payments')} of ${money(m.approved.reduce((a, p) => a + p.amount, 0))} (${names(m.approved, 'receipt_no')}); their entries are reversed`);
  if (m.pending.length) out.push(`removes ${plural(m.pending.length, 'payment', 'payments')} waiting to be checked`);
  if (m.entries.length) out.push(`voids ${plural(m.entries.length, 'owner account entry', 'owner account entries')} of ${money(m.entries.reduce((a, e) => a + e.amount, 0))}; their entries are reversed`);
  return out;
}
function leaseItem(l, as = 'tenant') {
  const m = leaseMoney(l.id);
  const eff = leaseEffects(m);
  return {
    type: 'lease', id: l.id, ref: l.lease_no, label: `${l.lease_no} · ${leaseTitle(l)}${as === 'property' && l.renter ? ` · ${l.renter}` : ''}`, path: `/rentals/leases/${l.id}`,
    detail: `${l.status === 'active' ? 'Active' : 'Ended'} lease, rent ${money(l.rent)}`,
    action: `Delete lease${eff.length ? `: ${eff.join('; ')}` : ''}`, blocked: null,
  };
}
function removeLease(leaseId, req, files) {
  const m = leaseMoney(leaseId);
  for (const p of m.approved) voidRentPayment(p.id, REASON, req);
  for (const e of all("SELECT id FROM owner_entries WHERE lease_id=? AND status='active'", leaseId)) voidOwnerEntry(e.id, REASON, null);
  files.push(...purgeLeaseRows(leaseId));
}

// ---------------------------------------------------------------- the plan for each kind
function contactPlan(id) {
  const groups = [];
  const sales = all('SELECT s.*, COALESCE(s.title, p.title) title FROM sales s LEFT JOIN properties p ON p.id=s.property_id WHERE s.contact_id=? ORDER BY s.id', id);
  if (sales.length) groups.push({ key: 'sales', label: 'Sales', items: saleItems(sales) });
  const saleIds = new Set(sales.map((s) => s.id));
  // receipts not already covered by the sales above
  const receipts = all('SELECT * FROM receipts WHERE contact_id=? ORDER BY id', id).filter((r) => {
    const rs = all('SELECT sale_id FROM receipt_sales WHERE receipt_id=?', r.id).map((x) => x.sale_id).concat(r.sale_id ? [r.sale_id] : []);
    return r.status === 'valid' || !rs.length || rs.some((sid) => !saleIds.has(sid));
  });
  if (receipts.length) {
    groups.push({
      key: 'receipts', label: 'Receipts', items: receipts.map((r) => ({
        type: 'receipt', id: r.id, ref: r.receipt_no, label: r.receipt_no, path: `/receipts/${r.id}`, detail: `${r.status === 'void' ? 'Voided' : 'Valid'} receipt of ${money(r.amount)} on ${r.date}`,
        action: r.status === 'void' && !all('SELECT 1 FROM receipt_sales WHERE receipt_id=?', r.id).length ? 'Remove voided receipt (its entry and the reversal net to zero)' : null,
        blocked: r.status === 'valid' ? 'Money was received on this receipt. Void or refund it first under Payments.'
          : all('SELECT 1 FROM receipt_sales WHERE receipt_id=?', r.id).length ? 'This voided receipt also covers a sale of another customer, so it stays.' : null,
      })),
    });
  }
  const tenantLeases = all('SELECT l.*, p.title property_title, p.code property_code FROM leases l LEFT JOIN properties p ON p.id=l.property_id WHERE l.contact_id=? ORDER BY l.id', id);
  if (tenantLeases.length) groups.push({ key: 'leases', label: 'Leases as tenant', items: tenantLeases.map((l) => leaseItem(l)) });
  const ownerLeases = all('SELECT l.*, p.title property_title, p.code property_code, c.full_name renter FROM leases l JOIN contacts c ON c.id=l.contact_id LEFT JOIN properties p ON p.id=l.property_id WHERE l.owner_contact_id=? AND l.contact_id<>? ORDER BY l.id', id, id);
  const activeEntries = all("SELECT * FROM owner_entries WHERE owner_contact_id=? AND status='active' AND (lease_id IS NULL OR lease_id NOT IN (SELECT id FROM leases WHERE contact_id=?))", id, id);
  const held = ownerLeases.length || activeEntries.length ? ownerHeld(id) : 0;
  const ownerBlock = activeEntries.length ? `This owner's account still has ${plural(activeEntries.length, 'entry', 'entries')} of ${money(activeEntries.reduce((a, e) => a + e.amount, 0))}. Void or settle them first under Rentals > Owners.`
    : held ? `${money(held)} of rent is still held for this owner. Pay it out first under Rentals > Owners.` : null;
  if (ownerLeases.length) {
    groups.push({
      key: 'owner_leases', label: 'Leases as owner', items: ownerLeases.map((l) => ({
        type: 'owner_lease', id: l.id, ref: l.lease_no, label: `${l.lease_no} · ${leaseTitle(l)} · tenant ${l.renter}`, path: `/rentals/leases/${l.id}`,
        detail: 'This contact is the owner on the lease', action: ownerBlock ? null : 'Remove this owner from the lease (the lease and its tenant stay)', blocked: ownerBlock,
      })),
    });
  } else if (activeEntries.length) {
    groups.push({ key: 'owner_entries', label: 'Owner account', items: [{ type: 'owner_account', id, ref: 'Owner account', label: 'Owner account entries', path: '/rentals/owners', detail: plural(activeEntries.length, 'active entry', 'active entries'), action: null, blocked: ownerBlock }] });
  }
  const letters = all("SELECT id, letter_no, status FROM allotment_letters WHERE contact_id=? AND sale_id NOT IN (SELECT id FROM sales WHERE contact_id=?) ORDER BY id", id, id);
  if (letters.length) groups.push({ key: 'letters', label: 'Allotment letters', items: letters.map((l) => ({ type: 'letter', id: l.id, ref: l.letter_no, label: l.letter_no, path: '/sales/allotment-letters', detail: `${l.status === 'cancelled' ? 'Cancelled' : 'Issued'} letter`, action: 'Delete letter and its scan log', blocked: null })) });
  if (tableExists('con_estimates')) {
    const est = all('SELECT id, estimate_no, title, status FROM con_estimates WHERE contact_id=? ORDER BY id', id);
    if (est.length) groups.push({ key: 'estimates', label: 'Estimates', items: est.map((e) => ({ type: 'estimate', id: e.id, ref: e.estimate_no, label: `${e.estimate_no} · ${e.title}`, path: '/construction/estimates', detail: `Estimate (${e.status})`, action: 'Delete estimate', blocked: null })) });
  }
  return groups;
}

function propertyPlan(id) {
  const groups = [];
  const sales = all('SELECT s.*, c.full_name title FROM sales s JOIN contacts c ON c.id=s.contact_id WHERE s.property_id=? ORDER BY s.id', id);
  if (sales.length) groups.push({ key: 'sales', label: 'Sales', items: saleItems(sales) });
  const leases = all('SELECT l.*, p.title property_title, p.code property_code, c.full_name renter FROM leases l JOIN contacts c ON c.id=l.contact_id LEFT JOIN properties p ON p.id=l.property_id WHERE l.property_id=? ORDER BY l.id', id);
  if (leases.length) groups.push({ key: 'leases', label: 'Leases', items: leases.map((l) => leaseItem(l, 'property')) });
  const letters = all('SELECT id, letter_no, status FROM allotment_letters WHERE property_id=? AND sale_id NOT IN (SELECT id FROM sales WHERE property_id=?) ORDER BY id', id, id);
  if (letters.length) groups.push({ key: 'letters', label: 'Allotment letters', items: letters.map((l) => ({ type: 'letter', id: l.id, ref: l.letter_no, label: l.letter_no, path: '/sales/allotment-letters', detail: `${l.status === 'cancelled' ? 'Cancelled' : 'Issued'} letter`, action: 'Delete letter and its scan log', blocked: null })) });
  return groups;
}

function leasePlan(id) {
  const m = leaseMoney(id);
  const groups = [];
  const pay = all("SELECT id, receipt_no, amount, status, paid_date FROM rent_payments WHERE lease_id=? AND status IN ('approved','pending','verifying') ORDER BY id", id);
  if (pay.length) {
    groups.push({
      key: 'rent_payments', label: 'Rent payments', items: pay.map((p) => ({
        type: 'rent_payment', id: p.id, ref: p.receipt_no || `Payment ${p.id}`, label: p.receipt_no || `Payment waiting to be checked`, path: `/rentals/leases/${id}`,
        detail: `${money(p.amount)}${p.paid_date ? ` on ${p.paid_date}` : ''}`, action: p.status === 'approved' ? 'Void (its entry is reversed)' : 'Remove (never confirmed)', blocked: null,
      })),
    });
  }
  if (m.entries.length) {
    groups.push({ key: 'owner_entries', label: 'Owner account entries', items: m.entries.map((e) => ({ type: 'owner_entry', id: e.id, ref: `Entry ${e.id}`, label: `${e.kind} of ${money(e.amount)}`, path: '/rentals/owners', detail: 'Owner account entry for this lease', action: 'Void (its entry is reversed)', blocked: null })) });
  }
  return groups;
}

// ---------------------------------------------------------------- assets
const DRAFT_VOUCHER = ['created', 'submitted', 'rejected'];
/** What happens to an asset's purchase voucher when the asset goes. Money already booked is never touched here. */
function assetVoucherPlan(a) {
  if (!a.voucher_id) return null;
  const v = get('SELECT id, voucher_no, status, amount, paid_amount FROM expense_vouchers WHERE id=?', a.voucher_id);
  if (!v) return null;
  const others = all('SELECT asset_no FROM assets WHERE voucher_id=? AND id<>? ORDER BY id', v.id, a.id);
  let action;
  if (others.length) action = `Unlink only. The voucher stays because it also covers ${names(others, 'asset_no')}`;
  else if (DRAFT_VOUCHER.includes(v.status)) action = 'Delete this voucher too (it was never approved, so nothing was booked; approving it later would add the asset back)';
  else if (v.status === 'void') action = 'Unlink only (the voucher is already void)';
  else action = `Unlink only. The purchase of ${money(v.amount)} stays in your accounts. If it never happened, void the voucher afterwards under Expenses: its entries are reversed${v.paid_amount ? ' and the payment comes back to the account it was paid from' : ''}`;
  return { v, others, drop: !others.length && DRAFT_VOUCHER.includes(v.status), action };
}
function assetPlan(id) {
  const a = get('SELECT a.*, e.name employee_name FROM assets a LEFT JOIN employees e ON e.id=a.employee_id WHERE a.id=?', id);
  const groups = [];
  if (a.status === 'assigned' && a.employee_id) {
    groups.push({ key: 'holder', label: 'Held by', items: [{ type: 'employee', id: a.employee_id, ref: a.employee_name || 'Employee', label: a.employee_name || 'Employee', path: `/hrm/employees/${a.employee_id}`,
      detail: `Assigned${a.assigned_date ? ` on ${a.assigned_date}` : ''}`, action: 'Take it back from this employee (it leaves their profile)', blocked: null }] });
  }
  const vp = assetVoucherPlan(a);
  if (vp) {
    groups.push({ key: 'voucher', label: 'Purchase voucher', items: [{ type: 'expense', id: vp.v.id, ref: vp.v.voucher_no, label: vp.v.voucher_no, path: `/expenses/${vp.v.id}`,
      detail: `${vp.v.status[0].toUpperCase()}${vp.v.status.slice(1)} voucher of ${money(vp.v.amount)}${vp.v.paid_amount ? `, ${money(vp.v.paid_amount)} paid` : ''}`, action: vp.action, blocked: null }] });
  }
  const hist = all("SELECT h.action, h.date, e.name FROM asset_history h LEFT JOIN employees e ON e.id=h.employee_id WHERE h.asset_id=? AND h.action IN ('assigned','returned') ORDER BY h.id", id);
  if (hist.length) {
    const people = [...new Set(hist.map((h) => h.name).filter(Boolean))];
    groups.push({ key: 'history', label: 'Assignment history', items: [{ type: 'asset_history', id, ref: 'History', label: plural(hist.length, 'assignment entry', 'assignment entries'), path: '/assets',
      detail: people.length ? `with ${people.slice(0, 4).join(', ')}${people.length > 4 ? ` and ${people.length - 4} more` : ''}` : '', action: 'Removed with the asset (the Audit Log keeps a note of the delete)', blocked: null }] });
  }
  return groups;
}

/** Delete an asset with its history; drop its never-approved purchase voucher when no other asset uses it. Call inside tx(). */
export function removeAsset(a, req) {
  const vp = assetVoucherPlan(a);
  run('DELETE FROM asset_history WHERE asset_id=?', a.id);
  run('DELETE FROM assets WHERE id=?', a.id);
  if (vp?.drop) {
    run('DELETE FROM expense_vouchers WHERE id=?', vp.v.id);
    audit(req, 'Deleted Expense Voucher', 'expense', vp.v.id, `${vp.v.voucher_no} (never approved) with asset ${a.asset_no}`);
  }
}

const PLANS = { contact: contactPlan, property: propertyPlan, lease: leasePlan, asset: assetPlan };

/** What also goes without being listed (the record's own timeline, photos, charges). */
const QUIET = {
  contact: "The contact's own notes, tasks, timeline and customer portal sign-in also go.",
  property: "The property's photos and videos also go.",
  lease: "The lease's charges, reminders, rent plan and documents also go. The tenant's contact stays.",
  asset: 'Approved or paid purchase vouchers are never changed here: the money spent stays in your accounts until you void the voucher yourself.',
};

// ---------------------------------------------------------------- public
export function inspect(kind, id, user) {
  const k = kindOf(kind);
  const t = target(kind, Number(id));
  const groups = PLANS[kind](t.id);
  const items = groups.flatMap((g) => g.items);
  const blocked = items.filter((i) => i.blocked);
  const pending = tableExists('delete_requests') ? get("SELECT id, requested_by_name, requested_at FROM delete_requests WHERE kind=? AND entity_id=? AND status='pending'", kind, t.id) : null;
  return {
    kind, id: t.id, name: t.name, ref: t.ref, path: k.path(t.id), noun: k.noun,
    linked: items.length > 0, count: items.length, groups, quiet: QUIET[kind],
    blocked_count: blocked.length,
    can_force: !!user?.isSuper && blocked.length === 0,
    is_super: !!user?.isSuper,
    can_request: !user?.isSuper && (kindPerm(user, kind, 'delete') || kindPerm(user, kind, 'edit')),
    pending_request: pending || null,
  };
}

/** One sentence naming everything a force delete removes; shown in the confirm and kept in the audit log. */
export function summary(report) {
  const parts = report.groups.map((g) => `${g.label.toLowerCase()} ${names(g.items, 'ref', 8)}`);
  return `${report.noun} ${report.name}${parts.length ? ` with ${parts.join('; ')}` : ''}`;
}

/**
 * Super Admin: delete the record and everything linked to it, in one transaction. `confirm` must be the record's
 * name (or reference) as shown, so a stray click never removes a customer with their history.
 */
export function forceDelete(kind, id, req, { confirm, requestId = null } = {}) {
  if (!req.user?.isSuper) throw forbidden('Only the Super Admin can delete a record together with what is linked to it. Send a delete request instead.');
  const report = inspect(kind, id, req.user);
  const typed = String(confirm ?? '').trim().toLowerCase();
  if (!typed || ![report.name, report.ref].filter(Boolean).some((n) => String(n).trim().toLowerCase() === typed)) throw bad(`Type ${report.ref || report.name} to confirm.`);
  const blocked = report.groups.flatMap((g) => g.items).filter((i) => i.blocked);
  if (blocked.length) throw bad(`${report.name} cannot be deleted yet: ${blocked.map((i) => `${i.ref}: ${i.blocked}`).join(' ')}`, { report });
  const what = summary(report);
  const files = [];
  const t = target(kind, report.id);
  try {
    tx(() => {
      if (kind === 'contact') removeContactCascade(t, req, files);
      else if (kind === 'property') removePropertyCascade(t, req, files);
      else if (kind === 'asset') removeAsset(t.row, req);
      else removeLeaseCascade(t, req, files);
      audit(req, `Deleted ${report.noun} with linked records`, kind, report.id, `${what}${requestId ? ` (delete request #${requestId})` : ''}`);
    });
  } catch (e) {
    if (/FOREIGN KEY/i.test(e.message || '')) throw bad(`${report.name} is still linked to a record this window does not cover yet, so nothing was deleted. Please tell support which record it is.`);
    throw e;
  }
  for (const f of files) removeRef(f).catch(() => {});
  return { ok: true, deleted: what };
}

function removeContactCascade(t, req, files) {
  const id = t.id;
  const sales = all('SELECT id FROM sales WHERE contact_id=?', id).map((s) => s.id);
  run(`UPDATE sales SET linked_sale_id=NULL WHERE contact_id=? AND linked_sale_id IN (SELECT id FROM sales WHERE contact_id=?)`, id, id);
  for (const sid of sales) removeSale(sid, req);
  for (const r of all("SELECT * FROM receipts WHERE contact_id=? AND status='void'", id)) dropVoidReceipt(r);
  for (const l of all('SELECT id FROM leases WHERE contact_id=?', id)) removeLease(l.id, req, files);
  run("UPDATE leases SET owner_contact_id=NULL, collect_for='agency', mgmt_fee_pct=0, commission_owner=0, pay_route='agency' WHERE owner_contact_id=?", id);
  run("DELETE FROM owner_entries WHERE owner_contact_id=? AND status='void'", id);
  if (tableExists('allotment_letters')) {
    run('DELETE FROM allotment_scans WHERE letter_id IN (SELECT id FROM allotment_letters WHERE contact_id=?)', id);
    run('DELETE FROM allotment_letters WHERE contact_id=?', id);
  }
  run('UPDATE sales SET bundle_id=NULL WHERE bundle_id IN (SELECT id FROM sale_bundles WHERE contact_id=?)', id);
  run('DELETE FROM sale_bundles WHERE contact_id=?', id);
  if (tableExists('con_estimates')) run('DELETE FROM con_estimates WHERE contact_id=?', id);
  removeContact(id);
}

function removePropertyCascade(t, req, files) {
  const id = t.id;
  const sales = all('SELECT id FROM sales WHERE property_id=?', id).map((s) => s.id);
  run('UPDATE sales SET linked_sale_id=NULL WHERE property_id=? AND linked_sale_id IN (SELECT id FROM sales WHERE property_id=?)', id, id);
  for (const sid of sales) removeSale(sid, req);
  for (const l of all('SELECT id FROM leases WHERE property_id=?', id)) removeLease(l.id, req, files);
  if (tableExists('allotment_letters')) {
    run('DELETE FROM allotment_scans WHERE letter_id IN (SELECT id FROM allotment_letters WHERE property_id=?)', id);
    run('DELETE FROM allotment_letters WHERE property_id=?', id);
  }
  removeProperty(id);
}

function removeLeaseCascade(t, req, files) {
  const l = t.row;
  removeLease(l.id, req, files);
  activity(l.contact_id, req.user, 'Lease deleted', { detail: l.lease_no, entityType: 'contact', entityId: l.contact_id });
}

/** Delete a contact with its own timeline (activities, notes, tasks); call inside tx() once nothing links to it. */
export function removeContact(id) {
  for (const t of ['activities', 'notes', 'tasks']) run(`DELETE FROM ${t} WHERE ${t === 'activities' ? 'contact_id' : "entity_type='contact' AND entity_id"}=?`, id);
  // the customer portal login made for this contact goes too: switched off, signed out and unlinked (the user row may be referenced by logs)
  run('UPDATE users SET active=0, token_version=token_version+1, contact_id=NULL, email=NULL, phone=NULL WHERE contact_id=? AND role_id IN (SELECT id FROM roles WHERE portal=1)', id);
  run('DELETE FROM contacts WHERE id=?', id);
}

/** Delete a property with its photos and videos; call inside tx() once nothing links to it. */
export function removeProperty(id) {
  run("DELETE FROM media WHERE entity_type='property' AND entity_id=?", id);
  run('DELETE FROM properties WHERE id=?', id);
}
