import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { of } from 'rxjs';
import { FleaMarketService } from './flea-market.service';
import { FriendsService } from './friends.service';
import { ReactionsService } from './reactions.service';
import { LocalSearchService } from './local-search.service';
import { UserService } from './user.service';
import { Firestore } from '@angular/fire/firestore';

// The flea market's loading (2026-12-16): the game pop-up loads the list only in flea season.
describe('FleaMarketService', () => {
  let flea: FleaMarketService;
  let http: HttpTestingController;
  const index = { listId: '383945', title: 'BGG.CON Virtual Flea Market 2026', savedAt: '2026-11-01T00:00:00Z', listEditedAt: 0, total: 1, sellers: 1, detailChunks: 32 };
  const list = { listId: '383945', rows: [[11, 318084, '', 20, 'b', 'Very good', 0, 13, 'seller1', 5, 1790831421]], games: { 318084: ['Furnace', '', 7.4, 2.31, 2, 4, 30, 60] } };

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [
      provideHttpClient(), provideHttpClientTesting(),
      { provide: FriendsService, useValue: { myGames$: () => of([{ bgg_id: 318084 }]) } },
      { provide: ReactionsService, useValue: { buyList: signal([]) } },
      { provide: LocalSearchService, useValue: { bggIdOf: () => 0 } },
      // Signed out: picks live on the phone (localStorage), so Firestore isn't touched.
      { provide: UserService, useValue: { checkAuth: () => of(null) } },
      { provide: Firestore, useValue: {} },
    ] });
    flea = TestBed.inject(FleaMarketService);
    http = TestBed.inject(HttpTestingController);
  });

  it('in flea season, a game pop-up loads the list', () => {
    flea.loadIfInSeason(Date.UTC(2026, 10, 10));
    http.expectOne('flea/index.json').flush(index);
    expect(flea.exchange()?.room).toBe('Reunion EFGH');
    http.expectOne('flea/index.json').flush(index);
    http.expectOne('flea/list.json').flush(list);
    expect(flea.byBgg().get(318084)?.length).toBe(1);
    expect(flea.myBggIds().has(318084)).toBeTrue();
  });

  it('after the handover, it stays at the tiny index file', () => {
    flea.loadIfInSeason(Date.UTC(2026, 11, 17));
    http.expectOne('flea/index.json').flush(index);
    http.expectNone('flea/list.json');
    expect(flea.listings()).toBeNull();
  });

  it('a listing\'s details come from its chunk file, shared between listings', () => {
    let got: unknown = null;
    flea.details(43).subscribe(d => got = d);
    flea.details(75).subscribe(); // 75 % 32 = 11, the same file as 43
    http.expectOne('flea/d/11.json').flush({ 43: { d: 'Very good', c: [] } });
    expect(got).toEqual({ d: 'Very good', c: [] });
  });
});

// Saves and the envelope planner while signed out (on the phone), 2026-12-16.
describe('FleaMarketService picks (signed out)', () => {
  let flea: FleaMarketService;
  beforeEach(() => {
    try { localStorage.removeItem('bgglibrary.flea.mine.383945'); localStorage.setItem('bgglibrary.flea.saved', '[7]'); } catch { /* */ }
    TestBed.configureTestingModule({ providers: [
      provideHttpClient(), provideHttpClientTesting(),
      { provide: FriendsService, useValue: { myGames$: () => of([]) } },
      { provide: ReactionsService, useValue: { buyList: signal([]) } },
      { provide: LocalSearchService, useValue: { bggIdOf: () => 0 } },
      { provide: UserService, useValue: { checkAuth: () => of(null) } },
      { provide: Firestore, useValue: {} },
    ] });
    flea = TestBed.inject(FleaMarketService);
    flea.index.set({ listId: '383945', title: '', savedAt: '', listEditedAt: 0, total: 0, sellers: 0, detailChunks: 32 });
    TestBed.flushEffects();
  });
  afterEach(() => { try { localStorage.removeItem('bgglibrary.flea.mine.383945'); localStorage.removeItem('bgglibrary.flea.saved'); } catch { /* */ } });

  it('keeps saves made by the first version, and saves on the phone', () => {
    expect(flea.storage()).toBe('phone');
    expect(flea.saved().has(7)).toBeTrue();
    flea.toggleSaved(11);
    expect(JSON.parse(localStorage.getItem('bgglibrary.flea.mine.383945')!).items['11']).toEqual({ s: 1 });
  });

  it('buying, an agreed amount, picked up, a table; stopping goes back to just saved', () => {
    flea.setBuying(11, true);
    flea.setPay(11, 13);
    flea.setGot([11], true);
    flea.setTable('dlandrum', ' c4 ');
    expect(flea.mine().items['11']).toEqual({ s: 1, b: true, pay: 13, got: true });
    expect(flea.mine().tables['dlandrum']).toBe('C4');
    flea.setBuying(11, false);
    expect(flea.mine().items['11']).toEqual({ s: 1 });
    flea.toggleSaved(11);
    expect(flea.mine().items['11']).toBeUndefined();
  });
});
