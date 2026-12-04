// Email templates and campaigns (v1.159), inside one workspace.
//
// A template is a list of blocks (shared/emailBlocks.js) built in the drag-and-drop editor. A campaign sends one design to a
// filtered list of contacts (a smart list and/or stage, source, tag and owner filters) as MARKETING mail:
//   * only contacts with recorded marketing consent and no opt-out or suppression receive it; everyone else is listed as
//     skipped with the reason (importing contacts never grants consent);
//   * every message has a one-click unsubscribe link and List-Unsubscribe headers, and the company name and address;
//   * an optional second subject line (A/B test) is sent to a random half, and the report compares the two;
//   * a sending domain verified less than 30 days ago is warmed up: at most the day's warm-up cap goes out, the rest the next days;
//   * the plan's marketing allowance applies; when it runs out the campaign pauses and says so.
// Replies come back into the Email inbox as a conversation with that contact (emailConversations.receiveReply).
import crypto from 'node:crypto';
import { all, get, run, getSetting } from '../db.js';
import { activity } from '../audit.js';
import { bad, notFound, jparse } from '../util.js';
import { currentTenant } from '../context.js';
import { enqueue, pdb, tenantBaseUrl } from './tenantEmail.js';
import { sendersForUser, activeSenderFor, domainForSender, warmupCap } from './emailSenders.js';
import { eligibility, unsubscribeUrl, lc, isAddress } from './emailConsent.js';
import { varsFor } from './sequences.js';
import { buildWhere } from '../filters.js';
import { CONTACT_FIELDS } from '../routes/crm.js';
import { cleanBlocks, cleanSettings, renderEmail, renderText, fillVars } from '../../../shared/emailBlocks.js';

const utc = (ms = Date.now()) => new Date(ms).toISOString().slice(0, 19).replace('T', ' ');
const cleanOrBad = (fn) => { try { return fn(); } catch (e) { throw bad(e.message); } };
export const MAX_AUDIENCE = 20000;
const BATCH = 300;

// ---------------------------------------------------------------- templates
const tview = (t) => t && ({ ...t, blocks: jparse(t.blocks, []), settings: jparse(t.settings, {}) });
export const listTemplates = () => all('SELECT t.id,t.name,t.subject,t.updated_at,u.name created_by_name FROM email_templates t LEFT JOIN users u ON u.id=t.created_by ORDER BY t.updated_at DESC, t.id DESC');
export function getTemplate(id) { const t = tview(get('SELECT * FROM email_templates WHERE id=?', Number(id))); if (!t) throw notFound('Template not found'); return t; }
export function saveTemplate(user, id, b) {
  const name = String(b.name || '').trim();
  if (!name || name.length > 120) throw bad('Give the template a name (up to 120 characters)');
  const blocks = cleanOrBad(() => cleanBlocks(b.blocks));
  if (!blocks.length) throw bad('Add at least one block');
  const settings = cleanSettings(b.settings), subject = String(b.subject || '').slice(0, 200), pre = String(b.preheader || '').slice(0, 200);
  if (id) {
    getTemplate(id);
    run("UPDATE email_templates SET name=?, subject=?, preheader=?, blocks=?, settings=?, updated_at=datetime('now') WHERE id=?", name, subject, pre, JSON.stringify(blocks), JSON.stringify(settings), Number(id));
    return Number(id);
  }
  if (get('SELECT COUNT(*) n FROM email_templates').n >= 200) throw bad('A workspace can keep up to 200 templates');
  return Number(run('INSERT INTO email_templates(name,subject,preheader,blocks,settings,created_by) VALUES(?,?,?,?,?,?)', name, subject, pre, JSON.stringify(blocks), JSON.stringify(settings), user.id).lastInsertRowid);
}
export const deleteTemplate = (id) => { if (!run('DELETE FROM email_templates WHERE id=?', Number(id)).changes) throw notFound('Template not found'); };

