import { Router } from 'express';
import { assertRecordEmailFree, assertUserEmailFree } from '../services/uniqueEmail.js';
import { all, get, run, tx, update, nextNo, getSetting } from '../db.js';
import { can, hasPerm, requireStaff } from '../rbac.js';
import { audit, notify, notifyPerm } from '../audit.js';
import { crud, sendTable, uploader } from './helpers.js';
import { removeRef } from '../services/storage.js';
import { asyncH, bad, notFound, int, now, today, jparse, addDays, moneyText, curCode } from '../util.js';
import { postJournal, assertTreasury, assertFunds } from '../services/accounting.js';
import { payCommission } from '../services/commissions.js';
import { assertSeatAvailable } from '../services/plans.js';
import { attendanceSummary, createLeave, decideLeave, leaveBalances, commissionDue, ATTENDANCE_STATUS } from '../services/hr.js';
import { attendanceDeduction, attendanceRules, deleteShift, judgeDay, listShifts, officeHours, saveAttendanceRules, saveOfficeHours, saveShift, scheduleFor, setEmployeeSchedule } from '../services/workSchedule.js';

const r = Router();
r.use(requireStaff);

const ECOLS = ['name', 'cnic', 'dob', 'gender', 'phone', 'email', 'address', 'emergency_contact', 'department', 'designation', 'hire_date', 'employment_type',
  'salary', 'commission_note', 'bonus', 'manager_id', 'branch', 'user_id', 'father_name', 'created_at'];
const emp = Router();
crud(emp, {
  table: 'employees', module: 'hrm', cols: ['emp_code', ...ECOLS], search: ['employees.name', 'employees.emp_code', 'employees.phone', 'employees.cnic'],
  filters: ['department', 'status', 'designation'], required: ['name'], label: 'employee', orderBy: 'employees.name',
  select: `SELECT employees.*, m.name manager_name, u.email login_email FROM employees LEFT JOIN employees m ON m.id=employees.manager_id LEFT JOIN users u ON u.id=employees.user_id`,
  before: (d, req, existing) => {
    if (!existing) d.emp_code = nextNo('EMP', 'EMP', 4); else delete d.emp_code;
    delete d.status; // status changes go through the approval workflow (default 'draft')
    if (d.cnic && !/^\d{5}-?\d{7}-?\d$/.test(d.cnic)) throw bad('CNIC must look like 12345-1234567-1');
    if (d.salary !== undefined) { d.salary = int(d.salary); if (d.salary < 0) throw bad('Salary cannot be negative'); }
    if (d.manager_id === '') d.manager_id = null;
    if (d.user_id === '') d.user_id = null;
    if (d.email !== undefined && d.email !== null) { d.email = String(d.email).trim() || null; assertRecordEmailFree('employees', d.email, existing); }
    const linkedId = d.user_id === undefined ? existing?.user_id : d.user_id;
    if (existing && linkedId && d.email) assertUserEmailFree(String(d.email).trim(), Number(linkedId));
    if (d.user_id && get('SELECT 1 FROM employees WHERE user_id=? AND id<>?', d.user_id, existing?.id ?? 0)) throw bad('That login is already linked to another employee');
  },
  // keep the linked login's name, email and phone in step with the employee record
  // (only for a login that was already linked, so linking an existing user never overwrites their details)
  after: (id, _req, existing) => {
    const e = get('SELECT * FROM employees WHERE id=?', id);
    if (!e?.user_id || !existing || existing.user_id !== e.user_id) return;
    const u = get('SELECT * FROM users WHERE id=?', e.user_id);
    if (!u) return;
    run('UPDATE users SET name=COALESCE(?,name), email=COALESCE(?,email), phone=COALESCE(?,phone) WHERE id=?', e.name || null, e.email?.trim() || null, e.phone || null, u.id);
  },
  // terminated staff stay on file but are hidden from the default list; ask for them with ?status=terminated or ?include_terminated=1
  scope: (r) => (r.query.status || r.query.include_terminated ? null : { sql: "employees.status<>'terminated'", params: [] }),
  canDelete: (e) => { if (e.status !== 'draft') throw bad('Only draft employees can be deleted — mark inactive instead'); if (get('SELECT 1 FROM payroll WHERE employee_id=?', e.id)) throw bad('Employee has payroll records'); },
});
// crud strips status on update; creation needs it — patch after insert via before hook workaround
r.use('/employees', emp);
const photoUp = uploader('media', 'image', 8);
r.post('/employees/:id(\\d+)/photo', can('hrm', 'edit'), photoUp.single('photo'), asyncH((req, res) => {
  const e = get('SELECT * FROM employees WHERE id=?', req.params.id);
  if (!e) throw notFound();
  if (!req.file) throw bad('Choose a photo');
  run('UPDATE employees SET photo=? WHERE id=?', `media/${req.file.filename}`, e.id);
  if (e.photo) removeRef(e.photo).catch(() => {});
  audit(req, 'Employee photo updated', 'employee', e.id, e.name);
  res.json({ photo: `media/${req.file.filename}` });
}));
/** Remove the picture and delete the stored file; the avatar falls back to the person's initials. */
r.delete('/employees/:id(\\d+)/photo', can('hrm', 'edit'), asyncH((req, res) => {
  const e = get('SELECT * FROM employees WHERE id=?', req.params.id);
  if (!e) throw notFound();
  if (!e.photo) throw bad('This employee has no photo to remove');
  run('UPDATE employees SET photo=NULL WHERE id=?', e.id);
  removeRef(e.photo).catch(() => {});
  audit(req, 'Employee photo removed', 'employee', e.id, e.name);
  res.json({ photo: null });
}));
r.post('/employees/:id(\\d+)/workflow', can('hrm', 'approve'), asyncH((req, res) => {
  const e = get('SELECT * FROM employees WHERE id=?', req.params.id);
  if (!e) throw notFound();
  if (e.status === 'terminated') throw bad('This employee has been terminated');
  const next = { approve: ['draft', 'approved'], activate: ['approved', 'active'], deactivate: ['active', 'inactive'], reactivate: ['inactive', 'active'] }[req.body.action];
  if (!next) throw bad('Unknown action');
  if (e.status !== next[0]) throw bad(`Employee must be ${next[0]} to ${req.body.action}`);
  run('UPDATE employees SET status=? WHERE id=?', next[1], e.id);
  audit(req, `Employee ${req.body.action}`, 'employee', e.id, e.name);
  res.json({ status: next[1] });
}));
/**
 * Terminate an employee: records the date and reason, switches off the linked login (and signs it out),
 * and keeps every payroll, attendance, leave and document record. Terminated staff drop out of active lists.
 */
