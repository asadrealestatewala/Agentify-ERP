// Pick-one cards that say what happens next, the console's pattern for limits and policies.
// options: [key, title, consequence]
export default function ChoiceCards({ options, value, onChange, label }) {
  return (
    <div className="pa-choices" role="radiogroup" aria-label={label}>
      {options.map(([k, title, line]) => (
        <label key={k} className={`pa-choice ${value === k ? 'on' : ''}`}>
          <input type="radio" name={label} checked={value === k} onChange={() => onChange(k)} />
          <span><b>{title}</b>{line && <small>{line}</small>}</span>
        </label>
      ))}
    </div>
  );
}
