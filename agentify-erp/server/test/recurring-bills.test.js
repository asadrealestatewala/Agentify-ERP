import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-test-'));
process.env.ERP_DATA_DIR = dir;
process.env.ERP_UPLOAD_DIR = path.join(dir, 'uploads');
process.env.ERP_DB = path.join(dir, 'test.db');
process.env.LOGIN_LIMIT = '1000';

const { createApp } = await import('../src/index.js');
const { get, all, val, run } = await import('../src/db.js');
const { occurrences } = await import('../src/services/recurringBills.js');
const { today, addDays } = await import('../src/util.js');

let server, base;
before(() => new Promise((res) => { server = createApp().listen(0, () => { base = `http://localhost:${server.address().port}`; res(); }); }));
after(() => { server.close(); });

async function client(identifier, password = 'Demo@12345') {
  const jar = {};
  const call = async (method, url, body) => {
    const r = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'ERP', cookie: jar.c || '' }, body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.get('set-cookie'); if (sc) jar.c = sc.split(';')[0];
    const text = await r.text(); let data; try { data = JSON.parse(text); } catch { data = text; }
    return { status: r.status, data };
  };
  const l = await call('POST', '/api/auth/login', { identifier, password });
  assert.equal(l.status, 200, JSON.stringify(l.data));
  return { get: (u) => call('GET', u), post: (u, b) => call('POST', u, b || {}), put: (u, b) => call('PUT', u, b || {}), del: (u) => call('DELETE', u) };
}

test('schedule: monthly day, last day, every 3 months, yearly, weekly, end and number of times', () => {
  const m = { frequency: 'monthly', interval_n: 1, due_day: 31, start_date: '2026-01-10' };
  assert.deepEqual(occurrences(m, '2026-01-01', '2026-04-30'), ['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30']);
  assert.deepEqual(occurrences({ ...m, due_day: 5 }, '2026-01-01', '2026-03-31'), ['2026-02-05', '2026-03-05']); // 5 Jan is before the start
  assert.deepEqual(occurrences({ ...m, due_day: 0 }, '2026-02-01', '2026-02-28'), ['2026-02-28']);
  assert.deepEqual(occurrences({ ...m, due_day: 1, frequency: 'quarterly' }, '2026-01-01', '2026-12-31'), ['2026-04-01', '2026-07-01', '2026-10-01']);
  assert.deepEqual(occurrences({ frequency: 'yearly', interval_n: 1, due_day: 15, due_month: 3, start_date: '2026-06-01' }, '2026-01-01', '2028-12-31'), ['2027-03-15', '2028-03-15']);
  assert.deepEqual(occurrences({ frequency: 'weekly', interval_n: 1, due_day: 1, start_date: '2026-12-02' }, '2026-12-01', '2026-12-21'), ['2026-12-07', '2026-12-14', '2026-12-21']);
  assert.deepEqual(occurrences({ ...m, due_day: 1, max_times: 2 }, '2026-01-01', '2026-12-31'), ['2026-02-01', '2026-03-01']);
  assert.deepEqual(occurrences({ ...m, due_day: 1, end_date: '2026-03-15' }, '2026-01-01', '2026-12-31'), ['2026-02-01', '2026-03-01']);
});

