// Console > Field sales. Two screens:
//  - My field sales (Field Sales Agent, Deployment Agent): log an office visit in a few taps, today's follow-ups, the
//    workspaces I closed or set up (with "Mark live" for the deployment agent), my earnings line by line, and the pay plan.
//  - Field team (managers): confirm claims, assign workspaces, approve and pay commission, add bonuses, set the rates.
// Commission is worked out on the server from paid invoices; this page only shows it.
import { useCallback, useEffect, useState } from 'react';
import { Empty, ErrorBox, Field, Loading, Modal, Select, StatusBadge, TextInput } from '../../components/ui.jsx';
import FilterTabs from './FilterTabs.jsx';
import { FoldCard } from './Fold.jsx';
import { api } from '../../api.js';
import { useToast } from '../../context.jsx';
import { A, PageTitle } from './AdminShell.jsx';

const F = `${A}/field-sales`;
// amounts come with their currency code; the home currency (first plan price) is shown as Rs
let HOME_CUR = '';
const rs = (n, c = HOME_CUR) => `${c && c === HOME_CUR ? 'Rs' : c || ''} ${Number(n || 0).toLocaleString('en-US')}`;
const sum = (o) => Object.entries(o || {}).map(([c, n]) => rs(n, c)).join(' + ') || 'Rs 0';
const day = (s) => (s ? String(s).slice(0, 10) : '');
const TONE = { pending: 'amber', approved: 'blue', paid: 'green', reversed: 'grey', claimed: 'amber', confirmed: 'green', rejected: 'red' };
const LABEL = { pending: 'Pending', approved: 'Approved', paid: 'Paid', reversed: 'Reversed', claimed: 'Waiting for manager', confirmed: 'Confirmed', rejected: 'Rejected' };
const Badge = ({ s }) => <StatusBadge status={s} tone={TONE[s]} label={LABEL[s] || s} />;

function VisitForm({ data, onSaved }) {
  const toast = useToast();
  const blank = { office: '', area: '', contact_name: '', phone: '', outcome: 'talked', plan_interest: '', next_follow_up: '', partner_id: data.partners[0]?.id || '', workspace: '', note: '' };
  const [v, setV] = useState(blank);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const set = (k) => (x) => setV((o) => ({ ...o, [k]: x }));
  const save = async () => {
    setBusy(true); setErr('');
    try {
      const r = await api.post(`${F}/visits`, v);
      toast(r.claim ? (r.claim.already ? 'Visit saved. That workspace is already confirmed for its agents.' : 'Visit saved and workspace claimed. A manager confirms it.') : 'Visit saved');
      setV({ ...blank, partner_id: v.partner_id, area: v.area }); onSaved();
    } catch (e) { setErr(e.message); } finally { setBusy(false); }
  };
  return (
    <section className="card" data-tour="field-visit-form">
      <h3 style={{ marginTop: 0 }}>Log a visit</h3>
      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(200px,1fr))', gap: 10 }}>
        <Field label="Office name" required><TextInput value={v.office} onChange={set('office')} maxLength={160} placeholder="e.g. Skyline Estates" /></Field>
        <Field label="Area or market"><TextInput value={v.area} onChange={set('area')} maxLength={80} placeholder="e.g. Bahria Phase 7, Civic Centre" /></Field>
        <Field label="Contact person"><TextInput value={v.contact_name} onChange={set('contact_name')} maxLength={80} /></Field>
        <Field label="Phone or WhatsApp"><TextInput value={v.phone} onChange={set('phone')} maxLength={30} inputMode="tel" /></Field>
        <Field label="What happened"><Select value={v.outcome} onChange={set('outcome')} allowEmpty={false} options={Object.entries(data.outcomes).map(([value, label]) => ({ value, label }))} /></Field>
        <Field label="Plan they fit"><Select value={v.plan_interest} onChange={set('plan_interest')} placeholder="Not sure yet" options={data.plans.map((p) => ({ value: p.plan, label: p.name }))} /></Field>
        <Field label="Follow up on"><input className="input" type="date" value={v.next_follow_up} onChange={(e) => set('next_follow_up')(e.target.value)} /></Field>
        <Field label="Visited with"><Select value={v.partner_id} onChange={set('partner_id')} placeholder="Alone" options={data.partners.map((p) => ({ value: p.id, label: `${p.name} (${p.slot === 'deploy' ? 'deployment' : 'sales'})` }))} /></Field>
        <Field label="Their workspace address" hint="Only when they opened a trial or paid: e.g. skyline or skyline.agentifyerp.co. This claims the workspace for you."><TextInput value={v.workspace} onChange={set('workspace')} maxLength={120} /></Field>
      </div>
      <Field label="Notes"><textarea className="input" rows={2} value={v.note} onChange={(e) => set('note')(e.target.value)} maxLength={1000} placeholder="Agents, listings, installments, objections, next step" /></Field>
      <ErrorBox error={err} />
      <button className="btn primary" disabled={busy || !v.office.trim()} onClick={save}>{busy ? 'Saving…' : 'Save visit'}</button>
    </section>
  );
}

