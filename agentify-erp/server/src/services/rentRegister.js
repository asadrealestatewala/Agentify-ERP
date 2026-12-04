import ExcelJS from 'exceljs';
import { all, get, run } from '../db.js';
import { addDays, addMonths, bad, int, notFound, now, today, moneyText } from '../util.js';
import { audit } from '../audit.js';
import { currentRegion } from '../regions/runtime.js';
import { portionFrom } from '../../../shared/rentPortions.js';
import {
  OWNER_DEDUCTIONS, OWNER_ENTRY_KINDS, addOwnerEntry, createLease, creditAccount, leaseTitle, pct, recordRentPayment, rentSettings,
} from './rentals.js';

/**
 * The monthly rent register (the sheet agencies keep: one row per tenant for the month, who the owner is, whether the rent came in,
 * where it went, the agreement expiry, the yearly raise month and what was added to or deducted from the owner), owner accounts
 * (what the agency holds for each owner) and the Excel import of an existing register.
 */

const money = (n) => moneyText(Math.round(Number(n || 0)));
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const FULL_MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
export const monthLabel = (m) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
const isMonth = (s) => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(s || ''));
const monthEnd = (m) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).toISOString().slice(0, 10);

// ---------------------------------------------------------------- register
/** Where the money for a charge went, in the words agencies use ("Received in UBL One World", "Paid directly to the owner"). */
function transferText(chargeId) {
  const rows = all(`SELECT DISTINCT rp.direct_to_owner, a.name account_name FROM rent_allocations ra JOIN rent_payments rp ON rp.id=ra.payment_id LEFT JOIN accounts a ON a.id=rp.account_id
    WHERE ra.charge_id=? AND rp.status='approved'`, chargeId);
  return rows.map((r) => (r.direct_to_owner ? 'Paid directly to the owner' : `Received in ${r.account_name || 'our account'}`)).join(', ');
}

/** The register for one month (rent month = the month the rent is for). */
export function register(month) {
  const m = isMonth(month) ? month : today().slice(0, 7);
  const first = `${m}-01`, last = monthEnd(m), t = today();
  const leases = all(`SELECT l.*, c.full_name renter, c.phone, c.cnic, p.title property_title, p.portion property_portion, o.full_name owner_name FROM leases l JOIN contacts c ON c.id=l.contact_id
      LEFT JOIN properties p ON p.id=l.property_id LEFT JOIN contacts o ON o.id=l.owner_contact_id
    WHERE l.start_date<=? AND (l.status='active' OR COALESCE(l.end_date, l.ended_at)>=?) ORDER BY COALESCE(o.full_name, 'zzz'), l.id`, last, first);
  const entries = all("SELECT * FROM owner_entries WHERE month=? AND status='active'", m);
  const rows = leases.map((l, i) => {
    const charges = all("SELECT * FROM rent_charges WHERE lease_id=? AND kind='rent' AND substr(period_start,1,7)=? ORDER BY period_start", l.id, m);
    const rent = charges.reduce((a, c) => a + (c.status === 'waived' ? 0 : c.amount), 0);
    const paid = charges.reduce((a, c) => a + c.paid, 0);
    const c0 = charges[0];
    const status = !charges.length ? 'not_raised' : charges.every((c) => c.status === 'waived') ? 'waived' : paid >= rent ? 'received' : paid > 0 ? 'partial' : c0.due_date < t ? 'overdue' : 'pending';
    const mine = entries.filter((e) => e.lease_id === l.id);
    const arrears = get("SELECT COALESCE(SUM(amount-paid),0) n FROM rent_charges WHERE lease_id=? AND status IN ('pending','partial') AND due_date<=?", l.id, t).n;
    return {
      sr: i + 1, lease_id: l.id, lease_no: l.lease_no, renter: l.renter, phone: l.phone, title: leaseTitle(l), owner_id: l.collect_for === 'owner' ? l.owner_contact_id : null, owner_name: l.collect_for === 'agency' ? 'Our property' : l.owner_name || '',
      collect_for: l.collect_for, month: m, rent: charges.length ? rent : l.rent, due_date: c0?.due_date || null, status, received: paid, balance: Math.max(0, rent - paid), arrears,
      transfer: charges.map((c) => transferText(c.id)).filter(Boolean).join(', '),
      expiry: l.agreement_expiry || l.end_date || null, next_raise: l.raise_percent > 0 ? l.next_raise : null, raise_percent: l.raise_percent,
      additions: mine.filter((e) => e.kind === 'addition').reduce((a, e) => a + e.amount, 0),
      deductions: mine.filter((e) => OWNER_DEDUCTIONS.includes(e.kind)).reduce((a, e) => a + e.amount, 0),
      remarks: l.notes || '', lease_status: l.status,
    };
  });
  const sum = (k) => rows.reduce((a, r) => a + (r[k] || 0), 0);
  return {
    month: m, label: monthLabel(m), rows,
    totals: { rent: sum('rent'), received: sum('received'), balance: sum('balance'), additions: sum('additions'), deductions: sum('deductions'), leases: rows.length,
      received_count: rows.filter((r) => r.status === 'received').length, pending_count: rows.filter((r) => ['pending', 'overdue', 'partial'].includes(r.status)).length },
    owners: ownerSummaries(m),
  };
}

