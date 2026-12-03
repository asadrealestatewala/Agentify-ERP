import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Ask attachments: an Excel/CSV sheet is recognised, its columns matched (by Claude or by the usual names), every row checked, nothing saved
// until Import; a screenshot goes to Claude as a picture.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-asksheet-'));
Object.assign(process.env, { ERP_DATA_DIR: dir, ERP_UPLOAD_DIR: path.join(dir, 'uploads'), ERP_DB: path.join(dir, 'test.db'), ERP_PLATFORM_DB: path.join(dir, 'platform.db'), LOGIN_LIMIT: '1000', ERP_SECRETS_KEY: 'test-secrets-key-for-ask-sheets' });

const { createApp } = await import('../src/index.js');
const { val, get } = await import('../src/db.js');
const { setSetting } = await import('../src/services/platformConfig.js');
const { resetRateLimit } = await import('../src/services/askAi.js');
const { maskValue, findHeaderRow } = await import('../src/services/askSheets.js');
const ExcelJS = (await import('exceljs')).default;

let server, base, claudeCalls = [], claudeScript = [];
const realFetch = globalThis.fetch;
before(() => new Promise((res) => {
  globalThis.fetch = async (url, opts = {}) => {
    const u = String(url);
    if (u.startsWith('http://localhost')) return realFetch(url, opts);
    if (u.includes('open.er-api.com')) return new Response(JSON.stringify({ rates: { PKR: 280 } }), { status: 200 });
    if (u.includes('api.anthropic.com/v1/messages')) {
      claudeCalls.push(JSON.parse(opts.body));
      const text = claudeScript.shift() ?? '{"found": true, "answer": "ok"}';
      return new Response(JSON.stringify({ content: [{ type: 'text', text }], stop_reason: 'end_turn', usage: { input_tokens: 500, output_tokens: 80 } }), { status: 200 });
    }
    throw new Error(`unexpected fetch ${u}`);
  };
  server = createApp().listen(0, () => { base = `http://localhost:${server.address().port}`; res(); });
}));
after(() => { globalThis.fetch = realFetch; server.close(); });

const jar = {};
async function call(method, url, body, { form } = {}) {
  const headers = { 'X-Requested-With': 'ERP', cookie: jar.c || '' };
  if (!form) headers['Content-Type'] = 'application/json';
  const r = await fetch(base + url, { method, redirect: 'manual', headers, body: form || (body ? JSON.stringify(body) : undefined) });
  const sc = r.headers.get('set-cookie'); if (sc) jar.c = sc.split(';')[0];
  const buf = Buffer.from(await r.arrayBuffer());
  let data; try { data = JSON.parse(buf.toString('utf8')); } catch { data = buf; }
  return { status: r.status, data };
}
const sheetForm = (buf, name, extra = {}) => { const f = new FormData(); f.set('file', new Blob([buf]), name); for (const [k, v] of Object.entries(extra)) f.set(k, typeof v === 'object' ? JSON.stringify(v) : String(v)); return f; };
const byField = (columns) => Object.fromEntries(Object.entries(columns).map(([c, f]) => [f, Number(c)]));

test('sign in', async () => {
  const l = await call('POST', '/api/auth/login', { identifier: 'admin@expertdevelopers.pk', password: 'Demo@12345' });
  assert.equal(l.status, 200, JSON.stringify(l.data));
  const caps = (await call('GET', '/api/assistant/capabilities')).data;
  assert.equal(caps.sheet, true);
});

test('values sent for column matching are masked to their shape', () => {
  assert.equal(maskValue('Ali Khan'), 'Aaa Aaaa');
  assert.equal(maskValue('0300-1234567'), '9999-9999999');
  assert.equal(maskValue('ali@x.com'), 'x@x.x');
  assert.equal(maskValue('Received'), 'Received');
  assert.equal(maskValue('October'), 'October');
  assert.equal(maskValue(170000), '999999');
  assert.equal(findHeaderRow([['Rent register Nov'], ['Name', 'Cell', 'From'], ['Ali', 3001234567, 'FB']]), 1);
});

