// Client invoices: bill a workspace for subscription, setup, deployment support, customer care, personalised support, training,
// customisation or any other service, in the same layout as the first One World invoice. A charge can go on an invoice now, or be
// logged as "unbilled" and invoiced later. Invoices can be marked paid or unpaid, or cancelled (their charges become unbilled again).
// Every invoice also appears in that workspace's Plan & billing page with its PDF.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Card, Check, ConfirmDialog, Empty, ErrorBox, Field, Loading, Modal, Select, TextInput } from '../../components/ui.jsx';
import { FoldCard } from './Fold.jsx';
import FilterTabs from './FilterTabs.jsx';
import { api, downloadPost } from '../../api.js';
import { useToast } from '../../context.jsx';
import { A, PageTitle, useCan } from './AdminShell.jsx';

const B = `${A}/service-billing`;
const today = () => new Date().toISOString().slice(0, 10);
const amt = (n, cur) => `${cur || ''} ${Number(n || 0).toLocaleString('en-US')}`.trim();
const STATUS = { paid: ['Paid', 'green'], unpaid: ['Unpaid', 'amber'], void: ['Cancelled', 'red'] };
const usual = (profile, service) => profile?.[`price_${service}`] || '';
const blankLine = (service = 'onsite_training', services = {}, profile = null) => ({ key: Math.random().toString(36).slice(2), service, title: services[service] || '', details: '', qty: 1, unit_price: usual(profile, service), free: false });

function LineEditor({ lines, setLines, services, currency, profile }) {
  const set = (i, patch) => setLines(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const opts = Object.entries(services).map(([value, label]) => ({ value, label }));
  return (
    <div className="stack" style={{ gap: 10 }}>
      {lines.map((l, i) => (
        <div key={l.key} className="card" style={{ padding: 12 }}>
          <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(170px,1fr))', gap: 8 }}>
            <Field label="Service"><Select value={l.service} allowEmpty={false} options={opts} onChange={(v) => set(i, { service: v, title: !l.title || l.title === services[l.service] ? services[v] : l.title, unit_price: !l.unit_price || String(l.unit_price) === usual(profile, l.service) ? usual(profile, v) : l.unit_price })} /></Field>
            <Field label="Line title (printed in bold)"><TextInput value={l.title} maxLength={120} onChange={(v) => set(i, { title: v })} /></Field>
            <Field label="Qty"><TextInput type="number" min={1} value={l.qty} onChange={(v) => set(i, { qty: v })} /></Field>
            <Field label={`Unit price (${currency})`}><TextInput inputMode="numeric" disabled={l.free} value={l.free ? '0' : l.unit_price} onChange={(v) => set(i, { unit_price: v.replace(/[^\d.]/g, '') })} /></Field>
          </div>
          <Field label="What it covers (optional, one item per row, printed as bullets under the title; no prices)"><textarea className="input" rows={3} value={l.details} onChange={(e) => set(i, { details: e.target.value })} placeholder={'Onsite training for your team\nAccount setup customisation (roles, menus, settings)'} /></Field>
          <div className="row between"><Check checked={l.free} onChange={(v) => set(i, { free: v })}>Complimentary (shows FREE, amount 0)</Check>
            <button type="button" className="btn sm" onClick={() => setLines(lines.filter((_, j) => j !== i))}>Remove line</button></div>
        </div>))}
      <div><button type="button" className="btn sm" onClick={() => setLines([...lines, blankLine('other', services, profile)])}>+ Add line</button></div>
    </div>
  );
}

const linesOut = (lines) => lines.map(({ key: _k, ...l }) => ({ ...l, qty: Number(l.qty) || 1, unit_price: l.free ? 0 : Number(l.unit_price || 0) }));

