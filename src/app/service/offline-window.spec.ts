import { inOfflineSaveWindow } from './events.service';
import { Convention } from '../config/conventions';

// Offline audit (2026-12-16): the schedule, exhibitors and game details are saved for offline use
// from two weeks before a convention (until it ends; currentOrNextConvention skips ended ones).
describe('inOfflineSaveWindow', () => {
  const con = (first: string) => ({ name: 'Test con', days: [{ date: first, open: '08:00', close: '24:00' }] }) as unknown as Convention;
  const now = Date.parse('2026-12-16T12:00:00-06:00');

  it('is on within two weeks of the first day', () => {
    expect(inOfflineSaveWindow(con('2026-12-25'), now)).toBeTrue();
  });
  it('is on during the con', () => {
    expect(inOfflineSaveWindow(con('2026-12-14'), now)).toBeTrue();
  });
  it('is off further out, and with no convention', () => {
    expect(inOfflineSaveWindow(con('2027-05-27'), now)).toBeFalse();
    expect(inOfflineSaveWindow(undefined, now)).toBeFalse();
  });
});
