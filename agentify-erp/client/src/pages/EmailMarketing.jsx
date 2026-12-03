// Email > Campaigns, Templates and Reports (v1.159). Campaigns go to a filtered list of contacts who agreed to marketing
// email, from a verified address on the workspace's own domain, with an unsubscribe link and the business address added
// automatically. Templates are designed with the drag-and-drop builder. Reports show how personal email and campaigns did.
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Card, Empty, Field, Loading, PageHead, Select, StatusBadge, ConfirmDialog, Modal } from '../components/ui.jsx';
import EmailBuilder from '../components/EmailBuilder.jsx';
import { api } from '../api.js';
import { useAuth, useFetch, useLookups, useToast } from '../context.jsx';
import { dateTimeUtc } from '../format.js';
import { STARTER_BLOCKS, DEFAULT_SETTINGS } from '../../../shared/emailBlocks.js';

const C_TONE = { draft: 'grey', scheduled: 'blue', sending: 'blue', sent: 'green', paused: 'amber', cancelled: 'grey' };
const C_LABEL = { draft: 'Draft', scheduled: 'Scheduled', sending: 'Sending', sent: 'Sent', paused: 'Paused', cancelled: 'Stopped' };
const pct = (v) => `${v ?? 0}%`;
const localInput = (ms) => { const d = new Date(ms); const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };

function ManagersOnly() {
  const { user } = useAuth();
  if (!user?.own_scope) return null;
  return <Card><Empty title="Campaigns are for managers" hint="Ask your manager or admin to send a campaign. You can still email your own contacts from their page or the Email inbox." /></Card>;
}

// ------------------------------------------------------------------ templates
function TemplateEditor({ id, onDone }) {
  const toast = useToast();
  const [t, setT] = useState(id ? null : { name: '', subject: '', preheader: '', blocks: STARTER_BLOCKS, settings: DEFAULT_SETTINGS });
  useEffect(() => { if (id) api.get(`/api/email/templates/${id}`).then(setT).catch((e) => toast(e.message, 'err')); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!t) return <Loading />;
  const save = async () => { try { await (id ? api.put(`/api/email/templates/${id}`, t) : api.post('/api/email/templates', t)); toast('Template saved', 'ok'); onDone(); } catch (e) { toast(e.message, 'err'); } };
  return (
    <div>
      <PageHead title={id ? `Edit ${t.name || 'template'}` : 'New email template'} sub="Design once, reuse in campaigns."><button className="btn" onClick={onDone}>Back</button><button className="btn primary" onClick={save} disabled={!t.name.trim()}>Save template</button></PageHead>
      <Card>
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(220px,1fr))', gap: 10 }}>
          <Field label="Template name" required><input className="input" maxLength={120} value={t.name} onChange={(e) => setT({ ...t, name: e.target.value })} aria-label="Template name" /></Field>
          <Field label="Suggested subject"><input className="input" maxLength={200} value={t.subject} onChange={(e) => setT({ ...t, subject: e.target.value })} aria-label="Suggested subject" /></Field>
          <Field label="Preview text" hint="Shown after the subject in most inboxes"><input className="input" maxLength={200} value={t.preheader || ''} onChange={(e) => setT({ ...t, preheader: e.target.value })} aria-label="Preview text" /></Field>
        </div>
        <EmailBuilder blocks={t.blocks} settings={t.settings} preheader={t.preheader} onChange={(v) => setT({ ...t, ...v })} />
      </Card>
    </div>
  );
}

