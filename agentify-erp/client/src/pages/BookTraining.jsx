// Book training: the client books an online session or an onsite visit with the Agentify team, for training, a demo, setup help or an issue.
// Only free times are offered. Online sessions on Google Meet are free (no invoice, no payment): the team confirms them with the meeting
// link. An onsite visit makes an Unpaid invoice at once and holds the time for 24 hours; the client pays, uploads the screenshot and
// transaction ID here, and the booking is confirmed by email and WhatsApp once the team has checked the payment.
// Onsite prices are for the workspace's own city only (offices in Pakistan). Pro plans get their first onsite visit free.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Card, Empty, ErrorBox, Field, Loading, Modal, PageHead, StatusBadge, TextInput } from '../components/ui.jsx';
import SlotPicker from '../components/SlotPicker.jsx';
import { api } from '../api.js';
import { useAuth, useFetch, useToast } from '../context.jsx';

const money = (n, c) => `${c} ${Number(n || 0).toLocaleString('en-US')}`;
const TONE = { held: 'amber', review: 'blue', confirmed: 'green', done: 'green', cancelled: 'red', expired: 'grey' };
const hoursLeft = (iso) => { const h = (Date.parse(iso) - Date.now()) / 3600e3; return h <= 0 ? 'less than an hour' : h < 1 ? 'less than an hour' : `${Math.floor(h)} hour${Math.floor(h) === 1 ? '' : 's'}`; };

const STEPS = ['What you need', 'Day and time', 'Confirm'];
const when = (iso) => new Date(iso).toLocaleString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Karachi' });

function Stepper({ step }) {
  return (
    <ol className="row wrap" style={{ gap: 6, listStyle: 'none', padding: 0, margin: '0 0 14px' }} aria-label="Steps">
      {STEPS.map((l, i) => (
        <li key={l} className="row" style={{ gap: 6, color: i <= step ? 'var(--primary)' : 'var(--muted, #8a9593)', fontWeight: i === step ? 700 : 500, fontSize: 13 }} aria-current={i === step ? 'step' : undefined}>
          <span style={{ width: 22, height: 22, borderRadius: '50%', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, background: i < step ? 'var(--primary)' : i === step ? 'var(--primary-l, #e7f3f0)' : 'var(--grey-bg, #f1f3f2)', color: i < step ? '#fff' : 'inherit' }}>{i < step ? '✓' : i + 1}</span>
          {l}{i < STEPS.length - 1 && <span aria-hidden="true" style={{ margin: '0 4px', color: 'var(--border-2, #cfd8d6)' }}>—</span>}
        </li>))}
    </ol>
  );
}

function BigChoice({ on, title, price, sub, onClick, disabled }) {
  return (
    <button type="button" className="card" disabled={disabled} aria-pressed={on} onClick={onClick}
      style={{ textAlign: 'start', padding: 16, cursor: disabled ? 'not-allowed' : 'pointer', opacity: disabled ? 0.55 : 1, borderColor: on ? 'var(--primary)' : undefined, boxShadow: on ? '0 0 0 2px var(--primary-l)' : undefined }}>
      <div style={{ fontSize: 16, fontWeight: 700 }}>{title}</div>
      <div style={{ fontSize: 20, fontWeight: 700, color: 'var(--primary)', margin: '4px 0' }}>{price}</div>
      <div className="muted" style={{ fontSize: 12.5 }}>{sub}</div>
    </button>
  );
}

