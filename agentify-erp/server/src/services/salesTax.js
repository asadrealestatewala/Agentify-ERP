// Sales tax a workspace charges on its own services (Canada: GST/HST, and QST in Quebec) and the tax it has collected.
// Rates come from the region pack by the workspace's province (shared/region/salesTax.js); the workspace switches it on
// with its registration number and may enter its accountant's own rates. Tax collected is a liability (2350) until it is
// paid to the tax authority, so it is never income.
import { all, get, run, getSetting, setSetting } from '../db.js';
import { bad, jparse } from '../util.js';
import { audit } from '../audit.js';
import { currentRegion } from '../regions/runtime.js';
import { salesTaxFor, cleanRates, taxOn, ratesText } from '../../../shared/region/salesTax.js';

export const TAX_ACCOUNT = '2350';

/** Added to the chart the first time tax is charged. */
export function ensureTaxAccount() {
  if (get('SELECT id FROM accounts WHERE code=?', TAX_ACCOUNT)) return;
  const label = currentRegion().config.sales_tax?.label || 'Sales Tax';
  run('INSERT INTO accounts(code,name,type,subtype,parent_id,is_system,active) VALUES(?,?,?,?,?,1,1)', TAX_ACCOUNT, `${label} Payable`, 'liability', null,
    get("SELECT id FROM accounts WHERE code='2000'")?.id ?? null);
}

export const salesTaxSetting = () => jparse(getSetting('sales_tax'), {}) || {};

/** What this workspace charges on a date (enabled only once switched on and a rate is known). */
export function currentSalesTax(date) {
  const cfg = currentRegion().config;
  return { ...salesTaxFor(cfg, salesTaxSetting(), date), available: !!cfg.sales_tax, province: cfg.sub_region || null,
    note: cfg.sales_tax?.note || null, applies_to: cfg.sales_tax?.applies_to || null, registration_example: cfg.sales_tax?.registration_example || null };
}

/** Tax on an amount for this workspace (zero when switched off). */
export function chargeTax(amount, date) {
  const t = currentSalesTax(date);
  if (!t.enabled || amount <= 0) return { lines: [], total: 0 };
  return taxOn(amount, t.components);
}

export function saveSalesTax(req, b = {}) {
  const cfg = currentRegion().config;
  if (!cfg.sales_tax) throw bad('Sales tax is not set up for your country yet');
  const enabled = b.enabled === true;
  const reg = String(b.registration_no || '').trim().toUpperCase();
  if (enabled && !reg) throw bad(`Enter your ${cfg.sales_tax.registration_label || 'tax registration number'} to switch sales tax on`);
  if (reg && cfg.sales_tax.registration_pattern && !new RegExp(cfg.sales_tax.registration_pattern).test(reg)) {
    throw bad(`That does not look like a ${cfg.sales_tax.registration_label || 'registration number'}${cfg.sales_tax.registration_example ? ` (for example ${cfg.sales_tax.registration_example})` : ''}`);
  }
  const own = b.use_own_rates ? cleanRates(b.own_rates) : [];
  if (b.use_own_rates && !own.length) throw bad('Enter at least one rate, for example HST 13');
  const value = { enabled, registration_no: reg, own_rates: own.length ? own : null };
  setSetting('sales_tax', JSON.stringify(value));
  audit(req, 'Updated sales tax', 'settings', null, { enabled, own_rates: own.length ? ratesText(own) : null });
  return currentSalesTax();
}

/** Tax collected (credits less reversals) between two dates, by month, with the sales it came from. */
export function taxCollected(from, to) {
  const acc = get('SELECT id FROM accounts WHERE code=?', TAX_ACCOUNT);
  if (!acc) return { total: 0, months: [], rows: [] };
  const where = 'jl.account_id=? AND j.date>=? AND j.date<=?';
  const rows = all(`SELECT j.date, j.memo, j.ref_type, j.ref_id, jl.sale_id, s.sale_no, c.full_name contact, jl.credit - jl.debit amount
    FROM journal_lines jl JOIN journals j ON j.id=jl.journal_id LEFT JOIN sales s ON s.id=jl.sale_id LEFT JOIN contacts c ON c.id=jl.contact_id
    WHERE ${where} ORDER BY j.date, j.id`, acc.id, from, to);
  const byMonth = new Map();
  for (const r of rows) byMonth.set(r.date.slice(0, 7), (byMonth.get(r.date.slice(0, 7)) || 0) + r.amount);
  return { total: rows.reduce((a, r) => a + r.amount, 0), months: [...byMonth].map(([month, amount]) => ({ month, amount })), rows };
}
