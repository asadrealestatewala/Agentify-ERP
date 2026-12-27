import { useEffect, useRef, useState } from 'react';
import { Card, CurrencyInput, Empty, Field, Loading, Modal } from './ui.jsx';
import Icon from './Icon.jsx';
import { api, download } from '../api.js';
import { useFetch, useToast } from '../context.jsx';
import { date, money, getRegion } from '../format.js';

/*
 * Written agreements (v1.178): a tenancy agreement for a lease (kind "rent") or an agreement to sell for a deal (kind "sale").
 * Prepared from the records, corrected on the form, printed as PDF (English / Urdu), then the signed scan is uploaded.
 * Server: services/agreements.js
 */

const STATUS = { draft: ['amber', 'Draft, not signed'], signed: ['green', 'Signed'], cancelled: ['red', 'Cancelled'] };
const blankParty = { name: '', relation: '', cnic: '', address: '' };

function stampPill(a) {
  if (a.status !== 'draft' || a.estamp_days === null || a.estamp_days === undefined) return null;
  if (a.estamp_days < 0) return <span className="pill red">E-stamp lapsed</span>;
  if (a.estamp_days <= 3) return <span className="pill amber">E-stamp lapses {a.estamp_days ? `in ${a.estamp_days} day${a.estamp_days === 1 ? '' : 's'}` : 'today'}</span>;
  return null;
}

function Party({ label, p, set, idLabel }) {
  const v = p || blankParty;
  const ch = (k) => (e) => set({ ...v, [k]: e.target.value });
  return (
    <Field label={label} className="full"><div className="form-grid">
      <Field label="Name"><input className="input" value={v.name} onChange={ch('name')} /></Field>
      <Field label="S/O, D/O or W/O" hint="For example S/O Muhammad Bashir"><input className="input" value={v.relation} onChange={ch('relation')} /></Field>
      <Field label={`${idLabel} number`}><input className="input" value={v.cnic} onChange={ch('cnic')} placeholder={idLabel === 'CNIC' ? '12345-1234567-1' : ''} /></Field>
      <Field label="Address"><input className="input" value={v.address} onChange={ch('address')} /></Field>
    </div></Field>
  );
}

