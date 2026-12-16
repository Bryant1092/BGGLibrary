/**
 * Which venue map a convention uses (owner, 2026-12-16). BGG holds every BGG.CON (fall) at the
 * Hyatt Regency Dallas and every BGG.Spring at the Hyatt Regency DFW Airport, so the maps belong to
 * the event, not to one year: BGG.CON 2027, 2028… get the Fall map without anyone renaming
 * anything (before, the maps were filed under "BGG.CON 2026" / "BGG.Spring 2027", and the next
 * year's con would have had no map at all).
 *
 * The keys name entries in config/venue-maps.ts and config/dining.ts (and the `name` in
 * scripts/venue-maps/cons/*.mjs that writes them). Spring is checked first: "BGG.Spring" names
 * don't start with "BGG.CON", but a future "BGG.CON Spring" might.
 */
export const VENUES = [
  { key: 'BGG.CON Spring', place: 'Hyatt Regency DFW Airport', match: /spring/i },
  { key: 'BGG.CON Fall', place: 'Hyatt Regency Dallas', match: /^BGG\.CON/i },
] as const;

/** "BGG.CON 2027" -> "BGG.CON Fall", "BGG.Spring 2027" -> "BGG.CON Spring"; undefined if neither. */
export function venueKey(conventionName: string | undefined): string | undefined {
  return conventionName ? VENUES.find(v => v.match.test(conventionName))?.key : undefined;
}
