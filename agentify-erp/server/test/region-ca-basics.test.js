// A Canadian (Ontario) workspace: payment methods offer Interac e-Transfer and no Pakistani wallets, the starter list
// loses the sample Pakistani bank details, clients are asked for a photo ID (not a SIN), employees keep SIN, and local
// Canadian phone numbers become +1 numbers. A Pakistan workspace keeps everything it had.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-cabasics-'));
process.env.ERP_DATA_DIR = dir;
process.env.ERP_UPLOAD_DIR = path.join(dir, 'uploads');
process.env.ERP_DB = path.join(dir, 'legacy.db');
process.env.ERP_PLATFORM_DB = path.join(dir, 'platform.db');
process.env.ERP_BASE_DOMAIN = 'erp.test';
process.env.ERP_DEMO = '0';
process.env.ADMIN_EMAIL = 'owner@legacy.test';
process.env.ADMIN_PASSWORD = 'Legacy@12345';
process.env.LOGIN_LIMIT = '1000';
process.env.SIGNUP_LIMIT = '1000';

const { createApp } = await import('../src/index.js');
const { platformDb, getTenantBySlug } = await import('../src/platform.js');
const { setRegionStatus } = await import('../src/regions/admin.js');
const { withTenant } = await import('../src/platform.js');
const { companyWhatsApp } = await import('../src/services/claims.js');
const { toE164 } = await import('../src/services/phone.js');
const { setSetting } = await import('../src/db.js');
const { paymentMethodsFor, payByHint } = await import('../../shared/region/payments.js');
const { buildRegion } = await import('../../shared/region/index.js');
let server, port;
before(() => new Promise((res) => { server = createApp().listen(0, () => { port = server.address().port; res(); }); }));
after(async () => { server.close(); const { closeDbs } = await import('../src/db.js'); closeDbs(); });

const call = (host, method, url, body, headers = {}) => new Promise((resolve, reject) => {
  const data = body ? JSON.stringify(body) : null;
  const req = http.request({ host: '127.0.0.1', port, path: url, method, headers: { Host: host, 'Content-Type': 'application/json', 'X-Requested-With': 'ERP', ...headers, ...(data ? { 'Content-Length': Buffer.byteLength(data) } : {}) } }, (res) => {
    let t = ''; res.on('data', (c) => { t += c; });
    res.on('end', () => { let d; try { d = JSON.parse(t); } catch { d = t; } resolve({ status: res.statusCode, data: d, cookie: (res.headers['set-cookie'] || [])[0]?.split(';')[0] }); });
  });
  req.on('error', reject); if (data) req.write(data); req.end();
});

async function signup(slug, region, sub_region) {
  const su = await call('erp.test', 'POST', '/api/platform/signup', { accept_terms: true, slug, company_name: `${slug} Realty`, admin_name: 'Owner', admin_email: `owner@${slug}.test`, admin_password: 'Tenant@12345', region, sub_region });
  assert.equal(su.status, 201, JSON.stringify(su.data));
  const host = `${slug}.erp.test`;
  const l = await call(host, 'POST', '/api/auth/login', { identifier: `owner@${slug}.test`, password: 'Tenant@12345' });
  assert.equal(l.status, 200, JSON.stringify(l.data));
  return { host, get: (u) => call(host, 'GET', u, null, { cookie: l.cookie }), post: (u, b) => call(host, 'POST', u, b || {}, { cookie: l.cookie }), put: (u, b) => call(host, 'PUT', u, b || {}, { cookie: l.cookie }) };
}

test('payment method helpers follow the region', () => {
  assert.ok(paymentMethodsFor({ region: 'PK' }).includes('JazzCash'));
  assert.ok(!paymentMethodsFor({ region: 'PK' }).includes('Interac e-Transfer'));
  assert.deepEqual(paymentMethodsFor({ region: 'US' }).filter((m) => ['JazzCash', 'Easypaisa'].includes(m)), []);
  const ca = paymentMethodsFor({ region: 'CA', payment_methods: ['Interac e-Transfer', 'Bank Transfer', 'Cheque', 'Cash', 'Nonsense'] });
  assert.deepEqual(ca, ['Interac e-Transfer', 'Bank Transfer', 'Cheque', 'Cash']);
  assert.match(payByHint({ region: 'CA', payment_methods: ca }), /^Pay by Interac e-Transfer, bank transfer or cheque/);
  assert.match(payByHint({ region: 'PK' }), /Easypaisa/);
});

