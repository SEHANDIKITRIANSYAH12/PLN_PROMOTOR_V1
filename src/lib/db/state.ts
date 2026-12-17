// Modul ini hanya boleh dipakai route handler (sisi server): ia mengimpor
// Prisma dan membaca DATABASE_URL. Paket `server-only` tidak terpasang di
// proyek ini, jadi pembatasnya adalah disiplin impor, bukan guard runtime.
import type { Prisma } from '@prisma/client';
import type {
  SurveyRecord, DaftungRecord, WorkOrderRecord, VendorRecord, SupervisorRecord,
  ContractRecord, MaterialContractRecord, StockMaterial, AuditRecord,
  ReservationTransaction, VendorPickupTransaction, SweepingRecord,
  StandardConstructionRules, PenyulangRecord, UlpRecord, KhsCatalogOverrideRecord,
} from '@/types';

// ============================================================================
//  JEMBATAN STATE <-> POSTGRESQL
//
//  Kolom tabel sengaja diberi NAMA SAMA dengan field record aplikasi, jadi
//  pemetaannya bisa generik: buang key turunan (sysIdx, sysCreatedAt,
//  FK induk, idx anak), sisanya langsung cocok. Kalau suatu saat nama field
//  aplikasi dan schema tidak cocok lagi, TypeScript yang akan berteriak di
//  sini -- bukan error runtime di browser pengguna.
//
//  Cara tulis = "ganti seluruh slice" di dalam satu transaksi. Pilihan ini
//  sadar: aplikasi ini satu pengguna lokal, aksinya banyak mengubah beberapa
//  slice sekaligus (apply WO menyentuh daftung + survey + WO + audit), dan
//  dengan cara ini tidak ada satu action pun dari 52 action yang perlu
//  diubah. Muatannya tetap masuk ke tabel relasional yang ternormalisasi.
// ============================================================================

type Tx = Prisma.TransactionClient;

/** Buang key yang tidak boleh ikut tertulis/terbaca. */
function drop<T extends object, K extends string>(obj: T, keys: K[]): Omit<T, K> {
  const out = { ...obj } as Record<string, unknown>;
  for (const k of keys) delete out[k];
  return out as Omit<T, K>;
}

/** Pilih hanya key yang terdaftar di allowlist agar field ekstra dari frontend tidak memicu error Prisma. */
function pick<T extends object>(obj: T, allowed: readonly string[]): Record<string, unknown> {
  const src = obj as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const k of allowed) {
    if (src[k] !== undefined) out[k] = src[k];
  }
  return out;
}

const SURVEY_SCALAR_KEYS = [
  'id', 'customerName', 'namaDasar', 'jumlahUnit', 'dayaPerUnit', 'idpel',
  'jobType', 'status', 'createdAt', 'location', 'address', 'latitude', 'longitude',
  'coordStr', 'kampung', 'desa', 'kecamatan', 'kabupaten', 'officerName',
  'dayaLama', 'tarifLama', 'dayaBaru', 'tarifBaru', 'daya', 'tarif',
  'garduInduk', 'penyulang', 'gardu', 'ulp', 'perluasanJTM',
  'tipePembangunanGardu', 'tipeGardu', 'kapasitasTrafo', 'jumlahKabelNaik',
  'perluasanJTR', 'trafoLama', 'trafoBaru', 'jenisPekerjaanGardu', 'jumlahKubikelLBS',
  'paymentStatus', 'paymentDate', 'nidi', 'slo', 'originalCustomerName', 'isNameChanged',
  'revisiReason', 'revisiRequestedAt', 'revisiRequestedBy',
  'isOfflineDraft', 'offlineCreatedAt', 'syncedAt',
] as const;

const SURVEY_POLE_SCALAR_KEYS = [
  'id', 'name', 'std', 'networkType', 'poleStatus', 'poleType',
  'tmConstruction', 'trConstruction', 'a3cs', 'lvTwisted',
  'conductorLength', 'qty', 'coordStr', 'lat', 'lng', 'note',
] as const;

const DAFTUNG_SCALAR_KEYS = [
  'id', 'idpel', 'customerName', 'source', 'woIssued', 'nidi', 'slo',
  'status', 'surveyId', 'rejectionReason', 'daya', 'tarif', 'ulp', 'location',
] as const;

