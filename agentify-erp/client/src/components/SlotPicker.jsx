// Free times for a session with the Agentify team (online or onsite). Only times nobody else holds are listed, so a booking never clashes.
// Used on Book training and on the Ask "Book training" card. `value` is the chosen start (UTC ISO), `except` a booking being moved.
import { useEffect, useState } from 'react';
import { api } from '../api.js';

const label = (d) => { const x = new Date(`${d}T00:00:00Z`); return x.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }); };
const hm12 = (hm) => { const [h, m] = hm.split(':').map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };

export default function SlotPicker({ kind, value, onChange, except = null, compact = false }) {
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [from, setFrom] = useState(null);
  const [day, setDay] = useState(null);
  useEffect(() => {
    if (!kind) return;
    let live = true;
    setErr('');
    api.get('/api/billing/bookings/slots', { kind, days: 14, ...(from ? { from } : {}), ...(except ? { except } : {}) })
      .then((d) => { if (!live) return; setData(d); const first = d.days.find((x) => x.slots.length); setDay((cur) => (cur && d.days.some((x) => x.date === cur && x.slots.length) ? cur : first?.date || null)); })
      .catch((e) => live && setErr(e.message));
    return () => { live = false; };
  }, [kind, from, except]);
  if (!kind) return <div className="muted">Choose the kind of session first.</div>;
  if (err) return <div className="alert err">{err}</div>;
  if (!data) return <div className="muted">Loading free times…</div>;
  const open = data.days.filter((d) => d.slots.length);
  const cur = data.days.find((d) => d.date === day);
  return (
    <div className="stack" style={{ gap: 8 }} data-tour="booking-slots">
      {!open.length && <div className="muted">No free times in these two weeks. {data.next_from && <button type="button" className="btn sm" onClick={() => setFrom(data.next_from)}>Show the next two weeks</button>}</div>}
      {!!open.length && <>
        <div className="row wrap" style={{ gap: 6 }} role="group" aria-label="Day">
          {open.map((d) => <button key={d.date} type="button" className={`chip ${d.date === day ? 'active' : ''}`} onClick={() => setDay(d.date)}>{label(d.date)}</button>)}
        </div>
        {cur && <div className="row wrap" style={{ gap: 6 }} role="group" aria-label="Time">
          {cur.slots.map((s) => <button key={s.start} type="button" className={`chip ${s.start === value ? 'active' : ''}`} aria-pressed={s.start === value} onClick={() => onChange(s.start)}>{hm12(s.time)}</button>)}
        </div>}
        <div className="muted" style={{ fontSize: compact ? 11 : 12 }}>Times are Pakistan time ({data.timezone}), {data.minutes} minutes{kind === 'onsite' ? ' at your office' : ' online'}.
          {data.next_from && <> <button type="button" className="btn sm ghost" onClick={() => setFrom(data.next_from)}>Later dates</button></>}
          {from && <> <button type="button" className="btn sm ghost" onClick={() => setFrom(null)}>Back to the first dates</button></>}</div>
      </>}
    </div>
  );
}
