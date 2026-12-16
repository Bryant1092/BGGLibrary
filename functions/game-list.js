// Game names and copies from the app's own saved list (2026-12-16).
//
// The bell checker needs each belled game's name (to count any copy of it, copies.js) and, when
// the check-in list can't be trusted, the other copies' ids. It used to learn both from
// Tabletop.Events: one request per bell, plus a name search per game, their slowest kind of
// request (11-60 s at con time). The app already publishes every game's id and name in
// shelves/search.json on GitHub Pages (scripts/build-shelf-index.mjs), so the server reads that
// instead: one download an hour from GitHub, nothing from Tabletop.Events.
//
// Pure parts (indexSearchList) are tested with `node --test functions/test`.
const { copyKey } = require('./copies');

const REFRESH_MS = 60 * 60 * 1000;

/** search.json -> { keyOf: Map id -> copies key, idsOf: Map copies key -> ids }. */
function indexSearchList(json) {
  const keyOf = new Map(), idsOf = new Map();
  for (const row of json?.games || []) {
    const [id, name] = row;
    const key = copyKey(name);
    if (!id || !key) continue;
    keyOf.set(id, key);
    idsOf.set(key, [...(idsOf.get(key) || []), id]);
  }
  return { keyOf, idsOf };
}

/**
 * The list, refreshed at most once an hour. If a download fails the last good copy is kept; with
 * none at all, bells still work on their own copy (only "any copy" needs names).
 */
function createGameList({ url, fetchJson, now = Date.now }) {
  let index = { keyOf: new Map(), idsOf: new Map() };
  let loadedAt = null;
  return {
    async refresh() {
      if (loadedAt !== null && now() - loadedAt < REFRESH_MS) return;
      try {
        const json = await fetchJson(url);
        if (json?.games?.length) { index = indexSearchList(json); loadedAt = now(); }
      } catch { /* keep the last copy; try again next run */ }
    },
    keyOf: id => index.keyOf.get(id) || '',
    idsOf: key => (key && index.idsOf.get(key)) || [],
    size: () => index.keyOf.size,
  };
}

module.exports = { indexSearchList, createGameList };
