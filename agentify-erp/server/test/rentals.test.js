import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-rent-'));
Object.assign(process.env, { ERP_DATA_DIR: dir, ERP_UPLOAD_DIR: path.join(dir, 'uploads'), ERP_DB: path.join(dir, 'test.db'), LOGIN_LIMIT: '1000', ERP_SECRETS_KEY: 'test-secrets-key-for-rentals' });

const { createApp } = await import('../src/index.js');
const { all, get, val, run } = await import('../src/db.js');
const { today, addDays, addMonths } = await import('../src/util.js');
const { http } = await import('../src/gateways/providers.js');
const { runRentTick } = await import('../src/services/rentals.js');

let server, base;
before(() => new Promise((res) => { server = createApp().listen(0, () => { base = `http://localhost:${server.address().port}`; res(); }); }));
after(() => { server.close(); });

async function client(identifier, portal = false) {
  const jar = {};
  const call = async (method, url, body, extra = {}, raw) => {
    const r = await fetch(base + url, { method, redirect: 'manual', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'ERP', cookie: jar.c || '', ...extra }, body: raw ?? (body ? JSON.stringify(body) : undefined) });
    const sc = r.headers.get('set-cookie'); if (sc) jar.c = sc.split(';')[0];
    const text = await r.text(); let data; try { data = JSON.parse(text); } catch { data = text; }
    return { status: r.status, data, headers: r.headers };
  };
  const l = await call('POST', '/api/auth/login', { identifier, password: 'Demo@12345', portal });
  assert.equal(l.status, 200, JSON.stringify(l.data));
  return { get: (u) => call('GET', u), post: (u, b) => call('POST', u, b || {}), put: (u, b) => call('PUT', u, b) };
}
const anon = (method, url, body, headers = {}, raw) => fetch(base + url, { method, redirect: 'manual', headers: { 'Content-Type': 'application/json', ...headers }, body: raw ?? (body ? JSON.stringify(body) : undefined) });
const bank = () => get("SELECT id FROM accounts WHERE subtype='bank' ORDER BY id LIMIT 1").id;
const balanced = (jid) => { const r = get('SELECT SUM(debit) d, SUM(credit) c FROM journal_lines WHERE journal_id=?', jid); assert.equal(r.d, r.c); return r.d; };
const credited = (jid, code) => val('SELECT COALESCE(SUM(jl.credit),0) FROM journal_lines jl JOIN accounts a ON a.id=jl.account_id WHERE jl.journal_id=? AND a.code=?', jid, code);

const RENTER = 'm.ali@example.com';
let admin, renter, leaseId, contactId;

test('a lease raises the deposit, every rent period up to the lead days, and late fees past the grace days', async () => {
  admin = await client('admin@expertdevelopers.pk');
  renter = await client(RENTER, true);
  contactId = get('SELECT contact_id FROM users WHERE email=?', RENTER).contact_id;
  const start = addMonths(today(), -2);
  const bad = await admin.post('/api/rentals/leases', { contact_id: contactId, rent: 0, start_date: start, unit: 'Flat 3B' });
  assert.equal(bad.status, 400);
  const r = await admin.post('/api/rentals/leases', { contact_id: contactId, unit: 'Flat 3B, Gulberg Heights', rent: 50000, frequency: 'monthly', start_date: start, deposit: 100000, late_fee: 2000, grace_days: 5, notes: 'internal: owner wants cash' });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  leaseId = r.data.id;
  assert.match(r.data.lease_no, /^LS-/);
  const charges = all('SELECT * FROM rent_charges WHERE lease_id=? ORDER BY due_date, id', leaseId);
  assert.equal(charges.filter((c) => c.kind === 'deposit').length, 1);
  assert.ok(charges.filter((c) => c.kind === 'rent').length >= 3, 'two past months and this month');
  assert.ok(charges.some((c) => c.kind === 'late_fee'), 'overdue rent beyond grace gets a late fee');
  // idempotent
  const n = val('SELECT COUNT(*) FROM rent_charges WHERE lease_id=?', leaseId);
  await admin.get(`/api/rentals/leases/${leaseId}`);
  await runRentTick();
  assert.equal(val('SELECT COUNT(*) FROM rent_charges WHERE lease_id=?', leaseId), n);
  for (const code of ['4600', '2650', '2660', '2670']) assert.ok(get('SELECT id FROM accounts WHERE code=?', code), code);
});

