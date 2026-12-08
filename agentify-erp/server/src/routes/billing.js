// Tenant-facing billing API (runs inside the workspace): plan, usage, quotes, checkout. Money events arrive on the platform webhook.
import { Router } from 'express';
import { asyncH, bad } from '../util.js';
import { requireStaff, can } from '../rbac.js';
import { billingState, planCatalog, usage, lockMessage, PRODUCTS, MODULES } from '../services/plans.js';
import { startCardCheckout, openCardPortal, availableMethods, submitLocalPayment, submissionsFor, invoicesFor, providerName } from '../services/billing.js';
import { quote, listAddons, tenantAddons, refundsFor } from '../services/commerce.js';
import { audit } from '../audit.js';
import { startPlatformCheckout, platformCheckoutStatus } from '../services/platformGateways.js';
import { recordServerEvent } from '../services/analytics.js';
import { platformDb, logTenantEvent } from '../platform.js';
import { marketingContent } from '../services/marketing.js';
import { projectKinds } from '../services/projectKinds.js';
import { allotmentEnabled } from '../services/allotment.js';
import { projectRequired } from '../services/projectLink.js';
import * as partner from '../services/partnerCert.js';
import { siteOrigin } from '../services/marketing.js';
import multer from 'multer';
import { creditsAllowance, creditsUsed, creditsLeft } from '../services/aiGate.js';
import { postsUsage } from '../services/socialCalendar.js';
import { allowanceSummary } from '../services/tenantEmail.js';
import { publicOffer } from '../services/launchOffer.js';
import { keepContext } from '../context.js';
import * as svc from '../services/serviceInvoices.js';
import * as bookings from '../services/serviceBookings.js';
import { getSetting } from '../db.js';
import { paymentHistory, ledger, statementCsv, statementPdf, invoicePdf, ownInvoice, invoiceNumber, saveProof, sendProof, PROOF_MAX_BYTES } from '../services/billingStatements.js';

const r = Router();
r.use(requireStaff);

/** Plans this workspace can buy: its own product family (and bundles), or everything for a combined workspace. */
// only plans priced in the workspace's own currency are offered (plus the plan it is already on)
const catalogFor = (t) => planCatalog(t.plan, t.product && t.product !== 'bundle' ? t.product : null, t.currency ? String(t.currency).toUpperCase() : null);
const summary = (req) => {
  const st = billingState(req.tenant);
  return { ...st, message: st.locked ? lockMessage(st.reason) : null, usage: usage(), plans: catalogFor(req.tenant), provider: providerName(), methods: availableMethods(req.tenant), currency: req.tenant.currency, interval: req.tenant.billing_interval || null,
    product: req.tenant.product || 'real_estate', product_labels: PRODUCTS, modules: MODULES, trial_note: req.tenant.trial_note || null, slug: req.tenant.slug };
};

/** Any signed-in staff member: enough to show the trial / read-only banner and to hide what the subscription does not include. */
// The app downloads (Google Play link and the direct Android file) are for paying workspaces only; trials, expired and free-website accounts get null.
// The Google Play listing itself is public, so `play_url` is sent to everyone once the link is set (Console > Content).
const appLinks = (s) => (!s.free_site && ['active', 'past_due'].includes(s.status) && !s.locked
  ? { android_store_url: marketingContent().android_store_url || null, apk_url: 'https://agentifyerp.co/downloads/agentify-erp.apk' } : null);
r.get('/status', (req, res) => {
  const s = summary(req);
  res.json({ status: s.status, locked: s.locked, reason: s.reason || null, message: s.message, days_left: s.days_left ?? null, trial_ends_at: s.trial_ends_at || null, plan: s.plan,
    grace_until: s.grace_until || null, period_end: s.period_end || null, feedback_pending: req.tenant.is_legacy ? 0 : svc.pendingFeedbackCount(req.tenant.id), products: s.products, product: s.product, project_kinds: projectKinds(s.products), allotment_letters: allotmentEnabled(), project_required: projectRequired(), modules: s.limits.modules, limits: s.limits, legacy: !!req.tenant.is_legacy, app: appLinks(s), play_url: marketingContent().android_store_url || null });
});

