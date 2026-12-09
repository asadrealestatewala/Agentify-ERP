import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { BackLink, Card, ConfirmDialog, Empty, Field, KV, Loading, Modal, PageHead, Stat, StatusBadge, Tabs, Toggle } from '../components/ui.jsx';
import CustomerPicker from '../components/CustomerPicker.jsx';
import { useDraftReopen, useFormDraft } from '../components/Drafts.jsx';
import PropertyPicker from '../components/PropertyPicker.jsx';
import { DocumentsPanel } from '../components/Uploaders.jsx';
import { PORTIONS } from '../../../shared/rentPortions.js';
import { api, download, isQueued } from '../api.js';
import { useAuth, useFetch, useLookups, useToast } from '../context.jsx';
import { date, money, cur, getRegion } from '../format.js';
import DeleteLinksDialog, { checkThenDelete } from '../components/DeleteLinks.jsx';
import AgreementPanel from '../components/AgreementPanel.jsx';

/** Rent collection for agencies: leases, rent charges, the tenant ledger, payments to verify and reminders. */
const FREQ = { monthly: 'Monthly', quarterly: 'Quarterly', half_yearly: 'Every 6 months', yearly: 'Yearly' };
const METHODS = ['Cash', 'Bank Transfer', 'Online Transfer', 'JazzCash', 'Easypaisa', 'Cheque', 'Other'];
const ONLINE = ['Bank Transfer', 'Online Transfer', 'JazzCash', 'Easypaisa'];
const PAY_TONE = { pending: 'blue', verifying: 'purple', approved: 'green', rejected: 'red', void: 'grey' };
const PAY_LABEL = { pending: 'In process', verifying: 'Under verification', approved: 'Paid', rejected: 'Declined', void: 'Void' };
const STATE = { overdue: ['red', 'Overdue'], due: ['amber', 'Due soon'], upcoming: ['grey', 'Upcoming'], in_process: ['blue', 'In process'], verifying: ['purple', 'Under verification'] };
const CHANNELS = ['Bank portal', 'Easypaisa account', 'JazzCash account', 'Other wallet', 'Cash received', 'Bank statement', 'Other'];
const todayIso = () => new Date().toLocaleDateString('en-CA');
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const monthName = (m) => (m ? `${MONTH_NAMES[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}` : '');
const addYearMonth = (d, n) => { const [y, m] = d.split('-').map(Number); const t = y * 12 + (m - 1) + n; return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`; };
const errMsg = (toast) => (e) => toast(e.message, 'err');

export function RentNav({ active }) {
  const nav = useNavigate();
  return <Tabs value={active} onChange={(k) => nav(k)} tabs={[{ key: '/rentals', label: 'Overview' }, { key: '/rentals/register', label: 'Rent register' }, { key: '/rentals/leases', label: 'Leases & tenants' }, { key: '/rentals/owners', label: 'Owners' }, { key: '/rentals/payments', label: 'Payments to verify' }, { key: '/rentals/settings', label: 'Settings' }]} />;
}

// ------------------------------------------------------------------ overview + follow-up list
export default function RentalsOverview() {
  const { can } = useAuth();
  const { data, loading, reload } = useFetch('/api/rentals/overview');
  const [creating, setCreating] = useState(false);
  useDraftReopen('lease-new', () => setCreating(true));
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
      {(d.expiring?.length > 0 || d.raises?.length > 0) && <div className="grid g2">
        {d.expiring?.length > 0 && <Card title="Agreements ending soon" flush actions={<span className="muted" style={{ fontSize: 12 }}>Next 60 days</span>}>
          <table className="t" data-tour="rent-expiry"><tbody>{d.expiring.map((x) => <tr key={x.id}><td><Link to={`/rentals/leases/${x.id}`}><b>{x.renter}</b></Link><div className="cell-sub">{x.title}</div></td>
            <td className="right">{date(x.expiry)}<div className={`cell-sub ${x.days < 0 ? 'neg' : ''}`}>{x.days < 0 ? `ended ${-x.days} day(s) ago` : x.days === 0 ? 'today' : `in ${x.days} day(s)`}</div></td></tr>)}</tbody></table></Card>}
        {d.raises?.length > 0 && <Card title="Yearly rent increases" flush actions={<span className="muted" style={{ fontSize: 12 }}>This month and next</span>}>
          <table className="t"><tbody>{d.raises.map((x) => <tr key={x.id}><td><Link to={`/rentals/leases/${x.id}`}><b>{x.renter}</b></Link><div className="cell-sub">{x.title}</div></td>
            <td className="right mono">{money(x.rent)} → <b>{money(x.new_rent)}</b><div className="cell-sub">{x.raise_percent}% from {monthName(x.next_raise)}</div></td></tr>)}</tbody></table></Card>}
      </div>}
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
  useDraftReopen('lease-new', () => setCreating(true));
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

export function LeaseForm({ lease, onClose, onSaved }) {
  const toast = useToast();
  const nav = useNavigate();
  const { treasury } = useLookups();
  const editing = !!lease;
  const [newRenter, setNewRenter] = useState(false);
  const { data: cfg } = useFetch(editing ? null : '/api/rentals/settings');
  const [f, setF] = useState(lease ? { ...lease, whatsapp_consent: !!lease.whatsapp_consent_at, due_next_month: !!lease.due_next_month, renter_cnic: lease.cnic || '' } : { frequency: 'monthly', start_date: todayIso(), grace_days: 5, collect_for: 'agency', email_reminders: true, whatsapp_reminders: true, pay_route: 'agency' });
  const [seeded, setSeeded] = useState(editing);
  if (!seeded && cfg?.settings) {
    const d = cfg.settings;
    setSeeded(true);
    setF((x) => ({ ...x, due_day: d.default_due_day || '', due_next_month: !!d.default_due_next_month, raise_percent: d.default_raise_percent || '', grace_days: d.default_grace_days ?? 5, mgmt_fee_pct: d.default_mgmt_fee_pct || '' }));
  }
  const set = (k) => (e) => setF({ ...f, [k]: e?.target ? (e.target.type === 'checkbox' ? e.target.checked : e.target.value) : e });
  const ud = f.unit_details || {};
  const setU = (k) => (e) => setF({ ...f, unit_details: { ...ud, [k]: e.target.value } });
  const { can } = useAuth();
  const [newProp, setNewProp] = useState(false);
  const [busy, setBusy] = useState(false);
  const draft = useFormDraft({ id: 'lease-new', label: 'New lease', popup: true, enabled: !editing, value: { f, newRenter },
    apply: (x) => { setSeeded(true); if (x.f) setF(x.f); setNewRenter(!!x.newRenter); } });
  const save = async () => {
    setBusy(true);
    try {
      const body = { ...f, rent: Number(f.rent), deposit: Number(f.deposit || 0), late_fee: Number(f.late_fee || 0), grace_days: Number(f.grace_days || 0), due_day: Number(f.due_day || 0), raise_percent: Number(f.raise_percent || 0),
        mgmt_fee_pct: Number(f.mgmt_fee_pct || 0), commission_tenant: Number(f.commission_tenant || 0), commission_owner: Number(f.commission_owner || 0), opening_balance: Number(f.opening_balance || 0), default_account_id: Number(f.default_account_id || 0) || null };
      // names and email shown on the lease are read-only here; sending them back would re-check another person's name
      if (editing) for (const k of ['owner_name', 'agent_name', 'renter', 'email', 'whatsapp', 'phone']) delete body[k];
      const r = editing ? await api.put(`/api/rentals/leases/${lease.id}`, body) : await api.post('/api/rentals/leases', body);
      toast(editing ? 'Lease updated' : `Lease ${r.lease_no} created`, 'ok');
      draft.clear();
      onSaved?.(r);
      if (!editing) nav(`/rentals/leases/${r.id}`);
    } catch (e) { toast(e.message, 'err'); } finally { setBusy(false); }
  };
  return (
    <Modal title={editing ? `Edit ${lease.lease_no}` : 'New lease'} size="lg" onClose={onClose} draft={draft} footer={<><button className="btn" onClick={() => draft.cancel(onClose)}>Cancel</button><button className="btn primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : editing ? 'Save lease' : 'Create lease'}</button></>}>
      <div className="form-grid">
        {!editing && (newRenter ? <>
          <Field label="Tenant name" required><input className="input" value={f.renter_name || ''} onChange={set('renter_name')} /></Field>
          <Field label="Phone / WhatsApp" required hint="Phone or email is needed"><input className="input" value={f.renter_phone || ''} onChange={set('renter_phone')} placeholder="03001234567" /></Field>
          <Field label="Email"><input className="input" type="email" value={f.renter_email || ''} onChange={set('renter_email')} /></Field>
          <Field label=" "><button type="button" className="btn ghost" onClick={() => setNewRenter(false)}>Choose an existing contact instead</button></Field>
        </> : <>
          <Field label="Tenant" required className="full" hint={<button type="button" className="btn ghost sm" onClick={() => setNewRenter(true)}>+ New tenant</button>}><CustomerPicker value={f.contact_id} onChange={(v) => setF({ ...f, contact_id: v })} /></Field>
        </>)}
        <Field label="Tenant details" className="full"><div className="form-grid" data-tour="rent-tenant-details">
          <Field label="CNIC / ID number" hint="Saved on the tenant's record"><input className="input" value={f.renter_cnic || ''} onChange={set('renter_cnic')} placeholder="12345-1234567-1" /></Field>
          <Field label="Occupation / business"><input className="input" value={f.occupation || ''} onChange={set('occupation')} placeholder="Restaurant, government job…" /></Field>
          <Field label="Emergency contact name"><input className="input" value={f.emergency_name || ''} onChange={set('emergency_name')} /></Field>
          <Field label="Emergency contact phone"><input className="input" value={f.emergency_phone || ''} onChange={set('emergency_phone')} /></Field>
          <Field label="Family members / people living there" className="full" hint="Name, relation and CNIC, one per line"><textarea className="textarea" rows={3} value={f.family_members || ''} onChange={set('family_members')} placeholder={'Ayesha, wife, 12345-1234567-2\nAli, son (12)'} /></Field>
        </div></Field>
        <Field label="Property (from inventory, optional)" hint={can('properties', 'create') ? <button type="button" className="btn ghost sm" onClick={() => setNewProp(true)}>+ Add a new property</button> : 'Or just type the unit / address'}>
          <PropertyPicker key={f.property_id || 'none'} value={f.property_id} onChange={(v) => setF({ ...f, property_id: v })} /></Field>
        <Field label="Unit / address" hint="For example Flat 3B, Gulberg Heights"><input className="input" value={f.unit || ''} onChange={set('unit')} /></Field>
        <Field label="What is rented (optional)" className="full"><div className="form-grid" data-tour="rent-unit-details">
          <Field label="Portion"><select className="input" value={ud.portion || ''} onChange={setU('portion')}><option value="">—</option>{PORTIONS.map((p) => <option key={p}>{p}</option>)}</select></Field>
          <Field label="Size"><input className="input" value={ud.size || ''} onChange={setU('size')} placeholder="For example 1,200 sq ft" /></Field>
          <Field label="Bedrooms"><input className="input" value={ud.bedrooms || ''} onChange={setU('bedrooms')} /></Field>
          <Field label="Furnishing"><select className="input" value={ud.furnished || ''} onChange={setU('furnished')}><option value="">—</option><option>Unfurnished</option><option>Semi-furnished</option><option>Furnished</option></select></Field>
          <Field label="Electricity meter / reference no."><input className="input" value={ud.electricity_meter || ''} onChange={setU('electricity_meter')} /></Field>
          <Field label="Gas meter / consumer no."><input className="input" value={ud.gas_meter || ''} onChange={setU('gas_meter')} /></Field>
          <Field label="Water connection"><input className="input" value={ud.water_meter || ''} onChange={setU('water_meter')} /></Field>
          <Field label="Keys handed over"><input className="input" value={ud.keys || ''} onChange={setU('keys')} placeholder="3 keys, 1 gate remote" /></Field>
          <Field label="Parking"><input className="input" value={ud.parking || ''} onChange={setU('parking')} /></Field>
          <Field label="Other details" className="full"><input className="input" value={ud.other || ''} onChange={setU('other')} placeholder="2 ACs, geyser, separate entrance…" /></Field>
          <div className="muted full" style={{ fontSize: 12.5 }}>Property pictures and meter photos go on the lease's Documents tab after you save.</div>
        </div></Field>
        <Field label={`Rent (${cur()})`} required><input className="input" type="number" min="1" value={f.rent || ''} onChange={set('rent')} /></Field>
        <Field label="Rent is due"><select className="input" value={f.frequency} onChange={set('frequency')}>{Object.entries(FREQ).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        <Field label="Start date" required hint="The first rent period starts on this date"><input className="input" type="date" value={f.start_date || ''} disabled={editing} onChange={set('start_date')} /></Field>
        <Field label="Rent is due on" hint="Day of the month; blank for the start day of each period"><div className="row" style={{ gap: 6 }} data-tour="rent-due-day">
          <input className="input" style={{ maxWidth: 80 }} type="number" min="0" max="28" placeholder="Day" aria-label="Due day of the month" value={f.due_day || ''} onChange={set('due_day')} />
          <select className="input" aria-label="Which month" value={f.due_next_month ? '1' : '0'} onChange={(e) => setF({ ...f, due_next_month: e.target.value === '1' })}><option value="0">of the same month</option><option value="1">of the following month</option></select></div></Field>
        <Field label="Agreement expiry" hint="You are reminded 60, 30 and 7 days before"><input className="input" type="date" value={f.agreement_expiry || ''} onChange={set('agreement_expiry')} /></Field>
        <Field label="Notice either side (months)" hint="Printed on the tenancy agreement"><input className="input" type="number" min="0" max="24" value={f.notice_months ?? ''} placeholder="2" onChange={set('notice_months')} /></Field>
        {getRegion()?.isPK !== false && <Field label="Police registration" className="full"><div className="form-grid" data-tour="rent-police">
          <Field label="Status"><select className="input" value={f.police_status || ''} onChange={set('police_status')}><option value="">Not tracked</option>{Object.entries(POLICE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
          <Field label="Police station"><input className="input" value={f.police_station || ''} onChange={set('police_station')} /></Field>
          <Field label="Registration / receipt no."><input className="input" value={f.police_ref || ''} onChange={set('police_ref')} /></Field>
          <Field label="Date registered"><input className="input" type="date" value={f.police_date || ''} onChange={set('police_date')} /></Field>
          {f.police_status === 'pending' && <div className="muted full" style={{ fontSize: 12.5 }}>You are reminded 3, 10 and 30 days after the start date while it is pending.</div>}
        </div></Field>}
        <Field label="End date (optional)" hint="Rent stops after this date"><input className="input" type="date" value={f.end_date || ''} onChange={set('end_date')} /></Field>
        <Field label="Yearly increase (%)" hint="For example 10; 0 for none"><input className="input" type="number" min="0" max="100" step="0.5" value={f.raise_percent ?? ''} onChange={set('raise_percent')} /></Field>
        {Number(f.raise_percent) > 0 && <Field label="Next increase from" hint="Default: one year after the start"><input className="input" type="month" value={f.next_raise || (f.start_date ? addYearMonth(f.start_date, 12) : '')} onChange={set('next_raise')} /></Field>}
        <Field label={`Security deposit (${cur()})`}><input className="input" type="number" min="0" value={f.deposit ?? ''} onChange={set('deposit')} /></Field>
        <Field label={`Late fee (${cur()})`} hint="Added once per late rent; 0 for none"><input className="input" type="number" min="0" value={f.late_fee ?? ''} onChange={set('late_fee')} /></Field>
        <Field label="Grace days before the late fee"><input className="input" type="number" min="0" max="60" value={f.grace_days ?? ''} onChange={set('grace_days')} /></Field>
        <Field label="Rent belongs to" hint={editing && f.collect_for === 'owner' ? 'To remove the owner from this lease, choose Us' : undefined}><select className="input" value={f.collect_for} onChange={set('collect_for')}><option value="agency">Us (our own property)</option><option value="owner">The owner (we collect on their behalf)</option></select></Field>
        {f.collect_for === 'owner' && <Field label="Owner" required><CustomerPicker value={f.owner_contact_id} onChange={(v) => setF({ ...f, owner_contact_id: v })} /></Field>}
        {f.collect_for === 'owner' && <Field label="Rent usually goes"><select className="input" value={f.pay_route || 'agency'} onChange={set('pay_route')}><option value="agency">To us (we pass it on to the owner)</option><option value="owner_direct">Straight to the owner</option></select></Field>}
        <Field label="Usually received in" hint="Picked first when you record rent"><select className="input" value={f.default_account_id || ''} onChange={set('default_account_id')}><option value="">Any account</option>{treasury.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></Field>
        <Field label="Our earnings" className="full"><div className="form-grid" data-tour="rent-earnings">
          {!editing && <Field label={`Letting commission from the tenant (${cur()})`} hint="Added once to the tenant's ledger"><input className="input" type="number" min="0" value={f.commission_tenant ?? ''} onChange={set('commission_tenant')} /></Field>}
          {!editing && f.collect_for === 'owner' && <Field label={`Letting commission from the owner (${cur()})`} hint="Deducted once from the owner's account"><input className="input" type="number" min="0" value={f.commission_owner ?? ''} onChange={set('commission_owner')} /></Field>}
          {f.collect_for === 'owner' && <Field label="Management fee (% of rent)" hint="Deducted from the owner's rent each time it is paid"><input className="input" type="number" min="0" max="100" step="0.5" value={f.mgmt_fee_pct ?? ''} onChange={set('mgmt_fee_pct')} /></Field>}
          {!editing && <Field label={`Opening balance (${cur()})`} hint="What the tenant already owed before this lease was entered"><input className="input" type="number" min="0" value={f.opening_balance ?? ''} onChange={set('opening_balance')} /></Field>}
        </div></Field>
        <Field label="Reminders" className="full"><div className="stack" style={{ gap: 6 }}>
          <label className="row" style={{ gap: 8 }}><input type="checkbox" checked={!!f.email_reminders} onChange={set('email_reminders')} />Email reminders and receipts</label>
          <label className="row" style={{ gap: 8 }}><input type="checkbox" checked={!!f.whatsapp_reminders} onChange={set('whatsapp_reminders')} />Automatic WhatsApp reminders</label>
          {f.whatsapp_reminders && <label className="row" style={{ gap: 8 }}><input type="checkbox" checked={!!f.whatsapp_consent} onChange={set('whatsapp_consent')} />The tenant agreed to receive WhatsApp messages from us (required for WhatsApp reminders)</label>}
        </div></Field>
        <Field label="Internal notes" className="full"><textarea className="textarea" rows={2} value={f.notes || ''} onChange={set('notes')} /></Field>
      </div>
      {newProp && <QuickProperty unit={f.unit} onClose={() => setNewProp(false)} onSaved={(p) => { setNewProp(false); setF((x) => ({ ...x, property_id: p.id, unit: x.unit || p.address || '', unit_details: { ...(x.unit_details || {}), portion: (x.unit_details || {}).portion || p.portion || '' } })); }} />}
    </Modal>
  );
}

const AREA_LABEL = { sqft: 'Sq Ft', sqm: 'Sq M', sqyd: 'Sq Yd', acre: 'Acre', hectare: 'Hectare' };
/** Area units of the workspace's country, as the Add property form offers them. */
const areaUnits = () => { const c = getRegion().config; return (c.area_units || ['sqft']).map((u) => AREA_LABEL[u] || u.charAt(0).toUpperCase() + u.slice(1)); };

/** Add a rental property to the inventory without leaving the lease (no project needed). */
function QuickProperty({ unit, onClose, onSaved }) {
  const toast = useToast();
  const [p, setP] = useState({ title: unit || '', property_type: 'Houses', portion: '', address: unit || '', city: '', area_size: '', unit: areaUnits()[0] });
  const set = (k) => (e) => setP({ ...p, [k]: e.target.value });
  const save = async () => {
    try { const r = await api.post('/api/properties', { ...p, purpose: 'Rent', portion: p.portion || null, area_size: Number(p.area_size) || null }, { noQueue: true }); toast(`Property ${r.code} added`, 'ok'); onSaved(r); } catch (e) { toast(e.message, 'err'); }
  };
  return (
    <Modal title="Add a rental property" size="sm" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!p.title.trim()} onClick={save}>Add property</button></>}>
      <div className="stack">
        <Field label="Name" required><input className="input" value={p.title} onChange={set('title')} placeholder="H.No 1255, St 92, I-10/1" /></Field>
        <Field label="Type"><select className="input" value={p.property_type} onChange={set('property_type')}>{['Houses', 'Apartments', 'Shops', 'Offices', 'Commercial', 'Other'].map((t) => <option key={t}>{t}</option>)}</select></Field>
        <Field label="Portion" hint="Add one property per portion of a house"><select className="input" value={p.portion} onChange={set('portion')}><option value="">Whole property</option>{PORTIONS.map((x) => <option key={x}>{x}</option>)}</select></Field>
        <Field label="Address"><input className="input" value={p.address} onChange={set('address')} /></Field>
        <Field label="City"><input className="input" value={p.city} onChange={set('city')} /></Field>
        <div className="row" style={{ gap: 8 }}><Field label="Size"><input className="input" type="number" min="0" value={p.area_size} onChange={set('area_size')} /></Field>
          <Field label="Unit"><select className="input" value={p.unit} onChange={set('unit')}>{areaUnits().map((u) => <option key={u}>{u}</option>)}</select></Field></div>
        <div className="muted" style={{ fontSize: 12.5 }}>It is saved as a draft in Properties, for rent. Add pictures and more details there or on the lease's Documents tab.</div>
      </div>
    </Modal>
  );
}

// ------------------------------------------------------------------ one lease
export function RentLease() {
  const { id } = useParams();
  const { can } = useAuth();
  const toast = useToast();
  const nav = useNavigate();
  const { data, loading, reload } = useFetch(`/api/rentals/leases/${id}`, undefined, [id]);
  const [sp] = useSearchParams();
  const [tab, setTab] = useState(() => (['agreement', 'documents', 'ledger', 'payments', 'followups'].includes(sp.get('tab')) ? sp.get('tab') : 'charges'));
  const [modal, setModal] = useState(null);
  const [sel, setSel] = useState([]);
  if (loading && !data) return <Loading />;
  if (!data) return <Empty title="Lease not found" />;
  const { lease: l, charges, ledger, payments, followups, documents = [] } = data;
  const has = (cat) => documents.some((d) => d.category === cat);
  const active = l.status === 'active';
  const custom = l.billing === 'custom';
  const canWaive = active && can('payments', 'approve');
  const waivable = charges.filter((c) => !c.paid && !['in_process', 'verifying'].includes(c.state));
  const picked = waivable.filter((c) => sel.includes(c.id));
  const allPicked = waivable.length > 0 && picked.length === waivable.length;
  const toggle = (cid) => setSel(sel.includes(cid) ? sel.filter((x) => x !== cid) : [...sel, cid]);
  const portal = async () => {
    try { const r = await api.post(`/api/rentals/leases/${l.id}/portal-access`); setModal({ kind: 'portal', r }); reload(); } catch (e) { toast(e.message, 'err'); }
  };
  return (
    <div className="stack">
      <BackLink to="/rentals/leases">Leases</BackLink>
      <PageHead title={`${l.lease_no} · ${l.renter}`} sub={`${l.title} · ${custom ? 'custom rent plan' : `${money(l.rent)} ${FREQ[l.frequency].toLowerCase()}`}${active ? '' : ' · ended'}`}>
        {active && can('payments', 'create') && <button className="btn primary" data-tour="rent-record" onClick={() => setModal({ kind: 'pay' })}>Record payment</button>}
        {active && can('payments', 'create') && <button className="btn success" onClick={() => setModal({ kind: 'remind', channel: 'whatsapp' })}>WhatsApp reminder</button>}
        {active && can('payments', 'create') && l.email && <button className="btn" onClick={() => setModal({ kind: 'remind', channel: 'email' })}>Email reminder</button>}
        {!l.has_portal && can('customers', 'edit') && <button className="btn" data-tour="rent-portal" onClick={portal}>Give portal access</button>}
        {active && can('payments', 'edit') && <button className="btn" onClick={() => setModal({ kind: 'edit' })}>Edit</button>}
        {active && can('payments', 'create') && <button className="btn" onClick={() => setModal({ kind: 'charge' })}>Add charge</button>}
        {active && can('payments', 'edit') && <button className="btn" data-tour="rent-plan" onClick={() => setModal({ kind: 'plan' })}>Rent plan</button>}
        {active && can('payments', 'edit') && <button className="btn ghost danger" onClick={() => setModal({ kind: 'end' })}>End lease</button>}
        {can('payments', 'delete') && <button className="btn ghost danger" onClick={() => checkThenDelete('lease', l.id, { onClear: () => setModal({ kind: 'delete' }), onLinked: () => setModal({ kind: 'linked' }) }).catch((e) => toast(e.message, 'err'))}>Delete</button>}
      </PageHead>
      <div className="grid g4">
        <Stat label="Overdue" value={money(l.overdue)} tone={l.overdue ? 'neg' : ''} />
        <Stat label="Due now" value={money(l.due_now)} sub={l.next_due ? `next ${date(l.next_due)}` : undefined} />
        <Stat label="Advance held" value={money(l.credit)} />
        <Stat label="Waiting to verify" value={money(l.pending)} />
      </div>
      <div className="row wrap" style={{ gap: 6 }} data-tour="rent-records">
        <span className="muted" style={{ fontSize: 13 }}>Tenant records:</span>
        {LEASE_DOCS.slice(0, 4).map((c) => <button key={c} type="button" className={`pill ${has(c) ? 'green' : 'grey'}`} style={{ cursor: 'pointer', border: 0 }} onClick={() => setTab('documents')} title={has(c) ? 'Uploaded' : 'Not uploaded yet'}>{has(c) ? '✓' : '○'} {c}</button>)}
      </div>
      <Card><KV items={[['Tenant', `${l.renter}${l.customer_code ? ` (${l.customer_code})` : ''}`], ['CNIC', l.cnic], ['Phone', l.phone], ['Email', l.email], ['Occupation', l.occupation],
        ['Emergency contact', [l.emergency_name, l.emergency_phone].filter(Boolean).join(' · ')],
        ...Object.entries(l.unit_details || {}).map(([k, v]) => [UNIT_LABELS[k] || k, v]),
        ['In inventory', l.property_id ? <Link to={`/properties/${l.property_id}`}>{l.property_code || 'Open property'}</Link> : null], ['Family / occupants', l.family_members ? <span style={{ whiteSpace: 'pre-wrap' }}>{l.family_members}</span> : null], ['Property', l.title], ['Lease', `${date(l.start_date)}${l.end_date ? ` to ${date(l.end_date)}` : ', no end date'}`],
        ['Rent plan', custom ? 'Custom plan (your own amounts and dates)' : null], ['Rent due', custom ? null : dueRule(l)], ['Agreement expiry', l.agreement_expiry ? date(l.agreement_expiry) : null], ['Yearly increase', l.raise_percent > 0 && !custom ? `${l.raise_percent}%, next from ${monthName(l.next_raise)}` : null],
        ['Management fee', l.mgmt_fee_pct > 0 ? `${l.mgmt_fee_pct}% of rent` : null],
        ['Notice', l.notice_months ? `${l.notice_months} month(s) either side` : null], ['Police registration', l.police_status ? [POLICE[l.police_status], l.police_station, l.police_ref, l.police_date && date(l.police_date)].filter(Boolean).join(' · ') : null],
        ['Security deposit', money(l.deposit)], ['Late fee', l.late_fee ? `${money(l.late_fee)} after ${l.grace_days} day(s)` : 'None'], ['Rent belongs to', l.collect_for === 'owner' ? `Owner${l.owner_name ? `: ${l.owner_name}` : ''}` : 'Us'],
        ['Reminders', [l.email_reminders ? 'email' : null, l.whatsapp_reminders ? (l.whatsapp_consent_at ? 'WhatsApp' : 'WhatsApp (needs consent)') : null].filter(Boolean).join(', ') || 'Off'], ['Portal', l.has_portal ? 'Has access' : 'No access yet'], ['Notes', l.notes]].filter((x) => x[1])} /></Card>
      <Tabs value={tab} onChange={setTab} tabs={[{ key: 'charges', label: 'Open charges', count: charges.length }, { key: 'ledger', label: 'Ledger' }, { key: 'payments', label: 'Payments', count: payments.length }, { key: 'followups', label: 'Follow-ups' }, { key: 'agreement', label: 'Agreement' }, { key: 'documents', label: 'Documents', count: documents.reduce((a, d) => a + d.n, 0) }]} />
      {tab === 'agreement' && <AgreementPanel kind="rent" recordId={l.id} docCategory="Tenancy agreement (signed)" onChange={reload} />}
      {tab === 'documents' && <Card><DocumentsPanel entityType="lease" entityId={l.id} canEdit={can('payments', 'edit')} categories={LEASE_DOCS} onChange={reload} /></Card>}
      {tab === 'charges' && <Card flush>{!charges.length ? <Empty icon="check" title="All paid up" /> : (<>
        {canWaive && picked.length > 0 && <div className="row wrap" data-tour="rent-bulk-waive" style={{ gap: 8, padding: '10px 14px', borderBottom: '1px solid var(--line)', alignItems: 'center' }}>
          <b>{picked.length} selected</b><span className="muted">· {money(picked.reduce((a, c) => a + c.remaining, 0))}</span>
          <button className="btn sm primary" onClick={() => setModal({ kind: 'bulkwaive', rows: picked })}>Waive selected</button>
          <button className="btn sm ghost" onClick={() => setSel([])}>Clear</button></div>}
        <table className="t"><thead><tr>{canWaive && <th style={{ width: 32 }}><input type="checkbox" aria-label="Select all charges that can be waived" disabled={!waivable.length} checked={allPicked} onChange={() => setSel(allPicked ? [] : waivable.map((c) => c.id))} /></th>}
          <th>Due</th><th>For</th><th className="num">Amount</th><th className="num">Paid</th><th>Status</th><th /></tr></thead>
          <tbody>{charges.map((c) => <tr key={c.id}>{canWaive && <td><input type="checkbox" aria-label={`Select ${c.label}`} disabled={!waivable.includes(c)} title={waivable.includes(c) ? '' : 'Part paid or a payment is being checked'} checked={sel.includes(c.id)} onChange={() => toggle(c.id)} /></td>}
            <td>{date(c.due_date)}</td><td>{c.label}</td><td className="num mono">{money(c.amount)}</td><td className="num mono">{money(c.paid)}</td>
            <td><StatusBadge status={c.state} tone={STATE[c.state]?.[0]} label={STATE[c.state]?.[1]} /></td>
            <td className="right" style={{ whiteSpace: 'nowrap' }}>{canWaive && !['in_process', 'verifying'].includes(c.state) && <button className="btn sm ghost" onClick={() => setModal({ kind: 'editcharge', c })}>Edit</button>}
              {canWaive && !c.paid && <button className="btn sm ghost" onClick={() => setModal({ kind: 'waive', c })}>Waive</button>}</td></tr>)}</tbody></table></>)}</Card>}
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
      {modal?.kind === 'bulkwaive' && <BulkWaive lease={l} rows={modal.rows} onClose={() => setModal(null)} onDone={() => { setModal(null); setSel([]); reload(); }} />}
      {modal?.kind === 'editcharge' && <EditCharge c={modal.c} onClose={() => setModal(null)} onDone={() => { setModal(null); reload(); }} />}
      {modal?.kind === 'plan' && <RentPlan lease={l} onClose={() => setModal(null)} onDone={() => { setModal(null); setSel([]); reload(); }} />}
      {modal?.kind === 'linked' && <DeleteLinksDialog kind="lease" id={l.id} onClose={() => setModal(null)} onDeleted={() => nav('/rentals/leases')} />}
      {modal?.kind === 'delete' && <ConfirmDialog danger title={`Delete ${l.lease_no} (${l.renter})?`} message={`Use this for a lease entered by mistake. Removed for good: the lease, all its rent charges and ledger lines, reminders, rent plan, declined or voided payments${documents.length ? ` and ${documents.reduce((a, d) => a + d.n, 0)} document(s)` : ''}. It leaves the Rent Register and no longer blocks deleting its property. The tenant's contact is kept. A lease with confirmed payments, payments waiting to be checked or owner account entries is not deleted: you are told what to void first.`} confirmLabel="Delete lease" onCancel={() => setModal(null)}
        onConfirm={async () => { try { await api.del(`/api/rentals/leases/${l.id}`); setModal(null); toast('Lease deleted', 'ok'); nav('/rentals/leases'); } catch (e) { toast(e.message, 'err'); } }} />}
      {modal?.kind === 'end' && <ConfirmDialog danger reason title="End this lease?" message="Rent stops after today. Unpaid rent for later periods is cancelled; anything already owed stays on the ledger." confirmLabel="End lease" onCancel={() => setModal(null)}
        onConfirm={async (reason) => { try { await api.post(`/api/rentals/leases/${l.id}/end`, { reason }); setModal(null); reload(); } catch (e) { toast(e.message, 'err'); } }} />}
    </div>
  );
}

