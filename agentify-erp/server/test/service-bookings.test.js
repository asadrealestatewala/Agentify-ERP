// Self-service bookings: free slots only, the Unpaid invoice at booking, the 24-hour hold, payment proof, console approve / send back,
// city prices, the complimentary first onsite visit on Pro plans, client moves and cancels.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-bk-'));
Object.assign(process.env, { ERP_DATA_DIR: dir, ERP_UPLOAD_DIR: path.join(dir, 'uploads'), ERP_DB: path.join(dir, 'legacy.db'), ERP_PLATFORM_DB: path.join(dir, 'platform.db'),
  ERP_BASE_DOMAIN: 'erp.test', ERP_DEMO: '0', ADMIN_EMAIL: 'owner@legacy.test', ADMIN_PASSWORD: 'Legacy@12345', LOGIN_LIMIT: '1000', SIGNUP_LIMIT: '1000', ERP_MAIL_QUIET: '1',
  ERP_SECRETS_KEY: 'test-secrets-key-0123456789', PLATFORM_ADMIN_EMAIL: 'Admin@Agentify.test', PLATFORM_ADMIN_PASSWORD: 'Console@12345', BILLING_PROVIDER: 'manual' });

const { createApp } = await import('../src/index.js');
const { platformDb } = await import('../src/platform.js');
const bookings = await import('../src/services/serviceBookings.js');
const db = await import('../src/db.js');
let server, port;
before(() => new Promise((res) => { server = createApp().listen(0, () => { port = server.address().port; res(); }); }));
after(async () => { server.close(); db.closeDbs(); });
const call = (host, method, url, body, headers = {}, raw = null) => new Promise((resolve, reject) => {
  const data = raw || (body ? JSON.stringify(body) : null);
  const req = http.request({ host: '127.0.0.1', port, path: url, method, agent: false, headers: { Host: host, 'Content-Type': 'application/json', 'X-Requested-With': 'ERP', ...headers, ...(data ? { 'Content-Length': Buffer.byteLength(data) } : {}) } }, (res) => {
    const chunks = []; res.on('data', (c) => chunks.push(c));
    res.on('end', () => { const buf = Buffer.concat(chunks); let d; try { d = JSON.parse(buf.toString()); } catch { d = buf; } resolve({ status: res.statusCode, data: d, cookie: (res.headers['set-cookie'] || [])[0]?.split(';')[0] }); });
  });
  req.on('error', reject); if (data) req.write(data); req.end();
});
const PW = 'Tenant@12345';
async function workspace(slug) {
  const r = await call('erp.test', 'POST', '/api/platform/signup', { accept_terms: true, slug, company_name: `${slug} Realty`, admin_name: 'Owner', admin_email: `owner@${slug}.test`, admin_password: PW });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const host = `${slug}.erp.test`;
  const c = (await call(host, 'POST', '/api/auth/login', { identifier: `owner@${slug}.test`, password: PW })).cookie;
  const f = (m) => (u, b) => call(host, m, u, b, { cookie: c });
  const proof = (id, fields, bytes) => {
    const bnd = 'BK' + Math.random().toString(16).slice(2);
    const parts = Object.entries(fields).map(([k, v]) => `--${bnd}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`).join('');
    const raw = Buffer.concat([Buffer.from(`${parts}--${bnd}\r\nContent-Disposition: form-data; name="file"; filename="paid.png"\r\nContent-Type: image/png\r\n\r\n`), bytes, Buffer.from(`\r\n--${bnd}--\r\n`)]);
    return call(host, 'POST', `/api/billing/bookings/${id}/proof`, null, { cookie: c, 'Content-Type': `multipart/form-data; boundary=${bnd}` }, raw);
  };
  return { host, get: f('GET'), post: f('POST'), put: f('PUT'), proof, id: platformDb().prepare('SELECT id FROM tenants WHERE slug=?').get(slug).id };
}
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40, 1)]);
let con;
const C = (m, u, b) => call('erp.test', m, `/api/platform/admin${u}`, b, { cookie: con });
const firstSlot = (s, skip = 0) => s.days.flatMap((d) => d.slots)[skip];

