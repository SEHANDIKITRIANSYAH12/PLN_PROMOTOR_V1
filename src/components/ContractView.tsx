'use client';

import React, { useState, useMemo } from 'react';
import {
  usePromotorStore,
  getContractRealization,
  sumContractRealization,
  getWoContractValue,
  woBelongsToContract,
  isWoCommittingPagu,
} from '@/store/usePromotorStore';
import { ContractRecord, VendorRecord } from '@/types';
import {
  FileCheck2,
  Coins,
  TrendingUp,
  Plus,
  Search,
  Calendar,
  AlertTriangle,
  Clock,
  FileSpreadsheet,
  Boxes,
  X,
  Building2,
  Phone,
  Mail
} from 'lucide-react';
import { Pagination } from '@/components/Pagination';
import { EditActionButton, DeleteActionButton } from '@/components/ActionIconButtons';

const parseSupervisor = (s?: string) => {
  if (!s || s === '—' || s === '-') return { name: '—', role: '' };
  const parts = s.split('(');
  const name = parts[0].trim();
  const role = parts.length > 1 ? parts[1].replace(')', '').trim() : '';
  return { name, role };
};

const normalizeVendorKey = (name: string) =>
  name.toLowerCase().replace(/[^a-z0-9]/g, '');

export const ContractView: React.FC = () => {
  const {
    contracts,
    addContract,
    updateContract,
    deleteContract,
    vendors,
    addVendor,
    updateVendor,
    deleteVendor,
    workOrders,
    supervisors,
    showToast,
  } = usePromotorStore();

  const [activeTab, setActiveTab] = useState<'kontrak' | 'vendor'>('kontrak');
  const [searchTerm, setSearchTerm] = useState('');
  const [jenisPekerjaanFilter, setJenisPekerjaanFilter] = useState<'ALL' | 'Tiang' | 'Paket 1' | 'Paket 2'>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'AKTIF' | 'HABIS' | 'KEDALUWARSA'>('ALL');
  const [contractPage, setContractPage] = useState(1);
  const [contractPageSize, setContractPageSize] = useState(10);

  // State Tab Master Vendor Jasa
  const [vendorSearch, setVendorSearch] = useState('');
  const [vendorStatusFilter, setVendorStatusFilter] = useState<'ALL' | 'AKTIF' | 'NONAKTIF'>('ALL');
  const [isVendorModalOpen, setIsVendorModalOpen] = useState(false);
  const [editingVendor, setEditingVendor] = useState<VendorRecord | null>(null);
  const [autoSelectVendorForContract, setAutoSelectVendorForContract] = useState(false);
  const [vendorForm, setVendorForm] = useState({
    name: '',
    director: '',
    address: '',
    npwp: '',
    phone: '',
    email: '',
    jenisPekerjaan: ['Paket 1'] as ('Tiang' | 'Paket 1' | 'Paket 2')[],
    validFrom: '01 Jan 2026',
    validTo: '31 Des 2026',
    bankAccount: '',
    status: 'AKTIF' as 'AKTIF' | 'NONAKTIF',
  });

  // Helper Penguraian Tanggal Indonesia & Perhitungan Sisa Hari
  const parseDateIndo = (dateStr?: string): Date | null => {
    if (!dateStr) return null;
    const trimmed = dateStr.trim();
    if (trimmed.includes('-')) {
      const d = new Date(trimmed);
      if (!isNaN(d.getTime())) return d;
    }
    const monthMap: Record<string, number> = {
      jan: 0, januari: 0,
      feb: 1, februari: 1,
      mar: 2, maret: 2,
      apr: 3, april: 3,
      mei: 4, may: 4,
      jun: 5, juni: 5,
      jul: 6, juli: 6,
      ags: 7, agustus: 7, aug: 7,
      sep: 8, september: 8,
      okt: 9, oktober: 9, oct: 9,
      nov: 10, november: 10,
      des: 11, desember: 11, dec: 11,
    };
    const parts = trimmed.split(/\s+/);
    if (parts.length === 3) {
      const day = parseInt(parts[0], 10);
      const mKey = parts[1].toLowerCase().slice(0, 3);
      const year = parseInt(parts[2], 10);
      const month = monthMap[mKey];
      if (!isNaN(day) && month !== undefined && !isNaN(year)) {
        return new Date(year, month, day);
      }
    }
    const fallback = new Date(trimmed);
    return isNaN(fallback.getTime()) ? null : fallback;
  };

  const getDaysRemaining = (dateStr?: string): number | null => {
    const target = parseDateIndo(dateStr);
    if (!target) return null;
    const baseDate = new Date();
    baseDate.setHours(0, 0, 0, 0);
    target.setHours(0, 0, 0, 0);
    const diffTime = target.getTime() - baseDate.getTime();
    return Math.ceil(diffTime / (1000 * 60 * 60 * 24));
  };

  // Modal State untuk Tambah / Edit Kontrak KHS
  const [isContractModalOpen, setIsContractModalOpen] = useState(false);
  // Kontrak yang sedang dibuka rincian Work Order tertautnya
  const [expandedContractId, setExpandedContractId] = useState<string | null>(null);
  const [editingContract, setEditingContract] = useState<ContractRecord | null>(null);
  const [contractForm, setContractForm] = useState({
    spkNumber: '',
    title: '',
    vendorId: '',
    vendorName: '',
    jenisPekerjaan: 'Paket 1' as 'Tiang' | 'Paket 1' | 'Paket 2',
    tipePengadaan: 'JASA' as 'JASA' | 'MATERIAL' | 'JASA & MATERIAL',
    nilaiKontrak: 2000000000,
    validFrom: '01 Jan 2026',
    validTo: '31 Des 2026',
    nomorAmandemen: '',
    amandemenWaktu: '',
    supervisorId: '',
    supervisorName: '',
    supervisorRole: '',
    status: 'AKTIF' as 'AKTIF' | 'HABIS' | 'KEDALUWARSA',
  });

  // Perhitungan KPI Ringkas. Realisasi selalu diturunkan dari Work Order tertaut,
  // bukan dari angka usedPagu tersimpan yang sebelumnya hanya isian contoh.
  const kpi = useMemo(() => {
    const realisasi = sumContractRealization(contracts, workOrders);
    return {
      totalContracts: contracts.length,
      totalWoTertaut: contracts.reduce(
        (s, c) => s + getContractRealization(c, workOrders).woList.length,
        0
      ),
      totalPagu: realisasi.totalPagu,
      usedPagu: realisasi.terpakai,
      sisaPaguTotal: realisasi.sisa,
      usagePercent: realisasi.persen,
    };
  }, [contracts, workOrders]);

  // Filter Data
  const filteredContracts = useMemo(() => {
    return contracts.filter((c) => {
      const matchSearch =
        c.spkNumber.toLowerCase().includes(searchTerm.toLowerCase()) ||
        c.title.toLowerCase().includes(searchTerm.toLowerCase()) ||
        c.vendorName.toLowerCase().includes(searchTerm.toLowerCase());

      const matchJenis =
        jenisPekerjaanFilter === 'ALL' || c.jenisPekerjaan === jenisPekerjaanFilter;
      const matchStatus = statusFilter === 'ALL' || c.status === statusFilter;

      return matchSearch && matchJenis && matchStatus;
    });
  }, [contracts, searchTerm, jenisPekerjaanFilter, statusFilter]);

  const safeContractPage = Math.min(contractPage, Math.max(1, Math.ceil(filteredContracts.length / contractPageSize)));
  const paginatedContracts = filteredContracts.slice(
    (safeContractPage - 1) * contractPageSize,
    safeContractPage * contractPageSize
  );

  const activeVendors = useMemo(
    () => vendors.filter((v) => v.status === 'AKTIF'),
    [vendors]
  );

  const filteredVendors = useMemo(() => {
    const q = vendorSearch.trim().toLowerCase();
    return vendors.filter((v) => {
      const matchSearch =
        !q ||
        v.name.toLowerCase().includes(q) ||
        (v.director || '').toLowerCase().includes(q) ||
        (v.address || '').toLowerCase().includes(q) ||
        (v.npwp || '').toLowerCase().includes(q);
      const matchStatus = vendorStatusFilter === 'ALL' || v.status === vendorStatusFilter;
      return matchSearch && matchStatus;
    });
  }, [vendors, vendorSearch, vendorStatusFilter]);

  const vendorOptionValue = vendors.some((v) => v.id === contractForm.vendorId)
    ? contractForm.vendorId
    : contractForm.vendorName
    ? '__UNMATCHED__'
    : '';

  // Nilai pilihan pengawas pada form: utamakan ID. Bila pengawas yang tersimpan
  // di kontrak lama sudah tidak ada di Master Pengawas, nama lamanya tetap
  // ditampilkan supaya tidak hilang saat kontrak disimpan ulang.
  const supervisorOptionValue = supervisors.some((s) => s.id === contractForm.supervisorId)
    ? contractForm.supervisorId
    : contractForm.supervisorName
    ? '__UNMATCHED__'
    : '';

  // Form Handlers Vendor Jasa
  const handleOpenAddVendor = (fromContractModal = false) => {
    setEditingVendor(null);
    setAutoSelectVendorForContract(fromContractModal);
    setVendorForm({
      name: '',
      director: '',
      address: '',
      npwp: '',
      phone: '',
      email: '',
      jenisPekerjaan: ['Paket 1'],
      validFrom: '01 Jan 2026',
      validTo: '31 Des 2026',
      bankAccount: '',
      status: 'AKTIF',
    });
    setIsVendorModalOpen(true);
  };

  const handleOpenEditVendor = (v: VendorRecord) => {
    setEditingVendor(v);
    setAutoSelectVendorForContract(false);
    setVendorForm({
      name: v.name,
      director: v.director || '',
      address: v.address || '',
      npwp: v.npwp || '',
      phone: v.phone || '',
      email: v.email || '',
      jenisPekerjaan: v.jenisPekerjaan?.length ? [...v.jenisPekerjaan] : ['Paket 1'],
      validFrom: v.validFrom || '01 Jan 2026',
      validTo: v.validTo || '31 Des 2026',
      bankAccount: v.bankAccount || '',
      status: v.status || 'AKTIF',
    });
    setIsVendorModalOpen(true);
  };

  const handleSaveVendor = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = vendorForm.name.trim();
    if (!trimmedName) {
      showToast('⚠️ Nama perusahaan vendor wajib diisi.');
      return;
    }
    if (vendorForm.jenisPekerjaan.length === 0) {
      showToast('⚠️ Pilih minimal 1 paket jasa pekerjaan untuk vendor ini.');
      return;
    }

    // Validasi anti-duplikat (abaikan titik, spasi, dan huruf besar/kecil)
    const normKey = normalizeVendorKey(trimmedName);
    const duplicate = vendors.find(
      (v) => v.id !== editingVendor?.id && normalizeVendorKey(v.name) === normKey
    );
    if (duplicate) {
      showToast(`⚠️ Vendor "${duplicate.name}" sudah terdaftar di Master Vendor. Gunakan data yang sudah ada agar tidak duplikat.`);
      return;
    }

    if (editingVendor) {
      updateVendor(editingVendor.id, {
        ...vendorForm,
        name: trimmedName,
      });
    } else {
      const created = addVendor({
        ...vendorForm,
        name: trimmedName,
      });
      if (autoSelectVendorForContract) {
        setContractForm((prev) => ({
          ...prev,
          vendorId: created.id,
          vendorName: created.name,
        }));
      }
    }
    setIsVendorModalOpen(false);
    setAutoSelectVendorForContract(false);
  };

  const toggleVendorPaket = (paket: 'Tiang' | 'Paket 1' | 'Paket 2') => {
    setVendorForm((prev) => {
      const exists = prev.jenisPekerjaan.includes(paket);
      const next = exists
        ? prev.jenisPekerjaan.filter((p) => p !== paket)
        : [...prev.jenisPekerjaan, paket];
      return { ...prev, jenisPekerjaan: next };
    });
  };

  // Form Handlers Kontrak
  const handleOpenAddContract = () => {
    setEditingContract(null);
    const defaultSup = supervisors[0];
    const defaultVendor = activeVendors[0] || vendors[0];
    setContractForm({
      spkNumber: `SPK-0${Math.floor(100 + Math.random() * 900)}/2026`,
      title: 'Perjanjian Kerja Pengadaan Jasa Konstruksi Distribusi',
      vendorId: defaultVendor?.id || '',
      vendorName: defaultVendor?.name || '',
      jenisPekerjaan: 'Paket 1',
      tipePengadaan: 'JASA',
      nilaiKontrak: 2400000000,
      validFrom: '01 Jan 2026',
      validTo: '31 Des 2026',
      nomorAmandemen: '',
      amandemenWaktu: '',
      supervisorId: defaultSup ? defaultSup.id : '',
      supervisorName: defaultSup ? `${defaultSup.name} (${defaultSup.role})` : '',
      supervisorRole: defaultSup ? defaultSup.role : '',
      status: 'AKTIF',
    });
    setIsContractModalOpen(true);
  };

  const handleOpenEditContract = (c: ContractRecord) => {
    setEditingContract(c);
    const matchedVendor =
      vendors.find((v) => v.id === c.vendorId) ||
      vendors.find((v) => normalizeVendorKey(v.name) === normalizeVendorKey(c.vendorName || ''));
    setContractForm({
      spkNumber: c.spkNumber,
      title: c.title,
      vendorId: matchedVendor?.id || '',
      vendorName: matchedVendor?.name || c.vendorName,
      jenisPekerjaan: c.jenisPekerjaan || 'Paket 1',
      tipePengadaan: c.tipePengadaan || 'JASA',
      nilaiKontrak: c.nilaiKontrak || c.totalPagu || 0,
      validFrom: c.validFrom || '01 Jan 2026',
      validTo: c.validTo || '31 Des 2026',
      nomorAmandemen: c.nomorAmandemen || '',
      amandemenWaktu: c.amandemenWaktu || '',
      supervisorId:
        c.supervisorId || supervisors.find((s) => (c.supervisorName || '').startsWith(s.name))?.id || '',
      supervisorName: c.supervisorName || '',
      supervisorRole: c.supervisorRole || '',
      status: c.status,
    });
    setIsContractModalOpen(true);
  };

  const handleSaveContract = (e: React.FormEvent) => {
    e.preventDefault();
    const matchedVendor = vendors.find((v) => v.id === contractForm.vendorId);
    const resolvedVendorName = matchedVendor ? matchedVendor.name : contractForm.vendorName.trim();
    if (!resolvedVendorName) {
      showToast('⚠️ Silakan pilih rekanan vendor jasa dari Master Vendor terlebih dahulu.');
      return;
    }

    if (editingContract) {
      updateContract(editingContract.id, {
        spkNumber: contractForm.spkNumber,
        title: contractForm.title,
        vendorId: matchedVendor?.id || editingContract.vendorId,
        vendorName: resolvedVendorName,
        jenisPekerjaan: contractForm.jenisPekerjaan,
        tipePengadaan: 'JASA',
        nilaiKontrak: contractForm.nilaiKontrak,
        totalPagu: contractForm.nilaiKontrak,
        validFrom: contractForm.validFrom,
        validTo: contractForm.validTo,
        nomorAmandemen: contractForm.nomorAmandemen.trim() || undefined,
        amandemenWaktu: contractForm.amandemenWaktu.trim() || undefined,
        supervisorId: contractForm.supervisorId.trim() || undefined,
        supervisorName: contractForm.supervisorName.trim() || undefined,
        supervisorRole: contractForm.supervisorRole.trim() || undefined,
        status: contractForm.status,
      });
      showToast(`✓ Kontrak SPK ${contractForm.spkNumber} berhasil diperbarui`);
    } else {
      addContract({
        spkNumber: contractForm.spkNumber,
        title: contractForm.title,
        vendorId: matchedVendor?.id || `VND-${Date.now()}`,
        vendorName: resolvedVendorName,
        jenisPekerjaan: contractForm.jenisPekerjaan,
        tipePengadaan: 'JASA',
        nilaiKontrak: contractForm.nilaiKontrak,
        totalPagu: contractForm.nilaiKontrak,
        sisaPagu: contractForm.nilaiKontrak,
        validFrom: contractForm.validFrom,
        validTo: contractForm.validTo,
        nomorAmandemen: contractForm.nomorAmandemen.trim() || undefined,
        amandemenWaktu: contractForm.amandemenWaktu.trim() || undefined,
        supervisorId: contractForm.supervisorId.trim() || undefined,
        supervisorName: contractForm.supervisorName.trim() || undefined,
        supervisorRole: contractForm.supervisorRole.trim() || undefined,
        status: contractForm.status,
      });
      showToast(`✓ Kontrak SPK ${contractForm.spkNumber} berhasil ditambahkan`);
    }
    setIsContractModalOpen(false);
  };

  // Nilai uang selalu tampil angka penuh (Rp 3.500.000.000), bukan singkatan
  // huruf, agar bisa dicocokkan langsung dengan angka di SPK/dokumen RAB.
  const formatRp = (num: number) => `Rp ${Math.round(num || 0).toLocaleString('id-ID')}`;

  // Aturan warna serapan kontrak: < 95% Merah, 95% - 99% Kuning, > 99% Hijau
  const getUsageColorClasses = (pct: number) => {
    if (pct > 99) {
      return {
        text: 'text-emerald-600',
        bar: 'bg-emerald-500',
        badge: 'bg-emerald-50 text-emerald-700 border-emerald-200',
      };
    }
    if (pct >= 95) {
      return {
        text: 'text-amber-600',
        bar: 'bg-amber-500',
        badge: 'bg-amber-50 text-amber-700 border-amber-200',
      };
    }
    return {
      text: 'text-rose-600',
      bar: 'bg-rose-500',
      badge: 'bg-rose-50 text-rose-700 border-rose-200',
    };
  };

  const kpiUsageColors = getUsageColorClasses(kpi.usagePercent);

  return (
    <div className="space-y-6">
      {/* Header Halaman */}
      <div className="bg-white p-5 rounded-xl border border-slate-200/90 shadow-2xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center shrink-0">
            <FileSpreadsheet className="w-5 h-5 text-amber-600" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900">Kontrak Jasa &amp; Master Vendor</h2>
            <p className="text-xs text-slate-500">
              PLN menyediakan material gudang, sedangkan vendor menyediakan jasa konstruksi. Daftarkan vendor di Master Vendor lalu tautkan pada SPK Kontrak Jasa.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {activeTab === 'kontrak' ? (
            <button
              type="button"
              onClick={handleOpenAddContract}
              className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-bold transition flex items-center gap-1.5 shadow-2xs cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Tambah Kontrak SPK</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => handleOpenAddVendor(false)}
              className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold transition flex items-center gap-1.5 shadow-2xs cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Tambah Vendor Jasa</span>
            </button>
          )}
        </div>
      </div>

      {/* Navigasi Tab: Kontrak SPK Jasa vs Master Vendor Jasa */}
      <div className="grid grid-cols-2 sm:flex items-center gap-2 border-b border-slate-200 pb-2">
        <button
          type="button"
          onClick={() => setActiveTab('kontrak')}
          className={`px-3 sm:px-4 py-2 rounded-lg text-xs font-bold transition inline-flex items-center justify-center gap-1.5 sm:gap-2 cursor-pointer ${
            activeTab === 'kontrak'
              ? 'bg-slate-900 text-white shadow-xs'
              : 'bg-white text-slate-600 hover:bg-slate-50 border border-slate-200'
          }`}
        >
          <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">Kontrak SPK</span>
          <span className={`px-1.5 py-0.5 rounded text-[10px] font-mono shrink-0 ${activeTab === 'kontrak' ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'}`}>
            {contracts.length}
          </span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('vendor')}
          className={`px-3 sm:px-4 py-2 rounded-lg text-xs font-bold transition inline-flex items-center justify-center gap-1.5 sm:gap-2 cursor-pointer ${
            activeTab === 'vendor'
              ? 'bg-slate-900 text-white shadow-xs'
              : 'bg-white text-slate-600 hover:bg-slate-50 border border-slate-200'
          }`}
        >
          <Building2 className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">Master Vendor</span>
          <span className={`px-1.5 py-0.5 rounded text-[10px] font-mono shrink-0 ${activeTab === 'vendor' ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'}`}>
            {vendors.length}
          </span>
        </button>
      </div>

      {activeTab === 'kontrak' ? (
        <>

      {/* KPI Cards Ringkas */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="bg-white p-4 rounded-xl border border-slate-200/90 shadow-2xs">
          <div className="flex items-center justify-between text-slate-500 text-xs mb-1">
            <span className="font-medium">Total Kontrak KHS</span>
            <FileCheck2 className="w-4 h-4 text-amber-600" />
          </div>
          <div className="text-xl font-bold text-slate-900">{kpi.totalContracts} SPK</div>
          <div className="text-[11px] text-slate-400 mt-0.5">Terkontrak aktif tahun 2026</div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200/90 shadow-2xs">
          <div className="flex items-center justify-between text-slate-500 text-xs mb-1">
            <span className="font-medium">Total Nilai Pagu SPK</span>
            <Coins className="w-4 h-4 text-purple-600" />
          </div>
          <div className="text-xl font-bold text-purple-700">
            {formatRp(kpi.totalPagu)}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">Akumulasi pagu KHS rekanan</div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200/90 shadow-2xs">
          <div className="flex items-center justify-between text-slate-500 text-xs mb-1">
            <span className="font-medium">Realisasi Terpakai WO</span>
            <TrendingUp className={`w-4 h-4 ${kpiUsageColors.text}`} />
          </div>
          <div className={`text-xl font-bold ${kpiUsageColors.text}`}>
            {formatRp(kpi.usedPagu)}
          </div>
          <div className="text-[11px] text-slate-400 mt-1 flex items-center gap-1.5">
            <span>Terpakai:</span>
            <span className={`font-bold px-1.5 py-0.5 rounded border text-[10.5px] ${kpiUsageColors.badge}`}>
              {kpi.usagePercent.toFixed(1).replace('.', ',')}%
            </span>
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200/90 shadow-2xs">
          <div className="flex items-center justify-between text-slate-500 text-xs mb-1">
            <span className="font-medium">Sisa Pagu Tersedia</span>
            <Clock className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-xl font-bold text-emerald-600">
            {formatRp(kpi.sisaPaguTotal)}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">Sedia untuk alokasi WO berikutnya</div>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="bg-white p-3.5 sm:p-4 rounded-xl border border-slate-200/90 shadow-2xs flex flex-col md:flex-row items-stretch md:items-center justify-between gap-2.5 sm:gap-3">
        <div className="relative w-full md:flex-1 md:max-w-md">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Cari nomor SPK, rekanan vendor, judul pekerjaan..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-9 pr-3 py-2 text-xs border border-slate-200 rounded-lg bg-slate-50/50 focus:outline-hidden focus:ring-1 focus:ring-amber-500"
          />
        </div>

        <div className="grid grid-cols-2 md:flex items-center gap-2 w-full md:w-auto text-xs">
          <select
            value={jenisPekerjaanFilter}
            onChange={(e) => setJenisPekerjaanFilter(e.target.value as typeof jenisPekerjaanFilter)}
            className="w-full md:w-auto px-2.5 sm:px-3 py-2 border border-slate-200 rounded-lg bg-white text-slate-700 cursor-pointer min-w-0"
          >
            <option value="ALL">Semua Paket</option>
            <option value="Paket 1">Paket 1 (JTM & Gardu)</option>
            <option value="Paket 2">Paket 2 (JTR & SR)</option>
            <option value="Tiang">Khusus Tiang</option>
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
            className="w-full md:w-auto px-2.5 sm:px-3 py-2 border border-slate-200 rounded-lg bg-white text-slate-700 cursor-pointer min-w-0"
          >
            <option value="ALL">Semua Status</option>
            <option value="AKTIF">Aktif</option>
            <option value="HABIS">Pagu Habis</option>
            <option value="KEDALUWARSA">Kedaluwarsa</option>
          </select>
        </div>
      </div>

      {/* Tabel Master Kontrak — Mobile Cards + Desktop 5 Kolom */}
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs overflow-hidden">
        {/* MOBILE CARD VIEW (< md) */}
        <div className="md:hidden divide-y divide-slate-100">
          {filteredContracts.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-400">
              Tidak ada master kontrak yang sesuai dengan kriteria filter.
            </div>
          ) : (
            paginatedContracts.map((c) => {
              const realisasi = getContractRealization(c, workOrders);
              const nilai = realisasi.nilaiPagu;
              const used = realisasi.terpakai;
              const sisa = realisasi.sisa;
              const pct = nilai > 0 ? (used / nilai) * 100 : 0;
              const colors = getUsageColorClasses(pct);
              const semuaWoTertaut = workOrders.filter((w) => woBelongsToContract(w, c));

              return (
                <div key={c.id} className="p-4 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-mono font-bold text-slate-900 text-xs">{c.spkNumber}</div>
                      <div className="font-semibold text-slate-700 text-xs mt-0.5">{c.vendorName}</div>
                      <div className="text-[10px] text-slate-400 mt-0.5">
                        {c.jenisPekerjaan} • {c.validFrom} – {c.validTo}
                      </div>
                    </div>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 shrink-0">
                      {c.status}
                    </span>
                  </div>

                  <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-100 space-y-1">
                    <div className="flex justify-between text-[11px]">
                      <span className="font-bold text-slate-800">{formatRp(nilai)}</span>
                      <span className={`font-bold ${colors.text}`}>{pct.toFixed(1)}%</span>
                    </div>
                    <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
                      <div className={`h-full rounded-full ${colors.bar}`} style={{ width: `${Math.min(pct, 100)}%` }} />
                    </div>
                    <div className="flex justify-between text-[10px] text-slate-500">
                      <span>Pakai: {formatRp(used)}</span>
                      <span>Sisa: {formatRp(sisa)}</span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100">
                    <span className="text-[10.5px] font-semibold text-slate-500">{semuaWoTertaut.length} WO Tertaut</span>
                    <div className="flex items-center gap-1.5">
                      <EditActionButton size="sm" onClick={() => handleOpenEditContract(c)} title="Edit Kontrak" />
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* DESKTOP TABLE VIEW (md+) */}
        <div className="hidden md:block w-full overflow-x-auto">
          <table className="w-full min-w-[680px] lg:min-w-0 lg:table-fixed text-left text-xs border-collapse">
            <thead className="bg-[#f8fafc] text-slate-500 uppercase font-bold tracking-wider border-b border-slate-200 text-[10.5px]">
              <tr>
                <th className="py-3 px-4 w-[27%]">No. SPK &amp; Vendor</th>
                <th className="py-3 px-3 w-[22%]">Masa Berlaku &amp; Pengawas</th>
                <th className="py-3 px-3 w-[24%]">Nilai &amp; Realisasi Pagu</th>
                <th className="py-3 px-3 w-[11%] text-center">Status</th>
                <th className="py-3 px-4 w-[16%] text-center">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-800">
              {filteredContracts.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-slate-400">
                    <FileCheck2 className="w-8 h-8 mx-auto mb-2 opacity-40 text-amber-500" />
                    Tidak ada master kontrak yang sesuai dengan kriteria filter.
                  </td>
                </tr>
              ) : (
                paginatedContracts.map((c) => {
                  const realisasi = getContractRealization(c, workOrders);
                  const nilai = realisasi.nilaiPagu;
                  const used = realisasi.terpakai;
                  const sisa = realisasi.sisa;
                  const pct = nilai > 0 ? (used / nilai) * 100 : 0;
                  const colors = getUsageColorClasses(pct);
                  const isWarning = sisa < 0 || sisa <= nilai * 0.25 || c.status === 'HABIS';
                  const statusLabel = isWarning ? 'Perhatian' : (c.status === 'KEDALUWARSA' ? 'Kedaluwarsa' : 'Aktif');
                  const semuaWoTertaut = workOrders.filter((w) => woBelongsToContract(w, c));
                  const isExpanded = expandedContractId === c.id;
                  const sup = c.supervisorName ? parseSupervisor(c.supervisorName) : null;
                  const daysLeft = c.amandemenWaktu ? getDaysRemaining(c.amandemenWaktu) : null;
                  const isExpiringSoon = daysLeft !== null && daysLeft >= 0 && daysLeft <= 14;

                  return (
                    <React.Fragment key={c.id}>
                    <tr className="hover:bg-slate-50/70 transition-colors">
                      {/* 1. NO. SPK, PAKET & VENDOR */}
                      <td className="py-3 px-4 align-middle">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-mono font-bold text-slate-900 text-xs truncate" title={c.spkNumber}>
                            {c.spkNumber}
                          </span>
                          <span className={`px-1.5 py-0.5 rounded text-[9.5px] font-bold border ${
                            c.jenisPekerjaan === 'Paket 1'
                              ? 'bg-amber-50 text-amber-800 border-amber-200'
                              : c.jenisPekerjaan === 'Paket 2'
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                              : 'bg-blue-50 text-blue-800 border-blue-200'
                          }`}>
                            {c.jenisPekerjaan || 'Paket 1'}
                          </span>
                        </div>
                        <div className="font-semibold text-slate-700 text-xs mt-1 truncate" title={c.vendorName}>
                          {c.vendorName}
                        </div>
                      </td>

                      {/* 2. MASA BERLAKU, AMANDEMEN & PENGAWAS */}
                      <td className="py-3 px-3 align-middle">
                        <div className="text-[11px] text-slate-700 font-medium">
                          {c.validFrom || '01 Jan'} – {c.validTo || '31 Des 2026'}
                        </div>
                        {c.amandemenWaktu && (
                          <div className={`text-[10px] font-semibold mt-0.5 inline-flex items-center gap-1 ${isExpiringSoon ? 'text-rose-600' : 'text-amber-700'}`}>
                            {isExpiringSoon ? <AlertTriangle className="w-3 h-3 shrink-0" /> : <Clock className="w-3 h-3 shrink-0" />}
                            <span>Amd: {c.amandemenWaktu}{isExpiringSoon ? ` (H-${daysLeft})` : ''}</span>
                          </div>
                        )}
                        {sup && (
                          <div className="text-[10px] text-slate-500 mt-0.5 truncate" title={c.supervisorName}>
                            Pengawas: <b className="text-slate-700">{sup.name}</b>
                          </div>
                        )}
                      </td>

                      {/* 3. NILAI, TERPAKAI & SISA PAGU */}
                      <td className="py-3 px-3 align-middle">
                        <div className="flex items-center justify-between text-[11px] mb-1">
                          <span className="font-bold text-slate-900" title={`Nilai Kontrak: Rp ${nilai.toLocaleString('id-ID')}`}>
                            {formatRp(nilai)}
                          </span>
                          <span className={`font-bold text-[10.5px] ${colors.text}`}>{pct.toFixed(1)}%</span>
                        </div>
                        <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden border border-slate-200">
                          <div
                            className={`h-full rounded-full transition-all duration-300 ${colors.bar}`}
                            style={{ width: `${Math.min(pct, 100)}%` }}
                          />
                        </div>
                        <div className="flex items-center justify-between text-[10px] text-slate-500 mt-1">
                          <span>Pakai: <b className="text-slate-700">{formatRp(used)}</b></span>
                          <span>Sisa: <b className="text-slate-700">{formatRp(sisa)}</b></span>
                        </div>
                      </td>

                      {/* 4. STATUS */}
                      <td className="py-3 px-3 text-center align-middle">
                        <span className={`inline-flex items-center justify-center px-2.5 py-0.5 rounded-full text-[10.5px] font-bold ${
                          statusLabel === 'Aktif'
                            ? 'bg-[#eaf8f0] text-[#1e834b]'
                            : statusLabel === 'Perhatian'
                            ? 'bg-[#fef3dd] text-[#b45309]'
                            : 'bg-rose-50 text-rose-700'
                        }`}>
                          {statusLabel}
                        </span>
                      </td>

                      {/* 5. AKSI */}
                      <td className="py-3 px-4 text-center align-middle">
                        <div className="inline-flex items-center justify-center gap-1">
                          <button
                            type="button"
                            onClick={() => setExpandedContractId(isExpanded ? null : c.id)}
                            className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-[10.5px] font-bold border transition-colors cursor-pointer bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100"
                            title="Lihat Work Order yang tertaut ke kontrak ini"
                          >
                            <Boxes className="w-3 h-3" />
                            <span>{semuaWoTertaut.length} WO</span>
                          </button>
                          <EditActionButton size="sm" onClick={() => handleOpenEditContract(c)} title="Edit Kontrak" />
                          <DeleteActionButton
                            size="sm"
                            disabled={semuaWoTertaut.length > 0}
                            onClick={() => {
                              if (semuaWoTertaut.length > 0) {
                                alert(`Kontrak ${c.spkNumber} tidak dapat dihapus karena masih tertaut pada ${semuaWoTertaut.length} Work Order aktif.`);
                                return;
                              }
                              if (confirm(`Apakah Anda yakin ingin menghapus kontrak ${c.spkNumber}?`)) {
                                deleteContract(c.id);
                              }
                            }}
                            title={semuaWoTertaut.length > 0 ? 'Kontrak tertaut WO tidak bisa dihapus' : 'Hapus Kontrak'}
                          />
                        </div>
                      </td>
                    </tr>

                    {isExpanded && (
                      <tr className="bg-slate-50/70">
                        <td colSpan={5} className="px-6 py-4">
                          <div className="text-[11px] font-bold text-slate-600 uppercase tracking-wide mb-2">
                            Work Order Tertaut &amp; Pemakaian Pagu
                          </div>
                          {semuaWoTertaut.length === 0 ? (
                            <div className="text-xs text-slate-500">
                              Belum ada Work Order yang memakai kontrak ini.
                            </div>
                          ) : (
                            <table className="w-full text-[11px] bg-white border border-slate-200 rounded-lg overflow-hidden">
                              <thead className="bg-slate-100/80 text-slate-600">
                                <tr>
                                  <th className="text-left px-3 py-2 font-semibold">No. WO</th>
                                  <th className="text-left px-3 py-2 font-semibold">Pelanggan</th>
                                  <th className="text-left px-3 py-2 font-semibold">Kategori</th>
                                  <th className="text-left px-3 py-2 font-semibold">Status</th>
                                  <th className="text-right px-3 py-2 font-semibold">Beban Pagu</th>
                                  <th className="text-center px-3 py-2 font-semibold">Progres</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100">
                                {semuaWoTertaut.map((w) => {
                                  const memotong = isWoCommittingPagu(w);
                                  return (
                                    <tr key={w.id}>
                                      <td className="px-3 py-2 font-semibold text-slate-800">{w.noWorkOrder || w.id}</td>
                                      <td className="px-3 py-2 text-slate-700">{w.customerName}</td>
                                      <td className="px-3 py-2 text-slate-600">{w.category}</td>
                                      <td className="px-3 py-2">
                                        <span className={memotong ? 'text-emerald-700 font-semibold' : 'text-slate-500'}>
                                          {w.status}
                                          {!memotong && ' (belum memotong pagu)'}
                                        </span>
                                      </td>
                                      <td className="px-3 py-2 text-right font-semibold text-slate-800">
                                        {memotong ? formatRp(getWoContractValue(w, c)) : '—'}
                                      </td>
                                      <td className="px-3 py-2 text-center text-slate-700">{w.progress}%</td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                              <tfoot className="bg-slate-50">
                                <tr>
                                  <td colSpan={4} className="px-3 py-2 text-right font-bold text-slate-700">
                                    Total dibebankan ke kontrak ini
                                  </td>
                                  <td className="px-3 py-2 text-right font-bold text-slate-900">{formatRp(used)}</td>
                                  <td className="px-3 py-2 text-center font-bold text-slate-700">{realisasi.persen}%</td>
                                </tr>
                              </tfoot>
                            </table>
                          )}
                        </td>
                      </tr>
                    )}
                    </React.Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        <Pagination
          currentPage={safeContractPage}
          totalItems={filteredContracts.length}
          itemsPerPage={contractPageSize}
          onPageChange={setContractPage}
          onItemsPerPageChange={setContractPageSize}
          pageSizeOptions={[5, 10, 25, 50]}
        />
      </div>
        </>
      ) : (
        /* TAB 2: MASTER VENDOR JASA (SINGLE SOURCE OF TRUTH) */
        <div className="space-y-4">
          <div className="bg-white p-3.5 sm:p-4 rounded-xl border border-slate-200/90 shadow-2xs flex flex-col md:flex-row items-stretch md:items-center justify-between gap-2.5 sm:gap-3">
            <div className="relative w-full md:flex-1 md:max-w-md">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Cari nama PT/CV vendor, direktur, NPWP, alamat..."
                value={vendorSearch}
                onChange={(e) => setVendorSearch(e.target.value)}
                className="w-full pl-9 pr-3 py-2 text-xs border border-slate-200 rounded-lg bg-slate-50/50 focus:outline-hidden focus:ring-1 focus:ring-blue-500"
              />
            </div>
            <div className="flex items-center gap-2 text-xs w-full md:w-auto">
              <select
                value={vendorStatusFilter}
                onChange={(e) => setVendorStatusFilter(e.target.value as typeof vendorStatusFilter)}
                className="w-full md:w-auto px-3 py-2 border border-slate-200 rounded-lg bg-white text-slate-700 cursor-pointer"
              >
                <option value="ALL">Semua Status ({vendors.length})</option>
                <option value="AKTIF">Aktif ({activeVendors.length})</option>
                <option value="NONAKTIF">Nonaktif ({vendors.length - activeVendors.length})</option>
              </select>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs overflow-hidden">
            {/* MOBILE CARD VIEW: MASTER VENDOR (< md) */}
            <div className="md:hidden divide-y divide-slate-100">
              {filteredVendors.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-400">
                  <Building2 className="w-8 h-8 mx-auto mb-2 opacity-40 text-blue-500" />
                  Belum ada data vendor jasa yang sesuai pencarian.
                </div>
              ) : (
                filteredVendors.map((v) => {
                  const linkedContractsCount = contracts.filter(
                    (c) => c.vendorId === v.id || normalizeVendorKey(c.vendorName) === normalizeVendorKey(v.name)
                  ).length;
                  const linkedWoCount = workOrders.filter(
                    (w) => normalizeVendorKey(w.vendor || '') === normalizeVendorKey(v.name)
                  ).length;
                  const isLocked = linkedContractsCount > 0 || linkedWoCount > 0;

                  return (
                    <div key={v.id} className="p-3.5 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-bold text-slate-900 text-xs">{v.name}</div>
                          <div className="text-[10.5px] text-slate-500 mt-0.5">
                            PIC/Dir: <span className="font-medium text-slate-700">{v.director || '—'}</span>
                          </div>
                        </div>
                        <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold border shrink-0 ${
                          v.status === 'AKTIF'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-slate-100 text-slate-600 border-slate-200'
                        }`}>
                          {v.status}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {(v.jenisPekerjaan || []).map((jp) => (
                          <span
                            key={jp}
                            className={`px-1.5 py-0.5 rounded text-[9.5px] font-bold border ${
                              jp === 'Paket 1'
                                ? 'bg-amber-50 text-amber-800 border-amber-200'
                                : jp === 'Paket 2'
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                : 'bg-blue-50 text-blue-800 border-blue-200'
                            }`}
                          >
                            {jp}
                          </span>
                        ))}
                        {v.phone && (
                          <span className="text-[10.5px] font-mono text-slate-600 inline-flex items-center gap-1">
                            <Phone className="w-3 h-3 text-emerald-600" />
                            {v.phone}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
                        <span className="text-[10.5px] text-slate-500 font-medium">
                          {linkedContractsCount} SPK • {linkedWoCount} WO
                        </span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <EditActionButton size="sm" onClick={() => handleOpenEditVendor(v)} title="Edit Data Vendor" />
                          <DeleteActionButton
                            size="sm"
                            disabled={isLocked}
                            onClick={() => {
                              if (isLocked) {
                                showToast(`⚠️ Vendor ${v.name} masih tertaut pada ${linkedContractsCount} SPK / ${linkedWoCount} WO. Ubah status ke NONAKTIF jika tidak lagi dipakai.`);
                                return;
                              }
                              if (confirm(`Hapus vendor "${v.name}" dari Master Vendor?`)) {
                                deleteVendor(v.id);
                              }
                            }}
                            title={isLocked ? 'Vendor tertaut SPK/WO aktif tidak bisa dihapus' : 'Hapus Vendor'}
                          />
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* DESKTOP TABLE VIEW (md+) */}
            <div className="hidden md:block w-full overflow-x-auto">
              <table className="w-full min-w-[680px] lg:min-w-0 lg:table-fixed text-left text-xs border-collapse">
                <thead className="bg-[#f8fafc] text-slate-500 uppercase font-bold tracking-wider border-b border-slate-200 text-[10.5px]">
                  <tr>
                    <th className="py-3 px-4 w-[28%]">Vendor Jasa &amp; NPWP</th>
                    <th className="py-3 px-3 w-[18%]">Paket Jasa</th>
                    <th className="py-3 px-3 w-[28%]">Kontak &amp; Alamat</th>
                    <th className="py-3 px-3 w-[14%] text-center">SPK &amp; Status</th>
                    <th className="py-3 px-4 w-[12%] text-center">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-800">
                  {filteredVendors.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-12 text-center text-slate-400">
                        <Building2 className="w-8 h-8 mx-auto mb-2 opacity-40 text-blue-500" />
                        Belum ada data vendor jasa yang sesuai pencarian.
                      </td>
                    </tr>
                  ) : (
                    filteredVendors.map((v) => {
                      const linkedContractsCount = contracts.filter(
                        (c) => c.vendorId === v.id || normalizeVendorKey(c.vendorName) === normalizeVendorKey(v.name)
                      ).length;
                      const linkedWoCount = workOrders.filter(
                        (w) => normalizeVendorKey(w.vendor || '') === normalizeVendorKey(v.name)
                      ).length;
                      const isLocked = linkedContractsCount > 0 || linkedWoCount > 0;

                      return (
                        <tr key={v.id} className="hover:bg-slate-50/70 transition-colors">
                          <td className="py-3 px-4 align-middle">
                            <div className="font-bold text-slate-900 text-xs truncate" title={v.name}>
                              {v.name}
                            </div>
                            <div className="text-[10.5px] text-slate-500 mt-0.5 truncate">
                              PIC/Dir: <span className="font-medium text-slate-700">{v.director || '—'}</span>
                            </div>
                            {v.npwp && (
                              <div className="text-[10px] font-mono text-slate-400 mt-0.5">
                                NPWP: {v.npwp}
                              </div>
                            )}
                          </td>

                          <td className="py-3 px-3 align-middle">
                            <div className="flex flex-wrap gap-1">
                              {(v.jenisPekerjaan || []).map((jp) => (
                                <span
                                  key={jp}
                                  className={`px-1.5 py-0.5 rounded text-[9.5px] font-bold border ${
                                    jp === 'Paket 1'
                                      ? 'bg-amber-50 text-amber-800 border-amber-200'
                                      : jp === 'Paket 2'
                                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                      : 'bg-blue-50 text-blue-800 border-blue-200'
                                  }`}
                                >
                                  {jp}
                                </span>
                              ))}
                            </div>
                          </td>

                          <td className="py-3 px-3 align-middle">
                            <div className="flex items-center gap-2 text-[10.5px] text-slate-600 flex-wrap">
                              {v.phone && (
                                <span className="inline-flex items-center gap-1 font-mono">
                                  <Phone className="w-3 h-3 text-emerald-600 shrink-0" />
                                  {v.phone}
                                </span>
                              )}
                              {v.email && (
                                <span className="inline-flex items-center gap-1 text-slate-500 truncate">
                                  <Mail className="w-3 h-3 text-slate-400 shrink-0" />
                                  <span className="truncate">{v.email}</span>
                                </span>
                              )}
                            </div>
                            {v.address && (
                              <div className="text-[10px] text-slate-400 mt-0.5 truncate" title={v.address}>
                                {v.address}
                              </div>
                            )}
                          </td>

                          <td className="py-3 px-3 text-center align-middle">
                            <div className="flex flex-col items-center gap-1">
                              <span
                                className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                                  v.status === 'AKTIF'
                                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                    : 'bg-slate-100 text-slate-500 border-slate-200'
                                }`}
                              >
                                {v.status}
                              </span>
                              <span className="text-[10px] text-slate-400 font-medium">
                                {linkedContractsCount} SPK · {linkedWoCount} WO
                              </span>
                            </div>
                          </td>

                          <td className="py-3 px-4 text-center align-middle">
                            <div className="inline-flex items-center justify-center gap-1.5">
                              <EditActionButton size="sm" onClick={() => handleOpenEditVendor(v)} title="Edit Master Vendor" />
                              <DeleteActionButton
                                size="sm"
                                disabled={isLocked}
                                onClick={() => {
                                  if (isLocked) {
                                    showToast(`⚠️ Vendor ${v.name} masih tertaut pada ${linkedContractsCount} SPK / ${linkedWoCount} WO. Ubah status ke NONAKTIF jika tidak lagi dipakai.`);
                                    return;
                                  }
                                  if (confirm(`Hapus vendor "${v.name}" dari Master Vendor?`)) {
                                    deleteVendor(v.id);
                                  }
                                }}
                                title={isLocked ? 'Vendor tertaut SPK/WO tidak bisa dihapus' : 'Hapus Vendor'}
                              />
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* MODAL: TAMBAH / EDIT MASTER KONTRAK                      */}
      {/* ======================================================== */}
      {isContractModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="bg-white rounded-2xl max-w-xl w-full max-h-[92vh] overflow-y-auto p-5 sm:p-6 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-start justify-between border-b border-slate-100 pb-3.5">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-500/10 border border-amber-200/80 flex items-center justify-center shrink-0 text-amber-700">
                  <FileCheck2 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-900 text-sm">
                    {editingContract ? 'Edit Master Kontrak KHS' : 'Terbitkan Master Kontrak Baru'}
                  </h3>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Surat Perjanjian Kerja (SPK), rekanan vendor, pagu anggaran, dan addendum
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsContractModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-lg p-1.5 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveContract} className="space-y-3.5 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Nomor SPK / Kontrak <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={contractForm.spkNumber}
                  onChange={(e) => setContractForm({ ...contractForm, spkNumber: e.target.value })}
                  placeholder="Contoh: SPK-0400/2026 atau 0021.PJ/DAN.02.03/UP3-BTS/2026"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs font-mono font-bold text-slate-800 focus:outline-hidden focus:border-amber-500 focus:ring-1 focus:ring-amber-500"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="font-semibold text-slate-700">
                    Rekanan Vendor Jasa <span className="text-rose-500">*</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => handleOpenAddVendor(true)}
                    className="text-[11px] font-bold text-blue-600 hover:text-blue-800 inline-flex items-center gap-0.5 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    <span>Vendor Baru</span>
                  </button>
                </div>
                <select
                  required
                  value={vendorOptionValue}
                  onChange={(e) => {
                    const val = e.target.value;
                    const matched = vendors.find((v) => v.id === val);
                    if (matched) {
                      setContractForm({
                        ...contractForm,
                        vendorId: matched.id,
                        vendorName: matched.name,
                      });
                    } else if (val === '') {
                      setContractForm({
                        ...contractForm,
                        vendorId: '',
                        vendorName: '',
                      });
                    }
                  }}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs font-semibold text-slate-800 bg-white focus:outline-hidden focus:border-amber-500 focus:ring-1 focus:ring-amber-500 cursor-pointer"
                >
                  <option value="">-- Pilih Vendor dari Master Vendor --</option>
                  {vendorOptionValue === '__UNMATCHED__' && (
                    <option value="__UNMATCHED__">
                      {contractForm.vendorName} — belum terdaftar di Master Vendor
                    </option>
                  )}
                  {vendors.map((v) => (
                    <option key={v.id} value={v.id} disabled={v.status !== 'AKTIF' && v.id !== contractForm.vendorId}>
                      {v.name}{v.status !== 'AKTIF' ? ' (NONAKTIF)' : ''}
                    </option>
                  ))}
                </select>
                <span className="text-[10px] text-slate-400 mt-1 block">
                  Diambil otomatis dari Master Vendor Jasa agar nama perusahaan selalu konsisten di seluruh WO &amp; akun login Vendor.
                </span>
              </div>

              {/* Pengawas Lapangan */}
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Nama Pengawas Lapangan <span className="text-rose-500">*</span>
                </label>
                <select
                  value={supervisorOptionValue}
                  onChange={(e) => {
                    const val = e.target.value;
                    const matched = supervisors.find((s) => s.id === val);
                    if (matched) {
                      setContractForm({
                        ...contractForm,
                        supervisorId: matched.id,
                        supervisorName: `${matched.name} (${matched.role})`,
                        supervisorRole: matched.role,
                      });
                    } else if (val === '') {
                      setContractForm({
                        ...contractForm,
                        supervisorId: '',
                        supervisorName: '',
                        supervisorRole: '',
                      });
                    }
                    // val === '__UNMATCHED__': pertahankan nama lama apa adanya.
                  }}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs font-semibold text-slate-800 bg-white focus:outline-hidden focus:border-amber-500 focus:ring-1 focus:ring-amber-500 cursor-pointer"
                >
                  <option value="">-- Pilih Pengawas Lapangan --</option>
                  {supervisorOptionValue === '__UNMATCHED__' && (
                    <option value="__UNMATCHED__">
                      {contractForm.supervisorName} — tidak ada di Master Pengawas
                    </option>
                  )}
                  {supervisors.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} — {s.role} ({s.unit})
                    </option>
                  ))}
                </select>
                <span className="text-[10px] text-slate-400 mt-1 block">
                  Pengawas yang akan bertanggung jawab dan menerima notifikasi alarm amandemen KHS
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3">
                {/* Paket Pekerjaan */}
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Paket Pekerjaan <span className="text-rose-500">*</span>
                  </label>
                  <select
                    value={contractForm.jenisPekerjaan}
                    onChange={(e) => setContractForm({ ...contractForm, jenisPekerjaan: e.target.value as typeof contractForm.jenisPekerjaan })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs text-slate-800 bg-white font-medium focus:outline-hidden focus:border-amber-500 focus:ring-1 focus:ring-amber-500 cursor-pointer"
                  >
                    <option value="Paket 1">Paket 1 (JTM & Gardu)</option>
                    <option value="Paket 2">Paket 2 (JTR & SR)</option>
                    <option value="Tiang">Khusus Tiang</option>
                  </select>
                </div>

                {/* Status Kontrak */}
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Status Kontrak</label>
                  <select
                    value={contractForm.status}
                    onChange={(e) => setContractForm({ ...contractForm, status: e.target.value as typeof contractForm.status })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs text-slate-800 bg-white font-medium focus:outline-hidden focus:border-amber-500 focus:ring-1 focus:ring-amber-500 cursor-pointer"
                  >
                    <option value="AKTIF">Aktif</option>
                    <option value="HABIS">Pagu Habis</option>
                    <option value="KEDALUWARSA">Kedaluwarsa</option>
                  </select>
                </div>
              </div>

              {/* Nilai Kontrak */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="font-semibold text-slate-700">
                    Nilai Kontrak Pagu (Rp) <span className="text-rose-500">*</span>
                  </label>
                  <span className="text-[11px] font-bold text-amber-800 bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
                    Rp {(contractForm.nilaiKontrak || 0).toLocaleString('id-ID')}
                  </span>
                </div>
                <input
                  type="number"
                  min="0"
                  step="1000000"
                  required
                  value={contractForm.nilaiKontrak || ''}
                  onChange={(e) => setContractForm({ ...contractForm, nilaiKontrak: parseFloat(e.target.value) || 0 })}
                  placeholder="2400000000"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs font-mono font-bold text-slate-800 focus:outline-hidden focus:border-amber-500 focus:ring-1 focus:ring-amber-500"
                />
              </div>

              {/* Masa Berlaku Asli */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Masa Berlaku: Mulai <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <input
                      type="text"
                      value={contractForm.validFrom}
                      onChange={(e) => setContractForm({ ...contractForm, validFrom: e.target.value })}
                      placeholder="01 Jan 2026"
                      className="w-full pl-8 pr-3 py-2 border border-slate-300 rounded-lg text-xs text-slate-800 focus:outline-hidden focus:border-amber-500 focus:ring-1 focus:ring-amber-500"
                    />
                    <Calendar className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  </div>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Masa Berlaku: Berakhir <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <input
                      type="text"
                      value={contractForm.validTo}
                      onChange={(e) => setContractForm({ ...contractForm, validTo: e.target.value })}
                      placeholder="31 Des 2026"
                      className="w-full pl-8 pr-3 py-2 border border-slate-300 rounded-lg text-xs text-slate-800 focus:outline-hidden focus:border-amber-500 focus:ring-1 focus:ring-amber-500"
                    />
                    <Calendar className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  </div>
                </div>
              </div>

              {/* INPUTAN AMANDEMEN KONTRAK (ADDENDUM) */}
              <div className="p-3.5 bg-slate-50 border border-slate-200/90 rounded-xl space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className="w-6 h-6 rounded-md bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                      <Clock className="w-3.5 h-3.5" />
                    </div>
                    <div>
                      <h4 className="font-bold text-slate-800 text-xs">Amandemen Kontrak (Addendum)</h4>
                    </div>
                  </div>
                  <span className="text-[10px] font-semibold text-slate-500 bg-white border border-slate-200 px-2 py-0.5 rounded-full">
                    Opsional / Jika Ada
                  </span>
                </div>
                <p className="text-[10.5px] text-slate-500 leading-relaxed">
                  Diisi jika kontrak mengalami perpanjangan waktu kerja atau terdapat penerbitan surat addendum SPK.
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-0.5">
                  {/* 2. ENTRY AN NOMER AMANDEMEN */}
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1 text-xs">
                      Nomor Addendum SPK
                    </label>
                    <input
                      type="text"
                      value={contractForm.nomorAmandemen}
                      onChange={(e) => setContractForm({ ...contractForm, nomorAmandemen: e.target.value })}
                      placeholder="0021.PJ.AMD-01/.../2026"
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs font-mono font-medium text-slate-800 bg-white focus:outline-hidden focus:border-amber-500 focus:ring-1 focus:ring-amber-500"
                    />
                    <span className="text-[10px] text-slate-400 mt-1 block">
                      Nomor surat addendum SPK resmi
                    </span>
                  </div>

                  {/* 1. DI TAMBAH INPUTAN AMANDEMEN WAKTU */}
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1 text-xs">
                      Amandemen Waktu (Batas Akhir)
                    </label>
                    <div className="relative">
                      <input
                        type="text"
                        value={contractForm.amandemenWaktu}
                        onChange={(e) => setContractForm({ ...contractForm, amandemenWaktu: e.target.value })}
                        placeholder="31 Mar 2027"
                        className="w-full pl-8 pr-3 py-2 border border-slate-300 rounded-lg text-xs font-mono font-medium text-slate-800 bg-white focus:outline-hidden focus:border-amber-500 focus:ring-1 focus:ring-amber-500"
                      />
                      <Clock className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    </div>
                    <span className="text-[10px] text-slate-400 mt-1 block">
                      Batas akhir perpanjangan masa berlaku
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsContractModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 border border-slate-200 transition cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl text-xs font-bold bg-amber-600 hover:bg-amber-700 text-white shadow-sm transition flex items-center gap-1.5 cursor-pointer"
                >
                  <FileCheck2 className="w-4 h-4" />
                  <span>Simpan Kontrak</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* MODAL: TAMBAH / EDIT MASTER VENDOR JASA                  */}
      {/* ======================================================== */}
      {isVendorModalOpen && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-slate-200 space-y-4 max-h-[92vh] overflow-y-auto">
            <div className="flex items-start justify-between border-b border-slate-100 pb-3.5">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-blue-50 border border-blue-200 flex items-center justify-center shrink-0 text-blue-700">
                  <Building2 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-900 text-sm">
                    {editingVendor ? 'Edit Master Vendor Jasa' : 'Daftarkan Vendor Jasa Baru'}
                  </h3>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Sumber data tunggal rekanan jasa konstruksi untuk seluruh SPK, WO, dan akun Vendor
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsVendorModalOpen(false);
                  setAutoSelectVendorForContract(false);
                }}
                className="text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-lg p-1.5 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveVendor} className="space-y-3.5 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Nama Perusahaan (PT / CV) <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={vendorForm.name}
                  onChange={(e) => setVendorForm({ ...vendorForm, name: e.target.value })}
                  placeholder="Contoh: PT. HILMAN PRIMA PERKASA"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs font-bold text-slate-900 focus:outline-hidden focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                />
                {editingVendor && (
                  <span className="text-[10px] text-blue-600 mt-1 block">
                    Jika nama perusahaan diubah, nama vendor di seluruh Kontrak SPK dan WO terkait akan ikut tersinkron otomatis.
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Direktur / PIC <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={vendorForm.director}
                    onChange={(e) => setVendorForm({ ...vendorForm, director: e.target.value })}
                    placeholder="Nama Direktur atau PIC"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs text-slate-800 focus:outline-hidden focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">No. Telepon / WA</label>
                  <input
                    type="text"
                    value={vendorForm.phone}
                    onChange={(e) => setVendorForm({ ...vendorForm, phone: e.target.value })}
                    placeholder="08xx-xxxx-xxxx"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs font-mono text-slate-800 focus:outline-hidden focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Email</label>
                  <input
                    type="email"
                    value={vendorForm.email}
                    onChange={(e) => setVendorForm({ ...vendorForm, email: e.target.value })}
                    placeholder="kontrak@perusahaan.co.id"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs text-slate-800 focus:outline-hidden focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">NPWP</label>
                  <input
                    type="text"
                    value={vendorForm.npwp}
                    onChange={(e) => setVendorForm({ ...vendorForm, npwp: e.target.value })}
                    placeholder="01.xxx.xxx.x-xxx.000"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs font-mono text-slate-800 focus:outline-hidden focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Alamat Perusahaan</label>
                <input
                  type="text"
                  value={vendorForm.address}
                  onChange={(e) => setVendorForm({ ...vendorForm, address: e.target.value })}
                  placeholder="Jl. ..., Kota/Kabupaten, Banten"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs text-slate-800 focus:outline-hidden focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1.5">
                    Cakupan Paket Jasa <span className="text-rose-500">*</span>
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {(['Paket 1', 'Paket 2', 'Tiang'] as const).map((pkt) => {
                      const active = vendorForm.jenisPekerjaan.includes(pkt);
                      return (
                        <button
                          key={pkt}
                          type="button"
                          onClick={() => toggleVendorPaket(pkt)}
                          className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition cursor-pointer ${
                            active
                              ? 'bg-blue-600 text-white border-blue-600'
                              : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          {active ? '✓ ' : ''}{pkt}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Status Vendor</label>
                  <select
                    value={vendorForm.status}
                    onChange={(e) => setVendorForm({ ...vendorForm, status: e.target.value as 'AKTIF' | 'NONAKTIF' })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs font-semibold text-slate-800 bg-white focus:outline-hidden focus:border-blue-500 focus:ring-1 focus:ring-blue-500 cursor-pointer"
                  >
                    <option value="AKTIF">AKTIF (Bisa dipilih di SPK &amp; WO)</option>
                    <option value="NONAKTIF">NONAKTIF (Disembunyikan dari SPK baru)</option>
                  </select>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    setIsVendorModalOpen(false);
                    setAutoSelectVendorForContract(false);
                  }}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 border border-slate-200 transition cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white shadow-sm transition flex items-center gap-1.5 cursor-pointer"
                >
                  <Building2 className="w-4 h-4" />
                  <span>{editingVendor ? 'Simpan Perubahan' : 'Simpan Vendor'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
