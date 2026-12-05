import { planText } from '../planCopy.js';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Card, Empty, Field, Loading, Modal, PageHead, ProgressBar, StatusBadge } from '../components/ui.jsx';
import { api } from '../api.js';
import { useAuth, useFetch, useToast } from '../context.jsx';
import { dateTime } from '../format.js';
import { inNativeApp } from '../installApp.js';
import PartnerDownloads from '../components/PartnerDownloads.jsx';
import PartnerTierChip from '../components/PartnerTierChip.jsx';

const fmtMoney = (amount, currency) => new Intl.NumberFormat('en', { style: 'currency', currency, maximumFractionDigits: 0 }).format(amount);
const price = (p, currency, interval) => {
  const cur = p.price[currency] ? currency : p.price.PKR ? 'PKR' : 'USD';
  return p.price[cur]?.[interval] == null ? '—' : fmtMoney(p.price[cur][interval], cur);
};
const SUFFIX = { month: 'mo', half: '6 mo', year: 'yr' };
const PERIOD_NAME = { month: 'Monthly', half: '6 months', year: 'Yearly' };
const PRODUCT_LABEL = { real_estate: 'Real Estate Brokerage', construction: 'Construction Management', bundle: 'Real Estate + Construction', website: 'Free website' };
/** A UTC instant shown in the viewer's own timezone. */
const localWhen = (iso) => (iso ? new Date(String(iso).length > 10 ? iso : `${iso}T23:59:59Z`).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '');

/** Slim bar above every page while the workspace is on trial, past due or read-only. Renders nothing when all is well. */
export function BillingBanner() {
  const { can } = useAuth();
  const { data } = useFetch('/api/billing/status');
  if (!data) return null;
  const native = inNativeApp(); // store apps do not sell subscriptions: purchases happen on the website only
  const manage = native ? ' Manage your subscription on the Agentify website.' : can('settings', 'view') ? <> <Link to="/settings/billing"><b>Choose a plan</b></Link></> : ' Ask an admin to choose a plan.';
  if (data.locked) return <div className="alert err no-print" role="alert" style={{ margin: '0 0 12px' }}>{data.message}{manage}</div>;
  if (data.status === 'past_due') return <div className="alert warn no-print" role="alert" style={{ margin: '0 0 12px' }}>Your last payment failed or your renewal is due. Pay by {data.grace_until} to keep editing.{manage}</div>;
  if (data.status === 'canceled') return <div className="alert warn no-print" style={{ margin: '0 0 12px' }}>Your subscription is cancelled and ends on {data.period_end}.{manage}</div>;
  if (data.feedback_pending > 0 && can('settings', 'view') && !data.locked) return <div className="alert info no-print" role="status" style={{ margin: '0 0 12px' }}>The Agentify team would like to hear how your recent training or service went. <Link to="/settings/billing#feedback"><b>Share feedback</b></Link></div>;
  if (data.status === 'trialing' && data.days_left != null && data.days_left <= 7) return <div className="alert info no-print" style={{ margin: '0 0 12px' }}>Your free trial ends {data.days_left === 0 ? 'today' : `in ${data.days_left} day${data.days_left === 1 ? '' : 's'}`} ({localWhen(data.trial_ends_at)}).{manage}</div>;
  return null;
}

/** Shown to a signed-in user whose email address is not confirmed yet. */
export function VerifyBanner() {
  const { user } = useAuth();
  const toast = useToast();
  const [sent, setSent] = useState(false);
  if (!user || user.portal || user.email_verified !== false) return null;
  const resend = async () => { try { await api.post('/api/auth/resend-verification'); setSent(true); } catch (e) { toast(e.message, 'err'); } };
  return <div className="alert info no-print" role="status" style={{ margin: '0 0 12px' }}>Please confirm your email address with the link we sent to {user.email}. {sent ? 'Sent again, check your inbox.' : <button className="btn sm" onClick={resend}>Resend the email</button>}</div>;
}