test('book a free slot, invoice made at once, proof, send back, approve', async () => {
  con = (await call('erp.test', 'POST', '/api/platform/admin/login', { email: 'admin@agentify.test', password: 'Console@12345' })).cookie;
  // open every day so the test does not depend on the weekday it runs on
  const set = await C('PUT', '/bookings/settings', { days: [0, 1, 2, 3, 4, 5, 6], day_start: '09:00', day_end: '18:00', online_notice_hours: 0, onsite_notice_hours: 0, reschedule_hours: 0, blocked_dates: [], online_free: false });
  assert.equal(set.status, 200, JSON.stringify(set.data));
  const a = await workspace('alpha');
  const b = await workspace('bravo');
  // prices: online for everyone; onsite only for the workspace's own city (none known yet -> the cities to pick from, no prices)
  let o = (await a.get('/api/billing/bookings')).data;
  assert.equal(o.online.price, 1500); assert.equal(o.onsite.city, null); assert.equal(o.onsite.price, null); assert.deepEqual(o.onsite.cities.sort(), ['Islamabad', 'Karachi', 'Lahore', 'Rawalpindi']);
  assert.equal((await a.put('/api/settings/system', { company_address: '12 Main Boulevard, Gulberg, Lahore' })).status, 200);
  o = (await a.get('/api/billing/bookings')).data;
  assert.equal(o.onsite.city, 'Lahore'); assert.equal(o.onsite.price, 6500); assert.deepEqual(o.onsite.cities, []); assert.equal(o.onsite.complimentary, false);

  const slots = (await a.get('/api/billing/bookings/slots?kind=online&days=7')).data;
  const slot = firstSlot(slots, 2);
  assert.ok(slot, 'there are free slots');
  // phone and email are needed for the confirmation
  assert.equal((await a.post('/api/billing/bookings', { kind: 'online', starts_at: slot.start, phone: '12' })).status, 400);
  const bk = await a.post('/api/billing/bookings', { kind: 'online', topic: 'training', starts_at: slot.start, phone: '0300 1234567', notes: 'Rent module please' });
  assert.equal(bk.status, 201, JSON.stringify(bk.data));
  assert.equal(bk.data.status, 'held'); assert.ok(bk.data.hold_until); assert.equal(bk.data.invoice.status, 'unpaid'); assert.equal(bk.data.invoice.total, 1500);
  // the time is gone for everyone, and another workspace cannot take it
  const after1 = (await b.get('/api/billing/bookings/slots?kind=online&days=7')).data.days.flatMap((d) => d.slots).map((x) => x.start);
  assert.ok(!after1.includes(slot.start));
  assert.equal((await b.post('/api/billing/bookings', { kind: 'online', starts_at: slot.start, phone: '03001112222' })).status, 400);
  // the invoice is in Plan & billing: one priced line, what it covers as bullets (no prices)
  const mine = (await a.get('/api/billing')).data.service_invoices;
  assert.equal(mine.length, 1); assert.equal(mine[0].status, 'unpaid'); assert.equal(mine[0].lines.length, 1); assert.equal(mine[0].lines[0].amount, 1500);
  const full = platformDb().prepare('SELECT lines FROM service_invoices WHERE id=?').get(bk.data.invoice.id);
  assert.match(JSON.parse(full.lines)[0].details, /Booked for/);

  // proof: a real picture and a transaction ID
  assert.equal((await a.proof(bk.data.id, { reference: 'TX99887766', method: 'Raast' }, Buffer.from('not an image'))).status, 400);
  const p1 = await a.proof(bk.data.id, { reference: 'TX99887766', method: 'Raast' }, PNG);
  assert.equal(p1.status, 200, JSON.stringify(p1.data)); assert.equal(p1.data.status, 'review');
  // another workspace cannot see it
  assert.equal((await b.get(`/api/billing/bookings/${bk.data.id}/proof`)).status, 404);

  let ov = (await C('GET', '/bookings')).data;
  assert.equal(ov.queue, 1);
  assert.equal((await C('GET', `/bookings/${bk.data.id}/proof`)).status, 200);
  // send back: the slot is held a little longer and the client sees why
  assert.equal((await C('POST', `/bookings/${bk.data.id}/reject`, {})).status, 400);
  const rj = await C('POST', `/bookings/${bk.data.id}/reject`, { reason: 'Screenshot is blurred' });
  assert.equal(rj.status, 200, JSON.stringify(rj.data)); assert.equal(rj.data.status, 'held');
  o = (await a.get('/api/billing/bookings')).data;
  assert.equal(o.bookings[0].decision_note, 'Screenshot is blurred');
  assert.equal((await a.proof(bk.data.id, { reference: 'TX99887766', method: 'Raast' }, PNG)).status, 200);
  // approve: an online session needs a meeting link
  assert.equal((await C('POST', `/bookings/${bk.data.id}/approve`, { meeting_link: '' })).status, 400);
  const ap = await C('POST', `/bookings/${bk.data.id}/approve`, { meeting_link: 'https://meet.google.com/abc-defg-hij', trainer: 'Shagufta' });
  assert.equal(ap.status, 200, JSON.stringify(ap.data));
  assert.equal(ap.data.status, 'confirmed'); assert.equal(ap.data.invoice.status, 'paid');
  assert.ok(ap.data.sent.email); assert.equal(ap.data.sent.whatsapp.ok, false); // no WhatsApp template set up in the test
  assert.match(ap.data.whatsapp_link, /^https:\/\/wa\.me\/923001234567\?text=/);
  const paid = platformDb().prepare('SELECT * FROM service_invoices WHERE id=?').get(bk.data.invoice.id);
  assert.equal(paid.paid_method, 'Raast'); assert.equal(paid.paid_reference, 'TX99887766');
  o = (await a.get('/api/billing/bookings')).data;
  assert.equal(o.bookings[0].meeting_link, 'https://meet.google.com/abc-defg-hij');
  // calendar: an .ics file and a Google Calendar link for the client, and one for the team's calendar
  assert.match(o.bookings[0].google_calendar, /^https:\/\/calendar\.google\.com\/calendar\/render\?action=TEMPLATE/);
  const ics = await a.get(`/api/billing/bookings/${bk.data.id}/ics`);
  assert.equal(ics.status, 200); assert.match(String(ics.data), /BEGIN:VCALENDAR[\s\S]*DTSTART:\d{8}T\d{6}Z[\s\S]*meet\.google\.com/);
  assert.equal((await b.get(`/api/billing/bookings/${bk.data.id}/ics`)).status, 404);
  const teamIcs = await C('GET', `/bookings/${bk.data.id}/ics`);
  assert.equal(teamIcs.status, 200); assert.match(String(teamIcs.data), /SUMMARY:alpha Realty/);
  assert.ok((await C('GET', '/bookings')).data.bookings.find((x) => x.id === bk.data.id).wall_start.match(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/));
  // the same transaction ID cannot pay for a second booking
  const s2 = firstSlot((await b.get('/api/billing/bookings/slots?kind=online&days=7')).data, 5);
  const bk2 = await b.post('/api/billing/bookings', { kind: 'online', starts_at: s2.start, phone: '03001112222' });
  assert.equal(bk2.status, 201);
  assert.equal((await b.proof(bk2.data.id, { reference: 'tx99887766' }, PNG)).status, 400);
  // the client moves a confirmed booking once
  const s3 = firstSlot((await a.get(`/api/billing/bookings/slots?kind=online&days=7&except=${bk.data.id}`)).data, 8);
  const mv = await a.post(`/api/billing/bookings/${bk.data.id}/move`, { starts_at: s3.start });
  assert.equal(mv.status, 200, JSON.stringify(mv.data)); assert.equal(mv.data.starts_at, s3.start); assert.equal(mv.data.can_move, false);
  const s4 = firstSlot((await a.get('/api/billing/bookings/slots?kind=online&days=7')).data, 12);
  assert.equal((await a.post(`/api/billing/bookings/${bk.data.id}/move`, { starts_at: s4.start })).status, 400);
  // and cannot cancel a confirmed one by itself
  assert.equal((await a.post(`/api/billing/bookings/${bk.data.id}/cancel`)).status, 400);
  // done -> the client is asked for feedback
  const dn = await C('POST', `/bookings/${bk.data.id}/done`);
  assert.equal(dn.data.status, 'done');
  assert.ok((await a.get('/api/billing')).data.feedback.some((f) => f.service === 'online_training' && f.status === 'requested'));
});

