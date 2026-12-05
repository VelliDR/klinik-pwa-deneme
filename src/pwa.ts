/**
 * Modern PWA & Kalıcı Çevrimdışı Depolama Yöneticisi (Faz 5)
 *
 * - Workbox + Service Worker yaşam döngüsü ve güncelleme bildirimi
 * - `navigator.storage.persist()` ile tarayıcı kalıcı depolama izni (>90 MB KÜB arşivi koruması)
 * - `navigator.storage.estimate()` ile canlı kota / kullanım ölçümü
 * - Kesmesiz ATC-2 `.json.gz` KÜB parçaları + tam monograf arşivi için
 *   kaldığı yerden devam edebilen (resumable) IndexedDB (`KlinikKubArchiveDB`) indiricisi
 */

import {
    getKubArchiveStats,
    gunzipJson,
    putStoredKubShard,
    putStoredMasterMonographs,
    putStoredMeta
} from './db/kubArchiveIndexedDB';
import { ensureKubIndexReady, type KubIndexManifest } from './engines/kubShardEngine';

export let isCacheWarm = false;

export const OFFLINE_DEEP_PACK_CACHE_NAME = 'klinik-drug-catalog-cache';

/**
 * Temel manifest + master monograf giriş noktaları.
 * Dinamik ATC-2 parça listesi `kub_index.json` üzerinden çözülür (~85-95 `.json.gz` parçası).
 */
export const OFFLINE_DEEP_PACK_URLS: readonly string[] = [
    './data/kub/kub_index.json',
    './data/clinical_monographs_master.json.gz'
];

export interface StorageQuotaReport {
    supported: boolean;
    persisted: boolean;
    usageBytes: number;
    quotaBytes: number;
    usageMb: number;
    quotaMb: number;
}

export interface OfflineDeepPackStatus {
    cachedCount: number;
    totalCount: number;
    isComplete: boolean;
    hasMasterMonographs: boolean;
    storedRawBytes: number;
    archiveRawBytes: number;
    archiveGzipBytes: number;
    totalAtcs: number;
    archivedPdfDocuments: number;
    persisted: boolean;
    storageSupported: boolean;
    usageBytes: number;
    quotaBytes: number;
}

export interface OfflineDeepPackProgress {
    completedCount: number;
    totalCount: number;
    currentLabel: string;
    downloadedGzipBytes: number;
    totalGzipBytes: number;
    storedRawBytes: number;
    totalRawBytes: number;
}

export async function getStorageQuotaReport(): Promise<StorageQuotaReport> {
    if (typeof navigator === 'undefined' || !navigator.storage) {
        return {
            supported: false,
            persisted: false,
            usageBytes: 0,
            quotaBytes: 0,
            usageMb: 0,
            quotaMb: 0
        };
    }

    let persisted = false;
    let usageBytes = 0;
    let quotaBytes = 0;

    try {
        if (typeof navigator.storage.persisted === 'function') {
            persisted = await navigator.storage.persisted();
        }
    } catch {
        persisted = false;
    }

    try {
        if (typeof navigator.storage.estimate === 'function') {
            const est = await navigator.storage.estimate();
            usageBytes = Number(est.usage) || 0;
            quotaBytes = Number(est.quota) || 0;
        }
    } catch {
        usageBytes = 0;
        quotaBytes = 0;
    }

    return {
        supported: true,
        persisted,
        usageBytes,
        quotaBytes,
        usageMb: Number((usageBytes / (1024 * 1024)).toFixed(1)),
        quotaMb: Number((quotaBytes / (1024 * 1024)).toFixed(0))
    };
}

/**
 * Tarayıcıdan kalıcı depolama (Persistent Storage) izni talep eder.
 * İzin verildiğinde tarayıcı >90 MB tam KÜB IndexedDB arşivini otomatik temizlemez (eviction koruması).
 */
export async function requestPersistentStoragePermission(): Promise<StorageQuotaReport> {
    if (typeof navigator !== 'undefined' && navigator.storage && typeof navigator.storage.persist === 'function') {
        try {
            await navigator.storage.persist();
        } catch {
            // bazı tarayıcılarda kullanıcı etkileşimi veya HTTPS gerekir; mevcut raporu döndür
        }
    }
    return getStorageQuotaReport();
}

