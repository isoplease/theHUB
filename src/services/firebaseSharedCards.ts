import type { User } from 'firebase/auth';
import {
  doc,
  onSnapshot,
  runTransaction,
  serverTimestamp,
  type Unsubscribe,
} from 'firebase/firestore';
import { sharedNotesDb } from './firebaseSharedNotes';

// Every shared card keeps one document at users/{uid}/sharedCards/{cardId}.
// Adding a card here also requires adding its id to firestore.rules.
export type SharedCardId = 'dateTracker' | 'calendar' | 'links';
export type SharedCardPayload = Record<string, unknown>;

function sharedCardRef(user: User, cardId: SharedCardId) {
  if (!sharedNotesDb) throw new Error('Firebase shared data is not configured');
  return doc(sharedNotesDb, 'users', user.uid, 'sharedCards', cardId);
}

function readPayload(value: unknown): SharedCardPayload {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as SharedCardPayload : {};
}

export function subscribeToSharedCard(
  user: User,
  cardId: SharedCardId,
  onValue: (payload: SharedCardPayload) => void,
  onError: (error: Error) => void,
): Unsubscribe {
  return onSnapshot(
    sharedCardRef(user, cardId),
    (snapshot) => onValue(snapshot.exists() ? readPayload(snapshot.data().payload) : {}),
    onError,
  );
}

// Each change runs in a transaction against the latest server copy, so changes
// made on different PCs at the same time are merged instead of overwriting each other.
export async function updateSharedCard(
  user: User,
  cardId: SharedCardId,
  change: (payload: SharedCardPayload) => SharedCardPayload,
): Promise<void> {
  if (!sharedNotesDb) throw new Error('Firebase shared data is not configured');
  await runTransaction(sharedNotesDb, async (transaction) => {
    const reference = sharedCardRef(user, cardId);
    const current = await transaction.get(reference);
    const currentRevision = current.exists() ? current.data().revision : 0;
    if (!Number.isInteger(currentRevision) || currentRevision < 0) {
      throw new Error('Shared card data is invalid');
    }
    transaction.set(reference, {
      payload: change(current.exists() ? readPayload(current.data().payload) : {}),
      revision: currentRevision + 1,
      updatedAt: serverTimestamp(),
      ownerUid: user.uid,
    });
  });
}

export function firebaseErrorCode(error: unknown): string {
  if (error && typeof error === 'object' && 'code' in error && typeof error.code === 'string') return error.code;
  return typeof error === 'string' ? error : '';
}

export function sharedSyncErrorKey(error: unknown): 'shared.notAllowed' | 'shared.offline' | 'shared.syncError' {
  if (firebaseErrorCode(error) === 'permission-denied') return 'shared.notAllowed';
  return navigator.onLine ? 'shared.syncError' : 'shared.offline';
}
