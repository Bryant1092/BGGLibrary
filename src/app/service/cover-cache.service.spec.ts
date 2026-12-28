import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { CoverCacheService, coversCacheFor } from './cover-cache.service';

describe('CoverCacheService.local', () => {
  let svc: CoverCacheService;
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    svc = TestBed.inject(CoverCacheService);
  });

  it('uses no copies until the site says it has them', () => {
    expect(svc.local('https://cf.geekdo-images.com/abc__small/img/x=/fit-in/200x150/pic123.png')).toBeNull();
  });
  it("maps BGG's small cover to the app's copy, by picture number", () => {
    svc.info.set({ count: 1, bytes: 1 });
    const local = svc.local('https://cf.geekdo-images.com/abc__small/img/x=/fit-in/200x150/filters:strip_icc()/pic123.PNG');
    expect(local).toContain('/thumbs/pic123.png?ngsw-bypass=1');
  });
  it('leaves other pictures alone (originals, Tabletop.Events links, none)', () => {
    svc.info.set({ count: 1, bytes: 1 });
    expect(svc.local('https://cf.geekdo-images.com/abc__original/img/x=/0x0/pic123.jpg')).toBeNull();
    expect(svc.local('https://tabletop.events/some/pic55.jpg')).toBeNull();
    expect(svc.local(null)).toBeNull();
  });

  it('splits covers into 64 caches by picture number, the same way as the service worker', () => {
    expect(coversCacheFor('https://x/thumbs/pic123.png')).toBe('bl-covers-59');
    expect(coversCacheFor('https://x/thumbs/pic64.jpg?ngsw-bypass=1')).toBe('bl-covers-0');
  });
});
