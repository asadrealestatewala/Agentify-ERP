// Ask: attach an Excel or CSV sheet and have it added to the right place.
// 1. The sheet is read here (first sheet with data). 2. Claude looks at the column headers and the SHAPE of a few sample values (names and
// numbers are masked, so no client details leave for this step) and says what kind of data it is and which column is which field. Without
// Claude, or if it fails, the usual column names are matched instead. 3. Every row is checked with the same rules as the normal screens and
// shown as a preview with its problems. 4. Nothing is saved until the person presses Import; the import then re-reads the file, checks the
// person's permission again and saves only the rows without problems, with their own login, through the same code the normal import uses.
import { all, get } from '../db.js';
import { hasPerm } from '../rbac.js';
import { bad, forbidden } from '../util.js';
import { audit } from '../audit.js';
import { currentTenant } from '../context.js';
import { currentRegion } from '../regions/runtime.js';
import { claudeAskReady, claudeMessage } from './anthropicGateway.js';
import { readGrid, matchColumns, rowsFrom, RENT_FIELDS, planImport, commitImport, parseDate } from './rentRegister.js';
import { checkContactRow, importContacts } from '../routes/crm.js';
import { checkPropertyRow, createProperty } from '../routes/properties.js';

export const MAX_ROWS = 1000;
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const txt = (v, n = 160) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v ?? '')).replace(/\s+/g, ' ').trim().slice(0, n);
/** An amount as typed in the sheet, stored in the currency's smallest unit (as every money column is). */
const money = (v) => {
  const n = typeof v === 'number' ? v : Number(String(v ?? '').replace(/[^0-9.-]/g, ''));
  if (!Number.isFinite(n) || n <= 0) return null;
  const sc = currentRegion().money?.scale;
  return sc ? Math.round(n * 10 ** sc) : Math.round(n);
};
const number = (v) => { const n = typeof v === 'number' ? v : Number(String(v ?? '').replace(/[^0-9.-]/g, '')); return Number.isFinite(n) && n > 0 ? n : null; };

/**
 * What a sheet can become. fields: [key, label, usual header names (normalised), description for Claude]. The order of `fields` is the
 * order names are matched in (so "Owner phone" is never taken for the owner's name). perm: the permission the normal import needs.
 */
