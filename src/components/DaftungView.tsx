'use client';

import React, { useState } from 'react';
import { usePromotorStore } from '@/store/usePromotorStore';
import {
  CheckCircle2,
  ArrowRight,
  Search,
  Clock,
  FileText,
  ChevronRight,
  Trash2,
  X,
  Package,
  Wrench,
  AlertTriangle,
  Info,
  Lock,
  Building2,
  UserCheck
} from 'lucide-react';
import { DaftungRecord, SurveyRecord, WorkOrderRecord } from '@/types';
import { Pagination } from '@/components/Pagination';
import { RabDocumentModal } from '@/components/RabDocumentModal';
import { formatDaya } from '@/data/surveyRabCalculator';
import { isWoSelesaiOpsiA } from '@/lib/jasaToMaterialMapper';

const parseSupervisor = (s?: string) => {
  if (!s || s === '—') return { name: '—', role: '' };
  const parts = s.split('(');
  const name = parts[0].trim();
  const role = parts.length > 1 ? parts[1].replace(')', '').trim() : '';
  return { name, role };
};

interface WoStageInfo {
  label: string;
  shortHint: string;
  badgeCls: string;
  dotCls: string;
  barCls: string;
  nextActionLabel: string;
  nextActionPage: string;
  isDone: boolean;
}

const getWoOperationalStage = (w: WorkOrderRecord): WoStageInfo => {
  const matPct = Math.round((w.progressMaterial || 0) * 100) / 100;
  const jasaPct = Math.round((w.progressJasa || 0) * 100) / 100;
  const totalPct = Math.round((w.progress || 0) * 100) / 100;
  const mats = w.materials || [];
  const hasAnyTaken = mats.some((m) => (m.qtyTaken || 0) > 0);
  const hasPendingSj =
    w.status === 'Verifikasi SJ' ||
    w.sjVerificationStatus === 'BELUM_DIPERIKSA' ||
    (w.suratJalanList || []).some((sj) => sj.status === 'BELUM_DIPERIKSA');
  const hasReservation = Boolean(
    w.reservationNumber ||
    w.reservationNumberNonStock ||
    (w.reservationStatus && w.reservationStatus !== 'Belum Reservasi')
  );

  if (w.isHold || w.reservationStatus === 'Hold') {
    return {
      label: 'Ditahan (HOLD)',
      shortHint: w.holdReason || 'Reservasi material ditahan pengawas',
      badgeCls: 'bg-rose-50 text-rose-800 border-rose-300',
      dotCls: 'bg-rose-500',
      barCls: 'bg-rose-500',
      nextActionLabel: 'Cek Reservasi Material',
      nextActionPage: 'reservasi-material',
      isDone: false,
    };
  }
  if (w.returStatus === 'RETUR_DITOLAK') {
    return {
      label: 'Revisi Retur TUG-10',
      shortHint: 'Slip retur ditolak Gudang — perlu revisi vendor',
      badgeCls: 'bg-rose-50 text-rose-800 border-rose-300',
      dotCls: 'bg-rose-500',
      barCls: 'bg-rose-500',
      nextActionLabel: 'Buka Menu Vendor',
      nextActionPage: 'vendor-ambil',
      isDone: false,
    };
  }
  if (w.returStatus === 'MENUNGGU_VERIFIKASI_GUDANG') {
    return {
      label: 'Verifikasi Retur Gudang',
      shortHint: 'Menunggu persetujuan TUG-10 Admin Gudang',
      badgeCls: 'bg-orange-50 text-orange-800 border-orange-300',
      dotCls: 'bg-orange-500',
      barCls: 'bg-orange-500',
      nextActionLabel: 'Buka Mutasi Gudang',
      nextActionPage: 'mutasi-material',
      isDone: false,
    };
  }
  if (
    w.returStatus === 'MENUNGGU_VERIFIKASI_PENGAWAS' ||
    (w.vendorRealizationSubmitted && !w.pengawasRealizationVerified)
  ) {
    return {
      label: 'Verif TUG-10 Pengawas',
      shortHint: 'Menunggu pengesahan realisasi & TUG-10 Pengawas',
      badgeCls: 'bg-purple-50 text-purple-800 border-purple-300',
      dotCls: 'bg-purple-500',
      barCls: 'bg-purple-500',
      nextActionLabel: 'Buka Verifikasi Pengawas',
      nextActionPage: 'verifikasi-pengawas',
      isDone: false,
    };
  }
  if (w.status === 'Closeout' || w.progressJasaLocked) {
    const hasTakenMats = (w.materials || []).some((m) => !m.isHold && (m.qtyTaken || 0) > 0);
    if (hasTakenMats && !w.vendorRealizationSubmitted) {
      return {
        label: 'Closeout • Menunggu TUG-10',
        shortHint: 'Progres jasa dikunci — menunggu Vendor lapor TUG-10',
        badgeCls: 'bg-amber-50 text-amber-900 border-amber-300',
        dotCls: 'bg-amber-500',
        barCls: 'bg-amber-500',
        nextActionLabel: 'Input TUG-10 Vendor',
        nextActionPage: 'vendor-ambil',
        isDone: false,
      };
    }
    if (isWoSelesaiOpsiA(w)) {
      return {
        label: 'Selesai (Closeout)',
        shortHint: 'Closeout & TUG-10 tuntas — siap Sweeping & Nyala',
        badgeCls: 'bg-emerald-50 text-emerald-800 border-emerald-300',
        dotCls: 'bg-emerald-500',
        barCls: 'bg-emerald-500',
        nextActionLabel: 'Lihat Sweeping Material',
        nextActionPage: 'sweeping-material',
        isDone: true,
      };
    }
  }
  const hasVerifiedJasa =
    w.progressStatus === 'DISETUJUI' || Boolean(w.progressVerifiedAt) || (w.jasaItems || []).length === 0;
  if ((!hasAnyTaken || w.sjVerificationStatus === 'SESUAI') && hasVerifiedJasa && totalPct >= 100) {
    return {
      label: 'Menunggu Closeout',
      shortHint: 'Material & jasa terverifikasi — menunggu Kunci & Closeout Pengawas',
      badgeCls: 'bg-blue-50 text-blue-800 border-blue-300',
      dotCls: 'bg-blue-500',
      barCls: 'bg-blue-500',
      nextActionLabel: 'Buka Verifikasi & Closeout',
      nextActionPage: 'verifikasi-pengawas',
      isDone: false,
    };
  }
  if (w.progressStatus === 'MENUNGGU_VERIFIKASI_PROGRESS') {
    return {
      label: 'Verifikasi Progres',
      shortHint: 'Vendor mengirim laporan progres jasa',
      badgeCls: 'bg-purple-50 text-purple-800 border-purple-300',
      dotCls: 'bg-purple-500',
      barCls: 'bg-purple-500',
      nextActionLabel: 'Verifikasi Progres Pengawas',
      nextActionPage: 'verifikasi-pengawas',
      isDone: false,
    };
  }
  if (hasPendingSj) {
    return {
      label: 'Verifikasi SJ',
      shortHint: 'Menunggu pengawas cek fisik Surat Jalan',
      badgeCls: 'bg-indigo-50 text-indigo-800 border-indigo-300',
      dotCls: 'bg-indigo-500',
      barCls: 'bg-indigo-500',
      nextActionLabel: 'Verifikasi Surat Jalan',
      nextActionPage: 'verifikasi-pengawas',
      isDone: false,
    };
  }
  if (!hasReservation) {
    return {
      label: 'Belum Reservasi',
      shortHint: 'Menunggu pengawas membuat reservasi gudang',
      badgeCls: 'bg-slate-100 text-slate-700 border-slate-300',
      dotCls: 'bg-slate-400',
      barCls: 'bg-slate-400',
      nextActionLabel: 'Buat Reservasi Material',
      nextActionPage: 'reservasi-material',
      isDone: false,
    };
  }
  if (!hasAnyTaken && matPct === 0 && jasaPct === 0) {
    return {
      label: 'Siap Ambil Vendor',
      shortHint: 'Reservasi terbit, menunggu vendor ambil material',
      badgeCls: 'bg-sky-50 text-sky-800 border-sky-300',
      dotCls: 'bg-sky-500',
      barCls: 'bg-sky-500',
      nextActionLabel: 'Buka Pengambilan Vendor',
      nextActionPage: 'vendor-ambil',
      isDone: false,
    };
  }
  return {
    label: 'Konstruksi Lapangan',
    shortHint:
      w.reservationStatus === 'Siap Ambil Sebagian'
        ? 'Pengambilan bertahap & pengerjaan fisik berjalan'
        : 'Pekerjaan konstruksi fisik sedang berjalan',
    badgeCls: 'bg-amber-50 text-amber-800 border-amber-300',
    dotCls: 'bg-amber-500',
    barCls: 'bg-blue-600',
    nextActionLabel: 'Buka Verifikasi & Progres',
    nextActionPage: 'verifikasi-pengawas',
    isDone: false,
  };
};

