// Partner certificates: a printable Agentify Partner Network membership certificate (PDF) and shareable badges (SVG, saved as PNG by the
// browser) for paid workspaces. Each certificate has an unguessable verification code; the QR code and the badges point to a public
// page that says whether it is genuine and still in force. Validity follows the subscription: a certificate is "in force" only
// while the workspace is on a paid plan that is not locked, so there is nothing to switch off when a plan lapses. The platform team
// can also withdraw a certificate. This is a commercial recognition, never a government licence; the wording says so.
import crypto from 'node:crypto';
import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import { platformDb, getTenant } from '../platform.js';
import { billingState, PLANS } from './plans.js';
import { tierForPlan, tierInfo, PARTNER_TIERS, HOME_CURRENCY } from '../../../shared/partnerTiers.js';
import { bad, notFound } from '../util.js';

const pdb = () => platformDb();
const TEAL = '#0e7c6b', TEAL_DARK = '#0a5c50', TEAL_SOFT = '#e6f4f1', INK = '#0f1b33', GREY = '#667085';
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no 0/O/1/I/L: easy to read out loud and to type
export const BADGE_KINDS = {
  square: { label: 'Social post (square)', w: 1080, h: 1080 },
  story: { label: 'Story / status (portrait)', w: 1080, h: 1920 },
  wide: { label: 'Cover / link share (wide)', w: 1200, h: 630 },
  seal: { label: 'Website seal (round)', w: 600, h: 600 },
};
export const BADGE_THEMES = { midnight: 'Midnight (matches the certificate)', light: 'White background' };
const SELF_SERVE_KEY = 'partner_cert_self_serve';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export function longDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
  return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : '';
}
const monthYear = (iso) => { const m = /^(\d{4})-(\d{2})/.exec(String(iso || '')); return m ? `${MONTHS[Number(m[2]) - 1]} ${m[1]}` : ''; };
const clean = (v, max) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

