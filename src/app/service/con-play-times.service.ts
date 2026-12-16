import { computed, inject, Injectable } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { doc, docData, Firestore } from '@angular/fire/firestore';
import { catchError, Observable, of } from 'rxjs';
import { conventionStarted, currentOrNextConvention } from '../util/library-time';

export interface PlayTimesDoc {
  conId: string;
  conName: string;
  /**
   * "bgg:<id>" or "name:<lowercase name>" -> [avg minutes out, plays, avg minutes on shelf, times],
   * plus time bands "0.3.5.2" for out and shelf from 2027 on (functions/play-bands.js).
   */
  games: Record<string, [number, number, number, number, string?, string?]>;
  updatedAt?: { toMillis(): number };
}

/**
 * This con's real time out / time on the shelf per game (asked for 2026-11-18): the server
 * records each checkout and check-in (functions/index.js, trackPlayTimes) into one public
 * document, meta/conPlayTimes, every 10 minutes.
 *
 * Since 2026-12-16 the pop-up doesn't show these alone: PlayHistoryService adds them to past
 * cons of the same season (public/con-times), so a game's numbers don't start from zero each con.
 *
 * Copies of a game count together (same grouping as "Most played this con"). Like that list,
 * the numbers stay up after the con until the next con's library opens.
 * Cost: one live connection, one read each time the server saves (at most every 10 minutes).
 */
@Injectable({ providedIn: 'root' })
export class ConPlayTimesService {
  private firestore = inject(Firestore);

  private data = toSignal(
    (docData(doc(this.firestore, 'meta', 'conPlayTimes')) as Observable<PlayTimesDoc | undefined>)
      .pipe(catchError(() => of(undefined))),
    { initialValue: undefined },
  );

  /** The whole document for the con happening now (or the last one, until the next one opens). */
  readonly current = computed(() => {
    const d = this.data();
    if (!d?.games) return null;
    const con = currentOrNextConvention();
    const ok = !con?.tteConventionId || d.conId === con.tteConventionId || !conventionStarted(con);
    return ok ? d : null;
  });
}
