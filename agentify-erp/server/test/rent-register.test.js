import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-rentreg-'));
Object.assign(process.env, { ERP_DATA_DIR: dir, ERP_UPLOAD_DIR: path.join(dir, 'uploads'), ERP_DB: path.join(dir, 'test.db'), LOGIN_LIMIT: '1000', ERP_SECRETS_KEY: 'test-secrets-key-for-rent-register' });

const { createApp } = await import('../src/index.js');
const { all, get, val } = await import('../src/db.js');
const { today, addMonths } = await import('../src/util.js');
const { parseDate } = await import('../src/services/rentRegister.js');
const ExcelJS = (await import('exceljs')).default;

let server, base;
before(() => new Promise((res) => { server = createApp().listen(0, () => { base = `http://localhost:${server.address().port}`; res(); }); }));
after(() => { server.close(); });

const jar = {};
async function call(method, url, body, { form } = {}) {
  const headers = { 'X-Requested-With': 'ERP', cookie: jar.c || '' };
  if (!form) headers['Content-Type'] = 'application/json';
  const r = await fetch(base + url, { method, redirect: 'manual', headers, body: form || (body ? JSON.stringify(body) : undefined) });
  const sc = r.headers.get('set-cookie'); if (sc) jar.c = sc.split(';')[0];
  const buf = Buffer.from(await r.arrayBuffer());
  let data; try { data = JSON.parse(buf.toString('utf8')); } catch { data = buf; }
  return { status: r.status, data, headers: r.headers };
}
const bank = () => get("SELECT id FROM accounts WHERE subtype='bank' ORDER BY id LIMIT 1");
const balanced = (jid) => { const r = get('SELECT SUM(debit) d, SUM(credit) c FROM journal_lines WHERE journal_id=?', jid); assert.equal(r.d, r.c); };
const thisMonth = today().slice(0, 7);
let ownerId;

test('sign in', async () => {
  const l = await call('POST', '/api/auth/login', { identifier: 'admin@expertdevelopers.pk', password: 'Demo@12345' });
  assert.equal(l.status, 200, JSON.stringify(l.data));
});

test('dates in the formats agencies type are read', () => {
  assert.equal(parseDate('5-Nov-26'), '2026-11-05');
  assert.equal(parseDate('30-09-2027'), '2027-09-30');
  assert.equal(parseDate('Dec-26'), '2026-12-31');
  assert.equal(parseDate('Jan-27', { endOfMonth: false }), '2027-01-01');
  assert.equal(parseDate('Staff'), null);
});

test('rent can be due on a fixed day of the following month, and goes up by the yearly percentage', async () => {
  const start = `${addMonths(today(), -14).slice(0, 7)}-01`;
  const r = await call('POST', '/api/rentals/leases', { renter_name: 'Test Tenant One', renter_phone: '03001110001', unit: 'Shop 4, Blue Area', rent: 100000, start_date: start, due_day: 5, due_next_month: true, raise_percent: 10 });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const charges = all("SELECT * FROM rent_charges WHERE lease_id=? AND kind='rent' ORDER BY period_start", r.data.id);
  assert.equal(charges[0].due_date, `${addMonths(start, 1).slice(0, 7)}-05`, 'rent for a month is due on the 5th of the next month');
  assert.equal(charges[0].amount, 100000);
  const raisedFrom = addMonths(start, 12).slice(0, 7);
  for (const c of charges) assert.equal(c.amount, c.period_start.slice(0, 7) >= raisedFrom ? 110000 : 100000, `rent for ${c.period_start}`);
  assert.equal(val('SELECT COUNT(*) FROM lease_raises WHERE lease_id=?', r.data.id), 1);
  const l = get('SELECT rent, next_raise FROM leases WHERE id=?', r.data.id);
  assert.equal(l.rent, 110000);
  assert.equal(l.next_raise, addMonths(start, 24).slice(0, 7));
});