export const normCode = (c) => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
export const prettyCode = (c) => `${c.slice(0, 4)}-${c.slice(4)}`;
export const verifyUrl = (cert, origin) => `${String(origin).replace(/\/+$/, '')}/verify/partner/${cert.code}`;
const shortUrl = (cert, origin) => verifyUrl(cert, origin).replace(/^https?:\/\//, '');

// ---------------------------------------------------------------- settings
export const selfServeEnabled = () => pdb().prepare('SELECT value FROM platform_settings WHERE key=?').get(SELF_SERVE_KEY)?.value !== '0';
export function setSelfServe(on, actor) {
  pdb().prepare("INSERT INTO platform_settings(key,value,updated_by,updated_at) VALUES(?,?,?,datetime('now')) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_by=excluded.updated_by, updated_at=excluded.updated_at")
    .run(SELF_SERVE_KEY, on ? '1' : '0', actor || null);
  return !!on;
}

// ---------------------------------------------------------------- who may hold one
/**
 * Whether a workspace is a paying customer right now. Trials, free websites, the platform owner's own workspace, suspended and
 * ended subscriptions do not qualify. A card that failed but is still inside its grace period, and a cancelled plan that is
 * paid up to its end date, still count.
 */
export function standing(tenant) {
  if (!tenant) return { ok: false, reason: 'missing', message: 'Workspace not found.' };
  if (tenant.is_legacy) return { ok: false, reason: 'owner', message: 'This is the platform owner workspace.' };
  const st = billingState(tenant);
  if (st.free_site) return { ok: false, reason: 'free_site', message: 'Certificates are for paid workspaces. Free websites do not qualify.' };
  if (st.status === 'trialing' || st.status === 'pending') return { ok: false, reason: 'not_paid', message: 'Available once your first payment is confirmed.' };
  if (['active', 'past_due', 'canceled'].includes(st.status) && !st.locked) return { ok: true, reason: 'paid', message: '' };
  return { ok: false, reason: 'lapsed', message: 'The subscription has ended or is on hold. Renew to bring the certificate back into force.' };
}

// ---------------------------------------------------------------- tier
/** The partner tier a workspace holds right now (from the plan it pays for), or null when it has none or does not qualify. */
export function tierOf(tenant) {
  if (!tenant || !standing(tenant).ok) return null;
  return tierForPlan(tenant.plan, PLANS[tenant.plan] || null);
}
/** Tier id for a certificate: the `tier` it carries when built from public data, else the holder's current tier. */
const certTier = (cert) => ('tier' in cert ? cert.tier?.id || null : tierOf(getTenant(cert.tenant_id)));
/**
 * The next tier up for a paying workspace and the cheapest plan on sale that reaches it (for an upgrade hint on the Billing page),
 * or null when it already holds the top tier or nothing on sale is higher.
 */
export function nextTierFor(tenant) {
  const cur = tierOf(tenant);
  if (!cur && !standing(tenant).ok) return null;
  const rank = cur ? PARTNER_TIERS[cur].rank : -1;
  const fits = (p) => !tenant.product || p.product === tenant.product || p.product === 'bundle' || tenant.product === 'bundle';
  const opts = Object.entries(PLANS).filter(([, p]) => p.visible && p.active && fits(p))
    .map(([id, p]) => ({ id, name: p.name, tier: tierForPlan(id, p), price: Number(p.price?.[HOME_CURRENCY]?.month) || 0 }))
    .filter((o) => o.tier && PARTNER_TIERS[o.tier].rank > rank)
    .sort((a, b) => PARTNER_TIERS[a.tier].rank - PARTNER_TIERS[b.tier].rank || a.price - b.price);
  return opts[0] ? { tier: tierOut(opts[0].tier), plan_id: opts[0].id, plan_name: opts[0].name } : null;
}
const tierOut = (id) => { const t = tierInfo(id); return t ? { id: t.id, label: t.label, short: t.short } : null; };

// ---------------------------------------------------------------- records
const present = (c, tenant) => c && {
  id: c.id, tenant_id: c.tenant_id, cert_no: c.cert_no, code: c.code, code_pretty: prettyCode(c.code), display_name: c.display_name, location: c.location || '',
  issued_at: c.issued_at, issued_by: c.issued_by || null, source: c.source, status: c.status, revoked_at: c.revoked_at || null, revoked_by: c.revoked_by || null, revoke_reason: c.revoke_reason || null,
  scans: c.scans || 0, last_scanned_at: c.last_scanned_at || null,
  ...(tenant ? { workspace: tenant.name, slug: tenant.slug, plan: tenant.plan, standing: standing(tenant), tier: tierOut(tierOf(tenant)) } : {}),
};
const row = (id) => pdb().prepare('SELECT * FROM partner_certificates WHERE id=?').get(Number(id));
export const getCertificate = (id) => row(id) || null;

/** The certificate currently held by a workspace (the newest one that has not been withdrawn). */
export const activeFor = (tenantId) => pdb().prepare("SELECT * FROM partner_certificates WHERE tenant_id=? AND status='issued' ORDER BY id DESC LIMIT 1").get(Number(tenantId)) || null;

function newCode() {
  for (let i = 0; i < 20; i += 1) {
    let c = ''; for (let k = 0; k < 8; k += 1) c += CODE_CHARS[crypto.randomInt(CODE_CHARS.length)];
    if (!pdb().prepare('SELECT 1 FROM partner_certificates WHERE code=?').get(c)) return c;
  }
  throw new Error('Could not make a unique code');
}

/**
 * Issue a certificate to a workspace that qualifies (one active certificate per workspace: asking again returns it).
 * `source` is 'console' (the platform team) or 'self' (the workspace claimed it).
 */
export function issueFor(tenantId, { by, source = 'console', display_name, location } = {}) {
  const tenant = getTenant(tenantId);
  if (!tenant) throw notFound('Workspace not found');
  const st = standing(tenant);
  if (!st.ok) throw bad(st.message);
  const existing = activeFor(tenant.id);
  if (existing) return present(existing, tenant);
  const name = clean(display_name, 120) || clean(tenant.name, 120);
  if (name.length < 2) throw bad('Enter the company name to print on the certificate');
  const db = pdb();
  const code = newCode();
  db.exec('BEGIN');
  try {
    const id = Number(db.prepare("INSERT INTO partner_certificates(tenant_id,code,display_name,location,issued_by,source,issued_at) VALUES(?,?,?,?,?,?,date('now'))")
      .run(tenant.id, code, name, clean(location, 120) || null, by || null, source === 'self' ? 'self' : 'console').lastInsertRowid);
    db.prepare('UPDATE partner_certificates SET cert_no=? WHERE id=?').run(`AGP-${new Date().getUTCFullYear()}-${String(id).padStart(5, '0')}`, id);
    db.exec('COMMIT');
    return present(row(id), tenant);
  } catch (e) { db.exec('ROLLBACK'); throw e; }
}

export function updateDetails(id, { display_name, location }) {
  const c = row(id); if (!c) throw notFound('Certificate not found');
  const name = display_name === undefined ? c.display_name : clean(display_name, 120);
  if (name.length < 2) throw bad('Enter the company name to print on the certificate');
  pdb().prepare('UPDATE partner_certificates SET display_name=?, location=? WHERE id=?').run(name, location === undefined ? c.location : (clean(location, 120) || null), c.id);
  return present(row(c.id), getTenant(c.tenant_id));
}

export function revoke(id, by, reason) {
  const c = row(id); if (!c) throw notFound('Certificate not found');
  if (c.status === 'revoked') return present(c, getTenant(c.tenant_id));
  const why = clean(reason, 300);
  if (why.length < 3) throw bad('Say why the certificate is being withdrawn');
  pdb().prepare("UPDATE partner_certificates SET status='revoked', revoked_at=datetime('now'), revoked_by=?, revoke_reason=? WHERE id=?").run(by || null, why, c.id);
  return present(row(c.id), getTenant(c.tenant_id));
}

export function reinstate(id) {
  const c = row(id); if (!c) throw notFound('Certificate not found');
  if (c.status !== 'revoked') return present(c, getTenant(c.tenant_id));
  if (activeFor(c.tenant_id)) throw bad('This workspace already holds another certificate that is in force');
  pdb().prepare("UPDATE partner_certificates SET status='issued', revoked_at=NULL, revoked_by=NULL, revoke_reason=NULL WHERE id=?").run(c.id);
  return present(row(c.id), getTenant(c.tenant_id));
}

/** Console list: every certificate, and the paying workspaces that do not hold one yet. */
export function overview() {
  const certs = pdb().prepare('SELECT * FROM partner_certificates ORDER BY id DESC').all();
  const tenants = pdb().prepare("SELECT id FROM tenants WHERE is_legacy=0 AND status='active' ORDER BY name").all().map((t) => getTenant(t.id));
  const held = new Set(certs.filter((c) => c.status === 'issued').map((c) => c.tenant_id));
  return {
    self_serve: selfServeEnabled(),
    certificates: certs.map((c) => present(c, getTenant(c.tenant_id))).filter((c) => c.workspace),
    waiting: tenants.filter((t) => !held.has(t.id) && standing(t).ok).map((t) => ({ id: t.id, name: t.name, slug: t.slug, plan: t.plan, tier: tierOut(tierOf(t)) })),
  };
}

/** What a workspace sees about its own certificate. */
export function tenantView(tenant, origin) {
  const st = standing(tenant);
  const c = activeFor(tenant.id);
  const cert = c ? present(c, tenant) : null;
  return {
    eligible: st.ok, reason: st.ok ? null : st.reason, message: st.message, self_serve: selfServeEnabled(),
    certificate: cert && { ...cert, verify_url: verifyUrl(c, origin), in_force: st.ok },
    tier: tierOut(tierOf(tenant)), next_tier: nextTierFor(tenant),
    kinds: Object.entries(BADGE_KINDS).map(([id, k]) => ({ id, ...k })), themes: Object.entries(BADGE_THEMES).map(([id, label]) => ({ id, label })),
  };
}

// ---------------------------------------------------------------- public check
/**
 * What the public verification page may show: the company name as certified, city or country, certificate number and the
 * month the partnership began, and the partner tier (Silver to Diamond) while it is in force. Never the plan name, price, owner, e-mail
 * or any customer data. null for an unknown code.
 */
export function publicView(code, { log = false } = {}) {
  const c = pdb().prepare('SELECT * FROM partner_certificates WHERE code=?').get(normCode(code));
  if (!c) return null;
  const tenant = getTenant(c.tenant_id);
  const st = standing(tenant);
  let state = 'valid', reason = '';
  if (!tenant || tenant.status === 'cancelled') { state = 'ended'; reason = 'This partnership has ended.'; }
  else if (c.status === 'revoked') { state = 'withdrawn'; reason = 'This certificate has been withdrawn by Agentify ERP.'; }
  else if (!st.ok) { state = 'lapsed'; reason = 'This partner does not currently have an active Agentify ERP subscription, so the certificate is not in force.'; }
  if (log) pdb().prepare("UPDATE partner_certificates SET scans=scans+1, last_scanned_at=datetime('now') WHERE id=?").run(c.id);
  const tier = state === 'valid' ? tierOut(tierOf(tenant)) : null;
  return { valid: state === 'valid', state, reason, tier, cert_no: c.cert_no, name: c.display_name, location: c.location || '', since: longDate(c.issued_at), since_month: monthYear(c.issued_at), code: c.code };
}

// ---------------------------------------------------------------- QR (drawn as vectors so it stays sharp at any size)
function qrMatrix(text) {
  const q = QRCode.create(text, { errorCorrectionLevel: 'M' });
  return { n: q.modules.size, get: (x, y) => q.modules.get(x, y) };
}
function qrPath(text, x0, y0, size) {
  const { n, get } = qrMatrix(text);
  const u = size / n;
  let d = '';
  for (let y = 0; y < n; y += 1) for (let x = 0; x < n; x += 1) if (get(x, y)) d += `M${(x0 + x * u).toFixed(2)} ${(y0 + y * u).toFixed(2)}h${(u + 0.15).toFixed(2)}v${(u + 0.15).toFixed(2)}h-${(u + 0.15).toFixed(2)}z`;
  return d;
}

// ---------------------------------------------------------------- certificate PDF
const fitText = (doc, text, font, maxSize, minSize, width) => { let s = maxSize; doc.font(font); while (s > minSize) { doc.fontSize(s); if (doc.widthOfString(text) <= width) break; s -= 1; } return s; };
const latin = (s) => String(s || '').replace(/[^ -~ -ÿ]/g, '?');

function drawHouseTile(doc, x, y, size) {
  const k = size / 32;
  doc.save().roundedRect(x, y, size, size, 7 * k).fill(TEAL).restore();
  doc.save().translate(x, y).scale(k).path('M7 24V13l9-6 9 6v11h-6v-7h-6v7z').fill('#ffffff').restore();
}

/**
 * Gold embossed-style seal for the signatory area: ribbon tails, a serrated gold rosette, a ring with
 * "AGENTIFY PARTNER NETWORK" set around it, and the teal house mark in the middle. Drawn as vectors.
 */
function drawSeal(doc, cx, cy, R) {
  const G1 = '#f3e2b3', G2 = '#d9c08f', G3 = '#b08d57', G4 = '#7d5f2e';
  // ribbon tails
  for (const dir of [-1, 1]) {
    const x0 = cx + dir * R * 0.28, x1 = cx + dir * R * 0.78, y0 = cy + R * 0.45, y1 = cy + R * 1.08;
    const rg = doc.linearGradient(x0, y0, x1, y1); rg.stop(0, G3).stop(1, G4);
    doc.save().moveTo(x0 - dir * R * 0.22, y0).lineTo(x0 + dir * R * 0.22, y0).lineTo(x1 + dir * R * 0.12, y1)
      .lineTo(x1 - dir * R * 0.08, y1 - R * 0.16).lineTo(x1 - dir * R * 0.3, y1).closePath().fill(rg).restore();
  }
  // serrated rosette edge
  const n = 40;
  doc.save().moveTo(cx + R, cy);
  for (let i = 1; i <= n * 2; i += 1) { const a = (Math.PI * i) / n, r = i % 2 ? R * 0.92 : R; doc.lineTo(cx + r * Math.cos(a), cy + r * Math.sin(a)); }
  const eg = doc.radialGradient(cx - R * 0.3, cy - R * 0.3, R * 0.1, cx, cy, R); eg.stop(0, G1).stop(0.6, G2).stop(1, G3);
  doc.closePath().fill(eg).restore();
  // raised ring and inner disc
  const rg = doc.linearGradient(cx - R, cy - R, cx + R, cy + R); rg.stop(0, G1).stop(0.5, G3).stop(1, G2);
  doc.circle(cx, cy, R * 0.84).fill(rg);
  doc.circle(cx, cy, R * 0.82).lineWidth(0.6).strokeColor(G4).stroke();
  doc.circle(cx, cy, R * 0.56).lineWidth(0.6).strokeColor(G4).stroke();
  const dg = doc.radialGradient(cx - R * 0.15, cy - R * 0.2, R * 0.05, cx, cy, R * 0.54); dg.stop(0, '#14907d').stop(1, '#0a4a41');
  doc.circle(cx, cy, R * 0.53).fill(dg);
  // ring text, one letter at a time around the circle
  const text = 'AGENTIFY PARTNER NETWORK • OFFICIAL SEAL • ';
  const rText = R * 0.645, size = R * 0.14;
  doc.font('Helvetica-Bold').fontSize(size).fillColor(G4);
  const widths = [...text].map((ch) => doc.widthOfString(ch) + size * 0.12);
  const total = widths.reduce((a, b) => a + b, 0), scale = (2 * Math.PI * rText) / total;
  let ang = -Math.PI / 2;
  [...text].forEach((ch, i) => {
    const w = widths[i] * scale, mid = ang + w / (2 * rText);
    doc.save().translate(cx + rText * Math.cos(mid), cy + rText * Math.sin(mid)).rotate((mid * 180) / Math.PI + 90)
      .text(ch, -doc.widthOfString(ch) / 2, -size * 0.36, { lineBreak: false }).restore();
    ang += w / rText;
  });
  // house mark
  const t = R * 0.5;
  doc.save().translate(cx - t / 2, cy - t / 2 - R * 0.04).scale(t / 32).path('M7 24V13l9-6 9 6v11h-6v-7h-6v7z').fill('#ffffff').restore();
}

/** Certificate header: white tile with the teal house spanning the "Agentify ERP" wordmark, a gold rule and the slogan tracked to the wordmark width. */
function drawHeader(doc, cx, GOLD, GOLD_D) {
  const SLOGAN = 'PROPERTY BUSINESS, AUTOMATED', tile = 48, gap = 14;
  doc.font('Helvetica-Bold').fontSize(26); const ww = doc.widthOfString('Agentify ERP');
  doc.font('Helvetica').fontSize(7.2); const spacing = (ww - 2 - doc.widthOfString(SLOGAN)) / (SLOGAN.length - 1);
  const lx = cx - (tile + gap + ww) / 2, tx = lx + tile + gap;
  doc.roundedRect(lx, 52, tile, tile, 7 * tile / 32).fill('#ffffff');
  doc.save().translate(lx, 52).scale(tile / 32).path('M7 24V13l9-6 9 6v11h-6v-7h-6v7z').fill(TEAL).restore();
  doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(26).text('Agentify ERP', tx, 55, { lineBreak: false });
  doc.moveTo(tx, 85).lineTo(tx + ww, 85).lineWidth(0.5).strokeColor(GOLD_D).stroke();
  doc.fillColor(GOLD).font('Helvetica').fontSize(7.2).text(SLOGAN, tx, 90, { characterSpacing: spacing, lineBreak: false });
}

/**
 * The certificate: "Midnight" design (deep teal with gold lines, white and gold type), A4 landscape, all vector so it prints sharp
 * at any size. Wording: Certificate of Membership in the Agentify Partner Network.
 */
export async function certificatePdf(cert, origin) {
  const url = verifyUrl(cert, origin);
  const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 0, info: { Title: `Agentify Partner Network - ${latin(cert.display_name)}`, Author: 'Agentify ERP', Subject: `Certificate ${cert.cert_no}` } });
  const chunks = []; doc.on('data', (c) => chunks.push(c));
  const done = new Promise((res) => doc.on('end', () => res(Buffer.concat(chunks))));
  const W = doc.page.width, H = doc.page.height, cx = W / 2;
  const GOLD = '#d9c08f', GOLD_D = '#b08d57', SOFT = '#cfe3df', MUTED = '#9dbdb7';
  const centre = (text, y, font, size, color, { width = W, spacing = 0, gap = 0 } = {}) => doc.fillColor(color).font(font).fontSize(size).text(text, (W - width) / 2, y, { width, align: 'center', characterSpacing: spacing, lineGap: gap });
  // background and frame
  const g = doc.linearGradient(0, 0, W, H); g.stop(0, '#052a26').stop(0.55, '#0a4a41').stop(1, '#063631');
  doc.rect(0, 0, W, H).fill(g);
  doc.lineWidth(1.6).strokeColor(GOLD).rect(24, 24, W - 48, H - 48).stroke();
  doc.lineWidth(0.5).strokeColor(GOLD_D).rect(31, 31, W - 62, H - 62).stroke();
  doc.save().opacity(0.035).translate(cx - 150, 150).scale(300 / 32).path('M7 24V13l9-6 9 6v11h-6v-7h-6v7z').fill('#ffffff').restore();
  // logo lockup with slogan (option C, chosen 2026-12-01)
  drawHeader(doc, cx, GOLD, GOLD_D);
  // title
  centre('CERTIFICATE OF MEMBERSHIP', 128, 'Helvetica-Bold', 27, GOLD, { spacing: 3 });
  doc.moveTo(cx - 110, 170).lineTo(cx - 8, 170).lineWidth(0.8).strokeColor(GOLD).stroke();
  doc.moveTo(cx + 8, 170).lineTo(cx + 110, 170).stroke();
  doc.save().translate(cx, 170).rotate(45).rect(-3.5, -3.5, 7, 7).fill(GOLD).restore();
  centre('Proudly presented to', 184, 'Helvetica', 12, SOFT);
  // member
  const name = latin(cert.display_name);
  const size = fitText(doc, name, 'Helvetica-Bold', 38, 18, 660);
  centre(name, 208, 'Helvetica-Bold', size, '#ffffff', { width: 700 });
  let y = doc.y + 2;
  if (cert.location) { centre(latin(cert.location).toUpperCase(), y, 'Helvetica', 9.5, GOLD, { spacing: 2 }); y = doc.y; }
  centre(`a valued member of the Agentify Partner Network, running its property business on Agentify\u00a0ERP since ${longDate(cert.issued_at)}.`, y + 16, 'Helvetica', 13, '#e6efed', { width: 540, gap: 3 });
  // partner tier ribbon (follows the plan, so a reprinted certificate shows the current tier)
  const tier = tierInfo(certTier(cert));
  if (tier) {
    const label = tier.label.toUpperCase();
    doc.font('Helvetica-Bold').fontSize(11.5);
    const pw = doc.widthOfString(label, { characterSpacing: 2.4 }) + 56, ph = 26, px = cx - pw / 2, py = Math.min(doc.y + 14, 362);
    const tg = doc.linearGradient(px, py, px + pw, py + ph); tg.stop(0, tier.light).stop(0.5, tier.mid).stop(1, tier.dark);
    doc.roundedRect(px, py, pw, ph, ph / 2).fill(tg);
    doc.roundedRect(px + 2, py + 2, pw - 4, ph - 4, ph / 2 - 2).lineWidth(0.6).strokeColor(tier.ink).strokeOpacity(0.35).stroke().strokeOpacity(1);
    doc.save().translate(px + 16, py + ph / 2).rotate(45).rect(-3, -3, 6, 6).fill(tier.ink).restore();
    doc.save().translate(px + pw - 16, py + ph / 2).rotate(45).rect(-3, -3, 6, 6).fill(tier.ink).restore();
    doc.fillColor(tier.ink).font('Helvetica-Bold').fontSize(11.5).text(label, px, py + 8, { width: pw, align: 'center', characterSpacing: 2.4, lineBreak: false });
  }
  // details (left), signature (middle), QR (right)
  const by = 404;
  const kv = (label, value, yy) => { doc.fillColor(GOLD).font('Helvetica').fontSize(7.5).text(label.toUpperCase(), 80, yy, { characterSpacing: 0.9, lineBreak: false }); doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(11).text(value, 80, yy + 11, { lineBreak: false }); };
  kv('Certificate no.', cert.cert_no, by); kv('Member since', longDate(cert.issued_at), by + 34); kv('Verification code', prettyCode(cert.code), by + 68);
  drawSeal(doc, cx, by + 16, 50);
  doc.moveTo(cx - 85, by + 78).lineTo(cx + 85, by + 78).lineWidth(0.7).strokeColor(GOLD).stroke();
  centre('Agentify ERP', by + 84, 'Helvetica-Bold', 10, '#ffffff', { width: 170 });
  centre('Authorised signatory', by + 98, 'Helvetica', 7.5, MUTED, { width: 170 });
  const qs = 82, qx = W - 80 - qs, qy = by - 4;
  doc.roundedRect(qx - 8, qy - 8, qs + 16, qs + 16, 6).fill('#ffffff');
  doc.path(qrPath(url, qx, qy, qs)).fill(INK);
  doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(8).text('Scan to verify', qx - 40, qy + qs + 13, { width: qs + 80, align: 'center' });
  doc.fillColor(MUTED).font('Helvetica').fontSize(6.8).text(shortUrl(cert, origin), qx - 70, qy + qs + 24, { width: qs + 140, align: 'center' });
  // fine print
  centre('This certificate recognises membership of the Agentify Partner Network, a commercial programme of Agentify ERP. It is not a government licence, regulatory registration or professional accreditation. '
    + 'It is in force only while the member holds an active paid Agentify ERP subscription and has not been withdrawn; check its status by scanning the QR code.', H - 58, 'Helvetica', 6.5, '#89aaa4', { width: W - 170, gap: 1 });
  doc.end();
  return done;
}

