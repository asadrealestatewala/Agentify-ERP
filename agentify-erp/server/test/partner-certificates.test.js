// Partner certificates: issue only to paying workspaces, PDF + badges, public verification by unguessable code,
// validity follows the subscription, withdraw / reinstate, no private data on the public page.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-pc-'));
Object.assign(process.env, { ERP_DATA_DIR: dir, ERP_UPLOAD_DIR: path.join(dir, 'uploads'), ERP_DB: path.join(dir, 'legacy.db'), ERP_PLATFORM_DB: path.join(dir, 'platform.db'),
  ERP_BASE_DOMAIN: 'erp.test', ERP_DEMO: '0', ADMIN_EMAIL: 'owner@legacy.test', ADMIN_PASSWORD: 'Legacy@12345', LOGIN_LIMIT: '1000', SIGNUP_LIMIT: '1000', ERP_MAIL_QUIET: '1',
  ERP_SECRETS_KEY: 'test-secrets-key-0123456789', PLATFORM_ADMIN_EMAIL: 'Admin@Agentify.test', PLATFORM_ADMIN_PASSWORD: 'Console@12345', BILLING_PROVIDER: 'manual' });

const { createApp } = await import('../src/index.js');
const { platformDb, getTenantBySlug } = await import('../src/platform.js');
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
  const r = await call('erp.test', 'POST', '/api/platform/signup', { accept_terms: true, slug, company_name: `${slug} Realty`, admin_name: 'Owner', admin_email: `owner@${slug}.test`, admin_password: PW });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const host = `${slug}.erp.test`;
  const c = (await call(host, 'POST', '/api/auth/login', { identifier: `owner@${slug}.test`, password: PW })).cookie;
  const f = (m) => (u, b) => call(host, m, u, b, { cookie: c });
  return { host, get: f('GET'), post: f('POST') };
}

test('trial workspace cannot claim; paid one can, and gets PDF and badges', async () => {
  const w = await workspace('acme');
  let v = (await w.get('/api/billing/partner')).data;
  assert.equal(v.eligible, false); assert.equal(v.certificate, null);
  assert.equal((await w.post('/api/billing/partner', {})).status, 400);
  const { PLANS } = await import('../src/services/plans.js');
  const plan = Object.keys(PLANS)[0];
  platformDb().prepare("UPDATE tenants SET plan=?, subscription_status='active', current_period_end=? WHERE slug='acme'").run(plan, new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10));
  const r = await w.post('/api/billing/partner', { location: 'Lahore, Pakistan' });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const c = r.data.certificate;
  assert.match(c.cert_no, /^AGP-\d{4}-\d{5}$/); assert.match(c.code, /^[A-Z2-9]{8}$/);
  assert.equal((await w.post('/api/billing/partner', {})).data.certificate.code, c.code); // asking again returns the same one
  const pdf = await w.get('/api/billing/partner/certificate.pdf');
  assert.equal(pdf.status, 200); assert.equal(pdf.data.toString('latin1', 0, 5), '%PDF-');
  for (const kind of ['square', 'story', 'wide', 'seal']) {
    const s = await w.get(`/api/billing/partner/badge/${kind}.svg?theme=teal`);
    assert.equal(s.status, 200); assert.match(s.data.toString(), /<svg[\s\S]*Registered|REGISTERED/i);
  }
  assert.equal((await w.get('/api/billing/partner/badge/huge.svg')).status, 400);
});

test('public page shows only the certified facts and follows the subscription', async () => {
  const w = await workspace('bright');
  const { PLANS } = await import('../src/services/plans.js');
  platformDb().prepare("UPDATE tenants SET plan=?, subscription_status='active', current_period_end=? WHERE slug='bright'").run(Object.keys(PLANS)[0], new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10));
  const c = (await w.post('/api/billing/partner', {})).data.certificate;
  const pub = await call('erp.test', 'GET', `/api/verify/partner/${c.code.toLowerCase()}`);
  assert.equal(pub.status, 200); assert.equal(pub.data.valid, true); assert.equal(pub.data.name, 'bright Realty');
  assert.deepEqual(Object.keys(pub.data).sort(), ['cert_no', 'code', 'location', 'name', 'reason', 'since', 'since_month', 'state', 'valid']);
  assert.equal((await call('erp.test', 'GET', '/api/verify/partner/ZZZZZZZZ')).status, 404);
  const svg = await call('erp.test', 'GET', `/api/verify/partner/${c.code}/badge.svg`);
  assert.equal(svg.status, 200, JSON.stringify(svg.data.toString())); assert.match(svg.data.toString(), /REGISTERED/);
  // subscription ends -> not in force, badge goes grey, downloads stop
  platformDb().prepare("UPDATE tenants SET subscription_status='expired' WHERE slug='bright'").run();
  const lapsed = (await call('erp.test', 'GET', `/api/verify/partner/${c.code}`)).data;
  assert.equal(lapsed.valid, false); assert.equal(lapsed.state, 'lapsed');
  assert.match((await call('erp.test', 'GET', `/api/verify/partner/${c.code}/badge.svg`)).data.toString(), /NOT ACTIVE/);
  assert.equal((await w.get('/api/billing/partner/certificate.pdf')).status, 400);
});

test('console can withdraw and reinstate; self-serve can be switched off', async () => {
  const w = await workspace('crest');
  const { PLANS } = await import('../src/services/plans.js');
  platformDb().prepare("UPDATE tenants SET plan=?, subscription_status='active', current_period_end=? WHERE slug='crest'").run(Object.keys(PLANS)[0], new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10));
  const login = await call('erp.test', 'POST', '/api/platform/admin/login', { email: 'admin@agentify.test', password: 'Console@12345' });
  assert.equal(login.status, 200, JSON.stringify(login.data));
  const h = { cookie: login.cookie };
  const A = '/api/platform/admin/partner-certificates';
  const ov = (await call('erp.test', 'GET', A, null, h)).data;
  assert.ok(ov.waiting.some((x) => x.slug === 'crest'));
  const tid = getTenantBySlug('crest').id;
  const c = (await call('erp.test', 'POST', A, { tenant_id: tid, display_name: 'Crest Properties Ltd', location: 'Dubai' }, h)).data;
  assert.equal(c.display_name, 'Crest Properties Ltd');
  assert.equal((await call('erp.test', 'POST', `${A}/${c.id}/revoke`, { reason: '' }, h)).status, 400);
  const rv = (await call('erp.test', 'POST', `${A}/${c.id}/revoke`, { reason: 'Brand misuse' }, h)).data;
  assert.equal(rv.status, 'revoked');
  { const q = await call('erp.test', 'GET', `/api/verify/partner/${c.code}`); assert.equal(q.data.state, 'withdrawn', JSON.stringify(q.data)); }
  assert.equal((await call('erp.test', 'POST', `${A}/${c.id}/reinstate`, {}, h)).data.status, 'issued');
  assert.equal((await call('erp.test', 'GET', `${A}/${c.id}/certificate.pdf`, null, h)).status, 200);
  await call('erp.test', 'PUT', `${A}/settings`, { self_serve: false }, h);
  const d = await workspace('dune');
  platformDb().prepare("UPDATE tenants SET plan=?, subscription_status='active', current_period_end=? WHERE slug='dune'").run(Object.keys(PLANS)[0], new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10));
  assert.equal((await d.post('/api/billing/partner', {})).status, 400);
});
