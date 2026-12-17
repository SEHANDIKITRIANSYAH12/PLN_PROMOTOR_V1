import type { Role, SweepingRecord, UserProfile, WorkOrderRecord } from '@/types';

const ALL_ROLES: Role[] = [
  'Super Admin',
  'Admin Survey',
  'Admin Daftung',
  'Admin WO',
  'Pengawas',
  'Vendor',
  'Admin Gudang',
  'Approval',
];

/**
 * Daftar role yang diizinkan menulis ke setiap slice di /api/state/sync.
 * Menjamin pembatasan hak akses tidak hanya di browser, tapi juga di backend.
 */
export const SLICE_WRITE_ROLES: Record<string, Role[]> = {
  surveys: ['Super Admin', 'Admin Survey', 'Admin Daftung', 'Admin WO'],
  daftungs: ['Super Admin', 'Admin Daftung', 'Admin WO', 'Approval'],
  workOrders: ALL_ROLES,
  reservationTransactions: ['Super Admin', 'Admin Daftung', 'Admin WO', 'Pengawas'],
  vendorPickupTransactions: ['Super Admin', 'Admin Daftung', 'Admin WO', 'Pengawas', 'Vendor', 'Admin Gudang'],
  vendors: ['Super Admin', 'Admin Daftung', 'Admin WO'],
  contracts: ['Super Admin', 'Admin Daftung', 'Admin WO'],
  materialContracts: ['Super Admin', 'Admin Daftung', 'Admin WO', 'Admin Gudang'],
  supervisors: ['Super Admin', 'Admin Daftung', 'Admin WO'],
  stocks: ['Super Admin', 'Admin Gudang', 'Pengawas', 'Vendor', 'Admin WO', 'Admin Daftung'],
  sweepings: ['Super Admin', 'Vendor', 'Pengawas', 'Admin Gudang', 'Admin WO'],
  audits: ALL_ROLES,
  constructionRules: ['Super Admin', 'Admin Survey', 'Admin Daftung', 'Admin WO', 'Pengawas'],
  customKhsPrices: ['Super Admin', 'Admin Daftung', 'Admin WO'],
  khsCatalogOverrides: ['Super Admin', 'Admin Daftung', 'Admin WO'],
  materialCodeMap: ['Super Admin', 'Admin Gudang', 'Admin Daftung', 'Admin WO'],
  penyulangs: ['Super Admin', 'Admin Survey', 'Admin Daftung', 'Admin WO', 'Pengawas'],
  ulps: ['Super Admin', 'Admin Survey', 'Admin Daftung', 'Admin WO', 'Pengawas'],
};

export function canRoleWriteSlice(role: Role, slice: string): boolean {
  if (role === 'Super Admin') return true;
  const allowed = SLICE_WRITE_ROLES[slice];
  return Boolean(allowed && allowed.includes(role));
}

function isWoOwnedByVendor(wo: WorkOrderRecord, user: UserProfile): boolean {
  const targetVendor = (user.vendorName || '').toLowerCase().trim();
  const woVendor = (wo.vendor || '').toLowerCase().trim();
  if (targetVendor && woVendor === targetVendor) return true;
  if (user.vendorId && (wo.contractId === user.vendorId || woVendor.includes(user.vendorId.toLowerCase()))) {
    return true;
  }
  return false;
}

function isWoAssignedToSupervisor(wo: WorkOrderRecord, user: UserProfile): boolean {
  const supName = (user.supervisorName || user.name || '').toLowerCase().trim();
  if (!supName) return false;
  return (
    (wo.supervisor1 || '').toLowerCase().includes(supName) ||
    (wo.supervisor2 || '').toLowerCase().includes(supName) ||
    (wo.supervisor || '').toLowerCase().includes(supName)
  );
}

/**
 * Validasi tambahan per baris WorkOrder saat disimpan melalui /api/state/sync:
 * - Vendor & Pengawas tidak boleh menghapus WO atau menyentuh WO milik pihak lain.
 * - Vendor tidak boleh memanipulasi status approval Asman, verifikasi Pengawas,
 *   persetujuan retur Gudang, atau membuka kunci Closeout.
 */