// ---------------------------------------------------------------- audience
const asList = (v, n = 50) => (Array.isArray(v) ? v : []).map((x) => String(x).trim()).filter(Boolean).slice(0, n);
export function cleanAudience(a = {}) {
  return {
    smart_list_id: a.smart_list_id ? Number(a.smart_list_id) : null,
    type: ['lead', 'customer'].includes(a.type) ? a.type : 'all',
    stage_ids: asList(a.stage_ids).map(Number).filter(Boolean),
    sources: asList(a.sources), tags: asList(a.tags), agent_ids: asList(a.agent_ids).map(Number).filter(Boolean),
  };
}
/** Contacts with an email address that match the audience (before consent checks). */
export function audienceContacts(audience, user = null) {
  const a = cleanAudience(audience);
  const where = ["c.email IS NOT NULL AND trim(c.email)<>''"], p = [];
  if (a.smart_list_id) {
    const sl = get('SELECT * FROM smart_lists WHERE id=?', a.smart_list_id);
    if (!sl || (user && sl.owner_id !== user.id && !sl.shared)) throw bad('Choose one of your smart lists');
    const w = buildWhere(CONTACT_FIELDS, sl.logic, jparse(sl.rules, [])); where.push(w.sql); p.push(...w.params);
  }
  if (a.type === 'lead') where.push('c.is_customer=0');
  if (a.type === 'customer') where.push('c.is_customer=1');
  if (a.stage_ids.length) { where.push(`c.stage_id IN (${a.stage_ids.map(() => '?').join(',')})`); p.push(...a.stage_ids); }
  if (a.sources.length) { where.push(`lower(c.lead_source) IN (${a.sources.map(() => '?').join(',')})`); p.push(...a.sources.map((x) => x.toLowerCase())); }
  if (a.agent_ids.length) { where.push(`c.agent_id IN (${a.agent_ids.map(() => '?').join(',')})`); p.push(...a.agent_ids); }
  if (a.tags.length) { where.push(`EXISTS (SELECT 1 FROM json_each(CASE WHEN json_valid(c.tags) THEN c.tags ELSE '[]' END) j WHERE lower(j.value) IN (${a.tags.map(() => '?').join(',')}))`); p.push(...a.tags.map((x) => x.toLowerCase())); }
  return all(`SELECT c.* FROM contacts c WHERE ${where.join(' AND ')} ORDER BY c.id LIMIT ${MAX_AUDIENCE + 1}`, ...p);
}
const REASON = { invalid_address: 'invalid address', suppressed: 'bounced or blocked', opted_out: 'unsubscribed', no_consent: 'no marketing consent', duplicate: 'same address twice' };
/** Who would receive it, and why the others would not. */
export function previewAudience(audience, user = null) {
  const rows = audienceContacts(audience, user);
  const seen = new Set(), out = { matched: Math.min(rows.length, MAX_AUDIENCE), eligible: 0, skipped: {}, too_many: rows.length > MAX_AUDIENCE, sample: [] };
  for (const c of rows.slice(0, MAX_AUDIENCE)) {
    const e = lc(c.email);
    const el = seen.has(e) ? { ok: false, reason: 'duplicate' } : eligibility(e, 'marketing');
    seen.add(e);
    if (el.ok) { out.eligible++; if (out.sample.length < 5) out.sample.push({ id: c.id, name: c.full_name, email: e }); }
    else out.skipped[REASON[el.reason] || el.reason] = (out.skipped[REASON[el.reason] || el.reason] || 0) + 1;
  }
  return out;
}

// ---------------------------------------------------------------- campaigns
const cview = (c) => c && ({ ...c, blocks: jparse(c.blocks, []), settings: jparse(c.settings, {}), audience: cleanAudience(jparse(c.audience, {})) });
export const listCampaigns = () => all(`SELECT c.id,c.name,c.status,c.subject,c.subject_b,c.scheduled_at,c.started_at,c.finished_at,c.pause_reason,c.created_at,u.name created_by_name,
    (SELECT COUNT(*) FROM email_campaign_recipients r WHERE r.campaign_id=c.id AND r.state='queued') sent_count
  FROM email_campaigns c LEFT JOIN users u ON u.id=c.created_by ORDER BY c.id DESC LIMIT 200`);
export function getCampaign(id) { const c = cview(get('SELECT * FROM email_campaigns WHERE id=?', Number(id))); if (!c) throw notFound('Campaign not found'); return c; }

