/* IndexedDB ラッパー（依存ゼロ）。サブスク1件 = 1レコード。 */
const DB = (() => {
  const DB_NAME = 'subscription-manager';
  const DB_VERSION = 1;
  const STORE = 'subscriptions';
  let dbPromise = null;

  function open() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE)) {
          db.createObjectStore(STORE, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return dbPromise;
  }

  function tx(mode, fn) {
    return open().then(db => new Promise((resolve, reject) => {
      const t = db.transaction(STORE, mode);
      const store = t.objectStore(STORE);
      let result;
      Promise.resolve(fn(store)).then(r => { result = r; });
      t.oncomplete = () => resolve(result);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    }));
  }

  function reqToPromise(req) {
    return new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  return {
    getAll() {
      return tx('readonly', store => reqToPromise(store.getAll()));
    },
    put(sub) {
      return tx('readwrite', store => reqToPromise(store.put(sub))).then(() => sub);
    },
    bulkPut(subs) {
      return tx('readwrite', store => { subs.forEach(s => store.put(s)); });
    },
    remove(id) {
      return tx('readwrite', store => reqToPromise(store.delete(id)));
    },
    replaceAll(subs) {
      return tx('readwrite', store => { store.clear(); subs.forEach(s => store.put(s)); });
    },
  };
})();
