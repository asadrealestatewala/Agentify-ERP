// The part of a building that is rented. Used on the Add property form (purpose Rent), on the lease, and to read the
// portion out of an address in an imported rent register ("Upper Portion, H.No 1255, St 92, I-10/1").
export const PORTIONS = ['Full house', 'Ground floor / lower portion', 'First floor / upper portion', 'Second floor', 'Third floor', 'Basement', 'Annexe', 'Flat / apartment', 'Room', 'Shop / commercial', 'Office', 'Other'];

const RULES = [
  [/\b(upper|first floor|1st floor)\b/i, 'First floor / upper portion'],
  [/\b(lower|ground floor|ground portion)\b/i, 'Ground floor / lower portion'],
  [/\b(second floor|2nd floor)\b/i, 'Second floor'],
  [/\b(third floor|3rd floor)\b/i, 'Third floor'],
  [/\bbasement\b/i, 'Basement'],
  [/\bannex(e)?\b/i, 'Annexe'],
  [/\bfull house\b|\bcomplete house\b/i, 'Full house'],
  [/\b(flat|apartment)\b/i, 'Flat / apartment'],
  [/\b(shop|restaurant|plaza|showroom)\b/i, 'Shop / commercial'],
  [/\boffice\b/i, 'Office'],
];
/** The portion an address names, or '' when it names none. */
export function portionFrom(text) {
  const s = String(text || '');
  for (const [re, p] of RULES) if (re.test(s)) return p;
  return '';
}
