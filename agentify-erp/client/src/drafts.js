// Unfinished forms are kept as drafts on this device, so switching to something urgent (a lead walks in while a journal
// entry is half typed) never loses what was entered. Drafts belong to the signed-in user on this workspace address, like
// the offline queue in api.js: a shared computer or phone never shows one person's draft to another.

const KEY = 'erp-form-drafts';
const MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000; // a draft nobody came back to in two weeks is dropped
const MAX_DRAFTS = 20; // per user; the oldest go first

let owner = null; // `staff:7@acme.agentifyerp.co`, or null when nobody is signed in
const open = new Set(); // ids of forms on screen right now (their chip is hidden from the Drafts bar)

const hostNow = () => (typeof location === 'undefined' ? '' : location.host);
const emit = () => { try { window.dispatchEvent(new Event('erp:drafts')); } catch { /* no window (tests) */ } };
const readAll = () => { try { const v = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
const writeAll = (list) => { try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* storage full or blocked */ } emit(); };
const fresh = (d, now = Date.now()) => now - (Date.parse(d.at) || 0) < MAX_AGE_MS;

/** Called whenever the signed-in user is known (or gone). */
export function setDraftOwner(user) {
  owner = user && user.id != null ? `${user.portal ? 'portal' : 'staff'}:${user.id}@${hostNow()}` : null;
  // runs while the app renders: tidy and tell the Drafts bar afterwards, never during the render
  setTimeout(() => {
    const all = readAll();
    const kept = all.filter((d) => fresh(d));
    if (kept.length !== all.length) writeAll(kept); else emit();
  }, 0);
}

/** The signed-in user's drafts, newest first. */
export function listDrafts() {
  if (!owner) return [];
  return readAll().filter((d) => d.owner === owner && fresh(d)).sort((a, b) => String(b.at).localeCompare(String(a.at)));
}

export function getDraft(id) { return listDrafts().find((d) => d.id === id) || null; }

/** Save (or replace) one draft: `label` names it in the Drafts bar, `path` reopens it, `data` is the form's values. */
export function saveDraft(id, { label, path, data }) {
  if (!owner || !id) return null;
  const draft = { id, owner, label: label || 'Unsaved form', path: path || '/', data, at: new Date().toISOString() };
  const others = readAll().filter((d) => !(d.owner === owner && d.id === id) && fresh(d));
  const mine = others.filter((d) => d.owner === owner);
  let rest = others;
  if (mine.length >= MAX_DRAFTS) {
    const drop = new Set(mine.sort((a, b) => String(a.at).localeCompare(String(b.at))).slice(0, mine.length - MAX_DRAFTS + 1));
    rest = others.filter((d) => !drop.has(d));
  }
  writeAll([...rest, draft]);
  return draft;
}

export function removeDraft(id) {
  if (!owner) return;
  const all = readAll();
  const left = all.filter((d) => !(d.owner === owner && d.id === id));
  if (left.length !== all.length) writeAll(left);
}

/** Forms on screen right now. */
export function markOpen(id, on) { if (on) open.add(id); else open.delete(id); emit(); }
export const isOpen = (id) => open.has(id);
