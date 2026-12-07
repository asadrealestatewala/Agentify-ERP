// Free times for a session with the Agentify team (online or onsite), as a month calendar: days with free times are highlighted, pick one
// and its times appear underneath. Only times nobody else holds are listed, so a booking never clashes.
// Used on Book training and on the Ask "Book training" card. `value` is the chosen start (UTC ISO), `except` a booking being moved.
import { useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';

const hm12 = (hm) => { const [h, m] = hm.split(':').map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };
const addDays = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const monthName = (ym) => new Date(`${ym}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const nextMonth = (ym, n) => { const [y, m] = ym.split('-').map(Number); const d = new Date(Date.UTC(y, m - 1 + n, 1)); return d.toISOString().slice(0, 7); };
const longDay = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
const WEEK = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];

export default function SlotPicker({ kind, value, onChange, except = null, compact = false }) {
  const [month, setMonth] = useState(null); // 'YYYY-MM' shown; null = the month of the first free day
  const [byDay, setByDay] = useState({}); // date -> slots (merged across loads)
  const [range, setRange] = useState(null); // { first, last } bookable dates
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');
  const [day, setDay] = useState(null);
  const [meta, setMeta] = useState(null);

  // load 31 days from a date; the server caps at its booking window
  const load = (from) => {
    setLoading(true); setErr('');
    return api.get('/api/billing/bookings/slots', { kind, days: 31, ...(from ? { from } : {}), ...(except ? { except } : {}) })
      .then((d) => {
        setMeta({ timezone: d.timezone, minutes: d.minutes });
        setByDay((cur) => ({ ...cur, ...Object.fromEntries(d.days.map((x) => [x.date, x.slots])) }));
        setRange((cur) => ({ first: cur?.first && cur.first < d.days[0]?.date ? cur.first : d.days[0]?.date, last: d.next_from ? null : d.days[d.days.length - 1]?.date, more: d.next_from }));
        return d;
      })
      .catch((e) => setErr(e.message)).finally(() => setLoading(false));
  };
  useEffect(() => {
    if (!kind) return;
    setByDay({}); setRange(null); setDay(null); setMonth(null);
    load(null).then((d) => {
      const first = d?.days.find((x) => x.slots.length);
      if (first) { setMonth(first.date.slice(0, 7)); setDay(first.date); } else if (d?.days[0]) setMonth(d.days[0].date.slice(0, 7));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, except]);
  // moving to a month we have not loaded yet loads it
  useEffect(() => {
    if (!month || !range?.more) return;
    const lastLoaded = Object.keys(byDay).sort().pop();
    if (lastLoaded && lastLoaded < `${month}-31`) load(range.more);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [month, range?.more]);

  const cells = useMemo(() => {
    if (!month) return [];
    const first = `${month}-01`;
    const lead = (new Date(`${first}T00:00:00Z`).getUTCDay() + 6) % 7;
    const out = Array.from({ length: lead }, () => null);
    for (let d = first; d.startsWith(month); d = addDays(d, 1)) out.push(d);
    return out;
  }, [month]);

  if (!kind) return <div className="muted">Choose the kind of session first.</div>;
  if (err) return <div className="alert err">{err}</div>;
  if (!month) return <div className="muted">Loading free times…</div>;
  const slots = day ? byDay[day] || [] : [];
  const firstMonth = range?.first?.slice(0, 7);
  const canNext = range?.more || Object.keys(byDay).some((d) => d > `${month}-31`);
  const size = compact ? 30 : 40;
  return (
    <div className="stack" style={{ gap: 10 }} data-tour="booking-slots">
      <div style={{ maxWidth: compact ? 260 : 340 }}>
        <div className="row between" style={{ marginBottom: 6 }}>
          <button type="button" className="btn sm ghost" aria-label="Previous month" disabled={!firstMonth || month <= firstMonth} onClick={() => setMonth(nextMonth(month, -1))}>‹</button>
          <b>{monthName(month)}</b>
          <button type="button" className="btn sm ghost" aria-label="Next month" disabled={!canNext} onClick={() => setMonth(nextMonth(month, 1))}>›</button>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: `repeat(7, ${size}px)`, gap: 4, justifyContent: 'space-between' }} role="grid" aria-label="Choose a day">
          {WEEK.map((w) => <div key={w} className="muted" style={{ textAlign: 'center', fontSize: 11 }}>{w}</div>)}
          {cells.map((d, i) => {
            if (!d) return <div key={`x${i}`} />;
            const free = (byDay[d] || []).length > 0;
            const on = d === day;
            return (
              <button key={d} type="button" disabled={!free} aria-pressed={on} aria-label={`${longDay(d)}${free ? `, ${byDay[d].length} free times` : ', no free times'}`} onClick={() => setDay(d)}
                style={{ width: size, height: size, borderRadius: '50%', border: 'none', fontSize: compact ? 12 : 13.5, fontWeight: free ? 700 : 400, cursor: free ? 'pointer' : 'default',
                  background: on ? 'var(--primary)' : free ? 'var(--primary-l, #e7f3f0)' : 'transparent', color: on ? '#fff' : free ? 'var(--primary)' : 'var(--muted, #9aa5a3)' }}>
                {Number(d.slice(8, 10))}
              </button>
            );
          })}
        </div>
        {loading && <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>Loading…</div>}
      </div>
      {day && <div>
        <div style={{ fontWeight: 600, marginBottom: 6 }}>{longDay(day)}</div>
        {!slots.length ? <div className="muted">No free times on this day.</div> :
          <div className="row wrap" style={{ gap: 6 }} role="group" aria-label="Time">
            {slots.map((s) => <button key={s.start} type="button" className={`chip ${s.start === value ? 'active' : ''}`} aria-pressed={s.start === value} onClick={() => onChange(s.start)}>{hm12(s.time)}</button>)}
          </div>}
      </div>}
      {meta && <div className="muted" style={{ fontSize: compact ? 11 : 12 }}>Pakistan time · {meta.minutes} minutes{kind === 'onsite' ? ' at your office' : ' online'}. Highlighted days have free times.</div>}
    </div>
  );
}
