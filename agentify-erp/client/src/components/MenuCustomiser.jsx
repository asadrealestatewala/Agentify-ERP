import { useState } from 'react';
import Icon from './Icon.jsx';
import { Modal, Check } from './ui.jsx';
import { useSortable } from '../useSortable.js';
import { draftFrom, draftFromPreset, menuPages } from '../menuLayout.js';
import { SIMPLE_SALES_MENU } from '../../../shared/menuPrefs.js';
import { getRegion } from '../format.js';

/**
 * Arrange a menu: drag groups into order, hide what is not needed, pin favourite pages to the top.
 * mode 'me' saves the person's own menu; mode 'role' sets the default for everyone in a role (Settings > Roles & permissions).
 */
export default function MenuCustomiser({ groups, menu, mode = 'me', roleName, onSave, onReset, onClose, resetLabel }) {
  const [draft, setDraft] = useState(() => draftFrom(groups, menu));
  const [openGroup, setOpenGroup] = useState(null);
  const [busy, setBusy] = useState(false);
  const [resetPeople, setResetPeople] = useState(false);
  const setOrder = (fn) => setDraft((d) => ({ ...d, order: typeof fn === 'function' ? fn(d.order) : fn }));
  const setPinned = (fn) => setDraft((d) => ({ ...d, pinned: typeof fn === 'function' ? fn(d.pinned) : fn }));
  const groupSort = useSortable(draft.order, setOrder, 'menu-groups');
  const pinSort = useSortable(draft.pinned, setPinned, 'menu-pins');
  const byLabel = new Map(groups.map((g) => [g.label, g]));
  const pages = new Map(menuPages(groups).map((p) => [p.key, p]));
  const loc = (s) => getRegion().localize(s);

  const toggleHidden = (key) => setDraft((d) => { const h = new Set(d.hidden); h.has(key) ? h.delete(key) : h.add(key); return { ...d, hidden: h }; });
  const togglePin = (key) => setDraft((d) => ({ ...d, pinned: d.pinned.includes(key) ? d.pinned.filter((k) => k !== key) : d.pinned.length >= 12 ? d.pinned : [...d.pinned, key] }));
  const shownCount = draft.order.filter((l) => !draft.hidden.has(l)).length;

  const save = async () => {
    setBusy(true);
    try { await onSave({ custom: true, order: draft.order, hidden: [...draft.hidden], pinned: draft.pinned }, { resetPeople }); } finally { setBusy(false); }
  };
  const reset = async () => { setBusy(true); try { await onReset(); } finally { setBusy(false); } };

  return (
    <Modal title={mode === 'role' ? `Default menu for ${roleName}` : 'Arrange my menu'} onClose={onClose}
      footer={<>
        {onReset && <button className="btn ghost" disabled={busy} onClick={reset} style={{ marginRight: 'auto' }}><Icon name="refresh" size={14} />{resetLabel}</button>}
        <button className="btn" onClick={onClose} disabled={busy}>Cancel</button>
        <button className="btn primary" onClick={save} disabled={busy || !shownCount}>{mode === 'role' ? 'Save default menu' : 'Save my menu'}</button>
      </>}>
      <div className="menu-arrange">
        <p className="muted" style={{ marginTop: 0 }}>
          {mode === 'role'
            ? `Everyone with the ${roleName} role starts with this menu. It only changes what they see in the menu: what they are allowed to open stays the same, and hidden pages still open from search and Ask.`
            : 'Drag the groups into the order you like, hide what you never use and pin the pages you open every day. Only you see this. Hidden pages still open from search and Ask.'}
        </p>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
          <button className="btn sm" onClick={() => setDraft((d) => ({ ...d, hidden: new Set() }))}><Icon name="eye" size={13} />Show everything</button>
          {mode === 'role' && <button className="btn sm" onClick={() => setDraft(draftFromPreset(groups, SIMPLE_SALES_MENU))}><Icon name="star" size={13} />Start from a simple sales menu</button>}
        </div>

        <h4 className="menu-arrange-h"><Icon name="star" size={14} />Pinned at the top <span className="muted">({draft.pinned.length}/12)</span></h4>
        {draft.pinned.length ? (
          <div className="menu-arrange-list">
            {draft.pinned.map((k) => {
              const p = pages.get(k);
              return (
                <div key={k} className="menu-arrange-row" {...pinSort.rowProps(k)}>
                  <button {...pinSort.handleProps(k, p.label)}><Icon name="grip" size={15} stroke={3.2} /></button>
                  <Icon name={p.icon} size={15} /><span className="grow">{loc(p.label)}</span><span className="muted small">{loc(p.group)}</span>
                  <button className="icon-btn" onClick={() => togglePin(k)} aria-label={`Unpin ${p.label}`} title="Unpin"><Icon name="x" size={14} /></button>
                </div>
              );
            })}
          </div>
        ) : <div className="muted small" style={{ padding: '4px 2px 10px' }}>Nothing pinned yet. Open a group below and press the star next to a page.</div>}

        <h4 className="menu-arrange-h"><Icon name="menu" size={14} />Menu groups <span className="muted">({shownCount} shown)</span></h4>
        <div className="menu-arrange-list">
          {draft.order.map((label) => {
            const g = byLabel.get(label);
            if (!g) return null;
            const off = draft.hidden.has(label);
            const open = openGroup === label && g.children;
            const kidsShown = g.children ? g.children.filter((c) => !draft.hidden.has(c[1])).length : 0;
            return (
              <div key={label} className={`menu-arrange-group ${off ? 'off' : ''}`} {...groupSort.rowProps(label)}>
                <div className="menu-arrange-row">
                  <button {...groupSort.handleProps(label, label)}><Icon name="grip" size={15} stroke={3.2} /></button>
                  <Icon name={g.icon} size={15} />
                  {g.children
                    ? <button className="menu-arrange-name grow" onClick={() => setOpenGroup(open ? null : label)} aria-expanded={!!open}>{loc(label)}<span className="muted small"> · {kidsShown} of {g.children.length} pages</span><Icon name={open ? 'chevU' : 'chevD'} size={13} /></button>
                    : <span className="menu-arrange-name grow">{loc(label)}</span>}
                  {!g.children && g.to && <PinBtn on={draft.pinned.includes(g.to)} label={label} onClick={() => togglePin(g.to)} />}
                  <EyeBtn off={off} label={label} onClick={() => toggleHidden(label)} />
                </div>
                {open && (
                  <div className="menu-arrange-kids">
                    {g.children.map((c) => {
                      const cOff = off || draft.hidden.has(c[1]);
                      return (
                        <div key={c[1] + c[0]} className={`menu-arrange-row kid ${cOff ? 'off' : ''}`}>
                          <span className="grow">{loc(c[0])}</span>
                          <PinBtn on={draft.pinned.includes(c[1])} label={c[0]} onClick={() => togglePin(c[1])} />
                          <EyeBtn off={draft.hidden.has(c[1])} label={c[0]} onClick={() => toggleHidden(c[1])} disabled={off} />
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
        {mode === 'role' && (
          <div style={{ marginTop: 12 }}>
            <Check checked={resetPeople} onChange={setResetPeople}>Also replace menus that people in this role arranged themselves</Check>
          </div>
        )}
      </div>
    </Modal>
  );
}

function EyeBtn({ off, label, onClick, disabled }) {
  return <button className={`icon-btn menu-eye ${off ? 'off' : ''}`} onClick={onClick} disabled={disabled} aria-pressed={!off} aria-label={off ? `Show ${label}` : `Hide ${label}`} title={off ? 'Hidden: press to show' : 'Shown: press to hide'}><Icon name={off ? 'eye-off' : 'eye'} size={15} /></button>;
}
function PinBtn({ on, label, onClick }) {
  return <button className={`icon-btn menu-pin ${on ? 'on' : ''}`} onClick={onClick} aria-pressed={on} aria-label={on ? `Unpin ${label}` : `Pin ${label}`} title={on ? 'Pinned: press to unpin' : 'Pin to the top of the menu'}><Icon name="star" size={15} /></button>;
}
