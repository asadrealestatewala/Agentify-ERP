// Announcements and release notes from the platform, shown at the top of the workspace until dismissed.
// Announcements marked "pop-up" open once per person as a window instead (closing it counts as read); the bell entry
// for an announcement links to /?announcement=<id>, which opens it again.
import { useCallback, useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { Modal } from './ui.jsx';

const TONE = { maintenance: 'warn', billing: 'warn', release: 'info', feature: 'info', info: 'info' };
const LABEL = { release: 'Release notes', feature: 'New', maintenance: 'Maintenance', billing: 'Billing', info: 'Update' };
const external = (u) => /^https:\/\//.test(u || '');

function Cta({ a, onGo, className = 'btn primary' }) {
  if (!a.cta_url) return null;
  if (external(a.cta_url)) return <a className={className} href={a.cta_url} target="_blank" rel="noreferrer noopener" onClick={onGo}>{a.cta_label || 'Open'}</a>;
  return <a className={className} href={a.cta_url} onClick={onGo}>{a.cta_label || 'Open'}</a>;
}

function Popup({ a, onClose }) {
  return (
    <Modal title={a.kind === 'feature' ? 'Good news' : LABEL[a.kind] || 'Update'} onClose={onClose} noMinimize footer={<><button className="btn" onClick={onClose}>Close</button><Cta a={a} onGo={onClose} /></>}>
      <div className="ann-pop">
        {a.image_url && <img className="ann-pop-img" src={a.image_url} alt="" width="960" height="540" />}
        <h2 className="ann-pop-t">{a.title}</h2>
        <div className="ann-pop-b">{a.body}</div>
      </div>
    </Modal>
  );
}

export default function Announcements() {
  const [items, setItems] = useState([]);
  const [open, setOpen] = useState(null);
  const [shown, setShown] = useState(null); // pop-up asked for from the bell (/?announcement=<id>)
  const loc = useLocation();
  const nav = useNavigate();
  const load = useCallback(() => api.get('/api/announcements').then((d) => setItems(d.items || [])).catch(() => {}), []);
  useEffect(() => { load(); const t = setInterval(load, 15 * 60 * 1000); return () => clearInterval(t); }, [load]);
  useEffect(() => {
    const id = Number(new URLSearchParams(loc.search).get('announcement'));
    if (!id) return;
    setShown(id);
    const q = new URLSearchParams(loc.search); q.delete('announcement');
    nav({ pathname: loc.pathname, search: q.toString() ? `?${q}` : '' }, { replace: true });
  }, [loc.search, loc.pathname, nav]);
  const dismiss = async (a) => { setItems((x) => x.map((y) => (y.id === a.id ? { ...y, read: true } : y))); try { await api.post(`/api/announcements/${a.id}/read`); } catch { /* shown again next time */ } };

  const asked = shown && items.find((a) => a.id === shown);
  const popup = asked || items.filter((a) => a.popup && !a.read).sort((x, y) => String(x.published_at).localeCompare(String(y.published_at)))[0];
  const closePopup = () => { if (popup) { if (!popup.read) dismiss(popup); setShown(null); } };
  const banners = items.filter((a) => !a.read && !a.popup);
  return (
    <>
      {popup && <Popup key={popup.id} a={popup} onClose={closePopup} />}
      {banners.slice(0, 2).map((a) => (
        <div key={a.id} className={`alert ${TONE[a.kind] || 'info'} no-print`} role="status" style={{ margin: '0 0 12px' }}>
          <div className="row between" style={{ gap: 8, alignItems: 'flex-start' }}>
            <div><b>{LABEL[a.kind] || 'Update'}{a.version_tag ? ` ${a.version_tag}` : ''}: {a.title}</b>
              {open === a.id ? <div style={{ whiteSpace: 'pre-wrap', marginTop: 6 }}>{a.body}{a.cta_url && <div style={{ marginTop: 8 }}><Cta a={a} className="btn sm primary" /></div>}</div> : <button className="btn sm" style={{ marginLeft: 8 }} onClick={() => setOpen(a.id)}>Read more</button>}</div>
            <button className="btn sm" onClick={() => dismiss(a)} aria-label={`Dismiss ${a.title}`}>Dismiss</button>
          </div>
        </div>
      ))}
    </>
  );
}
