'use client';

import React, { useState, useMemo, useCallback } from 'react';
import {
  FileCheck2,
  Search,
  CheckCircle2,
  Clock,
  Building2,
  RotateCcw,
  Lock,
  Unlock,
  AlertTriangle,
  FileText,
  TrendingUp,
  X,
  ArrowRight,
  HardHat,
  Check,
  Package,
  Zap,
  ChevronRight,
  Eye,
  Layers
} from 'lucide-react';
import { usePromotorStore } from '@/store/usePromotorStore';
import { WorkOrderRecord, WoJasaItem } from '@/types';
import { calculateRabFromSurvey } from '@/data/rabMasterData';
import { calculateTiangRabFromSurvey } from '@/data/surveyRabCalculator';
import { ModalRekapProgresJasa } from '@/components/ModalRekapProgresJasa';
import { filterWorkOrdersForUser } from '@/lib/permissions';
import { SuperAdminDeleteWoButton } from '@/components/SuperAdminDeleteWoButton';
import { Pagination } from '@/components/Pagination';
import {
  computeAutoMaterialRealizationFromJasa,
  getTug10JasaGateStatus,
} from '@/lib/jasaToMaterialMapper';

const parseSupervisor = (s?: string) => {
  if (!s || s === '—' || s === '-') return { name: '—', role: '' };
  const parts = s.split('(');
  const name = parts[0].trim();
  const role = parts.length > 1 ? parts[1].replace(')', '').trim() : '';
  return { name, role };
};

