import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import { Card, ConfirmDialog, CurrencyInput, Empty, Field, Loading, Modal, PageHead, Select, Stat, StatusBadge, Tabs, Toggle } from '../components/ui.jsx';
import { api } from '../api.js';
import { useAuth, useFetch, useLookups, useToast } from '../context.jsx';
import { date, money, todayPK } from '../format.js';

// Recurring bills & due reminders: internet, utilities, SIM packages, groceries, salaries... Each bill repeats on a
// schedule; reminders go to the bell, phone and e-mail before and on the due date. Paying makes a normal expense voucher.

const FREQ = [
  { value: 'monthly', label: 'Every month' }, { value: 'every_n_months', label: 'Every few months' }, { value: 'quarterly', label: 'Every 3 months' },
  { value: 'yearly', label: 'Every year' }, { value: 'weekly', label: 'Every week' },
];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const nth = (n) => `${n}${[11, 12, 13].includes(n % 100) ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'}`;
const dayText = (d) => (!d ? 'last day' : nth(d));

export function scheduleText(b) {
  if (b.frequency === 'weekly') return `${b.interval_n > 1 ? `Every ${b.interval_n} weeks` : 'Every week'} on ${WEEKDAYS[b.due_day] || 'Monday'}`;
  if (b.frequency === 'yearly') return `Every year on ${dayText(b.due_day)} ${MONTHS[(b.due_month || 1) - 1]}`;
  const every = b.frequency === 'quarterly' ? 'Every 3 months' : b.frequency === 'every_n_months' && b.interval_n > 1 ? `Every ${b.interval_n} months` : 'Every month';
  return `${every} on the ${dayText(b.due_day)}`;
}
const whenText = (n) => (n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : n === -1 ? 'Yesterday' : n < 0 ? `${-n} days late` : `In ${n} days`);
const STATUS = { overdue: ['Overdue', 'red'], today: ['Due today', 'amber'], due: ['Due soon', 'amber'], upcoming: ['Coming up', 'blue'], paid: ['Paid', 'green'] };

