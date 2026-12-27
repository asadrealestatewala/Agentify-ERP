// Sales tax on commission (v1.195): an Ontario brokerage charges 13% HST on its commission and kept charges once it switches
// sales tax on with its GST/HST number; the tax is held as a liability, kept back before the seller is paid, and reported.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-salestax-'));
Object.assign(process.env, { ERP_DATA_DIR: dir, ERP_UPLOAD_DIR: path.join(dir, 'uploads'), ERP_DB: path.join(dir, 'legacy.db'), ERP_PLATFORM_DB: path.join(dir, 'platform.db'),
  ERP_BASE_DOMAIN: 'erp.test', ERP_DEMO: '0', ADMIN_EMAIL: 'owner@legacy.test', ADMIN_PASSWORD: 'Legacy@12345', LOGIN_LIMIT: '1000', SIGNUP_LIMIT: '1000', ERP_MAIL_QUIET: '1',
  ERP_SECRETS_KEY: 'test-secrets-key-0123456789', BILLING_PROVIDER: 'manual' });
for (const k of ['ERP_PLATFORM_ADMIN_TOKEN', 'RESEND_API_KEY', 'PLATFORM_ADMIN_EMAIL', 'PLATFORM_ADMIN_PASSWORD']) delete process.env[k];

const { createApp } = await import('../src/index.js');
const db = await import('../src/db.js');
const { platformDb } = await import('../src/platform.js');
const { setRegionStatus } = await import('../src/regions/admin.js');
const { packRates, salesTaxFor, taxOn } = await import('../../shared/region/salesTax.js');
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
async function workspace(slug, region, sub_region) {
  const r = await call('erp.test', 'POST', '/api/platform/signup', { accept_terms: true, slug, company_name: `${slug} Co`, admin_name: 'Owner', admin_email: `owner@${slug}.test`, admin_password: PW, region, sub_region });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const host = `${slug}.erp.test`;
  const c = (await call(host, 'POST', '/api/auth/login', { identifier: `owner@${slug}.test`, password: PW })).cookie;
  const f = (m) => (u, b) => call(host, m, u, b, { cookie: c });
  return { host, get: f('GET'), post: f('POST'), put: f('PUT') };
}
const ok = (r, code = 200) => { assert.equal(r.status, code, JSON.stringify(r.data)); return r.data; };
const tb = async (w) => { const t = ok(await w.get('/api/accounting/trial-balance')); return (code) => t.rows.find((x) => x.code === code)?.balance || 0; };
const month = () => { const d = new Date(); d.setMonth(d.getMonth() + 1); return d.toISOString().slice(0, 10); };
const bank = async (w) => ok(await w.get('/api/accounting/accounts')).find((a) => a.code === '1210');

test('rates come from the province and the date; own rates replace them', () => {
  const cfg = { sub_region: 'Nova Scotia', sales_tax: { rates: { 'Nova Scotia': [{ name: 'HST', rate_bp: 1500, from: '2010-07-01', to: '2025-03-31' }, { name: 'HST', rate_bp: 1400, from: '2025-04-01' }] } } };
  assert.deepEqual(packRates(cfg, 'Nova Scotia', '2025-03-31'), [{ name: 'HST', rate_bp: 1500 }]);
  assert.deepEqual(packRates(cfg, 'Nova Scotia', '2025-04-01'), [{ name: 'HST', rate_bp: 1400 }]);
  assert.equal(salesTaxFor(cfg, { enabled: false }).enabled, false, 'off until switched on');
  assert.deepEqual(salesTaxFor(cfg, { enabled: true, own_rates: [{ name: 'GST', rate_bp: 500 }, { name: 'QST', rate_bp: 997.5 }] }, '2026-12-27').components, [{ name: 'GST', rate_bp: 500 }, { name: 'QST', rate_bp: 997.5 }]);
  const q = taxOn(1_000_000, [{ name: 'GST', rate_bp: 500 }, { name: 'QST', rate_bp: 997.5 }]);
  assert.deepEqual(q.lines.map((l) => l.tax), [50_000, 99_750]); assert.equal(q.total, 149_750);
});

