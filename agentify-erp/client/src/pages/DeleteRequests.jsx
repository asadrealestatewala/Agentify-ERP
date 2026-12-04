// Settings > Delete Requests (v1.169). The Super Admin sees every waiting request with exactly what the record is
// linked to today, and approves (deletes it together with those records) or rejects with a reason. Everyone else sees
// the requests they sent and can withdraw a waiting one.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Card, ConfirmDialog, Empty, Loading, Modal, PageHead, StatusBadge, Tabs } from '../components/ui.jsx';
import { LinkedGroups, ForceConfirm } from '../components/DeleteLinks.jsx';
import { api } from '../api.js';
import { useFetch, useToast } from '../context.jsx';
import { dateTime } from '../format.js';

const TONE = { pending: 'amber', approved: 'green', rejected: 'red', withdrawn: 'grey' };
const LABEL = { pending: 'Waiting', approved: 'Deleted', rejected: 'Kept', withdrawn: 'Withdrawn' };
const NOUN = { contact: 'Contact', property: 'Property', lease: 'Lease', asset: 'Asset' };

function Review({ id, onClose, onDone }) {
  const toast = useToast();
  const { data, loading } = useFetch(`/api/delete-requests/${id}`);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  if (rejecting) {
    return <ConfirmDialog reason title={`Keep ${data.label}?`} message="Tell the person who asked why it stays. They are notified." confirmLabel="Reject request" onCancel={() => setRejecting(false)}
      onConfirm={async (reason) => { try { await api.post(`/api/delete-requests/${id}/reject`, { reason }); toast('Request rejected. The record stays.', 'ok'); onDone(); } catch (e) { toast(e.message, 'err'); } }} />;
  }
  const report = data?.report;
  const gone = report?.gone;
  const ok = gone || (report && [report.name, report.ref].filter(Boolean).some((n) => n.trim().toLowerCase() === typed.trim().toLowerCase()));
  const approve = async () => {
    setBusy(true);
    try { const r = await api.post(`/api/delete-requests/${id}/approve`, { confirm: typed }); toast(`Deleted: ${r.deleted}`, 'ok'); window.dispatchEvent(new Event('erp:data-changed')); onDone(); } catch (e) { toast(e.message, 'err'); } finally { setBusy(false); }
  };
  return (
    <Modal title={data ? `Delete request: ${data.label}` : 'Delete request'} onClose={onClose}
      footer={data && <><button className="btn" onClick={() => setRejecting(true)}>Reject</button><button className="btn danger" disabled={busy || !ok || (report && !gone && !report.can_force)} onClick={approve}>{gone ? 'Close request' : 'Approve and delete'}</button></>}>
      {loading || !data ? <Loading /> : (
        <div className="stack">
          <div><b>{data.requested_by_name}</b> asked on {dateTime(data.requested_at)}: “{data.reason}”</div>
          {gone ? <div className="alert ok">This record no longer exists. Close the request.</div> : <>
            {report.linked ? <LinkedGroups report={report} onNavigate={onClose} /> : <div>Nothing is linked to it any more.</div>}
            <ForceConfirm report={report} typed={typed} setTyped={setTyped} />
          </>}
        </div>
      )}
    </Modal>
  );
}

export default function DeleteRequests() {
  const toast = useToast();
  const [tab, setTab] = useState('pending');
  const { data, loading, reload } = useFetch('/api/delete-requests', { status: tab }, [tab]);
  const [review, setReview] = useState(null);
  const [withdraw, setWithdraw] = useState(null);
  const sup = data?.is_super;
  return (
    <div>
      <PageHead title="Delete requests" sub={sup ? 'Records others asked you to delete. Each shows what it is linked to; approve to delete them together, or reject with a reason.' : 'Delete requests you sent to the Super Admin.'} />
      <Tabs value={tab} onChange={setTab} tabs={[{ key: 'pending', label: 'Waiting', icon: 'task', ...(sup && data?.pending ? { count: data.pending } : {}) }, { key: 'all', label: 'All', icon: 'list' }]} />
      <Card flush>
        {loading && !data ? <Loading /> : !data?.rows?.length ? <Empty>{tab === 'pending' ? 'No requests waiting.' : 'No delete requests yet.'}</Empty> : (
          <div className="table-wrap" data-tour="delete-requests-list"><table className="t">
            <thead><tr><th>Record</th><th>Linked to</th><th>Reason</th><th>Asked by</th><th>Status</th><th /></tr></thead>
            <tbody>{data.rows.map((r) => (
              <tr key={r.id}>
                <td><div className="muted" style={{ fontSize: 12 }}>{NOUN[r.kind] || r.kind}</div>{r.status === 'approved' ? r.label : <Link to={r.path || '#'}>{r.label}</Link>}</td>
                <td style={{ maxWidth: 320, fontSize: 13 }}>{r.linked}</td>
                <td style={{ maxWidth: 240 }}>{r.reason}{r.decision_note && <div className="muted" style={{ fontSize: 12.5 }}>{r.decided_by_name}: {r.decision_note}</div>}</td>
                <td>{r.requested_by_name}<div className="muted" style={{ fontSize: 12 }}>{dateTime(r.requested_at)}</div></td>
                <td><StatusBadge status={r.status} tone={TONE[r.status]} label={LABEL[r.status] || r.status} /></td>
                <td className="right">{r.status === 'pending' && (sup ? <button className="btn sm primary" onClick={() => setReview(r.id)}>Review</button>
                  : <button className="btn sm ghost" onClick={() => setWithdraw(r)}>Withdraw</button>)}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </Card>
      {review && <Review id={review} onClose={() => setReview(null)} onDone={() => { setReview(null); reload(); }} />}
      {withdraw && <ConfirmDialog title="Withdraw this request?" message={`${withdraw.label} stays as it is.`} confirmLabel="Withdraw" onCancel={() => setWithdraw(null)}
        onConfirm={async () => { try { await api.post(`/api/delete-requests/${withdraw.id}/withdraw`); setWithdraw(null); reload(); } catch (e) { toast(e.message, 'err'); } }} />}
    </div>
  );
}
