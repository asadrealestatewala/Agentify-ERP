import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Icon from './Icon.jsx';
import { api, downloadPost } from '../api.js';
import { useAuth, useToast } from '../context.jsx';
import { date, money, payMethods } from '../format.js';
import BackLayer from './BackLayer.jsx';
import { ASK_ACTIONS, startValues, orderForRole } from '../../../shared/help/askActions.js';
import PropertyPicker from './PropertyPicker.jsx';
import SlotPicker from './SlotPicker.jsx';

const START = ['How many leads this month?', 'Receivables and overdue', 'Sales this month by agent', 'What should I set up next?'];
const bold = (s) => String(s).split(/(\*\*[^*]+\*\*)/g).map((p, i) => (p.startsWith('**') ? <b key={i}>{p.slice(2, -2)}</b> : p));
const cell = (c, v) => (v == null || v === '' ? '—' : c.type === 'money' ? money(v) : typeof v === 'number' ? v.toLocaleString('en-PK') : /^\d{4}-\d\d-\d\d$/.test(v) ? date(v) : String(v));

function AnswerTable({ t }) {
  const [all, setAll] = useState(false);
  const rows = all ? t.rows : t.rows.slice(0, 6);
  if (!t.columns) return null;
  return (
    <div style={{ marginTop: 8 }}>
      <div className="muted" style={{ fontSize: 11.5, fontWeight: 600, marginBottom: 3 }}>{t.title}</div>
      <div style={{ overflowX: 'auto', border: '1px solid var(--border)', borderRadius: 8 }}>
        <table className="t" style={{ fontSize: 11.5 }}><thead><tr>{t.columns.map((c) => <th key={c.key} className={c.type === 'money' || c.type === 'number' ? 'num' : ''} style={{ padding: '5px 8px' }}>{c.label}</th>)}</tr></thead>
          <tbody>{rows.map((r, i) => <tr key={i}>{t.columns.map((c) => <td key={c.key} className={c.type === 'money' || c.type === 'number' ? 'num mono' : ''} style={{ padding: '5px 8px' }}>{cell(c, r[c.key])}</td>)}</tr>)}</tbody>
          {t.totals && <tfoot><tr>{t.columns.map((c, i) => <td key={c.key} className={c.type === 'money' || c.type === 'number' ? 'num mono' : ''} style={{ padding: '5px 8px' }}>{t.totals[c.key] !== undefined ? cell(c, t.totals[c.key]) : i === 0 ? 'Total' : ''}</td>)}</tr></tfoot>}
        </table>
      </div>
      {t.rows.length > 6 && <button className="btn sm ghost" onClick={() => setAll(!all)}>{all ? 'Show less' : `Show all ${t.rows.length} rows`}</button>}
    </div>
  );
}

// Answers are plain text with light markdown: **bold**, numbered or dashed lists and blank lines between paragraphs. A list that came
// back run together in one paragraph ("... 1. Save x 2. Add y") is split onto its own lines again so every item reads on its own.
const splitInline = (line) => ((line.match(/(?:^|\s)\d{1,2}[.)]\s+\S/g) || []).length < 2 ? [line] : line.replace(/\s+(?=\d{1,2}[.)]\s+\S)/g, '\n').split('\n'));
function Rich({ text }) {
  const out = [];
  let list = null;
  const flush = () => { if (!list) return; const L = list.type; out.push(<L key={`l${out.length}`} className="ask-list" start={list.start}>{list.items}</L>); list = null; };
  String(text || '').split('\n').flatMap(splitInline).forEach((raw, i) => {
    const l = raw.trim().replace(/^#{1,4}\s+/, '');
    const ol = l.match(/^(\d{1,2})[.)]\s+(.*)$/), ul = !ol && l.match(/^[-•*]\s+(.*)$/);
    if (ol || ul) {
      const type = ol ? 'ol' : 'ul';
      if (list?.type !== type) { flush(); list = { type, items: [], start: ol && ol[1] !== '1' ? Number(ol[1]) : undefined }; }
      list.items.push(<li key={i}>{bold(ol ? ol[2] : ul[1])}</li>);
      return;
    }
    flush();
    if (l) out.push(<p key={i}>{bold(l)}</p>);
  });
  flush();
  return <div className="ask-rich">{out}</div>;
}

// Quick actions: what Ask can set up in one tap. The order follows the person's role (shared/help/askActions.js orderForRole).
const QUICK = {
  add_lead: ['user', 'Add a lead'], add_property: ['building', 'Add a property'], book_visit: ['calendar', 'Book a visit'],
  record_rent_payment: ['wallet', 'Record rent received'], send_rent_reminder: ['bell', 'Send a rent reminder'], add_lease: ['file', 'Create a lease'],
  add_followup: ['task', 'Add a follow-up'], import_sheet: ['upload', 'Import a sheet'], invite_user: ['users', 'Invite a teammate'], book_training: ['calendar', 'Book training'], business_details: ['settings', 'Business details'],
};
function ActionChips({ keys, top = 3, onPick }) {
  const [more, setMore] = useState(false);
  if (!keys.length) return null;
  const shown = more ? keys : keys.slice(0, top);
  return (
    <div className="ask-actions">
      {shown.map((k) => <button key={k} type="button" className="ask-action" onClick={() => onPick(k)}><Icon name={QUICK[k]?.[0] || 'plus'} size={15} /><span>{QUICK[k]?.[1] || ASK_ACTIONS[k]?.label}</span></button>)}
      {keys.length > top && <button type="button" className="ask-action more" aria-expanded={more} onClick={() => setMore(!more)}><Icon name={more ? 'x' : 'plus'} size={14} /><span>{more ? 'Show fewer' : `More (${keys.length - top})`}</span></button>}
    </div>
  );
}

