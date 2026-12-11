// Full workspace backup and restore (v1.188).
//
// A backup is ONE zip file with everything a workspace owns:
//   manifest.json            what is inside: format/app version, workspace profile, record counts, a SHA-256 for every file
//   manifest.sig             HMAC seal over manifest.json made with the platform key (shows the file was made here and not edited)
//   database/workspace.db    a consistent copy of the workspace's own SQLite database (every record, all modules)
//   files/local/...          everything in the workspace's upload folder (website images, older documents, recordings)
//   files/s3/<module>/...    every private file the workspace keeps in object storage (documents, slips, screenshots, ...)
//   readable/<table>.csv     the same records as spreadsheets that open without Agentify (sign-in secrets left out)
//   README.txt               plain-words explanation
//
// Nothing from the platform database (billing, console users, other workspaces) is ever read into a backup: the only
// sources are this workspace's own database file, its own upload folder and its own tenants/{id}/ folder in the bucket.
//
// Restore replaces the target workspace's data with the file's. It first takes an automatic "before restore" backup,
// checks every checksum, refuses files made by a newer app version, opens the database through the normal schema and
// migrations (so older backups are upgraded), moves bucket files under the target workspace's own folder, and signs
// everybody out. Jobs run in the background; the rows live in the platform database (workspace_backups).
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { PassThrough, Readable, Transform } from 'node:stream';
import bcrypt from 'bcryptjs';
import { DatabaseSync } from 'node:sqlite';
import yazl from 'yazl';
import yauzl from 'yauzl';
import { openDb, closeDb, get, run } from '../db.js';
import { platformDb, getTenant, withTenant, logTenantEvent } from '../platform.js';
import { snapshotCurrent, backupDir } from './backup.js';
import { provider } from './storage.js';
import { secretsKey, decrypt } from './platformConfig.js';
import { verifyCode, useRecoveryCode } from './totp.js';
import { forgetStorage } from './plans.js';
import { sendMail, layout } from './mailer.js';
import { CHANGELOG } from '../../../shared/changelog.js';
import { HttpError, bad } from '../util.js';

export const FORMAT = 'agentify-workspace-backup';
export const FORMAT_VERSION = 1;
export const KEEP_DAYS = () => Math.max(1, Number(process.env.WORKSPACE_BACKUP_KEEP_DAYS) || 7);
const SAFETY_KEEP_DAYS = 30;
export const MAX_UPLOAD_BYTES = () => (Number(process.env.WORKSPACE_BACKUP_MAX_MB) || 5120) * 1024 * 1024;
const DAILY_LIMIT = () => Number(process.env.WORKSPACE_BACKUP_DAILY_LIMIT) || 5;
export const appVersion = () => CHANGELOG[0]?.version || 'v0.0';

/** "v1.12" -> [1, 12]; compares two app versions. */
const ver = (v) => String(v || '').replace(/^v/, '').split('.').map((n) => Number(n) || 0);
export function compareVersions(a, b) { const x = ver(a), y = ver(b); for (let i = 0; i < Math.max(x.length, y.length); i += 1) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d > 0 ? 1 : -1; } return 0; }

// ------------------------------------------------------------------ job rows (platform database)
const pdb = () => platformDb();
let ready = false;
function ensure() {
  if (ready) return;
  pdb().exec(`CREATE TABLE IF NOT EXISTS workspace_backups(
    id INTEGER PRIMARY KEY, tenant_id INTEGER NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('backup','safety','restore')),
    status TEXT NOT NULL, file TEXT, bytes INTEGER, sha256 TEXT, summary TEXT, error TEXT,
    requested_by TEXT, via TEXT NOT NULL DEFAULT 'workspace', progress TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')), finished_at TEXT, expires_at TEXT);
    CREATE INDEX IF NOT EXISTS idx_workspace_backups_tenant ON workspace_backups(tenant_id, id)`);
  ready = true;
}
export const resetForTests = () => { ready = false; };
const row = (id) => { ensure(); return pdb().prepare('SELECT * FROM workspace_backups WHERE id=?').get(id); };
const update = (id, fields) => {
  const keys = Object.keys(fields);
  pdb().prepare(`UPDATE workspace_backups SET ${keys.map((k) => `${k}=?`).join(',')} WHERE id=?`).run(...keys.map((k) => fields[k] ?? null), id);
};
const isoIn = (days) => new Date(Date.now() + days * 864e5).toISOString();
const sqlNow = () => new Date().toISOString();

