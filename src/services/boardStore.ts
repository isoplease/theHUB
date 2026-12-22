// Local storage for the pinboard: one IndexedDB database on this PC (never synced).
// Images are kept as the original files (no recompression), so they keep their quality.
// The card and the large board window share the data through a BroadcastChannel.
import { EMPTY_BOARD, referencedImageIds, sanitizeBoardState, type BoardState } from './board';

const DB_NAME = 'thehub-board';
const DB_VERSION = 1;
const STATE_STORE = 'state';
const IMAGE_STORE = 'images';
const STATE_KEY = 'main';
const CHANNEL_NAME = 'thehub-board';
export const MAX_BOARD_IMAGE_BYTES = 40 * 1024 * 1024;

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  dbPromise ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STATE_STORE)) db.createObjectStore(STATE_STORE);
      if (!db.objectStoreNames.contains(IMAGE_STORE)) db.createObjectStore(IMAGE_STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      dbPromise = null;
      reject(request.error);
    };
  });
  return dbPromise;
}

function run<T>(store: string, mode: IDBTransactionMode, action: (objectStore: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDb().then((db) => new Promise<T>((resolve, reject) => {
    const transaction = db.transaction(store, mode);
    const request = action(transaction.objectStore(store));
    transaction.oncomplete = () => resolve(request.result);
    transaction.onerror = () => reject(transaction.error ?? request.error);
    transaction.onabort = () => reject(transaction.error ?? request.error);
  }));
}

export async function loadBoard(): Promise<BoardState> {
  try {
    return sanitizeBoardState(await run(STATE_STORE, 'readonly', (store) => store.get(STATE_KEY)));
  } catch {
    return EMPTY_BOARD;
  }
}

export async function saveBoard(state: BoardState): Promise<void> {
  await run(STATE_STORE, 'readwrite', (store) => store.put(state, STATE_KEY));
}

export async function saveBoardImage(id: string, blob: Blob): Promise<void> {
  if (blob.size > MAX_BOARD_IMAGE_BYTES) throw new Error('Image too large');
  await run(IMAGE_STORE, 'readwrite', (store) => store.put({ blob, createdAt: Date.now() }, id));
}

export async function loadBoardImage(id: string): Promise<Blob | null> {
  const value = await run<unknown>(IMAGE_STORE, 'readonly', (store) => store.get(id));
  if (value instanceof Blob) return value;
  const blob = (value as { blob?: unknown } | undefined)?.blob;
  return blob instanceof Blob ? blob : null;
}

/**
 * Removes stored images that no item uses any more. Images added in the last few minutes
 * are kept: the other window may not have saved the item that uses them yet.
 */
export async function pruneBoardImages(state: BoardState): Promise<void> {
  const used = referencedImageIds(state);
  const cutoff = Date.now() - 5 * 60_000;
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction(IMAGE_STORE, 'readwrite');
    const store = transaction.objectStore(IMAGE_STORE);
    const cursorRequest = store.openCursor();
    cursorRequest.onsuccess = () => {
      const cursor = cursorRequest.result;
      if (!cursor) return;
      const createdAt = (cursor.value as { createdAt?: unknown } | null)?.createdAt;
      const recent = typeof createdAt === 'number' && createdAt > cutoff;
      if (typeof cursor.key === 'string' && !used.has(cursor.key) && !recent) cursor.delete();
      cursor.continue();
    };
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
  });
}

const instanceId = Math.random().toString(36).slice(2);
let channel: BroadcastChannel | null = null;

function getChannel(): BroadcastChannel | null {
  if (typeof BroadcastChannel === 'undefined') return null;
  channel ??= new BroadcastChannel(CHANNEL_NAME);
  return channel;
}

/** Tells the other theHUB windows that the board changed. */
export function announceBoardChange(): void {
  getChannel()?.postMessage({ type: 'board-changed', from: instanceId });
}

export function onBoardChangedElsewhere(listener: () => void): () => void {
  const current = getChannel();
  if (!current) return () => undefined;
  const handle = (event: MessageEvent) => {
    const data = event.data as { type?: unknown; from?: unknown } | null;
    if (data?.type === 'board-changed' && data.from !== instanceId) listener();
  };
  current.addEventListener('message', handle);
  return () => current.removeEventListener('message', handle);
}
