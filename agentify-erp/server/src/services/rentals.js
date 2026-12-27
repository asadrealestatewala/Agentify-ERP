import { ONLINE_METHODS, verifyChannelsHint } from '../../../shared/region/payments.js';
import { all, get, run, tx, nextNo, getSetting, setSetting } from '../db.js';
import { addDays, addMonths, bad, int, jparse, notFound, now, today, moneyText } from '../util.js';
import { audit, activity, notify, notifyPerm } from '../audit.js';
import { postJournal, reverseJournal, assertTreasury } from './accounting.js';
import { PAYMENT_METHODS } from './payments.js';
import { ensurePortalUser } from './sales.js';
import { normTxn, systemActor, depositAccount } from './claims.js';
import { currentTenant } from '../context.js';
import { currentRegion } from '../regions/runtime.js';
import { portionFrom } from '../../../shared/rentPortions.js';
import { removeRef } from './storage.js';

/**
 * Rent collection. In this code base "tenant" means a workspace, so the people who rent are "renters" here (the screens say tenants).
 *
 *   Lease  →  rent charges are raised for each period ahead of the due date (plus the security deposit and late fees)
 *          →  a payment is recorded by staff, or reported from the renter's portal (proof upload) and verified by staff,
 *             or paid online through a connected gateway  →  the receipt (RR-…) is issued, charges are settled, the books move.
 *
 * Accounting is cash basis: nothing is posted when a charge is raised. A confirmed payment debits the deposit account and credits
 * Rental Income (4600) or Rent Collected for Owners (2650) for rent, Tenant Security Deposits (2660) for a deposit, and Advance Rent
 * Received (2670) for anything paid ahead; that advance is applied to the next charges automatically when they are raised.
 */

export const FREQUENCIES = { monthly: 1, quarterly: 3, half_yearly: 6, yearly: 12 };
export const FREQ_LABEL = { monthly: 'Monthly', quarterly: 'Quarterly', half_yearly: 'Every 6 months', yearly: 'Yearly' };
export const CHARGE_KINDS = { rent: 'Rent', deposit: 'Security deposit', late_fee: 'Late fee', other: 'Other charge', commission: 'Letting commission', opening: 'Opening balance' };
const ONLINE = ONLINE_METHODS;
export const OPEN_PAYMENT = ['pending', 'verifying'];
const money = (n) => moneyText(Math.round(Number(n || 0)));
const renterUsers = (contactId) => all('SELECT id FROM users WHERE contact_id=? AND active=1', contactId).map((u) => u.id);

// ---------------------------------------------------------------- accounts and settings
const RENT_ACCOUNTS = [
  ['4600', 'Rental Income', 'income', '4000'],
  ['2650', 'Rent Collected for Owners', 'liability', '2000'],
  ['2660', 'Tenant Security Deposits', 'liability', '2000'],
  ['2670', 'Advance Rent Received', 'liability', '2000'],
  ['4610', 'Management & Letting Fees', 'income', '4000'],
];
/** The four accounts rent posts to, added to the chart on first use (existing workspaces have never had them). */
export function ensureRentAccounts() {
  for (const [code, name, type, parent] of RENT_ACCOUNTS) {
    if (get('SELECT id FROM accounts WHERE code=?', code)) continue;
    run('INSERT INTO accounts(code,name,type,subtype,parent_id,is_system,active) VALUES(?,?,?,?,?,1,1)', code, name, type, null, get('SELECT id FROM accounts WHERE code=?', parent)?.id ?? null);
  }
}
/** Where a settled charge goes: deposits are held, commission is the agency's fee, rent (and opening arrears) of an owner's property is held for the owner. */
export const creditAccount = (lease, kind) => (kind === 'deposit' ? '2660' : kind === 'commission' ? '4610' : ['rent', 'opening'].includes(kind) && lease.collect_for === 'owner' ? '2650' : '4600');
const OWNER_KINDS = ['rent', 'opening'];

export const DEFAULT_SETTINGS = { lead_days: 7, remind_before: 3, remind_on_due: true, overdue_every: 7, email: true, whatsapp_mode: 'auto', whatsapp_template: '', whatsapp_language: '', whatsapp_values: ['name', 'amount', 'due_date', 'property'] };
export const WA_VALUE_FIELDS = { name: 'Tenant name', amount: 'Amount due', due_date: 'Due date', property: 'Property / unit', lease_no: 'Lease number', company: 'Your company name', portal: 'Portal link' };
/** Lease defaults follow local practice: in Pakistan rent is usually due by the 5th and goes up 10% a year. */
function leaseDefaults() {
  let pk = true;
  try { pk = currentRegion().config.region === 'PK'; } catch { /* outside a workspace: Pakistan defaults */ }
  return pk ? { default_due_day: 5, default_due_next_month: false, default_raise_percent: 10, default_grace_days: 5, default_mgmt_fee_pct: 0 }
    : { default_due_day: 0, default_due_next_month: false, default_raise_percent: 0, default_grace_days: 5, default_mgmt_fee_pct: 0 };
}
export function rentSettings() {
  return { ...DEFAULT_SETTINGS, ...leaseDefaults(), ...jparse(getSetting('rent_settings'), {}) };
}
export function saveRentSettings(body, req) {
  const cur = rentSettings();
  const n = (v, def, lo, hi) => { const x = Number(v); return Number.isFinite(x) ? Math.min(hi, Math.max(lo, Math.round(x))) : def; };
  const next = {
    lead_days: n(body.lead_days ?? cur.lead_days, 7, 0, 60),
    remind_before: n(body.remind_before ?? cur.remind_before, 3, 0, 30),
    remind_on_due: body.remind_on_due === undefined ? cur.remind_on_due : !!body.remind_on_due,
    overdue_every: n(body.overdue_every ?? cur.overdue_every, 7, 0, 60),
    email: body.email === undefined ? cur.email : !!body.email,
    whatsapp_mode: ['auto', 'manual', 'off'].includes(body.whatsapp_mode) ? body.whatsapp_mode : cur.whatsapp_mode,
    whatsapp_template: String(body.whatsapp_template ?? cur.whatsapp_template).trim().slice(0, 512),
    whatsapp_language: String(body.whatsapp_language ?? cur.whatsapp_language).trim().slice(0, 10),
    whatsapp_values: (Array.isArray(body.whatsapp_values) ? body.whatsapp_values : cur.whatsapp_values).filter((k) => WA_VALUE_FIELDS[k]).slice(0, 10),
    default_due_day: n(body.default_due_day ?? cur.default_due_day, 0, 0, 28),
    default_due_next_month: body.default_due_next_month === undefined ? !!cur.default_due_next_month : !!body.default_due_next_month,
    default_raise_percent: pct(body.default_raise_percent ?? cur.default_raise_percent),
    default_grace_days: n(body.default_grace_days ?? cur.default_grace_days, 5, 0, 60),
    default_mgmt_fee_pct: pct(body.default_mgmt_fee_pct ?? cur.default_mgmt_fee_pct),
  };
  setSetting('rent_settings', JSON.stringify(next));
  audit(req, 'Updated rent reminder settings', 'settings', null, `email ${next.email ? 'on' : 'off'}, WhatsApp ${next.whatsapp_mode}`);
  return next;
}

// ---------------------------------------------------------------- leases
const LEASE_SELECT = `SELECT l.*, c.full_name renter, c.phone, c.whatsapp, c.email, c.customer_code, c.cnic, p.title property_title, p.code property_code, p.portion property_portion, o.full_name owner_name, u.name agent_name,
    (SELECT COUNT(*) FROM users x WHERE x.contact_id=l.contact_id AND x.active=1) has_portal
  FROM leases l JOIN contacts c ON c.id=l.contact_id LEFT JOIN properties p ON p.id=l.property_id LEFT JOIN contacts o ON o.id=l.owner_contact_id LEFT JOIN users u ON u.id=l.agent_id`;
/** "H.No 1255, St 92, I-10/1 · First floor / upper portion" — the property, the portion rented (unless the unit already says it) and the unit. */
export function leaseTitle(l) {
  const ud = typeof l.unit_details === 'string' ? jparse(l.unit_details, {}) : l.unit_details || {};
  const portion = ud.portion || l.property_portion || '';
  const unit = l.unit || '';
  const showPortion = portion && !portionFrom(unit) && portion !== 'Other';
  return [l.property_title, showPortion ? portion : '', unit].filter(Boolean).join(' · ') || l.lease_no;
}
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
/** Tenant police registration (Pakistan): '' = not tracked, pending, submitted, registered, not_required. */
export const POLICE_STATUS = ['pending', 'submitted', 'registered', 'not_required'];
/** What was rented: portion, size, furnishing, meter numbers, keys handed over (all optional, kept on the lease as JSON). */
export const UNIT_DETAIL_FIELDS = ['portion', 'size', 'bedrooms', 'furnished', 'electricity_meter', 'gas_meter', 'water_meter', 'keys', 'parking', 'other'];
function cleanUnitDetails(v) {
  const o = typeof v === 'string' ? jparse(v, {}) : v && typeof v === 'object' ? v : {};
  const out = {};
  for (const k of UNIT_DETAIL_FIELDS) { const x = String(o[k] ?? '').trim().slice(0, k === 'other' ? 500 : 80); if (x) out[k] = x; }
  return Object.keys(out).length ? JSON.stringify(out) : null;
}
const isMonth = (s) => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(s || ''));
/** A percentage between 0 and 100 with up to two decimals. */
export function pct(v) { const x = Number(v); return Number.isFinite(x) ? Math.min(100, Math.max(0, Math.round(x * 100) / 100)) : 0; }