r.post('/employees/:id(\\d+)/terminate', can('hrm', 'approve'), asyncH((req, res) => {
  const e = get('SELECT * FROM employees WHERE id=?', req.params.id);
  if (!e) throw notFound();
  if (e.status === 'terminated') throw bad('This employee is already terminated');
  const date = String(req.body.date || today()).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) throw bad('Termination date must be a valid date');
  const reason = String(req.body.reason || '').trim();
  if (!reason) throw bad('Reason is required');
  if (reason.length > 500) throw bad('Reason must be 500 characters or fewer');
  const u = e.user_id ? get('SELECT u.id, u.email, r.name role FROM users u JOIN roles r ON r.id=u.role_id WHERE u.id=?', e.user_id) : null;
  if (u && u.id === req.user.id) throw bad('You cannot terminate your own account');
  if (u?.role === 'Super Admin' && !req.user.isSuper) throw bad('Only a Super Admin can terminate a Super Admin');
  tx(() => {
    run("UPDATE employees SET status='terminated', terminated_date=?, termination_reason=? WHERE id=?", date, reason, e.id);
    if (u) run('UPDATE users SET active=0, token_version=token_version+1 WHERE id=?', u.id);
  });
  audit(req, 'Employee terminated', 'employee', e.id, `${e.name} (${e.emp_code}) effective ${date}: ${reason}${u ? ` — login ${u.email} disabled` : ''}`);
  res.json({ status: 'terminated', terminated_date: date, termination_reason: reason, login_disabled: !!u });
}));
/**
 * Reinstate a terminated employee (terminated by mistake, or rehired): back to Active, the termination date and reason are
 * cleared (the audit log keeps them), and their linked login can be switched back on if a seat is free.
 */
