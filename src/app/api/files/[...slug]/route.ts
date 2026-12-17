import fs from 'fs/promises';
import path from 'path';
import { NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth';
import { detectImageTypeFromBytes, getUploadRootDir } from '@/lib/fileStorage';

export async function GET(_req: Request, context: { params: Promise<{ slug: string[] }> }) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
    }
  } catch {
    return NextResponse.json({ success: false, message: 'Service Unavailable' }, { status: 503 });
  }

  const { slug } = await context.params;
  if (!Array.isArray(slug) || slug.length === 0) {
    return NextResponse.json({ success: false, message: 'Path file tidak valid.' }, { status: 400 });
  }

  // Cegah path traversal (../, karakter aneh, dsb.)
  for (const seg of slug) {
    if (!seg || seg === '.' || seg === '..' || !/^[a-zA-Z0-9._-]+$/.test(seg)) {
      return NextResponse.json({ success: false, message: 'Path file ditolak.' }, { status: 400 });
    }
  }

  const root = getUploadRootDir();
  const resolved = path.resolve(root, ...slug);
  if (!resolved.startsWith(root + path.sep)) {
    return NextResponse.json({ success: false, message: 'Path file di luar direktori upload.' }, { status: 403 });
  }

  try {
    const data = await fs.readFile(resolved);
    const detected = detectImageTypeFromBytes(data);
    const contentType = detected?.mime || 'application/octet-stream';

    return new NextResponse(new Uint8Array(data), {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Content-Length': String(data.length),
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'private, max-age=86400',
      },
    });
  } catch {
    return NextResponse.json({ success: false, message: 'File tidak ditemukan.' }, { status: 404 });
  }
}
