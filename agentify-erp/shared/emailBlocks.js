// Email template blocks (v1.159): one renderer for the drag-and-drop builder's live preview (browser) and the email that is
// sent (server), so what staff see is what customers get. Every text is escaped and every link is checked; a template can
// never carry script, styles from outside or a javascript: link. Layout is table-based so it holds up in Outlook and Gmail.

export const BLOCK_TYPES = [
  { type: 'heading', label: 'Heading' },
  { type: 'text', label: 'Text' },
  { type: 'image', label: 'Image' },
  { type: 'button', label: 'Button' },
  { type: 'divider', label: 'Divider' },
  { type: 'spacer', label: 'Space' },
  { type: 'property', label: 'Property card' },
];
export const MAX_BLOCKS = 40;
export const DEFAULT_SETTINGS = { brand: '#0e7c6b', background: '#f4f6f8', text: '#1f2933', width: 600 };

const HEX = /^#[0-9a-f]{6}$/i;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
/** Only web, mail and phone links; anything else is dropped. {{variables}} inside a link are allowed (filled per recipient). */
export const safeUrl = (u) => { const s = String(u || '').trim(); return /^(https?:\/\/|mailto:|tel:)[^\s<>"']+$/i.test(s) || /^\{\{\s*\w+\s*\}\}$/.test(s) ? s : ''; };
const align = (a) => (['left', 'center', 'right'].includes(a) ? a : 'left');
const clip = (s, n) => String(s ?? '').slice(0, n);

/** Normalise blocks from the editor (unknown types and fields are dropped). Throws a plain message on a broken template. */
export function cleanBlocks(blocks) {
  if (!Array.isArray(blocks)) return [];
  if (blocks.length > MAX_BLOCKS) throw new Error(`A template can have up to ${MAX_BLOCKS} blocks`);
  return blocks.map((b) => {
    switch (b?.type) {
      case 'heading': return { type: 'heading', text: clip(b.text, 200), align: align(b.align), size: [20, 24, 28].includes(Number(b.size)) ? Number(b.size) : 24 };
      case 'text': return { type: 'text', text: clip(b.text, 5000), align: align(b.align) };
      case 'image': return { type: 'image', src: safeUrl(b.src), alt: clip(b.alt, 200), href: safeUrl(b.href), width: Math.min(100, Math.max(20, Math.round(Number(b.width) || 100))) };
      case 'button': return { type: 'button', label: clip(b.label || 'Learn more', 60), href: safeUrl(b.href), align: align(b.align || 'center') };
      case 'divider': return { type: 'divider' };
      case 'spacer': return { type: 'spacer', height: Math.min(80, Math.max(8, Math.round(Number(b.height) || 24))) };
      case 'property': return { type: 'property', title: clip(b.title, 160), price: clip(b.price, 60), details: clip(b.details, 300), src: safeUrl(b.src), href: safeUrl(b.href) };
      default: return null;
    }
  }).filter(Boolean);
}
export function cleanSettings(s = {}) {
  return { brand: HEX.test(s.brand) ? s.brand : DEFAULT_SETTINGS.brand, background: HEX.test(s.background) ? s.background : DEFAULT_SETTINGS.background, text: HEX.test(s.text) ? s.text : DEFAULT_SETTINGS.text, width: 600 };
}

/** Plain text with blank-line paragraphs, **bold** and [label](https://link) -> safe inline HTML. */
function richText(text, color) {
  return String(text || '').replace(/\r\n/g, '\n').split(/\n{2,}/).map((p) => p.trim()).filter(Boolean).map((p) => {
    let h = esc(p).replace(/\n/g, '<br>');
    h = h.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    h = h.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, label, url) => { const u = safeUrl(url.replace(/&amp;/g, '&')); return u ? `<a href="${esc(u)}" style="color:${color};text-decoration:underline">${label}</a>` : label; });
    return `<p style="margin:0 0 12px">${h}</p>`;
  }).join('');
}