/** What the agency holds for an owner: rent it collected for them, plus additions, less fees, deductions, expenses and payouts. */
export function ownerHeld(ownerId, { upto = null } = {}) {
  const lim = upto ? ' AND rp.paid_date<=?' : '';
  const collected = all(`SELECT rc.kind, l.collect_for, SUM(ra.amount) n FROM rent_allocations ra JOIN rent_payments rp ON rp.id=ra.payment_id JOIN rent_charges rc ON rc.id=ra.charge_id JOIN leases l ON l.id=rc.lease_id
    WHERE l.owner_contact_id=? AND rp.status='approved' AND rp.direct_to_owner=0${lim} GROUP BY rc.kind, l.collect_for`, ownerId, ...(upto ? [upto] : []))
    .filter((r) => creditAccount({ collect_for: r.collect_for }, r.kind) === '2650').reduce((a, r) => a + r.n, 0);
  const e = get(`SELECT COALESCE(SUM(CASE WHEN kind='addition' THEN amount END),0) plus, COALESCE(SUM(CASE WHEN kind<>'addition' THEN amount END),0) minus FROM owner_entries
    WHERE owner_contact_id=? AND status='active'${upto ? ' AND date<=?' : ''}`, ownerId, ...(upto ? [upto] : []));
  return collected + e.plus - e.minus;
}

/** One owner's month, by the month the rent is for (so it matches the register), whenever it was paid. */
function ownerMonth(ownerId, m) {
  const rent = all(`SELECT rc.kind, l.collect_for, rp.direct_to_owner, SUM(ra.amount) n FROM rent_allocations ra JOIN rent_payments rp ON rp.id=ra.payment_id JOIN rent_charges rc ON rc.id=ra.charge_id JOIN leases l ON l.id=rc.lease_id
    WHERE l.owner_contact_id=? AND rp.status='approved' AND substr(COALESCE(rc.period_start, rc.due_date),1,7)=? GROUP BY rc.kind, l.collect_for, rp.direct_to_owner`, ownerId, m)
    .filter((r) => creditAccount({ collect_for: r.collect_for }, r.kind) === '2650');
  const entries = all("SELECT * FROM owner_entries WHERE owner_contact_id=? AND month=? AND status='active'", ownerId, m);
  const by = (k) => entries.filter((e) => e.kind === k).reduce((a, e) => a + e.amount, 0);
  return {
    collected: rent.filter((r) => !r.direct_to_owner).reduce((a, r) => a + r.n, 0), paid_direct: rent.filter((r) => r.direct_to_owner).reduce((a, r) => a + r.n, 0),
    additions: by('addition'), fees: by('fee') + by('commission'), deductions: by('deduction') + by('expense'), payouts: by('payout'),
  };
}

