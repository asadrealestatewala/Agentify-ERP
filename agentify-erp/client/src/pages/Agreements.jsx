import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Card, Empty, Loading, PageHead, Select } from '../components/ui.jsx';
import Icon from '../components/Icon.jsx';
import { useAuth, useFetch } from '../context.jsx';
import { date, dealWords, getRegion } from '../format.js';

/*
 * Agreements (v1.182): one page in the menu that lists every tenancy agreement and agreement to sell this person may see.
 * Agreements are still prepared from the lease (Agreement tab) or the Token & Bayana deal; this page finds them and starts new ones.
 * Server: GET /api/agreements/all (services/agreements.js listAllAgreements).
 */
const STATUS = { draft: ['amber', 'Draft, not signed'], signed: ['green', 'Signed'], cancelled: ['red', 'Cancelled'] };
const KIND = { rent: 'Tenancy agreement', sale: 'Agreement to sell' };

export default function Agreements() {
  const { can } = useAuth();
  const nav = useNavigate();
  const [kind, setKind] = useState('');
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const { data, error } = useFetch(`/api/agreements/all?kind=${kind}&status=${status}&q=${encodeURIComponent(q)}`, undefined, [kind, status, q]);
  const kinds = data?.kinds || [];
  const open = (a) => nav(a.kind === 'rent' ? `/rentals/leases/${a.record_id}?tab=agreement` : `/sales/deals/${a.record_id}#agreement`);
  const canRent = kinds.includes('rent') && can('payments', 'edit');
  const canSale = kinds.includes('sale') && (can('crm', 'edit') || can('payments', 'create'));
  if (!can('payments', 'view') && !can('sales', 'view')) return <Empty title="No access to agreements" hint="Agreements follow Rentals (tenancy) and Sales (agreements to sell) permissions. Ask your admin." />;
  return (
    <div>
      <PageHead title="Agreements" sub={dealWords(`Tenancy agreements and agreements to sell, prepared from a lease or a token & bayana deal, printed in English${getRegion().isPK ? ' or Urdu' : ''}, then signed`)}>
        {canRent && <Link className="btn" to="/rentals/leases"><Icon name="plus" size={14} />Tenancy agreement</Link>}
        {canSale && <Link className="btn primary" to="/sales/deals"><Icon name="plus" size={14} />Agreement to sell</Link>}
      </PageHead>
      {(canRent || canSale) && (
        <div className="alert" style={{ marginBottom: 12 }}>
          <Icon name="help" size={14} /> To prepare a new agreement, open the {canRent ? <>lease (Rentals &gt; Leases &amp; Tenants) and choose the <b>Agreement</b> tab</> : null}{canRent && canSale ? ', or the ' : ''}{canSale ? <>deal ({getRegion().localize('Customers')} &gt; {dealWords('Token & Bayana')}) and scroll to <b>Agreement to sell</b></> : null}. The parties, rent or price are filled in for you.
        </div>
      )}
      <Card flush>
        <div className="toolbar">
          <input className="input" style={{ maxWidth: 280 }} placeholder="Search number, party, property, e-stamp…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search agreements" />
          {kinds.length > 1 && <div style={{ width: 190 }}><Select value={kind} onChange={setKind} placeholder="Rent and sale" options={kinds.map((k) => ({ value: k, label: KIND[k] }))} /></div>}
          <div style={{ width: 170 }}><Select value={status} onChange={setStatus} placeholder="Any status" options={Object.entries(STATUS).map(([value, [, label]]) => ({ value, label }))} /></div>
        </div>
        {error && <div className="alert err">{error}</div>}
        {!data ? <Loading /> : !data.rows.length ? (
          <Empty title={q || status || kind ? 'No agreements match' : 'No agreements yet'} hint={getRegion().isPK ? 'Open a lease or a token & bayana deal to prepare the first one, or file an agreement you already signed on e-stamp paper.' : dealWords('Open a lease or a token & bayana deal to prepare the first one, or file an agreement you already signed.')} />
        ) : (
          <div className="table-wrap"><table className="t"><thead><tr><th>Number</th><th>Type</th><th>Property</th><th>Owner / seller</th><th>Tenant / buyer</th><th>Date</th><th>Status</th></tr></thead>
            <tbody>{data.rows.map((a) => (
              <tr key={a.id} className="click" onClick={() => open(a)} tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter') open(a); }}>
                <td className="mono">{a.agreement_no}<div className="muted" style={{ fontSize: 12 }}>{a.record_no}</div></td>
                <td>{KIND[a.kind]}{a.external && <div className="muted" style={{ fontSize: 12 }}>Filed, made outside</div>}</td>
                <td>{a.property || <span className="muted">not set</span>}</td>
                <td>{a.first_party || <span className="muted">not set</span>}</td>
                <td>{a.second_party || <span className="muted">not set</span>}</td>
                <td>{date(a.agreement_date)}</td>
                <td><span className={`pill ${STATUS[a.status]?.[0] || ''}`}>{STATUS[a.status]?.[1] || a.status}</span>
                  {a.estamp_days !== null && a.estamp_days <= 3 && <div><span className={`pill ${a.estamp_days < 0 ? 'red' : 'amber'}`}>{a.estamp_days < 0 ? 'E-stamp lapsed' : 'E-stamp lapses soon'}</span></div>}</td>
              </tr>
            ))}</tbody></table></div>
        )}
      </Card>
    </div>
  );
}