// ---------------------------------------------------------------- badges (SVG)
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
/** Split a name into at most `lines` lines of about `max` characters, breaking at spaces. */
function wrap(text, max, lines) {
  const words = String(text).split(' '); const out = []; let cur = '';
  for (const w of words) { if (cur && (cur + ' ' + w).length > max) { out.push(cur); cur = w; } else cur = cur ? `${cur} ${w}` : w; }
  if (cur) out.push(cur);
  while (out.length > lines) { const t = out.pop(); out[out.length - 1] += ` ${t}`; }
  return out;
}
const HOUSE = (x, y, s, tile = TEAL, fg = '#fff') => `<g transform="translate(${x} ${y}) scale(${s / 32})"><rect width="32" height="32" rx="7" fill="${tile}"/><path d="M7 24V13l9-6 9 6v11h-6v-7h-6v7z" fill="${fg}"/></g>`;
const FONT = "font-family=\"Helvetica, Arial, 'Segoe UI', sans-serif\"";
let metrics = null;
/** Width of Helvetica Bold text (the badges use the same type as the certificate), so the logo lockup can be centred exactly. */
const boldWidth = (text, size) => { metrics ||= new PDFDocument({ autoFirstPage: false }); return metrics.font('Helvetica-Bold').fontSize(size).widthOfString(text); };
/** House tile + "Agentify ERP" centred on cx as one unit, with the slogan centred beneath. */
function lockupSvg(cx, y, s, size, c) {
  const gap = s * 0.3, total = s + gap + boldWidth('Agentify ERP', size), x = cx - total / 2;
  return `${HOUSE(x, y, s, c.tile, c.tileFg)}<text x="${x + s + gap}" y="${y + s / 2 + size * 0.36}" font-size="${size}" font-weight="700" fill="${c.word}">Agentify ERP</text>
<text x="${cx}" y="${y + s + size * 0.75}" text-anchor="middle" font-size="${Math.round(size * 0.36)}" letter-spacing="${(size * 0.1).toFixed(1)}" fill="${c.slogan}">PROPERTY BUSINESS, AUTOMATED</text>`;
}
function palette(theme, inactive) {
  if (inactive) return { bg: '#ffffff', fg: INK, sub: GREY, accent: '#98a2b3', tile: '#98a2b3', tileFg: '#fff', word: '#667085', slogan: '#98a2b3', pill: '#f2f4f7', pillText: '#475467', ring: '#98a2b3', dark: false };
  if (theme === 'midnight') return { bg: 'url(#mid)', fg: '#ffffff', sub: '#cfe3df', accent: '#d9c08f', tile: '#ffffff', tileFg: TEAL, word: '#ffffff', slogan: '#d9c08f', pill: 'rgba(217,192,143,0.14)', pillText: '#d9c08f', ring: '#d9c08f', dark: true };
  return { bg: '#ffffff', fg: INK, sub: GREY, accent: TEAL, tile: TEAL, tileFg: '#fff', word: TEAL, slogan: GREY, pill: TEAL_SOFT, pillText: TEAL_DARK, ring: TEAL, dark: false };
}
const DEFS = (t) => `<defs><linearGradient id="mid" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#052a26"/><stop offset="0.55" stop-color="#0a4a41"/><stop offset="1" stop-color="#063631"/></linearGradient>${t
  ? `<linearGradient id="tier" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${t.light}"/><stop offset="0.5" stop-color="${t.mid}"/><stop offset="1" stop-color="${t.dark}"/></linearGradient>` : ''}</defs>`;

