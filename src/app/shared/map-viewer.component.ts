import { afterNextRender, AfterViewInit, ChangeDetectionStrategy, Component, computed, DestroyRef, effect, ElementRef, HostListener, inject, NgZone, OnDestroy, signal, untracked, viewChild } from '@angular/core';
import { fadeFrames, ghostOnRemove } from '../util/view-transition';
import { ConventionMaps, FloorId, PlaceKind, Pt, VenueBooth, VenueMark, VenueRoom } from '../config/venue-maps';
import { EventsService } from '../service/events.service';
import { MapService, markId } from '../service/map.service';
import { ToastService } from '../service/toast.service';
import { dallasDateKey, formatLibraryTime, libraryStatus } from '../util/library-time';
import { hoursStatus } from '../util/dining';
import { IconComponent } from './icon.component';
import { PICTO_NAMES, PictogramComponent, PictogramKind } from './pictogram.component';
import { SHOW_MAP_SWITCHER } from '../config/features';

/** Stage pixels per PDF unit (the floor plans are in the PDF's page units). */
const U = 4;
/**
 * Colors for room uses. They echo the printed BGG.CON map so the app matches the signs at
 * the venue; every room also shows its name, so color is never the only cue.
 */
const KIND_COLORS: Record<PlaceKind, string> = {
  open: '#F2B27A', sched: '#C9A0DC', special: '#EF9A9A', exhibit: '#7FD3DA', library: '#9ED8D8', hot: '#E05A4E', quiet: '#D8E08A',
  calm: '#C6DFA0', rpg: '#C25B5B', war: '#7FAE6E', proto: '#A58AD6', service: '#CFCAC4', other: '#E6E2DC',
  // A meeting room whose use the con hasn't announced yet (BGG.Spring 2027 before its con map is
  // out): the hotel plan's own lavender, so it reads as "a room" without suggesting a use.
  room: '#D3D7E5',
};
/** What each room color means, for the Map key (only colors on the current con's map are listed). */
const KIND_LABELS: Record<PlaceKind, string> = {
  library: 'Library', hot: 'Hot Games', open: 'Open gaming', sched: 'Scheduled games', special: 'Special events',
  exhibit: 'Exhibit hall', rpg: 'RPGs', war: 'War games', proto: 'Playtesting (HomeGrown)', quiet: 'Quiet games',
  calm: 'Sensory-friendly room', service: 'Lounges and services', room: 'Room, use not announced yet',
  other: 'Hotel space, not for the con',
};
const KEY_ORDER: PlaceKind[] = ['library', 'hot', 'open', 'sched', 'special', 'exhibit', 'rpg', 'war', 'proto', 'quiet', 'calm', 'service', 'room', 'other'];
const ICON_KINDS: PictogramKind[] = ['wc', 'elev', 'esc', 'stairs', 'food'];
/** A tappable place icon's stable id (shared links use it): kind, floor and spot. */
// markId: a map icon's id in selections and share links (service/map.service.ts, shared with Events → Info).

// 'mine' (My events) is its own chip, shown only when you have starred events today.
type Filter = 'all' | 'library' | 'open' | 'sched' | 'quiet' | 'mine';
const FILTERS: { key: Filter; label: string; kinds: PlaceKind[] | null }[] = [
  { key: 'all', label: 'Everything', kinds: null },
  { key: 'library', label: 'Library & Hot Games', kinds: ['library', 'hot'] },
  { key: 'open', label: 'Open gaming', kinds: ['open'] },
  { key: 'sched', label: 'Scheduled & events', kinds: ['sched', 'special', 'proto', 'rpg', 'war'] },
  { key: 'quiet', label: 'Quiet spaces', kinds: ['quiet', 'calm'] },
];

/**
 * Area centroid of a shape (where its label and the view center go). A plain average of the
 * corners leans toward curved edges, which have many points (the hall's foyer curve).
 */
const center = (pts: Pt[]): Pt => {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x0, y0] = pts[i], [x1, y1] = pts[(i + 1) % pts.length];
    const k = x0 * y1 - x1 * y0; a += k; cx += (x0 + x1) * k; cy += (y0 + y1) * k;
  }
  if (Math.abs(a) < 1e-6) return [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];
  return [cx / (3 * a), cy / (3 * a)];
};
const bounds = (pts: Pt[]) => {
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  const x0 = Math.min(...xs), y0 = Math.min(...ys);
  return { x0, y0, w: Math.max(...xs) - x0, h: Math.max(...ys) - y0 };
};
/** CSS clip-path polygon for a shape, relative to its bounding box. */
const clipFor = (pts: Pt[], b: { x0: number; y0: number; w: number; h: number }) =>
  'polygon(' + pts.map(([x, y]) => `${((x - b.x0) / b.w * 100).toFixed(2)}% ${((y - b.y0) / b.h * 100).toFixed(2)}%`).join(', ') + ')';
