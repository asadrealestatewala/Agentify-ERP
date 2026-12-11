// Self-service bookings for training, demos and support sessions with the Agentify team.
//
// Online sessions (Google Meet) are FREE by default (setting online_free, v1.188): no invoice, no payment, no proof. The booking goes
// straight to the team ("review"), who confirm it with the meeting link in Console > Billing > Bookings. Free online booking is open to
// every workspace, whatever currency it is billed in; onsite visits stay charged and for workspaces billed in rupees.
//
// The client picks a service (online session, or an onsite visit priced for the workspace's own city), then a FREE slot. A paid slot is held
// for 24 hours and an Unpaid client invoice (services/serviceInvoices.js) is made at once: one priced line, with what it covers as bullets.
// The client uploads a screenshot of the payment and the transaction ID. The support manager approves in Console > Billing > Bookings:
// approve marks the invoice Paid, confirms the slot and sends the client an email and a WhatsApp message; reject asks for new proof and
// keeps the slot for a few more hours. A hold with no proof lapses on its own and its invoice is cancelled.
//
// Clashes: a slot is offered only when fewer than `capacity` other live bookings overlap it. An onsite visit also blocks travel time
// before and after. Times are worked out in the team's time zone (default Asia/Karachi) and stored as UTC ISO strings.
//
// Complimentary: workspaces on Agency Pro or above (partner tier Gold and up) get their FIRST onsite visit free; the console can mark it
// used (One World's was given before this feature, so it is recorded as used on first start).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { platformDb, getTenant, logTenantEvent } from '../platform.js';
import { DATA_DIR } from '../db.js';
import { bad, notFound, jparse } from '../util.js';
import { PLANS } from './plans.js';
import { tierForPlan, PARTNER_TIERS } from '../../../shared/partnerTiers.js';
import { wallToMs, msToWall } from '../../../shared/visits.js';
import * as inv from './serviceInvoices.js';
import { sniffProof, PROOF_MAX_BYTES } from './billingStatements.js';
import { storageEnabled, putFile, getStream, removeRef, isStoredRef } from './storage.js';
import { sendMail, layout } from './mailer.js';
import { getSetting as platformSetting } from './platformConfig.js';
import { whatsappProvider, cleanNumber, classifyError } from '../integrations/botlinkd.js';
import { workspaceUrl } from './siteHost.js';

const pdb = () => platformDb();
export const KINDS = { online: 'Online session', onsite: 'Onsite visit' };
export const TOPICS = { training: 'Training', demo: 'Demo', support: 'Support or an issue', setup: 'Setup help' };
/** Statuses: held = waiting for payment proof, review = proof sent (or complimentary) and waiting for the team, confirmed, done, cancelled, expired. */
export const STATUS = { held: 'Waiting for payment', review: 'Being checked', confirmed: 'Confirmed', done: 'Done', cancelled: 'Cancelled', expired: 'Hold lapsed' };
const LIVE = ['held', 'review', 'confirmed'];
export const CURRENCY = 'PKR';

const SETTINGS_KEY = 'service_booking_settings';
export const DEFAULT_SETTINGS = {
  enabled: true,
  timezone: 'Asia/Karachi',
  days: [1, 2, 3, 4, 5, 6], // Mon..Sat (0 = Sunday)
  day_start: '10:00', day_end: '18:00',
  online_minutes: 60, onsite_minutes: 120, travel_minutes: 60, step_minutes: 30,
  online_notice_hours: 4, onsite_notice_hours: 48, days_ahead: 30,
  hold_hours: 24, reject_hold_hours: 12, capacity: 1,
  reschedule_hours: 24, // a confirmed booking can be moved once, free, up to this many hours before it starts
  blocked_dates: [],
  online_free: true, // online sessions cost nothing: no invoice, no payment step (online_price is kept for when this is switched off)
  online_price: 1500,
  cities: { Islamabad: 3500, Rawalpindi: 3500, Lahore: 6500, Karachi: 9500 },
  pro_free_onsite: true,
  meeting_link: '',
  team_email: '',
  whatsapp_template: '', whatsapp_language: 'en',
  online_covers: 'Live session on Google Meet or Zoom with an Agentify trainer\nWalk-through of the screens your team uses\nQuestions and answers',
  onsite_covers: 'Agentify trainer at your office\nSetup and training for your team\nQuestions and answers',
};

const clean = (v, max = 200) => String(v ?? '').replace(/[\u0000-\u0009\u000b-\u001f]/g, ' ').trim().slice(0, max);
const line1 = (v, max = 200) => clean(v, max).replace(/\s+/g, ' ');
const HM = /^([01]\d|2[0-3]):[0-5]\d$/;
const isDay = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));
const intIn = (v, lo, hi, def) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= lo && n <= hi ? n : def; };
const iso = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
const nextDay = (d) => new Date(Date.parse(`${d}T00:00:00Z`) + 864e5).toISOString().slice(0, 10);
const weekday = (d) => new Date(`${d}T00:00:00Z`).getUTCDay();
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const hm12 = (hm) => { const [h, m] = hm.split(':').map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };
/** "Tuesday 8 Dec 2026, 11:00 AM" in the team's time zone. */
export const whenText = (ms, tz) => { const w = msToWall(ms, tz); const d = w.slice(0, 10); return `${DAYS[weekday(d)]} ${Number(d.slice(8, 10))} ${MONTHS[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}, ${hm12(w.slice(11, 16))}`; };

