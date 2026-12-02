// Small metal chip for a partner tier (Silver, Gold, Platinum, Diamond). Tier colours appear on this chip and the badges only.
import { tierInfo } from '../../../shared/partnerTiers.js';

export default function PartnerTierChip({ tier, size = 'md' }) {
  const t = tierInfo(typeof tier === 'string' ? tier : tier?.id);
  if (!t) return null;
  const sm = size === 'sm';
  return (
    <span title={`${t.label}: set by the plan`} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: sm ? '2px 9px' : '4px 12px', borderRadius: 999,
      background: `linear-gradient(135deg, ${t.light}, ${t.mid} 55%, ${t.dark})`, color: t.ink, fontWeight: 700, fontSize: sm ? 11 : 12.5, letterSpacing: 0.6,
      whiteSpace: 'nowrap', border: `1px solid ${t.dark}` }}>
      <span aria-hidden="true" style={{ width: sm ? 5 : 6, height: sm ? 5 : 6, background: t.ink, transform: 'rotate(45deg)', display: 'inline-block' }} />
      {t.label}
    </span>
  );
}
