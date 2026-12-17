import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import {
  bumpSliceMeta,
  findSlice,
  getSliceMeta,
  SLICE_KEYS,
} from '@/lib/db/state';
import { getSessionUser } from '@/lib/auth';
import {
  canRoleWriteSlice,
  getSliceItemKey,
  validateSweepingMutationByRole,
  validateWorkOrderMutationByRole,
} from '@/lib/sliceSecurity';
import type { AuditRecord, SweepingRecord, WorkOrderRecord } from '@/types';

interface SyncRequestBody {
  slice?: unknown;
  payload?: unknown;
  baseVersion?: unknown;
  touchedKeys?: unknown;
  deletedKeys?: unknown;
  appendItems?: unknown;
  replaceAll?: unknown;
}

function asStringArray(val: unknown): string[] {
  if (!Array.isArray(val)) return [];
  return val.filter((v): v is string => typeof v === 'string' && v.length > 0);
}

function diffArrayKeys(
  slice: string,
  incoming: unknown[],
  existing: unknown[]
): { touchedKeys: string[]; deletedKeys: string[] } {
  const existingMap = new Map<string, string>();
  for (const item of existing) {
    const k = getSliceItemKey(slice, item);
    if (k) existingMap.set(k, JSON.stringify(item));
  }
  const incomingKeys = new Set<string>();
  const touchedKeys: string[] = [];
  for (const item of incoming) {
    const k = getSliceItemKey(slice, item);
    if (!k) continue;
    incomingKeys.add(k);
    const prevJson = existingMap.get(k);
    if (prevJson === undefined || prevJson !== JSON.stringify(item)) {
      touchedKeys.push(k);
    }
  }
  const deletedKeys: string[] = [];
  for (const k of existingMap.keys()) {
    if (!incomingKeys.has(k)) deletedKeys.push(k);
  }
  return { touchedKeys, deletedKeys };
}

function mergeArrayByKeys(
  slice: string,
  dbRows: unknown[],
  incomingRows: unknown[],
  touchedKeys: string[],
  deletedKeys: string[]
): unknown[] {
  const touchedSet = new Set(touchedKeys);
  const deletedSet = new Set(deletedKeys);
  const incomingMap = new Map<string, unknown>();
  for (const item of incomingRows) {
    const k = getSliceItemKey(slice, item);
    if (k) incomingMap.set(k, item);
  }

  const seenInDb = new Set<string>();
  const merged: unknown[] = [];

  // Pertahankan posisi baru di depan untuk item yang baru ditambahkan user ini
  for (const item of incomingRows) {
    const k = getSliceItemKey(slice, item);
    if (!k || !touchedSet.has(k)) continue;
    const existsInDb = dbRows.some((d) => getSliceItemKey(slice, d) === k);
    if (!existsInDb) {
      merged.push(item);
      seenInDb.add(k);
    }
  }

  for (const dbItem of dbRows) {
    const k = getSliceItemKey(slice, dbItem);
    if (!k) {
      merged.push(dbItem);
      continue;
    }
    if (deletedSet.has(k)) continue;
    if (touchedSet.has(k) && incomingMap.has(k)) {
      merged.push(incomingMap.get(k));
    } else {
      merged.push(dbItem);
    }
    seenInDb.add(k);
  }

  // Jaga-jaga bila masih ada item touched yang belum masuk
  for (const k of touchedSet) {
    if (!seenInDb.has(k) && incomingMap.has(k)) {
      merged.push(incomingMap.get(k));
    }
  }

  return merged;
}

/**
 * Write-through dengan validasi role backend, optimistic locking per slice,
 * dan smart merge per record agar kerja multi-user tidak saling menimpa.
 */