/** Log a charge without invoicing it yet. */
function ChargeModal({ data, tenantId, onClose, reload }) {
  const toast = useToast();
  const [ws, setWs] = useState(tenantId || '');
  const [l, setL] = useState([blankLine('onsite_training', data.services, data.profile)]);
  const [date, setDate] = useState(today());
  const [ask, setAsk] = useState(true);
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const t = data.workspaces.find((w) => String(w.id) === String(ws));
  const save = async () => {
    setBusy(true); setErr('');
    try {
      for (const line of linesOut(l)) await api.post(`${B}/charges`, { tenant_id: Number(ws), ...line, service_date: date, ask_feedback: ask && data.feedback_services.includes(line.service) });
      toast('Saved as unbilled. Put it on an invoice whenever you are ready.'); reload(); onClose();
    } catch (e) { setErr(e.message); } finally { setBusy(false); }
  };
  return (
    <Modal title="Log a charge to bill later" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy || !ws || !l.length} onClick={save}>{busy ? 'Saving…' : 'Save as unbilled'}</button></>}>
      <ErrorBox error={err} />
      <p className="muted" style={{ marginTop: 0 }}>Nothing is sent to the client and it does not show in their workspace until you put it on an invoice.</p>
      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(220px,1fr))', gap: 8 }}>
        <Field label="Workspace" required><Select value={ws} onChange={setWs} options={data.workspaces.map((w) => ({ value: w.id, label: `${w.name} (${w.currency})` }))} /></Field>
        <Field label="Date of the service"><TextInput type="date" value={date} onChange={setDate} /></Field>
      </div>
      {t && <LineEditor lines={l} setLines={setL} services={data.services} currency={t.currency} profile={data.profile} />}
      <div style={{ marginTop: 10 }}><Check checked={ask} onChange={setAsk}>Ask the client for feedback on training, setup, support and customisation</Check></div>
    </Modal>
  );
}