function ownerSummaries(m) {
  return all(`SELECT o.id, o.full_name name, o.phone, COUNT(DISTINCT l.id) leases FROM contacts o JOIN leases l ON l.owner_contact_id=o.id
      WHERE l.collect_for='owner' AND (l.status='active' OR o.id IN (SELECT owner_contact_id FROM owner_entries WHERE month=?)) GROUP BY o.id ORDER BY o.full_name`, m)
    .map((o) => { const x = ownerMonth(o.id, m); return { ...o, ...x, net: x.collected + x.additions - x.fees - x.deductions, held: ownerHeld(o.id) }; });
}

// ---------------------------------------------------------------- owner accounts
export function owners() {
  return all(`SELECT o.id, o.full_name name, o.phone, o.email, COUNT(DISTINCT CASE WHEN l.status='active' THEN l.id END) leases,
      COALESCE(SUM(CASE WHEN l.status='active' THEN l.rent END),0) rent FROM contacts o JOIN leases l ON l.owner_contact_id=o.id WHERE l.collect_for='owner' GROUP BY o.id ORDER BY o.full_name`)
    .map((o) => ({ ...o, held: ownerHeld(o.id) }));
}

/** An owner's statement for a month: each lease's rent and where it went, the entries, and the balance held before and after. */
export function ownerStatement(ownerId, month) {
  const o = get('SELECT id, full_name name, phone, email, cnic FROM contacts WHERE id=?', ownerId);
  if (!o) throw notFound('Owner not found');
  const m = isMonth(month) ? month : today().slice(0, 7);
  const opening = ownerHeld(ownerId, { upto: addDays(`${m}-01`, -1) });
  const reg = register(m).rows.filter((r) => r.owner_id === o.id && r.collect_for === 'owner');
  const entries = all(`SELECT e.*, a.name account_name, l.lease_no FROM owner_entries e LEFT JOIN accounts a ON a.id=e.account_id LEFT JOIN leases l ON l.id=e.lease_id
    WHERE e.owner_contact_id=? AND e.month=? ORDER BY e.date, e.id`, ownerId, m).map((e) => ({ ...e, label: OWNER_ENTRY_KINDS[e.kind] }));
  const x = ownerMonth(ownerId, m);
  const leases = all("SELECT id, lease_no, unit, property_id, (SELECT title FROM properties p WHERE p.id=leases.property_id) property_title FROM leases WHERE owner_contact_id=? AND status='active' ORDER BY id", ownerId)
    .map((l) => ({ id: l.id, lease_no: l.lease_no, title: leaseTitle(l) }));
  return { owner: o, month: m, label: monthLabel(m), rows: reg, entries, ...x, net: x.collected + x.additions - x.fees - x.deductions, opening, held: ownerHeld(ownerId), leases, kinds: OWNER_ENTRY_KINDS };
}

export function ownerStatementPdf(st) {
  return {
    title: 'OWNER STATEMENT', subtitle: `${st.owner.name} · ${st.label}`,
    details: [['Owner', st.owner.name], ['Phone', st.owner.phone], ['Month', st.label], ['Held for you at the start of the month', money(st.opening)]].filter((d) => d[1] !== null && d[1] !== undefined && d[1] !== ''),
    amount: { label: 'Held for you now', value: money(st.held) },
    sections: [
      { heading: 'Rent this month', columns: [{ key: 'title', label: 'Property' }, { key: 'renter', label: 'Tenant' }, { key: 'rent', label: 'Rent', type: 'money' }, { key: 'received', label: 'Received', type: 'money' }, { key: 'transfer', label: 'Where it went' }],
        rows: st.rows.map((r) => ({ title: r.title, renter: r.renter, rent: r.rent, received: r.received, transfer: r.transfer || (r.status === 'received' ? '' : 'Not received yet') })) },
      { heading: 'Summary', columns: [{ key: 'k', label: '' }, { key: 'v', label: 'Amount', type: 'money' }],
        rows: [{ k: 'Rent we collected for you', v: st.collected }, { k: 'Rent paid straight to you', v: st.paid_direct }, { k: 'Additional payments', v: st.additions }, { k: 'Our fees and commission', v: -st.fees },
          { k: 'Other deductions and expenses', v: -st.deductions }, { k: 'Paid to you this month', v: -st.payouts }] },
      ...(st.entries.length ? [{ heading: 'Entries', columns: [{ key: 'date', label: 'Date' }, { key: 'label', label: 'Entry' }, { key: 'note', label: 'Note' }, { key: 'amount', label: 'Amount', type: 'money' }],
        rows: st.entries.filter((e) => e.status === 'active').map((e) => ({ date: e.date, label: e.label, note: e.note || e.lease_no || '', amount: e.kind === 'addition' ? e.amount : -e.amount })) }] : []),
    ],
    signatures: ['Prepared by', 'Owner'],
  };
}