export async function getOfflineDeepPackUrls(): Promise<string[]> {
    const idx = await ensureKubIndexReady();
    if (!idx || !idx.shards) {
        return [...OFFLINE_DEEP_PACK_URLS];
    }
    const shardUrls = Object.values(idx.shards).map(s => `./data/kub/${s.file}`);
    return ['./data/kub/kub_index.json', './data/clinical_monographs_master.json.gz', ...shardUrls];
}

export async function getOfflineDeepPackStatus(): Promise<OfflineDeepPackStatus> {
    const [idx, dbStats, quota] = await Promise.all([
        ensureKubIndexReady().catch(() => null),
        getKubArchiveStats().catch(() => ({
            storedShardCount: 0,
            storedShardKeys: [] as string[],
            hasMasterMonographs: false,
            storedRawBytes: 0
        })),
        getStorageQuotaReport().catch(() => ({
            supported: false,
            persisted: false,
            usageBytes: 0,
            quotaBytes: 0,
            usageMb: 0,
            quotaMb: 0
        }))
    ]);

    const shardKeys = idx?.shards ? Object.keys(idx.shards) : [];
    const totalCount = shardKeys.length + 1; // +1 clinical_monographs_master.json.gz
    const archiveRawBytes = (idx?.totalRawBytes || 0) + (idx?.masterRawBytes || 0);
    const archiveGzipBytes = (idx?.totalGzipBytes || 0) + (idx?.masterGzipBytes || 0);

    const storedKeySet = new Set(dbStats.storedShardKeys);
    let cachedShards = 0;
    for (const k of shardKeys) {
        if (storedKeySet.has(k)) cachedShards++;
    }
    const cachedCount = cachedShards + (dbStats.hasMasterMonographs ? 1 : 0);

    return {
        cachedCount,
        totalCount,
        isComplete: totalCount > 1 && cachedCount >= totalCount,
        hasMasterMonographs: dbStats.hasMasterMonographs,
        storedRawBytes: dbStats.storedRawBytes,
        archiveRawBytes,
        archiveGzipBytes,
        totalAtcs: idx?.totalAtcs || 0,
        archivedPdfDocuments: idx?.archivedPdfDocuments || 0,
        persisted: quota.persisted,
        storageSupported: quota.supported,
        usageBytes: quota.usageBytes,
        quotaBytes: quota.quotaBytes
    };
}

let activeDownloadAbortController: AbortController | null = null;

export function pauseOfflineDeepPackDownload(): void {
    if (activeDownloadAbortController) {
        activeDownloadAbortController.abort();
        activeDownloadAbortController = null;
    }
}

/**
 * Kesmesiz tam TİTCK KÜB ATC-2 parçalarını (.json.gz) ve tam master monograf
 * arşivini kalıcı IndexedDB (`KlinikKubArchiveDB`) deposuna indirir.
 *
 * - İlk adımda tarayıcıdan `navigator.storage.persist()` kalıcı depolama izni ister.
 * - Kaldığı yerden devam eder (halihazırda IndexedDB'de kayıtlı parçaları atlar).
 * - Ağ kesilir veya kullanıcı durdurursa mevcut ilerleme korunur.
 */
