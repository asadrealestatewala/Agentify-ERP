import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import { BackLink, Card, CurrencyInput, Empty, Field, Loading, Modal, PageHead, Select, StatusBadge } from '../components/ui.jsx';
import { api, download } from '../api.js';
import { useAuth, useFetch, useLookups, useToast } from '../context.jsx';
import { date, money, todayPK, getRegion } from '../format.js';
import { PaymentFields, emptyPayment } from './Receipts.jsx';
import CustomerPicker from '../components/CustomerPicker.jsx';
import PropertyPicker from '../components/PropertyPicker.jsx';
import AgreementPanel from '../components/AgreementPanel.jsx';
import { DocumentsPanel } from '../components/Uploaders.jsx';

/* Brokerage deals (v1.171): token (refundable) -> bayana (token included) -> close sale -> pay the seller. Server: services/deals.js */

/** This country's words for the token and bayana (Pakistan: unchanged). */
const W = (t) => getRegion().dealText(t);
const STAGE = { token: { label: 'Token', tone: 'amber' }, bayana: { label: 'Bayana', tone: 'blue' }, closed: { label: 'Sale closed', tone: 'green' }, cancelled: { label: 'Cancelled', tone: 'red' } };
const daysTo = (d) => Math.round((Date.parse(d) - Date.parse(todayPK())) / 864e5);
/** The balance / transfer deadline as a coloured pill: red once passed, amber within 7 days. */
const DeadlinePill = ({ d }) => {
  if (!d.balance_due_date) return <span className="muted">—</span>;
  const open = ['token', 'bayana'].includes(d.status);
  if (!open && d.status !== 'closed') return <span className="muted">{date(d.balance_due_date)}</span>;
  const n = daysTo(d.balance_due_date);
  const tone = !open ? '' : n < 0 ? 'red' : n <= 7 ? 'amber' : 'grey';
  return <span className={`pill ${tone}`} title={n < 0 ? `${-n} days overdue` : `${n} days left`}>{date(d.balance_due_date)}{open ? (n < 0 ? ` · ${-n}d late` : ` · ${n}d`) : ''}</span>;
};
const DEAL_DOCS = ['Agreement to sell (signed)', 'E-stamp paper', 'Seller title documents', 'Seller CNIC', 'Buyer CNIC', 'Transfer letter', 'Payment proof', 'Other'];
const StagePill = ({ s }) => <span className={`pill ${STAGE[s]?.tone || ''}`}>{W(STAGE[s]?.label || s)}</span>;
const Box = ({ l, v, tone, hint }) => <div className="sum-box"><div className="l">{l}</div><div className={`v ${tone || ''}`}>{v}</div>{hint && <div className="muted" style={{ fontSize: 12 }}>{hint}</div>}</div>;

export function DealList() {
  const { can } = useAuth();
  const nav = useNavigate();
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const { data, error } = useFetch(`/api/deals?status=${status}&q=${encodeURIComponent(q)}`);
  return (
    <div>
      <PageHead title={W('Token & bayana')} sub={W('Deals where you are the middleman: the token and bayana are held for the client, and only your commission is income')}>
        {(can('crm', 'edit') || can('payments', 'create')) && <Link className="btn primary" to="/sales/deals/new" data-tour="deal-new"><Icon name="plus" size={14} />{W('Receive token')}</Link>}
      </PageHead>
      <Card flush>
        <div className="toolbar">
          <input className="input" style={{ maxWidth: 280 }} placeholder="Search deal, buyer, seller, property…" value={q} onChange={(e) => setQ(e.target.value)} />
          <div style={{ width: 170 }}><Select value={status} onChange={setStatus} placeholder="Open and closed" options={[{ value: 'token', label: W('Token') }, { value: 'bayana', label: W('Bayana') }, { value: 'closed', label: 'Sale closed' }, { value: 'cancelled', label: 'Cancelled' }, { value: 'all', label: 'All' }]} /></div>
        </div>
        {error && <div className="alert err">{error}</div>}
        {!data ? <Loading /> : !data.rows.length ? <Empty title="No deals yet" hint={W('Record a token when a client reserves a property. It stays refundable until the bayana is confirmed.')} /> : (
          <div className="table-wrap"><table className="t" data-tour="deal-list"><thead><tr><th>Deal</th><th>Property</th><th>Buyer</th><th>Seller</th><th className="num">{W('Token')}</th><th className="num">{W('Bayana (incl. token)')}</th><th className="num">Sale price</th><th className="num">Received</th><th className="num">Owed to seller</th><th>Deadline</th><th>Stage</th></tr></thead>
            <tbody>{data.rows.map((d) => <tr key={d.id} className="click" onClick={() => nav(`/sales/deals/${d.id}`)}>
              <td>{d.deal_no}</td><td>{d.property_title}</td><td>{d.customer_name}</td><td>{d.seller_name || <span className="muted">not set</span>}</td>
              <td className="num mono">{money(d.token)}</td><td className="num mono">{d.bayana ? money(d.bayana) : '—'}</td><td className="num mono">{money(d.sale_price)}</td>
              <td className="num mono">{money(d.received)}</td><td className="num mono">{d.seller_balance ? money(d.seller_balance) : '—'}</td><td><DeadlinePill d={d} /></td><td><StagePill s={d.status} /></td></tr>)}</tbody></table></div>
        )}
      </Card>
    </div>
  );
}

