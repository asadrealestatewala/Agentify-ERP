import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-paddle-'));
Object.assign(process.env, { ERP_DATA_DIR: dir, ERP_UPLOAD_DIR: path.join(dir, 'uploads'), ERP_DB: path.join(dir, 'legacy.db'), ERP_PLATFORM_DB: path.join(dir, 'platform.db'),
  ERP_BASE_DOMAIN: 'erp.test', ERP_DEMO: '0', ADMIN_EMAIL: 'owner@legacy.test', ADMIN_PASSWORD: 'Legacy@12345', LOGIN_LIMIT: '1000', SIGNUP_LIMIT: '1000', ERP_MAIL_QUIET: '1', BILLING_PROVIDER: 'manual' });
for (const k of ['STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET']) delete process.env[k];

const { createApp } = await import('../src/index.js');
const { platformDb } = await import('../src/platform.js');
const { outbox } = await import('../src/services/mailer.js');
const { savePaddle, paddleView } = await import('../src/services/platformConfig.js');
const paddle = await import('../src/services/paddle.js');
let server, port;
before(() => new Promise((res) => { server = createApp().listen(0, () => { port = server.address().port; res(); }); }));
after(async () => { server.close(); (await import('../src/db.js')).closeDbs(); });

const call = (host, method, url, body, headers = {}, raw) => new Promise((resolve, reject) => {
  const data = raw ?? (body ? JSON.stringify(body) : null);
  const req = http.request({ host: '127.0.0.1', port, path: url, method, headers: { Host: host, 'Content-Type': 'application/json', 'X-Requested-With': 'ERP', ...headers, ...(data ? { 'Content-Length': Buffer.byteLength(data) } : {}) } }, (res) => {
    let t = ''; res.on('data', (c) => { t += c; });
    res.on('end', () => { let d; try { d = JSON.parse(t); } catch { d = t; } resolve({ status: res.statusCode, data: d, headers: res.headers, cookie: (res.headers['set-cookie'] || [])[0]?.split(';')[0] }); });
  });
  req.on('error', reject); if (data) req.write(data); req.end();
});
const PW = 'Tenant@12345';
const SANDBOX_WH = 'pdl_ntfset_01gkpjp8bkh3dsd5yqrdhpssm1_6XVVlxsdhRV8fK4xD+U4/e4tK7XXtLw=';
const LIVE_WH = 'pdl_ntfset_livesecret00000001';
const tenantRow = (slug) => platformDb().prepare('SELECT * FROM tenants WHERE slug=?').get(slug);
const sign = (raw, secret, ts = Math.floor(Date.now() / 1000)) => `ts=${ts};h1=${crypto.createHmac('sha256', secret).update(`${ts}:${raw}`).digest('hex')}`;
const hook = (ev, secret = SANDBOX_WH, ts) => { const raw = JSON.stringify(ev); return call('erp.test', 'POST', '/api/platform/billing/webhook/paddle', null, { 'Paddle-Signature': sign(raw, secret, ts) }, raw); };

async function workspace(slug) {
  const r = await call('erp.test', 'POST', '/api/platform/signup', { accept_terms: true, slug, company_name: `${slug} Co`, admin_name: 'Owner', admin_email: `owner@${slug}.test`, admin_password: PW });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const host = `${slug}.erp.test`;
  const tok = outbox.filter((m) => m.to === `owner@${slug}.test`).pop().text.match(/verify-email\/(\S+)/)[1];
  assert.equal((await call(host, 'POST', '/api/auth/verify-email', { token: tok })).status, 200);
  const c = (await call(host, 'POST', '/api/auth/login', { identifier: `owner@${slug}.test`, password: PW })).cookie;
  return { host, id: r.data.tenant.id, get: (u) => call(host, 'GET', u, null, { cookie: c }), post: (u, b) => call(host, 'POST', u, b || {}, { cookie: c }) };
}

test('Paddle settings: validated per mode, secrets masked, ready only with key + token + price', () => {
  assert.equal(paddleView().ready, false);
  assert.match(savePaddle({ sandbox: { client_token: 'live_abcdefghijkl' } }, 't').errors[0], /for live, not sandbox/);
  assert.match(savePaddle({ live: { api_key: 'pdl_sdbx_apikey_0123456789abcdef' } }, 't').errors[0], /for sandbox, not live/);
  assert.match(savePaddle({ prices: { sandbox: { growth_month: 'price_123' } } }, 't').errors[0], /pri_/);
  assert.deepEqual(savePaddle({ mode: 'sandbox', sandbox: { api_key: 'pdl_sdbx_apikey_0123456789abcdef', client_token: 'test_abcdefghijkl', webhook_secret: SANDBOX_WH },
    live: { webhook_secret: LIVE_WH }, prices: { sandbox: { growth_month: 'pri_growthm', growth_year: 'pri_growthy' } } }, 't').errors, []);
  const v = paddleView();
  assert.equal(v.ready, true); assert.equal(v.mode, 'sandbox');
  assert.equal(v.modes.sandbox.api_key.set, true); assert.ok(!JSON.stringify(v).includes('0123456789abcdef'), 'the API key is never returned');
  assert.equal(v.modes.sandbox.client_token, 'test_abcdefghijkl');
  const raw = platformDb().prepare("SELECT value, secret FROM platform_settings WHERE key='paddle_sandbox_api_key'").get();
  assert.equal(raw.secret, 1); assert.ok(!raw.value.includes('0123456789abcdef'), 'stored encrypted');
});

