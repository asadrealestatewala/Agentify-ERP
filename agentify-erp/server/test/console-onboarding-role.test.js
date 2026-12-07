// Onboarding & Support Manager console role: runs workspaces and support, never sees money, never deletes workspaces.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-onb-role-'));
Object.assign(process.env, { ERP_DATA_DIR: dir, ERP_UPLOAD_DIR: path.join(dir, 'uploads'), ERP_DB: path.join(dir, 'legacy.db'), ERP_PLATFORM_DB: path.join(dir, 'platform.db'),
  ERP_BASE_DOMAIN: 'erp.test', ERP_DEMO: '0', ADMIN_EMAIL: 'owner@legacy.test', ADMIN_PASSWORD: 'Legacy@12345', LOGIN_LIMIT: '1000', SIGNUP_LIMIT: '1000', ERP_MAIL_QUIET: '1',
  ERP_SECRETS_KEY: 'test-secrets-key-0123456789', PLATFORM_ADMIN_EMAIL: 'root@agentify.test', PLATFORM_ADMIN_PASSWORD: 'Console@12345', BILLING_PROVIDER: 'manual', NODE_ENV: 'test' });
for (const k of ['ERP_PLATFORM_ADMIN_TOKEN', 'RESEND_API_KEY']) delete process.env[k];

const { createApp } = await import('../src/index.js');
const { createTenant, platformDb, getTenantBySlug } = await import('../src/platform.js');
const { ROLES } = await import('../src/services/platformAccess.js');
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

let root, onb, tid;
test('the role exists with no finance, no workspace delete and no console-user management', async () => {
  const p = ROLES.onboarding_support_manager.perms;
  assert.equal(ROLES.onboarding_support_manager.label, 'Onboarding & Support Manager');
  for (const has of ['workspaces.view', 'workspaces.create', 'workspaces.edit', 'workspaces.suspend', 'workspaces.support', 'trials.manage', 'support.manage', 'bookings.view', 'bookings.deliver', 'content.manage', 'system.manage']) assert.ok(p.includes(has), has);
  for (const not of ['finance.view', 'billing.view', 'billing.manage', 'billing.configure', 'workspaces.delete', 'admins.manage', 'mailbox.manage']) assert.ok(!p.includes(not), not);
  for (const [k, r] of Object.entries(ROLES)) assert.equal(r.perms.includes('workspaces.delete'), ['platform_owner', 'super_admin'].includes(k), `only top roles delete: ${k}`);

  root = (await call('POST', '/login', { email: 'root@agentify.test', password: 'Console@12345' })).cookie;
  const add = await call('POST', '/admins', { email: 'onboard@agentify.test', name: 'Onboarding', role: 'onboarding_support_manager', password: 'Meadow#Lark2026' }, root);
  assert.equal(add.status, 201, JSON.stringify(add.data));
  onb = (await call('POST', '/login', { email: 'onboard@agentify.test', password: 'Meadow#Lark2026' })).cookie;
  const me = (await call('GET', '/me', null, onb)).data;
  assert.equal(me.role, 'onboarding_support_manager');
  assert.ok(!me.permissions.includes('billing.view'));
  assert.equal((await call('POST', '/admins', { email: 'x@agentify.test', role: 'super_admin', password: 'Meadow#Lark2026' }, onb)).status, 403, 'cannot raise anyone, itself included');
});

