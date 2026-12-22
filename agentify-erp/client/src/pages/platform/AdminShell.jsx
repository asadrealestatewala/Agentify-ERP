// Layout of the super admin console: collapsible left sidebar (drawer on small screens), top bar with global search,
// notifications and quick actions, and the signed-in admin at the bottom of the sidebar.
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import Icon from '../../components/Icon.jsx';
import LogoMark from '../../components/LogoMark.jsx';
import { Empty, Menu } from '../../components/ui.jsx';
import { api } from '../../api.js';
import { APP_VERSION } from '../../appVersion.js';
import './admin.css';

export const A = '/api/platform/admin';
const store = {
  get: (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage blocked */ } },
};

/** The signed-in console user (role, permissions), for hiding what their role cannot use. The server checks again. */
export const MeContext = createContext({ permissions: [] });
export const useCan = () => { const me = useContext(MeContext); return (perm) => perm === 'self' || me.permissions?.includes(perm); };
/** Shown instead of a page the user's role does not include. */
export function Allowed({ perm, children }) {
  const can = useCan();
  return can(perm) ? children : <Empty title="You do not have access to this page" hint="Your role does not include it. Ask a Super Admin if you need it." />;
}

/** Navigation: sections hold pages; each page is a hub whose tabs are the screens that used to be separate menu items.
 *  A tab is [label, path, permission]. Pages and tabs the signed-in user cannot use are hidden. Every old address still works. */
export const NAV = [
  { section: 'Start', pages: [
    { key: 'overview', label: 'Today', icon: 'dashboard', tabs: [['Today', '/platform', 'dashboard.view'], ['Alerts', '/platform/notifications', 'dashboard.view'], ["What's new", '/platform/whats-new', 'self']] },
  ] },
  { section: 'Clients', pages: [
    { key: 'ws', label: 'Workspaces', icon: 'building', tabs: [['Workspaces', '/platform/workspaces', 'workspaces.view'], ['Renewals & expiry', '/platform/expiry', 'workspaces.view'], ['Brands', '/platform/brands', 'workspaces.view'], ['Partner certificates', '/platform/certificates', 'workspaces.view']] },
    { key: 'field', label: 'Field sales', icon: 'map', tabs: [['My field sales', '/platform/field-sales', 'fieldsales.own'], ['Field team', '/platform/field-sales/team', 'fieldsales.manage']] },
    { key: 'leads', label: 'Leads & reviews', icon: 'user', tabs: [['Demo requests', '/platform/demo-requests', 'workspaces.view'], ['Customer reviews', '/platform/reviews', 'content.manage'], ['Client feedback', '/platform/feedback', 'workspaces.view']] },
  ] },
  { section: 'Revenue', pages: [
    { key: 'billing', label: 'Billing', icon: 'wallet', tabs: [['Transactions & invoices', '/platform/transactions', 'billing.view'], ['Client invoices', '/platform/billing/invoices', 'billing.view'], ['Bookings', '/platform/billing/bookings', 'billing.view'], ['Payment approvals', '/platform/payments', 'billing.view'], ['Reconciliation', '/platform/reconciliation', 'billing.view'], ['Billing mail', '/platform/billing/mail', 'billing.view'], ['Paddle', '/platform/billing/paddle', 'billing.configure'], ['Stripe', '/platform/billing/stripe', 'billing.configure'], ['Payment gateways', '/platform/billing/gateways', 'billing.configure'], ['Local accounts', '/platform/billing/accounts', 'billing.view']] },
    { key: 'plans', label: 'Plans', icon: 'layers', tabs: [['Plans, add-ons & coupons', '/platform/plans', 'billing.view'], ['Plan margins', '/platform/plans/margin', 'billing.view'], ['Launch offer', '/platform/plans/launch-offer', 'billing.view'], ['Storage & quotas', '/platform/storage', 'billing.view'], ['Subscription history', '/platform/subscriptions/history', 'billing.view']] },
    { key: 'reports', label: 'Reports', icon: 'chart', tabs: [['Platform report', '/platform/report', 'dashboard.view'], ['Revenue & subscriptions', '/platform/finance', 'finance.view'], ['AI', '/platform/ai-usage', 'finance.view'], ['Cost & profit', '/platform/profit', 'finance.view'], ['Website analytics', '/platform/analytics', 'analytics.view'], ['Reports & exports', '/platform/reports', 'dashboard.view']] },
  ] },
  { section: 'Marketing & help', pages: [
    { key: 'website', label: 'Website & content', icon: 'globe', tabs: [['Landing page editor', '/platform/website/visual', 'content.manage'], ['Content, partners & legal', '/platform/website', 'content.manage'], ['Free websites', '/platform/free-sites', 'system.view'], ['Content calendar', '/platform/content', 'content.calendar'], ['Blog agent', '/platform/blog-agent', 'content.manage'], ['Social posting', '/platform/social-posting', 'finance.view'], ['Announcements & releases', '/platform/announcements', 'dashboard.view']] },
    { key: 'support', label: 'Support', icon: 'chat', tabs: [['Support desk', '/platform/support', 'support.manage'], ['Sessions calendar', '/platform/support/sessions', 'bookings.view'], ['Support knowledge', '/platform/support-knowledge', 'system.view']] },
    { key: 'mailbox', label: 'Mailbox', icon: 'mail', tabs: [['Inbox', '/platform/mailbox', 'mailbox.manage'], ['Sent log', '/platform/mailbox/sent', 'mailbox.manage'], ['Settings', '/platform/mailbox/settings', 'mailbox.manage'], ['Workspace email', '/platform/email', 'system.view']] },
  ] },
  { section: 'Platform', pages: [
    { key: 'health', label: 'Health & backups', icon: 'bolt', tabs: [['System health', '/platform/health', 'system.view'], ['Maintenance & errors', '/platform/maintenance', 'system.view'], ['Backups', '/platform/backups', 'system.view']] },
    { key: 'setup', label: 'Setup', icon: 'settings', tabs: [['Platform setup', '/platform/setup', 'system.view'], ['Integrations', '/platform/integrations', 'system.view'], ['Regions', '/platform/regions', 'regions.support'], ['Mobile app', '/platform/mobile-app', 'system.view'], ['Template library', '/platform/library', 'library.manage'], ['Training videos', '/platform/training-videos', 'system.view']] },
    { key: 'team', label: 'Team & security', icon: 'shield', tabs: [['Console users & roles', '/platform/admins', 'admins.manage'], ['Two-factor sign-in', '/platform/security', 'self'], ['Active sessions', '/platform/security/sessions', 'self'], ['Sign-in history', '/platform/security/logins', 'audit.view'], ['Email safety', '/platform/security/email', 'system.view']] },
    { key: 'audit', label: 'Audit log', icon: 'history', tabs: [['Audit log', '/platform/audit', 'audit.view']] },
  ] },
];

