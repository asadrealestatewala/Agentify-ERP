// Office hours and employee shifts (HR > Office hours & shifts).
// Every employee works to exactly one schedule: their own custom hours, else a named shift, else the office hours.
// A schedule says which weekdays are working days, the start and end time, an optional break, and the late rules
// (grace minutes, early-leave grace, how late counts as a half day). Attendance judges late / early / half day against
// it, leave and the attendance percentage skip the employee's own off days, and payroll can deduct absent days and
// repeated late arrivals when the workspace switches that on.
import { all, get, run, getSetting, setSetting } from '../db.js';
import { weekendDays } from './workCalendar.js';
import { bad, jparse, now } from '../util.js';

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const dow = (d) => new Date(`${d}T00:00:00Z`).getUTCDay();
export const toMin = (t) => { const m = /^(\d{1,2}):(\d{2})/.exec(String(t || '')); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };

// ------------------------------------------------------------------ validation shared by office hours, shifts and custom hours
const minutes = (v, label, max = 600) => {
  if (v === undefined || v === null || v === '') return 0;
  const n = Math.trunc(Number(v));
  if (!Number.isFinite(n) || n < 0 || n > max) throw bad(`${label} must be between 0 and ${max} minutes`);
  return n;
};
const time = (v, label, optional = false) => {
  if ((v === undefined || v === null || v === '') && optional) return null;
  if (!TIME.test(String(v || ''))) throw bad(`${label} must look like 09:00`);
  return String(v);
};
const workingDays = (v) => {
  const days = [...new Set([].concat(v ?? []).map(Number))];
  if (days.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) throw bad('Working days must be weekday numbers 0 (Sunday) to 6 (Saturday)');
  if (!days.length) throw bad('Pick at least one working day');
  return days.sort();
};
/** Check and normalise one set of hours. Overnight shifts (end before start, e.g. 22:00 to 06:00) are allowed. */
export function cleanHours(b = {}) {
  const h = {
    start: time(b.start, 'Start time'), end: time(b.end, 'End time'),
    break_start: time(b.break_start, 'Break start', true), break_end: time(b.break_end, 'Break end', true),
    grace_minutes: minutes(b.grace_minutes, 'Late grace', 240), early_grace_minutes: minutes(b.early_grace_minutes, 'Early leave grace', 240),
    half_day_late: minutes(b.half_day_late, 'Half day after', 720), working_days: workingDays(b.working_days),
  };
  if (h.start === h.end) throw bad('The working day must end at a different time than it starts');
  if (!h.break_start !== !h.break_end) throw bad('Give both the break start and the break end, or neither');
  if (h.break_start && h.break_start === h.break_end) throw bad('The break must end after it starts');
  if (h.half_day_late && h.half_day_late <= h.grace_minutes) throw bad('“Half day after” must be more minutes than the late grace');
  return h;
}

// ------------------------------------------------------------------ office hours (workspace default)
export function officeHours() {
  const off = new Set(weekendDays());
  return {
    start: getSetting('work_start', '09:00'), end: getSetting('work_end', '18:00'),
    break_start: getSetting('work_break_start', '') || null, break_end: getSetting('work_break_end', '') || null,
    grace_minutes: Number(getSetting('work_grace_minutes', '0')) || 0, early_grace_minutes: Number(getSetting('work_early_grace_minutes', '0')) || 0,
    half_day_late: Number(getSetting('work_half_day_late', '0')) || 0,
    working_days: [0, 1, 2, 3, 4, 5, 6].filter((d) => !off.has(d)),
  };
}
export function saveOfficeHours(b) {
  const h = cleanHours({ ...officeHours(), ...b });
  if (h.working_days.length < 2) throw bad('Leave at least two working days in the week');
  setSetting('work_start', h.start); setSetting('work_end', h.end);
  setSetting('work_break_start', h.break_start || ''); setSetting('work_break_end', h.break_end || '');
  setSetting('work_grace_minutes', String(h.grace_minutes)); setSetting('work_early_grace_minutes', String(h.early_grace_minutes));
  setSetting('work_half_day_late', String(h.half_day_late));
  setSetting('work_weekend_days', JSON.stringify([0, 1, 2, 3, 4, 5, 6].filter((d) => !h.working_days.includes(d))));
  return officeHours();
}

// ------------------------------------------------------------------ attendance and payroll rules
export function attendanceRules() {
  return {
    deduct_absent: getSetting('payroll_deduct_absent', '0') === '1',
    lates_per_day: Number(getSetting('payroll_lates_per_day', '0')) || 0,
    day_basis: getSetting('payroll_day_basis', 'working') === '30' ? '30' : 'working',
  };
}
export function saveAttendanceRules(b = {}) {
  if (b.deduct_absent !== undefined) setSetting('payroll_deduct_absent', b.deduct_absent ? '1' : '0');
  if (b.lates_per_day !== undefined) {
    const n = Math.trunc(Number(b.lates_per_day || 0));
    if (!(n >= 0 && n <= 31)) throw bad('Late arrivals per day must be between 0 and 31');
    setSetting('payroll_lates_per_day', String(n));
  }
  if (b.day_basis !== undefined) {
    if (!['working', '30'].includes(String(b.day_basis))) throw bad('Day rate is either working days in the month or 30 days');
    setSetting('payroll_day_basis', String(b.day_basis));
  }
  return attendanceRules();
}

