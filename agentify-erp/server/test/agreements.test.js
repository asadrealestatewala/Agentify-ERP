// Written agreements (v1.178): tenancy agreement from a lease, agreement to sell from a Token & Bayana deal, e-stamp,
// witnesses, signed scan, deal deadline + penalties + assurances, lease notice and police registration, alerts.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-agree-'));
Object.assign(process.env, { ERP_DATA_DIR: dir, ERP_UPLOAD_DIR: path.join(dir, 'uploads'), ERP_DB: path.join(dir, 'legacy.db'), ERP_PLATFORM_DB: path.join(dir, 'platform.db'),
  ERP_BASE_DOMAIN: 'erp.test', ERP_DEMO: '0', ADMIN_EMAIL: 'owner@legacy.test', ADMIN_PASSWORD: 'Legacy@12345', LOGIN_LIMIT: '1000', SIGNUP_LIMIT: '1000', ERP_MAIL_QUIET: '1',
  ERP_SECRETS_KEY: 'test-secrets-key-0123456789', BILLING_PROVIDER: 'manual' });
for (const k of ['ERP_PLATFORM_ADMIN_TOKEN', 'RESEND_API_KEY', 'PLATFORM_ADMIN_EMAIL', 'PLATFORM_ADMIN_PASSWORD']) delete process.env[k];

