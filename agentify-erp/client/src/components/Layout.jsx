import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import Icon from './Icon.jsx';
import LogoMark from './LogoMark.jsx';
import { Avatar, Loading } from './ui.jsx';
import Assistant from './Assistant.jsx';
import ProductTour from './ProductTour.jsx';
import Appearance from './Appearance.jsx';
import GetAppButton from './GetAppButton.jsx';
import { inNativeApp } from '../installApp.js';
import CommandPalette from './CommandPalette.jsx';
import OfflineBar from './OfflineBar.jsx';
import { warmOffline } from '../offlineWarm.js';
import { DraftsBar } from './Drafts.jsx';
import { NotificationBell } from './Notifications.jsx';
import { api, fileUrl } from '../api.js';
import { useAuth, useFetch, useMeta, useToast } from '../context.jsx';
import MenuCustomiser from './MenuCustomiser.jsx';
import '../menu.css';
import { applyMenu, menuPages } from '../menuLayout.js';
import { effectiveMenu } from '../../../shared/menuPrefs.js';
import { useBrand } from '../brand.js';
import { BillingBanner, VerifyBanner } from '../pages/Billing.jsx';
import Announcements from './Announcements.jsx';
import { getRegion } from '../format.js';
import { t } from '../i18n.js';
import { FieldSharingBadge } from '../pages/FieldLocation.jsx';
import { bindUser } from '../fieldLocation.js';
import { setBackHome } from '../backNav.js';
import BackLayer from './BackLayer.jsx';
import { APP_VERSION } from '../appVersion.js';

