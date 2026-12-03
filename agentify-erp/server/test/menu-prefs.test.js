import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';

// Arrange my menu: own menu and role default menu (looks only, never permissions).
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-menu-'));
Object.assign(process.env, { ERP_DATA_DIR: dir, ERP_UPLOAD_DIR: path.join(dir, 'uploads'), ERP_DB: path.join(dir, 'legacy.db'), ERP_PLATFORM_DB: path.join(dir, 'platform.db'),
  ERP_BASE_DOMAIN: 'erp.test', ERP_DEMO: '0', ADMIN_EMAIL: 'owner@legacy.test', ADMIN_PASSWORD: 'Legacy@12345', LOGIN_LIMIT: '1000', SIGNUP_LIMIT: '1000', ERP_MAIL_QUIET: '1',
  ERP_SECRETS_KEY: 'test-secrets-key-0123456789', PLATFORM_ADMIN_EMAIL: 'Admin@Agentify.test', PLATFORM_ADMIN_PASSWORD: 'Console@12345', BILLING_PROVIDER: 'manual' });

const { createApp } = await import('../src/index.js');
const dbm = await import('../src/db.js');


import { cleanMenu, effectiveMenu } from '../../shared/menuPrefs.js';

let server, port;
before(() => new Promise((res) => { server = createApp().listen(0, () => { port = server.address().port; res(); }); }));
after(async () => { server.close(); dbm.closeDbs(); });
const call = (host, method, url, body, headers = {}) => new Promise((resolve, reject) => {
  const data = body ? JSON.stringify(body) : null;
  const req = http.request({ host: '127.0.0.1', port, path: url, method, headers: { Host: host, 'Content-Type': 'application/json', 'X-Requested-With': 'ERP', ...headers, ...(data ? { 'Content-Length': Buffer.byteLength(data) } : {}) } }, (res) => {
    const ch = []; res.on('data', (c) => ch.push(c));
    res.on('end', () => { let d; try { d = JSON.parse(Buffer.concat(ch).toString()); } catch { d = null; } resolve({ status: res.statusCode, data: d, cookie: (res.headers['set-cookie'] || [])[0]?.split(';')[0] }); });
  });
  req.on('error', reject); if (data) req.write(data); req.end();
});

test('menus are cleaned and fall back from mine to the role default', () => {
  assert.equal(cleanMenu('x'), null);
  const m = cleanMenu({ custom: true, order: ['CRM', 'CRM', 5], hidden: ['Accounting'], pinned: Array.from({ length: 20 }, (_, i) => `/p${i}`), evil: 1 });
  assert.deepEqual(m.order, ['CRM']); assert.equal(m.pinned.length, 12); assert.equal(m.evil, undefined);
  const role = { custom: true, order: [], hidden: ['HRM'], pinned: [], quick: ['lead'] };
  assert.deepEqual(effectiveMenu(null, role).hidden, ['HRM']);
  const onlyQuick = { custom: false, order: [], hidden: [], pinned: [], quick: ['ask'] };
  const eff = effectiveMenu(onlyQuick, role);
  assert.deepEqual(eff.hidden, ['HRM'], 'saving quick actions only keeps the team menu');
  assert.deepEqual(eff.quick, ['ask']);
  assert.equal(effectiveMenu(null, null), null);
});

test('own menu and role default menu are saved, follow the person, and never change permissions', async () => {
  const su = await call('erp.test', 'POST', '/api/platform/signup', { accept_terms: true, slug: 'menu', company_name: 'Menu Realty', admin_name: 'Owner', admin_email: 'owner@menu.test', admin_password: 'Tenant@12345', region: 'PK' });
  assert.equal(su.status, 201);
  const host = 'menu.erp.test';
  const l1 = await call(host, 'POST', '/api/auth/login', { identifier: 'owner@menu.test', password: 'Tenant@12345' });
  assert.deepEqual(l1.data.menu, { mine: null, role: null });
  const permsBefore = l1.data.perms;

  const put = await call(host, 'PUT', '/api/auth/menu', { menu: { custom: true, order: ['CRM', 'Dashboard'], hidden: ['HRM', '/vendors/tenders'], pinned: ['/leads'] } }, { cookie: l1.cookie });
  assert.equal(put.status, 200); assert.deepEqual(put.data.menu.mine.pinned, ['/leads']);
  const l2 = await call(host, 'POST', '/api/auth/login', { identifier: 'owner@menu.test', password: 'Tenant@12345' }); // another device
  assert.deepEqual(l2.data.menu.mine.hidden, ['HRM', '/vendors/tenders']);
  assert.deepEqual(l2.data.perms, permsBefore);
  assert.equal((await call(host, 'PUT', '/api/auth/menu', {}, { cookie: l1.cookie })).status, 400);
  assert.equal((await call(host, 'PUT', '/api/auth/menu', { menu: {} })).status, 401);

  // admin sets a simple default for Sales Agent; it reaches agents without touching their permissions
  const roles = (await call(host, 'GET', '/api/settings/roles', null, { cookie: l1.cookie })).data;
  const agent = roles.find((r) => r.name === 'Sales Agent');
  assert.ok(agent); assert.equal(agent.menu_default, null);
  const agentPerms = [...agent.perms].sort();
  const u = await call(host, 'POST', '/api/settings/users', { name: 'Agent One', email: 'agent@menu.test', password: 'Agent@123456', role_id: agent.id, active: true }, { cookie: l1.cookie });
  assert.ok([200, 201].includes(u.status), JSON.stringify(u.data));
  const set = await call(host, 'PUT', `/api/settings/roles/${agent.id}/menu`, { menu: { custom: true, order: ['Dashboard', 'CRM'], hidden: ['Accounting'], pinned: ['/leads'] } }, { cookie: l1.cookie });
  assert.equal(set.status, 200);
  const after = (await call(host, 'GET', '/api/settings/roles', null, { cookie: l1.cookie })).data.find((r) => r.id === agent.id);
  assert.deepEqual(after.menu_default.hidden, ['Accounting']);
  assert.deepEqual([...after.perms].sort(), agentPerms);
  const la = await call(host, 'POST', '/api/auth/login', { identifier: 'agent@menu.test', password: 'Agent@123456' });
  assert.equal(la.status, 200, JSON.stringify(la.data));
  {
    assert.deepEqual(la.data.menu.role.hidden, ['Accounting']);
    // the agent arranges their own; the admin can push the default over it
    await call(host, 'PUT', '/api/auth/menu', { menu: { custom: true, order: [], hidden: [], pinned: [] } }, { cookie: la.cookie });
    const push = await call(host, 'PUT', `/api/settings/roles/${agent.id}/menu`, { menu: { custom: true, order: [], hidden: ['Reports'], pinned: [] }, reset_people: true }, { cookie: l1.cookie });
    assert.equal(push.data.reset, 1);
    const me = await call(host, 'GET', '/api/auth/me', null, { cookie: la.cookie });
    assert.equal(me.data.menu.mine, null); assert.deepEqual(me.data.menu.role.hidden, ['Reports']);
    // an agent cannot set role menus
    assert.equal((await call(host, 'PUT', `/api/settings/roles/${agent.id}/menu`, { menu: null }, { cookie: la.cookie })).status, 403);
  }
  assert.equal((await call(host, 'PUT', `/api/settings/roles/${agent.id}/menu`, { menu: null }, { cookie: l1.cookie })).data.menu, null);
  assert.equal((await call(host, 'PUT', `/api/settings/roles/${agent.id}/menu`, { menu: 'x' }, { cookie: l1.cookie })).status, 400);
});
