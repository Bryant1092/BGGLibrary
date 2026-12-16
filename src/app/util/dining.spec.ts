import { hourText, hoursStatus, hoursText } from './dining';

// Added in the Dec 15, 2026 audit: the venue map's place card and Events → Info's Food & dining
// list both use these, so a mistake here would show wrong open/closed times in two places.

/** A moment on Dec 15, 2026 at hh:mm Dallas time (CST = UTC−6). */
const dallas = (hh: number, mm = 0) => Date.UTC(2026, 11, 15, hh + 6, mm);
const HOURS: [string, string][] = [['06:00', '10:00'], ['11:00', '14:00']];

describe('hourText', () => {
  it('reads hours the way people say them', () => {
    expect(hourText('05:00')).toBe('5 AM');
    expect(hourText('12:00')).toBe('12 PM');
    expect(hourText('13:30')).toBe('1:30 PM');
  });
  it('says midnight for both 24:00 and 00:00', () => {
    expect(hourText('24:00')).toBe('midnight');
    expect(hourText('00:00')).toBe('midnight');
  });
});

describe('hoursStatus', () => {
  it('is open until the end of the current window', () => {
    expect(hoursStatus(HOURS, dallas(8))).toEqual({ tag: 'Open', text: 'until 10 AM', live: true });
  });
  it('closes exactly at closing time and names the next opening', () => {
    expect(hoursStatus(HOURS, dallas(10))).toEqual({ tag: 'Closed', text: 'opens 11 AM', live: false });
  });
  it('points to tomorrow after the last window', () => {
    expect(hoursStatus(HOURS, dallas(15)).text).toBe('opens 6 AM tomorrow');
  });
  it('says hours are not posted when there are none', () => {
    expect(hoursStatus(undefined, dallas(8)).tag).toBe('Hours');
    expect(hoursStatus([], dallas(8)).text).toBe('Not posted · ask the hotel');
  });
  it('treats 24:00 as open until midnight', () => {
    expect(hoursStatus([['18:00', '24:00']], dallas(23, 30)).text).toBe('until midnight');
  });
});

describe('hoursText', () => {
  it('lists every window', () => {
    expect(hoursText(HOURS)).toBe('6 AM–10 AM, 11 AM–2 PM');
  });
  it('is empty with no hours', () => {
    expect(hoursText(undefined)).toBe('');
  });
});