/** A small round icon button under an answer (Listen, Report, PDF); the tooltip carries the words. */
const MiniBtn = ({ label, onClick, disabled, pressed, children }) => <button type="button" className="ask-mini" onClick={onClick} disabled={disabled} aria-label={label} title={label} aria-pressed={pressed}>{children}</button>;
const FlagIcon = () => <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 21V4M5 4h11l-2 4 2 4H5" /></svg>;
const StopIcon = () => <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="7" y="7" width="10" height="10" rx="1.5" /></svg>;
const SendIcon = () => <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg>;

/** Picks one of the workspace's active leases (tenant, property and lease number). */
function LeasePicker({ value, onChange }) {
  const [rows, setRows] = useState(null);
  useEffect(() => { api.get('/api/rentals/leases', { status: 'active' }).then((r) => setRows(Array.isArray(r) ? r : [])).catch(() => setRows([])); }, []);
  if (rows && !rows.length) return <div className="muted" style={{ fontSize: 11.5 }}>No active leases yet. Create a lease first.</div>;
  return (
    <select value={value || ''} disabled={!rows} onChange={(e) => onChange(e.target.value ? Number(e.target.value) : '')} style={{ display: 'block', width: '100%' }}>
      <option value="">{rows ? 'Choose a lease' : 'Loading leases…'}</option>
      {(rows || []).map((l) => <option key={l.id} value={l.id}>{[l.renter, l.title, l.lease_no].filter(Boolean).join(' · ')}</option>)}
    </select>
  );
}

// Voice: the browser's own speech recognition (mic) and speech synthesis (read aloud). Nothing is sent to our servers for voice, so it is free;
// the typed text goes through Ask as usual. Where the browser has no support (many Android WebViews), the buttons hide and typing works as before.
const SR = typeof window !== 'undefined' ? (window.SpeechRecognition || window.webkitSpeechRecognition) : null;
const CAN_REC = typeof window !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined';
const TTS = typeof window !== 'undefined' && 'speechSynthesis' in window;
const LANGS = [['en-US', 'English'], ['ur-PK', 'Urdu (اردو)'], ['ar-SA', 'Arabic (العربية)'], ['hi-IN', 'Hindi'], ['fr-FR', 'French'], ['es-ES', 'Spanish']];
const plainText = (s) => String(s || '').replace(/\*\*/g, '').replace(/\s+/g, ' ').trim();
const MicIcon = ({ on }) => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3" fill={on ? 'currentColor' : 'none'} /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>;
/** Shrink a picked picture to a JPEG of at most 1280px so it stays well under 1 MB. */
const shrink = (file) => new Promise((resolve, reject) => {
  const img = new Image(), url = URL.createObjectURL(file);
  img.onload = () => { const k = Math.min(1, 1280 / Math.max(img.width, img.height)); const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url); let out = c.toDataURL('image/jpeg', 0.8); if (out.length > 1_300_000) out = c.toDataURL('image/jpeg', 0.5); resolve(out); };
  img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('That file is not a picture.')); };
  img.src = url;
});
const toBase64 = (blob) => new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(String(r.result).split(',')[1] || ''); r.onerror = reject; r.readAsDataURL(blob); });
const SpeakerIcon = () => <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4zM16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12" /></svg>;


const SHEET_RE = /\.(xlsx|xls|csv)$/i;
const ClipIcon = () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 11.5l-8.6 8.6a5 5 0 0 1-7.1-7.1l8.6-8.6a3.5 3.5 0 0 1 5 5l-8.6 8.6a2 2 0 0 1-2.8-2.8l8-8" /></svg>;

/**
 * A sheet attached in Ask: what kind of data it is, which column goes to which field (both can be changed), every row checked with the
 * same rules as the normal screens, and nothing saved until Import is pressed (with the person's own login and permissions).
 */
