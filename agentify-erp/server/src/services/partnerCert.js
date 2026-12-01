// Partner certificates: a printable "Registered Agentify Partner" certificate (PDF) and shareable badges (SVG, saved as PNG by the
// browser) for paid workspaces. Each certificate has an unguessable verification code; the QR code and the badges point to a public
// page that says whether it is genuine and still in force. Validity follows the subscription: a certificate is "in force" only
// while the workspace is on a paid plan that is not locked, so there is nothing to switch off when a plan lapses. The platform team
// can also withdraw a certificate. This is a commercial recognition, never a government licence; the wording says so.
import crypto from 'node:crypto';
import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import { platformDb, getTenant } from '../platform.js';
import { billingState } from './plans.js';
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
export const BADGE_THEMES = { light: 'White background', teal: 'Teal background' };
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

// ---------------------------------------------------------------- records
const present = (c, tenant) => c && {
  id: c.id, tenant_id: c.tenant_id, cert_no: c.cert_no, code: c.code, code_pretty: prettyCode(c.code), display_name: c.display_name, location: c.location || '',
  issued_at: c.issued_at, issued_by: c.issued_by || null, source: c.source, status: c.status, revoked_at: c.revoked_at || null, revoked_by: c.revoked_by || null, revoke_reason: c.revoke_reason || null,
  scans: c.scans || 0, last_scanned_at: c.last_scanned_at || null,
  ...(tenant ? { workspace: tenant.name, slug: tenant.slug, standing: standing(tenant) } : {}),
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
    waiting: tenants.filter((t) => !held.has(t.id) && standing(t).ok).map((t) => ({ id: t.id, name: t.name, slug: t.slug, plan: t.plan })),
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
    kinds: Object.entries(BADGE_KINDS).map(([id, k]) => ({ id, ...k })), themes: Object.entries(BADGE_THEMES).map(([id, label]) => ({ id, label })),
  };
}

