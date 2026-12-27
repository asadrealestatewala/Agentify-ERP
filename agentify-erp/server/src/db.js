import './env.js';
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { SCHEMA, SALES_DDL } from './schema.js';
import { CONSTRUCTION_SCHEMA } from './constructionSchema.js';
import { DEVELOPER_SCHEMA } from './developerSchema.js';
import { ALLOTMENT_SCHEMA } from './allotmentSchema.js';
import { IDENTITY_SCHEMA } from './regions/identitySchema.js';
import { MORTGAGE_SCHEMA } from './regions/mortgageSchema.js';
import { DOCUMENTS_SCHEMA } from './regions/documentsSchema.js';
import { syncRegionLookups, syncRegionPaymentMethods } from './regions/lookups.js';
import { INTEGRATIONS_SCHEMA } from './integrations/schema.js';
import { FIELD_SCHEMA } from './fieldSchema.js';
import { CREATIVE_SCHEMA } from './creativeSchema.js';
import { ONBOARDING_SCHEMA } from './onboardingSchema.js';
import { GATEWAYS_SCHEMA } from './gateways/schema.js';
import { EMAIL_SCHEMA } from './emailSchema.js';
import { LEAD_SCHEMA } from './leadSchema.js';
import { WHATSAPP_SCHEMA } from './whatsappSchema.js';
import { RENTAL_SCHEMA } from './rentalSchema.js';
import { DELETE_REQUEST_SCHEMA } from './deleteRequestSchema.js';
import { DEAL_SCHEMA } from './dealSchema.js';
import { AGREEMENT_SCHEMA } from './agreementSchema.js';
import { BILL_SCHEMA } from './billSchema.js';
import { now } from './util.js';
import { als, currentContext, currentTenant } from './context.js';

const here = path.dirname(fileURLToPath(import.meta.url));
export const DATA_DIR = process.env.ERP_DATA_DIR || path.join(here, '..', 'data');
/** Upload root of the original single-company install; other tenants get their own folder (see uploadDir). */
export const UPLOAD_DIR = process.env.ERP_UPLOAD_DIR || path.join(here, '..', 'uploads');
export const DEFAULT_DB_FILE = process.env.ERP_DB || path.join(DATA_DIR, 'erp.db');
fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

/** One open connection per database file, shared by every request of that tenant. */
const handles = new Map();

/** Open (once) a tenant database file and bring its schema up to date. */
export function openDb(file, tenant = null) {
  const abs = path.resolve(file);
  let h = handles.get(abs);
  if (h) return h;
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  h = new DatabaseSync(abs);
  h.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
  handles.set(abs, h);
  try {
    als.run({ tenant, db: h }, () => { db.exec(SCHEMA); db.exec(CONSTRUCTION_SCHEMA); db.exec(IDENTITY_SCHEMA); db.exec(MORTGAGE_SCHEMA); db.exec(DOCUMENTS_SCHEMA); db.exec(INTEGRATIONS_SCHEMA); db.exec(ONBOARDING_SCHEMA); db.exec(FIELD_SCHEMA); db.exec(GATEWAYS_SCHEMA); db.exec(EMAIL_SCHEMA); db.exec(LEAD_SCHEMA); db.exec(WHATSAPP_SCHEMA); db.exec(CREATIVE_SCHEMA); migrate(); db.exec(DEVELOPER_SCHEMA); db.exec(ALLOTMENT_SCHEMA); db.exec(RENTAL_SCHEMA); db.exec(DELETE_REQUEST_SCHEMA); db.exec(DEAL_SCHEMA); db.exec(AGREEMENT_SCHEMA); migrateAgreements(); db.exec(BILL_SCHEMA); backfillIds(); try { syncRegionLookups(); syncRegionPaymentMethods(); } catch { /* lists are a convenience; never block opening the workspace */ } });
  } catch (e) { handles.delete(abs); h.close(); throw e; }
  return h;
}