const RENT_LABELS = {
  tenant: ['Tenant name', 'name of the tenant (renter)'], rent: ['Monthly rent', 'rent amount per month'], address: ['Property / address', 'the rented house, flat, shop or address'],
  owner: ['Owner name', 'name of the property owner (landlord)'], owner_phone: ['Owner phone', 'owner mobile number'], phone: ['Tenant phone', 'tenant mobile number'],
  cnic: ['Tenant CNIC', 'tenant national ID'], email: ['Tenant email', 'tenant email'], due: ['Due date', 'date the rent is due'], rent_month: ['Rent month', 'the month the rent is for'],
  start: ['Start date', 'agreement or lease start date'], expiry: ['Agreement expiry', 'agreement end or expiry date'], raise_month: ['Raise month', 'month the yearly rent increase applies'],
  raise_pct: ['Raise %', 'yearly increase percent'], status: ['Collection status', 'received / pending / paid'], transfer: ['Where the rent went', 'account it was received in, or paid directly to owner'],
  balance: ['Balance owed', 'arrears or opening balance'], deposit: ['Security deposit', 'security deposit'], additional: ['Additional payment', 'extra paid to the owner'],
  deduction: ['Deduction from owner', 'amount deducted from owner'], remarks: ['Remarks', 'notes'],
};
export const TARGETS = {
  rent: {
    label: 'Rent register (tenants and leases)', perm: ['payments', 'create'], required: ['tenant', 'rent', 'address'], main: 'tenant', where: 'Rentals > Rent Register', path: '/rentals/register',
    fields: RENT_FIELDS.map(([k, names]) => [k, RENT_LABELS[k]?.[0] || k, names, RENT_LABELS[k]?.[1] || k]),
  },
  contacts: {
    label: 'Leads and contacts', perm: ['crm', 'create'], required: ['full_name'], main: 'full_name', where: 'CRM > Contacts', path: '/contacts',
    fields: [
      ['father_name', 'Father / husband name', ['fathername', 'fatherhusbandname', 'husbandname', 'sonof', 'wifeof'], 'father or husband name'],
      ['first_name', 'First name', ['firstname', 'givenname'], 'first name only'],
      ['last_name', 'Last name', ['lastname', 'surname', 'familyname'], 'last name only'],
      ['full_name', 'Name', ['fullname', 'clientname', 'customername', 'leadname', 'contactname', 'name', 'client', 'customer'], 'the person\'s full name'],
      ['alt_phone', 'Other phone', ['altphone', 'alternatephone', 'phone2', 'otherphone', 'landline'], 'second phone number'],
      ['whatsapp', 'WhatsApp', ['whatsapp', 'whatsappno'], 'WhatsApp number'],
      ['phone', 'Phone', ['phone', 'mobile', 'cell', 'contactno', 'contact', 'phoneno', 'mobileno', 'number'], 'main phone number'],
      ['email', 'Email', ['email', 'emailaddress'], 'email address'],
      ['cnic', 'CNIC / ID', ['cnic', 'nic', 'idcard', 'nationalid', 'emiratesid'], 'national ID number'],
      ['company', 'Company', ['company', 'organisation', 'organization', 'business'], 'company name'],
      ['lead_source', 'Lead source', ['leadsource', 'source', 'channel', 'platform'], 'where the lead came from (Facebook, Zameen, walk-in...)'],
      ['lead_type', 'Lead type', ['leadtype', 'type', 'category'], 'buyer / seller / investor / tenant'],
      ['budget', 'Budget', ['budget', 'pricerange', 'range'], 'budget amount'],
      ['property_type', 'Property type wanted', ['propertytype', 'requirement', 'interest', 'lookingfor'], 'what they want: house, plot, flat...'],
      ['pref_location', 'Preferred location', ['preferredlocation', 'preflocation', 'location', 'society', 'project'], 'area or society they want'],
      ['followup_date', 'Follow-up date', ['followupdate', 'followup', 'nextfollowup', 'nextcall'], 'next follow-up date'],
      ['priority', 'Priority', ['priority', 'hotcold', 'temperature'], 'hot / warm / cold'],
      ['city', 'City', ['city', 'town'], 'city'],
      ['area', 'Area', ['area', 'sector', 'block'], 'area or sector'],
      ['address', 'Address', ['address', 'homeaddress', 'residence'], 'postal address'],
    ],
  },
  properties: {
    label: 'Properties (inventory)', perm: ['properties', 'create'], required: ['title'], main: 'title', where: 'Properties > Draft Properties (new ones are drafts until you publish them)', path: '/properties/draft',
    fields: [
      ['registration_no', 'Registration no.', ['registrationno', 'regno', 'registration'], 'registration number'],
      ['file_no', 'File no.', ['fileno', 'filenumber', 'file'], 'file number'],
      ['plot_no', 'Plot / unit no.', ['plotno', 'plotnumber', 'plot', 'unitno', 'houseno', 'flatno', 'shopno'], 'plot, house, flat or shop number'],
      ['project', 'Project', ['projectname', 'project', 'society', 'scheme'], 'project or housing society name'],
      ['block', 'Block', ['block', 'phase'], 'block or phase'],
      ['sector', 'Sector', ['sector', 'street'], 'sector or street'],
      ['property_type', 'Property type', ['propertytype', 'type', 'category'], 'house, plot, flat, shop, office...'],
      ['purpose', 'Sell or rent', ['purpose', 'saleorrent', 'sellorrent', 'forsale'], 'for sale or for rent'],
      ['area_size', 'Size', ['areasize', 'size', 'area', 'landarea', 'covered'], 'size as a number'],
      ['unit', 'Size unit', ['unit', 'sizeunit', 'areaunit', 'uom'], 'marla, kanal, sq ft, sq yd...'],
      ['total_price', 'Price', ['totalprice', 'demand', 'price', 'amount', 'value', 'rent'], 'total price or demand'],
      ['discount', 'Discount', ['discount'], 'discount amount'],
      ['city', 'City', ['city'], 'city'],
      ['location', 'Location', ['location', 'areaname', 'locality'], 'locality or area name'],
      ['address', 'Address', ['address'], 'full address'],
      ['title', 'Title', ['title', 'propertytitle', 'propertyname', 'listing', 'description', 'name'], 'short name of the property; if no such column, leave it out and one is made from type, plot and project'],
      ['short_desc', 'Description', ['details', 'remarks', 'notes', 'shortdesc'], 'description or remarks'],
    ],
  },
};
const fieldKeys = (type) => TARGETS[type].fields.map((f) => f[0]);
const labelOf = (type, field) => TARGETS[type].fields.find((f) => f[0] === field)?.[1] || field;
export const allowedTypes = (user) => Object.keys(TARGETS).filter((k) => hasPerm(user, ...TARGETS[k].perm));

