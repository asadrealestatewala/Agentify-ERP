// Brokerage deals (v1.170): token -> bayana -> close -> seller payout. Only commission (and kept charges) is income.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-deals-'));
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
    let t = ''; res.on('data', (c) => { t += c; });
    res.on('end', () => { let d; try { d = JSON.parse(t); } catch { d = t; } resolve({ status: res.statusCode, data: d, cookie: (res.headers['set-cookie'] || [])[0]?.split(';')[0] }); });
  });
  req.on('error', reject); if (data) req.write(data); req.end();
});
const PW = 'Tenant@12345';
async function workspace(slug) {
  const r = await call('erp.test', 'POST', '/api/platform/signup', { accept_terms: true, slug, company_name: `${slug} Co`, admin_name: 'Owner', admin_email: `owner@${slug}.test`, admin_password: PW });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const host = `${slug}.erp.test`;
  const c = (await call(host, 'POST', '/api/auth/login', { identifier: `owner@${slug}.test`, password: PW })).cookie;
  const f = (m) => (u, b) => call(host, m, u, b, { cookie: c });
  return { host, get: f('GET'), post: f('POST'), put: f('PUT') };
}
const ok = (r, code = 200) => { assert.equal(r.status, code, JSON.stringify(r.data)); return r.data; };
const tb = async (w) => { const t = ok(await w.get('/api/accounting/trial-balance')); return (code) => t.rows.find((x) => x.code === code)?.balance || 0; };
const month = () => { const d = new Date(); d.setMonth(d.getMonth() + 1); return d.toISOString().slice(0, 10); };
const person = async (w, name) => ok(await w.post('/api/contacts', { full_name: name, phone: `+92 300 ${Math.floor(1000000 + Math.random() * 8999999)}` }), 201);
const plot = async (w, title, price) => { const p = ok(await w.post('/api/properties', { title, property_type: 'House', area_size: 10, unit: 'Marla', total_price: price }), 201); ok(await w.post(`/api/properties/${p.id}/publish`)); return p; };
const bank = async (w) => ok(await w.get('/api/accounting/accounts')).find((a) => a.code === '1210');

test('token is client money, not income; refund with a deduction releases the property', async () => {
  const w = await workspace('dealtoken');
  const acc = await bank(w);
  const buyer = await person(w, 'Buyer One'), seller = await person(w, 'Seller One');
  const p = await plot(w, 'House 12 F-7', 20_000_000);
  const d = ok(await w.post('/api/deals', { contact_id: buyer.id, property_id: p.id, seller_contact_id: seller.id, amount: 200_000, method: 'Cash', account_id: acc.id }), 201);
  assert.equal(d.status, 'token'); assert.equal(d.figures.token, 200_000); assert.equal(d.figures.bayana, 0); assert.equal(d.property_status, 'reserved');
  let t = await tb(w);
  assert.equal(t('1210'), 200_000); assert.equal(t('2680'), 200_000, 'held for the client'); assert.equal(t('4700'), 0); assert.equal(t('4510'), 0);
  assert.equal((await w.post('/api/deals', { contact_id: buyer.id, property_id: p.id, amount: 1, account_id: acc.id })).status, 400, 'one open deal per property');
  assert.equal((await w.post(`/api/properties/${p.id}/release`)).status, 400, 'cannot release while a token is held');
  assert.equal((await w.post(`/api/deals/${d.id}/cancel`, { refund: 150_000, kept: 10_000, reason: 'backed off', account_id: acc.id })).status, 400, 'split must add up');
  const c = ok(await w.post(`/api/deals/${d.id}/cancel`, { refund: 180_000, kept: 20_000, reason: 'Client backed off', method: 'Cash', account_id: acc.id }));
  assert.equal(c.status, 'cancelled'); assert.equal(c.figures.held, 0); assert.equal(c.property_status, 'available');
  t = await tb(w);
  assert.equal(t('1210'), 20_000); assert.equal(t('2680'), 0); assert.equal(t('4510'), 20_000, 'only the deduction is income');
  // reopen undoes the cancellation
  const ro = ok(await w.post(`/api/deals/${d.id}/reopen`, { reason: 'entered by mistake' }));
  assert.equal(ro.status, 'token'); assert.equal(ro.figures.held, 200_000); assert.equal(ro.property_status, 'reserved');
  t = await tb(w); assert.equal(t('2680'), 200_000); assert.equal(t('4510'), 0);
});