export default function Bills() {
  const { can } = useAuth();
  const [sp, setSp] = useSearchParams();
  const [tab, setTab] = useState(sp.get('tab') || 'upcoming');
  const [days, setDays] = useState(30);
  const list = useFetch('/api/accounting/bills');
  const up = useFetch('/api/accounting/bills/upcoming', { days });
  const [editing, setEditing] = useState(null);
  const [paying, setPaying] = useState(null);
  const [skipping, setSkipping] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const toast = useToast();
  const reload = () => { list.reload(); up.reload(); };
  const rows = list.data?.rows || [];
  const items = up.data || [];
  // a reminder link (?due=) opens that due straight away
  useEffect(() => {
    const due = Number(sp.get('due'));
    if (!due || !items.length) return;
    const it = items.find((x) => x.due_id === due);
    if (it && it.status !== 'paid') setPaying(it);
    sp.delete('due'); setSp(sp, { replace: true });
  }, [items.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const open = items.filter((x) => x.status !== 'paid');
  const sum = (arr) => arr.reduce((s, x) => s + (x.amount || 0), 0);
  const overdue = open.filter((x) => x.status === 'overdue');
  const week = open.filter((x) => x.days_left >= 0 && x.days_left <= 7);

  const toggleActive = async (b) => { await api.put(`/api/accounting/bills/${b.id}`, { active: b.active ? 0 : 1 }); toast(b.active ? 'Bill stopped. No more reminders.' : 'Bill started again', 'ok'); reload(); };

  return (
    <div>
      <PageHead title="Recurring Bills" sub="Internet, utilities, SIM packages, groceries, salaries: add each bill once and get reminded before it is due">
        {can('accounting', 'create') && <button className="btn primary" data-tour="bills-add" onClick={() => setEditing({})}><Icon name="plus" size={14} />Add bill</button>}
      </PageHead>
      <div className="grid g4" style={{ marginBottom: 12 }} data-tour="bills-stats">
        <Stat label="Overdue" value={money(sum(overdue))} sub={`${overdue.length} bill${overdue.length === 1 ? '' : 's'}`} tone={overdue.length ? 'neg' : ''} icon="clock" />
        <Stat label="Due in the next 7 days" value={money(sum(week))} sub={`${week.length} bill${week.length === 1 ? '' : 's'}`} icon="calendar" />
        <Stat label={`Due in the next ${days} days`} value={money(sum(open))} sub={`${open.length} due date${open.length === 1 ? '' : 's'}`} icon="wallet" />
        <Stat label="Active bills" value={rows.filter((b) => b.active).length} sub={`${rows.length} in total`} icon="refresh" />
      </div>
      <Tabs value={tab} onChange={setTab} tabs={[{ key: 'upcoming', label: 'Coming up', count: open.length }, { key: 'bills', label: 'All bills', count: rows.length }]} />

      {tab === 'upcoming' && (
        <Card title="What is coming due" flush actions={<Select value={days} allowEmpty={false} onChange={(v) => setDays(Number(v))} options={[7, 30, 60, 90].map((d) => ({ value: d, label: `Next ${d} days` }))} />}>
          {!up.data ? <Loading /> : !items.length ? <Empty title="Nothing due" sub={rows.length ? 'No bill falls due in this period.' : 'Add your first bill, for example Internet on the 1st or Salaries on the 5th.'} /> : (
            <table className="t" data-tour="bills-upcoming"><thead><tr><th>Due</th><th>Bill</th><th className="num">Amount</th><th>Status</th><th /></tr></thead>
              <tbody>{items.map((x) => {
                const [label, tone] = STATUS[x.status] || STATUS.upcoming;
                return (
                  <tr key={`${x.bill_id}-${x.due_date}`}>
                    <td><b>{date(x.due_date)}</b><div className="cell-sub">{x.status === 'paid' ? 'Paid' : whenText(x.days_left)}</div></td>
                    <td><span className="cell-main">{x.name}</span><div className="cell-sub">{[x.category, x.payee].filter(Boolean).join(' · ') || x.bill_no}</div></td>
                    <td className="num mono">{x.amount ? money(x.amount) : <span className="muted">Varies</span>}{x.kind === 'salaries' && x.amount ? <div className="cell-sub">estimate</div> : null}</td>
                    <td><StatusBadge status={x.status} label={label} tone={tone} /></td>
                    <td className="right"><div className="row" style={{ justifyContent: 'flex-end', gap: 6 }}>
                      {x.voucher_id && <Link className="btn sm" to={`/expenses/${x.voucher_id}`}>Voucher</Link>}
                      {x.kind === 'salaries' && x.status !== 'paid' && <Link className="btn sm" to="/hrm/salary">Open Payroll</Link>}
                      {x.status !== 'paid' && can('accounting', x.kind === 'salaries' ? 'edit' : 'approve') && <button className="btn sm primary" onClick={() => setPaying(x)}>{x.kind === 'salaries' ? 'Mark done' : 'Pay'}</button>}
                      {x.status !== 'paid' && can('accounting', 'edit') && <button className="btn sm" onClick={() => setSkipping(x)}>Skip</button>}
                    </div></td>
                  </tr>
                );
              })}</tbody></table>
          )}
        </Card>
      )}

      {tab === 'bills' && (
        <Card title="Your recurring bills" flush>
          {!list.data ? <Loading /> : !rows.length ? <Empty title="No bills yet" sub="Add internet, electricity, SIM packages, groceries or salaries with the day they are due." /> : (
            <table className="t" data-tour="bills-list"><thead><tr><th>Bill</th><th>When</th><th className="num">Amount</th><th>Next due</th><th>Reminder</th><th /></tr></thead>
              <tbody>{rows.map((b) => (
                <tr key={b.id} className={b.active ? '' : 'muted'}>
                  <td><span className="cell-main">{b.name}</span><div className="cell-sub">{[b.bill_no, b.category, b.payee || b.vendor_name].filter(Boolean).join(' · ')}</div></td>
                  <td>{scheduleText(b)}{b.end_date && <div className="cell-sub">until {date(b.end_date)}</div>}{b.max_times && <div className="cell-sub">{b.max_times} times</div>}</td>
                  <td className="num mono">{b.kind === 'salaries' ? <>{money(b.estimate)}<div className="cell-sub">from Payroll</div></> : b.amount_varies ? <span className="muted">Varies{b.amount ? ` (~${money(b.amount)})` : ''}</span> : money(b.amount)}</td>
                  <td>{!b.active ? <StatusBadge status="inactive" label="Stopped" /> : b.overdue ? <StatusBadge status="overdue" label={`Overdue since ${date(b.oldest_open)}`} /> : b.next_due ? date(b.next_due) : <span className="muted">Ended</span>}</td>
                  <td className="muted">{b.remind_days ? `${b.remind_days} day${b.remind_days === 1 ? '' : 's'} before` : 'On the day'}{b.auto_voucher ? <div className="cell-sub">makes a draft voucher</div> : null}</td>
                  <td className="right"><div className="row" style={{ justifyContent: 'flex-end', gap: 6 }}>
                    {can('accounting', 'edit') && <button className="btn sm" onClick={() => setEditing(b)}>Edit</button>}
                    {can('accounting', 'edit') && <button className="btn sm" onClick={() => toggleActive(b)}>{b.active ? 'Stop' : 'Start'}</button>}
                    {can('accounting', 'delete') && <button className="btn sm danger" aria-label={`Delete ${b.name}`} onClick={() => setDeleting(b)}><Icon name="trash" size={14} /></button>}
                  </div></td>
                </tr>
              ))}</tbody></table>
          )}
        </Card>
      )}

      {editing && <BillForm bill={editing} categories={list.data?.categories || []} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />}
      {paying && <PayDue item={paying} bill={rows.find((b) => b.id === paying.bill_id)} onClose={() => setPaying(null)} onDone={() => { setPaying(null); reload(); }} />}
      {skipping && <ConfirmDialog title={`Skip ${skipping.name} due ${date(skipping.due_date)}?`} message="No more reminders for this date. Later dates are not affected." confirmLabel="Skip this one" reason
        onCancel={() => setSkipping(null)} onConfirm={async (reason) => { await api.post(`/api/accounting/bills/${skipping.bill_id}/skip`, { due_id: skipping.due_id, due_date: skipping.due_date, reason }); toast('Skipped', 'ok'); setSkipping(null); reload(); }} />}
      {deleting && <ConfirmDialog danger title={`Delete ${deleting.name}?`} message="The bill and its reminders are removed. A bill that already has payments can only be stopped." confirmLabel="Delete bill"
        onCancel={() => setDeleting(null)} onConfirm={async () => { try { await api.del(`/api/accounting/bills/${deleting.id}`); toast('Bill deleted', 'ok'); } catch (e) { toast(e.message, 'err'); } setDeleting(null); reload(); }} />}
    </div>
  );
}

function BillForm({ bill, categories, onClose, onSaved }) {
  const { expenseAccounts, treasury, users } = useLookups();
  const toast = useToast();
  const [vendors, setVendors] = useState([]);
  useEffect(() => { api.get('/api/accounting/vendors', { limit: 500 }).then((r) => setVendors(r.rows || [])).catch(() => {}); }, []);
  const [f, setF] = useState(() => ({
    kind: 'bill', name: '', category: '', vendor_id: '', payee: '', expense_account_id: '', amount: '', amount_varies: false, frequency: 'monthly', interval_n: 2, due_day: 1, due_month: 1,
    start_date: todayPK(), end_date: '', ends: 'never', max_times: '', remind_days: 3, notify_team: true, notify_user_ids: [], auto_voucher: false, paid_from_account_id: '', payment_method: '', salary_period: 'previous', notes: '',
    ...bill,
    ...(bill.id ? { ends: bill.end_date ? 'date' : bill.max_times ? 'times' : 'never', amount_varies: !!bill.amount_varies, notify_team: !!bill.notify_team, auto_voucher: !!bill.auto_voucher } : {}),
  }));
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const salaries = f.kind === 'salaries';
  const staff = useMemo(() => (users || []).filter((u) => !u.portal), [users]);
  const save = async (e) => {
    e?.preventDefault();
    setBusy(true); setErr('');
    const body = { ...f, end_date: f.ends === 'date' ? f.end_date : null, max_times: f.ends === 'times' ? f.max_times : null };
    try {
      if (bill.id) await api.put(`/api/accounting/bills/${bill.id}`, body); else await api.post('/api/accounting/bills', body);
      toast(bill.id ? 'Bill updated' : 'Bill added. Reminders will come before each due date.', 'ok'); onSaved();
    } catch (er) { setErr(er.message); } finally { setBusy(false); }
  };
  const pickUser = (id) => set('notify_user_ids', f.notify_user_ids.includes(id) ? f.notify_user_ids.filter((x) => x !== id) : [...f.notify_user_ids, id]);
  return (
    <Modal title={bill.id ? `Edit ${bill.name}` : 'Add a recurring bill'} size="lg" onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : bill.id ? 'Save changes' : 'Add bill'}</button></>}>
      <form onSubmit={save} className="stack">
        {err && <div className="alert err">{err}</div>}
        <div className="opt-row" data-tour="bills-kind">
          <button type="button" className={`opt ${!salaries ? 'on' : ''}`} onClick={() => set('kind', 'bill')}>A bill or expense</button>
          <button type="button" className={`opt ${salaries ? 'on' : ''}`} onClick={() => setF((x) => ({ ...x, kind: 'salaries', name: x.name || 'Salaries', category: 'Salaries', due_day: x.due_day === 1 ? 5 : x.due_day }))}>Salaries (from Payroll)</button>
        </div>
        <div className="form-grid">
          <Field label="Name" required hint={salaries ? '' : 'For example Internet, Office electricity, Jazz SIM packages'}><input className="input" value={f.name} onChange={(e) => set('name', e.target.value)} /></Field>
          {!salaries && <Field label="Category"><Select value={f.category || ''} onChange={(v) => set('category', v)} options={categories.map((c) => ({ value: c, label: c }))} /></Field>}
          {!salaries && <Field label="Vendor" hint="Optional. Or type who you pay below."><Select value={f.vendor_id || ''} onChange={(v) => set('vendor_id', v ? Number(v) : '')} options={vendors.map((v) => ({ value: v.id, label: v.name }))} /></Field>}
          {!salaries && <Field label="Paid to" hint="For example PTCL, K-Electric, the grocery shop"><input className="input" value={f.payee || ''} onChange={(e) => set('payee', e.target.value)} /></Field>}
          {!salaries && <Field label="Amount" required={!f.amount_varies} hint={f.amount_varies ? 'Optional: a usual amount, used for the totals' : ''}><CurrencyInput value={f.amount} onChange={(v) => set('amount', v)} /></Field>}
          {!salaries && <Field label="Amount changes every time"><Toggle value={f.amount_varies} onChange={(v) => set('amount_varies', v)} label="Yes, like electricity or gas" /></Field>}
          {salaries && <Field label="Salary for" hint="The amount is the monthly salary of your active employees. Payroll books the payment."><Select allowEmpty={false} value={f.salary_period} onChange={(v) => set('salary_period', v)} options={[{ value: 'previous', label: 'The month before the due date' }, { value: 'same', label: 'The same month' }]} /></Field>}

          <Field label="How often" required><Select allowEmpty={false} value={f.frequency} onChange={(v) => setF((x) => ({ ...x, frequency: v, due_day: v === 'weekly' ? 1 : x.frequency === 'weekly' ? 1 : x.due_day }))} options={FREQ} /></Field>
          {['every_n_months', 'weekly'].includes(f.frequency) && <Field label={f.frequency === 'weekly' ? 'Every how many weeks' : 'Every how many months'}><input className="input" type="number" min={1} max={24} value={f.interval_n} onChange={(e) => set('interval_n', Number(e.target.value) || 1)} /></Field>}
          {f.frequency === 'weekly'
            ? <Field label="Due on" required><Select allowEmpty={false} value={f.due_day} onChange={(v) => set('due_day', Number(v))} options={WEEKDAYS.map((d, i) => ({ value: i, label: d }))} /></Field>
            : <Field label="Due on day" required hint="A 31 in a shorter month falls on its last day"><Select allowEmpty={false} value={f.due_day} onChange={(v) => set('due_day', Number(v))} options={[...Array.from({ length: 31 }, (_, i) => ({ value: i + 1, label: nth(i + 1) })), { value: 0, label: 'Last day of the month' }]} /></Field>}
          {f.frequency === 'yearly' && <Field label="Month" required><Select allowEmpty={false} value={f.due_month} onChange={(v) => set('due_month', Number(v))} options={MONTHS.map((m, i) => ({ value: i + 1, label: m }))} /></Field>}
          <Field label="Starts" required><input className="input" type="date" value={f.start_date || ''} onChange={(e) => set('start_date', e.target.value)} /></Field>
          <Field label="Ends"><Select allowEmpty={false} value={f.ends} onChange={(v) => set('ends', v)} options={[{ value: 'never', label: 'Keeps going' }, { value: 'date', label: 'On a date' }, { value: 'times', label: 'After a number of times' }]} /></Field>
          {f.ends === 'date' && <Field label="Last date"><input className="input" type="date" value={f.end_date || ''} onChange={(e) => set('end_date', e.target.value)} /></Field>}
          {f.ends === 'times' && <Field label="Number of times" hint="For example 12 for one year of monthly bills"><input className="input" type="number" min={1} max={600} value={f.max_times || ''} onChange={(e) => set('max_times', Number(e.target.value) || '')} /></Field>}

          <Field label="Remind before (days)" hint="You are also reminded on the due date, then weekly while it is not paid"><input className="input" type="number" min={0} max={60} value={f.remind_days} onChange={(e) => set('remind_days', e.target.value === '' ? '' : Number(e.target.value))} /></Field>
          {!salaries && <Field label="Expense account" required={f.auto_voucher} hint="Where the payment is booked"><Select value={f.expense_account_id || ''} onChange={(v) => set('expense_account_id', v ? Number(v) : '')} options={expenseAccounts.map((a) => ({ value: a.id, label: `${a.code} ${a.name}` }))} /></Field>}
          {!salaries && <Field label="Usually paid from"><Select value={f.paid_from_account_id || ''} onChange={(v) => set('paid_from_account_id', v ? Number(v) : '')} options={treasury.map((a) => ({ value: a.id, label: a.name }))} /></Field>}
          {!salaries && <Field label="Make a draft voucher when it comes due"><Toggle value={f.auto_voucher} onChange={(v) => set('auto_voucher', v)} label="Ready to approve and pay" /></Field>}
        </div>
        <Field label="Who gets the reminders" className="full">
          <div className="stack" data-tour="bills-notify">
            <Toggle value={f.notify_team} onChange={(v) => set('notify_team', v)} label={salaries ? 'Everyone who can pay salaries' : 'Everyone who can see expenses'} />
            <div className="opt-row">{staff.map((u) => <button type="button" key={u.id} className={`opt ${f.notify_user_ids.includes(u.id) ? 'on' : ''}`} onClick={() => pickUser(u.id)}>{u.name}</button>)}</div>
            <div className="muted small">Reminders show in the bell and on the phone app, and by e-mail where e-mail notifications are on.</div>
          </div>
        </Field>
        <Field label="Notes" className="full"><textarea className="textarea" rows={2} value={f.notes || ''} onChange={(e) => set('notes', e.target.value)} placeholder="Account or customer number, how to pay…" /></Field>
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

function PayDue({ item, bill, onClose, onDone }) {
  const { treasury, expenseAccounts } = useLookups();
  const toast = useToast();
  const salaries = item.kind === 'salaries';
  const [f, setF] = useState({ amount: item.amount || '', account_id: bill?.paid_from_account_id || '', expense_account_id: bill?.expense_account_id || '', method: bill?.payment_method || 'Cash', reference_no: '', date: todayPK(), note: '', mode: 'pay', voucher: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const go = async () => {
    setBusy(true); setErr('');
    try {
      if (f.mode === 'link') { await api.post(`/api/accounting/bills/${item.bill_id}/link`, { due_id: item.due_id, due_date: item.due_date, voucher: f.voucher }); toast('Voucher linked', 'ok'); }
      else { await api.post(`/api/accounting/bills/${item.bill_id}/pay`, { ...f, due_id: item.due_id, due_date: item.due_date }); toast(salaries ? 'Marked done' : 'Paid. The expense voucher is in Expense Vouchers.', 'ok'); }
      onDone();
    } catch (e) { setErr(e.message); } finally { setBusy(false); }
  };
  return (
    <Modal title={`${salaries ? 'Mark done' : 'Pay'}: ${item.name} due ${date(item.due_date)}`} size="sm" onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy} onClick={go}>{busy ? 'Saving…' : salaries ? 'Mark done' : f.mode === 'link' ? 'Link voucher' : 'Pay and record'}</button></>}>
      <div className="stack">
        {err && <div className="alert err">{err}</div>}
        {salaries ? <div>Pay the salaries in <Link to="/hrm/salary">Payroll</Link>. This only ticks the reminder off; it is ticked off by itself once every payslip for the month is paid.</div> : (
          <>
            <div className="opt-row">
              <button type="button" className={`opt ${f.mode === 'pay' ? 'on' : ''}`} onClick={() => set('mode', 'pay')}>Pay now</button>
              <button type="button" className={`opt ${f.mode === 'link' ? 'on' : ''}`} onClick={() => set('mode', 'link')}>Already entered as a voucher</button>
            </div>
            {f.mode === 'link' ? <Field label="Voucher number" hint="For example EV-00123"><input className="input" value={f.voucher} onChange={(e) => set('voucher', e.target.value)} /></Field> : (
              <div className="form-grid">
                <Field label="Amount paid" required><CurrencyInput value={f.amount} onChange={(v) => set('amount', v)} /></Field>
                <Field label="Paid from" required><Select value={f.account_id || ''} onChange={(v) => set('account_id', v ? Number(v) : '')} options={treasury.map((a) => ({ value: a.id, label: a.name }))} /></Field>
                {!item.voucher_id && <Field label="Expense account" required><Select value={f.expense_account_id || ''} onChange={(v) => set('expense_account_id', v ? Number(v) : '')} options={expenseAccounts.map((a) => ({ value: a.id, label: `${a.code} ${a.name}` }))} /></Field>}
                <Field label="Method"><Select allowEmpty={false} value={f.method} onChange={(v) => set('method', v)} options={['Cash', 'Bank transfer', 'Cheque', 'Online', 'Card'].map((m) => ({ value: m, label: m }))} /></Field>
                <Field label="Reference / bill no."><input className="input" value={f.reference_no} onChange={(e) => set('reference_no', e.target.value)} /></Field>
                <Field label="Date paid"><input className="input" type="date" value={f.date} onChange={(e) => set('date', e.target.value)} /></Field>
              </div>
            )}
            {f.mode === 'pay' && <div className="muted small">This makes (or uses) the expense voucher, approves it and pays it from the account you pick.</div>}
          </>
        )}
      </div>
    </Modal>
  );
}

/** Small card for the Accounting dashboard: bills due in the next 7 days and anything overdue. */
export function BillsDueCard() {
  const { data } = useFetch('/api/accounting/bills/upcoming', { days: 7 });
  const open = (data || []).filter((x) => x.status !== 'paid');
  if (!open.length) return null;
  return (
    <Card title="Bills due this week" actions={<Link to="/accounting/bills" className="btn sm">All bills</Link>} flush>
      <table className="t"><tbody>{open.slice(0, 6).map((x) => <tr key={`${x.bill_id}-${x.due_date}`}><td><span className="cell-main">{x.name}</span><div className="cell-sub">{x.payee || x.category || ''}</div></td>
        <td>{date(x.due_date)}<div className="cell-sub">{whenText(x.days_left)}</div></td><td className="num mono">{x.amount ? money(x.amount) : '—'}</td>
        <td><StatusBadge status={x.status} label={(STATUS[x.status] || STATUS.upcoming)[0]} tone={(STATUS[x.status] || STATUS.upcoming)[1]} /></td></tr>)}</tbody></table>
    </Card>
  );
}
