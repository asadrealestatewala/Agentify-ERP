// v1.169: a blocked delete shows what the record is linked to. The Super Admin can delete it together with those
// records (money reversed or refused, books stay balanced, audit-logged); anyone else sends a delete request that the
// Super Admin approves or rejects.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-delete-links-'));
Object.assign(process.env, { ERP_DATA_DIR: dir, ERP_UPLOAD_DIR: path.join(dir, 'uploads'), ERP_DB: path.join(dir, 'test.db'), LOGIN_LIMIT: '1000', ERP_SECRETS_KEY: 'test-secrets-key-for-delete-links' });

const { createApp } = await import('../src/index.js');
const { get, val, all } = await import('../src/db.js');
const { today, addMonths } = await import('../src/util.js');

let server, base;
before(() => new Promise((res) => { server = createApp().listen(0, () => { base = `http://localhost:${server.address().port}`; res(); }); }));
after(() => { server.close(); });

const session = () => {
  const jar = {};
  return async (method, url, body) => {
    const r = await fetch(base + url, { method, headers: { 'X-Requested-With': 'ERP', 'Content-Type': 'application/json', cookie: jar.c || '' }, body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.get('set-cookie'); if (sc) jar.c = sc.split(';')[0];
    return { status: r.status, data: await r.json().catch(() => null) };
  };
};
const sup = session();
const admin = session();
const agent = session();
const balance = () => val('SELECT COALESCE(SUM(debit),0)-COALESCE(SUM(credit),0) FROM journal_lines');
const bank = () => get("SELECT id FROM accounts WHERE subtype IN ('bank','cash') ORDER BY id LIMIT 1");
const month = today().slice(0, 7);
const adminId = () => get("SELECT id FROM users WHERE email='admin.demo@expertdevelopers.pk'").id;

test('sign in', async () => {
  assert.equal((await sup('POST', '/api/auth/login', { identifier: 'admin@expertdevelopers.pk', password: 'Demo@12345' })).status, 200);
  assert.equal((await admin('POST', '/api/auth/login', { identifier: 'admin.demo@expertdevelopers.pk', password: 'Demo@12345' })).status, 200);
  assert.equal((await agent('POST', '/api/auth/login', { identifier: 'agent1@expertdevelopers.pk', password: 'Demo@12345' })).status, 200);
});

let tenantId, leaseId, ownerId;
test('a blocked contact delete says what it is linked to, by name, with links', async () => {
  const o = await sup('POST', '/api/contacts', { full_name: 'Owner Waqar Test', phone: '03007770001' });
  ownerId = o.data.id;
  const l = await sup('POST', '/api/rentals/leases', { renter_name: 'Tenant Ehtisham Test', renter_phone: '03007770002', unit: 'Flat 4', rent: 50000, start_date: `${month}-01`, collect_for: 'owner', owner_contact_id: ownerId, commission_owner: 10000 });
  assert.equal(l.status, 201, JSON.stringify(l.data));
  leaseId = l.data.id; tenantId = l.data.contact_id;
  const charge = get("SELECT id FROM rent_charges WHERE lease_id=? AND kind='rent' ORDER BY period_start LIMIT 1", leaseId);
  const p = await sup('POST', `/api/rentals/leases/${leaseId}/payments`, { amount: 50000, method: 'Cash', account_id: bank().id, charge_ids: [charge.id] });
  assert.equal(p.status, 201, JSON.stringify(p.data));

  const d = await admin('DELETE', `/api/contacts/${tenantId}`);
  assert.equal(d.status, 400);
  assert.deepEqual(d.data.linked, { kind: 'contact', id: tenantId }, 'the screen knows to open the window');

  const r = await admin('GET', `/api/delete-links/contact/${tenantId}`);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.name, 'Tenant Ehtisham Test');
  const lease = r.data.groups.find((g) => g.key === 'leases').items[0];
  assert.equal(lease.path, `/rentals/leases/${leaseId}`);
  assert.match(lease.action, /voids 1 confirmed rent payment/);
  assert.equal(r.data.can_force, false, 'an Admin is not the Super Admin');
  assert.equal(r.data.can_request, true);

  const s = await sup('GET', `/api/delete-links/contact/${tenantId}`);
  assert.equal(s.data.can_force, true);
});

test('only the Super Admin can delete with linked records, and must type the name', async () => {
  const f = await admin('POST', `/api/delete-links/contact/${tenantId}/force`, { confirm: 'Tenant Ehtisham Test' });
  assert.equal(f.status, 403);
  const wrong = await sup('POST', `/api/delete-links/contact/${tenantId}/force`, { confirm: 'someone else' });
  assert.equal(wrong.status, 400);
  assert.match(wrong.data.error, /Type .* to confirm/);
  assert.ok(get('SELECT id FROM contacts WHERE id=?', tenantId));
});

let reqId;
test('an Admin sends a delete request; the Super Admin is notified', async () => {
  const supId = get("SELECT id FROM users WHERE email='admin@expertdevelopers.pk'").id;
  const none = await admin('POST', '/api/delete-requests', { kind: 'contact', id: tenantId });
  assert.equal(none.status, 400, 'a reason is needed');
  const r = await admin('POST', '/api/delete-requests', { kind: 'contact', id: tenantId, reason: 'Entered twice by mistake' });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  reqId = r.data.id;
  assert.match(r.data.linked, /LS-/);
  assert.ok(get("SELECT id FROM notifications WHERE user_id=? AND type='delete_request'", supId));
  const again = await admin('POST', '/api/delete-requests', { kind: 'contact', id: tenantId, reason: 'again' });
  assert.equal(again.status, 400, 'one waiting request per record');
  const list = await sup('GET', '/api/delete-requests');
  assert.ok(list.data.rows.some((x) => x.id === reqId));
  assert.equal((await admin('POST', `/api/delete-requests/${reqId}/approve`, { confirm: 'Tenant Ehtisham Test' })).status, 403);
  assert.equal((await agent('GET', `/api/delete-requests/${reqId}`)).status, 403, 'others cannot read the request');
});

test('approving deletes the tenant, voids the rent payment and keeps the books balanced', async () => {
  const total = balance();
  const pay = get("SELECT * FROM rent_payments WHERE lease_id=? AND status='approved'", leaseId);
  const a = await sup('POST', `/api/delete-requests/${reqId}/approve`, { confirm: 'Tenant Ehtisham Test' });
  assert.equal(a.status, 200, JSON.stringify(a.data));
  assert.equal(get('SELECT id FROM contacts WHERE id=?', tenantId), undefined);
  assert.equal(get('SELECT id FROM leases WHERE id=?', leaseId), undefined);
  assert.ok(get('SELECT id FROM journals WHERE reversal_of=?', pay.journal_id), 'the payment entry was reversed, not dropped');
  assert.equal(balance(), total, 'books stay balanced');
  assert.equal(get('SELECT status FROM delete_requests WHERE id=?', reqId).status, 'approved');
  assert.ok(get("SELECT id FROM notifications WHERE user_id=? AND type='delete_request' AND title LIKE 'Deleted:%'", adminId()));
  assert.ok(get("SELECT id FROM audit_log WHERE action='Deleted contact with linked records' AND detail LIKE '%delete request #%'"));
  assert.ok(get('SELECT id FROM contacts WHERE id=?', ownerId), 'the owner stays');
});

test('the owner with only voided entries left is deleted by the Super Admin', async () => {
  assert.ok(val("SELECT COUNT(*) FROM owner_entries WHERE owner_contact_id=? AND status='void'", ownerId) > 0);
  assert.equal((await sup('DELETE', `/api/contacts/${ownerId}`)).status, 400);
  const f = await sup('POST', `/api/delete-links/contact/${ownerId}/force`, { confirm: 'owner waqar test' });
  assert.equal(f.status, 200, JSON.stringify(f.data));
  assert.equal(get('SELECT id FROM contacts WHERE id=?', ownerId), undefined);
});

test('a sale that received money is refused by name; after the receipt is voided the Super Admin can delete', async () => {
  const c = await sup('POST', '/api/contacts', { full_name: 'Buyer Money Test', phone: '03007770003' });
  const prop = get("SELECT id FROM properties WHERE status='available' ORDER BY id LIMIT 1");
  const s = await sup('POST', '/api/sales', { contact_id: c.data.id, property_id: prop.id, sale_price: 1_000_000, discount: 0, booking_amount: 100_000, num_installments: 2, first_due: addMonths(today(), 1) });
  assert.equal(s.status, 201, JSON.stringify(s.data));
  const sid = s.data.id;
  const acc = get("SELECT id FROM accounts WHERE code='1110'").id;
  const rc = await sup('POST', '/api/receipts', { contact_id: c.data.id, sale_id: sid, amount: 100_000, payment_type: 'Booking Payment', method: 'Cash', account_id: acc });
  assert.equal(rc.status, 201, JSON.stringify(rc.data));
  const r = await sup('GET', `/api/delete-links/contact/${c.data.id}`);
  const sale = r.data.groups.find((g) => g.key === 'sales').items[0];
  assert.match(sale.blocked, /received .* \(RV|received/);
  assert.equal(r.data.can_force, false);
  const f = await sup('POST', `/api/delete-links/contact/${c.data.id}/force`, { confirm: 'Buyer Money Test' });
  assert.equal(f.status, 400);
  assert.ok(get('SELECT id FROM sales WHERE id=?', sid), 'nothing deleted');
  assert.equal((await sup('POST', `/api/receipts/${rc.data.id}/void`, { reason: 'Wrong customer' })).status, 200);
  const total = balance();
  const r2 = await sup('GET', `/api/delete-links/contact/${c.data.id}`);
  assert.equal(r2.data.can_force, true, JSON.stringify(r2.data.groups));
  const ok = await sup('POST', `/api/delete-links/contact/${c.data.id}/force`, { confirm: 'Buyer Money Test' });
  assert.equal(ok.status, 200, JSON.stringify(ok.data));
  assert.equal(get('SELECT id FROM sales WHERE id=?', sid), undefined);
  assert.equal(get('SELECT id FROM receipts WHERE id=?', rc.data.id), undefined);
  assert.equal(get('SELECT id FROM contacts WHERE id=?', c.data.id), undefined);
  assert.equal(balance(), total, 'books stay balanced');
  assert.equal(get('SELECT status FROM properties WHERE id=?', prop.id).status, 'available');
});

test('a rejected request keeps the record and tells the person why', async () => {
  const l = await sup('POST', '/api/rentals/leases', { renter_name: 'Keep Me Tenant', renter_phone: '03007770004', unit: 'Shop 2', rent: 30000, start_date: `${month}-01` });
  const cid = l.data.contact_id;
  const r = await admin('POST', '/api/delete-requests', { kind: 'contact', id: cid, reason: 'Not needed' });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  assert.equal((await sup('POST', `/api/delete-requests/${r.data.id}/reject`, {})).status, 400, 'reason needed');
  const x = await sup('POST', `/api/delete-requests/${r.data.id}/reject`, { reason: 'Tenant is real, still renting' });
  assert.equal(x.status, 200, JSON.stringify(x.data));
  assert.ok(get('SELECT id FROM contacts WHERE id=?', cid));
  assert.ok(get("SELECT id FROM notifications WHERE user_id=? AND title LIKE 'Not deleted:%'", adminId()));
  const mine = await admin('GET', '/api/delete-requests?status=all');
  assert.ok(mine.data.rows.some((q) => q.id === r.data.id && q.status === 'rejected'));
});

test('bulk delete lists the contacts it kept and why', async () => {
  const l = await sup('POST', '/api/rentals/leases', { renter_name: 'Bulk Kept Tenant', renter_phone: '03007770005', unit: 'Shop 3', rent: 30000, start_date: `${month}-01` });
  const plain = await sup('POST', '/api/contacts', { full_name: 'Bulk Plain', phone: '03007770006' });
  const r = await sup('POST', '/api/contacts/bulk', { ids: [l.data.contact_id, plain.data.id], action: 'delete' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.updated, 1);
  assert.deepEqual(r.data.kept.map((k) => k.name), ['Bulk Kept Tenant']);
  assert.match(r.data.kept[0].links, /lease as tenant/);
});

test('a property on a lease opens the window; the Super Admin deletes it with the lease', async () => {
  const p = await sup('POST', '/api/properties', { title: 'Wrongly Named House', purpose: 'Rent', property_type: 'House', city: 'Islamabad', total_price: 0 });
  assert.equal(p.status, 201, JSON.stringify(p.data));
  const l = await sup('POST', '/api/rentals/leases', { renter_name: 'Property Lease Tenant', renter_phone: '03007770007', unit: 'House', rent: 30000, start_date: `${month}-01`, property_id: p.data.id });
  const d = await sup('DELETE', `/api/properties/${p.data.id}`);
  assert.equal(d.status, 400);
  assert.ok(d.data.error.includes('(Property Lease Tenant)'), d.data.error);
  assert.deepEqual(d.data.linked, { kind: 'property', id: p.data.id });
  const code = get('SELECT code FROM properties WHERE id=?', p.data.id).code;
  const f = await sup('POST', `/api/delete-links/property/${p.data.id}/force`, { confirm: code });
  assert.equal(f.status, 200, JSON.stringify(f.data));
  assert.equal(get('SELECT id FROM properties WHERE id=?', p.data.id), undefined);
  assert.equal(get('SELECT id FROM leases WHERE id=?', l.data.id), undefined);
  assert.ok(get('SELECT id FROM contacts WHERE id=?', l.data.contact_id), 'the tenant contact stays');
});

test('a lease with a payment opens the window too', async () => {
  const l = await sup('POST', '/api/rentals/leases', { renter_name: 'Lease Window Tenant', renter_phone: '03007770008', unit: 'Shop 4', rent: 20000, start_date: `${month}-01` });
  const charge = get("SELECT id FROM rent_charges WHERE lease_id=? AND kind='rent' ORDER BY period_start LIMIT 1", l.data.id);
  await sup('POST', `/api/rentals/leases/${l.data.id}/payments`, { amount: 20000, method: 'Cash', account_id: bank().id, charge_ids: [charge.id] });
  const d = await admin('DELETE', `/api/rentals/leases/${l.data.id}`);
  assert.equal(d.status, 400);
  assert.deepEqual(d.data.linked, { kind: 'lease', id: l.data.id });
  const r = await admin('GET', `/api/delete-links/lease/${l.data.id}`);
  assert.equal(r.data.groups[0].key, 'rent_payments');
  const total = balance();
  const lease = get('SELECT lease_no FROM leases WHERE id=?', l.data.id).lease_no;
  const f = await sup('POST', `/api/delete-links/lease/${l.data.id}/force`, { confirm: lease });
  assert.equal(f.status, 200, JSON.stringify(f.data));
  assert.equal(get('SELECT id FROM leases WHERE id=?', l.data.id), undefined);
  assert.equal(balance(), total);
  assert.ok(all("SELECT id FROM audit_log WHERE action='Deleted lease with linked records'").length);
});
