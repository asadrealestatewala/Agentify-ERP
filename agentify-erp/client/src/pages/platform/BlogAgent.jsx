// Blog agent: AI-written blog drafts that a person approves before they appear on /blog. Settings (daily cap, topic focus, keys),
// a "Run now" button and the review queue with checks, sources, edit, approve and reject.
import { useCallback, useEffect, useState } from 'react';
import { FoldCard } from './Fold.jsx';
import { Card, ErrorBox, Field, Loading, Modal, Tabs, TextInput } from '../../components/ui.jsx';
import { api } from '../../api.js';
import { useToast } from '../../context.jsx';
import { A, PageTitle } from './AdminShell.jsx';

const fmt = (iso) => (iso ? new Date(`${iso.replace(' ', 'T')}Z`).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '');

function Settings({ data, reload }) {
  const toast = useToast(); const s = data.settings;
  const [f, setF] = useState({ cap: s.cap, focus: s.focus, engine: s.engine, drip: s.drip_per_day ?? 0, tavily_key: '', unsplash_key: '' });
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const save = async (extra = {}) => {
    setBusy(true); setErr('');
    try {
      const body = { cap: Number(f.cap), focus: f.focus, engine: f.engine, drip_per_day: Number(f.drip) || 0, ...extra };
      if (f.tavily_key) body.tavily_key = f.tavily_key;
      if (f.unsplash_key) body.unsplash_key = f.unsplash_key;
      await api.put(`${A}/blog-agent/settings`, body); toast('Saved'); setF({ ...f, tavily_key: '', unsplash_key: '' }); reload();
    } catch (e) { setErr(e.message); } finally { setBusy(false); }
  };
  return (
    <FoldCard id="BlogAgent-Settings" title="Settings" summary="Blog agent schedule, keys and limits" defaultOpen >
      <ErrorBox error={err} />
      <label className="check"><input type="checkbox" checked={s.enabled} onChange={(e) => save({ enabled: e.target.checked })} /> Write new drafts automatically every day (up to the limit below)</label>
      <div className="grid-2" style={{ marginTop: 10 }}>
        <Field label={`Articles per day (1 to ${data.hard_max})`}><TextInput type="number" min="1" max={data.hard_max} value={f.cap} onChange={(v) => setF({ ...f, cap: v })} /></Field>
        <Field label="Writing engine" hint={`Gemini ${s.engines.gemini ? 'is connected' : 'is not connected'}; Groq ${s.engines.groq ? 'is connected' : 'is not connected'}. If the chosen engine fails, the other one is used when connected. Connect them under Console > AI.`}>
          <select className="input" value={f.engine} onChange={(e) => setF({ ...f, engine: e.target.value })}><option value="gemini">Gemini (Google)</option><option value="groq">Groq (fast, free tier is rate limited)</option><option value="claude">Claude (uses the Claude key in Console &gt; AI)</option></select>
        </Field>
        <Field label="Topic focus" hint="What the blog should be about. Be specific."><TextInput value={f.focus} onChange={(v) => setF({ ...f, focus: v })} /></Field>
        <Field label="Publish clean drafts per day (0 = off)" hint="Each day the oldest drafts that passed every check and have a photo go live, a few at a time, so a big batch does not land on the blog at once."><TextInput type="number" min="0" max="20" value={f.drip} onChange={(v) => setF({ ...f, drip: v })} /></Field>
      </div>
      {data.can_edit_keys && (
        <div className="grid-2">
          <Field label={`Tavily API key (web research) ${s.tavily.set ? `· saved ${s.tavily.hint}` : '· not set'}`} hint="From app.tavily.com. Stored encrypted on the server; never shown again."><TextInput type="password" autoComplete="off" placeholder={s.tavily.set ? 'Paste a new key to replace' : 'tvly-…'} value={f.tavily_key} onChange={(v) => setF({ ...f, tavily_key: v })} /></Field>
          <Field label={`Unsplash access key (optional photos) ${s.unsplash.set ? `· saved ${s.unsplash.hint}` : '· not set'}`} hint="Without it, articles use the blog's default share picture."><TextInput type="password" autoComplete="off" value={f.unsplash_key} onChange={(v) => setF({ ...f, unsplash_key: v })} /></Field>
        </div>
      )}
      {data.can_edit_keys && <label className="check" style={{ marginTop: 6 }}><input type="checkbox" checked={s.auto_publish} onChange={(e) => save({ auto_publish: e.target.checked })} /> Publish automatically when every quality check passes (leave off to approve each article yourself)</label>}
      <div style={{ marginTop: 10 }}><button className="btn primary" disabled={busy} onClick={() => save()}>Save settings</button></div>
    </FoldCard>
  );
}

