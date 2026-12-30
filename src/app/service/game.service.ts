import { inject, Injectable } from '@angular/core';
import { FirestoreService } from './firestore.service';
import { USERS_DB, UserService } from './user.service';
import { Game } from '../model/game.model';
import { limit, where } from '@angular/fire/firestore';
import { firstValueFrom, Observable } from 'rxjs';
import { GameList, PlayedGame } from '../model/gamelist.model';
import { UserGameListRef } from '../model/user-gamelist-ref.model';
import { ListOp, ListOutboxService } from './list-outbox.service';

export const DATALIST_DB = {
  DATA_LISTS: 'dataLists'
}

@Injectable({
  providedIn: 'root'
})
export class GameService {
  private firestore = inject(FirestoreService);
  private userService = inject(UserService);
  /**
   * Adds, removes and Played ticks go through the outbox (Dec 30, 2026): sent now, or kept on the
   * phone when offline and sent later (ListOutboxService). The send* methods are the real saves.
   */
  private outbox = inject(ListOutboxService);
  constructor() {
    this.outbox.setRunner((op: ListOp) =>
      op.kind === 'add' ? (op.games.length === 1 ? this.sendAdd(op.listId, op.games[0]) : this.sendAddMany(op.listId, op.games))
        : op.kind === 'remove' ? this.sendRemove(op.listId, op.ids)
          : this.sendPlayed(op.listId, op.id, op.played));
  }

  /**
   * Creates the list and the owner's reference to it in one atomic write.
   * Before, they were two separate writes: if the second failed (bad Wi-Fi),
   * the list existed but nobody could see it. The security rules also rely on
   * the two arriving together to tell a brand-new list from someone else's
   * existing list (see firestore.rules).
   */
  createGameList(listName: string, game?: Game): Promise<string> {
    const uid = this.userService.getCurrentUid();
    if (!uid) {
      return Promise.reject(new Error('Not signed in'));
    }
    return this.firestore.createWithRef(
      DATALIST_DB.DATA_LISTS,
      // owner + visible: friends can find the list ("Friends can see", on by default;
      // FriendsService). The owner can switch it off per list.
      { name: listName, gameList: game ? [game] : [], owner: uid, visible: true },
      id => [USERS_DB.USERS, uid, USERS_DB.GAME_LISTS, id],
      id => ({ id, name: listName, userId: uid, owner: uid }),
    );
  }

  /** Adds the game unless a game with the same id is already in the list. */
  addGameToList(listId: string, game: Game): Promise<string> {
    return this.outbox.save({ kind: 'add', listId, games: [game] });
  }
  private sendAdd(listId: string, game: Game): Promise<string> {
    return this.firestore.transactUpdate<GameList>(current => {
      const gameList = current?.gameList || [];
      if (gameList.some(g => g.id === game.id)) {
        return { gameList };
      }
      return { gameList: [...gameList, game] };
    }, DATALIST_DB.DATA_LISTS, listId);
  }

  /**
   * Removes several games in one save (My Lists' "Select" mode). One transaction, so a
   * friend adding to the same shared list at that moment doesn't lose their game.
   */
  removeGamesFromList(listId: string, ids: string[]): Promise<string> {
    return this.outbox.save({ kind: 'remove', listId, ids });
  }
  private sendRemove(listId: string, ids: string[]): Promise<string> {
    const drop = new Set(ids);
    return this.firestore.transactUpdate<GameList>(current => ({
      gameList: (current?.gameList || []).filter(g => !drop.has(g.id!)),
      playedHistory: keepPlayed(current, g => drop.has(g.id!)),
    }), DATALIST_DB.DATA_LISTS, listId);
  }

  /** Puts several games back (Undo after removing them); skips any already on the list. */
  addGamesToList(listId: string, games: Game[]): Promise<string> {
    return this.outbox.save({ kind: 'add', listId, games });
  }
  private sendAddMany(listId: string, games: Game[]): Promise<string> {
    return this.firestore.transactUpdate<GameList>(current => {
      const gameList = current?.gameList || [];
      const have = new Set(gameList.map(g => g.id));
      return { gameList: [...gameList, ...games.filter(g => !have.has(g.id))] };
    }, DATALIST_DB.DATA_LISTS, listId);
  }

  /** Removes every entry with the game's id, even if other stored fields (like the photo URL) changed. */
  removeGamefromList(listId: string, game: Game): Promise<string> {
    return this.outbox.save({ kind: 'remove', listId, ids: [game.id!] });
  }

  createUserGameList(gameListId: string, gameListName: string): Promise<string> {
    const uid = this.userService.getCurrentUid();
    if (!uid) {
      return Promise.reject(new Error('Not signed in'));
    }
    return this.createSpecifiedUserGameList({
      id: gameListId,
      name: gameListName,
    }, uid);
  }

  private createSpecifiedUserGameList(gameList: UserGameListRef, uid: string): Promise<string> {
    const data = {
      id: gameList.id,
      name: gameList.name,
      userId: uid,
      owner: gameList?.owner ? gameList.owner : uid
    }
    return this.firestore.createSubDocData(data, USERS_DB.USERS, uid, USERS_DB.GAME_LISTS, gameList.id);
  }

  fetchGameList(gameListId: string): Promise<GameList> {
    return firstValueFrom(this.firestore.getDocData<GameList>(DATALIST_DB.DATA_LISTS, gameListId));
  }

