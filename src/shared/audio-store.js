// IndexedDB store for custom notification sounds (Blobs plus metadata).

(function defineAudioStore(globalScope) {
  'use strict';
  const DB_NAME = 'muse-ext-audio';
  const DB_VERSION = 1;
  const STORE = 'sounds';

  function hasIndexedDb() {
    // eslint-disable-next-line no-undef
    return typeof indexedDB !== 'undefined';
  }

  function open() {
    return new Promise((resolve, reject) => {
      if (!hasIndexedDb()) {
        reject(new Error('indexeddb-unavailable'));
        return;
      }
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE)) {
          db.createObjectStore(STORE, { keyPath: 'id' });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('indexeddb-open-failed'));
    });
  }

  function withStore(mode, fn) {
    return open().then((db) => new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const store = tx.objectStore(STORE);
      let result;
      try {
        result = fn(store);
      } catch (err) {
        reject(err);
        return;
      }
      tx.oncomplete = () => {
        db.close();
        resolve(result && result.__request ? result.__request.result : result);
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error || new Error('indexeddb-tx-failed'));
      };
      tx.onabort = () => {
        db.close();
        reject(tx.error || new Error('indexeddb-tx-aborted'));
      };
    }));
  }

  function requestResult(request) {
    return { __request: request };
  }

  /** @param {{id:string,name:string,type:string,size:number,blob:Blob,createdAt:number}} record */
  function put(record) {
    return withStore('readwrite', (store) => requestResult(store.put(record)));
  }

  function get(id) {
    return withStore('readonly', (store) => requestResult(store.get(id)));
  }

  function getAll() {
    return withStore('readonly', (store) => requestResult(store.getAll()));
  }

  function remove(id) {
    return withStore('readwrite', (store) => requestResult(store.delete(id)));
  }

  Muse.audioStore = { open, put, get, getAll, remove, DB_NAME, STORE };
})(typeof globalThis !== 'undefined' ? globalThis : this);