/** How well a tab's address matches the current page: 0 = no match, longer matching address = better. */
const score = (loc, to) => {
  const p = to.split('?')[0];
  const here = loc.pathname.replace(/\/$/, '') || '/';
  if (p === '/platform') return here === '/platform' ? 1 : 0;
  if (here === p) return 1000 + p.length;
  return here.startsWith(`${p}/`) ? p.length : 0;
};
const bestTab = (loc, tabs) => tabs.reduce((best, t, i) => { const sc = score(loc, t[1]); return sc > best.sc ? { i, sc } : best; }, { i: -1, sc: 0 }).i;

function GlobalSearch() {
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const [res, setRes] = useState(null);
  const [open, setOpen] = useState(false);
  const box = useRef(null);
  useEffect(() => {
    if (q.trim().length < 2) { setRes(null); return undefined; }
    const t = setTimeout(() => api.get(`${A}/search?q=${encodeURIComponent(q.trim())}`).then(setRes).catch(() => setRes([])), 250);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => { const h = (e) => { if (!box.current?.contains(e.target)) setOpen(false); }; document.addEventListener('mousedown', h); return () => document.removeEventListener('mousedown', h); }, []);
  useEffect(() => { const h = (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); box.current?.querySelector('input')?.focus(); } }; window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h); }, []);
  const go = (link) => { setOpen(false); setQ(''); nav(link); };
  return (
    <div className="pa-search" ref={box}>
      <Icon name="search" size={16} />
      <input value={q} onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} placeholder="Search workspaces, owners, invoices, references…  (Ctrl+K)" aria-label="Global search"
        onKeyDown={(e) => { if (e.key === 'Escape') setOpen(false); if (e.key === 'Enter' && res?.[0]) go(res[0].link); }} />
      {open && res && (
        <div className="pa-pop" role="listbox">
          {!res.length ? <div className="pa-pop-item muted">No matches for “{q}”</div> : res.map((r, i) => (
            <button key={i} className="pa-pop-item" onClick={() => go(r.link)}><span className="pa-type">{r.type}</span>{r.title}<small>{r.sub}</small></button>
          ))}
        </div>
      )}
    </div>
  );
}