test('a lead sheet with unusual column names: preview saves nothing, Import adds the good rows (no AI)', async () => {
  const csv = 'Client Name,Cell No,Email Address,Source,City\nSheet Lead One,0300 1112223,one@sheet.test,Facebook,Lahore\nSheet Lead Two,0300 1112224,,Zameen,Karachi\n,0300 1112225,,,\nSheet Lead Three,0300 1112223,,Walk-in,Lahore\nSheet Lead Four,0300 1112226,not-an-email,,\n';
  const buf = Buffer.from(csv);
  const p = await call('POST', '/api/assistant/sheet', null, { form: sheetForm(buf, 'my leads.csv') });
  assert.equal(p.status, 200, JSON.stringify(p.data));
  assert.equal(p.data.type, 'contacts');
  assert.equal(p.data.mapped_by, 'rules');
  assert.deepEqual(byField(p.data.columns), { full_name: 0, phone: 1, email: 2, lead_source: 3, city: 4 });
  assert.equal(p.data.total, 5);
  assert.equal(p.data.ready, 2, JSON.stringify(p.data.rows));
  const probs = p.data.rows.filter((r) => !r.ok).map((r) => r.problems.join(';')).join(' | ');
  assert.match(probs, /No name/); assert.match(probs, /earlier row/); assert.match(probs, /Email address is not valid/);
  assert.equal(val("SELECT COUNT(*) FROM contacts WHERE full_name LIKE 'Sheet Lead%'"), 0, 'a preview saves nothing');

  const done = await call('POST', '/api/assistant/sheet', null, { form: sheetForm(buf, 'my leads.csv', { commit: 1, type: 'contacts', header_row: p.data.header_row, columns: byField(p.data.columns) }) });
  assert.equal(done.status, 200, JSON.stringify(done.data));
  assert.equal(done.data.created, 2); assert.equal(done.data.skipped, 3);
  assert.equal(val("SELECT COUNT(*) FROM contacts WHERE full_name LIKE 'Sheet Lead%'"), 2);
  assert.equal(get("SELECT lead_source FROM contacts WHERE full_name='Sheet Lead Two'").lead_source, 'Zameen');
  assert.ok(get("SELECT 1 FROM audit_log WHERE action='Imported a sheet through Ask'"));
  // the person moves a column: the import uses their choice
  const again = await call('POST', '/api/assistant/sheet', null, { form: sheetForm(buf, 'my leads.csv', { type: 'contacts', header_row: 0, columns: { full_name: 0, phone: 1, city: 3 } }) });
  assert.equal(again.data.mapped_by, 'confirmed'); assert.equal(again.data.columns[3], 'city');
});

test('a property sheet: unknown project is a problem, the rest become draft properties', async () => {
  const proj = get('SELECT id, name FROM projects ORDER BY id LIMIT 1');
  const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet('Stock');
  ws.addRow(['Inventory list']);
  ws.addRow(['Plot No', 'Society', 'Block', 'Type', 'Size', 'Unit', 'Demand']);
  ws.addRow(['SH-901', proj.name, 'Z', 'Plot', 5, 'Marla', 4500000]);
  ws.addRow(['SH-902', 'No Such Society', 'Z', 'Plot', 10, 'Marla', 9000000]);
  const buf = await wb.xlsx.writeBuffer();
  const p = await call('POST', '/api/assistant/sheet', null, { form: sheetForm(buf, 'stock.xlsx', { type: 'properties' }) });
  assert.equal(p.status, 200, JSON.stringify(p.data));
  assert.equal(p.data.header_row, 1);
  assert.equal(p.data.ready, 1, JSON.stringify(p.data.rows));
  assert.match(p.data.rows[0].problems[0], /No Such Society/);
  const done = await call('POST', '/api/assistant/sheet', null, { form: sheetForm(buf, 'stock.xlsx', { commit: 1, type: 'properties', header_row: 1, columns: byField(p.data.columns) }) });
  assert.equal(done.data.created, 1, JSON.stringify(done.data));
  const made = get("SELECT * FROM properties WHERE plot_no='SH-901'");
  assert.equal(made.status, 'draft'); assert.equal(made.project_id, proj.id); assert.equal(made.total_price, 4500000); assert.equal(made.area_size, 5);
});

