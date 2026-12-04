// Two-way email with contacts (v1.158), inside one workspace.
//
// A team member writes to a contact from the contact page or the Email inbox. The message goes through the tenant email
// queue like every other workspace mail (verified sender, suppression, allowance, idempotency), as an OPERATIONAL message:
// it is a personal one-to-one reply to someone already in touch with the business, never a campaign.
// When the server has an inbound reply domain, the message carries a signed Reply-To (emailInbound.js); the customer's answer
// comes back to OUR address, is matched to the queue row, and lands here as an incoming message in the same thread.
// Without an inbound domain, replies go to the sender's own mailbox (its Reply-To, else the From address) and the UI says so.
//
// Who sees what: roles limited to their own records (own_scope) see a thread only when it is assigned to them or the contact
// is theirs, exactly like the WhatsApp inbox. A personal sender address can only be used by the person it belongs to.
import crypto from 'node:crypto';
import { all, get, run } from '../db.js';
import { activity, notify } from '../audit.js';
import { bad, notFound, forbidden } from '../util.js';
import { currentTenant } from '../context.js';
import { enqueue, warnThresholds, pdb, sendState, PAUSE_TEXT, cancelById } from './tenantEmail.js';
import { sendersForUser } from './emailSenders.js';
import { onInbound, inboundDomain } from './emailInbound.js';
import { isAddress, lc } from './emailConsent.js';

const utc = () => new Date().toISOString().slice(0, 19).replace('T', ' ');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const preview = (s) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, 140);

/** Plain text written by a person -> a simple, personal-looking HTML body (no template chrome, no tracking). */
export function personalHtml(text) {
  const paras = String(text || '').replace(/\r\n/g, '\n').split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.55;color:#1f2933">${paras.map((p) => `<p style="margin:0 0 12px">${esc(p).replace(/\n/g, '<br>')}</p>`).join('')}</div>`;
}

/** Incoming HTML -> text, for a message that came without a text part. Nothing from it is ever rendered as HTML. */
export function htmlToText(html) {
  return String(html || '')
    .replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|li|tr|h[1-6]|blockquote)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** Split a reply into what the person wrote and the quoted earlier message ("On ... wrote:", "-----Original Message-----", "> ..."). */
export function splitQuoted(text) {
  const lines = String(text || '').replace(/\r\n/g, '\n').split('\n');
  let cut = -1;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i].trim();
    const joined = `${l} ${(lines[i + 1] || '').trim()}`;
    if (/^-{2,}\s*Original Message\s*-{2,}$/i.test(l) || /^_{5,}$/.test(l) || /^From:\s.+/i.test(l) && /^(Sent|Date):/i.test((lines[i + 1] || '').trim())) { cut = i; break; }
    if (/^On\s.+wrote:$/i.test(l)) { cut = i; break; }
    if (/^On\s/i.test(l) && !/wrote:$/i.test(l) && /wrote:$/i.test(joined)) { cut = i; break; }
    if (/^>/.test(l) && lines.slice(i).filter((x) => x.trim()).every((x) => /^>/.test(x.trim()))) { cut = i; break; }
  }
  if (cut <= 0) return { body: String(text || '').trim(), quoted: null };
  const body = lines.slice(0, cut).join('\n').trim();
  return body ? { body, quoted: lines.slice(cut).join('\n').trim() || null } : { body: String(text || '').trim(), quoted: null };
}

// ---------------------------------------------------------------- reading
const threadRow = (id) => get(`SELECT t.*, c.full_name contact_name, c.agent_id contact_agent, c.created_by contact_creator, u.name assigned_name
  FROM email_threads t LEFT JOIN contacts c ON c.id=t.contact_id LEFT JOIN users u ON u.id=t.assigned_to WHERE t.id=?`, id);

const mineWhere = (mineOnly) => (mineOnly ? { sql: '(t.assigned_to=? OR c.agent_id=? OR c.created_by=?)', params: [mineOnly, mineOnly, mineOnly] } : null);

