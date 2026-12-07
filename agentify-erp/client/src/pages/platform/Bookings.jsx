// Bookings: training, demo and support sessions clients book themselves from their workspace (Book training, or through Ask).
// The support manager checks the payment screenshot next to the slot, then approves (invoice Paid, booking confirmed, email + WhatsApp to
// the client) or sends it back for new proof. Below: the upcoming team calendar, each workspace's city and complimentary visit, and the
// settings (prices per city, working hours, travel time, hold time, meeting link, WhatsApp template).
import { useCallback, useEffect, useState } from 'react';
import { Check, Empty, ErrorBox, Field, Loading, Modal, StatusBadge, TextInput } from '../../components/ui.jsx';
import { FoldCard } from './Fold.jsx';
import FilterTabs from './FilterTabs.jsx';
import { api } from '../../api.js';
import { useToast } from '../../context.jsx';
import { A, PageTitle, useCan } from './AdminShell.jsx';

const B = `${A}/bookings`;
const TONE = { held: 'amber', review: 'blue', confirmed: 'green', done: 'green', cancelled: 'red', expired: 'grey' };
const money = (n, c) => `${c} ${Number(n || 0).toLocaleString('en-US')}`;
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const sentText = (s) => (!s ? '' : `Email ${s.email?.ok ? 'sent' : 'not sent'} · WhatsApp ${s.whatsapp?.ok ? 'sent' : s.whatsapp?.reason === 'no_template' ? 'not set up (use the WhatsApp button)' : 'not sent'}`);

function Decide({ b, settings, onClose, reload }) {
  const toast = useToast();
  const [link, setLink] = useState(b.meeting_link || settings.meeting_link || '');
  const [trainer, setTrainer] = useState(b.trainer || '');
  const [reason, setReason] = useState('');
  const [noProof, setNoProof] = useState(false);
  const [busy, setBusy] = useState(''); const [err, setErr] = useState('');
  const act = async (what) => {
    setBusy(what); setErr('');
    try {
      const r = what === 'approve' ? await api.post(`${B}/${b.id}/approve`, { meeting_link: link, trainer, without_proof: noProof }) : await api.post(`${B}/${b.id}/reject`, { reason });
      toast(what === 'approve' ? `Confirmed. ${sentText(r.sent)}` : `Sent back to the client. ${sentText(r.sent)}`);
      if (what === 'approve' && r.whatsapp_link && !r.sent?.whatsapp?.ok) window.open(r.whatsapp_link, '_blank', 'noopener');
      reload(); onClose();
    } catch (e) { setErr(e.message); } finally { setBusy(''); }
  };
  return (
    <Modal title={`${b.workspace}: ${b.kind_label}`} size="lg" onClose={onClose}>
      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(260px,1fr))', gap: 14 }}>
        <div className="stack" style={{ gap: 6 }}>
          <div><b>When:</b> {b.when}</div>
          <div><b>Service:</b> {b.kind_label}{b.city ? `, ${b.city}` : ''} · {b.topic_label}</div>
          <div><b>Amount:</b> {b.complimentary ? 'Complimentary (first onsite visit)' : money(b.price, b.currency)}{b.invoice ? ` · invoice ${b.invoice.number} (${b.invoice.status})` : ''}</div>
          <div><b>Contact:</b> {b.contact_name || ''} · {b.contact_email} · +{b.contact_phone}</div>
          {b.notes && <div><b>Notes:</b> {b.notes}</div>}
          {b.proof_reference && <div><b>Paid by:</b> {b.proof_method} · <span className="mono">{b.proof_reference}</span></div>}
          {b.decision_note && <div className="muted">Last note: {b.decision_note}</div>}
        </div>
        <div>{b.has_proof ? (b.proof_name || '').toLowerCase().endsWith('.pdf') ? <a className="btn" href={`${B}/${b.id}/proof`} target="_blank" rel="noreferrer">Open the PDF receipt</a>
          : <a href={`${B}/${b.id}/proof`} target="_blank" rel="noreferrer"><img src={`${B}/${b.id}/proof`} alt="Payment screenshot" style={{ maxWidth: '100%', maxHeight: 360, border: '1px solid var(--border)', borderRadius: 8 }} /></a>
          : <div className="muted">{b.complimentary ? 'Complimentary: no payment needed.' : 'No screenshot yet.'}</div>}</div>
      </div>
      <hr />
      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(220px,1fr))', gap: 10 }}>
        {b.kind === 'online' && <Field label="Meeting link" required hint="Sent to the client with the confirmation"><TextInput value={link} onChange={setLink} placeholder="https://meet.google.com/..." /></Field>}
        <Field label="Trainer (optional)"><TextInput value={trainer} onChange={setTrainer} maxLength={120} /></Field>
      </div>
      {b.status === 'held' && !b.complimentary && <Check checked={noProof} onChange={setNoProof}>Paid without proof (money already received another way)</Check>}
      <ErrorBox error={err} />
      <div className="row wrap" style={{ gap: 8, marginTop: 8 }}>
        <button className="btn primary" disabled={!!busy || (b.status === 'held' && !noProof)} onClick={() => act('approve')}>{busy === 'approve' ? 'Confirming…' : 'Approve: mark paid and confirm'}</button>
      </div>
      {b.status === 'review' && !b.complimentary && <div className="row wrap" style={{ gap: 8, marginTop: 12 }}>
        <div className="grow"><TextInput value={reason} onChange={setReason} maxLength={300} placeholder="What is wrong with the proof (the client sees this)" /></div>
        <button className="btn" disabled={!!busy || !reason.trim()} onClick={() => act('reject')}>{busy === 'reject' ? 'Sending…' : 'Send back for new proof'}</button>
      </div>}
    </Modal>
  );
}

