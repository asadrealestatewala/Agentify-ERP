// Builds the runtime helpers for one region configuration (a pack plus the workspace's own overrides).
// The same function runs on the server (per request) and in the browser (once, after sign-in).
import { createMoney } from './money.js';
import { createUnits } from './units.js';
import { createPhone } from './phone.js';
import { createFormat } from './format.js';
import { createT, direction } from './i18n.js';
import { createPrice } from './price.js';

export { createMoney, createUnits, createPhone, createFormat, createT, direction, createPrice };
export { sdlt, dldFees, closingCosts, monthlyExtras, bands } from './purchaseCosts.js';
export { effective, bracketTax } from './rules.js';
export { roundHalfAway } from './money.js';
export { ALL_PAYMENT_METHODS, ONLINE_METHODS, PK_WALLETS, paymentMethodsFor, otherOnlineLabel, payByHint, verifyChannelsHint } from './payments.js';

/** The default configuration is Pakistan, byte-for-byte what the app did before regions existed. */
export const PK_DEFAULTS = Object.freeze({
  region: 'PK', locale: 'en-PK', currency: 'PKR', money_scale: 0, currency_style: 'code_prefix', date_style: 'DD-Mon-YYYY', time_style: '12h',
  timezone: 'Asia/Karachi', units_system: 'mixed', marla_sqft: 272.25, phone: { calling_code: '92', trunk: '0', match_tail: 10, national_length: [10] },
  language: 'en', terminology: {}, flags: {}, price_style: 'south_asian', rent_suffix: ' / month',
});

const TERM_WORDS = [['sales_agent', 'Sales Agent'], ['customer', 'Customer'], ['buyer', 'Buyer'], ['seller', 'Seller']];
function localizeTerms(text, terms) {
  if (typeof text !== 'string' || !terms) return text;
  let out = text;
  for (const [key, word] of TERM_WORDS) {
    const to = terms[key];
    if (!to || to === word) continue;
    out = out.replace(new RegExp(`\\b${word}(s?)\\b`, 'g'), (_m, pl) => to + pl)
      .replace(new RegExp(`\\b${word.toLowerCase()}(s?)\\b`, 'g'), (_m, pl) => to.toLowerCase() + pl);
  }
  return out;
}

/** Lower-cases a term for use mid-sentence, leaving acronyms alone ("Holding deposit" -> "holding deposit", "MOU deposit" stays). */
const midSentence = (w) => (/^[A-Z][A-Z]/.test(w) ? w : w.charAt(0).toLowerCase() + w.slice(1));
/**
 * Brokerage deal words (v1.177). Pakistan uses Token and Bayana; other countries name the two deposits in their own words
 * through terminology.deal_token / deal_bayana (and deal_page for the menu and page title). Only used on deal screens,
 * where "token" never means an API or sign-in token.
 */
function dealTextFor(text, terms) {
  if (typeof text !== 'string' || !terms?.deal_token || !terms?.deal_bayana) return text;
  const tok = terms.deal_token, bay = terms.deal_bayana;
  const page = terms.deal_page || `${tok} & ${midSentence(bay)}`;
  return text.replace(/\bToken & [Bb]ayana\b/g, page).replace(/\btoken & bayana\b/g, midSentence(page))
    .replace(/\bTokens\b/g, `${tok}s`).replace(/\btokens\b/g, `${midSentence(tok)}s`)
    .replace(/\bToken\b/g, tok).replace(/\btoken\b/g, midSentence(tok))
    .replace(/\bBayana\b/g, bay).replace(/\bbayana\b/g, midSentence(bay));
}

export function buildRegion(cfg = {}) {
  const c = { ...PK_DEFAULTS, ...cfg, phone: { ...PK_DEFAULTS.phone, ...(cfg.phone || {}) } };
  return {
    config: c,
    money: createMoney({ currency: c.currency, scale: c.money_scale, locale: c.locale, style: c.currency_style }),
    units: createUnits({ marlaSqFt: c.marla_sqft }),
    phone: createPhone(c.phone),
    fmt: createFormat({ date_style: c.date_style, time_style: c.time_style, timezone: c.timezone }),
    price: createPrice({ price_style: c.price_style, currency: c.currency, locale: c.locale, money_scale: c.money_scale, rent_suffix: c.rent_suffix }),
    dir: direction(c.language || c.locale),
    /** Name of the national ID in this country (CNIC, SSN, Emirates ID, ...), without the "(last 4 shown)" suffix. */
    idLabel: String(c.identity?.national_id?.label || 'CNIC').replace(/\s*\(.*\)\s*$/, ''),
    /** Name of the ID asked of employees (Canada: SIN for payroll), falling back to the client ID name. */
    staffIdLabel: String(c.identity?.employee_id?.label || c.identity?.national_id?.label || 'CNIC').replace(/\s*\(.*\)\s*$/, ''),
    /** True for Pakistan, where the CNIC is stored on the contact itself. */
    isPK: (c.region || 'PK') === 'PK',
    /** Rewrites generic English labels with this country's own words ("Customers" -> "Clients"). Pakistan has no terms, so text is returned unchanged. */
    localize: (text) => localizeTerms(/^Token & Bayana$/.test(text) ? dealTextFor(text, c.terminology) : text, c.terminology),
    /** Deal screens: swaps Token / Bayana for this country's deposit words. Pakistan has none, so text is unchanged. */
    dealText: (text) => dealTextFor(text, c.terminology),
    /** Labels for the charges asked at a deal's close, by key (cda, transfer, government ...). Pakistan keeps its own. */
    dealChargeLabel: (key, fallback) => c.deal_charge_labels?.[key] ?? fallback,
    /** Terminology with a fallback to the given English default: term('agent', 'Sales Agent'). */
    term: (key, fallback) => c.terminology?.[key] ?? fallback ?? key,
  };
}