test('a monthly bill reminds, makes a draft voucher, and is paid through the voucher', async () => {
  const sa = await client('admin@expertdevelopers.pk');
  const exp = val("SELECT id FROM accounts WHERE type='expense' AND code<>'5800' ORDER BY code LIMIT 1");
  const bank = val("SELECT id FROM accounts WHERE subtype IN ('cash','bank') ORDER BY id LIMIT 1");
  const t = today(), dueDay = Number(addDays(t, 2).slice(8, 10));
  const bad = await sa.post('/api/accounting/bills', { name: 'Internet', frequency: 'monthly', due_day: dueDay });
  assert.equal(bad.status, 400, 'needs an amount');
  const c = await sa.post('/api/accounting/bills', { name: 'Internet', category: 'Internet', payee: 'Nayatel', amount: 4500, frequency: 'monthly', due_day: dueDay,
    start_date: addDays(t, -40), remind_days: 3, auto_voucher: true, expense_account_id: exp });
  assert.equal(c.status, 201, JSON.stringify(c.data));
  const id = c.data.id;
  const due = get('SELECT * FROM recurring_bill_dues WHERE bill_id=? AND due_date=?', id, addDays(t, 2));
  assert.ok(due, 'the due 2 days out is in the 3-day window');
  assert.equal(get('SELECT COUNT(*) n FROM recurring_bill_dues WHERE bill_id=? AND due_date<?', id, t).n, 0, 'no back-dated dues before the bill was added');
  const v = get('SELECT * FROM expense_vouchers WHERE id=?', due.voucher_id);
  assert.equal(v.status, 'created'); assert.equal(v.amount, 4500);
  assert.ok(val("SELECT COUNT(*) FROM notifications WHERE dedupe=?", `bill-${due.id}-soon`) >= 1);
  const before = val('SELECT COUNT(*) FROM notifications');
  await sa.post('/api/accounting/bills/run');
  assert.equal(val('SELECT COUNT(*) FROM notifications'), before, 'reminders are not repeated');

  const up = await sa.get('/api/accounting/bills/upcoming?days=40');
  assert.equal(up.status, 200);
  assert.ok(up.data.some((x) => x.bill_id === id && x.due_id === due.id && x.status === 'due'));
  assert.ok(up.data.some((x) => x.bill_id === id && x.status === 'upcoming'), 'next month is worked out from the schedule');

  const p = await sa.post(`/api/accounting/bills/${id}/pay`, { due_id: due.id, amount: 4700, account_id: bank, method: 'Bank transfer' });
  assert.equal(p.status, 200, JSON.stringify(p.data));
  assert.equal(p.data.voucher_id, due.voucher_id);
  const v2 = get('SELECT * FROM expense_vouchers WHERE id=?', due.voucher_id);
  assert.equal(v2.status, 'paid'); assert.equal(v2.amount, 4700);
  assert.equal(get('SELECT status FROM recurring_bill_dues WHERE id=?', due.id).status, 'paid');
  const tb = get('SELECT SUM(debit) d, SUM(credit) c FROM journal_lines'); assert.equal(tb.d, tb.c);
  assert.equal((await sa.post(`/api/accounting/bills/${id}/pay`, { due_id: due.id, amount: 1, account_id: bank })).status, 400, 'not paid twice');
  assert.equal((await sa.del(`/api/accounting/bills/${id}`)).status, 400, 'a bill with payments is stopped, not deleted');
  assert.equal((await sa.put(`/api/accounting/bills/${id}`, { active: 0 })).status, 200);
});

test('a due from another bill cannot be paid through this one; salaries only remind', async () => {
  const sa = await client('admin@expertdevelopers.pk');
  const t = today();
  const [y, m] = t.split('-').map(Number);
  const prev = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
  run('DELETE FROM payroll WHERE period=?', prev); // no payslips yet for the month being paid
  const s = await sa.post('/api/accounting/bills', { name: 'Salaries', kind: 'salaries', frequency: 'monthly', due_day: Number(t.slice(8, 10)), start_date: addDays(t, -1), remind_days: 2 });
  assert.equal(s.status, 201, JSON.stringify(s.data));
  const due = get('SELECT * FROM recurring_bill_dues WHERE bill_id=?', s.data.id);
  assert.ok(due, 'salary due today');
  assert.ok(val('SELECT COUNT(*) FROM notifications WHERE dedupe=?', `bill-${due.id}-today`) >= 1);
  const other = await sa.post('/api/accounting/bills', { name: 'SIM packages', amount: 1200, frequency: 'monthly', due_day: 0 });
  assert.equal((await sa.post(`/api/accounting/bills/${other.data.id}/pay`, { due_id: due.id, account_id: 1 })).status, 404);
  const done = await sa.post(`/api/accounting/bills/${s.data.id}/pay`, { due_id: due.id });
  assert.equal(done.status, 200, JSON.stringify(done.data));
  assert.equal(done.data.voucher_id, null);
  assert.equal(get('SELECT status FROM recurring_bill_dues WHERE id=?', due.id).status, 'paid');
  const sk = await sa.post(`/api/accounting/bills/${other.data.id}/skip`, { due_date: occurrences(get('SELECT * FROM recurring_bills WHERE id=?', other.data.id), t, addDays(t, 40))[0], reason: 'waived' });
  assert.equal(sk.status, 200, JSON.stringify(sk.data));
  assert.equal((await sa.del(`/api/accounting/bills/${other.data.id}`)).status, 200);
  assert.equal(all('SELECT * FROM recurring_bill_dues WHERE bill_id=?', other.data.id).length, 0);
});