/** Create (and preview) an invoice: unbilled charges of the workspace plus any new lines. */
function InvoiceModal({ data, tenantId, preselect = [], onClose, reload }) {
  const toast = useToast();
  const [ws, setWs] = useState(tenantId ? String(tenantId) : '');
  const t = data.workspaces.find((w) => String(w.id) === String(ws));
  const pool = data.unbilled.filter((c) => String(c.tenant_id) === String(ws));
  const [picked, setPicked] = useState(preselect);
  const [lines, setLines] = useState(preselect.length ? [] : [blankLine('subscription', data.services, data.profile)]);
  const [f, setF] = useState({ number: '', issue_date: today(), due_date: '', billed_name: '', billed_attn: '', billed_email: '', notes: '' });
  const [withSub, setWithSub] = useState(false);
  const [sub, setSub] = useState({ plan: '', status: 'Active', interval: 'Monthly', from: '', to: '', note: '' });
  const [paid, setPaid] = useState(false);
  const [pay, setPay] = useState({ method: 'Bank transfer', reference: '', date: today() });
  const [ask, setAsk] = useState(true);
  const [err, setErr] = useState(''); const [busy, setBusy] = useState('');
  const [nextNo, setNextNo] = useState(data.next_number);
  useEffect(() => { if (t) { setF((x) => ({ ...x, billed_name: t.name, billed_email: t.owner_email, billed_attn: t.owner_name || '' })); setSub((s) => ({ ...s, plan: t.plan_name || '', to: t.period_end || '' })); } }, [ws]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { api.get(`${B}/next-number?date=${f.issue_date}`).then((x) => setNextNo(x.number)).catch(() => {}); }, [f.issue_date]);
  const body = () => ({ tenant_id: Number(ws), ...f, due_date: f.due_date || null, charge_ids: picked, lines: linesOut(lines), subscription: withSub ? sub : null,
    status: paid ? 'paid' : 'unpaid', paid: paid ? pay : null, ask_feedback: ask });
  const total = pool.filter((c) => picked.includes(c.id)).reduce((a, c) => a + c.amount, 0) + linesOut(lines).reduce((a, l) => a + l.unit_price * l.qty, 0);
  const preview = async () => { setBusy('preview'); setErr(''); try { await downloadPost(`${B}/preview`, body(), `${f.number || nextNo}-preview.pdf`); } catch (e) { setErr(e.message); } finally { setBusy(''); } };
  const issue = async () => {
    setBusy('issue'); setErr('');
    try { const i = await api.post(`${B}/invoices`, body()); toast(`Invoice ${i.number} issued. It now shows in the workspace's Plan & billing.`); reload(); onClose(); } catch (e) { setErr(e.message); } finally { setBusy(''); }
  };
  const asksFeedback = [...pool.filter((c) => picked.includes(c.id)), ...lines].some((l) => data.feedback_services.includes(l.service));
  return (
    <Modal title="New client invoice" size="lg" onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn" disabled={!!busy || !ws} onClick={preview}>{busy === 'preview' ? 'Building…' : 'Preview PDF'}</button><button className="btn primary" disabled={!!busy || !ws} onClick={issue}>{busy === 'issue' ? 'Issuing…' : `Issue invoice${t ? ` · ${amt(total, t.currency)}` : ''}`}</button></>}>
      <ErrorBox error={err} />
      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(200px,1fr))', gap: 8 }}>
        <Field label="Workspace" required><Select value={ws} onChange={(v) => { setWs(v); setPicked([]); }} options={data.workspaces.map((w) => ({ value: String(w.id), label: `${w.name} (${w.currency})` }))} /></Field>
        <Field label="Invoice number" hint={`Leave empty for ${nextNo}`}><TextInput value={f.number} maxLength={40} placeholder={nextNo} onChange={(v) => setF({ ...f, number: v.toUpperCase() })} /></Field>
        <Field label="Invoice date"><TextInput type="date" value={f.issue_date} onChange={(v) => setF({ ...f, issue_date: v })} /></Field>
        <Field label="Due date" hint="Empty = On receipt"><TextInput type="date" value={f.due_date} onChange={(v) => setF({ ...f, due_date: v })} /></Field>
      </div>
      {t && (<>
        <h4 style={{ margin: '14px 0 6px' }}>Billed to</h4>
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(200px,1fr))', gap: 8 }}>
          <Field label="Company"><TextInput value={f.billed_name} maxLength={120} onChange={(v) => setF({ ...f, billed_name: v })} /></Field>
          <Field label="Attn (person)"><TextInput value={f.billed_attn} maxLength={80} onChange={(v) => setF({ ...f, billed_attn: v })} /></Field>
          <Field label="Email"><TextInput value={f.billed_email} maxLength={120} onChange={(v) => setF({ ...f, billed_email: v })} /></Field>
        </div>
        <div style={{ margin: '10px 0' }}><Check checked={withSub} onChange={setWithSub}>Show the Subscription box (plan, billing period, service period)</Check></div>
        {withSub && (
          <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(150px,1fr))', gap: 8 }}>
            <Field label="Plan"><TextInput value={sub.plan} onChange={(v) => setSub({ ...sub, plan: v })} /></Field>
            <Field label="Badge"><TextInput value={sub.status} maxLength={20} onChange={(v) => setSub({ ...sub, status: v })} /></Field>
            <Field label="Billing period"><TextInput value={sub.interval} onChange={(v) => setSub({ ...sub, interval: v })} /></Field>
            <Field label="Service from"><TextInput type="date" value={sub.from} onChange={(v) => setSub({ ...sub, from: v })} /></Field>
            <Field label="Service to"><TextInput type="date" value={sub.to} onChange={(v) => setSub({ ...sub, to: v })} /></Field>
            <Field label="Note (teal)"><TextInput value={sub.note} maxLength={80} placeholder="incl. 1 week free" onChange={(v) => setSub({ ...sub, note: v })} /></Field>
          </div>)}
        {pool.length > 0 && (<>
          <h4 style={{ margin: '14px 0 6px' }}>Unbilled charges for this workspace</h4>
          {pool.map((c) => <div key={c.id}><Check checked={picked.includes(c.id)} onChange={(v) => setPicked(v ? [...picked, c.id] : picked.filter((x) => x !== c.id))}>{c.service_date} · {c.service_label}: {c.title} · {c.free ? 'Free' : amt(c.amount, c.currency)}</Check></div>)}
        </>)}
        <h4 style={{ margin: '14px 0 6px' }}>New lines</h4>
        <LineEditor lines={lines} setLines={setLines} services={data.services} currency={t.currency} profile={data.profile} />
        <h4 style={{ margin: '14px 0 6px' }}>Payment</h4>
        <div className="row" style={{ gap: 8 }}><button type="button" className={`btn sm ${!paid ? 'primary' : ''}`} onClick={() => setPaid(false)}>Unpaid (shows bank details)</button><button type="button" className={`btn sm ${paid ? 'primary' : ''}`} onClick={() => setPaid(true)}>Already paid</button></div>
        {paid && (
          <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(180px,1fr))', gap: 8, marginTop: 8 }}>
            <Field label="Paid by"><Select value={pay.method} allowEmpty={false} options={data.methods} onChange={(v) => setPay({ ...pay, method: v })} /></Field>
            <Field label="Reference / receipt no."><TextInput value={pay.reference} maxLength={80} onChange={(v) => setPay({ ...pay, reference: v })} /></Field>
            <Field label="Paid on"><TextInput type="date" value={pay.date} onChange={(v) => setPay({ ...pay, date: v })} /></Field>
          </div>)}
        <Field label="Note on the invoice (optional)"><TextInput value={f.notes} maxLength={500} onChange={(v) => setF({ ...f, notes: v })} /></Field>
        {asksFeedback && <Check checked={ask} onChange={setAsk}>Ask the client for feedback on the training or service</Check>}
        <p className="muted">Issuing adds the invoice to the workspace's Plan & billing page with its PDF. No email is sent.</p>
      </>)}
    </Modal>
  );
}