export async function downloadOfflineDeepPack(
    onProgress?: (completed: number, total: number, currentUrl: string, details?: OfflineDeepPackProgress) => void
): Promise<OfflineDeepPackStatus> {
    if (typeof fetch === 'undefined') {
        return getOfflineDeepPackStatus();
    }

    // 1. Kalıcı depolama izni talep et (>90 MB KÜB arşivi silinmesin)
    await requestPersistentStoragePermission();

    // 2. KÜB indeksini tazele ve kalıcı meta deposuna kaydet
    const idx: KubIndexManifest | null = await ensureKubIndexReady();
    if (!idx || !idx.shards) {
        return getOfflineDeepPackStatus();
    }
    await putStoredMeta('kub_index', idx);

    const shardEntries = Object.entries(idx.shards).sort((a, b) => a[0].localeCompare(b[0]));
    const totalCount = shardEntries.length + 1;
    const totalGzipBytes = (idx.totalGzipBytes || 0) + (idx.masterGzipBytes || 0);
    const totalRawBytes = (idx.totalRawBytes || 0) + (idx.masterRawBytes || 0);

    const existingStats = await getKubArchiveStats();
    const existingShardSet = new Set(existingStats.storedShardKeys);

    let completedCount = 0;
    let downloadedGzipBytes = 0;
    let storedRawBytes = 0;

    // Zaten IndexedDB'de kayıtlı olanları başlangıç ilerlemesine ekle (resumable)
    const hasFreshMaster = existingStats.hasMasterMonographs &&
        (!idx.masterSha256 || !existingStats.masterSha256 || existingStats.masterSha256 === idx.masterSha256);

    if (hasFreshMaster) {
        completedCount++;
        downloadedGzipBytes += idx.masterGzipBytes || 0;
        storedRawBytes += idx.masterRawBytes || 0;
    }

    const missingShards: Array<[string, typeof idx.shards[string]]> = [];
    for (const entry of shardEntries) {
        const [shardKey, meta] = entry;
        if (existingShardSet.has(shardKey)) {
            completedCount++;
            downloadedGzipBytes += meta.gzipBytes || 0;
            storedRawBytes += meta.rawBytes || 0;
        } else {
            missingShards.push(entry);
        }
    }

    const controller = new AbortController();
    activeDownloadAbortController = controller;
    const signal = controller.signal;

    const emitProgress = (label: string) => {
        onProgress?.(completedCount, totalCount, label, {
            completedCount,
            totalCount,
            currentLabel: label,
            downloadedGzipBytes,
            totalGzipBytes,
            storedRawBytes,
            totalRawBytes
        });
    };

    emitProgress('İndeks doğrulandı');

    // 3. Tam Master Klinik Monograf (.json.gz -> IndexedDB)
    if (!hasFreshMaster && !signal.aborted) {
        const masterCandidates = [
            './data/clinical_monographs_master.json.gz',
            '/data/clinical_monographs_master.json.gz',
            './data/clinical_monographs_master.json'
        ];
        for (const url of masterCandidates) {
            if (signal.aborted) break;
            try {
                const res = await fetch(url, { signal });
                if (res && res.ok) {
                    const buf = await res.arrayBuffer();
                    const parsed = await gunzipJson<Record<string, unknown>>(buf);
                    if (parsed && typeof parsed === 'object') {
                        const saved = await putStoredMasterMonographs(parsed, {
                            sha256: idx.masterSha256,
                            rawBytes: idx.masterRawBytes || buf.byteLength
                        });
                        if (saved) {
                            completedCount++;
                            downloadedGzipBytes += idx.masterGzipBytes || buf.byteLength;
                            storedRawBytes += idx.masterRawBytes || buf.byteLength;
                            emitProgress('Klinik Monograf Master');
                            break;
                        }
                    }
                }
            } catch {
                if (signal.aborted) break;
            }
        }
    }

    // 4. Eksik ATC-2 KÜB parçalarını 4'lü eşzamanlı demetler halinde indir + aç + IndexedDB'ye yaz
    const CONCURRENCY = 4;
    let cursor = 0;

    async function worker(): Promise<void> {
        while (cursor < missingShards.length && !signal.aborted) {
            const myIdx = cursor++;
            const [shardKey, meta] = missingShards[myIdx];
            const url = `./data/kub/${meta.file}`;
            try {
                const res = await fetch(url, { signal });
                if (res && res.ok) {
                    const buf = await res.arrayBuffer();
                    const parsed = await gunzipJson<Record<string, unknown>>(buf);
                    if (parsed && typeof parsed === 'object') {
                        const ok = await putStoredKubShard(shardKey, parsed, {
                            sha256: meta.sha256,
                            rawBytes: meta.rawBytes
                        });
                        if (ok) {
                            completedCount++;
                            downloadedGzipBytes += meta.gzipBytes || buf.byteLength;
                            storedRawBytes += meta.rawBytes || buf.byteLength;
                            emitProgress(`ATC ${shardKey} (${meta.atcCount} KÜB)`);
                        }
                    }
                }
            } catch {
                // ağ kesintisi veya duraklatma — mevcut ilerleme korunur
                if (signal.aborted) return;
            }
        }
    }

    const workers: Promise<void>[] = [];
    for (let i = 0; i < Math.min(CONCURRENCY, missingShards.length); i++) {
        workers.push(worker());
    }
    await Promise.all(workers);

    if (activeDownloadAbortController === controller) {
        activeDownloadAbortController = null;
    }

    return getOfflineDeepPackStatus();
}

