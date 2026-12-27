import { useState } from 'react';
import { Card, Empty, Field, KV, Loading, Modal, StatusBadge, Tabs } from '../components/ui.jsx';
import { OnlinePayBanner, PayTo } from '../components/PayNow.jsx';
import { api, download } from '../api.js';
import { useFetch, useToast } from '../context.jsx';
import { date, money, payMethods, payMethodLabel, isWallet, bankExample, ONLINE_METHODS } from '../format.js';

/** The tenant's rent: what is due, the full statement, payments with their status and receipts, and Pay rent. */
const STATE = { overdue: ['red', 'Overdue'], due: ['amber', 'Due soon'], upcoming: ['grey', 'Upcoming'], in_process: ['blue', 'In process'], verifying: ['purple', 'Under verification'] };
const PAY = { pending: ['blue', 'In process'], verifying: ['purple', 'Under verification'], approved: ['green', 'Paid'], rejected: ['red', 'Declined'] };
const FREQ = { monthly: 'monthly', quarterly: 'every 3 months', half_yearly: 'every 6 months', yearly: 'yearly' };
const PORTAL_ORDER = ['Interac e-Transfer', 'Bank Transfer', 'Easypaisa', 'JazzCash', 'Online Transfer', 'Cheque', 'Cash'];
const methodsList = () => PORTAL_ORDER.filter((m) => payMethods().includes(m)).map((m) => [m, payMethodLabel(m, { office: true })]);
const ONLINE = ONLINE_METHODS;

