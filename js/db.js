// IndexedDB wrapper with versioned migrations (§3.1, §3.4, §9).
export const DB_NAME = 'steady';
export const DB_VERSION = 1;
export const STORES = ['habits', 'entries', 'pauses', 'tombstones', 'meta'];

export const MIGRATIONS = [
  /* v1 */ (db) => {
    const habits = db.createObjectStore('habits', { keyPath: 'id' });
    habits.createIndex('order', 'order', { unique: false });
    habits.createIndex('updatedAt', 'updatedAt', { unique: false });
    const entries = db.createObjectStore('entries', { keyPath: 'id' });
    entries.createIndex('habitId', 'habitId', { unique: false });
    entries.createIndex('date', 'date', { unique: false });
    entries.createIndex('updatedAt', 'updatedAt', { unique: false });
    const pauses = db.createObjectStore('pauses', { keyPath: 'id' });
    pauses.createIndex('habitId', 'habitId', { unique: false });
    const tombs = db.createObjectStore('tombstones', { keyPath: 'id' });
    tombs.createIndex('deletedAt', 'deletedAt', { unique: false });
    db.createObjectStore('meta', { keyPath: 'key' });
  },
  // /* v2 */ (db, tx) => { tx.objectStore('habits').openCursor() … backfill },
];

let dbPromise = null;
let dbInstance = null;
let notify = (msg) => console.warn(msg);

/** Lets the UI surface DB problems (blocked upgrade, quota) as toasts. */
export function setNotifier(fn) { notify = fn; }

export function openDB() {
  if (dbInstance) return Promise.resolve(dbInstance);
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('IndexedDB is not available in this browser')); return; }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (ev) => {
      const db = req.result;
      const tx = req.transaction;
      for (let v = ev.oldVersion + 1; v <= DB_VERSION; v++) MIGRATIONS[v - 1](db, tx);
    };
    req.onblocked = () => notify('Close other Steady tabs to finish updating');
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => { db.close(); dbInstance = null; };
      db.onclose = () => { dbInstance = null; };
      dbInstance = db;
      resolve(db);
    };
    req.onerror = () => reject(req.error);
  }).finally(() => { dbPromise = null; });
  return dbPromise;
}

function reset() {
  try { dbInstance?.close(); } catch { /* ignore */ }
  dbInstance = null;
}

const RETRYABLE = new Set(['InvalidStateError', 'UnknownError', 'TransactionInactiveError']);

async function withRetry(fn) {
  try {
    return await fn(await openDB());
  } catch (err) {
    if (err && RETRYABLE.has(err.name)) {
      reset();
      return fn(await openDB());
    }
    if (err && err.name === 'QuotaExceededError') notify('Storage full — export your data');
    throw err;
  }
}

const reqP = (req) => new Promise((resolve, reject) => {
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});

/** Run fn inside a single transaction; resolves with fn's return value once the transaction completes. */
export function tx(storeNames, mode, fn) {
  const names = Array.isArray(storeNames) ? storeNames : [storeNames];
  return withRetry((db) => new Promise((resolve, reject) => {
    let t;
    try { t = db.transaction(names, mode); } catch (err) { reject(err); return; }
    const stores = Object.fromEntries(names.map((n) => [n, t.objectStore(n)]));
    let result;
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error || new DOMException('Transaction aborted', 'AbortError'));
    Promise.resolve()
      .then(() => fn(stores, t))
      .then((r) => { result = r; })
      .catch((err) => { try { t.abort(); } catch { /* already finished */ } reject(err); });
  }));
}

export function get(store, key) {
  return tx(store, 'readonly', (s) => reqP(s[store].get(key)));
}

export function getAll(store, { index, query } = {}) {
  return tx(store, 'readonly', (s) => {
    const src = index ? s[store].index(index) : s[store];
    return reqP(src.getAll(query));
  });
}

export function put(store, value) {
  return tx(store, 'readwrite', (s) => { s[store].put(value); });
}

export function putMany(store, values) {
  return tx(store, 'readwrite', (s) => { for (const v of values) s[store].put(v); });
}

export function del(store, key) {
  return tx(store, 'readwrite', (s) => { s[store].delete(key); });
}

export function clear(store) {
  return tx(store, 'readwrite', (s) => { s[store].clear(); });
}

export function count(store) {
  return tx(store, 'readonly', (s) => reqP(s[store].count()));
}

export function isOpen() { return !!dbInstance; }

// iOS may drop the connection while backgrounded: reopen on return.
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && !dbInstance) openDB().catch(() => {});
  });
}
