import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import {
  buildSessionCookieOptions,
  ensureSeedUsersInDb,
  isDevAuthMode,
  isLoopbackRequestUrl,
  SESSION_COOKIE_NAME,
  signSessionToken,
  toPublicUserWithPermissions,
} from '@/lib/auth';
import type { Role } from '@/types';

/**
 * Endpoint simulasi ganti role — HANYA aktif saat mode development (localhost).
 * Di production selalu mengembalikan 403 Forbidden.
 */
export async function POST(req: Request) {
  if (!isDevAuthMode() || !isLoopbackRequestUrl(req.url)) {
    return NextResponse.json(
      { success: false, message: 'Simulasi role dinonaktifkan pada mode production.' },
      { status: 403 }
    );
  }

  let body: { userId?: unknown };
  try {
    body = (await req.json()) as { userId?: unknown };
  } catch {
    return NextResponse.json({ success: false, message: 'Format request tidak valid.' }, { status: 400 });
  }

  const userId = typeof body.userId === 'string' ? body.userId.trim() : '';
  if (!userId) {
    return NextResponse.json({ success: false, message: 'userId wajib diisi.' }, { status: 400 });
  }

  await ensureSeedUsersInDb();
  const dbUser = await prisma.user.findUnique({ where: { id: userId } });
  if (!dbUser || dbUser.status !== 'AKTIF') {
    return NextResponse.json({ success: false, message: 'Akun simulasi tidak ditemukan atau nonaktif.' }, { status: 404 });
  }

  const token = signSessionToken({
    userId: dbUser.id,
    username: dbUser.username,
    role: dbUser.role as Role,
  });

  const res = NextResponse.json({ success: true, user: await toPublicUserWithPermissions(dbUser) });
  res.cookies.set(SESSION_COOKIE_NAME, token, buildSessionCookieOptions());
  return res;
}
