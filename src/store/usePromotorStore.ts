import { create } from 'zustand';
import {
  Role,
  UserProfile,
  SurveyRecord,
  DaftungRecord,
  WorkOrderRecord,
  StockMaterial,
  AuditRecord,
  PoleData,
  ApplyWoInputParams,
  VendorRecord,
  ContractRecord,
  WoMaterialItem,
  WoJasaItem,
  SupervisorRecord,
  MaterialContractRecord,
  WoMilestones,
  StandardConstructionRules,
  ReservationTransaction,
  VendorPickupTransaction,
  SweepingRecord,
  PenyulangRecord,
  UlpRecord,
  KhsCatalogOverrideRecord
} from '@/types';
import { SEED_USERS, canAccessPage } from '@/lib/permissions';
import { calculateRabFromSurvey } from '@/data/rabMasterData';
import { isTiangRabRow } from '@/data/surveyRabCalculator';
import {
  computeAutoMaterialRealizationFromJasa,
  getTug10JasaGateStatus,
  isWoSelesaiOpsiA,
} from '@/lib/jasaToMaterialMapper';
import { checkWoSweepingEligibility, deriveSweepingGroupsFromWos } from '@/lib/sweepingMapper';
import {
  SEED_CONSTRUCTION_RULES,
  SEED_SURVEYS,
  SEED_DAFTUNGS,
  SEED_RESERVATION_TX,
  SEED_PICKUP_TX,
  SEED_WORK_ORDERS,
  SEED_STOCKS,
  SEED_MATERIAL_CODE_MAP,
  SEED_AUDITS,
  SEED_KHS_PRICES,
  SEED_KHS_OVERRIDES,
  SEED_VENDORS,
  SEED_CONTRACTS,
  SEED_MATERIAL_CONTRACTS,
  SEED_SUPERVISORS,
  SEED_SWEEPINGS,
  SEED_PENYULANGS,
  SEED_ULPS,
} from '@/data/seedData';

