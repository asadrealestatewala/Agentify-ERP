import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { BackLink, Card, ConfirmDialog, Empty, Field, KV, Loading, Modal, PageHead, Stat, StatusBadge, Tabs, Toggle } from '../components/ui.jsx';
import CustomerPicker from '../components/CustomerPicker.jsx';
import PropertyPicker from '../components/PropertyPicker.jsx';
import { api, download } from '../api.js';
import { useAuth, useFetch, useLookups, useToast } from '../context.jsx';
import { date, money, cur } from '../format.js';

/** Rent collection for agencies: leases, rent charges, the tenant ledger, payments to verify and reminders. */
const FREQ = { monthly: 'Monthly', quarterly: 'Quarterly', half_yearly: 'Every 6 months', yearly: 'Yearly' };
const METHODS = ['Cash', 'Bank Transfer', 'Online Transfer', 'JazzCash', 'Easypaisa', 'Cheque', 'Other'];
const ONLINE = ['Bank Transfer', 'Online Transfer', 'JazzCash', 'Easypaisa'];
const PAY_TONE = { pending: 'blue', verifying: 'purple', approved: 'green', rejected: 'red', void: 'grey' };
const PAY_LABEL = { pending: 'In process', verifying: 'Under verification', approved: 'Paid', rejected: 'Declined', void: 'Void' };
const STATE = { overdue: ['red', 'Overdue'], due: ['amber', 'Due soon'], upcoming: ['grey', 'Upcoming'], in_process: ['blue', 'In process'], verifying: ['purple', 'Under verification'] };
const CHANNELS = ['Bank portal', 'Easypaisa account', 'JazzCash account', 'Other wallet', 'Cash received', 'Bank statement', 'Other'];
const todayIso = () => new Date().toLocaleDateString('en-CA');
const errMsg = (toast) => (e) => toast(e.message, 'err');

function RentNav({ active }) {
  const nav = useNavigate();
  return <Tabs value={active} onChange={(k) => nav(k)} tabs={[{ key: '/rentals', label: 'Overview' }, { key: '/rentals/leases', label: 'Leases & tenants' }, { key: '/rentals/payments', label: 'Payments to verify' }, { key: '/rentals/settings', label: 'Reminders' }]} />;
}

// ------------------------------------------------------------------ overview + follow-up list
export default function RentalsOverview() {
  const { can } = useAuth();
  const { data, loading, reload } = useFetch('/api/rentals/overview');
  const [creating, setCreating] = useState(false);
  if (loading && !data) return <Loading />;
  const d = data || {};
  return (
    <div className="stack">
      <PageHead title="Rentals" sub="Leases, rent due, tenant payments and reminders in one place.">
        {can('payments', 'create') && <button className="btn primary" data-tour="rent-new-lease" onClick={() => setCreating(true)}>New lease</button>}
      </PageHead>
      <RentNav active="/rentals" />
      <div className="grid g4" data-tour="rent-stats">
        <Stat icon="home" label="Active leases" value={d.active_leases ?? 0} sub={`${money(d.monthly_rent)} rent a month`} to="/rentals/leases" />
        <Stat icon="wallet" label="Due now" value={money(d.due_now)} />
        <Stat icon="bell" label="Overdue" value={money(d.overdue)} tone={d.overdue ? 'neg' : ''} sub={d.overdue_leases ? `${d.overdue_leases} lease(s)` : 'Nothing overdue'} />
        <Stat icon="receipt" label="Collected this month" value={money(d.collected_this_month)} sub={d.to_verify ? `${d.to_verify} payment(s) to verify` : undefined} to={d.to_verify ? '/rentals/payments' : undefined} />
      </div>
      <DueTable rows={d.due || []} onChanged={reload} />
      {creating && <LeaseForm onClose={() => setCreating(false)} onSaved={() => { setCreating(false); reload(); }} />}
    </div>
  );
}