r.get('/', can('settings', 'view'), (req, res) => res.json({ ...summary(req), invoices: req.tenant.is_legacy ? [] : invoicesFor(req.tenant.id), payments: req.tenant.is_legacy ? [] : submissionsFor(req.tenant.id),
  refunds: req.tenant.is_legacy ? [] : refundsFor(req.tenant.id), addons: listAddons({ activeOnly: true, product: req.tenant.product === 'bundle' ? null : req.tenant.product }),
  my_addons: req.tenant.is_legacy ? [] : tenantAddons(req.tenant.id), card_portal: ['stripe', 'paddle'].includes(req.tenant.billing_provider), history: req.tenant.is_legacy ? [] : paymentHistory(req.tenant.id),
  service_invoices: req.tenant.is_legacy ? [] : svc.tenantInvoices(req.tenant.id), feedback: req.tenant.is_legacy ? [] : svc.tenantFeedback(req.tenant.id) }));

/** The plan card: plan name, credits left, posts left, emails left, reel length and features, plus the plans to upgrade to. */
r.get('/allowance', can('settings', 'view'), asyncH((req, res) => {
  const st = billingState(req.tenant), L = st.limits, id = req.tenant.id;
  const total = creditsAllowance(id);
  let emails = null;
  try { const a = allowanceSummary(req.tenant); const cats = Object.values(a.categories || {}); emails = cats.some((c) => c.monthly_allowance != null) ? { allowance: cats.reduce((n, c) => n + (c.monthly_allowance || 0), 0), used: cats.reduce((n, c) => n + c.used, 0), resets_at: a.period?.resets_at || null } : null; } catch { /* e-mail metering not set up for this workspace */ }
  if (emails) emails.left = Math.max(0, emails.allowance - emails.used);
  res.json({ plan: st.plan, plan_name: L.name, status: st.status, currency: req.tenant.currency,
    credits: { total, used: creditsUsed(id), left: creditsLeft(id) }, posts: postsUsage(), emails, reel_seconds: L.reel_seconds, storage_mb: L.storage_mb, flags: L.flags,
    upgrades: catalogFor(req.tenant).filter((p) => p.id !== st.plan && p.allowances).map((p) => ({ id: p.id, name: p.name, price: p.price, credits: p.allowances?.credits?.[req.tenant.currency] ?? null })),
    offer: publicOffer() });
}));

/** Price for a plan, interval, coupon and add-ons, computed on the server (the same figure the payment is checked against). */
r.post('/quote', can('settings', 'view'), asyncH((req, res) => {
  if (req.tenant.is_legacy) throw bad('This workspace is not billed');
  const b = req.body || {};
  res.json(quote(req.tenant, { plan: b.plan, interval: b.interval, currency: b.currency || 'PKR', coupon: b.coupon || null, addons: b.addons || [] }));
}));

/** Card checkout (Stripe when configured). Local methods use /manual-payment instead. */
r.post('/checkout', can('settings', 'edit'), asyncH(async (req, res) => {
  if (req.tenant.is_legacy) throw bad('This workspace is not billed');
  const out = await startCardCheckout(req, { plan: req.body?.plan, interval: req.body?.interval });
  recordServerEvent('checkout_started', { product: req.tenant.product, plan: req.body?.plan, tenant_id: req.tenant.id });
  audit(req, 'Started checkout', 'billing', null, `${req.body?.plan} / ${req.body?.interval || 'month'}`);
  res.json(out);
}));