function SearchConsole({ data }) {
  const toast = useToast(); const [sc, setSc] = useState(null); const [json, setJson] = useState(''); const [site, setSite] = useState('');
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const load = useCallback((fresh) => api.get(`${A}/blog-agent/search-console${fresh ? '?fresh=1' : ''}`).then((x) => { setSc(x); setSite((v) => v || x.site); }).catch((e) => setErr(e.message)), []);
  useEffect(() => { load(); }, [load]);
  const save = async (body, msg) => { setBusy(true); setErr(''); try { await api.put(`${A}/blog-agent/search-console`, body); toast(msg); setJson(''); await load(true); } catch (e) { setErr(e.message); } finally { setBusy(false); } };
  const r = sc?.report;
  const table = (title, rows) => (
    <div style={{ marginTop: 10 }}><strong>{title}</strong>
      <table className="table"><thead><tr><th>{title === 'Top searches' ? 'Search' : 'Page'}</th><th>Clicks</th><th>Shown</th><th>Avg position</th></tr></thead>
        <tbody>{rows.map((x) => <tr key={x.key}><td style={{ wordBreak: 'break-all' }}>{x.key.replace('https://agentifyerp.co', '') || '/'}</td><td>{x.clicks}</td><td>{x.impressions}</td><td>{x.position}</td></tr>)}{!rows.length && <tr><td colSpan="4">No data yet. New sites take a few days to appear.</td></tr>}</tbody></table></div>);
  return (
    <FoldCard id="BlogAgent-SearchConsole" title="Search Console" summary={sc?.connected ? 'Connected: real clicks and searches' : 'Not connected'}>
      <ErrorBox error={err || sc?.error} />
      {sc?.connected && r && (
        <>
          <p className="muted">Last 28 days ({r.range.from} to {r.range.to}) for {r.site}. Google data is about 2 days behind. The Blog agent uses these real searches as inspiration for new topics.</p>
          <div className="grid-2"><div><strong>{r.totals.clicks}</strong> clicks</div><div><strong>{r.totals.impressions}</strong> times shown</div><div>Click rate <strong>{r.totals.ctr}%</strong></div><div>Average position <strong>{r.totals.position}</strong></div></div>
          {table('Top searches', r.queries)}{table('Top pages', r.pages)}
          <div style={{ marginTop: 10 }}><button className="btn" onClick={() => load(true)}>Refresh</button></div>
        </>
      )}
      {data.can_edit_keys ? (
        <div style={{ marginTop: 10 }}>
          {!sc?.connected && <ol className="muted"><li>In Google Cloud Console create a project, enable the "Google Search Console API", then create a service account and download its JSON key.</li><li>In Search Console open Settings {'>'} Users and permissions {'>'} Add user, paste the service account email and choose Restricted.</li><li>Paste the whole JSON file below and save.</li></ol>}
          {sc?.connected && <p className="muted">Connected as {sc.email}</p>}
          <Field label="Service account JSON key" hint="Stored encrypted; never shown again."><textarea className="input" rows="4" autoComplete="off" value={json} onChange={(e) => setJson(e.target.value)} /></Field>
          <Field label="Search Console property" hint="Exactly as in Search Console, for example https://agentifyerp.co/ (with the final slash)."><TextInput value={site} onChange={setSite} /></Field>
          <button className="btn primary" disabled={busy} onClick={() => save({ site, ...(json ? { json } : {}) }, 'Saved')}>Save and test</button>
          {sc?.connected && <button className="btn warn" style={{ marginLeft: 8 }} disabled={busy} onClick={() => save({ json: '' }, 'Disconnected')}>Disconnect</button>}
        </div>
      ) : <p className="muted">Only a Super Admin can connect Search Console.</p>}
    </FoldCard>
  );
}

