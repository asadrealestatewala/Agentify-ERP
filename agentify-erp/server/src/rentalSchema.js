// Rent collection (v1.142; rent register, owner accounts and yearly raises v1.151): leases, rent charges, rent payments and the follow-up log. See services/rentals.js.
// Additive tables in each workspace database. In this code base "tenant" means a workspace, so the people who rent are "renters"
// here; the screens call them tenants.
export const RENTAL_SCHEMA = `
CREATE TABLE IF NOT EXISTS leases(
  id INTEGER PRIMARY KEY, lease_no TEXT UNIQUE NOT NULL,
  contact_id INTEGER NOT NULL REFERENCES contacts(id), property_id INTEGER REFERENCES properties(id), unit TEXT,
  owner_contact_id INTEGER REFERENCES contacts(id), agent_id INTEGER REFERENCES users(id),
  rent INTEGER NOT NULL, frequency TEXT NOT NULL DEFAULT 'monthly', start_date TEXT NOT NULL, end_date TEXT,
  deposit INTEGER NOT NULL DEFAULT 0, late_fee INTEGER NOT NULL DEFAULT 0, grace_days INTEGER NOT NULL DEFAULT 5,
  collect_for TEXT NOT NULL DEFAULT 'agency', email_reminders INTEGER NOT NULL DEFAULT 1, whatsapp_reminders INTEGER NOT NULL DEFAULT 0, whatsapp_consent_at TEXT,
  status TEXT NOT NULL DEFAULT 'active', notes TEXT, end_reason TEXT, ended_at TEXT,
  created_by INTEGER, created_at TEXT NOT NULL, updated_at TEXT,
  due_day INTEGER, due_next_month INTEGER NOT NULL DEFAULT 0, raise_percent REAL NOT NULL DEFAULT 0, next_raise TEXT, agreement_expiry TEXT,
  mgmt_fee_pct REAL NOT NULL DEFAULT 0, commission_tenant INTEGER NOT NULL DEFAULT 0, commission_owner INTEGER NOT NULL DEFAULT 0,
  pay_route TEXT NOT NULL DEFAULT 'agency', default_account_id INTEGER,
  occupation TEXT, family_members TEXT, emergency_name TEXT, emergency_phone TEXT, unit_details TEXT,
  billing TEXT NOT NULL DEFAULT 'standard', auto_from TEXT);
CREATE INDEX IF NOT EXISTS idx_leases_contact ON leases(contact_id);
CREATE INDEX IF NOT EXISTS idx_leases_status ON leases(status);
CREATE TABLE IF NOT EXISTS rent_charges(
  id INTEGER PRIMARY KEY, lease_id INTEGER NOT NULL REFERENCES leases(id) ON DELETE CASCADE, kind TEXT NOT NULL,
  gen_key TEXT, period_start TEXT, period_end TEXT, due_date TEXT NOT NULL, amount INTEGER NOT NULL, paid INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending', note TEXT, waived_by INTEGER, waived_reason TEXT, created_by INTEGER, created_at TEXT NOT NULL,
  UNIQUE(lease_id, gen_key));
CREATE INDEX IF NOT EXISTS idx_rent_charges_lease ON rent_charges(lease_id, due_date);
CREATE INDEX IF NOT EXISTS idx_rent_charges_due ON rent_charges(status, due_date);
CREATE TABLE IF NOT EXISTS rent_payments(
  id INTEGER PRIMARY KEY, lease_id INTEGER NOT NULL REFERENCES leases(id), contact_id INTEGER NOT NULL REFERENCES contacts(id),
  amount INTEGER NOT NULL, method TEXT NOT NULL, txn_id TEXT, bank TEXT, cheque_no TEXT, paid_date TEXT NOT NULL, note TEXT, slip_path TEXT,
  charge_ids TEXT NOT NULL DEFAULT '[]', source TEXT NOT NULL DEFAULT 'staff', status TEXT NOT NULL DEFAULT 'pending',
  receipt_no TEXT UNIQUE, account_id INTEGER REFERENCES accounts(id), journal_id INTEGER, received_amount INTEGER, unapplied INTEGER NOT NULL DEFAULT 0,
  verified_channel TEXT, verified_ref TEXT, reject_reason TEXT, void_reason TEXT, checkout_id INTEGER,
  decided_by INTEGER, decided_at TEXT, created_by INTEGER, created_at TEXT NOT NULL, direct_to_owner INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS idx_rent_payments_lease ON rent_payments(lease_id);
CREATE INDEX IF NOT EXISTS idx_rent_payments_status ON rent_payments(status, id);
CREATE TABLE IF NOT EXISTS rent_allocations(
  id INTEGER PRIMARY KEY, payment_id INTEGER NOT NULL REFERENCES rent_payments(id), charge_id INTEGER NOT NULL REFERENCES rent_charges(id),
  amount INTEGER NOT NULL, journal_id INTEGER, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_rent_alloc_payment ON rent_allocations(payment_id);
CREATE INDEX IF NOT EXISTS idx_rent_alloc_charge ON rent_allocations(charge_id);
CREATE TABLE IF NOT EXISTS rent_followups(
  id INTEGER PRIMARY KEY, lease_id INTEGER NOT NULL REFERENCES leases(id) ON DELETE CASCADE, charge_id INTEGER, channel TEXT NOT NULL, kind TEXT NOT NULL,
  dedupe TEXT UNIQUE, status TEXT NOT NULL, detail TEXT, user_id INTEGER, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_rent_followups_lease ON rent_followups(lease_id, id);
CREATE TABLE IF NOT EXISTS owner_entries(
  id INTEGER PRIMARY KEY, owner_contact_id INTEGER NOT NULL REFERENCES contacts(id), lease_id INTEGER REFERENCES leases(id), month TEXT NOT NULL, date TEXT NOT NULL,
  kind TEXT NOT NULL, amount INTEGER NOT NULL, account_id INTEGER REFERENCES accounts(id), journal_id INTEGER, payment_id INTEGER, note TEXT,
  status TEXT NOT NULL DEFAULT 'active', void_reason TEXT, created_by INTEGER, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_owner_entries_owner ON owner_entries(owner_contact_id, month);
CREATE INDEX IF NOT EXISTS idx_owner_entries_payment ON owner_entries(payment_id);
-- custom rent plan (v1.166): the agency's own schedule for one lease; each row becomes a rent_charges row (gen_key plan:<id>) when it falls due
CREATE TABLE IF NOT EXISTS rent_plan_items(
  id INTEGER PRIMARY KEY, lease_id INTEGER NOT NULL REFERENCES leases(id) ON DELETE CASCADE, kind TEXT NOT NULL DEFAULT 'rent',
  due_date TEXT NOT NULL, period_start TEXT, period_end TEXT, amount INTEGER NOT NULL, label TEXT, charge_id INTEGER, created_by INTEGER, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_rent_plan_lease ON rent_plan_items(lease_id, due_date);
CREATE TABLE IF NOT EXISTS lease_raises(
  id INTEGER PRIMARY KEY, lease_id INTEGER NOT NULL REFERENCES leases(id) ON DELETE CASCADE, from_rent INTEGER NOT NULL, to_rent INTEGER NOT NULL,
  percent REAL NOT NULL, month TEXT NOT NULL, created_at TEXT NOT NULL);
`;