/** Close one database file (before a workspace's data is deleted). */
export function closeDb(file) {
  const abs = path.resolve(file);
  const h = handles.get(abs);
  if (h) { try { h.close(); } catch { /* already closed */ } handles.delete(abs); }
}

export function closeDbs() {
  for (const h of handles.values()) { try { h.close(); } catch { /* already closed */ } }
  handles.clear();
}

/** The current tenant's connection; outside a tenant context, the original single-company database. */
const current = () => currentContext()?.db || openDb(DEFAULT_DB_FILE);
/** The raw connection behind `db`, for per-tenant caches (e.g. a WeakMap keyed by connection). */
export const currentDb = current;

/** `db` always means the current tenant's database, so existing code keeps calling db.prepare / db.exec unchanged. */
export const db = new Proxy({}, {
  get(_t, key) {
    const h = current();
    const v = h[key];
    return typeof v === 'function' ? v.bind(h) : v;
  },
});

/** The current tenant's upload folder (the original install keeps the legacy root). */
export const uploadDir = () => currentTenant()?.upload_dir || UPLOAD_DIR;

/** Agreement fields on leases and deals (v1.178); runs after the lease and deal tables exist. */
function migrateAgreements() {
  const cols = (t) => db.prepare(`PRAGMA table_info(${t})`).all();
  const addCol = (t, name, def) => { if (cols(t).length && !cols(t).some((c) => c.name === name)) db.exec(`ALTER TABLE ${t} ADD COLUMN ${name} ${def}`); };
  for (const [c, d] of [['notice_months', 'INTEGER'], ['police_status', 'TEXT'], ['police_station', 'TEXT'], ['police_ref', 'TEXT'], ['police_date', 'TEXT']]) addCol('leases', c, d);
  for (const [c, d] of [['balance_due_date', 'TEXT'], ['title_reference', 'TEXT'], ['buyer_default', "TEXT NOT NULL DEFAULT 'forfeit'"], ['seller_default_multiple', 'REAL NOT NULL DEFAULT 2'],
    ['costs_by', "TEXT NOT NULL DEFAULT 'buyer'"], ['assurances', 'TEXT'], ['default_by', 'TEXT'],
    ['tax_buyer', 'INTEGER NOT NULL DEFAULT 0'], ['tax_seller', 'INTEGER NOT NULL DEFAULT 0'], ['tax_lines', 'TEXT']]) addCol('deals', c, d);
}

