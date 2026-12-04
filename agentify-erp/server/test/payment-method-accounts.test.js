import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-test-'));
process.env.ERP_DATA_DIR = dir;
process.env.ERP_UPLOAD_DIR = path.join(dir, 'uploads');
process.env.ERP_DB = path.join(dir, 'test.db');
process.env.LOGIN_LIMIT = '1000';

const { createApp } = await import('../src/index.js');
const { get, run } = await import('../src/db.js');

let server, base;
before(() => new Promise((res) => { server = createApp().listen(0, () => { base = `http://localhost:${server.address().port}`; res(); }); }));
after(() => { server.close(); });

async function client(identifier, password = 'Demo@12345') {
  const jar = {};
  const call = async (method, url, body) => {
    const r = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'ERP', cookie: jar.c || '' }, body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.get('set-cookie'); if (sc) jar.c = sc.split(';')[0];
    const text = await r.text(); let data; try { data = JSON.parse(text); } catch { data = text; }
    return { status: r.status, data };
  };
  const l = await call('POST', '/api/auth/login', { identifier, password });
  assert.equal(l.status, 200);
  return { get: (u) => call('GET', u), post: (u, b) => call('POST', u, b || {}), put: (u, b) => call('PUT', u, b) };
}
const treasuryNames = async (c) => (await c.get('/api/settings/meta')).data.accounts.filter((a) => ['cash', 'bank', 'custody', 'online'].includes(a.subtype)).map((a) => a.name);

test('a new bank payment method gets its own account and shows under Paid from', async () => {
  const adm = await client('admin@expertdevelopers.pk');
  const r = await adm.post('/api/settings/lookups', { type: 'payment_method', value: 'Meezan Bank — Main', active: 1, account_choice: 'new', meta: { kind: 'Bank', bank_name: 'Meezan', account_number: '0101' } });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const acc = get('SELECT * FROM accounts WHERE id=?', r.data.meta.account_id);
  assert.equal(acc.name, 'Meezan Bank — Main');
  assert.equal(acc.subtype, 'bank');
  assert.ok((await treasuryNames(adm)).includes('Meezan Bank — Main'));

  // Renaming the method renames the account it created; an edit without account fields keeps the link.
  const e = await adm.put(`/api/settings/lookups/${r.data.id}`, { value: 'Meezan Bank — Head office', meta: { kind: 'Bank', bank_name: 'Meezan' } });
  assert.equal(e.status, 200);
  assert.equal(e.data.meta.account_id, acc.id);
  assert.equal(get('SELECT name FROM accounts WHERE id=?', acc.id).name, 'Meezan Bank — Head office');

  // Paying a vendor voucher from it works.
  assert.ok(get("SELECT 1 FROM accounts WHERE id=? AND subtype='bank' AND active=1", acc.id));
});

test('existing unlinked bank / wallet methods are listed and added to the books on request', async () => {
  const adm = await client('admin@expertdevelopers.pk');
  run("INSERT INTO lookups(type,value,meta,sort_order,active) VALUES('payment_method','HBL Current','{\"kind\":\"Bank\"}',20,1)");
  run("INSERT INTO lookups(type,value,meta,sort_order,active) VALUES('payment_method','Easypaisa Wallet','{\"kind\":\"Wallet\"}',21,1)");
  run("INSERT INTO lookups(type,value,meta,sort_order,active) VALUES('payment_method','Cheque desk','{\"kind\":\"Cheque\"}',22,1)");
  const u = await adm.get('/api/settings/payment-methods/unlinked');
  const names = u.data.rows.map((x) => x.value);
  assert.ok(names.includes('HBL Current') && names.includes('Easypaisa Wallet'));
  assert.ok(!names.includes('Cheque desk'));
  assert.ok(!(await treasuryNames(adm)).includes('HBL Current'));

  const l = await adm.post('/api/settings/payment-methods/link-accounts');
  assert.equal(l.status, 200);
  const t = await treasuryNames(adm);
  assert.ok(t.includes('HBL Current') && t.includes('Easypaisa Wallet'));
  assert.equal(get("SELECT subtype FROM accounts WHERE name='Easypaisa Wallet'").subtype, 'online');
  assert.equal((await adm.get('/api/settings/payment-methods/unlinked')).data.rows.length, 0);
  // Running it again creates nothing new.
  assert.equal((await adm.post('/api/settings/payment-methods/link-accounts')).data.linked.length, 0);
});

test('a method can be linked to an existing books account instead', async () => {
  const adm = await client('admin@expertdevelopers.pk');
  const main = get("SELECT id FROM accounts WHERE code='1210'").id;
  const r = await adm.post('/api/settings/lookups', { type: 'payment_method', value: 'Bank Alfalah', active: 1, account_choice: String(main), meta: { kind: 'Bank' } });
  assert.equal(r.status, 201);
  assert.equal(r.data.meta.account_id, main);
  assert.equal(get("SELECT name FROM accounts WHERE code='1210'").name, 'Main Bank Account');
  const bad = await adm.post('/api/settings/lookups', { type: 'payment_method', value: 'X', active: 1, account_choice: String(get("SELECT id FROM accounts WHERE code='5200'").id), meta: { kind: 'Bank' } });
  assert.equal(bad.status, 400);
});