function AgreementForm({ kind, recordId, start, editing, urdu, assurances, onClose, onSaved }) {
  const toast = useToast();
  const R = getRegion();
  const idLabel = R.idLabel || 'CNIC';
  const pk = R.isPK !== false;
  const [f, setF] = useState(() => ({ ...start, agreement_date: start.agreement_date || editing?.agreement_date }));
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e?.target ? (e.target.type === 'checkbox' ? e.target.checked : e.target.value) : e }));
  const setE = (k) => (e) => setF((x) => ({ ...x, estamp: { ...(x.estamp || {}), [k]: e.target.value } }));
  const setW = (i) => (p) => setF((x) => ({ ...x, witnesses: (x.witnesses || []).map((w, j) => (j === i ? p : w)) }));
  const save = async () => {
    setBusy(true);
    try {
      const body = { ...f, [kind === 'rent' ? 'lease_id' : 'deal_id']: recordId };
      const a = editing ? await api.put(`/api/agreements/${editing.id}`, body) : await api.post('/api/agreements', body);
      toast(editing ? 'Agreement saved' : `${a.agreement_no} prepared. Download it, print, sign, then upload the signed copy.`, 'ok');
      onSaved(a);
    } catch (e) { toast(e.message, 'err'); } finally { setBusy(false); }
  };
  const e = f.estamp || {};
  const ws = f.witnesses?.length ? f.witnesses : [blankParty, blankParty];
  const ass = new Set(f.assurances || []);
  return (
    <Modal title={editing ? `Edit ${editing.agreement_no}` : kind === 'rent' ? 'Prepare tenancy agreement' : 'Prepare agreement to sell'} size="lg" onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Close</button><button className="btn primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : editing ? 'Save agreement' : 'Prepare agreement'}</button></>}>
      <p className="muted" style={{ marginTop: 0 }}>Everything is filled from the {kind === 'rent' ? 'lease' : 'deal'}. Correct any wording here; the agreement keeps its own copy, so later edits to the records do not change it.</p>
      <div className="form-grid">
        <Field label="Agreement date"><input className="input" type="date" value={f.agreement_date || ''} onChange={set('agreement_date')} /></Field>
        <Field label="Signed at (city)"><input className="input" value={f.place || ''} onChange={set('place')} placeholder="Islamabad" /></Field>
        <Field label="Language">
          <select className="input" value={f.lang || 'en'} onChange={set('lang')}>
            <option value="en">English</option>{urdu && <><option value="ur">Urdu</option><option value="both">English and Urdu</option></>}
          </select></Field>
        <Field label="Print on" hint={f.layout === 'estamp' ? 'The top of page 1 is left blank for the e-stamp' : undefined}>
          <select className="input" value={f.layout || 'letterhead'} onChange={set('layout')}><option value="letterhead">Our letterhead</option><option value="estamp">{pk ? 'E-stamp paper' : 'Stamp paper'}</option></select></Field>

        {kind === 'rent' ? <>
          <Party label="Owner (landlord)" p={f.owner} set={set('owner')} idLabel={idLabel} />
          <Party label="Tenant" p={f.tenant} set={set('tenant')} idLabel={idLabel} />
          <Field label="Rented property" className="full"><input className="input" value={f.property || ''} onChange={set('property')} /></Field>
          <Field label="Rent"><CurrencyInput value={f.rent} onChange={set('rent')} /></Field>
          <Field label="Rent is paid between day" hint="For example 1 to 5 of each month"><div className="row" style={{ gap: 6 }}>
            <input className="input" type="number" min="1" max="28" style={{ maxWidth: 80 }} aria-label="From day" value={f.due_from ?? 1} onChange={set('due_from')} />
            <span className="muted">and</span>
            <input className="input" type="number" min="1" max="31" style={{ maxWidth: 80 }} aria-label="To day" value={f.due_to ?? 5} onChange={set('due_to')} /></div></Field>
          <Field label="From"><input className="input" type="date" value={f.start_date || ''} onChange={set('start_date')} /></Field>
          <Field label="To"><input className="input" type="date" value={f.end_date || ''} onChange={set('end_date')} /></Field>
          <Field label="Yearly increase on renewal (%)"><input className="input" type="number" min="0" max="100" step="0.5" value={f.raise_percent ?? 0} onChange={set('raise_percent')} /></Field>
          <Field label="Security deposit"><CurrencyInput value={f.deposit} onChange={set('deposit')} /></Field>
          <Field label="Security held by"><select className="input" value={f.deposit_holder || 'owner'} onChange={set('deposit_holder')}><option value="owner">The owner</option><option value="agency">Us (the agency)</option></select></Field>
          <Field label="Notice either side (months)"><input className="input" type="number" min="0" max="24" value={f.notice_months ?? 2} onChange={set('notice_months')} /></Field>
          <Field label="Our service charge on renewal (days of rent)" hint="0 leaves the clause out"><input className="input" type="number" min="0" max="90" value={f.service_days ?? 0} onChange={set('service_days')} /></Field>
          {pk && <Field label=" "><label className="row" style={{ gap: 8 }}><input type="checkbox" checked={!!f.police_clause} onChange={set('police_clause')} />Tenant must register with the police</label></Field>}
        </> : <>
          <Party label="Seller (first party)" p={f.seller} set={set('seller')} idLabel={idLabel} />
          <Party label="Buyer (second party)" p={f.buyer} set={set('buyer')} idLabel={idLabel} />
          <Field label="Property" className="full" hint="Plot, street, sector, city and size"><input className="input" value={f.property || ''} onChange={set('property')} /></Field>
          <Field label="Seller's title document" className="full" hint={pk ? 'For example: Letter No. CDA/EM/1336 dated 06-10-2021' : undefined}><input className="input" value={f.title_reference || ''} onChange={set('title_reference')} /></Field>
          <Field label="Sale price"><CurrencyInput value={f.price} onChange={set('price')} /></Field>
          <Field label={pk ? 'Earnest money (bayana)' : 'Earnest money'} hint={`Balance: ${money(Math.max(0, Number(f.price || 0) - Number(f.earnest || 0)))}`}><CurrencyInput value={f.earnest} onChange={set('earnest')} /></Field>
          <Field label="Earnest paid" className="full" hint="Printed after the amount"><input className="input" value={f.earnest_method || ''} onChange={set('earnest_method')} placeholder="by Online Bank Transfer in the account of …" /></Field>
          <Field label="Balance and transfer before"><input className="input" type="date" value={f.balance_due_date || ''} onChange={set('balance_due_date')} /></Field>
          <Field label="If the buyer backs out"><select className="input" value={f.buyer_default || 'forfeit'} onChange={set('buyer_default')}><option value="forfeit">Earnest money is forfeited</option><option value="refund">Earnest money is refunded</option></select></Field>
          <Field label="If the seller refuses, they pay" hint={`${money(Math.round(Number(f.earnest || 0) * Number(f.seller_default_multiple || 2)))}`}><select className="input" value={f.seller_default_multiple || 2} onChange={(ev) => setF((x) => ({ ...x, seller_default_multiple: Number(ev.target.value) }))}>
            {[1, 1.5, 2, 3].map((m) => <option key={m} value={m}>{m === 2 ? 'Double the earnest money' : `${m} times the earnest money`}</option>)}</select></Field>
          <Field label="Transfer fee and taxes paid by"><select className="input" value={f.costs_by || 'buyer'} onChange={set('costs_by')}><option value="buyer">The buyer</option><option value="seller">The seller</option><option value="shared">Both, equally</option></select></Field>
          <Field label="Seller's assurances printed" className="full"><div className="stack" style={{ gap: 4 }}>
            {(assurances || []).map((a, i) => <label key={a.key} className="row" style={{ gap: 8, alignItems: 'flex-start' }}>
              <input type="checkbox" checked={ass.has(a.key)} onChange={(ev) => setF((x) => { const s = new Set(x.assurances || []); if (ev.target.checked) s.add(a.key); else s.delete(a.key); return { ...x, assurances: (assurances || []).map((y) => y.key).filter((k) => s.has(k)) }; })} />
              <span style={{ fontSize: 13 }}>{'abcdefghij'[i]}) {a.en}</span></label>)}
          </div></Field>
        </>}

        <Field label={pk ? 'E-stamp' : 'Stamp duty / registration'} className="full"><div className="form-grid">
          <Field label={pk ? 'E-stamp number' : 'Reference'}><input className="input" value={e.no || ''} onChange={setE('no')} placeholder={pk ? 'ICT-…' : ''} /></Field>
          {pk && <Field label="PSID"><input className="input" value={e.psid || ''} onChange={setE('psid')} /></Field>}
          <Field label="Stamp value"><input className="input" type="number" min="0" value={e.amount ?? ''} onChange={setE('amount')} /></Field>
          <Field label="Issue date"><input className="input" type="date" value={e.issue_date || ''} onChange={setE('issue_date')} /></Field>
          <Field label="Valid until" hint="You are reminded before it lapses, until the agreement is signed"><input className="input" type="date" value={e.valid_until || ''} onChange={setE('valid_until')} /></Field>
        </div></Field>
        {ws.map((w, i) => <Party key={i} label={`Witness ${i + 1}`} p={w} set={setW(i)} idLabel={idLabel} />)}
        <Field label="Extra clauses" className="full" hint="One clause per line, added after the standard ones"><textarea className="textarea" rows={3} value={f.extra_clauses || ''} onChange={set('extra_clauses')} /></Field>
        <Field label="Agency name printed" hint="Leave blank to print without the agency"><input className="input" value={f.agency_name || ''} onChange={set('agency_name')} /></Field>
        <Field label="Dealing agent"><input className="input" value={f.agent_name || ''} onChange={set('agent_name')} /></Field>
      </div>
    </Modal>
  );
}