const ordinal = (n) => `${n}${[, 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] || 'th'}`;
const POLICE = { pending: 'Pending', submitted: 'Submitted to police', registered: 'Registered', not_required: 'Not required' };
const LEASE_DOCS = ['Tenancy agreement (signed)', 'CNIC front', 'CNIC back', 'Police registration', 'E-stamp paper', 'Family CNICs', 'Property photos', 'Meter readings', 'Other'];
const UNIT_LABELS = { portion: 'Portion', size: 'Size', bedrooms: 'Bedrooms', furnished: 'Furnishing', electricity_meter: 'Electricity meter', gas_meter: 'Gas meter', water_meter: 'Water meter', keys: 'Keys handed over', parking: 'Parking', other: 'Other details' };
const dueRule = (l) => (l.due_day ? `On the ${ordinal(l.due_day)} of ${l.due_next_month ? 'the following month' : 'the month'}` : l.due_next_month ? 'At the end of each period' : 'At the start of each period');

function RecordPayment({ lease, charges, onClose, onDone }) {
  const toast = useToast();
  const { treasury } = useLookups();
  const open = charges.filter((c) => !['in_process', 'verifying'].includes(c.state));
  const [sel, setSel] = useState(open.filter((c) => c.days <= 0).map((c) => c.id));
  const total = open.filter((c) => sel.includes(c.id)).reduce((a, c) => a + c.remaining, 0);
  const ownerLease = lease.collect_for === 'owner';
  const [f, setF] = useState({ method: lease.pay_route === 'owner_direct' && ownerLease ? 'Other' : 'Cash', amount: '', paid_date: todayIso(), txn_id: '', bank: '', cheque_no: '', account_id: lease.pay_route === 'owner_direct' && ownerLease ? 'owner' : String(lease.default_account_id || '') });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const direct = f.account_id === 'owner';
  const acct = direct ? 'owner' : f.account_id || treasury.find((a) => (f.method === 'Cash' ? a.subtype === 'cash' : ['bank', 'online'].includes(a.subtype)))?.id || '';
  const save = async () => {
    try {
      const r = await api.post(`/api/rentals/leases/${lease.id}/payments`, { ...f, amount: Number(f.amount || total), account_id: direct ? null : Number(acct), direct_to_owner: direct, charge_ids: sel });
      if (isQueued(r)) { toast('Payment saved on this device as Pending. It is recorded and the receipt is issued when you are back online.', 'ok'); onDone(); return; }
      toast(direct ? 'Recorded as paid to the owner; receipt issued' : 'Payment recorded and receipt issued', 'ok'); onDone();
    } catch (e) { toast(e.message, 'err'); }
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
          <Field label="Where the money went" required><select className="input" value={acct} onChange={set('account_id')}><option value="">Select account…</option>{treasury.map((a) => <option key={a.id} value={a.id}>Received in {a.name}</option>)}
            {ownerLease && <option value="owner">Paid directly to the owner</option>}</select></Field>
          {direct && <div className="muted full" style={{ fontSize: 12.5 }}>The rent is marked paid and the tenant gets a receipt, but nothing goes into your accounts. Any management fee is still charged to the owner.</div>}
          {!direct && (ONLINE.includes(f.method) || f.method === 'Cheque') && <Field label="Bank / channel" required><input className="input" value={f.bank} onChange={set('bank')} /></Field>}
          {!direct && ONLINE.includes(f.method) && <Field label="Transaction ID" required><input className="input" value={f.txn_id} onChange={set('txn_id')} /></Field>}
          {!direct && f.method === 'Cheque' && <Field label="Cheque no." required><input className="input" value={f.cheque_no} onChange={set('cheque_no')} /></Field>}
        </div>
      </div>
    </Modal>
  );
}

