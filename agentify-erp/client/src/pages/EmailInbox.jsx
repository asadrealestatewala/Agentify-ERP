// Email inbox: one conversation per contact email thread. Staff write from the workspace's own domain (their personal
// address or a shared one) and the customer's replies come back here and onto the contact's page. One-to-one only.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Card, Empty, Loading, PageHead } from '../components/ui.jsx';
import { ComposeExtras, ComposeFields, NotReady, extraBody } from '../components/EmailCompose.jsx';
import { api } from '../api.js';
import { useAuth, useFetch, useToast } from '../context.jsx';
import { dateTimeUtc } from '../format.js';

const who = (t) => t.contact_name || t.contact_email;
const STATUS_NOTE = { scheduled: 'scheduled', sending: 'sending', sent: 'sent', delivered: 'delivered', bounced: 'bounced', complained: 'marked as spam', failed: 'not sent', 'not sent': 'not sent' };

function ThreadList({ items, sel, onSelect, filter, setFilter, q, setQ, status, setStatus }) {
  return (
    <div className="wa-list" data-tour="email-inbox-list">
      <div className="wa-tools">
        <input className="input" placeholder="Search name, email or subject" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search conversations" />
        <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
          {[['', 'All'], ['mine', 'Mine'], ['unread', 'Unread'], ['unassigned', 'Unassigned']].map(([k, l]) => <button key={k} className={`chip ${filter === k ? 'active' : ''}`} onClick={() => setFilter(k)}>{l}</button>)}
          <select className="input" style={{ width: 'auto' }} value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Open or closed"><option value="open">Open</option><option value="closed">Closed</option></select>
        </div>
      </div>
      {!items ? <Loading rows={4} /> : !items.length ? <Empty title="No email conversations" hint="Open a contact and press Send email. Replies from customers appear here." /> : items.map((t) => (
        <button key={t.id} className={`wa-item ${sel === t.id ? 'on' : ''}`} onClick={() => onSelect(t.id)}>
          <span className="wa-av" aria-hidden="true">{who(t).replace(/[^A-Za-z0-9]/g, '').slice(0, 2).toUpperCase() || '@'}</span>
          <span className="wa-meta">
            <span className="wa-top"><b>{who(t)}</b><span className="muted wa-time">{t.last_message_at ? dateTimeUtc(t.last_message_at) : ''}</span></span>
            <span className="wa-prev"><b style={{ fontWeight: 600 }}>{t.subject}</b></span>
            <span className="wa-prev muted">{t.last_direction === 'out' ? 'You: ' : ''}{t.last_preview || '—'}</span>
            <span className="wa-tags">{t.assigned_name ? <span className="muted">{t.assigned_name}</span> : <span className="wa-un">Unassigned</span>}</span>
          </span>
          {t.unread > 0 && <span className="wa-badge" aria-label={`${t.unread} unread`}>{t.unread}</span>}
        </button>
      ))}
    </div>
  );
}

function Message({ m, onCancel }) {
  const [quote, setQuote] = useState(false);
  return (
    <div className={`wa-msg ${m.direction === 'out' ? 'out' : 'in'} ${['failed', 'bounced', 'not sent'].includes(m.status) ? 'failed' : ''}`} style={{ maxWidth: '86%' }}>
      <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>{m.direction === 'out' ? `${m.user_name || 'You'} · ${m.from_addr}` : m.from_addr}</div>
      {m.flag === 'different_sender' && <div className="alert warn" style={{ padding: '4px 8px', marginBottom: 6, fontSize: 12.5 }}>Sent from a different address than the one you wrote to.</div>}
      <div className="wa-body" style={{ whiteSpace: 'pre-wrap' }}>{m.body}</div>
      {m.quoted && <button className="btn sm ghost" style={{ marginTop: 4 }} onClick={() => setQuote(!quote)}>{quote ? 'Hide earlier message' : 'Show earlier message'}</button>}
      {quote && <div className="muted" style={{ whiteSpace: 'pre-wrap', fontSize: 12.5, borderLeft: '2px solid var(--line, #ddd)', paddingLeft: 8, marginTop: 4 }}>{m.quoted}</div>}
      <div className="wa-foot muted">{m.status === 'scheduled' ? `Goes out ${dateTimeUtc(m.send_at)}` : dateTimeUtc(m.created_at)}{m.direction === 'out' ? ` · ${STATUS_NOTE[m.status] || m.status}` : ''}{m.opens > 0 ? ' · opened' : ''}{m.clicks > 0 ? ' · link clicked' : ''}{m.error ? ` · ${m.error}` : ''}
        {m.status === 'scheduled' && onCancel && <button className="btn sm ghost" style={{ marginInlineStart: 6 }} onClick={() => onCancel(m.id)}>Cancel sending</button>}</div>
    </div>
  );
}

