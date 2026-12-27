// "Do it for me" in Ask: the small set of setup tasks Ask may OFFER to fill in. Ask never saves anything by itself: it proposes the
// values, the person checks or edits them on a card in the chat and presses Save. The card then calls the same API the normal screen
// uses, with the person's own login, so the usual permission checks, duplicate checks and audit log all apply.
// Only add actions that are safe to undo and that a new workspace needs during setup. Field keys must match the API body.
export const ASK_ACTIONS = {
  business_details: {
    label: 'Save your business details', perm: ['settings', 'edit'], method: 'put', url: '/api/settings/system', done: '/settings',
    about: 'Company name, phone, email and address shown on receipts, statements and emails (Settings).',
    fields: [
      { key: 'company_name', label: 'Company name', required: true, max: 120 },
      { key: 'company_phone', label: 'Phone', max: 40 },
      { key: 'company_email', label: 'Email', type: 'email', max: 120 },
      { key: 'company_address', label: 'Address', max: 300 },
    ],
  },
  add_lead: {
    label: 'Add a lead', perm: ['crm', 'create'], method: 'post', url: '/api/contacts', done: (r) => (r?.id ? `/contacts/${r.id}` : '/contacts'),
    about: 'A new lead or client in Contacts, with at least a phone number or email.',
    fields: [
      { key: 'full_name', label: 'Full name', required: true, max: 120 },
      { key: 'phone', label: 'Phone', max: 40 },
      { key: 'email', label: 'Email', type: 'email', max: 120 },
      { key: 'city', label: 'City', max: 80 },
      { key: 'lead_source', label: 'Where the lead came from', max: 80 },
    ],
  },
  add_lease: {
    label: 'Create a lease (rental agreement)', perm: ['payments', 'create'], method: 'post', url: '/api/rentals/leases', done: '/rentals',
    about: 'A lease for a tenant renting a property: rent, how often it is due, start date and deposit. Rent is then raised automatically each period and the tenant can be reminded (Rentals > New lease). Needs the tenant phone or email, and a property from inventory or a typed house/unit.',
    oneOf: [['property_id', 'unit'], ['renter_phone', 'renter_email']],
    fields: [
      { key: 'renter_name', label: 'Tenant name', required: true, max: 120 },
      { key: 'renter_phone', label: 'Tenant phone', max: 30 },
      { key: 'renter_email', label: 'Tenant email', type: 'email', max: 160 },
      { key: 'property_id', label: 'Property (from your inventory)', type: 'property' },
      { key: 'unit', label: 'House, flat or unit (if not in your inventory)', max: 80 },
      { key: 'rent', label: 'Rent amount', type: 'number', required: true },
      { key: 'frequency', label: 'Rent is due', type: 'select', options: [['monthly', 'Monthly'], ['quarterly', 'Quarterly'], ['half_yearly', 'Every 6 months'], ['yearly', 'Yearly']], required: true, default: 'monthly' },
      { key: 'start_date', label: 'Start date', type: 'date', required: true },
      { key: 'end_date', label: 'End date', type: 'date' },
      { key: 'deposit', label: 'Security deposit', type: 'number' },
    ],
  },
  add_followup: {
    label: 'Add a follow-up task', perm: ['crm', 'create'], method: 'post', url: '/api/tasks', done: '/tasks',
    about: 'A to-do with a due date in Tasks (for example "Call new leads").',
    fields: [
      { key: 'title', label: 'Task', required: true, max: 200 },
      { key: 'due_date', label: 'Due date', type: 'date' },
    ],
  },
  add_property: {
    label: 'Add a property', perm: ['properties', 'create'], method: 'post', url: '/api/properties', done: (r) => (r?.id ? `/properties/${r.id}` : '/properties'), screen: '/properties/new',
    about: 'A property or plot in Inventory with its title, purpose, city, size and price. Photos, project and the rest are added on the full form afterwards (Inventory > Add property).',
    fields: [
      { key: 'title', label: 'Title', required: true, max: 160 },
      { key: 'purpose', label: 'Purpose', type: 'select', options: [['Sell', 'For sale'], ['Rent', 'For rent']], required: true, default: 'Sell' },
      { key: 'city', label: 'City', max: 80 },
      { key: 'location', label: 'Area or address', max: 200 },
      { key: 'area_size', label: 'Size (in your usual unit)', type: 'number' },
      { key: 'total_price', label: 'Price', type: 'number' },
    ],
  },
  book_visit: {
    label: 'Book a visit', perm: ['crm', 'edit'], method: 'post', url: '/api/appointments', done: '/appointments', screen: '/appointments',
    about: 'A property viewing, site visit, meeting or call in Appointments, at a date and time in the workspace time zone.',
    fields: [
      { key: 'title', label: 'What is it', required: true, max: 160 },
      { key: 'kind', label: 'Type', type: 'select', options: [['viewing', 'Property viewing'], ['site_visit', 'Site visit'], ['meeting', 'Meeting'], ['call', 'Call']], required: true, default: 'viewing' },
      { key: 'starts_at', label: 'Date and time', type: 'datetime', required: true },
      { key: 'property_id', label: 'Property (optional)', type: 'property' },
      { key: 'location', label: 'Where', max: 200 },
      { key: 'notes', label: 'Notes', max: 500 },
    ],
  },
  record_rent_payment: {
    label: 'Record a rent payment', perm: ['payments', 'create'], method: 'post', url: (v) => `/api/rentals/leases/${v.lease_id}/payments`, done: '/rentals', screen: '/rentals',
    about: 'Rent received from a tenant against one of their leases. A receipt is made and the tenant ledger updated. Bank, online and wallet payments need the transaction ID and bank; cheques need the cheque number and bank.',
    fields: [
      { key: 'lease_id', label: 'Lease', type: 'lease', required: true },
      { key: 'amount', label: 'Amount received', type: 'number', required: true },
      { key: 'method', label: 'Paid by', type: 'select', options: [['Cash', 'Cash'], ['Bank Transfer', 'Bank transfer'], ['Online Transfer', 'Online transfer'], ['JazzCash', 'JazzCash'], ['Easypaisa', 'Easypaisa'], ['Interac e-Transfer', 'Interac e-Transfer'], ['Cheque', 'Cheque'], ['Other', 'Other']], required: true, default: 'Cash' },
      { key: 'paid_date', label: 'Date received', type: 'date' },
      { key: 'txn_id', label: 'Transaction ID', max: 80, when: (v) => !['Cash', 'Cheque', 'Other'].includes(v.method) },
      { key: 'bank', label: 'Bank or channel', max: 80, when: (v) => !['Cash', 'Other'].includes(v.method) },
      { key: 'cheque_no', label: 'Cheque number', max: 40, when: (v) => v.method === 'Cheque' },
    ],
  },
  send_rent_reminder: {
    label: 'Send a rent reminder', perm: ['payments', 'create'], method: 'post', url: (v) => `/api/rentals/leases/${v.lease_id}/remind`, done: '/rentals', screen: '/rentals',
    about: 'Sends the tenant of one lease a reminder of what they owe, by email (or WhatsApp when the workspace has a WhatsApp rent template). It is sent only when the person presses Send on the card.',
    submit: 'Send',
    fields: [
      { key: 'lease_id', label: 'Lease', type: 'lease', required: true },
      { key: 'channel', label: 'Send by', type: 'select', options: [['email', 'Email'], ['whatsapp', 'WhatsApp']], required: true, default: 'email' },
    ],
  },
  book_training: {
    label: 'Book training with Agentify', perm: ['settings', 'edit'], method: 'post', url: '/api/billing/bookings', done: '/book-training', screen: '/book-training',
    about: 'Books a session with the Agentify team (training, a demo, setup help or an issue) at a free time. Online sessions on Google Meet are FREE: no invoice and nothing to pay, the team confirms the time and sends the Google Meet link by email and WhatsApp. An onsite visit at the office is charged (priced for the workspace own city, offices in Pakistan only): an invoice is made at once and the time is held for 24 hours until the payment screenshot is uploaded on Book training; Pro plans get the first onsite visit free.',
    submit: 'Book',
    fields: [
      { key: 'kind', label: 'Session', type: 'select', options: [['online', 'Online session on Google Meet (free)'], ['onsite', 'Onsite visit at our office (paid)']], required: true, default: 'online' },
      { key: 'topic', label: 'What is it for', type: 'select', options: [['training', 'Training'], ['demo', 'Demo'], ['support', 'Support or an issue'], ['setup', 'Setup help']], required: true, default: 'training' },
      { key: 'starts_at', label: 'Free time', type: 'slot', required: true },
      { key: 'phone', label: 'Mobile for WhatsApp', required: true, max: 30 },
      { key: 'notes', label: 'Anything we should prepare', max: 500 },
    ],
  },
  invite_user: {
    label: 'Invite a team member', perm: ['settings', 'create'], method: 'post', url: '/api/settings/invites', done: '/settings/users',
    about: 'Sends a login invitation to a colleague with the role you choose (Settings > Users).',
    fields: [
      { key: 'name', label: 'Name', max: 120 },
      { key: 'email', label: 'Email', type: 'email', required: true, max: 120 },
      { key: 'role_id', label: 'Role', type: 'role', required: true },
    ],
  },
};

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const STAMP = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}$/;

