/**
 * TÜRKÇE KÜB PARÇALI ÖNBELLEK MOTORU v3 (KÜB SHARD ENGINE — FAZ 5)
 *
 * Resmi TİTCK KÜB belgelerinin 20 bölümünün tamamını kesmesiz (untruncated)
 * biçimde ATC-2 (.json.gz) parçaları halinde yükler, LRU bellek önbelleğinde
 * (maks 16 parça) ve kalıcı IndexedDB (`KlinikKubArchiveDB`) deposunda saklar.
 *
 * Geriye dönük uyumluluk için eski 14 ATC-1 `kub_{HARF}.json` dosyalarını da
 * yedek (fallback) olarak destekler.
 */

import {
  getStoredKubShard,
  getStoredMeta,
  gunzipJson,
  putStoredKubShard,
  putStoredMeta
} from '../db/kubArchiveIndexedDB';

export interface KubGenericDiffItem {
  sec: string; // 'etk' | 'kon' | 'uyr' | 'geb' | 'poz' | 'yan' | 'ovr'
  src: string; // Ek uyarıyı içeren diğer jenerik müstahzar adı
  txt: string; // Referans KÜB'de bulunmayan ek klinik uyarı metni (Gahr 2022)
}

export interface KubRouteVariant {
  src?: string;
  bil?: string;
  frm?: string;
  ind?: string;
  poz?: string;
  kon?: string;
  uyr?: string;
  etk?: string;
  geb?: string;
  arc?: string;
  yan?: string;
  ovr?: string;
  pd?: string;
  pk?: string;
  pre?: string;
  exc?: string;
  iv?: string;
  raf?: string;
  amb?: string;
  imh?: string;
  yen?: string;
}

export interface KubShardRecord extends KubRouteVariant {
  rt?: string;       // Birincil KÜB uygulama yolu (ORAL, IV_PARENTERAL, TOPICAL, vb.)
  rts?: string[];    // Bu ATC için Türkiye'de mevcut uygulama yolları
  ocr?: number;      // 1 ise taranmış PDF'ten Türkçe OCR ile kurtarıldı
  apv?: string;      // TİTCK KÜB onay tarihi
  docCnt?: number;   // Bu ATC altında arşivlenen toplam KÜB PDF sayısı
  v?: number;        // 2 = tam kesmesiz v2 şema, 1 = eski fallback
  routes?: Record<string, KubRouteVariant>; // Aynı ATC içindeki diğer uygulama yolu KÜB'leri
  gdiff?: KubGenericDiffItem[]; // Gahr (2022) jenerikler arası ek güvenlik uyarıları
}

export interface KubShardIndexEntry {
  file: string;
  atcCount: number;
  rawBytes: number;
  gzipBytes: number;
  sha256: string;
}

export interface KubIndexManifest {
  schemaVersion: number;
  generatedAt: string;
  untruncated: boolean;
  totalAtcs: number;
  fullV2Atcs: number;
  archivedPdfDocuments: number;
  ocrRescuedDocuments: number;
  multiRouteAtcs: number;
  genericDiffAtcs: number;
  shardCount: number;
  totalRawBytes: number;
  totalGzipBytes: number;
  masterRawBytes: number;
  masterGzipBytes: number;
  masterSha256: string;
  shards: Record<string, KubShardIndexEntry>;
  atcToShard: Record<string, string>;
}

const VALID_KUB_LETTERS = new Set(['A', 'B', 'C', 'D', 'G', 'H', 'J', 'L', 'M', 'N', 'P', 'R', 'S', 'V']);
const MAX_LRU_SHARDS = 16;

const shardCache = new Map<string, Record<string, KubShardRecord>>();
const pendingLoads = new Map<string, Promise<Record<string, KubShardRecord>>>();

let kubIndexCache: KubIndexManifest | null = null;
let kubIndexPromise: Promise<KubIndexManifest | null> | null = null;

