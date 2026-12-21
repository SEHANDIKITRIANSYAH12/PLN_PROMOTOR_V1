'use client';

import React, { useState, useMemo } from 'react';
import { usePromotorStore } from '@/store/usePromotorStore';
import { WarehouseView } from '@/components/WarehouseView';
import { AnalisisKebutuhanMaterialView } from '@/components/AnalisisKebutuhanMaterialView';
import {
  Warehouse,
  Calculator,
  Package,
  CheckCircle2,
  AlertTriangle,
  TrendingDown,
} from 'lucide-react';

interface StokAnalisisViewProps {
  initialTab?: 'stok' | 'analisis';
}

/**
 * Halaman terpadu Stok Gudang & Analisis Kebutuhan Material (SRP + OCP).
 * Masing-masing fitur tetap berada di komponennya sendiri agar kode modular,
 * sementara user mendapat pengalaman berpindah tab yang mulus dalam 1 menu.
 */
export const StokAnalisisView: React.FC<StokAnalisisViewProps> = ({
  initialTab = 'stok',
}) => {
  const { stocks, currentRole } = usePromotorStore();
  const canViewAnalisis = currentRole !== 'Vendor';
  const [activeTab, setActiveTab] = useState<'stok' | 'analisis'>(
    initialTab === 'analisis' && canViewAnalisis ? 'analisis' : 'stok'
  );

  const summary = useMemo(() => {
    const total = stocks.length;
    const aman = stocks.filter((s) => s.status === 'Aman').length;
    const perhatian = stocks.filter((s) => s.status === 'Menipis' || s.status === 'Kritis').length;
    const sisaRendah = stocks.filter((s) => s.qtySisa <= 2).length;
    return { total, aman, perhatian, sisaRendah };
  }, [stocks]);

  const effectiveTab = !canViewAnalisis ? 'stok' : activeTab;

  return (
    <div className="space-y-5">
      {/* KPI Ringkas Terpadu */}
      <div className={`grid grid-cols-1 sm:grid-cols-2 ${canViewAnalisis ? 'lg:grid-cols-4' : 'lg:grid-cols-3'} gap-3.5 print:hidden`}>
        <div className="bg-white p-4 rounded-xl border border-slate-200/90 shadow-2xs flex items-center justify-between">
          <div>
            <div className="text-[11px] font-semibold text-slate-500">Total Jenis Material</div>
            <div className="text-xl font-black text-slate-900 mt-0.5">{summary.total} Item</div>
            <div className="text-[10.5px] text-slate-400 mt-0.5">Katalog gudang UP3</div>
          </div>
          <div className="w-9 h-9 rounded-xl bg-blue-50 border border-blue-100 flex items-center justify-center text-blue-600 shrink-0">
            <Package className="w-4 h-4" />
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200/90 shadow-2xs flex items-center justify-between">
          <div>
            <div className="text-[11px] font-semibold text-slate-500">Stok Status Aman</div>
            <div className="text-xl font-black text-emerald-600 mt-0.5">{summary.aman} Item</div>
            <div className="text-[10.5px] text-slate-400 mt-0.5">Siap untuk alokasi WO</div>
          </div>
          <div className="w-9 h-9 rounded-xl bg-emerald-50 border border-emerald-100 flex items-center justify-center text-emerald-600 shrink-0">
            <CheckCircle2 className="w-4 h-4" />
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-slate-200/90 shadow-2xs flex items-center justify-between">
          <div>
            <div className="text-[11px] font-semibold text-slate-500">Menipis / Kritis</div>
            <div className="text-xl font-black text-amber-600 mt-0.5">{summary.perhatian} Item</div>
            <div className="text-[10.5px] text-slate-400 mt-0.5">Perlu perhatian pengadaan</div>
          </div>
          <div className="w-9 h-9 rounded-xl bg-amber-50 border border-amber-100 flex items-center justify-center text-amber-600 shrink-0">
            <AlertTriangle className="w-4 h-4" />
          </div>
        </div>

        {canViewAnalisis && (
          <button
            type="button"
            onClick={() => setActiveTab('analisis')}
            className={`text-left p-4 rounded-xl border shadow-2xs flex items-center justify-between transition cursor-pointer ${
              effectiveTab === 'analisis'
                ? 'bg-blue-50/70 border-blue-300'
                : 'bg-white border-slate-200/90 hover:border-blue-300 hover:bg-blue-50/30'
            }`}
          >
            <div>
              <div className="text-[11px] font-semibold text-slate-500">Sisa Bebas Rendah (≤2)</div>
              <div className="text-xl font-black text-rose-600 mt-0.5">{summary.sisaRendah} Item</div>
              <div className="text-[10.5px] text-blue-600 font-semibold mt-0.5">Cek neraca kebutuhan →</div>
            </div>
            <div className="w-9 h-9 rounded-xl bg-rose-50 border border-rose-100 flex items-center justify-center text-rose-600 shrink-0">
              <TrendingDown className="w-4 h-4" />
            </div>
          </button>
        )}
      </div>

      {/* Navigasi Tab */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-2 print:hidden">
        <button
          type="button"
          onClick={() => setActiveTab('stok')}
          className={`px-4 py-2 rounded-lg text-xs font-bold transition inline-flex items-center gap-2 cursor-pointer ${
            effectiveTab === 'stok'
              ? 'bg-slate-900 text-white shadow-xs'
              : 'bg-white text-slate-600 hover:bg-slate-50 border border-slate-200'
          }`}
        >
          <Warehouse className="w-3.5 h-3.5" />
          <span>Saldo Stok Gudang</span>
          <span
            className={`px-1.5 py-0.5 rounded text-[10px] font-mono ${
              effectiveTab === 'stok' ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
            }`}
          >
            {summary.total}
          </span>
        </button>

        {canViewAnalisis && (
          <button
            type="button"
            onClick={() => setActiveTab('analisis')}
            className={`px-4 py-2 rounded-lg text-xs font-bold transition inline-flex items-center gap-2 cursor-pointer ${
              effectiveTab === 'analisis'
                ? 'bg-slate-900 text-white shadow-xs'
                : 'bg-white text-slate-600 hover:bg-slate-50 border border-slate-200'
            }`}
          >
            <Calculator className="w-3.5 h-3.5" />
            <span>Analisis Kebutuhan &amp; Defisit</span>
          </button>
        )}
      </div>

      {/* Konten Tab */}
      {effectiveTab === 'stok' ? (
        <WarehouseView embedded />
      ) : (
        <AnalisisKebutuhanMaterialView embedded />
      )}
    </div>
  );
};