function PaidModal({ inv, methods, onClose, reload }) {
  const toast = useToast();
  const [pay, setPay] = useState({ method: 'Bank transfer', reference: '', date: today() });
  const [err, setErr] = useState('');
  const go = async () => { try { await api.post(`${B}/invoices/${inv.id}/paid`, pay); toast(`${inv.number} marked paid`); reload(); onClose(); } catch (e) { setErr(e.message); } };
  return (
    <Modal title={`Mark ${inv.number} paid`} size="sm" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={go}>Mark paid</button></>}>
      <ErrorBox error={err} />
      <Field label="Paid by"><Select value={pay.method} allowEmpty={false} options={methods} onChange={(v) => setPay({ ...pay, method: v })} /></Field>
      <Field label="Reference / receipt no."><TextInput value={pay.reference} maxLength={80} onChange={(v) => setPay({ ...pay, reference: v })} /></Field>
      <Field label="Paid on"><TextInput type="date" value={pay.date} onChange={(v) => setPay({ ...pay, date: v })} /></Field>
    </Modal>
  );
}

const PROFILE_FIELDS = [['company', 'Company name'], ['trading', 'Brand (wordmark)'], ['tagline', 'Slogan'], ['registration', 'Registration'], ['phone', 'Phone'], ['email', 'Email'], ['website', 'Website'],
  ['office1_title', 'Office 1 country'], ['office1_sub', 'Office 1 label'], ['office2_title', 'Office 2 country'], ['office2_sub', 'Office 2 label'],
  ['bank', 'Bank'], ['account_title', 'Account title'], ['account_number', 'Account number'], ['iban', 'IBAN'], ['receipts_to', 'Send receipts to'], ['tax_note', 'Taxes line'], ['prefix', 'Number prefix']];
function ProfileCard({ profile, services, canEdit, reload }) {
  const toast = useToast();
  const [p, setP] = useState(profile);
  const save = async () => { try { await api.put(`${B}/profile`, p); toast('Invoice details saved'); reload(); } catch (e) { toast(e.message, 'err'); } };
  return (
    <FoldCard id="svc-inv-profile" title="Company, offices and bank on the invoice" summary={`${profile.company} · ${profile.bank} · numbers ${profile.prefix}-YYYY-MMNN`}>
      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(200px,1fr))', gap: 8 }}>
        {PROFILE_FIELDS.map(([k, label]) => <Field key={k} label={label}><TextInput value={p[k]} disabled={!canEdit} onChange={(v) => setP({ ...p, [k]: v })} /></Field>)}
      </div>
      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(260px,1fr))', gap: 8 }}>
        {['office1_lines', 'office2_lines'].map((k, i) => <Field key={k} label={`Office ${i + 1} address (one line per row)`}><textarea className="input" rows={3} disabled={!canEdit} value={p[k]} onChange={(e) => setP({ ...p, [k]: e.target.value })} /></Field>)}
      </div>
      <h4 style={{ margin: '12px 0 6px' }}>Usual prices (filled in when you pick the service; empty = type it each time)</h4>
      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(170px,1fr))', gap: 8 }}>
        {Object.entries(services).map(([k, label]) => <Field key={k} label={label}><TextInput inputMode="numeric" disabled={!canEdit} value={p[`price_${k}`]} onChange={(v) => setP({ ...p, [`price_${k}`]: v.replace(/[^\d]/g, '') })} /></Field>)}
      </div>
      {canEdit && <button className="btn primary" onClick={save}>Save invoice details</button>}
    </FoldCard>
  );
}

