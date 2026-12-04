// v1.174: assets can be deleted. A plain asset goes the usual way; one held by someone, bought on a voucher or with an
// assignment history opens "What is it linked to?". The Super Admin deletes it with its history (a never-approved
// purchase voucher goes too, an approved one stays booked and can then be voided); anyone else sends a delete request.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-asset-delete-'));
Object.assign(process.env, { ERP_DATA_DIR: dir, ERP_UPLOAD_DIR: path.join(dir, 'uploads'), ERP_DB: path.join(dir, 'test.db'), LOGIN_LIMIT: '1000', ERP_SECRETS_KEY: 'test-secrets-key-for-asset-delete' });

const { createApp } = await import('../src/index.js');
const { get, val } = await import('../src/db.js');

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
const balance = () => val('SELECT COALESCE(SUM(debit),0)-COALESCE(SUM(credit),0) FROM journal_lines');
const bank = () => get("SELECT id FROM accounts WHERE subtype IN ('bank','cash') ORDER BY id LIMIT 1");

test('sign in', async () => {
  assert.equal((await sup('POST', '/api/auth/login', { identifier: 'admin@expertdevelopers.pk', password: 'Demo@12345' })).status, 200);
  assert.equal((await admin('POST', '/api/auth/login', { identifier: 'admin.demo@expertdevelopers.pk', password: 'Demo@12345' })).status, 200);
});

test('an asset nothing uses is deleted the usual way', async () => {
  const a = await admin('POST', '/api/staff/assets', { name: 'Spare chair' });
  assert.equal(a.status, 201, JSON.stringify(a.data));
  const r = await admin('GET', `/api/delete-links/asset/${a.data.id}`);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.linked, false);
  const d = await admin('DELETE', `/api/staff/assets/${a.data.id}`);
  assert.equal(d.status, 200, JSON.stringify(d.data));
  assert.equal(get('SELECT 1 FROM assets WHERE id=?', a.data.id), undefined);
});

test('an assigned asset with a draft voucher: Admin asks, Super Admin deletes it and the draft voucher', async () => {
  const emp = get("SELECT id, name FROM employees WHERE status='active' ORDER BY id LIMIT 1");
  const a = await sup('POST', '/api/staff/assets', { name: 'Laptop Test', cost: 150000, create_voucher: true, paid_from_account_id: bank().id });
  assert.equal(a.status, 201, JSON.stringify(a.data));
  assert.ok(a.data.voucher_id);
  assert.equal((await sup('POST', `/api/staff/assets/${a.data.id}/assign`, { employee_id: emp.id })).status, 200);

  const d = await admin('DELETE', `/api/staff/assets/${a.data.id}`);
  assert.equal(d.status, 400);
  assert.deepEqual(d.data.linked, { kind: 'asset', id: a.data.id });

  const r = await admin('GET', `/api/delete-links/asset/${a.data.id}`);
  assert.equal(r.data.name, `${a.data.asset_no} (Laptop Test)`);
  assert.deepEqual(r.data.groups.map((g) => g.key), ['holder', 'voucher', 'history']);
  assert.match(r.data.groups[1].items[0].action, /Delete this voucher too/);
  assert.equal(r.data.can_force, false);
  assert.equal(r.data.can_request, true);

  const q = await admin('POST', '/api/delete-requests', { kind: 'asset', id: a.data.id, reason: 'Entered twice' });
  assert.equal(q.status, 201, JSON.stringify(q.data));
  const ok = await sup('POST', `/api/delete-requests/${q.data.id}/approve`, { confirm: a.data.asset_no });
  assert.equal(ok.status, 200, JSON.stringify(ok.data));
  assert.equal(get('SELECT 1 FROM assets WHERE id=?', a.data.id), undefined);
  assert.equal(get('SELECT 1 FROM asset_history WHERE asset_id=?', a.data.id), undefined);
  assert.equal(get('SELECT 1 FROM expense_vouchers WHERE id=?', a.data.voucher_id), undefined, 'the never-approved voucher goes too');
  assert.ok(get("SELECT 1 FROM audit_log WHERE action='Deleted asset with linked records' AND entity_id=?", String(a.data.id)));
});

test('an approved purchase stays booked; after the delete its voucher can be voided and the books balance', async () => {
  const a = await sup('POST', '/api/staff/assets', { name: 'Printer Test', cost: 40000, create_voucher: true, paid_from_account_id: bank().id });
  const vid = a.data.voucher_id;
  assert.equal((await sup('POST', `/api/accounting/expenses/${vid}/submit`)).status, 200);
  assert.equal((await sup('POST', `/api/accounting/expenses/${vid}/approve`)).status, 200);
  const before = balance();
  const blocked = await sup('POST', `/api/accounting/expenses/${vid}/void`, { reason: 'test', confirm_no: get('SELECT voucher_no FROM expense_vouchers WHERE id=?', vid).voucher_no });
  assert.equal(blocked.status, 400);
  assert.match(blocked.data.error, /Assets & inventory/);

  const r = await sup('GET', `/api/delete-links/asset/${a.data.id}`);
  assert.match(r.data.groups.find((g) => g.key === 'voucher').items[0].action, /stays in your accounts/);
  const f = await sup('POST', `/api/delete-links/asset/${a.data.id}/force`, { confirm: a.data.asset_no });
  assert.equal(f.status, 200, JSON.stringify(f.data));
  assert.equal(get('SELECT status FROM expense_vouchers WHERE id=?', vid).status, 'approved', 'booked money is not touched');
  assert.equal(balance(), before);

  const v = await sup('POST', `/api/accounting/expenses/${vid}/void`, { reason: 'Never bought', confirm_no: get('SELECT voucher_no FROM expense_vouchers WHERE id=?', vid).voucher_no });
  assert.equal(v.status, 200, JSON.stringify(v.data));
  assert.equal(balance(), 0);
});