function PageSpeed({ data }) {
  const toast = useToast(); const [info, setInfo] = useState(null); const [url, setUrl] = useState(''); const [res, setRes] = useState(null); const [key, setKey] = useState('');
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const load = useCallback(() => api.get(`${A}/blog-agent/pagespeed`).then((x) => { setInfo(x); setUrl((v) => v || x.pages[0]?.url || ''); }).catch((e) => setErr(e.message)), []);
  useEffect(() => { load(); }, [load]);
  const check = async () => { setBusy(true); setErr(''); try { setRes(await api.post(`${A}/blog-agent/pagespeed/check`, { url, fresh: true })); } catch (e) { setErr(e.message); } finally { setBusy(false); } };
  const saveKey = async () => { setBusy(true); setErr(''); try { await api.put(`${A}/blog-agent/pagespeed`, { key }); toast('Saved'); setKey(''); load(); } catch (e) { setErr(e.message); } finally { setBusy(false); } };
  const tone = (n) => (n == null ? '' : n >= 90 ? 'var(--ok, #1a7f4b)' : n >= 50 ? '#b7791f' : '#c0392b');
  const names = [['speed', 'Speed'], ['seo', 'SEO'], ['accessibility', 'Accessibility'], ['best_practices', 'Best practices']];
  return (
    <FoldCard id="BlogAgent-PageSpeed" title="PageSpeed" summary={info?.key.set ? 'Google PageSpeed scores for your blog pages' : 'Works without a key at a low limit; add your key for more'}>
      <ErrorBox error={err} />
      <Field label="Page"><select className="input" value={url} onChange={(e) => setUrl(e.target.value)}>{(info?.pages || []).map((p) => <option key={p.url} value={p.url}>{p.label}</option>)}</select></Field>
      <button className="btn primary" disabled={busy || !url} onClick={check}>{busy ? 'Checking (up to a minute)…' : 'Check this page'}</button>
      {res && (
        <div style={{ marginTop: 12 }}>
          <div className="grid-2">{names.map(([k, label]) => <div key={k}>{label}: <strong style={{ color: tone(res.scores[k]) }}>{res.scores[k] ?? '–'}</strong> / 100</div>)}</div>
          <p className="muted">Phone test. Main content shown in {res.metrics.lcp || '–'}, layout shift {res.metrics.cls || '–'}, blocking time {res.metrics.tbt || '–'}.</p>
          {res.fixes.length > 0 && <><strong>Things to fix</strong><ul>{res.fixes.map((f) => <li key={f}>{f}</li>)}</ul></>}
        </div>
      )}
      {data.can_edit_keys && (
        <div style={{ marginTop: 12 }}>
          <Field label={`PageSpeed API key ${info?.key.set ? `· saved ${info.key.hint}` : '· not set'}`} hint="Stored encrypted; never shown again."><TextInput type="password" autoComplete="off" value={key} onChange={setKey} /></Field>
          <button className="btn" disabled={busy || !key} onClick={saveKey}>Save key</button>
        </div>
      )}
    </FoldCard>
  );
}

