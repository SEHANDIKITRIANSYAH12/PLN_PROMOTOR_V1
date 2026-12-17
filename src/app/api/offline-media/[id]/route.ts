import { NextResponse } from 'next/server';

/**
 * Fallback apabila request /api/offline-media/[id] masuk ke server sebelum Service Worker aktif.
 * Saat Service Worker aktif, request ini langsung dijawab dari IndexedDB perangkat pengguna.
 */
export async function GET() {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300" viewBox="0 0 400 300"><rect width="400" height="300" fill="#f1f5f9"/><text x="200" y="150" text-anchor="middle" fill="#64748b" font-family="sans-serif" font-size="13">Memuat foto lokal perangkat...</text></svg>`;
  return new NextResponse(svg, {
    status: 200,
    headers: {
      'Content-Type': 'image/svg+xml',
      'Cache-Control': 'no-store',
    },
  });
}