/** Starting values for a card: a field's default unless the AI gave a value. */
export const startValues = (key, values) => ({ ...Object.fromEntries((ASK_ACTIONS[key]?.fields || []).filter((f) => f.default != null).map((f) => [f.key, f.default])), ...values });

/** Actions this person may use. `can(module, action)` is the same check the API applies. */
export const actionsFor = (can) => Object.entries(ASK_ACTIONS).filter(([, a]) => can(...a.perm)).map(([key, a]) => ({ key, ...a }));

/**
 * Clean an action an AI proposed: known key, allowed for this person, only the listed fields, plain short text. Returns
 * { key, values } or null. Values that do not fit (a bad email or date) are dropped, so the person types them on the card.
 */
export function cleanAction(raw, can) {
  const a = raw && typeof raw === 'object' ? ASK_ACTIONS[raw.key] : null;
  if (!a || !can(...a.perm)) return null;
  const src = raw.values && typeof raw.values === 'object' ? raw.values : {};
  const values = {};
  for (const f of a.fields) {
    const v = src[f.key];
    if (v == null || typeof v === 'object') continue;
    if (f.type === 'slot') continue; // the person picks a free time on the card
    if (f.type === 'role' || f.type === 'property' || f.type === 'lease') { if (Number.isInteger(Number(v)) && Number(v) > 0) values[f.key] = Number(v); continue; }
    if (f.type === 'number') { const n = Number(String(v).replace(/[,\s]/g, '')); if (Number.isFinite(n) && n > 0) values[f.key] = Math.round(n); continue; }
    if (f.type === 'select') { if (f.options.some(([k]) => k === v)) values[f.key] = v; continue; }
    const t = String(v).replace(/\s+/g, ' ').trim().slice(0, f.max || 200);
    if (!t || (f.type === 'email' && !EMAIL.test(t)) || (f.type === 'date' && !DATE.test(t)) || (f.type === 'datetime' && !STAMP.test(t))) continue;
    if (f.type === 'datetime') { values[f.key] = t.replace(' ', 'T'); continue; }
    values[f.key] = t;
  }
  return { key: raw.key, values };
}

