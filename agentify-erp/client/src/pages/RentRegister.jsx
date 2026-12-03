import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { BackLink, Card, ConfirmDialog, Empty, Field, Loading, Modal, PageHead, Stat, StatusBadge } from '../components/ui.jsx';
import { api, download } from '../api.js';
import { useAuth, useFetch, useLookups, useToast } from '../context.jsx';
import { date, money, cur } from '../format.js';
import { RentNav, monthName } from './Rentals.jsx';

/** The monthly rent register (one row per tenant, like the sheet agencies keep), owner accounts and the Excel import. */
const STATUS = { received: ['green', 'Received'], partial: ['amber', 'Partly received'], pending: ['blue', 'Pending'], overdue: ['red', 'Overdue'], waived: ['grey', 'Waived'], not_raised: ['grey', 'Not raised yet'] };
// soft per-owner tints that read on light and dark surfaces alike
const TINTS = ['rgba(14,124,107,.10)', 'rgba(234,179,8,.14)', 'rgba(59,130,246,.10)', 'rgba(239,68,68,.08)', 'rgba(147,51,234,.09)', 'rgba(34,197,94,.10)', 'rgba(249,115,22,.10)', 'rgba(100,116,139,.10)'];
const thisMonth = () => new Date().toLocaleDateString('en-CA').slice(0, 7);
const shift = (m, n) => { const [y, mo] = m.split('-').map(Number); const t = y * 12 + mo - 1 + n; return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`; };
const errMsg = (toast) => (e) => toast(e.message, 'err');

function MonthPicker({ value, onChange }) {
  return (
    <div className="row" style={{ gap: 4 }}>
      <button className="btn sm" aria-label="Previous month" onClick={() => onChange(shift(value, -1))}>‹</button>
      <input className="input" type="month" aria-label="Rent month" style={{ maxWidth: 170 }} value={value} onChange={(e) => e.target.value && onChange(e.target.value)} />
      <button className="btn sm" aria-label="Next month" onClick={() => onChange(shift(value, 1))}>›</button>
    </div>
  );
}

export function RentRegister() {
  const { can } = useAuth();
  const toast = useToast();
  const [month, setMonth] = useState(thisMonth());
  const { data, loading, reload } = useFetch('/api/rentals/register', { month }, [month]);
  const [importing, setImporting] = useState(false);
  const d = data;
  const tint = new Map();
  (d?.rows || []).forEach((r) => { const k = r.owner_id || 0; if (!tint.has(k)) tint.set(k, TINTS[tint.size % TINTS.length]); });
  return (
    <div className="stack">
      <PageHead title="Rent register" sub="Every tenant for the month: rent, due date, whether it came in, where it went, and what was added to or deducted from the owner.">
        {can('payments', 'create') && <button className="btn" data-tour="rent-import" onClick={() => setImporting(true)}>Import from Excel</button>}
        {can('payments', 'export') && <button className="btn" onClick={() => download('/api/rentals/register/xlsx', { month }, `rent-register-${month}.xlsx`).catch(errMsg(toast))}>Download Excel</button>}
      </PageHead>
      <RentNav active="/rentals/register" />
      <MonthPicker value={month} onChange={setMonth} />
      {loading && !d ? <Loading /> : <>
        <div className="grid g4">
          <Stat icon="home" label={`Rent for ${monthName(month)}`} value={money(d.totals.rent)} sub={`${d.totals.leases} tenant(s)`} />
          <Stat icon="receipt" label="Received" value={money(d.totals.received)} sub={`${d.totals.received_count} paid in full`} />
          <Stat icon="bell" label="Still to come" value={money(d.totals.balance)} tone={d.totals.balance ? 'neg' : ''} sub={`${d.totals.pending_count} tenant(s)`} />
          <Stat icon="wallet" label="Owner deductions" value={money(d.totals.deductions)} sub={d.totals.additions ? `additions ${money(d.totals.additions)}` : undefined} />
        </div>
        <Card flush>
          {!d.rows.length ? <Empty icon="home" title="No tenants for this month" hint="Add a lease, or import your existing rent register from Excel." action={can('payments', 'create') ? { label: 'Import from Excel', onClick: () => setImporting(true) } : undefined} /> : (
            <div style={{ overflowX: 'auto' }}>
              <table className="t" data-tour="rent-register"><thead><tr><th>#</th><th>Tenant</th><th>Property</th><th>Owner</th><th className="num">Rent</th><th>Due</th><th>Status</th><th className="num">Balance</th><th>Where it went</th><th>Agreement ends</th><th>Raise</th><th className="num">Added</th><th className="num">Deducted</th><th>Remarks</th></tr></thead>
                <tbody>{d.rows.map((r) => (
                  <tr key={r.lease_id} style={{ background: tint.get(r.owner_id || 0) }}>
                    <td className="mono">{r.sr}</td>
                    <td className="nowrap"><Link to={`/rentals/leases/${r.lease_id}`}><b>{r.renter}</b></Link>{r.phone && <div className="cell-sub">{r.phone}</div>}</td>
                    <td style={{ minWidth: 180 }}>{r.title}</td>
                    <td className="nowrap">{r.owner_id ? <Link to={`/rentals/owners/${r.owner_id}?month=${month}`}>{r.owner_name}</Link> : <span className="muted">{r.owner_name}</span>}</td>
                    <td className="num mono">{money(r.rent)}</td>
                    <td className="nowrap">{r.due_date ? date(r.due_date) : '—'}</td>
                    <td><StatusBadge status={r.status} tone={STATUS[r.status][0]} label={STATUS[r.status][1]} /></td>
                    <td className={`num mono ${r.balance ? 'neg' : ''}`}>{money(r.balance)}{r.arrears > r.balance && <div className="cell-sub">all dues {money(r.arrears)}</div>}</td>
                    <td style={{ minWidth: 140 }}>{r.transfer || <span className="muted">—</span>}</td>
                    <td className="nowrap">{r.expiry ? date(r.expiry) : '—'}</td>
                    <td className="nowrap">{r.next_raise ? `${monthName(r.next_raise)} (${r.raise_percent}%)` : '—'}</td>
                    <td className="num mono">{r.additions ? money(r.additions) : ''}</td>
                    <td className="num mono">{r.deductions ? money(r.deductions) : ''}</td>
                    <td className="cell-sub" style={{ minWidth: 120 }}>{r.remarks}</td>
                  </tr>))}
                  <tr style={{ fontWeight: 700 }}><td /><td colSpan={3}>Total</td><td className="num mono">{money(d.totals.rent)}</td><td /><td /><td className="num mono">{money(d.totals.balance)}</td><td colSpan={3} /><td className="num mono">{money(d.totals.additions)}</td><td className="num mono">{money(d.totals.deductions)}</td><td /></tr>
                </tbody></table>
            </div>)}
        </Card>
        {d.owners.length > 0 && <OwnersTable rows={d.owners} month={month} title={`Owners · ${monthName(month)}`} />}
      </>}
      {importing && <ImportDialog month={month} onClose={() => setImporting(false)} onDone={() => { setImporting(false); reload(); }} />}
    </div>
  );
}

function OwnersTable({ rows, month, title }) {
  return (
    <Card title={title} flush>
      <div style={{ overflowX: 'auto' }}>
        <table className="t" data-tour="rent-owners"><thead><tr><th>Owner</th><th className="num">Collected by us</th><th className="num">Paid straight to owner</th><th className="num">Additions</th><th className="num">Our fees</th><th className="num">Other deductions</th><th className="num">Paid to owner</th><th className="num">Held for owner now</th></tr></thead>
          <tbody>{rows.map((o) => (
            <tr key={o.id}><td><Link to={`/rentals/owners/${o.id}?month=${month}`}><b>{o.name}</b></Link><div className="cell-sub">{o.leases} lease(s)</div></td>
              <td className="num mono">{money(o.collected)}</td><td className="num mono">{money(o.paid_direct)}</td><td className="num mono">{money(o.additions)}</td><td className="num mono">{money(o.fees)}</td>
              <td className="num mono">{money(o.deductions)}</td><td className="num mono">{money(o.payouts)}</td><td className={`num mono ${o.held < 0 ? 'neg' : ''}`}><b>{money(o.held)}</b></td></tr>))}</tbody></table>
      </div>
    </Card>
  );
}

// ------------------------------------------------------------------ import
function ImportDialog({ month, onClose, onDone }) {
  const toast = useToast();
  const { treasury } = useLookups();
  const [file, setFile] = useState(null);
  const [account, setAccount] = useState(String(treasury.find((a) => a.subtype === 'bank')?.id || ''));
  const [plan, setPlan] = useState(null);
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const send = async (commit) => {
    const fd = new FormData();
    fd.set('file', file); fd.set('account_id', account); fd.set('month', month); if (commit) fd.set('commit', '1');
    setBusy(true);
    try { const r = await api.upload('/api/rentals/import', fd); if (commit) setResult(r); else setPlan(r); } catch (e) { toast(e.message, 'err'); } finally { setBusy(false); }
  };
  const ok = plan?.rows.filter((r) => r.ok).length || 0;
  const footer = result ? <button className="btn primary" onClick={onDone}>Done</button>
    : plan ? <><button className="btn" onClick={() => setPlan(null)}>Back</button><button className="btn primary" disabled={busy || !ok} onClick={() => send(true)}>{busy ? 'Importing…' : `Import ${ok} lease(s)`}</button></>
      : <><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy || !file} onClick={() => send(false)}>{busy ? 'Reading…' : 'Check the file'}</button></>;
  return (
    <Modal title="Import your rent register" size="xl" onClose={onClose} footer={footer}>
      {result ? (
        <div className="stack">
          <div className="alert ok">{result.created} lease(s) created{result.skipped ? `, ${result.skipped} skipped` : ''}.</div>
          {result.results.filter((r) => !r.ok).length > 0 && <table className="t"><thead><tr><th>Row</th><th>Tenant</th><th>Why it was skipped</th></tr></thead>
            <tbody>{result.results.filter((r) => !r.ok).map((r) => <tr key={r.line}><td>{r.line}</td><td>{r.tenant}</td><td>{r.error}</td></tr>)}</tbody></table>}
        </div>
      ) : plan ? (
        <div className="stack">
          <div className="muted" style={{ fontSize: 13 }}>Columns found: {Object.entries(plan.columns).map(([, v]) => v).join(' · ')}. Check each row, then import. Nothing is saved until you press Import.</div>
          <div style={{ overflowX: 'auto' }}>
            <table className="t"><thead><tr><th>Row</th><th>Tenant</th><th>Property</th><th>Owner</th><th className="num">Rent</th><th>Rent month · due</th><th>This month</th><th>Agreement ends</th><th>Raise</th><th className="num">Owed before</th><th>Check</th></tr></thead>
              <tbody>{plan.rows.map((r) => (
                <tr key={r.line} style={r.ok ? undefined : { background: 'var(--red-bg)' }}>
                  <td>{r.line}</td><td className="nowrap"><b>{r.tenant}</b>{r.phone && <div className="cell-sub">{r.phone}</div>}</td><td style={{ minWidth: 180 }}>{r.address}{r.portion && <div className="cell-sub">{r.portion}</div>}</td><td>{r.owner || <span className="muted">Our property</span>}</td>
                  <td className="num mono">{money(r.rent)}</td>
                  <td className="nowrap">{monthName(r.rent_month)}<div className="cell-sub">due {r.due_day ? `${r.due_day}${r.due_next_month ? ' next month' : ''}` : 'start of month'}</div></td>
                  <td>{r.received ? <span className="pill green">Received</span> : <span className="pill blue">Pending</span>}{r.received && <div className="cell-sub">{r.account_name}</div>}</td>
                  <td className="nowrap">{r.expiry ? date(r.expiry) : '—'}</td>
                  <td className="nowrap">{r.raise_month ? `${monthName(r.raise_month)} (${r.raise_percent}%)` : '—'}</td>
                  <td className="num mono">{r.opening ? money(r.opening) : ''}</td>
                  <td style={{ minWidth: 160 }}>{r.problems.map((p) => <div key={p} className="neg" style={{ fontSize: 12.5 }}>{p}</div>)}{r.notes.map((n) => <div key={n} className="cell-sub">{n}</div>)}{r.ok && !r.notes.length && <span className="pill green">Ready</span>}</td>
                </tr>))}</tbody></table>
          </div>
        </div>
      ) : (
        <div className="stack">
          <div>Upload the Excel or CSV sheet you keep today. The first sheet is read; the row with “Tenant” and “Rent” is taken as the header.</div>
          <div className="muted" style={{ fontSize: 13 }}>Columns we understand: Name of Tenant, Phone, CNIC, Property Address, Owner Name, Rent Month, Total Rent, Due Date, Collection Status, Balance (owed from before), Transfer To Owner, Expiry Of Agreement, Raise Month, Any Additional Payment, Any Deduction To Owner, Remarks. Other columns are ignored.</div>
          <div className="form-grid">
            <Field label="Rent register file" required><input className="input" type="file" accept=".xlsx,.csv" onChange={(e) => setFile(e.target.files?.[0] || null)} /></Field>
            <Field label="Rent marked Received went into" hint="Used when the Transfer column does not name one of your accounts"><select className="input" value={account} onChange={(e) => setAccount(e.target.value)}><option value="">Choose…</option>{treasury.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></Field>
          </div>
          <div className="muted" style={{ fontSize: 12.5 }}>“Directly transferred to …” is recorded as paid straight to the owner. Owners are matched by name, so the same owner on many rows becomes one owner account. Tenants without a phone can be given one later for reminders.</div>
        </div>
      )}
    </Modal>
  );
}

// ------------------------------------------------------------------ owners
export function RentOwners() {
  const { data, loading } = useFetch('/api/rentals/owners');
  return (
    <div className="stack">
      <PageHead title="Owners" sub="Property owners whose rent you collect, and what you hold for each of them." />
      <RentNav active="/rentals/owners" />
      <Card flush>
        {loading && !data ? <Loading /> : !data?.rows.length ? <Empty icon="user" title="No owners yet" hint="On a lease, set Rent belongs to: The owner, and choose the owner." /> : (
          <table className="t"><thead><tr><th>Owner</th><th>Phone</th><th className="num">Active leases</th><th className="num">Monthly rent</th><th className="num">Held for owner</th></tr></thead>
            <tbody>{data.rows.map((o) => <tr key={o.id}><td><Link to={`/rentals/owners/${o.id}`}><b>{o.name}</b></Link></td><td>{o.phone || '—'}</td><td className="num">{o.leases}</td><td className="num mono">{money(o.rent)}</td>
              <td className={`num mono ${o.held < 0 ? 'neg' : ''}`}><b>{money(o.held)}</b></td></tr>)}</tbody></table>)}
      </Card>
    </div>
  );
}

export function RentOwner() {
  const { id } = useParams();
  const { can } = useAuth();
  const toast = useToast();
  const [month, setMonth] = useState(new URLSearchParams(window.location.search).get('month') || thisMonth());
  const { data, loading, reload } = useFetch(`/api/rentals/owners/${id}`, { month }, [id, month]);
  const [adding, setAdding] = useState(null);
  const [voiding, setVoiding] = useState(null);
  if (loading && !data) return <Loading />;
  if (!data) return <Empty title="Owner not found" />;
  const st = data;
  return (
    <div className="stack">
      <BackLink to="/rentals/owners">Owners</BackLink>
      <PageHead title={st.owner.name} sub={`Owner account · ${st.label}`}>
        {can('payments', 'create') && <button className="btn primary" data-tour="rent-payout" onClick={() => setAdding('payout')}>Pay the owner</button>}
        {can('payments', 'create') && <button className="btn" onClick={() => setAdding('deduction')}>Add or deduct</button>}
        {can('payments', 'print') && <button className="btn" onClick={() => download(`/api/rentals/owners/${id}/pdf`, { month }, `owner-statement-${month}.pdf`).catch(errMsg(toast))}>Statement PDF</button>}
      </PageHead>
      <MonthPicker value={month} onChange={setMonth} />
      <div className="grid g4">
        <Stat icon="receipt" label="Collected by us" value={money(st.collected)} sub={st.paid_direct ? `${money(st.paid_direct)} paid straight to the owner` : undefined} />
        <Stat icon="wallet" label="Fees and deductions" value={money(st.fees + st.deductions)} sub={st.additions ? `additions ${money(st.additions)}` : undefined} />
        <Stat icon="check" label="Paid to the owner" value={money(st.payouts)} />
        <Stat icon="home" label="Held for the owner now" value={money(st.held)} tone={st.held < 0 ? 'neg' : ''} sub={`${money(st.opening)} at the start of ${st.label}`} />
      </div>
      <Card title={`Rent for ${st.label}`} flush>
        {!st.rows.length ? <Empty title="No rent this month" /> : (
          <table className="t"><thead><tr><th>Property</th><th>Tenant</th><th className="num">Rent</th><th>Status</th><th>Where it went</th></tr></thead>
            <tbody>{st.rows.map((r) => <tr key={r.lease_id}><td>{r.title}</td><td><Link to={`/rentals/leases/${r.lease_id}`}>{r.renter}</Link></td><td className="num mono">{money(r.rent)}</td>
              <td><StatusBadge status={r.status} tone={STATUS[r.status][0]} label={STATUS[r.status][1]} /></td><td>{r.transfer || '—'}</td></tr>)}</tbody></table>)}
      </Card>
      <Card title="Entries this month" flush>
        {!st.entries.length ? <Empty title="No entries" hint="Fees, deductions, additional payments and payouts to the owner show here." /> : (
          <table className="t"><thead><tr><th>Date</th><th>Entry</th><th>Note</th><th className="num">Amount</th><th /></tr></thead>
            <tbody>{st.entries.map((e) => <tr key={e.id} style={e.status === 'void' ? { opacity: 0.55 } : undefined}><td>{date(e.date)}</td><td>{e.label}{e.account_name && <div className="cell-sub">{e.account_name}</div>}</td>
              <td>{e.note || e.lease_no || ''}{e.status === 'void' && <div className="cell-sub">Void: {e.void_reason}</div>}</td>
              <td className={`num mono ${e.kind === 'addition' ? '' : 'neg'}`}>{e.kind === 'addition' ? '+' : '−'}{money(e.amount)}</td>
              <td className="right">{e.status === 'active' && !e.payment_id && can('payments', 'approve') && <button className="btn sm ghost danger" onClick={() => setVoiding(e)}>Void</button>}</td></tr>)}</tbody></table>)}
      </Card>
      {adding && <OwnerEntry owner={st} kind={adding} month={month} onClose={() => setAdding(null)} onDone={() => { setAdding(null); reload(); }} />}
      {voiding && <ConfirmDialog danger reason title="Void this entry?" message={`${voiding.label}: ${money(voiding.amount)}. The accounting entry is reversed.`} confirmLabel="Void" onCancel={() => setVoiding(null)}
        onConfirm={async (reason) => { try { await api.post(`/api/rentals/owner-entries/${voiding.id}/void`, { reason }); setVoiding(null); reload(); } catch (e) { toast(e.message, 'err'); } }} />}
    </div>
  );
}

function OwnerEntry({ owner, kind: initial, month, onClose, onDone }) {
  const toast = useToast();
  const { treasury } = useLookups();
  const [f, setF] = useState({ kind: initial, amount: initial === 'payout' && owner.held > 0 ? String(owner.held) : '', date: new Date().toLocaleDateString('en-CA'), month, lease_id: '', account_id: String(treasury.find((a) => a.subtype === 'bank')?.id || ''), note: '' });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const needsAccount = ['addition', 'expense', 'payout'].includes(f.kind);
  const kinds = Object.entries(owner.kinds).filter(([k]) => k !== 'fee' || f.kind === 'fee');
  const save = async () => {
    try { await api.post(`/api/rentals/owners/${owner.owner.id}/entries`, { ...f, amount: Number(f.amount), account_id: needsAccount ? Number(f.account_id) : null, lease_id: Number(f.lease_id) || null }); toast('Saved', 'ok'); onDone(); } catch (e) { toast(e.message, 'err'); }
  };
  return (
    <Modal title={f.kind === 'payout' ? `Pay ${owner.owner.name}` : `Owner account · ${owner.owner.name}`} size="md" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!(Number(f.amount) > 0) || (needsAccount && !f.account_id)} onClick={save}>Save</button></>}>
      <div className="form-grid">
        <Field label="Entry" className="full"><select className="input" value={f.kind} onChange={set('kind')}>{kinds.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        <Field label={`Amount (${cur()})`} required hint={f.kind === 'payout' ? `Held now: ${money(owner.held)}` : undefined}><input className="input" type="number" min="1" value={f.amount} onChange={set('amount')} /></Field>
        <Field label="Date"><input className="input" type="date" value={f.date} onChange={set('date')} /></Field>
        {needsAccount && <Field label={f.kind === 'addition' ? 'Received in' : 'Paid from'} required><select className="input" value={f.account_id} onChange={set('account_id')}><option value="">Choose…</option>{treasury.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></Field>}
        <Field label="Rent month"><input className="input" type="month" value={f.month} onChange={set('month')} /></Field>
        {owner.leases.length > 1 && <Field label="Property (optional)"><select className="input" value={f.lease_id} onChange={set('lease_id')}><option value="">All properties</option>{owner.leases.map((l) => <option key={l.id} value={l.id}>{l.title}</option>)}</select></Field>}
        <Field label="Note" className="full"><input className="input" value={f.note} onChange={set('note')} placeholder={f.kind === 'payout' ? 'Transferred to owner’s Meezan account' : 'Plumbing repair, gas bill…'} /></Field>
      </div>
    </Modal>
  );
}
