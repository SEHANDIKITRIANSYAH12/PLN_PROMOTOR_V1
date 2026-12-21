'use client';

import React from 'react';
import { usePromotorStore } from '@/store/usePromotorStore';
import { isWoSelesaiOpsiA } from '@/lib/jasaToMaterialMapper';
import { filterWorkOrdersForUser, canAccessPage } from '@/lib/permissions';
import {
  Plus,
  ArrowRight,
  FileText,
  Crosshair,
  Layers,
  Warehouse,
  Clock,
  CheckCircle2,
  PlayCircle,
  AlertTriangle,
} from 'lucide-react';

export const DashboardView: React.FC = () => {
  const { daftungs, surveys, workOrders, stocks, currentUser, setCurrentPage } = usePromotorStore();
  const visibleWorkOrders = filterWorkOrdersForUser(workOrders, currentUser);

  const navigateIfAllowed = (page: Parameters<typeof canAccessPage>[1]) => {
    if (canAccessPage(currentUser?.role, page, currentUser?.modulePermissions)) {
      setCurrentPage(page);
    }
  };

  const totalDaftung = daftungs.length;
  const totalSurvey = surveys.length;
  const totalWorkOrders = visibleWorkOrders.length;
  const ap2tQueueCount = surveys.filter((s) => s.status === 'Masuk Antrean AP2T').length;
  const criticalStockCount = stocks.filter(
    (s) => s.status !== 'Aman' || (s.qtySisa ?? 0) <= 10
  ).length;

  const pendingApprovalCount = visibleWorkOrders.filter(
    (w) => w.approvalStatus === 'PENDING' || w.status === 'Menunggu Persetujuan Asman'
  ).length;
  const inProgressWoCount = visibleWorkOrders.filter(
    (w) => w.approvalStatus === 'APPROVED' && !isWoSelesaiOpsiA(w)
  ).length;
  const doneWoCount = visibleWorkOrders.filter((w) => isWoSelesaiOpsiA(w)).length;

  const geotagPct =
    totalSurvey > 0
      ? Math.round(
          (surveys.filter((s) => (s.poles || []).some((p) => p.lat != null && p.lng != null)).length /
            totalSurvey) *
            100
        )
      : 0;
  const daftungMatchPct =
    totalSurvey > 0
      ? Math.round(
          (surveys.filter(
            (s) =>
              s.paymentStatus === 'Sudah Bayar' ||
              s.status === 'Siap Apply WO' ||
              s.status === 'Terverifikasi'
          ).length /
            totalSurvey) *
            100
        )
      : 0;
  const approvedWoPct =
    totalWorkOrders > 0
      ? Math.round(
          (visibleWorkOrders.filter((w) => w.approvalStatus === 'APPROVED').length / totalWorkOrders) * 100
        )
      : 0;

  const woCategoryStats = [
    {
      key: 'paket1',
      label: 'WO Paket 1',
      sub: 'SKTM, SUTM & Gardu TM',
      accent: 'blue',
      match: (cat: string) => cat.toLowerCase().includes('paket 1'),
    },
    {
      key: 'paket2',
      label: 'WO Paket 2',
      sub: 'SKTR, SUTR & Box APP',
      accent: 'emerald',
      match: (cat: string) => cat.toLowerCase().includes('paket 2'),
    },
    {
      key: 'tb',
      label: 'WO Tiang Beton (TB)',
      sub: 'Pemasangan Tiang TM / TR',
      accent: 'amber',
      match: (cat: string) => cat.toLowerCase().includes('tiang'),
    },
  ].map((cfg) => {
    const list = visibleWorkOrders.filter((w) => cfg.match(w.category || ''));
    const count = list.length;
    const avgProgress =
      count > 0 ? Math.round(list.reduce((acc, w) => acc + (w.progress || 0), 0) / count) : 0;
    const sharePct = totalWorkOrders > 0 ? Math.round((count / totalWorkOrders) * 100) : 0;
    const doneCount = list.filter((w) => isWoSelesaiOpsiA(w)).length;
    return { ...cfg, count, avgProgress, sharePct, doneCount };
  });

  return (
    <div className="space-y-5 max-w-7xl mx-auto">
      {/* Compact Header Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 bg-gradient-to-r from-white via-white to-blue-50/60 p-4 sm:px-5 sm:py-4 rounded-2xl border border-slate-200/90 shadow-xs">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-blue-50 border border-blue-200 text-blue-600 flex items-center justify-center shrink-0 mt-0.5">
            <Layers className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="text-[10.5px] font-bold uppercase tracking-wider text-blue-700">
              Promotor UP3 Banten Selatan
            </div>
            <h1 className="text-lg sm:text-xl lg:text-2xl font-extrabold text-slate-900 tracking-tight leading-snug">
              Dashboard Operasional
            </h1>
            <p className="text-xs text-slate-500 mt-0.5 font-medium leading-relaxed">
              Ringkasan Survey, Daftung, Eksekusi Work Order (Paket 1, Paket 2, TB), dan Stok Gudang.
            </p>
          </div>
        </div>

        {canAccessPage(currentUser?.role, 'survey', currentUser?.modulePermissions) && (
          <button
            onClick={() => navigateIfAllowed('survey')}
            className="w-full sm:w-auto min-h-11 px-4 py-2.5 bg-[#0066cc] hover:bg-blue-600 text-white rounded-xl text-xs font-bold transition shadow-md shadow-blue-500/20 flex items-center justify-center gap-2 shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2"
          >
            <Plus className="w-4 h-4 stroke-[3]" />
            <span>Buat Survey Baru</span>
          </button>
        )}
      </div>

      {/* 4 Operational KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div
          onClick={() => navigateIfAllowed('survey')}
          className="card-modern p-4 bg-white cursor-pointer relative overflow-hidden group"
        >
          <div className="absolute top-0 left-0 right-0 h-1 bg-amber-500 opacity-80" />
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Survey Pelanggan</span>
            <span className="w-8 h-8 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center group-hover:bg-amber-600 group-hover:text-white transition">
              <Crosshair className="w-4 h-4" />
            </span>
          </div>
          <div className="text-3xl font-black text-slate-900 mt-1.5">{totalSurvey}</div>
          <div className="text-[11px] text-amber-600 font-semibold mt-1">Data fisik tiang &amp; RAB</div>
        </div>

        <div
          onClick={() => navigateIfAllowed('daftung')}
          className="card-modern p-4 bg-white cursor-pointer relative overflow-hidden group"
        >
          <div className="absolute top-0 left-0 right-0 h-1 bg-blue-600 opacity-80" />
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Daftung Aktif</span>
            <span className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center group-hover:bg-blue-600 group-hover:text-white transition">
              <Layers className="w-4 h-4" />
            </span>
          </div>
          <div className="text-3xl font-black text-slate-900 mt-1.5">{totalDaftung}</div>
          <div className="text-[11px] text-blue-600 font-semibold mt-1">Pelanggan terdaftar AP2T</div>
        </div>

        <div
          onClick={() => navigateIfAllowed('wo')}
          className="card-modern p-4 bg-white cursor-pointer relative overflow-hidden group"
        >
          <div className="absolute top-0 left-0 right-0 h-1 bg-emerald-600 opacity-80" />
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Total Work Order</span>
            <span className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center group-hover:bg-emerald-600 group-hover:text-white transition">
              <FileText className="w-4 h-4" />
            </span>
          </div>
          <div className="text-3xl font-black text-slate-900 mt-1.5">{totalWorkOrders}</div>
          <div className="text-[11px] text-emerald-600 font-semibold mt-1">Paket 1, Paket 2 &amp; TB</div>
        </div>

        <div
          onClick={() => navigateIfAllowed('stok-gudang')}
          className="card-modern p-4 bg-white cursor-pointer relative overflow-hidden group"
        >
          <div className="absolute top-0 left-0 right-0 h-1 bg-rose-500 opacity-80" />
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Stok Material Kritis</span>
            <span className="w-8 h-8 rounded-lg bg-rose-50 text-rose-600 flex items-center justify-center group-hover:bg-rose-600 group-hover:text-white transition">
              <Warehouse className="w-4 h-4" />
            </span>
          </div>
          <div className="text-3xl font-black text-slate-900 mt-1.5">{criticalStockCount}</div>
          <div className="text-[11px] text-rose-600 font-semibold mt-1">
            {criticalStockCount > 0 ? 'Perlu perhatian gudang' : 'Semua stok aman'}
          </div>
        </div>
      </div>

      {/* Ringkasan WO per Kategori: Paket 1, Paket 2 & Tiang Beton (TB) */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {woCategoryStats.map((st) => {
          const barColor =
            st.accent === 'blue'
              ? 'bg-blue-600'
              : st.accent === 'emerald'
                ? 'bg-emerald-600'
                : 'bg-amber-500';
          const badgeCls =
            st.accent === 'blue'
              ? 'bg-blue-50 text-blue-700 border-blue-200'
              : st.accent === 'emerald'
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : 'bg-amber-50 text-amber-700 border-amber-200';
          return (
            <div
              key={st.key}
              onClick={() => navigateIfAllowed('wo')}
              className="card-modern p-4 bg-white cursor-pointer hover:border-slate-300 transition space-y-2.5"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-xs font-extrabold text-slate-900">{st.label}</div>
                  <div className="text-[11px] text-slate-400">{st.sub}</div>
                </div>
                <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${badgeCls}`}>
                  {st.sharePct}% dari total WO
                </span>
              </div>

              <div className="flex items-baseline justify-between">
                <div className="text-2xl font-black text-slate-900">
                  {st.count} <span className="text-xs font-semibold text-slate-500">WO</span>
                </div>
                <div className="text-right">
                  <span className="text-lg font-black text-slate-800">{st.avgProgress}%</span>
                  <span className="text-[10.5px] text-slate-400 ml-1">progres rata-rata</span>
                </div>
              </div>

              <div className="space-y-1">
                <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${barColor}`}
                    style={{ width: `${Math.min(100, Math.max(0, st.avgProgress))}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-[10.5px] text-slate-500">
                  <span>{st.doneCount} WO selesai (Closeout)</span>
                  <span className="font-semibold text-slate-600">Lihat detail →</span>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Main Grid: Status Siklus + Validitas RAB | Antrean Tindakan Prioritas */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 space-y-5">
          {/* Status Siklus Work Order */}
          <div className="card-modern p-5 bg-white space-y-3">
            <h2 className="text-sm font-extrabold text-slate-900">Status Siklus Work Order</h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div
                onClick={() => navigateIfAllowed('persetujuan-wo')}
                className="p-3.5 rounded-xl bg-amber-50/70 border border-amber-200 cursor-pointer hover:bg-amber-50 transition"
              >
                <div className="flex items-center justify-between text-xs font-bold text-amber-800">
                  <span>Menunggu Approval</span>
                  <Clock className="w-4 h-4 text-amber-600" />
                </div>
                <div className="text-2xl font-black text-slate-900 mt-1">{pendingApprovalCount}</div>
              </div>

              <div
                onClick={() => navigateIfAllowed('verifikasi-pengawas')}
                className="p-3.5 rounded-xl bg-blue-50/70 border border-blue-200 cursor-pointer hover:bg-blue-50 transition"
              >
                <div className="flex items-center justify-between text-xs font-bold text-blue-800">
                  <span>Sedang Dikerjakan</span>
                  <PlayCircle className="w-4 h-4 text-blue-600" />
                </div>
                <div className="text-2xl font-black text-slate-900 mt-1">{inProgressWoCount}</div>
              </div>

              <div
                onClick={() => navigateIfAllowed('wo')}
                className="p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200 cursor-pointer hover:bg-emerald-50 transition"
              >
                <div className="flex items-center justify-between text-xs font-bold text-emerald-800">
                  <span>Selesai (Closeout)</span>
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                </div>
                <div className="text-2xl font-black text-slate-900 mt-1">{doneWoCount}</div>
              </div>
            </div>
          </div>

          {/* Ringkasan Parameter Teknis RAB */}
          <div className="card-modern p-5 bg-white space-y-4">
            <div>
              <h2 className="text-sm font-extrabold text-slate-900">Validitas Parameter Survey &amp; RAB</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Hanya material dan jasa yang diinput di survey yang dibawa ke dokumen RAB.
              </p>
            </div>

            <div className="space-y-3.5">
              {[
                { label: 'Tiang & Penarikan Kabel Terpetakan Geotag', pct: geotagPct, cls: 'from-blue-600 to-sky-400', txt: 'text-blue-600' },
                { label: 'Work Order Disetujui Asman Konstruksi', pct: approvedWoPct, cls: 'from-indigo-600 to-blue-500', txt: 'text-indigo-600' },
                { label: 'Pencocokan Antrean Daftung AP2T', pct: daftungMatchPct, cls: 'from-emerald-600 to-teal-400', txt: 'text-emerald-600' },
              ].map((m) => (
                <div key={m.label}>
                  <div className="flex justify-between items-center text-xs font-bold mb-1">
                    <span className="text-slate-800">{m.label}</span>
                    <span className={`${m.txt} font-mono font-black`}>{m.pct}%</span>
                  </div>
                  <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden border border-slate-200/60">
                    <div
                      className={`h-full rounded-full bg-gradient-to-r ${m.cls} transition-all duration-500`}
                      style={{ width: `${m.pct}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Right Side (1 Col): Antrean Tindakan Prioritas */}
        <div className="card-modern p-5 bg-white flex flex-col justify-between space-y-4">
          <div>
            <div className="flex items-center justify-between mb-3">
              <div>
                <h2 className="text-sm font-extrabold text-slate-900">Antrean Tindakan</h2>
                <p className="text-xs text-slate-400 mt-0.5">Item operasional yang perlu tindak lanjut.</p>
              </div>
              <span className="px-2 py-0.5 text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200 rounded-full">
                Prioritas
              </span>
            </div>

            <div className="space-y-2.5">
              {canAccessPage(currentUser?.role, 'pradaftung', currentUser?.modulePermissions) && <button
                onClick={() => navigateIfAllowed('pradaftung')}
                className="w-full min-h-14 text-left p-3 bg-amber-50/70 hover:bg-amber-50 border border-amber-200/80 rounded-xl flex items-center justify-between gap-2 cursor-pointer transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
                type="button"
              >
                <div className="flex items-center gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                  <div>
                    <div className="text-xs font-bold text-slate-900">{ap2tQueueCount} Survey Menunggu AP2T</div>
                    <div className="text-[11px] text-slate-500">Verifikasi IDPEL &amp; pembayaran</div>
                  </div>
                </div>
                <ArrowRight className="w-4 h-4 text-amber-700 shrink-0" />
              </button>}

              {canAccessPage(currentUser?.role, 'persetujuan-wo', currentUser?.modulePermissions) && <button
                onClick={() => navigateIfAllowed('persetujuan-wo')}
                className="w-full min-h-14 text-left p-3 bg-blue-50/70 hover:bg-blue-50 border border-blue-200/80 rounded-xl flex items-center justify-between gap-2 cursor-pointer transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                type="button"
              >
                <div className="flex items-center gap-2.5">
                  <Clock className="w-4 h-4 text-blue-600 shrink-0" />
                  <div>
                    <div className="text-xs font-bold text-slate-900">{pendingApprovalCount} WO Menunggu Approval</div>
                    <div className="text-[11px] text-slate-500">Persetujuan Asman Konstruksi</div>
                  </div>
                </div>
                <ArrowRight className="w-4 h-4 text-blue-700 shrink-0" />
              </button>}

              {canAccessPage(currentUser?.role, 'stok-gudang', currentUser?.modulePermissions) && <button
                onClick={() => navigateIfAllowed('stok-gudang')}
                className="w-full min-h-14 text-left p-3 bg-rose-50/70 hover:bg-rose-50 border border-rose-200/80 rounded-xl flex items-center justify-between gap-2 cursor-pointer transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
                type="button"
              >
                <div className="flex items-center gap-2.5">
                  <Warehouse className="w-4 h-4 text-rose-600 shrink-0" />
                  <div>
                    <div className="text-xs font-bold text-slate-900">{criticalStockCount} Material Stok Kritis</div>
                    <div className="text-[11px] text-slate-500">Cek ketersediaan gudang</div>
                  </div>
                </div>
                <ArrowRight className="w-4 h-4 text-rose-700 shrink-0" />
              </button>}
              {!canAccessPage(currentUser?.role, 'pradaftung', currentUser?.modulePermissions) && !canAccessPage(currentUser?.role, 'persetujuan-wo', currentUser?.modulePermissions) && !canAccessPage(currentUser?.role, 'stok-gudang', currentUser?.modulePermissions) && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600">
                  <div className="font-bold text-slate-800">Antrean umum tidak ditampilkan di sini</div>
                  <p className="mt-1 leading-relaxed">Buka menu kerja yang tersedia untuk melihat tugas sesuai penugasan Anda.</p>
                </div>
              )}
            </div>
          </div>

          {canAccessPage(currentUser?.role, 'daftung', currentUser?.modulePermissions) && <button
            onClick={() => navigateIfAllowed('daftung')}
            className="w-full min-h-11 py-2.5 px-4 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition flex items-center justify-center gap-2 shadow-sm cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2"
          >
            <span>Kelola Daftung &amp; Terbitkan WO</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>}
        </div>
      </div>
    </div>
  );
};