test('staff record a payment: deposit and rent are credited to the right accounts and an RR receipt is issued', async () => {
  const dep = get("SELECT id FROM rent_charges WHERE lease_id=? AND kind='deposit'", leaseId).id;
  const first = get("SELECT id FROM rent_charges WHERE lease_id=? AND kind='rent' ORDER BY due_date LIMIT 1", leaseId).id;
  const r = await admin.post(`/api/rentals/leases/${leaseId}/payments`, { amount: 150000, method: 'Cash', account_id: get("SELECT id FROM accounts WHERE subtype='cash' ORDER BY id LIMIT 1").id, charge_ids: [dep, first] });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const p = get('SELECT * FROM rent_payments WHERE id=?', r.data.id);
  assert.equal(p.status, 'approved'); assert.match(p.receipt_no, /^RR-/);
  assert.equal(balanced(p.journal_id), 150000);
  assert.equal(credited(p.journal_id, '2660'), 100000);
  assert.equal(credited(p.journal_id, '4600'), 50000);
  assert.equal(get('SELECT status FROM rent_charges WHERE id=?', dep).status, 'paid');
  const pdf = await fetch(`${base}/api/rentals/payments/${p.id}/pdf`, { headers: { 'X-Requested-With': 'ERP' } });
  assert.equal(pdf.status, 401, 'needs a session');
});

test('the renter sees only their own, renter-safe lease data and reports a payment that staff verify', async () => {
  const v = (await renter.get('/api/portal/rent')).data;
  const l = v.leases.find((x) => x.id === leaseId);
  assert.ok(l);
  assert.equal(l.notes, undefined); assert.equal(l.owner_name, undefined); assert.equal(l.collect_for, undefined);
  assert.ok(l.charges.length > 0); assert.ok(l.ledger.length > 0);
  const open = l.charges.filter((c) => c.state === 'overdue');
  // a lease that is not theirs
  const other = get("SELECT id FROM contacts WHERE id<>? ORDER BY id LIMIT 1", contactId).id;
  const foreign = (await admin.post('/api/rentals/leases', { contact_id: other, unit: 'Shop 4', rent: 30000, start_date: today() })).data.id;
  const fc = get('SELECT id FROM rent_charges WHERE lease_id=?', foreign).id;
  assert.equal((await renter.post('/api/portal/rent/payments', { lease_id: foreign, charge_ids: [fc], method: 'Cash' })).status, 404);
  assert.equal((await renter.post('/api/portal/rent/payments', { lease_id: leaseId, charge_ids: [fc], method: 'Cash' })).status, 404);

  const rep = await renter.post('/api/portal/rent/payments', { lease_id: leaseId, charge_ids: open.map((c) => c.id), method: 'Easypaisa', txn_id: 'EP-RENT-1', bank: 'Easypaisa', amount: l.open_total + 50000 });
  assert.equal(rep.status, 201, JSON.stringify(rep.data));
  assert.match(rep.data.ref, /^RNT-/);
  assert.equal((await renter.post('/api/portal/rent/payments', { lease_id: leaseId, charge_ids: [open[0].id], method: 'Cash' })).status, 400, 'already being checked');
  assert.equal((await renter.post('/api/portal/rent/payments', { lease_id: leaseId, method: 'Easypaisa', txn_id: 'ep rent 1', bank: 'Easypaisa', amount: 10 })).status, 400, 'same transaction id');
  const states = (await renter.get('/api/portal/rent')).data.leases.find((x) => x.id === leaseId).charges.filter((c) => open.some((o) => o.id === c.id)).map((c) => c.state);
  assert.ok(states.every((s) => s === 'in_process'));

  const q = (await admin.get('/api/rentals/payments')).data;
  assert.ok(q.open >= 1);
  assert.equal((await admin.post(`/api/rentals/payments/${rep.data.id}/verifying`)).status, 200);
  assert.equal((await admin.post(`/api/rentals/payments/${rep.data.id}/approve`, { account_id: bank() })).status, 400, 'needs where it was verified');
  const ok = await admin.post(`/api/rentals/payments/${rep.data.id}/approve`, { account_id: bank(), verified_channel: 'Easypaisa account' });
  assert.equal(ok.status, 200, JSON.stringify(ok.data));
  const p = get('SELECT * FROM rent_payments WHERE id=?', rep.data.id);
  assert.equal(p.unapplied > 0, true, 'paid ahead is kept as advance');
  assert.ok(credited(p.journal_id, '2670') > 0);
  balanced(p.journal_id);
  for (const c of open) assert.equal(get('SELECT status FROM rent_charges WHERE id=?', c.id).status, 'paid');
  assert.ok(all('SELECT * FROM notifications WHERE user_id=(SELECT id FROM users WHERE email=?) AND title LIKE ?', RENTER, 'Rent received%').length);
  const mine = await fetch(`${base}/api/portal/rent/receipts/${foreign}/pdf`);
  assert.equal(mine.status, 401);
});