export function DealForm() {
  const [sp] = useSearchParams();
  const nav = useNavigate();
  const toast = useToast();
  const { treasury } = useLookups();
  const [f, setF] = useState({ contact_id: Number(sp.get('contact')) || '', property_id: Number(sp.get('property')) || '', seller_contact_id: '', stage: 'token', agreed_price: '', token_until: '', deal_notes: '' });
  const [p, setP] = useState({ ...emptyPayment, payment_type: 'Other' });
  const [busy, setBusy] = useState(false);
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const setPay = (k, v) => setP((x) => ({ ...x, [k]: v }));
  const save = async () => {
    setBusy(true);
    try { const d = await api.post('/api/deals', { ...f, ...p }); toast(W(`${d.deal_no}: ${f.stage === 'token' ? 'token' : 'bayana'} recorded, property reserved`), 'ok'); nav(`/sales/deals/${d.id}`); }
    catch (e) { toast(e.message, 'err'); } finally { setBusy(false); }
  };
  return (
    <div>
      <BackLink to="/sales/deals">{W('Token & bayana')}</BackLink>
      <PageHead title={W('Receive token')} sub="The money is held for the client and stays refundable. It is not income." />
      <Card>
        <div className="form-grid">
          <Field label="Buyer (client)" required><CustomerPicker value={f.contact_id} onChange={(v) => set('contact_id', v)} /></Field>
          <Field label="Property" required hint="Available, or already reserved for this client"><PropertyPicker value={f.property_id} statuses={['available', 'featured', 'reserved']} onChange={(v, prop) => { set('property_id', v); if (prop && !f.agreed_price) set('agreed_price', prop.total_price || ''); }} /></Field>
          <Field label="Seller (owner)" hint="Can be added later, needed before the sale closes"><CustomerPicker value={f.seller_contact_id} onChange={(v) => set('seller_contact_id', v)} placeholder="Type the owner's name or phone…" /></Field>
          <Field label="Stage"><Select allowEmpty={false} value={f.stage} onChange={(v) => set('stage', v)} options={[{ value: 'token', label: W('Token (refundable, deal not yet confirmed)') }, { value: 'bayana', label: W('Bayana (deal confirmed)') }]} /></Field>
          <Field label="Agreed price"><CurrencyInput value={f.agreed_price} onChange={(v) => set('agreed_price', v)} /></Field>
          {f.stage === 'token' && <Field label={W('Token valid until')}><input className="input" type="date" value={f.token_until} onChange={(e) => set('token_until', e.target.value)} /></Field>}
          <Field label={W(f.stage === 'token' ? 'Token amount' : 'Bayana amount')} required><CurrencyInput value={p.amount} onChange={(v) => setPay('amount', v)} /></Field>
          <Field label="Date"><input className="input" type="date" value={p.date} onChange={(e) => setPay('date', e.target.value)} /></Field>
        </div>
        <PaymentFields p={p} set={setPay} treasury={treasury} hideAmount />
        <Field label="Notes"><textarea className="input" rows={2} value={f.deal_notes} onChange={(e) => set('deal_notes', e.target.value)} /></Field>
        <div className="row" style={{ justifyContent: 'flex-end', marginTop: 12 }}><button className="btn primary" disabled={busy || !f.contact_id || !f.property_id || !p.amount} onClick={save}>{W(f.stage === 'token' ? 'Record token' : 'Record bayana')}</button></div>
      </Card>
    </div>
  );
}

