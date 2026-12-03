// Two-way email with contacts (v1.158): personal sender addresses, sending from a contact, replies coming back into the
// conversation, visibility for own-records roles. A fake provider stands in for Resend: nothing touches the network.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-conv-'));
process.env.ERP_DATA_DIR = dir;
process.env.ERP_UPLOAD_DIR = path.join(dir, 'uploads');
process.env.ERP_DB = path.join(dir, 'legacy.db');
process.env.ERP_PLATFORM_DB = path.join(dir, 'platform.db');
process.env.ERP_BASE_DOMAIN = 'erp.test';
process.env.ERP_DEMO = '0';
process.env.ERP_MAIL_QUIET = '1';
process.env.ADMIN_EMAIL = 'owner@legacy.test';
process.env.ADMIN_PASSWORD = 'Legacy@12345';
process.env.LOGIN_LIMIT = '1000';

const { createApp } = await import('../src/index.js');
const P = await import('../src/platform.js');
const E = await import('../src/services/tenantEmail.js');
const S = await import('../src/services/emailSenders.js');
const C = await import('../src/services/emailConsent.js');
const In = await import('../src/services/emailInbound.js');
const Conv = await import('../src/services/emailConversations.js');
const bcrypt = (await import('bcryptjs')).default;
const { setEmailProvider } = await import('../src/services/emailProvider.js');
const { savePlan } = await import('../src/services/plansStore.js');
const { outbox } = await import('../src/services/mailer.js');
const { setSetting } = await import('../src/services/platformConfig.js');
const db = await import('../src/db.js');

let server, port;
before(() => new Promise((res) => { server = createApp().listen(0, () => { port = server.address().port; res(); }); }));
after(async () => { server.close(); db.closeDbs(); });

// ---- fake provider
const fake = {
  name: 'fake', sent: [], keys: new Set(), mode: [], domains: new Map(), received: {},
  async send(msg, { idempotencyKey }) {
    const m = fake.mode.shift() || 'ok';
    if (m === 'rate') throw Object.assign(new Error('slow down'), { kind: 'rate_limited', retryAfterSec: 30 });
    if (m === 'definitive') throw Object.assign(new Error('invalid'), { kind: 'definitive' });
    if (m === 'transient') throw Object.assign(new Error('503'), { kind: 'transient' });
    const dup = fake.keys.has(idempotencyKey);
    fake.keys.add(idempotencyKey);
    if (!dup) fake.sent.push({ ...msg, key: idempotencyKey });
    if (m === 'ambiguous') throw Object.assign(new Error('timeout'), { kind: 'ambiguous' });
    return { id: `re_${idempotencyKey.slice(-10)}` };
  },
  async findSent({ to, subject }) { const hit = fake.sent.find((s) => s.to === to && s.subject === subject); return hit ? { id: `re_${hit.key.slice(-10)}` } : null; },
  async createDomain(name) { const id = `dom_${name}`; fake.domains.set(id, { id, name, status: 'not_started', records: [{ record: 'SPF', type: 'TXT', name: 'send', value: 'v=spf1', status: 'not_started' }] }); return fake.domains.get(id); },
  async getDomain(id) { return fake.domains.get(id); },
  async verifyDomain(id) { const d = fake.domains.get(id); if (fake.dnsReady) { d.status = 'verified'; d.records.forEach((r) => { r.status = 'verified'; }); } return {}; },
  async removeDomain() { return {}; },
  async getUsage() { return { emails: { monthly: { used: 5, limit: 3000 } } }; },
  async getReceived(id) { return fake.received[id]; },
};
setEmailProvider(fake);