function NewBooking({ o, onDone }) {
  const { user } = useAuth();
  const toast = useToast();
  const [step, setStep] = useState(0);
  const [kind, setKind] = useState('');
  const [topic, setTopic] = useState('training');
  const [start, setStart] = useState('');
  const [city, setCity] = useState('');
  const [phone, setPhone] = useState(o.defaults?.phone || '');
  const [email, setEmail] = useState(o.defaults?.email || user?.email || '');
  const [notes, setNotes] = useState('');
  const [edit, setEdit] = useState(!(o.defaults?.phone));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const on = o.onsite;
  const pickCity = kind === 'onsite' && !on.city;
  const price = kind === 'online' ? o.online.price : on.complimentary ? 0 : on.price;
  const priceText = (p) => (p === 0 ? 'FREE' : p == null ? '' : money(p, o.currency));
  const book = async () => {
    setBusy(true); setErr('');
    try {
      const b = await api.post('/api/billing/bookings', { kind, topic, starts_at: start, city: pickCity ? city : undefined, phone, email, notes });
      toast(b.free ? `Booked. We will confirm the time${b.kind === 'online' ? ' and send the Google Meet link' : ''} shortly.` : 'Booked. Now pay and send the screenshot below.');
      setStep(0); setKind(''); setStart(''); setNotes(''); onDone();
    } catch (e) { setErr(e.message); } finally { setBusy(false); }
  };
  return (
    <Card title="Book a session">
      <Stepper step={step} />
      {step === 0 && <div className="stack" style={{ gap: 14 }} data-tour="booking-services">
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(220px,1fr))', gap: 10 }}>
          <BigChoice on={kind === 'online'} title="Online" price={priceText(o.online.price)} sub={`${o.online.minutes} minutes on Google Meet${o.online.free ? ', nothing to pay' : ''}`} onClick={() => { setKind('online'); setStart(''); }} />
          {on.available === false
            ? <BigChoice on={false} title="At your office" price="Not offered" sub="Onsite visits are for offices in Pakistan" disabled onClick={() => {}} />
            : <BigChoice on={kind === 'onsite'} title="At your office" price={on.complimentary ? 'FREE' : on.price != null ? priceText(on.price) : on.city ? 'Not offered' : 'Price for your city'}
              sub={on.complimentary ? 'Your first visit is free on your plan' : on.city ? `In ${on.city}, book ${on.notice_hours} hours ahead` : `${on.cities.join(', ')}`} disabled={!!on.city && on.price == null && !on.complimentary} onClick={() => { setKind('onsite'); setStart(''); }} />}
        </div>
        {pickCity && <Field label="Your office city" hint="Kept for your workspace"><select className="input" value={city} onChange={(e) => setCity(e.target.value)}><option value="">Choose your city</option>{on.cities.map((c) => <option key={c} value={c}>{c}</option>)}</select></Field>}
        <div>
          <div style={{ fontWeight: 600, marginBottom: 6 }}>What is it for?</div>
          <div className="row wrap" style={{ gap: 6 }}>{Object.entries(o.topics).map(([k, l]) => <button key={k} type="button" className={`chip ${topic === k ? 'active' : ''}`} aria-pressed={topic === k} onClick={() => setTopic(k)}>{l}</button>)}</div>
        </div>
        <div className="row" style={{ justifyContent: 'flex-end' }}><button className="btn primary" disabled={!kind || (pickCity && !city)} onClick={() => setStep(1)}>Next: pick a time</button></div>
      </div>}
      {step === 1 && <div className="stack" style={{ gap: 14 }}>
        <SlotPicker kind={kind} value={start} onChange={(t) => { setStart(t); }} />
        <div className="row between"><button className="btn" onClick={() => setStep(0)}>Back</button><button className="btn primary" disabled={!start} onClick={() => setStep(2)}>Next: confirm</button></div>
      </div>}
      {step === 2 && <div className="stack" style={{ gap: 12 }}>
        <div className="card" style={{ padding: 14, background: 'var(--primary-l, #e7f3f0)', borderColor: 'transparent' }}>
          <div style={{ fontSize: 16, fontWeight: 700 }}>{kind === 'online' ? 'Online session' : `Visit at your office${on.city || city ? `, ${on.city || city}` : ''}`} · {o.topics[topic]}</div>
          <div style={{ margin: '4px 0' }}>{when(start)} (Pakistan time)</div>
          <div style={{ fontWeight: 700, color: 'var(--primary)' }}>{price === 0 ? 'Free' : money(price, o.currency)}</div>
        </div>
        {!edit ? <div className="row wrap between"><span className="muted">We will confirm on WhatsApp <b>{phone}</b> and email <b>{email}</b>.</span><button type="button" className="btn sm ghost" onClick={() => setEdit(true)}>Change</button></div>
          : <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(200px,1fr))', gap: 10 }}>
            <Field label="Mobile for WhatsApp" required><TextInput value={phone} onChange={setPhone} inputMode="tel" placeholder="03001234567" maxLength={30} /></Field>
            <Field label="Email" required><TextInput value={email} onChange={setEmail} type="email" maxLength={160} /></Field>
          </div>}
        <Field label="Anything we should prepare? (optional)"><TextInput value={notes} onChange={setNotes} maxLength={500} placeholder="For example: train two new agents on leads" /></Field>
        <ErrorBox error={err} />
        <div className="row between">
          <button className="btn" onClick={() => setStep(1)}>Back</button>
          <button className="btn primary" data-tour="booking-book" disabled={busy || !phone.trim() || !email.trim()} onClick={book}>{busy ? 'Booking…' : price === 0 ? (kind === 'online' ? 'Book free session' : 'Book free visit') : 'Book now'}</button>
        </div>
        {price === 0 && kind === 'online' && <div className="muted" style={{ fontSize: 12.5 }}>Free: no invoice and nothing to pay. We confirm the time and send the Google Meet link by email and WhatsApp.</div>}
        {price !== 0 && <div className="muted" style={{ fontSize: 12.5 }}>Next you pay {money(price, o.currency)} and send the screenshot. We keep the time for {o.hold_hours} hours.</div>}
      </div>}
    </Card>
  );
}