export function listThreads({ mineOnly = null, status = 'open', filter = '', q = '', contactId = null, me = null } = {}) {
  const where = [], p = [];
  const m = mineWhere(mineOnly); if (m) { where.push(m.sql); p.push(...m.params); }
  if (contactId) { where.push('t.contact_id=?'); p.push(Number(contactId)); }
  else if (status === 'open' || status === 'closed') { where.push('t.status=?'); p.push(status); }
  if (filter === 'unread') where.push('t.unread>0');
  if (filter === 'mine' && me) { where.push('t.assigned_to=?'); p.push(me); }
  if (filter === 'unassigned') where.push('t.assigned_to IS NULL');
  if (q) { where.push('(t.contact_email LIKE ? OR t.subject LIKE ? OR c.full_name LIKE ?)'); const l = `%${String(q).slice(0, 60)}%`; p.push(l, l, l); }
  return all(`SELECT t.id,t.contact_id,t.contact_email,t.subject,t.assigned_to,t.status,t.unread,t.last_message_at,t.last_direction,t.last_preview,t.created_at,
      c.full_name contact_name, u.name assigned_name
    FROM email_threads t LEFT JOIN contacts c ON c.id=t.contact_id LEFT JOIN users u ON u.id=t.assigned_to
    ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY COALESCE(t.last_message_at, t.created_at) DESC, t.id DESC LIMIT 200`, ...p);
}

export function visibleThread(id, mineOnly) {
  const t = threadRow(Number(id));
  if (!t) throw notFound('Conversation not found');
  if (mineOnly && t.assigned_to !== mineOnly && t.contact_agent !== mineOnly && t.contact_creator !== mineOnly) throw forbidden('This conversation belongs to someone else');
  return t;
}

const QUEUE_STATUS = { queued: 'sending', sending: 'sending', ambiguous: 'sending', accepted: 'sent', delivered: 'delivered', bounced: 'bounced', complained: 'complained', failed: 'failed', suppressed: 'not sent', cancelled: 'not sent' };
/** Messages of a thread, oldest first. Outgoing ones show the live delivery state from the queue (platform database). */
export function messagesOf(threadId, tenantId, limit = 200) {
  const rows = all(`SELECT m.id,m.direction,m.user_id,u.name user_name,m.queue_id,m.from_addr,m.to_addr,m.subject,m.body,m.quoted,m.flag,m.send_at,m.created_at
    FROM email_messages m LEFT JOIN users u ON u.id=m.user_id WHERE m.thread_id=? ORDER BY m.id DESC LIMIT ?`, threadId, limit).reverse();
  const ids = rows.filter((r) => r.queue_id).map((r) => r.queue_id);
  const q = ids.length ? new Map(pdb().prepare(`SELECT id,status,last_error,next_attempt_at,opens,clicks,opened_at FROM email_queue WHERE tenant_id=? AND id IN (${ids.map(() => '?').join(',')})`).all(tenantId, ...ids).map((x) => [x.id, x])) : new Map();
  const nowIso = utc();
  return rows.map((r) => {
    const x = r.queue_id ? q.get(r.queue_id) : null;
    const scheduled = x && x.status === 'queued' && r.send_at && x.next_attempt_at > nowIso;
    return { ...r, status: r.direction === 'in' ? 'received' : scheduled ? 'scheduled' : x ? QUEUE_STATUS[x.status] || x.status : 'sent', opens: x?.opens || 0, clicks: x?.clicks || 0,
      error: x && ['failed', 'bounced', 'suppressed', 'cancelled', 'complained'].includes(x.status) ? (x.status === 'complained' ? 'marked as spam; this address gets no more campaigns' : x.status === 'bounced' ? 'bounced; this address is now blocked' : x.last_error || x.status) : null };
  });
}

export const markRead = (id) => run('UPDATE email_threads SET unread=0 WHERE id=?', id);

export function updateThread(t, user, { status, assigned_to }) {
  if (status !== undefined) {
    if (!['open', 'closed'].includes(status)) throw bad('Status is open or closed');
    run('UPDATE email_threads SET status=? WHERE id=?', status, t.id);
  }
  if (assigned_to !== undefined) {
    const uid = assigned_to == null || assigned_to === '' ? null : Number(assigned_to);
    if (uid && !get('SELECT 1 FROM users u JOIN roles r ON r.id=u.role_id WHERE u.id=? AND u.active=1 AND r.portal=0', uid)) throw bad('Choose an active team member');
    run('UPDATE email_threads SET assigned_to=? WHERE id=?', uid, t.id);
    if (uid && uid !== user.id) notify([uid], 'email', 'Email conversation assigned to you', `${t.contact_name || t.contact_email}: ${t.subject || ''}`.slice(0, 160), `/inbox?thread=${t.id}`);
  }
  return threadRow(t.id);
}

