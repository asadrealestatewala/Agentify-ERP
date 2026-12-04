// A sales manager can give a closed sale to another seller, or take it themselves (Change seller). The commission
// follows: pending/approved are cancelled (approved journal reversed) and a new pending one is made; paid is refused.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-sale-seller-'));
Object.assign(process.env, { ERP_DATA_DIR: dir, ERP_UPLOAD_DIR: path.join(dir, 'uploads'), ERP_DB: path.join(dir, 'test.db'), LOGIN_LIMIT: '1000', ERP_SECRETS_KEY: 'test-secrets-key-for-sale-seller' });

const { createApp } = await import('../src/index.js');
const { get, all, run } = await import('../src/db.js');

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
const manager = session();
const agent = session();
const finance = session();
const uid = (email) => get('SELECT id FROM users WHERE email=?', email).id;
let seq = 0;
const sell = async (agentId) => {
  const prop = get("SELECT id FROM properties WHERE status='available' ORDER BY id LIMIT 1");
  const c = await owner('POST', '/api/contacts', { full_name: `Seller Test ${'ABCDEFGHIJ'[++seq]}`, phone: `0300777${String(1000 + seq)}`, agent_id: agentId });
  assert.equal(c.status, 201, JSON.stringify(c.data));
  const s = await owner('POST', '/api/sales', { contact_id: c.data.id, property_id: prop.id, agent_id: agentId, num_installments: 4, first_due: '2027-01-01' });
  assert.equal(s.status, 201, JSON.stringify(s.data));
  return { saleId: s.data.id, contactId: c.data.id };
};
const active = (saleId) => get("SELECT * FROM commissions WHERE sale_id=? AND status<>'cancelled'", saleId);

let A1, A2, SM;
test('sign in', async () => {
  assert.equal((await owner('POST', '/api/auth/login', { identifier: 'admin@expertdevelopers.pk', password: 'Demo@12345' })).status, 200);
  assert.equal((await manager('POST', '/api/auth/login', { identifier: 'salesmanager@expertdevelopers.pk', password: 'Demo@12345' })).status, 200);
  assert.equal((await agent('POST', '/api/auth/login', { identifier: 'agent1@expertdevelopers.pk', password: 'Demo@12345' })).status, 200);
  assert.equal((await finance('POST', '/api/auth/login', { identifier: 'finance@expertdevelopers.pk', password: 'Demo@12345' })).status, 200);
  A1 = uid('agent1@expertdevelopers.pk'); A2 = uid('agent2@expertdevelopers.pk'); SM = uid('salesmanager@expertdevelopers.pk');
});

test('agents and finance cannot change the seller; a reason is required', async () => {
  const { saleId } = await sell(A1);
  assert.notEqual((await agent('POST', `/api/sales/${saleId}/agent`, { agent_id: A1 === A2 ? A1 : A2, reason: 'mine' })).status, 200);
  assert.notEqual((await finance('POST', `/api/sales/${saleId}/agent`, { agent_id: A2, reason: 'because' })).status, 200);
  const r = await manager('POST', `/api/sales/${saleId}/agent`, { agent_id: A2 });
  assert.equal(r.status, 400);
  assert.match(r.data.error, /reason/);
});

test('a manager cannot take the sale until the Sales Manager role may earn commission', async () => {
  const { saleId } = await sell(A1);
  const r = await manager('POST', `/api/sales/${saleId}/agent`, { agent_id: SM, reason: 'I closed it' });
  assert.equal(r.status, 400);
  assert.match(r.data.error, /cannot be credited with sales/);
});

test('pending commission moves to the manager; lead moves too; audit and history written', async () => {
  assert.equal((await owner('PUT', '/api/commission-settings', { seller_roles: ['Sales Agent', 'Sales Manager'] })).status, 200);
  const { saleId, contactId } = await sell(A1);
  const before = active(saleId);
  assert.equal(before.agent_id, A1);
  const r = await manager('POST', `/api/sales/${saleId}/agent`, { agent_id: SM, reason: 'Closed by the sales manager' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(get('SELECT agent_id FROM sales WHERE id=?', saleId).agent_id, SM);
  assert.equal(get('SELECT status FROM commissions WHERE id=?', before.id).status, 'cancelled');
  const now = active(saleId);
  assert.equal(now.agent_id, SM);
  assert.equal(now.status, 'pending');
  assert.equal(get('SELECT agent_id FROM contacts WHERE id=?', contactId).agent_id, SM);
  assert.ok(get("SELECT 1 FROM audit_log WHERE action='Changed sale seller' AND entity_id=?", String(saleId)));
  assert.ok(get("SELECT 1 FROM activities WHERE contact_id=? AND action='Sale seller changed'", contactId));
  // the manager cannot approve their own commission
  const ap = await manager('POST', `/api/commissions/${now.id}/approve`);
  assert.equal(ap.status, 400);
});

test('approved commission is reversed in the accounts and re-made; lead can stay', async () => {
  const { saleId, contactId } = await sell(A1);
  const c = active(saleId);
  assert.equal((await manager('POST', `/api/commissions/${c.id}/approve`)).status, 200);
  const r = await manager('POST', `/api/sales/${saleId}/agent`, { agent_id: A2, reason: 'Wrong agent entered', move_lead: false });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const bal = get(`SELECT COALESCE(SUM(jl.debit),0)-COALESCE(SUM(jl.credit),0) v FROM journal_lines jl JOIN accounts a ON a.id=jl.account_id
    JOIN journals j ON j.id=jl.journal_id WHERE a.code='5700' AND j.ref_type='commission' AND j.ref_id=?`, c.id).v;
  assert.equal(bal, 0, 'approval expense reversed');
  assert.equal(active(saleId).agent_id, A2);
  assert.equal(active(saleId).status, 'pending');
  assert.equal(get('SELECT agent_id FROM contacts WHERE id=?', contactId).agent_id, A1);
});

test('a paid commission is refused', async () => {
  const { saleId } = await sell(A1);
  const c = active(saleId);
  run("UPDATE commissions SET status='partially_paid', paid_amount=1000 WHERE id=?", c.id);
  const r = await manager('POST', `/api/sales/${saleId}/agent`, { agent_id: A2, reason: 'too late' });
  assert.equal(r.status, 400);
  assert.match(r.data.error, /already paid/);
  assert.equal(get('SELECT agent_id FROM sales WHERE id=?', saleId).agent_id, A1);
  assert.equal(all("SELECT id FROM commissions WHERE sale_id=? AND status<>'cancelled'", saleId).length, 1);
});