function Bell() {
  const nav = useNavigate();
  const [d, setD] = useState(null);
  const [open, setOpen] = useState(false);
  const box = useRef(null);
  const load = useCallback(() => api.get(`${A}/notifications`).then(setD).catch(() => {}), []);
  useEffect(() => { load(); const t = setInterval(load, 120_000); return () => clearInterval(t); }, [load]);
  useEffect(() => { const h = (e) => { if (!box.current?.contains(e.target)) setOpen(false); }; document.addEventListener('mousedown', h); return () => document.removeEventListener('mousedown', h); }, []);
  useEffect(() => { const h = () => load(); window.addEventListener('pa:notifications', h); return () => window.removeEventListener('pa:notifications', h); }, [load]);
  const openItem = async (n) => { setOpen(false); if (!n.read) { try { await api.post(`${A}/notifications/read`, { ids: [n.id] }); } catch { /* ignore */ } load(); } if (n.link) nav(n.link); };
  return (
    <div style={{ position: 'relative' }} ref={box}>
      <button className="pa-icon-btn" onClick={() => setOpen((o) => !o)} aria-label={`Notifications${d?.unread ? `, ${d.unread} unread` : ''}`}><Icon name="bell" size={17} />{!!d?.unread && <span className="dot">{d.unread > 99 ? '99+' : d.unread}</span>}</button>
      {open && (
        <div className="pa-pop right">
          <div className="pa-pop-item" style={{ display: 'flex', justifyContent: 'space-between', cursor: 'default' }}><b>Alerts</b>
            {!!d?.unread && <button className="btn sm ghost" onClick={async () => { await api.post(`${A}/notifications/read`, { ids: 'all' }); load(); }}>Mark all read</button>}</div>
          {!d?.items?.length ? <div className="pa-pop-item muted">Nothing needs your attention.</div> : d.items.slice(0, 8).map((n) => (
            <button key={n.id} className="pa-pop-item" onClick={() => openItem(n)} style={{ fontWeight: n.read ? 400 : 600 }}><span className={`pa-sev ${n.severity}`} />{n.title}<small>{n.body}</small></button>
          ))}
          <button className="pa-pop-item" style={{ textAlign: 'center', color: 'var(--pa-accent-d)' }} onClick={() => { setOpen(false); nav('/platform/notifications'); }}>View all alerts</button>
        </div>
      )}
    </div>
  );
}

