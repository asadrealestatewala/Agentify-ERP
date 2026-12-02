// Super Admin console: Billing mail. The billing@ sender (send-only, no inbox) and the receipts sent for payments.
import { useCallback, useEffect, useState } from 'react';
import { FoldCard } from './Fold.jsx';
import { Card, Empty, ErrorBox, Loading, StatusBadge } from '../../components/ui.jsx';
import { api } from '../../api.js';
import { useToast } from '../../context.jsx';
import { A, useCan } from './AdminShell.jsx';
import { fmtWhen } from './dates.js';

const TONE = { sent: ['green', 'Sent'], failed: ['red', 'Not sent'], pending: ['amber', 'Sending'] };

export default function BillingMailPage() {
  const can = useCan();
  const toast = useToast();
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');
  const load = useCallback(() => api.get(`${A}/billing-mail`).then(setD).catch((e) => setErr(e.message)), []);
  useEffect(() => { load(); }, [load]);
  if (err) return <ErrorBox>{err}</ErrorBox>;
  if (!d) return <Loading />;
  const resend = async (id) => { setBusy(`r${id}`); try { const r = await api.post(`${A}/billing-mail/receipts/${id}/resend`); toast(r.sent ? 'Receipt sent' : 'Receipt could not be sent', r.sent ? 'ok' : 'err'); load(); } catch (e) { toast(e.message, 'err'); } finally { setBusy(''); } };
  return (
    <>
      <FoldCard id="BillingMail-Billing sender and inbox" title="Billing sender" summary="Where billing emails come from" defaultOpen  actions={<StatusBadge tone="grey" label="Send-only" />}>
        <p style={{ marginTop: 0 }}>Payment receipts, invoices and billing notices are sent as <span className="mono">{d.from}</span>.</p>
        <p className="muted" style={{ marginBottom: 0 }}><span className="mono">{d.address}</span> is send-only and does not accept mail. Every billing email tells customers to open Help & Support in their workspace for billing questions, so those questions arrive in the Support desk.</p>
      </FoldCard>
      <FoldCard id="BillingMail-Payment receipts" title="Payment receipts" summary="What receipts say and who gets them" defaultOpen >
        {!d.receipts.length ? <Empty>No receipts yet. One is sent for each payment you approve or record, and for each paid card invoice.</Empty> : (
          <div className="table-wrap"><table className="t">
            <thead><tr><th>When</th><th>Workspace</th><th>Amount</th><th>Reference</th><th>Sent to</th><th>Status</th><th /></tr></thead>
            <tbody>{d.receipts.map((r) => {
              const [tone, label] = TONE[r.status] || ['grey', r.status];
              return <tr key={r.id}>
                <td>{fmtWhen(r.created_at)}</td>
                <td>{r.tenant_name || '—'}</td>
                <td>{r.currency} {Number(r.amount).toLocaleString()}</td>
                <td className="mono">{r.reference}</td>
                <td>{r.to_addr || '—'}</td>
                <td><StatusBadge tone={tone} label={label} />{r.error && <div className="muted" style={{ fontSize: 12 }}>{r.error}</div>}</td>
                <td>{can('billing.manage') && <button className="btn sm" disabled={busy === `r${r.id}`} onClick={() => resend(r.id)}>{r.status === 'sent' ? 'Send again' : 'Retry'}</button>}</td>
              </tr>;
            })}</tbody>
          </table></div>
        )}
      </FoldCard>
    </>
  );
}
