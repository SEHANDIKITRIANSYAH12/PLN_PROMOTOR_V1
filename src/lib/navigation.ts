import type { ComponentType } from 'react';
import {
  LayoutGrid,
  Crosshair,
  FileText,
  Layers,
  HardHat,
  UserCheck,
  ShieldCheck,
  ArrowLeftRight,
  HardDrive,
  FileCheck2,
  Warehouse,
  Boxes,
  Settings,
  FileSpreadsheet,
  History,
  Calculator,
  ClipboardCheck,
  Zap,
} from 'lucide-react';
import type { AppModuleId } from '@/lib/rbac';

export interface NavItemConfig {
  id: AppModuleId;
  /** Label ringkas yang tampil di Sidebar */
  label: string;
  /** Judul halaman di Top Navbar */
  title: string;
  /** Deskripsi singkat di bawah judul Top Navbar */
  subtitle: string;
  icon: ComponentType<{ className?: string }>;
}

export interface NavGroupConfig {
  id: string;
  title: string;
  items: NavItemConfig[];
}

/**
 * Single Source of Truth untuk struktur navigasi Sidebar & judul Navbar (OCP + DIP).
 * Penambahan atau perubahan label menu cukup dilakukan di sini.
 */
export const NAV_GROUPS: readonly NavGroupConfig[] = [
  {
    id: 'workspace',
    title: 'UTAMA',
    items: [
      {
        id: 'dashboard',
        label: 'Dashboard',
        title: 'DASHBOARD PROMOTOR',
        subtitle: 'Ringkasan alur survey, daftung, Work Order, dan eksekusi lapangan',
        icon: LayoutGrid,
      },
      {
        id: 'survey',
        label: 'Survey Pelanggan',
        title: 'SURVEY PELANGGAN',
        subtitle: 'Proses survey lapangan & kalkulasi kebutuhan material otomatis',
        icon: Crosshair,
      },
      {
        id: 'pradaftung',
        label: 'Potensi Daftung',
        title: 'POTENSI DAFTUNG',
        subtitle: 'Verifikasi pembayaran AP2T & kesiapan calon pelanggan sebelum terbit WO',
        icon: FileCheck2,
      },
    ],
  },
  {
    id: 'pelaksanaan',
    title: 'WORK ORDER',
    items: [
      {
        id: 'wo',
        label: 'Work Order',
        title: 'WORK ORDER (WO)',
        subtitle: 'Penerbitan perintah kerja, penugasan vendor jasa, dan alokasi pagu kontrak',
        icon: HardHat,
      },
      {
        id: 'persetujuan-wo',
        label: 'Persetujuan WO',
        title: 'PERSETUJUAN WORK ORDER',
        subtitle: 'Approval Asman atas WO, revisi volume, dan pengesahan beban pagu kontrak',
        icon: ShieldCheck,
      },
      {
        id: 'daftung',
        label: 'Daftar Tunggu (Daftung)',
        title: 'DAFTAR TUNGGU (DAFTUNG)',
        subtitle: 'Monitoring progres pelanggan yang telah terbit WO hingga selesai konstruksi',
        icon: FileText,
      },
    ],
  },
  {
    id: 'lapangan',
    title: 'LAPANGAN & EKSEKUSI',
    items: [
      {
        id: 'reservasi-material',
        label: 'Reservasi Material',
        title: 'RESERVASI MATERIAL',
        subtitle: 'Alokasi stok gudang PLN, nomor reservasi SAP/Non-SAP, substitusi & hold',
        icon: Boxes,
      },
      {
        id: 'vendor-ambil',
        label: 'Pengambilan & Retur',
        title: 'PENGAMBILAN & RETUR VENDOR',
        subtitle: 'Pengambilan material TUG-9, unggah Surat Jalan, progres jasa & retur TUG-10',
        icon: HardDrive,
      },
      {
        id: 'verifikasi-pengawas',
        label: 'Verifikasi & Progres',
        title: 'VERIFIKASI & PROGRES LAPANGAN',
        subtitle: 'Verifikasi fisik Surat Jalan, progres jasa konstruksi, closeout & opname retur',
        icon: UserCheck,
      },
      {
        id: 'sweeping-material',
        label: 'Sweeping Material',
        title: 'SWEEPING MATERIAL',
        subtitle: 'Rekonsiliasi akhir pengambilan (TUG-9), terpasang lapangan, dan retur (TUG-10)',
        icon: ClipboardCheck,
      },
    ],
  },
  {
    id: 'persediaan',
    title: 'GUDANG & STOK',
    items: [
      {
        id: 'stok-gudang',
        label: 'Stok & Analisis Material',
        title: 'STOK & ANALISIS MATERIAL',
        subtitle: 'Saldo stok fisik gudang UP3 & proyeksi kebutuhan dari Survey, Daftung, dan WO',
        icon: Warehouse,
      },
      {
        id: 'mutasi-material',
        label: 'Mutasi Gudang (GI)',
        title: 'MUTASI GUDANG (GI SAP)',
        subtitle: 'Buku besar barang keluar, posting Good Issue (GI), dan verifikasi retur TUG-10',
        icon: ArrowLeftRight,
      },
    ],
  },
  {
    id: 'master',
    title: 'MASTER DATA',
    items: [
      {
        id: 'kontrak',
        label: 'Kontrak Jasa & Vendor',
        title: 'KONTRAK JASA & VENDOR',
        subtitle: 'Master vendor jasa, SPK rekanan, pagu anggaran, dan realisasi terpakai WO',
        icon: FileSpreadsheet,
      },
      {
        id: 'master-material',
        label: 'Kontrak Pengadaan Material',
        title: 'KONTRAK PENGADAAN MATERIAL',
        subtitle: 'SPK pabrikan, HPS/RAB Nodin, masa kontrak, & pasokan material ke gudang UP3',
        icon: Boxes,
      },
      {
        id: 'khs',
        label: 'Daftar Harga Satuan (KHS)',
        title: 'DAFTAR HARGA SATUAN (KHS)',
        subtitle: 'Katalog harga satuan material dan jasa distribusi WO Paket 1 & 2',
        icon: Calculator,
      },
      {
        id: 'pengawas',
        label: 'Data Pengawas',
        title: 'DATA PENGAWAS',
        subtitle: 'Data pengawas teknik 1 & 2, unit kerja, dan cakupan wilayah pengawasan',
        icon: UserCheck,
      },
      {
        id: 'std',
        label: 'Standar Konstruksi',
        title: 'STANDAR KONSTRUKSI',
        subtitle: 'Master matriks konstruksi TM/TR, BOM material standar, dan pembatas daya',
        icon: Layers,
      },
      {
        id: 'penyulang-ulp',
        label: 'Penyulang & ULP',
        title: 'PENYULANG & ULP',
        subtitle: 'Master data jaringan penyulang, gardu induk, dan Unit Layanan Pelanggan (ULP)',
        icon: Zap,
      },
    ],
  },
  {
    id: 'sistem',
    title: 'SISTEM',
    items: [
      {
        id: 'audit',
        label: 'Audit Log Aktivitas',
        title: 'AUDIT LOG AKTIVITAS',
        subtitle: 'Jejak rekam historis setiap aktivitas pengguna di sistem',
        icon: History,
      },
      {
        id: 'pengaturan',
        label: 'Pengaturan & User',
        title: 'PENGATURAN & USER',
        subtitle: 'Manajemen akun pengguna, hak akses role, dan konfigurasi sistem',
        icon: Settings,
      },
    ],
  },
];

const NAV_ITEM_BY_ID = new Map<string, NavItemConfig>(
  NAV_GROUPS.flatMap((group) => group.items.map((item) => [item.id, item] as const))
);

export function getNavHeaderInfo(pageId: string): { title: string; sub: string } {
  const item = NAV_ITEM_BY_ID.get(pageId);
  if (!item) {
    return { title: 'PROMOTOR PLN', sub: 'Sistem Monitoring & Material Kontrol' };
  }
  return { title: item.title, sub: item.subtitle };
}

export function getDefaultOpenNavGroups(): Record<string, boolean> {
  return Object.fromEntries(NAV_GROUPS.map((g) => [g.id, true]));
}
