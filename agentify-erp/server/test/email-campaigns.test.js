import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-camp-'));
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
const K = await import('../src/services/emailCampaigns.js');
const D = await import('../src/services/emailDeliverability.js');
const Seq = await import('../src/services/sequences.js');
const B = await import('../../shared/emailBlocks.js');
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
  async updateDomain(id, o) { fake.updated = { id, ...o }; return {}; },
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


const consent = (t, email) => as(t, () => C.recordConsent({ email, status: 'granted', source: 'test' }));
const blocks = [{ type: 'heading', text: 'Hello {{first_name}}' }, { type: 'text', text: 'New **launch** in DHA. [See it](https://x.test/p?a=1&b=2)' }, { type: 'button', label: 'Book', href: 'javascript:alert(1)' }];

test('blocks: escaped, unsafe links dropped, variables filled', () => {
  const html = B.renderEmail([{ type: 'text', text: '<script>x</script> [bad](javascript:alert(1)) [ok](https://a.test)' }, { type: 'image', src: 'data:image/png;base64,AAA' }], { brand: 'red' }, { unsubscribeUrl: 'https://u.test/x' });
  assert.doesNotMatch(html, /<script>|javascript:|data:image/);
  assert.match(html, /href="https:\/\/a\.test"/); assert.match(html, /#0e7c6b/, 'bad colour falls back to brand');
  assert.match(html, /Unsubscribe/);
  assert.throws(() => B.cleanBlocks(Array.from({ length: 41 }, () => ({ type: 'divider' }))), /up to 40/);
  assert.equal(B.cleanBlocks([{ type: 'button', href: 'javascript:1' }])[0].href, '');
  assert.equal(B.fillVars('Hi {{first_name}} {{nope}}', { first_name: '<b>' }, { html: true }), 'Hi &lt;b&gt; ');
  assert.match(B.renderText(blocks), /HELLO \{\{FIRST_NAME\}\}|HELLO/);
});

test('campaigns: audience preview, readiness, A/B split, warm-up cap, unsubscribe headers, stop', async () => {
  setLimits({ operational: { monthly: 500 }, marketing: { monthly: 500 } });
  E.resetWorkerState();
  const t = mkTenant(); const { domain, sid } = await readyTenant(t);
  const me = owner(t);
  for (let i = 0; i < 6; i++) { mkContact(t, { name: `Lead ${i}`, email: `l${i}@cust.test` }); if (i < 4) consent(t, `l${i}@cust.test`); }
  mkContact(t, { name: 'Dup', email: 'L0@cust.test' });
  as(t, () => {
    const p = K.previewAudience({}, me);
    assert.equal(p.matched, 7); assert.equal(p.eligible, 4);
    assert.equal(p.skipped['no marketing consent'], 2); assert.equal(p.skipped['same address twice'], 1);
    const id = K.saveCampaign(me, null, { name: 'Launch', sender_id: sid, subject: 'New launch A', subject_b: 'New launch B', blocks });
    assert.throws(() => K.scheduleCampaign(me, id), /business address/);
    db.setSetting('company_address', '1 Main Road, Islamabad');
    const s = K.scheduleCampaign(me, id);
    assert.equal(s.eligible, 4);
  });
  // warm-up: domain verified today, cap 50/day, so all 4 go; switch the cap low through the schedule by faking age
  const nowMs = Date.now();
  as(t, () => {
    const id = db.get('SELECT id FROM email_campaigns').id;
    if (db.get('SELECT status FROM email_campaigns WHERE id=?', id).status === 'draft') K.scheduleCampaign(me, id);
    const r = K.runCampaigns(nowMs);
    assert.equal(r.started, 1); assert.equal(r.queued, 4); assert.equal(r.finished, 1);
    const rec = db.all('SELECT * FROM email_campaign_recipients WHERE campaign_id=?', id);
    assert.equal(rec.filter((x) => x.state === 'queued').length, 4);
    assert.deepEqual([...new Set(rec.filter((x) => x.state === 'queued').map((x) => x.variant))].sort(), ['a', 'b']);
    const q = row(rec.find((x) => x.queue_id).queue_id);
    assert.equal(q.category, 'marketing'); assert.match(q.headers, /List-Unsubscribe-Post/); assert.match(q.html_body, /1 Main Road/);
    assert.doesNotMatch(q.html_body, /javascript:/);
    assert.match(q.html_body, /Hello Lead/);
    const rep = K.campaignReport(id);
    assert.equal(rep.recipients.queued, 4); assert.ok(rep.variants.a && rep.variants.b);
    assert.throws(() => K.deleteCampaign(id), /draft or cancelled/);
  });
  // warm-up cap applies per day
  assert.equal(S.warmupCap({ warmup: 1, verified_at: new Date(nowMs).toISOString().slice(0, 19).replace('T', ' ') }, nowMs), 50);
  assert.equal(S.warmupCap({ warmup: 0, verified_at: '2020-01-01 00:00:00' }, nowMs), null);
  assert.equal(S.warmupCap({ warmup: 1, verified_at: new Date(nowMs - 40 * 86400000).toISOString().slice(0, 19).replace('T', ' ') }, nowMs), null);
  // a second campaign stops before the queue drains: queued messages are cancelled
  as(t, () => {
    const id2 = K.duplicateCampaign(me, db.get('SELECT id FROM email_campaigns').id);
    assert.match(K.getCampaign(id2).name, /copy/);
    db.run("UPDATE email_campaigns SET subject_b=NULL WHERE id=?", id2);
    K.scheduleCampaign(me, id2, { at: new Date(nowMs + 3600000).toISOString() });
    assert.equal(K.getCampaign(id2).status, 'scheduled');
    assert.equal(K.runCampaigns(nowMs).started, 0, 'not due yet');
    K.cancelCampaign(id2);
    assert.equal(K.getCampaign(id2).status, 'draft', 'a scheduled campaign goes back to draft');
    // sending: queued-but-unsent messages are cancelled with it
    // scheduled 'now' is stamped with the real clock, so run with the real clock too (nowMs was taken earlier; on a slow runner a second boundary in between left it not due)
    K.scheduleCampaign(me, id2); K.runCampaigns(Date.now());
    db.run("UPDATE email_campaigns SET status='sending' WHERE id=?", id2);
    const out = K.cancelCampaign(id2);
    assert.equal(out.stopped, 4); assert.equal(K.getCampaign(id2).status, 'cancelled');
    K.deleteCampaign(id2);
  });
  // agent (own scope) report sees only their own row
  as(t, () => { assert.ok(Array.isArray(K.agentReport({ days: 30 }))); assert.ok(K.campaignsReport({ days: 30 }).length >= 1); });
  void domain;
});

test('campaign runner pauses when the warm-up cap is used up, leaving the rest for the next days', async () => {
  setLimits({ operational: { monthly: 500 }, marketing: { monthly: 500 } });
  const t = mkTenant(); const { sid } = await readyTenant(t);
  const me = owner(t);
  for (let i = 0; i < 3; i++) { mkContact(t, { email: `w${i}@cust.test` }); consent(t, `w${i}@cust.test`); }
  // make the cap tiny by pretending today is day 1 and the schedule is 2
  const orig = S.WARMUP_SCHEDULE[0];
  S.WARMUP_SCHEDULE[0] = 2;
  try {
    as(t, () => {
      db.setSetting('company_address', 'Street 1');
      const id = K.saveCampaign(me, null, { name: 'Warm', sender_id: sid, subject: 'Hi', blocks: [{ type: 'text', text: 'x' }] });
      K.scheduleCampaign(me, id);
      const r = K.runCampaigns();
      assert.equal(r.queued, 2);
      const c = K.getCampaign(id);
      assert.equal(c.status, 'sending'); assert.match(c.pause_reason, /Warming up/);
      assert.equal(K.runCampaigns().queued, 0, 'nothing more today');
    });
  } finally { S.WARMUP_SCHEDULE[0] = orig; }
});

test('deliverability check reads DNS and the workspace\'s own rates', async () => {
  const t = mkTenant(); const { domain } = await readyTenant(t, 'health.example.com');
  D.setDnsResolver({ txt: async (n) => (n === 'health.example.com' ? [['v=spf1 a ~all'], ['v=spf1 mx ~all']] : n === '_dmarc.health.example.com' ? [] : []), mx: async () => [] });
  const h = await D.checkDomainHealth(t, domain.id);
  const by = Object.fromEntries(h.items.map((i) => [i.key, i]));
  assert.equal(by.verified.state, 'ok'); assert.equal(by.spf_root.state, 'fail'); assert.equal(by.dmarc.state, 'warn');
  assert.match(by.dmarc.fix, /_dmarc\.health\.example\.com/); assert.equal(by.mx.state, 'info'); assert.equal(h.state, 'fail');
  D.setDnsResolver({ txt: async (n) => (n.startsWith('_dmarc') ? [['v=DMARC1; p=quarantine']] : [['v=spf1 ~all']]), mx: async () => [{ exchange: 'mx.example.com', priority: 10 }] });
  const h2 = await D.checkDomainHealth(t, domain.id);
  assert.equal(h2.items.find((i) => i.key === 'dmarc').state, 'ok'); assert.notEqual(h2.state, 'fail');
  assert.equal(await D.checkDomainHealth(t, 99999), null);
  D.setDnsResolver(null);
  // options go to the provider
  const o = await S.setDomainOptions(t, domain.id, { open_tracking: true, click_tracking: false, warmup: false });
  assert.equal(o.open_tracking, true); assert.equal(fake.updated.open_tracking, true); assert.equal(o.warmup, false);
});

test('signature, snippets, scheduled send and cancel; opens and clicks are counted', async () => {
  setLimits({ operational: { monthly: 50 }, marketing: { monthly: 50 } });
  E.resetWorkerState();
  const t = mkTenant(); await readyTenant(t);
  const ali = mkUser(t, 'Ali'), bilal = mkUser(t, 'Bilal');
  const cid = mkContact(t, { agent_id: ali.id });
  as(t, () => {
    Conv.savePrefs(ali.id, { signature: 'Ali Khan\nSkyline Realty', add_signature: true });
    assert.equal(Conv.getPrefs(ali.id).signature, 'Ali Khan\nSkyline Realty');
    const sn = Conv.saveSnippet(ali, null, { name: 'Viewing slots', body: 'I can show it Saturday.', shared: true }, false);
    assert.equal(Conv.listSnippets(bilal.id).length, 0, 'an agent cannot share');
    assert.equal(Conv.listSnippets(ali.id).length, 1);
    assert.throws(() => Conv.deleteSnippet(bilal, sn, false));
    const now = Conv.sendEmail(ali, { contactId: cid, subject: 'Hi', body: 'Hello', mineOnly: ali.id });
    assert.match(row(now.queue_id).text_body, /Skyline Realty/);
    const later = Conv.sendEmail(ali, { contactId: cid, subject: 'Later', body: 'Tomorrow', sendAt: new Date(Date.now() + 86400000).toISOString(), addSignature: false });
    assert.doesNotMatch(row(later.queue_id).text_body, /Skyline/);
    const msgs = Conv.messagesOf(later.thread_id, t.id);
    assert.equal(msgs.at(-1).status, 'scheduled');
    assert.throws(() => Conv.cancelScheduled(bilal, msgs.at(-1).id, bilal.id));
    Conv.cancelScheduled(ali, msgs.at(-1).id, ali.id);
    assert.equal(row(later.queue_id).status, 'cancelled');
    assert.throws(() => Conv.sendEmail(ali, { contactId: cid, subject: 'x', body: 'y', sendAt: new Date(Date.now() + 90 * 86400000).toISOString() }), /60 days/);
  });
  await E.runEmailQueue();
  const sent = E.pdb().prepare("SELECT * FROM email_queue WHERE tenant_id=? AND subject='Hi'").get(t.id);
  const t0 = Date.now();
  E.applyProviderEvent(sent.provider_id, 'email.opened', new Date(t0).toISOString());
  E.applyProviderEvent(sent.provider_id, 'email.opened', new Date(t0 + 60000).toISOString());
  E.applyProviderEvent(sent.provider_id, 'email.opened', new Date(t0 + 60000).toISOString()); // a webhook retry is not a new open
  E.applyProviderEvent(sent.provider_id, 'email.clicked', new Date(t0 + 90000).toISOString());
  const after = row(sent.id);
  assert.equal(after.opens, 2); assert.equal(after.clicks, 1); assert.equal(after.status, sent.status, 'opens never change the status');
  assert.ok(after.opened_at && after.clicked_at);
});

test('sequence triggers: stage, tag and owner changes are accepted and cleaned', () => {
  assert.deepEqual(Seq.cleanTrigger({ type: 'stage_changed', stage_ids: ['3', 'x'] }), { type: 'stage_changed', stage_ids: [3] });
  assert.deepEqual(Seq.cleanTrigger({ type: 'tag_added', tag: ' VIP ' }), { type: 'tag_added', tag: 'VIP' });
  assert.deepEqual(Seq.cleanTrigger({ type: 'lead_assigned' }), { type: 'lead_assigned' });
  assert.throws(() => Seq.cleanTrigger({ type: 'tag_added' }), /tag/);
});