function DueTable({ rows, onChanged }) {
  const { can } = useAuth();
  const [remind, setRemind] = useState(null);
  // one line per lease: everything that tenant owes now, with one reminder button
  const groups = [];
  for (const c of rows) {
    let g = groups.find((x) => x.lease_id === c.lease_id);
    if (!g) { g = { ...c, items: [], total: 0, late: 0 }; groups.push(g); }
    g.items.push(c); g.total += c.remaining; g.late = Math.max(g.late, c.days_late); g.overdue = g.overdue || c.overdue;
  }
  groups.sort((a, b) => b.late - a.late);
  return (
    <Card title="Rent due and overdue" flush actions={<span className="muted" style={{ fontSize: 12 }}>Next 7 days and everything overdue</span>}>
      {!groups.length ? <Empty icon="check" title="Nothing is due" hint="Rent that is due soon or overdue shows here, with a one-tap reminder." /> : (
        <table className="t" data-tour="rent-due"><thead><tr><th>Tenant</th><th>Property</th><th>What is due</th><th className="num">Total</th><th>Last follow-up</th><th /></tr></thead>
          <tbody>{groups.map((g) => (
            <tr key={g.lease_id} style={g.overdue ? { background: 'var(--red-bg)' } : undefined}>
              <td><Link to={`/rentals/leases/${g.lease_id}`}><b>{g.renter}</b></Link><div className="cell-sub">{g.phone}</div></td>
              <td>{g.title}<div className="cell-sub">{g.lease_no}</div></td>
              <td>{g.items.map((c) => <div key={c.id} style={{ fontSize: 13 }}>{c.label} · {money(c.remaining)} <span className="cell-sub">{c.overdue ? `${c.days_late} day(s) late` : `due ${date(c.due_date)}`}</span></div>)}</td>
              <td className="num mono"><b>{money(g.total)}</b></td>
              <td className="cell-sub">{g.last_followup ? String(g.last_followup).slice(0, 16) : '—'}</td>
              <td className="right nowrap">{can('payments', 'create') && <><button className="btn sm success" onClick={() => setRemind({ lease_id: g.lease_id, channel: 'whatsapp', renter: g.renter, consent: !!g.whatsapp_consent_at })}>WhatsApp</button>{' '}
                <button className="btn sm" disabled={!g.email} title={g.email ? '' : 'No email address'} onClick={() => setRemind({ lease_id: g.lease_id, channel: 'email', renter: g.renter })}>Email</button></>}</td>
            </tr>))}</tbody></table>
      )}
      {remind && <RemindDialog r={remind} onClose={() => setRemind(null)} onDone={() => { setRemind(null); onChanged?.(); }} />}
    </Card>
  );
}

function RemindDialog({ r, onClose, onDone }) {
  const toast = useToast();
  const [consent, setConsent] = useState(r.consent);
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    try { await api.post(`/api/rentals/leases/${r.lease_id}/remind`, { channel: r.channel, consent }); toast('Reminder sent', 'ok'); onDone(); } catch (e) { toast(e.message, 'err'); setBusy(false); }
  };
  return (
    <Modal title={`Send a ${r.channel === 'whatsapp' ? 'WhatsApp' : 'email'} reminder`} size="sm" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy || (r.channel === 'whatsapp' && !consent)} onClick={send}>{busy ? 'Sending…' : 'Send reminder'}</button></>}>
      <div className="stack">
        <div>{r.renter} gets one message with everything due now and a link to their rent portal.</div>
        {r.channel === 'whatsapp' && <><div className="muted" style={{ fontSize: 12.5 }}>WhatsApp reminders use your approved template (Rentals &gt; Reminders).</div>
          <label className="row" style={{ gap: 8 }}><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />The tenant agreed to receive WhatsApp messages from us</label></>}
      </div>
    </Modal>
  );
}

// ------------------------------------------------------------------ leases
export function RentLeases() {
  const { can } = useAuth();
  const [status, setStatus] = useState('active');
  const [q, setQ] = useState('');
  const { data, loading, reload } = useFetch('/api/rentals/leases', { status, q: q || undefined }, [status, q]);
  const [creating, setCreating] = useState(false);
  return (
    <div className="stack">
      <PageHead title="Leases & tenants" sub="Every lease with its rent, balance and portal access.">
        {can('payments', 'create') && <button className="btn primary" onClick={() => setCreating(true)}>New lease</button>}
      </PageHead>
      <RentNav active="/rentals/leases" />
      <div className="row between wrap" style={{ gap: 8 }}>
        <Tabs value={status} onChange={setStatus} tabs={[{ key: 'active', label: 'Active' }, { key: 'ended', label: 'Ended' }, { key: 'all', label: 'All' }]} />
        <input className="input" style={{ maxWidth: 280 }} placeholder="Search tenant, phone, lease or property" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search leases" />
      </div>
      <Card flush>
        {loading && !data ? <Loading /> : !(data || []).length ? <Empty icon="home" title="No leases yet" hint="Add a lease to start raising rent and reminding tenants." /> : (
          <table className="t"><thead><tr><th>Lease</th><th>Tenant</th><th>Property</th><th className="num">Rent</th><th className="num">Overdue</th><th className="num">Due now</th><th>Portal</th></tr></thead>
            <tbody>{data.map((l) => (
              <tr key={l.id}>
                <td><Link to={`/rentals/leases/${l.id}`}><b>{l.lease_no}</b></Link><div className="cell-sub">{date(l.start_date)}{l.end_date ? ` to ${date(l.end_date)}` : ''}</div></td>
                <td><b>{l.renter}</b><div className="cell-sub">{l.phone}</div></td>
                <td>{l.title}{l.status !== 'active' && <div><StatusBadge status="ended" tone="grey" label="Ended" /></div>}</td>
                <td className="num mono">{money(l.rent)}<div className="cell-sub">{FREQ[l.frequency]}</div></td>
                <td className={`num mono ${l.overdue ? 'neg' : ''}`}>{money(l.overdue)}</td>
                <td className="num mono">{money(l.due_now)}{l.credit > 0 && <div className="cell-sub">advance {money(l.credit)}</div>}</td>
                <td>{l.has_portal ? <span className="pill green">Yes</span> : <span className="pill grey">No</span>}</td>
              </tr>))}</tbody></table>
        )}
      </Card>
      {creating && <LeaseForm onClose={() => setCreating(false)} onSaved={() => { setCreating(false); reload(); }} />}
    </div>
  );
}