/**
 * One badge as a self-contained SVG, in the certificate's "Midnight" look (or white). The page turns it into a PNG in the
 * browser; `inactive` draws a grey seal for a certificate that is no longer in force.
 */
export function badgeSvg(cert, origin, kind = 'square', theme = 'midnight', { inactive = false } = {}) {
  const k = BADGE_KINDS[kind]; if (!k) throw bad('Unknown badge size');
  const { w, h } = k;
  const c = palette(theme === 'light' ? 'light' : 'midnight', inactive);
  const url = verifyUrl(cert, origin);
  const tier = inactive ? null : tierInfo(certTier(cert));
  const head = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" ${FONT} role="img" aria-label="${tier ? `${tier.label}, Agentify Partner Network` : 'Agentify Partner Network member'}: ${esc(cert.display_name)}">${DEFS(tier)}`;
  const since = `Member since ${monthYear(cert.issued_at)}`;
  // with a tier the pill is the metal tier name; without one it names the network as before
  const PILL = tier ? tier.label.toUpperCase() : 'AGENTIFY PARTNER NETWORK';
  if (tier) Object.assign(c, { pill: 'url(#tier)', pillText: tier.ink });

  if (kind === 'seal') {
    const nm = wrap(cert.display_name, 20, 2);
    return `${head}
<circle cx="300" cy="300" r="292" fill="${c.bg}" stroke="${tier ? 'url(#tier)' : c.ring}" stroke-width="${tier ? 14 : 10}"/>
<circle cx="300" cy="300" r="266" fill="none" stroke="${c.ring}" stroke-opacity="0.55" stroke-width="2.5"/>
${lockupSvg(300, 84, 58, 40, c)}
${tier ? `<rect x="150" y="222" width="300" height="44" rx="22" fill="url(#tier)"/>
<text x="300" y="252" text-anchor="middle" font-size="22" font-weight="700" letter-spacing="2.6" fill="${tier.ink}">${esc(tier.label.toUpperCase())}</text>
<text x="300" y="290" text-anchor="middle" font-size="15" font-weight="700" letter-spacing="2.4" fill="${c.accent}">AGENTIFY PARTNER NETWORK</text>`
    : `<text x="300" y="250" text-anchor="middle" font-size="23" font-weight="700" letter-spacing="3" fill="${c.accent}">${inactive ? 'MEMBERSHIP' : 'PARTNER NETWORK'}</text>
<text x="300" y="282" text-anchor="middle" font-size="23" font-weight="700" letter-spacing="3" fill="${c.accent}">${inactive ? 'NOT ACTIVE' : 'MEMBER'}</text>`}
<line x1="230" y1="306" x2="292" y2="306" stroke="${c.accent}" stroke-width="2"/><rect x="295" y="301" width="10" height="10" transform="rotate(45 300 306)" fill="${c.accent}"/><line x1="308" y1="306" x2="370" y2="306" stroke="${c.accent}" stroke-width="2"/>
${nm.map((t, i) => `<text x="300" y="${354 + i * 36}" text-anchor="middle" font-size="${t.length > 16 ? 27 : 31}" font-weight="700" fill="${c.fg}">${esc(t)}</text>`).join('\n')}
<text x="300" y="${nm.length > 1 ? 452 : 418}" text-anchor="middle" font-size="21" fill="${c.sub}">${esc(inactive ? 'Check status online' : since)}</text>
<text x="300" y="${nm.length > 1 ? 486 : 452}" text-anchor="middle" font-size="18" fill="${c.sub}">${esc(cert.cert_no)}</text>
</svg>`;
  }

  const pad = Math.round(w * 0.07);
  const portrait = h > w * 1.4, wide = w > h * 1.5;
  const cxm = w / 2;
  const frame = c.dark ? `<rect x="22" y="22" width="${w - 44}" height="${h - 44}" fill="none" stroke="#d9c08f" stroke-width="3"/><rect x="34" y="34" width="${w - 68}" height="${h - 68}" fill="none" stroke="#b08d57" stroke-width="1"/>`
    : `<rect x="0" y="0" width="${w}" height="${Math.round(h * 0.012) + 6}" fill="${TEAL}"/>`;
  let body = '';
  if (wide) {
    const nm = wrap(cert.display_name, 26, 2); const fs = nm.some((t) => t.length > 20) ? 52 : 62;
    const qs = 220, qx = w - pad - qs - 20, qy = (h - qs) / 2 - 16;
    const lx = pad + 10;
    body = `${HOUSE(lx, pad, 60, c.tile, c.tileFg)}<text x="${lx + 78}" y="${pad + 42}" font-size="36" font-weight="700" fill="${c.word}">Agentify ERP</text>
<text x="${lx}" y="${pad + 92}" font-size="15" letter-spacing="3.5" fill="${c.slogan}">PROPERTY BUSINESS, AUTOMATED</text>
<rect x="${lx}" y="${pad + 120}" width="430" height="46" rx="23" fill="${c.pill}"${c.dark && !tier ? ' stroke="#d9c08f" stroke-width="1.2"' : ''}/>
<text x="${lx + 215}" y="${pad + 151}" text-anchor="middle" font-size="20" font-weight="700" letter-spacing="2.4" fill="${c.pillText}">${PILL}</text>
${nm.map((t, i) => `<text x="${lx}" y="${pad + 250 + i * (fs + 8)}" font-size="${fs}" font-weight="700" fill="${c.fg}">${esc(t)}</text>`).join('\n')}
<text x="${lx}" y="${h - pad - 30}" font-size="25" fill="${c.sub}">${esc(since)}${cert.location ? ' · ' + esc(cert.location) : ''} · ${esc(cert.cert_no)}</text>
<rect x="${qx - 14}" y="${qy - 14}" width="${qs + 28}" height="${qs + 28}" rx="16" fill="#fff"/><path d="${qrPath(url, qx, qy, qs)}" fill="${INK}"/>
<text x="${qx + qs / 2}" y="${qy + qs + 50}" text-anchor="middle" font-size="22" font-weight="700" fill="${c.fg}">Scan to verify</text>`;
  } else {
    const nm = wrap(cert.display_name, portrait ? 18 : 22, portrait ? 4 : 3);
    const fs = portrait ? (nm.some((t) => t.length > 14) ? 76 : 90) : (nm.some((t) => t.length > 17) ? 70 : 84);
    const qs = portrait ? 330 : 240;
    const block = 168 + 140 + nm.length * (fs + 12) + 14 + 130 + qs + 102; // logo to footer line, for centring the story layout
    const top = portrait ? Math.round((h - block) / 2) + 168 : 250;
    const qy = portrait ? top + 140 + nm.length * (fs + 12) + 14 + 130 : h - pad - qs - 116;
    body = `${lockupSvg(cxm, top - 168, 80, 54, c)}
<rect x="${cxm - 290}" y="${top - 20}" width="580" height="60" rx="30" fill="${c.pill}"${c.dark && !tier ? ' stroke="#d9c08f" stroke-width="1.5"' : ''}/>
<text x="${cxm}" y="${top + 20}" text-anchor="middle" font-size="26" font-weight="700" letter-spacing="3" fill="${c.pillText}">${PILL}</text>
${nm.map((t, i) => `<text x="${cxm}" y="${top + 140 + i * (fs + 12)}" text-anchor="middle" font-size="${fs}" font-weight="700" fill="${c.fg}">${esc(t)}</text>`).join('\n')}
<text x="${cxm}" y="${top + 140 + nm.length * (fs + 12) + 14}" text-anchor="middle" font-size="31" fill="${c.sub}">${esc(since)}${cert.location ? ' · ' + esc(cert.location) : ''}</text>
<rect x="${cxm - qs / 2 - 18}" y="${qy - 18}" width="${qs + 36}" height="${qs + 36}" rx="20" fill="#fff"/><path d="${qrPath(url, cxm - qs / 2, qy, qs)}" fill="${INK}"/>
<text x="${cxm}" y="${qy + qs + 64}" text-anchor="middle" font-size="29" font-weight="700" fill="${c.fg}">Scan to verify · ${esc(cert.cert_no)}</text>
<text x="${cxm}" y="${qy + qs + 102}" text-anchor="middle" font-size="23" fill="${c.sub}">${esc(shortUrl(cert, origin))}</text>`;
  }
  return `${head}<rect width="${w}" height="${h}" fill="${c.bg}"/>
${frame}
${body}
</svg>`;
}

/** Issue date (YYYY-MM-DD) of the certificate with this code, for badges drawn from public data. */
export const sinceIso = (code) => pdb().prepare('SELECT issued_at FROM partner_certificates WHERE code=?').get(normCode(code))?.issued_at || '';