/** Pay for one period through a connected online gateway (PayPal, Tap, ...). The plan activates only after the server confirms the payment with the provider. */
r.post('/gateway-checkout', can('settings', 'edit'), asyncH(async (req, res) => {
  if (req.tenant.is_legacy) throw bad('This workspace is not billed');
  const b = req.body || {};
  const out = await startPlatformCheckout(req, { provider: b.provider, plan: b.plan, interval: b.interval, coupon: b.coupon || null, addons: b.addons || [] });
  audit(req, 'Started online plan payment', 'billing', null, `${b.provider} ${b.plan} / ${b.interval || 'month'}`);
  res.json(out);
}));
r.get('/gateway-checkout/:token', can('settings', 'view'), (req, res) => {
  const k = platformCheckoutStatus(req.tenant.id, String(req.params.token));
  if (!k) return res.status(404).json({ error: 'Payment not found' });
  res.json({ ...k, status: ['paid', 'paid_test'].includes(k.status) ? k.status : ['failed', 'mismatch'].includes(k.status) ? 'failed' : k.status === 'needs_review' ? 'received' : 'pending' });
});

/** "I paid by Raast / Easypaisa / JazzCash / SadaPay / NayaPay": recorded for the operator to confirm. */
r.post('/manual-payment', can('settings', 'edit'), asyncH(async (req, res) => {
  if (req.tenant.is_legacy) throw bad('This workspace is not billed');
  const out = await submitLocalPayment(req.tenant, req.user, req.body || {});
  audit(req, 'Submitted payment for confirmation', 'billing', out.id, `${req.body.method} ${req.body.plan}`);
  res.status(201).json(out);
}));

const proofUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: PROOF_MAX_BYTES, files: 1, fields: 5 } });
/** Photo or PDF of the payment receipt, attached to a payment that is still waiting for confirmation. */
r.post('/payments/:id/proof', can('settings', 'edit'), (req, res, next) => proofUpload.single('file')(req, res, keepContext((e) => (e ? next(bad(e.code === 'LIMIT_FILE_SIZE' ? 'The file is over 5 MB. Choose a smaller photo or PDF.' : 'The file could not be read')) : next()))), asyncH(async (req, res) => {
  if (req.tenant.is_legacy) throw bad('This workspace is not billed');
  const out = await saveProof(req.tenant, req.user, req.params.id, req.file);
  audit(req, 'Uploaded proof of payment', 'billing', out.id, out.proof);
  res.status(201).json(out);
}));
r.get('/payments/:id/proof', can('settings', 'view'), (req, res, next) => sendProof(res, req.params.id, req.tenant.id).catch(next));

/** Statement of account: charges, payments and refunds with running balances, as CSV or PDF, for an optional date range. */
r.get('/statement', can('settings', 'view'), asyncH(async (req, res) => {
  if (req.tenant.is_legacy) throw bad('This workspace is not billed');
  const l = ledger(req.tenant.id, { from: req.query.from, to: req.query.to });
  const name = `statement-${req.tenant.slug}-${l.from || 'start'}-${l.to || new Date().toISOString().slice(0, 10)}`.replace(/[^\w.-]/g, '_');
  if (req.query.format === 'csv') {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8'); res.setHeader('Content-Disposition', `attachment; filename="${name}.csv"`); res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.send(statementCsv(req.tenant, l));
  }
  if (req.query.format && req.query.format !== 'pdf') throw bad('Format must be csv or pdf');
  res.setHeader('Content-Type', 'application/pdf'); res.setHeader('Content-Disposition', `attachment; filename="${name}.pdf"`); res.setHeader('X-Content-Type-Options', 'nosniff');
  return res.send(await statementPdf(req.tenant, l));
}));
/** Receipt / invoice PDF for one of this workspace's invoices (card, bank, wallet or online gateway). */
r.get('/invoices/:id/pdf', can('settings', 'view'), asyncH(async (req, res) => {
  const inv = ownInvoice(req.tenant.id, req.params.id);
  res.setHeader('Content-Type', 'application/pdf'); res.setHeader('Content-Disposition', `attachment; filename="${invoiceNumber(inv)}.pdf"`); res.setHeader('X-Content-Type-Options', 'nosniff');
  res.send(await invoicePdf(req.tenant, inv));
}));

