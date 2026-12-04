// What a record is linked to, the Super Admin's "delete these too", and delete requests (v1.168).
import { Router } from 'express';
import { requireStaff, hasPerm, ownerId } from '../rbac.js';
import { asyncH, forbidden } from '../util.js';
import { get } from '../db.js';
import { inspect, forceDelete, kindOf } from '../services/deleteLinks.js';
import { createRequest, listRequests, requestDetail, approveRequest, rejectRequest, withdrawRequest, pendingCount } from '../services/deleteRequests.js';

const r = Router();
// mounted at /api: requireStaff goes on each route (r.use would also catch the portal routes mounted after this one)

/** The same visibility rules as the record's own screen: area permission, and agents only see their own contacts/listings. */
function assertSee(req, kind, id) {
  const k = kindOf(kind);
  if (!hasPerm(req.user, k.module, 'view')) throw forbidden();
  const o = ownerId(req);
  if (!o) return;
  if (kind === 'contact') { const c = get('SELECT agent_id, created_by FROM contacts WHERE id=?', id); if (c && c.agent_id !== o && c.created_by !== o) throw forbidden('This contact is not assigned to you'); }
  if (kind === 'property') { const p = get('SELECT agent_id, created_by FROM properties WHERE id=?', id); if (p && p.agent_id !== o && p.created_by !== o) throw forbidden('You can only manage your own listings'); }
}

r.get('/delete-links/:kind/:id(\\d+)', requireStaff, asyncH((req, res) => {
  const id = Number(req.params.id);
  assertSee(req, req.params.kind, id);
  res.json(inspect(req.params.kind, id, req.user));
}));
r.post('/delete-links/:kind/:id(\\d+)/force', requireStaff, asyncH((req, res) => {
  const id = Number(req.params.id);
  assertSee(req, req.params.kind, id);
  res.json(forceDelete(req.params.kind, id, req, { confirm: req.body?.confirm }));
}));

r.get('/delete-requests', requireStaff, asyncH((req, res) => res.json({ rows: listRequests(req, String(req.query.status || 'pending')), pending: req.user.isSuper ? pendingCount() : null, is_super: !!req.user.isSuper })));
r.post('/delete-requests', requireStaff, asyncH((req, res) => {
  assertSee(req, String(req.body?.kind || ''), Number(req.body?.id));
  res.status(201).json(createRequest(req.body || {}, req));
}));
r.get('/delete-requests/:id(\\d+)', requireStaff, asyncH((req, res) => res.json(requestDetail(Number(req.params.id), req))));
r.post('/delete-requests/:id(\\d+)/approve', requireStaff, asyncH((req, res) => res.json(approveRequest(Number(req.params.id), req.body || {}, req))));
r.post('/delete-requests/:id(\\d+)/reject', requireStaff, asyncH((req, res) => res.json(rejectRequest(Number(req.params.id), req.body || {}, req))));
r.post('/delete-requests/:id(\\d+)/withdraw', requireStaff, asyncH((req, res) => res.json(withdrawRequest(Number(req.params.id), req))));

export default r;
