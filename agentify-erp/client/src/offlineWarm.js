// Offline start (v1.187): once per app version, while online and idle, fetch the page files for everyday field work so those
// screens open with no signal (the service worker keeps every /assets/ file it serves), and refresh the saved start page.
// Other screens are kept as soon as they are opened once.
const FIELD_PAGES = [
  () => import('./pages/Dashboard.jsx'), () => import('./pages/Contacts.jsx'), () => import('./pages/ContactWorkspace.jsx'), () => import('./pages/ContactForm.jsx'),
  () => import('./pages/CrmPages.jsx'), () => import('./pages/Properties.jsx'), () => import('./pages/PropertyForm.jsx'), () => import('./pages/PropertyDetail.jsx'),
  () => import('./pages/Appointments.jsx'), () => import('./pages/Receipts.jsx'), () => import('./pages/Vendors.jsx'), () => import('./pages/Rentals.jsx'),
  () => import('./pages/MySpace.jsx'), () => import('./pages/HrExtras.jsx'),
];
const KEY = 'erp-offline-warm';

export function warmOffline(version) {
  if (typeof navigator === 'undefined' || !navigator.onLine || !('serviceWorker' in navigator) || !navigator.serviceWorker.controller) return;
  version = (typeof document !== 'undefined' && document.querySelector('script[type=module][src*="/assets/"]')?.src) || version; // changes with every deploy
  try { if (localStorage.getItem(KEY) === String(version)) return; } catch { /* storage blocked: warm anyway */ }
  const run = () => {
    Promise.allSettled(FIELD_PAGES.map((load) => load())).then(() => {
      try { localStorage.setItem(KEY, String(version)); } catch { /* ignore */ }
    });
    // the start page names this version's files; keep it current so an offline start loads files that are saved
    if (typeof caches !== 'undefined') caches.keys().then((ks) => ks.find((k) => k.startsWith('erp-shell-'))).then((k) => k && caches.open(k).then((c) => c.add('/'))).catch(() => {});
  };
  if ('requestIdleCallback' in window) window.requestIdleCallback(run, { timeout: 8000 }); else setTimeout(run, 4000);
}