function Row({ b, can, onOpen, reload }) {
  const toast = useToast();
  const [cancel, setCancel] = useState(null);
  const post = async (url, body, msg) => { try { await api.post(url, body); toast(msg); reload(); } catch (e) { toast(e.message, 'err'); } };
  return (
    <tr>
      <td className="nowrap">{b.when}</td>
      <td><b>{b.workspace}</b><div className="muted">{b.contact_name} · +{b.contact_phone}</div></td>
      <td>{b.kind_label}{b.city ? `, ${b.city}` : ''}<div className="muted">{b.topic_label}</div></td>
      <td className="nowrap">{b.complimentary ? 'FREE' : money(b.price, b.currency)}{b.invoice && <div className="muted">{b.invoice.number}</div>}</td>
      <td><StatusBadge status={b.status} tone={TONE[b.status]} label={b.status_label} />{b.status === 'held' && b.hold_until && <div className="muted">held until {new Date(b.hold_until).toLocaleString()}</div>}{b.notified && <div className="muted" style={{ fontSize: 11 }}>{sentText(b.notified)}</div>}</td>
      <td className="right nowrap">
        {can('billing.manage') && ['held', 'review'].includes(b.status) && <button className="btn sm primary" onClick={() => onOpen(b)}>{b.status === 'review' ? 'Check' : 'Open'}</button>}
        {can('billing.manage') && b.status === 'confirmed' && <> <button className="btn sm" onClick={() => post(`${B}/${b.id}/done`, {}, 'Marked done. The client is asked how it went.')}>Done</button> <button className="btn sm" onClick={() => post(`${B}/${b.id}/resend`, {}, 'Confirmation sent again')}>Resend</button></>}
        {b.whatsapp_link && <> <a className="btn sm" href={b.whatsapp_link} target="_blank" rel="noreferrer">WhatsApp</a></>}
        {can('billing.manage') && ['held', 'review', 'confirmed'].includes(b.status) && <> <button className="btn sm ghost" onClick={() => setCancel('')}>Cancel</button></>}
        {cancel != null && <Modal title="Cancel this booking" onClose={() => setCancel(null)} footer={<><button className="btn" onClick={() => setCancel(null)}>Keep it</button><button className="btn danger" disabled={!cancel.trim()} onClick={() => { post(`${B}/${b.id}/cancel`, { reason: cancel }, 'Cancelled and the client was told'); setCancel(null); }}>Cancel booking</button></>}>
          <Field label="Why (the client sees this)"><TextInput value={cancel} onChange={setCancel} maxLength={300} /></Field>
          <p className="muted">An unpaid invoice is cancelled with it. A paid invoice stays paid: refund or reschedule with the client.</p>
        </Modal>}
      </td>
    </tr>
  );
}

