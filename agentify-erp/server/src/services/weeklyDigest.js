// Weekly progress emails: once a week each workspace's managers get a "team week" (who signed in, who did what, who is
// falling behind) and every other staff login gets "your week" (their own numbers, what is overdue, what is due).
// Built only from records in the workspace: nothing is estimated, and a number that was not counted is never stated.
//
//   * Off until switched on in Console > Email (platform switch), optionally only for chosen workspaces first.
//   * A workspace admin can switch it off for the whole workspace (Settings > Email), and each person can stop their own
//     copy with the signed link at the bottom of the email.
//   * Sent once per person per week (lifecycle_notices dedupe), on the chosen weekday from the chosen local hour.
import crypto from 'node:crypto';
import { platformDb, listTenants, withTenant, isMultiTenant, BASE_DOMAIN, getTenantBySlug } from '../platform.js';
import { all, get, getSetting, setSetting } from '../db.js';
import { sendMail, layout } from './mailer.js';
import { getSetting as pGet, setSetting as pSet, secretsKey } from './platformConfig.js';
import { today, addDays, bad } from '../util.js';

export const DIGEST_DEFAULTS = { enabled: false, weekday: 1, hour: 9, managers: true, agents: true, only: [] };
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function digestConfig() {
  let saved = null; try { saved = JSON.parse(pGet('weekly_digest_config') || 'null'); } catch { /* defaults */ }
  return { ...DIGEST_DEFAULTS, ...(saved || {}) };
}
export function saveDigestConfig(input = {}, by) {
  const c = digestConfig();
  for (const k of ['enabled', 'managers', 'agents']) if (input[k] !== undefined) c[k] = !!input[k];
  if (input.weekday !== undefined) { const n = Number(input.weekday); if (!(Number.isInteger(n) && n >= 0 && n <= 6)) throw bad('Weekday is 0 (Sunday) to 6 (Saturday)'); c.weekday = n; }
  if (input.hour !== undefined) { const n = Number(input.hour); if (!(Number.isInteger(n) && n >= 6 && n <= 20)) throw bad('Sending hour is 6 to 20'); c.hour = n; }
  if (input.only !== undefined) {
    const ids = (Array.isArray(input.only) ? input.only : String(input.only || '').split(/[\s,]+/)).filter((x) => x !== '' && x != null).map(Number);
    if (ids.some((n) => !Number.isInteger(n) || n < 1)) throw bad('Workspace ids are whole numbers, separated by commas');
    c.only = [...new Set(ids)];
  }
  pSet('weekly_digest_config', JSON.stringify(c), { by });
  return c;
}

/** First start after this release: switch the weekly emails on for One World only (workspace 62, oneworld), as the owner of
 *  Agentify asked. Runs once (seed key); never touches a config someone already saved in the console. */
export function seedDigestDefault() {
  if (pGet('weekly_digest_seeded')) return false;
  pSet('weekly_digest_seeded', '1', { by: 'release v1.192' });
  if (pGet('weekly_digest_config')) return false;
  const t = getTenantBySlug('oneworld');
  if (!t || t.id !== 62) return false;
  saveDigestConfig({ enabled: true, only: [t.id] }, 'release v1.192');
  return true;
}

// ---------------------------------------------------------------- the numbers
const tbl = (name) => !!get("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", name);
const n = (sql, ...p) => { try { return get(sql, ...p)?.n || 0; } catch { return 0; } };
const daysSince = (stamp, t) => (stamp ? Math.max(0, Math.round((Date.parse(`${t}T00:00:00Z`) - Date.parse(`${String(stamp).slice(0, 10)}T00:00:00Z`)) / 864e5)) : null);