/** Bring databases created by earlier versions up to date (idempotent). */
function migrate() {
  const cols = (t) => db.prepare(`PRAGMA table_info(${t})`).all();
  const addCol = (t, name, def) => { if (cols(t).length && !cols(t).some((c) => c.name === name)) db.exec(`ALTER TABLE ${t} ADD COLUMN ${name} ${def}`); };
  for (const [c, d] of [['due_day', 'INTEGER'], ['due_next_month', 'INTEGER NOT NULL DEFAULT 0'], ['raise_percent', 'REAL NOT NULL DEFAULT 0'], ['next_raise', 'TEXT'], ['agreement_expiry', 'TEXT'], ['mgmt_fee_pct', 'REAL NOT NULL DEFAULT 0'],
    ['commission_tenant', 'INTEGER NOT NULL DEFAULT 0'], ['commission_owner', 'INTEGER NOT NULL DEFAULT 0'], ['pay_route', "TEXT NOT NULL DEFAULT 'agency'"], ['default_account_id', 'INTEGER'],
    ['occupation', 'TEXT'], ['family_members', 'TEXT'], ['emergency_name', 'TEXT'], ['emergency_phone', 'TEXT'], ['unit_details', 'TEXT']]) addCol('leases', c, d); // rent register (v1.151)
  addCol('leases', 'billing', "TEXT NOT NULL DEFAULT 'standard'"); addCol('leases', 'auto_from', 'TEXT'); // custom rent plan (v1.166)
  addCol('rent_payments', 'direct_to_owner', 'INTEGER NOT NULL DEFAULT 0');
  addCol('properties', 'portion', 'TEXT'); // the rented part of a building, for properties to rent (v1.151)
  addCol('pay_checkouts', 'lease_id', 'INTEGER'); addCol('pay_checkouts', 'rent_charge_ids', 'TEXT'); // online rent payments (v1.143)
  // register of private files kept in object storage (path columns hold "s3:<file_key>"); legacy files on disk have no row
  db.exec(`CREATE TABLE IF NOT EXISTS stored_files(
    file_key TEXT PRIMARY KEY, tenant_id INTEGER NOT NULL, module TEXT NOT NULL, size_bytes INTEGER NOT NULL DEFAULT 0, mime_type TEXT,
    original_name TEXT, storage_provider TEXT NOT NULL DEFAULT 'contabo_s3' CHECK(storage_provider IN ('contabo_s3','local')), created_at TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS idx_stored_files_module ON stored_files(module)`);
  // content calendar with approval and Zernio posting (v1.70): additive columns; old posts get a stage from their old status
  for (const [c, d] of [['stage', 'TEXT'], ['submitted_by', 'INTEGER'], ['submitted_at', 'TEXT'], ['approved_by', 'INTEGER'], ['approved_at', 'TEXT'], ['reject_note', 'TEXT'], ['account_ids', "TEXT NOT NULL DEFAULT '[]'"],
    ['source_kind', 'TEXT'], ['source_id', 'INTEGER'], ['results', "TEXT NOT NULL DEFAULT '{}'"], ['fail_reason', 'TEXT'], ['attempts', 'INTEGER NOT NULL DEFAULT 0'], ['blocked_reason', 'TEXT'], ['zernio_post_id', 'TEXT'], ['last_attempt_at', 'TEXT']]) addCol('content_posts', c, d);
  for (const [c, d] of [['caption_versions', 'TEXT'], ['caption_lang', 'TEXT']]) addCol('content_posts', c, d); // other-language versions of a caption (additive)
  if (cols('content_posts').some((c) => c.name === 'stage')) db.exec("UPDATE content_posts SET stage = CASE status WHEN 'posted' THEN 'posted' WHEN 'ready' THEN 'approved' ELSE 'draft' END WHERE stage IS NULL");
  db.exec(`CREATE TABLE IF NOT EXISTS zernio_accounts(
    id INTEGER PRIMARY KEY, account_id TEXT UNIQUE NOT NULL, platform TEXT NOT NULL, name TEXT, username TEXT, status TEXT NOT NULL DEFAULT 'connected', connected_at TEXT, updated_at TEXT)`);
  addCol('creative_jobs', 'voice_path', "TEXT NOT NULL DEFAULT 'script'"); addCol('creative_jobs', 'clips', 'TEXT'); addCol('creative_jobs', 'scenes', 'TEXT'); addCol('creative_jobs', 'note', 'TEXT'); // reels with the voice inside (v1.69)
  for (const [c, d] of [['audience', 'TEXT'], ['website', 'TEXT'], ['city', 'TEXT'], ['platforms', "TEXT NOT NULL DEFAULT '[]'"], ['languages', "TEXT NOT NULL DEFAULT '[]'"], ['posts_per_week', 'INTEGER'], ['tone_tags', "TEXT NOT NULL DEFAULT '[]'"]]) addCol('creative_brand', c, d); // brand setup wizard fields (additive)
  for (const [c, d] of [['site_summary', 'TEXT'], ['site_analyzed_at', 'TEXT']]) addCol('creative_brand', c, d); // saved website analysis (additive)
  addCol('training_library', 'youtube_url', 'TEXT'); // set when the video lives on YouTube; workspaces then show a link, not a file
  const hasSales = cols('sales').length > 0;
  if (hasSales) {
    // property_id used to be NOT NULL; construction contracts may have no plot. Rebuild the table once.
    if (cols('sales').find((c) => c.name === 'property_id')?.notnull) {
      const old = cols('sales').map((c) => c.name);
      db.exec('PRAGMA foreign_keys=OFF');
      db.exec('BEGIN');
      try {
        db.exec(SALES_DDL('sales_new'));
        const shared = old.join(',');
        db.exec(`INSERT INTO sales_new(${shared}) SELECT ${shared} FROM sales`);
        db.exec('DROP TABLE sales');
        db.exec('ALTER TABLE sales_new RENAME TO sales');
        db.exec('COMMIT');
      } catch (e) { db.exec('ROLLBACK'); throw e; }
      db.exec('PRAGMA foreign_keys=ON');
    }
    addCol('sales', 'kind', "TEXT NOT NULL DEFAULT 'property'"); addCol('sales', 'title', 'TEXT');
    addCol('sales', 'bundle_id', 'INTEGER'); addCol('sales', 'linked_sale_id', 'INTEGER');
  }
  addCol('projects', 'kind', "TEXT NOT NULL DEFAULT 'development'");
  addCol('expense_vouchers', 'sale_id', 'INTEGER');
  addCol('commission_rules', 'sale_kind', 'TEXT');
  addCol('projects', 'budget', 'INTEGER');
  addCol('projects', 'site_visible', 'INTEGER NOT NULL DEFAULT 1');
  addCol('notifications', 'dedupe', 'TEXT');
  addCol('employees', 'photo', 'TEXT'); addCol('employees', 'terminated_date', 'TEXT'); addCol('employees', 'termination_reason', 'TEXT'); addCol('employees', 'father_name', 'TEXT');
  // office hours and shifts (v1.183): a named shift or the employee's own hours; attendance keeps the hours it was judged against
  addCol('employees', 'shift_id', 'INTEGER'); addCol('employees', 'custom_hours', 'TEXT');
  for (const [c, d] of [['worked_minutes', 'INTEGER'], ['overtime_minutes', 'INTEGER NOT NULL DEFAULT 0'], ['schedule', 'TEXT']]) addCol('attendance', c, d);
  addCol('leaves', 'decision_note', 'TEXT'); addCol('leaves', 'decided_at', 'TEXT');
  addCol('properties', 'file_no', 'TEXT'); addCol('properties', 'registration_no', 'TEXT');
  addCol('properties', 'file_status', 'TEXT'); addCol('properties', 'file_notes', 'TEXT');
  addCol('contacts', 'customer_code', 'TEXT');
  addCol('expense_vouchers', 'show_paid_from', 'INTEGER NOT NULL DEFAULT 0'); addCol('expense_vouchers', 'is_asset', 'INTEGER NOT NULL DEFAULT 0'); addCol('expense_vouchers', 'asset_info', 'TEXT');
  addCol('expense_vouchers', 'void_reason', 'TEXT'); addCol('expense_vouchers', 'voided_by', 'INTEGER'); addCol('expense_vouchers', 'voided_at', 'TEXT'); addCol('vendor_payments', 'voided', 'INTEGER NOT NULL DEFAULT 0');
  addCol('properties', 'review_note', 'TEXT'); addCol('properties', 'review_by', 'INTEGER'); addCol('properties', 'reviewed_at', 'TEXT');
  addCol('projects', 'site_state', "TEXT NOT NULL DEFAULT 'none'"); addCol('projects', 'site_requested_by', 'INTEGER'); addCol('projects', 'site_requested_at', 'TEXT'); addCol('projects', 'site_featured', 'INTEGER NOT NULL DEFAULT 0'); addCol('projects', 'site_note', 'TEXT');
  for (const [c, t] of [['installment_ids', 'TEXT'], ['proof_sent_at', 'TEXT'], ['verifying_at', 'TEXT'], ['verified_channel', 'TEXT'], ['verified_ref', 'TEXT'], ['verified_note', 'TEXT'], ['verified_by', 'INTEGER'], ['verified_at', 'TEXT'],
    ['received_amount', 'INTEGER'], ['feed_id', 'INTEGER'], ['auto_matched', 'INTEGER NOT NULL DEFAULT 0'], ['auto_synced', 'INTEGER NOT NULL DEFAULT 0']]) addCol('payment_claims', c, t);
  addCol('receipts', 'qr_payload', 'TEXT'); addCol('receipts', 'qr_at', 'TEXT');
  addCol('site_posts', 'seo_title', 'TEXT'); addCol('site_posts', 'seo_desc', 'TEXT'); addCol('site_posts', 'focus_keyword', 'TEXT');
  addCol('users', 'email_verified', 'INTEGER NOT NULL DEFAULT 1'); addCol('users', 'totp_secret', 'TEXT'); addCol('users', 'totp_enabled', 'INTEGER NOT NULL DEFAULT 0'); addCol('users', 'recovery_codes', 'TEXT'); addCol('users', 'totp_last_step', 'INTEGER NOT NULL DEFAULT 0'); addCol('users', 'tour_seen', "TEXT NOT NULL DEFAULT '{}'"); addCol('users', 'menu_prefs', 'TEXT'); addCol('roles', 'menu_default', 'TEXT'); addCol('users', 'must_change_password', 'INTEGER NOT NULL DEFAULT 0'); addCol('users', 'recovery_code_hash', 'TEXT');
  // developer partner portal (docs/DEVELOPER_PARTNER_PORTAL.md): own plots stay inventory_source='own' and are untouched
  addCol('properties', 'inventory_source', "TEXT NOT NULL DEFAULT 'own'"); addCol('properties', 'developer_id', 'INTEGER'); addCol('properties', 'agreement_id', 'INTEGER'); addCol('properties', 'rebate_type', 'TEXT'); addCol('properties', 'rebate_value', 'REAL');
  for (const [c, t] of [['developer_id', 'INTEGER'], ['agreement_id', 'INTEGER'], ['booking_id', 'TEXT'], ['file_state', 'TEXT'], ['holder', "TEXT NOT NULL DEFAULT 'customer'"],
    ['cancel_window_until', 'TEXT'], ['cancel_tiers', 'TEXT']]) addCol('sales', c, t);
  addCol('receipts', 'held_for_developer', 'INTEGER NOT NULL DEFAULT 0'); // customer paid the company for a developer file; the company passes it on (v1.119)
  addCol('properties', 'dimensions', 'TEXT'); // plot dimensions as written on letters, e.g. 25x45 (v1.125)
  addCol('properties', 'merged_into', 'INTEGER'); addCol('properties', 'combined_from', 'TEXT'); // combined developer plots (v1.113): sources point at the combined plot
  addCol('users', 'developer_id', 'INTEGER'); addCol('sales', 'rebate_terms', 'TEXT'); addCol('sales', 'off_books', 'INTEGER NOT NULL DEFAULT 0'); // 1 = developer file booked after v1.112: customer money is the developer's, no receivable/clearing in the company's books
  // brokerage deals (v1.171): the agency sells a third party's property; only the commission is income (services/deals.js)
  for (const [c, t] of [['deal_id', 'INTEGER'], ['brokerage', 'INTEGER NOT NULL DEFAULT 0'], ['property_value', 'INTEGER'], ['commission_buyer', 'INTEGER NOT NULL DEFAULT 0'], ['commission_seller', 'INTEGER NOT NULL DEFAULT 0'], ['charges_total', 'INTEGER NOT NULL DEFAULT 0']]) addCol('sales', c, t);
  addCol('users', 'vendor_id', 'INTEGER'); addCol('users', 'deleted_at', 'TEXT'); addCol('vendors', 'vendor_code', 'TEXT');
  addCol('assets', 'vendor_id', 'INTEGER'); addCol('assets', 'project_id', 'INTEGER'); addCol('assets', 'warranty_until', 'TEXT'); addCol('assets', 'source', 'TEXT');
  // property visits on appointments (all nullable, so older apps and rows keep working)
  for (const [c, t] of [['timezone', 'TEXT'], ['starts_utc', 'TEXT'], ['ends_utc', 'TEXT'], ['client_key', 'TEXT'], ['checked_in_at', 'TEXT'], ['checked_out_at', 'TEXT'],
    ['outcome', 'TEXT'], ['outcome_notes', 'TEXT'], ['followup_task_id', 'INTEGER'], ['status_note', 'TEXT'], ['status_by', 'INTEGER'], ['status_at', 'TEXT']]) addCol('appointments', c, t);
  if (cols('appointments').length) {
    db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_appointments_key ON appointments(created_by, client_key) WHERE client_key IS NOT NULL');
    db.exec('CREATE INDEX IF NOT EXISTS idx_appointments_property ON appointments(property_id); CREATE INDEX IF NOT EXISTS idx_appointments_contact ON appointments(contact_id)');
  }
  // one email, one account: a case-insensitive unique index on login emails. If the workspace already has duplicates the index is skipped (nothing is
  // changed or deleted) and they are listed in the log and by `npm run email:duplicates`; the server still refuses every new duplicate.
  try { db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_ci ON users(lower(trim(email))) WHERE email IS NOT NULL AND trim(email)<>''"); }
  catch (e) {
    const dup = db.prepare("SELECT lower(trim(email)) email, COUNT(*) n FROM users WHERE email IS NOT NULL AND trim(email)<>'' GROUP BY lower(trim(email)) HAVING COUNT(*)>1").all();
    console.warn(`[email] ${dup.length} login email(s) are used by more than one account, so the unique-email index was not added: ${dup.map((d) => `${d.email} x${d.n}`).join(', ') || e.message}`);
  }
  addCol('work_tasks', 'onboarding_item_id', 'INTEGER'); // the onboarding checklist item a task was created for
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_notif_dedupe ON notifications(user_id, dedupe) WHERE dedupe IS NOT NULL');
  db.exec('CREATE INDEX IF NOT EXISTS idx_sales_contact ON sales(contact_id); CREATE INDEX IF NOT EXISTS idx_sales_agent ON sales(agent_id); CREATE INDEX IF NOT EXISTS idx_sales_bundle ON sales(bundle_id);');
  // every receipt belongs to one or more sales through receipt_sales
  db.exec(`INSERT INTO receipt_sales(receipt_id,sale_id,amount,advance) SELECT r.id,r.sale_id,CASE WHEN r.payment_type='Refund' THEN -r.amount ELSE r.amount-r.advance_amount END,r.advance_amount FROM receipts r
    WHERE r.sale_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM receipt_sales x WHERE x.receipt_id=r.id)`);
  // construction income account for existing charts
  if (db.prepare("SELECT 1 FROM accounts WHERE code='4000'").get() && !db.prepare("SELECT 1 FROM accounts WHERE code='4150'").get()) {
    db.exec("INSERT INTO accounts(code,name,type,subtype,parent_id,is_system) VALUES('4150','Construction Contract Income','income',NULL,(SELECT id FROM accounts WHERE code='4000'),1)");
  }
}
/**
 * Every customer gets a customer ID (CUS-0001…) and every property a registration number (REG-0001…) so each can be
 * searched by it. Idempotent: only fills what is missing, then enforces uniqueness.
 */
export function backfillIds() {
  const next = (key) => { db.prepare('INSERT INTO counters(key,value) VALUES(?,1) ON CONFLICT(key) DO UPDATE SET value=value+1').run(key); return db.prepare('SELECT value FROM counters WHERE key=?').get(key).value; };
  const pad = (p, n, w) => `${p}-${String(n).padStart(w, '0')}`;
  for (const c of db.prepare("SELECT id FROM contacts WHERE is_customer=1 AND (customer_code IS NULL OR customer_code='') ORDER BY COALESCE(customer_since,''), id").all()) {
    db.prepare('UPDATE contacts SET customer_code=? WHERE id=?').run(pad('CUS', next('CUS'), 4), c.id);
  }
  for (const p of db.prepare("SELECT id FROM properties WHERE registration_no IS NULL OR registration_no='' ORDER BY id").all()) {
    db.prepare('UPDATE properties SET registration_no=? WHERE id=?').run(pad('REG', next('REG'), 4), p.id);
  }
  for (const v of db.prepare("SELECT id FROM vendors WHERE vendor_code IS NULL OR vendor_code='' ORDER BY COALESCE(created_at,''), id").all()) {
    db.prepare('UPDATE vendors SET vendor_code=? WHERE id=?').run(pad('VND', next('VND'), 4), v.id);
  }
  try { db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_vendor_code ON vendors(vendor_code) WHERE vendor_code IS NOT NULL'); } catch { /* manual duplicates */ }
  try { db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_contact_code ON contacts(customer_code) WHERE customer_code IS NOT NULL"); } catch { /* duplicates from manual edits: leave to validation */ }
  try { db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_prop_reg ON properties(registration_no) WHERE registration_no IS NOT NULL AND registration_no<>''"); } catch { /* same */ }
}

const clean = (a) => a.map((v) => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0)
  : v !== null && typeof v === 'object' ? JSON.stringify(v) : v));

export const all = (sql, ...p) => db.prepare(sql).all(...clean(p));
export const get = (sql, ...p) => db.prepare(sql).get(...clean(p));
export const run = (sql, ...p) => db.prepare(sql).run(...clean(p));
export const val = (sql, ...p) => { const r = get(sql, ...p); return r ? Object.values(r)[0] : null; };

/** Transaction nesting depth per connection (each tenant database has its own). */
const depths = new WeakMap();
export function tx(fn) {
  const h = current();
  const depth = (depths.get(h) || 0) + 1;
  depths.set(h, depth);
  const name = `sp${depth - 1}`;
  h.exec(depth === 1 ? 'BEGIN IMMEDIATE' : `SAVEPOINT ${name}`);
  try {
    const r = fn();
    h.exec(depth === 1 ? 'COMMIT' : `RELEASE ${name}`);
    return r;
  } catch (e) {
    h.exec(depth === 1 ? 'ROLLBACK' : `ROLLBACK TO ${name}`);
    throw e;
  } finally { depths.set(h, depth - 1); }
}

/** Insert only whitelisted columns. */
export function insert(table, data, cols) {
  const keys = cols.filter((c) => data[c] !== undefined);
  const r = run(`INSERT INTO ${table}(${keys.join(',')}) VALUES(${keys.map(() => '?').join(',')})`, ...keys.map((k) => data[k]));
  return Number(r.lastInsertRowid);
}
export function update(table, id, data, cols) {
  const keys = cols.filter((c) => data[c] !== undefined);
  if (!keys.length) return;
  run(`UPDATE ${table} SET ${keys.map((k) => `${k}=?`).join(',')} WHERE id=?`, ...keys.map((k) => data[k]), id);
}

export function nextNo(key, prefix, width = 5) {
  run('INSERT INTO counters(key,value) VALUES(?,1) ON CONFLICT(key) DO UPDATE SET value=value+1', key);
  return `${prefix}-${String(val('SELECT value FROM counters WHERE key=?', key)).padStart(width, '0')}`;
}

export function getSetting(key, def = null) {
  const r = get('SELECT value FROM settings WHERE key=?', key);
  return r ? r.value : def;
}
export function setSetting(key, value) {
  run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', key, String(value));
}
export const touch = () => now();
