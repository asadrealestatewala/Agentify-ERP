// Paddle Billing adapter (cards and wallets through Paddle as merchant of record). Uses Paddle's REST API directly (no SDK).
// Keys, webhook secret and price ids are managed in the admin console (services/platformConfig.js, Billing > Paddle).
// Checkout: the server creates a Paddle transaction for the workspace's plan (the workspace id travels in custom_data),
// and the customer pays it on https://<main domain>/pay, a small page that loads Paddle.js and opens the overlay.
// That page must be set as the "default payment link" in Paddle (Checkout > Checkout settings) and its domain approved.
// Paddle events are translated into the provider-neutral events that services/billing.js applies.
import crypto from 'node:crypto';
import { PLANS, INTERVAL_KEYS } from './plans.js';
import { LADDER_IDS, LADDER_HOME_CURRENCY } from './planLadder.js';
import { HttpError, bad } from '../util.js';
import { paddleConfig } from './platformConfig.js';
import { recordError } from './maintenance.js';

/** Swappable HTTP client so tests never touch the network. */
export const http = { fetch: (...a) => fetch(...a) };

const API = { sandbox: 'https://sandbox-api.paddle.com', live: 'https://api.paddle.com' };
export const paddleConfigured = () => { const c = paddleConfig(); return !!c.api_key && !!c.client_token && Object.values(c.prices).some(Boolean); };

/** Paddle price for a plan and billing period; ladder plans in another currency use their own slot (never the home-currency one). */
export const priceId = (plan, interval, currency = null) => {
  const cur = String(currency || '').toLowerCase();
  if (cur && cur !== LADDER_HOME_CURRENCY.toLowerCase() && LADDER_IDS.includes(plan) && interval !== 'setup') return paddleConfig().prices[`${plan}_${interval}_${cur}`] || null;
  return paddleConfig().prices[`${plan}_${interval}`] || null;
};
export const cardAvailable = (plan, interval, currency) => !!priceId(plan, interval, currency);
/** True when at least one plan has a Paddle price a workspace billed in `currency` can pay (Paddle supports only some currencies). */
export const offersCurrency = (currency) => Object.keys(PLANS).some((plan) => INTERVAL_KEYS.some((i) => !!priceId(plan, i, currency)));

/** Reverse lookup, so a plan change made in Paddle maps back to our plan. */
export function planFromPrice(id) {
  if (!id) return null;
  for (const [slot, v] of Object.entries(paddleConfig().prices)) {
    if (v !== id) continue;
    const m = slot.match(/^(.+)_(month|year)(?:_[a-z]{3})?$/);
    if (m && PLANS[m[1]]) return { plan: m[1], interval: m[2] };
  }
  return null;
}