test('a hold with no proof lapses, its invoice is cancelled and the time is free again', async () => {
  const c = await workspace('charlie');
  const slot = firstSlot((await c.get('/api/billing/bookings/slots?kind=online&days=7')).data, 3);
  const bk = await c.post('/api/billing/bookings', { kind: 'online', starts_at: slot.start, phone: '+92 321 5550000' });
  assert.equal(bk.status, 201, JSON.stringify(bk.data));
  assert.ok(bookings.sweep(Date.now() + 25 * 3600e3) >= 1);
  const o = (await c.get('/api/billing/bookings')).data;
  assert.equal(o.bookings[0].status, 'expired'); assert.equal(o.bookings[0].invoice.status, 'void');
  assert.ok((await c.get('/api/billing/bookings/slots?kind=online&days=7')).data.days.flatMap((d) => d.slots).some((x) => x.start === slot.start));
  // a booking still waiting for payment can be cancelled by the client
  const bk2 = await c.post('/api/billing/bookings', { kind: 'online', starts_at: slot.start, phone: '+92 321 5550000' });
  const cn = await c.post(`/api/billing/bookings/${bk2.data.id}/cancel`);
  assert.equal(cn.status, 200); assert.equal(cn.data.status, 'cancelled'); assert.equal(cn.data.invoice.status, 'void');
});

