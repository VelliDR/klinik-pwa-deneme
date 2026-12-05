/**
 * KALICI ÇEVRİMDIŞI KÜB & MONOGRAF ARŞİVİ — DEDİKE INDEXEDDB DEPOSU
 *
 * 90 MB üzeri kesmesiz tam Türkçe TİTCK KÜB metinlerini (ATC-2 parçaları)
 * ve tam klinik monograf kütüphanesini Workbox CacheStorage kota sınırlarından
 * bağımsız olarak tarayıcının kalıcı IndexedDB deposunda saklar.
 *
 * GZIP çözümlemesi tarayıcıda yerel `DecompressionStream('gzip')`,
 * Node.js test ortamında ise `node:zlib` ile sıfır harici bağımlılıkla yapılır.
 */

export const KUB_ARCHIVE_DB_NAME = 'KlinikKubArchiveDB';
export const KUB_ARCHIVE_DB_VERSION = 1;

export const STORE_KUB_SHARDS = 'kub_shards';
export const STORE_MASTER_MONOGRAPHS = 'master_monographs';
export const STORE_META = 'meta';

export interface StoredKubShardEntry<T = Record<string, unknown>> {
  shardKey: string;
  sha256?: string;
  rawBytes?: number;
  savedAt: number;
  data: T;
}

export interface StoredMasterEntry<T = Record<string, unknown>> {
  key: 'all';
  sha256?: string;
  rawBytes?: number;
  savedAt: number;
  data: T;
}

export interface KubArchiveStats {
  storedShardCount: number;
  storedShardKeys: string[];
  hasMasterMonographs: boolean;
  storedRawBytes: number;
  masterSha256?: string;
  indexGeneratedAt?: string;
}

let dbPromise: Promise<IDBDatabase | null> | null = null;

function hasIndexedDB(): boolean {
  return typeof indexedDB !== 'undefined' && indexedDB !== null;
}

function isGzipBytes(bytes: Uint8Array): boolean {
  return bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
}

/**
 * GZIP sıkıştırılmış (veya sunucu tarafından şeffaf çözülmüş düz JSON) tamponu JSON nesnesine çevirir.
 */
export async function gunzipJson<T = unknown>(input: ArrayBuffer | Uint8Array): Promise<T> {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);

  if (!isGzipBytes(bytes)) {
    const text = new TextDecoder('utf-8').decode(bytes);
    return JSON.parse(text) as T;
  }

  // 1. Modern Tarayıcı & Web Worker: yerel DecompressionStream('gzip')
  if (typeof DecompressionStream !== 'undefined') {
    const stream = new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer])
      .stream()
      .pipeThrough(new DecompressionStream('gzip'));
    const decompressedText = await new Response(stream).text();
    return JSON.parse(decompressedText) as T;
  }

  // 2. Node.js ortamı yedek çözücü
  if (typeof process !== 'undefined' && process.versions && process.versions.node) {
    const zlibMod = 'zlib';
    const zlib = await import(/* @vite-ignore */ zlibMod);
    const outBuf: Buffer = zlib.gunzipSync(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength));
    return JSON.parse(outBuf.toString('utf8')) as T;
  }

  throw new Error('GZIP çözümleyici (DecompressionStream / zlib) bu ortamda desteklenmiyor.');
}

export function openKubArchiveDB(): Promise<IDBDatabase | null> {
  if (!hasIndexedDB()) return Promise.resolve(null);
  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const req = indexedDB.open(KUB_ARCHIVE_DB_NAME, KUB_ARCHIVE_DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_KUB_SHARDS)) {
          db.createObjectStore(STORE_KUB_SHARDS, { keyPath: 'shardKey' });
        }
        if (!db.objectStoreNames.contains(STORE_MASTER_MONOGRAPHS)) {
          db.createObjectStore(STORE_MASTER_MONOGRAPHS, { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains(STORE_META)) {
          db.createObjectStore(STORE_META, { keyPath: 'key' });
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        resolve(db);
      };
      req.onerror = () => {
        dbPromise = null;
        resolve(null);
      };
    } catch {
      dbPromise = null;
      resolve(null);
    }
  });

  return dbPromise;
}

