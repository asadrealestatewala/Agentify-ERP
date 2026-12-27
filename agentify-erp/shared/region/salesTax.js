// Sales tax on the agency's own services (commission and the charges it keeps), from the region pack's `sales_tax`
// table: rates per province with start and end dates, so a rate change is a pack edit. A workspace switches it on once it
// is registered and may replace the rates with its own (its accountant's) list. All amounts are integer minor units;
// rates are basis points (13% = 1300; Quebec's QST is 997.5). Pure functions: the same code runs on the server and in the browser.
import { roundHalfAway } from './money.js';

const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** Components in force for a province on a date, e.g. [{ name: 'HST', rate_bp: 1300 }]. Empty when the pack has none. */
export function packRates(cfg, subRegion, date) {
  const table = cfg?.sales_tax?.rates?.[subRegion] || [];
  const d = ISO.test(String(date || '')) ? date : new Date().toISOString().slice(0, 10);
  return table.filter((r) => (!r.from || r.from <= d) && (!r.to || d <= r.to)).map((r) => ({ name: r.name, rate_bp: r.rate_bp }));
}

/** Clean a workspace's own rate list: up to 3 components, each 0% to 30%. */
export function cleanRates(list) {
  if (!Array.isArray(list)) return [];
  return list.slice(0, 3).map((r) => ({ name: String(r?.name || '').trim().slice(0, 20), rate_bp: Math.round(Number(r?.rate_bp) * 100) / 100 }))
    .filter((r) => r.name && Number.isFinite(r.rate_bp) && r.rate_bp > 0 && r.rate_bp <= 3000);
}

/**
 * What applies to this workspace on a date. `setting` is the workspace's saved choice:
 * { enabled, registration_no, own_rates: [{ name, rate_bp }] | null }. Returns { enabled, components, label, registration_no }.
 */
export function salesTaxFor(cfg, setting, date) {
  const s = setting || {};
  const own = cleanRates(s.own_rates);
  const components = own.length ? own : packRates(cfg, cfg?.sub_region, date);
  return {
    enabled: !!s.enabled && components.length > 0,
    components,
    own: own.length > 0,
    label: cfg?.sales_tax?.label || 'Sales tax',
    registration_label: cfg?.sales_tax?.registration_label || 'Tax registration number',
    registration_no: String(s.registration_no || '').trim(),
  };
}

/** Tax on one amount: each component rounded on its own, as it is shown on an invoice. */
export function taxOn(amount, components) {
  const lines = (components || []).map((c) => ({ name: c.name, rate_bp: c.rate_bp, tax: roundHalfAway((Math.max(0, amount) * c.rate_bp) / 10000) }));
  return { lines, total: lines.reduce((a, l) => a + l.tax, 0) };
}

/** "HST 13%" or "GST 5% + QST 9.975%". */
export const ratesText = (components) => (components || []).map((c) => `${c.name} ${Number((c.rate_bp / 100).toFixed(3))}%`).join(' + ');
