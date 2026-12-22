// Console > Field sales (mounted at /api/platform/admin/field-sales behind requireOperator).
// Field agents (fieldsales.own) log visits, claim workspaces and see only their own commission; managers (fieldsales.manage)
// set the rates, confirm claims, approve and pay. Commission itself is worked out from paid invoices in services/fieldSales.js.
import { Router } from 'express';
import { asyncH, HttpError } from '../util.js';
import { can, needAny, need } from '../services/platformAccess.js';
import { audit } from '../services/platformConfig.js';
import * as fs from '../services/fieldSales.js';

const r = Router();
const who = (req) => req.operator.email;
const own = needAny('fieldsales.own', 'fieldsales.manage');
const manager = (req) => can(req.operator, 'fieldsales.manage');
const meOnly = (req) => { if (!req.operator.id) throw new HttpError(400, 'Sign in with a console account to use field sales'); };

r.get('/me', own, asyncH((req, res) => { meOnly(req); res.json(fs.myOverview(req.operator)); }));
r.post('/visits', own, asyncH((req, res) => {
  meOnly(req);
  const out = fs.logVisit(req.operator, req.body || {});
  audit(who(req), 'field-visit-logged', { id: out.visit.id, outcome: out.visit.outcome, tenant: out.visit.tenant_id || undefined });
  res.status(201).json(out);
}));
r.patch('/visits/:id(\\d+)', own, asyncH((req, res) => { meOnly(req); res.json(fs.updateVisit(req.operator, Number(req.params.id), req.body || {}, { manager: manager(req) })); }));
r.post('/workspaces/:tenantId(\\d+)/go-live', own, asyncH((req, res) => {
  const a = fs.markGoLive(req.operator, Number(req.params.tenantId), req.body?.note, { manager: manager(req) });
  audit(who(req), 'field-go-live', { tenant: a.tenant_id });
  res.json(a);
}));

// ---- managers
r.get('/team', need('fieldsales.manage'), (req, res) => res.json(fs.teamOverview()));
r.put('/rules', need('fieldsales.manage'), asyncH((req, res) => {
  const rules = fs.saveRules(req.body || {}, who(req));
  audit(who(req), 'field-rules-saved', rules);
  res.json({ rules, pay_table: fs.payTable(rules) });
}));
r.post('/attributions', need('fieldsales.manage'), asyncH((req, res) => {
  const a = fs.assignWorkspace(who(req), req.body || {});
  audit(who(req), 'field-workspace-assigned', { tenant: a.tenant_id, sales: a.sales_agent_id, deploy: a.deploy_agent_id });
  res.json(a);
}));
r.post('/attributions/:tenantId(\\d+)/:decision(confirm|reject)', need('fieldsales.manage'), asyncH((req, res) => {
  const a = fs.decideClaim(Number(req.params.tenantId), req.params.decision === 'confirm', who(req), req.body?.note);
  audit(who(req), `field-claim-${req.params.decision}ed`, { tenant: a.tenant_id });
  res.json(a);
}));
r.post('/commissions/approve', need('fieldsales.manage'), asyncH((req, res) => { const out = fs.approveLines(req.body?.ids, who(req)); audit(who(req), 'field-commission-approved', { ids: req.body?.ids, ...out }); res.json(out); }));
r.post('/commissions/pay', need('fieldsales.manage'), asyncH((req, res) => { const out = fs.payLines(req.body?.ids, req.body?.payout_ref, who(req)); audit(who(req), 'field-commission-paid', { ids: req.body?.ids, ref: req.body?.payout_ref, ...out }); res.json(out); }));
r.post('/commissions/:id(\\d+)/reverse', need('fieldsales.manage'), asyncH((req, res) => { const c = fs.reverseLine(Number(req.params.id), who(req), req.body?.note); audit(who(req), 'field-commission-reversed', { id: c.id }); res.json(c); }));
r.post('/commissions/adjust', need('fieldsales.manage'), asyncH((req, res) => { const c = fs.addAdjustment(who(req), req.body || {}); audit(who(req), 'field-commission-adjusted', { id: c.id, agent: c.agent_id, amount: c.amount }); res.status(201).json(c); }));

export default r;