/** What the compose box needs: the addresses this person may send from, and why sending is not possible (if it is not). */
export function composeInfo(tenant, user) {
  const senders = sendersForUser(tenant.id, user.id);
  const st = sendState(tenant);
  const reason = !st.ok ? PAUSE_TEXT[st.reason] : !senders.length ? 'No verified sending address is available to you yet. An admin can add one in Settings > Email.' : null;
  return { senders, can_send: !reason, reason, reply_tracking: !!inboundDomain(),
    reply_note: inboundDomain() ? 'Replies come back to this inbox and to the contact\'s page.' : 'Replies go to your own mailbox (the address you send from, or its Reply-To) until reply capture is switched on for your workspace.' };
}

// ---------------------------------------------------------------- sending
/**
 * Send one personal email to a contact. With `threadId` it is a reply in that conversation (same contact). Runs inside the
 * workspace. `mineOnly` = the user's own-scope id (or null). Returns { thread_id, message_id, queue_id }.
 */
export function sendEmail(user, { contactId, threadId, senderId, subject, body, mineOnly = null, sendAt = null, addSignature = true }) {
  const tenant = currentTenant();
  let thread = threadId ? visibleThread(threadId, mineOnly) : null;
  const cid = thread ? thread.contact_id : Number(contactId);
  const c = cid ? get('SELECT id,full_name,email,agent_id,created_by FROM contacts WHERE id=?', cid) : null;
  if (!c) throw notFound('Contact not found');
  if (!thread && mineOnly && c.agent_id !== mineOnly && c.created_by !== mineOnly) throw forbidden('This contact is not assigned to you');
  const to = lc(thread ? thread.contact_email : c.email);
  if (!to || !isAddress(to)) throw bad('This contact has no valid email address. Add one on the contact first.');
  let text = String(body || '').replace(/\r\n/g, '\n').trim();
  if (!text) throw bad('Write a message first');
  const sig = addSignature !== false ? getPrefs(user.id).signature : '';
  if (sig) text = `${text}\n\n${sig}`;
  let sendAfterMs = null;
  if (sendAt) {
    sendAfterMs = Date.parse(sendAt);
    if (!Number.isFinite(sendAfterMs)) throw bad('Choose a valid date and time to send');
    if (sendAfterMs < Date.now() + 60_000) sendAfterMs = null; // "now" or the past: send straight away
    else if (sendAfterMs > Date.now() + 60 * 86400000) throw bad('You can schedule an email up to 60 days ahead');
  }
  if (text.length > 20000) throw bad('The message is too long (20,000 characters at most)');
  let subj = String(subject || '').replace(/[\r\n]+/g, ' ').trim();
  if (!subj && thread?.subject) subj = /^re:/i.test(thread.subject) ? thread.subject : `Re: ${thread.subject}`;
  if (!subj) throw bad('Add a subject');
  if (subj.length > 200) throw bad('The subject is too long (200 characters at most)');
  const allowed = sendersForUser(tenant.id, user.id);
  const sender = senderId ? allowed.find((s) => s.id === Number(senderId)) : allowed[0];
  if (!sender) throw bad(senderId ? 'You cannot send from that address. Choose one of yours or a shared address.' : 'No verified sending address is available to you yet. An admin can add one in Settings > Email.');

  // answer the customer's last message properly, so their mail program keeps the conversation together
  const lastIn = thread ? get("SELECT message_id_header FROM email_messages WHERE thread_id=? AND direction='in' AND message_id_header IS NOT NULL ORDER BY id DESC LIMIT 1", thread.id) : null;
  const mid = lastIn?.message_id_header && /^<[^<>\s]{3,300}>$/.test(lastIn.message_id_header) ? lastIn.message_id_header : null;
  const headers = mid ? { 'In-Reply-To': mid, References: mid } : null;

  if (!thread) {
    const tid = Number(run('INSERT INTO email_threads(contact_id,contact_email,subject,assigned_to,sender_id,created_by,created_at) VALUES(?,?,?,?,?,?,?)',
      c.id, to, subj, user.id, sender.id, user.id, utc()).lastInsertRowid);
    thread = threadRow(tid);
  }
  let out;
  try {
    out = enqueue({ tenant, category: 'operational', to, subject: subj, text, html: personalHtml(text), headers, senderId: sender.id, contactId: c.id,
      idemKey: `conv:${thread.id}:${crypto.randomUUID()}`, refKind: 'conversation', refId: thread.id, trackReplies: true, ...(sendAfterMs ? { sendAfterMs } : {}) });
  } catch (e) {
    // a brand-new thread that never got a message is not kept
    if (!get('SELECT 1 FROM email_messages WHERE thread_id=?', thread.id)) run('DELETE FROM email_threads WHERE id=?', thread.id);
    throw e;
  }
  const from = sender.display_name ? `${sender.display_name} <${sender.address}>` : sender.address;
  const sendAtUtc = sendAfterMs ? new Date(sendAfterMs).toISOString().slice(0, 19).replace('T', ' ') : null;
  const mId = Number(run('INSERT INTO email_messages(thread_id,direction,user_id,queue_id,from_addr,to_addr,subject,body,send_at,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)',
    thread.id, 'out', user.id, out.id, from, to, subj, text, sendAtUtc, utc()).lastInsertRowid);
  run("UPDATE email_threads SET last_message_at=?, last_direction='out', last_preview=?, sender_id=?, status='open', assigned_to=COALESCE(assigned_to, ?) WHERE id=?", utc(), preview(text), sender.id, user.id, thread.id);
  activity(c.id, user, sendAtUtc ? 'Email scheduled' : 'Email sent', { detail: `${subj} · from ${sender.address}${sendAtUtc ? ` · for ${sendAtUtc} UTC` : ''}`, entityType: 'email_thread', entityId: thread.id });
  try { warnThresholds(tenant, 'operational'); } catch { /* best effort */ }
  return { thread_id: thread.id, message_id: mId, queue_id: out.id, reply_tracked: !!out.reply_tracked, scheduled_for: sendAtUtc };
}

