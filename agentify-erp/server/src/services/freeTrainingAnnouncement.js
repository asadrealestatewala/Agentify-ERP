// "Online training is now free" announcement for every workspace (v1.188): a pop-up once per person, the bell and a phone push,
// with a "Book a free session" button that opens Book training. Added once on start and published straight away (the user asked for
// it to go to all workspaces with the change); after that the console owns it: edits, retiring or deleting it are never undone here.
import { platformDb } from '../platform.js';
import { saveAnnouncement, setAnnouncementStatus, listAnnouncements } from './announcements.js';
import { settings as bookingSettings } from './serviceBookings.js';

export const SEED_KEY = 'free-online-training-2026-12';

export const ANNOUNCEMENT = {
  title: 'Online training with our team is now free',
  kind: 'feature',
  body: [
    'Good news: online sessions with the Agentify team on Google Meet are now completely free.',
    '',
    'Book a session for training, a demo, setup help or any issue. Pick a free time, and we confirm it with the Google Meet link by email and WhatsApp. There is no invoice and nothing to pay.',
    '',
    'Want us at your office instead? Onsite visits are still available at the price shown for your city.',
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