function touchLruCache(key: string, data: Record<string, KubShardRecord>): void {
  if (shardCache.has(key)) {
    shardCache.delete(key);
  }
  shardCache.set(key, data);
  while (shardCache.size > MAX_LRU_SHARDS) {
    const oldestKey = shardCache.keys().next().value;
    if (oldestKey !== undefined) {
      shardCache.delete(oldestKey);
    } else {
      break;
    }
  }
}

export function getKubShardLetter(atcCode?: string): string | null {
  const clean = String(atcCode || '').trim().toUpperCase();
  if (!clean) return null;
  const letter = clean.charAt(0);
  return VALID_KUB_LETTERS.has(letter) ? letter : null;
}

export function getKubShardKey(atcCode?: string): string | null {
  const clean = String(atcCode || '').trim().toUpperCase();
  if (!clean) return null;
  if (kubIndexCache?.atcToShard?.[clean]) {
    return kubIndexCache.atcToShard[clean];
  }
  const letter = clean.charAt(0);
  if (!VALID_KUB_LETTERS.has(letter)) return null;
  return clean.length >= 3 ? clean.slice(0, 3) : letter;
}

export function getKubIndexSync(): KubIndexManifest | null {
  return kubIndexCache;
}

export function setKubIndexCache(index: KubIndexManifest | null): void {
  kubIndexCache = index;
}

export function setKubShardCache(shardKey: string, data: Record<string, KubShardRecord>): void {
  const clean = String(shardKey || '').trim().toUpperCase();
  if (clean && data && typeof data === 'object') {
    touchLruCache(clean, data);
  }
}

export function clearKubShardMemoryCache(): void {
  shardCache.clear();
  pendingLoads.clear();
}

export function getKubForAtcSync(atcCode?: string): KubShardRecord | null {
  const cleanAtc = String(atcCode || '').trim().toUpperCase();
  if (!cleanAtc) return null;

  const atc2Key = getKubShardKey(cleanAtc);
  if (atc2Key) {
    const hit2 = shardCache.get(atc2Key);
    if (hit2 && hit2[cleanAtc]) return hit2[cleanAtc];
  }

  const letterKey = getKubShardLetter(cleanAtc);
  if (letterKey) {
    const hit1 = shardCache.get(letterKey);
    if (hit1 && hit1[cleanAtc]) return hit1[cleanAtc];
  }

  return null;
}

export async function ensureKubIndexReady(): Promise<KubIndexManifest | null> {
  if (kubIndexCache) return kubIndexCache;
  if (kubIndexPromise) return kubIndexPromise;

  kubIndexPromise = (async () => {
    // 1. Önce kalıcı IndexedDB meta deposuna bak (çevrimdışı hızlı açılış)
    try {
      const stored = await getStoredMeta<KubIndexManifest>('kub_index');
      if (stored && stored.shards && typeof stored.shards === 'object') {
        kubIndexCache = stored;
        // Çevrimiçiyse arka planda sessizce güncel indeksi denetle (UI'yi bekletme)
        if (typeof navigator !== 'undefined' && navigator.onLine !== false && typeof fetch !== 'undefined') {
          void fetchKubIndexFromNetwork().then(fresh => {
            if (fresh && fresh.generatedAt !== stored.generatedAt) {
              kubIndexCache = fresh;
              void putStoredMeta('kub_index', fresh);
            }
          }).catch(() => {});
        }
        return stored;
      }
    } catch {
      // IndexedDB kullanılamıyorsa ağ/fs yoluna devam
    }

    // 2. Ağ / Service Worker fetch
    const fetched = await fetchKubIndexFromNetwork();
    if (fetched) {
      kubIndexCache = fetched;
      void putStoredMeta('kub_index', fetched);
      return fetched;
    }

    // 3. Node.js / Test ortamı dosya sistemi
    if (typeof process !== 'undefined' && process.versions && process.versions.node) {
      try {
        const fsMod = 'fs';
        const pathMod = 'path';
        const fs = await import(/* @vite-ignore */ fsMod);
        const path = await import(/* @vite-ignore */ pathMod);
        const candidates = [
          path.join(process.cwd(), 'public', 'data', 'kub', 'kub_index.json'),
          path.join(process.cwd(), 'dist', 'data', 'kub', 'kub_index.json')
        ];
        for (const fp of candidates) {
          if (fs.existsSync(fp)) {
            const parsed = JSON.parse(fs.readFileSync(fp, 'utf8')) as KubIndexManifest;
            if (parsed && parsed.shards) {
              kubIndexCache = parsed;
              return parsed;
            }
          }
        }
      } catch {
        // yoksay
      }
    }

    return null;
  })();

  try {
    return await kubIndexPromise;
  } finally {
    kubIndexPromise = null;
  }
}

