'use client';

import React, { useState, useMemo, useRef } from 'react';
import * as XLSX from 'xlsx';
import { usePromotorStore } from '@/store/usePromotorStore';
import {
  resolveKhsCatalog,
  getSubSectionsForPaket,
  ResolvedKhsItem,
} from '@/lib/khsCatalog';
import type { KhsCatalogOverrideRecord } from '@/types';
import { EditActionButton, DeleteActionButton } from '@/components/ActionIconButtons';
import {
  Search,
  RotateCcw,
  Download,
  Upload,
  Printer,
  Sparkles,
  Package,
  Layers,
  Coins,
  Plus,
  Percent,
  Power,
  X,
  CheckCircle2,
  ShieldAlert,
} from 'lucide-react';
import { Pagination } from '@/components/Pagination';

const toOverridePayload = (item: ResolvedKhsItem): KhsCatalogOverrideRecord => ({
  id: item.id,
  paket: item.paket,
  section: item.section,
  subSection: item.subSection,
  no: item.no,
  kode: item.kode,
  desc: item.desc,
  sat: item.sat,
  hargaSatuan: item.hargaSatuan,
  keterangan: item.keterangan,
  tahunBerlaku: item.tahunBerlaku || '2026',
  isCustom: item.isCustom,
  isActive: item.isActive,
});

