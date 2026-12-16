import { Injectable, signal } from '@angular/core';
import { ConventionMaps, FloorId, VENUE_MAPS, VenueMark } from '../config/venue-maps';

/** A map icon's id in selections and share links ("mark:food-L-250-489"); used by the map viewer too. */
export const markId = (m: VenueMark) => `${m.kind}-${m.floor}-${Math.round(m.x)}-${Math.round(m.y)}`;
import { currentOrNextConvention } from '../util/library-time';
import { venueKey } from '../config/venues';

/**
 * What the venue map should show when it opens.
 *  - select: rooms ("room:gastonA") and/or booths ("booth:204") to highlight; the map opens on
 *    the first one's floor, zoomed to fit them.
 *  - point: a spot to circle for schedule rooms the floor plan doesn't outline (Trinity A…).
 *  - hall: open zoomed into the exhibit hall's booths.
 * With none of these it shows the whole floor (Lobby level by default: where people come in).
 */
export interface MapRequest {
  floor?: FloorId;
  select?: string[];
  point?: { floor: FloorId; x: number; y: number };
  hall?: boolean;
  /** Shown on the place card, e.g. "Gaston" or "HomeGrown playtesting rooms". */
  label?: string;
}

/** Lowercase, no accents/punctuation/company suffixes, for matching names typed slightly differently. */
function normalize(name: string): string {
  return name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/\b(llc|inc|ltd|co)\b\.?/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ').trim();
}

/**
 * Rooms used for HomeGrown (unpublished designers') playtesting at BGG.CON 2026, from the
 * schedule: Pegasus A is the HomeGrown Games Lab; Gaston tables, Bryan-Beeman B and
 * McMillan host the rest.
 */
const HOMEGROWN = ['room:pegasusA', 'room:gastonA', 'room:gastonB', 'room:bryanB', 'room:mcmillan'];

/**
 * Opens the full-screen venue map (MapViewerComponent, in the app shell) and finds where
 * schedule rooms and exhibitor booths are on it, using config/venue-maps.ts.
 */
@Injectable({ providedIn: 'root' })
export class MapService {
  readonly request = signal<MapRequest | null>(null);

  /**
   * Set by the Events tab while it's open, so the map's place card can offer
   * "Events here" / "Exhibitor details" and hand the choice back to it.
   */
  onEventsHere: ((tteRoom: string) => void) | null = null;
  onExhibitor: ((booth: string) => void) | null = null;

  /**
   * Another con's map picked in the map's switcher (SHOW_MAP_SWITCHER, temporary), else null =
   * the current/next con's. Kept for this app session only.
   */
  readonly override = signal<string | null>(null);

  /** Every con that has a map, for the switcher. */
  readonly mapNames = Object.keys(VENUE_MAPS);

  /**
   * The current/next con's venue map ("BGG.CON Fall" / "BGG.CON Spring", config/venues.ts): what the
   * map shows when nothing else is picked. By event, not year, so next year's con finds its map.
   */
  currentName(): string | undefined {
    return venueKey(currentOrNextConvention()?.name);
  }

  /** The con whose map is shown: the picked one, else the current/next con. */
  mapName(): string | undefined {
    const o = this.override();
    if (o && VENUE_MAPS[o]) return o;
    return this.currentName();
  }

  /** Maps for the current/next convention (or the one picked in the switcher), or undefined. */
  maps(): ConventionMaps | undefined {
    const name = this.mapName();
    return name ? VENUE_MAPS[name] : undefined;
  }

  show(request: MapRequest): void {
    this.request.set(request);
  }

  /**
   * A shared "Meet me here" link (…?place=room:ent1, or mark:<icon id>, booth:204) opens the map
   * with that place circled. Called once at startup (AppComponent). The parameter is then removed
   * from the address, so a reload or the Home Screen app doesn't reopen it every time.
   */
  openFromLink(): void {
    const params = new URLSearchParams(location.search);
    const place = params.get('place');
    if (!place || !/^(room|mark|booth):[\w.-]+$/.test(place) || !this.maps()) return;
    // After the first screen settles (the router may still be redirecting to the Library).
    setTimeout(() => {
      this.show({ select: [place] });
      const url = new URL(location.href); url.searchParams.delete('place');
      history.replaceState(history.state, '', url.pathname + url.search + url.hash);
    }, 600);
  }

  close(): void {
    this.request.set(null);
    // Back to the current con's map, so "Show on map" from the schedule never lands on another con's.
    this.override.set(null);
  }

  /** Where a schedule room is (room names as Tabletop.Events spells them). */
  roomRequest(roomName: string, label = roomName): MapRequest | null {
    const maps = this.maps();
    if (!maps || !roomName) return null;
    const key = normalize(roomName);
    const rooms = maps.rooms.filter(r => r.tte.some(t => t === roomName || normalize(t) === key));
    if (rooms.length) return { select: rooms.map(r => 'room:' + r.id), label };
    const point = maps.points[roomName] ?? Object.entries(maps.points).find(([k]) => normalize(k) === key)?.[1];
    return point ? { point, label } : null;
  }