const WORK_ORDER_SCALAR_KEYS = [
  'id', 'customerName', 'idpel', 'category', 'vendor', 'supervisor',
  'progress', 'status', 'reservationStatus', 'daya', 'tarif', 'location', 'address',
  'garduInduk', 'penyulang', 'gardu', 'ulp', 'tipePembangunanGardu', 'kapasitasTrafo',
  'jumlahKabelNaik', 'contractId', 'spkNumber', 'validFrom', 'validTo',
  'supervisor1', 'supervisor2', 'noWorkOrder', 'narahubung', 'phone',
  'progressMaterial', 'progressJasa', 'approvalStatus', 'rejectionReason',
  'approvedAt', 'submittedToAsmanAt', 'appliedAt', 'daftungId', 'surveyId',
  'reservationLink', 'reservationNumber', 'reservationNumberNonStock',
  'reservationDate', 'reservationNotes', 'reservationNotesNonStock',
  'giNumber', 'giStatus', 'giCatatan', 'giInputDate', 'giInputBy',
  'isHold', 'holdReason', 'vendorReceiptConfirmed', 'vendorReceiptDate',
  'vendorReceiptNotes', 'vendorRealizationSubmitted', 'vendorRealizationDate',
  'vendorRealizationNotes', 'pengawasRealizationVerified', 'pengawasRealizationVerifiedAt',
  'pengawasRealizationVerifiedBy', 'pengawasRealizationNotes',
  'suratJalanNumber', 'suratJalanNumberNonStock', 'suratJalanPhoto', 'suratJalanDate',
  'sjVerificationStatus', 'sjVerifiedAt', 'sjVerifiedBy', 'sjVerificationNotes',
  'slipReturNumber', 'slipReturDate', 'returGiNumber', 'returStatus', 'returApprovedAt', 'returApprovedBy',
  'returRejectedAt', 'returRejectedBy', 'returRejectionReason', 'returNotes',
  'approverName', 'approverRole', 'approverSignature',
  'creatorName', 'creatorRole', 'creatorSignature', 'catatan',
  'progressStatus', 'progressSubmittedAt', 'progressSubmittedBy', 'progressSubmittedNote',
  'progressVerifiedAt', 'progressVerifiedBy', 'progressRejectedReason',
  'progressJasaLocked', 'progressLockedAt', 'progressLockedBy', 'statusBeforeCloseout',
  'volumeEditedAt', 'volumeEditedBy',
] as const;

const WO_MATERIAL_SCALAR_KEYS = [
  'material', 'qtyReksis', 'qtyAllocated', 'qtyReserved', 'qtyReservedSap',
  'qtyReservedNonSap', 'qtyTaken', 'qtyTakenSap', 'qtyTakenNonSap', 'isTaken',
  'takenAt', 'qtyInstalled', 'qtyReturned', 'qtyReturnedAccepted', 'returConditionNote',
  'isVerified', 'verificationNote',
  'unit', 'kategori', 'hargaSatuan', 'kode', 'isReplaced', 'originalMaterialName',
  'replacementReason', 'isHold', 'holdReason', 'vendorNotes', 'stockType',
] as const;

const WO_JASA_SCALAR_KEYS = [
  'id', 'kode', 'deskripsi', 'subKategori', 'qtyTarget', 'qtyRealisasi',
  'unit', 'hargaSatuan', 'bobotPersen', 'progresPersen', 'catatan', 'kendala',
  'evidencePhoto', 'evidenceCaption',
] as const;

const STOCK_SCALAR_KEYS = [
  'code', 'name', 'category', 'qtyFisik', 'qtySap', 'qtyMrwi',
  'qtyAlokasi', 'qtySisa', 'unit', 'status', 'lastUpdatedAt',
] as const;

const RESERVATION_TX_SCALAR_KEYS = [
  'id', 'woId', 'noWorkOrder', 'date', 'supervisorName', 'vendorName',
  'customerName', 'category', 'reservationNumberStock', 'reservationNumberNonStock', 'notes',
] as const;

const PICKUP_TX_SCALAR_KEYS = [
  'id', 'woId', 'noWorkOrder', 'date', 'vendorName', 'supervisorName',
  'customerName', 'suratJalanNumber', 'reservationNumber', 'giNumber',
  'notes', 'status', 'verifiedAt', 'verifiedBy', 'verificationNotes',
] as const;

