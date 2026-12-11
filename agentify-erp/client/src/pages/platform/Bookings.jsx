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
          <div><b>Amount:</b> {b.complimentary ? 'Complimentary (first onsite visit)' : b.free ? 'Free online session' : money(b.price, b.currency)}{b.invoice ? ` · invoice ${b.invoice.number} (${b.invoice.status})` : ''}</div>
          <div><b>Contact:</b> {b.contact_name || ''} · {b.contact_email} · +{b.contact_phone}</div>
          {b.notes && <div><b>Notes:</b> {b.notes}</div>}
          {b.proof_reference && <div><b>Paid by:</b> {b.proof_method} · <span className="mono">{b.proof_reference}</span></div>}
          {b.decision_note && <div className="muted">Last note: {b.decision_note}</div>}
        </div>
        <div>{b.has_proof ? (b.proof_name || '').toLowerCase().endsWith('.pdf') ? <a className="btn" href={`${B}/${b.id}/proof`} target="_blank" rel="noreferrer">Open the PDF receipt</a>
          : <a href={`${B}/${b.id}/proof`} target="_blank" rel="noreferrer"><img src={`${B}/${b.id}/proof`} alt="Payment screenshot" style={{ maxWidth: '100%', maxHeight: 360, border: '1px solid var(--border)', borderRadius: 8 }} /></a>
          : <div className="muted">{b.complimentary ? 'Complimentary: no payment needed.' : b.free ? 'Free online session: no payment needed.' : 'No screenshot yet.'}</div>}</div>
      </div>
      <hr />
      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(220px,1fr))', gap: 10 }}>
        {b.kind === 'online' && <Field label="Meeting link" required hint="Sent to the client with the confirmation"><TextInput value={link} onChange={setLink} placeholder="https://meet.google.com/..." /></Field>}
        <Field label="Trainer (optional)"><TextInput value={trainer} onChange={setTrainer} maxLength={120} /></Field>
      </div>
      {b.status === 'held' && !b.free && <Check checked={noProof} onChange={setNoProof}>Paid without proof (money already received another way)</Check>}
      <ErrorBox error={err} />
      <div className="row wrap" style={{ gap: 8, marginTop: 8 }}>
        <button className="btn primary" disabled={!!busy || (b.status === 'held' && !noProof)} onClick={() => act('approve')}>{busy === 'approve' ? 'Confirming…' : b.free ? 'Confirm and send the link' : 'Approve: mark paid and confirm'}</button>
      </div>
      {b.status === 'review' && !b.free && <div className="row wrap" style={{ gap: 8, marginTop: 12 }}>
        <div className="grow"><TextInput value={reason} onChange={setReason} maxLength={300} placeholder="What is wrong with the proof (the client sees this)" /></div>
        <button className="btn" disabled={!!busy || !reason.trim()} onClick={() => act('reject')}>{busy === 'reject' ? 'Sending…' : 'Send back for new proof'}</button>
      </div>}
    </Modal>
  );
}

