'use client';

import React, { useState } from 'react';
import {
  ShieldCheck,
  Clock,
  CheckCircle2,
  XCircle,
  Eye,
  FileText,
  AlertCircle,
  Building2,
  HardHat,
  Search,
  ChevronRight,
  PenTool,
  Check,
  X
} from 'lucide-react';
import { usePromotorStore, isWoPendingApproval } from '@/store/usePromotorStore';
import { WorkOrderRecord } from '@/types';
import { RabDocumentModal } from '@/components/RabDocumentModal';
import { SignaturePadModal } from '@/components/SignaturePadModal';
import { Pagination } from '@/components/Pagination';

export const PersetujuanWoView: React.FC = () => {
  const { workOrders, approveWorkOrder, rejectWorkOrder, setCurrentPage, currentRole, currentUser } = usePromotorStore();
  const canApproveWo = currentRole === 'Super Admin' || currentRole === 'Approval';
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedWoForRab, setSelectedWoForRab] = useState<WorkOrderRecord | null>(null);
  const [pendingPage, setPendingPage] = useState(1);
  const [pendingPageSize, setPendingPageSize] = useState(10);
  const [historyPage, setHistoryPage] = useState(1);
  const [historyPageSize, setHistoryPageSize] = useState(10);
  
  // State Approval dengan Tanda Tangan Digital
  const [approvingWo, setApprovingWo] = useState<WorkOrderRecord | null>(null);
  const [approverCatatanInput, setApproverCatatanInput] = useState('Disetujui untuk pelaksanaan konstruksi fisik sesuai KHS & RAB.');
  const [signatureData, setSignatureData] = useState<string | null>(null);
  const [isSignPadOpen, setIsSignPadOpen] = useState(false);

  // Modal Rejection state
  const [rejectingWoId, setRejectingWoId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  // Filter WOs
  const pending = workOrders.filter(isWoPendingApproval);
  const approved = workOrders.filter((w) => w.approvalStatus === 'APPROVED');
  const rejected = workOrders.filter((w) => w.approvalStatus === 'REJECTED' || w.status === 'Dikembalikan');

  const filteredPending = pending.filter(
    (w) =>
      w.id.toLowerCase().includes(searchTerm.toLowerCase()) ||
      w.customerName.toLowerCase().includes(searchTerm.toLowerCase()) ||
      w.vendor.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const safePendingPage = Math.min(pendingPage, Math.max(1, Math.ceil(filteredPending.length / pendingPageSize)));
  const paginatedPending = filteredPending.slice(
    (safePendingPage - 1) * pendingPageSize,
    safePendingPage * pendingPageSize
  );

  const historyList = [...approved, ...rejected];
  const safeHistoryPage = Math.min(historyPage, Math.max(1, Math.ceil(historyList.length / historyPageSize)));
  const paginatedHistory = historyList.slice(
    (safeHistoryPage - 1) * historyPageSize,
    safeHistoryPage * historyPageSize
  );

  // Saudara WO milik pelanggan yang sama, dipakai sebagai tab di dalam modal RAB.
  const WO_ORDER = ['WO Paket 1', 'WO Paket 2', 'WO Tiang'];
  const woRank = (category?: string) => {
    const idx = WO_ORDER.indexOf(category || '');
    return idx === -1 ? WO_ORDER.length : idx;
  };

  const rabSiblingWos = (wo: WorkOrderRecord) => {
    const key = wo.surveyId || wo.daftungId || wo.customerName.trim().toLowerCase();
    return pending
      .filter((w) => (w.surveyId || w.daftungId || w.customerName.trim().toLowerCase()) === key)
      .sort((a, b) => woRank(a.category) - woRank(b.category));
  };

  const handleOpenApproveModal = (wo: WorkOrderRecord) => {
    setApprovingWo(wo);
    setApproverCatatanInput(wo.catatan || 'Disetujui untuk pelaksanaan konstruksi fisik sesuai KHS & RAB.');
    setSignatureData(wo.approverSignature || null);
  };

  const handleConfirmApprove = (e: React.FormEvent) => {
    e.preventDefault();
    if (!approvingWo) return;

    if (!currentUser?.name?.trim()) {
      alert('Nama approver dari sesi login tidak tersedia. Silakan login ulang.');
      return;
    }

    if (!signatureData) {
      alert('Tanda tangan digital Asman Konstruksi wajib diisi sebelum menyetujui WO.');
      return;
    }

    const disetujui = approveWorkOrder(approvingWo.id, {
      name: currentUser.name,
      role: currentUser.unit?.trim() || currentUser.role,
      signature: signatureData || undefined,
      catatan: approverCatatanInput.trim(),
    });

    // Modal dibiarkan terbuka bila sistem menolak (mis. beban pagu melebihi sisa).
    if (disetujui) setApprovingWo(null);
  };

  const handleOpenReject = (id: string) => {
    setRejectingWoId(id);
    setRejectReason('');
  };

  const handleConfirmReject = () => {
    if (!rejectingWoId) return;
    if (!rejectReason.trim()) {
      alert('Mohon masukkan alasan penolakan/revisi.');
      return;
    }
    rejectWorkOrder(rejectingWoId, rejectReason.trim());
    setRejectingWoId(null);
    setRejectReason('');
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-white p-5 rounded-xl border border-slate-200/90 shadow-2xs flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5 text-amber-600" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900">Persetujuan Work Order (Approval Asman)</h2>
            <p className="text-xs text-slate-500">
              Otorisasi resmi SPK konstruksi dengan tanda tangan digital dan validasi penanggung jawab sebelum vendor mengambil material di gudang
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setCurrentPage('wo')}
            className="px-3.5 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition cursor-pointer flex items-center gap-1.5"
          >
            <span>Daftar Work Order</span>
            <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
          </button>
        </div>
      </div>

      {/* Stats Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white p-4 rounded-xl border border-amber-200/90 shadow-2xs">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold text-slate-600">Menunggu Approval</span>
            <span className="p-1.5 bg-amber-50 text-amber-600 rounded-lg">
              <Clock className="w-4 h-4" />
            </span>
          </div>
          <div className="text-2xl font-black text-amber-600">{pending.length}</div>
          <div className="text-[11px] text-slate-400 mt-0.5">Memerlukan tanda tangan Asman Konstruksi</div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-emerald-200/90 shadow-2xs">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold text-slate-600">Telah Disetujui</span>
            <span className="p-1.5 bg-emerald-50 text-emerald-600 rounded-lg">
              <CheckCircle2 className="w-4 h-4" />
            </span>
          </div>
          <div className="text-2xl font-black text-emerald-600">{approved.length}</div>
          <div className="text-[11px] text-slate-400 mt-0.5">WO resmi terbit & siap ambil material</div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-rose-200/90 shadow-2xs">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold text-slate-600">Dikembalikan / Revisi</span>
            <span className="p-1.5 bg-rose-50 text-rose-600 rounded-lg">
              <XCircle className="w-4 h-4" />
            </span>
          </div>
          <div className="text-2xl font-black text-rose-600">{rejected.length}</div>
          <div className="text-[11px] text-slate-400 mt-0.5">Dikembalikan ke Admin WO untuk direvisi</div>
        </div>
      </div>

      {/* Main Pending Table */}
      <div className="bg-white rounded-xl border border-slate-200/90 shadow-2xs overflow-hidden">
        <div className="p-4 border-b border-slate-100 flex flex-col md:flex-row items-start md:items-center justify-between gap-3 bg-amber-50/20">
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-amber-600" />
            <h3 className="text-sm font-bold text-slate-800">Antrean Persetujuan Asman Konstruksi</h3>
            <span className="ml-1 px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 text-xs font-extrabold">
              {filteredPending.length} WO
            </span>
          </div>

          <div className="relative w-full md:w-72">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              placeholder="Cari No WO, vendor, pelanggan..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-9 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white focus:outline-hidden focus:ring-1 focus:ring-amber-500"
            />
          </div>
        </div>

        {/* MOBILE CARD VIEW: ANTREAN PERSETUJUAN (< md) */}
        <div className="md:hidden divide-y divide-slate-100">
          {filteredPending.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-400">
              Tidak ada WO dalam antrean persetujuan.
            </div>
          ) : (
            paginatedPending.map((wo) => (
              <div key={wo.id} className="p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-mono font-bold text-blue-700 text-xs">{wo.id}</span>
                      <span className="px-1.5 py-0.5 rounded text-[9.5px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                        {wo.category}
                      </span>
                    </div>
                    <div className="font-bold text-slate-900 text-xs mt-1">{wo.customerName}</div>
                    <div className="text-[10.5px] text-slate-500 mt-0.5">
                      {wo.vendor} • {(wo.materials || []).length} Item Material
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-1 text-[10px] text-slate-600">
                      <span className="inline-flex items-center gap-1 min-w-0">
                        <span className="text-[8.5px] font-black px-1 py-0.2 rounded bg-blue-50 text-blue-700 border border-blue-200 shrink-0">P1</span>
                        <span className="truncate">{(wo.supervisor1 || wo.supervisor || '—').split(' (')[0]}</span>
                      </span>
                      {wo.supervisor2 && (
                        <span className="inline-flex items-center gap-1 min-w-0">
                          <span className="text-[8.5px] font-black px-1 py-0.2 rounded bg-amber-50 text-amber-800 border border-amber-200 shrink-0">P2</span>
                          <span className="truncate">{wo.supervisor2.split(' (')[0]}</span>
                        </span>
                      )}
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded-full text-[9.5px] font-bold bg-amber-50 text-amber-800 border border-amber-200 shrink-0">
                    Tunggu Asman
                  </span>
                </div>

                <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setSelectedWoForRab(wo)}
                    className="flex-1 py-2 px-3 rounded-lg bg-slate-100 hover:bg-slate-200/80 text-slate-700 text-[11px] font-semibold border border-slate-200 inline-flex items-center justify-center gap-1.5 cursor-pointer transition"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>Cek RAB</span>
                  </button>
                  {canApproveWo && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleOpenApproveModal(wo)}
                        className="flex-1 py-2 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition"
                      >
                        <PenTool className="w-3 h-3" />
                        <span>Setujui</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleOpenReject(wo.id)}
                        className="w-9 h-9 inline-flex items-center justify-center rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200 shrink-0 cursor-pointer transition"
                        title="Tolak / Kembalikan"
                      >
                        <XCircle className="w-4 h-4" />
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))
          )}
        </div>

        {/* DESKTOP TABLE VIEW (md+) */}
        <div className="hidden md:block w-full overflow-x-auto">
          <table className="w-full min-w-[680px] lg:min-w-0 lg:table-fixed text-left text-xs border-collapse">
            <thead className="bg-[#f8fafc] border-b border-slate-200 text-[10.5px] font-bold text-slate-500 uppercase tracking-wider">
              <tr>
                <th className="py-3 px-4 w-[26%]">Work Order &amp; Pelanggan</th>
                <th className="py-3 px-3 w-[23%]">Vendor &amp; Pengawas</th>
                <th className="py-3 px-3 w-[12%] text-center">Material</th>
                <th className="py-3 px-3 w-[15%] text-center">Status</th>
                <th className="py-3 px-4 w-[24%] text-center">Aksi Keputusan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredPending.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-slate-400">
                    <CheckCircle2 className="w-10 h-10 text-emerald-400 mx-auto mb-2 opacity-80" />
                    <div className="font-bold text-slate-700">Tidak ada WO dalam antrean</div>
                    <div className="text-[11px] text-slate-400 mt-0.5">Semua pengajuan Work Order telah diproses atau belum ada usulan baru</div>
                  </td>
                </tr>
              ) : (
                paginatedPending.map((wo) => {
                  const totalItems = (wo.materials || []).length;
                  return (
                    <tr key={wo.id} className="hover:bg-amber-50/30 transition-colors">
                      <td className="py-3 px-4 align-middle">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-mono font-bold text-blue-700">{wo.id}</span>
                          <span className={`px-1.5 py-0.5 rounded text-[9.5px] font-bold border ${
                            wo.category === 'WO Paket 1'
                              ? 'bg-amber-50 text-amber-800 border-amber-200'
                              : wo.category === 'WO Paket 2'
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                              : 'bg-blue-50 text-blue-800 border-blue-200'
                          }`}>
                            {wo.category}
                          </span>
                        </div>
                        <div className="font-bold text-slate-900 mt-0.5 whitespace-normal break-words leading-snug" title={wo.customerName}>{wo.customerName}</div>
                        <div className="text-[10px] font-mono text-slate-400 mt-0.5 truncate">
                          IDPEL: {wo.idpel || '-'}{wo.spkNumber ? ` · SPK ${wo.spkNumber}` : ''}
                        </div>
                      </td>
                      <td className="py-3 px-3 align-middle">
                        <div className="font-semibold text-slate-800 flex items-center gap-1 truncate" title={wo.vendor}>
                          <Building2 className="w-3 h-3 text-purple-600 shrink-0" />
                          <span className="truncate">{wo.vendor}</span>
                        </div>
                        <div className="text-slate-600 flex items-center gap-1 text-[10.5px] mt-1 min-w-0" title={wo.supervisor1 || wo.supervisor}>
                          <span className="text-[8.5px] font-black px-1 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 shrink-0">P1</span>
                          <span className="truncate">{(wo.supervisor1 || wo.supervisor || '—').split(' (')[0]}</span>
                        </div>
                        {wo.supervisor2 && (
                          <div className="text-slate-600 flex items-center gap-1 text-[10.5px] mt-0.5 min-w-0" title={wo.supervisor2}>
                            <span className="text-[8.5px] font-black px-1 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 shrink-0">P2</span>
                            <span className="truncate">{wo.supervisor2.split(' (')[0]}</span>
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3 text-center align-middle">
                        <span className="font-semibold text-slate-700 bg-slate-100 px-2 py-0.5 rounded border border-slate-200">
                          {totalItems} Item
                        </span>
                      </td>
                      <td className="py-3 px-3 text-center align-middle">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                          <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" />
                          Tunggu Asman
                        </span>
                      </td>
                      <td className="py-3 px-4 text-center align-middle">
                        <div className="inline-flex items-center justify-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setSelectedWoForRab(wo)}
                            className="px-2 py-1.5 rounded-lg bg-white hover:bg-slate-100 text-slate-700 text-[11px] font-semibold border border-slate-200 transition inline-flex items-center gap-1 cursor-pointer"
                            title="Review RAB & Edit Volume Material / Jasa"
                          >
                            <Eye className="w-3.5 h-3.5 text-slate-500" />
                            <span>RAB</span>
                          </button>

                          {canApproveWo && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleOpenApproveModal(wo)}
                                className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold transition inline-flex items-center gap-1 cursor-pointer"
                                title="Tanda Tangani dan Sahkan Work Order"
                              >
                                <PenTool className="w-3 h-3" />
                                <span>Setujui</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => handleOpenReject(wo.id)}
                                className="p-1.5 rounded-lg bg-white hover:bg-rose-50 text-slate-400 hover:text-rose-600 border border-slate-200 hover:border-rose-200 transition cursor-pointer"
                                title="Kembalikan WO ke Admin (Minta Revisi)"
                              >
                                <XCircle className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                          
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
          currentPage={safePendingPage}
          totalItems={filteredPending.length}
          itemsPerPage={pendingPageSize}
          onPageChange={setPendingPage}
          onItemsPerPageChange={setPendingPageSize}
          pageSizeOptions={[5, 10, 25, 50]}
        />
      </div>

      {/* History of Approved & Rejected WOs */}
      <div className="bg-white rounded-xl border border-slate-200/90 shadow-2xs overflow-hidden">
        <div className="p-4 border-b border-slate-100 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <FileText className="w-4 h-4 text-slate-500" />
            <h3 className="text-sm font-bold text-slate-800">Riwayat Keputusan Work Order</h3>
          </div>
          <span className="text-xs text-slate-400">Total: {approved.length + rejected.length} WO diproses</span>
        </div>

        {/* MOBILE CARD VIEW: RIWAYAT KEPUTUSAN (< md) */}
        <div className="md:hidden divide-y divide-slate-100">
          {paginatedHistory.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-400">
              Belum ada riwayat keputusan Work Order.
            </div>
          ) : (
            paginatedHistory.map((wo) => {
              const isApproved =
                wo.approvalStatus === 'APPROVED' ||
                wo.status === 'Konstruksi' ||
                wo.status === 'Selesai' ||
                wo.status === 'Closeout';

              return (
                <div key={wo.id} className="p-3.5 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-mono font-bold text-slate-900 text-xs">{wo.id}</div>
                      <div className="font-bold text-slate-800 text-xs mt-0.5 leading-snug">{wo.customerName}</div>
                      <div className="text-[10.5px] text-slate-500 mt-0.5 truncate">{wo.vendor}</div>
                    </div>
                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold border shrink-0 ${
                        isApproved
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : 'bg-rose-50 text-rose-700 border-rose-200'
                      }`}
                    >
                      {isApproved ? 'Disetujui' : 'Dikembalikan'}
                    </span>
                  </div>

                  <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-100 space-y-1 text-[10.5px]">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-800 truncate">
                          {wo.approverName || 'WEGIG DIDIK KURNIAWAN'}
                        </div>
                        <div className="text-[10px] text-blue-700 font-semibold">
                          {wo.approverRole || 'ASMAN KONSTRUKSI'} · {wo.approvedAt || 'Tervalidasi'}
                        </div>
                      </div>
                      {wo.approverSignature && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={wo.approverSignature}
                          alt="TTD"
                          className="h-6 w-auto object-contain border border-slate-200 rounded bg-white p-0.5 shrink-0"
                        />
                      )}
                    </div>
                    <div className="pt-1 border-t border-slate-200/70">
                      {wo.rejectionReason ? (
                        <span className="text-rose-600 font-medium">{wo.rejectionReason}</span>
                      ) : (
                        <span className="text-slate-500">{wo.catatan || 'Sesuai spesifikasi teknis'}</span>
                      )}
                    </div>
                  </div>

                  <div className="pt-1.5 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={() => setSelectedWoForRab(wo)}
                      className="w-full py-2 px-3 text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg text-[11px] font-bold transition cursor-pointer inline-flex items-center justify-center gap-1.5"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>Lihat Dokumen &amp; RAB</span>
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* DESKTOP TABLE VIEW: RIWAYAT KEPUTUSAN (md+) */}
        <div className="hidden md:block w-full overflow-x-auto">
          <table className="w-full min-w-[680px] lg:min-w-0 lg:table-fixed text-left text-xs border-collapse">
            <thead className="bg-[#f8fafc] border-b border-slate-200 text-[10.5px] font-bold text-slate-500 uppercase tracking-wider">
              <tr>
                <th className="py-3 px-4 w-[25%]">WO, Pelanggan &amp; Vendor</th>
                <th className="py-3 px-3 w-[23%]">Pejabat Penyetuju</th>
                <th className="py-3 px-3 w-[23%]">Catatan / Alasan</th>
                <th className="py-3 px-3 w-[14%] text-center">Status</th>
                <th className="py-3 px-4 w-[15%] text-center">Dokumen</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {paginatedHistory.map((wo) => (
                <tr key={wo.id} className="hover:bg-slate-50/70">
                  <td className="py-3 px-4 align-middle">
                    <div className="font-mono font-bold text-slate-900">{wo.id}</div>
                    <div className="font-semibold text-slate-700 whitespace-normal break-words leading-snug mt-0.5" title={wo.customerName}>{wo.customerName}</div>
                    <div className="text-[10.5px] text-slate-400 truncate">{wo.vendor}</div>
                  </td>
                  <td className="py-3 px-3 align-middle">
                    <div className="flex items-center gap-2">
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-800 truncate">{wo.approverName || 'WEGIG DIDIK KURNIAWAN'}</div>
                        <div className="text-[10px] text-blue-700 font-semibold truncate">{wo.approverRole || 'ASMAN KONSTRUKSI'}</div>
                        <div className="text-[10px] text-slate-400">{wo.approvedAt || 'Tervalidasi'}</div>
                      </div>
                      {wo.approverSignature && (
                        <img src={wo.approverSignature} alt="TTD" className="h-6 w-auto object-contain border border-slate-200 rounded bg-slate-50 p-0.5 shrink-0" />
                      )}
                    </div>
                  </td>
                  <td className="py-3 px-3 align-middle">
                    {wo.rejectionReason ? (
                      <span className="text-rose-600 font-medium text-[11px] line-clamp-2" title={wo.rejectionReason}>{wo.rejectionReason}</span>
                    ) : (
                      <span className="text-slate-500 text-[11px] line-clamp-2">{wo.catatan || 'Sesuai spesifikasi teknis'}</span>
                    )}
                  </td>
                  <td className="py-3 px-3 text-center align-middle">
                    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                      wo.approvalStatus === 'APPROVED' || wo.status === 'Konstruksi' || wo.status === 'Selesai' || wo.status === 'Closeout'
                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        : 'bg-rose-50 text-rose-700 border border-rose-200'
                    }`}>
                      {wo.approvalStatus === 'APPROVED' || wo.status === 'Konstruksi' || wo.status === 'Selesai' || wo.status === 'Closeout' ? 'Disetujui' : 'Dikembalikan'}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-center align-middle">
                    <div className="inline-flex items-center justify-center gap-1">
                      <button
                        type="button"
                        onClick={() => setSelectedWoForRab(wo)}
                        className="px-2 py-1 text-blue-600 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg text-[11px] font-semibold transition cursor-pointer inline-flex items-center gap-1"
                      >
                        <Eye className="w-3 h-3" />
                        <span>Dokumen</span>
                      </button>
                      
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Pagination
          currentPage={safeHistoryPage}
          totalItems={historyList.length}
          itemsPerPage={historyPageSize}
          onPageChange={setHistoryPage}
          onItemsPerPageChange={setHistoryPageSize}
          pageSizeOptions={[5, 10, 25, 50]}
        />
      </div>

      {/* ======================================================== */}
      {/* MODAL 1: PERSETUJUAN & TANDA TANGAN DIGITAL ASMAN        */}
      {/* ======================================================== */}
      {approvingWo && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center z-50 p-4">
          <form
            onSubmit={handleConfirmApprove}
            className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-slate-200 space-y-4 max-h-[92vh] overflow-y-auto"
          >
            {/* Modal Header */}
            <div className="flex items-start justify-between border-b border-slate-100 pb-3">
              <div>
                <div className="flex items-center gap-2">
                  <span className="p-1.5 rounded-lg bg-emerald-100 text-emerald-800">
                    <PenTool className="w-4 h-4" />
                  </span>
                  <h3 className="font-bold text-sm text-slate-900">
                    Persetujuan Work Order (Menyetujui)
                  </h3>
                </div>
                <p className="text-xs text-slate-500 mt-1">
                  No. WO: <b className="font-mono text-slate-800">{approvingWo.id}</b> • Vendor: <b>{approvingWo.vendor}</b>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setApprovingWo(null)}
                className="text-slate-400 hover:text-slate-600 p-1"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Info Pembuat WO (Dibuat Oleh) yang sudah terisi saat Apply WO */}
            <div className="bg-blue-50/70 border border-blue-200/80 rounded-xl p-3 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-7 h-7 rounded-full bg-blue-100 text-blue-700 flex items-center justify-center font-bold text-xs">
                  ✓
                </div>
                <div>
                  <div className="text-[10px] font-bold text-blue-700 uppercase tracking-wider">
                    Dibuat Oleh (Admin WO / Konseptor):
                  </div>
                  <div className="text-xs font-black text-slate-900 uppercase">
                    {approvingWo.creatorName || 'HASIAN EFRAVODITUS SITORUS'}
                  </div>
                  <div className="text-[10px] font-medium text-slate-500">
                    {approvingWo.creatorRole || 'TC LOLA KONS'}
                  </div>
                </div>
              </div>
              {approvingWo.creatorSignature && (
                <div className="border border-blue-200 bg-white rounded p-1 shadow-2xs">
                  <img
                    src={approvingWo.creatorSignature}
                    alt="TTD Pembuat"
                    className="h-8 w-auto object-contain"
                    title="Tanda Tangan Pembuat WO"
                  />
                </div>
              )}
            </div>

            {/* Input Nama & Jabatan Penanggung Jawab Menyetujui */}
            <div className="space-y-3 bg-slate-50 p-4 rounded-xl border border-slate-200/80">
              <span className="text-[11px] font-bold text-slate-700 uppercase tracking-wider block">
                Data Pejabat Menyetujui (Asman Konstruksi)
              </span>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Nama Pejabat Menyetujui <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={currentUser?.name || ''}
                  readOnly
                  placeholder="Contoh: WEGIG DIDIK KURNIAWAN"
                  className="w-full text-xs p-2.5 border border-slate-200 rounded-lg bg-white font-bold text-slate-900 focus:outline-hidden focus:ring-1 focus:ring-emerald-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Jabatan / Unit <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={currentUser?.unit?.trim() || currentUser?.role || ''}
                  readOnly
                  placeholder="Contoh: ASMAN KONSTRUKSI"
                  className="w-full text-xs p-2.5 border border-slate-200 rounded-lg bg-white font-semibold text-slate-800 focus:outline-hidden focus:ring-1 focus:ring-emerald-500"
                />
              </div>
            </div>

            {/* Area Tanda Tangan Digital Menyetujui */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="block text-xs font-bold text-slate-700">
                  Tanda Tangan Digital Menyetujui <span className="text-rose-500">*</span>
                </label>
                <button
                  type="button"
                  onClick={() => setIsSignPadOpen(true)}
                  className="text-xs text-blue-600 hover:text-blue-800 font-bold flex items-center gap-1 cursor-pointer"
                >
                  <PenTool className="w-3.5 h-3.5" />
                  <span>{signatureData ? 'Ganti Tanda Tangan' : 'Goreskan Tanda Tangan'}</span>
                </button>
              </div>

              <div
                onClick={() => setIsSignPadOpen(true)}
                className="border-2 border-dashed border-slate-300 hover:border-emerald-500 rounded-xl p-4 bg-slate-50/50 hover:bg-emerald-50/20 transition cursor-pointer flex flex-col items-center justify-center min-h-[120px]"
              >
                {signatureData ? (
                  <div className="flex flex-col items-center gap-2">
                    <img src={signatureData} alt="Tanda Tangan Digital" className="h-16 w-auto object-contain" />
                    <span className="text-[10px] text-emerald-700 font-semibold bg-emerald-100/70 px-2 py-0.5 rounded-full">
                      ✓ Tanda Tangan Terlampir (Klik untuk ubah)
                    </span>
                  </div>
                ) : (
                  <div className="text-center text-slate-400">
                    <PenTool className="w-6 h-6 mx-auto mb-1 opacity-50 text-emerald-600" />
                    <div className="text-xs font-bold text-slate-700">Wajib Goreskan Tanda Tangan Digital Asman</div>
                    <div className="text-[10px] text-slate-400 mt-0.5">Klik di sini untuk membuka kanvas tanda tangan (touchpad / stylus / mouse)</div>
                  </div>
                )}
              </div>
            </div>

            {/* Input Catatan Approval */}
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Catatan Persetujuan / Arahan Khusus
              </label>
              <textarea
                rows={2}
                value={approverCatatanInput}
                onChange={(e) => setApproverCatatanInput(e.target.value)}
                placeholder="Tuliskan catatan pelaksanaan untuk vendor dan pengawas..."
                className="w-full text-xs p-2.5 border border-slate-200 rounded-lg bg-slate-50 focus:outline-hidden focus:ring-1 focus:ring-emerald-500"
              />
            </div>

            {/* Footer Modal */}
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setApprovingWo(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg transition cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold transition cursor-pointer shadow-2xs flex items-center gap-1.5"
              >
                <Check className="w-4 h-4 stroke-[2.5]" />
                <span>Sahkan & Terbitkan WO</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Signature Pad Kanvas Menggambar */}
      {isSignPadOpen && (
        <SignaturePadModal
          isOpen={true}
          onClose={() => setIsSignPadOpen(false)}
          title="Tanda Tangan Digital Asman Konstruksi"
          initialName={currentUser?.name || ''}
          initialRole={currentUser?.unit?.trim() || currentUser?.role || ''}
          initialSignature={signatureData || undefined}
          signerType="approver"
          onSave={(dataUrl) => {
            setSignatureData(dataUrl);
            setIsSignPadOpen(false);
          }}
        />
      )}

      {/* Modal Dialog Reject */}
      {rejectingWoId && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-xs flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-center gap-2.5 text-rose-600">
              <AlertCircle className="w-5 h-5 shrink-0" />
              <h3 className="font-bold text-sm text-slate-900">Kembalikan Work Order ke Admin WO</h3>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Tuliskan catatan perbaikan atau alasan revisi agar Admin WO dapat menyesuaikan penugasan vendor atau rincian RAB:
            </p>
            <textarea
              rows={3}
              placeholder="Contoh: Sisa pagu kontrak vendor mendekati batas / sesuaikan jumlah tiang sesuai kondisi akses jalan..."
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              className="w-full text-xs p-3 border border-slate-200 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-rose-500 bg-slate-50/50"
            />
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setRejectingWoId(null)}
                className="px-3.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg transition cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleConfirmReject}
                className="px-4 py-1.5 text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white rounded-lg transition cursor-pointer"
              >
                Kembalikan WO
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Review RAB */}
      {selectedWoForRab && (
        <RabDocumentModal
          isOpen={true}
          onClose={() => setSelectedWoForRab(null)}
          woData={selectedWoForRab}
          woList={rabSiblingWos(selectedWoForRab)}
          mode="wo"
          allowVolumeEdit
        />
      )}
    </div>
  );
};
