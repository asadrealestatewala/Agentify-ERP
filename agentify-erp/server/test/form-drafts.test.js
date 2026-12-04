// Form drafts (client/src/drafts.js): half-filled forms kept on the device belong to the user and workspace that typed them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const store = new Map();
globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
globalThis.window = globalThis.window || new EventTarget();
globalThis.location = { host: 'acme.agentifyerp.co' };
const d = await import('../../client/src/drafts.js');
const KEY = 'erp-form-drafts';
const reset = () => store.clear();

test('a draft is saved, listed and read back for the signed-in user', () => {
  reset();
  d.setDraftOwner({ id: 7 });
  d.saveDraft('journal-new', { label: 'Journal entry', path: '/accounting/journals?draft=journal-new', data: { memo: 'rent', lines: [{ debit: '500' }] } });
  const got = d.getDraft('journal-new');
  assert.equal(got.label, 'Journal entry');
  assert.deepEqual(got.data, { memo: 'rent', lines: [{ debit: '500' }] });
  assert.equal(d.listDrafts().length, 1);
  d.saveDraft('journal-new', { label: 'Journal entry', path: '/x', data: { memo: 'rent 2' } });
  assert.equal(d.listDrafts().length, 1, 'saving again replaces the same draft');
  assert.equal(d.getDraft('journal-new').data.memo, 'rent 2');
  d.removeDraft('journal-new');
  assert.equal(d.getDraft('journal-new'), null);
});

test("another user's drafts on the same device are kept but never shown", () => {
  reset();
  d.setDraftOwner({ id: 7 });
  d.saveDraft('receipt-new', { label: 'Receipt', path: '/receipts/new', data: { amount: 1 } });
  d.setDraftOwner({ id: 8 });
  assert.equal(d.listDrafts().length, 0);
  assert.equal(d.getDraft('receipt-new'), null);
  d.removeDraft('receipt-new'); // cannot remove someone else's
  d.setDraftOwner({ id: 7 });
  assert.equal(d.listDrafts().length, 1);
  d.setDraftOwner({ id: 7, portal: true });
  assert.equal(d.listDrafts().length, 0, 'a portal login with the same number is a different person');
});

test('drafts are per workspace address', () => {
  reset();
  d.setDraftOwner({ id: 7 });
  d.saveDraft('sale-new', { label: 'Sale', path: '/sales/new', data: {} });
  globalThis.location = { host: 'other.agentifyerp.co' };
  d.setDraftOwner({ id: 7 });
  assert.equal(d.listDrafts().length, 0);
  globalThis.location = { host: 'acme.agentifyerp.co' };
  d.setDraftOwner({ id: 7 });
  assert.equal(d.listDrafts().length, 1);
});

test('nothing is saved when nobody is signed in', () => {
  reset();
  d.setDraftOwner(null);
  assert.equal(d.saveDraft('x', { data: {} }), null);
  assert.equal(store.get(KEY), undefined);
});

test('drafts older than 14 days are dropped, and at most 20 are kept per person', () => {
  reset();
  d.setDraftOwner({ id: 7 });
  d.saveDraft('old', { label: 'Old', path: '/', data: {} });
  const all = JSON.parse(store.get(KEY));
  all[0].at = new Date(Date.now() - 15 * 24 * 3600 * 1000).toISOString();
  store.set(KEY, JSON.stringify(all));
  assert.equal(d.getDraft('old'), null);
  for (let i = 0; i < 25; i++) d.saveDraft(`f${i}`, { label: `F${i}`, path: '/', data: { i } });
  assert.equal(d.listDrafts().length, 20);
  assert.equal(d.getDraft('f24').data.i, 24, 'the newest are kept');
});

test('forms on screen are tracked so the Drafts bar can hide them', () => {
  d.markOpen('lease-new', true);
  assert.equal(d.isOpen('lease-new'), true);
  d.markOpen('lease-new', false);
  assert.equal(d.isOpen('lease-new'), false);
});

test('the main long forms keep drafts and clear them after a successful save', () => {
  const src = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../client/src/pages');
  const forms = { 'Accounting.jsx': 'journal-new', 'ContactForm.jsx': 'contact-new', 'Rentals.jsx': 'lease-new', 'Receipts.jsx': 'receipt-new', 'Sales.jsx': 'sale-new', 'Vendors.jsx': 'expense-new', 'PropertyForm.jsx': 'property-new' };
  for (const [file, id] of Object.entries(forms)) {
    const s = fs.readFileSync(path.join(src, file), 'utf8');
    assert.ok(s.includes('useFormDraft(') && s.includes(id), `${file} uses useFormDraft for ${id}`);
    assert.ok(s.includes('draft.clear()'), `${file} clears its draft after saving`);
  }
});
