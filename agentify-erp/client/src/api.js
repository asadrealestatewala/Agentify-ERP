export class ApiError extends Error {
  constructor(message, status, data) { super(message); this.status = status; this.data = data; }
}

// ---- offline queue: field work is kept on the phone and replayed when the signal returns ----
// v1.187: more forms save offline (properties, visits, expenses, receipts, rent payments), every saved item carries a key the
// server remembers so it is never recorded twice (two tabs, a dropped reply), and an item the server refuses is kept in
// "Saved on this device" to fix, retry or delete instead of being thrown away.
const QKEY = 'erp-offline-queue';
const QUEUEABLE = [
  ['POST', /^\/api\/notes$/, 'Note'], ['POST', /^\/api\/contacts$/, 'New lead'], ['POST', /^\/api\/tasks$/, 'Task'], ['PUT', /^\/api\/tasks\/\d+$/, 'Task update'],
  ['POST', /^\/api\/hrm\/attendance(\/bulk)?$/, 'Attendance'], ['POST', /^\/api\/staff\/work-tasks$/, 'Work task'], ['PUT', /^\/api\/staff\/work-tasks\/\d+$/, 'Work task update'],
  ['POST', /^\/api\/properties$/, 'New property'], ['PUT', /^\/api\/properties\/\d+$/, 'Property changes'],
  ['POST', /^\/api\/appointments$/, 'Visit'], ['PUT', /^\/api\/appointments\/\d+$/, 'Visit changes'],
  ['POST', /^\/api\/accounting\/expenses$/, 'Expense voucher'], ['POST', /^\/api\/receipts$/, 'Receipt'],
  ['POST', /^\/api\/rentals\/leases\/\d+\/payments$/, 'Rent payment'],
];
const rule = (method, url) => QUEUEABLE.find(([m, re]) => m === method && re.test(url));
const canQueue = (method, url) => !!rule(method, url);
/** True when an api call was kept on this device instead of reaching the server. */
export const isQueued = (r) => !!(r && r.queued);
export const readQueue = () => { try { return JSON.parse(localStorage.getItem(QKEY) || '[]'); } catch { return []; } };
const writeQueue = (q) => { try { localStorage.setItem(QKEY, JSON.stringify(q)); } catch { /* storage full or blocked */ } window.dispatchEvent(new Event('erp:queue')); };
const newKey = () => { try { return crypto.randomUUID(); } catch { return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`; } };
/** A short line for the "Saved on this device" list. */
export function describeItem(item) {
  const b = item.body || {};
  const what = (rule(item.method, item.url) || [])[2] || 'Saved action';
  const name = b.full_name || [b.first_name, b.last_name].filter(Boolean).join(' ') || b.title || b.description || b.body || b.payee || '';
  const amt = Number(b.amount || b.total_price) > 0 ? Number(b.amount || b.total_price).toLocaleString() : '';
  return [what, String(name).slice(0, 60), amt].filter(Boolean).join(' · ');
}
// Each queued item records who saved it (user id, staff or portal) and on which workspace address. A shared phone can switch
// users while offline, so only the signed-in user's own items are replayed; the others wait for their owner to sign in again.
let owner = null; // { uid, host } of the signed-in user, or null when nobody is signed in
const hostNow = () => (typeof location === 'undefined' ? '' : location.host);
const isMine = (item) => !!owner && item.uid === owner.uid && item.host === owner.host;
/** Actions waiting on this device for the signed-in user (waiting and refused ones). */
export const myQueue = () => readQueue().filter(isMine);
/** Called whenever the signed-in user is known (or gone). Replays that user's saved actions. */
export function setQueueOwner(user) {
  owner = user && user.id != null ? { uid: `${user.portal ? 'portal' : 'staff'}:${user.id}`, host: hostNow() } : null;
  window.dispatchEvent(new Event('erp:queue'));
  if (owner) flushQueue();
}
const patchItem = (id, patch) => writeQueue(readQueue().map((x) => (x.id === id ? { ...x, ...patch } : x)));
/** Delete one saved item without sending it. */
export function removeQueued(id) { writeQueue(readQueue().filter((x) => !(x.id === id && isMine(x)))); }
/** Send a refused item again, optionally with changed fields (e.g. { force: true } for "Save anyway"). */
export function retryQueued(id, bodyPatch) {
  const it = readQueue().find((x) => x.id === id && isMine(x));
  if (!it) return Promise.resolve({ sent: 0, failed: [] });
  patchItem(id, { failed: false, error: null, data: null, body: bodyPatch ? { ...it.body, ...bodyPatch } : it.body });
  return flushQueue();
}
// only one tab sends at a time; the server's key check is the second guard
const withFlushLock = (fn) => (typeof navigator !== 'undefined' && navigator.locks?.request ? navigator.locks.request('erp-offline-flush', fn) : fn());
let flushing = false;
/**
 * Replay the signed-in user's waiting actions in order. Network failures stop the run (retry later). Each item is sent with
 * its own key (X-Offline-Key), so a repeat send returns the first result instead of recording it twice. Server rejections are
 * kept on the device marked as refused, with the reason, for the person to fix, retry or delete. Items saved before items were
 * stamped with their owner cannot be told apart, so they are dropped unsent (reported) rather than risk sending them as someone else.
 */
export async function flushQueue() {
  if (flushing || !owner) return { sent: 0, failed: [] };
  const legacy = readQueue().filter((x) => !x.uid || !x.host);
  const failed = legacy.map((x) => ({ ...x, error: 'An action saved on this device before an update was discarded because it did not record who saved it' }));
  if (legacy.length) writeQueue(readQueue().filter((x) => x.uid && x.host));
  const waiting = () => myQueue().filter((x) => !x.failed);
  if (!waiting().length) {
    if (failed.length) window.dispatchEvent(new CustomEvent('erp:synced', { detail: { sent: 0, failed } }));
    return { sent: 0, failed };
  }
  flushing = true;
  let sent = 0;
  try {
    await withFlushLock(async () => {
      for (const first of waiting()) {
        const item = readQueue().find((x) => x.id === first.id); // another tab may have sent or changed it
        if (!item || item.failed || !isMine(item)) continue;
        if (!item.key) { item.key = newKey(); patchItem(item.id, { key: item.key }); }
        let res;
        try {
          res = await fetch(item.url, { method: item.method, headers: { 'X-Requested-With': 'ERP', 'Content-Type': 'application/json', 'X-Offline-Key': item.key }, credentials: 'same-origin', body: JSON.stringify(item.body) });
        } catch { break; } // still offline
        if (res.status === 401) break; // signed out: keep everything for after sign-in
        let data = null; try { data = await res.json(); } catch { /* not json */ }
        if (res.status === 409 && data?.in_progress) break; // the same item is being saved right now; try again later
        if (res.status >= 500 || res.status === 429) break; // server busy: keep and try later
        if (!res.ok) {
          const error = (data && data.error) || `Request failed (${res.status})`;
          patchItem(item.id, { failed: true, error, data });
          failed.push({ ...item, error });
        } else {
          sent += 1;
          writeQueue(readQueue().filter((x) => x.id !== item.id));
          window.dispatchEvent(new CustomEvent('erp:item-synced', { detail: { item, result: data } }));
        }
      }
    });
  } finally { flushing = false; }
  if (sent || failed.length) { window.dispatchEvent(new CustomEvent('erp:synced', { detail: { sent, failed } })); if (sent) window.dispatchEvent(new Event('erp:data-changed')); }
  return { sent, failed };
}
if (typeof window !== 'undefined') window.addEventListener('online', () => flushQueue());

// ---- offline reading: the last copy of each screen's data the person opened is kept on this device, per user ----
// Cache Storage (not localStorage) so lists fit; wiped on sign-out by the service worker. Only used when the network fails.
export const DATA_CACHE = 'erp-data-v1';
const DATA_INDEX = 'erp-offline-data-index';
const DATA_MAX = 300;
const NO_DATA_CACHE = /^\/api\/(auth|ask|assistant|platform|meet|billing|export|reports\/export)\b|\/(export|download|pdf|stream)\b/;
const hasCaches = () => typeof caches !== 'undefined' && typeof location !== 'undefined';
const dataKey = (url) => `${location.origin}/__offline-data/${encodeURIComponent(owner.uid)}${url}`;
function rememberData(url, text) {
  if (!owner || !hasCaches() || NO_DATA_CACHE.test(url) || text.length > 1_500_000) return;
  const key = dataKey(url);
  caches.open(DATA_CACHE).then((c) => c.put(key, new Response(text, { headers: { 'Content-Type': 'application/json' } }))).then(() => {
    let idx = []; try { idx = JSON.parse(localStorage.getItem(DATA_INDEX) || '[]'); } catch { /* start again */ }
    idx = [key, ...idx.filter((k) => k !== key)];
    const drop = idx.slice(DATA_MAX); idx = idx.slice(0, DATA_MAX);
    try { localStorage.setItem(DATA_INDEX, JSON.stringify(idx)); } catch { /* full */ }
    if (drop.length) caches.open(DATA_CACHE).then((c) => Promise.all(drop.map((k) => c.delete(k)))).catch(() => {});
  }).catch(() => { /* private mode or storage full: reading offline just is not available */ });
}
async function savedData(url) {
  if (!owner || !hasCaches()) return undefined;
  try { const hit = await (await caches.open(DATA_CACHE)).match(dataKey(url)); return hit ? await hit.json() : undefined; } catch { return undefined; }
}
/** Forget every saved screen on this device (sign-out). */
export function clearSavedData() {
  try { localStorage.removeItem(DATA_INDEX); } catch { /* ignore */ }
  if (hasCaches()) caches.delete(DATA_CACHE).catch(() => {});
}

async function request(method, url, body, isForm, opts = {}) {
  const headers = { 'X-Requested-With': 'ERP' };
  if (body && !isForm) headers['Content-Type'] = 'application/json';
  let res;
  try {
    res = await fetch(url, { method, headers, credentials: 'same-origin', keepalive: !isForm, body: body ? (isForm ? body : JSON.stringify(body)) : undefined });
  } catch (e) {
    // no connection: keep field actions for later instead of losing them
    if (!isForm && !opts.noQueue && owner && canQueue(method, url)) {
      writeQueue([...readQueue(), { id: Date.now() + Math.random(), key: newKey(), uid: owner.uid, host: owner.host, method, url, body, at: new Date().toISOString() }]);
      return { queued: true, offline: true };
    }
    // reading: show the copy saved the last time this screen was opened
    if (method === 'GET') { const saved = await savedData(url); if (saved !== undefined) return saved; }
    throw new ApiError(method === 'GET' ? 'You are offline and this screen has not been opened on this device yet. It will load when you are back online.' : 'You appear to be offline. Check your connection and try again.', 0);
  }
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) {
    if (res.status === 401 && !url.includes('/auth/')) window.dispatchEvent(new Event('erp:unauthorized'));
    throw new ApiError((data && data.error) || `Request failed (${res.status})`, res.status, data);
  }
  if (method === 'GET' && text && url.startsWith('/api/')) rememberData(url, text);
  return data;
}

/** Build a query string, skipping empty values. */
export function qs(params = {}) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params || {})) {
    if (v === undefined || v === null || v === '') continue;
    p.set(k, typeof v === 'object' ? JSON.stringify(v) : v);
  }
  const s = p.toString();
  return s ? `?${s}` : '';
}

export const api = {
  get: (url, params) => request('GET', url + qs(params)),
  // opts.noQueue: fail offline instead of saving on the device (the next step needs the server's answer straight away)
  post: (url, body = {}, opts) => request('POST', url, body, false, opts),
  put: (url, body = {}, opts) => request('PUT', url, body, false, opts),
  patch: (url, body = {}) => request('PATCH', url, body),
  del: (url) => request('DELETE', url),
  upload: (url, formData) => request('POST', url, formData, true),
};

/** Authenticated download of exports (xlsx/csv) — fetch as blob so cookies + CSRF header apply. */
export async function download(url, params, filename) {
  const res = await fetch(url + qs(params), { credentials: 'same-origin', headers: { 'X-Requested-With': 'ERP' } });
  if (!res.ok) {
    let msg = 'Export failed';
    try { msg = (await res.json()).error || msg; } catch { /* ignore */ }
    throw new ApiError(msg, res.status);
  }
  const blob = await res.blob();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export const fileUrl = (path) => (path ? `/uploads/${path}` : null);

/** POST then save the response as a file (e.g. assistant PDF report). */
export async function downloadPost(url, body, filename) {
  const res = await fetch(url, { method: 'POST', credentials: 'same-origin', headers: { 'X-Requested-With': 'ERP', 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) {
    let msg = 'Download failed';
    try { msg = (await res.json()).error || msg; } catch { /* ignore */ }
    throw new ApiError(msg, res.status);
  }
  const blob = await res.blob();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
