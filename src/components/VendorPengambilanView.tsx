'use client';

import React, { useState, useMemo } from 'react';
import {
  Package,
  CheckCircle2,
  FileCheck2,
  Upload,
  Search,
  Building2,
  Clock,
  Eye,
  FileText,
  Boxes,
  X,
  Camera,
  RotateCcw,
  Check,
  AlertTriangle,
  ShieldAlert,
  Info,
  Calendar,
  Bell,
  Lock,
  Plus,
  Layers,
  Trash2,
  TrendingUp,
  Zap,
  Send,
  ChevronRight
} from 'lucide-react';
import { usePromotorStore } from '@/store/usePromotorStore';
import { WorkOrderRecord, WoJasaItem, WoMaterialItem } from '@/types';
import { calculateRabFromSurvey } from '@/data/rabMasterData';
import { calculateTiangRabFromSurvey } from '@/data/surveyRabCalculator';
import { ModalRekapProgresJasa } from '@/components/ModalRekapProgresJasa';
import { SweepingWoModal } from '@/components/SweepingWoModal';
import { filterWorkOrdersForUser } from '@/lib/permissions';
import { SuperAdminDeleteWoButton } from '@/components/SuperAdminDeleteWoButton';
import { Pagination } from '@/components/Pagination';
import { uploadImageToServer, UploadCategory } from '@/lib/uploadClient';
import {
  computeAutoMaterialRealizationFromJasa,
  getTug10JasaGateStatus,
  isWoSelesaiOpsiA,
  AutoMaterialRealizationRow,
} from '@/lib/jasaToMaterialMapper';

// Nomor Surat Jalan TUG-9 & Slip Retur TUG-10 baru (dipanggil hanya dari event handler).
const generateSjNumber = () => `SJ-${String(Date.now()).slice(-5)}/GDG-PLN/${new Date().getFullYear()}`;
const generateTug10Number = () => `TUG10-${String(Date.now()).slice(-5)}/RETUR-PLN/${new Date().getFullYear()}`;

const parseSupervisor = (s?: string) => {
  if (!s || s === '—' || s === '-') return { name: '—', role: '' };
  const parts = s.split('(');
  const name = parts[0].trim();
  const role = parts.length > 1 ? parts[1].replace(')', '').trim() : '';
  return { name, role };
};

// Tentukan jalur SJ: pakai field channel eksplisit, fallback ke heuristik data lama.
const getSjChannel = (
  wo: WorkOrderRecord,
  s: { channel?: 'SAP' | 'NON_SAP'; reservationNumber?: string; suratJalanNumber?: string }
): 'SAP' | 'NON_SAP' => {
  if (s.channel) return s.channel;
  if (s.reservationNumber && wo.reservationNumberNonStock && s.reservationNumber === wo.reservationNumberNonStock) return 'NON_SAP';
  if (s.suratJalanNumber && s.suratJalanNumber.toLowerCase().includes('nonsap')) return 'NON_SAP';
  return 'SAP';
};

// Helper: Ambil kuantitas yang sudah diambil per jalur (SAP vs Non-SAP)
const getPrevTaken = (m: WoMaterialItem, channel: 'SAP' | 'NON_SAP') => {
  const isTiang = (m.kategori || '').toUpperCase().includes('TIANG') ||
    m.material.toLowerCase().includes('pole;concrete') ||
    m.material.toLowerCase().startsWith('tiang beton') ||
    (m.material.toLowerCase().includes('tiang') && !m.material.toLowerCase().includes('serandang')) ||
    (m.kode && m.kode.toLowerCase().includes('tng'));

  const resSap = m.qtyReservedSap !== undefined ? m.qtyReservedSap : (isTiang ? 0 : (m.qtyReserved || 0));
  const resNonSap = m.qtyReservedNonSap !== undefined ? m.qtyReservedNonSap : (isTiang ? (m.qtyReserved || 0) : 0);

  if (channel === 'SAP') {
    if (m.qtyTakenSap !== undefined) return m.qtyTakenSap;
    return Math.min(m.qtyTaken || 0, resSap);
  } else {
    if (m.qtyTakenNonSap !== undefined) return m.qtyTakenNonSap;
    return Math.max(0, (m.qtyTaken || 0) - resSap);
  }
};

