// Full workspace backup and restore panel. Used on My Space > Security (workspace Super Admins: password + 2FA code
// re-check) and in the console's workspace panel (Platform Owner / Super Admin: a reason instead).
import { useCallback, useEffect, useRef, useState } from 'react';
import { Card, Field, Modal, StatusBadge, TextInput } from './ui.jsx';
import { api } from '../api.js';
import { useToast } from '../context.jsx';

const size = (b) => (b == null ? '' : b >= 1073741824 ? `${(b / 1073741824).toFixed(2)} GB` : b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
const when = (ts) => (ts ? new Date(ts).toLocaleString() : '');
const KIND = { backup: 'Backup', safety: 'Before restore', restore: 'Restore' };
const STATUS = {
  queued: ['Waiting', 'amber'], running: ['Packing', 'amber'], ready: ['Ready', 'green'], failed: ['Failed', 'red'], expired: ['Expired', 'grey'], deleted: ['Deleted', 'grey'],
  checking: ['Checking file', 'amber'], awaiting_confirm: ['Needs your confirmation', 'amber'], restoring: ['Restoring', 'amber'], done: ['Restored', 'green'], cancelled: ['Cancelled', 'grey'],
};
const RUNNING = ['queued', 'running', 'checking', 'restoring'];
const num = (n) => Number(n || 0).toLocaleString();
const LABELS = { contacts: 'Contacts and leads', properties: 'Properties', sales: 'Sales', receipts: 'Receipts', journal_entries: 'Journal entries', expense_vouchers: 'Expense vouchers', employees: 'Employees', users: 'Users', leases: 'Leases', documents: 'Documents', projects: 'Projects' };

/** Upload with a progress bar (backups can be large). */
function uploadWithProgress(url, form, onProgress) {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('POST', url); x.withCredentials = true; x.setRequestHeader('X-Requested-With', 'ERP');
    x.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100));
    x.onload = () => { let d = {}; try { d = JSON.parse(x.responseText); } catch { /* not json */ } return x.status < 300 ? resolve(d) : reject(new Error(d.error || `Upload failed (${x.status})`)); };
    x.onerror = () => reject(new Error('The upload was interrupted. Check the connection and try again.'));
    x.send(form);
  });
}

/**
 * base: '/api/workspace-backup' or '/api/platform/admin/workspaces/:id'; console: true for the console variant.
 */
