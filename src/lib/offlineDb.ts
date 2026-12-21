'use client';

import type { AuditRecord, UserProfile } from '@/types';

const DB_NAME = 'promotor_pln_offline_db';
const DB_VERSION = 1;

const STORE_SLICES = 'slices';
const STORE_MEDIA = 'media';
const STORE_META = 'meta';

const SESSION_META_KEY = 'cached_auth_session';
const SESSION_FALLBACK_LS_KEY = 'promotor_pln_cached_session_v1';
const SESSION_MAX_AGE_MS = 12 * 60 * 60 * 1000; // samakan dengan masa sesi server

export interface StoredSliceRecord {
  key: string;
  payload: unknown;
  dirty: boolean;
  touchedKeys?: string[];
  deletedKeys?: string[];
  appendAudits?: AuditRecord[];
  replaceAllAudits?: boolean;
  updatedAt: number;
}

export interface StoredOfflineMedia {
  id: string;
  category: string;
  filename: string;
  mimeType: string;
  blob: Blob;
  createdAt: number;
}

export interface CachedAuthSession {
  user: UserProfile;
  isDevMode?: boolean;
  devUsers?: UserProfile[];
  cachedAt: number;
}

export interface OfflineSyncStats {
  isOnline: boolean;
  pendingMediaCount: number;
  dirtySliceCount: number;
  conflictCount: number;
  isUploadingMedia: boolean;
}

export interface SyncConflictRecord {
  id: string;
  slice: string;
  itemKeys: string[];
  localPayload: unknown;
  serverPayload: unknown;
  message: string;
  createdAt: number;
}

const SYNC_CONFLICT_PREFIX = 'sync_conflict_';

let dbPromise: Promise<IDBDatabase | null> | null = null;

let currentStats: OfflineSyncStats = {
  isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
  pendingMediaCount: 0,
  dirtySliceCount: 0,
  conflictCount: 0,
  isUploadingMedia: false,
};

const statsListeners = new Set<(stats: OfflineSyncStats) => void>();

function emitStats(patch?: Partial<OfflineSyncStats>) {
  if (patch) {
    currentStats = { ...currentStats, ...patch };
  }
  for (const fn of statsListeners) {
    fn(currentStats);
  }
}

export function getOfflineSyncStats(): OfflineSyncStats {
  return currentStats;
}

export function subscribeOfflineSyncStats(fn: (stats: OfflineSyncStats) => void): () => void {
  statsListeners.add(fn);
  fn(currentStats);
  return () => {
    statsListeners.delete(fn);
  };
}

export function setUploadingMediaFlag(isUploadingMedia: boolean) {
  emitStats({ isUploadingMedia });
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => emitStats({ isOnline: true }));
  window.addEventListener('offline', () => emitStats({ isOnline: false }));
}

export function isIndexedDbAvailable(): boolean {
  return typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined';
}