/** One person's numbers for [from, to) (local date strings). */
function personWeek(u, from, to, t) {
  const a = `${from} 00:00:00`, b = `${to} 00:00:00`;
  return {
    leads: n('SELECT COUNT(*) n FROM contacts WHERE is_demo=0 AND created_at>=? AND created_at<? AND (created_by=? OR (created_by IS NULL AND agent_id=?))', a, b, u.id, u.id),
    // the same definition My Goals uses, plus stage moves and texts (each is one real touch on a lead)
    followups: n("SELECT COUNT(*) n FROM activities WHERE user_id=? AND created_at>=? AND created_at<? AND action IN ('Follow-up completed','Task completed','Lead stage changed','Text message sent')", u.id, a, b),
    notes: n('SELECT COUNT(*) n FROM notes WHERE user_id=? AND created_at>=? AND created_at<?', u.id, a, b),
    visits: tbl('appointments') ? n("SELECT COUNT(*) n FROM appointments WHERE user_id=? AND starts_at>=? AND starts_at<? AND status<>'cancelled'", u.id, a, b) : 0,
    properties: n('SELECT COUNT(*) n FROM properties WHERE is_demo=0 AND created_by=? AND created_at>=? AND created_at<?', u.id, a, b),
    sales: n("SELECT COUNT(*) n FROM sales WHERE is_demo=0 AND status<>'cancelled' AND agent_id=? AND created_at>=? AND created_at<?", u.id, a, b),
    actions: n('SELECT COUNT(*) n FROM audit_log WHERE user_id=? AND created_at>=? AND created_at<?', u.id, a, b),
    overdue: n('SELECT COUNT(*) n FROM contacts WHERE agent_id=? AND is_customer=0 AND is_demo=0 AND followup_date IS NOT NULL AND followup_date<?', u.id, t)
      + n("SELECT COUNT(*) n FROM tasks WHERE assigned_to=? AND status<>'done' AND due_date IS NOT NULL AND due_date<?", u.id, t),
  };
}
const SCORE_KEYS = ['leads', 'followups', 'notes', 'visits', 'properties', 'sales'];
const total = (w) => SCORE_KEYS.reduce((s, k) => s + w[k], 0);

/** Managers see the team: Super Admin, or a role that approves in the CRM and is not limited to its own records. */
const managersQ = `SELECT DISTINCT u.id FROM users u JOIN roles r ON r.id=u.role_id LEFT JOIN role_permissions p ON p.role_id=r.id AND p.module='crm' AND p.action='approve'
  WHERE u.active=1 AND r.portal=0 AND r.own_scope=0 AND (r.name='Super Admin' OR p.role_id IS NOT NULL)`;

/** Everything a week's emails say, for the current workspace. Pure reads. */
export function teamWeek({ on } = {}) {
  const t = on || today();
  const from = addDays(t, -7), prevFrom = addDays(t, -14);
  const managerIds = new Set(all(managersQ).map((r) => r.id));
  const staff = all(`SELECT u.id, u.name, u.email, u.last_login, u.created_at, r.name role FROM users u JOIN roles r ON r.id=u.role_id
    WHERE u.active=1 AND r.portal=0 AND u.is_demo=0 ORDER BY u.name`);
  const people = staff.map((u) => {
    const week = personWeek(u, from, t, t), prev = personWeek(u, prevFrom, from, t);
    const due = all(`SELECT id, full_name, followup_date FROM contacts WHERE agent_id=? AND is_customer=0 AND is_demo=0 AND followup_date IS NOT NULL AND followup_date<?
      ORDER BY followup_date LIMIT 5`, u.id, addDays(t, 7));
    return { id: u.id, name: u.name, email: u.email, role: u.role, manager: managerIds.has(u.id), last_login: u.last_login || null,
      days_away: daysSince(u.last_login, t), never_signed_in: !u.last_login, week, prev, score: total(week), prev_score: total(prev), due };
  });
  const sum = (key, which) => people.reduce((s, p) => s + p[which][key], 0);
  const totals = Object.fromEntries(SCORE_KEYS.concat('overdue').map((k) => [k, { now: sum(k, 'week'), prev: sum(k, 'prev') }]));
  const workspace = {
    leads: n('SELECT COUNT(*) n FROM contacts WHERE is_demo=0 AND is_customer=0'), customers: n('SELECT COUNT(*) n FROM contacts WHERE is_demo=0 AND is_customer=1'),
    properties: n('SELECT COUNT(*) n FROM properties WHERE is_demo=0'), sales: n("SELECT COUNT(*) n FROM sales WHERE is_demo=0 AND status<>'cancelled'"),
    leases: tbl('leases') ? n('SELECT COUNT(*) n FROM leases') : 0,
  };
  const signedIn = people.filter((p) => p.days_away != null && p.days_away <= 7).length;
  return { from, to: t, people, totals, workspace, signed_in: signedIn, staff: people.length,
    away: people.filter((p) => p.never_signed_in || p.days_away > 7).map((p) => ({ name: p.name, never: p.never_signed_in, days: p.days_away })),
    next: nextSteps({ workspace, people, signedIn }) };
}

