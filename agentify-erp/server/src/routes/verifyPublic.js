import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { asyncH, notFound } from '../util.js';
import { publicLetter, brandLogoPath } from '../services/allotment.js';
import * as partner from '../services/partnerCert.js';
import { siteOrigin } from '../services/marketing.js';

/**
 * Public document verification (no sign-in): the QR code on an allotment letter opens /verify/allotment/<token> on the
 * workspace's own address, and that page reads this API. Only the letter's own copy is returned (no CNIC, phone,
 * e-mail, price or payments); an unknown token answers 404 exactly like a wrong one.
 */
const r = Router();
r.use(rateLimit({ windowMs: 60_000, limit: 60, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many requests' } }));
r.use((req, res, next) => { res.setHeader('Cache-Control', 'no-store'); res.setHeader('X-Robots-Tag', 'noindex'); next(); });

r.get('/allotment/:token', asyncH((req, res) => {
  const l = publicLetter(req.params.token, { log: { userAgent: req.get('user-agent') } });
  if (!l) throw notFound('No letter matches this code. It may have been mistyped or is not genuine.');
  res.json(l);
}));
r.get('/allotment/:token/logo', asyncH((req, res) => {
  if (!publicLetter(req.params.token)) throw notFound();
  const p = brandLogoPath();
  if (!p) throw notFound();
  res.sendFile(p);
}));

// Partner certificates are checked on the main address: the page shows only the certified name, number and start month.
r.get('/partner/:code', asyncH((req, res) => {
  const v = partner.publicView(req.params.code, { log: true });
  if (!v) throw notFound('No partner certificate matches this code. It may have been mistyped or is not genuine.');
  res.json(v);
}));
// A live seal for the partner's own website: it turns grey when the certificate is no longer in force.
r.get('/partner/:code/badge.svg', asyncH((req, res) => {
  const v = partner.publicView(req.params.code);
  if (!v) throw notFound();
  const cert = { code: v.code, cert_no: v.cert_no, display_name: v.name, location: v.location, issued_at: partner.sinceIso(req.params.code), tier: v.tier };
  res.set('Cache-Control', 'public, max-age=300').type('image/svg+xml').send(partner.badgeSvg(cert, siteOrigin(req), 'seal', 'midnight', { inactive: !v.valid }));
}));

export default r;
