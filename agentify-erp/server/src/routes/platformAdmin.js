// Platform admin console API (mounted at /api/platform/admin). Sign-in, payment settings (Stripe keys, local payment accounts).
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { asyncH, bad, HttpError, notFound } from '../util.js';
import { platformDb, BASE_DOMAIN, isMultiTenant, getTenant, forEachTenant } from '../platform.js';
import { listAddons, saveAddon, setTenantAddon, listCoupons, saveCoupon, recordRefund, quote } from '../services/commerce.js';
import { runLifecycle } from '../services/lifecycle.js';
import { finance } from '../services/finance.js';
import { retentionDays, setRetentionDays, eligibleForDeletion, retentionState, deleteWorkspaceData, deleteWorkspacesBulk, removeWorkspaceRecordsBulk } from '../services/retention.js';
import { listAnnouncements, saveAnnouncement, setAnnouncementStatus } from '../services/announcements.js';
import { deliverAnnouncements } from '../services/announcementDelivery.js';
import { playLaunchStatus, goLivePlayLaunch } from '../services/playLaunch.js';
import { versionInfo } from '../services/version.js';
import { registry as integrationRegistry, configure as configureIntegration, test as testIntegration, disconnect as disconnectIntegration } from '../services/integrations.js';
import { marketingContent, saveMarketing, listLegal, legalDoc, saveLegal, publishLegal, listDemoRequests, updateDemoRequest } from '../services/marketing.js';
import { analyticsReport } from '../services/analytics.js';
import { resolveRange, utcStart, addDays, buckets, keyExpr } from '../services/platformMetrics.js';
import { COOKIE, login, loginMfa, changePassword, requireOperator, onPlatformHost, twofaStatus, twofaSetup, twofaEnable, twofaDisable,
  loginMeta, completeFirstChange, recoverWithCode, endSession, listSessions, revokeSession, revokeAllFor, loginHistory, mfaRequired } from '../services/platformAuth.js';
import { ROLES, PERMISSIONS, TOP_ROLES, permsOf, can, need, needAny, seesMoney, auditContext, onDenied } from '../services/platformAccess.js';
import { getSwitches, setSwitches, listRules as listEmailRules, addRule as addEmailRule, removeRule as removeEmailRule, checkEmail } from '../services/disposableEmail.js';
import { getMaintenance, setMaintenance, recentErrors } from '../services/maintenance.js';
import { getAppConfig, saveAppConfig } from '../services/appConfig.js';
import { reportList, runReport, exportReport, savedViews, saveView, deleteView, reconcile } from '../services/platformReports.js';
import { stripeView, saveStripe, stripeConfig, STRIPE_MODES, paddleView, savePaddle, paddleConfig, PADDLE_MODES, audit, getSetting, setSetting } from '../services/platformConfig.js';
import { testConnection as testPaddle } from '../services/paddle.js';
import { testConnection } from '../services/stripe.js';
import { platformGatewayList, savePlatformGateway, setPlatformGatewayEnabled, removePlatformGateway, platformCheckouts } from '../services/platformGateways.js';
import { LOCAL_METHODS } from '../services/billing.js';
import * as hifiOne from '../services/hifiOne.js';
import { runBackup, listBackups, backupDir } from '../services/backup.js';
import * as wsBackup from '../services/workspaceBackup.js';
import { dashboard, health, listNotifications, markRead, search, generateNotifications } from '../services/platformMetrics.js';
import { overview, tenantSummaries, tenantDetail, createWorkspace, extendTrial, trialAction, extendGrace, remindOwner, setOwner, userAction, setupChecklist, listAdmins, addAdmin, removeAdmin,
  updateAdmin, changeStatus, updateProfile, setEntitlements, listNotes, addNote, recordManualPayment, resendOnboarding, transactions } from '../services/platformTenants.js';
import { listPlans, savePlan, savePlanSettings, ladderInfo, switchLadder } from '../services/plansStore.js';
import { getOffer, saveOffer, publicOffer, claimedSpots } from '../services/launchOffer.js';
import { marginReport, saveMarginSettings } from '../services/planMargin.js';
import { PLAN_SETTINGS, MODULES, PRODUCTS, FEATURE_GATES, INTERVALS } from '../services/plans.js';
import { setSubscription } from '../services/billing.js';
import { caps as meetingCaps } from '../integrations/meetings.js';
import { listRegions, setRegionStatus, setRegionFlag, saveRule, reviewRule, listRules, ruleAudit, saveFx, listFx } from '../regions/admin.js';
import { subscriptionHistory } from '../services/subscriptions.js';
import mailboxRoutes from './platformMailbox.js';
import { sendProof } from '../services/billingStatements.js';
import { overview as storageOverview, syncBucket, setTotalGb, setWorkspaceQuota } from '../services/storageAlerts.js';
import { billingAddress, billingFrom, listReceipts, resendReceipt } from '../services/billingMail.js';
import emailRoutes from './platformEmail.js';
import fieldSalesRoutes from './platformFieldSales.js';
import { whatsappAccess } from '../services/whatsappAccess.js';
import { cleanWhatsappLimits } from '../services/whatsappLimits.js';
import * as support from '../services/supportDesk.js';
import { listReviews, decideReview, deleteReview, reviewPhoto } from '../services/reviews.js';
import { createWithTempPassword, resetToTempPassword, setupNeeded, completeSetup, inviteAdmin, inviteInfo, acceptInvite, requestPasswordReset, resetInfo, completePasswordReset } from '../services/platformStaff.js';
import * as cal from '../services/contentCalendar.js';
import * as blogAgent from '../services/blogAgent.js';
import * as claudeBulk from '../services/claudeBulk.js';
import * as pageSpeed from '../services/pageSpeed.js';
import * as searchConsole from '../services/searchConsole.js';
import { addPromoDrafts, promoAdded, promoFileOf, downloadName } from '../services/promoDrafts.js';
import { addReelDrafts, reelsAdded } from '../services/reelDrafts.js';
import { addTrainingDrafts, trainingAdded } from '../services/trainingDrafts.js';
import * as aiu from '../services/aiUsage.js';
import * as aiRep from '../services/aiReport.js';
import * as aiLab from '../services/aiVoiceLab.js';
import * as zAdmin from '../services/zernioAdmin.js';
import * as horde from '../services/hordeGateway.js';
import * as groq from '../services/groqGateway.js';
import * as freellm from '../services/freellmGateway.js';
import * as claude from '../services/anthropicGateway.js';
import { testAskEngine } from '../services/askAi.js';
import { saveEngineSwitches } from '../services/askOrder.js';
import * as aiPrice from '../services/aiPricing.js';
import * as aiFx from '../services/fxRate.js';
import * as aiGate from '../services/aiGate.js';
import * as aiReports from '../services/aiReports.js';
import * as brands from '../services/brands.js';
import * as partner from '../services/partnerCert.js';
import * as svcInv from '../services/serviceInvoices.js';
import * as svcBook from '../services/serviceBookings.js';
import { siteOrigin } from '../services/marketing.js';
import * as lib from '../services/sharedLibrary.js';
import { profit, saveCostConfig } from '../services/profitReport.js';
import multer from 'multer';
import fs from 'node:fs';
import { AsyncResource } from 'node:async_hooks';
import path from 'node:path';
import crypto from 'node:crypto';
import { authorizeUrl, signState, mainOrigin, redirectUri } from '../services/oauthApps.js';
import * as training from '../services/trainingYoutube.js';
import * as ytQueue from '../services/trainingQueue.js';
import { freeSitesConfig, saveFreeSites, checkFreeSitesDns } from '../services/freeSites.js';