test('owner leases: commission, management fee, rent received in our bank or paid straight to the owner, and payouts', async () => {
  const owner = await call('POST', '/api/rentals/leases', { renter_name: 'Test Tenant Two', renter_phone: '03001110002', unit: 'Upper Portion, H.No 1, I-10', rent: 80000, start_date: `${thisMonth}-01`,
    collect_for: 'owner', owner_contact_id: null, mgmt_fee_pct: 5 });
  assert.equal(owner.status, 400, 'an owner is needed for a fee');
  ownerId = val("SELECT id FROM contacts WHERE full_name NOT LIKE 'Test%' ORDER BY id LIMIT 1");
  const r = await call('POST', '/api/rentals/leases', { renter_name: 'Test Tenant Two', renter_phone: '03001110002', unit: 'Upper Portion, H.No 1, I-10', rent: 80000, start_date: `${thisMonth}-01`,
    collect_for: 'owner', owner_contact_id: ownerId, mgmt_fee_pct: 5, commission_owner: 40000, commission_tenant: 40000 });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const leaseId = r.data.id;
  assert.equal(val("SELECT amount FROM rent_charges WHERE lease_id=? AND kind='commission'", leaseId), 40000, 'tenant pays a letting commission');
  assert.equal(val("SELECT amount FROM owner_entries WHERE lease_id=? AND kind='commission'", leaseId), 40000, 'owner is charged a commission');
  const rent = get("SELECT id FROM rent_charges WHERE lease_id=? AND kind='rent' ORDER BY period_start LIMIT 1", leaseId);
  const p = await call('POST', `/api/rentals/leases/${leaseId}/payments`, { amount: 80000, method: 'Cash', account_id: bank().id, charge_ids: [rent.id] });
  assert.equal(p.status, 201, JSON.stringify(p.data));
  const fee = get("SELECT * FROM owner_entries WHERE lease_id=? AND kind='fee'", leaseId);
  assert.equal(fee.amount, 4000, '5% of the rent');
  balanced(fee.journal_id);
  let st = (await call('GET', `/api/rentals/owners/${ownerId}?month=${thisMonth}`)).data;
  assert.equal(st.held, 80000 - 4000 - 40000);
  // a payout to the owner
  const po = await call('POST', `/api/rentals/owners/${ownerId}/entries`, { kind: 'payout', amount: 30000, account_id: bank().id, note: 'Transfer to owner' });
  assert.equal(po.status, 201, JSON.stringify(po.data));
  st = (await call('GET', `/api/rentals/owners/${ownerId}?month=${thisMonth}`)).data;
  assert.equal(st.held, 6000);
  assert.equal(st.payouts, 30000);
  // void the receipt: the fee goes with it
  await call('POST', `/api/rentals/payments/${p.data.id}/void`, { reason: 'test' });
  assert.equal(get('SELECT status FROM owner_entries WHERE id=?', fee.id).status, 'void');
  // paid straight to the owner: no money in our books, but the rent is settled and the fee is still due from the owner
  const journals = val('SELECT COUNT(*) FROM journals');
  const d = await call('POST', `/api/rentals/leases/${leaseId}/payments`, { amount: 80000, method: 'Other', direct_to_owner: true, charge_ids: [rent.id] });
  assert.equal(d.status, 201, JSON.stringify(d.data));
  const pay = get('SELECT * FROM rent_payments WHERE id=?', d.data.id);
  assert.equal(pay.direct_to_owner, 1);
  assert.equal(pay.journal_id, null);
  assert.equal(get('SELECT status FROM rent_charges WHERE id=?', rent.id).status, 'paid');
  assert.equal(val('SELECT COUNT(*) FROM journals'), journals + 1, 'only the fee is posted');
  const tooMuch = await call('POST', `/api/rentals/leases/${leaseId}/payments`, { amount: 999999, method: 'Other', direct_to_owner: true });
  assert.equal(tooMuch.status, 400);
  // the register shows where the rent went
  const reg = (await call('GET', `/api/rentals/register?month=${thisMonth}`)).data;
  const row = reg.rows.find((x) => x.lease_id === leaseId);
  assert.equal(row.status, 'received');
  assert.equal(row.transfer, 'Paid directly to the owner');
  assert.ok(row.deductions >= 4000 + 40000);
  assert.ok(reg.owners.some((o) => o.id === ownerId));
  const x = await call('GET', `/api/rentals/register/xlsx?month=${thisMonth}`);
  assert.equal(x.status, 200);
  const pdf = await call('GET', `/api/rentals/owners/${ownerId}/pdf?month=${thisMonth}`);
  assert.equal(pdf.status, 200);
});

