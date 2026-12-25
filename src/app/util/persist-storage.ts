/**
 * Asks the browser to keep this app's storage (sign-in, saved data) instead of clearing it when the
 * phone is short on space (Dec 25, 2026; logged-out-after-update check in README). WebKit grants it
 * by its own rules, e.g. for Home Screen apps; Chrome grants it quietly for installed or often-used
 * apps. No prompt in either.
 *
 * Not on Firefox: there it shows a permission pop-up, which would appear out of nowhere at launch.
 * Asked once per launch; does nothing if already granted or unsupported. Never throws.
 */
export async function keepStorage(): Promise<boolean> {
  try {
    const storage = navigator.storage;
    if (!storage?.persist || !storage.persisted) return false;
    if (/Firefox\//.test(navigator.userAgent)) return false;
    if (await storage.persisted()) return true;
    return await storage.persist();
  } catch {
    return false;
  }
}
