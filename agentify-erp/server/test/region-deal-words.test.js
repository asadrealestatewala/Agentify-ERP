// v1.177: brokerage deal words per country. Pakistan keeps Token, Bayana and CDA; other packs use their own deposit words.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildRegion } from '../../shared/region/index.js';

const pack = (c) => JSON.parse(fs.readFileSync(new URL(`../src/regions/packs/${c}.json`, import.meta.url)));
const region = (c) => { const p = pack(c); return buildRegion({ ...p, region: c }); };

test('Pakistan deal screens are unchanged', () => {
  const pk = region('PK');
  for (const t of ['Token & bayana', 'Receive token', 'Confirm bayana', 'Bayana (incl. token)', 'Token & bayana applied to the sale']) assert.equal(pk.dealText(t), t);
  assert.equal(pk.localize('Token & Bayana'), 'Token & Bayana');
  assert.equal(pk.dealChargeLabel('cda', 'CDA charges'), 'CDA charges');
  assert.equal(buildRegion({}).dealText('Confirm bayana'), 'Confirm bayana');
});

test('US, UK, UAE and Canada use their own deposit words and charges', () => {
  const us = region('US');
  assert.equal(us.localize('Token & Bayana'), 'Deposits & earnest money');
  assert.equal(us.dealText('Token & bayana'), 'Deposits & earnest money');
  assert.equal(us.dealText('Receive token'), 'Receive holding deposit');
  assert.equal(us.dealText('Bayana (incl. token)'), 'Earnest money (incl. holding deposit)');
  assert.equal(us.dealChargeLabel('cda', 'CDA charges'), 'Title & escrow fees');
  const ae = region('AE');
  assert.equal(ae.dealText('Confirm bayana'), 'Confirm MOU deposit');
  assert.equal(ae.dealChargeLabel('cda', 'CDA charges'), 'DLD transfer fee');
  assert.equal(region('UK').dealText('Bayana received'), 'Exchange deposit received');
  assert.equal(region('CA').dealChargeLabel('cda', 'CDA charges'), 'Land transfer tax');
  for (const c of ['US', 'UK', 'AE', 'CA']) {
    const r = region(c);
    for (const t of ['Token & bayana', 'Record a token when a client reserves a property. It stays refundable until the bayana is confirmed.']) assert.doesNotMatch(r.dealText(t), /token|bayana/i, `${c}: ${t}`);
    assert.doesNotMatch(r.dealChargeLabel('cda', 'CDA charges'), /CDA/, c);
    assert.equal(r.localize('API token'), 'API token', 'other screens keep the word token');
  }
});
