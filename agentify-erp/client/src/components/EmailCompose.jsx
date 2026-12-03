// Write one personal email to a contact from the workspace's own domain (a new conversation, or a reply in one).
// The From list holds only the signed-in person's own address(es) and the shared ones; the server checks this again.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Field, Modal } from './ui.jsx';
import { api } from '../api.js';
import { useFetch, useToast } from '../context.jsx';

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
  useEffect(() => { if (info?.senders?.[0] && !senderId) setSenderId(String(info.senders[0].id)); }, [info]); // eslint-disable-line react-hooks/exhaustive-deps
  const send = async () => {
    setBusy(true);
    try {
      const out = await api.post('/api/email/send', { contact_id: contact.id, sender_id: Number(senderId), subject, body });
      toast('Email is on its way', 'ok');
      onSent?.(out.thread_id);
    } catch (e) { toast(e.message, 'err'); } finally { setBusy(false); }
  };
  const ok = info?.can_send && subject.trim() && body.trim() && senderId;
  return (
    <Modal title={`Email ${contact.full_name}`} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!ok || busy} onClick={send}>{busy ? 'Sending…' : 'Send email'}</button></>}>
      {error ? <div className="alert err">{error}</div> : !info ? <p className="muted">Loading…</p> : !info.can_send ? <NotReady info={info} /> : <>
        <p className="muted" style={{ marginTop: 0 }}>To: <b>{contact.email}</b></p>
        <ComposeFields info={info} senderId={senderId} setSenderId={setSenderId} subject={subject} setSubject={setSubject} body={body} setBody={setBody} autoFocus />
        <p className="muted" style={{ fontSize: 12.5 }}>{info.reply_note} It counts toward your plan's email allowance.</p>
      </>}
    </Modal>
  );
}