test('Pro plans get the first onsite visit free; the city is picked once; an onsite visit blocks travel time', async () => {
  const d = await workspace('delta');
  platformDb().prepare("UPDATE tenants SET plan='lad_agency_pro', subscription_status='active' WHERE id=?").run(d.id);
  let o = (await d.get('/api/billing/bookings')).data;
  assert.equal(o.onsite.complimentary, true); assert.equal(o.onsite.city, null);
  const slots = (await d.get('/api/billing/bookings/slots?kind=onsite&days=7')).data;
  const day = slots.days.find((x) => x.slots.length >= 4);
  const slot = day.slots[1];
  // no city on file: the client must pick one of the cities offered
  assert.equal((await d.post('/api/billing/bookings', { kind: 'onsite', starts_at: slot.start, phone: '03005550001', city: 'Quetta' })).status, 400);
  const bk = await d.post('/api/billing/bookings', { kind: 'onsite', starts_at: slot.start, phone: '03005550001', city: 'Karachi' });
  assert.equal(bk.status, 201, JSON.stringify(bk.data));
  assert.equal(bk.data.complimentary, true); assert.equal(bk.data.status, 'review'); assert.equal(bk.data.invoice.total, 0); assert.equal(bk.data.invoice.status, 'paid'); assert.equal(bk.data.city, 'Karachi');
  // the city is now kept, with its own price only
  o = (await d.get('/api/billing/bookings')).data;
  assert.equal(o.onsite.city, 'Karachi'); assert.equal(o.onsite.price, 9500); assert.equal(o.onsite.complimentary, false);
  // the hour before (travel) is blocked for an online session too
  const before1 = new Date(Date.parse(slot.start) - 3600e3).toISOString().replace(/\.\d{3}Z$/, 'Z');
  const online = (await d.get(`/api/billing/bookings/slots?kind=online&from=${day.date}&days=1`)).data.days[0].slots.map((x) => x.start);
  assert.ok(!online.includes(before1));
  // the console approves it (no meeting link needed for onsite) and the free visit is used up
  const ap = await C('POST', `/bookings/${bk.data.id}/approve`, { meeting_link: '' });
  assert.equal(ap.status, 200, JSON.stringify(ap.data));
  assert.ok(platformDb().prepare('SELECT free_onsite_used_at FROM tenants WHERE id=?').get(d.id).free_onsite_used_at);
  // the console can record a visit given outside the system (like One World's)
  const e = await workspace('echo');
  platformDb().prepare("UPDATE tenants SET plan='lad_agency_pro', subscription_status='active' WHERE id=?").run(e.id);
  assert.equal((await e.get('/api/billing/bookings')).data.onsite.complimentary, true);
  assert.equal((await C('PUT', `/bookings/workspaces/${e.id}`, { free_onsite_used: true, free_onsite_note: 'Given in person', service_city: 'Islamabad' })).status, 200);
  o = (await e.get('/api/billing/bookings')).data;
  assert.equal(o.onsite.complimentary, false); assert.equal(o.onsite.city, 'Islamabad'); assert.equal(o.onsite.price, 3500);
  // prices are edited in the console
  assert.equal((await C('PUT', '/bookings/settings', { cities: { Islamabad: 4000, Rawalpindi: 3500, Lahore: 6500, Karachi: 9500 } })).status, 200);
  assert.equal((await e.get('/api/billing/bookings')).data.onsite.price, 4000);
});

