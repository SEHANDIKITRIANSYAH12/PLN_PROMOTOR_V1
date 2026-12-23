'use client';

import React, { useState, useMemo } from 'react';
import {
  ArrowUpRight,
  ArrowDownLeft,
  Search,
  CheckCircle2,
  AlertTriangle,
  Clock,
  Boxes,
  Building2,
  Calendar,
  Edit3,
  X,
  Database,
  Check,
  AlertCircle,
  PackageMinus,
  PackagePlus,
  Camera,
  Eye,
  XCircle,
  RotateCcw,
  Lock,
  Printer
} from 'lucide-react';
import { usePromotorStore } from '@/store/usePromotorStore';
import { filterWorkOrdersForUser } from '@/lib/permissions';
import { WorkOrderRecord } from '@/types';
import { Pagination } from '@/components/Pagination';

export const MutasiMaterialView: React.FC = () => {
  const {
    workOrders,
    vendorPickupTransactions,
    sweepings,
    stocks,
    materialCodeMap,
    updateWoGiInfo,
    updateWoReturGiInfo,
    adminGudangApproveRetur,
    adminGudangRejectRetur,
    showToast,
    currentUser,
    currentRole
  } = usePromotorStore();

  const canManageGudang = currentRole === 'Super Admin' || currentRole === 'Admin Gudang';
  const scopedWorkOrders = useMemo(
    () => filterWorkOrdersForUser(workOrders, currentUser),
    [workOrders, currentUser]
  );

  // 1. Main Navigation: 2 TAB UTAMA (Barang Keluar vs Barang Masuk)
  const [mainTab, setMainTab] = useState<'KELUAR' | 'MASUK'>('KELUAR');

  // Sub-filter state per tab
  const [subTabKeluar, setSubTabKeluar] = useState<'ALL' | 'BELUM_GI' | 'SISTEM' | 'NON_SISTEM'>('ALL');
  const [subTabMasuk, setSubTabMasuk] = useState<'ALL' | 'MENUNGGU' | 'DISETUJUI' | 'DITOLAK'>('ALL');

  // Search & Vendor dropdown
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedVendor, setSelectedVendor] = useState<string>('ALL');
  const [keluarPage, setKeluarPage] = useState(1);
  const [keluarPageSize, setKeluarPageSize] = useState(10);
  const [masukPage, setMasukPage] = useState(1);
  const [masukPageSize, setMasukPageSize] = useState(10);

  // Modal 1: Input / Edit GI SAP (Barang Keluar)
  const [editingWo, setEditingWo] = useState<WorkOrderRecord | null>(null);
  const [giNumberInput, setGiNumberInput] = useState('');
  const [selectedGiSjId, setSelectedGiSjId] = useState<string>('');
  const [giCatatanInput, setGiCatatanInput] = useState('');

  // Modal 2: Verifikasi / Detail Retur Gudang (Barang Masuk)
  const [returModalWo, setReturModalWo] = useState<WorkOrderRecord | null>(null);
  const [returMaterialDetailWo, setReturMaterialDetailWo] = useState<WorkOrderRecord | null>(null);
  const [returGiInput, setReturGiInput] = useState('');
  const [returActionNotes, setReturActionNotes] = useState('');
  const [rejectReason, setRejectReason] = useState('');
  const [isRejecting, setIsRejecting] = useState(false);
  const [returDecisions, setReturDecisions] = useState<Record<string, { qtyAccepted: number; conditionNote: string }>>({});
  const [printTug10Wo, setPrintTug10Wo] = useState<WorkOrderRecord | null>(null);

  const lockedWoIds = useMemo(() => {
    const set = new Set<string>();
    sweepings.forEach((s) => {
      if (s.status === 'DISETUJUI_GUDANG') {
        (s.woIds || []).forEach((id) => set.add(id));
      }
    });
    return set;
  }, [sweepings]);

  const findDuplicateGiWos = (giVal: string, excludeWoId: string): string[] => {
    const target = giVal.trim().toLowerCase();
    if (!target) return [];
    const matches: string[] = [];
    workOrders.forEach((w) => {
      if (w.id === excludeWoId) return;
      const giList = [
        ...(w.giNumber || '').split(',').map((s) => s.trim()),
        (w.returGiNumber || '').trim(),
        ...(w.suratJalanList || []).map((s) => (s.giNumber || '').trim()),
      ].filter(Boolean);
      if (giList.some((g) => g.toLowerCase() === target)) {
        matches.push(w.id);
      }
    });
    return matches;
  };

  // Modal Detail Barang Keluar (SJ & material lengkap)
  const [detailWo, setDetailWo] = useState<WorkOrderRecord | null>(null);
  const [activeDetailSjTab, setActiveDetailSjTab] = useState<string>('ALL');

  // Modal 3: Foto Viewer Lightbox
  const [viewPhoto, setViewPhoto] = useState<{ url: string; title: string } | null>(null);

  // ==========================================
  // DATA POOL: BARANG KELUAR
  // WO yang sudah ada reservasi fisik, surat jalan, atau material diambil
  // ==========================================
  const mutasiKeluarWos = useMemo(() => {
    return scopedWorkOrders.filter((wo) => {
      const hasReservation = Boolean(
        wo.reservationNumber ||
        wo.reservationDate ||
        wo.reservationStatus === 'Siap Ambil' ||
        wo.reservationStatus === 'Selesai'
      );
      const hasSj = Boolean(wo.suratJalanNumber || wo.vendorReceiptConfirmed);
      const hasMaterialsTaken = (wo.materials || []).some((m) => (m.qtyTaken || 0) > 0);
      return hasReservation || hasSj || hasMaterialsTaken;
    });
  }, [scopedWorkOrders]);

  // Helper ringkasan kelengkapan Nomor GI per-WO (mendukung multi-SJ bertahap; mengecualikan SJ Non-SAP tanpa GI Gudang)
  const getWoGiSummary = (wo: WorkOrderRecord) => {
    const sjChrono = [...(wo.suratJalanList || [])].reverse();
    if (sjChrono.length > 0) {
      const entries = sjChrono.map((sj, idx) => {
        const ch: 'SAP' | 'NON_SAP' =
          sj.channel ||
          ((sj.reservationNumber && wo.reservationNumberNonStock && sj.reservationNumber === wo.reservationNumberNonStock) ||
          (sj.suratJalanNumber || '').toLowerCase().includes('nonsap')
            ? 'NON_SAP'
            : 'SAP');
        const fallbackSingleGi = sjChrono.length === 1 && !sj.giNumber ? (wo.giNumber || '').trim() : '';
        const gi = (sj.giNumber || fallbackSingleGi || '').trim();
        return {
          idx: idx + 1,
          sjNumber: sj.suratJalanNumber,
          channel: ch,
          itemCount: (sj.items || []).length,
          giNumber: gi,
        };
      });
      const sapEntries = entries.filter((e) => e.channel !== 'NON_SAP');
      if (sapEntries.length === 0) {
        return { state: 'COMPLETE' as const, filledCount: entries.length, totalCount: entries.length, entries };
      }
      const filledCount = sapEntries.filter((e) => Boolean(e.giNumber)).length;
      const totalCount = sapEntries.length;
      const state: 'NONE' | 'PARTIAL' | 'COMPLETE' =
        filledCount === 0 ? 'NONE' : filledCount < totalCount ? 'PARTIAL' : 'COMPLETE';
      return { state, filledCount, totalCount, entries };
    }
    const isNonSapOnly = Boolean(!wo.reservationNumber && wo.reservationNumberNonStock);
    const headerGi = (wo.giNumber || '').trim();
    if (isNonSapOnly) {
      return {
        state: 'COMPLETE' as const,
        filledCount: 1,
        totalCount: 1,
        entries: wo.suratJalanNumber
          ? [{ idx: 1, sjNumber: wo.suratJalanNumber, channel: 'NON_SAP' as const, itemCount: (wo.materials || []).length, giNumber: headerGi || 'NON-SAP' }]
          : [],
      };
    }
    return {
      state: (headerGi ? 'COMPLETE' : 'NONE') as 'NONE' | 'PARTIAL' | 'COMPLETE',
      filledCount: headerGi ? 1 : 0,
      totalCount: 1,
      entries: wo.suratJalanNumber
        ? [{ idx: 1, sjNumber: wo.suratJalanNumber, channel: 'SAP' as const, itemCount: (wo.materials || []).length, giNumber: headerGi }]
        : [],
    };
  };

  // Statistik Barang Keluar
  const statsKeluar = useMemo(() => {
    const total = mutasiKeluarWos.length;
    const sudahGiCount = mutasiKeluarWos.filter((w) => getWoGiSummary(w).state === 'COMPLETE').length;
    const belumGiCount = mutasiKeluarWos.filter((w) => getWoGiSummary(w).state !== 'COMPLETE').length;
    const sistemCount = sudahGiCount;
    const nonSistemCount = belumGiCount;

    const totalItemKeluar = mutasiKeluarWos.reduce((acc, wo) => {
      const takenCount = (wo.materials || []).reduce(
        (sum, m) => sum + (m.qtyTaken || 0),
        0
      );
      return acc + takenCount;
    }, 0);

    return {
      total,
      sudahGiCount,
      belumGiCount,
      sistemCount,
      nonSistemCount,
      totalItemKeluar,
    };
  }, [mutasiKeluarWos]);

  // ==========================================
  // DATA POOL: BARANG MASUK (RETUR)
  // WO yang memiliki sisa material diretur, status retur, atau berkas slip retur
  // ==========================================
  const mutasiMasukWos = useMemo(() => {
    return scopedWorkOrders.filter((wo) => {
      const hasReturnedMaterials = (wo.materials || []).some((m) => (m.qtyReturned || 0) > 0);
      const hasReturStatus = Boolean(wo.returStatus);
      const hasSlipRetur = Boolean(wo.slipReturNumber);
      return hasReturnedMaterials || hasReturStatus || hasSlipRetur;
    });
  }, [scopedWorkOrders]);

  // Statistik Barang Masuk (Retur)
  const statsMasuk = useMemo(() => {
    const total = mutasiMasukWos.length;
    const menungguCount = mutasiMasukWos.filter(
      (w) => w.returStatus === 'MENUNGGU_VERIFIKASI_GUDANG' || w.returStatus === 'MENUNGGU_VERIFIKASI_PENGAWAS'
    ).length;
    const disetujuiCount = mutasiMasukWos.filter(
      (w) => w.returStatus === 'RETUR_DISETUJUI'
    ).length;
    const ditolakCount = mutasiMasukWos.filter(
      (w) => w.returStatus === 'RETUR_DITOLAK'
    ).length;

    const totalItemRetur = mutasiMasukWos.reduce((acc, wo) => {
      const retCount = (wo.materials || []).reduce(
        (sum, m) => sum + (m.qtyReturned || 0),
        0
      );
      return acc + retCount;
    }, 0);

    return {
      total,
      menungguCount,
      disetujuiCount,
      ditolakCount,
      totalItemRetur,
    };
  }, [mutasiMasukWos]);

  // Daftar Vendor (gabungan dari kedua tab)
  const vendorList = useMemo(() => {
    const setV = new Set<string>();
    const pool = mainTab === 'KELUAR' ? mutasiKeluarWos : mutasiMasukWos;
    pool.forEach((w) => {
      if (w.vendor) setV.add(w.vendor);
    });
    return Array.from(setV);
  }, [mainTab, mutasiKeluarWos, mutasiMasukWos]);

  // ==========================================
  // FILTERED ROWS UNTUK MASING-MASING TAB
  // ==========================================
  const filteredKeluarRows = useMemo(() => {
    return mutasiKeluarWos.filter((wo) => {
      const summary = getWoGiSummary(wo);
      const isComplete = summary.state === 'COMPLETE';

      if (subTabKeluar === 'BELUM_GI' && isComplete) return false;
      if (subTabKeluar === 'SISTEM' && !isComplete) return false;
      if (subTabKeluar === 'NON_SISTEM' && isComplete) return false;

      if (selectedVendor !== 'ALL' && wo.vendor !== selectedVendor) return false;

      if (searchTerm.trim()) {
        const q = searchTerm.toLowerCase();
        const matchWo = wo.id.toLowerCase().includes(q);
        const matchSpk = (wo.spkNumber || '').toLowerCase().includes(q);
        const matchCust = (wo.customerName || '').toLowerCase().includes(q);
        const matchVendor = (wo.vendor || '').toLowerCase().includes(q);
        const matchRes = (wo.reservationNumber || '').toLowerCase().includes(q);
        const matchSj =
          (wo.suratJalanNumber || '').toLowerCase().includes(q) ||
          summary.entries.some((e) => e.sjNumber.toLowerCase().includes(q));
        const matchGi =
          (wo.giNumber || '').toLowerCase().includes(q) ||
          summary.entries.some((e) => e.giNumber.toLowerCase().includes(q));
        if (!matchWo && !matchSpk && !matchCust && !matchVendor && !matchRes && !matchSj && !matchGi) {
          return false;
        }
      }
      return true;
    });
  }, [mutasiKeluarWos, subTabKeluar, selectedVendor, searchTerm]);

  const filteredMasukRows = useMemo(() => {
    return mutasiMasukWos.filter((wo) => {
      if (subTabMasuk === 'MENUNGGU' && wo.returStatus !== 'MENUNGGU_VERIFIKASI_GUDANG' && wo.returStatus !== 'MENUNGGU_VERIFIKASI_PENGAWAS') return false;
      if (subTabMasuk === 'DISETUJUI' && wo.returStatus !== 'RETUR_DISETUJUI') return false;
      if (subTabMasuk === 'DITOLAK' && wo.returStatus !== 'RETUR_DITOLAK') return false;

      if (selectedVendor !== 'ALL' && wo.vendor !== selectedVendor) return false;

      if (searchTerm.trim()) {
        const q = searchTerm.toLowerCase();
        const matchWo = wo.id.toLowerCase().includes(q);
        const matchSpk = (wo.spkNumber || '').toLowerCase().includes(q);
        const matchCust = (wo.customerName || '').toLowerCase().includes(q);
        const matchVendor = (wo.vendor || '').toLowerCase().includes(q);
        const matchSlip = (wo.slipReturNumber || '').toLowerCase().includes(q);
        const matchReturGi = (wo.returGiNumber || '').toLowerCase().includes(q);
        const matchNotes = (wo.returNotes || '').toLowerCase().includes(q);
        if (!matchWo && !matchSpk && !matchCust && !matchVendor && !matchSlip && !matchReturGi && !matchNotes) {
          return false;
        }
      }
      return true;
    });
  }, [mutasiMasukWos, subTabMasuk, selectedVendor, searchTerm]);

  const safeKeluarPage = Math.min(keluarPage, Math.max(1, Math.ceil(filteredKeluarRows.length / keluarPageSize)));
  const paginatedKeluarRows = filteredKeluarRows.slice(
    (safeKeluarPage - 1) * keluarPageSize,
    safeKeluarPage * keluarPageSize
  );

  const safeMasukPage = Math.min(masukPage, Math.max(1, Math.ceil(filteredMasukRows.length / masukPageSize)));
  const paginatedMasukRows = filteredMasukRows.slice(
    (safeMasukPage - 1) * masukPageSize,
    safeMasukPage * masukPageSize
  );

  // ==========================================
  // HANDLERS
  // ==========================================
  const handleOpenEditGi = (wo: WorkOrderRecord, preselectSjId?: string) => {
    if (!canManageGudang) {
      showToast('⚠️ Hanya Admin Gudang / Super Admin yang berwenang mengubah data GI SAP.');
      return;
    }
    setEditingWo(wo);
    const summary = getWoGiSummary(wo);
    // Otomatis pilih SJ yang dipesan, atau SJ pertama yang belum terisi GI, atau SJ tahap 1
    const targetEntry = preselectSjId
      ? summary.entries.find((e) => e.sjNumber === preselectSjId) || summary.entries[0]
      : summary.entries.find((e) => !e.giNumber) || summary.entries[0];

    if (targetEntry) {
      setSelectedGiSjId(targetEntry.sjNumber);
      setGiNumberInput(targetEntry.giNumber || '');
      setGiCatatanInput(wo.giCatatan || '');
    } else {
      setSelectedGiSjId('');
      setGiNumberInput(wo.giNumber || '');
      setGiCatatanInput(wo.giCatatan || '');
    }
  };

  const handleSaveGi = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageGudang) return;
    if (!editingWo) return;

    const trimmedGi = giNumberInput.trim();
    if (trimmedGi) {
      const dupWos = findDuplicateGiWos(trimmedGi, editingWo.id);
      if (dupWos.length > 0) {
        const ok = confirm(
          `Peringatan: Nomor GI "${trimmedGi}" sudah tercatat pada WO lain (${dupWos.join(', ')}).\nTetap simpan Nomor GI ini?`
        );
        if (!ok) return;
      }
    }
    const autoStatus: 'Sistem' | 'Non-Sistem' = trimmedGi ? 'Sistem' : 'Non-Sistem';

    updateWoGiInfo(
      editingWo.id,
      trimmedGi,
      autoStatus,
      giCatatanInput,
      currentUser?.name || 'Admin Gudang UP3',
      selectedGiSjId || undefined
    );

    // Bila WO memiliki multi-SJ dan masih ada SJ lain yang belum memiliki GI, otomatis pindah ke SJ berikutnya
    const freshWo = usePromotorStore.getState().workOrders.find((w) => w.id === editingWo.id);
    if (freshWo && trimmedGi) {
      const nextSummary = getWoGiSummary(freshWo);
      const nextMissing = nextSummary.entries.find((en) => !en.giNumber);
      if (nextMissing && nextSummary.totalCount > 1) {
        setEditingWo(freshWo);
        setSelectedGiSjId(nextMissing.sjNumber);
        setGiNumberInput('');
        showToast(
          `✓ GI ${selectedGiSjId} tersimpan! Silakan lanjut isi Nomor GI untuk ${nextMissing.sjNumber}.`
        );
        return;
      }
    }

    setEditingWo(null);
  };

  const handleOpenReturModal = (wo: WorkOrderRecord) => {
    setReturModalWo(wo);
    setReturGiInput(wo.returGiNumber || '');
    setReturActionNotes(wo.returNotes || '');
    setRejectReason(wo.returRejectionReason || '');
    setIsRejecting(false);
    const initialDecisions: Record<string, { qtyAccepted: number; conditionNote: string }> = {};
    (wo.materials || []).forEach((m) => {
      if ((m.qtyReturned || 0) > 0) {
        initialDecisions[m.material] = {
          qtyAccepted: m.qtyReturnedAccepted !== undefined ? m.qtyReturnedAccepted : (m.qtyReturned || 0),
          conditionNote: m.returConditionNote || 'Baik / Lengkap',
        };
      }
    });
    setReturDecisions(initialDecisions);
  };

  const handleApproveRetur = () => {
    if (!canManageGudang) {
      showToast('⚠️ Hanya Admin Gudang / Super Admin yang berwenang menyetujui retur material.');
      return;
    }
    if (!returModalWo) return;
    const hasSapReturned = (returModalWo.materials || []).some((m) => {
      if ((m.qtyReturned || 0) <= 0) return false;
      const isTiang =
        (m.kategori || '').toUpperCase().includes('TIANG') ||
        m.material.toLowerCase().includes('pole;concrete') ||
        m.material.toLowerCase().startsWith('tiang beton') ||
        (m.material.toLowerCase().includes('tiang') && !m.material.toLowerCase().includes('serandang')) ||
        Boolean(m.kode && m.kode.toLowerCase().includes('tng'));
      if (m.qtyTakenSap !== undefined) {
        return m.qtyTakenSap > 0;
      }
      return m.stockType !== 'NON_STOK' && !isTiang;
    });
    if (hasSapReturned && !returGiInput.trim()) {
      showToast('⚠️ Nomor Good Issue (GI) Pengembalian / Retur wajib diisi untuk keperluan Sweeping Material.');
      return;
    }
    if (returGiInput.trim()) {
      const dupWos = findDuplicateGiWos(returGiInput.trim(), returModalWo.id);
      if (dupWos.length > 0) {
        const ok = confirm(
          `Peringatan: Nomor GI Retur "${returGiInput.trim()}" sudah tercatat pada WO lain (${dupWos.join(', ')}).\nTetap lanjutkan?`
        );
        if (!ok) return;
      }
    }
    const itemDecisions = (returModalWo.materials || [])
      .filter((m) => (m.qtyReturned || 0) > 0)
      .map((m) => {
        const d = returDecisions[m.material];
        return {
          material: m.material,
          qtyAccepted: d ? d.qtyAccepted : (m.qtyReturned || 0),
          conditionNote: d?.conditionNote || 'Baik / Lengkap',
        };
      });
    const adminName = currentUser?.name || 'Admin Gudang UP3';
    adminGudangApproveRetur(returModalWo.id, adminName, returActionNotes, returGiInput.trim(), itemDecisions);
    setReturModalWo(null);
  };

  const handleSaveReturGiOnly = () => {
    if (!canManageGudang || !returModalWo) return;
    if (!returGiInput.trim()) {
      showToast('⚠️ Masukkan Nomor Good Issue (GI) Retur terlebih dahulu.');
      return;
    }
    updateWoReturGiInfo(
      returModalWo.id,
      returGiInput.trim(),
      currentUser?.name || 'Admin Gudang UP3'
    );
    setReturModalWo(null);
  };

  const handleRejectRetur = () => {
    if (!canManageGudang) {
      showToast('⚠️ Hanya Admin Gudang / Super Admin yang berwenang menolak retur material.');
      return;
    }
    if (!returModalWo) return;
    if (!rejectReason.trim()) {
      alert('Mohon cantumkan alasan penolakan retur material.');
      return;
    }
    const adminName = currentUser?.name || 'Admin Gudang UP3';
    adminGudangRejectRetur(returModalWo.id, adminName, rejectReason);
    setReturModalWo(null);
  };

  // Cek otorisasi verifikasi gudang (Admin Gudang / Super Admin)
  const canVerifyRetur = currentRole === 'Admin Gudang' || currentRole === 'Super Admin' || !currentRole;

  return (
    <div className="p-4 md:p-6 space-y-6 max-w-7xl mx-auto">
      {/* 1. Header Banner Dinamis Berdasarkan Tab */}
      <div className={`rounded-2xl p-5 md:p-6 text-white shadow-xl transition-all duration-300 flex flex-col md:flex-row md:items-center justify-between gap-4 ${
        mainTab === 'KELUAR'
          ? 'bg-gradient-to-r from-blue-900 via-indigo-900 to-slate-900'
          : 'bg-gradient-to-r from-indigo-900 via-purple-900 to-slate-900'
      }`}>
        <div>
          <div className="flex items-center gap-2.5">
            <span className={`p-2 rounded-xl border ${
              mainTab === 'KELUAR'
                ? 'bg-blue-500/20 border-blue-400/30 text-blue-300'
                : 'bg-purple-500/20 border-purple-400/30 text-purple-300'
            }`}>
              {mainTab === 'KELUAR' ? <ArrowUpRight className="w-5 h-5" /> : <ArrowDownLeft className="w-5 h-5" />}
            </span>
            <span className={`text-xs font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full border ${
              mainTab === 'KELUAR'
                ? 'text-blue-300 bg-blue-500/10 border-blue-400/20'
                : 'text-purple-300 bg-purple-500/10 border-purple-400/20'
            }`}>
              Logistik & Persediaan Gudang UP3
            </span>
          </div>

          <h1 className="text-xl md:text-2xl font-black tracking-tight mt-2">
            {mainTab === 'KELUAR'
              ? 'Pengambilan Material & Good Issue (GI) SAP'
              : 'Retur Material ke Gudang (TUG-10)'}
          </h1>
          <p className="text-xs md:text-sm text-slate-300 mt-1 max-w-2xl leading-relaxed">
            {mainTab === 'KELUAR'
              ? 'Pencatatan pengambilan fisik material gudang UP3 oleh rekanan vendor, verifikasi status Sistem (SAP ERP) vs Non-Sistem (manual), serta monitoring reservasi yang belum diterbitkan Good Issue.'
              : 'Penerimaan fisik sisa material/bongkaran dari vendor berdasarkan Slip Retur TUG-10, verifikasi fisik retur, penambahan stok gudang otomatis, dan berita acara serah terima retur.'}
          </p>
        </div>

        {/* Metric Pill di Header */}
        <div className="flex items-center gap-3">
          <div className="bg-white/10 backdrop-blur-md border border-white/10 px-4 py-2.5 rounded-xl text-right">
            <div className={`text-[10px] uppercase font-bold tracking-wider ${
              mainTab === 'KELUAR' ? 'text-blue-200' : 'text-purple-200'
            }`}>
              {mainTab === 'KELUAR' ? 'Total Item Diambil' : 'Total Item Diretur'}
            </div>
            <div className="text-xl font-black text-white font-mono mt-0.5">
              {mainTab === 'KELUAR'
                ? statsKeluar.totalItemKeluar.toLocaleString('id-ID')
                : statsMasuk.totalItemRetur.toLocaleString('id-ID')}{' '}
              <span className="text-xs font-normal text-slate-300">unit/mtr</span>
            </div>
          </div>
        </div>
      </div>

      {/* 2. MAIN 2-TAB SWITCHER (SEGMENTED CONTROL) */}
      <div className="bg-slate-200/80 p-1.5 rounded-2xl border border-slate-300/80 flex flex-col sm:flex-row items-stretch sm:items-center gap-1.5 shadow-xs">
        <button
          type="button"
          onClick={() => {
            setMainTab('KELUAR');
            setSelectedVendor('ALL');
          }}
          className={`flex-1 flex items-center justify-center gap-2 py-3 px-4 rounded-xl font-bold text-xs md:text-sm transition-all duration-200 cursor-pointer ${
            mainTab === 'KELUAR'
              ? 'bg-blue-600 text-white shadow-md shadow-blue-600/30 ring-1 ring-blue-500'
              : 'text-slate-700 hover:text-slate-900 hover:bg-white/70'
          }`}
        >
          <PackageMinus className="w-4 h-4 shrink-0" />
          <span>Pengambilan</span>
          <span className={`text-[11px] font-mono px-2 py-0.5 rounded-full font-bold ml-1.5 ${
            mainTab === 'KELUAR' ? 'bg-blue-800 text-blue-100' : 'bg-slate-300 text-slate-800'
          }`}>
            {statsKeluar.total}
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            setMainTab('MASUK');
            setSelectedVendor('ALL');
          }}
          className={`flex-1 flex items-center justify-center gap-2 py-3 px-4 rounded-xl font-bold text-xs md:text-sm transition-all duration-200 cursor-pointer ${
            mainTab === 'MASUK'
              ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/30 ring-1 ring-indigo-500'
              : 'text-slate-700 hover:text-slate-900 hover:bg-white/70'
          }`}
        >
          <PackagePlus className="w-4 h-4 shrink-0" />
          <span>Retur</span>
          <span className={`text-[11px] font-mono px-2 py-0.5 rounded-full font-bold ml-1.5 ${
            mainTab === 'MASUK' ? 'bg-indigo-800 text-indigo-100' : 'bg-slate-300 text-slate-800'
          }`}>
            {statsMasuk.total}
          </span>
          {statsMasuk.menungguCount > 0 && (
            <span className="w-2.5 h-2.5 rounded-full bg-amber-400 animate-pulse" title="Ada retur menunggu verifikasi" />
          )}
        </button>
      </div>

      {/* ========================================================================= */}
      {/* KONTEN TAB 1: BARANG KELUAR DARI GUDANG */}
      {/* ========================================================================= */}
      {mainTab === 'KELUAR' && (
        <div className="space-y-5 animate-in fade-in duration-200">
          {/* KPI Summary Cards Keluar */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3.5">
            <div
              onClick={() => setSubTabKeluar('ALL')}
              className={`p-4 rounded-2xl border transition cursor-pointer shadow-2xs ${
                subTabKeluar === 'ALL'
                  ? 'bg-blue-50/90 border-blue-300 ring-2 ring-blue-500/20'
                  : 'bg-white border-slate-200 hover:border-slate-300'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-600">Total Mutasi Keluar</span>
                <div className="w-7 h-7 rounded-lg bg-blue-100 text-blue-700 flex items-center justify-center">
                  <Boxes className="w-4 h-4" />
                </div>
              </div>
              <div className="text-2xl font-black text-slate-900 font-mono mt-2">{statsKeluar.total}</div>
              <div className="text-[10px] text-slate-500 mt-1">Seluruh WO bermutasi keluar</div>
            </div>

            <div
              onClick={() => setSubTabKeluar('BELUM_GI')}
              className={`p-4 rounded-2xl border transition cursor-pointer shadow-2xs ${
                subTabKeluar === 'BELUM_GI'
                  ? 'bg-rose-50/90 border-rose-300 ring-2 ring-rose-500/20'
                  : 'bg-white border-slate-200 hover:border-slate-300'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-rose-700">Belum Ada No. GI</span>
                <div className="w-7 h-7 rounded-lg bg-rose-100 text-rose-700 flex items-center justify-center">
                  <AlertTriangle className="w-4 h-4" />
                </div>
              </div>
              <div className="text-2xl font-black text-rose-700 font-mono mt-2">{statsKeluar.belumGiCount}</div>
              <div className="text-[10px] text-rose-600 font-medium mt-1">Perlu diinput nomor GI SAP</div>
            </div>

            <div
              onClick={() => setSubTabKeluar('SISTEM')}
              className={`p-4 rounded-2xl border transition cursor-pointer shadow-2xs ${
                subTabKeluar === 'SISTEM'
                  ? 'bg-emerald-50/90 border-emerald-300 ring-2 ring-emerald-500/20'
                  : 'bg-white border-slate-200 hover:border-slate-300'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-emerald-800">Status: Sistem (SAP)</span>
                <div className="w-7 h-7 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center">
                  <CheckCircle2 className="w-4 h-4" />
                </div>
              </div>
              <div className="text-2xl font-black text-emerald-800 font-mono mt-2">{statsKeluar.sistemCount}</div>
              <div className="text-[10px] text-emerald-600 font-medium mt-1">Sudah ter-posting di SAP</div>
            </div>

            <div
              onClick={() => setSubTabKeluar('NON_SISTEM')}
              className={`p-4 rounded-2xl border transition cursor-pointer shadow-2xs ${
                subTabKeluar === 'NON_SISTEM'
                  ? 'bg-amber-50/90 border-amber-300 ring-2 ring-amber-500/20'
                  : 'bg-white border-slate-200 hover:border-slate-300'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-amber-800">Status: Non-Sistem</span>
                <div className="w-7 h-7 rounded-lg bg-amber-100 text-amber-700 flex items-center justify-center">
                  <Clock className="w-4 h-4" />
                </div>
              </div>
              <div className="text-2xl font-black text-amber-800 font-mono mt-2">{statsKeluar.nonSistemCount}</div>
              <div className="text-[10px] text-amber-600 font-medium mt-1">Keluar fisik belum posting SAP</div>
            </div>
          </div>

          {/* Filter Bar & Sub-Tabs Keluar */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
              <div className="flex items-center gap-1.5 overflow-x-auto">
                <button
                  type="button"
                  onClick={() => setSubTabKeluar('ALL')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition whitespace-nowrap cursor-pointer ${
                    subTabKeluar === 'ALL'
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  Semua Keluar ({statsKeluar.total})
                </button>
                <button
                  type="button"
                  onClick={() => setSubTabKeluar('BELUM_GI')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                    subTabKeluar === 'BELUM_GI'
                      ? 'bg-rose-600 text-white shadow-xs'
                      : 'bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-200'
                  }`}
                >
                  <AlertTriangle className="w-3.5 h-3.5" />
                  <span>Belum Input GI ({statsKeluar.belumGiCount})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSubTabKeluar('SISTEM')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                    subTabKeluar === 'SISTEM'
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100 border border-emerald-200'
                  }`}
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Sistem ({statsKeluar.sistemCount})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSubTabKeluar('NON_SISTEM')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                    subTabKeluar === 'NON_SISTEM'
                      ? 'bg-amber-600 text-white shadow-xs'
                      : 'bg-amber-50 text-amber-800 hover:bg-amber-100 border border-amber-200'
                  }`}
                >
                  <Clock className="w-3.5 h-3.5" />
                  <span>Non-Sistem ({statsKeluar.nonSistemCount})</span>
                </button>
              </div>

              <div className="text-[11px] text-slate-500 font-medium">
                Menampilkan <span className="font-bold text-slate-800">{filteredKeluarRows.length}</span> dari {statsKeluar.total} pengeluaran
              </div>
            </div>

            {/* Search & Vendor */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="relative md:col-span-2">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Cari No. WO, SPK, Pelanggan, Vendor, No. Reservasi, Surat Jalan, No. GI..."
                  className="w-full pl-9 pr-8 py-2 text-xs bg-slate-50 border border-slate-300 rounded-xl font-medium text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 focus:bg-white transition"
                />
                {searchTerm && (
                  <button
                    type="button"
                    onClick={() => setSearchTerm('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div>
                <select
                  value={selectedVendor}
                  onChange={(e) => setSelectedVendor(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-xl font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 focus:bg-white transition"
                >
                  <option value="ALL">Semua Vendor Rekanan ({vendorList.length})</option>
                  {vendorList.map((v) => (
                    <option key={v} value={v}>{v}</option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* Tabel Barang Keluar — Mobile Cards (< md) + Desktop 5 Kolom (md+) */}
          <div className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs overflow-hidden">
            {/* MOBILE CARD VIEW: BARANG KELUAR (< md) */}
            <div className="md:hidden divide-y divide-slate-100">
              {filteredKeluarRows.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-400">
                  <PackageMinus className="w-8 h-8 mx-auto mb-2 opacity-30 text-blue-500" />
                  Tidak ada data pengambilan material yang sesuai filter.
                </div>
              ) : (
                paginatedKeluarRows.map((wo) => {
                  const giSummary = getWoGiSummary(wo);
                  const isGiComplete = giSummary.state === 'COMPLETE';
                  const isGiPartial = giSummary.state === 'PARTIAL';
                  const mats = wo.materials || [];
                  const takenMats = mats.filter((m) => (m.qtyTaken || 0) > 0);
                  const displayMats = takenMats.length > 0 ? takenMats : mats.slice(0, 3);

                  return (
                    <div key={wo.id} className={`p-3.5 space-y-2.5 ${!isGiComplete ? 'bg-amber-50/15' : ''}`}>
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-mono font-bold text-blue-700 text-xs">{wo.id}</span>
                            <span className="text-[9.5px] px-1.5 py-0.5 rounded font-bold bg-blue-50 text-blue-700 border border-blue-200">
                              {wo.category === 'WO Paket 1' ? 'Paket 1' : wo.category === 'WO Paket 2' ? 'Paket 2' : 'Tiang'}
                            </span>
                          </div>
                          <div className="font-bold text-slate-900 text-xs mt-1 leading-snug">{wo.customerName}</div>
                          <div className="text-[10.5px] font-semibold text-slate-600 mt-0.5 truncate">{wo.vendor || '—'}</div>
                        </div>
                        {isGiComplete ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200 shrink-0">
                            <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                            <span>Terposting</span>
                          </span>
                        ) : isGiPartial ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-300 shrink-0">
                            <Clock className="w-3 h-3 text-amber-700" />
                            <span>Sebagian ({giSummary.filledCount}/{giSummary.totalCount})</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-100 text-slate-600 border border-slate-200 shrink-0">
                            <Clock className="w-3 h-3 text-slate-400" />
                            <span>Belum GI</span>
                          </span>
                        )}
                      </div>

                      <div className="bg-slate-50 p-2 rounded-lg border border-slate-100 space-y-1 text-[10.5px]">
                        {wo.suratJalanNumber && (
                          <div className="font-mono font-bold text-blue-700 truncate">SJ: {wo.suratJalanNumber}</div>
                        )}
                        {displayMats.slice(0, 2).map((m, idx) => (
                          <div key={idx} className="flex items-center justify-between gap-2 text-slate-700">
                            <span className="truncate">• {m.material}</span>
                            <span className="font-mono font-bold text-slate-900 shrink-0">{m.qtyTaken || m.qtyReserved || 0} {m.unit || 'bh'}</span>
                          </div>
                        ))}
                        {displayMats.length > 2 && (
                          <div className="text-[10px] text-blue-600 font-semibold">+ {displayMats.length - 2} material lainnya</div>
                        )}
                      </div>

                      <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100">
                        <button
                          type="button"
                          onClick={() => setDetailWo(wo)}
                          className="w-full py-2 px-2.5 rounded-lg font-bold text-[11px] flex items-center justify-center gap-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5 shrink-0" />
                          <span>Detail SJ</span>
                        </button>
                        {lockedWoIds.has(wo.id) && currentRole !== 'Super Admin' ? (
                          <span className="w-full py-2 px-2.5 rounded-lg font-bold text-[11px] flex items-center justify-center gap-1 bg-slate-100 text-slate-500 border border-slate-200">
                            <Lock className="w-3.5 h-3.5 shrink-0" />
                            <span>Terkunci</span>
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleOpenEditGi(wo)}
                            className={`w-full py-2 px-2.5 rounded-lg font-bold text-[11px] flex items-center justify-center gap-1.5 transition cursor-pointer ${
                              isGiComplete
                                ? 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300'
                                : isGiPartial
                                ? 'bg-amber-500 hover:bg-amber-600 text-white'
                                : 'bg-blue-600 hover:bg-blue-700 text-white'
                            }`}
                          >
                            {isGiComplete ? (
                              <>
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                                <span>Edit No. GI</span>
                              </>
                            ) : (
                              <>
                                <Edit3 className="w-3.5 h-3.5 shrink-0" />
                                <span>{isGiPartial ? `Lengkapi (${giSummary.filledCount}/${giSummary.totalCount})` : 'Input No. GI'}</span>
                              </>
                            )}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* DESKTOP TABLE VIEW (md+) */}
            <div className="hidden md:block w-full overflow-x-auto">
              <table className="w-full min-w-[680px] lg:min-w-0 lg:table-fixed text-left text-xs border-collapse">
                <thead className="bg-[#f8fafc] border-b border-slate-200 text-slate-500 uppercase text-[10.5px] font-bold tracking-wider">
                  <tr>
                    <th className="py-3 px-4 w-[24%]">Work Order &amp; Pelanggan</th>
                    <th className="py-3 px-3 w-[21%]">Vendor &amp; Dokumen SJ</th>
                    <th className="py-3 px-3 w-[21%]">Ringkasan Material</th>
                    <th className="py-3 px-3 w-[19%] bg-blue-50/40 text-blue-900">Status &amp; No. GI</th>
                    <th className="py-3 px-4 w-[15%] text-center">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredKeluarRows.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-12 text-center text-slate-400">
                        <PackageMinus className="w-10 h-10 mx-auto mb-2 opacity-30 text-blue-500" />
                        <div className="font-semibold text-slate-600">Tidak ada data pengambilan material</div>
                        <div className="text-[11px] text-slate-400 mt-1">Coba sesuaikan kata kunci pencarian atau filter status GI.</div>
                      </td>
                    </tr>
                  ) : (
                    paginatedKeluarRows.map((wo) => {
                      const giSummary = getWoGiSummary(wo);
                      const isGiComplete = giSummary.state === 'COMPLETE';
                      const isGiPartial = giSummary.state === 'PARTIAL';
                      const mats = wo.materials || [];
                      const takenMats = mats.filter((m) => (m.qtyTaken || 0) > 0);
                      const displayMats = takenMats.length > 0 ? takenMats : mats.slice(0, 3);

                      return (
                        <tr
                          key={wo.id}
                          className={`hover:bg-slate-50/80 transition-colors ${
                            !isGiComplete ? 'bg-amber-50/15' : ''
                          }`}
                        >
                          {/* 1. WO & PELANGGAN */}
                          <td className="py-3 px-4 align-top">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-mono font-bold text-blue-700 text-xs">{wo.id}</span>
                              <span className={`text-[9.5px] px-1.5 py-0.5 rounded font-bold border ${
                                wo.category === 'WO Paket 1'
                                  ? 'bg-blue-50 text-blue-700 border-blue-200'
                                  : wo.category === 'WO Paket 2'
                                  ? 'bg-purple-50 text-purple-700 border-purple-200'
                                  : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              }`}>
                                {wo.category === 'WO Paket 1' ? 'Paket 1' : wo.category === 'WO Paket 2' ? 'Paket 2' : 'Tiang'}
                              </span>
                            </div>
                            <div className="font-bold text-slate-900 leading-snug text-xs mt-1 whitespace-normal break-words" title={wo.customerName}>
                              {wo.customerName}
                            </div>
                            {wo.location && (
                              <div className="text-[10px] text-slate-400 mt-0.5 whitespace-normal break-words leading-snug" title={wo.location}>
                                {wo.location}
                              </div>
                            )}
                          </td>

                          {/* 2. VENDOR, RESERVASI & SJ */}
                          <td className="py-3 px-3 align-top">
                            <div className="text-xs font-bold text-slate-800 flex items-center gap-1 truncate" title={wo.vendor}>
                              <Building2 className="w-3.5 h-3.5 text-purple-600 shrink-0" />
                              <span className="truncate">{wo.vendor || '—'}</span>
                            </div>
                            <div className="mt-1 space-y-0.5 text-[10px]">
                              {wo.reservationNumber && (
                                <div className="font-mono text-slate-500 truncate" title={`Reservasi: ${wo.reservationNumber}`}>
                                  Res: <span className="font-semibold text-slate-700">{wo.reservationNumber}</span>
                                </div>
                              )}
                              {wo.suratJalanNumber ? (
                                <button
                                  type="button"
                                  onClick={() => setDetailWo(wo)}
                                  className="font-mono font-bold text-blue-700 hover:underline truncate block max-w-full text-left cursor-pointer"
                                  title="Klik untuk lihat detail SJ"
                                >
                                  SJ: {wo.suratJalanNumber}
                                </button>
                              ) : (
                                <span className="text-amber-600 font-medium">Belum Ada SJ</span>
                              )}
                            </div>
                          </td>

                          {/* 3. MATERIAL KELUAR */}
                          <td className="py-3 px-3 align-top">
                            <div className="space-y-0.5">
                              {displayMats.slice(0, 2).map((m, idx) => (
                                <div key={idx} className="text-[10.5px] flex items-center justify-between gap-2">
                                  <span className="text-slate-700 truncate" title={m.material}>
                                    • {m.material}
                                  </span>
                                  <span className="font-mono font-bold text-slate-900 shrink-0">
                                    {m.qtyTaken || m.qtyReserved || 0} {m.unit || 'bh'}
                                  </span>
                                </div>
                              ))}
                              {displayMats.length > 2 && (
                                <button
                                  type="button"
                                  onClick={() => setDetailWo(wo)}
                                  className="text-[10px] text-blue-600 hover:underline font-semibold cursor-pointer"
                                >
                                  + {displayMats.length - 2} material lainnya
                                </button>
                              )}
                            </div>
                          </td>

                          {/* 4. NOMOR GI & STATUS POSTING */}
                          <td className="py-3 px-3 align-top bg-blue-50/15">
                            <div className="space-y-1.5">
                              {isGiComplete ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
                                  <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                                  Terposting SAP
                                </span>
                              ) : isGiPartial ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-300">
                                  <Clock className="w-3 h-3 text-amber-700" />
                                  Sebagian ({giSummary.filledCount}/{giSummary.totalCount})
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-600 border border-slate-200">
                                  <Clock className="w-3 h-3 text-slate-400" />
                                  Belum Posting
                                </span>
                              )}

                              <div>
                                {giSummary.totalCount > 1 ? (
                                  <div className="space-y-1">
                                    {giSummary.entries.map((en) => (
                                      <button
                                        key={en.sjNumber}
                                        type="button"
                                        onClick={() => handleOpenEditGi(wo, en.sjNumber)}
                                        className={`w-full text-left px-1.5 py-0.5 rounded border text-[9.5px] flex items-center justify-between gap-1 cursor-pointer ${
                                          en.giNumber
                                            ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                                            : 'bg-amber-50 border-amber-300 text-amber-900'
                                        }`}
                                      >
                                        <span className="font-semibold shrink-0">SJ#{en.idx}</span>
                                        <span className="font-mono font-bold truncate">{en.giNumber || '+ GI'}</span>
                                      </button>
                                    ))}
                                  </div>
                                ) : isGiComplete ? (
                                  <button
                                    type="button"
                                    onClick={() => handleOpenEditGi(wo)}
                                    className="font-mono font-bold text-[10.5px] text-emerald-800 hover:underline cursor-pointer truncate block max-w-full"
                                    title="Klik untuk mengubah Nomor GI"
                                  >
                                    {giSummary.entries[0]?.giNumber || wo.giNumber}
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => handleOpenEditGi(wo)}
                                    className="text-[10px] font-bold text-rose-600 hover:underline cursor-pointer"
                                  >
                                    + Input No. GI
                                  </button>
                                )}
                              </div>
                            </div>
                          </td>

                          {/* 5. AKSI */}
                          <td className="py-3 px-4 text-right align-middle space-y-1.5">
                            <button
                              type="button"
                              onClick={() => setDetailWo(wo)}
                              className="w-full py-1.5 px-2 rounded-lg font-bold text-[10.5px] flex items-center justify-center gap-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 cursor-pointer whitespace-nowrap"
                            >
                              <Eye className="w-3 h-3 shrink-0" />
                              <span>Detail</span>
                            </button>
                            <div className="flex items-center gap-1">
                              {lockedWoIds.has(wo.id) && currentRole !== 'Super Admin' ? (
                                <span
                                  className="flex-1 py-1.5 px-2.5 rounded-lg font-bold text-[10.5px] flex items-center justify-center gap-1 bg-slate-100 text-slate-500 border border-slate-200 cursor-not-allowed whitespace-nowrap"
                                  title="Terkunci karena dokumen Sweeping sudah berstatus DISETUJUI_GUDANG"
                                >
                                  <Lock className="w-3 h-3 shrink-0" />
                                  <span>Terkunci Sweeping</span>
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => handleOpenEditGi(wo)}
                                  className={`flex-1 py-1.5 px-2.5 rounded-lg font-bold text-[10.5px] flex items-center justify-center gap-1 transition shadow-2xs cursor-pointer whitespace-nowrap ${
                                    isGiComplete
                                      ? 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300'
                                      : isGiPartial
                                      ? 'bg-amber-500 hover:bg-amber-600 text-white'
                                      : 'bg-blue-600 hover:bg-blue-700 text-white'
                                  }`}
                                  title={
                                    isGiComplete
                                      ? 'Nomor GI sudah lengkap tersimpan. Klik bila ingin mengubah.'
                                      : isGiPartial
                                      ? `Baru ${giSummary.filledCount} dari ${giSummary.totalCount} Surat Jalan yang memiliki Nomor GI. Klik untuk melengkapi.`
                                      : 'Klik untuk mengisi Nomor Good Issue (GI) SAP'
                                  }
                                >
                                  {isGiComplete ? (
                                    <>
                                      <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0" />
                                      <span>GI Lengkap • Edit</span>
                                    </>
                                  ) : isGiPartial ? (
                                    <>
                                      <Edit3 className="w-3 h-3 shrink-0" />
                                      <span>Lengkapi GI ({giSummary.filledCount}/{giSummary.totalCount})</span>
                                    </>
                                  ) : (
                                    <>
                                      <Edit3 className="w-3 h-3 shrink-0" />
                                      <span>+ Input No. GI</span>
                                    </>
                                  )}
                                </button>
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
              currentPage={safeKeluarPage}
              totalItems={filteredKeluarRows.length}
              itemsPerPage={keluarPageSize}
              onPageChange={setKeluarPage}
              onItemsPerPageChange={setKeluarPageSize}
              pageSizeOptions={[5, 10, 25, 50]}
            />
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* KONTEN TAB 2: BARANG MASUK (RETUR) KE GUDANG */}
      {/* ========================================================================= */}
      {mainTab === 'MASUK' && (
        <div className="space-y-5 animate-in fade-in duration-200">
          {/* KPI Summary Cards Masuk / Retur */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3.5">
            <div
              onClick={() => setSubTabMasuk('ALL')}
              className={`p-4 rounded-2xl border transition cursor-pointer shadow-2xs ${
                subTabMasuk === 'ALL'
                  ? 'bg-indigo-50/90 border-indigo-300 ring-2 ring-indigo-500/20'
                  : 'bg-white border-slate-200 hover:border-slate-300'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-600">Total WO Ada Retur</span>
                <div className="w-7 h-7 rounded-lg bg-indigo-100 text-indigo-700 flex items-center justify-center">
                  <RotateCcw className="w-4 h-4" />
                </div>
              </div>
              <div className="text-2xl font-black text-slate-900 font-mono mt-2">{statsMasuk.total}</div>
              <div className="text-[10px] text-slate-500 mt-1">Total WO dengan pengembalian material</div>
            </div>

            <div
              onClick={() => setSubTabMasuk('MENUNGGU')}
              className={`p-4 rounded-2xl border transition cursor-pointer shadow-2xs ${
                subTabMasuk === 'MENUNGGU'
                  ? 'bg-amber-50/90 border-amber-300 ring-2 ring-amber-500/20'
                  : 'bg-white border-slate-200 hover:border-slate-300'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-amber-800">Menunggu Verifikasi</span>
                <div className="w-7 h-7 rounded-lg bg-amber-100 text-amber-700 flex items-center justify-center">
                  <Clock className="w-4 h-4" />
                </div>
              </div>
              <div className="text-2xl font-black text-amber-800 font-mono mt-2">{statsMasuk.menungguCount}</div>
              <div className="text-[10px] text-amber-700 font-medium mt-1">Perlu dicek fisik oleh Admin Gudang</div>
            </div>

            <div
              onClick={() => setSubTabMasuk('DISETUJUI')}
              className={`p-4 rounded-2xl border transition cursor-pointer shadow-2xs ${
                subTabMasuk === 'DISETUJUI'
                  ? 'bg-emerald-50/90 border-emerald-300 ring-2 ring-emerald-500/20'
                  : 'bg-white border-slate-200 hover:border-slate-300'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-emerald-800">Retur Disetujui</span>
                <div className="w-7 h-7 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center">
                  <CheckCircle2 className="w-4 h-4" />
                </div>
              </div>
              <div className="text-2xl font-black text-emerald-800 font-mono mt-2">{statsMasuk.disetujuiCount}</div>
              <div className="text-[10px] text-emerald-700 font-medium mt-1">Fisik diterima & stok bertambah</div>
            </div>

            <div
              onClick={() => setSubTabMasuk('DITOLAK')}
              className={`p-4 rounded-2xl border transition cursor-pointer shadow-2xs ${
                subTabMasuk === 'DITOLAK'
                  ? 'bg-rose-50/90 border-rose-300 ring-2 ring-rose-500/20'
                  : 'bg-white border-slate-200 hover:border-slate-300'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-rose-800">Retur Ditolak</span>
                <div className="w-7 h-7 rounded-lg bg-rose-100 text-rose-700 flex items-center justify-center">
                  <XCircle className="w-4 h-4" />
                </div>
              </div>
              <div className="text-2xl font-black text-rose-800 font-mono mt-2">{statsMasuk.ditolakCount}</div>
              <div className="text-[10px] text-rose-700 font-medium mt-1">Fisik selisih/ditolak gudang</div>
            </div>
          </div>

          {/* Filter Bar & Sub-Tabs Masuk */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
              <div className="flex items-center gap-1.5 overflow-x-auto">
                <button
                  type="button"
                  onClick={() => setSubTabMasuk('ALL')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition whitespace-nowrap cursor-pointer ${
                    subTabMasuk === 'ALL'
                      ? 'bg-indigo-600 text-white shadow-xs'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  Semua Retur ({statsMasuk.total})
                </button>
                <button
                  type="button"
                  onClick={() => setSubTabMasuk('MENUNGGU')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                    subTabMasuk === 'MENUNGGU'
                      ? 'bg-amber-600 text-white shadow-xs'
                      : 'bg-amber-50 text-amber-800 hover:bg-amber-100 border border-amber-200'
                  }`}
                >
                  <Clock className="w-3.5 h-3.5" />
                  <span>Menunggu Verifikasi ({statsMasuk.menungguCount})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSubTabMasuk('DISETUJUI')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                    subTabMasuk === 'DISETUJUI'
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100 border border-emerald-200'
                  }`}
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Disetujui ({statsMasuk.disetujuiCount})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSubTabMasuk('DITOLAK')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                    subTabMasuk === 'DITOLAK'
                      ? 'bg-rose-600 text-white shadow-xs'
                      : 'bg-rose-50 text-rose-800 hover:bg-rose-100 border border-rose-200'
                  }`}
                >
                  <XCircle className="w-3.5 h-3.5" />
                  <span>Ditolak ({statsMasuk.ditolakCount})</span>
                </button>
              </div>

              <div className="text-[11px] text-slate-500 font-medium">
                Menampilkan <span className="font-bold text-slate-800">{filteredMasukRows.length}</span> dari {statsMasuk.total} transaksi retur
              </div>
            </div>

            {/* Search & Vendor */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="relative md:col-span-2">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Cari No. WO, SPK, Pelanggan, Vendor, No. Slip Retur (TUG-10)..."
                  className="w-full pl-9 pr-8 py-2 text-xs bg-slate-50 border border-slate-300 rounded-xl font-medium text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 focus:bg-white transition"
                />
                {searchTerm && (
                  <button
                    type="button"
                    onClick={() => setSearchTerm('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div>
                <select
                  value={selectedVendor}
                  onChange={(e) => setSelectedVendor(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-xl font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 focus:bg-white transition"
                >
                  <option value="ALL">Semua Vendor Rekanan ({vendorList.length})</option>
                  {vendorList.map((v) => (
                    <option key={v} value={v}>{v}</option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* Tabel Barang Masuk (Retur) — Mobile Cards (< md) + Desktop 5 Kolom (md+) */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            {/* MOBILE CARD VIEW: BARANG MASUK / RETUR (< md) */}
            <div className="md:hidden divide-y divide-slate-100">
              {filteredMasukRows.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-400">
                  <PackagePlus className="w-8 h-8 mx-auto mb-2 opacity-30 text-indigo-500" />
                  Tidak ada data retur material yang sesuai filter.
                </div>
              ) : (
                paginatedMasukRows.map((wo) => {
                  const mats = wo.materials || [];
                  const returnedMats = mats.filter((m) => (m.qtyReturned || 0) > 0);
                  const totalQtyReturned = returnedMats.reduce((sum, m) => sum + (Number(m.qtyReturned) || 0), 0);
                  const isMenungguPengawas = wo.returStatus === 'MENUNGGU_VERIFIKASI_PENGAWAS';
                  const isMenunggu = wo.returStatus === 'MENUNGGU_VERIFIKASI_GUDANG';
                  const isDisetujui = wo.returStatus === 'RETUR_DISETUJUI';
                  const isDitolak = wo.returStatus === 'RETUR_DITOLAK';

                  return (
                    <div key={wo.id} className={`p-3.5 space-y-2.5 ${isMenunggu ? 'bg-amber-50/20' : ''}`}>
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-mono font-bold text-indigo-700 text-xs">{wo.id}</div>
                          <div className="font-bold text-slate-900 text-xs mt-0.5 leading-snug">{wo.customerName}</div>
                          <div className="text-[10.5px] font-semibold text-slate-600 mt-0.5 truncate">{wo.vendor || '—'}</div>
                        </div>
                        <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold border shrink-0 ${
                          isDisetujui
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : isMenunggu
                            ? 'bg-amber-50 text-amber-800 border-amber-300'
                            : isMenungguPengawas
                            ? 'bg-purple-50 text-purple-800 border-purple-200'
                            : isDitolak
                            ? 'bg-rose-50 text-rose-700 border-rose-200'
                            : 'bg-slate-100 text-slate-600 border-slate-200'
                        }`}>
                          {isDisetujui ? 'Disetujui' : isMenunggu ? 'Perlu Verifikasi' : isMenungguPengawas ? 'Tunggu Pengawas' : isDitolak ? 'Ditolak' : 'Nihil'}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                        {wo.slipReturNumber && (
                          <span className="font-mono font-bold text-indigo-900 bg-indigo-50 px-1.5 py-0.5 rounded border border-indigo-200">
                            TUG-10: {wo.slipReturNumber}
                          </span>
                        )}
                        {wo.returGiNumber && (
                          <span className="font-mono font-bold text-emerald-800 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200">
                            GI: {wo.returGiNumber}
                          </span>
                        )}
                        {returnedMats.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setReturMaterialDetailWo(wo)}
                            className="font-bold text-indigo-700 bg-white px-1.5 py-0.5 rounded border border-indigo-200 cursor-pointer"
                          >
                            {returnedMats.length} Item (+{totalQtyReturned})
                          </button>
                        )}
                      </div>

                      <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
                        <button
                          type="button"
                          onClick={() => handleOpenReturModal(wo)}
                          className={`flex-1 py-2 px-3 rounded-lg font-bold text-[11px] flex items-center justify-center gap-1.5 transition cursor-pointer ${
                            isMenunggu && canVerifyRetur
                              ? 'bg-amber-600 hover:bg-amber-700 text-white'
                              : isDisetujui && canVerifyRetur && !wo.returGiNumber
                              ? 'bg-amber-500 hover:bg-amber-600 text-white'
                              : isDisetujui && wo.returGiNumber
                              ? 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300'
                              : 'bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200'
                          }`}
                        >
                          <span>
                            {isMenunggu && canVerifyRetur
                              ? 'Verifikasi & Input GI'
                              : isDisetujui && canVerifyRetur && !wo.returGiNumber
                              ? '+ Input GI Retur'
                              : isDisetujui && wo.returGiNumber
                              ? lockedWoIds.has(wo.id) && currentRole !== 'Super Admin' ? 'Detail (Final)' : 'GI Retur • Edit'
                              : 'Lihat Detail'}
                          </span>
                        </button>
                        {(wo.slipReturNumber || isDisetujui || isMenunggu) && (
                          <button
                            type="button"
                            onClick={() => setPrintTug10Wo(wo)}
                            className="w-9 h-9 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 inline-flex items-center justify-center cursor-pointer shrink-0"
                            title="Cetak Berita Acara Retur (TUG-10)"
                          >
                            <Printer className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* DESKTOP TABLE VIEW (md+) */}
            <div className="hidden md:block w-full overflow-x-auto">
              <table className="w-full min-w-[680px] lg:min-w-0 lg:table-fixed text-left text-xs border-collapse">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase text-[10.5px] font-bold tracking-wider">
                  <tr>
                    <th className="py-3 px-4 w-[25%]">Work Order &amp; Pelanggan</th>
                    <th className="py-3 px-3 w-[23%] bg-indigo-50/40 text-indigo-900">Vendor &amp; Slip TUG-10</th>
                    <th className="py-3 px-3 w-[17%] text-center">Material &amp; Bukti</th>
                    <th className="py-3 px-3 w-[20%] text-center">Status Retur</th>
                    <th className="py-3 px-4 w-[15%] text-center">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredMasukRows.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-12 text-center text-slate-400">
                        <PackagePlus className="w-10 h-10 mx-auto mb-2 opacity-30 text-indigo-500" />
                        <div className="font-semibold text-slate-600">Tidak ada data retur material</div>
                        <div className="text-[11px] text-slate-400 mt-1">Vendor belum mengajukan retur sisa material atau filter tidak cocok.</div>
                      </td>
                    </tr>
                  ) : (
                    paginatedMasukRows.map((wo) => {
                      const mats = wo.materials || [];
                      const returnedMats = mats.filter((m) => (m.qtyReturned || 0) > 0);
                      const totalQtyReturned = returnedMats.reduce((sum, m) => sum + (Number(m.qtyReturned) || 0), 0);
                      const isMenungguPengawas = wo.returStatus === 'MENUNGGU_VERIFIKASI_PENGAWAS';
                      const isMenunggu = wo.returStatus === 'MENUNGGU_VERIFIKASI_GUDANG';
                      const isDisetujui = wo.returStatus === 'RETUR_DISETUJUI';
                      const isDitolak = wo.returStatus === 'RETUR_DITOLAK';
                      const photos = wo.slipReturPhotos || [];

                      const catBadgeCls =
                        wo.category === 'WO Paket 1'
                          ? 'bg-amber-50 text-amber-800 border-amber-200'
                          : wo.category === 'WO Paket 2'
                          ? 'bg-blue-50 text-blue-800 border-blue-200'
                          : wo.category === 'WO Tiang'
                          ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                          : 'bg-slate-100 text-slate-700 border-slate-200';

                      return (
                        <tr
                          key={wo.id}
                          className={`hover:bg-slate-50/70 transition-colors ${
                            isMenunggu ? 'bg-amber-50/20' : ''
                          }`}
                        >
                          {/* 1. WO & PELANGGAN */}
                          <td className="py-3 px-4 align-middle">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-mono font-bold text-indigo-700 text-xs">{wo.id}</span>
                              <span className={`text-[9.5px] px-1.5 py-0.5 rounded font-bold border ${catBadgeCls}`}>
                                {wo.category === 'WO Paket 1' ? 'Paket 1' : wo.category === 'WO Paket 2' ? 'Paket 2' : 'Tiang'}
                              </span>
                            </div>
                            <div className="font-bold text-slate-900 leading-snug text-xs mt-1 whitespace-normal break-words" title={wo.customerName}>
                              {wo.customerName}
                            </div>
                            {wo.location && (
                              <div className="text-[10px] text-slate-400 mt-0.5 whitespace-normal break-words leading-snug" title={wo.location}>
                                {wo.location}
                              </div>
                            )}
                          </td>

                          {/* 2. VENDOR & SLIP TUG-10 */}
                          <td className="py-3 px-3 align-middle bg-indigo-50/15">
                            <div className="text-xs font-bold text-slate-800 flex items-center gap-1 truncate" title={wo.vendor}>
                              <Building2 className="w-3.5 h-3.5 text-purple-600 shrink-0" />
                              <span className="truncate">{wo.vendor || '—'}</span>
                            </div>
                            <div className="mt-1 space-y-1">
                              {wo.slipReturNumber ? (
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="font-mono text-[10.5px] font-bold text-indigo-900 bg-white px-1.5 py-0.5 rounded border border-indigo-200 truncate">
                                    {wo.slipReturNumber}
                                  </span>
                                  {wo.returGiNumber && (
                                    <span className="font-mono text-[9.5px] font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded">
                                      GI: {wo.returGiNumber}
                                    </span>
                                  )}
                                </div>
                              ) : (
                                <span className="text-amber-700 text-[10px] font-semibold">Belum Ada Slip TUG-10</span>
                              )}
                            </div>
                          </td>

                          {/* 3. MATERIAL RETUR & FOTO */}
                          <td className="py-3 px-3 text-center align-middle">
                            <div className="flex flex-col items-center gap-1">
                              {returnedMats.length === 0 ? (
                                <span className="text-slate-400 italic text-[10.5px]">Nihil retur</span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setReturMaterialDetailWo(wo)}
                                  className="px-2.5 py-1 rounded-lg border border-indigo-200 bg-indigo-50/70 hover:bg-indigo-100 text-indigo-800 text-[10.5px] font-bold cursor-pointer inline-flex items-center gap-1 transition"
                                  title={`Lihat rincian ${returnedMats.length} material retur`}
                                >
                                  <Boxes className="w-3.5 h-3.5" />
                                  <span>{returnedMats.length} Item (+{totalQtyReturned})</span>
                                </button>
                              )}
                              {photos.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() => setViewPhoto({ url: photos[0], title: `Foto Retur WO ${wo.id} (${wo.slipReturNumber || 'TUG-10'})` })}
                                  className="text-[10px] font-semibold text-indigo-600 hover:underline inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Camera className="w-3 h-3" />
                                  <span>{photos.length} Foto Bukti</span>
                                </button>
                              )}
                            </div>
                          </td>

                          {/* 7. STATUS RETUR GUDANG & KETERANGAN */}
                          <td className="py-3.5 px-3.5 text-center align-middle">
                            <div className="inline-flex flex-col items-center gap-1">
                              {isMenungguPengawas && (
                                <>
                                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10.5px] font-bold bg-purple-50 text-purple-800 border border-purple-300 shadow-2xs whitespace-nowrap">
                                    <span className="w-1.5 h-1.5 rounded-full bg-purple-500" />
                                    <span>Menunggu Pengawas</span>
                                  </span>
                                  <span className="text-[10px] text-purple-700/90 leading-tight max-w-[165px]">
                                    Menunggu pengesahan Pengawas Lapangan
                                  </span>
                                </>
                              )}
                              {isMenunggu && (
                                <>
                                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10.5px] font-bold bg-amber-50 text-amber-800 border border-amber-300 shadow-2xs whitespace-nowrap">
                                    <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                                    <span>Menunggu Verifikasi</span>
                                  </span>
                                  <span className="text-[10px] text-amber-700/90 leading-tight max-w-[165px]">
                                    Disahkan Pengawas • Siap cek gudang
                                  </span>
                                </>
                              )}
                              {isDisetujui && (
                                <>
                                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10.5px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-300 shadow-2xs whitespace-nowrap">
                                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                                    <span>Retur Disetujui</span>
                                  </span>
                                  <span className="text-[10px] text-slate-500 leading-tight">
                                    {wo.returApprovedBy ? `Oleh: ${wo.returApprovedBy}` : 'Stok fisik bertambah'}
                                    {wo.returApprovedAt ? ` • ${wo.returApprovedAt}` : ''}
                                  </span>
                                </>
                              )}
                              {isDitolak && (
                                <>
                                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10.5px] font-bold bg-rose-50 text-rose-800 border border-rose-300 shadow-2xs whitespace-nowrap">
                                    <XCircle className="w-3.5 h-3.5 text-rose-600" />
                                    <span>Retur Ditolak</span>
                                  </span>
                                  {wo.returRejectionReason && (
                                    <span
                                      className="text-[10px] text-rose-600 italic line-clamp-2 max-w-[165px]"
                                      title={wo.returRejectionReason}
                                    >
                                      &ldquo;{wo.returRejectionReason}&rdquo;
                                    </span>
                                  )}
                                </>
                              )}
                              {!isMenungguPengawas && !isMenunggu && !isDisetujui && !isDitolak && (
                                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 text-slate-600 border border-slate-200">
                                  Draft / Nihil
                                </span>
                              )}
                            </div>
                          </td>

                          {/* 8. AKSI */}
                          <td className="py-3.5 px-3 text-center align-middle">
                            <div className="flex items-center gap-1 justify-center">
                              <button
                                type="button"
                                onClick={() => handleOpenReturModal(wo)}
                                className={`flex-1 py-2 px-3 rounded-xl font-bold text-[11px] flex items-center justify-center gap-1.5 transition shadow-2xs cursor-pointer whitespace-nowrap ${
                                  isMenunggu && canVerifyRetur
                                    ? 'bg-amber-600 hover:bg-amber-700 text-white shadow-amber-600/20'
                                    : isDisetujui && canVerifyRetur && !wo.returGiNumber
                                    ? 'bg-amber-500 hover:bg-amber-600 text-white'
                                    : isDisetujui && wo.returGiNumber
                                    ? 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300'
                                    : 'bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200'
                                }`}
                              >
                                {isDisetujui && wo.returGiNumber ? (
                                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                                ) : isMenunggu || (isDisetujui && !wo.returGiNumber) ? (
                                  <Edit3 className="w-3.5 h-3.5 shrink-0" />
                                ) : (
                                  <Eye className="w-3.5 h-3.5 shrink-0" />
                                )}
                                <span>
                                  {isMenunggu && canVerifyRetur
                                    ? 'Verifikasi & GI'
                                    : isDisetujui && canVerifyRetur && !wo.returGiNumber
                                    ? '+ Input GI Retur'
                                    : isDisetujui && wo.returGiNumber
                                    ? lockedWoIds.has(wo.id) && currentRole !== 'Super Admin' ? 'Detail (Final)' : 'GI Retur • Edit'
                                    : 'Detail'}
                                </span>
                              </button>
                              {(wo.slipReturNumber || isDisetujui || isMenunggu) && (
                                <button
                                  type="button"
                                  onClick={() => setPrintTug10Wo(wo)}
                                  className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 cursor-pointer shrink-0"
                                  title="Cetak Berita Acara Serah Terima Retur (TUG-10)"
                                >
                                  <Printer className="w-3.5 h-3.5" />
                                </button>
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
              currentPage={safeMasukPage}
              totalItems={filteredMasukRows.length}
              itemsPerPage={masukPageSize}
              onPageChange={setMasukPage}
              onItemsPerPageChange={setMasukPageSize}
              pageSizeOptions={[5, 10, 25, 50]}
            />
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 1: INPUT / EDIT GOOD ISSUE (GI) SAP (BARANG KELUAR) */}
      {/* ========================================================================= */}
      {editingWo && (() => {
        const modalSummary = getWoGiSummary(editingWo);
        const activeEntry =
          modalSummary.entries.find((e) => e.sjNumber === selectedGiSjId) || modalSummary.entries[0];
        const existingSavedGi = activeEntry ? activeEntry.giNumber : (editingWo.giNumber || '').trim();
        const hasTypedGi = Boolean(giNumberInput.trim());

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150">
            <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl border border-slate-200 overflow-hidden">
              {/* Modal Header */}
              <div className="p-4 bg-gradient-to-r from-blue-900 to-indigo-900 text-white flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Database className="w-4 h-4 text-blue-300" />
                  <div>
                    <h3 className="text-sm font-bold">
                      {existingSavedGi ? 'Edit Nomor Good Issue (GI) SAP' : 'Input Nomor Good Issue (GI) SAP'}
                    </h3>
                    <p className="text-[10.5px] text-blue-200">
                      Otomatis tersambung ke kolom NOMOR TUG-9 pada Sweeping Material
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingWo(null)}
                  className="p-1 rounded-lg text-white/70 hover:text-white hover:bg-white/10 transition cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Modal Form */}
              <form onSubmit={handleSaveGi} className="p-5 space-y-4">
                <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500 font-medium">Nomor WO:</span>
                    <span className="font-mono font-bold text-blue-700">{editingWo.id}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500 font-medium">Pelanggan:</span>
                    <span className="font-bold text-slate-800 text-right truncate max-w-[200px]" title={editingWo.customerName}>
                      {editingWo.customerName}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500 font-medium">Rekanan Vendor:</span>
                    <span className="font-semibold text-slate-700">{editingWo.vendor}</span>
                  </div>
                  {editingWo.reservationNumber && (
                    <div className="flex items-center justify-between border-t border-slate-200 pt-1">
                      <span className="text-slate-500 font-medium">No. Reservasi ERP:</span>
                      <span className="font-mono font-semibold text-slate-800">{editingWo.reservationNumber}</span>
                    </div>
                  )}
                  {modalSummary.totalCount <= 1 && (activeEntry?.sjNumber || editingWo.suratJalanNumber) && (
                    <div className="flex items-center justify-between">
                      <span className="text-slate-500 font-medium">No. Surat Jalan (TUG-9):</span>
                      <span className="font-mono font-semibold text-blue-700">
                        {activeEntry?.sjNumber || editingWo.suratJalanNumber}
                      </span>
                    </div>
                  )}
                </div>

                {/* Pilihan Kartu Surat Jalan HANYA muncul jika WO punya > 1 Surat Jalan (Pengambilan Bertahap) */}
                {modalSummary.totalCount > 1 && (
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="text-xs font-bold text-slate-800">
                        Pilih Tahap Surat Jalan (TUG-9)
                      </label>
                      <span className="text-[10px] font-bold text-slate-500">
                        Terisi {modalSummary.filledCount}/{modalSummary.totalCount} SJ
                      </span>
                    </div>
                    <div className="grid grid-cols-1 gap-1.5">
                      {modalSummary.entries.map((en) => {
                        const isSelected = en.sjNumber === (activeEntry?.sjNumber || selectedGiSjId);
                        return (
                          <button
                            key={en.sjNumber}
                            type="button"
                            onClick={() => {
                              setSelectedGiSjId(en.sjNumber);
                              setGiNumberInput(en.giNumber || '');
                            }}
                            className={`w-full p-2.5 rounded-xl border text-left transition flex items-center justify-between gap-2 cursor-pointer ${
                              isSelected
                                ? 'bg-blue-50 border-blue-500 ring-2 ring-blue-500/15'
                                : 'bg-white hover:bg-slate-50 border-slate-200'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="text-[11px] font-bold text-slate-900 flex items-center gap-1.5">
                                <span className="px-1.5 py-0.2 rounded bg-slate-200/80 text-slate-700 text-[9.5px]">
                                  Tahap {en.idx}
                                </span>
                                <span className="font-mono truncate">{en.sjNumber}</span>
                              </div>
                              {en.itemCount > 0 && (
                                <div className="text-[10px] text-slate-500 mt-0.5">
                                  {en.itemCount} jenis material diambil ({en.channel})
                                </div>
                              )}
                            </div>
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 border ${
                                en.giNumber
                                  ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                                  : 'bg-amber-50 text-amber-800 border-amber-300'
                              }`}
                            >
                              {en.giNumber ? `✓ GI: ${en.giNumber}` : '⚠️ Belum GI'}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Input Nomor GI */}
                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1">
                    Nomor Good Issue (GI) SAP {modalSummary.totalCount > 1 && activeEntry ? `— Tahap ${activeEntry.idx}` : ''}{' '}
                    <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <Database className="w-4 h-4 text-blue-600 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      autoFocus
                      value={giNumberInput}
                      onChange={(e) => setGiNumberInput(e.target.value)}
                      placeholder="Ketik nomor dokumen GI SAP, misal: 4900123456"
                      className="w-full pl-9 pr-3 py-2.5 text-xs bg-white border border-slate-300 rounded-xl font-mono font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 shadow-2xs"
                    />
                  </div>
                  {hasTypedGi ? (
                    <div className="mt-1.5 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-[10.5px] font-semibold text-emerald-800">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      <span>Status otomatis: Terposting SAP • Siap tampil di Sweeping Material</span>
                    </div>
                  ) : (
                    <p className="text-[10.5px] text-slate-500 mt-1">
                      Masukkan nomor dokumen pengeluaran barang dari SAP ERP. Kosongkan hanya bila GI belum terbit.
                    </p>
                  )}
                </div>

                {/* Catatan (Opsional & Ringkas) */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Catatan Gudang <span className="font-normal text-slate-400">(Opsional)</span>
                  </label>
                  <textarea
                    value={giCatatanInput}
                    onChange={(e) => setGiCatatanInput(e.target.value)}
                    placeholder="Contoh: Sesuai bukti pengeluaran gudang UP3..."
                    rows={2}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-xl font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 shadow-2xs resize-none"
                  />
                </div>

                {/* Action Buttons */}
                <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-200">
                  <button
                    type="button"
                    onClick={() => setEditingWo(null)}
                    className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl transition cursor-pointer"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    className={`px-5 py-2 text-xs font-bold rounded-xl shadow-xs transition flex items-center gap-1.5 cursor-pointer ${
                      hasTypedGi
                        ? 'text-white bg-emerald-600 hover:bg-emerald-700'
                        : 'text-slate-700 bg-slate-200 hover:bg-slate-300'
                    }`}
                  >
                    <Check className="w-4 h-4" />
                    <span>
                      {hasTypedGi
                        ? existingSavedGi
                          ? 'Perbarui Nomor GI'
                          : 'Simpan Nomor GI'
                        : 'Simpan Catatan Saja'}
                    </span>
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}

      {/* ========================================================================= */}
      {/* MODAL 2: VERIFIKASI / DETAIL RETUR GUDANG (BARANG MASUK) */}
      {/* ========================================================================= */}
      {returModalWo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl max-w-2xl w-full shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[90vh]">
            {/* Modal Header */}
            <div className="p-4 bg-gradient-to-r from-indigo-900 to-slate-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <PackagePlus className="w-5 h-5 text-indigo-300" />
                <div>
                  <h3 className="text-sm font-bold">Verifikasi Penerimaan Retur Material</h3>
                  <p className="text-[11px] text-slate-300">Pengecekan fisik material sisa proyek & dokumen Slip Retur TUG-10</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setReturModalWo(null)}
                className="p-1 rounded-lg text-white/70 hover:text-white hover:bg-white/10 transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Modal Content */}
            <div className="p-5 space-y-4 overflow-y-auto flex-1">
              {/* Header Info Card */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 bg-slate-50 p-3.5 rounded-xl border border-slate-200 text-xs">
                <div>
                  <div className="text-[10px] text-slate-400 font-bold uppercase">Nomor WO</div>
                  <div className="font-mono font-bold text-indigo-700 mt-0.5">{returModalWo.id}</div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-400 font-bold uppercase">Pelanggan</div>
                  <div className="font-semibold text-slate-800 truncate mt-0.5" title={returModalWo.customerName}>
                    {returModalWo.customerName}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-400 font-bold uppercase">Vendor Rekanan</div>
                  <div className="font-semibold text-slate-800 truncate mt-0.5" title={returModalWo.vendor}>
                    {returModalWo.vendor || '—'}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-400 font-bold uppercase">No. Slip TUG-10</div>
                  <div className="font-mono font-bold text-slate-900 truncate mt-0.5">
                    {returModalWo.slipReturNumber || '—'}
                  </div>
                </div>
              </div>

              {/* Status Banner */}
              <div className={`p-3 rounded-xl border flex items-center justify-between text-xs ${
                returModalWo.returStatus === 'RETUR_DISETUJUI'
                  ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                  : returModalWo.returStatus === 'RETUR_DITOLAK'
                  ? 'bg-rose-50 border-rose-300 text-rose-900'
                  : 'bg-amber-50 border-amber-300 text-amber-900'
              }`}>
                <div className="flex items-center gap-2">
                  {returModalWo.returStatus === 'RETUR_DISETUJUI' && <CheckCircle2 className="w-4 h-4 text-emerald-600" />}
                  {returModalWo.returStatus === 'RETUR_DITOLAK' && <XCircle className="w-4 h-4 text-rose-600" />}
                  {returModalWo.returStatus === 'MENUNGGU_VERIFIKASI_PENGAWAS' && <Clock className="w-4 h-4 text-purple-600" />}
                  {returModalWo.returStatus === 'MENUNGGU_VERIFIKASI_GUDANG' && <Clock className="w-4 h-4 text-amber-600" />}
                  <span className="font-bold">
                    {returModalWo.returStatus === 'RETUR_DISETUJUI' && 'Penerimaan Retur Telah Disetujui (Stok Fisik Bertambah)'}
                    {returModalWo.returStatus === 'RETUR_DITOLAK' && 'Pengajuan Retur Ditolak oleh Gudang'}
                    {returModalWo.returStatus === 'MENUNGGU_VERIFIKASI_PENGAWAS' && 'Menunggu Pengesahan Realisasi oleh Pengawas Lapangan sebelum Diterima Gudang'}
                    {returModalWo.returStatus === 'MENUNGGU_VERIFIKASI_GUDANG' && 'Disahkan Pengawas • Menunggu Verifikasi Fisik Petugas Gudang'}
                  </span>
                </div>
                {returModalWo.returApprovedBy && (
                  <span className="text-[10px] font-semibold text-slate-500">
                    Oleh: {returModalWo.returApprovedBy}
                  </span>
                )}
              </div>

              {/* Tabel Material yang Diretur */}
              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <div className="bg-slate-100 px-3.5 py-2 text-xs font-bold text-slate-700 flex items-center justify-between border-b border-slate-200">
                  <div className="flex items-center gap-1.5">
                    <Boxes className="w-4 h-4 text-indigo-600" />
                    <span>Daftar Rincian Material yang Dikembalikan (Retur)</span>
                  </div>
                  <span className="text-[10px] font-semibold text-slate-500">
                    Total: {(returModalWo.materials || []).filter((m) => (m.qtyReturned || 0) > 0).length} item
                  </span>
                </div>
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 text-[10px] uppercase font-bold">
                    <tr>
                      <th className="py-2 px-3">Nama Material</th>
                      <th className="py-2 px-3 text-center">Keluar Awal</th>
                      <th className="py-2 px-3 text-center">Terpasang</th>
                      <th className="py-2 px-3 text-center bg-indigo-50/60 text-indigo-900 font-black">Laporan Retur</th>
                      <th className="py-2 px-3 text-center bg-emerald-50/60 text-emerald-900 font-black">Layak Masuk Gudang</th>
                      <th className="py-2 px-3">Kondisi Fisik</th>
                      <th className="py-2 px-3 text-center">Satuan</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {((returModalWo.materials || []).filter((m) => (m.qtyReturned || 0) > 0)).map((m, idx) => {
                      const reportedRet = Number(m.qtyReturned) || 0;
                      const dec = returDecisions[m.material] || {
                        qtyAccepted: m.qtyReturnedAccepted !== undefined ? m.qtyReturnedAccepted : reportedRet,
                        conditionNote: m.returConditionNote || 'Baik / Lengkap',
                      };
                      const canEditQty = returModalWo.returStatus === 'MENUNGGU_VERIFIKASI_GUDANG' && canVerifyRetur;
                      return (
                        <tr key={idx} className="hover:bg-slate-50/60">
                          <td className="py-2.5 px-3 font-semibold text-slate-800">
                            {m.material}
                            {m.kode && <div className="text-[9.5px] font-mono text-slate-400">{m.kode}</div>}
                          </td>
                          <td className="py-2.5 px-3 text-center font-mono text-slate-600">
                            {m.qtyTaken || m.qtyAllocated || 0}
                          </td>
                          <td className="py-2.5 px-3 text-center font-mono text-slate-600">
                            {m.qtyInstalled || 0}
                          </td>
                          <td className="py-2.5 px-3 text-center font-mono font-bold text-indigo-900 bg-indigo-50/40">
                            <span className="inline-block px-2 py-0.5 rounded-md bg-indigo-100 text-indigo-800 border border-indigo-200">
                              +{reportedRet}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-center bg-emerald-50/30">
                            {canEditQty ? (
                              <input
                                type="number"
                                min={0}
                                max={reportedRet}
                                step="any"
                                value={dec.qtyAccepted}
                                onChange={(e) => {
                                  const raw = parseFloat(e.target.value);
                                  const val = Number.isFinite(raw) ? Math.max(0, Math.min(reportedRet, raw)) : 0;
                                  setReturDecisions((prev) => ({
                                    ...prev,
                                    [m.material]: { ...dec, qtyAccepted: val },
                                  }));
                                }}
                                className="w-20 px-2 py-1 text-center font-mono font-bold text-emerald-900 bg-white border border-emerald-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                              />
                            ) : (
                              <span className="inline-block px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 border border-emerald-200 font-mono font-bold">
                                +{m.qtyReturnedAccepted !== undefined ? m.qtyReturnedAccepted : reportedRet}
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3">
                            {canEditQty ? (
                              <input
                                type="text"
                                value={dec.conditionNote}
                                onChange={(e) =>
                                  setReturDecisions((prev) => ({
                                    ...prev,
                                    [m.material]: { ...dec, conditionNote: e.target.value },
                                  }))
                                }
                                placeholder="Baik / Rusak / Selisih..."
                                className="w-full min-w-[130px] px-2 py-1 text-[11px] bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-indigo-500"
                              />
                            ) : (
                              <span className="text-[11px] text-slate-600">{m.returConditionNote || 'Baik / Lengkap'}</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-center text-slate-500">
                            {m.unit || 'bh'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Bukti Foto Retur */}
              {(returModalWo.slipReturPhotos || []).length > 0 && (
                <div>
                  <div className="text-xs font-bold text-slate-700 mb-2 flex items-center gap-1.5">
                    <Camera className="w-4 h-4 text-indigo-600" />
                    <span>Foto Bukti Fisik Material & Dokumen TUG-10</span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {returModalWo.slipReturPhotos?.map((photo, i) => (
                      <div
                        key={i}
                        onClick={() => setViewPhoto({ url: photo, title: `Bukti Foto ${i + 1} - WO ${returModalWo.id}` })}
                        className="relative group border border-slate-200 rounded-xl overflow-hidden aspect-video bg-slate-100 cursor-pointer hover:border-indigo-400 transition"
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={photo} alt={`Foto ${i + 1}`} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200" />
                        <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity text-white text-[10px] font-bold gap-1">
                          <Eye className="w-3.5 h-3.5" />
                          <span>Perbesar</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Input Nomor Good Issue (GI) Retur & Catatan Admin Gudang */}
              {(returModalWo.returStatus === 'MENUNGGU_VERIFIKASI_GUDANG' || returModalWo.returStatus === 'RETUR_DISETUJUI') && canVerifyRetur && (() => {
                const isSapReturModal = (returModalWo.materials || []).some((m) => {
                  if ((m.qtyReturned || 0) <= 0) return false;
                  if (m.qtyTakenSap !== undefined) return m.qtyTakenSap > 0;
                  return m.stockType !== 'NON_STOK';
                });
                const isLockedBySweeping = lockedWoIds.has(returModalWo.id) && currentRole !== 'Super Admin';
                return (
                <div className="space-y-3 pt-2 border-t border-slate-200">
                  {!isRejecting ? (
                    <>
                      <div>
                        <label className="block text-xs font-bold text-slate-800 mb-1">
                          Nomor Good Issue (GI) Pengembalian / Retur SAP{' '}
                          {isSapReturModal ? (
                            <span className="text-rose-500">*</span>
                          ) : (
                            <span className="text-slate-400 font-normal">(Opsional — Retur Non-SAP / Tiang)</span>
                          )}
                        </label>
                        <input
                          type="text"
                          disabled={isLockedBySweeping}
                          value={returGiInput}
                          onChange={(e) => setReturGiInput(e.target.value)}
                          placeholder="Contoh: 4901283910 (akan tampil di kolom NOMOR TUG-10 Sweeping Material)"
                          className="w-full px-3 py-2 text-xs font-mono font-bold bg-white border border-indigo-300 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600 disabled:bg-slate-100 disabled:text-slate-500"
                        />
                        {isLockedBySweeping ? (
                          <p className="text-[10.5px] text-amber-700 font-semibold mt-1 flex items-center gap-1">
                            <Lock className="w-3 h-3" /> Nomor GI Retur terkunci karena dokumen Sweeping sudah berstatus DISETUJUI_GUDANG.
                          </p>
                        ) : (
                          <p className="text-[10.5px] text-slate-500 mt-1">
                            Nomor GI ini otomatis masuk ke kolom <b>MATERIAL DIKEMBALIKAN → NOMOR</b> pada dokumen resmi <b>Sweeping Material</b>.
                          </p>
                        )}
                      </div>
                      {returModalWo.returStatus === 'MENUNGGU_VERIFIKASI_GUDANG' && (
                        <div>
                          <label className="block text-xs font-bold text-slate-700 mb-1">
                            Catatan Persetujuan Gudang (Opsional)
                          </label>
                          <textarea
                            value={returActionNotes}
                            onChange={(e) => setReturActionNotes(e.target.value)}
                            placeholder="Contoh: Fisik material lengkap sesuai TUG-10 dan telah disimpan di rak gudang B-04."
                            rows={2}
                            className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-xl font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 focus:bg-white resize-none"
                          />
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl space-y-2">
                      <label className="block text-xs font-bold text-rose-800">
                        Alasan Penolakan Retur Material <span className="text-rose-500">*</span>
                      </label>
                      <textarea
                        value={rejectReason}
                        onChange={(e) => setRejectReason(e.target.value)}
                        placeholder="Sebutkan alasan penolakan (misal: jumlah fisik tiang selisih 1 batang, kabel rusak tidak dapat diterima, dll)..."
                        rows={2}
                        className="w-full px-3 py-2 text-xs bg-white border border-rose-300 rounded-xl font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-500 resize-none"
                      />
                    </div>
                  )}
                </div>
                );
              })()}
            </div>

            {/* Modal Actions Footer */}
            <div className="p-4 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setReturModalWo(null)}
                className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-200 rounded-xl transition cursor-pointer"
              >
                Tutup
              </button>

              {returModalWo.returStatus === 'RETUR_DISETUJUI' && canVerifyRetur && (
                <button
                  type="button"
                  onClick={handleSaveReturGiOnly}
                  className="px-5 py-2 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl shadow-xs transition flex items-center gap-1.5 cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Simpan Nomor GI Retur</span>
                </button>
              )}

              {returModalWo.returStatus === 'MENUNGGU_VERIFIKASI_GUDANG' && canVerifyRetur && (
                <div className="flex items-center gap-2">
                  {!isRejecting ? (
                    <>
                      <button
                        type="button"
                        onClick={() => setIsRejecting(true)}
                        className="px-4 py-2 text-xs font-bold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-xl transition flex items-center gap-1.5 cursor-pointer"
                      >
                        <XCircle className="w-4 h-4" />
                        <span>Tolak Retur</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleApproveRetur}
                        className="px-5 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl shadow-xs transition flex items-center gap-1.5 cursor-pointer"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        <span>Terima Retur & Tambah Stok Fisik</span>
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => setIsRejecting(false)}
                        className="px-3 py-2 text-xs font-bold text-slate-600 hover:bg-slate-200 rounded-xl transition cursor-pointer"
                      >
                        Kembali
                      </button>
                      <button
                        type="button"
                        onClick={handleRejectRetur}
                        className="px-5 py-2 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-xl shadow-xs transition flex items-center gap-1.5 cursor-pointer"
                      >
                        <XCircle className="w-4 h-4" />
                        <span>Konfirmasi Penolakan</span>
                      </button>
                    </>
                  )}
                </div>
              )}
              {returModalWo.returStatus === 'RETUR_DISETUJUI' && canVerifyRetur && (
                <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200">
                  <button
                    type="button"
                    onClick={() => setPrintTug10Wo(returModalWo)}
                    className="px-4 py-2 text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-xl transition flex items-center gap-1.5 cursor-pointer"
                  >
                    <Printer className="w-4 h-4" />
                    <span>Cetak TUG-10</span>
                  </button>
                  {!(lockedWoIds.has(returModalWo.id) && currentRole !== 'Super Admin') && (
                    <button
                      type="button"
                      onClick={handleSaveReturGiOnly}
                      className="px-4 py-2 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl shadow-xs transition cursor-pointer"
                    >
                      Simpan GI Retur
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 2B: DETAIL MATERIAL MASUK (RETUR TUG-10) */}
      {/* ========================================================================= */}
      {returMaterialDetailWo && (() => {
        const retMats = (returMaterialDetailWo.materials || []).filter((m) => (m.qtyReturned || 0) > 0);
        const totalRetVol = retMats.reduce((sum, m) => sum + (Number(m.qtyReturned) || 0), 0);
        const isPendingVerif = returMaterialDetailWo.returStatus === 'MENUNGGU_VERIFIKASI_GUDANG';

        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs"
            onClick={() => setReturMaterialDetailWo(null)}
          >
            <div
              className="bg-white rounded-2xl max-w-2xl w-full shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[88vh]"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Header */}
              <div className="px-5 py-4 bg-gradient-to-r from-indigo-900 to-slate-900 text-white flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-indigo-500/25 border border-indigo-400/30 flex items-center justify-center shrink-0">
                    <Boxes className="w-5 h-5 text-indigo-200" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold truncate">
                      Detail Material Retur &middot; {returMaterialDetailWo.id}
                    </h3>
                    <p className="text-[11px] text-slate-300 truncate">
                      {returMaterialDetailWo.customerName} · {returMaterialDetailWo.vendor || '—'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setReturMaterialDetailWo(null)}
                  className="p-1.5 rounded-lg text-white/70 hover:text-white hover:bg-white/10 transition cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Body */}
              <div className="p-5 overflow-y-auto space-y-4 text-xs">
                {/* 3 Kartu Ringkasan */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div className="p-3 rounded-xl bg-indigo-50/70 border border-indigo-200">
                    <div className="text-[10px] font-bold uppercase text-indigo-700">No. Slip TUG-10</div>
                    <div className="font-mono font-bold text-indigo-950 text-xs mt-1 truncate" title={returMaterialDetailWo.slipReturNumber || '-'}>
                      {returMaterialDetailWo.slipReturNumber || '—'}
                    </div>
                    {returMaterialDetailWo.slipReturDate && (
                      <div className="text-[10px] text-slate-500 mt-0.5">{returMaterialDetailWo.slipReturDate}</div>
                    )}
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-center">
                    <div className="text-[10px] font-bold uppercase text-slate-500">Jenis Material</div>
                    <div className="text-lg font-black font-mono text-slate-900 mt-0.5">{retMats.length}</div>
                    <div className="text-[10px] text-slate-500">Item diretur</div>
                  </div>
                  <div className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-200 text-center">
                    <div className="text-[10px] font-bold uppercase text-emerald-700">Total Volume Masuk</div>
                    <div className="text-lg font-black font-mono text-emerald-800 mt-0.5">+{totalRetVol}</div>
                    <div className="text-[10px] text-emerald-700">Total satuan</div>
                  </div>
                </div>

                {/* Tabel Rincian Material Retur */}
                <div className="border-2 border-slate-300 rounded-xl overflow-hidden">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-slate-100 border-b-2 border-slate-400 text-slate-700 text-[10px] uppercase font-bold">
                      <tr className="divide-x divide-slate-300">
                        <th className="py-2.5 px-2.5 text-center w-9">No</th>
                        <th className="py-2.5 px-3">Nama & Kode Material</th>
                        <th className="py-2.5 px-2.5 text-center whitespace-nowrap">Diambil</th>
                        <th className="py-2.5 px-2.5 text-center whitespace-nowrap">Terpasang</th>
                        <th className="py-2.5 px-3 text-center whitespace-nowrap bg-indigo-50 text-indigo-900">Diretur</th>
                        <th className="py-2.5 px-2.5 text-center whitespace-nowrap">Sat</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-300">
                      {retMats.map((m, idx) => (
                        <tr key={idx} className="hover:bg-slate-50/80 divide-x divide-slate-200">
                          <td className="py-2.5 px-2.5 text-center font-mono text-slate-500">{idx + 1}</td>
                          <td className="py-2.5 px-3">
                            <div className="font-semibold text-slate-900 leading-snug">{m.material}</div>
                            {m.kode && (
                              <div className="text-[10px] font-mono text-slate-500 mt-0.5">Kode: {m.kode}</div>
                            )}
                          </td>
                          <td className="py-2.5 px-2.5 text-center font-mono text-slate-600">
                            {m.qtyTaken || m.qtyAllocated || 0}
                          </td>
                          <td className="py-2.5 px-2.5 text-center font-mono text-slate-600">
                            {m.qtyInstalled || 0}
                          </td>
                          <td className="py-2.5 px-3 text-center font-mono font-black bg-indigo-50/50">
                            <span className="inline-block px-2 py-0.5 rounded-md bg-indigo-100 text-indigo-900 border border-indigo-300">
                              +{m.qtyReturned}
                            </span>
                          </td>
                          <td className="py-2.5 px-2.5 text-center text-slate-600 font-medium">
                            {m.unit || 'bh'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Footer */}
              <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setReturMaterialDetailWo(null)}
                  className="px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-xs font-bold transition cursor-pointer"
                >
                  Tutup
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const target = returMaterialDetailWo;
                    setReturMaterialDetailWo(null);
                    handleOpenReturModal(target);
                  }}
                  className={`px-4 py-2 rounded-xl text-white text-xs font-bold transition shadow-xs flex items-center gap-1.5 cursor-pointer ${
                    isPendingVerif && canVerifyRetur
                      ? 'bg-amber-600 hover:bg-amber-700'
                      : 'bg-indigo-600 hover:bg-indigo-700'
                  }`}
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>{isPendingVerif && canVerifyRetur ? 'Lanjut Verifikasi Gudang' : 'Lihat Foto & Detail Lengkap'}</span>
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* ========================================================================= */}

      {/* MODAL: DETAIL BARANG KELUAR (REKAP PER SURAT JALAN & MULTI-SJ) */}
      {detailWo && (() => {
        const rawSjList = detailWo.suratJalanList && detailWo.suratJalanList.length > 0
          ? detailWo.suratJalanList
          : detailWo.suratJalanNumber
          ? [{
              suratJalanNumber: detailWo.suratJalanNumber,
              suratJalanDate: detailWo.suratJalanDate || '',
              reservationNumber: detailWo.reservationNumber,
              giNumber: detailWo.giNumber,
              photos: detailWo.suratJalanPhotos || (detailWo.suratJalanPhoto ? [detailWo.suratJalanPhoto] : []),
              status: detailWo.sjVerificationStatus,
            } as NonNullable<WorkOrderRecord['suratJalanList']>[number]]
          : [];

        // Urutkan kronologis (SJ pertama diambil = SJ #1, SJ terbaru = SJ #N)
        // suratJalanList menyimpan entri terbaru di index 0, sehingga reverse() memulihkan urutan pengambilan.
        const chronoSjList = [...rawSjList].reverse();

        const chanOf = (r: NonNullable<WorkOrderRecord['suratJalanList']>[number]) =>
          r.channel ||
          ((r.reservationNumber && detailWo.reservationNumberNonStock && r.reservationNumber === detailWo.reservationNumberNonStock) ||
            r.suratJalanNumber.toLowerCase().includes('nonsap')
            ? 'NON_SAP'
            : 'SAP');

        const mats = detailWo.materials || [];
        const woPickupTxs = vendorPickupTransactions.filter((tx) => tx.woId === detailWo.id);

        // Resolusi batch item per SJ secara akurat (1. sj.items -> 2. vendorPickupTransactions -> 3. fallback mats khusus jika hanya 1 SJ)
        const sjEntries = chronoSjList.map((sj, idx) => {
          const ch = chanOf(sj);
          let items: { material: string; qtyTaken: number }[] = [];
          if (sj.items && sj.items.length > 0) {
            items = sj.items
              .filter((it) => (Number(it.qtyTaken) || 0) > 0)
              .map((it) => ({ material: it.material, qtyTaken: Number(it.qtyTaken) || 0 }));
          } else {
            const matchedTx = woPickupTxs.find((tx) => tx.suratJalanNumber === sj.suratJalanNumber);
            if (matchedTx && matchedTx.items && matchedTx.items.length > 0) {
              items = matchedTx.items
                .filter((it) => (Number(it.qtyTakenCurrent) || 0) > 0)
                .map((it) => ({ material: it.material, qtyTaken: Number(it.qtyTakenCurrent) || 0 }));
            } else if (chronoSjList.length === 1) {
              items = mats
                .filter((m) => (m.qtyTaken || 0) > 0)
                .map((m) => ({ material: m.material, qtyTaken: m.qtyTaken || 0 }));
            }
          }
          return {
            seq: idx + 1,
            sj,
            channel: ch,
            items,
          };
        });

        const isMultiSj = sjEntries.length > 1;
        const effectiveTab =
          sjEntries.length === 1
            ? sjEntries[0].sj.suratJalanNumber
            : activeDetailSjTab === 'ALL' || sjEntries.some((e) => e.sj.suratJalanNumber === activeDetailSjTab)
            ? activeDetailSjTab
            : 'ALL';

        const resolveMaterialNo = (m?: { kode?: string; material: string }) => {
          if (!m) return '—';
          const rawKode = (m.kode || '').trim();
          if (rawKode) return materialCodeMap[rawKode] || rawKode;
          const byName = stocks.find((st) => st.name.trim().toLowerCase() === m.material.trim().toLowerCase());
          return byName?.code || '—';
        };

        const statusSjBadge = (status?: string) => {
          if (status === 'SESUAI') return { label: 'Terverifikasi Sesuai', cls: 'bg-emerald-50 text-emerald-800 border-emerald-300' };
          if (status === 'ADA_SELISIH') return { label: 'Ada Selisih', cls: 'bg-rose-50 text-rose-800 border-rose-300' };
          return { label: 'Menunggu Verifikasi', cls: 'bg-amber-50 text-amber-800 border-amber-300' };
        };

        // Hitung breakdown pengambilan per material lintas semua SJ
        const getPerSjBreakdown = (matName: string) => {
          const norm = matName.trim().toLowerCase();
          return sjEntries
            .map((entry) => {
              const found = entry.items.find((it) => it.material.trim().toLowerCase() === norm);
              return found && found.qtyTaken > 0
                ? { seq: entry.seq, sjNo: entry.sj.suratJalanNumber, channel: entry.channel, qty: found.qtyTaken }
                : null;
            })
            .filter((x): x is { seq: number; sjNo: string; channel: 'SAP' | 'NON_SAP'; qty: number } => Boolean(x));
        };

        const selectedEntry = sjEntries.find((e) => e.sj.suratJalanNumber === effectiveTab);

        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs"
            onClick={() => setDetailWo(null)}
          >
            <div
              className="bg-white rounded-2xl max-w-4xl w-full shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[90vh]"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Header */}
              <div className="px-5 py-4 bg-gradient-to-r from-blue-900 to-indigo-900 text-white flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-sm font-bold truncate">
                      Rekap Pengambilan per Surat Jalan &middot; {detailWo.id}
                    </h3>
                    {sjEntries.length > 0 && (
                      <span className="px-2 py-0.5 rounded-full bg-white/15 border border-white/25 text-[10px] font-bold">
                        {sjEntries.length} Surat Jalan
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-300 truncate mt-0.5">
                    {detailWo.customerName} &middot; {detailWo.vendor || '—'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setDetailWo(null)}
                  className="p-1.5 rounded-lg text-white/70 hover:text-white hover:bg-white/10 transition cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Tab Switcher untuk Multi-Surat Jalan */}
              {isMultiSj && (
                <div className="px-5 py-2.5 bg-slate-100 border-b border-slate-200 flex items-center gap-2 overflow-x-auto">
                  <button
                    type="button"
                    onClick={() => setActiveDetailSjTab('ALL')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition cursor-pointer shrink-0 flex items-center gap-1.5 ${
                      effectiveTab === 'ALL'
                        ? 'bg-blue-600 text-white border-blue-600 shadow-2xs'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    <Boxes className="w-3.5 h-3.5" />
                    <span>Rekap Semua SJ ({sjEntries.length})</span>
                  </button>

                  {sjEntries.map((entry) => {
                    const isActive = effectiveTab === entry.sj.suratJalanNumber;
                    return (
                      <button
                        key={entry.sj.suratJalanNumber}
                        type="button"
                        onClick={() => setActiveDetailSjTab(entry.sj.suratJalanNumber)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition cursor-pointer shrink-0 flex items-center gap-1.5 ${
                          isActive
                            ? 'bg-slate-900 text-white border-slate-900 shadow-2xs'
                            : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        <span
                          className={`w-2 h-2 rounded-full shrink-0 ${
                            entry.channel === 'NON_SAP' ? 'bg-indigo-400' : 'bg-sky-400'
                          }`}
                        />
                        <span>SJ #{entry.seq}</span>
                        <span className="font-mono font-normal opacity-85 max-w-[130px] truncate">
                          {entry.sj.suratJalanNumber}
                        </span>
                        <span
                          className={`px-1.5 py-0.2 rounded text-[9.5px] font-mono ${
                            isActive ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {entry.items.length}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Body */}
              <div className="p-5 space-y-4 overflow-y-auto text-xs">
                {sjEntries.length === 0 ? (
                  /* CASE 0: Belum ada Surat Jalan */
                  <div className="border-2 border-slate-300 rounded-xl overflow-hidden">
                    <div className="px-4 py-3 bg-slate-100 border-b-2 border-slate-300 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="font-bold text-slate-800">Belum Ada Surat Jalan (Menunggu Pengambilan Vendor)</div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          No. Reservasi SAP: <span className="font-mono font-semibold text-slate-700">{detailWo.reservationNumber || '—'}</span>
                          {detailWo.reservationNumberNonStock && (
                            <> · Non-SAP: <span className="font-mono font-semibold text-slate-700">{detailWo.reservationNumberNonStock}</span></>
                          )}
                        </div>
                      </div>
                      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-300">
                        Belum Diambil
                      </span>
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs border-collapse">
                        <thead className="bg-slate-50 border-b-2 border-slate-300 text-slate-700 text-[10px] uppercase font-bold">
                          <tr className="divide-x divide-slate-300">
                            <th className="py-2.5 px-2.5 text-center w-9">No</th>
                            <th className="py-2.5 px-3 min-w-[210px]">No. Material &amp; Nama Material</th>
                            <th className="py-2.5 px-3 text-center whitespace-nowrap">Kebutuhan WO</th>
                            <th className="py-2.5 px-3 text-center whitespace-nowrap bg-blue-50/70 text-blue-900">Qty Reservasi Pengawas</th>
                            <th className="py-2.5 px-3 text-center whitespace-nowrap bg-emerald-50/70 text-emerald-900">Diambil Vendor</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200">
                          {mats.map((m, idx) => {
                            const keb = m.qtyAllocated || m.qtyReksis || 0;
                            const res = m.qtyReserved ?? ((m.qtyReservedSap || 0) + (m.qtyReservedNonSap || 0));
                            const unit = m.unit || 'bh';
                            return (
                              <tr key={idx} className="hover:bg-slate-50/80 divide-x divide-slate-200">
                                <td className="py-2.5 px-2.5 text-center font-mono text-slate-500">{idx + 1}</td>
                                <td className="py-2.5 px-3">
                                  <div className="font-mono font-bold text-indigo-800 text-[11px]">{resolveMaterialNo(m)}</div>
                                  <div className="text-slate-700 text-[11px] leading-snug mt-0.5">{m.material}</div>
                                </td>
                                <td className="py-2.5 px-3 text-center font-mono font-semibold text-slate-800 whitespace-nowrap">
                                  {keb} <span className="text-[10px] font-sans text-slate-500">{unit}</span>
                                </td>
                                <td className="py-2.5 px-3 text-center font-mono font-bold text-blue-800 bg-blue-50/30 whitespace-nowrap">
                                  {res} <span className="text-[10px] font-sans text-blue-600/80">{unit}</span>
                                </td>
                                <td className="py-2.5 px-3 text-center font-mono font-bold text-slate-400 bg-emerald-50/20 whitespace-nowrap">
                                  0 <span className="text-[10px] font-sans">{unit}</span>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ) : effectiveTab === 'ALL' ? (
                  /* CASE 1: TAB REKAP GABUNGAN SEMUA SURAT JALAN (untuk Multi-SJ) */
                  <div className="space-y-4">
                    {/* Ringkasan Daftar Surat Jalan (klik untuk lompat ke tab SJ tsb) */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {sjEntries.map((entry) => {
                        const badge = statusSjBadge(entry.sj.status);
                        return (
                          <button
                            key={entry.sj.suratJalanNumber}
                            type="button"
                            onClick={() => setActiveDetailSjTab(entry.sj.suratJalanNumber)}
                            className="text-left p-3 rounded-xl border-2 border-slate-200 hover:border-blue-400 bg-slate-50/70 hover:bg-blue-50/40 transition cursor-pointer flex flex-col gap-1.5"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span className="px-1.5 py-0.5 rounded bg-slate-900 text-white font-mono text-[10px] font-bold shrink-0">
                                  SJ #{entry.seq}
                                </span>
                                <span className="font-mono font-bold text-blue-800 text-[11px] truncate">
                                  {entry.sj.suratJalanNumber}
                                </span>
                              </div>
                              <span className={`px-2 py-0.5 rounded-full text-[9.5px] font-bold border shrink-0 ${badge.cls}`}>
                                {badge.label}
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10.5px] text-slate-600">
                              <span className={entry.channel === 'NON_SAP' ? 'text-indigo-700 font-semibold' : 'text-blue-700 font-semibold'}>
                                {entry.channel === 'NON_SAP' ? 'Non-SAP' : 'SAP'}
                              </span>
                              <span>Tgl: {entry.sj.suratJalanDate ? entry.sj.suratJalanDate.split('T')[0] : '—'}</span>
                              <span>GI: <b className="font-mono">{entry.sj.giNumber || '—'}</b></span>
                              <span className="ml-auto text-blue-600 font-bold">{entry.items.length} item ›</span>
                            </div>
                          </button>
                        );
                      })}
                    </div>

                    {/* Tabel Rekap Gabungan Semua Material lintas SJ */}
                    <div className="border-2 border-slate-300 rounded-xl overflow-hidden">
                      <div className="px-4 py-2.5 bg-slate-100 border-b-2 border-slate-300 flex items-center justify-between">
                        <span className="font-bold text-slate-800">
                          Rekap Gabungan Pengambilan ({sjEntries.length} Surat Jalan)
                        </span>
                        <span className="text-[10.5px] text-slate-500">
                          Klik tab SJ di atas untuk melihat rincian per Surat Jalan
                        </span>
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs border-collapse">
                          <thead className="bg-slate-50 border-b-2 border-slate-300 text-slate-700 text-[10px] uppercase font-bold">
                            <tr className="divide-x divide-slate-300">
                              <th className="py-2.5 px-2.5 text-center w-9">No</th>
                              <th className="py-2.5 px-3 min-w-[200px]">No. Material &amp; Nama Material</th>
                              <th className="py-2.5 px-2.5 text-center whitespace-nowrap">Kebutuhan WO</th>
                              <th className="py-2.5 px-2.5 text-center whitespace-nowrap bg-blue-50/70 text-blue-900">Reservasi Pengawas</th>
                              <th className="py-2.5 px-3 text-center whitespace-nowrap bg-emerald-50/70 text-emerald-900">Total Diambil Vendor</th>
                              <th className="py-2.5 px-2.5 text-center whitespace-nowrap bg-amber-50/60 text-amber-900">Sisa</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200">
                            {mats.map((m, idx) => {
                              const keb = m.qtyAllocated || m.qtyReksis || 0;
                              const res = m.qtyReserved ?? ((m.qtyReservedSap || 0) + (m.qtyReservedNonSap || 0));
                              const breakdown = getPerSjBreakdown(m.material);
                              const totalTaken =
                                breakdown.length > 0
                                  ? breakdown.reduce((sum, b) => sum + b.qty, 0)
                                  : (m.qtyTaken || 0);
                              const sisa = Math.max(0, keb - totalTaken);
                              const unit = m.unit || 'bh';

                              return (
                                <tr key={idx} className="hover:bg-slate-50/80 divide-x divide-slate-200">
                                  <td className="py-2.5 px-2.5 text-center font-mono text-slate-500">{idx + 1}</td>
                                  <td className="py-2.5 px-3">
                                    <div className="font-mono font-bold text-indigo-800 text-[11px]">{resolveMaterialNo(m)}</div>
                                    <div className="text-slate-800 text-[11px] leading-snug mt-0.5">{m.material}</div>
                                  </td>
                                  <td className="py-2.5 px-2.5 text-center font-mono font-semibold text-slate-800 whitespace-nowrap">
                                    {keb} <span className="text-[10px] font-sans text-slate-500">{unit}</span>
                                  </td>
                                  <td className="py-2.5 px-2.5 text-center font-mono font-bold text-blue-800 bg-blue-50/30 whitespace-nowrap">
                                    {res} <span className="text-[10px] font-sans text-blue-600/80">{unit}</span>
                                  </td>
                                  <td className="py-2.5 px-3 text-center bg-emerald-50/30">
                                    <span
                                      className={`inline-block font-mono font-black px-2 py-0.5 rounded-md border ${
                                        totalTaken > 0
                                          ? 'bg-emerald-100 text-emerald-900 border-emerald-300'
                                          : 'bg-slate-100 text-slate-400 border-slate-200'
                                      }`}
                                    >
                                      {totalTaken} {unit}
                                    </span>
                                    {breakdown.length > 0 && (
                                      <div className="flex flex-wrap justify-center gap-1 mt-1">
                                        {breakdown.map((b) => (
                                          <button
                                            key={b.sjNo}
                                            type="button"
                                            onClick={() => setActiveDetailSjTab(b.sjNo)}
                                            title={`Klik untuk lihat ${b.sjNo}`}
                                            className="px-1.5 py-0.2 rounded bg-white border border-slate-300 hover:border-blue-400 text-[9.5px] font-mono text-slate-700 cursor-pointer"
                                          >
                                            SJ #{b.seq}: <b>{b.qty}</b>
                                          </button>
                                        ))}
                                      </div>
                                    )}
                                  </td>
                                  <td className="py-2.5 px-2.5 text-center font-mono font-bold whitespace-nowrap bg-amber-50/20">
                                    {sisa === 0 ? (
                                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                        Terambil Penuh
                                      </span>
                                    ) : (
                                      <span className="text-amber-800">
                                        {sisa} <span className="text-[10px] font-sans">{unit}</span>
                                      </span>
                                    )}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                ) : selectedEntry ? (
                  /* CASE 2: RINCIAN SATU SURAT JALAN TERTENTU */
                  (() => {
                    const { seq, sj, channel, items } = selectedEntry;
                    const badge = statusSjBadge(sj.status);
                    const sjPhotos = sj.photos || [];
                    return (
                      <div className="border-2 border-slate-300 rounded-xl overflow-hidden shadow-2xs">
                        {/* Header Surat Jalan */}
                        <div className="px-4 py-3 bg-slate-100 border-b-2 border-slate-300 flex flex-wrap items-center justify-between gap-2">
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="px-2 py-0.5 rounded bg-slate-900 text-white font-mono text-[10px] font-bold">
                                Surat Jalan #{seq}
                              </span>
                              <span className="font-mono font-extrabold text-blue-800 text-xs bg-white px-2 py-0.5 rounded border border-blue-200">
                                {sj.suratJalanNumber}
                              </span>
                              <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${channel === 'NON_SAP' ? 'bg-indigo-50 text-indigo-700 border-indigo-200' : 'bg-blue-50 text-blue-700 border-blue-200'}`}>
                                {channel === 'NON_SAP' ? 'Non-SAP (Pabrikan/Tiang)' : 'SAP (Gudang PLN)'}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-600 flex flex-wrap gap-x-4 gap-y-0.5">
                              <span>Tanggal: <b className="text-slate-800">{sj.suratJalanDate ? sj.suratJalanDate.split('T')[0] : '—'}</b></span>
                              <span>Reservasi: <b className="font-mono text-slate-800">{sj.reservationNumber || detailWo.reservationNumber || '—'}</b></span>
                              <span>No. GI: <b className="font-mono text-slate-800">{(sj.giNumber || (!isMultiSj ? detailWo.giNumber : '')) || '—'}</b></span>
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            {sjPhotos.length > 0 && (
                              <button
                                type="button"
                                onClick={() => setViewPhoto({ url: sjPhotos[0], title: `Foto Surat Jalan ${sj.suratJalanNumber}` })}
                                className="px-2.5 py-1 rounded-lg bg-white hover:bg-blue-50 text-blue-700 border border-blue-200 text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Camera className="w-3.5 h-3.5" />
                                <span>{sjPhotos.length} Foto</span>
                              </button>
                            )}
                            <span className={`px-2.5 py-1 rounded-full text-[10px] font-bold border whitespace-nowrap ${badge.cls}`}>
                              {badge.label}
                            </span>
                          </div>
                        </div>

                        {/* Tabel 4 Kolom Utama per Surat Jalan */}
                        {items.length === 0 ? (
                          <div className="p-5 text-center text-slate-400 italic text-xs">
                            Tidak ada rincian material pada Surat Jalan ini.
                          </div>
                        ) : (
                          <div className="overflow-x-auto">
                            <table className="w-full text-left text-xs border-collapse">
                              <thead className="bg-slate-50 border-b-2 border-slate-300 text-slate-700 text-[10px] uppercase font-bold">
                                <tr className="divide-x divide-slate-300">
                                  <th className="py-2.5 px-2.5 text-center w-9">No</th>
                                  <th className="py-2.5 px-3 min-w-[210px]">No. Material &amp; Nama Material</th>
                                  <th className="py-2.5 px-3 text-center whitespace-nowrap">Kebutuhan WO</th>
                                  <th className="py-2.5 px-3 text-center whitespace-nowrap bg-blue-50/70 text-blue-900">Qty Reservasi Pengawas</th>
                                  <th className="py-2.5 px-3 text-center whitespace-nowrap bg-emerald-50/70 text-emerald-900">
                                    {isMultiSj ? `Diambil di SJ #${seq}` : 'Diambil Vendor'}
                                  </th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-200">
                                {items.map((it, k) => {
                                  const matObj = mats.find(
                                    (m) => m.material.trim().toLowerCase() === it.material.trim().toLowerCase()
                                  );
                                  const noMat = resolveMaterialNo(matObj || { material: it.material });
                                  const kebutuhanWo = matObj ? (matObj.qtyAllocated || matObj.qtyReksis || 0) : 0;
                                  const qtyReservasi = matObj
                                    ? channel === 'NON_SAP' && matObj.qtyReservedNonSap !== undefined
                                      ? matObj.qtyReservedNonSap
                                      : channel === 'SAP' && matObj.qtyReservedSap !== undefined
                                      ? matObj.qtyReservedSap
                                      : (matObj.qtyReserved ?? ((matObj.qtyReservedSap || 0) + (matObj.qtyReservedNonSap || 0)))
                                    : 0;
                                  const unit = matObj?.unit || 'bh';
                                  const breakdown = isMultiSj ? getPerSjBreakdown(it.material) : [];
                                  const totalAcrossAllSj = breakdown.reduce((sum, b) => sum + b.qty, 0);

                                  return (
                                    <tr key={k} className="hover:bg-slate-50/80 divide-x divide-slate-200">
                                      <td className="py-2.5 px-2.5 text-center font-mono text-slate-500">{k + 1}</td>
                                      <td className="py-2.5 px-3">
                                        <div className="font-mono font-bold text-indigo-800 text-[11px]">{noMat}</div>
                                        <div className="text-slate-800 text-[11px] leading-snug mt-0.5">{it.material}</div>
                                      </td>
                                      <td className="py-2.5 px-3 text-center font-mono font-semibold text-slate-800 whitespace-nowrap">
                                        {kebutuhanWo} <span className="text-[10px] font-sans text-slate-500">{unit}</span>
                                      </td>
                                      <td className="py-2.5 px-3 text-center font-mono font-bold text-blue-800 bg-blue-50/30 whitespace-nowrap">
                                        {qtyReservasi} <span className="text-[10px] font-sans text-blue-600/80">{unit}</span>
                                      </td>
                                      <td className="py-2.5 px-3 text-center bg-emerald-50/40 whitespace-nowrap">
                                        <span className="inline-block font-mono font-black px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-900 border border-emerald-300">
                                          {it.qtyTaken} {unit}
                                        </span>
                                        {isMultiSj && kebutuhanWo > 0 && (
                                          <div className="text-[9.5px] font-mono text-slate-500 mt-1">
                                            Total semua SJ: <b className="text-slate-700">{totalAcrossAllSj}/{kebutuhanWo}</b>
                                          </div>
                                        )}
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    );
                  })()
                ) : null}
              </div>

              <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-[11px] text-slate-500">
                <span>
                  Total Surat Jalan tercatat: <b className="text-slate-800">{sjEntries.length}</b>
                  {isMultiSj && ' · Gunakan tab di atas untuk berpindah antar Surat Jalan'}
                </span>
                <button
                  type="button"
                  onClick={() => setDetailWo(null)}
                  className="px-4 py-2 text-xs font-bold text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-xl cursor-pointer transition"
                >
                  Tutup
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* MODAL 3: LIGHTBOX PREVIEW FOTO */}
      {/* ========================================================================= */}
      {viewPhoto && (
        <div
          onClick={() => setViewPhoto(null)}
          className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-150 cursor-pointer"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative max-w-3xl max-h-[90vh] bg-slate-900 rounded-2xl overflow-hidden shadow-2xl border border-white/10 flex flex-col"
          >
            <div className="p-3 bg-slate-950/80 text-white flex items-center justify-between text-xs font-bold">
              <span>{viewPhoto.title}</span>
              <button
                type="button"
                onClick={() => setViewPhoto(null)}
                className="p-1 rounded-lg text-white/70 hover:text-white hover:bg-white/10 transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-2 flex-1 flex items-center justify-center overflow-auto bg-black">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={viewPhoto.url}
                alt={viewPhoto.title}
                className="max-w-full max-h-[80vh] object-contain rounded-lg"
              />
            </div>
          </div>
        </div>
      )}
      {/* MODAL 4: CETAK BERITA ACARA SERAH TERIMA RETUR (TUG-10) */}
      {printTug10Wo && (
        <div className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-slate-900/70 backdrop-blur-sm">
          <div className="bg-white rounded-2xl max-w-3xl w-full max-h-[92vh] flex flex-col shadow-2xl border border-slate-200 overflow-hidden">
            <div className="px-5 py-3.5 bg-slate-900 text-white flex items-center justify-between print:hidden">
              <div className="text-xs font-bold flex items-center gap-2">
                <Printer className="w-4 h-4 text-emerald-400" />
                <span>Tanda Terima Pengembalian Material (TUG-10) — {printTug10Wo.id}</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Cetak / PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPrintTug10Wo(null)}
                  className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="p-6 overflow-y-auto space-y-4 text-xs text-slate-900">
              <div className="text-center border-b-2 border-slate-900 pb-3">
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-600">PT PLN (PERSERO) UP3 BANTEN SELATAN</div>
                <h2 className="text-base font-black uppercase tracking-tight mt-0.5">BERITA ACARA SERAH TERIMA RETUR MATERIAL (TUG-10)</h2>
                <div className="text-[11px] font-mono mt-1">
                  No. Slip TUG-10: <b>{printTug10Wo.slipReturNumber || '—'}</b> · No. GI Retur SAP: <b>{printTug10Wo.returGiNumber || '—'}</b>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3 text-[11px] bg-slate-50 p-3 rounded-lg border border-slate-200">
                <div><span className="text-slate-500">No. Work Order:</span> <b className="font-mono">{printTug10Wo.id}</b></div>
                <div><span className="text-slate-500">Pelaksana (Vendor):</span> <b>{printTug10Wo.vendor}</b></div>
                <div><span className="text-slate-500">Pelanggan:</span> <b>{printTug10Wo.customerName}</b></div>
                <div><span className="text-slate-500">Tanggal Slip Retur:</span> <b>{printTug10Wo.slipReturDate || printTug10Wo.returApprovedAt || '—'}</b></div>
                <div><span className="text-slate-500">No. SPK:</span> <b className="font-mono">{printTug10Wo.spkNumber || '—'}</b></div>
                <div><span className="text-slate-500">Status Retur:</span> <b>{printTug10Wo.returStatus || '—'}</b></div>
              </div>
              <table className="w-full border-collapse border border-slate-900 text-[11px]">
                <thead>
                  <tr className="bg-slate-100">
                    <th className="border border-slate-900 p-1.5 text-center w-8">No</th>
                    <th className="border border-slate-900 p-1.5 text-left">Nama Material</th>
                    <th className="border border-slate-900 p-1.5 text-center w-20">Dilaporkan</th>
                    <th className="border border-slate-900 p-1.5 text-center w-24">Diterima Gudang</th>
                    <th className="border border-slate-900 p-1.5 text-center w-16">Satuan</th>
                    <th className="border border-slate-900 p-1.5 text-left">Kondisi Fisik</th>
                  </tr>
                </thead>
                <tbody>
                  {(printTug10Wo.materials || []).filter((m) => (m.qtyReturned || 0) > 0).map((m, idx) => (
                    <tr key={idx}>
                      <td className="border border-slate-900 p-1.5 text-center font-bold">{idx + 1}</td>
                      <td className="border border-slate-900 p-1.5 font-semibold">{m.material}</td>
                      <td className="border border-slate-900 p-1.5 text-center font-mono">{m.qtyReturned}</td>
                      <td className="border border-slate-900 p-1.5 text-center font-mono font-bold">
                        {m.qtyReturnedAccepted !== undefined ? m.qtyReturnedAccepted : m.qtyReturned}
                      </td>
                      <td className="border border-slate-900 p-1.5 text-center uppercase">{m.unit || 'bh'}</td>
                      <td className="border border-slate-900 p-1.5">{m.returConditionNote || 'Baik / Lengkap'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {printTug10Wo.returNotes && (
                <div className="text-[11px] bg-slate-50 p-2.5 rounded border border-slate-200">
                  <b>Catatan Gudang:</b> {printTug10Wo.returNotes}
                </div>
              )}
              <div className="grid grid-cols-3 gap-4 text-center pt-6 text-[11px]">
                <div>
                  <div className="font-bold">Yang Menyerahkan (Vendor)</div>
                  <div className="h-14" />
                  <div className="border-t border-slate-900 pt-1 font-bold uppercase">{printTug10Wo.vendor}</div>
                </div>
                <div>
                  <div className="font-bold">Mengetahui (Pengawas Lapangan)</div>
                  <div className="h-14" />
                  <div className="border-t border-slate-900 pt-1 font-bold uppercase">
                    {printTug10Wo.pengawasRealizationVerifiedBy || printTug10Wo.supervisor1 || printTug10Wo.supervisor}
                  </div>
                </div>
                <div>
                  <div className="font-bold">Yang Menerima (Admin Gudang)</div>
                  <div className="h-14" />
                  <div className="border-t border-slate-900 pt-1 font-bold uppercase">
                    {printTug10Wo.returApprovedBy || 'Admin Gudang UP3'}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