function SheetCard({ msg, file, onUpdate }) {
  const toast = useToast();
  const nav = useNavigate();
  const p = msg.sheet;
  const [busy, setBusy] = useState(false);
  const [account, setAccount] = useState('');
  const [showAll, setShowAll] = useState(false);
  const post = async (extra) => {
    if (!file) { toast('Attach the sheet again to continue.', 'err'); return null; }
    const fd = new FormData();
    fd.append('file', file, msg.fileName);
    for (const [k, v] of Object.entries(extra)) if (v !== undefined && v !== null && v !== '') fd.append(k, typeof v === 'object' ? JSON.stringify(v) : String(v));
    setBusy(true);
    try { return await api.upload('/api/assistant/sheet', fd); } catch (e) { toast(e.message, 'err'); return null; } finally { setBusy(false); }
  };
  const recheck = async (changes) => { const r = await post({ type: changes.type ?? p.type, ...(changes.type && changes.type !== p.type ? {} : { header_row: p.header_row, columns: changes.columns }), account_id: account }); if (r) onUpdate({ sheet: r }); };
  const setCol = (col, field) => {
    const byField = {};
    for (const [c, f] of Object.entries(p.columns)) if (Number(c) !== col && f !== field) byField[f] = Number(c);
    if (field) byField[field] = col;
    recheck({ columns: byField });
  };
  const doImport = async () => {
    const byField = Object.fromEntries(Object.entries(p.columns).map(([c, f]) => [f, Number(c)]));
    const r = await post({ commit: 1, type: p.type, header_row: p.header_row, columns: byField, account_id: account });
    if (r) { onUpdate({ result: r }); toast(`${r.created} added to ${r.type_label.toLowerCase()}`, 'ok'); }
  };
  if (msg.result) {
    const r = msg.result;
    return (
      <div className="stack" style={{ gap: 6, marginTop: 6 }}>
        <div><b>{r.created}</b> row(s) added to {r.type_label.toLowerCase()}{r.skipped ? `, ${r.skipped} skipped` : ''}.</div>
        {r.errors?.length > 0 && <div className="muted" style={{ fontSize: 11.5, color: '#b45309' }}>{r.errors.slice(0, 8).map((e) => <div key={e}>{e}</div>)}</div>}
        {r.path && <div><button className="btn sm primary" onClick={() => nav(r.path)}><Icon name="eye" size={12} /> Open {r.where.split(' (')[0]}</button></div>}
      </div>
    );
  }
  const fieldLabel = Object.fromEntries(p.fields.map((f) => [f.key, f.label]));
  const rows = showAll ? p.rows : p.rows.slice(0, 8);
  const mainKeys = Object.values(p.columns).slice(0, 3);
  return (
    <div className="stack" style={{ gap: 8, marginTop: 6 }} data-tour="ask-sheet">
      <label className="row" style={{ gap: 6, fontSize: 12 }}>This sheet is
        <select value={p.type} disabled={busy} onChange={(e) => recheck({ type: e.target.value })} style={{ fontSize: 12 }} aria-label="What this sheet holds">{p.types.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}</select>
      </label>
      {p.notes?.length > 0 && <div className="muted" style={{ fontSize: 11.5, color: '#b45309' }}>{p.notes.join(' ')}</div>}
      <details open={p.missing.length > 0}>
        <summary style={{ fontSize: 12, cursor: 'pointer' }}>Columns ({Object.keys(p.columns).length} of {p.headers.length} used{p.mapped_by === 'claude' ? ', matched by Claude' : ''}). Change any that are wrong.</summary>
        <div style={{ maxHeight: 220, overflowY: 'auto', marginTop: 4, border: '1px solid var(--border)', borderRadius: 8 }}>
          <table className="t" style={{ fontSize: 11.5 }}><tbody>{p.headers.map((h) => (
            <tr key={h.col}><td style={{ padding: '4px 8px' }}>{h.header}</td>
              <td style={{ padding: '4px 8px' }}><select value={p.columns[h.col] || ''} disabled={busy} onChange={(e) => setCol(h.col, e.target.value)} style={{ fontSize: 11.5, maxWidth: 170 }} aria-label={`Field for column ${h.header}`}>
                <option value="">Skip this column</option>{p.fields.map((f) => <option key={f.key} value={f.key}>{f.label}{f.required ? ' *' : ''}</option>)}
              </select></td></tr>))}</tbody></table>
        </div>
      </details>
      {p.missing.length > 0 && <div style={{ fontSize: 12, color: '#b91c1c' }}>Choose a column for: {p.missing.join(', ')}.</div>}
      {!p.missing.length && <div style={{ fontSize: 12 }}><b>{p.ready}</b> of {p.total} row(s) ready to import{p.with_problems ? <>, <b style={{ color: '#b45309' }}>{p.with_problems}</b> with problems (they will be skipped; fix them in the sheet and attach it again)</> : ''}.</div>}
      {p.accounts?.length > 0 && <label className="row wrap" style={{ gap: 6, fontSize: 12 }}>Rent marked received went into
        <select value={account} disabled={busy} onChange={(e) => { setAccount(e.target.value); }} style={{ fontSize: 12 }}><option value="">The account named in the sheet</option>{p.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
        {account && <button className="btn sm" disabled={busy} onClick={() => recheck({ columns: Object.fromEntries(Object.entries(p.columns).map(([c, f]) => [f, Number(c)])) })}>Check again</button>}
      </label>}
      {rows.length > 0 && <div style={{ overflowX: 'auto', border: '1px solid var(--border)', borderRadius: 8 }}>
        <table className="t" style={{ fontSize: 11.5 }}><thead><tr><th style={{ padding: '4px 8px' }}>Row</th>{mainKeys.map((k) => <th key={k} style={{ padding: '4px 8px' }}>{fieldLabel[k]}</th>)}<th style={{ padding: '4px 8px' }}>Check</th></tr></thead>
          <tbody>{rows.map((r) => <tr key={r.line}><td className="mono" style={{ padding: '4px 8px' }}>{r.line}</td>{mainKeys.map((k) => <td key={k} style={{ padding: '4px 8px' }}>{r.values[k] || '—'}</td>)}
            <td style={{ padding: '4px 8px', color: r.ok ? '#15803d' : '#b45309' }}>{r.ok ? 'Ready' : r.problems.join('; ')}{r.notes?.length ? <div className="muted">{r.notes.join('; ')}</div> : null}</td></tr>)}</tbody></table>
      </div>}
      {p.rows.length > 8 && <button className="btn sm ghost" onClick={() => setShowAll(!showAll)}>{showAll ? 'Show fewer rows' : `Show ${p.rows.length} rows`}</button>}
      <div className="row wrap" style={{ gap: 6 }}>
        <button className="btn sm primary" disabled={busy || !file || p.missing.length > 0 || !p.ready} onClick={doImport}>{busy ? 'Working…' : `Import ${p.ready} row(s)`}</button>
        {!file && <span className="muted" style={{ fontSize: 11.5 }}>Attach the sheet again to import it.</span>}
      </div>
      <div className="muted" style={{ fontSize: 11 }}>Nothing is saved until you press Import. Rows are added with your own login, so your role's limits and the usual duplicate checks apply.</div>
    </div>
  );
}

/**
 * "Do it for me": Ask filled in a setup task. Nothing is saved until the person checks the values and presses Save; the card then calls
 * the same API the normal screen uses, with their own login, so permissions and duplicate checks still apply.
 */
function ActionCard({ action, onDone }) {
  const toast = useToast();
  const nav = useNavigate();
  const a = ASK_ACTIONS[action.key];
  const [v, setV] = useState(() => startValues(action.key, action.values));
  const [roles, setRoles] = useState([]);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(null);
  const [bookedText, setBookedText] = useState('Booked.');
  const needsRoles = a?.fields.some((f) => f.type === 'role');
  useEffect(() => { if (needsRoles) api.get('/api/settings/roles').then((r) => setRoles((r || []).filter((x) => !x.portal && x.name !== 'Super Admin'))).catch(() => {}); }, [needsRoles]);
  if (!a) return null;
  const filled = (k) => !!String(v[k] ?? '').trim();
  const missing = a.fields.some((f) => f.required && (!f.when || f.when(v)) && !filled(f.key)) || (a.oneOf || []).some((keys) => !keys.some(filled));
  const save = async () => {
    setBusy(true);
    try {
      const hidden = new Set(a.fields.filter((f) => f.when && !f.when(v)).map((f) => f.key));
      const body = Object.fromEntries(Object.entries(v).filter(([k, x]) => !hidden.has(k) && String(x ?? '').trim() !== ''));
      const r = await api[a.method](typeof a.url === 'function' ? a.url(body) : a.url, body);
      const to = typeof a.done === 'function' ? a.done(r) : a.done;
      // a free booking (online session, or the complimentary onsite visit) has nothing to pay: the team confirms it
      const bookedMsg = r?.free ? `Booked. Our team will confirm the time${r?.kind === 'online' ? ' and send the Google Meet link' : ''}.` : 'Booked and held for 24 hours. Pay the invoice and upload the screenshot on Book training.';
      setBookedText(bookedMsg);
      setSaved(to); onDone?.(); toast(a.submit === 'Send' ? `${a.label}: sent` : a.submit === 'Book' ? bookedMsg : `${a.label}: done`);
    } catch (e) { toast(e.message, 'err'); } finally { setBusy(false); }
  };
  const verb = a.submit || 'Save';
  if (saved) return <div className="ask-card done"><Icon name="check" size={15} /><b>{verb === 'Send' ? 'Sent.' : verb === 'Book' ? bookedText : 'Saved.'}</b> <button className="btn sm" onClick={() => nav(saved)}>Open it</button></div>;
  return (
    <div className="ask-card">
      <div className="ask-card-head"><Icon name={QUICK[action.key]?.[0] || 'plus'} size={15} /><b>{a.label}</b></div>
      <div className="muted" style={{ fontSize: 11.5, marginBottom: 8 }}>Check the details, fill in anything missing, then press {verb}. Nothing is {verb === 'Send' ? 'sent' : verb === 'Book' ? 'booked' : 'saved'} before that.{(a.oneOf || []).length ? ` Fill at least one of: ${a.oneOf.map((keys) => keys.map((k) => a.fields.find((f) => f.key === k)?.label).join(' or ')).join('; ')}.` : ''}</div>
      {a.fields.filter((f) => !f.when || f.when(v)).map((f) => (
        <label key={f.key} className="ask-field">{f.label}{f.required ? ' *' : ''}
          {f.type === 'slot' ? <SlotPicker kind={v.kind} value={v[f.key] || ''} onChange={(t) => setV({ ...v, [f.key]: t })} compact />
            : f.type === 'lease' ? <LeasePicker value={v[f.key]} onChange={(id) => setV({ ...v, [f.key]: id })} />
            : f.type === 'property' ? <PropertyPicker value={v[f.key] || null} onChange={(id) => setV({ ...v, [f.key]: id || '' })} />
            : f.type === 'select' ? <select value={v[f.key] ?? ''} onChange={(e) => setV({ ...v, [f.key]: e.target.value, ...(f.key === 'kind' && a.fields.some((x) => x.type === 'slot') ? { starts_at: '' } : {}) })} style={{ display: 'block', width: '100%' }}>{(f.key === 'method' ? f.options.filter(([k]) => payMethods().includes(k)) : f.options).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
            : f.type === 'role'
            ? <select value={v[f.key] ?? ''} onChange={(e) => setV({ ...v, [f.key]: e.target.value ? Number(e.target.value) : '' })} style={{ display: 'block', width: '100%' }}><option value="">Choose a role</option>{roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select>
            : <input type={f.type === 'email' ? 'email' : f.type === 'date' ? 'date' : f.type === 'datetime' ? 'datetime-local' : f.type === 'number' ? 'number' : 'text'} maxLength={f.max || 200} value={v[f.key] ?? ''} onChange={(e) => setV({ ...v, [f.key]: e.target.value })} style={{ display: 'block', width: '100%' }} />}
        </label>
      ))}
      <div className="row" style={{ gap: 6 }}>
        <button className="btn sm primary" disabled={busy || missing} onClick={save}>{busy ? (verb === 'Send' ? 'Sending…' : verb === 'Book' ? 'Booking…' : 'Saving…') : verb}</button>
        {a.screen && <button type="button" className="btn sm ghost" onClick={() => nav(a.screen)}>Open the full form</button>}
      </div>
    </div>
  );
}

/** Floating data assistant: answers from the live ERP database and exports any answer as a PDF report. */
export default function Assistant() {
  const toast = useToast();
  const { user, can } = useAuth() || {};
  const nav = useNavigate();
  const [open, setOpen] = useState(false);
  // the phone top bar has its own Ask button (the floating one is hidden there so it never covers content)
  useEffect(() => { const show = () => setOpen(true); window.addEventListener('erp:assistant', show); return () => window.removeEventListener('erp:assistant', show); }, []);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState(() => { try { return JSON.parse(sessionStorage.getItem('assistant-log')) || []; } catch { return []; } });
  const end = useRef(null);
  const [lang, setLang] = useState(() => { try { return localStorage.getItem('assistant-lang') || 'en-US'; } catch { return 'en-US'; } });
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(null);
  const [autoRead, setAutoRead] = useState(() => { try { return localStorage.getItem('assistant-autoread') === '1'; } catch { return false; } });
  const rec = useRef(null);
  const [caps, setCaps] = useState({ stt: false, image: false });
  const [image, setImage] = useState(null);
  const [sheet, setSheet] = useState(null); // an attached Excel/CSV file, kept in memory only
  const sheetFiles = useRef(new Map()); // sheet message id -> File (not stored in the browser, so after a reload the card asks to attach it again)
  const [transcribing, setTranscribing] = useState(false);
  const recorder = useRef(null);
  const fileRef = useRef(null);
  const [voiceOpen, setVoiceOpen] = useState(false);
  // the setup tasks this person may do, in the order their role uses most (import a sheet is open to everyone)
  const myActions = orderForRole(user?.role, [...Object.keys(ASK_ACTIONS).filter((k) => can?.(...ASK_ACTIONS[k].perm)), ...(caps.sheet ? ['import_sheet'] : [])]);
  const pick = (k) => {
    if (k === 'import_sheet') { fileRef.current?.click(); return; }
    if (!ASK_ACTIONS[k]) return;
    setLog((l) => [...l, { role: 'user', text: QUICK[k]?.[1] || ASK_ACTIONS[k].label }, { role: 'bot', local: true, answer: '', action: { key: k, values: {} }, tables: [], suggestions: [] }]);
  };
  useEffect(() => { if (open) api.get('/api/assistant/capabilities').then(setCaps).catch(() => {}); }, [open]);
  // one way in for every attachment: the attach button, Ctrl+V / Cmd+V of a screenshot or copied image, and drag-and-drop
  const attachFile = async (f) => {
    if (!f) return;
    if (SHEET_RE.test(f.name || '')) { if (f.size > 5 * 1024 * 1024) { toast('That sheet is over 5 MB. Split it into smaller sheets.', 'err'); return; } setSheet(f); setImage(null); return; }
    if (!/^image\//.test(f.type || '') && !/\.(png|jpe?g|webp|gif|bmp)$/i.test(f.name || '')) { toast('Attach a picture (PNG or JPG) or an Excel / CSV sheet.', 'err'); return; }
    if (!caps.image) { toast('Reading pictures is not available right now. Please type your question.', 'err'); return; }
    try { setImage(await shrink(f)); setSheet(null); } catch (err) { toast(err.message, 'err'); }
  };
  const pickImage = (e) => { const f = e.target.files?.[0]; e.target.value = ''; attachFile(f); };
  const onPaste = (e) => {
    const item = Array.from(e.clipboardData?.items || []).find((it) => it.kind === 'file');
    if (!item) return; // ordinary text paste
    e.preventDefault();
    attachFile(item.getAsFile());
  };
  const [dragging, setDragging] = useState(false);
  const onDrop = (e) => { e.preventDefault(); setDragging(false); attachFile(e.dataTransfer?.files?.[0]); };
  const onDragOver = (e) => { if (Array.from(e.dataTransfer?.types || []).includes('Files')) { e.preventDefault(); setDragging(true); } };
  const updateMsg = (id, patch) => setLog((l) => l.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  const sendSheet = async (text) => {
    const f = sheet, id = `sheet-${Date.now()}`; setSheet(null); setQ(''); setBusy(true);
    setLog((l) => [...l, { role: 'user', text: text || `Import this sheet: ${f.name}`, fileName: f.name }]);
    sheetFiles.current.set(id, f);
    const fd = new FormData(); fd.append('file', f, f.name); if (text) fd.append('note', text);
    try {
      const r = await api.upload('/api/assistant/sheet', fd);
      setLog((l) => [...l, { role: 'bot', id, fileName: f.name, sheet: r, answer: `This looks like ${r.type_label.toLowerCase()}: ${r.total} row(s). Check the columns and the rows below, then press Import.`, tables: [], suggestions: [] }]);
    } catch (e) { sheetFiles.current.delete(id); setLog((l) => [...l, { role: 'bot', answer: e.message, tables: [], suggestions: [], error: true }]); } finally { setBusy(false); }
  };
  const saveLocal = (k, v) => { try { localStorage.setItem(k, v); } catch { /* ignore */ } };
  const stopListening = () => { if (recorder.current) { try { recorder.current.stop(); } catch { /* ignore */ } recorder.current = null; } if (rec.current) { rec.current.onend = null; try { rec.current.stop(); } catch { /* ignore */ } rec.current = null; } setListening(false); };
  const stopSpeaking = () => { if (TTS) window.speechSynthesis.cancel(); setSpeaking(null); };
  const speak = (text, id) => {
    if (!TTS) return;
    if (speaking === id) { stopSpeaking(); return; }
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(plainText(text).slice(0, 1500));
    // read in the language of the text: Arabic-script text uses the Urdu or Arabic voice, otherwise the chosen language
    u.lang = /[\u0600-\u06FF]/.test(text) ? (lang.startsWith('ar') ? 'ar-SA' : 'ur-PK') : lang;
    u.onend = () => setSpeaking(null); u.onerror = () => setSpeaking(null);
    setSpeaking(id); window.speechSynthesis.speak(u);
  };
  // Groq speech-to-text: record up to a minute, then send the clip. Works in every browser that can record, including the Android app.
  const listenServer = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream), chunks = [];
      mr.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
      mr.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop()); clearTimeout(mr.cut); setListening(false);
        const blob = new Blob(chunks, { type: mr.mimeType || 'audio/webm' });
        if (blob.size < 800) { toast('I could not hear anything. Please try again.', 'err'); return; }
        setTranscribing(true);
        try { const r = await api.post('/api/assistant/transcribe', { audio: await toBase64(blob), mime: blob.type, lang: lang.slice(0, 2) }); setQ(r.text); send(r.text); } catch (e) { toast(e.message, 'err'); } finally { setTranscribing(false); }
      };
      mr.start(); mr.cut = setTimeout(() => { try { mr.stop(); } catch { /* ignore */ } }, 60_000);
      recorder.current = mr; setListening(true);
    } catch { toast('Allow the microphone in your browser or phone settings to speak your question.', 'err'); }
  };
  const listen = () => {
    if (listening) { stopListening(); return; }
    stopSpeaking();
    if (caps.stt && CAN_REC) { listenServer(); return; }
    const r = new SR(); r.lang = lang; r.interimResults = true; r.continuous = false;
    r.onresult = (ev) => { const t = Array.from(ev.results).map((x) => x[0].transcript).join(' '); setQ(t); if (ev.results[ev.results.length - 1].isFinal) { setListening(false); rec.current = null; send(t); } };
    r.onerror = (ev) => { setListening(false); rec.current = null; toast(ev.error === 'not-allowed' ? 'Allow the microphone in your browser settings to speak your question.' : 'Could not hear you. Please try again or type your question.', 'err'); };
    r.onend = () => { setListening(false); rec.current = null; };
    try { r.start(); rec.current = r; setListening(true); } catch { toast('The microphone is not available right now. Please type your question.', 'err'); }
  };
  useEffect(() => () => { stopListening(); if (TTS) window.speechSynthesis.cancel(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!open) { stopListening(); stopSpeaking(); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  // the floating button shrinks to an icon bubble while the page scrolls (so it never hides buttons or text) and re-expands when idle, hovered or focused
  const [compact, setCompact] = useState(false);
  useEffect(() => {
    let t;
    const onScroll = () => { setCompact(true); clearTimeout(t); t = setTimeout(() => setCompact(false), 1800); };
    document.addEventListener('scroll', onScroll, { capture: true, passive: true });
    return () => { document.removeEventListener('scroll', onScroll, { capture: true }); clearTimeout(t); };
  }, []);
  useEffect(() => { const h = () => setOpen(true); window.addEventListener('erp:assistant', h); return () => window.removeEventListener('erp:assistant', h); }, []);
  useEffect(() => { try { sessionStorage.setItem('assistant-log', JSON.stringify(log.slice(-12))); } catch { /* ignore */ } end.current?.scrollIntoView({ block: 'end' }); }, [log, open]);

  const report = async (m) => {
    const note = window.prompt('What is wrong with this answer? (optional)', '');
    if (note === null) return;
    try { await api.post('/api/assistant/report', { question: m.question, answer: m.answer, note }); setLog((l) => l.map((x) => (x === m ? { ...x, reported: true } : x))); toast('Thank you. We will review it.'); } catch (e) { toast(e.message, 'err'); }
  };
  // Show me: open the screen, close Ask so nothing covers it, then play the guided tour that points at the buttons
  const showMe = (sh) => {
    if (sh.path) nav(sh.path);
    setOpen(false);
    if (sh.tour) setTimeout(() => window.dispatchEvent(new CustomEvent('erp:tour', { detail: { id: sh.tour, manual: true } })), sh.path ? 900 : 200);
  };
  const pdf = async (question) => { try { await downloadPost('/api/assistant/pdf', { question }, 'assistant-report.pdf'); } catch (e) { toast(e.message, 'err'); } };
  const send = async (text) => {
    if (sheet && !busy) { sendSheet((text ?? q).trim()); return; }
    const question = ((text ?? q).trim() || (image ? 'What is wrong in this screenshot, and how do I fix it?' : ''));
    if (!question || busy) return;
    const pic = image; setQ(''); setImage(null); setBusy(true);
    setLog((l) => [...l, { role: 'user', text: question, picture: pic }]);
    try {
      // the last few answered turns let follow-ups such as "and last month?" or "how do I do that?" work
      const history = log.filter((m) => m.role === 'bot' && !m.error && m.question).slice(-3).map((m) => ({ q: m.question, a: String(m.answer || '').slice(0, 600) }));
      const a = await api.post('/api/assistant/ask', { question, history, ...(pic ? { image: pic } : {}) });
      setLog((l) => [...l, { role: 'bot', question, ...a }]);
      if (autoRead && TTS && a.answer) speak(a.answer, `auto-${Date.now()}`);
      if (a.wants_pdf && a.tables?.length && a.intent !== 'denied') pdf(question);
    } catch (e) { setLog((l) => [...l, { role: 'bot', answer: e.message, tables: [], suggestions: [], error: true }]); } finally { setBusy(false); }
  };

  return (
    <>
      {!open && <button className={`assistant-fab no-print${compact ? ' compact' : ''}`} onClick={() => setOpen(true)} aria-label="Open data assistant" title="Ask the data assistant"><Icon name="bolt" size={20} /><span>Ask</span></button>}
      {open && <BackLayer onClose={() => setOpen(false)} />}
      {open && (
        <div className="assistant-panel no-print" role="dialog" aria-label="Data assistant" onPaste={onPaste} onDragOver={onDragOver} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setDragging(false); }} onDrop={onDrop}
          style={dragging ? { outline: '2px dashed var(--primary, #0e7c6b)', outlineOffset: -4 } : undefined}>
          <div className="assistant-head">
            <div className="row" style={{ gap: 10, minWidth: 0 }}><span className="ask-logo"><Icon name="bolt" size={15} /></span><div style={{ minWidth: 0 }}><b>Ask</b><div className="ask-sub">Answers, setup and your live data</div></div></div>
            <div className="row" style={{ gap: 2 }}>
              {(SR || TTS || caps.stt) && <button type="button" className={`ask-head-btn${voiceOpen ? ' on' : ''}`} onClick={() => setVoiceOpen(!voiceOpen)} aria-label="Voice settings" title="Voice settings" aria-expanded={voiceOpen}><SpeakerIcon /></button>}
              {log.length > 0 && <button type="button" className="ask-head-btn" onClick={() => setLog([])} aria-label="Start a new chat" title="Start a new chat"><Icon name="refresh" size={16} /></button>}
              <button type="button" className="ask-head-btn" onClick={() => setOpen(false)} aria-label="Close" title="Close"><Icon name="x" size={18} /></button>
            </div>
          </div>
          <div className="assistant-body">
            {!log.length && (
              <div className="ask-welcome">
                <div className="ask-hello">{user?.name ? `Hi ${String(user.name).split(/\s+/)[0]}, how can I help?` : 'Hi, how can I help?'}</div>
                <div className="muted" style={{ fontSize: 13 }}>Ask about your figures, learn how something works, or let me set it up for you.</div>
                {myActions.length > 0 && <>
                  <div className="ask-label">Do it for me</div>
                  <ActionChips keys={myActions} onPick={pick} />
                </>}
                <div className="ask-label">Try asking</div>
                <div className="ask-suggest">{START.map((s) => <button key={s} type="button" className="ask-q" onClick={() => send(s)}><Icon name="chat" size={13} />{s}</button>)}</div>
              </div>
            )}
            {log.map((m, i) => (m.role === 'user'
              ? <div key={i} className="bubble me">{m.fileName && <div className="muted" style={{ fontSize: 11.5, marginBottom: 2 }}>Sheet: {m.fileName}</div>}{m.picture && <img src={m.picture} alt="Attached" style={{ display: 'block', maxWidth: 160, maxHeight: 120, borderRadius: 6, marginBottom: 4 }} />}{m.text}</div>
              : (
                <div key={i} className={`bubble bot${m.error ? ' err' : ''}${m.local ? ' bare' : ''}`}>
                  {!m.ai && m.tables?.length > 0 && m.intent !== 'denied' && <div className="muted" style={{ fontSize: 11, marginBottom: 4 }}>Live data report from your ERP (no AI used). For "how do I ..." questions, ask them with how / kaise.</div>}
                  {m.friendly && <Rich text={m.friendly} />}
                  {m.answer && <Rich text={m.answer} />}
                  {m.offers?.length > 0 && <ActionChips keys={orderForRole(user?.role, m.offers)} onPick={pick} />}
                  {m.notes?.length > 0 && <div className="muted" style={{ fontSize: 11, marginTop: 6, color: '#b45309' }}>{m.notes.join(' ')}</div>}
                  {m.ai && m.sources?.length > 0 && <div className="muted" style={{ fontSize: 11, marginTop: 6 }}>From: {m.sources.join(' · ')}</div>}
                  {m.show && <div style={{ marginTop: 8 }}><button className="btn sm primary" onClick={() => showMe(m.show)} title={m.show.label}><Icon name="eye" size={12} /> Show me{m.show.tour ? '' : `: ${m.show.label}`}</button></div>}
                  {m.action && <ActionCard action={m.action} />}
                  {m.sheet && <SheetCard msg={m} file={sheetFiles.current.get(m.id)} onUpdate={(patch) => updateMsg(m.id, patch)} />}
                  {m.links?.length > 0 && <div className="row wrap" style={{ marginTop: 8 }}>{m.links.map((l) => <a key={l.url} className="btn sm" href={l.url} {...(l.external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>{l.label}</a>)}</div>}
                  {m.tables?.map((t, j) => <AnswerTable key={j} t={t} />)}
                  {!m.local && (TTS || m.ai || m.tables?.length > 0) && !m.error && m.answer && <div className="ask-tools">
                    {TTS && <MiniBtn label={speaking === i ? 'Stop reading' : 'Read this answer aloud'} pressed={speaking === i} onClick={() => speak(m.answer, i)}>{speaking === i ? <StopIcon /> : <SpeakerIcon />}</MiniBtn>}
                    {m.tables?.length > 0 && m.intent !== 'denied' && <MiniBtn label="Download as a PDF report" onClick={() => pdf(m.report_q || m.question)}><Icon name="download" size={14} /></MiniBtn>}
                    {m.ai && <MiniBtn label={m.reported ? 'Reported. Thank you' : 'Report a wrong answer'} disabled={m.reported} onClick={() => report(m)}><FlagIcon /></MiniBtn>}
                    {m.ai && <span className="ask-src">{m.engine === 'claude' ? (m.tables?.length ? 'Figures straight from your data' : 'Check important steps') : 'From our help guides'}</span>}
                  </div>}
                  {i === log.length - 1 && m.suggestions?.length > 0 && <div className="row wrap" style={{ marginTop: 8 }}>{m.suggestions.map((s) => <button key={s} type="button" className="ask-q" onClick={() => send(s)}>{s}</button>)}</div>}
                </div>
              )))}
            {busy && <div className="bubble bot"><span className="spinner" /></div>}
            <div ref={end} />
          </div>
          {voiceOpen && (SR || TTS || caps.stt) && <div className="row wrap muted ask-voice">
            <label className="row" style={{ gap: 4 }}>Voice language <select value={lang} onChange={(e) => { setLang(e.target.value); saveLocal('assistant-lang', e.target.value); }} style={{ fontSize: 12 }}>{LANGS.map(([c, n]) => <option key={c} value={c}>{n}</option>)}</select></label>
            {TTS && <label className="row" style={{ gap: 4 }}><input type="checkbox" checked={autoRead} onChange={(e) => { setAutoRead(e.target.checked); saveLocal('assistant-autoread', e.target.checked ? '1' : '0'); if (!e.target.checked) stopSpeaking(); }} /> Read answers aloud</label>}
            {!SR && !(caps.stt && CAN_REC) && <span>Speaking questions is not supported in this browser. Use your keyboard's microphone key to dictate.</span>}
          </div>}
          {image && <div className="row" style={{ gap: 8, padding: '6px 10px', borderTop: '1px solid var(--border)' }}><img src={image} alt="Attached" style={{ height: 40, borderRadius: 4 }} /><span className="muted" style={{ fontSize: 12, flex: 1 }}>Screenshot attached. Ask what is wrong, or just press Send. Hide passwords and card numbers first.</span><button type="button" className="btn sm" onClick={() => setImage(null)}>Remove</button></div>}
          {sheet && <div className="row" style={{ gap: 8, padding: '6px 10px', borderTop: '1px solid var(--border)' }}><ClipIcon /><span className="muted" style={{ fontSize: 12, flex: 1 }}>{sheet.name} attached. Press Send to check it (nothing is saved yet), or say what it is, for example "my tenants for November".</span><button type="button" className="btn sm" onClick={() => setSheet(null)}>Remove</button></div>}
          <form className="assistant-input" onSubmit={(e) => { e.preventDefault(); send(); }}>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={transcribing ? 'Turning your voice into text…' : listening ? 'Listening… tap the mic to stop' : dragging ? 'Drop the picture or sheet here' : 'Ask anything…'} aria-label="Ask a question" autoFocus />
            {(SR || (caps.stt && CAN_REC)) && <button type="button" disabled={transcribing} className={`ask-in-btn${listening ? ' on' : ''}`} onClick={listen} aria-label={listening ? 'Stop listening' : 'Speak your question'} aria-pressed={listening} title={listening ? 'Stop listening' : 'Speak your question'}><MicIcon on={listening} /></button>}
            {(caps.image || caps.sheet) && <><input ref={fileRef} type="file" accept={`${caps.image ? 'image/*,' : ''}.xlsx,.csv,.xls`} hidden onChange={pickImage} /><button type="button" className="ask-in-btn" data-tour="ask-attach" onClick={() => fileRef.current?.click()} aria-label={caps.image ? 'Attach a screenshot or an Excel sheet' : 'Attach an Excel sheet'} title={caps.image ? 'Attach or paste (Ctrl+V) a screenshot, or an Excel / CSV sheet' : 'Attach an Excel / CSV sheet'}><ClipIcon /></button></>}
            <button className="ask-send" disabled={busy || (!q.trim() && !image && !sheet)} aria-label="Send" title="Send"><SendIcon /></button>
          </form>
        </div>
      )}
    </>
  );
}
