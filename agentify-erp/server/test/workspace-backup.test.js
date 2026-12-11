import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';

// Full workspace backup and restore (v1.189): one zip with every record and file, sealed and checksummed; restoring it
// into another workspace brings everything back (bucket files move under the new workspace's folder), signs everyone out,
// keeps the restoring admin able to sign in, and refuses edited files. Workspace staff and other console roles cannot use it.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-wsbackup-'));
Object.assign(process.env, { ERP_DATA_DIR: dir, ERP_UPLOAD_DIR: path.join(dir, 'uploads'), ERP_DB: path.join(dir, 'legacy.db'), ERP_PLATFORM_DB: path.join(dir, 'platform.db'),
  ERP_BASE_DOMAIN: 'erp.test', ERP_DEMO: '0', ADMIN_EMAIL: 'owner@legacy.test', ADMIN_PASSWORD: 'Legacy@12345', LOGIN_LIMIT: '1000', SIGNUP_LIMIT: '1000', ERP_MAIL_QUIET: '1' });

const S = await import('../src/services/storage.js');
const { createApp } = await import('../src/index.js');
const { getTenantBySlug, withTenant } = await import('../src/platform.js');
const dbm = await import('../src/db.js');
const W = await import('../src/services/workspaceBackup.js');
const yauzl = (await import('yauzl')).default;
const yazl = (await import('yazl')).default;

const bucket = new Map();
const memory = {
  name: 'contabo_s3',
  async put(key, body) { const chunks = []; if (Buffer.isBuffer(body)) chunks.push(body); else for await (const c of body) chunks.push(Buffer.from(c)); bucket.set(key, Buffer.concat(chunks)); },
  async get(key) { if (!bucket.has(key)) throw new Error('NoSuchKey'); const { Readable } = await import('node:stream'); return Readable.from([bucket.get(key)]); },
  async head(key) { return { size: bucket.get(key).length }; },
  async del(key) { bucket.delete(key); },
  async url(key) { return `https://bucket.test/${key}`; },
  async list(prefix) { return [...bucket].filter(([k]) => k.startsWith(prefix)).map(([key, b]) => ({ key, size: b.length })); },
  async delMany(keys) { for (const k of keys) bucket.delete(k); },
};

let server, port;
before(() => new Promise((res) => { S.setProviderForTests(memory); server = createApp().listen(0, () => { port = server.address().port; res(); }); }));
after(async () => { S.setProviderForTests(null); server.close(); dbm.closeDbs(); });

