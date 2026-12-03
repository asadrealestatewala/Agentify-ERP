// Apply a saved menu (shared/menuPrefs.js) to the groups a person is allowed to see. Looks only: it never adds anything
// the person is not allowed to open, and hidden pages still open from search, Ask and links.

/** Every pinnable page in the allowed groups: { key: path, label, icon, group }. */
export function menuPages(groups) {
  const out = [];
  for (const g of groups) {
    if (g.children) for (const c of g.children) out.push({ key: c[1], label: c[0], icon: g.icon, group: g.label });
    else if (g.to) out.push({ key: g.to, label: g.label, icon: g.icon, group: g.label });
  }
  return out;
}

export function applyMenu(groups, menu) {
  if (!menu?.custom) return { groups, pinned: [] };
  const hidden = new Set(menu.hidden || []);
  const rank = new Map((menu.order || []).map((l, i) => [l, i]));
  const home = new Map(groups.map((g, i) => [g.label, i]));
  const pos = (g) => (rank.has(g.label) ? rank.get(g.label) : 1000 + home.get(g.label)); // groups new since the menu was saved go to the end
  const shown = groups
    .filter((g) => !hidden.has(g.label))
    .map((g) => (g.children ? { ...g, children: g.children.filter((c) => !hidden.has(c[1])) } : g))
    .filter((g) => !g.children || g.children.length)
    .sort((a, b) => pos(a) - pos(b));
  const pages = new Map(menuPages(groups).map((p) => [p.key, p]));
  const pinned = (menu.pinned || []).map((k) => pages.get(k)).filter(Boolean);
  return { groups: shown, pinned };
}

/** A fresh editable copy for the arrange dialog. */
export function draftFrom(groups, menu) {
  const labels = groups.map((g) => g.label);
  const m = menu?.custom ? menu : null;
  const rank = new Map((m?.order || []).map((l, i) => [l, i]));
  const order = [...labels].sort((a, b) => (rank.has(a) ? rank.get(a) : 1000 + labels.indexOf(a)) - (rank.has(b) ? rank.get(b) : 1000 + labels.indexOf(b)));
  const valid = new Set(menuPages(groups).map((p) => p.key));
  return { order, hidden: new Set(m?.hidden || []), pinned: (m?.pinned || []).filter((k) => valid.has(k)) };
}

/** Start a role's menu from the ready-made simple sales menu, limited to what the role can see. */
export function draftFromPreset(groups, preset) {
  const labels = groups.map((g) => g.label);
  const rank = new Map(preset.order.map((l, i) => [l, i]));
  const order = [...labels].sort((a, b) => (rank.has(a) ? rank.get(a) : 1000 + labels.indexOf(a)) - (rank.has(b) ? rank.get(b) : 1000 + labels.indexOf(b)));
  const hidden = new Set();
  for (const g of groups) {
    if (!preset.keepGroups.includes(g.label)) { hidden.add(g.label); continue; }
    const keep = preset.keepPages[g.label];
    if (keep && g.children) for (const c of g.children) if (!keep.includes(c[1])) hidden.add(c[1]);
  }
  const valid = new Set(menuPages(groups).map((p) => p.key));
  return { order, hidden, pinned: preset.pinned.filter((k) => valid.has(k)) };
}