export default function WorkspaceBackup({ base, console: isConsole = false, slug: slugProp, title = 'Backup and restore' }) {
  const toast = useToast();
  const listUrl = isConsole ? `${base}/backups` : base;
  const [data, setData] = useState(null);
  const [ask, setAsk] = useState(null); // { kind: 'backup' | 'upload' | 'confirm', job }
  const [form, setForm] = useState({ password: '', code: '', reason: '', confirm_slug: '', allow_unsealed: false });
  const [file, setFile] = useState(null);
  const [pct, setPct] = useState(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef(null);
  const load = useCallback(() => api.get(listUrl).then(setData).catch((e) => setData({ error: e.message, jobs: [] })), [listUrl]);
  useEffect(() => { load(); }, [load]);
  const running = data?.jobs?.some((j) => RUNNING.includes(j.status));
  useEffect(() => { if (!running) return undefined; const t = setInterval(load, 2500); return () => clearInterval(t); }, [running, load]);
  useEffect(() => { if (window.location.hash === '#backup') document.getElementById('backup')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, [!!data]); // eslint-disable-line react-hooks/exhaustive-deps

  const open = (kind, job) => { setForm({ password: '', code: '', reason: '', confirm_slug: '', allow_unsealed: false }); setFile(null); setPct(null); setAsk({ kind, job }); };
  const creds = () => (isConsole ? { reason: form.reason } : { password: form.password, code: form.code || undefined });
  const credsOk = isConsole ? form.reason.trim().length >= 5 : form.password.length > 0;
  const act = async (fn, msg) => { setBusy(true); try { await fn(); if (msg) toast(msg); setAsk(null); await load(); } catch (e) { toast(e.message, 'err'); } finally { setBusy(false); setPct(null); } };

  const startBackup = () => act(() => api.post(listUrl, creds()), 'Backup started. We will email you when it is ready.');
  const sendFile = () => act(async () => {
    const fd = new FormData();
    if (!isConsole) { fd.append('password', form.password); if (form.code) fd.append('code', form.code); }
    fd.append('file', file);
    await uploadWithProgress(`${base}/restore`, fd, setPct);
  }, 'File uploaded. We are checking it now.');
  const confirm = (job) => act(() => api.post(`${base}/restore/${job.id}/confirm`, { ...creds(), confirm_slug: form.confirm_slug, ...(isConsole ? { allow_unsealed: form.allow_unsealed } : {}) }), 'Restore started. Everyone will need to sign in again when it finishes.');
  const remove = (job) => act(() => api.del(isConsole ? `${base}/backups/${job.id}` : `${base}/${job.id}`), job.status === 'awaiting_confirm' ? 'Upload cancelled' : 'Backup file deleted');
  const dlUrl = (job) => (isConsole ? `${base}/backups/${job.id}/download` : `${base}/${job.id}/download`);

  const jobs = data?.jobs || [];
  const slug = slugProp || data?.slug || '';
  const waiting = jobs.find((j) => j.kind === 'restore' && j.status === 'awaiting_confirm');
  const credFields = isConsole ? (
    <Field label="Reason" required hint="Saved in the audit log, e.g. the customer's request."><TextInput value={form.reason} onChange={(v) => setForm({ ...form, reason: v })} /></Field>
  ) : (
    <>
      <Field label="Your password" required hint="We ask again because this file holds all of the workspace's data."><TextInput type="password" autoComplete="current-password" value={form.password} onChange={(v) => setForm({ ...form, password: v })} /></Field>
      <Field label="Authenticator code" hint="Only if two-factor sign-in is on for your account."><TextInput inputMode="numeric" autoComplete="one-time-code" value={form.code} onChange={(v) => setForm({ ...form, code: v })} /></Field>
    </>
  );
  const pv = ask?.job?.summary?.preview;

  return (
    <div id="backup" data-tour="workspace-backup">
      <Card title={title}>
        <p className="muted">One file with everything in {isConsole ? 'this' : 'your'} workspace: every record (leads, properties, sales, receipts, accounts and vouchers, rent, team, HR and payroll, settings), every uploaded file, photo, screenshot and document, plus a spreadsheet copy of each list that opens in Excel. Keep it somewhere private.</p>
        {data?.error && <div className="alert err" role="alert">{data.error}</div>}
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <button className="btn primary" data-tour="workspace-backup-make" disabled={running} onClick={() => open('backup')}>Make a full backup</button>
          <button className="btn" data-tour="workspace-backup-restore" disabled={running} onClick={() => open('upload')}>Restore from a backup file…</button>
        </div>
        {running && <p className="muted" role="status">Working on it… {jobs.find((j) => RUNNING.includes(j.status))?.progress || ''}. You can leave this page: {isConsole ? 'the list updates by itself' : 'we email you when the backup is ready'}.</p>}
        {waiting && <div className="alert warn" role="status" style={{ marginTop: 10 }}>A backup file was checked and is waiting for your confirmation. <button className="btn sm primary" onClick={() => open('confirm', waiting)}>Review and restore</button></div>}
        {jobs.length > 0 && (
          <div className="table-wrap" style={{ marginTop: 12 }}><table className="t"><thead><tr><th>Made</th><th>Type</th><th>Status</th><th>Size</th><th /></tr></thead><tbody>
            {jobs.map((j) => {
              const [label, tone] = STATUS[j.status] || [j.status, 'grey'];
              return (
                <tr key={j.id}>
                  <td className="nowrap">{when(j.created_at)}{j.requested_by && <div className="muted">{j.requested_by}{j.via === 'console' ? ' (Agentify support)' : ''}</div>}</td>
                  <td>{KIND[j.kind]}{j.summary?.records != null && <div className="muted">{num(j.summary.records)} records · {num(j.summary.files)} files</div>}</td>
                  <td><StatusBadge label={label} tone={tone} />{j.error && <div className="muted" style={{ color: 'var(--red)' }}>{j.error}</div>}{j.expires_at && j.downloadable && <div className="muted">Until {when(j.expires_at)}</div>}</td>
                  <td className="nowrap">{size(j.bytes)}</td>
                  <td className="nowrap" style={{ textAlign: 'right' }}>
                    {j.downloadable && <a className="btn sm primary" href={dlUrl(j)} download>Download</a>}
                    {j.status === 'awaiting_confirm' && <button className="btn sm primary" onClick={() => open('confirm', j)}>Review</button>}
                    {(j.downloadable || j.status === 'awaiting_confirm') && <button className="btn sm" style={{ marginLeft: 6 }} onClick={() => remove(j)}>{j.status === 'awaiting_confirm' ? 'Cancel' : 'Delete'}</button>}
                  </td>
                </tr>
              );
            })}
          </tbody></table></div>
        )}
        {jobs.find((j) => j.downloadable)?.sha256 && <p className="muted" style={{ fontSize: 12, wordBreak: 'break-all' }}>Checksum (SHA-256) of the newest file: <span className="mono">{jobs.find((j) => j.downloadable).sha256}</span></p>}
        <p className="muted" style={{ marginBottom: 0 }}>Files stay here for {data?.keep_days || 7} days (copies made before a restore: 30 days). Up to {data?.max_upload_mb ? `${num(data.max_upload_mb)} MB` : 'a few GB'} can be restored.</p>
      </Card>

      {ask?.kind === 'backup' && (
        <Modal title="Make a full backup" onClose={() => setAsk(null)} footer={<><button className="btn" onClick={() => setAsk(null)}>Cancel</button><button className="btn primary" disabled={!credsOk || busy} onClick={startBackup}>Start backup</button></>}>
          <p>We pack every record and every file into one zip. A large workspace can take a few minutes; you can keep working meanwhile{isConsole ? '' : ' and we email you when it is ready'}.</p>
          {credFields}
        </Modal>
      )}
      {ask?.kind === 'upload' && (
        <Modal title="Restore from a backup file" onClose={() => !busy && setAsk(null)} footer={<><button className="btn" disabled={busy} onClick={() => setAsk(null)}>Cancel</button><button className="btn primary" disabled={!credsOk || !file || busy} onClick={sendFile}>{busy ? `Uploading ${pct ?? 0}%` : 'Upload and check'}</button></>}>
          <p>Choose the <b>.zip</b> backup file exactly as it was downloaded. We check it first and show you what is inside. Nothing changes until you confirm.</p>
          <Field label="Backup file" required>
            <input ref={fileRef} type="file" accept=".zip,application/zip" onChange={(e) => setFile(e.target.files?.[0] || null)} />
          </Field>
          {file && <p className="muted">{file.name} · {size(file.size)}</p>}
          {credFields}
        </Modal>
      )}
      {ask?.kind === 'confirm' && pv && (
        <Modal title="Restore this backup?" onClose={() => !busy && setAsk(null)} footer={<><button className="btn" disabled={busy} onClick={() => setAsk(null)}>Cancel</button><button className="btn danger" disabled={busy || !credsOk || form.confirm_slug !== slug || (!pv.sealed && !(isConsole && form.allow_unsealed)) || pv.problem_count > 0} onClick={() => confirm(ask.job)}>Replace the data and restore</button></>}>
          <div className="alert warn" role="alert">All current data in <b>{slug}</b> is replaced with the data in this file. A copy of the current data is saved first, so it can be undone. Everyone has to sign in again afterwards.</div>
          <table className="t"><tbody>
            <tr><td>From workspace</td><td><b>{pv.workspace}</b> ({pv.slug}){pv.same_workspace ? '' : ' · a different workspace'}</td></tr>
            <tr><td>Made on</td><td>{when(pv.made_at)} with Agentify ERP {pv.app_version}</td></tr>
            <tr><td>Records</td><td>{num(pv.records)} in {num(pv.tables)} lists</td></tr>
            {Object.entries(pv.key_counts || {}).map(([k, v]) => <tr key={k}><td className="muted">{LABELS[k] || k}</td><td>{num(v)}</td></tr>)}
            <tr><td>Files</td><td>{num(pv.files)} ({size(pv.file_bytes)}){pv.missing_files ? ` · ${pv.missing_files} could not be read when the backup was made` : ''}</td></tr>
            <tr><td>Seal</td><td>{pv.sealed ? <StatusBadge label="Made by Agentify, not changed" tone="green" /> : <StatusBadge label="Changed or not made here" tone="red" />}</td></tr>
          </tbody></table>
          {pv.problem_count > 0 && <div className="alert err">Some files inside are damaged or missing ({pv.problem_count}), so this file cannot be restored.</div>}
          {!pv.sealed && !isConsole && <div className="alert err">This file was changed after it was made, or was not made by Agentify ERP, so it cannot be restored here. Contact Agentify support.</div>}
          {!pv.sealed && isConsole && <label className="row" style={{ gap: 8 }}><input type="checkbox" style={{ width: 'auto' }} checked={form.allow_unsealed} onChange={(e) => setForm({ ...form, allow_unsealed: e.target.checked })} /> I checked this file and want to restore it anyway</label>}
          {credFields}
          <Field label={`Type ${slug} to confirm`} required><TextInput value={form.confirm_slug} onChange={(v) => setForm({ ...form, confirm_slug: v.trim().toLowerCase() })} /></Field>
        </Modal>
      )}
    </div>
  );
}