let n = 0;
const mkTenant = (over = {}) => {
  n += 1;
  const t = P.createTenant({ slug: `acme${n}`, name: `Acme ${n}`, adminName: 'Owner Person', adminEmail: `owner${n}@acme${n}.test`, adminPassword: 'Tenant@12345', ...over });
  return P.getTenant(t.id);
};
const tenantFresh = (t) => P.getTenant(t.id);
const setLimits = (limits) => savePlan('growth', { email_limits: limits }, 'test');
const readyTenant = async (t, domain = `mail${t.id}.example.com`) => {
  fake.dnsReady = true;
  const d = await S.submitDomain(t, domain, 'test');
  await S.checkDomain(t, d.id);
  const sid = S.addSender(t, { domain_id: d.id, local_part: 'hello', display_name: 'Acme Homes' }, 'test');
  return { domain: d, sid };
};
const as = (t, fn) => P.withTenant(t, fn);
const send = (t, o = {}) => as(t, () => E.enqueue({ tenant: tenantFresh(t), category: 'operational', to: o.to || 'cust@x.test', subject: 'Hi', text: 'hello', ...o }));
const row = (id) => E.pdb().prepare('SELECT * FROM email_queue WHERE id=?').get(id);
const mkContact = (t, o = {}) => as(t, () => Number(db.run('INSERT INTO contacts(full_name,email,agent_id,created_at) VALUES(?,?,?,datetime(\'now\'))', o.name || 'Sara Lead', o.email ?? 'sara@cust.test', o.agent_id ?? null).lastInsertRowid));
const mkUser = (t, name, roleName = 'Sales Agent') => as(t, () => {
  const rid = db.get('SELECT id FROM roles WHERE name=?', roleName).id;
  const id = Number(db.run('INSERT INTO users(name,email,password_hash,role_id,created_at) VALUES(?,?,?,?,datetime(\'now\'))', name, `${name.toLowerCase().replace(/\W/g, '')}${t.id}@acme.test`, bcrypt.hashSync('Agent@12345', 4), rid).lastInsertRowid);
  return { id, name, own_scope: db.get('SELECT own_scope FROM roles WHERE id=?', rid).own_scope };
});
const owner = (t) => as(t, () => db.get("SELECT u.id,u.name FROM users u JOIN roles r ON r.id=u.role_id WHERE r.name='Super Admin' ORDER BY u.id LIMIT 1"));

test('helpers: personal HTML is escaped, quoted text is split off, HTML replies become text', () => {
  assert.equal(Conv.personalHtml('Hi <b>Sara</b>\n\nThanks & bye').includes('&lt;b&gt;Sara&lt;/b&gt;'), true);
  assert.equal((Conv.personalHtml('a\n\nb').match(/<p /g) || []).length, 2);
  const s = Conv.splitQuoted('Yes please call me.\n\nOn Tue, 3 Dec 2026 at 10:00, Ali <ali@acme.com> wrote:\n> Hello Sara');
  assert.equal(s.body, 'Yes please call me.'); assert.match(s.quoted, /^On Tue/);
  assert.equal(Conv.splitQuoted('Thanks\n-----Original Message-----\nFrom: x').body, 'Thanks');
  assert.equal(Conv.splitQuoted('> only quoted').body, '> only quoted', 'never leaves an empty body');
  // header objects are read (an auto-reply with an ordinary subject is still recognised)
  assert.equal(In.classifyInbound({ from: 'a@b.test', subject: 'Re: Viewing', headers: { 'Auto-Submitted': 'auto-replied' } }), 'auto');
  assert.equal(In.classifyInbound({ from: 'a@b.test', subject: 'Re: Viewing', headers: [{ name: 'X-Autoreply', value: 'yes' }] }), 'auto');
  assert.equal(Conv.htmlToText('<p>Hi&nbsp;there</p><script>alert(1)</script><div>Line 2</div>'), 'Hi there\nLine 2');
});

