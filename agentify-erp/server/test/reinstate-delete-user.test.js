import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-feat-'));
process.env.ERP_DATA_DIR = dir;
process.env.ERP_UPLOAD_DIR = path.join(dir, 'uploads');
process.env.ERP_DB = path.join(dir, 'test.db');
process.env.LOGIN_LIMIT = '1000';

const { createApp } = await import('../src/index.js');
const { all, get, val, run } = await import('../src/db.js');
const { today, addDays } = await import('../src/util.js');

let server, base;
before(() => new Promise((res) => { server = createApp().listen(0, () => { base = `http://localhost:${server.address().port}`; res(); }); }));
after(() => { server.close(); });

async function client(identifier, password = 'Demo@12345', portal = false) {
  const jar = {};
  const call = async (method, url, body, raw) => {
    const r = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'ERP', cookie: jar.c || '' }, body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.get('set-cookie'); if (sc) jar.c = sc.split(';')[0];
    if (raw) return { status: r.status, headers: r.headers, buf: Buffer.from(await r.arrayBuffer()) };
    const text = await r.text(); let data; try { data = JSON.parse(text); } catch { data = text; }
    return { status: r.status, data };
  };
  const l = await call('POST', '/api/auth/login', { identifier, password, portal });
  assert.equal(l.status, 200, `login failed for ${identifier}`);
  return { get: (u) => call('GET', u), raw: (u, m = 'GET', b) => call(m, u, b, true), post: (u, b) => call('POST', u, b || {}), put: (u, b) => call('PUT', u, b), del: (u) => call('DELETE', u), me: l.data };
}
const sa = () => client('admin@expertdevelopers.pk');
const role = () => get("SELECT id FROM roles WHERE portal=0 AND name<>'Super Admin' LIMIT 1").id;

test('a terminated employee can be reinstated, with the login switched back on', async () => {
  const a = await sa();
  const e = await a.post('/api/hrm/employees', { name: 'Reina Stated', email: 'reina@example.com', department: 'Sales' });
  assert.equal(e.status, 201);
  const u = await a.post('/api/settings/users', { employee_id: e.data.id, role_id: role(), password: 'Strong@12345' });
  assert.equal(u.status, 201, JSON.stringify(u.data));
  assert.equal((await a.post(`/api/hrm/employees/${e.data.id}/terminate`, { reason: 'Left' })).status, 200);
  assert.equal(get('SELECT active FROM users WHERE id=?', u.data.id).active, 0);
  assert.equal((await a.post(`/api/hrm/employees/${e.data.id}/workflow`, { action: 'reactivate' })).status, 400, 'old path still refuses');
  const r = await a.post(`/api/hrm/employees/${e.data.id}/reinstate`, {});
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.login_restored, true);
  const emp = get('SELECT status, terminated_date, termination_reason FROM employees WHERE id=?', e.data.id);
  assert.deepEqual({ ...emp }, { status: 'active', terminated_date: null, termination_reason: null });
  assert.equal(get('SELECT active FROM users WHERE id=?', u.data.id).active, 1);
  await client('reina@example.com', 'Strong@12345');
  assert.equal((await a.post(`/api/hrm/employees/${e.data.id}/reinstate`, {})).status, 400, 'only terminated staff');
  // keep the login off when asked
  await a.post(`/api/hrm/employees/${e.data.id}/terminate`, { reason: 'Again' });
  const r2 = await a.post(`/api/hrm/employees/${e.data.id}/reinstate`, { restore_login: false });
  assert.equal(r2.data.login_restored, false);
  assert.equal(get('SELECT active FROM users WHERE id=?', u.data.id).active, 0);
});

test('deleting a user removes the login, frees the email and keeps history', async () => {
  const a = await sa();
  const e = await a.post('/api/hrm/employees', { name: 'Del Eted', email: 'deleted.person@example.com', department: 'Sales' });
  const u = await a.post('/api/settings/users', { employee_id: e.data.id, role_id: role(), password: 'Strong@12345' });
  assert.equal(u.status, 201, JSON.stringify(u.data));
  run("INSERT INTO contacts(full_name, phone, agent_id, created_at) VALUES('Kept Lead','03001234567',?,datetime('now'))", u.data.id);
  const d = await a.del(`/api/settings/users/${u.data.id}`);
  assert.equal(d.status, 200, JSON.stringify(d.data));
  assert.ok(!(await a.get('/api/settings/users')).data.some((x) => x.id === u.data.id), 'gone from the Users list');
  const row = get('SELECT * FROM users WHERE id=?', u.data.id);
  assert.equal(row.active, 0); assert.ok(row.deleted_at); assert.equal(row.name, 'Del Eted');
  assert.equal(get('SELECT user_id FROM employees WHERE id=?', e.data.id).user_id, null);
  assert.equal(get("SELECT agent_id FROM contacts WHERE full_name='Kept Lead'").agent_id, u.data.id);
  const login = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'ERP' }, body: JSON.stringify({ identifier: 'deleted.person@example.com', password: 'Strong@12345' }) });
  assert.notEqual(login.status, 200);
  assert.equal((await a.put(`/api/settings/users/${u.data.id}`, { active: true })).status, 404, 'cannot be edited back');
  assert.equal((await a.del(`/api/settings/users/${u.data.id}`)).status, 404);
  // the email can be used again
  const again = await a.post('/api/settings/users', { name: 'New Person', email: 'deleted.person@example.com', role_id: role(), password: 'Strong@12345' });
  assert.equal(again.status, 201, JSON.stringify(again.data));
  // own account refused
  assert.equal((await a.del(`/api/settings/users/${a.me.user?.id ?? a.me.id}`)).status, 400);
});
