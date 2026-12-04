import { all, get, run, tx, nextNo } from '../db.js';
import { notify } from '../audit.js';
import { audit } from '../audit.js';
import { addDays, bad, int, now, today, moneyText } from '../util.js';
import { createVoucher, submitVoucher, approveVoucher, payVoucher } from './expenses.js';

/**
 * Recurring bills & due reminders. A bill (internet, electricity, SIM package, groceries, salaries...) repeats on a
 * schedule; each due date becomes a row in recurring_bill_dues once it enters the reminder window. Reminders go to the
 * bell, phone push and e-mail (where switched on). Paying a due goes through a normal expense voucher, so the books stay
 * in one place. The "salaries" kind only reminds and points to Payroll: payroll books the salary itself.
 */
export const BILL_FREQUENCIES = ['monthly', 'every_n_months', 'quarterly', 'yearly', 'weekly'];
export const BILL_KINDS = ['bill', 'salaries'];
export const BILL_CATEGORIES = ['Internet', 'Phone & SIM packages', 'Electricity', 'Gas', 'Water', 'Rent', 'Groceries & kitchen', 'Salaries', 'Fuel & transport', 'Software & subscriptions', 'Maintenance', 'Insurance', 'Taxes & fees', 'Other'];

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const pad = (n) => String(n).padStart(2, '0');
const lastDayOf = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate(); // m is 1-12
const dow = (d) => new Date(`${d}T00:00:00Z`).getUTCDay();
const str = (v, n = 200) => { const t = String(v ?? '').trim().slice(0, n); return t || null; };
const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
const monthStep = (b) => (b.frequency === 'quarterly' ? 3 : b.frequency === 'yearly' ? 12 * Math.max(1, b.interval_n || 1) : b.frequency === 'every_n_months' ? Math.max(1, b.interval_n || 1) : 1);
export const userIds = (b) => { try { return (JSON.parse(b.notify_user_ids || '[]') || []).map(Number).filter(Boolean); } catch { return []; } };

/**
 * Due dates of a bill between `from` and `to` (inclusive), in order. `due_day` is the day of the month (0 = last day; a
 * 31 in a 30-day month falls on the 30th) or, for weekly bills, the weekday (0 = Sunday). Stops at end_date and after
 * max_times due dates counted from the start date.
 */
export function occurrences(b, from, to) {
  const out = [];
  const start = b.start_date;
  const stop = b.end_date && b.end_date < to ? b.end_date : to;
  let index = 0;
  const ok = (d) => (!b.max_times || index < b.max_times);
  if (b.frequency === 'weekly') {
    const step = 7 * Math.max(1, b.interval_n || 1);
    let d = addDays(start, ((Number(b.due_day) - dow(start)) % 7 + 7) % 7);
    for (let i = 0; i < 2000 && d <= stop && ok(d); i++, index++, d = addDays(d, step)) if (d >= from) out.push(d);
    return out;
  }
  const step = monthStep(b);
  let [y, m] = start.split('-').map(Number);
  if (b.frequency === 'yearly' && b.due_month) { if (b.due_month < m) y += 1; m = b.due_month; }
  for (let i = 0; i < 2000; i++) {
    const last = lastDayOf(y, m);
    const day = !b.due_day ? last : Math.min(b.due_day, last);
    const d = `${y}-${pad(m)}-${pad(day)}`;
    if (d > stop) break;
    if (d >= start) {
      if (!ok(d)) break;
      if (d >= from) out.push(d);
      index++;
    }
    m += step; while (m > 12) { m -= 12; y += 1; }
  }
  return out;
}

/** The next due date on or after `from` (default today), or null when the bill has ended. */
export const nextDue = (b, from = today()) => occurrences(b, from, addDays(from, 800))[0] || null;

/** Estimated salaries for the "salaries" kind: the monthly salary of every active employee. */
const salaryTotal = () => get("SELECT COALESCE(SUM(salary),0) s FROM employees WHERE status='active'")?.s || 0;
const salaryPeriod = (b, due) => {
  const [y, m] = due.split('-').map(Number);
  if (b.salary_period === 'same') return `${y}-${pad(m)}`;
  return m === 1 ? `${y - 1}-12` : `${y}-${pad(m - 1)}`;
};

