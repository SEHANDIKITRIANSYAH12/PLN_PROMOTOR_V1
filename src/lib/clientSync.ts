import { usePromotorStore } from '@/store/usePromotorStore';
import { canRoleWriteSlice } from './sliceSecurity';
import type { AuditRecord } from '@/types';
import {
  idbClearAllOfflineMedia,
  idbClearAllSlices,
  idbClearSyncConflicts,
  idbSaveSyncConflict,
  idbGetAllSlices,
  idbSaveSlice,
  getOfflineSyncStats,
  refreshOfflineCounts,
} from './offlineDb';
import { flushOfflineMediaQueue } from './uploadClient';

// ============================================================================
//  SINKRONISASI STATE <-> DATABASE & INDEXEDDB (TRUE OFFLINE-FIRST + MULTI-USER)
//
//  Alur:
//    1. Saat aplikasi dibuka (online maupun blankspot total):
//       Pulihkan seluruh slice terakhir + antrean perubahan (delta) dari IndexedDB
//       (dengan fallback LocalStorage lama) sehingga walau browser ditutup / HP restart
//       di tengah hutan, seluruh data WO, Survey, Stok, dan Master tetap terbuka utuh.
//    2. Store dipantau lewat subscribe() -> Melacak ID baris yang berubah (delta),
//       menyimpan cadangan ke IndexedDB instan, lalu mengirim ke /api/state/sync
//       bersama `baseVersion` untuk validasi role & smart merge anti-timpa.
//    3. Saat sinyal kembali (`online` event):
//       Unggah seluruh foto lokal di IndexedDB ke /api/upload -> tukar URL lokal
//       menjadi URL server -> dorong seluruh slice dirty & draf survey ke PostgreSQL.
// ============================================================================

/** Slice yang ikut disimpan. UI state (peranan, halaman aktif, toast) tidak. */
export const SYNCED_KEYS = [
  'surveys', 'daftungs', 'workOrders', 'reservationTransactions',
  'vendorPickupTransactions', 'vendors', 'contracts', 'materialContracts',
  'supervisors', 'stocks', 'sweepings', 'audits', 'constructionRules',
  'customKhsPrices', 'khsCatalogOverrides', 'materialCodeMap', 'penyulangs', 'ulps',
] as const;

const MEDIA_BEARING_SLICES: readonly SyncedKey[] = [
  'surveys',
  'workOrders',
  'vendorPickupTransactions',
  'reservationTransactions',
  'sweepings',
  'daftungs',
];

const MAP_KEYS = new Set<SyncedKey>(['constructionRules', 'customKhsPrices', 'materialCodeMap']);
const DEBOUNCE_MS = 600;
const POLL_INTERVAL_MS = 12_000;
const STORAGE_PREFIX = 'promotor_pln_slice_';
const DIRTY_PREFIX = 'promotor_pln_dirty_';
const KEEPALIVE_MAX_BYTES = 60_000;

type StoreState = ReturnType<typeof usePromotorStore.getState>;
export type SyncedKey = (typeof SYNCED_KEYS)[number];

let started = false;
let applyingRemote = false;
let failureLogged = false;
let unsubscribeStore: (() => void) | null = null;
let listenersCleanup: (() => void) | null = null;
let pollTimer: ReturnType<typeof setInterval> | null = null;
let pollInFlight = false;
let lastPollAt = 0;
let reconnectingInFlight = false;

const timers = new Map<SyncedKey, ReturnType<typeof setTimeout>>();
const sliceRevision = new Map<SyncedKey, number>();
const inFlightFlush = new Map<SyncedKey, Promise<void>>();
const serverVersions: Partial<Record<SyncedKey, number>> = {};
const dirtySet = new Set<SyncedKey>();

const pendingTouchedKeys = new Map<SyncedKey, Set<string>>();
const pendingDeletedKeys = new Map<SyncedKey, Set<string>>();
let pendingAppendAudits: AuditRecord[] = [];
let pendingAuditReplaceAll = false;
let approvalBatchInFlight: Promise<void> | null = null;

export type SyncStatus = 'off' | 'hydrating' | 'live' | 'unavailable';
let status: SyncStatus = 'off';
const listeners = new Set<(s: SyncStatus) => void>();

/** Dipakai UI mana pun yang ingin menampilkan status koneksi database. */
export function onSyncStatusChange(fn: (s: SyncStatus) => void) {
  listeners.add(fn);
  fn(status);
  return () => listeners.delete(fn);
}

function setStatus(next: SyncStatus) {
  if (status === next) return;
  status = next;
  for (const fn of listeners) fn(status);
}

function logOnce(message: string) {
  if (failureLogged) return;
  failureLogged = true;
  try {
    usePromotorStore.getState().addAudit(message, 'SYS-DATABASE', 'Core System');
  } catch {
    // abaikan
  }
}

function getItemKey(slice: SyncedKey, item: unknown): string {
  if (!item || typeof item !== 'object') return '';
  const obj = item as Record<string, unknown>;
  if (slice === 'stocks') return typeof obj.code === 'string' ? obj.code : '';
  return typeof obj.id === 'string' ? obj.id : '';
}

