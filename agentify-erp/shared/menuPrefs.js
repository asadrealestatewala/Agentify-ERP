// A person's own menu, and the default menu an admin sets for a role (users.menu_prefs, roles.menu_default).
// Only how the menu looks: hiding an item never changes what the person is allowed to open (permissions stay on the role).
// Shape: { custom: true when the sidebar part was arranged (false = only quick actions were saved), order: [group label], hidden: [group label | page path], pinned: [page path], quick: [quick action id] | undefined }
// Group labels are the English labels from NAV in client/src/components/Layout.jsx; page paths are the menu links.

const MAX = 120;
const strList = (v, max = MAX) => (Array.isArray(v) ? [...new Set(v.filter((x) => typeof x === 'string' && x.length > 0 && x.length <= 80))].slice(0, max) : []);

/** Clean a menu sent by the browser; null means "no menu of my own" (use the role's default, else the full menu). */
export function cleanMenu(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const out = { custom: !!v.custom, order: strList(v.order), hidden: strList(v.hidden), pinned: strList(v.pinned, 12) };
  if (Array.isArray(v.quick)) out.quick = strList(v.quick, 24);
  return out;
}

export function parseMenu(text) {
  if (!text) return null;
  try { return cleanMenu(JSON.parse(text)); } catch { return null; }
}

/** The menu a person actually sees: their own if they made one, else the role's default, else everything. Quick actions fall back the same way. */
export function effectiveMenu(mine, role) {
  const base = mine?.custom ? mine : role?.custom ? role : null;
  const quick = mine?.quick || role?.quick || null;
  if (!base && !quick) return null;
  return { custom: !!base, order: base?.order || [], hidden: base?.hidden || [], pinned: base?.pinned || [], quick };
}

/** A ready-made simple menu for people who mostly work leads and listings (an admin can start from it for a role). */
export const SIMPLE_SALES_MENU = {
  order: ['Dashboard', 'CRM', 'Properties', 'Rentals', 'My Space', 'Training videos', 'Help & Support', "What's new"],
  pinned: ['/leads', '/tasks', '/properties', '/contacts'],
  keepGroups: ['Dashboard', 'CRM', 'Properties', 'My Space', 'Training videos', 'Help & Support', "What's new"],
  keepPages: { CRM: ['/contacts', '/leads', '/tasks', '/appointments', '/pipeline', '/goals'], Properties: ['/properties', '/properties/new', '/properties/featured', '/properties/sold', '/properties/reserved'] },
};
