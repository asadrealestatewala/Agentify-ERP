import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';

// Creative Studio: brand profile, brand story, post images, credits, safety, reports, tenant separation.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-askclaude-'));
Object.assign(process.env, { ERP_DATA_DIR: dir, ERP_UPLOAD_DIR: path.join(dir, 'uploads'), ERP_DB: path.join(dir, 'legacy.db'), ERP_PLATFORM_DB: path.join(dir, 'platform.db'),
  ERP_BASE_DOMAIN: 'erp.test', ERP_DEMO: '0', ADMIN_EMAIL: 'owner@legacy.test', ADMIN_PASSWORD: 'Legacy@12345', LOGIN_LIMIT: '1000', SIGNUP_LIMIT: '1000', ERP_MAIL_QUIET: '1',
  ERP_SECRETS_KEY: 'test-secrets-key-0123456789', PLATFORM_ADMIN_EMAIL: 'Admin@Agentify.test', PLATFORM_ADMIN_PASSWORD: 'Console@12345', BILLING_PROVIDER: 'manual' });

const { createApp } = await import('../src/index.js');
const { platformDb } = await import('../src/platform.js');
const { setSetting } = await import('../src/services/platformConfig.js');
const { resetRateLimit } = await import('../src/services/askAi.js');
const dbm = await import('../src/db.js');

let server, port, claudeCalls = [], claudeStatus = 200, claudeText = '', claudeScript = [];
const realFetch = globalThis.fetch;
before(() => new Promise((res) => {
  globalThis.fetch = async (url, opts = {}) => {
    const u = String(url);
    if (u.includes('127.0.0.1')) return realFetch(url, opts);
    if (u.includes('open.er-api.com')) return new Response(JSON.stringify({ rates: { PKR: 280 } }), { status: 200 });
    if (u.includes('api.anthropic.com/v1/messages')) { const b = JSON.parse(opts.body); claudeCalls.push(b); if (claudeStatus !== 200) return new Response(JSON.stringify({ error: { message: 'busy' } }), { status: claudeStatus }); const step = claudeScript.shift(); if (step) return new Response(JSON.stringify({ content: step, stop_reason: step.some((x) => x.type === 'tool_use') ? 'tool_use' : 'end_turn', usage: { input_tokens: 900, output_tokens: 60, cache_read_input_tokens: 2000 } }), { status: 200 }); return new Response(JSON.stringify({ content: [{ type: 'text', text: claudeText }], stop_reason: 'end_turn', usage: { input_tokens: 900, output_tokens: 120 } }), { status: 200 }); }
    throw new Error(`unexpected fetch ${u}`);
  };
  server = createApp().listen(0, () => { port = server.address().port; res(); });
}));
after(async () => { globalThis.fetch = realFetch; server.close(); dbm.closeDbs(); });
const call = (host, method, url, body, headers = {}) => new Promise((resolve, reject) => {
  const data = body ? JSON.stringify(body) : null;
  const req = http.request({ host: '127.0.0.1', port, path: url, method, headers: { Host: host, 'Content-Type': 'application/json', 'X-Requested-With': 'ERP', ...headers, ...(data ? { 'Content-Length': Buffer.byteLength(data) } : {}) } }, (res) => {
    const ch = []; res.on('data', (c) => ch.push(c));
    res.on('end', () => { const buf = Buffer.concat(ch); let d; try { d = JSON.parse(buf.toString()); } catch { d = buf; } resolve({ status: res.statusCode, data: d, headers: res.headers, cookie: (res.headers['set-cookie'] || [])[0]?.split(';')[0] }); });
  });
  req.on('error', reject); if (data) req.write(data); req.end();
});
const A = '/api/platform/admin';
const as = (cookie, method, url, body) => call('erp.test', method, `${A}${url}`, body, { cookie });
const signup = (slug, email) => call('erp.test', 'POST', '/api/platform/signup', { accept_terms: true, slug, company_name: `${slug} Realty`, admin_name: 'Owner', admin_email: email, admin_password: 'Tenant@12345', region: 'PK' });
const login = async (slug, id) => { const host = `${slug}.erp.test`; const l = await call(host, 'POST', '/api/auth/login', { identifier: id, password: 'Tenant@12345' }); assert.equal(l.status, 200); return (m, u, b) => call(host, m, u, b, { cookie: l.cookie }); };

const KEY = 'sk-ant-' + 'a1B2c3D4e5'.repeat(3);
const { cleanAction, actionsFor } = await import('../../shared/help/askActions.js');
const { askOrder } = await import('../src/services/askOrder.js');

