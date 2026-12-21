'use client';

import {
  OFFLINE_MEDIA_PREFIX,
  idbDeleteOfflineMedia,
  idbGetAllOfflineMedia,
  idbSaveOfflineMedia,
  setUploadingMediaFlag,
} from './offlineDb';

export type UploadCategory = 'survey' | 'tug9' | 'receipt' | 'tug10' | 'progress' | 'signatures' | 'general';

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Gagal membaca data gambar'));
    reader.readAsDataURL(blob);
  });
}

async function ensureServiceWorkerControl(maxWaitMs = 300): Promise<boolean> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return false;
  if (navigator.serviceWorker.controller) return true;

  return new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => {
      resolve(Boolean(navigator.serviceWorker.controller));
    }, maxWaitMs);

    navigator.serviceWorker.ready
      .then(() => {
        clearTimeout(timer);
        resolve(Boolean(navigator.serviceWorker.controller));
      })
      .catch(() => {
        clearTimeout(timer);
        resolve(false);
      });
  });
}

async function storeOfflineFallbackMedia(
  blob: Blob,
  category: UploadCategory,
  filename: string
): Promise<string> {
  const swReady = await ensureServiceWorkerControl();
  if (swReady) {
    const offlineUrl = await idbSaveOfflineMedia(blob, category, filename);
    if (offlineUrl) return offlineUrl;
  }
  return blobToDataUrl(blob);
}

/**
 * Kompres foto dari HP/kamera di browser sebelum diunggah ke server VPS:
 * - Resize proporsional maksimal 1400px (sisi terpanjang)
 * - Turunkan kualitas bertahap bila hasil masih di atas target 400 KB
 */
export async function compressImageFile(
  file: File,
  opts?: { maxDimension?: number; quality?: number; targetBytes?: number }
): Promise<{ blob: Blob; filename: string }> {
  const maxDim = opts?.maxDimension ?? 1400;
  const quality = opts?.quality ?? 0.78;
  const targetBytes = opts?.targetBytes ?? 400 * 1024;

  // Pertahankan PNG/WebP bila ukurannya sudah kecil (< 180 KB)
  if ((file.type === 'image/png' || file.type === 'image/webp') && file.size <= 180 * 1024) {
    return { blob: file, filename: file.name };
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('File gambar tidak dapat dibaca.'));
      el.src = objectUrl;
    });

    const w = img.naturalWidth || img.width;
    const h = img.height || img.naturalHeight;
    if (!w || !h) {
      return { blob: file, filename: file.name };
    }

    const scale = Math.min(1, maxDim / Math.max(w, h));
    const targetW = Math.max(1, Math.round(w * scale));
    const targetH = Math.max(1, Math.round(h * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return { blob: file, filename: file.name };

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(img, 0, 0, targetW, targetH);

    let compressed = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/jpeg', quality)
    );
    if (!compressed) return { blob: file, filename: file.name };

    // Kebanyakan foto langsung menjadi ratusan KB. Foto bertekstur tinggi
    // dikompres bertahap agar tetap jelas tanpa menyimpan file multi-MB.
    for (const nextQuality of [0.68, 0.58, 0.5]) {
      if (compressed.size <= targetBytes) break;
      const next = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/jpeg', nextQuality)
      );
      if (next) compressed = next;
    }

    const baseName = file.name.replace(/\.[^/.]+$/, '') || 'photo';
    return { blob: compressed, filename: `${baseName}.jpg` };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Mengompres gambar lalu mengunggahnya ke VPS (/api/upload), mengembalikan URL ringan (/api/files/...).
 * Jika browser sedang offline / blankspot, menyimpan Blob terkompresi di antrean IndexedDB (/api/offline-media/...)
 * sehingga sanggup menampung puluhan hingga ratusan foto lapangan tanpa membebani memori JSON.
 */