test('free online sessions: no invoice, no payment step, open to every currency; onsite stays charged', async () => {
  // a paid online booking made before online sessions became free: switching free cancels its invoice and sends it to the team
  const e = await workspace('hotel');
  const old = await e.post('/api/billing/bookings', { kind: 'online', starts_at: firstSlot((await e.get('/api/billing/bookings/slots?kind=online&days=7')).data, 20).start, phone: '03004445555' });
  assert.equal(old.status, 201, JSON.stringify(old.data)); assert.equal(old.data.status, 'held'); assert.ok(old.data.invoice);
  assert.equal((await C('PUT', '/bookings/settings', { online_free: true })).status, 200);
  let o = (await e.get('/api/billing/bookings')).data;
  assert.equal(o.online.price, 0); assert.equal(o.online.free, true);
  const was = o.bookings.find((x) => x.id === old.data.id);
  assert.equal(was.status, 'review'); assert.equal(was.invoice, null); assert.equal(was.free, true); assert.equal(was.price, 0);
  assert.equal(platformDb().prepare('SELECT status FROM service_invoices WHERE id=?').get(old.data.invoice.id).status, 'void');

  // a new online booking: free, no invoice, straight to the team
  const slot = firstSlot((await e.get('/api/billing/bookings/slots?kind=online&days=7')).data, 24);
  const bk = await e.post('/api/billing/bookings', { kind: 'online', topic: 'demo', starts_at: slot.start, phone: '03004445555' });
  assert.equal(bk.status, 201, JSON.stringify(bk.data));
  assert.equal(bk.data.status, 'review'); assert.equal(bk.data.invoice, null); assert.equal(bk.data.price, 0); assert.equal(bk.data.hold_until, null); assert.equal(bk.data.status_label, 'Being confirmed');
  // no proof to send, nothing to send back; the client can still cancel it
  assert.equal((await e.proof(bk.data.id, { reference: 'TX-FREE-1' }, PNG)).status, 400);
  assert.equal((await C('POST', `/bookings/${bk.data.id}/reject`, { reason: 'no' })).status, 400);
  // the team confirms with the meeting link
  const ok = await C('POST', `/bookings/${bk.data.id}/approve`, { meeting_link: 'https://meet.google.com/abc-defg-hij' });
  assert.equal(ok.status, 200, JSON.stringify(ok.data)); assert.equal(ok.data.status, 'confirmed');
  assert.equal((await e.post(`/api/billing/bookings/${was.id}/cancel`)).status, 200);

  // a workspace billed in another currency can book a free online session, but not an onsite visit
  const f = await workspace('india');
  platformDb().prepare("UPDATE tenants SET currency='USD' WHERE id=?").run(f.id);
  o = (await f.get('/api/billing/bookings')).data;
  assert.equal(o.supported, true); assert.equal(o.onsite.available, false);
  const fs1 = firstSlot((await f.get('/api/billing/bookings/slots?kind=online&days=7')).data, 28);
  const fb = await f.post('/api/billing/bookings', { kind: 'online', starts_at: fs1.start, phone: '+1 415 555 0100' });
  assert.equal(fb.status, 201, JSON.stringify(fb.data)); assert.equal(fb.data.invoice, null);
  const onsite = firstSlot((await f.get('/api/billing/bookings/slots?kind=onsite&days=7')).data, 2);
  assert.equal((await f.post('/api/billing/bookings', { kind: 'onsite', city: 'Lahore', starts_at: onsite.start, phone: '+1 415 555 0100' })).status, 400);

  // onsite stays charged: an invoice is made and the time is held for payment
  const g = await workspace('juliet');
  assert.equal((await g.put('/api/settings/system', { company_address: 'Blue Area, Islamabad' })).status, 200);
  const os1 = firstSlot((await g.get('/api/billing/bookings/slots?kind=onsite&days=10')).data, 30);
  const ob = await g.post('/api/billing/bookings', { kind: 'onsite', starts_at: os1.start, phone: '03009990000' });
  assert.equal(ob.status, 201, JSON.stringify(ob.data)); assert.equal(ob.data.status, 'held'); assert.ok(ob.data.price > 0); assert.ok(ob.data.invoice);
});