export function cleanBill(inp, prev = {}) {
  const v = { ...prev, ...inp };
  const name = str(v.name, 120);
  if (!name) throw bad('Give the bill a name, for example Internet or Office electricity');
  const kind = BILL_KINDS.includes(v.kind) ? v.kind : 'bill';
  const frequency = BILL_FREQUENCIES.includes(v.frequency) ? v.frequency : 'monthly';
  const interval_n = Math.max(1, Math.min(24, int(v.interval_n, 1) || 1));
  let due_day = int(v.due_day, 1);
  if (frequency === 'weekly') { if (due_day < 0 || due_day > 6) throw bad('Pick the weekday the bill is due'); }
  else if (due_day < 0 || due_day > 31) throw bad('Due day must be 1 to 31, or "last day of the month"');
  const due_month = frequency === 'yearly' ? int(v.due_month, 0) || null : null;
  if (due_month && (due_month < 1 || due_month > 12)) throw bad('Pick the month of the year the bill is due');
  const start_date = str(v.start_date, 10) || today();
  if (!DATE.test(start_date)) throw bad('Start date must be a date');
  const end_date = str(v.end_date, 10);
  if (end_date && (!DATE.test(end_date) || end_date < start_date)) throw bad('End date must be after the start date');
  const max_times = int(v.max_times, 0) || null;
  if (max_times && (max_times < 1 || max_times > 600)) throw bad('Number of times must be between 1 and 600');
  const amount_varies = v.amount_varies ? 1 : 0;
  const amount = int(v.amount, 0);
  if (amount < 0) throw bad('Amount cannot be negative');
  if (kind === 'bill' && !amount_varies && amount <= 0) throw bad('Enter the amount, or tick "Amount changes every time"');
  const expense_account_id = int(v.expense_account_id, 0) || null;
  if (expense_account_id) { const a = get('SELECT type FROM accounts WHERE id=?', expense_account_id); if (!a || a.type !== 'expense') throw bad('Select a valid expense account'); }
  const auto_voucher = kind === 'bill' && v.auto_voucher ? 1 : 0;
  if (auto_voucher && !expense_account_id) throw bad('Pick the expense account so a draft voucher can be made for you');
  const vendor_id = int(v.vendor_id, 0) || null;
  if (vendor_id && !get('SELECT id FROM vendors WHERE id=?', vendor_id)) throw bad('Vendor not found');
  const project_id = int(v.project_id, 0) || null;
  if (project_id && !get('SELECT id FROM projects WHERE id=?', project_id)) throw bad('Project not found');
  const paid_from_account_id = int(v.paid_from_account_id, 0) || null;
  const remind_days = Math.max(0, Math.min(60, int(v.remind_days, 3)));
  const ids = [...new Set((Array.isArray(v.notify_user_ids) ? v.notify_user_ids : (() => { try { return JSON.parse(v.notify_user_ids || '[]'); } catch { return []; } })()).map(Number).filter(Boolean))];
  for (const id of ids) if (!get('SELECT 1 FROM users u JOIN roles r ON r.id=u.role_id WHERE u.id=? AND r.portal=0', id)) throw bad('Reminders can only go to staff');
  const notify_team = v.notify_team === undefined ? 1 : v.notify_team ? 1 : 0;
  if (!notify_team && !ids.length) throw bad('Choose who gets the reminders');
  return {
    name, kind, category: str(v.category, 60) || (kind === 'salaries' ? 'Salaries' : null), vendor_id, payee: str(v.payee, 120), expense_account_id, project_id,
    amount: kind === 'salaries' ? 0 : amount, amount_varies: kind === 'salaries' ? 1 : amount_varies, frequency, interval_n, due_day, due_month, start_date, end_date, max_times,
    remind_days, notify_team, notify_user_ids: JSON.stringify(ids), auto_voucher, paid_from_account_id, payment_method: str(v.payment_method, 40),
    salary_period: v.salary_period === 'same' ? 'same' : 'previous', active: v.active === undefined ? 1 : v.active ? 1 : 0, notes: str(v.notes, 1000),
  };
}

const COLS = ['name', 'kind', 'category', 'vendor_id', 'payee', 'expense_account_id', 'project_id', 'amount', 'amount_varies', 'frequency', 'interval_n', 'due_day', 'due_month', 'start_date', 'end_date', 'max_times', 'remind_days', 'notify_team', 'notify_user_ids', 'auto_voucher', 'paid_from_account_id', 'payment_method', 'salary_period', 'active', 'notes'];

