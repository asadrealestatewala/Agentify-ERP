// "Online training is now free" announcement for every workspace (v1.188): a pop-up once per person, the bell and a phone push,
// with a "Book a free session" button that opens Book training. Each workspace and person sees their own version: their first name,
// the workspace name and the onsite offer for that workspace (free first visit, their city's price, or the cities we visit). Added once on start and published straight away (the user asked for
// it to go to all workspaces with the change); after that the console owns it: edits, retiring or deleting it are never undone here.
import { platformDb, getTenant } from '../platform.js';
import { getSetting } from '../db.js';
import { saveAnnouncement, setAnnouncementStatus, listAnnouncements, registerFillIn } from './announcements.js';
import { settings as bookingSettings, cityFor, freeOnsiteLeft, CURRENCY } from './serviceBookings.js';

export const SEED_KEY = 'free-online-training-2026-12';

const fmt = (n) => Number(n || 0).toLocaleString('en-US');
const andList = (xs) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}` : xs[0] || '');
/**
 * {onsite_offer}: the onsite sentence for THIS workspace. Free first visit on Pro plans, else the price for its own city, else the
 * cities we visit; a workspace outside Pakistan (not billed in rupees) hears that online sessions are open to it wherever it is.
 */
export function onsiteOffer(tenant) {
  const t = (tenant?.id && getTenant(tenant.id)) || tenant;
  if (!t) return '';
  const s = bookingSettings();
  if (t.currency && t.currency !== CURRENCY) return 'Wherever your office is, your whole team can join from any laptop or phone. Times are shown in Pakistan time.';
  let address = '';
  try { address = [getSetting('company_address', ''), getSetting('print_address', '')].filter(Boolean).join(', '); } catch { /* outside a workspace */ }
  const { city } = cityFor(t, address);
  if (freeOnsiteLeft(t)) return `Want us at your office${city ? ` in ${city}` : ''} instead? Your plan includes your first onsite visit free.`;
  if (city && city in s.cities) return `Want us at your office in ${city} instead? An onsite visit is ${CURRENCY} ${fmt(s.cities[city])}.`;
  return `Want us at your office instead? We visit offices in ${andList(Object.keys(s.cities))}, priced for your city.`;
}
registerFillIn('onsite_offer', (t) => onsiteOffer(t));

export const ANNOUNCEMENT = {
  title: 'Online training is now free for {workspace}',
  kind: 'feature',
  body: [
    'Hi {first_name},',
    '',
    'Good news for {workspace}: online sessions with the Agentify team on Google Meet are now completely free.',
    '',
    'Book a session for training, a demo, setup help or any issue. Pick a free time, and we confirm it with the Google Meet link by email and WhatsApp. There is no invoice and nothing to pay.',
    '',
    '{onsite_offer}',
    '',
    'Open Menu > Book training, or just ask Ask to "book a free online training".',
  ].join('\n'),
  popup: true, notify: true, cta_label: 'Book a free session', cta_url: '/book-training',
};

/** Add and publish the announcement once, only while online sessions are free. Returns the announcement id, or null. */
export function seedFreeTrainingAnnouncement() {
  listAnnouncements(); // makes sure the table and its newer columns exist
  const have = platformDb().prepare('SELECT id FROM announcements WHERE seed_key=?').get(SEED_KEY);
  if (have) return have.id;
  if (!bookingSettings().online_free) return null;
  const a = saveAnnouncement(null, ANNOUNCEMENT, 'system');
  platformDb().prepare('UPDATE announcements SET seed_key=? WHERE id=?').run(SEED_KEY, a.id);
  setAnnouncementStatus(a.id, 'publish');
  return a.id;
}