/** Up to three concrete next steps, from what the workspace is missing. */
function nextSteps({ workspace, people, signedIn }) {
  const out = [];
  if (people.length > 1 && signedIn < people.length) out.push({ text: `${people.length - signedIn} of ${people.length} team members did not sign in this week. Share the app link and ask each of them to add one lead today.`, link: '/settings/users' });
  if (!workspace.properties) out.push({ text: 'No listings yet. Add your first properties so agents can share them with clients from the app.', link: '/properties' });
  if (!workspace.leads) out.push({ text: 'No leads yet. Import your existing list from Excel (Ask can read the sheet for you).', link: '/contacts' });
  if (!workspace.leases && getSetting('rentals_enabled') !== '0' && tbl('leases')) out.push({ text: 'Rentals are empty. Import your rent register so rent reminders go out by themselves.', link: '/rentals' });
  out.push({ text: 'Book a free online training session (Google Meet) for your team.', link: '/book-training' });
  return out.slice(0, 3);
}

// ---------------------------------------------------------------- the emails
const url = (t, path) => (isMultiTenant() ? `https://${t.custom_domain || `${t.slug}.${BASE_DOMAIN}`}${path}` : path);
const first = (name) => String(name || '').trim().split(/\s+/)[0] || 'there';
const fmtDate = (d) => { try { return new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }); } catch { return d; } };
const change = (now, prev) => (now === prev ? 'same as last week' : now > prev ? `up from ${prev}` : `down from ${prev}`);
const away = (p) => (p.never_signed_in ? 'never signed in' : p.days_away === 0 ? 'today' : p.days_away === 1 ? 'yesterday' : `${p.days_away} days ago`);

const sig = (tid, uid) => crypto.createHmac('sha256', secretsKey()).update(`digest-off:${tid}:${uid}`).digest('base64url').slice(0, 22);
export const digestOffToken = (tid, uid) => `${tid}.${uid}.${sig(tid, uid)}`;
export function readDigestOffToken(token) {
  const [tid, uid, s] = String(token || '').split('.');
  if (!/^\d+$/.test(tid || '') || !/^\d+$/.test(uid || '') || !s) return null;
  const want = sig(Number(tid), Number(uid));
  if (s.length !== want.length || !crypto.timingSafeEqual(Buffer.from(s), Buffer.from(want))) return null;
  return { tenantId: Number(tid), userId: Number(uid) };
}
const offUrl = (t, uid) => url(t, `/api/unsubscribe/weekly/${digestOffToken(t.id, uid)}`);
export const optedOut = () => { try { return new Set(JSON.parse(getSetting('weekly_digest_optout') || '[]').map(Number)); } catch { return new Set(); } };
export function optOut(userId) { const s = optedOut(); s.add(Number(userId)); setSetting('weekly_digest_optout', JSON.stringify([...s])); }