// ------------------------------------------------------------------ shifts
const shiftRow = (s) => s && ({ id: s.id, name: s.name, start: s.start_time, end: s.end_time, break_start: s.break_start, break_end: s.break_end,
  grace_minutes: s.grace_minutes, early_grace_minutes: s.early_grace_minutes, half_day_late: s.half_day_late,
  working_days: jparse(s.working_days, [1, 2, 3, 4, 5]), active: !!s.active });
export const listShifts = () => all('SELECT * FROM work_shifts ORDER BY active DESC, name').map((s) => ({
  ...shiftRow(s), employees: get("SELECT COUNT(*) n FROM employees WHERE shift_id=? AND custom_hours IS NULL AND status<>'terminated'", s.id).n }));
export function saveShift(id, b) {
  const name = String(b.name || '').trim();
  if (!name) throw bad('Give the shift a name, for example Morning or Evening');
  if (name.length > 60) throw bad('Shift name must be 60 characters or fewer');
  if (get('SELECT 1 FROM work_shifts WHERE lower(name)=lower(?) AND id<>?', name, id || 0)) throw bad('A shift with this name already exists');
  const h = cleanHours(b);
  const vals = [name, h.start, h.end, h.break_start, h.break_end, h.grace_minutes, h.early_grace_minutes, h.half_day_late, JSON.stringify(h.working_days), b.active === false ? 0 : 1];
  if (id) {
    if (!get('SELECT 1 FROM work_shifts WHERE id=?', id)) throw bad('Shift not found');
    run('UPDATE work_shifts SET name=?,start_time=?,end_time=?,break_start=?,break_end=?,grace_minutes=?,early_grace_minutes=?,half_day_late=?,working_days=?,active=? WHERE id=?', ...vals, id);
    return Number(id);
  }
  return Number(run('INSERT INTO work_shifts(name,start_time,end_time,break_start,break_end,grace_minutes,early_grace_minutes,half_day_late,working_days,active,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)', ...vals, now()).lastInsertRowid);
}
export function deleteShift(id) {
  const s = get('SELECT * FROM work_shifts WHERE id=?', id);
  if (!s) throw bad('Shift not found');
  const n = get('SELECT COUNT(*) n FROM employees WHERE shift_id=?', id).n;
  if (n) throw bad(`${n} employee(s) are on this shift. Move them to another shift or to office hours first, or switch the shift off instead.`);
  run('DELETE FROM work_shifts WHERE id=?', id);
  return s;
}

// ------------------------------------------------------------------ one employee's schedule
const daysText = (days) => {
  const order = [1, 2, 3, 4, 5, 6, 0].filter((d) => days.includes(d));
  // a run such as Mon–Sat reads better than a list
  const idx = order.map((d) => [1, 2, 3, 4, 5, 6, 0].indexOf(d));
  const contiguous = idx.every((v, i) => i === 0 || v === idx[i - 1] + 1);
  return contiguous && order.length > 2 ? `${DAY_NAMES[order[0]]}–${DAY_NAMES[order[order.length - 1]]}` : order.map((d) => DAY_NAMES[d]).join(', ');
};
const describe = (h) => `${daysText(h.working_days)} ${h.start}–${h.end}${h.break_start ? `, break ${h.break_start}–${h.break_end}` : ''}`;

/** The schedule an employee works to: { source: 'custom'|'shift'|'office', name, label, start, end, ... }. */
export function scheduleFor(emp, office = null) {
  const e = typeof emp === 'object' ? emp : get('SELECT id, shift_id, custom_hours FROM employees WHERE id=?', emp);
  let h = null, source = 'office', name = 'Office hours', shift_id = null;
  const custom = e?.custom_hours ? jparse(e.custom_hours, null) : null;
  if (custom?.start) { h = custom; source = 'custom'; name = 'Own hours'; }
  else if (e?.shift_id) {
    const s = shiftRow(get('SELECT * FROM work_shifts WHERE id=?', e.shift_id));
    if (s) { h = s; source = 'shift'; name = s.name; shift_id = s.id; }
  }
  if (!h) h = office || officeHours();
  const start = toMin(h.start); let end = toMin(h.end);
  const overnight = end <= start; if (overnight) end += 1440;
  let brk = 0;
  if (h.break_start && h.break_end) { let bs = toMin(h.break_start), be = toMin(h.break_end); if (bs < start) { bs += 1440; be += 1440; } if (be <= bs) be += 1440; brk = Math.max(0, be - bs); }
  return { source, name, shift_id, start: h.start, end: h.end, break_start: h.break_start || null, break_end: h.break_end || null,
    grace_minutes: Number(h.grace_minutes) || 0, early_grace_minutes: Number(h.early_grace_minutes) || 0, half_day_late: Number(h.half_day_late) || 0,
    working_days: (h.working_days || []).map(Number), overnight, scheduled_minutes: end - start - brk, label: `${name}: ${describe(h)}` };
}