function buildConflictSnapshot(slice: SyncedKey, localPayload: unknown, serverPayload: unknown, keys: string[]) {
  if (MAP_KEYS.has(slice) && localPayload && serverPayload && typeof localPayload === 'object' && typeof serverPayload === 'object') {
    const localMap = localPayload as Record<string, unknown>;
    const serverMap = serverPayload as Record<string, unknown>;
    return {
      localPayload: Object.fromEntries(keys.map((key) => [key, localMap[key] ?? null])),
      serverPayload: Object.fromEntries(keys.map((key) => [key, serverMap[key] ?? null])),
    };
  }
  if (Array.isArray(localPayload) && Array.isArray(serverPayload) && keys.length > 0) {
    const localMap = new Map(localPayload.map((row) => [getItemKey(slice, row), row]));
    const serverMap = new Map(serverPayload.map((row) => [getItemKey(slice, row), row]));
    return {
      localPayload: Object.fromEntries(keys.map((key) => [key, localMap.get(key) ?? null])),
      serverPayload: Object.fromEntries(keys.map((key) => [key, serverMap.get(key) ?? null])),
    };
  }
  return { localPayload, serverPayload };
}

function ensureSet(map: Map<SyncedKey, Set<string>>, key: SyncedKey): Set<string> {
  let set = map.get(key);
  if (!set) {
    set = new Set<string>();
    map.set(key, set);
  }
  return set;
}

function recordDelta(key: SyncedKey, nextVal: unknown, prevVal: unknown) {
  if (key === 'audits') {
    const nextArr = Array.isArray(nextVal) ? (nextVal as AuditRecord[]) : [];
    const prevArr = Array.isArray(prevVal) ? (prevVal as AuditRecord[]) : [];
    if (nextArr.length > prevArr.length) {
      const addedCount = nextArr.length - prevArr.length;
      pendingAppendAudits = [...nextArr.slice(0, addedCount), ...pendingAppendAudits];
    } else {
      pendingAuditReplaceAll = true;
    }
    return;
  }

  if (MAP_KEYS.has(key)) {
    const nextObj = (nextVal && typeof nextVal === 'object' ? nextVal : {}) as Record<string, unknown>;
    const prevObj = (prevVal && typeof prevVal === 'object' ? prevVal : {}) as Record<string, unknown>;
    const touched = ensureSet(pendingTouchedKeys, key);
    const deleted = ensureSet(pendingDeletedKeys, key);

    for (const k of Object.keys(nextObj)) {
      if (nextObj[k] !== prevObj[k]) {
        touched.add(k);
        deleted.delete(k);
      }
    }
    for (const k of Object.keys(prevObj)) {
      if (!(k in nextObj)) {
        deleted.add(k);
        touched.delete(k);
      }
    }
    return;
  }

  const nextArr = Array.isArray(nextVal) ? nextVal : [];
  const prevArr = Array.isArray(prevVal) ? prevVal : [];
  const prevByKey = new Map<string, unknown>();
  for (const item of prevArr) {
    const id = getItemKey(key, item);
    if (id) prevByKey.set(id, item);
  }

  const touched = ensureSet(pendingTouchedKeys, key);
  const deleted = ensureSet(pendingDeletedKeys, key);
  const nextKeys = new Set<string>();

  for (const item of nextArr) {
    const id = getItemKey(key, item);
    if (!id) continue;
    nextKeys.add(id);
    const prevItem = prevByKey.get(id);
    if (prevItem === undefined || prevItem !== item) {
      touched.add(id);
      deleted.delete(id);
    }
  }
  for (const id of prevByKey.keys()) {
    if (!nextKeys.has(id)) {
      deleted.add(id);
      touched.delete(id);
    }
  }
}

/** Simpan slice + metadata delta ke IndexedDB (serta flag ringan di LocalStorage). */
function persistSliceLocally(key: SyncedKey, payload: unknown, dirty: boolean) {
  if (dirty) dirtySet.add(key);
  else dirtySet.delete(key);

  if (typeof window === 'undefined') return;

  void idbSaveSlice({
    key,
    payload,
    dirty,
    touchedKeys: dirty ? Array.from(pendingTouchedKeys.get(key) ?? []) : undefined,
    deletedKeys: dirty ? Array.from(pendingDeletedKeys.get(key) ?? []) : undefined,
    appendAudits: dirty && key === 'audits' ? pendingAppendAudits : undefined,
    replaceAllAudits: dirty && key === 'audits' ? pendingAuditReplaceAll : undefined,
    updatedAt: Date.now(),
  });

  try {
    if (dirty) localStorage.setItem(`${DIRTY_PREFIX}${key}`, '1');
    else localStorage.removeItem(`${DIRTY_PREFIX}${key}`);
    // Hanya salin ke localStorage bila ukurannya kecil; jika penuh hapus salinan lama karena IndexedDB sudah menyimpannya
    const serialized = JSON.stringify(payload);
    if (serialized.length < 350_000) {
      localStorage.setItem(`${STORAGE_PREFIX}${key}`, serialized);
    } else {
      localStorage.removeItem(`${STORAGE_PREFIX}${key}`);
    }
  } catch {
    try {
      localStorage.removeItem(`${STORAGE_PREFIX}${key}`);
    } catch {
      // abaikan
    }
  }
}

