// "What is it linked to?" (v1.168). Opens when a contact, property or lease cannot be deleted on its own: lists each
// linked record by name with a link, says what deleting it would do, and offers the Super Admin "Delete these too"
// (type the name to confirm). Anyone else can send a delete request to the Super Admin from the same window.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Field, Loading, Modal } from './ui.jsx';
import { api } from '../api.js';
import { useToast } from '../context.jsx';
import { dateTime } from '../format.js';

/** The `{ kind, id }` a blocked delete returns, or null. */
export const linkedOf = (e) => e?.data?.linked || null;

/** Ask the server first; `onClear` runs the normal delete when nothing is linked, otherwise the window opens via `onLinked`. */
export async function checkThenDelete(kind, id, { onClear, onLinked }) {
  const r = await api.get(`/api/delete-links/${kind}/${id}`);
  if (r.linked) onLinked({ kind, id }); else onClear();
}

export function LinkedGroups({ report, onNavigate }) {
  return (
    <div className="stack" data-tour="delete-links-list">
      {report.groups.map((g) => (
        <div key={g.key}>
          <div style={{ fontWeight: 600, marginBottom: 4 }}>{g.label} ({g.items.length})</div>
          <ul style={{ margin: 0, paddingLeft: 18 }}>
            {g.items.map((i) => (
              <li key={`${i.type}-${i.id}`} style={{ marginBottom: 6 }}>
                <Link to={i.path} onClick={onNavigate}>{i.label}</Link>
                {i.detail && <span className="muted"> · {i.detail}</span>}
                {i.blocked ? <div style={{ color: 'var(--danger, #b42318)', fontSize: 13 }}>{i.blocked}</div>
                  : report.is_super && i.action ? <div className="muted" style={{ fontSize: 13 }}>Will: {i.action}</div> : null}
              </li>
            ))}
          </ul>
        </div>
      ))}
      {report.quiet && <div className="muted" style={{ fontSize: 13 }}>{report.quiet}</div>}
    </div>
  );
}

/** The confirm box for the Super Admin: type the name or reference to delete with everything listed. */
export function ForceConfirm({ report, typed, setTyped }) {
  const want = report.ref || report.name;
  if (!report.is_super) return null;
  if (!report.can_force) {
    return <div className="alert warn">{report.blocked_count === 1 ? 'One record above holds money or must stay' : `${report.blocked_count} records above hold money or must stay`}. Its reason says what to do first; then open this window again.</div>;
  }
  return (
    <div className="stack">
      <div className="alert err">Deleting removes {report.noun} <b>{report.name}</b> and the {report.count === 1 ? 'record' : `${report.count} records`} listed above, as each line says. Money is reversed in the books, never just dropped. This cannot be undone and is written to the Audit Log.</div>
      <Field label={`Type ${want} to confirm`} required><input className="input" value={typed} onChange={(e) => setTyped(e.target.value)} data-tour="delete-links-confirm" /></Field>
    </div>
  );
}
const typedOk = (report, typed) => [report?.name, report?.ref].filter(Boolean).some((n) => String(n).trim().toLowerCase() === typed.trim().toLowerCase());

export default function DeleteLinksDialog({ kind, id, onClose, onDeleted }) {
  const toast = useToast();
  const [report, setReport] = useState(null);
  const [err, setErr] = useState('');
  const [typed, setTyped] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { api.get(`/api/delete-links/${kind}/${id}`).then(setReport).catch((e) => setErr(e.message)); }, [kind, id]);

  const force = async () => {
    setBusy(true);
    try { await api.post(`/api/delete-links/${kind}/${id}/force`, { confirm: typed }); toast(`${report.name} deleted with its linked records`, 'ok'); window.dispatchEvent(new Event('erp:data-changed')); onDeleted?.(); onClose(); } catch (e) { toast(e.message, 'err'); } finally { setBusy(false); }
  };
  const ask = async () => {
    setBusy(true);
    try { await api.post('/api/delete-requests', { kind, id, reason }); toast('Request sent to the Super Admin. You will be notified when they decide.', 'ok'); onClose(); } catch (e) { toast(e.message, 'err'); } finally { setBusy(false); }
  };

  let footer = <button className="btn" onClick={onClose}>Close</button>;
  if (report?.is_super && report.can_force) footer = <><button className="btn" onClick={onClose}>Keep it</button><button className="btn danger" disabled={busy || !typedOk(report, typed)} onClick={force} data-tour="delete-links-force">Delete these too and delete the {report.noun}</button></>;
  else if (report && !report.is_super && report.can_request && !report.pending_request) footer = <><button className="btn" onClick={onClose}>Keep it</button><button className="btn primary" disabled={busy || !reason.trim()} onClick={ask} data-tour="delete-links-request">Request deletion</button></>;

  return (
    <Modal title={report ? `What is ${report.name} linked to?` : 'What is it linked to?'} onClose={onClose} footer={footer}>
      {err ? <div className="alert err">{err}</div> : !report ? <Loading /> : (
        <div className="stack">
          {!report.linked ? <div>Nothing is linked to {report.name} any more. You can delete it the usual way.</div> : <>
            <div>This {report.noun} cannot be deleted by itself because these records use it. Open any of them to look, or {report.is_super ? 'delete them together below' : 'ask the Super Admin to delete them'}.</div>
            <LinkedGroups report={report} onNavigate={onClose} />
            <ForceConfirm report={report} typed={typed} setTyped={setTyped} />
            {!report.is_super && (report.pending_request
              ? <div className="alert ok">A delete request is already waiting for the Super Admin (sent by {report.pending_request.requested_by_name}, {dateTime(report.pending_request.requested_at)}).</div>
              : report.can_request
                ? <Field label="Why should it be deleted?" required hint="The Super Admin sees this list and your reason, then deletes it or tells you why not."><textarea className="input" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
                : <div className="muted">Only the Super Admin can delete these. Ask them, or someone who can edit this area.</div>)}
          </>}
        </div>
      )}
    </Modal>
  );
}

/** After a bulk delete: the contacts that were kept, each with "See links". */
export function KeptDialog({ kept, onClose }) {
  const [open, setOpen] = useState(null);
  if (open) return <DeleteLinksDialog kind="contact" id={open} onClose={() => setOpen(null)} />;
  return (
    <Modal title={`${kept.length} contact${kept.length === 1 ? ' was' : 's were'} kept`} onClose={onClose} footer={<button className="btn" onClick={onClose}>Close</button>}>
      <div className="stack">
        <div>These are linked to other records, so they were not deleted. Open one to see exactly what it is linked to.</div>
        <ul style={{ margin: 0, paddingLeft: 18 }}>
          {kept.map((k) => <li key={k.id} style={{ marginBottom: 6 }}><b>{k.name}</b> <span className="muted">· {k.links}</span> <button className="btn sm ghost" onClick={() => setOpen(k.id)}>See links</button></li>)}
        </ul>
      </div>
    </Modal>
  );
}
