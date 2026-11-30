// The console Overview: what needs you right now. A few headline numbers, one live line per module, open alerts and recent activity.
// The detailed charts live on Reports > Platform report.
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import Icon from '../../components/Icon.jsx';
import { ErrorBox } from '../../components/ui.jsx';
import { api } from '../../api.js';
import { A, PageTitle, useCan } from './AdminShell.jsx';
import { fmtWhen } from './dates.js';

const n0 = (v) => Number(v || 0).toLocaleString();
const plural = (n, one, many = `${one}s`) => `${n0(n)} ${n === 1 ? one : many}`;
// audit actions are stored as slugs such as "payment-approved"; show them as words
const words = (a) => String(a || '').replace(/[-_]+/g, ' ').replace(/^./, (c) => c.toUpperCase());

function Stat({ label, value, caption, to }) {
  const nav = useNavigate();
  return (
    <button className="pa-kpi pa-stat" onClick={() => to && nav(to)} disabled={!to}>
      <div className="l">{label}</div>
      <div className="v">{value}</div>
      <div className="c">{caption}</div>
    </button>
  );
}

function Skeleton() {
  return (
    <div aria-busy="true" aria-label="Loading">
      <div className="pa-kpis pa-kpis5">{[0, 1, 2, 3, 4].map((i) => <div key={i} className="pa-skel" style={{ height: 96 }} />)}</div>
      <div className="pa-grid2">{[0, 1, 2, 3].map((i) => <div key={i} className="pa-skel" style={{ height: 72 }} />)}</div>
      <div className="pa-grid2"><div className="pa-skel" style={{ height: 260 }} /><div className="pa-skel" style={{ height: 260 }} /></div>
    </div>
  );
}

export default function Home() {
  const can = useCan();
  const [d, setD] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => { api.get(`${A}/home`).then(setD).catch((e) => setErr(e.message)); }, []);
  const k = d?.kpis;
  const m = d?.modules || {};
  const modules = d && [
    m.billing && { icon: 'wallet', tone: 'teal', title: 'Billing', to: m.billing.pending ? '/platform/payments' : '/platform/transactions',
      line: m.billing.pending ? `${plural(m.billing.pending, 'payment')} waiting for you to confirm` : 'No payments waiting for approval' },
    m.support && { icon: 'chat', tone: 'blue', title: 'Support', to: '/platform/support',
      line: m.support.open ? `${plural(m.support.open, 'open ticket')}${m.support.unanswered ? `, ${n0(m.support.unanswered)} not answered yet` : ''}` : 'No open tickets' },
    m.leads && { icon: 'user', tone: 'amber', title: 'Demo requests', to: '/platform/demo-requests',
      line: m.leads.new_requests ? `${plural(m.leads.new_requests, 'new request')} to contact` : 'Nothing new to follow up' },
    m.ai && { icon: 'bolt', tone: 'violet', title: 'AI', to: '/platform/ai-usage',
      line: m.ai.switched_off ? 'Switched off for every workspace' : `On · used ${plural(m.ai.calls_today, 'time')} today` },
    m.health && { icon: 'shield', tone: m.health.problems ? 'red' : 'green', title: 'System health', to: '/platform/health',
      line: m.health.problems ? `${plural(m.health.problems, 'check')} ${m.health.problems === 1 ? 'needs' : 'need'} a look` : `All ${n0(m.health.checks)} checks look fine` },
    { icon: 'globe', tone: 'teal', title: 'Website & content', to: '/platform/website/visual', line: 'Landing page, blog, free websites and posts', perm: 'content.manage' },
  ].filter((x) => x && (!x.perm || can(x.perm)));
  return (
    <>
      <PageTitle title="Overview" sub="What needs you today, and how the platform is doing this month.">
        {can('dashboard.view') && <Link className="btn sm" to="/platform/report">See full report <Icon name="chevR" size={14} /></Link>}
      </PageTitle>
      <ErrorBox error={err} />
      {!d ? (!err && <Skeleton />) : (
        <>
          <div className="pa-kpis pa-kpis5">
            <Stat label="Workspaces" value={n0(k.total?.value)} caption="every company on the platform" to="/platform/workspaces" />
            <Stat label="Paying" value={n0(k.paying?.value)} caption="on a paid plan right now" to="/platform/workspaces?status=paying" />
            <Stat label="Free trials" value={n0(k.trials?.value)} caption="trying Agentify now" to="/platform/workspaces?status=trial" />
            {k.received
              ? <Stat label="Received this month" value={`${k.currency ? `${k.currency} ` : ""}${n0(k.received.value)}`} caption="after refunds, in the main currency" to={k.received.link || '/platform/transactions'} />
              : <Stat label="Received this month" value="—" caption="not included in your role" />}
            <Stat label="Needs attention" value={n0(k.attention?.value)} caption={k.attention?.value ? 'open alerts, listed below' : 'nothing is stuck'} to="/platform/notifications" />
          </div>
          <div className="pa-grid2 pa-modules">
            {modules.map((x) => (
              <Link key={x.title} to={x.to} className="pa-module">
                <span className={`pa-chip ${x.tone}`}><Icon name={x.icon} size={18} /></span>
                <span className="pa-module-text"><b>{x.title}</b><small>{x.line}</small></span>
                <Icon name="chevR" size={16} className="pa-module-go" />
              </Link>
            ))}
          </div>
          <div className="pa-grid2">
            <section className="card">
              <div className="card-h"><h3>Needs attention</h3><div className="row"><Link to="/platform/notifications">All alerts</Link></div></div>
              <div className="card-b flush">
                {!d.attention.length ? <p className="pa-empty-line">Nothing needs your attention. New payments, expiring trials and system problems show up here.</p> : (
                  <ul className="pa-list">
                    {d.attention.map((n) => (
                      <li key={n.id}>
                        <span className={`pa-sev ${n.severity}`} aria-label={n.severity} />
                        <span className="pa-list-text"><b>{n.title}</b>{n.body && <small>{n.body}</small>}</span>
                        {n.link && <Link to={n.link} className="pa-open">Open →</Link>}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>
            <section className="card">
              <div className="card-h"><h3>Recent platform activity</h3>{d.activity && <div className="row"><Link to="/platform/audit">Audit log</Link></div>}</div>
              <div className="card-b flush">
                {!d.activity ? <p className="pa-empty-line">Activity is shown to roles that can read the audit log.</p>
                  : !d.activity.length ? <p className="pa-empty-line">No console activity yet.</p> : (
                    <ul className="pa-list">
                      {d.activity.map((a) => (
                        <li key={a.id}><span className="pa-list-text"><span><b>{a.admin || 'System'}</b> · {words(a.action)}</span></span><small className="pa-when">{fmtWhen(a.created_at)}</small></li>
                      ))}
                    </ul>
                  )}
              </div>
            </section>
          </div>
        </>
      )}
    </>
  );
}