/** File an agreement made outside the system (the signed government e-stamp agreement): scan + date + e-stamp details. */
function ExistingForm({ kind, recordId, docCategory, onClose, onSaved }) {
  const toast = useToast();
  const pk = getRegion()?.isPK !== false;
  const [f, setF] = useState({ agreement_date: '', no: '', psid: '', amount: '', issue_date: '', valid_until: '', note: '' });
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const save = async () => {
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('entity_type', kind === 'rent' ? 'lease' : 'deal'); fd.append('entity_id', recordId); fd.append('category', docCategory); fd.append('files', file);
      const up = await api.upload('/api/documents', fd);
      const a = await api.post('/api/agreements/existing', { [kind === 'rent' ? 'lease_id' : 'deal_id']: recordId, document_id: up.ids[0], agreement_date: f.agreement_date || undefined, note: f.note,
        estamp: { no: f.no, psid: f.psid, amount: f.amount, issue_date: f.issue_date, valid_until: f.valid_until } });
      toast(`${a.agreement_no} filed. The scan is in Documents.`, 'ok'); onSaved();
    } catch (e) { toast(e.message, 'err'); } finally { setBusy(false); }
  };
  return (
    <Modal title="File an existing agreement" onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Close</button><button className="btn primary" disabled={busy || !file} onClick={save}>{busy ? 'Saving…' : 'File agreement'}</button></>}>
      <p className="muted" style={{ marginTop: 0 }}>For an agreement already signed on {pk ? 'e-stamp paper' : 'stamp paper'} outside the system. Upload the scan (PDF or photo); it is filed in Documents and shown here as signed.</p>
      <div className="form-grid">
        <Field label="Scan of the signed agreement" required className="full"><input className="input" type="file" accept=".pdf,.jpg,.jpeg,.png" onChange={(e) => setFile(e.target.files?.[0] || null)} /></Field>
        <Field label="Agreement date"><input className="input" type="date" value={f.agreement_date} onChange={set('agreement_date')} /></Field>
        <Field label={pk ? 'E-stamp number' : 'Stamp / registration ref.'}><input className="input" value={f.no} onChange={set('no')} placeholder={pk ? 'ICT-…' : ''} /></Field>
        {pk && <Field label="PSID"><input className="input" value={f.psid} onChange={set('psid')} /></Field>}
        <Field label="Stamp value"><input className="input" type="number" min="0" value={f.amount} onChange={set('amount')} /></Field>
        <Field label="Issue date"><input className="input" type="date" value={f.issue_date} onChange={set('issue_date')} /></Field>
        <Field label="Valid until"><input className="input" type="date" value={f.valid_until} onChange={set('valid_until')} /></Field>
        <Field label="Note" className="full"><input className="input" value={f.note} onChange={set('note')} placeholder="For example: prepared by the deed writer at F-8 courts" /></Field>
      </div>
    </Modal>
  );
}