test('advance rent settles the next charge when it is raised; voiding a receipt reopens its charges and reverses the books', async () => {
  const credit = val("SELECT SUM(unapplied) FROM rent_payments WHERE lease_id=? AND status='approved'", leaseId);
  const before = val("SELECT COUNT(*) FROM rent_charges WHERE lease_id=? AND kind='rent'", leaseId);
  await admin.put('/api/rentals/settings', { lead_days: 40 });
  await runRentTick();
  assert.ok(val("SELECT COUNT(*) FROM rent_charges WHERE lease_id=? AND kind='rent'", leaseId) > before);
  assert.ok(val("SELECT SUM(unapplied) FROM rent_payments WHERE lease_id=? AND status='approved'", leaseId) < credit, 'advance applied');
  await admin.put('/api/rentals/settings', { lead_days: 7 });

  const p = get("SELECT * FROM rent_payments WHERE lease_id=? AND source='portal' AND status='approved'", leaseId);
  const settled = all('SELECT charge_id FROM rent_allocations WHERE payment_id=?', p.id).map((x) => x.charge_id);
  assert.equal((await admin.post(`/api/rentals/payments/${p.id}/void`, {})).status, 400, 'reason required');
  assert.equal((await admin.post(`/api/rentals/payments/${p.id}/void`, { reason: 'Wrong lease' })).status, 200);
  assert.equal(get('SELECT status FROM rent_payments WHERE id=?', p.id).status, 'void');
  for (const id of settled) assert.notEqual(get('SELECT status FROM rent_charges WHERE id=?', id).status, 'paid');
  assert.ok(get('SELECT id FROM journals WHERE reversal_of=?', p.journal_id));
});

test('reminders: the renter is told once per day; staff can send a WhatsApp reminder only with a template', async () => {
  const uid = get('SELECT id FROM users WHERE email=?', RENTER).id;
  await runRentTick(); await runRentTick();
  assert.equal(val("SELECT COUNT(*) FROM notifications WHERE user_id=? AND dedupe=?", uid, `rent-${leaseId}:${today()}`), 1);
  const r = await admin.post(`/api/rentals/leases/${leaseId}/remind`, { channel: 'whatsapp' });
  assert.equal(r.status, 400); assert.match(r.data.error, /template/i);
  assert.ok(get("SELECT id FROM rent_followups WHERE lease_id=? AND channel='whatsapp' AND status='failed'", leaseId));
  const ov = (await admin.get('/api/rentals/overview')).data;
  assert.ok(ov.active_leases >= 2); assert.ok(ov.overdue > 0); assert.ok(ov.due.length > 0);
});

test('online rent payment posts the rent receipt only after the provider confirms', async () => {
  const sent = []; let script = () => ({ body: {} });
  http.fetch = async (url, opts = {}) => { sent.push(String(url)); const a = script(String(url), opts); return { ok: a.ok !== false, status: a.status || 200, json: async () => a.body }; };
  script = () => ({ body: { livemode: true } });
  assert.equal((await admin.put('/api/gateways/stripe', { secret_key: `sk_live_${'a'.repeat(20)}`, webhook_secret: 'whsec_gw', mode: 'live' })).status, 200);
  const c = (await renter.get('/api/portal/rent')).data.leases.find((x) => x.id === leaseId).charges.find((x) => ['overdue', 'due'].includes(x.state));
  script = () => ({ body: { id: 'cs_rent_1', url: 'https://pay' } });
  const co = await renter.post('/api/portal/rent/pay-online', { provider: 'stripe', lease_id: leaseId, charge_ids: [c.id], amount: 1 });
  assert.equal(co.status, 201, JSON.stringify(co.data));
  const k = get('SELECT * FROM pay_checkouts WHERE token=?', co.data.token);
  assert.equal(k.lease_id, leaseId); assert.equal(k.amount, c.remaining, 'amount from the charges, not the browser');
  const ev = { id: 'evt_rent_1', type: 'checkout.session.completed', data: { object: { id: 'cs_rent_1', client_reference_id: k.token } } };
  const raw = JSON.stringify(ev), t = Math.floor(Date.now() / 1000);
  const headers = { 'Stripe-Signature': `t=${t},v1=${crypto.createHmac('sha256', 'whsec_gw').update(`${t}.${raw}`).digest('hex')}` };
  script = () => ({ body: { id: 'cs_rent_1', client_reference_id: k.token, payment_status: 'paid', amount_total: k.minor_amount, currency: k.currency.toLowerCase(), payment_intent: 'pi_rent' } });
  assert.equal((await anon('POST', '/api/hooks/pay/stripe', null, headers, raw)).status, 200);
  assert.equal((await anon('POST', '/api/hooks/pay/stripe', null, headers, raw)).status, 200);
  const rp = all("SELECT * FROM rent_payments WHERE checkout_id=?", k.id);
  assert.equal(rp.length, 1); assert.equal(rp[0].status, 'approved'); assert.equal(rp[0].source, 'online');
  assert.equal(get('SELECT status FROM rent_charges WHERE id=?', c.id).status, 'paid');
  const back = await anon('GET', `/api/hooks/pay/return/stripe/${k.token}`);
  assert.match(back.headers.get('location'), /^\/portal\/rent\?gw=/);
  assert.equal(get('SELECT receipt_id FROM pay_checkouts WHERE id=?', k.id).receipt_id, null, 'no sales receipt for rent');
  assert.ok(addDays(today(), 0));
});
