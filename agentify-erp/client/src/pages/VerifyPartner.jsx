// Public page opened by the QR code on a partner certificate or badge (no sign-in). It says whether the certificate is genuine and
// still in force, and shows only the certified company name, number and start date.
import PartnerTierChip from '../components/PartnerTierChip.jsx';
import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../api.js';

const S = {
  page: { minHeight: '100vh', background: '#f4f5f7', color: '#111827', padding: '32px 16px', fontFamily: 'Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif' },
  card: { maxWidth: 560, margin: '0 auto', background: '#fff', border: '1px solid #e5e7eb', borderRadius: 12, overflow: 'hidden' },
  head: { display: 'flex', alignItems: 'center', gap: 12, padding: '18px 20px', borderBottom: '1px solid #e5e7eb' },
  row: { display: 'grid', gridTemplateColumns: '130px 1fr', gap: 12, padding: '9px 0', borderBottom: '1px solid #f0f1f3', fontSize: 14 },
};
const TONES = { valid: { bg: '#ecfdf3', border: '#abefc6', fg: '#067647' }, lapsed: { bg: '#fffaeb', border: '#fedf89', fg: '#b54708' }, bad: { bg: '#fef3f2', border: '#fecdca', fg: '#b42318' } };

function Lookup() {
  const nav = useNavigate(); const [v, setV] = useState('');
  return (
    <form onSubmit={(e) => { e.preventDefault(); const c = v.replace(/[^A-Za-z0-9]/g, ''); if (c) nav(`/verify/partner/${c}`); }} style={{ marginTop: 16 }}>
      <label htmlFor="pcode" style={{ fontSize: 13, color: '#6b7280' }}>Have a verification code? Enter it here</label>
      <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
        <input id="pcode" value={v} onChange={(e) => setV(e.target.value)} maxLength={12} autoComplete="off" style={{ flex: 1, padding: '8px 10px', border: '1px solid #d1d5db', borderRadius: 8, fontSize: 15, textTransform: 'uppercase' }} />
        <button type="submit" style={{ background: '#0e7c6b', color: '#fff', border: 0, borderRadius: 8, padding: '8px 14px', fontWeight: 600, cursor: 'pointer' }}>Check</button>
      </div>
    </form>
  );
}

export default function VerifyPartner() {
  const { code } = useParams();
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    document.title = 'Verify Agentify partner';
    const m = document.createElement('meta'); m.name = 'robots'; m.content = 'noindex'; document.head.appendChild(m);
    setData(null); setErr('');
    if (!code) return () => m.remove();
    api.get(`/api/verify/partner/${encodeURIComponent(code)}`).then(setData).catch((e) => setErr(e.message || 'This certificate could not be checked.'));
    return () => m.remove();
  }, [code]);
  const tone = data ? (data.valid ? TONES.valid : data.state === 'lapsed' ? TONES.lapsed : TONES.bad) : TONES.bad;
  const rows = data ? [['Member', data.name], ['Partner tier', data.tier?.label], ['Location', data.location], ['Certificate no.', data.cert_no], ['Member since', data.since]].filter(([, v]) => v) : [];
  return (
    <div style={S.page}>
      <main style={S.card}>
        <div style={S.head}>
          <svg width="36" height="36" viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="7" fill="#0e7c6b" /><path d="M7 24V13l9-6 9 6v11h-6v-7h-6v7z" fill="#fff" /></svg>
          <div><div style={{ fontWeight: 700, fontSize: 17, color: '#0e7c6b' }}>Agentify ERP</div><div style={{ fontSize: 12.5, color: '#6b7280' }}>Registered partner verification</div></div>
        </div>
        <div style={{ padding: 20 }}>
          {code && !data && !err && <div style={{ color: '#6b7280' }}>Checking the certificate…</div>}
          {err && (
            <div role="alert" style={{ background: TONES.bad.bg, border: `1px solid ${TONES.bad.border}`, color: TONES.bad.fg, borderRadius: 10, padding: '14px 16px' }}>
              <div style={{ fontWeight: 700 }}>No matching certificate</div>
              <div style={{ fontSize: 13.5, marginTop: 3 }}>{err} Do not rely on a certificate or badge you cannot verify here.</div>
            </div>
          )}
          {data && (
            <>
              <div role="status" style={{ background: tone.bg, border: `1px solid ${tone.border}`, color: tone.fg, borderRadius: 10, padding: '14px 16px' }}>
                <div style={{ fontWeight: 700, fontSize: 16 }}>{data.valid ? 'Genuine Agentify Partner Network member' : data.state === 'lapsed' ? 'Certificate not currently in force' : 'Certificate no longer valid'}</div>
                <div style={{ fontSize: 13.5, marginTop: 3 }}>{data.valid ? `${data.name} holds an active Agentify ERP subscription and a valid certificate.` : data.reason}</div>
              </div>
              {data.tier && <div style={{ marginTop: 14 }}><PartnerTierChip tier={data.tier} /></div>}
              <h1 style={{ fontSize: 15, margin: '20px 0 4px' }}>Certificate details</h1>
              {rows.map(([k, v]) => <div key={k} style={S.row}><span style={{ color: '#6b7280' }}>{k}</span><b style={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{v}</b></div>)}
              <p style={{ fontSize: 12.5, color: '#6b7280', margin: '14px 0 0' }}>This certificate recognises membership of the Agentify Partner Network, a commercial programme of Agentify ERP. It is not a government licence, regulatory registration or professional accreditation.</p>
            </>
          )}
          <Lookup />
        </div>
      </main>
      <div style={{ maxWidth: 560, margin: '14px auto 0', textAlign: 'center', fontSize: 12, color: '#6b7280' }}>{data ? `Checked ${new Date().toLocaleString()} · ` : ''}<a href="/" style={{ color: '#0e7c6b', fontWeight: 600, textDecoration: 'none' }}>agentifyerp.co</a></div>
    </div>
  );
}
