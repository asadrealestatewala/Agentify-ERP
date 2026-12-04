// Any staff member (not only Sales Agents) can be credited with a sale when the Super Admin allows their role, with
// personal and role commission rates. Nobody but the Super Admin approves their own commission.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-commission-earners-'));
Object.assign(process.env, { ERP_DATA_DIR: dir, ERP_UPLOAD_DIR: path.join(dir, 'uploads'), ERP_DB: path.join(dir, 'test.db'), LOGIN_LIMIT: '1000', ERP_SECRETS_KEY: 'test-secrets-key-for-commission-earners' });

const { createApp } = await import('../src/index.js');
const { get } = await import('../src/db.js');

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
const owner = session();
const admin = session();
const finance = session();
const uid = (email) => get('SELECT id FROM users WHERE email=?', email).id;
let contactSeq = 0;
const sell = async (who, agentId) => {
  const prop = get("SELECT id,total_price,discount FROM properties WHERE status='available' ORDER BY id LIMIT 1");
  assert.ok(prop, 'demo data has an available property');
  const c = await who('POST', '/api/contacts', { full_name: `Buyer Test ${'ABCDEFGHIJ'[++contactSeq]}`, phone: `0300555${String(1000 + contactSeq)}` });
  assert.equal(c.status, 201, JSON.stringify(c.data));
  const s = await who('POST', '/api/sales', { contact_id: c.data.id, property_id: prop.id, agent_id: agentId, num_installments: 4, first_due: '2027-01-01' });
  return { ...s, net: prop.total_price - (prop.discount || 0) };
};

test('sign in', async () => {
  assert.equal((await owner('POST', '/api/auth/login', { identifier: 'admin@expertdevelopers.pk', password: 'Demo@12345' })).status, 200);
  assert.equal((await admin('POST', '/api/auth/login', { identifier: 'admin.demo@expertdevelopers.pk', password: 'Demo@12345' })).status, 200);
  assert.equal((await finance('POST', '/api/auth/login', { identifier: 'finance@expertdevelopers.pk', password: 'Demo@12345' })).status, 200);
});

test('by default only Sales Agents can be credited; a Finance Manager is refused', async () => {
  const meta = await owner('GET', '/api/settings/meta');
  assert.deepEqual(meta.data.commission_sellers, ['Sales Agent']);
  const s = await sell(owner, uid('finance@expertdevelopers.pk'));
  assert.equal(s.status, 400, JSON.stringify(s.data));
  assert.match(s.data.error, /cannot be credited with sales/);
});

test('only the Super Admin can change who earns commission', async () => {
  const r = await admin('PUT', '/api/commission-settings', { seller_roles: '*' });
  assert.equal(r.status, 400);
  assert.match(r.data.error, /Only the Super Admin/);
  const g = await admin('GET', '/api/commission-settings');
  assert.equal(g.status, 200);
  assert.equal(g.data.can_edit, false);
});

test('Super Admin allows all staff, sets a role rate and a personal rate', async () => {
  const fin = uid('finance@expertdevelopers.pk');
  const r = await owner('PUT', '/api/commission-settings', { seller_roles: '*', role_rates: { 'Finance Manager': 1, Admin: '' }, person_rates: { [uid('admin.demo@expertdevelopers.pk')]: 3 } });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.seller_roles, '*');
  assert.deepEqual(r.data.role_rates, { 'Finance Manager': 1 });
  assert.equal((await owner('PUT', '/api/commission-settings', { role_rates: { 'Finance Manager': 150 } })).status, 400);
  assert.equal((await owner('PUT', '/api/commission-settings', { seller_roles: ['No Such Role'] })).status, 400);

  const s = await sell(owner, fin);
  assert.equal(s.status, 201, JSON.stringify(s.data));
  const cm = get('SELECT * FROM commissions WHERE agent_id=? ORDER BY id DESC LIMIT 1', fin);
  assert.equal(cm.rate_type, 'role');
  assert.equal(cm.rate_value, 1);
  assert.equal(cm.amount, Math.round(s.net * 0.01));

  const adm = uid('admin.demo@expertdevelopers.pk');
  const s2 = await sell(owner, adm);
  assert.equal(s2.status, 201, JSON.stringify(s2.data));
  const cm2 = get('SELECT * FROM commissions WHERE agent_id=? ORDER BY id DESC LIMIT 1', adm);
  assert.equal(cm2.rate_type, 'person');
  assert.equal(cm2.amount, Math.round(s2.net * 0.03));

  const ag = await owner('GET', '/api/agents');
  const names = ag.data.rows.map((x) => x.id);
  assert.ok(names.includes(fin) && names.includes(adm), 'sales agents page lists the new sellers');
});

test('nobody approves their own commission except the Super Admin', async () => {
  const fin = uid('finance@expertdevelopers.pk');
  const own = get("SELECT id FROM commissions WHERE agent_id=? AND status='pending' ORDER BY id DESC LIMIT 1", fin);
  const r = await finance('POST', `/api/commissions/${own.id}/approve`);
  assert.equal(r.status, 400, JSON.stringify(r.data));
  assert.match(r.data.error, /cannot approve your own commission/);
  assert.equal((await owner('POST', `/api/commissions/${own.id}/approve`)).status, 200);

  const superId = get("SELECT u.id FROM users u JOIN roles r ON r.id=u.role_id WHERE r.name='Super Admin' AND u.email='admin@expertdevelopers.pk'").id;
  const s = await sell(owner, superId);
  assert.equal(s.status, 201, JSON.stringify(s.data));
  const mine = get("SELECT id FROM commissions WHERE agent_id=? AND status='pending' ORDER BY id DESC LIMIT 1", superId);
  assert.equal((await owner('POST', `/api/commissions/${mine.id}/approve`)).status, 200);
});

test('rates are hidden from own-records roles', async () => {
  const agent = session();
  assert.equal((await agent('POST', '/api/auth/login', { identifier: 'agent1@expertdevelopers.pk', password: 'Demo@12345' })).status, 200);
  const meta = await agent('GET', '/api/settings/meta');
  assert.equal(meta.data.settings.commission_person_rates, undefined);
  assert.equal(meta.data.settings.commission_role_rates, undefined);
});
