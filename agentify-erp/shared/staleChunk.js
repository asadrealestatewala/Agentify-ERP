// After an update, a page that was already open still asks for the old, renamed page files. Those files are gone, so
// opening another screen fails ("This screen could not be shown"). One reload fetches the new version and fixes it.
// These helpers decide when such an error is a stale file, and allow one automatic reload per update, not just one per tab.

const STALE = /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload CSS|Loading chunk [\w-]+ failed|Loading CSS chunk/i;

/** True when the error comes from a page file that no longer exists on the server (a newer version is live). */
export const isStaleChunk = (e) => STALE.test(String(e?.message || e || ''));

/** Wait this long before reloading by itself again, so a file that is really broken cannot cause a reload loop. */
export const RELOAD_GAP_MS = 30_000;

/** True when the app may reload by itself now: never reloaded in this tab, or the last automatic reload was long enough ago. */
export function mayAutoReload(lastReloadAt, now = Date.now()) {
  const last = Number(lastReloadAt);
  return !Number.isFinite(last) || last <= 0 || now - last > RELOAD_GAP_MS;
}
