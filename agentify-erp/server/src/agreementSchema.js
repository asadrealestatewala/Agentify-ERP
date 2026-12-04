// Written agreements (v1.178): a tenancy agreement for a lease, or an agreement to sell for a Token & Bayana deal.
// An agreement keeps a copy of everything it states (`data`, JSON) so a printed agreement never changes when a record is
// edited later; the e-stamp number and validity are columns so expiring stamps can be found. See services/agreements.js.
export const AGREEMENT_SCHEMA = `
CREATE TABLE IF NOT EXISTS agreements(
  id INTEGER PRIMARY KEY, agreement_no TEXT UNIQUE NOT NULL, kind TEXT NOT NULL, lease_id INTEGER REFERENCES leases(id), deal_id INTEGER REFERENCES deals(id),
  status TEXT NOT NULL DEFAULT 'draft', agreement_date TEXT NOT NULL, estamp_no TEXT, estamp_valid_until TEXT, data TEXT NOT NULL DEFAULT '{}',
  signed_at TEXT, signed_by INTEGER, signed_doc_id INTEGER, cancel_reason TEXT, cancelled_at TEXT,
  created_by INTEGER, created_at TEXT NOT NULL, updated_at TEXT);
CREATE INDEX IF NOT EXISTS idx_agreements_lease ON agreements(lease_id);
CREATE INDEX IF NOT EXISTS idx_agreements_deal ON agreements(deal_id);
CREATE INDEX IF NOT EXISTS idx_agreements_status ON agreements(status, estamp_valid_until);
`;