export const DaftungView: React.FC = () => {
  const { 
    daftungs, 
    surveys, 
    workOrders,
    setCurrentPage,
    deleteDaftung,
  } = usePromotorStore();

  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'KONSTRUKSI' | 'SELESAI'>('ALL');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // Modal Dokumen WO / RAB
  const [selectedDocModal, setSelectedDocModal] = useState<{
    survey: SurveyRecord | null;
    wo?: WorkOrderRecord;
    paket: 'paket1' | 'paket2';
    mode: 'rab' | 'wo';
  } | null>(null);

  // Modal Detail Timeline & Progres WO
  const [progressDetailModal, setProgressDetailModal] = useState<{
    daftung: DaftungRecord;
    woId: string;
  } | null>(null);

  // Filter pelanggan yang ada di Daftung:
  // ATURAN RESMI PLN: Yang masuk ke Daftung HANYA pelanggan yang Work Order-nya SUDAH DISETUJUI ASMAN (APPROVED)
  const filteredDaftungs = daftungs.filter((d) => {
    // 1. Validasi WO: Harus memiliki WO dengan status persetujuan Asman 'APPROVED'
    const relWos = workOrders.filter((w) => w.daftungId === d.id || (!!d.surveyId && (w.daftungId === d.surveyId || w.surveyId === d.surveyId)));
    const hasApprovedWo = relWos.length > 0 && relWos.some((w) => w.approvalStatus === 'APPROVED');
    if (!hasApprovedWo) return false;

    const q = searchTerm.toLowerCase();
    const matchesSearch =
      d.customerName.toLowerCase().includes(q) ||
      (d.surveyId || '').toLowerCase().includes(q) ||
      d.id.toLowerCase().includes(q);
    
    if (!matchesSearch) return false;

    const allCompleted = relWos.every((w) => isWoSelesaiOpsiA(w));

    if (statusFilter === 'SELESAI') return allCompleted;
    if (statusFilter === 'KONSTRUKSI') return !allCompleted;

    return true;
  });

  const paginatedDaftungs = filteredDaftungs.slice((page - 1) * pageSize, page * pageSize);

  // Helper mendapatkan WO terkait pelanggan ini
  const getCustomerWorkOrders = (d: DaftungRecord): WorkOrderRecord[] => {
    return workOrders.filter((w) => w.daftungId === d.id || (!!d.surveyId && (w.daftungId === d.surveyId || w.surveyId === d.surveyId)));
  };

  // Helper survey terkait (prioritas exact ID, fallback nama hanya jika surveyId kosong)
  const getMatchedSurvey = (d: DaftungRecord) => {
    if (d.surveyId) {
      return surveys.find((s) => s.id === d.surveyId);
    }
    const norm = d.customerName.trim().toLowerCase();
    return surveys.find((s) => s.customerName.trim().toLowerCase() === norm);
  };

  // Stat Counter: Hanya menghitung pelanggan yang WO-nya sudah disetujui Asman
  const approvedDaftungs = daftungs.filter((d) => {
    const relWos = workOrders.filter((w) => w.daftungId === d.id || (!!d.surveyId && (w.daftungId === d.surveyId || w.surveyId === d.surveyId)));
    return relWos.length > 0 && relWos.some((w) => w.approvalStatus === 'APPROVED');
  });
  const totalDaftung = approvedDaftungs.length;
  const countSelesai = approvedDaftungs.filter((d) => {
    const wos = getCustomerWorkOrders(d);
    return wos.length > 0 && wos.every((w) => isWoSelesaiOpsiA(w));
  }).length;
  const countKonstruksi = totalDaftung - countSelesai;

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-5 rounded-xl border border-slate-200 shadow-xs">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="text-[10px] font-black uppercase tracking-wider text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-300">
              Tahap 4: Pelaksanaan Konstruksi
            </span>
            <span className="text-xs text-slate-400 font-medium">
              Survey ➔ Potensi Daftung ➔ Work Order (Disetujui Asman) ➔ <b className="text-emerald-700">Daftar Tunggu (Daftung)</b>
            </span>
          </div>
          <h2 className="text-base font-bold text-slate-900">Daftar Tunggu Konstruksi (Daftung Resmi)</h2>
          <p className="text-xs text-slate-500">
            Daftar resmi seluruh pelanggan yang <b>Work Order (WO)-nya telah disetujui Asman Konstruksi</b> dan sedang dalam antrean eksekusi fisik lapangan hingga penyalaan.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setCurrentPage('pradaftung')}
            className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
          >
            ← Potensi Daftung
          </button>
          <button
            onClick={() => setCurrentPage('wo')}
            className="px-3.5 py-2 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
          >
            Work Order (WO)
          </button>
          <button
            onClick={() => setCurrentPage('verifikasi-pengawas')}
            className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-lg text-xs font-bold transition shadow-xs flex items-center gap-1.5 cursor-pointer"
          >
            <span>Verifikasi Pengawas</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-2xs flex items-center justify-between">
          <div>
            <span className="text-slate-500 text-xs font-bold">Total Pelanggan di Daftung</span>
            <div className="text-xl font-black text-slate-900 mt-1">{totalDaftung}</div>
            <span className="text-[11px] text-slate-400 mt-0.5 block">WO Resmi Disetujui Asman</span>
          </div>
          <div className="p-2.5 bg-blue-50 text-blue-600 rounded-xl border border-blue-200">
            <FileText className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-amber-200 shadow-2xs flex items-center justify-between">
          <div>
            <span className="text-amber-700 text-xs font-bold">Antrean & On Progress</span>
            <div className="text-xl font-black text-amber-900 mt-1">{countKonstruksi}</div>
            <span className="text-[11px] text-amber-600 mt-0.5 block">Penarikan Material & Jasa</span>
          </div>
          <div className="p-2.5 bg-amber-50 text-amber-600 rounded-xl border border-amber-200">
            <Clock className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-emerald-200 shadow-2xs flex items-center justify-between">
          <div>
            <span className="text-emerald-700 text-xs font-bold">Konstruksi Selesai (Siap Nyala)</span>
            <div className="text-xl font-black text-emerald-900 mt-1">{countSelesai}</div>
            <span className="text-[11px] text-emerald-600 mt-0.5 block">Progres Fisik 100%</span>
          </div>
          <div className="p-2.5 bg-emerald-50 text-emerald-600 rounded-xl border border-emerald-200">
            <CheckCircle2 className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Tabel Daftung */}
      <div className="bg-white rounded-2xl border-2 border-slate-300 shadow-xs overflow-hidden">
        {/* Toolbar Pencarian & Filter */}
        <div className="p-4 border-b-2 border-slate-300 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              placeholder="Cari No. Daftung, ID Survey, atau nama pelanggan..."
              value={searchTerm}
              onChange={(e) => {
                setSearchTerm(e.target.value);
                setPage(1);
              }}
              className="w-full pl-9 pr-4 py-2 border border-slate-200 rounded-lg text-xs bg-slate-50/50 focus:outline-none focus:ring-2 focus:ring-blue-500/20 promotor-table-control"
            />
          </div>

          <div className="flex items-center gap-2">
            <span className="text-slate-500 font-semibold text-xs">Filter Status:</span>
            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as typeof statusFilter);
                setPage(1);
              }}
              className="p-2 border border-slate-200 rounded-lg text-xs font-semibold bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500/20 cursor-pointer promotor-table-control"
            >
              <option value="ALL">Semua Pelanggan Daftung ({totalDaftung})</option>
              <option value="KONSTRUKSI">⚡ On Progress Konstruksi ({countKonstruksi})</option>
              <option value="SELESAI">✓ Selesai / Siap Nyala ({countSelesai})</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="bg-slate-100 border-b-2 border-slate-400 text-slate-800 uppercase font-bold text-[10.5px] tracking-wider">
              <tr className="divide-x-2 divide-slate-300">
                <th className="py-2.5 px-2.5">PELANGGAN &amp; DAFTUNG</th>
                <th className="py-2.5 px-2.5">ALAMAT &amp; LOKASI</th>
                <th className="py-2.5 px-2 text-center">DAYA &amp; TARIF</th>
                <th className="py-2.5 px-2.5">PAKET WO TERBIT</th>
                <th className="py-2.5 px-2.5">VENDOR PELAKSANA</th>
                <th className="py-2.5 px-2.5">PENGAWAS LAPANGAN</th>
                <th className="py-2.5 px-2.5 text-center">STATUS &amp; PROGRES</th>
                <th className="py-2.5 px-2 text-center">AKSI</th>
              </tr>
            </thead>
            <tbody className="divide-y-2 divide-slate-400 border-b-2 border-slate-300">
              {filteredDaftungs.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-slate-400">
                    Belum ada pelanggan di Daftar Tunggu (Daftung) yang sesuai dengan filter.
                  </td>
                </tr>
              ) : (
                paginatedDaftungs.map((d) => {
                  const relWos = getCustomerWorkOrders(d);
                  const matchedSurvey = getMatchedSurvey(d);

                  return (
                    <tr key={d.id} className="hover:bg-blue-50/20 transition-colors divide-x-2 divide-slate-300">
                      {/* 1. PELANGGAN & DAFTUNG */}
                      <td className="py-3 px-2.5 align-middle">
                        <div className="font-bold text-slate-900 text-xs leading-snug break-words">
                          {d.customerName}
                        </div>
                        <div className="flex flex-wrap items-center gap-1 mt-1">
                          <span className="font-bold font-mono text-[10px] text-slate-800 bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200">
                            {d.id}
                          </span>
                          <span className="text-[9.5px] text-slate-400 font-medium">
                            {d.source || 'REKSIS'}
                          </span>
                        </div>
                        {d.surveyId && (
                          <div className="text-[10px] font-mono text-slate-500 mt-0.5">
                            {d.surveyId}
                          </div>
                        )}
                      </td>

                      {/* 2. ALAMAT & LOKASI */}
                      <td className="py-3 px-2.5 align-middle">
                        <div className="text-slate-800 text-[11px] line-clamp-2 leading-relaxed">
                          {d.location || matchedSurvey?.location || matchedSurvey?.address || 'Wilayah Kerja UP3 Banten Selatan'}
                        </div>
                        <div className="text-[10px] text-slate-500 font-semibold mt-0.5">
                          {d.ulp || matchedSurvey?.ulp || 'UP3 Banten Selatan'}
                        </div>
                      </td>

                      {/* 3. DAYA & TARIF */}
                      <td className="py-3 px-2 align-middle text-center">
                        <span className="inline-block bg-blue-50 text-blue-800 px-1.5 py-0.5 rounded font-extrabold text-[11px] border border-blue-200">
                          {d.daya || matchedSurvey?.dayaBaru || matchedSurvey?.daya ? `${formatDaya(d.daya || matchedSurvey?.dayaBaru || matchedSurvey?.daya)} VA` : '—'}
                        </span>
                        <div className="text-[10px] text-slate-500 font-bold mt-0.5">
                          Tarif {d.tarif || matchedSurvey?.tarifBaru || matchedSurvey?.tarif || '-'}
                        </div>
                      </td>

                      {/* 5. PAKET WO TERBIT */}
                      <td className="p-0 align-top">
                        {relWos.length > 0 ? (
                          <div className="divide-y divide-slate-300">
                            {relWos.map((w) => (
                              <div
                                key={w.id}
                                onClick={() => {
                                  setSelectedDocModal({
                                    survey: matchedSurvey ?? null,
                                    wo: w,
                                    paket: w.category === 'WO Paket 1' ? 'paket1' : 'paket2',
                                    mode: 'wo',
                                  });
                                }}
                                className="h-[68px] px-3 flex items-center justify-between gap-1.5 hover:bg-blue-50/80 cursor-pointer transition"
                                title={`Klik untuk melihat dokumen resmi ${w.id}`}
                              >
                                <span className={`px-1.5 py-0.5 rounded text-[9px] font-black shrink-0 ${
                                  w.category === 'WO Paket 1'
                                    ? 'bg-amber-100 text-amber-900 border border-amber-300'
                                    : w.category === 'WO Paket 2'
                                    ? 'bg-blue-100 text-blue-900 border border-blue-300'
                                    : 'bg-emerald-100 text-emerald-900 border border-emerald-300'
                                }`}>
                                  {w.category === 'WO Paket 1' ? 'P1' : w.category === 'WO Paket 2' ? 'P2' : 'TB'}
                                </span>
                                <span className="font-mono font-bold text-slate-800 text-[10.5px] truncate hover:text-blue-600 underline decoration-dotted" title={w.id}>
                                  {w.id}
                                </span>
                                <span className="text-[10px] font-bold text-slate-600 bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200 shrink-0">
                                  {w.progress || 0}%
                                </span>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <div className="p-3 text-slate-400 text-[11px] italic">WO sedang diproses</div>
                        )}
                      </td>

                      {/* 6. VENDOR PELAKSANA */}
                      <td className="p-0 align-top text-xs">
                        {relWos.length > 0 ? (
                          <div className="divide-y divide-slate-300">
                            {relWos.map((w, idx) => (
                              <div key={idx} className="h-[68px] px-3 flex items-center">
                                <span className="font-bold text-slate-800 text-xs leading-snug">
                                  {w.vendor}
                                </span>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <div className="p-3 text-slate-400">—</div>
                        )}
                      </td>

                      {/* 7. PENGAWAS LAPANGAN (Rapi, Terstruktur P1 & P2) */}
                      <td className="p-0 align-top text-xs">
                        {relWos.length > 0 ? (
                          <div className="divide-y divide-slate-300">
                            {relWos.map((w, idx) => {
                              const s1 = parseSupervisor(w.supervisor1 || w.supervisor);
                              const s2 = parseSupervisor(w.supervisor2);

                              return (
                                <div key={idx} className="h-[68px] px-3.5 flex flex-col justify-center gap-1.5 leading-tight">
                                  {/* Pengawas 1 */}
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <span className="text-[8.5px] font-black px-1.5 py-0.5 rounded bg-blue-100 text-blue-800 border border-blue-200 shrink-0">
                                      P1
                                    </span>
                                    <div className="min-w-0 flex items-baseline gap-1 truncate">
                                      <span className="font-bold text-slate-800 text-[11px] truncate" title={w.supervisor1 || w.supervisor}>
                                        {s1.name}
                                      </span>
                                      {s1.role && (
                                        <span className="text-[9.5px] text-slate-500 font-medium truncate shrink-0">
                                          ({s1.role})
                                        </span>
                                      )}
                                    </div>
                                  </div>

                                  {/* Pengawas 2 */}
                                  {w.supervisor2 && (
                                    <div className="flex items-center gap-1.5 min-w-0">
                                      <span className="text-[8.5px] font-black px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200 shrink-0">
                                        P2
                                      </span>
                                      <div className="min-w-0 flex items-baseline gap-1 truncate">
                                        <span className="font-semibold text-slate-700 text-[10.5px] truncate" title={w.supervisor2}>
                                          {s2.name}
                                        </span>
                                        {s2.role && (
                                          <span className="text-[9.5px] text-slate-500 font-normal truncate shrink-0">
                                            ({s2.role})
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        ) : (
                          <div className="p-3 text-slate-400">—</div>
                        )}
                      </td>

                      {/* 6. STATUS & PROGRES (Sejajar per-WO + Klik untuk Detail Timeline) */}
                      <td className="p-0 align-top">
                        {relWos.length > 0 ? (
                          <div className="divide-y divide-slate-300">
                            {relWos.map((w) => {
                              const stage = getWoOperationalStage(w);
                              const matPct = Math.round((w.progressMaterial || 0) * 100) / 100;
                              const jasaPct = Math.round((w.progressJasa || 0) * 100) / 100;
                              const totalPct = Math.round((w.progress || 0) * 100) / 100;

                              return (
                                <button
                                  key={w.id}
                                  type="button"
                                  onClick={() => setProgressDetailModal({ daftung: d, woId: w.id })}
                                  title={`${stage.label} — ${stage.shortHint}. Klik untuk melihat detail timeline progres.`}
                                  className="w-full h-[68px] px-3 flex flex-col justify-center gap-1.5 text-left hover:bg-blue-50/60 transition cursor-pointer group"
                                >
                                  <div className="flex items-center justify-between gap-1.5">
                                    <span
                                      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-bold border truncate ${stage.badgeCls}`}
                                    >
                                      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${stage.dotCls}`} />
                                      <span className="truncate">{stage.label}</span>
                                    </span>
                                    <span className="text-[10px] font-mono font-extrabold text-slate-700 shrink-0">
                                      {totalPct}%
                                    </span>
                                  </div>

                                  <div className="w-full bg-slate-200/80 h-1.5 rounded-full overflow-hidden">
                                    <div
                                      className={`h-full rounded-full transition-all ${stage.barCls}`}
                                      style={{ width: `${Math.min(100, Math.max(0, totalPct))}%` }}
                                    />
                                  </div>

                                  <div className="flex items-center justify-between text-[10px] text-slate-500">
                                    <span className="font-mono">
                                      Mat <b className="text-slate-700">{matPct}%</b> · Jasa <b className="text-slate-700">{jasaPct}%</b>
                                    </span>
                                    <span className="text-blue-600 font-semibold opacity-70 group-hover:opacity-100 flex items-center gap-0.5 transition">
                                      <span>Detail</span>
                                      <ChevronRight className="w-3 h-3" />
                                    </span>
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        ) : (
                          <div className="p-3 text-center text-slate-400">—</div>
                        )}
                      </td>

                      {/* 7. AKSI */}
                      <td className="py-3.5 px-3 text-center align-middle whitespace-nowrap">
                        <div className="flex items-center justify-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setCurrentPage('verifikasi-pengawas')}
                            className="px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-lg text-xs font-bold transition flex items-center gap-1 cursor-pointer shadow-2xs"
                            title="Buka Verifikasi & Progres Lapangan"
                          >
                            <span>Verifikasi</span>
                            <ChevronRight className="w-3.5 h-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              if (window.confirm(`⚠️ PERINGATAN HAPUS:\nApakah Anda yakin ingin menghapus data Daftung untuk pelanggan:\n"${d.customerName}" (${d.id})?\n\nData yang dihapus tidak dapat dipulihkan.`)) {
                                deleteDaftung(d.id);
                              }
                            }}
                            className="p-1.5 text-rose-600 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-lg text-xs font-bold transition cursor-pointer shadow-2xs"
                            title="Hapus Data Daftung"
                          >
                            <Trash2 className="w-3.5 h-3.5 text-rose-600" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <Pagination
          currentPage={page}
          totalItems={filteredDaftungs.length}
          itemsPerPage={pageSize}
          onPageChange={setPage}
          onItemsPerPageChange={setPageSize}
          pageSizeOptions={[5, 10, 25, 50]}
        />
      </div>

      {/* MODAL DOKUMEN WO / RAB */}
      {selectedDocModal && (
        <RabDocumentModal
          isOpen={!!selectedDocModal}
          survey={selectedDocModal.survey}
          woData={selectedDocModal.wo}
          initialPaket={selectedDocModal.paket}
          mode={selectedDocModal.mode}
          onClose={() => setSelectedDocModal(null)}
        />
      )}

      {/* MODAL DETAIL STATUS & TIMELINE PROGRES WO */}
      {progressDetailModal && (() => {
        const df = progressDetailModal.daftung;
        const siblingWos = getCustomerWorkOrders(df);
        const activeWo = siblingWos.find((w) => w.id === progressDetailModal.woId) || siblingWos[0];
        if (!activeWo) return null;

        const stage = getWoOperationalStage(activeWo);
        const mats = activeWo.materials || [];
        const jasas = activeWo.jasaItems || [];
        const matPct = Math.round((activeWo.progressMaterial || 0) * 100) / 100;
        const jasaPct = Math.round((activeWo.progressJasa || 0) * 100) / 100;
        const totalPct = Math.round((activeWo.progress || 0) * 100) / 100;

        const reservedMatCount = mats.filter((m) => (m.qtyReserved || 0) > 0).length;
        const takenMatCount = mats.filter((m) => (m.qtyTaken || 0) > 0).length;
        const verifiedMatCount = mats.filter((m) => m.isVerified).length;
        const returnedMatCount = mats.filter((m) => (m.qtyReturned || 0) > 0).length;
        const doneJasaCount = jasas.filter((j) => (j.progresPersen || 0) >= 100).length;
        const activeJasaCount = jasas.filter((j) => (j.qtyRealisasi || 0) > 0).length;

        const hasReservation = Boolean(
          activeWo.reservationNumber ||
          activeWo.reservationNumberNonStock ||
          (activeWo.reservationStatus && activeWo.reservationStatus !== 'Belum Reservasi')
        );
        const hasPickup = Boolean(
          activeWo.suratJalanNumber ||
          (activeWo.suratJalanList && activeWo.suratJalanList.length > 0) ||
          takenMatCount > 0
        );
        const isSjVerified = activeWo.sjVerificationStatus === 'SESUAI' || verifiedMatCount > 0;

        const timelineSteps: {
          title: string;
          status: 'done' | 'active' | 'pending' | 'warning';
          meta: string;
        }[] = [
          {
            title: '1. Work Order Disetujui Asman',
            status: 'done',
            meta: activeWo.approvedAt
              ? `Disetujui ${activeWo.approvedAt}${activeWo.approverName ? ` oleh ${activeWo.approverName}` : ''}`
              : 'Status WO Terbit (Disetujui Asman)',
          },
          {
            title: '2. Reservasi Material Gudang',
            status: activeWo.isHold || activeWo.reservationStatus === 'Hold'
              ? 'warning'
              : hasReservation
              ? 'done'
              : 'active',
            meta: activeWo.isHold
              ? `Ditahan (HOLD): ${activeWo.holdReason || 'Tanpa keterangan'}`
              : hasReservation
              ? [
                  activeWo.reservationNumber && `SAP: ${activeWo.reservationNumber}`,
                  activeWo.reservationNumberNonStock && `Non-SAP: ${activeWo.reservationNumberNonStock}`,
                  activeWo.reservationDate && `(${activeWo.reservationDate})`,
                ]
                  .filter(Boolean)
                  .join(' • ') || `Status: ${activeWo.reservationStatus}`
              : 'Belum dibuat reservasi oleh Pengawas',
          },
          {
            title: '3. Pengambilan Vendor (Surat Jalan / TUG-9)',
            status: hasPickup ? 'done' : hasReservation ? 'active' : 'pending',
            meta: hasPickup
              ? [
                  activeWo.suratJalanNumber && `SJ Terakhir: ${activeWo.suratJalanNumber}`,
                  activeWo.giNumber && `GI: ${activeWo.giNumber}`,
                  `${takenMatCount}/${mats.length} item diambil`,
                ]
                  .filter(Boolean)
                  .join(' • ')
              : 'Menunggu vendor mengambil material di gudang',
          },
          {
            title: '4. Verifikasi Fisik Material oleh Pengawas',
            status:
              activeWo.sjVerificationStatus === 'ADA_SELISIH'
                ? 'warning'
                : isSjVerified
                ? 'done'
                : hasPickup
                ? 'active'
                : 'pending',
            meta:
              activeWo.sjVerificationStatus === 'ADA_SELISIH'
                ? `Ada selisih fisik (${verifiedMatCount}/${mats.length} item terverifikasi)`
                : isSjVerified
                ? `Terverifikasi ${activeWo.sjVerifiedAt || ''}${activeWo.sjVerifiedBy ? ` oleh ${activeWo.sjVerifiedBy}` : ''} (${verifiedMatCount}/${mats.length} item)`
                : hasPickup
                ? 'Menunggu pengawas memeriksa fisik Surat Jalan'
                : 'Belum memasuki tahap verifikasi fisik',
          },
          {
            title: '5. Realisasi Progres Jasa & Closeout Pengawas',
            status:
              activeWo.progressStatus === 'DITOLAK'
                ? 'warning'
                : activeWo.progressJasaLocked || activeWo.status === 'Closeout'
                ? 'done'
                : activeWo.progressStatus === 'MENUNGGU_VERIFIKASI_PROGRESS' || jasaPct > 0 || isSjVerified
                ? 'active'
                : 'pending',
            meta:
              activeWo.progressJasaLocked || activeWo.status === 'Closeout'
                ? `Terkunci Closeout pada ${jasaPct}%${activeWo.progressLockedBy ? ` oleh ${activeWo.progressLockedBy}` : ''}`
                : activeWo.progressStatus === 'MENUNGGU_VERIFIKASI_PROGRESS'
                ? `Vendor mengirim update progres (${activeWo.progressSubmittedAt || 'baru saja'}) — menunggu verifikasi Pengawas`
                : activeWo.progressStatus === 'DITOLAK'
                ? `Ditolak Pengawas: ${activeWo.progressRejectedReason || '-'}`
                : jasaPct > 0
                ? `Realisasi ${jasaPct}% (${doneJasaCount}/${jasas.length} item selesai, ${activeJasaCount} item berjalan) — menunggu Closeout Pengawas`
                : 'Belum ada realisasi jasa dilaporkan',
          },
          {
            title: '6. Realisasi Material & Retur Gudang (TUG-10)',
            status:
              activeWo.returStatus === 'RETUR_DITOLAK'
                ? 'warning'
                : activeWo.pengawasRealizationVerified &&
                  (returnedMatCount === 0 || activeWo.returStatus === 'RETUR_DISETUJUI')
                ? 'done'
                : activeWo.progressJasaLocked || activeWo.status === 'Closeout' || activeWo.vendorRealizationSubmitted
                ? 'active'
                : 'pending',
            meta:
              activeWo.returStatus === 'RETUR_DITOLAK'
                ? `Slip Retur ditolak Gudang: ${activeWo.returRejectionReason || '-'}`
                : activeWo.returStatus === 'RETUR_DISETUJUI'
                ? `Retur disetujui Gudang (${returnedMatCount} item) — siap Sweeping Material`
                : activeWo.returStatus === 'MENUNGGU_VERIFIKASI_GUDANG'
                ? `Slip Retur ${activeWo.slipReturNumber || '-'} menunggu persetujuan Admin Gudang`
                : activeWo.vendorRealizationSubmitted && !activeWo.pengawasRealizationVerified
                ? 'Vendor telah mengajukan TUG-10 — menunggu pengesahan Pengawas'
                : activeWo.pengawasRealizationVerified && returnedMatCount === 0
                ? 'Realisasi 100% terpasang (Nihil Retur) disahkan Pengawas — siap Sweeping Material'
                : activeWo.progressJasaLocked || activeWo.status === 'Closeout'
                ? 'WO telah Closeout — menunggu Vendor mengajukan laporan Realisasi & Retur TUG-10'
                : 'Terbuka setelah Pengawas melakukan Kunci & Closeout',
          },
        ];

        const s1 = parseSupervisor(activeWo.supervisor1 || activeWo.supervisor);
        const s2 = parseSupervisor(activeWo.supervisor2);

        return (
          <div
            className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-4"
            onClick={() => setProgressDetailModal(null)}
          >
            <div
              className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Header */}
              <div className="px-5 py-4 bg-slate-900 text-white flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="px-2 py-0.5 rounded bg-blue-500/25 border border-blue-400/40 text-blue-200 font-mono text-[10px] font-bold">
                      {df.id}
                    </span>
                    <span className="text-[11px] font-mono text-slate-300">{activeWo.id}</span>
                  </div>
                  <h3 className="text-sm font-bold text-white mt-1 truncate">{df.customerName}</h3>
                  <div className="flex items-center gap-3 text-[11px] text-slate-300 mt-1 flex-wrap">
                    <span className="inline-flex items-center gap-1">
                      <Building2 className="w-3.5 h-3.5 text-slate-400" />
                      {activeWo.vendor || '—'}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <UserCheck className="w-3.5 h-3.5 text-slate-400" />
                      {s1.name}{s2.name !== '—' ? ` · ${s2.name}` : ''}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setProgressDetailModal(null)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Switcher antar WO milik pelanggan ini */}
              {siblingWos.length > 1 && (
                <div className="px-5 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center gap-2 overflow-x-auto">
                  <span className="text-[10px] font-bold uppercase text-slate-500 shrink-0">Paket WO:</span>
                  {siblingWos.map((sw) => {
                    const isActive = sw.id === activeWo.id;
                    const code = sw.category === 'WO Paket 1' ? 'P1' : sw.category === 'WO Paket 2' ? 'P2' : 'TB';
                    return (
                      <button
                        key={sw.id}
                        type="button"
                        onClick={() => setProgressDetailModal({ daftung: df, woId: sw.id })}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition cursor-pointer shrink-0 flex items-center gap-1.5 ${
                          isActive
                            ? 'bg-blue-600 text-white border-blue-600 shadow-2xs'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        <span>{code}</span>
                        <span className="font-mono font-normal opacity-90">{sw.id}</span>
                        <span className={`px-1 rounded text-[9.5px] font-mono ${isActive ? 'bg-white/20' : 'bg-slate-100'}`}>
                          {Math.round(sw.progress || 0)}%
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Body */}
              <div className="p-5 overflow-y-auto space-y-4 text-xs">
                {/* Banner Status Saat Ini */}
                <div className={`p-3.5 rounded-xl border flex items-center justify-between gap-3 ${stage.badgeCls}`}>
                  <div className="flex items-start gap-2.5 min-w-0">
                    {activeWo.isHold ? (
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    ) : stage.isDone ? (
                      <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                    ) : activeWo.progressJasaLocked ? (
                      <Lock className="w-4 h-4 shrink-0 mt-0.5" />
                    ) : (
                      <Info className="w-4 h-4 shrink-0 mt-0.5" />
                    )}
                    <div className="min-w-0">
                      <div className="font-extrabold text-xs">Tahap Saat Ini: {stage.label}</div>
                      <div className="text-[11px] opacity-90 mt-0.5">{stage.shortHint}</div>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-lg font-black font-mono leading-none">{totalPct}%</div>
                    <div className="text-[9.5px] font-semibold opacity-75 mt-0.5">Progres Total</div>
                  </div>
                </div>

                {/* 2 Kartu Ringkasan Material vs Jasa */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/60 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-slate-800 flex items-center gap-1.5">
                        <Package className="w-3.5 h-3.5 text-blue-600" />
                        <span>Progres Material</span>
                      </span>
                      <span className="font-mono font-black text-blue-700">{matPct}%</span>
                    </div>
                    <div className="w-full h-2 bg-slate-200 rounded-full overflow-hidden">
                      <div className="h-full bg-blue-600 rounded-full" style={{ width: `${Math.min(100, matPct)}%` }} />
                    </div>
                    <div className="grid grid-cols-3 gap-1.5 pt-1 text-center text-[10px]">
                      <div className="bg-white rounded-lg p-1.5 border border-slate-200/80">
                        <div className="font-mono font-bold text-slate-800">{reservedMatCount}/{mats.length}</div>
                        <div className="text-slate-500">Reservasi</div>
                      </div>
                      <div className="bg-white rounded-lg p-1.5 border border-slate-200/80">
                        <div className="font-mono font-bold text-slate-800">{takenMatCount}/{mats.length}</div>
                        <div className="text-slate-500">Diambil</div>
                      </div>
                      <div className="bg-white rounded-lg p-1.5 border border-slate-200/80">
                        <div className="font-mono font-bold text-emerald-700">{verifiedMatCount}/{mats.length}</div>
                        <div className="text-slate-500">Terverif</div>
                      </div>
                    </div>
                  </div>

                  <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/60 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-slate-800 flex items-center gap-1.5">
                        <Wrench className="w-3.5 h-3.5 text-emerald-600" />
                        <span>Progres Jasa Lapangan</span>
                      </span>
                      <span className="font-mono font-black text-emerald-700">{jasaPct}%</span>
                    </div>
                    <div className="w-full h-2 bg-slate-200 rounded-full overflow-hidden">
                      <div className="h-full bg-emerald-500 rounded-full" style={{ width: `${Math.min(100, jasaPct)}%` }} />
                    </div>
                    <div className="grid grid-cols-2 gap-1.5 pt-1 text-center text-[10px]">
                      <div className="bg-white rounded-lg p-1.5 border border-slate-200/80">
                        <div className="font-mono font-bold text-slate-800">{activeJasaCount}/{jasas.length}</div>
                        <div className="text-slate-500">Item Berjalan</div>
                      </div>
                      <div className="bg-white rounded-lg p-1.5 border border-slate-200/80">
                        <div className="font-mono font-bold text-emerald-700">{doneJasaCount}/{jasas.length}</div>
                        <div className="text-slate-500">Item 100%</div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Timeline 6 Tahapan Operasional */}
                <div className="rounded-xl border border-slate-200 p-4 bg-white">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-3">
                    Alur Progres Pekerjaan (6 Tahap)
                  </div>
                  <div className="space-y-3">
                    {timelineSteps.map((step, idx) => (
                      <div key={step.title} className="flex items-start gap-3">
                        <div className="flex flex-col items-center shrink-0 mt-0.5">
                          <span
                            className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold border ${
                              step.status === 'done'
                                ? 'bg-emerald-500 border-emerald-600 text-white'
                                : step.status === 'warning'
                                ? 'bg-rose-500 border-rose-600 text-white'
                                : step.status === 'active'
                                ? 'bg-blue-600 border-blue-700 text-white ring-4 ring-blue-100'
                                : 'bg-slate-100 border-slate-300 text-slate-400'
                            }`}
                          >
                            {step.status === 'done' ? '✓' : step.status === 'warning' ? '!' : idx + 1}
                          </span>
                          {idx < timelineSteps.length - 1 && (
                            <span
                              className={`w-0.5 h-5 mt-1 ${
                                step.status === 'done' ? 'bg-emerald-300' : 'bg-slate-200'
                              }`}
                            />
                          )}
                        </div>
                        <div className="min-w-0 pb-1">
                          <div
                            className={`text-xs font-bold ${
                              step.status === 'pending' ? 'text-slate-400' : 'text-slate-800'
                            }`}
                          >
                            {step.title}
                          </div>
                          <div
                            className={`text-[11px] mt-0.5 ${
                              step.status === 'warning'
                                ? 'text-rose-700 font-semibold'
                                : step.status === 'active'
                                ? 'text-blue-700 font-medium'
                                : 'text-slate-500'
                            }`}
                          >
                            {step.meta}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Footer */}
              <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setProgressDetailModal(null)}
                  className="px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-xs font-bold transition cursor-pointer"
                >
                  Tutup
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const targetPage = stage.nextActionPage;
                    setProgressDetailModal(null);
                    setCurrentPage(targetPage);
                  }}
                  className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold transition shadow-xs flex items-center gap-1.5 cursor-pointer"
                >
                  <span>{stage.nextActionLabel}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
