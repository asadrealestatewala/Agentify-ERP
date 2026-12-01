// Download buttons for a partner certificate: the print-ready certificate (PDF) and the shareable badges as PNG or SVG.
// Used by the workspace's Plan & billing page and by the console, which only differ in the address the files come from.
import { useState } from 'react';
import { download } from '../api.js';
import { useToast } from '../context.jsx';

/** Turn an SVG text into a PNG file of w x h pixels (drawn in the browser, so the server needs no image library). */
async function svgToPng(svgText, w, h) {
  const url = URL.createObjectURL(new Blob([svgText], { type: 'image/svg+xml' }));
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('The badge could not be drawn')); i.src = url; });
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    c.getContext('2d').drawImage(img, 0, 0, w, h);
    return await new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('The picture could not be saved'))), 'image/png'));
  } finally { URL.revokeObjectURL(url); }
}
function save(blob, name) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export default function PartnerDownloads({ base, certNo, kinds, themes, disabled }) {
  const toast = useToast();
  const [theme, setTheme] = useState(themes[0]?.id || 'midnight');
  const [busy, setBusy] = useState('');
  const svgOf = async (kind) => {
    const res = await fetch(`${base}/badge/${kind}.svg?theme=${theme}`, { credentials: 'same-origin', headers: { 'X-Requested-With': 'ERP' } });
    if (!res.ok) { let m = 'Download failed'; try { m = (await res.json()).error || m; } catch { /* ignore */ } throw new Error(m); }
    return res.text();
  };
  const run = async (key, fn) => { setBusy(key); try { await fn(); } catch (e) { toast(e.message, 'err'); } finally { setBusy(''); } };
  return (
    <div className="stack" data-tour="partner-downloads">
      <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <button className="btn primary" disabled={disabled || busy === 'pdf'} onClick={() => run('pdf', () => download(`${base}/certificate.pdf`, undefined, `${certNo}.pdf`))}>{busy === 'pdf' ? 'Preparing…' : 'Download certificate (PDF, for printing)'}</button>
      </div>
      <div>
        <div className="row" style={{ gap: 6, flexWrap: 'wrap', alignItems: 'center', marginBottom: 8 }}>
          <b>Badges for social media and your website</b>
          <span className="muted">Background:</span>
          {themes.map((t) => <button key={t.id} className={`btn sm ${theme === t.id ? 'primary' : ''}`} aria-pressed={theme === t.id} onClick={() => setTheme(t.id)}>{t.label}</button>)}
        </div>
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(220px,1fr))', gap: 8 }}>
          {kinds.map((k) => (
            <div key={k.id} className="card" style={{ padding: 10 }}>
              <div style={{ fontWeight: 600 }}>{k.label}</div>
              <div className="muted" style={{ fontSize: 12, marginBottom: 8 }}>{k.w} × {k.h} px</div>
              <div className="row" style={{ gap: 6 }}>
                <button className="btn sm" disabled={disabled || busy === `${k.id}png`} onClick={() => run(`${k.id}png`, async () => save(await svgToPng(await svgOf(k.id), k.w, k.h), `${certNo}-${k.id}-${theme}.png`))}>PNG</button>
                <button className="btn sm" disabled={disabled || busy === `${k.id}svg`} onClick={() => run(`${k.id}svg`, async () => save(new Blob([await svgOf(k.id)], { type: 'image/svg+xml' }), `${certNo}-${k.id}-${theme}.svg`))}>SVG</button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
