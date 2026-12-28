import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { Subject } from 'rxjs';
import { ShelfService } from './shelf.service';
import { BggService } from './bgg.service';
import { NetworkHealth } from './network-health';

// Status check order (2026-12-28): rows on screen are checked before rows that scrolled past
// and before bulk requests, 4 at a time, so a fast scroll doesn't leave the screen "Checking…".

describe('ShelfService status order', () => {
  let shelf: ShelfService;
  /** Ids in the order their checks started; each answer is held until `answer(id)`. */
  let started: string[];
  let answers: Map<string, Subject<unknown>>;
  const answer = (id: string) => { const a = answers.get(id)!; a.next({ result: { id } }); a.complete(); };
  const tick = () => new Promise<void>(r => queueMicrotask(r));

  beforeEach(() => {
    started = [];
    answers = new Map();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(), provideHttpClientTesting(),
        { provide: BggService, useValue: { getBggGameInfo: (id: string) => { started.push(id); const a = new Subject(); answers.set(id, a); return a; } } },
      ],
    });
    shelf = TestBed.inject(ShelfService);
  });

  it('checks 4 at a time, a screenful top to bottom', async () => {
    ['a', 'b', 'c', 'd', 'e', 'f'].forEach(id => shelf.want(id));
    await tick();
    expect(started).toEqual(['a', 'b', 'c', 'd']);
    answer('a');
    expect(started).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  it('puts rows that just came on screen ahead of rows seen earlier', async () => {
    ['a', 'b', 'c', 'd', 'e', 'f'].forEach(id => shelf.want(id)); // a–d start, e and f wait
    await tick();
    ['x', 'y'].forEach(id => shelf.want(id)); // scrolled on: x and y are on screen now
    await tick();
    ['a', 'b', 'c', 'd'].forEach(answer);
    expect(started.slice(4)).toEqual(['x', 'y', 'e', 'f']);
  });

  it('checks rows on screen before a bulk request, and a bulk game that comes on screen moves up', async () => {
    shelf.wantAll(['1', '2', '3', '4', '5', '6', '7']); // 1–4 start
    shelf.want('7');
    await tick();
    shelf.want('x');
    await tick();
    ['1', '2', '3', '4'].forEach(answer);
    expect(started.slice(4)).toEqual(['x', '7', '5', '6']);
  });

  it('holds the line during a "too busy" pause and carries on when it ends', async () => {
    jasmine.clock().install();
    jasmine.clock().mockDate(new Date(1_000_000));
    try {
      TestBed.inject(NetworkHealth).busy(0); // 1-minute pause
      ['a', 'b'].forEach(id => shelf.want(id));
      await tick();
      expect(started).toEqual([]);
      jasmine.clock().tick(61_000);
      expect(started).toEqual(['a', 'b']);
    } finally {
      jasmine.clock().uninstall();
    }
  });

  it("doesn't ask again for a game checked in the last 2 minutes", async () => {
    shelf.want('a');
    await tick();
    answer('a');
    shelf.want('a');
    await tick();
    expect(started).toEqual(['a']);
    expect(shelf.live().get('a')?.id).toBe('a');
  });
});
