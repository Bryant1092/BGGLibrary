import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { LocalSearchService, picOf } from './local-search.service';

// Sharper pictures for games whose Tabletop.Events picture isn't BGG's (2026-12-16): the search list
// maps Tabletop.Events' picture number to the one shown instead ("pics", build-shelf-index.mjs).
describe('LocalSearchService pictures', () => {
  const HOST = 'https://cf.geekdo-images.com/';
  // JinxO: the library shows pic8402537; BGG's main is pic9902268. Azul: same picture in both.
  const tteJinxo = HOST + 'abc__square100/img/x=/100x100/filters:strip_icc()/pic8402537.jpg';
  const tteAzul = HOST + 'def__square100/img/y=/100x100/filters:strip_icc()/pic6973671.jpg';
  const tteKept = HOST + 'ghi__square100/img/z=/100x100/filters:strip_icc()/pic111.jpg';
  let ls: LocalSearchService;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    ls = TestBed.inject(LocalSearchService);
    TestBed.inject(HttpTestingController).expectOne('shelves/search.json').flush({
      thumbHost: HOST,
      pics: { pic8402537: 'pic9902268' },
      games: [
        ['G1', 'JinxO (English edition)', 2, 8, 15, 15, '~j__small/img/a=/fit-in/200x150/filters:strip_icc()/pic9902268.png', 'NEW', 0, 0, 400495],
        ['G2', 'Azul', 2, 4, 30, 45, '~k__small/img/b=/fit-in/200x150/filters:strip_icc()/pic6973671.png', 'A', 0, 0, 230802],
        // On the keep list: the list still has Tabletop.Events' own picture, and no "pics" entry.
        ['G3', 'Kept game', 2, 4, 30, 45, '~ghi__square100/img/z=/100x100/filters:strip_icc()/pic111.jpg', 'K', 0, 0, 1],
      ],
    });
  });

  it('sharpens a live picture that is the same one', () => {
    expect(ls.sharperThumb(tteAzul)).toContain('__small/');
  });

  it('sharpens a live picture that the list swapped for BGG\'s', () => {
    expect(ls.sharperThumb(tteJinxo)).toContain('pic9902268');
  });

  it('keeps the library\'s own picture for games on the keep list', () => {
    expect(ls.sharperThumb(tteKept)).toBe(tteKept);
  });

  it('allows the full-size cover only for the same or an approved picture', () => {
    expect(ls.samePicture(tteAzul, HOST + 'o__original/img/c=/0x0/pic6973671.png')).toBeTrue();
    expect(ls.samePicture(tteJinxo, HOST + 'o__original/img/c=/0x0/pic9902268.png')).toBeTrue();
    expect(ls.samePicture(tteKept, HOST + 'o__original/img/c=/0x0/pic222.png')).toBeFalse();
    expect(ls.samePicture('', HOST + 'pic1.png')).toBeFalse();
  });
});

describe('picOf', () => {
  it('reads the picture number from the file name, not the random code (Pug Time)', () => {
    expect(picOf('https://cf.geekdo-images.com/x0tZ__square100/img/tMCpic1TPMzKWk=/0x0:231x231/100x100/filters:strip_icc()/pic7192030.jpg')).toBe('pic7192030');
    expect(picOf('')).toBeUndefined();
  });
});