export async function checkCacheWarming(): Promise<boolean> {
    if (typeof window === 'undefined' || typeof caches === 'undefined') {
        return false;
    }
    try {
        const match =
            await caches.match('./data/medicines.json', { ignoreSearch: true }) ||
            await caches.match('data/medicines.json', { ignoreSearch: true });
        if (match) {
            isCacheWarm = true;
            return true;
        }

        const keys = await caches.keys();
        if (keys.length > 0 && keys.some(k => k.includes('drug') || k.includes('workbox') || k.includes('precache'))) {
            isCacheWarm = true;
            return true;
        }
        return false;
    } catch {
        return false;
    }
}

export function showUpdatePrompt(registration: ServiceWorkerRegistration): HTMLElement | null {
    if (typeof document === 'undefined') return null;

    let toast = document.getElementById('pwa-update-toast');
    if (toast) return toast;

    toast = document.createElement('div');
    toast.id = 'pwa-update-toast';
    toast.className = 'fixed bottom-4 right-4 z-50 max-w-md bg-slate-900 border border-sky-500/80 rounded-2xl shadow-2xl p-4 flex items-start gap-3 text-slate-100 backdrop-blur-md bg-opacity-95';
    toast.innerHTML = `
        <div class="p-2 rounded-xl bg-sky-500/20 text-sky-400 shrink-0">
            <svg class="w-5 h-5 animate-spin" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"/></svg>
        </div>
        <div class="flex-1 text-xs">
            <div class="font-bold text-sm text-sky-300">Yeni Güncelleme Hazır</div>
            <p class="mt-1 text-slate-300 leading-relaxed">Yeni klinik algoritmalar ve güncel ilaç veritabanı indirildi. Hemen uygulamak için güncelleyiniz.</p>
            <div class="mt-3 flex items-center gap-2">
                <button id="pwa-btn-refresh" type="button" class="px-3 py-1.5 bg-sky-500 hover:bg-sky-600 text-white font-semibold rounded-lg shadow-sm transition-all text-xs">
                    Şimdi Güncelle
                </button>
                <button id="pwa-btn-dismiss" type="button" class="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-slate-200 rounded-lg text-xs">
                    Daha Sonra
                </button>
            </div>
        </div>
    `;
    document.body.appendChild(toast);

    const btnRefresh = document.getElementById('pwa-btn-refresh');
    const btnDismiss = document.getElementById('pwa-btn-dismiss');

    if (btnRefresh) {
        btnRefresh.addEventListener('click', () => {
            if (registration.waiting) {
                registration.waiting.postMessage({ type: 'SKIP_WAITING' });
            } else if (typeof window !== 'undefined' && typeof window.location?.reload === 'function') {
                window.location.reload();
            }
            toast?.remove();
        });
    }

    if (btnDismiss) {
        btnDismiss.addEventListener('click', () => {
            toast?.remove();
        });
    }

    return toast;
}

