// Partner certificates: a printable Agentify Partner Network membership certificate and shareable badges for paying workspaces.
// Workspaces can claim their own from Plan & billing (switch below); here the team issues, edits, withdraws and downloads them.
// A certificate is only "in force" while the workspace has an active paid subscription, so lapsed ones switch themselves off.
import { useCallback, useEffect, useState } from 'react';
import { Card, ConfirmDialog, Empty, ErrorBox, Field, Loading, Modal, TextInput, Toggle } from '../../components/ui.jsx';
import PartnerDownloads from '../../components/PartnerDownloads.jsx';
import PartnerTierChip from '../../components/PartnerTierChip.jsx';
import FilterTabs from './FilterTabs.jsx';
import { api } from '../../api.js';
import { useToast } from '../../context.jsx';
import { A, PageTitle, useCan } from './AdminShell.jsx';

const KINDS = [{ id: 'square', label: 'Social post (square)', w: 1080, h: 1080 }, { id: 'story', label: 'Story / status (portrait)', w: 1080, h: 1920 }, { id: 'wide', label: 'Cover / link share (wide)', w: 1200, h: 630 }, { id: 'seal', label: 'Website seal (round)', w: 600, h: 600 }];
const THEMES = [{ id: 'midnight', label: 'Midnight (matches the certificate)' }, { id: 'light', label: 'White background' }];
const stateOf = (c) => (c.status === 'revoked' ? ['Withdrawn', 'red'] : c.standing?.ok ? ['In force', 'green'] : ['Not in force', 'amber']);

function Issue({ target, onClose, reload }) {
  const toast = useToast();
  const [f, setF] = useState({ display_name: target.name, location: '' });
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true); setErr('');
    try { await api.post(`${A}/partner-certificates`, { tenant_id: target.id, ...f }); toast('Certificate issued'); reload(); onClose(); } catch (e) { setErr(e.message); } finally { setBusy(false); }
  };
  return (
    <Modal title={`Issue certificate to ${target.name}`} size="sm" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy} onClick={go}>{busy ? 'Issuing…' : 'Issue certificate'}</button></>}>
      <ErrorBox error={err} />
      <Field label="Company name on the certificate" hint="Printed exactly as typed. Use the registered trading name."><TextInput value={f.display_name} onChange={(v) => setF({ ...f, display_name: v })} maxLength={120} /></Field>
      <Field label="City or country (optional)"><TextInput value={f.location} onChange={(v) => setF({ ...f, location: v })} maxLength={120} placeholder="Lahore, Pakistan" /></Field>
    </Modal>
  );
}

function Detail({ cert, canEdit, onClose, reload }) {
  const toast = useToast();
  const [f, setF] = useState({ display_name: cert.display_name, location: cert.location || '' });
  const [reason, setReason] = useState(''); const [asking, setAsking] = useState(false); const [err, setErr] = useState('');
  const act = async (fn, msg) => { setErr(''); try { await fn(); toast(msg); reload(); onClose(); } catch (e) { setErr(e.message); } };
  const [label, tone] = stateOf(cert);
  return (
    <Modal title={`${cert.cert_no} · ${cert.workspace}`} onClose={onClose}>
      <ErrorBox error={err} />
      <div className="row" style={{ gap: 8, marginBottom: 10 }}><span className={`pill ${tone}`}>{label}</span><span className="muted">Code {cert.code_pretty} · issued {cert.issued_at} by {cert.source === 'self' ? 'the workspace' : cert.issued_by || 'the team'} · checked {cert.scans} times</span></div>
      {cert.status === 'revoked' && <div className="alert warn">Withdrawn {cert.revoked_at} by {cert.revoked_by}: {cert.revoke_reason}</div>}
      {!cert.standing?.ok && cert.status !== 'revoked' && <div className="alert warn">{cert.standing?.message}</div>}
      {canEdit && (
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(220px,1fr))', gap: 10, margin: '12px 0' }}>
          <Field label="Company name on the certificate"><TextInput value={f.display_name} onChange={(v) => setF({ ...f, display_name: v })} maxLength={120} /></Field>
          <Field label="City or country"><TextInput value={f.location} onChange={(v) => setF({ ...f, location: v })} maxLength={120} /></Field>
          <div><button className="btn" onClick={() => act(() => api.put(`${A}/partner-certificates/${cert.id}`, f), 'Saved')}>Save wording</button></div>
        </div>)}
      <PartnerDownloads base={`${A}/partner-certificates/${cert.id}`} certNo={cert.cert_no} kinds={KINDS} themes={THEMES} />
      {canEdit && (
        <div style={{ marginTop: 16 }}>
          {cert.status === 'revoked'
            ? <button className="btn" onClick={() => act(() => api.post(`${A}/partner-certificates/${cert.id}/reinstate`, {}), 'Certificate reinstated')}>Reinstate certificate</button>
            : <button className="btn danger" onClick={() => setAsking(true)}>Withdraw certificate</button>}
        </div>)}
      {asking && (
        <ConfirmDialog title="Withdraw this certificate?" confirmLabel="Withdraw" danger onCancel={() => setAsking(false)} onConfirm={() => act(() => api.post(`${A}/partner-certificates/${cert.id}/revoke`, { reason }), 'Certificate withdrawn')}
          message={<><p>The public check page will say it has been withdrawn and the workspace can no longer download it. You can reinstate it later.</p><Field label="Why are you withdrawing it? (saved to the audit log)"><TextInput value={reason} onChange={setReason} maxLength={300} /></Field></>} />)}
    </Modal>
  );
}

