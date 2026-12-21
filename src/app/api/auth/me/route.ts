import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { ensureSeedUsersInDb, getSessionUser, isDevAuthMode, isLoopbackRequestUrl, toPublicUserWithPermissions } from '@/lib/auth';

export async function GET(req: Request) {
  const devMode = isDevAuthMode() && isLoopbackRequestUrl(req.url);
  try {
    await ensureSeedUsersInDb();
    const user = await getSessionUser();
    const devUsers = devMode
      ? await Promise.all((await prisma.user.findMany({ where: { status: 'AKTIF' }, orderBy: { sysCreatedAt: 'asc' } })).map(
          toPublicUserWithPermissions
        ))
      : undefined;

    return NextResponse.json({
      success: true,
      authenticated: Boolean(user),
      user,
      isDevMode: devMode,
      ...(devUsers ? { devUsers } : {}),
    }, { headers: { 'Cache-Control': 'private, no-store, max-age=0' } });
  } catch {
    return NextResponse.json(
      {
        success: false,
        authenticated: false,
        user: null,
        isDevMode: devMode,
        message: 'Database belum terjangkau saat memeriksa sesi.',
      },
      { status: 503 }
    );
  }
}