  /**
   * Live view of a list: emits again whenever anyone it's shared with adds,
   * removes or ticks a game, so friends' changes show up without refreshing.
   * Works offline from the Firestore cache.
   */
  watchGameList(gameListId: string): Observable<GameList | undefined> {
    return this.firestore.getDocData<GameList | undefined>(DATALIST_DB.DATA_LISTS, gameListId);
  }

  /** Sets a game's Played tick. A transaction, like add/remove, so two people ticking at once can't overwrite each other's changes. */
  setPlayed(listId: string, gameId: string, played: boolean): Promise<string> {
    return this.outbox.save({ kind: 'played', listId, id: gameId, played });
  }
  private sendPlayed(listId: string, gameId: string, played: boolean): Promise<string> {
    return this.firestore.transactUpdate<GameList>(current => {
      const gameList = (current?.gameList || []).map(g => g.id === gameId ? { ...g, played } : g);
      // History: ticking adds it, unticking removes it (a mis-tap shouldn't stay in history).
      const history = (current?.playedHistory || []).filter(h => h.id !== gameId);
      const game = gameList.find(g => g.id === gameId);
      if (played && game) history.push(historyEntry(game, Date.now()));
      return { gameList, playedHistory: history };
    }, DATALIST_DB.DATA_LISTS, listId);
  }

  fetchUsersWithGameList(gameListId: string): Promise<UserGameListRef[]> {
    return this.firestore.queryCollectionGroupData<UserGameListRef>(USERS_DB.GAME_LISTS, where('id', '==', gameListId));
  }

  /**
   * Lists without an owner field predate ownership tracking, so their
   * holders keep the old behavior and are treated as owners.
   */
  isListOwner(gameList: UserGameListRef | undefined): boolean {
    if (!gameList) {
      return false;
    }
    return !gameList.owner || gameList.owner === this.userService.getCurrentUid();
  }

  /**
   * Owner only: deletes the list and removes it from everyone it was shared with.
   *
   * Order matters: other people's copies first, then the list, then the owner's
   * own copy last. The security rules check "does the owner still hold this
   * list?" on every step; deleting everything at once (as before) could remove
   * the owner's copy first and get the remaining deletes refused, leaving
   * friends with a dead list.
   */
  deleteGameListAndReferences(gameListId: string): Promise<string> {
    const uid = this.userService.getCurrentUid();
    return this.fetchUsersWithGameList(gameListId).then(dataArray => {
      const others = dataArray.filter(ref => ref.userId !== uid);
      return Promise.all(others.map(ref =>
        this.firestore.deleteDocument(USERS_DB.USERS, ref.userId!, USERS_DB.GAME_LISTS, gameListId)
      ))
        .then(() => this.firestore.deleteDocument(DATALIST_DB.DATA_LISTS, gameListId))
        .then(id => uid
          ? this.firestore.deleteDocument(USERS_DB.USERS, uid, USERS_DB.GAME_LISTS, gameListId).then(() => id)
          : id);
    });
  }

  /** Removes a shared list from the current user's account only. The owner and others keep it. */
  leaveGameList(gameListId: string): Promise<string> {
    const uid = this.userService.getCurrentUid();
    if (!uid) {
      return Promise.reject(new Error('Not signed in'));
    }
    return this.firestore.deleteDocument(USERS_DB.USERS, uid, USERS_DB.GAME_LISTS, gameListId);
  }

  /**
   * limit(1): an email belongs to one account, and the security rules
   * (firestore.rules) only allow one-result lookups, so a signed-in user can't
   * pull the whole users collection (everyone's email) with an open query.
   */
  shareGameList(gameList: UserGameListRef, email: string): Promise<string> {
    return this.firestore.queryCollectionData<{ uid: string }>(USERS_DB.USERS, where('email', '==', email), limit(1)).then(users => {
      if (users.length === 0) {
        console.error(`No user found with email: ${email}`);
        return '';
      }
      return this.createSpecifiedUserGameList(gameList, users[0].uid);
    });
  }

  /** "Edit together" with a friend picked from your friends list (no email needed). */
  shareWithUser(gameList: UserGameListRef, uid: string): Promise<string> {
    return this.createSpecifiedUserGameList(gameList, uid);
  }

  renameGameList(gameList: UserGameListRef, newGameListName: string): Promise<string> {
    return this.firestore.updateDocData({
      name: newGameListName
    }, DATALIST_DB.DATA_LISTS, gameList.id).then(id => {
      this.fetchUsersWithGameList(id).then(dataArray => {
        dataArray.forEach(userGameList => {
          this.firestore.updateDocData({
            name: newGameListName
          }, USERS_DB.USERS, userGameList.userId!, USERS_DB.GAME_LISTS, id)
        });
      });
      return id;
    });
  }
}

/** Just what the Played section shows, so history stays small. */
function historyEntry(g: Game, playedAt: number): PlayedGame {
  const e: PlayedGame = { id: g.id, name: g.name || '', playedAt };
  if (g.photo) e.photo = g.photo;
  if (g.bgg_id) e.bgg_id = g.bgg_id;
  return e;
}

/**
 * History after removing games: played games being removed are kept (and added if they were
 * ticked before history existed, 2026-11-19), so removing a game never loses that you played it.
 */
function keepPlayed(current: GameList | undefined, removing: (g: Game) => boolean): PlayedGame[] {
  const history = [...(current?.playedHistory || [])];
  const have = new Set(history.map(h => h.id));
  for (const g of current?.gameList || []) {
    if (g.played && removing(g) && !have.has(g.id)) history.push(historyEntry(g, 0));
  }
  return history;
}
