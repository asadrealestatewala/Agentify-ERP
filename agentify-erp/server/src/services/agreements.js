/**
 * Written agreements (v1.178): a tenancy agreement (kraya nama) for a lease, and an agreement to sell (iqrar nama bai) for a
 * Token & Bayana deal, in English and / or Urdu, on the workspace letterhead or laid out to print on e-stamp paper.
 *
 *  - A new agreement starts from the records (tenant, owner, rent, deposit, notice; seller, buyer, price, bayana, deadline,
 *    penalties, assurances). Staff can correct any wording; the agreement keeps its own copy (`data`), so the printed text
 *    never changes when a record is edited later.
 *  - E-stamp number, PSID, amount, issue date and validity, and two witnesses (name, father / husband name, ID number,
 *    address) are entered on the agreement. An unsigned agreement whose e-stamp is about to lapse raises an alert.
 *  - Signing: the signed scan is uploaded to the lease's or deal's Documents and linked; the agreement is then "signed" and
 *    can no longer be edited (cancel it and prepare a new one instead).
 * Region-aware: Pakistan wording by default (CNIC, e-stamp, bayana, police registration, Urdu); other countries keep their own
 * ID label and get English only, with the stamp section called a stamp duty / registration reference.
 */
import PDFDocument from 'pdfkit';
import { all, get, run, nextNo, getSetting } from '../db.js';
import { bad, notFound, forbidden, now, today, int, jparse, moneyText } from '../util.js';
import { audit, notify, notifyPerm } from '../audit.js';
import { currentRegion } from '../regions/runtime.js';
import { brand } from './pdf.js';
import { dmy, urLine, urWidth } from './allotment.js';
import { hasArabic } from './rtlPdf.js';
import { PK_DEFAULTS } from '../../../shared/region/index.js';
import { currencyWord } from '../../../shared/region/currencyWords.js';
import { lease as loadLease, leaseTitle } from './rentals.js';
import { dealFigures, SELLER_ASSURANCES, daysUntil } from './deals.js';

export const AGREEMENT_KINDS = ['rent', 'sale'];
const LANGS = ['en', 'ur', 'both'];
const LAYOUTS = ['letterhead', 'estamp'];
const isDay = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
const clean = (v, max = 300) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const cleanBlock = (v, max = 4000) => String(v ?? '').replace(/\r/g, '').split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n').slice(0, max);
const uniq = (xs) => xs.map((x) => clean(x)).filter(Boolean).filter((x, i, a) => a.findIndex((y) => y.toLowerCase() === x.toLowerCase()) === i);

function regionInfo() {
  try { const r = currentRegion(); return { pk: r.isPK, idLabel: r.idLabel || 'CNIC', currency: r.config.currency || PK_DEFAULTS.currency }; } catch { return { pk: true, idLabel: 'CNIC', currency: PK_DEFAULTS.currency }; }
}

// ------------------------------------------------------------------ amounts in words
const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
function under1000(n) {
  const h = Math.floor(n / 100), r = n % 100;
  const rest = r < 20 ? ONES[r] : `${TENS[Math.floor(r / 10)]}${r % 10 ? ` ${ONES[r % 10]}` : ''}`;
  return [h ? `${ONES[h]} Hundred` : '', rest].filter(Boolean).join(' ');
}
/** 6600000 -> "Six Million Six Hundred Thousand" (international scale, as Pakistani deeds write it). */
export function numberWords(n) {
  let x = Math.floor(Math.abs(Number(n) || 0));
  if (!x) return 'Zero';
  const out = [];
  for (const [size, name] of [[1e12, 'Trillion'], [1e9, 'Billion'], [1e6, 'Million'], [1e3, 'Thousand'], [1, '']]) {
    if (x >= size) { out.push(`${under1000(Math.floor(x / size))}${name ? ` ${name}` : ''}`); x %= size; }
  }
  return out.join(' ');
}
export const amountWords = (n, currency = regionInfo().currency) => `${currencyWord(currency)} ${numberWords(n)} only`;

