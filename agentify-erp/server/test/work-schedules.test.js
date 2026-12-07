import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-shifts-'));
process.env.ERP_DATA_DIR = dir;
process.env.ERP_UPLOAD_DIR = path.join(dir, 'uploads');
process.env.ERP_DB = path.join(dir, 'test.db');
process.env.LOGIN_LIMIT = '1000';

const { createApp } = await import('../src/index.js');
const { get, all, run } = await import('../src/db.js');
const { addDays, today } = await import('../src/util.js');
const { judgeDay, scheduleFor, attendanceDeduction } = await import('../src/services/workSchedule.js');

let server, base, cookie = '';
before(() => new Promise((res) => { server = createApp().listen(0, () => { base = `http://localhost:${server.address().port}`; res(); }); }));
after(() => { server.close(); });
const call = async (method, url, body) => {
  const r = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'ERP', cookie }, body: body ? JSON.stringify(body) : undefined });
  const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
  const t = await r.text(); let data; try { data = JSON.parse(t); } catch { data = t; }
  return { status: r.status, data };
};
const dow = (d) => new Date(`${d}T00:00:00Z`).getUTCDay();
/** The most recent past date (not today) that falls on a weekday and is not a holiday. */
const pastDay = (wd) => { let d = addDays(today(), -1); while (dow(d) !== wd || get('SELECT 1 FROM holidays WHERE date=?', d)) d = addDays(d, -1); return d; };

test('judging a day: grace, half day, early leave, break, overtime and night shifts', () => {
  const day = { source: 'office', name: 'Office hours', start: '09:00', end: '18:00', break_start: '13:00', break_end: '14:00', grace_minutes: 15, early_grace_minutes: 10, half_day_late: 120, working_days: [1, 2, 3, 4, 5, 6], overnight: false, scheduled_minutes: 480 };
  const mon = '2026-12-07';
  assert.deepEqual([judgeDay(day, mon, '09:10', '18:00').status, judgeDay(day, mon, '09:10', '18:00').late], ['present', 0], 'inside the grace');
  assert.deepEqual([judgeDay(day, mon, '09:20', null).status, judgeDay(day, mon, '09:20', null).late], ['late', 20], 'late counts from the start time');
  assert.equal(judgeDay(day, mon, '11:00', null).status, 'half_day');
  assert.equal(judgeDay(day, mon, '09:00', '17:55').early, 0, 'inside early grace');
  assert.equal(judgeDay(day, mon, '09:00', '17:30').early, 30);
  const full = judgeDay(day, mon, '09:00', '19:00');
  assert.equal(full.worked, 540, 'break taken off'); assert.equal(full.overtime, 60);
  const sun = judgeDay(day, '2026-12-06', '10:00', '12:00');
  assert.equal(sun.off_day, true); assert.equal(sun.late, 0); assert.equal(sun.overtime, 120);
  const night = { ...day, start: '22:00', end: '06:00', break_start: null, break_end: null, overnight: true, scheduled_minutes: 480 };
  const n = judgeDay(night, mon, '22:30', '06:00');
  assert.equal(n.late, 30); assert.equal(n.early, 0); assert.equal(n.worked, 450);
  assert.equal(judgeDay(night, mon, '00:30', '06:00').status, 'half_day', 'clocking in after midnight is very late');
  assert.throws(() => judgeDay(day, mon, '10:00', '09:00'), /before check-in/);
});

test('payroll deduction: absent and half days at the day rate, every N lates is a day, unmarked days never', () => {
  const sum = { absent: 2, half_day: 1, late: 7, unmarked: 5, month_working_days: 25 };
  const d = attendanceDeduction(50000, sum, { deduct_absent: true, lates_per_day: 3, day_basis: 'working' });
  assert.equal(d.days, 4.5); assert.equal(d.amount, 9000); assert.match(d.note, /2 absent/);
  assert.equal(attendanceDeduction(30000, sum, { deduct_absent: false, lates_per_day: 0, day_basis: 'working' }).amount, 0);
  assert.equal(attendanceDeduction(30000, sum, { deduct_absent: false, lates_per_day: 3, day_basis: '30' }).amount, 2000);
});

