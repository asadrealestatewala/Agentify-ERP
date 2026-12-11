// Platform announcements and release notes. Written by platform staff (content.manage), shown inside workspaces to the
// audience they target (product, plan, specific workspaces, workspace role) and optionally on the public website.
// Publishing a note is not a software deployment: the real running version comes from services/version.js.
import { platformDb } from '../platform.js';
import { PLANS, PRODUCTS, tenantProducts } from './plans.js';
import { bad, HttpError } from '../util.js';

const pdb = () => platformDb();
export const ANNOUNCEMENT_SCHEMA = `
CREATE TABLE IF NOT EXISTS announcements(
  id INTEGER PRIMARY KEY, title TEXT NOT NULL, body TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'info' CHECK(kind IN ('info','release','feature','maintenance','billing')),
  audience TEXT NOT NULL DEFAULT '{}', status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published','retired')), publish_at TEXT, retire_at TEXT,
  show_on_website INTEGER NOT NULL DEFAULT 0, version_tag TEXT, created_by TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT, published_at TEXT, retired_at TEXT);
CREATE INDEX IF NOT EXISTS idx_announcements ON announcements(status, publish_at);
CREATE TABLE IF NOT EXISTS announcement_reads(announcement_id INTEGER NOT NULL REFERENCES announcements(id) ON DELETE CASCADE, tenant_id INTEGER NOT NULL, user_id INTEGER NOT NULL,
  seen_at TEXT NOT NULL DEFAULT (datetime('now')), read_at TEXT, PRIMARY KEY(announcement_id, tenant_id, user_id));
`;
// Later columns: popup (show once as a window, not only as a banner), notify (also put it in everyone's bell and push it to
// phones once), a button (cta_label + cta_url), a picture (image_url) and seed_key (announcements prepared by the code, see playLaunch.js).
const EXTRA_COLS = { popup: 'INTEGER NOT NULL DEFAULT 0', notify: 'INTEGER NOT NULL DEFAULT 0', cta_label: 'TEXT', cta_url: 'TEXT', image_url: 'TEXT', seed_key: 'TEXT' };
let ready = false;
const ensure = () => {
  if (ready) return;
  pdb().exec(ANNOUNCEMENT_SCHEMA);
  const have = new Set(pdb().prepare('PRAGMA table_info(announcements)').all().map((c) => c.name));
  for (const [c, t] of Object.entries(EXTRA_COLS)) if (!have.has(c)) pdb().exec(`ALTER TABLE announcements ADD COLUMN ${c} ${t}`);
  pdb().exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_announcements_seed ON announcements(seed_key) WHERE seed_key IS NOT NULL');
  ready = true;
};
export const resetAnnouncementsCache = () => { ready = false; };
const KINDS = ['info', 'release', 'feature', 'maintenance', 'billing'];
const nowIso = () => new Date().toISOString();
const parse = (s) => { try { return JSON.parse(s || '{}'); } catch { return {}; } };

/** draft | scheduled | live | retired, from the stored status and the dates. */
export function stateOf(a, at = nowIso()) {
  if (a.status === 'draft') return 'draft';
  if (a.status === 'retired' || (a.retire_at && a.retire_at <= at)) return 'retired';
  if (a.publish_at && a.publish_at > at) return 'scheduled';
  return 'live';
}
const view = (a) => ({ ...a, audience: parse(a.audience), show_on_website: !!a.show_on_website, popup: !!a.popup, notify: !!a.notify, state: stateOf(a) });
/** A button link: https anywhere, or a path inside the workspace (starting with one slash). */
const cleanLink = (v) => {
  const u = String(v || '').trim();
  if (!u) return null;
  if (/^\/(?!\/)[^\s]*$/.test(u) && u.length <= 300) return u;
  try { const x = new URL(u); if (x.protocol === 'https:' && u.length <= 500) return u; } catch { /* invalid */ }
  throw bad('The button link must start with https:// or be a page path such as /whats-new');
};

function cleanAudience(a = {}) {
  const list = (v, ok, label) => { if (v == null || (Array.isArray(v) && !v.length)) return []; if (!Array.isArray(v) || v.some((x) => !ok(x))) throw bad(`Unknown ${label}`); return [...new Set(v)]; };
  return {
    products: list(a.products, (x) => !!PRODUCTS[x], 'product'), plans: list(a.plans, (x) => !!PLANS[x] || x === 'trial', 'plan'),
    tenants: list(a.tenants, (x) => Number.isInteger(Number(x)) && Number(x) > 0, 'workspace').map(Number), roles: list(a.roles, (x) => typeof x === 'string' && x.length <= 60, 'role'),
  };
}
const isoOrNull = (v, label) => {
  if (v === undefined || v === null || v === '') return null;
  const t = Date.parse(v);
  if (!Number.isFinite(t)) throw bad(`${label} is not a valid date and time`);
  return new Date(t).toISOString();
};

