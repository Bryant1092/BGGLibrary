/**
 * Resolves once the first screen has what it needs (the saved game list, search.json).
 * The service worker waits for this before it starts the offline download
 * (app.config.ts), so on slow con Wi-Fi the two don't fight over the connection.
 * Stress test, Dec 2026: at 400 kbps the game list took over a minute on a first visit
 * while the search index, ratings and 59 map files downloaded at the same time.
 */
let resolveReady: () => void = () => undefined;
export const firstScreenReady = new Promise<void>(resolve => { resolveReady = resolve; });

export function markFirstScreenReady(): void {
  resolveReady();
}

/** Runs fn once the first screen is ready, or after maxMs at the latest (if the list never loads). */
export function afterFirstScreen(fn: () => void, maxMs: number): void {
  let done = false;
  const run = () => { if (!done) { done = true; fn(); } };
  firstScreenReady.then(run);
  setTimeout(run, maxMs);
}
