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

/*
 * Covers for offline use (Dec 27, 2026): the app's copies of BGG's small covers (thumbs/*, made at
 * deploy by scripts/mirror-thumbs.mjs). The app asks for them with ?ngsw-bypass, so Angular's worker
 * leaves them to this one: from the "bl-covers" cache when saved, else from the network, then saved.
 * Saved here (not in an Angular data group) because Angular rewrites its whole list of saved
 * entries after each one, too slow for "Save all covers" (9,000+). Same-origin, so each is stored
 * at its real size. The app (CoverCacheService) also saves and counts them in this cache.
 */
const COVERS_CACHE = 'bl-covers';
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  let url;
  try { url = new URL(req.url); } catch { return; }
  if (url.origin !== self.location.origin || !/\/thumbs\/pic\d+\.\w+$/.test(url.pathname)) return;
  event.respondWith((async () => {
    const key = url.origin + url.pathname;
    const cache = await caches.open(COVERS_CACHE).catch(() => null);
    const hit = cache && await cache.match(key).catch(() => undefined);
    if (hit) return hit;
    try {
      const res = await fetch(key);
      if (res.ok && cache) event.waitUntil(cache.put(key, res.clone()).catch(() => {}));
      return res;
    } catch {
      return new Response('', { status: 504, statusText: 'Offline' });
    }
  })());
});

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
