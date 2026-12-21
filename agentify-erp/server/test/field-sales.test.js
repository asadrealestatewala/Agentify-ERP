// Console > Field sales: agents log visits and claim workspaces, managers confirm, commission comes only from paid invoices.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-field-sales-'));
Object.assign(process.env, { ERP_DATA_DIR: dir, ERP_UPLOAD_DIR: path.join(dir, 'uploads'), ERP_DB: path.join(dir, 'legacy.db'), ERP_PLATFORM_DB: path.join(dir, 'platform.db'),
  ERP_BASE_DOMAIN: 'erp.test', ERP_DEMO: '0', ADMIN_EMAIL: 'owner@legacy.test', ADMIN_PASSWORD: 'Legacy@12345', LOGIN_LIMIT: '1000', SIGNUP_LIMIT: '1000', ERP_MAIL_QUIET: '1',
  ERP_SECRETS_KEY: 'test-secrets-key-0123456789', PLATFORM_ADMIN_EMAIL: 'root@agentify.test', PLATFORM_ADMIN_PASSWORD: 'Console@12345', BILLING_PROVIDER: 'manual', NODE_ENV: 'test' });
for (const k of ['ERP_PLATFORM_ADMIN_TOKEN', 'RESEND_API_KEY']) delete process.env[k];

const { createApp } = await import('../src/index.js');
const { createTenant, platformDb, getTenantBySlug } = await import('../src/platform.js');
const { ROLES } = await import('../src/services/platformAccess.js');
const { switchLadder } = await import('../src/services/plansStore.js');
let server, port;
before(() => new Promise((res) => { server = createApp().listen(0, () => { port = server.address().port; res(); }); }));
after(async () => { server.close(); (await import('../src/db.js')).closeDbs(); });
const call = (method, url, body, cookie) => new Promise((resolve, reject) => {
  const data = body ? JSON.stringify(body) : null;
  const req = http.request({ host: '127.0.0.1', port, path: `/api/platform/admin${url}`, method, headers: { Host: 'erp.test', 'Content-Type': 'application/json', 'X-Requested-With': 'ERP', ...(cookie ? { cookie } : {}), ...(data ? { 'Content-Length': Buffer.byteLength(data) } : {}) } }, (res) => {
    let t = ''; res.on('data', (c) => { t += c; });
    res.on('end', () => { let d; try { d = JSON.parse(t); } catch { d = t; } resolve({ status: res.statusCode, data: d, cookie: (res.headers['set-cookie'] || [])[0]?.split(';')[0] }); });
  });
  req.on('error', reject); if (data) req.write(data); req.end();
});
const pay = (tid, amount, days, ref, start = '2026-12-01') => {
  const end = new Date(Date.parse(start) + days * 86_400_000).toISOString().slice(0, 10);
  return platformDb().prepare("INSERT INTO invoices(tenant_id,provider_invoice_id,amount,currency,status,period_start,period_end,plan) VALUES(?,?,?,'PKR','paid',?,?,?)").run(tid, ref, amount, start, end, 'lad_agency_pro').lastInsertRowid;
};
const lines = (d, kind) => d.commissions.filter((c) => c.kind === kind);

let root, sales, deploy, salesId, deployId, tid, tid2;
test('field roles see only field sales', async () => {
  switchLadder(true, 'test');
  assert.deepEqual(ROLES.field_sales_agent.perms, ['fieldsales.own']);
  assert.deepEqual(ROLES.deployment_agent.perms, ['fieldsales.own']);
  assert.ok(!ROLES.onboarding_support_manager.perms.includes('fieldsales.manage'), 'commission is money: not for the onboarding role');
  root = (await call('POST', '/login', { email: 'root@agentify.test', password: 'Console@12345' })).cookie;
  for (const [email, role] of [['amna@agentify.test', 'field_sales_agent'], ['bilal@agentify.test', 'deployment_agent']]) {
    const add = await call('POST', '/admins', { email, name: email.split('@')[0], role, password: 'Meadow#Lark2026' }, root);
    assert.equal(add.status, 201, JSON.stringify(add.data));
  }
  sales = (await call('POST', '/login', { email: 'amna@agentify.test', password: 'Meadow#Lark2026' })).cookie;
  deploy = (await call('POST', '/login', { email: 'bilal@agentify.test', password: 'Meadow#Lark2026' })).cookie;
  const me = (await call('GET', '/field-sales/me', null, sales)).data;
  salesId = me.me.id;
  assert.equal(me.me.slot, 'sales');
  deployId = me.partners.find((p) => p.slot === 'deploy').id;
  assert.equal((await call('GET', '/field-sales/team', null, sales)).status, 403);
  assert.equal((await call('GET', '/workspaces', null, sales)).status, 403, 'no access to the workspace list');
  const pro = me.pay_table.find((p) => p.plan === 'lad_agency_pro');
  assert.deepEqual([pro.price, pro.sales_first, pro.sales_monthly, pro.sales_total, pro.deploy_golive, pro.deploy_total], [18000, 9000, 1800, 18000, 4500, 9000]);
});

