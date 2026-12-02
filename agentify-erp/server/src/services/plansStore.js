// Plans, add-ons and coupons in the platform database. Prices are versioned: editing a price adds a new row with the date
// it takes effect, so earlier prices stay on record and invoices keep the amount actually charged. Workspaces already
// subscribed keep the price they signed up at (tenants.price_amount) until a new payment renews them at the then-current price.
//
// Effects of editing a plan on existing workspaces:
//   name / description / features / visibility      immediate, cosmetic
//   limits (users, projects, properties, storage,
//           API access, modules)                     immediate for every workspace on the plan (unless it has its own overrides)
//   prices / setup fee                               new purchases and renewals only
//   on sale (active = 0)                             no new purchases; current subscribers can still renew
//   product family                                   cannot be changed once a workspace is subscribed to the plan
import { PLANS, DEFAULT_PLANS, DEFAULT_CONSTRUCTION_PLANS, DEFAULT_TIER_PLANS, PLAN_SETTINGS, MODULES, PRODUCT_CHOICES, INTERVAL_KEYS, FEATURE_GATES, setAddonLookup } from './plans.js';
import { LADDER_PLANS, LADDER_ADDONS, LADDER_REGIONAL, ADDON_USD, ADDON_AED, ladderState, setLadder } from './planLadder.js';
import { termPrice } from '../../../shared/termDiscounts.js';
import { bad, HttpError } from '../util.js';
import { TIER_IDS, tierForPlan } from '../../../shared/partnerTiers.js';
import { cleanEmailLimits } from './emailLimits.js';
import { cleanWhatsappLimits } from './whatsappLimits.js';

export const PLANS_SCHEMA = `
CREATE TABLE IF NOT EXISTS plans(
  id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT, seats INTEGER, projects INTEGER, grace_days INTEGER NOT NULL DEFAULT 7,
  modules TEXT, visible INTEGER NOT NULL DEFAULT 1, active INTEGER NOT NULL DEFAULT 1, sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')), updated_by TEXT);
CREATE TABLE IF NOT EXISTS plan_prices(
  id INTEGER PRIMARY KEY, plan_id TEXT NOT NULL REFERENCES plans(id) ON DELETE CASCADE, currency TEXT NOT NULL, interval TEXT NOT NULL CHECK(interval IN ('month','half','year')),
  amount INTEGER NOT NULL CHECK(amount >= 0), effective_from TEXT NOT NULL DEFAULT (datetime('now')), created_by TEXT);
CREATE INDEX IF NOT EXISTS idx_plan_prices ON plan_prices(plan_id, currency, interval, effective_from);
-- optional extras sold on top of a plan (extra users, storage, API access, ...); entitlements are added to the plan's limits
CREATE TABLE IF NOT EXISTS addons(
  id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT, product TEXT NOT NULL DEFAULT 'any', price TEXT NOT NULL DEFAULT '{}', entitlements TEXT NOT NULL DEFAULT '{}',
  active INTEGER NOT NULL DEFAULT 1, sort_order INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL DEFAULT (datetime('now')), updated_by TEXT);
CREATE TABLE IF NOT EXISTS tenant_addons(
  id INTEGER PRIMARY KEY, tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE, addon_id TEXT NOT NULL REFERENCES addons(id), quantity INTEGER NOT NULL DEFAULT 1 CHECK(quantity >= 1),
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','ended')), started_at TEXT NOT NULL DEFAULT (datetime('now')), ended_at TEXT, source TEXT, created_by TEXT);
CREATE INDEX IF NOT EXISTS idx_tenant_addons ON tenant_addons(tenant_id, status);
-- discount codes for local / manual payments (Stripe checkout uses Stripe's own promotion codes)
CREATE TABLE IF NOT EXISTS coupons(
  code TEXT PRIMARY KEY COLLATE NOCASE, description TEXT, percent_off INTEGER CHECK(percent_off IS NULL OR (percent_off BETWEEN 1 AND 100)), amount_off TEXT,
  products TEXT, plans TEXT, intervals TEXT, first_payment_only INTEGER NOT NULL DEFAULT 1, max_redemptions INTEGER, valid_from TEXT, valid_until TEXT,
  active INTEGER NOT NULL DEFAULT 1, created_by TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS coupon_redemptions(
  id INTEGER PRIMARY KEY, code TEXT NOT NULL, tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE, submission_id INTEGER, amount_off INTEGER NOT NULL, currency TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')), UNIQUE(code, submission_id));
CREATE INDEX IF NOT EXISTS idx_coupon_redemptions ON coupon_redemptions(code);
`;
/** Columns added to plans for the SaaS release (product families, more limits, marketing content, setup fee). */
const PLAN_COLUMNS = [['product', "TEXT NOT NULL DEFAULT 'real_estate'"], ['properties', 'INTEGER'], ['storage_mb', 'INTEGER'], ['api_access', 'INTEGER NOT NULL DEFAULT 1'],
  ['features', 'TEXT'], ['highlight', 'INTEGER NOT NULL DEFAULT 0'], ['trial_eligible', 'INTEGER NOT NULL DEFAULT 1'], ['setup_fee', 'TEXT'], ['email_limits', 'TEXT'], ['whatsapp_limits', 'TEXT'],
  ['allowances', 'TEXT'], ['launch_offer', 'INTEGER NOT NULL DEFAULT 0'], ['regional', 'TEXT'], ['partner_tier', 'TEXT']];
