import { ApplicationConfig, provideZoneChangeDetection, isDevMode, provideAppInitializer } from '@angular/core';
import { syncConventions } from './service/convention-sync';
import { provideRouter } from '@angular/router';
import { REMOVE_STYLES_ON_COMPONENT_DESTROY } from '@angular/platform-browser';

import { routes } from './app.routes';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { tteResilience } from './service/network-health';
import { provideFirebaseApp, initializeApp, getApp } from '@angular/fire/app';
import { connectFirestoreEmulator, initializeFirestore, provideFirestore } from '@angular/fire/firestore';
// AngularFire doesn't re-export the cache settings helpers, so they come from
// the Firebase SDK directly (declared in package.json so this import doesn't
// rely on AngularFire's transitive copy).
import { persistentLocalCache, persistentMultipleTabManager } from 'firebase/firestore';
import { environment } from '../environments/environment';

/** Only the emulator build (environment.emulators.ts) has useEmulators; every other build: false. */
const USE_EMULATORS = 'useEmulators' in environment && environment.useEmulators === true;
import { connectAuthEmulator, initializeAuth, provideAuth } from '@angular/fire/auth';
// Same reason: the persistence settings come from the Firebase SDK directly.
import { browserLocalPersistence, browserSessionPersistence, indexedDBLocalPersistence } from 'firebase/auth';
import { delay, from, race, timer } from 'rxjs';
import { firstScreenReady } from './util/first-screen';
import { provideServiceWorker } from '@angular/service-worker';

export const appConfig: ApplicationConfig = {
  providers: [
    provideZoneChangeDetection({ eventCoalescing: true }),
    provideRouter(routes),
    /*
     * Offline caching of Tabletop.Events responses lives in ngsw-config.json
     * (JSON can't hold comments, so the reasoning is here):
     *
     * - dataGroup "tabletop-events-api" uses the `freshness` strategy: always try
     *   the network first, because checkout availability changes minute to minute
     *   at a convention. Only if the network fails, or takes longer than the
     *   timeout (8s: a normal search returns in 1-3s, so 8s means the convention
     *   hall Wi-Fi is effectively down), is the last cached copy of that exact
     *   request served. Cached availability may then be out of date; shelf
     *   locations, player counts, etc. stay accurate.
     * - maxAge 7d covers a full convention plus travel; maxSize 500 entries fits
     *   many searches plus one entry per game on the User page (~1-20 KB each).
     * - Game thumbnails (cf.geekdo-images.com) are deliberately NOT cached by the
     *   service worker. That host sends no CORS headers, so the SW could only
     *   store opaque responses, which browsers pad heavily against the storage
     *   quota (often ~7 MB each in Chrome). They already send
     *   `Cache-Control: max-age=157680000` (5 years), so the browser's normal
     *   HTTP cache keeps any thumbnail that has been seen before.
     */
    // bl-sw.js = Angular's ngsw-worker.js plus the number on the app icon (public/bl-sw.js).
    provideServiceWorker('bl-sw.js', {
      enabled: !isDevMode(),
      // Was registerWhenStable:30000. The app never counts as "stable" (live Firestore
      // listeners keep it busy), so the offline download didn't even start for 30 s, and
      // people who opened the app briefly at home never got search and maps saved.
      // Then 5 s. Stress test, Dec 2026: on bad con Wi-Fi the offline download (about 2 MB)
      // fought with the game list, which took over a minute. Now it starts once the list has
      // loaded (2 s later, after ratings.json has started), or after 60 s at most so a list that
      // never loads can't hold it back forever.
      registrationStrategy: () => race(from(firstScreenReady).pipe(delay(2000)), timer(60_000))
    }),
    // Keep component styles on the page after a component closes. A closing
    // sheet leaves a copy of itself sliding away (SheetComponent), and without
    // this the copy lost its styles mid-animation. The styles are small.
    { provide: REMOVE_STYLES_ON_COMPONENT_DESTROY, useValue: false },
    // Timeouts and spaced-out retries for Tabletop.Events on crowded con Wi-Fi (service/network-health.ts).
    provideHttpClient(withInterceptors([tteResilience])),
    // Finds the current/next BGG.CON or BGG.Spring on Tabletop.Events before the first screen
    // (instant when a copy is saved on the phone; see service/convention-sync.ts).
    provideAppInitializer(syncConventions),
    provideFirebaseApp(() => initializeApp(environment.firebase)),
    /*
     * initializeAuth instead of getAuth (speed audit 2026-12-16). getAuth also sets up Google's
     * pop-up sign-in helper, which loads ~130 KB from three Google servers (apis.google.com
     * scripts plus a hidden firebaseapp.com iframe) at every launch, even for guests. The helper
     * is now passed only when someone taps "Continue with Google" (UserService.signUserInWithGoogle).
     * Same saved-sign-in storage, in the same order, as getAuth uses, so nobody gets signed out.
     */
    provideAuth(() => {
      const auth = initializeAuth(getApp(), {
        persistence: [indexedDBLocalPersistence, browserLocalPersistence, browserSessionPersistence],
      });
      // Emulator build only (environment.emulators.ts): sign-in goes to this computer, not Google.
      if (USE_EMULATORS) connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
      return auth;
    }),
    /*
     * Persistent (IndexedDB) Firestore cache so saved lists still load with no
     * signal, and so they render instantly from cache on startup before the
     * server catches up. The multi-tab manager lets several open tabs/windows
     * share the cache; the single-tab default would throw in the second tab.
     * If IndexedDB is unavailable (e.g. some private-browsing modes), the SDK
     * logs a warning and falls back to the in-memory cache, so nothing breaks.
     *
     * Known trade-off: adding/removing a game uses a transaction
     * (FirestoreService.transactUpdate), and transactions need the server, so
     * those actions still fail offline and show their error message, rather
     * than being queued and possibly overwriting a friend's changes later.
     */
    provideFirestore(() => {
      const db = initializeFirestore(getApp(), {
        localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
      });
      // Emulator build only: the database is the local emulator, with the real firestore.rules.
      if (USE_EMULATORS) connectFirestoreEmulator(db, '127.0.0.1', 8080);
      return db;
    }),
    // Analytics is started lazily after the first render; see util/analytics.ts.
  ]
};
