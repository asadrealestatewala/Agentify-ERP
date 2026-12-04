import { Router } from 'express';
import multer from 'multer';
import path from 'node:path';
import { can, requireStaff } from '../rbac.js';
import { asyncH, bad } from '../util.js';
import { all, get } from '../db.js';
import { sendPdf } from '../services/pdf.js';
import { sendStored, isStoredRef } from '../services/storage.js';
import {
  FREQ_LABEL, CHARGE_KINDS, WA_VALUE_FIELDS, addCharge, approveRentPayment, createLease, dueList, endLease, deleteLease, followups, givePortalAccess, lease, leaseLedger, listLeases,
  listPayments, openCharges, overview, payment, receiptSpec, recordRentPayment, rejectRentPayment, rentSettings, saveRentSettings, sendManualReminder, startVerifying,
  updateLease, voidRentPayment, waiveCharge, waiveCharges, editCharge, rentPlan, saveRentPlan, generateCharges,
  addOwnerEntry, voidOwnerEntry, OWNER_ENTRY_KINDS,
} from '../services/rentals.js';
import { register, registerWorkbook, owners, ownerStatement, ownerStatementPdf, readSheet, planImport, commitImport } from '../services/rentRegister.js';

/** Staff side of rent collection (permission area: payments). Plan feature: rentals. */
const r = Router();
r.use(requireStaff);
const id = (req) => Number(req.params.id);

r.get('/overview', can('payments', 'view'), asyncH((_req, res) => res.json({ ...overview(), due: dueList(), frequencies: FREQ_LABEL, kinds: CHARGE_KINDS })));
r.get('/leases', can('payments', 'view'), asyncH((req, res) => res.json(listLeases({ status: req.query.status || 'active', q: req.query.q || '' }))));
r.post('/leases', can('payments', 'create'), asyncH((req, res) => res.status(201).json(createLease(req.body || {}, req))));
r.get('/leases/:id(\\d+)', can('payments', 'view'), asyncH((req, res) => {
  generateCharges(id(req));
  res.json({ lease: lease(id(req)), charges: openCharges(id(req)), ledger: leaseLedger(id(req)), payments: listPayments({ status: 'all', leaseId: id(req) }), followups: followups(id(req)), whatsapp_ready: !!rentSettings().whatsapp_template,
    documents: all("SELECT category, COUNT(*) n FROM documents WHERE entity_type='lease' AND entity_id=? GROUP BY category", id(req)) });
}));
r.put('/leases/:id(\\d+)', can('payments', 'edit'), asyncH((req, res) => res.json(updateLease(id(req), req.body || {}, req))));
r.delete('/leases/:id(\\d+)', can('payments', 'delete'), asyncH((req, res) => res.json(deleteLease(id(req), req))));
r.post('/leases/:id(\\d+)/end', can('payments', 'edit'), asyncH((req, res) => res.json(endLease(id(req), req.body || {}, req))));
r.post('/leases/:id(\\d+)/charges', can('payments', 'create'), asyncH((req, res) => res.status(201).json({ id: addCharge(id(req), req.body || {}, req) })));
r.post('/leases/:id(\\d+)/charges/waive', can('payments', 'approve'), asyncH((req, res) => res.json(waiveCharges(id(req), req.body?.charge_ids, req.body?.reason, req))));
r.put('/charges/:id(\\d+)', can('payments', 'approve'), asyncH((req, res) => res.json(editCharge(id(req), req.body || {}, req))));
r.get('/leases/:id(\\d+)/plan', can('payments', 'view'), asyncH((req, res) => res.json(rentPlan(id(req)))));
r.put('/leases/:id(\\d+)/plan', can('payments', 'edit'), asyncH((req, res) => res.json(saveRentPlan(id(req), req.body || {}, req))));
r.post('/charges/:id(\\d+)/waive', can('payments', 'approve'), asyncH((req, res) => { waiveCharge(id(req), req.body?.reason, req); res.json({ ok: true }); }));
r.post('/leases/:id(\\d+)/payments', can('payments', 'create'), asyncH((req, res) => res.status(201).json({ id: recordRentPayment(id(req), req.body || {}, req) })));
r.post('/leases/:id(\\d+)/portal-access', can('customers', 'edit'), asyncH((req, res) => res.json(givePortalAccess(id(req), req))));
r.post('/leases/:id(\\d+)/remind', can('payments', 'create'), asyncH(async (req, res) => {
  const ch = req.body?.channel === 'whatsapp' ? 'whatsapp' : req.body?.channel === 'email' ? 'email' : null;
  if (!ch) throw bad('Choose email or WhatsApp');
  res.json(await sendManualReminder(id(req), ch, req, { consent: req.body?.consent === true }));
}));