/** Waive several open charges at once: shows what will be waived and the total, needs one reason. */
function BulkWaive({ lease, rows, onClose, onDone }) {
  const toast = useToast();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const total = rows.reduce((a, c) => a + c.remaining, 0);
  const go = async () => {
    setBusy(true);
    try {
      const r = await api.post(`/api/rentals/leases/${lease.id}/charges/waive`, { charge_ids: rows.map((c) => c.id), reason });
      toast(`${r.waived} charge(s) waived (${money(r.amount)})${r.skipped.length ? `; ${r.skipped.length} left as they are: ${r.skipped.map((x) => `${x.label} (${x.reason})`).join(', ')}` : ''}`, r.skipped.length ? 'warn' : 'ok');
      onDone();
    } catch (e) { toast(e.message, 'err'); setBusy(false); }
  };
  return (
    <Modal title={`Waive ${rows.length} charge${rows.length === 1 ? '' : 's'}?`} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn danger" disabled={busy || !reason.trim()} onClick={go}>{busy ? 'Waiving…' : `Waive ${money(total)}`}</button></>}>
      <div className="stack">
        <div>{lease.renter} will no longer owe these. This cannot be undone; if you change your mind, add the charge again.</div>
        <div style={{ maxHeight: 260, overflow: 'auto' }}><table className="t"><tbody>{rows.map((c) => <tr key={c.id}><td>{c.label}<div className="cell-sub">due {date(c.due_date)}</div></td><td className="num mono">{money(c.remaining)}</td></tr>)}
          <tr><td><b>Total</b></td><td className="num mono"><b>{money(total)}</b></td></tr></tbody></table></div>
        <Field label="Reason" required hint="Saved on every waived charge and in the audit log."><input className="input" autoFocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Owner agreed to forgive these months" /></Field>
      </div>
    </Modal>
  );
}

