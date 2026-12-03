// Properties and projects: automatic project codes, and when a property must belong to a project.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-projlink-'));
Object.assign(process.env, { ERP_DATA_DIR: dir, ERP_UPLOAD_DIR: path.join(dir, 'uploads'), ERP_DB: path.join(dir, 'legacy.db'), ERP_PLATFORM_DB: path.join(dir, 'platform.db'),
  ERP_BASE_DOMAIN: 'erp.test', ERP_DEMO: '0', ADMIN_EMAIL: 'owner@legacy.test', ADMIN_PASSWORD: 'Legacy@12345', LOGIN_LIMIT: '1000', SIGNUP_LIMIT: '1000', ERP_MAIL_QUIET: '1',
  ERP_SECRETS_KEY: 'test-secrets-key-0123456789', BILLING_PROVIDER: 'manual' });
for (const k of ['ERP_PLATFORM_ADMIN_TOKEN', 'RESEND_API_KEY', 'PLATFORM_ADMIN_EMAIL', 'PLATFORM_ADMIN_PASSWORD']) delete process.env[k];

const { createApp } = await import('../src/index.js');
const db = await import('../src/db.js');
let server, port;
before(() => new Promise((res) => { server = createApp().listen(0, () => { port = server.address().port; res(); }); }));
after(async () => { server.close(); db.closeDbs(); });
const call = (host, method, url, body, headers = {}) => new Promise((resolve, reject) => {
  const data = body ? JSON.stringify(body) : null;
  const req = http.request({ host: '127.0.0.1', port, path: url, method, headers: { Host: host, 'Content-Type': 'application/json', 'X-Requested-With': 'ERP', ...headers, ...(data ? { 'Content-Length': Buffer.byteLength(data) } : {}) } }, (res) => {
    const chunks = []; res.on('data', (c) => chunks.push(c));
    res.on('end', () => { const buf = Buffer.concat(chunks); let d; try { d = JSON.parse(buf.toString()); } catch { d = buf; } resolve({ status: res.statusCode, data: d, headers: res.headers, cookie: (res.headers['set-cookie'] || [])[0]?.split(';')[0] }); });
  });
  req.on('error', reject); if (data) req.write(data); req.end();
});
const PW = 'Tenant@12345';
async function workspace(slug) {
  const r = await call('erp.test', 'POST', '/api/platform/signup', { accept_terms: true, slug, company_name: `${slug} Builders`, admin_name: 'Owner', admin_email: `owner@${slug}.test`, admin_password: PW });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const host = `${slug}.erp.test`;
  const c = (await call(host, 'POST', '/api/auth/login', { identifier: `owner@${slug}.test`, password: PW })).cookie;
  const f = (m) => (u, b) => call(host, m, u, b, { cookie: c });
  return { host, get: f('GET'), post: f('POST'), put: f('PUT') };
}
const ok = (r, code = 200) => { assert.equal(r.status, code, JSON.stringify(r.data)); return r.data; };

test('project code is made from the name when left empty, and numbered when taken', async () => {
  const w = await workspace('codes');
  const a = ok(await w.post('/api/projects', { name: 'Roots Residencia' }), 201);
  assert.equal(a.code, 'RR');
  const b = ok(await w.post('/api/projects', { name: 'Royal Residency' }), 201);
  assert.equal(b.code, 'RR-2');
  const c = ok(await w.post('/api/projects', { name: 'Skyline', code: '  SKY1 ' }), 201);
  assert.equal(c.code, 'SKY1');
  const e = ok(await w.put(`/api/projects/${a.id}`, { name: 'Roots Residencia', code: '' }));
  assert.equal(e.code, 'RR', 'an empty code on edit keeps the old one');
  assert.equal((await w.post('/api/projects', { code: 'X1' })).status, 400, 'a name is still required');
});

test('agencies may add a property without a project; housing schemes must link one', async () => {
  const w = await workspace('agency');
  assert.equal(ok(await w.get('/api/billing/status')).project_required, false);
  const house = ok(await w.post('/api/properties', { title: 'Resale house F-7', property_type: 'House', total_price: 30_000_000 }), 201);
  assert.equal(house.project_id ?? null, null);

  // a development project with a numbered plot makes this a housing workspace
  const proj = ok(await w.post('/api/projects', { name: 'University City' }), 201);
  ok(await w.post('/api/properties', { title: 'Plot 1 A', property_type: 'Plot', project_id: proj.id, plot_no: '1', block: 'A', total_price: 2_000_000 }), 201);
  assert.equal(ok(await w.get('/api/billing/status')).project_required, true);
  const no = await w.post('/api/properties', { title: 'Plot 2 A', property_type: 'Plot', plot_no: '2', total_price: 2_000_000 });
  assert.equal(no.status, 400); assert.match(no.data.error, /project/i);
  assert.equal((await w.put(`/api/properties/${house.id}`, { project_id: null })).status, 400, 'cannot clear the project');
  ok(await w.put(`/api/properties/${house.id}`, { title: 'Resale house F-7 (renovated)' }), 200); // edits not touching the project still work
  assert.equal((await w.post('/api/properties', { title: 'Ghost', total_price: 1, project_id: 99999 })).status, 400, 'unknown project');

  // the setting switches it off (or on) explicitly
  ok(await w.put('/api/settings/system', { project_required: 'off' }));
  ok(await w.post('/api/properties', { title: 'Rental flat', property_type: 'Apartment', purpose: 'Rent', total_price: 90_000 }), 201);
  ok(await w.put('/api/settings/system', { project_required: 'nonsense' }));
  assert.equal(ok(await w.get('/api/settings/system')).project_required, 'auto');
});