/** Small modal with the money fields (method, account, references). */
function MoneyModal({ title, label = 'Amount', okLabel, onClose, onSave, extra, noAccount, max }) {
  const { treasury } = useLookups();
  const [p, setP] = useState({ ...emptyPayment, payment_type: 'Other', amount: max || '' });
  const [x, setX] = useState({});
  const [busy, setBusy] = useState(false);
  const setPay = (k, v) => setP((o) => ({ ...o, [k]: v }));
  return (
    <Modal title={title} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Close</button><button className="btn primary" disabled={busy} onClick={async () => { setBusy(true); try { await onSave({ ...p, ...x }); } finally { setBusy(false); } }}>{okLabel}</button></>}>
      <div className="form-grid">
        {extra && extra(x, (k, v) => setX((o) => ({ ...o, [k]: v })))}
        <Field label={label} required hint={max ? `Up to ${money(max)}` : undefined}><CurrencyInput value={p.amount} onChange={(v) => setPay('amount', v)} /></Field>
        <Field label="Date"><input className="input" type="date" value={p.date} onChange={(e) => setPay('date', e.target.value)} /></Field>
      </div>
      {noAccount ? <Field label="Reference"><input className="input" value={p.reference_no} onChange={(e) => setPay('reference_no', e.target.value)} /></Field> : <PaymentFields p={p} set={setPay} treasury={treasury} hideAmount />}
      <Field label="Notes"><input className="input" value={p.notes} onChange={(e) => setPay('notes', e.target.value)} /></Field>
    </Modal>
  );
}