function Review({ id, onClose, reload }) {
  const toast = useToast(); const [d, setD] = useState(null); const [f, setF] = useState(null); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  useEffect(() => { api.get(`${A}/blog-agent/posts/${id}`).then((x) => { setD(x); setF({ title: x.title, description: x.description, text: x.text }); }).catch((e) => setErr(e.message)); }, [id]);
  const run = async (fn, msg) => { setBusy(true); setErr(''); try { await fn(); toast(msg); reload(); onClose(); } catch (e) { setErr(e.message); } finally { setBusy(false); } };
  const save = () => api.put(`${A}/blog-agent/posts/${id}`, f);
  if (!d) return <Modal title="Article" onClose={onClose}><ErrorBox error={err} />{!err && <Loading rows={4} />}</Modal>;
  return (
    <Modal title="Review article" size="lg" onClose={onClose} footer={<>
      <button className="btn warn" onClick={onClose}>Close</button>
      {d.status !== 'rejected' && d.status !== 'published' && <button className="btn" disabled={busy} onClick={() => run(async () => { await save(); await api.post(`${A}/blog-agent/posts/${id}/reject`); }, 'Rejected')}>Reject</button>}
      <button className="btn" disabled={busy} onClick={() => run(save, 'Saved')}>Save changes</button>
      {d.status === 'published'
        ? <button className="btn" disabled={busy} onClick={() => run(() => api.post(`${A}/blog-agent/posts/${id}/unpublish`), 'Unpublished')}>Unpublish</button>
        : <button className="btn primary" disabled={busy} onClick={() => run(async () => { await save(); await api.post(`${A}/blog-agent/posts/${id}/publish`); }, 'Published to the blog')}>Approve and publish</button>}
    </>}>
      <ErrorBox error={err} />
      {d.checks.length > 0 && <div className="alert err">Checks to look at: {d.checks.join('; ')}</div>}
      <Field label="Title"><TextInput value={f.title} onChange={(v) => setF({ ...f, title: v })} /></Field>
      <Field label="Search description"><TextInput value={f.description} onChange={(v) => setF({ ...f, description: v })} /></Field>
      <Field label="Article" hint="A line starting with # is a heading, * is a bullet, anything else is a paragraph."><textarea className="input" rows={16} value={f.text} onChange={(e) => setF({ ...f, text: e.target.value })} /></Field>
      <p className="muted" style={{ margin: '6px 0' }}>Read the facts before you approve: the AI is told not to invent figures, but you are the final check.</p>
      {d.sources.length > 0 && <details><summary>Sources the writer read ({d.sources.length})</summary><ul>{d.sources.map((s) => <li key={s.url}><a href={s.url} target="_blank" rel="noreferrer noopener">{s.title || s.url}</a></li>)}</ul></details>}
      {d.status === 'published' && <p><a href={`/blog/${d.slug}`} target="_blank" rel="noreferrer noopener">Open on the site</a></p>}
    </Modal>
  );
}