const SVC_TONE = { paid: 'active', unpaid: 'pending', void: 'inactive' };
const SVC_LABEL = { paid: 'Paid', unpaid: 'Unpaid', void: 'Cancelled' };
/** Invoices the Agentify team issued for services (subscription, setup, training, support, customisation ...), each with its PDF. */
function ServiceInvoices({ rows }) {
  if (!rows?.length) return null;
  return (
    <Card title="Invoices from Agentify" flush style={{ marginTop: 16 }}>
      <div className="table-wrap"><table className="t" data-tour="service-invoices"><thead><tr><th>Date</th><th>Invoice</th><th>Service</th><th className="num">Amount</th><th>Status</th><th /></tr></thead>
        <tbody>{rows.map((i) => (
          <tr key={i.id}><td className="nowrap">{i.issue_date}</td><td className="nowrap">{i.number}</td>
            <td>{i.lines.map((l, k) => <div key={k}><b>{l.service}</b> <span className="muted">{l.title}{l.free ? ' (free)' : ''}</span></div>)}</td>
            <td className="num nowrap">{fmtMoney(i.total, i.currency)}</td>
            <td><StatusBadge status={SVC_TONE[i.status]} label={SVC_LABEL[i.status]} />{i.status === 'paid' && i.paid_at && <div className="muted">{i.paid_at}{i.paid_method ? ` · ${i.paid_method}` : ''}</div>}{i.status === 'unpaid' && <div className="muted">Due {i.due_date || 'on receipt'}</div>}</td>
            <td className="right"><a className="btn sm" href={`/api/billing/service-invoices/${i.id}/pdf`}>PDF</a></td></tr>))}</tbody></table></div>
    </Card>
  );
}

/** "How did we do?": rate a training or service the Agentify team delivered (1-5 stars, how it went, suggestions). */
function FeedbackCard({ rows, onChange }) {
  const toast = useToast();
  const [f, setF] = useState({});
  const [busy, setBusy] = useState(0);
  if (!rows?.length) return null;
  const open = rows.filter((r) => r.status === 'requested');
  const done = rows.filter((r) => r.status === 'answered');
  const set = (id, patch) => setF({ ...f, [id]: { ...f[id], ...patch } });
  const send = async (r) => {
    setBusy(r.id);
    try { await api.post(`/api/billing/feedback/${r.id}`, f[r.id] || {}); toast('Thank you. Your feedback was sent to the Agentify team.', 'ok'); onChange(); } catch (e) { toast(e.message, 'err'); } finally { setBusy(0); }
  };
  return (
    <div id="feedback"><Card title={open.length ? 'How did we do?' : 'Your feedback'} style={{ marginTop: 16 }}>
      <div className="stack" data-tour="service-feedback">
        {open.map((r) => (
          <div key={r.id} className="card" style={{ padding: 14 }}>
            <b>{r.service_label}: {r.title}</b>
            <div className="row" role="radiogroup" aria-label="Rating" style={{ gap: 4, margin: '8px 0' }}>
              {[1, 2, 3, 4, 5].map((n) => <button key={n} type="button" role="radio" aria-checked={f[r.id]?.rating === n} aria-label={`${n} star${n === 1 ? '' : 's'}`} className="btn sm" style={{ fontSize: 18, lineHeight: 1, color: (f[r.id]?.rating || 0) >= n ? '#d39b00' : '#c0c6cf' }} onClick={() => set(r.id, { rating: n })}>★</button>)}
            </div>
            <Field label="How was it?"><textarea className="input" rows={2} maxLength={2000} value={f[r.id]?.experience || ''} onChange={(e) => set(r.id, { experience: e.target.value })} placeholder="What went well, what was unclear" /></Field>
            <Field label="Any suggestions for improvement?"><textarea className="input" rows={2} maxLength={2000} value={f[r.id]?.suggestions || ''} onChange={(e) => set(r.id, { suggestions: e.target.value })} /></Field>
            <button className="btn primary sm" disabled={!f[r.id]?.rating || busy === r.id} onClick={() => send(r)}>{busy === r.id ? 'Sending…' : 'Send feedback'}</button>
          </div>))}
        {done.map((r) => <div key={r.id} className="muted">{r.service_label}: {r.title} · you rated {'★'.repeat(r.rating)}{'☆'.repeat(5 - r.rating)} on {String(r.answered_at).slice(0, 10)}</div>)}
      </div>
    </Card></div>
  );
}