function openOfflineDb(): Promise<IDBDatabase | null> {
  if (!isIndexedDbAvailable()) return Promise.resolve(null);
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_SLICES)) {
          db.createObjectStore(STORE_SLICES, { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains(STORE_MEDIA)) {
          db.createObjectStore(STORE_MEDIA, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_META)) {
          db.createObjectStore(STORE_META, { keyPath: 'key' });
        }
      };
      req.onsuccess = () => resolve(req.result);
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

export async function refreshOfflineCounts(): Promise<void> {
  const db = await openOfflineDb();
  if (!db) return;

  try {
    const mediaCount = await new Promise<number>((resolve) => {
      const tx = db.transaction(STORE_MEDIA, 'readonly');
      const req = tx.objectStore(STORE_MEDIA).count();
      req.onsuccess = () => resolve(req.result || 0);
      req.onerror = () => resolve(0);
    });

    const allSlices = await new Promise<StoredSliceRecord[]>((resolve) => {
      const tx = db.transaction(STORE_SLICES, 'readonly');
      const req = tx.objectStore(STORE_SLICES).getAll();
      req.onsuccess = () => resolve((req.result as StoredSliceRecord[]) || []);
      req.onerror = () => resolve([]);
    });

    const conflicts = await new Promise<SyncConflictRecord[]>((resolve) => {
      const tx = db.transaction(STORE_META, 'readonly');
      const req = tx.objectStore(STORE_META).getAll();
      req.onsuccess = () => resolve(((req.result as Array<{ key: string; value?: SyncConflictRecord }>) || [])
        .filter((row) => row.key.startsWith(SYNC_CONFLICT_PREFIX) && row.value)
        .map((row) => row.value!));
      req.onerror = () => resolve([]);
    });

    const dirtyCount = allSlices.filter((s) => s.dirty).length;
    emitStats({
      isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
      pendingMediaCount: mediaCount,
      dirtySliceCount: dirtyCount,
      conflictCount: conflicts.length,
    });
  } catch {
    // abaikan jika transaksi gagal
  }
}

export async function idbGetSyncConflicts(): Promise<SyncConflictRecord[]> {
  const db = await openOfflineDb();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_META, 'readonly');
      const req = tx.objectStore(STORE_META).getAll();
      req.onsuccess = () => resolve(((req.result as Array<{ key: string; value?: SyncConflictRecord }>) || [])
        .filter((row) => row.key.startsWith(SYNC_CONFLICT_PREFIX) && row.value)
        .map((row) => row.value!));
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function idbSaveSyncConflict(conflict: SyncConflictRecord): Promise<void> {
  const db = await openOfflineDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_META, 'readwrite');
      tx.objectStore(STORE_META).put({ key: `${SYNC_CONFLICT_PREFIX}${conflict.id}`, value: conflict });
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
  void refreshOfflineCounts();
}

export async function idbDeleteSyncConflict(id: string): Promise<void> {
  const db = await openOfflineDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_META, 'readwrite');
      tx.objectStore(STORE_META).delete(`${SYNC_CONFLICT_PREFIX}${id}`);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
  void refreshOfflineCounts();
}

export async function idbClearSyncConflicts(): Promise<void> {
  const conflicts = await idbGetSyncConflicts();
  await Promise.all(conflicts.map((conflict) => idbDeleteSyncConflict(conflict.id)));
}

// ============================================================================
// 1. SLICE PERSISTENCE (PENGGANTI LOCALSTORAGE 5MB -> RATUSAN MB DI INDEXEDDB)
// ============================================================================

export async function idbSaveSlice(record: StoredSliceRecord): Promise<void> {
  const db = await openOfflineDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_SLICES, 'readwrite');
      tx.objectStore(STORE_SLICES).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });

  void refreshOfflineCounts();
}