const call = (host, method, url, body, headers = {}, raw = null) => new Promise((resolve, reject) => {
  const data = raw || (body ? JSON.stringify(body) : null);
  const req = http.request({ host: '127.0.0.1', port, path: url, method, headers: { Host: host, 'Content-Type': 'application/json', 'X-Requested-With': 'ERP', ...headers, ...(data ? { 'Content-Length': Buffer.byteLength(data) } : {}) } }, (res) => {
    const chunks = []; res.on('data', (c) => chunks.push(c));
    res.on('end', () => { const buf = Buffer.concat(chunks); let d = buf.toString(); try { d = JSON.parse(d); } catch { /* not json */ } resolve({ status: res.statusCode, data: d, buf, headers: res.headers, cookie: (res.headers['set-cookie'] || [])[0]?.split(';')[0] }); });
  });
  req.on('error', reject); if (data) req.write(data); req.end();
});
const signup = (slug, email) => call('erp.test', 'POST', '/api/platform/signup', { accept_terms: true, slug, company_name: `${slug} Realty`, admin_name: 'Owner', admin_email: email, admin_password: 'Tenant@12345', region: 'PK' });
async function login(host, identifier, password = 'Tenant@12345') {
  const l = await call(host, 'POST', '/api/auth/login', { identifier, password });
  assert.equal(l.status, 200, JSON.stringify(l.data));
  return { c: l.cookie, host, me: l.data, get: (u) => call(host, 'GET', u, null, { cookie: l.cookie }), post: (u, b) => call(host, 'POST', u, b || {}, { cookie: l.cookie }) };
}
const multipart = (w, url, fields, file) => {
  const b = `----erp${Math.random().toString(16).slice(2)}`;
  const head = Object.entries(fields).map(([k, v]) => `--${b}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`).join('')
    + `--${b}\r\nContent-Disposition: form-data; name="${file.field || 'file'}"; filename="${file.name}"\r\nContent-Type: ${file.type}\r\n\r\n`;
  const raw = Buffer.concat([Buffer.from(head), Buffer.isBuffer(file.body) ? file.body : Buffer.from(file.body), Buffer.from(`\r\n--${b}--\r\n`)]);
  return call(w.host, 'POST', url, null, { cookie: w.c, 'Content-Type': `multipart/form-data; boundary=${b}` }, raw);
};
async function until(w, id, statuses) {
  for (let i = 0; i < 200; i += 1) {
    const j = (await w.get('/api/workspace-backup')).data.jobs.find((x) => x.id === id);
    if (j && statuses.includes(j.status)) return j;
    if (j?.status === 'failed') assert.fail(`job failed: ${j.error}`);
    await new Promise((r) => setTimeout(r, 25));
  }
  assert.fail(`job ${id} never reached ${statuses}`);
}
async function entries(buf) {
  const zf = await yauzl.fromBufferPromise(buf);
  const out = {};
  for await (const e of zf.eachEntry()) { const s = await zf.openReadStreamPromise(e); const ch = []; for await (const c of s) ch.push(c); out[e.fileName] = Buffer.concat(ch); }
  return out;
}

let zipBuf;
test('a Super Admin makes one zip with every record, uploaded file and a readable copy (password re-check)', async () => {
  assert.equal((await signup('bka', 'owner@bka.test')).status, 201);
  const A = await login('bka.erp.test', 'owner@bka.test');
  const ta = getTenantBySlug('bka');
  assert.equal((await A.post('/api/contacts', { full_name: 'Backup Buyer', phone: '03001234567', type: 'lead' })).status, 201);
  const doc = await multipart(A, '/api/documents', { entity_type: 'contact', entity_id: '1' }, { field: 'files', name: 'Deed.pdf', type: 'application/pdf', body: '%PDF-1.4 the deed' });
  assert.equal(doc.status, 201, JSON.stringify(doc.data));
  fs.mkdirSync(path.join(ta.upload_dir, 'media'), { recursive: true });
  fs.writeFileSync(path.join(ta.upload_dir, 'media', 'logo.png'), 'PNGDATA');

  assert.equal((await A.post('/api/workspace-backup', { password: 'wrong-one' })).status, 403);
  const start = await A.post('/api/workspace-backup', { password: 'Tenant@12345' });
  assert.equal(start.status, 202, JSON.stringify(start.data));
  const job = await until(A, start.data.id, ['ready']);
  assert.ok(job.downloadable && job.sha256 && job.summary.records > 0);
  const dl = await A.get(`/api/workspace-backup/${job.id}/download`);
  assert.equal(dl.status, 200);
  zipBuf = dl.buf;
  const z = await entries(zipBuf);
  const m = JSON.parse(z['manifest.json']);
  assert.equal(m.format, W.FORMAT); assert.equal(m.workspace.slug, 'bka');
  assert.ok(z['database/workspace.db'] && z['files/local/media/logo.png']);
  assert.ok(Object.keys(z).some((n) => /^files\/s3\/documents\/\d{4}\/.+-Deed\.pdf$/.test(n)), 'the bucket file is inside');
  assert.ok(String(z['readable/contacts.csv']).includes('Backup Buyer'));
  assert.ok(!String(z['readable/users.csv']).includes('password_hash'), 'sign-in secrets stay out of the spreadsheets');
  assert.ok(!Object.keys(z).some((n) => /platform/i.test(n)), 'nothing from the platform database');
  assert.equal(String(z['manifest.sig']).trim(), W.sealOf(String(z['manifest.json'])));
});