export async function uploadImageToServer(
  file: File,
  category: UploadCategory
): Promise<{ url: string; usedOfflineFallback: boolean }> {
  const { blob, filename } = await compressImageFile(file);

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    const url = await storeOfflineFallbackMedia(blob, category, filename);
    return { url, usedOfflineFallback: true };
  }

  try {
    const formData = new FormData();
    formData.append('file', new File([blob], filename, { type: blob.type || 'image/jpeg' }));
    formData.append('category', category);

    const res = await fetch('/api/upload', { method: 'POST', body: formData });
    const json = (await res.json().catch(() => ({}))) as {
      success?: boolean;
      url?: string;
      message?: string;
    };

    if (res.ok && json.success && json.url) {
      return { url: json.url, usedOfflineFallback: false };
    }

    if (res.status === 400 || res.status === 401 || res.status === 403) {
      throw new Error(json.message || 'Gagal mengunggah foto ke server.');
    }

    // Fallback ke IndexedDB bila server/jaringan sementara tidak terjangkau
    const url = await storeOfflineFallbackMedia(blob, category, filename);
    return { url, usedOfflineFallback: true };
  } catch (err) {
    if (err instanceof Error && (err.message.includes('Format') || err.message.includes('batas') || err.message.includes('login'))) {
      throw err;
    }
    const url = await storeOfflineFallbackMedia(blob, category, filename);
    return { url, usedOfflineFallback: true };
  }
}

/**
 * Mengubah tanda tangan menjadi WebP transparan ukuran kecil sebelum diunggah,
 * dengan fallback PNG jika browser tidak mendukung WebP dan antrean IndexedDB saat offline.
 */
export async function uploadSignatureCanvas(canvas: HTMLCanvasElement): Promise<string> {
  const webpBlob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((b) => resolve(b), 'image/webp', 0.82)
  );
  const blob = webpBlob?.type === 'image/webp'
    ? webpBlob
    : await new Promise<Blob | null>((resolve) => canvas.toBlob((b) => resolve(b), 'image/png'));
  if (!blob) return canvas.toDataURL('image/png');

  const extension = blob.type === 'image/webp' ? 'webp' : 'png';
  const filename = `ttd-${Date.now()}.${extension}`;
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return storeOfflineFallbackMedia(blob, 'signatures', filename);
  }

  try {
    const formData = new FormData();
    formData.append('file', new File([blob], filename, { type: blob.type }));
    formData.append('category', 'signatures');

    const res = await fetch('/api/upload', { method: 'POST', body: formData });
    const json = (await res.json().catch(() => ({}))) as { success?: boolean; url?: string };
    if (res.ok && json.success && json.url) {
      return json.url;
    }
  } catch {
    // Lanjut ke fallback IndexedDB
  }
  return storeOfflineFallbackMedia(blob, 'signatures', filename);
}

let flushMediaPromise: Promise<Map<string, string>> | null = null;

/**
 * Mengunggah seluruh foto/TTD yang tersimpan di IndexedDB saat offline ke server (/api/upload),
 * lalu mengembalikan peta `offlineUrl -> serverUrl` agar state aplikasi langsung diperbarui.
 */
export async function flushOfflineMediaQueue(): Promise<Map<string, string>> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return new Map();
  }
  if (flushMediaPromise) return flushMediaPromise;

  flushMediaPromise = (async () => {
    const resolvedMap = new Map<string, string>();
    const items = await idbGetAllOfflineMedia();
    if (items.length === 0) return resolvedMap;

    setUploadingMediaFlag(true);
    try {
      for (const item of items) {
        if (typeof navigator !== 'undefined' && !navigator.onLine) break;
        try {
          const formData = new FormData();
          formData.append(
            'file',
            new File([item.blob], item.filename, { type: item.mimeType || 'image/jpeg' })
          );
          formData.append('category', item.category || 'general');

          const res = await fetch('/api/upload', { method: 'POST', body: formData });
          const json = (await res.json().catch(() => ({}))) as {
            success?: boolean;
            url?: string;
          };

          if (res.ok && json.success && json.url) {
            resolvedMap.set(`${OFFLINE_MEDIA_PREFIX}${item.id}`, json.url);
            await idbDeleteOfflineMedia(item.id);
          } else if (res.status === 401) {
            // Sesi perlu diperbarui dulu sebelum lanjut unggah
            break;
          }
        } catch {
          // Berhenti sementara bila jaringan kembali terputus di tengah jalan
          break;
        }
      }
    } finally {
      setUploadingMediaFlag(false);
    }

    return resolvedMap;
  })();

  try {
    return await flushMediaPromise;
  } finally {
    flushMediaPromise = null;
  }
}