/** Invoices from the Agentify team for services (subscription, setup, training, support, customisation ...), issued from the console. */
r.get('/service-invoices', can('settings', 'view'), (req, res) => res.json(svc.tenantInvoices(req.tenant.id)));
r.get('/service-invoices/:id(\\d+)/pdf', can('settings', 'view'), asyncH(async (req, res) => {
  const inv = svc.ownServiceInvoice(req.tenant.id, req.params.id);
  res.setHeader('Content-Type', 'application/pdf'); res.setHeader('Content-Disposition', `attachment; filename="${inv.number.replace(/[^\w.-]/g, '_')}.pdf"`); res.setHeader('X-Content-Type-Options', 'nosniff');
  res.send(await svc.invoicePdf(inv));
}));
/** "How did we do?": the team asks for feedback after training or a service; the workspace answers once. */
r.get('/feedback', can('settings', 'view'), (req, res) => res.json(svc.tenantFeedback(req.tenant.id)));
r.post('/feedback/:id(\\d+)', can('settings', 'view'), asyncH((req, res) => {
  const f = svc.answerFeedback(req.tenant.id, req.params.id, req.user, req.body || {});
  audit(req, 'Sent feedback to Agentify', 'billing', f.id, `${f.service_label}: ${f.rating}/5`);
  logTenantEvent(req.tenant.id, 'feedback:answered', { id: f.id, rating: f.rating });
  res.json(f);
}));

/**
 * Book training, a demo or a support session with the Agentify team: free slots only, an Unpaid invoice at booking, the slot held for 24 hours,
 * then a payment screenshot + transaction ID for the team to approve (services/serviceBookings.js). Prices are for the workspace's own city.
 */
const bizAddress = () => [getSetting('company_address', ''), getSetting('print_address', '')].filter(Boolean).join(', ');
r.get('/bookings', can('settings', 'view'), (req, res) => res.json(bookings.offer(req.tenant, bizAddress(), { phone: req.user?.phone || getSetting('company_phone', '') })));
r.get('/bookings/slots', can('settings', 'view'), (req, res) => res.json(bookings.freeSlots(req.query.kind, { from: req.query.from, days: req.query.days, exceptId: Number(req.query.except) ? bookings.ownBookingView(req.tenant.id, req.query.except).id : null })));
r.post('/bookings', can('settings', 'edit'), asyncH((req, res) => {
  const b = bookings.book(req.tenant, req.user, req.body || {}, { address: bizAddress() });
  audit(req, 'Booked a session with Agentify', 'billing', b.id, `${b.kind_label} ${b.when}`);
  res.status(201).json(b);
}));
r.post('/bookings/:id(\\d+)/proof', can('settings', 'edit'), (req, res, next) => proofUpload.single('file')(req, res, keepContext((e) => (e ? next(bad(e.code === 'LIMIT_FILE_SIZE' ? 'The file is over 5 MB. Choose a smaller photo or PDF.' : 'The file could not be read')) : next()))), asyncH(async (req, res) => {
  const b = await bookings.sendProof(req.tenant, req.user, req.params.id, req.file, req.body || {});
  audit(req, 'Sent payment proof for a booking', 'billing', b.id, b.proof_reference);
  res.json(b);
}));
r.get('/bookings/:id(\\d+)/proof', can('settings', 'view'), (req, res, next) => bookings.proofFile(res, req.params.id, req.tenant.id).catch(next));
r.get('/bookings/:id(\\d+)/ics', can('settings', 'view'), (req, res) => { const b = bookings.ownBookingRow(req.tenant.id, req.params.id); if (b.status !== 'confirmed') throw bad('The booking is not confirmed yet'); bookings.sendIcs(res, b); });
r.post('/bookings/:id(\\d+)/cancel', can('settings', 'edit'), asyncH((req, res) => { const b = bookings.cancelByClient(req.tenant, req.user, req.params.id); audit(req, 'Cancelled a booking with Agentify', 'billing', b.id, b.when); res.json(b); }));
r.post('/bookings/:id(\\d+)/move', can('settings', 'edit'), asyncH((req, res) => { const b = bookings.reschedule(req.tenant, req.user, req.params.id, req.body?.starts_at); audit(req, 'Moved a booking with Agentify', 'billing', b.id, b.when); res.json(b); }));