// [label, path, perm module (view)]
const NAV = [
  { label: 'Dashboard', icon: 'dashboard', to: '/', module: 'dashboard' },
  { label: 'My Space', icon: 'user', always: true, children: [['My Profile', '/my/profile'], ['My Attendance', '/my/attendance'], ['My Leave', '/my/leave'], ['My Payroll', '/my/payroll'], ['My Tasks', '/my/tasks'], ['My Onboarding', '/my/onboarding'], ['My Location', '/my/location', 'field:me'], ['Field Coverage', '/field', 'field:team'], ['Security', '/my/security'], ['Install the app', '/my/install-app']] },
  { label: "What's new", icon: 'bolt', to: '/whats-new', always: true },
  { label: 'Content Calendar', icon: 'calendar', to: '/content', module: 'content' },
  { label: 'CRM', icon: 'users', module: 'crm', children: [
    ['Contacts', '/contacts'], ['Leads', '/leads'], ['Smart Lists', '/smart-lists'], ['Sales Pipeline', '/pipeline'], ['Tasks', '/tasks'], ['Notes', '/notes'],
    ['Appointments', '/appointments'], ['Follow-up Sequences', '/sequences'], ['Lead Conversion', '/leads/conversion'], ['Lead Scoring', '/leads/scoring'], ['Goals & Rewards', '/goals'], ['Sales Agents', '/agents'], ['Commissions', '/commissions', 'commissions'] ] },
  { label: 'Dialer', icon: 'phone', to: '/dialer', module: 'crm' },
  { label: 'WhatsApp', icon: 'chat', to: '/whatsapp', module: 'crm' },
  { label: 'Email', icon: 'mail', module: 'crm', children: [['Inbox', '/inbox'], ['Campaigns', '/email/campaigns', 'crm:manage'], ['Templates', '/email/templates', 'crm:manage'], ['Email Reports', '/email/reports']] },
  { label: 'Meetings', icon: 'calendar', to: '/meetings', module: 'crm' },
  { label: 'Recordings', icon: 'file', to: '/recordings', module: 'crm' },
  { label: 'AI Studio', icon: 'star', to: '/ai-studio', module: 'crm' },
  { label: 'Creative Studio', icon: 'star', to: '/creative', module: 'content', creative: true },
  { label: 'Training videos', icon: 'video', to: '/training', always: true },
  { label: 'Help & Support', icon: 'help', to: '/support', always: true },
  { label: 'Book training', icon: 'calendar', to: '/book-training', always: true },
  { label: 'Mortgage', icon: 'card', to: '/mortgage', module: 'crm', flag: 'mortgage' },
  { label: 'Documents', icon: 'file', to: '/documents', module: 'crm', flag: 'templates' },
  { label: 'Construction', icon: 'hardhat', module: 'construction', product: 'construction', children: [
    ['Overview & projects', '/construction'], ['Estimates', '/construction/estimates'], ['Purchase orders', '/construction/purchase-orders'], ['Materials & stock', '/construction/materials'], ['Subcontracts', '/construction/subcontracts'] ] },
  { label: 'Properties', icon: 'building', module: 'properties', product: 'real_estate', children: [
    ['Inventory', '/properties'], ['Listing Approvals', '/listings/approvals', 'listings'], ['Add Property', '/properties/new', 'properties:create'], ['Featured Properties', '/properties/featured'], ['Draft Properties', '/properties/draft', 'properties:edit'],
    ['Sold Properties', '/properties/sold'], ['Reserved Properties', '/properties/reserved'], ['Property Types', '/properties/types', 'settings'] ] },
  { label: 'Projects', icon: 'hardhat', module: 'projects', children: [
    ['All Projects', '/projects'], ['Development Projects', '/projects/development'], ['Construction Projects', '/projects/construction'], ['Project Units', '/projects/units'], ['Development Updates', '/projects/updates'], ['Project Financials', '/projects/financials', 'accounting'], ['Plot Map', '/projects/map'] ] },
  { label: 'Customers', icon: 'badge', module: 'customers', children: [
    ['All Customers', '/customers'], ['Active Customers', '/customers/active'], ['Buyers', '/customers/buyers'], ['Installment Customers', '/customers/installment'],
    ['Sales & Bookings', '/sales', 'sales'], ['Token & Bayana', '/sales/deals', 'sales'], ['Agreements', '/agreements', 'sales'], ['Allotment Letters', '/sales/allotment-letters', 'sales'], ['Construction Contracts', '/sales/construction', 'sales'], ['Customer Portal', '/customers/portal', 'customers:edit'], ['Portal Promotions', '/customers/promos', 'customers:edit'], ['Support Center', '/customers/support'], ['Launch Notices', '/customers/notices', 'customers:edit'] ] },
  { label: 'Accounting', icon: 'wallet', module: 'accounting', children: [
    ['Dashboard', '/accounting'], ['Chart of Accounts', '/accounting/coa'], ['Receipt Vouchers', '/receipts', 'payments'], ['Expense Vouchers', '/expenses'], ['Recurring Bills', '/accounting/bills'], ['Asset Library', '/assets'],
    ['Income Statement', '/accounting/income-statement'], ['Balance Sheet', '/accounting/balance-sheet'], ['Account Statement', '/accounting/statement'], ['Cash / Till', '/accounting/treasury'], ['Bank Accounts', '/accounting/banks'], ['Journal / Transactions', '/accounting/journals'] ] },
  { label: 'Payments', icon: 'card', module: 'payments', children: [
    ['Customer Payment Reports', '/payments/claims'], ['Installments', '/payments/installments'], ['Advance Payments', '/payments/advance'], ['Balloon Payments', '/payments/balloon'], ['Receivables', '/payments/receivables'], ['Payment History', '/payments/history'] ] },
  { label: 'Rentals', icon: 'home', module: 'payments', product: 'real_estate', children: [
    ['Rent Overview', '/rentals'], ['Rent Register', '/rentals/register'], ['Leases & Tenants', '/rentals/leases'], ['Agreements', '/agreements'], ['Owners', '/rentals/owners'], ['Rent Payments', '/rentals/payments'], ['Rent Settings', '/rentals/settings'] ] },
  { label: 'Developers', icon: 'building', module: 'developers', children: [['Developers', '/developers']] },
  { label: 'Vendors', icon: 'truck', module: 'vendors', children: [
    ['Vendors', '/vendors'], ['Tenders & Bids', '/vendors/tenders'], ['Vendor Ledger', '/vendors/ledger'], ['Purchases', '/vendors/purchases'], ['Credit Book', '/vendors/credit-book'] ] },
  { label: 'HRM', icon: 'briefcase', module: 'hrm', children: [
    ['Employees', '/hrm/employees'], ['Employee Documents', '/hrm/documents'], ['Salary', '/hrm/salary'], ['Bonuses', '/hrm/bonuses'], ['Attendance', '/hrm/attendance'],
    ['Office Hours & Shifts', '/hrm/shifts'], ['Leave', '/hrm/leave'], ['Onboarding', '/hrm/onboarding'], ['Assets Library', '/assets'], ['Recruitment', '/hrm/recruitment'], ['HR Reports', '/hrm/reports'] ] },
  { label: 'Website', icon: 'globe', module: 'website', children: [
    ['Website Editor', '/website'], ['SEO Manager', '/website/seo', 'seo'], ['Website Assistant', '/website/assistant', 'website'], ['Add Property', '/properties/new', 'properties:create'], ['Featured Properties', '/properties/featured'] ] },
  { label: 'Reports', icon: 'chart', module: 'reports', children: [
    ['Sales Reports', '/reports/Sales'], ['CRM Reports', '/reports/CRM'], ['Property Reports', '/reports/Property'], ['Project Reports', '/reports/Project'],
    ['Financial Reports', '/reports/Financial', 'accounting'], ['Vendor Reports', '/reports/Vendor', 'vendors'], ['Employee Reports', '/reports/Employee', 'hrm'], ['Commission Reports', '/reports/Sales'] ] },
  { label: 'Settings', icon: 'settings', module: 'settings', children: [
    ['Users', '/settings/users'], ['Integrations', '/settings/integrations'], ['Website Integrations', '/settings/website-integrations', 'website'], ['Plan & Billing', '/settings/billing'], ['Roles & Permissions', '/settings/roles'], ['Custom Fields', '/settings/custom-fields'], ['Property Settings', '/settings/property'],
    ['Payment Methods', '/settings/payment-methods'], ['Payment Gateways', '/settings/payment-gateways'], ['Email', '/settings/email'], ['WhatsApp', '/settings/whatsapp'], ['Lead Routing', '/settings/lead-routing', 'crm'], ['Lead Stages', '/settings/lead-stages'], ['Categories & Lists', '/settings/categories'], ['Commission Rules', '/settings/commission-rules'], ['Receipts & Branding', '/settings/branding'], ['Notifications', '/settings/notifications'], ['System Settings', '/settings/system'], ['Delete Requests', '/delete-requests'], ['Backup & Restore', '/settings/backup'], ['Audit Log', '/settings/audit'] ] },
];