const VENDOR_SCALAR_KEYS = [
  'id', 'name', 'director', 'address', 'npwp', 'phone', 'email',
  'validFrom', 'validTo', 'status', 'bankAccount', 'paketType',
] as const;

const CONTRACT_SCALAR_KEYS = [
  'id', 'spkNumber', 'title', 'vendorId', 'vendorName', 'jenisPekerjaan',
  'tipePengadaan', 'nilaiKontrak', 'totalPagu', 'usedPagu', 'sisaPagu',
  'validFrom', 'validTo', 'nomorAmandemen', 'amandemenWaktu',
  'supervisorId', 'supervisorName', 'supervisorRole', 'status', 'createdAt', 'paketType',
] as const;

const MATERIAL_CONTRACT_SCALAR_KEYS = [
  'id', 'notaDinas', 'tanggalNotaDinas', 'judulPengadaan', 'nilaiRabNodin',
  'nomorSpk', 'namaVendor', 'nilaiSpk', 'validFrom', 'validTo', 'status', 'keterangan',
] as const;

const MATERIAL_CONTRACT_ITEM_SCALAR_KEYS = [
  'id', 'kode', 'deskripsi', 'satuan', 'volume', 'hargaSatuan', 'totalHarga', 'keterangan',
] as const;

const SUPERVISOR_SCALAR_KEYS = [
  'id', 'name', 'role', 'category', 'unit', 'nip', 'phone', 'status',
] as const;

const PENYULANG_SCALAR_KEYS = [
  'id', 'kode', 'name', 'garduInduk', 'ulp', 'status',
] as const;

const ULP_SCALAR_KEYS = [
  'id', 'code', 'name', 'address', 'manager', 'status',
] as const;

const SWEEPING_SCALAR_KEYS = [
  'id', 'nomorSweeping', 'namaPekerjaan', 'noSpk', 'tanggal', 'lokasi',
  'pelaksana', 'status', 'createdAt', 'catatan',
  'ttdVendorName', 'ttdVendorSignature',
  'ttdPengawasName', 'ttdPengawasSignature',
  'ttdGudangName', 'ttdGudangSignature',
  'ttdAsmanName', 'ttdAsmanSignature',
  'verifiedAt', 'approvedAt',
  'rejectionReason', 'rejectedBy', 'rejectedAt',
] as const;

const SWEEPING_ITEM_SCALAR_KEYS = [
  'id', 'kode', 'material', 'volPengambilan', 'satPengambilan', 'noTug9',
  'sjNumber', 'ketPengambilan', 'volTerpasang', 'satTerpasang', 'ketTerpasang',
  'volDikembalikan', 'satDikembalikan', 'noTug10', 'ketDikembalikan',
] as const;

const KHS_OVERRIDE_SCALAR_KEYS = [
  'id', 'paket', 'section', 'subSection', 'no', 'kode', 'desc', 'sat',
  'hargaSatuan', 'keterangan', 'tahunBerlaku', 'updatedBy', 'updatedAt',
] as const;

/** Kolom Json tidak boleh menerima null; biarkan default kolom yang bekerja. */
function json(v: unknown): Prisma.InputJsonValue | undefined {
  return v === null || v === undefined ? undefined : (v as Prisma.InputJsonValue);
}

/**
 * Baris hasil query Prisma -> bentuk record aplikasi.
 *
 * Kolom nullable yang kosong dikembalikan Prisma sebagai null, sedangkan field
 * aplikasi bertipe opsional: tidak ada. Bedanya menentukan, karena logika UI
 * menguji kelengkapan data dengan `!== undefined` (qtyReserved, qtyTaken,
 * progressJasa, progressMaterial, dan belasan lainnya). null lolos uji itu lalu
 * dianggap nilai, sehingga misalnya material yang belum direservasi
 * (qtyReserved null) dihitung "tidak ada yang perlu diambil" = progres material
 * 100%. Karena itu key bernilai null dilepas, bukan dipertahankan.
 */
function hydrate<T extends object>(row: T): T {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row)) {
    if (value !== null) out[key] = value;
  }
  return out as T;
}

const SYS_KEYS = ['sysIdx', 'sysCreatedAt', 'sysUpdatedAt'] as const;

