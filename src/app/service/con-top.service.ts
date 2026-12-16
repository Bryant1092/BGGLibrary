import { HttpClient } from '@angular/common/http';
import { computed, inject, Injectable, signal } from '@angular/core';
import { catchError, map, Observable, of, shareReplay } from 'rxjs';
import { CONVENTIONS } from '../config/conventions';
import { ConGame } from './con-checkouts.service';

/** A finished con in public/con-top/index.json (newest first). */
export interface SavedCon {
  conId: string;
  conName: string;
  countingSince?: string;
  totalCheckouts: number;
  top: { name: string; count: number } | null;
}

/** One saved con's final top 100 (public/con-top/<conId>.json). */
export interface SavedConTop extends SavedCon {
  games: ConGame[];
}

/**
 * "Top 100 by con" (designed Dec 14–15, 2026; built Dec 16): each finished con's final
 * "Most played this con" ranking, saved by scripts/save-con-top.mjs as files shipped with the app.
 * No database reads, works offline, free on the Spark plan. The live ranking during a con still
 * comes from ConCheckoutsService.
 */
@Injectable({ providedIn: 'root' })
export class ConTopService {
  private http = inject(HttpClient);
  private index = signal<SavedCon[] | null>(null);
  private files = new Map<string, Observable<SavedConTop | null>>();

  /** Saved cons, newest first (empty until loaded or when none). */
  readonly cons = computed(() => this.index() ?? []);
  /** The most recent finished con, for the row on the Library home. */
  readonly latest = computed(() => this.cons()[0] ?? null);

  constructor() {
    this.http.get<{ cons: SavedCon[] }>('con-top/index.json').pipe(catchError(() => of({ cons: [] })))
      .subscribe(f => this.index.set(f.cons || []));
  }

  /** One con's saved top 100 (null if the file can't be loaded, e.g. offline before ever opening it). */
  load(conId: string): Observable<SavedConTop | null> {
    let file = this.files.get(conId);
    if (!file) {
      file = this.http.get<SavedConTop>(`con-top/${conId}.json`).pipe(
        map(f => ({ ...f, top: f.games[0] ? { name: f.games[0].name, count: f.games[0].count } : null })),
        catchError(() => { this.files.delete(conId); return of(null); }),
        shareReplay(1));
      this.files.set(conId, file);
    }
    return file;
  }
}

/** "Nov 18–22, 2026" for a con, from config/conventions.ts (or the day counting started). */
export function conDatesText(conId: string, countingSince?: string): string {
  const con = CONVENTIONS.find(c => c.tteConventionId === conId);
  const fmt = (d: string, opts: Intl.DateTimeFormatOptions) => new Date(d + 'T12:00:00').toLocaleDateString('en-US', { timeZone: 'America/Chicago', ...opts });
  if (con?.days?.length) {
    const first = con.days[0].date, last = con.days[con.days.length - 1].date;
    return `${fmt(first, { month: 'short', day: 'numeric' })}–${fmt(last, { day: 'numeric' })}, ${fmt(last, { year: 'numeric' })}`;
  }
  return countingSince ? new Date(countingSince).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '';
}