/** Menu items the plan can switch off (plan.allowances.flags in services/plans.js FEATURE_GATES). Hidden here for tidiness; the server refuses them either way. */
const GROUP_FEATURE = { Rentals: 'rentals', Accounting: 'vouchers', Reports: 'reports', Website: 'website', Developers: 'developer_portal', Projects: 'project_inventory', WhatsApp: 'whatsapp', Email: 'tenant_email', 'Creative Studio': 'ai', 'AI Studio': 'ai' };
const PATH_FEATURE = { '/payments/installments': 'installments', '/receipts': 'receipts', '/settings/email': 'tenant_email', '/settings/whatsapp': 'whatsapp', '/leads/scoring': 'lead_scoring', '/my/location': 'field_location', '/field': 'field_location' };

/** Pages that belong to the Real Estate product only (the server refuses them for other workspaces too). */
/** Menu pages that only make sense for one kind of project (Settings > Project types). */
const KIND_PATHS = { '/projects/construction': 'construction', '/sales/construction': 'construction', '/projects/development': 'development', '/projects/units': 'development', '/projects/updates': 'development', '/projects/map': 'development' };
const PRODUCT_PATHS = { '/listings/approvals': 'real_estate', '/projects/map': 'real_estate', '/properties/new': 'real_estate', '/properties/featured': 'real_estate' };

function useAllowed() {
  const { can, user } = useAuth();
  const ok = (spec, fallbackModule) => {
    if (!spec) return can(fallbackModule, 'view');
    if (spec === 'crm:manage') return can('crm', 'edit') && !user?.own_scope; // campaigns and templates are for managers
    const [m, a = 'view'] = spec.split(':');
    return can(m, a);
  };
  return ok;
}

