import { BggItem } from '../model/bgg.model';
import { gameNotice } from './game-notice';
import { dueInfo } from './library-time';

/**
 * The game pop-up's Copies list (round 3, 2026-12-29): what to say about each copy and which order
 * to show them in, so people standing at the shelf grab the box they want. Kept apart from the
 * pop-up so it can be tested without Firebase.
 */
export interface CopyNote { warn: boolean; label: string; text: string }

/** "Missing pieces: …", "Extras: Includes …" or "Note: …" for one copy's card (null when nothing). */
export function copyNote(c: BggItem): CopyNote | null {
  const n = gameNotice(c), desc = (c.description || '').trim(), includes = /^includes\b/i.test(desc);
  if (n?.level === 'warn') {
    // No staff condition note: the library note usually says what's missing ("Missing a dinosaur type").
    const text = !(c.condition_notes || '').trim() && desc && !includes ? desc : n.text;
    return { warn: true, label: n.tag, text };
  }
  if (desc) return { warn: false, label: includes ? 'Extras' : 'Note', text: desc };
  return n ? { warn: false, label: 'Note', text: n.text } : null;
}

/**
 * Copies on the shelf first: extras first so people know about them (owner), then complete copies,
 * missing pieces last; then checked-out copies, the one due back soonest first.
 */
export function sortCopies(list: readonly BggItem[], now: number): BggItem[] {
  const rank = (c: BggItem) => { const n = copyNote(c); return (c.is_checked_out ? 10 : 0) + (n?.warn ? 3 : n?.label === 'Extras' ? 0 : 1); };
  const at = (c: BggItem) => dueInfo(c, now)?.dueAt ?? Infinity;
  return [...list].sort((a, b) => rank(a) - rank(b) || (a.is_checked_out && b.is_checked_out ? at(a) - at(b) : 0));
}

const WHAT: Record<string, string> = { 'Missing pieces': 'is missing pieces', 'No rulebook': 'has no rulebook', 'Damaged box': 'has a damaged box', Unplayable: 'is unplayable' };

/** The line under the pop-up's status: what differs between the copies, or how many there are. */
export function copiesSummary(count: number, list: readonly BggItem[]): string {
  const notes = list.map(copyNote);
  const warn = notes.filter(x => x?.warn), extras = notes.filter(x => x?.label === 'Extras');
  if (warn.length === 1) return `${count} copies · one ${WHAT[warn[0]!.label] || 'has a note'}`;
  if (warn.length > 1) return `${count} copies · ${warn.length} have problems`;
  if (extras.length === 1) return `${count} copies · one has extras`;
  if (extras.length > 1) return `${count} copies · ${extras.length} have extras`;
  return `See all ${count} copies`;
}