/** Set an employee's hours: { mode: 'office' } | { mode: 'shift', shift_id } | { mode: 'custom', ...hours }. */
export function setEmployeeSchedule(employeeId, b = {}) {
  const e = get('SELECT * FROM employees WHERE id=?', employeeId);
  if (!e) throw bad('Employee not found');
  if (b.mode === 'office') run('UPDATE employees SET shift_id=NULL, custom_hours=NULL WHERE id=?', e.id);
  else if (b.mode === 'shift') {
    const s = get('SELECT * FROM work_shifts WHERE id=?', Number(b.shift_id));
    if (!s) throw bad('Choose a shift');
    if (!s.active) throw bad('That shift is switched off');
    run('UPDATE employees SET shift_id=?, custom_hours=NULL WHERE id=?', s.id, e.id);
  } else if (b.mode === 'custom') run('UPDATE employees SET shift_id=NULL, custom_hours=? WHERE id=?', JSON.stringify(cleanHours(b)), e.id);
  else throw bad('Choose office hours, a shift or own hours');
  return scheduleFor(e.id);
}

/** A per-employee "is this a working day?" check (their own weekly off days, plus the holiday list). */
export function workingDayChecker(emp) {
  const s = scheduleFor(emp);
  const on = new Set(s.working_days);
  const holidays = new Set(all('SELECT date FROM holidays').map((h) => h.date));
  return (d) => on.has(dow(d)) && !holidays.has(d);
}

/**
 * Judge one day's clock-in / clock-out against a schedule. Returns late and early minutes (0 inside the grace),
 * the worked and overtime minutes, and the status a check-in earns (present, late, or half day when very late).
 * On an off day nobody is late or early; the whole time counts as overtime.
 */
export function judgeDay(schedule, date, check_in, check_out) {
  const S = toMin(schedule.start), E0 = toMin(schedule.end), E = schedule.overnight ? E0 + 1440 : E0;
  let ci = toMin(check_in), co = toMin(check_out);
  if (schedule.overnight) {
    if (ci != null && ci < S - 240) ci += 1440; // clocked in after midnight for a night shift
    if (co != null && (co < S - 240 || (ci != null && co < ci))) co += 1440;
  }
  if (ci != null && co != null && co < ci) throw bad('Check-out cannot be before check-in');
  const offDay = !schedule.working_days.includes(dow(date));
  let worked = null;
  if (ci != null && co != null) {
    worked = co - ci;
    if (schedule.break_start && schedule.break_end) {
      let bs = toMin(schedule.break_start), be = toMin(schedule.break_end);
      if (bs < S) { bs += 1440; be += 1440; } if (be <= bs) be += 1440;
      worked -= Math.max(0, Math.min(co, be) - Math.max(ci, bs));
    }
    worked = Math.max(0, worked);
  }
  if (offDay) return { late: 0, early: 0, worked, overtime: worked || 0, status: ci != null || co != null ? 'present' : null, off_day: true };
  const rawLate = ci != null ? Math.max(0, ci - S) : 0, rawEarly = co != null ? Math.max(0, E - co) : 0;
  const late = rawLate > schedule.grace_minutes ? rawLate : 0;
  const early = rawEarly > schedule.early_grace_minutes ? rawEarly : 0;
  const status = ci == null ? null : schedule.half_day_late && rawLate >= schedule.half_day_late ? 'half_day' : late > 0 ? 'late' : 'present';
  return { late, early, worked, overtime: worked != null ? Math.max(0, worked - schedule.scheduled_minutes) : 0, status, off_day: false };
}

/**
 * Attendance deduction for a payslip under the workspace's rules: absent days, half days (0.5) and every N late
 * arrivals count as one day, at the employee's day rate. Days not marked are never deducted.
 */
export function attendanceDeduction(salary, summary, rules = attendanceRules()) {
  const lateDays = rules.lates_per_day > 0 ? Math.floor(summary.late / rules.lates_per_day) : 0;
  const absentDays = rules.deduct_absent ? summary.absent + summary.half_day * 0.5 : 0;
  const days = absentDays + lateDays;
  const basis = rules.day_basis === '30' ? 30 : summary.month_working_days || 0;
  if (!days || !basis || !salary) return { days: 0, amount: 0, note: null };
  const rate = salary / basis;
  const amount = Math.min(salary, Math.round(rate * days));
  const parts = [];
  if (rules.deduct_absent && summary.absent) parts.push(`${summary.absent} absent`);
  if (rules.deduct_absent && summary.half_day) parts.push(`${summary.half_day} half day(s)`);
  if (lateDays) parts.push(`${summary.late} late arrivals = ${lateDays} day(s)`);
  return { days, amount, note: `Attendance deduction: ${parts.join(', ')} → ${days} day(s) at ${Math.round(rate)} a day (${rules.day_basis === '30' ? 'salary ÷ 30' : `salary ÷ ${basis} working days`})` };
}
