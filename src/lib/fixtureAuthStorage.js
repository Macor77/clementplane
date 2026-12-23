// The isolated pilot must finish the browser transaction before reporting a
// successful logout. localStorage alone can roll back on abrupt process death.
// Never adopt a leftover session from an earlier version of the local lab.
async function transact(key, mode, action) {
  localStorage.removeItem(key);
  const db = await new Promise((resolve, reject) => {
    const open = indexedDB.open('clementplane-local-auth', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('session');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => resolve(open.result);
  });
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('session', mode, mode === 'readwrite' ? { durability: 'strict' } : {});
      tx.onabort = () => reject(tx.error || new Error('Stockage de la session interrompu'));
      const request = action(tx.objectStore('session'));
      tx.oncomplete = () => resolve(request.result ?? null);
    });
  } finally {
    db.close();
  }
}

export const fixtureAuthStorage = {
  getItem: key => transact(key, 'readonly', store => store.get(key)),
  setItem: (key, value) => transact(key, 'readwrite', store => store.put(value, key)),
  removeItem: key => transact(key, 'readwrite', store => store.delete(key)),
};