export function listAnnouncements() {
  ensure();
  return pdb().prepare(`SELECT a.*, (SELECT COUNT(*) FROM announcement_reads r WHERE r.announcement_id=a.id) seen, (SELECT COUNT(*) FROM announcement_reads r WHERE r.announcement_id=a.id AND r.read_at IS NOT NULL) read_count
    FROM announcements a ORDER BY COALESCE(a.publish_at, a.created_at) DESC, a.id DESC`).all().map(view);
}

export function saveAnnouncement(id, b, by) {
  ensure();
  const cur = id ? pdb().prepare('SELECT * FROM announcements WHERE id=?').get(Number(id)) : null;
  if (id && !cur) throw new HttpError(404, 'Announcement not found');
  const title = String(b.title ?? cur?.title ?? '').trim();
  const body = String(b.body ?? cur?.body ?? '').trim();
  if (!title || title.length > 140) throw bad('Title is required (up to 140 characters)');
  if (!body || body.length > 5000) throw bad('Text is required (up to 5000 characters)');
  const kind = b.kind ?? cur?.kind ?? 'info';
  if (!KINDS.includes(kind)) throw bad(`Kind must be one of: ${KINDS.join(', ')}`);
  const row = {
    title, body, kind, audience: JSON.stringify(b.audience !== undefined ? cleanAudience(b.audience) : parse(cur?.audience)),
    publish_at: b.publish_at !== undefined ? isoOrNull(b.publish_at, 'Publish time') : cur?.publish_at ?? null,
    retire_at: b.retire_at !== undefined ? isoOrNull(b.retire_at, 'End time') : cur?.retire_at ?? null,
    show_on_website: b.show_on_website !== undefined ? (b.show_on_website ? 1 : 0) : cur?.show_on_website ?? 0,
    version_tag: b.version_tag !== undefined ? (String(b.version_tag || '').trim().slice(0, 40) || null) : cur?.version_tag ?? null,
    popup: b.popup !== undefined ? (b.popup ? 1 : 0) : cur?.popup ?? 0,
    notify: b.notify !== undefined ? (b.notify ? 1 : 0) : cur?.notify ?? 0,
    cta_label: b.cta_label !== undefined ? (String(b.cta_label || '').trim().slice(0, 40) || null) : cur?.cta_label ?? null,
    cta_url: b.cta_url !== undefined ? cleanLink(b.cta_url) : cur?.cta_url ?? null,
    image_url: b.image_url !== undefined ? cleanLink(b.image_url) : cur?.image_url ?? null,
  };
  if (row.cta_label && !row.cta_url) throw bad('Add the link for the button, or clear the button text');
  if (row.cta_url && !row.cta_label) row.cta_label = 'Open';
  if (row.publish_at && row.retire_at && row.retire_at <= row.publish_at) throw bad('The end time must be after the publish time');
  if (cur) pdb().prepare(`UPDATE announcements SET ${Object.keys(row).map((k) => `${k}=?`).join(',')}, updated_at=datetime('now') WHERE id=?`).run(...Object.values(row), cur.id);
  else id = Number(pdb().prepare(`INSERT INTO announcements(${Object.keys(row).join(',')},created_by) VALUES(${Object.keys(row).map(() => '?').join(',')},?)`).run(...Object.values(row), by).lastInsertRowid);
  return view(pdb().prepare('SELECT * FROM announcements WHERE id=?').get(Number(id)));
}

/** Publish now (or at publish_at if that is later) / retire now. */
export function setAnnouncementStatus(id, action) {
  ensure();
  const a = pdb().prepare('SELECT * FROM announcements WHERE id=?').get(Number(id));
  if (!a) throw new HttpError(404, 'Announcement not found');
  if (action === 'publish') pdb().prepare("UPDATE announcements SET status='published', published_at=COALESCE(published_at, ?), publish_at=COALESCE(publish_at, ?), retired_at=NULL, updated_at=datetime('now') WHERE id=?").run(nowIso(), nowIso(), a.id);
  else if (action === 'retire') pdb().prepare("UPDATE announcements SET status='retired', retired_at=?, updated_at=datetime('now') WHERE id=?").run(nowIso(), a.id);
  else if (action === 'draft') pdb().prepare("UPDATE announcements SET status='draft', updated_at=datetime('now') WHERE id=?").run(a.id);
  else throw bad('Action must be publish, retire or draft');
  return view(pdb().prepare('SELECT * FROM announcements WHERE id=?').get(a.id));
}