test('personal addresses: only the owner and shared addresses are offered; automations prefer shared ones', async () => {
  const t = mkTenant(); const { domain, sid } = await readyTenant(t);
  const ali = mkUser(t, 'Ali'), bilal = mkUser(t, 'Bilal');
  const aliSid = S.addSender(t, { domain_id: domain.id, local_part: 'ali', display_name: 'Ali Khan', user_id: ali.id }, 'test');
  assert.deepEqual(S.sendersForUser(t.id, ali.id).map((x) => [x.address, x.personal]), [[`ali@${domain.domain}`, true], [`hello@${domain.domain}`, false]]);
  assert.deepEqual(S.sendersForUser(t.id, bilal.id).map((x) => x.address), [`hello@${domain.domain}`]);
  assert.equal(S.activeSenderFor(t.id).id, sid, 'sequences and rent mail use the shared address');
  assert.equal(S.listSenders(t.id).find((x) => x.id === aliSid).user_id, ali.id);
  S.updateSender(t, aliSid, { user_id: null });
  assert.equal(S.sendersForUser(t.id, bilal.id).length, 2, 'made shared');
  assert.throws(() => S.addSender(t, { domain_id: domain.id, local_part: 'x', user_id: 'abc' }, 'test'), /belongs to/);
});

test('send: a personal email goes through the queue, opens a thread, logs the timeline and refuses others\' addresses', async () => {
  setLimits({ operational: { monthly: 50 }, marketing: { monthly: 50 } });
  E.resetWorkerState();
  const t = mkTenant(); const { domain } = await readyTenant(t);
  const ali = mkUser(t, 'Ali'), bilal = mkUser(t, 'Bilal');
  const aliSid = S.addSender(t, { domain_id: domain.id, local_part: 'ali', display_name: 'Ali Khan', user_id: ali.id }, 'test');
  const cid = mkContact(t, { agent_id: ali.id });
  const out = as(t, () => Conv.sendEmail(ali, { contactId: cid, senderId: aliSid, subject: 'Your enquiry', body: 'Hi Sara,\n\nThe flat is available.', mineOnly: ali.id }));
  const q = row(out.queue_id);
  assert.equal(q.category, 'operational'); assert.equal(q.from_addr, `"Ali Khan" <ali@${domain.domain}>`); assert.equal(q.to_addr, 'sara@cust.test');
  assert.equal(q.ref_kind, 'conversation'); assert.equal(q.ref_id, String(out.thread_id));
  assert.match(q.html_body, /The flat is available\./); assert.equal(q.headers, null, 'no unsubscribe chrome on a personal email');
  as(t, () => {
    const th = Conv.visibleThread(out.thread_id, ali.id);
    assert.equal(th.assigned_to, ali.id); assert.equal(th.subject, 'Your enquiry'); assert.equal(th.last_direction, 'out');
    assert.ok(db.get("SELECT 1 FROM activities WHERE contact_id=? AND action='Email sent'", cid));
    assert.throws(() => Conv.visibleThread(out.thread_id, bilal.id), /someone else/);
    assert.throws(() => Conv.sendEmail(bilal, { contactId: cid, subject: 'x', body: 'y', mineOnly: bilal.id }), /not assigned to you/);
    assert.throws(() => Conv.sendEmail(bilal, { contactId: cid, senderId: aliSid, subject: 'x', body: 'y' }), /cannot send from that address/);
    assert.throws(() => Conv.sendEmail(ali, { contactId: cid, subject: '', body: 'y' }), /subject/);
    const noMail = mkContact(t, { email: '' });
    assert.throws(() => Conv.sendEmail(ali, { contactId: noMail, subject: 's', body: 'b' }), /no valid email/);
    assert.equal(db.get('SELECT COUNT(*) n FROM email_threads').n, 1, 'refused sends leave no empty thread');
  });
  await E.runEmailQueue();
  assert.equal(as(t, () => Conv.messagesOf(out.thread_id, t.id))[0].status, 'sent');
});

