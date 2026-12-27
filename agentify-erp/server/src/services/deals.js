/**
 * Brokerage deals (v1.171): the agency is the middleman between a buyer and a seller, not the owner of the money.
 *
 *  1. Token: a refundable amount taken when a property is reserved. Client money held (2680), never income.
 *  2. Bayana: the deal is confirmed; the token becomes part of the bayana, and any extra bayana is held the same way.
 *  3. Close: a sale is created for the gross payable (property value + buyer's commission + charges). Only the commission
 *     (4700) and charges the agency keeps (4710) are income; the property value less any seller's commission is owed to the
 *     seller (2690); charges paid on to an authority are held (2695). The token and bayana held are applied to the sale.
 *  4. Seller payout: cash goes out to the seller only once the agency's commission and charges are covered ("commission
 *     first"), and never above what the seller is owed. A buyer can also pay the seller directly: no cash moves, it clears
 *     the seller payable against what the buyer owes.
 *  5. Cancel before close: what is held is split into a refund to the buyer, a deduction the agency keeps (4510) and a part
 *     passed to the seller (2690).
 * Every step is a balanced journal; every step can be reversed by a reversal journal, and is written to the audit log.
 */
import { ONLINE_METHODS } from '../../../shared/region/payments.js';
import { get, all, run, tx, nextNo, getSetting } from '../db.js';
import { now, today, bad as badRaw, notFound, forbidden, int, moneyText, jparse } from '../util.js';
import { postJournal, reverseJournal, assertTreasury, assertFunds } from './accounting.js';
import { receivePayment, PAYMENT_METHODS } from './payments.js';
import { createSale, saleSummary } from './sales.js';
import { chargeTax, currentSalesTax, ensureTaxAccount, TAX_ACCOUNT } from './salesTax.js';
import { audit as auditRaw, activity as activityRaw, notify as notifyRaw, notifyPerm as notifyPermRaw } from '../audit.js';
import { currentRegion } from '../regions/runtime.js';

/** This country's words for the token and bayana (Pakistan: unchanged). Outside a workspace the text is returned as is. */
export function dw(text) { try { return currentRegion().dealText(text); } catch { return text; } }
const bad = (m) => badRaw(dw(m));
const audit = (req, action, type, id, detail) => auditRaw(req, dw(action), type, id, dw(detail));
const activity = (cid, user, title, o = {}) => activityRaw(cid, user, dw(title), { ...o, detail: dw(o.detail) });
const notify = (ids, kind, title, body, ...rest) => notifyRaw(ids, kind, dw(title), dw(body), ...rest);
const notifyPerm = (m, a, kind, title, body, ...rest) => notifyPermRaw(m, a, kind, dw(title), dw(body), ...rest);

const DEAL_ACCOUNTS = [
  ['2680', 'Client Deposits (token & bayana)', 'liability', '2000'],
  ['2690', 'Seller Payable (held for sellers)', 'liability', '2000'],
  ['2695', 'Charges Collected for Authorities', 'liability', '2000'],
  ['4700', 'Brokerage Commission Income', 'income', '4000'],
  ['4710', 'Deal Service Charges Income', 'income', '4000'],
  ['4510', 'Cancellation Deduction Income', 'income', '4000'],
];
/** Added to the chart on first use; existing workspaces have never had them. */
export function ensureDealAccounts() {
  for (const [code, name, type, parent] of DEAL_ACCOUNTS) {
    if (get('SELECT id FROM accounts WHERE code=?', code)) continue;
    run('INSERT INTO accounts(code,name,type,subtype,parent_id,is_system,active) VALUES(?,?,?,?,?,1,1)', code, dw(name), type, null, get('SELECT id FROM accounts WHERE code=?', parent)?.id ?? null);
  }
}

/** The charges asked for when a sale closes. `keep` is the usual default: kept by the agency as income, or paid on to an authority. */
const CHARGE_BASE = [
  { key: 'cda', label: 'CDA charges', keep: false },
  { key: 'documentation', label: 'Documentation charges', keep: true },
  { key: 'transfer', label: 'Transfer fee', keep: false },
  { key: 'government', label: 'Government fees', keep: false },
  { key: 'misc', label: 'Miscellaneous charges', keep: true },
  { key: 'other', label: 'Other charges', keep: false },
];
/** The charges for this workspace's country: same keys everywhere, labels from the region pack (Pakistan: CDA ...). */
export function chargeTypes() {
  let reg = null; try { reg = currentRegion(); } catch { /* outside a workspace */ }
  return CHARGE_BASE.map((t) => ({ ...t, label: reg ? reg.dealChargeLabel(t.key, t.label) : t.label }));
}
/** Kept for older callers: the Pakistan list. */
export const CHARGE_TYPES = CHARGE_BASE;
export const DEAL_STATUS = ['token', 'bayana', 'closed', 'cancelled'];
const ENTRY_LABEL_PK = { token: 'Token received', bayana: 'Bayana received', refund: 'Refunded to buyer', kept: 'Deduction kept', to_seller: 'Passed to seller', seller_payout: 'Paid to seller', charge_paid: 'Charge paid on' };
const ENTRY_LABEL = new Proxy(ENTRY_LABEL_PK, { get: (o, k) => (typeof k === 'string' && k in o ? dw(o[k]) : o[k]) });
const ONLINE = ONLINE_METHODS;

function checkMoney(inp, { needAccount = true } = {}) {
  const amount = int(inp.amount);
  if (amount <= 0) throw bad('Amount must be greater than zero');
  const method = inp.method || 'Cash';
  if (!PAYMENT_METHODS.includes(method)) throw bad('Invalid payment method');
  if (ONLINE.includes(method) && !inp.txn_id) throw bad('Transaction ID is required for online payments');
  if (ONLINE.includes(method) && !inp.bank) throw bad('Bank / channel is required for online payments');
  if (method === 'Cheque' && (!inp.cheque_no || !inp.bank)) throw bad('Cheque number and bank are required for cheque payments');
  const acc = needAccount ? assertTreasury(inp.account_id) : null;
  const date = inp.date || today();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw bad('Date must be YYYY-MM-DD');
  return { amount, method, acc, date };
}