async function fetchKubIndexFromNetwork(): Promise<KubIndexManifest | null> {
  if (typeof fetch === 'undefined') return null;
  const candidatePaths = [
    './data/kub/kub_index.json',
    '/data/kub/kub_index.json',
    'data/kub/kub_index.json'
  ];
  for (const p of candidatePaths) {
    try {
      const res = await fetch(p);
      if (res && res.ok) {
        const parsed = (await res.json()) as KubIndexManifest;
        if (parsed && parsed.shards && typeof parsed.shards === 'object') {
          return parsed;
        }
      }
    } catch {
      // sonraki aday
    }
  }
  return null;
}

async function loadShardByKeyInternal(shardKey: string, legacyLetter: string | null): Promise<Record<string, KubShardRecord>> {
  const index = await ensureKubIndexReady();
  const shardMeta = index?.shards?.[shardKey];
  const expectedSha = shardMeta?.sha256;

  // 1. Kalıcı IndexedDB (`KlinikKubArchiveDB`) okuması
  try {
    const stored = await getStoredKubShard<Record<string, KubShardRecord>>(shardKey);
    if (stored && stored.data && typeof stored.data === 'object') {
      if (!expectedSha || !stored.sha256 || stored.sha256 === expectedSha) {
        touchLruCache(shardKey, stored.data);
        return stored.data;
      }
    }
  } catch {
    // IndexedDB hatasında ağ/fs yoluna düş
  }

  // 2. Tarayıcı / Service Worker — ATC-2 GZIP shard
  if (typeof fetch !== 'undefined') {
    const relGz = shardMeta?.file || `shards/kub_${shardKey}.json.gz`;
    const gzCandidates = [
      `./data/kub/${relGz}`,
      `/data/kub/${relGz}`,
      `data/kub/${relGz}`
    ];
    for (const url of gzCandidates) {
      try {
        const res = await fetch(url);
        if (res && res.ok) {
          const buf = await res.arrayBuffer();
          const parsed = await gunzipJson<Record<string, KubShardRecord>>(buf);
          if (parsed && typeof parsed === 'object') {
            touchLruCache(shardKey, parsed);
            void putStoredKubShard(shardKey, parsed, {
              sha256: expectedSha,
              rawBytes: shardMeta?.rawBytes
            });
            return parsed;
          }
        }
      } catch {
        // sonraki aday
      }
    }

    // 2b. Geriye dönük uyumluluk: eski ATC-1 kub_{HARF}.json
    if (legacyLetter) {
      const legacyFile = `kub_${legacyLetter}.json`;
      const legacyCandidates = [
        `./data/kub/${legacyFile}`,
        `/data/kub/${legacyFile}`,
        `data/kub/${legacyFile}`
      ];
      for (const url of legacyCandidates) {
        try {
          const res = await fetch(url);
          if (res && res.ok) {
            const parsed = (await res.json()) as Record<string, KubShardRecord>;
            if (parsed && typeof parsed === 'object') {
              touchLruCache(legacyLetter, parsed);
              return parsed;
            }
          }
        } catch {
          // sonraki aday
        }
      }
    }
  }

  // 3. Node.js / Test ortamı — önce .json.gz, sonra eski .json fallback
  if (typeof process !== 'undefined' && process.versions && process.versions.node) {
    try {
      const fsMod = 'fs';
      const pathMod = 'path';
      const fs = await import(/* @vite-ignore */ fsMod);
      const path = await import(/* @vite-ignore */ pathMod);

      const gzFile = `kub_${shardKey}.json.gz`;
      const gzFsCandidates = [
        path.join(process.cwd(), 'public', 'data', 'kub', 'shards', gzFile),
        path.join(process.cwd(), 'dist', 'data', 'kub', 'shards', gzFile)
      ];
      for (const fp of gzFsCandidates) {
        if (fs.existsSync(fp)) {
          const rawBuf = fs.readFileSync(fp);
          const parsed = await gunzipJson<Record<string, KubShardRecord>>(rawBuf);
          touchLruCache(shardKey, parsed);
          return parsed;
        }
      }

      if (legacyLetter) {
        const legacyFile = `kub_${legacyLetter}.json`;
        const legacyFsCandidates = [
          path.join(process.cwd(), 'public', 'data', 'kub', legacyFile),
          path.join(process.cwd(), 'dist', 'data', 'kub', legacyFile)
        ];
        for (const fp of legacyFsCandidates) {
          if (fs.existsSync(fp)) {
            const parsed = JSON.parse(fs.readFileSync(fp, 'utf8')) as Record<string, KubShardRecord>;
            touchLruCache(legacyLetter, parsed);
            return parsed;
          }
        }
      }
    } catch {
      // yoksay
    }
  }

  return {};
}

