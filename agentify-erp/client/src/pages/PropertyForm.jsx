import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { DraftNotice, useFormDraft } from '../components/Drafts.jsx';
import Icon from '../components/Icon.jsx';
import { FileUploader, ImageUploader } from '../components/Uploaders.jsx';
import { BackLink, Card, Check, ChipSelect, CurrencyInput, Field, Loading, Select, StatusBadge, Toggle } from '../components/ui.jsx';
import { api, fileUrl, isQueued } from '../api.js';
import { useAuth, useFetch, useLookups, useMeta, useToast } from '../context.jsx';
import { FormModal } from '../components/ResourcePage.jsx';
import { money, getRegion } from '../format.js';
import ListingAiWriter from '../components/ListingAiWriter.jsx';
import NavigateButton from '../components/NavigateButton.jsx';
import { PORTIONS } from '../../../shared/rentPortions.js';
const PropertyMap = lazy(() => import('../components/PropertyMap.jsx'));

const PK_UNITS = ['Marla', 'Kanal', 'Sq Ft', 'Sq Yards', 'Sq Meter'];
const UNIT_LABEL = { sqft: 'Sq Ft', sqm: 'Sq M', acre: 'Acre', hectare: 'Hectare', marla: 'Marla', kanal: 'Kanal' };
/** Area units offered for the workspace's region (Pakistan keeps its original list). */
const regionUnits = () => { const c = getRegion().config; return c.region === 'PK' ? PK_UNITS : (c.area_units || ['sqft']).map((u) => UNIT_LABEL[u] || u); };
const HOUSE_TYPES = ['Ready Homes', 'Houses', 'Apartments'];
const PLOT_TYPES = ['Plots', 'Files'];
const BEDS = ['Studio', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '10+'];
const BATHS = ['1', '2', '3', '4', '5', '6', '6+'];
const DEV_STATUS = ['Developed', 'Under development', 'Undeveloped'];
const KIND_OPTS = [['cover', 'Cover image'], ['gallery', 'Gallery'], ['siteplan', 'Site plan'], ['map', 'Map'], ['dev', 'Development picture'], ['document', 'Document (PDF)']];

function Section({ icon, title, hint, children }) {
  return (
    <div className="pf-section">
      <div className="pf-title"><span className="ic"><Icon name={icon} size={18} /></span><div><h3>{title}</h3><p>{hint}</p></div></div>
      <div className="stack" style={{ gap: 16 }}>{children}</div>
    </div>
  );
}

// built when needed: the region is applied after this module loads
const emptyForm = () => ({ purpose: 'Sell', unit: getRegion().config.region === 'PK' ? 'Marla' : (UNIT_LABEL[getRegion().config.default_area_unit] || regionUnits()[0]), features: {}, amenities: [], videos: [], total_price: '', discount: 0, installment_available: false, ready_possession: false, city: '' });