export function saveCampaign(user, id, b) {
  const t = currentTenant();
  const prev = id ? getCampaign(id) : null;
  if (prev && !['draft', 'scheduled', 'paused'].includes(prev.status)) throw bad('A campaign that is sending or finished cannot be changed. Duplicate it instead.');
  const name = String(b.name || '').trim();
  if (!name || name.length > 120) throw bad('Give the campaign a name (up to 120 characters)');
  const subject = String(b.subject || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 200), subjectB = String(b.subject_b || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 200);
  const blocks = cleanOrBad(() => cleanBlocks(b.blocks)), settings = cleanSettings(b.settings), audience = cleanAudience(b.audience);
  const senderId = b.sender_id ? Number(b.sender_id) : null;
  if (senderId && !sendersForUser(t.id, user.id).some((s) => s.id === senderId)) throw bad('You cannot send from that address. Choose one of yours or a shared address.');
  const fields = [name, senderId, subject, subjectB || null, String(b.preheader || '').slice(0, 200), JSON.stringify(blocks), JSON.stringify(settings), JSON.stringify(audience)];
  if (prev) {
    run("UPDATE email_campaigns SET name=?, sender_id=?, subject=?, subject_b=?, preheader=?, blocks=?, settings=?, audience=?, status=CASE WHEN status='scheduled' THEN 'draft' ELSE status END, updated_at=datetime('now') WHERE id=?", ...fields, prev.id);
    return prev.id;
  }
  return Number(run('INSERT INTO email_campaigns(name,sender_id,subject,subject_b,preheader,blocks,settings,audience,created_by) VALUES(?,?,?,?,?,?,?,?,?)', ...fields, user.id).lastInsertRowid);
}
export function duplicateCampaign(user, id) {
  const c = getCampaign(id);
  return Number(run('INSERT INTO email_campaigns(name,sender_id,subject,subject_b,preheader,blocks,settings,audience,created_by) VALUES(?,?,?,?,?,?,?,?,?)',
    `${c.name} (copy)`.slice(0, 120), c.sender_id, c.subject, c.subject_b, c.preheader, JSON.stringify(c.blocks), JSON.stringify(c.settings), JSON.stringify(c.audience), user.id).lastInsertRowid);
}
export function deleteCampaign(id) {
  const c = getCampaign(id);
  if (!['draft', 'cancelled'].includes(c.status)) throw bad('Only a draft or cancelled campaign can be deleted');
  run('DELETE FROM email_campaign_recipients WHERE campaign_id=?', c.id); run('DELETE FROM email_campaigns WHERE id=?', c.id);
}

function readyCheck(c, user) {
  const t = currentTenant();
  if (!c.subject) throw bad('Write a subject line');
  if (!c.blocks.length) throw bad('Design the email first (add at least one block)');
  if (!c.sender_id || !activeSenderFor(t.id, c.sender_id)) throw bad('Choose a verified From address');
  if (user && !sendersForUser(t.id, user.id).some((s) => s.id === c.sender_id)) throw bad('You cannot send from that address');
  if (!getSetting('company_address')) throw bad('Add your business address first (Settings > Receipts & Branding). The law in most countries requires it at the bottom of marketing email.');
  const p = previewAudience(c.audience, user);
  if (!p.eligible) throw bad('Nobody in this audience can receive marketing email yet (no recorded consent, or everyone unsubscribed).');
  if (p.too_many) throw bad(`A campaign can go to up to ${MAX_AUDIENCE.toLocaleString('en')} contacts. Narrow the audience.`);
  return p;
}
/** Send now or at a time. */
export function scheduleCampaign(user, id, { at = null } = {}) {
  const c = getCampaign(id);
  if (!['draft', 'paused'].includes(c.status)) throw bad('This campaign is already scheduled or sent');
  const p = readyCheck(c, user);
  let when = Date.now();
  if (at) { when = Date.parse(at); if (!Number.isFinite(when)) throw bad('Choose a valid date and time'); if (when > Date.now() + 90 * 86400000) throw bad('You can schedule up to 90 days ahead'); when = Math.max(when, Date.now()); }
  run("UPDATE email_campaigns SET status=?, scheduled_at=?, pause_reason=NULL, updated_at=datetime('now') WHERE id=?", c.status === 'paused' ? 'sending' : 'scheduled', utc(when), c.id);
  return { ...p, scheduled_at: utc(when) };
}
export function cancelCampaign(id) {
  const c = getCampaign(id);
  if (!['scheduled', 'sending', 'paused'].includes(c.status)) throw bad('Only a scheduled or sending campaign can be stopped');
  run("UPDATE email_campaigns SET status=?, updated_at=datetime('now') WHERE id=?", c.status === 'scheduled' ? 'draft' : 'cancelled', c.id);
  // messages already handed to the queue but not yet sent are cancelled too
  const t = currentTenant();
  const ids = all("SELECT queue_id FROM email_campaign_recipients WHERE campaign_id=? AND state='queued' AND queue_id IS NOT NULL", c.id).map((r) => r.queue_id);
  let stopped = 0;
  if (ids.length) {
    const d = pdb();
    for (const qid of ids) {
      const r = d.prepare("SELECT id FROM email_queue WHERE id=? AND tenant_id=? AND status='queued'").get(qid, t.id);
      if (r) { d.prepare("UPDATE email_queue SET status='cancelled', quota_state='released', last_error='campaign stopped', final_at=datetime('now'), html_body=NULL, text_body=NULL WHERE id=?").run(qid); stopped++; }
    }
  }
  return { stopped };
}

