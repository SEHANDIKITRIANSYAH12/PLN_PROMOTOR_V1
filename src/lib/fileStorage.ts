import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';

export const ALLOWED_CATEGORIES = new Set([
  'survey',
  'tug9',
  'receipt',
  'tug10',
  'progress',
  'signatures',
  'general',
]);

export function getUploadRootDir(): string {
  const custom = (process.env.UPLOAD_DIR || '').trim();
  if (custom) return path.resolve(custom);
  return path.resolve(process.cwd(), 'storage', 'uploads');
}

export function detectImageTypeFromBytes(buf: Buffer): { mime: string; ext: string } | null {
  if (buf.length < 12) return null;
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { mime: 'image/jpeg', ext: 'jpg' };
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return { mime: 'image/png', ext: 'png' };
  }
  // WEBP: RIFF....WEBP
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { mime: 'image/webp', ext: 'webp' };
  }
  return null;
}

export function sanitizeCategory(raw: unknown): string {
  const s = typeof raw === 'string' ? raw.trim().toLowerCase() : 'general';
  return ALLOWED_CATEGORIES.has(s) ? s : 'general';
}

export async function saveUploadedImage(buffer: Buffer, categoryRaw: unknown) {
  const detected = detectImageTypeFromBytes(buffer);
  if (!detected) {
    throw new Error('Format file harus berupa gambar JPEG, PNG, atau WebP yang valid.');
  }
  const category = sanitizeCategory(categoryRaw);
  const now = new Date();
  const monthDir = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const filename = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}.${detected.ext}`;

  const root = getUploadRootDir();
  const targetDir = path.join(root, category, monthDir);
  await fs.mkdir(targetDir, { recursive: true });
  const fullPath = path.join(targetDir, filename);
  await fs.writeFile(fullPath, buffer);

  return {
    url: `/api/files/${category}/${monthDir}/${filename}`,
    mimeType: detected.mime,
    size: buffer.length,
  };
}
