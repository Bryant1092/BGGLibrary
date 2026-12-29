import { fakeAsync, tick } from '@angular/core/testing';
import { animateListChange, easeOut, fadeClear, vtName } from './view-transition';

describe('view-transition helpers', () => {
  it('vtName makes a safe name, or none', () => {
    expect(vtName('ab:12 x')).toBe('r-ab-12-x');
    expect(vtName('')).toBeNull();
    expect(vtName(undefined)).toBeNull();
  });
  it('easeOut fades the row first, then runs the action', fakeAsync(() => {
    const row = document.createElement('div');
    let done = false;
    easeOut(row, () => { done = true; });
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!reduce) { expect(row.classList.contains('bl-row-out')).toBeTrue(); expect(done).toBeFalse(); }
    tick(200); expect(done).toBeTrue();
    tick(50); expect(row.classList.contains('bl-row-out')).toBeFalse();
  }));
  it('easeOut runs the action once on a double tap', fakeAsync(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const row = document.createElement('div');
    let n = 0;
    easeOut(row, () => n++); easeOut(row, () => n++);
    tick(300); expect(n).toBe(1);
  }));
  it('easeOut without a row just runs the action', () => {
    let done = false; easeOut(null, () => { done = true; }); expect(done).toBeTrue();
  });
  it('fadeClear fades the words, then clears once (double tap safe)', fakeAsync(() => {
    const input = document.createElement('input'); input.value = 'catan';
    let calls = 0;
    fadeClear(input, () => { calls++; input.value = ''; });
    fadeClear(input, () => { calls++; });
    expect(input.classList).toContain('bl-clearing');
    expect(calls).toBe(0);
    tick(150);
    expect(calls).toBe(1);
    expect(input.classList).not.toContain('bl-clearing');
  }));
  it('fadeClear on an empty field clears at once', () => {
    const input = document.createElement('input');
    let done = false; fadeClear(input, () => { done = true; }); expect(done).toBeTrue();
  });
  it('animateListChange does not start a page transition while a pop-up is open or closing', async () => {
    const doc = document as Document & { startViewTransition?: unknown };
    if (!doc.startViewTransition) return;
    const spy = spyOn(doc as never, 'startViewTransition' as never).and.callThrough();
    for (const cls of ['bl-sheet-open', 'bl-sheet-closing']) {
      document.body.classList.add(cls);
      let ran = false;
      await animateListChange({ tick: () => undefined } as never, () => { ran = true; });
      expect(ran).toBeTrue();
      document.body.classList.remove(cls);
    }
    expect(spy).not.toHaveBeenCalled();
  });
});
