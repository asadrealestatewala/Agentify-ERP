// Partner tiers: the tier follows the plan (pinned tier, then the standard mapping, then the PKR price), and badges/PDF show it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tierForPlan, TIER_IDS, PARTNER_TIERS } from '../../shared/partnerTiers.js';

test('ladder plans map to the confirmed tiers', () => {
  assert.equal(tierForPlan('lad_agent_plus'), 'verified');
  assert.equal(tierForPlan('lad_agency_starter'), 'verified');
  assert.equal(tierForPlan('lad_agency_growth'), 'silver');
  assert.equal(tierForPlan('lad_agency_pro'), 'gold');
  assert.equal(tierForPlan('lad_developer'), 'platinum');
  assert.equal(tierForPlan('lad_enterprise'), 'diamond');
});

test('trials and free plans have no tier; a pinned tier wins; custom plans use the PKR price', () => {
  for (const id of ['trial', 'legacy', 'manual', 'free_site', null]) assert.equal(tierForPlan(id), null);
  assert.equal(tierForPlan('lad_agency_growth', { partner_tier: 'gold' }), 'gold');
  assert.equal(tierForPlan('lad_agency_pro', { partner_tier: 'none' }), null);
  assert.equal(tierForPlan('custom_x', { price: { PKR: { month: 4000 } } }), 'verified');
  assert.equal(tierForPlan('custom_x', { price: { PKR: { month: 12000 } } }), 'silver');
  assert.equal(tierForPlan('custom_x', { price: { PKR: { month: 18000 } } }), 'gold');
  assert.equal(tierForPlan('custom_x', { price: { PKR: { month: 40000 } } }), 'platinum');
  assert.equal(tierForPlan('custom_x', { price: { PKR: { month: 90000 } } }), 'diamond');
  assert.equal(tierForPlan('custom_x', {}), null);
  assert.deepEqual(TIER_IDS.map((t) => PARTNER_TIERS[t].rank), [0, 1, 2, 3, 4]);
});

test('badges and certificate show the tier', async () => {
  const P = await import('../src/services/partnerCert.js');
  const cert = { code: 'ABCD2345', cert_no: 'AGP-2026-00001', display_name: 'Test Realty', location: '', issued_at: '2026-12-01', tier: { id: 'gold' } };
  for (const kind of ['square', 'story', 'wide', 'seal']) assert.match(P.badgeSvg(cert, 'https://x.test', kind), /GOLD PARTNER/);
  assert.doesNotMatch(P.badgeSvg({ ...cert, tier: null }, 'https://x.test', 'square'), /PARTNER<\/text>|GOLD/);
  assert.doesNotMatch(P.badgeSvg(cert, 'https://x.test', 'seal', 'midnight', { inactive: true }), /GOLD/);
  const pdf = await P.certificatePdf(cert, 'https://x.test');
  assert.ok(pdf.length > 1000);
});
