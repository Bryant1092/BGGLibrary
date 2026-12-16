import { TestBed } from '@angular/core/testing';
import { NetworkHealth } from './network-health';

// Offline audit (2026-12-16): statusesStale turns every status pill grey (html.bl-stale) and
// makes rows say "Status unknown" instead of "Checking…".
describe('NetworkHealth.statusesStale', () => {
  let health: NetworkHealth;
  beforeEach(() => { health = TestBed.inject(NetworkHealth); health.online.set(true); health.ok(); });

  it('is false online with answers getting through', () => {
    expect(health.statusesStale()).toBeFalse();
  });
  it('is true as soon as the phone is offline', () => {
    health.online.set(false);
    expect(health.statusesStale()).toBeTrue();
  });
  it('is true after two failed Tabletop.Events requests in a row, and clears on the next answer', () => {
    health.failed();
    expect(health.statusesStale()).toBeFalse();
    health.failed();
    expect(health.statusesStale()).toBeTrue();
    health.ok();
    expect(health.statusesStale()).toBeFalse();
  });
  it('greys statuses after an answer slow enough to be the saved copy, until a quick one', () => {
    health.slowAnswer();
    expect(health.statusesStale()).toBeTrue();
    health.ok();
    expect(health.statusesStale()).toBeFalse();
  });
  it('greys statuses while a request has waited too long (a hang), until a quick answer', () => {
    health.longWait();
    expect(health.statusesStale()).toBeTrue();
    health.ok();
    expect(health.statusesStale()).toBeFalse();
  });
});
