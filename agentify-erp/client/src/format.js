// All display formatting lives here so dates/currency are consistent app-wide. It follows the workspace's region
// (set once after sign-in with setRegion); until then, and for Pakistan, the output is exactly what it always was.
import { buildRegion } from '../../shared/region/index.js';
import { paymentMethodsFor, ONLINE_METHODS, PK_WALLETS, otherOnlineLabel, payByHint } from '../../shared/region/payments.js';

let R = buildRegion({});
/** Apply a workspace's region configuration (from /api/auth/region). */
export function setRegion(cfg) { R = buildRegion(cfg || {}); }
export const getRegion = () => R;
/** Deal words for help text: a text (or a whole guide, release or tour) that talks about the token and bayana is shown with
 * this country's deposit words. Pakistan has none, so nothing changes; text that never mentions bayana is left alone. */
export const dealWords = (text, about = text) => (/bayana/i.test(typeof about === 'string' ? about : JSON.stringify(about || '')) ? R.dealText(text) : text);

// ---- Payment methods offered to this workspace (Pakistan: wallets; Canada: Interac e-Transfer; elsewhere: no wallets)
export { ONLINE_METHODS };
export const payMethods = () => paymentMethodsFor(R.config);
export const isWallet = (m) => PK_WALLETS.includes(m);
/** Customer-facing label of a method ("Online Transfer" reads "Other wallet / app" in Pakistan). */
export const payMethodLabel = (m, { office = false } = {}) => (m === 'Online Transfer' ? otherOnlineLabel(R.config) : m === 'Bank Transfer' ? 'Bank transfer' : m === 'Cash' && office ? 'Cash at office' : m);
export const payHint = () => payByHint(R.config);
/** Example bank names for a "Bank / channel" field. */
export const bankExample = () => (R.isPK ? 'e.g. HBL, Meezan' : R.config.region === 'CA' ? 'e.g. RBC, TD, Scotiabank' : 'Bank name');
/** Where staff confirm a payment arrived, for the "Verified on" list. */
export const verifyChannels = () => (R.isPK ? ['Bank portal', 'Easypaisa account', 'JazzCash account', 'Other wallet', 'Cash received', 'Bank statement', 'Other']
  : ['Online banking', ...(payMethods().includes('Interac e-Transfer') ? ['Interac e-Transfer notification'] : []), 'Bank statement', 'Cash received', 'Other']);
/** The "Verified on" choice that fits a payment method. */
export const verifyChannelFor = (m) => (m === 'Easypaisa' ? 'Easypaisa account' : m === 'JazzCash' ? 'JazzCash account' : m === 'Cash' ? 'Cash received'
  : m === 'Interac e-Transfer' && !R.isPK ? 'Interac e-Transfer notification' : R.isPK ? 'Bank portal' : 'Online banking');

export const money = (n, opts) => R.money.format(n, opts);
export const num = (n) => R.money.number(n);
/** Compact money for tight spaces: 1.2M, 450K */
export const moneyShort = (n) => R.money.short(n);

/** 'YYYY-MM-DD' (or timestamp) -> '07-Oct-2026' in Pakistan, other styles elsewhere */
export const date = (s) => R.fmt.date(s);
export const dateTime = (s) => R.fmt.dateTime(s);
export const month = (s) => R.fmt.month(s);
/** A UTC instant ('…Z') shown as date and time in the workspace's timezone. */
export function dateTimeUtc(iso) {
  const d = iso ? new Date(iso) : null;
  if (!d || Number.isNaN(d.getTime())) return R.fmt.dateTime(iso);
  return R.fmt.dateTime(d.toLocaleString('sv-SE', { timeZone: R.config.timezone }));
}

/** Today in the workspace's timezone as YYYY-MM-DD (Pakistan: Asia/Karachi) */
export const today = () => R.fmt.today();
export const todayPK = today;

export const titleCase = (s) => String(s || '').replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

export function ago(s) {
  if (!s) return '—';
  const [y, mo, d, h, mi, se] = (s.match(/\d+/g) || []).map(Number);
  // the stored text is wall-clock time in the workspace's zone; find that zone's offset at that moment
  const wall = Date.UTC(y, mo - 1, d, h || 0, mi || 0, se || 0);
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: R.config.timezone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
    .formatToParts(new Date(wall)).map((p) => [p.type, p.value]));
  const offset = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second) - wall;
  const diff = (Date.now() - (wall - offset)) / 1000;
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  if (diff < 86400 * 30) return `${Math.floor(diff / 86400)}d ago`;
  return date(s);
}

export const initials = (name = '') => name.split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0]).join('').toUpperCase();

export const DATE_PRESETS = [
  ['today', 'Today'], ['yesterday', 'Yesterday'], ['this_week', 'This week'], ['this_month', 'This month'], ['last_month', 'Last month'],
  ['this_quarter', 'This quarter'], ['this_year', 'This year'], ['all', 'All time'], ['custom', 'Custom range'],
];
export const cur = () => R.config.currency;