/** Change one open charge: amount, due date, what it says. */
function EditCharge({ c, onClose, onDone }) {
  const toast = useToast();
  const [f, setF] = useState({ amount: String(c.amount), due_date: c.due_date, note: c.note || '', reason: '' });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal title={`Change · ${c.label}`} size="sm" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!f.reason.trim() || !(Number(f.amount) > 0)} onClick={async () => { try { await api.put(`/api/rentals/charges/${c.id}`, { ...f, amount: Number(f.amount) }); toast('Charge updated', 'ok'); onDone(); } catch (e) { toast(e.message, 'err'); } }}>Save charge</button></>}>
      <div className="stack">
        <Field label={`Amount (${cur()})`} required hint={c.paid ? `${money(c.paid)} is already paid on this charge.` : undefined}><input className="input" type="number" min={Math.max(1, c.paid)} value={f.amount} onChange={set('amount')} /></Field>
        <Field label="Due date" required><input className="input" type="date" value={f.due_date} onChange={set('due_date')} /></Field>
        <Field label="Shown as" hint={c.kind === 'rent' ? 'Leave empty to show the month, for example "Rent Jan 2026".' : undefined}><input className="input" value={f.note} onChange={set('note')} placeholder={c.kind === 'rent' ? c.label : ''} /></Field>
        <Field label="Reason" required><input className="input" value={f.reason} onChange={set('reason')} placeholder="Discount agreed for repairs" /></Field>
      </div>
    </Modal>
  );
}