test('replies: come back into the same thread, unread and notified; reply in thread answers the customer\'s message', async () => {
  setLimits({ operational: { monthly: 50 }, marketing: { monthly: 50 } });
  E.resetWorkerState();
  setSetting('inbound_reply_domain', 'reply.erp.test');
  const t = mkTenant(); await readyTenant(t);
  const ali = mkUser(t, 'Ali');
  const cid = mkContact(t, { agent_id: ali.id, email: 'Sara@Cust.test' });
  const out = as(t, () => Conv.sendEmail(ali, { contactId: cid, subject: 'Viewing', body: 'Saturday works?' }));
  assert.equal(out.reply_tracked, true);
  const addr = row(out.queue_id).reply_to.replace(/^.*<|>$/g, '');
  fake.received = {
    in1: { from: 'Sara <sara@cust.test>', subject: 'Re: Viewing', headers: { 'Message-ID': '<abc@cust.test>' }, text: 'Yes, 11am please.\n\nOn Wed, Ali wrote:\n> Saturday works?' },
    in2: { from: 'husband@cust.test', subject: 'Re: Viewing', headers: {}, html: '<p>I will come too</p>' },
    in3: { from: 'sara@cust.test', subject: 'Automatic reply', headers: { 'Auto-Submitted': 'auto-replied' }, text: 'away' },
  };
  assert.equal((await In.handleInbound('in1', { to: [addr] })).kind, 'reply');
  assert.equal((await In.handleInbound('in1', { to: [addr] })).duplicate, true);
  assert.equal((await In.handleInbound('in2', { to: [addr] })).kind, 'unmatched_sender');
  assert.equal((await In.handleInbound('in3', { to: [addr] })).kind, 'auto');
  as(t, () => {
    const msgs = Conv.messagesOf(out.thread_id, t.id);
    assert.deepEqual(msgs.map((m) => m.direction), ['out', 'in', 'in']);
    assert.equal(msgs[1].body, 'Yes, 11am please.'); assert.match(msgs[1].quoted, /Saturday works/);
    assert.equal(msgs[2].body, 'I will come too'); assert.equal(msgs[2].flag, 'different_sender');
    const th = Conv.visibleThread(out.thread_id, null);
    assert.equal(th.unread, 2); assert.equal(th.last_direction, 'in');
    assert.ok(db.get("SELECT 1 FROM notifications WHERE user_id=? AND type='email' AND link=?", ali.id, `/inbox?thread=${out.thread_id}`));
    assert.ok(db.get("SELECT 1 FROM activities WHERE contact_id=? AND action='Email received'", cid));
    Conv.markRead(out.thread_id);
    // answer in the thread: same contact, Re: subject, threaded to the customer's message (not the stranger's)
    const r2 = Conv.sendEmail(ali, { threadId: out.thread_id, body: 'See you at 11.' });
    assert.equal(r2.thread_id, out.thread_id);
    const q2 = row(r2.queue_id);
    assert.equal(q2.subject, 'Re: Viewing'); assert.equal(q2.to_addr, 'sara@cust.test');
    assert.deepEqual(JSON.parse(q2.headers), { 'In-Reply-To': '<abc@cust.test>', References: '<abc@cust.test>' });
    assert.equal(Conv.listThreads({ contactId: cid }).length, 1);
    assert.equal(Conv.listThreads({ filter: 'unread' }).length, 0);
  });
  setSetting('inbound_reply_domain', '');
});

test('compose info explains why sending is off; threads stay inside their workspace', async () => {
  const t = mkTenant(), other = mkTenant();
  const me = owner(t);
  const info = Conv.composeInfo(t, me);
  assert.equal(info.can_send, false); assert.match(info.reason, /Settings > Email/); assert.equal(info.reply_tracking, false);
  await readyTenant(t);
  assert.equal(Conv.composeInfo(t, me).can_send, true);
  setLimits({ operational: { monthly: 50 }, marketing: { monthly: 50 } });
  const cid = mkContact(t);
  const out = as(t, () => Conv.sendEmail(me, { contactId: cid, subject: 'Hi', body: 'Hello' }));
  as(other, () => assert.throws(() => Conv.visibleThread(out.thread_id, null), /not found/));
});

