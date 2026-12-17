// Weekly progress emails: counted from real records, off until the console switches it on, once per person per week,
// workspace switch-off and per-person signed stop link respected, console preview sends nothing to the workspace.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-digest-'));
Object.assign(process.env, { ERP_DATA_DIR: dir, ERP_UPLOAD_DIR: path.join(dir, 'uploads'), ERP_DB: path.join(dir, 'legacy.db'), ERP_PLATFORM_DB: path.join(dir, 'platform.db'),
  ERP_BASE_DOMAIN: 'erp.test', ERP_DEMO: '0', ADMIN_EMAIL: 'owner@legacy.test', ADMIN_PASSWORD: 'Legacy@12345', LOGIN_LIMIT: '1000', SIGNUP_LIMIT: '1000', ERP_MAIL_QUIET: '1',
  ERP_SECRETS_KEY: 'test-secrets-key-0123456789', PLATFORM_ADMIN_EMAIL: 'root@agentify.test', PLATFORM_ADMIN_PASSWORD: 'Console@12345', BILLING_PROVIDER: 'manual', NODE_ENV: 'test' });
for (const k of ['ERP_PLATFORM_ADMIN_TOKEN', 'RESEND_API_KEY']) delete process.env[k];

const { createApp } = await import('../src/index.js');
const P = await import('../src/platform.js');
const D = await import('../src/services/weeklyDigest.js');
const { outbox, layout } = await import('../src/services/mailer.js');
const db = await import('../src/db.js');
const { now, addDays, today } = await import('../src/util.js');

let server, port;
before(() => new Promise((res) => { server = createApp().listen(0, () => { port = server.address().port; res(); }); }));
after(async () => { server.close(); db.closeDbs(); });
const call = (method, url, body, cookie, host = 'erp.test', form = false) => new Promise((resolve, reject) => {
  const data = body ? (form ? body : JSON.stringify(body)) : null;
  const req = http.request({ host: '127.0.0.1', port, path: url, method, headers: { Host: host, 'Content-Type': form ? 'application/x-www-form-urlencoded' : 'application/json', 'X-Requested-With': 'ERP', ...(cookie ? { cookie } : {}), ...(data ? { 'Content-Length': Buffer.byteLength(data) } : {}) } }, (res) => {
    let t = ''; res.on('data', (c) => { t += c; });
    res.on('end', () => { let d; try { d = JSON.parse(t); } catch { d = t; } resolve({ status: res.statusCode, data: d, cookie: (res.headers['set-cookie'] || [])[0]?.split(';')[0] }); });
  });
  req.on('error', reject); if (data) req.write(data); req.end();
});

let t, agentId, idleId;
test('setup: a paid workspace with an active agent and an idle one', () => {
  const c = P.createTenant({ slug: 'oneworld', name: 'One World Test', adminName: 'Najaf Owner', adminEmail: 'boss@ow.test', adminPassword: 'Secret@123' });
  P.platformDb().prepare("UPDATE tenants SET subscription_status='active', timezone='Asia/Karachi' WHERE id=?").run(c.id);
  t = P.getTenant(c.id);
  P.withTenant(t, () => {
    const role = db.get("SELECT id FROM roles WHERE name='Sales Agent'").id;
    const ts = now();
    agentId = db.run('INSERT INTO users(name,email,password_hash,role_id,last_login,created_at) VALUES(?,?,?,?,?,?)', 'Ali Agent', 'ali@ow.test', 'x', role, ts, ts).lastInsertRowid;
    idleId = db.run('INSERT INTO users(name,email,password_hash,role_id,created_at) VALUES(?,?,?,?,?)', 'Sara Idle', 'sara@ow.test', 'x', role, ts).lastInsertRowid;
    for (let i = 0; i < 3; i++) db.run('INSERT INTO contacts(full_name,agent_id,created_by,created_at) VALUES(?,?,?,?)', `Lead ${i}`, agentId, agentId, ts);
    db.run('INSERT INTO contacts(full_name,agent_id,created_by,followup_date,created_at) VALUES(?,?,?,?,?)', 'Late Client', agentId, agentId, addDays(today(), -2), ts);
    db.run('INSERT INTO contacts(full_name,agent_id,created_by,is_demo,created_at) VALUES(?,?,?,1,?)', 'Demo lead', agentId, agentId, ts);
    db.run("INSERT INTO activities(user_id,user_name,action,created_at) VALUES(?,?,'Follow-up completed',?)", agentId, 'Ali Agent', ts);
  });
});