function LeaseForm({ lease, onClose, onSaved }) {
  const toast = useToast();
  const nav = useNavigate();
  const editing = !!lease;
  const [newRenter, setNewRenter] = useState(false);
  const [f, setF] = useState(lease ? { ...lease, whatsapp_consent: !!lease.whatsapp_consent_at } : { frequency: 'monthly', start_date: todayIso(), grace_days: 5, collect_for: 'agency', email_reminders: true, whatsapp_reminders: true });
  const set = (k) => (e) => setF({ ...f, [k]: e?.target ? (e.target.type === 'checkbox' ? e.target.checked : e.target.value) : e });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      const body = { ...f, rent: Number(f.rent), deposit: Number(f.deposit || 0), late_fee: Number(f.late_fee || 0), grace_days: Number(f.grace_days || 0) };
      const r = editing ? await api.put(`/api/rentals/leases/${lease.id}`, body) : await api.post('/api/rentals/leases', body);
      toast(editing ? 'Lease updated' : `Lease ${r.lease_no} created`, 'ok');
      onSaved?.(r);
      if (!editing) nav(`/rentals/leases/${r.id}`);
    } catch (e) { toast(e.message, 'err'); } finally { setBusy(false); }
  };
  return (
    <Modal title={editing ? `Edit ${lease.lease_no}` : 'New lease'} size="lg" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : editing ? 'Save lease' : 'Create lease'}</button></>}>
      <div className="form-grid">
        {!editing && (newRenter ? <>
          <Field label="Tenant name" required><input className="input" value={f.renter_name || ''} onChange={set('renter_name')} /></Field>
          <Field label="Phone / WhatsApp" required hint="Phone or email is needed"><input className="input" value={f.renter_phone || ''} onChange={set('renter_phone')} placeholder="03001234567" /></Field>
          <Field label="Email"><input className="input" type="email" value={f.renter_email || ''} onChange={set('renter_email')} /></Field>
          <Field label=" "><button type="button" className="btn ghost" onClick={() => setNewRenter(false)}>Choose an existing contact instead</button></Field>
        </> : <>
          <Field label="Tenant" required className="full" hint={<button type="button" className="btn ghost sm" onClick={() => setNewRenter(true)}>+ New tenant</button>}><CustomerPicker value={f.contact_id} onChange={(v) => setF({ ...f, contact_id: v })} /></Field>
        </>)}
        <Field label="Property (from inventory)"><PropertyPicker value={f.property_id} onChange={(v) => setF({ ...f, property_id: v })} /></Field>
        <Field label="Unit / address" hint="For example Flat 3B, Gulberg Heights"><input className="input" value={f.unit || ''} onChange={set('unit')} /></Field>
        <Field label={`Rent (${cur()})`} required><input className="input" type="number" min="1" value={f.rent || ''} onChange={set('rent')} /></Field>
        <Field label="Rent is due"><select className="input" value={f.frequency} onChange={set('frequency')}>{Object.entries(FREQ).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        <Field label="Start date" required hint="Rent is due in advance on this date each period"><input className="input" type="date" value={f.start_date || ''} disabled={editing} onChange={set('start_date')} /></Field>
        <Field label="End date (optional)"><input className="input" type="date" value={f.end_date || ''} onChange={set('end_date')} /></Field>
        <Field label={`Security deposit (${cur()})`}><input className="input" type="number" min="0" value={f.deposit ?? ''} onChange={set('deposit')} /></Field>
        <Field label={`Late fee (${cur()})`} hint="Added once per late rent; 0 for none"><input className="input" type="number" min="0" value={f.late_fee ?? ''} onChange={set('late_fee')} /></Field>
        <Field label="Grace days before the late fee"><input className="input" type="number" min="0" max="60" value={f.grace_days ?? ''} onChange={set('grace_days')} /></Field>
        <Field label="Rent belongs to"><select className="input" value={f.collect_for} onChange={set('collect_for')}><option value="agency">Us (our own property)</option><option value="owner">The owner (we collect on their behalf)</option></select></Field>
        {f.collect_for === 'owner' && <Field label="Owner"><CustomerPicker value={f.owner_contact_id} onChange={(v) => setF({ ...f, owner_contact_id: v })} /></Field>}
        <Field label="Reminders" className="full"><div className="stack" style={{ gap: 6 }}>
          <label className="row" style={{ gap: 8 }}><input type="checkbox" checked={!!f.email_reminders} onChange={set('email_reminders')} />Email reminders and receipts</label>
          <label className="row" style={{ gap: 8 }}><input type="checkbox" checked={!!f.whatsapp_reminders} onChange={set('whatsapp_reminders')} />Automatic WhatsApp reminders</label>
          {f.whatsapp_reminders && <label className="row" style={{ gap: 8 }}><input type="checkbox" checked={!!f.whatsapp_consent} onChange={set('whatsapp_consent')} />The tenant agreed to receive WhatsApp messages from us (required for WhatsApp reminders)</label>}
        </div></Field>
        <Field label="Internal notes" className="full"><textarea className="textarea" rows={2} value={f.notes || ''} onChange={set('notes')} /></Field>
      </div>
    </Modal>
  );
}