// agent:false = a fresh connection per request (see tenant-email.test.js)
const call = (host, method, url, body, headers = {}) => new Promise((resolve, reject) => {
  const data = body ? JSON.stringify(body) : null;
  const rq = http.request({ agent: false, host: '127.0.0.1', port, path: url, method, headers: { Host: host, 'Content-Type': 'application/json', 'X-Requested-With': 'ERP', ...headers, ...(data ? { 'Content-Length': Buffer.byteLength(data) } : {}) } }, (res) => {
    const ch = []; res.on('data', (c) => ch.push(c));
    res.on('end', () => { const x = Buffer.concat(ch).toString(); let d; try { d = JSON.parse(x); } catch { d = x; } resolve({ status: res.statusCode, data: d, cookie: (res.headers['set-cookie'] || [])[0]?.split(';')[0] }); });
  });
  rq.on('error', reject); if (data) rq.write(data); rq.end();
});
test('HTTP: compose, send, list and read a conversation; an agent cannot reassign or use another\'s address', async () => {
  setLimits({ operational: { monthly: 50 }, marketing: { monthly: 50 } });
  const t = mkTenant(); const { domain } = await readyTenant(t);
  const host = `${t.slug}.erp.test`;
  const h = { cookie: (await call(host, 'POST', '/api/auth/login', { identifier: t.owner_email, password: 'Tenant@12345' })).cookie };
  const ali = mkUser(t, 'Ali');
  const aliSid = S.addSender(t, { domain_id: domain.id, local_part: 'ali', user_id: ali.id }, 'test');
  const cid = mkContact(t, { agent_id: ali.id });
  const ci = await call(host, 'GET', '/api/email/compose', null, h);
  assert.equal(ci.status, 200); assert.equal(ci.data.can_send, true);
  assert.ok(!ci.data.senders.some((s) => s.id === aliSid), 'the owner is not offered Ali\'s personal address');
  assert.equal((await call(host, 'POST', '/api/email/send', { contact_id: cid, sender_id: aliSid, subject: 'S', body: 'B' }, h)).status, 400);
  const sent = await call(host, 'POST', '/api/email/send', { contact_id: cid, subject: 'Hello', body: 'Welcome' }, h);
  assert.equal(sent.status, 201);
  const list = await call(host, 'GET', `/api/email/threads?contact_id=${cid}`, null, h);
  assert.equal(list.data.length, 1); assert.equal(list.data[0].contact_name, 'Sara Lead');
  const one = await call(host, 'GET', `/api/email/threads/${sent.data.thread_id}`, null, h);
  assert.equal(one.data.messages.length, 1); assert.equal(one.data.messages[0].body, 'Welcome');
  assert.equal((await call(host, 'PUT', `/api/email/threads/${sent.data.thread_id}`, { assigned_to: ali.id }, h)).data.assigned_to, ali.id);
  const ah = { cookie: (await call(host, 'POST', '/api/auth/login', { identifier: as(t, () => db.get('SELECT email FROM users WHERE id=?', ali.id).email), password: 'Agent@12345' })).cookie };
  assert.equal((await call(host, 'GET', '/api/email/compose', null, ah)).data.senders[0].id, aliSid, 'Ali sees his own address first');
  assert.equal((await call(host, 'PUT', `/api/email/threads/${sent.data.thread_id}`, { assigned_to: null }, ah)).status, 400);
  assert.equal((await call(host, 'PUT', `/api/email/threads/${sent.data.thread_id}`, { status: 'closed' }, ah)).data.status, 'closed');
  assert.equal((await call(host, 'GET', '/api/email/threads', null, {})).status, 401);
  assert.equal((await call(host, 'POST', '/api/email/senders', { domain_id: domain.id, local_part: 'z', user_id: 999999 }, h)).status, 400);
});