export default function PortalRent() {
  const toast = useToast();
  const [k, setK] = useState(0);
  const { data, error } = useFetch('/api/portal/rent', { k }, [k]);
  const [pay, setPay] = useState(null);
  const [tab, setTab] = useState('due');
  if (error) return <div className="alert err">{error}</div>;
  if (!data) return <Loading />;
  if (!data.leases.length) return <Empty icon="home" title="No rental yet" hint="When your agency adds your lease, your rent appears here." />;
  return (
    <div className="stack">
      <h2 style={{ fontSize: 20 }}>My rent</h2>
      <OnlinePayBanner onPaid={() => setK(k + 1)} />
      {data.leases.map((l) => (
        <Card key={l.id} title={`${l.title} · ${l.lease_no}`} actions={l.status === 'active' && l.charges.some((c) => ['overdue', 'due', 'upcoming'].includes(c.state)) && <button className="btn primary" onClick={() => setPay(l)}>Pay rent</button>}>
          <div className="grid g4" style={{ marginBottom: 12 }}>
            <div className="card stat"><span className="label">Rent</span><span className="value">{money(l.rent)}</span><span className="sub-v">{FREQ[l.frequency]}</span></div>
            <div className="card stat"><span className="label">Overdue</span><span className={`value ${l.overdue ? 'neg' : ''}`}>{money(l.overdue)}</span></div>
            <div className="card stat"><span className="label">Due now</span><span className="value">{money(l.due_now)}</span>{l.next_due && <span className="sub-v">next {date(l.next_due)}</span>}</div>
            <div className="card stat"><span className="label">Paid in advance</span><span className="value pos">{money(l.credit)}</span></div>
          </div>
          <Tabs value={tab} onChange={setTab} tabs={[{ key: 'due', label: 'To pay', count: l.charges.length }, { key: 'ledger', label: 'Statement' }, { key: 'paid', label: 'Payments & receipts' }]} />
          {tab === 'due' && (!l.charges.length ? <Empty icon="check" title="You are all paid up" /> : (
            <table className="t"><thead><tr><th>Due date</th><th>For</th><th className="num">Amount</th><th>Status</th></tr></thead>
              <tbody>{l.charges.map((c) => <tr key={c.id} style={c.state === 'overdue' ? { background: 'var(--red-bg)' } : undefined}><td>{date(c.due_date)}<div className="cell-sub">{c.days < 0 ? `${-c.days} day(s) late` : c.days === 0 ? 'today' : `in ${c.days} day(s)`}</div></td><td>{c.label}</td><td className="num mono">{money(c.remaining)}</td>
                <td><StatusBadge status={c.state} tone={STATE[c.state]?.[0]} label={STATE[c.state]?.[1]} /></td></tr>)}</tbody></table>))}
          {tab === 'ledger' && (!l.ledger.length ? <Empty title="Nothing yet" /> : (
            <table className="t"><thead><tr><th>Date</th><th>Description</th><th>Receipt</th><th className="num">Charged</th><th className="num">Paid</th><th className="num">Balance</th></tr></thead>
              <tbody>{l.ledger.map((r) => <tr key={`${r.type}${r.id}`}><td>{date(r.date)}</td><td>{r.description}</td><td>{r.ref}</td><td className="num mono">{r.debit ? money(r.debit) : ''}</td><td className="num mono">{r.credit ? money(r.credit) : ''}</td><td className="num mono">{money(r.balance)}</td></tr>)}</tbody></table>))}
          {tab === 'paid' && (() => { const rows = data.payments.filter((p) => p.lease_id === l.id); return !rows.length ? <Empty title="No payments yet" /> : (
            <table className="t"><thead><tr><th>Reference</th><th>Paid</th><th>Method</th><th className="num">Amount</th><th>Status</th><th /></tr></thead>
              <tbody>{rows.map((p) => <tr key={p.id}><td>{p.ref}</td><td>{date(p.paid_date)}</td><td>{p.method}{p.txn_id && <div className="cell-sub">{p.txn_id}</div>}</td><td className="num mono">{money(p.received_amount ?? p.amount)}</td>
                <td><StatusBadge status={p.status} tone={PAY[p.status]?.[0]} label={PAY[p.status]?.[1]} />{p.reject_reason && <div className="cell-sub">{p.reject_reason}</div>}</td>
                <td className="right">{p.receipt_no && <button className="btn sm" onClick={() => download(`/api/portal/rent/receipts/${p.id}/pdf`, {}, `rent-receipt-${p.receipt_no}.pdf`).catch((e) => toast(e.message, 'err'))}>Receipt {p.receipt_no}</button>}</td></tr>)}</tbody></table>); })()}
          <div style={{ marginTop: 10 }}><KV items={[['Lease', `${date(l.start_date)}${l.end_date ? ` to ${date(l.end_date)}` : ''}`], ['Security deposit', money(l.deposit)], ['Late fee', l.late_fee ? `${money(l.late_fee)} if rent is more than ${l.grace_days} day(s) late` : null]].filter((x) => x[1])} /></div>
        </Card>
      ))}
      {pay && <PayRent lease={pay} gateways={data.gateways} onClose={() => setPay(null)} onDone={() => setK(k + 1)} />}
    </div>
  );
}

