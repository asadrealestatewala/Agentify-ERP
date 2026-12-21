// Field sales: Agentify's own sales agents and deployment (setup) agents who visit real estate offices.
// - Agents log each office visit from the console (also in the phone app at agentifyerp.co/platform).
// - A workspace they closed is claimed by the agent (or assigned by a manager) and confirmed by a manager.
// - Commission is worked out from the workspace's PAID invoices only, never from trials, with the rates in
//   Console > Field sales > Rates (one month's price for the sales agent, half a month for the deployment agent by default):
//     sales agent   first paid month: sales_first_pct; months 2..sales_monthly_until: sales_monthly_pct each;
//                   a payment covering 12 months or more adds sales_yearly_bonus_pct once
//     deploy agent  go-live (marked by the deployment agent, after the first payment): deploy_golive_pct;
//                   when month deploy_retention_month is paid: deploy_retention_pct
//   The basis is the monthly amount the workspace actually paid (invoice amount less one-time fees, divided by the months it
//   covers), so discounts and coupons are respected. Caps limit what one agent can earn on one workspace.
// - Payout: on payout_day (the 5th) of the month after the money came in, once the client's refund window (refund_days, 14 days
//   by our refund policy) has closed. A payment late in the month whose window is still open on the 5th waits for the next 5th.
//   Each line carries its payout date (payout_on); a line can't be marked paid before it.
// - A refunded invoice takes its commission back (unpaid lines are reversed; paid lines get a negative clawback line).
// - Lines start pending; a manager approves them and marks them paid with the payroll reference. Bonuses, training share and
//   upgrade bonuses are added by a manager as adjustments.
// Only plan names, workspace names and the agent's own amounts are shown to agents; no client records leave the workspace.
import { platformDb, getTenantBySlug } from '../platform.js';
import { getSetting, setSetting } from './platformConfig.js';
import { PLANS } from './plans.js';
import { LADDER_HOME_CURRENCY as HOME } from './planLadder.js';
import { bad, notFound, HttpError } from '../util.js';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS field_visits(
  id INTEGER PRIMARY KEY, agent_id INTEGER NOT NULL, partner_id INTEGER, office TEXT NOT NULL, area TEXT, contact_name TEXT, phone TEXT,
  outcome TEXT NOT NULL DEFAULT 'visited', plan_interest TEXT, next_follow_up TEXT, note TEXT, tenant_id INTEGER REFERENCES tenants(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT);
CREATE INDEX IF NOT EXISTS idx_field_visits_agent ON field_visits(agent_id, created_at);
CREATE TABLE IF NOT EXISTS field_attribution(
  tenant_id INTEGER PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE, sales_agent_id INTEGER, deploy_agent_id INTEGER,
  status TEXT NOT NULL DEFAULT 'claimed' CHECK(status IN ('claimed','confirmed','rejected')), claimed_by INTEGER, claimed_at TEXT NOT NULL DEFAULT (datetime('now')),
  decided_by TEXT, decided_at TEXT, decision_note TEXT, golive_at TEXT, golive_by INTEGER, golive_note TEXT);
CREATE TABLE IF NOT EXISTS field_commissions(
  id INTEGER PRIMARY KEY, agent_id INTEGER NOT NULL, tenant_id INTEGER REFERENCES tenants(id) ON DELETE SET NULL, role TEXT NOT NULL, kind TEXT NOT NULL,
  invoice_id INTEGER, month_no INTEGER, basis INTEGER, pct REAL, amount INTEGER NOT NULL, currency TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','paid','reversed')), note TEXT, created_by TEXT, earned_at TEXT, payout_on TEXT,
  approved_by TEXT, approved_at TEXT, paid_at TEXT, payout_ref TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE UNIQUE INDEX IF NOT EXISTS idx_field_comm_key ON field_commissions(agent_id, tenant_id, role, kind, month_no) WHERE kind<>'adjustment';
CREATE INDEX IF NOT EXISTS idx_field_comm_agent ON field_commissions(agent_id, status);`;
let ready = false;
const db = () => { const d = platformDb(); if (!ready) { d.exec(SCHEMA); ready = true; } return d; };

export const AGENT_ROLES = { field_sales_agent: 'sales', deployment_agent: 'deploy' };
export const OUTCOMES = {
  visited: 'Visited, no talk yet', talked: 'Talked to owner or manager', demo: 'Demo given', trial: 'Trial opened', follow_up: 'Follow up later',
  not_interested: 'Not interested', paid: 'Paid client',
};
export const KINDS = {
  first: 'First paid month', monthly: 'Monthly payment', yearly_bonus: 'Yearly upfront bonus', golive: 'Go-live', retention: 'Still paying',
  clawback: 'Refund clawback', adjustment: 'Adjustment',
};
export const DEFAULT_RULES = {
  sales_first_pct: 50, sales_monthly_pct: 10, sales_monthly_until: 6, sales_yearly_bonus_pct: 50,
  deploy_golive_pct: 25, deploy_retention_pct: 25, deploy_retention_month: 3,
  cap_sales: 60000, cap_deploy: 30000, refund_days: 14, payout_day: 5,
};
const KEY = 'field_sales_rules';
const LIMITS = { sales_first_pct: [0, 200], sales_monthly_pct: [0, 100], sales_monthly_until: [1, 24], sales_yearly_bonus_pct: [0, 200], deploy_golive_pct: [0, 200],
  deploy_retention_pct: [0, 200], deploy_retention_month: [2, 24], cap_sales: [0, 10_000_000], cap_deploy: [0, 10_000_000], refund_days: [0, 90], payout_day: [1, 28] };

export function getRules() {
  let saved = {};
  try { saved = JSON.parse(getSetting(KEY) || '{}') || {}; } catch { saved = {}; }
  return { ...DEFAULT_RULES, ...Object.fromEntries(Object.entries(saved).filter(([k]) => k in DEFAULT_RULES)) };
}
export function saveRules(body = {}, by = null) {
  const next = { ...getRules() };
  for (const [k, [lo, hi]] of Object.entries(LIMITS)) {
    if (body[k] === undefined || body[k] === '') continue;
    const n = Number(body[k]);
    if (!Number.isFinite(n) || n < lo || n > hi) throw bad(`${k.replace(/_/g, ' ')} must be between ${lo} and ${hi}`);
    next[k] = k.endsWith('_pct') ? Math.round(n * 100) / 100 : Math.round(n);
  }
  setSetting(KEY, JSON.stringify(next), { by });
  return next;
}

/** What each plan pays the agents with the current rates, for the "Pay plan" table: home-currency monthly prices of plans on sale. */
export function payTable(rules = getRules()) {
  const pct = (p, n) => Math.round((n * p) / 100);
  return Object.entries(PLANS).filter(([, p]) => p.price?.[HOME]?.month > 0 && p.visible !== false && p.active !== false)
    .map(([id, p]) => {
      const m = p.price[HOME].month, monthlyCount = Math.max(0, rules.sales_monthly_until - 1);
      const salesTotal = Math.min(rules.cap_sales || Infinity, pct(rules.sales_first_pct, m) + monthlyCount * pct(rules.sales_monthly_pct, m));
      const deployTotal = Math.min(rules.cap_deploy || Infinity, pct(rules.deploy_golive_pct, m) + pct(rules.deploy_retention_pct, m));
      return { plan: id, name: p.name, price: m, currency: HOME, sales_first: pct(rules.sales_first_pct, m), sales_monthly: pct(rules.sales_monthly_pct, m), sales_total: salesTotal,
        sales_yearly_bonus: pct(rules.sales_yearly_bonus_pct, m), deploy_golive: pct(rules.deploy_golive_pct, m), deploy_retention: pct(rules.deploy_retention_pct, m), deploy_total: deployTotal };
    }).sort((a, b) => a.price - b.price);
}

// ---------------------------------------------------------------- people
export function agentsList() {
  return db().prepare("SELECT id, name, email, role, active FROM platform_admins WHERE role IN ('field_sales_agent','deployment_agent') ORDER BY active DESC, name").all()
    .map((a) => ({ ...a, active: a.active !== 0, slot: AGENT_ROLES[a.role] }));
}
const isAgentId = (id) => !!db().prepare("SELECT 1 FROM platform_admins WHERE id=? AND role IN ('field_sales_agent','deployment_agent','super_admin','platform_owner','platform_admin')").get(id);

// ---------------------------------------------------------------- visits
const clip = (s, n) => (s == null ? null : String(s).trim().slice(0, n) || null);
const dateOnly = (s) => (s && /^\d{4}-\d{2}-\d{2}$/.test(String(s)) ? String(s) : null);
function findWorkspace(ref) {
  const s = String(ref || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  if (!s) return null;
  const slug = s.split('.')[0];
  const t = getTenantBySlug(slug) || db().prepare('SELECT * FROM tenants WHERE custom_domain=? COLLATE NOCASE').get(s);
  if (!t) throw bad(`No workspace "${ref}". Type its sign-in address, for example oneworld or oneworld.agentifyerp.co`);
  return t;
}

export function logVisit(operator, b = {}) {
  const office = clip(b.office, 160);
  if (!office) throw bad('Type the office name');
  const outcome = OUTCOMES[b.outcome] ? b.outcome : 'visited';
  const partner = b.partner_id ? Number(b.partner_id) : null;
  if (partner && (partner === operator.id || !isAgentId(partner))) throw bad('Pick a field agent as your partner');
  const t = b.workspace ? findWorkspace(b.workspace) : null;
  const id = db().prepare('INSERT INTO field_visits(agent_id,partner_id,office,area,contact_name,phone,outcome,plan_interest,next_follow_up,note,tenant_id) VALUES(?,?,?,?,?,?,?,?,?,?,?)')
    .run(operator.id, partner, office, clip(b.area, 80), clip(b.contact_name, 80), clip(b.phone, 30), outcome, PLANS[b.plan_interest] ? b.plan_interest : null, dateOnly(b.next_follow_up), clip(b.note, 1000), t?.id || null).lastInsertRowid;
  let claim = null;
  if (t) claim = claimWorkspace(operator, t, partner);
  return { visit: getVisit(id), claim };
}
export function updateVisit(operator, id, b = {}, { manager = false } = {}) {
  const v = db().prepare('SELECT * FROM field_visits WHERE id=?').get(id);
  if (!v || (!manager && v.agent_id !== operator.id && v.partner_id !== operator.id)) throw notFound('Visit not found');
  const outcome = b.outcome !== undefined ? (OUTCOMES[b.outcome] ? b.outcome : v.outcome) : v.outcome;
  db().prepare("UPDATE field_visits SET outcome=?, next_follow_up=?, note=?, plan_interest=?, updated_at=datetime('now') WHERE id=?")
    .run(outcome, b.next_follow_up !== undefined ? dateOnly(b.next_follow_up) : v.next_follow_up, b.note !== undefined ? clip(b.note, 1000) : v.note,
      b.plan_interest !== undefined ? (PLANS[b.plan_interest] ? b.plan_interest : null) : v.plan_interest, id);
  return getVisit(id);
}
const VISIT_SQL = `SELECT v.*, a.name AS agent_name, p.name AS partner_name, t.name AS workspace_name, t.slug AS workspace_slug FROM field_visits v
  LEFT JOIN platform_admins a ON a.id=v.agent_id LEFT JOIN platform_admins p ON p.id=v.partner_id LEFT JOIN tenants t ON t.id=v.tenant_id`;
const getVisit = (id) => db().prepare(`${VISIT_SQL} WHERE v.id=?`).get(id);
export function listVisits({ agentId = null, limit = 300 } = {}) {
  return agentId ? db().prepare(`${VISIT_SQL} WHERE v.agent_id=? OR v.partner_id=? ORDER BY v.created_at DESC, v.id DESC LIMIT ?`).all(agentId, agentId, limit)
    : db().prepare(`${VISIT_SQL} ORDER BY v.created_at DESC, v.id DESC LIMIT ?`).all(limit);
}

// ---------------------------------------------------------------- who closed / set up each workspace
const firstPaidAt = (tenantId) => db().prepare("SELECT MIN(created_at) AS at FROM invoices WHERE tenant_id=? AND status='paid' AND amount>0").get(tenantId)?.at || null;

/** An agent says they closed or set up this workspace; a manager confirms it. A confirmed claim is never changed by agents. */
export function claimWorkspace(operator, t, partnerId = null) {
  const mine = AGENT_ROLES[operator.role] || 'sales';
  const other = partnerId || null;
  const ex = db().prepare('SELECT * FROM field_attribution WHERE tenant_id=?').get(t.id);
  if (ex && ex.status === 'confirmed') {
    const ids = [ex.sales_agent_id, ex.deploy_agent_id];
    return { status: ex.status, already: true, yours: ids.includes(operator.id) };
  }
  const sales = mine === 'sales' ? operator.id : other;
  const deploy = mine === 'deploy' ? operator.id : other;
  if (ex) db().prepare("UPDATE field_attribution SET sales_agent_id=COALESCE(?,sales_agent_id), deploy_agent_id=COALESCE(?,deploy_agent_id), status='claimed', claimed_by=?, claimed_at=datetime('now'), decided_by=NULL, decided_at=NULL, decision_note=NULL WHERE tenant_id=?").run(sales, deploy, operator.id, t.id);
  else db().prepare('INSERT INTO field_attribution(tenant_id,sales_agent_id,deploy_agent_id,claimed_by) VALUES(?,?,?,?)').run(t.id, sales, deploy, operator.id);
  return { status: 'claimed', already: false, yours: true };
}

export function assignWorkspace(by, b = {}) {
  const t = b.tenant_id ? db().prepare('SELECT * FROM tenants WHERE id=?').get(Number(b.tenant_id)) : findWorkspace(b.workspace);
  if (!t) throw notFound('Workspace not found');
  const sales = b.sales_agent_id ? Number(b.sales_agent_id) : null, deploy = b.deploy_agent_id ? Number(b.deploy_agent_id) : null;
  if (!sales && !deploy) throw bad('Pick the sales agent, the deployment agent or both');
  for (const id of [sales, deploy]) if (id && !isAgentId(id)) throw bad('Pick a console user with a field agent role');
  db().prepare(`INSERT INTO field_attribution(tenant_id,sales_agent_id,deploy_agent_id,status,claimed_by,decided_by,decided_at,decision_note) VALUES(?,?,?,'confirmed',NULL,?,datetime('now'),?)
    ON CONFLICT(tenant_id) DO UPDATE SET sales_agent_id=excluded.sales_agent_id, deploy_agent_id=excluded.deploy_agent_id, status='confirmed', decided_by=excluded.decided_by, decided_at=excluded.decided_at, decision_note=excluded.decision_note`)
    .run(t.id, sales, deploy, by, clip(b.note, 300));
  syncCommissions(t.id);
  return attribution(t.id);
}
export function decideClaim(tenantId, approve, by, note = null) {
  const a = db().prepare('SELECT * FROM field_attribution WHERE tenant_id=?').get(tenantId);
  if (!a) throw notFound('No claim for this workspace');
  db().prepare("UPDATE field_attribution SET status=?, decided_by=?, decided_at=datetime('now'), decision_note=? WHERE tenant_id=?").run(approve ? 'confirmed' : 'rejected', by, clip(note, 300), tenantId);
  if (approve) syncCommissions(tenantId);
  else db().prepare("UPDATE field_commissions SET status='reversed', note=COALESCE(note,'')||' (claim rejected)' WHERE tenant_id=? AND status IN ('pending','approved') AND kind<>'adjustment'").run(tenantId);
  return attribution(tenantId);
}
/** The deployment agent marks the workspace live: staff can sign in, data is loaded, training is booked or done. */
export function markGoLive(operator, tenantId, note, { manager = false } = {}) {
  const a = db().prepare('SELECT * FROM field_attribution WHERE tenant_id=?').get(tenantId);
  if (!a || (!manager && a.deploy_agent_id !== operator.id)) throw new HttpError(403, 'Only the deployment agent of this workspace can mark it live');
  if (a.golive_at) return attribution(tenantId);
  db().prepare("UPDATE field_attribution SET golive_at=datetime('now'), golive_by=?, golive_note=? WHERE tenant_id=?").run(operator.id || null, clip(note, 500), tenantId);
  syncCommissions(tenantId);
  return attribution(tenantId);
}

const ATTR_SQL = `SELECT f.*, t.name AS workspace_name, t.slug AS workspace_slug, t.plan, t.status AS workspace_status, s.name AS sales_agent_name, d.name AS deploy_agent_name
  FROM field_attribution f JOIN tenants t ON t.id=f.tenant_id LEFT JOIN platform_admins s ON s.id=f.sales_agent_id LEFT JOIN platform_admins d ON d.id=f.deploy_agent_id`;
const shapeAttr = (a) => {
  if (!a) return null;
  const first = firstPaidAt(a.tenant_id);
  const months = paidMonths(a.tenant_id);
  return { ...a, plan_name: PLANS[a.plan]?.name || a.plan, first_paid_at: first, paid_months: months, claimed_after_payment: !!(first && a.claimed_by && a.claimed_at > first) };
};
export const attribution = (tenantId) => shapeAttr(db().prepare(`${ATTR_SQL} WHERE f.tenant_id=?`).get(tenantId));
export function listAttributions({ agentId = null } = {}) {
  const rows = agentId ? db().prepare(`${ATTR_SQL} WHERE f.sales_agent_id=? OR f.deploy_agent_id=? ORDER BY f.claimed_at DESC`).all(agentId, agentId)
    : db().prepare(`${ATTR_SQL} ORDER BY CASE f.status WHEN 'claimed' THEN 0 ELSE 1 END, f.claimed_at DESC`).all();
  return rows.map(shapeAttr);
}

// ---------------------------------------------------------------- commission engine
const DAY = 86_400_000;
const ymd = (d) => d.toISOString().slice(0, 10);
/** The payday for money earned on `earned`: the first payout_day after the month it was earned in that falls on or after the end of the refund window. */
export function payoutDate(earned, rules = getRules()) {
  const t = Date.parse(String(earned || '').replace(' ', 'T') + (String(earned || '').length > 10 && !/Z$/.test(earned) ? 'Z' : ''));
  if (!Number.isFinite(t)) return null;
  const e = new Date(t), clear = ymd(new Date(t + rules.refund_days * DAY));
  for (let k = 1; k < 24; k += 1) {
    const p = ymd(new Date(Date.UTC(e.getUTCFullYear(), e.getUTCMonth() + k, rules.payout_day)));
    if (p >= clear) return p;
  }
  return null;
}
function monthsCovered(inv) {
  const a = Date.parse(inv.period_start || ''), b = Date.parse(inv.period_end || '');
  if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a) return 1;
  return Math.max(1, Math.round((b - a) / DAY / 30.4));
}
const paidInvoices = (tenantId) => db().prepare("SELECT * FROM invoices WHERE tenant_id=? AND status='paid' AND amount>0 ORDER BY created_at, id").all(tenantId);
const refundedIds = (tenantId) => new Set(db().prepare('SELECT invoice_id FROM refunds WHERE tenant_id=? AND invoice_id IS NOT NULL').all(tenantId).map((r) => r.invoice_id));
function paidMonths(tenantId) {
  const refunded = refundedIds(tenantId);
  return paidInvoices(tenantId).filter((i) => !refunded.has(i.id)).reduce((n, i) => n + monthsCovered(i), 0);
}

/** Works out the commission lines a confirmed workspace has earned so far. Safe to run any number of times. */
export function syncCommissions(tenantId) {
  const a = db().prepare('SELECT * FROM field_attribution WHERE tenant_id=?').get(tenantId);
  if (!a || a.status !== 'confirmed') return 0;
  const rules = getRules();
  const refunded = refundedIds(tenantId);
  const invs = paidInvoices(tenantId);
  let added = 0, month = 0, firstBasis = null, firstCurrency = HOME, firstInvoice = null, firstAt = null;
  const earned = (agent, role) => db().prepare("SELECT COALESCE(SUM(amount),0) AS n FROM field_commissions WHERE agent_id=? AND tenant_id=? AND role=? AND kind NOT IN ('adjustment') AND status<>'reversed'").get(agent, tenantId, role).n;
  const add = (agent, role, kind, monthNo, basis, pct, currency, invoiceId, earnedAt) => {
    if (!agent) return;
    const cap = role === 'sales' ? rules.cap_sales : rules.cap_deploy;
    let amount = Math.round((basis * pct) / 100);
    if (cap > 0) amount = Math.max(0, Math.min(amount, cap - earned(agent, role)));
    if (amount <= 0) return;
    const r = db().prepare('INSERT OR IGNORE INTO field_commissions(agent_id,tenant_id,role,kind,invoice_id,month_no,basis,pct,amount,currency,created_by,earned_at,payout_on) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(agent, tenantId, role, kind, invoiceId, monthNo, basis, pct, amount, currency, 'system', earnedAt, payoutDate(earnedAt, rules));
    added += r.changes;
  };
  for (const inv of invs) {
    if (refunded.has(inv.id)) continue;
    const months = monthsCovered(inv);
    const basis = Math.round(Math.max(0, inv.amount - (inv.one_time_amount || 0)) / months);
    if (basis <= 0) { month += months; continue; }
    if (firstBasis == null) { firstBasis = basis; firstCurrency = inv.currency; firstInvoice = inv.id; firstAt = inv.created_at; }
    for (let m = month + 1; m <= month + months; m += 1) {
      if (m === 1) add(a.sales_agent_id, 'sales', 'first', 1, basis, rules.sales_first_pct, inv.currency, inv.id, inv.created_at);
      else if (m <= rules.sales_monthly_until) add(a.sales_agent_id, 'sales', 'monthly', m, basis, rules.sales_monthly_pct, inv.currency, inv.id, inv.created_at);
      if (m === rules.deploy_retention_month) add(a.deploy_agent_id, 'deploy', 'retention', m, basis, rules.deploy_retention_pct, inv.currency, inv.id, inv.created_at);
    }
    if (months >= 12) add(a.sales_agent_id, 'sales', 'yearly_bonus', month + 1, basis, rules.sales_yearly_bonus_pct, inv.currency, inv.id, inv.created_at);
    month += months;
  }
  if (a.golive_at && firstBasis != null) add(a.deploy_agent_id, 'deploy', 'golive', 1, firstBasis, rules.deploy_golive_pct, firstCurrency, firstInvoice, a.golive_at > firstAt ? a.golive_at : firstAt);
  // a refund takes the commission on that invoice back: unpaid lines are reversed, paid ones get a negative line
  for (const invId of refunded) {
    const lines = db().prepare("SELECT * FROM field_commissions WHERE tenant_id=? AND invoice_id=? AND kind NOT IN ('clawback','adjustment')").all(tenantId, invId);
    for (const l of lines) {
      if (l.status === 'pending' || l.status === 'approved') db().prepare("UPDATE field_commissions SET status='reversed', note='Invoice refunded' WHERE id=?").run(l.id);
      else if (l.status === 'paid') {
        const now = new Date().toISOString().slice(0, 19).replace('T', ' ');
        const r = db().prepare("INSERT OR IGNORE INTO field_commissions(agent_id,tenant_id,role,kind,invoice_id,month_no,basis,pct,amount,currency,note,created_by,earned_at,payout_on) VALUES(?,?,?,'clawback',?,?,?,?,?,?,?,?,?,?)")
          .run(l.agent_id, tenantId, l.role, invId, -l.id, l.basis, l.pct, -l.amount, l.currency, 'Invoice refunded after payout: taken from the next payout', 'system', now, ymd(new Date()));
        added += r.changes;
      }
    }
  }
  return added;
}
export function syncAll() {
  let n = 0;
  for (const r of db().prepare("SELECT tenant_id FROM field_attribution WHERE status='confirmed'").all()) n += syncCommissions(r.tenant_id);
  return n;
}

const COMM_SQL = `SELECT c.*, a.name AS agent_name, t.name AS workspace_name, t.plan FROM field_commissions c LEFT JOIN platform_admins a ON a.id=c.agent_id LEFT JOIN tenants t ON t.id=c.tenant_id`;
const today = () => new Date().toISOString().slice(0, 10);
const shapeComm = (c) => ({ ...c, kind_label: KINDS[c.kind] || c.kind, plan_name: PLANS[c.plan]?.name || c.plan || null, due: ['pending', 'approved'].includes(c.status) && (!c.payout_on || c.payout_on <= today()) });
export function listCommissions({ agentId = null, status = null } = {}) {
  const where = [], args = [];
  if (agentId) { where.push('c.agent_id=?'); args.push(agentId); }
  if (status) { where.push('c.status=?'); args.push(status); }
  return db().prepare(`${COMM_SQL}${where.length ? ` WHERE ${where.join(' AND ')}` : ''} ORDER BY c.created_at DESC, c.id DESC LIMIT 1000`).all(...args).map(shapeComm);
}
export function totals(agentId = null) {
  const rows = db().prepare(`SELECT status, currency, SUM(amount) AS n FROM field_commissions ${agentId ? 'WHERE agent_id=?' : ''} GROUP BY status, currency`).all(...(agentId ? [agentId] : []));
  const out = { pending: {}, approved: {}, paid: {}, reversed: {}, due: {}, held: {} };
  for (const r of rows) out[r.status][r.currency] = r.n;
  // unpaid money split by payday: due now (refund window closed) or held until a later 5th
  for (const r of db().prepare(`SELECT currency, SUM(amount) AS n, (payout_on IS NULL OR payout_on<=?) AS due FROM field_commissions WHERE status IN ('pending','approved') ${agentId ? 'AND agent_id=?' : ''} GROUP BY currency, due`).all(today(), ...(agentId ? [agentId] : []))) out[r.due ? 'due' : 'held'][r.currency] = r.n;
  out.next_payday = db().prepare(`SELECT MIN(payout_on) AS d FROM field_commissions WHERE status IN ('pending','approved') AND payout_on>? ${agentId ? 'AND agent_id=?' : ''}`).get(today(), ...(agentId ? [agentId] : [])).d || null;
  const month = new Date().toISOString().slice(0, 7);
  out.paid_this_month = db().prepare(`SELECT currency, SUM(amount) AS n FROM field_commissions WHERE status='paid' AND substr(paid_at,1,7)=? ${agentId ? 'AND agent_id=?' : ''} GROUP BY currency`).all(month, ...(agentId ? [agentId] : []))
    .reduce((o, r) => ({ ...o, [r.currency]: r.n }), {});
  return out;
}
export function approveLines(ids, by) {
  const list = (Array.isArray(ids) ? ids : [ids]).map(Number).filter(Boolean);
  if (!list.length) throw bad('Pick at least one line');
  const st = db().prepare("UPDATE field_commissions SET status='approved', approved_by=?, approved_at=datetime('now') WHERE id=? AND status='pending'");
  let n = 0; for (const id of list) n += st.run(by, id).changes;
  return { approved: n };
}
export function payLines(ids, ref, by) {
  const list = (Array.isArray(ids) ? ids : [ids]).map(Number).filter(Boolean);
  if (!list.length) throw bad('Pick at least one line');
  const payout = clip(ref, 120);
  if (!payout) throw bad('Type the payroll or transfer reference');
  // a line whose refund window is still open (payout date in the future) waits for its own payday
  const st = db().prepare("UPDATE field_commissions SET status='paid', paid_at=datetime('now'), payout_ref=?, approved_by=COALESCE(approved_by,?), approved_at=COALESCE(approved_at,datetime('now')) WHERE id=? AND status IN ('pending','approved') AND (payout_on IS NULL OR payout_on<=?)");
  let n = 0; for (const id of list) n += st.run(payout, by, id, today()).changes;
  return { paid: n, held: list.length - n };
}
export function reverseLine(id, by, note) {
  const c = db().prepare('SELECT * FROM field_commissions WHERE id=?').get(id);
  if (!c) throw notFound('Line not found');
  if (c.status === 'paid') throw bad('This line is already paid. Add a negative adjustment instead.');
  db().prepare("UPDATE field_commissions SET status='reversed', note=?, approved_by=? WHERE id=?").run(clip(note, 300) || 'Reversed by a manager', by, id);
  return shapeComm(db().prepare(`${COMM_SQL} WHERE c.id=?`).get(id));
}
/** A manager adds a bonus, the onsite-training share, an upgrade bonus or a correction (negative amounts allowed). */
export function addAdjustment(by, b = {}) {
  const agent = Number(b.agent_id);
  if (!agent || !isAgentId(agent)) throw bad('Pick the agent');
  const amount = Math.round(Number(b.amount));
  if (!Number.isFinite(amount) || amount === 0 || Math.abs(amount) > 10_000_000) throw bad('Type an amount (negative to take money back)');
  const note = clip(b.note, 300);
  if (!note) throw bad('Say what the adjustment is for');
  const role = AGENT_ROLES[db().prepare('SELECT role FROM platform_admins WHERE id=?').get(agent)?.role] || 'sales';
  const tenant = b.tenant_id ? Number(b.tenant_id) : null;
  const now = new Date().toISOString().slice(0, 19).replace('T', ' ');
  const id = db().prepare("INSERT INTO field_commissions(agent_id,tenant_id,role,kind,amount,currency,note,created_by,earned_at,payout_on) VALUES(?,?,?,'adjustment',?,?,?,?,?,?)")
    .run(agent, tenant, role, amount, String(b.currency || HOME).toUpperCase().slice(0, 3), note, by, now, dateOnly(b.payout_on) || ymd(new Date())).lastInsertRowid;
  return shapeComm(db().prepare(`${COMM_SQL} WHERE c.id=?`).get(id));
}

/** Everything one agent sees on "My field sales". */
export function myOverview(operator) {
  syncAll();
  const today = new Date().toISOString().slice(0, 10);
  const visits = listVisits({ agentId: operator.id, limit: 300 });
  return {
    me: { id: operator.id, name: operator.name, role: operator.role, slot: AGENT_ROLES[operator.role] || null },
    partners: agentsList().filter((a) => a.active && a.id !== operator.id).map(({ id, name, role, slot }) => ({ id, name, role, slot })),
    outcomes: OUTCOMES,
    plans: payTable().map(({ plan, name }) => ({ plan, name })),
    visits,
    follow_ups: visits.filter((v) => v.next_follow_up && v.next_follow_up <= today && !['paid', 'not_interested'].includes(v.outcome)),
    today: { visits: visits.filter((v) => v.created_at.slice(0, 10) === today).length, demos: visits.filter((v) => v.created_at.slice(0, 10) === today && ['demo', 'trial', 'paid'].includes(v.outcome)).length },
    workspaces: listAttributions({ agentId: operator.id }).map(({ tenant_id, workspace_name, plan_name, status, sales_agent_id, deploy_agent_id, sales_agent_name, deploy_agent_name, golive_at, first_paid_at, paid_months }) =>
      ({ tenant_id, workspace_name, plan_name, status, sales_agent_name, deploy_agent_name, golive_at, first_paid_at, paid_months, i_am: sales_agent_id === operator.id ? 'sales' : deploy_agent_id === operator.id ? 'deploy' : null })),
    commissions: listCommissions({ agentId: operator.id }),
    totals: totals(operator.id),
    pay_table: payTable(),
    rules: getRules(),
  };
}
export function teamOverview() {
  syncAll();
  const agents = agentsList().map((a) => ({ ...a, totals: totals(a.id), visits_7d: db().prepare("SELECT COUNT(*) AS n FROM field_visits WHERE (agent_id=? OR partner_id=?) AND created_at>=datetime('now','-7 days')").get(a.id, a.id).n }));
  return { agents, attributions: listAttributions(), commissions: listCommissions(), visits: listVisits({ limit: 300 }), totals: totals(), rules: getRules(), pay_table: payTable(), outcomes: OUTCOMES, kinds: KINDS };
}