function addEntry(d, kind, m, inp, req, journalId, extra = {}) {
  const no = nextNo('DE', 'DE');
  const id = Number(run(`INSERT INTO deal_entries(entry_no,deal_id,kind,date,amount,account_id,method,reference_no,txn_id,bank,cheque_no,charge,notes,journal_id,created_by,created_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, no, d.id, kind, m.date, m.amount, m.acc?.id ?? null, m.method ?? null, inp.reference_no || null, inp.txn_id || null, inp.bank || null,
  inp.cheque_no || null, extra.charge ?? null, inp.notes || null, journalId, req.user.id, now()).lastInsertRowid);
  return { id, no };
}

const loadDeal = (id) => { const d = get('SELECT * FROM deals WHERE id=?', id); if (!d) throw notFound('Deal not found'); return d; };

/** An agent (own scope) only sees deals they are the agent on, or for their own leads. */
export function assertDealAccess(req, d) {
  if (!d) throw notFound('Deal not found');
  if (req.user.own_scope) {
    const c = get('SELECT agent_id FROM contacts WHERE id=?', d.contact_id);
    if (d.agent_id !== req.user.id && c?.agent_id !== req.user.id) throw forbidden('This deal is not yours');
  }
}

/** All the money on a deal, worked out from its entries and the receipts of its sale (nothing is stored twice). */
export function dealFigures(d) {
  const sum = (kind) => get("SELECT COALESCE(SUM(amount),0) n FROM deal_entries WHERE deal_id=? AND kind=? AND status='valid'", d.id, kind).n;
  const token = sum('token'), bayanaExtra = sum('bayana'), refund = sum('refund'), kept = sum('kept'), toSeller = sum('to_seller');
  const payouts = sum('seller_payout'), chargesPaid = sum('charge_paid');
  const sale = d.sale_id ? get('SELECT * FROM sales WHERE id=?', d.sale_id) : null;
  const live = sale && sale.status === 'confirmed';
  const viaAccount = (where) => (live ? get(`SELECT COALESCE(SUM(rs.amount + rs.advance),0) n FROM receipt_sales rs JOIN receipts r ON r.id=rs.receipt_id JOIN accounts a ON a.id=r.account_id
    WHERE rs.sale_id=? AND r.status='valid' AND ${where}`, sale.id).n : 0);
  const applied = viaAccount("a.code='2680'");
  const direct = viaAccount("a.code='2690'");
  const cashFromSale = viaAccount("a.subtype IN ('cash','bank','custody','online')");
  const deposits = token + bayanaExtra;
  const held = deposits - refund - kept - toSeller - applied;
  const charges = jparse(d.charges, []);
  const chargesTotal = charges.reduce((a, c) => a + int(c.amount), 0);
  const passTotal = charges.filter((c) => !c.keep).reduce((a, c) => a + int(c.amount), 0);
  const closed = d.status === 'closed' && live;
  const commission = closed ? d.commission_buyer + d.commission_seller : 0;
  const taxBuyer = closed ? (d.tax_buyer || 0) : 0, taxSeller = closed ? (d.tax_seller || 0) : 0;
  const sellerOwed = (closed ? d.property_value - d.commission_seller - taxSeller : 0) + toSeller;
  const sellerPaid = payouts + direct;
  const cashIn = deposits - refund + cashFromSale;
  const ours = closed ? commission + chargesTotal + taxBuyer + taxSeller : kept; // tax collected is held for the tax authority
  const cashForSeller = Math.max(0, cashIn - ours - payouts);
  const sellerBalance = sellerOwed - sellerPaid;
  return {
    token, bayana_extra: bayanaExtra, bayana: d.confirmed_at ? deposits : 0, deposits, held, refunded: refund, kept, passed_to_seller: toSeller, applied,
    sale_price: closed ? d.property_value : d.agreed_price, gross_payable: closed ? sale.net_price : 0, received: closed ? sale.paid_amount : deposits - refund,
    outstanding: closed ? sale.net_price - sale.paid_amount : 0, commission, commission_buyer: closed ? d.commission_buyer : 0, commission_seller: closed ? d.commission_seller : 0,
    charges_total: closed ? chargesTotal : 0, charges_kept: closed ? chargesTotal - passTotal : 0, charges_to_pay_on: closed ? passTotal : 0, charges_paid_on: chargesPaid,
    charges_left_to_pay: closed ? passTotal - chargesPaid : 0,
    tax_buyer: taxBuyer, tax_seller: taxSeller, tax_total: taxBuyer + taxSeller,
    seller_owed: sellerOwed, paid_to_seller: payouts, paid_direct_to_seller: direct, seller_balance: sellerBalance,
    cash_in: cashIn, payable_to_seller_now: Math.max(0, Math.min(sellerBalance, cashForSeller)),
  };
}

const DEAL_BASE = `SELECT d.*, p.title property_title, p.plot_no, p.block, p.code property_code, p.status property_status, c.full_name customer_name, c.phone customer_phone,
  sc.full_name seller_name, sc.phone seller_phone, u.name agent_name, s.sale_no FROM deals d JOIN properties p ON p.id=d.property_id JOIN contacts c ON c.id=d.contact_id
  LEFT JOIN contacts sc ON sc.id=d.seller_contact_id LEFT JOIN users u ON u.id=d.agent_id LEFT JOIN sales s ON s.id=d.sale_id`;

export function dealSummary(id) {
  const d = get(`${DEAL_BASE} WHERE d.id=?`, id);
  if (!d) return null;
  const entries = all(`SELECT e.*, a.name account_name, u.name created_by_name FROM deal_entries e LEFT JOIN accounts a ON a.id=e.account_id LEFT JOIN users u ON u.id=e.created_by
    WHERE e.deal_id=? ORDER BY e.date, e.id`, id).map((e) => ({ ...e, label: ENTRY_LABEL[e.kind] || e.kind }));
  const receipts = d.sale_id ? all(`SELECT r.id, r.receipt_no, r.date, r.payment_type, r.method, r.status, rs.amount + rs.advance amount, a.code account_code, a.name account_name
    FROM receipt_sales rs JOIN receipts r ON r.id=rs.receipt_id JOIN accounts a ON a.id=r.account_id WHERE rs.sale_id=? ORDER BY r.date, r.id`, d.sale_id) : [];
  const figures = dealFigures(d);
  return { ...d, charges: jparse(d.charges, []), figures, entries, receipts, sale: d.sale_id ? saleSummary(d.sale_id, false) : null,
    assurances: jparse(d.assurances, null), tax_lines: jparse(d.tax_lines, []), deadline: dealDeadline(d, figures) };
}

export function listDeals(q, user) {
  const where = ['1=1'], params = [];
  if (user.own_scope) { where.push('(d.agent_id=? OR c.agent_id=?)'); params.push(user.id, user.id); }
  if (q.status && DEAL_STATUS.includes(q.status)) { where.push('d.status=?'); params.push(q.status); }
  else if (q.status !== 'all') where.push("d.status IN ('token','bayana','closed')");
  if (q.q) { where.push('(d.deal_no LIKE ? OR c.full_name LIKE ? OR sc.full_name LIKE ? OR p.title LIKE ? OR p.plot_no LIKE ? OR c.phone LIKE ?)'); params.push(...Array(6).fill(`%${q.q}%`)); }
  if (q.property_id) { where.push('d.property_id=?'); params.push(Number(q.property_id)); }
  if (q.contact_id) { where.push('(d.contact_id=? OR d.seller_contact_id=?)'); params.push(Number(q.contact_id), Number(q.contact_id)); }
  return all(`${DEAL_BASE} WHERE ${where.join(' AND ')} ORDER BY d.id DESC LIMIT 500`, ...params).map((d) => {
    const f = dealFigures(d);
    return { ...d, charges: undefined, token: f.token, bayana: f.bayana, held: f.held, sale_price: f.sale_price, gross_payable: f.gross_payable, received: f.received, seller_balance: f.seller_balance, commission: f.commission };
  });
}

function checkSeller(sellerId, buyerId) {
  if (!sellerId) return null;
  const s = get('SELECT id, full_name FROM contacts WHERE id=?', Number(sellerId));
  if (!s) throw bad('Seller not found');
  if (s.id === buyerId) throw bad('The seller and the buyer cannot be the same person');
  return s;
}

function moneyIn(d, kind, inp, req) {
  const m = checkMoney(inp);
  if (inp.txn_id && (get("SELECT id FROM receipts WHERE txn_id=? AND status='valid'", inp.txn_id) || get("SELECT id FROM deal_entries WHERE txn_id=? AND status='valid'", inp.txn_id))) throw bad('This transaction ID has already been recorded');
  const p = get('SELECT title, project_id FROM properties WHERE id=?', d.property_id);
  const jid = postJournal({
    date: m.date, memo: `${ENTRY_LABEL[kind]} (refundable, held for the client) ${d.deal_no} — ${p.title}`, refType: 'deal', refId: d.id, projectId: p.project_id, userId: req.user.id,
    lines: [{ account: m.acc.id, debit: m.amount }, { account: '2680', credit: m.amount, contactId: d.contact_id }],
  });
  const e = addEntry(d, kind, m, inp, req, jid);
  activity(d.contact_id, req.user, ENTRY_LABEL[kind], { detail: `${d.deal_no} — ${moneyText(m.amount)} (${m.method}) for ${p.title}`, entityType: 'deal', entityId: d.id });
  audit(req, ENTRY_LABEL[kind], 'deal', d.id, `${d.deal_no} ${e.no} ${moneyText(m.amount)} into ${m.acc.name}`);
  return e;
}

/** Start a deal: the property is reserved for the buyer and the token (or straight away the bayana) is received and held. */
export function createDeal(inp, req) {
  ensureDealAccounts();
  return tx(() => {
    const user = req.user;
    const contact = get('SELECT * FROM contacts WHERE id=?', Number(inp.contact_id));
    if (!contact) throw bad('Choose the buyer');
    if (user.own_scope && contact.agent_id && contact.agent_id !== user.id) throw forbidden('This lead is not yours');
    const p = get('SELECT * FROM properties WHERE id=?', Number(inp.property_id));
    if (!p) throw bad('Choose the property');
    const reservedForBuyer = p.status === 'reserved' && (!p.reserved_contact_id || p.reserved_contact_id === contact.id);
    if (!['available', 'featured'].includes(p.status) && !reservedForBuyer) throw bad(`${p.title} is ${p.status.replace('_', ' ')} and cannot take a token${p.status === 'reserved' ? ' (it is reserved for another client)' : ''}`);
    const open = get("SELECT deal_no FROM deals WHERE property_id=? AND status IN ('token','bayana')", p.id);
    if (open) throw bad(`A token is already held on this property (${open.deal_no})`);
    const seller = checkSeller(inp.seller_contact_id, contact.id);
    const stage = inp.stage === 'bayana' ? 'bayana' : 'token';
    const agentId = Number(inp.agent_id) || contact.agent_id || (user.own_scope ? user.id : null);
    if (user.own_scope && agentId !== user.id) throw bad('Agents can only record tokens under their own name');
    if (inp.token_until && !/^\d{4}-\d{2}-\d{2}$/.test(inp.token_until)) throw bad('Valid until must be a date');
    const no = nextNo('DL', 'DL');
    const id = Number(run(`INSERT INTO deals(deal_no,property_id,contact_id,seller_contact_id,agent_id,status,agreed_price,token_until,notes,confirmed_at,created_by,created_at,updated_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`, no, p.id, contact.id, seller?.id ?? null, agentId, stage, int(inp.agreed_price, p.net_price || p.total_price || 0), inp.token_until || null,
    inp.deal_notes || null, stage === 'bayana' ? now() : null, user.id, now(), now()).lastInsertRowid);
    run("UPDATE properties SET status='reserved', reserved_contact_id=?, updated_at=? WHERE id=?", contact.id, now(), p.id);
    if (!reservedForBuyer) activity(contact.id, user, 'Property reserved', { detail: p.title, entityType: 'property', entityId: p.id });
    const d = loadDeal(id);
    moneyIn(d, stage, inp, req);
    audit(req, stage === 'token' ? 'Created deal with token' : 'Created deal with bayana', 'deal', id, `${no}: ${p.title} for ${contact.full_name}${seller ? `, seller ${seller.full_name}` : ''}`);
    notify([agentId, contact.manager_id], 'sale', stage === 'token' ? 'Token received' : 'Bayana received', `${p.title} — ${contact.full_name}`, `/sales/deals/${id}`);
    notifyPerm('payments', 'view', 'sale', stage === 'token' ? 'Token received' : 'Bayana received', `${no}: ${p.title}, ${moneyText(int(inp.amount))}`, `/sales/deals/${id}`);
    return id;
  });
}

/** More money before close: more token while the deal is at token stage, bayana once confirmed. */
export function addDealMoney(id, inp, req) {
  ensureDealAccounts();
  return tx(() => {
    const d = loadDeal(id);
    if (!['token', 'bayana'].includes(d.status)) throw bad(`This deal is ${d.status}; money is recorded on its sale now`);
    return moneyIn(d, d.status, inp, req);
  });
}

/** The client confirms: the token becomes part of the bayana. Extra bayana money can be recorded at the same time. */
export function confirmBayana(id, inp, req) {
  ensureDealAccounts();
  return tx(() => {
    const d = loadDeal(id);
    if (d.status !== 'token') throw bad(d.status === 'bayana' ? 'Bayana is already confirmed' : `This deal is ${d.status}`);
    const seller = checkSeller(inp.seller_contact_id || d.seller_contact_id, d.contact_id);
    run("UPDATE deals SET status='bayana', confirmed_at=?, seller_contact_id=?, agreed_price=?, updated_at=? WHERE id=?", now(), seller?.id ?? null, int(inp.agreed_price, d.agreed_price), now(), d.id);
    const fresh = loadDeal(d.id);
    if (int(inp.amount) > 0) moneyIn(fresh, 'bayana', inp, req);
    const f = dealFigures(fresh);
    activity(d.contact_id, req.user, 'Bayana confirmed', { detail: `${d.deal_no}: bayana ${moneyText(f.deposits)} (token ${moneyText(f.token)} included)`, entityType: 'deal', entityId: d.id });
    audit(req, 'Confirmed bayana', 'deal', d.id, `${d.deal_no}: bayana ${moneyText(f.deposits)}, token ${moneyText(f.token)} included`);
    return fresh.id;
  });
}

export function setDealSeller(id, sellerId, req) {
  const d = loadDeal(id);
  if (['closed', 'cancelled'].includes(d.status) && dealFigures(d).seller_owed > 0) throw bad('The seller cannot be changed once money is owed to them');
  const s = checkSeller(sellerId, d.contact_id);
  run('UPDATE deals SET seller_contact_id=?, updated_at=? WHERE id=?', s?.id ?? null, now(), d.id);
  audit(req, 'Changed deal seller', 'deal', d.id, `${d.deal_no}: ${s?.full_name || 'none'}`);
}

/**
 * The client backs off (or the deal falls through) before closing. What is held is split three ways and must add up:
 * refund to the buyer (out of a cash/bank account), deduction the agency keeps (income), and a part passed to the seller (owed to them).
 */
export function cancelDeal(id, inp, req) {
  ensureDealAccounts();
  return tx(() => {
    const d = loadDeal(id);
    if (!['token', 'bayana'].includes(d.status)) throw bad(d.status === 'closed' ? 'This deal is closed. Cancel its sale first.' : 'This deal is already cancelled');
    const reason = String(inp.reason || '').trim();
    if (!reason) throw bad('Give a reason');
    const f = dealFigures(d);
    const refund = int(inp.refund), kept = int(inp.kept), toSeller = int(inp.to_seller);
    if (refund < 0 || kept < 0 || toSeller < 0) throw bad('Amounts cannot be negative');
    if (refund + kept + toSeller !== f.held) throw bad(`Refund + deduction + passed to seller must add up to the ${moneyText(f.held)} held`);
    if (toSeller > 0 && !d.seller_contact_id) throw bad('Choose the seller first to pass part of the money to them');
    const date = inp.date || today();
    let jid = null, acc = null;
    if (refund > 0) {
      const m = checkMoney({ ...inp, amount: refund, date });
      acc = m.acc;
      assertFunds(acc.id, refund);
    }
    if (f.held > 0) {
      const p = get('SELECT title, project_id FROM properties WHERE id=?', d.property_id);
      jid = postJournal({
        date, memo: `Deal ${d.deal_no} cancelled — ${p.title}: ${reason}`, refType: 'deal', refId: d.id, projectId: p.project_id, userId: req.user.id,
        lines: [{ account: '2680', debit: f.held, contactId: d.contact_id }, acc ? { account: acc.id, credit: refund } : null, { account: '4510', credit: kept, contactId: d.contact_id },
          { account: '2690', credit: toSeller, contactId: d.seller_contact_id }].filter(Boolean),
      });
    }
    const base = { date, method: inp.method || null };
    if (refund > 0) addEntry(d, 'refund', { ...base, amount: refund, acc }, inp, req, jid);
    if (kept > 0) addEntry(d, 'kept', { ...base, amount: kept, method: null }, { notes: reason }, req, jid);
    if (toSeller > 0) addEntry(d, 'to_seller', { ...base, amount: toSeller, method: null }, { notes: reason }, req, jid);
    const defaultBy = ['buyer', 'seller', 'mutual'].includes(inp.default_by) ? inp.default_by : null;
    run("UPDATE deals SET status='cancelled', cancelled_at=?, cancel_reason=?, default_by=?, updated_at=? WHERE id=?", now(), reason, defaultBy, now(), d.id);
    const p = get('SELECT * FROM properties WHERE id=?', d.property_id);
    if (p.status === 'reserved' && (!p.reserved_contact_id || p.reserved_contact_id === d.contact_id)) {
      run('UPDATE properties SET status=?, reserved_contact_id=NULL, updated_at=? WHERE id=?', p.published ? 'available' : 'draft', now(), p.id);
      activity(d.contact_id, req.user, 'Property reservation released', { detail: p.title });
    }
    const split = [refund && `refund ${moneyText(refund)}`, kept && `deduction ${moneyText(kept)}`, toSeller && `to seller ${moneyText(toSeller)}`].filter(Boolean).join(', ') || 'nothing held';
    activity(d.contact_id, req.user, 'Deal cancelled', { detail: `${d.deal_no}: ${split}. ${reason}`, entityType: 'deal', entityId: d.id });
    audit(req, 'Cancelled deal', 'deal', d.id, `${d.deal_no}: ${split}. ${reason}`);
    return d.id;
  });
}

/** Undo a cancellation made by mistake: its journal is reversed and the property is reserved for the buyer again. */
export function reopenDeal(id, reason, req) {
  return tx(() => {
    const d = loadDeal(id);
    if (d.status !== 'cancelled') throw bad('Only a cancelled deal can be reopened');
    if (!String(reason || '').trim()) throw bad('Give a reason');
    if (get("SELECT 1 FROM deal_entries WHERE deal_id=? AND kind='seller_payout' AND status='valid'", d.id)) throw bad('The seller was already paid from this deal. Reverse that payment first.');
    const p = get('SELECT * FROM properties WHERE id=?', d.property_id);
    if (!['available', 'featured', 'draft'].includes(p.status) && !(p.status === 'reserved' && p.reserved_contact_id === d.contact_id)) throw bad(`${p.title} is now ${p.status} and cannot be reserved again`);
    if (get("SELECT deal_no FROM deals WHERE property_id=? AND status IN ('token','bayana') AND id<>?", p.id, d.id)) throw bad('Another deal is already open on this property');
    const rows = all("SELECT * FROM deal_entries WHERE deal_id=? AND kind IN ('refund','kept','to_seller') AND status='valid'", d.id);
    for (const jid of new Set(rows.map((e) => e.journal_id).filter(Boolean))) reverseJournal(jid, `Deal ${d.deal_no} reopened: ${reason}`, req.user.id);
    run("UPDATE deal_entries SET status='reversed', reverse_reason=?, reversed_by=?, reversed_at=? WHERE deal_id=? AND kind IN ('refund','kept','to_seller') AND status='valid'", reason, req.user.id, now(), d.id);
    run('UPDATE deals SET status=?, cancelled_at=NULL, cancel_reason=NULL, default_by=NULL, updated_at=? WHERE id=?', d.confirmed_at ? 'bayana' : 'token', now(), d.id);
    run("UPDATE properties SET status='reserved', reserved_contact_id=?, updated_at=? WHERE id=?", d.contact_id, now(), p.id);
    audit(req, 'Reopened deal', 'deal', d.id, `${d.deal_no}: ${reason}`);
    return d.id;
  });
}

/** Clean the charges list from the close form. */
function cleanCharges(list) {
  if (!Array.isArray(list)) return [];
  const types = chargeTypes();
  return list.map((c) => {
    const t = types.find((x) => x.key === c.type) || types.find((x) => x.key === 'other');
    const amount = int(c.amount);
    if (amount < 0) throw bad('Charges cannot be negative');
    return { type: t.key, label: String(c.label || t.label).trim().slice(0, 80) || t.label, amount, keep: c.keep === undefined ? t.keep : !!c.keep };
  }).filter((c) => c.amount > 0);
}

/** Work out the close figures (also used for the live preview on the form). */
export function closeFigures(inp) {
  const value = int(inp.property_value), cb = int(inp.commission_buyer), cs = int(inp.commission_seller);
  if (value <= 0) throw bad('Enter the total value of the property');
  if (cb < 0 || cs < 0) throw bad('Commission cannot be negative');
  if (cs > value) throw bad('The seller’s commission cannot be more than the property value');
  const charges = cleanCharges(inp.charges);
  const chargesTotal = charges.reduce((a, c) => a + c.amount, 0);
  const pass = charges.filter((c) => !c.keep).reduce((a, c) => a + c.amount, 0);
  // sales tax (Canada: GST/HST) on the agency's own services: the buyer pays it on the buyer's commission and the charges
  // the agency keeps; the seller's share is taken out of what the seller is owed. Zero where the workspace has it off.
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(inp.sale_date || '')) ? inp.sale_date : today();
  const tax = currentSalesTax(date);
  const taxB = chargeTax(cb + chargesTotal - pass, date), taxS = chargeTax(cs, date);
  if (cs + taxS.total > value) throw bad('The seller’s commission and its tax cannot be more than the property value');
  const byName = new Map();
  for (const l of [...taxB.lines, ...taxS.lines]) byName.set(l.name, { name: l.name, rate_bp: l.rate_bp, tax: (byName.get(l.name)?.tax || 0) + l.tax });
  return { property_value: value, commission_buyer: cb, commission_seller: cs, commission: cb + cs, charges, charges_total: chargesTotal, charges_kept: chargesTotal - pass, charges_to_pay_on: pass,
    tax_buyer: taxB.total, tax_seller: taxS.total, tax_total: taxB.total + taxS.total, tax_lines: [...byName.values()], tax_label: tax.enabled ? tax.label : null,
    gross_payable: value + cb + chargesTotal + taxB.total, seller_gets: value - cs - taxS.total };
}

/**
 * Close the sale. The commission is recognised now. A sale is created for the gross payable with the token and bayana
 * held already applied to it; the rest is the buyer's balance, due on `balance_due` (or in `num_installments` monthly parts).
 */
export function closeDeal(id, inp, req) {
  ensureDealAccounts();
  return tx(() => {
    const d = loadDeal(id);
    if (!['token', 'bayana'].includes(d.status)) throw bad(d.status === 'closed' ? 'This deal is already closed' : 'This deal is cancelled. Reopen it first.');
    const seller = checkSeller(inp.seller_contact_id || d.seller_contact_id, d.contact_id);
    if (!seller) throw bad('Choose the seller (the owner who will be paid)');
    const c = closeFigures(inp);
    const f = dealFigures(d);
    if (f.held > c.gross_payable) throw bad(`The ${moneyText(f.held)} already held is more than the gross payable of ${moneyText(c.gross_payable)}`);
    const saleDate = inp.sale_date || today();
    const remaining = c.gross_payable - f.held;
    const n = remaining > 0 ? Math.max(1, int(inp.num_installments, 1)) : 0;
    if (remaining > 0 && !inp.balance_due) throw bad('Enter the date the balance is due');
    run('UPDATE deals SET seller_contact_id=?, confirmed_at=COALESCE(confirmed_at,?), updated_at=? WHERE id=?', seller.id, now(), now(), d.id);
    const lines = [
      { account: '2690', credit: c.seller_gets, contactId: seller.id, memo: 'Owed to the seller' },
      { account: '4700', credit: c.commission, contactId: d.contact_id, memo: 'Agency commission' },
      { account: '2695', credit: c.charges_to_pay_on, contactId: d.contact_id, memo: 'Charges to pay on' },
      { account: '4710', credit: c.charges_kept, contactId: d.contact_id, memo: 'Charges kept' },
    ];
    if (c.tax_total > 0) { ensureTaxAccount(); lines.push({ account: TAX_ACCOUNT, credit: c.tax_total, contactId: d.contact_id, memo: `${c.tax_label || 'Sales tax'} on commission and charges` }); }
    const out = createSale({
      kind: 'property', contact_id: d.contact_id, property_id: d.property_id, agent_id: d.agent_id || undefined, sale_date: saleDate,
      sale_price: c.gross_payable, discount: 0, booking_amount: f.held, num_installments: n, first_due: remaining > 0 ? inp.balance_due : undefined,
      notes: [`Brokerage deal ${d.deal_no}. Property value ${moneyText(c.property_value)}, commission ${moneyText(c.commission)}, charges ${moneyText(c.charges_total)}${c.tax_total ? `, ${c.tax_label} ${moneyText(c.tax_total)}` : ''}.`, inp.notes].filter(Boolean).join(' '),
      brokerage: { deal_id: d.id, property_value: c.property_value, commission_buyer: c.commission_buyer, commission_seller: c.commission_seller, charges_total: c.charges_total, lines },
    }, req);
    const saleId = out.id;
    if (f.held > 0) {
      receivePayment({ contact_id: d.contact_id, sale_id: saleId, amount: f.held, payment_type: 'Booking Payment', method: 'Other', date: saleDate,
        notes: dw(`Token and bayana held on ${d.deal_no} applied to the sale`) }, req, { clearing: '2680', clearingContactId: d.contact_id });
    }
    run("UPDATE deals SET status='closed', sale_id=?, property_value=?, commission_buyer=?, commission_seller=?, charges=?, gross_payable=?, tax_buyer=?, tax_seller=?, tax_lines=?, closed_at=?, updated_at=? WHERE id=?",
      saleId, c.property_value, c.commission_buyer, c.commission_seller, JSON.stringify(c.charges), c.gross_payable, c.tax_buyer, c.tax_seller, JSON.stringify(c.tax_lines), now(), now(), d.id);
    audit(req, 'Closed deal', 'deal', d.id, `${d.deal_no}: value ${moneyText(c.property_value)}, commission ${moneyText(c.commission)}, charges ${moneyText(c.charges_total)}, gross payable ${moneyText(c.gross_payable)}`);
    return { id: d.id, sale_id: saleId, portal: out.portal };
  });
}

/** Pay the seller from the agency's cash or bank. Commission and charges are covered first; never more than the seller is owed. */
export function paySeller(id, inp, req) {
  ensureDealAccounts();
  return tx(() => {
    const d = loadDeal(id);
    if (!d.seller_contact_id) throw bad('This deal has no seller');
    const m = checkMoney(inp);
    const f = dealFigures(d);
    if (f.seller_balance <= 0) throw bad('Nothing is owed to the seller on this deal');
    if (m.amount > f.payable_to_seller_now) {
      throw bad(f.payable_to_seller_now <= 0 ? 'Not enough has been received yet: the agency’s commission and charges are covered first, then the seller is paid'
        : `At most ${moneyText(f.payable_to_seller_now)} can be paid to the seller now (seller balance ${moneyText(f.seller_balance)}; the agency’s commission and charges are kept back first)`);
    }
    assertFunds(m.acc.id, m.amount);
    const p = get('SELECT title, project_id FROM properties WHERE id=?', d.property_id);
    const jid = postJournal({
      date: m.date, memo: `Paid to seller — ${d.deal_no} ${p.title}`, refType: 'deal', refId: d.id, projectId: p.project_id, userId: req.user.id,
      lines: [{ account: '2690', debit: m.amount, contactId: d.seller_contact_id, saleId: d.sale_id }, { account: m.acc.id, credit: m.amount }],
    });
    const e = addEntry(d, 'seller_payout', m, inp, req, jid);
    activity(d.seller_contact_id, req.user, 'Paid to seller', { detail: `${d.deal_no} ${e.no} — ${moneyText(m.amount)} (${m.method})`, entityType: 'deal', entityId: d.id });
    audit(req, 'Paid seller', 'deal', d.id, `${d.deal_no} ${e.no} ${moneyText(m.amount)} from ${m.acc.name}`);
    return e;
  });
}

/** The buyer paid the seller directly: nothing passes through the agency's accounts; it clears what the buyer owes and what the seller is owed. */
export function directToSeller(id, inp, req) {
  ensureDealAccounts();
  return tx(() => {
    const d = loadDeal(id);
    if (d.status !== 'closed' || !d.sale_id) throw bad('Close the sale first');
    const f = dealFigures(d);
    const amount = int(inp.amount);
    if (amount <= 0) throw bad('Amount must be greater than zero');
    if (amount > f.outstanding) throw bad(`The buyer only owes ${moneyText(f.outstanding)}`);
    if (amount > f.seller_balance) throw bad(`Only ${moneyText(f.seller_balance)} is owed to the seller. The agency's commission and charges must be paid to the agency.`);
    const rid = receivePayment({ ...inp, contact_id: d.contact_id, sale_id: d.sale_id, amount, payment_type: inp.payment_type || 'Partial Payment',
      notes: ['Paid by the buyer directly to the seller', inp.notes].filter(Boolean).join('. ') }, req, { clearing: '2690', clearingContactId: d.seller_contact_id });
    audit(req, 'Recorded payment made direct to seller', 'deal', d.id, `${d.deal_no} ${moneyText(amount)}`);
    return rid;
  });
}

/** Pay a charge collected for an authority (CDA, transfer, government fee) on to it. */
export function payCharge(id, inp, req) {
  ensureDealAccounts();
  return tx(() => {
    const d = loadDeal(id);
    if (d.status !== 'closed') throw bad('Close the sale first');
    const m = checkMoney(inp);
    const f = dealFigures(d);
    if (m.amount > f.charges_left_to_pay) throw bad(`Only ${moneyText(f.charges_left_to_pay)} of charges is left to pay on`);
    assertFunds(m.acc.id, m.amount);
    const charge = String(inp.charge || 'Charges').slice(0, 80);
    const p = get('SELECT title, project_id FROM properties WHERE id=?', d.property_id);
    const jid = postJournal({
      date: m.date, memo: `${charge} paid on — ${d.deal_no} ${p.title}`, refType: 'deal', refId: d.id, projectId: p.project_id, userId: req.user.id,
      lines: [{ account: '2695', debit: m.amount, contactId: d.contact_id, saleId: d.sale_id }, { account: m.acc.id, credit: m.amount }],
    });
    const e = addEntry(d, 'charge_paid', m, inp, req, jid, { charge });
    audit(req, 'Paid deal charge', 'deal', d.id, `${d.deal_no} ${e.no} ${charge} ${moneyText(m.amount)}`);
    return e;
  });
}

/** Reverse one entry made by mistake (a token or bayana receipt before close, a seller payout, a charge paid on). */
export function reverseDealEntry(entryId, reason, req) {
  return tx(() => {
    const e = get('SELECT * FROM deal_entries WHERE id=?', entryId);
    if (!e) throw notFound('Entry not found');
    if (e.status !== 'valid') throw bad('Already reversed');
    if (!String(reason || '').trim()) throw bad('Give a reason');
    const d = loadDeal(e.deal_id);
    if (['refund', 'kept', 'to_seller'].includes(e.kind)) throw bad('This is part of the cancellation. Reopen the deal to undo it.');
    if (['token', 'bayana'].includes(e.kind)) {
      if (!['token', 'bayana'].includes(d.status)) throw bad(d.status === 'closed' ? 'The token and bayana were applied to the sale. Void that receipt on the sale first.' : 'Reopen the deal first');
      if (dealFigures(d).held < e.amount) throw bad('Not enough is held on this deal to reverse this amount');
    }
    if (e.kind === 'seller_payout' || e.kind === 'charge_paid') {
      if (!get('SELECT 1 FROM deals WHERE id=?', d.id)) throw bad('Deal not found');
    }
    if (e.journal_id) reverseJournal(e.journal_id, `Reversal of ${e.entry_no} (${ENTRY_LABEL[e.kind]}): ${reason}`, req.user.id);
    run("UPDATE deal_entries SET status='reversed', reverse_reason=?, reversed_by=?, reversed_at=? WHERE id=?", reason, req.user.id, now(), e.id);
    // a deal confirmed with bayana but whose token is now reversed keeps its stage; staff can cancel it if nothing is left
    audit(req, 'Reversed deal entry', 'deal', d.id, `${d.deal_no} ${e.entry_no} ${ENTRY_LABEL[e.kind]} ${moneyText(e.amount)}: ${reason}`);
    return e.id;
  });
}

export const dealSettings = () => ({ commission_base: getSetting('brokerage_commission_base', 'commission') === 'price' ? 'price' : 'commission' });

// ---------------------------------------------------------------- agreement terms (v1.178)
/** The seller's assurances in a Pakistani agreement to sell (a–j). Staff tick each one once they have checked it. */
export const SELLER_ASSURANCES = [
  { key: 'dues_paid', en: 'The seller has paid all dues, rents, taxes and assessments on the property up to the date of the agreement; any unpaid amount is the seller\'s alone.', ur: 'فریق اول نے جائیداد کے تمام واجبات، کرایہ، ٹیکس اور تشخیصات معاہدہ کی تاریخ تک ادا کر دیے ہیں، بصورت دیگر ان کی ادائیگی کا ذمہ دار صرف فریق اول ہوگا۔' },
  { key: 'no_loan', en: 'The seller has taken no loan against the property from any person, bank or co-operative society, and no liability exists against it.', ur: 'فریق اول نے اس جائیداد پر کسی شخص، بینک یا کوآپریٹو سوسائٹی سے کوئی قرض نہیں لیا اور نہ ہی اس پر کوئی واجب الادا ذمہ داری ہے۔' },
  { key: 'no_surety', en: 'The seller has not stood surety or guarantor for any person or organisation, for any bail or loan, against the property.', ur: 'فریق اول نے اس جائیداد کے عوض کسی شخص یا ادارے کی ضمانت یا قرض کی گارنٹی نہیں دی۔' },
  { key: 'not_sold', en: 'The property has not been sold or mortgaged to anyone before.', ur: 'یہ جائیداد اس سے پہلے کسی کو فروخت یا رہن نہیں کی گئی۔' },
  { key: 'no_other_deal', en: 'The seller has made no other deal, open or hidden, with any person or party for the property.', ur: 'فریق اول نے اس جائیداد کے بارے میں کسی اور شخص یا فریق سے ظاہری یا پوشیدہ کوئی سودا نہیں کیا۔' },
  { key: 'no_default', en: 'The seller is not a bank loan defaulter, is not involved in any financial irregularity, and no disciplinary action is pending against them.', ur: 'فریق اول کسی بینک کا نادہندہ نہیں، کسی مالی بے ضابطگی میں ملوث نہیں اور اس کے خلاف کوئی تادیبی کارروائی زیر التوا نہیں۔' },
  { key: 'no_attorney', en: 'The seller has not appointed any general or special attorney for the property.', ur: 'فریق اول نے اس جائیداد کے لیے کوئی جنرل یا اسپیشل اٹارنی مقرر نہیں کیا۔' },
  { key: 'no_litigation', en: 'No suit is pending in any court and no stay order exists against the property, and there is no dispute between the seller and any other person, party or department.', ur: 'اس جائیداد کے خلاف کسی عدالت میں کوئی مقدمہ زیر سماعت نہیں، نہ کوئی حکم امتناعی ہے اور نہ فریق اول کا کسی شخص، فریق یا محکمے سے کوئی تنازعہ ہے۔' },
  { key: 'resale_ok', en: 'The buyer may sell the property to anyone else in the open market and the seller will have no objection.', ur: 'فریق دوم یہ جائیداد کھلی مارکیٹ میں کسی کو بھی فروخت کرنے کا حق رکھتا ہے اور فریق اول کو کوئی اعتراض نہیں ہوگا۔' },
  { key: 'documents_genuine', en: 'All documents of the property shown, including the seller\'s national identity card, are genuine; if any is found incorrect or bogus, or any assurance above is untrue, the seller alone is responsible for the consequences.', ur: 'جائیداد کے تمام پیش کردہ کاغذات بشمول فریق اول کا شناختی کارڈ اصل ہیں؛ کوئی کاغذ غلط یا جعلی ثابت ہونے یا مندرجہ بالا یقین دہانی غلط ہونے کی صورت میں تمام نتائج کا ذمہ دار صرف فریق اول ہوگا۔' },
];
const ASSURANCE_KEYS = SELLER_ASSURANCES.map((a) => a.key);
const isDay = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
export const daysUntil = (date, from = today()) => Math.round((Date.parse(date) - Date.parse(from)) / 864e5);

/** Where the deal stands against its balance / transfer deadline. */
export function dealDeadline(d, f = null) {
  if (!d.balance_due_date) return null;
  const days = daysUntil(d.balance_due_date);
  const open = ['token', 'bayana'].includes(d.status);
  const fig = f || dealFigures(d);
  const owing = d.status === 'closed' && fig.outstanding > 0;
  const state = !open && !owing ? 'done' : days < 0 ? 'overdue' : days <= 7 ? 'soon' : 'upcoming';
  const earnest = fig.bayana || fig.deposits || 0;
  const multiple = Number(d.seller_default_multiple) || 2;
  const penalty = Math.round(earnest * multiple);
  return { date: d.balance_due_date, days, state, earnest, buyer_default: d.buyer_default || 'forfeit', seller_default_multiple: multiple, seller_penalty: penalty,
    seller_penalty_left: d.default_by === 'seller' ? Math.max(0, penalty - fig.refunded) : 0, default_by: d.default_by || null };
}

/** Deadline, penalties, who pays transfer costs, the seller's title reference and the assurances checked. */
export function saveDealTerms(id, b, req) {
  const d = loadDeal(id);
  if (d.status === 'cancelled') throw bad('This deal is cancelled');
  const due = b.balance_due_date === undefined ? d.balance_due_date : (b.balance_due_date || null);
  if (due && !isDay(due)) throw bad('The balance due date is not a valid date');
  const mult = b.seller_default_multiple === undefined ? d.seller_default_multiple : Number(b.seller_default_multiple);
  if (!(mult >= 1 && mult <= 5)) throw bad('The seller penalty must be between 1x and 5x the earnest money');
  const buyerDefault = b.buyer_default === undefined ? d.buyer_default : b.buyer_default;
  if (!['forfeit', 'refund'].includes(buyerDefault)) throw bad('Choose what happens if the buyer backs out');
  const costsBy = b.costs_by === undefined ? d.costs_by : b.costs_by;
  if (!['buyer', 'seller', 'shared'].includes(costsBy)) throw bad('Choose who pays the transfer fee and taxes');
  const title = b.title_reference === undefined ? d.title_reference : String(b.title_reference || '').trim().slice(0, 300) || null;
  let ass = d.assurances;
  if (b.assurances !== undefined) {
    if (!Array.isArray(b.assurances)) throw bad('Assurances must be a list');
    const keys = [...new Set(b.assurances.filter((k) => ASSURANCE_KEYS.includes(k)))];
    ass = JSON.stringify({ checked: keys, by: req.user.id, by_name: req.user.name || null, at: now() });
  }
  run('UPDATE deals SET balance_due_date=?, seller_default_multiple=?, buyer_default=?, costs_by=?, title_reference=?, assurances=?, updated_at=? WHERE id=?',
    due, mult, buyerDefault, costsBy, title, ass, now(), d.id);
  const changes = [due !== d.balance_due_date && `balance due ${due || 'none'}`, b.assurances !== undefined && `assurances ${jparse(ass, {}).checked?.length || 0}/${ASSURANCE_KEYS.length} checked`].filter(Boolean).join(', ');
  audit(req, 'Updated deal terms', 'deal', d.id, `${d.deal_no}${changes ? `: ${changes}` : ''}`);
  return d.id;
}

/**
 * Deadline reminders (each workspace, every 30 minutes; each alert once thanks to the dedupe key): the agent and staff who
 * see payments hear 7, 3 and 1 days before the balance / transfer deadline and on the day, then 1, 3, 7, 14 and 30 days
 * after it while the deal is still open or the buyer still owes.
 */
export function runDealDeadlineTick() {
  if (!get("SELECT 1 FROM sqlite_master WHERE type='table' AND name='deals'")) return { alerts: 0 };
  let alerts = 0;
  for (const d of all(`SELECT d.*, p.title property_title, c.full_name customer_name FROM deals d JOIN properties p ON p.id=d.property_id JOIN contacts c ON c.id=d.contact_id
    WHERE d.balance_due_date IS NOT NULL AND d.status IN ('token','bayana','closed')`)) {
    const dl = dealDeadline(d);
    if (!dl || dl.state === 'done') continue;
    const days = dl.days;
    if (![7, 3, 1, 0, -1, -3, -7, -14, -30].includes(days)) continue;
    const what = d.status === 'closed' ? 'Balance payment' : 'Balance and transfer';
    const title = days > 0 ? `${what} due in ${days} day${days === 1 ? '' : 's'}` : days === 0 ? `${what} due today` : `${what} overdue by ${-days} day${days === -1 ? '' : 's'}`;
    const body = `${d.deal_no}: ${d.customer_name}, ${d.property_title}, deadline ${d.balance_due_date}.${days < 0 && d.status !== 'closed'
      ? ` If the buyer backed out the earnest money is ${d.buyer_default === 'refund' ? 'refunded' : 'forfeited'}; if the seller refused, they pay ${dl.seller_default_multiple}x (${moneyText(dl.seller_penalty)}).` : ''}`;
    const dedupe = `deal-deadline-${d.id}-${d.balance_due_date}-${days}`;
    if (d.agent_id) notify([d.agent_id], days < 0 ? 'overdue' : 'installment', title, body, `/sales/deals/${d.id}`, { dedupe: `${dedupe}-agent` });
    notifyPerm('payments', 'view', days < 0 ? 'overdue' : 'installment', title, body, `/sales/deals/${d.id}`, { dedupe });
    alerts++;
  }
  return { alerts };
}

/**
 * Commission invoice for one side of a closed deal (seller or buyer), with the sales tax charged on it and the
 * workspace's tax registration number. Returns a spec for services/pdf.js sendPdf.
 */
export function commissionInvoiceSpec(id, party) {
  const d = dealSummary(id);
  if (!d) throw notFound('Deal not found');
  if (d.status !== 'closed') throw bad('Close the sale first; the commission invoice is made from the closed figures');
  const side = party === 'buyer' || party === 'seller' ? party : (d.commission_seller > 0 ? 'seller' : 'buyer');
  const commission = side === 'seller' ? d.commission_seller : d.commission_buyer;
  const kept = side === 'buyer' ? d.charges.filter((c) => c.keep) : [];
  if (commission <= 0 && !kept.length) throw bad(`There is no commission charged to the ${side} on this deal`);
  const t = currentSalesTax(String(d.closed_at || '').slice(0, 10));
  const taxBase = commission + kept.reduce((a, c) => a + c.amount, 0);
  const taxTotal = side === 'seller' ? d.tax_seller : d.tax_buyer;
  // tax lines for this side, split by name in the same proportion as stored (one component in most provinces)
  const all = d.tax_lines || [];
  const allTotal = all.reduce((a, l) => a + l.tax, 0);
  let left = taxTotal;
  const taxRows = all.map((l, i) => { const v = i === all.length - 1 ? left : Math.round((taxTotal * l.tax) / (allTotal || 1)); left -= v; return { item: `${l.name} ${Number((l.rate_bp / 100).toFixed(3))}%`, amount: v }; })
    .filter((r) => r.amount);
  const rows = [
    ...(commission > 0 ? [{ item: `Commission on the sale of ${d.property_title}`, amount: commission }] : []),
    ...kept.map((c) => ({ item: c.label, amount: c.amount })),
    ...taxRows,
  ];
  const billTo = side === 'seller' ? d.seller_name : d.customer_name;
  return {
    title: 'COMMISSION INVOICE',
    subtitle: `Invoice ${d.deal_no}-${side === 'seller' ? 'S' : 'B'}${t.registration_no ? `\n${t.registration_label} ${t.registration_no}` : ''}`,
    details: [['Bill to', billTo], ['Role', side === 'seller' ? 'Seller' : 'Buyer'], ['Property', d.property_title], ['Deal no.', d.deal_no], ['Sale no.', d.sale_no],
      ['Closed on', String(d.closed_at || '').slice(0, 10)], ['Sale price', moneyText(d.property_value)], ...(t.registration_no ? [[t.registration_label, t.registration_no]] : [])],
    columns: [{ key: 'item', label: 'Description' }, { key: 'amount', label: 'Amount', type: 'money' }],
    rows,
    totals: { amount: taxBase + taxTotal },
    amount: { label: 'Total', value: moneyText(taxBase + taxTotal), sub: taxTotal ? `Includes ${moneyText(taxTotal)} ${t.label}` : undefined },
  };
}
