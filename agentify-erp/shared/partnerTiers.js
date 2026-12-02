// Partner tiers (Verified, Silver, Gold, Platinum, Diamond) for the Agentify Partner Network. A workspace's tier comes from the plan it pays for,
// so the badge, certificate and website seal change on their own when it upgrades or downgrades. The platform team can pin a tier on any
// plan in Console > Plans (column plans.partner_tier: a tier id, 'none', or empty for automatic). Tier colours are used on the badges only;
// the rest of the product keeps the brand teal.

export const TIER_IDS = ['verified', 'silver', 'gold', 'platinum', 'diamond'];

/** Display data per tier. `light`/`mid`/`dark` are the metal gradient stops, `ink` the text colour on the metal, `glow` an accent for dark backgrounds. */
export const PARTNER_TIERS = {
  verified: { id: 'verified', rank: 0, label: 'Verified Partner', short: 'Verified', light: '#dff3ee', mid: '#8ccfc2', dark: '#3a9e8c', ink: '#063b33', glow: '#9fd9cd' },
  silver: { id: 'silver', rank: 1, label: 'Silver Partner', short: 'Silver', light: '#f1f3f5', mid: '#c3cad2', dark: '#8a949f', ink: '#29323c', glow: '#d5dbe1' },
  gold: { id: 'gold', rank: 2, label: 'Gold Partner', short: 'Gold', light: '#f6e7bd', mid: '#d9c08f', dark: '#a9844c', ink: '#3b2a0c', glow: '#e4cc94' },
  platinum: { id: 'platinum', rank: 3, label: 'Platinum Partner', short: 'Platinum', light: '#eef2f7', mid: '#b9c6d6', dark: '#6f8299', ink: '#1b2838', glow: '#c9d5e3' },
  diamond: { id: 'diamond', rank: 4, label: 'Diamond Partner', short: 'Diamond', light: '#e6f8ff', mid: '#9fdcf2', dark: '#3f9cc4', ink: '#07324a', glow: '#a9e4f7' },
};

/** The tier each known plan gets automatically: Verified = entry plans, Silver = Agency Growth, Gold starts at Agency Pro, Platinum = Developer, Diamond = Enterprise. */
export const DEFAULT_PLAN_TIERS = {
  // the plan ladder on sale since v1.89
  lad_agent_plus: 'verified', lad_agency_starter: 'verified',
  lad_agency_growth: 'silver',
  lad_agency_pro: 'gold',
  lad_developer: 'platinum',
  lad_enterprise: 'diamond',
  // older plans some workspaces are still on (placed by their monthly price)
  starter: 'verified', tier1: 'verified', con_starter: 'verified',
  tier2: 'verified',
  growth: 'gold', tier3: 'gold', con_professional: 'gold',
  enterprise: 'diamond', con_enterprise: 'diamond',
};

/** Billing home currency of the plan ladder, and the monthly price bands (in it) used for a custom plan that has no tier set. */
export const HOME_CURRENCY = 'PKR';
const PRICE_BANDS = [[10000, 'verified'], [15000, 'silver'], [30000, 'gold'], [80000, 'platinum'], [Infinity, 'diamond']];
const NO_TIER_PLANS = new Set(['trial', 'legacy', 'manual', 'free_site', 'website']);

/**
 * The tier id for a plan, or null for no tier. `plan` is the plan row ({ partner_tier, price }) when known.
 * Order: a tier pinned on the plan ('none' means no tier), then the confirmed mapping, then the plan's monthly price in the home currency.
 */
export function tierForPlan(planId, plan = null) {
  const pinned = plan?.partner_tier;
  if (pinned === 'none') return null;
  if (pinned && PARTNER_TIERS[pinned]) return pinned;
  if (!planId || NO_TIER_PLANS.has(planId)) return null;
  if (DEFAULT_PLAN_TIERS[planId]) return DEFAULT_PLAN_TIERS[planId];
  const month = Number(plan?.price?.[HOME_CURRENCY]?.month);
  if (Number.isFinite(month) && month > 0) return PRICE_BANDS.find(([max]) => month < max)[1];
  return null;
}

/** Tier display data for an id (null for none). */
export const tierInfo = (id) => (id && PARTNER_TIERS[id]) || null;
