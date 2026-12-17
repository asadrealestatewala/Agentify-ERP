import * as ytQueue from './services/trainingQueue.js';
import { PROMO_FILE_NAMES } from './services/promoDrafts.js';
import express from 'express';
import helmet from 'helmet';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { uploadDir, get } from './db.js';
import { scheduleBackups } from './services/backup.js';
import { scheduleWorkspaceBackupCleanup } from './services/workspaceBackup.js';
import workspaceBackupRoutes from './routes/workspaceBackup.js';
import { tenantContext, customDomainTwinRedirect, bootstrapTenants, forEachTenant, forEachTenantAsync, isMultiTenant, resolveTenant, BASE_DOMAIN, getTenant } from './platform.js';
import { runDuePosts } from './integrations/social.js';
import { runBlogAgent, fillMissingPhotos, dripPublish } from './services/blogAgent.js';
import { injectMeta, platformSitemap, platformRobots, MARKETING_ROUTES, blogSlugOf } from './services/marketing.js';
import { injectSiteMeta, websiteOnlyOnCustomDomain, freeSiteToSitesDomain } from './services/siteHost.js';
import { ensureFirstAdmin } from './services/platformAuth.js';
import { markJob, snapshot, generateNotifications } from './services/platformMetrics.js';
import { maintenanceGate, recordError } from './services/maintenance.js';
import { runLifecycle, billingUrl } from './services/lifecycle.js';
import { payPage, transactionInfo } from './services/paddle.js';
import platformRoutes, { siteInfo, marketingInfo } from './routes/platform.js';
import hifiOneRoutes from './routes/hifiOne.js';
import { fastLanding } from './services/fastLanding.js';
import billing from './routes/billing.js';
import { billingGuard, apiAccessGuard } from './services/plans.js';
import './services/storageAlerts.js'; // registers the 80% / 100% storage warnings that run after uploads
import { validateInput } from './validation.js';
import { offlineReplay } from './offlineReplay.js';
import { authenticate, csrfGuard, requireStaff } from './rbac.js';
import { HttpError } from './util.js';
import { runReminders } from './services/reminders.js';
import { runBillTick } from './services/recurringBills.js';
import { announceRelease, announcePlatformRelease } from './services/releaseNotice.js';
import { deliverAnnouncements } from './services/announcementDelivery.js';
import { seedPlayLaunch } from './services/playLaunch.js';
import { seedBackupAnnouncement } from './services/backupAnnouncement.js';
import { seedFreeTrainingAnnouncement } from './services/freeTrainingAnnouncement.js';
import { runOnboardingReminders } from './services/onboarding.js';
import onboardingRoutes from './routes/onboarding.js';
import { runGoalReminders } from './services/goals.js';
import goals, { push } from './routes/goals.js';
import assistant from './routes/assistant.js';
import site from './routes/site.js';
import siteAdmin from './routes/siteAdmin.js';
import staff from './routes/staff.js';
import field from './routes/field.js';
import { purgeFieldLocations } from './services/fieldLocation.js';
import insights from './routes/insights.js';
import tenders from './routes/tenders.js';
import listings from './routes/listings.js';
import seo, { robots, sitemap } from './routes/seo.js';
import claims, { feed as paymentFeed } from './routes/claims.js';
import vendorPortal from './routes/vendorPortal.js';
import content, { contentReminders } from './routes/content.js';
import promos from './routes/promos.js';
import societySupport from './routes/societySupport.js';
import creative from './routes/creative.js';
import { runReelJobs } from './services/creativeJobs.js';
import { checkFfmpeg } from './services/ffmpeg.js';
import { runDue as runZernioDue } from './services/socialCalendar.js';
import announcements from './routes/announcements.js';
import training from './routes/training.js';
import construction from './routes/construction.js';
import developers from './routes/developers.js';
import developerPortal from './routes/developerPortal.js';
import regionRoutes from './routes/region.js';
import mortgageRoutes from './regions/mortgage.js';
import documentRoutes from './regions/documents.js';
import libraryRoutes from './routes/library.js';
import privacyRoutes from './regions/privacy.js';
import integrationRoutes from './routes/integrations.js';
import appointmentRoutes, { runVisitReminders } from './routes/appointments.js';
import meetingRoutes, { roomRouter as meetingRoom, runMeetingReminders } from './routes/meetings.js';
import integrationHooks from './integrations/hooks.js';
import { sendAlert } from './services/integrations.js';

