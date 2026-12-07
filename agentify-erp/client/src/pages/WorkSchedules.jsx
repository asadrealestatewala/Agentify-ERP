// HR > Office hours & shifts: the office's working days and hours, named shifts, each employee's own hours,
// and the attendance rules payroll uses (absent-day and late-arrival deductions).
import { useState } from 'react';
import { Link } from 'react-router-dom';
import Icon from '../components/Icon.jsx';
import { Card, Check, ConfirmDialog, Empty, Field, Loading, Modal, PageHead, Select, StatusBadge, Tabs } from '../components/ui.jsx';
import { api } from '../api.js';
import { useAuth, useFetch, useToast } from '../context.jsx';

export const DAYS = [[1, 'Mon'], [2, 'Tue'], [3, 'Wed'], [4, 'Thu'], [5, 'Fri'], [6, 'Sat'], [0, 'Sun']];
const BLANK = { start: '09:00', end: '18:00', break_start: '', break_end: '', grace_minutes: 15, early_grace_minutes: 0, half_day_late: 0, working_days: [1, 2, 3, 4, 5, 6] };
const daysText = (days = []) => DAYS.filter(([d]) => days.includes(d)).map(([, l]) => l).join(', ');

/** The hours form shared by office hours, a shift and an employee's own hours. */
export function HoursFields({ v, set, disabled }) {
  const on = (k) => (e) => set({ ...v, [k]: e.target.value });
  const toggle = (d) => set({ ...v, working_days: v.working_days.includes(d) ? v.working_days.filter((x) => x !== d) : [...v.working_days, d] });
  return (
    <div className="stack">
      <Field label="Working days" hint="Days not ticked are weekly off days.">
        <div className="row wrap" style={{ gap: 10 }}>{DAYS.map(([d, l]) => <Check key={d} checked={v.working_days.includes(d)} onChange={() => !disabled && toggle(d)}>{l}</Check>)}</div>
      </Field>
      <div className="grid g2">
        <Field label="Starts at" required><input className="input" type="time" disabled={disabled} value={v.start} onChange={on('start')} /></Field>
        <Field label="Ends at" required hint="An end before the start is a night shift (it ends the next morning)."><input className="input" type="time" disabled={disabled} value={v.end} onChange={on('end')} /></Field>
        <Field label="Break starts" hint="Leave both break times empty for no fixed break."><input className="input" type="time" disabled={disabled} value={v.break_start || ''} onChange={on('break_start')} /></Field>
        <Field label="Break ends"><input className="input" type="time" disabled={disabled} value={v.break_end || ''} onChange={on('break_end')} /></Field>
        <Field label="Late after (grace, minutes)" hint="Arriving within this many minutes of the start is not late."><input className="input" type="number" min="0" max="240" disabled={disabled} value={v.grace_minutes} onChange={on('grace_minutes')} /></Field>
        <Field label="Early leave grace (minutes)" hint="Leaving this many minutes early is not counted."><input className="input" type="number" min="0" max="240" disabled={disabled} value={v.early_grace_minutes} onChange={on('early_grace_minutes')} /></Field>
        <Field label="Half day when late by (minutes)" hint="0 = never. For example 120: arriving two hours late is marked a half day."><input className="input" type="number" min="0" max="720" disabled={disabled} value={v.half_day_late} onChange={on('half_day_late')} /></Field>
      </div>
    </div>
  );
}