// ---------------------------------------------------------------------------
//  SURVEY + TIANG
// ---------------------------------------------------------------------------
async function writeSurveys(tx: Tx, rows: SurveyRecord[]) {
  await tx.survey.deleteMany();
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const poles = r.poles ?? [];
    await tx.survey.create({
      data: {
        ...(pick(r, SURVEY_SCALAR_KEYS) as unknown as Prisma.SurveyCreateInput),
        originalCustomerName: r.originalCustomerName ?? null,
        locationPhotos: r.locationPhotos ?? [],
        rabCustomOverrides: json(r.rabCustomOverrides),
        sysIdx: i,
        poles: {
          create: poles.map((p, idx) => ({
            ...(pick(p, SURVEY_POLE_SCALAR_KEYS) as unknown as Prisma.SurveyPoleCreateWithoutSurveyInput),
            idx,
            coordStr: p.coordStr ?? '',
            note: p.note ?? '',
            photo: p.photo ?? null,
            materialOverrides: json(p.materialOverrides),
          })),
        },
      },
    });
  }
}

async function readSurveys(tx: Tx) {
  const rows = await tx.survey.findMany({
    include: { poles: { orderBy: { idx: 'asc' } } },
    orderBy: { sysIdx: 'asc' },
  });
  return rows.map((r) => ({
    ...hydrate(drop(r, [...SYS_KEYS, 'poles'])),
    poles: r.poles.map((p) => hydrate(drop(p, ['surveyId', 'idx']))),
  }));
}

// ---------------------------------------------------------------------------
//  DAFTUNG
// ---------------------------------------------------------------------------
async function writeDaftungs(tx: Tx, rows: DaftungRecord[]) {
  await tx.daftung.deleteMany();
  if (rows.length === 0) return;
  await tx.daftung.createMany({
    data: rows.map((r, i) => ({
      ...(pick(r, DAFTUNG_SCALAR_KEYS) as unknown as Prisma.DaftungCreateManyInput),
      idpel: r.idpel ?? '',
      sysIdx: i,
    })),
  });
}

const readDaftungs = (tx: Tx) =>
  tx.daftung.findMany({ orderBy: { sysIdx: 'asc' } }).then((r) => r.map((x) => hydrate(drop(x, [...SYS_KEYS]))));

// ---------------------------------------------------------------------------
//  WORK ORDER + MATERIAL + JASA
// ---------------------------------------------------------------------------
async function writeWorkOrders(tx: Tx, rows: WorkOrderRecord[]) {
  await tx.workOrder.deleteMany();
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    await tx.workOrder.create({
      data: {
        ...(pick(r, WORK_ORDER_SCALAR_KEYS) as unknown as Prisma.WorkOrderCreateInput),
        idpel: r.idpel ?? '',
        milestones: json(r.milestones),
        materialSubstitutions: json(r.materialSubstitutions ?? []),
        suratJalanList: json(r.suratJalanList ?? []),
        rabCustomOverrides: json(r.rabCustomOverrides),
        pendingJasaItems: json(r.pendingJasaItems ?? []),
        supervisorHistory: json(r.supervisorHistory ?? []),
        suratJalanPhotos: r.suratJalanPhotos ?? [],
        receiptPhotos: r.receiptPhotos ?? [],
        slipReturPhotos: r.slipReturPhotos ?? [],
        progressPhotos: r.progressPhotos ?? [],
        sysIdx: i,
        materials: {
          create: (r.materials ?? []).map((m, idx) => ({
            ...(pick(m, WO_MATERIAL_SCALAR_KEYS) as unknown as Prisma.WoMaterialCreateWithoutWorkOrderInput),
            idx,
          })),
        },
        jasaItems: {
          create: (r.jasaItems ?? []).map((j, idx) => ({
            ...(pick(j, WO_JASA_SCALAR_KEYS) as unknown as Prisma.WoJasaCreateWithoutWorkOrderInput),
            idx,
          })),
        },
      },
    });
  }
}

