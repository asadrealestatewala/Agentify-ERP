// Book training: the client books an online session or an onsite visit with the Agentify team, for training, a demo, setup help or an issue.
// Only free times are offered. Booking makes an Unpaid invoice at once and holds the time for 24 hours; the client pays, uploads the
// screenshot and transaction ID here, and the booking is confirmed by email and WhatsApp once the team has checked the payment.
// Onsite prices are for the workspace's own city only. Pro plans get their first onsite visit free.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Card, Empty, ErrorBox, Field, Loading, Modal, PageHead, StatusBadge, TextInput } from '../components/ui.jsx';
import SlotPicker from '../components/SlotPicker.jsx';
import { api } from '../api.js';
import { useAuth, useFetch, useToast } from '../context.jsx';

const money = (n, c) => `${c} ${Number(n || 0).toLocaleString('en-US')}`;
const TONE = { held: 'amber', review: 'blue', confirmed: 'green', done: 'green', cancelled: 'red', expired: 'grey' };
const hoursLeft = (iso) => { const h = (Date.parse(iso) - Date.now()) / 3600e3; return h <= 0 ? 'less than an hour' : h < 1 ? 'less than an hour' : `${Math.floor(h)} hour${Math.floor(h) === 1 ? '' : 's'}`; };

function ServiceChoice({ o, kind, setKind }) {
  const card = (k, title, price, sub, list, disabled) => (
    <button type="button" className={`card ${kind === k ? 'active' : ''}`} disabled={disabled} aria-pressed={kind === k} onClick={() => setKind(k)}
      style={{ textAlign: 'start', padding: 14, cursor: disabled ? 'not-allowed' : 'pointer', borderColor: kind === k ? 'var(--primary)' : undefined, boxShadow: kind === k ? '0 0 0 2px var(--primary-l)' : undefined, opacity: disabled ? 0.6 : 1 }}>
      <div className="row between"><b>{title}</b><b className="mono">{price}</b></div>
      <div className="muted" style={{ fontSize: 12, margin: '4px 0 6px' }}>{sub}</div>
      <ul style={{ margin: 0, paddingInlineStart: 18, fontSize: 12.5 }}>{list.map((x) => <li key={x}>{x}</li>)}</ul>
    </button>
  );
  const on = o.onsite;
  const onsitePrice = on.complimentary ? 'FREE' : on.price != null ? money(on.price, o.currency) : on.city ? 'Not offered' : 'Pick your city';
  const onsiteSub = on.complimentary ? `Your first onsite visit is complimentary on your plan${on.city ? ` (${on.city})` : ''}.` : on.city ? `At your office in ${on.city}. Book ${on.notice_hours} hours ahead.` : `At your office. Offered in ${on.cities.join(', ')}.`;
  return (
    <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(240px,1fr))', gap: 10 }} data-tour="booking-services">
      {card('online', 'Online session', money(o.online.price, o.currency), `${o.online.minutes} minutes on Google Meet or Zoom.`, o.online.covers, false)}
      {card('onsite', 'Onsite visit', onsitePrice, onsiteSub, on.covers, !!on.city && on.price == null && !on.complimentary)}
    </div>
  );
}