import auth from './routes/auth.js';
import settings from './routes/settings.js';
import crm from './routes/crm.js';
import agents from './routes/agents.js';
import properties from './routes/properties.js';
import projects from './routes/projects.js';
import sales from './routes/sales.js';
import accounting from './routes/accounting.js';
import hrm from './routes/hrm.js';
import reports from './routes/reports.js';
import dashboard from './routes/dashboard.js';
import misc from './routes/misc.js';
import portal from './routes/portal.js';
import portalRent from './routes/portalRent.js';
import rentals from './routes/rentals.js';
import deals from './routes/deals.js';
import agreements from './routes/agreements.js';
import { runAgreementTick } from './services/agreements.js';
import { runDealDeadlineTick } from './services/deals.js';
import deleteLinkRoutes from './routes/deleteLinks.js';
import { runRentTick } from './services/rentals.js';
import { tick as runBookingTick } from './services/serviceBookings.js';
import gateways from './routes/gateways.js';
import emailRoutes from './routes/email.js';
import leadflowRoutes from './routes/leadflow.js';
import whatsappRoutes from './routes/whatsapp.js';
import supportRoutes from './routes/support.js';
import { runLeadSla } from './services/leadFlow.js';
import { runSequences } from './services/sequences.js';
import { runCampaigns } from './services/emailCampaigns.js';
import emailPublic from './routes/emailPublic.js';
import { runEmailQueue, syncProviderUsage } from './services/tenantEmail.js';
import { runActivation } from './services/activation.js';
import { runWeeklyDigest, seedDigestDefault } from './services/weeklyDigest.js';
import pub from './routes/public.js';
import verifyPublic from './routes/verifyPublic.js';
import integrationApi from './routes/integrationApi.js';
import websiteIntegrations from './routes/websiteIntegrations.js';
import embed from './routes/embed.js';
import { refreshIfStale as refreshFxIfStale } from './services/fxRate.js';
import { runDueDeliveries } from './services/webhooksOut.js';

const here = path.dirname(fileURLToPath(import.meta.url));