function SettingsCard({ s, reload }) {
  const toast = useToast();
  const [f, setF] = useState(() => ({ ...s, cities: Object.entries(s.cities).map(([city, price]) => ({ city, price })), blocked_dates: s.blocked_dates.join(', ') }));
  const [busy, setBusy] = useState(false);
  const set = (k) => (v) => setF({ ...f, [k]: v });
  const save = async () => {
    setBusy(true);
    try { await api.put(`${B}/settings`, { ...f, cities: f.cities.filter((c) => c.city.trim()) }); toast('Booking settings saved'); reload(); }
    catch (e) { toast(e.message, 'err'); } finally { setBusy(false); }
  };
  const num = (k, label, hint) => <Field label={label} hint={hint}><TextInput inputMode="numeric" value={f[k]} onChange={(v) => set(k)(v.replace(/[^\d]/g, ''))} /></Field>;
  return (
    <FoldCard id="booking-settings" title="Prices, hours and messages" summary={`Online ${money(s.online_price, s.currency)} · onsite ${Object.entries(s.cities).map(([c, p]) => `${c} ${Number(p).toLocaleString()}`).join(', ')}`}>
      <div className="stack" style={{ gap: 12 }}>
        <div className="row wrap" style={{ gap: 16 }}><Check checked={f.enabled} onChange={set('enabled')}>Clients can book</Check><Check checked={f.pro_free_onsite} onChange={set('pro_free_onsite')}>First onsite visit free on Agency Pro and above</Check></div>
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(170px,1fr))', gap: 10 }}>
          {num('online_price', `Online session price (${s.currency})`)}
        </div>
        <Field label={`Onsite visit price per city (${s.currency}). A client only sees their own city's price.`}>
          <div className="stack" style={{ gap: 6 }}>{f.cities.map((c, i) => (
            <div key={i} className="row" style={{ gap: 6 }}>
              <TextInput value={c.city} onChange={(v) => set('cities')(f.cities.map((x, j) => (j === i ? { ...x, city: v } : x)))} placeholder="City" />
              <TextInput inputMode="numeric" value={c.price} onChange={(v) => set('cities')(f.cities.map((x, j) => (j === i ? { ...x, price: v.replace(/[^\d]/g, '') } : x)))} placeholder="Price" />
              <button type="button" className="btn sm ghost" onClick={() => set('cities')(f.cities.filter((_, j) => j !== i))}>Remove</button>
            </div>))}
            <div><button type="button" className="btn sm" onClick={() => set('cities')([...f.cities, { city: '', price: '' }])}>+ Add city</button></div></div>
        </Field>
        <Field label="Working days"><div className="row wrap" style={{ gap: 6 }}>{DAYS.map((d, i) => <button type="button" key={d} className={`chip ${f.days.includes(i) ? 'active' : ''}`} onClick={() => set('days')(f.days.includes(i) ? f.days.filter((x) => x !== i) : [...f.days, i].sort())}>{d}</button>)}</div></Field>
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(170px,1fr))', gap: 10 }}>
          <Field label="Day starts"><TextInput type="time" value={f.day_start} onChange={set('day_start')} /></Field>
          <Field label="Day ends"><TextInput type="time" value={f.day_end} onChange={set('day_end')} /></Field>
          <Field label="Time zone"><TextInput value={f.timezone} onChange={set('timezone')} /></Field>
          {num('online_minutes', 'Online session (minutes)')}
          {num('onsite_minutes', 'Onsite visit (minutes)')}
          {num('travel_minutes', 'Travel before and after onsite (minutes)')}
          {num('step_minutes', 'Start times every (minutes)')}
          {num('capacity', 'Sessions at the same time', 'How many trainers can work at once')}
          {num('online_notice_hours', 'Online notice (hours)')}
          {num('onsite_notice_hours', 'Onsite notice (hours)')}
          {num('days_ahead', 'Book up to (days ahead)')}
          {num('hold_hours', 'Hold an unpaid slot (hours)')}
          {num('reject_hold_hours', 'Hold after sending back (hours)')}
          {num('reschedule_hours', 'Free move up to (hours before)')}
        </div>
        <Field label="Closed dates (no bookings)" hint="YYYY-MM-DD, separated by commas, for holidays"><TextInput value={f.blocked_dates} onChange={set('blocked_dates')} placeholder="2026-12-25, 2027-01-01" /></Field>
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(220px,1fr))', gap: 10 }}>
          <Field label="Default meeting link" hint="Filled in when approving an online session"><TextInput value={f.meeting_link} onChange={set('meeting_link')} placeholder="https://meet.google.com/..." /></Field>
          <Field label="Team email for new bookings" hint="Empty: the invoice profile email"><TextInput value={f.team_email} onChange={set('team_email')} /></Field>
          <Field label="WhatsApp template (Botlinkd)" hint="Approved template with 5 values: name, workspace, service, date and time, status. Empty: use the WhatsApp button to send from your phone."><TextInput value={f.whatsapp_template} onChange={set('whatsapp_template')} /></Field>
          <Field label="Template language"><TextInput value={f.whatsapp_language} onChange={set('whatsapp_language')} /></Field>
        </div>
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(260px,1fr))', gap: 10 }}>
          <Field label="Online: what it covers (one per row, printed as bullets on the invoice)"><textarea className="input" rows={3} value={f.online_covers} onChange={(e) => set('online_covers')(e.target.value)} /></Field>
          <Field label="Onsite: what it covers"><textarea className="input" rows={3} value={f.onsite_covers} onChange={(e) => set('onsite_covers')(e.target.value)} /></Field>
        </div>
        <div><button className="btn primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save settings'}</button></div>
      </div>
    </FoldCard>
  );
}