// ---------------------------------------------------------------- settings (console)
export function settings() {
  const saved = jparse(pdb().prepare('SELECT value FROM platform_settings WHERE key=?').get(SETTINGS_KEY)?.value, {});
  const s = { ...DEFAULT_SETTINGS, ...Object.fromEntries(Object.entries(saved).filter(([k]) => k in DEFAULT_SETTINGS)) };
  return s;
}
function cleanCities(v) {
  const out = {};
  const src = Array.isArray(v) ? v.map((c) => [c?.city, c?.price]) : Object.entries(v && typeof v === 'object' ? v : {});
  for (const [name, price] of src.slice(0, 40)) {
    const c = line1(name, 40);
    const p = Math.round(Number(String(price ?? '').replace(/,/g, '')));
    if (!c) continue;
    if (!Number.isFinite(p) || p < 0 || p > 1e8) throw bad(`Price for ${c} must be a whole amount`);
    out[c] = p;
  }
  return out;
}
export function saveSettings(body, actor) {
  const cur = settings();
  const b = body || {};
  const next = { ...cur };
  if ('enabled' in b) next.enabled = !!b.enabled;
  if ('pro_free_onsite' in b) next.pro_free_onsite = !!b.pro_free_onsite;
  if ('online_free' in b) next.online_free = !!b.online_free;
  if ('timezone' in b) { const tz = line1(b.timezone, 60); try { new Intl.DateTimeFormat('en', { timeZone: tz }); next.timezone = tz; } catch { throw bad('Time zone not recognised (for example Asia/Karachi)'); } }
  if ('days' in b) { const d = [...new Set((Array.isArray(b.days) ? b.days : []).map(Number).filter((x) => Number.isInteger(x) && x >= 0 && x <= 6))].sort(); if (!d.length) throw bad('Pick at least one working day'); next.days = d; }
  for (const k of ['day_start', 'day_end']) if (k in b) { if (!HM.test(String(b[k]))) throw bad('Times are HH:MM, for example 10:00'); next[k] = String(b[k]); }
  if (next.day_end <= next.day_start) throw bad('The day must end after it starts');
  const nums = { online_minutes: [15, 480], onsite_minutes: [30, 600], travel_minutes: [0, 300], step_minutes: [15, 120], online_notice_hours: [0, 240], onsite_notice_hours: [0, 336],
    days_ahead: [1, 120], hold_hours: [1, 168], reject_hold_hours: [1, 72], capacity: [1, 20], reschedule_hours: [0, 168], online_price: [0, 1e8] };
  for (const [k, [lo, hi]] of Object.entries(nums)) if (k in b) { const n = intIn(String(b[k]).replace(/,/g, ''), lo, hi, null); if (n == null) throw bad(`${k.replace(/_/g, ' ')} must be from ${lo} to ${hi}`); next[k] = n; }
  if ('cities' in b) next.cities = cleanCities(b.cities);
  if ('blocked_dates' in b) next.blocked_dates = [...new Set((Array.isArray(b.blocked_dates) ? b.blocked_dates : String(b.blocked_dates || '').split(/[\s,]+/)).filter(isDay))].sort().slice(0, 200);
  for (const k of ['meeting_link', 'team_email', 'whatsapp_template', 'whatsapp_language']) if (k in b) next[k] = line1(b[k], k === 'meeting_link' ? 300 : 120);
  if (next.meeting_link && !/^https:\/\//i.test(next.meeting_link)) throw bad('The meeting link must start with https://');
  for (const k of ['online_covers', 'onsite_covers']) if (k in b) next[k] = String(b[k] ?? '').split(/\r?\n/).map((x) => line1(x, 200).replace(/^[-*•]\s*/, '')).filter(Boolean).slice(0, 8).join('\n');
  pdb().prepare("INSERT INTO platform_settings(key,value,updated_by,updated_at) VALUES(?,?,?,datetime('now')) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_by=excluded.updated_by, updated_at=excluded.updated_at")
    .run(SETTINGS_KEY, JSON.stringify(next), actor || null);
  return next;
}

/** What an online session costs now: 0 while online sessions are free. */
export const onlinePrice = (s = settings()) => (s.online_free ? 0 : s.online_price);
/** A booking with nothing to pay: the complimentary onsite visit, or a free online session (no invoice, no price). */
export const isFree = (b) => !!b.complimentary || (!b.invoice_id && !Number(b.price));

// ---------------------------------------------------------------- the workspace: city, complimentary visit
/** The workspace's city for onsite prices: set in the console, else read from the business address, else null (the client picks once). */
export function cityFor(tenant, address = '') {
  const s = settings();
  const known = Object.keys(s.cities);
  const set = line1(tenant.service_city, 40);
  if (set) return { city: known.find((c) => c.toLowerCase() === set.toLowerCase()) || set, source: 'set' };
  const a = String(address || '').toLowerCase();
  // the last city named in the address wins ("..., opp. DHA 1, Islamabad")
  let best = null, at = -1;
  for (const c of known) { const i = a.lastIndexOf(c.toLowerCase()); if (i > at) { at = i; best = c; } }
  return best ? { city: best, source: 'address' } : { city: null, source: null };
}
const proTier = (t) => { const id = tierForPlan(t.plan, PLANS[t.plan] || null); return !!id && PARTNER_TIERS[id].rank >= PARTNER_TIERS.gold.rank; };
const paying = (t) => ['active', 'past_due'].includes(String(t.subscription_status || '')) || t.plan === 'manual';
/** True when this workspace still has its complimentary first onsite visit. */
export function freeOnsiteLeft(t) {
  if (!settings().pro_free_onsite || t.free_onsite_used_at || !proTier(t) || !paying(t)) return false;
  return !pdb().prepare("SELECT 1 FROM service_bookings WHERE tenant_id=? AND complimentary=1 AND status IN ('held','review','confirmed','done')").get(t.id);
}

/** What the workspace sees on the booking page: its services and prices (only its own city), and its bookings. */
export function offer(ws, address = '', { phone = '' } = {}) {
  sweep();
  const tenant = getTenant(ws.id) || ws;
  const s = settings();
  const { city, source } = cityFor(tenant, address);
  const onsitePrice = city != null && city in s.cities ? s.cities[city] : null;
  const free = freeOnsiteLeft(tenant);
  return {
    enabled: s.enabled && !tenant.is_legacy, currency: CURRENCY, timezone: s.timezone,
    // free online sessions are open to every workspace; paid services (onsite, or online when it is charged) only to workspaces billed in rupees
    supported: tenant.currency === CURRENCY || !!s.online_free,
    online: { price: onlinePrice(s), free: !!s.online_free, minutes: s.online_minutes, notice_hours: s.online_notice_hours, covers: s.online_covers.split('\n').filter(Boolean) },
    onsite: { available: tenant.currency === CURRENCY, city, city_source: source, price: onsitePrice, minutes: s.onsite_minutes, notice_hours: s.onsite_notice_hours, covers: s.onsite_covers.split('\n').filter(Boolean),
      complimentary: free, cities: city ? [] : Object.keys(s.cities) },
    topics: TOPICS, hold_hours: s.hold_hours, reschedule_hours: s.reschedule_hours, days_ahead: s.days_ahead,
    pay_to: (() => { const p = inv.profile(); return { bank: p.bank, account_title: p.account_title, account_number: p.account_number, iban: p.iban }; })(),
    methods: inv.PAY_METHODS.filter((m) => !['Cash', 'Cheque', 'Card'].includes(m)),
    // filled in for the client: the number and email used last time, else the business phone
    defaults: (() => { const last = pdb().prepare('SELECT contact_phone, contact_email FROM service_bookings WHERE tenant_id=? ORDER BY id DESC LIMIT 1').get(tenant.id);
      return { phone: last?.contact_phone ? `+${last.contact_phone}` : line1(phone, 30), email: last?.contact_email || '' }; })(),
    bookings: tenantBookings(tenant.id),
  };
}

// ---------------------------------------------------------------- slots
const blockOf = (kind, startMs, endMs, s) => (kind === 'onsite' ? [startMs - s.travel_minutes * 60e3, endMs + s.travel_minutes * 60e3] : [startMs, endMs]);
function liveBlocks(exceptId = null) {
  return pdb().prepare(`SELECT id, block_start, block_end FROM service_bookings WHERE status IN ('held','review','confirmed')${exceptId ? ' AND id<>?' : ''}`).all(...(exceptId ? [exceptId] : []))
    .map((b) => [Date.parse(b.block_start), Date.parse(b.block_end)]);
}
const clashes = (blocks, [a, b]) => blocks.filter(([x, y]) => x < b && a < y).length;

/** Free start times per day for a service, from `from` (YYYY-MM-DD, team time zone) for `days` days. */
export function freeSlots(kind, { from = null, days = null, exceptId = null, nowMs = Date.now() } = {}) {
  if (!KINDS[kind]) throw bad('Choose online or onsite');
  sweep(nowMs);
  const s = settings();
  const tz = s.timezone;
  const today = msToWall(nowMs, tz).slice(0, 10);
  const last = (() => { let d = today; for (let i = 0; i < s.days_ahead; i++) d = nextDay(d); return d; })();
  let d = isDay(from) && from > today ? from : today;
  const span = intIn(days, 1, 31, 14);
  const mins = kind === 'onsite' ? s.onsite_minutes : s.online_minutes;
  const earliest = nowMs + (kind === 'onsite' ? s.onsite_notice_hours : s.online_notice_hours) * 3600e3;
  const blocks = liveBlocks(exceptId);
  const blocked = new Set(s.blocked_dates);
  const out = [];
  for (let i = 0; i < span && d <= last; i++, d = nextDay(d)) {
    const slots = [];
    if (s.days.includes(weekday(d)) && !blocked.has(d)) {
      const open = wallToMs(`${d} ${s.day_start}:00`, tz), close = wallToMs(`${d} ${s.day_end}:00`, tz);
      for (let t = open; t + mins * 60e3 <= close; t += s.step_minutes * 60e3) {
        if (t < earliest) continue;
        if (clashes(blocks, blockOf(kind, t, t + mins * 60e3, s)) >= s.capacity) continue;
        slots.push({ start: iso(t), time: msToWall(t, tz).slice(11, 16) });
      }
    }
    out.push({ date: d, weekday: DAYS[weekday(d)], slots });
  }
  return { kind, timezone: tz, minutes: mins, days: out, next_from: d <= last ? d : null };
}
/** Check one start time is still free (it may have been taken since the list was shown). */
function checkSlot(kind, startIso, s, exceptId = null, nowMs = Date.now()) {
  const t = Date.parse(startIso);
  if (!Number.isFinite(t)) throw bad('Choose a time');
  const tz = s.timezone;
  const wall = msToWall(t, tz), d = wall.slice(0, 10), hm = wall.slice(11, 16);
  const mins = kind === 'onsite' ? s.onsite_minutes : s.online_minutes;
  if (t < nowMs + (kind === 'onsite' ? s.onsite_notice_hours : s.online_notice_hours) * 3600e3) throw bad(kind === 'onsite' ? `Onsite visits need ${s.onsite_notice_hours} hours' notice. Pick a later time.` : `Pick a time at least ${s.online_notice_hours} hours from now.`);
  let lastDay = msToWall(nowMs, tz).slice(0, 10); for (let i = 0; i < s.days_ahead; i++) lastDay = nextDay(lastDay);
  if (d > lastDay) throw bad(`Bookings open ${s.days_ahead} days ahead. Pick an earlier date.`);
  if (!s.days.includes(weekday(d)) || s.blocked_dates.includes(d) || hm < s.day_start || msToWall(t + mins * 60e3, tz).slice(11, 16) > s.day_end || msToWall(t + mins * 60e3, tz).slice(0, 10) !== d) throw bad('The team is not available at that time. Pick one of the free times shown.');
  const [open] = [wallToMs(`${d} ${s.day_start}:00`, tz)];
  if (((t - open) / 60e3) % s.step_minutes !== 0) throw bad('Pick one of the free times shown');
  const block = blockOf(kind, t, t + mins * 60e3, s);
  if (clashes(liveBlocks(exceptId), block) >= s.capacity) throw bad('Someone has just booked that time. Pick another free time.');
  return { start: t, end: t + mins * 60e3, block };
}

// ---------------------------------------------------------------- booking (workspace)
const covers = (txt, extra) => [...String(txt || '').split('\n').filter(Boolean), ...extra].slice(0, 8).join('\n');

/**
 * Book a session: checks the slot, makes the Unpaid invoice (or a FREE one for the complimentary visit) and holds the slot.
 * `tenant` is the signed-in workspace's row; `user` the person booking; `address` the workspace's business address (for the city).
 */
export function book(ws, user, body, { address = '', nowMs = Date.now() } = {}) {
  sweep(nowMs);
  const tenant = getTenant(ws.id) || ws;
  const s = settings();
  if (!s.enabled) throw bad('Booking is switched off at the moment. Raise a ticket in Help & Support instead.');
  if (tenant.is_legacy) throw bad('This workspace is not billed');
  const kind = KINDS[body?.kind] ? body.kind : null;
  if (!kind) throw bad('Choose an online session or an onsite visit');
  const freeOnline = kind === 'online' && !!s.online_free;
  if (tenant.currency !== CURRENCY && !freeOnline) throw bad(kind === 'onsite' ? 'Onsite visits are for offices in Pakistan. Book a free online session instead, or raise a ticket in Help & Support.' : 'Online booking is open for workspaces billed in Pakistani rupees. Raise a ticket in Help & Support and we will arrange it.');
  const topic = TOPICS[body?.topic] ? body.topic : 'training';
  const phone = line1(body?.phone, 30);
  const wa = cleanNumber(phone.replace(/[\s().-]/g, '').replace(/^0(?=3\d{9}$)/, '92'));
  if (!wa) throw bad('Enter a mobile number for WhatsApp, for example 03001234567 or +923001234567');
  const email = line1(body?.email || user?.email, 160);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw bad('Enter an email for the confirmation');
  const notes = clean(body?.notes, 1000);
  let city = null, price = onlinePrice(s), complimentary = false;
  if (kind === 'onsite') {
    const c = cityFor(tenant, address);
    city = c.city;
    if (!city) {
      // no city on file: the client names it once and it is kept, so the next booking uses the same price (the console can correct it)
      const pickedCity = Object.keys(s.cities).find((x) => x.toLowerCase() === line1(body?.city, 40).toLowerCase());
      if (!pickedCity) throw bad(`Choose your office city. Onsite visits are offered in ${Object.keys(s.cities).join(', ')}.`);
      city = pickedCity;
      pdb().prepare('UPDATE tenants SET service_city=? WHERE id=? AND (service_city IS NULL OR service_city=\'\')').run(city, tenant.id);
    }
    if (!(city in s.cities)) throw bad(`Onsite visits are not offered in ${city} yet. Book an online session, or raise a ticket in Help & Support.`);
    price = s.cities[city];
    complimentary = freeOnsiteLeft(tenant);
  }
  const slot = checkSlot(kind, body?.starts_at, s, null, nowMs);
  const when = whenText(slot.start, s.timezone);
  const title = kind === 'onsite' ? `Onsite visit, ${city}: ${TOPICS[topic].toLowerCase()}` : `Online ${TOPICS[topic].toLowerCase()} session`;
  const line = {
    service: kind === 'onsite' ? 'onsite_training' : 'online_training', title, qty: 1, unit_price: price, free: complimentary,
    details: covers(kind === 'onsite' ? s.onsite_covers : s.online_covers, [`Booked for ${when}${kind === 'onsite' ? ` (${s.onsite_minutes / 60 >= 1 ? `${s.onsite_minutes / 60} hours` : `${s.onsite_minutes} minutes`})` : ` (${s.online_minutes} minutes)`}`, ...(complimentary ? ['Complimentary first onsite visit on your plan'] : [])]),
    service_date: msToWall(slot.start, s.timezone).slice(0, 10),
  };
  const db = pdb();
  db.exec('BEGIN IMMEDIATE');
  try {
    // checked again inside the write lock, so two people pressing Book at the same moment cannot both get the last slot
    if (clashes(liveBlocks(), slot.block) >= s.capacity) throw bad('Someone has just booked that time. Pick another free time.');
    // a free online session has nothing to bill: no invoice, and it goes straight to the team to confirm
    const invoice = freeOnline ? null : inv.issueInvoice({ tenant_id: tenant.id, lines: [line], due_date: null, billed_email: email, billed_attn: line1(user?.name, 80) || null,
      ...(complimentary ? { status: 'paid', paid: { method: 'Other', reference: 'Complimentary', date: msToWall(nowMs, s.timezone).slice(0, 10) } } : {}),
      notes: complimentary ? 'Complimentary first onsite visit. Nothing to pay.' : `Pay within ${s.hold_hours} hours to keep this time. Then upload your payment screenshot on the booking.` }, `workspace:${user?.email || ''}`, { nested: true });
    const holdUntil = iso(nowMs + s.hold_hours * 3600e3);
    const id = Number(db.prepare(`INSERT INTO service_bookings(tenant_id,invoice_id,kind,topic,city,starts_at,ends_at,block_start,block_end,timezone,price,currency,complimentary,status,hold_until,
      contact_name,contact_email,contact_phone,notes,created_by) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(tenant.id, invoice?.id ?? null, kind, topic, city, iso(slot.start), iso(slot.end), iso(slot.block[0]), iso(slot.block[1]), s.timezone, complimentary || freeOnline ? 0 : price, CURRENCY, complimentary ? 1 : 0,
        complimentary || freeOnline ? 'review' : 'held', complimentary || freeOnline ? null : holdUntil, line1(user?.name, 120) || null, email, wa, notes || null, user?.email || null).lastInsertRowid);
    db.exec('COMMIT');
    logTenantEvent(tenant.id, 'booking:created', { id, kind, complimentary, free: freeOnline });
    const b = getBooking(id);
    teamMail(b, complimentary ? 'New complimentary booking to approve' : freeOnline ? 'New free online session to confirm' : 'New booking (waiting for payment)');
    return tenantView(b);
  } catch (e) { try { db.exec('ROLLBACK'); } catch { /* already rolled back */ } throw e; }
}

const ownBooking = (tenantId, id) => { const b = pdb().prepare('SELECT * FROM service_bookings WHERE id=? AND tenant_id=?').get(Number(id), tenantId); if (!b) throw notFound('Booking not found'); return b; };
export function getBooking(id) { const b = pdb().prepare('SELECT * FROM service_bookings WHERE id=?').get(Number(id)); if (!b) throw notFound('Booking not found'); return b; }

const proofDir = (tenantId) => path.join(DATA_DIR, 'booking-proofs', String(Number(tenantId)));
/** The client sends the payment screenshot (or PDF) and the transaction ID; the booking goes to the team for checking. */
export async function sendProof(tenant, user, id, file, body) {
  sweep();
  const b = ownBooking(tenant.id, id);
  if (b.status !== 'held') throw bad(b.status === 'review' ? 'Your proof is being checked already' : 'This booking is no longer waiting for payment');
  const ref = line1(body?.reference, 80);
  if (ref.length < 4) throw bad('Enter the transaction ID (or reference) from your payment');
  const method = inv.PAY_METHODS.includes(body?.method) ? body.method : 'Bank transfer';
  if (!file?.buffer?.length) throw bad('Attach the screenshot of your payment');
  if (file.buffer.length > PROOF_MAX_BYTES) throw bad('The file is over 5 MB. Choose a smaller photo or PDF.');
  const type = sniffProof(file.buffer);
  if (!type) throw bad('Upload a photo (PNG, JPG, WEBP) or a PDF of your payment receipt');
  const dup = pdb().prepare("SELECT 1 FROM service_bookings WHERE lower(proof_reference)=lower(?) AND id<>? AND status IN ('review','confirmed','done')").get(ref, b.id);
  if (dup) throw bad('This transaction ID was already used for another booking. Check the number.');
  const shown = String(file.originalname || `payment${type.ext}`).replace(/[\\/\r\n"<>:*?|]/g, '_').slice(0, 80);
  let name;
  if (storageEnabled()) name = (await putFile(file.buffer, { module: 'billing', filename: shown, mime: type.mime, tenantId: tenant.id })).ref;
  else {
    const dir = proofDir(tenant.id); fs.mkdirSync(dir, { recursive: true });
    name = `${crypto.randomBytes(16).toString('hex')}${type.ext}`;
    fs.writeFileSync(path.join(dir, name), file.buffer, { mode: 0o600 });
  }
  if (isStoredRef(b.proof_file)) await removeRef(b.proof_file, { tenantId: tenant.id }).catch(() => {});
  else if (b.proof_file) fs.rmSync(path.join(proofDir(tenant.id), path.basename(b.proof_file)), { force: true });
  pdb().prepare("UPDATE service_bookings SET status='review', proof_file=?, proof_name=?, proof_type=?, proof_reference=?, proof_method=?, proof_at=datetime('now'), decision_note=NULL, updated_at=datetime('now') WHERE id=?")
    .run(name, shown, type.mime, ref, method, b.id);
  logTenantEvent(tenant.id, 'booking:proof', { id: b.id, by: user?.email || null });
  const out = getBooking(b.id);
  teamMail(out, 'Payment proof to check');
  return tenantView(out);
}
/** Stream the proof to the workspace that sent it or (tenantId null) to the console. */
export async function proofFile(res, id, tenantId = null) {
  const b = tenantId == null ? getBooking(id) : ownBooking(tenantId, id);
  if (!b.proof_file) throw notFound('No file was uploaded for this booking');
  const stored = isStoredRef(b.proof_file);
  const file = stored ? null : path.join(proofDir(b.tenant_id), path.basename(b.proof_file));
  if (!stored && !fs.existsSync(file)) throw notFound('The file is no longer available');
  let body = null;
  if (stored) { try { body = await getStream(b.proof_file, { tenantId: b.tenant_id }); } catch { throw notFound('The file is no longer available'); } }
  res.setHeader('Content-Type', b.proof_type || 'application/octet-stream');
  res.setHeader('Content-Disposition', `inline; filename="${String(b.proof_name || 'proof').replace(/[^\w.\- ]/g, '_')}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'"); res.setHeader('Cache-Control', 'private, no-store');
  (body || fs.createReadStream(file)).pipe(res);
}

/** The client cancels a booking that is not paid yet (its invoice is cancelled and the time freed). */
export function cancelByClient(tenant, user, id) {
  const b = ownBooking(tenant.id, id);
  if (!['held', 'review'].includes(b.status)) throw bad(b.status === 'confirmed' ? 'This booking is confirmed. To cancel it, raise a ticket in Help & Support.' : 'This booking is already closed');
  if (b.status === 'review' && !isFree(b)) throw bad('Your payment is being checked. To cancel, raise a ticket in Help & Support.');
  close(b, 'cancelled', `Cancelled by ${user?.email || 'the client'}`);
  return tenantView(getBooking(b.id));
}

/** Move a confirmed booking once, free, when it is far enough ahead. */
export function reschedule(tenant, user, id, startsAt, { nowMs = Date.now() } = {}) {
  const s = settings();
  const b = ownBooking(tenant.id, id);
  if (!['held', 'review', 'confirmed'].includes(b.status)) throw bad('This booking is closed');
  if (b.status === 'confirmed') {
    if (b.reschedules >= 1) throw bad('This booking was moved once already. To move it again, raise a ticket in Help & Support.');
    if (Date.parse(b.starts_at) - nowMs < s.reschedule_hours * 3600e3) throw bad(`A booking can be moved up to ${s.reschedule_hours} hours before it starts. Raise a ticket in Help & Support.`);
  }
  const slot = checkSlot(b.kind, startsAt, s, b.id, nowMs);
  pdb().prepare("UPDATE service_bookings SET starts_at=?, ends_at=?, block_start=?, block_end=?, reschedules=reschedules+?, reminded_24=0, reminded_1=0, updated_at=datetime('now') WHERE id=?")
    .run(iso(slot.start), iso(slot.end), iso(slot.block[0]), iso(slot.block[1]), b.status === 'confirmed' ? 1 : 0, b.id);
  logTenantEvent(tenant.id, 'booking:moved', { id: b.id, by: user?.email || null });
  const out = getBooking(b.id);
  teamMail(out, 'Booking moved by the client');
  if (out.status === 'confirmed') void notifyClient(out, 'moved');
  return tenantView(out);
}

// ---------------------------------------------------------------- console: queue, approve, reject, done
export function approve(id, body, actor, { nowMs = Date.now() } = {}) {
  sweep(nowMs);
  const b = getBooking(id);
  if (b.status !== 'review' && !(b.status === 'held' && body?.without_proof)) throw bad(b.status === 'held' ? 'No payment proof yet. Tick "Paid without proof" if you received the money another way.' : 'This booking is not waiting for approval');
  const link = line1(body?.meeting_link ?? settings().meeting_link, 300);
  if (link && !/^https:\/\//i.test(link)) throw bad('The meeting link must start with https://');
  if (b.kind === 'online' && !link) throw bad('Add the meeting link (Google Meet, Zoom or Teams) for the online session');
  const trainer = line1(body?.trainer, 120);
  if (b.invoice_id) {
    const i = inv.getInvoice(b.invoice_id);
    if (i.status === 'void') throw bad('The invoice for this booking was cancelled. Ask the client to book again.');
    if (i.status !== 'paid') inv.setPaid(i.id, b.complimentary ? { method: 'Other', reference: 'Complimentary', date: msToWall(nowMs, 'Asia/Karachi').slice(0, 10) } : { method: b.proof_method || 'Bank transfer', reference: b.proof_reference || line1(body?.reference, 80) || null, date: msToWall(nowMs, 'Asia/Karachi').slice(0, 10) }, actor);
  }
  pdb().prepare("UPDATE service_bookings SET status='confirmed', hold_until=NULL, meeting_link=?, trainer=?, decision_note=?, decided_by=?, decided_at=datetime('now'), updated_at=datetime('now') WHERE id=?")
    .run(link || null, trainer || null, line1(body?.note, 300) || null, actor || null, b.id);
  if (b.complimentary) pdb().prepare("UPDATE tenants SET free_onsite_used_at=COALESCE(free_onsite_used_at, datetime('now')) WHERE id=?").run(b.tenant_id);
  logTenantEvent(b.tenant_id, 'booking:confirmed', { id: b.id, by: actor || null });
  return notifyClient(getBooking(b.id), 'confirmed').then((sent) => ({ ...consoleView(getBooking(b.id)), sent }));
}
export function reject(id, body, actor, { nowMs = Date.now() } = {}) {
  const b = getBooking(id);
  if (b.status !== 'review') throw bad('Only a booking being checked can be sent back');
  if (isFree(b)) throw bad('There is no payment to send back on a free booking. Confirm it, or cancel it with a reason.');
  const why = line1(body?.reason, 300);
  if (!why) throw bad('Say what is wrong with the proof, so the client can fix it');
  const hours = settings().reject_hold_hours;
  pdb().prepare("UPDATE service_bookings SET status='held', hold_until=?, decision_note=?, decided_by=?, decided_at=datetime('now'), updated_at=datetime('now') WHERE id=?")
    .run(iso(nowMs + hours * 3600e3), why, actor || null, b.id);
  logTenantEvent(b.tenant_id, 'booking:proof-rejected', { id: b.id, by: actor || null });
  return notifyClient(getBooking(b.id), 'rejected').then((sent) => ({ ...consoleView(getBooking(b.id)), sent }));
}
export function cancelByTeam(id, reason, actor) {
  const b = getBooking(id);
  if (!LIVE.includes(b.status)) throw bad('This booking is already closed');
  const why = line1(reason, 300);
  if (!why) throw bad('Say why the booking is cancelled');
  const paid = b.invoice_id && inv.getInvoice(b.invoice_id).status === 'paid';
  close(b, 'cancelled', why, actor, { keepInvoice: paid });
  void notifyClient(getBooking(b.id), 'cancelled');
  return consoleView(getBooking(b.id));
}
/** Mark a confirmed session done; the client is asked "How did we do?". */
export function markDone(id, actor) {
  const b = getBooking(id);
  if (b.status !== 'confirmed') throw bad('Only a confirmed booking can be marked done');
  pdb().prepare("UPDATE service_bookings SET status='done', updated_at=datetime('now') WHERE id=?").run(b.id);
  try { inv.requestFeedback(b.tenant_id, { service: b.kind === 'onsite' ? 'onsite_training' : 'online_training', title: `${KINDS[b.kind]} on ${msToWall(Date.parse(b.starts_at), b.timezone).slice(0, 10)}`, invoice_id: b.invoice_id }, actor); } catch { /* feedback is a courtesy */ }
  return consoleView(getBooking(b.id));
}
function close(b, status, why, actor = null, { keepInvoice = false } = {}) {
  pdb().prepare("UPDATE service_bookings SET status=?, hold_until=NULL, decision_note=?, decided_by=COALESCE(?,decided_by), decided_at=datetime('now'), updated_at=datetime('now') WHERE id=?").run(status, why, actor, b.id);
  if (b.invoice_id && !keepInvoice) { try { const i = inv.getInvoice(b.invoice_id); if (i.status === 'unpaid') inv.voidInvoice(i.id, why, actor || 'bookings'); } catch { /* invoice already gone */ } }
  logTenantEvent(b.tenant_id, `booking:${status}`, { id: b.id });
}

/**
 * While online sessions are free, an online booking still waiting for payment (made before they became free) needs no payment any more:
 * its unpaid invoice is cancelled and it goes to the team to confirm, like a new free booking.
 */
function freeWaitingOnline() {
  if (!settings().online_free) return 0;
  const rows = pdb().prepare("SELECT * FROM service_bookings WHERE kind='online' AND status='held'").all();
  for (const b of rows) {
    if (b.invoice_id) { try { const i = inv.getInvoice(b.invoice_id); if (i.status === 'unpaid') inv.voidInvoice(i.id, 'Online sessions are now free', 'bookings'); else continue; } catch { /* invoice already gone */ } }
    pdb().prepare("UPDATE service_bookings SET status='review', price=0, invoice_id=NULL, hold_until=NULL, decision_note=NULL, updated_at=datetime('now') WHERE id=?").run(b.id);
    logTenantEvent(b.tenant_id, 'booking:made-free', { id: b.id });
  }
  return rows.length;
}

/** Lapse holds whose time is up (no proof sent): the invoice is cancelled and the slot freed. Called on every read, and by the timer. */
export function sweep(nowMs = Date.now()) {
  freeWaitingOnline();
  const due = pdb().prepare("SELECT * FROM service_bookings WHERE status='held' AND hold_until IS NOT NULL AND hold_until<?").all(iso(nowMs));
  for (const b of due) close(b, 'expired', 'No payment proof within the hold time, so the slot was released');
  return due.length;
}

// ---------------------------------------------------------------- views
const tenantView = (b) => {
  const i = b.invoice_id ? (() => { try { return inv.getInvoice(b.invoice_id); } catch { return null; } })() : null;
  return { id: b.id, kind: b.kind, kind_label: KINDS[b.kind], topic: b.topic, topic_label: TOPICS[b.topic] || b.topic, city: b.city, starts_at: b.starts_at, ends_at: b.ends_at, timezone: b.timezone,
    when: whenText(Date.parse(b.starts_at), b.timezone), price: b.price, currency: b.currency, complimentary: !!b.complimentary, free: isFree(b), status: b.status,
    status_label: b.status === 'review' && isFree(b) ? 'Being confirmed' : STATUS[b.status],
    hold_until: b.hold_until, proof_name: b.proof_name, proof_reference: b.proof_reference, decision_note: b.decision_note, meeting_link: b.status === 'confirmed' ? b.meeting_link : null,
    trainer: b.trainer, can_move: b.status === 'confirmed' ? b.reschedules < 1 : ['held', 'review'].includes(b.status), notes: b.notes,
    invoice: i ? { id: i.id, number: i.number, status: i.status, total: i.total } : null, created_at: b.created_at,
    google_calendar: b.status === 'confirmed' ? googleCalendarLink(b) : null };
};
export function tenantBookings(tenantId) {
  return pdb().prepare('SELECT * FROM service_bookings WHERE tenant_id=? ORDER BY CASE WHEN status IN (\'held\',\'review\',\'confirmed\') THEN 0 ELSE 1 END, starts_at DESC LIMIT 100').all(tenantId).map(tenantView);
}
export const ownBookingView = (tenantId, id) => tenantView(ownBooking(tenantId, id));
const consoleView = (b, names = null) => {
  const t = names ? names.get(b.tenant_id) : getTenant(b.tenant_id);
  return { ...tenantView(b), tenant_id: b.tenant_id, workspace: t?.name || `#${b.tenant_id}`, slug: t?.slug || '', plan: t?.plan || '', contact_name: b.contact_name, contact_email: b.contact_email, contact_phone: b.contact_phone,
    proof_method: b.proof_method, proof_at: b.proof_at, has_proof: !!b.proof_file, decided_by: b.decided_by, decided_at: b.decided_at, reschedules: b.reschedules, meeting_link: b.meeting_link,
    notified: jparse(b.notified, null), whatsapp_link: waLink(b),
    // wall-clock times in the team's time zone, for the console week calendar
    wall_start: msToWall(Date.parse(b.starts_at), b.timezone).slice(0, 16), wall_end: msToWall(Date.parse(b.ends_at), b.timezone).slice(0, 16),
    wall_block_start: msToWall(Date.parse(b.block_start), b.timezone).slice(0, 16), wall_block_end: msToWall(Date.parse(b.block_end), b.timezone).slice(0, 16) };
};
/** Console page: bookings to approve, the upcoming calendar, settings and the workspaces' cities. */
export function consoleOverview({ nowMs = Date.now() } = {}) {
  sweep(nowMs);
  const names = new Map(pdb().prepare('SELECT * FROM tenants').all().map((t) => [t.id, t]));
  const rows = pdb().prepare(`SELECT * FROM service_bookings WHERE status IN ('held','review','confirmed') OR starts_at>=? ORDER BY starts_at LIMIT 500`).all(iso(nowMs - 30 * 864e5)).map((b) => consoleView(b, names));
  const past = pdb().prepare(`SELECT * FROM service_bookings WHERE status NOT IN ('held','review','confirmed') AND starts_at<? ORDER BY starts_at DESC LIMIT 100`).all(iso(nowMs - 30 * 864e5)).map((b) => consoleView(b, names));
  const workspaces = [...names.values()].filter((t) => !t.is_legacy).map((t) => ({ id: t.id, name: t.name, slug: t.slug, plan: t.plan, service_city: t.service_city || '', free_onsite_used_at: t.free_onsite_used_at || null,
    free_onsite_note: t.free_onsite_note || '', pro: proTier(t), free_left: freeOnsiteLeft(t) })).sort((a, b) => a.name.localeCompare(b.name));
  return { currency: CURRENCY, bookings: [...rows, ...past], queue: rows.filter((b) => b.status === 'review').length, settings: settings(), kinds: KINDS, topics: TOPICS, statuses: STATUS, methods: inv.PAY_METHODS, workspaces,
    whatsapp_ready: !!(platformSetting('botlinkd_appkey') && platformSetting('botlinkd_authkey') && settings().whatsapp_template) };
}
/**
 * The same page for console users without billing access (Onboarding & Support Manager): who, what, when and where stay, so
 * they can plan and deliver sessions; prices, invoice totals, payment proof and the price settings are taken out.
 */
export function withoutMoney(o) {
  const strip = ({ price, currency, invoice, proof_name, proof_reference, proof_method, proof_at, has_proof, ...b }) => b;
  const { online_price, cities, ...settings } = o.settings || {};
  return { ...o, money_hidden: true, currency: null, methods: [], bookings: (o.bookings || []).map(strip), settings: { ...settings, cities: Object.fromEntries(Object.keys(cities || {}).map((c) => [c, null])) },
    workspaces: (o.workspaces || []).map(({ free_onsite_used_at, free_onsite_note, pro, free_left, ...w }) => w) };
}
export const bookingWithoutMoney = (b) => withoutMoney({ bookings: [b] }).bookings[0];

/** Console: set a workspace's city for onsite prices, and whether its complimentary visit was used. */
export function setWorkspace(tenantId, body) {
  const t = getTenant(Number(tenantId));
  if (!t || t.is_legacy) throw notFound('Workspace not found');
  if ('service_city' in (body || {})) pdb().prepare('UPDATE tenants SET service_city=? WHERE id=?').run(line1(body.service_city, 40) || null, t.id);
  if ('free_onsite_used' in (body || {})) {
    if (body.free_onsite_used) pdb().prepare("UPDATE tenants SET free_onsite_used_at=COALESCE(free_onsite_used_at, datetime('now')), free_onsite_note=? WHERE id=?").run(line1(body.free_onsite_note, 200) || null, t.id);
    else pdb().prepare('UPDATE tenants SET free_onsite_used_at=NULL, free_onsite_note=NULL WHERE id=?').run(t.id);
  }
  return getTenant(t.id);
}

// ---------------------------------------------------------------- calendar files and links
const icsStamp = (iso) => String(iso).replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const icsText = (v) => String(v ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const eventTitle = (b) => `Agentify ${KINDS[b.kind].toLowerCase()}: ${TOPICS[b.topic] || b.topic}`;
const eventDetails = (b) => [b.kind === 'online' && b.meeting_link ? `Join: ${b.meeting_link}` : null, b.trainer ? `Trainer: ${b.trainer}` : null, b.notes ? `Notes: ${b.notes}` : null, 'Booked with Agentify ERP (Book training).'].filter(Boolean).join('\n');
const eventPlace = (b) => (b.kind === 'online' ? b.meeting_link || 'Online' : `Your office${b.city ? `, ${b.city}` : ''}`);
/** An .ics file for one booking (opens in Google Calendar, Outlook, Apple Calendar). `team` adds the workspace name for the team's own calendar. */
export function icsFor(b, { team = false } = {}) {
  const t = team ? getTenant(b.tenant_id) : null;
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Agentify ERP//Bookings//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'BEGIN:VEVENT',
    `UID:booking-${b.id}@agentifyerp.co`, `DTSTAMP:${icsStamp(new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'))}`, `DTSTART:${icsStamp(b.starts_at)}`, `DTEND:${icsStamp(b.ends_at)}`,
    `SUMMARY:${icsText(team ? `${t?.name || ''}: ${KINDS[b.kind]}${b.city ? ` (${b.city})` : ''}` : eventTitle(b))}`, `DESCRIPTION:${icsText(team ? `${eventDetails(b)}\nContact: ${b.contact_name || ''} +${b.contact_phone || ''} ${b.contact_email || ''}` : eventDetails(b))}`,
    `LOCATION:${icsText(eventPlace(b))}`, `STATUS:${b.status === 'cancelled' ? 'CANCELLED' : 'CONFIRMED'}`, `SEQUENCE:${b.reschedules || 0}`,
    'BEGIN:VALARM', 'TRIGGER:-PT1H', 'ACTION:DISPLAY', `DESCRIPTION:${icsText(eventTitle(b))}`, 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'];
  return `${lines.join('\r\n')}\r\n`;
}
/** "Add to Google Calendar" link for a confirmed booking. */
export function googleCalendarLink(b) {
  const q = new URLSearchParams({ action: 'TEMPLATE', text: eventTitle(b), dates: `${icsStamp(b.starts_at)}/${icsStamp(b.ends_at)}`, details: eventDetails(b), location: eventPlace(b) });
  return `https://calendar.google.com/calendar/render?${q.toString()}`;
}
export function sendIcs(res, b, opts) {
  res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="agentify-booking-${b.id}.ics"`);
  res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Cache-Control', 'private, no-store');
  res.send(icsFor(b, opts));
}
export const ownBookingRow = (tenantId, id) => ownBooking(tenantId, id);

// ---------------------------------------------------------------- messages
const fmtMoney = (n, c) => `${c} ${Number(n || 0).toLocaleString('en-US')}`;
function waText(b, what) {
  const t = getTenant(b.tenant_id);
  const when = whenText(Date.parse(b.starts_at), b.timezone);
  const head = `Agentify ERP: ${KINDS[b.kind].toLowerCase()} for ${t?.name || 'your workspace'}`;
  if (what === 'confirmed') return `${head} is CONFIRMED for ${when} (Pakistan time).${b.kind === 'online' && b.meeting_link ? ` Join: ${b.meeting_link}` : b.city ? ` Our team will come to your office in ${b.city}.` : ''}${b.trainer ? ` Trainer: ${b.trainer}.` : ''}${isFree(b) ? '' : ' Your invoice is marked paid.'} Reply here if anything changes.`;
  if (what === 'rejected') return `${head} on ${when}: we could not confirm your payment (${b.decision_note}). Please upload a clear screenshot and the transaction ID in Agentify under Help > Book training. We are keeping your time for a few more hours.`;
  if (what === 'moved') return `${head} has moved to ${when} (Pakistan time).${b.kind === 'online' && b.meeting_link ? ` Join: ${b.meeting_link}` : ''}`;
  if (what === 'reminder') return `Reminder: ${head} is on ${when} (Pakistan time).${b.kind === 'online' && b.meeting_link ? ` Join: ${b.meeting_link}` : ''}`;
  if (what === 'cancelled') return `${head} on ${when} was cancelled: ${b.decision_note}.`;
  return head;
}
/** wa.me link the support manager can press to send the confirmation from the team's own WhatsApp (when no template is set up). */
export const waLink = (b) => (b.contact_phone && b.status !== 'held' ? `https://wa.me/${b.contact_phone}?text=${encodeURIComponent(waText(b, b.status === 'confirmed' ? 'confirmed' : b.status === 'cancelled' ? 'cancelled' : 'other'))}` : null);

async function sendWhatsapp(b, what) {
  const s = settings();
  const appkey = platformSetting('botlinkd_appkey'), authkey = platformSetting('botlinkd_authkey');
  if (!appkey || !authkey || !s.whatsapp_template || !b.contact_phone) return { ok: false, reason: !s.whatsapp_template ? 'no_template' : 'not_connected' };
  const t = getTenant(b.tenant_id);
  const when = whenText(Date.parse(b.starts_at), b.timezone);
  // template values, in order: name, workspace, service, date and time, status sentence
  const status = { confirmed: `confirmed${b.kind === 'online' && b.meeting_link ? `. Join: ${b.meeting_link}` : ''}`, rejected: `waiting: ${b.decision_note}`, moved: 'moved to the new time', reminder: 'coming up', cancelled: `cancelled: ${b.decision_note}` }[what] || what;
  try {
    await whatsappProvider().sendTemplate({ appkey, authkey, to: b.contact_phone, template: s.whatsapp_template, language: s.whatsapp_language || 'en', params: [b.contact_name || 'there', t?.name || '', KINDS[b.kind], when, status] });
    return { ok: true };
  } catch (e) { const err = e.kind ? e : classifyError(e.message, e.status); return { ok: false, reason: err.kind || 'error', message: err.message }; }
}
async function sendEmail(b, what) {
  const t = getTenant(b.tenant_id);
  const when = whenText(Date.parse(b.starts_at), b.timezone);
  const i = b.invoice_id ? (() => { try { return inv.getInvoice(b.invoice_id); } catch { return null; } })() : null;
  const subjects = { confirmed: `Confirmed: ${KINDS[b.kind].toLowerCase()} on ${when}`, rejected: 'We could not confirm your payment yet', moved: `Moved: ${KINDS[b.kind].toLowerCase()} now on ${when}`, reminder: `Reminder: ${KINDS[b.kind].toLowerCase()} on ${when}`, cancelled: `Cancelled: ${KINDS[b.kind].toLowerCase()} on ${when}` };
  const lines = [
    `Hello ${b.contact_name || ''},`.replace(' ,', ','),
    waText(b, what).replace(/^Agentify ERP: /, 'Your '),
    `Service: ${KINDS[b.kind]}${b.city ? `, ${b.city}` : ''} (${TOPICS[b.topic] || b.topic})`,
    `When: ${when} (${b.timezone})`,
    ...(i ? [`Invoice: ${i.number}, ${b.complimentary ? 'complimentary' : fmtMoney(i.total, i.currency)}, ${i.status === 'paid' ? 'paid' : i.status}`] : []),
    ...(['confirmed', 'moved'].includes(what) ? [`Add it to your calendar: ${googleCalendarLink(b)} (or download the calendar file from your booking)`] : []),
  ];
  const url = t ? `${workspaceUrl(t)}/book-training` : null;
  const mail = layout({ heading: subjects[what] || 'Your booking', lines, button: url ? { label: 'Open your booking', url } : undefined, brand: 'platform' });
  try { await sendMail({ to: b.contact_email, subject: subjects[what] || 'Your booking with Agentify', ...mail, type: 'billing', workspaceId: b.tenant_id }); return { ok: true }; }
  catch (e) { return { ok: false, message: String(e.message || e).slice(0, 200) }; }
}
/** Email + WhatsApp to the client; the outcome is kept on the booking so the console shows what reached them. */
export async function notifyClient(b, what) {
  const [email, whatsapp] = await Promise.all([sendEmail(b, what), sendWhatsapp(b, what)]);
  const sent = { what, email, whatsapp, at: new Date().toISOString() };
  pdb().prepare('UPDATE service_bookings SET notified=? WHERE id=?').run(JSON.stringify(sent), b.id);
  return sent;
}
function teamMail(b, subject) {
  const to = settings().team_email || inv.profile().email || process.env.BILLING_OPERATOR_EMAIL || process.env.PLATFORM_SUPPORT_EMAIL;
  if (!to) return;
  const t = getTenant(b.tenant_id);
  const mail = layout({ heading: subject, brand: 'platform', lines: [`${t?.name || `#${b.tenant_id}`}: ${KINDS[b.kind]}${b.city ? ` (${b.city})` : ''}, ${TOPICS[b.topic] || b.topic}`, `When: ${whenText(Date.parse(b.starts_at), b.timezone)}`,
    `Contact: ${b.contact_name || ''} ${b.contact_email || ''} +${b.contact_phone || ''}`, b.complimentary ? 'Complimentary first onsite visit' : isFree(b) ? 'Free online session: nothing to pay. Add the meeting link and confirm.' : `Price: ${fmtMoney(b.price, b.currency)}`, isFree(b) ? 'Confirm in Console > Billing > Bookings.' : 'Approve or send back in Console > Billing > Bookings.'] });
  sendMail({ to, subject: `${subject}: ${t?.name || ''}`, ...mail, type: 'billing' }).catch(() => {});
}

/** Timer: lapse holds, remind 24 hours and 1 hour before, and close sessions that ended a day ago (asking for feedback). */
export async function tick(nowMs = Date.now()) {
  sweep(nowMs);
  const rows = pdb().prepare("SELECT * FROM service_bookings WHERE status='confirmed'").all();
  for (const b of rows) {
    const left = Date.parse(b.starts_at) - nowMs;
    if (!b.reminded_24 && left > 2 * 3600e3 && left <= 24 * 3600e3) { pdb().prepare('UPDATE service_bookings SET reminded_24=1 WHERE id=?').run(b.id); await notifyClient(b, 'reminder').catch(() => {}); }
    else if (!b.reminded_1 && left > 0 && left <= 3600e3) { pdb().prepare('UPDATE service_bookings SET reminded_1=1, reminded_24=1 WHERE id=?').run(b.id); await notifyClient(b, 'reminder').catch(() => {}); }
    else if (Date.parse(b.ends_at) < nowMs - 864e5) markDone(b.id, 'bookings');
  }
}