export const CURRENCIES = ['PKR', 'USD', 'GBP', 'CAD', 'AED'];
const ID_RE = /^[a-z][a-z0-9_]{1,30}$/;
/** Partner tier pinned on a plan: a tier id, 'none' (no tier), or null (automatic). */
const cleanTier = (v) => {
  if (v === null || v === '' || v === 'auto') return null;
  if (v === 'none' || TIER_IDS.includes(v)) return v;
  throw bad(`Partner tier must be automatic, none or one of: ${TIER_IDS.join(', ')}`);
};

let db = null;
const setting = (k) => db.prepare('SELECT value FROM platform_settings WHERE key=?').get(k)?.value;
const mark = (k) => db.prepare("INSERT OR IGNORE INTO platform_settings(key,value) VALUES(?,'1')").run(k);

function insertPlan(id, p, sort) {
  db.prepare('INSERT OR IGNORE INTO plans(id,name,product,seats,projects,properties,storage_mb,api_access,sort_order,updated_by) VALUES(?,?,?,?,?,?,?,?,?,?)')
    .run(id, p.name, p.product, p.seats, p.projects, p.properties ?? null, p.storage_mb ?? null, p.api_access ? 1 : 0, sort, 'system');
  if (p.allowances) db.prepare('UPDATE plans SET allowances=?, launch_offer=?, features=?, email_limits=?, highlight=?, visible=? WHERE id=? AND allowances IS NULL')
    .run(JSON.stringify(p.allowances), p.launch_offer ? 1 : 0, JSON.stringify(p.features || []), p.email_limits ? JSON.stringify(p.email_limits) : null, p.highlight ? 1 : 0, 0, id);
  for (const [cur, byInt] of Object.entries(p.price)) for (const [int, amount] of Object.entries(byInt)) {
    if (!db.prepare('SELECT 1 FROM plan_prices WHERE plan_id=? AND currency=? AND interval=?').get(id, cur, int)) db.prepare("INSERT INTO plan_prices(plan_id,currency,interval,amount,effective_from,created_by) VALUES(?,?,?,?,'2000-01-01 00:00:00','system')").run(id, cur, int, amount);
  }
}