export function createBill(inp, req) {
  const d = cleanBill(inp);
  return tx(() => {
    const no = nextNo('RB', 'RB', 4);
    const id = Number(run(`INSERT INTO recurring_bills(bill_no,${COLS.join(',')},created_by,created_at) VALUES(?,${COLS.map(() => '?').join(',')},?,?)`, no, ...COLS.map((c) => d[c]), req.user.id, now()).lastInsertRowid);
    audit(req, 'Added recurring bill', 'recurring_bill', id, `${no} ${d.name}`);
    runBillTick({ only: id });
    return id;
  });
}

export function updateBill(id, inp, req) {
  const b = get('SELECT * FROM recurring_bills WHERE id=?', id);
  if (!b) throw bad('Bill not found');
  const d = cleanBill(inp, b);
  run(`UPDATE recurring_bills SET ${COLS.map((c) => `${c}=?`).join(',')}, updated_at=? WHERE id=?`, ...COLS.map((c) => d[c]), now(), id);
  // due dates not yet paid follow the new schedule: drop open rows the new schedule no longer has (their drafts stay as drafts)
  const keep = new Set(occurrences(d, '0000-01-01', addDays(today(), 400)));
  for (const r of all("SELECT id,due_date FROM recurring_bill_dues WHERE bill_id=? AND status='due' AND voucher_id IS NULL", id)) if (!keep.has(r.due_date)) run('DELETE FROM recurring_bill_dues WHERE id=?', r.id);
  if (!d.amount_varies) run("UPDATE recurring_bill_dues SET amount=? WHERE bill_id=? AND status='due' AND voucher_id IS NULL", d.amount, id);
  audit(req, 'Edited recurring bill', 'recurring_bill', id, `${b.bill_no} ${d.name}`);
  runBillTick({ only: id });
}

export function deleteBill(id, req) {
  const b = get('SELECT * FROM recurring_bills WHERE id=?', id);
  if (!b) throw bad('Bill not found');
  if (get("SELECT 1 FROM recurring_bill_dues WHERE bill_id=? AND status='paid'", id)) throw bad('This bill has payments on record. Stop it instead, so its history stays.');
  run('DELETE FROM recurring_bill_dues WHERE bill_id=?', id);
  run('DELETE FROM recurring_bills WHERE id=?', id);
  audit(req, 'Deleted recurring bill', 'recurring_bill', id, `${b.bill_no} ${b.name}`);
}

/** Who hears about a bill: everyone who can see expenses (or approve payroll, for salaries) when "team" is on, plus the people picked. */
function recipients(b) {
  const ids = new Set(userIds(b));
  if (b.notify_team) {
    const [mod, act] = b.kind === 'salaries' ? ['hrm', 'approve'] : ['accounting', 'view'];
    for (const u of all(`SELECT DISTINCT u.id FROM users u JOIN roles r ON r.id=u.role_id LEFT JOIN role_permissions p ON p.role_id=r.id AND p.module=? AND p.action=?
      WHERE u.active=1 AND r.portal=0 AND (r.name='Super Admin' OR p.role_id IS NOT NULL)`, mod, act)) ids.add(u.id);
  }
  return [...ids].filter((id) => get('SELECT 1 FROM users WHERE id=? AND active=1', id));
}

const who = (b) => b.payee || (b.vendor_id ? get('SELECT name FROM vendors WHERE id=?', b.vendor_id)?.name : null);
const label = (b, amount) => `${b.name}${who(b) ? ` (${who(b)})` : ''}${amount ? `: ${moneyText(amount)}` : ''}`;

/** Make the draft expense voucher for a due (status "created", ready to approve and pay). */
function draftVoucher(b, due) {
  const sys = { user: { id: b.created_by, name: 'Recurring bills', role: 'system' } };
  const vid = createVoucher({ date: due.due_date, expense_account_id: b.expense_account_id, vendor_id: b.vendor_id, project_id: b.project_id, amount: due.amount,
    description: `${b.name} due ${due.due_date} (${b.bill_no})`, payment_method: b.payment_method, paid_from_account_id: b.paid_from_account_id, due_date: due.due_date,
    notes: `Made automatically from recurring bill ${b.bill_no}` }, sys);
  run('UPDATE recurring_bill_dues SET voucher_id=? WHERE id=?', vid, due.id);
  return vid;
}

