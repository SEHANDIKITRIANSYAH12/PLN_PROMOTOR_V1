import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { bumpAllSliceVersions, SLICE_SPECS } from '@/lib/db/state';
import { ensureSeedUsersInDb, getSessionUser } from '@/lib/auth';
import {
  SEED_SURVEYS, SEED_DAFTUNGS, SEED_WORK_ORDERS, SEED_RESERVATION_TX, SEED_PICKUP_TX,
  SEED_VENDORS, SEED_CONTRACTS, SEED_MATERIAL_CONTRACTS, SEED_SUPERVISORS, SEED_STOCKS,
  SEED_AUDITS, SEED_SWEEPINGS, SEED_CONSTRUCTION_RULES, SEED_KHS_PRICES, SEED_KHS_OVERRIDES,
  SEED_MATERIAL_CODE_MAP, SEED_PENYULANGS, SEED_ULPS,
} from '@/data/seedData';

// POST handler: tidak di-cache, dan config `dynamic` tidak berlaku di
// Next.js dengan cacheComponents.

/**
 * Peta slice -> data seed. Sumbernya file yang sama dengan nilai awal store,
 * jadi seed di database dan seed in-memory tidak bisa berbeda.
 */
const SEED_BY_SLICE: Record<string, unknown> = {
  surveys: SEED_SURVEYS,
  daftungs: SEED_DAFTUNGS,
  workOrders: SEED_WORK_ORDERS,
  reservationTransactions: SEED_RESERVATION_TX,
  vendorPickupTransactions: SEED_PICKUP_TX,
  vendors: SEED_VENDORS,
  contracts: SEED_CONTRACTS,
  materialContracts: SEED_MATERIAL_CONTRACTS,
  supervisors: SEED_SUPERVISORS,
  stocks: SEED_STOCKS,
  sweepings: SEED_SWEEPINGS,
  audits: SEED_AUDITS,
  constructionRules: SEED_CONSTRUCTION_RULES,
  customKhsPrices: SEED_KHS_PRICES,
  khsCatalogOverrides: SEED_KHS_OVERRIDES,
  materialCodeMap: SEED_MATERIAL_CODE_MAP,
  penyulangs: SEED_PENYULANGS,
  ulps: SEED_ULPS,
};

/**
 * Isi ulang database dari seed.
 *
 *   POST {}                    -> timpa total (dipakai tombol reset)
 *   POST { "ifEmpty": true }   -> hanya isi bila tabel Survey masih kosong
 *
 * Mode kedua itu yang dipakai aplikasi saat pertama kali bertemu database
 * kosong, supaya data hasil kerja pengguna tidak pernah tertimpa diam-diam.
 */
export async function POST(req: Request) {
  let ifEmpty = false;
  try {
    const body = (await req.json()) as { ifEmpty?: unknown };
    ifEmpty = body?.ifEmpty === true;
  } catch {
    // Body kosong diperbolehkan: artinya timpa total.
  }

  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, message: 'Silakan login terlebih dahulu.' }, { status: 401 });
    }
    if (process.env.NODE_ENV === 'production') {
      return NextResponse.json(
        { success: false, message: 'Seed contoh dan reset data dinonaktifkan pada production.' },
        { status: 403 }
      );
    }
    if (!ifEmpty && sessionUser.role !== 'Super Admin') {
      return NextResponse.json(
        { success: false, message: 'Reset database ke seed awal hanya boleh dilakukan oleh Super Admin.' },
        { status: 403 }
      );
    }

    await ensureSeedUsersInDb();

    if (ifEmpty) {
      const [surveys, stocks, contracts, vendors, supervisors, workOrders] = await Promise.all([
        prisma.survey.count(),
        prisma.stock.count(),
        prisma.contract.count(),
        prisma.vendor.count(),
        prisma.supervisor.count(),
        prisma.workOrder.count(),
      ]);
      const total = surveys + stocks + contracts + vendors + supervisors + workOrders;
      if (total > 0) {
        return NextResponse.json({
          success: true,
          skipped: true,
          message: `Database sudah berisi data (${surveys} survey, ${workOrders} WO, ${stocks} stok); seed tidak dijalankan.`,
        });
      }
    }

    await prisma.$transaction(
      async (tx) => {
        // Anak ikut terhapus lewat onDelete: Cascade, jadi cukup induknya.
        for (const spec of SLICE_SPECS) {
          await spec.write(tx, SEED_BY_SLICE[spec.key] as never);
        }
        await bumpAllSliceVersions(tx, sessionUser.username);
      },
      { maxWait: 15000, timeout: 60000 }
    );

    return NextResponse.json({
      success: true,
      skipped: false,
      message: `Seed dimuat ke database: ${SEED_SURVEYS.length} survey, ${SEED_STOCKS.length} material, ${SEED_CONTRACTS.length} kontrak.`,
      counts: {
        surveys: SEED_SURVEYS.length,
        workOrders: SEED_WORK_ORDERS.length,
        stocks: SEED_STOCKS.length,
      },
    });
  } catch (error) {
    return NextResponse.json(
      { success: false, message: 'Gagal memuat seed ke database.', error: String(error) },
      { status: 500 }
    );
  }
}
