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
  provider_email_id TEXT, message_id_header TEXT, from_addr TEXT, to_addr TEXT, subject TEXT, body TEXT, quoted TEXT, flag TEXT, send_at TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE INDEX IF NOT EXISTS idx_email_msg_thread ON email_messages(thread_id, id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_email_msg_provider ON email_messages(provider_email_id) WHERE provider_email_id IS NOT NULL;
-- v1.159: signatures, snippets, templates, campaigns
CREATE TABLE IF NOT EXISTS email_user_prefs(user_id INTEGER PRIMARY KEY, signature TEXT, add_signature INTEGER NOT NULL DEFAULT 1, updated_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS email_snippets(id INTEGER PRIMARY KEY, name TEXT NOT NULL, body TEXT NOT NULL, user_id INTEGER, created_by INTEGER, created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS email_templates(
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, subject TEXT, preheader TEXT, blocks TEXT NOT NULL DEFAULT '[]', settings TEXT NOT NULL DEFAULT '{}',
  created_by INTEGER, created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS email_campaigns(
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','scheduled','sending','sent','paused','cancelled')),
  sender_id INTEGER, subject TEXT, subject_b TEXT, preheader TEXT, blocks TEXT NOT NULL DEFAULT '[]', settings TEXT NOT NULL DEFAULT '{}', audience TEXT NOT NULL DEFAULT '{}',
  scheduled_at TEXT, pause_reason TEXT, created_by INTEGER, created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')), started_at TEXT, finished_at TEXT);
CREATE TABLE IF NOT EXISTS email_campaign_recipients(
  id INTEGER PRIMARY KEY, campaign_id INTEGER NOT NULL, contact_id INTEGER NOT NULL, email TEXT NOT NULL, variant TEXT NOT NULL DEFAULT 'a',
  state TEXT NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','queued','skipped')), skip_reason TEXT, queue_id INTEGER, send_after TEXT, UNIQUE(campaign_id, contact_id));
CREATE INDEX IF NOT EXISTS idx_ecr_state ON email_campaign_recipients(campaign_id, state);
`;