async function readWorkOrders(tx: Tx) {
  const rows = await tx.workOrder.findMany({
    include: {
      materials: { orderBy: { idx: 'asc' } },
      jasaItems: { orderBy: { idx: 'asc' } },
    },
    orderBy: { sysIdx: 'asc' },
  });
  return rows.map((r) => {
    const hydrated = hydrate(drop(r, [...SYS_KEYS, 'materials', 'jasaItems'])) as Record<string, unknown>;
    if (
      Array.isArray(hydrated.pendingJasaItems) &&
      hydrated.pendingJasaItems.length === 0 &&
      hydrated.progressStatus !== 'MENUNGGU_VERIFIKASI_PROGRESS'
    ) {
      delete hydrated.pendingJasaItems;
    }
    return {
      ...hydrated,
      materials: r.materials.map((m) => hydrate(drop(m, ['woId', 'idx']))),
      jasaItems: r.jasaItems.map((j) => hydrate(drop(j, ['woId', 'idx']))),
    };
  });
}

// ---------------------------------------------------------------------------
//  HISTORI TRANSAKSI
// ---------------------------------------------------------------------------
async function writeReservationTx(tx: Tx, rows: ReservationTransaction[]) {
  await tx.reservationTransaction.deleteMany();
  if (rows.length === 0) return;
  await tx.reservationTransaction.createMany({
    data: rows.map((r, i) => ({
      ...(pick(r, RESERVATION_TX_SCALAR_KEYS) as unknown as Prisma.ReservationTransactionCreateManyInput),
      items: json(r.items ?? []),
      sysIdx: i,
    })),
  });
}

const readReservationTx = (tx: Tx) =>
  tx.reservationTransaction.findMany({ orderBy: { sysIdx: 'asc' } })
    .then((r) => r.map((x) => hydrate(drop(x, [...SYS_KEYS]))));

async function writePickupTx(tx: Tx, rows: VendorPickupTransaction[]) {
  await tx.vendorPickupTransaction.deleteMany();
  if (rows.length === 0) return;
  await tx.vendorPickupTransaction.createMany({
    data: rows.map((r, i) => ({
      ...(pick(r, PICKUP_TX_SCALAR_KEYS) as unknown as Prisma.VendorPickupTransactionCreateManyInput),
      items: json(r.items ?? []),
      suratJalanPhotos: r.suratJalanPhotos ?? [],
      sysIdx: i,
    })),
  });
}

const readPickupTx = (tx: Tx) =>
  tx.vendorPickupTransaction.findMany({ orderBy: { sysIdx: 'asc' } })
    .then((r) => r.map((x) => hydrate(drop(x, [...SYS_KEYS]))));

// ---------------------------------------------------------------------------
//  MASTER: VENDOR, KONTRAK, KONTRAK MATERIAL, PENGAWAS, STOK
// ---------------------------------------------------------------------------
async function writeVendors(tx: Tx, rows: VendorRecord[]) {
  await tx.vendor.deleteMany();
  if (rows.length === 0) return;
  await tx.vendor.createMany({
    data: rows.map((r, i) => ({
      ...(pick(r, VENDOR_SCALAR_KEYS) as unknown as Prisma.VendorCreateManyInput),
      jenisPekerjaan: r.jenisPekerjaan ?? [],
      sysIdx: i,
    })),
  });
}

const readVendors = (tx: Tx) =>
  tx.vendor.findMany({ orderBy: { sysIdx: 'asc' } }).then((r) => r.map((x) => hydrate(drop(x, [...SYS_KEYS]))));

async function writeContracts(tx: Tx, rows: ContractRecord[]) {
  await tx.contract.deleteMany();
  if (rows.length === 0) return;
  await tx.contract.createMany({
    data: rows.map((r, i) => ({
      ...(pick(r, CONTRACT_SCALAR_KEYS) as unknown as Prisma.ContractCreateManyInput),
      sysIdx: i,
    })),
  });
}

const readContracts = (tx: Tx) =>
  tx.contract.findMany({ orderBy: { sysIdx: 'asc' } }).then((r) => r.map((x) => hydrate(drop(x, [...SYS_KEYS]))));

async function writeMaterialContracts(tx: Tx, rows: MaterialContractRecord[]) {
  await tx.materialContract.deleteMany();
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    await tx.materialContract.create({
      data: {
        ...(pick(r, MATERIAL_CONTRACT_SCALAR_KEYS) as unknown as Prisma.MaterialContractCreateInput),
        sysIdx: i,
        rincian: {
          create: (r.rincianMaterial ?? []).map((m, idx) => ({
            ...(pick(m, MATERIAL_CONTRACT_ITEM_SCALAR_KEYS) as unknown as Prisma.MaterialContractItemCreateWithoutKontrakInput),
            idx,
          })),
        },
      },
    });
  }
}