// ---------------------------------------------------------------- Excel export
const OWNER_TINTS = ['FFE6F4F1', 'FFFFF6DB', 'FFE8F0FE', 'FFFDECEC', 'FFF1EAFB', 'FFEAF6E6', 'FFFFF0E6', 'FFEFEFEF'];
const STATUS_TEXT = { received: 'Received', partial: 'Partly received', pending: 'Pending', overdue: 'Overdue', waived: 'Waived', not_raised: 'Not raised yet' };
export { STATUS_TEXT };

export async function registerWorkbook(reg) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(`Rent ${reg.label}`);
  ws.columns = [
    { header: 'Sr No', key: 'sr', width: 6 }, { header: 'Name of Tenant', key: 'renter', width: 20 }, { header: 'Business Name / Property Address', key: 'title', width: 38 }, { header: 'Owner Name', key: 'owner_name', width: 20 },
    { header: 'Rent Month', key: 'month', width: 11 }, { header: 'Total Rent', key: 'rent', width: 12 }, { header: 'Due Date', key: 'due_date', width: 12 }, { header: 'Collection Status', key: 'status', width: 15 },
    { header: 'Balance', key: 'balance', width: 11 }, { header: 'Transfer To Owner', key: 'transfer', width: 32 }, { header: 'Expiry Of Agreement', key: 'expiry', width: 14 }, { header: 'Yearly Raise Month', key: 'raise', width: 14 },
    { header: 'Any Additional Payment', key: 'additions', width: 14 }, { header: 'Any Deduction To Owner', key: 'deductions', width: 14 }, { header: 'Remarks', key: 'remarks', width: 28 },
  ];
  ws.getRow(1).font = { bold: true };
  ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0E7C6B' } };
  ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  const m = currentRegion().money;
  const major = (n) => (m.scale ? m.toMajor(n) : n);
  const tint = new Map();
  for (const r0 of reg.rows) {
    const r = { ...r0, rent: major(r0.rent), balance: major(r0.balance), additions: major(r0.additions), deductions: major(r0.deductions) };
    const k = r.owner_id || 0;
    if (!tint.has(k)) tint.set(k, OWNER_TINTS[tint.size % OWNER_TINTS.length]);
    const row = ws.addRow({ ...r, month: monthLabel(r.month), status: STATUS_TEXT[r.status], raise: r.next_raise ? `${monthLabel(r.next_raise)} (${r.raise_percent}%)` : '', transfer: r.transfer });
    row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: tint.get(k) } };
  }
  const tot = ws.addRow({ title: 'Total', rent: major(reg.totals.rent), balance: major(reg.totals.balance), additions: major(reg.totals.additions), deductions: major(reg.totals.deductions) });
  tot.font = { bold: true };
  for (const k of ['rent', 'balance', 'additions', 'deductions']) ws.getColumn(k).numFmt = '#,##0';
  if (reg.owners.length) {
    const os = wb.addWorksheet('Owners');
    os.columns = [{ header: 'Owner', key: 'name', width: 24 }, { header: 'Leases', key: 'leases', width: 8 }, { header: 'Collected by us', key: 'collected', width: 15 }, { header: 'Paid straight to owner', key: 'paid_direct', width: 18 },
      { header: 'Additional payments', key: 'additions', width: 16 }, { header: 'Our fees', key: 'fees', width: 12 }, { header: 'Other deductions', key: 'deductions', width: 15 }, { header: 'Net for the month', key: 'net', width: 15 },
      { header: 'Paid to owner', key: 'payouts', width: 14 }, { header: 'Held for owner now', key: 'held', width: 16 }];
    os.getRow(1).font = { bold: true };
    for (const o of reg.owners) os.addRow({ ...o, ...Object.fromEntries(['collected', 'paid_direct', 'additions', 'fees', 'deductions', 'net', 'payouts', 'held'].map((k) => [k, major(o[k])])) });
  }
  return wb;
}