export async function POST(req: Request) {
  let sessionUser = null;
  try {
    sessionUser = await getSessionUser();
  } catch (error) {
    return NextResponse.json(
      { success: false, message: 'Database belum terjangkau saat memverifikasi sesi.', error: String(error) },
      { status: 503 }
    );
  }
  if (!sessionUser) {
    return NextResponse.json(
      { success: false, message: 'Sesi berakhir atau belum login. Silakan login kembali.' },
      { status: 401 }
    );
  }

  let body: SyncRequestBody;
  try {
    body = (await req.json()) as SyncRequestBody;
  } catch {
    return NextResponse.json({ success: false, message: 'Body bukan JSON valid.' }, { status: 400 });
  }

  const { slice, payload } = body ?? {};
  if (typeof slice !== 'string' || !SLICE_KEYS.includes(slice)) {
    return NextResponse.json(
      { success: false, message: `Slice tidak dikenal: ${String(slice)}` },
      { status: 400 }
    );
  }

  if (!canRoleWriteSlice(sessionUser.role, slice)) {
    return NextResponse.json(
      {
        success: false,
        message: `Role ${sessionUser.role} tidak berwenang mengubah data ${slice}.`,
      },
      { status: 403 }
    );
  }

  const spec = findSlice(slice)!;
  const expected = spec.isMap ? 'objek' : 'array';
  const given = Array.isArray(payload) ? 'array' : typeof payload;
  if (payload === null || payload === undefined || (spec.isMap ? given !== 'object' : given !== 'array')) {
    return NextResponse.json(
      { success: false, message: `Payload slice ${slice} seharusnya ${expected}, dapat ${given}.` },
      { status: 400 }
    );
  }

  const baseVersion = typeof body.baseVersion === 'number' ? body.baseVersion : undefined;
  const clientTouchedKeys = asStringArray(body.touchedKeys);
  const clientDeletedKeys = asStringArray(body.deletedKeys);
  const hasExplicitDelta = body.touchedKeys !== undefined || body.deletedKeys !== undefined;

  try {
    const result = await prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${slice}))`;

        const meta = await getSliceMeta(tx, slice);
        const currentVersion = meta.version;

        // 1. Penanganan khusus slice `audits` (append-only aman multi-user; clear/hapus baris hanya Super Admin)
        if (slice === 'audits') {
          const incomingAudits = payload as AuditRecord[];
          const currentAudits = (await spec.read(tx)) as AuditRecord[];
          const replaceAll = body.replaceAll === true;

          if (replaceAll || incomingAudits.length < currentAudits.length) {
            if (sessionUser.role !== 'Super Admin') {
              return {
                status: 403 as const,
                body: { success: false, message: 'Hanya Super Admin yang dapat menghapus log audit.' },
              };
            }
            if (baseVersion !== undefined && baseVersion < currentVersion) {
              return {
                status: 409 as const,
                body: {
                  success: false,
                  conflict: true,
                  message: 'Log audit baru saja berubah oleh pengguna lain. Memuat ulang log terbaru.',
                  latestData: currentAudits,
                  latestVersion: currentVersion,
                },
              };
            }
            await spec.write(tx, incomingAudits as never);
            const nextVersion = currentVersion + 1;
            await bumpSliceMeta(tx, slice, meta.recentChanges, nextVersion, ['*'], [], sessionUser.username);
            return { status: 200 as const, body: { success: true, slice, version: nextVersion } };
          }

          const appendItems = Array.isArray(body.appendItems) ? (body.appendItems as AuditRecord[]) : [];
          let finalAudits = incomingAudits;
          let merged = false;
          if (baseVersion !== undefined && baseVersion < currentVersion) {
            const toAppend =
              appendItems.length > 0
                ? appendItems
                : incomingAudits.slice(0, Math.max(0, incomingAudits.length - currentAudits.length));
            const existingSig = new Set(
              currentAudits.map((a) => `${a.time}|${a.user}|${a.activity}|${a.object}|${a.source}`)
            );
            const uniqueNew = toAppend.filter(
              (a) => !existingSig.has(`${a.time}|${a.user}|${a.activity}|${a.object}|${a.source}`)
            );
            finalAudits = [...uniqueNew, ...currentAudits];
            merged = true;
          }

          await spec.write(tx, finalAudits as never);
          const nextVersion = currentVersion + 1;
          await bumpSliceMeta(tx, slice, meta.recentChanges, nextVersion, [], [], sessionUser.username);
          return {
            status: 200 as const,
            body: {
              success: true,
              slice,
              version: nextVersion,
              ...(merged ? { merged: true, data: finalAudits } : {}),
            },
          };
        }

        // 2. Penanganan slice Map (constructionRules, customKhsPrices, materialCodeMap)
        if (spec.isMap) {
          const currentMap = (await spec.read(tx)) as Record<string, unknown>;
          const incomingMap = payload as Record<string, unknown>;
          const touched = hasExplicitDelta
            ? clientTouchedKeys
            : Object.keys(incomingMap).filter(
                (k) => JSON.stringify(incomingMap[k]) !== JSON.stringify(currentMap[k])
              );
          const deleted = hasExplicitDelta
            ? clientDeletedKeys
            : Object.keys(currentMap).filter((k) => !(k in incomingMap));

          if (baseVersion !== undefined && baseVersion < currentVersion) {
            const missingHistory =
              meta.recentChanges.length === 0 ||
              baseVersion < meta.recentChanges[0].version - 1;
            const changedSince = new Set<string>();
            for (const ch of meta.recentChanges) {
              if (ch.version > baseVersion) {
                ch.keys.forEach((k) => changedSince.add(k));
                ch.deletedKeys.forEach((k) => changedSince.add(k));
              }
            }
            const hasOverlap =
              missingHistory ||
              changedSince.has('*') ||
              [...touched, ...deleted].some((k) => changedSince.has(k));

            if (hasOverlap) {
              return {
                status: 409 as const,
                body: {
                  success: false,
                  conflict: true,
                  message: `Konfigurasi ${slice} baru saja diubah pengguna lain. Data terbaru dimuat.`,
                  latestData: currentMap,
                  latestVersion: currentVersion,
                },
              };
            }

            const mergedMap = { ...currentMap };
            for (const k of deleted) delete mergedMap[k];
            for (const k of touched) {
              if (k in incomingMap) mergedMap[k] = incomingMap[k];
            }
            await spec.write(tx, mergedMap as never);
            const nextVersion = currentVersion + 1;
            await bumpSliceMeta(tx, slice, meta.recentChanges, nextVersion, touched, deleted, sessionUser.username);
            return {
              status: 200 as const,
              body: { success: true, slice, version: nextVersion, merged: true, data: mergedMap },
            };
          }

          await spec.write(tx, incomingMap as never);
          const nextVersion = currentVersion + 1;
          await bumpSliceMeta(tx, slice, meta.recentChanges, nextVersion, touched, deleted, sessionUser.username);
          return { status: 200 as const, body: { success: true, slice, version: nextVersion } };
        }

        // 3. Penanganan slice Array ber-key (`id` / `code`)
        const incomingRows = payload as unknown[];
        const currentRows = (await spec.read(tx)) as unknown[];

        // Selalu hitung diff aktual di sisi server agar validasi RBAC tidak bisa dibypass lewat touchedKeys kosong
        const serverDelta = diffArrayKeys(slice, incomingRows, currentRows);
        const hasClientKeys = clientTouchedKeys.length > 0 || clientDeletedKeys.length > 0;
        const delta = hasExplicitDelta && hasClientKeys
          ? { touchedKeys: clientTouchedKeys, deletedKeys: clientDeletedKeys }
          : serverDelta;

        // Guard khusus WorkOrder per role (anti-tamper approval/closeout/TUG-9/TUG-10)
        if (slice === 'workOrders') {
          const woAuthErr = validateWorkOrderMutationByRole(
            sessionUser,
            serverDelta.touchedKeys,
            serverDelta.deletedKeys,
            incomingRows as WorkOrderRecord[],
            currentRows as WorkOrderRecord[]
          );
          if (woAuthErr) {
            return { status: 403 as const, body: { success: false, message: woAuthErr } };
          }
        }

        // Guard khusus Sweeping per role (anti-tamper verifikasi Pengawas / persetujuan Gudang / lintas vendor)
        if (slice === 'sweepings') {
          const swpAuthErr = validateSweepingMutationByRole(
            sessionUser,
            serverDelta.touchedKeys,
            serverDelta.deletedKeys,
            incomingRows as SweepingRecord[],
            currentRows as SweepingRecord[]
          );
          if (swpAuthErr) {
            return { status: 403 as const, body: { success: false, message: swpAuthErr } };
          }
        }

        // Jika ada versi lebih baru di server sejak client terakhir memuat:
        if (baseVersion !== undefined && baseVersion < currentVersion) {
          const missingHistory =
            meta.recentChanges.length === 0 ||
            baseVersion < meta.recentChanges[0].version - 1;

          const changedSince = new Set<string>();
          for (const ch of meta.recentChanges) {
            if (ch.version > baseVersion) {
              ch.keys.forEach((k) => changedSince.add(k));
              ch.deletedKeys.forEach((k) => changedSince.add(k));
            }
          }

          const localKeys = [...delta.touchedKeys, ...delta.deletedKeys];
          const canMergeByKeys =
            hasExplicitDelta &&
            !missingHistory &&
            !changedSince.has('*') &&
            localKeys.length > 0 &&
            !localKeys.some((k) => changedSince.has(k));

          if (!canMergeByKeys) {
            return {
              status: 409 as const,
              body: {
                success: false,
                conflict: true,
                message: `Data ${slice} baru saja diperbarui pengguna lain. Layar disinkronkan ke data terbaru.`,
                latestData: currentRows,
                latestVersion: currentVersion,
              },
            };
          }

          const mergedRows = mergeArrayByKeys(
            slice,
            currentRows,
            incomingRows,
            delta.touchedKeys,
            delta.deletedKeys
          );

          await spec.write(tx, mergedRows as never);
          const nextVersion = currentVersion + 1;
          await bumpSliceMeta(
            tx,
            slice,
            meta.recentChanges,
            nextVersion,
            delta.touchedKeys,
            delta.deletedKeys,
            sessionUser.username
          );

          return {
            status: 200 as const,
            body: {
              success: true,
              slice,
              version: nextVersion,
              merged: true,
              data: mergedRows,
              count: mergedRows.length,
            },
          };
        }

        // Fast path: client memegang versi terbaru
        await spec.write(tx, incomingRows as never);
        const nextVersion = currentVersion + 1;
        await bumpSliceMeta(
          tx,
          slice,
          meta.recentChanges,
          nextVersion,
          delta.touchedKeys,
          delta.deletedKeys,
          sessionUser.username
        );

        return {
          status: 200 as const,
          body: { success: true, slice, version: nextVersion, count: incomingRows.length },
        };
      },
      { maxWait: 15000, timeout: 30000 }
    );

    return NextResponse.json(result.body, { status: result.status });
  } catch (error) {
    return NextResponse.json(
      { success: false, message: `Gagal menyimpan slice ${slice}.`, error: String(error) },
      { status: 500 }
    );
  }
}
