// v1.197: Ask answers from help guides in the workspace's own deal words. Canada reads Initial deposit / Firm deposit;
// Pakistan's answers are exactly what they were.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'erp-askdeal-'));
process.env.ERP_DATA_DIR = dir;
process.env.ERP_UPLOAD_DIR = path.join(dir, 'uploads');
process.env.ERP_DB = path.join(dir, 'a.db');
delete process.env.ERP_BASE_DOMAIN;

const { platformDb } = await import('../src/platform.js');
const { als } = await import('../src/context.js');
const { material, menuMap } = await import('../src/services/askAi.js');
const { askDealHits } = await import('../src/services/askDealWords.js');
const { searchKnowledge } = await import('../../shared/guides.js');
platformDb();

const inRegion = (region, fn) => als.run({ tenant: { id: 900, region, money_scale: 2 } }, fn);
const Q = 'how do I receive a token and confirm bayana?';

test('Pakistan: Ask material is exactly the raw help guides', () => {
  inRegion('PK', () => {
    const raw = searchKnowledge(Q).slice(0, 8);
    assert.deepEqual(askDealHits(raw), raw);
    const mat = material(Q);
    assert.ok(mat.length);
    assert.match(JSON.stringify(mat), /bayana/i);
  });
});

test('Canada: Ask material says Initial deposit / Firm deposit, never bayana', () => {
  inRegion('CA', () => {
    const mat = JSON.stringify(material(Q));
    assert.ok(mat.length > 10);
    assert.doesNotMatch(mat, /bayana/i);
    assert.match(mat, /firm deposit|initial deposit|Deals & deposits/i);
    const hits = askDealHits(searchKnowledge(Q).slice(0, 8));
    // search keywords and developer notes keep the Pakistani words (people may still type them); what is shown changes
    const shown = hits.map((h) => (h.guide ? { ...h.guide, keywords: [], internal: [] } : h.screen || h.item));
    assert.doesNotMatch(JSON.stringify(shown), /bayana/i);
  });
});
