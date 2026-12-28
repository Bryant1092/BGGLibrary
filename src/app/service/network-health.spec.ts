import { TestBed } from '@angular/core/testing';
import { HttpClient, HttpErrorResponse, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { NetworkHealth, tteResilience } from './network-health';
import { DeskActivity } from './desk-activity.service';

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

// "Too busy" pause (2026-12-28): after a 429 / 503 the phone sends Tabletop.Events nothing for a
// while, instead of each request retrying on its own while the others keep going.
describe('NetworkHealth.busy', () => {
  let health: NetworkHealth;
  const t0 = 1_000_000;
  beforeEach(() => { health = TestBed.inject(NetworkHealth); health.online.set(true); health.ok(); });

  it('pauses for a minute and greys statuses meanwhile', () => {
    health.busy(0, t0);
    expect(health.paused(t0 + 59_000)).toBeTrue();
    expect(health.paused(t0 + 61_000)).toBeFalse();
    expect(health.statusesStale()).toBeTrue();
  });
  it("uses a longer Retry-After, but never more than 10 minutes", () => {
    health.busy(3 * 60_000, t0);
    expect(health.busyUntil()).toBe(t0 + 3 * 60_000);
    const h2 = new NetworkHealth();
    h2.busy(60 * 60_000, t0);
    expect(h2.busyUntil()).toBe(t0 + 10 * 60_000);
  });
  it('doubles the pause when it is still busy soon after one ends', () => {
    health.busy(0, t0);                    // 1 min
    health.busy(0, t0 + 2 * 60_000);       // 1 min after it ended: 2 min
    expect(health.busyUntil()).toBe(t0 + 4 * 60_000);
    health.busy(0, t0 + 20 * 60_000);      // long after: back to 1 min
    expect(health.busyUntil()).toBe(t0 + 21 * 60_000);
  });
});

describe('tteResilience "too busy" pause', () => {
  const URL = 'https://tabletop.events/api/librarygame/X';
  let http: HttpClient;
  let backend: HttpTestingController;
  let health: NetworkHealth;
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [
      provideHttpClient(withInterceptors([tteResilience])), provideHttpClientTesting(),
      // The real one reads Firestore; only its note() is used here.
      { provide: DeskActivity, useValue: { note: () => undefined } },
    ] });
    http = TestBed.inject(HttpClient);
    backend = TestBed.inject(HttpTestingController);
    health = TestBed.inject(NetworkHealth);
    health.online.set(true);
    health.ok();
  });

  it("doesn't retry a 429, pauses, and holds back the next request without sending it", () => {
    let firstFailed = false, secondStatus = 0;
    http.get(URL).subscribe({ error: () => firstFailed = true });
    backend.expectOne(URL).flush('busy', { status: 429, statusText: 'Too Many Requests' });
    expect(firstFailed).toBeTrue();
    expect(health.paused()).toBeTrue();
    http.get(URL).subscribe({ error: (e: HttpErrorResponse) => secondStatus = e.status });
    backend.expectNone(URL);
    expect(secondStatus).toBe(429);
    expect(health.struggling()).toBeFalse(); // a pause isn't bad Wi-Fi
  });
  it('honours Retry-After in seconds', () => {
    http.get(URL).subscribe({ error: () => undefined });
    backend.expectOne(URL).flush('busy', { status: 503, statusText: 'Service Unavailable', headers: { 'Retry-After': '300' } });
    expect(health.busyUntil() - Date.now()).toBeGreaterThan(290_000);
  });
});