/** Cancel a scheduled email that has not gone out yet. */
export function cancelScheduled(user, messageId, mineOnly = null) {
  const m = get("SELECT * FROM email_messages WHERE id=? AND direction='out'", Number(messageId));
  if (!m) throw notFound('Message not found');
  visibleThread(m.thread_id, mineOnly);
  if (mineOnly && m.user_id !== user.id) throw forbidden('Only the person who wrote it can cancel it');
  if (!m.queue_id || !cancelById(currentTenant().id, m.queue_id)) throw bad('This email has already been sent');
  run("UPDATE email_messages SET flag='cancelled' WHERE id=?", m.id);
  return true;
}

// ---------------------------------------------------------------- signature and snippets
export const getPrefs = (userId) => { const r = get('SELECT signature, add_signature FROM email_user_prefs WHERE user_id=?', userId); return { signature: r?.signature || '', add_signature: r ? !!r.add_signature : true }; };
export function savePrefs(userId, { signature, add_signature }) {
  const sig = String(signature ?? '').replace(/\r\n/g, '\n').trim();
  if (sig.length > 1000) throw bad('The signature can be up to 1,000 characters');
  run("INSERT INTO email_user_prefs(user_id,signature,add_signature,updated_at) VALUES(?,?,?,datetime('now')) ON CONFLICT(user_id) DO UPDATE SET signature=excluded.signature, add_signature=excluded.add_signature, updated_at=excluded.updated_at",
    userId, sig || null, add_signature === false ? 0 : 1);
  return getPrefs(userId);
}
/** Shared snippets (whole team) and the person's own. */
export const listSnippets = (userId, canShare = false) => all('SELECT id,name,body,user_id,created_by FROM email_snippets WHERE user_id IS NULL OR user_id=? ORDER BY name COLLATE NOCASE', userId)
  .map((x) => ({ ...x, shared: x.user_id == null, can_edit: x.user_id === userId || (x.user_id == null && !!canShare) }));
export function saveSnippet(user, id, { name, body, shared }, canShare) {
  const n = String(name || '').trim(), b = String(body || '').replace(/\r\n/g, '\n').trim();
  if (!n || n.length > 80) throw bad('Give the snippet a name (up to 80 characters)');
  if (!b || b.length > 5000) throw bad('Write the snippet text (up to 5,000 characters)');
  const owner = shared && canShare ? null : user.id;
  if (id) {
    const x = get('SELECT * FROM email_snippets WHERE id=?', Number(id));
    if (!x || (x.user_id != null && x.user_id !== user.id) || (x.user_id == null && !canShare)) throw notFound('Snippet not found');
    run('UPDATE email_snippets SET name=?, body=?, user_id=? WHERE id=?', n, b, owner, x.id);
    return x.id;
  }
  if (get('SELECT COUNT(*) n FROM email_snippets').n >= 300) throw bad('A workspace can keep up to 300 snippets');
  return Number(run('INSERT INTO email_snippets(name,body,user_id,created_by) VALUES(?,?,?,?)', n, b, owner, user.id).lastInsertRowid);
}
export function deleteSnippet(user, id, canShare) {
  const x = get('SELECT * FROM email_snippets WHERE id=?', Number(id));
  if (!x || (x.user_id != null && x.user_id !== user.id) || (x.user_id == null && !canShare)) throw notFound('Snippet not found');
  run('DELETE FROM email_snippets WHERE id=?', x.id);
}