function blockHtml(b, st) {
  const pad = 'padding:8px 32px';
  switch (b.type) {
    case 'heading': return `<tr><td style="${pad};text-align:${b.align}"><h1 style="margin:8px 0;font-size:${b.size}px;line-height:1.25;color:${st.text};font-weight:700">${esc(b.text)}</h1></td></tr>`;
    case 'text': return `<tr><td style="${pad};text-align:${b.align};font-size:15px;line-height:1.6;color:${st.text}">${richText(b.text, st.brand)}</td></tr>`;
    case 'image': {
      if (!b.src) return '';
      const img = `<img src="${esc(b.src)}" alt="${esc(b.alt)}" width="${Math.round((536 * b.width) / 100)}" style="display:block;max-width:100%;height:auto;border:0;border-radius:8px;margin:0 auto">`;
      return `<tr><td style="${pad};text-align:center">${b.href ? `<a href="${esc(b.href)}">${img}</a>` : img}</td></tr>`;
    }
    case 'button': return b.href ? `<tr><td style="${pad};text-align:${b.align}"><a href="${esc(b.href)}" style="display:inline-block;background:${st.brand};color:#ffffff;text-decoration:none;font-weight:600;font-size:15px;padding:12px 22px;border-radius:8px">${esc(b.label)}</a></td></tr>` : '';
    case 'divider': return `<tr><td style="${pad}"><hr style="border:0;border-top:1px solid #e3e8ee;margin:8px 0"></td></tr>`;
    case 'spacer': return `<tr><td style="height:${b.height}px;line-height:${b.height}px;font-size:0">&nbsp;</td></tr>`;
    case 'property': return `<tr><td style="${pad}"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e3e8ee;border-radius:10px;overflow:hidden">
      ${b.src ? `<tr><td><img src="${esc(b.src)}" alt="${esc(b.title)}" width="536" style="display:block;width:100%;height:auto;border:0"></td></tr>` : ''}
      <tr><td style="padding:14px 16px;color:${st.text}"><div style="font-size:17px;font-weight:700">${esc(b.title)}</div>${b.price ? `<div style="font-size:16px;color:${st.brand};font-weight:700;margin-top:4px">${esc(b.price)}</div>` : ''}${b.details ? `<div style="font-size:14px;color:#52606d;margin-top:6px">${esc(b.details)}</div>` : ''}${b.href ? `<div style="margin-top:10px"><a href="${esc(b.href)}" style="color:${st.brand};font-weight:600">View property</a></div>` : ''}</td></tr></table></td></tr>`;
    default: return '';
  }
}

/** The whole email. `footer` is plain text (company line); `unsubscribeUrl` adds the unsubscribe link at the bottom. */
export function renderEmail(blocks, settings = {}, { footer = '', unsubscribeUrl = '', preheader = '' } = {}) {
  const st = cleanSettings(settings);
  const rows = cleanBlocks(blocks).map((b) => blockHtml(b, st)).join('');
  const foot = `${footer ? `<div>${esc(footer)}</div>` : ''}${unsubscribeUrl ? `<div style="margin-top:6px"><a href="${esc(unsubscribeUrl)}" style="color:#7b8794">Unsubscribe</a></div>` : ''}`;
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;padding:0;background:${st.background}">`
    + (preheader ? `<div style="display:none;max-height:0;overflow:hidden">${esc(preheader)}</div>` : '')
    + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${st.background}"><tr><td align="center" style="padding:24px 12px">`
    + `<table role="presentation" width="${st.width}" cellpadding="0" cellspacing="0" style="max-width:${st.width}px;width:100%;background:#ffffff;border-radius:12px;font-family:Arial,Helvetica,sans-serif"><tr><td style="height:6px;background:${st.brand};border-radius:12px 12px 0 0;font-size:0">&nbsp;</td></tr><tr><td style="height:16px;font-size:0">&nbsp;</td></tr>${rows}<tr><td style="height:16px;font-size:0">&nbsp;</td></tr></table>`
    + `<div style="max-width:${st.width}px;font-family:Arial,Helvetica,sans-serif;font-size:12px;color:#7b8794;padding:14px 8px;text-align:center">${foot}</div>`
    + '</td></tr></table></body></html>';
}

/** Text version for mail programs that do not show HTML. */
export function renderText(blocks, { footer = '', unsubscribeUrl = '' } = {}) {
  const out = cleanBlocks(blocks).map((b) => {
    if (b.type === 'heading') return b.text.toUpperCase();
    if (b.type === 'text') return b.text.replace(/\*\*([^*]+)\*\*/g, '$1').replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '$1 ($2)');
    if (b.type === 'button') return b.href ? `${b.label}: ${b.href}` : '';
    if (b.type === 'image') return b.href ? `${b.alt || 'Image'}: ${b.href}` : '';
    if (b.type === 'property') return [b.title, b.price, b.details, b.href].filter(Boolean).join('\n');
    if (b.type === 'divider') return '----';
    return '';
  }).filter(Boolean);
  if (footer) out.push(footer);
  if (unsubscribeUrl) out.push(`Unsubscribe: ${unsubscribeUrl}`);
  return out.join('\n\n');
}

/** {{variables}} for one recipient; HTML-escaped when filling HTML. Unknown ones become empty. */
export function fillVars(s, vars, { html = false } = {}) {
  return String(s || '').replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k) => { const v = vars[k] ?? ''; return html ? esc(v) : String(v); });
}
export const STARTER_BLOCKS = [
  { type: 'heading', text: 'Hello {{first_name}},', align: 'left', size: 24 },
  { type: 'text', text: 'Write your message here. Use **bold** for what matters and [a link](https://example.com) where it helps.', align: 'left' },
  { type: 'button', label: 'See the details', href: 'https://example.com', align: 'center' },
  { type: 'text', text: 'Kind regards,\n{{agent_name}}\n{{company}}', align: 'left' },
];