/** Called once by platformDb(): create/upgrade the tables, seed the default plans once, load PLANS. */
export function initPlans(pdb) {
  db = pdb;
  db.exec(PLANS_SCHEMA);
  const have = new Set(db.prepare('PRAGMA table_info(plans)').all().map((c) => c.name));
  for (const [c, def] of PLAN_COLUMNS) if (!have.has(c)) db.exec(`ALTER TABLE plans ADD COLUMN ${c} ${def}`);
  // plan_prices began with monthly and yearly only; the 6-month period needs the wider CHECK, which SQLite can only change by rebuilding the table
  if (!/'half'/.test(db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='plan_prices'").get()?.sql || '')) {
    db.exec(`BEGIN; ALTER TABLE plan_prices RENAME TO plan_prices_old; DROP INDEX IF EXISTS idx_plan_prices;
      CREATE TABLE plan_prices(id INTEGER PRIMARY KEY, plan_id TEXT NOT NULL REFERENCES plans(id) ON DELETE CASCADE, currency TEXT NOT NULL, interval TEXT NOT NULL CHECK(interval IN ('month','half','year')),
        amount INTEGER NOT NULL CHECK(amount >= 0), effective_from TEXT NOT NULL DEFAULT (datetime('now')), created_by TEXT);
      INSERT INTO plan_prices(id,plan_id,currency,interval,amount,effective_from,created_by) SELECT id,plan_id,currency,interval,amount,effective_from,created_by FROM plan_prices_old;
      DROP TABLE plan_prices_old; CREATE INDEX IF NOT EXISTS idx_plan_prices ON plan_prices(plan_id, currency, interval, effective_from); COMMIT;`);
  }
  const sub = new Set(db.prepare('PRAGMA table_info(payment_submissions)').all().map((c) => c.name));
  for (const [c, def] of [['coupon_code', 'TEXT'], ['discount_amount', 'INTEGER NOT NULL DEFAULT 0'], ['setup_fee', 'INTEGER NOT NULL DEFAULT 0'], ['addons', 'TEXT'], ['list_amount', 'INTEGER']]) if (!sub.has(c)) db.exec(`ALTER TABLE payment_submissions ADD COLUMN ${c} ${def}`);
  if (!db.prepare('SELECT 1 FROM plans LIMIT 1').get()) {
    let i = 0;
    for (const [id, p] of Object.entries(DEFAULT_PLANS)) insertPlan(id, p, i++);
  }
  // existing real-estate plans keep their limits; the new limits start at the seeded values for the known tiers only
  if (!setting('seeded_saas_limits')) {
    for (const [id, p] of Object.entries(DEFAULT_PLANS)) db.prepare('UPDATE plans SET properties=COALESCE(properties,?), storage_mb=COALESCE(storage_mb,?), api_access=? WHERE id=?').run(p.properties, p.storage_mb, p.api_access ? 1 : 0, id);
    mark('seeded_saas_limits');
  }
  // the construction product family is added once; deleting or renaming those plans later is respected
  if (!setting('seeded_construction_plans')) {
    let i = (db.prepare('SELECT COALESCE(MAX(sort_order),0) n FROM plans').get().n || 0) + 1;
    for (const [id, p] of Object.entries(DEFAULT_CONSTRUCTION_PLANS)) insertPlan(id, p, i++);
    mark('seeded_construction_plans');
  }
  // placeholder prices in the other launch currencies, derived from the USD price once; the platform owner edits them in the console
  if (!setting('seeded_local_currencies_v1')) {
    const RATE = { GBP: 0.8, AED: 3.67, CAD: 1.4 };
    for (const r of db.prepare("SELECT plan_id, interval, amount FROM plan_prices WHERE currency='USD'").all()) {
      for (const [cur, k] of Object.entries(RATE)) {
        if (db.prepare('SELECT 1 FROM plan_prices WHERE plan_id=? AND currency=? AND interval=?').get(r.plan_id, cur, r.interval)) continue;
        db.prepare("INSERT INTO plan_prices(plan_id,currency,interval,amount,effective_from,created_by) VALUES(?,?,?,?,'2000-01-01 00:00:00','system')").run(r.plan_id, cur, r.interval, Math.round(r.amount * k));
      }
    }
    mark('seeded_local_currencies_v1');
  }
  // the three content tiers are added once as HIDDEN plans: the owner reviews the demo prices in the console, then switches them on. Existing plans and workspaces are untouched.
  if (!setting('seeded_content_tiers_v1')) {
    let i = (db.prepare('SELECT COALESCE(MAX(sort_order),0) n FROM plans').get().n || 0) + 1;
    for (const [id, p] of Object.entries(DEFAULT_TIER_PLANS)) insertPlan(id, p, i++);
    mark('seeded_content_tiers_v1');
  }
  // the 7-tier Pakistan ladder is added once as HIDDEN plans (and its add-ons); nothing is switched on, and old plans and subscribers are untouched.
  // The owner reviews it in Console > Plans and uses "Switch to the plan ladder" when ready.
  if (!setting('seeded_ladder_v1')) {
    let i = (db.prepare('SELECT COALESCE(MAX(sort_order),0) n FROM plans').get().n || 0) + 1;
    for (const [id, p] of Object.entries(LADDER_PLANS)) { insertPlan(id, p, i++); db.prepare('UPDATE plans SET description=?, modules=NULL, trial_eligible=0 WHERE id=? AND description IS NULL').run(p.description || null, id); }
    for (const a of LADDER_ADDONS) db.prepare('INSERT OR IGNORE INTO addons(id,name,description,product,price,entitlements,active,sort_order,updated_by) VALUES(?,?,?,?,?,?,1,?,?)').run(a.id, a.name, a.description, a.product || 'any', JSON.stringify(a.price), JSON.stringify(a.entitlements), a.sort_order, 'system');
    mark('seeded_ladder_v1');
  }
  // v1.89: the ladder starts at Agent Plus (1,500 rupees). Retire the hidden/old Solo Agent plan (its workspaces move to Agent Plus at the same price they pay),
  // and refresh the ladder's wording, prices (Agency Starter) and feature switches (HRM, social). Subscribers keep the price they pay.
  if (!setting('seeded_ladder_v2')) {
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const [id, p] of Object.entries(LADDER_PLANS)) {
        db.prepare("UPDATE plans SET name=?, description=?, seats=?, properties=?, storage_mb=?, features=?, allowances=?, email_limits=?, highlight=?, updated_at=datetime('now'), updated_by='system' WHERE id=?")
          .run(p.name, p.description || null, p.seats, p.properties ?? null, p.storage_mb ?? null, JSON.stringify(p.features || []), JSON.stringify(p.allowances), p.email_limits ? JSON.stringify(p.email_limits) : null, p.highlight ? 1 : 0, id);
        for (const [cur, byInt] of Object.entries(p.price)) for (const [int, amount] of Object.entries(byInt)) {
          const now = db.prepare("SELECT amount FROM plan_prices WHERE plan_id=? AND currency=? AND interval=? AND effective_from<=datetime('now') ORDER BY effective_from DESC, id DESC LIMIT 1").get(id, cur, int);
          if (now && now.amount !== amount) db.prepare("INSERT INTO plan_prices(plan_id,currency,interval,amount,effective_from,created_by) VALUES(?,?,?,?,datetime('now'),'system')").run(id, cur, int, amount);
        }
      }
      if (db.prepare("SELECT 1 FROM plans WHERE id='lad_solo_agent'").get()) {
        db.prepare("UPDATE tenants SET plan='lad_agent_plus', updated_at=datetime('now') WHERE plan='lad_solo_agent'").run();
        db.prepare("UPDATE plans SET visible=0, active=0, updated_at=datetime('now'), updated_by='system' WHERE id='lad_solo_agent'").run();
      }
      mark('seeded_ladder_v2');
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
  }
  // USA launch: USD prices for the six ladder plans and their add-ons, plus USD wording (regional). Only fills gaps: a USD price or wording the owner already set is kept.
  // Nothing goes on sale here; the ladder switch decides that, and customers who pay in USD are the only ones who see these prices.
  if (!setting('seeded_ladder_us_v1')) {
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const [id, p] of Object.entries(LADDER_PLANS)) {
        if (!db.prepare('SELECT 1 FROM plans WHERE id=?').get(id)) continue;
        for (const [int, amount] of Object.entries(p.price.USD)) {
          if (!db.prepare("SELECT 1 FROM plan_prices WHERE plan_id=? AND currency='USD' AND interval=?").get(id, int)) db.prepare("INSERT INTO plan_prices(plan_id,currency,interval,amount,effective_from,created_by) VALUES(?,'USD',?,?,'2000-01-01 00:00:00','system')").run(id, int, amount);
        }
        db.prepare('UPDATE plans SET regional=? WHERE id=? AND regional IS NULL').run(JSON.stringify(LADDER_REGIONAL[id]), id);
      }
      for (const [id, usd] of Object.entries(ADDON_USD)) {
        const row = db.prepare('SELECT price FROM addons WHERE id=?').get(id);
        if (!row) continue;
        const price = parseJson(row.price, {});
        if (!price.USD) db.prepare("UPDATE addons SET price=?, updated_at=datetime('now'), updated_by='system' WHERE id=?").run(JSON.stringify({ ...price, USD: usd }), id);
      }
      mark('seeded_ladder_us_v1');
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
  }
  // UAE launch: AED prices for the six ladder plans and their add-ons, plus AED wording merged into `regional`. Fills gaps only: an AED price or wording the owner already set is kept.
  // Nothing goes on sale here; the ladder switch decides that, and only customers who pay in AED see these prices.
  if (!setting('seeded_ladder_ae_v1')) {
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const [id, p] of Object.entries(LADDER_PLANS)) {
        const row = db.prepare('SELECT regional FROM plans WHERE id=?').get(id);
        if (!row) continue;
        for (const [int, amount] of Object.entries(p.price.AED)) {
          if (!db.prepare("SELECT 1 FROM plan_prices WHERE plan_id=? AND currency='AED' AND interval=?").get(id, int)) db.prepare("INSERT INTO plan_prices(plan_id,currency,interval,amount,effective_from,created_by) VALUES(?,'AED',?,?,'2000-01-01 00:00:00','system')").run(id, int, amount);
        }
        const reg = parseJson(row.regional, {}) || {};
        if (!reg.AED) db.prepare('UPDATE plans SET regional=? WHERE id=?').run(JSON.stringify({ ...reg, AED: LADDER_REGIONAL[id].AED }), id);
      }
      for (const [id, aed] of Object.entries(ADDON_AED)) {
        const row = db.prepare('SELECT price FROM addons WHERE id=?').get(id);
        if (!row) continue;
        const price = parseJson(row.price, {});
        if (!price.AED) db.prepare("UPDATE addons SET price=?, updated_at=datetime('now'), updated_by='system' WHERE id=?").run(JSON.stringify({ ...price, AED: aed }), id);
      }
      mark('seeded_ladder_ae_v1');
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
  }
  // v1.93: billing-term discounts for every country: 5% off a 6-month plan and 10% off a 12-month plan (shared/termDiscounts.js). Every plan and recurring add-on
  // price for those periods is re-derived from its monthly price. A changed price is a NEW dated price row (history kept); subscribers keep the price they pay
  // until they renew. Prices the owner edits in the console later are respected (this runs once).
  if (!setting('term_discounts_v1')) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const months = db.prepare("SELECT plan_id, currency, amount FROM plan_prices p WHERE interval='month' AND amount>0 AND effective_from<=datetime('now') AND id=(SELECT q.id FROM plan_prices q WHERE q.plan_id=p.plan_id AND q.currency=p.currency AND q.interval='month' AND q.effective_from<=datetime('now') ORDER BY q.effective_from DESC, q.id DESC LIMIT 1)").all();
      for (const m of months) for (const int of ['half', 'year']) {
        const want = termPrice(m.amount, int, m.currency);
        const now = db.prepare("SELECT amount FROM plan_prices WHERE plan_id=? AND currency=? AND interval=? AND effective_from<=datetime('now') ORDER BY effective_from DESC, id DESC LIMIT 1").get(m.plan_id, m.currency, int);
        if (!now || now.amount !== want) db.prepare("INSERT INTO plan_prices(plan_id,currency,interval,amount,effective_from,created_by) VALUES(?,?,?,?,datetime('now'),'system')").run(m.plan_id, m.currency, int, want);
      }
      for (const a of db.prepare('SELECT id, price, entitlements FROM addons').all()) {
        if (parseJson(a.entitlements, {})?.topup_credits) continue; // one-time packs cost the same for every period
        const price = parseJson(a.price, {}) || {};
        let changed = false;
        for (const [cur, v] of Object.entries(price)) if (v && v.month > 0) { const h = termPrice(v.month, 'half', cur), y = termPrice(v.month, 'year', cur); if (v.half !== h || v.year !== y) { price[cur] = { ...v, half: h, year: y }; changed = true; } }
        if (changed) db.prepare("UPDATE addons SET price=?, updated_at=datetime('now'), updated_by='system' WHERE id=?").run(JSON.stringify(price), a.id);
      }
      mark('term_discounts_v1');
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
  }
  setAddonLookup((tenant) => {
    if (!tenant?.id) return [];
    return db.prepare("SELECT a.entitlements, ta.quantity FROM tenant_addons ta JOIN addons a ON a.id=ta.addon_id WHERE ta.tenant_id=? AND ta.status='active'").all(tenant.id).map((r) => {
      const e = parseJson(r.entitlements) || {};
      const out = {};
      for (const k of ['seats', 'projects', 'properties', 'storage_mb']) if (e[k]) out[k] = Number(e[k]) * r.quantity;
      if (e.api_access) out.api_access = true;
      return out;
    });
  });
  reloadPlans();
}