test('askActions: only known actions, allowed fields and clean values', async () => {
  const all = () => true, none = () => false;
  assert.equal(cleanAction({ key: 'drop_tables', values: {} }, all), null);
  assert.equal(cleanAction({ key: 'add_lead', values: { full_name: 'Ali' } }, none), null, 'not allowed for this role');
  const a = cleanAction({ key: 'add_lead', values: { full_name: '  Ali   Khan ', phone: '0300 1234567', email: 'not-an-email', agent_id: 1, city: { x: 1 } } }, all);
  assert.deepEqual(a, { key: 'add_lead', values: { full_name: 'Ali Khan', phone: '0300 1234567' } });
  assert.deepEqual(cleanAction({ key: 'add_followup', values: { title: 'Call', due_date: 'tomorrow' } }, all).values, { title: 'Call' });
  assert.deepEqual(cleanAction({ key: 'invite_user', values: { email: 'sara@x.com', role_id: '3' } }, all).values, { email: 'sara@x.com', role_id: 3 });
  assert.deepEqual(actionsFor((m, x) => m === 'crm' && x === 'create').map((x) => x.key), ['add_lead', 'add_followup']);
  assert.deepEqual(cleanAction({ key: 'book_visit', values: { title: 'Viewing', starts_at: '2026-12-05 15:30', kind: 'party' } }, all).values, { title: 'Viewing', starts_at: '2026-12-05T15:30' });
  assert.deepEqual(cleanAction({ key: 'record_rent_payment', values: { lease_id: '7', amount: '12,000', method: 'Cheque' } }, all).values, { lease_id: 7, amount: 12000, method: 'Cheque' });
  const { cleanOffers, orderForRole } = await import('../../shared/help/askActions.js');
  assert.deepEqual(cleanOffers(['add_lead', 'drop_tables', 'add_lead', 'invite_user'], (m) => m === 'crm'), ['add_lead']);
  assert.deepEqual(orderForRole('Finance Manager', ['add_lead', 'import_sheet', 'record_rent_payment']), ['record_rent_payment', 'import_sheet', 'add_lead']);
  assert.deepEqual(orderForRole('Sales Agent', ['record_rent_payment', 'book_visit', 'add_lead']), ['add_lead', 'book_visit', 'record_rent_payment']);
  assert.deepEqual(cleanAction({ key: 'add_lease', values: { renter_name: 'Usman', rent: '45,000', frequency: 'weekly', property_id: 'x', start_date: '2026-12-01' } }, all).values, { renter_name: 'Usman', rent: 45000, start_date: '2026-12-01' });
});

