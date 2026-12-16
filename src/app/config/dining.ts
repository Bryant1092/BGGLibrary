/**
 * Food options that aren't a place on the hotel map, for Events → Info's Food & dining list
 * (2026-12-16). The hotel's restaurants themselves come from the venue map
 * (config/venue-maps.ts, food icons with hours, prices and menus; edit them in
 * scripts/venue-maps/cons/<con>.mjs), so the map and the list never disagree.
 *
 * Keyed by venue (config/venues.ts: "BGG.CON Fall" / "BGG.CON Spring"), so it carries over to next
 * year's con at the same hotel. Check each con's entries against the
 * hotel's dining page and BGG's con map before the con.
 */
export interface DiningExtra {
  title: string;
  detail: string;
  /** Daily [open, close] in Dallas time ("24:00" = midnight); none = not posted. */
  hours?: [string, string][];
  /** Hours in words when they aren't known or differ by day. */
  hoursNote?: string;
  /** Where it is, in words (it has no spot on the map). */
  where: string;
}

export const DINING_EXTRAS: Record<string, DiningExtra[]> = {
  // From the Hyatt Regency DFW Airport dining page (Dec 2026) and BGG's BGG.Spring 2025 map.
  'BGG.CON Spring': [
    { title: 'Digital Dining', detail: 'In-room ordering from the hotel, delivered to your room.', hours: [['11:00', '23:00']], where: 'Order from your room' },
    { title: 'Con Food Court', detail: 'Food vendors run for the convention. Vendors and hours aren’t announced yet; this is from BGG’s 2025 map.',
      hoursNote: 'Not announced yet', where: 'Lonestar Hall (2025)' },
  ],
};
