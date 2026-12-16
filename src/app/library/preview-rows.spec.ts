import { firstInTteOrder } from './library.component';
import { itemFromSaved } from '../util/saved-game';
import { SearchGame } from '../service/local-search.service';
import { playersText, shelfText } from '../util/game-format';

// Speed audit (2026-12-16): the Library's first page is drawn from the phone's saved list
// while Tabletop.Events answers (LibraryComponent.previewRows).

const saved: SearchGame = {
  id: 'G1', name: '¡Adiós Calavera!', minPlayers: 2, maxPlayers: 2, minMinutes: 30, maxMinutes: 30,
  thumb: 'https://cf.geekdo-images.com/x.png', shelf: 'A', added: 0, checkouts: 12, bggId: 400, key: ' adios calavera ',
};

describe('itemFromSaved', () => {
  it('builds a game record the rows can show (shelf, players, cover, BGG id)', () => {
    const item = itemFromSaved(saved);
    expect(item.id).toBe('G1');
    expect(item.bgg_id).toBe(400);
    expect(item.bgg_icon_uri).toBe(saved.thumb);
    expect(shelfText(item)).toBe('A');
    expect(playersText(item)).toBe('2');
  });
  it('never claims a status: the saved list has no Available / Out', () => {
    expect(itemFromSaved(saved).status_unknown).toBeTrue();
  });
});

describe('preview order (matches Tabletop.Events A–Z)', () => {
  // The same compare LibraryComponent.savedByTteOrder uses. Tabletop.Events puts names that
  // start with punctuation first; the saved list's own order ignores punctuation.
  const collator = new Intl.Collator('en', { sensitivity: 'base' });
  it('puts punctuation first, like Tabletop.Events', () => {
    const names = ['1 A.M. Jailbreak', '¡Adiós Calavera!', 'Azul', '-60° (English edition)', '...and then, we held hands.'];
    expect([...names].sort(collator.compare)).toEqual(
      ['-60° (English edition)', '¡Adiós Calavera!', '...and then, we held hands.', '1 A.M. Jailbreak', 'Azul']);
  });
  it('picks the same first page as sorting the whole list (firstInTteOrder)', () => {
    const names = ['Zoo', 'azul', '-60°', 'Catan', '¡Adiós!', '1 A.M.', 'Ark Nova', 'Écrit', 'abc', 'Bang', '"Normal" Human', '(May Cause)', 'Dune', 'carcassonne'];
    const games = names.map((name, i) => ({ ...saved, id: 'G' + i, name }));
    const full = [...games].sort((a, b) => collator.compare(a.name, b.name)).slice(0, 5).map(g => g.name);
    expect(firstInTteOrder(games, 5).map(g => g.name)).toEqual(full);
  });
});
