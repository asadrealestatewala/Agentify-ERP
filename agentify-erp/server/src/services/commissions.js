import { get, all, run, tx, nextNo, getSetting, setSetting } from '../db.js';
import { now, today, bad, int, jparse, moneyText, curCode } from '../util.js';
import { postJournal, assertFunds, assertTreasury } from './accounting.js';
import { audit, activity, notify } from '../audit.js';

export const COMMISSION_STATUS = ['pending', 'approved', 'partially_paid', 'paid', 'cancelled'];

/* ---- Who can earn commission, and personal / role rates (set by the workspace Super Admin)
 * commission_seller_roles: '*' (all staff) or a JSON list of role names. Unset = Sales Agent only (the old behaviour).
 * commission_role_rates:   JSON { "Role name": percent }
 * commission_person_rates: JSON { "userId": percent }
 * A person's rate beats their role's rate, which beats the commission rules and the default %. */
const DEFAULT_SELLER_ROLES = ['Sales Agent'];
const pctOk = (v) => v !== '' && v != null && Number.isFinite(Number(v)) && Number(v) >= 0 && Number(v) <= 100;

export function sellerRoles() {
  const raw = getSetting('commission_seller_roles', '');
  if (raw === '*') return '*';
  const list = jparse(raw, null);
  return Array.isArray(list) ? list : DEFAULT_SELLER_ROLES;
}
export const isSellerRole = (role, roles = sellerRoles()) => roles === '*' || roles.includes(role);

export function commissionSettings() {
  const rates = (k) => { const o = jparse(getSetting(k, ''), {}); return o && typeof o === 'object' && !Array.isArray(o) ? o : {}; };
  return { seller_roles: sellerRoles(), role_rates: rates('commission_role_rates'), person_rates: rates('commission_person_rates') };
}

export function saveCommissionSettings(inp, req) {
  if (req.user.role !== 'Super Admin') throw bad('Only the Super Admin can change who earns commission and their rates');
  const roleNames = all('SELECT name FROM roles WHERE portal=0').map((r) => r.name);
  const out = {};
  if (inp.seller_roles !== undefined) {
    if (inp.seller_roles === '*') out.seller_roles = '*';
    else {
      if (!Array.isArray(inp.seller_roles)) throw bad('Choose which roles can be credited with a sale');
      const list = [...new Set(inp.seller_roles.map(String))];
      const unknown = list.filter((n) => !roleNames.includes(n));
      if (unknown.length) throw bad(`Unknown role: ${unknown.join(', ')}`);
      if (!list.length) throw bad('Pick at least one role, or choose all staff');
      out.seller_roles = list;
    }
    setSetting('commission_seller_roles', out.seller_roles === '*' ? '*' : JSON.stringify(out.seller_roles));
  }
  if (inp.role_rates !== undefined) {
    const clean = {};
    for (const [k, v] of Object.entries(inp.role_rates || {})) {
      if (v === '' || v == null) continue;
      if (!roleNames.includes(k)) throw bad(`Unknown role: ${k}`);
      if (!pctOk(v)) throw bad(`The rate for ${k} must be between 0 and 100%`);
      clean[k] = Number(v);
    }
    setSetting('commission_role_rates', JSON.stringify(clean));
  }
  if (inp.person_rates !== undefined) {
    const clean = {};
    for (const [k, v] of Object.entries(inp.person_rates || {})) {
      if (v === '' || v == null) continue;
      const u = get('SELECT u.id, u.name FROM users u JOIN roles r ON r.id=u.role_id WHERE u.id=? AND r.portal=0', Number(k));
      if (!u) throw bad('One of the people with a personal rate is not a staff user');
      if (!pctOk(v)) throw bad(`The rate for ${u.name} must be between 0 and 100%`);
      clean[u.id] = Number(v);
    }
    setSetting('commission_person_rates', JSON.stringify(clean));
  }
  audit(req, 'Updated commission settings', 'settings', null, Object.keys(out).concat(['role_rates', 'person_rates'].filter((k) => inp[k] !== undefined)).join(', '));
  return commissionSettings();
}

/** Personal or role rate for this seller, if the Super Admin set one. */
export function sellerRate(agentId) {
  const { role_rates: rr, person_rates: pr } = commissionSettings();
  if (pctOk(pr[agentId])) return { type: 'person', value: Number(pr[agentId]) };
  const role = get('SELECT r.name FROM users u JOIN roles r ON r.id=u.role_id WHERE u.id=?', agentId)?.name;
  if (role && pctOk(rr[role])) return { type: 'role', value: Number(rr[role]) };
  return null;
}

