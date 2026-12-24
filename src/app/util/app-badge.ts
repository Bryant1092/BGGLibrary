/**
 * The number on the app icon (Dec 24, 2026): new game alerts, the same as the Alerts tab badge.
 * Saved for the service worker (public/bl-sw.js), which adds one per game-alert push while the
 * app is closed. Works for Home Screen apps on iPhone and iPad (iOS/iPadOS 16.4+) once notifications
 * are allowed; elsewhere the browser has no setAppBadge and this does nothing.
 */
export function setAppIconCount(count: number): void {
  const nav = navigator as Navigator & { setAppBadge?: (n?: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
  if (typeof nav.setAppBadge !== 'function') return;
  const n = Math.max(0, Math.floor(count));
  (n ? nav.setAppBadge(n) : nav.clearAppBadge?.() ?? nav.setAppBadge(0)).catch(() => undefined);
  caches?.open('bl-badge').then(c => c.put('/__bl-badge', new Response(String(n)))).catch(() => undefined);
}