// ------------------------------------------------------------------ one lease
export function RentLease() {
  const { id } = useParams();
  const { can } = useAuth();
  const toast = useToast();
  const { data, loading, reload } = useFetch(`/api/rentals/leases/${id}`, undefined, [id]);
  const [tab, setTab] = useState('charges');
  const [modal, setModal] = useState(null);
  if (loading && !data) return <Loading />;
  if (!data) return <Empty title="Lease not found" />;
  const { lease: l, charges, ledger, payments, followups } = data;
  const active = l.status === 'active';
  const portal = async () => {
    try { const r = await api.post(`/api/rentals/leases/${l.id}/portal-access`); setModal({ kind: 'portal', r }); reload(); } catch (e) { toast(e.message, 'err'); }
  };
  return (
    <div className="stack">
      <BackLink to="/rentals/leases">Leases</BackLink>
      <PageHead title={`${l.lease_no} · ${l.renter}`} sub={`${l.title} · ${money(l.rent)} ${FREQ[l.frequency].toLowerCase()}${active ? '' : ' · ended'}`}>
        {active && can('payments', 'create') && <button className="btn primary" data-tour="rent-record" onClick={() => setModal({ kind: 'pay' })}>Record payment</button>}
        {active && can('payments', 'create') && <button className="btn success" onClick={() => setModal({ kind: 'remind', channel: 'whatsapp' })}>WhatsApp reminder</button>}
        {active && can('payments', 'create') && l.email && <button className="btn" onClick={() => setModal({ kind: 'remind', channel: 'email' })}>Email reminder</button>}
        {!l.has_portal && can('customers', 'edit') && <button className="btn" data-tour="rent-portal" onClick={portal}>Give portal access</button>}
        {active && can('payments', 'edit') && <button className="btn" onClick={() => setModal({ kind: 'edit' })}>Edit</button>}
        {active && can('payments', 'create') && <button className="btn" onClick={() => setModal({ kind: 'charge' })}>Add charge</button>}
        {active && can('payments', 'edit') && <button className="btn ghost danger" onClick={() => setModal({ kind: 'end' })}>End lease</button>}
      </PageHead>
      <div className="grid g4">
        <Stat label="Overdue" value={money(l.overdue)} tone={l.overdue ? 'neg' : ''} />
        <Stat label="Due now" value={money(l.due_now)} sub={l.next_due ? `next ${date(l.next_due)}` : undefined} />
        <Stat label="Advance held" value={money(l.credit)} />
        <Stat label="Waiting to verify" value={money(l.pending)} />
      </div>
      <Card><KV items={[['Tenant', `${l.renter}${l.customer_code ? ` (${l.customer_code})` : ''}`], ['Phone', l.phone], ['Email', l.email], ['Property', l.title], ['Lease', `${date(l.start_date)}${l.end_date ? ` to ${date(l.end_date)}` : ', no end date'}`],
        ['Security deposit', money(l.deposit)], ['Late fee', l.late_fee ? `${money(l.late_fee)} after ${l.grace_days} day(s)` : 'None'], ['Rent belongs to', l.collect_for === 'owner' ? `Owner${l.owner_name ? `: ${l.owner_name}` : ''}` : 'Us'],
        ['Reminders', [l.email_reminders ? 'email' : null, l.whatsapp_reminders ? (l.whatsapp_consent_at ? 'WhatsApp' : 'WhatsApp (needs consent)') : null].filter(Boolean).join(', ') || 'Off'], ['Portal', l.has_portal ? 'Has access' : 'No access yet'], ['Notes', l.notes]].filter((x) => x[1])} /></Card>
      <Tabs value={tab} onChange={setTab} tabs={[{ key: 'charges', label: 'Open charges', count: charges.length }, { key: 'ledger', label: 'Ledger' }, { key: 'payments', label: 'Payments', count: payments.length }, { key: 'followups', label: 'Follow-ups' }]} />
      {tab === 'charges' && <Card flush>{!charges.length ? <Empty icon="check" title="All paid up" /> : (
        <table className="t"><thead><tr><th>Due</th><th>For</th><th className="num">Amount</th><th className="num">Paid</th><th>Status</th><th /></tr></thead>
          <tbody>{charges.map((c) => <tr key={c.id}><td>{date(c.due_date)}</td><td>{c.label}</td><td className="num mono">{money(c.amount)}</td><td className="num mono">{money(c.paid)}</td>
            <td><StatusBadge status={c.state} tone={STATE[c.state]?.[0]} label={STATE[c.state]?.[1]} /></td>
            <td className="right">{can('payments', 'approve') && !c.paid && <button className="btn sm ghost" onClick={() => setModal({ kind: 'waive', c })}>Waive</button>}</td></tr>)}</tbody></table>)}</Card>}
      {tab === 'ledger' && <Card flush>{!ledger.length ? <Empty title="No entries yet" /> : (
        <table className="t"><thead><tr><th>Date</th><th>Description</th><th>Receipt</th><th className="num">Charge</th><th className="num">Paid</th><th className="num">Balance</th></tr></thead>
          <tbody>{ledger.map((r) => <tr key={`${r.type}${r.id}`}><td>{date(r.date)}</td><td>{r.description}</td><td>{r.ref}</td><td className="num mono">{r.debit ? money(r.debit) : ''}</td><td className="num mono">{r.credit ? money(r.credit) : ''}</td><td className="num mono">{money(r.balance)}</td></tr>)}</tbody></table>)}</Card>}
      {tab === 'payments' && <PaymentsTable rows={payments} onChanged={reload} />}
      {tab === 'followups' && <Card flush>{!followups.length ? <Empty title="No reminders sent yet" /> : (
        <table className="t"><thead><tr><th>When</th><th>Channel</th><th>Kind</th><th>Status</th><th>By</th></tr></thead>
          <tbody>{followups.map((f) => <tr key={f.id}><td>{String(f.created_at).slice(0, 16)}</td><td>{f.channel === 'whatsapp' ? 'WhatsApp' : 'Email'}</td><td>{f.kind.replace('manual_', 'manual · ').replace('_', ' ')}</td>
            <td>{f.status === 'sent' ? <span className="pill green">Sent</span> : <span className="pill red" title={f.detail || ''}>{f.status === 'failed' ? 'Not sent' : f.status}</span>}{f.status === 'failed' && f.detail && <div className="cell-sub">{f.detail}</div>}</td><td>{f.user_name || 'Automatic'}</td></tr>)}</tbody></table>)}</Card>}

      {modal?.kind === 'pay' && <RecordPayment lease={l} charges={charges} onClose={() => setModal(null)} onDone={() => { setModal(null); reload(); }} />}
      {modal?.kind === 'edit' && <LeaseForm lease={l} onClose={() => setModal(null)} onSaved={() => { setModal(null); reload(); }} />}
      {modal?.kind === 'charge' && <AddCharge lease={l} onClose={() => setModal(null)} onDone={() => { setModal(null); reload(); }} />}
      {modal?.kind === 'remind' && <RemindDialog r={{ lease_id: l.id, channel: modal.channel, renter: l.renter, consent: !!l.whatsapp_consent_at }} onClose={() => setModal(null)} onDone={() => { setModal(null); reload(); }} />}
      {modal?.kind === 'portal' && <Modal title="Portal access" size="sm" onClose={() => setModal(null)} footer={<button className="btn primary" onClick={() => setModal(null)}>Done</button>}>
        {modal.r.exists ? <div>{l.renter} already has portal access.</div> : <div className="stack"><div>Share these with {l.renter}. They sign in at <b>{window.location.origin}/portal/login</b> and see their rent, ledger and receipts.</div>
          <KV items={[['Login', modal.r.login], ['Temporary password', modal.r.password]]} /><div className="muted" style={{ fontSize: 12.5 }}>The password is shown only once.</div></div>}
      </Modal>}
      {modal?.kind === 'waive' && <ConfirmDialog reason title="Waive this charge?" message={`${modal.c.label}: ${money(modal.c.amount)} will no longer be owed.`} confirmLabel="Waive" onCancel={() => setModal(null)}
        onConfirm={async (reason) => { try { await api.post(`/api/rentals/charges/${modal.c.id}/waive`, { reason }); setModal(null); reload(); } catch (e) { toast(e.message, 'err'); } }} />}
      {modal?.kind === 'end' && <ConfirmDialog danger reason title="End this lease?" message="Rent stops after today. Unpaid rent for later periods is cancelled; anything already owed stays on the ledger." confirmLabel="End lease" onCancel={() => setModal(null)}
        onConfirm={async (reason) => { try { await api.post(`/api/rentals/leases/${l.id}/end`, { reason }); setModal(null); reload(); } catch (e) { toast(e.message, 'err'); } }} />}
    </div>
  );
}

