// Offline queue (client/src/api.js): saved field actions belong to the user and workspace that saved them.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const store = new Map();
globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
globalThis.window = new EventTarget();
globalThis.location = { host: 'acme.agentifyerp.co' };
let online = false;
const sent = [];
let reply = () => new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } });
globalThis.fetch = async (url, opts) => {
  if (!online) throw new TypeError('Failed to fetch');
  sent.push({ url, method: opts.method, body: opts.body, key: opts.headers?.['X-Offline-Key'] });
  return reply(url, opts);
};
const q = await import('../../client/src/api.js');
const KEY = 'erp-offline-queue';
const ok = () => new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } });
const reset = () => { store.clear(); sent.length = 0; online = false; reply = ok; };

test('offline actions are stamped with the signed-in user and workspace address', async () => {
  reset();
  q.setQueueOwner({ id: 7 });
  const r = await q.api.post('/api/notes', { body: 'met client' });
  assert.deepEqual(r, { queued: true, offline: true });
  const [item] = q.readQueue();
  assert.equal(item.uid, 'staff:7');
  assert.equal(item.host, 'acme.agentifyerp.co');
  assert.equal(q.myQueue().length, 1);
});

test('nothing is queued when nobody is signed in', async () => {
  reset();
  q.setQueueOwner(null);
  await assert.rejects(q.api.post('/api/notes', { body: 'x' }), /offline/);
  assert.equal(q.readQueue().length, 0);
});

test("another user's saved actions are kept, not replayed, and replay once their owner signs in", async () => {
  reset();
  q.setQueueOwner({ id: 7 });
  await q.api.post('/api/tasks', { title: 'call back' });
  q.setQueueOwner({ id: 9 }); // someone else signs in on the same phone
  online = true;
  await q.flushQueue();
  assert.equal(sent.length, 0);
  assert.equal(q.readQueue().length, 1);
  assert.equal(q.myQueue().length, 0);
  q.setQueueOwner({ id: 7 });
  await new Promise((resolve) => window.addEventListener('erp:synced', resolve, { once: true }));
  assert.equal(sent.length, 1);
  assert.equal(sent[0].url, '/api/tasks');
  assert.equal(q.readQueue().length, 0);
});

test('a portal user with the same id as a staff member does not get their actions', async () => {
  reset();
  q.setQueueOwner({ id: 7 });
  await q.api.post('/api/notes', { body: 'x' });
  q.setQueueOwner({ id: 7, portal: true });
  online = true;
  await q.flushQueue();
  assert.equal(sent.length, 0);
  assert.equal(q.readQueue().length, 1);
});

test('items saved on another workspace address are not replayed here', async () => {
  reset();
  store.set(KEY, JSON.stringify([{ id: 1, uid: 'staff:7', host: 'other.agentifyerp.co', method: 'POST', url: '/api/notes', body: {} }]));
  q.setQueueOwner({ id: 7 });
  online = true;
  await q.flushQueue();
  assert.equal(sent.length, 0);
  assert.equal(q.readQueue().length, 1);
});

test('legacy items without an owner are discarded unsent and reported', async () => {
  reset();
  store.set(KEY, JSON.stringify([{ id: 1, method: 'POST', url: '/api/notes', body: { body: 'old' } }]));
  online = true;
  const reported = new Promise((resolve) => window.addEventListener('erp:synced', (e) => resolve(e.detail), { once: true }));
  q.setQueueOwner({ id: 7 }); // signing in replays (and here cleans up) the queue
  const { failed } = await reported;
  assert.equal(sent.length, 0);
  assert.equal(q.readQueue().length, 0);
  assert.equal(failed.length, 1);
  assert.match(failed[0].error, /discarded/);
});

test('each saved item is sent with its own key, so the server can ignore a repeat', async () => {
  reset();
  q.setQueueOwner({ id: 7 });
  await q.api.post('/api/receipts', { contact_id: 3, amount: 5000 });
  await q.api.post('/api/accounting/expenses', { description: 'Fuel', amount: 900 });
  const keys = q.readQueue().map((x) => x.key);
  assert.equal(keys.length, 2);
  assert.ok(keys[0] && keys[1] && keys[0] !== keys[1]);
  online = true;
  await q.flushQueue();
  assert.deepEqual(sent.map((x) => x.key), keys);
  assert.equal(q.readQueue().length, 0);
});

test('field work forms queue offline; others still fail', async () => {
  reset();
  q.setQueueOwner({ id: 7 });
  for (const [m, url] of [['post', '/api/properties'], ['put', '/api/properties/4'], ['post', '/api/appointments'], ['post', '/api/rentals/leases/2/payments']]) {
    assert.deepEqual(await q.api[m](url, {}), { queued: true, offline: true }, url);
  }
  await assert.rejects(q.api.post('/api/sales', { amount: 1 }), /offline/);
  await assert.rejects(q.api.post('/api/properties', {}, { noQueue: true }), /offline/);
  assert.equal(q.readQueue().length, 4);
});

test('an item the server refuses is kept with the reason, can be retried with a change, or deleted', async () => {
  reset();
  q.setQueueOwner({ id: 7 });
  await q.api.post('/api/contacts', { full_name: 'Ali', phone: '0300' });
  await q.api.post('/api/notes', { body: 'after' });
  online = true;
  reply = (url, opts) => (url === '/api/contacts' && !JSON.parse(opts.body).force
    ? new Response(JSON.stringify({ error: 'Ali is already in your contacts', duplicate_id: 9 }), { status: 400, headers: { 'Content-Type': 'application/json' } })
    : ok());
  const r = await q.flushQueue();
  assert.equal(r.sent, 1, 'the items after a refused one are still sent');
  assert.equal(r.failed.length, 1);
  const [kept] = q.myQueue();
  assert.equal(kept.failed, true);
  assert.match(kept.error, /already/);
  assert.equal(kept.data.duplicate_id, 9);
  await q.flushQueue();
  assert.equal(sent.filter((x) => x.url === '/api/contacts').length, 1, 'a refused item is not resent by itself');
  await q.retryQueued(kept.id, { force: true });
  assert.equal(q.readQueue().length, 0);
  assert.equal(JSON.parse(sent.at(-1).body).force, true);
  assert.equal(sent.at(-1).key, kept.key, 'the retry keeps the same key');
  online = false;
  await q.api.post('/api/contacts', { full_name: 'Typed offline' });
  const id = q.myQueue()[0].id;
  q.removeQueued(id);
  assert.equal(q.readQueue().length, 0);
});

test('a busy server or an item being sent elsewhere waits for the next try', async () => {
  reset();
  q.setQueueOwner({ id: 7 });
  await q.api.post('/api/tasks', { title: 'a' });
  online = true;
  reply = () => new Response(JSON.stringify({ error: 'busy', in_progress: true }), { status: 409, headers: { 'Content-Type': 'application/json' } });
  await q.flushQueue();
  assert.equal(q.readQueue().length, 1);
  assert.equal(q.readQueue()[0].failed, undefined);
  reply = () => new Response('{"error":"x"}', { status: 503 });
  await q.flushQueue();
  assert.equal(q.readQueue()[0].failed, undefined);
});