test('Canada: clients give a photo ID, employees a SIN', () => {
  const r = buildRegion({ region: 'CA', identity: { national_id: { label: 'Photo ID (last 4 shown)' }, employee_id: { label: 'SIN' } } });
  assert.equal(r.idLabel, 'Photo ID');
  assert.equal(r.staffIdLabel, 'SIN');
  const pk = buildRegion({});
  assert.equal(pk.idLabel, 'CNIC'); assert.equal(pk.staffIdLabel, 'CNIC');
});

test('an Ontario workspace is set up for Canadian payments, ID and phone numbers', async () => {
  setRegionStatus(platformDb(), 'CA', 'active', 'tester');
  const w = await signup('maplerealty', 'CA', 'Ontario');

  const reg = (await w.get('/api/auth/region')).data;
  assert.equal(reg.currency, 'CAD');
  assert.ok(reg.payment_methods.includes('Interac e-Transfer'));
  assert.equal(reg.identity.national_id.label, 'Photo ID (last 4 shown)');

  const opts = (await w.get('/api/receipts/options')).data;
  assert.equal(opts.methods[0], 'Interac e-Transfer');
  assert.ok(!opts.methods.includes('JazzCash') && !opts.methods.includes('Easypaisa'));

  const meta = (await w.get('/api/settings/meta')).data;
  const pm = meta.lookups.payment_method.map((l) => l.value);
  assert.ok(pm.includes('Interac e-Transfer'), pm.join(','));
  assert.ok(!pm.includes('JazzCash') && !pm.includes('Easypaisa'), pm.join(','));
  const bank = meta.lookups.payment_method.find((l) => l.value === 'Bank Transfer');
  assert.ok(!JSON.stringify(bank.meta).includes('Meezan'), 'the sample Pakistani bank details are cleared');

  // a photo ID number (driver's licence style) is accepted; ID type and dates are region fields
  const c = await w.post('/api/contacts', { full_name: 'Jane Client', phone: '416 555 0100', lead_source: 'Walk-in' });
  assert.equal(c.status, 201, JSON.stringify(c.data));
  const id = c.data.id;
  const idr = await w.put(`/api/region/identity/${id}`, { number: 'A1234-56789-01234' });
  assert.equal(idr.status, 200, JSON.stringify(idr.data));
  assert.equal(idr.data.masked, '•••• 1234');
  const ext = await w.put(`/api/region/ext/contact/${id}`, { values: { id_type: "Driver's licence", id_expiry: '2029-05-31', id_verified_on: '2026-12-27' } });
  assert.equal(ext.status, 200, JSON.stringify(ext.data));
  assert.equal(ext.data.values.id_type, "Driver's licence");
  const badDate = await w.put(`/api/region/ext/contact/${id}`, { values: { id_expiry: 'next year' } });
  assert.equal(badDate.status, 400);

  const tenant = getTenantBySlug('maplerealty');
  withTenant(tenant, () => {
    assert.equal(toE164('416 555 0100'), '+14165550100');
    assert.equal(toE164('1-416-555-0100'), '+14165550100');
    setSetting('company_phone', '(647) 555-0199');
    assert.equal(companyWhatsApp(), '16475550199');
  });
});

test('a Pakistan workspace keeps its wallets and local numbers', async () => {
  const w = await signup('lahorehomes', 'PK');
  const meta = (await w.get('/api/settings/meta')).data;
  const pm = meta.lookups.payment_method.map((l) => l.value);
  assert.ok(pm.includes('JazzCash') && pm.includes('Easypaisa'), pm.join(','));
  const opts = (await w.get('/api/receipts/options')).data;
  assert.ok(opts.methods.includes('Easypaisa') && !opts.methods.includes('Interac e-Transfer'));
  withTenant(getTenantBySlug('lahorehomes'), () => {
    setSetting('company_phone', '0300-1234567');
    assert.equal(companyWhatsApp(), '923001234567');
    setSetting('company_phone', '051-1234567');
    assert.equal(companyWhatsApp(), '92511234567');
  });
});