function NewBooking({ o, onDone }) {
  const { user } = useAuth();
  const toast = useToast();
  const [kind, setKind] = useState('online');
  const [topic, setTopic] = useState('training');
  const [start, setStart] = useState('');
  const [city, setCity] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState(user?.email || '');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const pickCity = kind === 'onsite' && !o.onsite.city;
  const price = kind === 'online' ? o.online.price : o.onsite.complimentary ? 0 : o.onsite.price;
  const book = async () => {
    setBusy(true); setErr('');
    try {
      const b = await api.post('/api/billing/bookings', { kind, topic, starts_at: start, city: pickCity ? city : undefined, phone, email, notes });
      toast(b.complimentary ? 'Booked. Our team will confirm the time shortly.' : `Booked and held for ${o.hold_hours} hours. Pay the invoice and upload the screenshot below.`);
      setStart(''); setNotes(''); onDone();
    } catch (e) { setErr(e.message); } finally { setBusy(false); }
  };
  return (
    <Card title="Book a session">
      <div className="stack" style={{ gap: 14 }}>
        <ServiceChoice o={o} kind={kind} setKind={(k) => { setKind(k); setStart(''); }} />
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(200px,1fr))', gap: 10 }}>
          <Field label="What is it for"><select className="input" value={topic} onChange={(e) => setTopic(e.target.value)}>{Object.entries(o.topics).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
          {pickCity && <Field label="Your office city" required hint="Kept for your workspace. The price is for this city."><select className="input" value={city} onChange={(e) => setCity(e.target.value)}><option value="">Choose your city</option>{o.onsite.cities.map((c) => <option key={c} value={c}>{c}</option>)}</select></Field>}
          <Field label="Mobile for WhatsApp" required hint="For the confirmation and reminders"><TextInput value={phone} onChange={setPhone} inputMode="tel" placeholder="03001234567" maxLength={30} /></Field>
          <Field label="Email for the confirmation" required><TextInput value={email} onChange={setEmail} type="email" maxLength={160} /></Field>
        </div>
        <Field label="Pick a free time" required><SlotPicker kind={kind} value={start} onChange={setStart} /></Field>
        <Field label="Anything we should prepare (optional)"><textarea className="input" rows={2} maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="For example: train two new agents on leads and rent collection" /></Field>
        <ErrorBox error={err} />
        <div className="row wrap between">
          <div className="muted" style={{ fontSize: 12.5 }}>{price === 0 ? 'Complimentary: nothing to pay. Our team confirms the time.' : price != null ? <>You will get an invoice for <b>{money(price, o.currency)}</b>. Pay it within {o.hold_hours} hours to keep the time.</> : 'Choose your city to see the price.'}</div>
          <button className="btn primary" data-tour="booking-book" disabled={busy || !start || !phone.trim() || !email.trim() || (pickCity && !city)} onClick={book}>{busy ? 'Booking…' : price === 0 ? 'Book the free visit' : 'Book and get the invoice'}</button>
        </div>
      </div>
    </Card>
  );
}

function ProofForm({ b, o, onDone }) {
  const toast = useToast();
  const [file, setFile] = useState(null);
  const [ref, setRef] = useState('');
  const [method, setMethod] = useState('Bank transfer');
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    try {
      const fd = new FormData(); fd.append('reference', ref); fd.append('method', method); fd.append('file', file);
      await api.upload(`/api/billing/bookings/${b.id}/proof`, fd);
      toast('Sent. We will confirm by email and WhatsApp once the payment is checked.'); onDone();
    } catch (e) { toast(e.message, 'err'); } finally { setBusy(false); }
  };
  return (
    <div className="stack" style={{ gap: 8, marginTop: 8 }} data-tour="booking-proof">
      <div className="alert info" style={{ margin: 0 }}>Pay <b>{money(b.price, b.currency)}</b> to {o.pay_to.bank}, {o.pay_to.account_title}, account {o.pay_to.account_number}{o.pay_to.iban ? ` (IBAN ${o.pay_to.iban}, Raast works too)` : ''}. Then upload the screenshot{b.hold_until ? `. Time held for ${hoursLeft(b.hold_until)} more.` : '.'}</div>
      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(180px,1fr))', gap: 8 }}>
        <Field label="Paid by"><select className="input" value={method} onChange={(e) => setMethod(e.target.value)}>{o.methods.map((m) => <option key={m}>{m}</option>)}</select></Field>
        <Field label="Transaction ID" required><TextInput value={ref} onChange={setRef} maxLength={80} placeholder="From your receipt" /></Field>
        <Field label="Screenshot or PDF" required hint="PNG, JPG, WEBP or PDF, up to 5 MB"><input className="input" type="file" accept=".png,.jpg,.jpeg,.webp,.pdf" onChange={(e) => setFile(e.target.files?.[0] || null)} /></Field>
      </div>
      <div><button className="btn primary sm" disabled={busy || !file || ref.trim().length < 4} onClick={send}>{busy ? 'Sending…' : 'Send payment proof'}</button></div>
    </div>
  );
}

function MoveModal({ b, onClose, onDone }) {
  const toast = useToast();
  const [start, setStart] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => { setBusy(true); try { await api.post(`/api/billing/bookings/${b.id}/move`, { starts_at: start }); toast('Moved. We have let the team know.'); onDone(); onClose(); } catch (e) { toast(e.message, 'err'); } finally { setBusy(false); } };
  return (
    <Modal title="Move this booking" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Keep the time</button><button className="btn primary" disabled={!start || busy} onClick={save}>{busy ? 'Moving…' : 'Move to this time'}</button></>}>
      <p className="muted" style={{ marginTop: 0 }}>{b.status === 'confirmed' ? 'A confirmed booking can be moved once, free, up to a day before it starts.' : 'Pick another free time.'}</p>
      <SlotPicker kind={b.kind} value={start} onChange={setStart} except={b.id} />
    </Modal>
  );
}

