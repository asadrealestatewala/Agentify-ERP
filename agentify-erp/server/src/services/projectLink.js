// How properties link to projects: whether a property must have a project, and automatic project codes.
import { get, getSetting, nextNo } from '../db.js';

export const PROJECT_REQUIRED_CHOICES = ['auto', 'on', 'off'];

/**
 * Whether every property must belong to a project (setting `project_required`: auto | on | off).
 * 'auto' (default): yes once the workspace runs a housing scheme, i.e. has a development project with numbered plots
 * (the same test allotment letters use). Agencies with standalone resale or rental listings may leave it empty.
 */
export function projectRequired() {
  const choice = getSetting('project_required', 'auto');
  if (choice === 'on') return true;
  if (choice === 'off') return false;
  return !!get(`SELECT 1 x FROM properties p JOIN projects pr ON pr.id=p.project_id WHERE pr.kind='development' AND COALESCE(p.plot_no,'')<>'' LIMIT 1`);
}

/** A short unique project code made from the name's initials ("Roots Residencia" -> RR, "Skyline" -> SKY), numbered when taken. */
export function autoProjectCode(name) {
  const words = String(name || '').toUpperCase().replace(/[^A-Z0-9 ]+/g, ' ').split(/\s+/).filter(Boolean);
  let base = words.length > 1 ? words.map((w) => w[0]).join('').slice(0, 5) : (words[0] || '').slice(0, 4);
  if (base.length < 2) return nextNo('PRJ', 'PRJ', 3);
  if (!get('SELECT 1 FROM projects WHERE code=?', base)) return base;
  for (let i = 2; i < 1000; i++) if (!get('SELECT 1 FROM projects WHERE code=?', `${base}-${i}`)) return `${base}-${i}`;
  return nextNo('PRJ', 'PRJ', 3);
}