/** What a list or status screen may see (never the server path). */
export function publicRow(r) {
  if (!r) return null;
  let summary = null; try { summary = r.summary ? JSON.parse(r.summary) : null; } catch { /* old row */ }
  const expired = r.expires_at && r.expires_at < sqlNow();
  return {
    id: r.id, kind: r.kind, status: expired && ['ready'].includes(r.status) ? 'expired' : r.status, bytes: r.bytes, sha256: r.sha256,
    summary, error: r.error, requested_by: r.requested_by, via: r.via, progress: r.progress, created_at: r.created_at, finished_at: r.finished_at, expires_at: r.expires_at,
    downloadable: ['backup', 'safety'].includes(r.kind) && r.status === 'ready' && !expired && !!r.file && fs.existsSync(r.file),
  };
}
export function listJobs(tenantId) {
  ensure();
  return pdb().prepare('SELECT * FROM workspace_backups WHERE tenant_id=? ORDER BY id DESC LIMIT 30').all(tenantId).map(publicRow);
}
/** The job row for a workspace, or 404 (another workspace's id is never found). */
export function jobOf(tenantId, id) {
  const r = row(Number(id));
  if (!r || r.tenant_id !== Number(tenantId)) throw new HttpError(404, 'Backup not found');
  return r;
}
const busy = (tenantId) => { ensure(); return pdb().prepare("SELECT * FROM workspace_backups WHERE tenant_id=? AND status IN ('queued','running','checking','restoring') ORDER BY id DESC LIMIT 1").get(tenantId); };

const exportsDir = (tenantId) => { const d = path.join(backupDir(), 'workspace-exports', String(tenantId)); fs.mkdirSync(d, { recursive: true }); return d; };
export const incomingDir = () => { const d = path.join(backupDir(), 'workspace-exports', 'incoming'); fs.mkdirSync(d, { recursive: true }); return d; };
const stamp = () => new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);

// ------------------------------------------------------------------ the seal
const sealKey = () => crypto.createHmac('sha256', secretsKey()).update('workspace-backup-seal-v1').digest();
export const sealOf = (manifestText) => crypto.createHmac('sha256', sealKey()).update(manifestText).digest('hex');
const sealOk = (manifestText, sig) => { const a = Buffer.from(sealOf(manifestText)), b = Buffer.from(String(sig || '').trim()); return a.length === b.length && crypto.timingSafeEqual(a, b); };

// ------------------------------------------------------------------ readable copies
/** Columns that hold sign-in secrets or encrypted keys: kept in the database copy (needed to restore), left out of the spreadsheets. */
const SECRET_COL = /(password|secret|token|recovery|api_key|private_key|^key$|_key_enc|webhook_secret|totp)/i;
const csvCell = (v) => {
  if (v == null) return '';
  let s = Buffer.isBuffer(v) || v instanceof Uint8Array ? `[${v.length} bytes]` : String(v);
  if (/^v1:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+:/.test(s)) s = '[encrypted]';
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // never let a spreadsheet run a formula from a record
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
function* csvLines(conn, table) {
  const cols = conn.prepare(`PRAGMA table_info("${table}")`).all().map((c) => c.name).filter((c) => !SECRET_COL.test(c));
  if (!cols.length) return;
  yield `﻿${cols.map(csvCell).join(',')}\r\n`;
  let buf = '';
  for (const r of conn.prepare(`SELECT ${cols.map((c) => `"${c}"`).join(',')} FROM "${table}"`).iterate()) {
    buf += `${cols.map((c) => csvCell(r[c])).join(',')}\r\n`;
    if (buf.length > 256 * 1024) { yield buf; buf = ''; }
  }
  if (buf) yield buf;
}
const userTables = (conn) => conn.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map((t) => t.name);

// ------------------------------------------------------------------ building the zip
function walk(root, rel = '') {
  const out = [];
  const dir = path.join(root, rel);
  if (!fs.existsSync(dir)) return out;
  for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
    const r = rel ? `${rel}/${d.name}` : d.name;
    if (d.isDirectory()) out.push(...walk(root, r));
    else if (d.isFile()) out.push(r);
  }
  return out;
}
const hashing = (onDone) => {
  const h = crypto.createHash('sha256'); let size = 0;
  return new Transform({ transform(c, _e, cb) { h.update(c); size += c.length; cb(null, c); }, flush(cb) { onDone({ sha256: h.digest('hex'), size }); cb(); } });
};
/** Bucket bodies are Node streams on the server; a web stream or bytes (tests, other SDKs) are turned into one. */
const toNodeStream = (b) => (b?.pipe ? b : b?.getReader ? Readable.fromWeb(b) : Readable.from([Buffer.from(b ?? '')]));
const S3_KEY = /^tenants\/(\d+)\/([a-z]+\/\d{4}\/[0-9a-f-]{36}-[A-Za-z0-9._-]+)$/;

/**
 * Write a full backup of `tenant` to `outFile`. Returns { bytes, sha256, summary }. `onProgress(text)` is told what is
 * being packed. Runs with the tenant's own database; reads nothing else.
 */