const parseJson = (s, d = null) => { try { return s ? JSON.parse(s) : d; } catch { return d; } };
/** Rebuild the in-memory PLANS object in place (same object, so every importer sees the change). */
export function reloadPlans() {
  const rows = db.prepare('SELECT * FROM plans ORDER BY sort_order, id').all();
  const prices = db.prepare(`SELECT p.plan_id, p.currency, p.interval, p.amount FROM plan_prices p
    WHERE p.id = (SELECT q.id FROM plan_prices q WHERE q.plan_id=p.plan_id AND q.currency=p.currency AND q.interval=p.interval AND q.effective_from<=datetime('now') ORDER BY q.effective_from DESC, q.id DESC LIMIT 1)`).all();
  for (const k of Object.keys(PLANS)) delete PLANS[k];
  for (const r of rows) {
    const price = {};
    for (const p of prices.filter((x) => x.plan_id === r.id)) (price[p.currency] ||= {})[p.interval] = p.amount;
    PLANS[r.id] = { name: r.name, product: r.product || 'real_estate', description: r.description, seats: r.seats, projects: r.projects, properties: r.properties, storage_mb: r.storage_mb, api_access: !!r.api_access,
      grace_days: r.grace_days, modules: r.modules ? JSON.parse(r.modules) : null, visible: !!r.visible, active: !!r.active, features: parseJson(r.features, []), highlight: !!r.highlight,
      trial_eligible: r.trial_eligible !== 0, setup_fee: parseJson(r.setup_fee, {}), email_limits: parseJson(r.email_limits, null), whatsapp_limits: parseJson(r.whatsapp_limits, null), allowances: parseJson(r.allowances, null), launch_offer: !!r.launch_offer, regional: parseJson(r.regional, null), partner_tier: r.partner_tier || null, price };
  }
  PLAN_SETTINGS.trial_plan = setting('trial_plan') || (PLANS.growth ? 'growth' : Object.keys(PLANS)[0] || 'growth');
  PLAN_SETTINGS.trial_plans = { real_estate: PLAN_SETTINGS.trial_plan, construction: setting('trial_plan_construction') || (PLANS.con_professional ? 'con_professional' : null) };
  PLAN_SETTINGS.default_trial_days = Number(setting('default_trial_days') ?? 7);
  PLAN_SETTINGS.trial_reminder_days = parseJson(setting('trial_reminder_days'), [3, 1, 0]);
  PLAN_SETTINGS.renewal_reminder_days = parseJson(setting('renewal_reminder_days'), [7, 3, 1]);
  PLAN_SETTINGS.one_trial_per_email = setting('one_trial_per_email') !== '0';
}