test('an Ontario brokerage charges 13% HST on commission, held as tax payable', async () => {
  setRegionStatus(platformDb(), 'CA', 'active', 'tester');
  const w = await workspace('torontohst', 'CA', 'Ontario');
  let t0 = ok(await w.get('/api/region/sales-tax'));
  assert.equal(t0.available, true); assert.equal(t0.enabled, false); assert.deepEqual(t0.components, [{ name: 'HST', rate_bp: 1300 }]);
  assert.equal((await w.put('/api/region/sales-tax', { enabled: true })).status, 400, 'needs the GST/HST number');
  assert.equal((await w.put('/api/region/sales-tax', { enabled: true, registration_no: '12345' })).status, 400, 'number format checked');
  t0 = ok(await w.put('/api/region/sales-tax', { enabled: true, registration_no: '123456789 RT0001' }));
  assert.equal(t0.enabled, true); assert.equal(t0.registration_no, '123456789 RT0001');

  const acc = await bank(w);
  const buyer = ok(await w.post('/api/contacts', { full_name: 'Buyer Ont', phone: '416 555 0101' }), 201);
  const seller = ok(await w.post('/api/contacts', { full_name: 'Seller Ont', phone: '416 555 0102' }), 201);
  const p = ok(await w.post('/api/properties', { title: '12 Queen St W', property_type: 'Detached', total_price: 100_000_000 }), 201);
  ok(await w.post(`/api/properties/${p.id}/publish`));
  let d = ok(await w.post('/api/deals', { contact_id: buyer.id, property_id: p.id, seller_contact_id: seller.id, amount: 5_000_000, method: 'Interac e-Transfer', txn_id: 'CA123', bank: 'RBC', account_id: acc.id }), 201);
  // $1,000,000 house, 2.5% seller commission ($25,000), $500 documentation fee charged to the buyer and kept
  const form = { property_value: 100_000_000, commission_buyer: 0, commission_seller: 2_500_000, balance_due: month(), charges: [{ type: 'documentation', amount: 50_000 }] };
  const pv = ok(await w.post('/api/deals/close-preview', form));
  assert.equal(pv.tax_seller, 325_000, '13% of $25,000'); assert.equal(pv.tax_buyer, 6_500, '13% of $500');
  assert.equal(pv.seller_gets, 100_000_000 - 2_500_000 - 325_000);
  assert.equal(pv.gross_payable, 100_000_000 + 50_000 + 6_500);
  d = ok(await w.post(`/api/deals/${d.id}/close`, form));
  assert.equal(d.figures.tax_total, 331_500); assert.deepEqual(d.tax_lines, [{ name: 'HST', rate_bp: 1300, tax: 331_500 }]);
  assert.equal(d.figures.seller_owed, 97_175_000);
  const t = await tb(w);
  assert.equal(t('2350'), 331_500, 'HST payable'); assert.equal(t('4700'), 2_500_000, 'commission without tax'); assert.equal(t('4710'), 50_000);
  assert.equal(t('2690'), 97_175_000);
  // the tax collected is reported, and it is kept back before the seller can be paid
  const col = ok(await w.get('/api/region/sales-tax/collected'));
  assert.equal(col.total, 331_500);
  const ours = 2_500_000 + 50_000 + 331_500;
  assert.equal(d.figures.payable_to_seller_now, 5_000_000 - ours);
  // commission invoice PDF for the seller side
  const inv = await w.get(`/api/deals/${d.id}/commission-invoice/pdf?party=seller`);
  assert.equal(inv.status, 200); assert.match(String(inv.data).slice(0, 8), /%PDF/);
});

test('a Pakistan workspace has no sales tax and deals are unchanged', async () => {
  const w = await workspace('pknotax');
  const t = ok(await w.get('/api/region/sales-tax'));
  assert.equal(t.available, false); assert.equal(t.enabled, false);
  assert.equal((await w.put('/api/region/sales-tax', { enabled: true, registration_no: 'x' })).status, 400);
  const pv = ok(await w.post('/api/deals/close-preview', { property_value: 10_000_000, commission_buyer: 100_000, commission_seller: 100_000, charges: [] }));
  assert.equal(pv.tax_total, 0); assert.equal(pv.gross_payable, 10_100_000); assert.equal(pv.seller_gets, 9_900_000);
});
