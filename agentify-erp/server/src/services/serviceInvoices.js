// Client invoices issued from the console for what the Agentify team does for a workspace: subscription, account setup, deployment
// support, customer care, personalised support, training, customisation or anything else. A charge can be invoiced at once or logged
// as "unbilled" and put on an invoice later (when the finance team gets to it). Each invoice keeps a frozen copy of its lines, so its
// PDF never changes after issue, and the workspace sees every invoice (date, services, amount, PDF) under Plan & billing.
// The PDF follows the first hand-made invoice (AERP-INV-2026-1201): teal top bar, house tile + wordmark, company and offices, Billed to
// and Subscription boxes, teal table header, totals band and the bank-transfer box. Company, offices and bank come from an editable profile.
// Feedback: after training or a service the team can ask the workspace how it went (stars, how was it, suggestions).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';
import { platformDb, getTenant } from '../platform.js';
import { PLANS } from './plans.js';
import { bad, notFound, jparse } from '../util.js';

const pdb = () => platformDb();
const FONT_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'assets', 'fonts');
const TEAL = '#0e7c6b', TEAL_SOFT = '#e7f3f0', PANEL = '#f2f7f6', INK = '#16201e', GREY = '#5f6b69', LINE = '#dfe7e5';

export const SERVICES = {
  subscription: 'Subscription',
  setup: 'Account setup',
  deployment: 'Deployment support',
  customer_care: 'Customer care',
  personalised_support: 'Personalised support',
  onsite_training: 'Onsite setup and training',
  online_training: 'Online training',
  customisation: 'Customisation',
  other: 'Other service',
};
/** Services the client is asked to rate by default once they are invoiced or logged. */
export const FEEDBACK_SERVICES = ['setup', 'deployment', 'personalised_support', 'onsite_training', 'online_training', 'customisation'];
export const PAY_METHODS = ['Bank transfer', 'Raast', 'Easypaisa', 'JazzCash', 'SadaPay', 'NayaPay', 'Cash', 'Cheque', 'Card', 'Other'];

const PROFILE_KEY = 'service_invoice_profile';
export const DEFAULT_PROFILE = {
  company: 'Hifi Marketing and Technologies Pvt Ltd', trading: 'Agentify ERP', registration: 'SECP Reg. F305969',
  phone: '+92 316 8080801', email: 'hello@agentifyerp.co', website: 'agentifyerp.co', tagline: 'Property Business, Automated',
  office1_title: 'Pakistan', office1_sub: 'Global delivery center',
  office1_lines: 'Heights 3, Soan Garden, Islamabad\nFirst Floor, PZT Plaza, opp. DHA 1, Islamabad\nUnit 01, Mezzanine Floor, Shadman Town, Rawalpindi, Punjab',
  office2_title: 'United States', office2_sub: 'Regional office', office2_lines: '7901 4th St N # 24416\nSt. Petersburg, FL 33702',
  bank: 'Meezan Bank', account_title: 'Hifi Marketing and Technologies Private Limited', account_number: '08330112018534', iban: 'PK39MEZN0008330112018534',
  receipts_to: 'hello@agentifyerp.co', tax_note: 'Included', prefix: 'AERP-INV',
  // usual prices, filled in when the service is picked on a new line (whole units of the workspace currency; empty = type it each time)
  ...Object.fromEntries(Object.keys(SERVICES).map((k) => [`price_${k}`, k === 'onsite_training' ? '3500' : ''])),
};
const PROFILE_MAX = { office1_lines: 400, office2_lines: 400 };