export async function buildBackupFile(tenant, outFile, { by = null, onProgress = () => {} } = {}) {
  const t = getTenant(tenant.id) || tenant;
  onProgress('Copying records');
  const snap = withTenant(t, () => snapshotCurrent());
  const conn = new DatabaseSync(snap, { readOnly: true });
  const zip = new yazl.ZipFile();
  const out = fs.createWriteStream(outFile, { mode: 0o600 });
  const whole = crypto.createHash('sha256'); let bytes = 0;
  const done = pipeline(zip.outputStream, new Transform({ transform(c, _e, cb) { whole.update(c); bytes += c.length; cb(null, c); } }), out);
  const files = {};
  const add = async (name, stream, { compress = true } = {}) => {
    let info = null;
    const pass = stream.pipe(hashing((x) => { info = x; }));
    stream.on('error', (e) => pass.destroy(e));
    zip.addReadStream(pass, name, { compress, mtime: new Date() });
    await new Promise((res, rej) => { pass.on('end', res); pass.on('close', res); pass.on('error', rej); });
    if (!info) throw new Error(`Could not read ${name}`);
    files[name] = info;
  };
  const NO_ZIP = /\.(jpe?g|png|gif|webp|mp4|mov|mp3|m4a|ogg|webm|zip|gz|pdf|heic|avif)$/i;
  try {
    const tables = {};
    for (const name of userTables(conn)) tables[name] = conn.prepare(`SELECT COUNT(*) n FROM "${name}"`).get().n;
    conn.close();
    await add('database/workspace.db', fs.createReadStream(snap));

    onProgress('Adding uploaded files');
    const missing = [];
    for (const rel of walk(t.upload_dir)) await add(`files/local/${rel}`, fs.createReadStream(path.join(t.upload_dir, rel)), { compress: !NO_ZIP.test(rel) });

    // private files in object storage: the workspace's register plus whatever is under its own folder in the bucket
    const p = provider();
    const keys = new Set();
    const c2 = new DatabaseSync(snap, { readOnly: true });
    try { for (const r of c2.prepare('SELECT file_key FROM stored_files').all()) keys.add(r.file_key); } catch { /* no register */ }
    if (p) { try { for (const o of await p.list(`tenants/${t.id}/`)) keys.add(o.key); } catch (e) { missing.push(`bucket listing failed: ${e.message}`); } }
    for (const key of [...keys].sort()) {
      const m = S3_KEY.exec(key);
      if (!m || Number(m[1]) !== t.id) continue; // never another workspace's file
      if (!p) { missing.push(key); continue; }
      try { const body = await p.get(key); await add(`files/s3/${m[2]}`, toNodeStream(body), { compress: !NO_ZIP.test(key) }); }
      catch { missing.push(key); }
    }

    onProgress('Making spreadsheets');
    const readable = [];
    for (const name of userTables(c2)) {
      if (!tables[name]) continue;
      const pt = new PassThrough();
      const gen = csvLines(c2, name);
      const pump = (async () => { for (const chunk of gen) { if (!pt.write(chunk)) await new Promise((r) => pt.once('drain', r)); } pt.end(); })();
      await add(`readable/${name}.csv`, pt);
      await pump;
      readable.push(name);
    }
    c2.close();

    const localFiles = Object.keys(files).filter((n) => n.startsWith('files/local/'));
    const s3Files = Object.keys(files).filter((n) => n.startsWith('files/s3/'));
    const fileBytes = [...localFiles, ...s3Files].reduce((n, k) => n + files[k].size, 0);
    const manifest = {
      format: FORMAT, format_version: FORMAT_VERSION, app_version: appVersion(), created_at: new Date().toISOString(), made_by: by,
      workspace: { id: t.id, slug: t.slug, name: t.name, product: t.product || null, region: t.region || null, sub_region: t.sub_region || null, currency: t.currency || null,
        money_scale: t.money_scale ?? null, timezone: t.timezone || null, locale: t.locale || null, language: t.language || null, units_system: t.units_system || null },
      database: { file: 'database/workspace.db', tables, records: Object.values(tables).reduce((a, b) => a + b, 0) },
      counts: { tables: Object.keys(tables).length, records: Object.values(tables).reduce((a, b) => a + b, 0), files: localFiles.length + s3Files.length, file_bytes: fileBytes, local_files: localFiles.length, stored_files: s3Files.length },
      missing_files: missing,
      readable,
      files,
    };
    const text = JSON.stringify(manifest, null, 1);
    zip.addBuffer(Buffer.from(text), 'manifest.json', { mtime: new Date() });
    zip.addBuffer(Buffer.from(`${sealOf(text)}\n`), 'manifest.sig', { mtime: new Date() });
    zip.addBuffer(Buffer.from(readme(manifest)), 'README.txt', { mtime: new Date() });
    zip.end();
    await done;
    const summary = { app_version: manifest.app_version, workspace: t.slug, ...manifest.counts, missing_files: missing.length };
    return { bytes, sha256: whole.digest('hex'), summary, manifest };
  } catch (e) {
    try { zip.end(); } catch { /* already ended */ }
    out.destroy(); fs.rmSync(outFile, { force: true });
    throw e;
  } finally {
    try { conn.close(); } catch { /* closed */ }
    fs.rmSync(path.dirname(snap), { recursive: true, force: true });
  }
}

function readme(m) {
  return [
    `Agentify ERP workspace backup`,
    ``,
    `Workspace: ${m.workspace.name} (${m.workspace.slug})`,
    `Made: ${m.created_at} with Agentify ERP ${m.app_version}`,
    `Records: ${m.counts.records} in ${m.counts.tables} lists. Files: ${m.counts.files}.`,
    ``,
    `What is inside`,
    `- database/workspace.db: every record of the workspace. Agentify ERP uses it to restore.`,
    `- files/: every uploaded file, photo, screenshot and document.`,
    `- readable/: each list as a CSV spreadsheet you can open in Excel or Google Sheets. Passwords and keys are left out.`,
    `- manifest.json and manifest.sig: the contents list with a checksum for every file, and a seal that shows the file was not changed.`,
    ``,
    `To restore: sign in as a Super Admin, open Settings > Backup & Restore, and upload this zip file as it is.`,
    `Do not unzip and re-zip it: the checksums and the seal would no longer match.`,
    ``,
    `Keep this file private. It contains your customers' details and your accounts.`,
    ``,
  ].join('\r\n');
}

