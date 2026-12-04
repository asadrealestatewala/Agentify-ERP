// One sign-in on the main address (agentifyerp.co/login), like Slack or Monday.com: the person types an email and password,
// or uses Google, and we find the workspaces that sign-in opens. One workspace: straight in. Several: a picker.
// Each workspace keeps its own branded sign-in page; this only finds the right one and hands the browser over to it.
//
// How the hand-over works: the main address proves who the person is, then issues the same one-time code that Google
// sign-in uses (oauth_login_codes, two minutes, usable once) and sends the browser to <workspace>/login?sso=<code>. The
// workspace trades the code for its own session cookie, so two-step sign-in and the workspace's own rules still apply.
//
// Account enumeration: a wrong email and a wrong password give the same answer, and take about as long. Closed (suspended
// or cancelled) workspaces are never offered and their databases are never opened here; they are only mentioned, by count,
// to someone who has already proved who they are.
import fs from 'node:fs';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { listTenants, withTenant, getTenant } from '../platform.js';
import { get, getSetting } from '../db.js';
import { loadUser } from '../rbac.js';
import { noteFailedLogin } from './loginAlerts.js';
import { signState, readState } from './oauthApps.js';
import { issueLoginCode } from './oauthFlow.js';

const LOCK_LIMIT = Number(process.env.LOGIN_LOCK_LIMIT) || 10;
const LOCK_MINUTES = 15;
const DUMMY_HASH = bcrypt.hashSync(crypto.randomBytes(16).toString('hex'), 10);
export const SIGN_IN_FAILED = 'That email and password do not match an open workspace. Check them and try again, or reset your password on your workspace\'s own sign-in page.';

const norm = (e) => String(e || '').trim().toLowerCase();
const listed = () => listTenants().filter((t) => !t.is_legacy && !t.data_deleted_at);
const isOpen = (t) => t.status === 'active';
// a cancelled workspace's files may already be gone; never create an empty database just to look inside it
const hasData = (t) => { try { return fs.existsSync(t.db_path); } catch { return false; } };

/** Staff accounts (not customer, vendor or developer portal logins) for this email in every open workspace. */
function staffAccounts(email) {
  const out = [];
  for (const t of listed().filter(isOpen)) {
    if (!hasData(t)) continue;
    try {
      withTenant(t, () => {
        const row = get('SELECT * FROM users WHERE lower(trim(email))=? AND active=1', email);
        if (!row) return;
        const u = loadUser(row.id);
        if (!u || u.portal || row.contact_id || row.vendor_id || row.developer_id) return;
        out.push({ tenant: t, row, role: u.role, color: getSetting('brand_color', '') || '', company: getSetting('company_name', '') || t.name });
      });
    } catch (e) { console.error(`[sign-in ${t.slug}]`, e.message); }
  }
  return out;
}

const lockedOut = (userId) => get(`SELECT COUNT(*) n FROM login_failures WHERE user_id=? AND created_at>=datetime('now','-${LOCK_MINUTES} minutes')`, userId).n >= LOCK_LIMIT;
/** Closed workspaces the platform has on file for this owner email (shown as a count to a verified person only). */
const closedCount = (email) => listed().filter((t) => !isOpen(t) && norm(t.owner_email) === email).length;

/** Email + password: the workspaces where both match. Wrong passwords count towards each account's own lock. */
export function matchPassword(req, emailIn, password) {
  const email = norm(emailIn);
  const pw = String(password || '');
  if (!email || !pw) return [];
  const found = staffAccounts(email);
  if (!found.length) { bcrypt.compareSync(pw, DUMMY_HASH); return []; }
  const ok = [];
  for (const a of found) {
    withTenant(a.tenant, () => {
      if (lockedOut(a.row.id)) return; // a locked account is skipped, never unlocked from here
      if (bcrypt.compareSync(pw, a.row.password_hash)) ok.push(a);
      else noteFailedLogin(req, a.row);
    });
  }
  return ok;
}

/** Google (or another verified identity): every workspace where this email has a staff account. */
export const matchVerifiedEmail = (emailIn) => staffAccounts(norm(emailIn));

/** A signed, short-lived note of what this person may open (15 minutes), so the picker never needs the password again. */
export function pickToken(email, via, accounts) {
  return signState({ purpose: 'workspace-pick', email: norm(email), via, ws: accounts.map((a) => [a.tenant.id, a.row.id]) });
}
const readPick = (token) => { const p = readState(token); return p && p.purpose === 'workspace-pick' && Array.isArray(p.ws) ? p : null; };

/** What the picker shows. Workspaces closed since the token was made drop out. */
export function pickList(token, urlFor) {
  const p = readPick(token);
  if (!p) return null;
  const workspaces = [];
  for (const [tid, uid] of p.ws) {
    const t = getTenant(tid);
    if (!t || !isOpen(t) || !hasData(t)) continue;
    const info = withTenant(t, () => {
      const row = get('SELECT id, name FROM users WHERE id=? AND active=1 AND lower(trim(email))=?', uid, p.email);
      return row && { name: row.name, role: loadUser(row.id)?.role || '', company: getSetting('company_name', '') || t.name, color: getSetting('brand_color', '') || '' };
    });
    if (!info) continue;
    workspaces.push({ id: t.id, slug: t.slug, name: info.company, address: urlFor(t.slug).replace(/^https?:\/\//, ''), user_name: info.name, role: info.role, color: /^#[0-9a-f]{6}$/i.test(info.color) ? info.color : '' });
  }
  workspaces.sort((a, b) => a.name.localeCompare(b.name));
  return { email: p.email, via: p.via, workspaces, closed: closedCount(p.email) };
}

/** The person picked a workspace: a one-time code and the address to send the browser to. */
export function enterWorkspace(token, tenantId, urlFor) {
  const p = readPick(token);
  if (!p) return null;
  const hit = p.ws.find(([tid]) => tid === Number(tenantId));
  const t = hit && getTenant(hit[0]);
  if (!t || !isOpen(t) || !hasData(t)) return null;
  const still = withTenant(t, () => get('SELECT id FROM users WHERE id=? AND active=1 AND lower(trim(email))=?', hit[1], p.email));
  if (!still) return null;
  return { slug: t.slug, url: `${urlFor(t.slug)}/login?sso=${issueLoginCode(t.id, hit[1], p.via === 'google' ? 'google' : 'password')}` };
}