/** The header row: among the first 15 rows, the one with the most text cells (at least two). */
export function findHeaderRow(grid) {
  let best = -1, score = 1;
  grid.slice(0, 15).forEach((r, i) => {
    const sc = r.filter((v) => typeof v === 'string' && /[a-z]/i.test(v) && v.trim().length <= 60).length;
    if (sc > score) { best = i; score = sc; }
  });
  return best;
}

/** By the usual names: the type whose required fields are found and that matches the most columns. */
export function ruleMapping(grid, types) {
  const hi = findHeaderRow(grid);
  if (hi < 0) return null;
  let pick = null;
  for (const type of types) {
    const map = matchColumns(grid[hi], TARGETS[type].fields.map((f) => [f[0], f[2]]));
    const req = TARGETS[type].required.filter((f) => f in map).length;
    // a contact sheet with first + last name columns has no single name column
    const okContacts = type === 'contacts' && ('first_name' in map || 'last_name' in map);
    const score = (req === TARGETS[type].required.length || okContacts ? 100 : 0) + Object.keys(map).length;
    if (!pick || score > pick.score) pick = { type, header_row: hi, map, score };
  }
  return pick;
}

// Common words in sheets that say nothing about a person: kept as they are so Claude can tell a status or month column. Everything else is masked.
const KEEP = new Set(['received', 'receive', 'paid', 'pending', 'unpaid', 'partial', 'due', 'overdue', 'yes', 'no', 'cash', 'bank', 'cheque', 'online', 'direct', 'directly', 'transferred', 'owner', 'tenant',
  'house', 'flat', 'apartment', 'shop', 'plot', 'office', 'portion', 'upper', 'ground', 'lower', 'basement', 'floor', 'marla', 'kanal', 'sqft', 'sq', 'ft', 'yd', 'sell', 'sale', 'rent', 'residential', 'commercial',
  'hot', 'warm', 'cold', 'facebook', 'zameen', 'walkin', 'walk-in', 'referral', 'website', 'whatsapp', 'instagram', 'active', 'inactive', 'buyer', 'seller', 'investor', 'new', 'contacted', 'lost', 'won',
  'january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december', 'jan', 'feb', 'mar', 'apr', 'jun', 'jul', 'aug', 'sep', 'sept', 'oct', 'nov', 'dec', 'total']);
/** The shape of a value without its content: "Ali Khan" -> "Aaa Aaaa", "0300-1234567" -> "9999-9999999", emails -> "x@x.x". */
export function maskValue(v) {
  if (v instanceof Date) return 'DATE';
  if (typeof v === 'number') return Number.isInteger(v) ? '9'.repeat(Math.min(String(Math.abs(v)).length, 12)) : '9.9';
  const s = String(v ?? '').trim().slice(0, 40);
  if (!s) return '';
  if (/^\S+@\S+\.\S+$/.test(s)) return 'x@x.x';
  return s.split(/(\s+|[-/.,:()])/).map((w) => (KEEP.has(w.toLowerCase()) ? w : w.replace(/[A-Z]/g, 'A').replace(/[a-z]/g, 'a').replace(/\d/g, '9').replace(/[^\sAa9\-/.,:()%]/g, 'a'))).join('');
}

