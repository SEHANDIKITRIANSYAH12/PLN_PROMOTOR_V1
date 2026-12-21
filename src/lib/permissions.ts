import { Role, UserProfile, WorkOrderRecord, SurveyRecord } from '@/types';
import { SLICE_READ_MODULES } from '@/lib/rbac';

// ============================================================================
// DAFTAR AKUN PENGGUNA DEFAULT (SIMULASI RBAC TERPADU)
// ============================================================================
export const SEED_USERS: UserProfile[] = [
  {
    id: 'usr-superadmin',
    name: 'Budi Santoso, S.T.',
    username: 'superadmin',
    role: 'Super Admin',
    unit: 'UP3 Banten Selatan',
    nip: '8210342AB',
    phone: '0812-1000-0001',
    email: 'superadmin@pln.co.id',
    status: 'AKTIF',
  },
  {
    id: 'usr-surveyor',
    name: 'Ahmad Fauzi',
    username: 'surveyor',
    role: 'Admin Survey',
    unit: 'ULP Rangkasbitung',
    nip: '9518001EF',
    phone: '0813-2000-0002',
    email: 'survey.rangkas@pln.co.id',
    status: 'AKTIF',
  },
  {
    id: 'usr-daftung',
    name: 'Hendra Prasetyo',
    username: 'admindaftung',
    role: 'Admin Daftung',
    unit: 'UP3 Banten Selatan',
    nip: '9114002CD',
    phone: '0812-3000-0003',
    email: 'daftung.up3bts@pln.co.id',
    status: 'AKTIF',
  },
  {
    id: 'usr-adminwo',
    name: 'Faisal Reza, S.T.',
    username: 'adminwo',
    role: 'Admin WO',
    unit: 'UP3 Banten Selatan',
    nip: '8913003GH',
    phone: '0811-4000-0004',
    email: 'wo.up3bts@pln.co.id',
    status: 'AKTIF',
  },
  {
    id: 'usr-pengawas-hasian',
    name: 'Hasian Sitorus',
    username: 'pengawas.hasian',
    role: 'Pengawas',
    supervisorId: 'sup-1',
    supervisorName: 'Hasian Sitorus',
    unit: 'UP3 Banten Selatan (TC Lola Konstruksi)',
    nip: '8914234ZY',
    phone: '0812-3456-7890',
    email: 'hasian.sitorus@pln.co.id',
    status: 'AKTIF',
  },
  {
    id: 'usr-pengawas-daud',
    name: 'Daud Febrizer',
    username: 'pengawas.daud',
    role: 'Pengawas',
    supervisorId: 'sup-3',
    supervisorName: 'Daud Febrizer',
    unit: 'ULP Rangkasbitung (TL Teknik)',
    nip: '9417652CD',
    phone: '0811-2233-4455',
    email: 'daud.febrizer@pln.co.id',
    status: 'AKTIF',
  },
  {
    id: 'usr-vendor-hilman',
    name: 'Hilman Sukmana (PT. HILMAN)',
    username: 'vendor.hilman',
    role: 'Vendor',
    vendorId: 'v-1',
    vendorName: 'PT. HILMAN PRIMA PERKASA',
    phone: '(0252) 201889',
    email: 'kontrak@hilmanprima.co.id',
    status: 'AKTIF',
  },
  {
    id: 'usr-vendor-energi',
    name: 'Bambang Irawan (PT. ENERGI BANTEN)',
    username: 'vendor.energi',
    role: 'Vendor',
    vendorId: 'v-4',
    vendorName: 'PT. ENERGI BANTEN SEJAHTERA',
    phone: '(0254) 849200',
    email: 'info@energibanten.co.id',
    status: 'AKTIF',
  },
  {
    id: 'usr-gudang',
    name: 'Siti Rahmawati',
    username: 'admingudang',
    role: 'Admin Gudang',
    unit: 'Gudang Logistik UP3 Banten Selatan',
    nip: '9316004KL',
    phone: '0812-7000-0007',
    email: 'gudang.up3bts@pln.co.id',
    status: 'AKTIF',
  },
  {
    id: 'usr-asman',
    name: 'Wegig Didik Kurniawan',
    username: 'asman.konstruksi',
    role: 'Approval',
    unit: 'Asisten Manajer Konstruksi UP3 BTS',
    nip: '8511005MN',
    phone: '0811-9000-0009',
    email: 'asman.konstruksi@pln.co.id',
    status: 'AKTIF',
  },
];

