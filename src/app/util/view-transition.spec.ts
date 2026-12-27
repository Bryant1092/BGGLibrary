import { fakeAsync, tick } from '@angular/core/testing';
import { easeOut, vtName } from './view-transition';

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
});