/** Partner certificate: a printable certificate and shareable badges for paid workspaces (see services/partnerCert.js). */
const ownCert = (req) => { const c = partner.activeFor(req.tenant.id); if (!c) throw bad('Get your partner certificate first'); return c; };
r.get('/partner', can('settings', 'view'), (req, res) => res.json(partner.tenantView(req.tenant, siteOrigin(req))));
r.post('/partner', can('settings', 'edit'), asyncH((req, res) => {
  if (!partner.selfServeEnabled() && !partner.activeFor(req.tenant.id)) throw bad('Your partner certificate is issued by the Agentify team. Contact support to request it.');
  const had = !!partner.activeFor(req.tenant.id);
  const c = partner.issueFor(req.tenant.id, { by: req.user?.email, source: 'self', location: req.body?.location });
  if (!had) audit(req, 'Claimed partner certificate', 'billing', c.id, c.cert_no);
  res.status(had ? 200 : 201).json(partner.tenantView(req.tenant, siteOrigin(req)));
}));
r.get('/partner/certificate.pdf', can('settings', 'view'), asyncH(async (req, res) => {
  const c = ownCert(req);
  if (!partner.standing(req.tenant).ok) throw bad('The certificate is not in force while the subscription is not active');
  res.setHeader('Content-Type', 'application/pdf'); res.setHeader('Content-Disposition', `attachment; filename="${c.cert_no}.pdf"`); res.setHeader('X-Content-Type-Options', 'nosniff');
  res.send(await partner.certificatePdf(c, siteOrigin(req)));
}));
r.get('/partner/badge/:kind.svg', can('settings', 'view'), (req, res) => {
  const c = ownCert(req);
  if (!partner.standing(req.tenant).ok) throw bad('Badges are available while the subscription is active');
  res.type('image/svg+xml').set('X-Content-Type-Options', 'nosniff').send(partner.badgeSvg(c, siteOrigin(req), req.params.kind, req.query.theme === 'light' ? 'light' : 'midnight'));
});

/**
 * The workspace owner asks to close the account and delete its data. Nothing is deleted here: the platform team is
 * alerted, confirms with the owner, cancels the workspace and deletes the data (billing records are kept by law).
 * Export your data first (Settings > reports and My Space > Security > download database).
 */
r.post('/close-request', can('settings', 'edit'), asyncH((req, res) => {
  if (req.tenant.is_legacy) throw bad('This workspace is not billed');
  if (req.user.role !== 'Super Admin') throw bad('Only the workspace Super Admin can ask to close the account');
  const reason = String(req.body?.reason || '').trim().slice(0, 500);
  if (req.body?.confirm !== req.tenant.slug) throw bad(`Type your workspace address (${req.tenant.slug}) to confirm`);
  platformDb().prepare("UPDATE tenants SET close_requested_at=datetime('now') WHERE id=?").run(req.tenant.id);
  logTenantEvent(req.tenant.id, 'close-requested', { by: req.user.email, reason: reason || null });
  platformDb().prepare("INSERT INTO platform_notifications(kind,severity,title,body,link,tenant_id,dedupe) VALUES('account','warning',?,?,?,?,?) ON CONFLICT(dedupe) DO NOTHING")
    .run(`${req.tenant.name} asked to close the account and delete its data`, `${req.user.email}${reason ? `: ${reason}` : ''}`, `/platform/workspaces/${req.tenant.id}`, req.tenant.id, `close:${req.tenant.id}:${new Date().toISOString().slice(0, 10)}`);
  audit(req, 'Requested account closure', 'billing', null, reason);
  res.json({ ok: true, message: 'Your request was sent. We will confirm by email before anything is deleted.' });
}));

/** Stripe customer portal: update the card, change plan, cancel, download invoices. */
r.post('/portal', can('settings', 'edit'), asyncH(async (req, res) => res.json(await openCardPortal(req))));

export default r;