// ------------------------------------------------------------------ starting a backup
async function runBackupJob(id) {
  const r = row(id); const t = getTenant(r.tenant_id);
  const file = path.join(exportsDir(t.id), `${t.slug}-${stamp()}-${id}.zip`);
  update(id, { status: 'running', progress: 'Starting' });
  try {
    const out = await buildBackupFile(t, file, { by: r.requested_by, onProgress: (p) => update(id, { progress: p }) });
    update(id, { status: 'ready', file, bytes: out.bytes, sha256: out.sha256, summary: JSON.stringify(out.summary), progress: null, finished_at: sqlNow(), expires_at: isoIn(r.kind === 'safety' ? SAFETY_KEEP_DAYS : KEEP_DAYS()) });
    return row(id);
  } catch (e) {
    update(id, { status: 'failed', error: String(e.message || e).slice(0, 300), progress: null, finished_at: sqlNow() });
    throw e;
  }
}

/**
 * Queue a full backup of a workspace. `notify` is an email address told when it is ready. Returns the job row at once;
 * the file is packed in the background.
 */
export function startBackup(tenant, { by, via = 'workspace', notify = null, origin = null } = {}) {
  ensure();
  if (busy(tenant.id)) throw bad('A backup or restore is already running for this workspace. Please wait for it to finish.');
  const today = pdb().prepare("SELECT COUNT(*) n FROM workspace_backups WHERE tenant_id=? AND kind='backup' AND via=? AND created_at >= datetime('now','-1 day')").get(tenant.id, via).n;
  if (via === 'workspace' && today >= DAILY_LIMIT()) throw bad(`You can make ${DAILY_LIMIT()} backups a day. Please download one you already made, or try again tomorrow.`);
  const id = Number(pdb().prepare("INSERT INTO workspace_backups(tenant_id,kind,status,requested_by,via,created_at) VALUES(?,?,'queued',?,?,?)").run(tenant.id, 'backup', by || null, via, sqlNow()).lastInsertRowid);
  setImmediate(() => {
    runBackupJob(id).then((r) => { if (notify) mailReady(tenant, notify, r, origin).catch(() => {}); }).catch((e) => console.error(`[backup ${tenant.slug}]`, e.message));
  });
  return publicRow(row(id));
}

async function mailReady(tenant, to, r, origin) {
  const size = r.bytes > 1048576 ? `${(r.bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(r.bytes / 1024))} KB`;
  const url = `${origin || ''}/settings/backup`;
  const mail = layout({ heading: 'Your workspace backup is ready', preheader: `Backup of ${tenant.name} is ready to download`,
    lines: [`The full backup of ${tenant.name} (${size}) is ready. It holds every record and every uploaded file.`, `Download it from Settings > Backup & Restore. It stays there for ${KEEP_DAYS()} days. Keep the file somewhere private.`],
    button: origin ? { label: 'Download backup', url } : undefined });
  await sendMail({ type: 'notification', to, subject: `Backup of ${tenant.name} is ready`, workspaceId: tenant.id, ...mail });
}

// ------------------------------------------------------------------ reading a backup
const ZIP_NAME_OK = (n) => typeof n === 'string' && n.length < 600 && !n.startsWith('/') && !n.includes('\\') && !n.includes('\0') && !n.split('/').some((p) => p === '..' || p === '.');
async function readEntry(zf, entry) {
  const s = await zf.openReadStreamPromise(entry);
  const chunks = []; for await (const c of s) chunks.push(c);
  return Buffer.concat(chunks);
}

/**
 * Check a backup file: format, version, seal and every checksum. Returns { manifest, sealed, problems[] }. Throws a 400
 * with a plain reason when the file cannot be used at all.
 */