export default function PropertyForm() {
  const { id } = useParams();
  const editing = !!id;
  const nav = useNavigate();
  const toast = useToast();
  const { can, user } = useAuth();
  const ownOnly = !!user?.own_scope; // Sales Agent style roles: the listing agent is always the person adding it
  const { list, projects, users, agents } = useLookups();
  const { reload: reloadMeta } = useMeta();
  const status = useFetch('/api/billing/status').data;
  const projectRequired = !!status?.project_required; // housing schemes: every unit belongs to a project; agencies may leave it empty
  const [newProject, setNewProject] = useState(false);
  const existing = useFetch(editing ? `/api/properties/${id}` : null);
  const [sp] = useSearchParams();
  const [f, setF] = useState(() => ({ ...emptyForm(), project_id: Number(sp.get('project')) || undefined }));
  const [media, setMedia] = useState([]);
  const [pending, setPending] = useState([]); // files queued before the property exists
  const [pendKind, setPendKind] = useState('cover');
  const [video, setVideo] = useState('');
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [aiMode, setAiMode] = useState(null); // AI writer drawer: 'titles' | 'description' | 'rewrite'
  const [sel, setSel] = useState(null); // last text selection in the title or description fields, for "Rewrite selection"
  const [aiUndo, setAiUndo] = useState(null); // { field, value } before the last AI change
  const [baseline, setBaseline] = useState(null);
  const typedCoords = useRef(false); // true once the person typed (or the record already holds) coordinates: automatic search then never overwrites them
  const geoSeq = useRef(0);
  const [geo, setGeo] = useState({ busy: false, msg: '', kind: '', options: [] });

  useEffect(() => {
    if (existing.data) { const loaded = { ...emptyForm(), ...existing.data, features: existing.data.features || {}, amenities: existing.data.amenities || [], videos: existing.data.videos || [] }; setF(loaded); setBaseline(JSON.stringify(loaded)); setMedia(existing.data.media || []); if (loaded.lat && loaded.lng) typedCoords.current = true; }
  }, [existing.data]);
  // unsaved changes: warn before the tab closes or the person leaves with Cancel
  useEffect(() => { if (!editing) setBaseline(JSON.stringify(f)); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // managers and admins adding a property default to themselves as the listing agent
  useEffect(() => { if (!editing && !ownOnly && user?.id) setF((x) => (x.agent_id ? x : { ...x, agent_id: user.id })); }, [editing, ownOnly, user?.id]);
  const dirty = baseline !== null && JSON.stringify(f) !== baseline;
  useEffect(() => {
    if (!dirty || busy) return undefined;
    const h = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [dirty, busy]);
  const LIMIT = { title: 140, short_desc: 200, description: 20000 };
  const trackSel = (field) => (e) => {
    const { selectionStart: start, selectionEnd: end, value } = e.target;
    setSel(end > start ? { field, start, end, text: value.slice(start, end) } : null);
  };
  /** Apply AI text to the form only. Returns false when the selected text changed since it was sent. */
  const applyAi = (field, value, how) => {
    const cur = String(f[field] ?? '');
    let next = value;
    if (how === 'append') next = cur ? `${cur.trimEnd()}\n\n${value}` : value;
    if (how === 'selection') {
      if (!sel || sel.field !== field || cur.slice(sel.start, sel.end) !== sel.text) { toast('That text has changed since you selected it. Select it again and rewrite.', 'err'); return false; }
      next = cur.slice(0, sel.start) + value + cur.slice(sel.end);
      setSel(null);
    }
    setAiUndo({ field, value: cur });
    set(field, next.slice(0, LIMIT[field]));
    return true;
  };

  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const setCoord = (k, v) => { typedCoords.current = true; setGeo((g) => (g.msg ? { ...g, msg: '', options: [] } : g)); set(k, v); };
  // Looks the typed place up on the map, most specific text first (address, location, area, city). Automatic searches (while typing, after a pause)
  // only fill coordinates the person has not typed; the Find on map button always replaces them.
  const geoParts = [f.address, f.location, f.area_name, f.city].map((x) => String(x ?? '').trim()).filter((x) => x.length >= 2);
  const geoKey = geoParts.join('|');
  const lastGeoKey = useRef('');
  const findOnMap = async (auto) => {
    if (!geoParts.length) { if (!auto) setGeo({ busy: false, msg: 'Type a location or address first.', kind: 'err', options: [] }); return; }
    if (auto && typedCoords.current) return;
    lastGeoKey.current = geoKey;
    const seq = ++geoSeq.current;
    setGeo({ busy: true, msg: '', kind: '', options: [] });
    try {
      const { results, approximate, anchor } = await api.get(`/api/properties/geocode?${geoParts.map((x) => `p=${encodeURIComponent(x)}`).join('&')}`);
      if (seq !== geoSeq.current) return;
      if (auto && typedCoords.current) { setGeo({ busy: false, msg: '', kind: '', options: [] }); return; }
      if (!results.length) { setGeo({ busy: false, msg: 'No place found for that text. Try a nearby landmark or a different spelling, or enter the latitude and longitude by hand.', kind: 'err', options: [] }); return; }
      const top = results[0];
      setF((x) => ({ ...x, lat: top.lat, lng: top.lng }));
      setGeo({ busy: false, kind: approximate ? 'warn' : 'ok', options: results,
        msg: approximate ? `The street was not found, so the pin sits on ${anchor || top.label}. Pick a closer match below or drag the pin to the exact spot.` : `Pinned: ${top.label}. Drag the pin to fine-tune, or pick another match.` });
    } catch (e) {
      if (seq === geoSeq.current) setGeo({ busy: false, msg: e.message || 'The map search is not available right now. Enter the latitude and longitude by hand.', kind: 'err', options: [] });
    }
  };
  useEffect(() => {
    if (!geoKey || typedCoords.current || geoKey === lastGeoKey.current) return undefined;
    const t = setTimeout(() => findOnMap(true), 800);
    return () => clearTimeout(t);
  }, [geoKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const feat = (k, v) => setF((x) => ({ ...x, features: { ...x.features, [k]: v } }));
  const pk = getRegion().config.region === 'PK';
  const forRent = f.purpose === 'Rent';
  const rental = forRent && !['Plots', 'Files'].includes(f.property_type);
  // Pakistan joint-venture plots: the source decides whose plot it is (own or a partner developer's)
  const devList = useFetch(pk && can('developers', 'view') ? '/api/developers' : null);
  const devOne = useFetch(f.inventory_source === 'developer' && f.developer_id ? `/api/developers/${f.developer_id}` : null);
  const groupOf = (label) => getRegion().config.property_types?.find((t) => t.label === label)?.group;
  const isHouse = pk ? HOUSE_TYPES.includes(f.property_type) : ['Houses', 'Apartments'].includes(groupOf(f.property_type));
  const isPlot = pk ? PLOT_TYPES.includes(f.property_type) : groupOf(f.property_type) === 'Land';
  const net = Math.max(0, (Number(f.total_price) || 0) - (Number(f.discount) || 0));
  const ppu = Number(f.area_size) > 0 && Number(f.total_price) ? Math.round(Number(f.total_price) / Number(f.area_size)) : null;
  const imgCount = media.filter((m) => !/\.pdf$/i.test(m.path)).length + pending.length;
  const quality = useMemo(() => ({ amen: Math.min(100, Math.round(((f.amenities?.length || 0) / 5) * 100)), imgs: Math.min(100, Math.round((imgCount / 5) * 100)) }), [f.amenities, imgCount]);
  const hasPin = f.lat !== '' && f.lng !== '' && f.lat != null && f.lng != null && Number.isFinite(Number(f.lat)) && Number.isFinite(Number(f.lng)) && Math.abs(Number(f.lat)) <= 90 && Math.abs(Number(f.lng)) <= 180;
  const locked = editing && existing.data?.status === 'sold';

  const validate = () => {
    const e = {};
    if (!f.title?.trim()) e.title = 'Title is required';
    if (!f.property_type) e.property_type = 'Select a property type';
    if (!f.project_id && projectRequired && f.purpose !== 'Rent') e.project_id = 'Every unit must belong to a project';
    // a property for rent has no sale price; the monthly rent is optional and can be filled later
    if (!f.total_price && f.purpose !== 'Rent') e.total_price = 'Enter the total price';
    if (f.purpose !== 'Rent' && Number(f.discount) > Number(f.total_price)) e.discount = 'Discount cannot exceed the price';
    if (f.lat && Math.abs(f.lat) > 90) e.lat = 'Latitude must be within ±90';
    if (f.lng && Math.abs(f.lng) > 180) e.lng = 'Longitude must be within ±180';
    setErrors(e);
    return !Object.keys(e).length;
  };

  const uploadPending = async (pid) => {
    for (const kind of [...new Set(pending.map((p) => p.kind))]) {
      const fd = new FormData(); fd.append('kind', kind);
      pending.filter((p) => p.kind === kind).forEach((p) => fd.append('files', p.file));
      await api.upload(`/api/properties/${pid}/media`, fd);
    }
  };

  const save = async (after) => {
    if (!validate()) { toast('Please fix the highlighted fields', 'err'); window.scrollTo?.(0, 0); document.getElementById('content')?.scrollTo({ top: 0 }); return; }
    setBusy(true);
    try {
      const body = { ...f, total_price: Number(f.total_price) || 0, discount: forRent ? 0 : Number(f.discount) || 0, area_size: f.area_size === '' ? null : f.area_size };
      delete body.media; delete body.id; delete body.code; delete body.status;
      const saved = editing ? await api.put(`/api/properties/${id}`, body) : await api.post('/api/properties', body);
      if (isQueued(saved)) {
        // offline: the details wait on this device; photos and publishing need the internet, so they are added afterwards
        draft.clear();
        toast(pending.length || after ? 'Saved on this device. It is sent when you are back online; then add the photos and publish it.' : 'Saved on this device — it is sent when you are back online', 'ok');
        nav(editing ? `/properties/${id}` : '/properties');
        return;
      }
      if (pending.length) await uploadPending(saved.id);
      if (after === 'publish') await api.post(`/api/properties/${saved.id}/publish`);
      if (after === 'feature') { await api.post(`/api/properties/${saved.id}/publish`).catch(() => {}); await api.post(`/api/properties/${saved.id}/feature`); }
      draft.clear();
      toast(after === 'publish' ? 'Saved and published to website' : after === 'feature' ? 'Saved and featured' : 'Property saved', 'ok');
      nav(`/properties/${saved.id}`);
    } catch (e) { toast(e.message, 'err'); } finally { setBusy(false); }
  };

  // a new listing is kept as a draft while typed (photos chosen before saving are not kept: they are re-added after)
  const draft = useFormDraft({ id: `property-new${sp.toString() ? `?${sp.toString()}` : ''}`, label: `Property${f.title ? ` · ${String(f.title).slice(0, 30)}` : ''}`, enabled: !editing,
    value: f, apply: (x) => { setF((cur) => ({ ...cur, ...x })); if (x.lat && x.lng) typedCoords.current = true; } });

  if (editing && !existing.data) return existing.error ? <div className="alert err">{existing.error}</div> : <Loading />;
  const err = (k) => errors[k];

  return (
    <div style={{ maxWidth: 1060, margin: '0 auto' }} {...draft.bind}>
      <DraftNotice draft={draft} />
      <BackLink to={editing ? `/properties/${id}` : '/properties'}>{editing ? 'Back to property' : 'Inventory'}</BackLink>
      <div className="page-head"><div className="grow"><h1>{editing ? `Edit ${existing.data.code}` : 'Add property'}</h1><div className="sub-title">{editing ? <StatusBadge status={existing.data.status} /> : 'New listings are saved as drafts until published.'}</div></div></div>
      {locked && <div className="alert warn" style={{ marginBottom: 12 }}>This property is sold — price fields are locked because the sale record holds them.</div>}
      <div className="card">
        {/* a property to rent: show the portion, hide the plot-file fields that only apply to sales */}
        <Section icon="map" title="Location & purpose" hint="Where is the property and what is it for?">
          <Field label="Select purpose"><ChipSelect value={f.purpose} onChange={(v) => set('purpose', v || 'Sell')} options={['Sell', 'Rent']} /></Field>
          <Field label="Property type" required error={err('property_type')}><ChipSelect value={f.property_type} onChange={(v) => set('property_type', v)} options={list('property_type')} /></Field>
          <div className="form-grid">
            <Field label={pk ? 'Project / society' : 'Project'} required={projectRequired && f.purpose !== 'Rent'} error={err('project_id')}
              hint={projectRequired && f.purpose !== 'Rent' ? (projects.length ? undefined : 'Add your first project with "+ New project".') : 'Optional. Leave empty for a standalone resale or rental.'}>
              <Select value={f.project_id} placeholder={projectRequired && f.purpose !== 'Rent' ? 'Select a project…' : 'No project'}
                onChange={(v) => (v === 'new' ? setNewProject(true) : set('project_id', v ? Number(v) : null))}
                options={[...projects.map((p) => ({ value: p.id, label: p.name })), ...(can('projects', 'create') ? [{ value: 'new', label: '+ New project' }] : [])]} />
            </Field>
            {pk && <Field label="Block"><input className="input" value={f.block ?? ''} onChange={(e) => set('block', e.target.value)} /></Field>}
            {pk && <Field label="Sector"><input className="input" value={f.sector ?? ''} onChange={(e) => set('sector', e.target.value)} /></Field>}
            {rental && <Field label="Portion" hint="The part of the building that is rented; add one property per portion"><Select value={f.portion ?? ''} onChange={(v) => set('portion', v || null)} placeholder="Whole property" options={PORTIONS} /></Field>}
            <Field label={rental ? 'House / unit number' : 'Plot / unit number'}><input className="input" value={f.plot_no ?? ''} onChange={(e) => set('plot_no', e.target.value)} placeholder={rental ? 'e.g. H.No 1255 or Flat 4B' : 'e.g. 2B'} /></Field>
            {pk && !rental && <Field label="File number"><input className="input" value={f.file_no ?? ''} onChange={(e) => set('file_no', e.target.value)} placeholder="e.g. FL-12B" /></Field>}
            <Field label="Registration number"><input className="input" value={f.registration_no ?? ''} onChange={(e) => set('registration_no', e.target.value)} placeholder="e.g. REG-2026-0412" /></Field>
            {pk && !rental && can('developers', 'view') && (
              <Field label="Plot source" hint="Own plots are sold by the company as usual. Developer plots belong to a partner developer, who receives the customer's money.">
                <Select value={f.inventory_source || 'own'} onChange={(v) => setF((x) => ({ ...x, inventory_source: v || 'own', ...(v === 'developer' ? {} : { developer_id: null, agreement_id: null }) }))} allowEmpty={false}
                  options={[{ value: 'own', label: 'Own (company)' }, { value: 'developer', label: 'Developer (joint venture)' }]} disabled={locked} />
              </Field>)}
            {pk && f.inventory_source === 'developer' && (
              <Field label="Developer" required><Select value={f.developer_id} onChange={(v) => setF((x) => ({ ...x, developer_id: v ? Number(v) : null, agreement_id: null }))} placeholder="Choose developer" disabled={locked}
                options={(devList.data || []).filter((d) => d.status === 'active').map((d) => ({ value: d.id, label: d.name }))} /></Field>)}
            {pk && f.inventory_source === 'developer' && (
              <Field label="Agreement" required><Select value={f.agreement_id} onChange={(v) => set('agreement_id', v ? Number(v) : null)} placeholder={f.developer_id ? 'Choose agreement' : 'Choose a developer first'} disabled={locked || !f.developer_id}
                options={(devOne.data?.agreements || []).filter((a) => a.status === 'active').map((a) => ({ value: a.id, label: a.title }))} /></Field>)}
            {pk && f.inventory_source === 'developer' && (
              <Field label="Rebate on this plot" hint="What the developer pays the company for this plot. Leave empty to follow the agreement's rates.">
                <div style={{ display: 'flex', gap: 8 }}>
                  <Select value={f.rebate_type ?? ''} onChange={(v) => setF((x) => ({ ...x, rebate_type: v || null, rebate_value: v ? x.rebate_value : null }))} placeholder="Agreement rates" disabled={locked}
                    options={[{ value: 'percent', label: 'Percent of price' }, { value: 'fixed', label: 'Fixed amount' }]} />
                  {f.rebate_type && <input className="input" type="number" min="0" step="any" value={f.rebate_value ?? ''} onChange={(e) => set('rebate_value', e.target.value)} placeholder={f.rebate_type === 'percent' ? '%' : 'Amount'} disabled={locked} />}
                </div>
              </Field>)}
            {pk && !rental && <Field label="File status" hint="Is the file against this plot still running?"><Select value={f.file_status ?? ''} onChange={(v) => set('file_status', v)} placeholder="Not set" options={['Active', 'Inactive', 'Paused', 'Defaulted', 'Suspended']} /></Field>}
            {pk && !rental && <Field label="File notes"><input className="input" value={f.file_notes ?? ''} onChange={(e) => set('file_notes', e.target.value)} placeholder="e.g. Suspended by the authority until NOC" /></Field>}
            <Field label="City"><input className="input" value={f.city ?? ''} onChange={(e) => set('city', e.target.value)} /></Field>
            <Field label="Area / society"><input className="input" value={f.area_name ?? ''} onChange={(e) => set('area_name', e.target.value)} /></Field>
            <Field label="Location" className="full"><input className="input" value={f.location ?? ''} onChange={(e) => set('location', e.target.value)} placeholder="Search or type a location" /></Field>
            <Field label="Address" className="full"><input className="input" value={f.address ?? ''} onChange={(e) => set('address', e.target.value)} /></Field>
            <Field label="GPS latitude" error={err('lat')}><input className="input" type="number" step="any" value={f.lat ?? ''} onChange={(e) => setCoord('lat', e.target.value)} placeholder="31.4504" /></Field>
            <Field label="GPS longitude" error={err('lng')}><input className="input" type="number" step="any" value={f.lng ?? ''} onChange={(e) => setCoord('lng', e.target.value)} placeholder="73.1350" /></Field>
          </div>
          <div className="row" style={{ gap: 10, alignItems: 'center', flexWrap: 'wrap', margin: '4px 0 10px' }}>
            <button type="button" className="btn" disabled={geo.busy} onClick={() => findOnMap(false)}><Icon name="map" size={14} /> {geo.busy ? 'Finding…' : 'Find on map'}</button>
            <span className="muted" style={{ fontSize: 13 }}>Fills latitude and longitude from City, Area, Location and Address as you type. You can still change them.</span>
          </div>
          {geo.msg && <div className={`alert ${geo.kind === 'err' ? 'err' : geo.kind === 'warn' ? 'warn' : 'ok'}`} role="status" style={{ marginBottom: 10 }}>{geo.msg}</div>}
          {geo.options.length > 1 && <div style={{ marginBottom: 10 }}><div className="muted" style={{ fontSize: 13, marginBottom: 4 }}>Matches (pick the one that is yours):</div>
            <ul style={{ listStyle: 'none', margin: 0, padding: 0, border: '1px solid var(--border)', borderRadius: 8, overflow: 'hidden' }}>{geo.options.map((o, i) => { const on = o.lat === f.lat && o.lng === f.lng; return (
              <li key={i} style={{ borderTop: i ? '1px solid var(--border)' : 'none' }}><button type="button" title={o.full} onClick={() => { typedCoords.current = true; setF((x) => ({ ...x, lat: o.lat, lng: o.lng })); setGeo((g) => ({ ...g, kind: 'ok', msg: `Pinned: ${o.label}. Drag the pin to fine-tune.` })); }}
                style={{ display: 'flex', width: '100%', alignItems: 'center', justifyContent: 'space-between', gap: 10, textAlign: 'left', padding: '8px 12px', border: 0, cursor: 'pointer', font: 'inherit', background: on ? 'var(--primary-l)' : 'transparent', color: 'inherit', fontWeight: on ? 600 : 400 }}>
                <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{o.label}</span><span className="muted" style={{ fontSize: 11, flex: 'none' }}>{on ? 'Selected' : o.level === 'street' ? 'Street' : 'Area'}</span></button></li>); })}</ul></div>}
          {hasPin ? (<div><Suspense fallback={<Loading />}><PropertyMap lat={Number(f.lat)} lng={Number(f.lng)} onMove={(la, ln) => { typedCoords.current = true; setF((x) => ({ ...x, lat: la, lng: ln })); setGeo((g) => ({ ...g, kind: 'ok', msg: 'Pin moved. Latitude and longitude updated from the pin.', options: g.options })); }} /></Suspense><div style={{ marginTop: 6 }}><NavigateButton lat={f.lat} lng={f.lng} label={f.title} /></div></div>)
            : <div className="dropzone" style={{ cursor: 'default' }}><Icon name="map" size={20} /><div>Type a location above, or enter GPS coordinates, to preview the map location.</div></div>}
        </Section>

        <Section icon="dollar" title={forRent ? 'Rent & area' : 'Price & area'} hint={forRent ? 'Size and monthly rent' : 'Size, price and payment options'}>
          <div className="form-grid">
            <Field label="Area size"><input className="input" type="number" min="0" step="any" value={f.area_size ?? ''} onChange={(e) => set('area_size', e.target.value)} /></Field>
            <Field label="Unit"><Select allowEmpty={false} value={f.unit} onChange={(v) => set('unit', v)} options={regionUnits()} /></Field>
            <Field label="Dimensions" hint="Width x depth, e.g. 25x45 (shown on allotment letters)"><input className="input" value={f.dimensions ?? ''} onChange={(e) => set('dimensions', e.target.value)} placeholder="25x45" /></Field>
            {forRent ? (
              <Field label="Monthly rent" hint="Optional. The rent agreed with each tenant is set on the lease." error={err('total_price')}><CurrencyInput value={f.total_price} onChange={(v) => set('total_price', v)} disabled={locked} /></Field>
            ) : (<>
              <Field label="Total price" required error={err('total_price')}><CurrencyInput value={f.total_price} onChange={(v) => set('total_price', v)} disabled={locked} /></Field>
              <Field label="Price per unit" hint="Calculated"><CurrencyInput value={ppu ?? ''} onChange={() => {}} disabled /></Field>
              <Field label="Discount" error={err('discount')}><CurrencyInput value={f.discount} onChange={(v) => set('discount', v === '' ? 0 : v)} disabled={locked} /></Field>
              <Field label="Net price" hint="Total − discount"><CurrencyInput value={net} onChange={() => {}} disabled /></Field>
            </>)}
          </div>
          {!forRent && <div className="row between" style={{ padding: '4px 0' }}><div><b>Installment available</b><div className="muted">Enable if the listing can be bought on installments</div></div><Toggle value={f.installment_available} onChange={(v) => set('installment_available', v)} /></div>}
          <div className="row between" style={{ padding: '4px 0' }}><div><b>Ready for possession</b><div className="muted">Enable if the listing is ready for possession</div></div><Toggle value={f.ready_possession} onChange={(v) => set('ready_possession', v)} /></div>
        </Section>

        <Section icon="home" title="Features & amenities" hint="Details buyers search for">
          {isHouse && (<>
            <Field label="Bedrooms"><ChipSelect value={f.features.bedrooms != null ? String(f.features.bedrooms) : ''} onChange={(v) => feat('bedrooms', v)} options={BEDS} /></Field>
            <Field label="Bathrooms"><ChipSelect value={f.features.bathrooms != null ? String(f.features.bathrooms) : ''} onChange={(v) => feat('bathrooms', v)} options={BATHS} /></Field>
            <div className="form-grid">
              <Field label="Floors"><input className="input" type="number" min="0" value={f.features.floors ?? ''} onChange={(e) => feat('floors', e.target.value)} /></Field>
              <Field label="Kitchens"><input className="input" type="number" min="0" value={f.features.kitchen ?? ''} onChange={(e) => feat('kitchen', e.target.value)} /></Field>
            </div>
            <div className="row wrap" style={{ gap: 20 }}>{[['garage', 'Garage'], ['lawn', 'Lawn'], ['drawing_room', 'Drawing room'], ['dining_room', 'Dining room']].map(([k, l]) => <Check key={k} checked={f.features[k]} onChange={(v) => feat(k, v)}>{l}</Check>)}</div>
          </>)}
          {isPlot && (<>
            <div className="row wrap" style={{ gap: 20 }}>{[['corner', 'Corner'], ['park_facing', 'Park facing'], ['main_road', 'Main road'], ['boulevard', 'Boulevard']].map(([k, l]) => <Check key={k} checked={f.features[k]} onChange={(v) => feat(k, v)}>{l}</Check>)}</div>
            <div className="form-grid">
              <Field label="Possession"><input className="input" value={f.features.possession ?? ''} onChange={(e) => feat('possession', e.target.value)} placeholder="Immediate / 2027" /></Field>
              <Field label="Development status"><Select value={f.features.development_status} onChange={(v) => feat('development_status', v)} options={DEV_STATUS} /></Field>
            </div>
          </>)}
          {!isHouse && !isPlot && <div className="muted">Choose a property type to see its specific features.</div>}
          <Field label="Amenities"><ChipSelect multi value={f.amenities} onChange={(v) => set('amenities', v)} options={list('amenity')} /></Field>
          <div className="quality"><div className="row"><Icon name="check" /><div><b>Quality tip</b><div className="muted">Add at least 5 amenities</div></div></div><b style={{ color: quality.amen >= 100 ? 'var(--green)' : 'var(--red)' }}>{quality.amen}%</b></div>
        </Section>

        <Section icon="note" title="Ad information" hint="Title and description shown to buyers">
          <div className="row wrap" style={{ gap: 6 }}>
            <button type="button" className="btn sm" onClick={() => setAiMode('titles')}><Icon name="bolt" size={14} /> Suggest titles</button>
            <button type="button" className="btn sm" onClick={() => setAiMode('description')}><Icon name="bolt" size={14} /> Draft descriptions</button>
            <button type="button" className="btn sm" disabled={!sel} title={sel ? undefined : 'Select text in the title or a description first'} onMouseDown={(e) => e.preventDefault()} onClick={() => setAiMode('rewrite')}><Icon name="bolt" size={14} /> Rewrite selection</button>
            {aiUndo && <button type="button" className="btn sm ghost" onClick={() => { set(aiUndo.field, aiUndo.value); setAiUndo(null); }}>Undo AI change</button>}
            <span className="muted">AI suggestions change this form only. Save to keep them; review and publishing stay as they are.</span>
          </div>
          <Field label="Property title" required error={err('title')}><input className="input" dir="auto" onSelect={trackSel('title')} value={f.title ?? ''} onChange={(e) => set('title', e.target.value)} placeholder="e.g. 10 Marla corner plot in Expert Residency" maxLength={140} /></Field>
          <Field label="Short description"><input className="input" dir="auto" onSelect={trackSel('short_desc')} value={f.short_desc ?? ''} onChange={(e) => set('short_desc', e.target.value)} maxLength={200} /></Field>
          <Field label="Full description"><textarea className="textarea" dir="auto" onSelect={trackSel('description')} rows={6} value={f.description ?? ''} onChange={(e) => set('description', e.target.value)} placeholder="Describe the property, its features, area, surroundings…" /></Field>
        </Section>

        <Section icon="image" title="Images & videos" hint="Photos, plans and videos. The cover is shown first.">
          {editing ? (
            <ImageUploader base={`/api/properties/${id}`} media={media} onChange={setMedia} kinds={KIND_OPTS} defaultKind="gallery" />
          ) : (
            <div>
              <div className="row" style={{ marginBottom: 8 }}><span className="muted">Upload as</span><select className="select" style={{ width: 190 }} value={pendKind} onChange={(e) => setPendKind(e.target.value)}>{KIND_OPTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
              <FileUploader accept="image/*,video/*,application/pdf" onFiles={(files) => setPending((p) => [...p, ...files.map((file) => ({ file, kind: pendKind, url: URL.createObjectURL(file), key: Math.random() }))])} label="Drag photos or videos here, or click to browse" hint="Files upload when you save the property." />
              <div className="thumbs">{pending.map((p) => <div className="thumb" key={p.key}>{p.file.type.startsWith('video') ? <video src={p.url} muted /> : p.file.type === 'application/pdf' ? <div className="center-box" style={{ padding: 20 }}><Icon name="file" size={26} /></div> : <img src={p.url} alt="" />}<span className="cv">{p.kind}</span><button type="button" className="x" aria-label="Remove" onClick={() => setPending((x) => x.filter((y) => y.key !== p.key))}>×</button></div>)}</div>
            </div>
          )}
          <div className="quality"><div className="row"><Icon name="image" /><div><b>Quality tip</b><div className="muted">Add at least 5 images</div></div></div><b style={{ color: quality.imgs >= 100 ? 'var(--green)' : 'var(--red)' }}>{quality.imgs}%</b></div>
          <Field label="Videos (YouTube or direct video URL)" hint="Upload on YouTube and paste the link, or paste a direct .mp4 URL">
            <div className="row"><input className="input" value={video} onChange={(e) => setVideo(e.target.value)} placeholder="https://www.youtube.com/watch?v=…" />
              <button type="button" className="btn" onClick={() => { const v = video.trim(); if (!/^https?:\/\//i.test(v)) return toast('Enter a valid http(s) URL', 'err'); set('videos', [...(f.videos || []), v]); setVideo(''); }}>Add video</button></div>
            {(f.videos || []).map((v) => <div key={v} className="row between" style={{ marginTop: 6 }}><a href={v} target="_blank" rel="noreferrer" className="nowrap" style={{ overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: 480 }}>{v}</a><button type="button" className="btn sm ghost danger" onClick={() => set('videos', f.videos.filter((x) => x !== v))}>Remove</button></div>)}
          </Field>
        </Section>

        <Section icon="phone" title="Contact information" hint="Shown on the website listing">
          <div className="form-grid">
            {ownOnly
              ? <Field label="Property agent"><div className="input readonly" style={{ display: 'flex', alignItems: 'center' }}>{(existing.data?.agent_name) || user?.name} <small className="muted" style={{ marginLeft: 8 }}>{editing ? '' : '(you)'}</small></div><small className="muted">Listings you add are assigned to you. A manager can reassign them.</small></Field>
              : <Field label="Property agent"><Select value={f.agent_id} onChange={(v) => set('agent_id', v ? Number(v) : null)} options={[...agents, ...users.filter((u) => u.role !== 'Sales Agent' && ['Sales Manager', 'Admin'].includes(u.role))].map((a) => ({ value: a.id, label: a.name }))} /></Field>}
            <Field label="Email"><input className="input" type="email" value={f.contact_email ?? ''} onChange={(e) => set('contact_email', e.target.value)} /></Field>
            <Field label="Phone"><input className="input" value={f.contact_phone ?? ''} onChange={(e) => set('contact_phone', e.target.value)} /></Field>
            <Field label="WhatsApp"><input className="input" value={f.contact_whatsapp ?? ''} onChange={(e) => set('contact_whatsapp', e.target.value)} /></Field>
          </div>
        </Section>

        <Section icon="globe" title="Website publishing" hint="ERP is the source of truth — the website reads from here">
          <div className="alert info">Draft → hidden on website · Available → published · Featured → featured · Reserved → shown as reserved · Sold → sold / hidden. Use the buttons below to change state.</div>
          {editing && <div className="row wrap">Current: <StatusBadge status={existing.data.status} /> <span className="pill grey">{existing.data.review_state}</span> <span className={`pill ${existing.data.published ? 'green' : 'grey'}`}>{existing.data.published ? 'Live on website' : 'Not on website'}</span></div>}
        </Section>
        <div className="sticky-bar">
          <Link className="btn" to={editing ? `/properties/${id}` : '/properties'} onClick={(e) => { if (draft.on) { e.preventDefault(); draft.cancel(() => nav('/properties')); return; } if (dirty && !window.confirm('Leave without saving your changes?')) e.preventDefault(); }}>Cancel</Link>
          <button className="btn" disabled={busy || locked && false} onClick={() => save()}>{editing ? 'Save changes' : 'Save draft'}</button>
          {can('properties', 'approve') && <button className="btn primary" disabled={busy} onClick={() => save('publish')}>Save & publish</button>}
          {can('properties', 'approve') && <button className="btn success" disabled={busy} onClick={() => save('feature')}>Save & feature</button>}
        </div>
      </div>
      {aiMode && <ListingAiWriter mode={aiMode} form={aiForm(f)} propertyId={editing ? Number(id) : null} selection={sel} current={{ title: f.title, short_desc: f.short_desc, description: f.description }}
        onApply={applyAi} onClose={() => setAiMode(null)} />}
      {newProject && (
        <FormModal title="New project" size="" submitLabel="Create project" onClose={() => setNewProject(false)}
          initial={{ kind: status?.project_kinds?.development === false ? 'construction' : 'development', location: f.city || '' }}
          fields={[
            { name: 'name', label: 'Project name', required: true, full: true },
            ...(status?.project_kinds?.development !== false && status?.project_kinds?.construction !== false ? [{ name: 'kind', label: 'Project type', type: 'select', allowEmpty: false, full: true, options: [{ value: 'development', label: 'Development (plots, housing scheme)' }, { value: 'construction', label: 'Construction (house-building contracts)' }] }] : []),
            { name: 'location', label: 'Location' },
            { name: 'code', label: 'Project code', hint: 'Leave empty and one is made from the name' },
          ]}
          onSave={async (v) => {
            const p = await api.post('/api/projects', { ...v, is_development: v.kind === 'construction' ? 0 : 1, site_visible: 1, dev_status: 'Planning' });
            await reloadMeta?.();
            set('project_id', p.id); setNewProject(false);
            toast(`Project ${p.name} created`, 'ok');
          }} />)}
    </div>
  );
}

/** The listing facts the AI writer may use from the unsaved form (no contacts, agent, file numbers or coordinates). */
const aiForm = (f) => Object.fromEntries(['title', 'purpose', 'property_type', 'project_id', 'block', 'sector', 'city', 'area_name', 'location', 'area_size', 'unit', 'total_price', 'discount',
  'installment_available', 'ready_possession', 'features', 'amenities', 'dev_status', 'short_desc', 'description'].map((k) => [k, f[k]]).filter(([, v]) => v !== undefined));