function RecordPayment({ lease, charges, onClose, onDone }) {
  const toast = useToast();
  const { treasury } = useLookups();
  const open = charges.filter((c) => !['in_process', 'verifying'].includes(c.state));
  const [sel, setSel] = useState(open.filter((c) => c.days <= 0).map((c) => c.id));
  const total = open.filter((c) => sel.includes(c.id)).reduce((a, c) => a + c.remaining, 0);
  const [f, setF] = useState({ method: 'Cash', amount: '', paid_date: todayIso(), txn_id: '', bank: '', cheque_no: '', account_id: '' });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const acct = f.account_id || treasury.find((a) => (f.method === 'Cash' ? a.subtype === 'cash' : ['bank', 'online'].includes(a.subtype)))?.id || '';
  const save = async () => {
    try { await api.post(`/api/rentals/leases/${lease.id}/payments`, { ...f, amount: Number(f.amount || total), account_id: Number(acct), charge_ids: sel }); toast('Payment recorded and receipt issued', 'ok'); onDone(); } catch (e) { toast(e.message, 'err'); }
  };
  return (
    <Modal title={`Record payment · ${lease.renter}`} size="lg" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!acct || !(Number(f.amount || total) > 0)} onClick={save}>Issue receipt</button></>}>
      <div className="stack">
        {open.length > 0 && <table className="t"><tbody>{open.map((c) => (
          <tr key={c.id}><td style={{ width: 28 }}><input type="checkbox" aria-label={c.label} checked={sel.includes(c.id)} onChange={() => setSel(sel.includes(c.id) ? sel.filter((x) => x !== c.id) : [...sel, c.id])} /></td>
            <td>{c.label}<div className="cell-sub">due {date(c.due_date)}</div></td><td className="num mono">{money(c.remaining)}</td></tr>))}</tbody></table>}
        <div className="form-grid">
          <Field label={`Amount received (${cur()})`} required hint={`Selected: ${money(total)}. Anything extra is kept as advance rent.`}><input className="input" type="number" min="1" value={f.amount} placeholder={String(total || '')} onChange={set('amount')} /></Field>
          <Field label="Date received"><input className="input" type="date" max={todayIso()} value={f.paid_date} onChange={set('paid_date')} /></Field>
          <Field label="Method"><select className="input" value={f.method} onChange={set('method')}>{METHODS.map((m) => <option key={m}>{m}</option>)}</select></Field>
          <Field label="Deposited to" required><select className="input" value={acct} onChange={set('account_id')}><option value="">Select account…</option>{treasury.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></Field>
          {(ONLINE.includes(f.method) || f.method === 'Cheque') && <Field label="Bank / channel" required><input className="input" value={f.bank} onChange={set('bank')} /></Field>}
          {ONLINE.includes(f.method) && <Field label="Transaction ID" required><input className="input" value={f.txn_id} onChange={set('txn_id')} /></Field>}
          {f.method === 'Cheque' && <Field label="Cheque no." required><input className="input" value={f.cheque_no} onChange={set('cheque_no')} /></Field>}
        </div>
      </div>
    </Modal>
  );
}