/** The server's price for a purchase (plan + setup fee + add-ons - coupon). Shown before paying; the payment is checked against it. */
function useQuote(body) {
  const [q, setQ] = useState(null);
  const [err, setErr] = useState('');
  const key = JSON.stringify(body);
  useEffect(() => {
    if (!body) return undefined;
    let live = true;
    const t = setTimeout(() => api.post('/api/billing/quote', body).then((x) => { if (live) { setQ(x); setErr(''); } }).catch((e) => { if (live) { setQ(null); setErr(e.message); } }), 250);
    return () => { live = false; clearTimeout(t); };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return { q, err };
}

const sendProof = (id, file) => { const fd = new FormData(); fd.append('file', file); return api.upload(`/api/billing/payments/${id}/proof`, fd); };

const PAY_TONE = { paid: 'active', pending: 'pending', rejected: 'failed' };
const PAY_LABEL = { paid: 'Paid', pending: 'Waiting for confirmation', rejected: 'Not accepted' };
function PaymentHistory({ rows, canEdit, onChange }) {
  const toast = useToast();
  if (!rows?.length) return null;
  const attach = async (id, file) => { if (!file) return; try { await sendProof(id, file); toast('Receipt file added', 'ok'); onChange(); } catch (e) { toast(e.message, 'err'); } };
  return (
    <Card title="Payment history" flush style={{ marginTop: 16 }}>
      <div className="table-wrap"><table className="t"><thead><tr><th>Date</th><th>Amount</th><th>Method</th><th>Reference</th><th>Status</th><th /></tr></thead>
        <tbody>{rows.map((p) => (
          <tr key={`${p.kind}-${p.id}`}>
            <td>{dateTime(p.date)}</td><td>{fmtMoney(p.amount, p.currency)}{p.plan && <div className="muted">{p.plan}</div>}</td><td>{p.method}</td><td className="mono">{p.reference}</td>
            <td><StatusBadge status={PAY_TONE[p.status] || 'pending'} label={PAY_LABEL[p.status] || p.status} />{p.note && <div className="muted">{p.note}</div>}</td>
            <td className="right nowrap">
              {p.invoice_id && <a className="btn sm" href={`/api/billing/invoices/${p.invoice_id}/pdf`}>Receipt PDF</a>}
              {p.proof && <> <a className="btn sm" href={`/api/billing/payments/${p.id}/proof`} target="_blank" rel="noreferrer">Your file</a></>}
              {canEdit && p.kind === 'payment' && p.status === 'pending' && <label className="btn sm" style={{ cursor: 'pointer' }}>{p.proof ? 'Replace file' : 'Add receipt file'}<input type="file" hidden accept="image/png,image/jpeg,image/webp,application/pdf" onChange={(e) => { attach(p.id, e.target.files?.[0]); e.target.value = ''; }} /></label>}
            </td>
          </tr>))}</tbody></table></div>
    </Card>
  );
}

function StatementCard({ currency }) {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const q = (fmt) => `/api/billing/statement?format=${fmt}${from ? `&from=${from}` : ''}${to ? `&to=${to}` : ''}`;
  return (
    <Card title="Account statement" style={{ marginTop: 16 }}>
      <p className="muted" style={{ marginTop: 0 }}>Every invoice, payment and refund with a running balance{currency ? ` in ${currency}` : ''}. Leave the dates empty for everything.</p>
      <div className="row wrap" style={{ gap: 8, alignItems: 'end' }}>
        <Field label="From"><input className="input" type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="To"><input className="input" type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} /></Field>
        <a className="btn" href={q('pdf')}>Download PDF</a>
        <a className="btn" href={q('csv')}>Download CSV (Excel)</a>
      </div>
    </Card>
  );
}

function PayModal({ data, plan, interval, onClose, onDone }) {
  const toast = useToast();
  const [method, setMethod] = useState(data.methods[0].id);
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const [coupon, setCoupon] = useState('');
  const [addons, setAddons] = useState({});
  const [busy, setBusy] = useState(false);
  const [proof, setProof] = useState(null);
  const m = data.methods.find((x) => x.id === method);
  const p = data.plans.find((x) => x.id === plan);
  const chosen = Object.entries(addons).filter(([, n]) => n > 0).map(([id, quantity]) => ({ id, quantity }));
  const { q, err } = useQuote(m.kind === 'transfer' ? { plan, interval, currency: 'PKR', coupon: coupon.trim() || null, addons: chosen } : { plan, interval, currency: data.currency });
  const pay = async () => {
    setBusy(true);
    try {
      if (m.kind === 'gateway') { const out = await api.post('/api/billing/gateway-checkout', { provider: m.id, plan, interval }); window.location.assign(out.url); return; }
      if (m.kind === 'online') { const out = await api.post('/api/billing/checkout', { plan, interval }); window.location.assign(out.url); return; }
      const made = await api.post('/api/billing/manual-payment', { plan, interval, method, reference, note, coupon: coupon.trim() || null, addons: chosen });
      let attached = true;
      if (proof) { try { await sendProof(made.id, proof); } catch (e) { attached = false; toast(`Your payment was sent, but the receipt file was not attached: ${e.message}. You can add it from Payment history.`, 'err'); } }
      if (attached) toast('Payment submitted. We will confirm it shortly.', 'ok'); onDone();
    } catch (e) { toast(e.message, 'err'); } finally { setBusy(false); }
  };
  return (
    <Modal title={`Pay for ${p.name}`} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy || (m.kind === 'transfer' && (reference.trim().length < 6 || !q))} onClick={pay}>{busy ? 'Please wait…' : m.kind !== 'transfer' ? 'Continue to secure payment' : 'I have paid'}</button></>}>
      <div className="stack">
        <Field label="Payment method"><select className="input" value={method} onChange={(e) => setMethod(e.target.value)}>{data.methods.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select></Field>
        {m.kind === 'transfer' && !!data.addons?.length && (
          <Field label="Add-ons (optional)">
            <div className="stack">{data.addons.map((a) => (
              <label key={a.id} className="row between" style={{ gap: 8 }}><span>{a.name}<span className="muted"> · {a.price.PKR ? fmtMoney((a.entitlements?.topup_credits ? a.price.PKR.month : a.price.PKR[interval]) || 0, 'PKR') : ''} / {SUFFIX[interval]}{a.entitlements?.topup_credits ? ' once' : ''}</span></span>
                <input className="input" type="number" min="0" max="50" style={{ width: 70 }} value={addons[a.id] || 0} onChange={(e) => setAddons({ ...addons, [a.id]: Math.max(0, Number(e.target.value) || 0) })} aria-label={`Quantity of ${a.name}`} /></label>
            ))}</div>
          </Field>
        )}
        {m.kind === 'transfer' && <Field label="Coupon code (optional)"><input className="input" value={coupon} onChange={(e) => setCoupon(e.target.value.toUpperCase())} /></Field>}
        {err && <div className="alert err">{err}</div>}
        {q && (
          <div className="card" style={{ padding: 12 }}>
            {q.lines.map((l, i) => <div key={i} className="row between"><span>{l.label}</span><span className="mono">{fmtMoney(l.amount, q.currency)}</span></div>)}
            <div className="row between" style={{ borderTop: '1px solid var(--border)', marginTop: 6, paddingTop: 6 }}><b>Total now</b><b className="mono">{fmtMoney(q.total, q.currency)}</b></div>
            <div className="muted" style={{ fontSize: 12 }}>Prices include any applicable taxes. The setup fee is charged once.</div>
          </div>
        )}
        {m.kind !== 'transfer' ? <div className="muted">You will pay on a secure page run by our payment provider{m.kind === 'gateway' ? `${m.test_mode ? ' (test mode: no real money, your plan will not change)' : ''}. This pays for one ${interval === 'year' ? 'year' : interval === 'half' ? '6 months' : 'month'}; pay again to renew` : ''}. We never see or store your card number.</div> : q && (
          <>
            <div className="alert info">Send <b>{fmtMoney(q.total, 'PKR')}</b> by {m.label} to <b>{m.account}</b>{m.account_name ? ` (${m.account_name})` : ''}{m.note ? `. ${m.note}` : ''}. Then enter the transaction ID from your receipt. Your plan starts when we confirm the money arrived.</div>
            <Field label="Transaction ID / reference" required><input className="input" value={reference} onChange={(e) => setReference(e.target.value)} /></Field>
            <Field label="Photo or PDF of your payment receipt (optional)" hint="PNG, JPG, WEBP or PDF, up to 5 MB. It helps us confirm your payment faster."><input className="input" type="file" accept="image/png,image/jpeg,image/webp,application/pdf" onChange={(e) => setProof(e.target.files?.[0] || null)} /></Field>
            <Field label="Note (optional)"><input className="input" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          </>
        )}
      </div>
    </Modal>
  );
}