export async function inspectBackup(file) {
  let zf;
  try { zf = await yauzl.openPromise(file, { autoClose: false, strictFileNames: true, validateEntrySizes: true }); }
  catch { throw bad('This is not an Agentify backup file (it could not be opened as a zip).'); }
  try {
    const entries = new Map();
    for await (const e of zf.eachEntry()) {
      if (!ZIP_NAME_OK(e.fileName)) throw bad('This backup file has an unsafe file name inside and cannot be used.');
      if (!e.fileName.endsWith('/')) entries.set(e.fileName, e);
    }
    const me = entries.get('manifest.json');
    if (!me) throw bad('This is not an Agentify backup file (manifest.json is missing).');
    if (me.uncompressedSize > 64 * 1024 * 1024) throw bad('The backup contents list is too large.');
    const text = (await readEntry(zf, me)).toString('utf8');
    let m; try { m = JSON.parse(text); } catch { throw bad('The backup contents list is damaged.'); }
    if (m.format !== FORMAT) throw bad('This is not an Agentify workspace backup file.');
    if (!(Number(m.format_version) >= 1) || Number(m.format_version) > FORMAT_VERSION) throw bad('This backup was made by a newer version of Agentify ERP. It can be restored after the next update.');
    if (compareVersions(m.app_version, appVersion()) > 0) throw bad(`This backup was made with Agentify ERP ${m.app_version}, which is newer than this server (${appVersion()}). It can be restored after the update.`);
    const se = entries.get('manifest.sig');
    const sealed = !!se && sealOk(text, (await readEntry(zf, se)).toString('utf8'));
    const problems = [];
    if (!entries.has(m.database?.file || 'database/workspace.db')) throw bad('The backup has no database inside.');
    for (const [name, info] of Object.entries(m.files || {})) {
      if (!ZIP_NAME_OK(name)) { problems.push(`unsafe name ${name}`); continue; }
      const e = entries.get(name);
      if (!e) { problems.push(`missing ${name}`); continue; }
      const h = crypto.createHash('sha256'); let size = 0;
      const s = await zf.openReadStreamPromise(e);
      for await (const c of s) { h.update(c); size += c.length; }
      if (h.digest('hex') !== info.sha256 || size !== info.size) problems.push(`changed ${name}`);
    }
    for (const name of entries.keys()) if (!['manifest.json', 'manifest.sig', 'README.txt'].includes(name) && !m.files?.[name]) problems.push(`unlisted ${name}`);
    return { manifest: m, sealed, problems };
  } finally { zf.close(); }
}

const previewOf = (m, sealed, problems, target) => ({
  workspace: m.workspace?.name, slug: m.workspace?.slug, made_at: m.created_at, app_version: m.app_version, sealed,
  same_workspace: Number(m.workspace?.id) === Number(target.id) && m.workspace?.slug === target.slug,
  records: m.counts?.records, tables: m.counts?.tables, files: m.counts?.files, file_bytes: m.counts?.file_bytes, missing_files: (m.missing_files || []).length,
  key_counts: pick(m.database?.tables || {}, ['contacts', 'properties', 'sales', 'receipts', 'journal_entries', 'expense_vouchers', 'employees', 'users', 'leases', 'documents', 'projects']),
  currency: m.workspace?.currency, region: m.workspace?.region, problems: problems.slice(0, 20), problem_count: problems.length,
});
const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o[k] != null).map((k) => [k, o[k]]));

/** Take an uploaded file (moved into our folder) and check it in the background. The person then confirms. */
export function startRestoreCheck(tenant, uploadedPath, { by, via = 'workspace' } = {}) {
  ensure();
  if (busy(tenant.id)) { fs.rmSync(uploadedPath, { force: true }); throw bad('A backup or restore is already running for this workspace. Please wait for it to finish.'); }
  const file = path.join(incomingDir(), `${tenant.id}-${stamp()}-${crypto.randomBytes(4).toString('hex')}.zip`);
  fs.renameSync(uploadedPath, file);
  const bytes = fs.statSync(file).size;
  const id = Number(pdb().prepare("INSERT INTO workspace_backups(tenant_id,kind,status,file,bytes,requested_by,via,progress,created_at,expires_at) VALUES(?,'restore','checking',?,?,?,?,'Checking the file',?,?)")
    .run(tenant.id, file, bytes, by || null, via, sqlNow(), isoIn(1)).lastInsertRowid);
  setImmediate(async () => {
    try {
      const { manifest, sealed, problems } = await inspectBackup(file);
      update(id, { status: 'awaiting_confirm', progress: null, summary: JSON.stringify({ preview: previewOf(manifest, sealed, problems, tenant) }) });
    } catch (e) {
      fs.rmSync(file, { force: true });
      update(id, { status: 'failed', error: String(e.message || e).slice(0, 300), progress: null, finished_at: sqlNow(), file: null });
    }
  });
  return publicRow(row(id));
}

/** Throw away an uploaded file that was not restored. */
export function cancelJob(tenantId, id) {
  const r = jobOf(tenantId, id);
  if (['queued', 'running', 'checking', 'restoring'].includes(r.status)) throw bad('This job is still running.');
  if (r.file) fs.rmSync(r.file, { force: true });
  update(r.id, { status: r.kind === 'restore' && r.status === 'awaiting_confirm' ? 'cancelled' : 'deleted', file: null });
  return publicRow(row(r.id));
}

export function downloadPath(tenantId, id) {
  const r = jobOf(tenantId, id);
  const p = publicRow(r);
  if (!p.downloadable) throw new HttpError(410, 'This backup is no longer available. Make a new one.');
  return { file: r.file, name: path.basename(r.file).replace(/-\d+\.zip$/, '.zip').replace(/\.zip$/, `${r.kind === 'safety' ? '-before-restore' : ''}.agentify-backup.zip`) };
}

// ------------------------------------------------------------------ restoring
const REF_OLD = (id) => `s3:tenants/${id}/`;

