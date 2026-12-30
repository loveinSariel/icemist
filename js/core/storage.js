import { STORAGE } from '../config.js';

const requestToPromise = request => new Promise((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error || new Error('IndexedDB 请求失败'));
});

class StorageService {
  #dbPromise;
  #mode = 'opening';

  async open() {
    if (!('indexedDB' in window)) {
      this.#mode = 'localStorage';
      return this;
    }
    this.#dbPromise ??= new Promise((resolve, reject) => {
      const request = indexedDB.open(STORAGE.database, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORAGE.store)) db.createObjectStore(STORAGE.store, { keyPath: 'key' });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('无法打开本地数据库'));
      request.onblocked = () => reject(new Error('本地数据库正在被其他页面占用，请关闭其他 Icemist 标签页后重试。'));
    });
    try {
      await this.#dbPromise;
      this.#mode = 'indexedDB';
    } catch (error) {
      this.#mode = 'localStorage';
      console.warn('[Icemist] IndexedDB 不可用，改用 localStorage：', error);
    }
    return this;
  }

  get mode() { return this.#mode; }

  async get(key, fallback = null) {
    if (this.#mode === 'indexedDB') {
      try {
        const db = await this.#dbPromise;
        const tx = db.transaction(STORAGE.store, 'readonly');
        const record = await requestToPromise(tx.objectStore(STORAGE.store).get(key));
        return record ? record.value : fallback;
      } catch (error) {
        console.error('[Icemist] 读取失败：', key, error);
      }
    }
    try {
      const raw = localStorage.getItem(STORAGE.localPrefix + key);
      return raw === null ? fallback : JSON.parse(raw);
    } catch (error) {
      console.error('[Icemist] localStorage 读取失败：', key, error);
      return fallback;
    }
  }

  async set(key, value) {
    if (this.#mode === 'indexedDB') {
      try {
        const db = await this.#dbPromise;
        const tx = db.transaction(STORAGE.store, 'readwrite');
        tx.objectStore(STORAGE.store).put({ key, value, updatedAt: Date.now() });
        await new Promise((resolve, reject) => {
          tx.oncomplete = resolve;
          tx.onerror = () => reject(tx.error || new Error('数据库写入失败'));
          tx.onabort = () => reject(tx.error || new Error('数据库写入中止'));
        });
        return true;
      } catch (error) {
        console.error('[Icemist] IndexedDB 写入失败：', key, error);
        throw error;
      }
    }
    try {
      localStorage.setItem(STORAGE.localPrefix + key, JSON.stringify(value));
      return true;
    } catch (error) {
      console.error('[Icemist] localStorage 写入失败：', key, error);
      throw error;
    }
  }

  async remove(key) {
    if (this.#mode === 'indexedDB') {
      const db = await this.#dbPromise;
      const tx = db.transaction(STORAGE.store, 'readwrite');
      tx.objectStore(STORAGE.store).delete(key);
      await new Promise((resolve, reject) => {
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
      });
    } else {
      localStorage.removeItem(STORAGE.localPrefix + key);
    }
  }

  async estimate() {
    if (navigator.storage?.estimate) {
      const { usage = 0, quota = 0 } = await navigator.storage.estimate();
      return { usage, quota, source: 'navigator.storage' };
    }
    if (this.#mode === 'indexedDB') {
      const db = await this.#dbPromise;
      const tx = db.transaction(STORAGE.store, 'readonly');
      const values = await requestToPromise(tx.objectStore(STORAGE.store).getAll());
      const bytes = new Blob([JSON.stringify(values)]).size;
      return { usage: bytes, quota: null, source: 'indexedDB estimate' };
    }
    let bytes = 0;
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i) || '';
      if (key.startsWith(STORAGE.localPrefix)) bytes += new Blob([key, localStorage.getItem(key) || '']).size;
    }
    return { usage: bytes, quota: null, source: 'localStorage estimate' };
  }
}

export const storage = new StorageService();