  /**
   * Booth number for an exhibitor name from Tabletop.Events. Names differ a
   * little from the hall map's directory ("LLC", "CGE (Czech Games Edition)"),
   * so the full name, the name without the bracketed part, and the bracketed
   * part are all tried.
   */
  boothFor(exhibitorName: string): string | null {
    const raw = exhibitorName.replace(/-[A-Z]$/, ''); // "Rock, Stone & Dice Games-A" = one of their tables
    const inBrackets = raw.match(/\(([^)]+)\)/)?.[1] || '';
    const candidates = [raw, raw.replace(/\([^)]*\)/g, ''), inBrackets].map(normalize).filter(c => c.length >= 3);
    const entry = this.maps()?.booths.find(b => {
      const name = normalize(b.name);
      return !!name && candidates.some(t => name === t || (name.length >= 5 && t.startsWith(name)) || (t.length >= 5 && name.startsWith(t)));
    });
    return entry?.num ?? null;
  }

  boothRequest(booth: string, exhibitorName?: string): MapRequest | null {
    const exists = this.maps()?.booths.some(b => b.num === booth);
    return exists ? { select: ['booth:' + booth], label: `Booth ${booth}${exhibitorName ? ' · ' + exhibitorName : ''}` } : null;
  }

  /** All HomeGrown playtesting rooms highlighted (they're on two floors; the card lists them). */
  /**
   * The BGG Prize Booth, for prize-drawing winners. Where it is comes from BGG's own
   * posts each convention (findPrizeBooth): 2023-2025 "in the Exhibit Hall", 2026
   * "near the Registration/Information Desk".
   * - registration: circles the map's REGISTRATION label.
   * - hall: the booth itself if that year's hall map lists a Prize Booth, else the hall.
   * - unknown (BGG didn't say): the exhibit hall, where it has been most years.
   * Falls back to the hall when the map has no matching spot.
   */
  prizeBoothRequest(where: 'registration' | 'hall' | 'unknown'): MapRequest | null {
    const maps = this.maps();
    if (!maps) return null;
    if (where === 'registration') {
      // "REGISTRATION" on the Dallas plan (BGG.CON), "REG. DESK" on the DFW Airport plan (BGG.Spring).
      const reg = maps.marks.find(m => m.kind === 'text' && /^(registration|reg\. desk)/i.test(m.text || ''));
      if (reg) return { floor: reg.floor, point: { floor: reg.floor, x: reg.x, y: reg.y - 3 }, label: 'BGG Prize Booth (by Registration)' };
    }
    const booth = maps.booths.find(b => /prize/i.test(b.name));
    if (booth) return this.boothRequest(booth.num, booth.name);
    return this.hallRequest();
  }

  /** The checkout library's room, for the game sheet's Location tile (audit 2026-11-20). */
  /**
   * A place icon on a con's map (e.g. a restaurant, for Events → Info's Food & dining), opening its
   * card. Switches the map to that con if it isn't the one shown.
   */
  markRequest(conName: string, mark: VenueMark, label?: string): MapRequest {
    const key = venueKey(conName) ?? conName;
    if (key !== this.currentName()) this.override.set(key);
    return { floor: mark.floor, select: ['mark:' + markId(mark)], label };
  }

  libraryRequest(shelf?: string): MapRequest | null {
    const room = this.maps()?.rooms.find(r => r.kind === 'library');
    return room ? { select: ['room:' + room.id], label: shelf ? `Library · shelf ${shelf}` : `Library · ${room.sub}` } : null;
  }


  /**
   * The Hot Games room (BGG.CON: Cumberland E–H on the Exhibition level), for the
   * "Show on map" buttons next to Hot Games notes. Uses the room marked kind "hot" in
   * this convention's map, so next year's map only needs that room drawn.
   */
  hotGamesRequest(): MapRequest | null {
    const room = this.maps()?.rooms.find(r => r.kind === 'hot');
    return room ? { select: ['room:' + room.id], label: `Hot Games tables · ${room.sub}` } : null;
  }

  /**
   * Where an event is: its room, or for exhibit-hall events the exhibitor's booth (or
   * the hall). Shared by the Events tab and the "Up next" card.
   */
  eventRequest(e: { roomName: string; spaceName: string; room: string }, label?: string): MapRequest | null {
    if (!this.maps()) return null;
    if (e.roomName === 'Marsalis') {
      const booth = this.boothFor(e.spaceName);
      if (booth) return this.boothRequest(booth, e.spaceName.replace(/-[A-Z]$/, ''));
      return this.hallRequest();
    }
    return this.roomRequest(e.roomName, label || e.room);
  }

  homegrownRequest(): MapRequest | null {
    // HOMEGROWN names BGG.CON 2026's (Dallas) rooms; another con's map may have none of them
    // (BGG.Spring 2027 at DFW): then there's nothing to show, and the buttons hide.
    const ids = new Set(this.maps()?.rooms.map(r => 'room:' + r.id) ?? []);
    const select = HOMEGROWN.filter(k => ids.has(k));
    return select.length ? { select, label: 'HomeGrown playtesting rooms' } : null;
  }

  /** The exhibit hall, zoomed into its booths. */
  hallRequest(): MapRequest | null {
    // The con's own exhibit-hall room, on whichever floor it is (Exhibition level in Dallas). None
    // yet (BGG.Spring 2027 before its hall map): no "show on map" rather than an empty floor.
    const hall = this.maps()?.rooms.find(r => r.kind === 'exhibit');
    return hall ? { floor: hall.floor, hall: true } : null;
  }
}