function VisitRow({ v, outcomes, onChanged }) {
  const toast = useToast();
  const [edit, setEdit] = useState(false);
  const [o, setO] = useState(v.outcome); const [f, setF] = useState(v.next_follow_up || '');
  const save = async () => { try { await api.patch(`${F}/visits/${v.id}`, { outcome: o, next_follow_up: f }); toast('Visit updated'); setEdit(false); onChanged(); } catch (e) { toast(e.message, 'error'); } };
  return (
    <tr>
      <td className="nowrap">{day(v.created_at)}</td>
      <td><b>{v.office}</b>{v.area && <div className="muted">{v.area}</div>}{v.workspace_name && <div className="muted">Workspace: {v.workspace_name}</div>}</td>
      <td>{v.contact_name || ''}{v.phone && <div className="muted">{v.phone}</div>}</td>
      <td>{edit ? <Select value={o} onChange={setO} allowEmpty={false} options={Object.entries(outcomes).map(([value, label]) => ({ value, label }))} /> : outcomes[v.outcome] || v.outcome}</td>
      <td>{edit ? <input className="input" type="date" value={f} onChange={(e) => setF(e.target.value)} /> : v.next_follow_up || ''}</td>
      <td className="muted">{[v.agent_name, v.partner_name].filter(Boolean).join(' + ')}</td>
      <td>{edit ? <button className="btn sm primary" onClick={save}>Save</button> : <button className="btn sm" onClick={() => setEdit(true)}>Update</button>}</td>
    </tr>
  );
}
const VisitTable = ({ rows, outcomes, reload, empty }) => (!rows.length ? <Empty title={empty} /> : (
  <div className="table-wrap"><table className="t"><thead><tr><th>Date</th><th>Office</th><th>Contact</th><th>Outcome</th><th>Follow up</th><th>Team</th><th /></tr></thead>
    <tbody>{rows.map((v) => <VisitRow key={v.id} v={v} outcomes={outcomes} onChanged={reload} />)}</tbody></table></div>));

function CommissionTable({ rows, manager, selected, onSelect }) {
  if (!rows.length) return <Empty title="No commission yet" hint="Commission appears when a confirmed workspace pays." />;
  return (
    <div className="table-wrap"><table className="t"><thead><tr>{manager && <th />}<th>Date</th>{manager && <th>Agent</th>}<th>Workspace</th><th>For</th><th>Amount</th><th>Pay on</th><th>Status</th></tr></thead>
      <tbody>{rows.map((c) => (
        <tr key={c.id}>
          {manager && <td>{c.due && <input type="checkbox" aria-label="Select line" checked={selected.has(c.id)} onChange={() => onSelect(c.id)} />}</td>}
          <td className="nowrap">{day(c.created_at)}</td>
          {manager && <td>{c.agent_name}</td>}
          <td>{c.workspace_name || ''}{c.plan_name && <div className="muted">{c.plan_name}</div>}</td>
          <td>{c.kind_label}{c.month_no > 0 && c.kind === 'monthly' ? `, month ${c.month_no}` : ''}{c.pct ? <div className="muted">{c.pct}% of {rs(c.basis, c.currency)}</div> : null}{c.note && <div className="muted">{c.note}</div>}</td>
          <td className="mono nowrap">{rs(c.amount, c.currency)}</td>
          <td className="nowrap">{c.status === 'paid' ? day(c.paid_at) : c.status === 'reversed' ? '' : c.payout_on || ''}{['pending', 'approved'].includes(c.status) && !c.due && <div className="muted">refund window</div>}</td>
          <td><Badge s={c.status} />{c.payout_ref && <div className="muted">{c.payout_ref}</div>}</td>
        </tr>))}</tbody></table></div>
  );
}

