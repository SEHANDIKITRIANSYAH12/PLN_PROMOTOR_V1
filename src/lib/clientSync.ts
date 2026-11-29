import { usePromotorStore } from '@/store/usePromotorStore';

// ============================================================================
//  SINKRONISASI STATE <-> DATABASE & LOCAL STORAGE (HYBRID RESILIENT)
//
//  Alur:
//    1. Browser dibuka -> Muat cache darurat dari LocalStorage (jika ada).
//    2. Hidrasi database -> GET /api/state/bootstrap -> satukan data dari PostgreSQL.
//    3. Store dipantau lewat subscribe() -> Simpan ke LocalStorage seketika (0ms),
//       lalu jadwalkan sinkronisasi ke PostgreSQL (debounce 600ms).
//    4. Mendukung flush instan (`flushSyncNow`) saat user membuat data penting (Survey, WO)
//       agar data tidak pernah hilang walau browser langsung di-refresh.
// ============================================================================

/** Slice yang ikut disimpan. UI state (peranan, halaman aktif, toast) tidak. */
export const SYNCED_KEYS = [
  'surveys', 'daftungs', 'workOrders', 'reservationTransactions',
  'vendorPickupTransactions', 'vendors', 'contracts', 'materialContracts',
  'supervisors', 'stocks', 'sweepings', 'audits', 'constructionRules',
  'customKhsPrices', 'materialCodeMap', 'penyulangs', 'ulps',
] as const;

const DEBOUNCE_MS = 600;
const STORAGE_PREFIX = 'promotor_pln_slice_';

type StoreState = ReturnType<typeof usePromotorStore.getState>;
export type SyncedKey = (typeof SYNCED_KEYS)[number];

let started = false;
let applyingRemote = false;
let failureLogged = false;
const timers = new Map<SyncedKey, ReturnType<typeof setTimeout>>();
const sliceRevision = new Map<SyncedKey, number>();
const inFlightFlush = new Map<SyncedKey, Promise<void>>();
const KEEPALIVE_MAX_BYTES = 60_000;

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
    // addAudit sendiri sedang bermasalah; biarkan senyap.
  }
}

/** Backup instan ke LocalStorage untuk mencegah data hilang saat refresh tiba-tiba */
function saveLocalBackup(key: SyncedKey, payload: unknown) {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(`${STORAGE_PREFIX}${key}`, JSON.stringify(payload));
  } catch {
    // Kuota localStorage penuh atau private browsing, lanjutkan tanpa crash
  }
}

const DIRTY_PREFIX = 'promotor_pln_dirty_';
function setDirty(key: SyncedKey, dirty: boolean) {
  if (typeof window === 'undefined') return;
  try {
    if (dirty) localStorage.setItem(`${DIRTY_PREFIX}${key}`, '1');
    else localStorage.removeItem(`${DIRTY_PREFIX}${key}`);
  } catch {
    // abaikan
  }
}
function isDirty(key: SyncedKey): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return localStorage.getItem(`${DIRTY_PREFIX}${key}`) === '1';
  } catch {
    return false;
  }
}

