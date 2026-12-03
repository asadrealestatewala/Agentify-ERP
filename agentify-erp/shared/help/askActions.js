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
    if (f.type === 'role' || f.type === 'property') { if (Number.isInteger(Number(v)) && Number(v) > 0) values[f.key] = Number(v); continue; }
    if (f.type === 'number') { const n = Number(String(v).replace(/[,\s]/g, '')); if (Number.isFinite(n) && n > 0) values[f.key] = Math.round(n); continue; }
    if (f.type === 'select') { if (f.options.some(([k]) => k === v)) values[f.key] = v; continue; }
    const t = String(v).replace(/\s+/g, ' ').trim().slice(0, f.max || 200);
    if (!t || (f.type === 'email' && !EMAIL.test(t)) || (f.type === 'date' && !DATE.test(t))) continue;
    values[f.key] = t;
  }
  return { key: raw.key, values };
}

/** The actions in words for the AI: key, what it does, and its fields. */
export const actionsText = (list) => list.map((a) => `- ${a.key}: ${a.label}. ${a.about} Fields: ${a.fields.map((f) => `${f.key}${f.required ? ' (required)' : ''}${f.type === 'role' ? ' (leave empty, the person picks it)' : f.type === 'property' ? ' (a property id from a Workspace record, else leave empty)' : f.type === 'number' ? ' (a plain number)' : f.type === 'select' ? ` (one of: ${f.options.map(([k]) => k).join(', ')})` : f.type === 'date' ? ' (YYYY-MM-DD)' : ''}`).join(', ')}.`).join('\n');
