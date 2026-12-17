// Workspace e-mail: allowance, sender domains and addresses, history, suppressions and consent. Staff only; changes need the
// settings permission. Provider credentials never appear here; platform and other workspaces' data cannot be reached.
import { Router } from 'express';
import { can, requireStaff, ownerId } from '../rbac.js';
import { audit } from '../audit.js';
import { asyncH, bad, HttpError } from '../util.js';
import { get } from '../db.js';
import { currentTenant } from '../context.js';
import { allowanceSummary, historyFor, statusCounts, enqueue, warnThresholds, cancelQueued } from '../services/tenantEmail.js';
import { submitDomain, checkDomain, removeDomain, listDomains, addSender, updateSender, removeSender, listSenders } from '../services/emailSenders.js';
import { recordConsent, suppress, unsuppress, latestConsent, suppressionsFor, lc, isAddress } from '../services/emailConsent.js';
import { inboundDomain } from '../services/emailInbound.js';
import { all } from '../db.js';
import { activationStatus } from '../services/activation.js';
import { platformDb } from '../platform.js';
import * as C from '../services/emailConversations.js';
import * as K from '../services/emailCampaigns.js';
import { setDomainOptions } from '../services/emailSenders.js';
import { checkDomainHealth } from '../services/emailDeliverability.js';

const r = Router();
r.use(requireStaff);
const tenant = () => currentTenant();

/** Everything the Email settings page shows. */
r.get('/overview', can('settings', 'view'), asyncH((_req, res) => {
  const t = tenant();
  const a = allowanceSummary(t);
  const senders = listSenders(t.id);
  res.json({ allowance: a, domains: listDomains(t.id), senders, status_counts: statusCounts(t.id),
    reply_detection: { configured: !!inboundDomain(), note: inboundDomain() ? 'Replies to follow-up emails are detected automatically.' : 'Automatic reply detection is not set up on this server. Pause a follow-up or log a reply by hand from the contact.' },
    can_send: senders.some((s) => s.can_send) && a.send_state.ok });
}));

r.post('/domains', can('settings', 'edit'), asyncH(async (req, res) => {
  const d = await submitDomain(tenant(), req.body?.domain, req.user.email);
  audit(req, 'Sending domain added', 'email', d.id, d.domain);
  res.status(201).json(d);
}));
r.post('/domains/:id(\\d+)/check', can('settings', 'edit'), asyncH(async (req, res) => res.json(await checkDomain(tenant(), req.params.id))));
r.delete('/domains/:id(\\d+)', can('settings', 'edit'), asyncH(async (req, res) => { await removeDomain(tenant(), req.params.id); audit(req, 'Sending domain removed', 'email', Number(req.params.id)); res.json({ ok: true }); }));

/** A personal address must belong to an active team member of THIS workspace. */
const checkOwner = (b) => { if (b?.user_id != null && b.user_id !== '' && !get('SELECT 1 FROM users u JOIN roles r ON r.id=u.role_id WHERE u.id=? AND u.active=1 AND r.portal=0', Number(b.user_id))) throw bad('Choose an active team member'); };
r.get('/people', can('crm', 'view'), (_req, res) => res.json(all('SELECT u.id,u.name,u.email FROM users u JOIN roles r ON r.id=u.role_id WHERE u.active=1 AND r.portal=0 ORDER BY u.name')));
r.post('/senders', can('settings', 'edit'), asyncH((req, res) => {
  checkOwner(req.body);
  const id = addSender(tenant(), req.body || {}, req.user.email);
  audit(req, 'Sender address added', 'email', id);
  res.status(201).json(listSenders(tenant().id).find((s) => s.id === id));
}));
r.put('/senders/:id(\\d+)', can('settings', 'edit'), asyncH((req, res) => { checkOwner(req.body); updateSender(tenant(), req.params.id, req.body || {}); audit(req, 'Sender address updated', 'email', Number(req.params.id)); res.json({ ok: true }); }));
r.delete('/senders/:id(\\d+)', can('settings', 'edit'), asyncH((req, res) => { removeSender(tenant(), req.params.id); audit(req, 'Sender address removed', 'email', Number(req.params.id)); res.json({ ok: true }); }));