test('manages workspaces and support, sees no amounts anywhere', async () => {
  createTenant({ slug: 'paidco', name: 'Paid Co', adminName: 'O', adminEmail: 'o@paidco.test', adminPassword: 'Secret@123' });
  tid = getTenantBySlug('paidco').id;
  platformDb().prepare('UPDATE tenants SET price_amount=18000, price_currency=? WHERE id=?').run('PKR', tid);
  platformDb().prepare("INSERT INTO invoices(tenant_id,provider_invoice_id,amount,currency,status) VALUES(?,?,?,?,?)").run(tid, 'INV-SECRET-1', 18000, 'PKR', 'paid');
  platformDb().prepare("INSERT INTO payment_submissions(tenant_id,plan,interval,method,amount,currency,reference,submitted_by,status) VALUES(?,?,?,?,?,?,?,?,?)").run(tid, 'growth', 'month', 'bank', 18000, 'PKR', 'PAY-SECRET-1', 'o@paidco.test', 'pending');

  const full = (await call('GET', `/workspaces/${tid}`, null, root)).data;
  assert.equal(full.price.amount, 18000); assert.equal(full.invoices.length, 1, 'Super Admin still sees money');

  const d = await call('GET', `/workspaces/${tid}`, null, onb);
  assert.equal(d.status, 200);
  assert.equal(d.data.price, null); assert.equal(d.data.money_hidden, true);
  assert.deepEqual([d.data.invoices, d.data.payments, d.data.refunds], [[], [], []]);
  assert.ok(d.data.users.length >= 1, 'users and setup are visible');
  const body = JSON.stringify(d.data);
  for (const secret of ['18000', 'INV-SECRET-1', 'PAY-SECRET-1']) assert.ok(!body.includes(secret), `no ${secret} in workspace details`);
  const list = JSON.stringify((await call('GET', '/workspaces', null, onb)).data);
  assert.ok(!list.includes('18000'), 'no prices in the workspace list');
  assert.equal((await call('GET', '/search?q=SECRET', null, onb)).data.length, 0, 'search finds no invoices or payments');
  assert.equal((await call('GET', '/search?q=SECRET', null, root)).data.length, 2);
  const alerts = (await call('GET', '/notifications', null, onb)).data.items;
  assert.ok(!alerts.some((n) => n.kind === 'approval'), 'no "payment to confirm" alerts');
  const ov = (await call('GET', '/overview', null, onb)).data;
  assert.equal(ov.mrr, null); assert.deepEqual(ov.revenue_30d, []);

  for (const url of ['/transactions', '/finance', '/profit', '/plans', '/service-billing', '/subscriptions/history', '/payments/1/proof', '/ai/usage', '/reconciliation', '/storage']) {
    assert.equal((await call('GET', url, null, onb)).status, 403, url);
  }
  assert.equal((await call('POST', `/workspaces/${tid}/payments`, { plan: 'growth', interval: 'month', method: 'bank', amount: 1, currency: 'PKR' }, onb)).status, 403);

  // onboarding and support work
  assert.equal((await call('PATCH', `/workspaces/${tid}`, { owner_name: 'Najaf' }, onb)).status, 200);
  assert.equal((await call('GET', '/support/tickets', null, onb)).status, 200);
  const fresh = await call('POST', '/workspaces', { slug: 'newco', company_name: 'New Co', admin_name: 'N', admin_email: 'n@newco.test', admin_password: 'Secret@1234', trial_days: 7 }, onb);
  assert.equal(fresh.status, 201, JSON.stringify(fresh.data));
});

test('can close and reopen a workspace and set up a new one, but only Super Admin deletes', async () => {
  assert.equal((await call('POST', `/workspaces/${tid}/status`, { status: 'cancelled', reason: 'Owner closed the account' }, onb)).status, 200);
  for (const [url, b] of [[`/workspaces/${tid}/delete-data`, { confirm_slug: 'paidco', reason: 'Customer request', owner_request: true }],
    ['/workspaces/delete-data-bulk', { ids: [tid], reason: 'Cleanup', owner_request: true, confirm: 'DELETE' }], ['/workspaces/remove-records', { ids: [tid], reason: 'Cleanup', confirm: 'REMOVE' }]]) {
    assert.equal((await call('POST', url, b, onb)).status, 403, url);
  }
  assert.equal(getTenantBySlug('paidco').data_deleted_at, null, 'nothing was deleted');
  // a new workspace for the same owner after the old one was closed
  const again = await call('POST', '/workspaces', { slug: 'paidco2', company_name: 'Paid Co', admin_name: 'O', admin_email: 'o@paidco.test', admin_password: 'Secret@1234', trial_days: 7 }, onb);
  assert.equal(again.status, 201, JSON.stringify(again.data));
  assert.equal((await call('POST', `/workspaces/${tid}/status`, { status: 'active' }, onb)).status, 200, 'can reactivate');
  // Super Admin keeps the delete
  await call('POST', `/workspaces/${tid}/status`, { status: 'cancelled', reason: 'Owner asked to delete' }, root);
  assert.equal((await call('POST', `/workspaces/${tid}/delete-data`, { confirm_slug: 'paidco', reason: 'Customer request', owner_request: true }, root)).status, 200);
});

test('bookings: sees the sessions calendar without amounts or payment proof, cannot approve', async () => {
  const b = await call('GET', '/bookings', null, onb);
  assert.equal(b.status, 200);
  assert.equal(b.data.money_hidden, true);
  assert.ok(Object.values(b.data.settings.cities).every((v) => v == null), 'no city prices');
  assert.equal(b.data.settings.online_price, undefined);
  assert.equal((await call('GET', '/bookings', null, root)).data.money_hidden, undefined);
  assert.equal((await call('POST', '/bookings/1/approve', {}, onb)).status, 403);
  assert.equal((await call('GET', '/bookings/1/proof', null, onb)).status, 403);
  assert.equal((await call('PUT', '/bookings/settings', { online_price: 1 }, onb)).status, 403);
});
