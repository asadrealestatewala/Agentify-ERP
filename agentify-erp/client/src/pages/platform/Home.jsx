// The console Today page: a single to-do list (alerts plus anything waiting in a module), this month's figures, a module table and the latest audit entries.
// The detailed charts live on Reports > Platform report.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Icon from '../../components/Icon.jsx';
import { ErrorBox } from '../../components/ui.jsx';
import { api } from '../../api.js';
import { A, PageTitle, useCan } from './AdminShell.jsx';
import { fmtWhen } from './dates.js';

const n0 = (v) => Number(v || 0).toLocaleString();
const plural = (n, one, many = `${one}s`) => `${n0(n)} ${n === 1 ? one : many}`;
// audit actions are stored as slugs such as "payment-approved"; show them as words
const words = (a) => String(a || '').replace(/[-_]+/g, ' ').replace(/^./, (c) => c.toUpperCase());

function Fig({ label, value, to }) {
  return <div className="ph-fig"><dt>{label}</dt><dd>{to ? <Link to={to}>{value}</Link> : <span className="muted">{value}</span>}</dd></div>;
}

function Skeleton() {
  return (
    <div aria-busy="true" aria-label="Loading">
      <div className="ph-top"><div className="pa-skel" style={{ height: 260 }} /><div className="pa-skel" style={{ height: 260 }} /></div>
      <div className="pa-skel" style={{ height: 220 }} />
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
    m.billing && { waiting: !!m.billing.pending, icon: 'wallet', tone: 'teal', title: 'Billing', to: m.billing.pending ? '/platform/payments' : '/platform/transactions',
      line: m.billing.pending ? `${plural(m.billing.pending, 'payment')} waiting for you to confirm` : 'No payments waiting for approval' },
    m.support && { waiting: !!m.support.unanswered, icon: 'chat', tone: 'blue', title: 'Support', to: '/platform/support',
      line: m.support.open ? `${plural(m.support.open, 'open ticket')}${m.support.unanswered ? `, ${n0(m.support.unanswered)} not answered yet` : ''}` : 'No open tickets' },
    m.leads && { waiting: !!m.leads.new_requests, icon: 'user', tone: 'amber', title: 'Demo requests', to: '/platform/demo-requests',
      line: m.leads.new_requests ? `${plural(m.leads.new_requests, 'new request')} to contact` : 'Nothing new to follow up' },
    m.ai && { icon: 'bolt', tone: 'violet', title: 'AI', to: '/platform/ai-usage',
      line: m.ai.switched_off ? 'Switched off for every workspace' : `On · used ${plural(m.ai.calls_today, 'time')} today` },
    m.health && { waiting: !!m.health.problems, icon: 'shield', tone: m.health.problems ? 'red' : 'green', title: 'System health', to: '/platform/health',
      line: m.health.problems ? `${plural(m.health.problems, 'check')} ${m.health.problems === 1 ? 'needs' : 'need'} a look` : `All ${n0(m.health.checks)} checks look fine` },
    { icon: 'globe', tone: 'teal', title: 'Website & content', to: '/platform/website/visual', line: 'Landing page, blog, free websites and posts', perm: 'content.manage' },
  ].filter((x) => x && (!x.perm || can(x.perm)));
  // one "to do" list: open alerts first, then each module that has something waiting
  const todo = d ? [
    ...d.attention.map((n) => ({ key: `a${n.id}`, sev: n.severity, title: n.title, body: n.body, to: n.link })),
    ...modules.filter((x) => x.waiting).map((x) => ({ key: x.title, sev: 'info', title: x.title, body: x.line, to: x.to })),
  ] : [];
  return (
    <>
      <PageTitle title="Today" sub="Your to-do list first, then this month's numbers and recent console activity.">
        {can('dashboard.view') && <Link className="btn sm" to="/platform/report">Open platform report <Icon name="chevR" size={14} /></Link>}
      </PageTitle>
      <ErrorBox error={err} />
      {!d ? (!err && <Skeleton />) : (
        <>
          <div className="ph-top">
            <section className="card ph-todo">
              <div className="card-h"><h3>To do {todo.length > 0 && <span className="ph-count">{n0(todo.length)}</span>}</h3><div className="row"><Link to="/platform/notifications">Alerts</Link></div></div>
              <div className="card-b flush">
                {!todo.length ? <p className="pa-empty-line">Nothing to do right now. Payments to confirm, unanswered tickets, new demo requests and system problems are listed here as they come in.</p> : (
                  <ol className="ph-todo-list">
                    {todo.map((t) => (
                      <li key={t.key}>
                        <span className={`pa-sev ${t.sev}`} aria-label={t.sev} />
                        <span className="pa-list-text"><b>{t.title}</b>{t.body && <small>{t.body}</small>}</span>
                        {t.to && <Link to={t.to} className="btn sm">Open</Link>}
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            </section>
            <section className="card ph-month">
              <div className="card-h"><h3>This month</h3></div>
              <dl className="ph-figs">
                <Fig label="Workspaces" value={n0(k.total?.value)} to="/platform/workspaces" />
                <Fig label="Paying" value={n0(k.paying?.value)} to="/platform/workspaces?status=paying" />
                <Fig label="On a free trial" value={n0(k.trials?.value)} to="/platform/workspaces?status=trial" />
                <Fig label="Money in (after refunds)" value={k.received ? `${k.currency ? `${k.currency} ` : ''}${n0(k.received.value)}` : 'hidden for your role'} to={k.received ? (k.received.link || '/platform/transactions') : null} />
                <Fig label="Open alerts" value={n0(k.attention?.value)} to="/platform/notifications" />
              </dl>
            </section>
          </div>
          <section className="card">
            <div className="card-h"><h3>Modules</h3></div>
            <div className="card-b flush">
              <table className="t ph-mods"><tbody>
                {modules.map((x) => (
                  <tr key={x.title}><td className="nowrap"><Icon name={x.icon} size={16} /> <b>{x.title}</b></td><td className="muted">{x.line}</td><td className="right"><Link to={x.to}>Open {x.title} →</Link></td></tr>
                ))}
              </tbody></table>
            </div>
          </section>
          <section className="card">
            <div className="card-h"><h3>Latest console actions</h3>{d.activity && <div className="row"><Link to="/platform/audit">Full audit log</Link></div>}</div>
            <div className="card-b flush">
              {!d.activity ? <p className="pa-empty-line">Only roles that can read the audit log see this list.</p>
                : !d.activity.length ? <p className="pa-empty-line">No one has made a change in the console yet.</p> : (
                  <table className="t"><thead><tr><th>When</th><th>Who</th><th>What</th></tr></thead><tbody>
                    {d.activity.map((a) => <tr key={a.id}><td className="nowrap muted">{fmtWhen(a.created_at)}</td><td>{a.admin || 'System'}</td><td>{words(a.action)}</td></tr>)}
                  </tbody></table>
                )}
            </div>
          </section>
        </>
      )}
    </>
  );
}