/** The agreements of one lease or deal. `docCategory` is the Documents category the signed scan is filed under. */
export default function AgreementPanel({ kind, recordId, docCategory, assurances, onChange }) {
  const toast = useToast();
  const q = kind === 'rent' ? { lease_id: recordId } : { deal_id: recordId };
  const { data, loading, reload } = useFetch('/api/agreements', q, [recordId]);
  const [form, setForm] = useState(null);
  const fileRef = useRef(null);
  const [uploadFor, setUploadFor] = useState(null);
  const [existing, setExisting] = useState(false);
  const ready = !!data;
  // opened from the Agreements page (…#agreement): bring the card into view once it has loaded
  useEffect(() => { if (ready && window.location.hash === '#agreement') document.getElementById('agreement')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, [ready]);
  if (loading && !data) return <Loading />;
  if (!data) return null;
  const { rows, draft, urdu, can_edit: canEdit } = data;
  const et = kind === 'rent' ? 'lease' : 'deal';
  const name = kind === 'rent' ? 'tenancy-agreement' : 'agreement-to-sell';
  const pdf = (a, lang) => download(`/api/agreements/${a.id}/pdf`, { lang }, `${name}-${a.agreement_no}${lang === 'both' ? '' : `-${lang}`}.pdf`).catch((e) => toast(e.message, 'err'));
  const upload = async (files) => {
    const a = uploadFor;
    if (!a || !files?.length) return;
    try {
      const fd = new FormData();
      fd.append('entity_type', et); fd.append('entity_id', recordId); fd.append('category', docCategory);
      fd.append('files', files[0]);
      const up = await api.upload('/api/documents', fd);
      await api.post(`/api/agreements/${a.id}/signed`, { document_id: up.ids[0] });
      toast(`${a.agreement_no} signed. The scan is in Documents.`, 'ok'); reload(); onChange?.();
    } catch (e) { toast(e.message, 'err'); } finally { setUploadFor(null); if (fileRef.current) fileRef.current.value = ''; }
  };
  const cancel = async (a) => {
    const reason = window.prompt(`Cancel ${a.agreement_no}? Give a reason:`);
    if (!reason) return;
    try { await api.post(`/api/agreements/${a.id}/cancel`, { reason }); toast('Agreement cancelled', 'ok'); reload(); } catch (e) { toast(e.message, 'err'); }
  };
  const langs = (a) => (urdu ? (a.data.lang === 'both' ? ['both', 'en', 'ur'] : [a.data.lang, ...['en', 'ur'].filter((l) => l !== a.data.lang)]) : ['en']);
  const LANG = { en: 'English', ur: 'Urdu', both: 'English + Urdu' };
  return (
    <Card title={kind === 'rent' ? 'Tenancy agreement' : 'Agreement to sell'} flush
      actions={canEdit ? <><button className="btn sm" onClick={() => setExisting(true)}><Icon name="upload" size={13} />File existing agreement</button><button className="btn primary sm" data-tour={kind === 'rent' ? 'rent-agreement' : 'deal-agreement'} onClick={() => setForm({ start: draft })}><Icon name="file" size={13} />Prepare agreement</button></> : null}>
      <input ref={fileRef} type="file" accept=".pdf,.jpg,.jpeg,.png" style={{ display: 'none' }} onChange={(e) => upload([...e.target.files])} />
      {!rows.length ? <Empty icon="file" title="No agreement yet" hint={`Prepare it from the ${kind === 'rent' ? 'lease' : 'deal'}, print it${urdu ? ' (English, Urdu or both)' : ''}, get it signed and upload the signed copy.`} /> : (
        <div className="table-wrap"><table className="t">
          <thead><tr><th>Agreement</th><th>Date</th><th>{urdu ? 'E-stamp' : 'Stamp ref.'}</th><th>Witnesses</th><th>Status</th><th /></tr></thead>
          <tbody>{rows.map((a) => <tr key={a.id}>
            <td className="mono">{a.agreement_no}{a.data.external && <div className="muted" style={{ fontSize: 12, fontFamily: 'inherit' }}>Made outside{a.data.note ? `: ${a.data.note}` : ''}</div>}</td><td>{date(a.agreement_date)}</td>
            <td>{a.estamp_no || '—'}{a.estamp_valid_until && <div className="muted" style={{ fontSize: 12 }}>valid until {date(a.estamp_valid_until)}</div>} {stampPill(a)}</td>
            <td>{(a.data.witnesses || []).filter((w) => w.name).map((w) => w.name).join(', ') || <span className="muted">{a.data.external ? 'on the scan' : 'not entered'}</span>}</td>
            <td><span className={`pill ${STATUS[a.status]?.[0]}`}>{STATUS[a.status]?.[1]}</span>{a.status === 'signed' && a.signed_doc_name && <div className="muted" style={{ fontSize: 12 }}>{a.signed_doc_name}</div>}{a.cancel_reason && <div className="muted" style={{ fontSize: 12 }}>{a.cancel_reason}</div>}</td>
            <td style={{ whiteSpace: 'nowrap' }}>
              {a.data.external && a.signed_doc_id && <a className="btn sm" style={{ marginRight: 4 }} href={`/api/documents/${a.signed_doc_id}/file`} target="_blank" rel="noreferrer"><Icon name="file" size={13} />View scan</a>}
              {!a.data.external && a.status !== 'cancelled' && langs(a).map((l) => <button key={l} className="btn sm" style={{ marginRight: 4 }} onClick={() => pdf(a, l)}><Icon name="download" size={13} />{LANG[l]}</button>)}
              {canEdit && a.status === 'draft' && <button className="btn sm" style={{ marginRight: 4 }} onClick={() => setForm({ start: { ...a.data, agreement_date: a.agreement_date }, editing: a })}>Edit</button>}
              {canEdit && a.status === 'draft' && <button className="btn sm primary" style={{ marginRight: 4 }} onClick={() => { setUploadFor(a); fileRef.current?.click(); }}>Upload signed copy</button>}
              {canEdit && a.status !== 'cancelled' && <button className="btn sm ghost danger" onClick={() => cancel(a)}>Cancel</button>}
            </td></tr>)}</tbody>
        </table></div>)}
      {existing && <ExistingForm kind={kind} recordId={recordId} docCategory={docCategory} onClose={() => setExisting(false)} onSaved={() => { setExisting(false); reload(); onChange?.(); }} />}
      {form && <AgreementForm kind={kind} recordId={recordId} start={form.start} editing={form.editing} urdu={urdu} assurances={assurances || draft.assurance_list}
        onClose={() => setForm(null)} onSaved={() => { setForm(null); reload(); }} />}
    </Card>
  );
}