const r = Router();
// every console request gets a request id and its IP / browser recorded with any audit row it writes
r.use(auditContext);
onDenied((op, perm, req) => audit(op?.email || 'unknown', 'permission-denied', { permission: perm, path: `${req.method} ${req.baseUrl}${req.path}` }, { outcome: 'denied' }));
const limiter = rateLimit({ windowMs: 60_000, limit: Number(process.env.LOGIN_LIMIT) || 10, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many attempts. Try again in a minute.' } });
const cookieOpts = { httpOnly: true, sameSite: 'strict', secure: process.env.NODE_ENV === 'production', maxAge: 8 * 3600 * 1000 };

r.post('/login', limiter, asyncH((req, res) => {
  if (!onPlatformHost(req)) throw new HttpError(404, 'Not found');
  if (req.headers['x-requested-with'] !== 'ERP') throw new HttpError(403, 'CSRF check failed');
  const out = login(req.body?.email, req.body?.password, loginMeta(req));
  if (out.change_token) return res.json({ must_change_password: true, change_token: out.change_token });
  if (out.mfa_token) return res.json({ mfa_required: true, mfa_token: out.mfa_token });
  res.cookie(COOKIE, out.token, cookieOpts);
  audit(out.admin.email, 'login');
  res.json(out.admin);
}));
r.post('/login/first-password', limiter, asyncH((req, res) => {
  if (!onPlatformHost(req)) throw new HttpError(404, 'Not found');
  if (req.headers['x-requested-with'] !== 'ERP') throw new HttpError(403, 'CSRF check failed');
  const out = completeFirstChange(req.body?.change_token, req.body?.password, loginMeta(req));
  if (out.mfa_token) return res.json({ mfa_required: true, mfa_token: out.mfa_token, recovery_code: out.recovery_code });
  res.cookie(COOKIE, out.token, cookieOpts);
  audit(out.admin.email, 'first-password-chosen');
  res.json({ ...out.admin, recovery_code: out.recovery_code });
}));
r.post('/login/mfa', limiter, asyncH((req, res) => {
  if (!onPlatformHost(req)) throw new HttpError(404, 'Not found');
  if (req.headers['x-requested-with'] !== 'ERP') throw new HttpError(403, 'CSRF check failed');
  const { admin, token } = loginMfa(req.body?.mfa_token, req.body?.code, loginMeta(req));
  res.cookie(COOKIE, token, cookieOpts);
  audit(admin.email, 'login (2fa)');
  res.json(admin);
}));
// ---- First-run owner setup (open only while no console account exists) and console invitations
const platformOnly = (req, write = false) => {
  if (!onPlatformHost(req)) throw new HttpError(404, 'Not found');
  if (write && req.headers['x-requested-with'] !== 'ERP') throw new HttpError(403, 'CSRF check failed');
};
r.get('/setup/status', (req, res) => { platformOnly(req); res.json({ needed: setupNeeded() }); });
r.post('/setup', limiter, asyncH((req, res) => {
  platformOnly(req, true);
  const out = completeSetup(req.body || {});
  audit(out.email, 'platform-owner-created', { via: 'setup-token' });
  res.status(201).json({ ok: true, email: out.email });
}));
r.get('/invite/:token', limiter, asyncH((req, res) => { platformOnly(req); res.json(inviteInfo(req.params.token)); }));
r.post('/invite/accept', limiter, asyncH((req, res) => {
  platformOnly(req, true);
  const out = acceptInvite(req.body || {});
  audit(out.email, 'invitation-accepted');
  res.json({ ok: true, email: out.email });
}));
// Forgotten password: the same answer whether or not the email is a console account; a stricter limit than sign-in
const resetLimiter = rateLimit({ windowMs: 15 * 60_000, limit: Number(process.env.RESET_LIMIT) || 5, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many reset requests. Try again later.' } });
r.post('/password/forgot', resetLimiter, asyncH((req, res) => {
  platformOnly(req, true);
  // fire and forget so the response time does not tell an existing account from an unknown one
  requestPasswordReset(req.body?.email, mainOrigin(req), loginMeta(req)).catch(() => {});
  res.json({ ok: true });
}));
r.post('/password/recover', resetLimiter, asyncH((req, res) => {
  platformOnly(req, true);
  const out = recoverWithCode(req.body?.email, req.body?.recovery_code, req.body?.password, loginMeta(req));
  audit(out.email, 'password-recovered', { via: 'recovery-code' });
  res.json({ ok: true, recovery_code: out.recovery_code });
}));
r.get('/password/reset/:token', limiter, asyncH((req, res) => { platformOnly(req); res.json(resetInfo(req.params.token)); }));
r.post('/password/reset', limiter, asyncH((req, res) => {
  platformOnly(req, true);
  const out = completePasswordReset(req.body || {});
  audit(out.email, 'password-reset', { via: 'email-link' });
  res.json({ ok: true });
}));
const adminOnly = (req) => { if (req.operator.via !== 'session') throw bad('Sign in as an admin to manage two-factor sign-in'); };
r.get('/2fa', requireOperator, need('self'), (req, res) => { adminOnly(req); res.json(twofaStatus(req.operator.id)); });
r.post('/2fa/setup', requireOperator, need('self'), limiter, asyncH(async (req, res) => { adminOnly(req); res.json(await twofaSetup(req.operator)); }));
r.post('/2fa/enable', requireOperator, need('self'), limiter, asyncH((req, res) => { adminOnly(req); const codes = twofaEnable(req.operator.id, req.body?.code); audit(req.operator.email, '2fa-enabled'); res.json({ ok: true, recovery_codes: codes }); }));
r.post('/2fa/disable', requireOperator, need('self'), limiter, asyncH((req, res) => { adminOnly(req); twofaDisable(req.operator.id, req.body?.password, req.body?.code); audit(req.operator.email, '2fa-disabled'); res.json({ ok: true }); }));
r.post('/logout', requireOperator, need('self'), (req, res) => { endSession(req.operator.sid); audit(req.operator.email, 'logout'); res.clearCookie(COOKIE); res.json({ ok: true }); });
r.get('/me', requireOperator, need('self'), (req, res) => {
  const role = req.operator.via === 'token' ? 'super_admin' : req.operator.role;
  res.json({ id: req.operator.id ?? null, email: req.operator.email, name: req.operator.name || null, via: req.operator.via, base_domain: BASE_DOMAIN || null, multi_tenant: isMultiTenant(),
    role, role_label: ROLES[role]?.label || role, permissions: permsOf(role), totp_enabled: !!req.operator.totp_enabled, mfa_required: mfaRequired(),
    mfa_setup_needed: req.operator.via === 'session' && mfaRequired() && !req.operator.totp_enabled, maintenance: getMaintenance().on });
});
r.post('/change-password', requireOperator, need('self'), limiter, asyncH((req, res) => {
  if (req.operator.via !== 'session') throw bad('Sign in as an admin to change a password');
  const { token } = changePassword(req.operator.id, req.body?.current, req.body?.next, loginMeta(req));
  res.cookie(COOKIE, token, cookieOpts); audit(req.operator.email, 'password-changed'); res.json({ ok: true });
}));

// ---- Stripe
const webhookUrl = (req) => `${req.protocol}://${req.get('host')}/api/platform/billing/webhook/stripe`;
r.get('/settings/stripe', requireOperator, need('billing.configure'), (req, res) => res.json({ ...stripeView(), webhook_url: webhookUrl(req) }));
r.put('/settings/stripe', requireOperator, need('billing.configure'), asyncH((req, res) => {
  const out = saveStripe(req.body || {}, req.operator.email);
  if (out.errors.length) throw bad(out.errors.join('. '), { errors: out.errors });
  res.json({ ...stripeView(), webhook_url: webhookUrl(req) });
}));
/** Read-only call to Stripe with the saved secret key for that mode, so a wrong key is found before a customer pays. */
r.post('/settings/stripe/test', requireOperator, need('billing.configure'), asyncH(async (req, res) => {
  const mode = STRIPE_MODES.includes(req.body?.mode) ? req.body.mode : stripeConfig().mode;
  const out = await testConnection(stripeConfig().modes[mode].secret_key);
  if (out.ok && out.livemode !== (mode === 'live')) return res.json({ ok: false, error: `This key is a ${out.livemode ? 'live' : 'test'} key but is saved as ${mode}` });
  res.json({ mode, ...out });
}));

// ---- Paddle (merchant of record for card orders; takes over new card checkouts from Stripe once it is set up)
const paddleWebhookUrl = (req) => `${req.protocol}://${req.get('host')}/api/platform/billing/webhook/paddle`;
const paddleOut = (req) => ({ ...paddleView(), webhook_url: paddleWebhookUrl(req), pay_url: `${mainOrigin(req)}/pay` });
r.get('/settings/paddle', requireOperator, need('billing.configure'), (req, res) => res.json(paddleOut(req)));
r.put('/settings/paddle', requireOperator, need('billing.configure'), asyncH((req, res) => {
  const out = savePaddle(req.body || {}, req.operator.email);
  if (out.errors.length) throw bad(out.errors.join('. '), { errors: out.errors });
  res.json(paddleOut(req));
}));
/** Read-only call to Paddle with the saved API key for that mode. */
r.post('/settings/paddle/test', requireOperator, need('billing.configure'), asyncH(async (req, res) => {
  const mode = PADDLE_MODES.includes(req.body?.mode) ? req.body.mode : paddleConfig().mode;
  res.json({ mode, ...(await testPaddle(paddleConfig().modes[mode].api_key, mode)) });
}));

// ---- Other online gateways for plan payments (PayPal, Tap, ...). Keys are write-only; Stripe subscriptions have their own tab above.
const gwOrigin = (req) => `${req.protocol}://${req.get('host')}`;
r.get('/settings/gateways', requireOperator, need('billing.configure'), (req, res) => res.json({ gateways: platformGatewayList(gwOrigin(req)), payments: platformCheckouts() }));
r.put('/settings/gateways/:id', requireOperator, need('billing.configure'), asyncH(async (req, res) => { await savePlatformGateway(req.params.id, req.body || {}, req.operator.email); res.json({ gateways: platformGatewayList(gwOrigin(req)), payments: platformCheckouts() }); }));
r.post('/settings/gateways/:id/enabled', requireOperator, need('billing.configure'), asyncH((req, res) => { setPlatformGatewayEnabled(req.params.id, !!req.body?.enabled, req.operator.email); res.json({ gateways: platformGatewayList(gwOrigin(req)), payments: platformCheckouts() }); }));
r.delete('/settings/gateways/:id', requireOperator, need('billing.configure'), asyncH((req, res) => { removePlatformGateway(req.params.id, req.operator.email); res.json({ gateways: platformGatewayList(gwOrigin(req)), payments: platformCheckouts() }); }));

// ---- Local payment accounts (Raast, Easypaisa, JazzCash, SadaPay, NayaPay, bank)
const accountView = (a) => ({ id: a.id, method: a.method, label: LOCAL_METHODS[a.method] || a.method, account: a.account, account_name: a.account_name, note: a.note, active: !!a.active, sort_order: a.sort_order });
const cleanAccount = (b, partial = false) => {
  const out = {};
  if (!partial || b.method !== undefined) { if (!LOCAL_METHODS[b.method]) throw bad(`Method must be one of: ${Object.keys(LOCAL_METHODS).join(', ')}`); out.method = b.method; }
  if (!partial || b.account !== undefined) { const a = String(b.account || '').trim(); if (a.length < 3 || a.length > 60) throw bad('Account number / ID is required (3 to 60 characters)'); out.account = a; }
  if (b.account_name !== undefined) out.account_name = String(b.account_name || '').trim().slice(0, 80) || null;
  if (b.note !== undefined) out.note = String(b.note || '').trim().slice(0, 200) || null;
  if (b.active !== undefined) out.active = b.active ? 1 : 0;
  if (b.sort_order !== undefined) out.sort_order = Math.trunc(Number(b.sort_order)) || 0;
  return out;
};
r.get('/payment-accounts', requireOperator, need('billing.view'), (_req, res) => res.json({ methods: LOCAL_METHODS, accounts: platformDb().prepare('SELECT * FROM payment_accounts ORDER BY sort_order, id').all().map(accountView) }));
r.post('/payment-accounts', requireOperator, need('billing.configure'), asyncH((req, res) => {
  const c = cleanAccount(req.body || {});
  const id = Number(platformDb().prepare('INSERT INTO payment_accounts(method,account,account_name,note,active,sort_order) VALUES(?,?,?,?,?,?)').run(c.method, c.account, c.account_name ?? null, c.note ?? null, c.active ?? 1, c.sort_order ?? 0).lastInsertRowid);
  audit(req.operator.email, 'payment-account-added', { id, method: c.method });
  res.status(201).json(accountView(platformDb().prepare('SELECT * FROM payment_accounts WHERE id=?').get(id)));
}));
r.put('/payment-accounts/:id', requireOperator, need('billing.configure'), asyncH((req, res) => {
  const cur = platformDb().prepare('SELECT * FROM payment_accounts WHERE id=?').get(Number(req.params.id));
  if (!cur) throw new HttpError(404, 'Account not found');
  const c = cleanAccount(req.body || {}, true);
  const keys = Object.keys(c);
  if (keys.length) platformDb().prepare(`UPDATE payment_accounts SET ${keys.map((k) => `${k}=?`).join(',')}, updated_at=datetime('now') WHERE id=?`).run(...keys.map((k) => c[k]), cur.id);
  audit(req.operator.email, 'payment-account-edited', { id: cur.id, fields: keys });
  res.json(accountView(platformDb().prepare('SELECT * FROM payment_accounts WHERE id=?').get(cur.id)));
}));
r.delete('/payment-accounts/:id', requireOperator, need('billing.configure'), asyncH((req, res) => {
  const n = platformDb().prepare('DELETE FROM payment_accounts WHERE id=?').run(Number(req.params.id)).changes;
  if (!n) throw new HttpError(404, 'Account not found');
  audit(req.operator.email, 'payment-account-deleted', { id: Number(req.params.id) });
  res.json({ ok: true });
}));

// ---- Backups
r.get('/backups', requireOperator, need('system.view'), (_req, res) => res.json({ dir: backupDir(), backups: listBackups(), keep: Number(process.env.BACKUP_KEEP) || 14, every_hours: Number(process.env.BACKUP_EVERY_HOURS) || 24, enabled: process.env.BACKUP_ENABLED !== '0', uploads: process.env.BACKUP_UPLOADS === '1' }));
r.post('/backups/run', requireOperator, need('system.manage'), limiter, asyncH((req, res) => { const out = runBackup(); audit(req.operator.email, 'backup-run', { name: out.name }); res.json(out); }));
r.get('/audit', requireOperator, need('audit.view'), (_req, res) => res.json(platformDb().prepare('SELECT * FROM platform_audit ORDER BY id DESC LIMIT 100').all()));

// ---- Free websites: the separate domain they are served from, the signup switch, and a DNS check
r.get('/free-sites', requireOperator, need('system.view'), (_req, res) => res.json(freeSitesConfig()));
r.put('/free-sites', requireOperator, need('system.manage'), asyncH((req, res) => {
  const before = freeSitesConfig();
  const out = saveFreeSites({ domain: req.body?.domain, open: req.body?.open === true }, req.operator.email);
  audit(req.operator.email, 'free-sites-settings', { domain: out.domain || null, open: out.open, previous_domain: before.domain || null });
  res.json(out);
}));
r.post('/free-sites/check-dns', requireOperator, need('system.view'), limiter, asyncH(async (_req, res) => res.json(await checkFreeSitesDns())));

// ---- Super admin: overview, workspace progress, expiry and sign-in help
r.get('/overview', requireOperator, need('dashboard.view'), (req, res) => res.json(overview(req, req.operator)));
r.get('/workspaces', requireOperator, need('workspaces.view'), (req, res) => res.json(tenantSummaries(req)));
r.post('/workspaces', requireOperator, need('workspaces.create'), asyncH((req, res) => {
  const t = createWorkspace(req.body || {}, req);
  audit(req.operator.email, 'workspace-created', { slug: t.slug });
  res.status(201).json(t);
}));
r.get('/workspaces/:id', requireOperator, need('workspaces.view'), asyncH((req, res) => res.json(tenantDetail(req.params.id, req))));
r.post('/workspaces/:id/trial', requireOperator, need('trials.manage'), asyncH((req, res) => {
  const action = req.body?.action || 'extend';
  const t = trialAction(req.params.id, { ...(req.body || {}), action }, req.operator.email);
  audit(req.operator.email, action === 'extend' ? 'trial-extended' : `trial-${action}`, { slug: t.slug, until: t.trial_ends_at, status: t.subscription_status, reason: req.body?.reason });
  res.json(tenantDetail(t.id, req));
}));
r.post('/workspaces/:id/grace', requireOperator, need('billing.manage'), asyncH((req, res) => {
  const t = extendGrace(req.params.id, req.body || {}, req.operator.email);
  audit(req.operator.email, 'grace-extended', { slug: t.slug, until: t.grace_until, reason: req.body?.reason });
  res.json(tenantDetail(t.id, req));
}));
r.post('/workspaces/:id/remind', requireOperator, need('workspaces.edit'), limiter, asyncH(async (req, res) => {
  const out = await remindOwner(req.params.id, req);
  audit(req.operator.email, 'reminder-sent', { tenant: Number(req.params.id) });
  res.json(out);
}));
r.post('/workspaces/:id/owner', requireOperator, need('workspaces.edit'), asyncH((req, res) => {
  const t = setOwner(req.params.id, req.body?.email);
  audit(req.operator.email, 'owner-changed', { slug: t.slug, owner: t.owner_email });
  res.json(tenantDetail(t.id, req));
}));
r.post('/workspaces/:id/users/:uid/:action', requireOperator, need('workspaces.support'), limiter, asyncH(async (req, res) => {
  const out = await userAction(req.params.id, req.params.uid, req.params.action, req.body || {}, req);
  // the reset link itself is never written to the audit log
  audit(req.operator.email, `support:${req.params.action}`, { tenant: Number(req.params.id), user: Number(req.params.uid) });
  res.json(out);
}));
// ---- Workspace lifecycle, profile, limits, notes and payments
r.post('/workspaces/:id/status', requireOperator, need('workspaces.suspend'), asyncH((req, res) => {
  const t = changeStatus(req.params.id, req.body || {}, req.operator.email);
  audit(req.operator.email, `workspace-${t.status}`, { slug: t.slug, reason: req.body?.reason || null });
  res.json(tenantDetail(t.id, req));
}));
r.post('/workspaces/:id/subscription', requireOperator, need('billing.manage'), asyncH((req, res) => {
  const reason = String(req.body?.reason || '').trim();
  if (reason.length < 3) throw bad('A reason is required for changing a subscription by hand');
  const before = tenantDetail(req.params.id, req);
  const t = setSubscription(Number(req.params.id), req.body || {}, { actor: req.operator.email, reason });
  audit(req.operator.email, 'subscription-set', { slug: t.slug, from: { plan: before.plan, status: before.subscription_status, period_end: before.current_period_end }, to: { plan: t.plan, status: t.subscription_status, period_end: t.current_period_end }, reason });
  res.json(tenantDetail(t.id, req));
}));
r.patch('/workspaces/:id', requireOperator, need('workspaces.edit'), asyncH((req, res) => {
  const { tenant, changed } = updateProfile(req.params.id, req.body || {});
  if (changed.length) audit(req.operator.email, 'workspace-edited', { slug: tenant.slug, fields: changed });
  res.json(tenantDetail(tenant.id, req));
}));
// ---- Storage: usage against quota per workspace, the bucket total, and a live count of the bucket. Quotas themselves are edited
// with the existing plan editor (PUT /plans/:id) and the workspace limits endpoint (PUT /workspaces/:id/entitlements).
r.get('/storage', requireOperator, need('billing.view'), asyncH(async (_req, res) => res.json(await storageOverview())));
r.post('/storage/sync', requireOperator, need('billing.manage'), asyncH(async (req, res) => {
  const out = await syncBucket(req.operator.email);
  audit(req.operator.email, 'storage-sync', { total_bytes: out.total_bytes, workspaces: out.workspaces });
  res.json({ ...out, overview: await storageOverview() });
}));
r.put('/storage/workspaces/:id', requireOperator, need('billing.manage'), asyncH(async (req, res) => {
  const t = setWorkspaceQuota(req.params.id, { mb: req.body?.storage_mb, reason: req.body?.reason }, req.operator.email);
  audit(req.operator.email, 'storage-quota-set', { slug: t.slug, storage_mb: req.body?.storage_mb ?? 'plan', reason: req.body?.reason });
  res.json(await storageOverview());
}));
r.put('/storage/total', requireOperator, need('billing.manage'), asyncH(async (req, res) => {
  const gb = setTotalGb(req.body?.total_gb, req.operator.email);
  audit(req.operator.email, 'storage-total-set', { total_gb: gb });
  res.json(await storageOverview());
}));
r.put('/workspaces/:id/entitlements', requireOperator, need('billing.manage'), asyncH((req, res) => {
  const t = setEntitlements(req.params.id, req.body || {}, req.operator.email);
  audit(req.operator.email, 'entitlements-set', { slug: t.slug, to: t.entitlements ? JSON.parse(t.entitlements) : null, reason: req.body?.reason });
  res.json(tenantDetail(t.id, req));
}));
r.get('/workspaces/:id/notes', requireOperator, need('workspaces.view'), asyncH((req, res) => res.json(listNotes(req.params.id))));
r.post('/workspaces/:id/notes', requireOperator, need('workspaces.edit'), asyncH((req, res) => {
  const out = addNote(req.params.id, req.body?.body, req.operator.email, !!req.body?.pinned);
  audit(req.operator.email, 'note-added', { tenant: Number(req.params.id) });
  res.status(201).json(out);
}));
r.post('/workspaces/:id/payments', requireOperator, need('billing.manage'), limiter, asyncH(async (req, res) => {
  const out = await recordManualPayment(req.params.id, req.body || {}, req.operator.email);
  audit(req.operator.email, 'payment-recorded', { tenant: Number(req.params.id), payment: out.id, amount: req.body?.amount, currency: req.body?.currency, method: req.body?.method });
  res.status(201).json(tenantDetail(out.tenant.id, req));
}));
r.post('/workspaces/:id/onboarding-email', requireOperator, need('workspaces.support'), limiter, asyncH(async (req, res) => {
  const out = await resendOnboarding(req.params.id, req);
  audit(req.operator.email, 'onboarding-email', { tenant: Number(req.params.id) });
  res.json(out);
}));

// ---- Plans, subscriptions and money
r.get('/plans', requireOperator, need('billing.view'), (_req, res) => res.json({ plans: listPlans(), settings: { ...PLAN_SETTINGS }, modules: MODULES, products: PRODUCTS, intervals: INTERVALS, features: Object.fromEntries(Object.entries(FEATURE_GATES).map(([k, g]) => [k, { label: g.label, service: !!g.service }])), ladder: ladderInfo() }));
// the 7-tier ladder: put it on sale (old public plans go off sale, subscribers keep them) or take it off and restore the previous sale page
r.post('/plans-ladder', requireOperator, need('billing.configure'), asyncH((req, res) => {
  const out = switchLadder(!!req.body?.on, req.operator.email);
  audit(req.operator.email, req.body?.on ? 'ladder-on' : 'ladder-off', { plans: out.plans.length });
  res.json({ ladder: out, plans: listPlans() });
}));
r.put('/plans/:id', requireOperator, need('billing.configure'), asyncH((req, res) => {
  const out = savePlan(req.params.id, req.body || {}, req.operator.email);
  audit(req.operator.email, out.changes.created ? 'plan-created' : 'plan-edited', { plan: out.plan.id, ...out.changes });
  res.json(out.plan);
}));
// ---- Content tiers: margin view and the launch offer
r.get('/plan-margin', requireOperator, need('billing.view'), (_req, res) => res.json(marginReport()));
r.put('/margin-settings', requireOperator, need('billing.configure'), asyncH((req, res) => {
  const out = saveMarginSettings(req.body || {}, req.operator.email);
  audit(req.operator.email, 'margin-settings', { keys: Object.keys(req.body || {}) });
  res.json({ settings: out, report: marginReport(out) });
}));
const offerView = () => ({ offer: getOffer(), live: publicOffer(), claimed_spots: claimedSpots() });
r.get('/launch-offer', requireOperator, need('billing.view'), (_req, res) => res.json(offerView()));
r.put('/launch-offer', requireOperator, need('billing.configure'), asyncH((req, res) => {
  const out = saveOffer(req.body || {}, req.operator.email);
  audit(req.operator.email, 'launch-offer', { on: out.on, ends_at: out.ends_at, spots: out.spots, countries: out.countries });
  res.json(offerView());
}));
r.put('/plan-settings', requireOperator, need('billing.configure'), asyncH((req, res) => {
  const out = savePlanSettings(req.body || {}, req.operator.email);
  audit(req.operator.email, 'plan-settings', out);
  res.json(out);
}));
// ---- Add-ons, coupons, refunds and the lifecycle job
r.get('/addons', requireOperator, need('billing.view'), (_req, res) => res.json(listAddons()));
r.put('/addons/:id', requireOperator, need('billing.configure'), asyncH((req, res) => {
  const out = saveAddon(req.params.id, req.body || {}, req.operator.email);
  audit(req.operator.email, 'addon-saved', { id: out.id, price: out.price, entitlements: out.entitlements, active: out.active });
  res.json(out);
}));
r.post('/workspaces/:id/addons', requireOperator, need('billing.manage'), asyncH((req, res) => {
  const reason = String(req.body?.reason || '').trim();
  if (reason.length < 3) throw bad('A reason is required for changing add-ons by hand');
  const t = tenantDetail(req.params.id, req);
  if (t.is_legacy) throw bad('The original workspace is not billed');
  const out = setTenantAddon(t.id, { ...(req.body || {}), reason }, req.operator.email);
  audit(req.operator.email, 'addon-changed', { slug: t.slug, addon: req.body?.addon_id, active: req.body?.active !== false, quantity: req.body?.quantity, reason });
  res.json(out);
}));
r.get('/coupons', requireOperator, need('billing.view'), (_req, res) => res.json(listCoupons()));
r.put('/coupons/:code', requireOperator, need('billing.configure'), asyncH((req, res) => {
  const out = saveCoupon(req.params.code, req.body || {}, req.operator.email);
  audit(req.operator.email, 'coupon-saved', { code: out.code, percent_off: out.percent_off, amount_off: out.amount_off, active: out.active });
  res.json(out);
}));
r.post('/workspaces/:id/refunds', requireOperator, need('billing.manage'), limiter, asyncH((req, res) => {
  const out = recordRefund(req.params.id, { invoice_id: req.body?.invoice_id, amount: req.body?.amount, reason: req.body?.reason, reference: req.body?.reference, provider: 'manual' }, req.operator.email);
  audit(req.operator.email, 'refund-recorded', { tenant: Number(req.params.id), invoice: out.invoice_id, amount: out.amount, currency: out.currency, reason: req.body?.reason });
  res.status(201).json(out);
}));
r.post('/quote', requireOperator, need('billing.view'), asyncH((req, res) => {
  const b = req.body || {};
  const t = b.tenant_id ? tenantDetail(b.tenant_id, req) : null;
  res.json(quote(t && !t.is_legacy ? getTenant(t.id) : null, { plan: b.plan, interval: b.interval, currency: b.currency, coupon: b.coupon, addons: b.addons }));
}));
// ---- Public website content, legal documents, demo requests and website analytics
r.get('/marketing', requireOperator, need('content.manage'), (_req, res) => res.json({ content: marketingContent(), legal: listLegal() }));
r.put('/marketing', requireOperator, need('content.manage'), asyncH((req, res) => {
  const out = saveMarketing(req.body || {}, req.operator.email);
  audit(req.operator.email, 'website-content-saved', { fields: Object.keys(req.body || {}) });
  res.json({ content: out, legal: listLegal() });
}));
r.get('/legal/:slug', requireOperator, need('content.manage'), asyncH((req, res) => res.json(legalDoc(req.params.slug))));
r.put('/legal/:slug', requireOperator, need('content.manage'), asyncH((req, res) => {
  const out = saveLegal(req.params.slug, req.body || {}, req.operator.email);
  audit(req.operator.email, 'legal-draft-saved', { doc: out.slug });
  res.json(out);
}));
r.post('/legal/:slug/publish', requireOperator, need('content.manage'), asyncH((req, res) => {
  const out = publishLegal(req.params.slug, req.body || {}, req.operator.email);
  audit(req.operator.email, 'legal-published', { doc: out.slug, version: out.version, reviewed_by: out.reviewed_by });
  res.json(out);
}));
// ---- Support desk: tickets raised by workspace users
const fileOut = (res, f) => res.set({ 'Content-Type': f.type, 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(f.name)}`, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, max-age=300' }).send(f.buffer);
r.get('/support/tickets', requireOperator, need('support.manage'), (req, res) => res.json(support.listAll(req.query)));
r.get('/support/settings', requireOperator, need('support.manage'), (_req, res) => res.json({ sla: support.getSla(), notify_email: support.notifyAddress() }));
r.put('/support/settings', requireOperator, need('support.manage'), asyncH((req, res) => {
  const sla = support.saveSla(req.body?.sla, req.operator.email);
  const notify_email = support.saveNotifyAddress(req.body?.notify_email, req.operator.email);
  audit(req.operator.email, 'support-settings-saved', { sla });
  res.json({ sla, notify_email });
}));
r.get('/support/tickets/:id(\\d+)', requireOperator, need('support.manage'), asyncH((req, res) => res.json(support.getAny(req.params.id))));
r.post('/support/tickets/:id(\\d+)/reply', requireOperator, need('support.manage'), asyncH((req, res) => {
  const out = support.staffReply(req.operator, req.params.id, req.body || {});
  audit(req.operator.email, req.body?.internal ? 'support-note' : 'support-reply', { id: Number(req.params.id) });
  res.status(201).json(out);
}));
r.put('/support/tickets/:id(\\d+)', requireOperator, need('support.manage'), asyncH((req, res) => {
  const out = support.updateTicket(req.operator, req.params.id, req.body || {});
  audit(req.operator.email, 'support-ticket-updated', { id: Number(req.params.id) });
  res.json(out);
}));
r.get('/support/tickets/:id(\\d+)/files/:fid(\\d+)', requireOperator, need('support.manage'), asyncH((req, res) => fileOut(res, support.anyFile(req.params.id, req.params.fid))));
// ---- Customer reviews sent from the website: approve before they appear, reject, or delete
r.get('/reviews', requireOperator, need('content.manage'), (req, res) => res.json(listReviews({ status: req.query.status })));
r.get('/reviews/:id/photo', requireOperator, need('content.manage'), asyncH((req, res) => {
  const p = reviewPhoto(req.params.id, { any: true });
  res.set({ 'Content-Type': p.type, 'Cache-Control': 'private, max-age=300', 'X-Content-Type-Options': 'nosniff' }).send(p.buffer);
}));
r.post('/reviews/:id/:decision(approve|reject|reset)', requireOperator, need('content.manage'), asyncH((req, res) => {
  const status = { approve: 'approved', reject: 'rejected', reset: 'pending' }[req.params.decision];
  const out = decideReview(req.params.id, status, req.operator.email);
  audit(req.operator.email, `review-${status}`, { id: out.id, name: out.name });
  res.json(out);
}));
r.delete('/reviews/:id', requireOperator, need('content.manage'), asyncH((req, res) => {
  deleteReview(req.params.id);
  audit(req.operator.email, 'review-deleted', { id: Number(req.params.id) });
  res.json({ ok: true });
}));
r.get('/demo-requests', requireOperator, need('workspaces.view'), (req, res) => res.json(listDemoRequests({ status: req.query.status })));
r.patch('/demo-requests/:id', requireOperator, need('workspaces.edit'), asyncH((req, res) => {
  const out = updateDemoRequest(req.params.id, req.body || {}, req.operator.email);
  audit(req.operator.email, 'demo-request-updated', { id: out.id, status: out.status });
  res.json(out);
}));
r.get('/analytics', requireOperator, need('analytics.view'), asyncH((req, res) => {
  const range = resolveRange(req.query);
  const report = analyticsReport({ from: utcStart(range.from), to: utcStart(addDays(range.to, 1)), buckets: buckets(range), keyExpr: (c) => keyExpr(c, range) });
  res.json({ range, ...report, ga4: { configured: !!getSetting('ga4_measurement_id') } });
}));
// ---- Regions: availability, flags, legal rules (reviewed before use), exchange rates
const regionErr = (fn) => { try { return fn(); } catch (e) { throw bad(e.message); } };
r.get('/regions', requireOperator, need('regions.support'), (_req, res) => res.json({ regions: listRegions(platformDb()), fx: listFx(platformDb()) }));
r.get('/regions/:code/rules', requireOperator, need('regions.support'), (req, res) => res.json({ rules: listRules(platformDb(), req.params.code), audit: ruleAudit(platformDb(), req.params.code) }));
r.post('/regions/:code/status', requireOperator, need('regions.manage'), asyncH((req, res) => {
  regionErr(() => setRegionStatus(platformDb(), req.params.code, req.body?.status, req.operator.email));
  audit(req.operator.email, 'region-status', { region: req.params.code, status: req.body?.status });
  res.json({ regions: listRegions(platformDb()) });
}));
r.post('/regions/:code/flags', requireOperator, need('regions.manage'), asyncH((req, res) => {
  regionErr(() => setRegionFlag(platformDb(), req.params.code, String(req.body?.flag || ''), !!req.body?.enabled, req.operator.email));
  audit(req.operator.email, 'region-flag', { region: req.params.code, flag: req.body?.flag, enabled: !!req.body?.enabled });
  res.json({ regions: listRegions(platformDb()) });
}));
r.post('/regions/:code/rules', requireOperator, need('regions.manage'), asyncH((req, res) => {
  const id = regionErr(() => saveRule(platformDb(), { ...(req.body || {}), region: req.params.code }, req.operator.email));
  audit(req.operator.email, 'region-rule-created', { region: req.params.code, id });
  res.status(201).json({ id });
}));
r.post('/regions/rules/:id/review', requireOperator, need('regions.manage'), asyncH((req, res) => {
  regionErr(() => reviewRule(platformDb(), Number(req.params.id), req.operator.email));
  audit(req.operator.email, 'region-rule-reviewed', { id: Number(req.params.id) });
  res.json({ ok: true });
}));
r.post('/fx', requireOperator, need('regions.manage'), asyncH((req, res) => {
  regionErr(() => saveFx(platformDb(), req.body || {}, req.operator.email));
  audit(req.operator.email, 'fx-rate-set', { base: req.body?.base, quote: req.body?.quote });
  res.status(201).json({ fx: listFx(platformDb()) });
}));
// ---- Meetings: the limits no workspace can go beyond
r.get('/meetings-settings', requireOperator, need('system.view'), (_req, res) => res.json(meetingCaps()));
r.put('/meetings-settings', requireOperator, need('system.manage'), asyncH((req, res) => {
  const b = req.body || {}; const num = (v, lo, hi, name) => { const n = Math.round(Number(v)); if (!(n >= lo && n <= hi)) throw bad(`${name} must be between ${lo} and ${hi}.`); return String(n); };
  if (b.max_minutes !== undefined) setSetting('meet_max_minutes_cap', num(b.max_minutes, 5, 600, 'Longest meeting (minutes)'));
  if (b.max_participants !== undefined) setSetting('meet_max_participants', num(b.max_participants, 2, 25, 'People per meeting'));
  if (b.early_join_minutes !== undefined) setSetting('meet_early_join_minutes', num(b.early_join_minutes, 0, 120, 'Early join (minutes)'));
  if (b.max_advance_days !== undefined) setSetting('meet_max_advance_days', num(b.max_advance_days, 1, 730, 'Days ahead'));
  if (b.enabled !== undefined) setSetting('meet_enabled', b.enabled ? '1' : '0');
  if (b.recording !== undefined) setSetting('meet_recording', b.recording ? '1' : '0');
  audit(req.operator.email, 'meetings-limits', { ...b });
  res.json(meetingCaps());
}));
// ---- Mailbox: read, reply and send company e-mail, the sent log and its settings (Platform Owner and Super Admin only)
// ---- Billing mail: the billing@ sender (send-only, no inbox) and the receipts sent for recorded payments
r.get('/payments/:id/proof', requireOperator, need('billing.view'), (req, res, next) => sendProof(res, req.params.id).catch(next));
r.get('/billing-mail', requireOperator, need('billing.view'), asyncH(async (req, res) => {
  res.json({ address: billingAddress(), from: billingFrom(), send_only: true, receipts: listReceipts({ limit: 100 }) });
}));
r.post('/billing-mail/receipts/:id/resend', requireOperator, need('billing.manage'), limiter, asyncH(async (req, res) => {
  const out = await resendReceipt(req.params.id);
  if (!out.found) throw new HttpError(404, 'Receipt not found');
  audit(req.operator.email, 'receipt-resent', { receipt: Number(req.params.id), sent: out.sent });
  res.json(out);
}));
r.use('/mailbox', requireOperator, need('mailbox.manage'), mailboxRoutes);
r.use('/email', requireOperator, emailRoutes);
r.use('/field-sales', requireOperator, fieldSalesRoutes);
// ---- Announcements and release notes, integrations, running version
r.get('/announcements', requireOperator, need('dashboard.view'), (_req, res) => res.json({ items: listAnnouncements(), version: versionInfo() }));
r.post('/announcements', requireOperator, need('content.manage'), asyncH((req, res) => {
  const out = saveAnnouncement(null, req.body || {}, req.operator.email);
  audit(req.operator.email, 'announcement-created', { id: out.id, title: out.title });
  res.status(201).json(out);
}));
r.put('/announcements/:id', requireOperator, need('content.manage'), asyncH((req, res) => {
  const out = saveAnnouncement(req.params.id, req.body || {}, req.operator.email);
  audit(req.operator.email, 'announcement-edited', { id: out.id });
  res.json(out);
}));
r.post('/announcements/:id/:action(publish|retire|draft)', requireOperator, need('content.manage'), asyncH((req, res) => {
  const out = setAnnouncementStatus(req.params.id, req.params.action);
  // a "notify" announcement reaches the bell (and phones) right away instead of at the next background run
  if (req.params.action === 'publish' && out.notify && out.state === 'live') setImmediate(() => { try { forEachTenant((t) => deliverAnnouncements(t)); } catch (e) { console.error('[announcements] deliver', e.message); } });
  audit(req.operator.email, `announcement-${req.params.action}`, { id: out.id, title: out.title, audience: out.audience, publish_at: out.publish_at });
  res.json(out);
}));
// Google Play launch kit: blog article + workspace announcement + website Play link, all off until Go live.
r.get('/play-launch', requireOperator, need('dashboard.view'), (_req, res) => res.json(playLaunchStatus()));
r.post('/play-launch/go-live', requireOperator, need('content.manage'), asyncH((req, res) => {
  const out = goLivePlayLaunch(req.operator.email);
  audit(req.operator.email, 'play-launch-go-live', { announcement: out.announcement?.id, blog: out.blog?.id, delivered: out.delivered });
  res.json(out);
}));
r.get('/version', requireOperator, need('dashboard.view'), (_req, res) => res.json(versionInfo()));
r.get('/integrations', requireOperator, need('system.view'), (_req, res) => res.json(integrationRegistry()));
// Hifi One connection key (Integrations page): made here, shown once, stored as a hash
r.get('/hifi-one', requireOperator, need('system.view'), (_req, res) => res.json(hifiOne.keyState()));
r.post('/hifi-one/key', requireOperator, need('integrations.manage'), limiter, (req, res) => res.json(hifiOne.makeKey(req.operator.email)));
r.delete('/hifi-one/key', requireOperator, need('integrations.manage'), (req, res) => res.json(hifiOne.removeKey(req.operator.email)));
r.put('/integrations/:id', requireOperator, need('integrations.manage'), asyncH(async (req, res) => {
  const out = await configureIntegration(req.params.id, req.body || {}, req.operator.email);
  audit(req.operator.email, 'integration-configured', { integration: req.params.id });
  res.json(out);
}));
r.post('/integrations/:id/test', requireOperator, need('integrations.manage'), limiter, asyncH(async (req, res) => {
  const out = await testIntegration(req.params.id, req.operator.email, { to: req.operator.email.includes('@') ? req.operator.email : req.body?.to, number: req.body?.number });
  audit(req.operator.email, 'integration-tested', { integration: req.params.id, ok: out.ok }, { outcome: out.ok ? 'success' : 'failed' });
  res.json(out);
}));
// ---- WhatsApp entitlement per workspace (the plan editor and the platform default are set elsewhere)
r.get('/whatsapp/tenants/:id(\\d+)', requireOperator, need('workspaces.view'), (req, res) => {
  const t = getTenant(Number(req.params.id));
  if (!t) throw new HttpError(404, 'Workspace not found');
  res.json({ override: (() => { try { return JSON.parse(t.entitlements || '{}').whatsapp || null; } catch { return null; } })(), effective: whatsappAccess(t) });
});
r.put('/whatsapp/tenants/:id(\\d+)', requireOperator, need('workspaces.edit'), asyncH((req, res) => {
  const t = getTenant(Number(req.params.id));
  if (!t) throw new HttpError(404, 'Workspace not found');
  const lim = cleanWhatsappLimits(req.body?.limits);
  const ent = (() => { try { return JSON.parse(t.entitlements || '{}') || {}; } catch { return {}; } })();
  if (lim) ent.whatsapp = lim; else delete ent.whatsapp;
  platformDb().prepare("UPDATE tenants SET entitlements=?, updated_at=datetime('now') WHERE id=?").run(Object.keys(ent).length ? JSON.stringify(ent) : null, t.id);
  audit(req.operator.email, 'whatsapp-limits-override', { slug: t.slug, cleared: !lim, enabled: lim?.enabled });
  res.json({ override: lim, effective: whatsappAccess(getTenant(t.id)) });
}));
r.delete('/integrations/:id', requireOperator, need('integrations.manage'), asyncH(async (req, res) => {
  const out = await disconnectIntegration(req.params.id, req.operator.email);
  audit(req.operator.email, 'integration-disconnected', { integration: req.params.id });
  res.json(out);
}));
// ---- Data retention and deletion (never automatic)
r.get('/retention', requireOperator, need('workspaces.view'), (_req, res) => res.json({ retention_days: retentionDays(), eligible: eligibleForDeletion().map((t) => ({ id: t.id, slug: t.slug, name: t.name, ...retentionState(t) })) }));
r.put('/retention', requireOperator, need('system.manage'), asyncH((req, res) => {
  const days = setRetentionDays(req.body?.retention_days, req.operator.email);
  audit(req.operator.email, 'retention-policy', { retention_days: days });
  res.json({ retention_days: days });
}));
r.post('/workspaces/:id/delete-data', requireOperator, need('workspaces.delete'), limiter, asyncH((req, res) => {
  if (!TOP_ROLES.includes(req.operator.role) && req.operator.via !== 'token') throw new HttpError(403, 'Only a Platform Owner or Super Admin can delete workspace data');
  const out = deleteWorkspaceData(req.params.id, req.body || {}, req.operator.email);
  audit(req.operator.email, 'workspace-data-deleted', { slug: out.slug, reason: req.body?.reason, owner_request: !!req.body?.owner_request, archive: out.archive });
  res.json(out);
}));
// ---- Full workspace backup and restore (all records and files of one workspace); Platform Owner / Super Admin only
const topOnly = (req) => { if (!TOP_ROLES.includes(req.operator.role) && req.operator.via !== 'token') throw new HttpError(403, 'Only a Platform Owner or Super Admin can make or restore a full workspace backup'); };
const backupTenant = (req) => {
  const t = getTenant(Number(req.params.id));
  if (!t) throw new HttpError(404, 'Workspace not found');
  if (t.data_deleted_at) throw new HttpError(400, 'This workspace\'s data was deleted');
  return t;
};
r.get('/workspaces/:id(\\d+)/backups', requireOperator, need('workspaces.backup'), asyncH((req, res) => {
  const t = backupTenant(req);
  res.json({ slug: t.slug, jobs: wsBackup.listJobs(t.id), keep_days: wsBackup.KEEP_DAYS(), max_upload_mb: Math.round(wsBackup.MAX_UPLOAD_BYTES() / 1048576), app_version: wsBackup.appVersion() });
}));
r.post('/workspaces/:id(\\d+)/backups', requireOperator, need('workspaces.backup'), asyncH((req, res) => {
  topOnly(req); const t = backupTenant(req);
  if (String(req.body?.reason || '').trim().length < 3) throw new HttpError(400, 'A reason is required');
  const job = wsBackup.startBackup(t, { by: req.operator.email, via: 'console', notify: req.operator.email });
  audit(req.operator.email, 'workspace-backup-started', { slug: t.slug, job: job.id, reason: req.body.reason });
  res.status(202).json(job);
}));
r.get('/workspaces/:id(\\d+)/backups/:bid(\\d+)/download', requireOperator, need('workspaces.backup'), asyncH((req, res) => {
  topOnly(req); const t = backupTenant(req);
  const { file, name } = wsBackup.downloadPath(t.id, req.params.bid);
  audit(req.operator.email, 'workspace-backup-downloaded', { slug: t.slug, job: Number(req.params.bid) });
  res.setHeader('Cache-Control', 'private, no-store');
  res.download(file, name);
}));
r.delete('/workspaces/:id(\\d+)/backups/:bid(\\d+)', requireOperator, need('workspaces.backup'), asyncH((req, res) => {
  topOnly(req); const t = backupTenant(req);
  const out = wsBackup.cancelJob(t.id, req.params.bid);
  audit(req.operator.email, 'workspace-backup-deleted', { slug: t.slug, job: out.id });
  res.json(out);
}));
const backupUpload = multer({ dest: wsBackup.incomingDir(), limits: { fileSize: wsBackup.MAX_UPLOAD_BYTES(), files: 1, fields: 10 } }).single('file');
r.post('/workspaces/:id(\\d+)/restore', requireOperator, need('workspaces.backup'), (req, res, next) => backupUpload(req, res, AsyncResource.bind((err) => {
  const drop = () => { if (req.file?.path) fs.rmSync(req.file.path, { force: true }); };
  if (err) { drop(); return next(err.code === 'LIMIT_FILE_SIZE' ? new HttpError(413, 'The file is too large') : err); }
  try {
    topOnly(req); const t = backupTenant(req);
    if (!req.file) throw new HttpError(400, 'Choose the backup file (.zip) to upload');
    const job = wsBackup.startRestoreCheck(t, req.file.path, { by: req.operator.email, via: 'console' });
    audit(req.operator.email, 'workspace-restore-uploaded', { slug: t.slug, job: job.id });
    res.status(202).json(job);
  } catch (e) { drop(); next(e); }
})));
r.post('/workspaces/:id(\\d+)/restore/:bid(\\d+)/confirm', requireOperator, need('workspaces.backup'), limiter, asyncH((req, res) => {
  topOnly(req); const t = backupTenant(req);
  if (String(req.body?.reason || '').trim().length < 5) throw new HttpError(400, 'A reason is required');
  const job = wsBackup.confirmRestore(t.id, req.params.bid, { confirmSlug: req.body?.confirm_slug, allowUnsealed: req.body?.allow_unsealed === true, by: req.operator.email, notify: t.owner_email || null });
  audit(req.operator.email, 'workspace-restored', { slug: t.slug, job: job.id, reason: req.body.reason, allow_unsealed: req.body?.allow_unsealed === true });
  res.status(202).json(job);
}));
r.post('/workspaces/delete-data-bulk', requireOperator, need('workspaces.delete'), limiter, asyncH((req, res) => {
  if (!TOP_ROLES.includes(req.operator.role) && req.operator.via !== 'token') throw new HttpError(403, 'Only a Platform Owner or Super Admin can delete workspace data');
  if (req.body?.confirm !== 'DELETE') throw new HttpError(400, 'Type DELETE to confirm');
  if (String(req.body?.reason || '').trim().length < 5) throw new HttpError(400, 'A reason is required');
  const out = deleteWorkspacesBulk(req.body?.ids, req.body || {}, req.operator.email);
  audit(req.operator.email, 'workspace-data-deleted-bulk', { deleted: out.deleted, failed: out.failed.length, reason: req.body?.reason, owner_request: !!req.body?.owner_request });
  res.json(out);
}));
r.post('/workspaces/remove-records', requireOperator, need('workspaces.delete'), limiter, asyncH((req, res) => {
  if (!TOP_ROLES.includes(req.operator.role) && req.operator.via !== 'token') throw new HttpError(403, 'Only a Platform Owner or Super Admin can remove workspace records');
  if (req.body?.confirm !== 'REMOVE') throw new HttpError(400, 'Type REMOVE to confirm');
  if (String(req.body?.reason || '').trim().length < 5) throw new HttpError(400, 'A reason is required');
  const out = removeWorkspaceRecordsBulk(req.body?.ids, req.body || {}, req.operator.email);
  audit(req.operator.email, 'workspace-records-removed', { removed: out.removed, failed: out.failed.length, reason: req.body?.reason });
  res.json(out);
}));
r.post('/lifecycle/run', requireOperator, need('system.manage'), limiter, asyncH(async (req, res) => {
  const out = await runLifecycle();
  audit(req.operator.email, 'lifecycle-run', out);
  res.json(out);
}));
r.get('/subscriptions/history', requireOperator, need('billing.view'), (req, res) => res.json(subscriptionHistory({ tenantId: req.query.tenant, limit: Number(req.query.per) || 100, offset: (Number(req.query.page) || 0) * (Number(req.query.per) || 100) })));
r.get('/transactions', requireOperator, need('billing.view'), (req, res) => res.json(transactions(req.query)));

r.get('/setup', requireOperator, need('system.view'), (req, res) => res.json(setupChecklist(req.operator)));

// ---- Dashboard, health, notifications, search
/** Payment alerts ("Payment to confirm: <amount>") only for roles that see billing. */
const visibleAlerts = (req, list) => {
  if (seesMoney(req.operator)) return list;
  const items = list.items.filter((n) => n.kind !== 'approval' && !String(n.link || '').startsWith('/platform/payments'));
  return { ...list, items, unread: items.filter((n) => !n.read && !n.resolved).length };
};
r.get('/dashboard', requireOperator, need('dashboard.view'), asyncH((req, res) => {
  const out = dashboard(req.query, req);
  // roles without financial reporting see counts and activity, never money
  if (!can(req.operator, 'finance.view')) {
    for (const k of ['mrr', 'arr', 'payments_received', 'refunds', 'net_received']) if (out.kpis[k]) out.kpis[k] = { hidden: true };
    out.charts.revenue = []; out.charts.top_workspaces = []; out.charts.recent_transactions = [];
  }
  if (!can(req.operator, 'workspaces.view')) { out.charts.top_workspaces = []; out.charts.recent_transactions = []; out.charts.recent_activity = []; }
  res.json(out);
}));
/** Revenue & subscriptions: MRR/ARR, invoiced vs collected, refunds, net, recognised revenue, movement; filterable. */
r.get('/finance', requireOperator, need('finance.view'), asyncH((req, res) => res.json(finance(req.query))));
r.get('/finance/export', requireOperator, need('finance.view'), need('workspaces.export'), asyncH(async (req, res) => {
  const f = finance(req.query);
  const rows = [];
  for (const [metric, byCur] of Object.entries(f.money)) for (const [currency, amount] of Object.entries(byCur)) rows.push({ section: 'Money', metric, currency, value: amount, definition: f.definitions[metric] || '' });
  for (const [k, v] of Object.entries({ ...f.counts, failed_payments: f.failed_payments, ...f.movement })) rows.push({ section: 'Counts', metric: k, currency: '', value: v ?? '', definition: '' });
  for (const p of f.by_plan) for (const [currency, amount] of Object.entries(p.mrr)) rows.push({ section: 'MRR by plan', metric: `${p.name} (${p.plan}), ${p.subscribers} subscribers`, currency, value: amount, definition: '' });
  const rep = { id: 'revenue-summary', title: 'Revenue & subscriptions', range: f.range, rows, columns: [['section', 'Section'], ['metric', 'Metric'], ['currency', 'Currency'], ['value', 'Value'], ['definition', 'Definition']] };
  const file = await exportReport(rep, String(req.query.format || 'csv'));
  audit(req.operator.email, 'report-exported', { report: rep.id, format: req.query.format || 'csv', filters: f.filters, from: f.range.from, to: f.range.to });
  res.setHeader('Content-Type', file.type);
  res.setHeader('Content-Disposition', `attachment; filename="${file.name}"`);
  res.setHeader('Cache-Control', 'no-store');
  res.send(file.body);
}));
r.get('/health', requireOperator, need('system.view'), (_req, res) => res.json(health()));
// The Overview home: a few headline numbers plus one live line per module, each only when the role can see that module.
r.get('/home', requireOperator, need('dashboard.view'), asyncH((req, res) => {
  const db = platformDb();
  const one = (sql, ...a) => { try { return db.prepare(sql).get(...a); } catch { return null; } };
  const out = { modules: {} };
  const d = dashboard({ range: 'month' }, req);
  const k = d.kpis || {};
  const pick = (x) => (x ? { value: x.value ?? null, link: x.link || null } : null);
  out.kpis = { total: pick(k.total_workspaces), paying: pick(k.paying_workspaces), trials: pick(k.trial_workspaces), attention: null, received: null, currency: k.currency || null };
  if (can(req.operator, 'finance.view') && k.net_received && !k.net_received.hidden) out.kpis.received = { value: k.net_received.value ?? 0, link: k.net_received.link || '/platform/transactions' };
  if (can(req.operator, 'billing.view')) {
    const p = one("SELECT COUNT(*) n FROM payment_submissions WHERE status='pending'");
    out.modules.billing = { pending: p?.n ?? 0 };
  }
  try { generateNotifications(req); } catch { /* alerts are best effort here */ }
  const alerts = visibleAlerts(req, listNotifications(req.operator.id)).items.filter((n) => !n.resolved);
  out.kpis.attention = { value: alerts.filter((n) => n.severity !== 'info').length, link: '/platform/notifications' };
  out.attention = alerts.slice(0, 6).map((n) => ({ id: n.id, severity: n.severity, title: n.title, body: n.body, link: n.link }));
  if (can(req.operator, 'support.manage')) {
    const t = one("SELECT SUM(status='open') open, SUM(status='open' AND first_response_at IS NULL) unanswered FROM support_tickets");
    out.modules.support = { open: t?.open ?? 0, unanswered: t?.unanswered ?? 0 };
  }
  if (can(req.operator, 'workspaces.view')) {
    const r2 = one("SELECT COUNT(*) n FROM demo_requests WHERE status='new'");
    out.modules.leads = { new_requests: r2?.n ?? 0 };
  }
  if (can(req.operator, 'finance.view')) {
    const today = new Date(); const day = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate())).toISOString();
    const a = one('SELECT COUNT(*) n FROM ai_usage WHERE at>=?', day);
    out.modules.ai = { calls_today: a?.n ?? 0, switched_off: aiu.flag('ai_kill_switch') };
  }
  if (can(req.operator, 'system.view')) {
    const checks = health().checks || [];
    out.modules.health = { problems: checks.filter((c) => c.state === 'unhealthy' || c.state === 'degraded').length, checks: checks.length };
  }
  out.activity = can(req.operator, 'audit.view') ? db.prepare('SELECT id, admin, action, created_at FROM platform_audit ORDER BY id DESC LIMIT 8').all() : null;
  res.json(out);
}));
r.get('/notifications', requireOperator, need('dashboard.view'), asyncH((req, res) => { generateNotifications(req); res.json(visibleAlerts(req, listNotifications(req.operator.id, { all: req.query.all === '1' }))); }));
r.post('/notifications/read', requireOperator, need('dashboard.view'), asyncH((req, res) => res.json({ marked: markRead(req.operator.id, req.body?.ids) })));
r.get('/search', requireOperator, need('dashboard.view'), (req, res) => res.json(search(req.query.q).filter((x) => seesMoney(req.operator) || !['Invoice', 'Payment'].includes(x.type))));

// ---- Audit log search (append-only; this API can only read it)
r.get('/audit/search', requireOperator, need('audit.view'), (req, res) => {
  const q = req.query, where = [], args = [];
  if (q.admin) { where.push('admin LIKE ?'); args.push(`%${q.admin}%`); }
  if (q.action) { where.push('action LIKE ?'); args.push(`%${q.action}%`); }
  if (q.target) { where.push('target LIKE ?'); args.push(`%${q.target}%`); }
  if (q.outcome) { where.push('outcome=?'); args.push(String(q.outcome)); }
  if (/^\d{4}-\d{2}-\d{2}$/.test(q.from || '')) { where.push('created_at>=?'); args.push(`${q.from} 00:00:00`); }
  if (/^\d{4}-\d{2}-\d{2}$/.test(q.to || '')) { where.push('created_at<=?'); args.push(`${q.to} 23:59:59`); }
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const per = Math.min(500, Math.max(1, Number(q.per) || 50)), page = Math.max(0, Number(q.page) || 0);
  const db = platformDb();
  res.json({ total: db.prepare(`SELECT COUNT(*) n FROM platform_audit ${w}`).get(...args).n, page, per, rows: db.prepare(`SELECT * FROM platform_audit ${w} ORDER BY id DESC LIMIT ? OFFSET ?`).all(...args, per, page * per) });
});

// ---- Sessions and sign-in history
r.get('/sessions', requireOperator, need('self'), (req, res) => {
  const all = req.query.all === '1' && can(req.operator, 'admins.manage');
  const rows = listSessions(all ? null : req.operator.id).map((s) => ({ ...s, current: !!req.operator.sid && req.operator.sid.startsWith(s.ref) }));
  res.json({ all, rows });
});
r.delete('/sessions/:ref', requireOperator, need('self'), asyncH((req, res) => {
  const any = can(req.operator, 'admins.manage');
  const n = revokeSession(req.params.ref, { adminId: any ? null : req.operator.id, by: req.operator.email });
  if (!n) throw new HttpError(404, 'Session not found');
  audit(req.operator.email, 'session-revoked', { session: req.params.ref.slice(0, 8) });
  res.json({ ok: true });
}));
r.post('/sessions/revoke-others', requireOperator, need('self'), asyncH((req, res) => {
  const n = revokeAllFor(req.operator.id, { exceptSid: req.operator.sid, by: req.operator.email });
  audit(req.operator.email, 'sessions-revoked', { count: n });
  res.json({ revoked: n });
}));
r.get('/logins', requireOperator, need('audit.view'), (req, res) => res.json(loginHistory(req.query)));
r.get('/security-settings', requireOperator, need('admins.manage'), (_req, res) => res.json({ require_2fa: mfaRequired() }));
r.put('/security-settings', requireOperator, need('admins.manage'), asyncH((req, res) => {
  const on = !!req.body?.require_2fa;
  if (on && req.operator.via === 'session' && !req.operator.totp_enabled) throw bad('Turn on two-factor sign-in for your own account first');
  platformDb().prepare("INSERT INTO platform_settings(key,value,updated_by,updated_at) VALUES('require_2fa',?,?,datetime('now')) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_by=excluded.updated_by, updated_at=excluded.updated_at").run(on ? '1' : '0', req.operator.email);
  audit(req.operator.email, on ? 'require-2fa-on' : 'require-2fa-off');
  res.json({ require_2fa: mfaRequired() });
}));

// ---- Email safety: refuse throw-away addresses and require a code at signup (services/disposableEmail.js, emailOtp.js)
r.get('/email-safety', requireOperator, need('system.view'), (_req, res) => res.json({ ...getSwitches(), ...listEmailRules() }));
r.put('/email-safety', requireOperator, need('system.manage'), asyncH((req, res) => {
  const out = setSwitches(req.body || {}, req.operator.email);
  audit(req.operator.email, 'email-safety-switches', out);
  res.json({ ...out, ...listEmailRules() });
}));
r.post('/email-safety/rules', requireOperator, need('system.manage'), asyncH((req, res) => {
  const domain = addEmailRule(req.body || {}, req.operator.email);
  audit(req.operator.email, 'email-domain-rule', { domain, action: req.body?.action });
  res.status(201).json({ ...listEmailRules(), domain });
}));
r.delete('/email-safety/rules/:domain', requireOperator, need('system.manage'), asyncH((req, res) => {
  if (!removeEmailRule(req.params.domain)) throw new HttpError(404, 'That domain is not in your list');
  audit(req.operator.email, 'email-domain-rule-removed', { domain: req.params.domain });
  res.json(listEmailRules());
}));
/** "Would this address be accepted at signup?" for support staff and for trying a domain before adding it. */
r.post('/email-safety/check', requireOperator, need('system.view'), asyncH(async (req, res) => res.json(await checkEmail(req.body?.email))));

// ---- Maintenance mode and recent errors
r.get('/maintenance', requireOperator, need('system.view'), (_req, res) => res.json(getMaintenance()));
r.put('/maintenance', requireOperator, need('system.manage'), asyncH((req, res) => {
  const out = setMaintenance(req.body || {}, req.operator.email);
  audit(req.operator.email, out.on ? 'maintenance-on' : 'maintenance-off', { reason: req.body?.reason || null });
  res.json(out);
}));
// ---- Mobile app remote configuration (colours, title, update notice)
r.get('/app-config', requireOperator, need('system.view'), (_req, res) => res.json(getAppConfig()));
r.put('/app-config', requireOperator, need('system.manage'), asyncH((req, res) => {
  const out = saveAppConfig(req.body || {}, req.operator.email);
  audit(req.operator.email, 'app-config-saved', { min: out.update.min, latest: out.update.latest });
  res.json(out);
}));
// ---- Training videos: the console library and posting to YouTube (services/trainingYoutube.js)
const videoUpload = multer({
  storage: multer.diskStorage({
    destination: (_r, _f, cb) => fs.mkdir(training.UPLOADS, { recursive: true }, (e) => cb(e, training.UPLOADS)),
    filename: (_r, f, cb) => cb(null, crypto.randomBytes(16).toString('hex') + path.extname(f.originalname).toLowerCase()),
  }),
  limits: { fileSize: 500 * 1024 * 1024, files: 1, fields: 12 },
  fileFilter: (_r, f, cb) => (['.mp4', '.webm', '.mov'].includes(path.extname(f.originalname).toLowerCase()) && /^video\//.test(f.mimetype) ? cb(null, true) : cb(bad('Choose a video file (MP4, WebM or MOV)'))),
});
// ---- Blog agent: daily AI-written blog drafts that a person approves before they appear on /blog
r.get('/blog-agent', requireOperator, need('content.manage'), (_req, res) => res.json({ ...blogAgent.overview(), can_edit_keys: can(_req.operator, 'system.manage') }));
r.put('/blog-agent/settings', requireOperator, need('content.manage'), asyncH((req, res) => {
  const b = req.body || {};
  if ((b.tavily_key !== undefined || b.unsplash_key !== undefined || b.auto_publish != null) && !can(req.operator, 'system.manage')) throw new HttpError(403, 'Only a Super Admin can change keys or auto-publish');
  const out = blogAgent.saveSettings(b, req.operator.email);
  audit(req.operator.email, 'blog-agent-settings', { fields: Object.keys(b).filter((k) => !/key/.test(k)), keys_changed: Object.keys(b).filter((k) => /key/.test(k)) });
  res.json(out);
}));
r.get('/blog-agent/search-console', requireOperator, need('content.manage'), asyncH(async (req, res) => {
  const st = searchConsole.status();
  if (!st.connected) return res.json({ ...st });
  try { res.json({ ...st, report: await searchConsole.report({ fresh: req.query.fresh === '1' }) }); } catch (e) { res.json({ ...st, error: e.message }); }
}));
r.put('/blog-agent/search-console', requireOperator, need('system.manage'), asyncH((req, res) => {
  const b = req.body || {}; const out = searchConsole.save({ json: b.json, site: b.site }, req.operator.email);
  audit(req.operator.email, 'blog-agent-search-console', { connected: out.connected, site: out.site }); res.json(out);
}));
r.get('/blog-agent/pagespeed', requireOperator, need('content.manage'), (_req, res) => res.json({ key: pageSpeed.status(), pages: pageSpeed.pages() }));
r.put('/blog-agent/pagespeed', requireOperator, need('system.manage'), asyncH((req, res) => {
  const out = pageSpeed.saveKey((req.body || {}).key, req.operator.email); audit(req.operator.email, 'blog-agent-pagespeed-key', { set: out.set }); res.json(out);
}));
r.post('/blog-agent/pagespeed/check', requireOperator, need('content.manage'), asyncH(async (req, res) => res.json(await pageSpeed.check((req.body || {}).url, { fresh: !!(req.body || {}).fresh }))));
r.post('/blog-agent/run', requireOperator, need('content.manage'), asyncH(async (req, res) => {
  const out = await blogAgent.runBlogAgent({ force: true, by: req.operator.email });
  audit(req.operator.email, 'blog-agent-run', { made: out.made?.length || 0, errors: out.errors?.length || 0 });
  res.json({ ...out, ...blogAgent.overview() });
}));
// one-off bulk jobs on the platform Claude key (services/claudeBulk.js)
r.get('/claude-bulk', requireOperator, need('content.manage'), (_req, res) => res.json(claudeBulk.status()));
r.post('/claude-bulk/blog', requireOperator, need('content.manage'), asyncH((req, res) => { const out = claudeBulk.startBlog(req.body || {}, req.operator.email); audit(req.operator.email, 'claude-bulk-blog', { target: req.body?.target, budget: req.body?.budget_usd }); res.json(out); }));
r.post('/claude-bulk/cards', requireOperator, need('content.manage'), asyncH((req, res) => { const out = claudeBulk.startCards(req.body || {}); audit(req.operator.email, 'claude-bulk-cards', { features: req.body?.features?.length, budget: req.body?.budget_usd }); res.json(out); }));
r.post('/claude-bulk/:kind(blog|cards)/stop', requireOperator, need('content.manage'), (req, res) => res.json(claudeBulk.stop(req.params.kind)));
r.get('/claude-bulk/cards/all', requireOperator, need('content.manage'), (_req, res) => res.json(claudeBulk.listCards()));
r.post('/blog-agent/bulk', requireOperator, need('content.manage'), asyncH((req, res) => { const b = req.body || {}; const out = blogAgent.bulkDecide(b.ids, b.action, req.operator.email); audit(req.operator.email, `blog-agent-bulk-${b.action}`, { changed: out.changed }); res.json({ ...out, ...blogAgent.overview() }); }));
r.get('/blog-agent/posts/:id', requireOperator, need('content.manage'), asyncH((req, res) => res.json(blogAgent.getDraft(req.params.id))));
r.put('/blog-agent/posts/:id', requireOperator, need('content.manage'), asyncH((req, res) => { const p = blogAgent.editDraft(req.params.id, req.body || {}); audit(req.operator.email, 'blog-agent-edited', { id: p.id }); res.json(p); }));
r.post('/blog-agent/posts/:id/:action(publish|unpublish|reject)', requireOperator, need('content.manage'), asyncH((req, res) => {
  const p = blogAgent.decide(req.params.id, req.params.action, req.operator.email); audit(req.operator.email, `blog-agent-${req.params.action}`, { id: p.id, slug: p.slug }); res.json(p);
}));
r.delete('/blog-agent/posts/:id', requireOperator, need('content.manage'), asyncH((req, res) => { blogAgent.removeDraft(req.params.id); audit(req.operator.email, 'blog-agent-deleted', { id: Number(req.params.id) }); res.json({ ok: true }); }));
// ---- Content calendar (Agentify's own marketing posts); the Social Media Manager role works only here
r.get('/content', requireOperator, need('content.calendar'), (_req, res) => res.json({ ...cal.overview(), can_edit_limits: can(_req.operator, 'system.manage'), ai: aiu.aiStatus(), ready_made: { promo: promoAdded(), reels: reelsAdded('first'), reels2: reelsAdded('second'), reels3: reelsAdded('third'), training: trainingAdded() } }));
r.post('/content/posts', requireOperator, need('content.calendar'), asyncH((req, res) => { const p = cal.createPost(req.body || {}, req.operator.email); audit(req.operator.email, 'content-post-created', { id: p.id, channel: p.channel }); res.status(201).json(p); }));
r.put('/content/posts/:id', requireOperator, need('content.calendar'), asyncH((req, res) => { const p = cal.updatePost(req.params.id, req.body || {}, req.operator.email); audit(req.operator.email, 'content-post-edited', { id: p.id }); res.json(p); }));
r.post('/content/posts/:id/schedule', requireOperator, need('content.calendar'), asyncH((req, res) => {
  const p = cal.schedulePost(req.params.id, req.body?.scheduled_at, req.operator.email, { override: !!req.body?.override && can(req.operator, 'system.manage') });
  audit(req.operator.email, 'content-post-scheduled', { id: p.id, at: p.scheduled_at }); res.json(p);
}));
r.post('/content/posts/:id/unschedule', requireOperator, need('content.calendar'), asyncH((req, res) => { res.json(cal.unschedulePost(req.params.id)); }));
r.post('/content/posts/:id/posted', requireOperator, need('content.calendar'), asyncH((req, res) => {
  const out = cal.markPosted(req.params.id, req.body || {}, req.operator.email, { override: false });
  audit(req.operator.email, 'content-post-recorded-posted', { id: out.post.id, channel: out.post.channel }); res.json(out);
}));
r.post('/content/posts/:id/cancel', requireOperator, need('content.calendar'), asyncH((req, res) => { const p = cal.cancelPost(req.params.id); audit(req.operator.email, 'content-post-canceled', { id: p.id }); res.json(p); }));
r.delete('/content/posts/:id', requireOperator, need('content.calendar'), asyncH((req, res) => { const gone = cal.deletePost(req.params.id); audit(req.operator.email, 'content-post-deleted', { id: gone.id, status: gone.status, channel: gone.channel }); res.json({ ok: true }); }));
r.get('/content/posts/:id/media', requireOperator, need('content.calendar'), asyncH((req, res) => {
  const p = cal.getPost(req.params.id);
  if (!p.media_url) throw bad('This post has no image or video');
  const f = promoFileOf(p);
  if (req.query.inline) { // Watch / Preview: stream in the page (sendFile answers range requests, so seeking works on phones)
    if (f) return res.sendFile(f, { headers: { 'Content-Disposition': 'inline', 'Cache-Control': 'private, max-age=300' } });
    return res.redirect(p.media_url);
  }
  audit(req.operator.email, 'content-media-downloaded', { id: p.id });
  if (f) return res.download(f, downloadName(p.title, f));
  res.redirect(p.media_url); // a file hosted elsewhere: open it from its own address
}));
r.post('/content/promo-drafts', requireOperator, need('content.calendar'), asyncH((req, res) => {
  const out = addPromoDrafts(`${req.protocol}://${req.get('host')}`, req.operator.email);
  audit(req.operator.email, 'content-promo-drafts-added', { added: out.added.length, skipped: out.skipped.length }); res.status(201).json(out);
}));
r.post('/content/training-drafts', requireOperator, need('content.calendar'), asyncH((req, res) => {
  const out = addTrainingDrafts(`${req.protocol}://${req.get('host')}`, req.operator.email);
  audit(req.operator.email, 'content-training-drafts-added', { added: out.added.length, skipped: out.skipped.length }); res.status(201).json(out);
}));
r.post('/content/reel-drafts', requireOperator, need('content.calendar'), asyncH((req, res) => {
  const out = addReelDrafts(`${req.protocol}://${req.get('host')}`, req.operator.email);
  audit(req.operator.email, 'content-reel-drafts-added', { added: out.added.length, skipped: out.skipped.length, unscheduled: out.unscheduled.length }); res.status(201).json(out);
}));
r.post('/content/reel-drafts-2', requireOperator, need('content.calendar'), asyncH((req, res) => {
  const out = addReelDrafts(`${req.protocol}://${req.get('host')}`, req.operator.email, 'second');
  audit(req.operator.email, 'content-reel-drafts-2-added', { added: out.added.length, skipped: out.skipped.length, unscheduled: out.unscheduled.length }); res.status(201).json(out);
}));
r.post('/content/reel-drafts-3', requireOperator, need('content.calendar'), asyncH((req, res) => {
  const out = addReelDrafts(`${req.protocol}://${req.get('host')}`, req.operator.email, 'third');
  audit(req.operator.email, 'content-reel-drafts-3-added', { added: out.added.length, skipped: out.skipped.length, unscheduled: out.unscheduled.length }); res.status(201).json(out);
}));
r.post('/content/ai-draft', requireOperator, need('content.calendar'), asyncH(async (req, res) => {
  const b = req.body || {};
  if (!cal.CHANNELS[b.channel]) throw bad('Choose a channel');
  const d = await aiu.draftPost({ channel: cal.CHANNELS[b.channel], topic: b.topic, tone: b.tone, language: b.language }, req.operator.email);
  const post = cal.createPost({ title: d.title, body: d.body, channel: b.channel, source: 'ai' }, req.operator.email);
  audit(req.operator.email, 'content-ai-draft', { id: post.id, channel: post.channel }); res.status(201).json(post);
}));
// ---- AI usage and credits (Agentify's own Gemini connection, and what workspaces use)
r.get('/ai/usage', requireOperator, need('finance.view'), (_req, res) => res.json(aiu.report()));
r.get('/profit', requireOperator, need('finance.view'), asyncH((req, res) => res.json(profit(req.query))));
r.put('/profit/config', requireOperator, need('billing.configure'), asyncH((req, res) => { const c = saveCostConfig(req.body || {}, req.operator.email); audit(req.operator.email, 'cost-config-changed', {}); res.json(c); }));
r.get('/ai/overview', requireOperator, need('finance.view'), (_req, res) => { aiFx.refreshIfStale(); res.json(aiRep.overview()); });
r.put('/ai/prices/:feature', requireOperator, need('integrations.manage'), asyncH((req, res) => { const v = aiPrice.setOverride(req.params.feature, req.body?.usd, req.operator.email); audit(req.operator.email, 'ai-price-changed', { feature: req.params.feature }); res.json(v); }));
r.put('/ai/fx', requireOperator, need('integrations.manage'), asyncH((req, res) => { const v = aiFx.saveFxSettings(req.body || {}, req.operator.email); audit(req.operator.email, 'ai-fx-changed', { live: v.live_enabled, source: v.source }); res.json(v); }));
r.post('/ai/fx/refresh', requireOperator, need('integrations.manage'), asyncH(async (_req, res) => { await aiFx.refreshLive(); res.json(aiFx.getRate()); }));
r.put('/ai/workspaces/:id(\\d+)/credits', requireOperator, need('integrations.manage'), asyncH((req, res) => { const v = aiGate.setCredits(req.params.id, req.body || {}, req.operator.email); audit(req.operator.email, 'ai-credits-changed', { tenant_id: Number(req.params.id), topup: req.body?.add_topup ?? null, monthly: req.body?.monthly_credits ?? null }); res.json(v); }));
r.put('/ai/azure', requireOperator, need('integrations.manage'), asyncH((req, res) => { const v = aiRep.saveAzure(req.body || {}, req.operator.email); audit(req.operator.email, 'ai-azure-changed', { key_changed: !!req.body?.key && !/^•/.test(req.body.key), region: v.region }); res.json(v); }));
r.put('/ai/horde', requireOperator, need('integrations.manage'), asyncH((req, res) => { const v = horde.saveHorde(req.body || {}, req.operator.email); audit(req.operator.email, 'ai-horde-changed', { key_changed: !!req.body?.key && !/^•/.test(req.body.key), order: v.provider_order }); res.json(v); }));
r.post('/ai/horde/test', requireOperator, need('integrations.manage'), asyncH(async (req, res) => { const v = await horde.hordeTest(); audit(req.operator.email, 'ai-horde-tested', {}); res.json(v); }));
r.delete('/ai/horde/key', requireOperator, need('integrations.manage'), (req, res) => { horde.removeHordeKey(); audit(req.operator.email, 'ai-horde-key-removed', {}); res.json(horde.hordeStatus()); });
r.put('/ai/groq', requireOperator, need('integrations.manage'), asyncH((req, res) => { const v = groq.saveGroq(req.body || {}, req.operator.email); audit(req.operator.email, 'ai-groq-changed', { key_changed: !!req.body?.key && !/^•/.test(req.body.key), enabled: v.enabled }); res.json(v); }));
r.put('/ai/anthropic', requireOperator, need('integrations.manage'), asyncH((req, res) => { const v = claude.saveAnthropic(req.body || {}, req.operator.email); audit(req.operator.email, 'ai-anthropic-changed', { key_changed: !!req.body?.key && !/^•/.test(req.body.key), enabled: v.enabled }); res.json(v); }));
r.post('/ai/anthropic/test', requireOperator, need('integrations.manage'), asyncH(async (req, res) => { const v = await claude.anthropicTest(); audit(req.operator.email, 'ai-anthropic-tested', {}); res.json(v); }));
r.delete('/ai/anthropic/key', requireOperator, need('integrations.manage'), (req, res) => { claude.removeAnthropicKey(); audit(req.operator.email, 'ai-anthropic-key-removed', {}); res.json(claude.anthropicStatus()); });
r.put('/ai/ask-engines', requireOperator, need('integrations.manage'), asyncH((req, res) => { const v = saveEngineSwitches(req.body || {}, req.operator.email); audit(req.operator.email, 'ai-ask-engines-switched', v); res.json(v); }));
r.post('/ai/ask-engine/test', requireOperator, need('integrations.manage'), asyncH(async (req, res) => { const v = await testAskEngine(String(req.body?.engine || '')); audit(req.operator.email, 'ai-ask-engine-tested', { engine: v.engine, ok: v.ok }); res.json(v); }));
r.post('/ai/groq/test', requireOperator, need('integrations.manage'), asyncH(async (req, res) => { const v = await groq.groqTest(); audit(req.operator.email, 'ai-groq-tested', {}); res.json(v); }));
r.delete('/ai/groq/key', requireOperator, need('integrations.manage'), (req, res) => { groq.removeGroqKey(); audit(req.operator.email, 'ai-groq-key-removed', {}); res.json(groq.groqStatus()); });
// FreeLLMAPI: extra AI provider (key, address, switches, per-workspace "allow workspace data")
r.get('/ai/freellm', requireOperator, need('finance.view'), (_req, res) => res.json({ ...freellm.freellmStatus(), workspaces: freellm.workspaceList() }));
r.put('/ai/freellm', requireOperator, need('integrations.manage'), asyncH((req, res) => { const v = freellm.saveFreellm(req.body || {}, req.operator.email); audit(req.operator.email, 'ai-freellm-changed', { key_changed: !!req.body?.key && !/^•/.test(req.body.key), enabled: v.enabled, master_off: v.tenant_data_master_off, features: v.features }); res.json(v); }));
r.post('/ai/freellm/test', requireOperator, need('integrations.manage'), asyncH(async (req, res) => { const v = await freellm.freellmTest(); audit(req.operator.email, 'ai-freellm-tested', {}); res.json(v); }));
r.delete('/ai/freellm/key', requireOperator, need('integrations.manage'), (req, res) => { freellm.removeFreellmKey(); audit(req.operator.email, 'ai-freellm-key-removed', {}); res.json(freellm.freellmStatus()); });
r.post('/ai/freellm/try', requireOperator, need('integrations.manage'), asyncH(async (req, res) => {
  const kind = String(req.body?.kind || ''), prompt = String(req.body?.prompt || '').trim().slice(0, 500);
  if (!prompt) throw bad('Write a short description first.');
  if (kind === 'image') { const r = await freellm.freellmImage({ prompt, feature: 'creative_post' }); audit(req.operator.email, 'ai-freellm-try-image', {}); return res.json({ kind, mime: r.mime, data: r.data }); }
  if (kind === 'video') { const r = await freellm.freellmVideo({ prompt, seconds: 6, feature: 'creative_video' }); if (r.buf.length > 25 * 1024 * 1024) throw bad('The test clip was too large to show here.'); audit(req.operator.email, 'ai-freellm-try-video', {}); return res.json({ kind, mime: 'video/mp4', data: r.buf.toString('base64'), routed: r.routed }); }
  throw bad('Choose image or video.');
}));
r.get('/ai/freellm/workspaces/:id(\\d+)', requireOperator, need('finance.view'), (req, res) => res.json(freellm.tenantDataStatus(req.params.id)));
r.put('/ai/freellm/workspaces/:id(\\d+)', requireOperator, need('integrations.manage'), asyncH((req, res) => res.json(freellm.setTenantData(req.params.id, { on: !!req.body?.on, confirm: req.body?.confirm === true }, req.operator.email))));
r.get('/ai/voices', requireOperator, need('finance.view'), (_req, res) => res.json(aiRep.voicesView()));
r.put('/ai/voices', requireOperator, need('integrations.manage'), asyncH((req, res) => { const v = aiRep.saveVoices(req.body || {}, req.operator.email); audit(req.operator.email, 'ai-voices-changed', {}); res.json(v); }));
r.post('/ai/azure/test', requireOperator, need('integrations.manage'), asyncH(async (req, res) => res.json(await aiRep.testAzure(req.operator.email))));
// Social posting through Zernio (key, billing mode, caps, workspaces, own test accounts)
const origin = (req) => `${req.headers['x-forwarded-proto'] || req.protocol}://${req.get('host')}`;
r.get('/social/zernio', requireOperator, need('finance.view'), (req, res) => res.json(zAdmin.overview(origin(req))));
r.put('/social/zernio', requireOperator, need('integrations.manage'), (req, res) => { zAdmin.save(req.body || {}, req.operator.email); audit(req.operator.email, 'zernio-settings-changed', {}); res.json(zAdmin.overview(origin(req))); });
r.delete('/social/zernio/key', requireOperator, need('integrations.manage'), (req, res) => { zAdmin.removeKey(req.operator.email); audit(req.operator.email, 'zernio-key-removed', {}); res.json(zAdmin.overview(origin(req))); });
r.post('/social/zernio/test', requireOperator, need('integrations.manage'), asyncH(async (_req, res) => res.json(await zAdmin.test())));
r.put('/social/zernio/caps', requireOperator, need('integrations.manage'), (req, res) => { zAdmin.saveCapsFor(req.body || {}, req.operator.email); audit(req.operator.email, 'zernio-caps-changed', {}); res.json(zAdmin.overview(origin(req))); });
r.put('/social/zernio/workspaces', requireOperator, need('integrations.manage'), (req, res) => { zAdmin.saveWorkspaces(req.body?.ids, req.operator.email); audit(req.operator.email, 'zernio-workspaces-changed', {}); res.json(zAdmin.overview(origin(req))); });
r.post('/social/zernio/webhook', requireOperator, need('integrations.manage'), asyncH(async (req, res) => { await zAdmin.setupWebhook(origin(req), req.operator.email); audit(req.operator.email, 'zernio-webhook-registered', {}); res.json(zAdmin.overview(origin(req))); }));
r.get('/social/zernio/own', requireOperator, need('finance.view'), asyncH(async (_req, res) => res.json({ accounts: await zAdmin.ownAccounts() })));
r.post('/social/zernio/own/connect', requireOperator, need('integrations.manage'), asyncH(async (req, res) => res.json({ url: await zAdmin.ownConnect(String(req.body?.platform || ''), origin(req)) })));
r.post('/social/zernio/own/test-post', requireOperator, need('integrations.manage'), asyncH(async (req, res) => { const out = await zAdmin.ownTestPost(req.body || {}); audit(req.operator.email, 'zernio-test-post', {}); res.json(out); }));
// Voice test lab (Punjabi is tested here first and not offered to workspaces)
r.get('/ai/lab/voices', requireOperator, need('finance.view'), asyncH(async (_req, res) => res.json({ ...(await aiLab.voices('punjabi')), clip: aiLab.clipCost() })));
r.post('/ai/lab/voice', requireOperator, need('integrations.manage'), asyncH(async (req, res) => { const out = await aiLab.speakLine(req.body || {}); audit(req.operator.email, 'ai-lab-voice', {}); res.json(out); }));
r.post('/ai/lab/clip', requireOperator, need('integrations.manage'), asyncH(async (req, res) => { const out = await aiLab.startClip(req.body || {}); audit(req.operator.email, 'ai-lab-clip', {}); res.json(out); }));
r.get('/ai/lab/clip', requireOperator, need('finance.view'), asyncH(async (req, res) => res.json(await aiLab.clipStatus(String(req.query.operation || '')))));
r.post('/ai/voices/preview', requireOperator, need('integrations.manage'), asyncH(async (req, res) => res.json(await aiRep.previewVoice(req.body?.lang, req.body?.voice))));
r.delete('/ai/azure/key', requireOperator, need('integrations.manage'), (req, res) => { aiRep.removeAzureKey(); audit(req.operator.email, 'ai-azure-key-removed', {}); res.json(aiRep.azureStatus()); });
r.get('/ai/reports', requireOperator, need('finance.view'), (req, res) => res.json(aiReports.listReports({ handled: req.query.handled === '1' })));
r.put('/ai/reports/:id(\\d+)', requireOperator, need('integrations.manage'), asyncH((req, res) => { const v = aiReports.handleReport(req.params.id, req.operator.email, req.body?.handled !== false); audit(req.operator.email, 'ai-report-handled', { id: v.id, status: v.status }); res.json(v); }));
r.get('/ai/controls', requireOperator, need('finance.view'), (_req, res) => res.json(aiu.controls()));
r.put('/ai/controls', requireOperator, need('integrations.manage'), asyncH((req, res) => { const v = aiu.saveControls(req.body || {}, req.operator.email); audit(req.operator.email, 'ai-controls-changed', { fields: Object.keys(req.body || {}) }); if ('kill_switch' in (req.body || {})) audit(req.operator.email, 'ai-kill-switch', { state: req.body.kill_switch ? 'off' : 'on' }); res.json(v); }));
r.put('/ai/workspaces/:id(\\d+)', requireOperator, need('integrations.manage'), asyncH((req, res) => {
  const w = aiu.saveWorkspaceAi(req.params.id, req.body || {}, req.operator.email);
  audit(req.operator.email, 'workspace-ai-changed', { slug: w.slug, ai_enabled: w.ai_enabled, daily_call_limit: w.daily_call_limit }); res.json(w);
}));
// ---- Brand groups: workspaces of one owner sharing a logo and colours (nothing else is shared)
// ---- partner certificates (printable certificate + shareable badges for paid workspaces)
r.get('/partner-certificates', requireOperator, need('workspaces.view'), (_req, res) => res.json(partner.overview()));
r.put('/partner-certificates/settings', requireOperator, need('workspaces.edit'), (req, res) => { const on = partner.setSelfServe(!!req.body?.self_serve, req.operator.email); audit(req.operator.email, 'partner-certificates-self-serve', { on }); res.json({ self_serve: on }); });
r.post('/partner-certificates', requireOperator, need('workspaces.edit'), asyncH((req, res) => {
  const c = partner.issueFor(req.body?.tenant_id, { by: req.operator.email, source: 'console', display_name: req.body?.display_name, location: req.body?.location });
  audit(req.operator.email, 'partner-certificate-issued', { cert: c.cert_no, workspace: c.workspace }); res.status(201).json(c);
}));
r.put('/partner-certificates/:id(\\d+)', requireOperator, need('workspaces.edit'), asyncH((req, res) => { const c = partner.updateDetails(req.params.id, req.body || {}); audit(req.operator.email, 'partner-certificate-edited', { cert: c.cert_no }); res.json(c); }));
r.post('/partner-certificates/:id(\\d+)/revoke', requireOperator, need('workspaces.edit'), asyncH((req, res) => { const c = partner.revoke(req.params.id, req.operator.email, req.body?.reason); audit(req.operator.email, 'partner-certificate-withdrawn', { cert: c.cert_no, reason: c.revoke_reason }); res.json(c); }));
r.post('/partner-certificates/:id(\\d+)/reinstate', requireOperator, need('workspaces.edit'), asyncH((req, res) => { const c = partner.reinstate(req.params.id); audit(req.operator.email, 'partner-certificate-reinstated', { cert: c.cert_no }); res.json(c); }));
r.get('/partner-certificates/:id(\\d+)/certificate.pdf', requireOperator, need('workspaces.view'), asyncH(async (req, res) => {
  const c = partner.getCertificate(req.params.id); if (!c) throw notFound('Certificate not found');
  res.setHeader('Content-Type', 'application/pdf'); res.setHeader('Content-Disposition', `attachment; filename="${c.cert_no}.pdf"`); res.send(await partner.certificatePdf(c, siteOrigin(req)));
}));
r.get('/partner-certificates/:id(\\d+)/badge/:kind.svg', requireOperator, need('workspaces.view'), asyncH((req, res) => {
  const c = partner.getCertificate(req.params.id); if (!c) throw notFound('Certificate not found');
  res.type('image/svg+xml').send(partner.badgeSvg(c, siteOrigin(req), req.params.kind, req.query.theme === 'light' ? 'light' : 'midnight'));
}));

// ---- client invoices for services (subscription, setup, training, support, customisation ...) and the client's feedback
const sendInvoicePdf = async (res, inv, buf) => { res.setHeader('Content-Type', 'application/pdf'); res.setHeader('Content-Disposition', `inline; filename="${String(inv.number).replace(/[^\w.-]/g, '_')}.pdf"`); res.setHeader('X-Content-Type-Options', 'nosniff'); res.send(await buf); };
r.get('/service-billing', requireOperator, need('billing.view'), (req, res) => res.json(svcInv.consoleOverview({ tenant_id: req.query.tenant_id })));
r.get('/service-billing/next-number', requireOperator, need('billing.view'), (req, res) => res.json({ number: svcInv.nextNumber(req.query.date) }));
r.put('/service-billing/profile', requireOperator, need('billing.configure'), asyncH((req, res) => { const p = svcInv.saveProfile(req.body || {}, req.operator.email); audit(req.operator.email, 'service-invoice-profile-changed', { fields: Object.keys(req.body || {}) }); res.json(p); }));
r.post('/service-billing/charges', requireOperator, need('billing.manage'), asyncH((req, res) => {
  const c = svcInv.addCharge(req.body?.tenant_id, req.body || {}, req.operator.email);
  audit(req.operator.email, 'service-charge-logged', { tenant: c.tenant_id, id: c.id, service: c.service, amount: c.amount, currency: c.currency }); res.status(201).json(c);
}));
r.put('/service-billing/charges/:id(\\d+)', requireOperator, need('billing.manage'), asyncH((req, res) => { const c = svcInv.updateCharge(req.params.id, req.body || {}); audit(req.operator.email, 'service-charge-edited', { tenant: c.tenant_id, id: c.id, amount: c.amount }); res.json(c); }));
r.delete('/service-billing/charges/:id(\\d+)', requireOperator, need('billing.manage'), asyncH((req, res) => { const c = svcInv.removeCharge(req.params.id); audit(req.operator.email, 'service-charge-removed', { tenant: c.tenant_id, id: c.id, amount: c.amount }); res.json({ ok: true }); }));
r.post('/service-billing/preview', requireOperator, need('billing.view'), asyncH(async (req, res) => sendInvoicePdf(res, { number: 'preview' }, svcInv.previewPdf(req.body || {}))));
r.post('/service-billing/invoices', requireOperator, need('billing.manage'), limiter, asyncH((req, res) => {
  const i = svcInv.issueInvoice(req.body || {}, req.operator.email);
  audit(req.operator.email, 'service-invoice-issued', { tenant: i.tenant_id, number: i.number, total: i.total, currency: i.currency, status: i.status }); res.status(201).json(i);
}));
r.post('/service-billing/invoices/:id(\\d+)/paid', requireOperator, need('billing.manage'), asyncH((req, res) => {
  const i = svcInv.setPaid(req.params.id, req.body || {}, req.operator.email);
  audit(req.operator.email, i.status === 'paid' ? 'service-invoice-paid' : 'service-invoice-unpaid', { tenant: i.tenant_id, number: i.number, method: i.paid_method, reference: i.paid_reference }); res.json(i);
}));
r.post('/service-billing/invoices/:id(\\d+)/void', requireOperator, need('billing.manage'), asyncH((req, res) => {
  const i = svcInv.voidInvoice(req.params.id, req.body?.reason, req.operator.email);
  audit(req.operator.email, 'service-invoice-cancelled', { tenant: i.tenant_id, number: i.number, reason: i.void_reason }); res.json(i);
}));
r.get('/service-billing/invoices/:id(\\d+)/pdf', requireOperator, need('billing.view'), asyncH(async (req, res) => { const i = svcInv.getInvoice(req.params.id); return sendInvoicePdf(res, i, svcInv.invoicePdf(i)); }));
// ---- self-service bookings (training, demos, support sessions): the approval queue, the team calendar and the booking settings
r.get('/bookings', requireOperator, needAny('billing.view', 'bookings.view'), (req, res) => res.json(seesMoney(req.operator) ? svcBook.consoleOverview() : svcBook.withoutMoney(svcBook.consoleOverview())));
r.get('/bookings/slots', requireOperator, needAny('billing.view', 'bookings.view'), (req, res) => res.json(svcBook.freeSlots(req.query.kind, { from: req.query.from, days: req.query.days })));
r.get('/bookings/:id(\\d+)/proof', requireOperator, need('billing.view'), (req, res, next) => svcBook.proofFile(res, req.params.id, null).catch(next));
r.get('/bookings/:id(\\d+)/ics', requireOperator, needAny('billing.view', 'bookings.view'), (req, res) => svcBook.sendIcs(res, svcBook.getBooking(req.params.id), { team: true }));
r.post('/bookings/:id(\\d+)/approve', requireOperator, need('billing.manage'), asyncH(async (req, res) => {
  const b = await svcBook.approve(req.params.id, req.body || {}, req.operator.email);
  audit(req.operator.email, 'booking-approved', { tenant: b.tenant_id, id: b.id, invoice: b.invoice?.number, email: b.sent?.email?.ok, whatsapp: b.sent?.whatsapp?.ok }); res.json(b);
}));
r.post('/bookings/:id(\\d+)/reject', requireOperator, need('billing.manage'), asyncH(async (req, res) => {
  const b = await svcBook.reject(req.params.id, req.body || {}, req.operator.email);
  audit(req.operator.email, 'booking-proof-rejected', { tenant: b.tenant_id, id: b.id, reason: b.decision_note }); res.json(b);
}));
r.post('/bookings/:id(\\d+)/cancel', requireOperator, need('billing.manage'), asyncH((req, res) => { const b = svcBook.cancelByTeam(req.params.id, req.body?.reason, req.operator.email); audit(req.operator.email, 'booking-cancelled', { tenant: b.tenant_id, id: b.id, reason: b.decision_note }); res.json(b); }));
r.post('/bookings/:id(\\d+)/done', requireOperator, needAny('billing.manage', 'bookings.deliver'), asyncH((req, res) => { const b = svcBook.markDone(req.params.id, req.operator.email); audit(req.operator.email, 'booking-done', { tenant: b.tenant_id, id: b.id }); res.json(seesMoney(req.operator) ? b : svcBook.bookingWithoutMoney(b)); }));
r.post('/bookings/:id(\\d+)/resend', requireOperator, need('billing.manage'), asyncH(async (req, res) => {
  const b = svcBook.getBooking(req.params.id);
  if (b.status !== 'confirmed') throw bad('Only a confirmed booking can be sent again');
  const sent = await svcBook.notifyClient(b, 'confirmed'); audit(req.operator.email, 'booking-confirmation-resent', { tenant: b.tenant_id, id: b.id }); res.json({ sent });
}));
r.put('/bookings/settings', requireOperator, need('billing.configure'), asyncH((req, res) => { const s2 = svcBook.saveSettings(req.body || {}, req.operator.email); audit(req.operator.email, 'booking-settings-changed', { fields: Object.keys(req.body || {}) }); res.json(s2); }));
r.put('/bookings/workspaces/:id(\\d+)', requireOperator, need('billing.manage'), asyncH((req, res) => {
  const t = svcBook.setWorkspace(req.params.id, req.body || {});
  audit(req.operator.email, 'booking-workspace-changed', { tenant: t.id, city: t.service_city, free_onsite_used: !!t.free_onsite_used_at }); res.json({ ok: true });
}));
r.get('/service-feedback', requireOperator, need('workspaces.view'), (_req, res) => res.json(svcInv.feedbackOverview()));
r.post('/service-feedback', requireOperator, need('workspaces.edit'), asyncH((req, res) => {
  const f = svcInv.requestFeedback(req.body?.tenant_id, { service: req.body?.service, title: req.body?.title }, req.operator.email);
  audit(req.operator.email, 'service-feedback-requested', { tenant: f.tenant_id, id: f.id, service: f.service }); res.status(201).json(f);
}));
r.post('/service-feedback/:id(\\d+)/withdraw', requireOperator, need('workspaces.edit'), asyncH((req, res) => { const f = svcInv.withdrawFeedback(req.params.id); audit(req.operator.email, 'service-feedback-withdrawn', { tenant: f.tenant_id, id: f.id }); res.json(f); }));

r.get('/brands', requireOperator, need('workspaces.view'), (_req, res) => res.json(brands.listBrands()));
r.get('/brands/:id(\\d+)', requireOperator, need('workspaces.view'), asyncH((req, res) => {
  const b = brands.getBrand(req.params.id);
  if (!b) throw new HttpError(404, 'Brand not found');
  res.json({ ...b, rollup: brands.rollup(b.id, tenantSummaries(req)) });
}));
r.post('/brands', requireOperator, need('workspaces.edit'), asyncH((req, res) => { const b = brands.createBrand(req.body || {}, req.operator.email); audit(req.operator.email, 'brand-created', { brand: b.name }); res.status(201).json(b); }));
r.put('/brands/:id(\\d+)', requireOperator, need('workspaces.edit'), asyncH((req, res) => { const out = brands.updateBrand(req.params.id, req.body || {}); audit(req.operator.email, 'brand-edited', { brand: out.brand.name }); res.json(out); }));
r.delete('/brands/:id(\\d+)', requireOperator, need('workspaces.edit'), asyncH((req, res) => { const b = brands.deleteBrand(req.params.id); audit(req.operator.email, 'brand-deleted', { brand: b.name }); res.json({ ok: true }); }));
r.put('/brands/:id(\\d+)/main', requireOperator, need('workspaces.edit'), asyncH((req, res) => { const b = brands.setMain(req.params.id, req.body?.tenant_id ?? null); audit(req.operator.email, 'brand-main-set', { brand: b.name, tenant_id: b.main_tenant_id }); res.json(b); }));
r.put('/workspaces/:id(\\d+)/brand', requireOperator, need('workspaces.edit'), asyncH((req, res) => {
  const out = brands.assignTenant(req.params.id, req.body?.brand_id ?? null);
  audit(req.operator.email, out.brand ? 'workspace-brand-assigned' : 'workspace-brand-removed', { tenant_id: Number(req.params.id), brand: out.brand?.name || null });
  res.json(out);
}));
// ---- Shared template library (read by every workspace; a workspace may override an item)
r.get('/library', requireOperator, need('library.manage'), (_req, res) => res.json({ types: lib.LIBRARY_TYPES, items: lib.listItems(), drift: lib.driftReport() }));
r.post('/library', requireOperator, need('library.manage'), asyncH((req, res) => { const i = lib.createItem(req.body || {}, req.operator.email); audit(req.operator.email, 'library-item-created', { id: i.id, title: i.title }); res.status(201).json(i); }));
r.put('/library/:id(\\d+)', requireOperator, need('library.manage'), asyncH((req, res) => { const i = lib.updateItem(req.params.id, req.body || {}, req.operator.email); audit(req.operator.email, 'library-item-edited', { id: i.id, version: i.version }); res.json(i); }));
r.post('/library/:id(\\d+)/:action(retire|reinstate)', requireOperator, need('library.manage'), asyncH((req, res) => {
  const i = lib.setStatus(req.params.id, req.params.action === 'retire' ? 'retired' : 'active', req.operator.email); audit(req.operator.email, `library-item-${req.params.action}d`, { id: i.id, title: i.title }); res.json(i);
}));
r.post('/ai/settings/test', requireOperator, need('integrations.manage'), asyncH(async (_req, res) => res.json(await aiu.testSavedKey())));
r.get('/ai/settings', requireOperator, need('integrations.manage'), (_req, res) => res.json(aiu.settingsView()));
r.put('/ai/settings', requireOperator, need('integrations.manage'), asyncH(async (req, res) => { const v = await aiu.saveSettings(req.body || {}, req.operator.email); audit(req.operator.email, 'ai-settings-changed', { key_changed: !!req.body?.api_key && !/^•/.test(req.body.api_key) }); res.json(v); }));
r.delete('/ai/settings/key', requireOperator, need('integrations.manage'), (req, res) => { aiu.disconnect(); audit(req.operator.email, 'ai-key-removed', {}); res.json(aiu.settingsView()); });
r.put('/content/limits', requireOperator, need('system.manage'), asyncH((req, res) => { const l = cal.saveLimits(req.body || {}, req.operator.email); audit(req.operator.email, 'content-limits-changed', l); res.json(l); }));

r.get('/training-videos', requireOperator, need('system.view'), (_req, res) => res.json({ youtube: training.youtubeStatus(), rows: training.listVideos(), roles: training.roleNames(), categories: training.CATEGORIES, privacy: training.PRIVACY }));
r.get('/training-videos/queue', requireOperator, need('system.view'), (_req, res) => res.json(ytQueue.view()));
r.put('/training-videos/queue/settings', requireOperator, need('system.manage'), asyncH((req, res) => { ytQueue.saveSettings(req.body || {}, req.operator.email); audit(req.operator.email, 'youtube-queue-settings', { on: req.body?.on, limit: req.body?.limit, privacy: req.body?.privacy }); res.json(ytQueue.view()); }));
r.post('/training-videos/queue/run', requireOperator, need('system.manage'), asyncH(async (req, res) => { const out = await ytQueue.tick({ force: true }); audit(req.operator.email, 'youtube-queue-run', { state: out.state }); res.json({ ...out, ...ytQueue.view() }); }));
r.post('/training-videos/queue/retry', requireOperator, need('system.manage'), asyncH((req, res) => { ytQueue.retry(req.body?.file); res.json(ytQueue.view()); }));
r.get('/training-videos/youtube/connect', requireOperator, need('system.manage'), asyncH((req, res) => {
  if (training.youtubeStatus().state === 'not_configured') throw bad('Add the Google client ID and secret first (Integrations > Google).');
  const state = signState({ purpose: 'youtube', origin: mainOrigin(req), by: req.operator.email });
  res.json({ url: authorizeUrl('google', 'youtube', { state, redirect: redirectUri('google', req) }) });
}));
r.delete('/training-videos/youtube', requireOperator, need('system.manage'), (req, res) => { training.disconnect(); audit(req.operator.email, 'youtube-disconnected', {}); res.json({ ok: true }); });
r.post('/training-videos', requireOperator, need('system.manage'), videoUpload.single('file'), asyncH((req, res) => {
  if (!req.file) throw bad('Choose a video file (MP4, WebM or MOV)');
  const key = training.addUpload(req.file, req.body || {}, req.operator.email);
  audit(req.operator.email, 'training-video-added', { id: key });
  res.status(201).json({ key });
}));
r.put('/training-videos/:key', requireOperator, need('system.manage'), asyncH((req, res) => { training.updateVideo(req.params.key, req.body || {}); audit(req.operator.email, 'training-video-edited', { id: req.params.key }); res.json({ ok: true }); }));
r.post('/training-videos/:key/post', requireOperator, need('system.manage'), asyncH((req, res) => {
  training.startPost(req.params.key, { privacy: req.body?.privacy || 'unlisted' }, req.operator.email);
  audit(req.operator.email, 'training-video-posting', { id: req.params.key, privacy: req.body?.privacy || 'unlisted' });
  res.status(202).json({ ok: true });
}));
r.put('/training-videos/youtube/expected-channel', requireOperator, need('system.manage'), asyncH((req, res) => { training.setExpectedChannel(req.body?.channel_id, req.operator.email); audit(req.operator.email, 'youtube-expected-channel-set', {}); res.json({ ok: true }); }));
r.get('/training-videos/:key/file', requireOperator, need('system.manage'), asyncH((req, res) => {
  const f = training.fileOf(training.rowOf(req.params.key));
  if (!f) return res.status(404).json({ error: 'There is no server copy of this video' });
  audit(req.operator.email, 'training-video-downloaded', { id: req.params.key });
  res.download(f, `${req.params.key}${path.extname(f)}`);
}));
r.post('/training-videos/:key/link', requireOperator, need('system.manage'), asyncH((req, res) => { training.linkExisting(req.params.key, req.body?.url, req.operator.email); audit(req.operator.email, 'training-video-linked', { id: req.params.key }); res.json({ ok: true }); }));
r.delete('/training-videos/:key/youtube', requireOperator, need('system.manage'), asyncH((req, res) => { const out = training.unlink(req.params.key); audit(req.operator.email, 'training-video-unlinked', { id: req.params.key }); res.json({ ok: true, ...out }); }));
r.delete('/training-videos/:key/copy', requireOperator, need('system.manage'), asyncH((req, res) => { training.removeCopy(req.params.key); audit(req.operator.email, 'training-video-copy-deleted', { id: req.params.key }); res.json({ ok: true }); }));
r.delete('/training-videos/:key', requireOperator, need('system.manage'), asyncH((req, res) => { training.deleteVideo(req.params.key); audit(req.operator.email, 'training-video-deleted', { id: req.params.key }); res.json({ ok: true }); }));
r.get('/errors', requireOperator, need('system.view'), (_req, res) => res.json(recentErrors()));

// ---- Reports, exports and reconciliation
const canFn = (req) => (perm) => can(req.operator, perm);
r.get('/reports', requireOperator, need('self'), (req, res) => res.json({ reports: reportList(canFn(req)), can_export: can(req.operator, 'workspaces.export') }));
r.get('/reports/views', requireOperator, need('self'), (req, res) => res.json(savedViews(req.operator.id)));
r.post('/reports/views', requireOperator, need('self'), asyncH((req, res) => res.json(saveView(req.operator.id, req.body || {}))));
r.delete('/reports/views/:name', requireOperator, need('self'), (req, res) => res.json(deleteView(req.operator.id, req.params.name)));
r.get('/reports/:id', requireOperator, need('self'), asyncH((req, res) => res.json(runReport(req.params.id, req.query, req, canFn(req)))));
r.get('/reports/:id/export', requireOperator, need('workspaces.export'), asyncH(async (req, res) => {
  const rep = runReport(req.params.id, req.query, req, canFn(req));
  const file = await exportReport(rep, String(req.query.format || 'csv'));
  audit(req.operator.email, 'report-exported', { report: rep.id, format: req.query.format || 'csv', rows: rep.rows.length, from: rep.range.from, to: rep.range.to });
  res.setHeader('Content-Type', file.type);
  res.setHeader('Content-Disposition', `attachment; filename="${file.name}"`);
  res.setHeader('Cache-Control', 'no-store');
  res.send(file.body);
}));
r.get('/reconciliation', requireOperator, need('billing.view'), (_req, res) => res.json(reconcile()));

// ---- Super admin accounts
r.get('/admins', requireOperator, need('admins.manage'), (req, res) => res.json({ me: req.operator.id ?? null, admins: listAdmins(), roles: Object.fromEntries(Object.entries(ROLES).map(([k, v]) => [k, { label: v.label, perms: v.perms }])), permissions: PERMISSIONS }));
r.patch('/admins/:id', requireOperator, need('admins.manage'), asyncH((req, res) => {
  adminOnly(req);
  const out = updateAdmin(req.params.id, req.body || {}, req.operator.id, req.operator);
  if (out.changed.length) audit(req.operator.email, 'admin-changed', { email: out.admin.email, from: out.before, to: { role: out.admin.role, active: out.admin.active }, reason: req.body?.reason });
  res.json(out.admin);
}));
r.post('/admins', requireOperator, need('admins.manage'), limiter, asyncH(async (req, res) => {
  adminOnly(req);
  // without a password the person is invited by email and chooses their own (recommended); with one, the account is ready at once
  if (req.body?.method === 'temp_password' && !req.body?.password) {
    const made = await createWithTempPassword(req.body || {}, req.operator, `${req.protocol}://${req.get('host')}`);
    audit(req.operator.email, 'admin-created-temp-password', { email: made.email, role: made.role, emailed: made.emailed });
    return res.status(201).json(made);
  }
  if (!req.body?.password) {
    const inv = await inviteAdmin(req.body || {}, req.operator, `${req.protocol}://${req.get('host')}`);
    audit(req.operator.email, 'admin-invited', { email: inv.email, role: inv.role, emailed: inv.emailed });
    return res.status(201).json(inv);
  }
  const a = addAdmin(req.body || {}, req.operator);
  audit(req.operator.email, 'admin-added', { email: a.email, role: a.role });
  res.status(201).json(a);
}));
r.post('/admins/:id/temp-password', requireOperator, need('admins.manage'), limiter, asyncH(async (req, res) => {
  adminOnly(req);
  const out = await resetToTempPassword(req.params.id, req.operator, `${req.protocol}://${req.get('host')}`);
  audit(req.operator.email, 'admin-temp-password', { email: out.email, emailed: out.emailed });
  res.json(out);
}));
r.delete('/admins/:id', requireOperator, need('admins.manage'), asyncH((req, res) => {
  adminOnly(req);
  const gone = removeAdmin(req.params.id, req.operator.id, req.operator);
  audit(req.operator.email, 'admin-removed', { email: gone.email, id: gone.id });
  res.json({ ok: true });
}));

export default r;
