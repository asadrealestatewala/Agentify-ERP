// Commissions could only be cancelled, never deleted. A commission with no payments can now be deleted (with its
// approval journal) by roles with commissions:delete. A paid one can be deleted only by the Super Admin, with its
// payments (the money goes back to the account it was paid from); payslip-settled ones are refused.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-commission-del-'));
Object.assign(process.env, { ERP_DATA_DIR: dir, ERP_UPLOAD_DIR: path.join(dir, 'uploads'), ERP_DB: path.join(dir, 'test.db'), LOGIN_LIMIT: '1000', ERP_SECRETS_KEY: 'test-secrets-key-for-commission-delete' });

const { createApp } = await import('../src/index.js');
const { get, all, val, run } = await import('../src/db.js');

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
const admin = session();
const agent = session();
const admin2 = session();
const balance = () => val('SELECT COALESCE(SUM(debit),0)-COALESCE(SUM(credit),0) FROM journal_lines');

test('sign in', async () => {
  assert.equal((await admin('POST', '/api/auth/login', { identifier: 'admin@expertdevelopers.pk', password: 'Demo@12345' })).status, 200);
  assert.equal((await agent('POST', '/api/auth/login', { identifier: 'agent1@expertdevelopers.pk', password: 'Demo@12345' })).status, 200);
  assert.equal((await admin2('POST', '/api/auth/login', { identifier: 'admin.demo@expertdevelopers.pk', password: 'Demo@12345' })).status, 200);
});

test('a sales agent cannot delete commissions', async () => {
  const c = get("SELECT id FROM commissions WHERE paid_amount=0 ORDER BY id LIMIT 1");
  assert.equal((await agent('DELETE', `/api/commissions/${c.id}`)).status, 403);
  assert.ok(get('SELECT id FROM commissions WHERE id=?', c.id));
});

test('an Admin (not Super Admin) cannot delete a paid commission', async () => {
  const c = get('SELECT * FROM commissions WHERE paid_amount>0 ORDER BY id LIMIT 1');
  assert.ok(c, 'demo data has a paid commission');
  const r = await admin2('DELETE', `/api/commissions/${c.id}`);
  assert.equal(r.status, 400, JSON.stringify(r.data));
  assert.match(r.data.error, /cannot be deleted because .* already been paid/);
  assert.match(r.data.error, /Only the Super Admin/);
  assert.ok(get('SELECT id FROM commissions WHERE id=?', c.id));
});

test('a commission paid through a payslip is kept with a clear reason', async () => {
  const c = get('SELECT * FROM commissions WHERE paid_amount>0 ORDER BY id LIMIT 1');
  const p = get('SELECT * FROM commission_payments WHERE commission_id=? ORDER BY id LIMIT 1', c.id);
  run("UPDATE commission_payments SET reference_no='Payroll 2026-11' WHERE id=?", p.id);
  const r = await admin('DELETE', `/api/commissions/${c.id}`);
  assert.equal(r.status, 400, JSON.stringify(r.data));
  assert.match(r.data.error, /payslip for 2026-11/);
  assert.ok(get('SELECT id FROM commissions WHERE id=?', c.id));
  run('UPDATE commission_payments SET reference_no=? WHERE id=?', p.reference_no, p.id);
});

test('the Super Admin deletes a paid commission with its payments; the money returns to the account', async () => {
  const c = get('SELECT * FROM commissions WHERE paid_amount>0 ORDER BY id LIMIT 1');
  const pays = all('SELECT * FROM commission_payments WHERE commission_id=?', c.id);
  assert.ok(pays.length);
  const acc = pays[0].account_id;
  const accBal = () => val('SELECT COALESCE(SUM(debit),0)-COALESCE(SUM(credit),0) FROM journal_lines WHERE account_id=?', acc);
  const before = accBal(), total = balance();
  const r = await admin('DELETE', `/api/commissions/${c.id}`);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.payments_removed, pays.length);
  assert.equal(get('SELECT id FROM commissions WHERE id=?', c.id), undefined);
  assert.equal(val('SELECT COUNT(*) FROM commission_payments WHERE commission_id=?', c.id), 0);
  for (const p of pays) assert.equal(get('SELECT id FROM journals WHERE id=?', p.journal_id), undefined);
  assert.equal(accBal(), before + pays.filter((p) => p.account_id === acc).reduce((a, p) => a + p.amount, 0), 'paid amount back on the account');
  assert.equal(balance(), total, 'books stay balanced');
  assert.ok(get('SELECT id FROM sales WHERE id=?', c.sale_id), 'the sale stays');
});

test('an approved, unpaid commission is deleted with its accounting entry', async () => {
  const c = get("SELECT * FROM commissions WHERE status='approved' AND paid_amount=0 ORDER BY id LIMIT 1");
  assert.ok(c?.journal_id, 'demo data has an approved commission with a journal');
  const before = balance();
  const r = await admin('DELETE', `/api/commissions/${c.id}`);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(get('SELECT id FROM commissions WHERE id=?', c.id), undefined);
  assert.equal(get('SELECT id FROM journals WHERE id=?', c.journal_id), undefined);
  assert.equal(val('SELECT COUNT(*) FROM journal_lines WHERE journal_id=?', c.journal_id), 0);
  assert.equal(balance(), before, 'books stay balanced');
  assert.ok(get('SELECT id FROM sales WHERE id=?', c.sale_id), 'the sale stays');
});

test('a cancelled commission (approval + reversal) is deleted with both entries', async () => {
  const c = get("SELECT * FROM commissions WHERE status='pending' ORDER BY id LIMIT 1");
  assert.ok(c, 'demo data has a pending commission');
  assert.equal((await admin('POST', `/api/commissions/${c.id}/approve`)).status, 200);
  assert.equal((await admin('POST', `/api/commissions/${c.id}/cancel`)).status, 200);
  assert.equal(all("SELECT id FROM journals WHERE ref_type='commission' AND ref_id=?", c.id).length, 2);
  const r = await admin('DELETE', `/api/commissions/${c.id}`);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(all("SELECT id FROM journals WHERE ref_type='commission' AND ref_id=?", c.id).length, 0);
  assert.equal(get('SELECT id FROM commissions WHERE id=?', c.id), undefined);
});

test('a missing commission gives a clear message', async () => {
  const r = await admin('DELETE', '/api/commissions/999999');
  assert.equal(r.status, 400);
  assert.match(r.data.error, /not found/);
});
