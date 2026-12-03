// Tenant-database tables for e-mail consent and suppression. They live in the workspace's own database so one workspace's
// preferences can never change another's. (Queue, usage ledger and sender domains are control-plane tables: services/tenantEmail.js.)
export const EMAIL_SCHEMA = `
-- who must not be mailed. scope 'marketing' = promotional mail only (unsubscribed, complained); 'all' = any tenant mail (hard bounce)
CREATE TABLE IF NOT EXISTS email_suppressions(
  id INTEGER PRIMARY KEY, email_lc TEXT NOT NULL, scope TEXT NOT NULL CHECK(scope IN ('marketing','all')), reason TEXT NOT NULL, source TEXT, detail TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')), removed_at TEXT, removed_by INTEGER);
CREATE UNIQUE INDEX IF NOT EXISTS idx_email_supp_live ON email_suppressions(email_lc, scope) WHERE removed_at IS NULL;
-- consent evidence, append-only: the latest row per address and purpose decides
CREATE TABLE IF NOT EXISTS email_consents(
  id INTEGER PRIMARY KEY, email_lc TEXT NOT NULL, contact_id INTEGER, purpose TEXT NOT NULL DEFAULT 'marketing', channel TEXT NOT NULL DEFAULT 'email',
  status TEXT NOT NULL CHECK(status IN ('granted','withdrawn')), source TEXT NOT NULL, policy_version TEXT, text TEXT, sender_id INTEGER, actor_id INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE INDEX IF NOT EXISTS idx_email_consent ON email_consents(email_lc, purpose, id);
-- activation checklist: a step is recorded the first time real data shows it done, and stays done
CREATE TABLE IF NOT EXISTS activation_progress(step TEXT PRIMARY KEY, completed_at TEXT NOT NULL DEFAULT (datetime('now')), source TEXT);
-- email conversations (v1.158): one thread per contact conversation; outgoing rows point at the platform queue row that sent them
CREATE TABLE IF NOT EXISTS email_threads(
  id INTEGER PRIMARY KEY, contact_id INTEGER, contact_email TEXT NOT NULL, subject TEXT, assigned_to INTEGER, sender_id INTEGER,
  status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','closed')), unread INTEGER NOT NULL DEFAULT 0,
  last_message_at TEXT, last_direction TEXT, last_preview TEXT, created_by INTEGER, created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE INDEX IF NOT EXISTS idx_email_threads_last ON email_threads(last_message_at);
CREATE INDEX IF NOT EXISTS idx_email_threads_contact ON email_threads(contact_id);
CREATE TABLE IF NOT EXISTS email_messages(
  id INTEGER PRIMARY KEY, thread_id INTEGER NOT NULL, direction TEXT NOT NULL CHECK(direction IN ('in','out')), user_id INTEGER, queue_id INTEGER,
  provider_email_id TEXT, message_id_header TEXT, from_addr TEXT, to_addr TEXT, subject TEXT, body TEXT, quoted TEXT, flag TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE INDEX IF NOT EXISTS idx_email_msg_thread ON email_messages(thread_id, id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_email_msg_provider ON email_messages(provider_email_id) WHERE provider_email_id IS NOT NULL;
`;