function CopyRow({ label, value }) {
  const toast = useToast();
  if (!value) return null;
  const copy = () => { try { navigator.clipboard.writeText(value); toast(`${label} copied`); } catch { /* not allowed */ } };
  return <div className="row between" style={{ gap: 8, padding: '4px 0', borderBottom: '1px solid var(--border)' }}><span className="muted" style={{ fontSize: 12.5 }}>{label}</span><span className="row" style={{ gap: 6 }}><b className="mono" style={{ fontSize: 13 }}>{value}</b><button type="button" className="btn sm ghost" onClick={copy}>Copy</button></span></div>;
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
      toast('Sent. You will get a confirmation on WhatsApp and email.'); onDone();
    } catch (e) { toast(e.message, 'err'); } finally { setBusy(false); }
  };
  return (
    <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(260px,1fr))', gap: 14, marginTop: 10 }} data-tour="booking-proof">
      <div>
        <div style={{ fontWeight: 700, marginBottom: 4 }}>1. Pay {money(b.price, b.currency)}</div>
        <CopyRow label="Bank" value={o.pay_to.bank} />
        <CopyRow label="Account title" value={o.pay_to.account_title} />
        <CopyRow label="Account number" value={o.pay_to.account_number} />
        <CopyRow label="IBAN (also for Raast)" value={o.pay_to.iban} />
        <CopyRow label="Amount" value={String(b.price)} />
        {b.hold_until && <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>Your time is kept for {hoursLeft(b.hold_until)} more.</div>}
      </div>
      <div className="stack" style={{ gap: 8 }}>
        <div style={{ fontWeight: 700 }}>2. Send the screenshot</div>
        <label className="card" style={{ padding: 14, textAlign: 'center', borderStyle: 'dashed', cursor: 'pointer' }}>
          <input type="file" accept=".png,.jpg,.jpeg,.webp,.pdf" style={{ display: 'none' }} onChange={(e) => setFile(e.target.files?.[0] || null)} />
          {file ? <><b>{file.name}</b><div className="muted" style={{ fontSize: 12 }}>Tap to choose another</div></> : <><b>Tap to attach the screenshot</b><div className="muted" style={{ fontSize: 12 }}>Photo or PDF, up to 5 MB</div></>}
        </label>
        <TextInput value={ref} onChange={setRef} maxLength={80} placeholder="Transaction ID from the receipt" aria-label="Transaction ID" />
        <div className="row wrap" style={{ gap: 6 }}>{['Bank transfer', 'Raast', 'Easypaisa', 'JazzCash'].filter((m) => o.methods.includes(m)).map((m) => <button key={m} type="button" className={`chip ${method === m ? 'active' : ''}`} aria-pressed={method === m} onClick={() => setMethod(m)}>{m}</button>)}</div>
        <button className="btn primary" disabled={busy || !file || ref.trim().length < 4} onClick={send}>{busy ? 'Sending…' : 'Send'}</button>
      </div>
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
  const cancel = async (b) => { try { await api.post(`/api/billing/bookings/${b.id}/cancel`); toast(b.invoice ? 'Cancelled. The invoice was cancelled too.' : 'Cancelled.'); reload(); } catch (e) { toast(e.message, 'err'); } };
  return (
    <Card title={o.bookings.some((b) => b.status === 'held') ? 'Pay to confirm your booking' : 'Your bookings'}>
      <div className="stack" style={{ gap: 10 }} data-tour="booking-list">
        {o.bookings.map((b) => (
          <div key={b.id} className="card" style={{ padding: 12 }}>
            <div className="row wrap between" style={{ gap: 8 }}>
              <div><b>{b.kind_label}{b.city ? `, ${b.city}` : ''}</b> <span className="muted">· {b.topic_label}</span><div>{b.when}</div></div>
              <div className="row wrap" style={{ gap: 6 }}><StatusBadge status={b.status} tone={TONE[b.status]} label={b.status_label} />
                {b.invoice && <a className="btn sm" href={`/api/billing/service-invoices/${b.invoice.id}/pdf`}>Invoice {b.invoice.number}</a>}</div>
            </div>
            {b.complimentary ? <div className="muted" style={{ fontSize: 12 }}>Complimentary first onsite visit</div>
              : b.free && <div className="muted" style={{ fontSize: 12 }}>Free online session, nothing to pay</div>}
            {b.status === 'held' && b.decision_note && <div className="alert warn" style={{ margin: '8px 0 0' }}>We could not confirm the payment: {b.decision_note}. Please send it again.</div>}
            {b.status === 'held' && canEdit && <ProofForm b={b} o={o} onDone={reload} />}
            {b.status === 'held' && !canEdit && <div className="muted" style={{ marginTop: 6 }}>Waiting for payment. Your workspace admin can pay and send the screenshot.</div>}
            {b.status === 'review' && <div className="muted" style={{ marginTop: 6 }}>{b.free ? `Our team is confirming the time${b.kind === 'online' ? ' and will send the Google Meet link' : ''}.` : `Payment proof sent (${b.proof_reference}). Our team is checking it.`}</div>}
            {b.status === 'confirmed' && <div className="row wrap" style={{ marginTop: 6, gap: 6 }}><span>Confirmed.{b.trainer ? ` Trainer: ${b.trainer}.` : ''}</span>{b.meeting_link && <a className="btn sm primary" href={b.meeting_link} target="_blank" rel="noreferrer">Join the meeting</a>}
              <a className="btn sm" href={`/api/billing/bookings/${b.id}/ics`}>Add to calendar</a>{b.google_calendar && <a className="btn sm" href={b.google_calendar} target="_blank" rel="noreferrer">Google Calendar</a>}</div>}
            {canEdit && ['held', 'review', 'confirmed'].includes(b.status) && <div className="row wrap" style={{ gap: 6, marginTop: 8 }}>
              {b.can_move && <button className="btn sm" onClick={() => setMove(b)}>Move</button>}
              {(b.status === 'held' || (b.status === 'review' && b.free)) && <button className="btn sm" onClick={() => cancel(b)}>Cancel booking</button>}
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
      <PageHead title="Book training" sub="Book a free online session on Google Meet, or an onsite visit, with the Agentify team: training, a demo, setup help or an issue." >
        <Link className="btn" to="/support">Raise a ticket instead</Link>
      </PageHead>
      {loading && !o ? <Loading /> : error ? <ErrorBox error={error} /> : !o.enabled ? <Empty title="Booking is not open right now" hint="Raise a ticket in Help & Support and we will arrange a session." to="/support" />
        : <div className="stack" style={{ gap: 16 }}>
          {/* a booking waiting for payment comes first, so the next step is right at the top */}
          {o.bookings.some((b) => b.status === 'held') && <Bookings o={o} canEdit={canEdit} reload={reload} />}
          {!o.supported ? <div className="alert info">Online booking is open for workspaces billed in Pakistani rupees. Raise a ticket in Help & Support and we will arrange your session.</div>
            : canEdit ? <NewBooking key={o.bookings.length} o={o} onDone={reload} /> : <div className="alert info">Ask your workspace admin to book a session. You can see your workspace's bookings below.</div>}
          {!o.bookings.some((b) => b.status === 'held') && <Bookings o={o} canEdit={canEdit} reload={reload} />}
        </div>}
    </div>
  );
}