export default function PartnerCertificatesPage() {
  const can = useCan(); const toast = useToast();
  const [data, setData] = useState(null); const [err, setErr] = useState('');
  const [tab, setTab] = useState('all'); const [open, setOpen] = useState(null); const [issue, setIssue] = useState(null);
  const load = useCallback(() => api.get(`${A}/partner-certificates`).then((x) => { setData(x); setErr(''); }).catch((e) => setErr(e.message)), []);
  useEffect(() => { load(); }, [load]);
  const canEdit = can('workspaces.edit');
  const setSelf = async (on) => { try { await api.put(`${A}/partner-certificates/settings`, { self_serve: on }); load(); } catch (e) { toast(e.message, 'err'); } };
  const certs = data?.certificates || [];
  const count = (k) => certs.filter((c) => (k === 'force' ? c.status === 'issued' && c.standing?.ok : k === 'off' ? c.status === 'issued' && !c.standing?.ok : c.status === 'revoked')).length;
  const rows = certs.filter((c) => tab === 'all' || (tab === 'force' ? c.status === 'issued' && c.standing?.ok : tab === 'off' ? c.status === 'issued' && !c.standing?.ok : c.status === 'revoked'));
  return (
    <>
      <PageTitle title="Partner certificates" sub="A framed certificate and shareable badges for paying workspaces, with a QR code anyone can scan to check it is genuine. Worded as membership of the Agentify Partner Network, never a government licence." />
      <ErrorBox error={err} />
      {!data ? (!err && <Loading />) : (
        <>
          <Card title="Self-service">
            <Toggle value={data.self_serve} onChange={canEdit ? setSelf : () => {}} label="Let paying workspaces get their own certificate from Plan & billing" />
            <p className="muted" style={{ margin: '8px 0 0' }}>Switch off if you want to hand certificates out yourself. A certificate is in force only while the workspace has an active paid plan; trials, free websites and ended plans are never in force.</p>
          </Card>
          {data.waiting.length > 0 && (
            <Card title={`Paying workspaces without a certificate (${data.waiting.length})`} flush>
              <div className="table-wrap"><table className="t"><tbody>
                {data.waiting.map((w) => <tr key={w.id}><td><b>{w.name}</b> <span className="muted">{w.slug}</span></td><td>{w.plan} {w.tier && <PartnerTierChip tier={w.tier} size="sm" />}</td><td className="right">{canEdit && <button className="btn sm primary" onClick={() => setIssue(w)}>Issue certificate</button>}</td></tr>)}
              </tbody></table></div>
            </Card>)}
          <div style={{ margin: '16px 0 8px' }}><FilterTabs label="Certificates" value={tab} onChange={setTab} tabs={[['all', 'All', certs.length], ['force', 'In force', count('force')], ['off', 'Not in force', count('off')], ['rev', 'Withdrawn', count('rev')]]} /></div>
          {!rows.length ? <Empty title="No certificates here yet" hint="They appear when a paying workspace gets one or you issue one." /> : (
            <Card flush><div className="table-wrap"><table className="t"><thead><tr><th>Partner</th><th>Tier</th><th>Certificate</th><th>Status</th><th className="num">Checks</th><th>Issued</th><th /></tr></thead><tbody>
              {rows.map((c) => { const [label, tone] = stateOf(c); return (
                <tr key={c.id}><td><b>{c.display_name}</b><div className="muted">{c.workspace}</div></td><td>{c.tier ? <PartnerTierChip tier={c.tier} size="sm" /> : <span className="muted">None</span>}</td><td>{c.cert_no}</td><td><span className={`pill ${tone}`}>{label}</span></td><td className="num">{c.scans}</td><td>{c.issued_at}</td>
                  <td className="right"><button className="btn sm" onClick={() => setOpen(c)}>Open</button></td></tr>); })}
            </tbody></table></div></Card>)}
        </>)}
      {open && <Detail cert={open} canEdit={canEdit} onClose={() => setOpen(null)} reload={load} />}
      {issue && <Issue target={issue} onClose={() => setIssue(null)} reload={load} />}
    </>
  );
}
