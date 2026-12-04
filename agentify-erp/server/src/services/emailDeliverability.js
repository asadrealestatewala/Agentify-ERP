// Deliverability check for a workspace's sending domain (v1.159): DNS that mailbox providers look at, the workspace's own
// bounce and complaint rates, and warm-up. Read-only: nothing is changed at the DNS provider or the e-mail provider.
// Gmail and Yahoo expect bulk senders to have SPF + DKIM (the provider records), a DMARC record, a complaint rate under 0.3%
// and one-click unsubscribe (campaign mail has it). We warn earlier than their limits.
import dnsPromises from 'node:dns/promises';
import { pdb } from './tenantEmail.js';
import { listDomains, warmupState } from './emailSenders.js';

let resolver = { txt: (n) => dnsPromises.resolveTxt(n), mx: (n) => dnsPromises.resolveMx(n) };
export const setDnsResolver = (r) => { resolver = r || { txt: (n) => dnsPromises.resolveTxt(n), mx: (n) => dnsPromises.resolveMx(n) }; };

const txt = async (name) => { try { return (await resolver.txt(name)).map((parts) => parts.join('')); } catch { return []; } };
const mx = async (name) => { try { return await resolver.mx(name); } catch { return []; } };

/** Bounce and complaint rates over the last 30 days (accepted messages only). */
export function sendingRates(tenantId, nowMs = Date.now()) {
  const since = new Date(nowMs - 30 * 86400000).toISOString().slice(0, 19).replace('T', ' ');
  const r = pdb().prepare(`SELECT COUNT(*) sent, SUM(status='bounced') bounced, SUM(status='complained') complained FROM email_queue
    WHERE tenant_id=? AND accepted_at>=? AND quota_state='committed'`).get(tenantId, since);
  const sent = r.sent || 0;
  return { sent, bounced: r.bounced || 0, complained: r.complained || 0, bounce_rate: sent ? Math.round(((r.bounced || 0) * 10000) / sent) / 100 : 0, complaint_rate: sent ? Math.round(((r.complained || 0) * 10000) / sent) / 100 : 0 };
}