function CloseModal({ d, types, onClose, onDone }) {
  const toast = useToast();
  const [f, setF] = useState({ sale_date: todayPK(), property_value: d.agreed_price || '', commission_buyer: '', commission_seller: '', balance_due: d.balance_due_date || '', num_installments: 1, notes: '', seller_contact_id: d.seller_contact_id || '' });
  const [charges, setCharges] = useState(types.map((t) => ({ type: t.key, label: t.label, amount: '', keep: t.keep })));
  const [pv, setPv] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const body = { ...f, charges: charges.filter((c) => Number(c.amount) > 0) };
  useEffect(() => {
    if (!f.property_value) { setPv(null); return undefined; }
    const t = setTimeout(() => api.post('/api/deals/close-preview', body).then(setPv).catch(() => setPv(null)), 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line
  }, [JSON.stringify(body)]);
  const held = d.figures.held;
  const balance = pv ? pv.gross_payable - held : 0;
  return (
    <Modal size="lg" title="Close sale" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Back</button>
      <button className="btn primary" data-tour="deal-close-save" disabled={busy || !pv} onClick={async () => { setBusy(true); try { await onDone(body); } catch (e) { toast(e.message, 'err'); } finally { setBusy(false); } }}>Close sale</button></>}>
      <div className="form-grid">
        {!d.seller_contact_id && <Field label="Seller (owner)" required><CustomerPicker value={f.seller_contact_id} onChange={(v) => set('seller_contact_id', v)} /></Field>}
        <Field label="Total value of property" required><CurrencyInput value={f.property_value} onChange={(v) => set('property_value', v)} /></Field>
        <Field label="Agent commission from buyer" hint="Added on top of the property value"><CurrencyInput value={f.commission_buyer} onChange={(v) => set('commission_buyer', v)} /></Field>
        <Field label="Agent commission from seller" hint="Taken out of the seller's share"><CurrencyInput value={f.commission_seller} onChange={(v) => set('commission_seller', v)} /></Field>
        <Field label="Sale date"><input className="input" type="date" value={f.sale_date} onChange={(e) => set('sale_date', e.target.value)} /></Field>
      </div>
      <div className="muted" style={{ margin: '12px 0 6px' }}><b>Other charges</b> (fill in only the ones that apply)</div>
      <table className="t"><thead><tr><th>Charge</th><th className="num">Amount</th><th>Who keeps it</th></tr></thead>
        <tbody>{charges.map((c, i) => <tr key={c.type}><td>{c.type === 'other' ? <input className="input" value={c.label} onChange={(e) => setCharges((l) => l.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} /> : c.label}</td>
          <td style={{ width: 180 }}><CurrencyInput value={c.amount} onChange={(v) => setCharges((l) => l.map((x, j) => (j === i ? { ...x, amount: v } : x)))} /></td>
          <td style={{ width: 220 }}><Select allowEmpty={false} value={c.keep ? 'keep' : 'pass'} onChange={(v) => setCharges((l) => l.map((x, j) => (j === i ? { ...x, keep: v === 'keep' } : x)))} options={[{ value: 'pass', label: 'We pay it on (authority)' }, { value: 'keep', label: 'We keep it (income)' }]} /></td></tr>)}</tbody></table>
      {pv && (
        <div className="grid g4" style={{ marginTop: 12 }}>
          <Box l="Gross payable by buyer" v={money(pv.gross_payable)} hint={pv.tax_buyer ? `Value + commission + charges + ${pv.tax_label} ${money(pv.tax_buyer)}` : 'Value + commission + charges'} />
          <Box l={W('Already held (token + bayana)')} v={money(held)} />
          <Box l="Balance the buyer owes" v={money(balance)} tone="warn" />
          <Box l="Owed to the seller" v={money(pv.seller_gets)} hint={pv.tax_seller ? `Your commission ${money(pv.commission)}; ${pv.tax_label} ${money(pv.tax_seller)} on the seller's commission is taken out` : `Your commission ${money(pv.commission)}`} />
        </div>
      )}
      {pv?.tax_total > 0 && <div className="muted" style={{ marginTop: 8 }} data-tour="deal-close-tax">{pv.tax_label} charged: {pv.tax_lines.map((l) => `${l.name} ${Number((l.rate_bp / 100).toFixed(3))}% ${money(l.tax)}`).join(' + ')}. Held for the tax authority, not income.</div>}
      {balance > 0 && <div className="form-grid" style={{ marginTop: 12 }}>
        <Field label="Balance due on" required><input className="input" type="date" value={f.balance_due} onChange={(e) => set('balance_due', e.target.value)} /></Field>
        <Field label="Paid in (monthly parts)" hint="1 = all at once on that date"><input className="input" type="number" min={1} value={f.num_installments} onChange={(e) => set('num_installments', e.target.value)} /></Field>
      </div>}
      <Field label="Notes"><input className="input" value={f.notes} onChange={(e) => set('notes', e.target.value)} /></Field>
    </Modal>
  );
}

function CancelModal({ d, onClose, onDone }) {
  const toast = useToast();
  const { treasury } = useLookups();
  const held = d.figures.held;
  const [f, setF] = useState({ refund: held, kept: 0, to_seller: 0, reason: '', default_by: '' });
  const dl = d.deadline;
  const [p, setP] = useState({ ...emptyPayment, payment_type: 'Refund' });
  const [busy, setBusy] = useState(false);
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const total = Number(f.refund || 0) + Number(f.kept || 0) + Number(f.to_seller || 0);
  return (
    <Modal title="Client backed off: refund or cancel" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Close</button>
      <button className="btn danger" disabled={busy || total !== held || !f.reason} onClick={async () => { setBusy(true); try { await onDone({ ...p, ...f }); } catch (e) { toast(e.message, 'err'); } finally { setBusy(false); } }}>Cancel deal</button></>}>
      <p className="muted">{money(held)} is held on this deal. Split it below; the three parts must add up. Only the deduction becomes your income.</p>
      <div className="form-grid">
        <Field label="Refund to buyer"><CurrencyInput value={f.refund} onChange={(v) => set('refund', v)} /></Field>
        <Field label="Deduction we keep"><CurrencyInput value={f.kept} onChange={(v) => set('kept', v)} /></Field>
        {d.seller_contact_id && <Field label="Pass to seller" hint={W('e.g. a forfeited bayana')}><CurrencyInput value={f.to_seller} onChange={(v) => set('to_seller', v)} /></Field>}
        <Field label="Who backed out" hint="Recorded on the deal">
          <select className="input" value={f.default_by} onChange={(e) => {
            const v = e.target.value;
            // buyer backs out: by default the earnest money is forfeited to the seller; seller refuses: the buyer gets it all back
            if (v === 'buyer' && dl?.buyer_default !== 'refund') setF((x) => ({ ...x, default_by: v, refund: 0, kept: 0, to_seller: d.seller_contact_id ? held : 0, ...(d.seller_contact_id ? {} : { kept: held }) }));
            else if (v === 'seller') setF((x) => ({ ...x, default_by: v, refund: held, kept: 0, to_seller: 0 }));
            else set('default_by', v);
          }}>
            <option value="">Not stated</option><option value="buyer">The buyer</option><option value="seller">The seller</option><option value="mutual">Both agreed to cancel</option></select></Field>
        <Field label="Reason" required><input className="input" value={f.reason} onChange={(e) => set('reason', e.target.value)} /></Field>
      </div>
      {f.default_by === 'buyer' && <div className="alert">Under the agreement the earnest money is {dl?.buyer_default === 'refund' ? 'refunded' : 'forfeited'}. Split it above as agreed (for example pass it to the seller, less any deduction you keep).</div>}
      {f.default_by === 'seller' && <div className="alert">Refund the buyer what you hold. Under the agreement the seller also owes the buyer {dl ? `${dl.seller_default_multiple}x the earnest money (${money(dl.seller_penalty)} in all)` : 'the agreed penalty'}; that is paid between them and shown on the deal.</div>}
      {total !== held && <div className="alert warn">Adds up to {money(total)}, needs {money(held)}</div>}
      {Number(f.refund) > 0 && <PaymentFields p={p} set={(k, v) => setP((x) => ({ ...x, [k]: v }))} treasury={treasury} hideAmount />}
    </Modal>
  );
}