function PayTable({ rows, rules }) {
  return (
    <>
      <p className="muted" style={{ marginTop: 0 }}>Sales agent: {rules.sales_first_pct}% of the first paid month, then {rules.sales_monthly_pct}% of each month up to month {rules.sales_monthly_until}; a yearly upfront payment adds {rules.sales_yearly_bonus_pct}% once. Deployment agent: {rules.deploy_golive_pct}% at go-live and {rules.deploy_retention_pct}% when month {rules.deploy_retention_month} is paid. Only paid months count, never trials. Commission is paid on day {rules.payout_day} of the month after the client paid, once their {rules.refund_days}-day refund window has closed; a payment late in the month waits for the next payday. A refund takes the commission back.</p>
      <div className="table-wrap"><table className="t"><thead><tr><th>Plan</th><th>Price a month</th><th>Sales: first month</th><th>Sales: each later month</th><th>Sales total</th><th>Deployment: go-live</th><th>Deployment: month {rules.deploy_retention_month}</th><th>Deployment total</th></tr></thead>
        <tbody>{rows.map((p) => <tr key={p.plan}><td><b>{p.name}</b></td><td className="mono">{rs(p.price)}</td><td className="mono">{rs(p.sales_first)}</td><td className="mono">{rs(p.sales_monthly)}</td><td className="mono"><b>{rs(p.sales_total)}</b></td><td className="mono">{rs(p.deploy_golive)}</td><td className="mono">{rs(p.deploy_retention)}</td><td className="mono"><b>{rs(p.deploy_total)}</b></td></tr>)}</tbody></table></div>
    </>
  );
}

export function MyFieldSales() {
  const toast = useToast();
  const [data, setData] = useState(null); const [err, setErr] = useState('');
  const [tab, setTab] = useState('today');
  const load = useCallback(() => api.get(`${F}/me`).then((d) => { HOME_CUR = d.pay_table[0]?.currency || ''; setData(d); }).catch((e) => setErr(e.message)), []);
  useEffect(() => { load(); }, [load]);
  if (err) return <ErrorBox error={err} />;
  if (!data) return <Loading />;
  const goLive = async (w) => { try { await api.post(`${F}/workspaces/${w.tenant_id}/go-live`, {}); toast(`${w.workspace_name} marked live`); load(); } catch (e) { toast(e.message, 'error'); } };
  const t = data.totals;
  return (
    <div>
      <PageTitle title="My field sales" sub={`${data.me.name || ''}${data.me.slot ? ` · ${data.me.slot === 'deploy' ? 'Deployment agent' : 'Sales agent'}` : ''}. Today: ${data.today.visits} visits, ${data.today.demos} demos.`} />
      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(160px,1fr))', gap: 10, marginBottom: 12 }}>
        {[['Due on the next payday', sum(t.due)], [t.next_payday ? `Held until ${t.next_payday} (refund window)` : 'Held for the refund window', sum(t.held)], ['Paid this month', sum(t.paid_this_month)], ['Paid in total', sum(t.paid)]].map(([l, v]) => (
          <div key={l} className="card" style={{ padding: 12 }}><div className="muted" style={{ fontSize: 12 }}>{l}</div><div className="mono" style={{ fontSize: 18, fontWeight: 700 }}>{v}</div></div>))}
      </div>
      <FilterTabs value={tab} onChange={setTab} tabs={[['today', 'Log a visit'], ['follow', 'Follow-ups due', data.follow_ups.length], ['visits', 'My visits', data.visits.length], ['ws', 'My workspaces', data.workspaces.length], ['earn', 'My earnings', data.commissions.length], ['plan', 'Pay plan']]} />
      <div style={{ marginTop: 10 }}>
        {tab === 'today' && <VisitForm data={data} onSaved={load} />}
        {tab === 'follow' && <div className="card flush"><VisitTable rows={data.follow_ups} outcomes={data.outcomes} reload={load} empty="No follow-ups due today" /></div>}
        {tab === 'visits' && <div className="card flush"><VisitTable rows={data.visits} outcomes={data.outcomes} reload={load} empty="No visits logged yet" /></div>}
        {tab === 'ws' && <div className="card flush">{!data.workspaces.length ? <Empty title="No workspaces yet" hint="Type the client's workspace address when you log the visit where they opened a trial or paid." /> : (
          <div className="table-wrap"><table className="t"><thead><tr><th>Workspace</th><th>Plan</th><th>Team</th><th>Paid months</th><th>Status</th><th /></tr></thead>
            <tbody>{data.workspaces.map((w) => (
              <tr key={w.tenant_id}><td><b>{w.workspace_name}</b></td><td>{w.plan_name}</td><td className="muted">{[w.sales_agent_name, w.deploy_agent_name].filter(Boolean).join(' + ')}</td>
                <td>{w.paid_months || 0}{w.first_paid_at && <div className="muted">since {day(w.first_paid_at)}</div>}</td><td><Badge s={w.status} />{w.golive_at && <div className="muted">Live {day(w.golive_at)}</div>}</td>
                <td>{w.i_am === 'deploy' && !w.golive_at && w.status !== 'rejected' && <button className="btn sm primary" title="Staff can sign in, their data is loaded and training is booked" onClick={() => goLive(w)}>Mark live</button>}</td></tr>))}</tbody></table></div>)}</div>}
        {tab === 'earn' && <div className="card flush"><CommissionTable rows={data.commissions} /></div>}
        {tab === 'plan' && <div className="card"><PayTable rows={data.pay_table} rules={data.rules} /></div>}
      </div>
    </div>
  );
}

