/*
 * The app's service worker (Dec 24, 2026): Angular's (offline caching, push, notification taps)
 * plus the number on the app icon. iOS/iPadOS 16.4+ Home Screen apps show it once notifications
 * are allowed; Android shows its own dot for unread notifications.
 *
 * The number = new game alerts since the Alerts tab was last opened, the same as the Alerts tab
 * badge. While the app is open it sets the number itself (util/app-badge.ts) and saves it here
 * (cache "bl-badge"); while it's closed, each game-alert push adds one. Event reminders and prize
 * news don't count, as on the tab.
 */
importScripts('./ngsw-worker.js');

const BADGE_CACHE = 'bl-badge';
const BADGE_KEY = '/__bl-badge';

self.addEventListener('push', (event) => {
  if (!self.navigator.setAppBadge) return;
  let url = '';
  try { url = event.data?.json()?.notification?.data?.onActionClick?.default?.url || ''; } catch { return; }
  if (!url.includes('alerts?game=')) return;
  event.waitUntil((async () => {
    const cache = await caches.open(BADGE_CACHE);
    const saved = await cache.match(BADGE_KEY);
    const next = (saved ? parseInt(await saved.text(), 10) || 0 : 0) + 1;
    await cache.put(BADGE_KEY, new Response(String(next)));
    await self.navigator.setAppBadge(next);
  })().catch(() => {}));
});