function Thread({ id, people, info, onBack, onChanged }) {
  const toast = useToast();
  const { can, user } = useAuth();
  const edit = can('crm', 'edit');
  const { data, error, reload } = useFetch(`/api/email/threads/${id}`);
  const [senderId, setSenderId] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [opts, setOpts] = useState({});
  const end = useRef(null);
  useEffect(() => { api.post(`/api/email/threads/${id}/read`).then(() => { onChanged(); window.dispatchEvent(new Event('erp:email-read')); }).catch(() => {}); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const h = setInterval(reload, 15000); return () => clearInterval(h); }, [reload]);
  useEffect(() => { if (info?.senders?.length && !senderId) setSenderId(String((info.senders.find((s) => s.id === data?.thread?.sender_id) || info.senders[0]).id)); }, [info, data]); // eslint-disable-line react-hooks/exhaustive-deps
  const count = data?.messages?.length || 0;
  useEffect(() => { end.current?.scrollIntoView?.({ block: 'end' }); }, [count, id]);
  if (error) return <Card><div className="alert err">{error}</div></Card>;
  if (!data) return <Loading rows={4} />;
  const { thread: t, messages } = data;
  const act = async (fn, ok) => { try { await fn(); if (ok) toast(ok, 'ok'); reload(); onChanged(); } catch (e) { toast(e.message, 'err'); } };
  const send = async () => {
    if (!body.trim() || busy) return;
    setBusy(true);
    try { const out = await api.post('/api/email/send', { thread_id: id, sender_id: Number(senderId), body, ...extraBody(opts) }); setBody(''); setOpts((o) => ({ ...o, schedule: false })); toast(out.scheduled_for ? 'Reply scheduled' : 'Reply is on its way', 'ok'); } catch (e) { toast(e.message, 'err'); }
    setBusy(false); reload(); onChanged();
  };
  const manager = edit && !user?.own_scope;
  return (
    <div className="wa-chat">
      <div className="wa-head">
        <button className="btn sm wa-back" onClick={onBack} aria-label="Back to conversations">Back</button>
        <div className="wa-who"><b>{who(t)}</b><span className="muted">{t.contact_email} · {t.subject}</span></div>
        <div className="row wa-actions">
          {t.contact_id && <Link className="btn sm" to={`/contacts/${t.contact_id}`}>Open contact</Link>}
          {manager && <select className="input" style={{ width: 'auto' }} value={t.assigned_to || ''} onChange={(e) => act(() => api.put(`/api/email/threads/${id}`, { assigned_to: e.target.value ? Number(e.target.value) : null }), 'Assigned')} aria-label="Assigned to"><option value="">Unassigned</option>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>}
          {edit && <button className="btn sm" onClick={() => act(() => api.put(`/api/email/threads/${id}`, { status: t.status === 'open' ? 'closed' : 'open' }))}>{t.status === 'open' ? 'Close' : 'Reopen'}</button>}
        </div>
      </div>
      <div className="wa-msgs" aria-live="polite">{messages.map((m) => <Message key={m.id} m={m} onCancel={edit ? (mid) => act(() => api.post(`/api/email/messages/${mid}/cancel`), 'Scheduled email cancelled') : null} />)}<div ref={end} /></div>
      {edit && (info?.can_send ? (
        <div className="wa-compose" data-tour="email-inbox-reply">
          <ComposeFields info={info} senderId={senderId} setSenderId={setSenderId} body={body} setBody={setBody} showSubject={false} />
          <ComposeExtras opts={opts} setOpts={setOpts} onInsert={(x) => setBody((b) => (b ? `${b}\n\n${x}` : x))} />
          <div className="row" style={{ gap: 10 }}>
            <button className="btn primary" disabled={busy || !body.trim() || !senderId} onClick={send}>{busy ? 'Sending…' : opts.schedule ? 'Schedule reply' : 'Send reply'}</button>
            {info.reply_tracking && <span className="muted" style={{ fontSize: 12.5 }}>{info.reply_note}</span>}
          </div>
        </div>) : info && <NotReady info={info} />)}
    </div>
  );
}

export default function EmailInbox() {
  const [sp, setSp] = useSearchParams();
  const [filter, setFilter] = useState('');
  const [status, setStatus] = useState('open');
  const [q, setQ] = useState('');
  const sel = Number(sp.get('thread')) || null;
  const info = useFetch('/api/email/compose');
  const people = useFetch('/api/email/people');
  const [items, setItems] = useState(null);
  const load = useCallback(() => api.get('/api/email/threads', { filter, status, q }).then(setItems).catch(() => setItems([])), [filter, status, q]);
  useEffect(() => { const h = setTimeout(load, q ? 250 : 0); return () => clearTimeout(h); }, [load, q]);
  useEffect(() => { const h = setInterval(load, 15000); return () => clearInterval(h); }, [load]);
  const open = (id) => setSp(id ? { thread: String(id) } : {});
  return (
    <div className={`wa-page ${sel ? 'has-sel' : ''}`}>
      <PageHead title="Email inbox" sub="Email your contacts from your company's own address and read their replies here, including replies to campaigns." />
      {info.data && !info.data.reply_tracking && <div className="alert info" style={{ marginBottom: 10 }}>{info.data.reply_note}</div>}
      <div className="wa-grid">
        <ThreadList items={items} sel={sel} onSelect={open} filter={filter} setFilter={setFilter} q={q} setQ={setQ} status={status} setStatus={setStatus} />
        <div className="wa-pane">{sel ? <Thread key={sel} id={sel} people={people.data || []} info={info.data} onBack={() => open(null)} onChanged={load} /> : <Card><Empty title="Choose a conversation" hint="Pick a conversation on the left, or open a contact and press Send email." /></Card>}</div>
      </div>
    </div>
  );
}