/** One domain's checklist: [{ key, label, state: 'ok'|'warn'|'fail'|'info', detail, fix }]. */
export async function checkDomainHealth(tenant, domainId, nowMs = Date.now()) {
  const dom = listDomains(tenant.id).find((d) => d.id === Number(domainId));
  if (!dom) return null;
  const items = [];
  const recs = dom.records || [];
  const recOk = (re) => recs.filter((r) => re.test(`${r.purpose || ''} ${r.name} ${r.value}`)).every((r) => r.status === 'verified') && recs.some((r) => re.test(`${r.purpose || ''} ${r.name} ${r.value}`));
  items.push(dom.verified
    ? { key: 'verified', label: 'Domain verified for sending', state: 'ok', detail: 'The provider confirmed the records it gave you.' }
    : { key: 'verified', label: 'Domain verified for sending', state: 'fail', detail: dom.error || 'The DNS records are not confirmed yet.', fix: 'Publish the records shown above at your domain provider, then press Check now.' });
  items.push(recOk(/dkim|domainkey/i)
    ? { key: 'dkim', label: 'DKIM signature', state: 'ok', detail: 'Messages are signed for your domain.' }
    : { key: 'dkim', label: 'DKIM signature', state: dom.verified ? 'warn' : 'fail', detail: 'The DKIM record is missing or not confirmed.', fix: 'Add the TXT record named ...domainkey... from the list above.' });
  items.push(recOk(/spf|v=spf1|mx/i)
    ? { key: 'spf', label: 'SPF and bounce address', state: 'ok', detail: 'The sending subdomain is authorised.' }
    : { key: 'spf', label: 'SPF and bounce address', state: dom.verified ? 'warn' : 'fail', detail: 'The SPF / MX records for the sending subdomain are missing or not confirmed.', fix: 'Add the MX and TXT (v=spf1) records from the list above.' });
  const rootSpf = (await txt(dom.domain)).filter((t) => /^v=spf1/i.test(t));
  if (rootSpf.length > 1) items.push({ key: 'spf_root', label: 'One SPF record on your domain', state: 'fail', detail: `Your domain has ${rootSpf.length} SPF records; mailbox providers then ignore all of them.`, fix: 'Merge them into one TXT record that starts with v=spf1.' });
  const dmarc = (await txt(`_dmarc.${dom.domain}`)).find((t) => /^v=DMARC1/i.test(t));
  const policy = dmarc ? (/;\s*p=(\w+)/i.exec(dmarc)?.[1] || 'none').toLowerCase() : null;
  items.push(!dmarc
    ? { key: 'dmarc', label: 'DMARC record', state: 'warn', detail: 'No DMARC record found. Gmail and Yahoo expect one from anyone who sends campaigns.', fix: `Add a TXT record named _dmarc.${dom.domain} with the value: v=DMARC1; p=none; rua=mailto:dmarc@${dom.domain}` }
    : { key: 'dmarc', label: 'DMARC record', state: 'ok', detail: `Found, policy "${policy}".${policy === 'none' ? ' You can tighten it to quarantine later, once everything sends correctly.' : ''}` });
  const mxs = await mx(dom.domain);
  items.push(mxs.length
    ? { key: 'mx', label: 'Your domain can receive mail', state: 'ok', detail: `Mail for ${dom.domain} is handled by ${mxs.sort((a, b) => a.priority - b.priority)[0].exchange}.` }
    : { key: 'mx', label: 'Your domain can receive mail', state: 'info', detail: 'No mailbox (MX) found on the domain itself. Replies that do not come back to Agentify would be lost.', fix: 'Set up mailboxes for the domain (for example Google Workspace or Zoho), or ask us to switch reply capture on.' });
  const rates = sendingRates(tenant.id, nowMs);
  items.push(rates.sent < 50
    ? { key: 'bounces', label: 'Bounce rate (30 days)', state: 'info', detail: `${rates.sent} emails sent; too few to judge yet.` }
    : rates.bounce_rate > 2
      ? { key: 'bounces', label: 'Bounce rate (30 days)', state: 'warn', detail: `${rates.bounce_rate}% of ${rates.sent} emails bounced.`, fix: 'Clean old or bought lists before sending campaigns; bounced addresses are already blocked automatically.' }
      : { key: 'bounces', label: 'Bounce rate (30 days)', state: 'ok', detail: `${rates.bounce_rate}% of ${rates.sent} emails bounced.` });
  if (rates.sent >= 50) items.push(rates.complaint_rate >= 0.1
    ? { key: 'complaints', label: 'Spam complaints (30 days)', state: 'warn', detail: `${rates.complaint_rate}% of recipients marked an email as spam (keep it under 0.1%).`, fix: 'Only email people who agreed to it, and make the unsubscribe link easy to find.' }
    : { key: 'complaints', label: 'Spam complaints (30 days)', state: 'ok', detail: `${rates.complaint_rate}% marked as spam.` });
  const w = warmupState({ ...dom, warmup: dom.warmup ? 1 : 0 }, nowMs);
  if (w) items.push(w.active
    ? { key: 'warmup', label: 'Warm-up', state: 'info', detail: `Day ${w.day} of ${w.days}: campaigns from this domain send at most ${w.daily_cap} emails today; the rest go out on the next days automatically.` }
    : { key: 'warmup', label: 'Warm-up', state: 'ok', detail: dom.warmup ? 'Finished. Campaigns send without a daily warm-up cap.' : 'Switched off for this domain.' });
  if (dom.click_tracking) items.push({ key: 'tracking', label: 'Click tracking', state: 'info', detail: 'Links are rewritten to count clicks. A few strict spam filters dislike rewritten links; switch it off if campaigns land in spam.' });
  const worst = items.some((i) => i.state === 'fail') ? 'fail' : items.some((i) => i.state === 'warn') ? 'warn' : 'ok';
  return { domain: dom.domain, state: worst, items, rates, checked_at: new Date(nowMs).toISOString() };
}