/** The persistent activation checklist, worked out from real data (not page visits). */
r.get('/activation', asyncH((req, res) => res.json(activationStatus(tenant()))));
/** The owner may switch Agentify's onboarding tips off; account, security and billing mail is not affected. */
r.put('/preferences', can('settings', 'edit'), asyncH((req, res) => {
  const t = tenant();
  const prefs = (() => { try { return JSON.parse(t.email_prefs || '{}') || {}; } catch { return {}; } })();
  if (req.body?.onboarding_emails !== undefined) prefs.onboarding = !!req.body.onboarding_emails;
  if (req.body?.weekly_digest !== undefined) prefs.weekly_digest = !!req.body.weekly_digest;
  platformDb().prepare("UPDATE tenants SET email_prefs=?, updated_at=datetime('now') WHERE id=?").run(JSON.stringify(prefs), t.id);
  res.json({ onboarding_emails: prefs.onboarding !== false, weekly_digest: prefs.weekly_digest !== false });
}));
r.get('/preferences', (req, res) => { const p = (() => { try { return JSON.parse(tenant().email_prefs || '{}') || {}; } catch { return {}; } })(); res.json({ onboarding_emails: p.onboarding !== false, weekly_digest: p.weekly_digest !== false }); });

r.get('/history', can('settings', 'view'), asyncH((req, res) => res.json(historyFor(tenant().id, req.query))));

/** A test message to the signed-in user's own address, through the real queue (counts as operational mail). */
r.post('/test', can('settings', 'edit'), asyncH((req, res) => {
  const q = enqueue({ tenant: tenant(), category: 'operational', to: req.user.email, subject: 'Test email from your workspace', heading: 'Your sender is working', lines: ['This test message was sent from your workspace through the queue.'], idemKey: `test:${req.user.id}:${Date.now()}`, refKind: 'test' });
  warnThresholds(tenant(), 'operational');
  res.status(201).json(q);
}));

// ---- suppressions and consent (this workspace only)
r.get('/suppressions', can('settings', 'view'), (_req, res) => res.json(all('SELECT id,email_lc email,scope,reason,source,created_at FROM email_suppressions WHERE removed_at IS NULL ORDER BY id DESC LIMIT 500')));
r.post('/suppressions', can('settings', 'edit'), asyncH((req, res) => {
  const e = lc(req.body?.email);
  if (!isAddress(e)) throw bad('Enter a valid email address');
  const scope = req.body?.scope === 'all' ? 'all' : 'marketing';
  if (req.body?.remove) unsuppress(e, scope, req.user.id); else { suppress(e, { scope, reason: 'manual', source: req.user.email }); cancelQueued(tenant().id, e, scope, 'suppressed'); }
  audit(req, req.body?.remove ? 'Suppression removed' : 'Address suppressed', 'email', null, `${e} (${scope})`);
  res.json({ ok: true, suppressions: suppressionsFor(e) });
}));
r.get('/consent', can('crm', 'view'), asyncH((req, res) => {
  const e = lc(req.query.email);
  const c = get('SELECT id FROM contacts WHERE lower(email)=?', e);
  res.json({ email: e, consent: latestConsent(e), suppressions: suppressionsFor(e), contact_id: c?.id || null, history: all('SELECT status,source,policy_version,text,created_at FROM email_consents WHERE email_lc=? ORDER BY id DESC LIMIT 20', e) });
}));
r.post('/consent', can('crm', 'edit'), asyncH((req, res) => {
  const b = req.body || {};
  recordConsent({ email: b.email, contactId: b.contact_id || null, status: b.status, source: b.source || 'staff_entry', text: b.text, actorId: req.user.id });
  if (b.status === 'withdrawn') cancelQueued(tenant().id, lc(b.email), 'marketing', 'suppressed');
  audit(req, `Marketing consent ${b.status}`, 'email', null, lc(b.email));
  res.status(201).json({ consent: latestConsent(b.email) });
}));