function Workspaces({ list, cities, reload }) {
  const toast = useToast();
  const [q, setQ] = useState('');
  const save = async (w, body, msg) => { try { await api.put(`${B}/workspaces/${w.id}`, body); toast(msg); reload(); } catch (e) { toast(e.message, 'err'); } };
  const shown = list.filter((w) => !q || w.name.toLowerCase().includes(q.toLowerCase()));
  return (
    <FoldCard id="booking-workspaces" title="Workspace cities and complimentary visits" summary={`${list.filter((w) => w.free_left).length} workspaces still have a free onsite visit`} flush>
      <div style={{ padding: 12 }}><TextInput value={q} onChange={setQ} placeholder="Find a workspace" /></div>
      <div className="table-wrap"><table className="t"><thead><tr><th>Workspace</th><th>City for onsite price</th><th>Complimentary onsite visit</th></tr></thead>
        <tbody>{shown.slice(0, 100).map((w) => (
          <tr key={w.id}><td><b>{w.name}</b><div className="muted">{w.slug}</div></td>
            <td><select className="input" value={w.service_city} onChange={(e) => save(w, { service_city: e.target.value }, 'City saved')}><option value="">From their address</option>{cities.map((c) => <option key={c}>{c}</option>)}</select></td>
            <td>{w.free_onsite_used_at ? <>Used {String(w.free_onsite_used_at).slice(0, 10)}{w.free_onsite_note ? <div className="muted">{w.free_onsite_note}</div> : null} <button className="btn sm ghost" onClick={() => save(w, { free_onsite_used: false }, 'Marked as not used')}>Undo</button></>
              : w.pro ? <>{w.free_left ? 'Available' : 'Booked'} <button className="btn sm" onClick={() => save(w, { free_onsite_used: true, free_onsite_note: 'Given outside online booking' }, 'Marked as used')}>Mark used</button></> : <span className="muted">Not on Pro</span>}</td></tr>))}</tbody></table></div>
    </FoldCard>
  );
}

export default function BookingsPage() {
  const can = useCan();
  const [data, setData] = useState(null); const [err, setErr] = useState('');
  const [tab, setTab] = useState('review');
  const [open, setOpen] = useState(null);
  const load = useCallback(() => api.get(B).then(setData).catch((e) => setErr(e.message)), []);
  useEffect(() => { load(); }, [load]);
  if (err) return <ErrorBox error={err} />;
  if (!data) return <Loading />;
  const now = Date.now();
  const groups = {
    review: data.bookings.filter((b) => b.status === 'review'),
    held: data.bookings.filter((b) => b.status === 'held'),
    upcoming: data.bookings.filter((b) => b.status === 'confirmed').sort((a, b) => a.starts_at.localeCompare(b.starts_at)),
    past: data.bookings.filter((b) => !['review', 'held', 'confirmed'].includes(b.status) || Date.parse(b.ends_at) < now - 864e5).sort((a, b) => b.starts_at.localeCompare(a.starts_at)),
  };
  const rows = groups[tab];
  return (
    <div>
      <PageTitle title="Bookings" sub="Training, demos and support sessions clients book from their workspace. Check the payment screenshot and approve: the invoice is marked paid and the client gets an email and WhatsApp." />
      {!data.whatsapp_ready && <div className="alert info">WhatsApp confirmations go out automatically once the Botlinkd keys (Integrations) and an approved template (settings below) are set. Until then, approving opens WhatsApp with the message ready to send.</div>}
      <FilterTabs value={tab} onChange={setTab} tabs={[['review', 'To approve', groups.review.length], ['held', 'Waiting for payment', groups.held.length], ['upcoming', 'Confirmed', groups.upcoming.length], ['past', 'Past and closed', groups.past.length]]} />
      <div className="card flush" style={{ marginTop: 10 }}>
        {!rows.length ? <Empty title={tab === 'review' ? 'Nothing to approve' : 'No bookings here'} /> :
          <div className="table-wrap"><table className="t"><thead><tr><th>When</th><th>Workspace</th><th>Service</th><th>Amount</th><th>Status</th><th /></tr></thead>
            <tbody>{rows.map((b) => <Row key={b.id} b={b} can={can} onOpen={setOpen} reload={load} />)}</tbody></table></div>}
      </div>
      <div className="stack" style={{ gap: 12, marginTop: 16 }}>
        {can('billing.configure') && <SettingsCard key={JSON.stringify(data.settings)} s={{ ...data.settings, currency: data.currency }} reload={load} />}
        {can('billing.manage') && <Workspaces list={data.workspaces} cities={Object.keys(data.settings.cities)} reload={load} />}
      </div>
      {open && <Decide b={open} settings={data.settings} onClose={() => setOpen(null)} reload={load} />}
    </div>
  );
}
