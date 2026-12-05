// Client feedback: after training, setup, support or customisation the team asks the workspace "how did we do?"
// (1 to 5 stars, how it went, suggestions). Requests are made here or automatically when the service is billed; answers land here.
import { useCallback, useEffect, useState } from 'react';
import { Card, Empty, ErrorBox, Field, Loading, Modal, Select, TextInput } from '../../components/ui.jsx';
import FilterTabs from './FilterTabs.jsx';
import { api } from '../../api.js';
import { useToast } from '../../context.jsx';
import { A, PageTitle, useCan } from './AdminShell.jsx';

export const Stars = ({ n }) => <span aria-label={`${n} out of 5`} style={{ color: '#d39b00', letterSpacing: 1 }}>{'★'.repeat(n || 0)}<span style={{ color: '#d0d5dd' }}>{'★'.repeat(5 - (n || 0))}</span></span>;

function AskModal({ workspaces, services, onClose, reload }) {
  const toast = useToast();
  const [f, setF] = useState({ tenant_id: '', service: 'onsite_training', title: services.onsite_training });
  const [err, setErr] = useState('');
  const go = async () => { try { await api.post(`${A}/service-feedback`, { ...f, tenant_id: Number(f.tenant_id) }); toast('Feedback requested. The workspace admins will see it in Plan & billing.'); reload(); onClose(); } catch (e) { setErr(e.message); } };
  return (
    <Modal title="Ask a client for feedback" size="sm" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!f.tenant_id} onClick={go}>Ask for feedback</button></>}>
      <ErrorBox error={err} />
      <Field label="Workspace" required><Select value={f.tenant_id} onChange={(v) => setF({ ...f, tenant_id: v })} options={workspaces.map((w) => ({ value: String(w.id), label: w.name }))} /></Field>
      <Field label="Service"><Select value={f.service} allowEmpty={false} options={Object.entries(services).map(([value, label]) => ({ value, label }))} onChange={(v) => setF({ ...f, service: v, title: f.title === services[f.service] ? services[v] : f.title })} /></Field>
      <Field label="What are you asking about?" hint="Shown to the client, e.g. Onsite training on 4 December"><TextInput value={f.title} maxLength={120} onChange={(v) => setF({ ...f, title: v })} /></Field>
    </Modal>
  );
}

export default function ClientFeedbackPage() {
  const can = useCan(); const toast = useToast();
  const [data, setData] = useState(null); const [err, setErr] = useState('');
  const [tab, setTab] = useState('answered'); const [asking, setAsking] = useState(false);
  const load = useCallback(() => api.get(`${A}/service-feedback`).then((x) => { setData(x); setErr(''); }).catch((e) => setErr(e.message)), []);
  useEffect(() => { load(); }, [load]);
  const withdraw = async (f) => { try { await api.post(`${A}/service-feedback/${f.id}/withdraw`, {}); toast('Request withdrawn'); load(); } catch (e) { toast(e.message, 'err'); } };
  const rows = (data?.feedback || []).filter((f) => f.status === tab);
  const n = (s) => (data?.feedback || []).filter((f) => f.status === s).length;
  return (
    <>
      <PageTitle title="Client feedback" sub="How clients rate our training, setup, support and customisation, with their suggestions. Requests go to the workspace's Plan & billing page.">
        {can('workspaces.edit') && <button className="btn primary" disabled={!data} onClick={() => setAsking(true)}>Ask for feedback</button>}
      </PageTitle>
      <ErrorBox error={err} />
      {!data ? (!err && <Loading />) : (<>
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(200px,1fr))', marginBottom: 12 }}>
          <Card title="Average rating"><b style={{ fontSize: 22 }}>{data.average ?? '–'}</b> <span className="muted">/ 5 from {data.answered} answer{data.answered === 1 ? '' : 's'}</span></Card>
          <Card title="Waiting for an answer"><b style={{ fontSize: 22 }}>{data.waiting}</b></Card>
        </div>
        <div style={{ margin: '0 0 8px' }}><FilterTabs label="Feedback" value={tab} onChange={setTab} tabs={[['answered', 'Answered', n('answered')], ['requested', 'Waiting', n('requested')], ['withdrawn', 'Withdrawn', n('withdrawn')]]} /></div>
        {!rows.length ? <Empty title="Nothing here yet" hint="Ask for feedback after a training or service, or tick the feedback box when you bill it." /> : (
          <Card flush><div className="table-wrap"><table className="t"><thead><tr><th>Workspace</th><th>Service</th><th>Rating</th><th>How it went</th><th>Suggestions</th><th>When</th><th /></tr></thead><tbody>
            {rows.map((f) => (
              <tr key={f.id}><td><b>{f.workspace}</b>{f.answered_by && <div className="muted">{f.answered_by}</div>}</td><td>{f.service_label}<div className="muted">{f.title}</div></td>
                <td className="nowrap">{f.rating ? <Stars n={f.rating} /> : <span className="muted">–</span>}</td>
                <td style={{ maxWidth: 280, whiteSpace: 'pre-wrap' }}>{f.experience || <span className="muted">–</span>}</td><td style={{ maxWidth: 280, whiteSpace: 'pre-wrap' }}>{f.suggestions || <span className="muted">–</span>}</td>
                <td className="nowrap muted">{String(f.answered_at || f.requested_at).slice(0, 10)}</td>
                <td className="right">{f.status === 'requested' && can('workspaces.edit') && <button className="btn sm" onClick={() => withdraw(f)}>Withdraw</button>}</td></tr>))}
          </tbody></table></div></Card>)}
      </>)}
      {asking && <AskModal workspaces={data.workspaces} services={data.services} onClose={() => setAsking(false)} reload={load} />}
    </>
  );
}
