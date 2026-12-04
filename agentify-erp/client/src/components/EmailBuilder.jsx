// Drag-and-drop email designer (v1.159), shared by Email > Templates and Email > Campaigns. Blocks are dragged from the
// palette onto the email (or added with a click), reordered by dragging or with the arrow buttons, and edited on the right.
// The preview uses the same renderer as the email that is sent (shared/emailBlocks.js), so what you see is what goes out.
import { useMemo, useState } from 'react';
import { Field, Select } from './ui.jsx';
import { BLOCK_TYPES, MAX_BLOCKS, DEFAULT_SETTINGS, renderEmail, fillVars } from '../../../shared/emailBlocks.js';

const SAMPLE = { first_name: 'Sara', full_name: 'Sara Ahmed', agent_name: 'Ali Khan', company: 'Your company', property: 'Sea View Apartment', project: 'Skyline Heights' };
const VARS_HINT = 'You can use {{first_name}}, {{full_name}}, {{agent_name}} and {{company}}; each person sees their own.';
const ALIGN = [{ value: 'left', label: 'Left' }, { value: 'center', label: 'Centre' }, { value: 'right', label: 'Right' }];
export const newBlock = (type) => ({
  heading: { type, text: 'A clear headline', align: 'left', size: 24 },
  text: { type, text: 'Write your message. Use **bold** and [links](https://example.com).', align: 'left' },
  image: { type, src: '', alt: '', href: '', width: 100 },
  button: { type, label: 'See the details', href: 'https://', align: 'center' },
  divider: { type },
  spacer: { type, height: 24 },
  property: { type, title: 'Property name', price: '', details: '3 beds · 2 baths · 1,450 sq ft', src: '', href: '' },
}[type]);
const summary = (b) => ({ heading: b.text, text: b.text, image: b.alt || b.src || 'No picture yet', button: b.label, divider: 'Line', spacer: `${b.height}px`, property: b.title }[b.type] || '');

function BlockFields({ b, set }) {
  const inp = (k, label, o = {}) => <Field label={label} hint={o.hint}><input className="input" value={b[k] ?? ''} maxLength={o.max || 300} onChange={(e) => set({ [k]: e.target.value })} aria-label={label} placeholder={o.ph} /></Field>;
  switch (b.type) {
    case 'heading': return <>{inp('text', 'Heading', { max: 200, hint: VARS_HINT })}<div className="row" style={{ gap: 8 }}><Field label="Size"><Select allowEmpty={false} value={String(b.size)} onChange={(v) => set({ size: Number(v) })} options={[{ value: '20', label: 'Small' }, { value: '24', label: 'Medium' }, { value: '28', label: 'Large' }]} /></Field><Field label="Align"><Select allowEmpty={false} value={b.align} onChange={(v) => set({ align: v })} options={ALIGN} /></Field></div></>;
    case 'text': return <><Field label="Text" hint={`Blank line = new paragraph. **bold**, [label](https://link). ${VARS_HINT}`}><textarea className="input" rows={7} maxLength={5000} value={b.text} onChange={(e) => set({ text: e.target.value })} aria-label="Text" /></Field><Field label="Align"><Select allowEmpty={false} value={b.align} onChange={(v) => set({ align: v })} options={ALIGN} /></Field></>;
    case 'image': return <>{inp('src', 'Picture address (https://…)', { max: 1000, hint: 'Use a picture already online, such as one from your website.' })}{inp('alt', 'Describe the picture', { max: 200 })}{inp('href', 'Link when clicked (optional)', { max: 1000 })}<Field label={`Width ${b.width}%`}><input type="range" min="20" max="100" step="5" value={b.width} onChange={(e) => set({ width: Number(e.target.value) })} aria-label="Picture width" /></Field></>;
    case 'button': return <>{inp('label', 'Button text', { max: 60 })}{inp('href', 'Link (https://, mailto: or tel:)', { max: 1000 })}<Field label="Align"><Select allowEmpty={false} value={b.align} onChange={(v) => set({ align: v })} options={ALIGN} /></Field></>;
    case 'spacer': return <Field label={`Height ${b.height}px`}><input type="range" min="8" max="80" step="4" value={b.height} onChange={(e) => set({ height: Number(e.target.value) })} aria-label="Space height" /></Field>;
    case 'property': return <>{inp('title', 'Property', { max: 160 })}{inp('price', 'Price', { max: 60, ph: '2,500,000' })}{inp('details', 'Details', { max: 300 })}{inp('src', 'Picture address (https://…)', { max: 1000 })}{inp('href', 'Link to the listing', { max: 1000 })}</>;
    default: return <p className="muted">A thin line between sections. Nothing to set.</p>;
  }
}