export function setupPWA(): void {
    if (typeof window === 'undefined') return;

    const isDev = Boolean((import.meta as { env?: { DEV?: boolean } }).env?.DEV);
    const badge = document.getElementById('badge-offline-status');
    let cacheWarmRetryTimer: ReturnType<typeof setTimeout> | null = null;
    let cacheWarmAttempts = 0;
    const MAX_CACHE_WARM_ATTEMPTS = 12;

    function clearCacheWarmTimer(): void {
        if (cacheWarmRetryTimer !== null) {
            clearTimeout(cacheWarmRetryTimer);
            cacheWarmRetryTimer = null;
        }
    }

    async function updateNetworkStatus(): Promise<void> {
        clearCacheWarmTimer();
        if (!badge) return;

        if (!navigator.onLine) {
            badge.className = 'w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse inline-block shrink-0 shadow-sm';
            badge.innerHTML = '';
            badge.title = 'Çevrimdışı (Yerel Veritabanı Aktif)';
            badge.setAttribute('aria-label', 'Yerel Veritabanı Aktif');
            return;
        }

        if (isDev) {
            badge.className = 'w-1.5 h-1.5 rounded-full bg-emerald-500 inline-block shrink-0 shadow-sm';
            badge.innerHTML = '';
            badge.title = 'Geliştirme Ortamı Aktif (SW Devre Dışı)';
            badge.setAttribute('aria-label', 'Geliştirme Ortamı Aktif');
            return;
        }

        if (!isCacheWarm) {
            badge.className = 'w-1.5 h-1.5 rounded-full bg-sky-400 animate-ping inline-block shrink-0 shadow-sm';
            badge.innerHTML = '';
            badge.title = 'Önbellek Hazırlanıyor...';
            badge.setAttribute('aria-label', 'PWA Önbellek Hazırlanıyor');

            const warmed = await checkCacheWarming();
            if (!navigator.onLine) {
                void updateNetworkStatus();
                return;
            }
            if (warmed) {
                cacheWarmAttempts = 0;
                badge.className = 'w-1.5 h-1.5 rounded-full bg-emerald-500 inline-block shrink-0 shadow-sm';
                badge.title = 'Yerel Veritabanı Aktif';
                badge.setAttribute('aria-label', 'Yerel Veritabanı Aktif');
            } else if (cacheWarmAttempts < MAX_CACHE_WARM_ATTEMPTS && 'serviceWorker' in navigator && typeof caches !== 'undefined') {
                cacheWarmAttempts++;
                cacheWarmRetryTimer = setTimeout(() => {
                    cacheWarmRetryTimer = null;
                    void updateNetworkStatus();
                }, 2500);
            } else {
                badge.className = 'w-1.5 h-1.5 rounded-full bg-emerald-500 inline-block shrink-0 shadow-sm';
                badge.title = 'Çevrimiçi (Yerel Veri Aktif)';
                badge.setAttribute('aria-label', 'Çevrimiçi');
            }
        } else {
            badge.className = 'w-1.5 h-1.5 rounded-full bg-emerald-500 inline-block shrink-0 shadow-sm';
            badge.innerHTML = '';
            badge.title = 'Yerel Veritabanı Aktif';
            badge.setAttribute('aria-label', 'Yerel Veritabanı Aktif');
        }
    }

    window.addEventListener('online', () => {
        cacheWarmAttempts = 0;
        void updateNetworkStatus();
    });
    window.addEventListener('offline', () => {
        void updateNetworkStatus();
    });
    void updateNetworkStatus();

    if ('serviceWorker' in navigator) {
        if (isDev) {
            navigator.serviceWorker.getRegistrations().then(regs => {
                for (const reg of regs) {
                    reg.unregister();
                    console.log('[PWA DEV] Yerel geliştirme ortamında eski Service Worker devreden çıkarıldı:', reg.scope);
                }
            });
        } else {
            let hasController = Boolean(navigator.serviceWorker.controller);
            let refreshing = false;
            navigator.serviceWorker.addEventListener('controllerchange', () => {
                if (!hasController) {
                    hasController = true;
                    void updateNetworkStatus();
                    return;
                }
                if (refreshing) return;
                refreshing = true;
                window.location.reload();
            });

            navigator.serviceWorker.register('./sw.js', { scope: './' }).then(registration => {
                console.log('[PWA] Service Worker kaydedildi ve aktif:', registration.scope);

                if (registration.waiting) {
                    showUpdatePrompt(registration);
                }

                registration.addEventListener('updatefound', () => {
                    const newWorker = registration.installing;
                    if (newWorker) {
                        newWorker.addEventListener('statechange', () => {
                            if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
                                console.log('[PWA] Yeni sürüm indirildi, bildirim gösteriliyor.');
                                showUpdatePrompt(registration);
                            }
                        });
                    }
                });
            }).catch(err => {
                console.warn('[PWA] Service Worker kayıt hatası:', err);
            });
        }
    }
}
