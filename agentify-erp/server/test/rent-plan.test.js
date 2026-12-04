// Bulk waive, editing one charge, and the custom rent plan (v1.166).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-rentplan-'));
Object.assign(process.env, { ERP_DATA_DIR: dir, ERP_UPLOAD_DIR: path.join(dir, 'uploads'), ERP_DB: path.join(dir, 'test.db'), LOGIN_LIMIT: '1000', ERP_SECRETS_KEY: 'test-secrets-key-for-rent-plan' });

const { createApp } = await import('../src/index.js');
const { all, get, val } = await import('../src/db.js');
const { today, addMonths } = await import('../src/util.js');
const { generateCharges } = await import('../src/services/rentals.js');

let server, base;
before(() => new Promise((res) => { server = createApp().listen(0, () => { base = `http://localhost:${server.address().port}`; res(); }); }));
after(() => { server.close(); });

async function client(identifier) {
  const jar = {};
  const call = async (method, url, body) => {
    const r = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'ERP', cookie: jar.c || '' }, body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.get('set-cookie'); if (sc) jar.c = sc.split(';')[0];
    const text = await r.text(); let data; try { data = JSON.parse(text); } catch { data = text; }
    return { status: r.status, data };
  };
  const l = await call('POST', '/api/auth/login', { identifier, password: 'Demo@12345' });
  assert.equal(l.status, 200, JSON.stringify(l.data));
  return { get: (u) => call('GET', u), post: (u, b) => call('POST', u, b || {}), put: (u, b) => call('PUT', u, b) };
}

let admin, leaseId;
const month = (d) => d.slice(0, 7);
const rentRows = () => all("SELECT * FROM rent_charges WHERE lease_id=? AND kind='rent' ORDER BY due_date, id", leaseId);

test('bulk waive: several overdue charges in one go, with a reason; part-paid ones are skipped and reported', async () => {
  admin = await client('admin@expertdevelopers.pk');
  const r = await admin.post('/api/rentals/leases', { renter_name: 'Plan Tenant', renter_phone: '03001234567', unit: 'House 12, Street 4', rent: 100000, frequency: 'monthly', start_date: `${month(addMonths(today(), -5))}-05`, deposit: 50000 });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  leaseId = r.data.id;
  const open = (await admin.get(`/api/rentals/leases/${leaseId}`)).data.charges;
  assert.ok(open.length >= 6, 'deposit and several rent months');
  const rents = open.filter((c) => c.kind === 'rent');
  // part-pay the first rent month so it cannot be waived
  const bank = get("SELECT id FROM accounts WHERE subtype='bank' ORDER BY id LIMIT 1").id;
  const pay = await admin.post(`/api/rentals/leases/${leaseId}/payments`, { amount: 30000, method: 'Cash', account_id: bank, charge_ids: [rents[0].id], paid_date: today() });
  assert.equal(pay.status, 201, JSON.stringify(pay.data));

  assert.equal((await admin.post(`/api/rentals/leases/${leaseId}/charges/waive`, { charge_ids: [rents[1].id] })).status, 400, 'reason required');
  assert.equal((await admin.post(`/api/rentals/leases/${leaseId}/charges/waive`, { charge_ids: [], reason: 'x' })).status, 400);
  const pick = [rents[0].id, rents[1].id, rents[2].id];
  const w = await admin.post(`/api/rentals/leases/${leaseId}/charges/waive`, { charge_ids: pick, reason: 'Owner agreed to forgive these months' });
  assert.equal(w.status, 200, JSON.stringify(w.data));
  assert.equal(w.data.waived, 2);
  assert.equal(w.data.amount, 200000);
  assert.equal(w.data.skipped.length, 1);
  assert.match(w.data.skipped[0].reason, /part paid/);
  assert.equal(get('SELECT status FROM rent_charges WHERE id=?', rents[1].id).status, 'waived');
  assert.equal(get('SELECT waived_reason FROM rent_charges WHERE id=?', rents[2].id).waived_reason, 'Owner agreed to forgive these months');
  assert.equal(get('SELECT status FROM rent_charges WHERE id=?', rents[0].id).status, 'partial');
  assert.ok(val("SELECT COUNT(*) FROM audit_log WHERE action='Waived lease charges'") >= 1);
  // a charge of another lease cannot be slipped in
  const other = get('SELECT id FROM rent_charges WHERE lease_id<>? LIMIT 1', leaseId);
  if (other) assert.equal((await admin.post(`/api/rentals/leases/${leaseId}/charges/waive`, { charge_ids: [other.id], reason: 'x' })).status, 404);
});

