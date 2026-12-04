// Deleting a contact that a lease, rent payment or owner account still points at used to break the database's links
// and show "Internal server error". It must now be refused with a plain reason, and plain contacts still delete.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-contact-del-'));
Object.assign(process.env, { ERP_DATA_DIR: dir, ERP_UPLOAD_DIR: path.join(dir, 'uploads'), ERP_DB: path.join(dir, 'test.db'), LOGIN_LIMIT: '1000', ERP_SECRETS_KEY: 'test-secrets-key-for-contact-delete' });

const { createApp } = await import('../src/index.js');
const { get, val } = await import('../src/db.js');
const { today } = await import('../src/util.js');
const { mergeContacts } = await import('../src/services/leadDedupe.js');

let server, base;
before(() => new Promise((res) => { server = createApp().listen(0, () => { base = `http://localhost:${server.address().port}`; res(); }); }));
after(() => { server.close(); });

const jar = {};
async function call(method, url, body) {
  const r = await fetch(base + url, { method, headers: { 'X-Requested-With': 'ERP', 'Content-Type': 'application/json', cookie: jar.c || '' }, body: body ? JSON.stringify(body) : undefined });
  const sc = r.headers.get('set-cookie'); if (sc) jar.c = sc.split(';')[0];
  return { status: r.status, data: await r.json().catch(() => null) };
}
const newContact = async (name, phone) => { const r = await call('POST', '/api/contacts', { full_name: name, phone }); assert.equal(r.status, 201, JSON.stringify(r.data)); return r.data.id; };
const lease = async (body) => { const r = await call('POST', '/api/rentals/leases', { unit: 'Shop 1', rent: 50000, start_date: `${today().slice(0, 7)}-01`, ...body }); assert.equal(r.status, 201, JSON.stringify(r.data)); return r.data; };

test('sign in', async () => {
  const l = await call('POST', '/api/auth/login', { identifier: 'admin@expertdevelopers.pk', password: 'Demo@12345' });
  assert.equal(l.status, 200, JSON.stringify(l.data));
});

test('a plain contact is deleted', async () => {
  const id = await newContact('Plain Person', '03009990001');
  const r = await call('DELETE', `/api/contacts/${id}`);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(get('SELECT id FROM contacts WHERE id=?', id), undefined);
});

test('a tenant on a lease is kept with a clear reason, not a server error', async () => {
  const l = await lease({ renter_name: 'Lease Tenant', renter_phone: '03009990002' });
  const tenantId = get('SELECT contact_id FROM leases WHERE id=?', l.id).contact_id;
  const r = await call('DELETE', `/api/contacts/${tenantId}`);
  assert.equal(r.status, 400, JSON.stringify(r.data));
  assert.match(r.data.error, /1 lease as tenant/);
  assert.match(r.data.error, /cannot be deleted/);
  assert.ok(get('SELECT id FROM contacts WHERE id=?', tenantId));
});

test('an owner on a lease is kept with a clear reason', async () => {
  const ownerId = await newContact('Shop Owner', '03009990003');
  await lease({ renter_name: 'Owner Lease Tenant', renter_phone: '03009990004', collect_for: 'owner', owner_contact_id: ownerId, mgmt_fee_pct: 5 });
  const r = await call('DELETE', `/api/contacts/${ownerId}`);
  assert.equal(r.status, 400, JSON.stringify(r.data));
  assert.match(r.data.error, /lease as owner/);
});

test('bulk delete removes the plain contacts and keeps the linked ones', async () => {
  const plain = await newContact('Bulk Plain', '03009990005');
  const linked = val("SELECT contact_id FROM leases ORDER BY id LIMIT 1");
  const r = await call('POST', '/api/contacts/bulk', { ids: [plain, linked], action: 'delete' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.updated, 1);
  assert.equal(r.data.skipped, 1);
  assert.equal(get('SELECT id FROM contacts WHERE id=?', plain), undefined);
  assert.ok(get('SELECT id FROM contacts WHERE id=?', linked));
});

test('merging a lease owner into another contact moves the lease to the kept contact', async () => {
  const gone = await newContact('Owner Duplicate', '03009990006');
  const kept = await newContact('Owner Kept', '03009990007');
  const l = await lease({ renter_name: 'Merge Lease Tenant', renter_phone: '03009990008', collect_for: 'owner', owner_contact_id: gone, mgmt_fee_pct: 5 });
  mergeContacts(kept, gone, null);
  assert.equal(get('SELECT owner_contact_id FROM leases WHERE id=?', l.id).owner_contact_id, kept);
  assert.equal(get('SELECT id FROM contacts WHERE id=?', gone), undefined);
});

test('a draft property on a lease names the lease when it cannot be deleted, and deletes once the lease is moved', async () => {
  const p = await call('POST', '/api/properties', { title: 'Wrongly Named House', purpose: 'Rent', property_type: 'House', city: 'Islamabad', total_price: 0 });
  assert.equal(p.status, 201, JSON.stringify(p.data));
  const l = await lease({ renter_name: 'Property Lease Tenant', renter_phone: '03009990009', property_id: p.data.id });
  const leaseNo = get('SELECT lease_no FROM leases WHERE id=?', l.id).lease_no;
  const r = await call('DELETE', `/api/properties/${p.data.id}`);
  assert.equal(r.status, 400, JSON.stringify(r.data));
  assert.ok(r.data.error.includes(`lease ${leaseNo} (Property Lease Tenant)`), r.data.error);
  assert.match(r.data.error, /press Edit/);
  const moved = await call('PUT', `/api/rentals/leases/${l.id}`, { property_id: null });
  assert.equal(moved.status, 200, JSON.stringify(moved.data));
  const ok = await call('DELETE', `/api/properties/${p.data.id}`);
  assert.equal(ok.status, 200, JSON.stringify(ok.data));
});