// ---------------------------------------------------------------- public check
/**
 * What the public verification page may show: the company name as certified, city or country, certificate number and the
 * month the partnership began. Never the plan, price, owner, e-mail or any customer data. null for an unknown code.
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
  return { valid: state === 'valid', state, reason, cert_no: c.cert_no, name: c.display_name, location: c.location || '', since: longDate(c.issued_at), since_month: monthYear(c.issued_at), code: c.code };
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

export async function certificatePdf(cert, origin) {
  const url = verifyUrl(cert, origin);
  const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 0, info: { Title: `Registered Agentify Partner - ${latin(cert.display_name)}`, Author: 'Agentify ERP', Subject: `Certificate ${cert.cert_no}` } });
  const chunks = []; doc.on('data', (c) => chunks.push(c));
  const done = new Promise((res) => doc.on('end', () => res(Buffer.concat(chunks))));
  const W = doc.page.width, H = doc.page.height, cx = W / 2;
  // frame
  doc.rect(0, 0, W, H).fill('#ffffff');
  doc.lineWidth(3).strokeColor(TEAL).rect(22, 22, W - 44, H - 44).stroke();
  doc.lineWidth(0.8).strokeColor('#9fd0c7').rect(31, 31, W - 62, H - 62).stroke();
  doc.rect(22, 22, W - 44, 8).fill(TEAL);
  // brand
  // logo tile + wordmark centred together as one unit, tagline centred beneath
  doc.font('Helvetica-Bold').fontSize(24);
  const lw = 40 + 12 + doc.widthOfString('Agentify ERP'), lx = cx - lw / 2;
  drawHouseTile(doc, lx, 54, 40);
  doc.fillColor(TEAL).font('Helvetica-Bold').fontSize(24).text('Agentify ERP', lx + 52, 62, { lineBreak: false });
  doc.fillColor(GREY).font('Helvetica').fontSize(7.5).text('PROPERTY BUSINESS, AUTOMATED', 0, 102, { width: W, align: 'center', characterSpacing: 1.6 });
  // title
  doc.fillColor(INK).font('Helvetica-Bold').fontSize(30).text('CERTIFICATE OF PARTNERSHIP', 0, 128, { width: W, align: 'center', characterSpacing: 3 });
  doc.moveTo(cx - 60, 172).lineTo(cx + 60, 172).lineWidth(2).strokeColor(TEAL).stroke();
  doc.fillColor(GREY).font('Helvetica').fontSize(12).text('This is to certify that', 0, 190, { width: W, align: 'center' });
  // company
  const name = latin(cert.display_name);
  const size = fitText(doc, name, 'Helvetica-Bold', 38, 18, 640);
  doc.fillColor(TEAL_DARK).font('Helvetica-Bold').fontSize(size).text(name, (W - 680) / 2, 214, { width: 680, align: 'center', lineBreak: false });
  let y = 214 + size + 6;
  if (cert.location) { doc.fillColor(GREY).font('Helvetica').fontSize(12).text(latin(cert.location), 0, y, { width: W, align: 'center' }); y += 20; }
  y += 8;
  doc.fillColor(INK).font('Helvetica').fontSize(13).text(`is a Registered Agentify Partner: an active subscriber to the Agentify ERP platform and a member of the Agentify partner family since ${longDate(cert.issued_at)}.`,
    (W - 560) / 2, y, { width: 560, align: 'center', lineGap: 3 });
  // details (left), signature (middle), QR (right)
  const by = 396;
  const kv = (label, value, x, yy) => { doc.fillColor(GREY).font('Helvetica').fontSize(8).text(label.toUpperCase(), x, yy, { characterSpacing: 0.8, lineBreak: false }); doc.fillColor(INK).font('Helvetica-Bold').fontSize(11).text(value, x, yy + 11, { lineBreak: false }); };
  kv('Certificate no.', cert.cert_no, 70, by); kv('Date of issue', longDate(cert.issued_at), 70, by + 36); kv('Verification code', prettyCode(cert.code), 70, by + 72);
  doc.moveTo(cx - 90, by + 70).lineTo(cx + 90, by + 70).lineWidth(0.8).strokeColor(GREY).stroke();
  doc.fillColor(INK).font('Helvetica-Bold').fontSize(10).text('Agentify ERP', cx - 90, by + 76, { width: 180, align: 'center' });
  doc.fillColor(GREY).font('Helvetica').fontSize(8).text('Authorised signatory', cx - 90, by + 90, { width: 180, align: 'center' });
  // QR
  const qs = 96, qx = W - 70 - qs, qy = by - 6;
  doc.roundedRect(qx - 6, qy - 6, qs + 12, qs + 12, 6).lineWidth(0.8).strokeColor('#9fd0c7').stroke();
  doc.path(qrPath(url, qx, qy, qs)).fill(INK);
  doc.fillColor(INK).font('Helvetica-Bold').fontSize(8.5).text('Scan to verify', qx - 30, qy + qs + 10, { width: qs + 60, align: 'center' });
  doc.fillColor(GREY).font('Helvetica').fontSize(7.5).text(shortUrl(cert, origin), qx - 60, qy + qs + 22, { width: qs + 120, align: 'center' });
  // fine print
  doc.fillColor(GREY).font('Helvetica').fontSize(7).text('This certificate recognises a commercial partnership with Agentify ERP. It is not a government licence, regulatory registration or professional accreditation. '
    + 'It is in force only while the partner holds an active paid Agentify ERP subscription and has not been withdrawn; check its status at the address above.', 70, H - 62, { width: W - 140, align: 'center', lineGap: 1 });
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

/** One badge as a self-contained SVG. The page turns it into a PNG in the browser; `inactive` draws a grey seal for a lapsed certificate. */
export function badgeSvg(cert, origin, kind = 'square', theme = 'light', { inactive = false } = {}) {
  const k = BADGE_KINDS[kind]; if (!k) throw bad('Unknown badge size');
  const { w, h } = k;
  const dark = theme === 'teal' && !inactive;
  const bg = dark ? TEAL : '#ffffff', fg = dark ? '#ffffff' : INK, sub = dark ? '#cfe9e4' : GREY, accent = dark ? '#ffffff' : (inactive ? '#98a2b3' : TEAL);
  const tile = dark ? '#ffffff' : (inactive ? '#98a2b3' : TEAL), tileFg = dark ? TEAL : '#ffffff';
  const url = verifyUrl(cert, origin);
  const head = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" ${FONT} role="img" aria-label="Registered Agentify Partner: ${esc(cert.display_name)}">`;
  const since = `Partner since ${monthYear(cert.issued_at)}`;

  if (kind === 'seal') {
    const nm = wrap(cert.display_name, 20, 2);
    const ring = inactive ? '#98a2b3' : (dark ? '#ffffff' : TEAL);
    return `${head}<rect width="${w}" height="${h}" fill="${theme === 'teal' || inactive ? 'none' : 'none'}"/>
<circle cx="300" cy="300" r="292" fill="${dark ? TEAL : '#ffffff'}" stroke="${ring}" stroke-width="12"/>
<circle cx="300" cy="300" r="262" fill="none" stroke="${ring}" stroke-opacity="0.45" stroke-width="3"/>
${HOUSE(266, 74, 68, tile, tileFg)}
<text x="300" y="196" text-anchor="middle" font-size="30" font-weight="700" fill="${accent}">Agentify ERP</text>
<text x="300" y="262" text-anchor="middle" font-size="25" font-weight="700" letter-spacing="3" fill="${fg}">${inactive ? 'PARTNERSHIP' : 'REGISTERED'}</text>
<text x="300" y="296" text-anchor="middle" font-size="25" font-weight="700" letter-spacing="3" fill="${fg}">${inactive ? 'NOT ACTIVE' : 'PARTNER'}</text>
<line x1="220" y1="322" x2="380" y2="322" stroke="${accent}" stroke-width="3"/>
${nm.map((t, i) => `<text x="300" y="${368 + i * 34}" text-anchor="middle" font-size="${t.length > 16 ? 26 : 30}" font-weight="700" fill="${fg}">${esc(t)}</text>`).join('\n')}
<text x="300" y="${nm.length > 1 ? 462 : 430}" text-anchor="middle" font-size="22" fill="${sub}">${esc(inactive ? 'Check status online' : since)}</text>
<text x="300" y="${nm.length > 1 ? 500 : 468}" text-anchor="middle" font-size="19" fill="${sub}">${esc(cert.cert_no)}</text>
</svg>`;
  }

  // layouts with a QR code
  const pad = Math.round(w * 0.07);
  const portrait = h > w * 1.4, wide = w > h * 1.5;
  const cxm = w / 2;
  let body = '';
  if (wide) {
    const nm = wrap(cert.display_name, 26, 2); const fs = nm.some((t) => t.length > 20) ? 54 : 64;
    const qs = 220, qx = w - pad - qs - 20, qy = (h - qs) / 2 - 10;
    body = `${HOUSE(pad, pad, 64, tile, tileFg)}<text x="${pad + 82}" y="${pad + 44}" font-size="34" font-weight="700" fill="${accent}">Agentify ERP</text>
<rect x="${pad}" y="${pad + 110}" width="372" height="46" rx="23" fill="${dark ? 'rgba(255,255,255,0.18)' : TEAL_SOFT}"/>
<text x="${pad + 186}" y="${pad + 141}" text-anchor="middle" font-size="22" font-weight="700" letter-spacing="2.2" fill="${dark ? '#fff' : TEAL_DARK}">REGISTERED PARTNER</text>
${nm.map((t, i) => `<text x="${pad}" y="${pad + 250 + i * (fs + 8)}" font-size="${fs}" font-weight="700" fill="${fg}">${esc(t)}</text>`).join('\n')}
<text x="${pad}" y="${h - pad - 36}" font-size="26" fill="${sub}">${esc(since)}${cert.location ? ' · ' + esc(cert.location) : ''}</text>
<text x="${pad}" y="${h - pad}" font-size="22" fill="${sub}">${esc(cert.cert_no)}</text>
<rect x="${qx - 14}" y="${qy - 14}" width="${qs + 28}" height="${qs + 28}" rx="16" fill="#fff"/><path d="${qrPath(url, qx, qy, qs)}" fill="${INK}"/>
<text x="${qx + qs / 2}" y="${qy + qs + 52}" text-anchor="middle" font-size="22" font-weight="700" fill="${fg}">Scan to verify</text>`;
  } else {
    const nm = wrap(cert.display_name, portrait ? 18 : 22, portrait ? 4 : 3);
    const fs = portrait ? (nm.some((t) => t.length > 14) ? 76 : 92) : (nm.some((t) => t.length > 17) ? 72 : 88);
    const top = portrait ? 260 : 190;
    const qs = portrait ? 340 : 250, qy = h - pad - qs - (portrait ? 330 : 110);
    body = `${HOUSE(cxm - 190, top - 118, 76, tile, tileFg)}<text x="${cxm - 96}" y="${top - 62}" font-size="44" font-weight="700" fill="${accent}">Agentify ERP</text>
<rect x="${cxm - 250}" y="${top - 18}" width="500" height="58" rx="29" fill="${dark ? 'rgba(255,255,255,0.18)' : TEAL_SOFT}"/>
<text x="${cxm}" y="${top + 22}" text-anchor="middle" font-size="28" font-weight="700" letter-spacing="3" fill="${dark ? '#fff' : TEAL_DARK}">REGISTERED PARTNER</text>
${nm.map((t, i) => `<text x="${cxm}" y="${top + 150 + i * (fs + 14)}" text-anchor="middle" font-size="${fs}" font-weight="700" fill="${fg}">${esc(t)}</text>`).join('\n')}
<text x="${cxm}" y="${top + 150 + nm.length * (fs + 14) + 20}" text-anchor="middle" font-size="32" fill="${sub}">${esc(since)}${cert.location ? ' · ' + esc(cert.location) : ''}</text>
<rect x="${cxm - qs / 2 - 18}" y="${qy - 18}" width="${qs + 36}" height="${qs + 36}" rx="20" fill="#fff"/><path d="${qrPath(url, cxm - qs / 2, qy, qs)}" fill="${INK}"/>
<text x="${cxm}" y="${qy + qs + 66}" text-anchor="middle" font-size="30" font-weight="700" fill="${fg}">Scan to verify · ${esc(cert.cert_no)}</text>
<text x="${cxm}" y="${qy + qs + 106}" text-anchor="middle" font-size="24" fill="${sub}">${esc(shortUrl(cert, origin))}</text>`;
  }
  return `${head}<rect width="${w}" height="${h}" fill="${bg}"/>
${dark ? '' : `<rect x="0" y="0" width="${w}" height="${Math.round(h * 0.012) + 6}" fill="${TEAL}"/>`}
${body}
</svg>`;
}

/** Issue date (YYYY-MM-DD) of the certificate with this code, for badges drawn from public data. */
export const sinceIso = (code) => pdb().prepare('SELECT issued_at FROM partner_certificates WHERE code=?').get(normCode(code))?.issued_at || '';