export function managerMail(tenant, w) {
  const range = `${fmtDate(w.from)} to ${fmtDate(addDays(w.to, -1))}`;
  const T = w.totals;
  const lines = [
    `Here is what your team did in Agentify ERP from ${range}.`,
    `${w.signed_in} of ${w.staff} team member${w.staff === 1 ? '' : 's'} signed in this week.`,
    `New leads: ${T.leads.now} (${change(T.leads.now, T.leads.prev)}). Follow-ups done: ${T.followups.now} (${change(T.followups.now, T.followups.prev)}). Visits: ${T.visits.now}. Listings added: ${T.properties.now}. Sales: ${T.sales.now}.`,
    T.overdue.now ? `${T.overdue.now} follow-up${T.overdue.now === 1 ? ' is' : 's are'} overdue across the team.` : 'No follow-ups are overdue.',
  ];
  const ranked = [...w.people].sort((a, b) => b.score - a.score || (a.days_away ?? 1e9) - (b.days_away ?? 1e9));
  const top = ranked.find((p) => p.score > 0);
  if (top) lines.push(`Most active this week: ${top.name} (${top.score} updates). A quick thank-you in the team group goes a long way.`);
  if (w.away.length) lines.push(`Not signed in this week: ${w.away.map((a) => `${a.name} (${a.never ? 'never' : `${a.days} days`})`).join(', ')}.`);
  w.next.forEach((s, i) => lines.push(`${i === 0 ? 'Next steps: ' : ''}${i + 1}. ${s.text}`));
  const table = { head: ['Team member', 'Last sign-in', 'Leads', 'Follow-ups', 'Visits', 'Sales', 'Overdue'],
    rows: ranked.map((p) => [p.name, away(p), p.week.leads, p.week.followups, p.week.visits, p.week.sales, p.week.overdue]) };
  return { subject: `${tenant.name}: your team's week (${w.signed_in}/${w.staff} active, ${T.leads.now} new leads)`, heading: 'Your team this week', lines, table,
    button: { label: 'Open team goals', url: url(tenant, '/goals') } };
}

export function agentMail(tenant, w, p) {
  const k = p.week;
  const lines = [`Hi ${first(p.name)}, here is your week in ${tenant.name}'s Agentify ERP.`];
  if (p.never_signed_in) lines.push('You have not signed in yet. Your login is ready: open the link below, or install the Agentify ERP app from Google Play and sign in with this email address.');
  else if (p.days_away > 7) lines.push(`Your last sign-in was ${p.days_away} days ago. Your leads and follow-ups are waiting for you.`);
  lines.push(`This week: ${k.leads} new lead${k.leads === 1 ? '' : 's'}, ${k.followups} follow-up${k.followups === 1 ? '' : 's'} done, ${k.visits} visit${k.visits === 1 ? '' : 's'}, ${k.sales} sale${k.sales === 1 ? '' : 's'} (${p.score} updates, ${change(p.score, p.prev_score)}).`);
  if (k.overdue) lines.push(`${k.overdue} follow-up${k.overdue === 1 ? ' is' : 's are'} overdue. Clearing them first is the fastest way to win back a warm client.`);
  if (p.due.length) lines.push(`Call next: ${p.due.map((c) => `${c.full_name} (${c.followup_date < w.to ? 'overdue' : fmtDate(c.followup_date)})`).join(', ')}.`);
  if (!p.score) lines.push('Goal for this week: add one new lead and log one follow-up every working day. It takes two minutes in the app.');
  else if (p.score > p.prev_score) lines.push('You are ahead of last week. Keep it going.');
  lines.push('Not sure how to do something? Tap Ask in the app and type your question in English or Urdu.');
  return { subject: p.never_signed_in || p.days_away > 7 ? `${first(p.name)}, your ${tenant.name} leads are waiting` : `${first(p.name)}, your week: ${k.leads} leads, ${k.followups} follow-ups`,
    heading: 'Your week', lines, button: { label: k.overdue ? 'Open my follow-ups' : 'Open Agentify ERP', url: url(tenant, k.overdue ? '/goals' : '/') } };
}

