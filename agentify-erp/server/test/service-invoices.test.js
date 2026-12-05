// Client invoices for services (console) -> workspace Plan & billing, unbilled charges billed later, paid/unpaid/cancel, and feedback.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-si-'));
Object.assign(process.env, { ERP_DATA_DIR: dir, ERP_UPLOAD_DIR: path.join(dir, 'uploads'), ERP_DB: path.join(dir, 'legacy.db'), ERP_PLATFORM_DB: path.join(dir, 'platform.db'),
  ERP_BASE_DOMAIN: 'erp.test', ERP_DEMO: '0', ADMIN_EMAIL: 'owner@legacy.test', ADMIN_PASSWORD: 'Legacy@12345', LOGIN_LIMIT: '1000', SIGNUP_LIMIT: '1000', ERP_MAIL_QUIET: '1',
  ERP_SECRETS_KEY: 'test-secrets-key-0123456789', PLATFORM_ADMIN_EMAIL: 'Admin@Agentify.test', PLATFORM_ADMIN_PASSWORD: 'Console@12345', BILLING_PROVIDER: 'manual' });

const { createApp } = await import('../src/index.js');
const { platformDb } = await import('../src/platform.js');
const db = await import('../src/db.js');
let server, port;
before(() => new Promise((res) => { server = createApp().listen(0, () => { port = server.address().port; res(); }); }));
after(async () => { server.close(); db.closeDbs(); });
const call = (host, method, url, body, headers = {}) => new Promise((resolve, reject) => {
  const data = body ? JSON.stringify(body) : null;
  const req = http.request({ host: '127.0.0.1', port, path: url, method, headers: { Host: host, 'Content-Type': 'application/json', 'X-Requested-With': 'ERP', ...headers, ...(data ? { 'Content-Length': Buffer.byteLength(data) } : {}) } }, (res) => {
    const chunks = []; res.on('data', (c) => chunks.push(c));
    res.on('end', () => { const buf = Buffer.concat(chunks); let d; try { d = JSON.parse(buf.toString()); } catch { d = buf; } resolve({ status: res.statusCode, data: d, cookie: (res.headers['set-cookie'] || [])[0]?.split(';')[0] }); });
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
  return { host, get: f('GET'), post: f('POST'), id: platformDb().prepare('SELECT id FROM tenants WHERE slug=?').get(slug).id };
}
let con;
const C = (m, u, b) => call('erp.test', m, `/api/platform/admin${u}`, b, { cookie: con });

test('issue an invoice, log a charge to bill later, and the workspace sees both with PDFs', async () => {
  const w = await workspace('oneworld');
  const other = await workspace('nosy');
  con = (await call('erp.test', 'POST', '/api/platform/admin/login', { email: 'admin@agentify.test', password: 'Console@12345' })).cookie;
  // the first invoice, already paid by bank transfer
  const first = await C('POST', '/service-billing/invoices', { tenant_id: w.id, number: 'AERP-INV-2026-1201', issue_date: '2026-12-02', billed_attn: 'Najaf', status: 'paid', paid: { method: 'Bank transfer', reference: 'STAN 489445', date: '2026-12-02' },
    subscription: { plan: 'Agency Pro', interval: 'Monthly', from: '2026-12-02', to: '2027-01-08', note: 'incl. 1 week free' },
    lines: [{ service: 'subscription', title: 'Agentify ERP - Agency Pro plan', qty: 1, unit_price: 18000 }, { service: 'subscription', title: 'Complimentary 1 week free', free: true, unit_price: 999 }] });
  assert.equal(first.status, 201, JSON.stringify(first.data));
  assert.equal(first.data.total, 18000); assert.equal(first.data.status, 'paid');
  assert.equal((await C('POST', '/service-billing/invoices', { tenant_id: w.id, number: 'AERP-INV-2026-1201', lines: [{ service: 'other', unit_price: 1 }] })).status, 400); // number taken
  // training + customisation done, not billed yet
  const t1 = await C('POST', '/service-billing/charges', { tenant_id: w.id, service: 'onsite_training', title: 'Onsite training', unit_price: 2000, ask_feedback: true });
  const t2 = await C('POST', '/service-billing/charges', { tenant_id: w.id, service: 'customisation', title: 'Account setup customisation', unit_price: 1500 });
  assert.equal(t1.status, 201); assert.equal(t2.status, 201);
  let ov = (await C('GET', `/service-billing?tenant_id=${w.id}`)).data;
  assert.equal(ov.unbilled.length, 2); assert.equal(ov.totals.PKR.unbilled, 3500);
  // the workspace sees nothing unbilled
  let mine = (await w.get('/api/billing')).data;
  assert.equal(mine.service_invoices.length, 1);
  // a charge of one workspace cannot go on another workspace's invoice
  assert.equal((await C('POST', '/service-billing/invoices', { tenant_id: other.id, charge_ids: [t1.data.id] })).status, 400);
  // preview is a PDF and saves nothing
  const pv = await C('POST', '/service-billing/preview', { tenant_id: w.id, charge_ids: [t1.data.id, t2.data.id] });
  assert.equal(pv.status, 200); assert.equal(pv.data.toString('latin1', 0, 5), '%PDF-');
  assert.equal((await C('GET', `/service-billing?tenant_id=${w.id}`)).data.unbilled.length, 2);
  const later = await C('POST', '/service-billing/invoices', { tenant_id: w.id, issue_date: '2026-12-05', charge_ids: [t1.data.id, t2.data.id], ask_feedback: true });
  assert.equal(later.status, 201, JSON.stringify(later.data));
  assert.equal(later.data.number, 'AERP-INV-2026-1202'); assert.equal(later.data.total, 3500); assert.equal(later.data.status, 'unpaid');
  ov = (await C('GET', `/service-billing?tenant_id=${w.id}`)).data;
  assert.equal(ov.unbilled.length, 0); assert.equal(ov.totals.PKR.unpaid, 3500);
  mine = (await w.get('/api/billing')).data;
  assert.equal(mine.service_invoices.length, 2);
  assert.deepEqual(mine.service_invoices.map((i) => i.number), ['AERP-INV-2026-1202', 'AERP-INV-2026-1201']);
  assert.match(mine.service_invoices[0].services, /Onsite setup and training/);
  const pdf = await w.get(`/api/billing/service-invoices/${later.data.id}/pdf`);
  assert.equal(pdf.status, 200); assert.equal(pdf.data.toString('latin1', 0, 5), '%PDF-');
  // another workspace cannot read it
  assert.equal((await other.get(`/api/billing/service-invoices/${later.data.id}/pdf`)).status, 404);
  assert.equal((await other.get('/api/billing')).data.service_invoices.length, 0);
  // statement includes the service invoices
  const st = (await w.get('/api/billing/statement?format=csv')).data.toString();
  assert.match(st, /AERP-INV-2026-1202/);
  // mark paid, then cancel is refused until unpaid; cancelling returns charges to unbilled
  assert.equal((await C('POST', `/service-billing/invoices/${later.data.id}/paid`, { method: 'Raast', reference: 'R-1' })).data.status, 'paid');
  assert.equal((await C('POST', `/service-billing/invoices/${later.data.id}/void`, { reason: 'wrong price' })).status, 400);
  assert.equal((await C('POST', `/service-billing/invoices/${later.data.id}/paid`, { paid: false })).data.status, 'unpaid');
  assert.equal((await C('POST', `/service-billing/invoices/${later.data.id}/void`, { reason: 'wrong price' })).data.status, 'void');
  assert.equal((await C('GET', `/service-billing?tenant_id=${w.id}`)).data.unbilled.length, 2);
});

test('feedback: the workspace answers once and the console sees the rating', async () => {
  const w = await workspace('rateme');
  const ask = await C('POST', '/service-feedback', { tenant_id: w.id, service: 'onsite_training', title: 'Onsite training on 4 December' });
  assert.equal(ask.status, 201);
  assert.equal((await w.get('/api/billing/status')).data.feedback_pending, 1);
  const fb = (await w.get('/api/billing/feedback')).data;
  assert.equal(fb[0].status, 'requested');
  assert.equal((await w.post(`/api/billing/feedback/${ask.data.id}`, { rating: 9 })).status, 400);
  const ok = await w.post(`/api/billing/feedback/${ask.data.id}`, { rating: 4, experience: 'Clear and practical', suggestions: 'Add a printed handout' });
  assert.equal(ok.status, 200, JSON.stringify(ok.data));
  assert.equal((await w.post(`/api/billing/feedback/${ask.data.id}`, { rating: 5 })).status, 400);
  assert.equal((await w.get('/api/billing/status')).data.feedback_pending, 0);
  const all = (await C('GET', '/service-feedback')).data;
  const mine = all.feedback.find((f) => f.id === ask.data.id);
  assert.equal(mine.rating, 4); assert.equal(mine.suggestions, 'Add a printed handout');
  assert.ok(all.average >= 1);
});
