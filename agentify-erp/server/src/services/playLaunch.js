// Google Play launch kit for the Android app. Prepared by the code and kept OFF until a console user presses Go live:
//  - a draft blog article (held back from the daily drip by a check, so only a person can publish it),
//  - a draft announcement for every workspace (pop-up once per person + bell + phone push, with a Google Play button),
//  - the Google Play link on the website (badge on the home page, footer, download page and inside workspaces).
// seedPlayLaunch() only ever inserts what is missing, so edits made in the console are kept.
import { platformDb, forEachTenant } from '../platform.js';
import { store as blogStore, invalidate as invalidateBlog } from './blogStore.js';
import { decide as decideBlog } from './blogAgent.js';
import { saveAnnouncement, setAnnouncementStatus, listAnnouncements } from './announcements.js';
import { marketingContent, saveMarketing } from './marketing.js';
import { deliverAnnouncements } from './announcementDelivery.js';
import { HttpError } from '../util.js';

export const PLAY_URL = 'https://play.google.com/store/apps/details?id=co.agentifyerp.app';
export const SEED_KEY = 'play-store-launch-2026';
export const BLOG_SLUG = 'agentify-erp-android-app-google-play';
export const HOLD = 'On hold: publish only when the app is live on Google Play (Console > Content > Announcements > Google Play launch > Go live).';

const ANNOUNCEMENT = {
  title: 'Good news: Agentify ERP is now on Google Play',
  kind: 'feature',
  body: [
    'The Agentify ERP Android app is now live on Google Play.',
    '',
    'Install it on your phone to handle leads, follow-ups, property visits, installments, rent and your team from anywhere, with alerts the moment something needs you. Sign in with the same email and password you use here.',
    '',
    'Already installed our app from the website before? Uninstall that copy first, then install from Google Play so you get automatic updates. Your data stays in your workspace, nothing is lost.',
  ].join('\n'),
  popup: true, notify: true, cta_label: 'Get it on Google Play', cta_url: PLAY_URL, image_url: '/marketing/play-launch-popup.jpg',
};

const ARTICLE = {
  slug: BLOG_SLUG,
  title: 'Agentify ERP is now on Google Play: your property business in your pocket',
  description: 'The Agentify ERP Android app is live on Google Play. Leads, deals, plots, installments, rent, accounts and your team on your phone, with automatic updates.',
  tag: 'Product news', keyword: 'Agentify ERP Android app',
  tags: ['Android app', 'Google Play', 'Real estate CRM', 'Product news'],
  body: [
    { p: 'Today we have good news for every agency, developer and builder using Agentify ERP: our Android app is now available on Google Play. Search for "Agentify ERP" in the Play Store, or open the link on our Download page, install it, and sign in with your usual workspace email and password.' },
    { p: 'Property work does not happen at a desk. Agents meet buyers at site visits, managers approve deals on the road and owners want to see collections from anywhere. The app puts your whole workspace on your phone, so the office comes with you.' },
    { h: 'What you can do in the app' },
    { ul: [
      'Leads and follow-ups: every enquiry in one list, smart lists such as Follow-up Today and Hot Leads, and one tap to call or WhatsApp a client.',
      'Sales pipeline: move a deal to its next stage, record a token or bayana, and see commissions update.',
      'Properties and projects: available, reserved and sold inventory, plot maps with each plot\'s customer and balance, allotment letters and agreements.',
      'Installments and rent: due and overdue lists, receipts, leases and rent reminders.',
      'Accounts: cash and bank, income and expenses, receivables and payables.',
      'Team and HR: attendance, office hours and shifts, leave and payroll, and field staff location sharing that only starts when the person presses Share.',
      'Ask, the built-in assistant: ask how to do anything, or ask it to fill a form for you.',
      'Construction: estimates, materials, purchase orders, subcontracts and tenders for builders.',
    ] },
    { h: 'Why install it from Google Play' },
    { ul: [
      'Automatic updates: every improvement we ship reaches your phone without downloading a new file.',
      'Trusted install: no need to allow installs from unknown sources.',
      'Notifications for new leads, follow-ups, approvals and payments, so nothing waits until you are back at your desk.',
      'Your data stays private: each company keeps its own separate database, and location, camera and microphone are used only when you start an action that needs them.',
    ] },
    { h: 'How to get started' },
    { ul: [
      'Open Google Play on your Android phone and search for "Agentify ERP", or use the Get it on Google Play button on agentifyerp.co/download-app.',
      'Install the app and open it.',
      'Sign in with the same email and password you use on the web. If you work in more than one workspace, pick the one you want.',
      'Allow notifications when the app asks, so you hear about new leads and approvals straight away.',
    ] },
    { p: 'Did you install our app from the website before Google Play? Uninstall that copy first, then install the Google Play version. Your workspace data lives on our servers, so nothing is lost and you sign straight back in.' },
    { h: 'New to Agentify ERP?' },
    { p: 'Agentify ERP is one platform for real estate brokerages, housing societies, developers and construction companies, with local currency, ID types and wording for Pakistan, the United States, the United Kingdom, the United Arab Emirates and Canada. Start a free trial on agentifyerp.co, invite your team and install the app on every phone. iPhone users can add the web app to their home screen from Safari today.' },
  ],
  faq: [
    ['Is the Agentify ERP app free?', 'The app is free to download. It works with an Agentify ERP workspace, which you can try free for 7 days on agentifyerp.co. Subscriptions are managed on our website, not inside the app.'],
    ['Do I need a new account for the app?', 'No. Sign in with the same email and password you use for your workspace on the web.'],
    ['Is there an iPhone app?', 'Not yet in the App Store. On iPhone and iPad, open your workspace in Safari, tap Share, then Add to Home Screen.'],
  ],
  related: ['real-estate-crm-for-brokerages', 'property-installment-tracking-software'],
};
const words = (blocks) => blocks.reduce((n, b) => n + (b.ul ? b.ul.join(' ') : b.h || b.p || '').split(/\s+/).length, 0);