export default function BlogAgentPage() {
  const toast = useToast(); const [data, setData] = useState(null); const [err, setErr] = useState(''); const [tab, setTab] = useState('draft'); const [open, setOpen] = useState(null); const [busy, setBusy] = useState(false);
  const [show, setShow] = useState('all'); const [limit, setLimit] = useState(50); const [sel, setSel] = useState([]);
  const load = useCallback(() => api.get(`${A}/blog-agent`).then(setData).catch((e) => setErr(e.message)), []);
  useEffect(() => { load(); }, [load]);
  if (!data) return <>{<ErrorBox error={err} />}{!err && <Loading />}</>;
  const all = data.posts.filter((p) => p.status === tab);
  const rows = all.filter((p) => tab !== 'draft' || show === 'all' || (show === 'clean' ? !p.checks.length : p.checks.length > 0));
  const visible = rows.slice(0, limit);
  const toggle = (id) => setSel((x) => (x.includes(id) ? x.filter((v) => v !== id) : [...x, id]));
  const bulk = async (action) => {
    if (!sel.length) return;
    const verb = action === 'publish' ? 'Publish' : 'Reject';
    if (!window.confirm(`${verb} ${sel.length} article${sel.length === 1 ? '' : 's'}?`)) return;
    setBusy(true); setErr('');
    try { const r = await api.post(`${A}/blog-agent/bulk`, { ids: sel, action }); setData(r); setSel([]); toast(`${verb}ed ${r.changed}`); } catch (e) { setErr(e.message); } finally { setBusy(false); }
  };
  const count = (s) => data.posts.filter((p) => p.status === s).length;
  const runNow = async () => {
    setBusy(true); setErr('');
    try { const r = await api.post(`${A}/blog-agent/run`); setData(r); toast(r.skipped || `Wrote ${r.made.length} draft${r.made.length === 1 ? '' : 's'}${r.errors.length ? `, ${r.errors.length} failed` : ''}`); if (r.errors.length) setErr(r.errors.join(' | ')); }
    catch (e) { setErr(e.message); } finally { setBusy(false); }
  };
  return (
    <>
      <PageTitle title="Blog agent" sub="AI-written blog drafts, researched on the web. Nothing goes on your blog until you approve it.">
        <button className="btn primary" disabled={busy || !data.settings.tavily.set} onClick={runNow}>{busy ? 'Writing… this takes a few minutes' : 'Write drafts now'}</button>
      </PageTitle>
      <ErrorBox error={err} />
      <Card>{data.settings.drip_per_day > 0 && <>Up to <b>{data.settings.drip_per_day}</b> clean drafts are published each day. </>}<b>{data.made_today} of {data.settings.cap}</b> drafts made today. {data.settings.enabled ? 'The agent tops this up automatically every hour until the limit is reached.' : 'Automatic writing is off; use Write drafts now.'}{!data.settings.tavily.set && ' Add a Tavily API key below to start.'}</Card>
      <FoldCard id="BlogAgent-Articles" title="Articles" summary="Drafts and published articles" defaultOpen >
        <Tabs value={tab} onChange={(t) => { setTab(t); setSel([]); setLimit(50); }} tabs={[{ key: 'draft', label: 'To review', count: count('draft') }, { key: 'published', label: 'Published', count: count('published') }, { key: 'rejected', label: 'Rejected', count: count('rejected') }]} />
        {tab === 'draft' && all.length > 0 && (
          <div className="row-between" style={{ marginTop: 10, gap: 8, flexWrap: 'wrap' }}>
            <select className="input" style={{ width: 'auto' }} value={show} onChange={(e) => { setShow(e.target.value); setSel([]); setLimit(50); }}>
              <option value="all">All drafts ({all.length})</option>
              <option value="clean">Checks passed ({all.filter((p) => !p.checks.length).length})</option>
              <option value="flagged">Checks failed ({all.filter((p) => p.checks.length).length})</option>
            </select>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button className="btn" onClick={() => setSel(sel.length === visible.length && sel.length ? [] : visible.map((p) => p.id))}>{sel.length === visible.length && sel.length ? 'Clear selection' : `Select shown (${visible.length})`}</button>
              <button className="btn primary" disabled={busy || !sel.length} onClick={() => bulk('publish')}>Publish selected ({sel.length})</button>
              <button className="btn" disabled={busy || !sel.length} onClick={() => bulk('reject')}>Reject selected</button>
            </div>
          </div>
        )}
        <div style={{ marginTop: 10 }}>
          {rows.length === 0 ? <p className="muted">Nothing here yet.</p> : visible.map((p) => (
            <div key={p.id} className="row-between" style={{ padding: '8px 0', borderBottom: '1px solid var(--border)', gap: 12 }}>
              {tab === 'draft' && <input type="checkbox" aria-label={`Select ${p.title}`} checked={sel.includes(p.id)} onChange={() => toggle(p.id)} />}
              <div style={{ minWidth: 0, flex: 1 }}><div style={{ fontWeight: 600 }}>{p.title}</div><div className="cell-sub">{p.tag} · {p.read_min} min read · {fmt(p.created_at)}{p.checks.length ? ` · ${p.checks.length} check${p.checks.length === 1 ? '' : 's'} failed` : ' · checks passed'}</div></div>
              <button className="btn" onClick={() => setOpen(p.id)}>{tab === 'draft' ? 'Review' : 'Open'}</button>
            </div>
          ))}
          {rows.length > visible.length && <div style={{ marginTop: 10 }}><button className="btn" onClick={() => setLimit(limit + 50)}>Show 50 more ({rows.length - visible.length} left)</button></div>}
        </div>
      </FoldCard>
      <Settings data={data} reload={load} />
      <SearchConsole data={data} />
      <PageSpeed data={data} />
      {open && <Review id={open} onClose={() => setOpen(null)} reload={load} />}
    </>
  );
}
