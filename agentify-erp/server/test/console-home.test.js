// Console Overview home (/home): headline numbers, module lines, open alerts and recent activity.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-home-'));
Object.assign(process.env, { ERP_DATA_DIR: dir, ERP_UPLOAD_DIR: path.join(dir, 'uploads'), ERP_DB: path.join(dir, 'legacy.db'), ERP_PLATFORM_DB: path.join(dir, 'platform.db'),
  ERP_BASE_DOMAIN: 'erp.test', ERP_DEMO: '0', ADMIN_EMAIL: 'owner@legacy.test', ADMIN_PASSWORD: 'Legacy@12345', LOGIN_LIMIT: '1000', SIGNUP_LIMIT: '1000', ERP_MAIL_QUIET: '1',
  ERP_SECRETS_KEY: 'test-secrets-key-0123456789', PLATFORM_ADMIN_EMAIL: 'root@agentify.test', PLATFORM_ADMIN_PASSWORD: 'Console@12345', BILLING_PROVIDER: 'manual' });
for (const k of ['ERP_PLATFORM_ADMIN_TOKEN', 'RESEND_API_KEY']) delete process.env[k];

const { createApp } = await import('../src/index.js');
const { createTenant } = await import('../src/platform.js');
let server, port;
before(() => new Promise((res) => { server = createApp().listen(0, () => { port = server.address().port; res(); }); }));
after(async () => { server.close(); (await import('../src/db.js')).closeDbs(); });
const call = (host, method, url, body, headers = {}) => new Promise((resolve, reject) => {
  const data = body ? JSON.stringify(body) : null;
  const req = http.request({ host: '127.0.0.1', port, path: url, method, headers: { Host: host, 'Content-Type': 'application/json', 'X-Requested-With': 'ERP', ...headers, ...(data ? { 'Content-Length': Buffer.byteLength(data) } : {}) } }, (res) => {
    let t = ''; res.on('data', (c) => { t += c; });
    res.on('end', () => { let d; try { d = JSON.parse(t); } catch { d = t; } resolve({ status: res.statusCode, data: d, cookie: (res.headers['set-cookie'] || [])[0]?.split(';')[0] }); });
  });
  req.on('error', reject); if (data) req.write(data); req.end();
});
const P = 'erp.test';
let root, re, con;
const adm = (m, u, b) => call(P, m, `/api/platform/admin${u}`, b, { cookie: root });
const ws = async (slug, product) => {
  createTenant({ slug, name: slug, adminName: 'O', adminEmail: `o@${slug}.test`, adminPassword: 'Secret@123', product });
  const c = (await call(`${slug}.erp.test`, 'POST', '/api/auth/login', { identifier: `o@${slug}.test`, password: 'Secret@123' })).cookie;
  return (m, u, b) => call(`${slug}.erp.test`, m, u, b, { cookie: c });
};

test('console overview home: numbers, module lines, alerts and activity', async () => {
  assert.equal((await call(P, 'GET', '/api/platform/admin/home')).status, 401, 'console sign-in needed');
  root = (await call(P, 'POST', '/api/platform/admin/login', { email: 'root@agentify.test', password: 'Console@12345' })).cookie;
  await ws('alpha', 'real_estate');
  const r = await adm('GET', '/home');
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const d = r.data;
  assert.ok(d.kpis.total.value >= 1, 'counts the new workspace');
  assert.equal(typeof d.kpis.trials.value, 'number');
  assert.ok(d.kpis.received, 'an owner sees money received');
  for (const m of ['billing', 'support', 'leads', 'ai', 'health']) assert.ok(d.modules[m], `module line for ${m}`);
  assert.equal(d.modules.billing.pending, 0);
  assert.ok(Array.isArray(d.attention));
  assert.ok(Array.isArray(d.activity), 'owner can read activity');
  assert.ok(d.attention.length <= 6 && d.activity.length <= 8);
});

test('storage page: a trial shows its trial plan storage, and a workspace limit does not change the plan figure', async () => {
  const row = async () => (await adm('GET', '/storage')).data.tenants.find((t) => t.slug === 'alpha');
  const before = await row();
  assert.ok(before, 'workspace listed');
  assert.equal(before.override_mb, undefined);
  assert.equal(before.plan_mb, before.quota_mb, 'plan figure matches the limit actually applied');
  assert.notEqual(before.plan_mb, null, 'a trial is not shown as unlimited when its trial plan has a limit');
  const put = await adm('PUT', `/storage/workspaces/${before.id}`, { storage_mb: 5120, reason: 'Test own limit' });
  assert.equal(put.status, 200, JSON.stringify(put.data));
  const after = await row();
  assert.equal(after.override_mb, 5120);
  assert.equal(after.quota_mb, 5120);
  assert.equal(after.plan_mb, before.plan_mb, 'the plan figure ignores the workspace limit');
});