function RulesCard({ rules, reload }) {
  const toast = useToast();
  const [r, setR] = useState(rules); const [err, setErr] = useState('');
  const FIELDS = [['sales_first_pct', 'Sales: first paid month (%)'], ['sales_monthly_pct', 'Sales: each later month (%)'], ['sales_monthly_until', 'Sales: later months up to month'], ['sales_yearly_bonus_pct', 'Sales: yearly upfront bonus (%)'],
    ['deploy_golive_pct', 'Deployment: go-live (%)'], ['deploy_retention_pct', 'Deployment: still paying (%)'], ['deploy_retention_month', 'Deployment: still paying in month'], ['cap_sales', 'Most a sales agent earns on one workspace (Rs)'], ['cap_deploy', 'Most a deployment agent earns on one workspace (Rs)'], ['refund_days', 'Client refund window (days)'], ['payout_day', 'Payday (day of the next month)']];
  const save = async () => { setErr(''); try { await api.put(`${F}/rules`, r); toast('Rates saved. New lines use them; lines already made keep their amounts.'); reload(); } catch (e) { setErr(e.message); } };
  return (
    <FoldCard title="Commission rates" summary={`${rules.sales_first_pct}% + ${rules.sales_monthly_pct}% x ${rules.sales_monthly_until - 1} for sales · ${rules.deploy_golive_pct}% + ${rules.deploy_retention_pct}% for deployment`} id="field-rates">
      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(220px,1fr))', gap: 10 }}>
        {FIELDS.map(([k, l]) => <Field key={k} label={l}><input className="input" type="number" min="0" value={r[k]} onChange={(e) => setR({ ...r, [k]: e.target.value })} /></Field>)}
      </div>
      <ErrorBox error={err} />
      <button className="btn primary" onClick={save}>Save rates</button>
    </FoldCard>
  );
}

