import { inject, Injectable } from '@angular/core';
import { collection, collectionData, collectionGroup, deleteDoc, doc, docData, DocumentData, Firestore, getDoc, query, QueryConstraint, QueryFieldFilterConstraint, runTransaction, setDoc, updateDoc, writeBatch } from '@angular/fire/firestore';
import { debounceTime, Observable, firstValueFrom } from 'rxjs';

@Injectable({
  providedIn: 'root'
})
// Typed with Firestore's DocumentData instead of `any` (audit 2026-12-15). Callers can still ask
// for their own type: getDocData<MyType>(...). Writes take `object` because interfaces aren't
// assignable to DocumentData's index signature.
export class FirestoreService {
  private firestore = inject(Firestore);

  getDocData<T = DocumentData>(...pathSegments: string[]): Observable<T> {
    return docData(doc(this.firestore, pathSegments.shift()!, ...pathSegments)) as Observable<T>;
  }

  getCollectionData<T = DocumentData>(...pathSegments: string[]): Observable<T[]> {
    return collectionData(collection(this.firestore, pathSegments.shift()!, ...pathSegments)) as Observable<T[]>;
  }

  setDocData(data: object, ...pathSegments: string[]): Promise<string> {
    let ref;
    if (pathSegments.length === 1) {
      ref = doc(collection(this.firestore, pathSegments[0]));
    } else {
      ref = doc(this.firestore, pathSegments.shift()!, ...pathSegments);
    }
    return setDoc(ref, data as DocumentData).then(() => {
      return ref.id;
    });
  }

  updateDocData(data: object, ...pathSegments: string[]): Promise<string> {
    const ref = doc(this.firestore, pathSegments.shift()!, ...pathSegments);
    return updateDoc(ref, data as DocumentData).then(() => {
      return ref.id;
    });
  }

  /**
   * Reads a document and writes back changes computed from its current data,
   * atomically. Use this instead of arrayUnion/arrayRemove when array items are
   * objects, because those only match when every field is identical.
   */
  transactUpdate<T>(computeUpdate: (current: T) => Partial<T>, ...pathSegments: string[]): Promise<string> {
    const ref = doc(this.firestore, pathSegments.shift()!, ...pathSegments);
    return needsServer(() => runTransaction(this.firestore, async transaction => {
      const snapshot = await transaction.get(ref);
      if (!snapshot.exists()) {
        throw new Error(`Document not found: ${ref.path}`);
      }
      transaction.update(ref, computeUpdate(snapshot.data() as T) as DocumentData);
      return ref.id;
    }));
  }

  /**
   * Creates a new document with a generated id in `collectionName` plus a
   * second document whose path includes that id, in one atomic write (both or
   * neither). Used for a new list and its owner's reference, so the security
   * rules can see they were made together (see firestore.rules).
   * `refPath` gets the new id: e.g. id => ['users', uid, 'gameLists', id].
   */
  createWithRef(collectionName: string, data: object, refPath: (id: string) => string[], refData: (id: string) => object): Promise<string> {
    const ref = doc(collection(this.firestore, collectionName));
    const segments = refPath(ref.id);
    const batch = writeBatch(this.firestore);
    batch.set(ref, data as DocumentData);
    batch.set(doc(this.firestore, segments.shift()!, ...segments), refData(ref.id) as DocumentData);
    // Offline or slow (Dec 30, 2026): a batch is a plain write, which Firestore keeps on the phone
    // and sends when it can, even after the app is closed. It shows in the lists at once, so don't
    // wait for the server; a refusal later (rules) is logged. Online it still waits, as before.
    const commit = batch.commit();
    const queued = () => { commit.catch(err => console.error('A list made offline was refused', err)); return ref.id; };
    if (typeof navigator !== 'undefined' && !navigator.onLine) return Promise.resolve(queued());
    return needsServer(() => commit).then(() => ref.id, err => {
      if ((err as { code?: string })?.code === 'deadline-exceeded' || (err as { code?: string })?.code === 'unavailable') return queued();
      throw err;
    });
  }

  docExists(...pathSegments: string[]): Promise<boolean> {
    const ref = doc(this.firestore, pathSegments.shift()!, ...pathSegments);
    return getDoc(ref).then(snapshot => snapshot.exists());
  }

  createSubDocData(data: object, ...pathSegments: string[]) {
    const docRef = doc(this.firestore, pathSegments.shift()!, ...pathSegments);
    return setDoc(docRef, data as DocumentData).then(() => {
      return docRef.id;
    });
  }

  queryCollectionGroupData<T = DocumentData>(groupName: string, groupQuery: QueryFieldFilterConstraint): Promise<T[]> {
    const collectionGroupRef = collectionGroup(this.firestore, groupName);
    return firstValueFrom(collectionData(query(collectionGroupRef, groupQuery)).pipe(
      debounceTime(200),
    )) as Promise<T[]>;
  }

  /** `more` adds constraints such as limit(1) (see GameService.shareGameList). */
  queryCollectionData<T = DocumentData>(collectionName: string, collectionQuery: QueryFieldFilterConstraint, ...more: QueryConstraint[]): Promise<T[]> {
    const collectionGroupRef = collection(this.firestore, collectionName);
    return firstValueFrom(collectionData(query(collectionGroupRef, collectionQuery, ...more)).pipe(
      debounceTime(200),
    )) as Promise<T[]>;
  }

  deleteDocument(...pathSegments: string[]): Promise<string> {
    const docRef = doc(this.firestore, pathSegments.shift()!,...pathSegments);
    return deleteDoc(docRef).then(() => {
      return docRef.id;
    });
  }
}

/** How long a change that must reach the server may wait before the app says it failed. */
const SERVER_WAIT_MS = 10_000;

/**
 * Changes that must reach the server (transactions, creating a list). Offline, or with Firebase
 * unreachable, Firestore doesn't fail these: it keeps waiting, so adding a game showed no message
 * at all (signed-in outage tests, 2026-12-16). Now they fail at once when the phone is offline, and
 * after SERVER_WAIT_MS otherwise; callers already show "You're offline…" / "Couldn't … Try again."
 * Safe to retry: adding and removing are keyed by game id, so a late first try can't duplicate.
 */
export function needsServer<T>(work: () => Promise<T>): Promise<T> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return Promise.reject(Object.assign(new Error('offline'), { code: 'unavailable' }));
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(Object.assign(new Error('Firebase did not answer'), { code: 'deadline-exceeded' })), SERVER_WAIT_MS);
  });
  return Promise.race([work(), late]).finally(() => clearTimeout(timer));
}
