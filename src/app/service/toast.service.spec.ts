import { fakeAsync, tick } from '@angular/core/testing';
import { ToastService } from './toast.service';

const game = (name: string) => ({ text: `${name} is back`, game: { name, shelf: 'A' }, persist: true, actionLabel: 'View', action: () => undefined });

describe('ToastService', () => {
  let s: ToastService;
  beforeEach(() => { s = new ToastService(); });

  it('short messages time out', fakeAsync(() => {
    s.show({ text: 'Added' });
    tick(3999); expect(s.current()?.text).toBe('Added');
    tick(1); expect(s.closing()).toBeTrue();
    tick(160); expect(s.current()).toBeNull();
  }));

  it('game alerts stay until closed', fakeAsync(() => {
    s.show(game('Arcs'));
    tick(60_000); expect(s.current()?.game?.name).toBe('Arcs');
    s.dismiss(); expect(s.closing()).toBeTrue(); tick(160); expect(s.current()).toBeNull();
  }));

  it('a second game alert joins the first', fakeAsync(() => {
    s.show(game('Arcs')); s.show(game('Sky Team'));
    expect(s.current()?.games?.map(g => g.name)).toEqual(['Arcs', 'Sky Team']);
    expect(s.current()?.text).toContain('2 games are back');
    s.dismiss(); tick(1000); expect(s.current()).toBeNull();
  }));

  it('the same game twice stays one game', fakeAsync(() => {
    s.show(game('Arcs')); s.show(game('Arcs'));
    expect(s.current()?.games).toBeUndefined();
    expect(s.current()?.game?.name).toBe('Arcs');
  }));

  it('messages wait in line instead of replacing each other', fakeAsync(() => {
    s.show({ text: 'One' }); s.show({ text: 'Two' });
    expect(s.current()?.text).toBe('One');
    tick(4000); expect(s.closing()).toBeTrue();
    tick(160); expect(s.current()).toBeNull();
    tick(250); expect(s.current()?.text).toBe('Two');
  }));

  it('a confirmation goes in front of a game alert, which comes back after', fakeAsync(() => {
    s.show(game('Arcs')); s.show({ text: 'Added to list' });
    expect(s.current()?.text).toBe('Added to list');
    tick(4000 + 160 + 250);
    expect(s.current()?.game?.name).toBe('Arcs');
  }));

  it('a game alert behind a short message waits, then shows', fakeAsync(() => {
    s.show({ text: 'Added to list' }); s.show(game('Arcs'));
    expect(s.current()?.text).toBe('Added to list');
    tick(4000 + 160 + 250); expect(s.current()?.game?.name).toBe('Arcs');
  }));

  it('the countdown pauses while focused', fakeAsync(() => {
    s.show({ text: 'Added' });
    tick(1000); s.pause(); tick(20_000);
    expect(s.current()?.text).toBe('Added');
    s.resume(); tick(2999); expect(s.current()?.text).toBe('Added');
    tick(1 + 160); expect(s.current()).toBeNull();
  }));

  it('fades out before the next message, and a new message during the fade waits', fakeAsync(() => {
    s.show({ text: 'One' });
    s.dismiss(); s.show({ text: 'Two' });
    expect(s.current()?.text).toBe('One');
    tick(160 + 250); expect(s.current()?.text).toBe('Two');
  }));
});
