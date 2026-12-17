import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { readAllVersions } from '@/lib/db/state';
import { getSessionUser } from '@/lib/auth';

/**
 * Endpoint ringan untuk auto-refresh antar perangkat: hanya mengembalikan peta versi (~300 byte).
 */
export async function GET() {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
    }
    const versions = await prisma.$transaction((tx) => readAllVersions(tx));
    return NextResponse.json({ success: true, versions });
  } catch (error) {
    return NextResponse.json(
      { success: false, message: 'Database belum terjangkau.', error: String(error) },
      { status: 503 }
    );
  }
}