async function api(method, path, body, key = paddleConfig().api_key, mode = paddleConfig().mode) {
  const res = await http.fetch(`${API[mode] || API.sandbox}${path}`, {
    method, headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(15_000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const code = String(data?.error?.code || res.status).replace(/[^a-z0-9_]/gi, '').slice(0, 80);
    console.error('[paddle]', res.status, code, data?.error?.detail, JSON.stringify(data?.error?.errors || []));
    // shows in Console > System > Recent errors, so the exact reason can be read without the server log
    recordError({ message: `Paddle ${res.status} ${code}: ${data?.error?.detail || ''} ${JSON.stringify(data?.error?.errors || [])}` }, { method, path: `paddle ${path}`, hostname: 'paddle' });
    throw new HttpError(502, `The card payment service rejected the request (${code}). Please try again or use another payment method.`);
  }
  return data.data;
}

/**
 * Create a Paddle transaction for the plan and return where to pay it. Paddle's checkout url is the default payment link set in Paddle
 * (https://<main domain>/pay) plus ?_ptxn=<transaction id>; the /pay page reads the workspace back from the transaction's custom_data.
 */
export async function createCheckout(tenant, { plan, interval, firstPayment = false }) {
  const price = priceId(plan, interval, tenant.currency);
  if (!price) throw new HttpError(503, 'Card payment is not configured for this plan yet');
  const setup = firstPayment ? priceId(plan, 'setup') : null;
  const custom = { tenant_id: String(tenant.id), plan, interval };
  const txn = await api('POST', '/transactions', {
    items: [{ price_id: price, quantity: 1 }, ...(setup ? [{ price_id: setup, quantity: 1 }] : [])],
    custom_data: custom, collection_mode: 'automatic',
    ...(tenant.billing_provider === 'paddle' && tenant.provider_customer_id ? { customer_id: tenant.provider_customer_id } : {}),
  });
  if (!txn?.checkout?.url) throw new HttpError(502, 'The card payment service did not return a checkout link');
  return { mode: 'redirect', url: txn.checkout.url };
}

/** The workspace a transaction belongs to (from its custom_data) and the customer's email, for the /pay page; null when unknown. */
export async function transactionInfo(txnId) {
  if (!/^txn_[a-z0-9]{10,60}$/.test(String(txnId || ''))) return null;
  try {
    const t = await api('GET', `/transactions/${txnId}?include=customer`);
    return { tenant_id: t?.custom_data?.tenant_id || null, email: t?.customer?.email || null };
  } catch { return null; }
}

/** Paddle's customer portal (update card, cancel, invoices). */
export async function createPortal(tenant) {
  if (tenant.billing_provider !== 'paddle' || !tenant.provider_customer_id) throw bad('There is no card subscription to manage yet');
  const s = await api('POST', `/customers/${encodeURIComponent(tenant.provider_customer_id)}/portal-sessions`, tenant.provider_subscription_id ? { subscription_ids: [tenant.provider_subscription_id] } : {});
  const url = s?.urls?.general?.overview;
  if (!url) throw new HttpError(502, 'The card payment service did not return a portal link');
  return { mode: 'redirect', url };
}

/** Read-only call that proves an API key works for that mode. */
export async function testConnection(apiKey, mode) {
  if (!apiKey) return { ok: false, error: 'No API key saved for this mode' };
  try {
    const res = await http.fetch(`${API[mode] || API.sandbox}/event-types`, { headers: { Authorization: `Bearer ${apiKey}` }, signal: AbortSignal.timeout(15_000) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: data?.error?.detail || `Paddle answered ${res.status}${res.status === 403 ? ' (wrong mode? a sandbox key only works in sandbox)' : ''}` };
    return { ok: true };
  } catch (e) { return { ok: false, error: `Could not reach Paddle: ${e.message}` }; }
}

/**
 * Verify `Paddle-Signature: ts=<unix>;h1=<hmac>` (HMAC-SHA256 of `${ts}:${rawBody}` with the endpoint secret); stale timestamps are rejected.
 * Returns the mode whose secret matched ('sandbox' | 'live'), or null.
 */
export function verifyWebhook(rawBody, header, toleranceSec = 300) {
  const cfg = paddleConfig();
  const secrets = Object.entries(cfg.modes).map(([m, v]) => [m, v.webhook_secret]).filter(([, s]) => s);
  if (!secrets.length) throw new HttpError(503, 'Paddle webhooks are not configured');
  if (!rawBody || !header) return null;
  const parts = String(header).split(';').map((p) => p.split('='));
  const ts = Number(parts.find(([k]) => k === 'ts')?.[1]);
  if (!ts || Math.abs(Date.now() / 1000 - ts) > toleranceSec) return null;
  const sigs = parts.filter(([k]) => k === 'h1').map(([, v]) => v || '');
  for (const [m, secret] of secrets) {
    const want = crypto.createHmac('sha256', secret).update(`${ts}:`).update(rawBody).digest('hex');
    if (sigs.some((got) => got.length === want.length && crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want)))) return m;
  }
  return null;
}

const day = (s) => (s ? String(s).slice(0, 10) : null);
const major = (minor) => Math.round((Number(minor) || 0) / 100);

/**
 * Translate one Paddle notification into the neutral shape, or null for events we do not act on.
 * `lookup(customerId, subscriptionId)` finds a workspace when the object carries no custom_data.
 */
export function mapEvent(ev, lookup = () => null) {
  const o = ev?.data || {};
  const base = { id: ev?.event_id || ev?.notification_id };
  const tenantOf = (cust, sub) => o.custom_data?.tenant_id || lookup(cust, sub);
  switch (ev?.event_type) {
    case 'subscription.created':
    case 'subscription.activated':
    case 'subscription.updated':
    case 'subscription.canceled':
    case 'subscription.past_due': {
      const mapped = planFromPrice(o.items?.[0]?.price?.id);
      const common = { ...base, tenant_id: tenantOf(o.customer_id, o.id), customer_id: o.customer_id, subscription_id: o.id,
        period_end: day(o.current_billing_period?.ends_at || o.scheduled_change?.effective_at || o.canceled_at), plan: mapped?.plan || o.custom_data?.plan,
        interval: mapped?.interval || (o.billing_cycle?.interval === 'year' ? 'year' : o.custom_data?.interval) };
      if (o.status === 'past_due') return { ...common, type: 'payment.failed' };
      if (o.status === 'canceled' || o.status === 'paused') return { ...common, type: 'subscription.canceled', period_end: day(o.canceled_at || o.paused_at) || common.period_end };
      if (o.scheduled_change?.action === 'cancel') return { ...common, type: 'subscription.canceled' }; // keeps access until the paid period ends
      if (['active', 'trialing'].includes(o.status)) return { ...common, type: ev.event_type === 'subscription.updated' ? 'subscription.renewed' : 'subscription.activated' };
      return null;
    }
    case 'transaction.completed': {
      if (!o.subscription_id) return null; // only subscription payments are plan payments
      return { ...base, type: 'invoice.paid', tenant_id: tenantOf(o.customer_id, o.subscription_id), customer_id: o.customer_id, subscription_id: o.subscription_id,
        invoice: { id: o.id, amount: major(o.details?.totals?.grand_total), currency: o.currency_code, status: 'paid', url: null, period_start: day(o.billing_period?.starts_at), period_end: day(o.billing_period?.ends_at) } };
    }
    case 'transaction.payment_failed':
      if (!o.subscription_id) return null; // a first checkout attempt that failed changes nothing; the customer can retry
      return { ...base, type: 'payment.failed', tenant_id: tenantOf(o.customer_id, o.subscription_id), customer_id: o.customer_id, subscription_id: o.subscription_id };
    case 'adjustment.created':
    case 'adjustment.updated':
      if (o.action !== 'refund' || o.status !== 'approved' || !o.transaction_id) return null;
      return { ...base, type: 'payment.refunded', tenant_id: lookup(o.customer_id, o.subscription_id), customer_id: o.customer_id,
        refund: { id: o.id, amount: major(o.totals?.total), invoice: o.transaction_id, reason: o.reason || null } };
    default: return null;
  }
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** The /pay page: loads Paddle.js and opens the overlay for the transaction in ?_ptxn. Returns { html, nonce } or null when Paddle is not set up. */
export function payPage({ returnUrl, email }) {
  const c = paddleConfig();
  if (!c.client_token) return null;
  const nonce = crypto.randomBytes(16).toString('base64');
  const cfg = JSON.stringify({ token: c.client_token, sandbox: c.mode === 'sandbox', back: returnUrl, ok: `${returnUrl}${returnUrl.includes('?') ? '&' : '?'}paid=1`, email: email || null }).replace(/</g, '\\u003c');
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Secure checkout | Agentify ERP</title>
<style>body{margin:0;font:16px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#f6f8f8;color:#14302b;display:flex;min-height:100vh;align-items:center;justify-content:center;text-align:center;padding:16px}a{color:#0e7c6b}.b{max-width:420px}</style></head>
<body><div class="b"><h1 style="font-size:20px">Opening secure checkout…</h1><p>Payments are processed by our online reseller Paddle.com, the Merchant of Record.</p><p><a href="${esc(returnUrl)}">Back to Plan &amp; Billing</a></p></div>
<script src="https://cdn.paddle.com/paddle/v2/paddle.js"></script>
<script nonce="${nonce}">(function(){var c=${cfg};var t=new URLSearchParams(location.search).get('_ptxn');if(!window.Paddle||!t){location.replace(c.back);return;}
if(c.sandbox)Paddle.Environment.set('sandbox');
Paddle.Initialize({token:c.token,checkout:{settings:{displayMode:'overlay',theme:'light',successUrl:c.ok}},eventCallback:function(e){if(e&&e.name==='checkout.closed')location.replace(c.back);}});
Paddle.Checkout.open({transactionId:t,customer:c.email?{email:c.email}:undefined});})();</script></body></html>`;
  return { html, nonce };
}