/** Keep a due in step with its voucher: paid when the voucher is paid, back to open when the voucher was voided or deleted. */
function syncDue(d) {
  if (!d.voucher_id || d.status === 'skipped') return d;
  const v = get('SELECT status,paid_amount,amount FROM expense_vouchers WHERE id=?', d.voucher_id);
  if (!v || v.status === 'void') { run("UPDATE recurring_bill_dues SET voucher_id=NULL, status='due', paid_at=NULL WHERE id=?", d.id); return { ...d, voucher_id: null, status: 'due' }; }
  if (v.status === 'paid' && d.status !== 'paid') { run("UPDATE recurring_bill_dues SET status='paid', amount=?, paid_at=? WHERE id=?", v.amount, now(), d.id); return { ...d, status: 'paid', amount: v.amount }; }
  return d;
}

/**
 * Create due rows that came into the reminder window, make draft vouchers where asked, and send reminders:
 * once in the "coming up" window, once on the due date, then once a week while overdue. Safe to run any number of
 * times a day: every notification carries a dedupe key.
 */
export function runBillTick({ only } = {}) {
  const t = today();
  let sent = 0;
  const bills = all(`SELECT * FROM recurring_bills WHERE active=1${only ? ' AND id=?' : ''}`, ...(only ? [only] : []));
  for (const b of bills) {
    const created = String(b.created_at || t).slice(0, 10);
    const from = created > b.start_date ? created : b.start_date;
    for (const dd of occurrences(b, from, addDays(t, b.remind_days))) {
      const amount = b.kind === 'salaries' ? salaryTotal() : b.amount;
      const ins = run('INSERT OR IGNORE INTO recurring_bill_dues(bill_id,due_date,amount,status,created_at) VALUES(?,?,?,?,?)', b.id, dd, amount, 'due', now());
      if (ins.changes && b.auto_voucher && b.kind === 'bill' && amount > 0 && b.expense_account_id) {
        try { draftVoucher(b, { id: Number(ins.lastInsertRowid), due_date: dd, amount }); } catch (e) { console.error('[bills] draft voucher', e.message); }
      }
    }
  }
  const open = all(`SELECT d.*, b.id b_id FROM recurring_bill_dues d JOIN recurring_bills b ON b.id=d.bill_id WHERE b.active=1 AND d.status='due'${only ? ' AND b.id=?' : ''}`, ...(only ? [only] : []));
  const byId = new Map(bills.map((b) => [b.id, b]));
  for (let d of open) {
    const b = byId.get(d.bill_id) || get('SELECT * FROM recurring_bills WHERE id=?', d.bill_id);
    d = syncDue(d);
    if (d.status !== 'due') continue;
    if (b.kind === 'salaries') {
      const period = salaryPeriod(b, d.due_date);
      const pr = get("SELECT COUNT(*) n, SUM(CASE WHEN status='paid' THEN 1 ELSE 0 END) paid FROM payroll WHERE period=?", period);
      if (pr.n > 0 && pr.paid === pr.n) { run("UPDATE recurring_bill_dues SET status='paid', paid_at=?, note=? WHERE id=?", now(), `All ${period} payslips paid in Payroll`, d.id); continue; }
    }
    const left = daysBetween(t, d.due_date);
    const link = b.kind === 'salaries' ? '/hrm/salary' : d.voucher_id ? `/expenses/${d.voucher_id}` : `/accounting/bills?due=${d.id}`;
    const to = recipients(b);
    const what = label(b, d.amount);
    if (left > 0 && left <= b.remind_days) {
      notify(to, 'bill', `${b.name} due ${left === 1 ? 'tomorrow' : `in ${left} days`}`, `${what}, due ${d.due_date}.${b.kind === 'salaries' ? ' Prepare payroll.' : ''}`, link, { dedupe: `bill-${d.id}-soon` }); sent++;
    } else if (left === 0) {
      notify(to, 'bill', `${b.name} due today`, `${what} is due today.`, link, { dedupe: `bill-${d.id}-today` }); sent++;
    } else if (left < 0) {
      const week = Math.floor((-left - 1) / 7);
      notify(to, 'overdue', `${b.name} overdue`, `${what} was due ${d.due_date} (${-left} day${left === -1 ? '' : 's'} ago) and is not marked paid.`, link, { dedupe: `bill-${d.id}-late-${week}` }); sent++;
    }
  }
  return { sent };
}

