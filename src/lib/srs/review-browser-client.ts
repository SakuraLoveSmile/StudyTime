const databaseName = 'shixi-review-browser';
const storeName = 'identity';
const key = 'current';
const bootstrapLock = 'shixi-review-browser-bootstrap';

/** The IndexedDB transaction, not a read-then-write on localStorage, owns this origin's UUID. */
export function persistentReviewBrowserToken(): Promise<string> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1);
    let blocked = false;
    request.onupgradeneeded = () => request.result.createObjectStore(storeName);
    request.onerror = () => reject(request.error);
    request.onblocked = () => {
      blocked = true;
      reject(new Error('review browser identity store blocked'));
    };
    request.onsuccess = () => {
      const db = request.result;
      if (blocked) {
        db.close();
        return;
      }
      try {
        const transaction = db.transaction(storeName, 'readwrite');
        const store = transaction.objectStore(storeName);
        const read = store.get(key);
        let token: string;
        read.onsuccess = () => {
          try {
            if (typeof read.result === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(read.result)) {
              token = read.result;
            } else {
              token = crypto.randomUUID();
              store.put(token, key);
            }
          } catch (error) {
            reject(error);
            transaction.abort();
          }
        };
        transaction.oncomplete = () => {
          db.close();
          resolve(token);
        };
        transaction.onabort = () => {
          db.close();
          reject(transaction.error ?? new Error('review browser identity not saved'));
        };
      } catch (error) {
        db.close();
        reject(error);
      }
    };
  });
}

/** Serialize both bootstrap paths together when Web Locks are available. */
export async function initializeReviewBrowser<T>(
  bootstrap: (token: string | null) => Promise<T>,
  readIdentity = persistentReviewBrowserToken,
  locks: Pick<LockManager, 'request'> | undefined = globalThis.navigator?.locks,
): Promise<T> {
  let token: string | null = null;
  try {
    token = await readIdentity();
  } catch {
    // No browser identity is guessed from network addresses or browser metadata.
  }
  // A cookie-only tab must not race a tab whose IndexedDB read succeeds.
  // Hold the shared lock through the response, when the cookie has been set.
  // Without this capability only the atomic, stable IDB token is usable.
  if (locks) return (await locks.request(bootstrapLock, () => bootstrap(token))) as T;
  if (token !== null) return bootstrap(token);
  throw new Error('review browser storage unavailable');
}