test('staff who are not Super Admin cannot back up or restore', async () => {
  const A = await login('bka.erp.test', 'owner@bka.test');
  const roles = (await A.get('/api/settings/roles')).data;
  const agent = roles.find((r) => r.name === 'Sales Agent') || roles.find((r) => r.name !== 'Super Admin' && !r.portal);
  const u = await A.post('/api/settings/users', { name: 'Agent Ali', email: 'ali@bka.test', role_id: agent.id, password: 'Agent@123456' });
  assert.ok([200, 201].includes(u.status), JSON.stringify(u.data));
  const tA = getTenantBySlug('bka');
  withTenant(tA, () => dbm.run('UPDATE users SET must_change_password=0 WHERE email=?', 'ali@bka.test'));
  const ag = await login('bka.erp.test', 'ali@bka.test', 'Agent@123456');
  assert.equal((await ag.get('/api/workspace-backup')).status, 403);
  assert.equal((await ag.post('/api/workspace-backup', { password: 'Agent@123456' })).status, 403);
});

test('restoring into another workspace brings everything back, keeps the restorer, signs everyone out', async () => {
  assert.equal((await signup('bkb', 'owner@bkb.test')).status, 201);
  const B = await login('bkb.erp.test', 'owner@bkb.test');
  const tb = getTenantBySlug('bkb');
  assert.equal((await B.post('/api/contacts', { full_name: 'Will Be Replaced', phone: '03007654321', type: 'lead' })).status, 201);

  assert.equal((await multipart(B, '/api/workspace-backup/restore', { password: 'nope' }, { name: 'b.zip', type: 'application/zip', body: zipBuf })).status, 403);
  assert.equal((await multipart(B, '/api/workspace-backup/restore', { password: 'Tenant@12345' }, { name: 'x.zip', type: 'application/zip', body: 'not a zip' })).status, 202);
  const bad = (await B.get('/api/workspace-backup')).data.jobs[0];
  for (let i = 0; i < 100 && (await B.get('/api/workspace-backup')).data.jobs[0].status === 'checking'; i += 1) await new Promise((r) => setTimeout(r, 20));
  assert.match((await B.get('/api/workspace-backup')).data.jobs.find((j) => j.id === bad.id).error, /not an Agentify backup/);

  const up = await multipart(B, '/api/workspace-backup/restore', { password: 'Tenant@12345' }, { name: 'bka.agentify-backup.zip', type: 'application/zip', body: zipBuf });
  assert.equal(up.status, 202, JSON.stringify(up.data));
  const chk = await until(B, up.data.id, ['awaiting_confirm']);
  assert.equal(chk.summary.preview.sealed, true);
  assert.equal(chk.summary.preview.slug, 'bka');
  assert.equal(chk.summary.preview.problem_count, 0);
  assert.equal((await B.post(`/api/workspace-backup/restore/${up.data.id}/confirm`, { password: 'Tenant@12345', confirm_slug: 'bka' })).status, 400, 'must type this workspace address');
  const go = await B.post(`/api/workspace-backup/restore/${up.data.id}/confirm`, { password: 'Tenant@12345', confirm_slug: 'bkb' });
  assert.equal(go.status, 202, JSON.stringify(go.data));
  let done;
  for (let i = 0; i < 300; i += 1) {
    done = W.listJobs(tb.id).find((j) => j.id === up.data.id);
    if (['done', 'failed'].includes(done.status)) break;
    await new Promise((r) => setTimeout(r, 25));
  }
  assert.equal(done.status, 'done', done.error);

  assert.equal((await B.get('/api/workspace-backup')).status, 401, 'the old session is signed out');
  const B2 = await login('bkb.erp.test', 'owner@bkb.test');
  const names = withTenant(tb, () => dbm.all('SELECT full_name FROM contacts').map((x) => x.full_name));
  assert.ok(names.includes('Backup Buyer') && !names.includes('Will Be Replaced'));
  const docRow = withTenant(tb, () => dbm.get('SELECT * FROM documents ORDER BY id DESC LIMIT 1'));
  assert.ok(docRow.path.startsWith(`s3:tenants/${tb.id}/documents/`), docRow.path);
  assert.equal(String(bucket.get(docRow.path.slice(3))), '%PDF-1.4 the deed');
  assert.equal(fs.readFileSync(path.join(tb.upload_dir, 'media', 'logo.png'), 'utf8'), 'PNGDATA');
  const kinds = (await B2.get('/api/workspace-backup')).data.jobs.map((j) => `${j.kind}:${j.status}`);
  assert.ok(kinds.includes('safety:ready'), `a before-restore copy was kept: ${kinds}`);
  assert.ok(withTenant(tb, () => dbm.get("SELECT 1 x FROM audit_log WHERE action='Restored the workspace from a backup'")));
});

