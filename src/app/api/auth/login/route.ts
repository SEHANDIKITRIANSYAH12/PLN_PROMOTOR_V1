import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import {
  buildSessionCookieOptions,
  ensureSeedUsersInDb,
  SESSION_COOKIE_NAME,
  signSessionToken,
  toPublicUserWithPermissions,
  verifyPassword,
} from '@/lib/auth';
import type { Role } from '@/types';
import { clearFailedLogin, getLoginRateLimit, recordFailedLogin } from '@/lib/loginRateLimit';

export async function POST(req: Request) {
  let body: { username?: unknown; password?: unknown };
  try {
    body = (await req.json()) as { username?: unknown; password?: unknown };
  } catch {
    return NextResponse.json({ success: false, message: 'Format request tidak valid.' }, { status: 400 });
  }

  const username = typeof body.username === 'string' ? body.username.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';

  if (!username || !password) {
    return NextResponse.json(
      { success: false, message: 'Username dan password wajib diisi.' },
      { status: 400 }
    );
  }

  const address = (req.headers.get('x-real-ip') || 'unknown').trim();
  const retryAfter = getLoginRateLimit(username, address);
  if (retryAfter > 0) {
    return NextResponse.json({ success: false, message: 'Terlalu banyak percobaan login. Coba kembali beberapa saat lagi.' }, { status: 429, headers: { 'Retry-After': String(retryAfter) } });
  }

  try {
    await ensureSeedUsersInDb();

    const dbUser = await prisma.user.findUnique({ where: { username } });
    if (!dbUser || !verifyPassword(password, dbUser.passwordHash)) {
      recordFailedLogin(username, address);
      return NextResponse.json(
        { success: false, message: 'Username atau password salah.' },
        { status: 401 }
      );
    }
    clearFailedLogin(username, address);

    if (dbUser.status !== 'AKTIF') {
      return NextResponse.json(
        { success: false, message: 'Akun ini berstatus NONAKTIF. Hubungi Super Admin.' },
        { status: 403 }
      );
    }

    if (dbUser.role !== 'Super Admin' && !(await prisma.accessRole.findUnique({ where: { name: dbUser.role }, select: { name: true } }))) {
      return NextResponse.json({ success: false, message: 'Role akun ini sudah tidak tersedia. Minta Super Admin menetapkan role baru.' }, { status: 403 });
    }

    const token = signSessionToken({
      userId: dbUser.id,
      username: dbUser.username,
      role: dbUser.role as Role,
    });

    const res = NextResponse.json({
      success: true,
      user: await toPublicUserWithPermissions(dbUser),
      mustChangePass: Boolean(dbUser.mustChangePass),
    });
    res.cookies.set(SESSION_COOKIE_NAME, token, buildSessionCookieOptions());
    return res;
  } catch {
    return NextResponse.json(
      { success: false, message: 'Gagal memproses login ke database.' },
      { status: 500 }
    );
  }
}