function cleanLease(b, old = {}) {
  const out = {};
  const pick = (k) => (b[k] === undefined ? old[k] : b[k]);
  out.rent = int(pick('rent'));
  if (out.rent <= 0) throw bad('Enter the rent amount');
  out.frequency = pick('frequency') || 'monthly';
  if (!FREQUENCIES[out.frequency]) throw bad('Choose how often rent is due');
  out.start_date = pick('start_date');
  if (!isDate(out.start_date)) throw bad('Enter the lease start date');
  out.end_date = pick('end_date') || null;
  if (out.end_date && !isDate(out.end_date)) throw bad('The end date is not a valid date');
  if (out.end_date && out.end_date < out.start_date) throw bad('The end date is before the start date');
  out.deposit = Math.max(0, int(pick('deposit')));
  out.late_fee = Math.max(0, int(pick('late_fee')));
  out.grace_days = Math.min(60, Math.max(0, int(pick('grace_days'), 5)));
  out.collect_for = pick('collect_for') === 'owner' ? 'owner' : 'agency';
  out.unit = String(pick('unit') || '').trim().slice(0, 160) || null;
  out.notes = String(pick('notes') || '').trim().slice(0, 1000) || null;
  out.property_id = int(pick('property_id')) || null;
  if (out.property_id && !get('SELECT id FROM properties WHERE id=?', out.property_id)) throw notFound('Property not found');
  // an agency's own property has no owner: switching "Rent belongs to" to us removes the owner from the lease
  out.owner_contact_id = out.collect_for === 'owner' ? int(pick('owner_contact_id')) || null : null;
  if (out.owner_contact_id && !get('SELECT id FROM contacts WHERE id=?', out.owner_contact_id)) throw notFound('Owner not found');
  out.agent_id = int(pick('agent_id')) || null;
  out.email_reminders = pick('email_reminders') === undefined ? 1 : (pick('email_reminders') ? 1 : 0);
  out.whatsapp_reminders = pick('whatsapp_reminders') ? 1 : 0;
  out.due_day = Math.min(28, Math.max(0, int(pick('due_day')))) || null;
  out.due_next_month = pick('due_next_month') ? 1 : 0;
  out.raise_percent = pct(pick('raise_percent'));
  out.next_raise = out.raise_percent > 0 ? (isMonth(pick('next_raise')) ? pick('next_raise') : addMonths(out.start_date, 12).slice(0, 7)) : null;
  out.agreement_expiry = isDate(pick('agreement_expiry')) ? pick('agreement_expiry') : null;
  out.mgmt_fee_pct = out.collect_for === 'owner' ? pct(pick('mgmt_fee_pct')) : 0;
  out.commission_tenant = Math.max(0, int(pick('commission_tenant')));
  out.commission_owner = out.collect_for === 'owner' ? Math.max(0, int(pick('commission_owner'))) : 0;
  out.pay_route = out.collect_for === 'owner' && pick('pay_route') === 'owner_direct' ? 'owner_direct' : 'agency';
  out.default_account_id = int(pick('default_account_id')) || null;
  if (out.default_account_id && !get("SELECT id FROM accounts WHERE id=? AND subtype IN ('cash','bank','custody','online')", out.default_account_id)) throw bad('Choose a cash or bank account for this lease');
  out.unit_details = cleanUnitDetails(pick('unit_details'));
  out.occupation = String(pick('occupation') || '').trim().slice(0, 120) || null;
  out.family_members = String(pick('family_members') || '').trim().slice(0, 1000) || null;
  out.emergency_name = String(pick('emergency_name') || '').trim().slice(0, 120) || null;
  out.emergency_phone = String(pick('emergency_phone') || '').trim().slice(0, 30) || null;
  // agreement terms (v1.178): notice either side, and Pakistan's tenant police registration
  const nm = pick('notice_months');
  out.notice_months = nm === null || nm === undefined || nm === '' ? null : Math.min(24, Math.max(0, int(nm)));
  out.police_status = POLICE_STATUS.includes(pick('police_status')) ? pick('police_status') : null;
  out.police_station = String(pick('police_station') || '').trim().slice(0, 120) || null;
  out.police_ref = String(pick('police_ref') || '').trim().slice(0, 80) || null;
  out.police_date = isDate(pick('police_date')) ? pick('police_date') : null;
  if ((out.mgmt_fee_pct || out.commission_owner) && !out.owner_contact_id) throw bad('Choose the owner to charge the management fee or commission to');
  if (!out.property_id && !out.unit) throw bad('Choose the property or type the unit (for example Flat 3B, Gulberg Heights)');
  return out;
}

/** The renter: an existing contact, or a new one from name / phone / email. */
function renterFor(b, req, { allowNoContact = false } = {}) {
  if (int(b.contact_id)) {
    const c = get('SELECT id FROM contacts WHERE id=?', int(b.contact_id));
    if (!c) throw notFound('Tenant not found');
    return c.id;
  }
  const name = String(b.renter_name || '').trim().slice(0, 120);
  if (!name) throw bad("Choose the tenant or type the new tenant's name");
  const phone = String(b.renter_phone || '').trim().slice(0, 30) || null, email = String(b.renter_email || '').trim().toLowerCase().slice(0, 160) || null;
  const cnic = String(b.renter_cnic || '').trim().slice(0, 20) || null;
  if (!phone && !email && !allowNoContact) throw bad('Enter the tenant’s phone or email so they can be reminded and given portal access');
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw bad('That email address is not valid');
  const dup = (phone && get('SELECT id FROM contacts WHERE phone=?', phone)) || (email && get('SELECT id FROM contacts WHERE lower(email)=?', email)) || (cnic && get('SELECT id FROM contacts WHERE cnic=?', cnic));
  if (dup) return dup.id;
  return Number(run("INSERT INTO contacts(full_name,phone,whatsapp,email,cnic,lead_type,created_by,created_at) VALUES(?,?,?,?,?,'Tenant',?,?)", name, phone, phone, email, cnic, req.user?.id ?? null, now()).lastInsertRowid);
}

