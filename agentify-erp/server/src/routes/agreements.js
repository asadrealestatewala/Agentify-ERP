import { Router } from 'express';
import { hasPerm, requireStaff } from '../rbac.js';
import { asyncH, bad, int } from '../util.js';
import { assertDealAccess } from '../services/deals.js';
import {
  agreementDraft, listAgreements, listAllAgreements, createAgreement, fileExistingAgreement, updateAgreement, markSigned, cancelAgreement, agreementById, sendAgreementPdf, assertAgreementAccess,
} from '../services/agreements.js';
import { currentRegion } from '../regions/runtime.js';

/**
 * Tenancy agreements (from a lease) and agreements to sell (from a Token & Bayana deal): services/agreements.js.
 * Rent agreements follow Rentals permissions (payments), sale agreements follow the deal's (sales view; CRM edit or payments create to change).
 */
const r = Router();
r.use(requireStaff);
const target = (src) => {
  if (int(src.lease_id)) return ['rent', int(src.lease_id)];
  if (int(src.deal_id)) return ['sale', int(src.deal_id)];
  throw bad('Choose the lease or the deal');
};
const guard = (req, kind, id, write = false) => assertAgreementAccess(req, kind, id, { hasPerm, assertDealAccess, write });
const load = (req, write = false) => {
  const a = agreementById(int(req.params.id));
  if (!a) throw bad('Agreement not found');
  guard(req, a.kind, a.kind === 'rent' ? a.lease_id : a.deal_id, write);
  return a;
};
const pk = () => { try { return currentRegion().isPK; } catch { return true; } };

r.get('/all', asyncH((req, res) => {
  res.json({ ...listAllAgreements(req, { hasPerm, assertDealAccess, kind: req.query.kind, status: req.query.status, q: req.query.q }), urdu: pk() });
}));
r.get('/', asyncH((req, res) => {
  const [kind, id] = target(req.query);
  guard(req, kind, id);
  res.json({ rows: listAgreements(kind, id), draft: agreementDraft(kind, id), urdu: pk(), can_edit: (() => { try { guard(req, kind, id, true); return true; } catch { return false; } })() });
}));
r.post('/', asyncH((req, res) => {
  const [kind, id] = target(req.body || {});
  guard(req, kind, id, true);
  res.status(201).json(createAgreement(kind, id, req.body || {}, req));
}));
r.post('/existing', asyncH((req, res) => {
  const [kind, id] = target(req.body || {});
  guard(req, kind, id, true);
  res.status(201).json(fileExistingAgreement(kind, id, req.body || {}, req));
}));
r.get('/:id(\\d+)', asyncH((req, res) => res.json(load(req))));
r.put('/:id(\\d+)', asyncH((req, res) => { load(req, true); res.json(updateAgreement(int(req.params.id), req.body || {}, req)); }));
r.get('/:id(\\d+)/pdf', asyncH((req, res) => { const a = load(req); sendAgreementPdf(res, a, req.query.lang); }));
r.post('/:id(\\d+)/signed', asyncH((req, res) => { load(req, true); res.json(markSigned(int(req.params.id), req.body?.document_id, req)); }));
r.post('/:id(\\d+)/cancel', asyncH((req, res) => { load(req, true); res.json(cancelAgreement(int(req.params.id), req.body?.reason, req)); }));

export default r;