r.get('/payments', can('payments', 'view'), asyncH((req, res) => res.json({ rows: listPayments({ status: req.query.status || 'open' }), open: get("SELECT COUNT(*) n FROM rent_payments WHERE status IN ('pending','verifying')").n })));
r.post('/payments/:id(\\d+)/verifying', can('payments', 'create'), asyncH((req, res) => { startVerifying(id(req), req); res.json({ ok: true }); }));
r.post('/payments/:id(\\d+)/approve', can('payments', 'create'), asyncH((req, res) => res.json({ receipt_no: approveRentPayment(id(req), req.body || {}, req) })));
r.post('/payments/:id(\\d+)/reject', can('payments', 'create'), asyncH((req, res) => { rejectRentPayment(id(req), req.body?.reason, req); res.json({ ok: true }); }));
r.post('/payments/:id(\\d+)/void', can('payments', 'approve'), asyncH((req, res) => { voidRentPayment(id(req), req.body?.reason, req); res.json({ ok: true }); }));
const SLIP_MIME = { '.pdf': 'application/pdf', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };
r.get('/payments/:id(\\d+)/slip', can('payments', 'view'), asyncH(async (req, res) => {
  const p = payment(id(req));
  const ref = p.slip_path && (isStoredRef(p.slip_path) || /^rent-slips\/[\w.-]+$/.test(p.slip_path)) ? p.slip_path : null;
  if (!ref) return res.status(404).json({ error: 'No slip attached' });
  const ext = path.extname(ref).toLowerCase();
  try { await sendStored(req, res, ref, { mime: SLIP_MIME[ext] || 'application/octet-stream', name: `rent-slip${ext}` }); } catch (e) { if (e.status === 404) return res.status(404).json({ error: 'No slip attached' }); throw e; }
}));
r.get('/payments/:id(\\d+)/pdf', can('payments', 'print'), asyncH((req, res) => {
  const p = payment(id(req));
  if (!p.receipt_no) throw bad('This payment has no receipt yet');
  sendPdf(res, `rent-receipt-${p.receipt_no}`, receiptSpec(p));
}));

// ---- monthly rent register, owner accounts and the Excel import (v1.151)
r.get('/register', can('payments', 'view'), asyncH((req, res) => res.json(register(req.query.month))));
r.get('/register/xlsx', can('payments', 'export'), asyncH(async (req, res) => {
  const reg = register(req.query.month);
  const wb = await registerWorkbook(reg);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="rent-register-${reg.month}.xlsx"`);
  await wb.xlsx.write(res);
  res.end();
}));
r.get('/owners', can('payments', 'view'), asyncH((_req, res) => res.json({ rows: owners(), kinds: OWNER_ENTRY_KINDS })));
r.get('/owners/:id(\\d+)', can('payments', 'view'), asyncH((req, res) => res.json(ownerStatement(id(req), req.query.month))));
r.get('/owners/:id(\\d+)/pdf', can('payments', 'print'), asyncH((req, res) => {
  const st = ownerStatement(id(req), req.query.month);
  sendPdf(res, `owner-statement-${st.month}`, ownerStatementPdf(st));
}));
r.post('/owners/:id(\\d+)/entries', can('payments', 'create'), asyncH((req, res) => res.status(201).json({ id: addOwnerEntry({ ...(req.body || {}), owner_contact_id: id(req) }, req) })));
r.post('/owner-entries/:id(\\d+)/void', can('payments', 'approve'), asyncH((req, res) => { voidOwnerEntry(id(req), req.body?.reason, req); res.json({ ok: true }); }));
const sheetUp = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (_r, f, cb) => (/\.(xlsx|csv)$/i.test(f.originalname) ? cb(null, true) : cb(bad('Upload an Excel (.xlsx) or CSV file'))) });
r.post('/import', can('payments', 'create'), sheetUp.single('file'), asyncH(async (req, res) => {
  if (!req.file) throw bad('Choose the Excel or CSV file');
  const sheet = await readSheet(req.file.buffer, req.file.originalname);
  if (!sheet.rows.length) throw bad('No tenant rows were found under the header');
  if (sheet.rows.length > 1000) throw bad('Import up to 1,000 rows at a time');
  const plan = planImport(sheet, { account_id: req.body?.account_id, month: req.body?.month });
  if (String(req.body?.commit) !== '1') return res.json({ columns: sheet.columns, rows: plan });
  res.json(commitImport(plan, req, { add_account_id: Number(req.body?.account_id) || null }));
}));

r.get('/settings', can('payments', 'view'), asyncH(async (_req, res) => {
  let templates = [];
  try { const { connectionView } = await import('../services/whatsapp.js'); templates = (connectionView('')?.templates || []).filter((t) => t.approved).map((t) => ({ name: t.name, language: t.language, params: t.params, preview: t.preview })); } catch { /* WhatsApp not set up */ }
  res.json({ settings: rentSettings(), value_fields: WA_VALUE_FIELDS, templates });
}));
r.put('/settings', can('settings', 'edit'), asyncH((req, res) => res.json(saveRentSettings(req.body || {}, req))));

export default r;