function AddCharge({ lease, onClose, onDone }) {
  const toast = useToast();
  const [f, setF] = useState({ kind: 'other', note: '', amount: '', due_date: todayIso() });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal title={`Add a charge · ${lease.lease_no}`} size="sm" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" onClick={async () => { try { await api.post(`/api/rentals/leases/${lease.id}/charges`, { ...f, amount: Number(f.amount) }); onDone(); } catch (e) { toast(e.message, 'err'); } }}>Add charge</button></>}>
      <div className="stack">
        <Field label="Type"><select className="input" value={f.kind} onChange={set('kind')}><option value="other">Other charge (maintenance, bills…)</option><option value="late_fee">Late fee</option></select></Field>
        <Field label="What is it for" required><input className="input" value={f.note} onChange={set('note')} placeholder="Electricity bill, November" /></Field>
        <Field label={`Amount (${cur()})`} required><input className="input" type="number" min="1" value={f.amount} onChange={set('amount')} /></Field>
        <Field label="Due date"><input className="input" type="date" value={f.due_date} onChange={set('due_date')} /></Field>
      </div>
    </Modal>
  );
}

// ------------------------------------------------------------------ payments to verify
function PaymentsTable({ rows, onChanged }) {
  const { can } = useAuth();
  const toast = useToast();
  const { treasury } = useLookups();
  const [approve, setApprove] = useState(null);
  const [f, setF] = useState({});
  const [reject, setReject] = useState(null);
  const [voiding, setVoiding] = useState(null);
  const canAct = can('payments', 'create');
  const open = (p) => { setApprove(p); setF({ account_id: String(treasury.find((a) => (p.method === 'Cash' ? a.subtype === 'cash' : ['bank', 'online'].includes(a.subtype)))?.id || ''), verified_channel: p.method === 'Easypaisa' ? 'Easypaisa account' : p.method === 'JazzCash' ? 'JazzCash account' : p.method === 'Cash' ? 'Cash received' : 'Bank portal', verified_ref: p.txn_id || '', amount: String(p.amount), received_date: p.paid_date || todayIso() }); };
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  if (!rows.length) return <Card><Empty icon="check" title="Nothing here" hint="Payments tenants report from their portal appear here for you to verify." /></Card>;
  return (
    <Card flush>
      <table className="t"><thead><tr><th>Reference</th><th>Tenant</th><th>Payment &amp; proof</th><th className="num">Amount</th><th>Status</th><th /></tr></thead>
        <tbody>{rows.map((p) => (
          <tr key={p.id}>
            <td className="nowrap"><b>{p.ref}</b><div className="cell-sub">{date(p.created_at)} · paid {date(p.paid_date)}</div><div className="cell-sub">{p.source === 'portal' ? 'Reported on the portal' : p.source === 'online' ? 'Paid online' : 'Recorded by staff'}</div></td>
            <td><Link to={`/rentals/leases/${p.lease_id}`}><b>{p.renter}</b></Link><div className="cell-sub">{p.lease_no} · {p.title}</div></td>
            <td>{p.method}<div className="cell-sub">{[p.txn_id, p.bank, p.cheque_no].filter(Boolean).join(' · ')}</div>{p.note && <div className="cell-sub">“{p.note}”</div>}
              {p.has_slip && <a className="pill grey" href={`/api/rentals/payments/${p.id}/slip`} target="_blank" rel="noreferrer">Slip</a>}</td>
            <td className="num mono">{money(p.received_amount ?? p.amount)}{p.unapplied > 0 && <div className="cell-sub">advance {money(p.unapplied)}</div>}</td>
            <td><StatusBadge status={p.status} tone={PAY_TONE[p.status]} label={PAY_LABEL[p.status]} />{p.receipt_no && <div className="cell-sub">{p.receipt_no}</div>}{p.verified_channel && <div className="cell-sub">verified on {p.verified_channel}</div>}{(p.reject_reason || p.void_reason) && <div className="cell-sub">{p.reject_reason || p.void_reason}</div>}</td>
            <td className="right"><div className="row" style={{ gap: 4, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
              {p.status === 'pending' && canAct && <button className="btn sm" onClick={async () => { try { await api.post(`/api/rentals/payments/${p.id}/verifying`); onChanged(); } catch (e) { toast(e.message, 'err'); } }}>Under verification</button>}
              {['pending', 'verifying'].includes(p.status) && canAct && <button className="btn sm primary" onClick={() => open(p)}>Mark paid</button>}
              {['pending', 'verifying'].includes(p.status) && canAct && <button className="btn sm ghost danger" onClick={() => setReject(p)}>Decline</button>}
              {p.receipt_no && <button className="btn sm" onClick={() => download(`/api/rentals/payments/${p.id}/pdf`, {}, `rent-receipt-${p.receipt_no}.pdf`).catch(errMsg(toast))}>Receipt</button>}
              {p.status === 'approved' && can('payments', 'approve') && <button className="btn sm ghost danger" onClick={() => setVoiding(p)}>Void</button>}
            </div></td>
          </tr>))}</tbody></table>
      {approve && (
        <Modal title={`Mark paid · ${approve.ref}`} size="lg" onClose={() => setApprove(null)} footer={<><button className="btn" onClick={() => setApprove(null)}>Cancel</button><button className="btn primary" disabled={!f.account_id || !f.verified_channel} onClick={async () => { try { await api.post(`/api/rentals/payments/${approve.id}/approve`, { ...f, account_id: Number(f.account_id), amount: Number(f.amount) }); toast('Marked paid — receipt issued and the tenant was notified', 'ok'); setApprove(null); onChanged(); } catch (e) { toast(e.message, 'err'); } }}>Issue receipt &amp; mark paid</button></>}>
          <div className="stack">
            <div><b>{approve.renter}</b> reports <b>{money(approve.amount)}</b> by {approve.method}{approve.txn_id ? ` (${approve.txn_id})` : ''} for {approve.lease_no}. Check the bank portal or the wallet first.</div>
            <div className="form-grid">
              <Field label="Verified on" required><select className="input" value={f.verified_channel} onChange={set('verified_channel')}>{CHANNELS.map((c) => <option key={c}>{c}</option>)}</select></Field>
              <Field label="Reference seen"><input className="input" value={f.verified_ref} onChange={set('verified_ref')} /></Field>
              <Field label={`Amount received (${cur()})`} required><input className="input" type="number" min="1" value={f.amount} onChange={set('amount')} /></Field>
              <Field label="Date received"><input className="input" type="date" max={todayIso()} value={f.received_date} onChange={set('received_date')} /></Field>
              <Field label="Deposited to" required className="full"><select className="input" value={f.account_id} onChange={set('account_id')}><option value="">Select account…</option>{treasury.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></Field>
            </div>
          </div>
        </Modal>
      )}
      {reject && <ConfirmDialog danger reason title="Decline this payment?" message={`Tell ${reject.renter} why the ${money(reject.amount)} payment could not be confirmed.`} confirmLabel="Decline" onCancel={() => setReject(null)}
        onConfirm={async (reason) => { try { await api.post(`/api/rentals/payments/${reject.id}/reject`, { reason }); setReject(null); onChanged(); } catch (e) { toast(e.message, 'err'); } }} />}
      {voiding && <ConfirmDialog danger reason title={`Void receipt ${voiding.receipt_no}?`} message="The charges it paid open again and the accounting entries are reversed." confirmLabel="Void receipt" onCancel={() => setVoiding(null)}
        onConfirm={async (reason) => { try { await api.post(`/api/rentals/payments/${voiding.id}/void`, { reason }); setVoiding(null); onChanged(); } catch (e) { toast(e.message, 'err'); } }} />}
    </Card>
  );
}

export function RentPayments() {
  const [status, setStatus] = useState('open');
  const { data, loading, reload } = useFetch('/api/rentals/payments', { status }, [status]);
  return (
    <div className="stack">
      <PageHead title="Rent payments" sub="Payments tenants report from their portal. Check the proof against the bank or wallet, then mark it paid: the receipt is issued and the tenant's ledger updates." />
      <RentNav active="/rentals/payments" />
      <Tabs value={status} onChange={setStatus} tabs={[{ key: 'open', label: 'To verify', count: data?.open }, { key: 'approved', label: 'Paid' }, { key: 'rejected', label: 'Declined' }, { key: 'all', label: 'All' }]} />
      {loading && !data ? <Loading /> : <div data-tour="rent-verify"><PaymentsTable rows={data?.rows || []} onChanged={reload} /></div>}
    </div>
  );
}

// ------------------------------------------------------------------ reminder settings
export function RentSettings() {
  const { can } = useAuth();
  const toast = useToast();
  const { data, reload } = useFetch('/api/rentals/settings');
  const [f, setF] = useState(null);
  if (!data) return <Loading />;
  const s = f || data.settings;
  const set = (k, v) => setF({ ...s, [k]: v });
  const tpl = data.templates.find((t) => t.name === s.whatsapp_template);
  const save = async () => { try { await api.put('/api/rentals/settings', s); toast('Saved', 'ok'); setF(null); reload(); } catch (e) { toast(e.message, 'err'); } };
  return (
    <div className="stack">
      <PageHead title="Rent reminders" sub="When tenants are reminded, and how.">{can('settings', 'edit') && <button className="btn primary" disabled={!f} onClick={save}>Save</button>}</PageHead>
      <RentNav active="/rentals/settings" />
      <Card title="Schedule">
        <div className="form-grid">
          <Field label="Raise rent this many days before it is due" hint="Tenants see it on their portal from then"><input className="input" type="number" min="0" max="60" value={s.lead_days} onChange={(e) => set('lead_days', e.target.value)} /></Field>
          <Field label="Remind this many days before the due date" hint="0 for no early reminder"><input className="input" type="number" min="0" max="30" value={s.remind_before} onChange={(e) => set('remind_before', e.target.value)} /></Field>
          <Field label="Remind on the due date"><Toggle value={!!s.remind_on_due} onChange={(v) => set('remind_on_due', v)} /></Field>
          <Field label="While overdue, remind every N days" hint="The first overdue day, then every N days. 0 for no overdue reminders"><input className="input" type="number" min="0" max="60" value={s.overdue_every} onChange={(e) => set('overdue_every', e.target.value)} /></Field>
        </div>
      </Card>
      <Card title="Email">
        <div className="row between"><div>Send email reminders and receipts<div className="muted" style={{ fontSize: 12.5 }}>From your verified sender in Settings &gt; Email. Tenants can be switched off one by one on their lease.</div></div><Toggle value={!!s.email} onChange={(v) => set('email', v)} /></div>
      </Card>
      <Card title="WhatsApp" >
        <div className="stack" data-tour="rent-whatsapp">
          <Field label="Automatic WhatsApp reminders"><select className="input" value={s.whatsapp_mode} onChange={(e) => set('whatsapp_mode', e.target.value)}>
            <option value="auto">Automatic on schedule, plus the one-tap Send button</option><option value="manual">Only when staff press Send</option><option value="off">Off</option></select></Field>
          <div className="muted" style={{ fontSize: 12.5 }}>WhatsApp only allows reminders through a template approved in your Botlinkd account, sent to tenants who agreed to receive messages (tick it on the lease). A tenant who replies STOP is never messaged again.</div>
          {!data.templates.length ? <div className="alert warn">No approved templates yet. Add one in Settings &gt; WhatsApp and tick Approved, for example rent_reminder: “Dear {'{{1}}'}, your rent of {'{{2}}'} for {'{{4}}'} is due on {'{{3}}'}.”</div> : <>
            <Field label="Template"><select className="input" value={s.whatsapp_template} onChange={(e) => { const t = data.templates.find((x) => x.name === e.target.value); setF({ ...s, whatsapp_template: e.target.value, whatsapp_language: t?.language || '', whatsapp_values: (t?.params || []).map((_, i) => s.whatsapp_values[i] || Object.keys(data.value_fields)[i] || 'name') }); }}>
              <option value="">Choose…</option>{data.templates.map((t) => <option key={`${t.name}/${t.language}`} value={t.name}>{t.name} ({t.language})</option>)}</select></Field>
            {tpl && <>{tpl.preview && <div className="card" style={{ padding: 10, background: 'var(--surface-2)', whiteSpace: 'pre-wrap' }}>{tpl.preview}</div>}
              <div className="form-grid">{tpl.params.map((p, i) => (
                <Field key={i} label={`{{${i + 1}}} ${p}`}><select className="input" value={s.whatsapp_values[i] || ''} onChange={(e) => { const v = [...s.whatsapp_values]; v[i] = e.target.value; set('whatsapp_values', v); }}>
                  {Object.entries(data.value_fields).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>))}</div></>}
          </>}
        </div>
      </Card>
    </div>
  );
}