export function listPlans() {
  const subs = Object.fromEntries(db.prepare("SELECT plan, COUNT(*) n FROM tenants WHERE is_legacy=0 AND status='active' AND subscription_status NOT IN ('trialing','pending','expired') GROUP BY plan").all().map((r) => [r.plan, r.n]));
  return db.prepare('SELECT * FROM plans ORDER BY sort_order, id').all().map((r) => ({
    id: r.id, name: r.name, product: r.product, description: r.description, seats: r.seats, projects: r.projects, properties: r.properties, storage_mb: r.storage_mb, api_access: !!r.api_access,
    grace_days: r.grace_days, modules: r.modules ? JSON.parse(r.modules) : null, features: parseJson(r.features, []), highlight: !!r.highlight, trial_eligible: r.trial_eligible !== 0, setup_fee: parseJson(r.setup_fee, {}), email_limits: parseJson(r.email_limits, null), whatsapp_limits: parseJson(r.whatsapp_limits, null), allowances: parseJson(r.allowances, null), launch_offer: !!r.launch_offer, regional: parseJson(r.regional, null), partner_tier: r.partner_tier || null, partner_tier_auto: tierForPlan(r.id, { price: PLANS[r.id]?.price }),
    visible: !!r.visible, active: !!r.active, sort_order: r.sort_order, updated_at: r.updated_at, updated_by: r.updated_by, subscribers: subs[r.id] || 0,
    price: PLANS[r.id]?.price || {},
    price_history: db.prepare('SELECT currency, interval, amount, effective_from, created_by FROM plan_prices WHERE plan_id=? ORDER BY effective_from DESC, id DESC LIMIT 40').all(r.id),
  }));
}

