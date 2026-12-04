// Delete requests (v1.168). Anyone who can edit or delete in an area, but is not the Super Admin, can ask for a
// record that is linked to other records to be deleted. The Super Admin gets a notification, opens Settings > Delete
// Requests, sees exactly what is linked and either approves (deleteLinks.forceDelete runs, with all its accounting
// safeguards) or rejects with a reason. The person who asked is told either way. Everything is audit-logged.
import { all, get, run } from '../db.js';
import { bad, forbidden, notFound, now } from '../util.js';
import { audit, notify } from '../audit.js';
import { hasPerm } from '../rbac.js';
import { inspect, forceDelete, kindOf, summary } from './deleteLinks.js';

const superAdmins = () => all("SELECT u.id FROM users u JOIN roles r ON r.id=u.role_id WHERE u.active=1 AND r.name='Super Admin'").map((u) => u.id);

export function createRequest(b, req) {
  const kind = String(b.kind || '');
  const k = kindOf(kind);
  if (req.user.isSuper) throw bad('As the Super Admin you can delete it yourself from the same window.');
  if (!hasPerm(req.user, k.module, 'delete') && !hasPerm(req.user, k.module, 'edit')) throw forbidden(`You need permission to edit ${k.noun === 'property' ? 'properties' : `${k.noun}s`} to ask for a delete.`);
  const report = inspect(kind, Number(b.id), req.user);
  if (report.pending_request) throw bad(`A delete request for ${report.name} is already waiting for the Super Admin (sent by ${report.pending_request.requested_by_name}).`);
  const reason = String(b.reason || '').trim().slice(0, 500);
  if (!reason) throw bad('Say why it should be deleted, so the Super Admin can decide.');
  const linked = summary(report);
  const id = Number(run(`INSERT INTO delete_requests(kind,entity_id,label,path,reason,linked,status,requested_by,requested_by_name,requested_at)
    VALUES(?,?,?,?,?,?,'pending',?,?,?)`, kind, report.id, report.name, report.path, reason, linked, req.user.id, req.user.name, now()).lastInsertRowid);
  notify(superAdmins(), 'delete_request', `Delete request: ${report.name}`, `${req.user.name} asks to delete ${report.noun} ${report.name}${report.count ? ` and ${report.count} linked record${report.count === 1 ? '' : 's'}` : ''}: ${reason}`, '/delete-requests');
  audit(req, 'Asked to delete', kind, report.id, `${linked}. Reason: ${reason}`);
  return get('SELECT * FROM delete_requests WHERE id=?', id);
}

export function listRequests(req, status = 'pending') {
  const where = [], params = [];
  if (status && status !== 'all') { where.push('status=?'); params.push(status); }
  if (!req.user.isSuper) { where.push('requested_by=?'); params.push(req.user.id); }
  return all(`SELECT * FROM delete_requests${where.length ? ` WHERE ${where.join(' AND ')}` : ''} ORDER BY requested_at DESC LIMIT 200`, ...params);
}

function pending(id) {
  const r = get('SELECT * FROM delete_requests WHERE id=?', id);
  if (!r) throw notFound('Request not found');
  if (r.status !== 'pending') throw bad('This request was already decided.');
  return r;
}

/** The request with today's picture of what is linked (it may have changed since it was sent). */
export function requestDetail(id, req) {
  const r = get('SELECT * FROM delete_requests WHERE id=?', id);
  if (!r) throw notFound('Request not found');
  if (!req.user.isSuper && r.requested_by !== req.user.id) throw forbidden();
  let report = null;
  if (r.status === 'pending') { try { report = inspect(r.kind, r.entity_id, req.user); } catch (e) { report = { gone: true, error: e.message }; } }
  return { ...r, report };
}

export function approveRequest(id, b, req) {
  if (!req.user.isSuper) throw forbidden('Only the Super Admin can approve delete requests.');
  const r = pending(id);
  let gone = false;
  try { inspect(r.kind, r.entity_id, req.user); } catch { gone = true; }
  let out = { ok: true, deleted: `${r.label} (already gone)` };
  if (!gone) out = forceDelete(r.kind, r.entity_id, req, { confirm: b.confirm, requestId: r.id });
  run("UPDATE delete_requests SET status='approved', decided_by=?, decided_by_name=?, decided_at=?, decision_note=? WHERE id=?", req.user.id, req.user.name, now(), String(b.note || '').trim().slice(0, 500) || null, r.id);
  notify([r.requested_by], 'delete_request', `Deleted: ${r.label}`, `${req.user.name} approved your request and deleted ${out.deleted}.`, '/delete-requests');
  audit(req, 'Approved delete request', r.kind, r.entity_id, `#${r.id} ${r.label}`);
  return out;
}

export function rejectRequest(id, b, req) {
  if (!req.user.isSuper) throw forbidden('Only the Super Admin can reject delete requests.');
  const r = pending(id);
  const why = String(b.reason || '').trim().slice(0, 500);
  if (!why) throw bad('Give a reason, so the person who asked knows why.');
  run("UPDATE delete_requests SET status='rejected', decided_by=?, decided_by_name=?, decided_at=?, decision_note=? WHERE id=?", req.user.id, req.user.name, now(), why, r.id);
  notify([r.requested_by], 'delete_request', `Not deleted: ${r.label}`, `${req.user.name} kept it: ${why}`, '/delete-requests');
  audit(req, 'Rejected delete request', r.kind, r.entity_id, `#${r.id} ${r.label}: ${why}`);
  return { ok: true };
}

/** The asker withdraws their own request. */
export function withdrawRequest(id, req) {
  const r = pending(id);
  if (r.requested_by !== req.user.id && !req.user.isSuper) throw forbidden();
  run("UPDATE delete_requests SET status='withdrawn', decided_by=?, decided_by_name=?, decided_at=? WHERE id=?", req.user.id, req.user.name, now(), r.id);
  audit(req, 'Withdrew delete request', r.kind, r.entity_id, `#${r.id} ${r.label}`);
  return { ok: true };
}

export const pendingCount = () => get("SELECT COUNT(*) n FROM delete_requests WHERE status='pending'")?.n || 0;