export function DealDetail() {
  const { id } = useParams();
  const { can } = useAuth();
  const toast = useToast();
  const { data: d0, error, reload } = useFetch(`/api/deals/${id}`);
  const meta = useFetch('/api/deals/meta').data;
  const [d, setD] = useState(null);
  const [open, setOpen] = useState(null);
  useEffect(() => { if (d0) setD(d0); }, [d0]);
  if (error) return <div className="alert err">{error}</div>;
  if (!d) return <Loading />;
  const f = d.figures;
  const post = (url, ok) => async (body) => {
    try { setD(await api.post(`/api/deals/${d.id}/${url}`, body)); toast(ok, 'ok'); setOpen(null); } catch (e) { toast(e.message, 'err'); }
  };
  const reverse = async (e) => {
    const reason = window.prompt(`Reverse ${e.entry_no} (${e.label}, ${money(e.amount)})? Give a reason:`);
    if (!reason) return;
    try { setD(await api.post(`/api/deals/entries/${e.id}/reverse`, { reason })); toast('Reversed', 'ok'); } catch (err) { toast(err.message, 'err'); }
  };
  const openStage = ['token', 'bayana'].includes(d.status);
  const agentOk = can('crm', 'edit') || can('payments', 'create');
  return (
    <div>
      <BackLink to="/sales/deals">{W('Token & bayana')}</BackLink>
      <PageHead title={<span>{d.deal_no} <StagePill s={d.status} /></span>}
        sub={<span><Link to={`/properties/${d.property_id}`}>{d.property_title}</Link> · buyer <Link to={`/contacts/${d.contact_id}`}>{d.customer_name}</Link> · seller {d.seller_contact_id ? <Link to={`/contacts/${d.seller_contact_id}`}>{d.seller_name}</Link> : 'not set'}{d.sale_id && <> · sale <Link to={`/sales/${d.sale_id}`}>{d.sale_no}</Link></>}</span>}>
        {d.status === 'token' && agentOk && <button className="btn" onClick={() => setOpen('more')}>{W('Add to token')}</button>}
        {d.status === 'token' && agentOk && <button className="btn primary" data-tour="deal-confirm" onClick={() => setOpen('confirm')}>{W('Confirm bayana')}</button>}
        {d.status === 'bayana' && agentOk && <button className="btn" onClick={() => setOpen('more')}>{W('Add to bayana')}</button>}
        {openStage && can('sales', 'create') && <button className="btn primary" data-tour="deal-close" onClick={() => setOpen('close')}>Close sale</button>}
        {openStage && can('payments', 'create') && <button className="btn danger" onClick={() => setOpen('cancel')}>Refund / cancel</button>}
        {f.seller_balance > 0 && can('payments', 'create') && <button className="btn primary" data-tour="deal-pay-seller" onClick={() => setOpen('payseller')}>Pay seller</button>}
        {d.status === 'closed' && f.outstanding > 0 && f.seller_balance > 0 && can('payments', 'create') && <button className="btn" onClick={() => setOpen('direct')}>Buyer paid seller directly</button>}
        {d.status === 'closed' && f.outstanding > 0 && can('payments', 'create') && <Link className="btn" to={`/receipts/new?contact=${d.contact_id}&sale=${d.sale_id}`}>Record buyer payment</Link>}
        {d.status === 'closed' && ['seller', 'buyer'].filter((side) => (side === 'seller' ? d.commission_seller > 0 : d.commission_buyer > 0 || d.charges.some((c) => c.keep && c.amount > 0))).map((side) => (
          <button key={side} className="btn" data-tour="deal-commission-invoice" onClick={() => download(`/api/deals/${d.id}/commission-invoice/pdf`, { party: side }, `commission-invoice-${d.deal_no}-${side}.pdf`).catch((e) => toast(e.message, 'err'))}>Commission invoice ({side})</button>
        ))}
        {f.charges_left_to_pay > 0 && can('payments', 'create') && <button className="btn" onClick={() => setOpen('charge')}>Pay a charge on</button>}
        {d.status === 'cancelled' && can('payments', 'delete') && <button className="btn" onClick={async () => { const r = window.prompt('Reopen this deal? Give a reason:'); if (r) post('reopen', 'Deal reopened')({ reason: r }); }}>Reopen deal</button>}
      </PageHead>

      {d.deadline && ['overdue', 'soon'].includes(d.deadline.state) && <div className={`alert ${d.deadline.state === 'overdue' ? 'err' : 'warn'}`} style={{ marginBottom: 12 }}>
        {d.deadline.state === 'overdue' ? `The balance and transfer deadline (${date(d.deadline.date)}) passed ${-d.deadline.days} day(s) ago.` : `Balance and transfer due ${d.deadline.days ? `in ${d.deadline.days} day(s)` : 'today'} (${date(d.deadline.date)}).`}
        {d.status !== 'closed' && ` If the buyer backs out the earnest money is ${d.deadline.buyer_default === 'refund' ? 'refunded' : 'forfeited'}; if the seller refuses they pay ${d.deadline.seller_default_multiple}x (${money(d.deadline.seller_penalty)}).`}</div>}
      {d.deadline?.seller_penalty_left > 0 && <div className="alert warn" style={{ marginBottom: 12 }}>The seller backed out and still owes the buyer {money(d.deadline.seller_penalty_left)} (penalty of {d.deadline.seller_default_multiple}x the earnest money, less the {money(f.refunded)} you refunded).</div>}
      <Card title="Deal money">
        <div className="grid g4" data-tour="deal-figures">
          <Box l={W('Token received')} v={money(f.token)} hint={W('Refundable until bayana')} />
          <Box l={W('Bayana received')} v={f.bayana ? money(f.bayana) : '—'} hint={f.bayana ? W(`Token of ${money(f.token)} included`) : 'Not confirmed yet'} />
          <Box l="Sale price" v={money(f.sale_price)} hint={d.status === 'closed' ? 'Total value of property' : 'Agreed price'} />
          <Box l="Held for the client" v={money(f.held)} hint="Not income" />
        </div>
        {d.status === 'closed' && <div className="grid g4" style={{ marginTop: 10 }}>
          <Box l="Gross payable" v={money(f.gross_payable)} hint={f.tax_total ? 'Value + commission + charges + tax' : 'Value + commission + charges'} />
          <Box l="Received from buyer" v={money(f.received)} tone="pos" />
          <Box l="Buyer still owes" v={money(f.outstanding)} tone={f.outstanding ? 'warn' : ''} />
          <Box l="Our commission" v={money(f.commission)} hint={`Buyer ${money(f.commission_buyer)} · seller ${money(f.commission_seller)}`} tone="pos" />
          <Box l="Charges" v={money(f.charges_total)} hint={`We keep ${money(f.charges_kept)} · to pay on ${money(f.charges_left_to_pay)}`} />
          <Box l="Owed to seller" v={money(f.seller_owed)} />
          {f.tax_total > 0 && <Box l="Sales tax collected" v={money(f.tax_total)} hint={`${(d.tax_lines || []).map((l) => l.name).join(' + ') || 'Tax'}: buyer ${money(f.tax_buyer)} · seller ${money(f.tax_seller)}. Not income`} />}
          <Box l="Paid to seller" v={money(f.paid_to_seller + f.paid_direct_to_seller)} hint={f.paid_direct_to_seller ? `${money(f.paid_direct_to_seller)} paid by the buyer directly` : undefined} />
          <Box l="Seller balance" v={money(f.seller_balance)} tone={f.seller_balance ? 'warn' : ''} hint={f.seller_balance ? `${money(f.payable_to_seller_now)} can be paid now` : undefined} />
        </div>}
        {d.status === 'cancelled' && <div className="grid g4" style={{ marginTop: 10 }}>
          <Box l="Refunded to buyer" v={money(f.refunded)} /><Box l="Deduction kept" v={money(f.kept)} tone="pos" /><Box l="Passed to seller" v={money(f.passed_to_seller)} />
          <Box l="Seller balance" v={money(f.seller_balance)} />
        </div>}
        {d.cancel_reason && <p className="muted">Cancelled: {d.cancel_reason}</p>}
      </Card>
      <div style={{ height: 12 }} />
      <Card title="Money in and out" flush>
        {!d.entries.length && !d.receipts.length ? <div className="muted" style={{ padding: 16 }}>Nothing recorded yet.</div> : (
          <table className="t"><thead><tr><th>Ref</th><th>Date</th><th>What</th><th>Account</th><th>Method</th><th className="num">Amount</th><th>Status</th><th /></tr></thead>
            <tbody>
              {d.entries.map((e) => <tr key={`e${e.id}`}><td>{e.entry_no}</td><td>{date(e.date)}</td><td>{e.label}{e.charge ? ` (${e.charge})` : ''}{e.notes ? <div className="muted">{e.notes}</div> : null}</td><td>{e.account_name || '—'}</td><td>{e.method || '—'}</td>
                <td className="num mono">{money(e.amount)}</td><td><StatusBadge status={e.status} /></td>
                <td>{e.status === 'valid' && can('payments', 'delete') && (['seller_payout', 'charge_paid'].includes(e.kind) || (openStage && ['token', 'bayana'].includes(e.kind))) && <button className="btn sm" onClick={() => reverse(e)}>Reverse</button>}</td></tr>)}
              {d.receipts.map((r) => <tr key={`r${r.id}`}><td><Link to={`/receipts/${r.id}`}>{r.receipt_no}</Link></td><td>{date(r.date)}</td>
                <td>{r.account_code === '2680' ? W('Token & bayana applied to the sale') : r.account_code === '2690' ? 'Buyer paid the seller directly' : `Buyer payment (${r.payment_type})`}</td>
                <td>{r.account_name}</td><td>{r.method}</td><td className="num mono">{money(r.amount)}</td><td><StatusBadge status={r.status} /></td><td /></tr>)}
            </tbody></table>)}
      </Card>
      {d.charges?.length > 0 && <><div style={{ height: 12 }} /><Card title="Charges at close" flush><table className="t"><thead><tr><th>Charge</th><th>Who keeps it</th><th className="num">Amount</th></tr></thead>
        <tbody>{d.charges.map((c, i) => <tr key={i}><td>{c.label}</td><td>{c.keep ? 'We keep it' : 'Paid on to authority'}</td><td className="num mono">{money(c.amount)}</td></tr>)}</tbody></table></Card></>}

      <div style={{ height: 12 }} />
      <DealTerms d={d} meta={meta} canEdit={agentOk && d.status !== 'cancelled'} onSaved={setD} />
      <div style={{ height: 12 }} />
      <div id="agreement" style={{ scrollMarginTop: 72 }}><AgreementPanel kind="sale" recordId={d.id} docCategory="Agreement to sell (signed)" assurances={meta?.assurances} /></div>
      <div style={{ height: 12 }} />
      <Card title="Documents"><DocumentsPanel entityType="deal" entityId={d.id} canEdit={can('sales', 'edit')} categories={DEAL_DOCS} /></Card>

      {open === 'more' && <MoneyModal title={W(d.status === 'token' ? 'Add to token' : 'Add to bayana')} okLabel="Record" onClose={() => setOpen(null)} onSave={post('money', 'Recorded')} />}
      {open === 'confirm' && <MoneyModal title={W('Confirm bayana')} label={W('Extra bayana received now (0 if none)')} okLabel={W('Confirm bayana')} onClose={() => setOpen(null)}
        onSave={(b) => post('confirm', W('Bayana confirmed: the token is now part of it'))({ ...b, amount: Number(b.amount) || 0 })}
        extra={!d.seller_contact_id ? (x, set) => <Field label="Seller (owner)"><CustomerPicker value={x.seller_contact_id} onChange={(v) => set('seller_contact_id', v)} /></Field> : null} />}
      {open === 'close' && meta && <CloseModal d={d} types={meta.charge_types} onClose={() => setOpen(null)} onDone={async (b) => { setD(await api.post(`/api/deals/${d.id}/close`, b)); toast('Sale closed. Commission recorded.', 'ok'); setOpen(null); reload(); }} />}
      {open === 'cancel' && <CancelModal d={d} onClose={() => setOpen(null)} onDone={async (b) => { setD(await api.post(`/api/deals/${d.id}/cancel`, b)); toast('Deal cancelled', 'ok'); setOpen(null); }} />}
      {open === 'payseller' && <MoneyModal title={`Pay seller: ${d.seller_name}`} okLabel="Pay seller" max={f.payable_to_seller_now} onClose={() => setOpen(null)} onSave={post('pay-seller', 'Paid to seller')} />}
      {open === 'direct' && <MoneyModal title="Buyer paid the seller directly" noAccount okLabel="Record" max={Math.min(f.outstanding, f.seller_balance)} onClose={() => setOpen(null)} onSave={(b) => post('direct-to-seller', 'Recorded. Nothing went through your accounts.')({ ...b, method: 'Other' })} />}
      {open === 'charge' && <MoneyModal title="Pay a charge on" okLabel="Pay" max={f.charges_left_to_pay} onClose={() => setOpen(null)} onSave={post('pay-charge', 'Charge paid')}
        extra={(x, set) => <Field label="Charge"><Select allowEmpty={false} value={x.charge || ''} onChange={(v) => set('charge', v)} options={[{ value: '', label: 'Choose…' }, ...d.charges.filter((c) => !c.keep).map((c) => ({ value: c.label, label: c.label }))]} /></Field>} />}
    </div>
  );
}