function idbGet<T>(db: IDBDatabase, storeName: string, key: IDBValidKey): Promise<T | null> {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readonly');
      const store = tx.objectStore(storeName);
      const req = store.get(key);
      req.onsuccess = () => resolve((req.result as T) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function idbPut<T>(db: IDBDatabase, storeName: string, value: T): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      store.put(value);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

function idbGetAllKeys(db: IDBDatabase, storeName: string): Promise<string[]> {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readonly');
      const store = tx.objectStore(storeName);
      const req = store.getAllKeys();
      req.onsuccess = () => resolve((req.result || []).map(k => String(k)));
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function getStoredKubShard<T = Record<string, unknown>>(
  shardKey: string
): Promise<StoredKubShardEntry<T> | null> {
  const db = await openKubArchiveDB();
  if (!db) return null;
  return idbGet<StoredKubShardEntry<T>>(db, STORE_KUB_SHARDS, shardKey);
}

export async function putStoredKubShard<T = Record<string, unknown>>(
  shardKey: string,
  data: T,
  meta?: { sha256?: string; rawBytes?: number }
): Promise<boolean> {
  const db = await openKubArchiveDB();
  if (!db) return false;
  return idbPut<StoredKubShardEntry<T>>(db, STORE_KUB_SHARDS, {
    shardKey,
    sha256: meta?.sha256,
    rawBytes: meta?.rawBytes,
    savedAt: Date.now(),
    data
  });
}

export async function getStoredKubShardKeys(): Promise<string[]> {
  const db = await openKubArchiveDB();
  if (!db) return [];
  return idbGetAllKeys(db, STORE_KUB_SHARDS);
}

export async function getStoredMasterMonographs<T = Record<string, unknown>>(): Promise<StoredMasterEntry<T> | null> {
  const db = await openKubArchiveDB();
  if (!db) return null;
  return idbGet<StoredMasterEntry<T>>(db, STORE_MASTER_MONOGRAPHS, 'all');
}

export async function putStoredMasterMonographs<T = Record<string, unknown>>(
  data: T,
  meta?: { sha256?: string; rawBytes?: number }
): Promise<boolean> {
  const db = await openKubArchiveDB();
  if (!db) return false;
  return idbPut<StoredMasterEntry<T>>(db, STORE_MASTER_MONOGRAPHS, {
    key: 'all',
    sha256: meta?.sha256,
    rawBytes: meta?.rawBytes,
    savedAt: Date.now(),
    data
  });
}

export async function getStoredMeta<T = unknown>(key: string): Promise<T | null> {
  const db = await openKubArchiveDB();
  if (!db) return null;
  const row = await idbGet<{ key: string; value: T; savedAt: number }>(db, STORE_META, key);
  return row ? row.value : null;
}

export async function putStoredMeta<T = unknown>(key: string, value: T): Promise<boolean> {
  const db = await openKubArchiveDB();
  if (!db) return false;
  return idbPut(db, STORE_META, { key, value, savedAt: Date.now() });
}

export async function getKubArchiveStats(): Promise<KubArchiveStats> {
  const db = await openKubArchiveDB();
  if (!db) {
    return {
      storedShardCount: 0,
      storedShardKeys: [],
      hasMasterMonographs: false,
      storedRawBytes: 0
    };
  }

  const keys = await idbGetAllKeys(db, STORE_KUB_SHARDS);
  const master = await getStoredMasterMonographs();
  const idxMeta = await getStoredMeta<{ generatedAt?: string; shards?: Record<string, { rawBytes?: number }> }>('kub_index');

  let rawBytes = master?.rawBytes || 0;
  if (idxMeta?.shards) {
    for (const k of keys) {
      rawBytes += idxMeta.shards[k]?.rawBytes || 0;
    }
  }

  return {
    storedShardCount: keys.length,
    storedShardKeys: keys,
    hasMasterMonographs: Boolean(master?.data),
    storedRawBytes: rawBytes,
    masterSha256: master?.sha256,
    indexGeneratedAt: idxMeta?.generatedAt
  };
}

export async function clearKubArchiveDB(): Promise<boolean> {
  const db = await openKubArchiveDB();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction([STORE_KUB_SHARDS, STORE_MASTER_MONOGRAPHS, STORE_META], 'readwrite');
      tx.objectStore(STORE_KUB_SHARDS).clear();
      tx.objectStore(STORE_MASTER_MONOGRAPHS).clear();
      tx.objectStore(STORE_META).clear();
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}