export function validateWorkOrderMutationByRole(
  user: UserProfile,
  touchedIds: string[],
  deletedIds: string[],
  incomingRows: WorkOrderRecord[],
  existingRows: WorkOrderRecord[]
): string | null {
  if (user.role === 'Super Admin') return null;

  if (deletedIds.length > 0 && user.role !== 'Admin WO' && user.role !== 'Admin Daftung') {
    return `Role ${user.role} tidak berwenang menghapus Work Order.`;
  }

  const existingMap = new Map(existingRows.map((w) => [w.id, w]));
  const incomingMap = new Map(incomingRows.map((w) => [w.id, w]));

  for (const id of touchedIds) {
    const nextWo = incomingMap.get(id);
    const prevWo = existingMap.get(id);
    if (!nextWo) continue;

    if (user.role === 'Vendor') {
      if (!prevWo) {
        return 'Vendor tidak berwenang menerbitkan Work Order baru.';
      }
      if (!isWoOwnedByVendor(prevWo, user)) {
        return `Akses ditolak: WO ${id} bukan milik vendor ${user.vendorName || user.name}.`;
      }
      if (nextWo.approvalStatus !== prevWo.approvalStatus) {
        return 'Vendor tidak berwenang mengubah status persetujuan Asman.';
      }
      if (Boolean(nextWo.progressJasaLocked) !== Boolean(prevWo.progressJasaLocked)) {
        return 'Vendor tidak berwenang mengunci atau membuka kunci progres jasa (Closeout).';
      }
      if (nextWo.sjVerificationStatus === 'SESUAI' && prevWo.sjVerificationStatus !== 'SESUAI') {
        return 'Vendor tidak berwenang mengesahkan verifikasi Surat Jalan (TUG-9).';
      }
      if (nextWo.pengawasRealizationVerified && !prevWo.pengawasRealizationVerified) {
        return 'Vendor tidak berwenang mengesahkan realisasi material TUG-10.';
      }
      if (nextWo.returStatus === 'RETUR_DISETUJUI' && prevWo.returStatus !== 'RETUR_DISETUJUI') {
        return 'Vendor tidak berwenang menyetujui penerimaan retur Gudang.';
      }
      if (nextWo.progressStatus === 'DISETUJUI' && prevWo.progressStatus !== 'DISETUJUI') {
        return 'Vendor tidak berwenang mengesahkan progres jasa sendiri.';
      }
    }

    if (user.role === 'Pengawas') {
      const targetRef = prevWo || nextWo;
      if (!isWoAssignedToSupervisor(targetRef, user)) {
        return `Akses ditolak: WO ${id} tidak ditugaskan ke pengawas ${user.supervisorName || user.name}.`;
      }
      if (prevWo && nextWo.approvalStatus !== prevWo.approvalStatus) {
        return 'Pengawas tidak berwenang mengubah status persetujuan Asman.';
      }
      if (prevWo && nextWo.returStatus === 'RETUR_DISETUJUI' && prevWo.returStatus !== 'RETUR_DISETUJUI') {
        return 'Pengesahan retur gudang hanya dilakukan oleh Admin Gudang.';
      }
    }

    if (user.role === 'Admin Gudang') {
      if (prevWo && nextWo.approvalStatus !== prevWo.approvalStatus) {
        return 'Admin Gudang tidak berwenang mengubah status persetujuan Asman.';
      }
    }

    if (user.role === 'Admin Survey') {
      if (!prevWo) {
        return 'Admin Survey tidak berwenang menerbitkan Work Order.';
      }
      if (nextWo.approvalStatus !== prevWo.approvalStatus) {
        return 'Admin Survey tidak berwenang mengubah status persetujuan Asman.';
      }
      if (Boolean(nextWo.progressJasaLocked) !== Boolean(prevWo.progressJasaLocked)) {
        return 'Admin Survey tidak berwenang mengunci atau membuka kunci progres jasa.';
      }
    }
  }

  return null;
}

/**
 * Validasi tambahan per baris Sweeping saat disimpan melalui /api/state/sync:
 * - Vendor hanya boleh membuat/mengedit/menghapus DRAFT miliknya sendiri,
 *   tidak boleh mengesahkan verifikasi Pengawas atau persetujuan Gudang.
 * - Pengawas tidak boleh mengesahkan persetujuan Gudang (`DISETUJUI_GUDANG`).
 */
export function validateSweepingMutationByRole(
  user: UserProfile,
  touchedIds: string[],
  deletedIds: string[],
  incomingRows: SweepingRecord[],
  existingRows: SweepingRecord[]
): string | null {
  if (user.role === 'Super Admin') return null;

  const existingMap = new Map(existingRows.map((s) => [s.id, s]));
  const incomingMap = new Map(incomingRows.map((s) => [s.id, s]));

  const isVendorOwner = (swp: SweepingRecord): boolean => {
    const targetVendor = (user.vendorName || '').toLowerCase().trim();
    const swpVendor = (swp.pelaksana || '').toLowerCase().trim();
    return Boolean(targetVendor && swpVendor === targetVendor);
  };

  for (const delId of deletedIds) {
    const prev = existingMap.get(delId);
    if (!prev) continue;
    if (user.role === 'Vendor' && !isVendorOwner(prev)) {
      return `Akses ditolak: Dokumen Sweeping ${prev.nomorSweeping} bukan milik vendor ${user.vendorName || user.name}.`;
    }
    if (prev.status === 'DISETUJUI_GUDANG') {
      return `Dokumen Sweeping ${prev.nomorSweeping} sudah final disetujui Gudang dan tidak dapat dihapus.`;
    }
  }

  for (const id of touchedIds) {
    const next = incomingMap.get(id);
    const prev = existingMap.get(id);
    if (!next) continue;

    if (user.role === 'Vendor') {
      if (!isVendorOwner(next)) {
        return `Akses ditolak: Dokumen Sweeping ${next.nomorSweeping} bukan milik vendor ${user.vendorName || user.name}.`;
      }
      if (next.status !== 'DRAFT' && (!prev || prev.status !== next.status)) {
        return 'Vendor tidak berwenang mengesahkan status Pengawas atau Gudang pada Sweeping.';
      }
    }

    if (user.role === 'Pengawas') {
      if (next.status === 'DISETUJUI_GUDANG' && (!prev || prev.status !== 'DISETUJUI_GUDANG')) {
        return 'Persetujuan akhir Sweeping hanya dapat dilakukan oleh Admin Gudang.';
      }
    }
  }

  return null;
}

export function getSliceItemKey(slice: string, item: unknown): string {
  if (!item || typeof item !== 'object') return '';
  const obj = item as Record<string, unknown>;
  if (slice === 'stocks') {
    return typeof obj.code === 'string' ? obj.code : '';
  }
  return typeof obj.id === 'string' ? obj.id : '';
}
