import { NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { bumpSliceMeta, findSlice, getSliceMeta } from '@/lib/db/state';
import { validateDaftungRevisionMutation, validateWorkOrderMutationByRole } from '@/lib/sliceSecurity';
import type { DaftungRecord, WorkOrderRecord } from '@/types';

interface ApprovalDecisionBody {
  workOrders?: unknown;
  daftungs?: unknown;
  baseVersions?: { workOrders?: unknown; daftungs?: unknown };
  touchedKeys?: { workOrders?: unknown; daftungs?: unknown };
  deletedKeys?: { workOrders?: unknown; daftungs?: unknown };
}

function stringKeys(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string' && item.length > 0) : [];
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (value && typeof value === 'object') {
    const row = value as Record<string, unknown>;
    return `{${Object.keys(row).sort().map((key) => `${JSON.stringify(key)}:${stableJson(row[key])}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'undefined';
}

function mergeTouched<T extends { id: string }>(current: T[], incoming: T[], touched: string[]): T[] {
  const touchedSet = new Set(touched);
  const incomingMap = new Map(incoming.map((row) => [row.id, row]));
  const seen = new Set<string>();
  const merged: T[] = [];
  for (const row of current) {
    if (touchedSet.has(row.id) && incomingMap.has(row.id)) merged.push(incomingMap.get(row.id)!);
    else merged.push(row);
    seen.add(row.id);
  }
  for (const row of incoming) {
    if (touchedSet.has(row.id) && !seen.has(row.id)) merged.unshift(row);
  }
  return merged;
}

function actualTouched<T extends { id: string }>(incoming: T[], current: T[]): string[] {
  const currentMap = new Map(current.map((row) => [row.id, row]));
  return incoming.filter((row) => !currentMap.has(row.id) || stableJson(row) !== stableJson(currentMap.get(row.id))).map((row) => row.id);
}

export async function POST(req: Request) {
  let user = null;
  try {
    user = await getSessionUser();
  } catch {
    return NextResponse.json({ success: false, message: 'Database belum terjangkau saat memverifikasi sesi.' }, { status: 503 });
  }
  if (!user) return NextResponse.json({ success: false, message: 'Sesi berakhir. Silakan login kembali.' }, { status: 401 });
  const canApprove = user.role === 'Super Admin' || (user.modulePermissions !== undefined
    ? user.modulePermissions.includes('persetujuan-wo')
    : user.role === 'Approval');
  if (!canApprove) return NextResponse.json({ success: false, message: 'Akun ini tidak memiliki akses Persetujuan WO.' }, { status: 403 });

  let body: ApprovalDecisionBody;
  try {
    body = await req.json() as ApprovalDecisionBody;
  } catch {
    return NextResponse.json({ success: false, message: 'Body bukan JSON valid.' }, { status: 400 });
  }
  if (!Array.isArray(body.workOrders) || !Array.isArray(body.daftungs)) {
    return NextResponse.json({ success: false, message: 'Payload Work Order dan Daftung wajib berbentuk array.' }, { status: 400 });
  }

  const woSpec = findSlice('workOrders')!;
  const daftungSpec = findSlice('daftungs')!;
  const touchedWo = stringKeys(body.touchedKeys?.workOrders);
  const touchedDaftung = stringKeys(body.touchedKeys?.daftungs);
  if (stringKeys(body.deletedKeys?.workOrders).length || stringKeys(body.deletedKeys?.daftungs).length) {
    return NextResponse.json({ success: false, message: 'Role Approval tidak berwenang menghapus WO atau Daftung.' }, { status: 403 });
  }
  if (!touchedWo.length && !touchedDaftung.length) {
    return NextResponse.json({ success: false, message: 'Tidak ada perubahan keputusan yang akan disimpan.' }, { status: 400 });
  }

  try {
    const result = await prisma.$transaction(async (tx) => {
      // Urutan lock tetap agar dua keputusan bersamaan tidak saling deadlock.
      for (const key of ['daftungs', 'workOrders']) {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`;
      }
      const [woMeta, daftungMeta, currentWos, currentDaftungs] = await Promise.all([
        getSliceMeta(tx, 'workOrders'),
        getSliceMeta(tx, 'daftungs'),
        woSpec.read(tx) as Promise<WorkOrderRecord[]>,
        daftungSpec.read(tx) as Promise<DaftungRecord[]>,
      ]);
      const currentVersions = { workOrders: woMeta.version, daftungs: daftungMeta.version };
      const clientVersions = {
        workOrders: body.baseVersions?.workOrders,
        daftungs: body.baseVersions?.daftungs,
      };
      if (clientVersions.workOrders !== woMeta.version || clientVersions.daftungs !== daftungMeta.version) {
        return {
          status: 409 as const,
          body: {
            success: false,
            conflict: true,
            message: 'WO atau Daftung berubah sejak keputusan dibuka. Data terbaru dimuat agar keputusan tidak menimpa perubahan baru.',
            latestData: { workOrders: currentWos, daftungs: currentDaftungs },
            latestVersions: currentVersions,
          },
        };
      }

      // Identitas persetujuan selalu diambil dari profil sesi yang sudah diverifikasi DB.
      // Nilai nama/unit dari browser tidak menjadi sumber kebenaran.
      const isCustomApprover = user.modulePermissions !== undefined && user.role !== 'Super Admin';
      const sessionApproverRole = (user.unit || '').trim() || (isCustomApprover ? 'Approval' : user.role);
      const submittedWos = (body.workOrders as WorkOrderRecord[]).map((row) => {
        const previous = currentWos.find((current) => current.id === row?.id);
        if (row?.approvalStatus === 'APPROVED' && previous?.approvalStatus !== 'APPROVED') {
          return { ...row, approverName: user!.name, approverRole: sessionApproverRole };
        }
        return row;
      });
      const submittedDaftungs = body.daftungs as DaftungRecord[];
      const changedWos = actualTouched(submittedWos, currentWos);
      const changedDaftungs = actualTouched(submittedDaftungs, currentDaftungs);
      const woTouched = [...new Set([...touchedWo, ...changedWos])];
      const daftungTouched = [...new Set([...touchedDaftung, ...changedDaftungs])];
      const workOrders = mergeTouched(currentWos, submittedWos, woTouched);
      const daftungs = mergeTouched(currentDaftungs, submittedDaftungs, daftungTouched);

      const approvalActor = isCustomApprover ? { ...user!, role: 'Approval', modulePermissions: undefined } : user!;
      const woError = validateWorkOrderMutationByRole(approvalActor, woTouched, [], workOrders, currentWos);
      if (woError) return { status: 403 as const, body: { success: false, message: woError } };
      const daftungError = validateDaftungRevisionMutation(approvalActor, daftungTouched, [], daftungs, currentDaftungs, workOrders);
      if (daftungError) return { status: 403 as const, body: { success: false, message: daftungError } };

      const nextVersions = {
        workOrders: woMeta.version + (woTouched.length ? 1 : 0),
        daftungs: daftungMeta.version + (daftungTouched.length ? 1 : 0),
      };
      if (woTouched.length) {
        await woSpec.write(tx, workOrders as never);
        await bumpSliceMeta(tx, 'workOrders', woMeta.recentChanges, nextVersions.workOrders, woTouched, [], user.username);
      }
      if (daftungTouched.length) {
        await daftungSpec.write(tx, daftungs as never);
        await bumpSliceMeta(tx, 'daftungs', daftungMeta.recentChanges, nextVersions.daftungs, daftungTouched, [], user.username);
      }
      return {
        status: 200 as const,
        body: { success: true, data: { workOrders, daftungs }, versions: nextVersions },
      };
    }, { maxWait: 15000, timeout: 30000 });
    return NextResponse.json(result.body, { status: result.status });
  } catch {
    return NextResponse.json({ success: false, message: 'Keputusan Approval gagal disimpan dalam satu transaksi.' }, { status: 500 });
  }
}