function isDirty(key: SyncedKey): boolean {
  if (dirtySet.has(key)) return true;
  if (typeof window === 'undefined') return false;
  try {
    return localStorage.getItem(`${DIRTY_PREFIX}${key}`) === '1';
  } catch {
    return false;
  }
}

function loadLegacyLocalBackup(key: SyncedKey): unknown | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${key}`);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

/** Ganti seluruh URL foto lokal (/api/offline-media/...) dengan URL server resmi secara immutable. */
function replaceUrlsDeep<T>(value: T, urlMap: Map<string, string>): { next: T; changed: boolean } {
  if (typeof value === 'string') {
    const mapped = urlMap.get(value);
    if (mapped) return { next: mapped as unknown as T, changed: true };
    return { next: value, changed: false };
  }
  if (Array.isArray(value)) {
    let anyChanged = false;
    const nextArr = value.map((item) => {
      const res = replaceUrlsDeep(item, urlMap);
      if (res.changed) anyChanged = true;
      return res.next;
    });
    return anyChanged ? { next: nextArr as unknown as T, changed: true } : { next: value, changed: false };
  }
  if (value && typeof value === 'object') {
    let anyChanged = false;
    const obj = value as Record<string, unknown>;
    const nextObj: Record<string, unknown> = {};
    for (const k of Object.keys(obj)) {
      const res = replaceUrlsDeep(obj[k], urlMap);
      nextObj[k] = res.next;
      if (res.changed) anyChanged = true;
    }
    return anyChanged ? { next: nextObj as unknown as T, changed: true } : { next: value, changed: false };
  }
  return { next: value, changed: false };
}

async function uploadOfflineMediaAndPatchStore(): Promise<number> {
  const urlMap = await flushOfflineMediaQueue();
  if (urlMap.size === 0) return 0;

  const currentState = usePromotorStore.getState();
  const patch: Partial<StoreState> = {};

  for (const key of MEDIA_BEARING_SLICES) {
    const res = replaceUrlsDeep(currentState[key], urlMap);
    if (res.changed) {
      (patch as Record<string, unknown>)[key] = res.next;
    }
  }

  if (Object.keys(patch).length > 0) {
    // Tidak memakai `applyingRemote = true` agar perubahan URL ikut tercatat sebagai delta & dikirim ke PostgreSQL
    usePromotorStore.setState(patch);
  }

  return urlMap.size;
}

function applyRemotePatch(patch: Partial<StoreState>, versions?: Record<string, number>) {
  applyingRemote = true;
  try {
    usePromotorStore.setState(patch);
  } finally {
    applyingRemote = false;
  }
  for (const [k, v] of Object.entries(patch)) {
    persistSliceLocally(k as SyncedKey, v, false);
  }
  if (versions) {
    for (const k of SYNCED_KEYS) {
      if (typeof versions[k] === 'number') {
        serverVersions[k] = versions[k];
      }
    }
  }
}

export async function flushSlice(key: SyncedKey, opts?: { isUnload?: boolean }) {
  const run = async () => {
    const revAtStart = sliceRevision.get(key) ?? 0;
    const payload = usePromotorStore.getState()[key];

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      persistSliceLocally(key, payload, true);
      setStatus('unavailable');
      return;
    }

    const touchedKeys = Array.from(pendingTouchedKeys.get(key) ?? []);
    const deletedKeys = Array.from(pendingDeletedKeys.get(key) ?? []);
    pendingTouchedKeys.delete(key);
    pendingDeletedKeys.delete(key);

    let appendItems: AuditRecord[] | undefined;
    let replaceAll: boolean | undefined;
    if (key === 'audits') {
      appendItems = pendingAppendAudits;
      replaceAll = pendingAuditReplaceAll;
      pendingAppendAudits = [];
      pendingAuditReplaceAll = false;
    }

    const baseVersion = serverVersions[key];
    const body = JSON.stringify({
      slice: key,
      payload,
      baseVersion,
      touchedKeys,
      deletedKeys,
      ...(appendItems ? { appendItems } : {}),
      ...(replaceAll ? { replaceAll } : {}),
    });

    const useKeepalive = Boolean(opts?.isUnload) && body.length < KEEPALIVE_MAX_BYTES;

    try {
      const res = await fetch('/api/state/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
        ...(useKeepalive ? { keepalive: true } : {}),
      });

      if (res.status === 401) {
        // Kembalikan delta ke antrean agar tidak hilang sebelum user login kembali
        const tSet = ensureSet(pendingTouchedKeys, key);
        touchedKeys.forEach((k) => tSet.add(k));
        const dSet = ensureSet(pendingDeletedKeys, key);
        deletedKeys.forEach((k) => dSet.add(k));
        persistSliceLocally(key, payload, true);
        resetDbSync();
        return;
      }

      const json = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        version?: number;
        merged?: boolean;
        data?: unknown;
        conflict?: boolean;
        latestData?: unknown;
        latestVersion?: number;
        message?: string;
      };

      if (res.status === 409 && json.conflict && json.latestData !== undefined) {
        const snapshot = buildConflictSnapshot(key, payload, json.latestData, [...new Set([...touchedKeys, ...deletedKeys])]);
        await idbSaveSyncConflict({
          id: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          slice: key,
          itemKeys: [...new Set([...touchedKeys, ...deletedKeys])],
          ...snapshot,
          message: json.message || 'Perubahan lokal berbenturan dengan data terbaru di server.',
          createdAt: Date.now(),
        });
        applyRemotePatch(
          { [key]: json.latestData } as Partial<StoreState>,
          typeof json.latestVersion === 'number' ? { [key]: json.latestVersion } : undefined
        );
        try {
          usePromotorStore.getState().showToast(`⚠️ Konflik ${key} ditemukan. Data server dimuat dan salinan lokal disimpan untuk ditinjau.`);
        } catch {
          // abaikan
        }
        return;
      }

      if (res.status === 403) {
        const latestRes = await fetch(`/api/state/bootstrap?slices=${key}`, { cache: 'no-store' }).catch(() => null);
        const latestJson = latestRes
          ? ((await latestRes.json().catch(() => null)) as {
              success?: boolean;
              data?: Record<string, unknown>;
              versions?: Record<string, number>;
            } | null)
          : null;
        if (latestJson?.success && latestJson.data?.[key] !== undefined) {
          applyRemotePatch({ [key]: latestJson.data[key] } as Partial<StoreState>, latestJson.versions);
        } else {
          persistSliceLocally(key, payload, false);
        }
        try {
          usePromotorStore.getState().showToast(`🔒 ${json.message || 'Akses penulisan ditolak oleh server.'}`);
        } catch {
          // abaikan
        }
        return;
      }

      if (!res.ok || !json.success) {
        if (key === 'audits') {
          if (appendItems) pendingAppendAudits = [...appendItems, ...pendingAppendAudits];
          if (replaceAll) pendingAuditReplaceAll = true;
        } else {
          const tSet = ensureSet(pendingTouchedKeys, key);
          touchedKeys.forEach((k) => tSet.add(k));
          const dSet = ensureSet(pendingDeletedKeys, key);
          deletedKeys.forEach((k) => dSet.add(k));
        }
        persistSliceLocally(key, payload, true);
        if (res.status >= 400 && res.status < 500) {
          try {
            usePromotorStore.getState().showToast(`⚠️ Perubahan ${key} belum diterima server: ${json.message || 'periksa kembali alur dan hak akses.'}`);
          } catch {
            // abaikan
          }
        }
        logOnce(`Sinkronisasi database gagal pada slice ${key} (HTTP ${res.status}) ${json.message || ''}`.trim());
        return;
      }

      if (typeof json.version === 'number') {
        serverVersions[key] = json.version;
      }

      if (json.merged && json.data !== undefined && (sliceRevision.get(key) ?? 0) === revAtStart) {
        applyRemotePatch({ [key]: json.data } as Partial<StoreState>);
      } else if ((sliceRevision.get(key) ?? 0) === revAtStart) {
        persistSliceLocally(key, payload, false);
      }

      failureLogged = false;
      setStatus('live');
    } catch (err) {
      if (key === 'audits') {
        if (appendItems) pendingAppendAudits = [...appendItems, ...pendingAppendAudits];
        if (replaceAll) pendingAuditReplaceAll = true;
      } else {
        const tSet = ensureSet(pendingTouchedKeys, key);
        touchedKeys.forEach((k) => tSet.add(k));
        const dSet = ensureSet(pendingDeletedKeys, key);
        deletedKeys.forEach((k) => dSet.add(k));
      }
      persistSliceLocally(key, payload, true);
      setStatus('unavailable');
      logOnce(`Sinkronisasi database gagal pada slice ${key}: ${String(err)}`);
    }
  };

  const prev = inFlightFlush.get(key) ?? Promise.resolve();
  const next = prev.then(run, run);
  inFlightFlush.set(key, next);
  try {
    await next;
  } finally {
    if (inFlightFlush.get(key) === next) {
      inFlightFlush.delete(key);
    }
  }
}

/** Simpan keputusan Asman dan perubahan Daftung terkait dalam satu transaksi server. */
export async function flushApprovalDecisionBatch() {
  if (approvalBatchInFlight) return approvalBatchInFlight;
  const workOrdersInFlight = inFlightFlush.get('workOrders');
  const daftungsInFlight = inFlightFlush.get('daftungs');
  if (workOrdersInFlight || daftungsInFlight) {
    await Promise.all([workOrdersInFlight, daftungsInFlight].filter(Boolean));
  }

  const run = async () => {
    const keys: SyncedKey[] = ['workOrders', 'daftungs'];
    const revisions = Object.fromEntries(keys.map((key) => [key, sliceRevision.get(key) ?? 0]));
    const payloads = Object.fromEntries(keys.map((key) => [key, usePromotorStore.getState()[key]]));
    const touched = Object.fromEntries(keys.map((key) => [key, Array.from(pendingTouchedKeys.get(key) ?? [])]));
    const deleted = Object.fromEntries(keys.map((key) => [key, Array.from(pendingDeletedKeys.get(key) ?? [])]));
    keys.forEach((key) => { pendingTouchedKeys.delete(key); pendingDeletedKeys.delete(key); });

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      keys.forEach((key) => persistSliceLocally(key, payloads[key], true));
      setStatus('unavailable');
      return;
    }

    try {
      const res = await fetch('/api/state/sync/approval-decision', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workOrders: payloads.workOrders,
          daftungs: payloads.daftungs,
          baseVersions: { workOrders: serverVersions.workOrders, daftungs: serverVersions.daftungs },
          touchedKeys: { workOrders: touched.workOrders, daftungs: touched.daftungs },
          deletedKeys: { workOrders: deleted.workOrders, daftungs: deleted.daftungs },
        }),
      });
      const json = await res.json().catch(() => ({})) as {
        success?: boolean;
        message?: string;
        conflict?: boolean;
        data?: Partial<StoreState>;
        latestData?: Partial<StoreState>;
        versions?: Record<string, number>;
        latestVersions?: Record<string, number>;
      };

      if (res.status === 409 && json.conflict && json.latestData) {
        for (const key of keys) {
          const serverPayload = json.latestData[key];
          if (serverPayload === undefined) continue;
          const changedKeys = [...new Set([...(touched[key] || []), ...(deleted[key] || [])])];
          const snapshot = buildConflictSnapshot(key, payloads[key], serverPayload, changedKeys);
          await idbSaveSyncConflict({
            id: `${Date.now()}_${key}_${Math.random().toString(36).slice(2, 7)}`,
            slice: key,
            itemKeys: changedKeys,
            ...snapshot,
            message: json.message || 'Perubahan Approval dan Daftung berbenturan dengan data terbaru.',
            createdAt: Date.now(),
          });
        }
        applyRemotePatch(json.latestData, json.latestVersions);
        usePromotorStore.getState().showToast('⚠️ Keputusan tidak disimpan karena WO atau Daftung berubah. Salinan lokal kedua slice disimpan untuk ditinjau.');
        return;
      }

      if (!res.ok || !json.success || !json.data || !json.versions) {
        for (const key of keys) {
          const touchedSet = ensureSet(pendingTouchedKeys, key);
          (touched[key] || []).forEach((id) => touchedSet.add(id));
          const deletedSet = ensureSet(pendingDeletedKeys, key);
          (deleted[key] || []).forEach((id) => deletedSet.add(id));
          persistSliceLocally(key, payloads[key], true);
        }
        if (res.status >= 400 && res.status < 500) {
          usePromotorStore.getState().showToast(`⚠️ Keputusan belum disimpan: ${json.message || 'periksa kembali data persetujuan.'}`);
        }
        return;
      }

      for (const key of keys) {
        const version = json.versions[key];
        if (typeof version === 'number') serverVersions[key] = version;
      }
      const unchanged = keys.every((key) => (sliceRevision.get(key) ?? 0) === revisions[key]);
      if (unchanged) applyRemotePatch(json.data, json.versions);
      setStatus('live');
    } catch (error) {
      for (const key of keys) {
        const touchedSet = ensureSet(pendingTouchedKeys, key);
        (touched[key] || []).forEach((id) => touchedSet.add(id));
        const deletedSet = ensureSet(pendingDeletedKeys, key);
        (deleted[key] || []).forEach((id) => deletedSet.add(id));
        persistSliceLocally(key, payloads[key], true);
      }
      setStatus('unavailable');
      logOnce(`Sinkronisasi batch Approval gagal: ${String(error)}`);
    }
  };

  approvalBatchInFlight = run();
  try {
    await approvalBatchInFlight;
  } finally {
    approvalBatchInFlight = null;
  }
}

function queueSlice(key: SyncedKey) {
  sliceRevision.set(key, (sliceRevision.get(key) ?? 0) + 1);
  persistSliceLocally(key, usePromotorStore.getState()[key], true);

  const existing = timers.get(key);
  if (existing) clearTimeout(existing);
  timers.set(
    key,
    setTimeout(() => {
      timers.delete(key);
      void flushSlice(key);
    }, DEBOUNCE_MS)
  );
}

function queueApprovalDecisionBatch() {
  const keys: SyncedKey[] = ['workOrders', 'daftungs'];
  for (const key of keys) {
    sliceRevision.set(key, (sliceRevision.get(key) ?? 0) + 1);
    persistSliceLocally(key, usePromotorStore.getState()[key], true);
    const existing = timers.get(key);
    if (existing) clearTimeout(existing);
  }
  const timer = setTimeout(() => {
    keys.forEach((key) => timers.delete(key));
    void flushApprovalDecisionBatch();
  }, DEBOUNCE_MS);
  keys.forEach((key) => timers.set(key, timer));
}

async function flushDirtySlices(keys: SyncedKey[]) {
  const uniqueKeys = [...new Set(keys)];
  const batchApproval = usePromotorStore.getState().currentRole === 'Approval' &&
    uniqueKeys.some((key) => key === 'workOrders' || key === 'daftungs');
  if (batchApproval) {
    await flushApprovalDecisionBatch();
    await Promise.all(uniqueKeys.filter((key) => key !== 'workOrders' && key !== 'daftungs').map((key) => flushSlice(key)));
    return;
  }
  await Promise.all(uniqueKeys.map((key) => flushSlice(key)));
}

/** Tulis segera semua slice yang masih mengantre (dipanggil saat refresh / unload). */
export function flushPendingNow(isUnload = false) {
  const keys = [...timers.keys()];
  for (const t of timers.values()) clearTimeout(t);
  timers.clear();
  if (usePromotorStore.getState().currentRole === 'Approval' && keys.some((key) => key === 'workOrders' || key === 'daftungs')) {
    void flushApprovalDecisionBatch();
    void Promise.all(keys.filter((key) => key !== 'workOrders' && key !== 'daftungs').map((key) => flushSlice(key, { isUnload })));
  } else {
    keys.forEach((key) => void flushSlice(key, { isUnload }));
  }
}

/** Flush semua antrean (termasuk slice dirty saat offline) dan tunggu selesai. */
export async function flushPendingAndWait() {
  for (const t of timers.values()) clearTimeout(t);
  timers.clear();

  await uploadOfflineMediaAndPatchStore();

  const keysToFlush = new Set<SyncedKey>([
    ...Array.from(dirtySet),
    ...SYNCED_KEYS.filter((k) => isDirty(k)),
  ]);
  await Promise.allSettled([
    flushDirtySlices([...keysToFlush]),
    ...Array.from(inFlightFlush.values()),
  ]);
}

/** Hapus seluruh cache IndexedDB & LocalStorage saat logout / reset. */
export async function clearLocalSyncCache() {
  dirtySet.clear();
  if (typeof window !== 'undefined') {
    try {
      for (const key of SYNCED_KEYS) {
        localStorage.removeItem(`${STORAGE_PREFIX}${key}`);
        localStorage.removeItem(`${DIRTY_PREFIX}${key}`);
      }
      localStorage.removeItem('promotor_pln_sync_owner_v1');
    } catch {
      // abaikan
    }
  }
  await Promise.allSettled([idbClearAllSlices(), idbClearAllOfflineMedia(), idbClearSyncConflicts()]);
}

/** Unggah antrean foto offline, flush seluruh perubahan lokal, lalu tarik state terbaru dari PostgreSQL. */
export async function syncNowAndReload(): Promise<boolean> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return false;
  }

  // 1. Promosikan draf survey offline bila ada
  const offlineDrafts = (usePromotorStore.getState().surveys || []).filter((s) => s.isOfflineDraft);
  if (offlineDrafts.length > 0) {
    usePromotorStore.getState().syncAllOfflineSurveys();
  }

  // 2. Unggah foto/TTD yang diambil saat blankspot ke server VPS
  await uploadOfflineMediaAndPatchStore();

  // 3. Dorong seluruh slice yang berubah (dirty) ke PostgreSQL
  for (const t of timers.values()) clearTimeout(t);
  timers.clear();
  const allDirty = SYNCED_KEYS.filter((k) => isDirty(k));
  await flushDirtySlices(allDirty);

  // 4. Tarik state terbaru dari PostgreSQL (kecuali jika masih ada slice yang gagal ter-flush)
  try {
    const res = await fetch('/api/state/bootstrap', { cache: 'no-store' });
    const json = (await res.json()) as {
      success?: boolean;
      data?: Record<string, unknown>;
      versions?: Record<string, number>;
    };
    if (!res.ok || !json.success || !json.data) return false;
    const patch: Partial<StoreState> = {};
    for (const key of SYNCED_KEYS) {
      if (isDirty(key)) continue;
      if (json.data[key] !== undefined) {
        (patch as Record<string, unknown>)[key] = json.data[key];
      }
    }
    applyRemotePatch(patch, json.versions);
    setStatus('live');
    await refreshOfflineCounts();
    const hasPendingSlices = SYNCED_KEYS.some((key) => isDirty(key));
    return !hasPendingSlices && getOfflineSyncStats().conflictCount === 0;
  } catch {
    return false;
  }
}

/** Dipanggil otomatis saat sinyal internet kembali aktif setelah keluar dari area blankspot. */
async function handleNetworkReconnected() {
  if (!started || reconnectingInFlight) return;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;
  reconnectingInFlight = true;

  try {
    const uploadedCount = await uploadOfflineMediaAndPatchStore();

    const allDirty = SYNCED_KEYS.filter((k) => isDirty(k));
    if (allDirty.length > 0) {
      await flushDirtySlices(allDirty);
    }

    await pollRemoteUpdates();
    await refreshOfflineCounts();

    if (uploadedCount > 0) {
      try {
        usePromotorStore
          .getState()
          .showToast(`✓ Sinyal kembali: ${uploadedCount} foto offline & data lapangan berhasil disinkronkan ke server!`);
      } catch {
        // abaikan
      }
    }
  } finally {
    reconnectingInFlight = false;
  }
}

/** Auto-refresh ringan antar perangkat: cek versi dulu, tarik hanya slice yang berubah. */
async function pollRemoteUpdates() {
  if (!started || pollInFlight) return;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;
  if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
  const now = Date.now();
  if (now - lastPollAt < 4_000) return;
  lastPollAt = now;
  pollInFlight = true;

  try {
    const verRes = await fetch('/api/state/versions', { cache: 'no-store' });
    if (verRes.status === 401) {
      resetDbSync();
      return;
    }
    if (!verRes.ok) return;
    const verJson = (await verRes.json()) as { success?: boolean; versions?: Record<string, number> };
    if (!verJson.success || !verJson.versions) return;

    const staleKeys = SYNCED_KEYS.filter((k) => {
      const remoteV = verJson.versions?.[k];
      const localV = serverVersions[k] ?? 0;
      if (typeof remoteV !== 'number' || remoteV <= localV) return false;
      if (isDirty(k) || timers.has(k) || inFlightFlush.has(k)) return false;
      return true;
    });

    if (staleKeys.length === 0) return;

    const bootRes = await fetch(`/api/state/bootstrap?slices=${staleKeys.join(',')}`, {
      cache: 'no-store',
    });
    if (!bootRes.ok) return;
    const bootJson = (await bootRes.json()) as {
      success?: boolean;
      data?: Record<string, unknown>;
      versions?: Record<string, number>;
    };
    if (!bootJson.success || !bootJson.data) return;

    const patch: Partial<StoreState> = {};
    for (const k of staleKeys) {
      if (bootJson.data[k] !== undefined && !isDirty(k) && !timers.has(k) && !inFlightFlush.has(k)) {
        (patch as Record<string, unknown>)[k] = bootJson.data[k];
      }
    }
    if (Object.keys(patch).length > 0) {
      applyRemotePatch(patch, bootJson.versions);
    }
    setStatus('live');
  } catch {
    // Abaikan error sementara saat polling background
  } finally {
    pollInFlight = false;
  }
}

function looksEmpty(remote: Record<string, unknown>): boolean {
  const probe = ['surveys', 'stocks', 'contracts', 'vendors', 'supervisors'];
  return probe.every((k) => {
    const v = remote[k];
    return Array.isArray(v) && v.length === 0;
  });
}

export async function startDbSync() {
  if (started) return;
  started = true;
  setStatus('hydrating');

  const onUnload = () => flushPendingNow(true);
  const onFocus = () => void pollRemoteUpdates();
  const onOnline = () => void handleNetworkReconnected();
  const onVisibility = () => {
    if (document.visibilityState === 'visible') void pollRemoteUpdates();
  };

  window.addEventListener('beforeunload', onUnload);
  window.addEventListener('pagehide', onUnload);
  window.addEventListener('focus', onFocus);
  window.addEventListener('online', onOnline);
  document.addEventListener('visibilitychange', onVisibility);
  listenersCleanup = () => {
    window.removeEventListener('beforeunload', onUnload);
    window.removeEventListener('pagehide', onUnload);
    window.removeEventListener('focus', onFocus);
    window.removeEventListener('online', onOnline);
    document.removeEventListener('visibilitychange', onVisibility);
  };

  // 1. Pulihkan SELURUH slice terakhir dari IndexedDB (+ fallback LocalStorage)
  //    sehingga walau aplikasi dibuka ulang tanpa sinyal di hutan, data lengkap tetap termuat.
  try {
    const idbRecords = await idbGetAllSlices();
    const idbMap = new Map(idbRecords.map((r) => [r.key, r]));
    const localPatch: Partial<StoreState> = {};

    for (const key of SYNCED_KEYS) {
      const rec = idbMap.get(key);
      if (rec && rec.payload !== undefined) {
        (localPatch as Record<string, unknown>)[key] = rec.payload;
        if (rec.dirty) {
          dirtySet.add(key);
          if (rec.touchedKeys?.length) {
            const tSet = ensureSet(pendingTouchedKeys, key);
            rec.touchedKeys.forEach((id) => tSet.add(id));
          }
          if (rec.deletedKeys?.length) {
            const dSet = ensureSet(pendingDeletedKeys, key);
            rec.deletedKeys.forEach((id) => dSet.add(id));
          }
          if (key === 'audits') {
            if (rec.appendAudits?.length) {
              pendingAppendAudits = [...rec.appendAudits, ...pendingAppendAudits];
            }
            if (rec.replaceAllAudits) {
              pendingAuditReplaceAll = true;
            }
          }
        }
        continue;
      }

      const legacyCached = loadLegacyLocalBackup(key);
      if (legacyCached !== null) {
        (localPatch as Record<string, unknown>)[key] = legacyCached;
        if (isDirty(key)) dirtySet.add(key);
      }
    }

    if (Object.keys(localPatch).length > 0) {
      applyingRemote = true;
      usePromotorStore.setState(localPatch);
      applyingRemote = false;
    }
    await refreshOfflineCounts();
  } catch {
    // Lewati jika local recovery gagal
  }

  // Write-through otomatis dengan pelacakan delta per record
  unsubscribeStore = usePromotorStore.subscribe((state, prev) => {
    if (applyingRemote) return;
    const changed = SYNCED_KEYS.filter((key) => state[key] !== prev[key]);
    const hasApprovalDecision = state.currentRole === 'Approval' && changed.some((key) => key === 'workOrders' || key === 'daftungs');
    for (const key of changed) recordDelta(key, state[key], prev[key]);
    if (hasApprovalDecision) {
      queueApprovalDecisionBatch();
      changed.filter((key) => key !== 'workOrders' && key !== 'daftungs').forEach(queueSlice);
    } else {
      changed.forEach(queueSlice);
    }
  });

  // Jika sedang offline saat aplikasi dibuka, cukup gunakan data IndexedDB lokal & tunggu sinyal
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    setStatus('unavailable');
    return;
  }

  // Unggah foto offline yang mungkin tertunda dari sesi sebelumnya sebelum hidrasi
  await uploadOfflineMediaAndPatchStore();

  // 2. Hidrasi database PostgreSQL
  let remote: Record<string, unknown> | null = null;
  let remoteVersions: Record<string, number> | undefined;
  try {
    const res = await fetch('/api/state/bootstrap', { cache: 'no-store' });
    if (res.status === 401) {
      resetDbSync();
      return;
    }
    const json = (await res.json()) as {
      success?: boolean;
      data?: Record<string, unknown>;
      versions?: Record<string, number>;
    };
    if (res.ok && json.success && json.data) {
      remote = json.data;
      remoteVersions = json.versions;
    } else if (res.status === 503) {
      setStatus('unavailable');
      return;
    }
  } catch (err) {
    logOnce(`Database tidak terjangkau saat hidrasi: ${String(err)}`);
    setStatus('unavailable');
    return;
  }

  // Database masih kosong: muat seed sekali saja, lalu baca ulang
  if (remote && looksEmpty(remote)) {
    try {
      await fetch('/api/admin/seed', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ifEmpty: true }),
      });
      const again = await fetch('/api/state/bootstrap', { cache: 'no-store' });
      const json2 = (await again.json()) as {
        success?: boolean;
        data?: Record<string, unknown>;
        versions?: Record<string, number>;
      };
      if (json2.success && json2.data) {
        remote = json2.data;
        remoteVersions = json2.versions;
      }
    } catch (err) {
      logOnce(`Gagal memuat seed ke database: ${String(err)}`);
    }
  }

  if (remote) {
    const patch: Partial<StoreState> = {};
    const dirtyKeys: SyncedKey[] = [];
    for (const key of SYNCED_KEYS) {
      if (typeof remoteVersions?.[key] === 'number') {
        serverVersions[key] = remoteVersions[key];
      }
      if (isDirty(key)) {
        dirtyKeys.push(key);
        continue;
      }
      if (remote[key] !== undefined) {
        if ((key === 'penyulangs' || key === 'ulps') && Array.isArray(remote[key]) && remote[key].length === 0) {
          const currentUser = usePromotorStore.getState().currentUser;
          if (canRoleWriteSlice(currentUser?.role || usePromotorStore.getState().currentRole, key, currentUser?.modulePermissions)) {
            dirtyKeys.push(key);
            continue;
          }
        }
        (patch as Record<string, unknown>)[key] = remote[key];
        persistSliceLocally(key, remote[key], false);
      }
    }
    applyingRemote = true;
    usePromotorStore.setState(patch);
    applyingRemote = false;
    setStatus('live');
    if (usePromotorStore.getState().currentRole === 'Approval' && dirtyKeys.some((key) => key === 'workOrders' || key === 'daftungs')) {
      void flushApprovalDecisionBatch();
      dirtyKeys.filter((key) => key !== 'workOrders' && key !== 'daftungs').forEach((key) => void flushSlice(key));
    } else {
      dirtyKeys.forEach((k) => void flushSlice(k));
    }
  }

  // 3. Jalankan auto-refresh polling ringan antar perangkat
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = setInterval(() => {
    void pollRemoteUpdates();
  }, POLL_INTERVAL_MS);
}

/** Buang semua antrian tulis -- dipakai saat komponen dilepas. */
export function cancelPendingSync() {
  for (const t of timers.values()) clearTimeout(t);
  timers.clear();
}

/** Reset listener sinkronisasi & polling saat logout atau sesi berakhir. */
export function resetDbSync() {
  cancelPendingSync();
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
  if (unsubscribeStore) {
    unsubscribeStore();
    unsubscribeStore = null;
  }
  if (listenersCleanup) {
    listenersCleanup();
    listenersCleanup = null;
  }
  pendingTouchedKeys.clear();
  pendingDeletedKeys.clear();
  pendingAppendAudits = [];
  pendingAuditReplaceAll = false;
  for (const k of SYNCED_KEYS) delete serverVersions[k];
  started = false;
  setStatus('off');
}