test('a visit with the workspace address claims it; commission waits for the manager and a paid invoice', async () => {
  createTenant({ slug: 'skyline', name: 'Skyline Estates', adminName: 'O', adminEmail: 'o@skyline.test', adminPassword: 'Secret@123' });
  tid = getTenantBySlug('skyline').id;
  assert.equal((await call('POST', '/field-sales/visits', { office: 'Skyline', workspace: 'nosuch' }, sales)).status, 400);
  const v = await call('POST', '/field-sales/visits', { office: 'Skyline Estates', area: 'Bahria Phase 7', outcome: 'trial', partner_id: deployId, workspace: 'skyline.erp.test', next_follow_up: '2026-12-24' }, sales);
  assert.equal(v.status, 201, JSON.stringify(v.data));
  assert.equal(v.data.claim.status, 'claimed');
  pay(tid, 18000, 30, 'INV-1');
  let me = (await call('GET', '/field-sales/me', null, sales)).data;
  assert.equal(me.commissions.length, 0, 'nothing before a manager confirms');
  assert.equal(me.workspaces[0].status, 'claimed');
  assert.ok((await call('GET', '/field-sales/me', null, deploy)).data.visits.some((x) => x.office === 'Skyline Estates'), 'the partner sees the shared visit');

  const ok = await call('POST', `/field-sales/attributions/${tid}/confirm`, {}, root);
  assert.equal(ok.status, 200);
  me = (await call('GET', '/field-sales/me', null, sales)).data;
  assert.deepEqual(lines(me, 'first').map((c) => c.amount), [9000]);

  assert.equal((await call('POST', `/field-sales/workspaces/${tid}/go-live`, {}, sales)).status, 403, 'only the deployment agent marks go-live');
  assert.equal((await call('POST', `/field-sales/workspaces/${tid}/go-live`, { note: 'staff signed in' }, deploy)).status, 200);
  const d = (await call('GET', '/field-sales/me', null, deploy)).data;
  assert.deepEqual(d.commissions.map((c) => [c.kind, c.amount]), [['golive', 4500]]);
  assert.ok(!d.commissions.some((c) => c.agent_id === salesId), 'agents see only their own lines');
});

test('monthly payments, retention at month 3, and the sales cap', async () => {
  pay(tid, 18000, 30, 'INV-2', '2026-12-31'); pay(tid, 18000, 30, 'INV-3', '2027-01-30');
  for (let i = 4; i <= 8; i += 1) pay(tid, 18000, 30, `INV-${i}`, `2027-0${i - 2}-01`);
  const s = (await call('GET', '/field-sales/me', null, sales)).data;
  assert.deepEqual(lines(s, 'monthly').map((c) => c.month_no).sort((a, b) => a - b), [2, 3, 4, 5, 6], 'months 2 to 6 only');
  assert.equal(s.commissions.reduce((n, c) => n + c.amount, 0), 18000);
  const d = (await call('GET', '/field-sales/me', null, deploy)).data;
  assert.deepEqual(lines(d, 'retention').map((c) => c.amount), [4500]);
  // running it again adds nothing
  assert.equal((await call('GET', '/field-sales/me', null, sales)).data.commissions.length, s.commissions.length);
});

