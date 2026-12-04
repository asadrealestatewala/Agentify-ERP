import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-rentowner-'));
Object.assign(process.env, { ERP_DATA_DIR: dir, ERP_UPLOAD_DIR: path.join(dir, 'uploads'), ERP_DB: path.join(dir, 'test.db'), LOGIN_LIMIT: '1000', ERP_SECRETS_KEY: 'test-secrets-key-for-rent-owner' });

const { createApp } = await import('../src/index.js');
const { all, get, val } = await import('../src/db.js');
const { today, addMonths } = await import('../src/util.js');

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

test('sign in', async () => {
  const l = await call('POST', '/api/auth/login', { identifier: 'admin@expertdevelopers.pk', password: 'Demo@12345' });
  assert.equal(l.status, 200, JSON.stringify(l.data));
});

const ownerIds = () => val("SELECT id FROM contacts WHERE full_name NOT LIKE 'Test%' ORDER BY id LIMIT 1");
const owners = async () => (await call('GET', '/api/rentals/owners')).data.rows.map((o) => o.id);
const registerRow = async (leaseId) => (await call('GET', `/api/rentals/register?month=${thisMonth}`)).data.rows.find((r) => r.lease_id === leaseId);

test('an owner with no account entries is removed from the lease by choosing Us', async () => {
  const ownerId = ownerIds();
  const r = await call('POST', '/api/rentals/leases', { renter_name: 'Test Renter Remove', renter_phone: '03001110021', unit: 'House 1251, I-10/1', rent: 90000, start_date: `${thisMonth}-01`, collect_for: 'owner', owner_contact_id: ownerId });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  assert.equal((await registerRow(r.data.id)).owner_id, ownerId);
  assert.ok((await owners()).includes(ownerId));
  // the form keeps the old owner id in its state when switching to Us; the server must still drop it
  const u = await call('PUT', `/api/rentals/leases/${r.data.id}`, { collect_for: 'agency', owner_contact_id: ownerId });
  assert.equal(u.status, 200, JSON.stringify(u.data));
  assert.equal(val('SELECT owner_contact_id FROM leases WHERE id=?', r.data.id), null);
  const row = await registerRow(r.data.id);
  assert.equal(row.owner_id, null); assert.equal(row.owner_name, 'Our property');
  assert.ok(!(await owners()).includes(ownerId), 'the owner leaves the Owners list once no lease is theirs');
  assert.ok(get("SELECT 1 FROM audit_log WHERE action='Updated lease' AND detail LIKE '%owner%removed%'"), 'removal is in the audit log');
  assert.ok(get('SELECT id FROM contacts WHERE id=?', ownerId), 'the owner contact itself is not deleted');
});

test('an owner with live account entries for the lease is not removed, and the message names them', async () => {
  const ownerId = ownerIds();
  const r = await call('POST', '/api/rentals/leases', { renter_name: 'Test Renter Blocked', renter_phone: '03001110022', unit: 'Flat 2, I-8', rent: 60000, start_date: `${thisMonth}-01`, collect_for: 'owner', owner_contact_id: ownerId, commission_owner: 15000 });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const u = await call('PUT', `/api/rentals/leases/${r.data.id}`, { collect_for: 'agency' });
  assert.equal(u.status, 400);
  assert.match(u.data.error, /letting commission/i);
  assert.match(u.data.error, /Void them/);
  assert.equal(val('SELECT owner_contact_id FROM leases WHERE id=?', r.data.id), ownerId, 'nothing changed');
  // after voiding the entry the owner can be removed
  const e = get('SELECT id FROM owner_entries WHERE lease_id=?', r.data.id);
  const v = await call('POST', `/api/rentals/owner-entries/${e.id}/void`, { reason: 'Wrong owner' });
  assert.equal(v.status, 200, JSON.stringify(v.data));
  const u2 = await call('PUT', `/api/rentals/leases/${r.data.id}`, { collect_for: 'agency' });
  assert.equal(u2.status, 200, JSON.stringify(u2.data));
  assert.equal(val('SELECT owner_contact_id FROM leases WHERE id=?', r.data.id), null);
});

test('a lease entered by mistake is deleted; one with a confirmed payment is not, and the message says what to void', async () => {
  const r = await call('POST', '/api/rentals/leases', { renter_name: 'Test Renter Mistake', renter_phone: '03001110023', unit: 'Flat 9, G-11', rent: 40000, start_date: `${thisMonth}-01`, deposit: 50000 });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const id = r.data.id, contactId = r.data.contact_id;
  const charge = get("SELECT id FROM rent_charges WHERE lease_id=? AND kind='rent' ORDER BY period_start LIMIT 1", id);
  const p = await call('POST', `/api/rentals/leases/${id}/payments`, { amount: 40000, method: 'Cash', account_id: bank().id, charge_ids: [charge.id] });
  assert.equal(p.status, 201, JSON.stringify(p.data));
  let d = await call('DELETE', `/api/rentals/leases/${id}`);
  assert.equal(d.status, 400);
  assert.match(d.data.error, /1 confirmed rent payment/);
  assert.match(d.data.error, /End lease/);
  assert.ok(get('SELECT id FROM leases WHERE id=?', id), 'nothing deleted');
  const v = await call('POST', `/api/rentals/payments/${p.data.id}/void`, { reason: 'Entered by mistake' });
  assert.equal(v.status, 200, JSON.stringify(v.data));
  d = await call('DELETE', `/api/rentals/leases/${id}`);
  assert.equal(d.status, 200, JSON.stringify(d.data));
  assert.equal(get('SELECT id FROM leases WHERE id=?', id), undefined);
  assert.equal(val('SELECT COUNT(*) FROM rent_charges WHERE lease_id=?', id), 0);
  assert.equal(val('SELECT COUNT(*) FROM rent_payments WHERE lease_id=?', id), 0);
  assert.ok(get('SELECT id FROM contacts WHERE id=?', contactId), 'the tenant contact is kept');
  assert.ok(!(await call('GET', `/api/rentals/register?month=${thisMonth}`)).data.rows.some((x) => x.lease_id === id), 'gone from the register');
  assert.ok(get("SELECT 1 FROM audit_log WHERE action='Deleted lease' AND entity_id=?", String(id)));
});

test('a lease with owner account entries cannot be deleted until they are voided', async () => {
  const r = await call('POST', '/api/rentals/leases', { renter_name: 'Test Renter Owner Del', renter_phone: '03001110024', unit: 'Flat 10, G-11', rent: 40000, start_date: `${thisMonth}-01`, collect_for: 'owner', owner_contact_id: ownerIds(), commission_owner: 10000 });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const d = await call('DELETE', `/api/rentals/leases/${r.data.id}`);
  assert.equal(d.status, 400);
  assert.match(d.data.error, /owner account entries/);
  const e = get('SELECT id FROM owner_entries WHERE lease_id=?', r.data.id);
  await call('POST', `/api/rentals/owner-entries/${e.id}/void`, { reason: 'Test' });
  const d2 = await call('DELETE', `/api/rentals/leases/${r.data.id}`);
  assert.equal(d2.status, 200, JSON.stringify(d2.data));
  assert.equal(val('SELECT lease_id FROM owner_entries WHERE id=?', e.id), null, 'the voided entry stays on the owner history');
});