function AssignModal({ agents, onClose, reload }) {
  const toast = useToast();
  const [b, setB] = useState({ workspace: '', sales_agent_id: '', deploy_agent_id: '', note: '' }); const [err, setErr] = useState('');
  const save = async () => { setErr(''); try { await api.post(`${F}/attributions`, b); toast('Workspace assigned and confirmed'); reload(); onClose(); } catch (e) { setErr(e.message); } };
  const opt = (slot) => agents.filter((a) => a.active && a.slot === slot).map((a) => ({ value: a.id, label: a.name }));
  return (
    <Modal title="Assign a workspace to field agents" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={save}>Assign and confirm</button></>}>
      <Field label="Workspace address" required hint="e.g. skyline or skyline.agentifyerp.co"><TextInput value={b.workspace} onChange={(x) => setB({ ...b, workspace: x })} /></Field>
      <Field label="Sales agent"><Select value={b.sales_agent_id} onChange={(x) => setB({ ...b, sales_agent_id: x })} placeholder="Nobody" options={opt('sales')} /></Field>
      <Field label="Deployment agent"><Select value={b.deploy_agent_id} onChange={(x) => setB({ ...b, deploy_agent_id: x })} placeholder="Nobody" options={opt('deploy')} /></Field>
      <Field label="Note"><TextInput value={b.note} onChange={(x) => setB({ ...b, note: x })} maxLength={300} /></Field>
      <ErrorBox error={err} />
    </Modal>
  );
}
function AdjustModal({ agents, onClose, reload }) {
  const toast = useToast();
  const [b, setB] = useState({ agent_id: '', amount: '', note: '' }); const [err, setErr] = useState('');
  const save = async () => { setErr(''); try { await api.post(`${F}/commissions/adjust`, b); toast('Added'); reload(); onClose(); } catch (e) { setErr(e.message); } };
  return (
    <Modal title="Add a bonus or correction" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={save}>Add</button></>}>
      <Field label="Agent" required><Select value={b.agent_id} onChange={(x) => setB({ ...b, agent_id: x })} options={agents.map((a) => ({ value: a.id, label: a.name }))} /></Field>
      <Field label="Amount (Rs)" required hint="Negative to take money back"><input className="input" type="number" value={b.amount} onChange={(e) => setB({ ...b, amount: e.target.value })} /></Field>
      <Field label="What it is for" required><TextInput value={b.note} onChange={(x) => setB({ ...b, note: x })} maxLength={300} placeholder="e.g. 6 new clients in January, onsite training share, upgrade bonus" /></Field>
      <ErrorBox error={err} />
    </Modal>
  );
}