export function EmailTemplates() {
  const toast = useToast();
  const { user } = useAuth();
  const [edit, setEdit] = useState(null); // null | 'new' | id
  const [del, setDel] = useState(null);
  const { data, reload } = useFetch(user?.own_scope ? null : '/api/email/templates');
  if (user?.own_scope) return <div><PageHead title="Email templates" /><ManagersOnly /></div>;
  if (edit) return <TemplateEditor id={edit === 'new' ? null : edit} onDone={() => { setEdit(null); reload(); }} />;
  return (
    <div>
      <PageHead title="Email templates" sub="Designs for campaigns, made with drag-and-drop blocks: headings, text, pictures, buttons and property cards."><button className="btn primary" onClick={() => setEdit('new')} data-tour="email-template-new">New template</button></PageHead>
      <Card flush>
        {!data ? <Loading rows={3} /> : !data.length ? <Empty title="No templates yet" hint="Make one for your monthly newsletter or new launches, then pick it when you create a campaign." /> : (
          <div className="table-wrap"><table className="t"><thead><tr><th>Name</th><th>Subject</th><th>Made by</th><th>Updated</th><th /></tr></thead><tbody>
            {data.map((x) => <tr key={x.id}><td><button className="btn ghost sm" onClick={() => setEdit(x.id)}><b>{x.name}</b></button></td><td>{x.subject || '—'}</td><td>{x.created_by_name || '—'}</td><td className="nowrap">{dateTimeUtc(x.updated_at)}</td>
              <td className="row" style={{ gap: 4 }}><button className="btn sm" onClick={() => setEdit(x.id)}>Edit</button><button className="btn sm danger" onClick={() => setDel(x)}>Delete</button></td></tr>)}
          </tbody></table></div>)}
      </Card>
      {del && <ConfirmDialog title={`Delete ${del.name}?`} message="Campaigns already made from it keep their own copy." confirmLabel="Delete template" danger onCancel={() => setDel(null)} onConfirm={async () => { try { await api.del(`/api/email/templates/${del.id}`); reload(); } catch (e) { toast(e.message, 'err'); } setDel(null); }} />}
    </div>
  );
}

// ------------------------------------------------------------------ campaigns
function Audience({ a, set }) {
  const { stages, users, list } = useLookups();
  const lists = useFetch('/api/smart-lists').data || [];
  const [tag, setTag] = useState('');
  const toggle = (k, v) => set({ ...a, [k]: (a[k] || []).includes(v) ? a[k].filter((x) => x !== v) : [...(a[k] || []), v] });
  return (
    <div className="stack" style={{ gap: 10 }} data-tour="email-campaign-audience">
      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(200px,1fr))', gap: 10 }}>
        <Field label="Smart list (optional)"><Select value={a.smart_list_id || ''} onChange={(v) => set({ ...a, smart_list_id: v ? Number(v) : null })} options={lists.map((l) => ({ value: l.id, label: l.name }))} placeholder="All contacts" /></Field>
        <Field label="Who"><Select allowEmpty={false} value={a.type || 'all'} onChange={(v) => set({ ...a, type: v })} options={[{ value: 'all', label: 'Leads and customers' }, { value: 'lead', label: 'Leads only' }, { value: 'customer', label: 'Customers only' }]} /></Field>
      </div>
      <Field label="Stages" hint="None ticked = every stage"><div className="opt-row">{stages.map((s) => <button type="button" key={s.id} className={`opt ${(a.stage_ids || []).includes(s.id) ? 'on' : ''}`} onClick={() => toggle('stage_ids', s.id)}>{s.value}</button>)}</div></Field>
      <Field label="Lead sources" hint="None ticked = every source"><div className="opt-row">{list('lead_source').map((s) => <button type="button" key={s} className={`opt ${(a.sources || []).includes(s) ? 'on' : ''}`} onClick={() => toggle('sources', s)}>{s}</button>)}</div></Field>
      <Field label="Assigned to" hint="None ticked = everyone's contacts"><div className="opt-row">{users.filter((u) => u.active !== 0).map((u) => <button type="button" key={u.id} className={`opt ${(a.agent_ids || []).includes(u.id) ? 'on' : ''}`} onClick={() => toggle('agent_ids', u.id)}>{u.name}</button>)}</div></Field>
      <Field label="Has any of these tags">
        <div className="row wrap" style={{ gap: 6 }}>{(a.tags || []).map((t) => <span key={t} className="tag">{t} <button type="button" className="btn ghost sm" style={{ height: 16, padding: 0 }} onClick={() => toggle('tags', t)} aria-label={`Remove ${t}`}>×</button></span>)}
          <input className="input" style={{ maxWidth: 200 }} value={tag} placeholder="Type a tag, press Enter" onChange={(e) => setTag(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && tag.trim()) { e.preventDefault(); if (!(a.tags || []).includes(tag.trim())) toggle('tags', tag.trim()); setTag(''); } }} aria-label="Tag" /></div>
      </Field>
    </div>
  );
}