const clean = (v, max = 200) => String(v ?? '').replace(/[\u0000-\u0009\u000b-\u001f]/g, ' ').trim().slice(0, max);
const line1 = (v, max = 200) => clean(v, max).replace(/\s+/g, ' ');
const isDay = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));
const todayIso = () => new Date().toISOString().slice(0, 10);
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const longDate = (d) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(d || '')); return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : ''; };
const shortDate = (d) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(d || '')); return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1].slice(0, 3)} ${m[1]}` : ''; };
/** "Pakistani Rupees", "US Dollars", "UAE Dirhams" ... from the currency code. */
const currencyName = (c) => { try { const n = new Intl.DisplayNames(['en'], { type: 'currency' }).of(c); return n && n !== c ? `${n}s` : c; } catch { return c; } };
const amountText = (n) => Number(n || 0).toLocaleString('en-US');
const wholeMoney = (v, label) => {
  const n = Number(String(v ?? '').replace(/,/g, ''));
  if (!Number.isFinite(n) || n < 0 || n > 1e10) throw bad(`${label} must be a positive amount`);
  return Math.round(n);
};
const audience = (t) => ({ id: t.id, name: t.name, slug: t.slug, currency: t.currency, owner_email: t.owner_email || '', owner_name: t.owner_name || '', plan: t.plan, plan_name: PLANS[t.plan]?.name || t.plan, status: t.subscription_status || null, period_end: t.current_period_end || null });
const tenantOrThrow = (id) => { const t = getTenant(Number(id)); if (!t || t.is_legacy) throw notFound('Workspace not found'); return t; };

// ---------------------------------------------------------------- invoice profile (company, offices, bank)
export function profile() {
  const saved = jparse(pdb().prepare('SELECT value FROM platform_settings WHERE key=?').get(PROFILE_KEY)?.value, {});
  return { ...DEFAULT_PROFILE, ...Object.fromEntries(Object.entries(saved).filter(([k]) => k in DEFAULT_PROFILE)) };
}
export function saveProfile(body, actor) {
  const next = { ...profile() };
  for (const k of Object.keys(DEFAULT_PROFILE)) if (body?.[k] != null) next[k] = clean(body[k], PROFILE_MAX[k] || 160);
  for (const k of Object.keys(SERVICES)) { const v = String(next[`price_${k}`] || '').replace(/[^\d]/g, ''); next[`price_${k}`] = v; }
  if (!/^[A-Z0-9][A-Z0-9-]{0,18}$/i.test(next.prefix)) throw bad('Invoice number prefix: letters, numbers and dashes only (for example AERP-INV)');
  pdb().prepare("INSERT INTO platform_settings(key,value,updated_by,updated_at) VALUES(?,?,?,datetime('now')) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_by=excluded.updated_by, updated_at=excluded.updated_at")
    .run(PROFILE_KEY, JSON.stringify(next), actor || null);
  return next;
}

// ---------------------------------------------------------------- numbering: PREFIX-YYYY-MMNN (NN counts up within the month)
export function nextNumber(issueDate = todayIso()) {
  const d = isDay(issueDate) ? issueDate : todayIso();
  const base = `${profile().prefix}-${d.slice(0, 4)}-${d.slice(5, 7)}`;
  const used = pdb().prepare('SELECT number FROM service_invoices WHERE number LIKE ?').all(`${base}%`)
    .map((r) => Number(String(r.number).slice(base.length))).filter((n) => Number.isInteger(n));
  const n = (used.length ? Math.max(...used) : 0) + 1;
  return `${base}${String(n).padStart(2, '0')}`;
}

// ---------------------------------------------------------------- lines and charges
function cleanLine(l, currency) {
  const service = SERVICES[l?.service] ? l.service : 'other';
  const title = line1(l?.title, 120) || SERVICES[service];
  const free = !!l?.free;
  const qty = Math.round(Number(l?.qty ?? 1));
  if (!Number.isInteger(qty) || qty < 1 || qty > 10000) throw bad('Quantity must be a whole number from 1');
  const unit = free ? 0 : wholeMoney(l?.unit_price, `Price for "${title}"`);
  return { service, title, details: cleanDetails(l?.details), qty, unit_price: unit, amount: unit * qty, free, currency, service_date: isDay(l?.service_date) ? l.service_date : null };
}
/** What the line covers: up to 8 short lines, printed as bullets under the line title (one line prints as plain text). */
function cleanDetails(v) {
  return String(v ?? '').split(/\r?\n/).map((x) => clean(x, 200).replace(/\s+/g, ' ').replace(/^[-*\u2022]\s*/, '')).filter(Boolean).slice(0, 8).join('\n').slice(0, 900);
}
const detailsText = (d) => { const xs = String(d || '').split('\n').filter(Boolean); return xs.length > 1 ? xs.map((x) => `\u2022  ${x}`).join('\n') : xs[0] || ''; };
const chargeOut = (c) => ({ ...c, free: !!c.free, service_label: SERVICES[c.service] || c.service });

/** Log a charge to bill later (unbilled until it is put on an invoice). */
export function addCharge(tenantId, body, actor) {
  const t = tenantOrThrow(tenantId);
  const l = cleanLine(body, t.currency);
  const id = Number(pdb().prepare('INSERT INTO service_charges(tenant_id,service,title,details,qty,unit_price,amount,free,currency,service_date,created_by) VALUES(?,?,?,?,?,?,?,?,?,?,?)')
    .run(t.id, l.service, l.title, l.details || null, l.qty, l.unit_price, l.amount, l.free ? 1 : 0, t.currency, l.service_date || todayIso(), actor || null).lastInsertRowid);
  if (body?.ask_feedback) requestFeedback(t.id, { service: l.service, title: l.title, charge_id: id }, actor);
  return chargeOut(pdb().prepare('SELECT * FROM service_charges WHERE id=?').get(id));
}
const unbilledCharge = (id) => {
  const c = pdb().prepare('SELECT * FROM service_charges WHERE id=?').get(Number(id));
  if (!c) throw notFound('Charge not found');
  if (c.invoice_id) throw bad('This charge is already on an invoice');
  return c;
};
export function updateCharge(id, body) {
  const c = unbilledCharge(id);
  const l = cleanLine({ ...c, ...body, free: body?.free ?? !!c.free }, c.currency);
  pdb().prepare('UPDATE service_charges SET service=?,title=?,details=?,qty=?,unit_price=?,amount=?,free=?,service_date=? WHERE id=?')
    .run(l.service, l.title, l.details || null, l.qty, l.unit_price, l.amount, l.free ? 1 : 0, l.service_date || c.service_date, c.id);
  return chargeOut(pdb().prepare('SELECT * FROM service_charges WHERE id=?').get(c.id));
}
export function removeCharge(id) { const c = unbilledCharge(id); pdb().prepare('DELETE FROM service_charges WHERE id=?').run(c.id); return chargeOut(c); }

// ---------------------------------------------------------------- invoices
function cleanSubscription(s) {
  if (!s || !line1(s.plan)) return null;
  return { plan: line1(s.plan, 80), status: line1(s.status || 'Active', 20), interval: line1(s.interval || 'Monthly', 30),
    from: isDay(s.from) ? s.from : null, to: isDay(s.to) ? s.to : null, note: line1(s.note, 80) };
}
function cleanPaid(p) {
  const method = line1(p?.method, 60) || 'Bank transfer';
  return { method, reference: line1(p?.reference, 80) || null, date: isDay(p?.date) ? p.date : todayIso() };
}
/** Build (but do not save) an invoice from the request: used for both Preview and Issue, so they always match. */
function draft(body) {
  const t = tenantOrThrow(body?.tenant_id);
  const issue = isDay(body?.issue_date) ? body.issue_date : todayIso();
  const due = body?.due_date && isDay(body.due_date) ? body.due_date : null;
  if (due && due < issue) throw bad('The due date cannot be before the invoice date');
  const chargeIds = [...new Set((Array.isArray(body?.charge_ids) ? body.charge_ids : []).map(Number).filter(Number.isInteger))];
  const charges = chargeIds.map((id) => { const c = unbilledCharge(id); if (c.tenant_id !== t.id) throw bad('A selected charge belongs to another workspace'); return c; });
  const lines = [...charges.map((c) => ({ ...cleanLine({ ...c, free: !!c.free }, t.currency), charge_id: c.id })),
    ...(Array.isArray(body?.lines) ? body.lines : []).slice(0, 40).map((l) => cleanLine(l, t.currency))];
  if (!lines.length) throw bad('Add at least one line to the invoice');
  if (lines.length > 40) throw bad('An invoice can have up to 40 lines');
  const total = lines.reduce((a, l) => a + l.amount, 0);
  let number = line1(body?.number, 40).toUpperCase();
  if (number && !/^[A-Z0-9][A-Z0-9-]{2,39}$/.test(number)) throw bad('Invoice number: letters, numbers and dashes only');
  if (!number) number = nextNumber(issue);
  const status = body?.status === 'paid' ? 'paid' : 'unpaid';
  const paid = status === 'paid' ? cleanPaid(body?.paid) : null;
  return {
    tenant: t, charges, number, issue_date: issue, due_date: due, currency: t.currency, status,
    billed_name: line1(body?.billed_name, 120) || t.name, billed_attn: line1(body?.billed_attn, 80) || null, billed_email: line1(body?.billed_email, 120) || t.owner_email || null,
    subscription: cleanSubscription(body?.subscription), lines: lines.map(({ charge_id: _c, ...l }) => l), notes: clean(body?.notes, 500) || null, subtotal: total, total,
    paid_at: paid?.date || null, paid_method: paid?.method || null, paid_reference: paid?.reference || null,
  };
}

const invOut = (i) => {
  const lines = jparse(i.lines, []);
  return { ...i, lines, subscription: jparse(i.subscription, null), services: [...new Set(lines.map((l) => SERVICES[l.service] || l.service))].join(', ') };
};
export function getInvoice(id) { const i = pdb().prepare('SELECT * FROM service_invoices WHERE id=?').get(Number(id)); if (!i) throw notFound('Invoice not found'); return invOut(i); }

export function issueInvoice(body, actor, { nested = false } = {}) {
  const d = draft(body);
  if (pdb().prepare('SELECT 1 FROM service_invoices WHERE number=?').get(d.number)) throw bad(`Invoice number ${d.number} is already used. Leave it empty for the next free number.`);
  const db = pdb();
  // `nested`: the caller (a booking) already holds a transaction and commits or rolls back both together
  if (!nested) db.exec('BEGIN');
  try {
    const id = Number(db.prepare(`INSERT INTO service_invoices(tenant_id,number,issue_date,due_date,currency,status,billed_name,billed_attn,billed_email,subscription,lines,notes,subtotal,total,paid_at,paid_method,paid_reference,created_by)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(d.tenant.id, d.number, d.issue_date, d.due_date, d.currency, d.status, d.billed_name, d.billed_attn, d.billed_email,
      d.subscription ? JSON.stringify(d.subscription) : null, JSON.stringify(d.lines), d.notes, d.subtotal, d.total, d.paid_at, d.paid_method, d.paid_reference, actor || null).lastInsertRowid);
    for (const c of d.charges) db.prepare('UPDATE service_charges SET invoice_id=? WHERE id=? AND invoice_id IS NULL').run(id, c.id);
    // new lines typed on the invoice are kept as charges too, so every service billed has one record
    const typed = d.lines.slice(d.charges.length);
    for (const l of typed) db.prepare('INSERT INTO service_charges(tenant_id,invoice_id,service,title,details,qty,unit_price,amount,free,currency,service_date,created_by) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(d.tenant.id, id, l.service, l.title, l.details || null, l.qty, l.unit_price, l.amount, l.free ? 1 : 0, d.currency, l.service_date || d.issue_date, actor || null);
    if (!nested) db.exec('COMMIT');
    if (body?.ask_feedback) {
      const seen = new Set();
      for (const l of d.lines) if (FEEDBACK_SERVICES.includes(l.service) && !seen.has(l.service)) { seen.add(l.service); requestFeedback(d.tenant.id, { service: l.service, title: l.title, invoice_id: id }, actor); }
    }
    return getInvoice(id);
  } catch (e) { if (!nested) db.exec('ROLLBACK'); throw e; }
}
/** Preview PDF of an invoice that is not saved yet. */
export function previewPdf(body) {
  const d = draft(body);
  return invoicePdf({ ...d, tenant_id: d.tenant.id, id: 0, preview: true });
}

