import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isStaleChunk, mayAutoReload, RELOAD_GAP_MS } from '../../shared/staleChunk.js';

// "This screen could not be shown" on every workspace after an update: open tabs asked for page files that the
// deploy had deleted, and the app reloaded by itself only once per tab, ever. Guards for all three layers of the fix.
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');

test('a missing page file after an update is recognised in every browser', () => {
  assert.ok(isStaleChunk(new TypeError('Failed to fetch dynamically imported module: https://x.agentifyerp.co/assets/Properties-abc.js')));
  assert.ok(isStaleChunk(new TypeError('Importing a module script failed.')));
  assert.ok(isStaleChunk(new Error('error loading dynamically imported module: /assets/Sales-1.js')));
  assert.ok(isStaleChunk(new Error('Unable to preload CSS for /assets/Properties-2.css')));
  assert.ok(!isStaleChunk(new TypeError("Cannot read properties of null (reading 'replace')")));
  assert.ok(!isStaleChunk(null));
});

test('the app reloads by itself again after each new update, not once per tab for ever', () => {
  const now = 1_800_000_000_000;
  assert.ok(mayAutoReload(null, now), 'never reloaded in this tab');
  assert.ok(mayAutoReload('1', now), 'the old "1" mark left by earlier versions no longer blocks it');
  assert.ok(mayAutoReload(String(now - RELOAD_GAP_MS - 1), now), 'an earlier update reloaded this tab long ago');
  assert.ok(!mayAutoReload(String(now - 2000), now), 'reloaded seconds ago: show the message instead of looping');
});

test('the error screen and Vite preload errors use the shared helper', () => {
  const eb = fs.readFileSync(path.join(root, 'client/src/components/ErrorBoundary.jsx'), 'utf8');
  assert.match(eb, /reloadForNewVersion\(\)/);
  assert.doesNotMatch(eb, /getItem\('chunk-reload'\)/, 'the once-per-tab flag must not come back');
  const main = fs.readFileSync(path.join(root, 'client/src/main.jsx'), 'utf8');
  assert.match(main, /watchStaleChunks\(\)/);
});

test('deploys keep the previous page files so open tabs keep working', () => {
  const wf = fs.readFileSync(path.join(root, '..', '.github/workflows/deploy.yml'), 'utf8');
  const i = wf.indexOf('agentify-erp/client/dist/ "$REMOTE:$APP_DIR/client/dist/"');
  assert.ok(i > 0);
  assert.match(wf.slice(i - 200, i), /--filter='P \/assets\/\*\*'/);
});

test('a missing page file is a 404, never the app home page', () => {
  const src = fs.readFileSync(path.join(root, 'server/src/index.js'), 'utf8');
  const a = src.indexOf("app.use('/assets', express.static(");
  const b = src.indexOf("app.use('/assets', (_req, res) => res.status(404)");
  assert.ok(a > 0 && b > a, '404 fallback must follow the assets folder');
});
