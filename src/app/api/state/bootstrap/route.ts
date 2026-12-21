import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { readAllState, readAllVersions, readSelectedState, SLICE_KEYS } from '@/lib/db/state';
import { getSessionUser } from '@/lib/auth';
import { scopeStateForUser } from '@/lib/permissions';

/**
 * Titik masuk hidrasi: kembalikan state aplikasi & versi per slice dari PostgreSQL.
 * Mendukung query opsional ?slices=workOrders,stocks untuk auto-refresh hemat bandwidth.
 */
export async function GET(req: Request) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json(
        { success: false, message: 'Sesi tidak ditemukan. Silakan login terlebih dahulu.' },
        { status: 401 }
      );
    }

    const url = new URL(req.url);
    const slicesParam = url.searchParams.get('slices');
    const requestedSlices = slicesParam
      ? slicesParam
          .split(',')
          .map((s) => s.trim())
          .filter((s) => SLICE_KEYS.includes(s))
      : null;

    const { data, versions } = await prisma.$transaction(async (tx) => {
      const [dataOut, versionsOut] = await Promise.all([
        requestedSlices && requestedSlices.length > 0
          ? readSelectedState(tx, requestedSlices)
          : readAllState(tx),
        readAllVersions(tx),
      ]);
      return { data: dataOut, versions: versionsOut };
    });

    return NextResponse.json({ success: true, data: scopeStateForUser(data, sessionUser), versions }, {
      headers: { 'Cache-Control': 'private, no-store, max-age=0' },
    });
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        message: 'Database belum terjangkau; aplikasi lanjut memakai seed in-memory.',
        error: String(error),
      },
      { status: 503 }
    );
  }
}