function CloseAccount({ slug }) {
  const toast = useToast();
  const [f, setF] = useState(null);
  if (!slug) return null;
  const send = async () => { try { const r = await api.post('/api/billing/close-request', f); toast(r.message, 'ok'); setF(null); } catch (e) { toast(e.message, 'err'); } };
  return (
    <Card title="Close your account" style={{ marginTop: 16 }}>
      <p className="muted">Export anything you need first (every list and report has Excel/PDF export, and the Super Admin can download the whole database under My Space › Security). We confirm by email before deleting anything; billing records are kept as the law requires.</p>
      {f ? <div className="stack">
        <Field label="Why are you leaving? (optional)"><input className="input" value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} /></Field>
        <Field label={`Type ${slug} to confirm`}><input className="input" value={f.confirm} onChange={(e) => setF({ ...f, confirm: e.target.value.trim().toLowerCase() })} /></Field>
        <div className="row" style={{ gap: 8 }}><button className="btn danger" disabled={f.confirm !== slug} onClick={send}>Ask to close the account</button><button className="btn" onClick={() => setF(null)}>Cancel</button></div>
      </div> : <button className="btn" onClick={() => setF({ reason: '', confirm: '' })}>Ask to close the account and delete our data</button>}
    </Card>
  );
}

/** Inside the Android store app: shows the plan state and the account-closure request, with no purchase or upgrade controls. */
function NativeBilling() {
  const { data } = useFetch('/api/billing');
  if (!data) return <Loading />;
  return (
    <>
      <PageHead title="Plan & Billing" sub="Your subscription" />
      <Card title="Your plan">
        <p style={{ marginTop: 0 }}>Plan: <b>{data.plan || 'None'}</b> · Status: <b>{data.status}</b>{data.period_end ? <> · Renews or ends: <b>{data.period_end}</b></> : null}</p>
        <p className="muted" style={{ marginBottom: 0 }}>Subscriptions are bought and managed on the Agentify website, not in this app. Sign in there with the same account to change plan, add modules or pay an invoice.</p>
      </Card>
      <CloseAccount slug={data.slug} />
    </>
  );
}

