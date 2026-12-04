// Brokerage deals (v1.171): a refundable token when a property is reserved, bayana (earnest money, token included) once the
// deal is confirmed, then the closed sale where only the agency's commission (and any charges it keeps) is income and the
// property value is owed to the seller. See services/deals.js.
export const DEAL_SCHEMA = `
CREATE TABLE IF NOT EXISTS deals(
  id INTEGER PRIMARY KEY, deal_no TEXT UNIQUE NOT NULL, property_id INTEGER NOT NULL REFERENCES properties(id),
  contact_id INTEGER NOT NULL REFERENCES contacts(id), seller_contact_id INTEGER REFERENCES contacts(id), agent_id INTEGER REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'token', agreed_price INTEGER NOT NULL DEFAULT 0, token_until TEXT, notes TEXT,
  sale_id INTEGER, property_value INTEGER NOT NULL DEFAULT 0, commission_buyer INTEGER NOT NULL DEFAULT 0, commission_seller INTEGER NOT NULL DEFAULT 0,
  charges TEXT NOT NULL DEFAULT '[]', gross_payable INTEGER NOT NULL DEFAULT 0, confirmed_at TEXT, closed_at TEXT,
  cancelled_at TEXT, cancel_reason TEXT, created_by INTEGER, created_at TEXT NOT NULL, updated_at TEXT);
CREATE INDEX IF NOT EXISTS idx_deals_property ON deals(property_id);
CREATE INDEX IF NOT EXISTS idx_deals_contact ON deals(contact_id);
CREATE INDEX IF NOT EXISTS idx_deals_seller ON deals(seller_contact_id);
CREATE TABLE IF NOT EXISTS deal_entries(
  id INTEGER PRIMARY KEY, entry_no TEXT UNIQUE NOT NULL, deal_id INTEGER NOT NULL REFERENCES deals(id), kind TEXT NOT NULL,
  date TEXT NOT NULL, amount INTEGER NOT NULL, account_id INTEGER, method TEXT, reference_no TEXT, txn_id TEXT, bank TEXT, cheque_no TEXT,
  charge TEXT, notes TEXT, journal_id INTEGER, status TEXT NOT NULL DEFAULT 'valid', reverse_reason TEXT, reversed_by INTEGER, reversed_at TEXT,
  created_by INTEGER, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_deal_entries_deal ON deal_entries(deal_id);
`;
