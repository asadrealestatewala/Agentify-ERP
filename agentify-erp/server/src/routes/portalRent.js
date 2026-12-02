import { Router } from 'express';
import { requirePortal } from '../rbac.js';
import { asyncH, notFound } from '../util.js';
import { all, get } from '../db.js';
import { audit } from '../audit.js';
import { sendPdf } from '../services/pdf.js';
import { uploader, storedPath } from './helpers.js';
import { balances, payment, receiptSpec, renterView, submitRentPayment } from '../services/rentals.js';
import { createRentCheckout, portalGateways } from '../services/gateways.js';

/**
 * The renter's own rent pages in the customer portal. Everything is keyed on req.user.contact_id (never on an id from the browser)
 * and only renter-safe columns leave the server (no owner, agent, internal notes or deposit account). Plan feature: rent_portal.
 */
const r = Router();
r.use(requirePortal);
const mine = (req) => req.user.contact_id;

r.get('/summary', asyncH((req, res) => {
  const ids = all("SELECT id FROM leases WHERE contact_id=? AND status='active'", mine(req)).map((x) => x.id);
  const b = ids.map((id) => balances(id));
  res.json({ leases: get('SELECT COUNT(*) n FROM leases WHERE contact_id=?', mine(req)).n, due_now: b.reduce((a, x) => a + x.due_now, 0), overdue: b.reduce((a, x) => a + x.overdue, 0) });
}));
r.get('/', asyncH((req, res) => res.json({ ...renterView(mine(req)), gateways: portalGateways() })));
const slipUp = uploader('rent-slips', 'documents', 8, { module: 'claims' });
r.post('/payments', slipUp.single('slip'), asyncH((req, res) => res.status(201).json(submitRentPayment(req, req.body || {}, req.file ? storedPath(req.file, 'rent-slips') : null))));
r.post('/pay-online', asyncH(async (req, res) => res.status(201).json(await createRentCheckout(req, req.body || {}))));
r.get('/receipts/:id(\\d+)/pdf', asyncH((req, res) => {
  const own = get("SELECT id FROM rent_payments WHERE id=? AND contact_id=? AND receipt_no IS NOT NULL", req.params.id, mine(req));
  if (!own) throw notFound('Receipt not found');
  const p = payment(own.id);
  audit(req, 'Tenant downloaded rent receipt', 'rent_payment', p.id, p.receipt_no);
  sendPdf(res, `rent-receipt-${p.receipt_no}`, receiptSpec(p, { forRenter: true }));
}));

export default r;
