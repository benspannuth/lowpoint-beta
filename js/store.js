// Swings are kept in this browser only (IndexedDB).
const DB = 'lowpoint-beta', STORE = 'swings';
function open() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'id' });
    r.onsuccess = () => res(r.result); r.onerror = r.onblocked = () => rej(r.error || new Error('storage blocked'));
  });
}
async function tx(mode, fn) {
  const db = await open();
  try {
    return await new Promise((res, rej) => {
      const t = db.transaction(STORE, mode), q = fn(t.objectStore(STORE));
      t.oncomplete = () => res(q.result); t.onerror = t.onabort = () => rej(t.error || new Error('storage failed'));   // a full disk fires abort
    });
  } finally { db.close(); }
}
export const allSwings = () => tx('readonly', s => s.getAll());
export const saveSwing = sw => tx('readwrite', s => s.put(sw));
export const deleteSwing = id => tx('readwrite', s => s.delete(id));
export const clearAll = () => tx('readwrite', s => s.clear());
export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