const limitVal = (v, label) => {
  if (v === null || v === '' || v === undefined) return null;
  const n = Math.trunc(Number(v));
  if (!(n >= 1 && n <= 10_000_000)) throw bad(`${label} must be a whole number from 1, or empty for unlimited`);
  return n;
};
export function cleanModules(m) {
  if (m === null || m === undefined) return null;
  if (!Array.isArray(m)) throw bad('Modules must be a list');
  const bad1 = m.filter((x) => !MODULES[x]);
  if (bad1.length) throw bad(`Unknown module(s): ${bad1.join(', ')}`);
  return [...new Set(m)];
}
const cleanFeatures = (f) => {
  if (f === null || f === undefined) return null;
  if (!Array.isArray(f)) throw bad('Features must be a list of short lines');
  return f.map((x) => String(x || '').trim().slice(0, 120)).filter(Boolean).slice(0, 30);
};
export const REEL_SECONDS_CHOICES = [8, 16, 24];
export const TIER_FLAGS = { content_calendar: 'Content calendar', bulk_generator: 'Bulk monthly generator', brand_kit: 'Brand kit', listing_to_post: 'Listing to post', priority_queue: 'Priority queue' };
const wholeOrNull = (v, label, max = 10_000_000) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0 || n > max) throw bad(`${label} must be a whole number from 0, or empty for no limit`);
  return n;
};
/** Content allowances of a plan: credits per currency, posts per day / month, longest reel and feature flags. Empty = the plan sets none. */
export function cleanAllowances(a) {
  if (a === null || a === undefined || a === '') return null;
  if (typeof a !== 'object' || Array.isArray(a)) throw bad('Allowances must be an object');
  const out = { credits: {}, flags: {} };
  for (const [cur, v] of Object.entries(a.credits || {})) {
    if (cur !== 'default' && !CURRENCIES.includes(cur)) throw bad(`Credits: unknown currency ${cur}`);
    const n = wholeOrNull(v, `Credits in ${cur}`);
    if (n !== null) out.credits[cur] = n;
  }
  out.posts_per_day = wholeOrNull(a.posts_per_day, 'Posts per day', 1000);
  out.posts_per_month = wholeOrNull(a.posts_per_month, 'Posts per month', 100000);
  if (out.posts_per_day !== null && out.posts_per_month !== null && out.posts_per_day > out.posts_per_month) throw bad('Posts per day cannot be more than posts per month');
  const rs = wholeOrNull(a.reel_seconds, 'Longest reel');
  if (rs !== null && !REEL_SECONDS_CHOICES.includes(rs)) throw bad('The longest reel must be 8, 16 or 24 seconds');
  out.reel_seconds = rs;
  for (const k of [...Object.keys(TIER_FLAGS), ...Object.keys(FEATURE_GATES)]) if (a.flags?.[k] !== undefined) out.flags[k] = !!a.flags[k];
  return out;
}
export function cleanMoneyMap(m, label) {
  if (m === null || m === undefined || m === '') return {};
  if (typeof m !== 'object') throw bad(`${label} must be amounts per currency`);
  const out = {};
  for (const [cur, v] of Object.entries(m)) {
    if (v === null || v === '' || v === undefined) continue;
    if (!CURRENCIES.includes(cur)) throw bad(`${label}: unknown currency ${cur}`);
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0 || n > 1e9 || Math.trunc(n) !== n) throw bad(`${label} in ${cur} must be a whole amount`);
    if (n > 0) out[cur] = n;
  }
  return out;
}