// ---------------------------------------------------------------- conversations (Email inbox and the contact page)
r.get('/compose', can('crm', 'view'), (req, res) => res.json(C.composeInfo(tenant(), req.user)));
r.get('/threads', can('crm', 'view'), asyncH((req, res) => res.json(C.listThreads({ mineOnly: ownerId(req), me: req.user.id, status: req.query.status || 'open', filter: req.query.filter || '', q: req.query.q || '', contactId: req.query.contact_id ? Number(req.query.contact_id) : null }))));
r.get('/threads/:id(\\d+)', can('crm', 'view'), asyncH((req, res) => {
  const t = C.visibleThread(Number(req.params.id), ownerId(req));
  res.json({ thread: t, messages: C.messagesOf(t.id, tenant().id) });
}));
r.post('/threads/:id(\\d+)/read', can('crm', 'view'), asyncH((req, res) => { const t = C.visibleThread(Number(req.params.id), ownerId(req)); C.markRead(t.id); res.json({ ok: true }); }));
r.put('/threads/:id(\\d+)', can('crm', 'edit'), asyncH((req, res) => {
  const t = C.visibleThread(Number(req.params.id), ownerId(req));
  const b = req.body || {};
  // people limited to their own records can close or reopen, not hand conversations to others
  if (ownerId(req) && b.assigned_to !== undefined) throw bad('Only a manager can reassign a conversation');
  const out = C.updateThread(t, req.user, { status: b.status, assigned_to: b.assigned_to });
  audit(req, 'Email conversation updated', 'email_thread', t.id, b.status ? `status ${b.status}` : 'assigned');
  res.json(out);
}));
r.post('/send', can('crm', 'edit'), asyncH((req, res) => {
  const b = req.body || {};
  const out = C.sendEmail(req.user, { contactId: b.contact_id, threadId: b.thread_id, senderId: b.sender_id, subject: b.subject, body: b.body, mineOnly: ownerId(req), sendAt: b.send_at || null, addSignature: b.add_signature !== false });
  audit(req, 'Email sent to contact', 'email_thread', out.thread_id);
  res.status(201).json(out);
}));

// ---------------------------------------------------------------- v1.159: tracking, deliverability, signature, snippets, scheduling
r.put('/domains/:id(\\d+)/options', can('settings', 'edit'), asyncH(async (req, res) => {
  const out = await setDomainOptions(tenant(), req.params.id, req.body || {});
  audit(req, 'Sending domain options changed', 'email', out.id, `opens ${out.open_tracking ? 'on' : 'off'}, clicks ${out.click_tracking ? 'on' : 'off'}, warm-up ${out.warmup ? 'on' : 'off'}`);
  res.json(out);
}));
r.get('/domains/:id(\\d+)/health', can('settings', 'view'), asyncH(async (req, res) => {
  const out = await checkDomainHealth(tenant(), req.params.id);
  if (!out) throw new HttpError(404, 'Domain not found');
  res.json(out);
}));
r.get('/unread', can('crm', 'view'), (req, res) => res.json({ unread: C.unreadCount(ownerId(req)) }));
r.get('/prefs', can('crm', 'view'), (req, res) => res.json(C.getPrefs(req.user.id)));
r.put('/prefs', can('crm', 'view'), asyncH((req, res) => res.json(C.savePrefs(req.user.id, req.body || {}))));
const canShare = (req) => req.user.isSuper || req.user.perms?.has('settings:edit') || !req.user.own_scope;
r.get('/snippets', can('crm', 'view'), (req, res) => res.json(C.listSnippets(req.user.id, canShare(req))));
r.post('/snippets', can('crm', 'edit'), asyncH((req, res) => res.status(201).json({ id: C.saveSnippet(req.user, null, req.body || {}, canShare(req)) })));
r.put('/snippets/:id(\\d+)', can('crm', 'edit'), asyncH((req, res) => res.json({ id: C.saveSnippet(req.user, req.params.id, req.body || {}, canShare(req)) })));
r.delete('/snippets/:id(\\d+)', can('crm', 'edit'), asyncH((req, res) => { C.deleteSnippet(req.user, req.params.id, canShare(req)); res.json({ ok: true }); }));
r.post('/messages/:id(\\d+)/cancel', can('crm', 'edit'), asyncH((req, res) => { C.cancelScheduled(req.user, req.params.id, ownerId(req)); audit(req, 'Scheduled email cancelled', 'email_message', Number(req.params.id)); res.json({ ok: true }); }));