/** "Escalators To Lobby" style for the PDF's all-caps labels. */
const tidy = (s: string) => s.toLowerCase().replace(/(^|[\s/(-])([a-zà-ü’'])/g, (_, a, b) => a + b.toUpperCase())
  .replace(/ (And|To|Of) /g, m => m.toLowerCase()).replace(/Dart/g, 'DART').replace(/’S\b/g, '’s');

/**
 * Full-screen venue map: the hotel's real floor plans with BGG.CON's rooms colored by use,
 * and the exhibit hall's booths (with exhibitor logos) on the Exhibition level.
 *
 * Follows Apple's indoor-map guidance and common map UX research (see the commit message):
 *  - a floor picker with short labels, opposite the zoom buttons;
 *  - detail grows with zoom: rooms always, then landmark icons and place names, then booths,
 *    logos and booth numbers, so the map never gets cluttered;
 *  - the selected place gets an outline in its exact shape and the rest fades; a card that
 *    doesn't block the map shows what's there now and next (from the schedule);
 *  - a searchable list of every place is the text alternative to the map;
 *  - north-up and no rotation: phones can't locate you indoors, so landmarks orient you.
 *
 * Gestures (drag, pinch, double-tap, wheel) run outside Angular's change detection and write
 * the transform straight to the element, so moving the map stays smooth on phones. Only
 * crossing a zoom step (for the detail levels above) updates the template.
 */
/** How long after the map stops moving it's redrawn sharp at the new zoom (apply, .stage.moving). */
const SETTLE_MS = 200;

@Component({
  selector: 'app-map-viewer',
  standalone: true,
  imports: [IconComponent, PictogramComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host { position: fixed; inset: 0; z-index: 70; display: flex; flex-direction: column; background: var(--bl-surface); color: var(--bl-text); font-family: var(--bl-font); }
    /* Opens with a short fade and zoom (Motion 12, Dec 27, 2026); a plain fade with Reduce Motion. */
    :host { animation: map-in .22s cubic-bezier(.2, .8, .2, 1); }
    @keyframes map-in { from { opacity: 0; transform: scale(.96); } }
    @keyframes map-fade { from { opacity: 0; } }
    @media (prefers-reduced-motion: reduce) { :host { animation: map-fade .15s ease-out; } }
    /* Closing mirrors the opening (Dec 27 motion check: it opened with a fade and zoom but vanished). */
    :host(.leaving) { animation: map-out .16s ease-in forwards; pointer-events: none; }
    @keyframes map-out { to { opacity: 0; transform: scale(.97); } }
    @media (prefers-reduced-motion: reduce) { :host(.leaving) { animation: map-fade-out .12s ease-in forwards; } }
    @keyframes map-fade-out { to { opacity: 0; } }
    button { font: inherit; cursor: pointer; }
    button:focus-visible, input:focus-visible { outline: 2px solid #2563eb; outline-offset: 2px; }
    .top { flex: none; padding: calc(8px + env(safe-area-inset-top)) 12px 8px; display: flex; flex-direction: column; gap: 8px; border-bottom: 1px solid var(--bl-hair); background: var(--bl-surface); z-index: 3; }
    .vm-row { display: flex; align-items: center; gap: 6px; }
    .icon-btn { width: 44px; height: 44px; flex: none; border: 0; background: transparent; color: var(--bl-text); display: flex; align-items: center; justify-content: center; border-radius: 12px; }
    .search { flex: 1; min-width: 0; height: 44px; border-radius: 12px; border: 1px solid var(--bl-hair); background: var(--bl-field); color: var(--bl-muted); display: flex; align-items: center; gap: 8px; padding: 0 12px; font-size: 15px; text-align: left; }
    .search input { flex: 1; min-width: 0; border: 0; background: transparent; color: var(--bl-text); font: inherit; font-size: 16px; outline: none; }
    .chips { display: flex; gap: 6px; overflow-x: auto; scrollbar-width: none; margin: 0 -12px; padding: 0 12px; }
    .chips::-webkit-scrollbar { display: none; }
    .chip { flex: none; display: inline-flex; align-items: center; gap: 6px; height: 40px; padding: 0 12px; border-radius: 20px; font-size: 14px; font-weight: 600; white-space: nowrap; border: 1.5px solid var(--bl-hair); background: var(--bl-surface); color: var(--bl-text); }
    .chip.on { border-color: var(--bl-accent); background: var(--bl-accent); color: #fff; }
    /* Con picker chip: the select fills the chip, the chevron sits on top without taking taps. */
    /* Con chips (map switcher): the picked one filled dark so it reads apart from the orange filters. */
    .con-chip.on { border-color: var(--bl-text); background: var(--bl-text); color: var(--bl-surface); }
    .chip .dot { width: 10px; height: 10px; border-radius: 5px; border: 1px solid rgba(0, 0, 0, .25); }

    .viewport { position: relative; flex: 1; overflow: hidden; touch-action: none; background: var(--bl-surface); cursor: grab; }
    /*
     * Sharp at any zoom (owner's report 2026-12-16: labels, numbers and icons blurry and pixelated
     * at max zoom on iPhone). will-change: transform makes the browser draw the map once and only
     * stretch that picture while it moves, smooth but never redrawn, so zooming in magnified the
     * pixels. Now it's set only while the map moves (.moving, see apply()); ~0.2 s after a gesture
     * ends it comes off and Safari redraws the map, text, icons and the floor drawing at the new zoom.
     */
    .stage { position: absolute; left: 0; top: 0; transform-origin: 0 0; }
    /* Motion 57 (Dec 29, owner's tips: "stage the focus, if everything's loud nothing is"): while a
       place type is highlighted from the Map key ("Restrooms"), the floor plan and its rooms and
       booths dim so the picked icons stand out; they stay readable and tappable. Fades in and out
       (opacity only, so Reduce Motion keeps it). */
    .stage .floor-img, .stage > .shape, .stage > .booth-logo { transition: opacity .25s ease; }
    .stage.focus .floor-img { opacity: .4; }
    /* !important: booths carry their own inline opacity (filter dimming). */
    .stage.focus > .shape, .stage.focus > .booth-logo { opacity: .4 !important; }
    .stage.moving { will-change: transform; }
    /* Zoom buttons glide instead of jumping; another floor fades in (Motion 28, Dec 27). Pinch and
       drag stay direct (no glide) so the map follows your fingers. */
    .stage.glide { transition: transform .25s cubic-bezier(.2, .8, .2, 1); }
    .stage.floor-in { animation: floor-in .2s ease-out; }
    @keyframes floor-in { from { opacity: 0; } }
    @media (prefers-reduced-motion: reduce) { .stage.glide { transition: none; } .stage.floor-in { animation: none; } }
    .floor-img { position: absolute; inset: 0; width: 100%; height: 100%; user-select: none; -webkit-user-drag: none; pointer-events: none; }
    /* Dark mode: the plans are drawn dark-on-white, so they're inverted (hue kept) rather than redrawn. */
    :host-context([data-theme="dark"]) .floor-img { filter: invert(.9) hue-rotate(180deg) brightness(.95); }
    .shape { position: absolute; }
    .shape button { display: block; width: 100%; height: 100%; padding: 0; border: 0; }
    .booth-logo { position: absolute; object-fit: contain; pointer-events: none; }
    :host-context([data-theme="dark"]) .booth-logo { background: #fff; }
    /* Labels sit inside the zoomed map but are scaled back by 1/zoom (--inv), so they stay readable. */
    .label { position: absolute; transform: translate(-50%, -50%) scale(var(--inv, 1)); pointer-events: none; text-align: center; white-space: nowrap; font-size: 12.5px; line-height: 14px; font-weight: 800; color: var(--bl-text);
      text-shadow: 0 0 3px var(--bl-surface), 0 0 3px var(--bl-surface), 0 0 3px var(--bl-surface); }
    /* Room names sit on the room's own pastel color in both light and dark mode, so they're always
       dark text with a tight light outline (a cartographic "halo"): readable on darker fills like
       the red RPG room too (map polish, 2026-12-15). Place names (.place) keep the theme colors. */
    .label.fit { color: #1c1b1a; text-shadow: 0 0 1px #fff, 0 0 2px #fff, 0 0 3px rgba(255, 255, 255, .95), 0 0 5px rgba(255, 255, 255, .8); }
    .label small { display: block; font-size: 10.5px; font-weight: 600; }
    /* Room labels wrap between words to stay inside their room (max-width set per label). */
    .label.fit { white-space: normal; width: max-content; overflow-wrap: normal; }
    .label.on { color: #fff; text-shadow: 0 1px 2px rgba(0, 0, 0, .6); }
    .label.place { font-size: 11px; font-weight: 700; color: var(--bl-due-fg); }
    .label.num { font-size: 10px; line-height: 11px; }
    /* The selected booth's number becomes a solid accent pill, a second cue besides the ring. */
    .label.num.sel { padding: 2px 6px; border-radius: 8px; background: var(--bl-accent); color: #fff; text-shadow: none; font-size: 11px; line-height: 13px; }
    /* Place icons: a 44pt button (Apple's minimum tap target) around a 30px badge. The white ring
       keeps the badge distinct on any room color; selected = the accent ring rooms and booths get. */
    .vm-mark { position: absolute; width: 44px; height: 44px; padding: 0; border: 0; background: transparent; transform: translate(-50%, -50%) scale(var(--inv, 1)); display: flex; align-items: center; justify-content: center; }
    .vm-mark bl-pictogram { box-shadow: 0 0 0 2px #fff, 0 1px 4px rgba(0, 0, 0, .35); }
    .vm-mark.on bl-pictogram { box-shadow: 0 0 0 3px #fff, 0 0 0 7px var(--bl-accent), 0 2px 8px rgba(0, 0, 0, .35); }
    .card-picto { margin-top: 2px; }
    /*
     * Map controls sit 16 pt from the screen's sides (was 12) plus any notch inset when the phone is
     * sideways, and 16 pt above the bottom plus the iPhone home-bar area (controlsBottom). 16 is the
     * standard phone edge margin (Material Design's 16 dp; Apple's iPhone layout margins); at 12 /
     * 14 they looked cramped and could sit under the home bar in the Home Screen app (owner,
     * 2026-12-16).
     */
    .key-btn { position: absolute; left: calc(16px + env(safe-area-inset-left)); z-index: 2; height: 48px; display: flex; align-items: center; gap: 8px; padding: 0 16px 0 12px; border: 0; border-radius: 24px; font-size: 15px; font-weight: 800; background: var(--bl-surface); color: var(--bl-text); box-shadow: var(--bl-shadow-control); }
    .hint { position: absolute; left: calc(16px + env(safe-area-inset-left)); right: calc(80px + env(safe-area-inset-right)); z-index: 2; display: flex; align-items: center; gap: 4px; padding: 6px 4px 6px 14px; border-radius: 14px; font-size: 14px; line-height: 19px; background: var(--bl-toast-bg); color: var(--bl-toast-fg); box-shadow: var(--bl-shadow-control); }
    .hint span { flex: 1; }
    .hint .icon-btn { color: var(--bl-toast-fg); }
    .key-scrim { position: absolute; inset: 0; z-index: 5; border: 0; padding: 0; background: rgba(0, 0, 0, .45); animation: key-fade .25s ease-out; }
    /* Opens like the app's pop-ups (Dec 29): slides up on the iOS curve, 380 ms; closes via ghostOnRemove. */
    .key-sheet { animation: key-up .38s cubic-bezier(0.32, 0.72, 0, 1); will-change: transform; }
    @keyframes key-up { from { transform: translateY(100%); } }
    @keyframes key-fade { from { opacity: 0; } }
    @media (prefers-reduced-motion: reduce) { .key-sheet { animation: key-fade .2s ease-out; } }
    .key-sheet { position: absolute; left: 0; right: 0; bottom: 0; z-index: 6; max-height: 85%; overflow-y: auto; box-sizing: border-box; padding: 8px 16px calc(20px + env(safe-area-inset-bottom)); border-radius: 20px 20px 0 0; background: var(--bl-surface); color: var(--bl-text); display: flex; flex-direction: column; box-shadow: var(--bl-shadow-up); }
    .key-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 2px; }
    .key-head h2 { margin: 0; font-size: 22px; font-weight: 800; }
    .key-head .icon-btn { margin-right: -8px; color: var(--bl-muted); }
    .key-sheet h3 { margin: 10px 0 2px; font-size: 13px; font-weight: 800; letter-spacing: .06em; text-transform: uppercase; color: var(--bl-muted); }
    .key-row { display: flex; align-items: center; gap: 14px; min-height: 46px; border-bottom: 1px solid var(--bl-hair); font-size: 16px; font-weight: 600; }
    .key-row small { font-weight: 400; color: var(--bl-muted); font-size: 14px; }
    /* iPad (step 7, Dec 23): the map itself stays full screen (it uses every point), but the key
       panel is a centered card at a readable width instead of stretching up to 1,376 pt. */
    @media (min-width: 600px) and (min-height: 501px) {
      .key-sheet { right: 0; margin: 0 auto; max-width: 560px; border-radius: 20px 20px 0 0; }
    }
    .key-sw { width: 30px; height: 22px; flex: none; border-radius: 5px; box-shadow: inset 0 0 0 1px rgba(0, 0, 0, .2); }
    .key-aa { width: 30px; flex: none; text-align: center; font-size: 13px; font-weight: 800; color: var(--bl-due-fg); }
    .key-tap { width: 100%; padding: 0; border: 0; border-bottom: 1px solid var(--bl-hair); background: transparent; color: var(--bl-text); font: inherit; font-size: 16px; font-weight: 600; text-align: left; }
    .key-show { margin-left: auto; display: flex; align-items: center; gap: 2px; font-size: 14px; font-weight: 700; color: var(--bl-accent-text); }
    /* "More places to play": same spot as the highlight pill, quieter (surface with accent text). */
    .more-btn { position: absolute; left: calc(106px + env(safe-area-inset-left)); top: 46px; z-index: 2; max-width: calc(100% - 182px); min-height: 40px; display: flex; align-items: center; gap: 6px; padding: 0 14px 0 10px; border: 0; border-radius: 20px; font-size: 14px; font-weight: 700; background: var(--bl-surface); color: var(--bl-accent-text); box-shadow: var(--bl-shadow-control); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .note { display: flex; flex-direction: column; gap: 4px; padding: 12px 0; border-bottom: 1px solid var(--bl-hair); }
    .note strong { font-size: 17px; }
    .note span { font-size: 15px; line-height: 20px; color: var(--bl-text); }
    .note-go { align-self: flex-start; min-height: 44px; margin: 0 0 -8px -4px; padding: 0 4px; display: flex; align-items: center; gap: 2px; border: 0; background: transparent; font: inherit; font-size: 15px; font-weight: 700; color: var(--bl-accent-text); }
    .hl-pill span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    /* Starts just right of the floor buttons (which it sits beside) so it gets the full width left. */
    /* left: the floor column is now ~82px wide with words (2026-12-29), was 48px. */
    .hl-pill { position: absolute; left: calc(106px + env(safe-area-inset-left)); top: 46px; z-index: 2; max-width: calc(100% - 178px); display: flex; align-items: center; gap: 2px; padding: 0 2px 0 14px; border-radius: 22px; font-size: 14px; font-weight: 700; background: var(--bl-accent); color: #fff; box-shadow: var(--bl-shadow-control); }
    .hl-pill .icon-btn { color: #fff; }
    .key-sheet p { margin: 12px 0 0; font-size: 14px; line-height: 19px; color: var(--bl-muted); }
    .pin { position: absolute; width: 44px; height: 44px; border-radius: 50%; transform: translate(-50%, -50%) scale(var(--inv, 1)); border: 3px solid var(--bl-accent); box-shadow: 0 0 0 3px #fff; pointer-events: none; }
    .pin::after { content: ''; position: absolute; inset: -3px; border-radius: 50%; border: 3px solid var(--bl-accent); animation: pulse 1s ease-out 1; } /* once when it lands, then still (was forever; Dec 27, mockup) */
    @keyframes pulse { to { transform: scale(1.8); opacity: 0; } }
    @media (prefers-reduced-motion: reduce) { .pin::after { animation: none; } }
    .floor-name { position: absolute; left: 50%; top: 10px; transform: translateX(-50%); padding: 5px 12px; border-radius: 14px; font-size: 13px; font-weight: 700; white-space: nowrap; background: var(--bl-toast-bg); color: var(--bl-toast-fg); box-shadow: var(--bl-shadow-control); z-index: 2; pointer-events: none; }
    /* Fixed spot just under the floor-name pill: high enough that the card never covers it. */
    .floors { position: absolute; left: calc(16px + env(safe-area-inset-left)); top: 56px; display: flex; flex-direction: column; border-radius: 14px; overflow: hidden; box-shadow: var(--bl-shadow-control); background: var(--bl-surface); z-index: 2; }
    /* Short words, not letters (2026-12-29): the column is as wide as its longest word ("Atrium", ~68px), still one column over the map. */
    .floors button { position: relative; width: 100%; min-width: 48px; height: 48px; padding: 0 10px; border: 0; font-size: 14px; font-weight: 800; background: var(--bl-surface); color: var(--bl-text); white-space: nowrap; }
    .floors button.on { background: var(--bl-accent); color: #fff; }
    /* Motion 53 (Dec 28): the orange highlight slides up or down to the picked floor instead of
       jumping (same idea as the switches, #10 and #52). --i = the picked floor's place (:has). */
    .floors { --i: 0; }
    .floors::before { content: ""; position: absolute; left: 0; top: 0; width: 100%; height: 48px; background: var(--bl-accent);
      transform: translateY(calc(var(--i) * 48px)); transition: transform .22s cubic-bezier(.22, .9, .3, 1); pointer-events: none; }
    .floors:not(:has(> button.on))::before { opacity: 0; }
    .floors:has(> button:nth-of-type(2).on) { --i: 1; }
    .floors:has(> button:nth-of-type(3).on) { --i: 2; }
    .floors:has(> button:nth-of-type(4).on) { --i: 3; }
    .floors > button { background: transparent; transition: color .22s; }
    .floors > button.on { background: transparent; }
    @media (prefers-reduced-motion: reduce) { .floors::before, .floors > button { transition: none; } }
    /* Phone held sideways (~393pt tall): smaller floor buttons so all four fit, E included. */
    @media (orientation: landscape) and (max-height: 500px) {
      .floors { top: 48px; }
      .floors button { width: 40px; height: 38px; font-size: 15px; }
    }
    /* A selected place on another floor: a dot on that floor's button. */
    .floors button .has { position: absolute; top: 7px; right: 7px; width: 8px; height: 8px; border-radius: 4px; background: var(--bl-accent); box-shadow: 0 0 0 2px var(--bl-surface); }
    .zoom { position: absolute; right: calc(16px + env(safe-area-inset-right)); display: flex; flex-direction: column; gap: 8px; z-index: 2; }
    .zoom button { width: 48px; height: 48px; border-radius: 24px; border: 0; display: flex; align-items: center; justify-content: center; font-size: 24px; font-weight: 700; background: var(--bl-surface); color: var(--bl-text); box-shadow: var(--bl-shadow-control); }

    /* "vm-" names: Bootstrap (loaded globally) styles .card, .card-title, .row and .mark. */
    .vm-card { position: absolute; left: 0; right: 0; bottom: 0; z-index: 4; border-radius: 20px 20px 0 0; padding: 8px 16px calc(16px + env(safe-area-inset-bottom)); display: flex; flex-direction: column; gap: 10px; background: var(--bl-surface); box-shadow: var(--bl-shadow-up); }
    .grab { align-self: center; width: 40px; height: 5px; border-radius: 3px; background: var(--bl-hair); }
    .vm-card-head { display: flex; align-items: flex-start; gap: 12px; }
    /* Motion 32 (Dec 27): the place card slides up when you pick a place and down when it closes
       (ghostOnRemove); the zoom buttons and Map key move with it instead of jumping. */
    .vm-card { animation: card-up .26s cubic-bezier(.22, .9, .3, 1); }
    @keyframes card-up { from { transform: translateY(100%); } }
    .zoom, .key-btn { transition: bottom .26s cubic-bezier(.22, .9, .3, 1); }
    /* Press feedback like every other button (Dec 29): 0.97 while pressed. */
    .icon-btn, .chip, .more-btn, .zoom button { transition: transform .16s cubic-bezier(.22, 1, .36, 1); }
    .key-btn { transition: bottom .26s cubic-bezier(.22, .9, .3, 1), transform .16s cubic-bezier(.22, 1, .36, 1); }
    .icon-btn:active, .chip:active, .more-btn:active, .zoom button:active, .key-btn:active { transform: scale(.97); }
    .empty-clear { margin: 4px 0 8px; }
    /* Motion 33: the highlight pill eases in. */
    .hl-pill { animation: pill-in .2s cubic-bezier(.22, .9, .3, 1); }
    @keyframes pill-in { from { opacity: 0; transform: translateY(-6px) scale(.96); } }
    @media (prefers-reduced-motion: reduce) {
      .vm-card { animation: card-fade .15s ease-out; } .hl-pill { animation: card-fade .15s ease-out; }
      .zoom, .key-btn { transition: none; }
      .icon-btn:active, .chip:active, .more-btn:active, .zoom button:active, .key-btn:active { transform: none; }
    }
    @keyframes card-fade { from { opacity: 0; } }
    .swatch { flex: none; width: 36px; height: 36px; border-radius: 10px; margin-top: 2px; border: 2px solid var(--bl-accent); box-sizing: border-box; overflow: hidden; }
    .swatch.logo { width: 52px; height: 52px; padding: 4px; background: #fff; }
    .swatch img { width: 100%; height: 100%; object-fit: contain; }
    .vm-card-title { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
    .vm-card-title strong { font-size: 19px; line-height: 23px; }
    .vm-card-title span { font-size: 14px; color: var(--bl-muted); }
    .vm-lines { display: flex; flex-direction: column; gap: 4px; font-size: 15px; }
    .vm-lines div { display: flex; gap: 8px; align-items: baseline; }
    .vm-lines b { flex: none; min-width: 52px; font-size: 13px; text-transform: uppercase; letter-spacing: .04em; color: var(--bl-muted); }
    .vm-lines b.live { color: var(--bl-avail-text); }
    .vm-floor-links { display: flex; flex-wrap: wrap; gap: 6px; }
    .vm-floor-links button { height: 36px; padding: 0 12px; border-radius: 18px; border: 1.5px solid var(--bl-hair); background: var(--bl-surface); color: var(--bl-text); font-size: 14px; font-weight: 600; }
    .vm-floor-links button.on { border-color: var(--bl-accent); color: var(--bl-accent-text); }
    .vm-menus { display: flex; flex-wrap: wrap; gap: 8px; }
    .vm-menus a { min-height: 44px; display: inline-flex; align-items: center; gap: 6px; padding: 0 14px; border-radius: 22px; border: 1.5px solid var(--bl-accent); color: var(--bl-accent-text); font-size: 15px; font-weight: 700; text-decoration: none; }
    .vm-actions { display: flex; gap: 8px; }
    .vm-actions button { flex: 1; height: 44px; border-radius: 12px; font-size: 15px; font-weight: 700; border: 1.5px solid var(--bl-accent); background: transparent; color: var(--bl-accent-text); }
    .vm-actions button:first-child { background: var(--bl-accent); color: #fff; }

    .list { position: absolute; inset: 0; z-index: 5; overflow-y: auto; background: var(--bl-surface); padding-bottom: env(safe-area-inset-bottom); }
    .list h3 { margin: 0; padding: 14px 16px 6px; font-size: 13px; font-weight: 700; text-transform: uppercase; letter-spacing: .05em; color: var(--bl-muted); }
    .list button { width: 100%; display: flex; align-items: center; gap: 12px; min-height: 60px; padding: 6px 16px; border: 0; border-bottom: 1px solid var(--bl-hair); background: transparent; color: var(--bl-text); text-align: left; }
    .list .sw { flex: none; width: 40px; height: 40px; border-radius: 10px; display: flex; align-items: center; justify-content: center; font-size: 13px; font-weight: 800; color: #1c1b1a; border: 1px solid rgba(0, 0, 0, .2); overflow: hidden; background: #fff; }
    .list .sw img { width: 100%; height: 100%; object-fit: contain; }
    .list .tx { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
    .list .tx strong { font-size: 16px; }
    .list .tx span { font-size: 14px; color: var(--bl-muted); }
    .list .empty { padding: 32px 16px; text-align: center; color: var(--bl-muted); }
  `,
  template: `
    <div class="top">
      <div class="vm-row">
        <button type="button" class="icon-btn" aria-label="Close map" (click)="close()"><bl-icon name="close" [size]="22" /></button>
        @if (listOpen()) {
          <label class="search">
            <bl-icon name="search" [size]="18" />
            <span class="visually-hidden">Find a room, booth or exhibitor</span>
            <input #searchBox type="search" placeholder="Room, booth or exhibitor" autocomplete="off" enterkeyhint="search"
                   [value]="query()" (input)="query.set(searchBox.value)">
          </label>
        } @else {
          <button type="button" class="search" (click)="openList()"><bl-icon name="search" [size]="18" /> Find a room, booth or exhibitor</button>
        }
        <button type="button" class="icon-btn" [attr.aria-label]="listOpen() ? 'Show the map' : 'Show places as a list'" (click)="listOpen() ? listOpen.set(false) : openList()">
          <bl-icon [name]="listOpen() ? 'map' : 'list'" [size]="22" />
        </button>
      </div>
      @if (!listOpen()) {
        <div class="chips" role="radiogroup" aria-label="Highlight">
          <!-- Temporary: look at any con's map (config/features.ts SHOW_MAP_SWITCHER). One chip per con
               (a native dropdown didn't switch on iPhone, 2026-12-15); the map switches in place. -->
          @if (showSwitcher) {
            @for (n of service.mapNames; track n) {
              <button type="button" class="chip con-chip" [class.on]="n === mapName()" [attr.aria-pressed]="n === mapName()" (click)="switchCon(n)">
                <bl-icon name="map" [size]="15" [stroke]="2.3" /> {{ n }}
              </button>
            }
          }
          <!-- Your starred events today, first: the rooms you're headed to (only when there are some). -->
          @if (myEventsToday().length) {
            <button type="button" class="chip" role="radio" [class.on]="filter() === 'mine'" [attr.aria-checked]="filter() === 'mine'" (click)="selectMine()">
              <bl-icon name="star" [size]="15" [stroke]="2.4" /> My events
            </button>
          }
          @for (f of filters; track f.key) {
            <button type="button" class="chip" role="radio" [class.on]="filter() === f.key" [attr.aria-checked]="filter() === f.key" (click)="setFilter(f.key)">
              @if (f.kinds) { <span class="dot" aria-hidden="true" [style.background]="kindColor(f.kinds[0])"></span> }
              {{ f.label }}
            </button>
          }
        </div>
      }
    </div>

    <div #viewport class="viewport" role="region" [attr.aria-label]="floor().name + ' map'">
      <div #stage class="stage" [class.focus]="!!kindHighlight()" [style.width.px]="stageW()" [style.height.px]="stageH()">
        <img class="floor-img" [src]="floor().src" alt="" draggable="false" (load)="onLoad()">
        @for (r of roomViews(); track r.id) {
          <div class="shape" [style.left.px]="r.x" [style.top.px]="r.y" [style.width.px]="r.w" [style.height.px]="r.h" [style.z-index]="r.on ? 3 : 1" [style.filter]="r.outline">
            <button type="button" [attr.aria-label]="r.aria" (click)="selectRoom(r.id)"
                    [style.clip-path]="r.clip" [style.background]="r.fill" [style.opacity]="r.opacity"></button>
          </div>
        }
        @for (b of boothViews(); track b.num) {
          <div class="shape" [style.left.px]="b.x" [style.top.px]="b.y" [style.width.px]="b.w" [style.height.px]="b.h" [style.z-index]="b.on ? 5 : 2" [style.filter]="b.outline" [style.opacity]="b.dim ? 0.4 : 1">
            <button type="button" [attr.aria-label]="b.aria" (click)="selectBooth(b.num)"
                    [style.clip-path]="b.clip" [style.background]="b.fill"></button>
          </div>
          @if (b.logo) {
            <img class="booth-logo" [src]="b.logo" alt="" loading="lazy" [style.left.px]="b.lx" [style.top.px]="b.ly" [style.width.px]="b.ls" [style.height.px]="b.ls" [style.z-index]="b.on ? 6 : 3" [style.border-radius.px]="b.ls * 0.08" [style.opacity]="b.dim ? 0.4 : 1">
          }
          @if (b.showNum) {
            <span class="label num" aria-hidden="true" [class.sel]="b.on" [style.left.px]="b.nx" [style.top.px]="b.ny" [style.z-index]="7">{{ b.num }}</span>
          }
        }
        @for (m of markViews(); track m.id) {
          <!-- A real button: 44pt tap area around a 30px badge; tapping shows what it is (card). -->
          <button type="button" class="vm-mark" [class.on]="m.on" [attr.aria-label]="m.aria" [style.left.px]="m.x" [style.top.px]="m.y" [style.z-index]="m.on ? 9 : 6" (click)="selectMark(m.id)">
            <bl-pictogram [kind]="m.kind" [size]="m.size" />
          </button>
        }
        @for (l of labelViews(); track $index) {
          <span class="label" aria-hidden="true" [class.on]="l.on" [class.place]="l.place" [style.left.px]="l.x" [style.top.px]="l.y" [style.z-index]="8" [class.fit]="l.maxW !== null" [style.max-width.px]="l.maxW" [style.transform]="l.rot ?? null">{{ l.text }}@if (l.sub) {<small>{{ l.sub }}</small>}</span>
        }
        @if (pinView(); as p) { <span class="pin" aria-hidden="true" [style.left.px]="p.x" [style.top.px]="p.y" [style.z-index]="9"></span> }
      </div>

      <div class="floor-name">{{ floor().name }}</div>
      <!-- "More places to play" (open gaming on the 25s, 16+ on the 11th…): a nudge that other rooms exist when these are full. -->
      @if (maps.notes?.length && !kindHighlight()) {
        <button type="button" class="more-btn" (click)="notesOpen.set(true)"><bl-icon name="info" [size]="17" [stroke]="2.3" /> {{ moreLabel() }}</button>
      }
      @if (kindHighlight()) {
        <!-- What's highlighted, how many are here, which other floors have some; × to stop. -->
        <div class="hl-pill" role="status">
          <span>{{ hlText() }}</span>
          <button type="button" class="icon-btn" aria-label="Stop showing them" (click)="kindHighlight.set(null)"><bl-icon name="close" [size]="18" /></button>
        </div>
      }
      <!--
        Floor picker: fixed on the left edge, in the upper half of the map. It used to re-centre
        whenever the card opened or closed, so it jumped up and down under the user's thumb.
        Navigation controls should stay put (muscle memory); higher than a bottom corner is also
        easier to reach one-handed (Hoober's thumb zone), and it sits opposite the zoom buttons.
      -->
      <div #floorsEl class="floors" role="radiogroup" aria-label="Floor">
        @for (f of maps.floors; track f.id) {
          <button type="button" role="radio" [class.on]="f.id === floorId()" [attr.aria-checked]="f.id === floorId()" [attr.aria-label]="f.name + (floorsWithSelection().has(f.id) && f.id !== floorId() ? ', has a highlighted place' : '')" (click)="switchFloor(f.id)">
            {{ floorLabel(f) }}
            @if (floorsWithSelection().has(f.id) && f.id !== floorId()) { <span class="has" aria-hidden="true"></span> }
          </button>
        }
      </div>
      <!-- Map key: what each icon and room color means (a legend; also the text cue WCAG 1.4.1 asks for). -->
      @if (!card()) {
        <button type="button" class="key-btn" [style.bottom]="controlsBottom()" (click)="keyOpen.set(true)">
          <bl-icon name="info" [size]="20" [stroke]="2.2" /> Map key
        </button>
      }
      <!-- First visit: how to use the map, once (a lot of its detail only shows when zoomed in). -->
      @if (hintOpen() && !card()) {
        <div class="hint" role="status" [style.bottom]="hintBottom()">
          <span>Pinch or double-tap to zoom. Tap a room or icon to see what it is.</span>
          <button type="button" class="icon-btn" aria-label="Got it" (click)="dismissHint()"><bl-icon name="close" [size]="18" /></button>
        </div>
      }
      <div class="zoom" [style.bottom]="controlsBottom()">
        <button type="button" aria-label="Zoom in" (click)="zoomBy(1.6)">+</button>
        <button type="button" aria-label="Zoom out" (click)="zoomBy(1 / 1.6)">−</button>
        <button type="button" [attr.aria-label]="card() ? 'Center on ' + card()!.title : 'Show the whole floor'" (click)="card() ? focusSelection() : fitFloor()">
          <bl-icon [name]="card() ? 'pin' : 'fit'" [size]="20" [stroke]="2.2" />
        </button>
      </div>

      @if (card(); as c) {
        <section #cardEl class="vm-card" [attr.aria-label]="c.title">
          <div class="grab" aria-hidden="true"></div>
          <div class="vm-card-head">
            @if (c.kind) {
              <bl-pictogram class="card-picto" [kind]="c.kind" [size]="40" />
            } @else {
              <span class="swatch" [class.logo]="!!c.logo" aria-hidden="true" [style.background]="c.logo ? '#fff' : c.color">@if (c.logo) { <img [src]="c.logo" alt=""> }</span>
            }
            <div class="vm-card-title"><strong>{{ c.title }}</strong><span>{{ c.where }}</span></div>
            <button type="button" class="icon-btn" aria-label="Close details" (click)="clearSelection()" style="margin: -8px -10px 0 0"><bl-icon name="close" [size]="20" /></button>
          </div>
          @if (c.lines.length) {
            <div class="vm-lines">
              @for (l of c.lines; track $index) { <div><b [class.live]="l.live">{{ l.tag }}</b><span>{{ l.text }}</span></div> }
            </div>
          }
          @if (c.menus.length) {
            <!-- Real links to the hotel's menu PDFs (they keep them current); need internet. -->
            <div class="vm-menus">
              @for (m of c.menus; track m.url) {
                <a [href]="m.url" target="_blank" rel="noopener" [attr.aria-label]="(m.label === 'Menu' ? 'Menu' : m.label + ' menu') + ', opens the hotel website'"><bl-icon name="external" [size]="15" [stroke]="2.3" /> {{ m.label === 'Menu' ? 'Menu' : m.label }}</a>
              }
            </div>
          }
          @if (c.floorLinks.length > 1) {
            <!-- Selected places on more than one floor (e.g. HomeGrown rooms): jump between them. -->
            <div class="vm-floor-links">
              @for (fl of c.floorLinks; track fl.id) {
                <button type="button" [class.on]="fl.id === floorId()" (click)="switchFloor(fl.id, true)">{{ fl.text }}</button>
              }
            </div>
          }
          @if (c.actions.length) {
            <div class="vm-actions">
              @for (a of c.actions; track a.label) { <button type="button" (click)="a.run()">{{ a.label }}</button> }
            </div>
          }
        </section>
      }

      @if (notesOpen()) {
        <button type="button" class="key-scrim" aria-label="Close" tabindex="-1" (click)="notesOpen.set(false)"></button>
        <section class="key-sheet" role="dialog" aria-label="More places to play">
          <div class="grab" aria-hidden="true"></div>
          <div class="key-head"><h2>More places to play</h2>
            <button type="button" class="icon-btn" aria-label="Close" (click)="notesOpen.set(false)"><bl-icon name="close" [size]="22" /></button></div>
          @for (n of maps.notes ?? []; track n.title) {
            <div class="note">
              <strong>{{ n.title }}</strong>
              <span>{{ n.text }}</span>
              @if (n.floor && n.floor !== floorId()) {
                <button type="button" class="note-go" (click)="notesOpen.set(false); switchFloor(n.floor)">Go to the {{ floorShortName(n.floor) }} <bl-icon name="chevronRight" [size]="16" /></button>
              }
              @if (n.show) {
                <button type="button" class="note-go" (click)="notesOpen.set(false); highlightKind(n.show)">Show the {{ pictoName(n.show).toLowerCase() }} <bl-icon name="chevronRight" [size]="16" /></button>
              }
            </div>
          }
          @if (maps.notesSource) { <p>{{ maps.notesSource }}</p> }
        </section>
      }

      @if (keyOpen()) {
        <button type="button" class="key-scrim" aria-label="Close the map key" tabindex="-1" (click)="keyOpen.set(false)"></button>
        <section class="key-sheet" role="dialog" aria-label="Map key">
          <div class="grab" aria-hidden="true"></div>
          <div class="key-head"><h2>Map key</h2>
            <button type="button" class="icon-btn" aria-label="Close the map key" (click)="keyOpen.set(false)"><bl-icon name="close" [size]="22" /></button></div>
          @if (keyIcons().length) {
            <h3>Places</h3>
            @for (k of keyIcons(); track k.kind) {
              <!-- Tap a type to see every one of them on the map (like Google Maps' category buttons). -->
              <button type="button" class="key-row key-tap" (click)="highlightKind(k.kind)">
                <bl-pictogram [kind]="k.kind" [size]="30" /><span>{{ k.label }}</span><small class="key-show">Show all <bl-icon name="chevronRight" [size]="16" /></small>
              </button>
            }
            <div class="key-row"><span class="key-aa" aria-hidden="true">Aa</span><span>Place names <small>(front desk, foyers…)</small></span></div>
          }
          <h3>Room colors</h3>
          @for (k of keyKinds(); track k.kind) {
            <div class="key-row"><span class="key-sw" aria-hidden="true" [style.background]="k.color"></span><span>{{ k.label }}</span></div>
          }
          <p>Tap a place type above to show all of them. Tap any icon or room on the map to see what it is. Only what's on this con's map is listed.</p>
        </section>
      }

      @if (listOpen()) {
        <!-- Every place as text: the accessible alternative to the map, and often the quickest way to find something. -->
        <div class="list" role="region" aria-label="Places">
          @for (g of listGroups(); track g.title) {
            <h3>{{ g.title }}</h3>
            @for (p of g.items; track p.key) {
              <button type="button" (click)="pickFromList(p.key)">
                <span class="sw" aria-hidden="true" [style.background]="p.logo ? '#fff' : p.color">@if (p.logo) { <img [src]="p.logo" alt="" loading="lazy"> } @else { {{ p.short }} }</span>
                <span class="tx"><strong>{{ p.title }}</strong><span>{{ p.sub }}</span></span>
                <bl-icon name="pin" [size]="18" />
              </button>
            }
          } @empty {
            <p class="empty">No rooms or exhibitors match “{{ query() }}”.</p>
            <!-- Empty-state next step (Dec 29): the fix, right where the problem shows. -->
            <button type="button" class="bl-btn outline empty-clear" (click)="query.set(''); searchBox()?.nativeElement?.focus()">Clear search</button>
          }
        </div>
      }
    </div>
  `,
})
export class MapViewerComponent implements AfterViewInit, OnDestroy {
  service = inject(MapService);
  private events = inject(EventsService);
  private zone = inject(NgZone);
  /** Takes "moving" off the map once it stops (apply). */
  private settleTimer?: ReturnType<typeof setTimeout>;
  private viewport = viewChild<ElementRef<HTMLElement>>('viewport');
  private stage = viewChild<ElementRef<HTMLElement>>('stage');
  private cardEl = viewChild<ElementRef<HTMLElement>>('cardEl');
  protected searchBox = viewChild<ElementRef<HTMLInputElement>>('searchBox');
  private floorsEl = viewChild<ElementRef<HTMLElement>>('floorsEl');
  /**
   * Screen px on the left taken by the floor buttons (2026-12-29: with words like "Atrium" the
   * column is ~90 px wide, and the whole-floor view put the floor's left side under it). The
   * whole-floor view fits the map to the space to its right.
   */
  private floorsInset(): number {
    const el = this.floorsEl()?.nativeElement, vp = this.viewport()?.nativeElement;
    return el && vp ? Math.max(0, el.getBoundingClientRect().right - vp.getBoundingClientRect().left + 4) : 0;
  }

  /** Only created when a request is set for a convention with maps (see AppComponent). */
  // Read live (a getter over the service's signal), so switching cons updates every view in place.
  get maps(): ConventionMaps { return this.service.maps()!; }
  mapName = computed(() => { this.service.override(); return this.service.mapName(); });

  /** Switch the open map to another con's map (temporary switcher): home floor, nothing selected. */
  switchCon(name: string): void {
    if (name === this.mapName()) return;
    this.service.override.set(name === this.service.currentName() ? null : name);
    this.clearSelection(); this.kindHighlight.set(null); this.filter.set('all');
    this.keyOpen.set(false); this.notesOpen.set(false);
    this.pendingView = 'fit';
    const home = this.startFloor();
    if (home !== this.floorId()) this.floorId.set(home);
    else requestAnimationFrame(() => this.applyPendingView());
  }
  readonly filters = FILTERS;
  readonly showSwitcher = SHOW_MAP_SWITCHER && this.service.mapNames.length > 1;

  // The floor the map opens on: the library's floor when the map has a Library room (walkthrough
  // 2026-12-29, owner-approved: the library is what most people open the map to find), else the
  // con's own `home`, else the Lobby (the Dec 15 rule, where people come in).
  floorId = signal<FloorId>(this.startFloor());
  private startFloor(): FloorId {
    return this.maps.rooms.find(r => /^library$/i.test(r.name))?.floor ?? this.maps.home ?? 'L';
  }
  /**
   * The floor button's label: a short word instead of one letter (walkthrough 2026-12-29: "3 · A · L · E"
   * was cryptic). The first word of the floor's name, with two shortened so the column stays narrow:
   * "3rd", "Atrium", "Lobby", "Expo"; Spring: "11th", "Lobby", "Ground". The pill above the map still
   * shows the full name.
   */
  floorLabel(f: { name: string; short: string }): string {
    const w = (f.name.split(/[\s(]/)[0] || f.short);
    return ({ Third: '3rd', Exhibition: 'Expo' } as Record<string, string>)[w] ?? w;
  }
  /** Highlighted places: "room:<id>" and "booth:<num>". */
  selection = signal<string[]>([]);
  /** Text for the card when the selection came from elsewhere (e.g. "HomeGrown playtesting rooms"). */
  private selectionLabel = signal<string | undefined>(undefined);
  private point = signal<{ floor: FloorId; x: number; y: number } | null>(null);
  filter = signal<Filter>('all');
  keyOpen = signal(false);
  notesOpen = signal(false);
  /** The note for this floor if it has one ("16+ open gaming on the 11th floor"), else the general button. */
  moreLabel = computed(() => this.maps.notes?.find(n => n.floor === this.floorId())?.title ?? 'More places to play');
  floorShortName = (id: FloorId) => this.maps.floors.find(f => f.id === id)!.name.replace(/ \(.*\)/, '');
  pictoName = (k: PictogramKind) => PICTO_NAMES[k];
  private toast = inject(ToastService);

  /** First-time hint (shown once per phone; localStorage can throw in private mode). */
  hintOpen = signal(((): boolean => { try { return !localStorage.getItem('bgglibrary.mapHint'); } catch { return false; } })());
  dismissHint(): void {
    this.hintOpen.set(false);
    try { localStorage.setItem('bgglibrary.mapHint', '1'); } catch { /* fine: it shows again next time */ }
  }

  /** Map key: only icon types and room colors that are on this con's map (an honest, short legend). */
  keyIcons = computed(() => ICON_KINDS.filter(k => this.iconMarks().some(m => m.kind === k)).map(kind => ({ kind, label: PICTO_NAMES[kind] })));
  keyKinds = computed(() => KEY_ORDER.filter(k => this.maps.rooms.some(r => r.kind === k)).map(kind => ({ kind, label: KIND_LABELS[kind], color: KIND_COLORS[kind] })));

  /**
   * Your starred events that haven't ended yet today (Dallas date), for the "My events" chip:
   * the rooms you're headed to. Needs the schedule, which the Events tab loads.
   */
  myEventsToday = computed(() => {
    const now = this.now(); const today = dallasDateKey(now); const starred = this.events.starred();
    return (this.events.events() || []).filter(e => starred.has(e.id) && !e.cancelled && e.end > now && dallasDateKey(e.start) === today);
  });

  selectMine(): void {
    const keys = new Set<string>();
    for (const e of this.myEventsToday()) for (const k of this.service.roomRequest(e.roomName)?.select ?? []) keys.add(k);
    if (!keys.size) { this.toast.show({ text: 'Your starred events today aren’t in rooms on this map.' }); return; }
    this.kindHighlight.set(null);
    const first = this.maps.rooms.find(r => keys.has('room:' + r.id));
    this.select([...keys], first?.floor ?? this.floorId());
    this.selectionLabel.set('Your starred events today');
    this.filter.set('mine');
  }

  selectMark(id: string): void {
    this.select(['mark:' + id], this.floorId(), false);
  }

  /**
   * "Meet me here": shares a link that opens the map with this place circled (AppComponent reads
   * ?place=). Same share menu / copy fallback as sharing a game or an event.
   */
  async sharePlace(key: string, title: string, where: string): Promise<void> {
    const url = new URL(`?place=${encodeURIComponent(key)}`, document.baseURI).href;
    const text = `Meet me here: ${title} (${where})`;
    try {
      if (navigator.share) await navigator.share({ title, text, url });
      else { await navigator.clipboard.writeText(`${text}\n${url}`); this.toast.show({ text: 'Link copied. Paste it into your group chat.' }); }
    } catch (err: unknown) {
      if ((err as { name?: string })?.name !== 'AbortError') this.toast.error("Couldn't share. Try again.");
    }
  }

  /** The closest named room or place to a spot, so an icon's card can say "near Harvesters". */
  private nearestName(m: VenueMark): string {
    let best = '', bestD = Infinity;
    for (const r of this.maps.rooms) {
      if (r.floor !== m.floor) continue;
      const [cx, cy] = center(r.poly); const d = Math.hypot(cx - m.x, cy - m.y);
      if (d < bestD) { bestD = d; best = r.kind === 'room' ? r.name : r.sub.split(' · ')[0]; }
    }
    for (const t of this.maps.marks) {
      if (t.floor !== m.floor || t.kind !== 'text' || !t.text) continue;
      const d = Math.hypot(t.x - m.x, t.y - m.y);
      if (d < bestD) { bestD = d; best = tidy(t.text); }
    }
    return best;
  }

  /** "Open · until 1 PM" / "Closed · opens 11 AM" (util/dining.ts, shared with Events → Info's Food & dining). */
  private hoursLine(hours: [string, string][] | undefined, now: number): { tag: string; text: string; live: boolean } {
    return hoursStatus(hours, now);
  }

  listOpen = signal(false);
  query = signal('');
  /** Zoom relative to "whole floor fits", in quarter steps: drives which details are drawn. */
  private zoomStep = signal(1);
  private fitScale = signal(1);
  private now = signal(Date.now());

  floor = computed(() => this.maps.floors.find(f => f.id === this.floorId())!);
  stageW = computed(() => this.floor().crop[2] * U);
  stageH = computed(() => this.floor().crop[3] * U);
  /** PDF units -> stage pixels for the current floor. */
  private P = computed(() => { const [cx, cy] = this.floor().crop; return ([x, y]: Pt): Pt => [(x - cx) * U, (y - cy) * U]; });
  private floorRooms = computed(() => this.maps.rooms.filter(r => r.floor === this.floorId()));
  private hallRoom = computed(() => this.floorRooms().find(r => r.id === 'hallA'));
  /** Zoom (relative to fit) at which the exhibit hall fills the screen. */
  private hallZoom = computed(() => {
    const hall = this.hallRoom(); const el = this.viewport()?.nativeElement;
    if (!hall || !el) return 4;
    const b = bounds(hall.poly.map(this.P()));
    return Math.min(el.clientWidth * 0.98 / b.w, (el.clientHeight - this.cardHeight()) * 0.98 / b.h) / this.fitScale();
  });
  private boothsVisible = computed(() => !!this.hallRoom() && this.zoomStep() >= this.hallZoom() * 0.55);
  floorsWithSelection = computed(() => new Set(this.selectedRooms().map(r => r.floor)
    .concat(this.selectedBooths().length ? ['E' as FloorId] : [])
    .concat(this.selectedMark() ? [this.selectedMark()!.floor] : [])
    // A type picked in the Map key: a dot on every floor that has some.
    .concat(this.hlFloors())));
  private selectedRooms = computed(() => { const ids = this.selection(); return this.maps.rooms.filter(r => ids.includes('room:' + r.id)); });
  private selectedBooths = computed(() => { const ids = this.selection(); return this.maps.booths.filter(b => ids.includes('booth:' + b.num)); });
  cardHeight = signal(0);
  /** Above the place card when it's open (it already clears the home bar), else above the home bar. */
  controlsBottom = computed(() => this.cardHeight() ? `${this.cardHeight() + 16}px` : 'calc(16px + env(safe-area-inset-bottom))');
  /** The first-time "pinch to zoom" hint, just above the Map key. */
  hintBottom = computed(() => this.cardHeight() ? `${this.cardHeight() + 78}px` : 'calc(78px + env(safe-area-inset-bottom))');

  roomViews = computed(() => {
    const P = this.P(); const sel = new Set(this.selection()); const kinds = FILTERS.find(f => f.key === this.filter())?.kinds ?? null;
    const anySel = this.selection().length > 0; const o = 2.5 / (this.fitScale() * this.zoomStep());
    return this.floorRooms().map(r => {
      const pts = r.poly.map(P); const b = bounds(pts); const on = sel.has('room:' + r.id);
      const faded = kinds ? !kinds.includes(r.kind) : anySel && !on;
      return {
        id: r.id, x: b.x0, y: b.y0, w: b.w, h: b.h, on, clip: clipFor(pts, b),
        aria: `${r.name}, ${r.sub}${on ? ', selected' : ''}`,
        fill: on ? 'var(--bl-accent)' : KIND_COLORS[r.kind],
        // With booths showing, the hall's own tint fades back so they read clearly.
        opacity: r.id === 'hallA' && this.boothsVisible() ? 0.22 : on ? 1 : faded ? 0.3 : 0.88,
        // The outline is drop-shadows on an unclipped wrapper, so it follows the exact shape.
        outline: on ? `drop-shadow(${o}px 0 0 var(--bl-text)) drop-shadow(-${o}px 0 0 var(--bl-text)) drop-shadow(0 ${o}px 0 var(--bl-text)) drop-shadow(0 -${o}px 0 var(--bl-text))` : null,
      };
    });
  });

  boothViews = computed(() => {
    if (!this.boothsVisible()) return [];
    const P = this.P(); const sel = new Set(this.selection()); const scale = this.fitScale() * this.zoomStep();
    // Selected booth: a 4px accent ring (5.2:1 against the white booths, past WCAG 1.4.11's 3:1 for
    // selected states; the old pale fill was ~1.1:1) and every other booth dimmed, so it stands out
    // at a glance (Apple: "distinct styling like an outline and color variation").
    const o = 4 / scale;
    const anyBooth = [...sel].some(k => k.startsWith('booth:'));
    return this.maps.booths.map(bt => {
      const pts = bt.poly.map(P); const b = bounds(pts); const [cx, cy] = center(pts); const on = sel.has('booth:' + bt.num);
      const side = Math.min(b.w, b.h); const screen = side * scale; const ls = side * 0.66;
      // Logos once a booth is ~18px on screen, numbers once it's ~34px (or when there's no logo).
      const logo = screen >= 18 && bt.logo ? bt.logo : '';
      return {
        num: bt.num, x: b.x0, y: b.y0, w: b.w, h: b.h, on, clip: clipFor(pts, b),
        aria: `Booth ${bt.num}${bt.name ? ', ' + bt.name : ''}${on ? ', selected' : ''}`,
        fill: 'var(--bl-surface)',
        dim: anyBooth && !on,
        outline: on ? `drop-shadow(${o}px 0 0 var(--bl-accent)) drop-shadow(-${o}px 0 0 var(--bl-accent)) drop-shadow(0 ${o}px 0 var(--bl-accent)) drop-shadow(0 -${o}px 0 var(--bl-accent)) drop-shadow(0 ${o}px ${o * 2}px rgba(0, 0, 0, .35))` : null,
        logo, lx: cx - ls / 2, ly: cy - ls / 2 - side * 0.06, ls,
        showNum: screen >= 34 || (screen >= 14 && !logo), nx: cx, ny: cy + (logo ? side * 0.36 : 0),
      };
    });
  });

  labelViews = computed(() => {
    const P = this.P(); const sel = new Set(this.selection()); const kinds = FILTERS.find(f => f.key === this.filter())?.kinds ?? null;
    const scale = this.fitScale() * this.zoomStep(); const labels: { text: string; sub: string; x: number; y: number; on: boolean; place: boolean; maxW: number | null; rot?: string }[] = [];
    // Whole-floor view: a divisible ballroom (one schedule name over 4+ sections, e.g. Innovation
    // Ballroom A–D, Enterprise Ballroom 1–8) gets one label in its middle instead of a name per
    // section that doesn't fit (owner's request 2026-12-15); from the first zoom step they split.
    // It stays one label until every section is wide enough for its own name (none left blank between).
    const grouped = new Set<string>();
    {
      const byName = new Map<string, VenueRoom[]>();
      for (const r of this.floorRooms()) for (const t of r.tte) byName.set(t, [...(byName.get(t) ?? []), r]);
      for (const [name, members] of byName) {
        if (members.length < 4 || members.some(r => sel.has('room:' + r.id)) || (kinds && !members.some(r => kinds.includes(r.kind)))) continue;
        // Numbered rooms (11th floor 1101–1114) each fit their number: name them, don't group.
        if (members.every(r => /^Room \d+$/.test(r.name))) continue;
        // Split only when every section's own name fits its width AND none would touch another
        // (Enterprise's sections sit at an angle, so wide-enough names can still collide).
        const own = members.map(r => {
          const pb = bounds(r.poly.map(P)); const w = pb.w * scale; const [cx, cy] = center(r.poly.map(P));
          const textW = r.name.length * 7.8; const maxW = Math.max(40, w - 8); const bw = Math.min(textW, maxW);
          const bh = Math.ceil(textW / maxW) * 14;
          return { w, x0: cx * scale - bw / 2, x1: cx * scale + bw / 2, y0: cy * scale - bh / 2, y1: cy * scale + bh / 2 };
        });
        const touch = own.some((a, i) => own.some((c, j) => j > i && a.x0 < c.x1 && c.x0 < a.x1 && a.y0 < c.y1 && c.y0 < a.y1));
        if (own.every(o => o.w >= 46) && !touch) continue; // every section can be named: split
        const ends = members.map(r => r.name.split(' ').pop()!).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
        const pts = members.flatMap(r => r.poly.map(P)); const b = bounds(pts);
        const cs = members.map(r => center(r.poly.map(P)));
        const x = cs.reduce((s, c) => s + c[0], 0) / cs.length, y = cs.reduce((s, c) => s + c[1], 0) / cs.length;
        labels.push({ text: `${name} ${ends[0]}–${ends[ends.length - 1]}`, sub: '', x, y, on: false, place: false, maxW: Math.max(60, b.w * scale * 0.8) });
        members.forEach(r => grouped.add(r.id));
      }
    }
    for (const r of this.floorRooms()) {
      if (grouped.has(r.id)) continue;
      const pts = r.poly.map(P); const b = bounds(pts); const on = sel.has('room:' + r.id); const w = b.w * scale;
      // A narrow room still gets a short name ("1112" for "Room 1112", owner's request 2026-12-15:
      // 1112 and 1113 on the 11th floor were blank at the whole-floor view though there was room).
      const short = /^Room \d+$/.test(r.name) && r.kind === 'room' ? r.name.slice(5) : '';
      const fits = w >= 46 || (!!short && w >= 30 && b.h * scale >= 20);
      if ((!on && !fits) || (kinds && !kinds.includes(r.kind) && !on) || (r.id === 'hallA' && this.boothsVisible())) continue;
      // Meeting rooms read best by their own name ("Gaston A"); big areas by what they're for ("Open gaming").
      const byRoom = r.kind === 'sched' || r.kind === 'other';
      const [x, y] = center(pts);
      // Numbered rooms read as just the number on the map, all alike (the card says "Room 1112").
      if (short && !on) { labels.push({ text: short, sub: '', x, y, on, place: false, maxW: Math.max(28, w - 4) }); continue; }
      // maxW: the label wraps onto more lines to stay inside its own room's width (asked 2026-12-15:
      // "Innovation Ballroom A" ran into B, C and D side by side). Screen px, a little inset.
      labels.push({ text: byRoom ? r.sub.split(' · ')[0] : r.name, sub: on || (!byRoom && w > 110) ? (byRoom ? r.name : r.sub.split(' · ')[0]) : '', x, y, on, place: false, maxW: Math.max(40, w - 8) });
    }
    if (this.zoomStep() >= 1.5) {
      for (const m of this.maps.marks) {
        if (m.floor !== this.floorId() || m.kind !== 'text' || !m.text || m.text.length > 34) continue;
        const [x, y] = P([m.x, m.y]);
        // A name the plan prints turned (e.g. "Innovation Wing" along its corridor) is turned the same way.
        const rot = m.rotate ? `translate(-50%, -50%) scale(var(--inv, 1)) rotate(${m.rotate}deg)` : undefined;
        labels.push({ text: tidy(m.text), sub: '', x, y, on: false, place: true, maxW: null, rot });
      }
    }
    // Restaurants are icons; their name goes under the icon whenever the icon shows (icons need
    // words; owner's request 2026-12-15: names used to wait for a closer zoom than the icons).
    // Then the place names are fitted in without overlapping (Mapbox-style: most important first,
    // each tries a few spots, one that would collide waits for a closer zoom). Boxes are estimated
    // in screen px from the text length (bold 11–12.5px ≈ 7–8px per character).
    const boxes: { x0: number; y0: number; x1: number; y1: number }[] = [];
    const hit = (b: { x0: number; y0: number; x1: number; y1: number }) => boxes.some(o => b.x0 < o.x1 && o.x0 < b.x1 && b.y0 < o.y1 && o.y0 < b.y1);
    const boxAt = (cx: number, cy: number, w: number, h: number) => ({ x0: cx - w / 2, y0: cy - h / 2, x1: cx + w / 2, y1: cy + h / 2 });
    const out: typeof labels = [];
    // Room names first, selected ones before the rest; a name that would touch one already placed
    // (rooms side by side at an angle, like Enterprise 4 and 6) waits for the next zoom step.
    for (const l of labels.filter(q => !q.place).sort((a, b) => Number(b.on) - Number(a.on))) {
      const textW = l.text.length * 7.8; const w = l.maxW ? Math.min(textW, l.maxW) : textW;
      const lines = l.maxW ? Math.ceil(textW / l.maxW) : 1;
      const b = boxAt(l.x * scale, l.y * scale, w, lines * 14 + (l.sub ? 12 : 0));
      if (!l.on && hit(b)) continue;
      boxes.push(b); out.push(l);
    }
    for (const v of this.markViews()) boxes.push(boxAt(v.x * scale, v.y * scale, v.size + 4, v.size + 4));
    // Restaurant names next to their icon: below, above, right or left, whichever is free first.
    for (const v of this.markViews().filter(q => q.kind === 'food')) {
      const m = this.iconMarks().find(q => markId(q) === v.id); if (!m?.title) continue;
      const w = m.title.length * 7, h = 14, gap = v.size / 2 + 3;
      // Below, above, right, left, then the four diagonals (Mapbox's "variable anchor" idea).
      const dy = gap + h / 2, dx = gap + w / 2, dd = gap * 0.7;
      const spots: [number, number][] = [[0, dy], [0, -dy], [dx, 0], [-dx, 0],
        [dd + w / 2, dy], [-dd - w / 2, dy], [dd + w / 2, -dy], [-dd - w / 2, -dy]];
      for (const [dx, dy] of spots) {
        const b = boxAt(v.x * scale + dx, v.y * scale + dy, w, h);
        if (hit(b)) continue;
        boxes.push(b); out.push({ text: m.title, sub: '', x: v.x + dx / scale, y: v.y + dy / scale, on: false, place: true, maxW: null });
        break;
      }
    }
    // Other place names (Front Desk, foyers, wings) last; turned ones take their turned box.
    for (const l of labels.filter(q => q.place)) {
      const w = l.text.length * 7, h = 14; const turned = !!l.rot;
      const b = boxAt(l.x * scale, l.y * scale, turned ? h : w, turned ? w : h);
      if (hit(b)) continue;
      boxes.push(b); out.push(l);
    }
    return out;
  });

  /** Place icons (restrooms, elevators, stairs, food…): one tappable button each. */
  private iconMarks = computed(() => {
    const seen: VenueMark[] = [];
    return this.maps.marks.filter(m => m.kind !== 'text').filter(m => {
      // The PDF labels men's and women's rooms separately; one icon per spot is enough.
      const near = seen.some(q => q.kind === m.kind && q.floor === m.floor && Math.hypot(q.x - m.x, q.y - m.y) < 9);
      if (!near) seen.push(m);
      return !near;
    });
  });

  /**
   * Which place icons show, and how big (2026-12-15, after research on map label density):
   *  - Ranked like map engines place labels (Mapbox: most important first, a symbol is dropped
   *    only if it would collide): restrooms, elevators, stairs, escalators, then food.
   *  - Whole-floor view: the wayfinding basics (restrooms, elevators, stairs; Mappedin's core
   *    amenities) show smaller (22px); from the first zoom-in step all show at 30px and food joins
   *    (Apple: add detail as you zoom). Place names stay for closer zooms (labelViews).
   *  - A selected icon always shows. A type picked in the Map key shows alone, full size, at any zoom.
   */
  markViews = computed(() => {
    const sel = new Set(this.selection()); const P = this.P(); const step = this.zoomStep();
    const scale = this.fitScale() * step; const hl = this.kindHighlight();
    const rank: Record<PictogramKind, number> = { wc: 0, elev: 1, stairs: 2, esc: 3, food: 4 };
    const all = this.iconMarks().filter(m => m.floor === this.floorId()).map(m => {
      const [x, y] = P([m.x, m.y]); const kind = m.kind as PictogramKind; const id = markId(m); const on = sel.has('mark:' + id);
      return { id, kind, x, y, on, aria: (m.title || PICTO_NAMES[kind]) + (on ? ', selected' : ''), size: 30 };
    }).sort((a, b) => Number(b.on) - Number(a.on) || Number(b.kind === hl) - Number(a.kind === hl) || rank[a.kind] - rank[b.kind]);
    const shown: typeof all = [];
    for (const m of all) {
      const picked = m.on || m.kind === hl;
      if (hl && !picked) continue;                            // highlighting one type: only those
      if (!picked && m.kind === 'food' && step < 1.5) continue; // food from the first zoom-in step
      m.size = picked || step >= 1.5 ? 30 : 22;
      // Screen distance (stage px × scale); 4px gap between badges.
      const clash = shown.some(o => Math.hypot(o.x - m.x, o.y - m.y) * scale < (o.size + m.size) / 2 + 4);
      if (clash && !picked) continue;
      shown.push(m);
    }
    return shown;
  });

  /** A place type picked in the Map key ("Restrooms"): every one shows on every floor, any zoom. */
  kindHighlight = signal<PictogramKind | null>(null);
  hlFloors = computed(() => { const k = this.kindHighlight(); return k ? [...new Set(this.iconMarks().filter(m => m.kind === k).map(m => m.floor))] : []; });
  hlHere = computed(() => { const k = this.kindHighlight(); return k ? this.iconMarks().filter(m => m.kind === k && m.floor === this.floorId()).length : 0; });
  hlText = computed(() => {
    const k = this.kindHighlight(); if (!k) return '';
    const name = PICTO_NAMES[k]; const n = this.hlHere();
    const others = this.hlFloors().filter(f => f !== this.floorId()).map(f => this.maps.floors.find(x => x.id === f)!.short);
    // Short enough for one line on a phone ("Restrooms · 2 here · also 11, G").
    if (!n) return `None here${others.length ? ' · try ' + others.join(', ') : ''}`;
    return `${name} · ${n} here${others.length ? ' · also ' + others.join(', ') : ''}`;
  });

  highlightKind(kind: PictogramKind): void {
    this.keyOpen.set(false);
    this.clearSelection(); this.filter.set('all');
    this.kindHighlight.set(kind);
    // Stay on this floor if it has some; else go to one that does (the home floor first).
    const floors = this.hlFloors();
    if (!floors.includes(this.floorId())) {
      const to = floors.includes(this.maps.home ?? 'L') ? (this.maps.home ?? 'L') : floors[0];
      if (to) { this.pendingView = 'fit'; this.floorId.set(to); return; }
    }
    this.fitFloor();
  }

  private selectedMark = computed(() => {
    const keys = this.selection();
    return this.iconMarks().find(m => keys.includes('mark:' + markId(m))) ?? null;
  });

  pinView = computed(() => {
    const p = this.point();
    if (!p || p.floor !== this.floorId()) return null;
    const [x, y] = this.P()([p.x, p.y]);
    return { x, y };
  });

  /** The place card: what's selected, what's there now/next, and what you can do. */
  card = computed(() => {
    const booths = this.selectedBooths(); const rooms = this.selectedRooms(); const now = this.now();
    const floorName = (id: FloorId) => this.maps.floors.find(f => f.id === id)!.name;
    const actions: { label: string; run: () => void }[] = [];
    const share = (key: string, title: string, where: string) => actions.push({ label: 'Share', run: () => this.sharePlace(key, title, where) });
    const mark = this.selectedMark();
    if (mark) {
      // A tapped place icon: what it is, where (floor + nearest named room), and its details.
      const kind = mark.kind as PictogramKind;
      const title = mark.title || PICTO_NAMES[kind];
      const near = this.nearestName(mark);
      const where = floorName(mark.floor) + (near ? ' · near ' + near : '');
      const lines: { tag: string; text: string; live: boolean }[] = [];
      // Hours that differ by day (Crown Block) are shown as written, not as Open/Closed.
      if (kind === 'food') lines.push(mark.hoursNote ? { tag: 'Hours', text: mark.hoursNote, live: false } : this.hoursLine(mark.hours, now));
      if (mark.detail) lines.push({ tag: kind === 'food' ? 'Serves' : kind === 'stairs' || kind === 'elev' || kind === 'esc' ? 'Goes' : 'Info', text: mark.detail, live: false });
      share('mark:' + markId(mark), title, where);
      // Price range from the menus, and links to the restaurant's own menus (opened on its website).
      if (mark.prices) lines.push({ tag: 'Prices', text: mark.prices, live: false });
      return { title, where, logo: '', color: '', kind: kind as PictogramKind | null, lines, floorLinks: [], actions, menus: mark.menus ?? [] };
    }
    if (booths.length) {
      const b = booths[0];
      if (this.service.onExhibitor) actions.push({ label: 'Exhibitor details', run: () => { this.service.onExhibitor?.(b.num); this.close(); } });
      share('booth:' + b.num, b.name || 'Booth ' + b.num, `Booth ${b.num}`);
      return { title: b.name || 'Booth ' + b.num, where: `Booth ${b.num} · Exhibit hall (Marsalis A)`, logo: b.logo, color: '#fff', kind: null as PictogramKind | null, lines: this.boothLines(b, now), floorLinks: [], actions, menus: [] as { label: string; url: string }[] };
    }
    if (rooms.length) {
      const first = rooms[0]; const tte = [...new Set(rooms.flatMap(r => r.tte))];
      const floors = [...new Set(rooms.map(r => r.floor))];
      const sameUse = rooms.every(r => r.name === first.name);
      const title = this.selectionLabel() || (sameUse ? first.name : rooms.map(r => r.sub.split(' · ')[0]).join(', '));
      // Empty parts left out (2026-12-16): a room with no description (Wildcatters) read "· Ground level".
      const where = [...new Set(rooms.map(r => r.sub.split(' · ')[0]))].filter(Boolean)
        .concat(floors.length === 1 ? [floorName(floors[0])] : []).join(' · ');
      if (first.id === 'hallA' && rooms.length === 1) actions.push({ label: 'See the booths', run: () => this.zoomToHall() });
      if (tte.length && this.service.onEventsHere) actions.push({ label: 'Events here', run: () => { this.service.onEventsHere?.(tte[0]); this.close(); } });
      // One room: "Meet me here" (several selected, e.g. My events, isn't one spot to meet at).
      if (rooms.length === 1) share('room:' + first.id, title, where);
      return {
        title, where, logo: '', color: KIND_COLORS[first.kind], kind: null as PictogramKind | null, lines: this.roomLines(rooms, tte, now), actions, menus: [] as { label: string; url: string }[],
        floorLinks: floors.map(id => { const here = rooms.filter(r => r.floor === id); return { id, text: floorName(id).replace(/ \(.*\)/, '') + ' · ' + (here.length === 1 ? here[0].sub.split(' · ')[0] : here.length + ' rooms') }; }),
      };
    }
    const p = this.point();
    if (p) {
      const label = this.selectionLabel() || 'Here';
      if (this.service.onEventsHere && this.selectionLabel()) actions.push({ label: 'Events here', run: () => { this.service.onEventsHere?.(label); this.close(); } });
      return { title: label, where: floorName(p.floor), logo: '', color: 'var(--bl-accent)', kind: null as PictogramKind | null, lines: [], floorLinks: [], actions, menus: [] as { label: string; url: string }[] };
    }
    return null;
  });

  /** Search results / the list view: rooms by floor, then exhibitors. */
  listGroups = computed(() => {
    const q = this.query().trim().toLowerCase();
    const match = (...s: string[]) => !q || s.some(v => v.toLowerCase().includes(q));
    const groups = this.maps.floors.map(f => ({
      title: f.name,
      items: this.maps.rooms.filter(r => r.floor === f.id && r.kind !== 'other' && match(r.name, r.sub, ...r.tte))
        .map(r => ({ key: 'room:' + r.id, title: r.name, sub: r.sub, color: KIND_COLORS[r.kind], short: f.short, logo: '' })),
    }));
    const exhibitors = this.maps.booths.filter(b => match(b.name, 'booth ' + b.num, b.num))
      .sort((a, b) => a.name.localeCompare(b.name))
      .map(b => ({ key: 'booth:' + b.num, title: b.name || 'Booth ' + b.num, sub: 'Booth ' + b.num + ' · Exhibit hall', color: '#fff', short: b.num, logo: b.logo }));
    return [...groups, { title: 'Exhibitors', items: exhibitors }].filter(g => g.items.length);
  });

  private scale = 1;
  private x = 0;
  private y = 0;
  private pointers = new Map<number, { x: number; y: number }>();
  private lastTap = 0;
  private cleanup: (() => void)[] = [];
  private returnFocusTo = document.activeElement as HTMLElement | null;
  private ticker = setInterval(() => this.now.set(Date.now()), 60_000);
  /**
   * Set when the map moves to a selection by itself (a request, a list pick, a tap from far out);
   * the card appearing then re-centers above it. Cleared as soon as the user touches the map.
   */
  private refocusOnCard = false;
  /** What to do once the floor image has loaded and been measured. */
  private pendingView: 'selection' | 'hall' | 'fit' = 'fit';

  constructor() {
    // A new request (another "Show on map" while the map is open) re-targets the map.
    effect(() => {
      const req = this.service.request();
      if (!req) return;
      untracked(() => {
        const select = req.select ?? [];
        const firstRoom = this.maps.rooms.find(r => select.includes('room:' + r.id));
        const firstMark = this.iconMarks().find(m => select.includes('mark:' + markId(m)));
        const floor = req.floor ?? (select.some(k => k.startsWith('booth:')) ? 'E' : firstRoom?.floor ?? firstMark?.floor) ?? req.point?.floor ?? this.startFloor(); // nothing picked: the library's floor (walkthrough 2026-12-29)
        this.selection.set(select);
        this.selectionLabel.set(req.label && (select.length > 1 || req.point || select.some(k => k.startsWith('room:'))) ? req.label : undefined);
        this.point.set(req.point ?? null);
        this.filter.set('all');
        this.listOpen.set(false);
        this.pendingView = req.hall ? 'hall' : select.length || req.point ? 'selection' : 'fit';
        this.refocusOnCard = this.pendingView === 'selection';
        if (floor !== this.floorId()) this.floorId.set(floor);
        else requestAnimationFrame(() => this.applyPendingView());
      });
    });
    // Keep the zoom buttons and floor picker above the card, whatever its height.
    effect(() => {
      const el = this.cardEl()?.nativeElement;
      if (!el) { this.cardHeight.set(0); return; }
      const ro = new ResizeObserver(() => {
        this.cardHeight.set(el.offsetHeight);
        if (this.refocusOnCard) requestAnimationFrame(() => { if (this.refocusOnCard) this.focusSelection(); });
      });
      ro.observe(el);
      this.cleanup.push(() => ro.disconnect());
    });
  }

  ngAfterViewInit(): void {
    document.body.style.overflow = 'hidden';
    const el = this.viewport()?.nativeElement;
    if (!el) return;
    this.zone.runOutsideAngular(() => {
      const on = <K extends keyof HTMLElementEventMap>(type: K, fn: (e: HTMLElementEventMap[K]) => void, opts?: AddEventListenerOptions) => {
        el.addEventListener(type, fn as EventListener, opts);
        this.cleanup.push(() => el.removeEventListener(type, fn as EventListener));
      };
      on('pointerdown', e => this.onDown(e));
      on('pointermove', e => this.onMove(e));
      // On window, not the map: a finger lifted over the top bar or outside the page would
      // otherwise stay "down" and turn the next touch into a pinch.
      const up = (e: PointerEvent) => this.onUp(e);
      window.addEventListener('pointerup', up);
      window.addEventListener('pointercancel', up);
      this.cleanup.push(() => { window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); });
      on('wheel', e => { e.preventDefault(); const p = this.pt(e); this.zoomAt(e.deltaY < 0 ? 1.2 : 1 / 1.2, p.x, p.y); }, { passive: false });
      const resize = () => { this.measureFit(); this.apply(); };
      window.addEventListener('resize', resize);
      this.cleanup.push(() => window.removeEventListener('resize', resize));
    });
  }

  ngOnDestroy(): void {
    this.cleanup.forEach(fn => fn());
    clearInterval(this.ticker);
    clearTimeout(this.settleTimer);
    document.body.style.overflow = '';
    this.returnFocusTo?.focus?.({ preventScroll: true });
  }

  @HostListener('document:keydown', ['$event'])
  onKey(e: KeyboardEvent): void {
    if (e.key === 'Escape') { if (this.notesOpen()) this.notesOpen.set(false); else if (this.keyOpen()) this.keyOpen.set(false); else if (this.listOpen()) this.listOpen.set(false); else this.close(); }
    else if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
    else if (e.key === '+' || e.key === '=') this.zoomBy(1.6);
    else if (e.key === '-') this.zoomBy(1 / 1.6);
  }

  private mapHost = inject(ElementRef);
  private stopCardGhost = afterNextRender(() => {
    const stop = ghostOnRemove(this.mapHost.nativeElement, '.vm-card', () =>
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? fadeFrames() : [{ transform: 'none' }, { transform: 'translateY(100%)' }], 200);
    // Map key and More places panels (Dec 29, owner: "it's an instant show"): they close like the
    // app's other pop-ups, 320 ms on the same ease-in-out, the dim background fading with them.
    const reduce = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const stopSheet = ghostOnRemove(this.mapHost.nativeElement, '.key-sheet', () => reduce() ? fadeFrames() : [{ transform: 'none' }, { transform: 'translateY(100%)' }], 320, 'cubic-bezier(0.4, 0, 0.2, 1)');
    const stopScrim = ghostOnRemove(this.mapHost.nativeElement, '.key-scrim', fadeFrames, 320, 'cubic-bezier(0.4, 0, 0.2, 1)');
    this.destroyRef.onDestroy(() => { stop(); stopSheet(); stopScrim(); });
  });
  private destroyRef = inject(DestroyRef);
  private leaving = false;
  /** Fades out for 160 ms (120 with Reduce Motion), then closes; a second tap meanwhile is ignored. */
  close(): void {
    if (this.leaving) return;
    const el = this.mapHost.nativeElement as HTMLElement;
    if (!el.animate) { this.service.close(); return; }
    this.leaving = true;
    el.classList.add('leaving');
    const reduce = !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    setTimeout(() => { this.leaving = false; el.classList.remove('leaving'); this.service.close(); }, reduce ? 120 : 160);
  }

  kindColor(kind: PlaceKind): string {
    return KIND_COLORS[kind];
  }

  onLoad(): void {
    // Wait a frame so the new floor's stage size is laid out before positioning.
    requestAnimationFrame(() => this.applyPendingView());
  }

  setFilter(f: Filter): void {
    this.filter.set(f); this.kindHighlight.set(null);
    this.selection.set([]); this.point.set(null); this.selectionLabel.set(undefined);
  }

  openList(): void {
    this.listOpen.set(true);
    setTimeout(() => this.searchBox()?.nativeElement.focus());
  }

  pickFromList(key: string): void {
    const room = key.startsWith('room:') ? this.maps.rooms.find(r => 'room:' + r.id === key) : null;
    this.listOpen.set(false);
    this.select([key], room ? room.floor : 'E');
  }

  /** Tapping a place keeps the view, unless the map is so far out the place would stay tiny. */
  selectRoom(id: string): void {
    this.select(['room:' + id], this.floorId(), this.scale < this.fitScale() * 1.6);
  }

  selectBooth(num: string): void {
    this.select(['booth:' + num], 'E', false);
  }

  clearSelection(): void {
    this.selection.set([]); this.point.set(null); this.selectionLabel.set(undefined);
  }

  /** Shows a floor; "keepView" (from the card's floor buttons) zooms to the selection on it. */
  switchFloor(id: FloorId, keepView = false): void {
    if (id === this.floorId()) { if (keepView) this.focusSelection(); return; }
    const hasSelection = this.floorsWithSelection().has(id);
    // Picking a floor with nothing highlighted on it starts fresh there, so a card from another
    // floor (e.g. Gaston while looking at the exhibit hall) doesn't linger.
    if (!hasSelection && !keepView) this.clearSelection();
    this.pendingView = keepView || hasSelection ? 'selection' : 'fit';
    this.floorId.set(id);
    const stage = this.stage()?.nativeElement;
    if (stage) { stage.classList.remove('floor-in'); void stage.offsetWidth; stage.classList.add('floor-in'); }
  }

  private glideTimer?: ReturnType<typeof setTimeout>;
  zoomBy(factor: number): void {
    const el = this.viewport()?.nativeElement;
    const stage = this.stage()?.nativeElement;
    if (stage) { stage.classList.add('glide'); clearTimeout(this.glideTimer); this.glideTimer = setTimeout(() => stage.classList.remove('glide'), 300); }
    if (el) this.zoomAt(factor, el.clientWidth / 2, (el.clientHeight - this.cardHeight()) / 2);
  }

  fitFloor(): void {
    this.refocusOnCard = false;
    this.scale = this.fitScale();
    this.centerOn(this.stageW() / 2, this.stageH() / 2);
    // Shift right by half the floor buttons' width so the floor is centered in the open space.
    this.x += this.floorsInset() / 2;
    this.apply();
  }

  zoomToHall(): void {
    const hall = this.hallRoom();
    if (!hall) return;
    this.refocusOnCard = false;
    this.selection.set([]); this.selectionLabel.set(undefined);
    const [cx, cy] = center(hall.poly.map(this.P()));
    this.scale = this.fitScale() * this.hallZoom();
    this.centerOn(cx, cy);
  }

  /** Zooms so the highlighted places on this floor fit comfortably, and centers them. */
  focusSelection(): void {
    const P = this.P(); const el = this.viewport()?.nativeElement;
    const pts: Pt[] = [
      ...this.selectedRooms().filter(r => r.floor === this.floorId()).flatMap(r => r.poly.map(P)),
      ...(this.floorId() === 'E' ? this.selectedBooths().flatMap(b => b.poly.map(P)) : []),
    ];
    // A selected icon is a single spot: zoom in on it like a circled point.
    const mk = this.selectedMark();
    const p = this.pinView() ?? (mk && mk.floor === this.floorId() ? (([x, y]) => ({ x, y }))(P([mk.x, mk.y])) : null);
    if (!el || (!pts.length && !p)) return this.fitFloor();
    if (!pts.length && p) { this.scale = this.fitScale() * 3; return this.centerOn(p.x, p.y); }
    const b = bounds(pts);
    const visH = el.clientHeight - this.cardHeight();
    const booth = this.selectedBooths().length > 0;
    const want = Math.min(el.clientWidth * (booth ? 0.3 : 0.5) / b.w, visH * (booth ? 0.3 : 0.5) / b.h);
    this.scale = Math.max(this.fitScale(), Math.min(this.maxScale(), want));
    this.centerOn(b.x0 + b.w / 2, b.y0 + b.h / 2);
  }

  private select(keys: string[], floor: FloorId, refocus = true): void {
    this.selection.set(keys); this.point.set(null); this.selectionLabel.set(undefined); this.filter.set('all');
    this.refocusOnCard = refocus || floor !== this.floorId();
    if (floor !== this.floorId()) { this.pendingView = 'selection'; this.floorId.set(floor); }
    // Checked again when it runs: a newer view change (See the booths, fit, a drag) cancels it.
    else if (refocus) requestAnimationFrame(() => { if (this.refocusOnCard) this.focusSelection(); });
  }

  private applyPendingView(): void {
    this.measureFit();
    if (this.pendingView === 'hall') this.zoomToHall();
    else if (this.pendingView === 'selection') this.focusSelection();
    else this.fitFloor();
    this.pendingView = 'fit';
  }

  private measureFit(): void {
    const el = this.viewport()?.nativeElement;
    if (!el) return;
    this.fitScale.set(Math.min((el.clientWidth - this.floorsInset()) / this.stageW(), (el.clientHeight - this.cardHeight()) / this.stageH()) * 0.96);
  }

  private maxScale(): number {
    return this.fitScale() * Math.max(12, this.hallZoom() * 4);
  }

  /** Centers a stage point in the part of the map not covered by the card. */
  private centerOn(sx: number, sy: number): void {
    const el = this.viewport()?.nativeElement;
    if (!el) return;
    this.x = el.clientWidth / 2 - sx * this.scale;
    this.y = (el.clientHeight - this.cardHeight()) / 2 - sy * this.scale;
    this.apply();
  }

  private zoomAt(factor: number, px: number, py: number): void {
    const next = Math.min(this.maxScale(), Math.max(this.fitScale(), this.scale * factor));
    const f = next / this.scale;
    // Keep the point under the fingers/cursor fixed while zooming.
    this.x = px - (px - this.x) * f;
    this.y = py - (py - this.y) * f;
    this.scale = next;
    this.apply();
  }

  /**
   * Keeps the map from being dragged away (Apple: "limit scrolling outside your venue"),
   * writes the transform, and updates the detail level when the zoom crosses a step.
   */
  private apply(rubber = false): void {
    const el = this.viewport()?.nativeElement;
    const stage = this.stage()?.nativeElement;
    if (!el || !stage) return;
    const w = this.stageW() * this.scale, h = this.stageH() * this.scale;
    const limits = (size: number, view: number): [number, number] => {
      const slack = view * 0.3;
      return size <= view ? [-size * 0.2, view - size * 0.8] : [view - size - slack, slack];
    };
    const clamp = (pos: number, size: number, view: number) => {
      const [min, max] = limits(size, view);
      return Math.min(max, Math.max(min, pos));
    };
    /**
     * Motion 54 (Dec 29, owner's tips: "rubber band past the edge, a hard stop feels broken"):
     * while a finger drags past the edge the map follows with growing resistance (like iOS
     * scrolling) instead of stopping dead; on release it glides back (settleRubber). The finger's
     * own position is kept in dragRaw, so the resistance never builds up drift.
     */
    const band = (pos: number, size: number, view: number) => {
      const [min, max] = limits(size, view), d = view * 0.25;
      const pull = (over: number) => (1 - 1 / (Math.abs(over) * 0.55 / d + 1)) * d * Math.sign(over);
      return pos > max ? max + pull(pos - max) : pos < min ? min + pull(pos - min) : pos;
    };
    if (rubber && this.dragRaw) {
      this.x = band(this.dragRaw.x, w, el.clientWidth);
      this.y = band(this.dragRaw.y, h, el.clientHeight);
    } else {
      this.x = clamp(this.x, w, el.clientWidth);
      this.y = clamp(this.y, h, el.clientHeight);
    }
    stage.style.transform = `translate(${this.x}px, ${this.y}px) scale(${this.scale})`;
    // Smooth while moving, redrawn sharp when it stops (see .stage.moving).
    stage.classList.add('moving');
    clearTimeout(this.settleTimer);
    this.settleTimer = setTimeout(() => stage.classList.remove('moving'), SETTLE_MS);
    stage.style.setProperty('--inv', String(1 / this.scale));
    const step = Math.round(this.scale / this.fitScale() * 4) / 4;
    if (step !== this.zoomStep()) this.zone.run(() => this.zoomStep.set(step));
  }

  private boothLines(b: VenueBooth, now: number): { tag: string; text: string; live: boolean }[] {
    const demos = (this.events.events() || []).filter(e => !e.info && e.roomName === 'Marsalis' && e.end > now && this.service.boothFor(e.spaceName) === b.num);
    if (!demos.length) return [{ tag: 'Hall', text: 'Thu–Sat 10 AM–5 PM · Sun 10 AM–3 PM', live: false }];
    const next = demos[0];
    const live = next.start <= now;
    return [{ tag: live ? 'Now' : 'Demo', text: `${next.name} · ${live ? 'until ' + this.clock(next.end) : this.clock(next.start)}${demos.length > 1 ? ` (${demos.length} sessions)` : ''}`, live }];
  }

  private roomLines(rooms: VenueRoom[], tte: string[], now: number): { tag: string; text: string; live: boolean }[] {
    if (rooms.some(r => r.kind === 'library')) {
      const s = libraryStatus(now);
      if (s) return [{ tag: s.tone === 'open' || s.tone === 'closingSoon' ? 'Open' : 'Hours', text: `${s.title} · ${s.detail}`, live: s.tone === 'open' || s.tone === 'closingSoon' }];
    }
    const all = (this.events.events() || []).filter(e => tte.includes(e.roomName) && e.end > now && !e.cancelled);
    if (!this.events.events()) return tte.length ? [{ tag: 'Events', text: 'Open the schedule to see what’s on here', live: false }] : [];
    const nowOn = all.filter(e => e.start <= now && !e.info);
    const next = all.filter(e => e.start > now && !e.info);
    const lines: { tag: string; text: string; live: boolean }[] = [];
    if (nowOn.length) lines.push({ tag: 'Now', text: nowOn[0].name + (nowOn.length > 1 ? ` + ${nowOn.length - 1} more` : ''), live: true });
    if (next.length) lines.push({ tag: 'Next', text: `${next[0].name} · ${this.clock(next[0].start)}`, live: false });
    if (!lines.length && tte.length) lines.push({ tag: 'Events', text: 'Nothing else scheduled here', live: false });
    return lines;
  }

  private clock(ms: number): string {
    const t = formatLibraryTime(ms, this.now());
    return t.replace(/^12 AM/, 'midnight');
  }

  /**
   * Pointer position relative to the viewport. (offsetX/Y would be relative to
   * whichever element is under the finger, including the scaled map itself.)
   */
  private pt(e: MouseEvent): { x: number; y: number } {
    const rect = this.viewport()!.nativeElement.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  private onDown(e: PointerEvent): void {
    // Taps on buttons (rooms, booths, controls, card) are presses, not the start of a drag.
    // Rooms and booths still pan when dragged: see onMove.
    const target = e.target as Element;
    if (target.closest('.floors, .zoom, .vm-card, .list, .key-btn, .key-sheet, .key-scrim, .hint, .more-btn, .hl-pill')) return;
    this.refocusOnCard = false;
    // The first-time hint goes away once the map is being used.
    if (this.hintOpen()) this.zone.run(() => this.dismissHint());
    // No pointer capture: it would retarget the tap away from the room/booth button underneath.
    const p = this.pt(e);
    this.pointers.set(e.pointerId, p);
    if (this.pointers.size === 1) { this.moved = false; this.downAt = p; }
    if (this.pointers.size === 1) {
      // Double-tap: zoom in where tapped (or back out when fully zoomed).
      const now = Date.now();
      if (now - this.lastTap < 300) {
        if (this.scale >= this.maxScale() * 0.9) this.zone.run(() => this.fitFloor()); else this.zoomAt(2, p.x, p.y);
        this.lastTap = 0;
      } else {
        this.lastTap = now;
      }
    }
  }

  private moved = false;
  /** Where the current one-finger touch started, to tell a tap from a drag. */
  private downAt = { x: 0, y: 0 };

  private onMove(e: PointerEvent): void {
    const prev = this.pointers.get(e.pointerId);
    if (!prev) return;
    const p = this.pt(e);
    const pts = [...this.pointers.values()];
    if (this.pointers.size === 1) {
      // 8px: fingertips wobble a few pixels during a plain tap; only a real drag counts as moving.
      if (Math.hypot(p.x - this.downAt.x, p.y - this.downAt.y) > 8) this.moved = true;
      this.pointers.set(e.pointerId, p);
      if (this.rubberOk()) {
        this.dragRaw ??= { x: this.x, y: this.y };
        this.dragRaw.x += p.x - prev.x;
        this.dragRaw.y += p.y - prev.y;
        this.apply(true);
      } else {
        this.x += p.x - prev.x;
        this.y += p.y - prev.y;
        this.apply();
      }
    } else if (this.pointers.size === 2) {
      this.moved = true;
      const other = pts.find(q => q !== prev)!;
      const before = Math.hypot(prev.x - other.x, prev.y - other.y);
      const after = Math.hypot(p.x - other.x, p.y - other.y);
      this.pointers.set(e.pointerId, p);
      this.dragRaw = null; // a pinch ends the one-finger drag (zoomAt clamps as before)
      if (before > 0) this.zoomAt(after / before, (p.x + other.x) / 2, (p.y + other.y) / 2);
    }
  }

  private onUp(e: PointerEvent): void {
    // Only fingers that started on the map count. Taps on the floor picker, zoom buttons or
    // card skip onDown, so they must be ignored here too: before, a finished drag left
    // "moved" set and every later tap on a control was swallowed until the map was reopened.
    if (!this.pointers.delete(e.pointerId)) return;
    // A drag that started on a room shouldn't also select it when the finger lifts.
    if (this.moved && e.type === 'pointerup') {
      const swallow = (ev: Event) => { ev.stopPropagation(); ev.preventDefault(); };
      window.addEventListener('click', swallow, { capture: true, once: true });
      setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 50);
    }
    if (this.pointers.size === 0) { this.moved = false; this.settleRubber(); }
    else if (this.dragRaw) this.settleRubber();
  }

  /** The finger's unresisted position during a one-finger drag (Motion 54). */
  private dragRaw: { x: number; y: number } | null = null;
  private rubberOk(): boolean {
    return !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  }
  /** Released past the edge: glide back inside (the same 250 ms glide as the zoom buttons, #28). */
  private settleRubber(): void {
    if (!this.dragRaw) return;
    this.dragRaw = null;
    const stage = this.stage()?.nativeElement;
    const bx = this.x, by = this.y;
    this.apply();
    if (stage && (Math.abs(bx - this.x) > 0.5 || Math.abs(by - this.y) > 0.5)) {
      // Re-apply from the stretched spot with the glide on, so it animates back.
      const tx = this.x, ty = this.y;
      stage.style.transform = `translate(${bx}px, ${by}px) scale(${this.scale})`;
      void stage.offsetWidth;
      stage.classList.add('glide');
      stage.style.transform = `translate(${tx}px, ${ty}px) scale(${this.scale})`;
      clearTimeout(this.glideTimer);
      this.glideTimer = setTimeout(() => stage.classList.remove('glide'), 300);
    }
  }
}