/** Wording per currency: { USD: { description, features[] } }. Empty = every currency uses the plan's own wording. */
export function cleanRegional(r) {
  if (r === null || r === undefined || r === '') return null;
  if (typeof r !== 'object' || Array.isArray(r)) throw bad('Regional wording must be an object per currency');
  const out = {};
  for (const [cur, v] of Object.entries(r)) {
    if (!CURRENCIES.includes(cur)) throw bad(`Regional wording: unknown currency ${cur}`);
    const description = v?.description === undefined || v?.description === null ? null : String(v.description).trim().slice(0, 300) || null;
    const features = v?.features === undefined || v?.features === null ? null : cleanFeatures(v.features);
    if (description || features?.length) out[cur] = { ...(description ? { description } : {}), ...(features?.length ? { features } : {}) };
  }
  return Object.keys(out).length ? out : null;
}

/** Create or update a plan. Only prices that differ from the current ones get a new price row. */
export function savePlan(id, b, actor) {
  const pid = String(id || '').trim().toLowerCase();
  if (!ID_RE.test(pid) || ['trial', 'legacy', 'manual'].includes(pid)) throw bad('Plan ID must be 2-31 lowercase letters, digits or underscores, starting with a letter (not trial, legacy or manual)');
  const exists = db.prepare('SELECT * FROM plans WHERE id=?').get(pid);
  const name = String(b.name ?? exists?.name ?? '').trim();
  if (!name || name.length > 60) throw bad('Plan name is required (up to 60 characters)');
  const grace = b.grace_days === undefined ? (exists?.grace_days ?? 7) : Math.trunc(Number(b.grace_days));
  if (!(grace >= 0 && grace <= 90)) throw bad('Grace days must be between 0 and 90');
  const product = b.product === undefined ? exists?.product ?? 'real_estate' : String(b.product);
  if (!PRODUCT_CHOICES.includes(product)) throw bad(`Product must be one of: ${PRODUCT_CHOICES.join(', ')}`);
  if (exists && product !== exists.product && db.prepare("SELECT 1 FROM tenants WHERE plan=? AND subscription_status NOT IN ('trialing','pending')").get(pid)) throw bad('Workspaces are subscribed to this plan, so its product cannot change. Create a new plan instead.');
  const fields = {
    name, product, description: b.description === undefined ? exists?.description ?? null : (String(b.description || '').trim().slice(0, 300) || null),
    seats: b.seats === undefined ? exists?.seats ?? null : limitVal(b.seats, 'User limit'),
    projects: b.projects === undefined ? exists?.projects ?? null : limitVal(b.projects, 'Project limit'),
    properties: b.properties === undefined ? exists?.properties ?? null : limitVal(b.properties, 'Property limit'),
    storage_mb: b.storage_mb === undefined ? exists?.storage_mb ?? null : limitVal(b.storage_mb, 'Storage (MB)'),
    api_access: b.api_access === undefined ? exists?.api_access ?? 1 : (b.api_access ? 1 : 0),
    grace_days: grace,
    modules: b.modules === undefined ? exists?.modules ?? null : (cleanModules(b.modules) ? JSON.stringify(cleanModules(b.modules)) : null),
    features: b.features === undefined ? exists?.features ?? null : (cleanFeatures(b.features) ? JSON.stringify(cleanFeatures(b.features)) : null),
    highlight: b.highlight === undefined ? exists?.highlight ?? 0 : (b.highlight ? 1 : 0),
    trial_eligible: b.trial_eligible === undefined ? exists?.trial_eligible ?? 1 : (b.trial_eligible ? 1 : 0),
    setup_fee: b.setup_fee === undefined ? exists?.setup_fee ?? null : JSON.stringify(cleanMoneyMap(b.setup_fee, 'Setup fee')),
    email_limits: b.email_limits === undefined ? exists?.email_limits ?? null : (cleanEmailLimits(b.email_limits) ? JSON.stringify(cleanEmailLimits(b.email_limits)) : null),
    whatsapp_limits: b.whatsapp_limits === undefined ? exists?.whatsapp_limits ?? null : (cleanWhatsappLimits(b.whatsapp_limits) ? JSON.stringify(cleanWhatsappLimits(b.whatsapp_limits)) : null),
    allowances: b.allowances === undefined ? exists?.allowances ?? null : (cleanAllowances(b.allowances) ? JSON.stringify(cleanAllowances(b.allowances)) : null),
    launch_offer: b.launch_offer === undefined ? exists?.launch_offer ?? 0 : (b.launch_offer ? 1 : 0),
    regional: b.regional === undefined ? exists?.regional ?? null : (cleanRegional(b.regional) ? JSON.stringify(cleanRegional(b.regional)) : null),
    partner_tier: b.partner_tier === undefined ? exists?.partner_tier ?? null : cleanTier(b.partner_tier),
    visible: b.visible === undefined ? exists?.visible ?? 1 : (b.visible ? 1 : 0),
    active: b.active === undefined ? exists?.active ?? 1 : (b.active ? 1 : 0),
    sort_order: b.sort_order === undefined ? exists?.sort_order ?? (db.prepare('SELECT COALESCE(MAX(sort_order),0)+1 n FROM plans').get().n) : Math.trunc(Number(b.sort_order)) || 0,
  };
  const newPrices = [];
  for (const cur of CURRENCIES) for (const int of INTERVAL_KEYS) {
    const v = b.price?.[cur]?.[int];
    if (v === undefined || v === null || v === '') continue;
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0 || n > 1e9 || Math.trunc(n) !== n) throw bad(`${cur} ${int === 'half' ? '6-month' : int + 'ly'} price must be a whole amount`);
    if (PLANS[pid]?.price?.[cur]?.[int] !== n) newPrices.push([cur, int, n]);
  }
  if (!exists && !newPrices.some(([cur]) => cur === 'PKR')) throw bad('A new plan needs at least its PKR monthly and yearly prices');
  const changes = { created: !exists, fields: Object.keys(fields).filter((k) => !exists || String(exists[k] ?? '') !== String(fields[k] ?? '')), prices: newPrices.map(([c, i, a]) => ({ currency: c, interval: i, from: PLANS[pid]?.price?.[c]?.[i] ?? null, to: a })) };
  db.exec('BEGIN IMMEDIATE');
  try {
    if (exists) db.prepare(`UPDATE plans SET ${Object.keys(fields).map((k) => `${k}=?`).join(',')}, updated_at=datetime('now'), updated_by=? WHERE id=?`).run(...Object.values(fields), actor, pid);
    else db.prepare(`INSERT INTO plans(id,${Object.keys(fields).join(',')},updated_by) VALUES(?,${Object.keys(fields).map(() => '?').join(',')},?)`).run(pid, ...Object.values(fields), actor);
    for (const [cur, int, amount] of newPrices) db.prepare('INSERT INTO plan_prices(plan_id,currency,interval,amount,created_by) VALUES(?,?,?,?,?)').run(pid, cur, int, amount, actor);
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  reloadPlans();
  return { plan: listPlans().find((p) => p.id === pid), changes };
}