function makeUniqueId(prefix: string, existingIds: Iterable<string>, digits = 4): string {
  const taken = new Set(existingIds);
  const mod = 10 ** digits;
  const seq = Number(String(Date.now()).slice(-digits)) || 1;
  for (let i = 0; i < mod; i++) {
    const candidate = `${prefix}-${String((seq + i) % mod).padStart(digits, '0')}`;
    if (!taken.has(candidate)) return candidate;
  }
  return `${prefix}-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
}

function calcStockStatus(qtySisa: number): 'Aman' | 'Menipis' | 'Kritis' {
  return qtySisa > 3 ? 'Aman' : qtySisa > 0 ? 'Menipis' : 'Kritis';
}

function computeWoReservationStatus(
  w: Pick<WorkOrderRecord, 'isHold' | 'reservationNumber' | 'reservationNumberNonStock'>,
  mats: WoMaterialItem[],
  forceHold?: boolean
): WorkOrderRecord['reservationStatus'] {
  if (forceHold ?? w.isHold) return 'Hold';
  const hasResNo = Boolean(w.reservationNumber || w.reservationNumberNonStock);
  const hasAnyResOrTaken = mats.some((m) => (m.qtyReserved || 0) > 0 || (m.qtyTaken || 0) > 0);
  if (!hasResNo && !hasAnyResOrTaken) return 'Belum Reservasi';
  const isAllTaken =
    mats.length > 0 &&
    mats.every((m) => !m.isHold && (m.qtyTaken || 0) >= (m.qtyAllocated || m.qtyReksis || 1));
  if (isAllTaken) return 'Selesai';
  const hasTakenAny = mats.some((m) => (m.qtyTaken || 0) > 0);
  if (hasTakenAny) return 'Siap Ambil Sebagian';
  return 'Siap Ambil';
}

function validateSweepingItemsBalance(items: SweepingRecord['items']): string | null {
  if (!items || items.length === 0) {
    return 'Daftar item Sweeping Material tidak boleh kosong.';
  }
  const byMaterial = new Map<string, { pick: number; inst: number; retSisa: number }>();
  for (const it of items) {
    const matName = (it.material || '').trim();
    if (!matName) {
      return 'Terdapat baris material tanpa nama material. Mohon lengkapi atau hapus baris kosong.';
    }
    const pick = Number(it.volPengambilan) || 0;
    const inst = Number(it.volTerpasang) || 0;
    const ret = Number(it.volDikembalikan) || 0;
    if (pick < 0 || inst < 0 || ret < 0) {
      return `Volume pada material "${matName}" tidak boleh bernilai negatif.`;
    }
    if (ret > 0 && (!it.noTug10 || !it.noTug10.trim() || it.noTug10.trim() === '—')) {
      return `Nomor Good Issue (GI) Pengembalian wajib diisi terlebih dahulu di menu Mutasi Material untuk material dikembalikan "${matName}".`;
    }
    const isPureBongkaran =
      pick === 0 && inst === 0 && (it.ketDikembalikan || '').toUpperCase().includes('BONGKARAN');
    if (isPureBongkaran) continue;

    const cur = byMaterial.get(matName) || { pick: 0, inst: 0, retSisa: 0 };
    cur.pick += pick;
    cur.inst += inst;
    cur.retSisa += ret;
    byMaterial.set(matName, cur);
  }

  for (const [matName, tot] of byMaterial.entries()) {
    if (Math.abs(tot.pick - (tot.inst + tot.retSisa)) > 1e-6) {
      return `Neraca material "${matName}" belum seimbang: Pengambilan (${tot.pick}) harus sama dengan Terpasang (${tot.inst}) + Dikembalikan (${tot.retSisa}).`;
    }
  }
  return null;
}

/**
 * Sweeping wajib 100% berelasi ke TUG-9 & TUG-10 WO terkait:
 * tidak boleh ada baris material liar, dan total per material harus sama persis
 * dengan hasil turunan otomatis dari data TUG-9 / TUG-10 vendor.
 */
function validateSweepingAgainstTug(
  items: SweepingRecord['items'],
  woIds: string[],
  workOrders: WorkOrderRecord[]
): string | null {
  if (!woIds || woIds.length === 0) {
    return 'Sweeping wajib terhubung minimal ke satu Work Order (TUG-9 & TUG-10).';
  }
  const targets = workOrders.filter((w) => woIds.includes(w.id));
  if (targets.length !== woIds.length) {
    return 'Terdapat Work Order pada Sweeping yang tidak ditemukan.';
  }
  for (const w of targets) {
    const elig = checkWoSweepingEligibility(w);
    if (!elig.eligible) {
      return `WO ${w.noWorkOrder || w.id} belum siap Sweeping: ${elig.reason}.`;
    }
  }
  const expected = deriveSweepingGroupsFromWos(targets);
  const expMap = new Map(expected.map((g) => [g.material.trim(), g]));
  const actMap = new Map<string, { pick: number; inst: number; ret: number }>();
  for (const it of items || []) {
    const key = (it.material || '').trim();
    if (!expMap.has(key)) {
      return `Material "${key}" tidak terdapat pada TUG-9 WO terkait — baris manual tidak diizinkan.`;
    }
    const cur = actMap.get(key) || { pick: 0, inst: 0, ret: 0 };
    cur.pick += Number(it.volPengambilan) || 0;
    cur.inst += Number(it.volTerpasang) || 0;
    cur.ret += Number(it.volDikembalikan) || 0;
    actMap.set(key, cur);
  }
  for (const [key, g] of expMap.entries()) {
    const a = actMap.get(key) || { pick: 0, inst: 0, ret: 0 };
    if (
      Math.abs(a.pick - g.totalPick) > 1e-6 ||
      Math.abs(a.inst - g.totalInstalled) > 1e-6 ||
      Math.abs(a.ret - g.totalReturned) > 1e-6
    ) {
      return `Volume material "${key}" tidak sesuai data TUG-9/TUG-10 (Ambil ${g.totalPick}, Terpasang ${g.totalInstalled}, Retur ${g.totalReturned}).`;
    }
  }
  return null;
}

function findMatchingStockIndex(
  stocks: StockMaterial[],
  materialCodeMap: Record<string, string>,
  item: { kode?: string; material: string }
): number {
  const rawKode = (item.kode || '').trim();
  const mappedKode = rawKode ? (materialCodeMap[rawKode] || rawKode) : '';
  if (mappedKode) {
    const byCode = stocks.findIndex((st) => st.code.trim() === mappedKode);
    if (byCode >= 0) return byCode;
  }
  const normName = item.material.trim().toLowerCase();
  if (normName) {
    return stocks.findIndex((st) => st.name.trim().toLowerCase() === normName);
  }
  return -1;
}

export function loadStoredUsers(): UserProfile[] | null {
  return null;
}

function persistUsers(_users: UserProfile[]) {
  void _users;
}

export function generateDaftungId(existingDaftungs: { id?: string }[] = []): string {
  const now = new Date();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const yyyy = String(now.getFullYear());

  let maxSeq = 0;
  for (const d of existingDaftungs) {
    if (!d.id) continue;
    const parts = d.id.split('-');
    // Cocokkan pola DF-{pelanggan keberapa}-{bulan}-{tahun}
    if (parts.length === 4 && parts[0] === 'DF' && parts[2] === mm && parts[3] === yyyy) {
      const seq = parseInt(parts[1], 10);
      if (!isNaN(seq) && seq > maxSeq) {
        maxSeq = seq;
      }
    }
  }

  // Jika belum ada pada pola baru, jadikan pelanggan ke (jumlah data + 1)
  const nextSeq = maxSeq > 0 ? maxSeq + 1 : (existingDaftungs.length + 1);
  return `DF-${nextSeq}-${mm}-${yyyy}`;
}

interface PromotorState {
  currentRole: Role;
  setCurrentRole: (role: Role) => void;
  currentUser: UserProfile;
  setCurrentUser: (user: UserProfile) => void;
  users: UserProfile[];
  setUsers: (users: UserProfile[]) => void;
  addUser: (user: Omit<UserProfile, 'id'> & { id?: string }) => string;
  updateUser: (id: string, updates: Partial<UserProfile>) => void;
  deleteUser: (id: string) => void;
  currentPage: string;
  setCurrentPage: (page: string) => void;

  // Surveys
  surveys: SurveyRecord[];
  addSurvey: (survey: Omit<SurveyRecord, 'id' | 'createdAt' | 'status'> & { poles: PoleData[]; isOfflineDraft?: boolean }) => string;
  syncOfflineSurvey: (id: string) => void;
  syncAllOfflineSurveys: () => void;
  updateSurvey: (id: string, partial: Partial<SurveyRecord>) => void;
  updateSurveyPoles: (id: string, poles: PoleData[]) => void;
  updateSurveyStatus: (id: string, status: SurveyRecord['status']) => void;
  returnSurveyToRevision: (surveyId: string, reason: string, officerName: string) => void;
  deleteSurvey: (id: string) => void;

  // Daftung
  daftungs: DaftungRecord[];
  activeDaftungTab: 'ap2t' | 'daftung';
  setActiveDaftungTab: (tab: 'ap2t' | 'daftung') => void;
  addDaftungFromSurvey: (surveyId: string, finalName: string, finalIdpel: string) => string;
  updateDaftungDoc: (id: string, doc: 'nidi' | 'slo', val: boolean) => void;
  deleteDaftung: (id: string) => void;
  revertDaftungToAp2t: (id: string) => void;

  // Work Orders
  workOrders: WorkOrderRecord[];
  createWorkOrdersFromDaftung: (
    daftungId: string,
    idpel: string,
    customerName: string,
    customParams?: Omit<ApplyWoInputParams, 'daftungId' | 'idpel' | 'customerName'>
  ) => boolean | void;
  /** `false` berarti sistem menolak persetujuan (WO hilang / pagu tidak cukup). */
  approveWorkOrder: (
    id: string,
    approverData?: { name?: string; role?: string; signature?: string; catatan?: string }
  ) => boolean;
  rejectWorkOrder: (id: string, reason: string) => void;
  resubmitWorkOrder: (id: string, updates?: Partial<WorkOrderRecord>) => void;
  submitWoToAsman: (id: string) => void;
  /**
   * Revisi volume rencana oleh Asman sebelum WO disetujui. Array volume mengikuti
   * urutan `materials` dan `jasaItems` WO. `false` = ditolak (bukan antrean / tidak valid).
   */
  updateWoVolumes: (
    id: string,
    volumes: { materials: number[]; jasaItems: number[] },
    editedBy?: string
  ) => boolean;
  removeWoMaterialItem: (woId: string, itemIndex: number) => void;
  removeWoJasaItem: (woId: string, itemIndex: number) => void;
  addWoMaterialItem: (
    woId: string,
    item: Omit<WoMaterialItem, 'qtyAllocated'>
  ) => boolean;
  addWoJasaItem: (
    woId: string,
    item: { deskripsi: string; subKategori: string; unit: string; qtyTarget: number; hargaSatuan: number; kode?: string }
  ) => boolean;
  updateWoSignatures: (
    woId: string,
    signatures: {
      approverName?: string;
      approverRole?: string;
      approverSignature?: string;
      creatorName?: string;
      creatorRole?: string;
      creatorSignature?: string;
    }
  ) => void;
  reassignSupervisor: (
    woId: string,
    supervisorType: '1' | '2',
    newSupervisorName: string,
    reason: string,
    changedBy: string
  ) => void;
  selectedDaftungIdForWo: string | null;
  setSelectedDaftungIdForWo: (id: string | null) => void;
  openApplyWoFromDaftung: (daftungId: string) => void;
  updateWoProgress: (
    id: string, 
    progress: number, 
    note?: string, 
    progressMaterial?: number, 
    progressJasa?: number, 
    updatedJasaItems?: WoJasaItem[], 
    updatedMaterials?: WoMaterialItem[],
    milestones?: WoMilestones
  ) => void;
  updateWoReservation: (id: string, status: WorkOrderRecord['reservationStatus']) => void;
  reserveMaterialWo: (
    woId: string,
    reservationNumber: string,
    reservationDate: string,
    updatedMaterials?: WoMaterialItem[],
    isHold?: boolean,
    holdReason?: string,
    notes?: string,
    reservationNumberNonStock?: string
  ) => void;
  updateWoMaterialItem: (
    woId: string,
    materialName: string,
    updates: Partial<WoMaterialItem>
  ) => void;
  replaceMaterialWo: (
    woId: string,
    originalMaterial: string,
    replacementMaterial: string,
    qty: number,
    reason: string
  ) => void;
  holdMaterialWo: (woId: string, holdReason: string) => void;
  unholdMaterialWo: (woId: string) => void;
  vendorConfirmMaterialTaken: (
    woId: string,
    sjNumber: string,
    sjDate: string,
    photoUrl: string | string[],
    materialsTaken: {
      material: string;
      qtyTaken: number;
      qtyTakenSap?: number;
      qtyTakenNonSap?: number;
      qtyTakenBatch?: number;
      channel?: 'SAP' | 'NON_SAP';
    }[],
    notes?: string,
    reservationNumber?: string,
    giNumber?: string,
    receiptPhotos?: string[]
  ) => void;
  pengawasVerifyReceipt: (
    woId: string,
    verifiedMaterials: { material: string; qtyTaken: number; qtyVendorClaim?: number; note?: string }[],
    notes: string,
    verifierName: string,
    suratJalanNumber?: string
  ) => void;
  updateWoGiInfo: (
    woId: string,
    giNumber: string,
    giStatus: 'Sistem' | 'Non-Sistem',
    catatan?: string,
    userInputBy?: string,
    sjId?: string
  ) => void;
  vendorSubmitRealization: (
    woId: string,
    items: { material: string; qtyInstalled: number; qtyReturned: number; notes?: string }[],
    vendorNotes: string,
    slipReturNumber?: string,
    slipReturDate?: string,
    slipReturPhotos?: string[]
  ) => boolean;
  adminGudangApproveRetur: (
    woId: string,
    adminName: string,
    notes?: string,
    returGiNumber?: string,
    itemDecisions?: { material: string; qtyAccepted: number; conditionNote?: string }[]
  ) => void;
  updateWoReturGiInfo: (
    woId: string,
    returGiNumber: string,
    userInputBy?: string
  ) => void;
  adminGudangRejectRetur: (
    woId: string,
    adminName: string,
    reason: string
  ) => void;

  // Histori Transaksi Reservasi & Pengambilan Bertahap
  reservationTransactions: ReservationTransaction[];
  vendorPickupTransactions: VendorPickupTransaction[];
  pengawasVerifyRealization: (
    woId: string,
    verifiedItems: { material: string; qtyInstalled: number; qtyReturned: number; verificationNote?: string }[],
    notes: string,
    verifierName: string
  ) => void;
  toggleMaterialTaken: (woId: string, materialName: string, isTaken: boolean) => void;
  uploadSuratJalan: (woId: string, sjNumber: string, photoUrl?: string) => void;
  verifySuratJalan: (
    woId: string,
    verifiedMaterials: {
      material: string;
      qtyInstalled: number;
      qtyReturned: number;
      verificationNote?: string;
    }[],
    generalNotes?: string,
    verifierName?: string
  ) => void;
  deleteWorkOrder: (id: string) => void;
  /** Super Admin: hapus paksa WO beserta transaksi terkait & kembalikan stok gudang. */
  forceDeleteWorkOrder: (id: string) => void;
  cleanupDuplicateSuratJalan: (woId?: string) => void;

  // Master Vendors (Rekanan Jasa) & Kontrak SPK
  vendors: VendorRecord[];
  addVendor: (vendor: Omit<VendorRecord, 'id'>) => VendorRecord;
  updateVendor: (id: string, updates: Partial<VendorRecord>) => void;
  deleteVendor: (id: string) => void;

  contracts: ContractRecord[];
  addContract: (contract: Omit<ContractRecord, 'id' | 'usedPagu' | 'createdAt'>) => void;
  updateContract: (id: string, updates: Partial<ContractRecord>) => void;
  deleteContract: (id: string) => void;

  // Master Material (Kontrak Material)
  materialContracts: MaterialContractRecord[];
  addMaterialContract: (contract: Omit<MaterialContractRecord, 'id'>) => void;
  updateMaterialContract: (id: string, updates: Partial<MaterialContractRecord>) => void;
  deleteMaterialContract: (id: string) => void;

  // Master Pengawas
  supervisors: SupervisorRecord[];
  addSupervisor: (supervisor: Omit<SupervisorRecord, 'id'>) => void;
  updateSupervisor: (id: string, updates: Partial<SupervisorRecord>) => void;
  deleteSupervisor: (id: string) => void;

  // Master Penyulang & ULP
  penyulangs: PenyulangRecord[];
  addPenyulang: (penyulang: Omit<PenyulangRecord, 'id'>) => void;
  updatePenyulang: (id: string, updates: Partial<PenyulangRecord>) => void;
  deletePenyulang: (id: string) => void;

  ulps: UlpRecord[];
  addUlp: (ulp: Omit<UlpRecord, 'id'>) => void;
  updateUlp: (id: string, updates: Partial<UlpRecord>) => void;
  deleteUlp: (id: string) => void;

  // Stocks
  stocks: StockMaterial[];
  materialCodeMap: Record<string, string>; // mapping id -> nomorMaterial atau oldCode -> newCode
  updateMaterialCodeMapping: (materialIdOrOldCode: string, newCode: string) => void;
  updateStock: (oldCode: string, updates: Partial<StockMaterial> & { newCode?: string }) => void;
  addStock: (stock: StockMaterial) => void;
  deleteStock: (code: string) => void;

  // Audits
  audits: AuditRecord[];
  addAudit: (activity: string, object: string, source: string) => void;
  clearAudits: () => void;
  deleteAudit: (index: number) => void;

  // Master KHS Custom Prices & CRUD Catalog
  customKhsPrices: Record<string, number>;
  khsCatalogOverrides: KhsCatalogOverrideRecord[];
  updateKhsPrice: (id: string, newPrice: number, reason?: string) => void;
  upsertKhsOverride: (item: KhsCatalogOverrideRecord, reason?: string) => boolean;
  toggleKhsItemActive: (item: KhsCatalogOverrideRecord) => boolean;
  deleteKhsItem: (id: string) => boolean;
  bulkAdjustKhsPrices: (params: {
    paket: 'paket1' | 'paket2';
    entries: KhsCatalogOverrideRecord[];
    percent: number;
    tahunBerlaku?: string;
    reason?: string;
  }) => number;
  importKhsOverrides: (entries: KhsCatalogOverrideRecord[], reason?: string) => number;
  resetKhsPrice: (id: string) => void;
  resetAllKhsPrices: () => void;

  // Active RAB state
  activeRabSurveyId: string | null;
  activeRabPaket: 'paket1' | 'paket2';
  openRabForSurvey: (surveyId: string, paket?: 'paket1' | 'paket2') => void;

  // Toast notification
  toastMessage: string | null;
  showToast: (msg: string) => void;
  clearToast: () => void;

  // Standard Construction Rules (Aturan Master Standar untuk Menu Survey)
  constructionRules: StandardConstructionRules;
  updateConstructionRuleLabels: (
    network: 'jtm' | 'jtr',
    labels: { tiangLabel?: string; konstruksiLabel?: string; conductorLabel?: string }
  ) => void;
  updateConstructionTiangList: (
    network: 'jtm' | 'jtr',
    tiangList: string[]
  ) => void;
  updateConstructionKonstruksiList: (
    network: 'jtm' | 'jtr',
    konstruksiList: string[]
  ) => void;

  // Sweeping Material
  sweepings: SweepingRecord[];
  addSweeping: (record: Omit<SweepingRecord, 'id' | 'createdAt'>) => string;
  updateSweeping: (id: string, updates: Partial<SweepingRecord>) => void;
  deleteSweeping: (id: string) => void;

  // === Vendor Progress Submission & Verifikasi Pengawas ===
  vendorSubmitProgress: (woId: string, draftItems: WoJasaItem[], vendorLabel: string, note?: string, photos?: string[]) => void;
  pengawasApproveProgress: (woId: string, verifierName: string, catatan?: string, verifiedJasaItems?: WoJasaItem[]) => void;
  pengawasRejectProgress: (woId: string, verifierName: string, alasan: string) => void;
  pengawasLockProgressJasa: (woId: string, pengawasName: string) => void;
  pengawasUnlockProgressJasa: (woId: string, pengawasName: string) => void;
}

/**
 * Sumber identitas vendor tunggal untuk pilihan (dropdown/datalist) di modul hilir.
 *
 * Rekanan vendor tidak lagi memiliki layar master tersendiri — namanya cukup lahir
 * dari Master Kontrak (SPK), Work Order, atau Kontrak Material. Fungsi ini
 * menggabungkan daftar vendor seed dengan nama-nama yang muncul pada dokumen-dokumen
 * tersebut, sekaligus melengkapi jenis pekerjaan bila belum terdaftar.
 */
export const deriveVendorOptions = (
  base: VendorRecord[],
  sources: { vendorName?: string; jenisPekerjaan?: string }[]
): VendorRecord[] => {
  const byName = new Map<string, VendorRecord>();
  for (const v of base || []) {
    const name = (v?.name || '').trim();
    if (name) byName.set(name.toLowerCase(), v);
  }

  for (const s of sources || []) {
    const name = (s?.vendorName || '').trim();
    if (!name) continue;
    const key = name.toLowerCase();
    const jenis = s.jenisPekerjaan as VendorRecord['jenisPekerjaan'][number] | undefined;
    const existing = byName.get(key);

    if (existing) {
      const currentJenis = existing.jenisPekerjaan || [];
      if (jenis && !currentJenis.includes(jenis)) {
        byName.set(key, { ...existing, jenisPekerjaan: [...currentJenis, jenis] });
      }
      continue;
    }

    byName.set(key, {
      id: `VND-${key.replace(/[^a-z0-9]+/g, '-')}`,
      name,
      director: '—',
      address: '—',
      phone: '—',
      email: '—',
      jenisPekerjaan: jenis ? [jenis] : [],
      validFrom: '—',
      validTo: '—',
      status: 'AKTIF',
    });
  }

  return Array.from(byName.values());
};

/* ==========================================================================
   REALISASI PAGU KONTRAK
   Angka tidak pernah ditambah/dikurangi secara manual. Selalu dihitung ulang
   dari Work Order saat dibaca, sehingga tidak mungkin melayang karena approve
   ganda, delete, atau perpindahan kontrak.
   ========================================================================== */

/** Nilai kelompok Jasa suatu WO (Rp) dari volume rencana x harga satuan KHS. */
export const getWoJasaValue = (wo: WorkOrderRecord): number =>
  (wo.jasaItems || []).reduce(
    (total, item) => total + ((item.qtyTarget || 0) * (item.hargaSatuan || 0)),
    0
  );

/** Nilai kelompok Material suatu WO (Rp) dari volume rencana x harga satuan. */
export const getWoMaterialValue = (wo: WorkOrderRecord): number =>
  (wo.materials || []).reduce((total, m) => {
    const qty = m.qtyReksis || m.qtyAllocated || 0;
    return total + qty * (m.hargaSatuan || 0);
  }, 0);

/** Status WO yang sudah mengikat anggaran kontrak. */
const WO_COMMITTED_STATUSES: WorkOrderRecord['status'][] = ['Konstruksi', 'Verifikasi SJ', 'Selesai', 'Closeout'];

export const isWoCommittingPagu = (wo: WorkOrderRecord): boolean =>
  wo.approvalStatus === 'APPROVED' || WO_COMMITTED_STATUSES.includes(wo.status);

/** WO dalam tahap belum disetujui (Draf / Pengajuan ke Asman) yang volumenya masih boleh diedit. */
export const isWoEditable = (wo: WorkOrderRecord): boolean =>
  wo.status === 'Draf' ||
  wo.status === 'Menunggu Persetujuan Asman' ||
  wo.approvalStatus === 'DRAFT' ||
  wo.approvalStatus === 'PENDING';

/** WO di antrean Persetujuan Asman (tahap verifikasi oleh Asman Konstruksi). */
export const isWoPendingApproval = (wo: WorkOrderRecord): boolean =>
  wo.status === 'Menunggu Persetujuan Asman' || wo.approvalStatus === 'PENDING';

/**
 * Status WO yang sedang Closeout (progres jasa dikunci) tidak boleh tergeser oleh
 * alur lain; status hasil alur itu disimpan dan baru berlaku saat kunci dibuka.
 */
const applyWoStatus = (
  w: WorkOrderRecord,
  next: Exclude<WorkOrderRecord['status'], 'Closeout'>
): Pick<WorkOrderRecord, 'status' | 'statusBeforeCloseout'> =>
  w.progressJasaLocked ? { status: 'Closeout', statusBeforeCloseout: next } : { status: next };

/**
 * Pencocokan WO ke kontrak. `contractId` dipakai lebih dahulu; `spkNumber` hanya
 * jadi fallback untuk WO seed yang terbit sebelum tautan kontrak tersedia.
 */
export const woBelongsToContract = (wo: WorkOrderRecord, contract: ContractRecord): boolean => {
  if (wo.contractId) return wo.contractId === contract.id;
  return Boolean(wo.spkNumber) && wo.spkNumber === contract.spkNumber;
};

/** Beban WO ke kontrak mengikuti jenis pengadaan kontrak (jasa / material / keduanya). */
export const getWoContractValue = (wo: WorkOrderRecord, contract: ContractRecord): number => {
  switch (contract.tipePengadaan) {
    case 'MATERIAL':
      return getWoMaterialValue(wo);
    case 'JASA & MATERIAL':
      return getWoJasaValue(wo) + getWoMaterialValue(wo);
    case 'JASA':
    default:
      return getWoJasaValue(wo);
  }
};

export interface ContractRealization {
  nilaiPagu: number;
  terpakai: number;
  sisa: number;
  persen: number;
  woList: WorkOrderRecord[];
}

/** Realisasi sebuah kontrak, diturunkan dari WO yang tertaut dan sudah disetujui. */
export const getContractRealization = (
  contract: ContractRecord,
  workOrders: WorkOrderRecord[]
): ContractRealization => {
  const woList = (workOrders || []).filter(
    (w) => woBelongsToContract(w, contract) && isWoCommittingPagu(w)
  );
  const nilaiPagu = contract.nilaiKontrak || contract.totalPagu || 0;
  const terpakai = woList.reduce((sum, w) => sum + getWoContractValue(w, contract), 0);
  return {
    nilaiPagu,
    terpakai,
    sisa: nilaiPagu - terpakai,
    persen: nilaiPagu > 0 ? Math.round((terpakai / nilaiPagu) * 1000) / 10 : 0,
    woList,
  };
};

/** Realisasi seluruh kontrak dalam satu kali jalan (untuk kartu KPI). */
export const sumContractRealization = (
  contracts: ContractRecord[],
  workOrders: WorkOrderRecord[]
): { totalPagu: number; terpakai: number; sisa: number; persen: number } => {
  const rows = (contracts || []).map((c) => getContractRealization(c, workOrders));
  const totalPagu = rows.reduce((s, r) => s + r.nilaiPagu, 0);
  const terpakai = rows.reduce((s, r) => s + r.terpakai, 0);
  return {
    totalPagu,
    terpakai,
    sisa: totalPagu - terpakai,
    persen: totalPagu > 0 ? Math.round((terpakai / totalPagu) * 1000) / 10 : 0,
  };
};

export interface WoPaguCheck {
  /** OK = muat, LEBIH = melewati sisa pagu, TANPA_KONTRAK = WO tidak tertaut SPK mana pun. */
  status: 'OK' | 'LEBIH' | 'TANPA_KONTRAK';
  contract?: ContractRecord;
  beban: number;
  sisa: number;
  nilaiPagu: number;
}

/** Cek apakah beban pagu suatu WO masih muat pada sisa pagu kontraknya. */
export const checkWoPagu = (
  wo: WorkOrderRecord,
  contracts: ContractRecord[],
  workOrders: WorkOrderRecord[]
): WoPaguCheck => {
  const contract = (contracts || []).find((c) => woBelongsToContract(wo, c));
  if (!contract) return { status: 'TANPA_KONTRAK', beban: 0, sisa: 0, nilaiPagu: 0 };
  const realisasi = getContractRealization(contract, workOrders);
  const beban = getWoContractValue(wo, contract);
  return {
    status: beban > realisasi.sisa ? 'LEBIH' : 'OK',
    contract,
    beban,
    sisa: realisasi.sisa,
    nilaiPagu: realisasi.nilaiPagu,
  };
};

/** Rp 1.234.567 — dipakai pada pesan validasi agar angka audit presisi. */
const formatRpPresisi = (num: number) => 'Rp' + Math.round(num).toLocaleString('id-ID');

/** Nomor WO standar: [URUT].[BULAN].WO.[KODE].[TAHUN] — harus sama dengan Menu Work Order. */
export const buildWoNumber = (urut: number, bulan: string, kode: string, tahun: string): string =>
  `${String(urut).padStart(3, '0')}.${String(bulan).padStart(2, '0')}.WO.${kode}.${tahun}`;

/**
 * No. urut dasar pertama yang ketiga nomornya (P1, P2, TB) masih bebas.
 * Mengambil nomor urut tertinggi yang ada di sistem + 1 agar penomoran WO selalu berurutan (sequential)
 * dan dijamin tidak pernah bentrok dengan WO manapun yang sudah ada.
 */
export const nextFreeWoBase = (
  existingIds: string[],
  bulan: string,
  tahun: string
): number => {
  const taken = new Set(existingIds || []);
  let maxSeq = 0;
  // Hanya ID berformat standar NNN.BB.WO.KODE.TTTT pada bulan & tahun yang sama yang dihitung,
  // supaya ID lama/legacy (mis. 537.10.WO.2026) tidak membuat nomor melompat.
  const pola = /^(\d{3})\.(\d{2})\.WO\.(P1|P2|TB)\.(\d{4})$/;
  for (const id of existingIds || []) {
    const m = pola.exec(id || '');
    if (!m || m[2] !== String(bulan).padStart(2, '0') || m[4] !== String(tahun)) continue;
    const num = parseInt(m[1], 10);
    if (num > maxSeq) maxSeq = num;
  }
  let base = Math.max(1, maxSeq + 1);
  while (true) {
    const bebas = ['P1', 'P2', 'TB'].every(
      (kode, i) => !taken.has(buildWoNumber(base + i, bulan, kode, tahun))
    );
    if (bebas) return base;
    base++;
  }
};

export const usePromotorStore = create<PromotorState>((set, get) => ({
  // Aturan Master Standar Konstruksi (Sinkron ke Menu Survey)
  constructionRules: SEED_CONSTRUCTION_RULES,
  updateConstructionRuleLabels: (network, labels) => {
    set((state) => ({
      constructionRules: {
        ...state.constructionRules,
        [network]: {
          ...state.constructionRules[network],
          ...labels
        }
      }
    }));
  },
  updateConstructionTiangList: (network, tiangList) => {
    set((state) => ({
      constructionRules: {
        ...state.constructionRules,
        [network]: {
          ...state.constructionRules[network],
          tiangList: Array.from(new Set(tiangList.filter(Boolean)))
        }
      }
    }));
  },
  updateConstructionKonstruksiList: (network, konstruksiList) => {
    set((state) => ({
      constructionRules: {
        ...state.constructionRules,
        [network]: {
          ...state.constructionRules[network],
          konstruksiList: Array.from(new Set(konstruksiList.filter(Boolean)))
        }
      }
    }));
  },
  users: SEED_USERS.filter((user) => user.role === 'Super Admin'),
  setUsers: (users) => set({ users }),
  currentUser: SEED_USERS[0],
  currentRole: 'Super Admin',
  setCurrentUser: (user) =>
    set((state) => ({
      currentUser: user,
      currentRole: user.role,
      currentPage: canAccessPage(user.role, state.currentPage, user.modulePermissions) ? state.currentPage : 'dashboard',
    })),
  setCurrentRole: (role) => {
    const match = get().users.find((u) => u.role === role) || {
      id: `usr-${role.toLowerCase().replace(/\s+/g, '')}`,
      name: `User ${role}`,
      username: role.toLowerCase().replace(/\s+/g, ''),
      role,
      status: 'AKTIF' as const,
    };
    set((state) => ({
      currentRole: role,
      currentUser: match,
      currentPage: canAccessPage(role, state.currentPage) ? state.currentPage : 'dashboard',
    }));
  },
  addUser: (userData) => {
    const newId = userData.id || `usr-${Date.now()}`;
    const newUser: UserProfile = { ...userData, id: newId };
    set((state) => {
      const updated = [newUser, ...state.users];
      persistUsers(updated);
      return { users: updated };
    });
    get().addAudit(`Tambah Pengguna Baru: ${newUser.name} (${newUser.role})`, newId, 'Manajemen User');
    get().showToast(`✓ Pengguna ${newUser.name} (${newUser.role}) berhasil ditambahkan.`);
    return newId;
  },
  updateUser: (id, updates) => {
    set((state) => {
      const updated = state.users.map((u) => (u.id === id ? { ...u, ...updates } : u));
      persistUsers(updated);
      return {
        users: updated,
        currentUser: state.currentUser.id === id ? { ...state.currentUser, ...updates } : state.currentUser,
      };
    });
    get().addAudit(`Perbarui Pengguna ${id}`, id, 'Manajemen User');
    get().showToast(`✓ Data pengguna berhasil diperbarui.`);
  },
  deleteUser: (id) => {
    set((state) => {
      const updated = state.users.filter((u) => u.id !== id);
      persistUsers(updated);
      return { users: updated };
    });
    get().addAudit(`Hapus Pengguna ${id}`, id, 'Manajemen User');
    get().showToast(`✓ Pengguna berhasil dihapus.`);
  },
  currentPage: 'dashboard',
  setCurrentPage: (page) => set({ currentPage: page }),
  activeDaftungTab: 'ap2t',
  setActiveDaftungTab: (tab) => set({ activeDaftungTab: tab }),

  activeRabSurveyId: 'SRV-2026-0001',
  activeRabPaket: 'paket2',
  openRabForSurvey: (surveyId, paket = 'paket2') => {
    set({
      activeRabSurveyId: surveyId,
      activeRabPaket: paket,
      currentPage: 'survey',
    });
  },

  selectedDaftungIdForWo: null,
  setSelectedDaftungIdForWo: (id) => set({ selectedDaftungIdForWo: id }),
  openApplyWoFromDaftung: (daftungId) => {
    set({
      selectedDaftungIdForWo: daftungId,
      currentPage: 'wo',
    });
  },

  toastMessage: null,
  showToast: (msg) => {
    set({ toastMessage: msg });
    setTimeout(() => {
      if (get().toastMessage === msg) {
        set({ toastMessage: null });
      }
    }, 3000);
  },
  clearToast: () => set({ toastMessage: null }),

  surveys: SEED_SURVEYS,

  addSurvey: (data) => {
    const isOffline = Boolean(data.isOfflineDraft);
    const existingIds = get().surveys.map((s) => s.id);
    const newId = makeUniqueId(isOffline ? 'SRV-OFFLINE' : 'SRV', existingIds, 4);
    const nowStr = new Date().toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
    const newRecord: SurveyRecord = {
      ...data,
      id: newId,
      status: isOffline ? 'Draf' : 'Masuk Antrean AP2T',
      createdAt: nowStr,
      isOfflineDraft: isOffline,
      offlineCreatedAt: isOffline ? nowStr : undefined,
    };
    set((state) => ({
      surveys: [newRecord, ...state.surveys],
    }));
    if (isOffline) {
      get().addAudit(`Survey offline (Blankspot) ${newId} disimpan di memori perangkat`, newId, 'Survey Lapangan');
      get().showToast(`📶 [Mode Blankspot] Survey ${newId} tersimpan aman di perangkat. Siap disinkronkan saat ada sinyal.`);
    } else {
      get().addAudit(`Survey baru ${newId} didaftarkan ke server (Masuk Antrean Verifikasi AP2T)`, newId, 'Survey Lapangan');
      get().showToast(`✓ Survey ${newId} berhasil disimpan & langsung masuk ke Verifikasi AP2T`);
    }
    return newId;
  },

  syncOfflineSurvey: (id: string) => {
    const nowStr = new Date().toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
    set((state) => ({
      surveys: state.surveys.map((s) => {
        if (s.id === id && s.isOfflineDraft) {
          return {
            ...s,
            isOfflineDraft: false,
            status: 'Masuk Antrean AP2T' as const,
            syncedAt: nowStr,
          };
        }
        return s;
      }),
    }));
    get().addAudit(`Survey offline ${id} berhasil disinkronkan ke server pusat (Masuk Verifikasi AP2T)`, id, 'Sinkronisasi Offline');
    get().showToast(`✓ Survey ${id} disinkronkan & masuk ke antrean Verifikasi AP2T!`);
  },

  syncAllOfflineSurveys: () => {
    const nowStr = new Date().toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
    const currentOfflines = get().surveys.filter((s) => s.isOfflineDraft);
    if (currentOfflines.length === 0) {
      get().showToast('Semua data survey sudah tersinkronkan.');
      return;
    }
    set((state) => ({
      surveys: state.surveys.map((s) => {
        if (s.isOfflineDraft) {
          return {
            ...s,
            isOfflineDraft: false,
            status: 'Masuk Antrean AP2T' as const,
            syncedAt: nowStr,
          };
        }
        return s;
      }),
    }));
    get().addAudit(`${currentOfflines.length} survey offline berhasil disinkronkan serentak (Masuk Verifikasi AP2T)`, 'MULTI-SYNC', 'Sinkronisasi Offline');
    get().showToast(`✓ Berhasil menyinkronkan ${currentOfflines.length} data survey offline ke Verifikasi AP2T!`);
  },

  updateSurvey: (id, partial) => {
    // Identitas pelanggan (nama, daya, alamat) ikut diperbarui di Daftung & WO turunan survey ini,
    // supaya dokumen RAB/WO dan tabel-tabelnya selalu memakai data verifikasi AP2T terakhir.
    const identity: Partial<Pick<WorkOrderRecord, 'customerName' | 'daya' | 'location' | 'address'>> = {};
    if (partial.customerName !== undefined) identity.customerName = partial.customerName;
    if (partial.daya !== undefined) identity.daya = partial.daya;
    if (partial.location !== undefined) identity.location = partial.location;
    if (partial.address !== undefined) identity.address = partial.address;
    const hasIdentity = Object.keys(identity).length > 0;

    set((state) => {
      const matchWo = (w: WorkOrderRecord) => w.surveyId === id || w.daftungId === id;
      const matchDaftung = (d: DaftungRecord) => d.surveyId === id || d.id === id;
      const shouldUpdateWo = hasIdentity && state.workOrders.some(matchWo);
      const shouldUpdateDaftung = hasIdentity && state.daftungs.some(matchDaftung);

      return {
        surveys: state.surveys.map((s) => (s.id === id ? { ...s, ...partial } : s)),
        ...(shouldUpdateWo && {
          workOrders: state.workOrders.map((w) => (matchWo(w) ? { ...w, ...identity } : w)),
        }),
        ...(shouldUpdateDaftung && {
          daftungs: state.daftungs.map((d) =>
            matchDaftung(d)
              ? {
                  ...d,
                  ...(identity.customerName !== undefined && { customerName: identity.customerName }),
                  ...(identity.daya !== undefined && { daya: identity.daya }),
                }
              : d
          ),
        }),
      };
    });
  },

  updateSurveyPoles: (id, poles) => {
    set((state) => ({
      surveys: state.surveys.map((s) => (s.id === id ? { ...s, poles } : s)),
    }));
  },

  updateSurveyStatus: (id, status) => {
    set((state) => ({
      surveys: state.surveys.map((s) => (s.id === id ? { ...s, status } : s)),
    }));
  },

  returnSurveyToRevision: (surveyId, reason, officerName) => {
    const nowStr = new Date().toISOString();
    set((state) => ({
      surveys: state.surveys.map((s) =>
        s.id === surveyId
          ? {
              ...s,
              status: 'Perlu Revisi' as const,
              revisiReason: reason,
              revisiRequestedAt: nowStr,
              revisiRequestedBy: officerName,
            }
          : s
      ),
    }));
    get().addAudit(`Admin Daftung (${officerName}) mengembalikan survey ${surveyId} untuk direvisi: ${reason}`, surveyId, 'Potensi Daftung');
    get().showToast(`Survey ${surveyId} dikembalikan ke Admin Survey (Status: Perlu Revisi).`);
  },

  deleteSurvey: (id) => {
    const hasActiveWo = get().workOrders.some(
      (w) => w.surveyId === id || w.daftungId === id
    );
    if (hasActiveWo) {
      get().showToast(`⚠️ Tidak dapat menghapus survey ${id}: Work Order resmi telah diterbitkan.`);
      return;
    }
    const hasLinkedDaftung = get().daftungs.some((d) => d.surveyId === id);
    if (hasLinkedDaftung) {
      get().showToast(`⚠️ Tidak dapat menghapus survey ${id}: Data sudah terdaftar di Daftung.`);
      return;
    }
    set((state) => ({
      surveys: state.surveys.filter((s) => s.id !== id),
    }));
    get().addAudit(`Hapus data survey ${id}`, id, 'Survey');
    get().showToast(`✓ Data survey ${id} berhasil dihapus`);
  },

  daftungs: SEED_DAFTUNGS,

  addDaftungFromSurvey: (surveyId, finalName, finalIdpel) => {
    const currentDaftungs = get().daftungs;
    const newDf = generateDaftungId(currentDaftungs);
    const newRec: DaftungRecord = {
      id: newDf,
      idpel: finalIdpel,
      customerName: finalName,
      source: `REKSIS dari ${surveyId}`,
      woIssued: 'Belum dibuat',
      nidi: false,
      slo: false,
      status: 'Siap Apply',
      surveyId,
    };
    set((state) => ({
      daftungs: [newRec, ...state.daftungs],
      surveys: state.surveys.map((s) => (s.id === surveyId ? { ...s, status: 'Terverifikasi' } : s)),
    }));
    get().addAudit(`Survey ${surveyId} diverifikasi AP2T -> Terbit Daftung ${newDf}`, newDf, 'Daftung');
    get().showToast(`✓ Daftung ${newDf} berhasil dibuat dari ${surveyId}`);
    return newDf;
  },

  updateDaftungDoc: (id, doc, val) => {
    set((state) => ({
      daftungs: state.daftungs.map((d) => (d.id === id ? { ...d, [doc]: val } : d)),
    }));
    get().addAudit(`Update status ${doc.toUpperCase()} pada ${id}`, id, 'Daftung');
  },

  deleteDaftung: (id) => {
    const targetDaftung = get().daftungs.find((d) => d.id === id);
    const hasActiveWo = get().workOrders.some(
      (w) =>
        w.daftungId === id ||
        w.surveyId === id ||
        (!!targetDaftung?.surveyId && (w.surveyId === targetDaftung.surveyId || w.daftungId === targetDaftung.surveyId))
    );
    if (hasActiveWo) {
      get().showToast(`⚠️ Tidak dapat menghapus Daftung ${id}: Work Order resmi telah diterbitkan.`);
      return;
    }
    set((state) => ({
      daftungs: state.daftungs.filter((d) => d.id !== id),
      surveys: targetDaftung?.surveyId
        ? state.surveys.map((s) =>
            s.id === targetDaftung.surveyId && s.status === 'Terverifikasi'
              ? { ...s, status: 'Masuk Antrean AP2T' as const }
              : s
          )
        : state.surveys,
    }));
    get().addAudit(`Hapus data Daftung ${id}`, id, 'Daftung');
    get().showToast(`✓ Data Daftung ${id} berhasil dihapus`);
  },

  revertDaftungToAp2t: (id) => {
    const hasActiveWo = get().workOrders.some(
      (w) => w.daftungId === id
    );
    if (hasActiveWo) {
      get().showToast(`⚠️ Tidak dapat mengembalikan Daftung ${id} ke AP2T karena Work Order telah diterbitkan.`);
      return;
    }
    const daftung = get().daftungs.find((d) => d.id === id);
    if (!daftung) return;

    const existingSurvey = get().surveys.find(
      (s) => s.id === daftung.surveyId || s.customerName === daftung.customerName
    );

    set((state) => {
      let updatedSurveys = [...state.surveys];
      if (existingSurvey) {
        updatedSurveys = updatedSurveys.map((s) =>
          s.id === existingSurvey.id ? { ...s, status: 'Masuk Antrean AP2T' } : s
        );
      } else {
        const newSurvey: SurveyRecord = {
          id: daftung.surveyId || `SRV-${daftung.id}`,
          customerName: daftung.customerName,
          idpel: daftung.idpel,
          jobType: 'Pasang Baru',
          location: 'Wilayah Kerja UP3 Banten Selatan',
          status: 'Masuk Antrean AP2T',
          poles: [],
          createdAt: new Date().toISOString().split('T')[0],
        };
        updatedSurveys = [newSurvey, ...updatedSurveys];
      }

      return {
        daftungs: state.daftungs.filter((d) => d.id !== id),
        surveys: updatedSurveys,
      };
    });

    get().addAudit(`Daftung ${id} (${daftung.customerName}) dikembalikan ke antrean Verifikasi AP2T`, id, 'Daftung');
    get().showToast(`✓ Pelanggan ${daftung.customerName} berhasil dikembalikan ke antrean Verifikasi AP2T`);
  },

  reservationTransactions: SEED_RESERVATION_TX,
  vendorPickupTransactions: SEED_PICKUP_TX,

  workOrders: SEED_WORK_ORDERS,

  createWorkOrdersFromDaftung: (daftungId, idpel, customerName, customParams) => {
    let newWos: WorkOrderRecord[] = [];
    const nowStr = new Date().toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });

    // Nomor WO dikelola berurutan (sequential) dan dijamin 100% unik tanpa bentrok
    const currentMonth = String(new Date().getMonth() + 1).padStart(2, '0');
    const currentYear = String(new Date().getFullYear());
    let nextSeq = nextFreeWoBase(get().workOrders.map((w) => w.id), currentMonth, currentYear);
    const existingIds = new Set(get().workOrders.map((w) => w.id));

    // Helper penjaminan keunikan: jika nomor WO belum terpakai atau milik revisi survey yang sama, pakai.
    // Jika sudah dipakai pelanggan lain, alokasikan nomor urut berikutnya secara otomatis agar penomoran berurutan.
    const assignUniqueWoNo = (requestedNo: string | undefined, kode: 'P1' | 'P2' | 'TB'): string => {
      let finalNo = (requestedNo || '').trim();
      const isOwnedByCurrent = get().workOrders.some(
        (w) =>
          w.id === finalNo &&
          w.daftungId === daftungId &&
          (w.status === 'Dikembalikan' || w.status === 'Draf' || w.approvalStatus === 'REJECTED' || w.approvalStatus === 'DRAFT')
      );
      if (!finalNo || (existingIds.has(finalNo) && !isOwnedByCurrent)) {
        while (existingIds.has(buildWoNumber(nextSeq, currentMonth, kode, currentYear))) {
          nextSeq++;
        }
        finalNo = buildWoNumber(nextSeq, currentMonth, kode, currentYear);
        nextSeq++;
      }
      existingIds.add(finalNo);
      return finalNo;
    };

    // Temukan survey terkait: pass 1 berdasarkan ID exact, pass 2 fallback nama persis (tanpa .includes())
    const currentState = get();
    const targetDaftung = currentState.daftungs.find((d) => d.id === daftungId);
    const normCustName = (customerName || '').trim().toLowerCase();
    const matchedSurvey =
      currentState.surveys.find(
        (s) => s.id === daftungId || (!!targetDaftung?.surveyId && s.id === targetDaftung.surveyId)
      ) ||
      (normCustName
        ? currentState.surveys.find((s) => s.customerName.trim().toLowerCase() === normCustName)
        : undefined);

    // Hitung Material murni dari data survey (HANYA Kelompok Material fisik yang diambil di Gudang PLN)
    let p1Materials: WoMaterialItem[] = [];
    let p2Materials: WoMaterialItem[] = [];
    let tiangRabMaterials: WoMaterialItem[] = [];
    // Hitung Kelompok Jasa murni dari data survey untuk monitoring progres fisik konstruksi
    let p1JasaItems: WoJasaItem[] = [];
    let p2JasaItems: WoJasaItem[] = [];
    let tiangRabJasa: WoJasaItem[] = [];

    const splitTiangToSeparateWo = Boolean(customParams?.woTiang?.enabled);

    const buildJasaItems = (
      rows: ReturnType<typeof calculateRabFromSurvey>,
      prefix: string
    ): WoJasaItem[] => {
      const totalVal = rows.reduce((acc, r) => acc + r.rencanaVol * (r.hargaSatuan || 0), 0);
      return rows.map((r, idx) => {
        const itemVal = r.rencanaVol * (r.hargaSatuan || 0);
        const bobot =
          totalVal > 0
            ? Math.round((itemVal / totalVal) * 1000) / 10
            : rows.length > 0
            ? Math.round((100 / rows.length) * 10) / 10
            : 0;
        return {
          id: r.id || `${prefix}-jsa-${idx + 1}`,
          kode: r.kode || r.id,
          subKategori: r.subSection,
          deskripsi: r.desc,
          qtyTarget: r.rencanaVol,
          qtyRealisasi: 0,
          unit: r.sat || 'kms',
          hargaSatuan: r.hargaSatuan,
          bobotPersen: bobot,
          progresPersen: 0,
        };
      });
    };

    const mapMaterialRows = (rows: ReturnType<typeof calculateRabFromSurvey>): WoMaterialItem[] =>
      rows.map((r) => ({
        material: r.desc,
        qtyReksis: r.rencanaVol,
        qtyAllocated: r.rencanaVol,
        unit: r.sat || 'Buah',
        kategori: r.subSection || r.section || 'KELOMPOK MATERIAL',
        hargaSatuan: r.hargaSatuan,
        kode: r.kode,
      }));

    // Survey tanpa tiang tetap dihitung (mis. hanya mutasi trafo / gardu / box APP).
    if (matchedSurvey) {
      const p1Rab = calculateRabFromSurvey(matchedSurvey, 'paket1', currentState.customKhsPrices, currentState.khsCatalogOverrides);
      const p2Rab = calculateRabFromSurvey(matchedSurvey, 'paket2', currentState.customKhsPrices, currentState.khsCatalogOverrides);

      const p1AllMatRows = p1Rab.filter((r) => !r.isHeader && r.rencanaVol > 0 && r.section === 'MATERIAL');
      const p1AllJasaRows = p1Rab.filter((r) => !r.isHeader && r.rencanaVol > 0 && r.section === 'JASA');
      const p2AllMatRows = p2Rab.filter((r) => !r.isHeader && r.rencanaVol > 0 && r.section === 'MATERIAL');
      const p2AllJasaRows = p2Rab.filter((r) => !r.isHeader && r.rencanaVol > 0 && r.section === 'JASA');

      // Bila WO Tiang diaktifkan, pisahkan baris tiang murni (isTiangRabRow) ke WO Tiang agar tidak double-count
      p1Materials = mapMaterialRows(splitTiangToSeparateWo ? p1AllMatRows.filter((r) => !isTiangRabRow(r)) : p1AllMatRows);
      p1JasaItems = buildJasaItems(splitTiangToSeparateWo ? p1AllJasaRows.filter((r) => !isTiangRabRow(r)) : p1AllJasaRows, 'p1');
      p2Materials = mapMaterialRows(splitTiangToSeparateWo ? p2AllMatRows.filter((r) => !isTiangRabRow(r)) : p2AllMatRows);
      p2JasaItems = buildJasaItems(splitTiangToSeparateWo ? p2AllJasaRows.filter((r) => !isTiangRabRow(r)) : p2AllJasaRows, 'p2');

      const tiangMatRows = [...p1AllMatRows, ...p2AllMatRows].filter((r) => isTiangRabRow(r));
      const tiangJasaRows = [...p1AllJasaRows, ...p2AllJasaRows].filter((r) => isTiangRabRow(r));
      tiangRabMaterials = mapMaterialRows(tiangMatRows);
      tiangRabJasa = buildJasaItems(tiangJasaRows, 'tb');
    }

    if (customParams) {
      const finalCustomerName = customParams?.customerData?.customerName || customerName;
      const finalIdpel = customParams?.customerData?.idpel || idpel;
      const finalDaya = customParams?.customerData?.daya || matchedSurvey?.dayaBaru || matchedSurvey?.daya;
      const finalTarif = customParams?.customerData?.tarif || matchedSurvey?.tarifBaru || matchedSurvey?.tarif;
      const finalAlamat = customParams?.customerData?.alamat || matchedSurvey?.address || matchedSurvey?.location;
      const finalGI = customParams?.technicalData?.garduInduk || matchedSurvey?.garduInduk;
      const finalPenyulang = customParams?.technicalData?.penyulang || matchedSurvey?.penyulang;
      const finalGardu = customParams?.technicalData?.gardu || matchedSurvey?.gardu;
      const finalUlp = customParams?.technicalData?.ulp || matchedSurvey?.ulp;
      const finalTipeGardu = customParams?.technicalData?.tipePembangunanGardu || matchedSurvey?.tipePembangunanGardu;
      const finalKapasitasTrafo = customParams?.technicalData?.kapasitasTrafo || matchedSurvey?.kapasitasTrafo;
      const finalJumlahKabel = customParams?.technicalData?.jumlahKabelNaik || matchedSurvey?.jumlahKabelNaik;

      if (customParams.paket1?.enabled) {
        const p1No = assignUniqueWoNo(customParams.paket1.noWorkOrder, 'P1');
        newWos.push({
          id: p1No,
          noWorkOrder: p1No,
          customerName: finalCustomerName,
          idpel: finalIdpel,
          daya: finalDaya,
          tarif: finalTarif,
          location: finalAlamat,
          address: finalAlamat,
          garduInduk: finalGI,
          penyulang: finalPenyulang,
          gardu: finalGardu,
          ulp: finalUlp,
          tipePembangunanGardu: finalTipeGardu,
          kapasitasTrafo: finalKapasitasTrafo,
          jumlahKabelNaik: finalJumlahKabel,
          category: 'WO Paket 1',
          vendor: customParams.paket1.vendor || 'PT. HILMAN PRIMA PERKASA',
          contractId: customParams.paket1.contractId,
          spkNumber: customParams.paket1.noSpk || '0021.PJ/DAN.02.03/UP3-BTS/2026',
          validFrom: customParams.paket1.validFrom || '02 Jan 2026',
          validTo: customParams.paket1.validTo || '31 Des 2026',
          supervisor: customParams.paket1.pengawas1 || 'Hasian Sitorus (TC Lola Konstruksi)',
          supervisor1: customParams.paket1.pengawas1 || 'Hasian Sitorus (TC Lola Konstruksi)',
          supervisor2: customParams.paket1.pengawas2 || 'Daud Febrizer (TL Teknik ULP Rangkasbitung)',
          progress: 0,
          status: 'Menunggu Persetujuan Asman',
          approvalStatus: 'PENDING',
          appliedAt: nowStr,
          submittedToAsmanAt: nowStr,
          daftungId,
          reservationStatus: 'Belum Reservasi',
          approverName: customParams?.signatures?.approverName || 'WEGIG DIDIK KURNIAWAN',
          approverRole: customParams?.signatures?.approverRole || 'ASMAN KONSTRUKSI',
          approverSignature: customParams?.signatures?.approverSignature,
          creatorName: customParams?.signatures?.creatorName ?? '',
          creatorRole: customParams?.signatures?.creatorRole ?? '',
          creatorSignature: customParams?.signatures?.creatorSignature,
          catatan: customParams?.signatures?.catatan,
          surveyId: matchedSurvey?.id || daftungId,
          materials: customParams.paket1.materials || p1Materials,
          jasaItems: customParams.paket1.jasaItems || p1JasaItems,
        });
      }

      if (customParams.paket2?.enabled) {
        const p2No = assignUniqueWoNo(customParams.paket2.noWorkOrder, 'P2');
        newWos.push({
          id: p2No,
          noWorkOrder: p2No,
          customerName: finalCustomerName,
          idpel: finalIdpel,
          daya: finalDaya,
          tarif: finalTarif,
          location: finalAlamat,
          address: finalAlamat,
          garduInduk: finalGI,
          penyulang: finalPenyulang,
          gardu: finalGardu,
          ulp: finalUlp,
          tipePembangunanGardu: finalTipeGardu,
          kapasitasTrafo: finalKapasitasTrafo,
          jumlahKabelNaik: finalJumlahKabel,
          category: 'WO Paket 2',
          vendor: customParams.paket2.vendor || 'PT. TAWAKAL KARYA TEKNIK',
          contractId: customParams.paket2.contractId,
          spkNumber: customParams.paket2.noSpk || '0022.PJ/DAN.02.03/UP3-BTS/2026',
          validFrom: customParams.paket2.validFrom || '02 Jan 2026',
          validTo: customParams.paket2.validTo || '31 Des 2026',
          supervisor: customParams.paket2.pengawas1 || 'Winnetou Chandra Sadli (Officer Kinerja Konstruksi)',
          supervisor1: customParams.paket2.pengawas1 || 'Winnetou Chandra Sadli (Officer Kinerja Konstruksi)',
          supervisor2: customParams.paket2.pengawas2 || '',
          progress: 0,
          status: 'Menunggu Persetujuan Asman',
          approvalStatus: 'PENDING',
          appliedAt: nowStr,
          submittedToAsmanAt: nowStr,
          daftungId,
          reservationStatus: 'Belum Reservasi',
          approverName: customParams?.signatures?.approverName || 'WEGIG DIDIK KURNIAWAN',
          approverRole: customParams?.signatures?.approverRole || 'ASMAN KONSTRUKSI',
          approverSignature: customParams?.signatures?.approverSignature,
          creatorName: customParams?.signatures?.creatorName ?? '',
          creatorRole: customParams?.signatures?.creatorRole ?? '',
          creatorSignature: customParams?.signatures?.creatorSignature,
          catatan: customParams?.signatures?.catatan,
          surveyId: matchedSurvey?.id || daftungId,
          materials: customParams.paket2.materials || p2Materials,
          jasaItems: customParams.paket2.jasaItems || p2JasaItems,
        });
      }

      if (customParams.woTiang?.enabled) {
        const tiangMaterials = customParams.woTiang.materials || tiangRabMaterials;
        const tiangJasa = customParams.woTiang.jasaItems || tiangRabJasa;

        const tbNo = assignUniqueWoNo(customParams.woTiang.noWorkOrder, 'TB');
        newWos.push({
          id: tbNo,
          noWorkOrder: tbNo,
          customerName: finalCustomerName,
          idpel: finalIdpel,
          daya: finalDaya,
          tarif: finalTarif,
          location: finalAlamat,
          address: finalAlamat,
          garduInduk: finalGI,
          penyulang: finalPenyulang,
          gardu: finalGardu,
          ulp: finalUlp,
          tipePembangunanGardu: finalTipeGardu,
          kapasitasTrafo: finalKapasitasTrafo,
          jumlahKabelNaik: finalJumlahKabel,
          category: 'WO Tiang',
          vendor: customParams.woTiang.vendor || 'PT. ENERGI BANTEN SEJAHTERA',
          narahubung: customParams.woTiang.narahubung,
          phone: customParams.woTiang.phone,
          contractId: customParams.woTiang.contractId,
          spkNumber: customParams.woTiang.noSpk || '0023.PJ/DAN.02.03/UP3-BTS/2026',
          validFrom: customParams.woTiang.validFrom || '02 Jan 2026',
          validTo: customParams.woTiang.validTo || '31 Des 2026',
          supervisor: customParams.woTiang.pengawas1 || 'Hasian Sitorus (TC Lola Konstruksi)',
          supervisor1: customParams.woTiang.pengawas1 || 'Hasian Sitorus (TC Lola Konstruksi)',
          supervisor2: customParams.woTiang.pengawas2 || '',
          progress: 0,
          status: 'Menunggu Persetujuan Asman',
          approvalStatus: 'PENDING',
          appliedAt: nowStr,
          submittedToAsmanAt: nowStr,
          daftungId,
          reservationStatus: 'Belum Reservasi',
          approverName: customParams?.signatures?.approverName || 'WEGIG DIDIK KURNIAWAN',
          approverRole: customParams?.signatures?.approverRole || 'ASMAN KONSTRUKSI',
          approverSignature: customParams?.signatures?.approverSignature,
          creatorName: customParams?.signatures?.creatorName ?? '',
          creatorRole: customParams?.signatures?.creatorRole ?? '',
          creatorSignature: customParams?.signatures?.creatorSignature,
          catatan: customParams?.signatures?.catatan,
          surveyId: matchedSurvey?.id || daftungId,
          materials: tiangMaterials,
          jasaItems: tiangJasa,
        });
      }
    } else {
      const ts = String(Date.now()).slice(-3);
      newWos = [
        {
          id: `537.${ts}.WO.2026`,
          customerName,
          idpel,
          category: 'WO Paket 1',
          vendor: 'PT. HILMAN PRIMA PERKASA',
          supervisor: 'Hasian Sitorus (TC Lola Konstruksi)',
          supervisor1: 'Hasian Sitorus (TC Lola Konstruksi)',
          supervisor2: 'Daud Febrizer (TL Teknik ULP Rangkasbitung)',
          progress: 0,
          status: 'Menunggu Persetujuan Asman',
          approvalStatus: 'PENDING',
          appliedAt: nowStr,
          submittedToAsmanAt: nowStr,
          daftungId,
          reservationStatus: 'Belum Reservasi',
          approverName: 'WEGIG DIDIK KURNIAWAN',
          approverRole: 'ASMAN KONSTRUKSI',
          creatorName: 'HASIAN EFRAVODITUS SITORUS',
          creatorRole: 'TC LOLA KONS',
          surveyId: matchedSurvey?.id || daftungId,
          materials: p1Materials,
          jasaItems: p1JasaItems,
        },
        {
          id: `538.${ts}.WO.2026`,
          customerName,
          idpel,
          category: 'WO Paket 2',
          vendor: 'PT. TAWAKAL KARYA TEKNIK',
          supervisor: 'Winnetou Chandra Sadli (Officer Kinerja Konstruksi)',
          supervisor1: 'Winnetou Chandra Sadli (Officer Kinerja Konstruksi)',
          supervisor2: '',
          progress: 0,
          status: 'Menunggu Persetujuan Asman',
          approvalStatus: 'PENDING',
          appliedAt: nowStr,
          submittedToAsmanAt: nowStr,
          daftungId,
          reservationStatus: 'Belum Reservasi',
          approverName: 'WEGIG DIDIK KURNIAWAN',
          approverRole: 'ASMAN KONSTRUKSI',
          creatorName: 'HASIAN EFRAVODITUS SITORUS',
          creatorRole: 'TC LOLA KONS',
          surveyId: matchedSurvey?.id || daftungId,
          materials: p2Materials,
          jasaItems: p2JasaItems,
        },
      ];
    }

    const count = newWos.length;
    if (count === 0) {
      get().showToast('⚠ Tidak ada paket pekerjaan yang diaktifkan untuk penerbitan Work Order.');
      return false;
    }
    const woLabels = newWos.map((w) => w.id).join(' & ');
    // Hanya WO yang memang boleh digantikan (ditolak / draf, atau nomornya sama persis).
    // WO yang sudah disetujui / berjalan milik pelanggan yang sama TIDAK boleh terhapus.
    const newIds = new Set(newWos.map((w) => w.id));
    const bolehDigantikan = (w: WorkOrderRecord) =>
      w.daftungId === daftungId &&
      (newIds.has(w.id) ||
        w.status === 'Dikembalikan' ||
        w.status === 'Draf' ||
        w.approvalStatus === 'REJECTED' ||
        w.approvalStatus === 'DRAFT');
    const oldWoIds = get().workOrders.filter(bolehDigantikan).map((w) => w.id);

    set((state) => ({
      reservationTransactions: state.reservationTransactions.filter((tx) => !oldWoIds.includes(tx.woId)),
      vendorPickupTransactions: state.vendorPickupTransactions.filter((tx) => !oldWoIds.includes(tx.woId)),

      workOrders: [...newWos, ...state.workOrders.filter((w) => !bolehDigantikan(w))],
      daftungs: state.daftungs.map((d) => 
        d.id === daftungId 
          ? { ...d, woIssued: `${count} Diajukan ke Asman`, status: 'Menunggu Approval' as const, rejectionReason: undefined } 
          : d
      ),
      selectedDaftungIdForWo: null,
    }));
    get().addAudit(`Permohonan Apply WO Daftung ${daftungId} berhasil dibuat (${count} WO: ${woLabels}), menunggu persetujuan Asman`, daftungId, 'Work Order');
    get().showToast(`✓ Permohonan ${count} Work Order (${woLabels}) berhasil diajukan. Menunggu persetujuan Asman Konstruksi.`);
    return true;
  },

  approveWorkOrder: (id, approverData) => {
    const nowStr = new Date().toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
    let targetDaftungId: string | undefined;

    // Penjaga pagu. Hanya dijalankan untuk WO yang belum memotong pagu, supaya
    // persetujuan ulang tidak dihitung dua kali terhadap sisa pagu yang sama.
    const woSemula = get().workOrders.find((w) => w.id === id);
    if (!woSemula) {
      get().showToast(`✗ Work Order ${id} tidak ditemukan — persetujuan dibatalkan`);
      return false;
    }
    if (!isWoCommittingPagu(woSemula)) {
      const cekPagu = checkWoPagu(woSemula, get().contracts, get().workOrders);
      if (cekPagu.status === 'LEBIH') {
        const pesan =
          `beban pagu ${formatRpPresisi(cekPagu.beban)} melebihi sisa pagu SPK ` +
          `${cekPagu.contract?.spkNumber} sebesar ${formatRpPresisi(cekPagu.sisa)}`;
        get().addAudit(`Persetujuan WO ${id} DIBATALKAN SISTEM: ${pesan}.`, id, 'Work Order');
        get().showToast(
          `⚠ Persetujuan WO ${id} dibatalkan — ${pesan}. Sesuaikan RAB atau tambah pagu kontrak.`
        );
        return false;
      }
      if (cekPagu.status === 'TANPA_KONTRAK') {
        get().addAudit(
          `Persetujuan WO ${id}: validasi pagu dilewati karena WO tidak tertaut SPK di Master Kontrak.`,
          id,
          'Work Order'
        );
      }
    }

    set((state) => {
      const targetWo = state.workOrders.find((w) => w.id === id);
      targetDaftungId = targetWo?.daftungId;
      const targetSurveyId = targetWo?.surveyId || targetDaftungId;

      // Sinkronkan status Daftung atau daftarkan otomatis ke Daftung resmi jika belum ada
      let updatedDaftungs = [...state.daftungs];
      const existingDf = state.daftungs.find(
        (d) =>
          (!!targetDaftungId && (d.id === targetDaftungId || d.surveyId === targetDaftungId)) ||
          (!!targetSurveyId && d.surveyId === targetSurveyId)
      );

      let resolvedDfId = existingDf?.id || targetDaftungId;

      if (existingDf) {
        updatedDaftungs = updatedDaftungs.map((d) => {
          if (d.id === existingDf.id) {
            return {
              ...d,
              status: 'WO Terbit' as const,
              woIssued: 'WO Terbit',
              rejectionReason: undefined,
            };
          }
          return d;
        });
      } else if (targetWo) {
        const matchedSrv = state.surveys.find((s) => s.id === targetWo.surveyId || s.id === targetWo.daftungId);
        const newDfId = generateDaftungId(updatedDaftungs);
        resolvedDfId = newDfId;
        const newDaftungItem: DaftungRecord = {
          id: newDfId,
          idpel: targetWo.idpel || '',
          customerName: targetWo.customerName,
          source: matchedSrv ? `REKSIS dari ${matchedSrv.id}` : targetWo.id,
          woIssued: 'WO Terbit',
          nidi: Boolean(matchedSrv?.nidi ?? true),
          slo: Boolean(matchedSrv?.slo ?? true),
          status: 'WO Terbit',
          surveyId: matchedSrv?.id || targetWo.surveyId || targetWo.daftungId,
          daya: matchedSrv?.dayaBaru || matchedSrv?.daya || targetWo.daya || '-',
          tarif: matchedSrv?.tarifBaru || matchedSrv?.tarif || targetWo.tarif || '-',
          ulp: matchedSrv?.ulp || targetWo.ulp || 'UP3 Banten Selatan',
          location: matchedSrv?.location || targetWo.location || 'Wilayah Kerja UP3 Banten Selatan',
        };
        updatedDaftungs = [newDaftungItem, ...updatedDaftungs];
      }

      const updatedWos = state.workOrders.map((w) => {
        const isSameCustomerGroup =
          w.id === id ||
          (!!targetSurveyId && (w.surveyId === targetSurveyId || w.daftungId === targetSurveyId));
        if (w.id === id) {
          return {
            ...w,
            daftungId: resolvedDfId || w.daftungId,
            status: 'Konstruksi' as const,
            approvalStatus: 'APPROVED' as const,
            rejectionReason: undefined,
            approvedAt: nowStr,
            approverName: approverData?.name || w.approverName || 'WEGIG DIDIK KURNIAWAN',
            approverRole: approverData?.role || w.approverRole || 'ASMAN KONSTRUKSI',
            approverSignature: approverData?.signature || w.approverSignature,
            catatan: approverData?.catatan || w.catatan,
          };
        }
        // Tautkan juga WO saudara dari survey yang sama ke Daftung resmi yang baru dibuat
        if (isSameCustomerGroup && resolvedDfId && w.daftungId !== resolvedDfId) {
          return {
            ...w,
            daftungId: resolvedDfId,
          };
        }
        return w;
      });

      return {
        workOrders: updatedWos,
        daftungs: updatedDaftungs,
      };
    });

    get().addAudit(`Asman menyetujui Work Order ${id}: resmi berstatus Konstruksi (WO Terbit)`, id, 'Work Order');
    get().showToast(`✓ Work Order ${id} resmi disetujui oleh Asman Konstruksi dan berstatus Terbit`);
    return true;
  },

  rejectWorkOrder: (id, reason) => {
    set((state) => {
      const targetWo = state.workOrders.find((w) => w.id === id);
      const targetDaftungId = targetWo?.daftungId;

      const updatedWos = state.workOrders.map((w) => {
        if (w.id === id) {
          return {
            ...w,
            status: 'Dikembalikan' as const,
            approvalStatus: 'REJECTED' as const,
            rejectionReason: reason,
          };
        }
        return w;
      });

      // Sinkronkan status Daftung jika ada (hanya ubah ke Perlu Revisi bila tidak ada WO saudara lain yang sudah APPROVED)
      let updatedDaftungs = state.daftungs;
      if (targetDaftungId) {
        const hasOtherApproved = updatedWos.some(
          (w) =>
            w.id !== id &&
            (w.daftungId === targetDaftungId || (!!targetWo?.surveyId && w.surveyId === targetWo.surveyId)) &&
            w.approvalStatus === 'APPROVED'
        );
        if (!hasOtherApproved) {
          updatedDaftungs = updatedDaftungs.map((d) =>
            d.id === targetDaftungId || (!!targetWo?.surveyId && d.surveyId === targetWo.surveyId)
              ? { ...d, status: 'Perlu Revisi' as const, rejectionReason: reason, woIssued: 'Ditolak Asman' }
              : d
          );
        }
      }

      return {
        workOrders: updatedWos,
        daftungs: updatedDaftungs,
      };
    });

    get().addAudit(`Asman menolak/mengembalikan Work Order ${id} ke Admin WO: ${reason}`, id, 'Work Order');
    get().showToast(`Work Order ${id} dikembalikan ke Admin WO: ${reason}`);
  },

  resubmitWorkOrder: (id, updates) => {
    set((state) => {
      const targetWo = state.workOrders.find((w) => w.id === id);
      const updatedWos = state.workOrders.map((w) => {
        if (w.id === id) {
          return {
            ...w,
            ...updates,
            status: 'Menunggu Persetujuan Asman' as const,
            approvalStatus: 'PENDING' as const,
            rejectionReason: undefined,
            appliedAt: new Date().toISOString(),
          };
        }
        return w;
      });

      const updatedDaftungs = state.daftungs.map((d) => {
        if (
          targetWo &&
          (d.id === targetWo.daftungId || (!!targetWo.surveyId && d.surveyId === targetWo.surveyId)) &&
          d.status === 'Perlu Revisi'
        ) {
          return {
            ...d,
            status: 'Menunggu Approval' as const,
            rejectionReason: undefined,
            woIssued: 'Menunggu Persetujuan',
          };
        }
        return d;
      });

      return {
        workOrders: updatedWos,
        daftungs: updatedDaftungs,
      };
    });

    get().addAudit(`Admin WO memperbaiki & mengajukan ulang Work Order ${id} ke Asman Konstruksi`, id, 'Work Order');
    get().showToast(`✓ Work Order ${id} berhasil diajukan ulang ke Asman`);
  },

  submitWoToAsman: (id) => {
    set((state) => {
      const nowStr = new Date().toLocaleString('id-ID');
      const updatedWos = state.workOrders.map((w) => {
        if (w.id === id) {
          return {
            ...w,
            status: 'Menunggu Persetujuan Asman' as const,
            approvalStatus: 'PENDING' as const,
            submittedToAsmanAt: nowStr,
          };
        }
        return w;
      });

      return {
        workOrders: updatedWos,
      };
    });

    get().addAudit(`Admin WO mengajukan Work Order ${id} ke meja Asman Konstruksi untuk persetujuan`, id, 'Work Order');
    get().showToast(`✓ Work Order ${id} berhasil diajukan ke Asman Konstruksi!`);
  },

  updateWoVolumes: (id, volumes, editedBy) => {
    const wo = get().workOrders.find((w) => w.id === id);
    if (!wo) {
      get().showToast(`✗ Work Order ${id} tidak ditemukan`);
      return false;
    }
    if (!isWoEditable(wo)) {
      get().showToast(`⚠ Volume WO ${id} hanya dapat direvisi pada tahap Draf atau Menunggu Persetujuan Asman`);
      return false;
    }

    const materials = wo.materials || [];
    const jasaItems = wo.jasaItems || [];
    // Item yang sejak awal bervolume 0 boleh tetap 0; volume yang diubah wajib > 0.
    const isValidVolume = (v: number, current: number) => Number.isFinite(v) && (v > 0 || v === current);
    if (
      volumes.materials.length !== materials.length ||
      volumes.jasaItems.length !== jasaItems.length ||
      !materials.every((m, i) => isValidVolume(volumes.materials[i], m.qtyAllocated || m.qtyReksis || 0)) ||
      !jasaItems.every((j, i) => isValidVolume(volumes.jasaItems[i], j.qtyTarget || 0))
    ) {
      get().showToast('⚠ Volume harus berupa angka lebih dari 0 untuk setiap item');
      return false;
    }

    const changedMaterials = materials.filter((m, i) => (m.qtyAllocated || m.qtyReksis || 0) !== volumes.materials[i]).length;
    const changedJasa = jasaItems.filter((j, i) => (j.qtyTarget || 0) !== volumes.jasaItems[i]).length;

    const updatedMaterials = materials.map((m, i) => ({
      ...m,
      qtyReksis: volumes.materials[i],
      qtyAllocated: volumes.materials[i],
    }));

    // Bobot jasa mengikuti porsi nilai rupiah tiap item, sama seperti saat WO dibuat.
    const totalJasaVal = jasaItems.reduce((acc, j, i) => acc + volumes.jasaItems[i] * (j.hargaSatuan || 0), 0);
    const updatedJasa = jasaItems.map((j, i) => {
      const vol = volumes.jasaItems[i];
      return {
        ...j,
        qtyTarget: vol,
        bobotPersen: totalJasaVal > 0
          ? Math.round(((vol * (j.hargaSatuan || 0)) / totalJasaVal) * 1000) / 10
          : Math.round((100 / jasaItems.length) * 10) / 10,
        progresPersen: vol > 0
          ? Math.min(100, Math.round(((j.qtyRealisasi || 0) / vol) * 100))
          : j.progresPersen || 0,
      };
    });

    const nilaiSemula = getWoJasaValue(wo) + getWoMaterialValue(wo);
    const revised = { ...wo, materials: updatedMaterials, jasaItems: updatedJasa };
    const nilaiBaru = getWoJasaValue(revised) + getWoMaterialValue(revised);
    const editor = editedBy?.trim() || wo.approverName || 'ASMAN KONSTRUKSI';
    const nowStr = new Date().toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });

    set((state) => ({
      workOrders: state.workOrders.map((w) =>
        w.id === id
          ? {
              ...w,
              materials: updatedMaterials,
              jasaItems: wo.jasaItems ? updatedJasa : w.jasaItems,
              volumeEditedAt: nowStr,
              volumeEditedBy: editor,
            }
          : w
      ),
    }));

    get().addAudit(
      `${editor} merevisi volume WO ${id} (${changedMaterials} material, ${changedJasa} jasa): ` +
        `nilai rencana ${formatRpPresisi(nilaiSemula)} → ${formatRpPresisi(nilaiBaru)}`,
      id,
      'Work Order'
    );
    get().showToast(`✓ Volume WO ${id} berhasil direvisi`);
    return true;
  },

  removeWoMaterialItem: (woId, itemIndex) => {
    const wo = get().workOrders.find((w) => w.id === woId);
    if (!wo) {
      get().showToast(`✗ Work Order ${woId} tidak ditemukan`);
      return;
    }
    if (!isWoEditable(wo)) {
      get().showToast(`⚠ Item WO ${woId} hanya dapat dihapus sebelum disetujui`);
      return;
    }

    const mats = wo.materials || [];
    if (itemIndex < 0 || itemIndex >= mats.length) return;
    const removedItem = mats[itemIndex];
    const newMats = mats.filter((_, idx) => idx !== itemIndex);

    const nowStr = new Date().toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
    set((state) => ({
      workOrders: state.workOrders.map((w) =>
        w.id === woId
          ? {
              ...w,
              materials: newMats,
              volumeEditedAt: nowStr,
              volumeEditedBy: 'Admin WO',
            }
          : w
      ),
    }));

    get().addAudit(
      `Admin WO menghapus material "${removedItem.material}" dari WO ${woId}`,
      woId,
      'Work Order'
    );
    get().showToast(`✓ Material "${removedItem.material}" berhasil dihapus dari WO`);
  },

  removeWoJasaItem: (woId, itemIndex) => {
    const wo = get().workOrders.find((w) => w.id === woId);
    if (!wo) {
      get().showToast(`✗ Work Order ${woId} tidak ditemukan`);
      return;
    }
    if (!isWoEditable(wo)) {
      get().showToast(`⚠ Item WO ${woId} hanya dapat dihapus sebelum disetujui`);
      return;
    }

    const jasa = wo.jasaItems || [];
    if (itemIndex < 0 || itemIndex >= jasa.length) return;
    const removedItem = jasa[itemIndex];
    const newJasa = jasa.filter((_, idx) => idx !== itemIndex);

    // Recalculate bobot persen
    const totalJasaVal = newJasa.reduce((acc, j) => acc + (j.qtyTarget || 0) * (j.hargaSatuan || 0), 0);
    const reweightedJasa = newJasa.map((j) => {
      const vol = j.qtyTarget || 0;
      return {
        ...j,
        bobotPersen: totalJasaVal > 0
          ? Math.round(((vol * (j.hargaSatuan || 0)) / totalJasaVal) * 1000) / 10
          : (newJasa.length > 0 ? Math.round((100 / newJasa.length) * 10) / 10 : 0),
      };
    });

    const nowStr = new Date().toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
    set((state) => ({
      workOrders: state.workOrders.map((w) =>
        w.id === woId
          ? {
              ...w,
              jasaItems: reweightedJasa,
              volumeEditedAt: nowStr,
              volumeEditedBy: 'Admin WO',
            }
          : w
      ),
    }));

    get().addAudit(
      `Admin WO menghapus jasa "${removedItem.deskripsi}" dari WO ${woId}`,
      woId,
      'Work Order'
    );
    get().showToast(`✓ Jasa "${removedItem.deskripsi}" berhasil dihapus dari WO`);
  },

  addWoMaterialItem: (woId, item) => {
    const wo = get().workOrders.find((w) => w.id === woId);
    if (!wo || !isWoEditable(wo)) {
      get().showToast(`⚠ Item WO ${woId} hanya dapat ditambah sebelum disetujui`);
      return false;
    }
    const newItem: WoMaterialItem = {
      ...item,
      qtyAllocated: item.qtyReksis,
    };
    const nowStr = new Date().toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
    set((state) => ({
      workOrders: state.workOrders.map((w) =>
        w.id === woId
          ? {
              ...w,
              materials: [...(w.materials || []), newItem],
              volumeEditedAt: nowStr,
              volumeEditedBy: get().currentUser?.name || get().currentRole,
            }
          : w
      ),
    }));
    get().addAudit(`Menambah item material "${item.material}" (${item.qtyReksis} ${item.unit}) ke WO ${woId}`, woId, 'Work Order');
    get().showToast(`✓ Material "${item.material}" berhasil ditambahkan ke WO`);
    return true;
  },

  addWoJasaItem: (woId, item) => {
    const wo = get().workOrders.find((w) => w.id === woId);
    if (!wo || !isWoEditable(wo)) {
      get().showToast(`⚠ Item WO ${woId} hanya dapat ditambah sebelum disetujui`);
      return false;
    }
    const existing = wo.jasaItems || [];
    const appended: WoJasaItem[] = [
      ...existing,
      {
        id: `j-${Date.now().toString(36)}-${existing.length + 1}`,
        kode: item.kode,
        deskripsi: item.deskripsi,
        subKategori: item.subKategori,
        unit: item.unit,
        qtyTarget: item.qtyTarget,
        qtyRealisasi: 0,
        bobotPersen: 0,
        hargaSatuan: item.hargaSatuan,
      },
    ];
    const totalJasaVal = appended.reduce((acc, j) => acc + (j.qtyTarget || 0) * (j.hargaSatuan || 0), 0);
    const reweighted = appended.map((j) => {
      const vol = j.qtyTarget || 0;
      return {
        ...j,
        bobotPersen: totalJasaVal > 0
          ? Math.round(((vol * (j.hargaSatuan || 0)) / totalJasaVal) * 1000) / 10
          : (appended.length > 0 ? Math.round((100 / appended.length) * 10) / 10 : 0),
      };
    });
    const nowStr = new Date().toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
    set((state) => ({
      workOrders: state.workOrders.map((w) =>
        w.id === woId
          ? {
              ...w,
              jasaItems: reweighted,
              volumeEditedAt: nowStr,
              volumeEditedBy: get().currentUser?.name || get().currentRole,
            }
          : w
      ),
    }));
    get().addAudit(`Menambah item jasa "${item.deskripsi}" (${item.qtyTarget} ${item.unit}) ke WO ${woId}`, woId, 'Work Order');
    get().showToast(`✓ Jasa "${item.deskripsi}" berhasil ditambahkan ke WO`);
    return true;
  },

  updateWoSignatures: (woId, signatures) => {
    set((state) => ({
      workOrders: state.workOrders.map((w) =>
        w.id === woId
          ? {
              ...w,
              ...(signatures.approverName && { approverName: signatures.approverName }),
              ...(signatures.approverRole && { approverRole: signatures.approverRole }),
              ...(signatures.approverSignature !== undefined && { approverSignature: signatures.approverSignature }),
              ...(signatures.creatorName && { creatorName: signatures.creatorName }),
              ...(signatures.creatorRole && { creatorRole: signatures.creatorRole }),
              ...(signatures.creatorSignature !== undefined && { creatorSignature: signatures.creatorSignature }),
            }
          : w
      ),
    }));
  },

  reassignSupervisor: (woId, supervisorType, newSupervisorName, reason, changedBy) => {
    const nowStr = new Date().toLocaleString('id-ID');
    const currentWo = get().workOrders.find((w) => w.id === woId);
    const prevSupBefore =
      supervisorType === '1'
        ? (currentWo?.supervisor1 || currentWo?.supervisor || '—')
        : (currentWo?.supervisor2 || '—');
    set((state) => ({
      workOrders: state.workOrders.map((w) => {
        if (w.id !== woId) return w;
        const prevSup = supervisorType === '1' ? (w.supervisor1 || w.supervisor || '—') : (w.supervisor2 || '—');
        const newHist = {
          type: supervisorType,
          previousSupervisor: prevSup,
          newSupervisor: newSupervisorName,
          reason,
          changedAt: nowStr,
          changedBy,
        };
        return {
          ...w,
          supervisor1: supervisorType === '1' ? newSupervisorName : w.supervisor1,
          supervisor: supervisorType === '1' ? newSupervisorName : w.supervisor,
          supervisor2: supervisorType === '2' ? newSupervisorName : w.supervisor2,
          supervisorHistory: [...(w.supervisorHistory || []), newHist],
        };
      }),
    }));
    get().addAudit(
      `${changedBy} MENGALIHKAN Pengawas ${supervisorType} WO ${woId} dari "${prevSupBefore}" ke "${newSupervisorName}" — Alasan: ${reason}`,
      woId,
      'Work Order'
    );
    get().showToast(`✓ Berhasil mengalihkan Pengawas ${supervisorType} WO ${woId} ke ${newSupervisorName}.`);
  },

  updateWoProgress: (id, progress, note, progressMaterial, progressJasa, updatedJasaItems, updatedMaterials, milestones) => {
    const existingWo = get().workOrders.find((w) => w.id === id);
    if (existingWo?.progressJasaLocked) {
      get().showToast(`🔒 Progres jasa WO ${id} sudah dikunci (Closeout). Buka kunci Closeout terlebih dahulu bila perlu revisi.`);
      return;
    }
    set((state) => ({
      workOrders: state.workOrders.map((w) => {
        if (w.id !== id) return w;
        const mat = progressMaterial !== undefined ? progressMaterial : (w.progressMaterial || progress);
        const jas = progressJasa !== undefined ? progressJasa : (w.progressJasa || progress);
        const overall = progress !== undefined ? progress : Math.round(((mat + jas) / 2) * 100) / 100;
        const nextJasaItems = updatedJasaItems || w.jasaItems;
        let nextMaterials = updatedMaterials || w.materials;

        // Opsi 1 Auto-Sync: Bila realisasi material sudah pernah disubmit namun retur belum dikunci Gudang,
        // sinkronkan ulang qtyInstalled & qtyReturned mengikuti perubahan Progres Jasa terbaru
        if (!updatedMaterials && w.vendorRealizationSubmitted && w.returStatus !== 'RETUR_DISETUJUI' && !w.progressJasaLocked) {
          const autoRows = computeAutoMaterialRealizationFromJasa(
            { ...w, jasaItems: nextJasaItems, progressJasa: jas },
            nextJasaItems
          );
          const autoMap = new Map(autoRows.map((r) => [r.material, r]));
          nextMaterials = (w.materials || []).map((m) => {
            const auto = autoMap.get(m.material);
            if (!auto) return m;
            return {
              ...m,
              qtyInstalled: auto.qtyInstalled,
              qtyReturned: auto.qtyReturned,
            };
          });
        }

        const hasReturAfterSync = (nextMaterials || []).some((m) => (m.qtyReturned || 0) > 0);

        return {
          ...w,
          progress: overall,
          progressMaterial: mat,
          progressJasa: jas,
          milestones: milestones || w.milestones,
          jasaItems: nextJasaItems,
          materials: nextMaterials,
          ...(updatedJasaItems
            ? {
                progressStatus: 'DISETUJUI' as const,
                progressVerifiedAt: new Date().toISOString(),
                progressRejectedReason: undefined,
              }
            : {}),
          ...(w.vendorRealizationSubmitted && w.returStatus !== 'RETUR_DISETUJUI' && !w.progressJasaLocked
            ? {
                pengawasRealizationVerified: false,
                returStatus: hasReturAfterSync ? ('MENUNGGU_VERIFIKASI_PENGAWAS' as const) : undefined,
              }
            : {}),
          ...applyWoStatus(w, 'Konstruksi'),
        };
      }),
    }));
    get().addAudit(`Update progress WO ${id} (Total: ${progress}%, Material: ${progressMaterial}%, Jasa: ${progressJasa}%): ${note || '-'}`, id, 'Pengawasan');
  },

  updateWoReservation: (id, status) => {
    set((state) => ({
      workOrders: state.workOrders.map((w) => (w.id === id ? { ...w, reservationStatus: status, reservationLink: `https://promotor.pln.co.id/r/tk-${id.toLowerCase()}` } : w)),
    }));
    get().addAudit(`Reservasi material WO ${id} dibuat: status ${status}`, id, 'Gudang & Reservasi');
    get().showToast(`✓ Reservasi material ${id} berhasil diperbarui`);
  },

  reserveMaterialWo: (woId, reservationNumber, reservationDate, updatedMaterials, isHold, holdReason, notes, reservationNumberNonStock) => {
    const targetWo = get().workOrders.find((w) => w.id === woId);
    if (!targetWo) return;
    if (targetWo.approvalStatus && targetWo.approvalStatus !== 'APPROVED') {
      get().showToast(`⚠️ WO ${woId} belum disetujui Asman — reservasi material tidak dapat diterbitkan.`);
      return;
    }
    const nowStr = new Date().toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
    const trxId = makeUniqueId('TRX-RES', get().reservationTransactions.map((t) => t.id), 6);

    // Pertahankan field pengambilan/verifikasi/realisasi dari state WO eksisting agar tidak pernah tertimpa
    const prevMatsMap = new Map((targetWo.materials || []).map((pm) => [pm.material, pm]));
    const matsToRecord = (updatedMaterials || targetWo.materials || []).map((m) => {
      const prev = prevMatsMap.get(m.material);
      if (!prev) return m;
      return {
        ...prev,
        ...m,
        qtyTaken: m.qtyTaken !== undefined ? m.qtyTaken : prev.qtyTaken,
        qtyTakenSap: m.qtyTakenSap !== undefined ? m.qtyTakenSap : prev.qtyTakenSap,
        qtyTakenNonSap: m.qtyTakenNonSap !== undefined ? m.qtyTakenNonSap : prev.qtyTakenNonSap,
        isTaken: m.isTaken !== undefined ? m.isTaken : prev.isTaken,
        takenAt: m.takenAt !== undefined ? m.takenAt : prev.takenAt,
        isVerified: m.isVerified !== undefined ? m.isVerified : prev.isVerified,
        verificationNote: m.verificationNote !== undefined ? m.verificationNote : prev.verificationNote,
        qtyInstalled: m.qtyInstalled !== undefined ? m.qtyInstalled : prev.qtyInstalled,
        qtyReturned: m.qtyReturned !== undefined ? m.qtyReturned : prev.qtyReturned,
        vendorNotes: m.vendorNotes !== undefined ? m.vendorNotes : prev.vendorNotes,
      };
    });

    // Buat histori transaksi reservasi pengawas
    const newTrx: ReservationTransaction = {
      id: trxId,
      woId,
      noWorkOrder: targetWo.noWorkOrder || woId,
      date: reservationDate || nowStr,
      supervisorName: targetWo.supervisor || 'Pengawas Lapangan',
      vendorName: targetWo.vendor || 'Vendor Rekanan',
      customerName: targetWo.customerName || '-',
      category: targetWo.category || 'WO',
      reservationNumberStock: reservationNumber || undefined,
      reservationNumberNonStock: reservationNumberNonStock || undefined,
      notes: notes,
      items: matsToRecord.map((m) => {
        const isTiang = (m.kategori || '').toUpperCase().includes('TIANG') ||
          m.material.toLowerCase().includes('pole;concrete') ||
          m.material.toLowerCase().startsWith('tiang beton') ||
          (m.material.toLowerCase().includes('tiang') && !m.material.toLowerCase().includes('serandang')) ||
          (m.kode && m.kode.toLowerCase().includes('tng'));
        const isStok = m.stockType ? m.stockType === 'STOK' : !isTiang;
        const req = m.qtyAllocated || m.qtyReksis || 1;
        const curRes = m.qtyReserved !== undefined ? m.qtyReserved : req;
        const prevTaken = m.qtyTaken || 0;
        const batchRes = Math.max(0, curRes - prevTaken);
        return {
          material: m.material,
          kode: m.kode,
          unit: m.unit,
          categoryType: isStok ? 'STOK' : 'NON_STOK',
          qtyMaterial: req,
          qtyReservedCurrent: batchRes > 0 ? batchRes : curRes,
          qtySudahReservasi: curRes,
          qtyBelumReservasi: Math.max(0, req - curRes),
        };
      }),
    };

    set((state) => {
      // Sinkronkan qtyAlokasi & qtySisa di gudang berdasarkan delta sisa reservasi SAP yang belum diambil
      const updatedStocks = [...state.stocks];
      const prevMats = targetWo.materials || [];
      for (const m of matsToRecord) {
        const prev = prevMats.find((pm) => pm.material === m.material);
        const prevTakenSap = prev?.qtyTakenSap ?? 0;
        const nextTakenSap = m.qtyTakenSap ?? prevTakenSap;
        const prevSapTotal = prev?.qtyReservedSap ?? (prev?.stockType === 'STOK' ? (prev?.qtyReserved || 0) : 0);
        const nextSapTotal = m.qtyReservedSap ?? (m.stockType === 'STOK' ? (m.qtyReserved || 0) : 0);
        const prevPendingSap = (targetWo.isHold || prev?.isHold) ? 0 : Math.max(0, prevSapTotal - prevTakenSap);
        const nextPendingSap = (isHold || m.isHold) ? 0 : Math.max(0, nextSapTotal - nextTakenSap);
        const delta = nextPendingSap - prevPendingSap;
        if (delta === 0) continue;
        const idx = findMatchingStockIndex(updatedStocks, state.materialCodeMap, m);
        if (idx >= 0) {
          const st = updatedStocks[idx];
          const nextAlok = Math.max(0, st.qtyAlokasi + delta);
          const nextSisa = Math.max(0, st.qtyFisik - nextAlok);
          updatedStocks[idx] = {
            ...st,
            qtyAlokasi: nextAlok,
            qtySisa: nextSisa,
            status: calcStockStatus(nextSisa),
            lastUpdatedAt: nowStr,
          };
        }
      }

      return {
        stocks: updatedStocks,
        workOrders: state.workOrders.map((w) => {
          if (w.id !== woId) return w;
          const finalMats = matsToRecord;
          const hasAnySapRes = finalMats.some((m) => (m.qtyReservedSap || 0) > 0 || (m.qtyTakenSap || 0) > 0);
          const hasAnyNonSapRes = finalMats.some((m) => (m.qtyReservedNonSap || 0) > 0 || (m.qtyTakenNonSap || 0) > 0);
          const finalResNo = hasAnySapRes ? (reservationNumber || w.reservationNumber || undefined) : undefined;
          const finalResNoNonStock = hasAnyNonSapRes ? (reservationNumberNonStock || w.reservationNumberNonStock || undefined) : undefined;
          const primaryResNo = finalResNo || finalResNoNonStock || `RES/UP3-BTS/${new Date().getFullYear()}/${woId.split('.').pop() || '001'}`;

          const nextResStatus = computeWoReservationStatus(
            {
              isHold: Boolean(isHold),
              reservationNumber: finalResNo,
              reservationNumberNonStock: finalResNoNonStock,
            },
            finalMats,
            Boolean(isHold)
          );

          return {
            ...w,
            reservationNumber: finalResNo,
            reservationNumberNonStock: finalResNoNonStock,
            reservationDate,
            reservationStatus: nextResStatus,
            isHold: Boolean(isHold),
            holdReason: isHold ? holdReason : undefined,
            reservationNotes: notes,
            reservationNotesNonStock: undefined,
            materials: finalMats,
            reservationLink: `https://promotor.pln.co.id/r/${primaryResNo.toLowerCase().replace(/[^a-z0-9]/g, '-')}`,
          };
        }),
        reservationTransactions: [newTrx, ...state.reservationTransactions],
      };
    });
    if (isHold) {
      get().addAudit(`Pengawas menahan (HOLD) Reservasi Material WO ${woId}: ${holdReason || '-'}`, woId, 'Reservasi Material');
      get().showToast(`⚠️ Reservasi WO ${woId} ditahan (HOLD): ${holdReason || '-'}`);
    } else {
      const updatedWo = get().workOrders.find((w) => w.id === woId);
      const resLabel = [
        updatedWo?.reservationNumber && `SAP: ${updatedWo.reservationNumber}`,
        updatedWo?.reservationNumberNonStock && `Non-SAP: ${updatedWo.reservationNumberNonStock}`,
      ].filter(Boolean).join(' & ');
      get().addAudit(`Pengawas menerbitkan Reservasi Material (${resLabel || '-'}) untuk WO ${woId}`, woId, 'Reservasi Material');
      get().showToast(`✓ Reservasi (${resLabel || woId}) berhasil diterbitkan. Status: Siap Ambil oleh Vendor.`);
    }
  },

  updateWoMaterialItem: (woId, materialName, updates) => {
    const nowStr = new Date().toLocaleString('id-ID', { dateStyle: 'short', timeStyle: 'short' });
    set((state) => {
      const updatedStocks = [...state.stocks];
      const targetWo = state.workOrders.find((w) => w.id === woId);
      const prevMat = (targetWo?.materials || []).find((m) => m.material === materialName);

      if (targetWo && prevMat) {
        const nextMat = { ...prevMat, ...updates };
        const prevSapTotal = prevMat.qtyReservedSap ?? (prevMat.stockType === 'STOK' ? (prevMat.qtyReserved || 0) : 0);
        const nextSapTotal = nextMat.qtyReservedSap ?? (nextMat.stockType === 'STOK' ? (nextMat.qtyReserved || 0) : 0);
        const prevPendingSap = (targetWo.isHold || prevMat.isHold) ? 0 : Math.max(0, prevSapTotal - (prevMat.qtyTakenSap || 0));
        const nextPendingSap = (targetWo.isHold || nextMat.isHold) ? 0 : Math.max(0, nextSapTotal - (nextMat.qtyTakenSap || 0));
        const sameStockKey = prevMat.material === nextMat.material && (prevMat.kode || '') === (nextMat.kode || '');

        const adjustStock = (matRef: { kode?: string; material: string }, delta: number) => {
          if (delta === 0) return;
          const idx = findMatchingStockIndex(updatedStocks, state.materialCodeMap, matRef);
          if (idx < 0) return;
          const st = updatedStocks[idx];
          const nextAlok = Math.max(0, st.qtyAlokasi + delta);
          const nextSisa = Math.max(0, st.qtyFisik - nextAlok);
          updatedStocks[idx] = {
            ...st,
            qtyAlokasi: nextAlok,
            qtySisa: nextSisa,
            status: calcStockStatus(nextSisa),
            lastUpdatedAt: nowStr,
          };
        };

        if (sameStockKey) {
          adjustStock(nextMat, nextPendingSap - prevPendingSap);
        } else {
          adjustStock(prevMat, -prevPendingSap);
          adjustStock(nextMat, nextPendingSap);
        }
      }

      return {
        stocks: updatedStocks,
        workOrders: state.workOrders.map((w) => {
          if (w.id !== woId) return w;
          const updatedMats = (w.materials || []).map((m) => {
            if (m.material === materialName) {
              return { ...m, ...updates };
            }
            return m;
          });

          const nextResStatus = computeWoReservationStatus(w, updatedMats);
          return { ...w, materials: updatedMats, reservationStatus: nextResStatus };
        }),
      };
    });
    get().addAudit(`Edit item material ${materialName} pada WO ${woId}`, woId, 'Reservasi Material');
    get().showToast(`✓ Data material ${materialName} berhasil diperbarui.`);
  },

  replaceMaterialWo: (woId, originalMaterial, replacementMaterial, qty, reason) => {
    const targetWo = get().workOrders.find((w) => w.id === woId);
    const origItem = (targetWo?.materials || []).find((m) => m.material === originalMaterial);
    if (origItem && (origItem.qtyTaken || 0) > 0) {
      get().showToast(
        `⚠️ Material "${originalMaterial}" sudah diambil dari gudang (${origItem.qtyTaken} ${origItem.unit || 'bh'}). Gunakan mekanisme Retur TUG-10, bukan substitusi.`
      );
      return;
    }

    const nowStr = new Date().toLocaleString('id-ID', { dateStyle: 'short', timeStyle: 'short' });
    set((state) => {
      const updatedStocks = [...state.stocks];
      const replacementStockIdx = findMatchingStockIndex(updatedStocks, state.materialCodeMap, {
        material: replacementMaterial,
      });
      const matchedStock = replacementStockIdx >= 0 ? updatedStocks[replacementStockIdx] : undefined;

      // Rekonsiliasi qtyAlokasi bila item asal sudah pernah direservasi jalur SAP
      if (targetWo && !targetWo.isHold && origItem && !origItem.isHold) {
        const prevSapPending = Math.max(0, (origItem.qtyReservedSap || 0) - (origItem.qtyTakenSap || 0));
        if (prevSapPending > 0) {
          const oldIdx = findMatchingStockIndex(updatedStocks, state.materialCodeMap, origItem);
          if (oldIdx >= 0) {
            const oldSt = updatedStocks[oldIdx];
            const nextAlok = Math.max(0, oldSt.qtyAlokasi - prevSapPending);
            const nextSisa = Math.max(0, oldSt.qtyFisik - nextAlok);
            updatedStocks[oldIdx] = {
              ...oldSt,
              qtyAlokasi: nextAlok,
              qtySisa: nextSisa,
              status: calcStockStatus(nextSisa),
              lastUpdatedAt: nowStr,
            };
          }
          if (replacementStockIdx >= 0) {
            const newSt = updatedStocks[replacementStockIdx];
            const newPending = Math.min(qty, prevSapPending);
            const nextAlok = Math.max(0, newSt.qtyAlokasi + newPending);
            const nextSisa = Math.max(0, newSt.qtyFisik - nextAlok);
            updatedStocks[replacementStockIdx] = {
              ...newSt,
              qtyAlokasi: nextAlok,
              qtySisa: nextSisa,
              status: calcStockStatus(nextSisa),
              lastUpdatedAt: nowStr,
            };
          }
        }
      }

      return {
        stocks: updatedStocks,
        workOrders: state.workOrders.map((w) => {
          if (w.id !== woId) return w;
          const currentSubs = w.materialSubstitutions || [];
          const updatedMats = (w.materials || []).map((m) => {
            if (m.material === originalMaterial) {
              const nextResSap = m.qtyReservedSap !== undefined ? Math.min(qty, m.qtyReservedSap) : undefined;
              const nextResNonSap = m.qtyReservedNonSap !== undefined ? Math.min(Math.max(0, qty - (nextResSap || 0)), m.qtyReservedNonSap) : undefined;
              const nextRes = m.qtyReserved !== undefined ? (nextResSap || 0) + (nextResNonSap || 0) : undefined;
              return {
                ...m,
                material: replacementMaterial,
                kode: matchedStock?.code || m.kode,
                unit: matchedStock?.unit || m.unit,
                originalMaterialName: originalMaterial,
                isReplaced: true,
                qtyAllocated: qty,
                qtyReksis: qty,
                qtyReservedSap: nextResSap,
                qtyReservedNonSap: nextResNonSap,
                qtyReserved: nextRes,
                verificationNote: `Diganti dari ${originalMaterial}: ${reason}`,
              };
            }
            return m;
          });

          return {
            ...w,
            materials: updatedMats,
            materialSubstitutions: [
              ...currentSubs,
              {
                originalMaterial,
                replacementMaterial,
                qty,
                reason,
                timestamp: nowStr,
              },
            ],
          };
        }),
      };
    });
    get().addAudit(`Pengawas mengganti material ${originalMaterial} -> ${replacementMaterial} (Qty: ${qty}) untuk WO ${woId}`, woId, 'Reservasi Material');
    get().showToast(`✓ Material berhasil diganti menjadi ${replacementMaterial}`);
  },

  holdMaterialWo: (woId, holdReason) => {
    const nowStr = new Date().toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
    set((state) => {
      const targetWo = state.workOrders.find((w) => w.id === woId);
      const updatedStocks = [...state.stocks];
      // Lepaskan sementara alokasi sisa SAP yang belum diambil selama WO di-HOLD
      if (targetWo && !targetWo.isHold) {
        for (const m of targetWo.materials || []) {
          if (m.isHold) continue;
          const pendingSap = Math.max(0, (m.qtyReservedSap || 0) - (m.qtyTakenSap || 0));
          if (pendingSap <= 0) continue;
          const idx = findMatchingStockIndex(updatedStocks, state.materialCodeMap, m);
          if (idx >= 0) {
            const st = updatedStocks[idx];
            const nextAlok = Math.max(0, st.qtyAlokasi - pendingSap);
            const nextSisa = Math.max(0, st.qtyFisik - nextAlok);
            updatedStocks[idx] = {
              ...st,
              qtyAlokasi: nextAlok,
              qtySisa: nextSisa,
              status: calcStockStatus(nextSisa),
              lastUpdatedAt: nowStr,
            };
          }
        }
      }
      return {
        stocks: updatedStocks,
        workOrders: state.workOrders.map((w) => {
          if (w.id !== woId) return w;
          return {
            ...w,
            reservationStatus: 'Hold' as const,
            isHold: true,
            holdReason,
          };
        }),
      };
    });
    get().addAudit(`Pengawas menahan (HOLD) WO ${woId}: ${holdReason}`, woId, 'Reservasi Material');
    get().showToast(`⚠️ WO ${woId} berstatus HOLD: ${holdReason}`);
  },

  unholdMaterialWo: (woId) => {
    const nowStr = new Date().toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
    set((state) => {
      const targetWo = state.workOrders.find((w) => w.id === woId);
      const updatedStocks = [...state.stocks];
      if (targetWo && targetWo.isHold) {
        for (const m of targetWo.materials || []) {
          if (m.isHold) continue;
          const pendingSap = Math.max(0, (m.qtyReservedSap || 0) - (m.qtyTakenSap || 0));
          if (pendingSap <= 0) continue;
          const idx = findMatchingStockIndex(updatedStocks, state.materialCodeMap, m);
          if (idx >= 0) {
            const st = updatedStocks[idx];
            const nextAlok = Math.max(0, st.qtyAlokasi + pendingSap);
            const nextSisa = Math.max(0, st.qtyFisik - nextAlok);
            updatedStocks[idx] = {
              ...st,
              qtyAlokasi: nextAlok,
              qtySisa: nextSisa,
              status: calcStockStatus(nextSisa),
              lastUpdatedAt: nowStr,
            };
          }
        }
      }
      return {
        stocks: updatedStocks,
        workOrders: state.workOrders.map((w) => {
          if (w.id !== woId) return w;
          const nextStatus = computeWoReservationStatus(
            { ...w, isHold: false },
            w.materials || [],
            false
          );
          return {
            ...w,
            reservationStatus: nextStatus,
            isHold: false,
            holdReason: undefined,
          };
        }),
      };
    });
    const refreshed = get().workOrders.find((w) => w.id === woId);
    get().addAudit(`Pengawas membuka status HOLD WO ${woId}`, woId, 'Reservasi Material');
    get().showToast(`✓ WO ${woId} telah dibuka dari HOLD (${refreshed?.reservationStatus || 'Siap Ambil'})`);
  },

  vendorConfirmMaterialTaken: (
    woId,
    sjNumber,
    sjDate,
    photoUrl,
    materialsTaken,
    notes,
    reservationNumber,
    giNumber,
    receiptPhotos
  ) => {
    const nowStr = new Date().toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
    const targetWo = get().workOrders.find((w) => w.id === woId);
    if (!targetWo) return;
    if (targetWo.isHold || targetWo.reservationStatus === 'Hold') {
      get().showToast(`⚠️ Pengambilan ditolak: WO ${woId} sedang berstatus HOLD oleh Pengawas.`);
      return;
    }
    if (targetWo.progressJasaLocked || targetWo.status === 'Closeout') {
      get().showToast(`🔒 WO ${woId} sudah Closeout — pengambilan material baru terkunci.`);
      return;
    }
    const pkpTrxId = makeUniqueId('TRX-PKP', get().vendorPickupTransactions.map((t) => t.id), 6);

    const sjList: string[] = (Array.isArray(photoUrl)
      ? photoUrl
      : (photoUrl ? [photoUrl] : [])
    ).filter((u) => Boolean(u) && !u.includes('photo-1586528116311-ad8dd3c8310d'));
    const rcList: string[] = (receiptPhotos || []).filter(
      (u) => Boolean(u) && !u.includes('photo-1586528116311-ad8dd3c8310d')
    );

    const allBatchItems = materialsTaken.map((t) => {
      const orig = (targetWo.materials || []).find((m) => m.material === t.material);
      const isTiang = (orig?.kategori || '').toUpperCase().includes('TIANG') ||
        t.material.toLowerCase().includes('pole;concrete') ||
        t.material.toLowerCase().startsWith('tiang beton') ||
        (t.material.toLowerCase().includes('tiang') && !t.material.toLowerCase().includes('serandang')) ||
        (orig?.kode && orig.kode.toLowerCase().includes('tng'));
      const isStok = t.channel ? t.channel === 'SAP' : (orig?.stockType ? orig.stockType === 'STOK' : !isTiang);
      const req = orig?.qtyAllocated || orig?.qtyReksis || orig?.qtyReserved || 1;
      const prevTaken = orig?.qtyTaken || 0;
      const curTakenThisBatch = t.qtyTakenBatch !== undefined
        ? Math.max(0, t.qtyTakenBatch)
        : Math.max(0, t.qtyTaken - prevTaken);
      return {
        material: t.material,
        kode: orig?.kode,
        unit: orig?.unit || 'bh',
        categoryType: (isStok ? 'STOK' : 'NON_STOK') as 'STOK' | 'NON_STOK',
        qtyReserved: req,
        qtyTakenCurrent: curTakenThisBatch,
        totalTakenAccumulated: t.qtyTaken,
        sisaRemaining: Math.max(0, req - t.qtyTaken),
      };
    });

    // Hanya catat material yang benar-benar diambil pada batch Surat Jalan ini (qtyTakenCurrent > 0).
    // Jika semua 0 (mis. hanya edit metadata SJ yang sudah ada), pertahankan item SJ eksisting tanpa potong stok 2x!
    const activeBatchItems = allBatchItems.filter((it) => it.qtyTakenCurrent > 0);
    const existingSameTx = get().vendorPickupTransactions.find(
      (tx) => tx.woId === woId && tx.suratJalanNumber === sjNumber
    );
    const trxItems = activeBatchItems.length > 0
      ? activeBatchItems
      : existingSameTx?.items && existingSameTx.items.length > 0
      ? existingSameTx.items
      : allBatchItems
          .filter((it) => it.totalTakenAccumulated > 0)
          .map((it) => ({ ...it, qtyTakenCurrent: it.totalTakenAccumulated }));

    const newPickupTrx: VendorPickupTransaction = {
      id: existingSameTx?.id || pkpTrxId,
      woId,
      noWorkOrder: targetWo.noWorkOrder || woId,
      date: sjDate || nowStr,
      vendorName: targetWo.vendor || 'Vendor Rekanan',
      supervisorName: targetWo.supervisor || 'Pengawas Lapangan',
      customerName: targetWo.customerName || '-',
      suratJalanNumber: sjNumber,
      reservationNumber: reservationNumber !== undefined ? reservationNumber : targetWo.reservationNumber,
      giNumber: giNumber !== undefined ? giNumber : targetWo.giNumber,
      suratJalanPhotos: sjList,
      notes: notes,
      items: trxItems,
    };

    set((state) => {
      // Kurangi stok fisik & lepaskan alokasi HANYA untuk activeBatchItems (hindari double-deduction & over-delivery theft)
      const updatedStocks = [...state.stocks];
      for (const it of activeBatchItems) {
        if (it.categoryType !== 'STOK' || it.qtyTakenCurrent <= 0) continue;
        const origMat = (targetWo.materials || []).find((m) => m.material === it.material);
        const woPendingAlloc =
          targetWo.isHold || origMat?.isHold
            ? 0
            : Math.max(0, (origMat?.qtyReservedSap ?? (origMat?.stockType === 'STOK' ? (origMat?.qtyReserved || 0) : 0)) - (origMat?.qtyTakenSap || 0));
        const alokRelease = Math.min(it.qtyTakenCurrent, woPendingAlloc);
        const idx = findMatchingStockIndex(updatedStocks, state.materialCodeMap, it);
        if (idx >= 0) {
          const st = updatedStocks[idx];
          const nextFisik = Math.max(0, st.qtyFisik - it.qtyTakenCurrent);
          const nextAlok = Math.max(0, st.qtyAlokasi - alokRelease);
          const nextSisa = Math.max(0, nextFisik - nextAlok);
          updatedStocks[idx] = {
            ...st,
            qtyFisik: nextFisik,
            qtyAlokasi: nextAlok,
            qtySisa: nextSisa,
            status: calcStockStatus(nextSisa),
            lastUpdatedAt: nowStr,
          };
        }
      }

      return {
        stocks: updatedStocks,
        vendorPickupTransactions: [
          newPickupTrx,
          ...state.vendorPickupTransactions.filter(
            (tx) => !(tx.woId === woId && tx.suratJalanNumber === sjNumber)
          ),
        ],
        workOrders: state.workOrders.map((w) => {
          if (w.id !== woId) return w;
          const updatedMats = (w.materials || []).map((m) => {
            if (m.isHold) {
              // Pertahankan qtyTaken dari tahap sebelumnya bila sisa item ditahan di tahap berikutnya
              return m;
            }
            const match = materialsTaken.find((t) => t.material === m.material);
            if (match) {
              const taken = match.qtyTaken;
              const hasTaken = taken > 0;
              // Item yang volumenya tidak berubah di batch ini mempertahankan status verifikasi sebelumnya
              const isUnchanged = (m.qtyTaken || 0) === taken && Boolean(m.isVerified);
              return {
                ...m,
                isTaken: hasTaken,
                qtyTaken: taken,
                qtyTakenSap: match.qtyTakenSap !== undefined ? match.qtyTakenSap : m.qtyTakenSap,
                qtyTakenNonSap: match.qtyTakenNonSap !== undefined ? match.qtyTakenNonSap : m.qtyTakenNonSap,
                takenAt: hasTaken ? (m.takenAt || nowStr) : undefined,
                isVerified: isUnchanged ? true : false,
              };
            }
            return m;
          });

          const hasHeld = updatedMats.some((m) => m.isHold);
          const hasRemainingToTake = updatedMats.some((m) => {
            if (m.isHold) return true;
            const fullReq = m.qtyAllocated || m.qtyReksis || 1;
            return (m.qtyTaken || 0) < fullReq;
          });
          const isAllTakenByVendor = !hasRemainingToTake && !hasHeld;

          const curMilestones = w.milestones || {
            material: 0,
            konstruksi: 0,
            konduktor: 0,
            gardu: 0,
            komisioning: 0,
            energize: 0,
          };

          // Progres material HANYA bertambah dari material yang SUDAH diverifikasi pengawas (isVerified === true)
          const verifiedMats = updatedMats.filter((m) => m.isVerified && !m.isHold);
          let matProgress = 0;
          if (updatedMats.length > 0 && verifiedMats.length > 0) {
            const hasRemainingToVerify = updatedMats.some((m) => {
              if (m.isHold || !m.isVerified) return true;
              const fullReq = m.qtyAllocated || m.qtyReksis || 1;
              return (m.qtyTaken || 0) < fullReq;
            });
            const isAllVerifiedAndCompleted = !hasRemainingToVerify && !hasHeld;

            const totalFulfillment = updatedMats.reduce((sum, m) => {
              if (m.isHold || !m.isVerified) return sum;
              const fullReq = m.qtyAllocated || m.qtyReksis || 1;
              const taken = m.qtyTaken || 0;
              return sum + (fullReq > 0 ? Math.min(1, taken / fullReq) : 0);
            }, 0);
            const calculatedMatProgress = Math.round((totalFulfillment / updatedMats.length) * 100);
            matProgress = isAllVerifiedAndCompleted ? 100 : Math.min(99, calculatedMatProgress);
          }

          const prevSjList = w.suratJalanList || (w.suratJalanNumber ? [{
            suratJalanNumber: w.suratJalanNumber,
            suratJalanDate: w.suratJalanDate || nowStr,
            reservationNumber: w.reservationNumber,
            giNumber: w.giNumber,
            photos: w.suratJalanPhotos || (w.suratJalanPhoto ? [w.suratJalanPhoto] : []),
            notes: w.vendorReceiptNotes,
            status: w.sjVerificationStatus === 'SESUAI' ? ('SESUAI' as const) : ('BELUM_DIPERIKSA' as const),
          }] : []);

          const existingSameSj = prevSjList.find((s) => s.suratJalanNumber === sjNumber);
          const sjItems = activeBatchItems.length > 0
            ? activeBatchItems.map((it) => ({
                material: it.material,
                qtyTaken: it.qtyTakenCurrent,
                qtyVendorClaim: it.qtyTakenCurrent,
              }))
            : existingSameSj?.items && existingSameSj.items.length > 0
            ? existingSameSj.items
            : trxItems.map((it) => ({
                material: it.material,
                qtyTaken: it.qtyTakenCurrent,
                qtyVendorClaim: it.qtyTakenCurrent,
              }));

          const newSjEntry = {
            suratJalanNumber: sjNumber,
            suratJalanDate: sjDate || nowStr,
            channel: (materialsTaken.find((t) => t.channel)?.channel ?? existingSameSj?.channel) as 'SAP' | 'NON_SAP' | undefined,
            reservationNumber: reservationNumber !== undefined ? reservationNumber : w.reservationNumber,
            giNumber: giNumber !== undefined ? giNumber : w.giNumber,
            photos: sjList.length > 0 ? sjList : (existingSameSj?.photos || []),
            receiptPhotos: rcList.length > 0 ? rcList : (existingSameSj?.receiptPhotos || []),
            notes: notes,
            items: sjItems,
            status: 'BELUM_DIPERIKSA' as const,
          };
          const updatedSjList = [newSjEntry, ...prevSjList.filter((s) => s.suratJalanNumber !== sjNumber)];

          const overallProgress = Math.round((matProgress + (w.progressJasa || 0)) / 2);

          return {
            ...w,
            suratJalanNumber: sjNumber,
            suratJalanDate: sjDate || nowStr,
            suratJalanPhoto: sjList[0] || w.suratJalanPhoto || undefined,
            suratJalanPhotos: sjList.length > 0 ? sjList : w.suratJalanPhotos,
            suratJalanList: updatedSjList,
            giNumber: giNumber !== undefined ? giNumber : w.giNumber,
            receiptPhotos: rcList.length > 0 ? rcList : w.receiptPhotos,
            vendorReceiptConfirmed: true,
            vendorReceiptDate: nowStr,
            vendorReceiptNotes: notes,
            reservationStatus: isAllTakenByVendor ? ('Selesai' as const) : ('Siap Ambil Sebagian' as const),
            ...applyWoStatus(w, 'Verifikasi SJ'),
            sjVerificationStatus: 'BELUM_DIPERIKSA' as const,
            materials: updatedMats,
            progress: overallProgress,
            progressMaterial: matProgress,
            milestones: {
              ...curMilestones,
              material: matProgress,
            },
          };
        }),
      };
    });
    get().addAudit(`Vendor mengonfirmasi penerimaan material & Surat Jalan ${sjNumber} (No. Reservasi: ${reservationNumber || '-'}, No. GI: ${giNumber || '-'}) untuk WO ${woId}`, woId, 'Menu Vendor');
    get().showToast(`✓ Material diterima & Surat Jalan ${sjNumber} tersimpan. Menunggu verifikasi Pengawas.`);
  },

  pengawasVerifyReceipt: (woId, verifiedMaterials, notes, verifierName, suratJalanNumber) => {
    const nowStr = new Date().toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
    set((state) => {
      let hasSelisih = false;
      const targetWo = state.workOrders.find((w) => w.id === woId);
      const targetSjNo = suratJalanNumber || targetWo?.suratJalanNumber;

      // Cek selisih berdasarkan klaim Surat Jalan vs fisik yang diterima pengawas
      verifiedMaterials.forEach((v) => {
        if (v.qtyVendorClaim !== undefined && v.qtyTaken !== v.qtyVendorClaim) {
          hasSelisih = true;
        }
      });

      // Rekonsiliasi stok fisik gudang (SAP) secara idempoten bila fisik diterima berbeda dari klaim SJ sebelumnya
      const updatedStocks = [...state.stocks];
      if (targetWo) {
        const prevSjObj = (targetWo.suratJalanList || []).find((s) => s.suratJalanNumber === targetSjNo);
        const prevTxObj = state.vendorPickupTransactions.find(
          (tx) => tx.woId === woId && (!targetSjNo || tx.suratJalanNumber === targetSjNo)
        );
        const sjIsNonSap = Boolean(
          prevSjObj?.channel === 'NON_SAP' ||
          (prevSjObj?.reservationNumber && targetWo.reservationNumberNonStock && prevSjObj.reservationNumber === targetWo.reservationNumberNonStock) ||
          (targetSjNo && targetSjNo.toLowerCase().includes('nonsap'))
        );

        if (!sjIsNonSap) {
          for (const v of verifiedMaterials) {
            const origMat = (targetWo.materials || []).find((m) => m.material === v.material);
            const prevSjItem = prevSjObj?.items?.find((it) => it.material === v.material);
            const prevTxItem = prevTxObj?.items?.find((it) => it.material === v.material);
            const prevRecorded = prevSjItem?.qtyTaken ?? prevTxItem?.qtyTakenCurrent ?? v.qtyVendorClaim ?? v.qtyTaken;
            const unusedDelta = prevRecorded - v.qtyTaken; // >0 = dikembalikan ke stok fisik; <0 = dipotong tambahan
            if (unusedDelta === 0) continue;
            const idx = findMatchingStockIndex(updatedStocks, state.materialCodeMap, {
              kode: origMat?.kode,
              material: v.material,
            });
            if (idx >= 0) {
              const st = updatedStocks[idx];
              const resSap = origMat?.qtyReservedSap ?? (origMat?.stockType === 'STOK' ? (origMat?.qtyReserved || 0) : 0);
              const prevTakenSap = origMat?.qtyTakenSap ?? prevRecorded;
              const nextTakenSap = Math.max(0, prevTakenSap - unusedDelta);
              const prevPendingAlloc = (targetWo.isHold || origMat?.isHold) ? 0 : Math.max(0, resSap - prevTakenSap);
              const nextPendingAlloc = (targetWo.isHold || origMat?.isHold) ? 0 : Math.max(0, resSap - nextTakenSap);
              const alokDelta = nextPendingAlloc - prevPendingAlloc;

              const nextFisik = Math.max(0, st.qtyFisik + unusedDelta);
              const nextAlok = Math.max(0, st.qtyAlokasi + alokDelta);
              const nextSisa = Math.max(0, nextFisik - nextAlok);
              updatedStocks[idx] = {
                ...st,
                qtyFisik: nextFisik,
                qtyAlokasi: nextAlok,
                qtySisa: nextSisa,
                status: calcStockStatus(nextSisa),
                lastUpdatedAt: nowStr,
              };
            }
          }
        }
      }

      // 1. Update status & item fisik pada transaksi vendorPickupTransactions
      const updatedPickupTxs = state.vendorPickupTransactions.map((tx) => {
        if (tx.woId === woId && (!targetSjNo || tx.suratJalanNumber === targetSjNo)) {
          const updatedTxItems = (tx.items || []).map((it) => {
            const match = verifiedMaterials.find((v) => v.material === it.material);
            if (!match) return it;
            const delta = match.qtyTaken - it.qtyTakenCurrent;
            return {
              ...it,
              qtyTakenCurrent: match.qtyTaken,
              totalTakenAccumulated: Math.max(0, (it.totalTakenAccumulated || 0) + delta),
            };
          });
          return {
            ...tx,
            items: updatedTxItems,
            status: (hasSelisih ? 'ADA_SELISIH' : 'SESUAI') as 'ADA_SELISIH' | 'SESUAI',
            verifiedAt: nowStr,
            verifiedBy: verifierName,
            verificationNotes: notes,
          };
        }
        return tx;
      });

      // 2. Update status pada workOrders
      const updatedWos = state.workOrders.map((w) => {
        if (w.id !== woId) return w;

        // Gabungkan list Surat Jalan dari suratJalanList & vendorPickupTransactions yang ada
        const woPickupTxs = updatedPickupTxs.filter((tx) => tx.woId === woId);
        const existingList = w.suratJalanList || [];

        const allKnownSjNos = Array.from(new Set([
          ...existingList.map((s) => s.suratJalanNumber),
          ...woPickupTxs.map((t) => t.suratJalanNumber),
          ...(w.suratJalanNumber ? [w.suratJalanNumber] : []),
          ...(targetSjNo ? [targetSjNo] : []),
        ])).filter(Boolean);

        const updatedSjList = allKnownSjNos.map((sjNo) => {
          const matchedExisting = existingList.find((s) => s.suratJalanNumber === sjNo);
          const matchedTx = woPickupTxs.find((t) => t.suratJalanNumber === sjNo);
          const isTarget = sjNo === targetSjNo;

          const currentStatus = isTarget
            ? ((hasSelisih ? 'ADA_SELISIH' : 'SESUAI') as 'ADA_SELISIH' | 'SESUAI')
            : (matchedExisting?.status || matchedTx?.status || 'BELUM_DIPERIKSA');

          const prevItems = matchedExisting?.items || matchedTx?.items?.map((it) => ({
            material: it.material,
            qtyTaken: it.qtyTakenCurrent,
            qtyVendorClaim: it.qtyTakenCurrent,
          }));
          const prevClaimMap = new Map(
            (prevItems || []).map((pi) => [pi.material, pi.qtyVendorClaim ?? pi.qtyTaken])
          );
          const updatedSjItems = isTarget
            ? verifiedMaterials
                .filter((v) => (v.qtyVendorClaim || 0) > 0 || v.qtyTaken > 0)
                .map((v) => ({
                  material: v.material,
                  qtyTaken: v.qtyTaken,
                  qtyVendorClaim: v.qtyVendorClaim ?? prevClaimMap.get(v.material) ?? v.qtyTaken,
                  note: v.note,
                }))
            : prevItems;

          return {
            suratJalanNumber: sjNo,
            suratJalanDate: matchedExisting?.suratJalanDate || matchedTx?.date || w.suratJalanDate || nowStr,
            channel: matchedExisting?.channel,
            reservationNumber: matchedExisting?.reservationNumber || matchedTx?.reservationNumber || w.reservationNumber,
            giNumber: matchedExisting?.giNumber || matchedTx?.giNumber || w.giNumber,
            photos: matchedExisting?.photos || matchedTx?.suratJalanPhotos || w.suratJalanPhotos || [],
            receiptPhotos: matchedExisting?.receiptPhotos || w.receiptPhotos || [],
            notes: matchedExisting?.notes || matchedTx?.notes || w.vendorReceiptNotes,
            items: updatedSjItems,
            status: currentStatus as 'BELUM_DIPERIKSA' | 'SESUAI' | 'ADA_SELISIH',
            verifiedAt: isTarget ? nowStr : (matchedExisting?.verifiedAt || matchedTx?.verifiedAt),
            verifiedBy: isTarget ? verifierName : (matchedExisting?.verifiedBy || matchedTx?.verifiedBy),
            verificationNotes: isTarget ? notes : (matchedExisting?.verificationNotes || matchedTx?.verificationNotes),
          };
        });

        // Hitung status verifikasi global WO
        const allVerified = updatedSjList.length > 0 && updatedSjList.every((sj) => sj.status === 'SESUAI');
        const allInspected = updatedSjList.length > 0 && updatedSjList.every((sj) => sj.status === 'SESUAI' || sj.status === 'ADA_SELISIH');
        const anySelisih = updatedSjList.some((sj) => sj.status === 'ADA_SELISIH');

        // Deteksi apakah SJ yang diverifikasi ini adalah jalur Non-SAP
        const targetSjObj = updatedSjList.find((s) => s.suratJalanNumber === targetSjNo);
        const isNonSapSj = Boolean(
          targetSjObj?.channel === 'NON_SAP' ||
          (targetSjObj?.reservationNumber && w.reservationNumberNonStock && targetSjObj.reservationNumber === w.reservationNumberNonStock) ||
          (targetSjNo && targetSjNo.toLowerCase().includes('nonsap'))
        );

        // Akumulasi qtyTaken secara idempoten (hindari double-delta saat re-verifikasi multi-SJ)
        const reconciledSjList = updatedSjList.map((sj) => {
          if (sj.suratJalanNumber !== targetSjNo) return sj;
          const updatedSjItems = (sj.items || []).map((it) => {
            const vMatch = verifiedMaterials.find((v) => v.material === it.material);
            return vMatch
              ? {
                  ...it,
                  qtyTaken: vMatch.qtyTaken,
                  qtyVendorClaim: it.qtyVendorClaim ?? vMatch.qtyVendorClaim ?? it.qtyTaken,
                }
              : it;
          });
          return { ...sj, items: updatedSjItems };
        });

        const updatedMats = (w.materials || []).map((m) => {
          const match = verifiedMaterials.find(
            (v) => v.material === m.material && ((v.qtyVendorClaim !== undefined ? v.qtyVendorClaim > 0 : false) || v.qtyTaken > 0)
          );
          if (match) {
            const claim = match.qtyVendorClaim !== undefined ? match.qtyVendorClaim : match.qtyTaken;
            const delta = match.qtyTaken - claim;
            const isItemSelisih = delta !== 0;

            const hasSjBreakdown = reconciledSjList.length > 0 && reconciledSjList.some((sj) => (sj.items || []).some((it) => it.material === m.material));
            const sumAcrossSj = reconciledSjList.reduce((acc, sj) => {
              const found = (sj.items || []).find((it) => it.material === m.material);
              return acc + (found ? Number(found.qtyTaken) || 0 : 0);
            }, 0);

            const newTotalTaken = reconciledSjList.length <= 1
              ? match.qtyTaken
              : hasSjBreakdown
              ? sumAcrossSj
              : Math.max(0, (m.qtyTaken || claim) + delta);

            let nextTakenSap = m.qtyTakenSap;
            let nextTakenNonSap = m.qtyTakenNonSap;
            if (hasSjBreakdown) {
              let sapSum = 0;
              let nonSapSum = 0;
              for (const sj of reconciledSjList) {
                const found = (sj.items || []).find((it) => it.material === m.material);
                if (!found) continue;
                const sjIsNonSap = Boolean(
                  sj.channel === 'NON_SAP' ||
                  (sj.reservationNumber && w.reservationNumberNonStock && sj.reservationNumber === w.reservationNumberNonStock) ||
                  (sj.suratJalanNumber && sj.suratJalanNumber.toLowerCase().includes('nonsap'))
                );
                if (sjIsNonSap) nonSapSum += Number(found.qtyTaken) || 0;
                else sapSum += Number(found.qtyTaken) || 0;
              }
              if (nextTakenSap !== undefined) nextTakenSap = sapSum;
              if (nextTakenNonSap !== undefined) nextTakenNonSap = nonSapSum;
            } else if (delta !== 0) {
              if (isNonSapSj && nextTakenNonSap !== undefined) {
                nextTakenNonSap = Math.max(0, nextTakenNonSap + delta);
              } else if (!isNonSapSj && nextTakenSap !== undefined) {
                nextTakenSap = Math.max(0, nextTakenSap + delta);
              }
            }

            return {
              ...m,
              isTaken: newTotalTaken > 0,
              qtyTaken: newTotalTaken,
              qtyTakenSap: nextTakenSap,
              qtyTakenNonSap: nextTakenNonSap,
              isVerified: newTotalTaken > 0,
              verificationNote: match.note || (isItemSelisih ? `Selisih fisik vs klaim SJ: ${match.qtyTaken} dari ${claim}` : 'Sesuai fisik Surat Jalan'),
            };
          }

          // Jika material tidak diambil pada SJ tahap ini tetapi sudah diambil pada SJ tahap sebelumnya:
          // bila seluruh SJ sudah diperiksa, pastikan isVerified = true
          if (allInspected && (m.qtyTaken || 0) > 0 && !m.isVerified) {
            return {
              ...m,
              isVerified: true,
              verificationNote: m.verificationNote || 'Sesuai fisik Surat Jalan',
            };
          }
          return m;
        });

        // Hitung progres pemenuhan material terhadap kebutuhan penuh WO (qtyAllocated / qtyReksis)
        const hasHeld = updatedMats.some((m) => m.isHold);
        const hasRemainingToTakeOrVerify = updatedMats.some((m) => {
          if (m.isHold) return true;
          if (!m.isVerified) return true;
          const fullReq = m.qtyAllocated || m.qtyReksis || 1;
          return (m.qtyTaken || 0) < fullReq;
        });

        // Apabila verifikasi batch ini SESUAI dan seluruh item non-hold sudah tercukupi penuh lintas semua SJ,
        // maka kekurangan dari SJ tahap sebelumnya telah lunas dipenuhi oleh SJ susulan -> selesaikan status ADA_SELISIH lama.
        const allMatsFulfilledQty = updatedMats.every((m) => {
          if (m.isHold) return true;
          const req = m.qtyReserved !== undefined ? m.qtyReserved : (m.qtyAllocated || m.qtyReksis || 0);
          return (m.qtyTaken || 0) >= req;
        });
        const resolvedSjList =
          !hasSelisih && allMatsFulfilledQty && reconciledSjList.some((s) => s.status === 'ADA_SELISIH')
            ? reconciledSjList.map((s) =>
                s.status === 'ADA_SELISIH'
                  ? {
                      ...s,
                      status: 'SESUAI' as const,
                      verificationNotes: s.verificationNotes
                        ? `${s.verificationNotes} (Kekurangan telah terpenuhi melalui SJ susulan)`
                        : 'Kekurangan telah terpenuhi melalui SJ susulan',
                    }
                  : s
              )
            : reconciledSjList;

        const finalAllVerified = resolvedSjList.length > 0 && resolvedSjList.every((sj) => sj.status === 'SESUAI');
        const finalAnySelisih = resolvedSjList.some((sj) => sj.status === 'ADA_SELISIH');
        const isAllCompleted = !hasRemainingToTakeOrVerify && !hasHeld && finalAllVerified;

        let matProgress = 0;
        if (updatedMats.length > 0) {
          const totalFulfillment = updatedMats.reduce((sum, m) => {
            if (m.isHold || !m.isVerified) return sum;
            const fullReq = m.qtyAllocated || m.qtyReksis || 1;
            const taken = m.qtyTaken || 0;
            return sum + (fullReq > 0 ? Math.min(1, taken / fullReq) : 0);
          }, 0);
          const calculatedMatProgress = Math.round((totalFulfillment / updatedMats.length) * 100);
          matProgress = isAllCompleted ? 100 : Math.min(99, calculatedMatProgress);
        }

        const hasJasa = (w.jasaItems || []).length > 0;
        const overallProgress = hasJasa ? Math.round(((matProgress + (w.progressJasa || 0)) / 2) * 100) / 100 : matProgress;
        const fallbackNonCloseout: Exclude<WorkOrderRecord['status'], 'Closeout'> =
          w.status === 'Closeout'
            ? (w.statusBeforeCloseout && w.statusBeforeCloseout !== 'Selesai' ? w.statusBeforeCloseout : 'Konstruksi')
            : (w.status === 'Selesai' ? 'Konstruksi' : w.status);
        const nextStatus: Exclude<WorkOrderRecord['status'], 'Closeout'> =
          w.status === 'Verifikasi SJ' && finalAllVerified ? 'Konstruksi' : fallbackNonCloseout;

        return {
          ...w,
          ...applyWoStatus(w, nextStatus),
          reservationStatus: isAllCompleted ? ('Selesai' as const) : w.reservationStatus,
          progress: overallProgress,
          progressMaterial: matProgress,
          milestones: {
            ...(w.milestones || { material: 0, konstruksi: 0, konduktor: 0, gardu: 0, komisioning: 0, energize: 0 }),
            material: matProgress,
          },
          sjVerificationStatus: finalAnySelisih ? ('ADA_SELISIH' as const) : finalAllVerified ? ('SESUAI' as const) : ('BELUM_DIPERIKSA' as const),
          sjVerifiedAt: nowStr,
          sjVerifiedBy: verifierName,
          sjVerificationNotes: notes,
          suratJalanList: resolvedSjList,
          materials: updatedMats,
        };
      });

      return {
        stocks: updatedStocks,
        workOrders: updatedWos,
        vendorPickupTransactions: updatedPickupTxs,
      };
    });
    get().addAudit(`Pengawas ${verifierName} memverifikasi fisik material Surat Jalan ${suratJalanNumber || ''} WO ${woId}`, woId, 'Menu Pengawas');
    get().showToast(`✓ Verifikasi material diterima untuk WO ${woId} berhasil disimpan.`);
  },

  updateWoGiInfo: (woId, giNumber, _giStatus, catatan, userInputBy, sjId) => {
    const isLockedByFinalSweeping = get().sweepings.some(
      (s) => s.status === 'DISETUJUI_GUDANG' && (s.woIds || []).includes(woId)
    );
    if (isLockedByFinalSweeping && get().currentRole !== 'Super Admin') {
      get().showToast(`🔒 Nomor GI WO ${woId} terkunci karena dokumen Sweeping sudah berstatus DISETUJUI_GUDANG.`);
      return;
    }
    const nowStr = new Date().toISOString();
    const trimmedGi = giNumber.trim();
    const actor = userInputBy || 'Admin Gudang UP3';
    let computedStatus: 'Sistem' | 'Non-Sistem' = trimmedGi ? 'Sistem' : 'Non-Sistem';

    set((state) => ({
      vendorPickupTransactions: state.vendorPickupTransactions.map((tx) =>
        tx.woId === woId && (!sjId || tx.suratJalanNumber === sjId)
          ? { ...tx, giNumber: trimmedGi || undefined }
          : tx
      ),
      workOrders: state.workOrders.map((w) => {
        if (w.id !== woId) return w;
        const hasSjList = Array.isArray(w.suratJalanList) && w.suratJalanList.length > 0;
        const targetSjNumber = sjId || (hasSjList ? w.suratJalanList![0].suratJalanNumber : undefined);
        const nextSjList =
          hasSjList && targetSjNumber
            ? w.suratJalanList!.map((sj) =>
                sj.suratJalanNumber === targetSjNumber
                  ? {
                      ...sj,
                      giNumber: trimmedGi || undefined,
                    }
                  : sj
              )
            : w.suratJalanList;

        const combinedGi =
          nextSjList && nextSjList.length > 0
            ? [...nextSjList]
                .reverse()
                .map((s) => s.giNumber?.trim())
                .filter(Boolean)
                .join(', ')
            : trimmedGi;

        const allSjComplete =
          nextSjList && nextSjList.length > 0
            ? nextSjList.every((s) => Boolean(s.giNumber?.trim()))
            : Boolean(trimmedGi);
        computedStatus = allSjComplete ? 'Sistem' : 'Non-Sistem';

        return {
          ...w,
          giNumber: combinedGi || undefined,
          giStatus: computedStatus,
          giCatatan: catatan,
          giInputDate: nowStr,
          giInputBy: actor,
          suratJalanList: nextSjList,
        };
      }),
    }));
    get().addAudit(
      `No. GI ${trimmedGi || '-'} (${computedStatus}) diperbarui untuk WO ${woId}${sjId ? ` (SJ ${sjId})` : ''}`,
      woId,
      'Mutasi Material'
    );
    get().showToast(
      trimmedGi
        ? `✓ Nomor Good Issue (${trimmedGi}) berhasil disimpan untuk WO ${woId}.`
        : `✓ Catatan Good Issue untuk WO ${woId} berhasil diperbarui.`
    );
  },

  vendorSubmitRealization: (woId, items, vendorNotes, slipReturNumber, slipReturDate, slipReturPhotos) => {
    const targetWo = get().workOrders.find((w) => w.id === woId);
    if (!targetWo) return false;
    if (targetWo.returStatus === 'RETUR_DISETUJUI') {
      get().showToast(`🔒 Retur TUG-10 WO ${woId} sudah disetujui Gudang dan stok fisik telah masuk — tidak dapat diajukan ulang.`);
      return false;
    }
    if (targetWo.sjVerificationStatus !== 'SESUAI') {
      get().showToast(`⚠️ Surat Jalan (TUG-9) harus diverifikasi SESUAI oleh Pengawas terlebih dahulu sebelum melaporkan realisasi / retur TUG-10.`);
      return false;
    }

    // Opsi 1 Gatekeeper: Progres Jasa wajib sudah diverifikasi Pengawas & Closeout terlebih dahulu
    const jasaGate = getTug10JasaGateStatus(targetWo);
    if (!jasaGate.ready) {
      get().showToast(`🔒 ${jasaGate.reason || 'Progres Jasa wajib disahkan & Closeout oleh Pengawas terlebih dahulu.'}`);
      return false;
    }

    const takenMats = (targetWo.materials || []).filter((m) => (m.qtyTaken || 0) > 0);
    if (takenMats.length === 0) {
      get().showToast(`⚠️ Belum ada material yang diambil (TUG-9) pada WO ${woId}.`);
      return false;
    }

    // Opsi 1 Full Auto-Lock: Abaikan angka manual, hitung paksa dari Progres Jasa yang sudah disahkan
    const autoRows = computeAutoMaterialRealizationFromJasa(targetWo);
    const autoMap = new Map(autoRows.map((r) => [r.material, r]));
    const hasAnyReturned = autoRows.some((r) => r.qtyReturned > 0);

    if (hasAnyReturned && !(slipReturNumber || targetWo.slipReturNumber || '').trim()) {
      get().showToast('⚠️ Nomor Slip Retur (TUG-10) wajib diisi untuk sisa material yang dikembalikan ke gudang.');
      return false;
    }

    const nowStr = new Date().toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });

    set((state) => ({
      workOrders: state.workOrders.map((w) => {
        if (w.id !== woId) return w;
        const updatedMats = (w.materials || []).map((m) => {
          const taken = m.qtyTaken || 0;
          if (taken <= 0) {
            return {
              ...m,
              qtyInstalled: 0,
              qtyReturned: 0,
            };
          }
          const auto = autoMap.get(m.material);
          const inputNote = items.find((it) => it.material === m.material)?.notes;
          if (auto) {
            return {
              ...m,
              qtyInstalled: auto.qtyInstalled,
              qtyReturned: auto.qtyReturned,
              vendorNotes: inputNote || auto.notes,
            };
          }
          return m;
        });

        return {
          ...w,
          vendorRealizationSubmitted: true,
          vendorRealizationDate: nowStr,
          vendorRealizationNotes: vendorNotes,
          pengawasRealizationVerified: false,
          pengawasRealizationVerifiedAt: undefined,
          slipReturNumber: hasAnyReturned ? (slipReturNumber || w.slipReturNumber) : undefined,
          slipReturDate: hasAnyReturned ? (slipReturDate || nowStr) : undefined,
          slipReturPhotos: hasAnyReturned ? (slipReturPhotos || w.slipReturPhotos) : [],
          returStatus: hasAnyReturned ? ('MENUNGGU_VERIFIKASI_PENGAWAS' as const) : undefined,
          returRejectedAt: undefined,
          returRejectedBy: undefined,
          returRejectionReason: undefined,
          materials: updatedMats,
        };
      }),
    }));
    get().addAudit(`Vendor mengirim konfirmasi realisasi material terpasang & retur untuk WO ${woId}${hasAnyReturned ? ` (Slip Retur: ${slipReturNumber || '-'})` : ''}`, woId, 'Menu Vendor');
    get().showToast(
      `✓ Realisasi material berhasil dikirim dan menunggu pengesahan Pengawas.${hasAnyReturned ? ' Slip Retur TUG-10 akan diteruskan ke Gudang setelah disahkan Pengawas.' : ''}`
    );
    return true;
  },

  adminGudangApproveRetur: (woId, adminName, notes, returGiNumber, itemDecisions) => {
    const existingWo = get().workOrders.find((w) => w.id === woId);
    if (!existingWo) return;
    if (existingWo.returStatus === 'RETUR_DISETUJUI') {
      get().showToast(`ℹ️ Retur material WO ${woId} sudah pernah disetujui sebelumnya.`);
      return;
    }
    if (existingWo.returStatus === 'MENUNGGU_VERIFIKASI_PENGAWAS' || !existingWo.pengawasRealizationVerified) {
      get().showToast(`⚠️ Retur TUG-10 WO ${woId} harus diverifikasi & disahkan oleh Pengawas Lapangan terlebih dahulu sebelum diterima Gudang.`);
      return;
    }
    if (existingWo.returStatus !== 'MENUNGGU_VERIFIKASI_GUDANG') {
      get().showToast(`⚠️ Tidak ada pengajuan retur aktif yang siap disetujui untuk WO ${woId}.`);
      return;
    }
    const trimmedReturGi = (returGiNumber || existingWo.returGiNumber || '').trim();
    const nowStr = new Date().toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
    set((state) => {
      const targetWo = state.workOrders.find((w) => w.id === woId);
      if (!targetWo || targetWo.returStatus !== 'MENUNGGU_VERIFIKASI_GUDANG') return state;

      const decisionMap = new Map(
        (itemDecisions || []).map((d) => [d.material.trim().toLowerCase(), d])
      );

      // Tambah stok fisik gudang HANYA sebesar porsi material jalur SAP yang diterima layak (maksimal sebesar qtyTakenSap)
      const returnedItems = (targetWo.materials || []).filter((m) => (m.qtyReturned || 0) > 0);
      const updatedStocks = [...state.stocks];
      for (const matchItem of returnedItems) {
        const isTiang =
          (matchItem.kategori || '').toUpperCase().includes('TIANG') ||
          matchItem.material.toLowerCase().includes('pole;concrete') ||
          matchItem.material.toLowerCase().startsWith('tiang beton') ||
          (matchItem.material.toLowerCase().includes('tiang') && !matchItem.material.toLowerCase().includes('serandang')) ||
          Boolean(matchItem.kode && matchItem.kode.toLowerCase().includes('tng'));
        const maxSapTaken = matchItem.qtyTakenSap !== undefined
          ? matchItem.qtyTakenSap
          : (matchItem.stockType === 'NON_STOK' || isTiang ? 0 : (matchItem.qtyTaken || 0));
        const dec = decisionMap.get(matchItem.material.trim().toLowerCase());
        const reportedRet = Number(matchItem.qtyReturned) || 0;
        const acceptedRet = dec
          ? Math.max(0, Math.min(reportedRet, Number(dec.qtyAccepted) || 0))
          : reportedRet;
        const addedQty = Math.max(0, Math.min(acceptedRet, maxSapTaken));
        if (addedQty <= 0) continue;

        const idx = findMatchingStockIndex(updatedStocks, state.materialCodeMap, matchItem);
        if (idx >= 0) {
          const stock = updatedStocks[idx];
          const nextFisik = stock.qtyFisik + addedQty;
          const nextSisa = Math.max(0, nextFisik - stock.qtyAlokasi);
          updatedStocks[idx] = {
            ...stock,
            qtyFisik: nextFisik,
            qtySisa: nextSisa,
            status: calcStockStatus(nextSisa),
            lastUpdatedAt: nowStr,
          };
        }
      }

      const updatedWorkOrders = state.workOrders.map((w) => {
        if (w.id !== woId) return w;
        const isProgressComplete = (w.progress || 0) >= 100 || (w.progressJasa || 0) >= 100;
        const currentNonCloseout: Exclude<WorkOrderRecord['status'], 'Closeout'> =
          w.status === 'Closeout' ? (w.statusBeforeCloseout || 'Konstruksi') : w.status;
        const nextStatus = isProgressComplete ? ('Selesai' as const) : currentNonCloseout;
        return {
          ...w,
          ...applyWoStatus(w, nextStatus),
          returStatus: 'RETUR_DISETUJUI' as const,
          returGiNumber: trimmedReturGi || w.returGiNumber,
          returApprovedAt: nowStr,
          returApprovedBy: adminName,
          returNotes: notes,
          materials: (w.materials || []).map((m) => {
            if ((m.qtyReturned || 0) <= 0) return m;
            const dec = decisionMap.get(m.material.trim().toLowerCase());
            const reported = Number(m.qtyReturned) || 0;
            const accepted = dec
              ? Math.max(0, Math.min(reported, Number(dec.qtyAccepted) || 0))
              : reported;
            return {
              ...m,
              qtyReturnedAccepted: accepted,
              returConditionNote: dec?.conditionNote?.trim() || m.returConditionNote,
            };
          }),
        };
      });

      const syncDaftungs = (daftungsList: DaftungRecord[], wosList: WorkOrderRecord[]): DaftungRecord[] =>
        daftungsList.map((d) => {
          const relApproved = wosList.filter(
            (w) =>
              w.approvalStatus === 'APPROVED' &&
              (w.daftungId === d.id || (!!d.surveyId && (w.daftungId === d.surveyId || w.surveyId === d.surveyId)))
          );
          if (relApproved.length > 0 && relApproved.every((w) => isWoSelesaiOpsiA(w))) {
            return { ...d, status: 'Selesai' as const };
          }
          return d;
        });

      return {
        stocks: updatedStocks,
        workOrders: updatedWorkOrders,
        daftungs: syncDaftungs(state.daftungs, updatedWorkOrders),
      };
    });
    get().addAudit(
      `Admin Gudang (${adminName}) menyetujui pengembalian fisik material WO ${woId}${trimmedReturGi ? ` (No. GI Retur: ${trimmedReturGi})` : ''}. Stok gudang bertambah.`,
      woId,
      'Gudang & Persediaan'
    );
    get().showToast(`✓ Retur fisik material WO ${woId} disetujui${trimmedReturGi ? ` (GI: ${trimmedReturGi})` : ''}. Stok fisik gudang berhasil ditambah.`);
  },

  updateWoReturGiInfo: (woId, returGiNumber, userInputBy) => {
    const isLockedByFinalSweeping = get().sweepings.some(
      (s) => s.status === 'DISETUJUI_GUDANG' && (s.woIds || []).includes(woId)
    );
    if (isLockedByFinalSweeping && get().currentRole !== 'Super Admin') {
      get().showToast(`🔒 Nomor GI Retur WO ${woId} terkunci karena dokumen Sweeping sudah berstatus DISETUJUI_GUDANG.`);
      return;
    }
    const trimmed = returGiNumber.trim();
    const actor = userInputBy || 'Admin Gudang UP3';
    set((state) => ({
      workOrders: state.workOrders.map((w) =>
        w.id === woId
          ? {
              ...w,
              returGiNumber: trimmed || undefined,
            }
          : w
      ),
    }));
    get().addAudit(
      `${actor} memperbarui Nomor Good Issue (GI) Retur TUG-10 menjadi "${trimmed || '-'}" untuk WO ${woId}`,
      woId,
      'Mutasi Material'
    );
    get().showToast(`✓ Nomor Good Issue (GI) Retur untuk WO ${woId} berhasil disimpan.`);
  },

  adminGudangRejectRetur: (woId, adminName, reason) => {
    const existingWo = get().workOrders.find((w) => w.id === woId);
    if (!existingWo) return;
    if (existingWo.returStatus === 'RETUR_DISETUJUI') {
      get().showToast(`🔒 Retur WO ${woId} sudah disetujui dan stok telah masuk — tidak dapat ditolak surut.`);
      return;
    }
    const nowStr = new Date().toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
    set((state) => ({
      workOrders: state.workOrders.map((w) => {
        if (w.id !== woId) return w;
        return {
          ...w,
          vendorRealizationSubmitted: false,
          pengawasRealizationVerified: false,
          returStatus: 'RETUR_DITOLAK' as const,
          returRejectedAt: nowStr,
          returRejectedBy: adminName,
          returRejectionReason: reason,
        };
      }),
    }));
    get().addAudit(`Admin Gudang (${adminName}) menolak retur material WO ${woId}: ${reason}`, woId, 'Gudang & Persediaan');
    get().showToast(`⚠️ Pengajuan retur WO ${woId} ditolak. Vendor dapat merevisi pengajuan TUG-10.`);
  },

  pengawasVerifyRealization: (woId, verifiedItems, notes, verifierName) => {
    const targetWo = get().workOrders.find((w) => w.id === woId);
    if (!targetWo) return;
    if (targetWo.returStatus === 'RETUR_DISETUJUI') {
      get().showToast(`ℹ️ Retur material WO ${woId} sudah disetujui Gudang — data realisasi terkunci.`);
      return;
    }
    if (targetWo.returStatus === 'RETUR_DITOLAK') {
      get().showToast(`⚠️ Retur WO ${woId} ditolak Admin Gudang. Minta Vendor merevisi & mengajukan ulang TUG-10 terlebih dahulu.`);
      return;
    }
    if (!targetWo.vendorRealizationSubmitted) {
      get().showToast(`⚠️ Vendor belum mengajukan laporan Realisasi & Retur (TUG-10) untuk WO ${woId}.`);
      return;
    }
    if (targetWo.sjVerificationStatus !== 'SESUAI') {
      get().showToast(`⚠️ Verifikasi Surat Jalan (TUG-9) harus berstatus SESUAI sebelum mengesahkan realisasi material.`);
      return;
    }

    const jasaGate = getTug10JasaGateStatus(targetWo);
    if (!jasaGate.ready) {
      get().showToast(`🔒 ${jasaGate.reason || 'Progres Jasa wajib disahkan terlebih dahulu sebelum mengesahkan realisasi TUG-10.'}`);
      return;
    }

    // Opsi 1 Full Auto-Lock: Pastikan pengesahan Pengawas juga selalu terkunci mengikuti Progres Jasa
    const autoRows = computeAutoMaterialRealizationFromJasa(targetWo);
    const autoMap = new Map(autoRows.map((r) => [r.material, r]));

    const nowStr = new Date().toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
    let finalHasRetur = false;
    set((state) => {
      const updatedWos = state.workOrders.map((w) => {
        if (w.id !== woId) return w;
        let hasRetur = false;
        const updatedMats = (w.materials || []).map((m) => {
          const taken = m.qtyTaken || 0;
          if (taken <= 0) {
            return {
              ...m,
              qtyInstalled: 0,
              qtyReturned: 0,
            };
          }
          const auto = autoMap.get(m.material);
          const matchNote = verifiedItems.find((it) => it.material === m.material)?.verificationNote;
          if (auto) {
            if (auto.qtyReturned > 0) hasRetur = true;
            return {
              ...m,
              qtyInstalled: auto.qtyInstalled,
              qtyReturned: auto.qtyReturned,
              isVerified: true,
              verificationNote: matchNote || (auto.qtyReturned > 0 ? `Retur gudang (Auto Jasa): ${auto.qtyReturned} ${m.unit}` : 'Terpasang 100% (Auto Jasa)'),
            };
          }
          if ((m.qtyReturned || 0) > 0) hasRetur = true;
          return m;
        });

        finalHasRetur = hasRetur;

        const nextBase = {
          ...w,
          pengawasRealizationVerified: true,
          pengawasRealizationVerifiedAt: nowStr,
          pengawasRealizationVerifiedBy: verifierName,
          pengawasRealizationNotes: notes,
          returStatus: hasRetur ? ('MENUNGGU_VERIFIKASI_GUDANG' as const) : undefined,
          returRejectionReason: undefined,
          slipReturNumber: hasRetur ? w.slipReturNumber : undefined,
          slipReturDate: hasRetur ? w.slipReturDate : undefined,
          slipReturPhotos: hasRetur ? w.slipReturPhotos : [],
          materials: updatedMats,
        };
        if (!hasRetur && isWoSelesaiOpsiA(nextBase)) {
          return { ...nextBase, ...applyWoStatus(nextBase, 'Selesai') };
        }
        return nextBase;
      });

      const updatedDaftungs = state.daftungs.map((d) => {
        const relApproved = updatedWos.filter(
          (w) =>
            w.approvalStatus === 'APPROVED' &&
            (w.daftungId === d.id || (!!d.surveyId && (w.daftungId === d.surveyId || w.surveyId === d.surveyId)))
        );
        if (relApproved.length > 0 && relApproved.every((w) => isWoSelesaiOpsiA(w))) {
          return { ...d, status: 'Selesai' as const };
        }
        return d;
      });

      return { workOrders: updatedWos, daftungs: updatedDaftungs };
    });
    get().addAudit(`Pengawas ${verifierName} mengesahkan realisasi material & retur WO ${woId}`, woId, 'Menu Pengawas');
    get().showToast(
      finalHasRetur
        ? `✓ Realisasi & Slip Retur TUG-10 WO ${woId} disahkan Pengawas dan diteruskan ke Admin Gudang.`
        : `✓ Realisasi material terpasang 100% (Nihil Retur) WO ${woId} berhasil disahkan Pengawas.`
    );
  },

  toggleMaterialTaken: (woId, materialName, isTaken) => {
    const nowStr = new Date().toLocaleString('id-ID', { dateStyle: 'short', timeStyle: 'short' });
    set((state) => {
      const updatedWos = state.workOrders.map((w) => {
        if (w.id !== woId) return w;
        const updatedMats = (w.materials || []).map((m) => {
          if (m.material === materialName) {
            return {
              ...m,
              isTaken,
              takenAt: isTaken ? nowStr : undefined,
              qtyTaken: isTaken ? (m.qtyAllocated || m.qtyReksis) : 0,
            };
          }
          return m;
        });

        const totalMats = updatedMats.length;
        const takenMats = updatedMats.filter((m) => m.isTaken).length;

        let newReservationStatus = w.reservationStatus;
        if (takenMats === 0) {
          newReservationStatus = 'Siap Ambil';
        } else if (takenMats === totalMats) {
          newReservationStatus = 'Selesai';
        } else {
          newReservationStatus = 'Reservasi Sebagian';
        }

        return {
          ...w,
          materials: updatedMats,
          reservationStatus: newReservationStatus,
        };
      });

      return { workOrders: updatedWos };
    });
  },

  uploadSuratJalan: (woId, sjNumber, photoUrl) => {
    const nowStr = new Date().toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
    set((state) => ({
      workOrders: state.workOrders.map((w) => {
        if (w.id === woId) {
          return {
            ...w,
            suratJalanNumber: sjNumber,
            suratJalanPhoto: photoUrl || undefined,
            suratJalanDate: nowStr,
            reservationStatus: 'Selesai' as const,
          };
        }
        return w;
      }),
    }));
    get().addAudit(`Vendor mengupload Surat Jalan ${sjNumber} untuk WO ${woId}`, woId, 'Pengambilan Material');
    get().showToast(`✓ Surat Jalan ${sjNumber} berhasil diupload. Siap diverifikasi Pengawas.`);
  },

  verifySuratJalan: (woId, verifiedMaterials, generalNotes, verifierName) => {
    const nowStr = new Date().toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
    set((state) => {
      let hasDiscrepancy = false;
      let totalReturned = 0;

      const updatedWos = state.workOrders.map((w) => {
        if (w.id !== woId) return w;

        const updatedMats = (w.materials || []).map((m) => {
          const match = verifiedMaterials.find((v) => v.material === m.material);
          if (match) {
            const taken = m.qtyTaken || m.qtyAllocated || m.qtyReksis;
            const diff = taken - (match.qtyInstalled + match.qtyReturned);
            if (diff !== 0) hasDiscrepancy = true;
            if (match.qtyReturned > 0) totalReturned += match.qtyReturned;

            return {
              ...m,
              qtyInstalled: match.qtyInstalled,
              qtyReturned: match.qtyReturned,
              isVerified: true,
              verificationNote: match.verificationNote,
            };
          }
          return m;
        });

        let newStatus: 'SESUAI' | 'ADA_SELISIH' | 'RETUR_GUDANG' = 'SESUAI';
        if (hasDiscrepancy) {
          newStatus = 'ADA_SELISIH';
        } else if (totalReturned > 0) {
          newStatus = 'RETUR_GUDANG';
        }

        return {
          ...w,
          ...applyWoStatus(w, 'Verifikasi SJ'),
          sjVerificationStatus: newStatus,
          sjVerifiedAt: nowStr,
          sjVerifiedBy: verifierName || 'Hasian Sitorus (TC Lola Konstruksi)',
          sjVerificationNotes: generalNotes,
          materials: updatedMats,
        };
      });

      return { workOrders: updatedWos };
    });

    get().addAudit(`Pengawas memverifikasi Surat Jalan WO ${woId}`, woId, 'Verifikasi Surat Jalan');
    get().showToast(`✓ Verifikasi Surat Jalan ${woId} berhasil disimpan`);
  },

  deleteWorkOrder: (id) => {
    const target = get().workOrders.find((w) => w.id === id);
    if (!target) return;

    // 1. Hanya Super Admin, Admin WO, dan Admin Daftung yang berwenang menghapus WO
    const role = get().currentRole;
    if (role !== 'Super Admin' && role !== 'Admin WO' && role !== 'Admin Daftung') {
      get().showToast(`⚠️ Role ${role} tidak memiliki otoritas untuk menghapus Work Order.`);
      return;
    }

    // 2. Proteksi jika material sudah diambil (qtyTaken > 0)
    const hasTaken = (target.materials || []).some((m) => (m.qtyTaken || 0) > 0);
    if (hasTaken) {
      get().showToast(`⚠️ Tidak dapat menghapus WO ${id}: Material sudah diambil oleh vendor (TUG-9). Batalkan via Sweeping/Retur.`);
      return;
    }

    // 3. Proteksi jika Surat Jalan resmi sudah terbit
    if (target.suratJalanNumber || (target.suratJalanList && target.suratJalanList.length > 0)) {
      get().showToast(`⚠️ Tidak dapat menghapus WO ${id}: Surat Jalan sudah terbit dan tercatat di Gudang.`);
      return;
    }

    // 4. Proteksi jika status sudah Closeout
    if (target.status === 'Closeout' || target.progressJasaLocked) {
      get().showToast(`⚠️ Tidak dapat menghapus WO ${id}: Work Order sudah Closeout dan terkunci permanen untuk audit.`);
      return;
    }

    set((state) => {
      const remainingWos = state.workOrders.filter((w) => w.id !== id);
      const remainingResTx = state.reservationTransactions.filter((t) => t.woId !== id);
      // Lepaskan alokasi stok SAP bila WO sempat direservasi namun belum diambil (abaikan item/WO yang sudah di-HOLD karena alokasi sudah dilepas)
      const updatedStocks = [...state.stocks];
      if (!target.isHold) {
        for (const m of target.materials || []) {
          if (m.isHold) continue;
          const resSap = m.qtyReservedSap ?? (m.stockType === 'STOK' ? (m.qtyReserved || 0) : 0);
          const pendingSap = Math.max(0, resSap - (m.qtyTakenSap || 0));
          if (pendingSap <= 0) continue;
          const idx = findMatchingStockIndex(updatedStocks, state.materialCodeMap, m);
          if (idx >= 0) {
            const st = updatedStocks[idx];
            const nextAlok = Math.max(0, st.qtyAlokasi - pendingSap);
            const nextSisa = Math.max(0, st.qtyFisik - nextAlok);
            updatedStocks[idx] = {
              ...st,
              qtyAlokasi: nextAlok,
              qtySisa: nextSisa,
              status: calcStockStatus(nextSisa),
            };
          }
        }
      }
      // Sinkronkan status Daftung bila semua WO miliknya telah terhapus
      const updatedDaftungs = state.daftungs.map((d) => {
        const isLinked =
          d.id === target.daftungId ||
          (!!target.surveyId && d.surveyId === target.surveyId);
        if (!isLinked) return d;
        const stillHasWo = remainingWos.some(
          (w) => w.daftungId === d.id || (!!d.surveyId && (w.surveyId === d.surveyId || w.daftungId === d.surveyId))
        );
        if (!stillHasWo) {
          return { ...d, status: 'Siap Apply' as const, woIssued: 'Belum dibuat' };
        }
        return d;
      });
      return {
        workOrders: remainingWos,
        reservationTransactions: remainingResTx,
        stocks: updatedStocks,
        daftungs: updatedDaftungs,
      };
    });
    get().addAudit(`Hapus Work Order ${id}`, id, 'Work Order');
    get().showToast(`✓ Work Order ${id} berhasil dihapus`);
  },

  forceDeleteWorkOrder: (id) => {
    const target = get().workOrders.find((w) => w.id === id);
    if (!target) return;
    if (get().currentRole !== 'Super Admin') {
      get().showToast('⚠️ Hapus paksa Work Order hanya dapat dilakukan oleh Super Admin.');
      return;
    }
    const nowStr = new Date().toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
    let removedSweepings = 0;
    let removedPickups = 0;

    set((state) => {
      const updatedStocks = [...state.stocks];
      const returApproved = target.returStatus === 'RETUR_DISETUJUI';

      for (const m of target.materials || []) {
        const isTiang =
          (m.kategori || '').toUpperCase().includes('TIANG') ||
          m.material.toLowerCase().includes('pole;concrete') ||
          m.material.toLowerCase().startsWith('tiang beton') ||
          (m.material.toLowerCase().includes('tiang') && !m.material.toLowerCase().includes('serandang')) ||
          Boolean(m.kode && m.kode.toLowerCase().includes('tng'));
        const isSapStock = m.stockType !== 'NON_STOK' && !isTiang;
        const resSap = m.qtyReservedSap ?? (m.stockType === 'STOK' ? m.qtyReserved || 0 : 0);
        const sapTaken = m.qtyTakenSap !== undefined ? m.qtyTakenSap : isSapStock ? m.qtyTaken || 0 : 0;
        // Retur yang sudah disetujui Gudang sudah menambah stok fisik -> jangan dikembalikan dua kali
        const sapReturnedToStock = returApproved ? Math.max(0, Math.min(m.qtyReturned || 0, sapTaken)) : 0;
        const fisikBack = Math.max(0, sapTaken - sapReturnedToStock);
        const alokasiRelease = (target.isHold || m.isHold) ? 0 : Math.max(0, resSap - sapTaken);
        if (fisikBack <= 0 && alokasiRelease <= 0) continue;

        const idx = findMatchingStockIndex(updatedStocks, state.materialCodeMap, m);
        if (idx < 0) continue;
        const st = updatedStocks[idx];
        const nextFisik = st.qtyFisik + fisikBack;
        const nextAlok = Math.max(0, st.qtyAlokasi - alokasiRelease);
        const nextSisa = Math.max(0, nextFisik - nextAlok);
        updatedStocks[idx] = {
          ...st,
          qtyFisik: nextFisik,
          qtyAlokasi: nextAlok,
          qtySisa: nextSisa,
          status: calcStockStatus(nextSisa),
          lastUpdatedAt: nowStr,
        };
      }

      const remainingWos = state.workOrders.filter((w) => w.id !== id);
      const remainingPickups = state.vendorPickupTransactions.filter((t) => t.woId !== id);
      removedPickups = state.vendorPickupTransactions.length - remainingPickups.length;
      const remainingSweepings = state.sweepings.filter((s) => !(s.woIds || []).includes(id));
      removedSweepings = state.sweepings.length - remainingSweepings.length;

      const updatedDaftungs = state.daftungs.map((d) => {
        const isLinked = d.id === target.daftungId || (!!target.surveyId && d.surveyId === target.surveyId);
        if (!isLinked) return d;
        const stillHasWo = remainingWos.some(
          (w) => w.daftungId === d.id || (!!d.surveyId && (w.surveyId === d.surveyId || w.daftungId === d.surveyId))
        );
        return stillHasWo ? d : { ...d, status: 'Siap Apply' as const, woIssued: 'Belum dibuat' };
      });

      return {
        workOrders: remainingWos,
        reservationTransactions: state.reservationTransactions.filter((t) => t.woId !== id),
        vendorPickupTransactions: remainingPickups,
        sweepings: remainingSweepings,
        stocks: updatedStocks,
        daftungs: updatedDaftungs,
      };
    });

    get().addAudit(
      `HAPUS PAKSA Work Order ${id} oleh Super Admin (ikut terhapus: ${removedPickups} transaksi pengambilan, ${removedSweepings} dokumen sweeping; stok gudang dikembalikan)`,
      id,
      'Maintenance Data'
    );
    get().showToast(`✓ Work Order ${id} beserta transaksi terkait berhasil dihapus & stok gudang dikembalikan`);
  },

  cleanupDuplicateSuratJalan: (woId?: string) => {
    set((state) => {
      const targetWos = woId ? state.workOrders.filter((w) => w.id === woId) : state.workOrders;
      const targetIds = new Set(targetWos.map((w) => w.id));

      const cleanedWos = state.workOrders.map((w) => {
        if (!targetIds.has(w.id)) return w;
        const sjList = w.suratJalanList || [];
        if (sjList.length <= 1) return w;

        // Hanya gabungkan dokumen dengan nomor Surat Jalan yang SAMA PERSIS (duplikat),
        // JANGAN pernah menghapus Surat Jalan bertahap (SJ #1, SJ #2, dst) yang berbeda nomor!
        const byNo = new Map<string, NonNullable<WorkOrderRecord['suratJalanList']>[number]>();
        for (const s of sjList) {
          const key = (s.suratJalanNumber || '').trim();
          if (!key) continue;
          const prev = byNo.get(key);
          if (!prev) {
            byNo.set(key, s);
          } else {
            const pickBetter = prev.status === 'SESUAI' ? prev : s.status === 'SESUAI' ? s : prev;
            byNo.set(key, {
              ...s,
              ...pickBetter,
              photos: (pickBetter.photos && pickBetter.photos.length > 0) ? pickBetter.photos : (prev.photos || s.photos || []),
              receiptPhotos: (pickBetter.receiptPhotos && pickBetter.receiptPhotos.length > 0) ? pickBetter.receiptPhotos : (prev.receiptPhotos || s.receiptPhotos || []),
              items: (pickBetter.items && pickBetter.items.length > 0) ? pickBetter.items : (prev.items || s.items),
            });
          }
        }

        const consolidatedList = Array.from(byNo.values());
        const primarySjNo = consolidatedList[0]?.suratJalanNumber || w.suratJalanNumber;

        return {
          ...w,
          suratJalanNumber: primarySjNo,
          suratJalanList: consolidatedList,
        };
      });

      // Deduplikasi vendorPickupTransactions hanya untuk pasangan (woId, suratJalanNumber) yang duplikat
      const seenTxKeys = new Set<string>();
      const cleanedTxs = state.vendorPickupTransactions.filter((tx) => {
        if (!targetIds.has(tx.woId)) return true;
        const key = `${tx.woId}::${(tx.suratJalanNumber || '').trim()}`;
        if (seenTxKeys.has(key)) return false;
        seenTxKeys.add(key);
        return true;
      });

      return {
        workOrders: cleanedWos,
        vendorPickupTransactions: cleanedTxs,
      };
    });
    get().showToast('✓ Dokumen Surat Jalan duplikat berhasil dirapikan tanpa menghapus riwayat pengambilan bertahap.');
  },


  stocks: SEED_STOCKS,

  materialCodeMap: SEED_MATERIAL_CODE_MAP,

  updateMaterialCodeMapping: (materialIdOrOldCode: string, newCode: string) => {
    set((state) => ({
      materialCodeMap: {
        ...state.materialCodeMap,
        [materialIdOrOldCode]: newCode,
      },
    }));
  },

  updateStock: (oldCode, updates) => {
    const { newCode, ...restUpdates } = updates;
    const targetNewCode = newCode ? newCode.trim() : (restUpdates.code ? restUpdates.code.trim() : oldCode);
    set((state) => {
      const newMap = { ...state.materialCodeMap };
      if (targetNewCode && targetNewCode !== oldCode) {
        newMap[oldCode] = targetNewCode;
      }
      return {
        materialCodeMap: newMap,
        stocks: state.stocks.map((s) => {
          if (s.code === oldCode) {
            const updated = { ...s, ...restUpdates, code: targetNewCode };
            const qtyFisik = updated.qtyFisik ?? s.qtyFisik;
            const qtySap = updated.qtySap !== undefined ? updated.qtySap : (s.qtySap ?? qtyFisik);
            const qtyMrwi = updated.qtyMrwi !== undefined ? updated.qtyMrwi : (s.qtyMrwi ?? 0);
            const qtyAlokasi = updated.qtyAlokasi ?? s.qtyAlokasi;
            const qtySisa = Math.max(0, qtyFisik - qtyAlokasi);
            const status: 'Aman' | 'Menipis' | 'Kritis' = qtySisa > 3 ? 'Aman' : (qtySisa > 0 ? 'Menipis' : 'Kritis');
            return { ...updated, qtyFisik, qtySap, qtyMrwi, qtyAlokasi, qtySisa, status };
          }
          return s;
        }),
      };
    });
    get().addAudit(`Update material gudang: ${oldCode}${targetNewCode !== oldCode ? ` -> ${targetNewCode}` : ''}`, targetNewCode, 'Stok Gudang');
    get().showToast(`✓ Nomor & Data Material ${targetNewCode} berhasil diperbarui di gudang & WO`);
  },

  addStock: (stock) => {
    const qtyFisik = stock.qtyFisik || 0;
    const qtySap = stock.qtySap !== undefined ? stock.qtySap : qtyFisik;
    const qtyMrwi = stock.qtyMrwi || 0;
    const qtyAlokasi = stock.qtyAlokasi || 0;
    const qtySisa = Math.max(0, qtyFisik - qtyAlokasi);
    const status: 'Aman' | 'Menipis' | 'Kritis' = qtySisa > 3 ? 'Aman' : (qtySisa > 0 ? 'Menipis' : 'Kritis');
    const newStock: StockMaterial = { ...stock, qtyFisik, qtySap, qtyMrwi, qtyAlokasi, qtySisa, status };
    set((state) => ({
      stocks: [newStock, ...state.stocks],
    }));
    get().addAudit(`Tambah material baru di gudang: ${stock.code}`, stock.code, 'Stok Gudang');
    get().showToast(`✓ Material ${stock.code} berhasil ditambahkan ke gudang`);
  },

  deleteStock: (code) => {
    set((state) => ({
      stocks: state.stocks.filter((s) => s.code !== code),
    }));
    get().addAudit(`Hapus material dari gudang: ${code}`, code, 'Stok Gudang');
    get().showToast(`✓ Material ${code} berhasil dihapus dari gudang`);
  },

  audits: SEED_AUDITS,

  addAudit: (activity, object, source) => {
    const user = get().currentRole;
    const time = new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
    set((state) => ({
      audits: [{ time: `Hari ini ${time}`, user, activity, object, source }, ...state.audits],
    }));
  },

  clearAudits: () => {
    set({ audits: [] });
    get().showToast('✓ Riwayat log aktivitas berhasil dibersihkan');
  },

  deleteAudit: (index) => {
    if (get().currentRole !== 'Super Admin') {
      get().showToast('⚠️ Hanya Super Admin yang dapat menghapus log aktivitas.');
      return;
    }
    set((state) => ({ audits: state.audits.filter((_, i) => i !== index) }));
    get().showToast('✓ Satu baris log aktivitas berhasil dihapus');
  },

  // Master KHS Custom Prices & Full CRUD Implementation
  customKhsPrices: SEED_KHS_PRICES,
  khsCatalogOverrides: SEED_KHS_OVERRIDES,
  updateKhsPrice: (id, newPrice, reason) => {
    const role = get().currentRole;
    if (role !== 'Super Admin' && role !== 'Admin WO' && role !== 'Admin Daftung') {
      get().showToast('⚠ Akses ditolak: hanya Super Admin, Admin WO, atau Admin Daftung yang dapat mengubah harga KHS.');
      return;
    }
    const nowStr = new Date().toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
    const actor = get().currentUser?.name || role;
    set((state) => ({
      customKhsPrices: {
        ...state.customKhsPrices,
        [id]: newPrice,
      },
      khsCatalogOverrides: state.khsCatalogOverrides.map((ov) =>
        ov.id === id ? { ...ov, hargaSatuan: newPrice, updatedBy: actor, updatedAt: nowStr } : ov
      ),
    }));
    get().addAudit(`Amandemen harga KHS item ${id} menjadi Rp ${newPrice.toLocaleString('id-ID')}${reason ? ` (${reason})` : ''}`, id, 'Master KHS');
    get().showToast(`✓ Harga KHS berhasil diperbarui menjadi Rp ${newPrice.toLocaleString('id-ID')}`);
  },
  upsertKhsOverride: (item, reason) => {
    const role = get().currentRole;
    if (role !== 'Super Admin' && role !== 'Admin WO' && role !== 'Admin Daftung') {
      get().showToast('⚠ Akses ditolak: hanya Super Admin, Admin WO, atau Admin Daftung yang dapat mengubah katalog KHS.');
      return false;
    }
    const nowStr = new Date().toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
    const actor = get().currentUser?.name || role;
    const entry: KhsCatalogOverrideRecord = {
      ...item,
      isActive: item.isActive !== false,
      updatedBy: actor,
      updatedAt: nowStr,
    };
    const isNewCustom = Boolean(entry.isCustom) && !get().khsCatalogOverrides.some((o) => o.id === entry.id);

    set((state) => {
      const idx = state.khsCatalogOverrides.findIndex((o) => o.id === entry.id);
      const nextOverrides = idx >= 0
        ? state.khsCatalogOverrides.map((o) => (o.id === entry.id ? entry : o))
        : [...state.khsCatalogOverrides, entry];
      return {
        khsCatalogOverrides: nextOverrides,
        customKhsPrices: {
          ...state.customKhsPrices,
          [entry.id]: entry.hargaSatuan,
        },
      };
    });

    get().addAudit(
      `${isNewCustom ? 'Tambah item KHS baru' : 'Perbarui item KHS'} "${entry.desc}" (${entry.paket.toUpperCase()} / ${entry.section}) @ Rp ${entry.hargaSatuan.toLocaleString('id-ID')}${reason ? ` — ${reason}` : ''}`,
      entry.id,
      'Master KHS'
    );
    get().showToast(
      isNewCustom
        ? `✓ Item KHS baru "${entry.desc}" berhasil ditambahkan.`
        : `✓ Item KHS "${entry.desc}" berhasil diperbarui.`
    );
    return true;
  },
  toggleKhsItemActive: (item) => {
    const role = get().currentRole;
    if (role !== 'Super Admin' && role !== 'Admin WO' && role !== 'Admin Daftung') {
      get().showToast('⚠ Akses ditolak: hanya Super Admin, Admin WO, atau Admin Daftung yang dapat mengubah status item KHS.');
      return false;
    }
    const nowStr = new Date().toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
    const actor = get().currentUser?.name || role;
    const nextActive = item.isActive === false;
    const entry: KhsCatalogOverrideRecord = {
      ...item,
      isActive: nextActive,
      updatedBy: actor,
      updatedAt: nowStr,
    };
    set((state) => {
      const idx = state.khsCatalogOverrides.findIndex((o) => o.id === entry.id);
      const nextOverrides = idx >= 0
        ? state.khsCatalogOverrides.map((o) => (o.id === entry.id ? entry : o))
        : [...state.khsCatalogOverrides, entry];
      return { khsCatalogOverrides: nextOverrides };
    });
    get().addAudit(
      `${nextActive ? 'Mengaktifkan kembali' : 'Menonaktifkan'} item KHS "${item.desc}"`,
      item.id,
      'Master KHS'
    );
    get().showToast(
      nextActive
        ? `✓ Item "${item.desc}" diaktifkan kembali.`
        : `✓ Item "${item.desc}" dinonaktifkan dari perhitungan RAB baru.`
    );
    return true;
  },
  deleteKhsItem: (id) => {
    const role = get().currentRole;
    if (role !== 'Super Admin' && role !== 'Admin WO' && role !== 'Admin Daftung') {
      get().showToast('⚠ Akses ditolak: hanya Super Admin, Admin WO, atau Admin Daftung yang dapat menghapus item KHS.');
      return false;
    }
    const existing = get().khsCatalogOverrides.find((o) => o.id === id);
    set((state) => {
      const copyPrices = { ...state.customKhsPrices };
      delete copyPrices[id];
      return {
        customKhsPrices: copyPrices,
        khsCatalogOverrides: state.khsCatalogOverrides.filter((o) => o.id !== id),
      };
    });
    get().addAudit(
      existing?.isCustom
        ? `Menghapus item KHS custom "${existing.desc}" (${id})`
        : `Mengembalikan item KHS ${id} ke standar awal`,
      id,
      'Master KHS'
    );
    get().showToast(
      existing?.isCustom
        ? `✓ Item KHS "${existing.desc}" berhasil dihapus permanen.`
        : `✓ Item KHS ${id} dikembalikan ke standar awal.`
    );
    return true;
  },
  bulkAdjustKhsPrices: ({ paket, entries, percent, tahunBerlaku, reason }) => {
    const role = get().currentRole;
    if (role !== 'Super Admin' && role !== 'Admin WO' && role !== 'Admin Daftung') {
      get().showToast('⚠ Akses ditolak: tidak berwenang melakukan penyesuaian massal KHS.');
      return 0;
    }
    if (entries.length === 0) return 0;
    const nowStr = new Date().toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
    const actor = get().currentUser?.name || role;
    const factor = 1 + percent / 100;

    set((state) => {
      const map = new Map<string, KhsCatalogOverrideRecord>(
        state.khsCatalogOverrides.map((o) => [o.id, o])
      );
      const nextPrices = { ...state.customKhsPrices };

      for (const item of entries) {
        const nextPrice = Math.max(0, Math.round(item.hargaSatuan * factor));
        const prev = map.get(item.id);
        map.set(item.id, {
          ...item,
          isCustom: prev?.isCustom ?? item.isCustom,
          isActive: prev?.isActive ?? item.isActive,
          hargaSatuan: nextPrice,
          tahunBerlaku: tahunBerlaku || prev?.tahunBerlaku || item.tahunBerlaku,
          updatedBy: actor,
          updatedAt: nowStr,
        });
        nextPrices[item.id] = nextPrice;
      }

      return {
        khsCatalogOverrides: Array.from(map.values()),
        customKhsPrices: nextPrices,
      };
    });

    get().addAudit(
      `Penyesuaian massal harga KHS (${paket.toUpperCase()}) sebesar ${percent >= 0 ? '+' : ''}${percent}% pada ${entries.length} item${reason ? ` (${reason})` : ''}`,
      `KHS-BULK-${paket.toUpperCase()}`,
      'Master KHS'
    );
    get().showToast(`✓ ${entries.length} item KHS berhasil disesuaikan (${percent >= 0 ? '+' : ''}${percent}%).`);
    return entries.length;
  },
  importKhsOverrides: (entries, reason) => {
    const role = get().currentRole;
    if (role !== 'Super Admin' && role !== 'Admin WO' && role !== 'Admin Daftung') {
      get().showToast('⚠ Akses ditolak: tidak berwenang import katalog KHS.');
      return 0;
    }
    if (entries.length === 0) return 0;
    const nowStr = new Date().toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
    const actor = get().currentUser?.name || role;

    set((state) => {
      const map = new Map<string, KhsCatalogOverrideRecord>(
        state.khsCatalogOverrides.map((o) => [o.id, o])
      );
      const nextPrices = { ...state.customKhsPrices };

      for (const item of entries) {
        map.set(item.id, {
          ...item,
          updatedBy: actor,
          updatedAt: nowStr,
        });
        nextPrices[item.id] = item.hargaSatuan;
      }

      return {
        khsCatalogOverrides: Array.from(map.values()),
        customKhsPrices: nextPrices,
      };
    });

    get().addAudit(
      `Import Excel Master KHS: ${entries.length} item diperbarui/ditambahkan${reason ? ` (${reason})` : ''}`,
      'KHS-EXCEL-IMPORT',
      'Master KHS'
    );
    get().showToast(`✓ Import Excel KHS selesai: ${entries.length} item berhasil disimpan.`);
    return entries.length;
  },
  resetKhsPrice: (id) => {
    const role = get().currentRole;
    if (role !== 'Super Admin' && role !== 'Admin WO' && role !== 'Admin Daftung') {
      get().showToast('⚠ Akses ditolak.');
      return;
    }
    set((state) => {
      const copy = { ...state.customKhsPrices };
      delete copy[id];
      return {
        customKhsPrices: copy,
        khsCatalogOverrides: state.khsCatalogOverrides.filter((o) => o.id !== id || o.isCustom),
      };
    });
    get().addAudit(`Reset item KHS ${id} ke standar awal`, id, 'Master KHS');
    get().showToast(`✓ Harga KHS item ${id} dikembalikan ke standar awal 2026`);
  },
  resetAllKhsPrices: () => {
    const role = get().currentRole;
    if (role !== 'Super Admin' && role !== 'Admin WO' && role !== 'Admin Daftung') {
      get().showToast('⚠ Akses ditolak.');
      return;
    }
    set({ customKhsPrices: {}, khsCatalogOverrides: [] });
    get().addAudit('Reset seluruh katalog KHS ke standar awal 2026', 'KHS-RESET-ALL', 'Master KHS');
    get().showToast('✓ Seluruh harga & penyesuaian KHS berhasil di-reset ke standar awal 2026');
  },

  // Master Vendors (Rekanan Jasa) & Kontrak Implementation
  vendors: SEED_VENDORS,

  addVendor: (vendor) => {
    const newId = `v-${Date.now().toString().slice(-5)}`;
    const created: VendorRecord = {
      ...vendor,
      id: newId,
      name: vendor.name.trim(),
    };
    set((state) => ({
      vendors: [created, ...state.vendors],
    }));
    get().addAudit(`Tambah Master Vendor Jasa: ${created.name}`, newId, 'Master Vendor');
    get().showToast(`✓ Vendor ${created.name} berhasil ditambahkan`);
    return created;
  },

  updateVendor: (id, updates) => {
    const existing = get().vendors.find((v) => v.id === id);
    const oldName = existing?.name?.trim() || '';
    const nextName = updates.name !== undefined ? updates.name.trim() : oldName;
    const renamed = Boolean(oldName && nextName && oldName !== nextName);

    set((state) => ({
      vendors: state.vendors.map((v) =>
        v.id === id ? { ...v, ...updates, name: nextName || v.name } : v
      ),
      // Sinkronisasi nama vendor secara otomatis agar tidak ada data yatim/inkonsisten
      ...(renamed
        ? {
            contracts: state.contracts.map((c) =>
              c.vendorId === id || c.vendorName.trim().toLowerCase() === oldName.toLowerCase()
                ? { ...c, vendorId: id, vendorName: nextName }
                : c
            ),
            workOrders: state.workOrders.map((w) =>
              (w.vendor || '').trim().toLowerCase() === oldName.toLowerCase()
                ? { ...w, vendor: nextName }
                : w
            ),
            reservationTransactions: state.reservationTransactions.map((tx) =>
              (tx.vendorName || '').trim().toLowerCase() === oldName.toLowerCase()
                ? { ...tx, vendorName: nextName }
                : tx
            ),
            vendorPickupTransactions: state.vendorPickupTransactions.map((tx) =>
              (tx.vendorName || '').trim().toLowerCase() === oldName.toLowerCase()
                ? { ...tx, vendorName: nextName }
                : tx
            ),
            sweepings: state.sweepings.map((swp) =>
              (swp.pelaksana || '').trim().toLowerCase() === oldName.toLowerCase()
                ? { ...swp, pelaksana: nextName }
                : swp
            ),
          }
        : {}),
    }));
    get().addAudit(
      renamed
        ? `Perbarui Master Vendor Jasa: ${oldName} → ${nextName} (tersinkron ke kontrak & WO)`
        : `Perbarui Master Vendor Jasa: ${nextName || id}`,
      id,
      'Master Vendor'
    );
    get().showToast(
      renamed
        ? `✓ Vendor diperbarui menjadi ${nextName} & disinkronkan ke kontrak/WO terkait`
        : `✓ Data vendor ${nextName} berhasil diperbarui`
    );
  },

  deleteVendor: (id) => {
    const target = get().vendors.find((v) => v.id === id);
    set((state) => ({
      vendors: state.vendors.filter((v) => v.id !== id),
    }));
    get().addAudit(`Hapus Master Vendor Jasa: ${target?.name || id}`, id, 'Master Vendor');
    get().showToast(`✓ Vendor ${target?.name || ''} berhasil dihapus`);
  },

  contracts: SEED_CONTRACTS,

  addContract: (contract) => {
    const newId = `c-${Date.now().toString().slice(-4)}`;
    const nilai = contract.nilaiKontrak || contract.totalPagu || 0;
    const used = 0;
    const sisa = contract.sisaPagu !== undefined ? contract.sisaPagu : nilai;
    set((state) => ({
      contracts: [
        {
          ...contract,
          id: newId,
          nilaiKontrak: nilai,
          totalPagu: nilai,
          usedPagu: used,
          sisaPagu: sisa,
          createdAt: new Date().toISOString().slice(0, 10),
        },
        ...state.contracts,
      ],
    }));
    get().addAudit(`Tambah Kontrak KHS No. ${contract.spkNumber}`, newId, 'Master Kontrak');
    get().showToast(`✓ Kontrak ${contract.spkNumber} berhasil ditambahkan`);
  },

  updateContract: (id, updates) => {
    set((state) => ({
      contracts: state.contracts.map((c) => {
        if (c.id === id) {
          const nilai = updates.nilaiKontrak !== undefined ? updates.nilaiKontrak : (updates.totalPagu !== undefined ? updates.totalPagu : (c.nilaiKontrak || c.totalPagu));
          const used = updates.usedPagu !== undefined ? updates.usedPagu : c.usedPagu;
          const sisa = updates.sisaPagu !== undefined ? updates.sisaPagu : (nilai - used);
          return {
            ...c,
            ...updates,
            nilaiKontrak: nilai,
            totalPagu: nilai,
            usedPagu: used,
            sisaPagu: sisa,
          };
        }
        return c;
      }),
    }));
    get().addAudit(`Perbarui Kontrak KHS ${id}`, id, 'Master Kontrak');
    get().showToast(`✓ Data kontrak berhasil diperbarui`);
  },

  deleteContract: (id) => {
    const c = get().contracts.find((item) => item.id === id);
    set((state) => ({
      contracts: state.contracts.filter((item) => item.id !== id),
    }));
    get().addAudit(`Hapus Kontrak KHS ${c?.spkNumber || id}`, id, 'Master Kontrak');
    get().showToast(`✓ Kontrak berhasil dihapus`);
  },

  // ==========================================
  // MASTER MATERIAL (KONTRAK MATERIAL)
  // ==========================================
  materialContracts: SEED_MATERIAL_CONTRACTS,

  addMaterialContract: (contract) => {
    const newId = `mc-${Date.now().toString().slice(-4)}`;
    set((state) => ({
      materialContracts: [
        {
          ...contract,
          id: newId,
        },
        ...state.materialContracts,
      ],
    }));
    get().addAudit(`Tambah Kontrak Material SPK ${contract.nomorSpk} (Nodin: ${contract.notaDinas})`, newId, 'Master Material');
    get().showToast(`✓ Kontrak Material ${contract.nomorSpk} berhasil ditambahkan`);
  },

  updateMaterialContract: (id, updates) => {
    set((state) => ({
      materialContracts: state.materialContracts.map((c) => (c.id === id ? { ...c, ...updates } : c)),
    }));
    get().addAudit(`Perbarui Kontrak Material ${id}`, id, 'Master Material');
    get().showToast(`✓ Kontrak Material berhasil diperbarui`);
  },

  deleteMaterialContract: (id) => {
    const c = get().materialContracts.find((item) => item.id === id);
    set((state) => ({
      materialContracts: state.materialContracts.filter((item) => item.id !== id),
    }));
    get().addAudit(`Hapus Kontrak Material ${c?.nomorSpk || id}`, id, 'Master Material');
    get().showToast(`✓ Kontrak Material berhasil dihapus`);
  },

  supervisors: SEED_SUPERVISORS,

  addSupervisor: (supervisor) => {
    const newId = `sup-${Date.now().toString().slice(-4)}`;
    set((state) => ({
      supervisors: [{ ...supervisor, id: newId }, ...state.supervisors],
    }));
    get().addAudit(`Tambah Master Pengawas ${supervisor.name}`, newId, 'Master Pengawas');
    get().showToast(`✓ Pengawas ${supervisor.name} berhasil ditambahkan`);
  },

  updateSupervisor: (id, updates) => {
    set((state) => ({
      supervisors: state.supervisors.map((s) => (s.id === id ? { ...s, ...updates } : s)),
    }));
    get().addAudit(`Perbarui Master Pengawas ${id}`, id, 'Master Pengawas');
    get().showToast(`✓ Data pengawas berhasil diperbarui`);
  },

  deleteSupervisor: (id) => {
    const s = get().supervisors.find((item) => item.id === id);
    set((state) => ({
      supervisors: state.supervisors.filter((item) => item.id !== id),
    }));
    get().addAudit(`Hapus Master Pengawas ${s?.name || id}`, id, 'Master Pengawas');
    get().showToast(`✓ Pengawas berhasil dihapus`);
  },

  // Master Penyulang & ULP
  penyulangs: SEED_PENYULANGS,

  addPenyulang: (penyulang) => {
    const cleanName = penyulang.name.trim();
    if (!cleanName) {
      get().showToast('⚠️ Nama Penyulang wajib diisi');
      return;
    }
    const exists = get().penyulangs.some(
      (p) => p.name.trim().toLowerCase() === cleanName.toLowerCase()
    );
    if (exists) {
      get().showToast(`⚠️ Penyulang "${cleanName}" sudah ada di master data`);
      return;
    }
    const newId = makeUniqueId('pyl', get().penyulangs.map((p) => p.id), 4);
    set((state) => ({
      penyulangs: [{ ...penyulang, id: newId, name: cleanName }, ...state.penyulangs],
    }));
    get().addAudit(`Tambah Master Penyulang ${cleanName}`, newId, 'Master Penyulang & ULP');
    get().showToast(`✓ Penyulang ${cleanName} berhasil ditambahkan`);
  },

  updatePenyulang: (id, updates) => {
    const cleanName = updates.name !== undefined ? updates.name.trim() : undefined;
    if (cleanName !== undefined && !cleanName) {
      get().showToast('⚠️ Nama Penyulang tidak boleh kosong');
      return;
    }
    if (cleanName) {
      const exists = get().penyulangs.some(
        (p) => p.id !== id && p.name.trim().toLowerCase() === cleanName.toLowerCase()
      );
      if (exists) {
        get().showToast(`⚠️ Penyulang "${cleanName}" sudah terdaftar`);
        return;
      }
    }
    set((state) => ({
      penyulangs: state.penyulangs.map((p) =>
        p.id === id ? { ...p, ...updates, ...(cleanName !== undefined ? { name: cleanName } : {}) } : p
      ),
    }));
    get().addAudit(`Perbarui Master Penyulang ${cleanName || id}`, id, 'Master Penyulang & ULP');
    get().showToast('✓ Data Penyulang berhasil diperbarui');
  },

  deletePenyulang: (id) => {
    const p = get().penyulangs.find((item) => item.id === id);
    set((state) => ({
      penyulangs: state.penyulangs.filter((item) => item.id !== id),
    }));
    get().addAudit(`Hapus Master Penyulang ${p?.name || id}`, id, 'Master Penyulang & ULP');
    get().showToast('✓ Penyulang berhasil dihapus');
  },

  ulps: SEED_ULPS,

  addUlp: (ulp) => {
    const cleanName = ulp.name.trim();
    if (!cleanName) {
      get().showToast('⚠️ Nama ULP wajib diisi');
      return;
    }
    const exists = get().ulps.some(
      (u) => u.name.trim().toLowerCase() === cleanName.toLowerCase()
    );
    if (exists) {
      get().showToast(`⚠️ ULP "${cleanName}" sudah ada di master data`);
      return;
    }
    const newId = makeUniqueId('ulp', get().ulps.map((u) => u.id), 4);
    set((state) => ({
      ulps: [{ ...ulp, id: newId, name: cleanName }, ...state.ulps],
    }));
    get().addAudit(`Tambah Master ULP ${cleanName}`, newId, 'Master Penyulang & ULP');
    get().showToast(`✓ ${cleanName} berhasil ditambahkan`);
  },

  updateUlp: (id, updates) => {
    const cleanName = updates.name !== undefined ? updates.name.trim() : undefined;
    if (cleanName !== undefined && !cleanName) {
      get().showToast('⚠️ Nama ULP tidak boleh kosong');
      return;
    }
    if (cleanName) {
      const exists = get().ulps.some(
        (u) => u.id !== id && u.name.trim().toLowerCase() === cleanName.toLowerCase()
      );
      if (exists) {
        get().showToast(`⚠️ ULP "${cleanName}" sudah terdaftar`);
        return;
      }
    }
    set((state) => ({
      ulps: state.ulps.map((u) =>
        u.id === id ? { ...u, ...updates, ...(cleanName !== undefined ? { name: cleanName } : {}) } : u
      ),
    }));
    get().addAudit(`Perbarui Master ULP ${cleanName || id}`, id, 'Master Penyulang & ULP');
    get().showToast('✓ Data ULP berhasil diperbarui');
  },

  deleteUlp: (id) => {
    const u = get().ulps.find((item) => item.id === id);
    set((state) => ({
      ulps: state.ulps.filter((item) => item.id !== id),
    }));
    get().addAudit(`Hapus Master ULP ${u?.name || id}`, id, 'Master Penyulang & ULP');
    get().showToast('✓ Data ULP berhasil dihapus');
  },

  // Sweeping Material State & Actions
  sweepings: SEED_SWEEPINGS,

  addSweeping: (record) => {
    const balanceError = validateSweepingItemsBalance(record.items || []);
    if (balanceError) {
      get().showToast(`⚠️ ${balanceError}`);
      return '';
    }
    const relationError = validateSweepingAgainstTug(record.items || [], record.woIds || [], get().workOrders);
    if (relationError) {
      get().showToast(`🔒 ${relationError}`);
      return '';
    }
    const newId = makeUniqueId('swp', get().sweepings.map((s) => s.id), 4);
    const newRecord = {
      ...record,
      id: newId,
      createdAt: new Date().toISOString(),
    };
    set((state) => ({
      sweepings: [newRecord, ...state.sweepings],
    }));
    get().addAudit(`Buat Dokumen Sweeping Material No. ${record.nomorSweeping} (SPK: ${record.noSpk})`, newId, 'Sweeping Material');
    get().showToast(`✓ Dokumen Sweeping Material ${record.nomorSweeping} berhasil dibuat`);
    return newId;
  },

  updateSweeping: (id, updates) => {
    const swp = get().sweepings.find((s) => s.id === id);
    const role = get().currentRole;
    if (!swp) return;

    // Dokumen yang sudah disetujui Gudang terkunci; hanya Super Admin yang boleh mengubah.
    if (swp.status === 'DISETUJUI_GUDANG' && role !== 'Super Admin') {
      get().showToast('⚠️ Sweeping sudah disetujui Gudang dan terkunci. Hanya Super Admin yang dapat membukanya.');
      return;
    }

    const nextItems = updates.items || swp.items || [];
    if (updates.items || (updates.status && updates.status !== 'DRAFT')) {
      const balanceError = validateSweepingItemsBalance(nextItems);
      if (balanceError) {
        get().showToast(`⚠️ ${balanceError}`);
        return;
      }
    }
    if (updates.items) {
      const relationError = validateSweepingAgainstTug(
        updates.items,
        updates.woIds || swp.woIds || [],
        get().workOrders
      );
      if (relationError) {
        get().showToast(`🔒 ${relationError}`);
        return;
      }
    }

    const finalUpdates = { ...updates };
    if (updates.status && updates.status !== swp.status) {
      if (updates.status === 'DIVERIFIKASI_PENGAWAS') {
        if (role !== 'Pengawas' && role !== 'Super Admin') {
          get().showToast('⚠️ Verifikasi sweeping hanya dapat dilakukan oleh Pengawas.');
          return;
        }
        if (!finalUpdates.ttdPengawasName && !swp.ttdPengawasName) {
          finalUpdates.ttdPengawasName = get().currentUser?.name || '';
        }
      }
      if (updates.status === 'DISETUJUI_GUDANG') {
        if (role !== 'Admin Gudang' && role !== 'Super Admin') {
          get().showToast('⚠️ Persetujuan sweeping hanya dapat dilakukan oleh Admin Gudang.');
          return;
        }
        const targets = get().workOrders.filter((w) => (swp.woIds || []).includes(w.id));
        const returPending = targets.find(
          (w) =>
            w.returStatus === 'MENUNGGU_VERIFIKASI_PENGAWAS' ||
            w.returStatus === 'MENUNGGU_VERIFIKASI_GUDANG' ||
            w.returStatus === 'RETUR_DITOLAK'
        );
        if (returPending) {
          get().showToast(
            `⚠️ WO ${returPending.id} masih memiliki pengajuan retur (TUG-10) berstatus ${returPending.returStatus}. Selesaikan dulu sebelum menyetujui sweeping.`
          );
          return;
        }
        const sjNotReady = targets.find(
          (w) => (w.suratJalanNumber || w.vendorReceiptConfirmed) && w.sjVerificationStatus !== 'SESUAI'
        );
        if (sjNotReady) {
          get().showToast(
            `⚠️ WO ${sjNotReady.id} memiliki Surat Jalan (TUG-9) yang belum berstatus SESUAI (${sjNotReady.sjVerificationStatus || 'BELUM_DIPERIKSA'}).`
          );
          return;
        }
        if (!finalUpdates.ttdGudangName && !swp.ttdGudangName) {
          finalUpdates.ttdGudangName = get().currentUser?.name || '';
        }
      }
    }

    set((state) => {
      let updatedWos = state.workOrders;
      if (finalUpdates.status === 'DISETUJUI_GUDANG' && swp) {
        const targetWoIds = swp.woIds || [];
        updatedWos = updatedWos.map((w) => {
          if (!targetWoIds.includes(w.id)) return w;
          const isAllJasaDone = (w.jasaItems || []).length === 0 || (w.progressJasa || 0) >= 100;
          const currentNonCloseout: Exclude<WorkOrderRecord['status'], 'Closeout'> =
            w.status === 'Closeout' ? (w.statusBeforeCloseout || 'Konstruksi') : w.status;
          const nextStatus = isAllJasaDone ? ('Selesai' as const) : currentNonCloseout;
          return {
            ...w,
            ...applyWoStatus(w, nextStatus),
          };
        });
      }

      return {
        sweepings: state.sweepings.map((s) => (s.id === id ? { ...s, ...finalUpdates } : s)),
        workOrders: updatedWos,
      };
    });
    get().addAudit(`Perbarui Dokumen Sweeping Material ${id}`, id, 'Sweeping Material');
    get().showToast('✓ Dokumen Sweeping Material berhasil diperbarui');
  },

  deleteSweeping: (id) => {
    const swp = get().sweepings.find((s) => s.id === id);
    if (swp?.status === 'DISETUJUI_GUDANG' && get().currentRole !== 'Super Admin') {
      get().showToast('⚠️ Sweeping yang sudah disetujui Gudang tidak dapat dihapus.');
      return;
    }
    set((state) => ({
      sweepings: state.sweepings.filter((s) => s.id !== id),
    }));
    get().addAudit(`Hapus Dokumen Sweeping Material ${swp?.nomorSweeping || id}`, id, 'Sweeping Material');
    get().showToast('✓ Dokumen Sweeping Material berhasil dihapus');
  },

  // === Vendor Submit Progress (draft, belum resmi) ===
  vendorSubmitProgress: (woId, draftItems, vendorLabel, note, photos) => {
    // Pengawas bisa mengunci progres jasa; setelah terkunci vendor tidak boleh kirim lagi.
    const target = get().workOrders.find((w) => w.id === woId);
    if (target?.progressJasaLocked) {
      get().showToast(
        `🔒 Progres jasa WO ${woId} sudah dikunci oleh ${target.progressLockedBy || 'Pengawas'} — update vendor tidak disimpan.`
      );
      get().addAudit(
        `Vendor ${vendorLabel} DITOLAK sistem: progres jasa WO ${woId} dalam keadaan terkunci oleh ${target.progressLockedBy || 'Pengawas'}`,
        woId,
        'Progress Jasa'
      );
      return;
    }
    set((state) => ({
      workOrders: state.workOrders.map((wo) =>
        wo.id === woId
          ? {
              ...wo,
              pendingJasaItems: draftItems,
              progressStatus: 'MENUNGGU_VERIFIKASI_PROGRESS' as const,
              progressSubmittedAt: new Date().toISOString(),
              progressSubmittedBy: vendorLabel,
              progressSubmittedNote: note || wo.progressSubmittedNote,
              progressPhotos: photos && photos.length > 0 ? photos : wo.progressPhotos,
              progressRejectedReason: undefined,
            }
          : wo
      ),
    }));
    get().addAudit(
      `Vendor ${vendorLabel} mengajukan update progress jasa WO ${woId} → Menunggu Verifikasi Pengawas${note ? ` — Catatan: ${note}` : ''}`,
      woId,
      'Progress Jasa'
    );
    get().showToast('✅ Progress berhasil diajukan. Menunggu verifikasi pengawas.');
  },

  // === Pengawas Setujui Progress ===
  pengawasApproveProgress: (woId, verifierName, catatan, verifiedJasaItems) => {
    const wo = get().workOrders.find((w) => w.id === woId);
    if (!wo) return;

    const newJasaItems = verifiedJasaItems || wo.pendingJasaItems || wo.jasaItems || [];
    const totalRencanaRp = newJasaItems.reduce((sum, it) => sum + (it.qtyTarget * (it.hargaSatuan || 0)), 0);
    const totalRealisasiRp = newJasaItems.reduce((sum, it) => sum + ((it.qtyRealisasi || 0) * (it.hargaSatuan || 0)), 0);
    let jas = 0;
    if (totalRencanaRp > 0) {
      jas = Math.min(100, Math.round((totalRealisasiRp / totalRencanaRp) * 10000) / 100);
    } else {
      const avg = newJasaItems.reduce((sum, it) => sum + (it.progresPersen || 0), 0) / (newJasaItems.length || 1);
      jas = Math.min(100, Math.round(avg * 100) / 100);
    }
    const mat = wo.progressMaterial !== undefined ? wo.progressMaterial : (wo.progress || 0);
    const overall = Math.round(((mat + jas) / 2) * 100) / 100;

    set((state) => ({
      workOrders: state.workOrders.map((w) => {
        if (w.id !== woId) return w;
        let syncedMaterials = w.materials;
        let syncedReturFields: Partial<WorkOrderRecord> = {};

        // Opsi 1 Auto-Sync: Bila vendor sudah pernah submit TUG-10 namun retur belum dikunci Gudang,
        // perbarui otomatis qtyInstalled & qtyReturned sesuai Progres Jasa yang baru disahkan Pengawas
        if (w.vendorRealizationSubmitted && w.returStatus !== 'RETUR_DISETUJUI' && !w.progressJasaLocked) {
          const autoRows = computeAutoMaterialRealizationFromJasa(
            { ...w, jasaItems: newJasaItems, progressJasa: jas },
            newJasaItems
          );
          const autoMap = new Map(autoRows.map((r) => [r.material, r]));
          syncedMaterials = (w.materials || []).map((m) => {
            const auto = autoMap.get(m.material);
            if (!auto) return m;
            return {
              ...m,
              qtyInstalled: auto.qtyInstalled,
              qtyReturned: auto.qtyReturned,
            };
          });
          const hasReturNow = (syncedMaterials || []).some((m) => (m.qtyReturned || 0) > 0);
          syncedReturFields = {
            pengawasRealizationVerified: false,
            returStatus: hasReturNow ? ('MENUNGGU_VERIFIKASI_PENGAWAS' as const) : undefined,
          };
        }

        return {
          ...w,
          jasaItems: newJasaItems,             // Resmi update
          materials: syncedMaterials,
          pendingJasaItems: undefined,         // Clear draft
          progressJasa: jas,
          progress: overall,
          ...applyWoStatus(w, 'Konstruksi'),
          progressStatus: 'DISETUJUI' as const,
          progressVerifiedAt: new Date().toISOString(),
          progressVerifiedBy: verifierName,
          progressRejectedReason: undefined,
          ...syncedReturFields,
          catatan: catatan ? `${w.catatan ? w.catatan + ' | ' : ''}Pengawas (${verifierName}): ${catatan}` : w.catatan,
        };
      }),
    }));
    get().addAudit(
      `Pengawas ${verifierName} menyetujui progress jasa WO ${woId} (Progres Jasa: ${jas}%)${catatan ? ` — Catatan: ${catatan}` : ''}`,
      woId,
      'Progress Jasa'
    );
    get().showToast(`✅ Progress WO (${jas}%) disetujui oleh ${verifierName}`);
  },

  // === Pengawas Tolak Progress ===
  pengawasRejectProgress: (woId, verifierName, alasan) => {
    set((state) => ({
      workOrders: state.workOrders.map((w) =>
        w.id === woId
          ? {
              ...w,
              // Tetap pertahankan pendingJasaItems agar vendor tidak perlu input dari awal saat merevisi
              progressStatus: 'DITOLAK' as const,
              progressVerifiedAt: new Date().toISOString(),
              progressVerifiedBy: verifierName,
              progressRejectedReason: alasan,
            }
          : w
      ),
    }));
    get().addAudit(
      `Pengawas ${verifierName} menolak progress jasa WO ${woId} — Alasan: ${alasan}`,
      woId,
      'Progress Jasa'
    );
    get().showToast(`❌ Progress WO ditolak. Vendor dapat merevisi dan mengajukan ulang.`);
  },

  // === Pengawas Kunci Progres Jasa → Closeout ===
  // Setelah dikunci, vendor tidak bisa mengirim update progres jasa untuk WO ini,
  // WO langsung berstatus Closeout, dan barulah pintu pelaporan TUG-10 terbuka bagi Vendor.
  pengawasLockProgressJasa: (woId, pengawasName) => {
    const target = get().workOrders.find((w) => w.id === woId);
    if (!target || target.progressJasaLocked) return;
    // Pengajuan vendor yang masih menggantung harus diputuskan dulu supaya tidak hilang.
    if (target.progressStatus === 'MENUNGGU_VERIFIKASI_PROGRESS') {
      get().showToast(
        `⚠️ WO ${woId} masih punya pengajuan progres vendor. Setujui atau tolak dulu sebelum dikunci.`
      );
      return;
    }
    if (target.progressStatus === 'DITOLAK') {
      get().showToast(
        `⚠️ Progres jasa WO ${woId} masih berstatus DITOLAK. Verifikasi & sahkan progres jasa terlebih dahulu sebelum Closeout.`
      );
      return;
    }
    if ((target.jasaItems || []).length > 0 && target.progressStatus !== 'DISETUJUI' && !target.progressVerifiedAt) {
      get().showToast(
        `⚠️ Progres jasa WO ${woId} belum disahkan Pengawas. Setujui atau simpan progres jasa terlebih dahulu sebelum Closeout.`
      );
      return;
    }
    const mats = target.materials || [];
    const hasAnyTaken = mats.some((m) => (m.qtyTaken || 0) > 0);
    const hasAnySj = Boolean(target.suratJalanNumber || (target.suratJalanList && target.suratJalanList.length > 0));
    if ((hasAnyTaken || hasAnySj) && target.sjVerificationStatus !== 'SESUAI') {
      get().showToast(
        `⚠️ Surat Jalan (TUG-9) WO ${woId} belum disahkan SESUAI oleh Pengawas. Selesaikan verifikasi SJ sebelum Closeout.`
      );
      return;
    }
    set((state) => ({
      workOrders: state.workOrders.map((w) =>
        w.id === woId
          ? {
              ...w,
              progressJasaLocked: true,
              progressLockedAt: new Date().toISOString(),
              progressLockedBy: pengawasName,
              status: 'Closeout' as const,
              statusBeforeCloseout: w.status === 'Closeout' ? w.statusBeforeCloseout : w.status,
            }
          : w
      ),
    }));
    get().addAudit(
      `Pengawas ${pengawasName} MENGUNCI progres jasa WO ${woId} (${target.progressJasa ?? 0}%) — WO masuk Closeout & siap proses TUG-10`,
      woId,
      'Progress Jasa'
    );
    get().showToast(`🔒 WO ${woId} berhasil di-Closeout (${target.progressJasa ?? 0}%). Vendor kini dapat mengajukan Realisasi & Retur TUG-10.`);
  },

  // === Pengawas Buka Kunci Progres Jasa ===
  pengawasUnlockProgressJasa: (woId, pengawasName) => {
    const target = get().workOrders.find((w) => w.id === woId);
    if (!target) return;
    if (target.returStatus === 'RETUR_DISETUJUI') {
      get().showToast(
        `🔒 Retur TUG-10 WO ${woId} sudah disetujui Gudang dan stok fisik telah masuk — kunci Closeout tidak dapat dibuka lagi.`
      );
      return;
    }
    const hasApprovedSweeping = get().sweepings.some(
      (s) => s.status === 'DISETUJUI_GUDANG' && (s.woIds || []).includes(woId)
    );
    if (hasApprovedSweeping) {
      get().showToast(
        `🔒 Dokumen Sweeping Material WO ${woId} sudah disetujui final oleh Gudang — kunci Closeout tidak dapat dibuka lagi.`
      );
      return;
    }
    set((state) => ({
      workOrders: state.workOrders.map((w) => {
        if (w.id !== woId) return w;
        const restored: Exclude<WorkOrderRecord['status'], 'Closeout'> =
          w.statusBeforeCloseout && w.statusBeforeCloseout !== 'Selesai'
            ? w.statusBeforeCloseout
            : 'Konstruksi';
        const resetMats = w.vendorRealizationSubmitted
          ? (w.materials || []).map((m) => ({
              ...m,
              qtyInstalled: undefined,
              qtyReturned: undefined,
            }))
          : w.materials;
        return {
          ...w,
          progressJasaLocked: false,
          progressLockedAt: undefined,
          progressLockedBy: undefined,
          status: w.status === 'Closeout' ? restored : w.status,
          statusBeforeCloseout: undefined,
          ...(w.vendorRealizationSubmitted
            ? {
                materials: resetMats,
                vendorRealizationSubmitted: false,
                vendorRealizationDate: undefined,
                pengawasRealizationVerified: false,
                pengawasRealizationVerifiedAt: undefined,
                slipReturNumber: undefined,
                slipReturDate: undefined,
                slipReturPhotos: undefined,
                returNotes: undefined,
                returRejectionReason: undefined,
                returGiNumber: undefined,
                returStatus: undefined,
              }
            : {}),
        };
      }),
    }));
    get().addAudit(
      `Pengawas ${pengawasName} MEMBUKA KUNCI progres jasa WO ${woId} — Closeout dibatalkan, vendor dapat update progres jasa kembali`,
      woId,
      'Progress Jasa'
    );
    get().showToast(`🔓 Kunci Closeout WO ${woId} dibuka. Vendor dapat memperbarui progres jasa kembali.`);
  },

}));
