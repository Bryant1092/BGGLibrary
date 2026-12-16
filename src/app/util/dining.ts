import { dallasTimeKey } from './library-time';

/** "05:00" / "13:00" / "24:00" -> "5 AM" / "1 PM" / "midnight". */
export function hourText(hhmm: string): string {
  const [h, m] = hhmm.split(':').map(Number);
  if (h === 24 || (h === 0 && m === 0)) return 'midnight';
  return `${h % 12 || 12}${m ? ':' + String(m).padStart(2, '0') : ''} ${h < 12 ? 'AM' : 'PM'}`;
}

/**
 * "Open · until 1 PM" / "Closed · opens 11 AM" from a place's daily hours ([open, close] pairs,
 * Dallas time, "24:00" = midnight). Shared by the venue map's place card and Events → Info's
 * Food & dining list (2026-12-16), so both always say the same thing.
 */
export function hoursStatus(hours: [string, string][] | undefined, now: number): { tag: 'Open' | 'Closed' | 'Hours'; text: string; live: boolean } {
  if (!hours?.length) return { tag: 'Hours', text: 'Not posted · ask the hotel', live: false };
  const t = dallasTimeKey(now);
  const open = hours.find(([a, b]) => a <= t && t < b);
  if (open) return { tag: 'Open', text: `until ${hourText(open[1])}`, live: true };
  const later = hours.find(([a]) => a > t);
  return { tag: 'Closed', text: later ? `opens ${hourText(later[0])}` : `opens ${hourText(hours[0][0])} tomorrow`, live: false };
}

/** "6–10 AM, 11 AM–2 PM" for a place's daily hours. */
export function hoursText(hours: [string, string][] | undefined): string {
  return (hours ?? []).map(([a, b]) => `${hourText(a)}–${hourText(b)}`).join(', ');
}