export default function Billing() { return inNativeApp() ? <NativeBilling /> : <BillingPage />; }

/** Plan card: plan name, credits, posts and emails left, reel length, and an Upgrade button that jumps to the plan list. */
function PlanCard({ canEdit }) {
  const { data: a } = useFetch('/api/billing/allowance');
  if (!a || (a.credits.total == null && a.posts.per_day == null && a.posts.per_month == null && !a.emails)) return null;
  const left = (total, used) => (total == null ? 'No limit' : `${Math.max(0, total - used).toLocaleString()} left of ${total.toLocaleString()}`);
  const bar = (total, used) => (total ? <div style={{ height: 6, background: 'var(--line, #e5e7eb)', borderRadius: 4, marginTop: 4 }}><div style={{ width: `${Math.min(100, Math.round((used * 100) / total))}%`, height: 6, borderRadius: 4, background: used >= total ? '#b3261e' : 'var(--primary)' }} /></div> : null);
  const off = a.offer?.on ? a.offer.countries?.[a.currency] : null;
  const jump = () => document.getElementById('choose-plan')?.scrollIntoView({ behavior: 'smooth' });
  return (
    <div data-tour="plan-card"><Card title={`Your plan · ${a.plan_name || ''}`} actions={canEdit && a.upgrades.length ? <button className="btn primary sm" data-tour="upgrade" onClick={jump}>Upgrade</button> : null}>
      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(190px,1fr))', gap: 16 }}>
        <div><div className="muted">AI credits this month</div><b>{left(a.credits.total, a.credits.used)}</b>{bar(a.credits.total, a.credits.used)}</div>
        <div><div className="muted">Posts today</div><b>{left(a.posts.per_day, a.posts.today)}</b>{bar(a.posts.per_day, a.posts.today)}</div>
        <div><div className="muted">Posts this month</div><b>{left(a.posts.per_month, a.posts.month)}</b>{bar(a.posts.per_month, a.posts.month)}</div>
        <div><div className="muted">Emails this month</div><b>{a.emails ? left(a.emails.allowance, a.emails.used) : 'Not limited by your plan'}</b>{a.emails && bar(a.emails.allowance, a.emails.used)}</div>
        <div><div className="muted">Longest reel</div><b>{a.reel_seconds ? `${a.reel_seconds} seconds` : 'No plan limit'}</b></div>
      </div>
      {off && <p className="muted" style={{ marginBottom: 0 }}>Launch offer: {off.banner}.</p>}
    </Card></div>
  );
}


