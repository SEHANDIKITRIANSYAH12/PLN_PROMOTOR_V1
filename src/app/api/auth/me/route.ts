import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { ensureSeedUsersInDb, getSessionUser, isDevAuthMode, toPublicUser } from '@/lib/auth';

export async function GET() {
  const devMode = isDevAuthMode();
  try {
    await ensureSeedUsersInDb();
    const user = await getSessionUser();
    const devUsers = devMode
      ? (await prisma.user.findMany({ where: { status: 'AKTIF' }, orderBy: { sysCreatedAt: 'asc' } })).map(
          toPublicUser
        )
      : undefined;

    return NextResponse.json({
      success: true,
      authenticated: Boolean(user),
      user,
      isDevMode: devMode,
      ...(devUsers ? { devUsers } : {}),
    });
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        authenticated: false,
        user: null,
        isDevMode: devMode,
        message: 'Database belum terjangkau saat memeriksa sesi.',
        error: String(error),
      },
      { status: 503 }
    );
  }
}
