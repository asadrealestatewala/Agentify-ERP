// Recurring bills & due reminders (v1.173): bills the workspace PAYS on a schedule (internet, utilities, SIM packages,
// groceries, salaries...). One row per bill in recurring_bills; one row per due date in recurring_bill_dues, created when
// the due date comes into the reminder window. See services/recurringBills.js.
export const BILL_SCHEMA = `
CREATE TABLE IF NOT EXISTS recurring_bills(
  id INTEGER PRIMARY KEY, bill_no TEXT UNIQUE NOT NULL, name TEXT NOT NULL, category TEXT, kind TEXT NOT NULL DEFAULT 'bill',
  vendor_id INTEGER REFERENCES vendors(id), payee TEXT, expense_account_id INTEGER REFERENCES accounts(id), project_id INTEGER REFERENCES projects(id),
  amount INTEGER NOT NULL DEFAULT 0, amount_varies INTEGER NOT NULL DEFAULT 0,
  frequency TEXT NOT NULL DEFAULT 'monthly', interval_n INTEGER NOT NULL DEFAULT 1, due_day INTEGER NOT NULL DEFAULT 1, due_month INTEGER,
  start_date TEXT NOT NULL, end_date TEXT, max_times INTEGER,
  remind_days INTEGER NOT NULL DEFAULT 3, notify_team INTEGER NOT NULL DEFAULT 1, notify_user_ids TEXT NOT NULL DEFAULT '[]',
  auto_voucher INTEGER NOT NULL DEFAULT 0, paid_from_account_id INTEGER REFERENCES accounts(id), payment_method TEXT,
  salary_period TEXT NOT NULL DEFAULT 'previous', active INTEGER NOT NULL DEFAULT 1, notes TEXT,
  created_by INTEGER, created_at TEXT NOT NULL, updated_at TEXT);
CREATE TABLE IF NOT EXISTS recurring_bill_dues(
  id INTEGER PRIMARY KEY, bill_id INTEGER NOT NULL REFERENCES recurring_bills(id) ON DELETE CASCADE, due_date TEXT NOT NULL,
  amount INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'due', voucher_id INTEGER REFERENCES expense_vouchers(id),
  paid_at TEXT, paid_by INTEGER, note TEXT, created_at TEXT NOT NULL,
  UNIQUE(bill_id, due_date));
CREATE INDEX IF NOT EXISTS idx_bill_dues_status ON recurring_bill_dues(status, due_date);
`;