export const VendorPengambilanView: React.FC = () => {
  const { 
    workOrders, 
    surveys,
    customKhsPrices,
    khsCatalogOverrides,
    vendorConfirmMaterialTaken, 
    vendorSubmitRealization, 
    vendorSubmitProgress,
    showToast,
    vendorPickupTransactions,
    currentUser,
    currentRole
  } = usePromotorStore();

  const [searchTerm, setSearchTerm] = useState('');
  const [filterVendor, setFilterVendor] = useState<string>('ALL');
  const [filterPackage, setFilterPackage] = useState<'ALL' | 'WO Paket 1' | 'WO Paket 2' | 'WO Tiang'>('ALL');
  const [activeTab, setActiveTab] = useState<'ALL' | 'SIAP_AMBIL' | 'VERIFIKASI_SJ' | 'PROGRES_JASA' | 'REALISASI' | 'SELESAI' | 'RIWAYAT_PENGAMBILAN'>('ALL');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [riwayatPage, setRiwayatPage] = useState(1);
  const [riwayatPageSize, setRiwayatPageSize] = useState(10);

  // Modal 1: Lihat Kebutuhan Material WO
  const [selectedWoForDetail, setSelectedWoForDetail] = useState<WorkOrderRecord | null>(null);

  // Modal 2: Konfirmasi Material Diterima & Upload Surat Jalan
  const [uploadSjWo, setUploadSjWo] = useState<WorkOrderRecord | null>(null);
  const [selectedChannel, setSelectedChannel] = useState<'SAP' | 'NON_SAP'>('SAP');
  const [noSjInput, setNoSjInput] = useState('');
  const [tglSjInput, setTglSjInput] = useState('');
  const [noReservasiInput, setNoReservasiInput] = useState('');
  const [noGiInput, setNoGiInput] = useState('');
  const [sjPhotos, setSjPhotos] = useState<string[]>([]);
  const [receiptPhotos, setReceiptPhotos] = useState<string[]>([]);
  const [batchTaken, setBatchTaken] = useState<Record<string, number>>({});
  const [vendorReceiptNote, setVendorReceiptNote] = useState('');
  const [fullscreenImage, setFullscreenImage] = useState<{ title: string; url: string } | null>(null);

  // Modal 3: Konfirmasi Realisasi Terpasang & Retur (TUG-10) — Opsi 1 Full Auto-Lock
  const [realizationWo, setRealizationWo] = useState<WorkOrderRecord | null>(null);
  const [realizationItems, setRealizationItems] = useState<AutoMaterialRealizationRow[]>([]);
  const [vendorRealizationNote, setVendorRealizationNote] = useState('');
  const [slipReturNumberInput, setSlipReturNumberInput] = useState('');
  const [slipReturDateInput, setSlipReturDateInput] = useState('');
  const [slipReturPhotosInput, setSlipReturPhotosInput] = useState<string[]>([]);

  // Modal 4: Lihat Foto Surat Jalan & Rekap TUG-9
  const [viewSjPhotoWo, setViewSjPhotoWo] = useState<WorkOrderRecord | null>(null);
  const [selectedSjIndex, setSelectedSjIndex] = useState<number>(0);
  const [viewSjMode, setViewSjMode] = useState<'SINGLE' | 'REKAP'>('SINGLE');

  // Modal 5: Update Progres Jasa Lapangan oleh Rekanan Vendor
  const [progressWo, setProgressWo] = useState<WorkOrderRecord | null>(null);
  const [progressVal, setProgressVal] = useState<number>(0);
  const [progressNote, setProgressNote] = useState<string>('');
  const [progressPhotosInput, setProgressPhotosInput] = useState<string[]>([]);
  const [progressJasaItems, setProgressJasaItems] = useState<WoJasaItem[]>([]);

  // Modal 6: Rekap Read-Only Status Capaian Jasa per Sub-Bab
  const [rekapWo, setRekapWo] = useState<WorkOrderRecord | null>(null);

  // Modal 7: Sweeping Material otomatis per WO
  const [sweepingWo, setSweepingWo] = useState<WorkOrderRecord | null>(null);

  // --------------------------------------------------------------------------
  // Helper: Kelompok Jasa & Perhitungan Progres Riil per WO
  // --------------------------------------------------------------------------
  const getWoJasaItems = (wo: WorkOrderRecord): WoJasaItem[] => {
    // 1. Jika ada draft pending progress dari vendor, utamakan itu
    if (wo.pendingJasaItems && wo.pendingJasaItems.length > 0) {
      return wo.pendingJasaItems;
    }
    // 2. Jika WO sudah memiliki jasaItems resmi, pakai data WO
    if (wo.jasaItems && wo.jasaItems.length > 0) {
      return wo.jasaItems;
    }

    // 3. Hubungkan dengan survey terkait untuk mengambil Kelompok Jasa murni dari Dokumen WO / RAB (tanpa fallback survey pelanggan lain)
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
  };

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

    const isAllCompleted = !hasRemainingToTakeOrVerify && !hasHeld;
    if (isAllCompleted) return 100;

    const totalFulfillment = mats.reduce((sum, m) => {
      if (m.isHold || !m.isVerified) return sum;
      const req = m.qtyAllocated || m.qtyReksis || 1;
      const taken = m.qtyTaken || 0;
      return sum + (req > 0 ? Math.min(1, taken / req) : 0);
    }, 0);

    const calculatedPct = Math.round((totalFulfillment / mats.length) * 100);
    return Math.min(99, Math.max(1, calculatedPct));
  };

  // Handlers untuk Modal Progres Jasa Vendor
  const handleOpenProgressModal = (wo: WorkOrderRecord) => {
    // Progres jasa yang sudah dikunci pengawas tidak boleh dibuka untuk diubah.
    if (wo.progressJasaLocked) {
      showToast(
        `🔒 Progres jasa WO ${wo.id} sudah dikunci oleh ${wo.progressLockedBy || 'Pengawas'} — update vendor tidak diterima.`
      );
      return;
    }
    setProgressWo(wo);
    const initialItems = getWoJasaItems(wo).map((it) => ({ ...it }));
    setProgressJasaItems(initialItems);
    const currentJasa = calculateJasaProgress(initialItems);
    setProgressVal(currentJasa);
    setProgressNote(wo.progressSubmittedNote || wo.catatan || '');
    setProgressPhotosInput(wo.progressPhotos || []);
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

  const handleUpdateItemPhoto = (idx: number, photoBase64: string, caption?: string) => {
    setProgressJasaItems((prev) => {
      const copy = [...prev];
      const item = { ...copy[idx] };
      item.evidencePhoto = photoBase64;
      if (caption !== undefined) {
        item.evidenceCaption = caption;
      }
      copy[idx] = item;
      return copy;
    });
  };

  const handleRemoveItemPhoto = (idx: number) => {
    setProgressJasaItems((prev) => {
      const copy = [...prev];
      const item = { ...copy[idx] };
      delete item.evidencePhoto;
      delete item.evidenceCaption;
      copy[idx] = item;
      return copy;
    });
  };

  const handleUpdateItemKendala = (idx: number, kendalaText: string) => {
    setProgressJasaItems((prev) => {
      const copy = [...prev];
      const item = { ...copy[idx] };
      item.kendala = kendalaText;
      copy[idx] = item;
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
      const copy = prev.map((item) => ({
        ...item,
        qtyRealisasi: item.qtyTarget,
        progresPersen: 100,
      }));
      setProgressVal(100);
      return copy;
    });
    showToast('Semua item jasa diset realisasi 100%');
  };

  const handleResetAll = () => {
    setProgressJasaItems((prev) => {
      const copy = prev.map((item) => ({
        ...item,
        qtyRealisasi: 0,
        progresPersen: 0,
      }));
      setProgressVal(0);
      return copy;
    });
    showToast('Semua volume realisasi di-reset ke 0');
  };

  const canActAsVendor = currentRole === 'Super Admin' || currentRole === 'Vendor';

  const handleSubmitProgressVendor = () => {
    if (!canActAsVendor) {
      showToast('⚠️ Hanya Rekanan Vendor / Super Admin yang berwenang mengajukan progres lapangan.');
      return;
    }
    if (!progressWo) return;
    vendorSubmitProgress(
      progressWo.id,
      progressJasaItems,
      progressWo.vendor,
      progressNote.trim(),
      progressPhotosInput
    );
    alert(`✓ Progres Jasa WO ${progressWo.noWorkOrder || progressWo.id} berhasil dikirim ke Pengawas untuk diverifikasi.`);
    setProgressWo(null);
  };

  // Filter WO aktif untuk rekanan vendor (dibatasi sesuai akun vendor login)
  const visibleWorkOrders = useMemo(
    () => filterWorkOrdersForUser(workOrders, currentUser),
    [workOrders, currentUser]
  );

  const approvedWos = useMemo(() => {
    return visibleWorkOrders.filter(
      (w) =>
        (w.approvalStatus === 'APPROVED' ||
          (!w.approvalStatus &&
            (w.status === 'Konstruksi' || w.status === 'Verifikasi SJ' || w.status === 'Selesai' || w.status === 'Closeout'))) &&
        w.status !== 'Draf' &&
        w.status !== 'Menunggu Persetujuan Asman' &&
        w.status !== 'Dikembalikan'
    );
  }, [visibleWorkOrders]);

  // Daftar nama vendor unik
  const vendorOptions = useMemo(() => {
    return Array.from(new Set(approvedWos.map((w) => w.vendor))).filter(Boolean);
  }, [approvedWos]);

  // Tab Filtering
  const filteredWos = useMemo(() => {
    return approvedWos.filter((w) => {
      const q = searchTerm.toLowerCase();
      const matchSearch =
        w.id.toLowerCase().includes(q) ||
        w.customerName.toLowerCase().includes(q) ||
        w.vendor.toLowerCase().includes(q) ||
        (w.spkNumber && w.spkNumber.toLowerCase().includes(q)) ||
        (w.suratJalanNumber && w.suratJalanNumber.toLowerCase().includes(q));

      if (!matchSearch) return false;
      if (filterVendor !== 'ALL' && w.vendor !== filterVendor) return false;
      if (filterPackage !== 'ALL' && w.category !== filterPackage) return false;

      if (activeTab === 'SIAP_AMBIL') {
        const mats = w.materials || [];
        const hasRemainingToTake = mats.some((m) => {
          if (m.isHold) return false;
          const req = m.qtyReserved !== undefined ? m.qtyReserved : 0;
          return req > 0 && (m.qtyTaken || 0) < req;
        });
        return (w.reservationStatus === 'Siap Ambil' || w.reservationStatus === 'Siap Ambil Sebagian' || w.reservationStatus === 'Reservasi Sebagian') && hasRemainingToTake;
      }
      if (activeTab === 'VERIFIKASI_SJ') {
        return Boolean(w.suratJalanNumber) && (!w.sjVerificationStatus || w.sjVerificationStatus === 'BELUM_DIPERIKSA');
      }
      if (activeTab === 'PROGRES_JASA') {
        return w.progressStatus === 'MENUNGGU_VERIFIKASI_PROGRESS' || (w.progressJasa !== undefined && w.progressJasa > 0);
      }
      if (activeTab === 'REALISASI') {
        return (
          w.vendorReceiptConfirmed &&
          (Boolean(w.progressJasaLocked) || w.status === 'Closeout' || Boolean(w.vendorRealizationSubmitted)) &&
          !w.pengawasRealizationVerified
        );
      }
      if (activeTab === 'SELESAI') {
        return isWoSelesaiOpsiA(w);
      }

      return true;
    });
  }, [approvedWos, searchTerm, filterVendor, filterPackage, activeTab]);

  const safePage = Math.min(page, Math.max(1, Math.ceil(filteredWos.length / pageSize)));
  const paginatedWos = filteredWos.slice((safePage - 1) * pageSize, safePage * pageSize);

  const safeRiwayatPage = Math.min(riwayatPage, Math.max(1, Math.ceil(vendorPickupTransactions.length / riwayatPageSize)));
  const paginatedTransactions = vendorPickupTransactions.slice(
    (safeRiwayatPage - 1) * riwayatPageSize,
    safeRiwayatPage * riwayatPageSize
  );

  // Counts for tabs
  const tabCounts = useMemo(() => {
    return {
      all: approvedWos.length,
      siapAmbil: approvedWos.filter((w) => {
        const mats = w.materials || [];
        const hasRemainingToTake = mats.some((m) => {
          if (m.isHold) return false;
          const req = m.qtyReserved !== undefined ? m.qtyReserved : 0;
          return req > 0 && (m.qtyTaken || 0) < req;
        });
        return (w.reservationStatus === 'Siap Ambil' || w.reservationStatus === 'Siap Ambil Sebagian' || w.reservationStatus === 'Reservasi Sebagian') && hasRemainingToTake;
      }).length,
      verifikasiSj: approvedWos.filter((w) => Boolean(w.suratJalanNumber) && (!w.sjVerificationStatus || w.sjVerificationStatus === 'BELUM_DIPERIKSA')).length,
      progresJasa: approvedWos.filter((w) => w.progressStatus === 'MENUNGGU_VERIFIKASI_PROGRESS').length,
      realisasi: approvedWos.filter(
        (w) =>
          w.vendorReceiptConfirmed &&
          (Boolean(w.progressJasaLocked) || w.status === 'Closeout' || Boolean(w.vendorRealizationSubmitted)) &&
          !w.pengawasRealizationVerified
      ).length,
      selesai: approvedWos.filter((w) => isWoSelesaiOpsiA(w)).length,
    };
  }, [approvedWos]);

  // Handlers Modal 2: Konfirmasi Ambil & Upload SJ & Bukti Penerimaan
  const handleOpenUploadSj = (wo: WorkOrderRecord, initialChannel?: 'SAP' | 'NON_SAP') => {
    setUploadSjWo(wo);
    const mats = wo.materials || [];
    const hasAnyTaken = mats.some((m) => (m.qtyTaken || 0) > 0);

    // Tentukan channel pengambilan: SAP (Stok Gudang) atau NON_SAP (Pabrikan/Tiang)
    const hasSapReserved = mats.some((m) => (m.qtyReservedSap !== undefined ? m.qtyReservedSap : (m.qtyReserved || 0)) > 0);
    const hasNonSapReserved = mats.some((m) => (m.qtyReservedNonSap || 0) > 0);
    
    let activeChannel: 'SAP' | 'NON_SAP' = initialChannel || 'SAP';
    if (!initialChannel) {
      if (hasSapReserved) activeChannel = 'SAP';
      else if (hasNonSapReserved) activeChannel = 'NON_SAP';
      else activeChannel = 'SAP';
    }
    setSelectedChannel(activeChannel);

    // Inisialisasi kuantitas yang diambil pada batch saat ini:
    // HANYA untuk material yang direservasi pengawas saat itu (qtyReserved > 0)
    // dan sesuai dengan channel yang sedang aktif (SAP vs Non-SAP).
    const initialBatch: Record<string, number> = {};
    let hasNewBatchForChannel = false;
    mats.forEach((m) => {
      const isTiang = (m.kategori || '').toUpperCase().includes('TIANG') ||
        m.material.toLowerCase().includes('pole;concrete') ||
        m.material.toLowerCase().startsWith('tiang beton') ||
        (m.material.toLowerCase().includes('tiang') && !m.material.toLowerCase().includes('serandang')) ||
        (m.kode && m.kode.toLowerCase().includes('tng'));

      const resSap = m.qtyReservedSap !== undefined ? m.qtyReservedSap : (isTiang ? 0 : (m.qtyReserved || 0));
      const resNonSap = m.qtyReservedNonSap !== undefined ? m.qtyReservedNonSap : (isTiang ? (m.qtyReserved || 0) : 0);
      const resForChannel = activeChannel === 'SAP' ? resSap : resNonSap;

      if (m.isHold || resForChannel <= 0) {
        initialBatch[m.material] = 0;
      } else {
        const prevTaken = getPrevTaken(m, activeChannel);
        const sisa = Math.max(0, resForChannel - prevTaken);
        initialBatch[m.material] = sisa;
        if (sisa > 0) hasNewBatchForChannel = true;
      }
    });
    setBatchTaken(initialBatch);

    // Temukan Surat Jalan yang sudah ada sesuai channel aktif (SAP vs Non-SAP).
    // PENTING: Bila ini adalah Pengambilan Tahap 2+ (masih ada sisa baru yang diambil DAN sudah pernah ambil di tahap sebelumnya),
    // terbitkan nomor Surat Jalan BARU agar SJ Tahap 1 tidak tertimpa!
    const existingChannelSj = (wo.suratJalanList || []).find((s) => getSjChannel(wo, s) === activeChannel);
    const isNewStagePickup = hasNewBatchForChannel && Boolean(existingChannelSj || hasAnyTaken);

    let defaultNoSj = '';
    if (isNewStagePickup) {
      defaultNoSj = generateSjNumber();
    } else {
      defaultNoSj = existingChannelSj?.suratJalanNumber || (activeChannel === 'SAP' ? (wo.suratJalanNumber || generateSjNumber()) : generateSjNumber());
    }

    setNoSjInput(defaultNoSj);
    setTglSjInput(
      !isNewStagePickup && existingChannelSj?.suratJalanDate
        ? existingChannelSj.suratJalanDate.split('T')[0]
        : new Date().toISOString().split('T')[0]
    );

    // Nomor Reservasi awal sesuai channel
    const initialResNo = activeChannel === 'NON_SAP'
      ? (existingChannelSj?.reservationNumber || wo.reservationNumberNonStock || wo.reservationNumber || '')
      : (existingChannelSj?.reservationNumber || wo.reservationNumber || wo.reservationNumberNonStock || '');
    setNoReservasiInput(initialResNo);
    setNoGiInput(isNewStagePickup ? '' : (existingChannelSj?.giNumber || wo.giNumber || ''));

    // Inisialisasi daftar berkas foto Surat Jalan & Bukti Penerimaan (Multi-file support)
    // Jangan membawa foto dari SJ tahap sebelumnya atau dummy URL otomatis
    const cleanDummyPhotos = (arr?: string[]) =>
      (arr || []).filter((u) => Boolean(u) && !u.includes('photo-1586528116311-ad8dd3c8310d'));
    const existingSjPhotos = cleanDummyPhotos(
      existingChannelSj?.photos && existingChannelSj.photos.length > 0
        ? existingChannelSj.photos
        : wo.suratJalanPhotos && wo.suratJalanPhotos.length > 0
        ? wo.suratJalanPhotos
        : (wo.suratJalanPhoto ? [wo.suratJalanPhoto] : [])
    );
    setSjPhotos(isNewStagePickup ? [] : existingSjPhotos);
    setReceiptPhotos(isNewStagePickup ? [] : cleanDummyPhotos(existingChannelSj?.receiptPhotos || wo.receiptPhotos));

    setVendorReceiptNote(
      isNewStagePickup
        ? 'Pengambilan material bertahap dari Gudang UP3 Banten Selatan.'
        : (existingChannelSj?.notes || wo.vendorReceiptNotes || 'Material diambil lengkap dari Gudang UP3 Banten Selatan dalam kondisi baik.')
    );
  };

  // Helper untuk switch tab channel SAP / Non-SAP di dalam modal pengambilan
  const switchChannel = (channel: 'SAP' | 'NON_SAP') => {
    if (!uploadSjWo) return;
    setSelectedChannel(channel);

    // Hitung ulang batch taken sesuai material channel ini terlebih dahulu untuk tahu apakah ini batch baru
    const mats = uploadSjWo.materials || [];
    const newBatch: Record<string, number> = {};
    let hasNewBatchForChannel = false;
    mats.forEach((m) => {
      const isTiang = (m.kategori || '').toUpperCase().includes('TIANG') ||
        m.material.toLowerCase().includes('pole;concrete') ||
        m.material.toLowerCase().startsWith('tiang beton') ||
        (m.material.toLowerCase().includes('tiang') && !m.material.toLowerCase().includes('serandang')) ||
        (m.kode && m.kode.toLowerCase().includes('tng'));

      const resSap = m.qtyReservedSap !== undefined ? m.qtyReservedSap : (isTiang ? 0 : (m.qtyReserved || 0));
      const resNonSap = m.qtyReservedNonSap !== undefined ? m.qtyReservedNonSap : (isTiang ? (m.qtyReserved || 0) : 0);
      const resForChannel = channel === 'SAP' ? resSap : resNonSap;

      if (m.isHold || resForChannel <= 0) {
        newBatch[m.material] = 0;
      } else {
        const prevTaken = getPrevTaken(m, channel);
        const sisa = Math.max(0, resForChannel - prevTaken);
        newBatch[m.material] = sisa;
        if (sisa > 0) hasNewBatchForChannel = true;
      }
    });
    setBatchTaken(newBatch);

    const existingChannelSj = (uploadSjWo.suratJalanList || []).find((s) => getSjChannel(uploadSjWo, s) === channel);
    const isNewStagePickup = hasNewBatchForChannel && Boolean(existingChannelSj);

    if (!isNewStagePickup && existingChannelSj?.suratJalanNumber) {
      setNoSjInput(existingChannelSj.suratJalanNumber);
      if (existingChannelSj.suratJalanDate) setTglSjInput(existingChannelSj.suratJalanDate.split('T')[0]);
      setNoGiInput(existingChannelSj.giNumber || '');
    } else {
      setNoSjInput(generateSjNumber());
      setTglSjInput(new Date().toISOString().split('T')[0]);
      setNoGiInput('');
    }

    // Sesuaikan default No Reservasi
    if (channel === 'NON_SAP') {
      setNoReservasiInput(existingChannelSj?.reservationNumber || uploadSjWo.reservationNumberNonStock || uploadSjWo.reservationNumber || '');
    } else {
      setNoReservasiInput(existingChannelSj?.reservationNumber || uploadSjWo.reservationNumber || uploadSjWo.reservationNumberNonStock || '');
    }
  };

  const handleBatchQtyChange = (materialName: string, val: number, maxAllowed: number) => {
    const safeVal = Math.max(0, Math.min(maxAllowed, isNaN(val) ? 0 : val));
    setBatchTaken((prev) => ({
      ...prev,
      [materialName]: safeVal,
    }));
  };

  // Helper upload terkompresi ke VPS storage (/api/upload) untuk multi-foto
  const uploadMultipleImages = async (
    files: FileList | null,
    category: UploadCategory,
    onUrls: (urls: string[]) => void
  ) => {
    if (!files || files.length === 0) return;
    const uploaded: string[] = [];
    let offlineUsed = false;
    let failedCount = 0;

    for (const file of Array.from(files)) {
      try {
        const res = await uploadImageToServer(file, category);
        uploaded.push(res.url);
        if (res.usedOfflineFallback) offlineUsed = true;
      } catch {
        failedCount++;
      }
    }

    if (uploaded.length > 0) {
      onUrls(uploaded);
      if (offlineUsed) {
        showToast('📶 Offline/server tidak terjangkau — foto disimpan sementara di perangkat.');
      }
    }
    if (failedCount > 0) {
      showToast(`⚠️ ${failedCount} foto gagal diproses (format tidak didukung atau melebihi batas).`);
    }
  };

  // Helper Multi-Upload Surat Jalan
  const handleFileSelectSj = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    await uploadMultipleImages(files, 'tug9', (urls) => setSjPhotos((prev) => [...prev, ...urls]));
    e.target.value = '';
  };

  const handleMockAddSj = () => {
    const sampleUrls = [
      'https://images.unsplash.com/photo-1586528116311-ad8dd3c8310d?auto=format&fit=crop&w=600&q=80',
      'https://images.unsplash.com/photo-1553413077-190dd305871c?auto=format&fit=crop&w=600&q=80',
      'https://images.unsplash.com/photo-1450133064473-71024230f91b?auto=format&fit=crop&w=600&q=80',
    ];
    const picked = sampleUrls[sjPhotos.length % sampleUrls.length];
    setSjPhotos((prev) => [...prev, picked]);
  };

  const handleRemoveSjPhoto = (index: number) => {
    setSjPhotos((prev) => prev.filter((_, i) => i !== index));
  };

  // Helper Multi-Upload Bukti Penerimaan Material
  const handleFileSelectReceipt = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    await uploadMultipleImages(files, 'receipt', (urls) => setReceiptPhotos((prev) => [...prev, ...urls]));
    e.target.value = '';
  };

  const handleMockAddReceipt = () => {
    const sampleUrls = [
      'https://images.unsplash.com/photo-1578575437130-527eed3abbec?auto=format&fit=crop&w=600&q=80',
      'https://images.unsplash.com/photo-1504917599217-d4dc5ebe6122?auto=format&fit=crop&w=600&q=80',
      'https://images.unsplash.com/photo-1581092160607-ee22621dd758?auto=format&fit=crop&w=600&q=80',
    ];
    const picked = sampleUrls[receiptPhotos.length % sampleUrls.length];
    setReceiptPhotos((prev) => [...prev, picked]);
  };

  const handleRemoveReceiptPhoto = (index: number) => {
    setReceiptPhotos((prev) => prev.filter((_, i) => i !== index));
  };

  const handleSubmitSuratJalan = (e: React.FormEvent) => {
    e.preventDefault();
    if (!uploadSjWo) return;
    if (!noSjInput.trim()) {
      alert('Mohon isi nomor surat jalan gudang');
      return;
    }
    const finalSjPhotos = sjPhotos.filter((u) => Boolean(u) && !u.includes('photo-1586528116311-ad8dd3c8310d'));

    // Hitung total akumulasi yang diambil per material = (sudah diambil sebelumnya) + (diambil tahap ini)
    const finalTakenItems = (uploadSjWo.materials || []).map((m) => {
      const isTiang = (m.kategori || '').toUpperCase().includes('TIANG') ||
        m.material.toLowerCase().includes('pole;concrete') ||
        m.material.toLowerCase().startsWith('tiang beton') ||
        (m.material.toLowerCase().includes('tiang') && !m.material.toLowerCase().includes('serandang')) ||
        (m.kode && m.kode.toLowerCase().includes('tng'));

      const resSap = m.qtyReservedSap !== undefined ? m.qtyReservedSap : (isTiang ? 0 : (m.qtyReserved || 0));
      const resNonSap = m.qtyReservedNonSap !== undefined ? m.qtyReservedNonSap : (isTiang ? (m.qtyReserved || 0) : 0);

      const prevTakenSap = getPrevTaken(m, 'SAP');
      const prevTakenNonSap = getPrevTaken(m, 'NON_SAP');

      let newTakenSap = prevTakenSap;
      let newTakenNonSap = prevTakenNonSap;
      let actualBatch = 0;

      if (!m.isHold) {
        const thisBatch = batchTaken[m.material] !== undefined ? batchTaken[m.material] : 0;
        if (selectedChannel === 'SAP' && resSap > 0) {
          actualBatch = thisBatch;
          newTakenSap = prevTakenSap + thisBatch;
        } else if (selectedChannel === 'NON_SAP' && resNonSap > 0) {
          actualBatch = thisBatch;
          newTakenNonSap = prevTakenNonSap + thisBatch;
        }
      }

      const totalTaken = newTakenSap + newTakenNonSap;

      return {
        material: m.material,
        qtyTaken: totalTaken,
        qtyTakenSap: newTakenSap,
        qtyTakenNonSap: newTakenNonSap,
        qtyTakenBatch: actualBatch,
        channel: selectedChannel,
      };
    });

    if (!canActAsVendor) {
      showToast('⚠️ Hanya Rekanan Vendor / Super Admin yang berwenang mengonfirmasi pengambilan material.');
      return;
    }
    vendorConfirmMaterialTaken(
      uploadSjWo.id,
      noSjInput.trim(),
      tglSjInput || new Date().toISOString().split('T')[0],
      finalSjPhotos,
      finalTakenItems,
      vendorReceiptNote.trim(),
      noReservasiInput.trim(),
      noGiInput.trim(),
      receiptPhotos
    );
    showToast(`✓ Surat Jalan ${noSjInput.trim()} & Pengambilan Material berhasil disimpan!`);
    alert(`✓ Surat Jalan (TUG-9) No. ${noSjInput.trim()} untuk WO ${uploadSjWo.noWorkOrder || uploadSjWo.id} berhasil dikirim ke Pengawas untuk diverifikasi.`);
    setUploadSjWo(null);
  };

  // Handlers Modal 3: Realisasi & Retur (TUG-10) — Opsi 1 Full Auto-Lock dari Progres Jasa
  const handleOpenRealization = (wo: WorkOrderRecord) => {
    const mats = wo.materials || [];
    const takenMats = mats.filter((m) => (m.qtyTaken || 0) > 0);
    if (takenMats.length === 0) {
      showToast('⚠️ Belum ada material yang diambil (TUG-9) dari gudang untuk WO ini.');
      return;
    }

    const isLockedHistorical =
      wo.returStatus === 'RETUR_DISETUJUI' ||
      (Boolean(wo.pengawasRealizationVerified) && wo.returStatus !== 'RETUR_DITOLAK');

    if (!isLockedHistorical) {
      const jasaGate = getTug10JasaGateStatus(wo);
      if (!jasaGate.ready) {
        showToast(`🔒 ${jasaGate.reason || 'Progres Jasa wajib disahkan & Closeout oleh Pengawas terlebih dahulu.'}`);
        return;
      }
    }

    setRealizationWo(wo);
    setVendorRealizationNote(wo.vendorRealizationNotes || '');
    setSlipReturNumberInput(wo.slipReturNumber || generateTug10Number());
    setSlipReturDateInput(
      wo.slipReturDate && wo.slipReturDate.includes('-')
        ? wo.slipReturDate.split('T')[0]
        : new Date().toISOString().split('T')[0]
    );
    setSlipReturPhotosInput(wo.slipReturPhotos || []);

    const autoRows = computeAutoMaterialRealizationFromJasa(wo);
    if (isLockedHistorical) {
      const lockedRows = autoRows.map((row) => {
        const stored = takenMats.find((m) => m.material === row.material);
        if (!stored || stored.qtyInstalled === undefined) return row;
        const inst = stored.qtyInstalled;
        const ret = stored.qtyReturned !== undefined ? stored.qtyReturned : Math.max(0, row.qtyTaken - inst);
        return {
          ...row,
          qtyInstalled: inst,
          qtyReturned: ret,
          notes: stored.vendorNotes || row.notes,
        };
      });
      setRealizationItems(lockedRows);
    } else {
      setRealizationItems(autoRows);
    }
  };

  const handleFileSelectTug10 = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    await uploadMultipleImages(files, 'tug10', (urls) => setSlipReturPhotosInput((prev) => [...prev, ...urls]));
    e.target.value = '';
  };

  const handleMockAddTug10Photo = () => {
    const sampleUrls = [
      'https://images.unsplash.com/photo-1586528116311-ad8dd3c8310d?auto=format&fit=crop&w=600&q=80',
      'https://images.unsplash.com/photo-1553413077-190dd305871c?auto=format&fit=crop&w=600&q=80',
      'https://images.unsplash.com/photo-1504917599217-d4dc5ebe6122?auto=format&fit=crop&w=600&q=80',
    ];
    const picked = sampleUrls[slipReturPhotosInput.length % sampleUrls.length];
    setSlipReturPhotosInput((prev) => [...prev, picked]);
  };

  const handleRemoveTug10Photo = (index: number) => {
    setSlipReturPhotosInput((prev) => prev.filter((_, i) => i !== index));
  };

  const handleSubmitRealization = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canActAsVendor) {
      showToast('⚠️ Hanya Rekanan Vendor / Super Admin yang berwenang mengirim realisasi terpasang & retur.');
      return;
    }
    if (!realizationWo) return;
    const hasRetur = realizationItems.some((it) => (it.qtyReturned || 0) > 0);
    if (hasRetur && !slipReturNumberInput.trim()) {
      alert('Mohon isi Nomor Slip Retur (TUG-10) untuk material sisa yang dikembalikan ke gudang.');
      return;
    }

    const ok = vendorSubmitRealization(
      realizationWo.id,
      realizationItems.map((it) => ({
        material: it.material,
        qtyInstalled: it.qtyInstalled,
        qtyReturned: it.qtyReturned,
        notes: it.notes,
      })),
      vendorRealizationNote.trim(),
      hasRetur ? slipReturNumberInput.trim() : undefined,
      hasRetur ? (slipReturDateInput || new Date().toISOString().split('T')[0]) : undefined,
      hasRetur ? slipReturPhotosInput : []
    );
    if (!ok) return;
    alert(`✓ Realisasi Material & Retur (TUG-10) untuk WO ${realizationWo.noWorkOrder || realizationWo.id} berhasil dikirim ke Pengawas untuk diverifikasi.`);
    setRealizationWo(null);
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="bg-white p-5 rounded-xl border border-slate-200/90 shadow-2xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-blue-50 border border-blue-200 flex items-center justify-center shrink-0">
            <Boxes className="w-5 h-5 text-blue-600" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900">Menu Vendor Pelaksana</h2>
            <p className="text-xs text-slate-500">
              Daftar Work Order ter-assign, konfirmasi material diterima & upload Surat Jalan, serta konfirmasi realisasi terpasang / retur material.
            </p>
          </div>
        </div>
      </div>

      {/* Tab Navigation */}
      <div className="flex items-center gap-1.5 border-b border-slate-200 overflow-x-auto pb-0.5">
        <button
          type="button"
          onClick={() => setActiveTab('ALL')}
          className={`pb-3 px-3 text-xs font-bold border-b-2 transition cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
            activeTab === 'ALL' ? 'border-blue-600 text-blue-600' : 'border-transparent text-slate-500 hover:text-slate-700'
          }`}
        >
          <span>Semua WO</span>
          <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-slate-100 text-slate-600 font-normal">{tabCounts.all}</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('SIAP_AMBIL')}
          className={`pb-3 px-3 text-xs font-bold border-b-2 transition cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
            activeTab === 'SIAP_AMBIL' ? 'border-emerald-600 text-emerald-700' : 'border-transparent text-slate-500 hover:text-slate-700'
          }`}
        >
          <Upload className="w-3.5 h-3.5" />
          <span>Siap Ambil Bertahap</span>
          {tabCounts.siapAmbil > 0 && (
            <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-emerald-100 text-emerald-800 font-bold border border-emerald-200">
              {tabCounts.siapAmbil}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('VERIFIKASI_SJ')}
          className={`pb-3 px-3 text-xs font-bold border-b-2 transition cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
            activeTab === 'VERIFIKASI_SJ' ? 'border-blue-600 text-blue-600' : 'border-transparent text-slate-500 hover:text-slate-700'
          }`}
        >
          <FileCheck2 className="w-3.5 h-3.5" />
          <span>Verifikasi SJ</span>
          <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-slate-100 text-slate-600 font-normal">{tabCounts.verifikasiSj}</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('PROGRES_JASA')}
          className={`pb-3 px-3 text-xs font-bold border-b-2 transition cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
            activeTab === 'PROGRES_JASA' ? 'border-indigo-600 text-indigo-700' : 'border-transparent text-slate-500 hover:text-slate-700'
          }`}
        >
          <TrendingUp className="w-3.5 h-3.5" />
          <span>Progres Jasa Lapangan</span>
          {tabCounts.progresJasa > 0 ? (
            <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-amber-100 text-amber-800 font-bold border border-amber-200 animate-pulse">
              {tabCounts.progresJasa} Menunggu Verif
            </span>
          ) : (
            <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-slate-100 text-slate-600 font-normal">
              Aktif
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('REALISASI')}
          className={`pb-3 px-3 text-xs font-bold border-b-2 transition cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
            activeTab === 'REALISASI' ? 'border-amber-600 text-amber-700' : 'border-transparent text-slate-500 hover:text-slate-700'
          }`}
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Realisasi & Retur</span>
          <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-slate-100 text-slate-600 font-normal">{tabCounts.realisasi}</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('SELESAI')}
          className={`pb-3 px-3 text-xs font-bold border-b-2 transition cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
            activeTab === 'SELESAI' ? 'border-indigo-600 text-indigo-700' : 'border-transparent text-slate-500 hover:text-slate-700'
          }`}
        >
          <CheckCircle2 className="w-3.5 h-3.5" />
          <span>Selesai (Closeout)</span>
          <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-slate-100 text-slate-600 font-normal">{tabCounts.selesai}</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('RIWAYAT_PENGAMBILAN')}
          className={`pb-3 px-3 text-xs font-bold border-b-2 transition cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
            activeTab === 'RIWAYAT_PENGAMBILAN' ? 'border-purple-600 text-purple-700' : 'border-transparent text-slate-500 hover:text-slate-700'
          }`}
        >
          <Layers className="w-3.5 h-3.5" />
          <span>Riwayat Pengambilan Material</span>
          <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-purple-100 text-purple-800 font-bold border border-purple-200">
            {vendorPickupTransactions.length}
          </span>
        </button>
      </div>

      {/* Toolbar Filter & Pencarian */}
      <div className="bg-white p-3.5 rounded-xl border border-slate-200/90 shadow-2xs flex flex-col md:flex-row items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md w-full">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            placeholder="Cari nomor WO, SPK, vendor, atau nama pelanggan..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-9 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-slate-50/50 focus:outline-hidden focus:ring-1 focus:ring-blue-500"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
          {/* Filter Vendor */}
          <div className="flex items-center gap-1.5 text-xs text-slate-600">
            <Building2 className="w-3.5 h-3.5 text-blue-600" />
            <select
              value={filterVendor}
              onChange={(e) => setFilterVendor(e.target.value)}
              className="py-1.5 px-2.5 text-xs font-semibold rounded-lg border border-slate-200 bg-slate-50 text-slate-800 focus:outline-hidden focus:ring-1 focus:ring-blue-500"
            >
              <option value="ALL">Semua Vendor Pelaksana</option>
              {vendorOptions.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
          </div>

          {/* Filter Paket WO */}
          <select
            value={filterPackage}
            onChange={(e) => setFilterPackage(e.target.value as typeof filterPackage)}
            className="py-1.5 px-2.5 text-xs font-semibold rounded-lg border border-slate-200 bg-slate-50 text-slate-800 focus:outline-hidden focus:ring-1 focus:ring-blue-500"
          >
            <option value="ALL">Semua Jenis WO</option>
            <option value="WO Paket 1">WO Paket 1 (JTM & Gardu)</option>
            <option value="WO Paket 2">WO Paket 2 (JTR & APP)</option>
            <option value="WO Tiang">WO Tiang Beton</option>
          </select>
        </div>
      </div>

      {/* Konten Tab: Riwayat Pengambilan vs Tabel Utama WO Rekanan */}
      {activeTab === 'RIWAYAT_PENGAMBILAN' ? (
        <div className="bg-white rounded-xl border border-slate-200/90 shadow-2xs overflow-hidden">
          <div className="p-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/50">
            <div className="flex items-center gap-2">
              <Layers className="w-4 h-4 text-purple-600" />
              <h3 className="font-bold text-xs text-slate-800">
                Histori Transaksi Pengambilan Bertahap Material ({vendorPickupTransactions.length})
              </h3>
            </div>
            <span className="text-[11px] text-slate-500">
              Mencatat seluruh rincian batch pengambilan material rekanan
            </span>
          </div>

          {vendorPickupTransactions.length === 0 ? (
            <div className="p-12 text-center text-slate-400">
              <Boxes className="w-10 h-10 mx-auto mb-2 text-slate-300" />
              <p className="text-xs font-semibold text-slate-600">Belum Ada Riwayat Transaksi Pengambilan</p>
              <p className="text-[11px] text-slate-400 mt-0.5">
                Ketika vendor melakukan konfirmasi pengambilan material (baik sebagian maupun penuh), catatan transaksi akan otomatis tercatat di sini.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {paginatedTransactions.map((trx) => (
                <div key={trx.id} className="p-5 hover:bg-slate-50/60 transition">
                  <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                    <div className="space-y-2 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-bold text-xs bg-purple-100 text-purple-900 px-2.5 py-0.5 rounded border border-purple-200">
                          {trx.id}
                        </span>
                        <span className="font-mono font-bold text-xs text-blue-700 bg-blue-50 px-2 py-0.5 rounded border border-blue-200">
                          {trx.noWorkOrder || trx.woId}
                        </span>
                        <span className="text-xs font-bold text-slate-900">{trx.customerName}</span>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] text-slate-600 pt-1">
                        <div>
                          <span className="text-slate-400 block text-[9.5px] uppercase font-bold">Waktu Pengambilan</span>
                          <span className="font-semibold text-slate-800">{trx.date}</span>
                        </div>
                        <div>
                          <span className="text-slate-400 block text-[9.5px] uppercase font-bold">Vendor Rekanan</span>
                          <span className="font-semibold text-slate-800">{trx.vendorName}</span>
                        </div>
                        <div>
                          <span className="text-slate-400 block text-[9.5px] uppercase font-bold">Pengawas Lapangan</span>
                          <span className="font-semibold text-slate-800">{trx.supervisorName}</span>
                        </div>
                        <div>
                          <span className="text-slate-400 block text-[9.5px] uppercase font-bold">No. Surat Jalan Gudang</span>
                          <span className="font-mono font-bold text-emerald-800 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200 inline-block">
                            {trx.suratJalanNumber}
                          </span>
                        </div>
                      </div>

                      {/* Tabel Rincian Material yang Diambil */}
                      <div className="mt-3 overflow-x-auto rounded-lg border border-slate-200">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-slate-100 text-[10px] font-bold text-slate-600 uppercase border-b border-slate-200">
                            <tr>
                              <th className="py-2 px-3">No Material</th>
                              <th className="py-2 px-3">Nama Material</th>
                              <th className="py-2 px-3 text-center">Jenis</th>
                              <th className="py-2 px-3 text-center">Satuan</th>
                              <th className="py-2 px-3 text-right">Qty Reservasi</th>
                              <th className="py-2 px-3 text-right bg-blue-50/80 text-blue-900 font-bold">Diambil Transaksi Ini</th>
                              <th className="py-2 px-3 text-right">Total Akumulasi</th>
                              <th className="py-2 px-3 text-right text-amber-800 font-bold">Sisa Belum Diambil</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {trx.items.map((it, idx) => (
                              <tr key={idx} className="hover:bg-slate-50">
                                <td className="py-2 px-3 font-mono text-[11px] text-slate-700">{it.kode || '-'}</td>
                                <td className="py-2 px-3 font-medium text-slate-800">{it.material}</td>
                                <td className="py-2 px-3 text-center">
                                  <span className={`px-1.5 py-0.2 rounded text-[9px] font-bold ${it.categoryType === 'NON_STOK' ? 'bg-amber-100 text-amber-800' : 'bg-blue-100 text-blue-800'}`}>
                                    {it.categoryType === 'NON_STOK' ? 'Non-Stok' : 'Stok Gudang'}
                                  </span>
                                </td>
                                <td className="py-2 px-3 text-center text-slate-500 text-[11px]">{it.unit}</td>
                                <td className="py-2 px-3 text-right font-mono text-slate-600">{it.qtyReserved}</td>
                                <td className="py-2 px-3 text-right font-mono font-bold text-blue-700 bg-blue-50/50">
                                  +{it.qtyTakenCurrent} {it.unit}
                                </td>
                                <td className="py-2 px-3 text-right font-mono font-bold text-slate-800">{it.totalTakenAccumulated}</td>
                                <td className="py-2 px-3 text-right font-mono font-bold text-amber-700">
                                  {it.sisaRemaining} {it.unit}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
          <Pagination
            currentPage={safeRiwayatPage}
            totalItems={vendorPickupTransactions.length}
            itemsPerPage={riwayatPageSize}
            onPageChange={setRiwayatPage}
            onItemsPerPageChange={setRiwayatPageSize}
            pageSizeOptions={[5, 10, 25, 50]}
          />
        </div>
      ) : (
      /* Tabel Utama WO Rekanan */
      <div className="bg-white rounded-xl border border-slate-200/90 shadow-2xs overflow-hidden">
        {/* MOBILE CARD VIEW (< md) */}
        <div className="md:hidden divide-y divide-slate-200">
          {filteredWos.length === 0 ? (
            <div className="py-10 px-4 text-center text-xs text-slate-400">
              <Package className="w-8 h-8 mx-auto mb-2 opacity-40 text-blue-500" />
              Tidak ada Work Order yang sesuai dengan filter.
            </div>
          ) : (
            paginatedWos.map((wo) => {
              const mats = wo.materials || [];
              const hasSj = Boolean(wo.suratJalanNumber);
              const isReceiptConfirmed = Boolean(wo.vendorReceiptConfirmed);
              const isRealizationSubmitted = Boolean(wo.vendorRealizationSubmitted);
              const isReserved = Boolean(
                wo.reservationNumber ||
                wo.reservationStatus === 'Siap Ambil' ||
                wo.reservationStatus === 'Siap Ambil Sebagian' ||
                wo.reservationStatus === 'Reservasi Sebagian' ||
                wo.reservationStatus === 'Selesai' ||
                wo.reservationStatus === 'Suplai Pabrikan' ||
                hasSj ||
                mats.some((m) => m.isTaken)
              );
              const isHold = wo.reservationStatus === 'Hold' || Boolean(wo.isHold);
              const takenItems = mats.filter((m) => (m.qtyTaken || 0) > 0);
              const itemsWithRemaining = mats.filter((m) => {
                if (m.isHold) return false;
                const resQty = m.qtyReserved !== undefined ? m.qtyReserved : 0;
                return resQty > 0 && (m.qtyTaken || 0) < resQty;
              });
              const hasUnheldPending = itemsWithRemaining.length > 0;
              const hasTakenAny = takenItems.length > 0;
              const isAllCompleted =
                mats.length > 0 &&
                mats.every((m) => {
                  if (m.isHold) return false;
                  const fullReq = m.qtyAllocated || m.qtyReksis || 1;
                  return (m.qtyTaken || 0) >= fullReq;
                });
              const currentProg =
                wo.progressJasa !== undefined
                  ? wo.progressJasa
                  : calculateJasaProgress(wo.jasaItems || []);

              return (
                <div key={wo.id} className="p-3.5 space-y-2.5 bg-white">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-mono text-xs font-bold text-blue-700">
                        {wo.noWorkOrder || wo.id}
                      </div>
                      <div className="font-bold text-slate-900 text-sm leading-snug mt-0.5">
                        {wo.customerName}
                      </div>
                    </div>
                    <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold whitespace-nowrap border shrink-0 ${
                      isHold
                        ? 'bg-rose-50 text-rose-700 border-rose-300'
                        : isAllCompleted
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                        : isReserved
                        ? 'bg-blue-50 text-blue-800 border-blue-300'
                        : 'bg-slate-100 text-slate-600 border-slate-200'
                    }`}>
                      {isHold
                        ? '⛔ Hold'
                        : isAllCompleted
                        ? '✓ Lengkap Diambil'
                        : hasTakenAny && hasUnheldPending
                        ? '🔔 Siap Ambil Sisa'
                        : isReserved
                        ? 'Siap Ambil'
                        : 'Belum Reservasi'}
                    </span>
                  </div>

                  {/* Ringkasan Status Lapangan */}
                  <div className="grid grid-cols-3 gap-1.5 bg-slate-50 p-2 rounded-lg border border-slate-200/80 text-[10.5px]">
                    <div>
                      <span className="text-slate-400 block">Material</span>
                      <b className="text-slate-800">{takenItems.length}/{mats.length} Item</b>
                    </div>
                    <div>
                      <span className="text-slate-400 block">Progres Jasa</span>
                      <b className="text-indigo-700">{currentProg}%</b>
                    </div>
                    <div>
                      <span className="text-slate-400 block">Verif SJ</span>
                      <b className={
                        wo.sjVerificationStatus === 'SESUAI'
                          ? 'text-emerald-700'
                          : wo.sjVerificationStatus === 'ADA_SELISIH'
                          ? 'text-rose-700'
                          : 'text-amber-700'
                      }>
                        {wo.sjVerificationStatus === 'SESUAI'
                          ? '✓ Sesuai'
                          : wo.sjVerificationStatus === 'ADA_SELISIH'
                          ? '! Selisih'
                          : hasTakenAny
                          ? 'Menunggu'
                          : '—'}
                      </b>
                    </div>
                  </div>

                  {/* Tombol Aksi Mobile Ramah Jempol */}
                  <div className="flex flex-col gap-1.5 pt-0.5">
                    {!isHold && isReserved ? (
                      (!isReceiptConfirmed || hasUnheldPending) ? (
                        <button
                          type="button"
                          onClick={() => handleOpenUploadSj(wo)}
                          className="w-full py-2.5 px-3 rounded-xl font-bold text-xs bg-emerald-600 hover:bg-emerald-700 text-white transition flex items-center justify-center gap-1.5 cursor-pointer shadow-xs"
                        >
                          <Upload className="w-4 h-4 shrink-0" />
                          <span>{hasTakenAny ? 'Ambil Sisa Material (TUG-9)' : 'Input TUG-9 (Ambil & SJ)'}</span>
                        </button>
                      ) : wo.sjVerificationStatus === 'SESUAI' ? (
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedSjIndex(0);
                            setViewSjMode('REKAP');
                            setViewSjPhotoWo(wo);
                          }}
                          className="w-full py-2 px-3 rounded-xl font-bold text-xs bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 transition flex items-center justify-center gap-1.5 cursor-pointer shadow-2xs"
                        >
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                          <span>TUG-9 Selesai • Rekap SJ ✓</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleOpenUploadSj(wo)}
                          className="w-full py-2 px-3 rounded-xl font-bold text-xs bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 transition flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <FileCheck2 className="w-4 h-4 text-blue-600 shrink-0" />
                          <span>Lihat / Edit TUG-9</span>
                        </button>
                      )
                    ) : null}

                    <div className="grid grid-cols-2 gap-1.5">
                      {wo.progressJasaLocked ? (
                        <div className="py-2 px-2.5 rounded-xl font-bold text-[11px] bg-emerald-50 text-emerald-800 border border-emerald-300 flex items-center justify-center gap-1">
                          <Lock className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                          <span>Closeout</span>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleOpenProgressModal(wo)}
                          className="py-2 px-2.5 rounded-xl font-bold text-[11px] bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 flex items-center justify-center gap-1 cursor-pointer"
                        >
                          <span>Progres Jasa ({currentProg}%)</span>
                        </button>
                      )}

                      {hasTakenAny && wo.sjVerificationStatus === 'SESUAI' ? (
                        (() => {
                          const gate = getTug10JasaGateStatus(wo);
                          const canOpen =
                            gate.ready ||
                            wo.returStatus === 'RETUR_DISETUJUI' ||
                            Boolean(wo.pengawasRealizationVerified);
                          return (
                            <button
                              type="button"
                              onClick={() => handleOpenRealization(wo)}
                              className={`py-2 px-2.5 rounded-xl font-bold text-[11px] flex items-center justify-center gap-1 cursor-pointer shadow-2xs ${
                                canOpen
                                  ? 'bg-teal-600 hover:bg-teal-700 text-white'
                                  : 'bg-slate-100 hover:bg-slate-200 text-slate-600 border border-slate-300'
                              }`}
                            >
                              {canOpen ? <RotateCcw className="w-3.5 h-3.5 shrink-0" /> : <Lock className="w-3.5 h-3.5 text-amber-600 shrink-0" />}
                              <span>{canOpen ? (isRealizationSubmitted ? 'Lihat TUG-10' : 'Input TUG-10') : gate.badgeLabel}</span>
                            </button>
                          );
                        })()
                      ) : (
                        <button
                          type="button"
                          onClick={() => setSelectedWoForDetail(wo)}
                          className="py-2 px-2.5 rounded-xl font-bold text-[11px] bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 flex items-center justify-center gap-1 cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5 shrink-0" />
                          <span>Rincian WO</span>
                        </button>
                      )}
                    </div>

                    {currentRole === 'Super Admin' && (
                      <div className="flex items-center justify-end gap-1.5">
                        <SuperAdminDeleteWoButton wo={wo} size="sm" />
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* DESKTOP TABLE VIEW (md+) */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="bg-[#f8fafc] border-b border-slate-200 text-slate-600 uppercase font-semibold text-[10.5px] tracking-wider whitespace-nowrap">
              <tr className="divide-x divide-slate-200">
                <th className="py-3 px-3.5 min-w-[140px]">NO. WORK ORDER</th>
                <th className="py-3 px-3.5 min-w-[170px]">NOMOR SPK</th>
                <th className="py-3 px-3.5 min-w-[170px]">PELANGGAN</th>
                <th className="py-3 px-3.5 min-w-[160px]">IDPEL & MATERIAL</th>
                <th className="py-3 px-3.5 min-w-[170px]">VENDOR PELAKSANA</th>
                <th className="py-3 px-3.5 min-w-[170px]">PENGAWAS LAPANGAN</th>
                <th className="py-3 px-3 text-center min-w-[130px]">STATUS RESERVASI</th>
                <th className="py-3 px-3 text-center min-w-[145px] bg-blue-50/50 text-blue-900">TUG-9 (SJ SAP)</th>
                <th className="py-3 px-3 text-center min-w-[145px] bg-indigo-50/50 text-indigo-900">TUG-9 (SJ NON-SAP)</th>
                <th className="py-3 px-3 text-center min-w-[140px]">PROGRES JASA</th>
                <th className="py-3 px-3 text-center min-w-[155px] bg-emerald-50/40 text-emerald-950">TUG-10 (RETUR GUDANG)</th>
                <th className="py-3 px-3.5 text-center min-w-[190px] w-64">AKSI VENDOR</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredWos.length === 0 ? (
                <tr>
                  <td colSpan={12} className="py-12 text-center text-slate-400">
                    <Package className="w-8 h-8 mx-auto mb-2 opacity-40 text-blue-500" />
                    Tidak ada Work Order yang sesuai dengan filter.
                  </td>
                </tr>
              ) : (
                paginatedWos.map((wo) => {
                  const mats = wo.materials || [];
                  const hasSj = Boolean(wo.suratJalanNumber);
                  const isReceiptConfirmed = Boolean(wo.vendorReceiptConfirmed);
                  const isRealizationSubmitted = Boolean(wo.vendorRealizationSubmitted);

                  // Definisi isReserved yang lengkap & konsisten:
                  const isReserved = Boolean(
                    wo.reservationNumber ||
                    wo.reservationStatus === 'Siap Ambil' ||
                    wo.reservationStatus === 'Siap Ambil Sebagian' ||
                    wo.reservationStatus === 'Reservasi Sebagian' ||
                    wo.reservationStatus === 'Selesai' ||
                    wo.reservationStatus === 'Suplai Pabrikan' ||
                    hasSj ||
                    mats.some((m) => m.isTaken)
                  );

                  // Status WO di-hold oleh Pengawas (menahan pengambilan material berikutnya)
                  const isHold = wo.reservationStatus === 'Hold' || Boolean(wo.isHold);

                  // Rincian status item material:
                  const heldItems = mats.filter((m) => m.isHold);
                  const takenItems = mats.filter((m) => (m.qtyTaken || 0) > 0);
                  const itemsWithRemaining = mats.filter((m) => {
                    if (m.isHold) return false;
                    const resQty = m.qtyReserved !== undefined ? m.qtyReserved : 0;
                    if (resQty <= 0) return false;
                    return (m.qtyTaken || 0) < resQty;
                  });
                  const hasHeld = heldItems.length > 0;
                  const hasUnheldPending = itemsWithRemaining.length > 0;
                  const hasTakenAny = takenItems.length > 0;
                  const isAllCompleted = mats.length > 0 && mats.every((m) => {
                    if (m.isHold) return false;
                    const fullReq = m.qtyAllocated || m.qtyReksis || 1;
                    return (m.qtyTaken || 0) >= fullReq;
                  });

                  return (
                    <tr key={wo.id} className="hover:bg-slate-50/70 transition-colors divide-x divide-slate-200">
                      {/* 1. No WO */}
                      <td className="py-3.5 px-3.5 font-mono">
                        <div className="font-bold text-blue-700 text-xs">{wo.noWorkOrder || wo.id}</div>
                        <div className="mt-1">
                          <span className={`text-[9.5px] px-1.5 py-0.5 rounded font-semibold inline-block ${
                            wo.category === 'WO Paket 1' ? 'bg-blue-100 text-blue-800' :
                            wo.category === 'WO Paket 2' ? 'bg-purple-100 text-purple-800' : 'bg-amber-100 text-amber-800'
                          }`}>
                            {wo.category === 'WO Paket 1' ? 'Paket 1' : wo.category === 'WO Paket 2' ? 'Paket 2' : 'Tiang'}
                          </span>
                        </div>
                      </td>

                      {/* 2. Nomor SPK */}
                      <td className="py-3.5 px-3.5 font-mono">
                        {wo.spkNumber ? (
                          <div className="text-[11px] text-slate-700 font-semibold leading-relaxed">
                            {wo.spkNumber}
                          </div>
                        ) : (
                          <span className="text-slate-400 text-[11px] italic">—</span>
                        )}
                      </td>

                      {/* 3. Pelanggan */}
                      <td className="py-3.5 px-3.5">
                        <div className="font-semibold text-slate-900 leading-snug text-[11.5px]">{wo.customerName}</div>
                      </td>

                      {/* 3b. IDPEL & Material */}
                      <td className="py-3.5 px-3.5">
                        <div className="text-[10.5px] text-slate-600 font-mono">
                          IDPEL: <span className="font-semibold text-slate-800">{wo.idpel || '-'}</span>
                        </div>
                        <div className="mt-1">
                          <span className="inline-flex items-center gap-1 text-[9.5px] font-bold px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-200">
                            📦 {mats.length} Jenis Material
                          </span>
                        </div>
                      </td>

                      {/* 4. Vendor Pelaksana */}
                      <td className="py-3.5 px-3.5">
                        <div className="flex items-center gap-1.5 font-medium text-slate-800 text-[11px]">
                          <Building2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span className="leading-snug">{wo.vendor || '-'}</span>
                        </div>
                      </td>

                      {/* 5. Pengawas Lapangan */}
                      <td className="py-3.5 px-3.5">
                        {(() => {
                          const s1 = parseSupervisor(wo.supervisor1 || wo.supervisor);
                          const s2raw = wo.supervisor2;
                          const s2 = parseSupervisor(s2raw);
                          return (
                            <div className="flex flex-col gap-1.5 py-0.5">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span className="text-[8.5px] font-black px-1.5 py-0.5 rounded bg-blue-100 text-blue-800 border border-blue-200 shrink-0">P1</span>
                                <div className="min-w-0 flex items-baseline gap-1 truncate">
                                  <span className="font-bold text-slate-800 text-[11px] truncate">{s1.name}</span>
                                  {s1.role && <span className="text-[9.5px] text-slate-500 font-medium truncate shrink-0">({s1.role})</span>}
                                </div>
                              </div>
                              {s2raw && (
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

                      {/* Status Reservasi Material */}
                      <td className="py-3.5 px-3 text-center whitespace-nowrap align-top">
                        {isHold ? (
                          <div className="inline-flex flex-col items-center">
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-300 flex items-center gap-1 shadow-2xs">
                              <ShieldAlert className="w-3 h-3 text-rose-600" />
                              <span>Hold Gudang</span>
                            </span>
                            {wo.holdReason && (
                              <span className="text-[9.5px] text-rose-600 max-w-[130px] truncate mt-0.5" title={wo.holdReason}>
                                {wo.holdReason}
                              </span>
                            )}
                          </div>
                        ) : isReserved ? (
                          <div className="inline-flex flex-col items-center gap-1">
                            {isAllCompleted ? (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-300 flex items-center gap-1 shadow-2xs">
                                <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                                <span>Lengkap Diambil ({takenItems.length} Item)</span>
                              </span>
                            ) : hasTakenAny && hasUnheldPending ? (
                              /* Kasus: Sisa material sudah di-unhold oleh pengawas -> Siap ambil Tahap 2 */
                              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-600 text-white shadow-xs flex items-center gap-1 animate-pulse">
                                <Bell className="w-3 h-3 animate-bounce" />
                                <span>Siap Ambil Sisa</span>
                              </span>
                            ) : hasTakenAny && hasHeld ? (
                              /* Kasus: Tahap 1 sudah diambil, dan sisa material masih ditahan pengawas */
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 text-blue-800 border border-blue-300 flex items-center gap-1 shadow-2xs">
                                <CheckCircle2 className="w-3 h-3 text-blue-600" />
                                <span>Tahap 1 Diambil</span>
                              </span>
                            ) : hasHeld ? (
                              /* Belum ada yang diambil, dan sebagian material di-hold */
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-300 flex items-center gap-1 shadow-2xs">
                                <AlertTriangle className="w-3 h-3 text-amber-600" />
                                <span>Siap Ambil Sebagian</span>
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-300 flex items-center gap-1 shadow-2xs">
                                <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                                <span>Siap Ambil Gudang</span>
                              </span>
                            )}

                            {/* Sub-keterangan penjelas ringkas */}
                            {hasHeld && (
                              <span className="text-[9px] text-rose-600 font-bold max-w-[130px] truncate" title={`${heldItems.length} material ditahan pengawas`}>
                                ⛔ {heldItems.length} Item Ditahan
                              </span>
                            )}
                            {hasTakenAny && hasUnheldPending && (
                              <span className="text-[9px] text-emerald-700 font-semibold">
                                Sisa {itemsWithRemaining.length} Item
                              </span>
                            )}

                            {/* Nomor Reservasi Kompak */}
                            {(wo.reservationNumber || wo.reservationNumberNonStock) && (
                              <div className="flex flex-col gap-0.5 w-full max-w-[140px] mt-0.5">
                                {wo.reservationNumber && (
                                  <div
                                    className="flex items-center justify-between text-[9px] font-mono font-bold bg-blue-50/80 text-blue-900 border border-blue-200 px-1.5 py-0.5 rounded cursor-help"
                                    title={`No. Reservasi SAP (Gudang): ${wo.reservationNumber}`}
                                  >
                                    <span className="text-blue-600 font-sans font-bold text-[8.5px]">SAP</span>
                                    <span className="truncate ml-1">{wo.reservationNumber.replace(/^RES-SAP\//, '.../')}</span>
                                  </div>
                                )}
                                {wo.reservationNumberNonStock && (
                                  <div
                                    className="flex items-center justify-between text-[9px] font-mono font-bold bg-indigo-50/80 text-indigo-900 border border-indigo-200 px-1.5 py-0.5 rounded cursor-help"
                                    title={`No. Reservasi Non-SAP (Pabrikan): ${wo.reservationNumberNonStock}`}
                                  >
                                    <span className="text-indigo-600 font-sans font-bold text-[8.5px]">Non-SAP</span>
                                    <span className="truncate ml-1">{wo.reservationNumberNonStock.replace(/^RES-NONSAP\//, '.../')}</span>
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-slate-100 text-slate-600 border border-slate-200 flex items-center justify-center gap-1">
                            <Clock className="w-3 h-3 text-slate-400" />
                            <span>Menunggu Pengawas</span>
                          </span>
                        )}
                      </td>

                      {/* 1. SURAT JALAN SAP (Gudang PLN) */}
                      <td className="py-3.5 px-3 text-center whitespace-nowrap align-top bg-blue-50/20">
                        {(() => {
                          const allSj = wo.suratJalanList || (wo.suratJalanNumber ? [{
                            suratJalanNumber: wo.suratJalanNumber,
                            suratJalanDate: wo.suratJalanDate || '',
                            reservationNumber: wo.reservationNumber,
                            giNumber: wo.giNumber,
                            photos: wo.suratJalanPhotos || (wo.suratJalanPhoto ? [wo.suratJalanPhoto] : []),
                            status: wo.sjVerificationStatus || 'BELUM_DIPERIKSA',
                          }] : []);

                          // Cari SJ yang berasal dari jalur SAP
                          const sapSjList = allSj.filter((s) => getSjChannel(wo, s) === 'SAP');

                          const activeSapSj = sapSjList[0];
                          const hasSapSj = Boolean(activeSapSj && activeSapSj.suratJalanNumber);

                          if (hasSapSj && activeSapSj) {
                            return (
                              <div className="inline-flex flex-col items-center gap-1 max-w-[145px]">
                                <button
                                  type="button"
                                  onClick={() => {
                                    const targetIdx = allSj.findIndex((s) => s.suratJalanNumber === activeSapSj.suratJalanNumber);
                                    setSelectedSjIndex(targetIdx >= 0 ? targetIdx : 0);
                                    setViewSjMode('SINGLE');
                                    setViewSjPhotoWo(wo);
                                  }}
                                  className="w-full px-2 py-0.5 rounded text-[10.5px] font-mono font-bold bg-blue-50 text-blue-800 border border-blue-200 hover:bg-blue-100 flex items-center justify-between gap-1 cursor-pointer transition shadow-2xs"
                                  title="Klik untuk melihat dokumen Surat Jalan SAP & Bukti Penerimaan"
                                >
                                  <div className="flex items-center gap-1 truncate">
                                    <FileCheck2 className="w-3 h-3 text-blue-600 shrink-0" />
                                    <span className="truncate">{activeSapSj.suratJalanNumber}</span>
                                  </div>
                                  {sapSjList.length > 1 && (
                                    <span className="text-[9px] px-1 py-0.2 rounded bg-blue-200 text-blue-800 font-bold shrink-0 font-sans">
                                      {sapSjList.length}x
                                    </span>
                                  )}
                                </button>

                                <div className="flex items-center gap-1 justify-center flex-wrap">
                                  {activeSapSj.giNumber && (
                                    <span className="text-[9px] font-mono font-bold text-slate-600 bg-slate-100 border border-slate-200 px-1 py-0.2 rounded" title={`No. Goods Issue (GI): ${activeSapSj.giNumber}`}>
                                      GI:{activeSapSj.giNumber}
                                    </span>
                                  )}
                                  {(() => {
                                    const sapSesuai = sapSjList.every((s) => s.status === 'SESUAI') || (sapSjList.length === 1 && !sapSjList[0].status && wo.sjVerificationStatus === 'SESUAI');
                                    const sapSelisih = sapSjList.some((s) => s.status === 'ADA_SELISIH');
                                    return (
                                      <span className={`text-[9px] px-1.5 py-0.2 rounded font-semibold ${
                                        sapSesuai ? 'bg-emerald-100 text-emerald-800' :
                                        sapSelisih ? 'bg-amber-100 text-amber-800' :
                                        'bg-slate-100 text-slate-600'
                                      }`}>
                                        {sapSesuai ? '✓ Disahkan' :
                                         sapSelisih ? '⚠️ Selisih' : '⏳ Verif'}
                                      </span>
                                    );
                                  })()}
                                </div>
                              </div>
                            );
                          }

                          return <span className="text-slate-400 text-[10.5px] italic">Belum Upload SJ</span>;
                        })()}
                      </td>

                      {/* 2. SURAT JALAN NON-SAP (Pabrikan / Tiang) */}
                      <td className="py-3.5 px-3 text-center whitespace-nowrap align-top bg-indigo-50/20">
                        {(() => {
                          const allSj = wo.suratJalanList || (wo.suratJalanNumber ? [{
                            suratJalanNumber: wo.suratJalanNumber,
                            suratJalanDate: wo.suratJalanDate || '',
                            reservationNumber: wo.reservationNumber,
                            giNumber: wo.giNumber,
                            photos: wo.suratJalanPhotos || (wo.suratJalanPhoto ? [wo.suratJalanPhoto] : []),
                            status: wo.sjVerificationStatus || 'BELUM_DIPERIKSA',
                          }] : []);

                          // Cari SJ yang berasal dari jalur Non-SAP
                          const nonSapSjList = allSj.filter((s) => getSjChannel(wo, s) === 'NON_SAP');

                          const activeNonSapSj = nonSapSjList[0];
                          const hasNonSapSj = Boolean(activeNonSapSj && activeNonSapSj.suratJalanNumber);

                          if (hasNonSapSj && activeNonSapSj) {
                            return (
                              <div className="inline-flex flex-col items-center gap-1 max-w-[145px]">
                                <button
                                  type="button"
                                  onClick={() => {
                                    const targetIdx = allSj.findIndex((s) => s.suratJalanNumber === activeNonSapSj.suratJalanNumber);
                                    setSelectedSjIndex(targetIdx >= 0 ? targetIdx : 0);
                                    setViewSjMode('SINGLE');
                                    setViewSjPhotoWo(wo);
                                  }}
                                  className="w-full px-2 py-0.5 rounded text-[10.5px] font-mono font-bold bg-indigo-50 text-indigo-800 border border-indigo-200 hover:bg-indigo-100 flex items-center justify-between gap-1 cursor-pointer transition shadow-2xs"
                                  title="Klik untuk melihat dokumen Surat Jalan Non-SAP & Bukti Penerimaan"
                                >
                                  <div className="flex items-center gap-1 truncate">
                                    <FileCheck2 className="w-3 h-3 text-indigo-600 shrink-0" />
                                    <span className="truncate">{activeNonSapSj.suratJalanNumber}</span>
                                  </div>
                                  {nonSapSjList.length > 1 && (
                                    <span className="text-[9px] px-1 py-0.2 rounded bg-indigo-200 text-indigo-800 font-bold shrink-0 font-sans">
                                      {nonSapSjList.length}x
                                    </span>
                                  )}
                                </button>

                                <div className="flex items-center gap-1 justify-center flex-wrap">
                                  {activeNonSapSj.giNumber && (
                                    <span className="text-[9px] font-mono font-bold text-slate-600 bg-slate-100 border border-slate-200 px-1 py-0.2 rounded" title={`No. Goods Issue (GI): ${activeNonSapSj.giNumber}`}>
                                      GI:{activeNonSapSj.giNumber}
                                    </span>
                                  )}
                                  {(() => {
                                    const nonSapSesuai = nonSapSjList.every((s) => s.status === 'SESUAI') || (nonSapSjList.length === 1 && !nonSapSjList[0].status && wo.sjVerificationStatus === 'SESUAI');
                                    const nonSapSelisih = nonSapSjList.some((s) => s.status === 'ADA_SELISIH');
                                    return (
                                      <span className={`text-[9px] px-1.5 py-0.2 rounded font-semibold ${
                                        nonSapSesuai ? 'bg-emerald-100 text-emerald-800' :
                                        nonSapSelisih ? 'bg-amber-100 text-amber-800' :
                                        'bg-slate-100 text-slate-600'
                                      }`}>
                                        {nonSapSesuai ? '✓ Disahkan' :
                                         nonSapSelisih ? '⚠️ Selisih' : '⏳ Verif'}
                                      </span>
                                    );
                                  })()}
                                </div>
                              </div>
                            );
                          }

                          return <span className="text-slate-400 text-[10.5px] italic">Belum Upload SJ</span>;
                        })()}
                      </td>

                      {/* Progres Jasa Konstruksi Lapangan */}
                      <td className="py-3.5 px-3 text-center whitespace-nowrap">
                        {(() => {
                          const currentProg = wo.progressJasa !== undefined ? wo.progressJasa : calculateJasaProgress(wo.jasaItems || []);
                          const pendingProg = Array.isArray(wo.pendingJasaItems) && wo.pendingJasaItems.length > 0 ? calculateJasaProgress(wo.pendingJasaItems) : null;
                          const isPending = wo.progressStatus === 'MENUNGGU_VERIFIKASI_PROGRESS';
                          const isApproved = wo.progressStatus === 'DISETUJUI';
                          const isRejected = wo.progressStatus === 'DITOLAK';

                          return (
                            <button
                              type="button"
                              onClick={() => setRekapWo(wo)}
                              className="group inline-flex flex-col items-center gap-1 p-1 rounded-xl hover:bg-blue-50/70 border border-transparent hover:border-blue-200 transition cursor-pointer"
                              title="Klik untuk melihat rekap detail bagian-bagian kelompok jasa (Read-only)"
                            >
                              <div className="flex items-center gap-1.5">
                                <span className={`text-[12px] font-black font-mono group-hover:underline ${currentProg === 100 ? 'text-emerald-700' : currentProg > 0 ? 'text-blue-700' : 'text-slate-500'}`}>
                                  {currentProg}%
                                </span>
                                <div className="w-14 bg-slate-200 rounded-full h-1.5 overflow-hidden">
                                  <div
                                    className={`h-full rounded-full transition-all duration-300 ${currentProg === 100 ? 'bg-emerald-500' : currentProg >= 50 ? 'bg-blue-500' : currentProg > 0 ? 'bg-amber-400' : 'bg-slate-300'}`}
                                    style={{ width: `${currentProg}%` }}
                                  />
                                </div>
                              </div>

                              {isPending ? (
                                <span className="px-2 py-0.5 rounded-full text-[9px] font-bold bg-amber-50 text-amber-800 border border-amber-300 flex items-center gap-1 animate-pulse" title="Vendor telah mengajukan progres. Menunggu persetujuan pengawas.">
                                  <Clock className="w-3 h-3 text-amber-600" />
                                  <span>Verif Pengawas ({pendingProg}%)</span>
                                </span>
                              ) : isRejected ? (
                                <span className="px-2 py-0.5 rounded-full text-[9px] font-bold bg-rose-50 text-rose-800 border border-rose-300 flex items-center gap-1" title={wo.progressRejectedReason || 'Ditolak oleh pengawas'}>
                                  <AlertTriangle className="w-3 h-3 text-rose-600" />
                                  <span>Ditolak Pengawas</span>
                                </span>
                              ) : isApproved ? (
                                <span className="px-2 py-0.5 rounded-full text-[9px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-300 flex items-center gap-1">
                                  <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                                  <span>Terverifikasi ✓</span>
                                </span>
                              ) : (
                                <span className="text-[9px] text-slate-400 group-hover:text-blue-600">Lihat Rekap 🔍</span>
                              )}
                            </button>
                          );
                        })()}
                      </td>

                      {/* Status Retur Sisa Gudang (TUG-10) */}
                      <td className="py-3.5 px-3 text-center whitespace-nowrap align-top bg-emerald-50/15">
                        {(() => {
                          const returnedList = (wo.materials || []).filter((m) => (m.qtyReturned || 0) > 0);
                          if (isRealizationSubmitted) {
                            if (returnedList.length > 0) {
                              const st = wo.returStatus;
                              return (
                                <div className="inline-flex flex-col items-center gap-1 max-w-[155px]">
                                  <button
                                    type="button"
                                    onClick={() => handleOpenRealization(wo)}
                                    className="w-full px-2 py-0.5 rounded text-[10.5px] font-mono font-bold bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 flex items-center justify-center gap-1 cursor-pointer transition shadow-2xs"
                                    title="Klik untuk lihat detail Slip Retur TUG-10"
                                  >
                                    <RotateCcw className="w-3 h-3 text-amber-600 shrink-0" />
                                    <span className="truncate">{wo.slipReturNumber || `TUG-10 (${returnedList.length} Item)`}</span>
                                  </button>
                                  <span className={`text-[9px] px-1.5 py-0.2 rounded font-semibold ${
                                    st === 'RETUR_DISETUJUI'
                                      ? 'bg-emerald-100 text-emerald-800'
                                      : st === 'RETUR_DITOLAK'
                                      ? 'bg-rose-100 text-rose-800'
                                      : st === 'MENUNGGU_VERIFIKASI_PENGAWAS'
                                      ? 'bg-purple-100 text-purple-800'
                                      : 'bg-amber-100 text-amber-800'
                                  }`}>
                                    {st === 'RETUR_DISETUJUI'
                                      ? `✓ Diterima Gudang (${returnedList.length} Item)`
                                      : st === 'RETUR_DITOLAK'
                                      ? '✕ Ditolak Gudang'
                                      : st === 'MENUNGGU_VERIFIKASI_PENGAWAS'
                                      ? `⏳ Verif Pengawas (${returnedList.length} Item)`
                                      : `⏳ Verif Gudang (${returnedList.length} Item)`}
                                  </span>
                                </div>
                              );
                            }
                            return (
                              <button
                                type="button"
                                onClick={() => handleOpenRealization(wo)}
                                className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 inline-flex items-center gap-1 cursor-pointer transition"
                                title="Seluruh material TUG-9 habis terpasang 100%."
                              >
                                <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                                <span>{wo.pengawasRealizationVerified ? 'Nihil Retur ✓' : 'Nihil Retur (Verif Pengawas)'}</span>
                              </button>
                            );
                          }
                          if (hasTakenAny) {
                            if (wo.sjVerificationStatus !== 'SESUAI') {
                              return (
                                <span
                                  className="text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-full text-[9.5px] font-semibold inline-block"
                                  title="Pengawas harus mengesahkan Surat Jalan (TUG-9) terlebih dahulu sebelum input TUG-10"
                                >
                                  Menunggu Verif SJ
                                </span>
                              );
                            }
                            const gate = getTug10JasaGateStatus(wo);
                            if (!gate.ready) {
                              return (
                                <button
                                  type="button"
                                  onClick={() => handleOpenRealization(wo)}
                                  className="px-2 py-0.5 rounded-full text-[9.5px] font-semibold bg-slate-100 hover:bg-slate-200 text-slate-600 border border-slate-300 inline-flex items-center gap-1 cursor-pointer transition"
                                  title={gate.reason || 'TUG-10 hanya dapat diisi setelah Pengawas melakukan Closeout'}
                                >
                                  <Lock className="w-3 h-3 text-amber-600 shrink-0" />
                                  <span>{gate.badgeLabel}</span>
                                </button>
                              );
                            }
                            return (
                              <button
                                type="button"
                                onClick={() => handleOpenRealization(wo)}
                                className="px-2.5 py-1 rounded-lg text-[10px] font-bold bg-emerald-600 hover:bg-emerald-700 text-white inline-flex items-center gap-1 cursor-pointer transition shadow-2xs animate-pulse"
                                title="WO telah Closeout — laporkan realisasi material terpasang atau buat Slip Pengembalian TUG-10 ke Gudang"
                              >
                                <RotateCcw className="w-3 h-3 shrink-0" />
                                <span>+ Input TUG-10 / Retur</span>
                              </button>
                            );
                          }
                          return <span className="text-slate-400 text-[10.5px] italic">Menunggu TUG-9</span>;
                        })()}
                      </td>

                      {/* Aksi Vendor: Clean & UI Friendly Layout */}
                      <td className="py-3.5 px-3 text-center align-middle">
                        <div className="flex flex-col gap-1.5 items-center justify-center max-w-[190px] mx-auto w-full">
                          {/* 1. Tombol Utama (Status / Pengambilan / SJ) */}
                          {isHold ? (
                            <div
                              className="w-full py-1.5 px-2 rounded-lg font-bold text-[10.5px] bg-rose-50 text-rose-700 border border-rose-300 flex items-center justify-center gap-1.5 cursor-not-allowed whitespace-nowrap"
                              title={`WO sedang ditahan (HOLD) oleh Pengawas: ${wo.holdReason || '-'}`}
                            >
                              <ShieldAlert className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                              <span>Ditahan (HOLD)</span>
                            </div>
                          ) : isReserved ? (
                            (() => {
                              const mats = wo.materials || [];
                              const hasSapPending = mats.some((m) => {
                                const isTiang = (m.kategori || '').toUpperCase().includes('TIANG') ||
                                  m.material.toLowerCase().includes('pole;concrete') ||
                                  m.material.toLowerCase().startsWith('tiang beton') ||
                                  (m.material.toLowerCase().includes('tiang') && !m.material.toLowerCase().includes('serandang')) ||
                                  (m.kode && m.kode.toLowerCase().includes('tng'));
                                const resSap = m.qtyReservedSap !== undefined ? m.qtyReservedSap : (isTiang ? 0 : (m.qtyReserved || 0));
                                return !m.isHold && resSap > getPrevTaken(m, 'SAP');
                              });

                              const hasNonSapPending = mats.some((m) => {
                                const isTiang = (m.kategori || '').toUpperCase().includes('TIANG') ||
                                  m.material.toLowerCase().includes('pole;concrete') ||
                                  m.material.toLowerCase().startsWith('tiang beton') ||
                                  (m.material.toLowerCase().includes('tiang') && !m.material.toLowerCase().includes('serandang')) ||
                                  (m.kode && m.kode.toLowerCase().includes('tng'));
                                const resNonSap = m.qtyReservedNonSap !== undefined ? m.qtyReservedNonSap : (isTiang ? (m.qtyReserved || 0) : 0);
                                return !m.isHold && resNonSap > getPrevTaken(m, 'NON_SAP');
                              });

                              // Jika pengawas menerbitkan KEDUA jalur (SAP & Non-SAP) dan keduanya masih ada sisa
                              if (hasSapPending && hasNonSapPending) {
                                return (
                                  <div className="w-full flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => handleOpenUploadSj(wo, 'SAP')}
                                      className="flex-1 py-1.5 px-2 rounded-lg font-bold text-[10px] bg-blue-600 hover:bg-blue-700 text-white transition flex items-center justify-center gap-1 cursor-pointer shadow-xs whitespace-nowrap min-w-0"
                                      title="Ambil Material TUG-9 Jalur SAP (Gudang PLN)"
                                    >
                                      <Boxes className="w-3.5 h-3.5 shrink-0" />
                                      <span className="truncate">TUG-9 SAP</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleOpenUploadSj(wo, 'NON_SAP')}
                                      className="flex-1 py-1.5 px-2 rounded-lg font-bold text-[10px] bg-indigo-600 hover:bg-indigo-700 text-white transition flex items-center justify-center gap-1 cursor-pointer shadow-xs whitespace-nowrap min-w-0"
                                      title="Ambil Material TUG-9 Jalur Non-SAP (Pabrikan / Tiang)"
                                    >
                                      <Building2 className="w-3.5 h-3.5 shrink-0" />
                                      <span className="truncate">TUG-9 Non-SAP</span>
                                    </button>
                                  </div>
                                );
                              }

                              if (hasSapPending) {
                                return (
                                  <button
                                    type="button"
                                    onClick={() => handleOpenUploadSj(wo, 'SAP')}
                                    className="w-full py-1.5 px-2 rounded-lg font-bold text-[11px] bg-blue-600 hover:bg-blue-700 text-white transition flex items-center justify-center gap-1.5 cursor-pointer shadow-xs whitespace-nowrap"
                                    title="Ambil Material TUG-9 Jalur SAP (Gudang PLN)"
                                  >
                                    <Boxes className="w-3.5 h-3.5 shrink-0" />
                                    <span>{hasTakenAny ? 'Ambil Sisa SAP (TUG-9)' : 'Input TUG-9 SAP (Ambil)'}</span>
                                  </button>
                                );
                              }

                              if (hasNonSapPending) {
                                return (
                                  <button
                                    type="button"
                                    onClick={() => handleOpenUploadSj(wo, 'NON_SAP')}
                                    className="w-full py-1.5 px-2 rounded-lg font-bold text-[11px] bg-indigo-600 hover:bg-indigo-700 text-white transition flex items-center justify-center gap-1.5 cursor-pointer shadow-xs whitespace-nowrap"
                                    title="Ambil Material TUG-9 Jalur Non-SAP (Pabrikan / Tiang)"
                                  >
                                    <Building2 className="w-3.5 h-3.5 shrink-0" />
                                    <span>{hasTakenAny ? 'Ambil Sisa Non-SAP (TUG-9)' : 'Input TUG-9 Non-SAP (Ambil)'}</span>
                                  </button>
                                );
                              }

                              // Kasus A: Masih ada sisa material yang belum diambil (Pengambilan Bertahap)
                              if (hasUnheldPending) {
                                return (
                                  <button
                                    type="button"
                                    onClick={() => handleOpenUploadSj(wo, hasSapPending ? 'SAP' : 'NON_SAP')}
                                    className="w-full py-1.5 px-2 rounded-lg font-bold text-[11px] bg-emerald-600 hover:bg-emerald-700 text-white transition flex items-center justify-center gap-1.5 cursor-pointer shadow-xs whitespace-nowrap"
                                    title={hasTakenAny ? "Ambil sisa material berikutnya (Pengambilan Bertahap)" : "Konfirmasi Material Diterima dan Upload Surat Jalan TUG-9 Gudang"}
                                  >
                                    <Upload className="w-3.5 h-3.5 shrink-0" />
                                    <span>{hasTakenAny ? 'Ambil Sisa (TUG-9)' : 'Input TUG-9 (Ambil & SJ)'}</span>
                                  </button>
                                );
                              }

                              // Kasus B: Tahap awal sudah diambil, tapi sisa material MASIH DITAHAN Pengawas
                              if (hasTakenAny && hasHeld && !hasUnheldPending) {
                                return (
                                  <button
                                    type="button"
                                    onClick={() => handleOpenUploadSj(wo)}
                                    className="w-full py-1.5 px-2 rounded-lg font-bold text-[11px] bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 flex items-center justify-center gap-1.5 transition cursor-pointer shadow-2xs whitespace-nowrap"
                                    title="Lihat / Perbarui Surat Jalan TUG-9 Tahap 1"
                                  >
                                    <FileCheck2 className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                                    <span>TUG-9 Tahap 1</span>
                                  </button>
                                );
                              }

                              // Kasus C: Pengambilan sudah disahkan Pengawas (TUG-9 Selesai -> Buka Rekap Surat Jalan Vendor)
                              if (hasTakenAny && !hasUnheldPending && wo.sjVerificationStatus === 'SESUAI') {
                                return (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSelectedSjIndex(0);
                                      setViewSjMode('REKAP');
                                      setViewSjPhotoWo(wo);
                                    }}
                                    className="w-full py-1.5 px-2 rounded-lg font-bold text-[11px] bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 transition flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap shadow-2xs"
                                    title="TUG-9 telah selesai & disahkan Pengawas. Klik untuk melihat Detail Rekapan Surat Jalan Vendor."
                                  >
                                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                                    <span>TUG-9 Selesai (Rekap SJ) ✓</span>
                                  </button>
                                );
                              }

                              return (
                                <button
                                  type="button"
                                  onClick={() => handleOpenUploadSj(wo)}
                                  className="w-full py-1.5 px-2 rounded-lg font-bold text-[11px] bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 transition flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap shadow-2xs"
                                  title="Lihat / Perbarui Surat Jalan TUG-9 Gudang (Menunggu Verifikasi Pengawas)"
                                >
                                  <FileCheck2 className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                                  <span>{isAllCompleted ? 'TUG-9 (Menunggu Verif)' : 'Lihat / Edit TUG-9'}</span>
                                </button>
                              );
                            })()
                          ) : (
                            <div
                              className="w-full py-1.5 px-2 rounded-lg font-medium text-[10.5px] bg-slate-100 text-slate-500 border border-slate-200/80 flex items-center justify-center gap-1.5 cursor-not-allowed whitespace-nowrap"
                              title={isHold ? `WO di-Hold oleh Pengawas: ${wo.holdReason}` : 'Menunggu Pengawas melakukan Reservasi Material ke Gudang PLN'}
                            >
                              {isHold ? <ShieldAlert className="w-3.5 h-3.5 text-rose-500 shrink-0" /> : <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />}
                              <span>{isHold ? 'WO di-Hold' : 'Belum Reservasi'}</span>
                            </div>
                          )}

                          {/* Tombol Input/Update Progres Jasa Lapangan */}
                          {wo.progressJasaLocked ? (
                            <div
                              className="w-full py-1.5 px-2 rounded-lg font-bold text-[10.5px] bg-emerald-50 text-emerald-800 border border-emerald-300 flex items-center justify-center gap-1.5 cursor-not-allowed whitespace-nowrap"
                              title={`Progres jasa WO ini sudah dikunci oleh ${wo.progressLockedBy || 'Pengawas'}${wo.progressLockedAt ? ` pada ${new Date(wo.progressLockedAt).toLocaleString('id-ID')}` : ''} dan WO sudah Closeout. Vendor tidak dapat memperbarui lagi — minta Pengawas membuka kunci bila perlu revisi.`}
                            >
                              <Lock className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                              <span>Closeout (Terkunci)</span>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleOpenProgressModal(wo)}
                              className={`w-full py-1.5 px-2 rounded-lg font-bold text-[10.5px] transition flex items-center justify-center gap-1.5 cursor-pointer shadow-2xs whitespace-nowrap ${
                                wo.progressStatus === 'MENUNGGU_VERIFIKASI_PROGRESS'
                                  ? 'bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300'
                                  : wo.progressStatus === 'DITOLAK'
                                  ? 'bg-rose-50 hover:bg-rose-100 text-rose-800 border border-rose-300 animate-pulse'
                                  : wo.progressStatus === 'DISETUJUI'
                                  ? 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300'
                                  : 'bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200'
                              }`}
                              title={
                                wo.progressStatus === 'MENUNGGU_VERIFIKASI_PROGRESS'
                                  ? 'Lihat atau revisi pengajuan progres yang sedang menunggu verifikasi pengawas'
                                  : wo.progressStatus === 'DITOLAK'
                                  ? `Pengajuan ditolak pengawas: "${wo.progressRejectedReason}". Klik untuk revisi dan ajukan ulang.`
                                  : 'Input / Update Realisasi Jasa Konstruksi Lapangan untuk diverifikasi Pengawas'
                              }
                            >
                              <TrendingUp className="w-3.5 h-3.5 shrink-0" />
                              <span>
                                {wo.progressStatus === 'MENUNGGU_VERIFIKASI_PROGRESS'
                                  ? 'Progres (Pending Verif)'
                                  : wo.progressStatus === 'DITOLAK'
                                  ? 'Revisi Progres'
                                  : 'Input Progres Jasa'}
                              </span>
                            </button>
                          )}

                          {/* 2. Baris Bawah: Tombol Ikon Kebutuhan Material & Hapus WO (Icon-Only Bersih & Kompak) */}
                          <div className="w-full flex items-center justify-center gap-1.5 pt-0.5">
                            {/* Tombol Ikon Kebutuhan Material */}
                            <button
                              type="button"
                              onClick={() => setSelectedWoForDetail(wo)}
                              className="p-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 transition shadow-2xs hover:scale-105 active:scale-95 cursor-pointer"
                              title="Lihat Kebutuhan Material WO"
                              aria-label="Lihat Kebutuhan Material"
                            >
                              <Eye className="w-4 h-4 text-slate-600" />
                            </button>

                            {/* Info Item Ditahan jika ada */}
                            {hasHeld && !hasUnheldPending && (
                              <span
                                className="px-1.5 py-1 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 text-[9px] font-bold flex items-center gap-1 cursor-help"
                                title={`Sisa ${heldItems.length} material masih ditahan pengawas: ${heldItems.map((h) => h.holdReason || h.material).join(', ')}`}
                              >
                                <ShieldAlert className="w-3.5 h-3.5 text-rose-500" />
                                <span>Hold ({heldItems.length})</span>
                              </span>
                            )}

                            <SuperAdminDeleteWoButton wo={wo} size="sm" />
                          </div>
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
      )}

      {/* ========================================================================= */}
      {/* MODAL 1: RINCIAN KEBUTUHAN MATERIAL WO                                    */}
      {/* ========================================================================= */}
      {selectedWoForDetail && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4 backdrop-blur-2xs">
          <div className="bg-white rounded-2xl max-w-4xl lg:max-w-5xl w-full max-h-[88vh] overflow-hidden flex flex-col shadow-2xl border border-slate-200 animate-in fade-in zoom-in-95 duration-150">
            <div className="p-4 bg-slate-900 text-white flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-blue-500/20 rounded-xl text-blue-400">
                  <Package className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-sm">Kebutuhan Material WO: {selectedWoForDetail.noWorkOrder || selectedWoForDetail.id}</h3>
                  <p className="text-[11px] text-slate-400">Pelanggan: {selectedWoForDetail.customerName} • Rekanan: <span className="text-blue-300 font-semibold">{selectedWoForDetail.vendor}</span></p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedWoForDetail(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
                title="Tutup"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 overflow-y-auto space-y-3">
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs bg-slate-50 p-3.5 rounded-xl border border-slate-200">
                <div>
                  <span className="text-slate-500 block text-[11px]">Nomor SPK:</span>
                  <b className="text-slate-800 text-[11.5px]">{selectedWoForDetail.spkNumber || '—'}</b>
                </div>
                <div>
                  <span className="text-slate-500 block text-[11px]">Pengawas:</span>
                  <b className="text-slate-800 text-[11.5px]">{selectedWoForDetail.supervisor1 || selectedWoForDetail.supervisor || '—'}</b>
                </div>
                <div>
                  <span className="text-slate-500 block text-[11px]">Status Reservasi:</span>
                  <span className="inline-block mt-0.5 px-2 py-0.5 rounded-md font-bold text-[11px] bg-blue-100 text-blue-800 border border-blue-200">
                    {selectedWoForDetail.reservationStatus}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block text-[11px]">No. Reservasi ERP:</span>
                  <b className="font-mono text-slate-800 text-[11.5px]">{selectedWoForDetail.reservationNumber || '—'}</b>
                </div>
              </div>

              <div className="border border-slate-200 rounded-xl overflow-x-auto shadow-2xs">
                <table className="w-full text-left text-xs border-collapse min-w-[760px]">
                  <thead className="bg-slate-100 text-slate-700 font-bold text-[11px] border-b border-slate-200">
                    <tr>
                      <th className="py-2.5 px-3 text-center whitespace-nowrap">No</th>
                      <th className="py-2.5 px-3 text-center font-mono whitespace-nowrap">No Material</th>
                      <th className="py-2.5 px-3 whitespace-nowrap">Nama Material</th>
                      <th className="py-2.5 px-3 text-center whitespace-nowrap">Satuan</th>
                      <th className="py-2.5 px-3 text-center whitespace-nowrap">Kebutuhan WO</th>
                      <th className="py-2.5 px-3 text-center bg-blue-50 text-blue-900 whitespace-nowrap">Qty Reservasi</th>
                      <th className="py-2.5 px-3 text-center bg-emerald-50 text-emerald-900 whitespace-nowrap">Sudah Diambil</th>
                      <th className="py-2.5 px-3 text-center bg-amber-50 text-amber-900 whitespace-nowrap">Sisa Belum Diambil</th>
                      <th className="py-2.5 px-3 text-center whitespace-nowrap">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(selectedWoForDetail.materials || []).map((m, idx) => {
                      const req = m.qtyAllocated || m.qtyReksis || 1;
                      const qtyRes = m.qtyReserved !== undefined ? m.qtyReserved : 0;
                      const taken = m.qtyTaken || 0;
                      const sisa = Math.max(0, qtyRes - taken);

                      return (
                        <tr key={idx} className="hover:bg-slate-50/70 transition">
                          <td className="py-2.5 px-3 text-center font-mono text-slate-500">{idx + 1}</td>
                          <td className="py-2.5 px-3 text-center font-mono font-bold text-slate-700">{m.kode || '—'}</td>
                          <td className="py-2.5 px-3 font-semibold text-slate-800">
                            {m.material}
                            {m.isReplaced && (
                              <span className="ml-2 text-[10px] px-1.5 py-0.2 rounded bg-amber-100 text-amber-800 font-normal">
                                Substitusi
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-center text-slate-600 font-medium">{m.unit}</td>
                          <td className="py-2.5 px-3 text-center font-mono font-bold text-slate-700">
                            {req}
                          </td>
                          <td className="py-2.5 px-3 text-center font-mono font-bold text-blue-700 bg-blue-50/40">
                            {qtyRes}
                          </td>
                          <td className="py-2.5 px-3 text-center font-mono font-bold text-emerald-700 bg-emerald-50/40">
                            {taken}
                          </td>
                          <td className="py-2.5 px-3 text-center font-mono font-bold text-amber-700 bg-amber-50/40">
                            {sisa}
                          </td>
                          <td className="py-2.5 px-3 text-center whitespace-nowrap">
                            {m.isHold ? (
                              <div className="inline-flex flex-col items-center">
                                <span className="text-rose-600 font-bold text-[10px] bg-rose-50 px-2 py-0.5 rounded border border-rose-200 whitespace-nowrap">
                                  ⛔ Ditahan Pengawas
                                </span>
                                {m.holdReason && (
                                  <span className="text-[9px] text-rose-500 max-w-[120px] truncate mt-0.5 font-medium cursor-help" title={m.holdReason}>
                                    Ket: {m.holdReason}
                                  </span>
                                )}
                              </div>
                            ) : taken >= req ? (
                              <span className="inline-flex items-center gap-1 text-emerald-700 font-bold text-[10.5px] bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200">
                                ✓ Lengkap Diambil
                              </span>
                            ) : qtyRes === 0 ? (
                              <span className="inline-flex items-center gap-1 text-slate-500 font-medium text-[10px] bg-slate-100 px-2 py-0.5 rounded border border-slate-200" title="Material ini belum direservasi pengawas pada transaksi saat ini">
                                ⏳ Menunggu Reservasi Pengawas
                              </span>
                            ) : taken > 0 ? (
                              <span className="inline-flex items-center gap-1 text-blue-700 font-bold text-[10.5px] bg-blue-50 px-2 py-0.5 rounded-md border border-blue-200">
                                Sebagian ({taken}/{qtyRes})
                              </span>
                            ) : (
                              <span className="text-emerald-700 font-bold text-[10.5px] bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                                Siap Diambil ({qtyRes})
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

            <div className="p-3 bg-slate-50 border-t border-slate-200 flex justify-end">
              <button
                type="button"
                onClick={() => setSelectedWoForDetail(null)}
                className="px-4 py-2 bg-slate-200 hover:bg-slate-300 text-slate-700 rounded-xl text-xs font-semibold cursor-pointer transition"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 2: KONFIRMASI MATERIAL DITERIMA & UPLOAD SURAT JALAN GUDANG         */}
      {/* ========================================================================= */}
      {uploadSjWo && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 backdrop-blur-2xs">
          <div className="bg-white rounded-none sm:rounded-2xl max-w-4xl w-full h-dvh sm:h-auto sm:max-h-[92vh] overflow-hidden flex flex-col shadow-2xl border-0 sm:border border-slate-200">
            <div className="p-3.5 sm:p-4 bg-emerald-700 text-white flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2">
                <FileCheck2 className="w-5 h-5 text-emerald-200" />
                <div>
                  <h3 className="font-bold text-sm">
                    {(uploadSjWo.materials || []).some((m) => m.isTaken && (m.qtyTaken || 0) > 0)
                      ? 'Konfirmasi Pengambilan Sisa Material (Tahap 2) & Surat Jalan'
                      : 'Konfirmasi Material Diterima & Surat Jalan Gudang'}
                  </h3>
                  <p className="text-[11px] text-emerald-100">
                    WO: {uploadSjWo.noWorkOrder || uploadSjWo.id} • Rekanan: {uploadSjWo.vendor}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setUploadSjWo(null)}
                className="p-1 rounded-lg text-emerald-200 hover:text-white hover:bg-emerald-800 transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitSuratJalan} className="flex-1 overflow-y-auto p-4 space-y-4">
              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-900 leading-relaxed flex items-start gap-2">
                <Info className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                <span>
                  <b>Petunjuk Rekanan:</b> Pengawas telah menerbitkan reservasi material jalur <b>{selectedChannel === 'SAP' ? 'SAP (Gudang PLN)' : 'Non-SAP (Pabrikan / Tiang)'}</b>. Konfirmasi jumlah aktual yang diambil di loket gudang/suplai dan pastikan Nomor Surat Jalan serta Nomor GI terisi lengkap.
                </span>
              </div>

              {/* Banner Peringatan Material Ditahan atau Baru Di-Unhold */}
              {(() => {
                const mats = uploadSjWo.materials || [];
                const heldItems = mats.filter((m) => m.isHold);
                const takenItems = mats.filter((m) => m.isTaken && (m.qtyTaken || 0) > 0);
                const unheldPending = mats.filter((m) => !m.isHold && (!m.isTaken || (m.qtyTaken || 0) === 0));

                return (
                  <div className="space-y-2">
                    {heldItems.length > 0 && (
                      <div className="p-3 bg-rose-50 border border-rose-300 rounded-xl text-xs text-rose-950 flex items-start gap-2 shadow-2xs">
                        <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                        <div>
                          <b className="font-bold text-rose-900">Perhatian Rekanan (Ada {heldItems.length} Material Ditahan Pengawas):</b>
                          <div className="text-[11px] text-rose-800 mt-0.5">
                            Material yang ditandai merah sedang ditahan dan <u>tidak boleh diambil</u> dari loket gudang. Anda hanya mengambil material yang diizinkan (kolom terkunci di angka 0). Sisa material ini harus diambil nanti setelah pengawas membuka penahanan (Unhold).
                          </div>
                        </div>
                      </div>
                    )}
                    {unheldPending.length > 0 && takenItems.length > 0 && (
                      <div className="p-3 bg-emerald-50 border border-emerald-300 rounded-xl text-xs text-emerald-950 flex items-start gap-2 shadow-2xs animate-pulse">
                        <Bell className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5 animate-bounce" />
                        <div>
                          <b className="font-bold text-emerald-900">Pengambilan Sisa Material (Baru Di-Unhold Pengawas):</b>
                          <div className="text-[11px] text-emerald-800 mt-0.5">
                            Pengawas telah membuka penahanan untuk <b>{unheldPending.length} jenis material sisa</b>. Silakan ambil fisik di gudang sekarang dan konfirmasi jumlah aktual yang diterima.
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Input Nomor & Tanggal Surat Jalan, Nomor Reservasi & Nomor GI */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 bg-slate-50/90 p-4 rounded-2xl border border-slate-200/90">
                {/* 1. Nomor Surat Jalan Gudang */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5 flex items-center gap-1.5">
                    <FileCheck2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    <span>Nomor Surat Jalan Gudang</span>
                    <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={noSjInput}
                    onChange={(e) => setNoSjInput(e.target.value)}
                    placeholder="Contoh: SJ-042/GDG-BTS/2026"
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-mono font-bold text-slate-800 bg-white focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 shadow-2xs"
                  />
                </div>

                {/* 2. Tanggal Pengambilan Fisik */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5 flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                    <span>Tanggal Pengambilan Fisik</span>
                    <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="date"
                    required
                    value={tglSjInput}
                    onChange={(e) => setTglSjInput(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-semibold text-slate-800 bg-white focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 shadow-2xs"
                  />
                </div>

                {/* 3. Nomor Reservasi Gudang / Izin Non-Stok */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5 flex items-center justify-between">
                    <span className="flex items-center gap-1.5">
                      <Boxes className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                      <span>Nomor Reservasi / Izin Terbit</span>
                    </span>
                    <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={noReservasiInput}
                    onChange={(e) => setNoReservasiInput(e.target.value)}
                    placeholder="Contoh: RES-SAP/... atau RES-NONSAP/..."
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-mono font-bold text-slate-800 bg-white focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 shadow-2xs"
                  />
                  {(uploadSjWo.reservationNumber || uploadSjWo.reservationNumberNonStock) && (
                    <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
                      {uploadSjWo.reservationNumber && (
                        <button
                          type="button"
                          onClick={() => switchChannel('SAP')}
                          className={`text-[9.5px] px-2 py-0.5 rounded-md font-mono font-bold border transition cursor-pointer ${
                            selectedChannel === 'SAP'
                              ? 'bg-blue-100 text-blue-900 border-blue-400 ring-2 ring-blue-500/30'
                              : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-blue-50 hover:text-blue-700'
                          }`}
                        >
                          📦 SAP: {uploadSjWo.reservationNumber}
                        </button>
                      )}
                      {uploadSjWo.reservationNumberNonStock && (
                        <button
                          type="button"
                          onClick={() => switchChannel('NON_SAP')}
                          className={`text-[9.5px] px-2 py-0.5 rounded-md font-mono font-bold border transition cursor-pointer ${
                            selectedChannel === 'NON_SAP'
                              ? 'bg-indigo-100 text-indigo-900 border-indigo-400 ring-2 ring-indigo-500/30'
                              : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-indigo-50 hover:text-indigo-700'
                          }`}
                        >
                          🏭 Non-SAP: {uploadSjWo.reservationNumberNonStock}
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {/* 4. Nomor GI (Goods Issue SAP) */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5 flex items-center justify-between">
                    <span className="flex items-center gap-1.5">
                      <FileText className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                      <span>Nomor GI (Goods Issue SAP)</span>
                    </span>
                    <span className="text-[10px] text-slate-400 font-normal">Opsional</span>
                  </label>
                  <input
                    type="text"
                    value={noGiInput}
                    onChange={(e) => setNoGiInput(e.target.value)}
                    placeholder="Contoh: GI-4900123456"
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-mono font-bold text-slate-800 bg-white focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600 shadow-2xs"
                  />
                </div>
              </div>

              {/* Rincian Material yang Diterima */}
              <div className="space-y-2">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                  <div>
                    <label className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                      <span>Daftar Material Direservasi Pengawas (Siap Diambil):</span>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-100 text-blue-800">
                        Batch Transaksi Ini
                      </span>
                    </label>
                    <p className="text-[11px] text-slate-500">
                      Hanya menampilkan material yang kuantitas reservasi &gt; 0 oleh Pengawas. Sisa material lainnya akan direservasi pada tahap berikutnya.
                    </p>
                  </div>
                  <span className="text-[11px] text-blue-600 font-medium whitespace-nowrap">
                    Sesuaikan angka jika pengambilan dilakukan bertahap
                  </span>
                </div>

                <div className="border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-slate-100 text-slate-700 font-bold text-[11px] border-b border-slate-200">
                      <tr>
                        <th className="py-2.5 px-3 text-center w-10">No</th>
                        <th className="py-2.5 px-3 text-center font-mono w-28">No Material</th>
                        <th className="py-2.5 px-3 min-w-[200px]">Nama Material</th>
                        <th className="py-2.5 px-2 text-center w-16">Satuan</th>
                        <th className="py-2.5 px-3 text-center w-24 bg-blue-50 text-blue-900">Qty Reservasi</th>
                        <th className="py-2.5 px-3 text-center w-24 bg-slate-200/70 text-slate-800">Sudah Diambil</th>
                        <th className="py-2.5 px-3 text-center w-24 bg-amber-50 text-amber-900 border-x border-amber-200">Sisa Belum</th>
                        <th className="py-2.5 px-3 text-center w-40 bg-blue-100/70 text-blue-900 font-bold">
                          <div>
                            <span>Ambil Tahap Ini</span>
                            <span className="block text-[8.5px] font-normal text-blue-700">(Bisa Bertahap)</span>
                          </div>
                        </th>
                        <th className="py-2.5 px-3 text-center w-28">Total Setelah Ambil</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {(() => {
                        const mats = uploadSjWo.materials || [];
                        // HANYA tampilkan material yang direservasi oleh pengawas saat itu (qtyReserved > 0)
                        // dan sesuai dengan channel yang dipilih (SAP vs Non-SAP)
                        const displayedMats = mats.filter((m) => {
                          const isTiang = (m.kategori || '').toUpperCase().includes('TIANG') ||
                            m.material.toLowerCase().includes('pole;concrete') ||
                            m.material.toLowerCase().startsWith('tiang beton') ||
                            (m.material.toLowerCase().includes('tiang') && !m.material.toLowerCase().includes('serandang')) ||
                            (m.kode && m.kode.toLowerCase().includes('tng'));

                          const resSap = m.qtyReservedSap !== undefined ? m.qtyReservedSap : (isTiang ? 0 : (m.qtyReserved || 0));
                          const resNonSap = m.qtyReservedNonSap !== undefined ? m.qtyReservedNonSap : (isTiang ? (m.qtyReserved || 0) : 0);
                          const resForChannel = selectedChannel === 'SAP' ? resSap : resNonSap;
                          const prevTakenForChannel = getPrevTaken(m, selectedChannel);

                          return resForChannel > 0 || prevTakenForChannel > 0;
                        });

                        if (displayedMats.length === 0) {
                          return (
                            <tr>
                              <td colSpan={9} className="py-8 text-center text-slate-500 bg-slate-50">
                                <div className="max-w-md mx-auto space-y-1">
                                  <p className="font-semibold text-slate-700">
                                    Belum ada material yang direservasi pada jalur {selectedChannel === 'SAP' ? 'SAP (Gudang PLN)' : 'Non-SAP (Pabrikan / Tiang)'}.
                                  </p>
                                  <p className="text-[11px] text-slate-400">Material dengan kuantitas reservasi 0 akan diterbitkan oleh Pengawas pada reservasi tahap berikutnya.</p>
                                </div>
                              </td>
                            </tr>
                          );
                        }

                        return displayedMats.map((m, idx) => {
                          const isHeld = Boolean(m.isHold);
                          const isTiang = (m.kategori || '').toUpperCase().includes('TIANG') ||
                            m.material.toLowerCase().includes('pole;concrete') ||
                            m.material.toLowerCase().startsWith('tiang beton') ||
                            (m.material.toLowerCase().includes('tiang') && !m.material.toLowerCase().includes('serandang')) ||
                            (m.kode && m.kode.toLowerCase().includes('tng'));

                          const resSap = m.qtyReservedSap !== undefined ? m.qtyReservedSap : (isTiang ? 0 : (m.qtyReserved || 0));
                          const resNonSap = m.qtyReservedNonSap !== undefined ? m.qtyReservedNonSap : (isTiang ? (m.qtyReserved || 0) : 0);
                          const req = selectedChannel === 'SAP' ? resSap : resNonSap;

                          const prevTaken = getPrevTaken(m, selectedChannel);
                          const sisa = Math.max(0, req - prevTaken);
                          const currentBatch = isHeld ? 0 : (batchTaken[m.material] !== undefined ? batchTaken[m.material] : sisa);
                          const newTotal = prevTaken + currentBatch;

                          return (
                            <tr 
                              key={idx} 
                              className={
                                isHeld 
                                  ? 'bg-rose-50/70 border-l-4 border-l-rose-500' 
                                  : sisa === 0
                                  ? 'bg-slate-50/90 border-l-4 border-l-slate-300'
                                  : prevTaken > 0
                                  ? 'bg-amber-50/40 border-l-4 border-l-amber-500'
                                  : 'hover:bg-slate-50/70'
                              }
                            >
                              <td className="py-2.5 px-3 text-center font-mono text-slate-500">{idx + 1}</td>
                              <td className="py-2.5 px-3 text-center font-mono font-bold text-slate-700">{m.kode || '—'}</td>
                              <td className="py-2.5 px-3">
                                <div className="font-semibold text-slate-800">{m.material}</div>
                                {isHeld ? (
                                  <div className="mt-1">
                                    <span className="inline-block text-[9.5px] font-bold px-2 py-0.5 rounded bg-rose-100 text-rose-800 border border-rose-300">
                                      ⛔ DITAHAN PENGAWAS: {m.holdReason || 'Stok Kosong'}
                                    </span>
                                  </div>
                                ) : sisa === 0 ? (
                                  <div className="mt-0.5">
                                    <span className="inline-flex items-center gap-1 text-[9.5px] font-bold px-1.5 py-0.2 rounded bg-emerald-100 text-emerald-800">
                                      <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                                      <span>Sudah Diambil Penuh di Tahap Sebelumnya</span>
                                    </span>
                                  </div>
                                ) : prevTaken > 0 ? (
                                  <div className="mt-0.5">
                                    <span className="inline-flex items-center gap-1 text-[9.5px] font-bold px-1.5 py-0.2 rounded bg-amber-100 text-amber-900">
                                      <span>Pengambilan Bertahap (Sisa {sisa} {m.unit})</span>
                                    </span>
                                  </div>
                                ) : null}
                              </td>
                              <td className="py-2.5 px-2 text-center text-slate-600 text-[11px]">{m.unit}</td>
                              <td className="py-2.5 px-3 text-center font-mono font-bold text-slate-700">
                                {req}
                              </td>
                              <td className="py-2.5 px-3 text-center font-mono font-bold text-slate-700 bg-slate-100/70">
                                {prevTaken}
                              </td>
                              <td className="py-2.5 px-3 text-center font-mono font-bold text-amber-800 bg-amber-50/50">
                                {sisa}
                              </td>
                              <td className="py-2 px-3 text-center bg-blue-50/30">
                                {isHeld ? (
                                  <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-400 border border-slate-200 inline-block">
                                    0 (Ditahan)
                                  </span>
                                ) : sisa === 0 ? (
                                    <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200 inline-block whitespace-nowrap">
                                      ✓ Terambil Penuh
                                    </span>
                                ) : (
                                  <div className="flex items-center justify-center gap-1.5">
                                    <input
                                      type="number"
                                      min="0"
                                      max={sisa}
                                      step="any"
                                      value={currentBatch}
                                      onChange={(e) => handleBatchQtyChange(m.material, parseFloat(e.target.value) || 0, sisa)}
                                      className="w-20 px-2 py-1 text-center font-mono font-bold rounded-lg border border-blue-400 bg-white text-blue-900 text-xs focus:ring-2 focus:ring-blue-500 shadow-2xs"
                                    />
                                    <button
                                      type="button"
                                      onClick={() => handleBatchQtyChange(m.material, sisa, sisa)}
                                      className="px-1.5 py-1 text-[9.5px] font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 rounded border border-slate-300 transition cursor-pointer"
                                      title="Ambil Sisa Penuh"
                                    >
                                      Maks
                                    </button>
                                  </div>
                                )}
                              </td>
                              <td className="py-2.5 px-3 text-center font-mono">
                                <span className={`font-bold text-xs ${newTotal >= req ? 'text-emerald-700' : 'text-blue-700'}`}>
                                  {newTotal}
                                </span>
                                <span className="text-slate-400 text-[10px]"> / {req}</span>
                              </td>
                            </tr>
                          );
                        });
                      })()}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Dua Bagian Upload: 1. Surat Jalan & 2. Bukti Penerimaan */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* 1. UPLOAD SURAT JALAN GUDANG */}
                <div className="bg-slate-50/90 p-4 rounded-2xl border border-slate-200/90 flex flex-col justify-between space-y-3">
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <label className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                        <FileCheck2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        <span>1. Surat Jalan Gudang</span>
                        <span className="text-rose-500">*</span>
                      </label>
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                        sjPhotos.length > 0 
                          ? 'bg-emerald-100 text-emerald-800 border border-emerald-200' 
                          : 'bg-slate-200 text-slate-600'
                      }`}>
                        {sjPhotos.length > 0 ? `${sjPhotos.length} Berkas` : 'Wajib Diisi'}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 leading-snug">
                      Dokumen fisik resmi berstempel dan bertanda tangan petugas gudang PLN.
                    </p>
                  </div>

                  {/* Dropzone jika belum ada file */}
                  {sjPhotos.length === 0 ? (
                    <label
                      htmlFor="input-file-sj"
                      className="border-2 border-dashed border-slate-300 hover:border-emerald-500 rounded-xl p-4 bg-white/70 hover:bg-emerald-50/30 flex flex-col items-center justify-center text-center gap-1 cursor-pointer transition group"
                    >
                      <div className="w-8 h-8 rounded-full bg-emerald-50 group-hover:bg-emerald-100 text-emerald-600 flex items-center justify-center mb-0.5 transition">
                        <Upload className="w-4 h-4" />
                      </div>
                      <span className="text-xs font-bold text-slate-700 group-hover:text-emerald-700">
                        Klik untuk Unggah Berkas
                      </span>
                      <span className="text-[10.5px] text-slate-400">
                        Format JPG, PNG, atau scan PDF
                      </span>
                    </label>
                  ) : (
                    /* Thumbnail List */
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-48 overflow-y-auto p-1.5 bg-white rounded-xl border border-slate-200">
                      {sjPhotos.map((url, idx) => (
                        <div key={idx} className="relative group rounded-lg overflow-hidden border border-slate-200 bg-slate-100 aspect-4/3 flex items-center justify-center">
                          <img
                            src={url}
                            alt={`Surat Jalan ${idx + 1}`}
                            className="w-full h-full object-cover cursor-pointer hover:opacity-90 transition"
                            onClick={() => setFullscreenImage({ title: `Surat Jalan Gudang (File #${idx + 1})`, url })}
                          />
                          <span className="absolute bottom-1 left-1 bg-black/70 text-white text-[9px] font-mono px-1 rounded">
                            #{idx + 1}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleRemoveSjPhoto(idx)}
                            className="absolute top-1 right-1 p-1 bg-rose-600 hover:bg-rose-700 text-white rounded-full shadow-md cursor-pointer transition"
                            title="Hapus foto ini"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Action Buttons */}
                  <div className="flex items-center gap-2 pt-2 border-t border-slate-200">
                    <input
                      type="file"
                      id="input-file-sj"
                      multiple
                      accept="image/*,.pdf"
                      className="hidden"
                      onChange={handleFileSelectSj}
                    />
                    <label
                      htmlFor="input-file-sj"
                      className="flex-1 py-2 px-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer shadow-2xs transition"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{sjPhotos.length > 0 ? 'Tambah Berkas' : 'Pilih Berkas'}</span>
                    </label>
                    <button
                      type="button"
                      onClick={handleMockAddSj}
                      className="py-2 px-3 bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition shrink-0"
                    >
                      <Camera className="w-3.5 h-3.5 text-emerald-600" />
                      <span>Kamera</span>
                    </button>
                  </div>
                </div>

                {/* 2. UPLOAD BUKTI PENERIMAAN MATERIAL */}
                <div className="bg-slate-50/90 p-4 rounded-2xl border border-slate-200/90 flex flex-col justify-between space-y-3">
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <label className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                        <Package className="w-4 h-4 text-blue-600 shrink-0" />
                        <span>2. Bukti Penerimaan Material</span>
                      </label>
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                        receiptPhotos.length > 0 
                          ? 'bg-blue-100 text-blue-800 border border-blue-200' 
                          : 'bg-slate-200 text-slate-600'
                      }`}>
                        {receiptPhotos.length > 0 ? `${receiptPhotos.length} Berkas` : 'Opsional'}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 leading-snug">
                      Foto dokumentasi fisik serah terima material di loket gudang atau BA serah terima.
                    </p>
                  </div>

                  {/* Dropzone jika belum ada file */}
                  {receiptPhotos.length === 0 ? (
                    <label
                      htmlFor="input-file-receipt"
                      className="border-2 border-dashed border-slate-300 hover:border-blue-500 rounded-xl p-4 bg-white/70 hover:bg-blue-50/30 flex flex-col items-center justify-center text-center gap-1 cursor-pointer transition group"
                    >
                      <div className="w-8 h-8 rounded-full bg-blue-50 group-hover:bg-blue-100 text-blue-600 flex items-center justify-center mb-0.5 transition">
                        <Upload className="w-4 h-4" />
                      </div>
                      <span className="text-xs font-bold text-slate-700 group-hover:text-blue-700">
                        Klik untuk Unggah Berkas
                      </span>
                      <span className="text-[10.5px] text-slate-400">
                        Format JPG, PNG, atau scan PDF
                      </span>
                    </label>
                  ) : (
                    /* Thumbnail List */
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-48 overflow-y-auto p-1.5 bg-white rounded-xl border border-slate-200">
                      {receiptPhotos.map((url, idx) => (
                        <div key={idx} className="relative group rounded-lg overflow-hidden border border-slate-200 bg-slate-100 aspect-4/3 flex items-center justify-center">
                          <img
                            src={url}
                            alt={`Bukti Penerimaan ${idx + 1}`}
                            className="w-full h-full object-cover cursor-pointer hover:opacity-90 transition"
                            onClick={() => setFullscreenImage({ title: `Bukti Penerimaan Material (File #${idx + 1})`, url })}
                          />
                          <span className="absolute bottom-1 left-1 bg-black/70 text-white text-[9px] font-mono px-1 rounded">
                            #{idx + 1}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleRemoveReceiptPhoto(idx)}
                            className="absolute top-1 right-1 p-1 bg-rose-600 hover:bg-rose-700 text-white rounded-full shadow-md cursor-pointer transition"
                            title="Hapus foto ini"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Action Buttons */}
                  <div className="flex items-center gap-2 pt-2 border-t border-slate-200">
                    <input
                      type="file"
                      id="input-file-receipt"
                      multiple
                      accept="image/*,.pdf"
                      className="hidden"
                      onChange={handleFileSelectReceipt}
                    />
                    <label
                      htmlFor="input-file-receipt"
                      className="flex-1 py-2 px-3 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer shadow-2xs transition"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{receiptPhotos.length > 0 ? 'Tambah Berkas' : 'Pilih Berkas'}</span>
                    </label>
                    <button
                      type="button"
                      onClick={handleMockAddReceipt}
                      className="py-2 px-3 bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition shrink-0"
                    >
                      <Camera className="w-3.5 h-3.5 text-blue-600" />
                      <span>Kamera</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Catatan Pengambilan */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Catatan Pengambilan Rekanan:
                </label>
                <textarea
                  rows={2}
                  value={vendorReceiptNote}
                  onChange={(e) => setVendorReceiptNote(e.target.value)}
                  placeholder="Contoh: Material diambil lengkap, ada selisih kabel 5 meter..."
                  className="w-full p-2 border border-slate-300 rounded-lg text-xs focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600"
                />
              </div>

              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setUploadSjWo(null)}
                  className="px-4 py-2 border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 rounded-lg text-xs font-semibold cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-2xs"
                >
                  <Check className="w-4 h-4" />
                  <span>Konfirmasi Diterima & Kirim ke Pengawas</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 3: LAPORAN REALISASI TERPASANG & SLIP RETUR (TUG-10) KE GUDANG       */}
      {/* ========================================================================= */}
      {realizationWo && (() => {
        const returnedItems = realizationItems.filter((it) => (it.qtyReturned || 0) > 0);
        const hasAnyRetur = returnedItems.length > 0;
        const totalReturUnits = returnedItems.reduce((acc, it) => acc + (it.qtyReturned || 0), 0);
        const isRealizationLocked = Boolean(
          realizationWo.returStatus === 'RETUR_DISETUJUI' ||
          (realizationWo.pengawasRealizationVerified && realizationWo.returStatus !== 'RETUR_DITOLAK')
        );

        return (
          <div className="fixed inset-0 bg-black/50 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 backdrop-blur-2xs">
            <div className="bg-white rounded-none sm:rounded-2xl max-w-4xl w-full h-dvh sm:h-auto sm:max-h-[92vh] overflow-hidden flex flex-col shadow-2xl border-0 sm:border border-slate-200">
              <div className="p-3.5 sm:p-4 bg-gradient-to-r from-emerald-700 to-teal-800 text-white flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2.5">
                  <RotateCcw className="w-5 h-5 text-emerald-200" />
                  <div>
                    <h3 className="font-bold text-sm">Laporan Realisasi Terpasang & Slip Pengembalian (TUG-10)</h3>
                    <p className="text-[11px] text-emerald-100">
                      WO: {realizationWo.noWorkOrder || realizationWo.id} • Pelanggan: {realizationWo.customerName}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setRealizationWo(null)}
                  className="p-1 rounded-lg text-emerald-200 hover:text-white hover:bg-emerald-800 transition cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleSubmitRealization} className="flex-1 overflow-y-auto p-4 space-y-4">
                {realizationWo.returStatus === 'RETUR_DITOLAK' && (
                  <div className="p-3.5 bg-rose-50 border border-rose-300 rounded-xl text-xs text-rose-900 space-y-1">
                    <div className="font-bold flex items-center gap-1.5">
                      <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                      <span>Pengajuan Retur TUG-10 Ditolak oleh Admin Gudang</span>
                    </div>
                    {realizationWo.returRejectionReason && (
                      <p className="text-[11.5px] text-rose-800">
                        <b>Alasan Penolakan:</b> {realizationWo.returRejectionReason}
                      </p>
                    )}
                    <p className="text-[11px] text-rose-700">
                      Perbarui foto bukti / nomor slip / catatan TUG-10 di bawah lalu ajukan ulang ke Pengawas.
                    </p>
                  </div>
                )}

                <div className="p-3.5 bg-indigo-50/90 border border-indigo-200 rounded-xl text-xs text-indigo-950 leading-relaxed flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs">
                  <div className="flex items-start gap-2.5">
                    <Lock className="w-4 h-4 text-indigo-700 shrink-0 mt-0.5" />
                    <div>
                      <div className="font-bold text-indigo-950 flex flex-wrap items-center gap-1.5">
                        <span>Penguncian Penuh Otomatis Berbasis Progres Jasa (Full Auto-Lock)</span>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-indigo-200/80 text-indigo-900">
                          Jasa Sah: {realizationWo.progressJasa ?? 0}%
                        </span>
                      </div>
                      <p className="text-[11px] text-indigo-800 mt-0.5">
                        Seluruh angka <b>Qty Terpasang</b> dan <b>Qty Retur (TUG-10)</b> dihitung otomatis dari realisasi Progres Jasa yang telah disahkan &amp; di-Closeout Pengawas (<b>Read-Only</b>). Apabila terdapat koreksi volume fisik terpasang, minta Pengawas membuka kunci Closeout terlebih dahulu.
                      </p>
                    </div>
                  </div>
                </div>

                {/* MOBILE STACKED LIST (< md) — READ-ONLY AUTO-LOCK */}
                <div className="md:hidden space-y-2.5">
                  {realizationItems.map((it, idx) => {
                    const isFullInstalled = it.qtyInstalled === it.qtyTaken && it.qtyReturned === 0;
                    const hasRetur = it.qtyReturned > 0;
                    return (
                      <div key={idx} className="p-3 rounded-xl border border-slate-200 bg-white space-y-2 shadow-2xs text-xs">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <span className="text-[10px] font-mono text-slate-400">#{idx + 1}</span>
                            <div className="font-bold text-slate-900 leading-snug">{it.material}</div>
                            <div className="text-[10px] text-indigo-700 font-medium mt-0.5">
                              🔗 {it.jasaSourceLabel}
                            </div>
                          </div>
                          {isFullInstalled ? (
                            <span className="text-[10px] px-2 py-0.5 rounded font-bold bg-emerald-100 text-emerald-800 shrink-0">
                              Terpasang Penuh
                            </span>
                          ) : hasRetur ? (
                            <span className="text-[10px] px-2 py-0.5 rounded font-bold bg-amber-100 text-amber-800 shrink-0">
                              Retur {it.qtyReturned} {it.unit}
                            </span>
                          ) : (
                            <span className="text-[10px] px-2 py-0.5 rounded font-medium bg-slate-100 text-slate-600 shrink-0">
                              Nihil
                            </span>
                          )}
                        </div>

                        <div className="grid grid-cols-3 gap-1.5 text-center text-[11px] pt-1">
                          <div className="p-1.5 rounded-lg bg-slate-50 border border-slate-200">
                            <span className="block text-[9.5px] text-slate-500">Diambil (TUG-9)</span>
                            <b className="font-mono text-slate-900">{it.qtyTaken} {it.unit}</b>
                          </div>
                          <div className="p-1.5 rounded-lg bg-emerald-50/70 border border-emerald-200">
                            <span className="block text-[9.5px] text-emerald-800 font-semibold">🔒 Terpasang</span>
                            <b className="font-mono text-emerald-900">{it.qtyInstalled} {it.unit}</b>
                          </div>
                          <div className="p-1.5 rounded-lg bg-rose-50/70 border border-rose-200">
                            <span className="block text-[9.5px] text-rose-800 font-semibold">🔒 Retur TUG-10</span>
                            <b className="font-mono text-rose-900">{it.qtyReturned} {it.unit}</b>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Tabel Rincian Realisasi & Retur (Desktop md+) — READ-ONLY AUTO-LOCK */}
                <div className="hidden md:block border border-slate-200 rounded-xl overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-slate-100 text-slate-700 font-bold text-[11px] border-b border-slate-200">
                      <tr>
                        <th className="py-2.5 px-3">No</th>
                        <th className="py-2.5 px-3">Nama Material &amp; Acuan Progres Jasa</th>
                        <th className="py-2.5 px-3 text-center">Satuan</th>
                        <th className="py-2.5 px-3 text-center">Qty Diambil (TUG-9)</th>
                        <th className="py-2.5 px-3 text-center w-36 bg-emerald-50 text-emerald-800">
                          <span className="inline-flex items-center gap-1 justify-center">
                            <Lock className="w-3 h-3" /> Qty Terpasang
                          </span>
                        </th>
                        <th className="py-2.5 px-3 text-center w-36 bg-rose-50 text-rose-800">
                          <span className="inline-flex items-center gap-1 justify-center">
                            <Lock className="w-3 h-3" /> Qty Retur (TUG-10)
                          </span>
                        </th>
                        <th className="py-2.5 px-3 text-center w-28">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {realizationItems.map((it, idx) => {
                        const isFullInstalled = it.qtyInstalled === it.qtyTaken && it.qtyReturned === 0;
                        const hasRetur = it.qtyReturned > 0;
                        return (
                          <tr key={idx} className="hover:bg-slate-50/70">
                            <td className="py-2.5 px-3 text-center font-mono text-slate-500">{idx + 1}</td>
                            <td className="py-2.5 px-3">
                              <div className="font-semibold text-slate-800">{it.material}</div>
                              <div className="text-[10px] text-indigo-700 font-medium mt-0.5">
                                🔗 {it.jasaSourceLabel}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 text-center text-slate-600">{it.unit}</td>
                            <td className="py-2.5 px-3 text-center font-mono font-bold text-slate-700">
                              {it.qtyTaken}
                            </td>
                            {/* Read-Only Locked Qty Terpasang */}
                            <td className="py-2 px-3 text-center bg-emerald-50/40">
                              <span
                                className="inline-flex items-center justify-center gap-1 min-w-20 px-2.5 py-1 font-mono font-bold rounded-lg border border-emerald-200 text-emerald-900 bg-emerald-50/80 text-xs select-none"
                                title="Terkunci otomatis mengikuti Progres Jasa yang disahkan Pengawas"
                              >
                                <Lock className="w-3 h-3 text-emerald-600 shrink-0" />
                                <span>{it.qtyInstalled}</span>
                              </span>
                            </td>
                            {/* Read-Only Locked Qty Retur */}
                            <td className="py-2 px-3 text-center bg-rose-50/40">
                              <span
                                className={`inline-flex items-center justify-center gap-1 min-w-20 px-2.5 py-1 font-mono font-bold rounded-lg border text-xs select-none ${
                                  hasRetur
                                    ? 'border-rose-300 text-rose-900 bg-rose-100/80'
                                    : 'border-slate-200 text-slate-500 bg-slate-100/80'
                                }`}
                                title="Otomatis: Qty Diambil (TUG-9) dikurangi Qty Terpasang"
                              >
                                <Lock className={`w-3 h-3 shrink-0 ${hasRetur ? 'text-rose-600' : 'text-slate-400'}`} />
                                <span>{it.qtyReturned}</span>
                              </span>
                            </td>
                            {/* Status Badge */}
                            <td className="py-2.5 px-3 text-center whitespace-nowrap">
                              {isFullInstalled ? (
                                <span className="text-[10px] px-2 py-0.5 rounded font-bold bg-emerald-100 text-emerald-800">
                                  Terpasang Penuh
                                </span>
                              ) : hasRetur ? (
                                <span className="text-[10px] px-2 py-0.5 rounded font-bold bg-amber-100 text-amber-800">
                                  Retur {it.qtyReturned} {it.unit}
                                </span>
                              ) : (
                                <span className="text-[10px] px-2 py-0.5 rounded font-medium bg-slate-100 text-slate-600">
                                  Selisih
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Seksi Dokumen TUG-10: Hanya aktif bila ada material yang diretur (hasAnyRetur) */}
                {hasAnyRetur ? (
                  <div className="p-4 bg-amber-50/70 border border-amber-300 rounded-xl space-y-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-200 pb-2.5">
                      <div className="flex items-center gap-2">
                        <FileText className="w-4 h-4 text-amber-700" />
                        <span className="text-xs font-extrabold text-amber-950 uppercase tracking-wide">
                          Formulir Dokumen Pengembalian Material (Slip Retur TUG-10)
                        </span>
                      </div>
                      <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-200/80 text-amber-950">
                        {returnedItems.length} Jenis Material • Total {totalReturUnits} Unit/Mtr Diretur
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-bold text-slate-800 mb-1">
                          Nomor Slip Retur (TUG-10) <span className="text-rose-600">*</span>
                        </label>
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            required={hasAnyRetur}
                            value={slipReturNumberInput}
                            onChange={(e) => setSlipReturNumberInput(e.target.value)}
                            placeholder="Contoh: TUG10-00125/RETUR-PLN/2026"
                            className="flex-1 px-3 py-2 text-xs font-mono font-bold bg-white border border-amber-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-600"
                          />
                          <button
                            type="button"
                            onClick={() => setSlipReturNumberInput(generateTug10Number())}
                            className="px-2.5 py-2 text-[11px] font-bold bg-white hover:bg-amber-100 text-amber-900 border border-amber-300 rounded-lg cursor-pointer whitespace-nowrap"
                            title="Generate Nomor TUG-10 Otomatis"
                          >
                            Auto No.
                          </button>
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-slate-800 mb-1">
                          Tanggal Pengembalian ke Gudang <span className="text-rose-600">*</span>
                        </label>
                        <input
                          type="date"
                          required={hasAnyRetur}
                          value={slipReturDateInput}
                          onChange={(e) => setSlipReturDateInput(e.target.value)}
                          className="w-full px-3 py-2 text-xs font-semibold bg-white border border-amber-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-600"
                        />
                      </div>
                    </div>

                    {/* Upload Foto Bukti TUG-10 & Fisik Material Sisa */}
                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                        <label className="block text-xs font-bold text-slate-800">
                          Foto Bukti Dokumen TUG-10 & Fisik Material Sisa ({slipReturPhotosInput.length} Foto)
                        </label>
                        <div className="flex items-center gap-1.5">
                          <label className="px-2.5 py-1 bg-white hover:bg-amber-100 text-amber-900 border border-amber-300 rounded-lg text-[11px] font-bold cursor-pointer inline-flex items-center gap-1">
                            <Upload className="w-3 h-3" />
                            <span>Pilih Foto</span>
                            <input
                              type="file"
                              accept="image/*"
                              multiple
                              onChange={handleFileSelectTug10}
                              className="hidden"
                            />
                          </label>
                          <button
                            type="button"
                            onClick={handleMockAddTug10Photo}
                            className="px-2.5 py-1 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-[11px] font-bold cursor-pointer"
                          >
                            + Contoh Foto Bukti
                          </button>
                        </div>
                      </div>

                      {slipReturPhotosInput.length > 0 ? (
                        <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                          {slipReturPhotosInput.map((url, i) => (
                            <div key={i} className="relative group rounded-lg overflow-hidden border border-amber-300 aspect-video bg-white">
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img src={url} alt={`TUG-10 #${i + 1}`} className="w-full h-full object-cover" />
                              <button
                                type="button"
                                onClick={() => handleRemoveTug10Photo(i)}
                                className="absolute top-1 right-1 p-1 rounded-full bg-rose-600 text-white opacity-90 hover:opacity-100 cursor-pointer"
                                title="Hapus foto"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="text-[11px] text-amber-800 italic bg-white/70 border border-dashed border-amber-300 rounded-lg p-2.5 text-center">
                          Unggah foto formulir TUG-10 dan kondisi fisik material sisa untuk diperiksa Admin Gudang di menu Mutasi (Barang Masuk).
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="p-3 bg-emerald-50/80 border border-emerald-200 rounded-xl flex items-center gap-2 text-xs text-emerald-900 font-semibold">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>
                      Seluruh material TUG-9 habis terpasang 100% di lokasi konstruksi (Nihil Retur). Tidak diperlukan dokumen TUG-10.
                    </span>
                  </div>
                )}

                {/* Catatan Realisasi Vendor */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Catatan Realisasi / Alasan Pengembalian ke Gudang:
                  </label>
                  <textarea
                    rows={2}
                    value={vendorRealizationNote}
                    onChange={(e) => setVendorRealizationNote(e.target.value)}
                    placeholder="Contoh: Sisa potongan kabel 15 meter tidak terpakai telah diserahkan kembali ke gudang UP3 bersama berkas TUG-10..."
                    className="w-full p-2 border border-slate-300 rounded-lg text-xs focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600"
                  />
                </div>

                <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setRealizationWo(null)}
                    className="px-4 py-2 border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 rounded-lg text-xs font-semibold cursor-pointer"
                  >
                    {isRealizationLocked ? 'Tutup' : 'Batal'}
                  </button>
                  {isRealizationLocked ? (
                    <span className="px-3.5 py-2 bg-slate-200 text-slate-700 rounded-lg text-xs font-bold inline-flex items-center gap-1.5">
                      <Lock className="w-3.5 h-3.5" />
                      <span>
                        {realizationWo.returStatus === 'RETUR_DISETUJUI'
                          ? 'Retur TUG-10 Telah Disetujui Gudang (Terkunci)'
                          : 'Realisasi & TUG-10 Telah Disahkan Pengawas (Terkunci)'}
                      </span>
                    </span>
                  ) : (
                    <button
                      type="submit"
                      className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-2xs"
                    >
                      <Check className="w-4 h-4" />
                      <span>
                        {hasAnyRetur
                          ? 'Simpan & Ajukan Slip Retur TUG-10 ke Pengawas'
                          : 'Simpan Konfirmasi Terpasang 100%'}
                      </span>
                    </button>
                  )}
                </div>
              </form>
            </div>
          </div>
        );
      })()}

      {/* ========================================================================= */}
      {/* MODAL 4: LIHAT DOKUMEN SURAT JALAN & BUKTI PENERIMAAN MATERIAL             */}
      {/* ========================================================================= */}
      {viewSjPhotoWo && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 backdrop-blur-sm">
          <div className="bg-white rounded-none sm:rounded-2xl max-w-4xl w-full h-dvh sm:h-auto sm:max-h-[92vh] overflow-hidden shadow-2xl border-0 sm:border border-slate-100 flex flex-col">

            {(() => {
              const woTxForRekap = vendorPickupTransactions.filter((t) => t.woId === viewSjPhotoWo.id);
              const rawSjList: NonNullable<WorkOrderRecord['suratJalanList']> =
                viewSjPhotoWo.suratJalanList && viewSjPhotoWo.suratJalanList.length > 0
                  ? viewSjPhotoWo.suratJalanList
                  : woTxForRekap.length > 0
                  ? woTxForRekap.map((tx) => ({
                      suratJalanNumber: tx.suratJalanNumber,
                      suratJalanDate: tx.date,
                      giNumber: tx.giNumber,
                      reservationNumber: tx.reservationNumber,
                      photos: tx.suratJalanPhotos || [],
                      notes: tx.notes,
                      items: (tx.items || []).map((it) => ({
                        material: it.material,
                        qtyTaken: it.qtyTakenCurrent,
                      })),
                    }))
                  : viewSjPhotoWo.suratJalanNumber
                  ? [
                      {
                        suratJalanNumber: viewSjPhotoWo.suratJalanNumber,
                        suratJalanDate: viewSjPhotoWo.suratJalanDate || '',
                        giNumber: viewSjPhotoWo.giNumber,
                        reservationNumber: viewSjPhotoWo.reservationNumber,
                        photos:
                          viewSjPhotoWo.suratJalanPhotos ||
                          (viewSjPhotoWo.suratJalanPhoto ? [viewSjPhotoWo.suratJalanPhoto] : []),
                        notes: viewSjPhotoWo.vendorReceiptNotes,
                      },
                    ]
                  : [];

              // Deduplikasi berdasarkan suratJalanNumber agar rapi
              const seenSj = new Set<string>();
              const allSjRecords = rawSjList.filter((r) => {
                if (!r.suratJalanNumber || seenSj.has(r.suratJalanNumber)) return false;
                seenSj.add(r.suratJalanNumber);
                return true;
              });

              const activeSj = allSjRecords[selectedSjIndex] || allSjRecords[0];
              const activeChannelModal = activeSj ? getSjChannel(viewSjPhotoWo, activeSj) : 'SAP';
              const isNonSap = activeChannelModal === 'NON_SAP';
              const isRekapMode = viewSjMode === 'REKAP';

              const getSjItemQty = (
                rec: NonNullable<WorkOrderRecord['suratJalanList']>[number] | undefined,
                matName: string
              ) => {
                if (!rec) return 0;
                const tx = vendorPickupTransactions.find(
                  (t) => t.woId === viewSjPhotoWo.id && t.suratJalanNumber === rec.suratJalanNumber
                );
                const recItems =
                  rec.items && rec.items.length > 0
                    ? rec.items
                    : tx?.items?.map((it) => ({ material: it.material, qtyTaken: it.qtyTakenCurrent })) || [];
                const found = recItems.find((it) => it.material === matName);
                return found ? found.qtyTaken : 0;
              };

              const rekapRows = (viewSjPhotoWo.materials || [])
                .map((m, idx) => {
                  const req = m.qtyAllocated || m.qtyReksis || 1;
                  const qtyRes =
                    m.qtyReserved !== undefined
                      ? m.qtyReserved
                      : (m.qtyReservedSap || 0) + (m.qtyReservedNonSap || 0) || req;

                  const perSjBreakdown = allSjRecords
                    .map((rec, sjIdx) => ({
                      sjIdx,
                      seq: sjIdx + 1,
                      sjNo: rec.suratJalanNumber,
                      channel: getSjChannel(viewSjPhotoWo, rec),
                      qty: getSjItemQty(rec, m.material),
                    }))
                    .filter((b) => b.qty > 0);

                  const sumFromSj = perSjBreakdown.reduce((s, b) => s + b.qty, 0);
                  const totalTaken = (m.qtyTaken || 0) > 0 ? (m.qtyTaken || 0) : sumFromSj;
                  const sisa = Math.max(0, qtyRes - totalTaken);

                  return {
                    no: idx + 1,
                    kode: m.kode || '—',
                    material: m.material,
                    unit: m.unit || 'bh',
                    req,
                    qtyRes,
                    totalTaken,
                    sisa,
                    perSjBreakdown,
                  };
                })
                .filter((r) => r.totalTaken > 0 || r.qtyRes > 0);

              const matchedTx = vendorPickupTransactions.find(
                (tx) => tx.woId === viewSjPhotoWo.id && tx.suratJalanNumber === activeSj?.suratJalanNumber
              );

              const itemsToShow: { material: string; qtyTaken: number }[] =
                activeSj?.items && activeSj.items.length > 0
                  ? activeSj.items
                  : matchedTx?.items && matchedTx.items.length > 0
                  ? matchedTx.items.map((it) => ({ material: it.material, qtyTaken: it.qtyTakenCurrent }))
                  : [];

              const cleanPhotos = (arr?: string[]) =>
                (arr || []).filter((u) => Boolean(u) && !u.includes('photo-1586528116311-ad8dd3c8310d'));

              // Kumpulan seluruh foto SJ & Bukti Penerimaan untuk mode Rekap
              const allCombinedSjPhotos = allSjRecords.flatMap((rec, idx) => {
                const tx = vendorPickupTransactions.find(
                  (t) => t.woId === viewSjPhotoWo.id && t.suratJalanNumber === rec.suratJalanNumber
                );
                const urls = cleanPhotos(rec.photos?.length ? rec.photos : tx?.suratJalanPhotos);
                return urls.map((url) => ({
                  url,
                  label: `SJ #${idx + 1} (${rec.suratJalanNumber})`,
                }));
              });

              return (
                <>
                  {/* ── HEADER ── */}
                  <div className={`px-4 sm:px-5 py-3.5 sm:py-4 flex items-center justify-between gap-2 shrink-0 ${
                    isRekapMode
                      ? 'bg-gradient-to-r from-emerald-700 to-teal-800'
                      : isNonSap 
                      ? 'bg-gradient-to-r from-indigo-700 to-purple-800' 
                      : 'bg-gradient-to-r from-blue-600 to-blue-700'
                  }`}>
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-8 h-8 rounded-lg bg-white/20 flex items-center justify-center shrink-0">
                        <FileCheck2 className="w-4 h-4 text-white" />
                      </div>
                      <div className="min-w-0">
                        <p className={`text-[10px] font-bold uppercase tracking-wide ${
                          isRekapMode ? 'text-emerald-200' : isNonSap ? 'text-indigo-200' : 'text-blue-200'
                        }`}>
                          {isRekapMode
                            ? `Detail Rekapan Surat Jalan Vendor (${allSjRecords.length} Surat Jalan)`
                            : `Rincian Surat Jalan #${selectedSjIndex + 1} ${isNonSap ? '• Non-SAP (Pabrikan / Tiang)' : '• SAP (Gudang PLN)'}`}
                        </p>
                        <p className="text-xs sm:text-sm font-bold text-white truncate font-mono">
                          {isRekapMode
                            ? `${viewSjPhotoWo.noWorkOrder || viewSjPhotoWo.id} — ${viewSjPhotoWo.customerName}`
                            : (activeSj?.suratJalanNumber || viewSjPhotoWo.suratJalanNumber || '-')}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setViewSjPhotoWo(null)}
                      className="w-7 h-7 rounded-lg bg-white/10 hover:bg-white/25 flex items-center justify-center text-white/80 hover:text-white transition cursor-pointer shrink-0"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  {/* ── TAB SWITCHER: REKAP SEMUA SJ vs PER SURAT JALAN ── */}
                  <div className="px-4 sm:px-5 py-2.5 bg-slate-100/90 border-b border-slate-200 flex items-center gap-1.5 overflow-x-auto shrink-0">
                    <button
                      type="button"
                      onClick={() => setViewSjMode('REKAP')}
                      className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition flex items-center gap-1.5 whitespace-nowrap cursor-pointer border ${
                        isRekapMode
                          ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                          : 'bg-white text-slate-700 border-slate-200 hover:border-emerald-400 hover:text-emerald-700'
                      }`}
                    >
                      <Layers className="w-3.5 h-3.5" />
                      <span>Rekap Semua SJ ({allSjRecords.length})</span>
                    </button>

                    {allSjRecords.map((s, idx) => {
                      const ch = getSjChannel(viewSjPhotoWo, s);
                      const isActive = !isRekapMode && selectedSjIndex === idx;
                      return (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => {
                            setSelectedSjIndex(idx);
                            setViewSjMode('SINGLE');
                          }}
                          className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition flex items-center gap-1.5 whitespace-nowrap cursor-pointer border ${
                            isActive
                              ? ch === 'NON_SAP'
                                ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                                : 'bg-blue-600 text-white border-blue-600 shadow-xs'
                              : 'bg-white text-slate-600 border-slate-200 hover:border-blue-300 hover:text-blue-700'
                          }`}
                        >
                          <FileCheck2 className="w-3.5 h-3.5" />
                          <span>SJ #{idx + 1}</span>
                          <span className="font-mono opacity-85 text-[10px]">{s.suratJalanNumber}</span>
                        </button>
                      );
                    })}
                  </div>

                  {/* ── METADATA CARDS ── */}
                  {isRekapMode ? (
                    <div className="px-4 sm:px-5 py-3 bg-white border-b border-slate-100 grid grid-cols-2 sm:grid-cols-4 gap-3 shrink-0">
                      <div className="flex flex-col gap-0.5">
                        <span className="text-[10px] text-slate-400 font-medium uppercase tracking-wide">Vendor Pelaksana</span>
                        <span className="text-xs font-bold text-slate-800 leading-tight truncate" title={viewSjPhotoWo.vendor}>
                          {viewSjPhotoWo.vendor || '—'}
                        </span>
                      </div>
                      <div className="flex flex-col gap-0.5">
                        <span className="text-[10px] text-slate-400 font-medium uppercase tracking-wide">Total Surat Jalan</span>
                        <span className="text-xs font-bold text-blue-700">
                          {allSjRecords.length} Dokumen TUG-9
                        </span>
                      </div>
                      <div className="flex flex-col gap-0.5">
                        <span className="text-[10px] text-slate-400 font-medium uppercase tracking-wide">No. Reservasi SAP / Non-SAP</span>
                        <span className="text-[11px] font-semibold font-mono text-slate-700 truncate">
                          {viewSjPhotoWo.reservationNumber || '—'}{viewSjPhotoWo.reservationNumberNonStock ? ` / ${viewSjPhotoWo.reservationNumberNonStock}` : ''}
                        </span>
                      </div>
                      <div className="flex flex-col gap-0.5">
                        <span className="text-[10px] text-slate-400 font-medium uppercase tracking-wide">Status Verifikasi Pengawas</span>
                        <span className="text-xs font-bold text-emerald-700 truncate">
                          {viewSjPhotoWo.sjVerificationStatus === 'SESUAI' ? '✓ TUG-9 Disahkan Pengawas' : '⏳ Menunggu Verifikasi'}
                        </span>
                      </div>
                    </div>
                  ) : (
                    <div className="px-4 sm:px-5 py-3 bg-white border-b border-slate-100 grid grid-cols-2 sm:grid-cols-3 gap-3 shrink-0">
                      <div className="flex flex-col gap-0.5">
                        <span className="text-[10px] text-slate-400 font-medium uppercase tracking-wide">Vendor Pelaksana</span>
                        <span className="text-xs font-semibold text-slate-800 leading-tight truncate" title={viewSjPhotoWo.vendor}>
                          {viewSjPhotoWo.vendor || '—'}
                        </span>
                      </div>
                      <div className="flex flex-col gap-0.5">
                        <span className="text-[10px] text-slate-400 font-medium uppercase tracking-wide">No. Surat Jalan</span>
                        <span className="text-xs font-semibold font-mono text-blue-700 truncate">
                          {activeSj?.suratJalanNumber || '—'}
                        </span>
                      </div>
                      <div className="flex flex-col gap-0.5">
                        <span className="text-[10px] text-slate-400 font-medium uppercase tracking-wide">No. Reservasi</span>
                        <span className="text-xs font-semibold font-mono text-slate-700 truncate">
                          {activeSj?.reservationNumber || (isNonSap ? viewSjPhotoWo.reservationNumberNonStock : viewSjPhotoWo.reservationNumber) || '—'}
                        </span>
                      </div>
                      <div className="flex flex-col gap-0.5">
                        <span className="text-[10px] text-slate-400 font-medium uppercase tracking-wide">No. GI (Goods Issue)</span>
                        <span className="text-xs font-semibold font-mono text-slate-700 truncate">
                          {activeSj?.giNumber || viewSjPhotoWo.giNumber || '—'}
                        </span>
                      </div>
                      <div className="flex flex-col gap-0.5">
                        <span className="text-[10px] text-slate-400 font-medium uppercase tracking-wide">Tgl Pengambilan</span>
                        <span className="text-xs font-semibold text-slate-700 truncate">
                          {activeSj?.suratJalanDate || viewSjPhotoWo.suratJalanDate || '—'}
                        </span>
                      </div>
                    </div>
                  )}

                  {/* ── BODY ── */}
                  <div className="p-4 sm:p-5 overflow-y-auto space-y-5 flex-1">
                    {/* Daftar Ringkas Dokumen Surat Jalan (Khusus Mode Rekap) */}
                    {isRekapMode && allSjRecords.length > 0 && (
                      <div>
                        <div className="flex items-center justify-between mb-2.5">
                          <span className="text-xs font-bold text-slate-800 uppercase tracking-wide flex items-center gap-1.5">
                            <FileText className="w-3.5 h-3.5 text-emerald-600" />
                            <span>Daftar Dokumen Surat Jalan Vendor ({allSjRecords.length} SJ)</span>
                          </span>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          {allSjRecords.map((rec, idx) => {
                            const ch = getSjChannel(viewSjPhotoWo, rec);
                            const tx = vendorPickupTransactions.find(
                              (t) => t.woId === viewSjPhotoWo.id && t.suratJalanNumber === rec.suratJalanNumber
                            );
                            const recPhotos = cleanPhotos(rec.photos?.length ? rec.photos : tx?.suratJalanPhotos);
                            const itemCount =
                              rec.items && rec.items.length > 0
                                ? rec.items.filter((i) => i.qtyTaken > 0).length
                                : (tx?.items || []).filter((i) => i.qtyTakenCurrent > 0).length;

                            return (
                              <div
                                key={idx}
                                className="p-3 rounded-xl border border-slate-200 bg-slate-50/70 hover:bg-white hover:border-emerald-300 transition flex items-center justify-between gap-2 shadow-2xs"
                              >
                                <div className="min-w-0 space-y-0.5">
                                  <div className="flex items-center gap-1.5">
                                    <span className={`px-1.5 py-0.2 rounded text-[9.5px] font-bold ${
                                      ch === 'NON_SAP'
                                        ? 'bg-indigo-100 text-indigo-800 border border-indigo-200'
                                        : 'bg-blue-100 text-blue-800 border border-blue-200'
                                    }`}>
                                      SJ #{idx + 1} • {ch === 'NON_SAP' ? 'Non-SAP' : 'SAP'}
                                    </span>
                                    <span className="text-[10px] text-slate-400">
                                      {rec.suratJalanDate || tx?.date || viewSjPhotoWo.suratJalanDate || '—'}
                                    </span>
                                  </div>
                                  <div className="font-mono font-bold text-xs text-slate-900 truncate" title={rec.suratJalanNumber}>
                                    {rec.suratJalanNumber}
                                  </div>
                                  <div className="text-[10.5px] text-slate-500">
                                    {itemCount > 0 ? `${itemCount} jenis material` : 'Dokumen SJ'} • {recPhotos.length} foto
                                    {(rec.giNumber || viewSjPhotoWo.giNumber) ? ` • GI: ${rec.giNumber || viewSjPhotoWo.giNumber}` : ''}
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedSjIndex(idx);
                                    setViewSjMode('SINGLE');
                                  }}
                                  className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-emerald-50 text-emerald-700 border border-slate-200 hover:border-emerald-300 text-[11px] font-bold shrink-0 cursor-pointer transition"
                                >
                                  Buka SJ ›
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Seksi Material */}
                    <div>
                      <div className="flex items-center justify-between mb-3">
                        <div className="flex items-center gap-2">
                          <div className="w-6 h-6 rounded-md bg-blue-50 flex items-center justify-center">
                            <Boxes className="w-3.5 h-3.5 text-blue-600" />
                          </div>
                          <span className="text-sm font-bold text-slate-800">
                            {isRekapMode
                              ? 'Rekapan Pengambilan Material per Surat Jalan'
                              : `Daftar Material pada Surat Jalan #${selectedSjIndex + 1}`}
                          </span>
                        </div>
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-blue-50 text-blue-700 border border-blue-100 text-[11px] font-bold">
                          {isRekapMode
                            ? `${rekapRows.length} Item`
                            : `${itemsToShow.filter((it: { material: string; qtyTaken: number }) => it.qtyTaken > 0).length} Item`}
                        </span>
                      </div>

                      {isRekapMode ? (
                        <div className="rounded-xl overflow-x-auto border border-slate-200">
                          <table className="w-full text-xs">
                            <thead>
                              <tr className="bg-slate-50 border-b border-slate-200">
                                <th className="py-2.5 px-2.5 text-center text-[10px] font-bold text-slate-500 uppercase tracking-wide w-10">No</th>
                                <th className="py-2.5 px-2.5 text-center text-[10px] font-bold text-slate-500 uppercase tracking-wide w-24">No. Material</th>
                                <th className="py-2.5 px-3 text-left text-[10px] font-bold text-slate-500 uppercase tracking-wide">Nama Material</th>
                                <th className="py-2.5 px-2.5 text-center text-[10px] font-bold text-slate-500 uppercase tracking-wide w-24">Kebutuhan WO</th>
                                <th className="py-2.5 px-2.5 text-center text-[10px] font-bold text-blue-700 bg-blue-50/60 uppercase tracking-wide w-24">Qty Reservasi</th>
                                <th className="py-2.5 px-3 text-center text-[10px] font-bold text-emerald-800 bg-emerald-50/60 uppercase tracking-wide min-w-[140px]">Diambil Vendor (Per SJ)</th>
                                <th className="py-2.5 px-2.5 text-center text-[10px] font-bold text-amber-800 bg-amber-50/60 uppercase tracking-wide w-24">Status</th>
                              </tr>
                            </thead>
                            <tbody>
                              {rekapRows.map((r, i) => (
                                <tr key={i} className="border-b border-slate-100 last:border-0 hover:bg-slate-50 transition-colors">
                                  <td className="py-2.5 px-2.5 text-center text-slate-400 font-mono">{r.no}</td>
                                  <td className="py-2.5 px-2.5 text-center font-mono font-semibold text-slate-700">{r.kode}</td>
                                  <td className="py-2.5 px-3 font-medium text-slate-800">{r.material}</td>
                                  <td className="py-2.5 px-2.5 text-center font-semibold text-slate-600 bg-slate-50/60 font-mono whitespace-nowrap">
                                    {r.req} <span className="text-[10px] font-sans text-slate-400">{r.unit}</span>
                                  </td>
                                  <td className="py-2.5 px-2.5 text-center font-bold text-blue-700 bg-blue-50/30 font-mono whitespace-nowrap">
                                    {r.qtyRes} <span className="text-[10px] font-sans text-blue-500">{r.unit}</span>
                                  </td>
                                  <td className="py-2.5 px-3 text-center bg-emerald-50/30">
                                    <div className="font-extrabold text-emerald-800 font-mono">
                                      {r.totalTaken} <span className="text-[10px] font-sans font-semibold text-emerald-600">{r.unit}</span>
                                    </div>
                                    {r.perSjBreakdown.length > 0 && (
                                      <div className="flex flex-wrap justify-center gap-1 mt-1">
                                        {r.perSjBreakdown.map((b) => (
                                          <button
                                            key={b.sjNo}
                                            type="button"
                                            onClick={() => {
                                              setSelectedSjIndex(b.sjIdx);
                                              setViewSjMode('SINGLE');
                                            }}
                                            title={`Klik untuk lihat rincian ${b.sjNo}`}
                                            className="px-1.5 py-0.2 rounded bg-white border border-slate-300 hover:border-blue-400 text-[9.5px] font-mono text-slate-700 cursor-pointer"
                                          >
                                            SJ #{b.seq}: <b>{b.qty}</b>
                                          </button>
                                        ))}
                                      </div>
                                    )}
                                  </td>
                                  <td className="py-2.5 px-2.5 text-center whitespace-nowrap bg-amber-50/20">
                                    {r.sisa === 0 ? (
                                      <span className="inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
                                        ✓ Terambil Penuh
                                      </span>
                                    ) : (
                                      <span className="font-mono font-bold text-amber-800">
                                        Sisa {r.sisa} {r.unit}
                                      </span>
                                    )}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      ) : (() => {
                        const renderTable = (rows: { no: number; material: string; unit: string; req: number | string; qty: number }[]) => (
                          <div className="rounded-xl overflow-hidden border border-slate-200">
                            <table className="w-full text-xs">
                              <thead>
                                <tr className="bg-slate-50 border-b border-slate-200">
                                  <th className="py-2.5 px-3 text-center text-[10px] font-bold text-slate-500 uppercase tracking-wide w-10">No</th>
                                  <th className="py-2.5 px-3 text-left text-[10px] font-bold text-slate-500 uppercase tracking-wide">Nama Material</th>
                                  <th className="py-2.5 px-3 text-center text-[10px] font-bold text-slate-500 uppercase tracking-wide w-16">Sat</th>
                                  <th className="py-2.5 px-3 text-center text-[10px] font-bold text-slate-500 uppercase tracking-wide w-24">Kebutuhan WO</th>
                                  <th className="py-2.5 px-3 text-center text-[10px] font-bold text-blue-600 uppercase tracking-wide w-24">Qty Diambil</th>
                                </tr>
                              </thead>
                              <tbody>
                                {rows.map((r, i) => (
                                  <tr key={i} className={`border-b border-slate-100 last:border-0 transition-colors ${r.qty > 0 ? 'hover:bg-slate-50' : 'opacity-40 hover:bg-slate-50'}`}>
                                    <td className="py-2.5 px-3 text-center text-slate-400">{r.no}</td>
                                    <td className="py-2.5 px-3 font-medium text-slate-800">{r.material}</td>
                                    <td className="py-2.5 px-3 text-center text-slate-500">{r.unit}</td>
                                    <td className="py-2.5 px-3 text-center font-semibold text-slate-600 bg-slate-50/60">{r.req}</td>
                                    <td className="py-2.5 px-3 text-center font-bold text-blue-700 bg-blue-50/40">{r.qty}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        );

                        if (itemsToShow.length === 0) {
                          const isTiangMat = (m: WoMaterialItem) =>
                            (m.kategori || '').toUpperCase().includes('TIANG') ||
                            m.material.toLowerCase().includes('pole;concrete') ||
                            m.material.toLowerCase().startsWith('tiang beton') ||
                            (m.material.toLowerCase().includes('tiang') && !m.material.toLowerCase().includes('serandang')) ||
                            (m.kode && m.kode.toLowerCase().includes('tng'));

                          const fallbackMats = (viewSjPhotoWo.materials || []).filter((m) => {
                            const isTiang = isTiangMat(m);
                            if (isNonSap) {
                              const qty = m.qtyTakenNonSap !== undefined ? m.qtyTakenNonSap : (isTiang ? (m.qtyTaken || 0) : 0);
                              return isTiang && qty > 0;
                            } else {
                              const qty = m.qtyTakenSap !== undefined ? m.qtyTakenSap : (!isTiang ? (m.qtyTaken || 0) : 0);
                              return !isTiang && qty > 0;
                            }
                          });

                          if (fallbackMats.length === 0) {
                            return (
                              <div className="py-8 text-center text-slate-400 text-xs bg-slate-50 rounded-xl border border-dashed border-slate-200">
                                <Boxes className="w-6 h-6 mx-auto mb-2 opacity-30" />
                                Tidak ada data rincian material pada dokumen ini.
                              </div>
                            );
                          }
                          return renderTable(fallbackMats.map((m, i) => {
                            const isTiang = isTiangMat(m);
                            const takenQty = isNonSap
                              ? (m.qtyTakenNonSap !== undefined ? m.qtyTakenNonSap : (isTiang ? (m.qtyTaken || 0) : 0))
                              : (m.qtyTakenSap !== undefined ? m.qtyTakenSap : (!isTiang ? (m.qtyTaken || 0) : 0));
                            return {
                              no: i + 1,
                              material: m.material,
                              unit: m.unit || 'bh',
                              req: isNonSap
                                ? (m.qtyReservedNonSap !== undefined ? m.qtyReservedNonSap : (isTiang ? (m.qtyReserved || 0) : 0))
                                : (m.qtyReservedSap !== undefined ? m.qtyReservedSap : (!isTiang ? (m.qtyReserved || 0) : 0)),
                              qty: takenQty,
                            };
                          }));
                        }

                        return renderTable(itemsToShow.map((it: { material: string; qtyTaken: number }, i: number) => {
                          const origMat = (viewSjPhotoWo.materials || []).find((m) => m.material === it.material);
                          return {
                            no: i + 1,
                            material: it.material,
                            unit: origMat?.unit || 'bh',
                            req: origMat ? (origMat.qtyAllocated || origMat.qtyReksis || 1) : '-',
                            qty: it.qtyTaken,
                          };
                        }));
                      })()}
                    </div>

                    {/* Seksi 1: Berkas Surat Jalan */}
                    {(() => {
                      const singleList = activeSj
                        ? cleanPhotos(activeSj.photos?.length ? activeSj.photos : matchedTx?.suratJalanPhotos)
                        : cleanPhotos(
                            viewSjPhotoWo.suratJalanPhotos && viewSjPhotoWo.suratJalanPhotos.length > 0
                              ? viewSjPhotoWo.suratJalanPhotos
                              : (viewSjPhotoWo.suratJalanPhoto ? [viewSjPhotoWo.suratJalanPhoto] : [])
                          );
                      const photoEntries = isRekapMode
                        ? allCombinedSjPhotos
                        : singleList.map((url, idx) => ({ url, label: `SJ #${idx + 1}` }));

                      return (
                        <div className="border-t border-slate-100 pt-4">
                          <div className="flex items-center justify-between mb-3">
                            <div className="flex items-center gap-2">
                              <div className="w-6 h-6 rounded-md bg-emerald-50 flex items-center justify-center">
                                <FileCheck2 className="w-3.5 h-3.5 text-emerald-600" />
                              </div>
                              <span className="text-sm font-bold text-slate-800">
                                {isRekapMode ? 'Seluruh Berkas Foto Surat Jalan' : 'Berkas Surat Jalan'}
                              </span>
                              {!isRekapMode && (
                                <span className="text-[10px] text-slate-400 font-mono">({activeSj?.suratJalanNumber || 'Gudang'})</span>
                              )}
                            </div>
                            <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${photoEntries.length > 0 ? 'text-emerald-700 bg-emerald-50 border-emerald-100' : 'text-slate-400 bg-slate-50 border-slate-100'}`}>
                              {photoEntries.length} File
                            </span>
                          </div>
                          {photoEntries.length === 0 ? (
                            <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 py-5 text-center">
                              <FileCheck2 className="w-5 h-5 mx-auto mb-1.5 text-slate-300" />
                              <p className="text-xs text-slate-400">Belum ada foto surat jalan yang diunggah.</p>
                            </div>
                          ) : (
                            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                              {photoEntries.map((entry, idx) => (
                                <div
                                  key={idx}
                                  className="relative group rounded-xl overflow-hidden border border-slate-200 bg-slate-100 aspect-4/3 cursor-pointer hover:shadow-md hover:border-blue-300 transition"
                                  onClick={() => setFullscreenImage({ title: entry.label, url: entry.url })}
                                >
                                  <img src={entry.url} alt={entry.label} className="w-full h-full object-cover" />
                                  <span className="absolute bottom-1.5 left-1.5 bg-black/65 backdrop-blur-sm text-white text-[9px] font-mono px-1.5 py-0.5 rounded-md truncate max-w-[90%]">
                                    {entry.label}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })()}

                    {/* Seksi 2: Foto Bukti Penerimaan Material */}
                    {(() => {
                      const cleanPhotos = (arr?: string[]) =>
                        (arr || []).filter((u) => Boolean(u) && !u.includes('photo-1586528116311-ad8dd3c8310d'));
                      const list = activeSj && activeSj.receiptPhotos !== undefined
                        ? cleanPhotos(activeSj.receiptPhotos)
                        : cleanPhotos(viewSjPhotoWo.receiptPhotos);
                      return (
                        <div className="border-t border-slate-100 pt-4">
                          <div className="flex items-center justify-between mb-3">
                            <div className="flex items-center gap-2">
                              <div className="w-6 h-6 rounded-md bg-blue-50 flex items-center justify-center">
                                <Package className="w-3.5 h-3.5 text-blue-600" />
                              </div>
                              <span className="text-sm font-bold text-slate-800">Foto Bukti Penerimaan Material di Gudang</span>
                            </div>
                            <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${list.length > 0 ? 'text-blue-700 bg-blue-50 border-blue-100' : 'text-slate-400 bg-slate-50 border-slate-100'}`}>
                              {list.length} File
                            </span>
                          </div>
                          {list.length === 0 ? (
                            <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 py-5 text-center">
                              <Package className="w-5 h-5 mx-auto mb-1.5 text-slate-300" />
                              <p className="text-xs text-slate-400">Belum ada foto bukti penerimaan yang diunggah.</p>
                            </div>
                          ) : (
                            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                              {list.map((url, idx) => (
                                <div
                                  key={idx}
                                  className="relative group rounded-xl overflow-hidden border border-slate-200 bg-slate-100 aspect-4/3 cursor-pointer hover:shadow-md hover:border-blue-300 transition"
                                  onClick={() => setFullscreenImage({ title: `Bukti Penerimaan Material (File #${idx + 1})`, url })}
                                >
                                  <img src={url} alt={`Bukti Penerimaan ${idx + 1}`} className="w-full h-full object-cover" />
                                  <span className="absolute bottom-1.5 left-1.5 bg-black/60 backdrop-blur-sm text-white text-[9px] font-mono px-1.5 py-0.5 rounded-md">
                                    Bukti #{idx + 1}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })()}
                  </div>

                  {/* ── FOOTER ── */}
                  <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between shrink-0">
                    <span className="text-[11px] text-slate-400 font-mono truncate">
                      {activeSj?.suratJalanNumber || viewSjPhotoWo.suratJalanNumber || '—'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setViewSjPhotoWo(null)}
                      className="px-5 py-2 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-lg text-xs font-semibold transition cursor-pointer"
                    >
                      Tutup
                    </button>
                  </div>
                </>
              );
            })()}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 6: UPDATE PROGRES JASA KONSTRUKSI LAPANGAN (VENDOR)               */}
      {/* ========================================================================= */}
      {progressWo && (() => {
        const totalRencanaRp = progressJasaItems.reduce((sum, it) => sum + (it.qtyTarget * (it.hargaSatuan || 0)), 0);
        const totalRealisasiRp = progressJasaItems.reduce((sum, it) => sum + ((it.qtyRealisasi || 0) * (it.hargaSatuan || 0)), 0);
        const overrunItems = progressJasaItems.filter((it) => (it.qtyRealisasi || 0) > it.qtyTarget);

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

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/60 backdrop-blur-xs">
            <div className="bg-white rounded-2xl max-w-6xl w-full max-h-[92vh] flex flex-col shadow-2xl border border-slate-200 animate-in fade-in zoom-in-95 duration-150">
              {/* Header Modal */}
              <div className="p-4 border-b border-slate-200 flex items-center justify-between bg-gradient-to-r from-blue-50/80 via-white to-blue-50/50 rounded-t-2xl shrink-0">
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
                      <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-indigo-100 text-indigo-800 border border-indigo-200">
                        Mode Rekanan Vendor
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
                {/* Info Workflow Verifikasi Pengawas */}
                <div className="p-3 bg-blue-50 border border-blue-200 rounded-xl flex items-start gap-2.5 text-xs text-blue-900 shadow-2xs">
                  <Info className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                  <div className="space-y-0.5 leading-relaxed">
                    <p className="font-bold">
                      ℹ️ Mekanisme Pelaporan Progres Vendor:
                    </p>
                    <p className="text-[11px] text-blue-800">
                      Volume realisasi yang Anda input akan diajukan ke <b>Pengawas Lapangan PLN</b> untuk diverifikasi fisik di lapangan. Progres resmi akan diperbarui setelah mendapat persetujuan pengawas.
                    </p>
                  </div>
                </div>

                {/* Banner Status Ditolak Sebelumnya (Jika Ada) */}
                {progressWo.progressStatus === 'DITOLAK' && progressWo.progressRejectedReason && (
                  <div className="p-3 bg-rose-50 border border-rose-300 rounded-xl flex items-start gap-2.5 text-xs text-rose-950 shadow-2xs">
                    <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    <div>
                      <span className="font-bold text-rose-900">Pengajuan Sebelumnya Ditolak oleh Pengawas:</span>
                      <p className="text-[11px] text-rose-800 mt-0.5 bg-white/70 p-2 rounded-lg border border-rose-200 font-mono">
                        &quot;{progressWo.progressRejectedReason}&quot;
                      </p>
                      <p className="text-[10.5px] text-rose-700 mt-1">
                        Silakan periksa kembali volume realisasi fisik di bawah ini, sesuaikan dengan arahan pengawas, lalu ajukan ulang.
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
                          {matProg === 100 ? '(Material Lengkap & Diverifikasi)' : progressWo.status === 'Verifikasi SJ' ? '(Menunggu Verifikasi Pengawas)' : '(Dalam Proses Pengambilan)'}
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
                        Sesuai ketentuan KHS PLN, selisih volume fisik lebih ini memerlukan dokumen <b>Justifikasi Teknis (Justek) Lapangan</b> dan persetujuan <b>Addendum WO</b> sebelum dapat disahkan oleh pengawas.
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

                  <div className="border border-slate-200 rounded-xl overflow-x-auto shadow-2xs">
                    <table className="w-full min-w-[1100px] text-left text-xs border-collapse">
                      <thead className="bg-[#f8fafc] text-slate-600 text-[10px] uppercase font-bold border-b border-slate-200">
                        <tr>
                          <th className="py-2.5 px-3 w-10 text-center">No</th>
                          <th className="py-2.5 px-3 min-w-[200px]">Uraian Item Kelompok Jasa</th>
                          <th className="py-2.5 px-3 text-center w-16">Satuan</th>
                          <th className="py-2.5 px-3 text-right w-24">Harga Satuan</th>
                          <th className="py-2.5 px-3 text-center w-24 bg-blue-50/40">Vol. Rencana</th>
                          <th className="py-2.5 px-3 text-center min-w-[155px] bg-amber-50/40">Vol. Realisasi</th>
                          <th className="py-2.5 px-3 text-center min-w-[130px] bg-emerald-50/30">Bukti Foto</th>
                          <th className="py-2.5 px-3 text-center min-w-[180px] bg-rose-50/30">Laporan Kendala Lapangan</th>
                          <th className="py-2.5 px-3 text-right w-28">Nilai Realisasi</th>
                          <th className="py-2.5 px-3 text-center w-24">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {subKategoriList.map((subKatName) => {
                          const itemsInGroup = groupedMap.get(subKatName) || [];
                          return (
                            <React.Fragment key={subKatName}>
                              {/* Sub Header Kategori */}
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
                                    {/* Kolom Bukti Foto Progres Lapangan */}
                                    <td className="py-2.5 px-3 align-middle bg-emerald-50/10">
                                      {item.evidencePhoto ? (
                                        <div className="flex items-center gap-1.5 justify-center">
                                          <div className="relative group w-11 h-11 rounded-lg border border-emerald-300 overflow-hidden shrink-0 shadow-2xs bg-white">
                                            {/* eslint-disable-next-line @next/next/no-img-element */}
                                            <img
                                              src={item.evidencePhoto}
                                              alt={item.deskripsi}
                                              className="w-full h-full object-cover cursor-pointer group-hover:scale-105 transition"
                                              onClick={() => setFullscreenImage(item.evidencePhoto ? { title: item.deskripsi, url: item.evidencePhoto } : null)}
                                            />
                                          </div>
                                          <div className="flex flex-col gap-1">
                                            <button
                                              type="button"
                                              onClick={() => setFullscreenImage(item.evidencePhoto ? { title: item.deskripsi, url: item.evidencePhoto } : null)}
                                              className="p-1 rounded bg-slate-100 hover:bg-blue-100 text-slate-600 hover:text-blue-700 transition"
                                              title="Lihat Foto Fullscreen"
                                            >
                                              <Eye className="w-3 h-3" />
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => handleRemoveItemPhoto(originalIndex)}
                                              className="p-1 rounded bg-slate-100 hover:bg-rose-100 text-slate-500 hover:text-rose-600 transition"
                                              title="Hapus Foto"
                                            >
                                              <Trash2 className="w-3 h-3" />
                                            </button>
                                          </div>
                                        </div>
                                      ) : (
                                        <div className="flex flex-col items-center justify-center gap-1">
                                          <label className="cursor-pointer inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-100 hover:bg-blue-50 text-slate-600 hover:text-blue-700 border border-slate-200 hover:border-blue-300 text-[10px] font-semibold transition">
                                            <Camera className="w-3 h-3" />
                                            <span>Foto</span>
                                            <input
                                              type="file"
                                              accept="image/*"
                                              capture="environment"
                                              className="hidden"
                                              onChange={async (e) => {
                                                const file = e.target.files?.[0];
                                                e.target.value = '';
                                                if (!file) return;
                                                try {
                                                  const res = await uploadImageToServer(file, 'progress');
                                                  handleUpdateItemPhoto(originalIndex, res.url, `Foto Progres: ${item.deskripsi}`);
                                                  if (res.usedOfflineFallback) {
                                                    showToast('📶 Offline/server tidak terjangkau — foto progres disimpan sementara di perangkat.');
                                                  }
                                                } catch {
                                                  showToast('⚠️ Foto progres gagal diproses (format tidak didukung atau melebihi batas).');
                                                }
                                              }}
                                            />
                                          </label>
                                          <span className="text-[9px] text-slate-400">Belum ada</span>
                                        </div>
                                      )}
                                    </td>
                                    {/* Kolom Laporan Kendala Lapangan */}
                                    <td className="py-2.5 px-3 align-middle bg-rose-50/10">
                                      <div className="relative">
                                        <input
                                          type="text"
                                          value={item.kendala || ''}
                                          onChange={(e) => handleUpdateItemKendala(originalIndex, e.target.value)}
                                          placeholder="Tulis kendala (cuaca, izin warga, dll)..."
                                          className={`w-full px-2 py-1 text-[11px] rounded-lg border transition placeholder:text-slate-400 focus:outline-none focus:ring-1 ${
                                            item.kendala && item.kendala.trim()
                                              ? 'border-rose-400 bg-rose-50/40 text-rose-900 focus:ring-rose-400'
                                              : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 focus:ring-blue-400 focus:border-blue-400'
                                          }`}
                                        />
                                        {item.kendala && item.kendala.trim() && (
                                          <div className="flex items-center gap-1 mt-0.5 text-[9px] font-bold text-rose-700">
                                            <AlertTriangle className="w-2.5 h-2.5 shrink-0" />
                                            <span>Ada Kendala Terlapor</span>
                                          </div>
                                        )}
                                      </div>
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
                          <span>Lebih: +Rp {(totalRealisasiRp - totalRencanaRp).toLocaleString('id-ID')}</span>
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
                </div>

                {/* Catatan Lapangan / Kendala dari Vendor */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Catatan Pekerjaan / Kendala di Lapangan dari Rekanan Vendor:
                  </label>
                  <textarea
                    rows={2}
                    value={progressNote}
                    onChange={(e) => setProgressNote(e.target.value)}
                    placeholder="Contoh: Pekerjaan pondasi dan pemasangan travers telah tuntas 100%, siap untuk diperiksa pengawas..."
                    className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  />
                </div>

                {/* Foto Dokumentasi Fisik Pekerjaan (Opsional) */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                      <Camera className="w-3.5 h-3.5 text-blue-600" />
                      <span>Foto Dokumentasi Fisik Pekerjaan (Opsional)</span>
                    </label>
                    <label className="px-2.5 py-1 text-[11px] font-bold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg cursor-pointer flex items-center gap-1 transition">
                      <Upload className="w-3 h-3" />
                      <span>Tambah Foto</span>
                      <input
                        type="file"
                        accept="image/*"
                        multiple
                        className="hidden"
                        onChange={async (e) => {
                          const files = e.target.files;
                          await uploadMultipleImages(files, 'progress', (urls) =>
                            setProgressPhotosInput((prev) => [...prev, ...urls])
                          );
                          e.target.value = '';
                        }}
                      />
                    </label>
                  </div>

                  {progressPhotosInput.length > 0 ? (
                    <div className="flex flex-wrap gap-2 p-2 bg-slate-50 border border-slate-200 rounded-xl">
                      {progressPhotosInput.map((p, idx) => (
                        <div key={idx} className="relative group w-20 h-20 rounded-lg border border-slate-300 overflow-hidden bg-slate-100">
                          <img src={p} alt={`Foto Progres ${idx + 1}`} className="w-full h-full object-cover" />
                          <button
                            type="button"
                            onClick={() => setProgressPhotosInput((prev) => prev.filter((_, i) => i !== idx))}
                            className="absolute top-1 right-1 p-1 bg-rose-600 text-white rounded-full opacity-80 group-hover:opacity-100 transition shadow-xs cursor-pointer"
                            title="Hapus foto ini"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-[11px] text-slate-400 italic">
                      Belum ada foto dokumentasi umum yang diunggah. Anda juga dapat mengunggah foto per item pekerjaan di tabel atas.
                    </p>
                  )}
                </div>
              </div>

              {/* Footer Modal */}
              <div className="p-4 border-t border-slate-200 flex items-center justify-between bg-slate-50 rounded-b-2xl shrink-0">
                <button
                  type="button"
                  onClick={() => setProgressWo(null)}
                  className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl transition cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={handleSubmitProgressVendor}
                  className="px-5 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-xl transition shadow-xs cursor-pointer flex items-center gap-1.5"
                >
                  <Send className="w-4 h-4" />
                  <span>Ajukan Progres ke Pengawas ({progressVal}%)</span>
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Modal 6: Rekap Read-Only Status Capaian Jasa per Sub-Bab */}
      {sweepingWo && (
        <SweepingWoModal
          wo={workOrders.find((w) => w.id === sweepingWo.id) || sweepingWo}
          transactions={vendorPickupTransactions}
          onClose={() => setSweepingWo(null)}
        />
      )}

      {rekapWo && (
        <ModalRekapProgresJasa
          wo={rekapWo}
          items={getWoJasaItems(rekapWo)}
          onClose={() => setRekapWo(null)}
          onPreviewPhoto={(url) => setFullscreenImage({ title: 'Foto Bukti Progres', url })}
        />
      )}

      {fullscreenImage && (
        <div className="fixed inset-0 bg-black/80 z-60 flex items-center justify-center p-4 backdrop-blur-xs">
          <div className="bg-white rounded-2xl max-w-2xl w-full overflow-hidden shadow-2xl flex flex-col">
            <div className="p-3 bg-slate-900 text-white flex items-center justify-between text-xs">
              <span className="font-bold font-mono">{fullscreenImage.title}</span>
              <button
                type="button"
                onClick={() => setFullscreenImage(null)}
                className="p-1 rounded text-slate-400 hover:text-white transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-3 bg-slate-950 flex items-center justify-center max-h-[75vh] overflow-auto">
              <img
                src={fullscreenImage.url}
                alt={fullscreenImage.title}
                className="max-h-[70vh] w-auto object-contain rounded-lg"
              />
            </div>
            <div className="p-2.5 bg-slate-100 flex justify-end">
              <button
                type="button"
                onClick={() => setFullscreenImage(null)}
                className="px-4 py-1.5 bg-slate-800 text-white hover:bg-slate-700 text-xs font-semibold rounded-lg cursor-pointer"
              >
                Tutup Pratinjau
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
