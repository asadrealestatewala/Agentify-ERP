// Delete requests (v1.168): someone who may not delete a linked record asks the workspace Super Admin, who approves
// (the record and what is linked to it are deleted, see services/deleteLinks.js) or rejects with a reason.
export const DELETE_REQUEST_SCHEMA = `
CREATE TABLE IF NOT EXISTS delete_requests(
  id INTEGER PRIMARY KEY, kind TEXT NOT NULL, entity_id INTEGER NOT NULL, label TEXT NOT NULL, path TEXT, reason TEXT, linked TEXT,
  status TEXT NOT NULL DEFAULT 'pending', requested_by INTEGER, requested_by_name TEXT, requested_at TEXT NOT NULL,
  decided_by INTEGER, decided_by_name TEXT, decided_at TEXT, decision_note TEXT);
CREATE INDEX IF NOT EXISTS idx_delreq_status ON delete_requests(status, requested_at);
CREATE INDEX IF NOT EXISTS idx_delreq_entity ON delete_requests(kind, entity_id);`;
