import { Router } from 'express';
import { can, hasPerm, requireStaff } from '../rbac.js';
import { asyncH, bad, forbidden } from '../util.js';
import { get, setSetting } from '../db.js';
import { sendPdf } from '../services/pdf.js';
import { audit } from '../audit.js';
import {
  chargeTypes, listDeals, dealSummary, assertDealAccess, createDeal, addDealMoney, confirmBayana, setDealSeller, cancelDeal, reopenDeal,
  closeFigures, closeDeal, commissionInvoiceSpec, paySeller, directToSeller, payCharge, reverseDealEntry, dealSettings, saveDealTerms, SELLER_ASSURANCES,
} from '../services/deals.js';

/**
 * Brokerage deals: token, bayana, close, seller payout (services/deals.js). Agents (CRM edit) take the token and confirm
 * bayana on their own leads; refunds, payouts and reversals need payment permissions; closing needs sales create.
 */
const r = Router();
r.use(requireStaff);
const id = (req) => Number(req.params.id);
const either = (...perms) => (req, _res, next) => (perms.some((p) => hasPerm(req.user, ...p.split(':'))) ? next() : next(forbidden()));
const access = (req) => { const d = get('SELECT * FROM deals WHERE id=?', id(req)); assertDealAccess(req, d); return d; };
const out = (req) => dealSummary(id(req));

r.get('/', can('sales', 'view'), asyncH((req, res) => res.json({ rows: listDeals(req.query, req.user), charge_types: chargeTypes() })));
r.get('/meta', can('sales', 'view'), asyncH((req, res) => res.json({ charge_types: chargeTypes(), assurances: SELLER_ASSURANCES, ...dealSettings(), can_edit_settings: hasPerm(req.user, 'settings', 'edit') })));
r.put('/settings', can('settings', 'edit'), asyncH((req, res) => {
  const v = req.body?.commission_base;
  if (!['commission', 'price'].includes(v)) throw bad('Choose commission or price');
  setSetting('brokerage_commission_base', v);
  audit(req, 'Updated brokerage commission base', 'settings', null, v);
  res.json(dealSettings());
}));
r.post('/close-preview', can('sales', 'view'), asyncH((req, res) => res.json(closeFigures(req.body || {}))));
r.post('/', either('crm:edit', 'payments:create'), asyncH((req, res) => res.status(201).json(dealSummary(createDeal(req.body || {}, req)))));
r.get('/:id(\\d+)', can('sales', 'view'), asyncH((req, res) => { access(req); res.json(out(req)); }));
r.get('/:id(\\d+)/commission-invoice/pdf', can('sales', 'view'), asyncH((req, res) => { const d = access(req); sendPdf(res, `commission-invoice-${d.deal_no}-${req.query.party || 'seller'}`, commissionInvoiceSpec(d.id, req.query.party)); }));
r.post('/:id(\\d+)/money', either('crm:edit', 'payments:create'), asyncH((req, res) => { access(req); addDealMoney(id(req), req.body || {}, req); res.json(out(req)); }));
r.post('/:id(\\d+)/confirm', either('crm:edit', 'payments:create'), asyncH((req, res) => { access(req); confirmBayana(id(req), req.body || {}, req); res.json(out(req)); }));
r.put('/:id(\\d+)/seller', either('crm:edit', 'payments:create'), asyncH((req, res) => { access(req); setDealSeller(id(req), req.body?.seller_contact_id, req); res.json(out(req)); }));
r.put('/:id(\\d+)/terms', either('crm:edit', 'payments:create'), asyncH((req, res) => { access(req); saveDealTerms(id(req), req.body || {}, req); res.json(out(req)); }));
r.post('/:id(\\d+)/cancel', can('payments', 'create'), asyncH((req, res) => { access(req); cancelDeal(id(req), req.body || {}, req); res.json(out(req)); }));
r.post('/:id(\\d+)/reopen', can('payments', 'delete'), asyncH((req, res) => { access(req); reopenDeal(id(req), req.body?.reason, req); res.json(out(req)); }));
r.post('/:id(\\d+)/close', can('sales', 'create'), asyncH((req, res) => { access(req); const o = closeDeal(id(req), req.body || {}, req); res.json({ ...out(req), portal: o.portal }); }));
r.post('/:id(\\d+)/pay-seller', can('payments', 'create'), asyncH((req, res) => { access(req); paySeller(id(req), req.body || {}, req); res.json(out(req)); }));
r.post('/:id(\\d+)/direct-to-seller', can('payments', 'create'), asyncH((req, res) => { access(req); directToSeller(id(req), req.body || {}, req); res.json(out(req)); }));
r.post('/:id(\\d+)/pay-charge', can('payments', 'create'), asyncH((req, res) => { access(req); payCharge(id(req), req.body || {}, req); res.json(out(req)); }));
r.post('/entries/:id(\\d+)/reverse', can('payments', 'delete'), asyncH((req, res) => {
  const e = get('SELECT deal_id FROM deal_entries WHERE id=?', id(req));
  if (!e) throw bad('Entry not found');
  assertDealAccess(req, get('SELECT * FROM deals WHERE id=?', e.deal_id));
  reverseDealEntry(id(req), req.body?.reason, req);
  res.json(dealSummary(e.deal_id));
}));

export default r;
