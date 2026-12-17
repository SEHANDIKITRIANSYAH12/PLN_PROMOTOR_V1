import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import {
  buildSessionCookieOptions,
  ensureSeedUsersInDb,
  SESSION_COOKIE_NAME,
  signSessionToken,
  toPublicUser,
  verifyPassword,
} from '@/lib/auth';
import type { Role } from '@/types';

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

  try {
    await ensureSeedUsersInDb();

    const dbUser = await prisma.user.findUnique({ where: { username } });
    if (!dbUser || !verifyPassword(password, dbUser.passwordHash)) {
      return NextResponse.json(
        { success: false, message: 'Username atau password salah.' },
        { status: 401 }
      );
    }

    if (dbUser.status !== 'AKTIF') {
      return NextResponse.json(
        { success: false, message: 'Akun ini berstatus NONAKTIF. Hubungi Super Admin.' },
        { status: 403 }
      );
    }

    const token = signSessionToken({
      userId: dbUser.id,
      username: dbUser.username,
      role: dbUser.role as Role,
    });

    const res = NextResponse.json({
      success: true,
      user: toPublicUser(dbUser),
    });
    res.cookies.set(SESSION_COOKIE_NAME, token, buildSessionCookieOptions());
    return res;
  } catch (error) {
    return NextResponse.json(
      { success: false, message: 'Gagal memproses login ke database.', error: String(error) },
      { status: 500 }
    );
  }
}