/** Agentify Partner Network membership certificate and badges for paying workspaces. */
function PartnerCard({ canEdit }) {
  const toast = useToast();
  const { data, reload } = useFetch('/api/billing/partner');
  const [busy, setBusy] = useState(false);
  if (!data) return null;
  const c = data.certificate;
  const claim = async () => { setBusy(true); try { await api.post('/api/billing/partner', {}); toast('Your partner certificate is ready'); reload(); } catch (e) { toast(e.message, 'err'); } finally { setBusy(false); } };
  const copy = async (text) => { try { await navigator.clipboard.writeText(text); toast('Copied'); } catch { toast('Copy failed. Select the text and copy it.', 'err'); } };
  const snippet = c ? `<a href="${c.verify_url}"><img src="${new URL(c.verify_url).origin}/api/verify/partner/${c.code}/badge.svg" alt="Agentify Partner Network member" width="160" height="160"></a>` : '';
  return (
    <Card title="Partner certificate and badges">
      <div className="stack" data-tour="partner-card">
        {!c && !data.eligible && <div className="muted">{data.message || 'Available to paying workspaces.'}</div>}
        {!c && data.eligible && (
          <>
            {data.tier && <div><PartnerTierChip tier={data.tier} /></div>}
            <div>You are a paying Agentify ERP customer. Get your <b>Agentify Partner Network</b> membership certificate to frame in your office, and badges to share on social media and your website.</div>
            {canEdit && data.self_serve ? <div><button className="btn primary" disabled={busy} onClick={claim}>{busy ? 'Preparing…' : 'Get my certificate'}</button></div>
              : <div className="muted">Your certificate is issued by the Agentify team. Contact support to request it.</div>}
          </>
        )}
        {c && (
          <>
            <div className="row between" style={{ flexWrap: 'wrap', gap: 8 }}>
              <div><b>{c.display_name}</b><div className="muted">Certificate {c.cert_no} · issued {c.issued_at}</div>
                {data.tier && c.in_force && <div style={{ marginTop: 6 }} data-tour="partner-tier"><PartnerTierChip tier={data.tier} /></div>}</div>
              <StatusBadge status={c.in_force ? 'active' : 'inactive'} label={c.in_force ? 'In force' : 'Not in force'} />
            </div>
            {!c.in_force && <div className="alert warn">{data.message} Downloads are paused until then.</div>}
            {c.in_force && data.next_tier && <div className="muted">Move to <b>{data.next_tier.plan_name}</b> to become a <b>{data.next_tier.tier.label}</b>. Your certificate, badges and website seal update on their own.</div>}
            <PartnerDownloads base="/api/billing/partner" certNo={c.cert_no} kinds={data.kinds} themes={data.themes} disabled={!c.in_force} />
            <div className="muted">Anyone can scan the QR code or open <a href={c.verify_url} target="_blank" rel="noreferrer">{c.verify_url.replace(/^https?:\/\//, '')}</a> to check it is genuine. {c.scans ? `Checked ${c.scans} time${c.scans === 1 ? '' : 's'}.` : ''}</div>
            {c.in_force && <details><summary>Add the live seal to your website</summary>
              <p className="muted" style={{ margin: '8px 0' }}>Paste this where you want the seal. It turns grey on its own if your subscription ends.</p>
              <textarea className="input" readOnly rows={3} value={snippet} onFocus={(e) => e.target.select()} />
              <button className="btn sm" style={{ marginTop: 6 }} onClick={() => copy(snippet)}>Copy code</button></details>}
          </>
        )}
      </div>
    </Card>
  );
}

function BillingPage() {
  const { can } = useAuth();
  const toast = useToast();
  const { data, reload } = useFetch('/api/billing');
  useEffect(() => { if (data && window.location.hash === '#feedback') document.getElementById('feedback')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, [!!data]); // eslint-disable-line react-hooks/exhaustive-deps
  const [interval, setInterval] = useState('month');
  const [busy, setBusy] = useState('');
  const [manual, setManual] = useState(null);
  const [paying, setPaying] = useState(null);
  const [sp, setSp] = useSearchParams();
  const gw = sp.get('gw');
  const gwStatus = useFetch(gw ? `/api/billing/gateway-checkout/${gw}` : null);
  useEffect(() => {
    if (!gw || !gwStatus.data || ['paid', 'paid_test', 'failed'].includes(gwStatus.data.status)) { if (gwStatus.data?.status === 'paid') reload(); return undefined; }
    const t = setTimeout(gwStatus.reload, 3000); return () => clearTimeout(t);
  }, [gw, gwStatus.data]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!data) return <Loading />;
  // no online or local method configured: ask the server for its instructions (contact us / bank transfer)
  const choose = async (plan) => {
    if (data.methods?.length) return setPaying(plan);
    setBusy(plan);
    try { const out = await api.post('/api/billing/checkout', { plan, interval }); if (out.mode === 'redirect') window.location.assign(out.url); else setManual({ plan, text: out.instructions }); }
    catch (e) { toast(e.message, 'err'); } finally { setBusy(''); }
  };
  const openPortal = async () => { try { const out = await api.post('/api/billing/portal'); window.location.assign(out.url); } catch (e) { toast(e.message, 'err'); } };
  const lim = data.limits;
  const u = data.usage;
  const seatsUsed = u.seats + u.invited;
  const statusLabel = { trialing: data.locked ? 'Trial ended' : `Free trial · ${data.days_left} day${data.days_left === 1 ? '' : 's'} left`, pending: 'Waiting for first payment', expired: 'Expired (read-only)', past_due: 'Payment due', canceled: 'Cancelled', suspended: 'Suspended' }[data.status];
  const label = statusLabel ? `${statusLabel}${data.plan && data.status !== 'trialing' ? ` · ${data.plans.find((p) => p.id === data.plan)?.name || data.plan}` : ''}` : lim.name;
  const bar = (used, max) => (max == null ? null : <ProgressBar value={Math.min(100, Math.round((used / max) * 100))} tone={used >= max ? 'red' : used / max > 0.8 ? 'amber' : 'green'} />);
  const usageRow = (name, used, max, unit = '') => <div><div className="row between"><span>{name}</span><span className="muted">{used}{unit}{max != null ? ` of ${max}${unit}` : ' · unlimited'}</span></div>{bar(used, max)}</div>;
  const saves = (i) => Math.max(0, ...data.plans.map((p) => { const pr = p.price[data.currency]?.month ? p.price[data.currency] : p.price.PKR; const f = { half: 6, year: 12 }[i]; return pr?.month && pr[i] && pr[i] < pr.month * f ? Math.round((1 - pr[i] / (pr.month * f)) * 100) : 0; }));
  const offered = ['month', 'half', 'year'].filter((i) => i === 'month' || data.plans.some((p) => p.price[data.currency]?.[i] != null || p.price.PKR?.[i] != null));
  return (
    <div>
      <PageHead title="Plan & billing" sub={`${PRODUCT_LABEL[data.product] || ''} · your plan, usage and invoices`} />
      <PlanCard canEdit={can('settings', 'edit')} />
      {sp.get('cancelled') === '1' && <div className="alert warn row between">You cancelled the online payment. Nothing was charged. <button className="btn sm" onClick={() => setSp({}, { replace: true })}>Dismiss</button></div>}
      {gw && gwStatus.data && (() => {
        const st = gwStatus.data.status;
        const [tone, text] = st === 'paid' ? ['ok', 'Payment received. Your plan is active.'] : st === 'paid_test' ? ['info', 'Test payment confirmed. No real money moved and your plan did not change.']
          : st === 'received' ? ['info', 'We received your payment and are activating your plan. This page will update shortly.'] : st === 'failed' ? ['err', 'The online payment could not be confirmed. If money left your account, please contact us.'] : ['info', 'Confirming your payment with the provider. You do not need to pay again.'];
        return <div className={`alert ${tone} row between`}><span>{text}</span><button className="btn sm" onClick={() => setSp({}, { replace: true })}>Dismiss</button></div>;
      })()}
      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(280px,1fr))', marginBottom: 16 }}>
        <Card title="Current plan">
          <div className="stack">
            <div className="row between"><b style={{ fontSize: 18 }}>{label}</b><StatusBadge status={data.locked ? 'inactive' : data.status === 'past_due' ? 'pending' : 'active'} /></div>
            {data.status === 'trialing' && data.trial_ends_at && <div className="muted">Trial started {localWhen(data.trial_started_at)} and ends {localWhen(data.trial_ends_at)} (your local time).</div>}
            {data.trial_note && <div className="muted">{data.trial_note}.</div>}
            {data.period_end && <div className="muted">{data.status === 'canceled' ? 'Access until' : data.status === 'expired' ? 'Ended' : 'Paid until'} {data.period_end}</div>}
            {data.status === 'past_due' && <div className="muted">Pay by {data.grace_until} to keep editing.</div>}
            {data.locked && <div className="muted">Your data is safe: you can still sign in, view and export everything. Nothing is deleted.</div>}
            {data.plan === 'legacy' && <div className="muted">This workspace is not metered.</div>}
            <div className="muted">Products: {(data.products || []).map((p) => PRODUCT_LABEL[p]).join(' + ')}</div>
            {data.card_portal && can('settings', 'edit') && <button className="btn sm" onClick={openPortal}>Manage card, plan or cancel</button>}
            {data.payments?.filter((p) => p.status === 'pending').map((p) => <div key={p.id} className="alert info">Payment of PKR {p.amount.toLocaleString('en-PK')} by {data.methods.find((m) => m.id === p.method)?.label || p.method} is waiting for confirmation (ref {p.reference}).</div>)}
          </div>
        </Card>
        <Card title="Usage">
          <div className="stack">
            {usageRow(`Team members${u.invited ? ` (${u.invited} invited)` : ''}`, seatsUsed, lim.seats)}
            {usageRow('Projects', u.projects, lim.projects)}
            {data.products?.includes('real_estate') && usageRow('Properties', u.properties, lim.properties)}
            {usageRow('File storage', u.storage_mb, lim.storage_mb, ' MB')}
            <div className="row between"><span>Website / partner API</span><span className="muted">{lim.api_access ? 'Included' : 'Not included'}</span></div>
            {!!data.my_addons?.filter((a) => a.status === 'active').length && <div className="muted">Add-ons: {data.my_addons.filter((a) => a.status === 'active').map((a) => `${a.name} x ${a.quantity}`).join(', ')}</div>}
          </div>
        </Card>
      </div>
      {data.plan !== 'legacy' && <div style={{ marginBottom: 16 }}><PartnerCard canEdit={can('settings', 'edit')} /></div>}
      {data.plan !== 'legacy' && (
        <div id="choose-plan"><Card title={`Choose a plan · ${PRODUCT_LABEL[data.product] || ''}`} actions={<div className="row" style={{ gap: 6 }}>{offered.map((i) => <button key={i} className={`btn sm ${interval === i ? 'primary' : ''}`} onClick={() => setInterval(i)}>{PERIOD_NAME[i]}{i !== 'month' && saves(i) ? ` (save ${saves(i)}%)` : ''}</button>)}</div>}>
          <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(220px,1fr))' }}>
            {data.plans.map((p) => {
              const current = data.plan === p.id && data.status === 'active';
              const fee = p.setup_fee?.[data.currency] || p.setup_fee?.PKR;
              return (
                <div key={p.id} className="card" style={{ padding: 16, border: current || p.highlight ? '2px solid var(--primary)' : undefined }}>
                  <div className="row between"><b style={{ fontSize: 16 }}>{p.name}</b>{p.highlight && <StatusBadge status="active" label="Recommended" />}</div>
                  {p.product === 'bundle' && <div className="muted">Both products</div>}
                  <div style={{ fontSize: 26, fontWeight: 700, margin: '8px 0' }}>{price(p, data.currency, interval)}<small className="muted" style={{ fontSize: 13, fontWeight: 400 }}> / {SUFFIX[interval]}</small></div>
                  {fee ? <div className="muted" style={{ marginBottom: 6 }}>+ one-time setup fee {fmtMoney(fee, p.setup_fee?.[data.currency] ? data.currency : 'PKR')}</div> : null}
                  <ul className="muted" style={{ paddingLeft: 18, margin: '0 0 12px' }}>
                    <li>{p.seats == null ? 'Unlimited' : `Up to ${p.seats}`} team members</li>{p.allowances?.flags?.project_inventory !== false && <li>{p.projects == null ? 'Unlimited' : `Up to ${p.projects}`} projects</li>}
                    {p.product !== 'construction' && <li>{p.properties == null ? 'Unlimited' : `Up to ${p.properties.toLocaleString()}`} properties</li>}
                    <li>{p.storage_mb == null ? 'Unlimited' : `${Math.round(p.storage_mb / 1024 * 10) / 10} GB`} file storage</li>
                    {p.api_access && <li>Website / partner API</li>}
                    {planText(p, data.currency).features.map((f) => <li key={f}>{f}</li>)}
                  </ul>
                  {can('settings', 'edit') ? <button className="btn primary" style={{ width: '100%' }} disabled={current || busy === p.id} onClick={() => choose(p.id)}>{current ? 'Current plan' : busy === p.id ? 'Opening…' : data.status === 'active' ? 'Switch to this plan' : 'Choose plan'}</button> : <div className="muted">Ask an admin to change plan.</div>}
                </div>
              );
            })}
          </div>
        </Card></div>
      )}
      <FeedbackCard rows={data.feedback} onChange={reload} />
      <ServiceInvoices rows={data.service_invoices} />
      {data.invoices?.length > 0 && (
        <Card title="Invoices & receipts" flush style={{ marginTop: 16 }}>
          <table className="t"><thead><tr><th>Date</th><th>Amount</th><th>Covers</th><th>Status</th><th /></tr></thead>
            <tbody>{data.invoices.map((i) => <tr key={i.id}><td>{dateTime(i.created_at)}</td><td>{fmtMoney(i.amount, i.currency)}</td><td className="muted">{i.period_start ? `${i.period_start} → ${i.period_end}` : ''}</td><td><StatusBadge status={i.status === 'paid' ? 'active' : 'pending'} label={i.status} /></td><td className="right"><a className="btn sm" href={`/api/billing/invoices/${i.id}/pdf`}>PDF</a>{i.hosted_url && <> <a className="btn sm" href={i.hosted_url} target="_blank" rel="noreferrer">View online</a></>}</td></tr>)}</tbody></table>
        </Card>
      )}
      {data.plan !== 'legacy' && <PaymentHistory rows={data.history} canEdit={can('settings', 'edit')} onChange={reload} />}
      {data.plan !== 'legacy' && (data.invoices?.length > 0 || data.history?.length > 0 || data.service_invoices?.length > 0) && <StatementCard currency={data.invoices?.[0]?.currency || data.service_invoices?.[0]?.currency} />}
      {data.refunds?.length > 0 && (
        <Card title="Refunds" flush style={{ marginTop: 16 }}>
          <table className="t"><tbody>{data.refunds.map((r) => <tr key={r.id}><td>{dateTime(r.created_at)}</td><td>{fmtMoney(r.amount, r.currency)}</td><td className="muted">{r.reason || ''}</td></tr>)}</tbody></table>
        </Card>
      )}
      {!data.invoices?.length && !data.service_invoices?.length && data.plan !== 'legacy' && <Empty title="No invoices yet" />}
      {data.plan !== 'legacy' && can('settings', 'edit') && <CloseAccount slug={data.slug} />}
      {paying && <PayModal data={data} plan={paying} interval={interval} onClose={() => setPaying(null)} onDone={() => { setPaying(null); reload(); }} />}
      {manual && <Modal title="Activate your plan" size="sm" onClose={() => setManual(null)} footer={<button className="btn primary" onClick={() => setManual(null)}>Close</button>}><p>{manual.text}</p></Modal>}
    </div>
  );
}