// ------------------------------------------------------------------ drafts from the records
const relationOf = (c) => (c?.father_name ? `${c.gender === 'Female' ? 'D/O' : 'S/O'} ${c.father_name}` : '');
function partyFrom(contactId) {
  const c = contactId ? get('SELECT full_name, father_name, gender, cnic, address, area, city FROM contacts WHERE id=?', contactId) : null;
  if (!c) return { name: '', relation: '', cnic: '', address: '' };
  return { name: c.full_name || '', relation: relationOf(c), cnic: c.cnic || '', address: uniq([c.address, c.area, c.city]).join(', ') };
}
const monthsBetween = (a, b) => {
  if (!isDay(a) || !isDay(b)) return 0;
  const d1 = new Date(`${a}T00:00:00Z`), d2 = new Date(`${b}T00:00:00Z`);
  d2.setUTCDate(d2.getUTCDate() + 1);
  return (d2.getUTCFullYear() - d1.getUTCFullYear()) * 12 + d2.getUTCMonth() - d1.getUTCMonth();
};
function addMonthsLess1(start, n) {
  const d = new Date(`${start}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + n); d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}
const commonDraft = () => {
  const b = brand();
  const city = clean(getSetting('company_city', '') || String(getSetting('company_address', '') || '').split(',').pop() || '', 60);
  return { agreement_date: today(), place: city, lang: regionInfo().pk ? 'both' : 'en', layout: regionInfo().pk ? 'estamp' : 'letterhead', agency_name: b.name || '',
    estamp: { no: '', psid: '', amount: '', issue_date: '', valid_until: '', applicant: '' },
    witnesses: [{ name: '', relation: '', cnic: '', address: '' }, { name: '', relation: '', cnic: '', address: '' }], extra_clauses: '' };
};

function rentDraft(leaseId) {
  const l = loadLease(leaseId);
  const p = l.property_id ? get('SELECT address, city, area_name FROM properties WHERE id=?', l.property_id) : null;
  const owner = l.owner_contact_id ? partyFrom(l.owner_contact_id) : { name: brand().name || '', relation: '', cnic: '', address: brand().address || '' };
  const end = l.end_date || l.agreement_expiry || addMonthsLess1(l.start_date, 12);
  return {
    ...commonDraft(), kind: 'rent', lease_id: l.id, lease_no: l.lease_no,
    owner, tenant: partyFrom(l.contact_id), property: uniq([l.title, p?.area_name, p?.city]).join(', '),
    rent: l.rent, frequency: l.frequency, due_from: 1, due_to: l.due_day || 5, start_date: l.start_date, end_date: end,
    raise_percent: l.raise_percent || 0, deposit: l.deposit || 0, deposit_holder: l.collect_for === 'owner' ? 'owner' : 'agency',
    notice_months: l.notice_months ?? 2, service_days: 0, agent_name: l.agent_name || '', police_clause: regionInfo().pk ? 1 : 0,
  };
}

function saleDraft(dealId) {
  const d = get('SELECT * FROM deals WHERE id=?', dealId);
  if (!d) throw notFound('Deal not found');
  const p = get('SELECT * FROM properties WHERE id=?', d.property_id) || {};
  const f = dealFigures(d);
  const size = p.area_size ? `measuring ${Number(p.area_size)} ${p.unit || ''}`.trim() : '';
  const where = uniq([p.plot_no ? `Plot No. ${p.plot_no}` : p.title, p.block && !/^(block|street|st)\b/i.test(p.block) ? `Block ${p.block}` : p.block, p.sector ? `Sector ${p.sector}` : '', p.address, p.area_name, p.city]).join(', ');
  const methods = [...new Set(all("SELECT e.method, a.subtype FROM deal_entries e LEFT JOIN accounts a ON a.id=e.account_id WHERE e.deal_id=? AND e.kind IN ('token','bayana') AND e.status='valid'", d.id)
    .map((e) => e.method).filter(Boolean))];
  const agency = brand().name || '';
  const price = d.property_value || d.agreed_price || p.total_price || 0;
  const earnest = f.deposits - f.refunded;
  const a = jparse(d.assurances, null);
  return {
    ...commonDraft(), kind: 'sale', deal_id: d.id, deal_no: d.deal_no,
    seller: partyFrom(d.seller_contact_id), buyer: partyFrom(d.contact_id), property: [where, size].filter(Boolean).join(', '), title_reference: d.title_reference || '',
    price, earnest, earnest_method: methods.length ? `by ${methods.join(' / ')}${agency ? ` in the account of ${agency}` : ''}` : '',
    balance: Math.max(0, price - earnest), balance_due_date: d.balance_due_date || '', buyer_default: d.buyer_default || 'forfeit',
    seller_default_multiple: Number(d.seller_default_multiple) || 2, costs_by: d.costs_by || 'buyer',
    assurances: SELLER_ASSURANCES.map((x) => x.key), assurances_checked: a?.checked || [], agent_name: d.agent_id ? get('SELECT name FROM users WHERE id=?', d.agent_id)?.name || '' : '',
  };
}

export function agreementDraft(kind, recordId) {
  if (kind === 'rent') return rentDraft(recordId);
  if (kind === 'sale') return saleDraft(recordId);
  throw bad('Unknown agreement type');
}

// ------------------------------------------------------------------ saving
function cleanParty(v, label, { pk, idLabel }) {
  const o = v && typeof v === 'object' ? v : {};
  const p = { name: clean(o.name, 120), relation: clean(o.relation, 120), cnic: clean(o.cnic, 30), address: clean(o.address, 300) };
  if (p.cnic && pk && !/^\d{5}-?\d{7}-?\d$/.test(p.cnic)) throw bad(`${label}: ${idLabel} must look like 12345-1234567-1`);
  return p;
}
const money0 = (v) => Math.max(0, int(v));

/** Check and normalise everything staff typed on the agreement form. Missing details print as blank lines. */
function cleanData(kind, body, draft) {
  const r = regionInfo();
  const b = { ...draft, ...(body || {}) };
  const out = {
    kind, place: clean(b.place, 80), lang: LANGS.includes(b.lang) ? b.lang : draft.lang, layout: LAYOUTS.includes(b.layout) ? b.layout : draft.layout,
    agency_name: clean(b.agency_name, 160), agent_name: clean(b.agent_name, 120), extra_clauses: cleanBlock(b.extra_clauses),
  };
  if (!r.pk && out.lang !== 'en') out.lang = 'en';
  const e = b.estamp && typeof b.estamp === 'object' ? b.estamp : {};
  out.estamp = { no: clean(e.no, 60), psid: clean(e.psid, 60), amount: e.amount === '' || e.amount == null ? '' : money0(e.amount), issue_date: isDay(e.issue_date) ? e.issue_date : '', valid_until: isDay(e.valid_until) ? e.valid_until : '', applicant: clean(e.applicant, 160) };
  if (e.issue_date && !isDay(e.issue_date)) throw bad('The e-stamp issue date is not a valid date');
  if (e.valid_until && !isDay(e.valid_until)) throw bad('The e-stamp validity date is not a valid date');
  if (out.estamp.issue_date && out.estamp.valid_until && out.estamp.valid_until < out.estamp.issue_date) throw bad('The e-stamp validity is before its issue date');
  const ws = Array.isArray(b.witnesses) ? b.witnesses.slice(0, 4) : [];
  out.witnesses = ws.map((w, i) => cleanParty(w, `Witness ${i + 1}`, r));
  while (out.witnesses.length < 2) out.witnesses.push({ name: '', relation: '', cnic: '', address: '' });
  if (kind === 'rent') {
    out.owner = cleanParty(b.owner, 'Owner', r); out.tenant = cleanParty(b.tenant, 'Tenant', r);
    if (!out.owner.name) throw bad("Enter the owner's name");
    if (!out.tenant.name) throw bad("Enter the tenant's name");
    out.property = clean(b.property, 400);
    if (!out.property) throw bad('Enter the address of the rented property');
    out.rent = money0(b.rent);
    if (!out.rent) throw bad('Enter the rent');
    out.frequency = ['monthly', 'quarterly', 'half_yearly', 'yearly'].includes(b.frequency) ? b.frequency : 'monthly';
    out.due_from = Math.min(28, Math.max(1, int(b.due_from, 1)));
    out.due_to = Math.min(31, Math.max(out.due_from, int(b.due_to, 5)));
    if (!isDay(b.start_date)) throw bad('Enter the start date');
    if (!isDay(b.end_date)) throw bad('Enter the end date');
    if (b.end_date < b.start_date) throw bad('The end date is before the start date');
    out.start_date = b.start_date; out.end_date = b.end_date;
    out.raise_percent = Math.min(100, Math.max(0, Math.round((Number(b.raise_percent) || 0) * 100) / 100));
    out.deposit = money0(b.deposit);
    out.deposit_holder = b.deposit_holder === 'agency' ? 'agency' : 'owner';
    out.notice_months = Math.min(24, Math.max(0, int(b.notice_months, 1)));
    out.service_days = Math.min(90, Math.max(0, int(b.service_days)));
    out.police_clause = r.pk && (b.police_clause === undefined ? 1 : b.police_clause ? 1 : 0) ? 1 : 0;
  } else {
    out.seller = cleanParty(b.seller, 'Seller', r); out.buyer = cleanParty(b.buyer, 'Buyer', r);
    if (!out.seller.name) throw bad("Enter the seller's name (add the seller to the deal, or type it here)");
    if (!out.buyer.name) throw bad("Enter the buyer's name");
    out.property = clean(b.property, 400);
    if (!out.property) throw bad('Describe the property (plot, street, sector, city, size)');
    out.title_reference = clean(b.title_reference, 300);
    out.price = money0(b.price);
    if (!out.price) throw bad('Enter the sale price');
    out.earnest = money0(b.earnest);
    if (out.earnest > out.price) throw bad('The earnest money is more than the price');
    out.earnest_method = clean(b.earnest_method, 200);
    out.balance = out.price - out.earnest;
    out.balance_due_date = isDay(b.balance_due_date) ? b.balance_due_date : '';
    out.buyer_default = b.buyer_default === 'refund' ? 'refund' : 'forfeit';
    const m = Number(b.seller_default_multiple);
    out.seller_default_multiple = m >= 1 && m <= 5 ? m : 2;
    out.costs_by = ['buyer', 'seller', 'shared'].includes(b.costs_by) ? b.costs_by : 'buyer';
    const keys = SELLER_ASSURANCES.map((x) => x.key);
    out.assurances = Array.isArray(b.assurances) ? keys.filter((k) => b.assurances.includes(k)) : keys;
  }
  return out;
}

const SELECT = `SELECT a.*, u.name created_by_name, s.name signed_by_name, d.name signed_doc_name FROM agreements a LEFT JOIN users u ON u.id=a.created_by
  LEFT JOIN users s ON s.id=a.signed_by LEFT JOIN documents d ON d.id=a.signed_doc_id`;
const view = (a) => (a ? { ...a, data: jparse(a.data, {}), estamp_days: a.estamp_valid_until ? daysUntil(a.estamp_valid_until) : null } : null);
export const agreementById = (id) => view(get(`${SELECT} WHERE a.id=?`, id));
export function listAgreements(kind, recordId) {
  const col = kind === 'rent' ? 'lease_id' : 'deal_id';
  return all(`${SELECT} WHERE a.kind=? AND a.${col}=? ORDER BY a.id DESC`, kind, recordId).map(view);
}

/**
 * Every agreement this person may see, for the Agreements page in the menu (v1.181): rent ones need Rentals (payments) view,
 * sale ones need Sales view and, for own-scope staff, a deal that is theirs. Newest first, up to 500.
 */
export function listAllAgreements(req, { hasPerm, assertDealAccess, kind, status, q } = {}) {
  const kinds = AGREEMENT_KINDS.filter((k) => (k === 'rent' ? hasPerm(req.user, 'payments', 'view') : hasPerm(req.user, 'sales', 'view'))).filter((k) => !kind || k === kind);
  if (!kinds.length) return { rows: [], kinds: [] };
  const where = [`a.kind IN (${kinds.map(() => '?').join(',')})`], args = [...kinds];
  if (['draft', 'signed', 'cancelled'].includes(status)) { where.push('a.status=?'); args.push(status); }
  const rows = all(`SELECT a.id, a.agreement_no, a.kind, a.lease_id, a.deal_id, a.status, a.agreement_date, a.estamp_no, a.estamp_valid_until, a.data, a.created_at,
      l.lease_no, l.unit, l.unit_details, lp.title property_title_l, lc.full_name tenant_name, lo.full_name owner_name,
      d.deal_no, d.contact_id deal_contact_id, d.agent_id deal_agent_id, dp.title property_title_d, dc.full_name buyer_name, ds.full_name seller_name
    FROM agreements a
    LEFT JOIN leases l ON l.id=a.lease_id LEFT JOIN properties lp ON lp.id=l.property_id LEFT JOIN contacts lc ON lc.id=l.contact_id LEFT JOIN contacts lo ON lo.id=l.owner_contact_id
    LEFT JOIN deals d ON d.id=a.deal_id LEFT JOIN properties dp ON dp.id=d.property_id LEFT JOIN contacts dc ON dc.id=d.contact_id LEFT JOIN contacts ds ON ds.id=d.seller_contact_id
    WHERE ${where.join(' AND ')} ORDER BY a.id DESC LIMIT 500`, ...args);
  const needle = String(q || '').trim().toLowerCase();
  const out = [];
  for (const r of rows) {
    if (r.kind === 'sale' && req.user.own_scope) {
      try { assertDealAccess(req, { contact_id: r.deal_contact_id, agent_id: r.deal_agent_id }); } catch { continue; }
    }
    const data = jparse(r.data, {});
    const rent = r.kind === 'rent';
    const row = {
      id: r.id, agreement_no: r.agreement_no, kind: r.kind, status: r.status, agreement_date: r.agreement_date, estamp_no: r.estamp_no,
      estamp_days: r.status === 'draft' && r.estamp_valid_until ? daysUntil(r.estamp_valid_until) : null, external: !!data.external,
      record_id: rent ? r.lease_id : r.deal_id, record_no: rent ? r.lease_no : r.deal_no,
      property: rent ? leaseTitle({ property_title: r.property_title_l, unit: r.unit, unit_details: r.unit_details, lease_no: r.lease_no }) : r.property_title_d || '',
      first_party: rent ? r.owner_name || '' : r.seller_name || '', second_party: rent ? r.tenant_name || '' : r.buyer_name || '',
    };
    if (needle && ![row.agreement_no, row.record_no, row.property, row.first_party, row.second_party, row.estamp_no].some((v) => String(v || '').toLowerCase().includes(needle))) continue;
    out.push(row);
  }
  return { rows: out, kinds };
}

function assertRecord(kind, recordId) {
  if (kind === 'rent') { loadLease(recordId); return; }
  const d = get('SELECT status FROM deals WHERE id=?', recordId);
  if (!d) throw notFound('Deal not found');
}

export function createAgreement(kind, recordId, body, req) {
  if (!AGREEMENT_KINDS.includes(kind)) throw bad('Unknown agreement type');
  assertRecord(kind, recordId);
  const draft = agreementDraft(kind, recordId);
  const data = cleanData(kind, body, draft);
  const date = isDay(body?.agreement_date) ? body.agreement_date : today();
  const no = nextNo('AGREEMENT', kind === 'rent' ? 'TA' : 'AS');
  const id = Number(run(`INSERT INTO agreements(agreement_no,kind,lease_id,deal_id,status,agreement_date,estamp_no,estamp_valid_until,data,created_by,created_at)
    VALUES(?,?,?,?,'draft',?,?,?,?,?,?)`, no, kind, kind === 'rent' ? recordId : null, kind === 'sale' ? recordId : null, date, data.estamp.no || null, data.estamp.valid_until || null,
  JSON.stringify(data), req.user?.id ?? null, now()).lastInsertRowid);
  audit(req, `Prepared ${kind === 'rent' ? 'tenancy agreement' : 'agreement to sell'}`, kind === 'rent' ? 'lease' : 'deal', recordId, no);
  return agreementById(id);
}

/**
 * An agreement made outside the system (the government e-stamp agreement the parties already signed): the scan is already in
 * the lease's or deal's Documents; this records it as a signed agreement with its date, e-stamp number and validity.
 */
export function fileExistingAgreement(kind, recordId, body, req) {
  if (!AGREEMENT_KINDS.includes(kind)) throw bad('Unknown agreement type');
  assertRecord(kind, recordId);
  const et = kind === 'rent' ? 'lease' : 'deal';
  const doc = get('SELECT id, name FROM documents WHERE id=? AND entity_type=? AND entity_id=?', int(body?.document_id), et, recordId);
  if (!doc) throw bad('Upload the scan of the agreement first');
  const date = isDay(body?.agreement_date) ? body.agreement_date : today();
  const e = body?.estamp && typeof body.estamp === 'object' ? body.estamp : {};
  if (e.valid_until && !isDay(e.valid_until)) throw bad('The e-stamp validity date is not a valid date');
  if (e.issue_date && !isDay(e.issue_date)) throw bad('The e-stamp issue date is not a valid date');
  const data = { kind, external: true, note: clean(body?.note, 300), estamp: { no: clean(e.no, 60), psid: clean(e.psid, 60), amount: e.amount === '' || e.amount == null ? '' : money0(e.amount), issue_date: e.issue_date || '', valid_until: e.valid_until || '', applicant: '' }, witnesses: [] };
  const no = nextNo('AGREEMENT', kind === 'rent' ? 'TA' : 'AS');
  const id = Number(run(`INSERT INTO agreements(agreement_no,kind,lease_id,deal_id,status,agreement_date,estamp_no,estamp_valid_until,data,signed_at,signed_by,signed_doc_id,created_by,created_at)
    VALUES(?,?,?,?,'signed',?,?,?,?,?,?,?,?,?)`, no, kind, kind === 'rent' ? recordId : null, kind === 'sale' ? recordId : null, date, data.estamp.no || null, data.estamp.valid_until || null,
  JSON.stringify(data), now(), req.user.id, doc.id, req.user?.id ?? null, now()).lastInsertRowid);
  audit(req, 'Filed existing agreement', et, recordId, `${no} (${doc.name})${data.estamp.no ? ` e-stamp ${data.estamp.no}` : ''}`);
  return agreementById(id);
}

export function updateAgreement(id, body, req) {
  const a = agreementById(id);
  if (!a) throw notFound('Agreement not found');
  if (a.status !== 'draft') throw bad(a.status === 'signed' ? 'This agreement is signed. Cancel it and prepare a new one to change it.' : 'This agreement is cancelled');
  const recordId = a.kind === 'rent' ? a.lease_id : a.deal_id;
  const data = cleanData(a.kind, { ...a.data, ...(body || {}) }, agreementDraft(a.kind, recordId));
  const date = isDay(body?.agreement_date) ? body.agreement_date : a.agreement_date;
  run('UPDATE agreements SET agreement_date=?, estamp_no=?, estamp_valid_until=?, data=?, updated_at=? WHERE id=?', date, data.estamp.no || null, data.estamp.valid_until || null, JSON.stringify(data), now(), id);
  audit(req, 'Updated agreement', a.kind === 'rent' ? 'lease' : 'deal', recordId, a.agreement_no);
  return agreementById(id);
}

/** The signed scan is a document on the lease (or deal); linking it marks the agreement signed. */
export function markSigned(id, documentId, req) {
  const a = agreementById(id);
  if (!a) throw notFound('Agreement not found');
  if (a.status !== 'draft') throw bad(a.status === 'signed' ? 'Already signed' : 'This agreement is cancelled');
  const et = a.kind === 'rent' ? 'lease' : 'deal', eid = a.kind === 'rent' ? a.lease_id : a.deal_id;
  const doc = get('SELECT id, name FROM documents WHERE id=? AND entity_type=? AND entity_id=?', int(documentId), et, eid);
  if (!doc) throw bad('Upload the signed scan first');
  run("UPDATE agreements SET status='signed', signed_at=?, signed_by=?, signed_doc_id=?, updated_at=? WHERE id=?", now(), req.user.id, doc.id, now(), id);
  audit(req, 'Agreement signed', et, eid, `${a.agreement_no} (${doc.name})`);
  return agreementById(id);
}

export function cancelAgreement(id, reason, req) {
  const a = agreementById(id);
  if (!a) throw notFound('Agreement not found');
  if (a.status === 'cancelled') throw bad('Already cancelled');
  const why = clean(reason, 300);
  if (!why) throw bad('Give a reason');
  run("UPDATE agreements SET status='cancelled', cancel_reason=?, cancelled_at=?, updated_at=? WHERE id=?", why, now(), now(), id);
  audit(req, 'Cancelled agreement', a.kind === 'rent' ? 'lease' : 'deal', a.kind === 'rent' ? a.lease_id : a.deal_id, `${a.agreement_no}: ${why}`);
  return agreementById(id);
}

/** Who may see / change an agreement: rent ones follow Rentals (payments), sale ones follow the deal's own rules. */
export function assertAgreementAccess(req, kind, recordId, { hasPerm, assertDealAccess, write = false }) {
  if (kind === 'rent') {
    if (!hasPerm(req.user, 'payments', write ? 'edit' : 'view')) throw forbidden();
    return;
  }
  const ok = write ? hasPerm(req.user, 'crm', 'edit') || hasPerm(req.user, 'payments', 'create') : hasPerm(req.user, 'sales', 'view');
  if (!ok) throw forbidden();
  assertDealAccess(req, get('SELECT * FROM deals WHERE id=?', recordId));
}

// ------------------------------------------------------------------ wording
const FREQ_EN = { monthly: 'month', quarterly: 'quarter (3 months)', half_yearly: 'six months', yearly: 'year' };
const FREQ_UR = { monthly: 'ماہ', quarterly: 'سہ ماہی', half_yearly: 'چھ ماہ', yearly: 'سال' };
const ord = (n) => { const s = ['th', 'st', 'nd', 'rd'], v = n % 100; return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`; };
const termEn = (m) => (m === 12 ? 'one year (12 months)' : m % 12 === 0 && m ? `${m / 12} years (${m} months)` : `${m} month${m === 1 ? '' : 's'}`);
const termUr = (m) => (m === 12 ? 'ایک سال' : m % 12 === 0 && m ? `${m / 12} سال` : `${m} ماہ`);
const multEn = (m) => (m === 2 ? 'double' : `${m} times`);
const multUr = (m) => (m === 2 ? 'دوگنا' : `${m} گنا`);
const mw = (n) => `${moneyText(n)} (${amountWords(n)})`;
const partyEn = (p, idLabel) => [p.name || '________________', p.relation, p.cnic ? `holding ${idLabel} No. ${p.cnic}` : '', p.address ? `resident of ${p.address}` : ''].filter(Boolean).join(', ');
const partyUr = (p, idLabel) => [p.name || '________', p.relation, p.cnic ? `شناختی کارڈ نمبر ${p.cnic}` : '', p.address ? `ساکن ${p.address}` : ''].filter(Boolean).join(' ، ').replace('شناختی کارڈ', idLabel === 'CNIC' ? 'شناختی کارڈ' : idLabel);

/** The agreement as blocks of text: { title, intro[], clauses[], sub[] (lettered list after a clause), closing, parties[], witnesses[] }. */
export function agreementText(a, lang) {
  const d = a.data, r = regionInfo();
  const id = r.idLabel;
  const extra = d.extra_clauses ? d.extra_clauses.split('\n') : [];
  const stampEn = r.pk ? 'E-stamp' : 'Stamp duty / registration ref.';
  if (d.kind === 'rent') {
    const months = monthsBetween(d.start_date, d.end_date);
    const monthly = d.frequency === 'monthly';
    const holder = d.deposit_holder === 'agency' && d.agency_name ? d.agency_name : null;
    const depMonths = d.rent && d.deposit && d.deposit % d.rent === 0 ? d.deposit / d.rent : 0;
    if (lang === 'ur') {
      const clauses = [
        `مالک مکان نے ${d.property} (جسے آگے "مکان" کہا گیا ہے) رہائشی استعمال کے لیے کرایہ دار کو کرایہ پر دیا ہے۔`,
        `اس معاہدہ کی مدت ${termUr(months)} ہے جو ${dmy(d.start_date)} سے ${dmy(d.end_date)} تک ہوگی۔ باہمی رضامندی سے معاہدہ کی تجدید ہو سکتی ہے${d.raise_percent ? ` جس پر کرایہ میں ہر سال ${d.raise_percent}% اضافہ ہوگا۔` : '۔'}`,
        monthly ? `ماہانہ کرایہ ${moneyText(d.rent)} ہوگا جو کرایہ دار ہر ماہ کی ${d.due_from} سے ${d.due_to} تاریخ تک پیشگی ادا کرے گا اور اس کی رسید حاصل کرے گا۔`
          : `کرایہ ${moneyText(d.rent)} فی ${FREQ_UR[d.frequency]} ہوگا جو کرایہ دار پیشگی ادا کرے گا اور اس کی رسید حاصل کرے گا۔`,
        d.deposit ? `کرایہ دار نے ${moneyText(d.deposit)}${depMonths ? ` (${depMonths} ماہ کا کرایہ)` : ''} بطور سیکیورٹی ادا کیے ہیں جو ${holder ? holder : 'مالک مکان'} کے پاس جمع رہیں گے۔ اس رقم پر کوئی منافع نہیں ہوگا اور نہ ہی یہ کرایہ میں ایڈجسٹ ہوگی؛ مکان خالی کرنے پر بقایا کرایہ، یوٹیلٹی بلوں اور کسی نقصان کی رقم منہا کر کے واپس کی جائے گی۔` : null,
        'بجلی، گیس، پانی اور دیگر یوٹیلٹی بل رہائش کی مدت کے دوران کرایہ دار ادا کرے گا اور مکان خالی کرتے وقت تمام بل کلیئر کر کے دے گا۔',
        'مسلسل دو ماہ کرایہ ادا نہ کرنے کی صورت میں مالک مکان، مکان خالی کروانے کا حق رکھتا ہے اور کرایہ دار مکان خالی کر کے قبضہ واپس کرنے کا پابند ہوگا۔',
        d.notice_months ? `معاہدہ ختم کرنے کے لیے دونوں فریقین میں سے جو بھی فریق چاہے، دوسرے فریق کو ${d.notice_months} ماہ پہلے تحریری نوٹس دے گا۔` : null,
        'کرایہ دار مکان آگے کرایہ پر نہیں دے گا، کسی اور کو قبضہ منتقل نہیں کرے گا، مالک مکان کی تحریری اجازت کے بغیر کوئی تعمیری تبدیلی نہیں کرے گا اور مکان کو کسی غیر قانونی یا غیر اخلاقی مقصد کے لیے استعمال نہیں کرے گا۔',
        'کرایہ دار مکان کو صاف ستھرا اور اچھی حالت میں رکھے گا اور معمول کی ٹوٹ پھوٹ کے علاوہ کسی بھی نقصان کا ذمہ دار ہوگا؛ بڑی مرمت مالک مکان کے ذمہ ہوگی۔',
        'معاہدہ ختم ہونے پر کرایہ دار مکان خالی کر کے چابیاں اور تمام فٹنگز اسی حالت میں واپس کرے گا جس حالت میں حاصل کی تھیں؛ رضامندی کے بغیر قیام جاری رکھنے سے نئی کرایہ داری قائم نہیں ہوگی۔',
        d.police_clause ? 'کرایہ دار مکان میں رہنے والے تمام افراد کے شناختی کارڈ کی نقول فراہم کرے گا اور قانون کے مطابق مقامی تھانہ میں کرایہ داری کا اندراج کروائے گا۔' : null,
        d.agency_name ? `یہ سودا ${d.agency_name} کے ذریعے طے پایا ہے${d.service_days ? `۔ مدت ختم ہونے پر تجدید کی صورت میں دونوں فریقین ${d.agency_name} کو ${d.service_days} دن کے کرایہ کے برابر سروس چارجز ادا کرنے کے پابند ہوں گے۔` : '۔'}` : null,
        ...extra,
      ].filter(Boolean);
      return {
        rtl: true, title: 'کرایہ نامہ', stamp: 'ای اسٹامپ',
        intro: [`یہ کرایہ نامہ آج مورخہ ${dmy(a.agreement_date)}${d.place ? ` بمقام ${d.place}` : ''} منجانب ${partyUr(d.owner, id)} (مالک مکان) اور ${partyUr(d.tenant, id)} (کرایہ دار) کے درمیان درج ذیل شرائط پر طے پایا:`],
        clauses, sub: [], closing: 'دونوں فریقین نے یہ معاہدہ پڑھ اور سمجھ کر اپنی آزاد مرضی سے، بغیر کسی دباؤ کے، گواہان کی موجودگی میں اپنے دستخط اور انگوٹھے ثبت کیے ہیں تاکہ سند رہے اور بوقت ضرورت کام آئے۔',
        parties: [['مالک مکان', d.owner], ['کرایہ دار', d.tenant]], witnessLabel: 'گواہ نمبر', idWord: id === 'CNIC' ? 'شناختی کارڈ' : id, thumb: 'انگوٹھا', through: 'بذریعہ',
      };
    }
    const clauses = [
      `The Owner lets out to the Tenant ${d.property} ("the premises") for residential use.`,
      `This agreement is for ${termEn(months)}, from ${dmy(d.start_date)} to ${dmy(d.end_date)}. It may be renewed by mutual consent${d.raise_percent ? `, and on renewal the rent will increase by ${d.raise_percent}% every year` : ''}.`,
      monthly ? `The rent is ${mw(d.rent)} per month, payable in advance between the ${ord(d.due_from)} and the ${ord(d.due_to)} of each month, against a receipt.`
        : `The rent is ${mw(d.rent)} per ${FREQ_EN[d.frequency]}, payable in advance, against a receipt.`,
      d.deposit ? `The Tenant has paid ${mw(d.deposit)}${depMonths ? `, equal to ${depMonths} month${depMonths === 1 ? "'s" : "s'"} rent,` : ''} as security, held by ${holder || 'the Owner'}. It carries no profit and cannot be adjusted against rent; it will be returned when the premises are vacated, after deducting any unpaid rent, utility bills and the cost of any damage.` : null,
      'The Tenant will pay the electricity, gas, water and other utility bills for the period of occupation, and will hand over the premises with all bills cleared.',
      'If the Tenant does not pay the rent for two consecutive months, the Owner may have the premises vacated, and the Tenant will hand back vacant possession.',
      d.notice_months ? `Either party may end this agreement by giving the other ${d.notice_months} month${d.notice_months === 1 ? "'s" : "s'"} notice in writing.` : null,
      'The Tenant will not sublet the premises or part with possession, will make no structural change without the Owner\'s written consent, and will not use the premises for any unlawful or immoral purpose.',
      'The Tenant will keep the premises clean and in good order and is responsible for any damage beyond normal wear and tear; major repairs are the Owner\'s responsibility.',
      'When this agreement ends the Tenant will hand back vacant possession, with keys, fittings and fixtures in the condition received. Staying on without the Owner\'s consent does not create a new tenancy.',
      d.police_clause ? `The Tenant will provide copies of the ${id}s of everyone living in the premises and will have this tenancy registered with the local police station, as the law requires.` : null,
      d.agency_name ? `This tenancy was arranged through ${d.agency_name}${d.service_days ? `. On renewal after the term, both parties will pay ${d.agency_name} a service charge equal to ${d.service_days} days' rent` : ''}.` : null,
      ...extra,
    ].filter(Boolean);
    return {
      rtl: false, title: 'TENANCY AGREEMENT', stamp: stampEn,
      intro: [`This Tenancy Agreement is made${d.place ? ` at ${d.place}` : ''} on ${dmy(a.agreement_date)} between ${partyEn(d.owner, id)} (the "Owner"), and ${partyEn(d.tenant, id)} (the "Tenant"), on the following terms:`],
      clauses, sub: [], closing: 'Both parties have read and understood this agreement and have signed it and put their thumb impressions of their own free will, without any pressure, in the presence of the witnesses below.',
      parties: [['OWNER', d.owner], ['TENANT', d.tenant]], witnessLabel: 'Witness', idWord: id, thumb: 'Thumb', through: 'Through',
    };
  }
  // ---- agreement to sell
  const mult = d.seller_default_multiple || 2;
  const penalty = Math.round((d.earnest || 0) * mult);
  const ass = SELLER_ASSURANCES.filter((x) => (d.assurances || []).includes(x.key));
  const earnestWord = r.pk ? 'earnest money (bayana)' : 'earnest money (deposit)';
  if (lang === 'ur') {
    const costs = d.costs_by === 'seller' ? 'ٹرانسفر فیس اور ٹیکس فریق اول ادا کرے گا۔' : d.costs_by === 'shared' ? 'ٹرانسفر فیس اور ٹیکس دونوں فریقین برابر ادا کریں گے۔' : 'ٹرانسفر فیس اور ٹیکس فریق دوم ادا کرے گا۔';
    const clauses = [
      `بقایا رقم ${moneyText(d.balance)} جائیداد کی منتقلی کے وقت${d.balance_due_date ? ` مورخہ ${dmy(d.balance_due_date)} سے پہلے` : ''} ادا کی جائے گی۔`,
      'فریق اول مقررہ مدت کے اندر جائیداد فریق دوم یا اس کے نامزد کردہ شخص کے نام منتقل کروانے کا ذمہ دار ہوگا۔',
      `اگر فریق دوم سودے سے پیچھے ہٹ جائے یا مقررہ مدت میں بقایا رقم ادا نہ کرے تو یہ سودا منسوخ تصور ہوگا اور بیعانہ کی رقم ${d.buyer_default === 'refund' ? 'واپس کر دی جائے گی' : 'ضبط ہو جائے گی'}۔`,
      `اگر فریق اول سودے سے انکار کرے یا جائیداد منتقل نہ کروائے تو فریق اول وصول شدہ بیعانہ کا ${multUr(mult)} یعنی ${moneyText(penalty)} فوری طور پر فریق دوم کو ادا کرے گا، اور فریق دوم کو یہ حق بھی ہوگا کہ وہ عدالت کے ذریعے فریق اول کے خرچ اور ذمہ داری پر یہ سودا مکمل کروائے۔`,
      'فریق دوم جائیداد اپنے نام یا اپنی مرضی کے کسی بھی دوسرے شخص کے نام منتقل کروانے کا حق رکھتا ہے۔',
      `جائیداد کے تمام سابقہ واجبات اور ذمہ داریاں فریق اول کے ذمہ ہوں گی؛ ${costs}`,
      ...(ass.length ? ['فریق اول فریق دوم کو یقین دہانی کرواتا ہے کہ:'] : []),
    ];
    return {
      rtl: true, title: 'اقرار نامہ بیع', stamp: 'ای اسٹامپ',
      intro: [
        `یہ اقرار نامہ بیع آج مورخہ ${dmy(a.agreement_date)}${d.place ? ` بمقام ${d.place}` : ''} منجانب ${partyUr(d.seller, id)} (فروخت کنندہ، فریق اول) اور ${partyUr(d.buyer, id)} (خریدار، فریق دوم) کے درمیان طے پایا۔ دونوں فریقین میں ان کے ورثاء، جانشین، قانونی نمائندے اور مختار شامل ہیں۔`,
        `فریق اول ${d.property}${d.title_reference ? ` ، بذریعہ ${d.title_reference}` : ''} کا مالک ہے (جسے آگے "جائیداد" کہا گیا ہے) جو ہر قسم کے بوجھ، رہن، قرض، دعویٰ اور تنازعہ سے پاک ہے۔ فریق اول نے یہ جائیداد اپنے تمام حقوق کے ساتھ ${moneyText(d.price)} کے عوض فریق دوم کو فروخت کرنے پر رضامندی ظاہر کی ہے اور گواہان کی موجودگی میں فریق دوم سے ${moneyText(d.earnest)} بطور بیعانہ وصول کر لیے ہیں۔`,
      ],
      clauses, sub: ass.map((x) => x.ur), extra,
      closing: 'دونوں فریقین نے اس معاہدہ کے تمام مندرجات اپنی سمجھ کی زبان میں سمجھ کر اپنی آزاد مرضی سے، بغیر کسی جبر یا دباؤ کے، پورے ہوش و حواس میں درج ذیل گواہان کی موجودگی میں دستخط کیے ہیں۔',
      parties: [['فروخت کنندہ ، فریق اول', d.seller], ['خریدار ، فریق دوم', d.buyer]], witnessLabel: 'گواہ نمبر', idWord: id === 'CNIC' ? 'شناختی کارڈ' : id, thumb: 'انگوٹھا', through: 'بذریعہ',
    };
  }
  const costs = d.costs_by === 'seller' ? 'the transfer fee and transferee taxes will be paid by the Seller' : d.costs_by === 'shared' ? 'the transfer fee and transferee taxes will be shared equally by both parties' : 'the transfer fee and transferee taxes will be paid by the Purchaser';
  const clauses = [
    `The remaining amount of ${mw(d.balance)} will be paid at the time of transfer of the said property${d.balance_due_date ? `, before ${dmy(d.balance_due_date)}` : ''}.`,
    'The Seller will be responsible for getting the said property transferred in favour of the Purchaser or their nominee within the above period.',
    `If the Purchaser backs out of this deal or fails to pay the remaining amount within the above period, this deal will be considered cancelled and the ${earnestWord} received will be ${d.buyer_default === 'refund' ? 'refunded' : 'forfeited'}.`,
    `If the Seller refuses this deal or fails to get the said property transferred in favour of the Purchaser or their nominee, the Seller will pay the Purchaser ${multEn(mult)} the ${earnestWord} received, that is ${mw(penalty)}, immediately; the Purchaser may also have this deal completed through a court of law at the risk and cost of the Seller.`,
    'The Purchaser is at liberty to have the said property transferred in their own favour or in favour of any other person they choose.',
    `All liabilities and prior dues of the said property, if any, will be paid by the Seller, and ${costs}.`,
    ...(ass.length ? ['The Seller hereby assures the Purchaser that:'] : []),
  ];
  return {
    rtl: false, title: 'AGREEMENT TO SELL', stamp: stampEn,
    intro: [
      `This Agreement to Sell is made${d.place ? ` at ${d.place}` : ''} on ${dmy(a.agreement_date)} between ${partyEn(d.seller, id)} (the "Seller" or First Party), and ${partyEn(d.buyer, id)} (the "Purchaser" or Second Party). Each expression includes their heirs, successors-in-interest, legal representatives and assigns.`,
      `WHEREAS the Seller owns ${d.property}${d.title_reference ? `, held under ${d.title_reference}` : ''} ("the said property"), free from all encumbrances, charges, mortgages, loans, claims and disputes; AND WHEREAS the Seller has agreed to sell the said property with all its rights for ${mw(d.price)}, and has received ${mw(d.earnest)} as ${earnestWord}${d.earnest_method ? ` ${d.earnest_method}` : ''} from the Purchaser in the presence of the witnesses below; it is agreed as follows:`,
    ],
    clauses, sub: ass.map((x) => x.en), extra,
    closing: 'IN WITNESS WHEREOF both parties have set their hands to this deed after understanding all its contents in a language they understand, of their free will, without any coercion or undue influence, and in full possession of their senses, on the date first mentioned above, in the presence of the witnesses below.',
    parties: [['SELLER (First Party)', d.seller], ['PURCHASER (Second Party)', d.buyer]], witnessLabel: 'Witness', idWord: id, thumb: 'Thumb', through: 'Through',
  };
}

// ------------------------------------------------------------------ PDF
const INK = '#111111', SOFT = '#555555', RULE = '#999999';
const M = 50, FOOT = 40, ESTAMP_TOP = 330;

function letterhead(doc, b) {
  const W = doc.page.width - M * 2;
  let y = 40;
  if (b.logo) { try { doc.image(b.logo, M, y, { fit: [80, 56] }); } catch { /* unsupported image */ } }
  const tx = b.logo ? M + 92 : M;
  doc.font('Helvetica-Bold').fontSize(15).fillColor(INK).text(b.name, tx, y + 2, { width: W - (tx - M) });
  const contact = [b.address, [b.phone, b.email, b.website].filter(Boolean).join('  |  ')].filter(Boolean).join('\n');
  if (contact) doc.font('Helvetica').fontSize(8.5).fillColor(SOFT).text(contact, tx, doc.y + 2, { width: W - (tx - M) });
  y = Math.max(doc.y, y + (b.logo ? 56 : 30)) + 8;
  doc.moveTo(M, y).lineTo(M + W, y).lineWidth(1.2).strokeColor(INK).stroke();
  return y + 16;
}

/** Paragraph writer that handles both scripts and starts a new page when needed. */
function writer(doc, rtl) {
  const W = doc.page.width - M * 2;
  const bottom = () => doc.page.height - M - FOOT;
  const state = { y: doc.y };
  const page = () => { doc.addPage(); state.y = M; };
  const ensure = (h) => { if (state.y + h > bottom()) page(); };
  const para = (text, { size = 10.5, indent = 0, prefix = '', bold = false, gap = 6, align = 'justify' } = {}) => {
    if (!rtl) {
      doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(size).fillColor(INK);
      const w = W - indent - (prefix ? 22 : 0);
      const h = doc.heightOfString(text, { width: w, lineGap: 2.5 });
      if (h < bottom() - M) ensure(Math.min(h, size * 3));
      if (prefix) doc.text(prefix, M + indent, state.y, { width: 22, lineBreak: false });
      doc.text(text, M + indent + (prefix ? 22 : 0), state.y, { width: w, lineGap: 2.5, align });
      state.y = doc.y + gap;
      return;
    }
    const width = W - indent - (prefix ? 24 : 0);
    // the Naskh font has no brackets, quotes or colon: drop them from Urdu words (English words keep theirs)
    const words = String(text).split(/\s+/).filter(Boolean).map((x) => (hasArabic(x) ? x.replace(/[()"“”:]/g, '') : x)).filter(Boolean);
    const lines = []; let line = '';
    for (const wd of words) { const t = line ? `${line} ${wd}` : wd; if (line && urWidth(doc, t, size) > width) { lines.push(line); line = wd; } else line = t; }
    if (line) lines.push(line);
    const lh = size * 1.95;
    lines.forEach((ln, i) => {
      ensure(lh);
      if (i === 0 && prefix) doc.font('Helvetica').fontSize(size * 0.92).fillColor(INK).text(prefix, M + W - indent - 22, state.y + size * 0.35, { width: 22, align: 'right', lineBreak: false });
      urLine(doc, ln, M + W - indent - (prefix ? 24 : 0), state.y, { size, bold });
      state.y += lh;
    });
    state.y += gap;
  };
  return { state, para, ensure, page, W, bottom };
}

function signatures(doc, w, t, a, rtl) {
  const d = a.data;
  const W = w.W, colW = (W - 24) / 2;
  const box = (x, y, label, p) => {
    const lw = colW - 70;
    if (rtl) {
      urLine(doc, label, x + colW, y, { size: 10.5, bold: true });
      doc.moveTo(x + 70, y + 46).lineTo(x + colW, y + 46).lineWidth(0.6).strokeColor(INK).stroke();
      doc.font('Helvetica-Bold').fontSize(9.5).fillColor(INK).text(p.name || '', x + 70, y + 50, { width: lw, align: 'right' });
      if (p.cnic) doc.font('Helvetica').fontSize(8.5).fillColor(SOFT).text(`${p.cnic}`, x + 70, doc.y + 1, { width: lw, align: 'right' });
      doc.rect(x, y + 4, 56, 62).lineWidth(0.5).strokeColor(RULE).stroke();
      urLine(doc, t.thumb, x + 28 + urWidth(doc, t.thumb, 8) / 2, y + 68, { size: 8, color: SOFT });
    } else {
      doc.font('Helvetica-Bold').fontSize(9.5).fillColor(INK).text(label, x, y, { width: lw });
      doc.moveTo(x, y + 46).lineTo(x + lw, y + 46).lineWidth(0.6).strokeColor(INK).stroke();
      doc.font('Helvetica-Bold').fontSize(9.5).fillColor(INK).text(p.name || '', x, y + 50, { width: lw });
      if (p.cnic) doc.font('Helvetica').fontSize(8.5).fillColor(SOFT).text(`${t.idWord} No. ${p.cnic}`, x, doc.y + 1, { width: lw });
      doc.rect(x + colW - 56, y + 4, 56, 62).lineWidth(0.5).strokeColor(RULE).stroke();
      doc.font('Helvetica').fontSize(7.5).fillColor(SOFT).text(t.thumb, x + colW - 56, y + 68, { width: 56, align: 'center' });
    }
  };
  const rowH = 96;
  w.ensure(rowH * 2 + (d.agency_name ? 84 : 20));
  let y = w.state.y + 8;
  const xs = rtl ? [M + colW + 24, M] : [M, M + colW + 24];
  t.parties.forEach(([label, p], i) => box(xs[i], y, label, p || {}));
  y += rowH;
  const ws = d.witnesses?.length ? d.witnesses : [{}, {}];
  for (let i = 0; i < ws.length; i += 2) {
    if (y + rowH > w.bottom()) { w.page(); y = w.state.y; }
    ws.slice(i, i + 2).forEach((p, j) => box(xs[j], y, `${t.witnessLabel} ${i + j + 1}`, p || {}));
    y += rowH;
  }
  if (d.agency_name) {
    if (y + 70 > w.bottom()) { w.page(); y = w.state.y; }
    const text = `${d.agency_name}${d.agent_name ? ` (${d.agent_name})` : ''}`;
    if (rtl) {
      urLine(doc, t.through, M + W, y + 6, { size: 10 });
      doc.font('Helvetica-Bold').fontSize(10).fillColor(INK).text(text, M, y + 30, { width: W - 110, align: 'right' });
      doc.circle(M + 46, y + 30, 34).lineWidth(0.6).dash(3, { space: 3 }).strokeColor(RULE).stroke().undash();
    } else {
      doc.font('Helvetica').fontSize(9.5).fillColor(SOFT).text(`${t.through}:`, M, y + 10);
      doc.font('Helvetica-Bold').fontSize(10).fillColor(INK).text(text, M + 52, y + 10, { width: W - 160 });
      doc.circle(M + W - 46, y + 30, 34).lineWidth(0.6).dash(3, { space: 3 }).strokeColor(RULE).stroke().undash();
      doc.font('Helvetica').fontSize(7.5).fillColor(SOFT).text('Agency stamp', M + W - 80, y + 26, { width: 68, align: 'center' });
    }
    y += 74;
  }
  w.state.y = y;
}

function stampLine(doc, w, t, a, rtl) {
  const e = a.data.estamp || {};
  if (!e.no && !e.psid) return;
  const parts = rtl
    ? [e.no && `نمبر ${e.no}`, e.psid && `PSID ${e.psid}`, e.amount !== '' && e.amount != null && moneyText(e.amount), e.issue_date && `اجراء ${dmy(e.issue_date)}`, e.valid_until && `میعاد ${dmy(e.valid_until)}`]
    : [e.no && `No. ${e.no}`, e.psid && `PSID ${e.psid}`, e.amount !== '' && e.amount != null && moneyText(e.amount), e.issue_date && `issued ${dmy(e.issue_date)}`, e.valid_until && `valid until ${dmy(e.valid_until)}`];
  const text = `${t.stamp}: ${parts.filter(Boolean).join(rtl ? ' ، ' : ' · ')}`;
  w.para(text, { size: 8.5, gap: 8, align: rtl ? 'right' : 'center' });
}

function renderLang(doc, a, lang, b) {
  const t = agreementText(a, lang);
  const rtl = t.rtl;
  doc.addPage();
  const first = a.data.layout === 'estamp' ? ESTAMP_TOP : letterhead(doc, b);
  if (a.data.layout === 'estamp') {
    doc.font('Helvetica').fontSize(7.5).fillColor('#bbbbbb').text('(space for the e-stamp)', M, ESTAMP_TOP - 24, { width: doc.page.width - M * 2, align: 'center' });
  }
  doc.y = first;
  const w = writer(doc, rtl);
  w.state.y = first;
  // title
  if (rtl) { const tw = urWidth(doc, t.title, 18); urLine(doc, t.title, M + w.W / 2 + tw / 2, w.state.y - 4, { size: 18, bold: true }); w.state.y += 40; }
  else { doc.font('Helvetica-Bold').fontSize(16).fillColor(INK).text(t.title, M, w.state.y, { width: w.W, align: 'center', underline: true }); w.state.y = doc.y + 8; }
  stampLine(doc, w, t, a, rtl);
  t.intro.forEach((p) => w.para(p, { size: rtl ? 11.5 : 10.5, gap: 8 }));
  t.clauses.forEach((c, i) => w.para(c, { size: rtl ? 11.5 : 10.5, prefix: `${i + 1}.` }));
  const letters = 'abcdefghijklmnopqrstuvwxyz';
  (t.sub || []).forEach((s, i) => w.para(s, { size: rtl ? 11 : 10, indent: 22, prefix: `${letters[i]})`, gap: 4 }));
  if (t.extra?.length) t.extra.forEach((c, i) => w.para(c, { size: rtl ? 11.5 : 10.5, prefix: `${t.clauses.length + i + 1}.` }));
  w.state.y += 4;
  w.para(t.closing, { size: rtl ? 11 : 10, gap: 10 });
  signatures(doc, w, t, a, rtl);
}

/** The agreement as one A4 PDF: English, Urdu, or English followed by Urdu. Draft and cancelled copies are marked. */
export function sendAgreementPdf(res, a, langParam) {
  if (a.data.external) throw bad('This agreement was made outside the system; open its scan in Documents');
  const b = brand();
  const langs = langParam && LANGS.includes(langParam) ? langParam : a.data.lang || 'en';
  const list = langs === 'both' ? ['en', 'ur'] : [langs];
  if (!regionInfo().pk && list.includes('ur')) throw bad('Urdu agreements are for Pakistan workspaces');
  const doc = new PDFDocument({ size: 'A4', margins: { top: M, bottom: M + FOOT, left: M, right: M }, autoFirstPage: false, bufferPages: true, info: { Title: `${a.data.kind === 'rent' ? 'Tenancy agreement' : 'Agreement to sell'} ${a.agreement_no}`, Author: b.name } });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${`${a.data.kind === 'rent' ? 'tenancy-agreement' : 'agreement-to-sell'}-${a.agreement_no}${list.length === 1 ? `-${list[0]}` : ''}`.replace(/[^\w.\- ]/g, '_')}.pdf"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  doc.pipe(res);
  for (const l of list) renderLang(doc, a, l, b);
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    doc.page.margins.bottom = 0;
    const W = doc.page.width - M * 2, fy = doc.page.height - M - 8;
    doc.moveTo(M, fy - 4).lineTo(M + W, fy - 4).lineWidth(0.4).strokeColor(RULE).stroke();
    doc.font('Helvetica').fontSize(7).fillColor(SOFT).text(`${a.agreement_no} · page ${i - range.start + 1} of ${range.count}   ·   Signature of both parties: ____________   ____________`, M, fy, { width: W, align: 'center', lineBreak: false });
    if (a.status !== 'signed') {
      doc.save(); doc.rotate(-32, { origin: [doc.page.width / 2, doc.page.height / 2] });
      doc.fillOpacity(a.status === 'cancelled' ? 0.1 : 0.05).fillColor(a.status === 'cancelled' ? '#dc2626' : INK).font('Helvetica-Bold').fontSize(a.status === 'cancelled' ? 110 : 90)
        .text(a.status === 'cancelled' ? 'CANCELLED' : 'DRAFT', 0, doc.page.height / 2 - 50, { width: doc.page.width, align: 'center', lineBreak: false });
      doc.restore();
    }
  }
  doc.end();
}

// ------------------------------------------------------------------ alerts
/**
 * Each workspace, every 30 minutes (each alert once): an unsigned agreement whose e-stamp lapses in 3 or 1 days or today;
 * and a Pakistani lease whose tenant police registration is still pending 3, 10 and 30 days after it started.
 */
export function runAgreementTick() {
  if (!get("SELECT 1 FROM sqlite_master WHERE type='table' AND name='agreements'")) return { alerts: 0 };
  let alerts = 0;
  for (const a of all("SELECT a.*, COALESCE(l.agent_id, d.agent_id) agent_id FROM agreements a LEFT JOIN leases l ON l.id=a.lease_id LEFT JOIN deals d ON d.id=a.deal_id WHERE a.status='draft' AND a.estamp_valid_until IS NOT NULL")) {
    const days = daysUntil(a.estamp_valid_until);
    if (![3, 1, 0].includes(days)) continue;
    const title = days ? `E-stamp lapses in ${days} day${days === 1 ? '' : 's'}` : 'E-stamp lapses today';
    const link = a.kind === 'rent' ? `/rentals/leases/${a.lease_id}` : `/sales/deals/${a.deal_id}`;
    const body = `${a.agreement_no} (${a.estamp_no || 'e-stamp'}) is not signed yet. Get it signed by ${a.estamp_valid_until}, or buy a new e-stamp.`;
    const dedupe = `estamp-${a.id}-${a.estamp_valid_until}-${days}`;
    if (a.agent_id) notify([a.agent_id], 'overdue', title, body, link, { dedupe: `${dedupe}-agent` });
    notifyPerm(a.kind === 'rent' ? 'payments' : 'sales', 'view', 'overdue', title, body, link, { dedupe });
    alerts++;
  }
  if (regionInfo().pk && get("SELECT 1 FROM sqlite_master WHERE type='table' AND name='leases'")) {
    for (const l of all("SELECT l.id, l.lease_no, l.start_date, l.agent_id, c.full_name renter FROM leases l JOIN contacts c ON c.id=l.contact_id WHERE l.status='active' AND l.police_status='pending'")) {
      const since = -daysUntil(l.start_date);
      if (![3, 10, 30].includes(since)) continue;
      const title = 'Police registration pending';
      const body = `${l.renter} (${l.lease_no}) moved in ${since} days ago and the tenancy is not registered with the police yet.`;
      const dedupe = `police-${l.id}-${since}`;
      if (l.agent_id) notify([l.agent_id], 'overdue', title, body, `/rentals/leases/${l.id}`, { dedupe: `${dedupe}-agent` });
      notifyPerm('payments', 'view', 'overdue', title, body, `/rentals/leases/${l.id}`, { dedupe });
      alerts++;
    }
  }
  return { alerts };
}

export { leaseTitle };