/** Insert the draft announcement and the draft article if they are missing. Never publishes, never overwrites. */
export function seedPlayLaunch() {
  const db = blogStore();
  if (!db.prepare('SELECT 1 FROM blog_agent_posts WHERE slug=?').get(ARTICLE.slug)) {
    db.prepare(`INSERT INTO blog_agent_posts(slug,title,description,tag,keyword,body,faq,tags,related,sources,photo,read_min,status,checks,kind)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,'draft',?,'brand')`).run(ARTICLE.slug, ARTICLE.title, ARTICLE.description, ARTICLE.tag, ARTICLE.keyword, JSON.stringify(ARTICLE.body),
      JSON.stringify(ARTICLE.faq), JSON.stringify(ARTICLE.tags), JSON.stringify(ARTICLE.related), '[]', JSON.stringify({ local: true, slug: ARTICLE.slug }),
      Math.max(3, Math.round(words(ARTICLE.body) / 200)), JSON.stringify([HOLD]));
    invalidateBlog();
  }
  listAnnouncements(); // makes sure the table and its newer columns exist
  if (!platformDb().prepare('SELECT 1 FROM announcements WHERE seed_key=?').get(SEED_KEY)) {
    const a = saveAnnouncement(null, ANNOUNCEMENT, 'system');
    platformDb().prepare('UPDATE announcements SET seed_key=? WHERE id=?').run(SEED_KEY, a.id);
  }
}

/** Where each part of the launch stands, for the console card. */
export function playLaunchStatus() {
  seedPlayLaunch();
  const a = listAnnouncements().find((x) => x.seed_key === SEED_KEY) || null;
  const post = blogStore().prepare('SELECT id, status, title FROM blog_agent_posts WHERE slug=?').get(BLOG_SLUG) || null;
  const url = marketingContent().android_store_url || '';
  return {
    play_url: PLAY_URL,
    website: { live: !!url, url },
    announcement: a && { id: a.id, title: a.title, state: a.state, seen: a.seen, read_count: a.read_count },
    blog: post && { id: post.id, status: post.status, title: post.title, url: `/blog/${BLOG_SLUG}` },
    live: !!url && a?.state === 'live' && post?.status === 'published',
  };
}

/** Switch everything on: website Play link, blog article, announcement (pop-up + bell + push in every workspace). */
export function goLivePlayLaunch(by) {
  const s = playLaunchStatus();
  if (!s.announcement || !s.blog) throw new HttpError(500, 'The launch kit is missing');
  if (!s.website.live) saveMarketing({ android_store_url: PLAY_URL }, by);
  if (s.blog.status !== 'published') {
    blogStore().prepare("UPDATE blog_agent_posts SET checks='[]' WHERE id=?").run(s.blog.id);
    decideBlog(s.blog.id, 'publish', by);
  }
  if (s.announcement.state !== 'live') setAnnouncementStatus(s.announcement.id, 'publish');
  let delivered = 0;
  forEachTenant((t) => { delivered += deliverAnnouncements(t).created; });
  return { ...playLaunchStatus(), delivered };
}