test('edit one open charge: amount, due date and label, never below what is paid', async () => {
  const c = rentRows().find((x) => x.status === 'pending');
  assert.equal((await admin.put(`/api/rentals/charges/${c.id}`, { amount: 80000 })).status, 400, 'reason required');
  const e = await admin.put(`/api/rentals/charges/${c.id}`, { amount: 80000, due_date: c.due_date, note: 'Rent (discounted month)', reason: 'Discount for repairs' });
  assert.equal(e.status, 200, JSON.stringify(e.data));
  const after = get('SELECT * FROM rent_charges WHERE id=?', c.id);
  assert.equal(after.amount, 80000);
  assert.equal(after.note, 'Rent (discounted month)');
  const partial = rentRows().find((x) => x.status === 'partial');
  assert.equal((await admin.put(`/api/rentals/charges/${partial.id}`, { amount: 10000, reason: 'x' })).status, 400, 'cannot go below paid');
  const lbl = (await admin.get(`/api/rentals/leases/${leaseId}`)).data.charges.find((x) => x.id === c.id).label;
  assert.equal(lbl, 'Rent (discounted month)');
});

test('custom rent plan: own rows with step-ups and a one-off charge replace the repeating rent', async () => {
  const before = (await admin.get(`/api/rentals/leases/${leaseId}/plan`)).data;
  assert.equal(before.billing, 'standard');
  const last = before.last_rent_month;
  assert.ok(last);
  // a month that already has rent is refused
  const dup = await admin.put(`/api/rentals/leases/${leaseId}/plan`, { billing: 'custom', items: [{ kind: 'rent', amount: 1, due_date: `${last}-05` }] });
  assert.equal(dup.status, 400);
  assert.match(dup.data.error, /already charged/);
  const m = (k) => month(addMonths(`${last}-01`, k));
  const items = [
    { kind: 'rent', amount: 100000, due_date: `${m(1)}-05`, period_start: `${m(1)}-01` },
    { kind: 'rent', amount: 100000, due_date: `${m(2)}-05`, period_start: `${m(2)}-01` },
    { kind: 'rent', amount: 120000, due_date: `${m(3)}-05`, period_start: `${m(3)}-01`, label: 'Rent after renovation' },
    { kind: 'other', amount: 15000, due_date: `${m(2)}-10`, label: 'Annual maintenance' },
  ];
  assert.equal((await admin.put(`/api/rentals/leases/${leaseId}/plan`, { billing: 'custom', items: [{ kind: 'other', amount: 5, due_date: `${m(1)}-01` }] })).status, 400, 'other needs a label');
  const s = await admin.put(`/api/rentals/leases/${leaseId}/plan`, { billing: 'custom', items });
  assert.equal(s.status, 200, JSON.stringify(s.data));
  assert.equal(s.data.billing, 'custom');
  assert.equal(s.data.items.length, 4);
  // standard rent no longer runs ahead; plan rows become charges once due
  const n = rentRows().length;
  generateCharges(leaseId, { upto: `${m(6)}-28` });
  const rows = rentRows();
  assert.equal(rows.length, n + 3, 'only the three plan rent rows, no standard months');
  assert.deepEqual(rows.slice(-3).map((r) => r.amount), [100000, 100000, 120000]);
  assert.equal(rows[rows.length - 1].note, 'Rent after renovation');
  assert.ok(get("SELECT 1 FROM rent_charges WHERE lease_id=? AND kind='other' AND note='Annual maintenance'", leaseId));
  // idempotent
  generateCharges(leaseId, { upto: `${m(6)}-28` });
  assert.equal(rentRows().length, n + 3);
  const plan = (await admin.get(`/api/rentals/leases/${leaseId}/plan`)).data;
  assert.equal(plan.items.filter((i) => i.charged).length, 4);
});

test('switching back to standard picks the rent up after the plan ends, with no double month', async () => {
  const s = await admin.put(`/api/rentals/leases/${leaseId}/plan`, { billing: 'standard' });
  assert.equal(s.status, 200, JSON.stringify(s.data));
  const l = get('SELECT * FROM leases WHERE id=?', leaseId);
  assert.equal(l.billing, 'standard');
  assert.ok(l.auto_from);
  const lastPlan = rentRows().slice(-1)[0].period_start;
  generateCharges(leaseId, { upto: addMonths(lastPlan, 3) });
  const months = rentRows().filter((r) => r.status !== 'waived').map((r) => month(r.period_start));
  assert.equal(new Set(months).size, months.length, 'each month billed once');
  assert.ok(rentRows().some((r) => r.gen_key?.startsWith('rent:') && r.period_start > lastPlan), 'standard rent resumed');
});
