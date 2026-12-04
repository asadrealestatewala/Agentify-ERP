// One sign-in on the main address: email + password (or Google) finds the workspaces, signs straight in to one or
// offers a picker, never lists closed workspaces, and answers a wrong email and a wrong password the same way.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import bcrypt from 'bcryptjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-mainsignin-'));
Object.assign(process.env, { ERP_DATA_DIR: dir, ERP_UPLOAD_DIR: path.join(dir, 'uploads'), ERP_DB: path.join(dir, 'legacy.db'), ERP_PLATFORM_DB: path.join(dir, 'platform.db'),
  ERP_BASE_DOMAIN: 'erp.test', ERP_DEMO: '0', ADMIN_EMAIL: 'owner@legacy.test', ADMIN_PASSWORD: 'Legacy@12345', LOGIN_LIMIT: '1000', SIGNUP_LIMIT: '1000', ERP_MAIL_QUIET: '1' });
delete process.env.RESEND_API_KEY;

const { createApp } = await import('../src/index.js');
const { platformDb, getTenantBySlug, withTenant, setTenantStatus } = await import('../src/platform.js');
const { run, get } = await import('../src/db.js');
const oauth = await import('../src/services/oauthApps.js');
const { outbox } = await import('../src/services/mailer.js');
const realFetch = globalThis.fetch;
let googleUser = { email: 'mehreen@meru.test', email_verified: true, name: 'Mehreen' };
let server, port;
before(() => new Promise((res) => {
  globalThis.fetch = async (url, opts = {}) => {
    const u = String(url);
    if (u.includes('127.0.0.1')) return realFetch(url, opts);
    const J = (o) => new Response(JSON.stringify(o), { status: 200, headers: { 'Content-Type': 'application/json' } });
    if (u.startsWith('https://oauth2.googleapis.com/token')) return J({ access_token: 'g-access', expires_in: 3600 });
    if (u.startsWith('https://openidconnect.googleapis.com')) return J(googleUser);
    return new Response('{}', { status: 404 });
  };
  server = createApp().listen(0, () => { port = server.address().port; res(); });
}).then(() => seed()));
after(async () => { globalThis.fetch = realFetch; server.close(); (await import('../src/db.js')).closeDbs(); });

const call = (host, method, url, body, headers = {}) => new Promise((resolve, reject) => {
  const data = body ? JSON.stringify(body) : null;
  const req = http.request({ host: '127.0.0.1', port, path: url, method, headers: { Host: host, 'Content-Type': 'application/json', 'X-Requested-With': 'ERP', ...headers, ...(data ? { 'Content-Length': Buffer.byteLength(data) } : {}) } }, (res) => {
    let t = ''; res.on('data', (c) => { t += c; });
    res.on('end', () => { let d; try { d = JSON.parse(t); } catch { d = t; } resolve({ status: res.statusCode, data: d, location: res.headers.location, cookie: (res.headers['set-cookie'] || [])[0]?.split(';')[0] }); });
  });
  req.on('error', reject); if (data) req.write(data); req.end();
});
const MAIN = 'erp.test';
const PW = 'Tenant@12345';
const signup = async (slug, company, email) => {
  const r = await call(MAIN, 'POST', '/api/platform/signup', { accept_terms: true, slug, company_name: company, admin_name: 'Owner', admin_email: email, admin_password: PW });
  assert.equal(r.status, 201, JSON.stringify(r.data));
};
/** Adds a staff account for `email` (Admin role) to an existing workspace. */
const addStaff = (slug, email, password = PW, extra = {}) => withTenant(getTenantBySlug(slug), () => {
  const role = get("SELECT id FROM roles WHERE portal=0 ORDER BY id LIMIT 1");
  run("INSERT INTO users(name,email,password_hash,role_id,active,must_change_password,created_at) VALUES(?,?,?,?,1,?,datetime('now'))", 'Mehreen', email, bcrypt.hashSync(password, 10), role.id, extra.must_change ? 1 : 0);
});
const exchange = (url) => { const u = new URL(url); return call(u.host, 'POST', '/api/auth/sso/exchange', { code: u.searchParams.get('sso') }); };

async function seed() {
  await signup('meru', 'Meru Estates', 'mehreen@meru.test');
  await signup('acme', 'Acme Realty', 'amir@acme.test');
  await signup('oldco', 'Old Co', 'old@oldco.test');
  // the same person also works at Acme, and owned a workspace that was later cancelled
  addStaff('acme', 'mehreen@meru.test');
  platformDb().prepare("UPDATE tenants SET owner_email='mehreen@meru.test' WHERE slug='oldco'").run();
  setTenantStatus(getTenantBySlug('oldco').id, 'cancelled');
}

test('a wrong email and a wrong password get the same answer', async () => {
  const a = await call(MAIN, 'POST', '/api/platform/sign-in', { email: 'nobody@x.test', password: PW });
  const b = await call(MAIN, 'POST', '/api/platform/sign-in', { email: 'amir@acme.test', password: 'Wrong@12345' });
  assert.equal(a.status, 401); assert.equal(b.status, 401);
  assert.equal(a.data.error, b.data.error);
  assert.ok(!JSON.stringify(a.data).includes('acme'));
});

test('one workspace: straight in, and the hand-over code opens a session there once', async () => {
  const r = await call(MAIN, 'POST', '/api/platform/sign-in', { email: 'AMIR@acme.test ', password: PW });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.workspaces.length, 1);
  assert.match(r.data.enter_url, /^https:\/\/acme\.erp\.test\/login\?sso=/);
  const s = await exchange(r.data.enter_url);
  assert.equal(s.status, 200, JSON.stringify(s.data)); assert.equal(s.data.email, 'amir@acme.test'); assert.ok(s.cookie);
  assert.equal((await exchange(r.data.enter_url)).status, 401, 'the code works once');
});