/** Ask Claude what the sheet is and which column is which field. Returns { type, header_row, map } or throws. */
async function claudeMapping(grid, types, note, user) {
  // rows up to the likely header row are shown as written (titles and column names); data rows below it only by their shape
  const h0 = findHeaderRow(grid), lastPlain = h0 >= 0 ? h0 : 2;
  const plain = (v) => typeof v === 'string' && /[a-z]/i.test(v) && v.length <= 60 && !/\d{5,}|@/.test(v) && v.trim().split(/\s+/).length <= 6;
  const top = grid.slice(0, 12).map((r, i) => `row ${i}: ${r.slice(0, 30).map((v, c) => `[${c}] ${i <= lastPlain && plain(v) ? v : maskValue(v)}`).join(' | ')}`).join('\n');
  const targets = types.map((t) => `${t} (${TARGETS[t].label}); needs ${TARGETS[t].required.join(', ')}; fields: ${TARGETS[t].fields.map((f) => `${f[0]} = ${f[3]}`).join('; ')}`).join('\n');
  const system = 'You map spreadsheet columns to database fields for a real estate ERP. Values that are not headers are masked to their shape (A = letter, 9 = digit). Reply with one JSON object only.';
  const content = `The person attached a sheet${note ? ` and wrote: "${String(note).slice(0, 200)}"` : ''}.\n\nFIRST ROWS:\n${top}\n\nPOSSIBLE TYPES:\n${targets}\n\nReply: {"type": "<one of: ${types.join(', ')}> or null if none fits", "header_row": <row number of the header>, "columns": {"<column number>": "<field key>"}}. Map a column only when you are fairly sure; each field at most once; leave columns out that fit no field.`;
  const { text } = await claudeMessage({ feature: 'ask_assistant', purpose: 'ask_sheet', kind: 'ask', system, messages: [{ role: 'user', content }], maxTokens: 800, effort: 'low', tenantId: currentTenant()?.id ?? null, userId: user.id, timeout: 40_000 });
  const d = JSON.parse(String(text).match(/\{[\s\S]*\}/)?.[0] || 'null');
  if (!d || !types.includes(d.type)) return { type: null };
  const hi = Number(d.header_row);
  if (!Number.isInteger(hi) || hi < 0 || hi >= Math.min(grid.length, 12)) throw new Error('bad header row');
  return { type: d.type, header_row: hi, map: cleanMap(d.type, invert(d.columns), grid[hi].length) };
}
const invert = (cols) => Object.fromEntries(Object.entries(cols || {}).map(([c, f]) => [f, Number(c)]));
/** Keep only known fields, real column numbers and one field per column. */
export function cleanMap(type, map, width) {
  const keys = fieldKeys(type), out = {}, used = new Set();
  for (const [f, c] of Object.entries(map || {})) {
    const col = Number(c);
    if (!keys.includes(f) || !Number.isInteger(col) || col < 0 || col >= Math.max(width, 1) || used.has(col)) continue;
    out[f] = col; used.add(col);
  }
  return out;
}

// ---------------------------------------------------------------- per-type row checks (preview) and saving (import)
function contactRow(raw) {
  const d = {};
  for (const k of fieldKeys('contacts')) if (raw[k] !== undefined && txt(raw[k]) !== '') d[k] = raw[k];
  const out = {};
  for (const [k, v] of Object.entries(d)) {
    if (k === 'budget') { const m = money(v); if (m) out.budget = m; continue; }
    if (k === 'followup_date') { const dt = parseDate(v, { endOfMonth: false }); if (dt) out.followup_date = dt; continue; }
    if (k === 'email') { out.email = txt(v, 160).toLowerCase(); continue; }
    if (['phone', 'alt_phone', 'whatsapp'].includes(k)) { out[k] = txt(typeof v === 'number' ? `0${v}` : v, 30).replace(/^00?(?=3\d{9}$)/, '0'); continue; }
    out[k] = txt(v, k === 'address' ? 300 : 120);
  }
  if (!out.full_name && (out.first_name || out.last_name)) out.full_name = `${out.first_name || ''} ${out.last_name || ''}`.trim();
  return out;
}
const PURPOSE = (v) => (/rent|lease|let/i.test(String(v)) ? 'Rent' : /sale|sell/i.test(String(v)) ? 'Sell' : undefined);
function propertyRow(raw) {
  const out = {}, notes = [];
  for (const k of fieldKeys('properties')) {
    const v = raw[k];
    if (v === undefined || txt(v) === '') continue;
    if (k === 'total_price' || k === 'discount') { const m = money(v); if (m) out[k] = m; else notes.push(`${labelOf('properties', k)} "${txt(v, 30)}" is not an amount`); continue; }
    if (k === 'area_size') { const n = number(v); if (n) out.area_size = n; else notes.push(`Size "${txt(v, 30)}" is not a number`); continue; }
    if (k === 'purpose') { const p = PURPOSE(v); if (p) out.purpose = p; continue; }
    if (k === 'project') {
      const name = txt(v, 120);
      const p = get('SELECT id FROM projects WHERE lower(name)=lower(?) OR lower(code)=lower(?)', name, name) || get('SELECT id FROM projects WHERE lower(name) LIKE lower(?) ORDER BY id LIMIT 1', `%${name}%`);
      if (p) out.project_id = p.id; else out._project_missing = name;
      continue;
    }
    out[k] = txt(v, k === 'short_desc' || k === 'address' ? 500 : 120);
  }
  if (!out.title) out.title = [out.property_type, out.plot_no && `No. ${out.plot_no}`, out.block && `Block ${out.block}`, out._project_missing || (out.project_id && get('SELECT name FROM projects WHERE id=?', out.project_id)?.name), out.location].filter(Boolean).join(', ').slice(0, 120);
  if (out.discount && !out.total_price) delete out.discount;
  return { out, notes };
}