test('the numbers come only from records: demo rows skipped, idle people named', () => {
  const d = D.buildDigest(t, { on: addDays(today(), 1) });
  const ali = d.week.people.find((p) => p.id === agentId);
  assert.equal(ali.week.leads, 4);
  assert.equal(ali.week.followups, 1);
  assert.equal(ali.week.overdue, 1);
  const sara = d.week.people.find((p) => p.id === idleId);
  assert.equal(sara.never_signed_in, true);
  assert.ok(d.week.away.some((a) => a.name === 'Sara Idle' && a.never));
  assert.equal(d.managers.length, 1, 'the workspace Super Admin is the manager');
  assert.equal(d.managers[0].to, 'boss@ow.test');
  assert.match(d.managers[0].html, /Ali Agent/);
  assert.match(d.managers[0].html, /#0e7c6b/i, 'brand teal');
  assert.match(d.managers[0].text, /Not signed in this week: .*Sara Idle \(never\)/);
  const saraMail = d.agents.find((a) => a.user_id === idleId);
  assert.match(saraMail.subject, /leads are waiting/);
  assert.match(saraMail.text, /not signed in yet/);
  assert.match(d.agents.find((a) => a.user_id === agentId).text, /Late Client \(overdue\)/);
});

test('table cells are escaped in the email layout', () => {
  const { html, text } = layout({ brand: 'platform', heading: 'x', table: { head: ['Name'], rows: [['<b>bad</b>']] } });
  assert.ok(!html.includes('<b>bad</b>'));
  assert.match(text, /<b>bad<\/b>/);
});

test('due only when switched on, on the chosen local weekday and hour, and for listed workspaces', () => {
  const mondayPk10 = Date.parse('2026-12-21T05:00:00Z'); // Monday 10:00 in Karachi
  const base = { ...D.DIGEST_DEFAULTS, enabled: true };
  assert.equal(D.isDue({ tenant: t, config: { ...base, enabled: false }, nowMs: mondayPk10 }), false);
  assert.equal(D.isDue({ tenant: t, config: base, nowMs: mondayPk10 }), true);
  assert.equal(D.isDue({ tenant: t, config: base, nowMs: Date.parse('2026-12-21T02:00:00Z') }), false, '07:00 is before the hour');
  assert.equal(D.isDue({ tenant: t, config: { ...base, weekday: 2 }, nowMs: mondayPk10 }), false);
  assert.equal(D.isDue({ tenant: t, config: { ...base, only: [t.id + 99] }, nowMs: mondayPk10 }), false);
  assert.equal(D.isDue({ tenant: t, config: { ...base, only: [t.id] }, nowMs: mondayPk10 }), true);
  assert.equal(D.isDue({ tenant: { ...t, email_prefs: '{"weekly_digest":false}' }, config: base, nowMs: mondayPk10 }), false, 'workspace switched it off');
  assert.equal(D.isDue({ tenant: { ...t, subscription_status: 'expired' }, config: base, nowMs: mondayPk10 }), false);
});

test('the runner sends once per person per week and respects the stop link', async () => {
  const mondayPk10 = Date.parse('2026-12-21T05:00:00Z');
  assert.equal((await D.runWeeklyDigest({ nowMs: mondayPk10 })).sent, 0, 'off by default');
  D.saveDigestConfig({ enabled: true, only: String(t.id) }, 'test');
  const off = D.digestOffToken(t.id, idleId);
  const page = await call('GET', `/api/unsubscribe/weekly/${off}`, null, null, 'oneworld.erp.test');
  assert.equal(page.status, 200);
  assert.equal((await call('GET', `/api/unsubscribe/weekly/${D.digestOffToken(t.id + 5, idleId)}`, null, null, 'oneworld.erp.test')).status, 400, 'token for another workspace');
  assert.equal((await call('POST', `/api/unsubscribe/weekly/${off}`, 'x=1', null, 'oneworld.erp.test', true)).status, 200);
  outbox.length = 0;
  const r1 = await D.runWeeklyDigest({ nowMs: mondayPk10 });
  assert.equal(r1.sent, 2, 'boss + Ali; Sara stopped hers');
  assert.deepEqual(outbox.map((m) => m.to).sort(), ['ali@ow.test', 'boss@ow.test']);
  assert.equal((await D.runWeeklyDigest({ nowMs: mondayPk10 + 3600e3 })).sent, 0, 'not twice in a week');
});

test('console: settings and preview; send-to-me goes only to the operator', async () => {
  const root = (await call('POST', '/api/platform/admin/login', { email: 'root@agentify.test', password: 'Console@12345' })).cookie;
  const cfg = await call('PUT', '/api/platform/admin/email/digest', { weekday: 1, hour: 9, only: `${t.id}` }, root);
  assert.equal(cfg.status, 200, JSON.stringify(cfg.data));
  assert.deepEqual(cfg.data.only, [t.id]);
  assert.equal((await call('PUT', '/api/platform/admin/email/digest', { hour: 3 }, root)).status, 400);
  const pv = await call('GET', `/api/platform/admin/email/digest/preview/${t.id}`, null, root);
  assert.equal(pv.status, 200);
  assert.equal(pv.data.week.staff, 3);
  outbox.length = 0;
  const s = await call('POST', `/api/platform/admin/email/digest/preview/${t.id}/send-to-me`, {}, root);
  assert.equal(s.status, 200, JSON.stringify(s.data));
  assert.equal(outbox.length, 1);
  assert.equal(outbox[0].to, 'root@agentify.test');
});

test('release seed switches it on only for One World (62, oneworld), once, and never over a saved config', () => {
  // this test workspace is not One World: nothing changes, and the seed is spent
  const before = D.digestConfig();
  assert.equal(D.seedDigestDefault(), false);
  assert.deepEqual(D.digestConfig(), before);
  assert.equal(D.seedDigestDefault(), false, 'runs once');
});
