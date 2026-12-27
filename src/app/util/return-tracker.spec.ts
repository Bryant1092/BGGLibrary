import { fakeAsync, tick } from '@angular/core/testing';
import { ReturnTracker } from './return-tracker';

describe('ReturnTracker', () => {
  it('ignores the first look, then marks flips and watched returns', fakeAsync(() => {
    const t = new ReturnTracker();
    t.update([['a', true], ['b', true], ['c', false]], id => id === 'a');
    expect(t.flipped().size).toBe(0);
    t.update([['a', false], ['b', false], ['c', true]], id => id === 'a');
    expect([...t.justBack()]).toEqual(['a']);            // watched and back
    expect([...t.flipped()].sort()).toEqual(['a', 'b', 'c']); // every out ↔ available change
    tick(400); expect(t.flipped().size).toBe(0);
    tick(800); expect(t.justBack().size).toBe(0);
  }));
  it('a game going out is a flip, not a return', fakeAsync(() => {
    const t = new ReturnTracker();
    t.update([['a', false]], () => true);
    t.update([['a', true]], () => true);
    expect(t.justBack().size).toBe(0);
    expect(t.flipped().has('a')).toBeTrue();
    tick(1200);
  }));
});
