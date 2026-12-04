// Write one personal email to a contact from the workspace's own domain (a new conversation, or a reply in one).
// The From list holds only the signed-in person's own address(es) and the shared ones; the server checks this again.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Field, Modal, Toggle } from './ui.jsx';
import { api } from '../api.js';
import { useAuth, useFetch, useToast } from '../context.jsx';

/** Datetime-local value for "tomorrow 9:00" in the person's own time. */
const tomorrowNine = () => { const d = new Date(Date.now() + 86400000); d.setHours(9, 0, 0, 0); const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T09:00`; };
/** Body for POST /api/email/send from the extra options (signature, scheduled time). */
export const extraBody = (opts) => ({ add_signature: opts.add_signature !== false, ...(opts.schedule && opts.send_at ? { send_at: new Date(opts.send_at).toISOString() } : {}) });

function SignatureModal({ prefs, onClose, onSaved }) {
  const toast = useToast();
  const [sig, setSig] = useState(prefs.signature || '');
  const save = async () => { try { onSaved(await api.put('/api/email/prefs', { signature: sig, add_signature: prefs.add_signature })); toast('Signature saved', 'ok'); onClose(); } catch (e) { toast(e.message, 'err'); } };
  return (
    <Modal title="Your email signature" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={save}>Save signature</button></>}>
      <Field label="Signature" hint="Added under your personal emails and replies. Plain text, up to 1,000 characters."><textarea className="input" rows={5} maxLength={1000} value={sig} onChange={(e) => setSig(e.target.value)} aria-label="Signature" placeholder={'Ali Khan\nSales Manager, Skyline Realty\n+92 300 0000000'} /></Field>
    </Modal>
  );
}

function SnippetsModal({ items, onClose, onChanged, onInsert }) {
  const toast = useToast();
  const { user, can } = useAuth();
  const canShare = !user?.own_scope || can('settings', 'edit');
  const [f, setF] = useState({ name: '', body: '', shared: false });
  const save = async () => { try { await (f.id ? api.put(`/api/email/snippets/${f.id}`, f) : api.post('/api/email/snippets', f)); setF({ name: '', body: '', shared: false }); onChanged(); toast('Saved', 'ok'); } catch (e) { toast(e.message, 'err'); } };
  const del = async (id) => { try { await api.del(`/api/email/snippets/${id}`); onChanged(); } catch (e) { toast(e.message, 'err'); } };
  return (
    <Modal title="Saved replies" onClose={onClose} footer={<button className="btn" onClick={onClose}>Close</button>}>
      <div className="stack" style={{ gap: 6 }}>
        {!items.length && <p className="muted" style={{ margin: 0 }}>No saved replies yet. Save text you type often, such as viewing times or bank details.</p>}
        {items.map((x) => (
          <div key={x.id} className="row between" style={{ borderBottom: '1px solid var(--line, #e5e7eb)', padding: '6px 0', gap: 8 }}>
            <span style={{ minWidth: 0 }}><b>{x.name}</b>{x.shared && <span className="muted"> · shared</span>}<div className="muted" style={{ fontSize: 12, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{x.body}</div></span>
            <span className="row" style={{ gap: 4 }}>{onInsert && <button className="btn sm" onClick={() => { onInsert(x.body); onClose(); }}>Insert</button>}
              {x.can_edit && <><button className="btn sm ghost" onClick={() => setF({ id: x.id, name: x.name, body: x.body, shared: !!x.shared })}>Edit</button><button className="btn sm ghost" onClick={() => del(x.id)}>Delete</button></>}</span>
          </div>))}
      </div>
      <div style={{ marginTop: 14 }}><strong>{f.id ? 'Edit saved reply' : 'New saved reply'}</strong></div>
      <Field label="Name"><input className="input" maxLength={80} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} aria-label="Saved reply name" /></Field>
      <Field label="Text" hint="Inserted as you wrote it; change names and details before sending."><textarea className="input" rows={4} maxLength={5000} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} aria-label="Saved reply text" /></Field>
      {canShare && <Toggle value={f.shared} onChange={(v) => setF({ ...f, shared: v })} label="Share with the whole team" />}
      <div className="row" style={{ marginTop: 8 }}><button className="btn primary" disabled={!f.name.trim() || !f.body.trim()} onClick={save}>{f.id ? 'Save changes' : 'Add saved reply'}</button>{f.id && <button className="btn ghost" onClick={() => setF({ name: '', body: '', shared: false })}>Cancel edit</button>}</div>
    </Modal>
  );
}

/** Signature, saved replies and send-later under a compose box. `opts` = { add_signature, schedule, send_at }. */
export function ComposeExtras({ opts, setOpts, onInsert, allowSchedule = true }) {
  const prefs = useFetch('/api/email/prefs');
  const snippets = useFetch('/api/email/snippets');
  const [modal, setModal] = useState(null);
  useEffect(() => { if (prefs.data && opts.add_signature === undefined) setOpts((o) => ({ ...o, add_signature: prefs.data.add_signature })); }, [prefs.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const sig = prefs.data?.signature || '';
  const list = snippets.data || [];
  return (
    <div className="stack" style={{ gap: 8 }} data-tour="email-compose-extras">
      <div className="row wrap" style={{ gap: 8, alignItems: 'center' }}>
        <label className="row" style={{ gap: 6, fontSize: 13.5 }}><input type="checkbox" checked={opts.add_signature !== false && !!sig} disabled={!sig} onChange={(e) => setOpts({ ...opts, add_signature: e.target.checked })} /> Add my signature</label>
        <button type="button" className="btn sm ghost" onClick={() => setModal('sig')}>{sig ? 'Edit signature' : 'Create a signature'}</button>
        <select className="input" style={{ width: 'auto', minWidth: 150 }} value="" onChange={(e) => { const x = list.find((y) => String(y.id) === e.target.value); if (x) onInsert(x.body); else if (e.target.value === 'manage') setModal('snip'); }} aria-label="Insert a saved reply">
          <option value="">Insert saved reply…</option>
          {list.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          <option value="manage">Manage saved replies…</option>
        </select>
        {allowSchedule && <label className="row" style={{ gap: 6, fontSize: 13.5 }}><input type="checkbox" checked={!!opts.schedule} onChange={(e) => setOpts({ ...opts, schedule: e.target.checked, send_at: opts.send_at || tomorrowNine() })} /> Send later</label>}
        {allowSchedule && opts.schedule && <input type="datetime-local" className="input" style={{ width: 'auto' }} value={opts.send_at || ''} onChange={(e) => setOpts({ ...opts, send_at: e.target.value })} aria-label="Send at" />}
      </div>
      {modal === 'sig' && prefs.data && <SignatureModal prefs={prefs.data} onClose={() => setModal(null)} onSaved={() => prefs.reload()} />}
      {modal === 'snip' && <SnippetsModal items={list} onClose={() => setModal(null)} onChanged={() => snippets.reload()} onInsert={onInsert} />}
    </div>
  );
}

/** Compose box. `info` is GET /api/email/compose (pass it when the caller already has it). */
export function ComposeFields({ info, senderId, setSenderId, subject, setSubject, body, setBody, showSubject = true, autoFocus = false }) {
  return (
    <>
      <Field label="From">
        <select className="input" value={senderId} onChange={(e) => setSenderId(e.target.value)} aria-label="Send from">
          {info.senders.map((s) => <option key={s.id} value={s.id}>{s.display_name ? `${s.display_name} <${s.address}>` : s.address}{s.personal ? ' (mine)' : ''}</option>)}
        </select>
      </Field>
      {showSubject && <Field label="Subject"><input className="input" aria-label="Subject" maxLength={200} value={subject} onChange={(e) => setSubject(e.target.value)} autoFocus={autoFocus} /></Field>}
      <Field label="Message"><textarea className="input" rows={8} style={{ minHeight: showSubject ? 180 : 110, resize: 'vertical' }} maxLength={20000} value={body} onChange={(e) => setBody(e.target.value)} autoFocus={autoFocus && !showSubject} aria-label="Message" /></Field>
    </>
  );
}

export function NotReady({ info }) {
  return <div className="alert warn">{info.reason} {/Settings > Email/.test(info.reason || '') && <Link to="/settings/email">Open email settings</Link>}</div>;
}

/** Modal: email one contact. onSent(threadId) after the message is queued. */
export default function EmailComposeModal({ contact, onClose, onSent }) {
  const toast = useToast();
  const { data: info, error } = useFetch('/api/email/compose');
  const [senderId, setSenderId] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [opts, setOpts] = useState({});
  useEffect(() => { if (info?.senders?.[0] && !senderId) setSenderId(String(info.senders[0].id)); }, [info]); // eslint-disable-line react-hooks/exhaustive-deps
  const send = async () => {
    setBusy(true);
    try {
      const out = await api.post('/api/email/send', { contact_id: contact.id, sender_id: Number(senderId), subject, body, ...extraBody(opts) });
      toast(out.scheduled_for ? 'Email scheduled' : 'Email is on its way', 'ok');
      onSent?.(out.thread_id);
    } catch (e) { toast(e.message, 'err'); } finally { setBusy(false); }
  };
  const ok = info?.can_send && subject.trim() && body.trim() && senderId;
  return (
    <Modal title={`Email ${contact.full_name}`} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!ok || busy} onClick={send}>{busy ? 'Sending…' : opts.schedule ? 'Schedule email' : 'Send email'}</button></>}>
      {error ? <div className="alert err">{error}</div> : !info ? <p className="muted">Loading…</p> : !info.can_send ? <NotReady info={info} /> : <>
        <p className="muted" style={{ marginTop: 0 }}>To: <b>{contact.email}</b></p>
        <ComposeFields info={info} senderId={senderId} setSenderId={setSenderId} subject={subject} setSubject={setSubject} body={body} setBody={setBody} autoFocus />
        <ComposeExtras opts={opts} setOpts={setOpts} onInsert={(t) => setBody((b) => (b ? `${b}\n\n${t}` : t))} />
        <p className="muted" style={{ fontSize: 12.5 }}>{info.reply_note} It counts toward your plan's email allowance.</p>
      </>}
    </Modal>
  );
}