// ============================================================================
// HAK AKSES HALAMAN / MENU SIDEBAR
// ============================================================================
export const PAGE_PERMISSIONS: Record<string, Role[]> = {
  dashboard: ['Super Admin', 'Admin Survey', 'Admin Daftung', 'Admin WO', 'Pengawas', 'Vendor', 'Admin Gudang', 'Approval'],
  survey: ['Super Admin', 'Admin Survey', 'Admin Daftung', 'Admin WO'],
  pradaftung: ['Super Admin', 'Admin Daftung', 'Admin Survey', 'Admin WO'],
  wo: ['Super Admin', 'Admin WO', 'Admin Daftung', 'Pengawas', 'Vendor', 'Admin Gudang', 'Approval'],
  'persetujuan-wo': ['Super Admin', 'Approval', 'Admin WO'],
  daftung: ['Super Admin', 'Admin Daftung', 'Admin WO'],
  'reservasi-material': ['Super Admin', 'Pengawas', 'Admin Gudang', 'Admin WO', 'Vendor'],
  'verifikasi-pengawas': ['Super Admin', 'Pengawas', 'Admin WO', 'Vendor'],
  'vendor-ambil': ['Super Admin', 'Vendor', 'Pengawas', 'Admin WO', 'Admin Gudang'],
  'sweeping-material': ['Super Admin', 'Vendor', 'Pengawas', 'Admin Gudang', 'Admin WO'],
  'stok-gudang': ['Super Admin', 'Admin Gudang', 'Admin WO', 'Admin Daftung', 'Pengawas', 'Vendor'],
  'mutasi-material': ['Super Admin', 'Admin Gudang', 'Admin WO', 'Pengawas'],
  'analisis-material': ['Super Admin', 'Admin Daftung', 'Admin Gudang', 'Admin WO', 'Pengawas'],
  kontrak: ['Super Admin', 'Admin Daftung', 'Admin WO'],
  'master-material': ['Super Admin', 'Admin Daftung', 'Admin WO', 'Admin Gudang'],
  pengawas: ['Super Admin', 'Admin Daftung', 'Admin WO'],
  khs: ['Super Admin', 'Admin Daftung', 'Admin WO', 'Approval', 'Pengawas', 'Vendor'],
  std: ['Super Admin', 'Admin Survey', 'Admin Daftung', 'Admin WO', 'Pengawas'],
  'penyulang-ulp': ['Super Admin', 'Admin Survey', 'Admin Daftung', 'Admin WO', 'Pengawas'],
  audit: ['Super Admin', 'Admin Daftung', 'Admin WO', 'Approval'],
  pengaturan: ['Super Admin'],
};

export function canAccessPage(role: Role, pageId: string, modulePermissions?: string[]): boolean {
  if (role === 'Super Admin') return true;
  if (modulePermissions) return modulePermissions.includes(pageId);
  return false;
}

// ============================================================================
// FILTER DATA WORK ORDER BERDASARKAN KEPEMILIKAN / PENUGASAN (DATA SCOPING)
// ============================================================================
export function filterWorkOrdersForUser(
  workOrders: WorkOrderRecord[],
  user?: UserProfile | null
): WorkOrderRecord[] {
  if (!user || user.role === 'Super Admin' || user.role === 'Admin WO' || user.role === 'Admin Daftung' || user.role === 'Admin Gudang' || user.role === 'Approval') {
    return workOrders;
  }

  // Jika role Vendor: hanya tampilkan WO miliknya
  if (user.role === 'Vendor') {
    const targetVendor = (user.vendorName || '').toLowerCase().trim();
    if (!targetVendor) return [];
    return workOrders.filter((w) => {
      const matchName = (w.vendor || '').toLowerCase().trim() === targetVendor;
      return matchName;
    });
  }

  // Jika role Pengawas: hanya tampilkan WO yang ditugaskan kepadanya
  if (user.role === 'Pengawas') {
    const supName = (user.supervisorName || user.name || '').toLowerCase().trim();
    return workOrders.filter((w) => {
      return containsNameToken(w.supervisor1 || '', supName) || containsNameToken(w.supervisor2 || '', supName) || containsNameToken(w.supervisor || '', supName);
    });
  }

  return workOrders;
}

