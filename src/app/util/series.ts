import { searchKey } from '../service/local-search.service';

/**
 * Is this game really part of this BGG series, going by its name? (2026-12-16)
 *
 * BGG labels two different things "Series:": real series of one game ("EXIT: The Game",
 * "Unlock!", "Tiny Epic") and publisher product lines of unrelated games ("Bookshelf (Gryphon
 * Games)", "Small Box Big Game (Allplay)", "Dice Tower Essentials", "Two-player games (Kosmos)").
 * The data can't tell them apart, so Incan Gold's "series in the library" listed For Sale, High
 * Society and Sleuth: same box shape, not the same game (owner's report).
 *
 * In a real series the games carry its name ("Tiny Epic Galaxies", "Star Fluxx", "Rivals for
 * Catan"); in a product line they don't. So a series counts when the game's name contains the
 * series name as whole words, ignoring case, accents and punctuation. "A / B" names
 * ("Werewolf / Mafia") count either one, and a leading "The" is optional.
 */
export function inSeries(gameName: string, seriesName: string): boolean {
  const name = searchKey(gameName);
  return seriesKeys(seriesName).some(key => name.includes(key));
}

/** " exit the game " for "EXIT: The Game (KOSMOS)": the whole-word forms a name must contain. */
function seriesKeys(seriesName: string): string[] {
  return seriesName.replace(/\s*\([^)]*\)/g, '').split(/\s+\/\s+/)
    .map(part => searchKey(part.replace(/^\s*the\s+/i, '')))
    .filter(key => key.trim().length >= 3);
}