function loadLocalBackup(key: SyncedKey): unknown | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${key}`);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export async function flushSlice(key: SyncedKey, opts?: { isUnload?: boolean }) {
  // Serialisasi per slice: tunggu flush sebelumnya selesai sebelum mengirim revisi terbaru
  const run = async () => {
    const revAtStart = sliceRevision.get(key) ?? 0;
    const payload = usePromotorStore.getState()[key];
    saveLocalBackup(key, payload);
    const body = JSON.stringify({ slice: key, payload });
    // Batas Fetch keepalive di browser adalah 64 KiB; hanya aktifkan saat unload dan body < 60 KB
    const useKeepalive = Boolean(opts?.isUnload) && body.length < KEEPALIVE_MAX_BYTES;

    try {
      const res = await fetch('/api/state/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
        ...(useKeepalive ? { keepalive: true } : {}),
      });
      if (!res.ok) {
        const detail = await res.text().catch(() => '');
        logOnce(`Sinkronisasi database gagal pada slice ${key} (HTTP ${res.status}) ${detail}`.trim());
        return;
      }
      // Hanya bersihkan dirty flag bila tidak ada perubahan lokal lebih baru selama request berlangsung
      if ((sliceRevision.get(key) ?? 0) === revAtStart) {
        setDirty(key, false);
      }
      failureLogged = false;
      setStatus('live');
    } catch (err) {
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

function queueSlice(key: SyncedKey) {
  sliceRevision.set(key, (sliceRevision.get(key) ?? 0) + 1);
  // Selalu simpan lokal segera (0ms)
  saveLocalBackup(key, usePromotorStore.getState()[key]);
  setDirty(key, true);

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

/**
 * Tulis segera semua slice yang masih mengantre (dipanggil saat refresh / unload).
 */
export function flushPendingNow(isUnload = false) {
  for (const [key, t] of timers) {
    clearTimeout(t);
    void flushSlice(key, { isUnload });
  }
  timers.clear();
}

/** Hapus seluruh cache & dirty flag lokal agar reset database tidak tertimpa data lama. */
export function clearLocalSyncCache() {
  if (typeof window === 'undefined') return;
  try {
    for (const key of SYNCED_KEYS) {
      localStorage.removeItem(`${STORAGE_PREFIX}${key}`);
      localStorage.removeItem(`${DIRTY_PREFIX}${key}`);
    }
  } catch {
    // abaikan
  }
}

/** Flush perubahan pending lalu tarik ulang state terbaru dari PostgreSQL. */
export async function syncNowAndReload(): Promise<boolean> {
  const pendingKeys = Array.from(timers.keys());
  for (const t of timers.values()) {
    clearTimeout(t);
  }
  timers.clear();
  await Promise.all(pendingKeys.map((k) => flushSlice(k)));

  try {
    const res = await fetch('/api/state/bootstrap', { cache: 'no-store' });
    const json = (await res.json()) as { success?: boolean; data?: Record<string, unknown> };
    if (!res.ok || !json.success || !json.data) return false;
    const patch: Partial<StoreState> = {};
    for (const key of SYNCED_KEYS) {
      if (json.data[key] !== undefined) {
        (patch as Record<string, unknown>)[key] = json.data[key];
        saveLocalBackup(key, json.data[key]);
        setDirty(key, false);
      }
    }
    applyingRemote = true;
    usePromotorStore.setState(patch);
    applyingRemote = false;
    setStatus('live');
    return true;
  } catch {
    return false;
  }
}

/** Database dianggap kosong bila seluruh tabel data utama tidak berisi apa pun. */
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

  // Listeners untuk refresh & penutupan tab
  const onUnload = () => flushPendingNow(true);
  window.addEventListener('beforeunload', onUnload);
  window.addEventListener('pagehide', onUnload);

  // 1. Pulihkan cadangan lokal yang belum tersinkronisasi jika ada (Fast Offline Recovery)
  try {
    const localPatch: Partial<StoreState> = {};
    for (const key of SYNCED_KEYS) {
      const cached = loadLocalBackup(key);
      if (cached !== null) {
        (localPatch as Record<string, unknown>)[key] = cached;
      }
    }
    if (Object.keys(localPatch).length > 0) {
      applyingRemote = true;
      usePromotorStore.setState(localPatch);
      applyingRemote = false;
    }
  } catch {
    // Lewati jika local recovery gagal
  }

  // Write-through otomatis (dipasang SEBELUM hidrasi agar perubahan tetap
  // tersimpan ke LocalStorage walau database tidak terjangkau).
  usePromotorStore.subscribe((state, prev) => {
    if (applyingRemote) return;
    for (const key of SYNCED_KEYS) {
      if (state[key] !== prev[key]) {
        queueSlice(key);
      }
    }
  });

  // 2. Hidrasi database PostgreSQL
  let remote: Record<string, unknown> | null = null;
  try {
    const res = await fetch('/api/state/bootstrap', { cache: 'no-store' });
    const json = (await res.json()) as { success?: boolean; data?: Record<string, unknown> };
    if (res.ok && json.success && json.data) remote = json.data;
    else if (res.status === 503) {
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
      const json2 = (await again.json()) as { success?: boolean; data?: Record<string, unknown> };
      if (json2.success && json2.data) remote = json2.data;
    } catch (err) {
      logOnce(`Gagal memuat seed ke database: ${String(err)}`);
    }
  }

  if (remote) {
    const patch: Partial<StoreState> = {};
    const dirtyKeys: SyncedKey[] = [];
    for (const key of SYNCED_KEYS) {
      if (isDirty(key) && loadLocalBackup(key) !== null) {
        // Perubahan lokal belum sempat masuk DB: pertahankan, jangan ditimpa data lama.
        dirtyKeys.push(key);
        continue;
      }
      if (remote[key] !== undefined) {
        if ((key === 'penyulangs' || key === 'ulps') && Array.isArray(remote[key]) && remote[key].length === 0) {
          dirtyKeys.push(key);
          continue;
        }
        (patch as Record<string, unknown>)[key] = remote[key];
        saveLocalBackup(key, remote[key]);
      }
    }
    applyingRemote = true;
    usePromotorStore.setState(patch);
    applyingRemote = false;
    setStatus('live');
    dirtyKeys.forEach((k) => void flushSlice(k));
  }

}

/** Buang semua antrian tulis -- dipakai saat komponen dilepas. */
export function cancelPendingSync() {
  for (const t of timers.values()) clearTimeout(t);
  timers.clear();
}