export async function ensureKubShardReady(atcCode?: string): Promise<Record<string, KubShardRecord>> {
  const cleanAtc = String(atcCode || '').trim().toUpperCase();
  if (!cleanAtc) return {};

  await ensureKubIndexReady();
  const shardKey = getKubShardKey(cleanAtc);
  const legacyLetter = getKubShardLetter(cleanAtc);
  if (!shardKey) return {};

  const cached = shardCache.get(shardKey) || (legacyLetter ? shardCache.get(legacyLetter) : undefined);
  if (cached) {
    touchLruCache(shardCache.has(shardKey) ? shardKey : (legacyLetter || shardKey), cached);
    return cached;
  }

  const existingPromise = pendingLoads.get(shardKey);
  if (existingPromise) return existingPromise;

  const loadPromise = loadShardByKeyInternal(shardKey, legacyLetter);
  pendingLoads.set(shardKey, loadPromise);
  try {
    return await loadPromise;
  } finally {
    pendingLoads.delete(shardKey);
  }
}

export async function loadKubForAtc(atcCode?: string): Promise<KubShardRecord | null> {
  const cleanAtc = String(atcCode || '').trim().toUpperCase();
  if (!cleanAtc) return null;
  const sync = getKubForAtcSync(cleanAtc);
  if (sync) return sync;
  const shard = await ensureKubShardReady(cleanAtc);
  return shard[cleanAtc] || null;
}

/**
 * Aynı ATC kodu altında birden fazla uygulama yolu KÜB'ü varsa (ör. ORAL + IV_PARENTERAL + TOPICAL)
 * istenen yolun KÜB metinlerini birincil kayıtla birleştirerek döndürür.
 */
export function resolveKubForRoute(
  kub: KubShardRecord | null | undefined,
  preferredRoute?: string | null
): { effective: KubShardRecord | null; activeRoute: string; availableRoutes: string[] } {
  if (!kub) {
    return { effective: null, activeRoute: 'PRIMARY', availableRoutes: [] };
  }
  const primaryRoute = kub.rt || 'PRIMARY';
  const variantRoutes = kub.routes ? Object.keys(kub.routes) : [];
  const availableRoutes = [primaryRoute, ...variantRoutes.filter(r => r !== primaryRoute)];

  const reqRoute = String(preferredRoute || '').trim().toUpperCase();
  if (reqRoute && reqRoute !== primaryRoute && kub.routes && kub.routes[reqRoute]) {
    return {
      effective: {
        ...kub,
        ...kub.routes[reqRoute],
        rt: reqRoute
      },
      activeRoute: reqRoute,
      availableRoutes
    };
  }
  return {
    effective: kub,
    activeRoute: primaryRoute,
    availableRoutes
  };
}