const shown = (raw) => Object.fromEntries(Object.entries(raw).map(([f, v]) => [f, txt(v, 80)]));

/** Check every row without saving. Returns rows with problems and notes, in sheet order. */
export function planRows(type, rows, req, opts = {}) {
  if (type === 'rent') {
    return planImport({ rows }, { account_id: opts.account_id, month: opts.month }).map((p, i) => ({ line: p.line, values: shown(rows[i].raw), problems: p.problems, notes: p.notes, ok: p.ok, _plan: p }));
  }
  if (type === 'contacts') {
    const seen = new Set();
    return rows.map((r) => {
      const d = contactRow(r.raw), problems = [];
      const why = checkContactRow(d, req);
      if (why) problems.push(why);
      const key = d.phone || d.email;
      if (key && seen.has(key)) problems.push('Same phone or email as an earlier row'); else if (key) seen.add(key);
      return { line: r.line, values: shown(r.raw), problems, notes: [], ok: !problems.length, _row: d };
    });
  }
  const seen = new Set();
  return rows.map((r) => {
    const { out, notes } = propertyRow(r.raw), problems = [];
    if (out._project_missing) problems.push(`Project "${out._project_missing}" is not in Projects yet. Add it first, or clear the project column.`);
    else { const why = checkPropertyRow(out); if (why) problems.push(why); }
    const key = out.project_id && out.plot_no ? `${out.project_id}|${out.block || ''}|${out.plot_no}` : null;
    if (key && seen.has(key)) problems.push('Same plot as an earlier row'); else if (key) seen.add(key);
    return { line: r.line, values: shown(r.raw), problems, notes, ok: !problems.length, _row: out };
  });
}

/** Read the file and work out (or take) the type and the column mapping. */
export async function readAndMap(file, user, { type = null, header_row = null, columns = null, note = '', useClaude = true } = {}) {
  if (!file) throw bad('Attach an Excel (.xlsx) or CSV file');
  if (/\.xls$/i.test(file.originalname)) throw bad('This is an old Excel file (.xls). Open it in Excel and save it as .xlsx, then attach it again.');
  const grid = await readGrid(file.buffer, file.originalname);
  if (grid.length < 2) throw bad('The sheet is empty. It needs a header row and at least one row of data.');
  const types = allowedTypes(user);
  if (!types.length) throw forbidden('Your role cannot add leads, properties or rent records. Ask your administrator.');
  let m = null, by = 'rules', notes = [];
  if (type) { // the person chose (or the import confirms) the type and the columns
    if (!TARGETS[type]) throw bad('Unknown sheet type');
    if (!types.includes(type)) throw forbidden(`Your role cannot add ${TARGETS[type].label.toLowerCase()}.`);
    if (columns) {
      const hi = Number(header_row);
      if (!Number.isInteger(hi) || hi < 0 || hi >= grid.length) throw bad('The header row is not in this sheet');
      m = { type, header_row: hi, map: cleanMap(type, columns, grid[hi].length) };
      by = 'confirmed';
    } else {
      const hi = findHeaderRow(grid);
      m = { type, header_row: hi, map: hi >= 0 ? matchColumns(grid[hi], TARGETS[type].fields.map((f) => [f[0], f[2]])) : {} };
    }
  } else {
    if (useClaude && claudeAskReady()) {
      try { const c = await claudeMapping(grid, types, note, user); if (c.type) { m = c; by = 'claude'; } } catch (e) { notes.push('The AI could not read the column names this time, so they were matched by their usual names. Check the columns below.'); console.warn(`[ask-sheet] Claude mapping failed: ${String(e.message || e).slice(0, 200)}`); }
    }
    if (!m) m = ruleMapping(grid, types);
    if (!m || m.header_row < 0) throw bad('I could not find the column headers in this sheet. Put the column names in the first row and attach it again.');
  }
  if (by === 'claude') { // a field Claude missed but the usual names find is added
    const extra = matchColumns(grid[m.header_row], TARGETS[m.type].fields.map((f) => [f[0], f[2]]));
    const used = new Set(Object.values(m.map));
    for (const [f, c] of Object.entries(extra)) if (!(f in m.map) && !used.has(c)) { m.map[f] = c; used.add(c); }
  }
  const t = TARGETS[m.type];
  const missing = t.required.filter((f) => !(f in m.map) && !(m.type === 'contacts' && f === 'full_name' && ('first_name' in m.map || 'last_name' in m.map)) && !(m.type === 'properties' && f === 'title'));
  const rows = rowsFrom(grid, m.header_row, m.map, m.type === 'rent' && m.map.tenant !== undefined ? 'tenant' : null);
  if (rows.length > MAX_ROWS) throw bad(`This sheet has ${rows.length} rows. Import up to ${MAX_ROWS.toLocaleString('en')} rows at a time: split the sheet and attach each part.`);
  return { grid, ...m, by, notes, missing, rows, types };
}

