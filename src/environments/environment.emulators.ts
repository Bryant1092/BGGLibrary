/**
 * Firebase's local emulators (Auth + Firestore on this computer), for testing signed-in features
 * without touching any real users: lists, bells, likes, friends, also offline and during outages
 * (added 2026-12-16). Build with `--configuration production,emulators`, then start the emulators
 * with `firebase emulators:start --only auth,firestore` (ports in firebase.json).
 *
 * "demo-" project ids are Firebase's emulator-only ids: the SDK never contacts a real project for
 * them, so nothing here can reach bgg-library or bgg-library-test. The API key is a placeholder
 * the emulators accept. The real Firestore rules (firestore.rules) apply in the emulator too.
 */
export const environment = {
    production: true,
    useEmulators: true,
    firebase: {
        apiKey: "demo-key",
        authDomain: "demo-bgglibrary.firebaseapp.com",
        projectId: "demo-bgglibrary",
        storageBucket: "demo-bgglibrary.appspot.com",
        messagingSenderId: "0",
        appId: "1:0:web:0",
    }
};
