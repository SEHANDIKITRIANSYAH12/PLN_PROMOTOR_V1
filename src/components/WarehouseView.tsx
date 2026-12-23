'use client';

import React, { useState } from 'react';
import { usePromotorStore } from '@/store/usePromotorStore';
import { StockMaterial } from '@/types';
import {
  Warehouse,
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  Search,
  Plus,
  X,
  Save,
  Package
} from 'lucide-react';
import { Pagination } from '@/components/Pagination';
import { EditActionButton, DeleteActionButton } from '@/components/ActionIconButtons';

interface WarehouseViewProps {
  embedded?: boolean;
}

export const WarehouseView: React.FC<WarehouseViewProps> = ({ embedded = false }) => {
  const { stocks, updateStock, addStock, deleteStock, showToast, currentRole } = usePromotorStore();
  const canEditStock = currentRole === 'Super Admin' || currentRole === 'Admin Gudang';
  const [searchTerm, setSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [stockPage, setStockPage] = useState(1);
  const [stockPageSize, setStockPageSize] = useState(10);

  // Modal Edit / Tambah Material Gudang
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [modalMode, setModalMode] = useState<'create' | 'edit'>('edit');
  const [originalCode, setOriginalCode] = useState<string>('');
  const [formStock, setFormStock] = useState<StockMaterial>({
    code: '',
    name: '',
    category: 'Trafo',
    qtyFisik: 0,
    qtySap: 0,
    qtyMrwi: 0,
    qtyAlokasi: 0,
    qtySisa: 0,
    unit: 'Unit',
    status: 'Aman',
  });

  // Kategori & status unik untuk dropdown filter
  const categories = Array.from(new Set(stocks.map((s) => s.category).filter(Boolean)));
  const statuses = Array.from(new Set(stocks.map((s) => s.status).filter(Boolean)));
  const [statusFilter, setStatusFilter] = useState<string>('ALL');

  const filteredStocks = stocks.filter((s) => {
    const matchSearch =
      s.code.toLowerCase().includes(searchTerm.toLowerCase()) ||
      s.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      s.category.toLowerCase().includes(searchTerm.toLowerCase());
    const matchCat = categoryFilter === 'ALL' || s.category === categoryFilter;
    const matchStatus = statusFilter === 'ALL' || s.status === statusFilter;
    return matchSearch && matchCat && matchStatus;
  });

  const paginatedStocks = filteredStocks.slice(
    (stockPage - 1) * stockPageSize,
    stockPage * stockPageSize
  );

  const handleOpenEdit = (stock: StockMaterial) => {
    setModalMode('edit');
    setOriginalCode(stock.code);
    setFormStock({
      ...stock,
      qtySap: stock.qtySap !== undefined ? stock.qtySap : stock.qtyFisik,
      qtyMrwi: stock.qtyMrwi !== undefined ? stock.qtyMrwi : 0,
    });
    setIsModalOpen(true);
  };

  const handleOpenCreate = () => {
    setModalMode('create');
    setOriginalCode('');
    setFormStock({
      code: '',
      name: '',
      category: 'Trafo',
      qtyFisik: 0,
      qtySap: 0,
      qtyMrwi: 0,
      qtyAlokasi: 0,
      qtySisa: 0,
      unit: 'Unit',
      status: 'Aman',
    });
    setIsModalOpen(true);
  };

  const handleSaveStock = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCode = formStock.code.trim();
    if (!cleanCode) {
      alert('Nomor / Kode Material wajib diisi.');
      return;
    }
    if (!formStock.name.trim()) {
      alert('Nama / Uraian Material wajib diisi.');
      return;
    }

    if (modalMode === 'edit') {
      // Jika kode diubah, periksa duplikasi terhadap material lain
      if (cleanCode.toLowerCase() !== originalCode.toLowerCase()) {
        const exists = stocks.some(
          (s) => s.code.toLowerCase() === cleanCode.toLowerCase() && s.code.toLowerCase() !== originalCode.toLowerCase()
        );
        if (exists) {
          alert(`Nomor material "${cleanCode}" sudah digunakan oleh item material lain di gudang!`);
          return;
        }
      }

      updateStock(originalCode, {
        code: cleanCode,
        newCode: cleanCode,
        name: formStock.name,
        category: formStock.category,
        qtyFisik: Number(formStock.qtyFisik),
        qtySap: Number(formStock.qtySap ?? formStock.qtyFisik),
        qtyMrwi: Number(formStock.qtyMrwi ?? 0),
        qtyAlokasi: Number(formStock.qtyAlokasi),
        unit: formStock.unit,
      });
    } else {
      // Periksa duplikasi kode
      const exists = stocks.some((s) => s.code.toLowerCase() === cleanCode.toLowerCase());
      if (exists) {
        alert(`Material dengan kode ${cleanCode} sudah ada di gudang!`);
        return;
      }
      addStock({
        ...formStock,
        code: cleanCode,
        qtyFisik: Number(formStock.qtyFisik),
        qtySap: Number(formStock.qtySap ?? formStock.qtyFisik),
        qtyMrwi: Number(formStock.qtyMrwi ?? 0),
        qtyAlokasi: Number(formStock.qtyAlokasi),
      });
    }

    setIsModalOpen(false);
  };

  const handleDelete = (stock: StockMaterial) => {
    if (confirm(`Yakin ingin menghapus material "${stock.code} - ${stock.name}" dari gudang?`)) {
      deleteStock(stock.code);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header / Action Bar */}
      {embedded ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-slate-500">
            Saldo stok fisik (acuan reservasi WO), saldo SAP, MRWI, alokasi WO aktif, dan sisa bebas gudang.
          </p>
          <div className="flex items-center gap-2">
            {canEditStock && (
              <button
                onClick={handleOpenCreate}
                className="px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 shadow-xs cursor-pointer transition"
              >
                <Plus className="w-3.5 h-3.5" /> Tambah Material
              </button>
            )}
            <button
              onClick={() => showToast('Snapshot stok gudang disinkronisasi dengan master KHS & SAP')}
              className="px-3.5 py-2 border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 rounded-lg text-xs font-semibold flex items-center gap-2 shadow-xs cursor-pointer transition"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Sinkronisasi Stok
            </button>
          </div>
        </div>
      ) : (
        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-bold text-slate-900">Stok Gudang & Master Material PLN</h2>
              <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
                UP3 Banten Selatan
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Kelola Nomor Material resmi (SAP/KHS 2026), pantau ketersediaan fisik gudang, alokasi per WO, dan status persediaan.
            </p>
          </div>

          <div className="flex items-center gap-2.5">
            {canEditStock && (
              <button
                onClick={handleOpenCreate}
                className="px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 shadow-xs cursor-pointer transition"
              >
                <Plus className="w-3.5 h-3.5" /> Tambah Material
              </button>
            )}
            <button
              onClick={() => showToast('Snapshot stok gudang disinkronisasi dengan master KHS & SAP')}
              className="px-3.5 py-2 border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 rounded-lg text-xs font-semibold flex items-center gap-2 shadow-xs cursor-pointer transition"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Sinkronisasi Stok
            </button>
          </div>
        </div>
      )}

      {/* Master Data: Stok Fisik & Saldo SAP */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        {/* Search & Filter Toolbar */}
        <div className="p-3.5 sm:p-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3 bg-slate-50/50">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 flex-1">
            <div className="relative w-full sm:flex-1 sm:max-w-sm">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                placeholder="Cari No Material, nama barang, atau kategori..."
                value={searchTerm}
                onChange={(e) => {
                  setSearchTerm(e.target.value);
                  setStockPage(1);
                }}
                className="w-full pl-9 pr-3 py-2 text-xs border border-slate-200 bg-white rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-500"
              />
            </div>

            <div className="grid grid-cols-2 sm:flex items-center gap-2 w-full sm:w-auto">
              <select
                value={categoryFilter}
                onChange={(e) => {
                  setCategoryFilter(e.target.value);
                  setStockPage(1);
                }}
                className="w-full sm:w-auto py-2 px-2.5 sm:px-3 text-xs border border-slate-200 bg-white rounded-lg text-slate-700 focus:outline-none focus:ring-1 focus:ring-blue-500 font-medium min-w-0"
              >
                <option value="ALL">Semua Kategori ({categories.length})</option>
                {categories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>

              <select
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value);
                  setStockPage(1);
                }}
                className="w-full sm:w-auto py-2 px-2.5 sm:px-3 text-xs border border-slate-200 bg-white rounded-lg text-slate-700 focus:outline-none focus:ring-1 focus:ring-blue-500 font-medium cursor-pointer min-w-0"
              >
                <option value="ALL">Semua Status ({statuses.length})</option>
                {statuses.map((st) => (
                  <option key={st} value={st}>
                    {st} ({stocks.filter((s) => s.status === st).length})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="text-xs text-slate-500 font-medium">
            Total Material: <b className="text-slate-800">{filteredStocks.length}</b> Item
          </div>
        </div>

        {/* MOBILE CARD VIEW (< md) */}
        <div className="md:hidden divide-y divide-slate-100">
          {filteredStocks.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-400">
              Tidak ada data material yang sesuai filter pencarian.
            </div>
          ) : (
            paginatedStocks.map((s) => (
              <div key={s.code} className="p-4 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-bold text-slate-900 text-xs leading-snug">{s.name}</div>
                    <div className="flex items-center gap-1.5 mt-1 text-[10px]">
                      <span className="font-mono font-bold text-slate-600 bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200">{s.code}</span>
                      <span className="px-1.5 py-0.5 rounded font-semibold bg-blue-50 text-blue-700 border border-blue-200">{s.category}</span>
                    </div>
                  </div>
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                    s.status === 'Aman'
                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                      : s.status === 'Menipis'
                      ? 'bg-amber-50 text-amber-700 border border-amber-200'
                      : 'bg-rose-50 text-rose-700 border border-rose-200'
                  }`}>
                    {s.status}
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-1.5 text-center text-[10px] bg-slate-50 p-2 rounded-lg border border-slate-100 font-mono">
                  <div>
                    <span className="text-slate-400 font-sans block">Fisik</span>
                    <b className="text-blue-900">{s.qtyFisik.toLocaleString('id-ID')}</b>
                  </div>
                  <div>
                    <span className="text-slate-400 font-sans block">Alokasi</span>
                    <b className="text-amber-700">{s.qtyAlokasi.toLocaleString('id-ID')}</b>
                  </div>
                  <div>
                    <span className="text-slate-400 font-sans block">Sisa ({s.unit})</span>
                    <b className="text-emerald-700">{s.qtySisa.toLocaleString('id-ID')}</b>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
                  <div className="text-[10px] font-mono text-slate-500">
                    SAP: <b className="text-slate-700">{(s.qtySap || 0).toLocaleString('id-ID')}</b> · MRWI: <b className="text-slate-700">{(s.qtyMrwi || 0).toLocaleString('id-ID')}</b>
                  </div>
                  {canEditStock && (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <EditActionButton size="sm" onClick={() => handleOpenEdit(s)} title="Edit Material Gudang" />
                      <DeleteActionButton size="sm" onClick={() => handleDelete(s)} title="Hapus Material" />
                    </div>
                  )}
                </div>
              </div>
            ))
          )}
        </div>

        {/* DESKTOP TABLE VIEW (md+) */}
        <div className="hidden md:block w-full overflow-x-auto">
          <table className="w-full min-w-[680px] lg:min-w-0 lg:table-fixed text-left text-xs border-collapse">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase font-bold text-[10.5px] tracking-wider">
              <tr>
                <th className="py-3 px-4 w-[35%]">Material &amp; Kategori</th>
                <th className="py-3 px-3 w-[22%] text-right">Stok Fisik &amp; Sisa</th>
                <th className="py-3 px-3 w-[17%] text-right">SAP &amp; MRWI</th>
                <th className="py-3 px-3 w-[12%] text-center">Status</th>
                <th className="py-3 px-4 w-[14%] text-center">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredStocks.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-slate-400">
                    <Package className="w-8 h-8 mx-auto text-slate-300 mb-2" />
                    Tidak ada data material yang sesuai filter pencarian.
                  </td>
                </tr>
              ) : (
                paginatedStocks.map((s) => (
                  <tr key={s.code} className="hover:bg-slate-50/80 transition-colors">
                    {/* 1. Material, Kode & Kategori */}
                    <td className="py-3 px-4 align-middle">
                      <div className="font-bold text-slate-900 leading-snug truncate" title={s.name}>
                        {s.name}
                      </div>
                      <div className="flex items-center gap-1.5 mt-1 text-[10.5px]">
                        <span className="font-mono font-bold text-slate-600 bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200">
                          {s.code}
                        </span>
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-blue-50 text-blue-700 border border-blue-200">
                          {s.category}
                        </span>
                        <span className="text-slate-400">· {s.unit}</span>
                      </div>
                    </td>

                    {/* 2. Stok Fisik, Alokasi & Sisa Bebas */}
                    <td className="py-3 px-3 text-right align-middle font-mono">
                      <div className="text-sm text-blue-900 font-black">
                        {s.qtyFisik.toLocaleString('id-ID')}{' '}
                        <span className="text-[10px] text-slate-400 font-sans font-normal">{s.unit}</span>
                      </div>
                      <div className="text-[10px] text-slate-500 mt-0.5">
                        Alokasi <b className="text-amber-700">{s.qtyAlokasi.toLocaleString('id-ID')}</b> · Sisa{' '}
                        <b className="text-emerald-700">{s.qtySisa.toLocaleString('id-ID')}</b>
                      </div>
                    </td>

                    {/* 3. SAP & MRWI */}
                    <td className="py-3 px-3 text-right align-middle font-mono text-[11px]">
                      <div className="text-slate-700 font-semibold">
                        <span className="text-[10px] font-sans text-slate-400 font-normal">SAP: </span>
                        {(s.qtySap !== undefined ? s.qtySap : s.qtyFisik).toLocaleString('id-ID')}
                      </div>
                      <div className="text-purple-700 font-semibold mt-0.5">
                        <span className="text-[10px] font-sans text-slate-400 font-normal">MRWI: </span>
                        {(s.qtyMrwi || 0).toLocaleString('id-ID')}
                      </div>
                    </td>

                    {/* 4. Status */}
                    <td className="py-3 px-3 text-center align-middle">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          s.status === 'Aman'
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : s.status === 'Menipis'
                            ? 'bg-amber-50 text-amber-700 border border-amber-200'
                            : 'bg-rose-50 text-rose-700 border border-rose-200'
                        }`}
                      >
                        {s.status}
                      </span>
                    </td>

                    {/* 5. Aksi */}
                    <td className="py-3 px-4 text-center align-middle">
                      {canEditStock ? (
                        <div className="inline-flex items-center justify-center gap-1.5">
                          <EditActionButton size="sm" onClick={() => handleOpenEdit(s)} title="Edit Material Gudang" />
                          <DeleteActionButton size="sm" onClick={() => handleDelete(s)} title="Hapus Material" />
                        </div>
                      ) : (
                        <span className="text-[10px] text-slate-400 italic">Read-only</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <Pagination
          currentPage={stockPage}
          totalItems={filteredStocks.length}
          itemsPerPage={stockPageSize}
          onPageChange={setStockPage}
          onItemsPerPageChange={setStockPageSize}
          pageSizeOptions={[5, 10, 25, 50]}
        />
      </div>

      {/* Modal Edit / Tambah Material Gudang */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4 animate-in fade-in duration-150">
          <div className="bg-white rounded-xl shadow-2xl border border-slate-200 max-w-lg w-full overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <div className="flex items-center gap-2">
                <Package className="w-4 h-4 text-blue-600" />
                <h3 className="font-bold text-slate-800 text-sm">
                  {modalMode === 'edit' ? 'Edit Data Material Gudang' : 'Tambah Material Gudang Baru'}
                </h3>
              </div>
              <button
                onClick={() => setIsModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-600 rounded-md transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveStock} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Nomor / Kode Material <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={formStock.code}
                  onChange={(e) => setFormStock({ ...formStock, code: e.target.value })}
                  placeholder="Contoh: 1030097 atau 4120467"
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono font-bold text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500 bg-white"
                />
                <p className="text-[10px] text-blue-600 font-medium mt-1">
                  💡 Perubahan No Material di sini akan otomatis memperbarui No Material pada dokumen Work Order (WO) & RAB.
                </p>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Nama / Deskripsi Material <span className="text-rose-500">*</span>
                </label>
                <textarea
                  rows={2}
                  required
                  value={formStock.name}
                  onChange={(e) => setFormStock({ ...formStock, name: e.target.value })}
                  placeholder="Contoh: TRF DIS;;20kV/400V;3P;50kVA;Dyn5;OD"
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-500 font-semibold uppercase"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Kategori</label>
                  <select
                    value={formStock.category}
                    onChange={(e) => setFormStock({ ...formStock, category: e.target.value })}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-500 font-medium"
                  >
                    <option value="Trafo">Trafo</option>
                    <option value="Kabel">Kabel & Konduktor</option>
                    <option value="Panel">Panel & LVSB</option>
                    <option value="APP">Box APP & CT</option>
                    <option value="Proteksi">Proteksi (FCO/LA)</option>
                    <option value="Isolator">Isolator</option>
                    <option value="Aksesori">Aksesori & Besi</option>
                    <option value="Pembumian">Pembumian</option>
                    <option value="Konektor">Konektor</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Satuan</label>
                  <input
                    type="text"
                    required
                    value={formStock.unit}
                    onChange={(e) => setFormStock({ ...formStock, unit: e.target.value })}
                    placeholder="Contoh: Unit, Meter, Set, Buah"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-slate-50 p-3 rounded-xl border border-slate-200">
                <div className="bg-blue-50/80 p-2.5 rounded-lg border border-blue-200">
                  <label className="block text-[11px] font-black text-blue-900 mb-1">
                    Stok Fisik Gudang <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    required
                    value={formStock.qtyFisik}
                    onChange={(e) => setFormStock({ ...formStock, qtyFisik: parseFloat(e.target.value) || 0 })}
                    className="w-full px-2.5 py-1.5 text-xs border border-blue-300 rounded-md font-mono font-bold focus:outline-none focus:ring-1 focus:ring-blue-500 bg-white"
                  />
                  <span className="block text-[9.5px] text-blue-700 font-bold mt-1">
                    ✓ Acuan Reservasi WO
                  </span>
                </div>

                <div className="p-2.5 rounded-lg border border-slate-200 bg-white">
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    Stok SAP (ERP)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={formStock.qtySap !== undefined ? formStock.qtySap : formStock.qtyFisik}
                    onChange={(e) => setFormStock({ ...formStock, qtySap: parseFloat(e.target.value) || 0 })}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md font-mono font-semibold focus:outline-none focus:ring-1 focus:ring-blue-500 bg-white"
                  />
                  <span className="block text-[9.5px] text-slate-400 mt-1">
                    Saldo SAP PLN
                  </span>
                </div>

                <div className="p-2.5 rounded-lg border border-purple-200 bg-purple-50/40">
                  <label className="block text-[11px] font-bold text-purple-900 mb-1">
                    Stok MRWI
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={formStock.qtyMrwi !== undefined ? formStock.qtyMrwi : 0}
                    onChange={(e) => setFormStock({ ...formStock, qtyMrwi: parseFloat(e.target.value) || 0 })}
                    className="w-full px-2.5 py-1.5 text-xs border border-purple-300 rounded-md font-mono font-semibold focus:outline-none focus:ring-1 focus:ring-purple-500 bg-white"
                  />
                  <span className="block text-[9.5px] text-purple-600 mt-1">
                    Retur Rekondisi
                  </span>
                </div>

                <div className="col-span-1 sm:col-span-3 pt-2 border-t border-slate-200 grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Teralokasi WO</label>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={formStock.qtyAlokasi}
                      onChange={(e) => setFormStock({ ...formStock, qtyAlokasi: parseFloat(e.target.value) || 0 })}
                      className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg font-mono font-semibold text-amber-700 focus:outline-none focus:ring-1 focus:ring-blue-500 bg-white"
                    />
                  </div>

                  <div className="flex flex-col justify-end p-2 bg-emerald-50 border border-emerald-200 rounded-lg">
                    <span className="text-[10px] text-emerald-700 font-medium">Perkiraan Sisa Bebas Fisik:</span>
                    <span className="font-bold font-mono text-emerald-800 text-sm">
                      {Math.max(0, formStock.qtyFisik - formStock.qtyAlokasi).toLocaleString('id-ID')} {formStock.unit}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 border border-slate-300 hover:bg-slate-50 text-slate-700 rounded-lg text-xs font-semibold cursor-pointer transition"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 shadow-xs cursor-pointer transition"
                >
                  <Save className="w-3.5 h-3.5" /> Simpan Perubahan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
