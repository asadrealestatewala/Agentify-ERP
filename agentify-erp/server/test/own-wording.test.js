// Guard: wording and a colour that were too close to another product were rewritten in v1.154.
// This test fails if any of them come back into shipped code (client, server or shared).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const DIRS = ['client/src', 'server/src', 'shared', 'client/index.html', 'client/public'];
const EXT = /\.(js|jsx|mjs|ts|tsx|css|html|json)$/;

// lower-case; typographic quotes and ellipses are normalised before matching
const BANNED = [
  'in one calm place', 'one connected system', 'how the cost is counted',
  'the ai company charges by the amount of text', 'entries cannot be edited or deleted',
  'reason (kept in the audit log)', 'add a brand when one', "mark today's attendance",
  'save password and continue', 'making the voice', 'nothing is stuck',
  'writing down what you said', 'waiting for a decision', 'you are all caught up. nothing is waiting',
  'all good — nothing needs attention', 'pick a password only you know', 'nobody else ever knows it',
  'attendance cannot be marked for a future date', 'turn off to stop every ai feature',
  'what one use of each ai feature costs', 'turn a workspace off to stop ai there only',
  'reported ai answers', 'show handled too', 'everything else is free:',
  '#0f766e', '15,118,110', '15, 118, 110',
];

function* files(p) {
  let st; try { st = statSync(p); } catch { return; }
  if (st.isDirectory()) { for (const n of readdirSync(p)) if (n !== 'node_modules' && n !== 'dist') yield* files(join(p, n)); }
  else if (EXT.test(p)) yield p;
}

test('no borrowed wording or colour in shipped code', () => {
  const hits = [];
  for (const d of DIRS) for (const f of files(join(root, d))) {
    const t = readFileSync(f, 'utf8').toLowerCase().replace(/[’‘]/g, "'").replace(/…/g, '...');
    for (const b of BANNED) if (t.includes(b)) hits.push(`${f.slice(root.length + 1)}: "${b}"`);
  }
  assert.deepEqual(hits, [], `Write this in Agentify's own words instead:\n${hits.join('\n')}`);
});
