'use client';

import React, { useState, useMemo } from 'react';
import { usePromotorStore } from '@/store/usePromotorStore';
import { PenyulangRecord, UlpRecord } from '@/types';
import {
  Zap,
  Building2,
  Search,
  Plus,
  CheckCircle2,
  X,
  MapPin,
  User,
  Hash,
} from 'lucide-react';
import { Pagination } from '@/components/Pagination';
import { EditActionButton, DeleteActionButton } from '@/components/ActionIconButtons';

type ActiveTab = 'penyulang' | 'ulp';

export const MasterPenyulangUlpView: React.FC = () => {
  const {
    penyulangs,
    addPenyulang,
    updatePenyulang,
    deletePenyulang,
    ulps,
    addUlp,
    updateUlp,
    deleteUlp,
  } = usePromotorStore();

  const [activeTab, setActiveTab] = useState<ActiveTab>('penyulang');
  const [searchTerm, setSearchTerm] = useState('');
  const [filterStatus, setFilterStatus] = useState<string>('ALL');

  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // Modal Penyulang
  const [penyulangModalOpen, setPenyulangModalOpen] = useState(false);
  const [editingPenyulang, setEditingPenyulang] = useState<PenyulangRecord | null>(null);
  const [pylName, setPylName] = useState('');
  const [pylStatus, setPylStatus] = useState<'AKTIF' | 'NONAKTIF'>('AKTIF');

  // Modal ULP
  const [ulpModalOpen, setUlpModalOpen] = useState(false);
  const [editingUlp, setEditingUlp] = useState<UlpRecord | null>(null);
  const [ulpCode, setUlpCode] = useState('');
  const [ulpName, setUlpName] = useState('');
  const [ulpAddress, setUlpAddress] = useState('');
  const [ulpManager, setUlpManager] = useState('');
  const [ulpStatus, setUlpStatus] = useState<'AKTIF' | 'NONAKTIF'>('AKTIF');

  const handleSwitchTab = (tab: ActiveTab) => {
    setActiveTab(tab);
    setSearchTerm('');
    setFilterStatus('ALL');
    setCurrentPage(1);
  };

  // Filtered Penyulangs
  const filteredPenyulangs = useMemo(() => {
    return (penyulangs || []).filter((p) => {
      const q = searchTerm.toLowerCase();
      const matchSearch = !q || p.name.toLowerCase().includes(q);
      const matchStatus = filterStatus === 'ALL' || p.status === filterStatus;
      return matchSearch && matchStatus;
    });
  }, [penyulangs, searchTerm, filterStatus]);

  // Filtered ULPs
  const filteredUlps = useMemo(() => {
    return (ulps || []).filter((u) => {
      const q = searchTerm.toLowerCase();
      const matchSearch =
        !q ||
        u.name.toLowerCase().includes(q) ||
        (u.code && u.code.toLowerCase().includes(q)) ||
        (u.address && u.address.toLowerCase().includes(q)) ||
        (u.manager && u.manager.toLowerCase().includes(q));
      const matchStatus = filterStatus === 'ALL' || u.status === filterStatus;
      return matchSearch && matchStatus;
    });
  }, [ulps, searchTerm, filterStatus]);

  const paginatedPenyulangs = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredPenyulangs.slice(start, start + pageSize);
  }, [filteredPenyulangs, currentPage, pageSize]);

  const paginatedUlps = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredUlps.slice(start, start + pageSize);
  }, [filteredUlps, currentPage, pageSize]);

  // Penyulang Modal Handlers
  const openAddPenyulang = () => {
    setEditingPenyulang(null);
    setPylName('');
    setPylStatus('AKTIF');
    setPenyulangModalOpen(true);
  };

  const openEditPenyulang = (p: PenyulangRecord) => {
    setEditingPenyulang(p);
    setPylName(p.name);
    setPylStatus(p.status);
    setPenyulangModalOpen(true);
  };

  const handleSavePenyulang = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pylName.trim()) return;
    const payload: Omit<PenyulangRecord, 'id'> = {
      name: pylName.trim(),
      status: pylStatus,
    };
    if (editingPenyulang) {
      updatePenyulang(editingPenyulang.id, payload);
    } else {
      addPenyulang(payload);
    }
    setPenyulangModalOpen(false);
  };

  const handleDeletePenyulang = (p: PenyulangRecord) => {
    if (window.confirm(`Hapus master penyulang "${p.name}"?`)) {
      deletePenyulang(p.id);
    }
  };

  // ULP Modal Handlers
  const openAddUlp = () => {
    setEditingUlp(null);
    setUlpCode('');
    setUlpName('');
    setUlpAddress('');
    setUlpManager('');
    setUlpStatus('AKTIF');
    setUlpModalOpen(true);
  };

  const openEditUlp = (u: UlpRecord) => {
    setEditingUlp(u);
    setUlpCode(u.code || '');
    setUlpName(u.name);
    setUlpAddress(u.address || '');
    setUlpManager(u.manager || '');
    setUlpStatus(u.status);
    setUlpModalOpen(true);
  };

  const handleSaveUlp = (e: React.FormEvent) => {
    e.preventDefault();
    if (!ulpName.trim()) return;
    const payload: Omit<UlpRecord, 'id'> = {
      code: ulpCode.trim() || undefined,
      name: ulpName.trim(),
      address: ulpAddress.trim() || undefined,
      manager: ulpManager.trim() || undefined,
      status: ulpStatus,
    };
    if (editingUlp) {
      updateUlp(editingUlp.id, payload);
    } else {
      addUlp(payload);
    }
    setUlpModalOpen(false);
  };

  const handleDeleteUlp = (u: UlpRecord) => {
    if (window.confirm(`Hapus master ULP "${u.name}"?`)) {
      deleteUlp(u.id);
    }
  };

  const totalPenyulang = penyulangs.length;
  const activePenyulang = penyulangs.filter((p) => p.status === 'AKTIF').length;
  const totalUlp = ulps.length;
  const activeUlp = ulps.filter((u) => u.status === 'AKTIF').length;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight flex items-center gap-2.5">
            <Zap className="w-6 h-6 text-blue-600" />
            Master Data Penyulang & ULP
          </h1>
          <p className="text-xs text-slate-500 mt-1 max-w-2xl">
            Kelola daftar resmi Penyulang dan Unit Layanan Pelanggan (ULP) yang digunakan sebagai pilihan dropdown pada Form Survey Pelanggan.
          </p>
        </div>

        <button
          type="button"
          onClick={activeTab === 'penyulang' ? openAddPenyulang : openAddUlp}
          className="inline-flex items-center gap-2 px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl shadow-xs transition cursor-pointer shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>{activeTab === 'penyulang' ? 'Tambah Penyulang' : 'Tambah ULP'}</span>
        </button>
      </div>

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs">
          <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Total Penyulang</div>
          <div className="text-2xl font-black text-slate-900 mt-1">{totalPenyulang}</div>
          <div className="text-[11px] text-emerald-600 font-semibold mt-0.5 flex items-center gap-1">
            <CheckCircle2 className="w-3.5 h-3.5" /> {activePenyulang} Aktif di Form Survey
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs">
          <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Penyulang Non-Aktif</div>
          <div className="text-2xl font-black text-slate-700 mt-1">{totalPenyulang - activePenyulang}</div>
          <div className="text-[11px] text-slate-400 mt-0.5">Disembunyikan dari pilihan baru</div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs">
          <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">Total Unit (ULP)</div>
          <div className="text-2xl font-black text-blue-700 mt-1">{totalUlp}</div>
          <div className="text-[11px] text-emerald-600 font-semibold mt-0.5 flex items-center gap-1">
            <Building2 className="w-3.5 h-3.5" /> {activeUlp} Aktif
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs">
          <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">ULP Non-Aktif</div>
          <div className="text-2xl font-black text-slate-700 mt-1">{totalUlp - activeUlp}</div>
          <div className="text-[11px] text-slate-400 mt-0.5">Disembunyikan dari pilihan baru</div>
        </div>
      </div>

      {/* Tabs + Filters */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
        <div className="px-4 pt-3 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="grid grid-cols-2 sm:flex items-center gap-2 w-full sm:w-auto">
            <button
              type="button"
              onClick={() => handleSwitchTab('penyulang')}
              className={`px-3 sm:px-4 py-2.5 text-xs font-bold border-b-2 transition flex items-center justify-center gap-1.5 sm:gap-2 cursor-pointer ${
                activeTab === 'penyulang'
                  ? 'border-blue-600 text-blue-700 bg-blue-50/40 rounded-t-lg'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <Zap className="w-4 h-4 shrink-0" />
              <span className="truncate">Penyulang ({totalPenyulang})</span>
            </button>
            <button
              type="button"
              onClick={() => handleSwitchTab('ulp')}
              className={`px-3 sm:px-4 py-2.5 text-xs font-bold border-b-2 transition flex items-center justify-center gap-1.5 sm:gap-2 cursor-pointer ${
                activeTab === 'ulp'
                  ? 'border-blue-600 text-blue-700 bg-blue-50/40 rounded-t-lg'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <Building2 className="w-4 h-4 shrink-0" />
              <span className="truncate">ULP ({totalUlp})</span>
            </button>
          </div>
        </div>

        {/* Search & Filter Row */}
        <div className="p-4 bg-slate-50/70 border-b border-slate-200 flex flex-col md:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => {
                setSearchTerm(e.target.value);
                setCurrentPage(1);
              }}
              placeholder={
                activeTab === 'penyulang'
                  ? 'Cari nama penyulang...'
                  : 'Cari nama ULP, kode unit, alamat, atau manager...'
              }
              className="w-full pl-9 pr-3 py-2 text-xs bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
            />
          </div>

          <select
            value={filterStatus}
            onChange={(e) => {
              setFilterStatus(e.target.value);
              setCurrentPage(1);
            }}
            className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-xl font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
          >
            <option value="ALL">Semua Status</option>
            <option value="AKTIF">AKTIF</option>
            <option value="NONAKTIF">NONAKTIF</option>
          </select>
        </div>

        {/* Table Content */}
        {activeTab === 'penyulang' ? (
          <>
            {/* MOBILE CARD VIEW: PENYULANG (< md) */}
            <div className="md:hidden divide-y divide-slate-100">
              {paginatedPenyulangs.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-400">
                  Tidak ada data penyulang yang sesuai pencarian.
                </div>
              ) : (
                paginatedPenyulangs.map((p) => (
                  <div key={p.id} className="p-3.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-bold text-slate-900 text-xs truncate">{p.name}</div>
                      <span
                        className={`inline-flex mt-1 px-2 py-0.5 rounded-md text-[10px] font-bold border ${
                          p.status === 'AKTIF'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-slate-100 text-slate-600 border-slate-200'
                        }`}
                      >
                        {p.status}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <EditActionButton size="sm" onClick={() => openEditPenyulang(p)} title="Edit Penyulang" />
                      <DeleteActionButton size="sm" onClick={() => handleDeletePenyulang(p)} title="Hapus Penyulang" />
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-100/80 border-b border-slate-200 text-[10.5px] font-bold text-slate-600 uppercase tracking-wider">
                    <th className="py-3 px-4">Nama Penyulang</th>
                    <th className="py-3 px-4 text-center w-36">Status</th>
                    <th className="py-3 px-4 text-center w-28">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {paginatedPenyulangs.length === 0 ? (
                    <tr>
                      <td colSpan={3} className="py-10 text-center text-slate-400">
                        Tidak ada data penyulang yang sesuai pencarian.
                      </td>
                    </tr>
                  ) : (
                    paginatedPenyulangs.map((p) => (
                      <tr key={p.id} className="hover:bg-blue-50/30 transition">
                        <td className="py-3 px-4 font-bold text-slate-900">{p.name}</td>
                        <td className="py-3 px-4 text-center">
                          <span
                            className={`inline-flex px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${
                              p.status === 'AKTIF'
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : 'bg-slate-100 text-slate-600 border-slate-200'
                            }`}
                          >
                            {p.status}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-center">
                          <div className="inline-flex items-center gap-1.5">
                            <EditActionButton size="sm" onClick={() => openEditPenyulang(p)} title="Edit Penyulang" />
                            <DeleteActionButton size="sm" onClick={() => handleDeletePenyulang(p)} title="Hapus Penyulang" />
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            <div className="p-4 border-t border-slate-200">
              <Pagination
                currentPage={currentPage}
                totalItems={filteredPenyulangs.length}
                itemsPerPage={pageSize}
                onPageChange={setCurrentPage}
                onItemsPerPageChange={(size) => {
                  setPageSize(size);
                  setCurrentPage(1);
                }}
              />
            </div>
          </>
        ) : (
          <>
            {/* MOBILE CARD VIEW: ULP (< md) */}
            <div className="md:hidden divide-y divide-slate-100">
              {paginatedUlps.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-400">
                  Tidak ada data ULP yang sesuai pencarian.
                </div>
              ) : (
                paginatedUlps.map((u) => (
                  <div key={u.id} className="p-3.5 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-bold text-slate-900 text-xs">{u.name}</span>
                          {u.code && (
                            <span className="font-mono text-[10px] font-semibold bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded border border-slate-200">
                              {u.code}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-600 mt-0.5 line-clamp-2">{u.address || '—'}</div>
                      </div>
                      <span
                        className={`inline-flex px-2 py-0.5 rounded-md text-[10px] font-bold border shrink-0 ${
                          u.status === 'AKTIF'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-slate-100 text-slate-600 border-slate-200'
                        }`}
                      >
                        {u.status}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
                      <div className="text-[10.5px] text-slate-500 truncate">
                        Manager: <b className="text-slate-700">{u.manager || '—'}</b>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <EditActionButton size="sm" onClick={() => openEditUlp(u)} title="Edit ULP" />
                        <DeleteActionButton size="sm" onClick={() => handleDeleteUlp(u)} title="Hapus ULP" />
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-100/80 border-b border-slate-200 text-[10.5px] font-bold text-slate-600 uppercase tracking-wider">
                    <th className="py-3 px-4">Kode Unit</th>
                    <th className="py-3 px-4">Nama Unit Layanan Pelanggan (ULP)</th>
                    <th className="py-3 px-4">Alamat Kantor</th>
                    <th className="py-3 px-4">Manager / TL Teknik</th>
                    <th className="py-3 px-4 text-center">Status</th>
                    <th className="py-3 px-4 text-center w-28">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {paginatedUlps.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-10 text-center text-slate-400">
                        Tidak ada data ULP yang sesuai pencarian.
                      </td>
                    </tr>
                  ) : (
                    paginatedUlps.map((u) => (
                      <tr key={u.id} className="hover:bg-blue-50/30 transition">
                        <td className="py-3 px-4 font-mono text-slate-600 font-semibold">
                          {u.code || '—'}
                        </td>
                        <td className="py-3 px-4 font-bold text-slate-900">{u.name}</td>
                        <td className="py-3 px-4 text-slate-600">{u.address || '—'}</td>
                        <td className="py-3 px-4 text-slate-700 font-medium">{u.manager || '—'}</td>
                        <td className="py-3 px-4 text-center">
                          <span
                            className={`inline-flex px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${
                              u.status === 'AKTIF'
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : 'bg-slate-100 text-slate-600 border-slate-200'
                            }`}
                          >
                            {u.status}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-center">
                          <div className="inline-flex items-center gap-1.5">
                            <EditActionButton size="sm" onClick={() => openEditUlp(u)} title="Edit ULP" />
                            <DeleteActionButton size="sm" onClick={() => handleDeleteUlp(u)} title="Hapus ULP" />
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            <div className="p-4 border-t border-slate-200">
              <Pagination
                currentPage={currentPage}
                totalItems={filteredUlps.length}
                itemsPerPage={pageSize}
                onPageChange={setCurrentPage}
                onItemsPerPageChange={(size) => {
                  setPageSize(size);
                  setCurrentPage(1);
                }}
              />
            </div>
          </>
        )}
      </div>

      {/* Modal Tambah / Edit Penyulang */}
      {penyulangModalOpen && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-md overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
                <Zap className="w-4 h-4 text-blue-600" />
                {editingPenyulang ? 'Edit Master Penyulang' : 'Tambah Master Penyulang'}
              </h3>
              <button
                type="button"
                onClick={() => setPenyulangModalOpen(false)}
                className="p-1 rounded-lg hover:bg-slate-200 text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSavePenyulang} className="p-5 space-y-4 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Nama Penyulang <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={pylName}
                  onChange={(e) => setPylName(e.target.value)}
                  placeholder="Contoh: CITRA atau P. Leuwidamar"
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Status</label>
                <select
                  value={pylStatus}
                  onChange={(e) => setPylStatus(e.target.value as 'AKTIF' | 'NONAKTIF')}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl font-semibold text-slate-900 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                >
                  <option value="AKTIF">AKTIF</option>
                  <option value="NONAKTIF">NONAKTIF</option>
                </select>
              </div>

              <div className="pt-2 flex justify-end gap-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setPenyulangModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 font-bold hover:bg-slate-50 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold shadow-xs cursor-pointer"
                >
                  {editingPenyulang ? 'Simpan Perubahan' : 'Simpan Penyulang'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Tambah / Edit ULP */}
      {ulpModalOpen && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-md overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
                <Building2 className="w-4 h-4 text-blue-600" />
                {editingUlp ? 'Edit Master ULP' : 'Tambah Master ULP'}
              </h3>
              <button
                type="button"
                onClick={() => setUlpModalOpen(false)}
                className="p-1 rounded-lg hover:bg-slate-200 text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveUlp} className="p-5 space-y-4 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Nama Unit Layanan Pelanggan (ULP) <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={ulpName}
                  onChange={(e) => setUlpName(e.target.value)}
                  placeholder="Contoh: ULP Rangkasbitung"
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    <Hash className="w-3 h-3 inline mr-1 text-slate-400" />
                    Kode Unit
                  </label>
                  <input
                    type="text"
                    value={ulpCode}
                    onChange={(e) => setUlpCode(e.target.value)}
                    placeholder="Contoh: 53211"
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-mono text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Status</label>
                  <select
                    value={ulpStatus}
                    onChange={(e) => setUlpStatus(e.target.value as 'AKTIF' | 'NONAKTIF')}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-semibold text-slate-900 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                  >
                    <option value="AKTIF">AKTIF</option>
                    <option value="NONAKTIF">NONAKTIF</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  <User className="w-3 h-3 inline mr-1 text-slate-400" />
                  Manager / TL Teknik ULP
                </label>
                <input
                  type="text"
                  value={ulpManager}
                  onChange={(e) => setUlpManager(e.target.value)}
                  placeholder="Contoh: Daud Febrizer"
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  <MapPin className="w-3 h-3 inline mr-1 text-slate-400" />
                  Alamat Kantor ULP
                </label>
                <textarea
                  rows={2}
                  value={ulpAddress}
                  onChange={(e) => setUlpAddress(e.target.value)}
                  placeholder="Alamat kantor ULP..."
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                />
              </div>

              <div className="pt-2 flex justify-end gap-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setUlpModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 font-bold hover:bg-slate-50 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold shadow-xs cursor-pointer"
                >
                  {editingUlp ? 'Simpan Perubahan' : 'Simpan ULP'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