/** The actions in words for the AI: key, what it does, and its fields. */
export const actionsText = (list) => list.map((a) => `- ${a.key}: ${a.label}. ${a.about} Fields: ${a.fields.map((f) => `${f.key}${f.required ? ' (required)' : ''}${f.type === 'role' ? ' (leave empty, the person picks it)' : f.type === 'property' ? ' (a property id from a Workspace record, else leave empty)' : f.type === 'lease' ? ' (a lease id from a Workspace record, else leave empty; the person picks it)' : f.type === 'slot' ? ' (leave empty, the person picks a free time)' : f.type === 'datetime' ? ' (YYYY-MM-DDTHH:MM)' : f.type === 'number' ? ' (a plain number)' : f.type === 'select' ? ` (one of: ${f.options.map(([k]) => k).join(', ')})` : f.type === 'date' ? ' (YYYY-MM-DD)' : ''}`).join(', ')}.`).join('\n');

/**
 * The order quick actions are offered in, by role, so each person sees the three they use most first (the rest sit under More).
 * Matched on words in the role name; the first matching row wins. Only actions the person may do are ever shown.
 */
const ROLE_ORDER = [
  [/rent|propert(y|ies) manager|leasing|tenan/i, ['record_rent_payment', 'send_rent_reminder', 'add_lease', 'import_sheet', 'add_property']],
  [/account|financ|cashier|billing/i, ['record_rent_payment', 'send_rent_reminder', 'import_sheet', 'add_lease']],
  [/agent|sales|dealer|telesales|marketing/i, ['add_lead', 'book_visit', 'add_followup', 'add_property', 'import_sheet']],
  [/inventory|listing/i, ['add_property', 'import_sheet', 'book_visit']],
  [/\bhr\b|human/i, ['invite_user', 'add_followup']],
];
const DEFAULT_ORDER = ['add_lead', 'add_property', 'record_rent_payment', 'book_visit', 'add_lease', 'send_rent_reminder', 'add_followup', 'import_sheet', 'invite_user', 'book_training', 'business_details'];

/** Action keys in the order this role should see them. `keys` are the ones this person may use. */
export function orderForRole(role, keys) {
  const pref = ROLE_ORDER.find(([re]) => re.test(String(role || '')))?.[1] || [];
  const order = [...pref, ...DEFAULT_ORDER];
  const rank = (k) => { const i = order.indexOf(k); return i < 0 ? order.length : i; };
  return [...keys].sort((a, b) => rank(a) - rank(b));
}

/** Clean the action keys an AI offered as buttons: known, allowed, no repeats, at most six. */
export const cleanOffers = (raw, can) => (Array.isArray(raw) ? [...new Set(raw.map(String))] : []).filter((k) => ASK_ACTIONS[k] && can(...ASK_ACTIONS[k].perm)).slice(0, 6);
