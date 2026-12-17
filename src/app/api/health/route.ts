import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

/**
 * Healthcheck publik untuk monitoring VPS / Nginx / Docker / PM2 / UptimeRobot.
 * Hanya memeriksa konektivitas database tanpa membocorkan data operasional.
 */
export async function GET() {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return NextResponse.json({
      status: 'ok',
      database: 'connected',
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    return NextResponse.json(
      {
        status: 'error',
        database: 'disconnected',
        timestamp: new Date().toISOString(),
        error: String(error),
      },
      { status: 503 }
    );
  }
}