/** Conversations with unread replies that this person can see (the badge in the top bar). */
export function unreadCount(mineOnly = null) {
  const m = mineWhere(mineOnly);
  return get(`SELECT COUNT(*) n FROM email_threads t LEFT JOIN contacts c ON c.id=t.contact_id WHERE t.unread>0 AND t.status='open'${m ? ` AND ${m.sql}` : ''}`, ...(m ? m.params : [])).n;
}

// ---------------------------------------------------------------- receiving
/** A message came back to a conversation's tracked address (called inside the workspace by emailInbound). */
export function receiveReply({ row, kind, from, subject, text, html, messageId, emailId }) {
  let t = null;
  if (row.ref_kind === 'conversation') t = threadRow(Number(row.ref_id));
  else if (row.ref_kind === 'campaign' && row.contact_id) {
    // a reply to a campaign becomes (or joins) a one-to-one conversation with that contact
    const c = get('SELECT id,email,agent_id FROM contacts WHERE id=?', row.contact_id);
    if (!c) return null;
    const camp = get('SELECT name FROM email_campaigns WHERE id=?', Number(row.ref_id));
    const existing = get("SELECT id FROM email_threads WHERE contact_id=? AND subject=? AND status='open' ORDER BY id DESC LIMIT 1", c.id, row.subject);
    const tid = existing?.id || Number(run('INSERT INTO email_threads(contact_id,contact_email,subject,assigned_to,sender_id,created_at) VALUES(?,?,?,?,?,?)', c.id, row.to_addr, row.subject, c.agent_id || null, row.sender_id || null, utc()).lastInsertRowid);
    if (!existing) run("INSERT INTO email_messages(thread_id,direction,queue_id,from_addr,to_addr,subject,body,flag,created_at) VALUES(?,?,?,?,?,?,?,?,?)", tid, 'out', row.id, row.from_addr, row.to_addr, row.subject, `Campaign email: ${camp?.name || row.subject}`, 'campaign', String(row.created_at || utc()));
    t = threadRow(tid);
  }
  if (!t) return null;
  if (emailId && get('SELECT 1 FROM email_messages WHERE provider_email_id=?', emailId)) return null; // the same message twice
  const raw = text != null && String(text).trim() ? String(text) : htmlToText(html);
  const { body, quoted } = splitQuoted(raw);
  const flag = kind === 'unmatched_sender' ? 'different_sender' : null;
  const mId = Number(run('INSERT INTO email_messages(thread_id,direction,provider_email_id,message_id_header,from_addr,to_addr,subject,body,quoted,flag,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)',
    t.id, 'in', emailId || null, messageId ? String(messageId).slice(0, 320) : null, String(from || '').slice(0, 320), row.to_addr, String(subject || '').slice(0, 300),
    (body || '(no text)').slice(0, 50000), quoted ? quoted.slice(0, 50000) : null, flag, utc()).lastInsertRowid);
  run("UPDATE email_threads SET last_message_at=?, last_direction='in', last_preview=?, unread=unread+1, status='open' WHERE id=?", utc(), preview(body), t.id);
  if (t.contact_id) activity(t.contact_id, null, 'Email received', { detail: `${subject || t.subject || ''}${flag ? ` · from ${from} (a different address)` : ''}`.slice(0, 300), entityType: 'email_thread', entityId: t.id });
  const to = [t.assigned_to || t.contact_agent || t.created_by].filter(Boolean);
  if (to.length) notify(to, 'email', `New email from ${t.contact_name || from}`, preview(body).slice(0, 120), `/inbox?thread=${t.id}`, { dedupe: emailId ? `emailin:${emailId}` : undefined });
  return mId;
}
onInbound((ev) => { try { receiveReply(ev); } catch (e) { console.error('[email conversation]', e.message); } });

export const _internals = { threadRow };