const lastDay = (ym) => { const [y, m] = ym.split('-').map(Number); return `${ym}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}`; };
const STEP_MONTHS = { 1: 'every month', 3: 'every 3 months', 6: 'every 6 months', 12: 'every year' };

/**
 * Custom rent plan for one lease: the agency's own rows (amount, due date, label) instead of the same rent every period.
 * "Add months" fills rows quickly (use it again for a step-up); every row stays editable; extra one-off charges can sit in the plan too.
 */
function RentPlan({ lease, onClose, onDone }) {
  const toast = useToast();
  const { data, loading } = useFetch(`/api/rentals/leases/${lease.id}/plan`, undefined, [lease.id]);
  const [mode, setMode] = useState(null);
  const [rows, setRows] = useState(null);
  const [fill, setFill] = useState(null);
  const [busy, setBusy] = useState(false);
  if (loading || !data) return <Modal title="Rent plan" size="xl" onClose={onClose}><Loading /></Modal>;
  const billing = mode || data.billing;
  const charged = data.items.filter((i) => i.charged);
  const list = rows ?? data.items.filter((i) => !i.charged).map((i) => ({ kind: i.kind, amount: String(i.amount), due_date: i.due_date, period_start: i.period_start || '', period_end: i.period_end || '', label: i.label || '' }));
  const dueDay = lease.due_day || Math.min(28, Number(String(lease.start_date).slice(8, 10)) || 1);
  const lastMonth = [data.last_rent_month, ...list.filter((r) => r.kind === 'rent').map((r) => (r.period_start || r.due_date).slice(0, 7))].filter(Boolean).sort().pop();
  const f = fill || { from: lastMonth ? addYearMonth(`${lastMonth}-01`, 1) : String(lease.start_date).slice(0, 7), count: '12', amount: String(lease.rent || ''), step: '1', day: String(dueDay), next: !!lease.due_next_month };
  const setF = (k) => (e) => setFill({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const setRow = (i, k) => (e) => setRows(list.map((r, j) => (j === i ? { ...r, [k]: e.target.value } : r)));
  const addRows = () => {
    const n = Math.min(120, Math.max(1, Number(f.count) || 0)), step = Number(f.step) || 1, day = String(Math.min(28, Math.max(1, Number(f.day) || 1))).padStart(2, '0');
    if (!/^\d{4}-\d{2}$/.test(f.from) || !(Number(f.amount) > 0)) { toast('Choose the first month and the rent', 'err'); return; }
    const add = Array.from({ length: n }, (_, k) => {
      const ps = addYearMonth(`${f.from}-01`, k * step);
      const due = f.next ? addYearMonth(`${ps}-01`, step) : ps;
      return { kind: 'rent', amount: String(f.amount), period_start: `${ps}-01`, period_end: lastDay(addYearMonth(`${ps}-01`, step - 1)), due_date: `${due}-${day}`, label: '' };
    });
    setRows([...list, ...add].sort((a, b) => a.due_date.localeCompare(b.due_date)));
    setFill({ ...f, from: addYearMonth(`${f.from}-01`, n * step) });
  };
  const total = list.reduce((a, r) => a + (Number(r.amount) || 0), 0);
  const save = async () => {
    setBusy(true);
    try {
      await api.put(`/api/rentals/leases/${lease.id}/plan`, billing === 'custom' ? { billing, items: list.map((r) => ({ ...r, amount: Number(r.amount) })) } : { billing });
      toast(billing === 'custom' ? 'Custom rent plan saved' : 'Back to the standard rent', 'ok'); onDone();
    } catch (e) { toast(e.message, 'err'); setBusy(false); }
  };
  return (
    <Modal title={`Rent plan · ${lease.lease_no}`} size="xl" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy || (billing === 'custom' && !list.length && !charged.length)} onClick={save}>{busy ? 'Saving…' : 'Save plan'}</button></>}>
      <div className="stack">
        <div className="row wrap" style={{ gap: 8 }} role="radiogroup" aria-label="How rent is billed">
          <button type="button" role="radio" aria-checked={billing === 'standard'} className={`btn ${billing === 'standard' ? 'primary' : ''}`} onClick={() => setMode('standard')}>Standard: {money(lease.rent)} {FREQ[lease.frequency].toLowerCase()}</button>
          <button type="button" role="radio" aria-checked={billing === 'custom'} className={`btn ${billing === 'custom' ? 'primary' : ''}`} onClick={() => setMode('custom')}>Custom plan</button>
        </div>
        {billing === 'standard' ? <div className="muted">The same rent is charged every period, with the yearly increase if one is set on the lease (change these with Edit).{data.billing === 'custom' ? ' Rows of the custom plan that are not charged yet will be removed, and the standard rent starts after the last month the plan charged.' : ''}</div> : <>
          <div className="muted" style={{ fontSize: 13 }}>Build this tenant’s own schedule: different rent for different months, step-ups, rent-free months, a quarterly or one-off payment. Each row is charged and reminded like normal rent when it falls due. The standard rent and the yearly increase stop while the plan is on.{data.last_rent_month ? ` Rent is already charged up to ${monthName(data.last_rent_month)}; those charges stay as they are (change or waive them on Open charges).` : ''}</div>
          <Card title="Add months">
            <div className="form-grid">
              <Field label="First month"><input className="input" type="month" value={f.from} onChange={setF('from')} /></Field>
              <Field label="How many"><input className="input" type="number" min="1" max="120" value={f.count} onChange={setF('count')} /></Field>
              <Field label={`Rent (${cur()})`}><input className="input" type="number" min="1" value={f.amount} onChange={setF('amount')} /></Field>
              <Field label="Charged"><select className="input" value={f.step} onChange={setF('step')}>{Object.entries(STEP_MONTHS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
              <Field label="Due on day"><input className="input" type="number" min="1" max="28" value={f.day} onChange={setF('day')} /></Field>
              <Toggle value={f.next} onChange={(v) => setFill({ ...f, next: v })} label="Due in the following month" />
            </div>
            <div className="row" style={{ gap: 8, marginTop: 8 }}><button type="button" className="btn" onClick={addRows}>Add {Number(f.count) || 0} row(s)</button><span className="muted" style={{ fontSize: 12.5 }}>For a step-up, add the first months, then change the rent and add the next ones.</span></div>
          </Card>
          <table className="t"><thead><tr><th>Type</th><th>Due date</th><th>Month (rent)</th><th>Shown as</th><th className="num">Amount</th><th /></tr></thead>
            <tbody>
              {charged.map((i) => <tr key={`c${i.id}`} className="muted"><td>{i.kind === 'rent' ? 'Rent' : 'Other'}</td><td>{date(i.charge_due || i.due_date)}</td><td>{i.period_start ? monthName(i.period_start.slice(0, 7)) : ''}</td><td>{i.label_text}<div className="cell-sub">Already charged{i.charge_status === 'waived' ? ' · waived' : i.charge_status === 'paid' ? ' · paid' : ''}</div></td><td className="num mono">{money(i.charge_amount ?? i.amount)}</td><td /></tr>)}
              {list.map((r, i) => <tr key={i}>
                <td><select className="input" aria-label={`Row ${i + 1} type`} value={r.kind} onChange={setRow(i, 'kind')}><option value="rent">Rent</option><option value="other">Other charge</option></select></td>
                <td><input className="input" type="date" aria-label={`Row ${i + 1} due date`} value={r.due_date} onChange={setRow(i, 'due_date')} /></td>
                <td>{r.kind === 'rent' ? <input className="input" type="month" aria-label={`Row ${i + 1} month`} value={(r.period_start || '').slice(0, 7)} onChange={(e) => setRows(list.map((x, j) => (j === i ? { ...x, period_start: e.target.value ? `${e.target.value}-01` : '', period_end: e.target.value ? lastDay(e.target.value) : '' } : x)))} /> : null}</td>
                <td><input className="input" aria-label={`Row ${i + 1} shown as`} value={r.label} placeholder={r.kind === 'rent' ? `Rent ${r.period_start ? monthName(r.period_start.slice(0, 7)) : ''}` : 'Maintenance, parking…'} onChange={setRow(i, 'label')} /></td>
                <td><input className="input num" type="number" min="1" aria-label={`Row ${i + 1} amount`} value={r.amount} onChange={setRow(i, 'amount')} style={{ maxWidth: 130 }} /></td>
                <td><button type="button" className="btn sm ghost" aria-label={`Remove row ${i + 1}`} onClick={() => setRows(list.filter((_, j) => j !== i))}>Remove</button></td></tr>)}
              {!list.length && <tr><td colSpan={6} className="muted">No upcoming rows yet. Use Add months above, or add a row.</td></tr>}
            </tbody></table>
          <div className="row wrap" style={{ gap: 8, alignItems: 'center' }}>
            <button type="button" className="btn sm" onClick={() => setRows([...list, { kind: 'rent', amount: String(lease.rent || ''), due_date: todayIso(), period_start: '', period_end: '', label: '' }])}>Add a rent row</button>
            <button type="button" className="btn sm" onClick={() => setRows([...list, { kind: 'other', amount: '', due_date: todayIso(), period_start: '', period_end: '', label: '' }])}>Add a one-off charge</button>
            {list.length > 0 && <button type="button" className="btn sm ghost danger" onClick={() => setRows([])}>Clear upcoming rows</button>}
            <span style={{ marginLeft: 'auto' }}>{list.length} upcoming row(s) · <b>{money(total)}</b></span>
          </div>
        </>}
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
      <PageHead title="Rent settings" sub="Defaults for new leases, and when and how tenants are reminded.">{can('settings', 'edit') && <button className="btn primary" disabled={!f} onClick={save}>Save</button>}</PageHead>
      <RentNav active="/rentals/settings" />
      <Card title="Schedule">
        <div className="form-grid">
          <Field label="Raise rent this many days before it is due" hint="Tenants see it on their portal from then"><input className="input" type="number" min="0" max="60" value={s.lead_days} onChange={(e) => set('lead_days', e.target.value)} /></Field>
          <Field label="Remind this many days before the due date" hint="0 for no early reminder"><input className="input" type="number" min="0" max="30" value={s.remind_before} onChange={(e) => set('remind_before', e.target.value)} /></Field>
          <Field label="Remind on the due date"><Toggle value={!!s.remind_on_due} onChange={(v) => set('remind_on_due', v)} /></Field>
          <Field label="While overdue, remind every N days" hint="The first overdue day, then every N days. 0 for no overdue reminders"><input className="input" type="number" min="0" max="60" value={s.overdue_every} onChange={(e) => set('overdue_every', e.target.value)} /></Field>
        </div>
      </Card>
      <Card title="New lease defaults">
        <div className="form-grid" data-tour="rent-defaults">
          <Field label="Rent is due on day" hint="0 for the start day of each period"><input className="input" type="number" min="0" max="28" value={s.default_due_day} onChange={(e) => set('default_due_day', e.target.value)} /></Field>
          <Field label="Of"><select className="input" value={s.default_due_next_month ? '1' : '0'} onChange={(e) => set('default_due_next_month', e.target.value === '1')}><option value="0">the same month</option><option value="1">the following month</option></select></Field>
          <Field label="Yearly increase (%)"><input className="input" type="number" min="0" max="100" step="0.5" value={s.default_raise_percent} onChange={(e) => set('default_raise_percent', e.target.value)} /></Field>
          <Field label="Grace days before a late fee"><input className="input" type="number" min="0" max="60" value={s.default_grace_days} onChange={(e) => set('default_grace_days', e.target.value)} /></Field>
          <Field label="Management fee on owners' rent (%)"><input className="input" type="number" min="0" max="100" step="0.5" value={s.default_mgmt_fee_pct} onChange={(e) => set('default_mgmt_fee_pct', e.target.value)} /></Field>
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
