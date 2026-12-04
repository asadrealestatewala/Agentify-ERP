import fs from 'node:fs';
import { passwordProblem } from '../validation.js';
import { assertUserEmailFree, assertRecordEmailFree } from '../services/uniqueEmail.js';
import path from 'node:path';
import { Router } from 'express';
import { snapshotCurrent } from '../services/backup.js';
import bcrypt from 'bcryptjs';
import { all, get, run, tx, getSetting, setSetting } from '../db.js';
import { assertEmailAllowed } from '../services/disposableEmail.js';
import { can, hasPerm, MODULES, ACTIONS, requireStaff } from '../rbac.js';
import { audit } from '../audit.js';
import { PROJECT_TYPE_CHOICES } from '../services/projectKinds.js';
import { ALLOTMENT_CHOICES } from '../services/allotment.js';
import { PROJECT_REQUIRED_CHOICES } from '../services/projectLink.js';
import { crud, uploader } from './helpers.js';
import { cleanMenu, parseMenu } from '../../../shared/menuPrefs.js';
import { asyncH, bad, notFound, jparse, now } from '../util.js';
import { tempPassword, welcomeMessage, APK_URL } from '../services/welcome.js';
import { sendMail, layout } from '../services/mailer.js';
import { createInvite, pendingInvites, revokeInvite } from '../services/accessLinks.js';
import { assertSeatAvailable } from '../services/plans.js';
import { webhookSecret } from '../services/website.js';
import { cleanStaffPath } from '../services/staffLogin.js';
import { checkBrandColor } from '../../../shared/brandColor.js';
import { currentTenant } from '../context.js';
import { lockMessage, brandOfTenant } from '../services/brands.js';
import { defaultRole } from '../seed.js';
import { sellerRoles } from '../services/commissions.js';
import { syncMethodAccount, linkAllMethods, unlinkedMethods } from '../services/paymentMethodAccounts.js';

const r = Router();
r.use(requireStaff);

export const SETTING_KEYS = ['company_name', 'company_address', 'company_phone', 'company_email', 'logo_url', 'currency', 'date_format',
  'default_commission_pct', 'agent_targets', 'website_webhook_url', 'website_api_key', 'notify_email_enabled', 'notify_sms_enabled',
  'notify_whatsapp_enabled', 'installment_reminder_days', 'allow_negative_bank',
  // printed documents (receipt vouchers, expense vouchers, statements)
  'print_header', 'print_footer', 'print_email', 'print_phone', 'print_address', 'print_website', 'print_social', 'print_show_logo',
  'receipt_title', 'receipt_header', 'receipt_footer', 'receipt_terms', 'receipt_copies', 'receipt_qr', 'expense_title', 'expense_header', 'expense_footer', 'agents_can_publish', 'staff_login_path', 'brand_color', 'ask_business_notes', 'ask_style', 'ask_friendly_data', 'ask_use_records', 'project_types', 'allotment_letters', 'project_required'];

/** Bootstrap data for dropdowns across the app. */
r.get('/meta', asyncH((req, res) => {
  const lookups = {};
  for (const l of all('SELECT * FROM lookups WHERE active=1 ORDER BY type, sort_order, id')) (lookups[l.type] ||= []).push({ ...l, meta: jparse(l.meta, {}) });
  const settings = {};
  const hidden = ['website_api_key', 'website_webhook_url', 'website_webhook_secret', ...(req.user.own_scope ? ['default_commission_pct', 'commission_role_rates', 'commission_person_rates'] : [])];
  for (const s of all('SELECT key,value FROM settings')) if (!hidden.includes(s.key)) settings[s.key] = s.value;
  res.json({
    lookups, settings,
    users: all(`SELECT u.id,u.name,r.name role FROM users u JOIN roles r ON r.id=u.role_id WHERE u.active=1 AND r.portal=0 ORDER BY u.name`),
    projects: all('SELECT id,code,name,kind FROM projects ORDER BY name'),
    accounts: ['accounting', 'payments', 'vendors'].some((m) => hasPerm(req.user, m, 'view'))
      ? all('SELECT id,code,name,type,subtype,parent_id FROM accounts WHERE active=1 ORDER BY code') : [],
    custom_fields: all('SELECT * FROM custom_fields ORDER BY sort_order,id').map((f) => ({ ...f, options: jparse(f.options, []) })),
    modules: MODULES, actions: ACTIONS, commission_sellers: sellerRoles(),
  });
}));