test('card checkout goes to Paddle: a transaction with the workspace id, paid on the main-domain /pay page', async () => {
  const w = await workspace('paddleco');
  let sent;
  const TXN = 'txn_01h0abcdefghij';
  paddle.http.fetch = async (url, opts) => {
    if (opts.method === 'GET') return { ok: true, json: async () => ({ data: { id: TXN, custom_data: { tenant_id: String(w.id) }, customer: { email: 'owner@paddleco.test' } } }) };
    sent = { url, opts, body: JSON.parse(opts.body) };
    return { ok: true, json: async () => ({ data: { id: TXN, checkout: { url: `https://erp.test/pay?_ptxn=${TXN}` } } }) };
  };
  const r = await w.post('/api/billing/checkout', { plan: 'growth', interval: 'month' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(sent.url, 'https://sandbox-api.paddle.com/transactions');
  assert.equal(sent.opts.headers.Authorization, 'Bearer pdl_sdbx_apikey_0123456789abcdef');
  assert.deepEqual(sent.body.items, [{ price_id: 'pri_growthm', quantity: 1 }]);
  assert.deepEqual(sent.body.custom_data, { tenant_id: String(w.id), plan: 'growth', interval: 'month' });
  assert.equal(sent.body.checkout, undefined, 'Paddle uses its default payment link; nothing about the workspace goes in the url');
  assert.equal(r.data.url, `https://erp.test/pay?_ptxn=${TXN}`);
  // a plan without a Paddle price cannot be paid by card
  assert.equal((await w.post('/api/billing/checkout', { plan: 'starter', interval: 'month' })).status, 503);
  // the /pay page: only on the main domain, loads Paddle.js with a nonce'd script and the sandbox switch
  const p = await call('erp.test', 'GET', `/pay?_ptxn=${TXN}`);
  assert.equal(p.status, 200);
  assert.match(p.data, /cdn\.paddle\.com\/paddle\/v2\/paddle\.js/); assert.match(p.data, /"sandbox":true/); assert.match(p.data, /paddleco\.erp\.test\/settings\/billing/, 'back link comes from the transaction');
  assert.match(p.data, /owner@paddleco\.test/);
  // when Paddle refuses, the customer sees Paddle's error code and the console's recent errors keep the detail
  paddle.http.fetch = async () => ({ ok: false, status: 400, json: async () => ({ error: { code: 'bad_request', detail: 'Invalid request.', errors: [{ field: 'items[0].price_id', message: 'not found' }] } }) });
  const bad = await w.post('/api/billing/checkout', { plan: 'growth', interval: 'month' });
  assert.equal(bad.status, 502); assert.match(bad.data.error, /\(bad_request\)/);
  const { recentErrors } = await import('../src/services/maintenance.js');
  assert.match(recentErrors()[0].message, /Paddle 400 bad_request: Invalid request\. .*items\[0\]\.price_id/);
  const nonce = p.headers['content-security-policy'].match(/'nonce-([^']+)'/)[1];
  assert.ok(p.data.includes(`nonce="${nonce}"`));
  assert.notEqual((await call('paddleco.erp.test', 'GET', '/pay')).headers['content-security-policy']?.includes('cdn.paddle.com'), true, 'not served on workspace hosts');
});

test('Paddle webhooks: signed events activate, renew, record the invoice once, and schedule cancellation', async () => {
  const id = tenantRow('paddleco').id;
  const sub = (event_id, event_type, extra = {}) => ({ event_id, event_type, data: { id: 'sub_01', status: 'active', customer_id: 'ctm_01', items: [{ price: { id: 'pri_growthm' } }],
    custom_data: { tenant_id: String(id), plan: 'growth', interval: 'month' }, current_billing_period: { starts_at: '2026-12-01T00:00:00Z', ends_at: '2027-01-01T00:00:00Z' }, ...extra } });
  assert.equal((await hook(sub('evt_1', 'subscription.created'), 'pdl_ntfset_wrongsecret000001')).status, 401, 'wrong secret');
  assert.equal((await hook(sub('evt_1', 'subscription.created'), SANDBOX_WH, Math.floor(Date.now() / 1000) - 3600)).status, 401, 'stale timestamp');
  const r = await hook(sub('evt_1', 'subscription.created'));
  assert.equal(r.status, 200); assert.equal(r.data.applied, true);
  let t = tenantRow('paddleco');
  assert.equal(t.subscription_status, 'active'); assert.equal(t.plan, 'growth'); assert.equal(t.billing_provider, 'paddle');
  assert.equal(t.provider_customer_id, 'ctm_01'); assert.equal(t.provider_subscription_id, 'sub_01'); assert.equal(t.current_period_end, '2027-01-01');
  assert.equal((await hook(sub('evt_1', 'subscription.created'))).data.applied, false, 'replays are ignored');
  // the paid transaction becomes one invoice, found by customer/subscription id
  const txn = { event_id: 'evt_2', event_type: 'transaction.completed', data: { id: 'txn_01', status: 'completed', subscription_id: 'sub_01', customer_id: 'ctm_01', currency_code: 'USD',
    details: { totals: { grand_total: '7900' } }, billing_period: { starts_at: '2026-12-01T00:00:00Z', ends_at: '2027-01-01T00:00:00Z' } } };
  assert.equal((await hook(txn)).data.applied, true);
  const inv = platformDb().prepare("SELECT * FROM invoices WHERE tenant_id=? AND provider_invoice_id='txn_01'").get(id);
  assert.equal(inv.amount, 79); assert.equal(inv.currency, 'USD'); assert.equal(inv.period_end, '2027-01-01');
  // a live-signed event is ignored while sandbox is the active mode
  assert.equal((await hook(sub('evt_3', 'subscription.canceled', { status: 'canceled', canceled_at: '2026-12-02T00:00:00Z' }), LIVE_WH)).data.ignored, true);
  assert.equal(tenantRow('paddleco').subscription_status, 'active');
  // cancelling in the Paddle portal: access continues to the end of the paid period
  await hook(sub('evt_4', 'subscription.updated', { scheduled_change: { action: 'cancel', effective_at: '2027-01-01T00:00:00Z' } }));
  t = tenantRow('paddleco');
  assert.equal(t.subscription_status, 'canceled'); assert.equal(t.current_period_end, '2027-01-01');
});

test('Paddle portal link for the workspace owner', async () => {
  const c = (await call('paddleco.erp.test', 'POST', '/api/auth/login', { identifier: 'owner@paddleco.test', password: PW })).cookie;
  const b = await call('paddleco.erp.test', 'GET', '/api/billing', null, { cookie: c });
  assert.equal(b.data.card_portal, true);
  paddle.http.fetch = async (url, opts) => {
    assert.equal(url, 'https://sandbox-api.paddle.com/customers/ctm_01/portal-sessions');
    assert.deepEqual(JSON.parse(opts.body), { subscription_ids: ['sub_01'] });
    return { ok: true, json: async () => ({ data: { urls: { general: { overview: 'https://sandbox-customer-portal.paddle.com/x' } } } }) };
  };
  const p = await call('paddleco.erp.test', 'POST', '/api/billing/portal', {}, { cookie: c });
  assert.equal(p.status, 200); assert.equal(p.data.url, 'https://sandbox-customer-portal.paddle.com/x');
});

test('mapEvent: past due, refunds and non-subscription transactions', () => {
  const lookup = () => 7;
  assert.equal(paddle.mapEvent({ event_id: 'e', event_type: 'subscription.past_due', data: { id: 's', status: 'past_due', customer_id: 'c' } }, lookup).type, 'payment.failed');
  assert.equal(paddle.mapEvent({ event_id: 'e', event_type: 'transaction.completed', data: { id: 't' } }, lookup), null, 'one-off transactions are not plan payments');
  const rf = paddle.mapEvent({ event_id: 'e', event_type: 'adjustment.updated', data: { id: 'adj_1', action: 'refund', status: 'approved', transaction_id: 'txn_9', customer_id: 'c', totals: { total: '2500' } } }, lookup);
  assert.deepEqual(rf.refund, { id: 'adj_1', amount: 25, invoice: 'txn_9', reason: null }); assert.equal(rf.tenant_id, 7);
  assert.equal(paddle.mapEvent({ event_id: 'e', event_type: 'adjustment.created', data: { action: 'refund', status: 'pending_approval', transaction_id: 'x' } }, lookup), null);
});

test('card is offered only to workspaces whose currency Paddle has a price for (no PKR or AED), local methods stay', async () => {
  const w = await workspace('pkrco');
  assert.equal(tenantRow('pkrco').currency, 'PKR');
  // like production: only USD ladder prices, nothing for the home currency (PKR) or AED
  assert.deepEqual(savePaddle({ prices: { sandbox: { growth_month: '', growth_year: '', lad_agent_plus_month_usd: 'pri_agentusd' } } }, 't').errors, []);
  assert.equal(paddle.offersCurrency('PKR'), false); assert.equal(paddle.offersCurrency('AED'), false); assert.equal(paddle.offersCurrency('USD'), true);
  const ids = async () => (await w.get('/api/billing')).data.methods.map((m) => m.id);
  assert.ok(!(await ids()).includes('card'), 'no Card option for a PKR workspace');
  platformDb().prepare("UPDATE tenants SET currency='USD' WHERE slug='pkrco'").run();
  assert.ok((await ids()).includes('card'), 'Card shows for a USD workspace');
  platformDb().prepare("UPDATE tenants SET currency='AED' WHERE slug='pkrco'").run();
  assert.ok(!(await ids()).includes('card'), 'no Card option for an AED workspace');
});