/** Bills with their next due date and open dues, for the list. */
export function listBills() {
  const t = today();
  for (const d of all("SELECT * FROM recurring_bill_dues WHERE status='due' AND voucher_id IS NOT NULL")) syncDue(d);
  return all(`SELECT b.*, v.name vendor_name, a.name account_name FROM recurring_bills b LEFT JOIN vendors v ON v.id=b.vendor_id LEFT JOIN accounts a ON a.id=b.expense_account_id ORDER BY b.active DESC, b.name`).map((b) => {
    const open = get("SELECT COUNT(*) n, MIN(due_date) oldest, COALESCE(SUM(amount),0) total FROM recurring_bill_dues WHERE bill_id=? AND status='due'", b.id);
    const nd = b.active ? nextDue(b, t) : null;
    return { ...b, notify_user_ids: userIds(b), next_due: nd, open_count: open.n, oldest_open: open.oldest, overdue: !!(open.oldest && open.oldest < t), estimate: b.kind === 'salaries' ? salaryTotal() : b.amount };
  });
}

/**
 * What is coming due in the next `days` days, plus every open (unpaid) due from before. Due rows already made are shown
 * with their status; later dates are worked out from the schedule.
 */
export function upcoming(days = 30) {
  const t = today(), to = addDays(t, Math.max(1, Math.min(366, int(days, 30))));
  const out = [];
  const bills = all('SELECT b.*, v.name vendor_name FROM recurring_bills b LEFT JOIN vendors v ON v.id=b.vendor_id WHERE b.active=1');
  for (const b of bills) {
    const rows = new Map(all('SELECT * FROM recurring_bill_dues WHERE bill_id=? AND (status=\'due\' OR due_date>=?)', b.id, t).map((d) => [d.due_date, syncDue(d)]));
    const created = String(b.created_at || t).slice(0, 10);
    const dates = new Set([...[...rows.keys()].filter((d) => d <= to), ...occurrences(b, created > t ? created : t, to)]);
    for (const dd of dates) {
      const r = rows.get(dd);
      if (r && r.status === 'skipped') continue;
      const left = daysBetween(t, dd);
      out.push({
        bill_id: b.id, bill_no: b.bill_no, name: b.name, kind: b.kind, category: b.category, payee: b.payee || b.vendor_name || null, due_date: dd, days_left: left,
        amount: r ? r.amount : b.kind === 'salaries' ? salaryTotal() : b.amount, amount_varies: b.amount_varies, due_id: r?.id ?? null, voucher_id: r?.voucher_id ?? null,
        status: r?.status === 'paid' ? 'paid' : left < 0 ? 'overdue' : left === 0 ? 'today' : r ? 'due' : 'upcoming',
      });
    }
  }
  return out.sort((a, b) => a.due_date.localeCompare(b.due_date) || a.name.localeCompare(b.name));
}

/** Get the due row for a bill and date, making it if the date is in the schedule but not yet in the window. */
export function ensureDue(billId, dueDate) {
  const b = get('SELECT * FROM recurring_bills WHERE id=?', billId);
  if (!b) throw bad('Bill not found');
  if (!DATE.test(String(dueDate || ''))) throw bad('Pick the due date');
  if (!occurrences(b, dueDate, dueDate).length && !get('SELECT 1 FROM recurring_bill_dues WHERE bill_id=? AND due_date=?', billId, dueDate)) throw bad('That date is not one of this bill\'s due dates');
  run('INSERT OR IGNORE INTO recurring_bill_dues(bill_id,due_date,amount,status,created_at) VALUES(?,?,?,?,?)', billId, dueDate, b.kind === 'salaries' ? salaryTotal() : b.amount, 'due', now());
  return get('SELECT * FROM recurring_bill_dues WHERE bill_id=? AND due_date=?', billId, dueDate);
}

/**
 * Mark a due paid. Salaries are only ticked off (Payroll books them). A bill is paid through its expense voucher: the
 * draft made for it, or a new one, is submitted, approved and paid from the chosen cash or bank account in one step.
 */