test('several workspaces: a picker, closed ones only counted, and the choice signs in to that one', async () => {
  const r = await call(MAIN, 'POST', '/api/platform/sign-in', { email: 'mehreen@meru.test', password: PW });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.enter_url, undefined);
  assert.deepEqual(r.data.workspaces.map((w) => w.slug), ['acme', 'meru']);
  assert.equal(r.data.closed, 1);
  assert.ok(!r.data.workspaces.some((w) => w.slug === 'oldco'));
  const acme = r.data.workspaces.find((w) => w.slug === 'acme');
  assert.equal(acme.address, 'acme.erp.test'); assert.equal(acme.user_name, 'Mehreen');
  const c = await call(MAIN, 'POST', '/api/platform/sign-in/choose', { pick_token: r.data.pick_token, workspace_id: acme.id });
  assert.equal(c.status, 200);
  const s = await exchange(c.data.enter_url);
  assert.equal(s.status, 200); assert.equal(new URL(c.data.enter_url).host, 'acme.erp.test');
  // a workspace that is not in the token cannot be opened with it, and neither can a forged token
  const other = getTenantBySlug('oldco').id;
  assert.equal((await call(MAIN, 'POST', '/api/platform/sign-in/choose', { pick_token: r.data.pick_token, workspace_id: other })).status, 401);
  assert.equal((await call(MAIN, 'POST', '/api/platform/sign-in/choose', { pick_token: r.data.pick_token.slice(0, -3) + 'abc', workspace_id: acme.id })).status, 401);
});

test('a workspace suspended after the picker was shown can no longer be entered', async () => {
  const r = await call(MAIN, 'POST', '/api/platform/sign-in', { email: 'mehreen@meru.test', password: PW });
  const meru = getTenantBySlug('meru');
  setTenantStatus(meru.id, 'suspended');
  try {
    assert.equal((await call(MAIN, 'POST', '/api/platform/sign-in/choose', { pick_token: r.data.pick_token, workspace_id: meru.id })).status, 401);
    const again = await call(MAIN, 'POST', '/api/platform/sign-in', { email: 'mehreen@meru.test', password: PW });
    assert.deepEqual(again.data.workspaces.map((w) => w.slug), ['acme']);
    assert.ok(again.data.enter_url, 'only one open workspace left: straight in');
  } finally { setTenantStatus(meru.id, 'active'); }
});

test('a temporary password still has to be changed on the workspace after the hand-over', async () => {
  await signup('tempco', 'Temp Co', 'boss@temp.test');
  addStaff('tempco', 'new.agent@temp.test', 'Temp@123456', { must_change: true });
  const r = await call(MAIN, 'POST', '/api/platform/sign-in', { email: 'new.agent@temp.test', password: 'Temp@123456' });
  assert.equal(r.status, 200);
  const s = await exchange(r.data.enter_url);
  assert.equal(s.status, 200); assert.equal(s.data.must_change_password, true); assert.ok(s.data.change_token); assert.ok(!s.cookie);
});

test('the main sign-in only answers on the main address', async () => {
  assert.equal((await call('acme.erp.test', 'POST', '/api/platform/sign-in', { email: 'amir@acme.test', password: PW })).status, 404);
});

test('Continue with Google finds the workspaces of the verified email; unknown emails get a clear message', async () => {
  oauth.saveAppCreds('google', { client_id: 'cid.apps.googleusercontent.com', client_secret: 'csecret' }, 'tester');
  const start = await call(MAIN, 'GET', '/api/platform/oauth/google/sign-in');
  assert.equal(start.status, 303);
  const state = new URL(start.location).searchParams.get('state');
  assert.equal(oauth.readState(state).purpose, 'find');
  const cb = await call(MAIN, 'GET', `/api/platform/oauth/google/callback?code=x&state=${state}`);
  const back = new URL(cb.location);
  assert.equal(back.pathname, '/login');
  const p = await call(MAIN, 'POST', '/api/platform/sign-in/pick', { pick_token: back.searchParams.get('pick') });
  assert.deepEqual(p.data.workspaces.map((w) => w.slug), ['acme', 'meru']);
  const c = await call(MAIN, 'POST', '/api/platform/sign-in/choose', { pick_token: p.data.pick_token, workspace_id: p.data.workspaces[1].id });
  const s = await exchange(c.data.enter_url);
  assert.equal(s.status, 200); assert.equal(s.data.email, 'mehreen@meru.test');
  googleUser = { email: 'stranger@x.test', email_verified: true };
  const st2 = new URL((await call(MAIN, 'GET', '/api/platform/oauth/google/sign-in')).location).searchParams.get('state');
  const cb2 = new URL((await call(MAIN, 'GET', `/api/platform/oauth/google/callback?code=x&state=${st2}`)).location);
  assert.equal(cb2.searchParams.get('google_error'), 'no_account');
});

test('"email me my workspaces" also lists workspaces joined as staff, never closed ones', async () => {
  const before = outbox.length;
  const r = await call(MAIN, 'POST', '/api/platform/find-workspace', { email: 'mehreen@meru.test' });
  assert.equal(r.status, 200);
  const m = outbox.slice(before).find((x) => x.to === 'mehreen@meru.test');
  assert.ok(m); assert.match(m.text, /meru\.erp\.test/); assert.match(m.text, /acme\.erp\.test/); assert.doesNotMatch(m.text, /oldco/);
});