function Bookings({ o, canEdit, reload }) {
  const toast = useToast();
  const [move, setMove] = useState(null);
  if (!o.bookings.length) return null;
  const cancel = async (b) => { try { await api.post(`/api/billing/bookings/${b.id}/cancel`); toast('Cancelled. The invoice was cancelled too.'); reload(); } catch (e) { toast(e.message, 'err'); } };
  return (
    <Card title="Your bookings">
      <div className="stack" style={{ gap: 10 }} data-tour="booking-list">
        {o.bookings.map((b) => (
          <div key={b.id} className="card" style={{ padding: 12 }}>
            <div className="row wrap between" style={{ gap: 8 }}>
              <div><b>{b.kind_label}{b.city ? `, ${b.city}` : ''}</b> <span className="muted">· {b.topic_label}</span><div>{b.when}</div></div>
              <div className="row wrap" style={{ gap: 6 }}><StatusBadge status={b.status} tone={TONE[b.status]} label={b.status_label} />
                {b.invoice && <a className="btn sm" href={`/api/billing/service-invoices/${b.invoice.id}/pdf`}>Invoice {b.invoice.number}</a>}</div>
            </div>
            {b.complimentary && <div className="muted" style={{ fontSize: 12 }}>Complimentary first onsite visit</div>}
            {b.status === 'held' && b.decision_note && <div className="alert warn" style={{ margin: '8px 0 0' }}>We could not confirm the payment: {b.decision_note}. Please send it again.</div>}
            {b.status === 'held' && canEdit && <ProofForm b={b} o={o} onDone={reload} />}
            {b.status === 'review' && <div className="muted" style={{ marginTop: 6 }}>{b.complimentary ? 'Our team is confirming the time.' : `Payment proof sent (${b.proof_reference}). Our team is checking it.`}</div>}
            {b.status === 'confirmed' && <div className="row wrap" style={{ marginTop: 6, gap: 6 }}><span>Confirmed.{b.trainer ? ` Trainer: ${b.trainer}.` : ''}</span>{b.meeting_link && <a className="btn sm primary" href={b.meeting_link} target="_blank" rel="noreferrer">Join the meeting</a>}
              <a className="btn sm" href={`/api/billing/bookings/${b.id}/ics`}>Add to calendar</a>{b.google_calendar && <a className="btn sm" href={b.google_calendar} target="_blank" rel="noreferrer">Google Calendar</a>}</div>}
            {canEdit && ['held', 'review', 'confirmed'].includes(b.status) && <div className="row wrap" style={{ gap: 6, marginTop: 8 }}>
              {b.can_move && <button className="btn sm" onClick={() => setMove(b)}>Move</button>}
              {(b.status === 'held' || (b.status === 'review' && b.complimentary)) && <button className="btn sm" onClick={() => cancel(b)}>Cancel booking</button>}
            </div>}
          </div>))}
      </div>
      {move && <MoveModal b={move} onClose={() => setMove(null)} onDone={reload} />}
    </Card>
  );
}

export default function BookTraining() {
  const { can } = useAuth();
  const { data: o, loading, error, reload } = useFetch('/api/billing/bookings');
  const canEdit = can('settings', 'edit');
  return (
    <div>
      <PageHead title="Book training" sub="Book an online session or an onsite visit with the Agentify team: training, a demo, setup help or an issue." >
        <Link className="btn" to="/support">Raise a ticket instead</Link>
      </PageHead>
      {loading && !o ? <Loading /> : error ? <ErrorBox error={error} /> : !o.enabled ? <Empty title="Booking is not open right now" hint="Raise a ticket in Help & Support and we will arrange a session." to="/support" />
        : <div className="stack" style={{ gap: 16 }}>
          {!o.supported ? <div className="alert info">Online booking is open for workspaces billed in Pakistani rupees. Raise a ticket in Help & Support and we will arrange your session.</div>
            : canEdit ? <NewBooking o={o} onDone={reload} /> : <div className="alert info">Ask your workspace admin to book a session. You can see your workspace's bookings below.</div>}
          <Bookings o={o} canEdit={canEdit} reload={reload} />
        </div>}
    </div>
  );
}