test('the free online training announcement is published once for every workspace and never re-added', async () => {
  const { seedFreeTrainingAnnouncement, SEED_KEY } = await import('../src/services/freeTrainingAnnouncement.js');
  const id = seedFreeTrainingAnnouncement();
  assert.ok(id);
  const row = platformDb().prepare('SELECT * FROM announcements WHERE seed_key=?').get(SEED_KEY);
  assert.equal(row.status, 'published'); assert.equal(row.popup, 1); assert.equal(row.notify, 1); assert.equal(row.cta_url, '/book-training');
  assert.ok(Object.values(JSON.parse(row.audience)).every((v) => !v.length)); // no audience limits: every workspace
  // each workspace and person sees their own version
  const k = await workspace('kilo');
  assert.equal((await k.put('/api/settings/system', { company_address: 'Shadman Town, Rawalpindi' })).status, 200);
  const mine = (await k.get('/api/announcements')).data.items.find((x) => x.id === id);
  assert.equal(mine.title, 'Online training is now free for kilo Realty');
  assert.match(mine.body, /^Hi Owner,/); assert.match(mine.body, /Good news for kilo Realty/); assert.match(mine.body, /office in Rawalpindi instead\? You can book an onsite visit from Book training too\./); assert.ok(!/PKR|\d,\d{3}/.test(mine.body));
  assert.ok(!/\{[a-z_]+\}/.test(mine.body));
  const l = await workspace('lima');
  platformDb().prepare("UPDATE tenants SET currency='USD' WHERE id=?").run(l.id);
  assert.match((await l.get('/api/announcements')).data.items.find((x) => x.id === id).body, /Pakistan time/);
  const m = await workspace('mike');
  assert.match((await m.get('/api/announcements')).data.items.find((x) => x.id === id).body, /Want us at your office instead\? You can book an onsite visit from Book training too\./);
  // retired in the console: starting again does not bring it back
  platformDb().prepare("UPDATE announcements SET status='retired' WHERE id=?").run(id);
  assert.equal(seedFreeTrainingAnnouncement(), id);
  assert.equal(platformDb().prepare('SELECT COUNT(*) n FROM announcements WHERE seed_key=?').get(SEED_KEY).n, 1);
  assert.equal(platformDb().prepare('SELECT status FROM announcements WHERE id=?').get(id).status, 'retired');
});