export const MasterKhsView: React.FC = () => {
  const {
    currentRole,
    customKhsPrices,
    khsCatalogOverrides,
    upsertKhsOverride,
    toggleKhsItemActive,
    deleteKhsItem,
    bulkAdjustKhsPrices,
    importKhsOverrides,
    resetKhsPrice,
    resetAllKhsPrices,
    showToast,
  } = usePromotorStore();

  const canManageKhs =
    currentRole === 'Super Admin' ||
    currentRole === 'Admin WO' ||
    currentRole === 'Admin Daftung';

  const [activeTab, setActiveTab] = useState<'paket1' | 'paket2'>('paket1');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedSubKategori, setSelectedSubKategori] = useState<string>('ALL');
  const [kategoriFilter, setKategoriFilter] = useState<'ALL' | 'JASA' | 'MATERIAL'>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'CUSTOM' | 'NEW' | 'INACTIVE'>('ALL');
  const [viewMode, setViewMode] = useState<'sheet' | 'paginated'>('paginated');

  // Pagination default 10 baris
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // Modal Create / Edit Item
  const [formModal, setFormModal] = useState<{
    mode: 'create' | 'edit';
    id: string;
    paket: 'paket1' | 'paket2';
    section: 'JASA' | 'MATERIAL';
    subSection: string;
    no: string;
    kode: string;
    desc: string;
    sat: string;
    hargaSatuan: string;
    defaultPrice: number;
    tahunBerlaku: string;
    keterangan: string;
    reason: string;
    isCustom: boolean;
    isActive: boolean;
  } | null>(null);

  // Modal Penyesuaian Massal (%)
  const [bulkModalOpen, setBulkModalOpen] = useState(false);
  const [bulkPercent, setBulkPercent] = useState<string>('5');
  const [bulkYear, setBulkYear] = useState<string>(String(new Date().getFullYear()));
  const [bulkReason, setBulkReason] = useState<string>('');

  // Modal Preview Import Excel
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [importPreview, setImportPreview] = useState<{
    fileName: string;
    entries: KhsCatalogOverrideRecord[];
    updatedCount: number;
    createdCount: number;
    reason: string;
  } | null>(null);

  // Hitungan badge tab
  const paket1Dataset = useMemo(
    () => resolveKhsCatalog('paket1', customKhsPrices, khsCatalogOverrides),
    [customKhsPrices, khsCatalogOverrides]
  );
  const paket2Dataset = useMemo(
    () => resolveKhsCatalog('paket2', customKhsPrices, khsCatalogOverrides),
    [customKhsPrices, khsCatalogOverrides]
  );
  const activeDataset: ResolvedKhsItem[] = activeTab === 'paket1' ? paket1Dataset : paket2Dataset;

  const subKategoris = useMemo(
    () => getSubSectionsForPaket(activeTab, kategoriFilter === 'ALL' ? undefined : kategoriFilter, khsCatalogOverrides),
    [activeTab, kategoriFilter, khsCatalogOverrides]
  );

  const nonHeaderItems = useMemo(() => activeDataset.filter((i) => !i.isHeader), [activeDataset]);
  const totalItems = nonHeaderItems.length;
  const totalMaterialCount = useMemo(
    () => nonHeaderItems.filter((i) => i.section === 'MATERIAL').length,
    [nonHeaderItems]
  );
  const totalJasaCount = useMemo(
    () => nonHeaderItems.filter((i) => i.section === 'JASA').length,
    [nonHeaderItems]
  );
  const customItemsInTab = useMemo(
    () => nonHeaderItems.filter((i) => i.isOverridden && !i.isCustom).length,
    [nonHeaderItems]
  );
  const newCustomInTab = useMemo(
    () => nonHeaderItems.filter((i) => i.isCustom).length,
    [nonHeaderItems]
  );
  const inactiveInTab = useMemo(
    () => nonHeaderItems.filter((i) => !i.isActive).length,
    [nonHeaderItems]
  );

  const totalModificationsAcrossAll = useMemo(() => {
    const ids = new Set<string>([
      ...Object.keys(customKhsPrices),
      ...khsCatalogOverrides.map((o) => o.id),
    ]);
    return ids.size;
  }, [customKhsPrices, khsCatalogOverrides]);

  // Filter rows
  const filteredRows = useMemo(() => {
    const hasFilter =
      searchTerm.trim() !== '' ||
      selectedSubKategori !== 'ALL' ||
      kategoriFilter !== 'ALL' ||
      statusFilter !== 'ALL';
    if (!hasFilter) return activeDataset;

    const q = searchTerm.toLowerCase().trim();
    return activeDataset.filter((item) => {
      if (item.isHeader) {
        if (kategoriFilter !== 'ALL' && item.section !== kategoriFilter) return false;
        if (selectedSubKategori !== 'ALL' && item.subSection !== selectedSubKategori) return false;
        return !q && statusFilter === 'ALL';
      }

      if (selectedSubKategori !== 'ALL' && item.subSection !== selectedSubKategori) return false;
      if (kategoriFilter !== 'ALL' && item.section !== kategoriFilter) return false;
      if (statusFilter === 'CUSTOM' && !item.isOverridden) return false;
      if (statusFilter === 'NEW' && !item.isCustom) return false;
      if (statusFilter === 'INACTIVE' && item.isActive) return false;

      if (q) {
        const matchDesc = item.desc.toLowerCase().includes(q);
        const matchNo = item.no.toLowerCase().includes(q);
        const matchKode = item.kode.toLowerCase().includes(q);
        const matchKet = item.keterangan.toLowerCase().includes(q);
        const matchSub = item.subSection.toLowerCase().includes(q);
        if (!matchDesc && !matchNo && !matchKode && !matchKet && !matchSub) return false;
      }

      return true;
    });
  }, [activeDataset, searchTerm, selectedSubKategori, kategoriFilter, statusFilter]);

  const nonHeaderFilteredRows = useMemo(
    () => filteredRows.filter((r) => !r.isHeader),
    [filteredRows]
  );

  const safeKhsPage = Math.min(
    currentPage,
    Math.max(1, Math.ceil(nonHeaderFilteredRows.length / pageSize))
  );

  const paginatedRows = useMemo(() => {
    const start = (safeKhsPage - 1) * pageSize;
    return nonHeaderFilteredRows.slice(start, start + pageSize);
  }, [nonHeaderFilteredRows, safeKhsPage, pageSize]);

  // Buka Modal Tambah Item Baru
  const handleOpenCreate = () => {
    const defaultSection = kategoriFilter === 'MATERIAL' ? 'MATERIAL' : 'JASA';
    const subs = getSubSectionsForPaket(activeTab, defaultSection, khsCatalogOverrides);
    setFormModal({
      mode: 'create',
      id: `khs-${activeTab === 'paket1' ? 'p1' : 'p2'}-${Date.now().toString(36)}`,
      paket: activeTab,
      section: defaultSection,
      subSection: subs[0] || (defaultSection === 'JASA' ? 'ITEM JASA TAMBAHAN KHS' : 'ITEM MATERIAL TAMBAHAN KHS'),
      no: 'NEW',
      kode: '',
      desc: '',
      sat: defaultSection === 'JASA' ? 'ls' : 'bh',
      hargaSatuan: '',
      defaultPrice: 0,
      tahunBerlaku: String(new Date().getFullYear()),
      keterangan: 'KHS WO PLN',
      reason: '',
      isCustom: true,
      isActive: true,
    });
  };

  // Buka Modal Edit Item
  const handleOpenEdit = (item: ResolvedKhsItem) => {
    setFormModal({
      mode: 'edit',
      id: item.id,
      paket: item.paket,
      section: item.section,
      subSection: item.subSection,
      no: item.no,
      kode: item.kode,
      desc: item.desc,
      sat: item.sat,
      hargaSatuan: String(item.hargaSatuan),
      defaultPrice: item.defaultHargaSatuan,
      tahunBerlaku: item.tahunBerlaku || '2026',
      keterangan: item.keterangan || 'KHS WO PLN',
      reason: '',
      isCustom: item.isCustom,
      isActive: item.isActive,
    });
  };

  const handleSaveForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formModal) return;
    const desc = formModal.desc.trim();
    if (!desc) {
      showToast('⚠ Uraian pekerjaan / material wajib diisi.');
      return;
    }
    const numPrice = parseFloat(formModal.hargaSatuan.replace(/[^0-9.]/g, ''));
    if (isNaN(numPrice) || numPrice < 0) {
      showToast('⚠ Harga satuan harus berupa angka valid (>= 0).');
      return;
    }

    const saved = upsertKhsOverride(
      {
        id: formModal.id,
        paket: formModal.paket,
        section: formModal.section,
        subSection: formModal.subSection.trim() || 'LAIN-LAIN',
        no: formModal.no.trim() || 'NEW',
        kode: formModal.kode.trim(),
        desc,
        sat: formModal.sat.trim() || 'ls',
        hargaSatuan: Math.round(numPrice),
        keterangan: formModal.keterangan.trim() || 'KHS WO PLN',
        tahunBerlaku: formModal.tahunBerlaku.trim() || String(new Date().getFullYear()),
        isCustom: formModal.isCustom,
        isActive: formModal.isActive,
      },
      formModal.reason.trim() || undefined
    );

    if (saved) setFormModal(null);
  };

  // Apply Penyesuaian Massal (%)
  const bulkTargetItems = useMemo(
    () => nonHeaderFilteredRows.filter((r) => r.isActive),
    [nonHeaderFilteredRows]
  );

  const handleApplyBulk = (e: React.FormEvent) => {
    e.preventDefault();
    const pct = parseFloat(bulkPercent);
    if (isNaN(pct) || pct < -90 || pct > 500) {
      showToast('⚠ Persentase penyesuaian harus di antara -90% sampai +500%.');
      return;
    }
    const count = bulkAdjustKhsPrices({
      paket: activeTab,
      entries: bulkTargetItems.map(toOverridePayload),
      percent: pct,
      tahunBerlaku: bulkYear.trim() || undefined,
      reason: bulkReason.trim() || undefined,
    });
    if (count > 0) setBulkModalOpen(false);
  };

  // Export Excel (.xlsx) - format siap edit & re-import
  const handleExportExcel = () => {
    const rows = nonHeaderFilteredRows.map((it) => ({
      ID: it.id,
      Paket: it.paket,
      Kategori: it.section,
      SubKelompok: it.subSection,
      No: it.no || '',
      KodeMaterial: it.kode || '',
      Uraian: it.desc,
      Satuan: it.sat || '',
      HargaStandar: it.defaultHargaSatuan,
      HargaSatuan: it.hargaSatuan,
      TahunBerlaku: it.tahunBerlaku || '2026',
      Keterangan: it.keterangan || '',
      StatusAktif: it.isActive ? 'AKTIF' : 'NONAKTIF',
    }));

    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, activeTab === 'paket1' ? 'WO PAKET 1' : 'WO PAKET 2');
    XLSX.writeFile(wb, `Master_HS_${activeTab.toUpperCase()}_${new Date().getFullYear()}.xlsx`);
    showToast(`✓ Export Excel (${rows.length} item) berhasil diunduh.`);
  };

  // Import Excel (.xlsx / .csv) -> Preview sebelum simpan
  const handleExcelFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      const firstSheet = wb.SheetNames[0];
      if (!firstSheet) {
        showToast('⚠ File Excel tidak memiliki sheet.');
        return;
      }
      const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[firstSheet]);
      if (rawRows.length === 0) {
        showToast('⚠ Sheet Excel kosong.');
        return;
      }

      const existingMap = new Map<string, ResolvedKhsItem>(
        [...paket1Dataset, ...paket2Dataset]
          .filter((r) => !r.isHeader)
          .map((r) => [r.id, r])
      );

      const entries: KhsCatalogOverrideRecord[] = [];
      let updatedCount = 0;
      let createdCount = 0;

      rawRows.forEach((row, idx) => {
        const rawId = String(row.ID ?? row.id ?? '').trim();
        const rawDesc = String(row.Uraian ?? row.uraian ?? row.Deskripsi ?? row.desc ?? '').trim();
        const priceVal = Number(row.HargaSatuan ?? row.hargaSatuan ?? row['Harga Satuan'] ?? NaN);
        if (!rawDesc || isNaN(priceVal) || priceVal < 0) return;

        const existing = rawId ? existingMap.get(rawId) : undefined;
        const paketRaw = String(row.Paket ?? row.paket ?? existing?.paket ?? activeTab).toLowerCase();
        const paket: 'paket1' | 'paket2' = paketRaw.includes('2') ? 'paket2' : 'paket1';
        const secRaw = String(row.Kategori ?? row.kategori ?? row.Section ?? existing?.section ?? 'JASA').toUpperCase();
        const section: 'MATERIAL' | 'JASA' = secRaw === 'MATERIAL' ? 'MATERIAL' : 'JASA';
        const subSection = String(row.SubKelompok ?? row.subSection ?? existing?.subSection ?? 'ITEM KHS IMPORT').trim();
        const no = String(row.No ?? row.no ?? existing?.no ?? 'NEW').trim();
        const kode = String(row.KodeMaterial ?? row.kode ?? existing?.kode ?? '').trim();
        const sat = String(row.Satuan ?? row.sat ?? existing?.sat ?? 'ls').trim();
        const tahunBerlaku = String(row.TahunBerlaku ?? row.tahunBerlaku ?? existing?.tahunBerlaku ?? new Date().getFullYear()).trim();
        const keterangan = String(row.Keterangan ?? row.keterangan ?? existing?.keterangan ?? 'Import KHS').trim();
        const statusStr = String(row.StatusAktif ?? row.status ?? 'AKTIF').toUpperCase();
        const isActive = statusStr !== 'NONAKTIF' && statusStr !== 'FALSE';
        const roundedPrice = Math.round(priceVal);

        if (existing) {
          const changed =
            existing.hargaSatuan !== roundedPrice ||
            existing.desc !== rawDesc ||
            existing.sat !== sat ||
            existing.kode !== kode ||
            existing.isActive !== isActive ||
            (existing.tahunBerlaku || '') !== tahunBerlaku;
          if (!changed) return;

          updatedCount++;
          entries.push({
            id: existing.id,
            paket: existing.paket,
            section: existing.section,
            subSection,
            no,
            kode,
            desc: rawDesc,
            sat,
            hargaSatuan: roundedPrice,
            keterangan,
            tahunBerlaku,
            isCustom: existing.isCustom,
            isActive,
          });
        } else {
          createdCount++;
          entries.push({
            id: rawId || `khs-${paket === 'paket1' ? 'p1' : 'p2'}-imp-${Date.now().toString(36)}-${idx + 1}`,
            paket,
            section,
            subSection,
            no,
            kode,
            desc: rawDesc,
            sat,
            hargaSatuan: roundedPrice,
            keterangan,
            tahunBerlaku,
            isCustom: true,
            isActive,
          });
        }
      });

      if (entries.length === 0) {
        showToast('ℹ Tidak ada perubahan harga atau item baru yang terdeteksi dari file Excel.');
        return;
      }

      setImportPreview({
        fileName: file.name,
        entries,
        updatedCount,
        createdCount,
        reason: `Import ${file.name}`,
      });
    } catch (err) {
      showToast(`✗ Gagal membaca file Excel: ${String(err)}`);
    }
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Top Controls & Navigation (Hidden on Print) */}
      <div className="print:hidden space-y-4">
        {/* Banner */}
        <div className="bg-gradient-to-r from-slate-900 via-sky-950 to-slate-900 rounded-2xl p-6 text-white shadow-xl border border-sky-800/40 relative overflow-hidden">
          <div className="absolute top-0 right-0 w-96 h-96 bg-sky-500/10 rounded-full blur-3xl pointer-events-none" />
          <div className="relative z-10 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 mb-2 flex-wrap">
                <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-sky-500/20 text-sky-300 border border-sky-400/30 flex items-center gap-1.5">
                  <Coins className="w-3.5 h-3.5" />
                  Master KHS Harga Satuan (WO Paket 1 & Paket 2)
                </span>
                {!canManageKhs && (
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-500/20 text-amber-200 border border-amber-400/30 flex items-center gap-1">
                    <ShieldAlert className="w-3.5 h-3.5" />
                    Mode Lihat Saja ({currentRole})
                  </span>
                )}
              </div>
              <h1 className="text-2xl lg:text-3xl font-extrabold tracking-tight text-white">
                Master Harga Satuan KHS
              </h1>
              <p className="text-slate-300 text-sm mt-1 max-w-2xl leading-relaxed">
                Kelola harga satuan <b>Jasa</b> dan <b>Material</b> untuk perhitungan otomatis RAB & Work Order baru (Paket 1 & Paket 2). WO lama yang sudah terbit tetap menjaga nilai kontrak awalnya.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {canManageKhs && (
                <>
                  <button
                    type="button"
                    onClick={handleOpenCreate}
                    className="px-3.5 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white shadow-sm transition flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    Tambah Item KHS
                  </button>

                  <button
                    type="button"
                    onClick={() => setBulkModalOpen(true)}
                    disabled={bulkTargetItems.length === 0}
                    className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border border-amber-400/30 transition flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
                    title="Sesuaikan persentase harga semua item yang sedang difilter"
                  >
                    <Percent className="w-3.5 h-3.5" />
                    Update Massal (%)
                  </button>

                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-white/10 hover:bg-white/20 text-white border border-white/20 transition flex items-center gap-1.5 cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5 text-amber-300" />
                    Import Excel
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    onChange={handleExcelFileSelected}
                    className="hidden"
                  />

                  {totalModificationsAcrossAll > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        if (
                          confirm(
                            `Kembalikan SEMUA (${totalModificationsAcrossAll}) penyesuaian / item tambahan KHS ke standar awal 2026?`
                          )
                        ) {
                          resetAllKhsPrices();
                        }
                      }}
                      className="px-3 py-2 rounded-xl text-xs font-medium bg-rose-500/20 text-rose-200 hover:bg-rose-500/30 border border-rose-500/30 transition flex items-center gap-1.5 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Reset ({totalModificationsAcrossAll})
                    </button>
                  )}
                </>
              )}

              <button
                type="button"
                onClick={handleExportExcel}
                className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-white/10 hover:bg-white/20 text-white border border-white/20 transition flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-sky-300" />
                Export Excel
              </button>

              <button
                type="button"
                onClick={() => window.print()}
                className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-white/10 hover:bg-white/20 text-white border border-white/20 transition flex items-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5 text-emerald-300" />
                Cetak PDF
              </button>
            </div>
          </div>
        </div>

        {/* Unified Paket Tabs & Clean Filter Card */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          {/* Row 1: Tab Paket + Segmented Kategori (Jasa / Material / Semua) */}
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 px-4 pt-3 pb-2.5 border-b border-slate-100 bg-slate-50/50">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setActiveTab('paket1');
                  setSelectedSubKategori('ALL');
                  setCurrentPage(1);
                }}
                className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition cursor-pointer border ${
                  activeTab === 'paket1'
                    ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                <span>WO Paket 1 · TM & Gardu</span>
                <span
                  className={`px-1.5 py-0.5 text-[10px] rounded-full font-bold ${
                    activeTab === 'paket1'
                      ? 'bg-white/20 text-white'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {paket1Dataset.filter((i) => !i.isHeader).length}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setActiveTab('paket2');
                  setSelectedSubKategori('ALL');
                  setCurrentPage(1);
                }}
                className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition cursor-pointer border ${
                  activeTab === 'paket2'
                    ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Package className="w-3.5 h-3.5" />
                <span>WO Paket 2 · TR & Box APP</span>
                <span
                  className={`px-1.5 py-0.5 text-[10px] rounded-full font-bold ${
                    activeTab === 'paket2'
                      ? 'bg-white/20 text-white'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {paket2Dataset.filter((i) => !i.isHeader).length}
                </span>
              </button>
            </div>

            {/* Segmented Filter Kategori (Tanpa duplikasi dropdown) */}
            <div className="inline-flex items-center bg-slate-200/70 p-1 rounded-xl self-start lg:self-auto text-xs">
              {(
                [
                  { id: 'ALL', label: `Semua (${totalItems})` },
                  { id: 'JASA', label: `Jasa (${totalJasaCount})` },
                  { id: 'MATERIAL', label: `Material (${totalMaterialCount})` },
                ] as const
              ).map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => {
                    setKategoriFilter(cat.id);
                    setSelectedSubKategori('ALL');
                    setCurrentPage(1);
                  }}
                  className={`px-3 py-1.5 rounded-lg font-bold transition cursor-pointer ${
                    kategoriFilter === cat.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>
          </div>

          {/* Row 2: Search, Sub-Kelompok, Status, Mode Tampilan */}
          <div className="p-3.5 flex flex-col lg:flex-row lg:items-center gap-2.5">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                placeholder="Cari uraian pekerjaan, kode material, atau kata kunci..."
                value={searchTerm}
                onChange={(e) => {
                  setSearchTerm(e.target.value);
                  setCurrentPage(1);
                }}
                className="w-full h-9 pl-9 pr-3 border border-slate-200 rounded-xl text-xs text-slate-800 bg-slate-50/70 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-blue-500/20 focus:border-blue-400"
              />
            </div>

            <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
              <select
                value={selectedSubKategori}
                onChange={(e) => {
                  setSelectedSubKategori(e.target.value);
                  setCurrentPage(1);
                }}
                className="h-9 px-3 border border-slate-200 rounded-xl text-xs text-slate-700 bg-slate-50/70 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-blue-500/20 cursor-pointer w-full sm:w-56 truncate"
              >
                <option value="ALL">Semua Sub-Kelompok</option>
                {subKategoris.map((p) => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </select>

              <select
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value as typeof statusFilter);
                  setCurrentPage(1);
                }}
                className="h-9 px-3 border border-slate-200 rounded-xl text-xs text-slate-700 bg-slate-50/70 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-blue-500/20 cursor-pointer w-full sm:w-44"
              >
                <option value="ALL">Semua Status</option>
                <option value="CUSTOM">Adendum ({customItemsInTab})</option>
                <option value="NEW">Item Baru ({newCustomInTab})</option>
                <option value="INACTIVE">Nonaktif ({inactiveInTab})</option>
              </select>

              <div className="inline-flex h-9 bg-slate-100 p-0.5 rounded-xl border border-slate-200 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setViewMode('paginated');
                    setCurrentPage(1);
                  }}
                  className={`px-3 rounded-lg text-xs font-semibold transition cursor-pointer ${
                    viewMode === 'paginated'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Tabel
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('sheet')}
                  className={`px-3 rounded-lg text-xs font-semibold transition cursor-pointer ${
                    viewMode === 'sheet'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Sheet
                </button>
              </div>
            </div>
          </div>

          {/* Row 3: Compact Summary & Reset Filter */}
          <div className="px-4 py-2 bg-slate-50/60 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
            <div className="flex flex-wrap items-center gap-2">
              <span>
                Menampilkan <b className="text-slate-800">{nonHeaderFilteredRows.length}</b> dari <b className="text-slate-800">{totalItems}</b> item
              </span>
              {customItemsInTab > 0 && (
                <span className="inline-flex items-center gap-1 text-amber-700 bg-amber-50 px-2 py-0.5 rounded-full font-semibold border border-amber-200">
                  <Sparkles className="w-3 h-3 text-amber-500" />
                  {customItemsInTab} Adendum
                </span>
              )}
              {newCustomInTab > 0 && (
                <span className="inline-flex items-center gap-1 text-purple-700 bg-purple-50 px-2 py-0.5 rounded-full font-semibold border border-purple-200">
                  +{newCustomInTab} Item Baru
                </span>
              )}
            </div>

            {(searchTerm !== '' || selectedSubKategori !== 'ALL' || kategoriFilter !== 'ALL' || statusFilter !== 'ALL') && (
              <button
                type="button"
                onClick={() => {
                  setSearchTerm('');
                  setSelectedSubKategori('ALL');
                  setKategoriFilter('ALL');
                  setStatusFilter('ALL');
                  setCurrentPage(1);
                }}
                className="text-blue-600 hover:text-blue-800 font-semibold flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                Reset Filter
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Main Sheet Table */}
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden print:border-none print:shadow-none print:rounded-none">
        <div className="p-5 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/Logo_PLN.png" alt="Logo PLN" className="h-9 w-auto object-contain" />
            <div>
              <div className="font-bold text-xs text-slate-800 uppercase">PT PLN (PERSERO) UID BANTEN • UP3 BANTEN SELATAN</div>
              <div className="text-sm font-black text-slate-900">
                MASTER HARGA SATUAN {activeTab === 'paket1' ? 'WO PAKET 1 (TM / GARDU)' : 'WO PAKET 2 (TR / BOX APP)'}
              </div>
            </div>
          </div>
          <div className="text-xs text-slate-500 font-medium">
            Sinkron langsung ke kalkulasi RAB Survey & Apply WO
          </div>
        </div>

        {/* MOBILE CARD VIEW (< md) */}
        <div className="md:hidden divide-y divide-slate-100 print:hidden">
          {(viewMode === 'paginated' ? paginatedRows : filteredRows).length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-400">
              Tidak ada item Master KHS yang cocok dengan filter pencarian.
            </div>
          ) : (
            (viewMode === 'paginated' ? paginatedRows : filteredRows).map((item) => {
              if (item.isHeader) {
                const isRoman = item.headerLevel === 'I' || item.headerLevel === 'II';
                return (
                  <div
                    key={item.id}
                    className={`px-3.5 py-2 text-[11px] uppercase ${
                      isRoman
                        ? 'bg-sky-100/80 font-extrabold text-slate-900'
                        : 'bg-slate-100 font-bold text-slate-700'
                    }`}
                  >
                    <span className="font-mono mr-1.5 text-slate-500">{item.no}</span>
                    {item.desc}
                  </div>
                );
              }

              return (
                <div
                  key={item.id}
                  className={`p-3.5 space-y-2 ${
                    !item.isActive
                      ? 'bg-slate-100/80 opacity-60'
                      : item.isCustom
                        ? 'bg-purple-50/30'
                        : item.isOverridden
                          ? 'bg-amber-50/40'
                          : ''
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900 text-xs leading-snug">{item.desc}</div>
                      <div className="flex flex-wrap items-center gap-1.5 mt-1 text-[10px]">
                        {item.kode && (
                          <span className="font-mono font-bold text-slate-600 bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200">
                            {item.kode}
                          </span>
                        )}
                        <span className={`px-1.5 py-0.5 rounded font-bold border ${
                          item.section === 'MATERIAL'
                            ? 'bg-blue-50 text-blue-700 border-blue-200'
                            : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        }`}>
                          {item.section} • {item.sat || '—'}
                        </span>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-mono font-bold text-slate-900 text-xs">
                        Rp {item.hargaSatuan.toLocaleString('id-ID')}
                      </div>
                      <div className="text-[10px] text-slate-400 mt-0.5">
                        {item.isCustom ? 'Custom' : item.isOverridden ? 'Diubah' : 'Standar'}
                      </div>
                    </div>
                  </div>

                  {canManageKhs && (
                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
                      <span className="text-[10px] text-slate-400 truncate">{item.subSection || item.section}</span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <EditActionButton
                          size="sm"
                          onClick={() => handleOpenEdit(item)}
                          title="Edit Harga & Uraian Item"
                        />
                        <button
                          type="button"
                          onClick={() => toggleKhsItemActive(toOverridePayload(item))}
                          className={`w-7 h-7 inline-flex items-center justify-center rounded-lg border transition cursor-pointer ${
                            item.isActive
                              ? 'bg-slate-50 border-slate-200 text-slate-500 hover:text-amber-700 hover:bg-amber-50'
                              : 'bg-emerald-50 border-emerald-200 text-emerald-600'
                          }`}
                          title={item.isActive ? 'Nonaktifkan item' : 'Aktifkan kembali'}
                        >
                          <Power className="w-3.5 h-3.5" />
                        </button>
                        {item.isCustom ? (
                          <DeleteActionButton
                            size="sm"
                            onClick={() => {
                              if (confirm(`Hapus permanen item custom "${item.desc}"?`)) {
                                deleteKhsItem(item.id);
                              }
                            }}
                            title="Hapus Item Custom"
                          />
                        ) : (
                          item.isOverridden && (
                            <button
                              type="button"
                              onClick={() => resetKhsPrice(item.id)}
                              className="w-7 h-7 inline-flex items-center justify-center rounded-lg bg-amber-50 border border-amber-200 text-amber-700 hover:bg-amber-100 transition cursor-pointer"
                              title="Kembalikan ke Harga Standar Awal"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                            </button>
                          )
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* DESKTOP TABLE VIEW (md+) */}
        <div className="hidden md:block print:block w-full overflow-x-auto">
          <table className="w-full min-w-[680px] lg:min-w-0 lg:table-fixed text-left border-collapse text-xs">
            <thead className="bg-slate-800 text-white text-[10.5px] uppercase tracking-wider">
              <tr>
                <th className="py-2.5 px-4 w-[42%]">Kode &amp; Uraian Material / Jasa</th>
                <th className="py-2.5 px-3 text-center w-[15%]">Kelompok &amp; Sat</th>
                <th className="py-2.5 px-4 text-right w-[18%]">Harga Satuan</th>
                <th className="py-2.5 px-3 text-center w-[13%]">Tahun / Status</th>
                {canManageKhs && (
                  <th className="py-2.5 px-3 text-center w-[12%] print:hidden">Aksi</th>
                )}
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-200 text-slate-800">
              {(viewMode === 'paginated' ? paginatedRows : filteredRows).length === 0 ? (
                <tr>
                  <td colSpan={canManageKhs ? 5 : 4} className="py-12 text-center text-slate-400">
                    Tidak ada item Master KHS yang cocok dengan filter pencarian.
                  </td>
                </tr>
              ) : (
                (viewMode === 'paginated' ? paginatedRows : filteredRows).map((item) => {
                  if (item.isHeader) {
                    const isRoman = item.headerLevel === 'I' || item.headerLevel === 'II';
                    return (
                      <tr
                        key={item.id}
                        className={
                          isRoman
                            ? 'bg-sky-100/80 font-extrabold text-slate-900'
                            : 'bg-slate-100 font-bold text-slate-800'
                        }
                      >
                        <td className="py-2 px-4 uppercase" colSpan={canManageKhs ? 5 : 4}>
                          <span className="font-mono mr-2 text-slate-500">{item.no}</span>
                          {item.desc}
                        </td>
                      </tr>
                    );
                  }

                  return (
                    <tr
                      key={item.id}
                      className={`hover:bg-blue-50/40 transition-colors ${
                        !item.isActive
                          ? 'bg-slate-100/80 opacity-60'
                          : item.isCustom
                            ? 'bg-purple-50/40'
                            : item.isOverridden
                              ? 'bg-amber-50/60'
                              : ''
                      }`}
                    >
                      <td className="py-2.5 px-4 align-middle">
                        <div className="font-semibold text-slate-900 leading-snug">
                          {item.desc}
                        </div>
                        <div className="text-[10px] text-slate-500 mt-0.5 flex flex-wrap items-center gap-1.5">
                          {item.kode && (
                            <span className="font-mono font-bold text-slate-600 bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200">
                              {item.kode}
                            </span>
                          )}
                          <span>{item.subSection || item.section}</span>
                          {item.keterangan && <span className="truncate">• {item.keterangan}</span>}
                        </div>
                      </td>

                      <td className="py-2.5 px-3 text-center align-middle">
                        <span
                          className={`inline-block px-2 py-0.5 rounded text-[9.5px] font-bold ${
                            item.section === 'MATERIAL'
                              ? 'bg-blue-50 text-blue-700 border border-blue-200'
                              : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          }`}
                        >
                          {item.section}
                        </span>
                        <div className="text-[10.5px] font-semibold text-slate-500 mt-0.5">
                          {item.sat || '—'}
                        </div>
                      </td>

                      <td className="py-2.5 px-4 text-right tabular-nums align-middle">
                        <div className="font-bold text-slate-900">
                          Rp {item.hargaSatuan.toLocaleString('id-ID')}
                        </div>
                        {item.isOverridden && !item.isCustom && item.defaultHargaSatuan !== item.hargaSatuan && (
                          <div className="text-[10px] text-amber-700 italic">
                            Std: Rp {item.defaultHargaSatuan.toLocaleString('id-ID')}
                          </div>
                        )}
                      </td>

                      <td className="py-2.5 px-3 text-center align-middle">
                        <div className="flex flex-col items-center gap-0.5">
                          <span className="text-[10.5px] font-bold text-slate-700">
                            {item.tahunBerlaku || '2026'}
                          </span>
                          {!item.isActive ? (
                            <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 text-[9px] font-bold">
                              NONAKTIF
                            </span>
                          ) : item.isCustom ? (
                            <span className="px-1.5 py-0.5 rounded bg-purple-100 text-purple-700 text-[9px] font-bold">
                              BARU
                            </span>
                          ) : item.isOverridden ? (
                            <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-700 text-[9px] font-bold">
                              DIUBAH
                            </span>
                          ) : (
                            <span className="text-[9px] text-slate-400">Standar</span>
                          )}
                        </div>
                      </td>

                      {canManageKhs && (
                        <td className="py-2.5 px-2 text-center print:hidden">
                          <div className="flex items-center justify-center gap-1">
                            <EditActionButton
                              size="sm"
                              onClick={() => handleOpenEdit(item)}
                              title="Edit Harga & Uraian Item"
                            />

                            <button
                              type="button"
                              onClick={() => toggleKhsItemActive(toOverridePayload(item))}
                              className={`p-1.5 rounded-lg transition cursor-pointer ${
                                item.isActive
                                  ? 'text-slate-500 hover:text-amber-700 hover:bg-amber-50'
                                  : 'text-emerald-600 hover:bg-emerald-50'
                              }`}
                              title={item.isActive ? 'Nonaktifkan item' : 'Aktifkan kembali'}
                            >
                              <Power className="w-3.5 h-3.5" />
                            </button>

                            {item.isCustom ? (
                              <DeleteActionButton
                                size="sm"
                                onClick={() => {
                                  if (confirm(`Hapus permanen item custom "${item.desc}"?`)) {
                                    deleteKhsItem(item.id);
                                  }
                                }}
                                title="Hapus Item Custom"
                              />
                            ) : (
                              item.isOverridden && (
                                <button
                                  type="button"
                                  onClick={() => resetKhsPrice(item.id)}
                                  className="p-1.5 text-amber-600 hover:text-rose-700 hover:bg-rose-50 rounded-lg transition cursor-pointer"
                                  title="Kembalikan ke Harga Standar Awal"
                                >
                                  <RotateCcw className="w-3.5 h-3.5" />
                                </button>
                              )
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {viewMode === 'paginated' && (
          <Pagination
            currentPage={safeKhsPage}
            totalItems={nonHeaderFilteredRows.length}
            itemsPerPage={pageSize}
            onPageChange={setCurrentPage}
            onItemsPerPageChange={setPageSize}
            pageSizeOptions={[10, 25, 50, 100]}
            className="print:hidden"
          />
        )}
      </div>

      {/* MODAL CREATE / EDIT ITEM KHS */}
      {formModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveForm}
            className="bg-white rounded-2xl max-w-lg w-full shadow-2xl border border-slate-200 overflow-hidden"
          >
            <div className="p-4 px-6 bg-slate-900 text-white flex items-center justify-between">
              <div>
                <h3 className="font-extrabold text-sm">
                  {formModal.mode === 'create'
                    ? 'Tambah Item Harga Satuan KHS Baru'
                    : 'Edit Item & Harga Satuan KHS'}
                </h3>
                <p className="text-[11px] text-slate-300">
                  {formModal.paket === 'paket1' ? 'WO Paket 1 (TM / Gardu)' : 'WO Paket 2 (TR / Box APP)'} • ID: {formModal.id}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setFormModal(null)}
                className="text-slate-400 hover:text-white p-1 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3.5 text-xs max-h-[75vh] overflow-y-auto">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Paket WO</label>
                  <select
                    value={formModal.paket}
                    disabled={formModal.mode === 'edit'}
                    onChange={(e) =>
                      setFormModal({ ...formModal, paket: e.target.value as 'paket1' | 'paket2' })
                    }
                    className="w-full p-2 border border-slate-300 rounded-xl bg-white font-semibold disabled:bg-slate-100"
                  >
                    <option value="paket1">WO Paket 1</option>
                    <option value="paket2">WO Paket 2</option>
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Kelompok</label>
                  <select
                    value={formModal.section}
                    disabled={formModal.mode === 'edit' && !formModal.isCustom}
                    onChange={(e) =>
                      setFormModal({ ...formModal, section: e.target.value as 'JASA' | 'MATERIAL' })
                    }
                    className="w-full p-2 border border-slate-300 rounded-xl bg-white font-semibold disabled:bg-slate-100"
                  >
                    <option value="JASA">JASA</option>
                    <option value="MATERIAL">MATERIAL</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Sub-Kelompok Pekerjaan</label>
                <input
                  type="text"
                  list="khs-subsection-list"
                  value={formModal.subSection}
                  onChange={(e) => setFormModal({ ...formModal, subSection: e.target.value })}
                  placeholder="Pilih atau ketik sub-kelompok..."
                  className="w-full p-2 border border-slate-300 rounded-xl bg-white"
                />
                <datalist id="khs-subsection-list">
                  {getSubSectionsForPaket(formModal.paket, formModal.section, khsCatalogOverrides).map((s) => (
                    <option key={s} value={s} />
                  ))}
                </datalist>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Uraian Jasa / Material *</label>
                <textarea
                  rows={2}
                  required
                  value={formModal.desc}
                  onChange={(e) => setFormModal({ ...formModal, desc: e.target.value })}
                  placeholder="Contoh: Pemasangan / Penarikan Kabel ..."
                  className="w-full p-2 border border-slate-300 rounded-xl bg-white font-semibold"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">No. Urut</label>
                  <input
                    type="text"
                    value={formModal.no}
                    onChange={(e) => setFormModal({ ...formModal, no: e.target.value })}
                    className="w-full p-2 border border-slate-300 rounded-xl bg-white font-mono"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Kode Material / KHS</label>
                  <input
                    type="text"
                    value={formModal.kode}
                    onChange={(e) => setFormModal({ ...formModal, kode: e.target.value })}
                    placeholder="Opsional"
                    className="w-full p-2 border border-slate-300 rounded-xl bg-white font-mono"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Satuan *</label>
                  <input
                    type="text"
                    required
                    value={formModal.sat}
                    onChange={(e) => setFormModal({ ...formModal, sat: e.target.value })}
                    placeholder="ls / kms / bh / set"
                    className="w-full p-2 border border-slate-300 rounded-xl bg-white font-semibold"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Harga Satuan (Rp) *</label>
                  <input
                    type="number"
                    required
                    min="0"
                    value={formModal.hargaSatuan}
                    onChange={(e) => setFormModal({ ...formModal, hargaSatuan: e.target.value })}
                    className="w-full p-2.5 border border-slate-300 rounded-xl bg-white font-mono font-bold text-sm text-slate-900"
                  />
                  {formModal.mode === 'edit' && !formModal.isCustom && (
                    <span className="text-[10px] text-slate-500 mt-0.5 block">
                      Standar awal: Rp {formModal.defaultPrice.toLocaleString('id-ID')}
                    </span>
                  )}
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Tahun Berlaku KHS</label>
                  <input
                    type="text"
                    value={formModal.tahunBerlaku}
                    onChange={(e) => setFormModal({ ...formModal, tahunBerlaku: e.target.value })}
                    placeholder="2026 / 2027"
                    className="w-full p-2.5 border border-slate-300 rounded-xl bg-white font-semibold"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Keterangan / Dasar Adendum</label>
                <input
                  type="text"
                  value={formModal.keterangan}
                  onChange={(e) => setFormModal({ ...formModal, keterangan: e.target.value })}
                  placeholder="Contoh: KHS 2027 / Adendum II No. SPK..."
                  className="w-full p-2 border border-slate-300 rounded-xl bg-white"
                />
              </div>

              {formModal.mode === 'edit' && (
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Catatan Audit Log (Opsional)</label>
                  <input
                    type="text"
                    value={formModal.reason}
                    onChange={(e) => setFormModal({ ...formModal, reason: e.target.value })}
                    placeholder="Contoh: Penyesuaian tarif kontrak tahunan"
                    className="w-full p-2 border border-slate-300 rounded-xl bg-white"
                  />
                </div>
              )}

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setFormModal(null)}
                  className="px-4 py-2 border border-slate-300 text-slate-700 font-semibold rounded-xl hover:bg-slate-50 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-blue-600 hover:bg-blue-500 text-white font-bold rounded-xl shadow-xs cursor-pointer"
                >
                  {formModal.mode === 'create' ? 'Simpan Item Baru' : 'Simpan Perubahan'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* MODAL PENYESUAIAN MASSAL (%) */}
      {bulkModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleApplyBulk}
            className="bg-white rounded-2xl max-w-md w-full shadow-2xl border border-slate-200 overflow-hidden"
          >
            <div className="p-4 px-6 bg-slate-900 text-white flex items-center justify-between">
              <div>
                <h3 className="font-extrabold text-sm">Penyesuaian Harga Massal (%)</h3>
                <p className="text-[11px] text-slate-300">
                  Berlaku untuk {bulkTargetItems.length} item aktif hasil filter ({activeTab.toUpperCase()} / {kategoriFilter})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBulkModalOpen(false)}
                className="text-slate-400 hover:text-white p-1 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-amber-900 leading-relaxed">
                Gunakan angka positif (misal <b>5</b> untuk naik +5%) atau negatif (misal <b>-3</b> untuk turun 3%). Tip: pilih filter <b>Khusus Jasa</b> dulu sebelum update massal tarif jasa tahunan.
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Persentase (%)</label>
                  <input
                    type="number"
                    step="0.1"
                    required
                    value={bulkPercent}
                    onChange={(e) => setBulkPercent(e.target.value)}
                    className="w-full p-2.5 border border-slate-300 rounded-xl font-mono font-bold text-sm"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Tahun Berlaku</label>
                  <input
                    type="text"
                    value={bulkYear}
                    onChange={(e) => setBulkYear(e.target.value)}
                    className="w-full p-2.5 border border-slate-300 rounded-xl font-semibold"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Alasan / No. Surat KHS</label>
                <input
                  type="text"
                  value={bulkReason}
                  onChange={(e) => setBulkReason(e.target.value)}
                  placeholder="Contoh: Penyesuaian KHS Tahun 2027"
                  className="w-full p-2 border border-slate-300 rounded-xl"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setBulkModalOpen(false)}
                  className="px-4 py-2 border border-slate-300 text-slate-700 font-semibold rounded-xl cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-amber-600 hover:bg-amber-500 text-white font-bold rounded-xl cursor-pointer"
                >
                  Terapkan ke {bulkTargetItems.length} Item
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* MODAL PREVIEW IMPORT EXCEL */}
      {importPreview && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full shadow-2xl border border-slate-200 overflow-hidden">
            <div className="p-4 px-6 bg-slate-900 text-white flex items-center justify-between">
              <div>
                <h3 className="font-extrabold text-sm">Konfirmasi Import Katalog KHS</h3>
                <p className="text-[11px] text-slate-300">{importPreview.fileName}</p>
              </div>
              <button
                type="button"
                onClick={() => setImportPreview(null)}
                className="text-slate-400 hover:text-white p-1 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div className="p-3 bg-blue-50 border border-blue-200 rounded-xl">
                  <div className="text-slate-500">Item Diperbarui</div>
                  <div className="text-xl font-black text-blue-700">{importPreview.updatedCount}</div>
                </div>
                <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl">
                  <div className="text-slate-500">Item Baru Ditambahkan</div>
                  <div className="text-xl font-black text-emerald-700">{importPreview.createdCount}</div>
                </div>
              </div>

              <div className="max-h-48 overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-100">
                {importPreview.entries.slice(0, 12).map((en) => (
                  <div key={en.id} className="p-2.5 flex items-center justify-between gap-2">
                    <div className="truncate font-semibold text-slate-800">{en.desc}</div>
                    <div className="font-mono font-bold text-slate-900 shrink-0">
                      Rp {en.hargaSatuan.toLocaleString('id-ID')}
                    </div>
                  </div>
                ))}
                {importPreview.entries.length > 12 && (
                  <div className="p-2 text-center text-slate-400">
                    ...dan {importPreview.entries.length - 12} baris lainnya
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setImportPreview(null)}
                  className="px-4 py-2 border border-slate-300 text-slate-700 font-semibold rounded-xl cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={() => {
                    importKhsOverrides(importPreview.entries, importPreview.reason);
                    setImportPreview(null);
                  }}
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl flex items-center gap-1.5 cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  Simpan {importPreview.entries.length} Perubahan
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
