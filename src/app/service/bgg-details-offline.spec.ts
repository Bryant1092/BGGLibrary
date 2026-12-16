import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { BggDataService } from './bgg-data.service';

// Offline audit (2026-12-16): the "About" details of your list games and Hot Games are saved for
// offline use. Each details file holds the games whose BGG id has the same remainder by 32.
describe('BggDataService.saveDetailsForOffline', () => {
  let service: BggDataService;
  let fetched: string[];

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient()] });
    service = TestBed.inject(BggDataService);
    fetched = [];
    spyOn(window, 'fetch').and.callFake(async (url: RequestInfo | URL) => {
      fetched.push(String(url).replace(/.*bgg\/details\//, ''));
      return new Response('{}', { status: 200 });
    });
  });

  it('asks once per details file, only for files not already saved', async () => {
    // 1 and 33 share file 1; 2 is file 2; file 2 is already on the phone.
    spyOn(caches, 'match').and.callFake(async (req: RequestInfo | URL) =>
      String(req).endsWith('/2.json') ? new Response('{}') : undefined);
    const n = await service.saveDetailsForOffline([1, 33, 2, 0]);
    expect(fetched).toEqual(['1.json']);
    expect(n).toBe(1);
  });

  it('does nothing for games without a BGG id', async () => {
    spyOn(caches, 'match').and.resolveTo(undefined);
    expect(await service.saveDetailsForOffline([0, 0])).toBe(0);
    expect(fetched).toEqual([]);
  });
});