export async function idbGetAllSlices(): Promise<StoredSliceRecord[]> {
  const db = await openOfflineDb();
  if (!db) return [];

  return new Promise<StoredSliceRecord[]>((resolve) => {
    try {
      const tx = db.transaction(STORE_SLICES, 'readonly');
      const req = tx.objectStore(STORE_SLICES).getAll();
      req.onsuccess = () => resolve((req.result as StoredSliceRecord[]) || []);
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function idbClearAllSlices(): Promise<void> {
  const db = await openOfflineDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_SLICES, 'readwrite');
      tx.objectStore(STORE_SLICES).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });

  void refreshOfflineCounts();
}

// ============================================================================
// 2. OFFLINE MEDIA BLOB QUEUE (PULUHAN / RATUSAN FOTO TANPA SINYAL)
// ============================================================================

export const OFFLINE_MEDIA_PREFIX = '/api/offline-media/';

export function isOfflineMediaUrl(url: string | undefined | null): boolean {
  return typeof url === 'string' && url.startsWith(OFFLINE_MEDIA_PREFIX);
}

export async function idbSaveOfflineMedia(
  blob: Blob,
  category: string,
  filename: string
): Promise<string | null> {
  const db = await openOfflineDb();
  if (!db) return null;

  const ext = filename.split('.').pop()?.toLowerCase() || (blob.type === 'image/png' ? 'png' : 'jpg');
  const rand = Math.random().toString(36).slice(2, 9);
  const id = `off_${Date.now()}_${rand}.${ext}`;

  const rec: StoredOfflineMedia = {
    id,
    category,
    filename,
    mimeType: blob.type || 'image/jpeg',
    blob,
    createdAt: Date.now(),
  };

  const ok = await new Promise<boolean>((resolve) => {
    try {
      const tx = db.transaction(STORE_MEDIA, 'readwrite');
      tx.objectStore(STORE_MEDIA).put(rec);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });

  if (!ok) return null;
  await refreshOfflineCounts();
  return `${OFFLINE_MEDIA_PREFIX}${id}`;
}

export async function idbGetAllOfflineMedia(): Promise<StoredOfflineMedia[]> {
  const db = await openOfflineDb();
  if (!db) return [];

  return new Promise<StoredOfflineMedia[]>((resolve) => {
    try {
      const tx = db.transaction(STORE_MEDIA, 'readonly');
      const req = tx.objectStore(STORE_MEDIA).getAll();
      req.onsuccess = () => {
        const list = ((req.result as StoredOfflineMedia[]) || []).sort((a, b) => a.createdAt - b.createdAt);
        resolve(list);
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function idbDeleteOfflineMedia(id: string): Promise<void> {
  const db = await openOfflineDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_MEDIA, 'readwrite');
      tx.objectStore(STORE_MEDIA).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });

  await refreshOfflineCounts();
}

export async function idbResolveMediaUrlsToDataUrls(urls: string[]): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  const offlineIds = urls
    .filter((u) => isOfflineMediaUrl(u))
    .map((u) => u.slice(OFFLINE_MEDIA_PREFIX.length));
  if (offlineIds.length === 0) return result;

  const all = await idbGetAllOfflineMedia();
  const byId = new Map(all.map((item) => [item.id, item]));

  for (const id of offlineIds) {
    const rec = byId.get(id);
    if (!rec?.blob) continue;
    const dataUrl = await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => resolve('');
      reader.readAsDataURL(rec.blob);
    });
    if (dataUrl) result.set(`${OFFLINE_MEDIA_PREFIX}${id}`, dataUrl);
  }
  return result;
}

export async function idbClearAllOfflineMedia(): Promise<void> {
  const db = await openOfflineDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_MEDIA, 'readwrite');
      tx.objectStore(STORE_MEDIA).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });

  await refreshOfflineCounts();
}

// ============================================================================
// 3. CACHED AUTH SESSION (TETAP BISA MASUK SAAT BROWSER DITUTUP DI HUTAN)
// ============================================================================

export async function saveCachedAuthSession(
  user: UserProfile,
  opts?: { isDevMode?: boolean; devUsers?: UserProfile[] }
): Promise<void> {
  const session: CachedAuthSession = {
    user,
    isDevMode: opts?.isDevMode,
    devUsers: opts?.devUsers,
    cachedAt: Date.now(),
  };

  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(SESSION_FALLBACK_LS_KEY, JSON.stringify(session));
    } catch {
      // abaikan
    }
  }

  const db = await openOfflineDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_META, 'readwrite');
      tx.objectStore(STORE_META).put({ key: SESSION_META_KEY, value: session });
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function loadCachedAuthSession(): Promise<CachedAuthSession | null> {
  let found: CachedAuthSession | null = null;

  const db = await openOfflineDb();
  if (db) {
    found = await new Promise<CachedAuthSession | null>((resolve) => {
      try {
        const tx = db.transaction(STORE_META, 'readonly');
        const req = tx.objectStore(STORE_META).get(SESSION_META_KEY);
        req.onsuccess = () => {
          const res = req.result as { key: string; value?: CachedAuthSession } | undefined;
          resolve(res?.value ?? null);
        };
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }

  if (!found && typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(SESSION_FALLBACK_LS_KEY);
      if (raw) found = JSON.parse(raw) as CachedAuthSession;
    } catch {
      found = null;
    }
  }

  if (!found || !found.user || !found.cachedAt) return null;
  if (Date.now() - found.cachedAt > SESSION_MAX_AGE_MS) {
    await clearCachedAuthSession();
    return null;
  }
  return found;
}

export async function clearCachedAuthSession(): Promise<void> {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(SESSION_FALLBACK_LS_KEY);
    } catch {
      // abaikan
    }
  }

  const db = await openOfflineDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_META, 'readwrite');
      tx.objectStore(STORE_META).delete(SESSION_META_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}
