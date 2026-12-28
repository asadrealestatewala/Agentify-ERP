// v1.197: Ask answers in the workspace's own deal words. Help guides, release notes, screens and tours say Token and
// Bayana; outside Pakistan they are passed through the pack's dealText (Initial deposit / Firm deposit in Canada).
// Only text about the token/bayana is touched, and Pakistan's dealText changes nothing, so Pakistani answers stay the same.
import { currentRegion } from '../regions/runtime.js';

const mentions = (about) => /bayana/i.test(typeof about === 'string' ? about : JSON.stringify(about || ''));

/** One text in this workspace's deal words; `about` is the guide/release/tour it belongs to. */
export const askDealText = (text, about = text) => (typeof text === 'string' && mentions(about) ? currentRegion().dealText(text) : text);

const guide = (g) => {
  if (!mentions(g)) return g;
  const w = (s) => askDealText(s, g);
  return { ...g, title: w(g.title), who: w(g.who), steps: (g.steps || []).map(w), limits: g.limits?.map(w), faq: (g.faq || []).map((f) => ({ ...f, q: w(f.q), a: w(f.a) })) };
};

/** searchKnowledge hits (guide, screen, release) in this workspace's deal words. */
export const askDealHits = (hits) => hits.map((h) => {
  if (h.type === 'guide') return { ...h, guide: guide(h.guide) };
  if (h.type === 'screen') { const sc = h.screen; return { ...h, screen: { ...sc, label: askDealText(sc.label), about: askDealText(sc.about) } }; }
  if (h.type === 'release' && mentions([h.title, h.item])) return { ...h, title: askDealText(h.title, [h.title, h.item]), item: { ...h.item, text: askDealText(h.item.text, [h.title, h.item]), where: askDealText(h.item.where, [h.title, h.item]) } };
  return h;
});

/** A searchDocs hit on the built-in system notes (not the company's own notes) in this workspace's deal words. */
export const askDealDoc = (x) => (mentions(x.doc) ? { ...x, doc: { ...x.doc, title: askDealText(x.doc.title, x.doc), text: askDealText(x.doc.text, x.doc) } } : x);