/** Deadline, penalties, transfer costs, the seller's title and the assurances checklist (v1.178). */
function DealTerms({ d, meta, canEdit, onSaved }) {
  const toast = useToast();
  const pk = getRegion()?.isPK !== false;
  const [f, setF] = useState(null);
  const [busy, setBusy] = useState(false);
  const checked = new Set(d.assurances?.checked || []);
  const list = meta?.assurances || [];
  const save = async (body, msg) => {
    setBusy(true);
    try { onSaved(await api.put(`/api/deals/${d.id}/terms`, body)); toast(msg, 'ok'); setF(null); } catch (e) { toast(e.message, 'err'); } finally { setBusy(false); }
  };
  const toggle = (k) => { const s = new Set(checked); if (s.has(k)) s.delete(k); else s.add(k); save({ assurances: [...s] }, 'Checklist saved'); };
  const dl = d.deadline;
  const COSTS = { buyer: 'The buyer', seller: 'The seller', shared: 'Both, equally' };
  return (
    <div className="grid g2">
      <Card title="Deadline and penalties" actions={canEdit && !f ? <button className="btn sm" onClick={() => setF({ balance_due_date: d.balance_due_date || '', buyer_default: d.buyer_default || 'forfeit', seller_default_multiple: d.seller_default_multiple || 2, costs_by: d.costs_by || 'buyer', title_reference: d.title_reference || '' })}>Edit</button> : null}>
        {!f ? <div className="stack" style={{ gap: 6 }} data-tour="deal-deadline">
          <div><span className="muted">Balance and transfer before: </span>{d.balance_due_date ? <DeadlinePill d={d} /> : <span className="muted">not set</span>}</div>
          <div><span className="muted">If the buyer backs out: </span>{(d.buyer_default || 'forfeit') === 'refund' ? 'earnest money refunded' : 'earnest money forfeited'}</div>
          <div><span className="muted">If the seller refuses: </span>pays {d.seller_default_multiple === 2 || !d.seller_default_multiple ? 'double' : `${d.seller_default_multiple}x`} the earnest money{dl ? ` (${money(dl.seller_penalty)})` : ''}</div>
          <div><span className="muted">Transfer fee and taxes: </span>{COSTS[d.costs_by || 'buyer']}</div>
          <div><span className="muted">Seller's title document: </span>{d.title_reference || <span className="muted">not entered</span>}</div>
          {d.default_by && <div><span className="muted">Backed out: </span>{d.default_by === 'mutual' ? 'both agreed' : `the ${d.default_by}`}</div>}
          {!d.balance_due_date && canEdit && <div className="muted" style={{ fontSize: 12.5 }}>Set the deadline to get reminders 7, 3 and 1 days before it and alerts once it passes.</div>}
        </div> : <div className="form-grid">
          <Field label="Balance and transfer before"><input className="input" type="date" value={f.balance_due_date} onChange={(e) => setF({ ...f, balance_due_date: e.target.value })} /></Field>
          <Field label="If the buyer backs out"><select className="input" value={f.buyer_default} onChange={(e) => setF({ ...f, buyer_default: e.target.value })}><option value="forfeit">Earnest money is forfeited</option><option value="refund">Earnest money is refunded</option></select></Field>
          <Field label="If the seller refuses, they pay"><select className="input" value={f.seller_default_multiple} onChange={(e) => setF({ ...f, seller_default_multiple: Number(e.target.value) })}>{[1, 1.5, 2, 3].map((m) => <option key={m} value={m}>{m === 2 ? 'Double the earnest money' : `${m} times the earnest money`}</option>)}</select></Field>
          <Field label="Transfer fee and taxes paid by"><select className="input" value={f.costs_by} onChange={(e) => setF({ ...f, costs_by: e.target.value })}>{Object.entries(COSTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
          <Field label="Seller's title document" className="full" hint={pk ? 'For example: Letter No. CDA/EM/1336 dated 06-10-2021' : undefined}><input className="input" value={f.title_reference} onChange={(e) => setF({ ...f, title_reference: e.target.value })} /></Field>
          <div className="row full" style={{ justifyContent: 'flex-end', gap: 8 }}><button className="btn" onClick={() => setF(null)}>Cancel</button><button className="btn primary" disabled={busy} onClick={() => save(f, 'Deal terms saved')}>Save terms</button></div>
        </div>}
      </Card>
      <Card title={`Seller's assurances checked (${checked.size} of ${list.length})`}>
        <div className="stack" style={{ gap: 4 }} data-tour="deal-assurances">
          {list.map((a, i) => <label key={a.key} className="row" style={{ gap: 8, alignItems: 'flex-start', cursor: canEdit ? 'pointer' : 'default' }}>
            <input type="checkbox" disabled={!canEdit || busy} checked={checked.has(a.key)} onChange={() => toggle(a.key)} />
            <span style={{ fontSize: 13 }}>{'abcdefghij'[i]}) {a.en}</span></label>)}
          {d.assurances?.at && <div className="muted" style={{ fontSize: 12 }}>Last updated {date(d.assurances.at)}{d.assurances.by_name ? ` by ${d.assurances.by_name}` : ''}. Tick each one once you have checked it (title documents, {getRegion().isPK ? 'CDA / society record' : 'land registry record'}, loans, court cases).</div>}
        </div>
      </Card>
    </div>
  );
}