export default function AdminShell({ me, onSignOut, onChangePassword, children }) {
  const loc = useLocation();
  const can = (perm) => perm === 'self' || me.permissions?.includes(perm);
  // sections > pages > tabs, keeping only what this user's role allows
  const nav_ = NAV.map((sec) => ({ ...sec, pages: sec.pages.map((pg) => ({ ...pg, tabs: pg.tabs.filter(([, , perm]) => can(perm)) })).filter((pg) => pg.tabs.length) })).filter((sec) => sec.pages.length);
  const allPages = nav_.flatMap((sec) => sec.pages);
  const curPage = allPages.map((pg) => ({ pg, i: bestTab(loc, pg.tabs) })).filter((x) => x.i >= 0).sort((x, y) => score(loc, y.pg.tabs[y.i][1]) - score(loc, x.pg.tabs[x.i][1]))[0];
  const nav = useNavigate();
  const [collapsed, setCollapsed] = useState(() => store.get('pa-collapsed', false));
  const [mobile, setMobile] = useState(false);
  useEffect(() => { store.set('pa-collapsed', collapsed); }, [collapsed]);
  useEffect(() => { setMobile(false); }, [loc.pathname, loc.search]);
  const initials = (me.name || me.email || '?').split(/[\s@.]+/).filter(Boolean).slice(0, 2).map((s) => s[0].toUpperCase()).join('');
  return (
    <div className={`pa ${collapsed ? 'collapsed' : ''} ${mobile ? 'mobile-open' : ''}`}>
      <div className="pa-scrim" onClick={() => setMobile(false)} />
      <aside className="pa-side" aria-label="Super admin navigation">
        <div className="pa-brand"><div className="pa-logo"><LogoMark size={36} title="Agentify ERP" /></div><div className="pa-brand-text"><b>AGENTIFY</b><small>ERP · Super Admin</small></div></div>
        <nav className="pa-nav">
          {nav_.map((sec) => (
            <div key={sec.section} className="pa-sec">
              <div className="pa-sec-label">{sec.section}</div>
              {sec.pages.map((pg) => {
                const on = curPage?.pg.key === pg.key;
                return <Link key={pg.key} to={pg.tabs[0][1]} className={`pa-link ${on ? 'active' : ''}`} title={collapsed ? pg.label : undefined} aria-current={on ? 'page' : undefined}><Icon name={pg.icon} size={18} /><span className="pa-label">{pg.label}</span></Link>;
              })}
            </div>
          ))}
        </nav>
        <button className="pa-link pa-collapse" onClick={() => setCollapsed((c) => !c)} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}><Icon name={collapsed ? 'chevR' : 'chevL'} size={16} /><span className="pa-label">Collapse sidebar</span></button>
        <div className="pa-me">
          <Menu align="left" trigger={<button className="pa-avatar" style={{ border: 0, cursor: 'pointer' }} aria-label="Account menu">{initials}</button>}>
            <button onClick={onChangePassword}>Change password</button>
            <button onClick={() => nav('/platform/security')}>Two-factor sign-in</button>
            <button onClick={() => nav('/platform/security/sessions')}>My sessions</button>
            <button className="danger" onClick={onSignOut}>Sign out</button>
          </Menu>
          <div className="pa-me-text"><b>{me.name || 'Console user'}</b><small>{me.role_label || me.email} · {APP_VERSION}</small></div>
          <button className="pa-link" style={{ width: 'auto', padding: 6 }} onClick={onSignOut} title="Sign out" aria-label="Sign out"><Icon name="logout" size={16} /></button>
        </div>
      </aside>
      <div className="pa-main">
        <header className="pa-top">
          <button className="pa-icon-btn pa-hamburger" onClick={() => setMobile(true)} aria-label="Open navigation"><Icon name="menu" size={18} /></button>
          {can('dashboard.view') ? <GlobalSearch /> : <div style={{ flex: 1 }} />}
          <div style={{ marginLeft: 'auto', display: 'flex', gap: 8, alignItems: 'center' }}>
            <Menu trigger={<button className="btn primary sm"><Icon name="plus" size={14} /> <span className="pa-hide-sm">Quick actions</span></button>}>
              {can('workspaces.create') && <button onClick={() => nav('/platform/workspaces?new=1')}>New workspace</button>}
              {can('billing.view') && <button onClick={() => nav('/platform/payments')}>Review payments</button>}
              {can('workspaces.view') && <button onClick={() => nav('/platform/expiry')}>Renewals & expiry</button>}
              {can('system.manage') && <button onClick={() => nav('/platform/backups')}>Back up now</button>}
            </Menu>
            {can('dashboard.view') && <Bell />}
          </div>
        </header>
        <main className="pa-content">
          {me.maintenance && <div className="alert warn" style={{ marginBottom: 12 }} role="status">Maintenance mode is on: every workspace is closed to customers. <Link to="/platform/maintenance">Manage</Link></div>}
          {me.mfa_setup_needed && <div className="alert err" style={{ marginBottom: 12 }} role="alert">Two-factor sign-in is required for console users. Set it up to use the rest of the console. <Link to="/platform/security">Set up now</Link></div>}
          {curPage && curPage.pg.tabs.length > 1 && (
            <nav className="pa-tabs" aria-label={`${curPage.pg.label} sections`}>
              {curPage.pg.tabs.map(([label, to], i) => <Link key={to} to={to} className={`pa-tab ${i === curPage.i ? 'active' : ''}`} aria-current={i === curPage.i ? 'page' : undefined}>{label}</Link>)}
            </nav>
          )}
          <MeContext.Provider value={me}>{children}</MeContext.Provider>
        </main>
      </div>
    </div>
  );
}

export function PageTitle({ title, sub, children }) {
  useEffect(() => { document.title = `${title} · Agentify Super Admin`; }, [title]);
  return <div className="pa-head"><div><h1>{title}</h1>{sub && <p>{sub}</p>}</div>{children && <div className="pa-range">{children}</div>}</div>;
}