export function FieldTeam() {
  const toast = useToast();
  const [data, setData] = useState(null); const [err, setErr] = useState('');
  const [tab, setTab] = useState('claims');
  const [sel, setSel] = useState(new Set());
  const [modal, setModal] = useState('');
  const [ref, setRef] = useState('');
  const load = useCallback(() => api.get(`${F}/team`).then((d) => { HOME_CUR = d.pay_table[0]?.currency || ''; setData(d); setSel(new Set()); }).catch((e) => setErr(e.message)), []);
  useEffect(() => { load(); }, [load]);
  if (err) return <ErrorBox error={err} />;
  if (!data) return <Loading />;
  const claims = data.attributions.filter((a) => a.status === 'claimed');
  const open = data.commissions.filter((c) => ['pending', 'approved'].includes(c.status));
  const due = open.filter((c) => c.due);
  const toggle = (id) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const decide = async (a, d) => { try { await api.post(`${F}/attributions/${a.tenant_id}/${d}`, {}); toast(d === 'confirm' ? 'Confirmed' : 'Rejected'); load(); } catch (e) { toast(e.message, 'error'); } };
  const act = async (what) => {
    try {
      const r = what === 'approve' ? await api.post(`${F}/commissions/approve`, { ids: [...sel] }) : await api.post(`${F}/commissions/pay`, { ids: [...sel], payout_ref: ref });
      toast(what === 'approve' ? `${r.approved} approved` : `${r.paid} marked paid${r.held ? `, ${r.held} still in the refund window` : ''}`); setRef(''); load();
    } catch (e) { toast(e.message, 'error'); }
  };
  return (
    <div>
      <PageTitle title="Field team" sub="Who closed and set up each workspace, the commission they earned from paid invoices, and payouts.">
        <button className="btn" onClick={() => setModal('assign')}>Assign a workspace</button>
        <button className="btn" onClick={() => setModal('adjust')}>Add a bonus</button>
      </PageTitle>
      <div className="card flush" style={{ marginBottom: 12 }}>
        {!data.agents.length ? <Empty title="No field agents yet" hint="Add console users with the Field Sales Agent or Deployment Agent role in Team & security > Console users & roles." /> : (
          <div className="table-wrap"><table className="t"><thead><tr><th>Agent</th><th>Role</th><th>Visits (7 days)</th><th>Due now</th><th>Held (refund window)</th><th>Paid this month</th></tr></thead>
            <tbody>{data.agents.map((a) => <tr key={a.id}><td><b>{a.name}</b>{!a.active && <span className="muted"> (inactive)</span>}</td><td>{a.slot === 'deploy' ? 'Deployment' : 'Sales'}</td><td>{a.visits_7d}</td><td className="mono">{sum(a.totals.due)}</td><td className="mono">{sum(a.totals.held)}</td><td className="mono">{sum(a.totals.paid_this_month)}</td></tr>)}</tbody></table></div>)}
      </div>
      <FilterTabs value={tab} onChange={setTab} tabs={[['claims', 'Claims to confirm', claims.length], ['ws', 'All workspaces', data.attributions.length], ['pay', 'To approve and pay', due.length], ['all', 'All commission', data.commissions.length], ['visits', 'Visits', data.visits.length], ['plan', 'Pay plan']]} />
      <div style={{ marginTop: 10 }}>
        {(tab === 'claims' || tab === 'ws') && <div className="card flush">{!(tab === 'claims' ? claims : data.attributions).length ? <Empty title={tab === 'claims' ? 'No claims waiting' : 'No workspaces yet'} /> : (
          <div className="table-wrap"><table className="t"><thead><tr><th>Workspace</th><th>Plan</th><th>Sales</th><th>Deployment</th><th>Claimed</th><th>First paid</th><th>Status</th><th /></tr></thead>
            <tbody>{(tab === 'claims' ? claims : data.attributions).map((a) => (
              <tr key={a.tenant_id}><td><b>{a.workspace_name}</b><div className="muted">{a.workspace_slug}</div></td><td>{a.plan_name}</td><td>{a.sales_agent_name || ''}</td><td>{a.deploy_agent_name || ''}{a.golive_at && <div className="muted">Live {day(a.golive_at)}</div>}</td>
                <td>{day(a.claimed_at)}{a.claimed_after_payment && <div style={{ color: 'var(--amber,#b45309)' }}>Claimed after the first payment</div>}</td><td>{day(a.first_paid_at)}</td><td><Badge s={a.status} /></td>
                <td className="nowrap">{a.status !== 'confirmed' && <button className="btn sm primary" onClick={() => decide(a, 'confirm')}>Confirm</button>} {a.status === 'claimed' && <button className="btn sm" onClick={() => decide(a, 'reject')}>Reject</button>}
                  {a.status === 'confirmed' && !a.golive_at && a.deploy_agent_id && <button className="btn sm" onClick={() => api.post(`${F}/workspaces/${a.tenant_id}/go-live`, {}).then(() => { toast('Marked live'); load(); }).catch((e) => toast(e.message, 'error'))}>Mark live</button>}</td></tr>))}</tbody></table></div>)}</div>}
        {tab === 'pay' && <div className="card flush">
          <div className="row wrap" style={{ gap: 8, padding: 12 }}>
            <button className="btn" disabled={!sel.size} onClick={() => act('approve')}>Approve {sel.size || ''}</button>
            <input className="input" style={{ maxWidth: 260 }} value={ref} onChange={(e) => setRef(e.target.value)} placeholder="Payroll or transfer reference" />
            <button className="btn primary" disabled={!sel.size || !ref.trim()} onClick={() => act('pay')}>Mark {sel.size || ''} paid</button>
            <button className="btn sm" onClick={() => setSel(new Set(due.map((c) => c.id)))}>Select all due ({due.length})</button>
          </div>
          <CommissionTable rows={open} manager selected={sel} onSelect={toggle} /></div>}
        {tab === 'all' && <div className="card flush"><CommissionTable rows={data.commissions} manager selected={sel} onSelect={toggle} /></div>}
        {tab === 'visits' && <div className="card flush"><VisitTable rows={data.visits} outcomes={data.outcomes} reload={load} empty="No visits logged yet" /></div>}
        {tab === 'plan' && <div className="stack" style={{ gap: 12 }}><div className="card"><PayTable rows={data.pay_table} rules={data.rules} /></div><RulesCard key={JSON.stringify(data.rules)} rules={data.rules} reload={load} /></div>}
      </div>
      {modal === 'assign' && <AssignModal agents={data.agents} onClose={() => setModal('')} reload={load} />}
      {modal === 'adjust' && <AdjustModal agents={data.agents} onClose={() => setModal('')} reload={load} />}
    </div>
  );
}