const render = (tenant, m, uid) => layout({ brand: 'tenant', heading: m.heading, lines: m.lines, table: m.table, button: m.button,
  footer: 'You get this weekly summary because you have a staff login in this workspace.',
  unsubscribe: uid ? { url: offUrl(tenant, uid), label: 'Stop my weekly summary' } : undefined });

/** Every email a workspace would get this week, without sending: used by the console preview and by the runner. */
export function buildDigest(tenant, { on } = {}) {
  return withTenant(tenant, () => {
    const w = teamWeek({ on });
    const off = optedOut();
    const managers = w.people.filter((p) => p.manager && p.email);
    const agents = w.people.filter((p) => !p.manager && p.email);
    const mm = managerMail(tenant, w);
    return {
      week: w,
      managers: managers.map((p) => ({ user_id: p.id, name: p.name, to: p.email, opted_out: off.has(p.id), subject: mm.subject, ...render(tenant, mm, p.id) })),
      agents: agents.map((p) => { const m = agentMail(tenant, w, p); return { user_id: p.id, name: p.name, to: p.email, opted_out: off.has(p.id), subject: m.subject, ...render(tenant, m, p.id) }; }),
    };
  });
}

const prefsOf = (t) => { try { return JSON.parse(t.email_prefs || '{}') || {}; } catch { return {}; } };
const localParts = (ms, tz) => {
  try {
    const f = new Intl.DateTimeFormat('en-GB', { weekday: 'short', hour: '2-digit', hourCycle: 'h23', timeZone: tz || 'Asia/Karachi' }).formatToParts(new Date(ms));
    return { day: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(f.find((x) => x.type === 'weekday').value), hour: Number(f.find((x) => x.type === 'hour').value) };
  } catch { const d = new Date(ms); return { day: d.getUTCDay(), hour: d.getUTCHours() }; }
};
/** True when this workspace should get this week's emails now. Pure, for tests. */
export function isDue({ tenant, config, nowMs }) {
  if (!config.enabled) return false;
  if (config.only?.length && !config.only.includes(tenant.id)) return false;
  if (tenant.is_legacy || tenant.status !== 'active' || tenant.product === 'website') return false;
  if (['expired', 'canceled', 'cancelled'].includes(tenant.subscription_status)) return false;
  if (prefsOf(tenant).weekly_digest === false) return false;
  const l = localParts(nowMs, tenant.timezone);
  return l.day === config.weekday && l.hour >= config.hour && l.hour < 21;
}

/** One pass over every workspace (hourly): sends at most one email per person per week. */
export async function runWeeklyDigest({ nowMs = Date.now() } = {}) {
  const config = digestConfig();
  const out = { checked: 0, sent: 0 };
  if (!config.enabled) return out;
  const pdb = platformDb();
  for (const t of listTenants()) {
    if (!isDue({ tenant: t, config, nowMs })) continue;
    out.checked += 1;
    try {
      const d = buildDigest(t);
      const week = d.week.to;
      const list = [...(config.managers ? d.managers : []), ...(config.agents ? d.agents : [])];
      for (const m of list) {
        if (m.opted_out) continue;
        if (!pdb.prepare("INSERT OR IGNORE INTO lifecycle_notices(tenant_id,kind,ref) VALUES(?,?,?)").run(t.id, 'digest', `${week}:${m.user_id}`).changes) continue;
        await sendMail({ type: 'digest', to: m.to, workspaceId: t.id, subject: m.subject, text: m.text, html: m.html });
        out.sent += 1;
      }
    } catch (e) { console.error(`[weekly digest ${t.slug}]`, e.message); }
  }
  return out;
}

export const WEEKDAYS = DAYS;
