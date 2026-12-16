import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { of, throwError, NEVER } from 'rxjs';
import { BggItem } from '../model/bgg.model';
import { BggService } from './bgg.service';
import { GameDetailsCache } from './game-details-cache';
import { GameLookup } from './game-lookup.service';
import { LocalSearchService, SearchGame } from './local-search.service';
import { NetworkHealth } from './network-health';

// Outage tests (2026-12-16): opening or adding a game never dead-ends while Tabletop.Events is
// down. Live record within 4 s, else the last seen details, else the saved search list.
describe('GameLookup', () => {
  const live = { id: 'G1', name: 'Azul', is_checked_out: 0 } as BggItem;
  const saved: SearchGame = { id: 'G1', name: 'Azul', minPlayers: 2, maxPlayers: 4, minMinutes: 30, maxMinutes: 45,
    thumb: '', shelf: 'A', added: 0, checkouts: 0, bggId: 230802, key: ' azul ' };
  let bgg: jasmine.SpyObj<BggService>;
  let seen: Map<string, BggItem>;

  beforeEach(() => {
    bgg = jasmine.createSpyObj('BggService', ['getBggGameInfo']);
    seen = new Map();
    // The real LocalSearchService (GameLookup watches its ready signal), with its list stubbed below.
    TestBed.configureTestingModule({ providers: [
      provideHttpClient(), provideHttpClientTesting(),
      { provide: BggService, useValue: bgg },
      { provide: GameDetailsCache, useValue: { items: () => seen } },
    ] });
    const ls = TestBed.inject(LocalSearchService);
    ls.ready.set(true);
    spyOn(ls, 'all').and.returnValue([saved]);
    TestBed.inject(NetworkHealth).ok();
    TestBed.inject(NetworkHealth).online.set(true);
  });

  it('uses the live record when Tabletop.Events answers', () => {
    bgg.getBggGameInfo.and.returnValue(of({ result: live }));
    let got: BggItem | null = null;
    TestBed.inject(GameLookup).get('G1').subscribe(x => (got = x));
    expect(got!).toBe(live);
  });

  it('falls back to the saved list ("Status unknown") when the request fails', fakeAsync(() => {
    bgg.getBggGameInfo.and.returnValue(throwError(() => new Error('503')));
    let got: BggItem | null = null;
    TestBed.inject(GameLookup).get('G1').subscribe(x => (got = x));
    // The saved list arrives through a signal, delivered after effects run.
    TestBed.flushEffects(); tick();
    expect(got!.name).toBe('Azul');
    expect(got!.status_unknown).toBeTrue();
    expect(got!.bgg_id).toBe(230802);
  }));

  it('stops waiting after 4 s and uses the last seen details, marked unknown', fakeAsync(() => {
    bgg.getBggGameInfo.and.returnValue(NEVER);
    seen.set('G1', { ...live, is_checked_out: 1 });
    let got: BggItem | null = null;
    TestBed.inject(GameLookup).get('G1').subscribe(x => (got = x));
    tick(4000);
    expect(got!.is_checked_out).toBe(1);
    expect(got!.status_unknown).toBeTrue();
  }));

  it("doesn't wait at all when statuses are already known to be stale", fakeAsync(() => {
    TestBed.inject(NetworkHealth).online.set(false);
    let got: BggItem | null = null;
    TestBed.inject(GameLookup).get('G1').subscribe(x => (got = x));
    TestBed.flushEffects(); tick();
    expect(bgg.getBggGameInfo).not.toHaveBeenCalled();
    expect(got!.name).toBe('Azul');
  }));
});
