import { isStaleChunk, mayAutoReload } from '../../shared/staleChunk.js';

export { isStaleChunk };
const KEY = 'chunk-reload';

/** Reload once to pick up the new version. Returns false (show the message instead) if we reloaded only moments ago. */
export function reloadForNewVersion() {
  try {
    if (!mayAutoReload(sessionStorage.getItem(KEY))) return false;
    sessionStorage.setItem(KEY, String(Date.now()));
  } catch { /* storage blocked: still reload once */ }
  window.location.reload();
  return true;
}

export function clearReloadMark() { try { sessionStorage.removeItem(KEY); } catch { /* ignore */ } }

/** Vite reports a missing page file before React sees it: reload straight away instead of drawing the error screen. */
export function watchStaleChunks() {
  window.addEventListener('vite:preloadError', (e) => { if (navigator.onLine === false) return; if (reloadForNewVersion()) e.preventDefault(); }); // offline: the screen explains instead
}
