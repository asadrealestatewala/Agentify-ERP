import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import Icon from './Icon.jsx';
import { Modal, minimizedWindows } from './ui.jsx';
import { useToast } from '../context.jsx';
import { getDraft, isOpen, listDrafts, markOpen, removeDraft, saveDraft } from '../drafts.js';

const timeOf = (iso) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const today = new Date().toDateString() === d.toDateString();
  return today ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : d.toLocaleString([], { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
};

/**
 * Keeps an unfinished form as a draft on this device so nothing typed is lost when the person switches to something
 * urgent, closes the window, presses Back or leaves the page.
 *
 *   const draft = useFormDraft({ id: 'journal-new', label: 'Journal entry', value: { memo, lines }, apply: (d) => {...}, popup: true });
 *   <Modal draft={draft} ...>            pop-ups: Minimize button, closing keeps the draft, "Draft restored" notice
 *   <div {...draft.bind}><DraftNotice draft={draft} />...</div>   full-page forms
 *   footer Cancel: onClick={() => draft.cancel(onClose)}         asks Keep as draft / Discard when something was typed
 *   after a successful save: draft.clear()
 *
 * `value` must be plain JSON (no files). `apply(data)` puts a saved draft back into the form's state. Changes the form
 * makes on its own before the person touches it (defaults, loaded lookups) are not treated as typing.
 * `popup: true` reopens the form through `?draft=<id>` on the page it was opened from (see useDraftReopen).
 */
export function useFormDraft({ id, label, value, apply, enabled = true, popup = false, path }) {
  const toast = useToast();
  const loc = useLocation();
  const on = !!(enabled && id);
  const json = on ? JSON.stringify(value ?? null) : '';
  const s = useRef({ baseline: null, touched: false, timer: null, cleared: false }).current;
  s.json = json;
  s.apply = apply;
  s.meta = { label, path: path || (popup ? `${loc.pathname}?draft=${encodeURIComponent(id)}` : `${loc.pathname}${loc.search}`) };
  const [restored, setRestored] = useState(null);
  const [asking, setAsking] = useState(null); // { onClose } while "Keep as draft or discard?" is shown

  const isDirty = () => on && !s.cleared && s.touched && s.baseline !== null && s.json !== s.baseline;
  const flush = () => {
    clearTimeout(s.timer); s.timer = null;
    if (!on || s.cleared || s.baseline === null) return;
    if (isDirty()) saveDraft(id, { label: s.meta.label, path: s.meta.path, data: JSON.parse(s.json) });
    else if (s.touched) removeDraft(id);
  };
  const flushRef = useRef(flush);
  flushRef.current = flush;

  useEffect(() => {
    if (!on) return undefined;
    s.baseline = s.json; s.cleared = false; s.touched = false;
    const d = getDraft(id);
    if (d && JSON.stringify(d.data) !== s.baseline) { s.touched = true; s.apply?.(d.data); setRestored(d.at); }
    markOpen(id, true);
    return () => { markOpen(id, false); flushRef.current(); };
  }, [id, on]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!on || s.baseline === null || s.cleared) return;
    if (!s.touched) { s.baseline = json; return; } // the form filling itself in, not the person typing
    clearTimeout(s.timer);
    s.timer = setTimeout(() => flushRef.current(), 400);
  }, [json, on]); // eslint-disable-line react-hooks/exhaustive-deps

  // the tab closing or the phone killing the page: write the latest values now
  useEffect(() => {
    if (!on) return undefined;
    const h = () => flushRef.current();
    window.addEventListener('pagehide', h);
    return () => window.removeEventListener('pagehide', h);
  }, [on]);

  const touch = useCallback((e) => { if (e.currentTarget.contains(e.target)) s.touched = true; }, [s]);
  const dirty = isDirty();

  /** Close (X, Esc, Back, Minimize): whatever was typed stays in Drafts. */
  const close = (onClose) => () => {
    const kept = isDirty();
    flushRef.current();
    if (kept) toast(`${s.meta.label} kept in Drafts. Open it again from the Drafts bar at the bottom of the screen.`, 'ok');
    onClose?.();
  };
  /** Footer Cancel: ask before throwing typed details away. */
  const cancel = (onClose) => { if (isDirty()) setAsking({ onClose }); else { flushRef.current(); onClose?.(); } };
  /** Throw the draft away and start the form again. */
  const discard = () => {
    clearTimeout(s.timer);
    removeDraft(id);
    setRestored(null);
    s.touched = false;
    if (s.baseline !== null) s.apply?.(JSON.parse(s.baseline));
  };
  /** After a successful save. */
  const clear = () => { clearTimeout(s.timer); s.cleared = true; removeDraft(id); setRestored(null); };

  const draft = {
    on, id, label, dirty, restored,
    bind: on ? { onKeyDownCapture: touch, onPointerDownCapture: touch } : {},
    close: on ? close : (onClose) => onClose, cancel: on ? cancel : (onClose) => onClose?.(), discard, clear,
  };
  draft.ui = on ? <>
    {restored && <div className="alert info draft-note" role="status"><Icon name="history" size={14} /><span className="grow">Draft restored from {timeOf(restored)}. Carry on where you left off.</span><button type="button" className="btn sm ghost" onClick={discard}>Discard draft</button></div>}
    {asking && <Modal title="Keep this as a draft?" size="sm" noMinimize onClose={() => setAsking(null)}
      footer={<><button type="button" className="btn danger" onClick={() => { const fn = asking.onClose; setAsking(null); discard(); s.cleared = true; fn?.(); }}>Discard</button>
        <button type="button" className="btn primary" autoFocus onClick={() => { const fn = asking.onClose; setAsking(null); close(fn)(); }}>Keep as draft</button></>}>
      <div>You have typed details in this {String(label || 'form').toLowerCase()}. Keep them as a draft to finish later from the Drafts bar, or discard them.</div>
    </Modal>}
  </> : null;
  return draft;
}