/** Choose office hours, a shift or own hours for one or more employees. */
export function EmployeeHoursModal({ employees, shifts, current, onClose, onSaved }) {
  const toast = useToast();
  const [mode, setMode] = useState(current?.source === 'custom' ? 'custom' : current?.source === 'shift' ? 'shift' : 'office');
  const [shift, setShift] = useState(current?.shift_id ? String(current.shift_id) : '');
  const [h, setH] = useState(current?.source === 'custom' ? { ...BLANK, ...current, break_start: current.break_start || '', break_end: current.break_end || '' } : { ...BLANK, ...(current || {}) });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      const body = { employee_ids: employees.map((e) => e.id), mode, ...(mode === 'shift' ? { shift_id: Number(shift) } : {}), ...(mode === 'custom' ? h : {}) };
      await api.put('/api/hrm/schedules/employees', body);
      toast(employees.length === 1 ? `Working hours saved for ${employees[0].name}` : `Working hours saved for ${employees.length} employees`, 'ok');
      onSaved();
    } catch (e) { toast(e.message, 'err'); } finally { setBusy(false); }
  };
  const active = shifts.filter((s) => s.active);
  return (
    <Modal title={employees.length === 1 ? `Working hours: ${employees[0].name}` : `Working hours: ${employees.length} employees`} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy || (mode === 'shift' && !shift)} onClick={save}>Save hours</button></>}>
      <div className="stack">
        <Field label="Works to">
          <div className="stack" style={{ gap: 6 }}>
            <label className="row" style={{ gap: 8 }}><input type="radio" checked={mode === 'office'} onChange={() => setMode('office')} />Office hours</label>
            <label className="row" style={{ gap: 8 }}><input type="radio" checked={mode === 'shift'} disabled={!active.length} onChange={() => setMode('shift')} />A shift{!active.length && <span className="muted">(add a shift first)</span>}</label>
            <label className="row" style={{ gap: 8 }}><input type="radio" checked={mode === 'custom'} onChange={() => setMode('custom')} />Own hours for {employees.length === 1 ? 'this employee' : 'these employees'}</label>
          </div>
        </Field>
        {mode === 'shift' && <Field label="Shift" required><Select value={shift} onChange={setShift} options={active.map((s) => ({ value: String(s.id), label: `${s.name} (${s.start}–${s.end}, ${daysText(s.working_days)})` }))} /></Field>}
        {mode === 'custom' && <HoursFields v={h} set={setH} />}
        <div className="muted">New hours apply from the next attendance you mark. Days already marked keep the hours they were judged against.</div>
      </div>
    </Modal>
  );
}

function ShiftModal({ shift, onClose, onSaved }) {
  const toast = useToast();
  const [name, setName] = useState(shift?.name || '');
  const [active, setActive] = useState(shift ? shift.active : true);
  const [h, setH] = useState(shift ? { ...shift, break_start: shift.break_start || '', break_end: shift.break_end || '' } : BLANK);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      const body = { ...h, name, active };
      if (shift) await api.put(`/api/hrm/schedules/shifts/${shift.id}`, body); else await api.post('/api/hrm/schedules/shifts', body);
      toast('Shift saved', 'ok'); onSaved();
    } catch (e) { toast(e.message, 'err'); } finally { setBusy(false); }
  };
  return (
    <Modal title={shift ? `Edit shift: ${shift.name}` : 'Add a shift'} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy || !name.trim()} onClick={save}>Save shift</button></>}>
      <div className="stack">
        <Field label="Shift name" required hint="For example Morning, Evening, Night or Field team."><input className="input" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} /></Field>
        <HoursFields v={h} set={setH} />
        {shift && <Check checked={active} onChange={setActive}>Shift in use (switched off shifts cannot be given to more employees)</Check>}
      </div>
    </Modal>
  );
}

function OfficeHours({ data, reload, edit }) {
  const toast = useToast();
  const [f, setF] = useState(null);
  const v = f || { ...data.office, break_start: data.office.break_start || '', break_end: data.office.break_end || '' };
  const save = async () => { try { await api.put('/api/hrm/schedules/office', v); toast('Office hours saved', 'ok'); setF(null); reload(); } catch (e) { toast(e.message, 'err'); } };
  return (
    <div className="stack" style={{ maxWidth: 680 }} data-tour="office-hours-form">
      <div className="muted">Everyone works to these hours unless they are on a shift or have their own hours. Attendance marks late, early leave and half days from them; leave and the attendance percentage skip the weekly off days and the holidays under HR &gt; Leave.</div>
      <HoursFields v={v} set={setF} disabled={!edit} />
      {edit && <div><button className="btn primary" disabled={!f} onClick={save}>Save office hours</button></div>}
    </div>
  );
}