export function setPaid(id, body, actor) {
  const i = getInvoice(id);
  if (i.status === 'void') throw bad('This invoice was cancelled');
  if (body?.paid === false) {
    pdb().prepare("UPDATE service_invoices SET status='unpaid', paid_at=NULL, paid_method=NULL, paid_reference=NULL, updated_at=datetime('now') WHERE id=?").run(i.id);
  } else {
    const p = cleanPaid(body);
    pdb().prepare("UPDATE service_invoices SET status='paid', paid_at=?, paid_method=?, paid_reference=?, updated_at=datetime('now') WHERE id=?").run(p.date, p.method, p.reference, i.id);
  }
  void actor;
  return getInvoice(i.id);
}
/** Cancel an invoice. Its charges go back to "unbilled" so they can be put on a corrected invoice; the cancelled PDF keeps its lines. */
export function voidInvoice(id, reason, actor) {
  const i = getInvoice(id);
  if (i.status === 'void') return i;
  if (i.status === 'paid') throw bad('Mark the invoice unpaid first if the payment was not received');
  const why = line1(reason, 300);
  if (!why) throw bad('Say why the invoice is being cancelled');
  const db = pdb();
  db.exec('BEGIN');
  try {
    db.prepare("UPDATE service_invoices SET status='void', void_reason=?, voided_at=datetime('now'), voided_by=?, updated_at=datetime('now') WHERE id=?").run(why, actor || null, i.id);
    db.prepare('UPDATE service_charges SET invoice_id=NULL WHERE invoice_id=?').run(i.id);
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  return getInvoice(i.id);
}

/** Console overview: workspaces to bill, unbilled charges and invoices (optionally for one workspace). */
export function consoleOverview({ tenant_id: tid } = {}) {
  const one = Number(tid) || null;
  const where = one ? ' WHERE tenant_id=?' : '';
  const args = one ? [one] : [];
  const names = new Map(pdb().prepare('SELECT id,name,slug FROM tenants').all().map((t) => [t.id, t]));
  const ws = (id) => ({ workspace: names.get(id)?.name || `#${id}`, slug: names.get(id)?.slug || '' });
  const unbilled = pdb().prepare(`SELECT * FROM service_charges WHERE invoice_id IS NULL${one ? ' AND tenant_id=?' : ''} ORDER BY service_date DESC, id DESC`).all(...args).map((c) => ({ ...chargeOut(c), ...ws(c.tenant_id) }));
  const invoices = pdb().prepare(`SELECT * FROM service_invoices${where} ORDER BY issue_date DESC, id DESC LIMIT 500`).all(...args).map((i) => ({ ...invOut(i), ...ws(i.tenant_id) }));
  const sums = {};
  for (const i of invoices) if (i.status !== 'void') { const s = (sums[i.currency] ||= { invoiced: 0, paid: 0, unpaid: 0, unbilled: 0 }); s.invoiced += i.total; s[i.status === 'paid' ? 'paid' : 'unpaid'] += i.total; }
  for (const c of unbilled) (sums[c.currency] ||= { invoiced: 0, paid: 0, unpaid: 0, unbilled: 0 }).unbilled += c.amount;
  const workspaces = pdb().prepare('SELECT * FROM tenants WHERE is_legacy=0 ORDER BY name COLLATE NOCASE').all().map(audience);
  return { workspaces, unbilled, invoices, totals: sums, services: SERVICES, feedback_services: FEEDBACK_SERVICES, methods: PAY_METHODS, next_number: nextNumber(), profile: profile() };
}

// ---------------------------------------------------------------- what the workspace sees
const tenantInvoice = (i) => ({ id: i.id, number: i.number, issue_date: i.issue_date, due_date: i.due_date, currency: i.currency, status: i.status, total: i.total, services: i.services,
  lines: i.lines.map((l) => ({ service: SERVICES[l.service] || l.service, title: l.title, qty: l.qty, amount: l.amount, free: !!l.free })), paid_at: i.paid_at, paid_method: i.paid_method, paid_reference: i.paid_reference });
export function tenantInvoices(tenantId) {
  return pdb().prepare('SELECT * FROM service_invoices WHERE tenant_id=? ORDER BY issue_date DESC, id DESC').all(tenantId).map(invOut).map(tenantInvoice);
}
export function ownServiceInvoice(tenantId, id) {
  const i = pdb().prepare('SELECT * FROM service_invoices WHERE id=? AND tenant_id=?').get(Number(id), tenantId);
  if (!i) throw notFound('Invoice not found');
  return invOut(i);
}
/**
 * Statement rows for service invoices. An invoice whose number was already used as the reference of a subscription payment recorded in
 * the console (for example the first One World invoice) is skipped, so the same money is never counted twice.
 */
export function ledgerRows(tenantId) {
  const refs = new Set([...pdb().prepare('SELECT reference r FROM payment_submissions WHERE tenant_id=?').all(tenantId), ...pdb().prepare('SELECT provider_invoice_id r FROM invoices WHERE tenant_id=?').all(tenantId)]
    .map((x) => String(x.r || '').trim().toUpperCase()).filter(Boolean));
  const out = [];
  for (const i of pdb().prepare("SELECT * FROM service_invoices WHERE tenant_id=? AND status!='void'").all(tenantId).map(invOut)) {
    if (refs.has(i.number.toUpperCase())) continue;
    const at = `${i.issue_date} 00:00:00`;
    out.push({ date: i.issue_date, at, ord: 0, description: `Invoice ${i.number}: ${i.services}`, reference: i.number, method: '', charge: i.total, payment: 0, refund: 0, currency: i.currency });
    if (i.status === 'paid') out.push({ date: i.paid_at || i.issue_date, at: `${i.paid_at || i.issue_date} 00:00:01`, ord: 1, description: `Payment received (${i.paid_method || 'Bank transfer'})`, reference: i.paid_reference || i.number, method: i.paid_method || '', charge: 0, payment: i.total, refund: 0, currency: i.currency });
  }
  return out;
}

// ---------------------------------------------------------------- feedback
const fbOut = (f) => ({ ...f, service_label: SERVICES[f.service] || f.service });
export function requestFeedback(tenantId, { service, title, charge_id: chargeId = null, invoice_id: invoiceId = null } = {}, actor) {
  const t = tenantOrThrow(tenantId);
  const s = SERVICES[service] ? service : 'other';
  const ttl = line1(title, 120) || SERVICES[s];
  // one open request per service is enough: do not pile up the same question
  const open = pdb().prepare("SELECT * FROM service_feedback WHERE tenant_id=? AND service=? AND title=? AND status='requested'").get(t.id, s, ttl);
  if (open) return fbOut(open);
  const id = Number(pdb().prepare('INSERT INTO service_feedback(tenant_id,service,title,charge_id,invoice_id,requested_by) VALUES(?,?,?,?,?,?)').run(t.id, s, ttl, chargeId, invoiceId, actor || null).lastInsertRowid);
  return fbOut(pdb().prepare('SELECT * FROM service_feedback WHERE id=?').get(id));
}
export function withdrawFeedback(id) {
  const f = pdb().prepare('SELECT * FROM service_feedback WHERE id=?').get(Number(id));
  if (!f) throw notFound('Feedback request not found');
  if (f.status !== 'requested') throw bad('Only an unanswered request can be withdrawn');
  pdb().prepare("UPDATE service_feedback SET status='withdrawn' WHERE id=?").run(f.id);
  return fbOut({ ...f, status: 'withdrawn' });
}
export function feedbackOverview() {
  const names = new Map(pdb().prepare('SELECT id,name,slug FROM tenants').all().map((t) => [t.id, t]));
  const rows = pdb().prepare('SELECT * FROM service_feedback ORDER BY COALESCE(answered_at, requested_at) DESC, id DESC LIMIT 500').all()
    .map((f) => ({ ...fbOut(f), workspace: names.get(f.tenant_id)?.name || `#${f.tenant_id}`, slug: names.get(f.tenant_id)?.slug || '' }));
  const rated = rows.filter((r) => r.status === 'answered' && r.rating);
  return { feedback: rows, average: rated.length ? Math.round((rated.reduce((a, r) => a + r.rating, 0) / rated.length) * 10) / 10 : null, answered: rated.length,
    waiting: rows.filter((r) => r.status === 'requested').length, services: SERVICES,
    workspaces: pdb().prepare('SELECT id,name FROM tenants WHERE is_legacy=0 ORDER BY name COLLATE NOCASE').all() };
}
export const pendingFeedbackCount = (tenantId) => pdb().prepare("SELECT COUNT(*) n FROM service_feedback WHERE tenant_id=? AND status='requested'").get(tenantId).n;
export function tenantFeedback(tenantId) {
  return pdb().prepare("SELECT id,service,title,status,rating,experience,suggestions,requested_at,answered_at,answered_by FROM service_feedback WHERE tenant_id=? AND status!='withdrawn' ORDER BY status='requested' DESC, id DESC LIMIT 50").all(tenantId).map(fbOut);
}
export function answerFeedback(tenantId, id, user, body) {
  const f = pdb().prepare('SELECT * FROM service_feedback WHERE id=? AND tenant_id=?').get(Number(id), tenantId);
  if (!f) throw notFound('Feedback request not found');
  if (f.status !== 'requested') throw bad(f.status === 'answered' ? 'Thank you, this feedback was already sent' : 'This request was withdrawn');
  const rating = Number(body?.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw bad('Choose a rating from 1 to 5 stars');
  const experience = clean(body?.experience, 2000), suggestions = clean(body?.suggestions, 2000);
  pdb().prepare("UPDATE service_feedback SET status='answered', rating=?, experience=?, suggestions=?, answered_by=?, answered_at=datetime('now') WHERE id=?")
    .run(rating, experience || null, suggestions || null, line1(user?.name || user?.email, 120) || null, f.id);
  return fbOut(pdb().prepare('SELECT * FROM service_feedback WHERE id=?').get(f.id));
}

// ---------------------------------------------------------------- PDF (same layout as AERP-INV-2026-1201)
const latin = (s) => String(s ?? '').replace(/[^\n -~ -ÿ–—‘’“”•€™]/g, '?');
let fontsOk = null;
function fonts(doc) {
  if (fontsOk == null) fontsOk = ['400', '600', '700'].every((w) => fs.existsSync(path.join(FONT_DIR, `inter-latin-${w}-normal.woff`)));
  if (fontsOk) {
    doc.registerFont('R', path.join(FONT_DIR, 'inter-latin-400-normal.woff'));
    doc.registerFont('S', path.join(FONT_DIR, 'inter-latin-600-normal.woff'));
    doc.registerFont('B', path.join(FONT_DIR, 'inter-latin-700-normal.woff'));
  } else { doc.registerFont('R', 'Helvetica'); doc.registerFont('S', 'Helvetica-Bold'); doc.registerFont('B', 'Helvetica-Bold'); }
}
function houseTile(doc, x, y, size) {
  const k = size / 32;
  doc.save().roundedRect(x, y, size, size, 7 * k).fill(TEAL).restore();
  doc.save().translate(x, y).scale(k).path('M7 24V13l9-6 9 6v11h-6v-7h-6v7z').fill('#ffffff').restore();
}
const pill = (doc, text, x, y, { bg = TEAL_SOFT, fg = TEAL, size = 7 } = {}) => {
  doc.font('B').fontSize(size);
  const w = doc.widthOfString(text, { characterSpacing: 0.6 }) + 14;
  doc.save().roundedRect(x, y, w, size + 8, (size + 8) / 2).fill(bg).restore();
  doc.fillColor(fg).text(text, x + 7, y + 4, { lineBreak: false, characterSpacing: 0.6 });
  return w;
};
/** Label: value on one line (bold label, regular value). Returns the x after the text. */
const labelled = (doc, label, value, x, y, size = 9.5) => {
  doc.font('B').fontSize(size).fillColor(INK).text(`${latin(label)} `, x, y, { lineBreak: false, continued: false });
  const lx = x + doc.widthOfString(`${latin(label)} `);
  doc.font('R').text(latin(value), lx, y, { lineBreak: false });
  return lx + doc.widthOfString(latin(value));
};

export function invoicePdf(inv) {
  const p = profile();
  const t = getTenant(inv.tenant_id) || inv.tenant || {};
  const lines = Array.isArray(inv.lines) ? inv.lines : jparse(inv.lines, []);
  const sub = inv.subscription && typeof inv.subscription === 'object' ? inv.subscription : jparse(inv.subscription, null);
  const cur = inv.currency || t.currency || '';
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 0, bufferPages: true, info: { Title: `Invoice ${inv.number}`, Author: p.trading } });
    const chunks = []; doc.on('data', (c) => chunks.push(c)); doc.on('end', () => resolve(Buffer.concat(chunks))); doc.on('error', reject);
    fonts(doc);
    const W = doc.page.width, H = doc.page.height, M = 44, R = W - M, CW = R - M;
    const bottom = H - 70;
    const topBar = () => doc.save().rect(0, 0, W, 18).fill(TEAL).restore();
    topBar();

    // ---- brand + title
    houseTile(doc, M, 57, 48);
    doc.font('B').fontSize(28).fillColor(INK).text(latin(p.trading), M + 62, 58, { lineBreak: false });
    doc.font('S').fontSize(11.5).fillColor(TEAL).text(latin(p.tagline), M + 63, 92, { lineBreak: false });
    doc.font('B').fontSize(24).fillColor(TEAL).text(inv.status === 'void' ? 'CANCELLED' : 'INVOICE', M, 58, { width: CW, align: 'right', characterSpacing: 3 });
    const meta = [['Invoice no:', inv.number], ['Date:', longDate(inv.issue_date)], ['Due:', inv.due_date ? longDate(inv.due_date) : 'On receipt']];
    let my = 93;
    for (const [k, v] of meta) {
      doc.font('R').fontSize(9.5); const vw = doc.widthOfString(latin(v)); doc.font('B'); const kw = doc.widthOfString(`${k} `);
      doc.font('B').fillColor(GREY).text(`${k} `, R - vw - kw, my, { lineBreak: false }); doc.font('R').fillColor(GREY).text(latin(v), R - vw, my, { lineBreak: false }); my += 14;
    }
    if (inv.preview) pill(doc, 'PREVIEW, NOT ISSUED', R - 112, my + 2, { bg: '#fff4e5', fg: '#9a5b00' });
    else if (inv.status === 'paid') { doc.font('B').fontSize(7); pill(doc, 'PAID', R - doc.widthOfString('PAID', { characterSpacing: 0.6 }) - 14, my + 2); }

    // ---- company + offices
    doc.font('B').fontSize(9.5).fillColor(INK).text(latin(p.company), M, 153, { continued: true }).font('R').fillColor(GREY).text(`${p.trading ? ` (${latin(p.trading)})` : ''}${p.registration ? ` · ${latin(p.registration)}` : ''}`);
    doc.font('R').fontSize(9.5).fillColor(GREY).text([p.phone, p.email, p.website].filter(Boolean).map(latin).join(' · '), M, 167);
    const office = (title, subt, body, x) => {
      doc.font('B').fontSize(8.5).fillColor(TEAL).text(latin(title), x, 192, { continued: !!subt }); if (subt) doc.font('R').fillColor(GREY).text(` · ${latin(subt)}`);
      let y = 206; for (const l of String(body || '').split('\n').filter(Boolean)) { doc.font('R').fontSize(8.3).fillColor(INK).text(latin(l), x, y, { width: 262, lineBreak: false, ellipsis: true }); y += 13; }
    };
    if (p.office1_title || p.office1_lines) office(p.office1_title, p.office1_sub, p.office1_lines, M);
    if (p.office2_title || p.office2_lines) office(p.office2_title, p.office2_sub, p.office2_lines, 308);

    // ---- Billed to + Subscription / Summary boxes
    const by = 259, bh = 100, bw = 242;
    for (const x of [M, 308]) doc.save().roundedRect(x, by, x === M ? bw : R - 308, bh, 5).lineWidth(0.8).strokeColor(LINE).stroke().restore();
    const boxTitle = (txt, x) => doc.font('B').fontSize(7.5).fillColor(TEAL).text(txt, x + 15, by + 19, { characterSpacing: 1.6, lineBreak: false });
    boxTitle('BILLED TO', M);
    doc.font('B').fontSize(9.5).fillColor(INK).text(latin(inv.billed_name || t.name), M + 15, by + 35, { width: bw - 30, lineBreak: false, ellipsis: true });
    let yy = by + 50;
    if (inv.billed_attn) { doc.font('R').fontSize(9.5).fillColor(INK).text(`Attn: ${latin(inv.billed_attn)}`, M + 15, yy, { width: bw - 30, lineBreak: false }); yy += 14; }
    if (inv.billed_email) doc.font('R').fontSize(9.5).fillColor(INK).text(latin(inv.billed_email), M + 15, yy, { width: bw - 30, lineBreak: false, ellipsis: true });
    const rx = 308 + 15;
    if (sub) {
      boxTitle('SUBSCRIPTION', 308);
      const endX = labelled(doc, 'Plan activated:', sub.plan, rx, by + 35);
      if (sub.status) pill(doc, latin(sub.status).toUpperCase(), endX + 6, by + 33);
      labelled(doc, 'Billing period:', sub.interval, rx, by + 50);
      if (sub.from || sub.to) labelled(doc, 'Service period:', `${shortDate(sub.from)} – ${shortDate(sub.to)}`, rx, by + 65);
      if (sub.note) doc.font('R').fontSize(9.5).fillColor(TEAL).text(latin(sub.note), rx, by + 80, { lineBreak: false });
    } else {
      boxTitle('INVOICE SUMMARY', 308);
      const svc = [...new Set(lines.map((l) => SERVICES[l.service] || l.service))].join(', ');
      doc.font('B').fontSize(9.5).fillColor(INK).text('Services: ', rx, by + 35, { continued: true }).font('R').text(latin(svc), { width: R - rx - 15, height: 28, ellipsis: true });
      const endX = labelled(doc, 'Status:', '', rx, by + 65);
      pill(doc, inv.status === 'paid' ? 'PAID' : inv.status === 'void' ? 'CANCELLED' : 'UNPAID', endX, by + 63, inv.status === 'paid' ? {} : { bg: '#fff4e5', fg: '#9a5b00' });
      if (inv.status === 'paid' && inv.paid_at) doc.font('R').fontSize(9.5).fillColor(TEAL).text(`Paid ${shortDate(inv.paid_at)}${inv.paid_method ? ` · ${latin(inv.paid_method)}` : ''}`, rx, by + 80, { lineBreak: false });
    }

    // ---- line table
    const col = { desc: M + 9, qty: 412, unit: 479, amt: R - 9 };
    let y = 385;
    const head = () => {
      doc.save().rect(M, y, CW, 35).fill(TEAL).restore();
      doc.font('B').fontSize(8.5).fillColor('#ffffff').text('Description', col.desc, y + 13, { lineBreak: false });
      doc.text('Qty', col.qty - 30, y + 13, { width: 30, align: 'right', lineBreak: false });
      doc.text(`Unit price\n(${cur})`, col.unit - 60, y + 7, { width: 60, align: 'right', lineGap: 0 });
      doc.text(`Amount\n(${cur})`, col.amt - 60, y + 7, { width: 60, align: 'right', lineGap: 0 });
      y += 35;
    };
    head();
    for (const l of lines) {
      const dw = col.qty - 50 - col.desc;
      doc.font('B').fontSize(9.5); const titleH = doc.heightOfString(latin(l.title), { width: dw - (l.free ? 40 : 0) });
      doc.font('R').fontSize(9); const det = latin(detailsText(l.details)); const detH = det ? doc.heightOfString(det, { width: dw, lineGap: 1.5 }) + 2 : 0;
      const rh = Math.max(36, 26 + titleH + detH);
      if (y + rh > bottom) { doc.addPage(); topBar(); y = 50; head(); }
      const ty = y + 13;
      doc.font('B').fontSize(9.5).fillColor(INK).text(latin(l.title), col.desc, ty, { width: dw - (l.free ? 40 : 0) });
      if (l.free) { doc.font('B').fontSize(9.5); pill(doc, 'FREE', col.desc + Math.min(dw - 40, doc.widthOfString(latin(l.title))) + 6, ty - 1); }
      if (det) doc.font('R').fontSize(9).fillColor(GREY).text(det, col.desc, ty + titleH + 2, { width: dw, lineGap: 1.5 });
      doc.font('R').fontSize(9.5).fillColor(INK).text(String(l.qty), col.qty - 30, ty, { width: 30, align: 'right', lineBreak: false });
      doc.text(amountText(l.unit_price), col.unit - 70, ty, { width: 70, align: 'right', lineBreak: false });
      doc.text(amountText(l.amount), col.amt - 80, ty, { width: 80, align: 'right', lineBreak: false });
      y += rh;
      doc.moveTo(M, y).lineTo(R, y).lineWidth(0.8).strokeColor(LINE).stroke();
    }

    // ---- totals
    if (y + 110 > bottom) { doc.addPage(); topBar(); y = 50; }
    const tx = 308, tw = R - tx;
    y += 18;
    const trow = (k, v) => { doc.font('R').fontSize(9.5).fillColor(INK).text(k, tx + 8, y, { lineBreak: false }); doc.text(v, tx, y, { width: tw - 8, align: 'right', lineBreak: false }); y += 20; };
    trow('Subtotal', `${cur} ${amountText(inv.subtotal ?? inv.total)}`);
    trow('Taxes', latin(p.tax_note || 'Included'));
    doc.save().roundedRect(tx, y - 4, tw, 24, 3).fill(TEAL_SOFT).restore();
    doc.font('B').fontSize(12).fillColor(TEAL).text(inv.status === 'paid' ? 'Total paid' : 'Total due', tx + 8, y + 2, { lineBreak: false });
    doc.text(`${cur} ${amountText(inv.total)}`, tx, y + 2, { width: tw - 8, align: 'right', lineBreak: false });
    y += 34;

    // ---- payment box
    const paid = inv.status === 'paid';
    const rows = paid
      ? [['Paid on', longDate(inv.paid_at)], ['Method', inv.paid_method || 'Bank transfer'], ...(inv.paid_reference ? [['Reference', inv.paid_reference]] : []), ['Amount', `${cur} ${amountText(inv.total)}`]]
      : [['Bank', p.bank], ['Account title', p.account_title], ['Account number', p.account_number], ['IBAN', p.iban]].filter(([, v]) => v);
    const ph = 44 + rows.length * 15.5;
    if (y + ph + 40 > H - 60) { doc.addPage(); topBar(); y = 50; }
    doc.save().roundedRect(M, y, CW, ph, 5).fill(PANEL).restore();
    doc.save().rect(M, y, 3, ph).fill(TEAL).restore();
    doc.font('B').fontSize(10).fillColor(TEAL).text(paid ? 'Payment received, thank you' : 'Payment details (bank transfer)', M + 20, y + 18, { lineBreak: false });
    let py = y + 38;
    for (const [k, v] of rows) { doc.font('R').fontSize(9).fillColor(GREY).text(k, M + 20, py, { lineBreak: false }); doc.font('B').fillColor(INK).text(latin(v), M + 128, py, { lineBreak: false }); py += 15.5; }
    y += ph + 18;

    // ---- notes
    doc.font('R').fontSize(9).fillColor(INK); doc.x = M; doc.y = y;
    if (!paid && inv.status !== 'void') {
      doc.text('Please quote the invoice number ', M, y, { continued: true }).font('B').text(latin(inv.number), { continued: true }).font('R')
        .text(` as the payment reference and send the transfer receipt to ${latin(p.receipts_to || p.email)}.`, { width: CW });
    }
    if (inv.status === 'void' && inv.void_reason) doc.font('B').fillColor('#b42318').text(`This invoice was cancelled: ${latin(inv.void_reason)}`, M, doc.y + 2, { width: CW }).font('R').fillColor(INK);
    if (inv.notes) doc.text(latin(inv.notes), M, doc.y + 2, { width: CW });
    doc.text(`Prices are in ${currencyName(cur)} and ${String(p.tax_note || '').toLowerCase() === 'included' ? 'include applicable taxes' : 'are shown before taxes'}.`, M, doc.y + 2, { width: CW });

    // ---- footer on every page
    const range = doc.bufferedPageRange();
    for (let i = 0; i < range.count; i += 1) {
      doc.switchToPage(range.start + i);
      doc.moveTo(M, H - 54).lineTo(R, H - 54).lineWidth(0.8).strokeColor(LINE).stroke();
      doc.font('R').fontSize(7.5).fillColor(GREY).text(`Thank you for choosing ${latin(p.trading)}${p.tagline ? ` · ${latin(p.tagline)}` : ''}`, M, H - 46, { width: CW, align: 'center', lineBreak: false });
      doc.text(`This is a computer-generated invoice and does not require a signature.${range.count > 1 ? `   Page ${i + 1} of ${range.count}` : ''}`, M, H - 36, { width: CW, align: 'center', lineBreak: false });
    }
    doc.end();
  });
}
