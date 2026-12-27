// Starter lists (property types, lead sources, amenities) follow the workspace's region. The original lists are Pakistan's
// (Plots, Files, Zameen.com, Mosque ...); a workspace in another region gets its country's lists instead. Runs once per
// workspace, after the workspace has its starter lists, and never touches a list the customer has already used.
import { all, get, run, getSetting, setSetting } from '../db.js';
import { currentRegion } from './runtime.js';
import { paymentMethodsFor, PK_WALLETS } from '../../../shared/region/payments.js';

const LISTS = [
  ['property_type', (c) => (c.property_types || []).map((t) => t.label), "SELECT 1 FROM properties WHERE property_type=? LIMIT 1"],
  ['lead_source', (c) => c.lead_sources || [], 'SELECT 1 FROM contacts WHERE lead_source=? LIMIT 1'],
  ['amenity', (c) => c.amenities || [], null],
];

export function syncRegionLookups() {
  const c = currentRegion().config;
  if (c.region === 'PK') return false;
  const key = `region_lookups_v1:${c.region}`;
  if (getSetting(key)) return false;
  if (!get("SELECT 1 FROM lookups WHERE type='property_type' LIMIT 1")) return false; // starter lists not created yet
  for (const [type, desired, usedSql] of LISTS) {
    const want = desired(c);
    if (!want.length) continue;
    const have = all('SELECT id, value FROM lookups WHERE type=?', type);
    const haveVals = new Set(have.map((r) => r.value));
    want.forEach((v, i) => { if (!haveVals.has(v)) run('INSERT INTO lookups(type, value, sort_order) VALUES(?,?,?)', type, v, i); else run('UPDATE lookups SET sort_order=?, active=1 WHERE type=? AND value=?', i, type, v); });
    for (const r of have) if (!want.includes(r.value) && !(usedSql && get(usedSql, r.value)) && r.value !== 'Other') run('DELETE FROM lookups WHERE id=?', r.id);
  }
  setSetting(key, '1');
  return true;
}

// The starter payment methods are Pakistan's (Easypaisa, JazzCash, and a sample Meezan Bank account). A workspace in another
// region gets its own methods (Canada: Interac e-Transfer first); a wallet nobody has used is removed, and the sample bank
// details are cleared only while they are still the untouched sample. Runs once per workspace.
const SAMPLE_IBAN = 'PK00MEZN0001234567890123';
const usedMethod = (v) => ['receipts', 'rent_payments', 'payment_claims'].some((t) => {
  try { return !!get(`SELECT 1 FROM ${t} WHERE method=? LIMIT 1`, v); } catch { return false; } // table may not exist yet
});
export function syncRegionPaymentMethods() {
  const c = currentRegion().config;
  if (c.region === 'PK') return false;
  const key = `region_payment_methods_v1:${c.region}`;
  if (getSetting(key)) return false;
  const have = all("SELECT id, value, meta FROM lookups WHERE type='payment_method'");
  if (!have.length) return false; // starter lists not created yet
  const want = paymentMethodsFor(c);
  const haveVals = new Set(have.map((r) => r.value));
  const KIND = { 'Interac e-Transfer': 'Online', 'Bank Transfer': 'Bank', Cash: 'Cash', Cheque: 'Cheque', 'Online Transfer': 'Online', Other: 'Other' };
  want.forEach((v, i) => { if (!haveVals.has(v)) run("INSERT INTO lookups(type, value, meta, sort_order) VALUES('payment_method',?,?,?)", v, JSON.stringify({ kind: KIND[v] || 'Other' }), i); else run("UPDATE lookups SET sort_order=? WHERE type='payment_method' AND value=?", i, v); });
  for (const r of have) {
    if (PK_WALLETS.includes(r.value) && !want.includes(r.value) && !usedMethod(r.value)) { run('DELETE FROM lookups WHERE id=?', r.id); continue; }
    let meta = null; try { meta = r.meta ? JSON.parse(r.meta) : null; } catch { /* not JSON: leave it */ }
    if (meta?.iban === SAMPLE_IBAN) run('UPDATE lookups SET meta=? WHERE id=?', JSON.stringify({ kind: meta.kind || 'Bank' }), r.id);
  }
  setSetting(key, '1');
  return true;
}