// ---------------------------------------------------------------- Excel import
/** Column names agencies use, in the order they are matched (so "Transfer To Owner" is never taken for the owner's name). */
const FIELDS = [
  ['deduction', ['deductiontoowner', 'deduction', 'deductions']],
  ['transfer', ['transfertoowner', 'transfer', 'receivedin', 'paidto', 'depositedto']],
  ['owner_phone', ['ownerphone', 'ownermobile', 'ownercontact', 'landlordphone']],
  ['owner', ['ownername', 'owner', 'landlordname', 'landlord']],
  ['additional', ['additionalpayment', 'additional']],
  ['raise_month', ['raisemonth', 'increasemonth', 'raise', 'increase']],
  ['raise_pct', ['raisepercent', 'raisepct', 'increasepercent']],
  ['expiry', ['expiryofagreement', 'agreementexpiry', 'expiry', 'enddate', 'expires']],
  ['start', ['startdate', 'agreementdate', 'leasestart', 'start']],
  ['rent_month', ['rentmonth', 'month']],
  ['due', ['duedate', 'due']],
  ['status', ['collectionstatus', 'status']],
  ['balance', ['balance', 'arrears', 'openingbalance', 'outstanding']],
  ['cnic', ['tenantcnic', 'cnic', 'nic']],
  ['phone', ['tenantphone', 'phone', 'mobile', 'whatsapp', 'contactno', 'cell']],
  ['email', ['email']],
  ['address', ['propertyaddress', 'businessname', 'address', 'property', 'premises', 'unit', 'shop', 'flat']],
  ['tenant', ['nameoftenant', 'tenantname', 'tenant', 'renter', 'name']],
  ['rent', ['totalrent', 'monthlyrent', 'rent', 'amount']],
  ['deposit', ['securitydeposit', 'security', 'deposit']],
  ['remarks', ['remarks', 'notes', 'note', 'comments']],
];
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

function cellValue(v) {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return v;
  if (typeof v === 'object') {
    if (v.result !== undefined) return cellValue(v.result);
    if (v.richText) return v.richText.map((x) => x.text).join('');
    if (v.text !== undefined) return String(v.text);
    if (v.hyperlink) return String(v.text || v.hyperlink);
  }
  return v;
}

/** Every row of the first non-empty sheet of an Excel (.xlsx) or CSV file, as plain cell values (dates stay Date objects). */
export async function readGrid(buffer, filename = '') {
  const wb = new ExcelJS.Workbook();
  if (/\.csv$/i.test(filename)) {
    const { Readable } = await import('node:stream');
    await wb.csv.read(Readable.from(buffer.toString('utf8')));
  } else {
    try { await wb.xlsx.load(buffer); } catch { throw bad('This file could not be read. Save it as an Excel workbook (.xlsx) or CSV and try again.'); }
  }
  const ws = wb.worksheets.find((w) => w.actualRowCount > 0) || wb.worksheets[0];
  if (!ws) throw bad('The file has no sheet');
  const grid = [];
  ws.eachRow({ includeEmpty: false }, (row) => { const vals = []; row.eachCell({ includeEmpty: true }, (c, col) => { vals[col - 1] = cellValue(c.value); }); grid.push(Array.from(vals, (v) => v ?? '')); });
  return grid;
}

/** Match column headers to fields by the usual names. fields: [[field, [normalised names...]], ...] in matching order. Returns { field: column }. */
export function matchColumns(headers, fields) {
  const hs = headers.map((h) => norm(h));
  const map = {}, used = new Set();
  for (const [field, aliases] of fields) {
    let col = -1;
    for (const a of aliases) { col = hs.findIndex((h, i) => !used.has(i) && h === a); if (col >= 0) break; }
    if (col < 0) for (const a of aliases) { col = hs.findIndex((h, i) => !used.has(i) && h && h.includes(a)); if (col >= 0) break; }
    if (col >= 0) { map[field] = col; used.add(col); }
  }
  return map;
}

