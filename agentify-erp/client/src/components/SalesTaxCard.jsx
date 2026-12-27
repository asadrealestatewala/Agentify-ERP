// Sales tax the workspace charges on its commission (Canada: GST/HST, QST in Quebec). Shown on Settings > Payment methods
// for countries whose region pack has a sales tax table. Off until the workspace enters its registration number.
import { useEffect, useState } from 'react';
import { Card, Field, Toggle } from './ui.jsx';
import { api } from '../api.js';
import { useAuth, useToast } from '../context.jsx';
import { money } from '../format.js';

const pct = (bp) => Number((bp / 100).toFixed(3));

export default function SalesTaxCard() {
  const toast = useToast();
  const { can } = useAuth();
  const canEdit = can('settings', 'edit');
  const [t, setT] = useState(null);
  const [f, setF] = useState(null);
  const [collected, setCollected] = useState(null);
  const [busy, setBusy] = useState(false);
  const load = () => api.get('/api/region/sales-tax').then((d) => {
    setT(d);
    setF({ enabled: d.enabled, registration_no: d.registration_no, use_own_rates: d.own, own_rates: d.components.map((c) => ({ name: c.name, pct: String(pct(c.rate_bp)) })) });
  }).catch(() => setT(null));
  useEffect(() => { load(); if (can('accounting', 'view')) api.get('/api/region/sales-tax/collected').then(setCollected).catch(() => {}); /* eslint-disable-next-line */ }, []);
  if (!t || !t.available || !f) return null;
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const save = async () => {
    setBusy(true);
    try {
      await api.put('/api/region/sales-tax', { enabled: f.enabled, registration_no: f.registration_no, use_own_rates: f.use_own_rates,
        own_rates: f.own_rates.map((r) => ({ name: r.name, rate_bp: Math.round(Number(r.pct) * 1000) / 10 })) });
      toast('Sales tax saved', 'ok'); load();
    } catch (e) { toast(e.message, 'err'); } finally { setBusy(false); }
  };
  const rate = t.components.length ? t.components.map((c) => `${c.name} ${pct(c.rate_bp)}%`).join(' + ') : 'no rate known for your province';
  return (
    <div data-tour="sales-tax-card"><Card title={`Sales tax (${t.label})`}>
      <p className="muted" style={{ marginTop: 0 }}>
        {t.applies_to || 'Your own services'}: {rate}{t.province ? ` for ${t.province}` : ''}{t.own ? ' (your own rates)' : ''}. When this is on, the tax is added when you close a deal and is held in the books as tax payable, not income. Switch it on once you are registered.
      </p>
      {t.note && <p className="muted">{t.note}</p>}
      <div className="form-grid">
        <Field label="Charge sales tax"><Toggle value={f.enabled} onChange={(v) => set('enabled', v)} label={f.enabled ? 'On' : 'Off'} /></Field>
        <Field label={t.registration_label} hint={t.registration_example ? `For example ${t.registration_example}` : undefined}>
          <input className="input" disabled={!canEdit} value={f.registration_no} onChange={(e) => set('registration_no', e.target.value)} />
        </Field>
        <Field label="Rates"><Toggle value={f.use_own_rates} onChange={(v) => set('use_own_rates', v)} label={f.use_own_rates ? 'Use my own rates' : 'Use the rates for my province'} /></Field>
      </div>
      {f.use_own_rates && (
        <div className="stack" style={{ marginTop: 8 }}>
          {f.own_rates.map((r, i) => (
            <div className="row" key={i} style={{ gap: 8 }}>
              <input className="input" style={{ maxWidth: 140 }} placeholder="Name (HST)" value={r.name} onChange={(e) => set('own_rates', f.own_rates.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
              <input className="input" style={{ maxWidth: 110 }} type="number" step="0.001" min="0" placeholder="%" value={r.pct} onChange={(e) => set('own_rates', f.own_rates.map((x, j) => (j === i ? { ...x, pct: e.target.value } : x)))} />
              <span className="muted">%</span>
              <button type="button" className="btn sm" onClick={() => set('own_rates', f.own_rates.filter((_, j) => j !== i))}>Remove</button>
            </div>
          ))}
          {f.own_rates.length < 3 && <div><button type="button" className="btn sm" onClick={() => set('own_rates', [...f.own_rates, { name: '', pct: '' }])}>Add a rate</button></div>}
        </div>
      )}
      {canEdit && <div style={{ marginTop: 10 }}><button className="btn primary sm" disabled={busy} onClick={save}>Save sales tax</button></div>}
      {collected && collected.total !== 0 && (
        <p className="muted" style={{ marginBottom: 0 }}>Collected from {collected.from} to {collected.to}: <b>{money(collected.total)}</b>{collected.months.length > 1 ? ` (${collected.months.map((m) => `${m.month}: ${money(m.amount)}`).join(', ')})` : ''}. Pay it to the tax authority when you file your return.</p>
      )}
    </Card></div>
  );
}
