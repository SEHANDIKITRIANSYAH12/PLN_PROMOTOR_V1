export const APP_MODULES = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'survey', label: 'Survey Pelanggan' },
  { id: 'pradaftung', label: 'Pra Daftung' },
  { id: 'persetujuan-wo', label: 'Persetujuan WO' },
  { id: 'wo', label: 'Work Order' },
  { id: 'daftung', label: 'Daftung' },
  { id: 'reservasi-material', label: 'Reservasi Material' },
  { id: 'verifikasi-pengawas', label: 'Verifikasi Pengawas' },
  { id: 'vendor-ambil', label: 'Pengambilan Vendor' },
  { id: 'sweeping-material', label: 'Sweeping Material' },
  { id: 'stok-gudang', label: 'Stok Gudang' },
  { id: 'mutasi-material', label: 'Mutasi Material' },
  { id: 'analisis-material', label: 'Analisis Material' },
  { id: 'kontrak', label: 'Kontrak Jasa & Vendor' },
  { id: 'master-material', label: 'Kontrak Pengadaan Material' },
  { id: 'khs', label: 'Daftar Harga Satuan (KHS)' },
  { id: 'pengawas', label: 'Data Pengawas' },
  { id: 'std', label: 'Standar Konstruksi' },
  { id: 'penyulang-ulp', label: 'Penyulang & ULP' },
  { id: 'audit', label: 'Audit Log Aktivitas' },
  { id: 'pengaturan', label: 'Pengaturan & User' },
] as const;

export type AppModuleId = (typeof APP_MODULES)[number]['id'];

// Hanya Super Admin yang merupakan role khusus. Semua role operasional dibuat manual.
export const BUILT_IN_ROLES = ['Super Admin'] as const;

export const SLICE_MODULES: Record<string, AppModuleId[]> = {
  surveys: ['survey'],
  daftungs: ['daftung', 'pradaftung'],
  workOrders: ['wo', 'reservasi-material', 'verifikasi-pengawas', 'vendor-ambil', 'sweeping-material', 'stok-gudang', 'mutasi-material'],
  reservationTransactions: ['reservasi-material', 'vendor-ambil', 'mutasi-material'],
  vendorPickupTransactions: ['vendor-ambil', 'mutasi-material'],
  vendors: ['kontrak'],
  contracts: ['kontrak'],
  materialContracts: ['master-material'],
  supervisors: ['pengawas'],
  stocks: ['stok-gudang', 'mutasi-material', 'reservasi-material'],
  sweepings: ['sweeping-material'],
  audits: ['audit'],
  constructionRules: ['std'],
  customKhsPrices: ['khs'],
  khsCatalogOverrides: ['khs'],
  materialCodeMap: ['mutasi-material'],
  penyulangs: ['survey', 'std', 'penyulang-ulp'],
  ulps: ['survey', 'std', 'penyulang-ulp'],
};

export const SLICE_READ_MODULES: Record<string, AppModuleId[]> = {
  ...SLICE_MODULES,
  daftungs: ['daftung', 'pradaftung', 'persetujuan-wo'],
  workOrders: [...SLICE_MODULES.workOrders, 'persetujuan-wo'],
};

export function normalizeModulePermissions(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const valid = new Set<string>(APP_MODULES.map((module) => module.id));
  return [...new Set(value.filter((item): item is string => typeof item === 'string' && valid.has(item) && item !== 'pengaturan'))];
}