function Row({ b, can, onOpen, reload, showMoney = true }) {
  const toast = useToast();
  const [cancel, setCancel] = useState(null);
  const post = async (url, body, msg) => { try { await api.post(url, body); toast(msg); reload(); } catch (e) { toast(e.message, 'err'); } };
  return (
    <tr>
      <td className="nowrap">{b.when}</td>
      <td><b>{b.workspace}</b><div className="muted">{b.contact_name} · +{b.contact_phone}</div></td>
      <td>{b.kind_label}{b.city ? `, ${b.city}` : ''}<div className="muted">{b.topic_label}</div></td>
      {showMoney && <td className="nowrap">{b.free ? 'FREE' : money(b.price, b.currency)}{b.invoice && <div className="muted">{b.invoice.number}</div>}</td>}
      <td><StatusBadge status={b.status} tone={TONE[b.status]} label={b.status_label} />{b.status === 'held' && b.hold_until && <div className="muted">held until {new Date(b.hold_until).toLocaleString()}</div>}{b.notified && <div className="muted" style={{ fontSize: 11 }}>{sentText(b.notified)}</div>}</td>
      <td className="right nowrap">
        {can('billing.manage') && ['held', 'review'].includes(b.status) && <button className="btn sm primary" onClick={() => onOpen(b)}>{b.status === 'review' ? 'Check' : 'Open'}</button>}
        {(can('billing.manage') || can('bookings.deliver')) && b.status === 'confirmed' && <> <button className="btn sm" onClick={() => post(`${B}/${b.id}/done`, {}, 'Marked done. The client is asked how it went.')}>Done</button></>}
        {can('billing.manage') && b.status === 'confirmed' && <> <button className="btn sm" onClick={() => post(`${B}/${b.id}/resend`, {}, 'Confirmation sent again')}>Resend</button></>}
        {b.status === 'confirmed' && <> <a className="btn sm ghost" href={`${B}/${b.id}/ics`}>Calendar</a></>}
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
    <FoldCard id="booking-settings" title="Prices, hours and messages" summary={`Online ${s.online_free ? 'free' : money(s.online_price, s.currency)} · onsite ${Object.entries(s.cities).map(([c, p]) => `${c} ${Number(p).toLocaleString()}`).join(', ')}`}>
      <div className="stack" style={{ gap: 12 }}>
        <div className="row wrap" style={{ gap: 16 }}><Check checked={f.enabled} onChange={set('enabled')}>Clients can book</Check><Check checked={f.pro_free_onsite} onChange={set('pro_free_onsite')}>First onsite visit free on Agency Pro and above</Check>
          <Check checked={f.online_free} onChange={set('online_free')}>Online sessions are free (no invoice, no payment)</Check></div>
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(170px,1fr))', gap: 10 }}>
          {!f.online_free && num('online_price', `Online session price (${s.currency})`)}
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

// ---------------------------------------------------------------- team week calendar (team time zone)
const addDays = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const weekStart = (d) => { const wd = new Date(`${d}T00:00:00Z`).getUTCDay(); return addDays(d, -((wd + 6) % 7)); }; // Monday
const mins = (hm) => { const [h, m] = hm.split(':').map(Number); return h * 60 + m; };
const todayIn = (tz) => { try { return new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date()); } catch { return new Date().toISOString().slice(0, 10); } };
const CAL_COLOR = { held: ['#fff7e6', '#b7791f'], review: ['#e8f1fd', '#2563eb'], confirmed: ['#e7f3f0', '#0e7c6b'], done: ['#eef2f1', '#5f6b69'] };