export function payDue(dueId, inp, req) {
  return tx(() => {
    const d = get('SELECT * FROM recurring_bill_dues WHERE id=?', dueId);
    if (!d) throw bad('Due not found');
    if (d.status === 'paid') throw bad('Already marked paid');
    const b = get('SELECT * FROM recurring_bills WHERE id=?', d.bill_id);
    if (b.kind === 'salaries') {
      run("UPDATE recurring_bill_dues SET status='paid', paid_at=?, paid_by=?, note=? WHERE id=?", now(), req.user.id, str(inp.note, 300) || 'Marked done; salaries are paid in Payroll', d.id);
      audit(req, 'Marked salaries done', 'recurring_bill', b.id, `${b.bill_no} ${d.due_date}`);
      return { voucher_id: null };
    }
    const amount = int(inp.amount, 0) || d.amount;
    if (amount <= 0) throw bad('Enter the amount paid');
    if (!inp.account_id) throw bad('Pick the cash or bank account it was paid from');
    let vid = d.voucher_id;
    const pay = { account_id: inp.account_id, method: inp.method || b.payment_method, reference_no: inp.reference_no, date: inp.date || today() };
    if (vid) {
      const v = get('SELECT * FROM expense_vouchers WHERE id=?', vid);
      if (['created', 'rejected'].includes(v.status)) {
        if (amount !== v.amount) run('UPDATE expense_vouchers SET amount=?, unit_cost=?, quantity=1 WHERE id=?', amount, amount, vid);
        submitVoucher(vid, req);
      }
      const v2 = get('SELECT status FROM expense_vouchers WHERE id=?', vid);
      if (v2.status === 'submitted') approveVoucher(vid, req);
      const v3 = get('SELECT status FROM expense_vouchers WHERE id=?', vid);
      if (['approved', 'partial'].includes(v3.status)) payVoucher(vid, pay, req);
    } else {
      const acc = inp.expense_account_id || b.expense_account_id;
      if (!acc) throw bad('Pick the expense account for this payment');
      vid = createVoucher({ date: pay.date, expense_account_id: acc, vendor_id: b.vendor_id, project_id: b.project_id, amount, description: `${b.name} due ${d.due_date} (${b.bill_no})`,
        payment_method: pay.method, reference_no: pay.reference_no, paid_from_account_id: inp.account_id, notes: str(inp.note, 300) }, req);
      submitVoucher(vid, req); approveVoucher(vid, req); payVoucher(vid, pay, req);
    }
    run("UPDATE recurring_bill_dues SET status='paid', amount=?, voucher_id=?, paid_at=?, paid_by=?, note=COALESCE(?,note) WHERE id=?", amount, vid, now(), req.user.id, str(inp.note, 300), d.id);
    audit(req, 'Paid recurring bill', 'recurring_bill', b.id, `${b.bill_no} ${d.due_date} ${amount}`);
    return { voucher_id: vid };
  });
}

/** Skip one due date (for example the bill was waived this month). */
export function skipDue(dueId, inp, req) {
  const d = get('SELECT * FROM recurring_bill_dues WHERE id=?', dueId);
  if (!d) throw bad('Due not found');
  if (d.status === 'paid') throw bad('A paid due cannot be skipped');
  const reason = str(inp.reason, 300);
  if (!reason) throw bad('Say why this one is skipped');
  run("UPDATE recurring_bill_dues SET status='skipped', note=?, paid_by=?, paid_at=? WHERE id=?", reason, req.user.id, now(), d.id);
  audit(req, 'Skipped recurring bill due', 'recurring_bill', d.bill_id, `${d.due_date}: ${reason}`);
}

/** Link a voucher that was already entered by hand, so the due is not paid twice. */
export function linkDue(dueId, voucherId, req) {
  const d = get('SELECT * FROM recurring_bill_dues WHERE id=?', dueId);
  if (!d) throw bad('Due not found');
  const v = get('SELECT * FROM expense_vouchers WHERE id=? OR voucher_no=?', int(voucherId, 0), String(voucherId || '').trim());
  if (!v || v.status === 'void') throw bad('Voucher not found');
  if (get('SELECT 1 FROM recurring_bill_dues WHERE voucher_id=? AND id<>?', v.id, d.id)) throw bad('That voucher is already linked to another due');
  run('UPDATE recurring_bill_dues SET voucher_id=?, amount=? WHERE id=?', v.id, v.amount, d.id);
  syncDue({ ...d, voucher_id: v.id });
  audit(req, 'Linked voucher to recurring bill', 'recurring_bill', d.bill_id, `${d.due_date} ${v.voucher_no}`);
}

export function billDetail(id) {
  const b = listBills().find((x) => x.id === Number(id));
  if (!b) return null;
  const dues = all(`SELECT d.*, v.voucher_no, v.status voucher_status, u.name paid_by_name FROM recurring_bill_dues d LEFT JOIN expense_vouchers v ON v.id=d.voucher_id
    LEFT JOIN users u ON u.id=d.paid_by WHERE d.bill_id=? ORDER BY d.due_date DESC LIMIT 60`, id);
  const next = occurrences(b, today(), addDays(today(), 400)).slice(0, 6);
  return { ...b, dues, schedule: next };
}