// ---- System settings
r.get('/system', can('settings', 'view'), (req, res) => {
  const out = {};
  for (const k of SETTING_KEYS) out[k] = getSetting(k, '');
  out.website_webhook_secret = webhookSecret();
  res.json(out);
});
/** The brand group this workspace belongs to (null for an independent workspace); its logo and colour are then set by the brand. */
r.get('/brand-group', can('settings', 'view'), (_req, res) => res.json(currentTenant() ? brandOfTenant(currentTenant().id) : null));
r.put('/system', can('settings', 'edit'), asyncH((req, res) => {
  // the API key only changes through "Regenerate" (a form saved with an older copy must not put the old key back)
  const url = req.body.website_webhook_url;
  if (url && !/^https:\/\/[^\s/?#]+\.[^\s]*$/i.test(String(url).trim())) throw bad('The webhook URL must be a full https:// address');
  if (req.body.brand_color !== undefined) {
    const c = checkBrandColor(req.body.brand_color);
    if (!c.ok) throw bad(c.error);
    req.body.brand_color = c.hex;
    // a brand group sets the colour for its workspaces; a form saved with the unchanged colour still goes through
    const lock = lockMessage(currentTenant()?.id, 'color');
    if (lock && c.hex !== getSetting('brand_color', '')) throw bad(lock);
  }
  if (req.body.staff_login_path !== undefined) req.body.staff_login_path = cleanStaffPath(req.body.staff_login_path);
  if (req.body.ask_business_notes !== undefined) req.body.ask_business_notes = String(req.body.ask_business_notes || '').slice(0, 4000);
  if (req.body.project_types !== undefined && !PROJECT_TYPE_CHOICES.includes(req.body.project_types)) req.body.project_types = 'auto';
  if (req.body.allotment_letters !== undefined && !ALLOTMENT_CHOICES.includes(req.body.allotment_letters)) req.body.allotment_letters = 'auto';
  if (req.body.project_required !== undefined && !PROJECT_REQUIRED_CHOICES.includes(req.body.project_required)) req.body.project_required = 'auto';
  if (req.body.ask_style !== undefined && !['friendly', 'formal'].includes(req.body.ask_style)) req.body.ask_style = 'friendly';
  for (const k of SETTING_KEYS) if (k !== 'website_api_key' && req.body[k] !== undefined) setSetting(k, k === 'website_webhook_url' ? String(req.body[k] || '').trim() : req.body[k]);
  if (req.body.print_social !== undefined) { const v = jparse(req.body.print_social, null); if (!Array.isArray(v)) throw bad('Social handles must be a list'); }
  if (req.body.agent_targets) { if (!jparse(req.body.agent_targets)) throw bad('Agent targets must be valid JSON'); }
  audit(req, 'Updated system settings', 'settings', null, Object.keys(req.body).join(', '));
  res.json({ ok: true });
}));
/** Company logo for printed receipts, vouchers and statements (public image, stored with listing media). */
const logoUp = uploader('media', 'image', 5);
r.post('/branding/logo', can('settings', 'edit'), logoUp.single('logo'), asyncH((req, res) => {
  if (!req.file) throw bad('Choose an image file');
  setSetting('print_logo', `media/${req.file.filename}`);
  audit(req, 'Updated company logo', 'settings');
  res.json({ print_logo: `media/${req.file.filename}` });
}));
r.delete('/branding/logo', can('settings', 'edit'), asyncH((req, res) => {
  setSetting('print_logo', '');
  audit(req, 'Removed company logo', 'settings');
  res.json({ ok: true });
}));
/** Logo shown at the top left of the workspace (separate from the print logo). PNG/JPG/WebP, up to 1 MB. */
const appLogoUp = uploader('media', 'image', 1);
r.post('/branding/app-logo', can('settings', 'edit'), (req, _res, next) => { const m = lockMessage(currentTenant()?.id, 'logo'); next(m ? bad(m) : undefined); }, appLogoUp.single('logo'), asyncH((req, res) => {
  if (!req.file) throw bad('Choose an image file');
  if (!/\.(png|jpe?g|webp)$/i.test(req.file.filename)) { fs.rm(req.file.path, { force: true }, () => {}); throw bad('Use a PNG, JPG or WebP logo'); }
  setSetting('brand_logo', `media/${req.file.filename}`);
  audit(req, 'Updated workspace logo', 'settings');
  res.json({ brand_logo: `media/${req.file.filename}` });
}));
r.delete('/branding/app-logo', can('settings', 'edit'), asyncH((req, res) => {
  const lock = lockMessage(currentTenant()?.id, 'logo');
  if (lock) throw bad(lock);
  setSetting('brand_logo', '');
  audit(req, 'Removed workspace logo', 'settings');
  res.json({ ok: true });
}));
r.post('/system/regenerate-api-key', can('settings', 'edit'), asyncH((req, res) => {
  const key = 'emd_' + [...crypto.getRandomValues(new Uint8Array(24))].map((b) => b.toString(16).padStart(2, '0')).join('');
  setSetting('website_api_key', key);
  audit(req, 'Regenerated website API key', 'settings');
  res.json({ key });
}));

r.post('/system/regenerate-webhook-secret', can('settings', 'edit'), asyncH((req, res) => {
  setSetting('website_webhook_secret', '');
  const secret = webhookSecret();
  audit(req, 'Regenerated website webhook signing secret', 'settings');
  res.json({ secret });
}));

// ---- Users
r.get('/users', can('settings', 'view'), (req, res) => {
  res.json(all(`SELECT u.id,u.name,u.email,u.phone,u.active,u.role_id,r.name role,u.last_login,u.is_demo,u.created_at,u.totp_enabled,u.email_verified
    FROM users u JOIN roles r ON r.id=u.role_id WHERE r.portal=0 AND u.deleted_at IS NULL ORDER BY u.id`));
});
/** Employees that do not have a login yet, for the "Add user" picker. Searches name, code, phone and email. */
r.get('/employees-available', can('settings', 'create'), (req, res) => {
  const q = `%${String(req.query.q || '').trim()}%`;
  res.json(all(`SELECT id, emp_code, name, email, phone, designation, department FROM employees
    WHERE user_id IS NULL AND status NOT IN ('inactive','terminated') AND (name LIKE ? OR emp_code LIKE ? OR phone LIKE ? OR email LIKE ?) ORDER BY name LIMIT 8`, q, q, q, q));
});
r.post('/users', can('settings', 'create'), asyncH(async (req, res) => {
  // choosing an employee fills in whatever was left blank from their record and links the new login to them
  const emp = req.body.employee_id ? get('SELECT * FROM employees WHERE id=?', req.body.employee_id) : null;
  if (req.body.employee_id && !emp) throw bad('Employee not found');
  if (emp?.user_id) throw bad('That employee already has a login');
  const { role_id } = req.body;
  // "temp_password": the server makes a one-time password and the person must choose their own at the first sign-in
  const temp = !!req.body.temp_password && !req.body.password;
  const password = temp ? tempPassword() : req.body.password;
  const name = req.body.name || emp?.name;
  const phone = req.body.phone || emp?.phone;
  const email = String(req.body.email || emp?.email || '').trim();
  if (!name || !email || !role_id) throw bad('Name, email and role are required');
  await assertEmailAllowed(email);
  { const pp = passwordProblem(password, { email, name }); if (pp) throw bad(pp); }
  assertUserEmailFree(email);
  const role = get('SELECT * FROM roles WHERE id=?', role_id);
  if (!role) throw bad('Role not found');
  assertSeatAvailable(req.tenant);
  if (role.name === 'Super Admin' && !req.user.isSuper) throw bad('Only a Super Admin can create Super Admins');
  const id = tx(() => {
    const rr = run('INSERT INTO users(name,email,phone,password_hash,role_id,created_at,must_change_password) VALUES(?,?,?,?,?,?,?)', name, email, phone ?? null, bcrypt.hashSync(String(password), 10), role_id, now(), temp ? 1 : 0);
    const uid = Number(rr.lastInsertRowid);
    if (emp) {
      run('UPDATE employees SET user_id=?, email=COALESCE(NULLIF(email,\'\'),?), phone=COALESCE(NULLIF(phone,\'\'),?) WHERE id=?', uid, email, phone ?? null, emp.id);
      audit(req, 'Linked login to employee', 'employee', emp.id, `${emp.emp_code} ${emp.name} → ${email}`);
    }
    audit(req, 'Created user', 'user', uid, `${email} as ${role.name}`);
    return uid;
  });
  if (!temp) return res.status(201).json({ id });
  const origin = `${req.protocol}://${req.get('host')}`;
  const org = getSetting('company_name', '') || currentTenant()?.name || 'your workspace';
  const w = welcomeMessage({ name, org, role: role.name, signInUrl: `${origin}/login`, login: email, password, apk: APK_URL });
  const mail = layout({ heading: w.lines[0], lines: w.lines.slice(1), preheader: `Your sign-in details for ${org}`, button: { label: 'Sign in', url: `${origin}/login` } });
  const emailed = !!(await sendMail({ type: 'invitation', to: email, subject: w.subject, ...mail }));
  audit(req, 'Sent welcome message with temporary password', 'user', id, email);
  res.status(201).json({ id, temp_password: true, emailed, welcome: { subject: w.subject, text: w.text } });
}));
// ---- Invitations (an emailed one-time link replaces choosing someone else's password)
r.get('/invites', can('settings', 'view'), (_req, res) => res.json(pendingInvites()));
r.post('/invites', can('settings', 'create'), asyncH(async (req, res) => {
  const { email, name, role_id } = req.body || {};
  const role = get('SELECT * FROM roles WHERE id=?', role_id);
  if (!role || role.portal) throw bad('Choose a staff role');
  if (role.name === 'Super Admin' && !req.user.isSuper) throw bad('Only a Super Admin can invite Super Admins');
  const inv = await createInvite(req, { email, name, roleId: role.id });
  audit(req, 'Invited user', 'user', null, `${String(email).toLowerCase()} as ${role.name}`);
  res.status(201).json(inv);
}));
r.delete('/invites/:id', can('settings', 'delete'), asyncH((req, res) => {
  if (!revokeInvite(Number(req.params.id))) throw notFound('Invitation not found');
  audit(req, 'Revoked invitation', 'user', req.params.id);
  res.json({ ok: true });
}));
/** The workspace's own database as a file (Super Admin only): a consistent copy that can be kept offline. Uploaded files are not in it. */
r.get('/backup', can('settings', 'edit'), asyncH((req, res) => {
  if (!req.user.isSuper) throw bad('Only a Super Admin can download a backup');
  const f = snapshotCurrent();
  audit(req, 'Downloaded a database backup', 'settings', null);
  res.download(f, `${(req.tenant?.slug || 'workspace')}-${new Date().toISOString().slice(0, 10)}.db`, () => fs.rmSync(path.dirname(f), { recursive: true, force: true }));
}));
/** A locked-out colleague (lost phone and recovery codes): an admin switches their 2FA off so they can sign in and set it up again. */
r.post('/users/:id/2fa/reset', can('settings', 'edit'), asyncH((req, res) => {
  const u = get('SELECT id,email FROM users WHERE id=?', req.params.id);
  if (!u) throw bad('User not found');
  run('UPDATE users SET totp_enabled=0, totp_secret=NULL, recovery_codes=NULL, token_version=token_version+1 WHERE id=?', u.id);
  audit(req, 'Reset two-factor sign-in', 'user', u.id, u.email);
  res.json({ ok: true });
}));
r.put('/users/:id', can('settings', 'edit'), asyncH((req, res) => {
  const u = get('SELECT u.*, r.name role FROM users u JOIN roles r ON r.id=u.role_id WHERE u.id=? AND u.deleted_at IS NULL', req.params.id);
  if (!u) throw notFound();
  const { name, phone, password, role_id, active } = req.body;
  const email = req.body.email === undefined || req.body.email === null ? undefined : String(req.body.email).trim();
  if (email !== undefined) { if (!email) throw bad('Email is required'); assertUserEmailFree(email, u.id); }
  if (u.role === 'Super Admin' && !req.user.isSuper) throw bad('Only a Super Admin can modify a Super Admin');
  if (u.id === req.user.id && active === false) throw bad('You cannot deactivate your own account');
  const newRole = role_id ? get('SELECT * FROM roles WHERE id=?', role_id) : null;
  if (newRole?.name === 'Super Admin' && !req.user.isSuper) throw bad('Only a Super Admin can grant Super Admin');
  if (active === true && !u.active) assertSeatAvailable(req.tenant); // reactivating takes a seat
  tx(() => {
    run(`UPDATE users SET name=COALESCE(?,name), email=COALESCE(?,email), phone=COALESCE(?,phone), role_id=COALESCE(?,role_id), active=COALESCE(?,active) WHERE id=?`,
      name ?? null, email ?? null, phone ?? null, role_id ?? null, active === undefined ? null : active ? 1 : 0, u.id);
    if (password) {
      { const pp = passwordProblem(password, { email: email ?? u.email, name: name ?? u.name }); if (pp) throw bad(pp); }
      // a password set by an administrator ends the person's other sessions
      run('UPDATE users SET password_hash=?, token_version=token_version+1 WHERE id=?', bcrypt.hashSync(String(password), 10), u.id);
    }
    // keep the linked employee record in step with the login's name, email and phone
    const linked = get('SELECT * FROM employees WHERE user_id=?', u.id);
    if (linked && (name !== undefined || email !== undefined || phone !== undefined)) {
      if (email !== undefined) assertRecordEmailFree('employees', email, linked);
      run('UPDATE employees SET name=COALESCE(?,name), email=COALESCE(?,email), phone=COALESCE(?,phone) WHERE id=?', name || null, email ?? null, phone || null, linked.id);
    }
    if (role_id || password || active === false) run('UPDATE users SET token_version=token_version+1 WHERE id=?', u.id);
    if (role_id && role_id !== u.role_id) audit(req, 'Changed user role', 'user', u.id, `${u.email}: ${u.role} → ${newRole.name}`);
    else audit(req, 'Edited user', 'user', u.id, u.email);
  });
  res.json({ ok: true });
}));
/**
 * Delete a staff login. Leads, sales, receipts and audit entries keep pointing at the person, so the row stays as a removed
 * account: it can never sign in again, its email and phone are freed for reuse, the seat is released, it leaves the Users list
 * and every picker, and a linked employee record keeps its HR history but is unlinked from the login.
 */
r.delete('/users/:id', can('settings', 'delete'), asyncH((req, res) => {
  const u = get('SELECT u.*, r.name role, r.portal FROM users u JOIN roles r ON r.id=u.role_id WHERE u.id=? AND u.deleted_at IS NULL', req.params.id);
  if (!u || u.portal) throw notFound('User not found');
  if (u.id === req.user.id) throw bad('You cannot delete your own account');
  if (u.role === 'Super Admin' && !req.user.isSuper) throw bad('Only a Super Admin can delete a Super Admin');
  if (u.role === 'Super Admin' && !get("SELECT 1 FROM users x JOIN roles r ON r.id=x.role_id WHERE r.name='Super Admin' AND x.active=1 AND x.deleted_at IS NULL AND x.id<>?", u.id)) throw bad('Keep at least one active Super Admin');
  tx(() => {
    run(`UPDATE users SET active=0, deleted_at=?, email=?, phone=NULL, password_hash=?, totp_enabled=0, totp_secret=NULL, recovery_codes=NULL,
      must_change_password=0, token_version=token_version+1 WHERE id=?`, now(), `deleted-${u.id}@removed.invalid`, bcrypt.hashSync(tempPassword() + Date.now(), 10), u.id);
    run('UPDATE employees SET user_id=NULL WHERE user_id=?', u.id);
  });
  audit(req, 'Deleted user', 'user', u.id, `${u.name} <${u.email}> (${u.role})`);
  res.json({ ok: true });
}));

// ---- Roles & permissions
r.get('/roles', can('settings', 'view'), (req, res) => {
  res.json(all('SELECT * FROM roles WHERE portal=0 ORDER BY id').map((role) => {
    const perms = all('SELECT module,action FROM role_permissions WHERE role_id=?', role.id).map((p) => `${p.module}:${p.action}`);
    const out = { ...role, menu_default: parseMenu(role.menu_default), perms, user_count: get('SELECT COUNT(*) n FROM users WHERE role_id=?', role.id).n,
      custom_menus: get('SELECT COUNT(*) n FROM users WHERE role_id=? AND menu_prefs IS NOT NULL AND active=1', role.id).n };
    const def = role.is_system && role.name !== 'Super Admin' ? defaultRole(role.name) : null;
    if (def) {
      const have = new Set(perms), want = new Set(def.perms);
      out.has_defaults = true;
      out.missing_from_default = def.perms.filter((p) => !have.has(p));
      out.extra_over_default = perms.filter((p) => !want.has(p));
      out.differs_from_default = !!(out.missing_from_default.length || out.extra_over_default.length || (role.own_scope ? 1 : 0) !== def.own_scope);
    }
    return out;
  }));
});
r.post('/roles/:id/restore-defaults', can('settings', 'edit'), asyncH((req, res) => {
  const role = get('SELECT * FROM roles WHERE id=?', req.params.id);
  if (!role) throw notFound();
  if (role.name === 'Super Admin') throw bad('The Super Admin role always has full access');
  const def = role.is_system && !role.portal ? defaultRole(role.name) : null;
  if (!def) throw bad('Only built-in roles have defaults to restore');
  const before = new Set(all('SELECT module,action FROM role_permissions WHERE role_id=?', role.id).map((p) => `${p.module}:${p.action}`));
  const added = def.perms.filter((p) => !before.has(p)).length, removed = [...before].filter((p) => !def.perms.includes(p)).length;
  tx(() => {
    run('UPDATE roles SET description=?, own_scope=? WHERE id=?', def.description, def.own_scope, role.id);
    run('DELETE FROM role_permissions WHERE role_id=?', role.id);
    for (const p of def.perms) { const [m, a] = p.split(':'); run('INSERT INTO role_permissions(role_id,module,action) VALUES(?,?,?)', role.id, m, a); }
    run('UPDATE users SET token_version=token_version+1 WHERE role_id=?', role.id);
  });
  audit(req, 'Restored role defaults', 'role', role.id, `${role.name}: ${added} permission(s) restored, ${removed} removed, now ${def.perms.length}`);
  res.json({ ok: true, added, removed, total: def.perms.length });
}));
/** The simple menu everyone in this role starts with. Looks only: it never changes what the role may open. */
r.put('/roles/:id/menu', can('settings', 'edit'), asyncH((req, res) => {
  const role = get('SELECT * FROM roles WHERE id=? AND portal=0', req.params.id);
  if (!role) throw notFound();
  const menu = req.body?.menu === null ? null : cleanMenu(req.body?.menu);
  if (req.body?.menu !== null && !menu) throw bad('Send a menu to save, or null to clear it');
  let reset = 0;
  tx(() => {
    run('UPDATE roles SET menu_default=? WHERE id=?', menu ? JSON.stringify(menu) : null, role.id);
    if (req.body?.reset_people) reset = run('UPDATE users SET menu_prefs=NULL WHERE role_id=? AND menu_prefs IS NOT NULL', role.id).changes;
  });
  audit(req, menu ? 'Set role default menu' : 'Cleared role default menu', 'role', role.id, `${role.name}${menu ? `: ${menu.hidden.length} hidden, ${menu.pinned.length} pinned` : ''}${reset ? `; ${reset} personal menu(s) reset` : ''}`);
  res.json({ ok: true, menu, reset });
}));
function saveRole(id, body, req) {
  const perms = (body.perms || []).filter((p) => { const [m, a] = p.split(':'); return MODULES.includes(m) && ACTIONS.includes(a); });
  tx(() => {
    run('DELETE FROM role_permissions WHERE role_id=?', id);
    for (const p of perms) { const [m, a] = p.split(':'); run('INSERT INTO role_permissions(role_id,module,action) VALUES(?,?,?)', id, m, a); }
    run('UPDATE users SET token_version=token_version+1 WHERE role_id=?', id);
  });
  audit(req, 'Changed role permissions', 'role', id, `${body.name || ''}: ${perms.length} permissions`);
}
r.post('/roles', can('settings', 'create'), asyncH((req, res) => {
  if (!req.body.name) throw bad('Role name is required');
  const rr = run('INSERT INTO roles(name,description,own_scope) VALUES(?,?,?)', req.body.name, req.body.description ?? null, req.body.own_scope ? 1 : 0);
  saveRole(Number(rr.lastInsertRowid), req.body, req);
  res.status(201).json({ id: Number(rr.lastInsertRowid) });
}));
r.put('/roles/:id', can('settings', 'edit'), asyncH((req, res) => {
  const role = get('SELECT * FROM roles WHERE id=?', req.params.id);
  if (!role) throw notFound();
  if (role.name === 'Super Admin') throw bad('The Super Admin role always has full access and cannot be edited');
  run('UPDATE roles SET description=COALESCE(?,description), own_scope=COALESCE(?,own_scope) WHERE id=?', req.body.description ?? null, req.body.own_scope === undefined ? null : req.body.own_scope ? 1 : 0, role.id);
  saveRole(role.id, { ...req.body, name: role.name }, req);
  res.json({ ok: true });
}));
r.delete('/roles/:id', can('settings', 'delete'), asyncH((req, res) => {
  const role = get('SELECT * FROM roles WHERE id=?', req.params.id);
  if (!role) throw notFound();
  if (role.is_system) throw bad('Built-in roles cannot be deleted — you can only delete roles you created');
  const users = all('SELECT id FROM users WHERE role_id=?', role.id);
  const to = req.query.reassign_to ? get('SELECT * FROM roles WHERE id=? AND portal=0', req.query.reassign_to) : null;
  if (users.length && !to) throw bad(`${users.length} user(s) still have this role — choose a role to move them to`, { users: users.length });
  if (to && to.id === role.id) throw bad('Choose a different role');
  tx(() => {
    if (to) run('UPDATE users SET role_id=?, token_version=token_version+1 WHERE role_id=?', to.id, role.id);
    run('DELETE FROM role_permissions WHERE role_id=?', role.id);
    run('DELETE FROM roles WHERE id=?', role.id);
  });
  audit(req, 'Deleted role', 'role', role.id, `${role.name}${to ? ` (users moved to ${to.name})` : ''}`);
  res.json({ ok: true, moved: users.length });
}));

// ---- Lookups (stages, sources, property types, amenities, methods, categories ...)
const LOOKUP_TYPES = ['lead_stage', 'lead_source', 'lead_type', 'property_type', 'amenity', 'payment_method', 'expense_category', 'income_category',
  'vendor_category', 'department', 'designation', 'leave_type', 'document_category', 'dev_item_template', 'construction_activity', 'employment_type', 'asset_category'];
const lk = Router();
crud(lk, {
  table: 'lookups', module: 'settings', cols: ['type', 'value', 'color', 'meta', 'sort_order', 'active'], search: ['value'], filters: ['type'], json: ['meta'],
  orderBy: 'lookups.type, lookups.sort_order, lookups.id', required: ['type', 'value'], label: 'setting option',
  before: (d) => {
    if (d.type && !LOOKUP_TYPES.includes(d.type)) throw bad('Unknown option type');
    const c = d.account_choice;
    if (c !== undefined && c !== null && !['', 'new', 'none'].includes(c) && !get("SELECT 1 FROM accounts WHERE id=? AND subtype IN ('cash','bank','custody','online')", Number(c))) throw bad('Choose a cash or bank account from the books');
  },
  // Bank / wallet payment methods get their own cash/bank account in the books, so they show under "Paid from" / "Deposit to".
  after: (id, req, existing) => { if ((existing?.type || req.body.type) === 'payment_method') syncMethodAccount(id, req.body.account_choice, existing ? jparse(existing.meta, {}) : {}); },
  canDelete: (row) => {
    if (row.type === 'lead_stage' && get('SELECT 1 FROM contacts WHERE stage_id=?', row.id)) throw bad('Stage is used by contacts — deactivate it instead');
  },
});
r.get('/payment-methods/unlinked', can('settings', 'view'), (_req, res) => res.json({ rows: unlinkedMethods().map((m) => ({ id: m.id, value: m.value, kind: m.meta.kind })) }));
r.post('/payment-methods/link-accounts', can('settings', 'edit'), asyncH((req, res) => {
  const linked = tx(() => linkAllMethods());
  if (linked.length) audit(req, 'Added payment methods to the books', 'lookups', null, linked.map((l) => `${l.method} → ${l.account}`).join('; '));
  res.json({ linked });
}));
r.use('/lookups', lk);

// ---- Custom fields
const cf = Router();
crud(cf, {
  table: 'custom_fields', module: 'settings', cols: ['entity', 'label', 'key', 'type', 'options', 'required', 'sort_order'], filters: ['entity'], json: ['options'],
  required: ['entity', 'label', 'key'], orderBy: 'custom_fields.sort_order, custom_fields.id', label: 'custom field',
  before: (d) => { if (d.key) d.key = String(d.key).toLowerCase().replace(/[^a-z0-9_]/g, '_'); },
});
r.use('/custom-fields', cf);

export default r;