function AudienceCount({ audience }) {
  const [p, setP] = useState(null);
  const key = JSON.stringify(audience);
  useEffect(() => { let live = true; const h = setTimeout(() => api.post('/api/email/audience/preview', { audience }).then((x) => live && setP(x)).catch(() => live && setP(null)), 300); return () => { live = false; clearTimeout(h); }; }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!p) return <p className="muted">Counting…</p>;
  const skipped = Object.entries(p.skipped);
  return (
    <div className={`alert ${p.eligible ? 'info' : 'warn'}`} data-tour="email-campaign-count">
      <b>{p.eligible.toLocaleString()}</b> of {p.matched.toLocaleString()} matching contacts can receive this campaign.
      {skipped.length > 0 && <> Skipped: {skipped.map(([k, n]) => `${n} ${k}`).join(', ')}.</>}
      {p.too_many && <> This is more than one campaign can send; narrow the audience.</>}
      {!p.eligible && <> Only contacts with recorded marketing consent receive campaigns.</>}
    </div>
  );
}

function CampaignEditor({ id, onDone }) {
  const toast = useToast();
  const nav = useNavigate();
  const info = useFetch('/api/email/compose').data;
  const templates = useFetch('/api/email/templates').data || [];
  const [c, setC] = useState(id ? null : { name: '', sender_id: '', subject: '', subject_b: '', preheader: '', blocks: STARTER_BLOCKS, settings: DEFAULT_SETTINGS, audience: { type: 'all' } });
  const [ab, setAb] = useState(false);
  const [step, setStep] = useState('setup');
  const [when, setWhen] = useState(null);
  const [savedId, setSavedId] = useState(id);
  useEffect(() => { if (id) api.get(`/api/email/campaigns/${id}`).then((x) => { setC({ ...x, sender_id: x.sender_id || '', subject_b: x.subject_b || '' }); setAb(!!x.subject_b); }).catch((e) => toast(e.message, 'err')); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (c && !c.sender_id && info?.senders?.[0]) setC((x) => ({ ...x, sender_id: info.senders[0].id })); }, [info, c?.sender_id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!c) return <Loading />;
  const locked = !['draft', 'scheduled', 'paused'].includes(c.status || 'draft');
  const body = () => ({ ...c, sender_id: c.sender_id ? Number(c.sender_id) : null, subject_b: ab ? c.subject_b : '' });
  const save = async (quiet) => {
    try {
      const out = savedId ? await api.put(`/api/email/campaigns/${savedId}`, body()) : await api.post('/api/email/campaigns', body());
      setSavedId(out.id); setC({ ...out, sender_id: out.sender_id || '', subject_b: out.subject_b || '' });
      if (!quiet) toast('Draft saved', 'ok');
      return out.id;
    } catch (e) { toast(e.message, 'err'); return null; }
  };
  const test = async () => { const cid = await save(true); if (!cid) return; try { await api.post(`/api/email/campaigns/${cid}/test`); toast('Test sent to your own email address', 'ok'); } catch (e) { toast(e.message, 'err'); } };
  const go = async (at) => {
    const cid = await save(true); if (!cid) return;
    try { const out = await api.post(`/api/email/campaigns/${cid}/schedule`, { at: at ? new Date(at).toISOString() : null }); toast(at ? `Scheduled for ${out.eligible} contacts` : `Sending to ${out.eligible} contacts`, 'ok'); onDone(); nav(`/email/campaigns/${cid}`); } catch (e) { toast(e.message, 'err'); }
    setWhen(null);
  };
  const applyTemplate = async (tid) => { try { const t = await api.get(`/api/email/templates/${tid}`); setC({ ...c, blocks: t.blocks, settings: t.settings, subject: c.subject || t.subject, preheader: c.preheader || t.preheader || '' }); toast(`Using ${t.name}`, 'ok'); } catch (e) { toast(e.message, 'err'); } };
  const steps = [['setup', '1. Details'], ['audience', '2. Who gets it'], ['design', '3. Design'], ['send', '4. Review and send']];
  return (
    <div>
      <PageHead title={savedId ? c.name || 'Campaign' : 'New campaign'} sub="Send one email to many contacts who agreed to hear from you.">
        <button className="btn" onClick={onDone}>Back</button>
        {!locked && <button className="btn" onClick={() => save(false)} disabled={!c.name.trim()}>Save draft</button>}
      </PageHead>
      {locked && <div className="alert info" style={{ marginBottom: 10 }}>This campaign has been sent. Duplicate it to send a new version.</div>}
      <div className="row wrap" style={{ gap: 6, marginBottom: 10 }}>{steps.map(([k, l]) => <button key={k} className={`chip ${step === k ? 'active' : ''}`} onClick={() => setStep(k)}>{l}</button>)}</div>
      <fieldset disabled={locked} style={{ border: 0, padding: 0, margin: 0 }}>
        {step === 'setup' && <Card>
          <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(240px,1fr))', gap: 10 }}>
            <Field label="Campaign name" required hint="Only your team sees this"><input className="input" maxLength={120} value={c.name} onChange={(e) => setC({ ...c, name: e.target.value })} aria-label="Campaign name" /></Field>
            <Field label="From" hint="A verified address on your domain">{info?.senders?.length ? <select className="input" value={c.sender_id} onChange={(e) => setC({ ...c, sender_id: e.target.value })} aria-label="From">{info.senders.map((s) => <option key={s.id} value={s.id}>{s.display_name ? `${s.display_name} <${s.address}>` : s.address}</option>)}</select> : <div className="alert warn">{info?.reason || 'No verified sender yet.'} <Link to="/settings/email">Email settings</Link></div>}</Field>
            <Field label="Subject" required hint="You can use {{first_name}}"><input className="input" maxLength={200} value={c.subject} onChange={(e) => setC({ ...c, subject: e.target.value })} aria-label="Subject" /></Field>
            <Field label="Preview text" hint="Shown after the subject in most inboxes"><input className="input" maxLength={200} value={c.preheader || ''} onChange={(e) => setC({ ...c, preheader: e.target.value })} aria-label="Preview text" /></Field>
          </div>
          <label className="row" style={{ gap: 6, marginTop: 8 }} data-tour="email-campaign-ab"><input type="checkbox" checked={ab} onChange={(e) => setAb(e.target.checked)} /> Test two subject lines (half the contacts get each; compare opens in the report)</label>
          {ab && <Field label="Second subject (B)"><input className="input" maxLength={200} value={c.subject_b} onChange={(e) => setC({ ...c, subject_b: e.target.value })} aria-label="Second subject" /></Field>}
          <div className="row" style={{ marginTop: 10 }}><button className="btn primary" onClick={() => setStep('audience')}>Next: who gets it</button></div>
        </Card>}
        {step === 'audience' && <Card>
          <Audience a={c.audience} set={(audience) => setC({ ...c, audience })} />
          <div style={{ marginTop: 10 }}><AudienceCount audience={c.audience} /></div>
          <div className="row" style={{ marginTop: 10 }}><button className="btn primary" onClick={() => setStep('design')}>Next: design</button></div>
        </Card>}
        {step === 'design' && <Card actions={templates.length > 0 && <select className="input" style={{ width: 'auto' }} value="" onChange={(e) => e.target.value && applyTemplate(e.target.value)} aria-label="Start from a template"><option value="">Start from a template…</option>{templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>} title="Design">
          <EmailBuilder blocks={c.blocks} settings={c.settings} preheader={c.preheader} onChange={(v) => setC({ ...c, ...v })} />
          <div className="row" style={{ marginTop: 10 }}><button className="btn primary" onClick={() => setStep('send')}>Next: review and send</button></div>
        </Card>}
      </fieldset>
      {step === 'send' && <Card title="Review and send">
        <AudienceCount audience={c.audience} />
        <ul style={{ margin: '8px 0', paddingInlineStart: 18, lineHeight: 1.7 }}>
          <li>Subject: <b>{c.subject || '(none yet)'}</b>{ab && c.subject_b ? <> or <b>{c.subject_b}</b> (A/B test)</> : null}</li>
          <li>An unsubscribe link and your business address are added at the bottom automatically.</li>
          <li>Bounced, unsubscribed and spam-reporting addresses are skipped, now and on every later campaign.</li>
          <li>Replies come back to the Email inbox when reply capture is on for your workspace.</li>
        </ul>
        {!locked && <div className="row wrap" style={{ gap: 8 }} data-tour="email-campaign-send">
          <button className="btn" onClick={test}>Send me a test</button>
          <button className="btn" onClick={() => setWhen(localInput(Date.now() + 3600000))}>Schedule…</button>
          <button className="btn primary" onClick={() => go(null)}>Send now</button>
        </div>}
      </Card>}
      {when != null && <Modal title="Schedule the campaign" onClose={() => setWhen(null)} footer={<><button className="btn" onClick={() => setWhen(null)}>Cancel</button><button className="btn primary" onClick={() => go(when)}>Schedule</button></>}>
        <Field label="Send at (your time)"><input type="datetime-local" className="input" value={when} onChange={(e) => setWhen(e.target.value)} aria-label="Send at" /></Field>
        <p className="muted" style={{ fontSize: 12.5 }}>Up to 90 days ahead. A new domain sends in daily portions while it warms up.</p>
      </Modal>}
    </div>
  );
}

function Stat({ label, value, sub }) { return <div className="es"><span className="muted" style={{ fontSize: 12 }}>{label}</span><b>{value}</b>{sub && <span className="muted" style={{ fontSize: 12 }}>{sub}</span>}</div>; }

function CampaignReport({ id }) {
  const toast = useToast();
  const nav = useNavigate();
  const { data: r, reload } = useFetch(`/api/email/campaigns/${id}/report`);
  useEffect(() => { const h = setInterval(reload, 20000); return () => clearInterval(h); }, [reload]);
  if (!r) return <Loading />;
  const c = r.campaign, t = r.totals;
  const act = async (fn, ok) => { try { const x = await fn(); if (ok) toast(ok, 'ok'); reload(); return x; } catch (e) { toast(e.message, 'err'); return null; } };
  const skipped = Object.entries(r.recipients.skipped);
  return (
    <div>
      <PageHead title={c.name} sub={`Subject: ${c.subject}`}>
        <button className="btn" onClick={() => nav('/email/campaigns')}>All campaigns</button>
        {['draft', 'paused'].includes(c.status) && <button className="btn" onClick={() => nav(`/email/campaigns/${id}/edit`)}>Edit</button>}
        {['scheduled', 'sending', 'paused'].includes(c.status) && <button className="btn danger" onClick={() => act(() => api.post(`/api/email/campaigns/${id}/cancel`), 'Campaign stopped')}>Stop</button>}
        {c.status === 'paused' && <button className="btn primary" onClick={() => act(() => api.post(`/api/email/campaigns/${id}/schedule`, {}), 'Resumed')}>Resume</button>}
        <button className="btn" onClick={async () => { const x = await act(() => api.post(`/api/email/campaigns/${id}/duplicate`)); if (x) nav(`/email/campaigns/${x.id}/edit`); }}>Duplicate</button>
      </PageHead>
      <div className="row" style={{ gap: 8, marginBottom: 10 }}><StatusBadge tone={C_TONE[c.status === 'sent' && t.waiting ? 'sending' : c.status]} label={c.status === 'sent' && t.waiting ? 'Sending' : C_LABEL[c.status]} />{c.started_at && <span className="muted">Started {dateTimeUtc(c.started_at)}</span>}{c.finished_at && <span className="muted">· finished {dateTimeUtc(c.finished_at)}</span>}</div>
      {c.pause_reason && <div className={`alert ${c.status === 'paused' ? 'warn' : 'info'}`} style={{ marginBottom: 10 }}>{c.pause_reason}</div>}
      <div data-tour="email-campaign-report"><Card title="Results">
        <div className="email-stats">
          <Stat label="Sent" value={t.sent.toLocaleString()} sub={t.waiting ? `${t.waiting} still sending` : r.recipients.pending ? `${r.recipients.pending} waiting` : null} />
          <Stat label="Delivered" value={t.delivered.toLocaleString()} />
          <Stat label="Opened" value={r.tracking.opens ? pct(t.open_rate) : '—'} sub={r.tracking.opens ? `${t.opened} people` : 'Counting opens is off'} />
          <Stat label="Clicked" value={r.tracking.clicks ? pct(t.click_rate) : '—'} sub={r.tracking.clicks ? `${t.clicked} people` : 'Counting clicks is off'} />
          <Stat label="Replied" value={pct(t.reply_rate)} sub={`${t.replied} replies`} />
          <Stat label="Bounced" value={pct(t.bounce_rate)} sub={`${t.bounced} now blocked`} />
          <Stat label="Spam reports" value={t.complained} sub="blocked from campaigns" />
          <Stat label="Unsubscribed" value={t.unsubscribed} />
        </div>
        {(!r.tracking.opens || !r.tracking.clicks) && <p className="muted" style={{ fontSize: 12.5 }}>Switch on counting opens and clicks for your domain in <Link to="/settings/email">Settings &gt; Email</Link>. Opens are estimates: some mail apps load pictures automatically, others block them.</p>}
      </Card></div>
      {r.variants && <Card title="Subject line test">
        <div className="table-wrap"><table className="t"><thead><tr><th /><th>Subject</th><th>Sent</th><th>Opened</th><th>Clicked</th><th>Replied</th></tr></thead><tbody>
          {['a', 'b'].map((k) => { const v = r.variants[k]; const best = r.variants.a.open_rate !== r.variants.b.open_rate && v.open_rate === Math.max(r.variants.a.open_rate, r.variants.b.open_rate); return <tr key={k}><td><b>{k.toUpperCase()}</b>{best && <> <StatusBadge tone="green" label="Better" /></>}</td><td>{v.subject}</td><td>{v.sent}</td><td>{pct(v.open_rate)}</td><td>{pct(v.click_rate)}</td><td>{pct(v.reply_rate)}</td></tr>; })}
        </tbody></table></div>
      </Card>}
      <Card title="Who did not get it">
        {skipped.length ? <ul style={{ margin: 0, paddingInlineStart: 18 }}>{skipped.map(([k, n]) => <li key={k}>{n} · {k}</li>)}</ul> : <p className="muted" style={{ margin: 0 }}>Nobody was skipped.</p>}
        <p className="muted" style={{ fontSize: 12.5, marginBottom: 0 }}>Addresses that bounce or report spam are blocked automatically and appear in Settings &gt; Email &gt; Do-not-email list.</p>
      </Card>
    </div>
  );
}

export function EmailCampaigns() {
  const { id, mode } = useParams();
  const nav = useNavigate();
  const { user } = useAuth();
  const { data, reload } = useFetch(user?.own_scope || id ? null : '/api/email/campaigns');
  if (user?.own_scope) return <div><PageHead title="Campaigns" /><ManagersOnly /></div>;
  if (id === 'new') return <CampaignEditor onDone={() => nav('/email/campaigns')} />;
  if (id && mode === 'edit') return <CampaignEditor id={Number(id)} onDone={() => nav('/email/campaigns')} />;
  if (id) return <CampaignReport id={Number(id)} />;
  return (
    <div>
      <PageHead title="Campaigns" sub="One email to many contacts: newsletters, new launches, price drops. Only contacts who agreed to marketing email receive them."><Link className="btn primary" to="/email/campaigns/new" data-tour="email-campaign-new">New campaign</Link></PageHead>
      <Card flush>
        {!data ? <Loading rows={3} /> : !data.length ? <Empty title="No campaigns yet" hint="Create one, choose who gets it, design it with drag-and-drop blocks, send yourself a test, then send or schedule." /> : (
          <div className="table-wrap"><table className="t"><thead><tr><th>Campaign</th><th>Status</th><th>Sent</th><th>When</th><th>By</th></tr></thead><tbody>
            {data.map((c) => <tr key={c.id} style={{ cursor: 'pointer' }} onClick={() => nav(c.status === 'draft' ? `/email/campaigns/${c.id}/edit` : `/email/campaigns/${c.id}`)}>
              <td><b>{c.name}</b><div className="muted" style={{ fontSize: 12 }}>{c.subject}{c.subject_b ? ' · A/B' : ''}</div></td>
              <td><StatusBadge tone={C_TONE[c.status]} label={C_LABEL[c.status]} /></td><td>{c.sent_count}</td>
              <td className="nowrap">{c.finished_at ? dateTimeUtc(c.finished_at) : c.started_at ? dateTimeUtc(c.started_at) : c.scheduled_at ? `for ${dateTimeUtc(c.scheduled_at)}` : '—'}</td><td>{c.created_by_name || '—'}</td></tr>)}
          </tbody></table></div>)}
      </Card>
      <button className="btn ghost sm" style={{ marginTop: 8 }} onClick={reload}>Refresh</button>
    </div>
  );
}

// ------------------------------------------------------------------ reports
export function EmailReports() {
  const [days, setDays] = useState('30');
  const { data } = useFetch('/api/email/reports', { days }, [days]);
  return (
    <div>
      <PageHead title="Email reports" sub="How your team's email and campaigns are doing.">
        <select className="input" style={{ width: 'auto' }} value={days} onChange={(e) => setDays(e.target.value)} aria-label="Period"><option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="90">Last 90 days</option><option value="365">Last 12 months</option></select>
      </PageHead>
      <div data-tour="email-reports-agents"><Card title="By team member">
        {!data ? <Loading rows={3} /> : !data.agents.length ? <Empty title="No personal email in this period" /> : (
          <div className="table-wrap"><table className="t"><thead><tr><th>Person</th><th>Conversations</th><th>Sent</th><th>Delivered</th><th>Opened</th><th>Replies received</th><th>Bounced</th></tr></thead><tbody>
            {data.agents.map((a) => <tr key={a.user_id}><td>{a.name}</td><td>{a.conversations}</td><td>{a.sent}</td><td>{a.delivered}</td><td>{pct(a.open_rate)}</td><td>{a.replied}</td><td>{a.bounced}</td></tr>)}
          </tbody></table></div>)}
      </Card></div>
      {data && data.campaigns.length > 0 && <Card title="Campaigns">
        <div className="table-wrap"><table className="t"><thead><tr><th>Campaign</th><th>Recipients</th><th>Delivered</th><th>Opened</th><th>Clicked</th><th>Replied</th><th>Bounced</th><th>Unsubscribed</th></tr></thead><tbody>
          {data.campaigns.map((c) => <tr key={c.id}><td><Link to={`/email/campaigns/${c.id}`}>{c.name}</Link></td><td>{c.recipients}</td><td>{c.delivered}</td><td>{pct(c.open_rate)}</td><td>{pct(c.click_rate)}</td><td>{pct(c.reply_rate)}</td><td>{pct(c.bounce_rate)}</td><td>{c.unsubscribed}</td></tr>)}
        </tbody></table></div>
      </Card>}
      <p className="muted" style={{ fontSize: 12.5 }}>Opens and clicks are counted only where they are switched on for your domain (Settings &gt; Email). Bounced addresses and spam reports are blocked automatically.</p>
    </div>
  );
}