export function createLease(b, req, { allowNoContact = false } = {}) {
  const f = cleanLease(b);
  const opening = Math.max(0, int(b.opening_balance));
  if (b.renter_cnic) setRenterCnic(0, b.renter_cnic); // validates the format before anything is saved (contact 0 does not exist)
  return tx(() => {
    ensureRentAccounts();
    const contactId = renterFor(b, req, { allowNoContact });
    const consent = b.whatsapp_consent ? now() : null;
    const no = nextNo('LEASE', 'LS');
    const id = Number(run(`INSERT INTO leases(lease_no,contact_id,property_id,unit,owner_contact_id,agent_id,rent,frequency,start_date,end_date,deposit,late_fee,grace_days,collect_for,email_reminders,whatsapp_reminders,whatsapp_consent_at,status,notes,created_by,created_at,
        due_day,due_next_month,raise_percent,next_raise,agreement_expiry,mgmt_fee_pct,commission_tenant,commission_owner,pay_route,default_account_id,occupation,family_members,emergency_name,emergency_phone,unit_details,notice_months,police_status,police_station,police_ref,police_date)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'active',?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, no, contactId, f.property_id, f.unit, f.owner_contact_id, f.agent_id ?? req.user?.id ?? null, f.rent, f.frequency, f.start_date, f.end_date,
    f.deposit, f.late_fee, f.grace_days, f.collect_for, f.email_reminders, f.whatsapp_reminders, consent, f.notes, req.user?.id ?? null, now(),
    f.due_day, f.due_next_month, f.raise_percent, f.next_raise, f.agreement_expiry, f.mgmt_fee_pct, f.commission_tenant, f.commission_owner, f.pay_route, f.default_account_id, f.occupation, f.family_members, f.emergency_name, f.emergency_phone, f.unit_details, f.notice_months, f.police_status, f.police_station, f.police_ref, f.police_date).lastInsertRowid);
    setRenterCnic(contactId, b.renter_cnic);
    if (opening > 0) run("INSERT INTO rent_charges(lease_id,kind,gen_key,due_date,amount,note,created_by,created_at) VALUES(?,'opening','opening',?,?,?,?,?)", id, isDate(b.opening_date) ? b.opening_date : today(), opening, `Owed before ${f.start_date}`, req.user?.id ?? null, now());
    if (f.commission_tenant > 0) run("INSERT INTO rent_charges(lease_id,kind,gen_key,due_date,amount,note,created_by,created_at) VALUES(?,'commission','commission',?,?,?,?,?)", id, f.start_date, f.commission_tenant, 'Letting commission', req.user?.id ?? null, now());
    if (f.commission_owner > 0) addOwnerEntry({ owner_contact_id: f.owner_contact_id, lease_id: id, kind: 'commission', amount: f.commission_owner, date: f.start_date, note: `Letting commission for ${no}` }, req);
    if (f.deposit > 0) run("INSERT INTO rent_charges(lease_id,kind,gen_key,due_date,amount,note,created_by,created_at) VALUES(?,'deposit','deposit',?,?,?,?,?)", id, f.start_date, f.deposit, 'Security deposit', req.user?.id ?? null, now());
    generateCharges(id);
    const l = lease(id);
    activity(contactId, req.user, 'Lease created', { detail: `${no} — ${leaseTitle(l)}, rent ${money(f.rent)} ${FREQ_LABEL[f.frequency].toLowerCase()}`, entityType: 'lease', entityId: id });
    audit(req, 'Created lease', 'lease', id, `${no} ${l.renter} ${money(f.rent)}`);
    return l;
  });
}

/** The tenant's CNIC / ID number lives on their contact; a lease can set or correct it. */
function setRenterCnic(contactId, v) {
  if (v === undefined || v === null) return;
  const cnic = String(v).trim().slice(0, 20);
  if (!cnic) return;
  let pk = true;
  try { pk = currentRegion().config.region === 'PK'; } catch { /* Pakistan by default */ }
  if (pk && !/^\d{5}-?\d{7}-?\d$/.test(cnic)) throw bad('CNIC must look like 12345-1234567-1');
  run('UPDATE contacts SET cnic=? WHERE id=?', cnic, contactId);
}

/**
 * Taking the owner off a lease (or changing to another owner) is refused while that owner's account still has
 * live entries for this lease (fees, commission, deductions, payouts): they would stay on the old owner's statement
 * with no lease behind them. The message names each kind so staff know what to void first on the owner's page.
 */
function ownerChangeBlockers(old) {
  const rows = all("SELECT kind, COUNT(*) n, SUM(amount) amt FROM owner_entries WHERE lease_id=? AND owner_contact_id=? AND status='active' GROUP BY kind ORDER BY kind", old.id, old.owner_contact_id);
  if (!rows.length) return;
  const name = get('SELECT full_name FROM contacts WHERE id=?', old.owner_contact_id)?.full_name || 'The owner';
  const list = rows.map((r) => `${r.n} ${(OWNER_ENTRY_KINDS[r.kind] || r.kind).toLowerCase()} (${money(r.amt)})`).join(', ');
  throw bad(`${name}'s owner account has entries for this lease: ${list}. Void them on Rentals > Owners > ${name} first, then remove or change the owner.`);
}

export function updateLease(id, b, req) {
  const old = lease(id);
  if (old.status !== 'active') throw bad('This lease has ended');
  const f = cleanLease(b, old);
  if (f.start_date !== old.start_date && get("SELECT 1 FROM rent_charges WHERE lease_id=? AND kind='rent'", id)) throw bad('Rent has already been raised from the old start date; end this lease and create a new one to change it');
  if (old.owner_contact_id && f.owner_contact_id !== old.owner_contact_id) ownerChangeBlockers(old);
  const consent = b.whatsapp_consent === undefined ? old.whatsapp_consent_at : b.whatsapp_consent ? (old.whatsapp_consent_at || now()) : null;
  run(`UPDATE leases SET rent=?,frequency=?,end_date=?,deposit=?,late_fee=?,grace_days=?,collect_for=?,unit=?,notes=?,property_id=?,owner_contact_id=?,agent_id=?,email_reminders=?,whatsapp_reminders=?,whatsapp_consent_at=?,updated_at=?,
      due_day=?,due_next_month=?,raise_percent=?,next_raise=?,agreement_expiry=?,mgmt_fee_pct=?,pay_route=?,default_account_id=?,occupation=?,family_members=?,emergency_name=?,emergency_phone=?,unit_details=?,notice_months=?,police_status=?,police_station=?,police_ref=?,police_date=? WHERE id=?`,
    f.rent, f.frequency, f.end_date, f.deposit, f.late_fee, f.grace_days, f.collect_for, f.unit, f.notes, f.property_id, f.owner_contact_id, f.agent_id ?? old.agent_id, f.email_reminders, f.whatsapp_reminders, consent, now(),
    f.due_day, f.due_next_month, f.raise_percent, f.next_raise, f.agreement_expiry, f.mgmt_fee_pct, f.pay_route, f.default_account_id, f.occupation, f.family_members, f.emergency_name, f.emergency_phone, f.unit_details, f.notice_months, f.police_status, f.police_station, f.police_ref, f.police_date, id);
  setRenterCnic(old.contact_id, b.renter_cnic);
  // a changed deposit adjusts the open deposit charge (never below what was already paid)
  const dep = get("SELECT * FROM rent_charges WHERE lease_id=? AND kind='deposit' AND gen_key='deposit'", id);
  if (dep && f.deposit !== dep.amount) {
    if (f.deposit < dep.paid) throw bad(`The tenant has already paid ${money(dep.paid)} of the deposit`);
    run('UPDATE rent_charges SET amount=?, status=? WHERE id=?', f.deposit, chargeStatus(dep.paid, f.deposit), dep.id);
  } else if (!dep && f.deposit > 0) run("INSERT INTO rent_charges(lease_id,kind,gen_key,due_date,amount,note,created_by,created_at) VALUES(?,'deposit','deposit',?,?,?,?,?)", id, old.start_date, f.deposit, 'Security deposit', req.user?.id ?? null, now());
  generateCharges(id);
  const ownerNote = old.owner_contact_id && f.owner_contact_id !== old.owner_contact_id
    ? `; owner ${get('SELECT full_name FROM contacts WHERE id=?', old.owner_contact_id)?.full_name || old.owner_contact_id} ${f.owner_contact_id ? `→ ${get('SELECT full_name FROM contacts WHERE id=?', f.owner_contact_id)?.full_name}` : 'removed'}` : '';
  audit(req, 'Updated lease', 'lease', id, `${old.lease_no}${f.rent !== old.rent ? ` rent ${money(old.rent)} → ${money(f.rent)} (from the next period)` : ''}${ownerNote}`);
  return lease(id);
}

export function endLease(id, b, req) {
  const l = lease(id);
  if (l.status !== 'active') throw bad('This lease has already ended');
  const date = isDate(b.end_date) ? b.end_date : today();
  const reason = String(b.reason || '').trim().slice(0, 300) || null;
  run("UPDATE leases SET status='ended', end_date=?, end_reason=?, ended_at=?, updated_at=? WHERE id=?", date, reason, now(), now(), id);
  // rent for periods that start after the end date is no longer owed
  run("UPDATE rent_charges SET status='waived', waived_by=?, waived_reason='Lease ended' WHERE lease_id=? AND kind='rent' AND paid=0 AND period_start>? AND status='pending'", req.user?.id ?? null, id, date);
  run('DELETE FROM rent_plan_items WHERE lease_id=? AND charge_id IS NULL', id); // custom plan rows not charged yet
  activity(l.contact_id, req.user, 'Lease ended', { detail: `${l.lease_no}${reason ? ` — ${reason}` : ''}`, entityType: 'lease', entityId: id });
  audit(req, 'Ended lease', 'lease', id, `${l.lease_no} on ${date}${reason ? `: ${reason}` : ''}`);
  return lease(id);
}

/**
 * Delete a lease entered by mistake (wrong tenant, test, duplicate). Refused while money is recorded against it:
 * confirmed or open rent payments, or live owner-account entries; the message names them so staff can void them
 * first (or use End lease to keep the history). Charges, reminders, plan rows and raises go with the lease;
 * declined/voided payments (already reversed) and the lease's documents are removed; voided owner entries stay
 * on the owner's history without the lease. The tenant's contact is kept.
 */
export function deleteLease(id, req) {
  const l = lease(id);
  const blockers = [];
  const pays = all("SELECT status, COUNT(*) n, SUM(amount) amt, GROUP_CONCAT(receipt_no, ', ') receipts FROM rent_payments WHERE lease_id=? AND status NOT IN ('rejected','void') GROUP BY status", id);
  for (const p of pays) {
    if (p.status === 'approved') blockers.push(`${p.n} confirmed rent payment(s) of ${money(p.amt)}${p.receipts ? ` (${p.receipts})` : ''}: void them on the lease's Payments first`);
    else blockers.push(`${p.n} rent payment(s) of ${money(p.amt)} waiting to be checked: decline them in Rentals > Rent Payments first`);
  }
  const entries = all("SELECT kind, COUNT(*) n, SUM(amount) amt FROM owner_entries WHERE lease_id=? AND status='active' GROUP BY kind ORDER BY kind", id);
  if (entries.length) blockers.push(`owner account entries for ${l.owner_name || 'the owner'}: ${entries.map((e) => `${e.n} ${(OWNER_ENTRY_KINDS[e.kind] || e.kind).toLowerCase()} (${money(e.amt)})`).join(', ')}: void them on Rentals > Owners first`);
  if (blockers.length) throw bad(`${l.lease_no} cannot be deleted because it has ${blockers.join('; ')}. To keep the history instead, use End lease.`, { linked: { kind: 'lease', id } });
  for (const d of purgeLeaseRows(id)) removeRef(d).catch(() => {});
  activity(l.contact_id, req.user, 'Lease deleted', { detail: l.lease_no, entityType: 'contact', entityId: l.contact_id });
  audit(req, 'Deleted lease', 'lease', id, `${l.lease_no} · ${l.renter} · ${l.title}${l.owner_name ? ` · owner ${l.owner_name}` : ''}`);
  return { ok: true };
}

/**
 * Remove a lease and its own rows (charges, reminders, plan, raises, documents, void/declined payments). Callers check money first.
 * Returns the stored document paths so the caller removes the files once its own transaction has committed.
 */
export function purgeLeaseRows(id) {
  const docs = all("SELECT path FROM documents WHERE entity_type='lease' AND entity_id=?", id);
  tx(() => {
    const dead = all('SELECT id FROM rent_payments WHERE lease_id=?', id).map((p) => p.id);
    for (const pid of dead) run('DELETE FROM rent_allocations WHERE payment_id=?', pid);
    run('DELETE FROM rent_allocations WHERE charge_id IN (SELECT id FROM rent_charges WHERE lease_id=?)', id);
    run('DELETE FROM rent_payments WHERE lease_id=?', id);
    run('UPDATE owner_entries SET lease_id=NULL WHERE lease_id=?', id);
    run('UPDATE pay_checkouts SET lease_id=NULL WHERE lease_id=?', id);
    run("DELETE FROM documents WHERE entity_type='lease' AND entity_id=?", id);
    run('DELETE FROM rent_charges WHERE lease_id=?', id);
    run('DELETE FROM rent_followups WHERE lease_id=?', id);
    run('DELETE FROM rent_plan_items WHERE lease_id=?', id);
    run('DELETE FROM lease_raises WHERE lease_id=?', id);
    run('DELETE FROM agreements WHERE lease_id=?', id);
    run('DELETE FROM leases WHERE id=?', id);
  });
  return docs.map((d) => d.path).filter(Boolean);
}

export function lease(id) {
  const l = get(`${LEASE_SELECT} WHERE l.id=?`, id);
  if (!l) throw notFound('Lease not found');
  return { ...l, unit_details: jparse(l.unit_details, {}), title: leaseTitle(l), has_portal: !!l.has_portal, ...balances(l.id) };
}

export function balances(leaseId) {
  const t = today();
  const r = get(`SELECT COALESCE(SUM(CASE WHEN status NOT IN ('paid','waived') AND due_date<=? THEN amount-paid END),0) due_now,
      COALESCE(SUM(CASE WHEN status NOT IN ('paid','waived') AND due_date<? THEN amount-paid END),0) overdue,
      COALESCE(SUM(CASE WHEN status NOT IN ('paid','waived') THEN amount-paid END),0) open_total,
      MIN(CASE WHEN status NOT IN ('paid','waived') THEN due_date END) next_due
    FROM rent_charges WHERE lease_id=?`, t, t, leaseId);
  const credit = get("SELECT COALESCE(SUM(unapplied),0) n FROM rent_payments WHERE lease_id=? AND status='approved'", leaseId).n;
  const pending = get(`SELECT COALESCE(SUM(amount),0) n FROM rent_payments WHERE lease_id=? AND status IN ('pending','verifying')`, leaseId).n;
  return { due_now: r.due_now, overdue: r.overdue, open_total: r.open_total, next_due: r.next_due, credit, pending };
}

export function listLeases({ status = 'active', q = '' } = {}) {
  const where = [], args = [];
  if (['active', 'ended'].includes(status)) { where.push('l.status=?'); args.push(status); }
  if (q) { where.push('(c.full_name LIKE ? OR c.phone LIKE ? OR l.lease_no LIKE ? OR p.title LIKE ? OR l.unit LIKE ?)'); const s = `%${String(q).slice(0, 60)}%`; args.push(s, s, s, s, s); }
  return all(`${LEASE_SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY l.status, l.id DESC LIMIT 500`, ...args)
    .map((l) => ({ ...l, title: leaseTitle(l), has_portal: !!l.has_portal, ...balances(l.id) }));
}

// ---------------------------------------------------------------- charges
const chargeStatus = (paid, amount) => (paid >= amount ? 'paid' : paid > 0 ? 'partial' : 'pending');

/**
 * Raise every rent charge whose period starts on or before today + lead days (idempotent: one row per period), a late fee once a
 * rent charge is past its grace days, and apply any advance the renter has paid.
 */
export function generateCharges(leaseId, { upto = null } = {}) {
  const l = get('SELECT * FROM leases WHERE id=?', leaseId);
  if (!l || l.status !== 'active') return 0;
  const step = FREQUENCIES[l.frequency] || 1;
  const until = upto || addDays(today(), rentSettings().lead_days);
  let made = 0;
  if (l.billing === 'custom') made += materializePlan(l, until);
  for (let k = 0; l.billing !== 'custom' && k < 1200; k++) {
    const start = addMonths(l.start_date, k * step);
    if (start > until || (l.end_date && start > l.end_date)) break;
    if (l.auto_from && start < l.auto_from) continue; // covered by an earlier custom plan
    let end = addDays(addMonths(l.start_date, (k + 1) * step), -1);
    if (l.end_date && end > l.end_date) end = l.end_date;
    if (get('SELECT 1 FROM rent_charges WHERE lease_id=? AND gen_key=?', l.id, `rent:${start}`)) continue;
    applyRaise(l, start);
    const r = run("INSERT OR IGNORE INTO rent_charges(lease_id,kind,gen_key,period_start,period_end,due_date,amount,created_at) VALUES(?,'rent',?,?,?,?,?,?)", l.id, `rent:${start}`, start, end, dueDateFor(l, start), l.rent, now());
    if (r.changes) made++;
  }
  if (l.late_fee > 0) {
    for (const c of all("SELECT id, due_date FROM rent_charges WHERE lease_id=? AND kind='rent' AND status IN ('pending','partial') AND due_date<?", l.id, addDays(today(), -l.grace_days))) {
      const r = run("INSERT OR IGNORE INTO rent_charges(lease_id,kind,gen_key,due_date,amount,note,created_at) VALUES(?,'late_fee',?,?,?,?,?)", l.id, `late:${c.id}`, addDays(c.due_date, l.grace_days + 1), l.late_fee, `rent due ${c.due_date}`, now());
      if (r.changes) made++;
    }
  }
  applyAdvance(l);
  return made;
}

/**
 * When rent for a period is due: on the start of the period, or (common in Pakistan) on a fixed day such as the 5th, of the same month
 * or of the month after (rent for October collected by 5 November).
 */
export function dueDateFor(l, start) {
  const base = l.due_next_month ? addMonths(start, FREQUENCIES[l.frequency] || 1) : start;
  return l.due_day ? `${base.slice(0, 8)}${String(Math.min(28, l.due_day)).padStart(2, '0')}` : base;
}

/** The yearly increase: the first rent raised in (or after) the raise month goes up by the lease's percentage; the next raise is a year later. */
function applyRaise(l, start) {
  if (!(l.raise_percent > 0) || !l.next_raise || start.slice(0, 7) < l.next_raise) return;
  const from = l.rent, to = Math.round(from * (1 + l.raise_percent / 100));
  const month = l.next_raise;
  let next = month;
  while (next <= start.slice(0, 7)) next = addMonths(`${next}-01`, 12).slice(0, 7);
  run('UPDATE leases SET rent=?, next_raise=?, updated_at=? WHERE id=?', to, next, now(), l.id);
  run('INSERT INTO lease_raises(lease_id,from_rent,to_rent,percent,month,created_at) VALUES(?,?,?,?,?,?)', l.id, from, to, l.raise_percent, start.slice(0, 7), now());
  l.rent = to; l.next_raise = next;
  try {
    activity(l.contact_id, null, 'Rent increased', { detail: `${l.lease_no}: ${money(from)} → ${money(to)} (${l.raise_percent}% yearly increase from ${monthOf(start)})`, entityType: 'lease', entityId: l.id });
    notifyPerm('payments', 'view', 'payment', 'Yearly rent increase applied', `${l.lease_no}: ${money(from)} → ${money(to)} from ${monthOf(start)}`, `/rentals/leases/${l.id}`, { dedupe: `rent-raise-${l.id}-${start}` });
  } catch { /* the increase stands even if the notice fails */ }
}

/** Settle open charges from money the renter paid ahead (Advance Rent Received → income / owners / deposits). */
function applyAdvance(l) {
  const credits = all("SELECT id, unapplied, receipt_no FROM rent_payments WHERE lease_id=? AND status='approved' AND unapplied>0 ORDER BY id", l.id);
  if (!credits.length) return;
  const open = all("SELECT * FROM rent_charges WHERE lease_id=? AND status IN ('pending','partial') AND due_date<=? ORDER BY due_date, id", l.id, addDays(today(), rentSettings().lead_days));
  for (const c of open) {
    let need = c.amount - c.paid;
    for (const p of credits) {
      if (need <= 0) break;
      if (p.unapplied <= 0) continue;
      const take = Math.min(need, p.unapplied);
      const jid = postJournal({ date: today(), memo: `Advance rent applied — ${l.lease_no} (${p.receipt_no})`, refType: 'rent_payment', refId: p.id, lines: [{ account: '2670', debit: take, contactId: l.contact_id }, { account: creditAccount(l, c.kind), credit: take, contactId: l.contact_id }] });
      run('INSERT INTO rent_allocations(payment_id,charge_id,amount,journal_id,created_at) VALUES(?,?,?,?,?)', p.id, c.id, take, jid, now());
      run('UPDATE rent_payments SET unapplied=unapplied-? WHERE id=?', take, p.id);
      p.unapplied -= take; need -= take;
      const paid = c.amount - need;
      run('UPDATE rent_charges SET paid=?, status=? WHERE id=?', paid, chargeStatus(paid, c.amount), c.id);
      chargeManagementFee(l, p.id, OWNER_KINDS.includes(c.kind) ? take : 0, today());
    }
  }
}

/**
 * The agency's management fee: a percentage of the owner's rent the agency collected (or that was paid straight to the owner), kept
 * from what is held for the owner. Linked to the payment so a voided receipt takes the fee back too.
 */
function chargeManagementFee(l, paymentId, rentAmount, date) {
  if (!(l.mgmt_fee_pct > 0) || !l.owner_contact_id || l.collect_for !== 'owner' || rentAmount <= 0) return;
  const fee = Math.round(rentAmount * l.mgmt_fee_pct / 100);
  if (fee <= 0) return;
  addOwnerEntry({ owner_contact_id: l.owner_contact_id, lease_id: l.id, payment_id: paymentId, kind: 'fee', amount: fee, date, note: `Management fee ${l.mgmt_fee_pct}% of ${money(rentAmount)} (${l.lease_no})` }, null);
}

// ---------------------------------------------------------------- owner accounts
export const OWNER_ENTRY_KINDS = {
  addition: 'Additional payment for the owner', fee: 'Management fee', commission: 'Letting commission', deduction: 'Other deduction (kept by us)',
  expense: 'Paid on the owner\u2019s behalf', payout: 'Paid to the owner',
};
/** Kinds that reduce what the agency holds for the owner. */
export const OWNER_DEDUCTIONS = ['fee', 'commission', 'deduction', 'expense'];
const NEEDS_ACCOUNT = ['addition', 'expense', 'payout'];

/**
 * One line on an owner's account, with its journal: an addition (money received for the owner) debits the bank and credits Rent
 * Collected for Owners (2650); a fee, commission or other deduction moves 2650 to Management & Letting Fees (4610); an expense paid
 * for the owner or a payout to the owner debits 2650 and credits the bank.
 */
export function addOwnerEntry(b, req) {
  const kind = OWNER_ENTRY_KINDS[b.kind] ? b.kind : null;
  if (!kind) throw bad('Choose what this entry is');
  const amount = int(b.amount);
  if (amount <= 0) throw bad('Enter the amount');
  const owner = get('SELECT id, full_name FROM contacts WHERE id=?', int(b.owner_contact_id));
  if (!owner) throw notFound('Owner not found');
  const leaseId = int(b.lease_id) || null;
  if (leaseId && !get('SELECT id FROM leases WHERE id=? AND owner_contact_id=?', leaseId, owner.id)) throw notFound('That lease does not belong to this owner');
  const date = isDate(b.date) ? b.date : today();
  const month = isMonth(b.month) ? b.month : date.slice(0, 7);
  const note = String(b.note || '').trim().slice(0, 300) || null;
  let acc = null;
  if (NEEDS_ACCOUNT.includes(kind)) acc = assertTreasury(int(b.account_id));
  ensureRentAccounts();
  const label = `${OWNER_ENTRY_KINDS[kind]} — ${owner.full_name}${note ? `: ${note}` : ''}`.slice(0, 200);
  const lines = kind === 'addition' ? [{ account: acc.id, debit: amount }, { account: '2650', credit: amount, contactId: owner.id }]
    : ['fee', 'commission', 'deduction'].includes(kind) ? [{ account: '2650', debit: amount, contactId: owner.id }, { account: '4610', credit: amount, contactId: owner.id }]
      : [{ account: '2650', debit: amount, contactId: owner.id }, { account: acc.id, credit: amount }];
  const jid = postJournal({ date, memo: label, refType: 'owner_entry', refId: null, userId: req?.user?.id, lines });
  const id = Number(run('INSERT INTO owner_entries(owner_contact_id,lease_id,month,date,kind,amount,account_id,journal_id,payment_id,note,created_by,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',
    owner.id, leaseId, month, date, kind, amount, acc?.id ?? null, jid, int(b.payment_id) || null, note, req?.user?.id ?? null, now()).lastInsertRowid);
  if (req) audit(req, `Owner account: ${OWNER_ENTRY_KINDS[kind].toLowerCase()}`, 'contact', owner.id, `${owner.full_name} ${money(amount)}${note ? ` ${note}` : ''}`);
  return id;
}

export function voidOwnerEntry(id, reason, req) {
  const e = get('SELECT * FROM owner_entries WHERE id=?', id);
  if (!e) throw notFound('Entry not found');
  if (e.status !== 'active') throw bad('This entry is already void');
  if (e.payment_id && req) throw bad('This fee belongs to a rent receipt; void the receipt instead');
  const why = String(reason || '').trim().slice(0, 300);
  if (!why) throw bad('A reason is required');
  if (e.journal_id && !get('SELECT id FROM journals WHERE reversal_of=?', e.journal_id)) reverseJournal(e.journal_id, `Void of owner entry: ${why}`, req?.user?.id ?? null);
  run("UPDATE owner_entries SET status='void', void_reason=? WHERE id=?", why, id);
  if (req) audit(req, 'Voided owner entry', 'contact', e.owner_contact_id, `${OWNER_ENTRY_KINDS[e.kind]} ${money(e.amount)}: ${why}`);
}

export function addCharge(leaseId, b, req) {
  const l = lease(leaseId);
  if (l.status !== 'active') throw bad('This lease has ended');
  const amount = int(b.amount);
  if (amount <= 0) throw bad('Enter the amount');
  const kind = ['other', 'late_fee'].includes(b.kind) ? b.kind : 'other';
  const note = String(b.note || '').trim().slice(0, 200);
  if (!note) throw bad('Say what the charge is for (for example Maintenance, Electricity bill)');
  const due = isDate(b.due_date) ? b.due_date : today();
  const id = Number(run('INSERT INTO rent_charges(lease_id,kind,due_date,amount,note,created_by,created_at) VALUES(?,?,?,?,?,?,?)', leaseId, kind, due, amount, note, req.user.id, now()).lastInsertRowid);
  applyAdvance(get('SELECT * FROM leases WHERE id=?', leaseId));
  audit(req, 'Added lease charge', 'lease', leaseId, `${l.lease_no} ${note} ${money(amount)}`);
  return id;
}

export function waiveCharge(id, reason, req) {
  const c = get('SELECT * FROM rent_charges WHERE id=?', id);
  if (!c) throw notFound('Charge not found');
  if (['paid', 'waived'].includes(c.status)) throw bad('This charge is already settled');
  if (c.paid > 0) throw bad('Part of this charge is paid; void that receipt first, or add a credit instead');
  const why = String(reason || '').trim().slice(0, 200);
  if (!why) throw bad('A reason is required');
  run("UPDATE rent_charges SET status='waived', waived_by=?, waived_reason=? WHERE id=?", req.user.id, why, id);
  audit(req, 'Waived lease charge', 'rent_charge', id, `${CHARGE_KINDS[c.kind]} ${money(c.amount)}: ${why}`);
}

/**
 * Waive several open charges of one lease at once, with one reason. Charges that are part paid, settled, or have a payment being
 * checked are left as they are and reported back, so one awkward row never blocks the rest.
 */
export function waiveCharges(leaseId, chargeIds, reason, req) {
  const l = lease(leaseId);
  const ids = idList(chargeIds);
  if (!ids.length) throw bad('Choose the charges to waive');
  if (ids.length > 500) throw bad('Waive up to 500 charges at a time');
  const why = String(reason || '').trim().slice(0, 200);
  if (!why) throw bad('A reason is required');
  const rows = all(`SELECT * FROM rent_charges WHERE lease_id=? AND id IN (${ids.map(() => '?').join(',')}) ORDER BY due_date, id`, l.id, ...ids);
  if (rows.length !== ids.length) throw notFound('Some of these charges are not on this lease');
  const busy = pendingByCharge(l.id);
  const waived = [], skipped = [];
  tx(() => {
    for (const c of rows) {
      const why2 = ['paid', 'waived'].includes(c.status) ? 'already settled' : c.paid > 0 ? 'part paid; void that receipt first' : busy.has(c.id) ? 'a payment for it is being checked' : null;
      if (why2) { skipped.push({ id: c.id, label: chargeLabel(c), reason: why2 }); continue; }
      run("UPDATE rent_charges SET status='waived', waived_by=?, waived_reason=? WHERE id=?", req.user.id, why, c.id);
      waived.push(c);
    }
  });
  const amount = waived.reduce((a, c) => a + c.amount, 0);
  if (waived.length) {
    audit(req, 'Waived lease charges', 'lease', l.id, `${l.lease_no}: ${waived.length} charge(s), ${money(amount)} (${waived.map(chargeLabel).join(', ').slice(0, 300)}): ${why}`);
    activity(l.contact_id, req.user, 'Rent charges waived', { detail: `${l.lease_no}: ${waived.length} charge(s), ${money(amount)} — ${why}`, entityType: 'lease', entityId: l.id });
  }
  return { waived: waived.length, amount, skipped };
}

/** Change the amount, due date or wording of one open charge (for example a discounted month). The reason goes to the audit log. */
export function editCharge(id, b, req) {
  const c = get('SELECT * FROM rent_charges WHERE id=?', id);
  if (!c) throw notFound('Charge not found');
  const l = lease(c.lease_id);
  if (l.status !== 'active') throw bad('This lease has ended');
  if (!['pending', 'partial'].includes(c.status)) throw bad('Only charges that are still owed can be changed');
  if (pendingByCharge(c.lease_id).has(c.id)) throw bad('A payment for this charge is being checked; finish that first');
  const amount = b.amount === undefined || b.amount === '' ? c.amount : int(b.amount);
  if (amount <= 0) throw bad('Enter the amount; to cancel the charge, waive it instead');
  if (amount < c.paid) throw bad(`${money(c.paid)} is already paid on this charge, so the amount cannot be less than that`);
  const due = b.due_date === undefined || b.due_date === '' ? c.due_date : b.due_date;
  if (!isDate(due)) throw bad('The due date is not a valid date');
  const note = b.note === undefined ? c.note : String(b.note || '').trim().slice(0, 200) || null;
  if (c.kind === 'other' && !note) throw bad('Say what the charge is for');
  const why = String(b.reason || '').trim().slice(0, 200);
  if (!why) throw bad('Say why the charge is being changed');
  run('UPDATE rent_charges SET amount=?, due_date=?, note=?, status=? WHERE id=?', amount, due, note, chargeStatus(c.paid, amount), id);
  const was = `${money(c.amount)} due ${c.due_date}`, now_ = `${money(amount)} due ${due}`;
  audit(req, 'Changed lease charge', 'rent_charge', id, `${l.lease_no} ${chargeLabel(c)}: ${was} → ${now_}${note !== c.note ? ` (now "${note || chargeLabel({ ...c, note: null })}")` : ''}: ${why}`);
  applyAdvance(get('SELECT * FROM leases WHERE id=?', c.lease_id));
  return { ok: true };
}

// ---------------------------------------------------------------- custom rent plan (v1.166)
const PLAN_KINDS = ['rent', 'other'];
const planMonth = (it) => String(it.period_start || it.due_date).slice(0, 7);

/** Charge every plan row that is now within the lead days (once each: gen_key plan:<row id>). */
function materializePlan(l, until) {
  let made = 0;
  for (const it of all('SELECT * FROM rent_plan_items WHERE lease_id=? AND charge_id IS NULL AND due_date<=? ORDER BY due_date, id', l.id, until)) {
    const key = `plan:${it.id}`;
    const r = run('INSERT OR IGNORE INTO rent_charges(lease_id,kind,gen_key,period_start,period_end,due_date,amount,note,created_by,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)',
      l.id, it.kind, key, it.period_start, it.period_end, it.due_date, it.amount, it.label, it.created_by, now());
    const cid = r.changes ? Number(r.lastInsertRowid) : get('SELECT id FROM rent_charges WHERE lease_id=? AND gen_key=?', l.id, key).id;
    run('UPDATE rent_plan_items SET charge_id=? WHERE id=?', cid, it.id);
    if (r.changes) made++;
  }
  return made;
}

/** The lease's rent plan: standard (the rent repeats every period) or custom (the agency's own rows), with what each row has become. */
export function rentPlan(leaseId) {
  const l = lease(leaseId);
  const items = all(`SELECT pi.*, rc.status charge_status, rc.paid charge_paid, rc.amount charge_amount, rc.due_date charge_due FROM rent_plan_items pi LEFT JOIN rent_charges rc ON rc.id=pi.charge_id
    WHERE pi.lease_id=? ORDER BY pi.due_date, pi.id`, l.id).map((it) => ({ ...it, charged: !!it.charge_id, label_text: chargeLabel({ ...it, note: it.label }) }));
  const last = get("SELECT MAX(COALESCE(period_start, due_date)) d FROM rent_charges WHERE lease_id=? AND kind='rent' AND status<>'waived'", l.id).d;
  return { billing: l.billing || 'standard', items, rent: l.rent, frequency: l.frequency, start_date: l.start_date, end_date: l.end_date, due_day: l.due_day, due_next_month: !!l.due_next_month,
    last_rent_month: last ? last.slice(0, 7) : null, upcoming: items.filter((i) => !i.charged).length, upcoming_total: items.filter((i) => !i.charged).reduce((a, i) => a + i.amount, 0) };
}

/**
 * Save the plan. Custom: rows not charged yet are replaced by `items`; rows already charged stay (change those on Open charges).
 * A rent row may not bill a month that already has rent on this lease. Standard: rows not charged yet are dropped and the
 * normal rent picks up after the last month the custom plan charged.
 */
export function saveRentPlan(leaseId, b, req) {
  const l = lease(leaseId);
  if (l.status !== 'active') throw bad('This lease has ended');
  const billing = b.billing === 'custom' ? 'custom' : 'standard';
  if (billing === 'standard') {
    tx(() => {
      run('DELETE FROM rent_plan_items WHERE lease_id=? AND charge_id IS NULL', l.id);
      const lastPlan = get("SELECT MAX(COALESCE(period_end, due_date)) d FROM rent_plan_items WHERE lease_id=? AND kind='rent'", l.id).d;
      const from = lastPlan ? addDays(lastPlan, 1) : null;
      run('UPDATE leases SET billing=?, auto_from=?, updated_at=? WHERE id=?', 'standard', [l.auto_from, from].filter(Boolean).sort().pop() || null, now(), l.id);
    });
    if (l.billing === 'custom') audit(req, 'Rent plan set to standard', 'lease', l.id, `${l.lease_no}: ${money(l.rent)} ${FREQ_LABEL[l.frequency].toLowerCase()}`);
    generateCharges(l.id);
    return rentPlan(l.id);
  }
  const raw = Array.isArray(b.items) ? b.items : [];
  if (raw.length > 360) throw bad('A plan can have up to 360 rows');
  const kept = all('SELECT * FROM rent_plan_items WHERE lease_id=? AND charge_id IS NOT NULL', l.id);
  const taken = new Set([
    ...all("SELECT period_start, due_date FROM rent_charges WHERE lease_id=? AND kind='rent' AND status<>'waived'", l.id).map(planMonth),
  ]);
  const seen = new Set();
  const rows = raw.map((x, i) => {
    const n = i + 1;
    const kind = PLAN_KINDS.includes(x.kind) ? x.kind : 'rent';
    const amount = int(x.amount);
    if (amount <= 0) throw bad(`Row ${n}: enter the amount`);
    if (!isDate(x.due_date)) throw bad(`Row ${n}: enter the due date`);
    const ps = x.period_start ? String(x.period_start) : null, pe = x.period_end ? String(x.period_end) : null;
    if ((ps && !isDate(ps)) || (pe && !isDate(pe))) throw bad(`Row ${n}: the period dates are not valid`);
    if (ps && pe && pe < ps) throw bad(`Row ${n}: the period ends before it starts`);
    const label = String(x.label || '').trim().slice(0, 200) || null;
    if (kind === 'other' && !label) throw bad(`Row ${n}: say what the charge is for`);
    if (l.end_date && x.due_date > addMonths(l.end_date, 1)) throw bad(`Row ${n} is due after the lease ends (${l.end_date})`);
    const row = { kind, amount, due_date: x.due_date, period_start: kind === 'rent' ? ps || `${x.due_date.slice(0, 7)}-01` : ps, period_end: pe, label };
    if (kind === 'rent') {
      const m = planMonth(row);
      if (taken.has(m)) throw bad(`Row ${n}: rent for ${monthOf(`${m}-01`)} is already charged on this lease. Leave that month out, or waive the existing charge first.`);
      if (seen.has(m)) throw bad(`Row ${n}: ${monthOf(`${m}-01`)} appears twice in the plan`);
      seen.add(m);
    }
    return row;
  });
  if (!rows.length && !kept.length) throw bad('Add at least one row to the plan');
  tx(() => {
    run('DELETE FROM rent_plan_items WHERE lease_id=? AND charge_id IS NULL', l.id);
    for (const r of rows) run('INSERT INTO rent_plan_items(lease_id,kind,due_date,period_start,period_end,amount,label,created_by,created_at) VALUES(?,?,?,?,?,?,?,?,?)', l.id, r.kind, r.due_date, r.period_start, r.period_end, r.amount, r.label, req.user?.id ?? null, now());
    run("UPDATE leases SET billing='custom', updated_at=? WHERE id=?", now(), l.id);
  });
  const total = rows.reduce((a, r) => a + r.amount, 0);
  audit(req, 'Saved custom rent plan', 'lease', l.id, `${l.lease_no}: ${rows.length} upcoming row(s), ${money(total)}${rows.length ? `, ${rows[0].due_date} to ${rows[rows.length - 1].due_date}` : ''}`);
  activity(l.contact_id, req.user, 'Custom rent plan saved', { detail: `${l.lease_no}: ${rows.length} row(s), ${money(total)}`, entityType: 'lease', entityId: l.id });
  generateCharges(l.id);
  return rentPlan(l.id);
}

/** Open charges of one lease with the state the renter and staff see. */
export function openCharges(leaseId) {
  const t = today(), s = rentSettings();
  const pend = pendingByCharge(leaseId);
  return all("SELECT * FROM rent_charges WHERE lease_id=? AND status IN ('pending','partial') ORDER BY due_date, id", leaseId).map((c) => {
    const p = pend.get(c.id);
    const days = Math.round((Date.parse(c.due_date) - Date.parse(t)) / 864e5);
    const state = p ? (p.status === 'verifying' ? 'verifying' : 'in_process') : c.due_date < t ? 'overdue' : days <= Math.max(s.remind_before, 3) ? 'due' : 'upcoming';
    return { ...c, label: chargeLabel(c), remaining: c.amount - c.paid, days, state, payment_id: p?.id || null };
  });
}
function pendingByCharge(leaseId) {
  const m = new Map();
  for (const p of all("SELECT id, status, charge_ids FROM rent_payments WHERE lease_id=? AND status IN ('pending','verifying')", leaseId)) for (const id of jparse(p.charge_ids, [])) if (!m.has(id)) m.set(id, p);
  return m;
}
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthOf = (d) => `${MONTHS[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;
export function chargeLabel(c) {
  if (c.kind === 'rent' && c.note) return c.note;
  if (c.kind === 'rent') return !c.period_end || addMonths(c.period_start, 1) > c.period_end ? `Rent ${monthOf(c.period_start || c.due_date)}` : `Rent ${monthOf(c.period_start)} to ${monthOf(c.period_end)}`;
  if (c.kind === 'other' && c.note) return c.note;
  return c.note && c.note !== CHARGE_KINDS[c.kind] ? `${CHARGE_KINDS[c.kind]}: ${c.note}` : CHARGE_KINDS[c.kind];
}

/** Statement of one lease: charges (debit) and confirmed payments (credit) with a running balance. */
export function leaseLedger(leaseId) {
  const rows = [
    ...all("SELECT id, kind, gen_key, due_date date, amount, status, note, period_start, period_end, paid FROM rent_charges WHERE lease_id=? AND status<>'waived' AND due_date<=? ORDER BY due_date, id", leaseId, addDays(today(), rentSettings().lead_days))
      .map((c) => ({ type: 'charge', id: c.id, date: c.date, ref: '', description: chargeLabel({ ...c, due_date: c.date }), debit: c.amount, credit: 0, status: c.status })),
    ...all("SELECT id, paid_date date, COALESCE(received_amount, amount) amount, receipt_no, method FROM rent_payments WHERE lease_id=? AND status='approved' ORDER BY paid_date, id", leaseId)
      .map((p) => ({ type: 'payment', id: p.id, date: p.date, ref: p.receipt_no, description: `Payment received (${p.method})`, debit: 0, credit: p.amount })),
  ].sort((a, b) => a.date.localeCompare(b.date) || (a.type === 'charge' ? -1 : 1));
  let bal = 0;
  return rows.map((r) => { bal += r.debit - r.credit; return { ...r, balance: bal }; });
}

// ---------------------------------------------------------------- payments
const pclean = (b) => ({
  method: String(b.method || ''), txn: String(b.txn_id || '').trim().slice(0, 80), bank: String(b.bank || '').trim().slice(0, 80), chq: String(b.cheque_no || '').trim().slice(0, 40),
  note: String(b.note || '').trim().slice(0, 500) || null, date: isDate(b.paid_date) ? b.paid_date : today(),
});
function checkMethod(p) {
  if (!PAYMENT_METHODS.includes(p.method)) throw bad('Choose how the rent was paid');
  if (ONLINE.includes(p.method) && (!p.txn || !p.bank)) throw bad('Enter the transaction ID and the bank / channel it was paid from');
  if (p.method === 'Cheque' && (!p.chq || !p.bank)) throw bad('Enter the cheque number and bank');
  if (p.date > today()) throw bad('The payment date cannot be in the future');
  if (p.txn && all("SELECT txn_id FROM rent_payments WHERE status IN ('pending','verifying','approved') AND txn_id IS NOT NULL").some((x) => normTxn(x.txn_id) === normTxn(p.txn))) throw bad('This transaction ID was already submitted');
}
function ownCharges(leaseId, ids) {
  if (!ids.length) return [];
  const rows = all(`SELECT * FROM rent_charges WHERE id IN (${ids.map(() => '?').join(',')}) AND lease_id=? AND status IN ('pending','partial')`, ...ids, leaseId);
  if (rows.length !== ids.length) throw notFound('One of the selected charges was not found or is already paid');
  return rows;
}
const idList = (v) => [...new Set((Array.isArray(v) ? v : String(v || '').split(',')).map((x) => int(x)).filter(Boolean))];

/** The renter reports a rent payment from the portal (proof attached); staff verify it. */
export function submitRentPayment(req, b, slipPath) {
  const contactId = req.user.contact_id;
  const l = get("SELECT * FROM leases WHERE id=? AND contact_id=?", int(b.lease_id), contactId);
  if (!l) throw notFound('Lease not found');
  const ids = idList(b.charge_ids);
  const charges = ownCharges(l.id, ids);
  const busy = pendingByCharge(l.id);
  if (ids.some((i) => busy.has(i))) throw bad('A payment for one of these is already being checked');
  const amount = int(b.amount) || charges.reduce((a, c) => a + c.amount - c.paid, 0);
  if (amount <= 0) throw bad('Enter the amount you paid');
  const p = pclean(b);
  checkMethod(p);
  const id = Number(run(`INSERT INTO rent_payments(lease_id,contact_id,amount,method,txn_id,bank,cheque_no,paid_date,note,slip_path,charge_ids,source,status,created_by,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,'portal','pending',?,?)`,
    l.id, contactId, amount, p.method, p.txn || null, p.bank || null, p.chq || null, p.date, p.note, slipPath || null, JSON.stringify(ids), req.user.id, now()).lastInsertRowid);
  const who = get('SELECT full_name FROM contacts WHERE id=?', contactId)?.full_name;
  notifyPerm('payments', 'create', 'payment', 'Rent payment to verify', `${payRef(id)} · ${who}: ${money(amount)} via ${p.method} for ${l.lease_no}`, '/rentals/payments');
  audit(req, 'Tenant reported a rent payment', 'rent_payment', id, `${payRef(id)} ${who} ${money(amount)} ${p.method}`);
  return { id, ref: payRef(id) };
}
export const payRef = (id) => `RNT-${String(id).padStart(5, '0')}`;

/** Staff record a payment they received themselves (cash at the office, cheque, transfer they already see): confirmed at once. */
export function recordRentPayment(leaseId, b, req) {
  const l = lease(leaseId);
  const amount = int(b.amount);
  if (amount <= 0) throw bad('Enter the amount received');
  const p = pclean(b);
  if (b.direct_to_owner && ONLINE.includes(p.method) && !p.txn) p.txn = '';
  if (!(b.direct_to_owner && p.method === 'Other')) checkMethod(p);
  else if (p.date > today()) throw bad('The payment date cannot be in the future');
  const ids = idList(b.charge_ids);
  ownCharges(l.id, ids);
  return tx(() => {
    const id = Number(run(`INSERT INTO rent_payments(lease_id,contact_id,amount,method,txn_id,bank,cheque_no,paid_date,note,charge_ids,source,status,created_by,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,'staff','pending',?,?)`,
      l.id, l.contact_id, amount, p.method, p.txn || null, p.bank || null, p.chq || null, p.date, p.note, JSON.stringify(ids), req.user.id, now()).lastInsertRowid);
    const direct = b.direct_to_owner === true || b.direct_to_owner === 1 || b.direct_to_owner === '1';
    approveRentPayment(id, { account_id: b.account_id, direct_to_owner: direct, verified_channel: direct ? 'Paid directly to the owner' : 'Received by staff', received_date: p.date }, req);
    return id;
  });
}

export function startVerifying(id, req) {
  const p = get('SELECT * FROM rent_payments WHERE id=?', id);
  if (!p) throw notFound('Payment not found');
  if (p.status !== 'pending') throw bad('This payment is not waiting for verification');
  run("UPDATE rent_payments SET status='verifying' WHERE id=?", id);
  notify(renterUsers(p.contact_id), 'payment', 'Rent payment under verification', `${payRef(id)} · ${money(p.amount)}: we are confirming it with the bank / wallet.`, '/portal/rent');
  audit(req, 'Rent payment moved to verification', 'rent_payment', id, payRef(id));
}

/** Confirm a payment: allocate it (chosen charges first, then the oldest), post it, issue the RR receipt and tell the renter. */
export function approveRentPayment(id, b, req, { auto = false } = {}) {
  const p = get('SELECT * FROM rent_payments WHERE id=?', id);
  if (!p) throw notFound('Payment not found');
  if (!OPEN_PAYMENT.includes(p.status)) throw bad('This payment was already decided');
  const direct = !!b.direct_to_owner;
  const acc = direct ? null : assertTreasury(int(b.account_id));
  const channel = String(b.verified_channel || '').trim().slice(0, 80);
  if (!channel) throw bad(`Say where you verified the payment (${verifyChannelsHint(currentRegion().config)})`);
  const amount = int(b.amount) || p.amount;
  if (amount <= 0) throw bad('Enter the amount received');
  const date = isDate(b.received_date) ? b.received_date : p.paid_date;
  const l = get('SELECT * FROM leases WHERE id=?', p.lease_id);
  if (direct && (l.collect_for !== 'owner' || !l.owner_contact_id)) throw bad('Only rent of an owner’s property can be paid directly to the owner');
  return tx(() => {
    ensureRentAccounts();
    const wanted = jparse(p.charge_ids, []);
    const open = all("SELECT * FROM rent_charges WHERE lease_id=? AND status IN ('pending','partial') ORDER BY due_date, id", l.id);
    const ordered = [...open.filter((c) => wanted.includes(c.id)), ...open.filter((c) => !wanted.includes(c.id) && c.due_date <= addDays(today(), rentSettings().lead_days))];
    let left = amount;
    const allocs = [];
    // paid straight to the owner: only the owner's rent can be settled that way, and the agency's books do not move
    const pool = direct ? ordered.filter((c) => OWNER_KINDS.includes(c.kind)) : ordered;
    for (const c of pool) { if (left <= 0) break; const take = Math.min(left, c.amount - c.paid); allocs.push({ c, take }); left -= take; }
    if (direct && left > 0) throw bad(`Only ${money(amount - left)} of rent is open for this lease; a payment straight to the owner cannot be more than that`);
    const byAcc = new Map();
    for (const a of allocs) { const k = creditAccount(l, a.c.kind); byAcc.set(k, (byAcc.get(k) || 0) + a.take); }
    if (left > 0) byAcc.set('2670', (byAcc.get('2670') || 0) + left);
    const no = nextNo('RENTRCPT', 'RR');
    const jid = direct ? null : postJournal({ date, memo: `Rent receipt ${no} — ${l.lease_no}`, refType: 'rent_payment', refId: id, userId: req.user?.id,
      lines: [{ account: acc.id, debit: amount }, ...[...byAcc].map(([account, credit]) => ({ account, credit, contactId: l.contact_id }))] });
    for (const a of allocs) {
      run('INSERT INTO rent_allocations(payment_id,charge_id,amount,journal_id,created_at) VALUES(?,?,?,?,?)', id, a.c.id, a.take, jid, now());
      const paid = a.c.paid + a.take;
      run('UPDATE rent_charges SET paid=?, status=? WHERE id=?', paid, chargeStatus(paid, a.c.amount), a.c.id);
    }
    const note = String(b.verified_note || '').trim().slice(0, 300);
    run(`UPDATE rent_payments SET status='approved', receipt_no=?, account_id=?, journal_id=?, received_amount=?, unapplied=?, verified_channel=?, verified_ref=?, note=COALESCE(note, ?), paid_date=?, decided_by=?, decided_at=?, direct_to_owner=? WHERE id=?`,
      no, acc?.id ?? null, jid, amount, left, channel, String(b.verified_ref || '').trim().slice(0, 100) || null, note || null, date, req.user?.id ?? null, now(), direct ? 1 : 0, id);
    chargeManagementFee(l, id, allocs.filter((a) => OWNER_KINDS.includes(a.c.kind)).reduce((s2, a) => s2 + a.take, 0), date);
    activity(l.contact_id, req.user, 'Rent received', { detail: `${no} — ${money(amount)} (${p.method}) for ${l.lease_no}`, entityType: 'rent_payment', entityId: id });
    audit(req, auto ? 'Rent payment confirmed automatically' : 'Confirmed rent payment', 'rent_payment', id, `${no} ${money(amount)} ${channel}`);
    notify(renterUsers(l.contact_id), 'payment', 'Rent received — receipt ready', `${money(amount)} · receipt ${no}. Open Rent to view or download it.`, '/portal/rent');
    try { emailReceipt(id); } catch { /* the receipt stands even if the email cannot be queued */ }
    return no;
  });
}

export function rejectRentPayment(id, reason, req) {
  const p = get('SELECT * FROM rent_payments WHERE id=?', id);
  if (!p) throw notFound('Payment not found');
  if (!OPEN_PAYMENT.includes(p.status)) throw bad('This payment was already decided');
  const why = String(reason || '').trim();
  if (!why) throw bad('Tell the tenant why — a reason is required');
  run("UPDATE rent_payments SET status='rejected', reject_reason=?, decided_by=?, decided_at=? WHERE id=?", why.slice(0, 400), req.user.id, now(), id);
  notify(renterUsers(p.contact_id), 'payment', 'Rent payment could not be confirmed', `${payRef(id)} · ${money(p.amount)}: ${why}`, '/portal/rent');
  audit(req, 'Declined rent payment', 'rent_payment', id, why);
}

/** Undo a confirmed payment entered by mistake: the journal is reversed and the charges it settled open again. */
export function voidRentPayment(id, reason, req) {
  const p = get('SELECT * FROM rent_payments WHERE id=?', id);
  if (!p) throw notFound('Payment not found');
  if (p.status !== 'approved') throw bad('Only a confirmed payment can be voided');
  const why = String(reason || '').trim().slice(0, 300);
  if (!why) throw bad('A reason is required');
  return tx(() => {
    for (const a of all('SELECT * FROM rent_allocations WHERE payment_id=?', id)) {
      const c = get('SELECT * FROM rent_charges WHERE id=?', a.charge_id);
      const paid = Math.max(0, c.paid - a.amount);
      run('UPDATE rent_charges SET paid=?, status=? WHERE id=?', paid, c.status === 'waived' ? 'waived' : chargeStatus(paid, c.amount), c.id);
    }
    for (const j of [...new Set(all('SELECT journal_id FROM rent_allocations WHERE payment_id=? AND journal_id IS NOT NULL', id).map((x) => x.journal_id).concat(p.journal_id ? [p.journal_id] : []))]) {
      if (!get('SELECT id FROM journals WHERE reversal_of=?', j)) reverseJournal(j, `Void of rent receipt ${p.receipt_no}: ${why}`, req.user.id);
    }
    run('DELETE FROM rent_allocations WHERE payment_id=?', id);
    for (const e of all("SELECT id FROM owner_entries WHERE payment_id=? AND status='active'", id)) voidOwnerEntry(e.id, `Rent receipt ${p.receipt_no} voided`, null);
    run("UPDATE rent_payments SET status='void', unapplied=0, void_reason=?, decided_by=?, decided_at=? WHERE id=?", why, req.user.id, now(), id);
    audit(req, 'Voided rent receipt', 'rent_payment', id, `${p.receipt_no}: ${why}`);
  });
}

const PAY_SELECT = `SELECT rp.*, l.lease_no, l.unit, p.title property_title, c.full_name renter, c.phone, a.name account_name, u.name decided_by_name
  FROM rent_payments rp JOIN leases l ON l.id=rp.lease_id JOIN contacts c ON c.id=rp.contact_id LEFT JOIN properties p ON p.id=l.property_id LEFT JOIN accounts a ON a.id=rp.account_id LEFT JOIN users u ON u.id=rp.decided_by`;
const payView = ({ slip_path, ...p }) => ({ ...p, ref: payRef(p.id), title: leaseTitle(p), charge_ids: jparse(p.charge_ids, []), has_slip: !!slip_path });
export function listPayments({ status = 'open', leaseId = null } = {}) {
  const where = [], args = [];
  if (status === 'open') where.push("rp.status IN ('pending','verifying')");
  else if (['approved', 'rejected', 'void'].includes(status)) { where.push('rp.status=?'); args.push(status); }
  if (leaseId) { where.push('rp.lease_id=?'); args.push(leaseId); }
  return all(`${PAY_SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY (rp.status IN ('pending','verifying')) DESC, rp.id DESC LIMIT 300`, ...args).map(payView);
}
export function payment(id) {
  const p = get(`${PAY_SELECT} WHERE rp.id=?`, id);
  if (!p) throw notFound('Payment not found');
  const allocations = all('SELECT rc.*, ra.amount applied FROM rent_allocations ra JOIN rent_charges rc ON rc.id=ra.charge_id WHERE ra.payment_id=? ORDER BY rc.due_date', id)
    .map((c) => ({ label: chargeLabel(c), due_date: c.due_date, amount: c.applied }));
  return { ...payView(p), slip_path: p.slip_path, allocations };
}

// ---------------------------------------------------------------- receipts (PDF data)
export function receiptSpec(p, { forRenter = false } = {}) {
  const l = get(`${LEASE_SELECT} WHERE l.id=?`, p.lease_id);
  const alloc = all('SELECT rc.*, ra.amount applied FROM rent_allocations ra JOIN rent_charges rc ON rc.id=ra.charge_id WHERE ra.payment_id=? ORDER BY rc.due_date', p.id);
  return {
    title: 'RENT RECEIPT', subtitle: `${p.receipt_no}${p.status === 'void' ? '  ·  VOID' : ''}`,
    details: [['Date', p.paid_date], ['Received from', l.renter], ['Phone', l.phone], ['Lease', l.lease_no], ['Property', leaseTitle(l)], ['Method', p.method], ['Transaction ID', p.txn_id], ['Cheque no.', p.cheque_no], ['Bank / channel', p.bank],
      ...(p.direct_to_owner ? [['Paid to', 'Directly to the owner']] : []), ...(forRenter ? [] : [['Deposited to', p.account_name], ['Verified on', p.verified_channel]])].filter((x) => x[1]),
    amount: { label: 'Amount received', value: money(p.received_amount ?? p.amount), sub: p.unapplied > 0 ? `Includes ${money(p.unapplied)} paid in advance` : undefined },
    sections: alloc.length ? [{ heading: 'Applied to', columns: [{ key: 'for', label: 'For' }, { key: 'due', label: 'Due date' }, { key: 'applied', label: 'Applied', type: 'money' }], rows: alloc.map((a) => ({ for: chargeLabel(a), due: a.due_date, applied: a.applied })) }] : undefined,
    note: p.status === 'void' ? `Voided: ${p.void_reason}` : undefined, signatures: ['Received by', 'Tenant signature'], watermark: p.status === 'void' ? 'VOID' : undefined,
  };
}

// ---------------------------------------------------------------- overview
export function overview() {
  const t = today(), m = t.slice(0, 7);
  const leases = get("SELECT COUNT(*) n, COALESCE(SUM(CASE frequency WHEN 'monthly' THEN rent WHEN 'quarterly' THEN rent/3.0 WHEN 'half_yearly' THEN rent/6.0 ELSE rent/12.0 END),0) monthly FROM leases WHERE status='active'");
  const due = get("SELECT COALESCE(SUM(rc.amount-rc.paid),0) n FROM rent_charges rc JOIN leases l ON l.id=rc.lease_id WHERE rc.status IN ('pending','partial') AND rc.due_date<=?", t).n;
  const overdue = get("SELECT COALESCE(SUM(rc.amount-rc.paid),0) n, COUNT(DISTINCT rc.lease_id) leases FROM rent_charges rc WHERE rc.status IN ('pending','partial') AND rc.due_date<?", t);
  const collected = get("SELECT COALESCE(SUM(received_amount),0) n FROM rent_payments WHERE status='approved' AND substr(paid_date,1,7)=?", m).n;
  const toVerify = get("SELECT COUNT(*) n FROM rent_payments WHERE status IN ('pending','verifying')").n;
  const expiring = all(`SELECT l.id, l.lease_no, l.unit, COALESCE(l.agreement_expiry, l.end_date) expiry, c.full_name renter, p.title property_title FROM leases l JOIN contacts c ON c.id=l.contact_id LEFT JOIN properties p ON p.id=l.property_id
      WHERE l.status='active' AND COALESCE(l.agreement_expiry, l.end_date) IS NOT NULL AND COALESCE(l.agreement_expiry, l.end_date)<=? ORDER BY expiry LIMIT 50`, addDays(t, 60))
    .map((x) => ({ ...x, title: leaseTitle(x), days: Math.round((Date.parse(x.expiry) - Date.parse(t)) / 864e5) }));
  const nextMonth = addMonths(`${m}-01`, 1).slice(0, 7);
  const raises = all(`SELECT l.id, l.lease_no, l.unit, l.rent, l.raise_percent, l.next_raise, c.full_name renter, p.title property_title FROM leases l JOIN contacts c ON c.id=l.contact_id LEFT JOIN properties p ON p.id=l.property_id
      WHERE l.status='active' AND l.raise_percent>0 AND l.next_raise IS NOT NULL AND l.next_raise<=? ORDER BY l.next_raise LIMIT 50`, nextMonth)
    .map((x) => ({ ...x, title: leaseTitle(x), new_rent: Math.round(x.rent * (1 + x.raise_percent / 100)) }));
  return { active_leases: leases.n, monthly_rent: Math.round(leases.monthly), due_now: due, overdue: overdue.n, overdue_leases: overdue.leases, collected_this_month: collected, to_verify: toVerify, expiring, raises };
}

/** Every open charge due by `until` across active leases (the follow-up list). */
export function dueList({ until = null } = {}) {
  const t = today(), end = until || addDays(t, 7);
  return all(`SELECT rc.*, l.lease_no, l.unit, l.contact_id, l.whatsapp_consent_at, p.title property_title, c.full_name renter, c.phone, c.email,
      (SELECT MAX(created_at) FROM rent_followups f WHERE f.lease_id=l.id) last_followup
    FROM rent_charges rc JOIN leases l ON l.id=rc.lease_id JOIN contacts c ON c.id=l.contact_id LEFT JOIN properties p ON p.id=l.property_id
    WHERE l.status='active' AND rc.status IN ('pending','partial') AND rc.due_date<=? ORDER BY rc.due_date, rc.id LIMIT 500`, end)
    .map((c) => ({ ...c, label: chargeLabel(c), title: leaseTitle(c), remaining: c.amount - c.paid, days_late: Math.max(0, Math.round((Date.parse(t) - Date.parse(c.due_date)) / 864e5)), overdue: c.due_date < t }));
}

export function followups(leaseId) {
  return all('SELECT f.*, u.name user_name FROM rent_followups f LEFT JOIN users u ON u.id=f.user_id WHERE f.lease_id=? ORDER BY f.id DESC LIMIT 100', leaseId);
}

export function givePortalAccess(leaseId, req) {
  const l = lease(leaseId);
  if (l.has_portal) return { exists: true };
  const out = ensurePortalUser(l.contact_id);
  if (!out) throw bad('The tenant needs a unique email or phone to get portal access (this email may already have another login)');
  audit(req, 'Created tenant portal access', 'contact', l.contact_id, l.renter);
  return out;
}

// ---------------------------------------------------------------- follow-ups (email + WhatsApp)
function logFollowup({ leaseId, chargeId = null, channel, kind, dedupe = null, status, detail = null, userId = null }) {
  const r = run('INSERT OR IGNORE INTO rent_followups(lease_id,charge_id,channel,kind,dedupe,status,detail,user_id,created_at) VALUES(?,?,?,?,?,?,?,?,?)', leaseId, chargeId, channel, kind, dedupe, status, detail ? String(detail).slice(0, 300) : null, userId, now());
  return r.changes === 1;
}
const portalUrl = () => {
  const t = currentTenant();
  if (!t) return (process.env.PUBLIC_URL || '').replace(/\/$/, '') + '/portal/rent';
  return `${t.custom_domain ? `https://${t.custom_domain}` : t.slug && process.env.BASE_DOMAIN ? `https://${t.slug}.${process.env.BASE_DOMAIN}` : (process.env.PUBLIC_URL || '').replace(/\/$/, '')}/portal/rent`;
};
const company = () => getSetting('company_name', '') || currentTenant()?.name || 'Your agency';
const kindText = (kind, g) => (kind === 'before' ? `is due on ${g.due_date}` : kind === 'due' ? 'is due today' : `was due on ${g.due_date} and is now ${g.late} day(s) overdue`);

/** One message per lease: what is due or overdue now, for the reminder email / WhatsApp values. */
function dueSummary(leaseId) {
  const rows = openCharges(leaseId).filter((c) => c.days <= 0 || c.state === 'due');
  const total = rows.reduce((a, c) => a + c.remaining, 0);
  const oldest = rows[0];
  return { total, rows, due_date: oldest?.due_date || null, late: oldest ? Math.max(0, -oldest.days) : 0 };
}

async function sendEmailReminder(l, kind, dedupe, userId = null) {
  if (!l.email) return { ok: false, why: 'No email address' };
  const t = currentTenant();
  if (!t) return { ok: false, why: 'Email is not available on this installation' };
  const g = dueSummary(l.id);
  if (!g.total) return { ok: false, why: 'Nothing is due' };
  const { enqueue } = await import('./tenantEmail.js');
  const subject = kind === 'overdue' ? `Rent overdue: ${money(g.total)}` : `Rent reminder: ${money(g.total)} ${kind === 'due' ? 'due today' : `due ${g.due_date}`}`;
  try {
    enqueue({ tenant: t, category: 'operational', to: l.email, subject, heading: subject, contactId: l.contact_id, idemKey: `rent:${dedupe || `${l.id}:${Date.now()}`}`, refKind: 'lease', refId: l.id,
      lines: [`Dear ${l.renter},`, `Your rent of ${money(g.total)} for ${leaseTitle(l)} ${kindText(kind, g)}.`, ...g.rows.map((c) => `• ${c.label}: ${money(c.remaining)} (due ${c.due_date})`),
        'You can see your statement, pay online or report a bank / wallet payment from your tenant portal.', `Thank you,\n${company()}`],
      button: { label: 'Open my rent portal', url: portalUrl() } });
    return { ok: true };
  } catch (e) { return { ok: false, why: e.message }; }
}

async function sendWhatsAppReminder(l, kind, user, { consent = false } = {}) {
  const s = rentSettings();
  if (!s.whatsapp_template) return { ok: false, why: 'Choose the approved WhatsApp template in Rentals > Settings first' };
  const number = l.whatsapp || l.phone;
  if (!number) return { ok: false, why: 'No WhatsApp number' };
  const g = dueSummary(l.id);
  if (!g.total) return { ok: false, why: 'Nothing is due' };
  const vals = { name: l.renter, amount: money(g.total), due_date: g.due_date || today(), property: leaseTitle(l), lease_no: l.lease_no, company: company(), portal: portalUrl() };
  const { sendTemplateMessage } = await import('./whatsapp.js');
  try {
    await sendTemplateMessage(user, { number, name: l.renter, template: s.whatsapp_template, language: s.whatsapp_language || null, values: s.whatsapp_values.map((k) => vals[k]), consent: consent || !!l.whatsapp_consent_at });
    return { ok: true };
  } catch (e) { return { ok: false, why: e.message }; }
}

/** Staff press "Send reminder" on a lease (email or WhatsApp). */
export async function sendManualReminder(leaseId, channel, req, { consent = false } = {}) {
  const l = lease(leaseId);
  const g = dueSummary(l.id);
  const kind = g.late > 0 ? 'overdue' : g.due_date === today() ? 'due' : 'before';
  if (channel === 'whatsapp' && consent && !l.whatsapp_consent_at) run('UPDATE leases SET whatsapp_consent_at=? WHERE id=?', now(), l.id);
  const r = channel === 'whatsapp' ? await sendWhatsAppReminder(l, kind, req.user, { consent }) : await sendEmailReminder(l, kind, null, req.user.id);
  logFollowup({ leaseId: l.id, channel, kind: `manual_${kind}`, status: r.ok ? 'sent' : 'failed', detail: r.ok ? `${money(g.total)} due` : r.why, userId: req.user.id });
  if (!r.ok) throw bad(r.why);
  audit(req, `Sent rent reminder by ${channel === 'whatsapp' ? 'WhatsApp' : 'email'}`, 'lease', l.id, `${l.lease_no} ${money(g.total)}`);
  return { ok: true };
}

/**
 * The scheduled pass for one workspace (every 30 minutes; each reminder goes once thanks to the dedupe key):
 * raise new charges and late fees, then remind renters N days before, on the due day and every N days while overdue.
 */
export async function runRentTick() {
  if (!get("SELECT 1 FROM sqlite_master WHERE type='table' AND name='leases'") || !get("SELECT 1 FROM leases WHERE status='active' LIMIT 1")) return { leases: 0 };
  ensureRentAccounts();
  const t = today(), s = rentSettings();
  const leases = all("SELECT id FROM leases WHERE status='active'").map((x) => x.id);
  for (const id of leases) { try { generateCharges(id); } catch (e) { console.error('[rent] charges', id, e.message); } }
  // agreement expiry: staff are told 60, 30 and 7 days before, and on the day
  for (const x of all("SELECT l.id, l.lease_no, COALESCE(l.agreement_expiry, l.end_date) expiry, c.full_name renter FROM leases l JOIN contacts c ON c.id=l.contact_id WHERE l.status='active' AND COALESCE(l.agreement_expiry, l.end_date) IS NOT NULL")) {
    const days = Math.round((Date.parse(x.expiry) - Date.parse(t)) / 864e5);
    if (![60, 30, 7, 0].includes(days)) continue;
    notifyPerm('payments', 'view', 'overdue', days ? `Rent agreement ends in ${days} days` : 'Rent agreement ends today', `${x.renter} (${x.lease_no}) on ${x.expiry}: renew it or plan the move-out.`, `/rentals/leases/${x.id}`, { dedupe: `rent-expiry-${x.id}-${x.expiry}-${days}` });
  }
  let sent = 0;
  const actor = systemActor();
  for (const id of leases) {
    const l = lease(id);
    const busy = pendingByCharge(id);
    const open = openCharges(id).filter((c) => !busy.has(c.id));
    let kind = null;
    for (const c of open) {
      const late = -c.days;
      if (c.days === s.remind_before && s.remind_before > 0) kind = kind || 'before';
      if (c.days === 0 && s.remind_on_due) kind = kind === 'overdue' ? kind : 'due';
      if (late >= 1 && s.overdue_every > 0 && (late === 1 || late % s.overdue_every === 0)) kind = 'overdue';
    }
    if (!kind) continue;
    const dedupe = `${id}:${t}`;
    // the portal bell (and push) always
    notify(renterUsers(l.contact_id), kind === 'overdue' ? 'overdue' : 'installment', kind === 'overdue' ? 'Rent overdue' : kind === 'due' ? 'Rent due today' : 'Rent due soon',
      `${money(dueSummary(id).total)} for ${l.title}. Pay or report your payment from the Rent page.`, '/portal/rent', { dedupe: `rent-${dedupe}` });
    if (kind === 'overdue') notifyPerm('payments', 'view', 'overdue', 'Rent overdue', `${l.renter} (${l.lease_no}): ${money(l.overdue)} overdue`, `/rentals/leases/${id}`, { dedupe: `rent-staff-${dedupe}` });
    if (s.email && l.email_reminders && l.email && !get('SELECT 1 FROM rent_followups WHERE dedupe=?', `email:${dedupe}`)) {
      const r = await sendEmailReminder(l, kind, `email:${dedupe}`);
      if (logFollowup({ leaseId: id, channel: 'email', kind, dedupe: `email:${dedupe}`, status: r.ok ? 'sent' : 'failed', detail: r.ok ? null : r.why }) && r.ok) sent++;
    }
    if (s.whatsapp_mode === 'auto' && l.whatsapp_reminders && l.whatsapp_consent_at && s.whatsapp_template && actor && !get('SELECT 1 FROM rent_followups WHERE dedupe=?', `wa:${dedupe}`)) {
      // claim the slot first so two passes can never message the same person twice
      if (logFollowup({ leaseId: id, channel: 'whatsapp', kind, dedupe: `wa:${dedupe}`, status: 'sending' })) {
        const r = await sendWhatsAppReminder(l, kind, actor.user);
        run('UPDATE rent_followups SET status=?, detail=? WHERE dedupe=?', r.ok ? 'sent' : 'failed', r.ok ? null : String(r.why).slice(0, 300), `wa:${dedupe}`);
        if (r.ok) sent++;
      }
    }
  }
  return { leases: leases.length, sent };
}

// ---------------------------------------------------------------- renter portal
export function renterView(contactId) {
  const leases = all(`${LEASE_SELECT} WHERE l.contact_id=? ORDER BY l.status, l.id DESC`, contactId).map((l) => {
    // what a renter may see (never the owner, the agency's fee or commission, or internal notes)
    const { owner_name, owner_contact_id, agent_name, agent_id, notes, collect_for, created_by, mgmt_fee_pct, commission_owner, pay_route, default_account_id, ...safe } = l;
    return { ...safe, title: leaseTitle(l), ...balances(l.id), charges: openCharges(l.id), ledger: leaseLedger(l.id) };
  });
  const payments = all(`SELECT rp.id, rp.lease_id, rp.amount, rp.received_amount, rp.method, rp.txn_id, rp.paid_date, rp.status, rp.receipt_no, rp.reject_reason, rp.created_at, rp.source, l.lease_no
    FROM rent_payments rp JOIN leases l ON l.id=rp.lease_id WHERE rp.contact_id=? AND rp.status<>'void' ORDER BY rp.id DESC LIMIT 60`, contactId).map((p) => ({ ...p, ref: payRef(p.id) }));
  return { leases, payments };
}
export function emailReceipt(paymentId) {
  const p = get(`${PAY_SELECT} WHERE rp.id=?`, paymentId);
  const c = get('SELECT email FROM contacts WHERE id=?', p.contact_id);
  const t = currentTenant();
  if (!c?.email || !t || !rentSettings().email) return;
  import('./tenantEmail.js').then(({ enqueue }) => {
    try {
      enqueue({ tenant: t, category: 'operational', to: c.email, subject: `Rent received: ${money(p.received_amount)} (${p.receipt_no})`, heading: 'Thank you, your rent is received', contactId: p.contact_id, idemKey: `rent-receipt:${p.id}`, refKind: 'rent_payment', refId: p.id,
        lines: [`Dear ${p.renter},`, `We have received ${money(p.received_amount)} for ${leaseTitle(p)} (${p.lease_no}) on ${p.paid_date}.`, `Receipt number: ${p.receipt_no}`, 'Your statement and the receipt PDF are in your tenant portal.', `Thank you,\n${company()}`],
        button: { label: 'Open my rent portal', url: portalUrl() } });
    } catch { /* paused sending or no sender: the portal still has the receipt */ }
  }).catch(() => {});
}

// ---------------------------------------------------------------- online payments (gateways)
/** Charges the renter selected for an online payment: validated and totalled (gateways.js creates the checkout). */
export function chargesForCheckout(contactId, leaseId, chargeIds) {
  const l = get("SELECT * FROM leases WHERE id=? AND contact_id=? AND status='active'", int(leaseId), contactId);
  if (!l) throw notFound('Lease not found');
  const ids = idList(chargeIds);
  if (!ids.length) throw bad('Choose what you are paying');
  const rows = ownCharges(l.id, ids);
  const busy = pendingByCharge(l.id);
  if (ids.some((i) => busy.has(i))) throw bad('A payment for one of these is already being checked');
  return { lease: l, ids, amount: rows.reduce((a, c) => a + c.amount - c.paid, 0), description: `${l.lease_no} — ${rows.map(chargeLabel).join(', ')}`.slice(0, 200) };
}
/** A gateway confirmed the money: record and confirm the rent payment in one go. */
export function postOnlineRent(k, label) {
  const actor = systemActor(), acc = depositAccount('Online Transfer');
  if (!actor || !acc) return null;
  const l = get('SELECT * FROM leases WHERE id=?', k.lease_id);
  return tx(() => {
    const id = Number(run(`INSERT INTO rent_payments(lease_id,contact_id,amount,method,txn_id,bank,paid_date,note,charge_ids,source,status,checkout_id,created_by,created_at) VALUES(?,?,?,?,?,?,?,?,?,'online','pending',?,?,?)`,
      l.id, k.contact_id, k.amount, 'Online Transfer', `${k.provider}:${k.payment_ref}`, label, today(), `Paid online through ${label} from the tenant portal (checkout ${k.id}).`, k.rent_charge_ids || '[]', k.id, k.created_by, now()).lastInsertRowid);
    approveRentPayment(id, { account_id: acc, verified_channel: `${label} (confirmed by the server)`, verified_ref: k.payment_ref, received_date: today() }, actor, { auto: true });
    return id;
  });
}