const dayList = (v, label) => {
  const arr = Array.isArray(v) ? v : String(v).split(',');
  const out = [...new Set(arr.map((x) => Math.trunc(Number(x))).filter((n) => Number.isFinite(n)))].sort((a, b) => b - a);
  if (out.some((n) => n < 0 || n > 60) || out.length > 6) throw bad(`${label}: up to 6 whole numbers of days between 0 and 60`);
  return out;
};
/** Trial length for new sign-ups, which plan's limits a trial gets per product, reminder schedules and trial abuse rules. */
export function savePlanSettings({ default_trial_days, trial_plan, trial_plan_construction, trial_reminder_days, renewal_reminder_days, one_trial_per_email }, actor) {
  const set = (k, v) => db.prepare("INSERT INTO platform_settings(key,value,updated_by,updated_at) VALUES(?,?,?,datetime('now')) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_by=excluded.updated_by, updated_at=excluded.updated_at").run(k, String(v), actor);
  if (default_trial_days !== undefined) {
    const n = Math.trunc(Number(default_trial_days));
    if (!(n >= 0 && n <= 365)) throw bad('Trial days must be between 0 and 365');
    set('default_trial_days', n);
  }
  if (trial_plan !== undefined) {
    if (!PLANS[trial_plan]) throw new HttpError(400, 'Unknown plan');
    set('trial_plan', trial_plan);
  }
  if (trial_plan_construction !== undefined) {
    if (!PLANS[trial_plan_construction]) throw new HttpError(400, 'Unknown plan');
    set('trial_plan_construction', trial_plan_construction);
  }
  if (trial_reminder_days !== undefined) set('trial_reminder_days', JSON.stringify(dayList(trial_reminder_days, 'Trial reminders')));
  if (renewal_reminder_days !== undefined) set('renewal_reminder_days', JSON.stringify(dayList(renewal_reminder_days, 'Renewal reminders')));
  if (one_trial_per_email !== undefined) set('one_trial_per_email', one_trial_per_email ? '1' : '0');
  reloadPlans();
  return { ...PLAN_SETTINGS };
}

/** The 7-tier ladder: is it on sale, and switch it on (old public plans leave the sale page) or off (the previous sale page comes back). */
export const ladderInfo = () => ladderState(db);
export function switchLadder(on, actor) { setLadder(db, !!on, actor); reloadPlans(); return ladderState(db); }
