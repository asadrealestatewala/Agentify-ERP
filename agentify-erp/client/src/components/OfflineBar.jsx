import { useEffect, useState } from 'react';
import { describeItem, flushQueue, myQueue, removeQueued, retryQueued } from '../api.js';
import { useToast } from '../context.jsx';
import { Modal } from './ui.jsx';

/**
 * Shows "offline — N saved on this device", confirms when saved items reach the server, and opens the list of items kept on
 * this device: waiting ones, and ones the server refused (with the reason) to retry, "Save anyway" or delete. Nothing the
 * person typed is thrown away without them choosing to delete it.
 */
export default function OfflineBar() {
  const toast = useToast();
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine);
  const [items, setItems] = useState(myQueue());
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const on = () => setOnline(true), off = () => setOnline(false), q = () => setItems(myQueue());
    const synced = (e) => {
      const { sent, failed } = e.detail;
      if (sent) toast(`Back online — ${sent} saved item${sent > 1 ? 's' : ''} sent`, 'ok');
      if (failed.length) toast(`${failed.length} saved item${failed.length > 1 ? 's' : ''} could not be sent. Open "Saved on this device" to fix ${failed.length > 1 ? 'them' : 'it'}.`, 'err');
    };
    window.addEventListener('online', on); window.addEventListener('offline', off); window.addEventListener('erp:queue', q); window.addEventListener('erp:synced', synced);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); window.removeEventListener('erp:queue', q); window.removeEventListener('erp:synced', synced); };
  }, [toast]);
  const waiting = items.filter((x) => !x.failed).length;
  const refused = items.length - waiting;
  if (online && !items.length) return null;
  let text;
  if (!online) text = items.length ? `You're offline — ${items.length} item${items.length > 1 ? 's' : ''} saved on this device` : "You're offline — leads, notes, tasks, visits, properties, expenses, receipts and rent payments are saved and sent later";
  else if (waiting) text = `Sending ${waiting} saved item${waiting > 1 ? 's' : ''}…`;
  else text = `${refused} saved item${refused > 1 ? 's' : ''} could not be sent`;
  return (
    <>
      <div className={`offline-bar no-print ${online ? (waiting ? 'sync' : 'refused') : ''}`} role="status">
        {text}
        {items.length > 0 && <button className="btn sm ghost" style={{ color: '#fff', marginLeft: 8 }} onClick={() => setOpen(true)}>View</button>}
        {online && waiting > 0 && <button className="btn sm ghost" style={{ color: '#fff' }} onClick={() => flushQueue()}>Retry now</button>}
      </div>
      {open && <SavedItems items={items} online={online} onClose={() => setOpen(false)} />}
    </>
  );
}

function SavedItems({ items, online, onClose }) {
  const [confirm, setConfirm] = useState(null);
  return (
    <Modal title="Saved on this device" onClose={onClose} footer={<button className="btn" onClick={onClose}>Close</button>}>
      <p className="muted" style={{ marginTop: 0 }}>These were saved while there was no internet. Waiting items are sent by themselves when you are back online. Money entries get their number (receipt, voucher) only once they reach the server.</p>
      {!items.length && <p>Nothing is waiting on this device.</p>}
      <div className="stack">
        {items.map((it) => (
          <div key={it.id} className="card" style={{ padding: 12, borderColor: it.failed ? 'var(--red)' : undefined }}>
            <div className="row between" style={{ alignItems: 'flex-start', gap: 8 }}>
              <div>
                <strong>{describeItem(it)}</strong>
                <div className="faint" style={{ fontSize: 12 }}>Saved {new Date(it.at).toLocaleString()} · {it.failed ? 'Not sent' : 'Pending — waiting for internet'}</div>
                {it.failed && <div className="neg" style={{ fontSize: 13, marginTop: 4 }}>{it.error}</div>}
              </div>
              <span className={`pill ${it.failed ? "red" : "amber"}`}>{it.failed ? 'Needs you' : 'Pending'}</span>
            </div>
            {it.failed && (
              <div className="row" style={{ gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
                <button className="btn sm" disabled={!online} onClick={() => retryQueued(it.id)}>Try again</button>
                {(it.data?.duplicate_id || it.data?.duplicate_hidden) && <button className="btn sm primary" disabled={!online} onClick={() => retryQueued(it.id, { force: true })}>Save anyway as a separate lead</button>}
                {confirm === it.id
                  ? <><span className="muted" style={{ fontSize: 13 }}>Delete what was typed?</span><button className="btn sm danger" onClick={() => { removeQueued(it.id); setConfirm(null); }}>Delete</button><button className="btn sm ghost" onClick={() => setConfirm(null)}>Keep</button></>
                  : <button className="btn sm ghost" onClick={() => setConfirm(it.id)}>Delete</button>}
              </div>
            )}
          </div>
        ))}
      </div>
    </Modal>
  );
}