/** Preview: what each row will become, with its problems. Nothing is saved. */
export async function previewSheet(file, req, opts = {}) {
  const s = await readAndMap(file, req.user, opts);
  const t = TARGETS[s.type];
  const plan = s.missing.length ? [] : planRows(s.type, s.rows, req, opts);
  const headers = s.grid[s.header_row].map((h, i) => ({ col: i, header: txt(h, 60) || `Column ${i + 1}` }));
  const out = {
    type: s.type, type_label: t.label, where: t.where, path: t.path, header_row: s.header_row, mapped_by: s.by, notes: s.notes,
    headers, columns: Object.fromEntries(Object.entries(s.map).map(([f, c]) => [c, f])),
    fields: t.fields.map((f) => ({ key: f[0], label: f[1], required: t.required.includes(f[0]) })),
    types: s.types.map((k) => ({ key: k, label: TARGETS[k].label })),
    missing: s.missing.map((f) => labelOf(s.type, f)),
    total: s.rows.length, ready: plan.filter((p) => p.ok).length, with_problems: plan.filter((p) => !p.ok).length,
    // problem rows first, then the rest, at most 200 in the preview
    rows: [...plan.filter((p) => !p.ok), ...plan.filter((p) => p.ok)].slice(0, 200).map(({ _plan, _row, ...p }) => p),
  };
  if (s.type === 'rent') out.accounts = all("SELECT id, name FROM accounts WHERE subtype IN ('cash','bank','online','custody') AND active=1 ORDER BY name");
  return out;
}

/** Import: re-read the file with the confirmed type and columns, check every row again and save the rows without problems. */
export async function importSheet(file, req, opts = {}) {
  if (!opts.type || !opts.columns) throw bad('Preview the sheet first');
  const s = await readAndMap(file, req.user, { ...opts, useClaude: false });
  if (s.missing.length) throw bad(`Choose a column for: ${s.missing.map((f) => labelOf(s.type, f)).join(', ')}`);
  const plan = planRows(s.type, s.rows, req, opts);
  let res;
  if (s.type === 'rent') {
    const r = commitImport(plan.map((p) => p._plan), req, { add_account_id: Number(opts.account_id) || null });
    res = { created: r.created, skipped: r.skipped, errors: r.results.filter((x) => !x.ok).slice(0, 20).map((x) => `Row ${x.line}: ${x.error}`) };
  } else if (s.type === 'contacts') {
    const good = plan.filter((p) => p.ok);
    const r = good.length ? importContacts(good.map((p) => p._row), req) : { created: 0, skipped: 0, errors: [] };
    res = { created: r.created, skipped: r.skipped + plan.length - good.length, errors: [...plan.filter((p) => !p.ok).map((p) => `Row ${p.line}: ${p.problems.join('; ')}`), ...r.errors].slice(0, 20) };
  } else {
    let created = 0; const errors = [];
    for (const p of plan) {
      if (!p.ok) { errors.push(`Row ${p.line}: ${p.problems.join('; ')}`); continue; }
      try { createProperty(p._row, req); created += 1; } catch (e) { errors.push(`Row ${p.line}: ${e.message}`); }
    }
    res = { created, skipped: plan.length - created, errors: errors.slice(0, 20) };
  }
  audit(req, 'Imported a sheet through Ask', s.type, null, `${file.originalname?.slice(0, 80)}: ${res.created} created, ${res.skipped} skipped`);
  return { ...res, type: s.type, type_label: TARGETS[s.type].label, where: TARGETS[s.type].where, path: TARGETS[s.type].path };
}