export default function ClientInvoicesPage() {
  const can = useCan(); const toast = useToast();
  const [data, setData] = useState(null); const [err, setErr] = useState('');
  const [ws, setWs] = useState(''); const [tab, setTab] = useState('all');
  const [creating, setCreating] = useState(null); const [logging, setLogging] = useState(false);
  const [paying, setPaying] = useState(null); const [voiding, setVoiding] = useState(null); const [removing, setRemoving] = useState(null);
  const [sel, setSel] = useState([]);
  const load = useCallback(() => api.get(`${B}${ws ? `?tenant_id=${ws}` : ''}`).then((x) => { setData(x); setErr(''); setSel([]); }).catch((e) => setErr(e.message)), [ws]);
  useEffect(() => { load(); }, [load]);
  const manage = can('billing.manage');
  const rows = useMemo(() => (data?.invoices || []).filter((i) => tab === 'all' || i.status === tab), [data, tab]);
  const count = (s) => (data?.invoices || []).filter((i) => i.status === s).length;
  const unpaidAction = async (i) => { try { await api.post(`${B}/invoices/${i.id}/paid`, { paid: false }); toast(`${i.number} marked unpaid`); load(); } catch (e) { toast(e.message, 'err'); } };
  const selTenant = sel.length ? data.unbilled.find((c) => c.id === sel[0])?.tenant_id : null;
  return (
    <>
      <PageTitle title="Client invoices" sub="Bill a workspace for subscription, setup, support, training, customisation or any other service. Bill now, or log the charge and invoice it later. Every invoice shows in the workspace's Plan & billing with its PDF.">
        {manage && <><button className="btn" onClick={() => setLogging(true)}>Log charge to bill later</button> <button className="btn primary" onClick={() => setCreating({ tenantId: ws || null, preselect: [] })}>New invoice</button></>}
      </PageTitle>
      <ErrorBox error={err} />
      {!data ? (!err && <Loading />) : (<>
        <div className="row" style={{ gap: 12, margin: '0 0 12px', flexWrap: 'wrap' }}>
          <div style={{ minWidth: 260 }}><Select value={ws} onChange={setWs} placeholder="All workspaces" options={data.workspaces.map((w) => ({ value: String(w.id), label: w.name }))} /></div>
          {Object.entries(data.totals).map(([cur, s]) => <span key={cur} className="muted">{cur}: invoiced {amt(s.invoiced)} · paid {amt(s.paid)} · unpaid <b>{amt(s.unpaid)}</b> · unbilled <b>{amt(s.unbilled)}</b></span>)}
        </div>
        <Card title={`Unbilled charges (${data.unbilled.length})`} flush actions={manage && sel.length ? <button className="btn sm primary" onClick={() => setCreating({ tenantId: selTenant, preselect: sel })}>Invoice selected ({sel.length})</button> : null}>
          {!data.unbilled.length ? <div className="muted" style={{ padding: 14 }}>Nothing waiting to be billed. Use "Log charge to bill later" when the team does work that will be invoiced later.</div> : (
            <div className="table-wrap"><table className="t"><thead><tr><th /><th>Date</th><th>Workspace</th><th>Service</th><th>Line</th><th className="num">Amount</th><th /></tr></thead><tbody>
              {data.unbilled.map((c) => (
                <tr key={c.id}>
                  <td>{manage && <input type="checkbox" aria-label={`Select ${c.title}`} checked={sel.includes(c.id)} disabled={selTenant != null && selTenant !== c.tenant_id} onChange={(e) => setSel(e.target.checked ? [...sel, c.id] : sel.filter((x) => x !== c.id))} />}</td>
                  <td>{c.service_date}</td><td>{c.workspace}</td><td>{c.service_label}</td><td><b>{c.title}</b>{c.details && <div className="muted">{c.details}</div>}</td>
                  <td className="num">{c.free ? 'Free' : amt(c.amount, c.currency)}</td>
                  <td className="right">{manage && <button className="btn sm" onClick={() => setRemoving(c)}>Remove</button>}</td>
                </tr>))}
            </tbody></table></div>)}
        </Card>
        <div style={{ margin: '16px 0 8px' }}><FilterTabs label="Invoices" value={tab} onChange={setTab} tabs={[['all', 'All', data.invoices.length], ['unpaid', 'Unpaid', count('unpaid')], ['paid', 'Paid', count('paid')], ['void', 'Cancelled', count('void')]]} /></div>
        {!rows.length ? <Empty title="No invoices here yet" hint="Use New invoice to bill a workspace." /> : (
          <Card flush><div className="table-wrap"><table className="t"><thead><tr><th>Invoice</th><th>Date</th><th>Workspace</th><th>Services</th><th className="num">Total</th><th>Status</th><th /></tr></thead><tbody>
            {rows.map((i) => { const [label, tone] = STATUS[i.status]; return (
              <tr key={i.id}><td><b>{i.number}</b></td><td>{i.issue_date}</td><td>{i.workspace}</td><td className="muted">{i.services}</td><td className="num">{amt(i.total, i.currency)}</td>
                <td><span className={`pill ${tone}`}>{label}</span>{i.status === 'paid' && <div className="muted">{i.paid_at} · {i.paid_method}{i.paid_reference ? ` · ${i.paid_reference}` : ''}</div>}{i.status === 'void' && <div className="muted">{i.void_reason}</div>}</td>
                <td className="right nowrap"><a className="btn sm" href={`${B}/invoices/${i.id}/pdf`} target="_blank" rel="noreferrer">PDF</a>
                  {manage && i.status === 'unpaid' && <> <button className="btn sm primary" onClick={() => setPaying(i)}>Mark paid</button> <button className="btn sm" onClick={() => setVoiding(i)}>Cancel</button></>}
                  {manage && i.status === 'paid' && <> <button className="btn sm" onClick={() => unpaidAction(i)}>Mark unpaid</button></>}</td></tr>); })}
          </tbody></table></div></Card>)}
        <div style={{ marginTop: 16 }}><ProfileCard key={JSON.stringify(data.profile)} profile={data.profile} services={data.services} canEdit={can('billing.configure')} reload={load} /></div>
      </>)}
      {logging && <ChargeModal data={data} tenantId={ws} onClose={() => setLogging(false)} reload={load} />}
      {creating && <InvoiceModal data={data} tenantId={creating.tenantId} preselect={creating.preselect} onClose={() => setCreating(null)} reload={load} />}
      {paying && <PaidModal inv={paying} methods={data.methods} onClose={() => setPaying(null)} reload={load} />}
      {voiding && <ConfirmDialog title={`Cancel ${voiding.number}?`} danger confirmLabel="Cancel invoice" reason onCancel={() => setVoiding(null)}
        message="The invoice stays in the workspace marked Cancelled, and its charges go back to Unbilled so you can put them on a corrected invoice."
        onConfirm={async (reason) => { try { await api.post(`${B}/invoices/${voiding.id}/void`, { reason }); toast('Invoice cancelled'); setVoiding(null); load(); } catch (e) { toast(e.message, 'err'); } }} />}
      {removing && <ConfirmDialog title="Remove this unbilled charge?" danger confirmLabel="Remove" onCancel={() => setRemoving(null)} message={`${removing.title} for ${removing.workspace} (${removing.free ? 'free' : amt(removing.amount, removing.currency)}) will be deleted. It was never invoiced.`}
        onConfirm={async () => { try { await api.del(`${B}/charges/${removing.id}`); toast('Charge removed'); setRemoving(null); load(); } catch (e) { toast(e.message, 'err'); } }} />}
    </>
  );
}
