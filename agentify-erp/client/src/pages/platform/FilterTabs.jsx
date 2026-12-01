// Segmented filter tabs with counts, the one filter control used at the top of console lists ("All 12 · Free trials 3 · ...").
// tabs: [key, label, count?]. A tab whose count is 0 and that is marked `hideEmpty` is left out.
export default function FilterTabs({ tabs, value, onChange, label = 'Filter', bare = false }) {
  const shown = tabs.filter(([k, , n, hideEmpty]) => !(hideEmpty && !n && k !== value));
  return (
    <div className={`pa-seg${bare ? ' bare' : ''}`} role="tablist" aria-label={label}>
      {shown.map(([k, l, n]) => (
        <button key={k} type="button" role="tab" aria-selected={value === k} className={`pa-seg-btn ${value === k ? 'on' : ''}`} onClick={() => onChange(k)}>
          {l}{n != null && <span className="pa-seg-n">{Number(n).toLocaleString()}</span>}
        </button>
      ))}
    </div>
  );
}