r.post('/employees/:id(\\d+)/reinstate', can('hrm', 'approve'), asyncH((req, res) => {
  const e = get('SELECT * FROM employees WHERE id=?', req.params.id);
  if (!e) throw notFound();
  if (e.status !== 'terminated') throw bad('Only a terminated employee can be reinstated');
  const u = e.user_id ? get('SELECT u.id, u.email, u.active, r.name role FROM users u JOIN roles r ON r.id=u.role_id WHERE u.id=?', e.user_id) : null;
  const restoreLogin = !!u && !u.active && req.body?.restore_login !== false;
  if (restoreLogin && u.role === 'Super Admin' && !req.user.isSuper) throw bad('Only a Super Admin can switch a Super Admin login back on');
  if (restoreLogin) assertSeatAvailable(req.tenant);
  tx(() => {
    run("UPDATE employees SET status='active', terminated_date=NULL, termination_reason=NULL WHERE id=?", e.id);
    if (restoreLogin) run('UPDATE users SET active=1 WHERE id=?', u.id);
  });
  audit(req, 'Employee reinstated', 'employee', e.id, `${e.name} (${e.emp_code}), was terminated ${e.terminated_date || ''}: ${e.termination_reason || ''}${restoreLogin ? ` — login ${u.email} switched back on` : ''}`);
  res.json({ status: 'active', login_restored: restoreLogin });
}));
r.get('/employees/:id(\\d+)/profile', can('hrm', 'view'), asyncH((req, res) => {
  const e = get('SELECT * FROM employees WHERE id=?', req.params.id);
  if (!e) throw notFound();
  res.json({ employee: e, documents: all('SELECT * FROM documents WHERE entity_type=? AND entity_id=? ORDER BY id DESC', 'employee', e.id),
    payroll: all('SELECT * FROM payroll WHERE employee_id=? ORDER BY period DESC LIMIT 24', e.id),
    leaves: all('SELECT * FROM leaves WHERE employee_id=? ORDER BY from_date DESC LIMIT 24', e.id),
    attendance: all('SELECT * FROM attendance WHERE employee_id=? ORDER BY date DESC LIMIT 31', e.id), balances: leaveBalances(e.id),
    attendance_summary: attendanceSummary(e.id), schedule: scheduleFor(e), assets: all('SELECT * FROM assets WHERE employee_id=? ORDER BY assigned_date DESC', e.id) });
}));

