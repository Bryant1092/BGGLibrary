# BGG Library

A phone app (installable web app) for the **BoardGameGeek convention library** at BGG.CON and
BGG.Spring. It shows every game in the library with live availability, lets a group of friends keep
shared "want to play" lists, and sends alerts when a checked-out game comes back.

- **Live test site (this fork):** https://bryant1092.github.io/BGGLibrary/
- **How it all fits together:** [ARCHITECTURE.md](ARCHITECTURE.md) (start there when something breaks)
- **Venue map tooling:** [scripts/venue-maps/README.md](scripts/venue-maps/README.md)

> This is a fork of [billythekid664/BGGLibrary](https://github.com/billythekid664/BGGLibrary).
> It uses its **own Firebase project** (`bgg-library-test`) and deploys to its **own** GitHub Pages
> site, so nothing here touches the original app or its users. See [Deploying](#deploying).

## Contents

- [What the app does](#what-the-app-does)
- [Tech at a glance](#tech-at-a-glance)
- [Design rules](#design-rules)
- [Getting started](#getting-started)
- [Configuration](#configuration)
- [Keeping library data fresh](#keeping-library-data-fresh)
- [Deploying](#deploying)
- [Checks before deploy](#checks-before-deploy)
- [Server jobs (Cloud Functions)](#server-jobs-cloud-functions)
- [Testing](#testing)
- [Troubleshooting](#troubleshooting)
- [Costs and limits](#costs-and-limits)
- [Outages and worst cases](#outages-and-worst-cases)
- [Lessons for the next con](#lessons-for-the-next-con)
- [After the convention](#after-the-convention)
- [Audit (Dec 24, 2026): to-do and improvements](#audit-dec-24-2026-to-do-and-improvements)
- [Features to build](#features-to-build)
- [Changes during BGG.CON 2026](#changes-during-bggcon-2026)

## What the app does

| Tab | For the person using it |
|---|---|
| **Library** | Search all ~9,000 library games (instant, works offline), browse a shelf in shelf order, see Available / Out and due times, players, play time, Hot Games tags, missing-pieces warnings, and "Most played this con". Tap **+** to add to a list (a toast names the game and offers Undo). Only the title row stays pinned; search and filters scroll away, and a search button in the title row brings them back. A "You won!" banner shows until a prize's pickup deadline. |
| **Game details** (sheet) | Location (tap for the library on the map), players, time, due-back estimate, this con's play stats, every copy with its last scan, and a bar pinned to the bottom with **Add to list** and the **bell**. |
| **My Lists** | Lists of games to play (shareable, editable together), Played / Liked / Marked to buy, players and time filters, select several to remove, bells for "tell me when it's back". Ticked-off games collapse into a **Played** section with history. **Friends' picks** combines the whole group's lists ("4 of 6 want this"); **Buy list** is a shopping list. |
| **Events** | Three tabs: **Schedule** (seats left, starred events with reminders, an "Up next" card), **Shop** (Exhibitors with booths, HomeGrown Playtest prototypes, and the Virtual Flea Market with an envelope planner) and **Info** (BGG's news posts and guide); plus the indoor venue map. |
| **Alerts** | Notification center: every "game is back" alert from the last 7 days (up to 100), grouped by time, with a badge on the tab for unseen ones. Tapping a phone notification opens here. |
| **Account** | Prize drawings first during the con (each drawing, win or not, pickup deadline and countdown), sign in, Meeple code to add friends, alert and reminder settings, appearance, offline status, library hours, app version. |

Notifications (game is back, event reminder, prize won) work with the app closed when it was added
to the Home Screen and notifications were allowed. A bell answers to **any copy** of the game (same
name, so other editions don't count): the push says "Copy BGG-260038 available…" when it's not the
copy on your list. After an alert, the automatic bell for that game waits 15 minutes before coming
back. A copy checked in and out again between two 2-minute checks is not reported. iPhone shows web-app notifications as text with
the app icon only (no game covers); the in-app "is back" toast does show the cover. Titles drop
trailing edition notes ("Night at the Zoo is back") so "is back" isn't cut off; the full name
leads the body.

When the library desk stops scanning (an outage), the app and server notice: a banner says
statuses may be wrong, "back" alerts wait 10 minutes and re-check instead of firing in a flood,
and `public/notice.json` can force the banner on by hand (`deskDown: true`). Details in
[ARCHITECTURE.md](ARCHITECTURE.md).

## Tech at a glance

| Part | What | Where |
|---|---|---|
| App | Angular 19 (standalone components, signals), installable PWA with Angular's service worker | `src/` |
| Library and schedule data | [Tabletop.Events](https://tabletop.events) public API, read live from the phone (no login) | `src/app/service/bgg.service.ts`, `events.service.ts` |
| Accounts, lists, friends | Firebase Auth + Cloud Firestore | `src/app/service/*.ts`, `firestore.rules` |
| Notifications and "Most played" | Firebase Cloud Functions (2nd gen, Node 22) + Web Push (VAPID) | `functions/index.js` |
| Search list and shelf lists | Pre-built JSON shipped with the app | `public/shelves/`, `scripts/build-shelf-index.mjs` |
| Hosting | GitHub Pages (`gh-pages` branch of the fork) | built output only |

## Design rules

Rules the owner has asked for. Follow them in the app **and in every mockup**.

- **Never write the word "Shelf" as a label** for a game's location. Show the location pin icon and the shelf code
  (the one exception: the Library's "Shelf ▾" filter chip, which names the control; owner, Dec 24, 2026):
  📍 K, not "Shelf K". In code: `<bl-icon name="pin" [size]="14" [stroke]="2.2" />` followed by
  `<span class="visually-hidden">Shelf</span>` so screen readers still say it. (Asked Nov 2026,
  more than once.) Plain sentences such as "Look on shelf K or ask at the desk" are fine.
  One exception: My Lists labels its shelf-badge column once, "SHELF", in each pinned section
  header (owner's choice Dec 16, 2026; a column header, not a label on each game). Keep the word
  there: the pin icon was tried on Dec 24 and looked randomly placed (owner, Dec 25). The badges
  themselves show only the code, bigger; screen readers still hear "Shelf" on each.
- **"Add to list" is always the round ＋ / ✓ button** (`.bl-add`): ＋ when the game isn't on the
  list, ✓ when it is, in every row that can add a game. Never a "＋ List" text button. It has a
  small constant "List" label under it (built Nov 23, CSS only, in `src/styles.css` → `.bl-add`,
  so every add button gets it), like the "Bell" and "Played" labels on My Lists rows, because
  research says icons need a visible label the first time (Nielsen Norman Group: icon
  labels should always be visible; Apple: each button must clearly show its purpose).
- **Screen readers and toggles:** a button that turns on/off either keeps the same label and uses
  `aria-pressed`, or changes its label ("Add Azul to Saturday" / "Remove Azul from Saturday")
  with no `aria-pressed` — never both (WAI-ARIA practice). The add buttons, the game sheet's bell
  and the map buttons change their labels, so they have no `aria-pressed` (fixed Nov 23). Filter
  chips and options keep one label and use `aria-pressed`.
- **Getting back to the top of a long list:** tapping the tab you're already on scrolls to the
  top (a second tap at the top focuses the page's search box), and so does tapping the page title.
  These are the iPhone/Android habits; no floating "back to top" button, since the bottom right is
  used by toasts. On iPhone, tapping the status bar (the clock) also works, because the pages
  scroll the whole document. Keep pages scrolling the document (not an inner box) so it keeps working.
- **Game rows: one layout everywhere** (Dec 16, 2026; Library, search, shelves, My Lists,
  Friends' picks, Most played this con). Line 1 name (2 lines max) · line 2 status, then shelf ·
  line 3 players · play time · ★ BGG rating · weight (`app-row-facts`; "★ –" when under 30
  ratings and weight "–" when under 3 votes, so it never shifts; weight is a solid icon + number in
  BGG's colors: green under 3, orange 3–3.9, red 4+) · line 4 only when there's something: warning tags (Missing pieces, Hot Games),
  then the number the list is sorted by in darker text ("BGG #12", "214 checkouts", "Added Wed",
  "68k ratings" for Highest rated only). The order never changes; at 320 pt lines may wrap.
  Play times of 2 hours and up read in hours ("3–6 hr"). **Floating buttons** (layout C, Dec 16,
  stress-tested against two others: https://claude.ai/artifact/H5279su21JJNnyyGdDqq5A): the + (or
  My Lists' shelf badge and Played) sits in the row's top-right corner and the text flows around it,
  so lines beside it narrow and lines below it get the full width (`.bl-row-float`, `.bl-float-gap`).
  My Lists: the bell is now a "Notify" button next to "Out …", and the "Available" pill is left off
  in the Available now section (the pinned header says it) unless it says something else. My Lists
  splits the facts in two short lines beside the shelf badge (players · time, then rating · weight;
  same order), so the space next to the badge is used instead of left empty. My Lists keeps the big shelf badge on
  the right instead of the shelf on line 2 (used standing at the shelves); shelf pages leave the
  shelf off line 2 (the page is one shelf). Research and mockup:
  https://claude.ai/artifact/DSwHCP2jZh8FHx4inVQSXf
- **My Lists "Available now" order: NEW, card racks, then A–Z** (Dec 16, 2026): NEW, CARD RACK
  NEW, CARD RACK, OVERSIZED, FLUXX BIN, #, A–Z. New games are played first, and the small groups
  would get lost below a long A–Z list (`shelfWalkOrder` in `lists.component.ts`). Within a shelf,
  games are in filing order ("The Crew" under C).
- **Lettered shelf badges on My Lists** (Dec 16, 2026): NEW and both card racks are filed A–Z
  inside, so their badge shows a short shelf name over the game's letter, like aisle and bay:
  NEW · F, RACK · M (CARD RACK), NEW RACK · W (CARD RACK NEW). Short names because the full
  "CARD RACK NEW" plus a letter doesn't fit the 56 pt badge (measured). Screen readers hear the
  full name and the letter.
- **iPad and wide windows** (built Dec 23, 2026; checked at 15 sizes from 320 to 1376 wide, iPhone
  screenshots pixel-identical before and after). The rules:
  - **Lay out by window width, never by device.** On iPad the app can be full screen or a resizable
    window beside other apps, and it isn't told which (Apple HIG > Layout, Multitasking). Every iPad
    rule also needs a window at least 501 tall, so an iPhone on its side keeps the phone layout.
    Same features at every size; only the arrangement changes.
  - **Breakpoints** (Google's window size classes): under 600 = phone layout. 600+ = wider column
    (720), tab bar with icon beside label, toasts as a bottom-right card, pop-ups as a centered card
    that fades in. 840+ = left sidebar (232) instead of the tab bar, column 800. 1000+ = list and
    details side by side (`util/two-pane.ts`): every iPad in landscape, iPad Air / Pro 13" in portrait.
    Not at 840: beside the sidebar the details would be about 250 wide.
  - **List and details:** the list keeps `--bl-list-w` (360-480); the details are the same sheet
    content docked as a pane (`SheetComponent.docked`: no dimmed background, page lock, swipe or
    slide, not stacked with pop-ups). One shared template per kind of details for pane and pop-up.
    The chosen row is highlighted (`bl-row-on`, `aria-current`); an empty pane says "Pick a …".
    Used on Library, My Lists (My lists tab with a list open), Alerts (when there are alerts) and
    every Events tab (Events `paneKind`; Flea market draws its own pane). Tool pop-ups (filters,
    event types, flea envelopes) stay pop-ups. Turning or resizing moves open details between pane
    and pop-up; switching tabs empties the pane.
  - **Scrolling in the split view:** the list and the pane each scroll by themselves and the page
    doesn't (with the page scrolling, iPadOS sent swipes over the pane to the list until the pane was
    tapped). Read and set scroll with `util/scrolled.ts` `pageScrollTop` / `pageScrollTo`, never
    `window.scrollY` / `scrollTo`. Keep scroll handlers light: no DOM or style lookups per event, at
    most once per frame (a heavier one made My Lists jittery).
  - **iPad status bar:** in iOS/iPadOS 26 Home Screen apps the system blurs whatever scrolls under the
    status bar, and on iPad `env(safe-area-inset-top)` is 0. WebKit paints it solid only for a
    `position: fixed` element at the top edge, 90%+ of the width and taller than 10px (sampled 4px
    down). Keep the `.bl-statusbar-band` div in `src/index.html` and its rule in `src/styles.css`
    (real element, 12px, max z-index, invisible via `background-clip: text`, from coder/coder#31027).
    Confirmed on the owner's iPad. Never remove, shrink or turn it into a pseudo-element (0px, 4px
    and `body::before` versions failed). A taller header doesn't help. If it ever breaks again, the
    fallback is a fixed header with only the list area scrolling.
  - **Keyboard** (`util/keyboard.ts`): ⌘F puts the cursor in the page's search box; ↑/↓ with
    details in the pane open the previous / next row (`ROW_BUTTONS`, screen order); Esc closes the
    top pop-up or empties the pane. Off while the map or a pop-up is open, or while typing.
  - **Trackpad:** hover states on rows, chips, tabs and add buttons (`hover: hover` and `pointer: fine`).
  - **Kept on purpose:** the map stays full screen (its key is a centered 560-pt card on iPad);
    Account stays one column; the buy-list stores were already two columns.
  - **Content tables** (con guide): words stay whole in cells and wide tables scroll sideways
    (they broke one letter per line in the narrow pane).
- **Status in small spaces** (Dec 23, 2026, owner's pick A): game cards and short rows inside a game's
  details (More like this, expansions, series) show the same Available / Out pill as the Library list,
  under the name on a card, on the right of a row; words, not color alone (WCAG 1.4.1). Nothing shows
  until the status is known (no "Checking…" on small cards). Status comes from ShelfService as they
  come on screen (`GameSheetComponent.availability`).
- **Icon buttons next to each other** (Dec 23, 2026, owner's pick A): 44 pt each and 12 pt apart (the
  game and event pop-ups' × and share). Targets want about 8 pt between them; at 4 they looked crowded.
- **Number on the app icon** (Dec 24, 2026): new game alerts, the same count as the Alerts tab
  badge. iPhone and iPad Home Screen apps (iOS/iPadOS 16.4+) show it once notifications are allowed;
  Android shows its own dot for unread notifications. The service worker is now `public/bl-sw.js`
  (Angular's `ngsw-worker.js` plus a push listener that adds one per game-alert push while the app is
  closed); the open app sets the exact count (`util/app-badge.ts`, from `AlertsService.unseen`).
  Event reminders and prize news don't count. Before the next con, send one test alert and check
  the icon on an iPhone and the iPad.
- **Mockups before building**, on the mockups canvas.

### Buy list: where to buy (Dec 24, 2026, mockup A)

- While a flea market is current or the con's hall map has booths, the Buy list splits into **At the flea market** (listings and lowest price on each row, the pick-up time in the heading, **See** opens the listings), **In the exhibit hall** ("Booth 201 · Czech Games Edition", **Map** circles the booth) and **Everywhere else** (**Prices**). Otherwise it's one list, as before.
- The booth comes from the game's publisher (library data) matched to the hall map's directory (`MapService.boothFor`). No hall map, no exhibit hall section (BGG.Spring 2027's map has no hall).
- Tapping a game opens **Where to buy**: the flea and booth cards, then the store searches.
- The flea summary is shared with the game pop-up and My Lists (`saleSummary` in `util/flea-market.ts`).
- Icons: **tag** = flea market, **bag** = Want to buy, **store** (storefront with an awning) = an exhibitor's booth. Don't swap them: the bag on a list row already means Want to buy.

### My Lists: for sale at the flea market (Dec 25, 2026, option A)

- While a flea market is current, list rows with listings get their own line under the players and time: tag icon, "Flea · 2 from $35". Same 5 pt gap as the other lines in the row.
- A **For sale** chip appears after Marked to buy only when some of the list's games are for sale; if the flea market ends while it's picked, the list goes back to All.
- The flea list loads on My Lists only while a flea market is current.
- Stress test (Dec 25, 2026, 320 / 390 / dark / iPad): longest titles with every row element at once (status + Notify, players and time, rating and weight, flea line, Missing pieces + Hot Games tags, Checked in, Liked + Want to buy). Fixed: the flea line sat 9 pt above the next line (now 5, like the rest), prices over $999 had no comma ("$1,239"), and on 320 pt phones the filter chips ran into Select. The row text lines in the floating layout must be blocks (flex / block), not inline-flex, or they pick up extra line height.
- Later ideas: import a BGG wishlist (needs the BGG token on a server, so Firebase functions: hold); a "pay up to" note per game (phone-only, since friends can see Buy list data).

### Motion (Dec 27, 2026)

Rules (Apple HIG Motion, Nielsen Norman Group, Material): motion only when it gives feedback or keeps you oriented; 100–500 ms (most here 150–260 ms); little or none on things you do over and over; never the only cue; Reduce Motion turns movement off (a plain fade or instant), and color-only effects may stay. Tab switches, filters and sorts stay instant on purpose (native iPhone tabs don't animate). No haptics: iPhone web apps can't do them reliably (the switch-input trick was patched in iOS 26.5). All styles: the "Motion" block at the end of `styles.css`.

| # | Effect | Where | Time | Reduce Motion |
|---|---|---|---|---|
| 1 | + to ✓ pop, check draws in | Round List button, only right after a tap (`app.component` marks `.bl-tapped`, capture phase) | 180 ms | off |
| 2 | Messages slide in from their edge, fade out | `ToastService.closing`, `.bl-toast` | 220 in / 160 out | fade only |
| 3 | Soft glow on a watched game's row when it comes back while My Lists is open | `ListsComponent.justBack`, `.bl-just-back` | 1.1 s | stays (color only) |
| 4 | iPad details fade in when another game is picked | `GameSheetComponent` docked, `.bl-pane-fade` | 180 ms | fade only |
| 5 | iPhone: the Popular page slides in, Back slides it out (View Transitions); iPad fades | `util/view-transition.ts` `drill()`, `LibraryComponent.openTop/closeTop` | 300 / 280 ms (was 260 / 220) | off |
| 6 | Pointer hover: light row background (iPad trackpad, mouse) | `@media (hover: hover) and (pointer: fine)` | 120 ms | n/a |
| 7 | Update bar rise now respects Reduce Motion | `.bl-update-bar` | 320 ms | off |

Checked Dec 27 in Chrome (390 and 1376 pt, Reduce Motion on and off): each effect runs and turns off as above. Real iPhone check still to do: the slide in #5 on iOS Safari 18+ (falls back to no animation without View Transitions).

**Round 2 (built Dec 27, 2026, owner's OK on the second mockup):**

| # | Effect | Where | Time | Reduce Motion |
|---|---|---|---|---|
| 8 | Same pop on Notify, Played (box + check draws in), Liked / Not for me; only right after a tap. Want to buy is a switch, its knob already slides | `.bl-tapped` from `app.component` | 180 ms | off |
| 9 | Cards opening (Most played / Popular card, Played section): rows ease down into place. Closing stays instant | `ConPopularComponent.opening`, `ListsComponent.playedOpening`, `.bl-expand-in` | 200 ms | fade only |
| 10 | Segmented controls: the selected pill slides to the tapped option (every `.bl-view-switch`, 2 or 3 options, light and dark) | CSS only (`::before`, `:has`) | 200 ms | instant |
| 11 | "Checked out by shelf" bars grow to their value when the sheet opens | `.out-bar > span` | 300 ms | instant |
| 12 | Hall map opens with a short fade and zoom; the location pin pulses once when it lands (was forever) | `MapViewerComponent` styles | 220 ms / 1 s | fade only / no pulse |
| 13 | Tab bar badges (Library, Events, Alerts, Account) bump when the count goes up while the app is open; not on launch, not when it goes down | `TabBarComponent.bumps` (test in `tab-bar.component.spec.ts`) | 250 ms | off |
| 14 | Loading placeholders → content crossfade on every page that has them | one `MutationObserver` in `app.component` (marks what replaces `.bl-skel` rows with `.bl-fade-in`) | 200 ms | 120 ms fade |

Checked Dec 27 in Chrome at 390 pt, light and dark, Reduce Motion on and off: each runs and turns down as above; the 3-option switch pill lands exactly on its button (240 pt in, 114 wide). Found and fixed while checking: the Popular page slide (#5) runs the page change a moment later, so "See all" on Right now opened Top 100 (anything set after `openTop()` was overwritten); `openTop(id, view)` now sets everything inside the one step, and picking another con while already on the page no longer slides.

**Round 3 (built Dec 27, 2026):**

| # | Effect | Where | Time | Reduce Motion |
|---|---|---|---|---|
| 15 | A row's status pill crossfades when it changes (Out ↔ Available) while you look; Library rows also get the watched-game glow (#3) | `util/return-tracker.ts` (`ReturnTracker`, tests), Library and My Lists | 250 ms / 1.1 s | fade stays (color only) |
| 16 | Closing the Popular / Most played card or the Played section: rows ease up for 150 ms, then go | `ConPopularComponent.closing`, `ListsComponent.playedClosing`, `.bl-collapse-out` | 150 ms | instant |
| 17 | Game pop-up "More" / "Less": the description opens and closes smoothly | `GameSheetComponent.toggleDesc` (Web Animations, height) | 220 ms (was 200) | instant |
| 18 | Game pop-up: More like this slides the next game in from the right, Back from the left | `GameSheetComponent.navDir`, `.bl-nav-fwd` / `.bl-nav-back` | 120 out + 280 in (was 220 in) | fade only |
| 19 | Alerts page: an alert that arrives while it's open glows once (only alerts created after the page opened, so the saved ones loading in don't) | `AlertsComponent.arrived` | 1.1 s | stays (color only) |
| 20 | Popular page: picking another hour crossfades the list | `@for` keyed on the hour, `.bl-swap-in` | 180 ms | stays (fade) |
| 21 | Flea market: a listing that sells while you look turns to its sold look for 2 s, fades out, then goes (with Show sold on, it just stays) | `FleaMarketComponent.lingering` / `leaving` | 300 ms fades | instant |

Checked Dec 27 in Chrome at 390 pt with test data: each runs as above. Found and fixed while checking: the Alerts glow would have lit every saved alert as they loaded in after the page opened; it now only counts alerts created after that.

**Fixed Dec 27, 2026 (owner):** on My Lists, tapping a game under More like this opened it but switched the page behind the pop-up to the Library. My Lists now opens `?game=` itself (`ListsComponent.openGameFromLink`), like the Library and Alerts, so you stay on My Lists, and Back works the same. A game that isn't on the list shows "Add to <list>" (with Undo) instead of Remove (`selectedInList`, `toggleSelected`). From a friends' pick pop-up, the next game opens in My Lists' own pop-up and the friends' one closes. Checked in Chrome: More like this → Root on `/library/user`, Add button; Back → Arcs, Remove button, still `/library/user`.

**#18 reworked (Dec 27, 2026; owner: "a bit quick or not as smooth"):** More like this and Back now play in two parts that read as one move: the current game slides out (120 ms), then the next one slides in (280 ms, was 220 ms) from that side. Back now puts you at your old scroll spot *before* the slide starts (it used to jump there 80 ms into the slide); if late-loading details change the height, it glides the last bit instead of jumping. A second tap during the slide is ignored. Reduce Motion: no slide-out, just the short fade. Checked in Chrome at 390 pt: out 0–120 ms, next game on screen at ~170 ms, fully in by ~420 ms; Back landed on the same spot (706 pt) on the first frame.

**Motion check after the #18 fix (Dec 27, 2026; owner: "check the other animations and apply the same rules"):** what made #18 feel off, as rules for every effect, and what changed:

1. *Nothing should vanish while something else animates in* (give it a short exit). Fixed: the hall map now fades out (160 ms) the way it fades in, instead of disappearing; removing several games in Select mode now fades them like removing one; Undo makes the game glide back into its place instead of popping in (My Lists and Buy list).
2. *Moves across the whole screen need ~300 ms*; small things stay 150–250 ms. Fixed: the Popular page slide (#5) is 300 ms in and 280 ms back (was 260 / 220), with the same curve both ways (Back used to start slow and end fast).
3. *No jumps during or right after an animation* (set scroll and height before it starts). Fixed: Back from the Popular page now puts the Library where you were scrolled before the slide (it used to come back at the top); "More" in a game's description no longer shows the full text for one frame before growing, and "Less" far down a long description keeps its top in view instead of leaving you further down the page.
4. *A second tap during an animation must not do the action twice.* Fixed: friend requests (Accept / Decline / Cancel), the map's close button. Already safe: #16 closing cards, #26 Up next, #18.

Checked and left as they are: #1, #2, #8, #10, #13, #24, #30 (small and quick by design, they're on frequent taps); #4 iPad details (frequent; a quick fade in is right, an exit would slow every pick); #9 / #16 (open 200 ms, close 150 ms, matching); #14, #20 (crossfades); #3, #15, #19, #21 (glows and fades, nothing moves); #22, #23, #25–#29.

Checked in Chrome at 390 pt: Popular Back kept the list at 900 pt on the first frame of the slide (300 ms); the description grew 84 → 483 pt over the frames with no full-height frame first, and "Less" left its top 116 pt below the pop-up's top; the map got `leaving` and its fade, a second tap did nothing, and it was gone after 300 ms. Undo's glide uses the same helper as #22–23 (not triggered here: needs a signed-in list).

Still open from this check: the offline bar's exit (it can't fade out without Angular's animations package or Angular 20's leave animations; listed below).

**Round 4 (built Dec 27, 2026):**

| # | Effect | Where | Time | Reduce Motion |
|---|---|---|---|---|
| 22 | My Lists: a game that changes between available and checked out glides to its new section | `ListsComponent.applyDetail` → `animateListChange` (`util/view-transition.ts`); rows carry `view-transition-name` (`vtName`) | 250 ms | instant |
| 23 | Removing a game (My Lists pop-up "Remove", Buy list ✓): the row fades and the rest close the gap; Undo as before. Waits at most 300 ms for the save, so offline never freezes the page | `animateListChange` | 200–250 ms | instant |
| 24 | Select mode: the pick circles ease in | `app-lists .pick .circle` | 180 ms | off |
| 25 | Friend requests (Accept, Decline, Cancel): the row eases out first, then the answer is saved | `easeOut()` in `FriendsCardComponent` | 200 ms | instant |
| 26 | Up next card: slides down into place, fades when hidden | `UpNextComponent` styles, `dismiss()` | 240 / 180 ms | off |
| 27 | Offline and notice bars slide in instead of popping | `OfflineBarComponent` styles | 220 ms | off |
| 28 | Hall map: + / − zoom buttons glide (pinch and drag stay direct); another floor fades in | `MapViewerComponent.zoomBy` (`.stage.glide`), `switchFloor` (`.floor-in`) | 250 / 200 ms | off |
| 29 | "You won!" prize sheet: one burst of 18 dots behind the heading, under a second | `.bl-burst` in `app.component.html` | 700 ms | none |
| 30 | Event star: the same tap pop as the other toggles | `.bl-icon-btn.star` + `.bl-tapped` | 180 ms | off |
| — | Back to top was already smooth (tab tap, title); the "bring the search box back" scroll now also respects Reduce Motion | `util/scrolled.ts` | — | instant |

Checked Dec 27 in Chrome at 390 pt (temporary test pages for the signed-in screens, then removed): #22 Arcs glided from Available now to Checked out and jumped with Reduce Motion; #23 the Buy list row faded and "Removed Arcs · Undo" showed; #24, #27, #28, #29, #30 run as above. Not triggered in the browser: #26 (needs a starred event starting soon; code reviewed) and #25 (needs real friend requests; helper unit-tested).

**Round 5 (built Dec 27, 2026; the round 4 idea list):**

| # | Effect | Where | Time | Reduce Motion |
|---|---|---|---|---|
| 31 | Offline, Wi-Fi and notice bars slide away when they clear, and the header closes the gap smoothly (it used to vanish and the page jumped up) | `ghostOnRemove()` in `util/view-transition.ts`, `OfflineBarComponent` | 220 ms | fade |
| 32 | Hall map: the place card slides up when you pick a place and down when you close it; the zoom buttons and Map key move with it instead of jumping | `MapViewerComponent` (`.vm-card`, `ghostOnRemove`) | 260 / 200 ms | fade, buttons jump |
| 33 | Hall map: the highlight pill ("Restrooms · 6 here") eases in | `.hl-pill` | 200 ms | fade |
| 34 | iPad list + details: the selected row's highlight fades to the new row | `.bl-row`, `.ev-row`, `.cp-row` background | 120 ms | same (color only) |
| 35 | My Lists: switching to another list fades its rows in (not while loading; the skeleton crossfade #14 covers that) | `ListsComponent.listSwap`, `swapFade()` | 120 ms | same (opacity only) |
| 36 | Events: switching days fades the schedule in | `EventsComponent.selectDay`, `swapFade()` | 120 ms | same |
| 37 | Popular card and page: numbers the 5-minute update changed ("52 checkouts this hour", "31% checked out", Busy level, each game's count) fade up once. Not on first show, not when you switch Right now / This con or the hour | `shared/changed.directive.ts` (`[blChanged]`, `[blChangedKey]`) | 260 ms | fade |

#34–36 are on taps you make often, so they're opacity or color only and 120 ms (the rule: frequent actions get little or no motion). `ghostOnRemove` puts a copy of the removed element back for its exit, because Angular 19 has no leave animations without the `@angular/animations` package.

Checked Dec 27 in Chrome at 390 pt: going offline then online, the header shrank 124 → 77 pt over ~250 ms with no jump at the end; the map card played `card-up`, the zoom buttons' `bottom` transitions, closing left a sliding copy that was gone by 400 ms; the highlight pill played `pill-in`; a day tap on Events faded the rows in for 0.12 s. #35 needs a signed-in list (same helper as #36); #37 has unit tests (no flash on first value or on a view switch).

**Round 6 (built Dec 27, 2026; the round 5 idea list):**

| # | Effect | Where | Time | Reduce Motion |
|---|---|---|---|---|
| 37b | Available / Out pills that the 5-minute update flips while you're looking crossfade, and their color eases. Library rows (results and Recently viewed), My Lists, Popular, friends' picks, the game pop-up, its expansions and More like this. Not when a row shows another game | `[blChanged]` + `[blChangedKey]` (the game's id), `.bl-pill.bl-changed` | 250 ms | same (color and opacity only) |
| 38 | Flea market: listings new since your last visit glow once when the page opens; listings posted while it's open glow when they arrive | `FleaMarketComponent.glow` (`.bl-just-back`, as #19) | 1.1 s | same (color only) |
| 39 | Friends: a request or a new friend that arrives while the card is open eases in and glows once (not the ones already there) | `FriendsCardComponent.arrived`, `.bl-arrive` | 240 ms + 1.1 s glow | fade + glow |
| 40 | Up next: "starts in 12 min" fades up each time the minutes change, so the countdown feels live | `UpNextComponent` kicker, `[blChanged]` keyed on the event | 260 ms | fade |
| 41 | Sign-in / Create account: a wrong email or password shakes the form once, with the message as before (like a wrong iPhone passcode). Not for "Couldn't connect" | `LoginComponent.shake`, `SHAKE_CODES` | 360 ms | none (message only) |

Checked Dec 27 in Chrome at 390 pt: a wrong sign-in (no network here, so the "Couldn't connect" message) correctly did **not** shake at first; after limiting the shake to wrong-entry codes, the 360 ms shake runs only for those. The pills, flea glow, friends and Up next need live data (the flea market isn't in season and there's no network here): built on the same `[blChanged]` and glow code that's unit-tested and checked in rounds 3 and 5.

**#6 checked (cover photo):** the game pop-up's cover already does this: the sharp picture fades in over the small one in 0.2 s at the same crop, so nothing shifts (since Dec 15), and More like this covers do the same. Two places still pop in, shown to the owner in a side-by-side mockup to decide: the full-size cover (tap the cover; a grey box, then the picture appears as it downloads) and the small row pictures (pop in when they load while scrolling).

**#42 Full-size cover (built Dec 27, 2026; owner's pick from the mockup):** tapping the cover shows the small cover right away, enlarged and soft, and the sharp one fades in over it (250 ms) once downloaded while the frame eases from the square to the cover's shape. If the pop-up already has the sharp picture (usual), it shows at once with no small one first. Offline or BGG's image server down: the small one stays with "The sharp cover needs a connection. This is the small one."; no small one either: the game's first letter. Reduce Motion: a 150 ms fade, no resize animation. `GameSheetComponent.coverState` / `coverLoaded`. Checked in Chrome with the image server faked: already downloaded → sharp on the first frame; slow (1.2 s) → small one, then the frame went 350 → 490 pt and the sharp one 0 → 1 over ~250 ms; blocked → small one and the note.

**Round 7 (built Dec 27, 2026; the round 6 idea list):**

| # | Effect | Where | Time | Reduce Motion |
|---|---|---|---|---|
| 43 | Library: "No games match" (and "Not in the checkout library") fades in instead of replacing the rows at once; typing more keeps it still | `.bl-empty.bl-fade-in` | 200 ms | 120 ms |
| 44 | Events: starring an event that clashes with another starred one: "Overlaps a starred event" eases in on both rows, once. Not when a day, filter or page open shows notes that were already there | `EventsComponent.overlapFresh` (`.bl-expand-in`) | 200 ms | fade |
| 45 | Row pictures that arrive late (more than 120 ms after the row: not saved on the phone, slow connection) fade in; saved covers draw with the row, so seen lists don't flicker | `ThumbComponent.loaded` | 160 ms | 100 ms fade |

Checked Dec 27 in Chrome: two starred events made to overlap → both notes played `bl-expand-in`; an empty result played `bl-fade-only`. #45: saved covers and pictures already shown skip it (`warm`, 120 ms rule), so the covers fix above isn't undone.

**Round 8 (built Dec 28, 2026; the round 7 idea list):**

| # | Effect | Where | Time | Reduce Motion |
|---|---|---|---|---|
| 46 | Library › Recently viewed: the game you opened glides to the top when you close its pop-up (phone); while the pop-up is open the list keeps its order. iPad (list beside the details): glides right away | `LibraryComponent.recentFrozen`, `animateListChange`, rows named `r-rv-<id>` | 250 ms | instant |
| 47 | Account › Game covers offline: when every cover is saved, the box icon turns into a check with a pop | `.covers-icon` + `[blChanged]` | 220 ms | fade |
| 48 | Popular card, page and hour sheet: "No checkouts yet this hour / this con" fades in | `.bl-fade-in` | 200 ms | 120 ms |

Checked Dec 28 in Chrome: with 3 recently viewed games, opening the last one kept the order while the pop-up was open; closing it started a `list` transition and it moved to the top. #47 and #48 reuse tested pieces (`[blChanged]`, `.bl-fade-in`); the empty Popular lines didn't show with the test data.

**Round 9 (built Dec 28, 2026; the round 8 idea list):**

| # | Effect | Where | Time | Reduce Motion |
|---|---|---|---|---|
| 49 | Library › Recently viewed "Clear": its heading, rows, the grey band and the "All games" heading fade and close up, then the list clears | `LibraryComponent.clearRecent` (Web Animations) | 220 ms | instant |
| 50 | Pop-ups: the flea market listing's Save and the game's Notify me pop their icon when turned on, like the row toggles (the flea row's Save already did: it's a `.bl-add`) | tap marker in `app.component.ts`, styles.css round 9 | 180 ms | none |
| 51 | Game pop-up: the main button's words ("Add to …" / "Remove from …") fade up when they change after a tap | `.bl-btn-label` + `[blChanged]` keyed on the game | 260 ms | fade |

Checked Dec 28 in Chrome: Clear on 2 recently viewed games: the first row went 64 → 30 → 7 → 2 pt over ~200 ms, then the list was empty. #50–51 reuse the tap pop and `[blChanged]`, both tested before.

**Round 10 (built Dec 28, 2026):**

| # | Effect | Where | Time | Reduce Motion |
|---|---|---|---|---|
| 52 | Account › Appearance and Reminders for starred events: the orange highlight slides to the picked option, like the other switches. (Popular's Right now / This con already slid: it's a `.bl-view-switch`, #10.) | `.segmented::before` in `AccountComponent` (2–5 options, `:has`) | 200 ms | instant |

Checked Dec 28 in Chrome: Appearance (3 options), tapping the next one: the highlight moved 0 → 92 → 107 pt over ~200 ms and ended on the tapped option (≤1.5 pt off: the border).

**Round 11 (built Dec 28, 2026):**

| # | Effect | Where | Time | Reduce Motion |
|---|---|---|---|---|
| 53 | Hall map: the floor picker's orange highlight slides up or down to the picked floor (with the floor fade, #28) | `.floors::before` in `MapViewerComponent` | 220 ms | instant |

Checked Dec 28 in Chrome: 3 floors, from the 2nd to the 3rd: the highlight went 48 → 82 → 96 pt and ended on the tapped floor.

**Round 12 (built Dec 29, 2026; owner's UI/UX tips, interactive mockup):**
Tips checked against our rules: pulse on success, expand in place, frequency of use, Fitts, Doherty (<400 ms) were already rules here; Hick's law kept with its limits (it holds for equally likely, simple choices; search, grouping and A–Z sections are how the Library handles 8,000+ games). New from the tips:

| # | Effect | Where | Time | Reduce Motion |
|---|---|---|---|---|
| 54 | Hall map: dragging past the edge follows with growing resistance (like iOS scrolling) instead of a hard stop; on release it glides back | `MapViewerComponent.apply(rubber)`, `dragRaw`, `settleRubber` (glide #28) | 250 ms back | hard stop as before |
| 55 | Pop-ups that don't scroll: pulling up stretches a little with resistance and springs back (the gap below is filled with the sheet's color); pop-ups that scroll keep Safari's bounce | `SheetComponent.listenForSwipe` (`up`) | 320 ms back | none |
| 56 | Icon swaps after a tap (+ → ✓, bell, bookmark, star): the old icon blurs and shrinks away while the new one comes into focus. Replaces the pop on those (#1, #30, #50), one effect per tap; icons changed by data don't move | `IconComponent.morph` (`.bl-tapped`) | 180–220 ms | 120 ms crossfade |
| 57 | Hall map: highlighting a place type from the Map key dims the floor plan, rooms and booths so the picked icons stand out (still readable and tappable) | `.stage.focus` | 250 ms fade | same (opacity) |
| 58 | "You won!" prize sheet: opens with a circle wipe from the bottom instead of the slide (once-a-con moment; every other pop-up slides as before) | `SheetComponent` `entrance="wipe"` | 450 ms | appears at once (like all pop-ups) |

Checked Dec 29 in Chrome: map dragged right past its edge followed 88 → 120 → 127 pt (resistance) and glided back to 90 after release; a short pop-up pulled up 20/60/120/200 px moved 9/21/31/39 px and sprang back; with Restrooms highlighted the floor plan and rooms were at 40 % and the icons at 100 %, back to 100 % after; the prize sheet opened with the 450 ms `clipPath` wipe; icon morph unit-tested (a tap leaves a fading copy of the old icon; a data change doesn't).

**More motion ideas (to work on; found while building rounds 11–12):**
- [ ] Flea market listing: "More" / "Less" on a long description opens and closes smoothly (same as the game pop-up's, #17) instead of jumping.
- [ ] Game pop-up: "+3 more" on the type chips and "Show all" on the expansions and series lists open smoothly (same height animation as #17) instead of jumping.
- [ ] Hall map: switching between the map and the list of places (top-right button) crossfades instead of swapping at once.
- [ ] Real-device check on iPhone and iPad (Safari): #5, #10, #12, #14, #17, #18, #22, #23 (view transitions and height animations); and that nothing feels slow on an older iPhone, especially #22–23 on a long list.
- [ ] More drill-ins for #5 if pages get added (e.g. a full flea market listing page); keep tabs, filters and sheets out of it.

### Design research builds (Dec 29, 2026)
From the owner's UI/UX tip list, researched against design standards (NN/g, Apple HIG, Material, W3C; full write-up in the "BGG Library: UI/UX and design tips, researched" doc), interactive mockup, then built:

| # | Change | Where |
|---|---|---|
| 1 | Every "nothing here" gives the next step: events (Show all events / Clear search and types), prototypes and exhibitors (Clear search), flea "Nothing saved yet" (Show all listings), envelopes (Browse listings). Empty states that only explain (No news yet, No schedule yet) stay as they are | `events`, `flea-market`, `flea-envelopes` templates |
| 2 | Visible labels on the single fields (badge number, new list name, rename / share list, friend code): placeholders disappear while typing. Buttons say what they do: Save badge number, Create list, Save name, Share list, Add friend | `.bl-field-label`; `prize-card`, `list-picker-sheet`, `lists`, `friends-card` |
| 3 | Headings balance their lines (no last word alone); paragraphs use `text-wrap: pretty` where supported | `styles.css` |
| 4 | Long reading text stops at 34em (about 65–70 characters) on wide iPad pop-ups and panes | `.desc`, `.fm-desc`, `.bl-con-html` |
| 5 | Library rows: shelf, copies count and weight score medium instead of bold (title and pill stay bold) | `.bl-shelf`, `.bl-copies`, `.bl-weight` |
| 6 | Layered, warm-tinted shadows (black in dark mode) on toasts, the shelf slider letter, pop-ups, the iPad dialog and the hall map controls | `--bl-shadow-float/control/up/dialog` |
| 7 | The X in a search field fades the words out (150 ms, color only, also with Reduce Motion), then clears; double tap safe | `fadeClear()` in `util/view-transition.ts` |

Fixed after the owner's iPhone check (Dec 29): the search X now focuses the field during the tap itself, so the keyboard stays up (iPhone ignores a focus() that comes 150 ms later); the #56 icon swap's fading copy sat in the top-left corner of the List button's circle instead of over the icon, and a quick add-then-undo could make it jump (copy now placed over the live icon; a second tap replaces the first copy); "Sponsor" in the Shop list's booth box spilled out in capitals, now "Sponsor" in normal case.

Fixed at the same time: since round 12 (#56) the search field's magnifier and X sat below the field, because the icon wrapper had become the positioning box. `IconComponent` is now positioned only while its morph runs.

Rules kept from the research: sentence case (a choice; Apple itself uses title case on iOS buttons); grays tinted toward the brand orange, not blue; button text 15–17 pt in 44 pt buttons (no "half the height" standard). Still to do: shared cover transition (row cover grows into the pop-up cover, soft cover first, sharp one fades in after landing; mockup shown Dec 29; not built yet, needs a real-iPhone check of view transitions).

**Motion tips, second list (Dec 29, 2026; researched: Emil Kowalski, Material, Apple WWDC23 springs):** already followed: ease-out entrances / ease-in-out on-screen moves, exits shorter than entrances (pop-up 380 → 240 ms), no bouncy springs, drags follow the finger 1:1, pulse on success, icon blur crossfade, rubber band, mask reveals. Not used: dropdown / popover rules (the app has bottom pop-ups, not popovers), 30 ms row stagger (lists reload on every search; frequent = no motion). Built:

| # | Effect | Where | Time | Reduce Motion |
|---|---|---|---|---|
| 59 | Buttons, chips and icon buttons shrink to 0.97 while pressed | `.bl-btn`, `.bl-chip`, `.bl-icon-btn` `:active`; empty passive `touchstart` in `AppComponent` so iPhone Safari shows `:active` | 100 ms in, 160 ms back | off |
| 60 | Switch knob stretches 12 % toward the middle while pressed, like iOS switches | `.bl-switch::after` | 150 ms | off |

Next: shared cover transition (#8 of the design research) with a slight arc, since it is the one diagonal move (Material: single-axis moves stay straight).

**Shared cover transition: tried and removed (Dec 29, 2026).** Built (row cover flying into the game pop-up), then removed at the owner's request after the iPhone check: the pop-up already shows the small cover and fades to the sharp one, so a second cover flying in on top looked off. Apple's guidance agrees it suits large cells more than 52 px rows. Don't bring it back.

**Pop-up slide polish (Dec 29, 2026; owner: "make sure it looks smooth to the human eye and when it closes"):** closing is a standard ease-in-out (`0.4, 0, 0.2, 1`, 320 ms, a little shorter than the 380 ms opening). Tried first: the old ease-in waited a beat before leaving; the iOS drawer curve (`SETTLE`) at 280 ms moved almost all the way in ~100 ms and the owner found it too fast. No page transition (`animateListChange`) may start while a pop-up is open or closing (`sheetMoving()`, body class `bl-sheet-closing`): on the Library, the Recently viewed glide (Motion 46) started as the pop-up closed and its snapshots blended the header with the rows (owner's screenshot); it now runs 380 ms after the close. after a swipe down the rest of the slide is shorter in proportion (min 160 ms) so it keeps the finger's speed; the background fades with it; `will-change: transform` only while the pop-up moves so the slide starts on the GPU. Measured in Chrome (normal CPU): closing drops no frames and is mostly gone within 0.1 s. `LocalSearchService` now indexes copies by name once per list (`copiesByName` scanned all ~8,000 games per call; also called in a loop on the Library page), and that index and the id index are reset when a new list loads.

### Design round 2 (Dec 29, 2026; researched in the "UI/UX and design tips" doc, mockup approved)
| # | Change | Where |
|---|---|---|
| 1 | Dark mode: pop-ups and the iPad dialog one step lighter than the page (`#23211f` on `#191817`; fields `#2f2c29`), as Apple's elevated colors; the iPad side pane stays page-colored | `:root[data-theme="dark"] .bl-sheet:not(.docked)` redefines `--bl-surface` / `--bl-field` |
| 2 | Nested corners follow inner = outer − padding: Library switch 8 px (was 9), Account switch 8.5 px (was 10), news strip posts 2 px (was 10) | `styles.css`, `account.component.ts` |
| 3 | Hairlines are see-through (`--bl-hair` rgba): identical on white, a shade of the card's own color on tinted cards and pills | `styles.css` tokens |
| 4 | `dvh` for the full-size cover (75dvh) and the not-found page (100dvh), with `vh` fallbacks | `game-sheet`, `page-not-fount` |
| 5 | "3 of 8 played · 5 to go" with a bar at the top of a list (goal-gradient effect); one per game like the rows, from 2 games up, "All played!" at the end | `ListsComponent.progress` |

Kept on purpose: ratings sharing stays on by default (owner, Dec 29). Ideas from the laws, not built: end-of-con recap (already in the to-do list).

**Six more UX laws (Dec 29, 2026; owner's videos, researched):** built the **law of closure** fix: More like this cards size to the row (`clamp(96px, (100cqi − 10px) / 3.33, 128px)`, `container-type: inline-size` on `.like`) so three show and the fourth peeks about a third on 375–430 pt iPhones (was 3 cards fitting almost exactly, 4 % of the next showing, so the row looked like the whole set); 320 pt shows 2 and most of the third. Already right: figure-ground (the pop-up backdrop drops the page from ~17:1 to ~5.6:1; 2.5:1 would need ~70 % black, too heavy), banner blindness (a prize win comes as a pop-up and a notification, not only a banner), Parkinson's law (badge, search, list and con remembered), choice overload (search and a few chips; note a 50-experiment meta-analysis found the average effect near zero). Uniform connectedness: no multi-step flows to join.

**Fix (Dec 29, owner):** opening a game from More like this reused the same row, so the new game's More like this opened already swiped to the end; every sideways row in the pop-up (More like this, chips) now starts at its beginning for each new game (`resetOnNewGame`). Second fix after the iPhone check: Safari re-snapped the row to the card it was last snapped to when that game was also in the new list (it opened on the 3rd card), so the rows reset again after the new cards are drawn, with scroll snapping paused for that moment (`resetRowsAfterRender`). Checked: row swiped to 761 px → 0 px after opening a game from it.

**Coverage pass (Dec 29, 2026; owner asked whether today's changes reach every part of the app):** the app-wide ones did; four gaps fixed: (1) hall map search "No rooms or exhibitors match" now has a Clear search button; (2) 0.97 press on choice buttons (`.bl-option`), the list / con / hour fields (`.bl-list-switch`), the game pop-up's tag chips and the hall map's buttons (zoom, Map key, More places, chips, icon buttons); (3) rows show a light gray while pressed, like iPhone list rows (`--bl-press`; game rows via `:has(> .bl-row-open:active, > .bl-row-main:active)`, event rows, Shop, guide, news, prototype and friend rows, pop-up choice rows); a button inside a row keeps its own effect and doesn't light the row; (4) dark mode: the hall map's place card and Map key panel use the lighter pop-up surface. Then (owner's screenshot): in dark mode the map's floating controls (floor picker, zoom, Map key, More places) sit two steps up (`#2f2c29`) and unselected filter tabs one step up (`#23211f`); they used the page color and blended into the dark map. The hall map's Map key and More places panels now open and close like the other pop-ups (they appeared and vanished at once): slide up 380 ms on the iOS curve, slide down 320 ms ease-in-out via `ghostOnRemove` (now takes an easing), background fading with them; a fade with Reduce Motion. Measured: open y 700 → 219, close 219 → 843 in 320 ms. Not audited exhaustively: nested corners beyond the three fixed in design round 2.

### In-app messages and alerts (Dec 24, 2026)

- One message at a time; the rest wait in line (`ToastService`). Before, a new message replaced the one on screen.
- "Is back" alerts stay until View, × or a swipe, because they have an action (Material: messages with an action don't time out). Short confirmations still close after 4 s.
- Game alerts close together combine: "3 games are back · Arcs and 2 more · View" (opens the Alerts tab).
- A confirmation like "Added to list" goes in front of a waiting game alert, which comes back after it.
- The countdown pauses while the message's buttons have keyboard focus (iPad keyboard).
- With the app on screen, the app's own check shows only the in-app message, no phone notification (Apple: handle notifications gracefully in the foreground). The server's push can still show a banner while the app is open: Safari and Chrome require every push to show a notification, or they cancel the subscription.

### Add to Home Screen steps (checked Dec 24, 2026)

`InstallService.helpFor()` picks the steps from the browser (tests in `install.service.spec.ts`); `app-install-steps` shows them on Account and in the "Show me how" sheet.

| Browser | What it shows |
|---|---|
| Safari, iPhone and iPad | Share (or ••• then Share on iOS 26's compact layout) › Add to Home Screen › keep Open as Web App on › Add. One set of steps for every iOS version, because iOS 26 Safari freezes the iOS version in its user agent (reports 18_x); only the `Version/` part is real. |
| Chrome on iPhone (`CriOS`) | Share icon in Chrome's address bar › Add to Home Screen › Add. Also gets the notifications install card on My Lists. |
| Android Chrome or Edge, install event sent | Real Install button, plus the menu steps under it. |
| Android Chrome, no event (dismissed or not offered yet) | ⋮ › Add to Home screen (or Install app) › Install. |
| Samsung Internet | ☰ (bottom right) › Add page to › Home screen, or the Install icon in the address bar. Samsung Internet 27+ reportedly stopped sending the install event, so Galaxy users rarely get the button. **Test on a real Galaxy phone before the con.** |
| Firefox for Android | ⋮ › More › Add to Home screen (or Install). No install event at all. |
| Inside Instagram, Messenger, Discord… | Open the link in Safari or Chrome first. |
| Computers without an install event | No card. |

The Account card has no "Not now": it stays until the app is installed, because without it people lose notifications (iPhone), offline use and saved bells. Phones that tapped the old Not now see it again.

Browser menus change their wording often; recheck these steps before each con.

## Getting started

Requirements: **Node 22** (same as the server functions), npm, and the Angular CLI that comes with
the project (`npx ng …`). The Firebase CLI is only needed for server work.

```bash
npm install
npx ng serve            # http://localhost:4200, uses the friend's production Firebase (environment.ts)
npx ng serve --configuration fork   # same, against this fork's test Firebase (bgg-library-test)
```

`localhost` is an authorized sign-in domain in both Firebase projects, so email/password sign-in
works locally. The service worker is off in development (`isDevMode()`), so offline behaviour and
the update bar can only be tried on a production build.

## Configuration

| What | File | Notes |
|---|---|---|
| Firebase project | `src/environments/environment*.ts` | `environment.ts` / `.prod.ts` = original project `bgg-library`; `environment.fork.ts` = `bgg-library-test`. The web API key in these files is public by design; access is controlled by `firestore.rules`. |
| Convention dates and library hours | `src/app/config/conventions.ts` | Fallback values. At startup the app looks up current conventions on Tabletop.Events (`service/convention-sync.ts`) and keeps a copy on the phone. Per-year exceptions go in `CONVENTION_OVERRIDES`. |
| Venue map | `src/app/config/venue-maps.ts` + `public/maps/` | Generated; see [scripts/venue-maps/README.md](scripts/venue-maps/README.md). |
| Push key (public half) | `src/app/config/push.ts` | The private half is a Firebase secret (`VAPID_PRIVATE_KEY`), never in the repo. |
| Offline caching | `ngsw-config.json` | What the service worker saves; see [ARCHITECTURE.md](ARCHITECTURE.md#offline). |
| Database rules and index | `firestore.rules`, `firestore.indexes.json` | Deploy these **before** app code that needs them. |

## Keeping library data fresh

The on-phone search and shelf browsing use lists built ahead of time (Tabletop.Events can't filter
by shelf, and its name search took 11–60 s at con time). Availability is never stored there; it's
always fetched live.

```bash
npm run shelves   # downloads every game (~91 requests, a few minutes), rewrites public/shelves/
```

Run it, then build and deploy, **the night before the con and once mid-con** (the library adds
games right up to and during the convention). Games added after the last run still appear in
Tabletop.Events' own search; they just aren't instant until the next refresh.

### BoardGameGeek data

Ratings, weight, rank, "best with", categories / mechanics, expansions, descriptions, age,
language dependence and full-size covers come from the BGG XML API, downloaded by
`scripts/bgg-ratings.mjs` into `public/bgg/` (`ratings.json` loads at start for the
filters and sorts; `details/0–31.json` load when a game is opened). Phones never call BGG.

- Refresh **before each con** (numbers drift slowly; new library games need it): GitHub →
  Actions → **BGG ratings (manual)** → Run workflow. About 36 minutes (8,400 games, 20 per
  request, 5 s apart, as BGG asks); it commits the files and starts the deploy itself.
- Test without saving: same workflow, fill in "test_ids" (e.g. `13,174430`) and read the log.
- Search rows now carry the BGG id (`npm run shelves`), which joins them to the BGG file.
- The same workflow then rebuilds the search and shelf lists (`build-shelf-index.mjs`), filling
  any player count or play time the library left blank with BGG's box numbers (hand corrections
  in `src/app/util/game-corrections.ts` still win). So one button refreshes both before a con;
  `npm run shelves` alone still works for a quick mid-con refresh.
- Added Dec 15 (second round): "Highest rated" uses BGG's **Geek rating** (fair to games with few
  ratings); the pop-up shows the rank within a kind ("#32 in Party Games", overall rank under
  it), "players say 10+" next to the box age, the game's **series in the library** (and "More
  like this" skips that series), and flags a weight from fewer than 3 votes (also left out of
  the Weight filter).
- Sharper list pictures (Dec 16): BGG's 150×150 thumbnail (5–13 KB) replaces Tabletop.Events'
  100×100 one when it's the same picture (95% of games). BGG has no other size short of the
  original, and its links are signed per size, so 150 px is the ceiling without re-hosting
  images. Kept in `data/bgg-thumbs.json` (not shipped) and written into the search / shelf lists;
  live records get it by picture number (`LocalSearchService.sharperThumb`).
- Where it shows: Library chips **Rating** (8 / 7.5 / 7 / 6.5 and up; 30+ ratings only), **Weight** and **Type**, "Only games best at this count" in
  Players, sorts **Highest rated** and **BGG rank** (all filtered on the phone; Tabletop.Events
  can't), ★ rating on each row, and in a game's pop-up: rating with its count, weight, rank,
  "Best 3–4" under Players, About (description, age, year, designer, reading warning),
  type chips (tap one = Library filtered to it), expansions in the library with shelves, "needs
  the base game" on expansions, More like this, and the full cover (tap the box picture). The pop-up cover itself swaps in BGG's original once loaded (same picture only; list rows keep the 100 px one).
- **Covers offline (Dec 27, 2026; owner's choice "A with B as an extra button"):** each deploy
  copies BGG's 150 px cover of every library game to the site as `thumbs/pic123.png`
  (`scripts/mirror-thumbs.mjs`, the "Covers for offline use" step in `deploy-pages.yml`), byte
  for byte: BGG's XML API terms allow displaying the data but not modifying it, so the files
  aren't resized or recompressed. The folder is kept in the Actions cache, so only new games'
  covers are downloaded; if BGG's image server doesn't answer (first 30 fail) the step skips the
  rest and the deploy goes on. Why copies: pictures from BGG's own server can't be saved on a
  phone efficiently (the browser hides their contents, and Chrome counts each one as ~7 MB of
  storage), so they showed the first letter offline.
  - Rows, cards and the pop-up's small cover use the copy first (`CoverCacheService.local`,
    `ThumbComponent`), then BGG's server, then Tabletop.Events' link, then the letter. The
    copies are turned on only when `thumbs/info.json` loads (remembered for offline starts), so a
    build without them never asks for missing files.
  - The service worker (`public/bl-sw.js`, cache `bl-covers`) saves each copy shown; the app asks
    with `?ngsw-bypass` so Angular's worker leaves them to it (Angular rewrites its whole list of
    saved entries after each one, too slow for 8,000+).
  - **A (automatic):** every cover you've seen, plus the covers of every game on all your lists
    (`ListsComponent.keepListCovers`), your Buy list and your alerts (`AppComponent.keepMyCovers`),
    saved in the background, 3 at a time, only with a signal. Usually 1–3 MB.
  - **B (Account › Game covers offline › "Save all covers"):** every library cover, 6 at a time,
    with progress and Stop; "Remove saved covers" clears them. Size from `info.json` (about 9 KB
    each). Stops by itself without a signal.
  - Checked Dec 27 (production build, fake covers, BGG's server blocked): online, all 12 rows on
    screen used the copies; after going offline and reopening, the same 12 showed (before: 12
    letters); "Save all covers" saved 8,387 of 8,387 in ~30 s on a fast local connection.
  - **New games and changed covers:** covers reach the site when the shelf lists are refreshed
    (Actions → BGG ratings, which starts a deploy); only covers not in the Actions cache are
    downloaded (cache key = the game list's hash, so one 75 MB cache entry per list change, not per
    deploy). On the phone: covers are saved by picture number, so a changed cover is a new file;
    each start counts saved vs. the library and deletes covers no longer in it. If you chose "Save
    all covers", the new games' covers are saved by themselves next time the app opens with a
    signal; the button only ever downloads what's missing ("Save 12 new covers (about 1 MB)" after a
    stop). Games added to the library *between* shelf refreshes aren't in the list yet, so they use
    BGG's server (fine online, letter offline) until the next refresh.
  - First real deploy (Dec 27): 8,387 covers, 74.2 MB, 0 failed, 53 s. Checked again after the
    change above (production build, fake covers): Save all → 8,387 of 8,387; then 5 covers taken
    off the phone (as if 5 new games) and 1 that's no longer in the library added; reopening saved
    the 5 by themselves and deleted the old one (8,387 again).
  - **Fixed Dec 27 (owner: "covers are blank and take a bit to load" on a fresh open):** the
    Library draws a quick list from the saved game list, then redraws it when live statuses
    arrive, and the redraw rebuilt every picture (blank, then load again); the first rows also
    waited for the browser's "near the screen" check. Now a picture already shown in this visit is
    drawn at once on a redraw (`CoverCacheService.markShown` / `ThumbComponent.warm`: no lazy wait,
    no async decode), and the first 10 rows of each list load right away. Checked in Chrome with
    the CPU slowed 6×: before, both draws had a blank frame for every row; after, covers were on
    the first frame of both.
  - **Fixed Dec 27, late (owner's iPhone screenshot: every cover blank on a fresh open after
    Save all):** couldn't run Safari here, so fixed the likely causes: (1) all 8,387 covers were in
    one cache, and Safari reads a cache's whole list when it opens it; they're now split into 64
    caches by picture number (`coversCacheFor`, same split in `bl-sw.js`), ~130 each; covers in the
    old single cache are moved once in the background, no download, and the service worker looks
    in the old one until then; (2) the app counted every saved cover (`cache.keys()`, which Safari
    is known to be slow with) on every start: now only when the Account card is open, or when the
    library changed and "Save all" was chosen; background saving waits 6 s after opening;
    (3) the service worker opened the cache for every picture: now once per cache; (4) safety net:
    a saved copy not drawn after 2.5 s with a signal switches to BGG's server, so a row is never
    left blank. Checked in Chrome: an old single cache of 8,387 moved into 64 (8,387 after), covers
    showed offline during the move, Account counted 8,387.
  - [ ] On iPhone and iPad: open once online, then Airplane Mode → covers still show; try Save all on Wi-Fi.

## Deploying

**Never run `npm run deploy`.** That script publishes to the *original* repository's site.

**Normal way (since Nov 2026): push to `feature/redesign`.** GitHub Actions does the rest:

| Workflow | Runs | Does |
|---|---|---|
| `deploy-pages.yml` | every push to `feature/redesign` (not for `.md`-only or server-only changes) | [Checks](#checks-before-deploy), then builds `production,fork` and publishes to `gh-pages`. About 2 minutes. |
| `deploy-firebase.yml` | by hand (Actions tab → Run workflow, or `gh workflow run deploy-firebase.yml --ref feature/redesign -f target=functions`) | Checks the functions load, then deploys `firestore` rules, `functions`, or both, using the `FIREBASE_SERVICE_ACCOUNT` secret. |
| `read-logs.yml`, `tte-lookup.yml`, `prize-posts.yml` | by hand | Read function logs, look up library copies on Tabletop.Events, list prize posts. |

Manual workflows also need a copy on `main` for GitHub to show the Run button. All workflows are
guarded with `if: github.repository == 'Bryant1092/BGGLibrary'`.

**By hand (fallback),** from **PowerShell** (Git Bash rewrites `/BGGLibrary/` into a Windows path and
produces a blank page):

```powershell
$out = "$env:TEMP\bgglibrary-build"
$ms  = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()

# 1. Build against the fork's Firebase, stamped with the build time (shown on Account as "Version …").
npx ng build --configuration production,fork --base-href=/BGGLibrary/ --define "BUILD_TIME=$ms" --output-path="$out"

# 2. STOP here if the build printed any ERROR. Publishing after a failed build publishes an
#    empty folder and takes the site down. Then check the base href (a wrong one = blank site):
Select-String -Path "$out\browser\index.html" -Pattern '<base href="/BGGLibrary/">'

# 3. Keep files byte-for-byte (otherwise git turns CRLF into LF, the service worker's
#    file hashes stop matching, and offline mode silently switches off).
Set-Content -Encoding ascii -Path "$out\browser\.gitattributes" -Value '* -text'

# 4. Publish to the fork's gh-pages branch.
$env:CACHE_DIR = "$env:TEMP\bgglibrary-ghpages-cache"
npx ng deploy --no-build --dir="$out\browser" --repo=https://github.com/Bryant1092/BGGLibrary.git
```

GitHub Pages takes about 30 seconds to publish. Open phones then show **"A new version of the app
is ready · Update"**.

Order matters when a change needs new database rules or server code:
1. `firebase deploy --only firestore` (rules and index)
2. `firebase deploy --only functions` (if the server changed)
3. Build and deploy the app

## Checks before deploy

Added 2026-11-20 in **gentle mode** (the con was on, so a stuck deploy was the bigger risk).
Lint and unit tests became **blocking** in the Dec 15, 2026 audit; only the security audit still
reports without blocking (it needs the Angular upgrade first).
The `checks` job in `deploy-pages.yml` runs first; the deploy only starts if it passes.

| Check | Command | Blocks the deploy? |
|---|---|---|
| Lint (TypeScript + templates, incl. accessibility rules) | `npm run lint` | **Yes**: every rule is an error (0 warnings since Dec 15, 2026). No `any`: loose Tabletop.Events JSON is typed in `src/app/model/tte.model.ts`. |
| Build (TypeScript `strict`, `strictTemplates`) | `ng build` in the deploy job | Yes |
| Functions syntax | `node --check functions/index.js` | Yes (and `deploy-firebase.yml` also checks the file loads) |
| Functions tests | `node --test "functions/test/*.test.js"` | Yes (18 tests: bells on any copy, play-time bands and log) |
| Script tests | `node --test "scripts/test/*.test.mjs"` | Yes (since Dec 16, 2026): 5 tests for scoring the play-time guesses (no peeking at later returns, scorecard, tuning) |
| Unit tests | `npx ng test --watch=false --browsers=ChromeHeadless` | **Yes** (since Dec 15, 2026): 151 tests, all passing, covering prize parsing and deadlines, library hours and due times, status wording during desk outages, filters, notification titles, `BggService` sharing, row wording, dining hours, BGG helpers and the 404 page |
| Security audit of dependencies | `npm audit --omit=dev --audit-level=high` (app and `functions/`) | **No, report only**: on 2026-11-20 the app had 25 known issues (2 critical, 9 high) and the server 8 moderate. Dec 15, 2026: 16 (1 critical, 10 high) after the safe fixes and Angular 19.2.25; the rest need Angular 20+ and Firebase 12+ |

**Secrets** are not checked by the deploy: GitHub **secret scanning with push protection** is on
for this repo and rejects a push containing known key formats before it lands. Real secrets live
only in Firebase secrets (`VAPID_PRIVATE_KEY`) and GitHub Secrets (`FIREBASE_SERVICE_ACCOUNT`).
The Firebase web `apiKey` in `src/environments/` is public by design; `firestore.rules` is what
protects people's data.

Run `npm run lint` before pushing; `npx eslint --fix` fixes some warnings automatically.
Selector prefixes: `app-` for screens and features, `bl-` for small shared pieces (`bl-icon`,
`[blInView]`). See [After the convention](#after-the-convention) for making the checks strict.

## Server jobs (Cloud Functions)

All in `functions/index.js`; details in [ARCHITECTURE.md](ARCHITECTURE.md#server-jobs).

| Function | When | Does |
|---|---|---|
| `checkWatchedGames` | started every 1 min; looks every 10 s from 8 AM to midnight during a con (every 30 s while Tabletop.Events is slow; since Dec 16, 2026) | "Game is back" push for bells; event reminders. Library part paused 2–7 AM Dallas time and between cons. |
| `checkPrizeDrawings` | started every 2 min: prize news every run 5 PM–midnight, every 30 min otherwise; "Most played" and play times every 10 min | Prize-drawing win alerts by badge number; tracks "Most played this con" and this con's average time out / on the shelf per game, plus time bands from Dec 16, 2026 (`meta/conPlayTimes`, `functions/play-bands.js`). Saved after each con with `scripts/save-con-times.mjs`. |
| `syncWatchIndex` | on each bell change | Keeps the one-document bell summary (`meta/watchIndex`) in step. |
| `capBilling` | when the budget publishes to the `billing-cap` topic | Turns billing off at $0.50 for the month (see "Spending cap"). |

```bash
cd functions && npm install && cd ..
firebase functions:secrets:set VAPID_PRIVATE_KEY   # once per project (paste the saved copy, see below)
firebase deploy --only functions
```

The project must be on the **Blaze** plan for scheduled functions (usage stays inside the free
allowance; a $1 budget alert is set). See [After the convention](#after-the-convention).

## Testing

- `npx ng test` runs the Karma unit tests (90, all passing; `util/*.spec.ts`, `service/*.spec.ts`, the guards and the 404 page). They use this con's real cases (two prize tables in one post, 1:27 PM → 5:27 PM due time, the Nov 19 outage wording) and pass in any time zone. They
  block deploys since Dec 15, 2026; see [Checks before deploy](#checks-before-deploy).
- `npm run lint` runs ESLint (angular-eslint) on TypeScript and templates.
- Features were verified end to end on the live test site with Playwright scripts driving WebKit in
  iPhone mode, checking results against the real data (Tabletop.Events, Firestore), not just the
  screen. Those scripts aren't in the repo; the approach is described in
  [ARCHITECTURE.md](ARCHITECTURE.md#testing-approach).
- **Signed-in features without real accounts** (added Dec 16, 2026): the app can run against
  Firebase's local emulators, so lists, bells, likes and friends can be tested with throwaway accounts
  that exist only on your computer (the `demo-bgglibrary` project id never reaches a real project;
  the real `firestore.rules` apply). Needs Java 11+.
  ```bash
  npx firebase-tools emulators:start --only auth,firestore --project demo-bgglibrary   # ports in firebase.json
  npx ng build --configuration production,emulators --base-href=/                     # then serve dist/ on localhost
  ```
  The emulator setup is `src/environments/environment.emulators.ts` and `USE_EMULATORS` in
  `app.config.ts`; every other build is unaffected. Server jobs (Cloud Functions) aren't emulated.
- Things only a real iPhone can confirm: push notifications, Home Screen install, and reopening the
  app in Airplane Mode.

## Troubleshooting

Start from what you see, then check the place listed.

| Symptom | Likely cause | Where to look |
|---|---|---|
| Blank white page after a deploy | Wrong base href (built from Git Bash) | `<base href>` in the built `index.html`; rebuild from PowerShell |
| Works online but not offline; Account never says "Ready offline" | Service worker degraded: file hashes don't match (line endings) or a file failed to download | Open `/BGGLibrary/ngsw/state` on the site: `Driver state` must be `NORMAL`. Redeploy with step 3 above |
| Old version keeps showing | Phone hasn't fetched the update yet | Account → **Check for updates**; the bar waits while the "New from BGG" message is open |
| Search finds nothing for a brand-new game | Search list older than the game | `npm run shelves`, rebuild, deploy (Tabletop.Events' own search still finds it) |
| Statuses stuck on "Checking…" / "Wi-Fi is struggling" | Tabletop.Events slow, down or rate-limiting; captive hotel Wi-Fi | Browser network tab for `tabletop.events/api`; `service/network-health.ts` |
| Lists, friends or stars don't save ("Check your connection") | Firestore unreachable, or a rule rejects the write | Browser console for `permission-denied`; compare with `firestore.rules`; were the rules deployed first? |
| No "game is back" notification | No push subscription, bell missing, or the job didn't run | `users/{uid}/pushSubs` and `users/{uid}/watches` in Firestore; `meta/watchIndex`; function logs for `checkWatchedGames` (Google Cloud console → Logging; `firebase functions:log` can lag hours) |
| No event reminder | Star saved without `remindAt`, reminders set to Off, or event started > 5 min ago | `users/{uid}/eventStars/{eventId}`; Account → Reminders |
| "Most played this con" never appears | Shown from the first checkout of a con until the next con opens | `meta/conCheckouts` (public read); `checkPrizeDrawings` logs |
| Missing-pieces note shows a name or staff code | Note cleaning missed a pattern | `src/app/util/game-notice.ts` (`cleanNote`) |
| Friend circle colors look wrong in one mode | Token not defined for that mode | `--bl-pN-*` in `src/styles.css` (light block and `[data-theme="dark"]` block) |

## Costs and limits

- **Firestore** free allowance: 50,000 reads/day. Estimated use for ~10 people: 14–35k/day. The
  biggest savers: one summary document for bells, listeners kept alive per session, and saved game
  details on the phone.
- **Cloud Functions** free allowance: 2M invocations/month (these jobs use ~45k), 180,000 vCPU-seconds
  and 360,000 GiB-seconds a month. With the 10-second alerts on a sixth of a CPU core, a BGG.CON uses
  ~37,500 vCPU-s (~21%) and ~56,000 GiB-s (~16%). The free allowance is per month and per billing
  account (shared by every project on it). Cloud Scheduler: 2 jobs (3 free).
- **Spending cap**: billing turns itself off at $0.50 for the month (below). A budget alert alone only emails.
- **Tabletop.Events** has no published rate limit but blocks abuse. The app keeps requests modest (4 at a time,
  live status only for rows on screen). The server (since Dec 16, 2026, `functions/tte-polite.js`): ~7–8
  small requests a minute during a con, never more than 24 a minute per job (hard cap), at most 2 at a time,
  pauses when Tabletop.Events fails or hangs (5 min, then 15) and on 429/503 (10 min or Retry-After),
  every 30 s instead of 10 while it answers slowly, nothing between cons. Before each con, ask Tabletop.Events
  if the rate is OK (see "Build before the next con"). Please keep
  it that way; being blocked would break the app for everyone.

## Outages and worst cases

Everything that went wrong at BGG.CON 2026 outside our code (Tabletop.Events, the library desk,
BGG's posts, iPhone, Wi-Fi), what the app does about it now, and what to build so the next con
keeps working. **Goal: when anything upstream breaks, the app degrades and says why; it never
just stops.**

### What happened

| When | What broke | What users saw before the fix | Handled now by |
|---|---|---|---|
| Nov 19, ~1:39–9:10 PM | **Library desk stopped scanning** (Tabletop.Events itself was up). Staff wrote checkouts on paper, then typed the backlog in; every typed entry got the typing time, not the real time. Tabletop.Events' "newest check-ins" sort was unreliable during the catch-up. | Statuses frozen with no warning; a flood of wrong "is back" alerts when the backlog was typed in; wrong play times. | Server desk watcher (`checkDesk`, `meta/deskStatus`), desk banners, "as of" / "Likely" wording, alerts held 10 min during catch-up and bursts (`heldBack`), late-typed check-ins skipped for play times (`typedLate`), out-of-order lists distrusted with a direct-check fallback, manual switch in `public/notice.json`. |
| Nov 21, ~1:05–1:30 PM | **Tabletop.Events stopped answering entirely** (library and convention API timed out after 45 s, from GitHub and from the server). Scanning down too. | **No banner at all** (the desk detector needs data to notice scans stopped); every screen spun ~50 s; "Couldn't reach the game library"; tapping a search result did nothing; "Wi-Fi is struggling" blamed the phone. Server checks hit their 90 s limit every run (~3,400 vCPU-s per hour of outage vs ~60 normally). | Manual switch turned on by hand (1:20 PM) and off when it recovered (2:00 PM, `deskBackAt` 1:30 PM); offline fixes the same day: games open from saved data ("Status unknown"), Library lists all saved games, one 9 s try instead of ~50 s of retries, no Wi-Fi blame while the switch is on. Remaining items are in "To do during the con" below. |
| Nov 19 | **BGG's news post put two prize tables under one heading** (daily drawing + Big Group Game). | "Yesterday" shown twice; wrong pickup deadline. | Parser names non-daily tables from "Winners for … are:"; tests in `util/prize-drawing.spec.ts`. |
| Nov 20 | **Popular games turned over in seconds** (a Hell of a Deal copy was on the shelf 65 s, another 20 s); bells only watched one copy of five. | Missed alerts. | Bells answer to any copy (`functions/copies.js`). Still missed: anything checked in and out between two 2-minute checks. |
| All con | **iPhone quirks**: notification taps ignore the service worker's `navigate`; sticky bars stop short of a scroller's padding; focus left in a closed keyboard hides the tab bar; web pushes are text + app icon only. | Taps opened the wrong page; floating bar; missing tab bar. | `notification-taps.service.ts`, `.bl-sheet:has(.action-bar)`, visualViewport blur fix. |
| All con | **Crowded hotel Wi-Fi / sign-in pages** (captive portal). | Long spinners. | Timeouts + retries (`network-health.ts`), service worker serves saved API answers after 8 s, on-phone search list, saved schedule. |

### Playbook: what to do when…

| Situation | How you'll know | Do this |
|---|---|---|
| **Desk not scanning, Tabletop.Events up** | Desk banner appears on its own after 30 min without scans (9 AM–11 PM) | Usually nothing. If staff confirm paper checkouts, set `"deskDown": true` and `"deskDownSince"` in `public/notice.json` and push (~3 min); set it back and fill `"deskBackAt"` when scanning resumes. |
| **Tabletop.Events not answering** | No banner yet (see "Build before next con"). Signs: server logs show `maximum request timeout`; Actions → "TTE lookup" prints `HEALTH 000` | Turn the switch on with a `"message"` saying Tabletop.Events is down (as on Nov 21). The app then fails fast, shows saved data and holds alerts. Server keeps trying every minute (costs CPU but stays free; check "Usage audit"). |
| **Firebase down** (rare) | Sign-in / lists fail | Lists show from the phone's Firestore cache; alerts stop. Nothing to do but wait. |
| **GitHub Pages down** | App won't update | Installed app keeps running from the service worker; no action. |
| **Need to check free-tier usage** | Any time | Actions → "Usage today" (totals) or "Usage audit" (breakdown). |
| **A bad deploy** | Something broke after a push | App: revert the commit and push. Server: Actions → deploy Firebase from the previous commit (~4 min; each server deploy adds ~50 MB of stored images, free limit 0.5 GB). |

### Build before the next con

- [ ] **Remove the temporary "Preview the last flea market" switch** (Account; `fleaPreviewOn` /
      `FLEA_PREVIEW_*` in util/flea-market.ts, added Dec 29, 2026 for testing). It stops working by
      itself on Feb 1, 2027, but take the code out before BGG.Spring 2027.

Ordered by how much they'd have helped this time:

**Firebase and server work for BGG.Spring 2027 (May 27–31).** The owner is holding these until
before the con (Dec 24, 2026); nothing below is built on the server or deployed yet. Do them in this
order, a few weeks ahead, with the owner's OK for each deploy:

- [ ] **1. Popular page, server part** (app part built Dec 24; plan under Features to build →
      Popular page): in the watcher, write `meta/conNow` **every 5 minutes** (last hour's top 25
      games, `checkoutsThisHour`, `typicalHour`), the **games out by shelf** counts every 5 minutes
      (NEW, CARD RACK NEW, CARD RACK, everything else), and each finished hour into **one document
      per con day** (`conHours/{conId}_{YYYY-MM-DD}`, `hours` array). After the con: the con report
      writes the hourly summary into the README, then the hour documents are deleted 14 days after
      the con (like prize badge numbers).
- [ ] **2. Library-hours gate for every server job:** run from **1 hour before opening to 1 hour
      after closing**, per day, from `src/app/config/conventions.ts` `days` (late check-ins and the
      overnight desk pile; owner, Dec 24). Replaces the fixed 2–7 AM pause. Applies to the watcher
      (alerts, desk status), the Popular tracker and the prize/stats job; event reminders keep
      running all night.
- [ ] **3. Test both on the emulator or a test run first**, then deploy functions with the owner's OK.
- [ ] **4. Deploy `firestore.rules`** (new public read rules for `meta/conNow` and `conHours`, plus
      `conPlayLog` from Dec 16) and indexes.
- [ ] **5. Usual Blaze setup** (see Lessons for the next con → "Before the con"): switch to Blaze,
      $1 budget alert, spending cap, deploy key and `FIREBASE_SERVICE_ACCOUNT` secret, Usage today check.
- [ ] **6. Test the app icon number** (new service worker `bl-sw.js`, Dec 24): send one test alert;
      check it arrives and the icon shows 1 on an iPhone and the iPad, both as Home Screen apps.
- [ ] **7. Fix "logged out after an update"** (friend's feedback, Nov 2026) and test an update while
      signed in.
- [ ] **After the con:** run the con report, Deploy Firebase → `delete-functions`, back to Spark.


- [ ] **Detect "Tabletop.Events down" automatically.** Server: when its own calls fail or time
      out (e.g. 3 runs in a row), write `tteDownSince` to `meta/deskStatus`; the app shows the
      outage banner and fast-fail mode from that, no manual switch needed. Clear it on the first
      success.
- [x] **Server circuit breaker.** Built Dec 16, 2026 (`functions/tte-polite.js`): 10 s time-outs,
      pause 5 then 15 min when Tabletop.Events fails or hangs, request cap, Retry-After.
- [ ] **Ask Tabletop.Events about our request rate** (owner, by email, before the con): the app, ~7–8
      small requests a minute from the server during library hours, backs off when they're slow; is
      that OK, would they like a different rate or an API key? Draft in the Dec 16 notes.
- [ ] **Offline-first everywhere**: finish the "To do during the con" list (shelf rows, one
      banner, add from search, copies message), save Exhibitors on the phone, and prefetch the
      whole schedule when the app is installed, not only when Events is opened.
- [ ] **Outage drill in CI**: a Playwright test that blocks `tabletop.events` and checks every
      tab still renders, game details open, search works and nothing spins longer than ~10 s.
- [ ] **Faster, more complete alerts**: the 30-second watcher reading both check-ins and
      checkouts, per-game copy counts, "back briefly" entries, one grouped push per check (plan
      from Nov 21; deploy when Tabletop.Events is stable, during closed hours).
- [ ] **Replace the deprecated `/librarygames` endpoint** and re-test sorting by check-in time.
- [ ] **Before each con:** set `SHOW_MAP_SWITCHER` to false in `src/app/config/features.ts` (the temporary map picker that shows other cons' maps). Run the **BGG ratings** workflow (Actions → BGG ratings (manual) → Run workflow, ~40 min: BGG data, sharper pictures, edition pictures, and the search and shelf lists in one go). Its log says "Sharper BGG thumbnails … (N pictures swapped for BGG's, M kept as the library's)": new games whose picture differs from BGG's and has no matching edition get BGG's picture automatically, so look at them side by side and add any misleading box to `data/keep-library-pictures.json`. Run `npm run shelves` again close to the con for games added since, check the convention
      is found, rebuild the map if the hall changed, set the $1 budget alert, and run the outage
      drill.
- [ ] **Play-time log (built Dec 16, 2026, needs deploying):** paste/deploy `firestore.rules` (the new
      public `conPlayLog` read rule) and deploy the functions (time bands + play log) once Blaze is back,
      before the library opens. Without it the con still works, but there are no bands, ranges or
      scorecard for that con.
- [ ] **Flea market list (each con, BGG.CON and BGG.Spring):** the owner pastes the new Virtual Flea Market GeekList link to Claude when BGG posts it (usually weeks before the con). Claude then: adds its number and the handover day, time and room (from the list's rules or the con's Tabletop.Events "Virtual Flea Market" event) to `FLEA_MARKETS` in `src/app/config/conventions.ts`; runs Actions → BGG ratings → `flea_ids` = that number (the first run also looks up covers for games not in the library, ~15 min); checks the flea page, My Lists and the Buy list. Until the automatic refresh below exists, run it again every few days until the con for new listings, sold marks and bids. BGG's API can only open a GeekList by its number (no search by name), which is why the link is needed.
- [ ] **Automatic flea market refresh (plan, Dec 25, 2026):** a scheduled GitHub workflow that refreshes the current list every 6 hours from when it's added until the day after the handover, then stops; does nothing while no list is current. Publish the refreshed files straight to the site (Pages artifact) instead of committing ~5 MB every 6 hours. Scheduled workflows run only from the repository's default branch, so check which branch that is first. Optional later: read the list number from the con's Tabletop.Events "Virtual Flea Market" event once a day (2024's event linked the GeekList), with the pasted link as the backup. Free (GitHub Actions); no Firebase.
- [ ] **Ask the BGG library desk** how returns are handled (scanned at the counter and shelved
      later?) and whether there's a contact for outages, so the banner text can be accurate.

## Lessons for the next con

From measuring BGG.CON 2026 (detailed numbers are kept privately by the repo owner). Re-measure
any time with the **Con stats**, **Usage audit** and **Usage today** workflows (totals only,
nothing personal is printed because this repo's logs are public).

- **Free tier:** the whole con stayed at $0. The first limit to hit is **Firestore reads**, at
  roughly 1,000 per active person per day, so 50,000/day fits about 40 people on a busy day (plan
  for ~30). Writes and function time are far from their limits. A bigger audience needs Blaze
  with a budget alert, or fewer reads per person (idea 4 below).
- **Function cost is almost all CPU time**, and outages are the risk: Tabletop.Events timeouts
  made one hour cost ~7× normal. Running every 1 minute was fine; every 30 s would be ~3× that.
  To cut it: the smaller CPU size (`cpu: 'gcf_gen1'`, needs `concurrency: 1`), prize checks
  less often, and backing off sooner during outages.
- **"Most played this con" can be trusted:** our checkout count matched BGG's official total
  within a few checkouts. Copies are added together by BGG id across editions, which can rank a
  game differently from BGG's own list.
- **Alert speed:** checking every minute instead of every 2 roughly halved the typical wait
  (median ~41 s from desk scan to alert). Popular games can go out again within a minute or two,
  so no check interval can promise the copy is still there.
- **Prize winners were posted in the evening** (7–11 PM each day), so checking the news only
  6 PM–midnight would be enough. "Most played" could run every 15–30 minutes.
- **Phone notifications:** iPhone only allows them for apps added to the Home Screen, and most
  people used the website in Safari, so few had notifications on.
- **Before the con:** switch to Blaze, set a $1 budget alert, add the deploy key and GitHub
  secret, deploy Firestore rules and indexes, then functions (Deploy Firebase workflow), set up the
  **spending cap** (below), check with Usage today. After: Deploy Firebase → `delete-functions`, then
  switch back to Spark.

**Spending cap** (built Dec 16, 2026; set up once per Blaze period, ~10 minutes in the Google Cloud
console, after the functions are deployed so `capBilling` and its `billing-cap` topic exist):

1. **Turn on the Cloud Billing API** for the project (APIs & Services → Library → "Cloud Billing API" → Enable).
2. **Let the job turn billing off**: IAM & Admin → IAM → Grant access → principal
   `<project number>-compute@developer.gserviceaccount.com` (the functions' service account) → role
   **Project Billing Manager**.
3. **Connect the budget**: Billing → Budgets & alerts → the $1 budget (scope: this project) → "Manage
   notifications" → **Connect a Pub/Sub topic** → `projects/<project id>/topics/billing-cap`. Keep the email alerts.
4. **Try it safely**: put `BILLING_CAP_DRY_RUN=1` in `functions/.env`, deploy functions, then Pub/Sub →
   `billing-cap` → Messages → Publish `{"costAmount": 0.6, "budgetAmount": 1}`. The `capBilling` log should say
   `dry-run`. Remove the line and deploy again.

If it ever trips: the project is back on Spark (sign-in, lists and data keep working within the free
limits; alerts and prize checks stop). Look at Billing → Reports for what cost money, fix it, then
Firebase console → Usage and billing → Modify plan → Blaze.

**"New in the library"** (built Nov 23): Tabletop.Events has each copy's add date
(`date_created`), and BGG adds games in batches before each con. `NewGamesService` and the
Library's **New** chip, banner and tab number use it from the phone (no server needed).
"Last look" is per phone (localStorage); the first time counts the last 7 days.

**Ideas to improve the app**

1. **Get people to turn on phone notifications.** Alerts are the main reason to use the app. Ask
   right after the first bell or list, with a short explainer for adding the app to the Home
   Screen (iPhone needs that for notifications).
2. **Too many alerts for heavy list users**, mostly from automatic bells on a whole list. Ideas: a
   cap or digest ("5 of your games came back"), automatic bells off by default, or only for
   games marked "want to play".
3. **Prize drawings check is the heaviest server job per run.** Check every 30 min, or only
   around drawing times.
4. **Cut Firestore reads:** fewer always-on listeners (e.g. Alerts only while its tab is open),
   and smaller documents for long lists. This is what limits how many people can use it for free.
5. **Clear old alerts automatically** (a Firestore TTL policy, e.g. after 14 days).
6. **Outages:** see [Outages and worst cases](#outages-and-worst-cases); back off faster when
   Tabletop.Events stops answering, since that's when function time spikes.
7. **Features barely used:** event reminders and shared lists. Make them easier to find, or don't
   invest more there.
8. **Say how fresh an alert is** ("checked in 40 s ago"), send "taken again" if the copy goes
   out before you arrive, and show how fast a game usually goes.

## After the convention

**Shut down (Sunday night, Nov 22 2026)**

1. Delete the three functions (`checkWatchedGames`, `checkPrizeDrawings`, `syncWatchIndex`) and
   downgrade the Firebase project from Blaze to Spark. Done Nov 22 ~4 PM with the Deploy
   Firebase workflow's `delete-functions` choice (also removes their scheduler jobs and stored
   images). The Blaze → Spark switch is done by hand in the Firebase console.
   - Before switching: the push key's private half (`VAPID_PRIVATE_KEY`) lives only in Secret
     Manager, which can't be read on Spark. The owner keeps a copy outside this repo. Next con, set it
     again with `firebase functions:secrets:set VAPID_PRIVATE_KEY` so existing phone notifications
     keep working. If the copy is ever lost, make a new key pair (`npx web-push generate-vapid-keys`),
     put the public half in `src/app/config/push.ts` and `functions/index.js`, and people turn
     notifications on again.
   - The Blaze → Spark switch is in the Firebase console (Usage and billing → Details & settings →
     Modify plan). Check first that no functions, scheduler jobs or stored images are left. On Spark,
     Google's usage graphs answer 403, so the Usage today / Usage audit workflows stop working until
     Blaze is back.
2. ~~Clear server-only state in `meta/` and old `eventStars`.~~ Kept on purpose (Nov 22): all
   Firestore data stays for analysis. It stays free on Spark.
3. Prize badge numbers clear themselves 14 days after the con.
4. Delete the deploy service account's key in Google Cloud (IAM → Service accounts → Keys) and
   the `FIREBASE_SERVICE_ACCOUNT` secret in the GitHub repo settings.
5. For the next con: run `npm run shelves`, check the convention appears (it's looked up
   automatically), rebuild the venue map if the hall changed, and re-enable the functions.

**Offline audit (Dec 16, 2026)** (owner approved 1–4; built the same day)

- [x] ~~Slow Wi-Fi, not offline~~ (built): when Tabletop.Events takes over 8 s, the service worker answers with
      its saved copy and the app can't tell, so statuses look live. Treat an answer that took about
      8 s as saved (grey), in `tteResilience`.
- [x] ~~"Ready offline" on Account is remembered~~ (built; says "Not saved for offline" when the files are gone), not re-checked while offline: if iPhone ever cleared
      the saved files (a Safari tab unused for 7 days; the Home Screen app is exempt), it would
      still say ready. Re-check the saved files without needing the server.
- [x] ~~A "game is back" notification or a shared ?game= link tapped offline~~ (built) says "Couldn't open that
      game": open it from the saved search list ("Status unknown") like search results do.
- [x] ~~Optional: save the "About" details~~ (built: from two weeks before a con, every 6 h at most, only files not already saved; your lists + Hot Games touch most of the 32 files, so up to ~3.7 MB once) (`bgg/details`) for Hot Games and games on your lists, so
      their pop-ups are complete offline (all of them is 9 MB).
- [ ] Test on a real iPhone, signed in, in Airplane Mode: My Lists from the saved copy (grey
      statuses, "Couldn't check availability" group), adding / removing ("You're offline…"
      message), bells and Liked / Want to buy (saved when back online), Alerts, Account.
      Automated tests can't sign in to the hosted Firebase project.

**To do during the con: offline fixes not built yet** (from the Nov 21 Tabletop.Events outage
check; 1, 2 and 4 of that list were built first)

- [x] ~~Shelf rows stuck on "Checking…" forever~~: "Status unknown" when offline, Tabletop.Events
      is down or the desk-down switch is on (Dec 16, 2026).
- [x] ~~Two banners say the same thing when the switch is on~~: fixed Dec 16, 2026. With the switch on, the
      `notice.json` message shows inside the desk bar with its start time ("… (Since 8:05 AM.)"); no message =
      the built-in wording.
- [x] ~~Adding a game from search fails while Tabletop.Events is down~~: fixed Dec 16, 2026 (GameLookup:
      live record within 4 s, else the last seen details, else the saved search list).
- [ ] Game details: the copies list silently disappears when Tabletop.Events fails; say
      "Copies unavailable while Tabletop.Events is down".
- [ ] After the con: show the outage banner automatically when Tabletop.Events stops answering
      (today only the manual switch can, because the detector needs data to notice scans
      stopped), and save the Exhibitors list on the phone like the schedule.

**To do after the con (code quality)**

Background for these: a UX/UI audit and a code quality and structure review (Nov 20 2026),
kept privately by the repo owner; ask if you need them.

- [x] ~~Fix the lint warnings and delete the `GENTLE` block~~: done in the Dec 15, 2026 audit
      (137 → 0; Tabletop.Events responses typed in `model/tte.model.ts`). Every rule blocks deploys.
- [x] ~~Make the unit tests blocking~~: done Dec 15, 2026 (90 tests). Still worth adding: tests
      for `DeskActivity`.
- [ ] Upgrade Angular (19 → current) and the Firebase libraries (`@angular/fire`,
      `firebase-admin`, `firebase-functions`), retest on an iPhone, then remove
      `continue-on-error` from the security audit step so high and critical issues block deploys.
      Dec 15, 2026: Angular is on 19.2.25, the last 19.x release (Angular 19 support has ended),
      and Firebase on 11.10; the 16 advisories left are only fixed in Angular 20+ / Firebase 12+.
- [ ] Turn on Dependabot **alerts** (Settings → Code security) after the upgrade, so the first
      emails are about new issues, not the known backlog.
- [ ] Add ESLint for `functions/index.js` and a small test for its alert rules (`heldBack`,
      late check-ins).
- [ ] Replace Tabletop.Events' deprecated `/librarygames` endpoint and test it before the next con.
- [x] ~~Monitoring Viewer role~~: not needed; the deploy account can already read usage
      (Actions → "Usage today" / "Usage audit").
- [ ] **Speed:** remove Bootstrap's CSS (232 KB, ~4 classes still used: `visually-hidden`,
      `card`, `spinner`, `row`). Bootstrap's base styles touch every screen, so check each one on
      an iPhone after. `@ng-bootstrap/ng-bootstrap`, Popper, Bootstrap Icons and
      `@angular/localize` were unused and were removed in the Dec 15, 2026 audit.
- [x] ~~**Speed:** show the Library's first page from the saved list; load Google sign-in only
      when used~~ (Dec 16, 2026; measured with Lighthouse and a WebKit launch waterfall).
- [ ] **Speed:** download the exhibitor logos (`public/maps/logos`, 640 KB, saved for everyone
      today) only when the hall map is first opened.
- [ ] **Speed:** load Firebase's database code only when needed. It's most of the biggest file
      loaded at launch (~490 KB of 1.38 MB; 334 KB over the network on Dec 15, 2026), yet the
      Library tab and search don't need it. Size budgets in `angular.json` were set to today's
      real sizes in the audit (initial 1.5 MB warning, component styles 14 kB), so a warning
      now means something grew.
- [ ] **Speed:** switch to Angular's zoneless change detection (`provideZonelessChangeDetection`,
      drop `zone.js`). 32 of 35 components are already OnPush with signals; convert the last
      three (`app`, `login`, `page-not-fount`) first.
- [ ] **Structure** (from the code review, in this order):
      1. A `common/` folder shared by the app and `functions/`: move prize parsing, Dallas time
         math, `shortGameName` and the alert-hold rules there (today they're copied and kept in
         step by hand).
      2. Convert `functions/index.js` to TypeScript and split it (desk, alerts, reminders, prizes,
         con stats, Tabletop.Events client); save the 429 backoff in Firestore.
      3. Feature folders (`core/`, `common/`, `ui/`, `library/`, `lists/`, `events/`, `alerts/`,
         `account/`), one commit per folder, and rename `page-not-fount`.
      4. One `ClockService` and one background scheduler instead of 20 timers.
      5. One game repository: typed `bgg.game(id)`, an app-wide request queue, merged caches.
      6. Split `lists`, `library`, `events` and `map-viewer` into a store plus smaller views.
      7. Font sizes as rem tokens (also unlocks Dynamic Type); styles next to their components.
- [ ] From the UX audit, not built yet: Dynamic Type (iPhone Text Size), 11pt minimum text,
      Clear all on Alerts, unread dot on Events → Info, pull-to-refresh on My Lists, shorter
      add/remove button label in the game sheet.

## Audit (Dec 24, 2026): to-do and improvements

A full pass between cons: Firebase and request budget, performance, UX/UI and accessibility, and the
server code. Work top to bottom. Checked items stay as a record.

**Firebase budget for one con day** (free limits checked Dec 24, 2026: Firestore 50K reads, 20K
writes, 20K deletes a day, 1 GiB; Cloud Run functions 2M requests, 180K vCPU-s, 360K GiB-s a month.
On Spark, going over a free limit shuts that product off for the rest of the month):

| | 10 people | 30 people | 40 people | Free limit |
|---|---|---|---|---|
| Firestore reads (measured ~1,000/person/day + Popular, with the fixes below) | ~10.5K (21%) | ~32K (64%) | ~42K (84%) | 50K/day |
| Firestore writes (server + alerts + list edits) | ~2K (10%) | ~3K | ~4K | 20K/day |
| Function CPU (Nov 2026 measured 18,154 vCPU-s for the con) | ~10% | same | same | 180K/month |

Reads are the only limit that matters; plan for up to ~30 people on Spark-level reads, or stay on
Blaze with the $1 budget alert and spending cap during cons.

**High: before the May 2027 con** (the Firebase and server ones are also in order in
[Build before the next con](#build-before-the-next-con), held by the owner until then)

- [ ] **Popular "Right now": server writes `meta/conNow` every 5 minutes, not every minute.**
      *Owner approved Dec 24; part of the Popular server build.* Every
      phone with the app open re-reads it on each write: every minute = up to 60 reads an hour per
      phone; every 5 = 12. Right now already says "Updated 2 min ago". (The plan above said 1/min.)
- [x] **Saved hours: one document per con day** (`conHours/{conId}_{date}` with an `hours` array;
      *approved and done in the app Dec 24, `ConNowService.hours`; the server writes it that way*),
      not one per hour. A query over hour documents costs one read per hour each time Hour ▾ opens
      (up to ~70 by the last day); per-day documents cost 1–5. Update `ConNowService.hours`.
- [ ] **Server checks from 1 hour before opening to 1 hour after closing, per day** (owner, Dec 24:
      staff check games in for about an hour after closing, and the games left at the desk overnight
      in the hour before opening). From `src/app/config/conventions.ts` `days` (share the list with
      `functions/`), instead of the fixed 2–7 AM pause. Examples: 8 AM–midnight → checks 7 AM–1 AM;
      Sunday 8 AM–1 PM → 7 AM–2 PM. Saves an hour a night and most of the last day. Applies to the
      watcher (alerts, desk status), the Popular tracker and the prize/stats job; event reminders
      keep running (late-night events).
- [ ] **Test the new service worker** (`bl-sw.js`, Dec 24): after the update, send one test alert;
      check it arrives and the icon shows 1 on an iPhone and the iPad (Home Screen app).
- [x] **Logged out after an update** (friend's feedback, Nov): reproduce and fix before May.
      **Checked Dec 25:** not the update. Real test on the local sign-in emulator (Chrome with a kept
      profile): signed in, closed and reopened, published a new version, Check for updates → Update
      now (version 1:33 → 4:33 PM), reopened: signed in every time. Nothing in the app clears storage.
      Likely iPhone storage rules instead: (1) used in Safari, not the Home Screen app, iOS deletes a
      site's storage (sign-in included) after 7 days of Safari use without opening it; Home Screen
      apps are exempt; (2) Home Screen apps keep their own storage, separate from Safari, so moving
      from Safari to the Home Screen app (the install card now always asks) means signing in once
      more. Ask the friend which they used. **Fixed (owner OK, Dec 25):** the iPhone install steps
      now say "You'll sign in once more in the Home Screen app: iPhone keeps it separate from the
      browser" (signed out: "Sign in from the Home Screen app…"), the Why line mentions the sign-in,
      and the app asks the browser to keep its storage at launch (`util/persist-storage.ts`,
      `navigator.storage.persist()`; skipped on Firefox, which would show a pop-up).

**Medium**

- [x] **Offline data on first open: checked, no change** (Dec 24). The two big files are what the
      Library's first screen shows, not extras: `shelves/search.json` (~790 KB compressed: the A–Z
      list and search) and `bgg/ratings.json` (~300 KB: stars and weights). Delaying them would make
      the first screen slower. Later opens use the phone's saved copy. Idea if first-open size ever
      matters: half of search.json is picture addresses (random signatures that don't compress);
      move pictures to the per-shelf files and load them as rows come on screen.
- [x] **Removed Bootstrap** (Dec 24): only Bootstrap's base reset stays (`bootstrap-reboot`), and
      `.visually-hidden` is the app's own (same rules). Global CSS 270 → 49 KB (29 → 9.5 KB
      compressed). Before/after screenshots of 9 screens (iPhone light and dark, iPad): identical
      except Account's sign-in card, which lost a stray Bootstrap border the other cards never had.
- [x] **Less JavaScript on first load: checked, no change** (Dec 24, `ng build --stats-json`).
      Startup JS ~1.08 MB minified: Firestore 266 KB + its connection layer 51 KB and Firebase Auth
      81 KB (needed from the first second: alerts, live data, sign-in), Angular ~260 KB, the app's
      own code ~330 KB. What could load later is small: the game pop-up (48 KB; deferring it would
      make the first tap on a game wait for a download), venue map data (35 KB; read synchronously
      by "Show on map" everywhere), forms (37 KB, the list picker). About 2–8% of startup: not
      worth the risk now. Lighthouse's "unused" figure counts code that runs later in the session.
- [x] **Library home during a con shows two similar entries** (done Dec 25, mockup A): one
      **Popular** card with a Right now | This con switch, like the Popular page. Right now (top 3,
      the library's Busy / Normal / Quiet pill, "52 checkouts this hour", "31% checked out" on its own
      line) shows only while the server's live data is fresh; otherwise the card is "Most played this
      con" as before. See all opens the Popular page on the matching view.
- [x] **Design rule "never write Shelf"**: the shelf view's badge now uses the pin icon, and the
      shelf view's title says "Games starting with K" (was "Shelf K") (Dec 24). The Library's
      "Shelf ▾" filter chip keeps the word (owner, Dec 24: it names the control, and there's room).
      My Lists' "SHELF" column header got the pin too, then went back to the word on Dec 25 (owner:
      the lone icon looked randomly placed).
- [ ] **Alerts listener only while needed** (idea 4 below): it reads on every new alert even when
      the Alerts tab isn't open; the icon number can come from a small count document instead.

**Low**

- [ ] **Clear old alerts automatically** (Firestore TTL, idea 5 below).
- [ ] **Watch the Spark rule between cons:** exceeding a free limit shuts that product off for the
      month. Usage between cons is tiny; run **Usage today** after any big change.

**Checked and fine (Dec 24)**

- Accessibility: axe-core found 0 issues on Library (game open), Events, Alerts, Account and My Lists,
  iPhone and iPad, light and dark; nothing tappable under 24 pt. Lighthouse accessibility 100, best
  practices 96 (console errors came from the blocked network in the test only).
- Server: the watcher saves its place at most every few minutes; the prize check reads badge numbers
  only when the news changes (or every 30 min); event reminders cost 1 read a minute when none are due.
- Free limits unchanged since the README's earlier numbers. Fixed during the audit: Account's offline
  line still said "Top 100" (now "Popular (Top 100)").

## Stress test (Dec 29, 2026): to-do

Full report with numbers: "BGG Library stress test report" (owner's Claude doc). Passed: no memory
leak over 150 pop-ups, rapid taps leave nothing behind, offline start and search work, axe found 0
issues on 20 page checks, no overflow at 320 wide or in landscape. To do, most important first:

1. [ ] **Crowd size (server, needs owner's OK; not needed for now):** the app is for a group of
       7–12 friends (owner, Dec 29), well under the limit. Only matters if it opens up: the free 50,000 Firestore reads/day fit ~40 people.
       Merge the shared `meta/*` docs, write them less often, drop listeners in the background, or
       Blaze with a budget alert.
2. [x] **Don't hold the first screen for the con list** (done Dec 29): `syncConventions` now waits
       (max 2.5 s) only when there's no saved copy, the built-in `CONVENTIONS` has no current or
       upcoming con (`hasUpcoming`), and the phone is online.
3. [x] **Game list first on slow Wi-Fi** (done Dec 29): `util/first-screen.ts`. The service worker
       registers 2 s after `search.json` has loaded (60 s at most), and `ratings.json` starts after
       it too (15 s at most), so the list's file has the connection to itself.
       Measured with gzip like GitHub Pages, first visit, before → after:
       4G-like 6.0 → 3.5 s first screen, 11.4 → 7.5 s game list; 400 kbps Wi-Fi with a 6× slower
       CPU 13.3 → 11.3 s, 35.3 → 29.3 s. (The stress test's "over a minute" was measured without
       compression; with it, the list file itself, 756 KB, is now the slow part.)
4. [x] **Big text** (done Dec 29): Safari's aA zoom at 150–200% makes the page 195–260 pt wide.
       Below 300 pt (`styles.css`, "Big text"): tab bar shows icons only (labels kept for
       VoiceOver), the library status wraps under the title, Events' Schedule / Shop / Info gets
       its own row, the logo hides. Checked at 195, 213, 260 and 320 wide: no sideways scrolling.
5. [x] **Bell checks while hidden** (done Dec 29: `WatchService.check` returns while
       `document.visibilityState === 'hidden'`; coming back checks right away): `WatchService.check` runs every 2 min with one request per game,
       even when the app is hidden. Skip when hidden.
6. [x] **Add to Home Screen tip in Safari** (done Dec 29: a line with "Show me how" in the
       Account tab's Game covers card on iPhone/iPad when not installed; same fix gave the covers icon
       `flex: none`, it had taken half the card's top row): Safari deletes saved data after 7 days without a visit.
7. [-] **Lazy-load Firebase: decided against (Dec 29).** The Library's first screen already
       uses Firestore (con status, most played, desk status) and sign-in is checked at start for
       bells, so the code would load a moment later anyway, after a refactor of 18 files. Was: (440 KB, 115 KB gzipped at startup) until sign-in or My Lists.
8. [x] **Style budgets** (done Dec 29: `anyComponentStyle` warning raised 14 → 16 kB in
       `angular.json`, error stays 24 kB. It's the styling code only, ~3 kB compressed each; the map
       drawings and covers are separate files.) Was: `game-sheet` 14.23 kB and `map-viewer` 14.71 kB over the 14 kB budget.

Testing note: puppeteer `ElementHandle`s you don't dispose keep closed pop-ups alive and look
like a leak. Click with `page.evaluate` when measuring memory.

## Flea market review (Dec 29, 2026)

Checked the whole flea market against the day's design and motion work (list, filters, listing
pop-up, envelopes; light, dark, iPhone 320/390, iPad, big text). Fixed:

- **Rating box:** the third box in a listing was "BGG" with "★ 7.5 · 1.8" (the weight unlabeled,
  and it wrapped at 320 pt). Now "Rating", ★ 7.5, and under it the weight icon and "1.8 weight" in
  its color band, like Players' "Best 3–4".
- **"Powered by BGG"** under the boxes, linking to the game on BGG (BGG XML API license), as in the
  game pop-up.
- **Big text** (under 300 pt): the cover sits above the name (it squeezed the name to one letter per
  line), boxes wrap, Save and Comment on BGG stack, the Copy reply wraps, and Events' Exhibitors /
  Playtest / Flea market goes onto two rows with the chosen one filled (the sliding highlight
  assumes one row). At 320 pt, "Comment on BGG" fits on one line next to Save.
- **Press feedback** on "In the con library", the Envelopes card and Back in a seller's view.
- **Seller descriptions** (`cleanDescription`, util/flea-market.ts): drops BGG's "Click here to view
  all my items available for sale" (dead text here, ~5,000 of 10,700 listings) and empty template
  labels like "Version:" / "Language:" (kept when a list follows, e.g. "Includes:").
- **More / Less** on the description opens and closes smoothly, like the game pop-up's.

- **Rating and Weight filters** (owner's request): two picker chips after Condition, the
  Library's choices. Rating "and up" 8 / 7.5 / 7 / 6.5 (chip "Rated 8+"); Weight Light (under 2) /
  Medium (2 to 3) / Heavy (3 and up), `weightBand`. Weight takes more than one band (owner, same
  day): its chip opens a checklist pop-up (Clear, "Show N listings"); chip reads "Light", "Light &
  Heavy" or "All weights". The Library's Weight filter is still one choice. Listings with no BGG numbers drop out. Cleared by
  "Clear filters", reset in a seller's view and restored on Back. Dec 2026 list: 553 of 7,312 rated 8+.

- **Game pop-up: one row per copy for sale** (owner's pick from mockups, Apple HIG: text in a list, not
  swipe cards). "For sale at the flea market · N", the pick-up time, then up to 3 copies cheapest
  first (`copiesCheapestFirst`, an auction at its latest bid). Line 1: price, condition, seller.
  Line 2: comments, a bid, "Listed Nov 18" (`listedShort`), Saved. "See all N" when more than 3. A row
  opens `/events?flea=<bggId>&listing=<id>`: the flea market filtered to the game with that listing
  open (`FleaMarketService.openListingId`). The rows' "Flea · 3 from $35" line (My Lists, Buy list)
  stays as it was. Only during flea season, like before (`saleSummary`/`inSeason`).

- **Game pop-up sections stand apart** (owner: "the text is all one group"). Research: Apple HIG
  typography (weight and size show hierarchy; Title 3 = 20 pt), all caps reads slower, proximity and
  common region (NN/g). Headers went from 13 pt grey caps to 20 pt bold sentence case with counts in
  grey beside them (`:host h3.sub`, `.n`), 10 pt more space above each section (`.gs-sec`), and
  "Categories" / "Mechanics" as 16 pt labels under one "Categories and mechanics" header. The flea
  market copies sit in a warm box with "See all" as its last row (in the header the title broke onto
  two lines). New order: … notes, Notify me, **Copies** (up), **Usual play times** (now with its own
  header), **For sale at the flea market** (down), expansion's base game, About, categories and
  mechanics, expansions, series, More like this. A box note stays on its copy row when there are
  several copies (unchanged). Same headers since (owner, same day) in the other
  pop-ups, via `.bl-h3` / `.bl-sheet h3.sub` in styles.css: the flea listing (Seller's description,
  Comments), the envelope planner, an exhibitor's pop-up (At their booth, Scheduled sessions), a
  friend's pop-up (You both want, Also on their lists) and the Buy list's Stores. Left small and grey
  on purpose: tile labels, kickers, the map key's groups, the list picker's groups and the page-level
  list headers (`.bl-section`), which work like Apple's grouped-list labels, not content sections.

- **Library: "For sale · N" chip** (owner, same day), after the BGG chips, only in flea season. Narrows
  the Library to games someone is selling (`forSale` filter, phone's list like the BGG filters) and
  shows each row's "Flea · 3 from $35" line (`app-local-results [flea]`). Not a line on every row: about
  1 in 4 library games had a listing at BGG.CON 2026. The game pop-up's flea section already shows from
  anywhere. A saved "on" does nothing out of season (`forSaleOn`).

Left as is (owner, Dec 29): **weight words vs colors.** Colors everywhere (Library rows, flea
market, the game pop-up's explanation) are BGG's: green under 3, orange 3–3.9, red 4+. Words
(`weightBand`: filters, the game pop-up) are Light under 2, Medium 2–3, Heavy 3+. So a 2.5 game is
green but "Medium", and the first-run tip says "green light, orange medium, red heavy".

## Speed review from a video checklist (Dec 30, 2026)

N+1 queries, indexes, caching, lazy images, optimistic UI. Already in place: Firestore's automatic
single-field indexes plus `firestore.indexes.json` for the server's collection-group queries;
caching at every layer (Firestore persistent cache, service worker for the data files and
Tabletop.Events answers, the con list, notice.json); `loading="lazy"` with sizes on every cover.
Built:

- **Optimistic My Lists** (`ListsComponent.optimistic`): adding, removing (one or picked) and Played
  move the rows at once; a list's games are one document saved by transaction, so before this nothing
  moved for the 1-3 s the server took on con Wi-Fi. A failed save puts back the server's last copy
  (`lastServer`) with the usual message; the "Moved to Played" message and the bell change still wait
  for the save (the December outage tests).
- **Bells in one request** (`BggService.recentCheckins`, `WatchService.check`): with 3+ bells, one
  request for the latest 100 check-ins still on the shelf instead of one per game, like the server's
  watcher. A bell not in it hasn't come back as long as the list reaches back to the last full check;
  otherwise (first check, app away a while) those games are looked up one by one as before.
  Tabletop.Events has no documented "several ids" lookup, so the check-in list is the way. Mostly a
  behind-the-scenes gain: their API guide asks for no more than 1 request a second, and 10 bells
  sent 10 back to back; for people it's a faster check on slow Wi-Fi (one round trip), same
  2-minute rhythm. 25 items, not 100: each is a full game record, so 100 used more data than a few
  single lookups.
- Left as is: Alerts history looks up its games 4 at a time, only while the tab is open.
- **Undo for Played** (owner, same day): the message comes every time now, under any filter ("Moved
  to Played" on All, "Marked Zoo Vadis as played" elsewhere), with Undo, and the "How was …?" pop-up
  has "Not played yet? Undo" while it's open. Undo moves the game back at once, closes the pop-up,
  turns the bell back on as it was (`WatchService.restoreWatch`) and keeps any rating picked; its
  save waits for the Played save so the two can't land in the wrong order (`undoPlayed`).

## Progress count and a balanced refresh icon (Dec 30, 2026)

- **My Lists: "Checking 12 of 30…"** under the list name while statuses load (`checkTotal`,
  `checkDone`, `queueDetails`); "Checking 30 games…" before the first answer, then "Updated just
  now". NN/g: a spinner alone is for 2-10 s waits; past 10 s show how far along it is, and a list of
  30-40 games on con Wi-Fi takes that long. Same-width digits so it doesn't jiggle.
- **New refresh icon** (all three places: My Lists, Events, Account): two arrows on one circle
  centred on the grid, each the other turned 180°. The old one's circle sat 1 unit above centre
  (drawing centre 12, 11.09) with one arrowhead on the side, so it looked off and wobbled while spinning.

## Lists work offline: send later (Dec 30, 2026)

Owner's pick ("A") over moving list games out of one array (that needs a Firebase deploy and a data
move). `ListOutboxService`: adding, removing and Played go through `GameService` → `outbox.save`.
Sent now when possible; when the network is the problem (offline, `unavailable`,
`deadline-exceeded`) the change is kept on the phone (localStorage `bgglibrary.listOutbox`, per
account) and sent in order on `online`, when the app comes to the front, every 30 s while anything
waits, and at start. A list with changes waiting queues new ones behind them. Every change is keyed
by game id, so sending twice can't double anything. My Lists shows waiting changes on top of the
server's copy (`applyTo`, also after a reload offline) and "Waiting to sync" under the list name;
messages: "Saved on this phone. It'll sync when you're back online." once, then "Synced N changes".
A change the server refuses when it arrives is dropped with a message and the server's copy shows
again (`rejected$`). **New lists offline**: `createWithRef` no longer refuses offline; the batch is a
plain write Firestore keeps on the phone itself (persistent cache) and the list shows at once; the
outbox waits for it (`waitForPendingWrites`, max 10 s) before adding games to it. Renaming, sharing
and deleting a list still need a connection. Limits: no background sync on iPhone (Safari), so
waiting changes go out while the app is open; Safari can clear them after 7 days unused unless the
app is on the Home Screen.

## Algorithm review: O(1) / O(log n)? (Dec 30, 2026)

Hot lookups are already O(1) maps/sets: game by id (`gameById`), by name (`byName`, `copiesNamed`),
cover by id (`thumbById`), flea copies by BGG id (`byBgg`), saved listings, list ids, the Library's
`fleaByBgg`. Scans timed with the real data (laptop; an iPhone maybe 3-5x slower, still far under a
16 ms frame): library search per keystroke 0.22-0.26 ms over 9,106 games, library sort by name
1.1 ms, flea filters 0.4-0.6 ms over 10,696 listings, flea sort by price 2.5 ms. Search matches words
anywhere in a name, so it scans; a word index would save ~0.2 ms a keystroke for memory and start-up
work, worth it only at 100k+ items. The other nested loops are over tiny lists (4 rating choices, a
few map rooms, the selection). Decision: no change; the time goes to the network and drawing.

## Security review (Dec 29, 2026): to-do

Clean: no secrets in the code or in the git history (detect-secrets on all files; history searched
for private keys, service-account JSON, GitHub/AWS/Slack tokens, BGG token values, VAPID private key).
What's in the code is public by design: the Firebase web config (`apiKey` etc.) and the VAPID public
key. The service account, BGG token and VAPID private key live only in GitHub/Firebase secrets.
`firebase-debug.log` was committed once and removed (emulator log, nothing secret).

1. [ ] **Emails can be listed (server, needs owner's OK).** `users` allows `list` with `limit == 1`, but
       nothing stops paging with cursors, so anyone who signs in could read every user's email one
       document at a time. Fix: look friends up by exact email through a `get`-only doc
       (`emails/{email} -> { uid }`, each user writes their own) or a callable function, then drop `list`.
2. [ ] **Restrict the Firebase API keys** (Google Cloud console → Credentials): HTTP referrer
       `bryant1092.github.io/*` (+ localhost for testing) and only the Firebase APIs the app uses.
3. [ ] **Turn on App Check** (reCAPTCHA Enterprise for web; free up to 10,000 checks a month) and
       enforce it for Firestore once the app sends tokens. Not set up today.
4. [ ] **Server packages:** `npm audit fix` in functions/ (node-forge, websocket-driver; no breaking
       changes), then deploy (needs owner's OK).
5. [ ] **Angular 19 → 22** before BGG.Spring 2027: 19 gets no more fixes. Of the advisories, the one
       that touches this app is the service worker's header leak on cross-origin redirects; the
       others are for server-side rendering/hydration, which the app doesn't use. A project of its own.
6. [ ] **Workflows:** pass `FIREBASE_SERVICE_ACCOUNT` through `env:` and `printf '%s' "$SA"` instead
       of `echo '${{ secrets... }}'`, and consider storing it base64-encoded (GitHub: JSON secrets may
       not be fully redacted in logs). Add `permissions: contents: read` to the workflows without one.
7. [ ] Check Firebase Auth → Settings → "Email enumeration protection" is on.

## Features to build

New features the owner wants, not built yet. Mockups are kept privately by the owner; ask for
them before building.

- [ ] **Popular page: "Right now" and saved hours** (designed Dec 24, 2026; mockup shown in chat).
      - **Name:** the Top 100 page becomes **Popular** (plain, descriptive label, NN/g), not a new
        tab (five tabs is the iPhone limit; Apple: fewest tabs, no overflow). Library home row:
        "Popular · BGG.CON 2026 · #1 …"; during a con "Popular right now · Live · #1 …".
      - **Segmented control** at the top: **Right now** | **Top 100** (Apple: segmented control for
        closely related subviews, ≤5 segments). Shown only while a con is live; between cons the
        page is Top 100 alone (no empty view). Same chips (Available now, Players, Play time).
      - **Right now:** most checkouts in the last hour, "6 checkouts this hour"; ties by most
        recent checkout. **Hour ▾** field to look back at each saved hour ("Fri 2–3 PM").
      - **Server (needs the owner's OK to deploy, before the May 2027 con):** the watcher keeps one
        rolling "last hour" doc (every 5 minutes, per the Dec 24 audit; was planned every minute) and
        saves each finished hour's top 25 into one document per con day (per the audit; was one per
        hour). Estimate: under 5% of Spark's free Firestore
        limits (20k writes, 50k reads a day, 1 GB).
      - **Saved hours are for during the con only (owner, Dec 24):** after the con Top 100 is the
        record that's kept. The con report workflow first writes a short summary into the README
        (busiest hours per day, top game each hour), then the hourly docs are deleted automatically
        14 days after the con, like prize badge numbers. Hour ▾ shows only during a con.
      - **Library status + games out by shelf (owner, Dec 24):** "Library: Busy · 52 checkouts this
        hour · 38% checked out" at the top of Right now and on the Library home row (Busy at 1.3× a
        typical hour this con, Quiet at 0.7×; a word, not color alone). Colors (research Dec 24:
        Carbon / Dynatrace / Red Hat status meanings; Google Maps busyness uses words first):
        Quiet green, Normal gray, Busy amber (a warning, not red = error), all the same light-tint
        style with dark text and a thin border (6:1+ contrast) so none is louder than the others. Tapping it opens "Games out by
        shelf": New (NEW, 1,015 copies), New card games (CARD RACK NEW, 218), Card games (CARD RACK,
        719), Everything else (A–Z, #, Oversized, Fluxx bin), each "70% checked out", a bar and
        "303 of 1,015 still on the shelf", most picked-over first. Every number says what it counts
        (owner: a bare "70%" could mean out or on the shelf); the card is "Checked out by shelf". Shelf counts refresh every 5 minutes (a few extra Tabletop.Events
        requests); "this hour" every minute.
      - **App part built Dec 24, 2026** (`service/con-now.service.ts`, Library "Popular"; sample data
        tested). Shows only while the library is open (config/conventions.ts days) and meta/conNow
        was updated in the last 15 minutes. Firestore rules for meta/conNow and conHours are in
        `firestore.rules` but **not deployed yet** (deploy with the server part). Data the server writes:
        `meta/conNow` = { conId, conName, updatedAt, games: [{ name, ids, count, thumb, bggId, last }]
        (top 25, last 60 min), checkoutsThisHour, typicalHour, out: { updatedAt, groups: [{ key, label,
        out, total }] } }; `conHours/{conId}_{YYYY-MM-DD}` = { conId, date, hours: [{ hourStart, checkouts, games }] }
        (one document per con day; owner approved Dec 24).
      - **Only while the library is open (owner's rule):** the hour tracker runs only during the
        library's posted hours for that con, plus 1 hour before and after (owner, Dec 24: late
        check-ins and the overnight desk pile; hours in `src/app/config/conventions.ts` `days`),
        and skips any minute with no checkout activity in the last 30 minutes (early closing).
        Recommended: apply the same open-hours gate to the whole watcher (alerts, statuses); running
        all night was most of Nov 2026's CPU charge ($0.44, covered by the free tier).
- [x] **Top 100 by con.** *Built Dec 16, 2026*, as designed below, inside the Library tab (its
      chips, game sheet and + work there): the home row between cons, the page with the Con ▾
      field, dates and checkout total, and "#1 · 82 checkouts" on each row. The live card's "See
      all" opens it on "This con (live)"; the old "This con" sort option is gone. **After each con,
      before the next one's library opens:** `node scripts/save-con-top.mjs` (saves the final top
      100 from `meta/conCheckouts` to `public/con-top/`) **and** `node scripts/save-con-times.mjs` (adds
      the con's play times from `meta/conPlayTimes` to its season in `public/con-times/`, keeping a copy
      in `data/con-times/`), **then** `node scripts/score-play-estimates.mjs` (scores and tunes the
      "usually back" guesses on that con's play log, updates `public/con-times/tuning.json`; paste its
      scorecard into the changes table), then commit and deploy. BGG.CON 2026 is
      saved (Dec 16). Original design notes:
      (designed Dec 14–15 2026; the owner likes the direction). Save each
      con's final "Most played this con" top 100 and let people switch between cons.
      - **Data:** when a con ends, save its final ranking (`meta/conCheckouts`) as a static file
        shipped with the app, one per con (e.g. `public/con-top/<conId>.json` plus an index). No
        database reads, works offline, free on Spark. Starts with BGG.CON Fall 2026, which is
        still saved in Firestore. Older cons can't be rebuilt: Tabletop.Events only keeps a
        lifetime checkout count per copy.
      - **Top 100 page:** title, a **Con ▾** field at the top (same look and sheet as the My
        Lists list picker; Apple: a pop-up button for one-of-many choices), a line with the
        dates and checkout total, the Players / Play time / Available now chips, and ranked
        rows (rank, cover, name, Available/Out, 📍 shelf, "82 checkouts", round ＋ with its
        "List" label).
      - **Con picker sheet:** newest first. During a con, "This con (live)" sits on top (the
        live list, updated every 10 min); between cons only finished cons are listed.
      - **Library home, between cons:** one row under the filters, "🏆 Top 100 by con", with the
        latest con and its #1 game ("BGG.CON Fall 2026 · #1 Hell of a Deal"). It opens the page
        on the latest finished con. The picker is only on the Top 100 page, not the home page.
      - **Library home, during a con:** the "Most played this con" card shows as before and
        replaces the row; its "See all 100 ›" opens the page on "This con (live)". The old
        "This con" sort option is removed, since the page replaces it.
      - Not a sort option: a con's top 100 is a different set of games, not an order of the
        library (Baymard: sorting orders what's there, filtering narrows it).
      - Related switch: `SHOW_CON_MOST_PLAYED` in `src/app/config/features.ts` (off since
        Dec 14, 2026) controls only the live card.
- [x] **BGG ratings, weight, rank and best player count.** *Built Dec 15, 2026* (BGG XML API
      approved Dec 15; token in the GitHub secret `BGG_TOKEN`, never in the app). See
      "BoardGameGeek data" under Keeping library data fresh. The required **"Powered by
      BGG" logo** is BGG's own SVG (`public/bgg/powered-by-bgg.svg`, `-dark.svg` for dark mode),
      added Dec 16, 2026 from the files BGG sent; it links to the game's BGG page.
- [ ] **More BGG ideas, not built:** BGG wishlist import (needs a server to call BGG per
      user) and "The Hotness" (what's trending on BGG that the library has). Also on hold (Dec 16,
      owner): real "how to play" videos from BGG's video list (instructional, user-voted) in place
      of the YouTube search; "Combines with" for games BGG links as integrating (Star Realms boxes,
      Dominion sets) when the library has them; "Newer version: …" for remakes; award badges (check
      first whether the API has them). Skipped: editions/languages, popularity counts, reviews.
- [ ] **More accurate "series in the library"** (owner asked Dec 16, 2026; not built). Today the game
      pop-up counts a BGG series only when the games' names contain the series name
      (`util/series.ts`), because BGG calls both real series and publisher product lines "series"
      (Incan Gold was listed with Gryphon's "Bookshelf" games). That misses real series whose games
      don't share a name (e.g. "Arkham Horror Files": Eldritch Horror, Mansions of Madness). Plan:
      1. **Keep BGG's family label** in `scripts/bgg-ratings.mjs` (today "Game: " and "Series: " are
         both stripped): "Game:" families (BGG's own grouping of one game's versions and spin-offs)
         always count; the name rule stays only for "Series:".
      2. **Use BGG's per-game links**: "reimplements / reimplemented by" (Incan Gold ↔ Diamant: "Other
         version in the library") and "integrates with" (Star Realms sets) as an "Also related" line
         next to expansions and series. Covers the "Combines with" / "Newer version" ideas above.
      3. **A short hand-made list** in config for the few shared-universe groups BGG doesn't mark as
         "Game:", like the player-count hand corrections.
      Needs the script change and one run of the "BGG ratings (manual)" workflow (~40 min, BGG token
      already in GitHub). Check Incan Gold, Arkham Horror, Catan and Star Realms after.
- [ ] **BGG.Spring 2027 venue map** (May 27–31, 2027, Thu–Mon). It's at the **Hyatt Regency DFW
      Airport**, not the Hyatt Regency Dallas of BGG.CON 2026. Since Dec 16, 2026 the maps are filed
      by event, not year: **"BGG.CON Fall"** (Hyatt Regency Dallas) and **"BGG.CON Spring"** (Hyatt
      Regency DFW Airport) in `src/app/config/venue-maps.ts` and `config/dining.ts`; `config/venues.ts`
      matches every BGG.CON / BGG.Spring to its map, so next year's con needs no renaming (update
      the booths and room uses each year with `scripts/venue-maps`). Sources (owner's Downloads, not in the repo):
      `Hyatt-Regency-DFW-International-Airport-Floor-Plan-English.pdf` (vector: Lobby, 11th-floor
      Executive Conference Level, Ground), BGG's 2025 room-use map and the 2025 and 2026 exhibit
      hall maps (PNG, so booths are placed by hand).
      1. **Built Dec 15, 2026:** the three hotel levels (Ground, Lobby, 11th) with all 56 rooms
         named, elevators, restrooms and place names; the map opens on the Lobby (as every map does). Uses shown only
         where the 2027 Tabletop.Events room name states them (War Games HQ in Cattle Barons,
         Quiet games in Developers, RPGs in Houston); all 30 TTE rooms circle on the map. How to
         rebuild: `scripts/venue-maps/README.md` → BGG.Spring.
      2. When BGG posts the 2027 con map: room uses and the library's room (2025: library in
         Maverick, exhibit hall Enterprise 1–4, open gaming Aviators A / Enterprise 7–8 / the
         "25s" floors, food court Lonestar Hall). Use the 2025 map as the draft. Also confirm the "More places to play" notes (open gaming on the 25s, 16+ on the 11th floor; NOTES in `scripts/venue-maps/cons/bggspring-2027.mjs`) and remove their "from the 2025 map" line.
      3. When the 2027 hall map is out: exhibitor booths; reuse logos by exhibitor name.
      Library hours and rules for 2027 already match the app (Thu 9 AM–midnight, Fri–Sun 8 AM–
      midnight, Mon 8 AM–1 PM; Spring runs Thu–Mon, Fall Wed–Sun). Hot Games: not announced yet.
- [ ] **Food and dining.** *Map part built Dec 15, 2026* (food icons with hours and "Open · until
      1 PM" on the BGG.Spring map, data in `scripts/venue-maps/cons/bggspring-2027.mjs` MARKS).
      *Events → Info list built Dec 16, 2026:* every food icon on the con's map (open now, floor,
      hours, description, prices, menus, Show on map) plus what isn't on the map
      (`src/app/config/dining.ts`: Digital Dining, the Food Court). Still to do: confirm the Food
      Court (vendors, hours, room) once BGG posts the 2027 map. Hotel dining, all on the Lobby level, from the hotel's dining page (Dec 2026; check
      again before the con):
      Jett's Coffee Bar (illy coffee, bagels, pastries, sandwiches, grab-and-go; 5 AM–1 PM),
      Jacob's Spring Grille (American; breakfast buffet 6–10 AM, à la carte lunch 11 AM–2 PM),
      ACES Lobby Bar (cocktails, beer, nightly menu; 11 AM–midnight, kitchen closes 11 PM),
      Mister G's (sushi; reopening Jan 11, 2027, hours not posted), Digital Dining (in-room
      ordering, 11 AM–11 PM). Plus the con's Food Court in Lonestar Hall (2025 map; vendors and
      hours not published). Ideas: a "Food" category on the venue map with hours on tap, a list
      in Events → Info, and "open now / closes soon" like the library badge. Worth pointing out:
      between 2 PM and 11 AM only ACES serves food (Jett's until 1 PM), so the Food Court
      matters for dinner.

## Changes during BGG.CON 2026

Built from an iPhone during the con (Nov 18–22). Newest first; the commit history has details.

| Date | Change |
|---|---|
| Dec 29 | **"N of M" copies count no longer undercounts** (owner report). Drillers showed "2 of 4" on My Lists while its pop-up showed all 4 in: My Lists only checked a game's other copies when the saved copy was out, and the label counted copies not checked yet as out. Now My Lists checks every copy of a multi-copy game, and every list shows the neutral "4 copies" until all copies are known, then "4 of 4" / "all 4 out". `src/app/util/game-format.ts` (copiesText), `src/app/lists/lists.component.ts`. Also the Library list: copies not loaded yet now count toward the total (from the saved game list), so Available first no longer shows "2 of 2" for a 4-copy game whose checked-out copies sit at the end of the list. `src/app/library/library.component.ts`. |
| Dec 29 | **My Lists: one row per game, showing a copy you can take** (mockup with Blorp! and Dino Museum, owner-approved). A list saves the game, not one copy, so each row now follows the whole game: it sits under **Available now** if any copy is on the shelf and shows that copy's shelf (the first on your walk if copies are on different shelves; 27 games are, e.g. Blorp! on NEW and B). It moves to **Checked out** only when every copy is out, using the copy due back first. Two saved copies of one game (possible before Library rows were combined) show as one row; Played, Remove and Select apply to both, and nothing is deleted from the saved list. The header counts rows. The Library's + / ✓ now goes by game, so a list game shows ✓ whichever copy its row shows, and a second copy can no longer be added by accident. No extra Tabletop.Events requests: checked-out rows already asked about the other copies for "1 of 3". Checked on the local Firebase emulator with a throwaway account. `src/app/lists/lists.component.*`, `src/app/library/library.component.ts`. |
| Dec 29 | **Game pop-up: barcodes and picking the right copy** (round 3 mockup, owner-approved). Every copy's barcode is the number printed on its box label (with a QR code). One-copy games show it under the status (15 pt bold; the icon is dropped under 360 pt). A game with several copies opened from a list row is shown as the game: "1 of 2 available" / "All 6 out", a line saying what differs ("2 copies · one is missing pieces", "one has extras") that jumps to the Copies list, "Next one back by" when every copy is out, and the alert switch only then. My Lists rows open it the same way (a list saves a game to play, not the copy someone checked out). The Copies list has one card per copy: barcode, "On the shelf" or "Out 2h 40m · due back by 8:40 PM", and that copy's Missing pieces / Extras / Note tag; sorted extras first, complete, missing pieces, then checked out by due time; 4 shown, then "Show all 12 copies". Only "it's back" alerts outline one copy ("Just back"; GameSheet [focusCopy]). Rules in util/game-copies.ts. Data (Dec 29 full read): 408 games have 2+ copies (most 12), 37 have a copy that differs. |
| Dec 29 | **Copies list for titles Tabletop.Events can't search.** Its search reads a leading "-" as "leave this out" and trips on quotes and "°", so the pop-up's Copies list never loaded for 20 titles such as "-60° (English edition)". When the search finds none, the pop-up now takes the copies from the saved game list (LocalSearchService.copiesByName) and looks each one up by id. |
| Dec 29 | **Ten fixes from the new-user walkthrough** (all owner-approved from the mockup canvas). (1) A 3-step tour after sign-up (find games, lists and alerts, iPhone Home Screen), replayable from Account → "Show the tour" (FirstRunService, first-run-guide.component). (2) During a con only, a "Did your badge win a prize?" card on the Library home until a badge number is saved or "Not now" is tapped; never between cons. (3) The header's Open/Closed status is a button that opens "How the library works" (library-rules.component: badge, 4h/8h, overnight, front desk, Hot Games, hours). (4) ★ and weight are buttons in the game pop-up that explain themselves, plus a one-time quick tip on the list; tips come one at a time (prize card, then tip, then the tab-numbers toast). (5) One row per game with "1 of 3" (the copy icon) after the shelf on Library, search, Shelf view, Popular, Friends' picks and My Lists (other copies' statuses asked for only on checked-out list rows). (6) Name search puts the exact title first, then titles starting with it by popularity (searchRank). (7) The bell became an "Alert me when it's back" switch row in the pop-up, and turning an alert off shows Undo. (8) Plainer words: "Since Nov 14" on the new-games banner, due rules without barcode colours (those moved to How the library works). (9) BGG news is a small banner on the Library home instead of a pop-up. (10) Map floor buttons say 3rd · Atrium · Lobby · Expo and the map opens on the library's floor (replaces the Dec 15 "open on the Lobby" rule); the whole-floor view leaves room for the buttons. |
| Dec 28 | **Two bugs from a new-user walkthrough.** (1) Account's "Alerts for games on my lists" switch showed as a plain grey button: a leftover line from a removed rule (commit 9db5581) made the browser drop its style. (2) In My Lists, tapping the cover of a checked-out game did nothing: the faded cover (opacity) sat above the row's invisible open button; covers now let taps through (`.bl-row-open ~ app-thumb`). The walkthrough report is in the Dec 28 session notes |
| Dec 28 | **Phone-side "too busy" pause.** If Tabletop.Events answers 429 (too many requests) or 503 (overloaded), the phone sends it nothing for 1 minute, or its Retry-After if longer (up to 10 min; doubles if it's still busy within 5 min of the last pause), instead of each request retrying on its own while the others carried on (`NetworkHealth.busy`, in the `tteResilience` interceptor, so every Tabletop.Events request is covered). Statuses go grey with a bar "Tabletop.Events is busy. Paused checking until 1:59 PM…"; the shelf / search status line waits and resumes by itself; Library's Load more says when it'll work again. Same rule as the server (functions/tte-polite.js). Limit: a 429 sent without CORS headers reaches the app as a dropped connection, which still gets the old retry waits and the Wi-Fi bar. Tested: unit tests (no retry, nothing sent during the pause, Retry-After, doubling) and a real browser with a pretend 429: 0 requests in the next 30 s while scrolling, resumed after the minute |
| Dec 28 | **Every other list loads ahead too.** *Shelf view, search results, Popular, Friends' picks:* a row's Available / Out is asked for ~8 rows before it scrolls in (800px, was 200px), and `ShelfService` checks rows on screen first (newest sightings first, a screenful kept top to bottom; rows a fast scroll passed wait at the back instead of in front; "Available now" bulk checks after rows on screen). Measured with a pretend 0.4 s status check on the C shelf: fast scrolling on a phone 6% → 0% of rows on screen still "Checking…", very fast 95% → 23%, iPad 19% → 0%, for ~4% more checks. *Shelf, search results, flea market:* the next chunk of rows is drawn ~1.5 screens before the end (1200px). *My Lists:* covers, shelf, players, time, rating and weight show at once from the saved list (`LocalSearchService.game`) while each game's live record loads (before: name, "?" shelf and "Checking…" only), and games are checked in the order they're on screen. Checked on the local emulator with a 30-game list |
| Dec 28 | **Library list scrolls without stopping.** Each page of 12 takes ~1.3 s from Tabletop.Events, and the next one only started 200 px from the end, so browsing stopped every page or two. Now the next page is fetched in the background as soon as one shows (one page ahead only, used if under a minute old so Available / Out stays current; a new search drops it), and loading starts about a screen and a half early (`blInViewMargin`, with a re-check after each page). Measured with a pretend 1.3 s Tabletop.Events at 390 pt: reading pace 7 stops / 3.5 s waiting → none; fast skimming 9.9 s → 1.4 s. **iPad:** the list scrolls in its own pane there, and a margin around the screen did nothing inside it, so the next page only started once the end was visible; `InViewDirective` now measures against that pane (reading pace on iPad: 6 stops / 5.5 s → none). Showing upcoming rows from the saved list was ruled out: its A–Z order can be a row off Tabletop.Events where games changed since it was saved (checked Dec 28), which would make rows jump |
| Dec 28 | Events tab "Exhibitors" renamed **Shop**: it holds Exhibitors, Playtest and the Flea market, and sharing a name with its first choice made it read as only the vendor list. Links ("Show on map", the game pop-up's flea market card) unchanged |
| Dec 17 | Flea market rows say when each game was listed: "Listed 3 h ago" within a day, else "Listed Oct 3, 9:15 PM" (Dallas time), on a small grey line under the facts with the NEW / On your lists tags; the opened listing says "Listed Sat, Oct 3 at 9:15 PM" |
| Dec 17 | Flea market **seller view**: a listing's "See all" now opens that seller's items with a banner ("‹ Back · Now seeing only GustavMahler's items · 119"). Back (the button, the iPhone back swipe or the browser's back) returns to the full list exactly where you were: same search and filters, same rows loaded, same scroll position. The seller view is its own step in the browser history (`?seller=`); the scroll offset is read from the pinned page while a sheet is open |
| Dec 16 | **Flea market: saves on your account + envelope planner.** Saved listings now follow you when signed in (`users/{uid}/fleaMarkets/{listId}`, one small document per list; signed out they stay on the phone and move to the account at sign-in; works offline). An **Envelopes** card above the list opens the planner from the flea market's own buyer rules (one envelope per seller with their name, table and items, exact cash): tick what you've agreed to buy, change the amount (an auction won, a deal), type each seller's table (A1–H10) from the room plan, see the cash per envelope and in total, **Copy label** ("jfrank · Table C4 · La Granja $30 · Total $30"), and tick **Picked up** during the handover. **Needs the new Firestore rule** (`fleaMarkets` in `firestore.rules`): paste or deploy the rules first; until then saves quietly stay on the phone. Tested: 11 rule checks on the emulator (only you can read or write it), planner at 320 / 390 pt and dark, axe-core clean, 171 unit tests |
| Dec 16 | **Virtual Flea Market** (Events → Exhibitors → Flea market; designed with the owner from mockups, row layout A): every listing on BGG.CON's flea market GeekList with box covers, price, condition, seller, comment count, BGG rating and weight, in the Library row layout (price pill where "Available" goes, condition where the shelf goes). Search games or sellers; filters On my lists (lists + Buy list), New since your last look, Saved, Price, Condition (the phone's own pickers), sort, Show sold. Auctions show "Bid $60+" with a gavel; sold (in the listing or in the seller's comments), removed and claimed listings are recognized and greyed or labeled. Opening a listing: players / time / BGG, "In the con library, shelf F. Play it before you buy.", the seller's other listings, the description (crossed-out text kept crossed out), every comment with the seller's marked and the latest bid, "Copy 'I'll buy it for $20'" / next bid, Save, and Comment on BGG (buying happens on BGG: its API can't post and the app never holds BGG passwords). During flea season the game pop-up says "For sale at the flea market · 5 listings, from $15 · pick up Thu 7–8 PM". The Exhibitors / Playtest chips became a three-way switch (a third chip didn't fit on 320 pt phones). Data: `scripts/bgg-flea-market.mjs` → `public/flea/` (list ~0.4–0.6 MB compressed, loaded only when needed; details in 32 small files), handovers in `FLEA_MARKETS` (`config/conventions.ts`). Checked with axe-core (no issues, light and dark), at 320 and 390 pt; 167 unit + 11 script tests |
| Dec 16 | **Faster alerts, a $1 ceiling, and gentle on Tabletop.Events** (server; takes effect at the next Firebase deploy). "Game is back" alerts: each once-a-minute run now looks every 10 s while the library is open (8 AM–midnight), so alerts should land ~5–15 s after the desk scan (was ~41 s typical); every 30 s while Tabletop.Events answers slowly. Prize wins: the news is checked every 2 min from 5 PM to midnight (BGG posted winners 7–11 PM at BGG.CON 2026), every 30 min otherwise; badge numbers are only read when a post changes. All jobs on a sixth of a CPU core (`cpu: gcf_gen1`): the fast alerts use ~21% of the free monthly CPU instead of ~125% on a full core. **Spending cap**: billing turns itself off at $0.50 for the month (`capBilling`, see "Spending cap"). **Tabletop.Events protection**: a hard cap of 24 server requests a minute per job; pauses when they fail or hang (5 min, then 15), not only on 429/503, and obeys Retry-After; one small request per look (25 check-ins) instead of asking about every bell after a restart or error (the place in the list is saved in `meta/watcherState`); game names and copies come from our own `shelves/search.json` instead of Tabletop.Events' slow name search; at most 2 requests at a time; the User-Agent now carries the app's public address; the jobs do nothing between cons. Big statistics fields are no longer indexed (`firestore.indexes.json`). Code: `functions/watcher.js`, `tte-polite.js`, `game-list.js`, `billing-cap.js`, 35 server tests (a pretend Tabletop.Events checks request counts) |
| Dec 16 | **Sharp covers for edition games** (owner spotted -60°, Final Titan and JinxO staying blurry, and guessed "(English edition)" was the cause: it was). ~290 games, mostly "(English edition)" entries, show their edition's own box on Tabletop.Events, not BGG's main picture (JinxO's BGG main picture is the Indonesian box), so the same-picture rule kept them at the soft 100×100. The BGG ratings workflow now looks up each game's editions and uses the one with the library's exact picture: 288 of 290 fixed (list rows 150 px, pop-up and More like this full size). Of the 19 left, 7 identical boxes use BGG's picture (`pics` in search.json) and 12 keep the library's picture because BGG's shows a box you won't find on the shelf (`data/keep-library-pictures.json`, checked by eye). Also fixed: picture numbers are read from the file name (Pug Time's link had "pic1" in its random code). Sharp list pictures: 8,605 → 8,979 of 9,106; the rest have no BGG link or no picture. New workflow choice "Only refresh edition pictures" (~8 min) |
| Dec 16 | **Play-time guesses that learn**: the server now logs every checkout's real out and back times (`conPlayLog`, one public document per con day, game times only). After each con, `scripts/score-play-estimates.mjs` replays the con in order, guesses every return from only what the app knew at that moment (at checkout, 1 h and 2 h in), scores the guesses (within 15 / 30 / 60 min, typical miss, how often "usually between" held the return) against a hindsight best, tries 51 combinations of the estimate's settings and saves the winner to `public/con-times/tuning.json`, which phones use. The pop-up shows ranges once time bands exist: "Usually back between 2:30 and 3:45" (or "by 3:45"), "Usually out 1h 10m–2h 50m per checkout". A dry run on a pretend con built from BGG.CON 2026's numbers: ~13% of guesses within 15 min, ~25% within 30, ~49% within an hour, against a hindsight best of 25 / 39 / 61%: most of the miss is how differently people keep the same game, not the math |
| Dec 16 | **Play times that build up con after con**: the game pop-up's "Usually out about 1h 20m per checkout" and "Usually on the shelf about 25 min" now add this game's numbers from every past con of the same season (BGG.CON = Fall, BGG.Spring = Spring, kept apart; the other season counts half) to this con's as it happens, so a game no longer starts from zero each con. A game with only 1–2 checkouts is steadied by similar games (same BGG play time and weight range), and the line says so ("From 1 play at past cons + similar games"). "Often back sooner, around …" for a copy that's out takes into account how long it's been out already. The server now also counts checkouts in time bands (under 30 min, 30–60, … 10 h+) so from the next con the typical time is the median, which a few games left out for 9 hours can't drag up. History files: `public/con-times/` (saved with `scripts/save-con-times.mjs`, BGG.CON 2026 saved); math in `util/play-estimate.ts` |
| Dec 16 | Venue map stays sharp zoomed in: the map is only marked “moving” (`will-change: transform`) during a gesture, so ~0.2 s after you stop, Safari redraws labels, numbers, icons and the floor drawing at the new zoom instead of stretching the first picture (labels were blurry and pixelated at max zoom on iPhone) |
| Dec 16 | Spring map: Wildcatters (Ground) keeps its south-west corner (it was cut along Aviators Hall's wall line past where that wall ends; `trimFrom` in `build-floors-dfw.mjs`); room cards without a description no longer start with “·” |
| Dec 16 | Spring map: the Stinson Room (Lobby) and Aviators B (Ground) outlines follow their curved walls; they were cut straight across because the PDF converter kept only each curve's end point (fixed in `scripts/venue-maps/pdf2svg.mjs` and `build-floors-dfw.mjs`, so future map builds get curves right) |
| Dec 16 | Venue maps filed by event, not year: “BGG.CON Fall” (Hyatt Regency Dallas) and “BGG.CON Spring” (Hyatt Regency DFW Airport). `config/venues.ts` matches every BGG.CON / BGG.Spring to its map and dining list, so BGG.CON 2027 and later get the Fall map with no renaming |
| Dec 16 | Venue map: the temporary con switcher is off (`SHOW_MAP_SWITCHER = false`), so only the upcoming con's map shows (BGG.Spring 2027) |
| Dec 16 | Game pop-up: **Back** to the game you came from (“‹ Incan Gold”, up to 10 games, back to where you were scrolled; × or swiping down closes and forgets them; works across tabs, `shared/game-sheet-history.ts`). Long titles (over 30 letters) take the full width under the cover, and the “Check-in/out hasn't updated” warning sits full width under the title (the longest name was 12 lines on a 320 pt iPhone, now 4) |
| Dec 16 | Game pop-up "series in the library": only real series of the same game (the series name is in the games' names, util/series.ts). BGG also calls publisher product lines "series" (Bookshelf, Small Box Big Game, Dice Tower Essentials, Two-player games…), so Incan Gold listed unrelated games; those no longer show, and their games can appear in "More like this" again |
| Dec 16 | **Signed-in outage tests** (local Firebase emulators, 2 throwaway accounts: lists, adding from 5 places, Played, bells, Select → Remove, Buy list, likes, new lists, a friend request; online, Tabletop.Events failing, Firebase unreachable, offline, back online): changes that must reach the server (adding / removing games, Played, new lists, Meeple code, accepting / removing friends) now fail with a message at once offline and within 10 s when Firebase can't be reached (before: no message at all); "Moved to Played" only shows once it's saved; offline wording for new lists. Lists, opening games, the Buy list, bells and likes keep working throughout. |
| Dec 16 | Desk-down switch on plus a `notice.json` message: one banner (your message plus "Since …") instead of two saying the same thing |
| Dec 16 | **Outage tests** (Tabletop.Events hanging and returning errors, BGG images down, Firebase blocked, each with the phone online): opening or adding a game never dead-ends any more (search, shelf rows, Top 100 / Most played, Friends' picks, links and notifications all use the live record within 4 s, else what the phone has); a hanging Tabletop.Events now greys statuses and shows the bar within ~10 s (was ~50 s); BGG images down: covers already seen still show (the browser keeps them; BGG allows 5 years), never-seen ones show letter tiles (Tabletop.Events’ covers are BGG’s images too, so there’s no second copy); Firebase down leaves the Library, Events, maps and Top 100 working. |
| Dec 16 | **Offline, round 3**: slow Wi-Fi where Tabletop.Events only answers from the saved copy (~8 s) now greys statuses too, with the "Wi-Fi is struggling" bar; Account says "Not saved for offline" if iPhone cleared the saved files (no false "Ready offline"); a "game is back" notification or shared game link opens offline from saved data; from two weeks before a con the "About" details of your list games and the Hot Games are saved for offline. |
| Dec 16 | **Offline, round 2**: while offline (or Tabletop.Events isn't answering) every status on every screen turns grey (Available / Out pills, Events seat counts), so a saved "Available" never looks live, and the offline bar says "Grey statuses are the last ones this phone saw"; the game pop-up drops "now" from "Available now". The offline bar is also on Account and the sign-in page, with what needs a connection there. No more "Checking…" forever offline (search results, Top 100, Most played, Friends' picks); offline requests fail fast (one try) instead of retrying for several seconds. |
| Dec 16 | **Offline after one visit** (tested with the service worker’s own requests cut): shelves open offline (rebuilt from the saved search list, identical to the shelf files, no extra download); Top 100, the header logo and the “Powered by BGG” logos are saved on the first visit (were broken images offline); schedule, Exhibitors and Playtest are saved on the phone, and from two weeks before a con the schedule and exhibitors are saved in the background even if Events is never opened; Exhibitors / Playtest no longer show placeholder rows forever, and offline the empty states say “not saved on this phone yet”; Recently viewed and shelf rows stop saying “Checking…” forever. Account: “Search, shelves, maps and Top 100 work without a signal.” |
| Dec 16 | **Faster launch**: the top of the Library’s first page (6 games, A–Z) shows from the phone’s saved list while Tabletop.Events answers, with a shimmering status pill until Available / Out arrives (same games, same order, nothing moves at the swap; covers start ~1.4 s sooner on good Wi-Fi; drawn in its own step so a slow phone isn’t blocked, checked with an A/B Lighthouse test: first paint 5.1–6.0 → 4.6 s, largest content 13.3 → 12.3 s). Google’s sign-in helper (~130 KB from three Google servers) now loads only when someone taps Continue with Google, not at every launch |
| Dec 15 | **App audit**: lint 137 warnings → 0 and now blocking (Tabletop.Events and Firestore data typed, outputs renamed `listToggle`); unit tests 70 → 90 and now blocking; Angular 19.2.5 → 19.2.25 and safe dependency security fixes; unused packages removed (ng-bootstrap, Popper, Bootstrap Icons, Angular Localize) and the unused auth performance trace, ~45 KB less at launch; realistic size budgets; 404 page gets a way back to the Library (the nav is hidden there); Events filter bars are a screen-reader landmark; Events no longer scrolls sideways on 320 pt screens (the header row didn’t fit; the logo hides there); VoiceOver reads the game pop-up’s Categories / Mechanics chips as buttons again. Smoke-tested every tab in WebKit at 375 and 320 pt, light and dark, with axe-core |
| Dec 16 | "More like this" cards sharp: BGG's original cover fades in over the 150 px one for cards on screen only (cover links in small files, public/bgg/images, built by bgg-ratings.mjs or scripts/bgg-image-index.mjs); pin icon instead of "Shelf" in the pop-up's lists |
| Dec 16 | Venue map controls (floors, zoom, Map key) 16 pt from the screen edges (was 12–14), plus the iPhone home-bar area at the bottom and the notch area when sideways |
| Dec 16 | Header badge between cons: the next con and its dates always show ("BGG.Spring 2027 / May 27–31"); 30 days out the countdown is added ("May 27–31 · in 30 days"). It used to be hidden until 30 days out, which looked broken after BGG.CON ended |
| Dec 16 | Game rows, round 2: BGG weight on every row (solid icon + number in BGG's colors), floating buttons so long names and tags get the full width, My Lists' bell becomes "Notify" beside the status, no repeated "Available" pill in My Lists' Available now |
| Dec 16 | Game rows redesigned: one 4-line layout in every list, rating spot fixed, sort numbers on line 4, long play times in hours, 52 pt pictures, warning tags wrap cleanly; My Lists in walking order (NEW, card racks, A–Z) with the pin on its shelf badge |
| Dec 15 | **BoardGameGeek data** (BGG XML API, approved Dec 15): Weight and Type filters, "best at this count", Highest rated and BGG rank sorts, ★ on rows; game pop-up gets rating / weight / rank, About, type chips, expansions and base game with shelves, More like this, full cover. Details in "BoardGameGeek data" |
| Dec 15 | BGG round 2: Geek rating for Highest rated, "#32 in Party Games", players' age, series in the library, weight vote count, blank player counts / times filled from BGG; Rating filter (8 / 7.5 / 7 / 6.5 and up); sharp pop-up cover from BGG's original |
| Dec 15 | Fall (Dallas) map: temporary con switcher on the map; elevators and escalators placed on the drawing; hotel dining with hours (Coffee's Post, overnight Corner Market, Centennial, Monduel's, Parrino's Oven, Crown Block atop Reunion Tower) from the Hyatt's April 2026 dining page and menus |
| Dec 15 | Map icons by importance (Mapbox-style priority and collision): restrooms, elevators and stairs show small on the whole-floor view, food and full size from the first zoom; Map key → tap a place type (e.g. Restrooms) to show all of them at any zoom, with a count and dots on other floors |
| Dec 15 | Venue map: solid AIGA/DOT-style icons (restrooms, elevators, escalators, stairs, food) you can tap for a card (where, "near …", where stairs and elevators go, food hours with Open/Closed); **Map key** sheet (only what's on that con's map); **My events** chip (your starred events' rooms today); **Share** a room or icon ("Meet me here" link, `?place=`); guest stairs on the BGG.Spring map (exit stairwells left off); thicker outer walls (`scripts/venue-maps/thicken-walls.mjs`); room names dark with a light outline in both themes; first-time "pinch to zoom" hint |
| Dec 15 | BGG.Spring 2027 venue map (Hyatt Regency DFW Airport): 3 floors, 56 rooms; floor picker top-down (11, L, G); room names wrap inside their room |
| Dec 12 | Back to the top: tap the tab you're on (again at the top = search box), or tap the page title (Library, My Lists, Alerts, Account) |
| Dec 12 | Library "Most played (all time)" sort shows each copy's checkout count ("137 checkouts") |
| Nov 23 | Library: New chip, "N new games since your last visit" banner and tab number (new games BGG adds between cons) |
| Nov 23 | Every add-to-list button (Library, search, shelves, Most played, Friends' picks, a friend's list) shows a small "List" label under the round ＋ / ✓ |
| Nov 23 | Screen readers: add-to-list, bell and map buttons no longer announce a pressed state on top of a label that already says it |
| Nov 22 | "Board Games Dallas" store renamed to its real name, Common Ground Games |
| Nov 22 | "Check prices" is a two-column grid of store cards (letter tiles, equal heights); Walmart added |
| Nov 22 | Buy list "Check prices" sorted A–Z by store name |
| Nov 22 | Buy list "Check prices" adds Barnes & Noble, Books-A-Million, Miniature Market, Noble Knight, Tanuki Games and Game Kastle |
| Nov 21 | Direct bell checks (after a restart, new bells, untrusted check-in list) also look at the game's other copies |
| Nov 21 | Server watcher checks every minute instead of every 2 (one run at a time so runs can't overlap) |
| Nov 21 | Pop-ups above the tab bar stack instead of overlapping (toast above "New from BGG"); Alerts tab status "May be wrong" → "Not sure" so it fits its pill |
| Nov 21 | Tabletop.Events outage handling: games open offline, Library lists all games from the phone, fast-fail requests, one banner |
| Nov 20 | Bells answer to any copy of a game (5-copy games like Hell of a Deal); 15-minute quiet period for automatic bells |
| Nov 20 | Pre-deploy checks (lint, functions syntax, tests report-only) in gentle mode |
| Nov 20 | Notification titles drop edition notes so "is back" fits |
| Nov 20 | Game sheet action bar pinned to the bottom (fixed iPhone gap); "is back" toast with cover and location pin |
| Nov 20 | UX audit fixes: scroll-away headers on Library and My Lists, named add/remove toasts, map link on Location, prize card first and win banner, one-field Name and no confirm-password on sign-up, always-enabled submit buttons, "Marked to buy" |
| Nov 20 | Prize drawings: each drawing numbered with win / no win, pickup deadline and countdown |
| Nov 20 | Alerts tab (notification center) with badge; notification taps open it |
| Nov 19–20 | Copies list in game details (last scan per copy, "may be out / may be back") |
| Nov 19 | Desk-outage handling: watcher on the server, banner, held-back alerts, manual switch in `notice.json` |
| Nov 19 | Played section with history in My Lists; bell off for ticked games |
| Nov 18–19 | Deploys moved to GitHub Actions; Firebase deploys via a service account |