test('bayana includes the token; close recognises only commission; seller paid after commission; direct-to-seller clears both sides', async () => {
  const w = await workspace('dealclose');
  const acc = await bank(w);
  const buyer = await person(w, 'Buyer Two'), seller = await person(w, 'Seller Two');
  const p = await plot(w, 'Plot 7 DHA', 10_000_000);
  ok(await w.put('/api/commission-settings', { seller_roles: '*' }));
  const me = ok(await w.get('/api/auth/me'));
  let d = ok(await w.post('/api/deals', { contact_id: buyer.id, property_id: p.id, agent_id: (me.user || me).id, amount: 100_000, method: 'Cash', account_id: acc.id }), 201);
  d = ok(await w.post(`/api/deals/${d.id}/confirm`, { seller_contact_id: seller.id, amount: 900_000, method: 'Cash', account_id: acc.id }));
  assert.equal(d.status, 'bayana'); assert.equal(d.figures.token, 100_000); assert.equal(d.figures.bayana, 1_000_000, 'token included in bayana');
  const form = { property_value: 10_000_000, commission_buyer: 100_000, commission_seller: 100_000, balance_due: month(),
    charges: [{ type: 'cda', amount: 50_000 }, { type: 'documentation', amount: 20_000 }] };
  const pv = ok(await w.post('/api/deals/close-preview', form));
  assert.equal(pv.gross_payable, 10_170_000); assert.equal(pv.charges_kept, 20_000); assert.equal(pv.charges_to_pay_on, 50_000); assert.equal(pv.seller_gets, 9_900_000);
  d = ok(await w.post(`/api/deals/${d.id}/close`, form));
  assert.equal(d.status, 'closed'); assert.ok(d.sale_id);
  assert.equal(d.figures.gross_payable, 10_170_000); assert.equal(d.figures.received, 1_000_000); assert.equal(d.figures.outstanding, 9_170_000);
  assert.equal(d.figures.held, 0); assert.equal(d.figures.seller_owed, 9_900_000); assert.equal(d.figures.sale_price, 10_000_000);
  let t = await tb(w);
  assert.equal(t('4700'), 200_000, 'commission'); assert.equal(t('4710'), 20_000, 'kept charges'); assert.equal(t('4100'), 0, 'not property-sale income');
  assert.equal(t('2690'), 9_900_000); assert.equal(t('2695'), 50_000); assert.equal(t('2680'), 0); assert.equal(t('1300'), 9_170_000);
  // 1,000,000 in the bank, commission + charges (270,000) kept back first: 730,000 can go to the seller
  assert.equal(d.figures.payable_to_seller_now, 730_000);
  { const rr = await w.post(`/api/deals/${d.id}/pay-seller`, { amount: 730_001, method: "Cash", account_id: acc.id }); assert.equal(rr.status, 400, JSON.stringify(rr.data?.figures || rr.data)); }
  d = ok(await w.post(`/api/deals/${d.id}/pay-seller`, { amount: 730_000, method: 'Cash', account_id: acc.id }));
  assert.equal(d.figures.paid_to_seller, 730_000); assert.equal(d.figures.payable_to_seller_now, 0);
  // buyer pays the seller directly: no cash moves
  d = ok(await w.post(`/api/deals/${d.id}/direct-to-seller`, { amount: 9_000_000, method: 'Other' }));
  assert.equal(d.figures.paid_direct_to_seller, 9_000_000); assert.equal(d.figures.outstanding, 170_000); assert.equal(d.figures.seller_balance, 170_000);
  assert.equal((await w.post(`/api/deals/${d.id}/direct-to-seller`, { amount: 170_001, method: 'Other' })).status, 400);
  t = await tb(w);
  assert.equal(t('1210'), 270_000, 'only commission and charges stay in the bank'); assert.equal(t('2690'), 170_000); assert.equal(t('1300'), 170_000);
  // buyer pays the last 170,000 to the agency: it can be passed to the seller
  const sale = ok(await w.get(`/api/sales/${d.sale_id}`)).sale;
  ok(await w.post('/api/receipts', { contact_id: buyer.id, sale_id: sale.id, amount: 170_000, payment_type: 'Installment', method: 'Cash', account_id: acc.id }), 201);
  d = ok(await w.get(`/api/deals/${d.id}`));
  assert.equal(d.figures.payable_to_seller_now, 170_000);
  d = ok(await w.post(`/api/deals/${d.id}/pay-charge`, { amount: 50_000, charge: 'CDA charges', method: 'Cash', account_id: acc.id }));
  assert.equal(d.figures.charges_left_to_pay, 0);
  // staff commission worked out on the agency's commission, not on the full price
  const comm = ok(await w.get(`/api/sales/${d.sale_id}`)).commission;
  assert.equal(comm.amount, 4_000, 'default 2% of the 200,000 agency commission');
  // reversing a seller payout puts the money back
  const payout = d.entries.find((e) => e.kind === 'seller_payout');
  d = ok(await w.post(`/api/deals/entries/${payout.id}/reverse`, { reason: 'wrong amount' }));
  assert.equal(d.figures.paid_to_seller, 0);
});

test('cancelling a closed deal sale puts it back to bayana with the money held', async () => {
  const w = await workspace('dealundo');
  const acc = await bank(w);
  const buyer = await person(w, 'Buyer Three'), seller = await person(w, 'Seller Three');
  const p = await plot(w, 'Flat 3', 5_000_000);
  let d = ok(await w.post('/api/deals', { contact_id: buyer.id, property_id: p.id, seller_contact_id: seller.id, stage: 'bayana', amount: 500_000, method: 'Cash', account_id: acc.id }), 201);
  d = ok(await w.post(`/api/deals/${d.id}/close`, { property_value: 5_000_000, commission_buyer: 50_000, balance_due: month() }));
  const applied = d.receipts.find((r) => r.account_code === '2680');
  assert.equal(applied.amount, 500_000);
  assert.equal((await w.post(`/api/sales/${d.sale_id}/cancel`, { reason: 'x' })).status, 400, 'receipts first');
  ok(await w.post(`/api/receipts/${applied.id}/void`, { reason: 'deal fell through' }));
  ok(await w.post(`/api/sales/${d.sale_id}/cancel`, { reason: 'deal fell through' }));
  d = ok(await w.get(`/api/deals/${d.id}`));
  assert.equal(d.status, 'bayana'); assert.equal(d.figures.held, 500_000); assert.equal(d.property_status, 'reserved');
  const t = await tb(w);
  assert.equal(t('2680'), 500_000); assert.equal(t('4700'), 0); assert.equal(t('2690'), 0); assert.equal(t('1300'), 0);
});
