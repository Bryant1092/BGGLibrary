import { fakeAsync, flushMicrotasks, tick } from '@angular/core/testing';
import { needsServer } from './firestore.service';

// Signed-in outage tests (2026-12-16): offline or with Firebase unreachable, a Firestore
// transaction never failed, so adding a game showed no message at all.
describe('needsServer', () => {
  afterEach(() => { Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => true }); });

  it('fails at once when the phone is offline, without starting the work', async () => {
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false });
    const work = jasmine.createSpy('work').and.resolveTo('done');
    await expectAsync(needsServer(work)).toBeRejectedWith(jasmine.objectContaining({ code: 'unavailable' }));
    expect(work).not.toHaveBeenCalled();
  });

  it('gives up after 10 s when the server never answers', fakeAsync(() => {
    let error: { code?: string } | undefined;
    needsServer(() => new Promise<string>(() => { /* never settles */ })).catch(e => (error = e));
    tick(9_999); flushMicrotasks();
    expect(error).toBeUndefined();
    tick(1); flushMicrotasks();
    expect(error?.code).toBe('deadline-exceeded');
  }));

  it('passes the answer through when the server answers', async () => {
    expect(await needsServer(() => Promise.resolve('saved'))).toBe('saved');
  });
});