test('an existing rent register imports from Excel: preview first, then the leases, payments and owner deductions', async () => {
  const acct = bank();
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Sheet1');
  const due = `5-${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(thisMonth.slice(5, 7)) - 1]}-${thisMonth.slice(2, 4)}`;
  const prev = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][(Number(thisMonth.slice(5, 7)) + 10) % 12];
  ws.addRow(['Sr No', 'Name of Tenant', 'Business Name/ Property Address', 'Owner Name', 'Rent Month', 'Total Rent', 'Due Date', 'Collection Status', 'Balance', 'Transfer To Owner', 'Expiry Of Agreement', '10 % Raise Month', 'Any Additional Payment', 'Any Deduction to Owner', 'Remarks']);
  ws.addRow([1, 'Import Tenant A', 'H.No 1251, St 92, I-10/1', 'Import Owner X', prev, 170000, due, 'Pending', 0, 'One World A/c', 'Dec-26', 'Jan-27', 0, 0, '']);
  ws.addRow([2, 'Import Tenant B', 'Upper Portion, H.No 1255, St 92, I-10/1', 'Import Owner Y', prev, 85000, due, 'Received', 0, 'Directly Transferred to Father A/c', '30-09-2027', 'Sep-27', 0, 0, '']);
  ws.addRow([3, 'Import Tenant C', 'Lower Portion, H.No 1255, St 92, I-10/1', 'Import Owner Y', prev, 78000, due, 'Received', 15000, `Received ${acct.name}`, '31-12-2026', 'Jan-27', 0, 2000, 'corner plot']);
  ws.addRow([4, 'Import Tenant D', 'Flat 9, Plot 3-N, I-9 Markaz', 'Import Owner X', prev, 20000, due, 'Pending', 0, '', 'Staff', '', 0, 0, '']);
  ws.addRow(['', '', '', '', '', 353000]);
  const buf = await wb.xlsx.writeBuffer();
  const form = () => { const f = new FormData(); f.set('file', new Blob([buf]), 'Tenants Data.xlsx'); f.set('account_id', String(acct.id)); return f; };

  const preview = await call('POST', '/api/rentals/import', null, { form: form() });
  assert.equal(preview.status, 200, JSON.stringify(preview.data));
  assert.equal(preview.data.rows.length, 4, 'the total row is skipped');
  const [a, b, c, d] = preview.data.rows;
  assert.equal(a.rent_month.slice(5), String((Number(thisMonth.slice(5, 7)) + 10) % 12 + 1).padStart(2, '0'));
  assert.equal(a.due_day, 5);
  assert.equal(a.due_next_month, true);
  assert.equal(a.expiry, '2026-12-31');
  assert.equal(a.raise_month, '2027-01');
  assert.equal(a.raise_percent, 10);
  assert.equal(b.received, true);
  assert.equal(b.direct, true);
  assert.equal(b.portion, 'First floor / upper portion');
  assert.equal(c.portion, 'Ground floor / lower portion');
  assert.equal(c.direct, false);
  assert.equal(c.account_id, acct.id);
  assert.equal(c.opening, 15000);
  assert.equal(d.expiry, null);
  assert.match(d.remarks, /Staff/);
  assert.equal(val("SELECT COUNT(*) FROM leases l JOIN contacts c ON c.id=l.contact_id WHERE c.full_name LIKE 'Import Tenant%'"), 0, 'a preview saves nothing');

  const f = form(); f.set('commit', '1');
  const done = await call('POST', '/api/rentals/import', null, { form: f });
  assert.equal(done.status, 200, JSON.stringify(done.data));
  assert.equal(done.data.created, 4, JSON.stringify(done.data.results));
  const owners = all("SELECT id, full_name FROM contacts WHERE full_name LIKE 'Import Owner%'");
  assert.equal(owners.length, 2, 'one contact per owner, however many rows');
  const lc = get("SELECT l.* FROM leases l JOIN contacts c ON c.id=l.contact_id WHERE c.full_name='Import Tenant C'");
  assert.equal(lc.collect_for, 'owner');
  assert.equal(val("SELECT amount FROM rent_charges WHERE lease_id=? AND kind='opening'", lc.id), 15000);
  assert.equal(val("SELECT COUNT(*) FROM rent_payments WHERE lease_id=? AND status='approved' AND direct_to_owner=0 AND account_id=?", lc.id, acct.id), 1);
  assert.equal(val("SELECT amount FROM owner_entries WHERE lease_id=? AND kind='deduction'", lc.id), 2000);
  const lb = get("SELECT l.* FROM leases l JOIN contacts c ON c.id=l.contact_id WHERE c.full_name='Import Tenant B'");
  assert.equal(val("SELECT direct_to_owner FROM rent_payments WHERE lease_id=? AND status='approved'", lb.id), 1);
  // importing the same sheet again creates nothing twice
  const f2 = form(); f2.set('commit', '1');
  const again = await call('POST', '/api/rentals/import', null, { form: f2 });
  assert.equal(again.data.created, 0);
});