function PayRent({ lease, gateways, onClose, onDone }) {
  const toast = useToast();
  const rows = lease.charges.filter((c) => ['overdue', 'due', 'upcoming'].includes(c.state));
  const [sel, setSel] = useState(() => { const now = rows.filter((c) => c.state !== 'upcoming').map((c) => c.id); return now.length ? now : rows.slice(0, 1).map((c) => c.id); });
  const total = rows.filter((c) => sel.includes(c.id)).reduce((a, c) => a + c.remaining, 0);
  const [f, setF] = useState({ amount: '', method: 'Bank Transfer', txn_id: '', bank: '', cheque_no: '', paid_date: new Date().toLocaleDateString('en-CA'), note: '' });
  const [slip, setSlip] = useState(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const online = ONLINE.includes(f.method);
  const payOnline = async (g) => {
    setBusy(true);
    try { const r = await api.post('/api/portal/rent/pay-online', { provider: g.id, lease_id: lease.id, charge_ids: sel }); window.location.assign(r.url); } catch (e) { toast(e.message, 'err'); setBusy(false); }
  };
  const submit = async () => {
    setBusy(true);
    try {
      const fd = new FormData();
      Object.entries({ ...f, amount: f.amount || total, lease_id: lease.id, charge_ids: sel.join(',') }).forEach(([k, v]) => v !== '' && v !== 0 && fd.append(k, v));
      if (!f.bank && isWallet(f.method)) fd.set('bank', f.method);
      if (slip) fd.append('slip', slip);
      const r = await api.upload('/api/portal/rent/payments', fd);
      setDone(r); onDone?.();
    } catch (e) { toast(e.message, 'err'); } finally { setBusy(false); }
  };
  if (done) {
    return (
      <Modal title="Payment reported" size="sm" onClose={onClose} footer={<button className="btn primary" onClick={onClose}>Done</button>}>
        <div className="stack"><div className="alert ok">Reference <b>{done.ref}</b> · status <b>In process</b></div>
          <p style={{ margin: 0 }}>We will check it with the bank or wallet. The status moves to <b>Under verification</b> and then <b>Paid</b>, and your receipt appears under Payments &amp; receipts. You will get a notification at each step.</p></div>
      </Modal>
    );
  }
  return (
    <Modal title="Pay rent" size="lg" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy || !sel.length} onClick={submit}>{busy ? 'Sending…' : 'I have paid — report my payment'}</button></>}>
      <div className="stack">
        <div>
          <div className="section-title" style={{ marginTop: 0 }}>1. What are you paying?</div>
          <table className="t"><tbody>{rows.map((c) => (
            <tr key={c.id} style={{ cursor: 'pointer' }} onClick={() => setSel(sel.includes(c.id) ? sel.filter((x) => x !== c.id) : [...sel, c.id])}>
              <td style={{ width: 28 }}><input type="checkbox" readOnly checked={sel.includes(c.id)} aria-label={c.label} /></td><td>{c.label}<div className="cell-sub">due {date(c.due_date)}</div></td>
              <td><StatusBadge status={c.state} tone={STATE[c.state]?.[0]} label={STATE[c.state]?.[1]} /></td><td className="num mono">{money(c.remaining)}</td></tr>))}</tbody></table>
          <div className="row between" style={{ marginTop: 6 }}><span className="muted">Total</span><b className="mono">{money(total)}</b></div>
        </div>
        {gateways?.length > 0 && <div>
          <div className="section-title">Pay online now</div>
          <div className="row wrap" style={{ gap: 8 }}>{gateways.map((g) => <button key={g.id} className="btn success" disabled={busy || !sel.length} onClick={() => payOnline(g)}>Pay {money(total)} with {g.label}{g.test_mode ? ' (test)' : ''}</button>)}</div>
          <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>Confirmed automatically, no proof needed. Or pay by bank / wallet below.</div>
        </div>}
        <div>
          <div className="section-title">{gateways?.length ? 'Or pay by bank / wallet and report it' : '2. Pay by bank or wallet'}</div>
          <Field label="How did you pay?"><select className="input" value={f.method} onChange={set('method')}>{methodsList().map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
          <PayTo method={f.method} />
        </div>
        <div className="form-grid">
          <Field label="Amount paid" hint={`Leave empty for ${money(total)}`}><input className="input" type="number" min="1" value={f.amount} onChange={set('amount')} placeholder={String(total)} /></Field>
          <Field label="Date paid"><input className="input" type="date" value={f.paid_date} max={new Date().toLocaleDateString('en-CA')} onChange={set('paid_date')} /></Field>
          {online && <Field label="Transaction ID" required><input className="input" value={f.txn_id} onChange={set('txn_id')} /></Field>}
          {(online || f.method === 'Cheque') && <Field label="Bank / wallet you paid from" required={!isWallet(f.method)}><input className="input" value={f.bank} onChange={set('bank')} placeholder={isWallet(f.method) ? f.method : bankExample()} /></Field>}
          {f.method === 'Cheque' && <Field label="Cheque no." required><input className="input" value={f.cheque_no} onChange={set('cheque_no')} /></Field>}
          <Field label="Proof (slip or screenshot)" className="full"><input type="file" accept="image/*,.pdf" onChange={(e) => setSlip(e.target.files?.[0] || null)} /></Field>
          <Field label="Note (optional)" className="full"><input className="input" value={f.note} onChange={set('note')} /></Field>
        </div>
      </div>
    </Modal>
  );
}