/** The menu groups this person may see (role permissions, plan, product, region). `ok` can be swapped to preview another role's menu. */
/** Top-bar envelope with the number of unread email conversations (only where email is on for the plan and the person sees CRM). */
function EmailInboxButton() {
  const { can } = useAuth();
  const ent = useFetch('/api/billing/status').data;
  const on = can('crm', 'view') && ent && ent.limits?.flags?.tenant_email !== false;
  const [unread, setUnread] = useState(0);
  useEffect(() => {
    if (!on) return undefined;
    let live = true;
    const load = () => api.get('/api/email/unread').then((d) => { if (live) setUnread(d.unread || 0); }).catch(() => {});
    load();
    const t = setInterval(load, 60000);
    window.addEventListener('erp:email-read', load);
    return () => { live = false; clearInterval(t); window.removeEventListener('erp:email-read', load); };
  }, [on]);
  if (!on) return null;
  return (
    <Link to="/inbox" className="icon-btn bell no-print" data-tour="email-inbox-button" aria-label={`Email inbox${unread ? `, ${unread} unread` : ''}`} title="Email inbox">
      <Icon name="mail" />{unread > 0 && <span className="badge-dot">{unread > 9 ? '9+' : unread}</span>}
    </Link>
  );
}

export function useNavGroups(ok) {
  const ent = useFetch('/api/billing/status').data;
  const creativeSt = useFetch('/api/creative/status').data; // the menu item always shows when this loads; the page itself says why Creative Studio is unavailable
  const fieldMe = useFetch('/api/field/me').data; // missing (error) when the plan has no field module: both links stay hidden
  const fieldOk = (spec) => (spec === 'field:me' ? !!fieldMe && (fieldMe.settings.enabled || fieldMe.status.location) : spec === 'field:team' ? !!fieldMe?.can_view_team : true);
  const products = ent?.products || null; // null while loading: show everything rather than flicker
  const hasProduct = (pr) => !pr || !products || products.includes(pr);
  const kinds = ent?.project_kinds || null;
  const hasKind = (k) => !k || !kinds || kinds[k] !== false;
  const planFlags = ent?.limits?.flags || null; // null (older plans, trials) = nothing switched off
  const featOk = (f) => !f || !planFlags || planFlags[f] !== false;

  // a free website account sees the website builder and its settings only (the server refuses everything else too)
  const siteOnly = ent?.product === 'website';
  const SITE_ONLY_PATHS = new Set(['/website', '/website/seo', '/website/assistant', '/settings/website-integrations', '/settings/billing', '/settings/users']);
  const groups = NAV.map((g) => {
    if (siteOnly && !['Website', 'Settings'].includes(g.label)) return null;
    if (!g.always && !ok(null, g.module)) return null;
    if (!hasProduct(g.product)) return null;
    if (!featOk(GROUP_FEATURE[g.label])) return null;
    if (g.creative && !creativeSt) return null; // status unreachable (no Content access): hide; otherwise always show, the page explains why it is unavailable
    if (g.flag && !getRegion().config.flags?.[g.flag]) return null;
    if (!g.children) return g;
    const kids = (g.always ? g.children.filter((c) => fieldOk(c[2])) : g.children.filter((c) => ok(c[2], g.module))).filter((c) => hasProduct(PRODUCT_PATHS[c[1]])).filter((c) => hasKind(KIND_PATHS[c[1]])).filter((c) => featOk(PATH_FEATURE[c[1]])).filter((c) => c[1] !== '/sales/allotment-letters' || ent?.allotment_letters === true).filter((c) => !siteOnly || SITE_ONLY_PATHS.has(c[1]));
    return kids.length ? { ...g, children: kids } : null;
  }).filter(Boolean);
  // upgrade path: the product a workspace does not have yet, for people who manage billing
  const missing = products && !siteOnly && ok('settings') ? ['construction', 'real_estate'].filter((pr) => !products.includes(pr)) : [];
  if (missing.length && !ent?.legacy && !inNativeApp()) groups.push({ label: missing[0] === 'construction' ? 'Add Construction' : 'Add Real Estate', icon: 'plus', to: '/settings/billing' });
  return groups;
}