test('a yearly upfront payment pays the bonus at once; a refund takes it back', async () => {
  createTenant({ slug: 'meadow', name: 'Meadow Homes', adminName: 'O', adminEmail: 'o@meadow.test', adminPassword: 'Secret@123' });
  tid2 = getTenantBySlug('meadow').id;
  const a = await call('POST', '/field-sales/attributions', { workspace: 'meadow', sales_agent_id: salesId, deploy_agent_id: deployId }, root);
  assert.equal(a.status, 200, JSON.stringify(a.data));
  const inv = pay(tid2, 194400, 365, 'INV-Y1');
  let s = (await call('GET', '/field-sales/me', null, sales)).data;
  const mine = s.commissions.filter((c) => c.tenant_id === tid2);
  assert.equal(mine.reduce((n, c) => n + c.amount, 0), 8100 + 5 * 1620 + 8100, '50% + 5 x 10% + 50% yearly bonus of 16,200');
  platformDb().prepare("INSERT INTO refunds(tenant_id,invoice_id,amount,currency,reason) VALUES(?,?,?,?,?)").run(tid2, inv, 194400, 'PKR', 'changed mind');
  s = (await call('GET', '/field-sales/me', null, sales)).data;
  assert.ok(s.commissions.filter((c) => c.tenant_id === tid2).every((c) => c.status === 'reversed'));
});

test('payday is the 5th of the next month once the 14-day refund window has closed', async () => {
  const { payoutDate } = await import('../src/services/fieldSales.js');
  assert.equal(payoutDate('2026-12-10 10:00:00'), '2027-01-05');
  assert.equal(payoutDate('2026-12-22 09:00:00'), '2027-01-05', 'window closes on 5 Jan: same payday');
  assert.equal(payoutDate('2026-12-25 18:00:00'), '2027-02-05', 'still refundable on 5 Jan: waits a month');
  assert.equal(payoutDate('2026-12-01'), '2027-01-05');
  const team = (await call('GET', '/field-sales/team', null, root)).data;
  const held = team.commissions.filter((c) => c.status === 'pending' && c.agent_id === salesId);
  assert.ok(held.length && held.every((c) => c.payout_on > new Date().toISOString().slice(0, 10) && !c.due), 'invoices paid today are held');
  const r = await call('POST', '/field-sales/commissions/pay', { ids: held.map((c) => c.id), payout_ref: 'too early' }, root);
  assert.deepEqual([r.data.paid, r.data.held], [0, held.length], 'cannot pay inside the refund window');
  assert.ok(Object.keys((await call('GET', '/field-sales/me', null, sales)).data.totals.held).length);
});

test('managers approve, pay and adjust; rates change the table', async () => {
  // move the payday into the past, as if the 5th has come
  platformDb().prepare("UPDATE field_commissions SET payout_on='2026-12-05' WHERE agent_id=?").run(salesId);
  const team = (await call('GET', '/field-sales/team', null, root)).data;
  const pending = team.commissions.filter((c) => c.status === 'pending' && c.agent_id === salesId && c.due).map((c) => c.id);
  assert.ok(pending.length > 0);
  assert.equal((await call('POST', '/field-sales/commissions/pay', { ids: pending }, root)).status, 400, 'a payout reference is required');
  assert.equal((await call('POST', '/field-sales/commissions/pay', { ids: pending, payout_ref: 'Payroll Jan 2027' }, root)).data.paid, pending.length);
  const adj = await call('POST', '/field-sales/commissions/adjust', { agent_id: salesId, amount: 5000, note: '6 clients bonus' }, root);
  assert.equal(adj.status, 201);
  assert.equal((await call('POST', '/field-sales/commissions/adjust', { agent_id: salesId, amount: 5000, note: 'x' }, sales)).status, 403);
  const r = await call('PUT', '/field-sales/rules', { sales_first_pct: 40 }, root);
  assert.equal(r.data.pay_table.find((p) => p.plan === 'lad_agency_pro').sales_first, 7200);
  assert.equal((await call('PUT', '/field-sales/rules', { sales_first_pct: 900 }, root)).status, 400);
});