test('Claude reads a rent sheet with Urdu-style headers; it sees column names but not tenant names or numbers', async () => {
  setSetting('anthropic_api_key', `sk-ant-${'x1Y2z3'.repeat(5)}`, { secret: true });
  resetRateLimit();
  const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet('Nov');
  ws.addRow(['Kirayedar', 'Makan', 'Malik', 'Kiraya', 'Mobile']);
  ws.addRow(['Claude Tenant Qasim', 'House 77, Street 4, G-11', 'Claude Owner Rafiq', 65000, '0333 7654321']);
  ws.addRow(['Claude Tenant Nadia', 'Shop 3, Blue Area', 'Claude Owner Rafiq', 120000, '0333 7654322']);
  const buf = await wb.xlsx.writeBuffer();
  claudeScript.push(JSON.stringify({ type: 'rent', header_row: 0, columns: { 0: 'tenant', 1: 'address', 2: 'owner', 3: 'rent', 4: 'phone' } }));
  claudeCalls = [];
  const p = await call('POST', '/api/assistant/sheet', null, { form: sheetForm(buf, 'kiraya.xlsx', { note: 'my tenants for November' }) });
  assert.equal(p.status, 200, JSON.stringify(p.data));
  assert.equal(p.data.type, 'rent'); assert.equal(p.data.mapped_by, 'claude'); assert.equal(p.data.ready, 2, JSON.stringify(p.data.rows));
  assert.equal(claudeCalls.length, 1);
  const sent = JSON.stringify(claudeCalls[0]);
  assert.match(sent, /Kirayedar/); assert.ok(!sent.includes('Qasim') && !sent.includes('7654321') && !sent.includes('Rafiq'), 'no tenant details go to Claude');
  assert.equal(val("SELECT COUNT(*) FROM leases l JOIN contacts c ON c.id=l.contact_id WHERE c.full_name LIKE 'Claude Tenant%'"), 0);
  const done = await call('POST', '/api/assistant/sheet', null, { form: sheetForm(buf, 'kiraya.xlsx', { commit: 1, type: 'rent', header_row: 0, columns: byField(p.data.columns) }) });
  assert.equal(done.data.created, 2, JSON.stringify(done.data));
  assert.equal(claudeCalls.length, 1, 'the import itself never calls Claude');
  assert.equal(val("SELECT rent FROM leases l JOIN contacts c ON c.id=l.contact_id WHERE c.full_name='Claude Tenant Nadia'"), 120000);
});

test('a screenshot goes to Claude as a picture with the question', async () => {
  resetRateLimit(); claudeCalls = [];
  claudeScript.push(JSON.stringify({ found: true, answer: 'The message says the CNIC format is wrong. Use 12345-1234567-1.', show_me: null, action: null }));
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
  const r = await call('POST', '/api/assistant/ask', { question: 'What is wrong in this screenshot?', image: png });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.engine, 'claude'); assert.match(r.data.answer, /CNIC/);
  const blocks = claudeCalls[0].messages.at(-1).content;
  assert.equal(blocks[0].type, 'image'); assert.equal(blocks[0].source.media_type, 'image/png');
  assert.match(blocks[1].text, /Help & Support/);
});

test('wrong files are refused in plain words', async () => {
  const r = await call('POST', '/api/assistant/sheet', null, { form: sheetForm(Buffer.from('x'), 'old.xls') });
  assert.equal(r.status, 400); assert.match(r.data.error, /\.xlsx/);
  const r2 = await call('POST', '/api/assistant/sheet', null, { form: sheetForm(Buffer.from('x'), 'notes.txt') });
  assert.equal(r2.status, 400);
  const r3 = await call('POST', '/api/assistant/sheet', null, { form: sheetForm(Buffer.from('a,b\n1,2\n'), 'x.csv', { commit: 1 }) });
  assert.equal(r3.status, 400); assert.match(r3.data.error, /Preview/);
});