/** Sheet rows under the header as { line, raw: { field: value } }, skipping empty rows and "Total" lines. */
export function rowsFrom(grid, headerRow, map, mainField) {
  return grid.slice(headerRow + 1).map((r, i) => ({ line: headerRow + 2 + i, raw: Object.fromEntries(Object.entries(map).map(([f, c]) => [f, r[c] ?? ''])) }))
    .filter((r) => Object.values(r.raw).some((v) => String(v ?? '').trim()) && (!mainField || String(r.raw[mainField] ?? '').trim()) && !Object.values(r.raw).slice(0, 3).some((v) => /^\s*(grand\s+)?total\b/i.test(String(v))));
}
export const RENT_FIELDS = FIELDS;

export async function readSheet(buffer, filename = '') {
  const grid = await readGrid(buffer, filename);
  // the header row is the first one that names a tenant and the rent
  const hi = grid.findIndex((r) => r.some((v) => /tenant|renter/i.test(String(v))) && r.some((v) => /rent|amount/i.test(String(v))));
  if (hi < 0) throw bad('Could not find the header row. The sheet needs at least a "Name of Tenant" and a "Rent" column.');
  const map = matchColumns(grid[hi], FIELDS);
  const rows = rowsFrom(grid, hi, map, 'tenant').filter((r) => !/^total/i.test(String(r.raw.tenant)));
  return { columns: Object.fromEntries(Object.entries(map).map(([f, c]) => [f, grid[hi][c]])), rows };
}

const iso = (d) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
const MON3 = MONTHS.map((x) => x.toLowerCase());
const yy = (y) => { const n = Number(y); return n < 100 ? 2000 + n : n; };

/** A date from a cell: an Excel date, 2026-11-05, 05-11-2026, 5/11/26, 5-Nov-26 or "Dec-26" (end of that month). */
export function parseDate(v, { endOfMonth = true } = {}) {
  if (v instanceof Date && !Number.isNaN(v.getTime())) return iso(v);
  if (typeof v === 'number' && v > 20000 && v < 80000) return iso(new Date(Date.UTC(1899, 11, 30) + v * 864e5));
  const s = String(v || '').trim().toLowerCase();
  let m;
  if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  if ((m = s.match(/^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{2,4})$/))) return `${yy(m[3])}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  if ((m = s.match(/^(\d{1,2})[-/ ]([a-z]{3})[a-z]*[-/ ,]+(\d{2,4})$/)) && MON3.includes(m[2])) return `${yy(m[3])}-${String(MON3.indexOf(m[2]) + 1).padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  if ((m = s.match(/^([a-z]{3})[a-z]*[-/ ,]+(\d{2,4})$/)) && MON3.includes(m[1])) {
    const mm = `${yy(m[2])}-${String(MON3.indexOf(m[1]) + 1).padStart(2, '0')}`;
    return endOfMonth ? monthEnd(mm) : `${mm}-01`;
  }
  return null;
}
const parseMonth = (v) => { const d = parseDate(v, { endOfMonth: false }); return d ? d.slice(0, 7) : null; };
/** An amount typed in the sheet (in rupees, pounds, dirhams…) as stored (the currency's smallest unit). */
const num = (v) => {
  const n = typeof v === 'number' ? v : Number(String(v || '').replace(/[^0-9.-]/g, ''));
  if (!Number.isFinite(n) || n <= 0) return 0;
  const m = currentRegion().money;
  return m.scale ? Math.round(n * 10 ** m.scale) : Math.round(n);
};
const txt = (v, n = 160) => (v instanceof Date ? iso(v) : String(v ?? '')).replace(/\s+/g, ' ').trim().slice(0, n);