export const VerifikasiPengawasView: React.FC = () => {
  const { 
    workOrders, 
    surveys,
    vendorPickupTransactions,
    customKhsPrices,
    khsCatalogOverrides,
    updateWoProgress,
    pengawasVerifyReceipt,
    pengawasVerifyRealization,
    pengawasApproveProgress,
    pengawasRejectProgress,
    pengawasLockProgressJasa,
    pengawasUnlockProgressJasa,
    cleanupDuplicateSuratJalan,
    showToast,
    setCurrentPage,
    currentUser,
    currentRole
  } = usePromotorStore();

  const [activeTab, setActiveTab] = useState<'all' | 'menunggu_verif_progress' | 'menunggu_sj' | 'jasa_belum_mulai' | 'konstruksi' | 'jasa_selesai' | 'realisasi' | 'closeout'>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [rejectModalWo, setRejectModalWo] = useState<WorkOrderRecord | null>(null);
  const [rejectReasonInput, setRejectReasonInput] = useState<string>('');

  const canVerifyAsPengawas = currentRole === 'Super Admin' || currentRole === 'Pengawas' || currentRole === 'Admin WO';

  // --------------------------------------------------------------------------
  // Helper: Kelompok Jasa & Perhitungan Progres Riil per WO
  // --------------------------------------------------------------------------
  const getWoJasaItems = useCallback((wo: WorkOrderRecord): WoJasaItem[] => {
    // 1. Jika WO memiliki pengajuan pending dari vendor, utamakan pengajuan tersebut untuk diverifikasi
    if (wo.pendingJasaItems && wo.pendingJasaItems.length > 0) {
      return wo.pendingJasaItems;
    }

    // 2. Jika WO sudah memiliki jasaItems resmi, pakai data WO
    if (wo.jasaItems && wo.jasaItems.length > 0) {
      return wo.jasaItems;
    }

    // 3. Hubungkan dengan survey terkait untuk mengambil Kelompok Jasa murni dari Dokumen WO / RAB (tanpa fallback ke surveys[0])
    const normCust = (wo.customerName || '').trim().toLowerCase();
    const matchedSurvey =
      surveys.find((s) => (!!wo.surveyId && s.id === wo.surveyId) || (!!wo.daftungId && s.id === wo.daftungId)) ||
      (normCust ? surveys.find((s) => s.customerName.trim().toLowerCase() === normCust) : undefined);

    if (matchedSurvey) {
      const isPaket2 = wo.category === 'WO Paket 2';
      const isTiang = wo.category === 'WO Tiang';
      const rab = isTiang
        ? calculateTiangRabFromSurvey(matchedSurvey, customKhsPrices, khsCatalogOverrides)
        : calculateRabFromSurvey(matchedSurvey, isPaket2 ? 'paket2' : 'paket1', customKhsPrices, khsCatalogOverrides);
      const rawJasa = rab.filter((r) => !r.isHeader && r.section === 'JASA' && r.rencanaVol > 0);

      if (rawJasa.length > 0) {
        const totalVal = rawJasa.reduce((acc, r) => acc + (r.rencanaVol * (r.hargaSatuan || 0)), 0);
        return rawJasa.map((r, idx) => {
          const itemVal = r.rencanaVol * (r.hargaSatuan || 0);
          const bobot = totalVal > 0 
            ? Math.round((itemVal / totalVal) * 1000) / 10 
            : Math.round((100 / rawJasa.length) * 10) / 10;
          return {
            id: r.id || `JSA-${idx + 1}`,
            kode: r.kode || `JSA-${idx + 1}`,
            deskripsi: r.desc,
            subKategori: r.subSection || (isPaket2 ? 'KELOMPOK JASA JTR & APP' : 'KELOMPOK JASA SUTM & GARDU DISTRIBUSI'),
            qtyTarget: r.rencanaVol,
            qtyRealisasi: r.realisasiVol || 0,
            unit: r.sat || 'bh',
            hargaSatuan: r.hargaSatuan || 0,
            bobotPersen: bobot,
            progresPersen: r.realisasiVol && r.rencanaVol ? Math.min(100, Math.round((r.realisasiVol / r.rencanaVol) * 100)) : 0,
          };
        });
      }
    }

    if (wo.jasaItems && wo.jasaItems.length > 0) {
      return wo.jasaItems;
    }

    return [];
  }, [surveys, customKhsPrices, khsCatalogOverrides]);

  const calculateJasaProgress = (items: WoJasaItem[]): number => {
    if (!items || items.length === 0) return 0;
    
    // Perhitungan berbasis nilai rupiah (Rencana vs Realisasi)
    const totalRencanaRp = items.reduce((sum, it) => sum + (it.qtyTarget * (it.hargaSatuan || 0)), 0);
    const totalRealisasiRp = items.reduce((sum, it) => sum + ((it.qtyRealisasi || 0) * (it.hargaSatuan || 0)), 0);

    if (totalRencanaRp > 0) {
      return Math.min(100, Math.round((totalRealisasiRp / totalRencanaRp) * 10000) / 100);
    }

    // Fallback: terbobot bobotPersen
    const totalBobot = items.reduce((sum, it) => sum + (it.bobotPersen || 0), 0);
    if (totalBobot > 0) {
      const weightedSum = items.reduce((sum, it) => {
        const pct = it.progresPersen !== undefined 
          ? it.progresPersen 
          : (it.qtyTarget > 0 ? Math.min(100, Math.round(((it.qtyRealisasi || 0) / it.qtyTarget) * 100)) : 0);
        return sum + (pct * (it.bobotPersen || 0));
      }, 0);
      return Math.min(100, Math.round(weightedSum / totalBobot));
    }

    // Fallback: rata-rata progres item
    const avg = items.reduce((sum, it) => {
      const pct = it.progresPersen !== undefined 
        ? it.progresPersen 
        : (it.qtyTarget > 0 ? Math.min(100, Math.round(((it.qtyRealisasi || 0) / it.qtyTarget) * 100)) : 0);
      return sum + pct;
    }, 0) / items.length;
    return Math.min(100, Math.round(avg));
  };

  const calculateMaterialProgress = (wo: WorkOrderRecord): number => {
    const mats = wo.materials || [];
    if (mats.length === 0) return wo.progressMaterial || 0;

    // HANYA hitung item yang sudah diverifikasi pengawas (isVerified === true) dan tidak di-hold
    const verifiedMats = mats.filter((m) => m.isVerified && !m.isHold);
    if (verifiedMats.length === 0) return 0;

    const hasHeld = mats.some((m) => m.isHold);
    const hasRemainingToTakeOrVerify = mats.some((m) => {
      if (m.isHold || !m.isVerified) return true;
      const req = m.qtyAllocated || m.qtyReksis || 1;
      return (m.qtyTaken || 0) < req;
    });

    // HANYA 100% jika SELURUH material WO sudah selesai diverifikasi dan tidak ada yang di-hold
    const isAllCompleted = !hasRemainingToTakeOrVerify && !hasHeld;
    if (isAllCompleted) return 100;

    // Hitung persentase riil material yang sudah diverifikasi secara proporsional
    const totalFulfillment = mats.reduce((sum, m) => {
      if (m.isHold || !m.isVerified) return sum;
      const req = m.qtyAllocated || m.qtyReksis || 1;
      const taken = m.qtyTaken || 0;
      return sum + (req > 0 ? Math.min(1, taken / req) : 0);
    }, 0);

    const calculatedPct = Math.round((totalFulfillment / mats.length) * 100);

    // Jika baru sebagian diverifikasi, maksimal 99%
    return Math.min(99, Math.max(1, calculatedPct));
  };

  // --------------------------------------------------------------------------
  // MODAL 1: Verifikasi Material Diterima (Surat Jalan Vendor)
  // --------------------------------------------------------------------------
  const [verifSjWo, setVerifSjWo] = useState<WorkOrderRecord | null>(null);
  const [activeSjTab, setActiveSjTab] = useState<string>(''); // nomor surat jalan yang sedang aktif di tab
  const [verifSjMaterials, setVerifSjMaterials] = useState<
    { material: string; unit: string; qtyAllocated: number; qtyVendorClaim: number; qtyTaken: number; note: string }[]
  >([]);
  const [verifSjNotes, setVerifSjNotes] = useState('');
  const [verifSjOfficer, setVerifSjOfficer] = useState('');
  const [previewPhotoModal, setPreviewPhotoModal] = useState<string | null>(null);
  const [detailKendalaModal, setDetailKendalaModal] = useState<{ title: string; kendala: string } | null>(null);

  // --------------------------------------------------------------------------
  // MODAL 2: Update Progres Jasa Lapangan Berbasis Kelompok Jasa WO
  // --------------------------------------------------------------------------
  const [progressWo, setProgressWo] = useState<WorkOrderRecord | null>(null);
  const [progressVal, setProgressVal] = useState<number>(0);
  const [progressNote, setProgressNote] = useState<string>('');
  const [progressJasaItems, setProgressJasaItems] = useState<WoJasaItem[]>([]);

  // MODAL REKAP READ-ONLY KELOMPOK JASA PER SUB-BAB (KLIK PERSENTASE)
  const [rekapWo, setRekapWo] = useState<WorkOrderRecord | null>(null);

  // --------------------------------------------------------------------------
  // MODAL 3: Detail Laporan Retur Sisa Material ke Gudang
  // --------------------------------------------------------------------------
  const [verifRealizationWo, setVerifRealizationWo] = useState<WorkOrderRecord | null>(null);
  const [verifRealizationItems, setVerifRealizationItems] = useState<
    { 
      material: string; 
      unit: string; 
      qtyTaken: number; 
      qtyVendorInstalled: number; 
      qtyVendorReturned: number; 
      qtyInstalled: number; 
      qtyReturned: number; 
      jasaSourceLabel?: string;
      note: string 
    }[]
  >([]);
  const [verifRealizationNotes, setVerifRealizationNotes] = useState('');
  const [verifRealizationOfficer, setVerifRealizationOfficer] = useState('');

  // Filter WO yang berstatus APPROVED atau dalam tahap pengerjaan (dibatasi sesuai penugasan pengawas)
  const visibleWorkOrders = useMemo(
    () => filterWorkOrdersForUser(workOrders, currentUser),
    [workOrders, currentUser]
  );

  const activeWos = useMemo(() => {
    return visibleWorkOrders.filter(
      (w) => w.approvalStatus === 'APPROVED' || w.status === 'Konstruksi' || w.status === 'Verifikasi SJ' || w.status === 'Selesai' || w.status === 'Closeout'
    );
  }, [visibleWorkOrders]);

  // Tab Filtering
  const filteredWos = useMemo(() => {
    let list = activeWos;

    if (activeTab === 'menunggu_verif_progress') {
      list = list.filter((w) => w.progressStatus === 'MENUNGGU_VERIFIKASI_PROGRESS');
    } else if (activeTab === 'menunggu_sj') {
      list = list.filter((w) => (w.vendorReceiptConfirmed || w.suratJalanNumber || w.suratJalanPhoto) && w.sjVerificationStatus !== 'SESUAI');
    } else if (activeTab === 'jasa_belum_mulai') {
      list = list.filter((w) => {
        const jProg = w.progressJasa !== undefined ? w.progressJasa : calculateJasaProgress(getWoJasaItems(w));
        return jProg === 0;
      });
    } else if (activeTab === 'konstruksi') {
      list = list.filter((w) => {
        const jProg = w.progressJasa !== undefined ? w.progressJasa : calculateJasaProgress(getWoJasaItems(w));
        return jProg > 0 && jProg < 100;
      });
    } else if (activeTab === 'jasa_selesai') {
      list = list.filter((w) => {
        const jProg = w.progressJasa !== undefined ? w.progressJasa : calculateJasaProgress(getWoJasaItems(w));
        return jProg >= 100;
      });
    } else if (activeTab === 'realisasi') {
      list = list.filter((w) => Boolean(w.vendorRealizationSubmitted));
    } else if (activeTab === 'closeout') {
      list = list.filter((w) => w.progressJasaLocked);
    }

    if (!searchTerm.trim()) return list;

    const term = searchTerm.toLowerCase();
    return list.filter(
      (w) =>
        w.id.toLowerCase().includes(term) ||
        w.customerName.toLowerCase().includes(term) ||
        w.vendor.toLowerCase().includes(term) ||
        (w.spkNumber && w.spkNumber.toLowerCase().includes(term)) ||
        (w.suratJalanNumber && w.suratJalanNumber.toLowerCase().includes(term)) ||
        (w.supervisor1 && w.supervisor1.toLowerCase().includes(term)) ||
        (w.supervisor2 && w.supervisor2.toLowerCase().includes(term))
    );
  }, [activeWos, activeTab, searchTerm, getWoJasaItems]);

  const safePage = Math.min(page, Math.max(1, Math.ceil(filteredWos.length / pageSize)));
  const paginatedWos = filteredWos.slice((safePage - 1) * pageSize, safePage * pageSize);

  // Statistik Ringkasan
  const summaryStats = useMemo(() => {
    const total = activeWos.length;
    const menungguVerifProgress = activeWos.filter((w) => w.progressStatus === 'MENUNGGU_VERIFIKASI_PROGRESS').length;
    const menungguSj = activeWos.filter((w) => (w.vendorReceiptConfirmed || w.suratJalanNumber || w.suratJalanPhoto) && w.sjVerificationStatus !== 'SESUAI').length;
    const jasaBelumMulai = activeWos.filter((w) => {
      const jProg = w.progressJasa !== undefined ? w.progressJasa : calculateJasaProgress(getWoJasaItems(w));
      return jProg === 0;
    }).length;
    const dalamKonstruksi = activeWos.filter((w) => {
      const jProg = w.progressJasa !== undefined ? w.progressJasa : calculateJasaProgress(getWoJasaItems(w));
      return jProg > 0 && jProg < 100;
    }).length;
    const jasaSelesai = activeWos.filter((w) => {
      const jProg = w.progressJasa !== undefined ? w.progressJasa : calculateJasaProgress(getWoJasaItems(w));
      return jProg >= 100;
    }).length;
    const menungguRealisasi = activeWos.filter((w) => Boolean(w.vendorRealizationSubmitted)).length;
    const closeout = activeWos.filter((w) => w.progressJasaLocked).length;
    return { total, menungguVerifProgress, menungguSj, jasaBelumMulai, dalamKonstruksi, jasaSelesai, menungguRealisasi, closeout };
  }, [activeWos, getWoJasaItems]);

  // --------------------------------------------------------------------------
  // Handlers: Verifikasi Material Diterima (Surat Jalan)
  // --------------------------------------------------------------------------
  const loadSjMaterialsForTab = (wo: WorkOrderRecord, sjNumber: string) => {
    // Cari transaksi spesifik atau list surat jalan
    const specificTx = vendorPickupTransactions.find((tx) => tx.woId === wo.id && tx.suratJalanNumber === sjNumber);
    const specificSj = (wo.suratJalanList || []).find((s) => s.suratJalanNumber === sjNumber);

    const resNoForSj = specificTx?.reservationNumber || specificSj?.reservationNumber || '';
    const isNonSapSj = Boolean(
      specificSj?.channel === 'NON_SAP' ||
      (resNoForSj && wo.reservationNumberNonStock && resNoForSj === wo.reservationNumberNonStock) ||
      (sjNumber && sjNumber.toLowerCase().includes('nonsap'))
    );
    const isSapSj = Boolean(
      specificSj?.channel === 'SAP' ||
      (!isNonSapSj &&
      ((resNoForSj && wo.reservationNumber && resNoForSj === wo.reservationNumber) ||
        (sjNumber && sjNumber.toLowerCase().includes('sap'))))
    );

    const allItems = (wo.materials || []).map((m) => {
      const alloc = m.qtyAllocated || m.qtyReksis || 1;
      const isTiang = (m.kategori || '').toUpperCase().includes('TIANG') ||
        m.material.toLowerCase().includes('pole;concrete') ||
        m.material.toLowerCase().startsWith('tiang beton') ||
        (m.material.toLowerCase().includes('tiang') && !m.material.toLowerCase().includes('serandang')) ||
        (m.kode && m.kode.toLowerCase().includes('tng'));

      const resSap = m.qtyReservedSap !== undefined ? m.qtyReservedSap : (isTiang ? 0 : (m.qtyReserved || 0));
      const resNonSap = m.qtyReservedNonSap !== undefined ? m.qtyReservedNonSap : (isTiang ? (m.qtyReserved || 0) : 0);
      const takenSap = m.qtyTakenSap !== undefined ? m.qtyTakenSap : (isTiang ? 0 : Math.min(m.qtyTaken || 0, resSap || alloc));
      const takenNonSap = m.qtyTakenNonSap !== undefined ? m.qtyTakenNonSap : (isTiang ? (m.qtyTaken || 0) : Math.max(0, (m.qtyTaken || 0) - takenSap));

      let vendorClaim = 0;
      let currentVerifiedTaken: number | undefined;
      if (specificSj && specificSj.items && specificSj.items.length > 0) {
        const found = specificSj.items.find((it) => it.material === m.material);
        vendorClaim = found ? (found.qtyVendorClaim ?? found.qtyTaken) : 0;
        currentVerifiedTaken = found ? found.qtyTaken : 0;
      } else if (specificTx) {
        const found = specificTx.items.find((it) => it.material === m.material);
        vendorClaim = found ? found.qtyTakenCurrent : 0;
      } else {
        vendorClaim = m.qtyTaken !== undefined ? m.qtyTaken : alloc;
      }

      // Filter & koreksi jika SJ khusus Non-SAP atau SAP namun data lama masih menyertakan material jalur sebelah
      if (isNonSapSj && wo.reservationNumber) {
        if (takenNonSap === 0 && resNonSap === 0) {
          vendorClaim = 0;
        } else if (takenNonSap > 0 && vendorClaim > takenNonSap) {
          vendorClaim = takenNonSap;
        }
      } else if (isSapSj && wo.reservationNumberNonStock) {
        if (takenSap === 0 && resSap === 0) {
          vendorClaim = 0;
        } else if (takenSap > 0 && vendorClaim > takenSap) {
          vendorClaim = takenSap;
        }
      }

      return {
        material: m.material,
        unit: m.unit || 'Buah',
        qtyAllocated: alloc,
        qtyVendorClaim: vendorClaim,
        qtyTaken: currentVerifiedTaken !== undefined ? currentVerifiedTaken : vendorClaim,
        note: m.verificationNote || '',
      };
    });

    // Tampilkan hanya item yang benar-benar diambil pada Surat Jalan ini (qtyVendorClaim > 0).
    // Jika semua 0 (fallback), tampilkan seluruh daftar.
    const claimedOnly = allItems.filter((it) => it.qtyVendorClaim > 0);
    setVerifSjMaterials(claimedOnly.length > 0 ? claimedOnly : allItems);
  };

  const handleOpenVerifSj = (wo: WorkOrderRecord, targetSjNumber?: string) => {
    setVerifSjWo(wo);
    setVerifSjOfficer(wo.supervisor1 || wo.supervisor || 'Hasian Sitorus (TC Lola Konstruksi)');
    setVerifSjNotes(wo.sjVerificationNotes || '');

    // Kumpulkan daftar nomor SJ dari wo.suratJalanList dan vendorPickupTransactions
    const allSjNumbers = Array.from(
      new Set([
        ...(wo.suratJalanList || []).map((s) => s.suratJalanNumber),
        ...vendorPickupTransactions.filter((tx) => tx.woId === wo.id).map((tx) => tx.suratJalanNumber),
        ...(wo.suratJalanNumber ? [wo.suratJalanNumber] : []),
      ])
    ).filter(Boolean);

    // Utamakan buka tab Surat Jalan yang masih berstatus Menunggu (belum SESUAI)
    const firstUnverifiedSj = allSjNumbers.find((sjNo) => {
      const matchedSj = (wo.suratJalanList || []).find((s) => s.suratJalanNumber === sjNo);
      const matchedTx = vendorPickupTransactions.find((t) => t.woId === wo.id && t.suratJalanNumber === sjNo);
      return matchedSj?.status !== 'SESUAI' && matchedTx?.status !== 'SESUAI';
    });

    const initialSj = targetSjNumber || firstUnverifiedSj || allSjNumbers[0] || wo.suratJalanNumber || 'SJ-01';
    setActiveSjTab(initialSj);
    loadSjMaterialsForTab(wo, initialSj);
  };

  const handleSwitchSjTab = (sjNumber: string) => {
    if (!verifSjWo) return;
    setActiveSjTab(sjNumber);
    loadSjMaterialsForTab(verifSjWo, sjNumber);
  };

  const handleUpdateVerifSjQty = (idx: number, valStr: string) => {
    const val = parseFloat(valStr);
    const num = isNaN(val) ? 0 : Math.max(0, val);
    setVerifSjMaterials((prev) => {
      const copy = [...prev];
      copy[idx] = { ...copy[idx], qtyTaken: num };
      return copy;
    });
  };

  const handleSaveVerifSj = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canVerifyAsPengawas) {
      showToast('⚠️ Hanya Pengawas / Admin WO / Super Admin yang berwenang memverifikasi Surat Jalan.');
      return;
    }
    if (!verifSjWo) return;

    const currentWoId = verifSjWo.id;
    const currentSjTab = activeSjTab;
    const anySelisih = verifSjMaterials.some((it) => it.qtyTaken !== it.qtyVendorClaim);

    pengawasVerifyReceipt(
      currentWoId,
      verifSjMaterials.map((it) => ({
        material: it.material,
        qtyTaken: it.qtyTaken,
        qtyVendorClaim: it.qtyVendorClaim,
        note: it.note,
      })),
      verifSjNotes,
      verifSjOfficer,
      currentSjTab
    );

    const targetStatus = anySelisih ? ('ADA_SELISIH' as const) : ('SESUAI' as const);

    // Kumpulkan semua nomor SJ pada WO ini untuk mengecek apakah masih ada SJ lain yang belum diverifikasi
    const allSjNumbers = Array.from(
      new Set([
        ...(verifSjWo.suratJalanList || []).map((s) => s.suratJalanNumber),
        ...vendorPickupTransactions.filter((tx) => tx.woId === currentWoId).map((tx) => tx.suratJalanNumber),
        ...(verifSjWo.suratJalanNumber ? [verifSjWo.suratJalanNumber] : []),
      ])
    ).filter(Boolean);

    const prevList = verifSjWo.suratJalanList || [];
    const exists = prevList.some((s) => s.suratJalanNumber === currentSjTab);
    const updatedList = exists
      ? prevList.map((s) =>
          s.suratJalanNumber === currentSjTab
            ? { ...s, status: targetStatus, verifiedAt: new Date().toISOString(), verifiedBy: verifSjOfficer }
            : s
        )
      : [
          ...prevList,
          {
            suratJalanNumber: currentSjTab,
            suratJalanDate: new Date().toISOString(),
            status: targetStatus,
            verifiedAt: new Date().toISOString(),
            verifiedBy: verifSjOfficer,
          },
        ];

    // Cari apakah masih ada SJ lain yang belum diverifikasi
    const nextUnverifiedSj = allSjNumbers.find((sjNo) => {
      if (sjNo === currentSjTab) return false;
      const matchedSj = updatedList.find((s) => s.suratJalanNumber === sjNo);
      const matchedTx = vendorPickupTransactions.find((t) => t.woId === currentWoId && t.suratJalanNumber === sjNo);
      const st = matchedSj?.status || matchedTx?.status;
      return st !== 'SESUAI' && st !== 'ADA_SELISIH';
    });

    if (nextUnverifiedSj) {
      const nextWoState: WorkOrderRecord = {
        ...verifSjWo,
        suratJalanList: updatedList,
      };
      setVerifSjWo(nextWoState);
      setActiveSjTab(nextUnverifiedSj);
      loadSjMaterialsForTab(nextWoState, nextUnverifiedSj);
      showToast(`✅ SJ ${currentSjTab} disahkan! Lanjut memeriksa dokumen berikutnya: ${nextUnverifiedSj}`);
    } else {
      setVerifSjWo(null);
      showToast(`✅ Seluruh Surat Jalan untuk WO ${currentWoId} telah selesai diverifikasi!`);
    }
  };

  // --------------------------------------------------------------------------
  // Handlers: Update Progres Jasa Lapangan Berbasis Kelompok Jasa WO
  // --------------------------------------------------------------------------
  const handleOpenProgressModal = (wo: WorkOrderRecord) => {
    setProgressWo(wo);
    const initialItems = getWoJasaItems(wo).map((it) => ({ ...it }));
    setProgressJasaItems(initialItems);
    const hasPendingDraft =
      wo.progressStatus === 'MENUNGGU_VERIFIKASI_PROGRESS' &&
      Array.isArray(wo.pendingJasaItems) &&
      wo.pendingJasaItems.length > 0;
    const currentJasa = hasPendingDraft
      ? calculateJasaProgress(initialItems)
      : wo.progressJasa !== undefined
      ? wo.progressJasa
      : calculateJasaProgress(initialItems);
    setProgressVal(currentJasa);
    setProgressNote(wo.catatan || '');
  };

  const handleUpdateItemRealisasi = (idx: number, realisasiVal: number) => {
    setProgressJasaItems((prev) => {
      const copy = [...prev];
      const item = { ...copy[idx] };
      const safeVal = Math.max(0, realisasiVal);
      item.qtyRealisasi = safeVal;
      item.progresPersen = item.qtyTarget > 0 ? Math.min(100, Math.round((safeVal / item.qtyTarget) * 100)) : (safeVal > 0 ? 100 : 0);
      copy[idx] = item;
      
      const newTotal = calculateJasaProgress(copy);
      setProgressVal(newTotal);
      return copy;
    });
  };

  const handleSetItemPercent = (idx: number, pct: number) => {
    setProgressJasaItems((prev) => {
      const copy = [...prev];
      const item = { ...copy[idx] };
      item.progresPersen = pct;
      if (pct === 100) {
        item.qtyRealisasi = item.qtyTarget;
      } else if (pct === 0) {
        item.qtyRealisasi = 0;
      } else {
        item.qtyRealisasi = Math.round(((item.qtyTarget * pct) / 100) * 10000) / 10000;
      }
      copy[idx] = item;
      
      const newTotal = calculateJasaProgress(copy);
      setProgressVal(newTotal);
      return copy;
    });
  };

  const handleSetAll100Percent = () => {
    setProgressJasaItems((prev) => {
      const copy = prev.map((it) => ({
        ...it,
        qtyRealisasi: it.qtyTarget,
        progresPersen: 100,
      }));
      const newTotal = calculateJasaProgress(copy);
      setProgressVal(newTotal);
      return copy;
    });
  };

  const handleResetAll = () => {
    setProgressJasaItems((prev) => {
      const copy = prev.map((it) => ({
        ...it,
        qtyRealisasi: 0,
        progresPersen: 0,
      }));
      const newTotal = calculateJasaProgress(copy);
      setProgressVal(newTotal);
      return copy;
    });
  };

  const handleSaveProgress = (e: React.FormEvent) => {
    e.preventDefault();
    if (!progressWo) return;

    const matProg = calculateMaterialProgress(progressWo);
    const jasaProg = progressVal;
    const overallProg = Math.round(((matProg + jasaProg) / 2) * 100) / 100;

    updateWoProgress(
      progressWo.id,
      overallProg,
      progressNote.trim(),
      matProg,
      jasaProg,
      progressJasaItems
    );

    showToast(`✅ Progres Jasa Konstruksi ${progressWo.id} berhasil diperbarui (${jasaProg}%)`);
    setProgressWo(null);
  };

  const handleApproveProgressVendor = () => {
    if (!canVerifyAsPengawas) {
      showToast('⚠️ Hanya Pengawas / Admin WO / Super Admin yang berwenang menyetujui progres jasa.');
      return;
    }
    if (!progressWo) return;
    const verifierOfficer = progressWo.supervisor1 || progressWo.supervisor || 'Hasian Sitorus (TC Lola Konstruksi)';
    pengawasApproveProgress(progressWo.id, verifierOfficer, progressNote.trim(), progressJasaItems);
    setProgressWo(null);
  };

  const handleOpenRejectModal = () => {
    if (!canVerifyAsPengawas) {
      showToast('⚠️ Hanya Pengawas / Admin WO / Super Admin yang berwenang menolak progres jasa.');
      return;
    }
    setRejectModalWo(progressWo);
    setRejectReasonInput('');
  };

  const handleConfirmReject = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canVerifyAsPengawas) {
      showToast('⚠️ Hanya Pengawas / Admin WO / Super Admin yang berwenang menolak progres jasa.');
      return;
    }
    if (!rejectModalWo) return;
    if (!rejectReasonInput.trim()) {
      showToast('Harap masukkan alasan penolakan progres');
      return;
    }
    const verifierOfficer = rejectModalWo.supervisor1 || rejectModalWo.supervisor || 'Hasian Sitorus (TC Lola Konstruksi)';
    pengawasRejectProgress(rejectModalWo.id, verifierOfficer, rejectReasonInput.trim());
    setRejectModalWo(null);
    setProgressWo(null);
  };

  // --------------------------------------------------------------------------
  // Handlers: Verifikasi Realisasi Terpasang & Retur Gudang (Opsi 1 Auto-Lock dari Jasa)
  // --------------------------------------------------------------------------
  const handleOpenVerifRealization = (wo: WorkOrderRecord) => {
    const isLockedHistorical = wo.returStatus === 'RETUR_DISETUJUI';
    if (!isLockedHistorical) {
      const jasaGate = getTug10JasaGateStatus(wo);
      if (!jasaGate.ready) {
        showToast(`🔒 ${jasaGate.reason || 'Progres Jasa wajib disahkan & Closeout terlebih dahulu.'}`);
        return;
      }
    }

    setVerifRealizationWo(wo);
    setVerifRealizationOfficer(wo.supervisor1 || wo.supervisor || 'Hasian Sitorus (TC Lola Konstruksi)');
    setVerifRealizationNotes(wo.pengawasRealizationNotes || '');

    const takenMats = (wo.materials || []).filter((m) => (m.qtyTaken || 0) > 0);
    const autoRows = computeAutoMaterialRealizationFromJasa(wo);
    const autoMap = new Map(autoRows.map((r) => [r.material, r]));

    const items = takenMats.map((m) => {
      const taken = m.qtyTaken || 0;
      const auto = autoMap.get(m.material);
      const vInstalled = isLockedHistorical
        ? (m.qtyInstalled !== undefined ? m.qtyInstalled : (auto?.qtyInstalled ?? taken))
        : (auto?.qtyInstalled ?? (m.qtyInstalled !== undefined ? m.qtyInstalled : taken));
      const vReturned = Math.max(0, taken - vInstalled);

      return {
        material: m.material,
        unit: m.unit || 'Buah',
        qtyTaken: taken,
        qtyVendorInstalled: vInstalled,
        qtyVendorReturned: vReturned,
        qtyInstalled: vInstalled,
        qtyReturned: vReturned,
        jasaSourceLabel: auto?.jasaSourceLabel,
        note: m.verificationNote || m.vendorNotes || auto?.notes || '',
      };
    });
    setVerifRealizationItems(items);
  };

  const handleSaveRealization = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canVerifyAsPengawas) {
      showToast('⚠️ Hanya Pengawas / Admin WO / Super Admin yang berwenang mengesahkan realisasi material & retur.');
      return;
    }
    if (!verifRealizationWo) return;

    const unbalanced = verifRealizationItems.find(
      (it) => Math.abs((it.qtyInstalled || 0) + (it.qtyReturned || 0) - (it.qtyTaken || 0)) > 1e-6
    );
    if (unbalanced) {
      showToast(
        `⚠️ Neraca material "${unbalanced.material}" belum sesuai: Terpasang (${unbalanced.qtyInstalled}) + Retur (${unbalanced.qtyReturned}) harus = Diambil (${unbalanced.qtyTaken}).`
      );
      return;
    }

    pengawasVerifyRealization(
      verifRealizationWo.id,
      verifRealizationItems.map((it) => ({
        material: it.material,
        qtyInstalled: it.qtyInstalled,
        qtyReturned: it.qtyReturned,
        verificationNote: it.note,
      })),
      verifRealizationNotes,
      verifRealizationOfficer
    );

    setVerifRealizationWo(null);
  };

  return (
    <div className="space-y-6">
      {/* Header Info */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200/90 shadow-2xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-purple-50 border border-purple-200 flex items-center justify-center shrink-0">
            <FileCheck2 className="w-6 h-6 text-purple-600" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-base font-black text-slate-900 uppercase tracking-tight">
                Verifikasi & Progres Lapangan
              </h1>
              <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-purple-100 text-purple-700">
                Menu Pengawas Lapangan
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Verifikasi fisik Surat Jalan material keluar gudang, pemantauan progres pengerjaan lapangan (%), dan pemantauan retur sisa material gudang.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setCurrentPage('reservasi-material')}
            className="px-3.5 py-2 text-xs font-bold text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-xl transition flex items-center gap-1.5 cursor-pointer shadow-2xs"
          >
            <span>Ke Menu Reservasi Material</span>
            <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
          </button>
        </div>
      </div>

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div 
          onClick={() => setActiveTab('all')}
          className={`p-4 rounded-2xl border transition cursor-pointer shadow-2xs ${
            activeTab === 'all' ? 'bg-purple-50/60 border-purple-300 ring-2 ring-purple-500/20' : 'bg-white border-slate-200/90 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Total WO Konstruksi</span>
            <div className="w-8 h-8 rounded-lg bg-purple-100 text-purple-600 flex items-center justify-center">
              <HardHat className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2 text-2xl font-black text-slate-900">{summaryStats.total}</div>
          <div className="text-[11px] text-slate-500 mt-0.5">Seluruh WO pengawasan lapangan</div>
        </div>

        <div 
          onClick={() => setActiveTab('menunggu_sj')}
          className={`p-4 rounded-2xl border transition cursor-pointer shadow-2xs ${
            activeTab === 'menunggu_sj' ? 'bg-amber-50/60 border-amber-300 ring-2 ring-amber-500/20' : 'bg-white border-slate-200/90 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-amber-700 uppercase tracking-wider">Verifikasi Surat Jalan</span>
            <div className="w-8 h-8 rounded-lg bg-amber-100 text-amber-600 flex items-center justify-center">
              <FileCheck2 className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2 text-2xl font-black text-amber-700">{summaryStats.menungguSj}</div>
          <div className="text-[11px] text-amber-600 mt-0.5">Menunggu pencocokan fisik SJ</div>
        </div>

        <div 
          onClick={() => setActiveTab('konstruksi')}
          className={`p-4 rounded-2xl border transition cursor-pointer shadow-2xs ${
            activeTab === 'konstruksi' ? 'bg-blue-50/60 border-blue-300 ring-2 ring-blue-500/20' : 'bg-white border-slate-200/90 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-blue-700 uppercase tracking-wider">Jasa Berjalan (1-99%)</span>
            <div className="w-8 h-8 rounded-lg bg-blue-100 text-blue-600 flex items-center justify-center">
              <TrendingUp className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2 text-2xl font-black text-blue-700">{summaryStats.dalamKonstruksi}</div>
          <div className="text-[11px] text-blue-600 mt-0.5">Konstruksi aktif di lapangan</div>
        </div>

        <div 
          onClick={() => setActiveTab('realisasi')}
          className={`p-4 rounded-2xl border transition cursor-pointer shadow-2xs ${
            activeTab === 'realisasi' ? 'bg-emerald-50/60 border-emerald-300 ring-2 ring-emerald-500/20' : 'bg-white border-slate-200/90 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-emerald-700 uppercase tracking-wider">Laporan Retur Sisa</span>
            <div className="w-8 h-8 rounded-lg bg-emerald-100 text-emerald-600 flex items-center justify-center">
              <RotateCcw className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2 text-2xl font-black text-emerald-700">{summaryStats.menungguRealisasi}</div>
          <div className="text-[11px] text-emerald-600 mt-0.5">Monitoring barang sisa ke gudang</div>
        </div>
      </div>

      {/* Filter Tabs & Search Bar (Clean, User-Friendly & No Ugly Scrollbar) */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200/90 shadow-2xs space-y-3">
        {/* Baris 1: Pencarian & Info Total */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative w-full sm:w-96">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              placeholder="Cari No. WO, SPK, Pelanggan, Vendor, Surat Jalan..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-9 pr-3 py-2 bg-slate-50 hover:bg-slate-100/60 focus:bg-white border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-purple-500/20 focus:border-purple-500 transition shadow-2xs"
            />
          </div>
          <div className="text-xs text-slate-500 flex items-center gap-1.5 self-end sm:self-auto font-medium">
            <span>Menampilkan</span>
            <span className="font-bold text-slate-900 bg-slate-100 px-2 py-0.5 rounded-md font-mono">{filteredWos.length}</span>
            <span>dari</span>
            <span className="font-bold text-slate-700 font-mono">{activeWos.length}</span>
            <span>Work Order</span>
          </div>
        </div>

        {/* Baris 2: Filter Utama yang Ringkas & Penting Saja */}
        <div className="flex items-center gap-1.5 overflow-x-auto sm:flex-wrap p-1 bg-slate-100/80 rounded-xl border border-slate-200/70">
          {/* 1. Semua */}
          <button
            type="button"
            onClick={() => setActiveTab('all')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'all'
                ? 'bg-purple-600 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900 hover:bg-white/80'
            }`}
          >
            <span>Semua</span>
            <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono font-bold ${
              activeTab === 'all' ? 'bg-purple-700 text-purple-100' : 'bg-slate-200/80 text-slate-600'
            }`}>
              {activeWos.length}
            </span>
          </button>

          {/* 2. Verifikasi SJ */}
          <button
            type="button"
            onClick={() => setActiveTab('menunggu_sj')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'menunggu_sj'
                ? 'bg-purple-600 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900 hover:bg-white/80'
            }`}
          >
            <FileCheck2 className={`w-3.5 h-3.5 ${activeTab === 'menunggu_sj' ? 'text-white' : 'text-slate-400'}`} />
            <span>Verif SJ</span>
            <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono font-bold ${
              activeTab === 'menunggu_sj' ? 'bg-purple-700 text-purple-100' : 'bg-slate-200/80 text-slate-600'
            }`}>
              {summaryStats.menungguSj}
            </span>
          </button>

          {/* 3. Verifikasi Progres Vendor */}
          <button
            type="button"
            onClick={() => setActiveTab('menunggu_verif_progress')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'menunggu_verif_progress'
                ? 'bg-amber-500 text-white shadow-xs'
                : summaryStats.menungguVerifProgress > 0
                ? 'bg-amber-50 text-amber-900 hover:bg-amber-100 border border-amber-300'
                : 'text-slate-600 hover:text-slate-900 hover:bg-white/80'
            }`}
          >
            <Clock className={`w-3.5 h-3.5 ${activeTab === 'menunggu_verif_progress' ? 'text-white' : 'text-amber-600'}`} />
            <span>Verif Progres</span>
            <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono font-bold ${
              activeTab === 'menunggu_verif_progress'
                ? 'bg-amber-600 text-white'
                : summaryStats.menungguVerifProgress > 0
                ? 'bg-amber-500 text-white animate-pulse'
                : 'bg-slate-200/80 text-slate-600'
            }`}>
              {summaryStats.menungguVerifProgress}
            </span>
          </button>

          {/* 4. Retur Sisa (TUG-10) */}
          <button
            type="button"
            onClick={() => setActiveTab('realisasi')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'realisasi'
                ? 'bg-purple-600 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900 hover:bg-white/80'
            }`}
          >
            <RotateCcw className={`w-3.5 h-3.5 ${activeTab === 'realisasi' ? 'text-white' : 'text-slate-400'}`} />
            <span>Retur Sisa</span>
            <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono font-bold ${
              activeTab === 'realisasi' ? 'bg-purple-700 text-purple-100' : 'bg-slate-200/80 text-slate-600'
            }`}>
              {summaryStats.menungguRealisasi}
            </span>
          </button>

          {/* 5. Closeout */}
          <button
            type="button"
            onClick={() => setActiveTab('closeout')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'closeout'
                ? 'bg-purple-600 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900 hover:bg-white/80'
            }`}
          >
            <Lock className={`w-3.5 h-3.5 ${activeTab === 'closeout' ? 'text-white' : 'text-slate-400'}`} />
            <span>Closeout</span>
            <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono font-bold ${
              activeTab === 'closeout' ? 'bg-purple-700 text-purple-100' : 'bg-slate-200/80 text-slate-600'
            }`}>
              {summaryStats.closeout}
            </span>
          </button>
        </div>
      </div>

      {/* Tabel Verifikasi & Progres Lapangan */}
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs overflow-hidden">
        {/* MOBILE CARD VIEW (< md) */}
        <div className="md:hidden divide-y divide-slate-200">
          {filteredWos.length === 0 ? (
            <div className="py-10 px-4 text-center text-xs text-slate-400">
              <FileCheck2 className="w-9 h-9 mx-auto mb-2 opacity-40 text-purple-500" />
              Tidak ada data Work Order dalam kategori pengawasan ini
            </div>
          ) : (
            paginatedWos.map((wo) => {
              const hasSj = Boolean(wo.vendorReceiptConfirmed || wo.suratJalanNumber || wo.suratJalanPhoto);
              const sjVerified = wo.sjVerificationStatus === 'SESUAI';
              const sjHasSelisih = wo.sjVerificationStatus === 'ADA_SELISIH';
              const matProg = calculateMaterialProgress(wo);
              const woJasaList = getWoJasaItems(wo);
              const jasaProg = wo.progressJasa !== undefined ? wo.progressJasa : calculateJasaProgress(woJasaList);
              const isPendingProg = wo.progressStatus === 'MENUNGGU_VERIFIKASI_PROGRESS';
              const isReportedRetur = Boolean(wo.vendorRealizationSubmitted);
              const isAckRetur = Boolean(wo.pengawasRealizationVerified);
              const returnedCount = (wo.materials || []).filter((m) => (m.qtyReturned || 0) > 0).length;

              return (
                <div key={wo.id} className="p-3.5 space-y-2.5 bg-white">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-mono text-xs font-bold text-blue-700">{wo.id}</div>
                      <div className="font-bold text-slate-900 text-sm leading-snug mt-0.5">
                        {wo.customerName}
                      </div>
                    </div>
                    {wo.progressJasaLocked ? (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-300 flex items-center gap-1 shrink-0">
                        <Lock className="w-3 h-3 text-emerald-600" /> Closeout
                      </span>
                    ) : isPendingProg ? (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-300 shrink-0">
                        🟡 Lapor Progres
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-100 text-slate-700 shrink-0">
                        {wo.category === 'WO Paket 1' ? 'Paket 1' : wo.category === 'WO Paket 2' ? 'Paket 2' : 'Tiang'}
                      </span>
                    )}
                  </div>

                  <div className="text-xs text-slate-600 space-y-0.5">
                    <div className="flex items-center gap-1.5 font-semibold text-slate-700">
                      <Building2 className="w-3.5 h-3.5 text-purple-600 shrink-0" />
                      <span className="truncate">{wo.vendor}</span>
                    </div>
                    {wo.location && (
                      <div className="text-[11px] text-slate-500 line-clamp-1">📍 {wo.location}</div>
                    )}
                  </div>

                  {/* Ringkasan 3 Kolom Progres */}
                  <div className="grid grid-cols-3 gap-1.5 bg-slate-50 p-2 rounded-lg border border-slate-200/80 text-[10.5px]">
                    <div>
                      <span className="text-slate-400 block">Material</span>
                      <b className={matProg === 100 ? 'text-emerald-700' : 'text-amber-700'}>{matProg}%</b>
                    </div>
                    <button
                      type="button"
                      onClick={() => setRekapWo(wo)}
                      className="text-left cursor-pointer"
                    >
                      <span className="text-slate-400 block">Jasa ›</span>
                      <b className={jasaProg === 100 ? 'text-emerald-700' : 'text-blue-700'}>{jasaProg}%</b>
                    </button>
                    <div>
                      <span className="text-slate-400 block">TUG-10</span>
                      <b className={isAckRetur ? 'text-emerald-700' : isReportedRetur ? 'text-amber-700' : 'text-slate-400'}>
                        {isReportedRetur ? (returnedCount > 0 ? `${returnedCount} Retur` : '0 Retur') : '—'}
                      </b>
                    </div>
                  </div>

                  {/* Tombol Aksi Pengawas Mobile */}
                  <div className="flex flex-col gap-1.5 pt-0.5">
                    <div className="grid grid-cols-2 gap-1.5">
                      {hasSj ? (
                        <button
                          type="button"
                          onClick={() => handleOpenVerifSj(wo)}
                          className={`py-2 px-2.5 rounded-xl font-bold text-xs flex items-center justify-center gap-1 transition cursor-pointer ${
                            sjVerified
                              ? 'bg-emerald-50 text-emerald-800 border border-emerald-300'
                              : sjHasSelisih
                              ? 'bg-rose-50 text-rose-800 border border-rose-300'
                              : 'bg-amber-50 text-amber-900 border border-amber-300'
                          }`}
                        >
                          <FileCheck2 className="w-3.5 h-3.5 shrink-0" />
                          <span>{sjVerified ? 'SJ Sesuai ✓' : sjHasSelisih ? 'SJ Selisih !' : 'Verif SJ'}</span>
                        </button>
                      ) : (
                        <div className="py-2 px-2.5 bg-slate-50 border border-slate-200 rounded-xl text-slate-400 text-[11px] font-medium flex items-center justify-center gap-1">
                          <Clock className="w-3.5 h-3.5 shrink-0" />
                          <span>Belum SJ</span>
                        </div>
                      )}

                      <button
                        type="button"
                        onClick={() => handleOpenProgressModal(wo)}
                        className={`py-2 px-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1 transition cursor-pointer shadow-2xs ${
                          isPendingProg
                            ? 'bg-amber-500 hover:bg-amber-600 text-white'
                            : wo.progressJasaLocked
                            ? 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300'
                            : 'bg-blue-600 hover:bg-blue-700 text-white'
                        }`}
                      >
                        {wo.progressJasaLocked ? (
                          <Lock className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        ) : (
                          <TrendingUp className="w-3.5 h-3.5 shrink-0" />
                        )}
                        <span>{isPendingProg ? 'Verif Jasa' : wo.progressJasaLocked ? 'Closeout' : 'Progres %'}</span>
                      </button>
                    </div>

                    {isReportedRetur && (
                      <button
                        type="button"
                        onClick={() => handleOpenVerifRealization(wo)}
                        className={`w-full py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer border ${
                          isAckRetur
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                            : 'bg-amber-500 hover:bg-amber-600 text-white border-amber-600 animate-pulse'
                        }`}
                      >
                        <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          {isAckRetur
                            ? `Realisasi & TUG-10 Disahkan ✓`
                            : `Sahkan Realisasi TUG-10 (${returnedCount > 0 ? `${returnedCount} Retur` : 'Nihil Retur'})`}
                        </span>
                      </button>
                    )}

                    <div className="flex justify-end">
                      <SuperAdminDeleteWoButton wo={wo} size="sm" />
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* DESKTOP TABLE VIEW (md+) */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="bg-[#f8fafc] border-b border-slate-200 text-slate-600 uppercase text-[10px] font-bold tracking-wider">
              <tr className="divide-x divide-slate-200">
                <th className="py-3 px-3.5 min-w-[170px]">NO. WO & SPK</th>
                <th className="py-3 px-3.5 min-w-[165px]">PELANGGAN</th>
                <th className="py-3 px-3.5 min-w-[150px]">LOKASI</th>
                <th className="py-3 px-3.5 min-w-[160px]">VENDOR</th>
                <th className="py-3 px-3.5 min-w-[190px]">PENGAWAS</th>
                <th className="py-3 px-2.5 text-center min-w-[130px] w-32">PROGRES MATERIAL</th>
                <th className="py-3 px-2.5 text-center min-w-[130px] w-32">PROGRES JASA</th>
                <th className="py-3 px-2.5 text-center min-w-[125px] w-32">RETUR SISA GUDANG</th>
                <th className="py-3 px-2.5 text-center min-w-[140px] w-36">AKSI PENGAWAS</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredWos.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-12 text-center text-slate-400">
                    <FileCheck2 className="w-10 h-10 mx-auto mb-2 opacity-40 text-purple-500" />
                    Tidak ada data Work Order dalam kategori pengawasan ini
                  </td>
                </tr>
              ) : (
                paginatedWos.map((wo) => {
                  const hasSj = Boolean(wo.vendorReceiptConfirmed || wo.suratJalanNumber || wo.suratJalanPhoto);
                  const sjVerified = wo.sjVerificationStatus === 'SESUAI';
                  const sjHasSelisih = wo.sjVerificationStatus === 'ADA_SELISIH';

                  // Pengawas 1 & Pengawas 2
                  const p1 = wo.supervisor1 || wo.supervisor || 'Hasian Sitorus (TC Lola Konstruksi)';
                  const p2 = wo.supervisor2 || (wo.category === 'WO Paket 2' ? 'Winnetou Chandra Sadli (Officer Kinerja Konstruksi)' : 'Daud Febrizer (TL Teknik ULP Rangkasbitung)');

                  return (
                    <tr key={wo.id} className="hover:bg-slate-50/70 transition-colors divide-x divide-slate-200">
                      {/* 1. NO. WO & SPK */}
                      <td className="py-3 px-3.5 font-mono font-bold text-blue-700 align-top">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-xs">{wo.id}</span>
                          <span className={`text-[9.5px] px-1.5 py-0.2 rounded font-bold tracking-tight whitespace-nowrap ${
                            wo.category === 'WO Paket 1'
                              ? 'bg-blue-100 text-blue-800 border border-blue-200'
                              : wo.category === 'WO Paket 2'
                              ? 'bg-purple-100 text-purple-800 border border-purple-200'
                              : 'bg-amber-100 text-amber-800 border border-amber-200'
                          }`}>
                            {wo.category === 'WO Paket 1' ? 'Paket 1 (TM)' : wo.category === 'WO Paket 2' ? 'Paket 2 (TR)' : 'Tiang Beton'}
                          </span>
                        </div>
                        {wo.spkNumber && (
                          <div className="text-[10px] text-slate-500 font-normal font-sans mt-1">
                            <span className="text-slate-400 font-medium">SPK:</span>{' '}
                            <span className="font-mono text-[9.5px] text-slate-700">{wo.spkNumber}</span>
                          </div>
                        )}
                      </td>

                      {/* 2. PELANGGAN (Kolom Sendiri) */}
                      <td className="py-3 px-3.5 align-top">
                        <div className="font-semibold text-slate-900 leading-snug text-[11.5px]">{wo.customerName}</div>
                      </td>

                      {/* 2b. LOKASI */}
                      <td className="py-3 px-3.5 align-top">
                        {wo.location ? (
                          <div className="text-[10px] text-slate-500 flex items-start gap-1 leading-snug" title={wo.location}>
                            <span className="shrink-0 mt-0.5">📍</span>
                            <span className="line-clamp-3">{wo.location}</span>
                          </div>
                        ) : (
                          <span className="text-slate-300 italic text-[10px]">—</span>
                        )}
                      </td>

                      {/* 3. VENDOR */}
                      <td className="py-3 px-3.5 align-top">
                        <div className="text-xs font-bold text-slate-800 flex items-start gap-1.5 leading-snug">
                          <Building2 className="w-3.5 h-3.5 text-purple-600 shrink-0 mt-0.5" />
                          <span>{wo.vendor}</span>
                        </div>
                        {wo.narahubung && (
                          <div className="text-[10px] text-slate-500 mt-1">
                            Kontak: <span className="text-slate-700 font-medium">{wo.narahubung}</span>
                          </div>
                        )}
                      </td>

                      {/* 4. PENGAWAS (Pengawas 1 & 2) */}
                      <td className="py-3 px-3.5 align-top">
                        {(() => {
                          const s1 = parseSupervisor(p1);
                          const s2 = parseSupervisor(p2);
                          return (
                            <div className="flex flex-col gap-1.5 py-0.5">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span className="text-[8.5px] font-black px-1.5 py-0.5 rounded bg-blue-100 text-blue-800 border border-blue-200 shrink-0">P1</span>
                                <div className="min-w-0 flex items-baseline gap-1 truncate">
                                  <span className="font-bold text-slate-800 text-[11px] truncate">{s1.name}</span>
                                  {s1.role && <span className="text-[9.5px] text-slate-500 font-medium truncate shrink-0">({s1.role})</span>}
                                </div>
                              </div>
                              {p2 && (
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <span className="text-[8.5px] font-black px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200 shrink-0">P2</span>
                                  <div className="min-w-0 flex items-baseline gap-1 truncate">
                                    <span className="font-semibold text-slate-700 text-[10.5px] truncate">{s2.name}</span>
                                    {s2.role && <span className="text-[9.5px] text-slate-500 font-normal truncate shrink-0">({s2.role})</span>}
                                  </div>
                                </div>
                              )}
                            </div>
                          );
                        })()}
                      </td>

                      {/* 5. Progres Material */}
                      <td className="py-3 px-2.5 text-center align-middle">
                        {(() => {
                          const matProg = calculateMaterialProgress(wo);
                          return (
                            <div className="flex flex-col items-center gap-1 w-24 mx-auto">
                              <span className={`text-[13px] font-black tabular-nums ${matProg === 100 ? 'text-emerald-600' : matProg > 0 ? 'text-amber-600' : 'text-slate-400'}`}>
                                {matProg}%
                              </span>
                              <div className="w-full bg-slate-200 rounded-full h-1.5 overflow-hidden">
                                <div
                                  className={`h-full rounded-full transition-all duration-300 ${matProg === 100 ? 'bg-emerald-500' : matProg > 0 ? 'bg-amber-400' : 'bg-slate-300'}`}
                                  style={{ width: `${matProg}%` }}
                                />
                              </div>
                              <span className={`text-[9px] font-semibold ${matProg === 100 ? 'text-emerald-600' : matProg > 0 ? 'text-amber-600' : 'text-slate-400'}`}>
                                {matProg === 100 ? '✓ Selesai' : matProg > 0 ? 'Sebagian' : wo.status === 'Verifikasi SJ' ? 'Menunggu Verif' : 'Belum Diambil'}
                              </span>
                            </div>
                          );
                        })()}
                      </td>

                      {/* 6. Progres Jasa Konstruksi */}
                      <td className="py-3 px-2.5 text-center align-middle">
                        {(() => {
                          const woJasaList = getWoJasaItems(wo);
                          const jasaProg = wo.progressJasa !== undefined ? wo.progressJasa : calculateJasaProgress(woJasaList);
                          const completedJasaItems = woJasaList.filter((j) => (j.progresPersen || 0) >= 100).length;
                          const pendingProg = Array.isArray(wo.pendingJasaItems) && wo.pendingJasaItems.length > 0 ? calculateJasaProgress(wo.pendingJasaItems) : null;
                          const isPending = wo.progressStatus === 'MENUNGGU_VERIFIKASI_PROGRESS';
                          const isApproved = wo.progressStatus === 'DISETUJUI';
                          const isRejected = wo.progressStatus === 'DITOLAK';

                          return (
                            <button
                              type="button"
                              onClick={() => setRekapWo(wo)}
                              title="Klik untuk melihat rincian capaian per kelompok & sub-bab jasa (read-only)"
                              className="group flex flex-col items-center gap-1 w-28 mx-auto p-1.5 -m-1.5 rounded-xl hover:bg-slate-100 hover:shadow-xs transition text-center cursor-pointer"
                            >
                              <div className="flex items-center gap-1">
                                <span className={`text-[13px] font-black tabular-nums transition group-hover:scale-105 ${jasaProg === 100 ? 'text-emerald-600' : jasaProg > 0 ? 'text-blue-600' : 'text-slate-400'}`}>
                                  {jasaProg}%
                                </span>
                                <Eye className="w-3 h-3 text-slate-400 group-hover:text-blue-600 transition" />
                              </div>
                              <div className="w-full bg-slate-200 rounded-full h-1.5 overflow-hidden">
                                <div
                                  className={`h-full rounded-full transition-all duration-300 ${jasaProg === 100 ? 'bg-emerald-500' : jasaProg >= 50 ? 'bg-blue-500' : jasaProg > 0 ? 'bg-amber-400' : 'bg-slate-300'}`}
                                  style={{ width: `${jasaProg}%` }}
                                />
                              </div>
                              <span className="text-[9px] text-slate-500 font-medium tabular-nums group-hover:text-blue-600">
                                {completedJasaItems}/{woJasaList.length} Selesai
                              </span>

                              {isPending && (
                                <span className="px-1.5 py-0.2 rounded-full text-[8.5px] font-bold bg-amber-100 text-amber-800 border border-amber-300 animate-pulse mt-0.5" title="Vendor mengajukan progres baru">
                                  🟡 Vendor Lapor {pendingProg}%
                                </span>
                              )}
                              {isApproved && (
                                <span className="px-1.5 py-0.2 rounded-full text-[8.5px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200 mt-0.5">
                                  ✓ Terverifikasi
                                </span>
                              )}
                              {isRejected && (
                                <span className="px-1.5 py-0.2 rounded-full text-[8.5px] font-bold bg-rose-100 text-rose-800 border border-rose-200 mt-0.5">
                                  ✗ Ditolak
                                </span>
                              )}
                            </button>
                          );
                        })()}
                      </td>

                      {/* 6. Retur Sisa Gudang */}
                      <td className="py-3 px-2.5 text-center align-top">
                        {(() => {
                          const mats = wo.materials || [];
                          const returnedItems = mats.filter((m) => (m.qtyReturned || 0) > 0);
                          const isReported = Boolean(wo.vendorRealizationSubmitted);
                          const isAcknowledged = Boolean(wo.pengawasRealizationVerified);

                          if (isReported) {
                            if (returnedItems.length > 0) {
                              const st = wo.returStatus;
                              return (
                                <button
                                  type="button"
                                  onClick={() => handleOpenVerifRealization(wo)}
                                  className={`inline-flex flex-col items-center px-2 py-1 rounded-lg border text-left cursor-pointer transition ${
                                    st === 'RETUR_DISETUJUI'
                                      ? 'bg-emerald-50 border-emerald-300 hover:bg-emerald-100'
                                      : st === 'RETUR_DITOLAK'
                                      ? 'bg-rose-50 border-rose-300 hover:bg-rose-100'
                                      : isAcknowledged
                                      ? 'bg-slate-50 border-slate-200 hover:bg-slate-100'
                                      : 'bg-amber-50 border-amber-300 hover:bg-amber-100 shadow-2xs animate-pulse'
                                  }`}
                                  title="Klik untuk memeriksa & mengesahkan rincian sisa material yang diretur ke gudang"
                                >
                                  <span className={`flex items-center gap-1 text-[10px] font-bold whitespace-nowrap ${
                                    st === 'RETUR_DISETUJUI'
                                      ? 'text-emerald-800'
                                      : st === 'RETUR_DITOLAK'
                                      ? 'text-rose-800'
                                      : 'text-amber-800'
                                  }`}>
                                    <RotateCcw className="w-3 h-3 shrink-0" />
                                    <span>{returnedItems.length} Item Diretur</span>
                                  </span>
                                  <span className="text-[9px] text-slate-600 mt-0.5 whitespace-nowrap font-semibold">
                                    {st === 'RETUR_DISETUJUI'
                                      ? '✓ Diterima Gudang'
                                      : st === 'RETUR_DITOLAK'
                                      ? '✕ Ditolak Gudang'
                                      : isAcknowledged
                                      ? '✓ Disahkan • Ke Gudang'
                                      : '⚠️ Wajib Sahkan'}
                                  </span>
                                </button>
                              );
                            }
                            return (
                              <button
                                type="button"
                                onClick={() => handleOpenVerifRealization(wo)}
                                className={`inline-flex flex-col items-center px-2 py-1 rounded-lg border text-left cursor-pointer transition ${
                                  isAcknowledged
                                    ? 'bg-emerald-50 border-emerald-200 hover:bg-emerald-100'
                                    : 'bg-amber-50 border-amber-300 hover:bg-amber-100 shadow-2xs animate-pulse'
                                }`}
                                title={
                                  isAcknowledged
                                    ? 'Realisasi Nihil Retur telah disahkan Pengawas'
                                    : 'Vendor melaporkan seluruh material terpasang (Nihil Retur). Klik untuk mengesahkan TUG-10!'
                                }
                              >
                                <span className={`flex items-center gap-1 text-[10px] font-bold whitespace-nowrap ${
                                  isAcknowledged ? 'text-emerald-800' : 'text-amber-900'
                                }`}>
                                  <CheckCircle2 className={`w-3 h-3 shrink-0 ${isAcknowledged ? 'text-emerald-600' : 'text-amber-600'}`} />
                                  <span>Nihil Retur</span>
                                </span>
                                <span className={`text-[9px] mt-0.5 whitespace-nowrap font-semibold ${
                                  isAcknowledged ? 'text-emerald-700' : 'text-amber-800'
                                }`}>
                                  {isAcknowledged ? '✓ Disahkan' : '⚠️ Wajib Sahkan'}
                                </span>
                              </button>
                            );
                          }

                          if (wo.progressJasaLocked && sjVerified) {
                            return (
                              <span
                                className="text-[9.5px] font-semibold text-slate-500 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded-full inline-block whitespace-nowrap"
                                title="WO telah Closeout — menunggu Vendor mengajukan laporan Realisasi & Retur TUG-10"
                              >
                                Menunggu TUG-10
                              </span>
                            );
                          }

                          return <span className="text-slate-300 text-[11px]">—</span>;
                        })()}
                      </td>

                      {/* 7. Aksi Pengawas */}
                      <td className="py-3 px-2.5 text-center align-top">
                        <div className="flex flex-col gap-1.5 items-center justify-center max-w-[150px] mx-auto">
                          {/* Tombol 1: Verifikasi Surat Jalan (Hanya ada jika vendor sudah upload/konfirmasi SJ) */}
                          {hasSj ? (
                            sjVerified ? (
                              <button
                                type="button"
                                onClick={() => handleOpenVerifSj(wo)}
                                className="w-full py-1.5 px-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 rounded-lg font-bold text-[11px] flex items-center justify-center gap-1 transition shadow-2xs cursor-pointer whitespace-nowrap"
                                title="Surat Jalan telah diverifikasi. Klik untuk melihat atau mengubah data."
                              >
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                                <span>SJ Sesuai ✓</span>
                              </button>
                            ) : sjHasSelisih ? (
                              <button
                                type="button"
                                onClick={() => handleOpenVerifSj(wo)}
                                className="w-full py-1.5 px-2 bg-rose-50 hover:bg-rose-100 text-rose-800 border border-rose-300 rounded-lg font-bold text-[11px] flex items-center justify-center gap-1 transition shadow-2xs cursor-pointer whitespace-nowrap"
                                title="Terdapat selisih fisik vs klaim Surat Jalan. Klik untuk meninjau ulang."
                              >
                                <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                                <span>SJ Selisih !</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleOpenVerifSj(wo)}
                                className="w-full py-1.5 px-2 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 rounded-lg font-bold text-[11px] flex items-center justify-center gap-1 transition shadow-2xs cursor-pointer whitespace-nowrap"
                                title="Vendor telah mengunggah Surat Jalan. Klik untuk verifikasi kesesuaian fisik lapangan."
                              >
                                <FileCheck2 className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                                <span>Verifikasi SJ</span>
                              </button>
                            )
                          ) : (
                            <div
                              className="w-full py-1.5 px-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-400 text-[10px] font-medium flex items-center justify-center gap-1 cursor-default select-none"
                              title="Aksi verifikasi belum tersedia karena vendor belum mengunggah Surat Jalan / konfirmasi pengambilan material dari gudang"
                            >
                              <Clock className="w-3 h-3 text-slate-400 shrink-0" />
                              <span>Belum Upload SJ</span>
                            </div>
                          )}

                          {/* Tombol 2: Update / Verifikasi Progres % -> berubah menjadi Closeout saat terkunci */}
                          {wo.progressStatus === 'MENUNGGU_VERIFIKASI_PROGRESS' ? (
                            <button
                              type="button"
                              onClick={() => handleOpenProgressModal(wo)}
                              className="w-full py-1.5 px-2 bg-amber-500 hover:bg-amber-600 text-white rounded-lg text-[10.5px] font-bold flex items-center justify-center gap-1 transition shadow-xs cursor-pointer whitespace-nowrap animate-pulse"
                              title={`Vendor ${wo.vendor} telah mengajukan progres. Klik untuk verifikasi.`}
                            >
                              <TrendingUp className="w-3.5 h-3.5 shrink-0" />
                              <span>Verif Progres Vendor</span>
                            </button>
                          ) : wo.progressJasaLocked ? (
                            <button
                              type="button"
                              onClick={() => handleOpenProgressModal(wo)}
                              className="w-full py-1.5 px-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 transition shadow-2xs cursor-pointer whitespace-nowrap"
                              title={`WO telah Closeout oleh ${wo.progressLockedBy || 'Pengawas'}. Klik bila ingin melihat rincian atau membuka kembali Closeout.`}
                            >
                              <Lock className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                              <span>Closeout ✓</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleOpenProgressModal(wo)}
                              className="w-full py-1.5 px-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 transition shadow-2xs cursor-pointer whitespace-nowrap"
                            >
                              <TrendingUp className="w-3.5 h-3.5 shrink-0" />
                              <span>Update Progres %</span>
                            </button>
                          )}

                          {/* Tombol 3: Sahkan TUG-10 bila Vendor sudah submit (dan tidak sedang ditolak Gudang menunggu revisi Vendor) */}
                          {wo.vendorRealizationSubmitted && !wo.pengawasRealizationVerified && wo.returStatus !== 'RETUR_DITOLAK' && (
                            <button
                              type="button"
                              onClick={() => handleOpenVerifRealization(wo)}
                              className="w-full py-1.5 px-2 bg-teal-600 hover:bg-teal-700 text-white rounded-lg text-[10.5px] font-bold flex items-center justify-center gap-1 transition shadow-xs cursor-pointer whitespace-nowrap animate-pulse"
                              title="Vendor telah mengajukan Realisasi & TUG-10. Klik untuk mengesahkan."
                            >
                              <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                              <span>Sahkan TUG-10</span>
                            </button>
                          )}

                          <SuperAdminDeleteWoButton wo={wo} size="sm" />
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
          currentPage={safePage}
          totalItems={filteredWos.length}
          itemsPerPage={pageSize}
          onPageChange={setPage}
          onItemsPerPageChange={setPageSize}
          pageSizeOptions={[5, 10, 25, 50]}
        />
      </div>

      {/* ---------------------------------------------------------------------- */}
      {/* MODAL 1: VERIFIKASI SURAT JALAN MATERIAL KELUAR */}
      {/* ---------------------------------------------------------------------- */}
      {verifSjWo && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-white rounded-none sm:rounded-2xl max-w-4xl w-full h-dvh sm:h-auto sm:max-h-[92vh] flex flex-col shadow-2xl border-0 sm:border border-slate-200 animate-in fade-in zoom-in-95 duration-150">
            {/* Header Modal */}
            <div className="p-3.5 sm:p-5 border-b border-slate-200 flex items-center justify-between gap-2 bg-amber-50/50 rounded-none sm:rounded-t-2xl shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                  <FileCheck2 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900 tracking-tight">
                    Verifikasi Surat Jalan (Material Diterima Lapangan): {verifSjWo.id}
                  </h3>
                  <p className="text-xs text-slate-500">
                    Pelanggan: <b className="text-slate-800">{verifSjWo.customerName}</b> | Vendor: <b className="text-slate-800">{verifSjWo.vendor}</b>
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setVerifSjWo(null)}
                className="p-1.5 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-lg transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Body Modal */}
            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {(() => {
                // Kumpulkan semua Surat Jalan yang ada untuk WO ini
                const woTxList = vendorPickupTransactions.filter((tx) => tx.woId === verifSjWo.id);
                const allSjNumbers = Array.from(
                  new Set([
                    ...(verifSjWo.suratJalanList || []).map((s) => s.suratJalanNumber),
                    ...woTxList.map((tx) => tx.suratJalanNumber),
                    ...(verifSjWo.suratJalanNumber ? [verifSjWo.suratJalanNumber] : []),
                  ])
                ).filter(Boolean);

                // Temukan data spesifik berdasarkan activeSjTab
                const curTx = woTxList.find((tx) => tx.suratJalanNumber === activeSjTab);
                const curSjRecord = (verifSjWo.suratJalanList || []).find((s) => s.suratJalanNumber === activeSjTab);

                const currentSjNumber = activeSjTab || verifSjWo.suratJalanNumber || '-';
                const currentResNumber = curTx?.reservationNumber || curSjRecord?.reservationNumber || verifSjWo.reservationNumber || '-';
                const currentGiNumber = curTx?.giNumber || curSjRecord?.giNumber || verifSjWo.giNumber || '-';
                const currentSjDate = curTx?.date || curSjRecord?.suratJalanDate || verifSjWo.suratJalanDate || verifSjWo.vendorReceiptDate || '-';
                const currentNotes = curTx?.notes || curSjRecord?.notes || verifSjWo.vendorReceiptNotes || 'Material diambil dari gudang sesuai alokasi Surat Jalan.';

                const cleanPhotos = (arr?: string[]) =>
                  (arr || []).filter((u) => Boolean(u) && !u.includes('photo-1586528116311-ad8dd3c8310d'));

                // Foto Surat Jalan khusus untuk tab SJ ini (tanpa bocor dari SJ lain dan tanpa dummy foto otomatis)
                const sjPhotoList = (curTx || curSjRecord)
                  ? cleanPhotos(curTx?.suratJalanPhotos?.length ? curTx.suratJalanPhotos : curSjRecord?.photos)
                  : cleanPhotos(
                      verifSjWo.suratJalanPhotos && verifSjWo.suratJalanPhotos.length > 0
                        ? verifSjWo.suratJalanPhotos
                        : (verifSjWo.suratJalanPhoto ? [verifSjWo.suratJalanPhoto] : [])
                    );

                // Foto Bukti Penerimaan Material khusus untuk tab SJ ini
                const receiptPhotoList = curSjRecord
                  ? cleanPhotos(curSjRecord.receiptPhotos)
                  : cleanPhotos(verifSjWo.receiptPhotos);

                return (
                  <div className="space-y-4">
                    {/* 1. TAB NAVIGASI SURAT JALAN VENDOR */}
                    <div className="bg-slate-50 p-3 rounded-xl border border-slate-200/90 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 text-slate-500 font-bold text-[11px] uppercase tracking-wider">
                          <Layers className="w-3.5 h-3.5 text-amber-600" />
                          <span>Pilih Dokumen Surat Jalan</span>
                        </div>
                        <div className="flex items-center gap-2">
                          {allSjNumbers.length > 1 && (
                            <button
                              type="button"
                              onClick={() => {
                                if (confirm(`Bersihkan duplikat Surat Jalan pada WO ${verifSjWo.id}? Dokumen dengan nomor Surat Jalan yang sama akan digabung tanpa menghapus Surat Jalan bertahap yang berbeda.`)) {
                                  const targetId = verifSjWo.id;
                                  cleanupDuplicateSuratJalan(targetId);
                                  const freshWo = usePromotorStore.getState().workOrders.find((w) => w.id === targetId);
                                  if (freshWo) handleOpenVerifSj(freshWo);
                                }
                              }}
                              className="px-2.5 py-0.5 rounded-full text-[11px] font-bold text-amber-800 bg-amber-100 hover:bg-amber-200 border border-amber-300 flex items-center gap-1 cursor-pointer transition shadow-2xs"
                              title="Klik untuk membersihkan nomor surat jalan yang duplikat"
                            >
                              <RotateCcw className="w-3 h-3 text-amber-700" />
                              <span>Rapikan Dokumen Duplikat</span>
                            </button>
                          )}
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium text-slate-600 bg-white border border-slate-200">
                            <Package className="w-3 h-3 text-blue-600" />
                            <span>Total <b className="text-slate-900">{allSjNumbers.length}</b> Surat Jalan Bertahap</span>
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                        {allSjNumbers.map((sjNo, i) => {
                          const isActive = (activeSjTab === sjNo) || (!activeSjTab && i === 0);
                          const matchedSj = (verifSjWo.suratJalanList || []).find((s) => s.suratJalanNumber === sjNo);
                          const matchedTx = vendorPickupTransactions.find((t) => t.woId === verifSjWo.id && t.suratJalanNumber === sjNo);
                          const isVerifiedThis = matchedSj?.status === 'SESUAI' || matchedTx?.status === 'SESUAI' || (verifSjWo.sjVerificationStatus === 'SESUAI' && allSjNumbers.length <= 1);
                          return (
                            <button
                              key={sjNo}
                              type="button"
                              onClick={() => handleSwitchSjTab(sjNo)}
                              className={`px-3 py-1.5 rounded-lg font-mono text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 border ${
                                isActive
                                  ? 'bg-amber-500 text-white border-amber-500 shadow-xs'
                                  : 'bg-white text-slate-600 border-slate-200/90 hover:text-slate-900 hover:bg-slate-100'
                              }`}
                            >
                              <FileCheck2 className={`w-3.5 h-3.5 ${isActive ? 'text-white' : 'text-amber-600'}`} />
                              <span>{sjNo}</span>
                              {isVerifiedThis ? (
                                <span className={`text-[9.5px] px-1.5 py-0.5 rounded font-sans font-bold ${isActive ? 'bg-amber-600 text-amber-50' : 'bg-emerald-100 text-emerald-800'}`}>
                                  ✓ Sesuai
                                </span>
                              ) : (
                                <span className={`text-[9.5px] px-1.5 py-0.5 rounded font-sans font-medium ${isActive ? 'bg-amber-600 text-amber-50' : 'bg-slate-100 text-slate-600'}`}>
                                  Menunggu
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* 2. RINGKASAN METADATA SURAT JALAN & PENGAWAS PEMERIKSA */}
                    <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-2xs">
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-100 text-xs">
                        <div className="p-3">
                          <span className="text-slate-400 block font-semibold text-[10.5px] uppercase tracking-wide mb-1">
                            No. Surat Jalan & Tgl
                          </span>
                          <span className="font-bold font-mono text-slate-900 text-xs block truncate" title={currentSjNumber}>
                            {currentSjNumber}
                          </span>
                          <span className="text-[11px] text-slate-500 mt-0.5 block">
                            Tgl Ambil: <b className="text-slate-700">{currentSjDate}</b>
                          </span>
                        </div>

                        <div className="p-3">
                          <span className="text-slate-400 block font-semibold text-[10.5px] uppercase tracking-wide mb-1">
                            No. Reservasi & GI
                          </span>
                          <span className="font-bold font-mono text-slate-900 text-xs block truncate" title={currentResNumber}>
                            {currentResNumber}
                          </span>
                          <span className="text-[11px] text-slate-500 mt-0.5 block">
                            No. GI: <b className={`font-mono ${currentGiNumber !== '-' ? 'text-indigo-700' : 'text-slate-400'}`}>{currentGiNumber}</b>
                          </span>
                        </div>

                        <div className="p-3">
                          <span className="text-slate-400 block font-semibold text-[10.5px] uppercase tracking-wide mb-1">
                            Nomor SPK
                          </span>
                          <span className="font-bold font-mono text-slate-900 text-xs block truncate" title={verifSjWo.spkNumber || '-'}>
                            {verifSjWo.spkNumber || '-'}
                          </span>
                          <span className="text-[11px] text-slate-500 mt-0.5 block truncate" title={verifSjWo.vendor}>
                            Vendor: <b className="text-slate-700">{verifSjWo.vendor}</b>
                          </span>
                        </div>

                        <div className="p-3 bg-slate-50/50">
                          <label className="text-slate-500 block font-semibold text-[10.5px] uppercase tracking-wide mb-1">
                            Pengawas Pemeriksa
                          </label>
                          <input
                            type="text"
                            value={verifSjOfficer}
                            onChange={(e) => setVerifSjOfficer(e.target.value)}
                            className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-slate-800 font-bold text-xs focus:outline-none focus:ring-2 focus:ring-amber-500/30 focus:border-amber-500"
                          />
                        </div>
                      </div>

                      {currentNotes && (
                        <div className="px-3.5 py-2 bg-blue-50/50 border-t border-slate-100 flex items-center gap-2 text-xs">
                          <FileText className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                          <span className="text-slate-500 font-medium shrink-0">Catatan Pengambilan:</span>
                          <span className="text-slate-700 italic truncate" title={currentNotes}>
                            &quot;{currentNotes}&quot;
                          </span>
                        </div>
                      )}
                    </div>

                    {/* 3. TABEL CEKLIS FISIK MATERIAL (DI ATAS) */}
                    <div className="border border-slate-200 rounded-xl overflow-hidden bg-white shadow-2xs">
                      <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <Package className="w-4 h-4 text-amber-600" />
                          <span className="text-xs font-bold text-slate-800">
                            Daftar Material pada Surat Jalan Ini
                          </span>
                        </div>
                        <span className="text-[11px] font-semibold text-slate-500">
                          {verifSjMaterials.length} Item Material
                        </span>
                      </div>
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-50/60 text-slate-500 text-[10.5px] uppercase font-bold border-b border-slate-200">
                          <tr>
                            <th className="py-2.5 px-3 w-12 text-center">No</th>
                            <th className="py-2.5 px-3">Uraian Material</th>
                            <th className="py-2.5 px-3 text-center w-32">Alokasi SPK</th>
                            <th className="py-2.5 px-3 text-center w-36">Klaim SJ Vendor</th>
                            <th className="py-2.5 px-3 text-center w-44">Fisik Diterima Lapangan</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {verifSjMaterials.map((it, idx) => {
                            const isSelisih = it.qtyTaken !== it.qtyVendorClaim;
                            return (
                              <tr key={idx} className={`hover:bg-slate-50/60 transition-colors ${isSelisih ? 'bg-amber-50/30' : ''}`}>
                                <td className="py-2.5 px-3 text-center text-slate-400 font-mono">{idx + 1}</td>
                                <td className="py-2.5 px-3 font-semibold text-slate-800">
                                  {it.material}
                                </td>
                                <td className="py-2.5 px-3 text-center font-bold text-slate-600 font-mono">
                                  {it.qtyAllocated} {it.unit}
                                </td>
                                <td className="py-2.5 px-3 text-center font-bold text-blue-700 font-mono">
                                  {it.qtyVendorClaim} {it.unit}
                                </td>
                                <td className="py-2 px-3 text-center">
                                  <div className="inline-flex items-center gap-1.5">
                                    <input
                                      type="number"
                                      min={0}
                                      value={it.qtyTaken}
                                      onChange={(e) => handleUpdateVerifSjQty(idx, e.target.value)}
                                      className={`w-20 px-2.5 py-1 text-xs text-center font-bold font-mono rounded-lg border focus:outline-none focus:ring-2 ${
                                        isSelisih
                                          ? 'bg-amber-50 border-amber-300 text-amber-900 focus:ring-amber-500/20'
                                          : 'bg-white border-slate-300 text-slate-800 focus:ring-blue-500/20'
                                      }`}
                                    />
                                    <span className="text-[11px] text-slate-400 font-medium w-7 text-left">
                                      {it.unit}
                                    </span>
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    {/* 4. LAMPIRAN FOTO DOKUMEN & BUKTI PENERIMAAN (DI BAWAH TABEL) */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {/* Berkas Lampiran Surat Jalan Vendor */}
                      <div className="bg-white p-3.5 rounded-xl border border-slate-200 flex flex-col justify-between text-xs shadow-2xs">
                        <div>
                          <div className="flex items-center justify-between mb-2">
                            <span className="font-bold text-slate-800 flex items-center gap-2">
                              <div className="p-1.5 rounded-lg bg-emerald-50 text-emerald-600 border border-emerald-200/60">
                                <FileCheck2 className="w-3.5 h-3.5" />
                              </div>
                              <span>Foto Surat Jalan</span>
                            </span>
                            <span className="text-[10.5px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200">
                              {sjPhotoList.length} File
                            </span>
                          </div>

                          {sjPhotoList.length === 0 ? (
                            <div className="py-3 px-3 text-center text-slate-400 bg-slate-50/80 rounded-lg border border-dashed border-slate-200 text-[11px] italic">
                              Tidak ada lampiran foto fisik SJ
                            </div>
                          ) : (
                            <div className="flex items-center justify-between gap-2 mt-2">
                              <div className="flex flex-wrap gap-2">
                                {sjPhotoList.map((url, idx) => (
                                  <img
                                    key={idx}
                                    src={url}
                                    alt={`SJ ${idx + 1}`}
                                    className="w-12 h-12 object-cover rounded-lg border border-slate-200 cursor-pointer hover:opacity-90 hover:ring-2 hover:ring-amber-500 transition"
                                    onClick={() => setPreviewPhotoModal(url)}
                                    title={`Klik perbesar Surat Jalan #${idx + 1}`}
                                  />
                                ))}
                              </div>
                              <button
                                type="button"
                                onClick={() => setPreviewPhotoModal(sjPhotoList[0])}
                                className="px-3 py-1.5 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg text-[11px] font-bold text-blue-700 cursor-pointer transition shrink-0"
                              >
                                Perbesar Foto
                              </button>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Berkas Lampiran Bukti Penerimaan Material */}
                      <div className="bg-white p-3.5 rounded-xl border border-slate-200 flex flex-col justify-between text-xs shadow-2xs">
                        <div>
                          <div className="flex items-center justify-between mb-2">
                            <span className="font-bold text-slate-800 flex items-center gap-2">
                              <div className="p-1.5 rounded-lg bg-blue-50 text-blue-600 border border-blue-200/60">
                                <Package className="w-3.5 h-3.5" />
                              </div>
                              <span>Bukti Penerimaan Material</span>
                            </span>
                            <span className="text-[10.5px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200">
                              {receiptPhotoList.length} File
                            </span>
                          </div>

                          {receiptPhotoList.length === 0 ? (
                            <div className="py-3 px-3 text-center text-slate-400 bg-slate-50/80 rounded-lg border border-dashed border-slate-200 text-[11px] italic">
                              Tidak ada lampiran foto serah terima fisik
                            </div>
                          ) : (
                            <div className="flex items-center justify-between gap-2 mt-2">
                              <div className="flex flex-wrap gap-2">
                                {receiptPhotoList.map((url, idx) => (
                                  <img
                                    key={idx}
                                    src={url}
                                    alt={`Bukti ${idx + 1}`}
                                    className="w-12 h-12 object-cover rounded-lg border border-slate-200 cursor-pointer hover:opacity-90 hover:ring-2 hover:ring-blue-500 transition"
                                    onClick={() => setPreviewPhotoModal(url)}
                                    title={`Klik perbesar Bukti Terima #${idx + 1}`}
                                  />
                                ))}
                              </div>
                              <button
                                type="button"
                                onClick={() => setPreviewPhotoModal(receiptPhotoList[0])}
                                className="px-3 py-1.5 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg text-[11px] font-bold text-blue-700 cursor-pointer transition shrink-0"
                              >
                                Perbesar Foto
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* 5. CATATAN BERITA ACARA PENERIMAAN MATERIAL LAPANGAN */}
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1.5">
                        Catatan Berita Acara Penerimaan Material Lapangan
                      </label>
                      <textarea
                        rows={2}
                        value={verifSjNotes}
                        onChange={(e) => setVerifSjNotes(e.target.value)}
                        placeholder="Catatan pengawas mengenai fisik material saat tiba di lokasi proyek..."
                        className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/20"
                      />
                    </div>
                  </div>
                );
              })()}
            </div>

            {/* Footer Modal */}
            <div className="p-4 border-t border-slate-200 flex items-center justify-between bg-slate-50 rounded-b-2xl">
              <button
                type="button"
                onClick={() => setVerifSjWo(null)}
                className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-200 rounded-xl transition cursor-pointer"
              >
                Batal
              </button>

              <button
                type="button"
                onClick={handleSaveVerifSj}
                className="px-5 py-2 text-xs font-bold text-white bg-amber-600 hover:bg-amber-700 rounded-xl shadow-xs transition flex items-center gap-1.5 cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>Simpan Hasil Verifikasi SJ</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ---------------------------------------------------------------------- */}
      {/* MODAL 2: UPDATE PROGRES JASA LAPANGAN BERBASIS KELOMPOK JASA WO */}
      {/* ---------------------------------------------------------------------- */}
      {progressWo && (() => {
        const totalRencanaRp = progressJasaItems.reduce((acc, it) => acc + (it.qtyTarget * (it.hargaSatuan || 0)), 0);
        const totalRealisasiRp = progressJasaItems.reduce((acc, it) => acc + ((it.qtyRealisasi || 0) * (it.hargaSatuan || 0)), 0);
        
        // Deteksi Item Overrun (> Rencana)
        const overrunItems = progressJasaItems.filter((it) => (it.qtyRealisasi || 0) > it.qtyTarget);

        // Kelompokkan item berdasarkan subKategori
        const subKategoriList: string[] = [];
        const groupedMap = new Map<string, { item: WoJasaItem; originalIndex: number }[]>();
        
        progressJasaItems.forEach((item, originalIndex) => {
          const sub = item.subKategori || 'KELOMPOK JASA';
          if (!groupedMap.has(sub)) {
            groupedMap.set(sub, []);
            subKategoriList.push(sub);
          }
          groupedMap.get(sub)!.push({ item, originalIndex });
        });

        // Status kunci dibaca dari data terbaru supaya tombol langsung berubah
        // saat Pengawas mengunci / membuka kunci tanpa menutup modal.
        const liveWo = workOrders.find((w) => w.id === progressWo.id) || progressWo;
        const isJasaLocked = Boolean(liveWo.progressJasaLocked);
        const hasPendingVendor = liveWo.progressStatus === 'MENUNGGU_VERIFIKASI_PROGRESS';
        const lockedByLabel =
          liveWo.progressLockedBy ||
          liveWo.supervisor1 ||
          liveWo.supervisor ||
          'Pengawas Lapangan PLN';
        const lockedAtLabel = liveWo.progressLockedAt
          ? new Date(liveWo.progressLockedAt).toLocaleString('id-ID')
          : null;

        return (
          <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/60 backdrop-blur-xs">
            <div className="bg-white rounded-none sm:rounded-2xl max-w-6xl w-full h-dvh sm:h-auto sm:max-h-[92vh] flex flex-col shadow-2xl border-0 sm:border border-slate-200 animate-in fade-in zoom-in-95 duration-150">
              {/* Header Modal */}
              <div className="p-3.5 sm:p-4 border-b border-slate-200 flex items-center justify-between gap-2 bg-gradient-to-r from-blue-50/80 via-white to-blue-50/50 rounded-none sm:rounded-t-2xl shrink-0">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                    <TrendingUp className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-base font-black text-slate-900 tracking-tight">
                        Update Progres Jasa Konstruksi Lapangan
                      </h3>
                      <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${
                        progressWo.category === 'WO Paket 1'
                          ? 'bg-blue-100 text-blue-800 border border-blue-200'
                          : progressWo.category === 'WO Paket 2'
                          ? 'bg-purple-100 text-purple-800 border border-purple-200'
                          : 'bg-amber-100 text-amber-800 border border-amber-200'
                      }`}>
                        {progressWo.category}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">
                      No. WO: <b className="text-slate-800 font-mono">{progressWo.id}</b> • SPK: <b className="text-slate-800 font-mono">{progressWo.spkNumber || '-'}</b> • Vendor: <b className="text-slate-800">{progressWo.vendor}</b> • Pelanggan: <b className="text-slate-800">{progressWo.customerName}</b>
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setProgressWo(null)}
                  className="p-1.5 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-lg transition cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Body Modal */}
              <div className="flex-1 overflow-y-auto p-5 space-y-4">
                {/* Banner Pengajuan Vendor yang Menunggu Verifikasi */}
                {progressWo.progressStatus === 'MENUNGGU_VERIFIKASI_PROGRESS' && (
                  <div className="p-3.5 bg-gradient-to-r from-amber-50 via-amber-100/50 to-amber-50 border border-amber-300 rounded-xl flex items-start gap-3 text-xs text-amber-950 shadow-xs">
                    <div className="w-8 h-8 rounded-lg bg-amber-500 text-white flex items-center justify-center shrink-0 shadow-2xs">
                      <Clock className="w-4 h-4" />
                    </div>
                    <div className="space-y-2 flex-1">
                      <div className="flex items-center justify-between flex-wrap gap-2">
                        <span className="font-bold text-amber-950 text-sm">
                          Laporan Progres dari Rekanan Vendor: {progressWo.vendor}
                        </span>
                        {progressWo.progressSubmittedAt && (
                          <span className="text-[10px] text-amber-800 bg-amber-200/80 px-2 py-0.5 rounded-full font-mono">
                            Diajukan: {new Date(progressWo.progressSubmittedAt).toLocaleString('id-ID')}
                          </span>
                        )}
                      </div>
                      
                      {/* Catatan Lapangan dari Vendor */}
                      {progressWo.progressSubmittedNote && (
                        <div className="p-2.5 bg-white/80 border border-amber-200 rounded-lg">
                          <span className="text-[11px] font-bold text-amber-900 block mb-0.5">Catatan / Laporan Lapangan Vendor:</span>
                          <p className="text-[11.5px] text-slate-800 italic">
                            &quot;{progressWo.progressSubmittedNote}&quot;
                          </p>
                        </div>
                      )}

                      {/* Foto Dokumentasi dari Vendor */}
                      {progressWo.progressPhotos && progressWo.progressPhotos.length > 0 && (
                        <div className="space-y-1">
                          <span className="text-[11px] font-bold text-amber-900 block">Foto Dokumentasi Lapangan:</span>
                          <div className="flex flex-wrap gap-2">
                            {progressWo.progressPhotos.map((photo, idx) => (
                              <button
                                key={idx}
                                type="button"
                                onClick={() => setPreviewPhotoModal(photo)}
                                className="group relative w-16 h-16 rounded-lg border border-amber-300 overflow-hidden bg-white hover:ring-2 hover:ring-amber-500 transition cursor-pointer"
                              >
                                <img src={photo} alt={`Dokumentasi ${idx + 1}`} className="w-full h-full object-cover" />
                                <div className="absolute inset-0 bg-black/30 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white text-[10px] transition">
                                  <Eye className="w-4 h-4" />
                                </div>
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      <p className="text-[11.5px] text-amber-900 leading-relaxed">
                        Vendor telah mengisi volume realisasi fisik di bawah ini. Sebagai Pengawas Lapangan, silakan periksa kesesuaian fisik pekerjaan. Anda dapat mengoreksi volume jika ada yang belum sesuai, lalu klik <b>Setujui & Sahkan Progres</b> atau <b>Tolak Pengajuan</b> jika diperlukan revisi oleh vendor.
                      </p>
                    </div>
                  </div>
                )}

                {/* Status Kesiapan Material Gudang & Quick Action Toolbar */}
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 p-3 bg-slate-50 rounded-xl border border-slate-200/90 text-xs">
                  {(() => {
                    const matProg = calculateMaterialProgress(progressWo);
                    return (
                      <div className="flex items-center gap-2 text-slate-700">
                        <Package className={`w-4 h-4 shrink-0 ${matProg === 100 ? 'text-emerald-600' : 'text-amber-600'}`} />
                        <span>
                          Status Pasokan Material:{' '}
                          <b className={matProg === 100 ? 'text-emerald-700' : 'text-amber-700'}>
                            {matProg}%
                          </b>{' '}
                          {matProg === 100 ? '(Material Lengkap Diambil Vendor)' : '(Dalam Proses Gudang)'}
                        </span>
                      </div>
                    );
                  })()}

                  {/* Tombol Aksi Cepat / Shortcut Masal */}
                  <div className="flex items-center gap-2 self-end sm:self-auto">
                    <button
                      type="button"
                      onClick={handleSetAll100Percent}
                      className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-bold text-[11px] transition flex items-center gap-1 shadow-2xs cursor-pointer"
                      title="Set semua volume realisasi sama dengan target rencana (100%)"
                    >
                      <Zap className="w-3.5 h-3.5" />
                      <span>Set Realisasi 100% Semua</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleResetAll}
                      className="px-3 py-1.5 bg-white hover:bg-slate-100 text-slate-600 border border-slate-300 rounded-lg font-bold text-[11px] transition flex items-center gap-1 shadow-2xs cursor-pointer"
                      title="Reset semua volume realisasi ke 0"
                    >
                      <RotateCcw className="w-3.5 h-3.5 text-slate-500" />
                      <span>Reset 0%</span>
                    </button>
                  </div>
                </div>

                {/* Warning Alert Banner jika Terdeteksi Volume Lebih (Overrun) */}
                {overrunItems.length > 0 && (
                  <div className="p-3 bg-amber-50/90 border border-amber-300/80 rounded-xl flex items-start gap-2.5 text-xs text-amber-950 shadow-2xs">
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <div className="space-y-0.5">
                      <div className="font-bold flex items-center gap-1.5 flex-wrap">
                        <span>⚠️ Terdeteksi Volume Tambah (Overrun) pada {overrunItems.length} item pekerjaan</span>
                        <span className="px-1.5 py-0.2 rounded text-[9.5px] bg-amber-200 text-amber-950 font-bold font-mono">
                          Selisih: +Rp {(totalRealisasiRp - totalRencanaRp > 0 ? totalRealisasiRp - totalRencanaRp : 0).toLocaleString('id-ID')}
                        </span>
                      </div>
                      <p className="text-[11px] text-amber-800 leading-relaxed">
                        Sesuai ketentuan KHS PLN, selisih volume fisik lebih ini memerlukan dokumen <b>Justifikasi Teknis (Justek) Lapangan</b> dan persetujuan <b>Addendum WO</b> sebelum dapat disahkan untuk penagihan / pembayaran vendor.
                      </p>
                    </div>
                  </div>
                )}

                {/* Tabel Kelompok Jasa yang Ada di Isian WO */}
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-1.5">
                      <TrendingUp className="w-4 h-4 text-blue-600" />
                      <span className="text-xs font-bold text-slate-800">
                        Isian Kelompok Jasa Pekerjaan (Sesuai Dokumen WO / RAB Kontrak)
                      </span>
                      <span className="text-[10px] px-2 py-0.2 rounded bg-blue-100 text-blue-800 font-bold">
                        {progressJasaItems.length} Item Jasa
                      </span>
                    </div>
                    <span className="text-[11px] text-slate-500">
                      Input <b className="text-slate-800">Volume Realisasi</b> fisik lapangan untuk menghitung capaian progres jasa
                    </span>
                  </div>

                  {/* MOBILE STACKED JASA LIST (< md) */}
                  <div className="md:hidden space-y-3">
                    {subKategoriList.map((subKatName) => {
                      const itemsInGroup = groupedMap.get(subKatName) || [];
                      return (
                        <div key={subKatName} className="space-y-2">
                          <div className="px-3 py-1.5 rounded-lg bg-slate-100 border border-slate-200 font-bold text-slate-800 text-[11px] flex items-center gap-1.5">
                            <ChevronRight className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                            <span className="truncate">{subKatName}</span>
                          </div>
                          {itemsInGroup.map(({ item, originalIndex }) => {
                            const rQty = item.qtyRealisasi !== undefined ? item.qtyRealisasi : 0;
                            const pct = item.qtyTarget > 0 ? Math.round((rQty / item.qtyTarget) * 100) : (rQty > 0 ? 100 : 0);
                            const isOver = rQty > item.qtyTarget;
                            const isExact = rQty === item.qtyTarget && item.qtyTarget > 0;
                            const isZero = rQty === 0;

                            return (
                              <div
                                key={originalIndex}
                                className="p-3 rounded-xl border border-slate-200 bg-white space-y-2.5 shadow-2xs text-xs"
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <div className="min-w-0">
                                    <span className="text-[10px] font-mono text-slate-400">#{originalIndex + 1}</span>
                                    <div className="font-semibold text-slate-900 leading-snug">{item.deskripsi}</div>
                                  </div>
                                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                                    isOver
                                      ? 'bg-amber-100 text-amber-900'
                                      : isExact
                                      ? 'bg-emerald-100 text-emerald-800'
                                      : 'bg-slate-100 text-slate-700'
                                  }`}>
                                    {pct}%
                                  </span>
                                </div>

                                <div className="flex items-center justify-between text-[11px] bg-slate-50 px-2.5 py-1.5 rounded-lg border border-slate-200/80">
                                  <span className="text-slate-500">Target Rencana:</span>
                                  <b className="font-mono text-slate-900">{item.qtyTarget} {item.unit}</b>
                                </div>

                                <div className="flex items-center gap-2">
                                  <input
                                    type="number"
                                    min={0}
                                    max={item.qtyTarget * 2.5}
                                    step="any"
                                    value={rQty}
                                    onChange={(e) => handleUpdateItemRealisasi(originalIndex, parseFloat(e.target.value) || 0)}
                                    className="w-24 px-2.5 py-1.5 text-center font-bold bg-white border border-slate-300 rounded-lg font-mono"
                                  />
                                  <span className="text-xs text-slate-500">{item.unit}</span>
                                  <div className="flex items-center gap-1 ml-auto">
                                    <button
                                      type="button"
                                      onClick={() => handleSetItemPercent(originalIndex, 0)}
                                      className={`px-2 py-1.5 text-[10px] font-bold rounded-lg cursor-pointer ${
                                        isZero ? 'bg-slate-300 text-slate-800' : 'bg-slate-100 text-slate-600'
                                      }`}
                                    >
                                      0%
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleSetItemPercent(originalIndex, 50)}
                                      className={`px-2 py-1.5 text-[10px] font-bold rounded-lg cursor-pointer ${
                                        pct === 50 ? 'bg-blue-600 text-white' : 'bg-blue-50 text-blue-700'
                                      }`}
                                    >
                                      50%
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleSetItemPercent(originalIndex, 100)}
                                      className={`px-2 py-1.5 text-[10px] font-bold rounded-lg cursor-pointer ${
                                        isExact ? 'bg-emerald-600 text-white' : 'bg-emerald-50 text-emerald-700'
                                      }`}
                                    >
                                      100%
                                    </button>
                                  </div>
                                </div>

                                {(item.evidencePhoto || (item.kendala && item.kendala.trim())) && (
                                  <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-100">
                                    {item.evidencePhoto && (
                                      <button
                                        type="button"
                                        onClick={() => setPreviewPhotoModal(item.evidencePhoto || null)}
                                        className="px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 border border-blue-200 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                                      >
                                        <Eye className="w-3.5 h-3.5" /> Lihat Foto Bukti
                                      </button>
                                    )}
                                    {item.kendala && item.kendala.trim() && (
                                      <button
                                        type="button"
                                        onClick={() => setDetailKendalaModal({ title: item.deskripsi, kendala: item.kendala || '' })}
                                        className="px-2.5 py-1 rounded-lg bg-rose-50 text-rose-800 border border-rose-200 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                                      >
                                        <AlertTriangle className="w-3.5 h-3.5 text-rose-600" /> Ada Kendala
                                      </button>
                                    )}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      );
                    })}
                  </div>

                  {/* DESKTOP TABLE (md+) */}
                  <div className="hidden md:block border border-slate-200 rounded-xl overflow-x-auto shadow-2xs">
                    <table className="w-full min-w-[1100px] text-left text-xs border-collapse">
                      <thead className="bg-[#f8fafc] text-slate-600 text-[10px] uppercase font-bold border-b border-slate-200">
                        <tr>
                          <th className="py-2.5 px-3 w-10 text-center">No</th>
                          <th className="py-2.5 px-3 min-w-[200px]">Uraian Item Kelompok Jasa</th>
                          <th className="py-2.5 px-3 text-center w-16">Satuan</th>
                          <th className="py-2.5 px-3 text-right w-24">Harga Satuan</th>
                          <th className="py-2.5 px-3 text-center w-24 bg-blue-50/40">Vol. Rencana</th>
                          <th className="py-2.5 px-3 text-center min-w-[155px] bg-amber-50/40">Vol. Realisasi</th>
                          <th className="py-2.5 px-3 text-center min-w-[120px] bg-emerald-50/30">Bukti Foto</th>
                          <th className="py-2.5 px-3 text-center w-28 bg-rose-50/30">Kendala Lapangan</th>
                          <th className="py-2.5 px-3 text-right w-28">Nilai Realisasi</th>
                          <th className="py-2.5 px-3 text-center w-24">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {subKategoriList.map((subKatName) => {
                          const itemsInGroup = groupedMap.get(subKatName) || [];
                          return (
                            <React.Fragment key={subKatName}>
                              {/* Sub Header Kategori (Mirip Dokumen WO PLN) */}
                              <tr className="bg-slate-100/90 border-y border-slate-200">
                                <td colSpan={10} className="py-2 px-3">
                                  <div className="flex items-center gap-1.5 font-bold text-slate-800 text-[11px]">
                                    <ChevronRight className="w-3.5 h-3.5 text-blue-600" />
                                    <span>{subKatName}</span>
                                    <span className="text-[9.5px] text-slate-500 font-normal ml-1">
                                      ({itemsInGroup.length} item pekerjaan)
                                    </span>
                                  </div>
                                </td>
                              </tr>

                              {itemsInGroup.map(({ item, originalIndex }) => {
                                const rQty = item.qtyRealisasi !== undefined ? item.qtyRealisasi : 0;
                                const pct = item.qtyTarget > 0 ? Math.round((rQty / item.qtyTarget) * 100) : (rQty > 0 ? 100 : 0);
                                const isOver = rQty > item.qtyTarget;
                                const isExact = rQty === item.qtyTarget && item.qtyTarget > 0;
                                const isUnder = rQty > 0 && rQty < item.qtyTarget;
                                const isZero = rQty === 0;

                                const itemHarga = item.hargaSatuan || 0;
                                const nilaiRencana = item.qtyTarget * itemHarga;
                                const nilaiRealisasi = rQty * itemHarga;
                                const selisihNilai = nilaiRealisasi - nilaiRencana;

                                return (
                                  <tr 
                                    key={originalIndex} 
                                    className={`hover:bg-blue-50/30 transition-colors ${
                                      isOver 
                                        ? 'bg-amber-50/30' 
                                        : isExact 
                                        ? 'bg-emerald-50/20' 
                                        : isUnder 
                                        ? 'bg-blue-50/20' 
                                        : ''
                                    }`}
                                  >
                                    <td className="py-2.5 px-3 text-center text-slate-400 font-mono text-[11px] align-middle">
                                      {originalIndex + 1}
                                    </td>
                                    <td className="py-2.5 px-3 align-middle">
                                      <div className="font-semibold text-slate-900 leading-snug">
                                        {item.deskripsi}
                                      </div>
                                      {item.kode && (
                                        <div className="text-[9.5px] text-slate-400 font-mono mt-0.5">
                                          Kode: {item.kode}
                                        </div>
                                      )}
                                    </td>
                                    <td className="py-2.5 px-3 text-center font-medium text-slate-600 align-middle">
                                      <span className="px-1.5 py-0.5 bg-slate-100 rounded text-[10.5px]">
                                        {item.unit}
                                      </span>
                                    </td>
                                    <td className="py-2.5 px-3 text-right font-mono text-slate-600 text-[11px] align-middle">
                                      Rp {itemHarga.toLocaleString('id-ID')}
                                    </td>
                                    <td className="py-2.5 px-3 text-center font-bold text-slate-800 bg-blue-50/20 font-mono align-middle">
                                      <span className="text-xs">{item.qtyTarget}</span>{' '}
                                      <span className="text-[10px] text-slate-500 font-normal">{item.unit}</span>
                                    </td>
                                    <td className="py-2.5 px-3 text-center bg-amber-50/20 align-middle">
                                      <div className="flex items-center justify-center gap-1.5">
                                        <input
                                          type="number"
                                          min={0}
                                          max={item.qtyTarget * 2.5}
                                          step="any"
                                          value={rQty}
                                          onChange={(e) => handleUpdateItemRealisasi(originalIndex, parseFloat(e.target.value) || 0)}
                                          className={`w-24 px-2 py-1 text-xs text-center font-bold bg-white border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 font-mono transition ${
                                            isOver
                                              ? 'border-amber-400 text-amber-900 bg-amber-50/40 ring-1 ring-amber-300'
                                              : isExact 
                                              ? 'border-emerald-400 text-emerald-800 bg-emerald-50/30' 
                                              : isUnder
                                              ? 'border-blue-400 text-blue-900 bg-blue-50/30' 
                                              : 'border-slate-300 text-slate-700'
                                          }`}
                                        />
                                        <span className="text-[10.5px] text-slate-500 font-medium">{item.unit}</span>
                                      </div>
                                      {/* Shortcut Chips: 0%, 50%, 100% */}
                                      <div className="flex items-center justify-center gap-1 mt-1">
                                        <button
                                          type="button"
                                          onClick={() => handleSetItemPercent(originalIndex, 0)}
                                          className={`px-1.5 py-0.5 text-[9px] font-bold rounded cursor-pointer transition ${
                                            isZero ? 'bg-slate-200 text-slate-700' : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                                          }`}
                                        >
                                          0%
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => handleSetItemPercent(originalIndex, 50)}
                                          className={`px-1.5 py-0.5 text-[9px] font-bold rounded cursor-pointer transition ${
                                            pct === 50 ? 'bg-blue-100 text-blue-800 border border-blue-300' : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                                          }`}
                                        >
                                          50%
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => handleSetItemPercent(originalIndex, 100)}
                                          className={`px-1.5 py-0.5 text-[9px] font-bold rounded cursor-pointer transition ${
                                            isExact ? 'bg-emerald-600 text-white shadow-2xs' : 'bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100'
                                          }`}
                                        >
                                          100%
                                        </button>
                                      </div>
                                    </td>
                                    {/* Kolom Bukti Foto Vendor untuk Pengawas */}
                                    <td className="py-2.5 px-3 align-middle bg-emerald-50/10 text-center">
                                      {item.evidencePhoto ? (
                                        <div className="flex flex-col items-center justify-center gap-1">
                                          <div className="relative group w-11 h-11 rounded-lg border border-emerald-400 overflow-hidden shrink-0 shadow-2xs bg-white">
                                            {/* eslint-disable-next-line @next/next/no-img-element */}
                                            <img
                                              src={item.evidencePhoto}
                                              alt={item.deskripsi}
                                              className="w-full h-full object-cover cursor-pointer group-hover:scale-105 transition"
                                              onClick={() => setPreviewPhotoModal(item.evidencePhoto || null)}
                                            />
                                          </div>
                                          <button
                                            type="button"
                                            onClick={() => setPreviewPhotoModal(item.evidencePhoto || null)}
                                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 hover:bg-blue-100 text-[9px] font-bold transition"
                                            title="Periksa Foto Lapangan"
                                          >
                                            <Eye className="w-2.5 h-2.5" />
                                            <span>Lihat Foto</span>
                                          </button>
                                        </div>
                                      ) : (
                                        <span className="inline-block px-2 py-0.5 rounded bg-slate-100 text-slate-400 text-[9.5px]">
                                          Tanpa Foto
                                        </span>
                                      )}
                                    </td>
                                    {/* Kolom Laporan Kendala Lapangan Vendor untuk Pengawas */}
                                    <td className="py-2.5 px-3 align-middle bg-rose-50/10 text-center">
                                      {item.kendala && item.kendala.trim() ? (
                                        <button
                                          type="button"
                                          onClick={() => setDetailKendalaModal({ title: item.deskripsi, kendala: item.kendala || '' })}
                                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-rose-100 hover:bg-rose-200 text-rose-900 border border-rose-300 text-[10.5px] font-bold shadow-2xs hover:scale-105 active:scale-95 transition cursor-pointer"
                                          title="Klik untuk melihat rincian kendala lapangan"
                                        >
                                          <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                                          <span>Ada Kendala</span>
                                        </button>
                                      ) : (
                                        <span className="inline-block px-2 py-0.5 rounded bg-slate-100 text-slate-400 text-[9.5px]">
                                          Lancar
                                        </span>
                                      )}
                                    </td>
                                    <td className="py-2.5 px-3 text-right align-middle font-mono">
                                      <div className={`font-bold text-[11px] ${
                                        isOver ? 'text-amber-700' : isExact ? 'text-emerald-700' : isUnder ? 'text-blue-700' : 'text-slate-500'
                                      }`}>
                                        Rp {nilaiRealisasi.toLocaleString('id-ID')}
                                      </div>
                                      <div className="text-[9.5px] text-slate-400">
                                        Target: Rp {nilaiRencana.toLocaleString('id-ID')}
                                      </div>
                                      {isOver && (
                                        <div className="text-[9px] font-bold text-amber-700 font-mono mt-0.5">
                                          +Rp {selisihNilai.toLocaleString('id-ID')} (Lebih)
                                        </div>
                                      )}
                                      {isUnder && (
                                        <div className="text-[9px] text-slate-400 font-mono mt-0.5">
                                          -Rp {Math.abs(selisihNilai).toLocaleString('id-ID')} (Kurang)
                                        </div>
                                      )}
                                    </td>
                                    <td className="py-2.5 px-3 text-center align-middle">
                                      {isOver ? (
                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9.5px] font-bold font-mono bg-amber-100 text-amber-900 border border-amber-300 shadow-2xs whitespace-nowrap" title="Volume fisik lapangan melebihi target rencana (Memerlukan Justek)">
                                          <AlertTriangle className="w-2.5 h-2.5 text-amber-600 shrink-0" />
                                          <span>{pct}% (Over)</span>
                                        </span>
                                      ) : isExact ? (
                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9.5px] font-bold font-mono bg-emerald-100 text-emerald-800 border border-emerald-300 shadow-2xs whitespace-nowrap">
                                          <Check className="w-2.5 h-2.5 text-emerald-600 shrink-0" />
                                          <span>100% Sesuai</span>
                                        </span>
                                      ) : isUnder ? (
                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9.5px] font-bold font-mono bg-blue-100 text-blue-800 border border-blue-300 shadow-2xs whitespace-nowrap">
                                          <span>{pct}% (Proses)</span>
                                        </span>
                                      ) : (
                                        <span className="inline-block px-2 py-0.5 rounded-full text-[9.5px] font-bold font-mono bg-slate-100 text-slate-500 whitespace-nowrap">
                                          0%
                                        </span>
                                      )}
                                    </td>
                                  </tr>
                                );
                              })}
                            </React.Fragment>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Ringkasan & Akumulasi Progres Total Jasa */}
                <div className="p-4 bg-gradient-to-r from-blue-50/90 via-indigo-50/60 to-blue-50/90 rounded-2xl border border-blue-200 shadow-2xs space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="bg-white p-3 rounded-xl border border-blue-100 shadow-2xs">
                      <div className="text-[10.5px] font-bold text-slate-500 uppercase tracking-tight">Total Nilai Rencana WO</div>
                      <div className="text-base font-black text-slate-800 font-mono mt-0.5">
                        Rp {totalRencanaRp.toLocaleString('id-ID')}
                      </div>
                      <div className="text-[10px] text-slate-400 mt-0.5">Kelompok Jasa WO</div>
                    </div>

                    <div className="bg-white p-3 rounded-xl border border-blue-100 shadow-2xs">
                      <div className="text-[10.5px] font-bold text-blue-700 uppercase tracking-tight">Total Realisasi Fisik Lapangan</div>
                      <div className="text-base font-black text-blue-700 font-mono mt-0.5">
                        Rp {totalRealisasiRp.toLocaleString('id-ID')}
                      </div>
                      {totalRealisasiRp > totalRencanaRp ? (
                        <div className="text-[10px] text-amber-700 font-bold mt-0.5 flex items-center gap-1">
                          <AlertTriangle className="w-3 h-3 text-amber-600 shrink-0" />
                          <span>Lebih: +Rp {(totalRealisasiRp - totalRencanaRp).toLocaleString('id-ID')} (Butuh Addendum)</span>
                        </div>
                      ) : totalRealisasiRp === totalRencanaRp && totalRencanaRp > 0 ? (
                        <div className="text-[10px] text-emerald-700 font-bold mt-0.5 flex items-center gap-1">
                          <Check className="w-3 h-3 text-emerald-600 shrink-0" />
                          <span>Tepat 100% Sesuai Rencana WO</span>
                        </div>
                      ) : (
                        <div className="text-[10px] text-blue-500 mt-0.5">
                          Tercapai {progressVal}% dari rencana
                        </div>
                      )}
                    </div>

                    <div className="bg-white p-3 rounded-xl border border-blue-100 shadow-2xs flex items-center justify-between">
                      <div>
                        <div className="text-[10.5px] font-bold text-indigo-700 uppercase tracking-tight">Akumulasi Progres Fisik</div>
                        <div className="text-2xl font-black text-blue-700 font-mono mt-0.5">{progressVal.toFixed(2)}%</div>
                      </div>
                      <span className={`px-2.5 py-1 rounded-xl text-xs font-bold font-mono shadow-2xs ${
                        progressVal > 100 
                          ? 'bg-amber-100 text-amber-900 border border-amber-300' 
                          : progressVal === 100 
                          ? 'bg-emerald-100 text-emerald-800 border border-emerald-300' 
                          : progressVal >= 50 
                          ? 'bg-blue-100 text-blue-800 border border-blue-300' 
                          : progressVal > 0 
                          ? 'bg-amber-100 text-amber-800 border border-amber-300' 
                          : 'bg-slate-100 text-slate-600'
                      }`}>
                        {progressVal > 100 
                          ? `⚠️ OVERRUN (${progressVal}%)` 
                          : progressVal === 100 
                          ? '✓ TUNTAS 100%' 
                          : progressVal > 0 
                          ? 'DALAM PROSES' 
                          : 'BELUM MULAI'}
                      </span>
                    </div>
                  </div>

                  {/* Progress Bar Visual */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] font-bold text-blue-950">
                      <span>Akumulasi Capaian Jasa Fisik Lapangan</span>
                      <span className="font-mono">
                        {progressVal}% {progressVal > 100 ? '(Fisik > Target Kontrak)' : ''}
                      </span>
                    </div>
                    <div className="w-full bg-blue-200/60 rounded-full h-2.5 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          progressVal > 100 ? 'bg-amber-500' : progressVal === 100 ? 'bg-emerald-500' : progressVal >= 50 ? 'bg-blue-600' : progressVal > 0 ? 'bg-amber-500' : 'bg-slate-300'
                        }`}
                        style={{ width: `${Math.min(100, progressVal)}%` }}
                      />
                    </div>
                  </div>

                  <p className="text-[10.5px] text-slate-500 italic">
                    ℹ️ *Ketentuan KHS PLN: Realisasi Kurang (Underrun) akan disahkan pada Berita Acara Rekonsiliasi Akhir (PLN hanya membayar fisik yang terpasang). Sedangkan Realisasi Lebih (Overrun) memerlukan dokumen Justifikasi Teknis (Justek) & Addendum WO untuk pengesahan penagihan.
                  </p>
                </div>

                {/* Catatan Lapangan / Kendala */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Catatan Pekerjaan / Kendala di Lapangan (Opsional):
                  </label>
                  <textarea
                    rows={2}
                    value={progressNote}
                    onChange={(e) => setProgressNote(e.target.value)}
                    placeholder="Contoh: Pekerjaan pondasi dan travers telah tuntas, penarikan kabel A3CS berlanjut besok..."
                    className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  />
                </div>
              </div>

              {/* Band Kunci Progres Jasa: setelah dikunci, vendor berhenti update & WO Closeout */}
              <div className="px-4 py-3 border-t border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shrink-0">
                <div className="text-[11.5px] leading-snug">
                  {isJasaLocked ? (
                    <span className="text-slate-700">
                      <b className="text-slate-900">Progres jasa TERKUNCI — WO Closeout.</b> Vendor tidak dapat mengirim update lagi.
                      {' '}Dikunci oleh <b className="text-slate-900">{lockedByLabel}</b>
                      {lockedAtLabel ? ` • ${lockedAtLabel}` : ''}.
                    </span>
                  ) : hasPendingVendor ? (
                    <span className="text-amber-800">
                      Masih ada pengajuan progres vendor. <b>Setujui atau tolak dulu</b> sebelum progres jasa dikunci.
                    </span>
                  ) : (
                    <span className="text-slate-600">
                      Progres jasa masih terbuka — vendor dapat mengirim update.
                      <b className="text-slate-800"> Klik &quot;Kunci & Closeout&quot; bila hasil pekerjaan sudah disahkan.</b>
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  disabled={
                    !canVerifyAsPengawas ||
                    (!isJasaLocked && hasPendingVendor) ||
                    (isJasaLocked && liveWo.returStatus === 'RETUR_DISETUJUI')
                  }
                  onClick={() => {
                    if (!canVerifyAsPengawas) {
                      showToast('⚠️ Hanya Pengawas / Admin WO / Super Admin yang berwenang mengunci atau membuka Closeout.');
                      return;
                    }
                    if (isJasaLocked) {
                      if (liveWo.returStatus === 'RETUR_DISETUJUI') {
                        showToast('🔒 Retur TUG-10 sudah diterima Gudang — kunci Closeout tidak dapat dibuka lagi.');
                        return;
                      }
                      pengawasUnlockProgressJasa(liveWo.id, lockedByLabel);
                      return;
                    }
                    if (
                      confirm(
                        `Kunci progres jasa WO ${liveWo.id} (${liveWo.progressJasa ?? 0}%) dan nyatakan Closeout?\n\nVendor tidak bisa update progres jasa lagi dan pintu pelaporan TUG-10 akan terbuka bagi Vendor.`
                      )
                    ) {
                      pengawasLockProgressJasa(liveWo.id, lockedByLabel);
                    }
                  }}
                  className={`px-4 py-2 text-xs font-bold rounded-xl transition flex items-center gap-1.5 border shadow-2xs whitespace-nowrap shrink-0 disabled:opacity-50 disabled:cursor-not-allowed ${
                    isJasaLocked
                      ? 'bg-white hover:bg-emerald-50 text-emerald-800 border-emerald-300 cursor-pointer'
                      : 'bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-600 cursor-pointer'
                  }`}
                  title={
                    isJasaLocked
                      ? liveWo.returStatus === 'RETUR_DISETUJUI'
                        ? 'Retur TUG-10 sudah disetujui Gudang — kunci Closeout permanen'
                        : 'Buka kunci: batalkan Closeout supaya vendor dapat mengirim update progres jasa lagi'
                      : 'Kunci progres jasa: WO langsung Closeout dan membuka pelaporan TUG-10 bagi Vendor'
                  }
                >
                  {isJasaLocked ? <Unlock className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
                  <span>
                    {isJasaLocked
                      ? liveWo.returStatus === 'RETUR_DISETUJUI'
                        ? 'Closeout Permanen (Retur Selesai)'
                        : 'Buka Closeout'
                      : 'Kunci & Closeout'}
                  </span>
                </button>
              </div>

              {/* Footer Modal */}
              <div className="p-4 border-t border-slate-200 flex items-center justify-between bg-slate-50 rounded-b-2xl shrink-0">
                <button
                  type="button"
                  onClick={() => setProgressWo(null)}
                  className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl transition cursor-pointer"
                >
                  {isJasaLocked ? 'Tutup' : 'Batal'}
                </button>

                {liveWo.progressStatus === 'MENUNGGU_VERIFIKASI_PROGRESS' ? (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleOpenRejectModal}
                      className="px-4 py-2 text-xs font-bold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-300 rounded-xl transition cursor-pointer flex items-center gap-1.5 shadow-2xs"
                    >
                      <X className="w-4 h-4 text-rose-600" />
                      <span>Tolak (Minta Revisi Vendor)</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleApproveProgressVendor}
                      className="px-5 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl transition shadow-xs cursor-pointer flex items-center gap-1.5"
                    >
                      <Check className="w-4 h-4" />
                      <span>Setujui & Sahkan Progres ({progressVal}%)</span>
                    </button>
                  </div>
                ) : isJasaLocked ? (
                  <span className="px-4 py-2 text-xs font-bold text-emerald-800 bg-emerald-50 border border-emerald-300 rounded-xl inline-flex items-center gap-1.5">
                    <Lock className="w-3.5 h-3.5 text-emerald-600" />
                    <span>Progres Terkunci • Closeout ({liveWo.progressJasa ?? progressVal}%)</span>
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={handleSaveProgress}
                    className="px-5 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-xl transition shadow-xs cursor-pointer flex items-center gap-1.5"
                  >
                    <Check className="w-4 h-4" />
                    <span>Simpan Progres Jasa ({progressVal}%)</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Dialog Konfirmasi Tolak Pengajuan Progres Vendor */}
      {rejectModalWo && (
        <div className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 shadow-2xl border border-slate-200 space-y-4 animate-in fade-in zoom-in-95">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h4 className="font-black text-slate-900 text-sm">Tolak Pengajuan Progres Vendor</h4>
                <p className="text-xs text-slate-500">WO: <span className="font-mono font-bold text-slate-700">{rejectModalWo.id}</span> • Vendor: {rejectModalWo.vendor}</p>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                Alasan Penolakan / Catatan Revisi untuk Vendor:
              </label>
              <textarea
                rows={3}
                required
                value={rejectReasonInput}
                onChange={(e) => setRejectReasonInput(e.target.value)}
                placeholder="Contoh: Volume penarikan kawat A3CS baru terpasang 1 gawang di lapangan, mohon sesuaikan volume sebelum diajukan kembali..."
                className="w-full p-3 text-xs border border-rose-300 rounded-xl focus:ring-2 focus:ring-rose-500/20 focus:outline-none"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setRejectModalWo(null)}
                className="px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg transition cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleConfirmReject}
                className="px-4 py-1.5 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-lg transition shadow-xs cursor-pointer flex items-center gap-1"
              >
                <X className="w-3.5 h-3.5" />
                <span>Kirim Penolakan</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ---------------------------------------------------------------------- */}
      {/* MODAL 3: DETAIL LAPORAN REALISASI & RETUR SISA MATERIAL (TUG-10)       */}
      {/* ---------------------------------------------------------------------- */}
      {verifRealizationWo && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-white rounded-none sm:rounded-2xl max-w-3xl w-full h-dvh sm:h-auto sm:max-h-[92vh] flex flex-col shadow-2xl border-0 sm:border border-slate-200 animate-in fade-in zoom-in-95 duration-150">
            {/* Header Modal */}
            <div className="p-3.5 sm:p-5 border-b border-slate-200 flex items-center justify-between gap-2 bg-emerald-50/60 rounded-none sm:rounded-t-2xl shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                  <RotateCcw className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm sm:text-base font-black text-slate-900 tracking-tight truncate">
                    Pengesahan Realisasi &amp; Retur Material (TUG-10)
                  </h3>
                  <p className="text-xs text-slate-500 truncate">
                    WO: <b className="text-slate-800 font-mono">{verifRealizationWo.id}</b> • Progres Jasa Sah: <b className="text-indigo-700 font-mono">{verifRealizationWo.progressJasa ?? 0}%</b>
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setVerifRealizationWo(null)}
                className="p-1.5 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-lg transition cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Body Modal */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
              <div className="p-3 bg-indigo-50/80 border border-indigo-200 rounded-xl flex items-start gap-2.5 text-xs text-indigo-950">
                <Lock className="w-4 h-4 text-indigo-700 shrink-0 mt-0.5" />
                <div>
                  <b>Mode Otomatis Terkunci (Opsi 1):</b> Angka <b>Terpasang</b> dan <b>Diretur ke Gudang</b> dikunci otomatis mengikuti capaian Progres Jasa yang telah disahkan (<b>{verifRealizationWo.progressJasa ?? 0}%</b>) untuk mencegah selisih antara tagihan jasa dan pemakaian material.
                </div>
              </div>

              <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                {verifRealizationWo.returStatus === 'RETUR_DITOLAK' && (
                  <div className="md:col-span-2 p-3 rounded-xl bg-rose-50 border border-rose-300 text-rose-900">
                    <div className="font-bold">⚠️ Retur TUG-10 Ditolak Admin Gudang — Menunggu Revisi Vendor</div>
                    {verifRealizationWo.returRejectionReason && (
                      <div className="text-[11px] mt-0.5">Alasan: {verifRealizationWo.returRejectionReason}</div>
                    )}
                  </div>
                )}
                <div>
                  <span className="text-slate-400 block font-medium">Pelanggan:</span>
                  <span className="font-bold text-slate-800">{verifRealizationWo.customerName}</span>
                </div>
                <div>
                  <span className="text-slate-400 block font-medium">Waktu Lapor Vendor:</span>
                  <span className="font-bold text-slate-800">{verifRealizationWo.vendorRealizationDate || 'Baru Saja'}</span>
                </div>
                {verifRealizationWo.slipReturNumber && (
                  <div>
                    <span className="text-slate-400 block font-medium">No. Dokumen Slip Retur (TUG-10):</span>
                    <span className="font-mono font-bold text-amber-800 bg-amber-100 px-2 py-0.5 rounded border border-amber-300 inline-block mt-0.5">
                      {verifRealizationWo.slipReturNumber}
                    </span>
                  </div>
                )}
                {(verifRealizationWo.slipReturPhotos || []).length > 0 && (
                  <div>
                    <span className="text-slate-400 block font-medium mb-1">Bukti Foto Retur Vendor:</span>
                    <div className="flex flex-wrap gap-1.5">
                      {(verifRealizationWo.slipReturPhotos || []).map((url, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => setPreviewPhotoModal(url)}
                          className="px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 font-bold text-[11px] flex items-center gap-1 cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" /> Foto #{idx + 1}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                <div className="md:col-span-2 pt-2 border-t border-slate-200">
                  <span className="text-slate-400 block font-medium">Catatan / Bukti Serah Terima Vendor:</span>
                  <p className="text-slate-700 italic mt-0.5">
                    &quot;{verifRealizationWo.vendorRealizationNotes || 'Tidak ada catatan khusus dari vendor.'}&quot;
                  </p>
                </div>
              </div>

              {/* Rincian Material */}
              {(() => {
                const returnedList = verifRealizationItems.filter((it) => it.qtyReturned > 0);
                const hasAnyRetur = returnedList.length > 0;

                if (!hasAnyRetur) {
                  return (
                    <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl flex items-center gap-3">
                      <CheckCircle2 className="w-6 h-6 text-emerald-600 shrink-0" />
                      <div>
                        <div className="text-xs font-bold text-emerald-900">
                          Seluruh Material Habis Terpasang 100% Sesuai Progres Jasa (Nihil Retur)
                        </div>
                        <div className="text-[11px] text-emerald-700 mt-0.5">
                          Berdasarkan realisasi Progres Jasa yang disahkan, 100% material yang diambil dari gudang telah terpasang tanpa barang sisa.
                        </div>
                      </div>
                    </div>
                  );
                }

                return (
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                      <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                        <RotateCcw className="w-3.5 h-3.5 text-amber-600" />
                        <span>Daftar Material &amp; Sisa Retur ke Gudang ({returnedList.length} Item Retur)</span>
                      </span>
                      <span className="text-[11px] text-amber-700 font-semibold bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
                        Wajib Masuk Gudang PLN
                      </span>
                    </div>

                    <div className="border border-slate-200 rounded-xl overflow-x-auto shadow-2xs">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-50 text-slate-600 text-[10px] uppercase font-bold border-b border-slate-200">
                          <tr>
                            <th className="py-2 px-3 w-10 text-center">No</th>
                            <th className="py-2 px-3">Nama Material &amp; Acuan Jasa</th>
                            <th className="py-2 px-3 text-center">Qty Diambil</th>
                            <th className="py-2 px-3 text-center bg-emerald-50 text-emerald-800">🔒 Terpasang</th>
                            <th className="py-2 px-3 text-center bg-rose-50 text-rose-800">🔒 Diretur</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {verifRealizationItems.map((it, idx) => (
                            <tr key={idx} className={it.qtyReturned > 0 ? 'bg-amber-50/40 font-medium' : 'text-slate-500'}>
                              <td className="py-2 px-3 text-center text-slate-400">{idx + 1}</td>
                              <td className="py-2 px-3">
                                <div className="font-semibold text-slate-800">{it.material}</div>
                                {it.jasaSourceLabel && (
                                  <div className="text-[10px] text-indigo-700 font-medium mt-0.5">
                                    🔗 {it.jasaSourceLabel}
                                  </div>
                                )}
                              </td>
                              <td className="py-2 px-3 text-center font-bold text-slate-700 whitespace-nowrap">
                                {it.qtyTaken} {it.unit}
                              </td>
                              <td className="py-2 px-3 text-center text-emerald-700 font-bold whitespace-nowrap">
                                {it.qtyInstalled} {it.unit}
                              </td>
                              <td className="py-2 px-3 text-center text-rose-700 font-bold whitespace-nowrap">
                                {it.qtyReturned > 0 ? (
                                  <span className="px-2 py-0.5 rounded bg-rose-100 border border-rose-300">
                                    {it.qtyReturned} {it.unit}
                                  </span>
                                ) : (
                                  '0'
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                );
              })()}

              {/* Catatan Tambahan Pengawas */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Catatan Pengawas (Opsional):
                </label>
                <input
                  type="text"
                  value={verifRealizationNotes}
                  onChange={(e) => setVerifRealizationNotes(e.target.value)}
                  placeholder="Contoh: Sisa material telah diverifikasi fisik dan diserahterimakan ke gudang UP3..."
                  className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                />
              </div>
            </div>

            {/* Footer Modal */}
            <div className="p-4 border-t border-slate-200 flex items-center justify-between bg-slate-50 rounded-b-2xl">
              <button
                type="button"
                onClick={() => setVerifRealizationWo(null)}
                className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-200 rounded-xl transition cursor-pointer"
              >
                Tutup
              </button>

              {verifRealizationWo.returStatus === 'RETUR_DISETUJUI' ? (
                <span className="px-4 py-2 text-xs font-bold text-emerald-800 bg-emerald-100 border border-emerald-300 rounded-xl inline-flex items-center gap-1.5">
                  <Lock className="w-4 h-4 text-emerald-700" />
                  <span>Retur TUG-10 Telah Diterima Gudang (Terkunci)</span>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={handleSaveRealization}
                  className="px-5 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl shadow-xs transition flex items-center gap-1.5 cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>
                    {verifRealizationWo.pengawasRealizationVerified ? 'Perbarui Pengesahan TUG-10' : '✓ Sahkan Realisasi & TUG-10'}
                  </span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ---------------------------------------------------------------------- */}
      {/* MODAL 4: PREVIEW FOTO SURAT JALAN VENDOR */}
      {/* ---------------------------------------------------------------------- */}
      {previewPhotoModal && (
        <div className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-black/80 backdrop-blur-xs">
          <div className="bg-white rounded-2xl max-w-2xl w-full p-4 shadow-2xl space-y-3">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2">
              <h3 className="text-sm font-bold text-slate-900">Foto Fisik Surat Jalan Vendor</h3>
              <button
                type="button"
                onClick={() => setPreviewPhotoModal(null)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="max-h-[70vh] overflow-auto flex items-center justify-center bg-slate-100 rounded-xl p-2">
              <img
                src={previewPhotoModal}
                alt="Surat Jalan Vendor"
                className="max-h-[65vh] object-contain rounded-lg shadow-xs"
              />
            </div>
            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={() => setPreviewPhotoModal(null)}
                className="px-4 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-lg transition"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ---------------------------------------------------------------------- */}
      {/* MODAL 5: DETAIL KENDALA LAPANGAN REKANAN VENDOR */}
      {/* ---------------------------------------------------------------------- */}
      {detailKendalaModal && (
        <div className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl max-w-lg w-full p-5 shadow-2xl space-y-4 border border-rose-200 animate-in zoom-in-95 duration-150">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Laporan Kendala Fisik Lapangan
                  </h3>
                  <p className="text-[11px] text-slate-500 line-clamp-1">
                    {detailKendalaModal.title}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDetailKendalaModal(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-2">
              <span className="text-[11px] font-bold text-rose-900 uppercase tracking-tight">
                Uraian Kendala / Hambatan Rekanan Vendor:
              </span>
              <div className="p-3.5 bg-rose-50/80 rounded-xl border border-rose-200 text-xs text-rose-950 font-medium leading-relaxed whitespace-pre-wrap">
                {detailKendalaModal.kendala}
              </div>
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-slate-100">
              <span className="text-[10.5px] text-slate-400 italic">
                *Informasi dilaporkan langsung oleh rekanan saat input progres jasa
              </span>
              <button
                type="button"
                onClick={() => setDetailKendalaModal(null)}
                className="px-4 py-2 text-xs font-bold text-white bg-slate-800 hover:bg-slate-900 rounded-xl transition shadow-xs cursor-pointer"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Rekap Read-Only Status Capaian Jasa per Sub-Bab */}
      {rekapWo && (
        <ModalRekapProgresJasa
          wo={rekapWo}
          items={getWoJasaItems(rekapWo)}
          onClose={() => setRekapWo(null)}
          onPreviewPhoto={(url) => setPreviewPhotoModal(url)}
        />
      )}
    </div>
  );
};
