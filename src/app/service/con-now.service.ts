import { computed, inject, Injectable, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { collection, collectionData, doc, docData, Firestore, query, where } from '@angular/fire/firestore';
import { catchError, map, Observable, of, switchMap } from 'rxjs';
import { ConGame } from './con-checkouts.service';
import { currentOrNextConvention, libraryOpenSince } from '../util/library-time';

/** One shelf group in "how much of the library is out" (Popular → Right now, the status line). */
export interface ShelfGroupOut {
  /** 'new' | 'cardNew' | 'card' | 'rest' (NEW, CARD RACK NEW, CARD RACK, everything else). */
  key: string;
  label: string;
  out: number;
  total: number;
}

/** A game in "Right now" or a saved hour: a ConGame whose count is checkouts that hour. */
export interface NowGame extends ConGame {
  /** Latest checkout in the hour (ms), to order ties. */
  last?: number;
}

/**
 * meta/conNow, written by the server watcher while the library is open (plan in README, Features
 * to build → Popular page). Public, read-only for the app.
 */
interface ConNowDoc {
  conId: string;
  conName: string;
  updatedAt?: { toMillis(): number };
  /** Games checked out most in the last 60 minutes, top 25. */
  games: NowGame[];
  checkoutsThisHour: number;
  /** Average checkouts per open hour this con so far: "Busy" / "Quiet" are measured against it. */
  typicalHour: number;
  /** Copies out by shelf group, refreshed every 5 minutes. */
  out?: { updatedAt?: { toMillis(): number }; groups: ShelfGroupOut[] };
}

/** One finished hour of a con (inside a ConDayDoc). */
export interface ConHourDoc {
  /** Start of the hour (ms). */
  hourStart: number;
  checkouts: number;
  games: NowGame[];
}

/**
 * conHours/{conId}_{YYYY-MM-DD}: one document per con day holding that day's finished hours
 * (Dec 24 audit, owner's OK: one read per day instead of one per hour when Hour ▾ opens).
 * Kept until 14 days after the con.
 */
interface ConDayDoc {
  conId: string;
  date: string;
  hours: ConHourDoc[];
}

/** Older than this, "Right now" isn't live (the library closed, or the server stopped). */
const STALE_MS = 15 * 60_000;

/**
 * Popular → Right now (Dec 24, 2026): the last hour's most checked-out games, the library's
 * Busy / Normal / Quiet status and how much of each shelf group is out, plus the con's saved
 * hours. Only shown while a con's library is open and the server is updating it; between cons
 * the Popular page is Top 100 alone. One live connection (a read only when the server updates,
 * about once a minute); saved hours are read only when the Hour ▾ list is opened.
 */
@Injectable({ providedIn: 'root' })
export class ConNowService {
  private firestore = inject(Firestore);

  private data = toSignal(
    (docData(doc(this.firestore, 'meta', 'conNow')) as Observable<ConNowDoc | undefined>).pipe(catchError(() => of(undefined))),
    { initialValue: undefined },
  );
  /** For tests: sample data instead of Firestore. */
  readonly sample = signal<ConNowDoc | null>(null);
  private doc = computed(() => this.sample() ?? this.data());
  /** Ticks every minute so "live" turns off when updates stop. */
  private clock = signal(Date.now());

  constructor() {
    setInterval(() => this.clock.set(Date.now()), 60_000);
  }

  readonly updatedAt = computed(() => this.doc()?.updatedAt?.toMillis?.() ?? null);
  /** This con's data, the library open now, updated in the last 15 minutes. */
  readonly live = computed(() => {
    const d = this.doc(), at = this.updatedAt(), now = this.clock();
    const con = currentOrNextConvention(now);
    return !!d && !!at && now - at < STALE_MS && (!con?.tteConventionId || d.conId === con.tteConventionId)
      && libraryOpenSince(now) !== null;
  });
  readonly conId = computed(() => this.doc()?.conId ?? null);
  readonly games = computed<NowGame[]>(() => this.live() ? sortNow(this.doc()!.games ?? []) : []);
  readonly checkoutsThisHour = computed(() => this.live() ? this.doc()!.checkoutsThisHour ?? 0 : 0);

  /** "Busy" at 1.3× a typical hour or more, "Quiet" at 0.7× or less (words, not just color). */
  readonly busyLevel = computed<'Busy' | 'Normal' | 'Quiet' | null>(() => {
    if (!this.live()) return null;
    const { checkoutsThisHour: now, typicalHour: typical } = this.doc()!;
    if (!typical) return 'Normal';
    return now >= typical * 1.3 ? 'Busy' : now <= typical * 0.7 ? 'Quiet' : 'Normal';
  });

  /** Shelf groups, most picked-over first. */
  readonly groups = computed<ShelfGroupOut[]>(() => {
    const g = this.live() ? this.doc()!.out?.groups ?? [] : [];
    return [...g].filter(x => x.total > 0).sort((a, b) => b.out / b.total - a.out / a.total);
  });
  readonly outUpdatedAt = computed(() => this.doc()?.out?.updatedAt?.toMillis?.() ?? null);
  /** Whole library, all groups together: { out, total, pct }. */
  readonly overall = computed(() => {
    const g = this.groups();
    const out = g.reduce((n, x) => n + x.out, 0), total = g.reduce((n, x) => n + x.total, 0);
    return total ? { out, total, pct: Math.round(100 * out / total) } : null;
  });

  /** Saved hours, newest first, loaded when first asked for (Hour ▾). */
  private hoursWanted = signal(false);
  readonly sampleHours = signal<ConHourDoc[] | null>(null);
  // Subscribes only once Hour ▾ is opened, so the saved hours cost no reads until someone looks.
  private hoursData = toSignal(
    toObservable(this.hoursWanted).pipe(switchMap(wanted => !wanted ? of([] as ConHourDoc[]) :
      (collectionData(query(collection(this.firestore, 'conHours'), where('conId', '==', this.conId() ?? '-'))) as Observable<ConDayDoc[]>)
        .pipe(map(days => days.flatMap(d => d.hours ?? [])), catchError(() => of([] as ConHourDoc[]))))),
    { initialValue: [] as ConHourDoc[] },
  );
  readonly hours = computed<ConHourDoc[]>(() => {
    if (!this.hoursWanted()) return [];
    const list = this.sampleHours() ?? this.hoursData();
    return [...list].sort((a, b) => b.hourStart - a.hourStart).map(h => ({ ...h, games: sortNow(h.games ?? []) }));
  });
  loadHours(): void { this.hoursWanted.set(true); }
}

/** Most checkouts first; ties: the most recent checkout first. */
function sortNow(games: NowGame[]): NowGame[] {
  return [...games].sort((a, b) => b.count - a.count || (b.last ?? 0) - (a.last ?? 0));
}

/** "Fri 2–3 PM" for a saved hour (Dallas time). */
export function hourLabel(startMs: number): string {
  const day = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: 'America/Chicago' }).format(startMs);
  const h = (ms: number) => new Intl.DateTimeFormat('en-US', { hour: 'numeric', timeZone: 'America/Chicago' }).format(ms);
  const [a, ap] = h(startMs).split(' '), [b, bp] = h(startMs + 3_600_000).split(' ');
  return ap === bp ? `${day} ${a}–${b} ${bp}` : `${day} ${a} ${ap}–${b} ${bp}`;
}
