// Offline replay guard (src/offlineReplay.js): an item saved on the phone without a signal and sent twice (two tabs, a lost
// reply) is recorded once; a refused one can be fixed and sent again with the same key.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-offline-replay-'));
Object.assign(process.env, { ERP_DATA_DIR: dir, ERP_UPLOAD_DIR: path.join(dir, 'uploads'), ERP_DB: path.join(dir, 'test.db'), LOGIN_LIMIT: '1000', ERP_SECRETS_KEY: 'test-secrets-key-for-offline-replay' });

const { createApp } = await import('../src/index.js');
const { val } = await import('../src/db.js');

let server, base;
before(() => new Promise((res) => { server = createApp().listen(0, () => { base = `http://localhost:${server.address().port}`; res(); }); }));
after(() => { server.close(); });

const jar = {};
async function call(method, url, body, key) {
  const headers = { 'X-Requested-With': 'ERP', 'Content-Type': 'application/json', cookie: jar.c || '' };
  if (key) headers['X-Offline-Key'] = key;
  const r = await fetch(base + url, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const sc = r.headers.get('set-cookie'); if (sc) jar.c = sc.split(';')[0];
  return { status: r.status, replayed: r.headers.get('x-offline-replayed'), data: await r.json().catch(() => null) };
}

test('sign in', async () => {
  const l = await call('POST', '/api/auth/login', { identifier: 'admin@expertdevelopers.pk', password: 'Demo@12345' });
  assert.equal(l.status, 200, JSON.stringify(l.data));
});

test('the same saved item sent twice is recorded once and gets the first answer back', async () => {
  const before = val("SELECT COUNT(*) FROM tasks WHERE title='Replay once'");
  const a = await call('POST', '/api/tasks', { title: 'Replay once', entity_type: 'general' }, 'k-task-1');
  assert.ok(a.status < 300, JSON.stringify(a.data));
  const b = await call('POST', '/api/tasks', { title: 'Replay once', entity_type: 'general' }, 'k-task-1');
  assert.equal(b.status, a.status);
  assert.equal(b.replayed, '1');
  assert.deepEqual(b.data, a.data);
  assert.equal(val("SELECT COUNT(*) FROM tasks WHERE title='Replay once'") - before, 1);
});

test('two sends at the same moment still record one', async () => {
  const before = val("SELECT COUNT(*) FROM notes WHERE body='Two tabs'");
  const rs = await Promise.all([1, 2, 3].map(() => call('POST', '/api/notes', { entity_type: 'contact', entity_id: 1, body: 'Two tabs' }, 'k-note-race')));
  assert.ok(rs.some((r) => r.status < 300), JSON.stringify(rs.map((r) => [r.status, r.data])));
  assert.ok(rs.every((r) => r.status < 300 || (r.status === 409 && r.data.in_progress)));
  assert.equal(val("SELECT COUNT(*) FROM notes WHERE body='Two tabs'") - before, 1);
});

test('a refused item is not remembered, so it can be fixed and sent with the same key', async () => {
  const a = await call('POST', '/api/contacts', { full_name: 'Replay Lead' }, 'k-lead-1'); // no phone or email: refused
  assert.ok(a.status >= 400, JSON.stringify(a.data));
  const b = await call('POST', '/api/contacts', { full_name: 'Replay Lead', phone: '03001234987' }, 'k-lead-1');
  assert.ok(b.status < 300, JSON.stringify(b.data));
  assert.ok(b.data.id);
});

test('requests without a key are untouched and bad keys are refused', async () => {
  const a = await call('POST', '/api/tasks', { title: 'No key', entity_type: 'general' });
  const b = await call('POST', '/api/tasks', { title: 'No key', entity_type: 'general' });
  assert.ok(a.status < 300 && b.status < 300);
  assert.equal(val("SELECT COUNT(*) FROM tasks WHERE title='No key'"), 2);
  const bad = await call('POST', '/api/tasks', { title: 'x', entity_type: 'general' }, 'bad key with spaces');
  assert.equal(bad.status, 400);
});