/** value = { blocks, settings }; onChange(next). */
export default function EmailBuilder({ blocks, settings, onChange, preheader = '' }) {
  const [sel, setSel] = useState(blocks.length ? 0 : null);
  const [drag, setDrag] = useState(null); // { from: index } or { type }
  const [over, setOver] = useState(null);
  const [phone, setPhone] = useState(false);
  const st = { ...DEFAULT_SETTINGS, ...settings };
  const setBlocks = (next) => onChange({ blocks: next, settings: st });
  const add = (type, at = blocks.length) => { if (blocks.length >= MAX_BLOCKS) return; const next = [...blocks]; next.splice(at, 0, newBlock(type)); setBlocks(next); setSel(at); };
  const move = (i, j) => { if (j < 0 || j >= blocks.length) return; const next = [...blocks]; const [x] = next.splice(i, 1); next.splice(j, 0, x); setBlocks(next); setSel(j); };
  const drop = (at) => {
    if (!drag) return;
    if (drag.type) add(drag.type, at);
    else if (drag.from !== at && drag.from + 1 !== at) move(drag.from, drag.from < at ? at - 1 : at);
    setDrag(null); setOver(null);
  };
  const html = useMemo(() => {
    const filled = blocks.map((b) => Object.fromEntries(Object.entries(b).map(([k, v]) => [k, typeof v === 'string' ? fillVars(v, SAMPLE) : v])));
    return renderEmail(filled, st, { footer: 'Your company · Your business address', unsubscribeUrl: 'https://example.com/unsubscribe', preheader });
  }, [blocks, st, preheader]); // eslint-disable-line react-hooks/exhaustive-deps
  const zone = (at) => (
    <div onDragOver={(e) => { e.preventDefault(); setOver(at); }} onDragLeave={() => setOver(null)} onDrop={(e) => { e.preventDefault(); drop(at); }}
      style={{ height: drag ? 14 : 4, margin: '2px 0', borderRadius: 4, background: over === at ? 'var(--primary, #0e7c6b)' : drag ? 'var(--line, #e5e7eb)' : 'transparent', transition: 'background .1s' }} />
  );
  return (
    <div className="email-builder" data-tour="email-builder">
      <div className="eb-col eb-palette">
        <div className="muted" style={{ fontSize: 12, marginBottom: 6 }}>Drag onto the email, or click to add</div>
        {BLOCK_TYPES.map((t) => <button key={t.type} type="button" className="btn sm eb-chip" draggable onDragStart={() => setDrag({ type: t.type })} onDragEnd={() => { setDrag(null); setOver(null); }} onClick={() => add(t.type)} disabled={blocks.length >= MAX_BLOCKS}>+ {t.label}</button>)}
        <div style={{ marginTop: 12 }}><strong style={{ fontSize: 13 }}>Colours</strong>
          {[['brand', 'Buttons and links'], ['background', 'Background'], ['text', 'Text']].map(([k, l]) => <label key={k} className="row" style={{ gap: 6, marginTop: 6, fontSize: 13 }}><input type="color" value={st[k]} onChange={(e) => onChange({ blocks, settings: { ...st, [k]: e.target.value } })} aria-label={l} /> {l}</label>)}
        </div>
      </div>
      <div className="eb-col eb-canvas">
        {!blocks.length && <div className="muted" style={{ padding: 16, textAlign: 'center', border: '2px dashed var(--line, #e5e7eb)', borderRadius: 8 }} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); drop(0); }}>Drag a block here to start</div>}
        {blocks.map((b, i) => (
          <div key={i}>
            {zone(i)}
            <div className={`eb-block ${sel === i ? 'on' : ''}`} draggable onDragStart={() => setDrag({ from: i })} onDragEnd={() => { setDrag(null); setOver(null); }} onClick={() => setSel(i)} role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter') setSel(i); }}>
              <span className="eb-grip" aria-hidden="true">⋮⋮</span>
              <span style={{ minWidth: 0, flex: 1 }}><b style={{ fontSize: 13 }}>{BLOCK_TYPES.find((t) => t.type === b.type)?.label}</b><div className="muted eb-sum">{summary(b)}</div></span>
              <span className="row" style={{ gap: 2 }}>
                <button type="button" className="btn sm ghost" onClick={(e) => { e.stopPropagation(); move(i, i - 1); }} aria-label="Move up">↑</button>
                <button type="button" className="btn sm ghost" onClick={(e) => { e.stopPropagation(); move(i, i + 1); }} aria-label="Move down">↓</button>
                <button type="button" className="btn sm ghost" onClick={(e) => { e.stopPropagation(); const next = [...blocks]; next.splice(i + 1, 0, { ...b }); setBlocks(next); setSel(i + 1); }} aria-label="Duplicate block">⧉</button>
                <button type="button" className="btn sm ghost" onClick={(e) => { e.stopPropagation(); setBlocks(blocks.filter((_, j) => j !== i)); setSel(null); }} aria-label="Remove block">✕</button>
              </span>
            </div>
          </div>))}
        {blocks.length > 0 && zone(blocks.length)}
        {sel != null && blocks[sel] && <div className="eb-edit"><strong>Edit {BLOCK_TYPES.find((t) => t.type === blocks[sel].type)?.label.toLowerCase()}</strong><BlockFields b={blocks[sel]} set={(patch) => setBlocks(blocks.map((x, j) => (j === sel ? { ...x, ...patch } : x)))} /></div>}
      </div>
      <div className="eb-col eb-preview">
        <div className="row between" style={{ marginBottom: 6 }}><span className="muted" style={{ fontSize: 12 }}>Preview (sample contact Sara)</span>
          <span className="row" style={{ gap: 4 }}><button type="button" className={`chip ${!phone ? 'active' : ''}`} onClick={() => setPhone(false)}>Desktop</button><button type="button" className={`chip ${phone ? 'active' : ''}`} onClick={() => setPhone(true)}>Phone</button></span></div>
        <iframe title="Email preview" sandbox="" srcDoc={html} style={{ width: phone ? 360 : '100%', maxWidth: '100%', height: 640, border: '1px solid var(--line, #e5e7eb)', borderRadius: 8, background: '#fff', display: 'block', margin: '0 auto' }} />
      </div>
    </div>
  );
}