// ---------------------------------------------------------------- per-workspace fill-ins
// An announcement can say {first_name}, {name} or {workspace}; each workspace and person sees their own. Other services add their own
// fill-ins with registerFillIn (for example {onsite_offer} from the bookings, see freeTrainingAnnouncement.js). Unknown {words} are left
// as they are, and a fill-in that fails is left out, so a typo never breaks an announcement.
const FILL_INS = {
  first_name: (t, u) => String(u?.name || '').trim().split(/\s+/)[0] || 'there',
  name: (t, u) => String(u?.name || '').trim() || 'there',
  workspace: (t) => t?.name || 'your workspace',
};
export function registerFillIn(key, fn) { if (/^[a-z_]{2,40}$/.test(key)) FILL_INS[key] = fn; }
export const fillInKeys = () => Object.keys(FILL_INS);
export function fillIn(text, tenant, user) {
  const cache = {};
  return String(text ?? '').replace(/\{([a-z_]{2,40})\}/g, (m, k) => {
    if (!FILL_INS[k]) return m;
    if (!(k in cache)) { try { cache[k] = String(FILL_INS[k](tenant, user) ?? ''); } catch { cache[k] = ''; } }
    return cache[k];
  }).replace(/\n{3,}/g, '\n\n').trim();
}

/** Does this announcement target this workspace user? Empty lists mean "everyone". */
export function matches(a, tenant, roleName) {
  const au = typeof a.audience === 'string' ? parse(a.audience) : a.audience || {};
  if (au.tenants?.length && !au.tenants.includes(tenant.id)) return false;
  if (au.products?.length && !tenantProducts(tenant).some((p) => au.products.includes(p))) return false;
  if (au.plans?.length) {
    const key = ['trialing', 'pending'].includes(tenant.subscription_status) || tenant.is_legacy ? 'trial' : tenant.plan;
    if (!au.plans.includes(key)) return false;
  }
  if (au.roles?.length && !au.roles.includes(roleName)) return false;
  return true;
}

/** What one signed-in workspace user should see now, with read state. Marks them as seen (delivery). */
export function forUser(tenant, user) {
  ensure();
  const at = nowIso();
  const live = pdb().prepare("SELECT * FROM announcements WHERE status='published'").all().filter((a) => stateOf(a, at) === 'live' && matches(a, tenant, user.role_name || user.role));
  const ins = pdb().prepare('INSERT OR IGNORE INTO announcement_reads(announcement_id,tenant_id,user_id) VALUES(?,?,?)');
  const readQ = pdb().prepare('SELECT read_at FROM announcement_reads WHERE announcement_id=? AND tenant_id=? AND user_id=?');
  return live.map((a) => { ins.run(a.id, tenant.id, user.id); return { id: a.id, title: fillIn(a.title, tenant, user), body: fillIn(a.body, tenant, user), kind: a.kind, version_tag: a.version_tag, published_at: a.publish_at || a.published_at,
    popup: !!a.popup, cta_label: a.cta_label || null, cta_url: a.cta_url || null, image_url: a.image_url || null, read: !!readQ.get(a.id, tenant.id, user.id)?.read_at }; })
    .sort((x, y) => String(y.published_at).localeCompare(String(x.published_at)));
}
export function markRead(tenant, user, id) {
  ensure();
  const a = pdb().prepare("SELECT * FROM announcements WHERE id=? AND status='published'").get(Number(id));
  if (!a || stateOf(a) !== 'live' || !matches(a, tenant, user.role_name || user.role)) throw new HttpError(404, 'Announcement not found');
  pdb().prepare("INSERT INTO announcement_reads(announcement_id,tenant_id,user_id,read_at) VALUES(?,?,?,datetime('now')) ON CONFLICT(announcement_id,tenant_id,user_id) DO UPDATE SET read_at=COALESCE(read_at, excluded.read_at)").run(a.id, tenant.id, user.id);
  return { ok: true };
}
/** Public website: live notes marked for the website (no audience restriction allowed there). */
export function publicAnnouncements() {
  ensure();
  return pdb().prepare("SELECT id, title, body, kind, version_tag, publish_at, published_at, audience FROM announcements WHERE status='published' AND show_on_website=1").all()
    .filter((a) => stateOf({ ...a, status: 'published' }) === 'live').filter((a) => { const au = parse(a.audience); return !au.tenants?.length && !au.roles?.length; })
    .map(({ audience, ...a }) => a).sort((x, y) => String(y.publish_at).localeCompare(String(x.publish_at))).slice(0, 20);
}

/** Live announcements marked "notify" that target this workspace: [{ announcement, users }] for the bell + phone push. */
export function notifyTargets(tenant, staff) {
  ensure();
  const at = nowIso();
  return pdb().prepare("SELECT * FROM announcements WHERE status='published' AND notify=1").all().filter((a) => stateOf(a, at) === 'live')
    .map((a) => ({ a, users: staff.filter((u) => matches(a, tenant, u.role_name)) })).filter((x) => x.users.length);
}
/** Text for the bell: the first line or two of the announcement. */
export const bellText = (body) => { const s = String(body || '').replace(/\s+/g, ' ').trim(); return s.length > 160 ? `${s.slice(0, 157)}...` : s; };