/** Turn sheet rows into leases to create, with what each row will do and any problem, without saving anything. */
export function planImport(sheet, { account_id = null, month = null } = {}) {
  const s = rentSettings();
  const treasury = all("SELECT id, name FROM accounts WHERE subtype IN ('cash','bank','online','custody') AND active=1");
  const findAccount = (text) => {
    const words = norm(text).length ? String(text).toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !['received', 'receive', 'transferred', 'transfer', 'account', 'from', 'into', 'the', 'and'].includes(w)) : [];
    let best = null, score = 0;
    for (const a of treasury) { const n = a.name.toLowerCase(); const sc = words.filter((w) => n.includes(w)).length; if (sc > score) { best = a; score = sc; } }
    return best;
  };
  const fallback = account_id ? treasury.find((a) => a.id === int(account_id)) : null;
  return sheet.rows.map((r) => {
    const x = r.raw, problems = [], notes = [];
    const tenant = txt(x.tenant, 120);
    const rent = num(x.rent);
    if (rent <= 0) problems.push('No rent amount');
    const address = txt(x.address);
    if (!address) problems.push('No property address');
    const ownerName = txt(x.owner, 120);
    const due = parseDate(x.due);
    // the rent month: from the "Rent Month" column (October), dated by the due date's year, else the month chosen for the import
    let rentMonth = null;
    const rm = String(x.rent_month instanceof Date ? iso(x.rent_month) : x.rent_month || '').trim().toLowerCase();
    const fm = FULL_MONTHS.findIndex((n) => rm && (n === rm || n.startsWith(rm.slice(0, 3))) && /^[a-z]+$/.test(rm));
    if (fm >= 0) {
      let y = Number((due || month || today()).slice(0, 4));
      if (due && fm + 1 > Number(due.slice(5, 7))) y -= 1; // October rent due in January
      rentMonth = `${y}-${String(fm + 1).padStart(2, '0')}`;
    } else rentMonth = parseMonth(x.rent_month) || (isMonth(month) ? month : today().slice(0, 7));
    const start = parseDate(x.start, { endOfMonth: false }) || `${rentMonth}-01`;
    const dueDay = due ? Number(due.slice(8, 10)) : s.default_due_day || 0;
    const dueNext = due ? due.slice(0, 7) > rentMonth : !!s.default_due_next_month;
    const expiry = parseDate(x.expiry);
    if (x.expiry && !expiry) notes.push(`Expiry "${txt(x.expiry, 30)}" is not a date; kept in remarks`);
    const raiseMonth = parseMonth(x.raise_month);
    if (x.raise_month && !raiseMonth) notes.push(`Raise month "${txt(x.raise_month, 30)}" is not a month`);
    const raisePct = x.raise_pct !== undefined && String(x.raise_pct).trim() !== '' ? pct(String(x.raise_pct).replace('%', '')) : raiseMonth ? s.default_raise_percent || 10 : 0;
    const statusText = String(x.status || '').toLowerCase();
    const received = /receiv|paid|collect|done|clear/.test(statusText) && !/not|pending|un/.test(statusText);
    const transfer = txt(x.transfer, 120);
    // "Directly transferred to Father A/c" = the tenant paid the owner; "Received UBL One World" = it came into our bank
    const direct = /direct/i.test(transfer) || (/father|owner|self/i.test(transfer) && !/receiv/i.test(transfer));
    let account = null;
    if (received && !direct) { account = (transfer && findAccount(transfer)) || fallback; if (!account) problems.push('Marked received: choose the account the rent went into'); }
    if (received && direct && !ownerName) problems.push('Paid directly to the owner, but no owner name');
    const remarks = [txt(x.remarks, 300), x.expiry && !expiry ? txt(x.expiry, 60) : ''].filter(Boolean).join(' · ');
    let cnic = txt(x.cnic, 20);
    if (cnic && !/^\d{5}-?\d{7}-?\d$/.test(cnic)) { notes.push(`CNIC "${cnic}" is not in the 12345-1234567-1 format; left out`); cnic = ''; }
    const dupe = tenant && address && get("SELECT l.lease_no FROM leases l JOIN contacts c ON c.id=l.contact_id WHERE l.status='active' AND lower(c.full_name)=lower(?) AND lower(COALESCE(l.unit,''))=lower(?)", tenant, address);
    if (dupe) problems.push(`Already in Agentify as ${dupe.lease_no}`);
    return {
      line: r.line, tenant, phone: txt(x.phone, 30), cnic, portion: portionFrom(address), email: txt(x.email, 160).toLowerCase(), address, owner: ownerName, owner_phone: txt(x.owner_phone, 30), rent, rent_month: rentMonth, start,
      due_day: dueDay, due_next_month: dueNext, due_date: due, expiry, raise_month: raiseMonth, raise_percent: raisePct, deposit: num(x.deposit), opening: num(x.balance),
      received, direct, account_id: account?.id || null, account_name: direct ? 'Paid directly to the owner' : account?.name || '', additional: num(x.additional), deduction: num(x.deduction), remarks,
      problems, notes, ok: !problems.length,
    };
  });
}