test('tenant details and lease documents: CNIC, emergency contact, family, and uploaded records', async () => {
  const badCnic = await call('POST', '/api/rentals/leases', { renter_name: 'Test Tenant Docs', renter_phone: '03001110009', unit: 'Flat 1, G-11', rent: 30000, start_date: today(), renter_cnic: '123' });
  assert.equal(badCnic.status, 400);
  const r = await call('POST', '/api/rentals/leases', { renter_name: 'Test Tenant Docs', renter_phone: '03001110009', unit: 'Flat 1, G-11', rent: 30000, start_date: today(),
    renter_cnic: '61101-1234567-1', occupation: 'Teacher', emergency_name: 'Brother', emergency_phone: '03001110010', family_members: 'Wife, 61101-1234567-2' });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  assert.equal(r.data.cnic, '61101-1234567-1');
  assert.equal(r.data.emergency_phone, '03001110010');
  const f = new FormData();
  f.set('entity_type', 'lease'); f.set('entity_id', String(r.data.id)); f.set('category', 'Tenancy agreement (signed)');
  f.append('files', new Blob([Buffer.from('%PDF-1.4 test')], { type: 'application/pdf' }), 'agreement.pdf');
  const up = await call('POST', '/api/documents', null, { form: f });
  assert.equal(up.status, 201, JSON.stringify(up.data));
  const l = (await call('GET', `/api/rentals/leases/${r.data.id}`)).data;
  assert.deepEqual(l.documents, [{ category: 'Tenancy agreement (signed)', n: 1 }]);
  assert.equal(l.lease.family_members, 'Wife, 61101-1234567-2');
  // what was rented: optional details kept on the lease
  const u = await call('PUT', `/api/rentals/leases/${r.data.id}`, { unit_details: { portion: 'Upper portion', size: '10 Marla', furnished: 'Unfurnished', electricity_meter: '14 12345 6789012', keys: '3 keys', junk: 'x' } });
  assert.equal(u.status, 200, JSON.stringify(u.data));
  assert.deepEqual(u.data.unit_details, { portion: 'Upper portion', size: '10 Marla', furnished: 'Unfurnished', electricity_meter: '14 12345 6789012', keys: '3 keys' });
  // a rental property can be added to the inventory without a project
  const prop = await call('POST', '/api/properties', { title: 'H.No 1255, St 92, I-10/1', purpose: 'Rent', property_type: 'Houses', portion: 'Basement' });
  assert.equal(prop.status, 201, JSON.stringify(prop.data));
  assert.equal(prop.data.portion, 'Basement');
  assert.equal((await call('POST', '/api/properties', { title: 'Plot 9', purpose: 'Sell', property_type: 'Plots' })).status, 400, 'a plot for sale in a housing scheme still needs its project');
});