function Shifts({ data, reload, edit }) {
  const toast = useToast();
  const [open, setOpen] = useState(null);
  const [del, setDel] = useState(null);
  return (
    <div className="stack" data-tour="shifts-list">
      <div className="row" style={{ justifyContent: 'space-between' }}><div className="muted">Shifts are named sets of hours you can give to several employees, such as a morning and an evening team.</div>
        {edit && <button className="btn primary" onClick={() => setOpen('new')}><Icon name="plus" size={14} />Add shift</button>}</div>
      {!data.shifts.length ? <Empty>No shifts yet. Everyone works office hours.</Empty> : (
        <div className="table-wrap"><table className="t"><thead><tr><th>Shift</th><th>Hours</th><th>Break</th><th>Working days</th><th>Late after</th><th className="num">Employees</th><th>Status</th><th /></tr></thead>
          <tbody>{data.shifts.map((s) => <tr key={s.id}><td className="cell-main">{s.name}</td><td className="nowrap">{s.start}–{s.end}</td><td>{s.break_start ? `${s.break_start}–${s.break_end}` : '—'}</td><td>{daysText(s.working_days)}</td>
            <td>{s.grace_minutes ? `${s.grace_minutes} min` : 'on time'}</td><td className="num">{s.employees}</td><td><StatusBadge status={s.active ? 'active' : 'inactive'} /></td>
            <td className="right nowrap">{edit && <><button className="btn sm" onClick={() => setOpen(s)}>Edit</button> <button className="btn sm ghost danger" onClick={() => setDel(s)}>Delete</button></>}</td></tr>)}</tbody></table></div>)}
      {open && <ShiftModal shift={open === 'new' ? null : open} onClose={() => setOpen(null)} onSaved={() => { setOpen(null); reload(); }} />}
      {del && <ConfirmDialog title={`Delete shift ${del.name}?`} message="Attendance already marked keeps its hours." confirmLabel="Delete shift" danger onCancel={() => setDel(null)}
        onConfirm={async () => { try { await api.del(`/api/hrm/schedules/shifts/${del.id}`); toast('Shift deleted', 'ok'); setDel(null); reload(); } catch (e) { toast(e.message, 'err'); setDel(null); } }} />}
    </div>
  );
}

