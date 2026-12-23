import { revealControls } from './scrolled';

/**
 * Keyboard shortcuts for an iPad with a keyboard (iPad layout step 8, Dec 23, 2026; Apple HIG >
 * Keyboards: support the shortcuts people expect). Touch is unchanged.
 *   ⌘F (Ctrl+F)  puts the cursor in the page's search box (Library, Events, Flea market).
 *   ↑ / ↓        with a game, event or listing showing in the iPad details pane, opens the
 *                previous / next row of the list beside it.
 *   Esc          already closes the top pop-up, or empties the details pane (SheetComponent).
 * Nothing happens while the venue map is open (it has its own keys) or while a pop-up is open.
 */
/** The buttons that open a row's details, on every page with the iPad details pane. */
const ROW_BUTTONS = 'button.bl-row-main, button.bl-row-compact, button.bl-row-open, button.ev-main, button.row, button.pt-row, button.ex-row, button.post-row, button.guide-row';

export function handleShortcut(e: KeyboardEvent): void {
  if (e.defaultPrevented || document.querySelector('app-map-viewer') || document.body.classList.contains('bl-sheet-open')) return;
  const typing = !!(e.target as HTMLElement | null)?.closest?.('input, textarea, select, [contenteditable]');

  if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'f') {
    const input = [...document.querySelectorAll<HTMLInputElement>('.bl-page .bl-search input')].find(i => i.offsetParent !== null);
    if (!input) return;
    e.preventDefault();
    revealControls(input);
    input.select();
    return;
  }

  if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !typing && !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey) {
    if (!document.querySelector('.bl-sheet.docked')) return;
    // The row whose details are showing, then every row that opens details on the page, in screen
    // order (the Library's Recently viewed rows, then its full list), so ↓ simply goes down the page.
    const current = [...document.querySelectorAll<HTMLElement>('.bl-page-list [aria-current="true"]')].at(-1);
    if (!current) return;
    const rows = [...document.querySelectorAll<HTMLElement>(`.bl-page-list :is(${ROW_BUTTONS})`)]
      .filter(r => r.offsetParent !== null && !(r as HTMLButtonElement).disabled);
    const next = rows[rows.indexOf(current) + (e.key === 'ArrowDown' ? 1 : -1)];
    if (!next) return;
    e.preventDefault();
    next.click();
    next.scrollIntoView({ block: 'nearest' });
  }
}
