import type { DaftungRecord, Role, SurveyRecord, SweepingRecord, UserProfile, WorkOrderRecord } from '@/types';
import { SLICE_MODULES } from '@/lib/rbac';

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

function stableValue(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableValue).join(',')}]`;
  if (value && typeof value === 'object') {
    const object = value as Record<string, unknown>;
    return `{${Object.keys(object).sort().map((key) => `${JSON.stringify(key)}:${stableValue(object[key])}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'undefined';
}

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
  stocks: ['Super Admin', 'Admin Gudang', 'Pengawas', 'Admin WO', 'Admin Daftung'],
  sweepings: ['Super Admin', 'Vendor', 'Pengawas', 'Admin Gudang', 'Admin WO'],
  audits: ALL_ROLES,
  constructionRules: ['Super Admin', 'Admin Survey', 'Admin Daftung', 'Admin WO', 'Pengawas'],
  customKhsPrices: ['Super Admin', 'Admin Daftung', 'Admin WO'],
  khsCatalogOverrides: ['Super Admin', 'Admin Daftung', 'Admin WO'],
  materialCodeMap: ['Super Admin', 'Admin Gudang', 'Admin Daftung', 'Admin WO'],
  penyulangs: ['Super Admin', 'Admin Survey', 'Admin Daftung', 'Admin WO', 'Pengawas'],
  ulps: ['Super Admin', 'Admin Survey', 'Admin Daftung', 'Admin WO', 'Pengawas'],
};

export function canRoleWriteSlice(role: Role, slice: string, modulePermissions?: string[]): boolean {
  if (role === 'Super Admin') return true;
  if (modulePermissions) {
    const moduleIds = SLICE_MODULES[slice] || [];
    return moduleIds.some((moduleId) => modulePermissions.includes(moduleId));
  }
  const allowed = SLICE_WRITE_ROLES[slice];
  return Boolean(allowed && allowed.includes(role));
}

function isWoOwnedByVendor(wo: WorkOrderRecord, user: UserProfile): boolean {
  const targetVendor = (user.vendorName || '').toLowerCase().trim();
  const woVendor = (wo.vendor || '').toLowerCase().trim();
  return Boolean(targetVendor && woVendor === targetVendor);
}

function isWoAssignedToSupervisor(wo: WorkOrderRecord, user: UserProfile): boolean {
  const supName = (user.supervisorName || user.name || '').toLowerCase().trim();
  if (!supName) return false;
  return containsNameToken(wo.supervisor1 || '', supName) || containsNameToken(wo.supervisor2 || '', supName) || containsNameToken(wo.supervisor || '', supName);
}

function containsNameToken(raw: string, candidate: string): boolean {
  const text = raw.toLowerCase().trim();
  const value = candidate.toLowerCase().trim();
  if (!text || !value) return false;
  const escaped = value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?:^|[^\\p{L}\\p{N}])${escaped}(?:$|[^\\p{L}\\p{N}])`, 'u').test(text);
}

export function validateSurveyRevisionMutation(
  touchedIds: string[],
  incomingRows: SurveyRecord[],
  existingRows: SurveyRecord[]
): string | null {
  const incoming = new Map(incomingRows.map((row) => [row.id, row]));
  const existing = new Map(existingRows.map((row) => [row.id, row]));
  for (const id of touchedIds) {
    const next = incoming.get(id);
    const previous = existing.get(id);
    if (!next || !previous || next.status !== 'Perlu Revisi' || previous.status === 'Perlu Revisi') continue;
    if (!(next.revisiReason || '').trim()) return `Alasan revisi Survey ${id} wajib diisi.`;
    if (!next.revisiRequestedAt || !(next.revisiRequestedBy || '').trim()) {
      return `Survey ${id} harus mencatat waktu dan pemohon revisi.`;
    }
  }
  return null;
}

export function validateDaftungRevisionMutation(
  user: UserProfile,
  touchedIds: string[],
  deletedIds: string[],
  incomingRows: DaftungRecord[],
  existingRows: DaftungRecord[],
  workOrders: WorkOrderRecord[] = []
): string | null {
  if (user.role !== 'Approval') return null;
  if (deletedIds.length) return 'Role Approval tidak berwenang menghapus data Daftung.';
  const incoming = new Map(incomingRows.map((row) => [row.id, row]));
  const existing = new Map(existingRows.map((row) => [row.id, row]));
  const editableFields = new Set(['status', 'woIssued', 'rejectionReason']);
  for (const id of touchedIds) {
    const next = incoming.get(id);
    const previous = existing.get(id);
    if (!next) return 'Payload Daftung tidak valid.';
    if (!previous) {
      const approvedWo = workOrders.find((wo) => wo.daftungId === id && wo.approvalStatus === 'APPROVED' && wo.status === 'Konstruksi');
      if (!approvedWo || next.status !== 'WO Terbit' || next.woIssued !== 'WO Terbit' ||
        next.idpel !== approvedWo.idpel || next.customerName !== approvedWo.customerName ||
        (approvedWo.surveyId && next.surveyId !== approvedWo.surveyId)) {
        return 'Approval hanya dapat membuat Daftung resmi sebagai bagian dari persetujuan WO terkait.';
      }
      continue;
    }
    const before = previous as unknown as Record<string, unknown>;
    const after = next as unknown as Record<string, unknown>;
    for (const field of new Set([...Object.keys(before), ...Object.keys(after)])) {
      if (!editableFields.has(field) && stableValue(before[field]) !== stableValue(after[field])) {
        return `Approval hanya dapat memperbarui keputusan Daftung, bukan field ${field}.`;
      }
    }
    if (next.status !== previous.status) {
      if (next.status === 'Perlu Revisi' && !(next.rejectionReason || '').trim()) {
        return `Alasan revisi Daftung ${id} wajib diisi.`;
      }
      if (next.status !== 'Perlu Revisi' && next.status !== 'WO Terbit') {
        return 'Approval hanya dapat mengembalikan Daftung untuk revisi atau menandainya sebagai WO Terbit.';
      }
    } else if (next.rejectionReason !== previous.rejectionReason || next.woIssued !== previous.woIssued) {
      return 'Perubahan keputusan Daftung harus disertai perubahan status.';
    }
  }
  return null;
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
  existingRows: WorkOrderRecord[],
  sweepings: SweepingRecord[] = []
): string | null {
  if (user.role === 'Super Admin') return null;

  if (deletedIds.length > 0 && user.role !== 'Admin WO' && user.role !== 'Admin Daftung') {
    return `Role ${user.role} tidak berwenang menghapus Work Order.`;
  }

  const existingMap = new Map(existingRows.map((w) => [w.id, w]));
  const incomingMap = new Map(incomingRows.map((w) => [w.id, w]));

  const equal = (a: unknown, b: unknown) => stableValue(a) === stableValue(b);
  const protectedFields = [
    'customerName', 'idpel', 'category', 'vendor', 'contractId', 'spkNumber', 'validFrom', 'validTo',
    'supervisor', 'supervisor1', 'supervisor2', 'approvalStatus', 'approvedAt', 'submittedToAsmanAt',
    'appliedAt', 'daftungId', 'surveyId', 'reservationStatus', 'reservationLink', 'reservationNumber',
    'reservationNumberNonStock', 'reservationDate', 'reservationNotes', 'reservationNotesNonStock',
    'giNumber', 'giStatus', 'giCatatan', 'giInputDate', 'giInputBy', 'isHold', 'holdReason',
    'approverName', 'approverRole', 'approverSignature', 'creatorName', 'creatorRole', 'creatorSignature',
    'volumeEditedAt', 'volumeEditedBy',
  ];

  for (const id of touchedIds) {
    const nextWo = incomingMap.get(id);
    const prevWo = existingMap.get(id);
    if (!nextWo) continue;

    if (prevWo) {
      const isLocking = nextWo.progressJasaLocked === true && prevWo.progressJasaLocked !== true;
      const isUnlocking = prevWo.progressJasaLocked === true && nextWo.progressJasaLocked !== true;
      const lockToggle = isLocking || isUnlocking;
      const lockMetadataChanged = ['progressLockedAt', 'progressLockedBy'].some((field) =>
        !equal((nextWo as unknown as Record<string, unknown>)[field], (prevWo as unknown as Record<string, unknown>)[field])
      );
      const restoreStatusChanged = !equal(nextWo.statusBeforeCloseout, prevWo.statusBeforeCloseout);

      if (nextWo.status === 'Closeout' && nextWo.progressJasaLocked !== true) {
        return 'Status Closeout harus memiliki kunci progres jasa yang aktif.';
      }
      if (nextWo.progressJasaLocked === true && nextWo.status !== 'Closeout') {
        return 'WO dengan kunci progres jasa aktif harus berstatus Closeout.';
      }

      if (lockToggle && user.role !== 'Pengawas') {
        return 'Hanya Pengawas yang ditugaskan yang dapat mengunci atau membuka kunci Closeout.';
      }
      if (lockMetadataChanged && !lockToggle) return 'Metadata penguncian Closeout hanya dapat berubah saat Pengawas mengunci atau membuka kunci.';
      if (restoreStatusChanged && !lockToggle && (
        !prevWo.progressJasaLocked || !nextWo.progressJasaLocked ||
        (user.role !== 'Pengawas' && user.role !== 'Admin Gudang')
      )) {
        return 'Status pemulihan hanya dapat disesuaikan dalam Closeout oleh Pengawas atau Admin Gudang.';
      }
      if (restoreStatusChanged && nextWo.statusBeforeCloseout &&
        !['Menunggu Persetujuan Asman', 'Dikembalikan', 'Konstruksi', 'Verifikasi SJ', 'Selesai', 'Draf'].includes(nextWo.statusBeforeCloseout)) {
        return 'Status pemulihan Closeout tidak dikenal.';
      }

      if (lockToggle && user.role === 'Pengawas') {
        if (isLocking) {
          if (nextWo.status !== 'Closeout') return 'WO harus berstatus Closeout saat progres jasa dikunci.';
          if (!['Konstruksi', 'Verifikasi SJ', 'Selesai'].includes(prevWo.status) ||
            (prevWo.approvalStatus !== undefined && prevWo.approvalStatus !== 'APPROVED')) {
            return 'Closeout hanya dapat dilakukan pada WO terbit yang sedang atau sudah menjalani pekerjaan.';
          }
          const expectedSupervisorName = user.supervisorName || user.name;
          if (!nextWo.progressLockedAt || (nextWo.progressLockedBy || '').trim().toLowerCase() !== expectedSupervisorName.trim().toLowerCase()) {
            return 'Identitas dan waktu penguncian Closeout harus berasal dari Pengawas yang login.';
          }
          if (nextWo.progressStatus === 'MENUNGGU_VERIFIKASI_PROGRESS') {
            return 'Pengajuan progres vendor harus disetujui atau ditolak sebelum Closeout.';
          }
          if (nextWo.progressStatus === 'DITOLAK') {
            return 'Progres jasa yang ditolak harus diselesaikan sebelum Closeout.';
          }
          if ((nextWo.jasaItems || []).length > 0 && nextWo.progressStatus !== 'DISETUJUI' && !nextWo.progressVerifiedAt) {
            return 'Progres jasa harus disahkan Pengawas sebelum Closeout.';
          }
          const hasMaterialOrDelivery = (nextWo.materials || []).some((m) => (m.qtyTaken || 0) > 0) ||
            Boolean(nextWo.suratJalanNumber || (nextWo.suratJalanList || []).length > 0);
          if (hasMaterialOrDelivery && nextWo.sjVerificationStatus !== 'SESUAI') {
            return 'Surat Jalan harus berstatus SESUAI sebelum Closeout.';
          }
        }

        if (isUnlocking) {
          if (nextWo.status === 'Closeout' || nextWo.statusBeforeCloseout || nextWo.progressLockedAt || nextWo.progressLockedBy) {
            return 'Data Closeout harus dipulihkan dan metadata kunci dibersihkan saat membuka kunci.';
          }
          const hasFinalSweeping = sweepings.some((swp) =>
            swp.status === 'DISETUJUI_GUDANG' && (swp.woIds || []).includes(id)
          );
          if (prevWo.returStatus === 'RETUR_DISETUJUI' || hasFinalSweeping) {
            return 'Closeout tidak dapat dibuka setelah retur atau Sweeping disetujui final oleh Gudang.';
          }
        }
      }
    }

    if ((user.role === 'Vendor' || user.role === 'Pengawas') && prevWo) {
      const roleProtectedFields = user.role === 'Pengawas'
        ? protectedFields.filter((field) => !['reservationStatus', 'reservationLink', 'reservationNumber', 'reservationNumberNonStock', 'reservationDate', 'reservationNotes', 'reservationNotesNonStock', 'isHold', 'holdReason'].includes(field))
        : protectedFields;
      for (const field of roleProtectedFields) {
        if (!equal((nextWo as unknown as Record<string, unknown>)[field], (prevWo as unknown as Record<string, unknown>)[field])) {
          return `${user.role} tidak berwenang mengubah field Work Order ${field}.`;
        }
      }
      if (user.role === 'Vendor' && (nextWo.status !== prevWo.status || Boolean(nextWo.progressJasaLocked) !== Boolean(prevWo.progressJasaLocked) || nextWo.progressLockedAt !== prevWo.progressLockedAt || nextWo.progressLockedBy !== prevWo.progressLockedBy || nextWo.statusBeforeCloseout !== prevWo.statusBeforeCloseout)) {
        return 'Vendor tidak berwenang mengubah status atau kunci penutupan Work Order.';
      }
      if (user.role === 'Vendor') {
        const vendorProtected = [
          'sjVerificationStatus', 'sjVerifiedAt', 'sjVerifiedBy', 'sjVerificationNotes',
          'pengawasRealizationVerified', 'pengawasRealizationVerifiedAt', 'pengawasRealizationVerifiedBy', 'pengawasRealizationNotes',
          'progressVerifiedAt', 'progressVerifiedBy', 'progressRejectedReason',
          'returApprovedAt', 'returApprovedBy', 'returRejectedAt', 'returRejectedBy', 'returRejectionReason',
          'progress', 'progressMaterial', 'progressJasa', 'milestones',
        ];
        for (const field of vendorProtected) {
          if (!equal((nextWo as unknown as Record<string, unknown>)[field], (prevWo as unknown as Record<string, unknown>)[field])) {
            return `Vendor tidak berwenang mengubah hasil verifikasi ${field}.`;
          }
        }
        if (nextWo.progressStatus !== prevWo.progressStatus && nextWo.progressStatus !== 'MENUNGGU_VERIFIKASI_PROGRESS') {
          return 'Vendor hanya dapat mengirim progres untuk diverifikasi, bukan menetapkan hasil verifikasi.';
        }
        if (nextWo.progressStatus === 'MENUNGGU_VERIFIKASI_PROGRESS' && nextWo.progressSubmittedBy !== prevWo.vendor) {
          return 'Identitas pengirim progres harus sesuai dengan vendor pada Work Order.';
        }
        if (prevWo.returStatus === 'RETUR_DISETUJUI' && nextWo.returStatus !== prevWo.returStatus) {
          return 'Vendor tidak dapat mengubah retur yang telah disetujui Gudang.';
        }
        if (nextWo.returStatus !== prevWo.returStatus && nextWo.returStatus !== 'MENUNGGU_VERIFIKASI_PENGAWAS') {
          return 'Vendor hanya dapat mengajukan retur untuk diverifikasi.';
        }
        const previousSj = new Map((prevWo.suratJalanList || []).map((sj) => [sj.suratJalanNumber, sj]));
        for (const sj of nextWo.suratJalanList || []) {
          const oldSj = previousSj.get(sj.suratJalanNumber);
          if (oldSj && ['status', 'verifiedAt', 'verifiedBy', 'verificationNotes'].some((key) => !equal((sj as unknown as Record<string, unknown>)[key], (oldSj as unknown as Record<string, unknown>)[key]))) {
            return 'Vendor tidak berwenang mengubah hasil pemeriksaan Surat Jalan.';
          }
          if (!oldSj && (sj.status && sj.status !== 'BELUM_DIPERIKSA' || sj.verifiedAt || sj.verifiedBy || sj.verificationNotes)) {
            return 'Vendor tidak berwenang membuat Surat Jalan dengan hasil pemeriksaan.';
          }
        }
      }
      const stripMaterialMutableFields = (m: WorkOrderRecord['materials'][number]) => user.role === 'Vendor'
        ? ({ ...m, qtyInstalled: undefined, qtyReturned: undefined, returConditionNote: undefined, qtyTaken: undefined, qtyTakenSap: undefined, qtyTakenNonSap: undefined, isTaken: undefined, takenAt: undefined, vendorNotes: undefined })
        : ({ ...m, isVerified: undefined, verificationNote: undefined, qtyReturnedAccepted: undefined, qtyReserved: undefined, qtyReservedSap: undefined, qtyReservedNonSap: undefined, isHold: undefined, holdReason: undefined });
      if (!equal(nextWo.materials?.map(stripMaterialMutableFields), prevWo.materials?.map(stripMaterialMutableFields))) {
        return `${user.role} tidak berwenang mengubah spesifikasi atau alokasi material Work Order.`;
      }
      if (user.role === 'Vendor' && !equal(nextWo.jasaItems, prevWo.jasaItems)) {
        return 'Vendor hanya dapat mengirim draft progres; realisasi resmi item jasa ditetapkan melalui verifikasi Pengawas.';
      }
      if (user.role === 'Vendor' && !equal(nextWo.pendingJasaItems?.map((j) => ({ ...j, qtyRealisasi: undefined, catatan: undefined, kendala: undefined, evidencePhoto: undefined, evidenceCaption: undefined })), prevWo.pendingJasaItems?.map((j) => ({ ...j, qtyRealisasi: undefined, catatan: undefined, kendala: undefined, evidencePhoto: undefined, evidenceCaption: undefined })))) {
        return 'Vendor tidak berwenang mengubah target atau tarif pada draft progres jasa.';
      }
    }

    if (user.role === 'Approval' && !prevWo) {
      return 'Role Approval tidak berwenang membuat Work Order.';
    }

    if (user.role === 'Approval' && prevWo) {
      const approvalFields = new Set([
        'status', 'approvalStatus', 'rejectionReason', 'approvedAt',
        'approverName', 'approverRole', 'approverSignature', 'catatan', 'daftungId',
      ]);
      const before = prevWo as unknown as Record<string, unknown>;
      const after = nextWo as unknown as Record<string, unknown>;
      for (const field of new Set([...Object.keys(before), ...Object.keys(after)])) {
        if (!approvalFields.has(field) && !equal(before[field], after[field])) {
          return `Approval hanya dapat mengubah keputusan dan catatan persetujuan WO, bukan field ${field}.`;
        }
      }
      if (nextWo.approvalStatus !== prevWo.approvalStatus) {
        if (prevWo.approvalStatus !== 'PENDING' && prevWo.approvalStatus !== 'REJECTED' && prevWo.approvalStatus !== 'DRAFT') {
          return 'WO hanya dapat diputuskan jika masih menunggu persetujuan atau diajukan ulang.';
        }
        if (nextWo.approvalStatus === 'APPROVED') {
          if (nextWo.status !== 'Konstruksi' || !nextWo.approvedAt) {
            return 'Keputusan setuju harus menetapkan status Konstruksi dan waktu persetujuan.';
          }
          const sessionApproverRole = (user.unit || '').trim() || user.role;
          if (nextWo.approverName !== user.name || nextWo.approverRole !== sessionApproverRole) {
            return 'Identitas approver harus sesuai dengan nama dan unit pada sesi login.';
          }
        } else if (nextWo.approvalStatus === 'REJECTED') {
          if (nextWo.status !== 'Dikembalikan' || !(nextWo.rejectionReason || '').trim()) {
            return 'Keputusan revisi harus mengembalikan WO dan mencantumkan alasannya.';
          }
        } else {
          return 'Approval hanya dapat menyetujui atau mengembalikan WO.';
        }
      } else {
        const changedFields = new Set([...Object.keys(before), ...Object.keys(after)].filter((field) => !equal(before[field], after[field])));
        const unrelatedDecisionFields = [...changedFields].filter((field) => field !== 'daftungId');
        if (unrelatedDecisionFields.length > 0) return 'Perubahan keputusan WO harus disertai keputusan persetujuan yang baru.';
        if (changedFields.has('daftungId')) {
          const approvedSibling = incomingRows.find((candidate) =>
            candidate.id !== id && candidate.approvalStatus === 'APPROVED' &&
            existingMap.get(candidate.id)?.approvalStatus !== 'APPROVED' &&
            candidate.daftungId === nextWo.daftungId
          );
          if (!approvedSibling) return 'Tautan Daftung hanya dapat diselaraskan sebagai bagian dari persetujuan WO terkait.';
        }
      }
    }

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

/** Validasi kepemilikan transaksi; perubahan hasil pemeriksaan hanya untuk Pengawas/Gudang. */
export function validateTransactionMutationByRole(
  user: UserProfile,
  slice: 'reservationTransactions' | 'vendorPickupTransactions',
  touchedIds: string[],
  deletedIds: string[],
  incomingRows: Array<Record<string, unknown>>,
  existingRows: Array<Record<string, unknown>>,
  workOrders: WorkOrderRecord[]
): string | null {
  if (user.role === 'Super Admin' || user.role === 'Admin WO' || user.role === 'Admin Daftung' || user.role === 'Admin Gudang') return null;
  const woMap = new Map(workOrders.map((wo) => [wo.id, wo]));
  const before = new Map(existingRows.map((row) => [String(row.id), row]));
  const after = new Map(incomingRows.map((row) => [String(row.id), row]));
  if (deletedIds.length && user.role === 'Pengawas') return 'Pengawas tidak berwenang menghapus riwayat transaksi.';
  const ownsWo = (row: Record<string, unknown>) => {
    const wo = woMap.get(String(row.woId || ''));
    if (!wo) return false;
    if (user.role === 'Vendor') return isWoOwnedByVendor(wo, user);
    if (user.role === 'Pengawas') return isWoAssignedToSupervisor(wo, user);
    return false;
  };
  for (const id of [...touchedIds, ...deletedIds]) {
    const oldRow = before.get(id);
    const newRow = after.get(id);
    if (user.role === 'Vendor' && slice !== 'vendorPickupTransactions') return 'Vendor tidak berwenang mengubah transaksi reservasi.';
    if (user.role === 'Pengawas' && slice !== 'reservationTransactions' && slice !== 'vendorPickupTransactions') return 'Akses transaksi ditolak.';
    if (oldRow && !ownsWo(oldRow)) return `Akses ditolak: transaksi ${id} bukan bagian dari WO yang menjadi tanggung jawab Anda.`;
    if (newRow && !ownsWo(newRow)) return `Akses ditolak: transaksi ${id} merujuk WO di luar tanggung jawab Anda.`;
    if (user.role === 'Vendor' && slice === 'vendorPickupTransactions') {
      if (oldRow && !newRow) return 'Vendor tidak berwenang menghapus riwayat pengambilan.';
      if (oldRow && newRow) {
        for (const field of ['status', 'verifiedAt', 'verifiedBy', 'verificationNotes']) {
          if (stableValue(oldRow[field]) !== stableValue(newRow[field])) return 'Vendor tidak berwenang mengubah status verifikasi Surat Jalan.';
        }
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
  existingRows: SweepingRecord[],
  workOrders: WorkOrderRecord[] = []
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
    if (user.role === 'Pengawas') return 'Pengawas tidak berwenang menghapus dokumen Sweeping.';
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
      const woMap = new Map(workOrders.map((wo) => [wo.id, wo]));
      for (const woId of next.woIds || []) {
        const relatedWo = woMap.get(woId);
        if (!relatedWo || !isWoOwnedByVendor(relatedWo, user)) {
          return `Vendor tidak berwenang mengaitkan Sweeping ke WO ${woId} milik pihak lain.`;
        }
      }
      if (prev) {
        for (const field of ['ttdPengawasName', 'ttdPengawasSignature', 'ttdGudangName', 'ttdGudangSignature', 'ttdAsmanName', 'ttdAsmanSignature', 'verifiedAt', 'approvedAt', 'rejectionReason', 'rejectedBy', 'rejectedAt']) {
          if (stableValue((next as unknown as Record<string, unknown>)[field]) !== stableValue((prev as unknown as Record<string, unknown>)[field])) {
            return 'Vendor tidak berwenang mengubah verifikasi atau persetujuan dokumen Sweeping.';
          }
        }
      }
    }

    if (user.role === 'Pengawas') {
      if (!prev) return 'Pengawas tidak berwenang membuat dokumen Sweeping baru.';
      if (!(next.woIds || []).some((woId) => {
        const wo = workOrders.find((row) => row.id === woId);
        return wo && isWoAssignedToSupervisor(wo, user);
      })) return 'Akses ditolak: dokumen Sweeping tidak terkait WO yang ditugaskan kepada Anda.';
      if (next.status === 'DISETUJUI_GUDANG' && (!prev || prev.status !== 'DISETUJUI_GUDANG')) {
        return 'Persetujuan akhir Sweeping hanya dapat dilakukan oleh Admin Gudang.';
      }
      if (prev) {
        for (const field of ['ttdGudangName', 'ttdGudangSignature', 'ttdAsmanName', 'ttdAsmanSignature', 'approvedAt']) {
          if (stableValue((next as unknown as Record<string, unknown>)[field]) !== stableValue((prev as unknown as Record<string, unknown>)[field])) {
            return 'Pengawas tidak berwenang mengubah persetujuan Gudang atau Asman.';
          }
        }
        const supervisorAllowed = new Set(['status', 'ttdPengawasName', 'ttdPengawasSignature', 'verifiedAt', 'rejectionReason', 'rejectedBy', 'rejectedAt']);
        const nextRecord = next as unknown as Record<string, unknown>;
        const prevRecord = prev as unknown as Record<string, unknown>;
        for (const field of new Set([...Object.keys(nextRecord), ...Object.keys(prevRecord)])) {
          if (!supervisorAllowed.has(field) && stableValue(nextRecord[field]) !== stableValue(prevRecord[field])) {
            return `Pengawas tidak berwenang mengubah field dokumen Sweeping ${field}.`;
          }
        }
        if (next.status !== prev.status && next.status !== 'DIVERIFIKASI_PENGAWAS' && next.status !== 'DRAFT') {
          return 'Pengawas hanya dapat memverifikasi atau mengembalikan Sweeping ke draft.';
        }
      }
    }
  }

  return null;
}

export function validateStockMutationByRole(
  user: UserProfile,
  touchedKeys: string[],
  deletedKeys: string[],
  incomingRows: Array<Record<string, unknown>>,
  existingRows: Array<Record<string, unknown>>
): string | null {
  if (user.role !== 'Pengawas') return null;
  if (deletedKeys.length) return 'Pengawas tidak berwenang menghapus data master stok.';
  const before = new Map(existingRows.map((row) => [String(row.code), row]));
  const after = new Map(incomingRows.map((row) => [String(row.code), row]));
  const allowed = new Set(['qtyAlokasi', 'qtySisa', 'status', 'lastUpdatedAt']);
  for (const key of touchedKeys) {
    const oldRow = before.get(key);
    const newRow = after.get(key);
    if (!oldRow || !newRow) return 'Pengawas tidak berwenang menambah atau menghapus master stok.';
    for (const field of new Set([...Object.keys(oldRow), ...Object.keys(newRow)])) {
      if (!allowed.has(field) && stableValue(oldRow[field]) !== stableValue(newRow[field])) {
        return `Pengawas tidak berwenang mengubah data stok ${field}.`;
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