const { createApp } = await import('../src/index.js');
const db = await import('../src/db.js');
let server, port;
before(() => new Promise((res) => { server = createApp().listen(0, () => { port = server.address().port; res(); }); }));
after(async () => { server.close(); db.closeDbs(); });
const call = (host, method, url, body, headers = {}, raw) => new Promise((resolve, reject) => {
  const data = raw ?? (body ? JSON.stringify(body) : null);
  const req = http.request({ host: '127.0.0.1', port, path: url, method, headers: { Host: host, 'Content-Type': 'application/json', 'X-Requested-With': 'ERP', ...headers, ...(data ? { 'Content-Length': Buffer.byteLength(data) } : {}) } }, (res) => {
    const chunks = []; res.on('data', (c) => chunks.push(c));
    res.on('end', () => { const buf = Buffer.concat(chunks); let d; try { d = JSON.parse(buf.toString()); } catch { d = buf; } resolve({ status: res.statusCode, data: d, type: res.headers['content-type'], cookie: (res.headers['set-cookie'] || [])[0]?.split(';')[0] }); });
  });
  req.on('error', reject); if (data) req.write(data); req.end();
});
const PW = 'Tenant@12345';
async function workspace(slug) {
  const r = await call('erp.test', 'POST', '/api/platform/signup', { accept_terms: true, slug, company_name: `${slug} Real Estate`, admin_name: 'Owner', admin_email: `owner@${slug}.test`, admin_password: PW });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const host = `${slug}.erp.test`;
  const c = (await call(host, 'POST', '/api/auth/login', { identifier: `owner@${slug}.test`, password: PW })).cookie;
  const f = (m) => (u, b) => call(host, m, u, b, { cookie: c });
  const upload = (entityType, entityId) => {
    const bnd = 'AGREEBOUNDARY';
    const raw = Buffer.concat([Buffer.from(`--${bnd}\r\nContent-Disposition: form-data; name="entity_type"\r\n\r\n${entityType}\r\n--${bnd}\r\nContent-Disposition: form-data; name="entity_id"\r\n\r\n${entityId}\r\n--${bnd}\r\nContent-Disposition: form-data; name="category"\r\n\r\nSigned agreement\r\n--${bnd}\r\nContent-Disposition: form-data; name="files"; filename="signed.pdf"\r\nContent-Type: application/pdf\r\n\r\n`),
      Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n'), Buffer.from(`\r\n--${bnd}--\r\n`)]);
    return call(host, 'POST', '/api/documents', null, { cookie: c, 'Content-Type': `multipart/form-data; boundary=${bnd}` }, raw);
  };
  return { host, get: f('GET'), post: f('POST'), put: f('PUT'), upload };
}
const ok = (r, code = 200) => { assert.equal(r.status, code, JSON.stringify(r.data)); return r.data; };
const isPdf = (r) => { assert.equal(r.status, 200, String(r.data).slice(0, 300)); assert.match(r.type, /pdf/); assert.equal(r.data.slice(0, 4).toString(), '%PDF'); return r.data.length; };
const iso = (days) => { const d = new Date(Date.now() + 5 * 3600e3); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); };

test('tenancy agreement from a lease: prefilled, e-stamp + witnesses, English and Urdu PDF, signed scan locks it', async () => {
  const w = await workspace('agreerent');
  const owner = ok(await w.post('/api/contacts', { full_name: 'Test Owner', father_name: 'Test Father', phone: '03001230001', cnic: '11111-1111111-1', address: 'House 1, Street 2, Sector Z' }), 201);
  const l = ok(await w.post('/api/rentals/leases', { renter_name: 'Test Tenant', renter_phone: '03001230002', renter_cnic: '22222-2222222-2', unit: 'House 954, Street 96, I-10/1', rent: 60000,
    start_date: '2026-11-01', deposit: 120000, raise_percent: 10, due_day: 5, collect_for: 'owner', owner_contact_id: owner.id, notice_months: 2, police_status: 'pending' }), 201);
  assert.equal(l.notice_months, 2); assert.equal(l.police_status, 'pending');
  const list = ok(await w.get(`/api/agreements?lease_id=${l.id}`));
  assert.equal(list.rows.length, 0);
  const dr = list.draft;
  assert.equal(dr.owner.name, 'Test Owner'); assert.equal(dr.owner.relation, 'S/O Test Father'); assert.equal(dr.tenant.cnic, '22222-2222222-2');
  assert.equal(dr.rent, 60000); assert.equal(dr.deposit, 120000); assert.equal(dr.due_to, 5); assert.equal(dr.end_date, '2027-10-31'); assert.equal(dr.notice_months, 2);
  assert.equal((await w.post('/api/agreements', { ...dr, lease_id: l.id, witnesses: [{ name: 'W', cnic: '123' }] })).status, 400, 'witness CNIC format');
  const a = ok(await w.post('/api/agreements', { ...dr, lease_id: l.id, service_days: 15,
    estamp: { no: 'ICT-TEST0001', psid: 'PSID-1', amount: 100, issue_date: iso(0), valid_until: iso(1) },
    witnesses: [{ name: 'Witness One', cnic: '33333-3333333-3' }, { name: 'Witness Two', cnic: '44444-4444444-4' }] }), 201);
  assert.equal(a.status, 'draft'); assert.match(a.agreement_no, /^TA-/); assert.equal(a.estamp_no, 'ICT-TEST0001'); assert.equal(a.data.witnesses[1].name, 'Witness Two');
  const en = isPdf(await w.get(`/api/agreements/${a.id}/pdf?lang=en`));
  const ur = isPdf(await w.get(`/api/agreements/${a.id}/pdf?lang=ur`));
  const both = isPdf(await w.get(`/api/agreements/${a.id}/pdf?lang=both`));
  assert.ok(both > en && both > ur * 0.9);
  ok(await w.put(`/api/agreements/${a.id}`, { place: 'Islamabad', layout: 'letterhead' }));
  isPdf(await w.get(`/api/agreements/${a.id}/pdf`));
  assert.equal((await w.post(`/api/agreements/${a.id}/signed`, { document_id: 999 })).status, 400, 'needs the scan on this lease');
  const up = ok(await w.upload('lease', l.id), 201);
  const s = ok(await w.post(`/api/agreements/${a.id}/signed`, { document_id: up.ids[0] }));
  assert.equal(s.status, 'signed'); assert.equal(s.signed_doc_id, up.ids[0]);
  assert.equal((await w.put(`/api/agreements/${a.id}`, { place: 'X' })).status, 400, 'signed agreements are locked');
  // an agreement already signed on government e-stamp paper outside the system: file the scan with its e-stamp details
  assert.equal((await w.post('/api/agreements/existing', { lease_id: l.id, document_id: 999 })).status, 400);
  const up2 = ok(await w.upload('lease', l.id), 201);
  const ex = ok(await w.post('/api/agreements/existing', { lease_id: l.id, document_id: up2.ids[0], agreement_date: '2026-10-28', estamp: { no: 'ICT-OUTSIDE1', valid_until: '2026-11-12' }, note: 'deed writer' }), 201);
  assert.equal(ex.status, 'signed'); assert.equal(ex.data.external, true); assert.equal(ex.estamp_no, 'ICT-OUTSIDE1'); assert.equal(ex.signed_doc_id, up2.ids[0]);
  assert.equal((await w.get(`/api/agreements/${ex.id}/pdf`)).status, 400, 'no generated PDF for an outside agreement');
  const c = ok(await w.post(`/api/agreements/${a.id}/cancel`, { reason: 'renewed' }));
  assert.equal(c.status, 'cancelled');
  // lease edit keeps the new fields
  const e = ok(await w.put(`/api/rentals/leases/${l.id}`, { police_status: 'registered', police_station: 'Test PS', police_ref: 'TR-1' }));
  assert.equal(e.police_status, 'registered'); assert.equal(e.notice_months, 2);
});

test('agreement to sell from a deal: deadline, penalties, assurances checklist, PDF and alerts', async () => {
  const w = await workspace('agreesale');
  const acc = ok(await w.get('/api/accounting/accounts')).find((x) => x.code === '1210');
  const buyer = ok(await w.post('/api/contacts', { full_name: 'Test Buyer', father_name: 'Buyer Father', phone: '03001230011', cnic: '55555-5555555-5', address: 'House 475, Gali 30' }), 201);
  const seller = ok(await w.post('/api/contacts', { full_name: 'Test Seller', father_name: 'Seller Father', phone: '03001230012', cnic: '66666-6666666-6' }), 201);
  const p = ok(await w.post('/api/properties', { title: 'Plot 11', plot_no: '11', block: 'Street 43', sector: 'I-15/2', city: 'Islamabad', property_type: 'Plot', area_size: 138, unit: 'Sq Yd', total_price: 6_600_000 }), 201);
  ok(await w.post(`/api/properties/${p.id}/publish`));
  let d = ok(await w.post('/api/deals', { contact_id: buyer.id, property_id: p.id, seller_contact_id: seller.id, stage: 'bayana', agreed_price: 6_600_000, amount: 1_000_000, method: 'Bank Transfer', txn_id: 'T1', bank: 'Meezan', account_id: acc.id }), 201);
  assert.equal(d.deadline, null);
  const meta = ok(await w.get('/api/deals/meta'));
  assert.equal(meta.assurances.length, 10);
  assert.equal((await w.put(`/api/deals/${d.id}/terms`, { seller_default_multiple: 9 })).status, 400);
  d = ok(await w.put(`/api/deals/${d.id}/terms`, { balance_due_date: iso(3), title_reference: 'Letter No. TEST/1 dated 06-Oct-2021', assurances: ['dues_paid', 'no_loan', 'bogus'] }));
  assert.equal(d.deadline.state, 'soon'); assert.equal(d.deadline.days, 3); assert.equal(d.deadline.seller_penalty, 2_000_000);
  assert.deepEqual(d.assurances.checked, ['dues_paid', 'no_loan']);
  const dr = ok(await w.get(`/api/agreements?deal_id=${d.id}`)).draft;
  assert.equal(dr.seller.name, 'Test Seller'); assert.equal(dr.buyer.relation, 'S/O Buyer Father'); assert.equal(dr.price, 6_600_000); assert.equal(dr.earnest, 1_000_000);
  assert.equal(dr.balance, 5_600_000); assert.equal(dr.balance_due_date, iso(3)); assert.match(dr.property, /Plot No\. 11.*Street 43.*Sector I-15\/2.*Islamabad.*138 Sq Yd/); assert.equal(dr.assurances.length, 10);
  assert.match(dr.earnest_method, /Bank Transfer/);
  const a = ok(await w.post('/api/agreements', { ...dr, deal_id: d.id, place: 'Islamabad', estamp: { no: 'ICT-TEST0002', valid_until: iso(3) } }), 201);
  assert.match(a.agreement_no, /^AS-/);
  isPdf(await w.get(`/api/agreements/${a.id}/pdf?lang=both`));
  const dup = ok(await w.upload('deal', d.id), 201);
  ok(await w.post('/api/agreements/existing', { deal_id: d.id, document_id: dup.ids[0], estamp: { no: 'ICT-OUTSIDE2' } }), 201);
  // the words
  const { numberWords } = await import('../src/services/agreements.js');
  assert.equal(numberWords(6_600_000), 'Six Million Six Hundred Thousand');
  assert.equal(numberWords(5_600_000), 'Five Million Six Hundred Thousand');
  assert.equal(numberWords(120_000), 'One Hundred Twenty Thousand');
  // alerts: deadline in 3 days, e-stamp lapses in 3 days
  const { forEachTenantAsync } = await import('../src/platform.js').catch(() => ({}));
  const deals = await import('../src/services/deals.js'), ag = await import('../src/services/agreements.js');
  const plat = await import('../src/platform.js');
  const runIn = plat.forEachTenantAsync || forEachTenantAsync;
  let got = { deal: 0, stamp: 0 };
  await runIn(async () => { got.deal += deals.runDealDeadlineTick().alerts; got.stamp += ag.runAgreementTick().alerts; });
  assert.ok(got.deal >= 1, 'deadline alert'); assert.ok(got.stamp >= 1, 'e-stamp alert');
  const notes = ok(await w.get('/api/notifications'));
  const items = notes.rows || notes.items || notes;
  assert.ok(items.some((n) => /due in 3 days/.test(n.title)), JSON.stringify(items.map((n) => n.title)));
  assert.ok(items.some((n) => /E-stamp lapses in 3 days/.test(n.title)));
  const before = items.length;
  await runIn(async () => { deals.runDealDeadlineTick(); ag.runAgreementTick(); });
  const again = ok(await w.get('/api/notifications'));
  assert.equal((again.rows || again.items || again).length, before, 'each alert once');
  // seller defaults: cancel records who defaulted; the penalty left is shown
  const c = ok(await w.post(`/api/deals/${d.id}/cancel`, { refund: 1_000_000, reason: 'Seller refused', default_by: 'seller', method: 'Bank Transfer', txn_id: 'R1', bank: 'Meezan', account_id: acc.id }));
  assert.equal(c.default_by, 'seller'); assert.equal(c.deadline.seller_penalty_left, 1_000_000);
});

test('Agreements page lists every agreement the person may see, with search and filters (v1.181)', async () => {
  const w = await workspace('agreeall');
  const owner = ok(await w.post('/api/contacts', { full_name: 'List Owner', phone: '03001239001' }), 201);
  const l = ok(await w.post('/api/rentals/leases', { renter_name: 'List Tenant', renter_phone: '03001239002', unit: 'Flat 7', rent: 50000, start_date: '2026-11-01', collect_for: 'owner', owner_contact_id: owner.id }), 201);
  const dr = ok(await w.get(`/api/agreements?lease_id=${l.id}`)).draft;
  const a = ok(await w.post('/api/agreements', { ...dr, lease_id: l.id }), 201);
  const all = ok(await w.get('/api/agreements/all'));
  assert.deepEqual(all.kinds, ['rent', 'sale']);
  const row = all.rows.find((r) => r.id === a.id);
  assert.ok(row, 'new agreement listed');
  assert.equal(row.kind, 'rent'); assert.equal(row.status, 'draft'); assert.equal(row.record_id, l.id);
  assert.equal(row.second_party, 'List Tenant'); assert.equal(row.first_party, 'List Owner');
  assert.equal(ok(await w.get('/api/agreements/all?q=list%20tenant')).rows.length, 1);
  assert.equal(ok(await w.get('/api/agreements/all?q=nobody-here')).rows.length, 0);
  assert.equal(ok(await w.get('/api/agreements/all?status=signed')).rows.length, 0);
  assert.equal(ok(await w.get('/api/agreements/all?kind=sale')).rows.length, 0);
});
