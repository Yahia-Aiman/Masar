/**
 * Masar Offline-First IndexedDB Engine (masar-idb.js)
 * Stores:
 *  - kv: catalog cache, enrolled course versions, sync metadata, offline state snapshots
 *  - files: binary PDF / image Blobs (supports large mobile storage well beyond 5MB localStorage)
 *  - outbox: offline mutation queue automatically flushed when back online
 */
(function () {
  'use strict';

  const DB_NAME = 'masar_offline_v1';
  const DB_VERSION = 1;
  let dbPromise = null;

  function openDb() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') {
        reject(new Error('IndexedDB unavailable'));
        return;
      }
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('kv')) {
          db.createObjectStore('kv', { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains('files')) {
          const filesStore = db.createObjectStore('files', { keyPath: 'id' });
          filesStore.createIndex('courseId', 'courseId', { unique: false });
          filesStore.createIndex('source', 'source', { unique: false });
        }
        if (!db.objectStoreNames.contains('outbox')) {
          db.createObjectStore('outbox', { keyPath: 'id', autoIncrement: true });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('Failed to open Masar IndexedDB'));
    });
    return dbPromise;
  }

  function txDone(tx) {
    return new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('IndexedDB transaction failed'));
      tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted'));
    });
  }

  async function getKV(key, fallback = null) {
    try {
      const db = await openDb();
      return await new Promise((resolve) => {
        const tx = db.transaction('kv', 'readonly');
        const req = tx.objectStore('kv').get(String(key));
        req.onsuccess = () => resolve(req.result ? req.result.value : fallback);
        req.onerror = () => resolve(fallback);
      });
    } catch {
      return fallback;
    }
  }

  async function setKV(key, value) {
    try {
      const db = await openDb();
      const tx = db.transaction('kv', 'readwrite');
      tx.objectStore('kv').put({ key: String(key), value, updatedAt: new Date().toISOString() });
      await txDone(tx);
      return true;
    } catch {
      return false;
    }
  }

  async function putFileBlob(record) {
    const db = await openDb();
    const id = String(record.id || `loc_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);
    const entry = {
      id,
      name: String(record.name || 'document.pdf').slice(0, 180),
      mimeType: String(record.mimeType || record.blob?.type || 'application/pdf').slice(0, 100),
      sizeBytes: Number(record.sizeBytes || record.blob?.size || 0),
      courseId: String(record.courseId || ''),
      courseName: String(record.courseName || ''),
      source: String(record.source || 'upload'), // 'upload' | 'catalog'
      url: String(record.url || ''),
      blob: record.blob,
      savedAt: new Date().toISOString(),
    };
    const tx = db.transaction('files', 'readwrite');
    tx.objectStore('files').put(entry);
    await txDone(tx);
    return entry;
  }

  async function getFileBlob(id) {
    try {
      const db = await openDb();
      return await new Promise((resolve) => {
        const tx = db.transaction('files', 'readonly');
        const req = tx.objectStore('files').get(String(id));
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      });
    } catch {
      return null;
    }
  }

  async function listFiles() {
    try {
      const db = await openDb();
      return await new Promise((resolve) => {
        const tx = db.transaction('files', 'readonly');
        const req = tx.objectStore('files').getAll();
        req.onsuccess = () => {
          const items = Array.isArray(req.result) ? req.result : [];
          items.sort((a, b) => String(b.savedAt || '').localeCompare(String(a.savedAt || '')));
          resolve(items);
        };
        req.onerror = () => resolve([]);
      });
    } catch {
      return [];
    }
  }

  async function deleteFileBlob(id) {
    try {
      const db = await openDb();
      const tx = db.transaction('files', 'readwrite');
      tx.objectStore('files').delete(String(id));
      await txDone(tx);
      return true;
    } catch {
      return false;
    }
  }

  async function enqueueOutbox(action) {
    try {
      const db = await openDb();
      const tx = db.transaction('outbox', 'readwrite');
      tx.objectStore('outbox').add({
        url: String(action.url || ''),
        method: String(action.method || 'POST'),
        body: action.body || null,
        createdAt: new Date().toISOString(),
      });
      await txDone(tx);
      // Try registering Background Sync if supported
      if ('serviceWorker' in navigator && 'SyncManager' in window) {
        navigator.serviceWorker.ready
          .then((reg) => reg.sync && reg.sync.register('masar-offline-sync'))
          .catch(() => {});
      }
      return true;
    } catch {
      return false;
    }
  }

  async function listOutbox() {
    try {
      const db = await openDb();
      return await new Promise((resolve) => {
        const tx = db.transaction('outbox', 'readonly');
        const req = tx.objectStore('outbox').getAll();
        req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
        req.onerror = () => resolve([]);
      });
    } catch {
      return [];
    }
  }

  async function flushOutbox(getHeaders) {
    if (!navigator.onLine) return { flushed: 0, remaining: (await listOutbox()).length };
    const items = await listOutbox();
    let flushed = 0;
    let dropped = 0;
    for (const item of items) {
      const urlStr = String((item && item.url) || '');
      const isSafeApi = urlStr.startsWith('/api/') && !urlStr.includes('..') && !urlStr.includes('\\');
      if (!isSafeApi) {
        try {
          const db = await openDb();
          const tx = db.transaction('outbox', 'readwrite');
          tx.objectStore('outbox').delete(item.id);
          await txDone(tx);
          dropped += 1;
        } catch {}
        continue;
      }
      try {
        const headers = typeof getHeaders === 'function' ? getHeaders() : { 'Content-Type': 'application/json' };
        const resp = await fetch(urlStr, {
          method: item.method || 'POST',
          headers,
          body: item.body ? JSON.stringify(item.body) : undefined,
        });
        const isPermanent4xx = resp && resp.status >= 400 && resp.status < 500 && resp.status !== 408 && resp.status !== 429;
        if ((resp && resp.ok) || isPermanent4xx) {
          const db = await openDb();
          const tx = db.transaction('outbox', 'readwrite');
          tx.objectStore('outbox').delete(item.id);
          await txDone(tx);
          if (resp.ok) flushed += 1;
          else dropped += 1;
        }
      } catch {
        break;
      }
    }
    return { flushed, remaining: Math.max(0, items.length - flushed - dropped) };
  }

  async function getStorageStats() {
    const files = await listFiles();
    const outbox = await listOutbox();
    const totalBytes = files.reduce((sum, f) => sum + (Number(f.sizeBytes) || 0), 0);
    let quotaMb = null;
    let usageMb = null;
    try {
      if (navigator.storage && navigator.storage.estimate) {
        const est = await navigator.storage.estimate();
        if (est.quota) quotaMb = Math.round(est.quota / (1024 * 1024));
        if (est.usage) usageMb = Math.round((est.usage / (1024 * 1024)) * 10) / 10;
      }
    } catch {}
    return {
      fileCount: files.length,
      totalBytes,
      outboxCount: outbox.length,
      quotaMb,
      usageMb,
    };
  }

  async function clearAll() {
    try {
      const db = await openDb();
      const tx = db.transaction(['kv', 'files', 'outbox'], 'readwrite');
      tx.objectStore('kv').clear();
      tx.objectStore('files').clear();
      tx.objectStore('outbox').clear();
      await txDone(tx);
      return true;
    } catch {
      return false;
    }
  }

  window.MasarIDB = {
    getKV,
    setKV,
    putFileBlob,
    getFileBlob,
    listFiles,
    deleteFileBlob,
    enqueueOutbox,
    listOutbox,
    flushOutbox,
    getStorageStats,
    clearAll,
  };
})();