test('an edited backup is refused; a newer app version is refused', async () => {
  const z = await entries(zipBuf);
  const m = JSON.parse(z['manifest.json']); m.workspace.name = 'Edited';
  const repack = async (files) => {
    const zip = new yazl.ZipFile();
    for (const [n, b] of Object.entries(files)) zip.addBuffer(b, n);
    zip.end(); const ch = []; for await (const c of zip.outputStream) ch.push(c); return Buffer.concat(ch);
  };
  const f = path.join(dir, 'edited.zip');
  fs.writeFileSync(f, await repack({ ...z, 'manifest.json': Buffer.from(JSON.stringify(m)) }));
  const r = await W.inspectBackup(f);
  assert.equal(r.sealed, false);
  const B = await login('bkb.erp.test', 'owner@bkb.test');
  const up = await multipart(B, '/api/workspace-backup/restore', { password: 'Tenant@12345' }, { name: 'e.zip', type: 'application/zip', body: fs.readFileSync(f) });
  const chk = await until(B, up.data.id, ['awaiting_confirm']);
  const no = await B.post(`/api/workspace-backup/restore/${chk.id}/confirm`, { password: 'Tenant@12345', confirm_slug: 'bkb' });
  assert.equal(no.status, 400); assert.match(no.data.error, /changed after it was made/);

  const newer = { ...JSON.parse(z['manifest.json']), app_version: 'v99.0' };
  const nt = JSON.stringify(newer);
  fs.writeFileSync(f, await repack({ ...z, 'manifest.json': Buffer.from(nt), 'manifest.sig': Buffer.from(W.sealOf(nt)) }));
  await assert.rejects(W.inspectBackup(f), /newer than this server/);
  assert.equal(W.compareVersions('v1.9', 'v1.10'), -1);
});

test('console: only Platform Owner / Super Admin roles hold the full-backup permission', async () => {
  const { ROLES } = await import('../src/services/platformAccess.js');
  for (const [k, r] of Object.entries(ROLES)) assert.equal(r.perms.includes('workspaces.backup'), ['platform_owner', 'super_admin'].includes(k), k);
});

test('the backup announcement is published once, for Super Admins only, and never re-added', async () => {
  const { seedBackupAnnouncement, SEED_KEY } = await import('../src/services/backupAnnouncement.js');
  const { listAnnouncements, matches, setAnnouncementStatus } = await import('../src/services/announcements.js');
  const id = seedBackupAnnouncement();
  const a = listAnnouncements().find((x) => x.seed_key === SEED_KEY);
  assert.equal(a.id, id); assert.equal(a.status, 'published'); assert.ok(a.popup && a.notify); assert.equal(a.cta_url, '/settings/backup');
  const t = getTenantBySlug('bka');
  assert.equal(matches(a, t, 'Super Admin'), true);
  assert.equal(matches(a, t, 'Sales Agent'), false);
  setAnnouncementStatus(id, 'retire');
  assert.equal(seedBackupAnnouncement(), id, 'not added again');
  assert.equal(listAnnouncements().find((x) => x.id === id).status, 'retired', 'a retired one stays retired');
  const A = await login('bka.erp.test', 'owner@bka.test');
  assert.equal((await A.get('/api/announcements')).status, 200);
});
