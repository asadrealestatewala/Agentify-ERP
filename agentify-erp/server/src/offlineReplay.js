// Offline replay guard (v1.187). The phone app keeps field work saved with no signal and sends it later (client/src/api.js).
// Each saved item carries its own key in the X-Offline-Key header. The first time a key arrives the request runs normally and
// a successful answer is remembered; the same key again (two open tabs, a reply lost on a weak signal) gets that same answer
// back and nothing is recorded twice. A refused request is not remembered, so the person can fix it and send it again.
import { currentDb } from './db.js';

const iso = (ms = Date.now()) => new Date(ms).toISOString(); // UTC, so ages compare the same in every workspace time zone

const ready = new WeakSet();
const DDL = `CREATE TABLE IF NOT EXISTS offline_replays(
  key TEXT NOT NULL, user_key TEXT NOT NULL, method TEXT NOT NULL, path TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending',
  code INTEGER, body TEXT, created_at TEXT NOT NULL, PRIMARY KEY(user_key, key));
CREATE INDEX IF NOT EXISTS idx_offline_replays_at ON offline_replays(created_at);`;
const KEEP_DAYS = 30;
const STALE_PENDING_MS = 2 * 60_000; // a request that never finished (server restart) frees its key after this

export function offlineReplay(req, res, next) {
  const key = String(req.get('X-Offline-Key') || '').trim();
  if (!key || !req.user || !['POST', 'PUT', 'PATCH'].includes(req.method)) return next();
  if (key.length > 100 || !/^[\w-]+$/.test(key)) return res.status(400).json({ error: 'Invalid offline key' });
  const d = currentDb(); // the request's own workspace database, also used after the handler has answered
  if (!ready.has(d)) { d.exec(DDL); ready.add(d); d.prepare('DELETE FROM offline_replays WHERE created_at < ?').run(iso(Date.now() - KEEP_DAYS * 86_400_000)); }
  const userKey = `${req.user.portal ? 'portal' : 'staff'}:${req.user.id}`;
  const prev = d.prepare('SELECT status, code, body, created_at FROM offline_replays WHERE user_key=? AND key=?').get(userKey, key);
  if (prev && prev.status === 'done') {
    res.set('X-Offline-Replayed', '1');
    return res.status(prev.code || 200).type('application/json').send(prev.body || 'null');
  }
  if (prev) {
    const age = Date.now() - Date.parse(prev.created_at);
    if (!(age > STALE_PENDING_MS)) return res.status(409).json({ error: 'This saved item is being sent right now', in_progress: true });
    d.prepare('DELETE FROM offline_replays WHERE user_key=? AND key=?').run(userKey, key);
  }
  try {
    d.prepare('INSERT INTO offline_replays(key, user_key, method, path, status, created_at) VALUES(?,?,?,?,?,?)').run(key, userKey, req.method, req.originalUrl.slice(0, 300), 'pending', iso());
  } catch { return res.status(409).json({ error: 'This saved item is being sent right now', in_progress: true }); }
  let settled = false;
  const settle = (code, body) => {
    if (settled) return; settled = true;
    try {
      if (code >= 200 && code < 300) d.prepare("UPDATE offline_replays SET status='done', code=?, body=? WHERE user_key=? AND key=?").run(code, body === undefined ? 'null' : JSON.stringify(body), userKey, key);
      else d.prepare('DELETE FROM offline_replays WHERE user_key=? AND key=?').run(userKey, key);
    } catch { /* never break the answer itself */ }
  };
  const json = res.json.bind(res);
  res.json = (body) => { settle(res.statusCode, body); return json(body); };
  res.on('finish', () => settle(res.statusCode, undefined));
  res.on('close', () => { if (!settled) settle(0); }); // connection dropped before an answer: free the key
  return next();
}