async function readMaterialContracts(tx: Tx) {
  const rows = await tx.materialContract.findMany({
    include: { rincian: { orderBy: { idx: 'asc' } } },
    orderBy: { sysIdx: 'asc' },
  });
  return rows.map((r) => ({
    ...hydrate(drop(r, [...SYS_KEYS, 'rincian'])),
    rincianMaterial: r.rincian.map((m) => hydrate(drop(m, ['kontrakId', 'idx']))),
  }));
}

async function writeSupervisors(tx: Tx, rows: SupervisorRecord[]) {
  await tx.supervisor.deleteMany();
  if (rows.length === 0) return;
  await tx.supervisor.createMany({
    data: rows.map((r, i) => ({
      ...(pick(r, SUPERVISOR_SCALAR_KEYS) as unknown as Prisma.SupervisorCreateManyInput),
      sysIdx: i,
    })),
  });
}

const readSupervisors = (tx: Tx) =>
  tx.supervisor.findMany({ orderBy: { sysIdx: 'asc' } }).then((r) => r.map((x) => hydrate(drop(x, [...SYS_KEYS]))));

async function writePenyulangs(tx: Tx, rows: PenyulangRecord[]) {
  await tx.penyulang.deleteMany();
  if (rows.length === 0) return;
  await tx.penyulang.createMany({
    data: rows.map((r, i) => ({
      ...(pick(r, PENYULANG_SCALAR_KEYS) as unknown as Prisma.PenyulangCreateManyInput),
      sysIdx: i,
    })),
  });
}

const readPenyulangs = (tx: Tx) =>
  tx.penyulang.findMany({ orderBy: { sysIdx: 'asc' } }).then((r) => r.map((x) => hydrate(drop(x, [...SYS_KEYS]))));

async function writeUlps(tx: Tx, rows: UlpRecord[]) {
  await tx.ulp.deleteMany();
  if (rows.length === 0) return;
  await tx.ulp.createMany({
    data: rows.map((r, i) => ({
      ...(pick(r, ULP_SCALAR_KEYS) as unknown as Prisma.UlpCreateManyInput),
      sysIdx: i,
    })),
  });
}

const readUlps = (tx: Tx) =>
  tx.ulp.findMany({ orderBy: { sysIdx: 'asc' } }).then((r) => r.map((x) => hydrate(drop(x, [...SYS_KEYS]))));

/// Kuncinya `code`, bukan `id`.
async function writeStocks(tx: Tx, rows: StockMaterial[]) {
  await tx.stock.deleteMany();
  if (rows.length === 0) return;
  await tx.stock.createMany({
    data: rows.map((r, i) => ({
      ...(pick(r, STOCK_SCALAR_KEYS) as unknown as Prisma.StockCreateManyInput),
      sysIdx: i,
    })),
  });
}

const readStocks = (tx: Tx) =>
  tx.stock.findMany({ orderBy: { sysIdx: 'asc' } }).then((r) => r.map((x) => hydrate(drop(x, [...SYS_KEYS]))));

// ---------------------------------------------------------------------------
//  SWEEPING
// ---------------------------------------------------------------------------
async function writeSweepings(tx: Tx, rows: SweepingRecord[]) {
  await tx.sweeping.deleteMany();
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    await tx.sweeping.create({
      data: {
        ...(pick(r, SWEEPING_SCALAR_KEYS) as unknown as Prisma.SweepingCreateInput),
        woIds: r.woIds ?? [],
        sysIdx: i,
        items: {
          create: (r.items ?? []).map((m, idx) => ({
            ...(pick(m, SWEEPING_ITEM_SCALAR_KEYS) as unknown as Prisma.SweepingItemCreateWithoutSweepingInput),
            idx,
          })),
        },
      },
    });
  }
}

async function readSweepings(tx: Tx) {
  const rows = await tx.sweeping.findMany({
    include: { items: { orderBy: { idx: 'asc' } } },
    orderBy: { sysIdx: 'asc' },
  });
  return rows.map((r) => ({
    ...hydrate(drop(r, [...SYS_KEYS, 'items'])),
    items: r.items.map((m) => hydrate(drop(m, ['sweepingId', 'idx']))),
  }));
}