/** Make a fresh, empty database with today's schema, and return the triggers and views it has (anything else is dropped). */
function referenceObjects() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-ref-'));
  const f = path.join(dir, 'ref.db');
  try {
    const h = openDb(f);
    const list = h.prepare("SELECT type, name FROM sqlite_master WHERE type IN ('trigger','view')").all().map((x) => `${x.type}:${x.name}`);
    closeDb(f);
    return new Set(list);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

/**
 * Prepare the restored database file in place (still outside the workspace): integrity check, drop unknown triggers and
 * views, move bucket references to the target workspace, keep the restoring admin able to sign in, sign everyone out.
 */
function prepareDatabase(file, { fromId, target, hasBucket, restorer, currentMaxTv }) {
  const conn = new DatabaseSync(file);
  try {
    conn.exec('PRAGMA trusted_schema=OFF; PRAGMA foreign_keys=OFF;');
    const ok = conn.prepare('PRAGMA integrity_check').all().map((r) => Object.values(r)[0]);
    if (ok.length !== 1 || ok[0] !== 'ok') throw bad('The database inside the backup is damaged and cannot be restored.');
    const allowed = referenceObjects();
    for (const o of conn.prepare("SELECT type, name FROM sqlite_master WHERE type IN ('trigger','view')").all()) {
      if (!allowed.has(`${o.type}:${o.name}`)) conn.exec(`DROP ${o.type === 'view' ? 'VIEW' : 'TRIGGER'} IF EXISTS "${String(o.name).replace(/"/g, '""')}"`);
    }
    conn.exec('BEGIN');
    try {
      // private files: references carry the workspace number (s3:tenants/{id}/...); point them at the target workspace
      const oldRef = REF_OLD(fromId);
      const newRef = hasBucket ? REF_OLD(target.id) : 'restored-files/';
      if (oldRef !== newRef) {
        for (const tn of userTables(conn)) {
          for (const c of conn.prepare(`PRAGMA table_info("${tn}")`).all()) {
            conn.prepare(`UPDATE "${tn}" SET "${c.name}"=replace("${c.name}",?,?) WHERE typeof("${c.name}")='text' AND instr("${c.name}",?)>0`).run(oldRef, newRef, oldRef);
          }
        }
      }
      const hasReg = conn.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='stored_files'").get();
      if (hasReg) {
        if (hasBucket) conn.prepare("UPDATE stored_files SET file_key='tenants/'||?||substr(file_key, length('tenants/'||?)+1), tenant_id=? WHERE file_key LIKE 'tenants/'||?||'/%'").run(String(target.id), String(fromId), target.id, String(fromId));
        else conn.exec('DELETE FROM stored_files');
      }
      // everyone signs in again: every session version is pushed above any token issued by the old or the restored data
      const restoredMax = conn.prepare('SELECT COALESCE(MAX(token_version),0) m FROM users').get().m;
      conn.prepare('UPDATE users SET token_version = token_version + ? + 1').run(Math.max(restoredMax, currentMaxTv));
      // the admin who restored keeps access (a new workspace's owner may not be in the old data)
      if (restorer?.email) {
        const sup = conn.prepare("SELECT id FROM roles WHERE name='Super Admin'").get();
        const u = conn.prepare('SELECT id FROM users WHERE lower(trim(email))=lower(trim(?))').get(restorer.email);
        const tv = conn.prepare('SELECT COALESCE(MAX(token_version),0)+1 m FROM users').get().m;
        const cols = new Set(conn.prepare('PRAGMA table_info(users)').all().map((c) => c.name));
        if (sup && u) conn.prepare(`UPDATE users SET role_id=?, active=1, password_hash=?${cols.has('deleted_at') ? ', deleted_at=NULL' : ''} WHERE id=?`).run(sup.id, restorer.password_hash, u.id);
        else if (sup) {
          const fields = { name: restorer.name || 'Owner', email: restorer.email, password_hash: restorer.password_hash, role_id: sup.id, active: 1, token_version: tv, created_at: new Date().toISOString() };
          const ks = Object.keys(fields).filter((k) => cols.has(k));
          conn.prepare(`INSERT INTO users(${ks.join(',')}) VALUES(${ks.map(() => '?').join(',')})`).run(...ks.map((k) => fields[k]));
        }
      }
      conn.exec('COMMIT');
    } catch (e) { conn.exec('ROLLBACK'); throw e; }
  } finally { conn.close(); }
}

async function extractTo(zf, entry, dest, expect) {
  const h = crypto.createHash('sha256'); let size = 0;
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const s = await zf.openReadStreamPromise(entry);
  await pipeline(s, new Transform({ transform(c, _e, cb) { h.update(c); size += c.length; cb(null, c); } }), fs.createWriteStream(dest, { mode: 0o600 }));
  if (expect && (h.digest('hex') !== expect.sha256 || size !== expect.size)) throw bad(`A file inside the backup is damaged (${entry.fileName}).`);
}
const within = (root, rel) => { const f = path.resolve(root, rel); return f.startsWith(path.resolve(root) + path.sep) ? f : null; };

/**
 * Restore a checked backup into its workspace. Requires the job to be awaiting confirmation and `confirmSlug` to equal
 * the workspace address. An unsealed (edited or foreign) file is refused unless `allowUnsealed` (console only).
 */
export function confirmRestore(tenantId, id, { confirmSlug, allowUnsealed = false, by, notify = null, restorer = null } = {}) {
  const r = jobOf(tenantId, id);
  const t = getTenant(r.tenant_id);
  if (r.status !== 'awaiting_confirm') throw bad('This restore is not waiting for confirmation.');
  if (String(confirmSlug || '').trim().toLowerCase() !== t.slug) throw bad(`Type the workspace address (${t.slug}) to confirm`);
  const sum = JSON.parse(r.summary || '{}');
  if (!sum.preview?.sealed && !allowUnsealed) throw bad('This file was changed after it was made, or was not made by Agentify ERP, so it cannot be restored here. Agentify support can check it for you.');
  if (sum.preview?.problem_count) throw bad('Some files inside this backup are damaged or missing, so it cannot be restored.');
  update(r.id, { status: 'restoring', progress: 'Saving a copy of the current data first' });
  setImmediate(() => runRestore(r.id, { by, notify, restorer }).catch((e) => console.error(`[restore ${t.slug}]`, e.message)));
  return publicRow(row(r.id));
}

async function runRestore(id, { by, notify, restorer = null }) {
  const r = row(id); const t = getTenant(r.tenant_id);
  const sum = JSON.parse(r.summary || '{}');
  const progress = (p) => update(id, { progress: p });
  const stage = `${stamp()}-${id}`;
  const dbStage = `${t.db_path}.restore-${stage}`;
  const upStage = `${t.upload_dir}.restore-${stage}`;
  let safetyId = null;
  try {
    // 1. the current data, kept as a downloadable "before restore" backup
    safetyId = Number(pdb().prepare("INSERT INTO workspace_backups(tenant_id,kind,status,requested_by,via,created_at) VALUES(?,'safety','queued',?,?,?)").run(t.id, by || null, r.via, sqlNow()).lastInsertRowid);
    if (fs.existsSync(t.db_path)) await runBackupJob(safetyId);
    else update(safetyId, { status: 'failed', error: 'There was no data to keep', finished_at: sqlNow() });

    // 2. unpack and check everything into staging places next to the live ones
    progress('Unpacking records and files');
    const { manifest } = await inspectBackup(r.file);
    const p = provider();
    const zf = await yauzl.openPromise(r.file, { autoClose: false, strictFileNames: true, validateEntrySizes: true });
    const uploads = [];
    try {
      fs.mkdirSync(upStage, { recursive: true });
      for await (const e of zf.eachEntry()) {
        const name = e.fileName; const expect = manifest.files[name];
        if (name.endsWith('/') || !expect) continue;
        if (name === manifest.database.file) await extractTo(zf, e, dbStage, expect);
        else if (name.startsWith('files/local/')) {
          const dest = within(upStage, name.slice('files/local/'.length)); if (!dest) throw bad('Unsafe file name in the backup');
          await extractTo(zf, e, dest, expect);
        } else if (name.startsWith('files/s3/')) {
          const rest = name.slice('files/s3/'.length);
          if (!/^[a-z]+\/\d{4}\/[0-9a-f-]{36}-[A-Za-z0-9._-]+$/.test(rest)) throw bad('Unsafe file name in the backup');
          if (p) uploads.push({ entry: e, key: `tenants/${t.id}/${rest}`, expect });
          else { const dest = within(upStage, `restored-files/${rest}`); await extractTo(zf, e, dest, expect); }
        }
      }
      // 3. private files go back into the bucket under THIS workspace's folder
      let n = 0;
      for (const u of uploads) {
        n += 1; if (n % 25 === 1) progress(`Restoring stored files (${n} of ${uploads.length})`);
        const tmp = path.join(upStage, `.tmp-${n}`);
        await extractTo(zf, u.entry, tmp, u.expect);
        await p.put(u.key, fs.createReadStream(tmp), { size: u.expect.size });
        fs.rmSync(tmp, { force: true });
      }
    } finally { zf.close(); }

    // 4. the database: checks, references, sign-in
    progress('Checking the records');
    const currentMaxTv = fs.existsSync(t.db_path) ? (() => { try { return withTenant(t, () => get('SELECT COALESCE(MAX(token_version),0) m FROM users').m); } catch { return 0; } })() : 0;
    prepareDatabase(dbStage, { fromId: Number(manifest.workspace?.id), target: t, hasBucket: !!p, restorer, currentMaxTv });

    // 5. the swap (synchronous: no request can run in between) and the normal schema upgrade on open
    progress('Switching to the restored data');
    const oldDb = `${t.db_path}.before-restore-${stage}`; const oldUp = `${t.upload_dir}.before-restore-${stage}`;
    closeDb(t.db_path);
    const hadDb = fs.existsSync(t.db_path); const hadUp = fs.existsSync(t.upload_dir);
    if (hadDb) fs.renameSync(t.db_path, oldDb);
    for (const s of ['-wal', '-shm']) fs.rmSync(`${t.db_path}${s}`, { force: true });
    fs.renameSync(dbStage, t.db_path);
    if (hadUp) fs.renameSync(t.upload_dir, oldUp);
    fs.renameSync(upStage, t.upload_dir);
    try { openDb(t.db_path, t); }
    catch (e) {
      closeDb(t.db_path); fs.rmSync(t.db_path, { force: true });
      if (hadDb) fs.renameSync(oldDb, t.db_path);
      fs.rmSync(t.upload_dir, { recursive: true, force: true }); if (hadUp) fs.renameSync(oldUp, t.upload_dir);
      throw bad(`The restored records could not be opened, so nothing was changed (${e.message}).`);
    }
    fs.rmSync(oldDb, { force: true }); fs.rmSync(oldUp, { recursive: true, force: true });
    forgetStorage(t.upload_dir);

    // 6. the workspace profile values the records depend on (money scale, currency, region, time zone); never plan or billing
    const w = manifest.workspace || {};
    const prof = { currency: w.currency, money_scale: w.money_scale, region: w.region, sub_region: w.sub_region, timezone: w.timezone, locale: w.locale, language: w.language, units_system: w.units_system };
    const have = new Set(pdb().prepare('PRAGMA table_info(tenants)').all().map((c) => c.name));
    const set = Object.entries(prof).filter(([k, v]) => v != null && have.has(k));
    if (set.length) pdb().prepare(`UPDATE tenants SET ${set.map(([k]) => `${k}=?`).join(',')}, updated_at=datetime('now') WHERE id=?`).run(...set.map(([, v]) => v), t.id);

    const fresh = getTenant(t.id);
    withTenant(fresh, () => run('INSERT INTO audit_log(user_id,user_name,action,entity,entity_id,detail,ip,created_at) VALUES(NULL,?,?,?,NULL,?,NULL,?)',
      by || 'system', 'Restored the workspace from a backup', 'settings', JSON.stringify({ made_at: manifest.created_at, from: w.slug, app_version: manifest.app_version }), new Date().toISOString()));
    logTenantEvent(t.id, 'restored-from-backup', { by, via: r.via, from: w.slug, made_at: manifest.created_at, app_version: manifest.app_version, safety_backup: safetyId });
    fs.rmSync(r.file, { force: true });
    update(id, { status: 'done', progress: null, file: null, finished_at: sqlNow(), summary: JSON.stringify({ ...sum, safety_backup: safetyId }) });
    if (notify) {
      const mail = layout({ heading: 'Your workspace was restored', preheader: `${t.name} was restored from a backup`,
        lines: [`${t.name} now holds the data from the backup made on ${String(manifest.created_at).slice(0, 10)}.`, 'Everyone needs to sign in again. A copy of the data from just before the restore is kept for 30 days under Settings > Backup & Restore.'] });
      sendMail({ type: 'notification', to: notify, subject: `${t.name} was restored from a backup`, workspaceId: t.id, ...mail }).catch(() => {});
    }
  } catch (e) {
    fs.rmSync(dbStage, { force: true }); fs.rmSync(upStage, { recursive: true, force: true });
    update(id, { status: 'failed', error: String(e.message || e).slice(0, 300), progress: null, finished_at: sqlNow() });
    throw e;
  }
}

// ------------------------------------------------------------------ re-check who is asking (workspace side)
/** A Super Admin of the workspace types their password again (and their 2FA code when it is on). Returns the user row. */
export function recheckUser(userId, { password, code } = {}) {
  const u = get('SELECT * FROM users WHERE id=? AND active=1', userId);
  if (!u || !password || !bcrypt.compareSync(String(password), u.password_hash)) throw new HttpError(403, 'That password is not right');
  if (u.totp_enabled) {
    const step = code && verifyCode(decrypt(u.totp_secret), code, u.totp_last_step);
    if (step) run('UPDATE users SET totp_last_step=? WHERE id=?', step, u.id);
    else {
      const left = code && useRecoveryCode(JSON.parse(u.recovery_codes || '[]'), code);
      if (!left) throw new HttpError(403, 'Enter the 6-digit code from your authenticator app');
      run('UPDATE users SET recovery_codes=? WHERE id=?', JSON.stringify(left), u.id);
    }
  }
  return u;
}

// ------------------------------------------------------------------ housekeeping
/** Delete expired backup files and abandoned uploads. Runs hourly. */
export function cleanupExpired() {
  ensure();
  const old = pdb().prepare("SELECT * FROM workspace_backups WHERE file IS NOT NULL AND expires_at IS NOT NULL AND expires_at < ? AND status NOT IN ('running','restoring','checking','queued')").all(sqlNow());
  for (const r of old) { fs.rmSync(r.file, { force: true }); update(r.id, { file: null, status: r.status === 'ready' ? 'expired' : r.status === 'awaiting_confirm' ? 'cancelled' : r.status }); }
  // a job that was running when the server restarted can never finish
  pdb().prepare("UPDATE workspace_backups SET status='failed', error='Stopped by a server restart. Please try again.' WHERE status IN ('queued','running','checking','restoring') AND created_at < ?").run(new Date(Date.now() - 6 * 3600e3).toISOString());
  return old.length;
}
export function scheduleWorkspaceBackupCleanup() {
  try {
    ensure();
    pdb().prepare("UPDATE workspace_backups SET status='failed', error='Stopped by a server restart. Please try again.', progress=NULL WHERE status IN ('queued','running','checking','restoring')").run();
  } catch { /* platform db not ready */ }
  setInterval(() => { try { cleanupExpired(); } catch (e) { console.error('[backup cleanup]', e.message); } }, 3600e3).unref();
}
