import { Convention } from '../config/conventions';
import { hasUpcoming } from './convention-sync';

const con = (last: string): Convention => ({
  name: 'Test con',
  hasHotGames: false,
  days: [{ date: '2027-05-27', open: '09:00', close: '24:00' }, { date: last, open: '08:00', close: '13:00' }],
} as Convention);

describe('hasUpcoming', () => {
  const now = Date.parse('2027-05-31T12:00:00-05:00');

  it('is true while a convention has not ended (last day counts)', () => {
    expect(hasUpcoming([con('2027-05-31')], now)).toBeTrue();
    expect(hasUpcoming([con('2027-11-22')], now)).toBeTrue();
  });

  it('is false once every convention has ended', () => {
    expect(hasUpcoming([con('2027-05-30')], now)).toBeFalse();
    expect(hasUpcoming([], now)).toBeFalse();
  });
});