function WeekCalendar({ bookings, settings, onOpen }) {
  const tz = settings.timezone;
  const [start, setStart] = useState(() => weekStart(todayIn(tz)));
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  const live = bookings.filter((b) => ['held', 'review', 'confirmed', 'done'].includes(b.status));
  const inWeek = live.filter((b) => b.wall_block_start.slice(0, 10) <= days[6] && b.wall_block_end.slice(0, 10) >= days[0]);
  // the visible hours: working hours, stretched to show any travel time outside them
  let top = mins(settings.day_start), bottom = mins(settings.day_end);
  for (const b of inWeek) { top = Math.min(top, mins(b.wall_block_start.slice(11, 16))); bottom = Math.max(bottom, mins(b.wall_block_end.slice(11, 16))); }
  top = Math.floor(top / 60) * 60; bottom = Math.ceil(bottom / 60) * 60;
  const PX = 0.8; // pixels per minute
  const height = (bottom - top) * PX;
  const hours = Array.from({ length: (bottom - top) / 60 + 1 }, (_, i) => top + i * 60);
  const y = (hm) => (mins(hm) - top) * PX;
  const label = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
  const today = todayIn(tz);
  return (
    <div className="card" style={{ padding: 12, marginTop: 10 }}>
      <div className="row wrap between" style={{ marginBottom: 8 }}>
        <div className="row" style={{ gap: 6 }}>
          <button type="button" className="btn sm" aria-label="Previous week" onClick={() => setStart(addDays(start, -7))}>‹</button>
          <button type="button" className="btn sm" onClick={() => setStart(weekStart(today))}>This week</button>
          <button type="button" className="btn sm" aria-label="Next week" onClick={() => setStart(addDays(start, 7))}>›</button>
          <b style={{ marginInlineStart: 6 }}>{label(days[0])} – {label(days[6])}</b>
        </div>
        <div className="row wrap muted" style={{ gap: 10, fontSize: 12 }}>
          {[['confirmed', 'Confirmed'], ['review', 'To approve'], ['held', 'Waiting for payment']].map(([k, l]) => <span key={k} className="row" style={{ gap: 4 }}><i style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 3, background: CAL_COLOR[k][0], border: `2px solid ${CAL_COLOR[k][1]}` }} />{l}</span>)}
          <span className="row" style={{ gap: 4 }}><i style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 3, background: 'repeating-linear-gradient(45deg,#e5e7eb 0 3px,transparent 3px 6px)' }} />Travel</span>
          <span>Times: {tz}</span>
        </div>
      </div>
      <div className="table-wrap">
        <div style={{ display: 'grid', gridTemplateColumns: '52px repeat(7, minmax(120px, 1fr))', minWidth: 900, paddingBottom: 10 }}>
          <div />
          {days.map((d) => { const closed = !settings.days.includes(new Date(`${d}T00:00:00Z`).getUTCDay()) || settings.blocked_dates.includes(d);
            return <div key={d} style={{ padding: '4px 6px', fontWeight: 600, fontSize: 12.5, borderBottom: '1px solid var(--border)', color: d === today ? 'var(--primary)' : undefined }}>{label(d)}{closed && <span className="muted" style={{ fontWeight: 400 }}> · closed</span>}</div>; })}
          <div style={{ position: 'relative', height }}>
            {hours.map((h) => <div key={h} className="muted" style={{ position: 'absolute', top: (h - top) * PX - 7, right: 6, fontSize: 11 }}>{`${((Math.floor(h / 60) + 11) % 12) + 1} ${h < 720 ? 'AM' : 'PM'}`}</div>)}
          </div>
          {days.map((d) => {
            const closed = !settings.days.includes(new Date(`${d}T00:00:00Z`).getUTCDay()) || settings.blocked_dates.includes(d);
            const items = inWeek.filter((b) => b.wall_start.slice(0, 10) === d);
            return (
              <div key={d} style={{ position: 'relative', height, borderInlineStart: '1px solid var(--border)', background: closed ? 'repeating-linear-gradient(45deg,var(--grey-bg,#f3f4f6) 0 6px,transparent 6px 12px)' : undefined }}>
                {hours.map((h) => <div key={h} style={{ position: 'absolute', left: 0, right: 0, top: (h - top) * PX, borderTop: '1px dashed var(--border)' }} />)}
                {!closed && <div style={{ position: 'absolute', left: 0, right: 0, top: y(settings.day_start), height: (mins(settings.day_end) - mins(settings.day_start)) * PX, background: 'color-mix(in srgb, var(--primary) 4%, transparent)' }} />}
                {items.map((b) => {
                  const [bg, fg] = CAL_COLOR[b.status] || CAL_COLOR.done;
                  const bs = b.wall_block_start.slice(0, 10) === d ? b.wall_block_start.slice(11, 16) : '00:00';
                  return (
                    <div key={b.id}>
                      {b.kind === 'onsite' && <div title="Travel" style={{ position: 'absolute', left: 4, right: 4, top: y(bs), height: (mins(b.wall_block_end.slice(11, 16)) - mins(bs)) * PX, borderRadius: 6, background: 'repeating-linear-gradient(45deg,#e5e7eb 0 3px,transparent 3px 6px)' }} />}
                      <button type="button" onClick={() => onOpen(b)} title={`${b.workspace}: ${b.kind_label}${b.city ? `, ${b.city}` : ''} (${b.status_label})`}
                        style={{ position: 'absolute', left: 6, right: 6, top: y(b.wall_start.slice(11, 16)), height: Math.max(22, (mins(b.wall_end.slice(11, 16)) - mins(b.wall_start.slice(11, 16))) * PX), background: bg, borderInlineStart: `3px solid ${fg}`, border: 'none', borderRadius: 6, padding: '3px 6px', textAlign: 'start', fontSize: 11.5, overflow: 'hidden', cursor: 'pointer', color: 'var(--text)' }}>
                        <b style={{ color: fg }}>{b.wall_start.slice(11, 16)}</b> {b.workspace}<div className="muted" style={{ fontSize: 11 }}>{b.kind === 'onsite' ? `Onsite${b.city ? `, ${b.city}` : ''}` : 'Online'} · {b.topic_label}</div>
                      </button>
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/** Details of a confirmed or past booking, opened from the calendar. */
function Details({ b, onClose }) {
  return (
    <Modal title={`${b.workspace}: ${b.kind_label}`} onClose={onClose} footer={<><a className="btn" href={`${B}/${b.id}/ics`}>Add to my calendar</a><button className="btn primary" onClick={onClose}>Close</button></>}>
      <div className="stack" style={{ gap: 6 }}>
        <div><b>When:</b> {b.when}</div>
        <div><b>Status:</b> <StatusBadge status={b.status} tone={TONE[b.status]} label={b.status_label} /></div>
        <div><b>Service:</b> {b.kind_label}{b.city ? `, ${b.city}` : ''} · {b.topic_label}</div>
        <div><b>Contact:</b> {b.contact_name || ''} · {b.contact_email} · +{b.contact_phone}</div>
        {b.meeting_link && <div><b>Meeting:</b> <a href={b.meeting_link} target="_blank" rel="noreferrer">{b.meeting_link}</a></div>}
        {b.trainer && <div><b>Trainer:</b> {b.trainer}</div>}
        {b.notes && <div><b>Notes:</b> {b.notes}</div>}
        {b.invoice && <div><b>Invoice:</b> {b.invoice.number} ({b.invoice.status})</div>}
      </div>
    </Modal>
  );
}

export default function BookingsPage() {
  const can = useCan();
  const [data, setData] = useState(null); const [err, setErr] = useState('');
  const [tab, setTab] = useState('calendar');
  const [view, setView] = useState(null);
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
  const rows = groups[tab] || [];
  // roles without billing access (Onboarding & Support Manager) get the sessions without amounts or payment proof from the server
  const showMoney = !data.money_hidden;
  return (
    <div>
      {showMoney ? <PageTitle title="Bookings" sub="Training, demos and support sessions clients book from their workspace. Check the payment screenshot and approve: the invoice is marked paid and the client gets an email and WhatsApp." />
        : <PageTitle title="Sessions calendar" sub="Training, demos and support sessions clients booked from their workspace. Payment checks and approvals are done by the billing team; you see who, what, when and where, and mark a session done after it is delivered." />}
      {!data.whatsapp_ready && <div className="alert info">WhatsApp confirmations go out automatically once the Botlinkd keys (Integrations) and an approved template (settings below) are set. Until then, approving opens WhatsApp with the message ready to send.</div>}
      <FilterTabs value={tab} onChange={setTab} tabs={[['calendar', 'Calendar'], ['review', 'To approve', groups.review.length], ['held', 'Waiting for payment', groups.held.length], ['upcoming', 'Confirmed', groups.upcoming.length], ['past', 'Past and closed', groups.past.length]]} />
      {tab === 'calendar' ? <WeekCalendar bookings={data.bookings} settings={data.settings} onOpen={(b) => (['held', 'review'].includes(b.status) && can('billing.manage') ? setOpen(b) : setView(b))} /> :
      <div className="card flush" style={{ marginTop: 10 }}>
        {!rows.length ? <Empty title={tab === 'review' ? 'Nothing to approve' : 'No bookings here'} /> :
          <div className="table-wrap"><table className="t"><thead><tr><th>When</th><th>Workspace</th><th>Service</th>{showMoney && <th>Amount</th>}<th>Status</th><th /></tr></thead>
            <tbody>{rows.map((b) => <Row key={b.id} b={b} can={can} onOpen={setOpen} reload={load} showMoney={showMoney} />)}</tbody></table></div>}
      </div>}
      <div className="stack" style={{ gap: 12, marginTop: 16 }}>
        {can('billing.configure') && <SettingsCard key={JSON.stringify(data.settings)} s={{ ...data.settings, currency: data.currency }} reload={load} />}
        {can('billing.manage') && <Workspaces list={data.workspaces} cities={Object.keys(data.settings.cities)} reload={load} />}
      </div>
      {open && <Decide b={open} settings={data.settings} onClose={() => setOpen(null)} reload={load} />}
      {view && <Details b={view} onClose={() => setView(null)} />}
    </div>
  );
}