/** The "Draft restored" notice (and the Keep or Discard question) for full-page forms. Pop-ups show it themselves. */
export function DraftNotice({ draft }) { return draft?.ui || null; }

/** A page that can open a pop-up form opens it again when its draft is picked from the Drafts bar (`?draft=<id>`). */
export function useDraftReopen(id, open) {
  const [sp, setSp] = useSearchParams();
  const want = sp.get('draft') === id;
  useEffect(() => {
    if (!want) return;
    open();
    const next = new URLSearchParams(sp);
    next.delete('draft');
    setSp(next, { replace: true });
  }, [want]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** Bottom bar: minimized windows ("Minimized: Add vendor") and unfinished forms ("Drafts: Journal entry, Receipt"); a click reopens one. */
export function DraftsBar() {
  const nav = useNavigate();
  const toast = useToast();
  const [list, setList] = useState(() => listDrafts());
  const [wins, setWins] = useState(() => minimizedWindows());
  const [hidden, setHidden] = useState([]);
  const [more, setMore] = useState(false);
  useEffect(() => {
    const h = () => setList(listDrafts());
    const w = () => setWins(minimizedWindows());
    const lost = (e) => toast(`${e.detail?.title || 'A minimized window'} was closed when you left its page. Forms with drafts are kept in Drafts.`, 'info');
    window.addEventListener('erp:drafts', h); window.addEventListener('erp:windows', w); window.addEventListener('erp:window-lost', lost);
    h(); w();
    return () => { window.removeEventListener('erp:drafts', h); window.removeEventListener('erp:windows', w); window.removeEventListener('erp:window-lost', lost); };
  }, [toast]);
  const shown = list.filter((d) => !isOpen(d.id) && !hidden.includes(d.id));
  if (!shown.length && !wins.length) return null;
  const visible = more ? shown : shown.slice(0, 3);
  const drop = (d) => {
    setHidden((h) => [...h, d.id]);
    toast.undoable(`${d.label} draft discarded`, { commit: () => removeDraft(d.id), onUndo: () => setHidden((h) => h.filter((x) => x !== d.id)), onDone: () => setHidden((h) => h.filter((x) => x !== d.id)) });
  };
  return (
    <div className="drafts-bar no-print" role="region" aria-label="Unfinished forms" data-tour="drafts-bar">
      {wins.length > 0 && <span className="drafts-h"><Icon name="minus" size={14} />Minimized</span>}
      {wins.map((w) => (
        <span key={w.key} className="draft-chip win-chip">
          <button type="button" className="draft-open" onClick={w.restore} title="Bring this window back">{w.title}</button>
          <button type="button" className="draft-x" onClick={w.close} aria-label={`Close ${w.title}`} title="Close window"><Icon name="x" size={12} /></button>
        </span>
      ))}
      {shown.length > 0 && <span className="drafts-h"><Icon name="file" size={14} />Drafts</span>}
      {visible.map((d) => (
        <span key={d.id} className="draft-chip">
          <button type="button" className="draft-open" onClick={() => nav(d.path)} title={`Saved ${timeOf(d.at)}. Open to finish it.`}>{d.label}</button>
          <button type="button" className="draft-x" onClick={() => drop(d)} aria-label={`Discard ${d.label} draft`} title="Discard draft"><Icon name="x" size={12} /></button>
        </span>
      ))}
      {shown.length > 3 && <button type="button" className="draft-more" onClick={() => setMore((m) => !m)}>{more ? 'Less' : `+${shown.length - 3} more`}</button>}
    </div>
  );
}