/** One message for one contact. */
export function buildMessage(c, contact, { variant = 'a', base = null } = {}) {
  const t = currentTenant();
  const vars = varsFor(contact);
  const subject = fillVars(variant === 'b' && c.subject_b ? c.subject_b : c.subject, vars).slice(0, 300);
  const filled = c.blocks.map((b) => Object.fromEntries(Object.entries(b).map(([k, v]) => [k, typeof v === 'string' ? fillVars(v, vars) : v])));
  const unsub = unsubscribeUrl(contact.email, base ?? tenantBaseUrl(t));
  const footer = [getSetting('company_name') || t?.name, getSetting('company_address')].filter(Boolean).join(' · ');
  return { subject, html: renderEmail(filled, c.settings, { footer, unsubscribeUrl: unsub, preheader: fillVars(c.preheader || '', vars) }), text: renderText(filled, { footer, unsubscribeUrl: unsub }),
    headers: { 'List-Unsubscribe': `<${unsub}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } };
}

/** Send a test of the campaign to the person (operational, their own address). */
export function sendTest(user, id) {
  const c = getCampaign(id);
  if (!c.sender_id) throw bad('Choose a From address first');
  const me = get('SELECT email FROM users WHERE id=?', user.id)?.email;
  if (!me || !isAddress(me)) throw bad('Your user has no email address');
  const sample = audienceContacts(c.audience, user).find((x) => isAddress(lc(x.email))) || { full_name: user.name, email: me };
  const m = buildMessage(c, { ...sample, email: me });
  return enqueue({ tenant: currentTenant(), category: 'operational', to: me, subject: `[Test] ${m.subject}`, html: m.html, text: m.text, senderId: c.sender_id, idemKey: `camp-test:${c.id}:${crypto.randomUUID()}`, refKind: 'campaign_test', refId: c.id });
}

function materialize(c) {
  const rows = audienceContacts(c.audience).slice(0, MAX_AUDIENCE);
  // random order, so an A/B split is fair and warm-up days are not decided by contact age
  for (let i = rows.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [rows[i], rows[j]] = [rows[j], rows[i]]; }
  const seen = new Set();
  let n = 0;
  for (const ct of rows) {
    const e = lc(ct.email);
    const el = seen.has(e) ? { ok: false, reason: 'duplicate' } : eligibility(e, 'marketing');
    seen.add(e);
    const variant = c.subject_b ? (n % 2 ? 'b' : 'a') : 'a';
    if (el.ok) n++;
    run('INSERT OR IGNORE INTO email_campaign_recipients(campaign_id,contact_id,email,variant,state,skip_reason) VALUES(?,?,?,?,?,?)', c.id, ct.id, e, variant, el.ok ? 'pending' : 'skipped', el.ok ? null : REASON[el.reason] || el.reason);
  }
}

/** Campaign mail already counted today for one sending domain (for warm-up). */
function sentTodayFrom(tenantId, domain, nowMs) {
  return pdb().prepare("SELECT COUNT(*) n FROM email_queue WHERE tenant_id=? AND category='marketing' AND day=? AND quota_state IN ('reserved','committed') AND from_addr LIKE ?")
    .get(tenantId, utc(nowMs).slice(0, 10), `%@${domain}>`).n;
}

/** Runner step for this workspace: start due campaigns and hand the next batch of each to the email queue. */
export function runCampaigns(nowMs = Date.now()) {
  const t = currentTenant();
  const out = { started: 0, queued: 0, finished: 0, paused: 0 };
  for (const raw of all("SELECT * FROM email_campaigns WHERE (status='scheduled' AND scheduled_at<=?) OR status='sending'", utc(nowMs))) {
    const c = cview(raw);
    if (c.status === 'scheduled') {
      materialize(c);
      run("UPDATE email_campaigns SET status='sending', started_at=? WHERE id=?", utc(nowMs), c.id);
      out.started++;
    }
    const dom = domainForSender(t.id, c.sender_id);
    if (!dom || dom.status !== 'verified') { run("UPDATE email_campaigns SET status='paused', pause_reason=? WHERE id=?", 'The From address is no longer verified. Choose another one and resume.', c.id); out.paused++; continue; }
    const cap = warmupCap(dom, nowMs);
    let room = cap == null ? BATCH : Math.max(0, Math.min(BATCH, cap - sentTodayFrom(t.id, dom.domain, nowMs)));
    const pending = room ? all("SELECT * FROM email_campaign_recipients WHERE campaign_id=? AND state='pending' ORDER BY id LIMIT ?", c.id, room) : [];
    let paused = null;
    for (const r of pending) {
      const ct = get('SELECT * FROM contacts WHERE id=?', r.contact_id);
      if (!ct || lc(ct.email) !== r.email) { run("UPDATE email_campaign_recipients SET state='skipped', skip_reason='contact changed or removed' WHERE id=?", r.id); continue; }
      try {
        const m = buildMessage(c, ct, { variant: r.variant });
        const q = enqueue({ tenant: t, category: 'marketing', to: r.email, subject: m.subject, html: m.html, text: m.text, headers: m.headers, senderId: c.sender_id, contactId: ct.id,
          idemKey: `camp:${c.id}:${ct.id}`, refKind: 'campaign', refId: c.id, trackReplies: true, nowMs });
        run("UPDATE email_campaign_recipients SET state='queued', queue_id=?, send_after=? WHERE id=?", q.id, utc(nowMs), r.id);
        out.queued++;
      } catch (e) {
        if (['quota_exhausted', 'daily_limit', 'paused', 'not_configured', 'sender_not_verified'].includes(e.code)) { paused = e.message; break; }
        run("UPDATE email_campaign_recipients SET state='skipped', skip_reason=? WHERE id=?", String(REASON[e.code] || e.message).slice(0, 120), r.id);
      }
    }
    if (paused) { run("UPDATE email_campaigns SET status='paused', pause_reason=? WHERE id=?", paused, c.id); out.paused++; continue; }
    const left = get("SELECT COUNT(*) n FROM email_campaign_recipients WHERE campaign_id=? AND state='pending'", c.id).n;
    if (!left) { run("UPDATE email_campaigns SET status='sent', finished_at=?, pause_reason=NULL WHERE id=?", utc(nowMs), c.id); out.finished++; }
    else if (cap != null) run('UPDATE email_campaigns SET pause_reason=? WHERE id=?', `Warming up the domain: ${cap} campaign emails today; ${left} more go out over the next days automatically.`, c.id);
  }
  return out;
}

// ---------------------------------------------------------------- reports
function queueStats(tenantId, ids) {
  const z = { sent: 0, delivered: 0, opened: 0, clicked: 0, bounced: 0, complained: 0, failed: 0, waiting: 0, replied: 0 };
  if (!ids.length) return z;
  const d = pdb();
  for (let i = 0; i < ids.length; i += 500) {
    const part = ids.slice(i, i + 500), ph = part.map(() => '?').join(',');
    const r = d.prepare(`SELECT SUM(status IN ('accepted','delivered','bounced','complained')) sent, SUM(status='delivered') delivered, SUM(opens>0) opened, SUM(clicks>0) clicked,
      SUM(status='bounced') bounced, SUM(status='complained') complained, SUM(status IN ('failed','suppressed','cancelled')) failed, SUM(status IN ('queued','sending','ambiguous')) waiting
      FROM email_queue WHERE tenant_id=? AND id IN (${ph})`).get(tenantId, ...part);
    for (const k of Object.keys(r)) z[k] += r[k] || 0;
    try { z.replied += d.prepare(`SELECT COUNT(DISTINCT queue_id) n FROM email_inbound WHERE tenant_id=? AND kind='reply' AND queue_id IN (${ph})`).get(tenantId, ...part).n; } catch { /* no inbound table yet */ }
  }
  return z;
}
const pct = (a, b) => (b ? Math.round((a * 1000) / b) / 10 : 0);
const withRates = (s) => ({ ...s, open_rate: pct(s.opened, s.delivered || s.sent), click_rate: pct(s.clicked, s.delivered || s.sent), reply_rate: pct(s.replied, s.sent), bounce_rate: pct(s.bounced, s.sent) });

export function campaignReport(id) {
  const t = currentTenant();
  const c = getCampaign(id);
  const recips = all('SELECT variant,state,skip_reason,queue_id,email FROM email_campaign_recipients WHERE campaign_id=?', c.id);
  const skipped = {};
  for (const r of recips.filter((x) => x.state === 'skipped')) skipped[r.skip_reason || 'other'] = (skipped[r.skip_reason || 'other'] || 0) + 1;
  const ids = (v) => recips.filter((r) => r.queue_id && (!v || r.variant === v)).map((r) => r.queue_id);
  const emails = recips.filter((r) => r.state === 'queued').map((r) => r.email);
  let unsubscribed = 0;
  if (c.started_at && emails.length) {
    for (let i = 0; i < emails.length; i += 500) { const part = emails.slice(i, i + 500); unsubscribed += get(`SELECT COUNT(DISTINCT email_lc) n FROM email_suppressions WHERE scope='marketing' AND created_at>=? AND email_lc IN (${part.map(() => '?').join(',')})`, c.started_at, ...part).n; }
  }
  const dom = c.sender_id ? domainForSender(t.id, c.sender_id) : null;
  return {
    campaign: { id: c.id, name: c.name, status: c.status, subject: c.subject, subject_b: c.subject_b, started_at: c.started_at, finished_at: c.finished_at, pause_reason: c.pause_reason },
    recipients: { total: recips.length, queued: recips.filter((r) => r.state === 'queued').length, pending: recips.filter((r) => r.state === 'pending').length, skipped },
    totals: withRates({ ...queueStats(t.id, ids()), unsubscribed }),
    variants: c.subject_b ? { a: { subject: c.subject, ...withRates(queueStats(t.id, ids('a'))) }, b: { subject: c.subject_b, ...withRates(queueStats(t.id, ids('b'))) } } : null,
    tracking: { opens: !!dom?.open_tracking, clicks: !!dom?.click_tracking },
  };
}

/** Email by team member over a period: personal emails sent and how they did, and replies received on their conversations. */
export function agentReport({ days = 30, mineOnly = null } = {}) {
  const t = currentTenant();
  const since = utc(Date.now() - Math.min(365, Math.max(1, Number(days) || 30)) * 86400000);
  const users = all(`SELECT DISTINCT u.id,u.name FROM email_messages m JOIN users u ON u.id=m.user_id WHERE m.direction='out' AND m.created_at>=?${mineOnly ? ' AND u.id=?' : ''} ORDER BY u.name`, since, ...(mineOnly ? [mineOnly] : []));
  return users.map((u) => {
    const ids = all("SELECT queue_id FROM email_messages WHERE direction='out' AND user_id=? AND created_at>=? AND queue_id IS NOT NULL AND (flag IS NULL OR flag<>'campaign')", u.id, since).map((r) => r.queue_id);
    const s = queueStats(t.id, ids);
    const replies = get("SELECT COUNT(*) n FROM email_messages m JOIN email_threads th ON th.id=m.thread_id WHERE m.direction='in' AND m.created_at>=? AND th.assigned_to=?", since, u.id).n;
    const convs = get("SELECT COUNT(DISTINCT thread_id) n FROM email_messages WHERE direction='out' AND user_id=? AND created_at>=?", u.id, since).n;
    return { user_id: u.id, name: u.name, conversations: convs, ...withRates({ ...s, replied: replies }) };
  });
}
export function campaignsReport({ days = 90 } = {}) {
  const since = utc(Date.now() - Math.min(365, Math.max(1, Number(days) || 90)) * 86400000);
  return all("SELECT id FROM email_campaigns WHERE started_at>=? ORDER BY started_at DESC LIMIT 50", since).map((c) => { const r = campaignReport(c.id); return { ...r.campaign, recipients: r.recipients.total, ...r.totals }; });
}

export function logCampaignActivity(user, c, what) { try { activity(null, user, what, { detail: c.name, entityType: 'email_campaign', entityId: c.id }); } catch { /* the timeline is best effort */ } }