/** Owners are matched by name (the same owner appears on many rows); a new owner becomes a contact. */
function ownerFor(name, phone, req) {
  const hit = (phone && get('SELECT id FROM contacts WHERE phone=?', phone)) || get('SELECT id FROM contacts WHERE lower(full_name)=lower(?) ORDER BY id LIMIT 1', name);
  if (hit) return hit.id;
  return Number(run("INSERT INTO contacts(full_name,phone,whatsapp,lead_type,created_by,created_at) VALUES(?,?,?,'Owner',?,?)", name, phone || null, phone || null, req.user?.id ?? null, now()).lastInsertRowid);
}

/** Create the leases of the rows that have no problem; each row is saved on its own so one bad row never blocks the rest. */
export function commitImport(plan, req, { add_account_id = null } = {}) {
  const results = [];
  for (const p of plan) {
    if (!p.ok) { results.push({ line: p.line, tenant: p.tenant, ok: false, error: p.problems.join('; ') }); continue; }
    try {
      const ownerId = p.owner ? ownerFor(p.owner, p.owner_phone, req) : null;
      const l = createLease({
        renter_name: p.tenant, renter_phone: p.phone || null, renter_email: p.email || null, renter_cnic: p.cnic || null, unit: p.address, unit_details: p.portion ? { portion: p.portion } : null, rent: p.rent, frequency: 'monthly', start_date: p.start,
        collect_for: ownerId ? 'owner' : 'agency', owner_contact_id: ownerId, due_day: p.due_day, due_next_month: p.due_next_month, raise_percent: p.raise_percent, next_raise: p.raise_month,
        agreement_expiry: p.expiry, deposit: p.deposit, opening_balance: p.opening, grace_days: rentSettings().default_grace_days, notes: p.remarks || null,
        email_reminders: !!p.email, whatsapp_reminders: false, pay_route: p.direct ? 'owner_direct' : 'agency', default_account_id: p.account_id,
      }, req, { allowNoContact: true });
      if (p.received) {
        const ch = get("SELECT * FROM rent_charges WHERE lease_id=? AND kind='rent' AND substr(period_start,1,7)=?", l.id, p.rent_month);
        if (ch && ch.amount > ch.paid) {
          recordRentPayment(l.id, { amount: ch.amount - ch.paid, method: 'Other', paid_date: [p.due_date, today()].filter(Boolean).sort()[0], charge_ids: [ch.id], account_id: p.account_id, direct_to_owner: p.direct, note: 'Imported from the rent register' }, req);
        }
      }
      const date = [p.due_date || `${p.rent_month}-28`, today()].sort()[0];
      if (ownerId && p.additional > 0) {
        if (add_account_id || p.account_id) addOwnerEntry({ owner_contact_id: ownerId, lease_id: l.id, kind: 'addition', amount: p.additional, month: p.rent_month, date, account_id: add_account_id || p.account_id, note: 'Imported from the rent register' }, req);
      }
      if (ownerId && p.deduction > 0) addOwnerEntry({ owner_contact_id: ownerId, lease_id: l.id, kind: 'deduction', amount: p.deduction, month: p.rent_month, date, note: 'Imported from the rent register' }, req);
      results.push({ line: p.line, tenant: p.tenant, ok: true, lease_id: l.id, lease_no: l.lease_no });
    } catch (e) { results.push({ line: p.line, tenant: p.tenant, ok: false, error: e.message }); }
  }
  const made = results.filter((r) => r.ok).length;
  audit(req, 'Imported rent register', 'lease', null, `${made} lease(s) created, ${results.length - made} skipped`);
  return { created: made, skipped: results.length - made, results };
}