// ---------------- Payroll
const PAY = `SELECT p.*, e.name employee_name, e.emp_code, e.department FROM payroll p JOIN employees e ON e.id=p.employee_id`;
const net = (p) => p.basic + p.allowances + p.bonus + p.commission - p.deductions - p.advances - p.loans;
r.get('/payroll', can('hrm', 'view'), asyncH((req, res) => {
  const where = ['1=1'], params = [];
  if (req.query.period) { where.push('p.period=?'); params.push(req.query.period); }
  if (req.query.employee_id) { where.push('p.employee_id=?'); params.push(req.query.employee_id); }
  if (req.query.status) { where.push('p.status=?'); params.push(req.query.status); }
  res.json(all(`${PAY} WHERE ${where.join(' AND ')} ORDER BY p.period DESC, e.name LIMIT 1000`, ...params));
}));
/** Generate draft payroll for all active employees for a period; commission pulled from paid commissions. */
r.post('/payroll/generate', can('hrm', 'create'), asyncH((req, res) => {
  const period = req.body.period;
  if (!/^\d{4}-\d{2}$/.test(period || '')) throw bad('Period must be YYYY-MM');
  let created = 0, deducted = 0;
  const rules = attendanceRules();
  tx(() => {
    for (const e of all("SELECT * FROM employees WHERE status='active'")) {
      if (get('SELECT 1 FROM payroll WHERE employee_id=? AND period=?', e.id, period)) continue;
      const ded = rules.deduct_absent || rules.lates_per_day ? attendanceDeduction(e.salary, attendanceSummary(e.id, period), rules) : { amount: 0, note: null };
      const p = { basic: e.salary, allowances: 0, bonus: e.bonus || 0, commission: e.user_id ? commissionDue(e.user_id) : 0, deductions: ded.amount, advances: 0, loans: 0 };
      p.net = net(p);
      if (p.net < 0) { p.deductions = Math.max(0, p.deductions + p.net); p.net = net(p); }
      run(`INSERT INTO payroll(employee_id,period,basic,allowances,bonus,commission,deductions,advances,loans,net,status,notes,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        e.id, period, p.basic, p.allowances, p.bonus, p.commission, p.deductions, p.advances, p.loans, p.net, 'draft', ded.note, now());
      if (ded.amount) deducted++;
      created++;
    }
  });
  audit(req, 'Generated payroll', 'payroll', null, `${period}: ${created} records${deducted ? `, ${deducted} with attendance deductions` : ''}`);
  res.json({ created, deducted });
}));
r.put('/payroll/:id(\\d+)', can('hrm', 'edit'), asyncH((req, res) => {
  const p = get('SELECT * FROM payroll WHERE id=?', req.params.id);
  if (!p) throw notFound();
  if (p.status === 'paid') throw bad('Paid payroll is locked');
  const n = { ...p };
  for (const k of ['basic', 'allowances', 'bonus', 'commission', 'deductions', 'advances', 'loans']) if (req.body[k] !== undefined) { n[k] = int(req.body[k]); if (n[k] < 0) throw bad(`${k} cannot be negative`); }
  n.net = net(n);
  if (n.net < 0) throw bad('Net salary cannot be negative');
  run('UPDATE payroll SET basic=?,allowances=?,bonus=?,commission=?,deductions=?,advances=?,loans=?,net=?,notes=COALESCE(?,notes) WHERE id=?', n.basic, n.allowances, n.bonus, n.commission, n.deductions, n.advances, n.loans, n.net, req.body.notes ?? null, p.id);
  res.json({ net: n.net });
}));
/**
 * Pay salary. The commission part of the payslip settles the agent's approved commissions (oldest first) — so the
 * commission ledger, Commission Payable account and payslip stay in sync; the rest is booked to Salaries.
 */
r.post('/payroll/:id(\\d+)/pay', can('hrm', 'approve'), asyncH((req, res) => {
  const p = get(`${PAY} WHERE p.id=?`, req.params.id);
  if (!p) throw notFound();
  if (p.status === 'paid') throw bad('Already paid');
  const date = req.body.payment_date || today();
  tx(() => {
    let jid = null, accId = null;
    if (req.body.sync_accounting !== false) {
      if (!hasPerm(req.user, 'accounting', 'create')) throw bad('Syncing to accounting needs accounting permission');
      accId = assertTreasury(req.body.account_id).id;
      assertFunds(accId, p.net);
      const userId = get('SELECT user_id FROM employees WHERE id=?', p.employee_id)?.user_id;
      let commission = p.commission;
      if (commission > 0) {
        if (!userId) throw bad('This employee has no login linked, so commission cannot be settled — set commission to 0 or link a user');
        if (commission > commissionDue(userId)) throw bad(`Commission on the payslip (${moneyText(commission)}) is more than the approved commission still owed (${moneyText(commissionDue(userId))})`);
        let left = commission;
        for (const c of all("SELECT * FROM commissions WHERE agent_id=? AND status IN ('approved','partially_paid') ORDER BY id", userId)) {
          if (left <= 0) break;
          const take = Math.min(left, c.amount - c.paid_amount);
          payCommission(c.id, { amount: take, account_id: accId, date, method: req.body.payment_method, reference_no: `Payroll ${p.period}` }, req);
          left -= take;
        }
      }
      const salaryPart = p.net - commission;
      if (salaryPart > 0) jid = postJournal({ date, memo: `Salary ${p.period} — ${p.employee_name}`, refType: 'payroll', refId: p.id, userId: req.user.id,
        lines: [{ account: '5300', debit: salaryPart }, { account: accId, credit: salaryPart }] });
    }
    run("UPDATE payroll SET status='paid', payment_date=?, payment_method=?, account_id=?, journal_id=? WHERE id=?", date, req.body.payment_method ?? null, accId, jid, p.id);
    const eu = get('SELECT user_id FROM employees WHERE id=?', p.employee_id)?.user_id;
    if (eu) notify(eu, 'payroll', 'Salary paid', `Your ${p.period} salary of ${moneyText(p.net)} has been paid`, '/my/payroll');
    audit(req, 'Paid salary', 'payroll', p.id, `${p.employee_name} ${p.period} ${curCode()} ${p.net}`);
  });
  res.json({ ok: true });
}));
r.delete('/payroll/:id(\\d+)', can('hrm', 'delete'), asyncH((req, res) => {
  const p = get('SELECT * FROM payroll WHERE id=?', req.params.id);
  if (!p) throw notFound();
  if (p.status === 'paid') throw bad('Paid payroll cannot be deleted');
  run('DELETE FROM payroll WHERE id=?', p.id);
  res.json({ ok: true });
}));

// ---------------- Attendance
r.get('/attendance', can('hrm', 'view'), asyncH((req, res) => {
  const date = req.query.date || today();
  if (req.query.employee_id) {
    return res.json(all('SELECT a.*, e.name employee_name FROM attendance a JOIN employees e ON e.id=a.employee_id WHERE a.employee_id=? AND a.date>=? AND a.date<=? ORDER BY a.date DESC',
      req.query.employee_id, req.query.from || addDays(date, -31), req.query.to || date));
  }
  const holiday = get('SELECT * FROM holidays WHERE date=?', date);
  const office = officeHours();
  const rows = all(`SELECT e.id employee_id, e.name employee_name, e.emp_code, e.department, e.shift_id, e.custom_hours, a.id, a.check_in, a.check_out, a.late_minutes, a.early_minutes,
    a.worked_minutes, a.overtime_minutes, COALESCE(a.status,'absent') status
    FROM employees e LEFT JOIN attendance a ON a.employee_id=e.id AND a.date=? WHERE e.status='active' ORDER BY e.name`, date).map(({ shift_id, custom_hours, ...r }) => {
    const sc = scheduleFor({ shift_id, custom_hours }, office);
    return { ...r, start: sc.start, end: sc.end, schedule: sc.name, hours: `${sc.start}–${sc.end}`, off_day: !sc.working_days.includes(new Date(`${date}T00:00:00Z`).getUTCDay()) };
  });
  res.json({ date, holiday, rows });
}));
function markAttendance({ employee_id, date = today(), check_in, check_out, status }) {
  const emp = get('SELECT id, shift_id, custom_hours FROM employees WHERE id=?', employee_id);
  if (!emp) throw bad('Employee not found');
  if (status && !ATTENDANCE_STATUS.includes(status)) throw bad(`Status must be one of ${ATTENDANCE_STATUS.join(', ')}`);
  if (date > today()) throw bad('You can only record attendance for today or earlier');
  // judged against the employee's own hours (their own, their shift, or office hours); the hours are kept on the record
  const sc = scheduleFor(emp);
  const j = judgeDay(sc, date, check_in, check_out);
  const st = status || j.status || 'absent';
  run(`INSERT INTO attendance(employee_id,date,check_in,check_out,late_minutes,early_minutes,status,worked_minutes,overtime_minutes,schedule) VALUES(?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(employee_id,date) DO UPDATE SET check_in=excluded.check_in, check_out=excluded.check_out, late_minutes=excluded.late_minutes, early_minutes=excluded.early_minutes, status=excluded.status,
      worked_minutes=excluded.worked_minutes, overtime_minutes=excluded.overtime_minutes, schedule=excluded.schedule`,
  employee_id, date, check_in || null, check_out || null, j.late, j.early, st, j.worked, j.overtime, `${sc.name} ${sc.start}–${sc.end}`);
  return { late: j.late, early: j.early, worked: j.worked, overtime: j.overtime, off_day: j.off_day, status: st };
}
r.post('/attendance', can('hrm', 'create'), asyncH((req, res) => {
  const out = markAttendance(req.body);
  audit(req, 'Marked attendance', 'attendance', req.body.employee_id, `${req.body.date || today()} ${out.status}`);
  res.json({ ok: true, ...out });
}));
/** Mark a whole day at once: entries [{employee_id, status}] or all_present:true for everyone not yet marked. */
r.post('/attendance/bulk', can('hrm', 'create'), asyncH((req, res) => {
  const date = req.body.date || today();
  let n = 0;
  tx(() => {
    if (req.body.all_present) {
      const office = officeHours(), wd = new Date(`${date}T00:00:00Z`).getUTCDay();
      for (const e of all("SELECT id, shift_id, custom_hours FROM employees WHERE status='active' AND id NOT IN (SELECT employee_id FROM attendance WHERE date=?)", date)) {
        const sc = scheduleFor(e, office);
        if (!sc.working_days.includes(wd)) continue; // their weekly off day: nothing to mark
        markAttendance({ employee_id: e.id, date, check_in: sc.start, check_out: sc.end, status: 'present' }); n++;
      }
    }
    for (const en of req.body.entries || []) { markAttendance({ date, ...en }); n++; }
  });
  audit(req, 'Marked attendance (bulk)', 'attendance', null, `${date}: ${n} record(s)`);
  res.json({ marked: n });
}));
r.get('/attendance/report', can('hrm', 'view'), asyncH((req, res) => {
  const month = req.query.month || today().slice(0, 7);
  const rows = all("SELECT id,name,emp_code,department FROM employees WHERE status='active' ORDER BY name").map((e) => {
    const s = attendanceSummary(e.id, month);
    return { id: e.id, name: e.name, emp_code: e.emp_code, department: e.department, working_days: s.working_days, present: s.present, late: s.late, half_day: s.half_day, absent: s.absent,
      on_leave: s.leave, unmarked: s.unmarked, late_minutes: s.late_minutes, early_minutes: s.early_minutes, overtime_minutes: s.overtime_minutes, hours: s.schedule.label, percentage: s.percentage };
  });
  if (req.query.format) return sendTable(res, req.query.format, `attendance-${month}`, [['name', 'Employee'], ['emp_code', 'ID'], ['working_days', 'Working days'], ['present', 'Present'], ['late', 'Late'], ['half_day', 'Half days'], ['absent', 'Absent'], ['on_leave', 'On leave'], ['unmarked', 'Not marked'], ['late_minutes', 'Late minutes'], ['early_minutes', 'Early leave minutes'], ['overtime_minutes', 'Overtime minutes'], ['hours', 'Working hours'], ['percentage', 'Attendance %']].map(([key, label]) => ({ key, label })), rows, { title: `Attendance — ${month}` });
  res.json(rows);
}));
r.get('/attendance/summary/:id(\\d+)', can('hrm', 'view'), asyncH((req, res) => res.json(attendanceSummary(Number(req.params.id), req.query.month))));

// ---------------- Office hours, shifts and each employee's hours
r.get('/schedules', can('hrm', 'view'), asyncH((_req, res) => {
  const office = officeHours();
  const employees = all("SELECT id, name, emp_code, department, designation, shift_id, custom_hours FROM employees WHERE status<>'terminated' ORDER BY name")
    .map(({ custom_hours, ...e }) => { const sc = scheduleFor({ ...e, custom_hours }, office); return { ...e, schedule: sc, custom: custom_hours ? sc : null }; });
  res.json({ office, rules: attendanceRules(), shifts: listShifts(), employees });
}));
r.put('/schedules/office', can('hrm', 'approve'), asyncH((req, res) => {
  const h = saveOfficeHours(req.body);
  audit(req, 'Office hours updated', 'settings', null, `${h.start}-${h.end} days ${h.working_days.join(',')} grace ${h.grace_minutes}m`);
  res.json(h);
}));
r.put('/schedules/rules', can('hrm', 'approve'), asyncH((req, res) => {
  const out = saveAttendanceRules(req.body);
  audit(req, 'Attendance payroll rules updated', 'settings', null, `absent ${out.deduct_absent ? 'deducted' : 'not deducted'}, ${out.lates_per_day || 'no'} lates per day, basis ${out.day_basis}`);
  res.json(out);
}));
r.post('/schedules/shifts', can('hrm', 'approve'), asyncH((req, res) => {
  const id = saveShift(null, req.body);
  audit(req, 'Shift created', 'shift', id, req.body.name);
  res.status(201).json({ id });
}));
r.put('/schedules/shifts/:id(\\d+)', can('hrm', 'approve'), asyncH((req, res) => {
  saveShift(Number(req.params.id), req.body);
  audit(req, 'Shift updated', 'shift', req.params.id, req.body.name);
  res.json({ ok: true });
}));
r.delete('/schedules/shifts/:id(\\d+)', can('hrm', 'approve'), asyncH((req, res) => {
  const s = deleteShift(Number(req.params.id));
  audit(req, 'Shift deleted', 'shift', s.id, s.name);
  res.json({ ok: true });
}));
/** Put one or more employees on office hours, a shift, or their own hours. */
r.put('/schedules/employees', can('hrm', 'edit'), asyncH((req, res) => {
  const ids = [].concat(req.body.employee_ids ?? req.body.employee_id ?? []).map(Number).filter(Boolean);
  if (!ids.length) throw bad('Choose at least one employee');
  let last = null;
  tx(() => { for (const id of ids) last = setEmployeeSchedule(id, req.body); });
  audit(req, 'Working hours changed', 'employee', ids.length === 1 ? ids[0] : null, `${ids.length} employee(s) → ${last.label}`);
  res.json({ updated: ids.length, schedule: last });
}));

// ---------------- Leave
r.get('/leaves', can('hrm', 'view'), asyncH((req, res) => {
  const where = ['1=1'], params = [];
  if (req.query.status) { where.push('l.status=?'); params.push(req.query.status); }
  if (req.query.employee_id) { where.push('l.employee_id=?'); params.push(req.query.employee_id); }
  res.json(all(`SELECT l.*, e.name employee_name, a.name approver FROM leaves l JOIN employees e ON e.id=l.employee_id LEFT JOIN users a ON a.id=l.approved_by WHERE ${where.join(' AND ')} ORDER BY l.id DESC LIMIT 500`, ...params));
}));
r.get('/leave-balances/:id(\\d+)', can('hrm', 'view'), (req, res) => res.json(leaveBalances(Number(req.params.id))));
r.post('/leaves', can('hrm', 'create'), asyncH((req, res) => {
  const out = createLeave(req.body.employee_id, req.body, req);
  res.status(201).json(out);
}));
/** HR / reporting manager actions: approve, reject, revoke an approval. (`approve:true|false` is still accepted.) */
r.post('/leaves/:id(\\d+)/decide', asyncH((req, res) => {
  const l = get('SELECT * FROM leaves WHERE id=?', req.params.id);
  if (!l) throw notFound();
  const action = req.body.action || (req.body.approve ? 'approve' : 'reject');
  res.json({ status: decideLeave(l, action, req.body.note, req) });
}));

// ---------------- Holidays, recruitment
const hol = Router();
crud(hol, { table: 'holidays', module: 'hrm', cols: ['date', 'name'], required: ['date', 'name'], orderBy: 'holidays.date', label: 'holiday', filters: [] });
r.use('/holidays', hol);
const rec = Router();
crud(rec, { table: 'recruitment', module: 'hrm', cols: ['position', 'candidate', 'phone', 'email', 'stage', 'notes', 'created_at'], search: ['candidate', 'position'], filters: ['stage'],
  required: ['position', 'candidate'], label: 'candidate' });
r.use('/recruitment', rec);

r.get('/summary', can('hrm', 'view'), (req, res) => {
  res.json({
    headcount: get("SELECT COUNT(*) n FROM employees WHERE status='active'").n,
    by_department: all("SELECT COALESCE(department,'—') department, COUNT(*) n, SUM(salary) payroll FROM employees WHERE status='active' GROUP BY department"),
    pending_leaves: get("SELECT COUNT(*) n FROM leaves WHERE status='pending'").n,
    monthly_payroll: get("SELECT COALESCE(SUM(salary),0) v FROM employees WHERE status='active'").v,
  });
});

export default r;