// ---------------------------------------------------------------------------
//  AUDIT LOG  (baris ditulis bertumpuk, bukan diganti)
// ---------------------------------------------------------------------------
async function writeAudits(tx: Tx, rows: AuditRecord[]) {
  await tx.audit.deleteMany();
  if (rows.length === 0) return;
  await tx.audit.createMany({
    data: rows.map((r, i) => ({ ...drop(r, []), sysIdx: i })),
  });
}

const readAudits = (tx: Tx) =>
  tx.audit.findMany({ orderBy: { sysIdx: 'asc' } })
    .then((r) => r.map((x) => hydrate(drop(x, ['seq', ...SYS_KEYS]))));

// ---------------------------------------------------------------------------
//  KONFIGURASI: aturan standar, harga KHS, pemetaan kode material
// ---------------------------------------------------------------------------
async function writeConstructionRules(tx: Tx, rules: StandardConstructionRules) {
  await tx.constructionRule.deleteMany();
  for (const network of ['jtm', 'jtr'] as const) {
    const r = rules[network];
    if (!r) continue;
    await tx.constructionRule.create({
      data: {
        network,
        tiangLabel: r.tiangLabel,
        konstruksiLabel: r.konstruksiLabel,
        conductorLabel: r.conductorLabel,
        tiangList: r.tiangList ?? [],
        konstruksiList: r.konstruksiList ?? [],
      },
    });
  }
}

async function readConstructionRules(tx: Tx) {
  const rows = await tx.constructionRule.findMany({ orderBy: { network: 'asc' } });
  const out: Record<string, unknown> = {};
  for (const r of rows) {
    out[r.network] = {
      tiangLabel: r.tiangLabel,
      konstruksiLabel: r.konstruksiLabel,
      conductorLabel: r.conductorLabel,
      tiangList: r.tiangList,
      konstruksiList: r.konstruksiList,
    };
  }
  return out;
}

async function writeKhsPrices(tx: Tx, map: Record<string, number>) {
  await tx.khsPrice.deleteMany();
  for (const [itemId, price] of Object.entries(map)) {
    await tx.khsPrice.create({ data: { itemId, price } });
  }
}

async function readKhsPrices(tx: Tx) {
  const rows = await tx.khsPrice.findMany();
  const out: Record<string, number> = {};
  for (const r of rows) out[r.itemId] = r.price;
  return out;
}

async function writeKhsCatalogOverrides(tx: Tx, rows: KhsCatalogOverrideRecord[]) {
  await tx.khsCatalogOverride.deleteMany();
  if (rows.length === 0) return;
  await tx.khsCatalogOverride.createMany({
    data: rows.map((r, i) => ({
      ...(pick(r, KHS_OVERRIDE_SCALAR_KEYS) as unknown as Prisma.KhsCatalogOverrideCreateManyInput),
      isCustom: Boolean(r.isCustom),
      isActive: r.isActive !== false,
      sysIdx: i,
    })),
  });
}

const readKhsCatalogOverrides = (tx: Tx) =>
  tx.khsCatalogOverride
    .findMany({ orderBy: { sysIdx: 'asc' } })
    .then((r) => r.map((x) => hydrate(drop(x, [...SYS_KEYS]))));

async function writeMaterialCodeMap(tx: Tx, map: Record<string, string>) {
  await tx.materialCodeMapping.deleteMany();
  for (const [key, value] of Object.entries(map)) {
    await tx.materialCodeMapping.create({ data: { key, value } });
  }
}

async function readMaterialCodeMap(tx: Tx) {
  const rows = await tx.materialCodeMapping.findMany();
  const out: Record<string, string> = {};
  for (const r of rows) out[r.key] = r.value;
  return out;
}

// ---------------------------------------------------------------------------
//  REGISTRY
// ---------------------------------------------------------------------------
export interface SliceSpec {
  key: string;
  /** true kalau slice ini berupa objek (map/config), bukan array. */
  isMap: boolean;
  write: (tx: Tx, payload: never) => Promise<void>;
  read: (tx: Tx) => Promise<unknown>;
}

