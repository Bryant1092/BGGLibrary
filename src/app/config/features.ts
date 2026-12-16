/**
 * On/off switches for whole features, changed by the owner asking for it (not from inside the app).
 * Flip the value, commit and push; the deploy workflow publishes it in about 2 minutes.
 */

/**
 * "Most played this con" on the Library tab (the top-5 card and the "This con" sort).
 *
 * Off since 2026-12-14: BGG.CON Fall 2026 is over and the owner asked to hide it until it's
 * wanted again. Hiding only stops the app showing it: the saved ranking (Firestore
 * meta/conCheckouts, plus meta/conCheckoutState and meta/conCheckoutBaseline) is not touched,
 * so turning this back on shows BGG.CON 2026's final list again. When the next con's library
 * opens, the server (re-enabled for that con) starts a new ranking and this should be true again.
 */
export const SHOW_CON_MOST_PLAYED = false;

/**
 * A "Map: BGG.CON 2026 / BGG.Spring 2027" picker on the venue map, to look at every con's map,
 * not only the current/next con's. Temporary (2026-12-15): on while both maps are being polished.
 * Set to false before a con so attendees only see that con's map.
 * Off since 2026-12-16 (owner): the Fall map is done, so only the upcoming con's map shows
 * (BGG.Spring 2027 until it ends, then the next con in config/conventions.ts). Turn it back on to
 * compare or polish maps.
 */
export const SHOW_MAP_SWITCHER = false;
