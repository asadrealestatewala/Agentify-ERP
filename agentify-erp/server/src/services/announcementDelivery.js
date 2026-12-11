// Puts live "notify" announcements in the bell of every staff user they target (once per person, with a phone push where
// the person turned push on). Runs inside a workspace: from the regular background jobs and right after a publish.
import { all } from '../db.js';
import { notify } from '../audit.js';
import { notifyTargets, bellText, fillIn } from './announcements.js';

export function deliverAnnouncements(tenant) {
  if (!tenant?.id) return { created: 0 };
  const staff = all('SELECT u.id, u.name, r.name role_name FROM users u JOIN roles r ON r.id=u.role_id WHERE u.active=1 AND r.portal=0');
  let created = 0;
  for (const { a, users } of notifyTargets(tenant, staff)) {
    const before = all('SELECT COUNT(*) n FROM notifications WHERE dedupe=?', `announcement-${a.id}`)[0].n;
    // each person's bell and phone push carry their own name and workspace (fill-ins such as {first_name})
    for (const u of users) notify([u.id], 'announcement', fillIn(a.title, tenant, u), bellText(fillIn(a.body, tenant, u)), `/?announcement=${a.id}`, { dedupe: `announcement-${a.id}` });
    created += all('SELECT COUNT(*) n FROM notifications WHERE dedupe=?', `announcement-${a.id}`)[0].n - before;
  }
  return { created };
}