// ---------------------------------------------------------------- templates and campaigns (managers: CRM edit, not limited to own records)
const manager = (req, _res, next) => (req.user.own_scope ? next(new HttpError(403, 'Campaigns are for managers. Ask your admin.')) : next());
r.get('/templates', can('crm', 'view'), (_req, res) => res.json(K.listTemplates()));
r.get('/templates/:id(\\d+)', can('crm', 'view'), asyncH((req, res) => res.json(K.getTemplate(req.params.id))));
r.post('/templates', can('crm', 'edit'), manager, asyncH((req, res) => { const id = K.saveTemplate(req.user, null, req.body || {}); audit(req, 'Email template saved', 'email_template', id); res.status(201).json(K.getTemplate(id)); }));
r.put('/templates/:id(\\d+)', can('crm', 'edit'), manager, asyncH((req, res) => { K.saveTemplate(req.user, req.params.id, req.body || {}); audit(req, 'Email template saved', 'email_template', Number(req.params.id)); res.json(K.getTemplate(req.params.id)); }));
r.delete('/templates/:id(\\d+)', can('crm', 'edit'), manager, asyncH((req, res) => { K.deleteTemplate(req.params.id); audit(req, 'Email template deleted', 'email_template', Number(req.params.id)); res.json({ ok: true }); }));
r.post('/templates/preview', can('crm', 'view'), asyncH((req, res) => { const b = req.body || {}; res.json(K.buildMessage({ blocks: b.blocks || [], settings: b.settings || {}, subject: b.subject || '', preheader: b.preheader || '' }, { full_name: req.user.name, email: 'preview@example.com' }, { base: 'https://example.com' })); }));

r.get('/campaigns', can('crm', 'view'), manager, (_req, res) => res.json(K.listCampaigns()));
r.get('/campaigns/:id(\\d+)', can('crm', 'view'), manager, asyncH((req, res) => res.json(K.getCampaign(req.params.id))));
r.post('/campaigns', can('crm', 'edit'), manager, asyncH((req, res) => { const id = K.saveCampaign(req.user, null, req.body || {}); audit(req, 'Email campaign created', 'email_campaign', id); res.status(201).json(K.getCampaign(id)); }));
r.put('/campaigns/:id(\\d+)', can('crm', 'edit'), manager, asyncH((req, res) => { K.saveCampaign(req.user, req.params.id, req.body || {}); res.json(K.getCampaign(req.params.id)); }));
r.post('/campaigns/:id(\\d+)/duplicate', can('crm', 'edit'), manager, asyncH((req, res) => res.status(201).json(K.getCampaign(K.duplicateCampaign(req.user, req.params.id)))));
r.delete('/campaigns/:id(\\d+)', can('crm', 'edit'), manager, asyncH((req, res) => { K.deleteCampaign(req.params.id); audit(req, 'Email campaign deleted', 'email_campaign', Number(req.params.id)); res.json({ ok: true }); }));
r.post('/audience/preview', can('crm', 'view'), manager, asyncH((req, res) => res.json(K.previewAudience(req.body?.audience || {}, req.user))));
r.post('/campaigns/:id(\\d+)/test', can('crm', 'edit'), manager, asyncH((req, res) => { K.sendTest(req.user, req.params.id); res.json({ ok: true }); }));
r.post('/campaigns/:id(\\d+)/schedule', can('crm', 'edit'), manager, asyncH((req, res) => {
  const out = K.scheduleCampaign(req.user, req.params.id, { at: req.body?.at || null });
  audit(req, 'Email campaign scheduled', 'email_campaign', Number(req.params.id), `${out.eligible} recipients at ${out.scheduled_at} UTC`);
  res.json(out);
}));
r.post('/campaigns/:id(\\d+)/cancel', can('crm', 'edit'), manager, asyncH((req, res) => { const out = K.cancelCampaign(req.params.id); audit(req, 'Email campaign stopped', 'email_campaign', Number(req.params.id)); res.json(out); }));
r.get('/campaigns/:id(\\d+)/report', can('crm', 'view'), manager, asyncH((req, res) => res.json(K.campaignReport(req.params.id))));
r.get('/reports', can('crm', 'view'), asyncH((req, res) => res.json({ agents: K.agentReport({ days: req.query.days, mineOnly: ownerId(req) }), campaigns: ownerId(req) ? [] : K.campaignsReport({ days: req.query.days }) })));

export default r;
