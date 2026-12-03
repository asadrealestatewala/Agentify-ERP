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
import { enqueue, warnThresholds, pdb, sendState, PAUSE_TEXT } from './tenantEmail.js';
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
  const rows = all(`SELECT m.id,m.direction,m.user_id,u.name user_name,m.queue_id,m.from_addr,m.to_addr,m.subject,m.body,m.quoted,m.flag,m.created_at
    FROM email_messages m LEFT JOIN users u ON u.id=m.user_id WHERE m.thread_id=? ORDER BY m.id DESC LIMIT ?`, threadId, limit).reverse();
  const ids = rows.filter((r) => r.queue_id).map((r) => r.queue_id);
  const q = ids.length ? new Map(pdb().prepare(`SELECT id,status,last_error FROM email_queue WHERE tenant_id=? AND id IN (${ids.map(() => '?').join(',')})`).all(tenantId, ...ids).map((x) => [x.id, x])) : new Map();
  return rows.map((r) => {
    const x = r.queue_id ? q.get(r.queue_id) : null;
    return { ...r, status: r.direction === 'in' ? 'received' : x ? QUEUE_STATUS[x.status] || x.status : 'sent', error: x && ['failed', 'bounced', 'suppressed', 'cancelled'].includes(x.status) ? x.last_error || x.status : null };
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
export function sendEmail(user, { contactId, threadId, senderId, subject, body, mineOnly = null }) {
  const tenant = currentTenant();
  let thread = threadId ? visibleThread(threadId, mineOnly) : null;
  const cid = thread ? thread.contact_id : Number(contactId);
  const c = cid ? get('SELECT id,full_name,email,agent_id,created_by FROM contacts WHERE id=?', cid) : null;
  if (!c) throw notFound('Contact not found');
  if (!thread && mineOnly && c.agent_id !== mineOnly && c.created_by !== mineOnly) throw forbidden('This contact is not assigned to you');
  const to = lc(thread ? thread.contact_email : c.email);
  if (!to || !isAddress(to)) throw bad('This contact has no valid email address. Add one on the contact first.');
  const text = String(body || '').replace(/\r\n/g, '\n').trim();
  if (!text) throw bad('Write a message first');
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
      idemKey: `conv:${thread.id}:${crypto.randomUUID()}`, refKind: 'conversation', refId: thread.id, trackReplies: true });
  } catch (e) {
    // a brand-new thread that never got a message is not kept
    if (!get('SELECT 1 FROM email_messages WHERE thread_id=?', thread.id)) run('DELETE FROM email_threads WHERE id=?', thread.id);
    throw e;
  }
  const from = sender.display_name ? `${sender.display_name} <${sender.address}>` : sender.address;
  const mId = Number(run('INSERT INTO email_messages(thread_id,direction,user_id,queue_id,from_addr,to_addr,subject,body,created_at) VALUES(?,?,?,?,?,?,?,?,?)',
    thread.id, 'out', user.id, out.id, from, to, subj, text, utc()).lastInsertRowid);
  run("UPDATE email_threads SET last_message_at=?, last_direction='out', last_preview=?, sender_id=?, status='open', assigned_to=COALESCE(assigned_to, ?) WHERE id=?", utc(), preview(text), sender.id, user.id, thread.id);
  activity(c.id, user, 'Email sent', { detail: `${subj} · from ${sender.address}`, entityType: 'email_thread', entityId: thread.id });
  try { warnThresholds(tenant, 'operational'); } catch { /* best effort */ }
  return { thread_id: thread.id, message_id: mId, queue_id: out.id, reply_tracked: !!out.reply_tracked };
}

// ---------------------------------------------------------------- receiving
/** A message came back to a conversation's tracked address (called inside the workspace by emailInbound). */
export function receiveReply({ row, kind, from, subject, text, html, messageId, emailId }) {
  if (row.ref_kind !== 'conversation') return null;
  const t = threadRow(Number(row.ref_id));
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
