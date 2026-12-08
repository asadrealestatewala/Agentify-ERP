// Google Play launch kit: everything prepared but off; Go live switches on the website link, the blog article and the workspace pop-up + bell.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-play-'));
Object.assign(process.env, { ERP_DATA_DIR: dir, ERP_UPLOAD_DIR: path.join(dir, 'uploads'), ERP_DB: path.join(dir, 'legacy.db'), ERP_PLATFORM_DB: path.join(dir, 'platform.db'),
  ERP_BASE_DOMAIN: 'erp.test', ERP_DEMO: '0', ADMIN_EMAIL: 'owner@legacy.test', ADMIN_PASSWORD: 'Legacy@12345', LOGIN_LIMIT: '1000', SIGNUP_LIMIT: '1000', ERP_MAIL_QUIET: '1',
  ERP_SECRETS_KEY: 'test-secrets-key-0123456789', PLATFORM_ADMIN_EMAIL: 'root@agentify.test', PLATFORM_ADMIN_PASSWORD: 'Console@12345', BILLING_PROVIDER: 'manual' });
for (const k of ['ERP_PLATFORM_ADMIN_TOKEN', 'RESEND_API_KEY']) delete process.env[k];

const { createApp } = await import('../src/index.js');
const { createTenant } = await import('../src/platform.js');
let server, port;
before(() => new Promise((res) => { server = createApp().listen(0, () => { port = server.address().port; res(); }); }));
after(async () => { server.close(); (await import('../src/db.js')).closeDbs(); });
const call = (host, method, url, body, headers = {}) => new Promise((resolve, reject) => {
  const data = body ? JSON.stringify(body) : null;
  const req = http.request({ host: '127.0.0.1', port, path: url, method, headers: { Host: host, 'Content-Type': 'application/json', 'X-Requested-With': 'ERP', ...headers, ...(data ? { 'Content-Length': Buffer.byteLength(data) } : {}) } }, (res) => {
    let t = ''; res.on('data', (c) => { t += c; });
    res.on('end', () => { let d; try { d = JSON.parse(t); } catch { d = t; } resolve({ status: res.statusCode, data: d, cookie: (res.headers['set-cookie'] || [])[0]?.split(';')[0] }); });
  });
  req.on('error', reject); if (data) req.write(data); req.end();
});
const P = 'erp.test';
let root;
const adm = (m, u, b) => call(P, m, `/api/platform/admin${u}`, b, { cookie: root });
const ws = async (slug) => {
  createTenant({ slug, name: slug, adminName: 'O', adminEmail: `o@${slug}.test`, adminPassword: 'Secret@123', product: 'real_estate' });
  const c = (await call(`${slug}.erp.test`, 'POST', '/api/auth/login', { identifier: `o@${slug}.test`, password: 'Secret@123' })).cookie;
  return (m, u, b) => call(`${slug}.erp.test`, m, u, b, { cookie: c });
};
const SLUG = 'agentify-erp-android-app-google-play';

test('launch kit is prepared but stays off until Go live', async () => {
  root = (await call(P, 'POST', '/api/platform/admin/login', { email: 'root@agentify.test', password: 'Console@12345' })).cookie;
  const a = await ws('alpha');
  const s = (await adm('GET', '/play-launch')).data;
  assert.equal(s.live, false);
  assert.equal(s.website.live, false);
  assert.equal(s.blog.status, 'draft');
  assert.equal(s.announcement.state, 'draft');
  // the daily drip never publishes the held article
  const { saveSettings, dripPublish } = await import('../src/services/blogAgent.js');
  saveSettings({ drip_per_day: 5 }, 'test');
  dripPublish();
  assert.equal((await adm('GET', '/play-launch')).data.blog.status, 'draft', 'drip skips the held launch article');
  assert.ok(!(await call(P, 'GET', '/api/platform/blog')).data.posts.some((p) => p.slug === SLUG), 'not on the public blog');
  assert.equal((await call(P, 'GET', `/api/platform/blog/${SLUG}`)).status, 404);
  assert.equal((await a('GET', '/api/announcements')).data.items.length, 0, 'no pop-up before launch');
  assert.equal((await a('GET', '/api/billing/status')).data.play_url, null, 'no Play link before launch');
  // seeding again never duplicates
  const { seedPlayLaunch } = await import('../src/services/playLaunch.js');
  seedPlayLaunch(); seedPlayLaunch();
  assert.equal((await adm('GET', '/announcements')).data.items.filter((x) => /Google Play/.test(x.title)).length, 1);
});

test('Go live: website link, blog article, pop-up once per person, bell notification once', async () => {
  const b = await ws('beta');
  const r = await adm('POST', '/play-launch/go-live');
  assert.equal(r.status, 200);
  assert.equal(r.data.live, true);
  assert.ok(r.data.delivered >= 2, 'both workspace owners notified');
  const post = (await call(P, 'GET', `/api/platform/blog/${SLUG}`)).data;
  assert.match(post.title, /Google Play/);
  assert.equal(post.image.jpg, `/blog-img/${SLUG}.jpg`);
  const items = (await b('GET', '/api/announcements')).data.items;
  assert.equal(items.length, 1);
  assert.equal(items[0].popup, true);
  assert.equal(items[0].cta_url, 'https://play.google.com/store/apps/details?id=co.agentifyerp.app');
  assert.equal(items[0].read, false);
  const bell = (await b('GET', '/api/notifications')).data.rows.filter((n) => n.type === 'announcement');
  assert.equal(bell.length, 1);
  assert.equal(bell[0].link, `/?announcement=${items[0].id}`);
  assert.equal((await b('GET', '/api/billing/status')).data.play_url, 'https://play.google.com/store/apps/details?id=co.agentifyerp.app');
  await b('POST', `/api/announcements/${items[0].id}/read`);
  assert.equal((await b('GET', '/api/announcements')).data.items[0].read, true, 'the pop-up is not shown again');
  // pressing Go live again changes nothing and notifies nobody twice
  const again = (await adm('POST', '/play-launch/go-live')).data;
  assert.equal(again.delivered, 0);
  assert.equal((await b('GET', '/api/notifications')).data.rows.filter((n) => n.type === 'announcement').length, 1);
});

test('announcement button links are checked', async () => {
  assert.equal((await adm('POST', '/announcements', { title: 'Try it', body: 'x', cta_label: 'Open', cta_url: 'javascript:alert(1)' })).status, 400);
  assert.equal((await adm('POST', '/announcements', { title: 'Try it', body: 'x', cta_label: 'Open' })).status, 400);
  const ok = (await adm('POST', '/announcements', { title: 'Try it', body: 'x', cta_label: 'See', cta_url: '/whats-new', popup: true, notify: true })).data;
  assert.equal(ok.popup, true); assert.equal(ok.notify, true); assert.equal(ok.cta_url, '/whats-new');
});