test('Ask on Claude: first engine, Show me, Do it for me card, fallback to the guide', async () => {
  const owner = (await call('erp.test', 'POST', `${A}/login`, { email: 'admin@agentify.test', password: 'Console@12345' })).cookie;
  assert.equal((await signup('claude', 'owner@claude.test')).status, 201);
  const a = await login('claude', 'owner@claude.test');
  const ask = (question, extra = {}) => a('POST', '/api/assistant/ask', { question, ...extra });

  // a console order saved before Claude existed: Claude goes on top, the rest keep their order
  setSetting('ask_provider_order', 'gemini,groq', {});
  assert.deepEqual(askOrder(), ['claude', 'gemini', 'groq', 'horde', 'freellmapi']);
  setSetting('ask_provider_order', null, {});

  assert.equal((await as(owner, 'PUT', '/ai/anthropic', { key: KEY })).status, 200);
  const ov = (await as(owner, 'GET', '/ai/overview')).data;
  assert.equal(ov.technical.ask_order[0], 'claude'); assert.equal(ov.technical.anthropic.ask_model, 'claude-sonnet-5-5'); assert.ok(!JSON.stringify(ov).includes(KEY));

  claudeText = JSON.stringify({ found: true, answer: 'Sure. 1. Open CRM > Contacts. 2. Press Add lead. I prepared a card for Ali, check it and press Save.', show_me: { tour: 'main' }, action: { key: 'add_lead', values: { full_name: 'Ali Khan', phone: '03001234567', agent_id: 99 } } });
  resetRateLimit();
  const r = (await ask('add a lead for Ali Khan 03001234567')).data;
  assert.equal(r.engine, 'claude', JSON.stringify(r)); assert.equal(r.intent, 'ai');
  assert.deepEqual(r.show, { tour: 'main', path: null, label: 'Welcome tour' });
  assert.deepEqual(r.action, { key: 'add_lead', values: { full_name: 'Ali Khan', phone: '03001234567' } }, 'unknown fields dropped');
  const sent = claudeCalls.at(-1);
  assert.equal(sent.model, 'claude-sonnet-5-5');
  const text = JSON.stringify(sent);
  assert.match(text, /MENU MAP: .*\[\/contacts\]/); assert.match(text, /data_report/); assert.match(text, /TOURS: main: Welcome tour/); assert.match(text, /SETUP CHECKLIST: /); assert.match(text, /add_lead: Add a lead/);
  assert.ok(!/console|api key/i.test(r.answer));
  const row = platformDb().prepare("SELECT * FROM ai_usage WHERE provider='anthropic' ORDER BY id DESC LIMIT 1").get();
  assert.equal(row.feature, 'ask_assistant'); assert.equal(row.ok, 1); assert.ok(!row.credits, 'Ask is free for the workspace');

  // the card saves through the normal API with the person's own login
  const saved = await a('POST', '/api/contacts', r.action.values);
  assert.equal(saved.status, 201, JSON.stringify(saved.data));

  // a numbers question: Claude calls the fixed report as a tool; the exact tables go to the screen
  claudeScript = [[{ type: 'tool_use', id: 't1', name: 'data_report', input: { question: 'inventory by status' } }], [{ type: 'text', text: JSON.stringify({ found: true, answer: 'You have 0 properties available right now.' }) }]];
  resetRateLimit();
  const inv = (await ask('what do we have in stock?')).data;
  assert.equal(inv.engine, 'claude', JSON.stringify(inv).slice(0, 300)); assert.ok(inv.tables.length > 0); assert.equal(inv.report_q, 'inventory by status');
  const round2 = JSON.stringify(claudeCalls.at(-1).messages);
  assert.match(round2, /tool_result/); assert.match(round2, /Properties by status|Inventory/);
  assert.equal(claudeCalls.at(-1).tools.length, 3); assert.equal(claudeCalls.at(-1).system[0].cache_control.type, 'ephemeral');

  // a request to do something goes to Claude even when a report keyword (inventory, house, property) is in it
  claudeText = JSON.stringify({ found: true, answer: 'I prepared a lease card. Fill in the rent and start date, then press Save.', show_me: { path: '/rentals' }, action: { key: 'add_lease', values: { frequency: 'monthly' } } });
  resetRateLimit();
  const rl = (await ask('now let us make a rental agreement of tenants this house im renting,')).data;
  assert.equal(rl.engine, 'claude', JSON.stringify(rl).slice(0, 300)); assert.equal(rl.action.key, 'add_lease');
  const lease = await a('POST', '/api/rentals/leases', { renter_name: 'Usman', renter_phone: '03001112223', unit: 'House 12, Street 4', rent: 45000, frequency: 'monthly', start_date: '2026-12-01' });
  assert.equal(lease.status, 201, JSON.stringify(lease.data));

  // a made-up screen address or tour is never passed on
  claudeText = JSON.stringify({ found: true, answer: 'Open it here.', show_me: { path: '/secret-console' }, action: null });
  resetRateLimit();
  const r2 = (await ask('where do I see my rent roll')).data;
  assert.equal(r2.show, null); assert.equal(r2.action, null);
  claudeText = JSON.stringify({ found: true, answer: 'Open Rentals.', show_me: { path: '/rentals' } });
  resetRateLimit();
  assert.equal((await ask('where do I see my rent roll')).data.show.path, '/rentals');

  // Claude busy: a how-to question keeps the guide answer; nothing breaks
  claudeStatus = 529; resetRateLimit();
  const r3 = (await ask('how do I add a lead?')).data;
  assert.ok(r3.answer && r3.engine !== 'claude', JSON.stringify(r3));
  claudeStatus = 200;

  // Claude refused by the gatekeeper (monthly budget used up): the fallback answers, says why in tenant-safe words, and the console sees the reason
  setSetting('ai_budget_usd_month', '0.000001', {}); resetRateLimit();
  const r4 = (await ask('show me inventory by status')).data;
  assert.notEqual(r4.engine, 'claude'); assert.ok(r4.notes?.some((n) => /could not answer this time \(it is not available right now\.\)/.test(n)), JSON.stringify(r4.notes));
  assert.ok(!/budget|console/i.test(JSON.stringify(r4.notes)));
  const ov2 = (await as(owner, 'GET', '/ai/overview')).data;
  assert.match(JSON.stringify(ov2), /budget is used up/);
  setSetting('ai_budget_usd_month', null, {});

  // unticked in the engine list: Claude is never called
  assert.equal((await as(owner, 'PUT', '/ai/ask-engines', { claude: false })).status, 200);
  const before = claudeCalls.length; resetRateLimit();
  await ask('where do I see my rent roll');
  assert.equal(claudeCalls.length, before);
  const probe = (await as(owner, 'POST', '/ai/ask-engine/test', { engine: 'claude' })).data;
  assert.equal(probe.ok, false); assert.match(probe.error, /unticked/);
  assert.equal((await as(owner, 'PUT', '/ai/ask-engines', { claude: true })).status, 200);
  claudeText = JSON.stringify({ found: true, answer: '1. Open Calendar. 2. Press New appointment.' });
  const ok = (await as(owner, 'POST', '/ai/ask-engine/test', { engine: 'claude' })).data;
  assert.equal(ok.ok, true, JSON.stringify(ok)); assert.equal(ok.model, 'claude-sonnet-5-5');
});