/** Extra words people type for a page (so "rent agreement", "bayana" or "salary slip" still find it). */
const PAGE_WORDS = {
  '/agreements': 'agreement contract tenancy rent agreement agreement to sell iqrar nama e-stamp stamp paper deed',
  '/sales/deals': 'token bayana earnest advance middleman deal', '/receipts': 'payment received receipt voucher collect money in',
  '/expenses': 'expense spend bill paid money out', '/rentals/leases': 'tenant lease renter rent', '/rentals/payments': 'rent received collect rent',
  '/accounting/journals': 'journal entry jv transactions', '/hrm/salary': 'salary payroll payslip pay staff', '/hrm/shifts': 'office hours timing timings shift shifts duty roster working hours late grace weekly off', '/settings/users': 'login staff user add user',
  '/settings/roles': 'permissions access rights role', '/leads': 'lead enquiry inquiry prospect', '/contacts': 'contact client person phone',
  '/properties': 'listing inventory plot house flat shop', '/properties/new': 'new property add listing', '/sales': 'booking sale sold',
  '/payments/installments': 'installment kist plan', '/support': 'help support ticket complaint', '/settings/billing': 'plan billing subscription invoice upgrade',
};

/** "Find a page" box at the top of the sidebar: type part of a menu name, pick it with Enter or a click. Searches hidden pages too. */
function MenuSearch({ groups, collapsed, onExpand, onGo }) {
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const inputRef = useRef(null);
  const go = useNavigate();
  const R = getRegion();
  const pages = useMemo(() => {
    const seen = new Set();
    return menuPages(groups).filter((p) => (seen.has(p.key) ? false : seen.add(p.key))).map((p) => {
      const label = R.localize(p.label);
      const group = p.group === p.label ? '' : R.localize(p.group);
      return { ...p, label, groupLabel: group, hay: `${label} ${group} ${p.label} ${PAGE_WORDS[p.key] || ''}`.toLowerCase() };
    });
  }, [groups]); // eslint-disable-line react-hooks/exhaustive-deps
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const hits = words.length ? pages.filter((p) => words.every((w) => p.hay.includes(w)))
    .sort((a, b) => (b.label.toLowerCase().startsWith(words[0]) ? 1 : 0) - (a.label.toLowerCase().startsWith(words[0]) ? 1 : 0)).slice(0, 12) : [];
  useEffect(() => { setSel(0); }, [q]);
  // "/" anywhere (outside a text box) jumps to the menu search
  useEffect(() => {
    const k = (e) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target;
      if (t.closest?.('input, textarea, select, [contenteditable="true"]')) return;
      e.preventDefault(); onExpand(); setTimeout(() => inputRef.current?.focus(), 30);
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onExpand]);
  const open = (p) => { if (!p) return; go(p.key); setQ(''); inputRef.current?.blur(); onGo?.(); };
  if (collapsed) {
    return <button type="button" className="nav-item menu-search-btn" onClick={() => { onExpand(); setTimeout(() => inputRef.current?.focus(), 60); }} title="Find a page (/)" aria-label="Find a page"><Icon name="search" /></button>;
  }
  return (
    <div className="menu-search" data-tour="menu-search">
      <div className="menu-search-box">
        <Icon name="search" size={14} />
        <input ref={inputRef} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a page…" aria-label="Find a page in the menu" role="combobox" aria-expanded={hits.length > 0} aria-controls="menu-search-list"
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setSel((s) => Math.min(hits.length - 1, s + 1)); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); setSel((s) => Math.max(0, s - 1)); }
            else if (e.key === 'Enter') { e.preventDefault(); open(hits[sel]); }
            else if (e.key === 'Escape') { setQ(''); e.currentTarget.blur(); }
          }} />
        {q ? <button type="button" className="menu-search-x" onClick={() => { setQ(''); inputRef.current?.focus(); }} aria-label="Clear search"><Icon name="x" size={12} /></button> : <span className="kbd menu-search-kbd" aria-hidden="true">/</span>}
      </div>
      {words.length > 0 && (
        <div className="menu-search-list" id="menu-search-list" role="listbox" aria-label="Matching pages">
          {!hits.length && <div className="menu-search-none">No page called “{q}”. Try Ctrl K to search records too.</div>}
          {hits.map((p, i) => (
            <button type="button" role="option" aria-selected={i === sel} key={p.key} className={`nav-item menu-search-hit ${i === sel ? 'sel' : ''}`} onMouseEnter={() => setSel(i)} onClick={() => open(p)}>
              <Icon name={p.icon} size={15} /><span className="nav-label">{p.label}{p.groupLabel && <small>{p.groupLabel}</small>}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Sidebar({ collapsed, setCollapsed, mobileOpen, closeMobile }) {
  const { user, logout, saveMenu } = useAuth();
  const toast = useToast();
  const brand = useBrand();
  const ok = useAllowed();
  const loc = useLocation();
  const [open, setOpen] = useState(() => { try { return JSON.parse(localStorage.getItem('nav-open')) || {}; } catch { return {}; } });
  const [arranging, setArranging] = useState(false);
  const { meta } = useMeta();
  const allowedGroups = useNavGroups(ok);
  const menu = effectiveMenu(user.menu?.mine, user.menu?.role);
  const expand = useMemo(() => () => setCollapsed(false), [setCollapsed]);
  const { groups, pinned } = applyMenu(allowedGroups, menu);
  useEffect(() => {
    const g = NAV.find((n) => n.children?.some((c) => loc.pathname === c[1] || loc.pathname.startsWith(c[1] + '/')));
    if (g && !open[g.label]) setOpen((o) => ({ ...o, [g.label]: true }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loc.pathname]);
  useEffect(() => { try { localStorage.setItem('nav-open', JSON.stringify(open)); } catch { /* ignore */ } }, [open]);
  // longest-prefix match so /properties/new does not also light up /properties
  const allPaths = [...groups.flatMap((g) => g.children?.map((c) => c[1]) || []), ...pinned.map((p) => p.key)];
  const activePath = allPaths.filter((p) => loc.pathname === p || loc.pathname.startsWith(p + '/')).sort((a, b) => b.length - a.length)[0];

  return (
    <aside className={`sidebar ${collapsed ? 'collapsed' : ''} ${mobileOpen ? 'mobile-open' : ''}`} onClick={(e) => { if (e.target.closest('a')) closeMobile(); }}>
      <div className="brand">
        {brand.app_logo
          ? <img className="brand-logo" src={fileUrl(brand.app_logo)} alt={brand.name} />
          : <><div className="brand-mark"><LogoMark size={30} tile={false} /></div>
            <div className="brand-name">{brand.name}<small>ERP</small></div></>}
      </div>
      <button className="collapse-btn" onClick={() => setCollapsed(!collapsed)} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}><Icon name={collapsed ? 'chevR' : 'chevL'} size={12} stroke={3} /></button>
      <MenuSearch groups={allowedGroups} collapsed={collapsed} onExpand={expand} onGo={closeMobile} />
      <nav className="nav" aria-label="Main" data-tour="nav">
        {pinned.length > 0 && (
          <div className="nav-pinned" aria-label="Pinned pages">
            {!collapsed && <div className="nav-section-label">Pinned</div>}
            {pinned.map((p) => <Link key={p.key} to={p.key} className={`nav-item ${(p.key === '/' ? loc.pathname === '/' : activePath === p.key) ? 'active' : ''}`} title={p.label}><Icon name={p.icon} /><span className="nav-label">{getRegion().localize(p.label)}</span></Link>)}
            {!collapsed && <div className="nav-section-label">Menu</div>}
          </div>
        )}
        {groups.map((g) => (
          <div className="nav-group" key={g.label}>
            {g.children ? (
              <>
                <button className={`nav-item ${g.children.some((c) => c[1] === activePath) ? 'active' : ''}`} onClick={() => { if (collapsed) setCollapsed(false); setOpen((o) => ({ ...o, [g.label]: !o[g.label] })); }} title={g.label} aria-expanded={!!open[g.label]}>
                  <Icon name={g.icon} /><span className="nav-label">{getRegion().localize(t('nav.' + g.label.toLowerCase().replace(/[^a-z]+/g, '_'), g.label))}</span><Icon name="chevR" size={13} className={`nav-caret ${open[g.label] ? 'open' : ''}`} />
                </button>
                {open[g.label] && !collapsed && (
                  <div className="sub">{g.children.map((c) => <Link key={c[0] + c[1]} to={c[1]} className={`nav-item ${activePath === c[1] ? 'active' : ''}`}>{getRegion().localize(c[0])}</Link>)}</div>
                )}
              </>
            ) : (
              <NavLink to={g.to} end={g.to === '/'} className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`} title={g.label}><Icon name={g.icon} /><span className="nav-label">{t('nav.' + g.label.toLowerCase().replace(/[^a-z]+/g, '_'), g.label)}</span></NavLink>
            )}
          </div>
        ))}
      </nav>
      <button className="nav-item nav-arrange" data-tour="arrange-menu" onClick={() => { if (collapsed) setCollapsed(false); setArranging(true); }} title="Arrange my menu"><Icon name="edit" size={15} /><span className="nav-label">Arrange my menu</span></button>
      {arranging && (
        <MenuCustomiser groups={allowedGroups} menu={menu} onClose={() => setArranging(false)}
          resetLabel={user.menu?.role?.custom ? 'Back to my team\'s menu' : 'Show the full menu'}
          onReset={user.menu?.mine ? async () => { try { await saveMenu({ reset: true }); toast('Your menu is back to the default', 'ok'); setArranging(false); } catch (e) { toast(e.message, 'err'); } } : null}
          onSave={async (m) => { try { await saveMenu({ menu: { ...m, ...(user.menu?.mine?.quick ? { quick: user.menu.mine.quick } : {}) } }); toast('Menu saved. It follows you to every device.', 'ok'); setArranging(false); } catch (e) { toast(e.message, 'err'); } }} />
      )}
      <div className="side-foot">
        <Avatar name={user.name} />
        <div className="side-user-meta grow" style={{ minWidth: 0 }}>
          <div style={{ fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{user.name}</div>
          <div style={{ fontSize: 11, color: 'var(--navy-text)' }}>{user.role}</div>
        </div>
        <button className="icon-btn" style={{ background: '#22345a', color: '#cbd5e1' }} onClick={logout} title="Sign out" aria-label="Sign out"><Icon name="logout" size={15} /></button>
      </div>
      <Link to="/whats-new" className="side-version" style={{ display: 'block', padding: '6px 14px', fontSize: 11, color: 'var(--navy-text)' }} title="What's new">{brand.name} {APP_VERSION}</Link>
      {meta?.settings?.demo_data === '1' && null}
    </aside>
  );
}

function GlobalSearch() {
  const [q, setQ] = useState('');
  const [res, setRes] = useState([]);
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const nav = useNavigate();
  useEffect(() => {
    if (!q.trim()) { setRes([]); return undefined; }
    const t = setTimeout(async () => { try { setRes(await api.get('/api/search', { q })); setOpen(true); } catch { setRes([]); } }, 200);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => {
    const h = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', h);
    return () => { document.removeEventListener('mousedown', h); };
  }, []);
  return (
    <div className="search" ref={ref} data-tour="search">
      <Icon name="search" size={15} />
      <input value={q} onChange={(e) => setQ(e.target.value)} onFocus={() => res.length && setOpen(true)} placeholder="Search contacts, plots, receipts, vendors…" aria-label="Global search"
        onKeyDown={(e) => { if (e.key === 'Enter' && res[0]) { nav(res[0].link); setOpen(false); setQ(''); } if (e.key === 'Escape') setOpen(false); }} />
      {open && q.trim() && (
        <div className="search-results">
          {!res.length && <div className="empty" style={{ padding: 18 }}>No matches for “{q}”.</div>}
          {res.map((r) => (
            <Link key={r.type + r.id} to={r.link} className="search-item" onClick={() => { setOpen(false); setQ(''); }}>
              <span className="search-type">{r.type}</span>
              <span className="grow" style={{ minWidth: 0 }}><div className="bold" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.title}</div><div className="muted" style={{ fontSize: 11.5 }}>{r.subtitle}</div></span>
              {r.badge && <span className="tag">{r.badge}</span>}
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

/** Phone-only bottom tabs + PWA install prompt. */
function MobileTabs() {
  const { can } = useAuth();
  const [evt, setEvt] = useState(null);
  useEffect(() => { const h = (e) => { e.preventDefault(); window.__erpInstallEvt = e; setEvt(e); }; window.addEventListener('beforeinstallprompt', h); return () => window.removeEventListener('beforeinstallprompt', h); }, []);
  const tabs = [['Home', '/', 'home', 'dashboard'], ['Goals', '/goals', 'bolt', 'crm'], ['Leads', '/leads', 'users', 'crm'], ['Tasks', '/tasks', 'check', 'crm'], ['Alerts', '/notifications', 'bell']].filter((t) => !t[3] || can(t[3], 'view'));
  return (
    <>
      {evt && <div className="install-bar no-print"><span>Install the app on your phone</span><button className="btn sm primary" onClick={async () => { evt.prompt(); await evt.userChoice.catch(() => {}); setEvt(null); }}>Install</button><button className="btn sm ghost" onClick={() => setEvt(null)} aria-label="Dismiss">×</button></div>}
      <nav className="mtabs no-print" aria-label="Quick navigation" data-tour="mobile-tabs">{tabs.map(([l, to, ic]) => <NavLink key={to} to={to} end={to === '/'} className={({ isActive }) => (isActive ? 'on' : '')}><Icon name={ic} size={20} /><span>{l}</span></NavLink>)}</nav>
    </>
  );
}

export default function Layout() {
  const navigate = useNavigate();
  useEffect(() => { setBackHome(navigate); return () => setBackHome(null); }, [navigate]);
  useEffect(() => { warmOffline(APP_VERSION); }, []);
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('sidebar-collapsed') === '1');
  const [mobileOpen, setMobileOpen] = useState(false);
  const { meta } = useMeta();
  const { user } = useAuth();
  useEffect(() => { localStorage.setItem('sidebar-collapsed', collapsed ? '1' : '0'); }, [collapsed]);
  // location sharing belongs to this signed-in user only: a different user, or leaving the workspace, ends it
  useEffect(() => { bindUser(user.id); return () => bindUser(null); }, [user.id]);
  const demo = useMemo(() => meta?.settings?.demo_data === '1', [meta]);
  const ok = useAllowed();
  const [palette, setPalette] = useState(false);
  useEffect(() => {
    const k = (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPalette((p) => !p); } };
    const open = () => setPalette(true);
    window.addEventListener('keydown', k); window.addEventListener('erp:palette', open);
    return () => { window.removeEventListener('keydown', k); window.removeEventListener('erp:palette', open); };
  }, []);
  return (
    <div className="app">
      {mobileOpen && <BackLayer onClose={() => setMobileOpen(false)} />}
      {mobileOpen && <div className="scrim" onClick={() => setMobileOpen(false)} />}
      <Sidebar collapsed={collapsed} setCollapsed={setCollapsed} mobileOpen={mobileOpen} closeMobile={() => setMobileOpen(false)} />
      <div className="main">
        {demo && <div className="demo-ribbon">Demo data is loaded — records marked <b>DEMO</b> were seeded for testing (all demo logins use the password shown on the sign-in screen).</div>}
        <header className="topbar">
          <button className="icon-btn menu-btn" data-tour="menu-button" onClick={() => setMobileOpen(true)} aria-label="Open menu"><Icon name="menu" /></button>
          <GlobalSearch />
          <button className="btn sm ghost no-print palette-btn" onClick={() => setPalette(true)} title="Command palette (Ctrl+K)" aria-label="Open command palette"><Icon name="command" size={14} /><span className="kbd-hint">Ctrl K</span></button>
          <div className="grow" />
          <FieldSharingBadge />
          <Link to="/notifications" className="muted nowrap no-print" style={{ fontSize: 12 }}>{user.role}</Link>
          <button className="icon-btn ask-btn no-print" data-tour="ask" onClick={() => window.dispatchEvent(new Event('erp:assistant'))} aria-label="Ask the data assistant"><Icon name="bolt" /></button>
          <button className="icon-btn no-print" data-tour="take-tour" onClick={() => window.dispatchEvent(new CustomEvent('erp:tour', { detail: { manual: true } }))} aria-label="Take the tour" title="Take the tour"><Icon name="help" /></button>
          <span data-tour="appearance" style={{ display: 'contents' }}><Appearance /></span>
          <EmailInboxButton />
          <span data-tour="notifications" style={{ display: 'contents' }}><NotificationBell /></span>
        </header>
        <main className="content" id="content"><VerifyBanner /><BillingBanner /><Announcements /><Suspense fallback={<Loading />}><Outlet /></Suspense></main>
        <Assistant />
        <ProductTour />
        <MobileTabs />
        <OfflineBar />
        <DraftsBar />
        {palette && <CommandPalette nav={NAV} allowed={ok} onClose={() => setPalette(false)} />}
      </div>
    </div>
  );
}