function EmployeeHours({ data, reload, edit }) {
  const [pick, setPick] = useState([]);
  const [open, setOpen] = useState(null);
  const [q, setQ] = useState('');
  const rows = data.employees.filter((e) => !q || `${e.name} ${e.emp_code} ${e.department || ''} ${e.schedule.name}`.toLowerCase().includes(q.toLowerCase()));
  const toggle = (id) => setPick((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  return (
    <div className="stack" data-tour="employee-hours">
      <div className="row wrap" style={{ gap: 8, justifyContent: 'space-between' }}>
        <input className="input" style={{ maxWidth: 260 }} placeholder="Search employees" aria-label="Search employees" value={q} onChange={(e) => setQ(e.target.value)} />
        {edit && <button className="btn primary" disabled={!pick.length} onClick={() => setOpen({ employees: data.employees.filter((e) => pick.includes(e.id)) })}>Set hours for {pick.length || ''} selected</button>}
      </div>
      <div className="table-wrap"><table className="t"><thead><tr>{edit && <th style={{ width: 30 }} />}<th>Employee</th><th>Works to</th><th>Hours</th><th>Working days</th><th /></tr></thead>
        <tbody>{rows.map((e) => <tr key={e.id}>{edit && <td><input type="checkbox" aria-label={`Select ${e.name}`} checked={pick.includes(e.id)} onChange={() => toggle(e.id)} /></td>}
          <td><Link to={`/hrm/employees/${e.id}`} className="cell-main">{e.name}</Link><div className="cell-sub">{[e.emp_code, e.department].filter(Boolean).join(' · ')}</div></td>
          <td><span className={`pill ${e.schedule.source === 'office' ? '' : e.schedule.source === 'shift' ? 'blue' : 'violet'}`}><i />{e.schedule.name}</span></td>
          <td className="nowrap">{e.schedule.start}–{e.schedule.end}{e.schedule.break_start && <div className="cell-sub">break {e.schedule.break_start}–{e.schedule.break_end}</div>}</td>
          <td>{daysText(e.schedule.working_days)}</td>
          <td className="right">{edit && <button className="btn sm" onClick={() => setOpen({ employees: [e], current: e.schedule })}>Change</button>}</td></tr>)}</tbody></table></div>
      {open && <EmployeeHoursModal employees={open.employees} current={open.current} shifts={data.shifts} onClose={() => setOpen(null)} onSaved={() => { setOpen(null); setPick([]); reload(); }} />}
    </div>
  );
}

function Rules({ data, reload, edit }) {
  const toast = useToast();
  const [f, setF] = useState(null);
  const v = f || data.rules;
  const save = async () => { try { await api.put('/api/hrm/schedules/rules', v); toast('Rules saved', 'ok'); setF(null); reload(); } catch (e) { toast(e.message, 'err'); } };
  return (
    <div className="stack" style={{ maxWidth: 620 }} data-tour="attendance-rules">
      <div className="muted">When you press Generate payroll under HR &gt; Salary, these rules add an attendance deduction to each draft payslip, with a note that explains it. Days not marked are never deducted, and you can still edit any draft payslip.</div>
      <Check checked={v.deduct_absent} onChange={(x) => edit && setF({ ...v, deduct_absent: x })}>Deduct absent days (a half day counts as half)</Check>
      <Field label="Late arrivals that make one day's deduction" hint="0 = late arrivals are never deducted. For example 3: every 3 late arrivals in the month cost one day."><input className="input" type="number" min="0" max="31" disabled={!edit} value={v.lates_per_day} onChange={(e) => setF({ ...v, lates_per_day: e.target.value })} /></Field>
      <Field label="Day rate"><Select allowEmpty={false} disabled={!edit} value={v.day_basis} onChange={(x) => setF({ ...v, day_basis: x })} options={[{ value: 'working', label: 'Monthly salary ÷ the employee’s working days in that month' }, { value: '30', label: 'Monthly salary ÷ 30' }]} /></Field>
      {edit && <div><button className="btn primary" disabled={!f} onClick={save}>Save rules</button></div>}
    </div>
  );
}

export default function WorkSchedules() {
  const { can } = useAuth();
  const { data, error, reload } = useFetch('/api/hrm/schedules');
  const [tab, setTab] = useState('office');
  const edit = can('hrm', 'approve');
  if (error) return <div className="alert err">{error}</div>;
  return (
    <div>
      <PageHead title="Office hours & shifts" sub="Set when the office works, add shifts, and give any employee their own hours. Attendance, leave and payroll follow them." />
      <Card flush><div data-tour="schedule-tabs"><Tabs value={tab} onChange={setTab} tabs={[{ key: 'office', label: 'Office hours' }, { key: 'shifts', label: 'Shifts', count: data?.shifts.length }, { key: 'employees', label: 'Employee hours' }, { key: 'rules', label: 'Late & absent rules' }]} /></div>
        <div className="card-b">
          {!data ? <Loading /> : <>
            {tab === 'office' && <OfficeHours key={JSON.stringify(data.office)} data={data} reload={reload} edit={edit} />}
            {tab === 'shifts' && <Shifts data={data} reload={reload} edit={edit} />}
            {tab === 'employees' && <EmployeeHours data={data} reload={reload} edit={can('hrm', 'edit')} />}
            {tab === 'rules' && <Rules key={JSON.stringify(data.rules)} data={data} reload={reload} edit={edit} />}
          </>}
        </div></Card>
    </div>
  );
}