/** Most specific active rule wins: property > project > property type > general. */
export function pickRule(sale, property) {
  const rules = all('SELECT * FROM commission_rules WHERE active=1');
  const score = (r) => {
    if (r.sale_kind && r.sale_kind !== (sale.kind || 'property')) return -1;
    const kindBonus = r.sale_kind ? 0.5 : 0;
    if (r.property_id) return r.property_id === sale.property_id ? 4 + kindBonus : -1;
    if (r.project_id) return r.project_id === sale.project_id ? 3 + kindBonus : -1;
    if (r.property_type) return r.property_type === property?.property_type ? 2 + kindBonus : -1;
    return 1 + kindBonus;
  };
  return rules.map((r) => ({ r, s: score(r) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s)[0]?.r || null;
}

export function computeCommission(rule, base) {
  if (!rule) {
    const pct = Number(getSetting('default_commission_pct', 2));
    return { type: 'percentage', value: pct, amount: Math.round((base * pct) / 100) };
  }
  if (rule.type === 'fixed') return { type: 'fixed', value: rule.value, amount: Math.round(rule.value) };
  if (rule.type === 'tier') {
    const tiers = jparse(rule.tiers, []);
    const t = tiers.find((x) => base >= Number(x.min || 0) && (x.max == null || x.max === '' || base <= Number(x.max)));
    const pct = t ? Number(t.rate) : Number(rule.value);
    return { type: 'tier', value: pct, amount: Math.round((base * pct) / 100) };
  }
  return { type: 'percentage', value: rule.value, amount: Math.round((base * rule.value) / 100) };
}

/** Called after a sale is confirmed. */
export function generateCommission(saleId, user) {
  const sale = get('SELECT * FROM sales WHERE id=?', saleId);
  if (!sale || sale.status !== 'confirmed' || !sale.agent_id) return null;
  if (get("SELECT id FROM commissions WHERE sale_id=? AND status<>'cancelled'", saleId)) return null;
  const property = sale.property_id ? get('SELECT * FROM properties WHERE id=?', sale.property_id) : null;
  const own = sellerRate(sale.agent_id);
  const rule = own ? null : pickRule(sale, property);
  // a brokerage sale: the agency only earns its commission, so the seller's share is worked out on that (setting brokerage_commission_base = 'price' keeps the full price)
  const base = sale.brokerage && getSetting('brokerage_commission_base', 'commission') !== 'price' ? (sale.commission_buyer || 0) + (sale.commission_seller || 0) : sale.net_price;
  const c = own ? { ...own, amount: Math.round((base * own.value) / 100) } : computeCommission(rule, base);
  const no = nextNo('CM', 'CM');
  const r = run(`INSERT INTO commissions(commission_no,sale_id,agent_id,contact_id,property_id,project_id,base_amount,rule_id,rate_type,rate_value,amount,status,created_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`, no, saleId, sale.agent_id, sale.contact_id, sale.property_id, sale.project_id,
  base, rule?.id ?? null, c.type, c.value, c.amount, 'pending', now());
  const id = Number(r.lastInsertRowid);
  activity(sale.contact_id, user, 'Commission generated', { detail: `${no} — ${moneyText(c.amount)}`, entityType: 'commission', entityId: id });
  notify(sale.agent_id, 'commission', 'Commission generated', `${no}: ${moneyText(c.amount)} pending approval`, `/commissions`);
  return id;
}

export function approveCommission(id, req) {
  return tx(() => {
    const c = get('SELECT * FROM commissions WHERE id=?', id);
    if (!c) throw bad('Commission not found');
    if (c.status !== 'pending') throw bad(`Only pending commissions can be approved (current: ${c.status})`);
    if (c.agent_id === req.user.id && req.user.role !== 'Super Admin') throw bad('You cannot approve your own commission. Ask another approver or the Super Admin.');
    const jid = postJournal({
      memo: `Commission ${c.commission_no} approved`, refType: 'commission', refId: id, projectId: c.project_id, userId: req.user.id,
      lines: [{ account: '5700', debit: c.amount }, { account: '2300', credit: c.amount, contactId: c.contact_id, saleId: c.sale_id }],
    });
    run("UPDATE commissions SET status='approved', approved_by=?, journal_id=? WHERE id=?", req.user.id, jid, id);
    audit(req, 'Approved commission', 'commission', id, `${c.commission_no} ${curCode()} ${c.amount}`);
    activity(c.contact_id, req.user, 'Commission approved', { detail: c.commission_no, entityType: 'commission', entityId: id });
    notify(c.agent_id, 'commission', 'Commission approved', `${c.commission_no} has been approved`, '/commissions');
  });
}

export function payCommission(id, inp, req) {
  return tx(() => {
    const c = get('SELECT * FROM commissions WHERE id=?', id);
    if (!c) throw bad('Commission not found');
    if (!['approved', 'partially_paid'].includes(c.status)) throw bad('Commission must be approved before payment');
    const amount = int(inp.amount, c.amount - c.paid_amount);
    if (amount <= 0 || amount > c.amount - c.paid_amount) throw bad('Invalid payment amount');
    const acc = assertTreasury(inp.account_id);
    assertFunds(acc.id, amount);
    const jid = postJournal({
      date: inp.date || today(), memo: `Commission ${c.commission_no} payment`, refType: 'commission_payment', refId: id,
      projectId: c.project_id, userId: req.user.id,
      lines: [{ account: '2300', debit: amount, contactId: c.contact_id, saleId: c.sale_id }, { account: acc.id, credit: amount }],
    });
    run(`INSERT INTO commission_payments(commission_id,amount,account_id,date,method,reference_no,journal_id,created_by,created_at) VALUES(?,?,?,?,?,?,?,?,?)`,
      id, amount, acc.id, inp.date || today(), inp.method ?? null, inp.reference_no ?? null, jid, req.user.id, now());
    const paid = c.paid_amount + amount;
    run('UPDATE commissions SET paid_amount=?, status=? WHERE id=?', paid, paid >= c.amount ? 'paid' : 'partially_paid', id);
    audit(req, 'Paid commission', 'commission', id, `${c.commission_no} ${curCode()} ${amount}`);
    notify(c.agent_id, 'commission', 'Commission paid', `${moneyText(amount)} paid for ${c.commission_no}`, '/commissions');
  });
}

export function cancelCommission(id, req) {
  return tx(() => {
    const c = get('SELECT * FROM commissions WHERE id=?', id);
    if (!c) throw bad('Commission not found');
    if (c.paid_amount > 0) throw bad('Commission with payments cannot be cancelled');
    if (c.status === 'cancelled') return;
    if (c.journal_id) {
      postJournal({
        memo: `Commission ${c.commission_no} cancelled`, refType: 'commission', refId: id, projectId: c.project_id, userId: req.user.id,
        lines: [{ account: '2300', debit: c.amount, contactId: c.contact_id, saleId: c.sale_id }, { account: '5700', credit: c.amount }],
      });
    }
    run("UPDATE commissions SET status='cancelled' WHERE id=?", id);
    audit(req, 'Cancelled commission', 'commission', id, c.commission_no);
  });
}

/** Removes a commission entered by mistake (e.g. wrong agent or a test sale), with its approval journal (and a
 * cancellation reversal, if any), so the accounts read as if it was never generated. The sale itself is not touched.
 * A commission with payments can only be deleted by the Super Admin: the payment entries are removed too, which puts the
 * paid amount back on the bank/cash account it was paid from. Payments settled through a payslip are refused, because
 * the payslip still shows them. */
export function deleteCommission(id, req) {
  return tx(() => {
    const c = get('SELECT * FROM commissions WHERE id=?', id);
    if (!c) throw bad('Commission not found');
    const pays = all('SELECT * FROM commission_payments WHERE commission_id=? ORDER BY id', id);
    const paid = pays.reduce((a, p) => a + p.amount, 0) || c.paid_amount;
    if (paid > 0) {
      const what = `${moneyText(paid)} has already been paid to the agent${pays.length ? ` (${pays.length} payment${pays.length === 1 ? '' : 's'})` : ''}`;
      if (req.user.role !== 'Super Admin') throw bad(`${c.commission_no} cannot be deleted because ${what}. Only the Super Admin can delete a paid commission.`);
      const payroll = pays.filter((p) => /^Payroll /.test(p.reference_no || ''));
      if (payroll.length) throw bad(`${c.commission_no} cannot be deleted because it was paid through the payslip for ${payroll.map((p) => p.reference_no.slice(8)).join(', ')}. The payslip still shows this commission.`);
    }
    const journals = new Set([
      ...all("SELECT id FROM journals WHERE ref_type IN ('commission','commission_payment') AND ref_id=?", id).map((j) => j.id),
      ...pays.map((p) => p.journal_id).filter(Boolean),
    ]);
    if (c.journal_id) journals.add(c.journal_id);
    for (const j of journals) { run('DELETE FROM journal_lines WHERE journal_id=?', j); run('DELETE FROM journals WHERE id=?', j); }
    run('DELETE FROM commission_payments WHERE commission_id=?', id);
    run('DELETE FROM commissions WHERE id=?', id);
    audit(req, 'Deleted commission', 'commission', id, `${c.commission_no} ${curCode()} ${c.amount} (${c.status}${paid ? `, ${curCode()} ${paid} paid reversed` : ''})`);
    return { ok: true, commission_no: c.commission_no, payments_removed: pays.length, paid_reversed: paid };
  });
}
