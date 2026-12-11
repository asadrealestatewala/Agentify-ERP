// "Full backup of your workspace" announcement (v1.189): a pop-up once per person, the bell and a phone push, with a button that
// opens Settings > Backup & Restore. Only the workspace's Super Admins see it, because only they can make or restore a backup.
// Added once on start and published straight away (the user asked for it with the feature); after that the console owns it:
// edits, retiring or deleting it are never undone here.
import { platformDb } from '../platform.js';
import { saveAnnouncement, setAnnouncementStatus, listAnnouncements } from './announcements.js';

export const SEED_KEY = 'workspace-backup-2026-12';

export const ANNOUNCEMENT = {
  title: 'New: download your whole workspace in one file',
  kind: 'feature',
  version_tag: 'v1.189',
  body: [
    'Your data is yours, and now you can keep your own copy of all of it.',
    '',
    'Open Settings > Backup & Restore and press Make a full backup. You get one zip file with everything in your workspace: leads and contacts, properties, sales and installments, receipts, accounts and vouchers, rent, your team, HR and payroll, settings, and every uploaded file, photo, screenshot and document. It also has a spreadsheet copy of every list that opens in Excel.',
    '',
    'Big workspaces are packed in the background and we email you when the file is ready. Keep it somewhere private.',
    '',
    'If anything is ever lost, upload the same file on that page to restore everything, into this workspace or a new one. You see what is inside before confirming, and a copy of the current data is saved first.',
    '',
    'Only Super Admins can make or restore a backup, after typing their password again.',
  ].join('\n'),
  audience: { roles: ['Super Admin'] },
  popup: true, notify: true, cta_label: 'Make a backup now', cta_url: '/settings/backup',
};

/** Add and publish the announcement once. Returns its id. */
export function seedBackupAnnouncement() {
  listAnnouncements(); // makes sure the table and its newer columns exist
  const have = platformDb().prepare('SELECT id FROM announcements WHERE seed_key=?').get(SEED_KEY);
  if (have) return have.id;
  const a = saveAnnouncement(null, ANNOUNCEMENT, 'system');
  platformDb().prepare('UPDATE announcements SET seed_key=? WHERE id=?').run(SEED_KEY, a.id);
  setAnnouncementStatus(a.id, 'publish');
  return a.id;
}
