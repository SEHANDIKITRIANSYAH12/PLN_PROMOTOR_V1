const SHELL_CACHE = 'promotor-shell-v1';
const FILES_CACHE = 'promotor-files-v1';
const TILES_CACHE = 'promotor-tiles-v1';
const ALL_CACHES = [SHELL_CACHE, FILES_CACHE, TILES_CACHE];
const MAX_TILE_ENTRIES = 200;

const DB_NAME = 'promotor_pln_offline_db';
const DB_VERSION = 1;
const STORE_SLICES = 'slices';
const STORE_MEDIA = 'media';
const STORE_META = 'meta';

function openIdbInSw() {
  return new Promise((resolve) => {
    try {
      const req = self.indexedDB.open(DB_NAME, DB_VERSION);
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
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function serveOfflineMediaFromIdb(id) {
  const db = await openIdbInSw();
  if (!db) {
    return new Response('Offline media DB unavailable', { status: 404 });
  }
  const rec = await new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_MEDIA, 'readonly');
      const req = tx.objectStore(STORE_MEDIA).get(id);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });

  if (!rec || !rec.blob) {
    return new Response('Media offline tidak ditemukan', { status: 404 });
  }

  return new Response(rec.blob, {
    status: 200,
    headers: {
      'Content-Type': rec.mimeType || 'image/jpeg',
      'Cache-Control': 'no-store',
    },
  });
}

async function trimCache(cacheName, maxItems) {
  try {
    const cache = await caches.open(cacheName);
    const keys = await cache.keys();
    if (keys.length > maxItems) {
      const excess = keys.length - maxItems;
      for (let i = 0; i < excess; i += 1) {
        await cache.delete(keys[i]);
      }
    }
  } catch {
    // abaikan
  }
}

function fetchWithTimeout(request, timeoutMs) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Network timeout')), timeoutMs);
    fetch(request)
      .then((res) => {
        clearTimeout(timer);
        resolve(res);
      })
      .catch((err) => {
        clearTimeout(timer);
        reject(err);
      });
  });
}

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) =>
      Promise.allSettled([
        cache.add('/'),
        cache.add('/Logo_PLN.png'),
        cache.add('/manifest.json'),
      ])
    )
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(
        names.filter((n) => !ALL_CACHES.includes(n)).map((n) => caches.delete(n))
      );
      await self.clients.claim();
    })()
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  // 1. Foto / TTD lokal di IndexedDB (/api/offline-media/<id>)
  if (url.origin === self.location.origin && url.pathname.startsWith('/api/offline-media/')) {
    const id = decodeURIComponent(url.pathname.slice('/api/offline-media/'.length));
    event.respondWith(serveOfflineMediaFromIdb(id));
    return;
  }

  // 2. Lewati HMR dev Next.js & endpoint API data (kecuali foto /api/files/)
  if (url.origin === self.location.origin) {
    if (
      url.pathname.startsWith('/_next/webpack-hmr') ||
      url.pathname.startsWith('/__nextjs') ||
      (url.pathname.startsWith('/api/') && !url.pathname.startsWith('/api/files/'))
    ) {
      return;
    }

    // 3. Foto yang sudah tersimpan di server (/api/files/*): Cache-First agar tetap tampil di hutan
    if (url.pathname.startsWith('/api/files/')) {
      event.respondWith(
        (async () => {
          const cache = await caches.open(FILES_CACHE);
          const cached = await cache.match(request);
          if (cached) return cached;
          try {
            const res = await fetch(request);
            if (res.ok) {
              cache.put(request, res.clone());
            }
            return res;
          } catch {
            return new Response('', { status: 404 });
          }
        })()
      );
      return;
    }

    // 4. Navigasi Halaman Utama (tutup/buka browser atau refresh saat blankspot)
    if (request.mode === 'navigate') {
      event.respondWith(
        (async () => {
          const cache = await caches.open(SHELL_CACHE);
          try {
            const res = await fetchWithTimeout(request, 3500);
            if (res.ok) {
              cache.put(request, res.clone());
              cache.put('/', res.clone());
            }
            return res;
          } catch {
            const matched = (await cache.match(request)) || (await cache.match('/'));
            if (matched) return matched;
            return new Response(
              '<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>PROMOTOR Offline</title></head><body style="font-family:sans-serif;padding:24px;text-align:center"><h2>Mode Offline</h2><p>Buka aplikasi sekali saat ada sinyal agar halaman tersimpan di perangkat.</p></body></html>',
              { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
            );
          }
        })()
      );
      return;
    }

    // 5. Aset Statis JS/CSS/Font/Gambar Next.js: Network-First + Cache Fallback
    // (Aman untuk `next dev` maupun `next start` dan tetap berjalan 100% saat offline)
    event.respondWith(
      (async () => {
        const cache = await caches.open(SHELL_CACHE);
        try {
          const res = await fetch(request);
          if (res.ok && res.type === 'basic') {
            cache.put(request, res.clone());
          }
          return res;
        } catch {
          const cached = await cache.match(request);
          if (cached) return cached;
          return new Response('', { status: 503 });
        }
      })()
    );
    return;
  }

  // 6. Ubin Peta & Ikon Leaflet Eksternal (ArcGIS / OpenStreetMap / unpkg)
  if (
    url.hostname.includes('arcgisonline.com') ||
    url.hostname.includes('openstreetmap.org') ||
    url.hostname.includes('unpkg.com')
  ) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(TILES_CACHE);
        const cached = await cache.match(request);
        if (cached) return cached;
        try {
          const res = await fetch(request);
          if (res.ok) {
            await cache.put(request, res.clone());
            void trimCache(TILES_CACHE, MAX_TILE_ENTRIES);
          }
          return res;
        } catch {
          return new Response('', { status: 503 });
        }
      })()
    );
  }
});