const APP_START_PATHS = new Set(['/login', '/portal/login', '/vendor/login', '/developer/login']);
export function createApp() {
  console.log('[boot] createApp: bootstrapping tenants');
  bootstrapTenants();
  ensureFirstAdmin();
  console.log('[boot] createApp: tenants ready, wiring routes');
  const app = express();
  // forwarded headers (client IP, https, host) are believed only from the reverse proxy on this machine (Caddy / nginx);
  // a request sent straight to the app port cannot fake its IP to dodge the sign-in limits
  const tp = process.env.TRUST_PROXY;
  app.set('trust proxy', tp ? (/^\d+$/.test(tp) ? Number(tp) : tp) : 'loopback');
  app.disable('x-powered-by');
  app.use(helmet({ contentSecurityPolicy: { directives: { defaultSrc: ["'self'"], imgSrc: ["'self'", 'data:', 'blob:', 'https:'], mediaSrc: ["'self'", 'data:', 'blob:', 'https:'], styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
    fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'], // Google Analytics 4 is loaded only after a visitor consents and only when the platform owner configured it
    scriptSrc: ["'self'", "'wasm-unsafe-eval'", 'https://www.googletagmanager.com', 'https://maps.googleapis.com'], frameSrc: ["'self'", 'https://www.youtube.com', 'https://www.youtube-nocookie.com', 'https://player.vimeo.com', 'https://calendly.com', 'https://www.google.com', 'https://www.openstreetmap.org'], connectSrc: ["'self'", ...(BASE_DOMAIN ? [`https://*.${BASE_DOMAIN}`, `http://*.${BASE_DOMAIN}:*`] : []),'https://www.google-analytics.com', 'https://*.google-analytics.com', 'https://*.analytics.google.com', 'https://www.googletagmanager.com', 'https://maps.googleapis.com', 'https://*.googleapis.com', 'https://tiles.openfreemap.org', 'https://api.maptiler.com'], workerSrc: ["'self'", 'blob:'], manifestSrc: ["'self'"],
    // Only force https in production; on plain http://localhost it can break service-worker and asset fetches.
    upgradeInsecureRequests: process.env.NODE_ENV === 'production' ? [] : null } }, hsts: process.env.NODE_ENV === 'production', crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  // gzip text responses (the app script alone is 2.3 MB raw); live streams are left alone so they are not buffered
  app.use(compression({ filter: (req, res) => !/event-stream/.test(String(res.getHeader('Content-Type') || '')) && compression.filter(req, res) }));
  // the billing webhook is signed over the exact bytes, so keep them for that one route
  app.use(express.json({ limit: '2mb', verify: (req, _res, buf) => { if (req.originalUrl.startsWith('/api/platform/billing/webhook') || req.originalUrl.startsWith('/api/platform/webhooks/') || req.originalUrl.startsWith('/api/hooks/pay/') || req.originalUrl.startsWith('/api/hooks/whatsapp/') || req.originalUrl.startsWith('/api/platform/pay/')) req.rawBody = buf; } }));
  app.use(cookieParser());

  // Platform (control plane) API: signup, tenant admin. Never tenant-scoped.
  app.use('/api/platform', platformRoutes);
  // Hifi One reads workspace status counts with a console-made key (services/hifiOne.js); before maintenance so it keeps working
  app.use('/api/hifi-one', hifiOneRoutes);

  // Everything below runs inside the tenant that owns the request's host name. Placed after the body parsers so the
  // tenant context is not lost in stream callbacks.
  // owreb.com when the workspace connected www.owreb.com (and the other way round): send visitors to the connected address
  app.use(customDomainTwinRedirect);
  // maintenance mode closes every workspace; the platform console (mounted above) keeps working
  app.use('/api', maintenanceGate);
  // the main (marketing) domain has its own sitemap and robots rules; workspaces keep theirs
  const onMain = (req) => isMultiTenant() && !resolveTenant(req.hostname);
  app.get('/sitemap.xml', (req, res, next) => (onMain(req) ? res.type('application/xml').send(platformSitemap(req)) : next()));
  app.get('/robots.txt', (req, res, next) => (onMain(req) ? res.type('text/plain').send(platformRobots(req)) : next()));
  // Google Search Console ownership file for agentifyerp.co (keep it, or Google drops the verification)
  // Paddle checkout page (the "default payment link" set in Paddle): opens the overlay for ?_ptxn, then returns to the workspace's Plan & Billing
  app.get('/pay', async (req, res, next) => {
    if (!onMain(req)) return next();
    // the workspace comes from the Paddle transaction itself (custom_data), so the payment link carries nothing but ?_ptxn
    const info = await transactionInfo(req.query._ptxn).catch(() => null);
    const t = info?.tenant_id ? getTenant(Number(info.tenant_id)) : null;
    const back = t ? billingUrl(t) : '/';
    const email = /^[^\s@]{1,64}@[^\s@]{1,190}$/.test(String(info?.email || '')) ? String(info.email) : null;
    const page = payPage({ returnUrl: back, email });
    if (!page) return res.redirect(back);
    res.setHeader('Content-Security-Policy', `default-src 'self'; script-src 'nonce-${page.nonce}' https://cdn.paddle.com; frame-src https://*.paddle.com; connect-src https://*.paddle.com; img-src 'self' data: https:; style-src 'self' 'unsafe-inline' https://*.paddle.com; base-uri 'none'; form-action 'self'`);
    res.setHeader('Cache-Control', 'no-store');
    res.type('text/html').send(page.html);
  });
  app.get('/googlea752702b6eef04aa.html', (req, res, next) => (onMain(req) ? res.type('text/html').send('google-site-verification: googlea752702b6eef04aa.html') : next()));
  // promo videos for the content calendar: fixed file names only, public so social networks and managers can fetch them
  const PROMO_DIR = path.join(here, '..', 'assets', 'promo');
  for (const f of PROMO_FILE_NAMES) {
    app.get(`/promo-media/${f}`, (_req, res) => res.sendFile(path.join(PROMO_DIR, f), { maxAge: '1d', headers: { 'X-Content-Type-Options': 'nosniff' } }));
  }
  app.use(tenantContext);
  // a customer's own domain shows the website only; sign-in and the ERP stay on the workspace address
  app.use(websiteOnlyOnCustomDomain);
  app.use(freeSiteToSitesDomain);

  // Public website API: key-authenticated, CORS-open (no cookies involved)
  app.use('/api/public', (req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-API-Key');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
  }, apiAccessGuard, validateInput, pub);

  // Integration API v1: per-connection keys in the Authorization header, its own error format; before staff sign-in and CSRF
  app.use('/api/unsubscribe', emailPublic);
  app.use('/api/v1', integrationApi);
  app.use('/embed', embed);

  // provider call-backs (signed by the provider; no sign-in)
  app.use('/api/hooks', rateLimit({ windowMs: 60_000, limit: 600, standardHeaders: true, legacyHeaders: false }), integrationHooks);

  // the meeting room: guests join with a link and no account, so it sits before sign-in
  app.use('/api/meet', meetingRoom);
  // document verification (allotment-letter QR codes): anyone holding the letter can check it, so it sits before sign-in
  app.use('/api/verify', verifyPublic);

  app.use('/api', rateLimit({ windowMs: 60_000, limit: 900, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many requests' } }));
  app.use('/api', authenticate, csrfGuard);
  app.use('/api', billingGuard, validateInput);
  app.use('/api', offlineReplay); // field work saved offline is never recorded twice when it is sent again

  // Listing media (images/videos) is public by design; documents are NOT served statically.
  app.use('/uploads/media', (req, res, next) => {
    if (!req.tenant) return next();
    express.static(path.join(uploadDir(), 'media'), { maxAge: '7d', setHeaders: (r) => r.setHeader('X-Content-Type-Options', 'nosniff') })(req, res, next);
  });
  // direct links to /uploads/<path> where path already contains the "media/" folder
  app.get('/health', (_req, res) => res.json({ ok: true, db: !!get('SELECT 1 v') }));

  app.use('/api/auth', auth);
  app.use('/api/billing', billing);
  app.use('/api/site', site);
  app.use('/api/site-admin', siteAdmin);
  app.use('/api/website-integrations', websiteIntegrations);
  app.use('/api/goals', goals);
  app.use('/api/staff', staff);
  app.use('/api/field', field);
  app.use('/api/insights', insights);
  app.use('/api/tenders', tenders);
  app.use('/api/listings', listings);
  app.use('/api/seo', seo);
  app.use('/api/payment-claims', claims);
  app.use('/api/payment-feed', paymentFeed);
  app.use('/api/vendor', vendorPortal);
  app.use('/api/content', content);
  app.use('/api/promos', promos);
  app.use('/api/society', societySupport);
  app.use('/api/creative', creative);
  app.use('/api/announcements', announcements);
  app.use('/api/training', training);
  app.use('/api/construction', construction);
  app.use('/api/developers', developers);
  app.use('/api/developer', developerPortal);
  app.use('/api/region', regionRoutes);
  app.use('/api/mortgage', mortgageRoutes);
  app.use('/api/documents', documentRoutes);
  app.use('/api/library', libraryRoutes);
  app.use('/api/privacy', privacyRoutes);
  app.use('/api/integrations', integrationRoutes);
  app.use('/api/appointments', appointmentRoutes);
  app.use('/api/meetings', meetingRoutes);
  app.use('/api/push', push);
  app.use('/api/assistant', assistant);
  app.use('/api/gateways', gateways);
  app.use('/api/email', emailRoutes);
  app.use('/api/leadflow', leadflowRoutes);
  app.use('/api/whatsapp', whatsappRoutes);
  app.use('/api/support', supportRoutes);
  app.use('/api/rentals', rentals);
  app.use('/api/deals', deals);
  app.use('/api/agreements', agreements);
  app.use('/api', deleteLinkRoutes);
  app.use('/api/portal/rent', portalRent);
  app.use('/api/portal', portal);
  app.use('/api/workspace-backup', workspaceBackupRoutes);
  app.use('/api/settings', settings);
  app.use('/api/agents', agents);
  app.use('/api/dashboard', dashboard);
  app.use('/api/reports', reports);
  app.use('/api/properties', properties);
  app.use('/api/hrm/onboarding', onboardingRoutes);
  app.use('/api/hrm', hrm);
  app.use('/api', crm);
  app.use('/api', projects);
  app.use('/api', sales);
  app.use('/api/accounting', accounting);
  app.use('/api', misc);
  app.use('/api', (_req, _res, next) => next(new HttpError(404, 'Endpoint not found')));

  app.get('/sitemap.xml', sitemap);
  app.get('/robots.txt', robots);

  // Serve the built SPA when present
  const dist = path.join(here, '..', '..', 'client', 'dist');
  if (fs.existsSync(dist)) {
    // built files have a content hash in their name, so browsers may keep them for good; the page itself is always re-checked
    app.use('/assets', express.static(path.join(dist, 'assets'), { maxAge: '365d', immutable: true }));
    // a page file that no longer exists is a plain 404, never the app's home page (the browser then reports it as a missing file)
    app.use('/assets', (_req, res) => res.status(404).set('Cache-Control', 'no-store').type('text/plain').send('Not found'));
    // the Android app file: always an attachment so every mobile browser saves it instead of trying to open it (some ignore the HTML `download` attribute)
    app.use('/downloads', express.static(path.join(dist, 'downloads'), { maxAge: 0, setHeaders: (r, f) => {
      if (/\.apk$/i.test(f)) { r.setHeader('Content-Type', 'application/vnd.android.package-archive'); r.setHeader('Content-Disposition', 'attachment; filename="agentify-erp.apk"'); r.setHeader('Cache-Control', 'no-cache'); }
    } }));
    // Installed-app manifest. The start page follows the login page it was added from (iPhone "Add to Home Screen"), so the icon never opens the public site.
    app.get('/manifest.webmanifest', (req, res) => {
      const m = JSON.parse(fs.readFileSync(path.join(dist, 'manifest.webmanifest'), 'utf8'));
      const start = typeof req.query.start === 'string' ? req.query.start : '';
      m.start_url = APP_START_PATHS.has(start) ? `${start}?source=pwa` : '/?source=pwa';
      res.type('application/manifest+json').set('Cache-Control', 'no-cache').send(JSON.stringify(m));
    });
    // website screenshots, blog photos and fonts keep their names when replaced, so browsers keep them a week and refresh in the background
    const longLived = /[\\/](marketing|blog-img|fonts)[\\/][^\\/]+$/;
    app.use(express.static(dist, { index: false, setHeaders: (r, f) => { if (longLived.test(f)) r.setHeader('Cache-Control', 'public, max-age=604800, stale-while-revalidate=2592000'); } })); // '/' must go through the handler below so the home page gets its tags
    // marketing pages on the main domain get their title, description, canonical and sharing tags on the server (crawlers)
    let shell = null;
    app.get(/^\/(?!api|uploads).*/, (req, res) => {
      if (onMain(req) && (MARKETING_ROUTES[req.path] || blogSlugOf(req.path))) {
        shell ||= fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
        const page = fastLanding(injectMeta(shell, req.path, req), { dist, site: () => siteInfo(req), marketing: () => marketingInfo() });
        return res.set('Cache-Control', 'no-cache').type('html').send(page);
      }
      // the workspace website: its pages get their own title, description and sharing tags from the server
      if (req.tenant && (req.path === '/site' || req.path.startsWith('/site/'))) {
        shell ||= fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
        try { return res.set('Cache-Control', 'no-cache').type('html').send(injectSiteMeta(shell, req)); } catch (e) { console.error('[site meta]', e); }
      }
      res.sendFile(path.join(dist, 'index.html'));
    });
  }

  app.use((err, req, res, _next) => {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message, ...(err.extra || {}) });
    if (err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'File is too large' });
    if (err.name === 'MulterError') return res.status(400).json({ error: err.message });
    if (err.type === 'entity.parse.failed') return req.originalUrl.startsWith('/api/v1/') ? res.status(400).json({ error: { code: 'invalid_json', message: 'The request body is not valid JSON' } }) : res.status(400).json({ error: 'Invalid JSON' });
    if (/UNIQUE constraint failed: (users\.email|index 'idx_users_email_ci')/.test(err.message || '')) return res.status(409).json({ error: 'This email already exists. One email can belong to only one account.', code: 'email_exists', field: 'email' });
    if (/UNIQUE constraint failed/.test(err.message || '')) return res.status(409).json({ error: 'A record with this unique value already exists' });
    console.error(err);
    recordError(err, req);
    sendAlert(`Server error on ${req.method} ${req.path}: ${err.message}`);
    res.status(500).json({ error: 'Internal server error' });
  });
  console.log('[boot] createApp: routes ready');
  return app;
}

// pm2 never passes this file as argv[1] - it launches its own ProcessContainerFork.js wrapper and names
// the real entry in pm_exec_path - so an argv-only check is false under pm2, the module loads, and the
// process then idles forever without ever binding a port. Accept either name, compared by real path.
const thisFile = fileURLToPath(import.meta.url);
const real = (p) => { try { return fs.realpathSync(p); } catch { return p; } };
const entries = [process.argv[1], process.env.pm_exec_path].filter(Boolean);
const entryFile = entries.find((e) => real(path.resolve(e)) === real(thisFile)) || '';
const isMain = !!entryFile;
console.log(`[boot] entry=${entryFile || '<none>'} argv1=${process.argv[1] || '<none>'} pm_exec_path=${process.env.pm_exec_path || '<none>'} isMain=${isMain}`);

if (isMain) {
  const port = Number(process.env.PORT) || 4000;
  createApp().listen(port, () => console.log(`Expert ERP API listening on http://localhost:${port}`));
  try { seedPlayLaunch(); } catch (e) { console.error('[play-launch] seed', e.message); }
  try { seedBackupAnnouncement(); } catch (e) { console.error('[backup announcement] seed', e.message); }
  try { seedFreeTrainingAnnouncement(); } catch (e) { console.error('[free-training] seed', e.message); }
  try { if (seedDigestDefault()) console.log('[weekly digest] switched on for workspace 62'); } catch (e) { console.error('[weekly digest] seed', e.message); }
  const tick = () => { try { forEachTenant((t) => { runReminders(); runBillTick(); runOnboardingReminders(); runGoalReminders(); contentReminders(); purgeFieldLocations(); announceRelease(); try { deliverAnnouncements(t); } catch (e) { console.error('[announcements] deliver', e.message); } }); markJob('tenant-jobs'); } catch (e) { markJob('tenant-jobs', e); } };
  tick();
  scheduleBackups();
  scheduleWorkspaceBackupCleanup();
  setInterval(tick, 30 * 60 * 1000).unref(); // goal nudges are once-per-day via dedupe keys
  // scheduled social posts go out within a minute of their time
  const socialTick = () => forEachTenantAsync(() => runDuePosts()).then(() => markJob('social-posts')).catch((e) => markJob('social-posts', e));
  setInterval(socialTick, 60 * 1000).unref();
  // events for websites that subscribed through the Integration API: failed deliveries are retried here
  const webhookTick = () => forEachTenantAsync(() => runDueDeliveries()).then(() => markJob('webhook-deliveries')).catch((e) => markJob('webhook-deliveries', e));
  setInterval(webhookTick, 60 * 1000).unref();
  // video reels: Google takes minutes, so running jobs are checked every 20 seconds (only workspaces that started one recently are opened)
  checkFfmpeg().then((f) => console.log(f.available ? `[reels] ${f.version}` : `[reels] ffmpeg not found: reels stay 8 seconds, voice as a separate file`)).catch(() => {});
  // approved posts that are due go to Zernio; posts it is still working on are looked at again
  const zernioTick = () => forEachTenantAsync(() => runZernioDue()).then(() => markJob('social-zernio')).catch((e) => markJob('social-zernio', e));
  setInterval(zernioTick, 60 * 1000).unref();
  // the training course goes to YouTube a few videos a day while the console switch is on (services/trainingQueue.js)
  const ytQueueTick = () => ytQueue.tick().then(() => markJob('youtube-queue')).catch((e) => markJob('youtube-queue', e));
  setInterval(ytQueueTick, 5 * 60 * 1000).unref();
  const reelTick = () => runReelJobs().then(() => markJob('creative-reels')).catch((e) => markJob('creative-reels', e));
  setInterval(reelTick, 20 * 1000).unref();
  const meetingTick = () => forEachTenantAsync(() => runMeetingReminders()).then(() => markJob('meeting-reminders')).catch((e) => markJob('meeting-reminders', e));
  setInterval(meetingTick, 60 * 1000).unref();
  // visit reminders (an hour before, and a nudge when nobody checked in) and location retention; de-duplicated
  const rentTick = () => forEachTenantAsync(async () => { await runRentTick(); try { runDealDeadlineTick(); runAgreementTick(); } catch (e) { console.error('[agreements] tick', e.message); } }).then(() => markJob('rent-reminders')).catch((e) => markJob('rent-reminders', e));
  setInterval(rentTick, 30 * 60 * 1000).unref(); setTimeout(rentTick, 90 * 1000).unref();
  // training bookings: lapse unpaid holds, remind 24 hours and 1 hour before, close finished sessions (platform-level, not per workspace)
  const bookingTick = () => runBookingTick().then(() => markJob('booking-reminders')).catch((e) => markJob('booking-reminders', e));
  setInterval(bookingTick, 5 * 60 * 1000).unref();
  const visitTick = () => { try { forEachTenant(() => runVisitReminders()); markJob('visit-reminders'); } catch (e) { markJob('visit-reminders', e); } };
  setInterval(visitTick, 5 * 60 * 1000).unref();
  // tenant e-mail: the durable queue is drained every 20 seconds; provider usage is read hourly
  const emailTick = () => runEmailQueue().then(() => markJob('email-queue')).catch((e) => markJob('email-queue', e));
  setInterval(emailTick, 20 * 1000).unref();
  // lead response targets (reminders, manager alerts, capped reassignment) and follow-up sequences, per workspace
  const leadTick = () => forEachTenantAsync(async () => { runLeadSla(); await runSequences(); try { runCampaigns(); } catch (e) { console.error('[campaigns]', e.message); } }).then(() => markJob('lead-flow')).catch((e) => markJob('lead-flow', e));
  setInterval(leadTick, 60 * 1000).unref();
  // platform-wide: daily metric snapshot (for period comparisons) and super-admin alerts
  const platformTick = () => { refreshFxIfStale(); syncProviderUsage().catch(() => {}); runActivation().then(() => markJob('activation')).catch((e) => markJob('activation', e)); runWeeklyDigest().then(() => markJob('weekly-digest')).catch((e) => markJob('weekly-digest', e)); try { snapshot(); announcePlatformRelease(); generateNotifications(null, true); markJob('platform-jobs'); } catch (e) { console.error('[platform jobs]', e); markJob('platform-jobs', e); }
    // trial expiry, reminders and renewals (idempotent; safe to run as often as you like)
    runLifecycle().then((r) => markJob('lifecycle', r.errors.length ? new Error(`${r.errors.length} workspace(s) failed`) : null)).catch((e) => { console.error('[lifecycle]', e); markJob('lifecycle', e); sendAlert(`Lifecycle job failed: ${e.message}`); }); };
  const blogAgentTick = () => fillMissingPhotos().catch(() => {}).then(() => { try { dripPublish(); } catch { /* never blocks the agent */ } }).then(() => runBlogAgent()).then((r) => markJob('blog-agent', r.errors?.length && !r.made?.length ? new Error(r.errors[0]) : null)).catch((e) => markJob('blog-agent', e));
  setInterval(blogAgentTick, 60 * 60 * 1000).unref();
  setTimeout(platformTick, 5000).unref();
  setInterval(platformTick, 60 * 60 * 1000).unref();
}