test('HR sets office hours, a shift and own hours; attendance, leave and payroll follow them', async () => {
  assert.equal((await call('POST', '/api/auth/login', { identifier: 'admin@expertdevelopers.pk', password: 'Demo@12345' })).status, 200);
  const emps = all("SELECT id FROM employees WHERE status='active' ORDER BY id LIMIT 3");
  assert.equal(emps.length, 3, 'seed has three active employees');
  const [a, b, c] = emps.map((e) => e.id);

  // office hours: Mon-Fri 10:00-19:00, 15 minutes grace
  assert.equal((await call('PUT', '/api/hrm/schedules/office', { start: '10:00', end: '19:00', grace_minutes: 15, working_days: [1, 2, 3, 4, 5], break_start: '', break_end: '' })).status, 200);
  assert.equal((await call('PUT', '/api/hrm/schedules/office', { start: '19:00', end: '19:00', working_days: [1] })).status, 400, 'start and end must differ');
  // an evening shift Tue-Sun, and own hours for one person
  const sh = await call('POST', '/api/hrm/schedules/shifts', { name: 'Evening', start: '14:00', end: '22:00', working_days: [0, 2, 3, 4, 5, 6] });
  assert.equal(sh.status, 201, JSON.stringify(sh.data));
  assert.equal((await call('POST', '/api/hrm/schedules/shifts', { name: 'evening', start: '14:00', end: '22:00', working_days: [1] })).status, 400, 'duplicate name');
  assert.equal((await call('PUT', '/api/hrm/schedules/employees', { employee_ids: [b], mode: 'shift', shift_id: sh.data.id })).status, 200);
  assert.equal((await call('PUT', '/api/hrm/schedules/employees', { employee_id: c, mode: 'custom', start: '08:00', end: '14:00', working_days: [1, 2, 3, 4, 5, 6] })).status, 200);
  const list = await call('GET', '/api/hrm/schedules');
  assert.equal(list.data.office.start, '10:00');
  const byId = Object.fromEntries(list.data.employees.map((e) => [e.id, e.schedule]));
  assert.equal(byId[a].source, 'office'); assert.equal(byId[b].name, 'Evening'); assert.equal(byId[c].source, 'custom');
  assert.equal(list.data.shifts.find((s) => s.id === sh.data.id).employees, 1);
  assert.equal((await call('DELETE', `/api/hrm/schedules/shifts/${sh.data.id}`)).status, 400, 'shift in use cannot be deleted');

  // attendance judged against each person's own hours
  const wed = pastDay(3);
  const ra = await call('POST', '/api/hrm/attendance', { employee_id: a, date: wed, check_in: '10:10' });
  assert.equal(ra.data.status, 'present', 'inside office grace'); assert.equal(ra.data.late, 0);
  const rb = await call('POST', '/api/hrm/attendance', { employee_id: b, date: wed, check_in: '14:30', check_out: '22:00' });
  assert.equal(rb.data.status, 'late'); assert.equal(rb.data.late, 30);
  const rc = await call('POST', '/api/hrm/attendance', { employee_id: c, date: wed, check_in: '08:00', check_out: '13:00' });
  assert.equal(rc.data.early, 60);
  assert.match(get('SELECT schedule FROM attendance WHERE employee_id=? AND date=?', b, wed).schedule, /Evening 14:00/);
  const day = await call('GET', `/api/hrm/attendance?date=${wed}`);
  assert.equal(day.data.rows.find((r) => r.employee_id === b).start, '14:00');

  // "mark everyone present" skips people whose weekly off day it is (a Monday: the evening shift is off)
  const mon = pastDay(1);
  run('DELETE FROM attendance WHERE date=?', mon);
  assert.equal((await call('POST', '/api/hrm/attendance/bulk', { date: mon, all_present: true })).status, 200);
  assert.equal(get('SELECT 1 x FROM attendance WHERE employee_id=? AND date=?', b, mon), undefined, 'off day not marked');
  assert.equal(get('SELECT check_in FROM attendance WHERE employee_id=? AND date=?', c, mon).check_in, '08:00', 'marked at their own start time');

  // the month summary counts each person's own working days
  assert.ok(scheduleFor(b).working_days.includes(0));
  const sumB = await call('GET', `/api/hrm/attendance/summary/${b}?month=${mon.slice(0, 7)}`);
  assert.equal(sumB.data.days.find((d) => d.date === mon).status, 'off');

  // leave counts only the employee's working days: a Sat-Sun request is 1 day for the evening shift (Sat+Sun on) vs 0 for office
  let sat = addDays(today(), 30); while (dow(sat) !== 6 || get('SELECT 1 FROM holidays WHERE date=? OR date=?', sat, addDays(sat, 1))) sat = addDays(sat, 1);
  const lb = await call('POST', '/api/hrm/leaves', { employee_id: b, type: 'Casual', from_date: sat, to_date: addDays(sat, 1) });
  assert.equal(lb.data.days, 2, JSON.stringify(lb.data));
  assert.equal((await call('POST', '/api/hrm/leaves', { employee_id: a, type: 'Casual', from_date: sat, to_date: addDays(sat, 1) })).status, 400, 'no working days for office staff');

  // payroll deducts only when the workspace switches it on
  const period = wed.slice(0, 7);
  run('DELETE FROM payroll WHERE period=?', period);
  run("UPDATE attendance SET status='absent', check_in=NULL WHERE employee_id=? AND date=?", c, wed);
  assert.equal((await call('POST', '/api/hrm/payroll/generate', { period })).status, 200);
  assert.equal(get('SELECT deductions FROM payroll WHERE employee_id=? AND period=?', c, period).deductions, 0, 'off by default');
  run('DELETE FROM payroll WHERE period=?', period);
  assert.equal((await call('PUT', '/api/hrm/schedules/rules', { deduct_absent: true, lates_per_day: 3, day_basis: '30' })).status, 200);
  const g = await call('POST', '/api/hrm/payroll/generate', { period });
  assert.ok(g.data.deducted >= 1);
  const slip = get('SELECT p.deductions, p.notes, e.salary FROM payroll p JOIN employees e ON e.id=p.employee_id WHERE p.employee_id=? AND p.period=?', c, period);
  assert.ok(slip.deductions >= Math.round(slip.salary / 30), JSON.stringify(slip)); assert.match(slip.notes, /absent/);

  // back to office hours; the switched-off shift can then be deleted
  assert.equal((await call('PUT', '/api/hrm/schedules/employees', { employee_ids: [b], mode: 'office' })).status, 200);
  assert.equal((await call('DELETE', `/api/hrm/schedules/shifts/${sh.data.id}`)).status, 200);
});
