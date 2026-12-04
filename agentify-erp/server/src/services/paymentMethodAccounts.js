/**
 * Payment methods (Settings > Payment methods) are what customers see under "How to pay".
 * "Paid from" / "Deposit to" lists on payments, vouchers and payouts are the cash and bank
 * accounts in the books (Chart of accounts). This links the two: a Bank, Wallet or Online
 * payment method gets its own books account, so the account the workspace added shows up
 * wherever money is paid or received.
 */
import { all, get, run, insert } from '../db.js';
import { bad, jparse } from '../util.js';

const KIND_SUBTYPE = { Bank: 'bank', Wallet: 'online', Online: 'online' };
const TREASURY = ['cash', 'bank', 'custody', 'online'];

/** The books subtype a payment method needs, or null when it is not a bank/wallet account (Cash, Cheque, Other). */
export function methodSubtype(meta) { return KIND_SUBTYPE[meta?.kind] || null; }

function treasuryById(id) {
  const a = id ? get('SELECT * FROM accounts WHERE id=?', Number(id)) : null;
  return a && TREASURY.includes(a.subtype) ? a : null;
}

/** A free account code under the Bank group (1200): 1240, 1250 … 1290 first, then any free 12xx. */
function nextBankCode() {
  const used = new Set(all("SELECT code FROM accounts WHERE code LIKE '12%'").map((r) => String(r.code)));
  for (let c = 1240; c <= 1290; c += 10) if (!used.has(String(c))) return String(c);
  for (let c = 1201; c <= 1299; c++) if (!used.has(String(c))) return String(c);
  for (let n = 1; ; n++) if (!used.has(`1200-${n}`)) return `1200-${n}`;
}

/** Find an active cash/bank account with this name, or create one. Returns { account, created }. */
function findOrCreateAccount(name, subtype) {
  const same = get(`SELECT * FROM accounts WHERE lower(trim(name))=lower(trim(?)) AND subtype IN ('cash','bank','custody','online') AND active=1`, name);
  if (same) return { account: same, created: false };
  const parent = get("SELECT id FROM accounts WHERE code='1200' AND type='asset'");
  const id = insert('accounts', { code: nextBankCode(), name: String(name).trim(), type: 'asset', subtype, parent_id: parent?.id || null }, ['code', 'name', 'type', 'subtype', 'parent_id']);
  return { account: get('SELECT * FROM accounts WHERE id=?', id), created: true };
}

/**
 * Apply the books-account choice for one payment method after it is saved.
 * choice: 'new' (create / reuse an account named after the method), an account id (link to it),
 * 'none' (not in the books), or undefined (keep what it had). Earlier links survive edits that
 * resend the details without them.
 */
export function syncMethodAccount(lookupId, choice, previousMeta = {}) {
  const row = get('SELECT * FROM lookups WHERE id=?', lookupId);
  if (!row || row.type !== 'payment_method') return null;
  const meta = jparse(row.meta, {}) || {};
  const prev = previousMeta || {};
  if (meta.account_id === undefined && prev.account_id) { meta.account_id = prev.account_id; if (prev.account_auto) meta.account_auto = 1; }
  const sub = methodSubtype(meta);
  let changed = JSON.stringify(meta) !== row.meta;

  if (choice === 'none') { if (meta.account_id) { delete meta.account_id; delete meta.account_auto; changed = true; } }
  else if (choice !== undefined && choice !== null && choice !== '' && choice !== 'new') {
    const a = treasuryById(choice);
    if (!a) throw bad('Choose a cash or bank account from the books');
    if (Number(meta.account_id) !== a.id) { meta.account_id = a.id; delete meta.account_auto; changed = true; }
  } else if (choice === 'new' && sub && !treasuryById(meta.account_id)) {
    const { account, created } = findOrCreateAccount(row.value, sub);
    meta.account_id = account.id;
    if (created) meta.account_auto = 1; else delete meta.account_auto;
    changed = true;
  }

  // An account this method created follows the method's name.
  const linked = treasuryById(meta.account_id);
  if (linked && meta.account_auto && linked.name !== row.value && String(row.value).trim()) run('UPDATE accounts SET name=? WHERE id=?', String(row.value).trim(), linked.id);
  if (changed) run('UPDATE lookups SET meta=? WHERE id=?', JSON.stringify(meta), row.id);
  return linked || null;
}

/** Active Bank / Wallet / Online methods that have no account in the books yet. */
export function unlinkedMethods() {
  return all("SELECT * FROM lookups WHERE type='payment_method' AND active=1 ORDER BY sort_order, id")
    .map((r) => ({ ...r, meta: jparse(r.meta, {}) || {} }))
    .filter((r) => methodSubtype(r.meta) && !treasuryById(r.meta.account_id));
}

/** Give every unlinked Bank / Wallet / Online method its books account. Returns what was done. */
export function linkAllMethods() {
  const out = [];
  for (const m of unlinkedMethods()) {
    const a = syncMethodAccount(m.id, 'new');
    if (a) out.push({ method: m.value, account_id: a.id, account: a.name });
  }
  return out;
}
