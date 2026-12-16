import { TestBed } from '@angular/core/testing';
import { GameSheetHistory } from './game-sheet-history';

// Back in the game pop-up (owner's request, 2026-12-16).
describe('GameSheetHistory', () => {
  let h: GameSheetHistory;
  const entry = (n: number) => ({ id: 'G' + n, name: 'Game ' + n, scrollTop: n * 100 });
  beforeEach(() => { h = TestBed.inject(GameSheetHistory); h.clear(); });

  it('goes back through games in reverse order, with their scroll positions', () => {
    h.forward(entry(1)); h.shown();
    h.forward(entry(2)); h.shown();
    expect(h.previous()?.name).toBe('Game 2');
    expect(h.back()?.id).toBe('G2');
    expect(h.shown()).toBe(200);
    expect(h.back()?.id).toBe('G1');
    expect(h.shown()).toBe(100);
    expect(h.previous()).toBeNull();
  });

  it('keeps only the last 10 games', () => {
    for (let i = 1; i <= 12; i++) { h.forward(entry(i)); h.shown(); }
    let count = 0;
    while (h.back()) { h.shown(); count++; }
    expect(count).toBe(10);
  });

  it('starts over when a game is opened from outside the pop-up', () => {
    h.forward(entry(1)); h.shown();
    expect(h.previous()).not.toBeNull();
    h.shown(); // e.g. a list row or a notification, not a related game or Back
    expect(h.previous()).toBeNull();
  });

  it('is cleared when the pop-up closes', () => {
    h.forward(entry(1));
    h.clear();
    expect(h.previous()).toBeNull();
  });
});