export const SLICE_SPECS: SliceSpec[] = [
  { key: 'surveys', isMap: false, write: writeSurveys as never, read: readSurveys },
  { key: 'daftungs', isMap: false, write: writeDaftungs as never, read: readDaftungs },
  { key: 'workOrders', isMap: false, write: writeWorkOrders as never, read: readWorkOrders },
  { key: 'reservationTransactions', isMap: false, write: writeReservationTx as never, read: readReservationTx },
  { key: 'vendorPickupTransactions', isMap: false, write: writePickupTx as never, read: readPickupTx },
  { key: 'vendors', isMap: false, write: writeVendors as never, read: readVendors },
  { key: 'contracts', isMap: false, write: writeContracts as never, read: readContracts },
  { key: 'materialContracts', isMap: false, write: writeMaterialContracts as never, read: readMaterialContracts },
  { key: 'supervisors', isMap: false, write: writeSupervisors as never, read: readSupervisors },
  { key: 'stocks', isMap: false, write: writeStocks as never, read: readStocks },
  { key: 'sweepings', isMap: false, write: writeSweepings as never, read: readSweepings },
  { key: 'audits', isMap: false, write: writeAudits as never, read: readAudits },
  { key: 'constructionRules', isMap: true, write: writeConstructionRules as never, read: readConstructionRules },
  { key: 'customKhsPrices', isMap: true, write: writeKhsPrices as never, read: readKhsPrices },
  { key: 'khsCatalogOverrides', isMap: false, write: writeKhsCatalogOverrides as never, read: readKhsCatalogOverrides },
  { key: 'materialCodeMap', isMap: true, write: writeMaterialCodeMap as never, read: readMaterialCodeMap },
  { key: 'penyulangs', isMap: false, write: writePenyulangs as never, read: readPenyulangs },
  { key: 'ulps', isMap: false, write: writeUlps as never, read: readUlps },
];

export const SLICE_KEYS = SLICE_SPECS.map((s) => s.key);

export function findSlice(key: string): SliceSpec | undefined {
  return SLICE_SPECS.find((s) => s.key === key);
}

/** Baca semua slice sekali jalan untuk hidrasi awal. */
export async function readAllState(tx: Tx): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = {};
  for (const spec of SLICE_SPECS) out[spec.key] = await spec.read(tx);
  return out;
}

/** Baca hanya slice tertentu (dipakai auto-refresh ringan ketika versi berubah). */
export async function readSelectedState(tx: Tx, slices: string[]): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = {};
  for (const key of slices) {
    const spec = findSlice(key);
    if (spec) out[spec.key] = await spec.read(tx);
  }
  return out;
}

export interface SliceChangeEntry {
  version: number;
  keys: string[];
  deletedKeys: string[];
}

export async function readAllVersions(tx: Tx): Promise<Record<string, number>> {
  const rows = await tx.sliceMeta.findMany();
  const map: Record<string, number> = {};
  for (const key of SLICE_KEYS) map[key] = 1;
  for (const r of rows) map[r.slice] = r.version;
  return map;
}

export async function getSliceMeta(tx: Tx, slice: string) {
  const row = await tx.sliceMeta.findUnique({ where: { slice } });
  const recent = Array.isArray(row?.recentChanges)
    ? (row.recentChanges as unknown as SliceChangeEntry[])
    : [];
  return {
    version: row?.version ?? 1,
    recentChanges: recent,
    updatedBy: row?.updatedBy ?? null,
  };
}

export async function bumpSliceMeta(
  tx: Tx,
  slice: string,
  prevRecent: SliceChangeEntry[],
  nextVersion: number,
  keys: string[],
  deletedKeys: string[],
  updatedBy: string
) {
  const nextRecent = [...prevRecent, { version: nextVersion, keys, deletedKeys }].slice(-30);
  await tx.sliceMeta.upsert({
    where: { slice },
    update: {
      version: nextVersion,
      recentChanges: nextRecent as unknown as Prisma.InputJsonValue,
      updatedBy,
    },
    create: {
      slice,
      version: nextVersion,
      recentChanges: nextRecent as unknown as Prisma.InputJsonValue,
      updatedBy,
    },
  });
}

export async function bumpAllSliceVersions(tx: Tx, updatedBy: string) {
  for (const key of SLICE_KEYS) {
    const cur = await tx.sliceMeta.findUnique({ where: { slice: key } });
    const nextVersion = (cur?.version ?? 1) + 1;
    await tx.sliceMeta.upsert({
      where: { slice: key },
      update: { version: nextVersion, recentChanges: [], updatedBy },
      create: { slice: key, version: nextVersion, recentChanges: [], updatedBy },
    });
  }
}