function containsNameToken(raw: string, candidate: string): boolean {
  const text = raw.toLowerCase().trim();
  const value = candidate.toLowerCase().trim();
  if (!text || !value) return false;
  const escaped = value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?:^|[^\\p{L}\\p{N}])${escaped}(?:$|[^\\p{L}\\p{N}])`, 'u').test(text);
}

/** Scope data operasional sensitif di server sebelum dikirim ke klien. */
export function scopeStateForUser<T extends Record<string, unknown>>(state: T, user: UserProfile): T {
  const scoped = { ...state } as Record<string, unknown>;
  const denySlices = (keys: string[]) => {
    for (const key of keys) {
      if (Array.isArray(scoped[key])) scoped[key] = [];
      else if (scoped[key] && typeof scoped[key] === 'object') scoped[key] = {};
    }
  };
  if (user.modulePermissions && user.role !== 'Super Admin') {
    const grants = new Set(user.modulePermissions);
    for (const [slice, modules] of Object.entries(SLICE_READ_MODULES)) {
      if (modules.some((moduleId) => grants.has(moduleId))) continue;
      if (Array.isArray(scoped[slice])) scoped[slice] = [];
      else if (scoped[slice] && typeof scoped[slice] === 'object') scoped[slice] = {};
    }
    return scoped as T;
  }
  if (user.role === 'Admin Survey') {
    denySlices(['workOrders', 'reservationTransactions', 'vendorPickupTransactions', 'vendors', 'contracts', 'materialContracts', 'supervisors', 'stocks', 'sweepings', 'audits', 'customKhsPrices', 'khsCatalogOverrides', 'materialCodeMap']);
    return scoped as T;
  }
  if (user.role === 'Approval') {
    denySlices(['surveys', 'reservationTransactions', 'vendorPickupTransactions', 'vendors', 'contracts', 'materialContracts', 'supervisors', 'stocks', 'sweepings', 'constructionRules', 'materialCodeMap', 'penyulangs', 'ulps']);
    return scoped as T;
  }
  if (user.role === 'Admin Gudang') {
    denySlices(['surveys', 'daftungs', 'constructionRules', 'customKhsPrices', 'khsCatalogOverrides', 'materialCodeMap', 'penyulangs', 'ulps']);
    return scoped as T;
  }
  if (user.role !== 'Vendor' && user.role !== 'Pengawas') return state;
  const workOrders = Array.isArray(state.workOrders)
    ? filterWorkOrdersForUser(state.workOrders as WorkOrderRecord[], user)
    : [];
  const woIds = new Set(workOrders.map((wo) => wo.id));
  const relatedSurveyIds = new Set(workOrders.map((wo) => wo.surveyId).filter((id): id is string => Boolean(id)));
  const relatedDaftungIds = new Set(workOrders.map((wo) => wo.daftungId).filter((id): id is string => Boolean(id)));
  scoped.workOrders = workOrders;
  scoped.reservationTransactions = Array.isArray(state.reservationTransactions)
    ? state.reservationTransactions.filter((row) => woIds.has(String((row as { woId?: unknown }).woId)))
    : [];
  scoped.vendorPickupTransactions = Array.isArray(state.vendorPickupTransactions)
    ? state.vendorPickupTransactions.filter((row) => woIds.has(String((row as { woId?: unknown }).woId)))
    : [];
  scoped.surveys = Array.isArray(state.surveys)
    ? state.surveys.filter((row) => relatedSurveyIds.has((row as SurveyRecord).id))
    : [];
  const surveyIds = new Set((scoped.surveys as SurveyRecord[]).map((row) => row.id));
  scoped.daftungs = Array.isArray(state.daftungs)
    ? state.daftungs.filter((row) => relatedDaftungIds.has(String((row as { id?: unknown }).id)) || surveyIds.has(String((row as { surveyId?: unknown }).surveyId)))
    : [];
  scoped.audits = [];
  scoped.sweepings = Array.isArray(state.sweepings)
    ? state.sweepings.filter((row) => {
        const swp = row as { woIds?: string[]; pelaksana?: string };
        const linkedIds = Array.isArray(swp.woIds) ? swp.woIds : [];
        if (linkedIds.length === 0 || !linkedIds.every((id) => woIds.has(id))) return false;
        return user.role !== 'Vendor' || (Boolean(user.vendorName) && (swp.pelaksana || '').toLowerCase() === user.vendorName!.toLowerCase());
      })
    : [];
  if (user.role === 'Vendor') {
    scoped.vendors = Array.isArray(state.vendors)
      ? state.vendors.filter((row) => String((row as { name?: unknown }).name || '').toLowerCase() === (user.vendorName || '').toLowerCase())
      : [];
    scoped.contracts = Array.isArray(state.contracts)
      ? state.contracts.filter((row) => String((row as { vendorName?: unknown }).vendorName || '').toLowerCase() === (user.vendorName || '').toLowerCase())
      : [];
    scoped.supervisors = [];
    scoped.materialContracts = [];
  }
  return scoped as T;
}

// ============================================================================
// KUNCI BERTAHAP SURVEY LAPANGAN
// ============================================================================
export function isSurveyEditable(
  survey: SurveyRecord,
  role: Role,
  relatedWoCount: number = 0
): { editable: boolean; reason?: string } {
  // Super Admin selalu memiliki wewenang override
  if (role === 'Super Admin') {
    return { editable: true };
  }

  // Jika sudah terbit Work Order dari survey ini -> TERKUNCI PERMANEN
  if (relatedWoCount > 0) {
    return {
      editable: false,
      reason: 'Survey telah terbit Work Order resmi. Koreksi teknis hanya dapat dilakukan melalui revisi volume WO.',
    };
  }

  // Jika sedang diverifikasi AP2T atau sudah masuk Daftung -> TERKUNCI
  if (survey.status === 'Masuk Antrean AP2T') {
    return {
      editable: false,
      reason: 'Survey sedang dalam antrean verifikasi AP2T oleh Admin Daftung.',
    };
  }

  if (survey.status === 'Terverifikasi' || survey.status === 'Siap Apply WO') {
    return {
      editable: false,
      reason: 'Survey telah diverifikasi oleh Admin Daftung. Minta Admin Daftung mengembalikan status ke "Perlu Revisi" jika ingin mengubah.',
    };
  }

  // Status Draf atau Perlu Revisi -> BEBAS DIUBAH
  if (survey.status === 'Draf' || survey.status === 'Perlu Revisi' || survey.isOfflineDraft) {
    return { editable: true };
  }

  return { editable: true };
}
