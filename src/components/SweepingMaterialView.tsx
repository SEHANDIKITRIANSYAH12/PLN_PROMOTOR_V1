'use client';

import React, { useState, useMemo } from 'react';
import {
  ClipboardCheck,
  Search,
  Printer,
  CheckCircle2,
  Clock,
  Building2,
  Calendar,
  X,
  Check,
  ShieldCheck,
  ArrowLeft,
  ChevronRight,
  HardHat,
  Boxes,
  RotateCcw,
  Layers,
  Lock,
  FileSpreadsheet,
  Plus,
  AlertTriangle,
  Eye,
  Pencil,
  PenTool,
  XCircle
} from 'lucide-react';
import { usePromotorStore, deriveVendorOptions } from '@/store/usePromotorStore';
import { SweepingRecord, SweepingMaterialItem, WorkOrderRecord } from '@/types';
import { generateWorkTitlePln } from '@/data/surveyRabCalculator';
import { SweepingWoModal } from './SweepingWoModal';
import { SignaturePadModal } from './SignaturePadModal';
import { exportSavedSweepingToExcel } from '@/lib/exportSweepingExcel';
import { filterWorkOrdersForUser } from '@/lib/permissions';
import { Pagination } from '@/components/Pagination';
import { DeleteActionButton } from '@/components/ActionIconButtons';
import {
  checkWoSweepingEligibility,
  deriveSweepingGroupsFromWos,
  flattenSweepingGroupsToItems,
  groupSavedSweepingItems,
  resolveSweepingItemsWithLiveGi,
} from '@/lib/sweepingMapper';

const fmtNum = (n: number) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100));

function getWoPickupGiSummary(wo: WorkOrderRecord) {
  const sjList = wo.suratJalanList && wo.suratJalanList.length > 0 ? [...wo.suratJalanList].reverse() : [];
  if (sjList.length > 0) {
    const sapSjs = sjList.filter((s) => {
      if (s.channel === 'NON_SAP') return false;
      if (s.reservationNumber && wo.reservationNumberNonStock && s.reservationNumber === wo.reservationNumberNonStock) {
        return false;
      }
      if ((s.suratJalanNumber || '').toLowerCase().includes('nonsap')) return false;
      return true;
    });
    const isSingleTotal = sjList.length === 1;
    const filledSap = sapSjs.filter((s) => Boolean((s.giNumber || (isSingleTotal ? wo.giNumber : '') || '').trim()));
    const giValues = sapSjs
      .map((s) => (s.giNumber || (isSingleTotal ? wo.giNumber : '') || '').trim())
      .filter(Boolean);
    return {
      hasSapSj: sapSjs.length > 0,
      totalSap: sapSjs.length,
      filledSap: filledSap.length,
      allFilled: sapSjs.length === 0 || filledSap.length === sapSjs.length,
      giDisplay: giValues.join(', '),
    };
  }
  const hasSj = Boolean((wo.suratJalanNumber || '').trim());
  const isNonSapOnly = Boolean(
    !wo.reservationNumber && wo.reservationNumberNonStock
  );
  const giVal = (wo.giNumber || '').trim();
  return {
    hasSapSj: hasSj && !isNonSapOnly,
    totalSap: hasSj && !isNonSapOnly ? 1 : 0,
    filledSap: giVal ? 1 : 0,
    allFilled: isNonSapOnly || Boolean(giVal),
    giDisplay: giVal,
  };
}

function getWoTug9Badge(wo: WorkOrderRecord) {
  const activeMats = (wo.materials || []).filter((m) => !m.isHold);
  const takenMats = activeMats.filter(
    (m) => (m.qtyTaken || 0) > 0 || (m.qtyTakenSap || 0) > 0 || (m.qtyTakenNonSap || 0) > 0
  );
  if (activeMats.length === 0 || takenMats.length === 0) {
    return {
      done: false,
      label: 'Belum Diambil',
      cls: 'bg-slate-100 text-slate-500 border-slate-200',
    };
  }
  const hasSelisih =
    wo.sjVerificationStatus === 'ADA_SELISIH' ||
    (wo.suratJalanList || []).some((s) => s.status === 'ADA_SELISIH');
  if (hasSelisih) {
    return {
      done: false,
      label: 'Ada Selisih SJ',
      cls: 'bg-rose-50 text-rose-800 border-rose-300',
    };
  }
  const pendingSj =
    wo.status === 'Verifikasi SJ' ||
    !wo.sjVerificationStatus ||
    wo.sjVerificationStatus === 'BELUM_DIPERIKSA' ||
    (wo.suratJalanList || []).some((s) => s.status === 'BELUM_DIPERIKSA');
  if (pendingSj) {
    return {
      done: false,
      label: `Menunggu Verif SJ (${takenMats.length}/${activeMats.length})`,
      cls: 'bg-amber-50 text-amber-800 border-amber-300',
    };
  }
  return {
    done: true,
    label: `✓ ${takenMats.length}/${activeMats.length} Diambil (SJ Sesuai)`,
    cls: 'bg-emerald-50 text-emerald-800 border-emerald-300',
  };
}

function getWoTug10Badge(wo: WorkOrderRecord, tug9Done: boolean) {
  const activeMats = (wo.materials || []).filter((m) => !m.isHold);
  const returnedMats = activeMats.filter((m) => (m.qtyReturned || 0) > 0);

  if (!tug9Done) {
    return {
      done: false,
      hasRetur: false,
      returnedCount: 0,
      label: 'Menunggu TUG-9',
      cls: 'bg-slate-100 text-slate-500 border-slate-200',
    };
  }
  if ((wo.jasaItems || []).length > 0 && !wo.progressJasaLocked && wo.status !== 'Closeout') {
    return {
      done: false,
      hasRetur: false,
      returnedCount: 0,
      label: 'Menunggu Closeout Pengawas',
      cls: 'bg-amber-50 text-amber-800 border-amber-300',
    };
  }
  if (!wo.vendorRealizationSubmitted) {
    return {
      done: false,
      hasRetur: false,
      returnedCount: 0,
      label: 'Menunggu Lapor TUG-10',
      cls: 'bg-amber-50 text-amber-800 border-amber-300',
    };
  }
  if (!wo.pengawasRealizationVerified || wo.returStatus === 'MENUNGGU_VERIFIKASI_PENGAWAS') {
    return {
      done: false,
      hasRetur: returnedMats.length > 0,
      returnedCount: returnedMats.length,
      label: 'Menunggu Verif TUG-10',
      cls: 'bg-purple-50 text-purple-800 border-purple-200',
    };
  }
  if (returnedMats.length > 0) {
    if (wo.returStatus === 'RETUR_DITOLAK') {
      return {
        done: false,
        hasRetur: true,
        returnedCount: returnedMats.length,
        label: 'Retur TUG-10 Ditolak',
        cls: 'bg-rose-50 text-rose-800 border-rose-300',
      };
    }
    if (wo.returStatus !== 'RETUR_DISETUJUI') {
      return {
        done: false,
        hasRetur: true,
        returnedCount: returnedMats.length,
        label: `Verif Retur Gudang (${returnedMats.length} item)`,
        cls: 'bg-amber-50 text-amber-800 border-amber-300',
      };
    }
    return {
      done: true,
      hasRetur: true,
      returnedCount: returnedMats.length,
      label: `✓ Retur Disetujui (${returnedMats.length} item)`,
      cls: 'bg-emerald-50 text-emerald-800 border-emerald-300',
    };
  }
  return {
    done: true,
    hasRetur: false,
    returnedCount: 0,
    label: '✓ Tuntas • Nihil Retur',
    cls: 'bg-emerald-50 text-emerald-800 border-emerald-300',
  };
}

function getShortLockLabel(reason: string): string {
  const r = reason.toLowerCase();
  if (r.includes('hold')) return 'WO Sedang Hold';
  if (r.includes('belum ada material')) return 'Belum Ambil Material';
  if (r.includes('selisih')) return 'Ada Selisih SJ';
  if (r.includes('surat jalan') || r.includes('tug-9')) return 'Menunggu Verif SJ';
  if (r.includes('closeout')) return 'Menunggu Closeout';
  if (r.includes('vendor belum melaporkan')) return 'Menunggu Lapor TUG-10';
  if (r.includes('ditolak')) return 'Revisi Retur TUG-10';
  if (r.includes('gudang')) return 'Verif Retur Gudang';
  if (r.includes('pengawas')) return 'Verif TUG-10 Pengawas';
  return 'Belum Memenuhi Syarat';
}

export const SweepingMaterialView: React.FC = () => {
  const { 
    sweepings, 
    workOrders, 
    surveys,
    vendors, 
    addSweeping, 
    updateSweeping, 
    deleteSweeping,
    showToast,
    vendorPickupTransactions = [],
    currentUser,
    currentRole
  } = usePromotorStore();

  const canCreateSweeping = currentRole === 'Vendor' || currentRole === 'Super Admin';

  // Tab Utama: Buat Sweeping per WO vs Dokumen & Persetujuan Sweeping
  const [mainTab, setMainTab] = useState<'WO_LIST' | 'ARSIP'>(canCreateSweeping ? 'WO_LIST' : 'ARSIP');
  const activeMainTab = canCreateSweeping ? mainTab : 'ARSIP';

  // Modal 1-Klik Sweeping WO Otomatis (Format Persis Foto PLN)
  const [selectedWoForSweeping, setSelectedWoForSweeping] = useState<WorkOrderRecord | null>(null);

  // Filter & Search untuk List WO
  const [woSearchTerm, setWoSearchTerm] = useState('');
  const [woVendorFilter, setWoVendorFilter] = useState('ALL');
  const [woReadinessFilter, setWoReadinessFilter] = useState<'ALL' | 'READY' | 'NOT_READY' | 'CREATED'>('ALL');
  const [woPage, setWoPage] = useState(1);
  const [woPageSize, setWoPageSize] = useState(10);

  // Daftar rekanan: seed master + vendor yang benar-benar punya WO
  const vendorOptions = useMemo(
    () => deriveVendorOptions(vendors, workOrders.map((w) => ({ vendorName: w.vendor }))),
    [vendors, workOrders]
  );

  // Search & Filter state untuk Dokumen & Persetujuan Sweeping
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'DRAFT' | 'DIVERIFIKASI_PENGAWAS' | 'DISETUJUI_GUDANG'>('ALL');
  const [arsipPage, setArsipPage] = useState(1);
  const [arsipPageSize, setArsipPageSize] = useState(10);

  // Modal State: Create New Sweeping (Multi-WO Manual / Gabungan)
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [step, setStep] = useState<1 | 2>(1);

  // Form State
  const [selectedVendor, setSelectedVendor] = useState<string>('');
  const [selectedWoIds, setSelectedWoIds] = useState<string[]>([]);
  const [namaPekerjaan, setNamaPekerjaan] = useState('');
  const [noSpk, setNoSpk] = useState('');
  const [tanggal, setTanggal] = useState(new Date().toLocaleDateString('id-ID', { day: '2-digit', month: 'long', year: 'numeric' }));
  const [lokasi, setLokasi] = useState('UP3 BANTEN SELATAN');
  const [catatan, setCatatan] = useState('');
  const [draftItems, setDraftItems] = useState<SweepingMaterialItem[]>([]);

  // Preview & Print Document Modal State
  const [previewSweeping, setPreviewSweeping] = useState<SweepingRecord | null>(null);

  // Seleksi Multi-WO langsung dari Tab 1
  const [tabSelectedWoIds, setTabSelectedWoIds] = useState<string[]>([]);

  // Modal TTD Pengesahan (Pengawas / Gudang / Asman) & Revisi Sweeping
  const [sigActionTarget, setSigActionTarget] = useState<{
    swp: SweepingRecord;
    mode: 'PENGAWAS' | 'GUDANG' | 'ASMAN';
  } | null>(null);
  const [rejectSwpTarget, setRejectSwpTarget] = useState<SweepingRecord | null>(null);
  const [rejectSwpReason, setRejectSwpReason] = useState('');

  const handleOpenMultiWoFromSelection = () => {
    const chosenWos = workOrders.filter((w) => tabSelectedWoIds.includes(w.id));
    if (chosenWos.length === 0) return;
    const uniqueVendors = Array.from(new Set(chosenWos.map((w) => (w.vendor || '').trim()).filter(Boolean)));
    if (uniqueVendors.length > 1) {
      showToast('⚠️ Penggabungan Multi-WO hanya dapat dilakukan untuk Work Order dari Vendor yang sama.');
      return;
    }
    const vendorName = uniqueVendors[0] || '';
    const uniqueSpks = Array.from(new Set(chosenWos.map((w) => w.spkNumber).filter(Boolean)));
    const firstWo = chosenWos[0];
    const linkedSurvey = firstWo && surveys.find((s) => firstWo.surveyId && s.id === firstWo.surveyId);
    const paket = firstWo?.category === 'WO Tiang' ? 'tiang' : firstWo?.category === 'WO Paket 2' ? 'paket2' : 'paket1';
    const generatedTitle = generateWorkTitlePln(linkedSurvey || firstWo, paket);

    setSelectedVendor(vendorName);
    setSelectedWoIds(chosenWos.map((w) => w.id));
    setNoSpk(uniqueSpks.join(' & ') || '');
    setNamaPekerjaan(
      generatedTitle && generatedTitle !== '-'
        ? generatedTitle
        : `PENGGANTIAN DAN REKONSILIASI MATERIAL - ${firstWo?.customerName || 'MULTI WO'}`
    );
    setCatatan('');
    setDraftItems(flattenSweepingGroupsToItems(deriveSweepingGroupsFromWos(chosenWos, vendorPickupTransactions)));
    setStep(2);
    setIsCreateModalOpen(true);
    setTabSelectedWoIds([]);
  };

  // Filter WO yang relevan berdasarkan kepemilikan role akun login
  const visibleWorkOrders = useMemo(
    () => filterWorkOrdersForUser(workOrders, currentUser),
    [workOrders, currentUser]
  );

  // Peta WO -> Dokumen Sweeping terbaru yang mencakup WO tersebut
  const woToSweepingMap = useMemo(() => {
    const map = new Map<string, SweepingRecord>();
    sweepings.forEach((swp) => {
      (swp.woIds || []).forEach((id) => {
        if (!map.has(id)) {
          map.set(id, swp);
        }
      });
    });
    return map;
  }, [sweepings]);

  // Hitungan untuk sub-filter kesiapan di Tab 1
  const woFilterCounts = useMemo(() => {
    let ready = 0;
    let notReady = 0;
    let created = 0;
    visibleWorkOrders.forEach((wo) => {
      const hasDoc = woToSweepingMap.has(wo.id);
      const elig = checkWoSweepingEligibility(wo).eligible;
      if (hasDoc) {
        created += 1;
      } else if (elig) {
        ready += 1;
      } else {
        notReady += 1;
      }
    });
    return {
      all: visibleWorkOrders.length,
      ready,
      notReady,
      created,
    };
  }, [visibleWorkOrders, woToSweepingMap]);

  // Filter WO aktif yang siap untuk direkonsiliasi sweeping
  const filteredActiveWos = useMemo(() => {
    return visibleWorkOrders.filter((wo) => {
      if (woVendorFilter !== 'ALL' && (wo.vendor || '').toLowerCase() !== woVendorFilter.toLowerCase()) {
        return false;
      }
      const hasDoc = woToSweepingMap.has(wo.id);
      const isElig = checkWoSweepingEligibility(wo).eligible;
      if (woReadinessFilter === 'READY' && (!isElig || hasDoc)) return false;
      if (woReadinessFilter === 'NOT_READY' && (isElig || hasDoc)) return false;
      if (woReadinessFilter === 'CREATED' && !hasDoc) return false;

      if (woSearchTerm.trim()) {
        const q = woSearchTerm.toLowerCase();
        const matchId = wo.id.toLowerCase().includes(q) || (wo.noWorkOrder && wo.noWorkOrder.toLowerCase().includes(q));
        const matchCust = (wo.customerName || '').toLowerCase().includes(q);
        const matchSpk = (wo.spkNumber || '').toLowerCase().includes(q);
        const matchVendor = (wo.vendor || '').toLowerCase().includes(q);
        const matchGi = (wo.giNumber || '').toLowerCase().includes(q) || (wo.returGiNumber || '').toLowerCase().includes(q);
        if (!matchId && !matchCust && !matchSpk && !matchVendor && !matchGi) return false;
      }
      return true;
    });
  }, [visibleWorkOrders, woVendorFilter, woReadinessFilter, woSearchTerm, woToSweepingMap]);

  // WOs for selected vendor in multi-WO modal
  const availableWosForVendor = useMemo(() => {
    if (!selectedVendor) return [];
    return visibleWorkOrders.filter((wo) => {
      const matchVendor = (wo.vendor || '').toLowerCase() === selectedVendor.toLowerCase();
      return matchVendor;
    });
  }, [visibleWorkOrders, selectedVendor]);

  const isWoAllMaterialTaken = (wo: WorkOrderRecord): boolean => {
    return checkWoSweepingEligibility(wo).eligible;
  };

  const eligibleWosForVendor = useMemo(
    () => availableWosForVendor.filter((w) => isWoAllMaterialTaken(w) && !woToSweepingMap.has(w.id)),
    [availableWosForVendor, woToSweepingMap]
  );

  // Handler toggle WO selection
  const handleToggleWo = (woId: string) => {
    const targetWo = workOrders.find((w) => w.id === woId);
    if (targetWo && !isWoAllMaterialTaken(targetWo)) return;
    setSelectedWoIds((prev) => {
      const isSelected = prev.includes(woId);
      const next = isSelected ? prev.filter((id) => id !== woId) : [...prev, woId];
      return next;
    });
  };

  // Handler select all WOs (hanya yang sudah tuntas TUG-9 & TUG-10)
  const handleToggleSelectAllWos = () => {
    if (eligibleWosForVendor.length === 0) return;
    if (selectedWoIds.length === eligibleWosForVendor.length) {
      setSelectedWoIds([]);
    } else {
      setSelectedWoIds(eligibleWosForVendor.map((w) => w.id));
    }
  };

  // Grup Sweeping otomatis dari WO terpilih (Read-Only mengikuti TUG-9 & TUG-10 Vendor)
  const draftGroups = useMemo(() => {
    if (selectedWoIds.length === 0) return [];
    const chosenWos = workOrders.filter((w) => selectedWoIds.includes(w.id));
    return deriveSweepingGroupsFromWos(chosenWos, vendorPickupTransactions);
  }, [workOrders, selectedWoIds, vendorPickupTransactions]);

  // Generate Sweeping Items automatically when progressing to Step 2
  const handleProceedToStep2 = () => {
    if (selectedWoIds.length === 0) return;

    const chosenWos = workOrders.filter((w) => selectedWoIds.includes(w.id));

    // Auto populate SPK & Nama Pekerjaan (gabungkan SPK unik pada Multi-WO)
    const uniqueSpks = Array.from(new Set(chosenWos.map((w) => w.spkNumber).filter(Boolean)));
    const spk = uniqueSpks.join(' & ') || '0142.SPK/DAN.01.02/F30020000/2026';
    const firstWo = chosenWos[0];
    const firstCust = firstWo?.customerName || 'PENGGANTIAN MATERIAL DISTRIBUSI';
    setNoSpk(spk);
    if (!namaPekerjaan) {
      const linkedSurvey = firstWo && surveys.find(
        (s) => (firstWo.surveyId && s.id === firstWo.surveyId)
      );
      const paket = firstWo?.category === 'WO Tiang' ? 'tiang' : firstWo?.category === 'WO Paket 2' ? 'paket2' : 'paket1';
      const generatedTitle = generateWorkTitlePln(linkedSurvey || firstWo, paket);
      setNamaPekerjaan(generatedTitle && generatedTitle !== '-' ? generatedTitle : `PENGGANTIAN DAN REKONSILIASI MATERIAL - ${firstCust}`);
    }

    const groups = deriveSweepingGroupsFromWos(chosenWos, vendorPickupTransactions);
    setDraftItems(flattenSweepingGroupsToItems(groups));
    setStep(2);
  };

  const handleOpenCreateModal = () => {
    const defaultVendor =
      currentUser?.role === 'Vendor' && currentUser?.vendorName
        ? currentUser.vendorName
        : vendors[0]?.name || '';
    setSelectedVendor(defaultVendor);
    setSelectedWoIds([]);
    setNamaPekerjaan('');
    setNoSpk('');
    setCatatan('');
    setDraftItems([]);
    setStep(1);
    setIsCreateModalOpen(true);
  };

  const handleSaveSweeping = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedVendor || selectedWoIds.length === 0) return;

    const maxSeq = sweepings.reduce((mx, s) => {
      const lastSeg = parseInt((s.nomorSweeping || '').split('/').pop() || '0', 10);
      return !isNaN(lastSeg) && lastSeg > mx ? lastSeg : mx;
    }, 0);
    const nextSeq = Math.max(sweepings.length + 1, maxSeq + 1);
    const nomorSweeping = `SWP/UP3-BTS/${new Date().getFullYear()}/${String(new Date().getMonth() + 1).padStart(2, '0')}/${String(nextSeq).padStart(3, '0')}`;
    const matchedVendor = vendors.find((v) => v.name.trim().toLowerCase() === selectedVendor.trim().toLowerCase());

    const createdId = addSweeping({
      nomorSweeping,
      namaPekerjaan: namaPekerjaan || 'PENGGANTIAN DAN REKONSILIASI MATERIAL DISTRIBUSI',
      noSpk: noSpk || '0142.SPK/DAN.01.02/F30020000/2026',
      tanggal,
      lokasi,
      pelaksana: selectedVendor,
      woIds: selectedWoIds,
      items: draftItems,
      status: 'DRAFT',
      catatan,
      ttdVendorName: matchedVendor?.director || `Direktur ${selectedVendor}`,
      ttdPengawasName: '',
      ttdGudangName: '',
    });

    if (createdId) {
      showToast(`✓ Dokumen Sweeping ${nomorSweeping} berhasil dibuat dan menunggu verifikasi Pengawas.`);
      setIsCreateModalOpen(false);
      setMainTab('ARSIP');
    }
  };

  const visibleSweepings = useMemo(() => {
    if (!currentUser) return sweepings;
    if (currentUser.role === 'Vendor' && currentUser.vendorName) {
      const target = currentUser.vendorName.trim().toLowerCase();
      return sweepings.filter((s) => (s.pelaksana || '').trim().toLowerCase() === target);
    }
    if (currentUser.role === 'Pengawas') {
      const allowedWoIds = new Set(visibleWorkOrders.map((w) => w.id));
      return sweepings.filter((s) => (s.woIds || []).some((id) => allowedWoIds.has(id)));
    }
    return sweepings;
  }, [sweepings, currentUser, visibleWorkOrders]);

  const filteredSweepings = useMemo(() => {
    return visibleSweepings.filter((s) => {
      if (statusFilter !== 'ALL' && s.status !== statusFilter) return false;
      if (searchTerm.trim()) {
        const q = searchTerm.toLowerCase();
        const m1 = s.nomorSweeping.toLowerCase().includes(q);
        const m2 = s.namaPekerjaan.toLowerCase().includes(q);
        const m3 = s.noSpk.toLowerCase().includes(q);
        const m4 = s.pelaksana.toLowerCase().includes(q);
        const m5 = (s.woIds || []).some((id) => id.toLowerCase().includes(q));
        if (!m1 && !m2 && !m3 && !m4 && !m5) return false;
      }
      return true;
    });
  }, [visibleSweepings, statusFilter, searchTerm]);

  const stats = useMemo(() => {
    const total = visibleSweepings.length;
    const verified = visibleSweepings.filter((s) => s.status === 'DIVERIFIKASI_PENGAWAS').length;
    const approved = visibleSweepings.filter((s) => s.status === 'DISETUJUI_GUDANG').length;
    const draft = visibleSweepings.filter((s) => s.status === 'DRAFT').length;
    return { total, verified, approved, draft };
  }, [visibleSweepings]);

  const handleOpenPreviewSweeping = (swp: SweepingRecord) => {
    setPreviewSweeping({
      ...swp,
      items: resolveSweepingItemsWithLiveGi(
        swp.items,
        swp.woIds || [],
        workOrders,
        vendorPickupTransactions
      ),
    });
  };

  return (
    <div className="p-4 md:p-6 space-y-5 max-w-7xl mx-auto">
      {/* 1. Clean Modern Header */}
      <div className="bg-white rounded-2xl p-5 md:p-6 border border-slate-200/90 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-blue-50 border border-blue-200/80 text-blue-600 flex items-center justify-center shrink-0 shadow-2xs">
            <ClipboardCheck className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-xl md:text-2xl font-black text-slate-900 tracking-tight">
                Sweeping Material
              </h1>
              <span className="text-[10px] font-bold uppercase tracking-wider text-blue-700 bg-blue-50 px-2 py-0.5 rounded-full border border-blue-200">
                Rekonsiliasi TUG-9 • Terpasang • TUG-10
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-1 max-w-2xl leading-relaxed">
              Rekonsiliasi material resmi PLN dari data pengambilan (No. GI TUG-9), terpasang lapangan, dan pengembalian gudang (No. GI TUG-10).
            </p>
          </div>
        </div>

        {canCreateSweeping && (
          <div className="flex items-center gap-2.5 shrink-0 self-start md:self-auto">
            <button
              type="button"
              onClick={handleOpenCreateModal}
              className="px-4 py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 rounded-xl text-xs font-bold flex items-center gap-2 transition shadow-2xs cursor-pointer active:scale-95"
              title="Buat satu dokumen sweeping gabungan dari beberapa WO sekaligus"
            >
              <Layers className="w-4 h-4 text-indigo-600" />
              <span>+ Gabung Multi-WO</span>
            </button>
          </div>
        )}
      </div>

      {/* 2. Modern Segmented Tab Navigation */}
      <div className="flex items-center justify-between border-b border-slate-200 pb-3">
        <div className="inline-flex flex-wrap p-1 bg-slate-100 rounded-xl border border-slate-200/80 gap-1">
          {canCreateSweeping && (
            <button
              type="button"
              onClick={() => setMainTab('WO_LIST')}
              className={`px-4 py-2 text-xs font-bold rounded-lg transition flex items-center gap-2 cursor-pointer ${
                activeMainTab === 'WO_LIST'
                  ? 'bg-white text-blue-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <HardHat className="w-4 h-4" />
              <span>Buat Sweeping per WO ({visibleWorkOrders.length})</span>
              {woFilterCounts.ready > 0 && (
                <span className="px-2 py-0.5 rounded-full text-[10px] bg-emerald-50 text-emerald-700 border border-emerald-200 font-extrabold">
                  {woFilterCounts.ready} Siap
                </span>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={() => setMainTab('ARSIP')}
            className={`px-4 py-2 text-xs font-bold rounded-lg transition flex items-center gap-2 cursor-pointer ${
              activeMainTab === 'ARSIP'
                ? 'bg-white text-blue-700 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <ClipboardCheck className="w-4 h-4" />
            <span>Dokumen &amp; Persetujuan Sweeping ({sweepings.length})</span>
            {(stats.draft + stats.verified) > 0 && (
              <span className="px-2 py-0.5 rounded-full text-[10px] bg-amber-50 text-amber-800 border border-amber-200 font-extrabold">
                {stats.draft + stats.verified} Proses
              </span>
            )}
          </button>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* TAB 1: BUAT SWEEPING PER WO                                               */}
      {/* ========================================================================= */}
      {activeMainTab === 'WO_LIST' && (
        <div className="space-y-4">
          {/* Toolbar Pencarian, Filter Kesiapan & Filter Vendor */}
          <div className="bg-white rounded-2xl border border-slate-200 p-3.5 shadow-2xs flex flex-col gap-3">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={woSearchTerm}
                  onChange={(e) => {
                    setWoSearchTerm(e.target.value);
                    setWoPage(1);
                  }}
                  placeholder="Cari No. WO, No. SPK, Pelanggan, Vendor, atau Nomor GI..."
                  className="w-full pl-9 pr-8 py-2 text-xs bg-slate-50 border border-slate-300 rounded-xl font-medium text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 focus:bg-white transition"
                />
                {woSearchTerm && (
                  <button
                    type="button"
                    onClick={() => setWoSearchTerm('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <Building2 className="w-4 h-4 text-blue-600 shrink-0" />
                <select
                  value={woVendorFilter}
                  onChange={(e) => {
                    setWoVendorFilter(e.target.value);
                    setWoPage(1);
                  }}
                  className="py-2 px-3 text-xs font-bold rounded-xl border border-slate-300 bg-slate-50 text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                >
                  <option value="ALL">Semua Vendor Pelaksana</option>
                  {vendorOptions.map((v) => (
                    <option key={v.id} value={v.name}>{v.name}</option>
                  ))}
                </select>
              </div>
            </div>

            {/* Filter Cepat Kesiapan WO */}
            <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100">
              <span className="text-[11px] font-semibold text-slate-500 mr-1">Filter Status WO:</span>
              {([
                { id: 'ALL', label: `Semua (${woFilterCounts.all})`, activeCls: 'bg-slate-800 text-white border-slate-800' },
                { id: 'READY', label: `Siap Dibuat (${woFilterCounts.ready})`, activeCls: 'bg-blue-600 text-white border-blue-600' },
                { id: 'CREATED', label: `Sudah Dibuat (${woFilterCounts.created})`, activeCls: 'bg-emerald-600 text-white border-emerald-600' },
                { id: 'NOT_READY', label: `Belum Siap (${woFilterCounts.notReady})`, activeCls: 'bg-amber-600 text-white border-amber-600' },
              ] as const).map((f) => {
                const active = woReadinessFilter === f.id;
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => {
                      setWoReadinessFilter(f.id);
                      setWoPage(1);
                    }}
                    className={`px-3 py-1 rounded-lg text-[11px] font-bold border transition cursor-pointer ${
                      active
                        ? f.activeCls
                        : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {f.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Action Bar Seleksi Multi-WO di Tab 1 */}
          {canCreateSweeping && tabSelectedWoIds.length > 0 && (
            <div className="bg-blue-50 border border-blue-200 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 shadow-xs">
              <div className="text-xs font-bold text-blue-900 flex items-center gap-2">
                <Layers className="w-4 h-4 text-blue-600" />
                <span>{tabSelectedWoIds.length} Work Order dipilih untuk Sweeping Gabungan (Multi-WO)</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setTabSelectedWoIds([])}
                  className="px-3 py-1.5 rounded-xl text-xs font-bold text-slate-600 bg-white border border-slate-200 hover:bg-slate-100 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={handleOpenMultiWoFromSelection}
                  className="px-4 py-1.5 rounded-xl text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 shadow-xs flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Buat Sweeping Gabungan ({tabSelectedWoIds.length} WO)</span>
                </button>
              </div>
            </div>
          )}

          {/* Tabel Daftar WO — Mobile Cards (< md) + Desktop 6 Kolom (md+) */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
            {/* MOBILE CARD VIEW (< md) */}
            <div className="md:hidden divide-y divide-slate-100">
              {filteredActiveWos.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-400">
                  <Boxes className="w-8 h-8 mx-auto mb-2 opacity-30 text-blue-500" />
                  Tidak ada Work Order yang sesuai dengan filter saat ini.
                </div>
              ) : (
                filteredActiveWos
                  .slice(
                    (Math.min(woPage, Math.max(1, Math.ceil(filteredActiveWos.length / woPageSize))) - 1) * woPageSize,
                    Math.min(woPage, Math.max(1, Math.ceil(filteredActiveWos.length / woPageSize))) * woPageSize
                  )
                  .map((wo) => {
                    const eligibility = checkWoSweepingEligibility(wo);
                    const isEligible = eligibility.eligible;
                    const tug9 = getWoTug9Badge(wo);
                    const tug10 = getWoTug10Badge(wo, tug9.done);
                    const linkedSweeping = woToSweepingMap.get(wo.id);

                    return (
                      <div key={wo.id} className="p-3.5 space-y-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-start gap-2 min-w-0">
                            {canCreateSweeping && (
                              <input
                                type="checkbox"
                                disabled={!isEligible || Boolean(linkedSweeping)}
                                checked={tabSelectedWoIds.includes(wo.id)}
                                onChange={() =>
                                  setTabSelectedWoIds((prev) =>
                                    prev.includes(wo.id) ? prev.filter((id) => id !== wo.id) : [...prev, wo.id]
                                  )
                                }
                                className="w-4 h-4 mt-0.5 rounded text-blue-600 cursor-pointer disabled:opacity-30 shrink-0"
                              />
                            )}
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-mono font-bold text-blue-700 text-xs">{wo.noWorkOrder || wo.id}</span>
                                <span className="text-[9.5px] px-1.5 py-0.5 rounded font-semibold bg-blue-50 text-blue-800 border border-blue-200">
                                  {wo.category || 'Paket WO'}
                                </span>
                              </div>
                              <div className="font-bold text-slate-900 text-xs mt-1 leading-snug">{wo.customerName}</div>
                              <div className="text-[10.5px] font-semibold text-indigo-800 mt-0.5 truncate">
                                {wo.vendor || '—'}
                              </div>
                            </div>
                          </div>
                          {linkedSweeping ? (
                            <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-300 shrink-0">
                              Sudah Dibuat
                            </span>
                          ) : isEligible ? (
                            <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-blue-50 text-blue-700 border border-blue-200 shrink-0">
                              Siap Sweeping
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-100 text-slate-600 border border-slate-200 shrink-0">
                              Belum Siap
                            </span>
                          )}
                        </div>

                        <div className="grid grid-cols-2 gap-1.5 text-[10px]">
                          <div className="bg-slate-50 p-2 rounded-lg border border-slate-100">
                            <span className="text-slate-400 block mb-0.5">TUG-9 (Ambil)</span>
                            <span className={`inline-block font-bold px-1.5 py-0.5 rounded border text-[9.5px] ${tug9.cls}`}>{tug9.label}</span>
                          </div>
                          <div className="bg-slate-50 p-2 rounded-lg border border-slate-100">
                            <span className="text-slate-400 block mb-0.5">TUG-10 (Retur)</span>
                            <span className={`inline-block font-bold px-1.5 py-0.5 rounded border text-[9.5px] ${tug10.cls}`}>{tug10.label}</span>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 pt-2 border-t border-slate-100">
                          {!isEligible ? (
                            <div className="w-full py-2 px-2.5 bg-slate-100 text-slate-500 border border-slate-200 rounded-lg font-bold text-[11px] flex items-center justify-center gap-1.5">
                              <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                              <span>{getShortLockLabel(eligibility.reason)}</span>
                            </div>
                          ) : linkedSweeping ? (
                            <>
                              <button
                                type="button"
                                onClick={() => handleOpenPreviewSweeping(linkedSweeping)}
                                className="flex-1 py-2 px-2.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 rounded-lg font-bold text-[11px] flex items-center justify-center gap-1.5 transition cursor-pointer"
                              >
                                <Eye className="w-3.5 h-3.5 shrink-0" />
                                <span>Lihat Sweeping ({linkedSweeping.nomorSweeping})</span>
                              </button>
                              {canCreateSweeping && linkedSweeping.status === 'DRAFT' && linkedSweeping.woIds.length === 1 && (
                                <button
                                  type="button"
                                  onClick={() => setSelectedWoForSweeping(wo)}
                                  className="w-9 h-9 bg-amber-50 hover:bg-amber-100 text-amber-700 border border-amber-200 rounded-lg inline-flex items-center justify-center shrink-0 transition cursor-pointer"
                                  title="Edit dokumen Sweeping"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setSelectedWoForSweeping(wo)}
                              className="w-full py-2 px-3 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-bold text-[11px] flex items-center justify-center gap-1.5 shadow-2xs transition cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5 shrink-0" />
                              <span>Buat Sweeping Material</span>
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
                    {canCreateSweeping && <th className="py-3 px-2 text-center w-[5%]">✓</th>}
                    <th className="py-3 px-3 w-[18%]">WO &amp; SPK</th>
                    <th className="py-3 px-3 w-[21%]">Pelanggan &amp; Vendor</th>
                    <th className="py-3 px-3 text-center w-[14%]">TUG-9</th>
                    <th className="py-3 px-3 text-center w-[14%]">TUG-10</th>
                    <th className="py-3 px-3 text-center w-[13%]">Status</th>
                    <th className="py-3 px-3 text-center w-[15%]">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredActiveWos.length === 0 ? (
                    <tr>
                      <td colSpan={canCreateSweeping ? 7 : 6} className="py-12 text-center text-slate-400">
                        <Boxes className="w-10 h-10 mx-auto mb-2 opacity-30 text-blue-500" />
                        Tidak ada Work Order yang sesuai dengan filter saat ini.
                      </td>
                    </tr>
                  ) : (
                    filteredActiveWos
                      .slice(
                        (Math.min(woPage, Math.max(1, Math.ceil(filteredActiveWos.length / woPageSize))) - 1) * woPageSize,
                        Math.min(woPage, Math.max(1, Math.ceil(filteredActiveWos.length / woPageSize))) * woPageSize
                      )
                      .map((wo) => {
                      const eligibility = checkWoSweepingEligibility(wo);
                      const isEligible = eligibility.eligible;
                      const tug9 = getWoTug9Badge(wo);
                      const tug10 = getWoTug10Badge(wo, tug9.done);
                      const giInfo = getWoPickupGiSummary(wo);
                      const linkedSweeping = woToSweepingMap.get(wo.id);
                      const hasReturGi = Boolean((wo.returGiNumber || '').trim());

                      return (
                        <tr key={wo.id} className="hover:bg-slate-50/80 transition-colors divide-x divide-slate-200">
                          {canCreateSweeping && (
                            <td className="py-3 px-2.5 text-center align-middle">
                              <input
                                type="checkbox"
                                disabled={!isEligible || Boolean(linkedSweeping)}
                                checked={tabSelectedWoIds.includes(wo.id)}
                                onChange={() =>
                                  setTabSelectedWoIds((prev) =>
                                    prev.includes(wo.id) ? prev.filter((id) => id !== wo.id) : [...prev, wo.id]
                                  )
                                }
                                title={
                                  linkedSweeping
                                    ? 'WO ini sudah memiliki dokumen Sweeping'
                                    : !isEligible
                                    ? eligibility.reason
                                    : 'Centang untuk menggabungkan beberapa WO dalam satu Sweeping'
                                }
                                className="w-4 h-4 rounded text-blue-600 cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
                              />
                            </td>
                          )}
                          {/* 1. WO & NOMOR SPK */}
                          <td className="py-3 px-3.5 align-middle">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-mono font-bold text-blue-700 text-xs">
                                {wo.noWorkOrder || wo.id}
                              </span>
                              <span className="text-[9.5px] px-1.5 py-0.2 rounded font-semibold bg-blue-50 text-blue-800 border border-blue-200">
                                {wo.category || 'Paket WO'}
                              </span>
                            </div>
                            <div className="font-mono text-[10.5px] font-semibold text-slate-700 bg-slate-50 px-2 py-1 rounded-md border border-slate-200 mt-1.5 truncate max-w-[210px]" title={wo.spkNumber || '—'}>
                              SPK: {wo.spkNumber || '—'}
                            </div>
                          </td>

                          {/* 2. PELANGGAN & VENDOR */}
                          <td className="py-3 px-3.5 align-middle">
                            <div className="font-bold text-slate-900 text-xs leading-snug">
                              {wo.customerName}
                            </div>
                            <div className="text-[10.5px] text-slate-500 mt-0.5 whitespace-normal break-words leading-snug" title={wo.location || 'UP3 Banten Selatan'}>
                              📍 {wo.location || 'UP3 Banten Selatan'}
                            </div>
                            <div className="text-[10.5px] font-bold text-indigo-800 mt-1 flex items-center gap-1">
                              <Building2 className="w-3 h-3 text-indigo-600 shrink-0" />
                              <span className="truncate">{wo.vendor || '—'}</span>
                            </div>
                          </td>

                          {/* 3. PENGAMBILAN (TUG-9 & GI) */}
                          <td className="py-3 px-3 text-center align-middle">
                            <div className="inline-flex flex-col items-center gap-1">
                              <span className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full border ${tug9.cls}`}>
                                {tug9.label}
                              </span>
                              {giInfo.hasSapSj && (
                                giInfo.allFilled ? (
                                  <span
                                    className="font-mono text-[10px] font-bold text-emerald-700 bg-emerald-50/70 px-2 py-0.2 rounded border border-emerald-200 max-w-[155px] truncate"
                                    title={`No. GI Pengambilan: ${giInfo.giDisplay}`}
                                  >
                                    GI: {giInfo.giDisplay} ✓
                                  </span>
                                ) : giInfo.filledSap > 0 ? (
                                  <span className="text-[10px] font-semibold text-amber-700 bg-amber-50 px-2 py-0.2 rounded border border-amber-200">
                                    ⚠️ GI Sebagian ({giInfo.filledSap}/{giInfo.totalSap})
                                  </span>
                                ) : (
                                  <span className="text-[10px] font-semibold text-amber-700 bg-amber-50 px-2 py-0.2 rounded border border-amber-200">
                                    ⚠️ Belum Input No. GI
                                  </span>
                                )
                              )}
                            </div>
                          </td>

                          {/* 4. PENYELESAIAN (CLOSEOUT & TUG-10) */}
                          <td className="py-3 px-3 text-center align-middle">
                            <div className="inline-flex flex-col items-center gap-1">
                              <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${tug10.cls}`}>
                                {tug10.hasRetur && <RotateCcw className="w-3 h-3 shrink-0" />}
                                <span>{tug10.label}</span>
                              </span>
                              {tug10.done && tug10.hasRetur && (
                                hasReturGi ? (
                                  <span
                                    className="font-mono text-[10px] font-bold text-emerald-700 bg-emerald-50/70 px-2 py-0.2 rounded border border-emerald-200 max-w-[155px] truncate"
                                    title={`No. GI Retur: ${wo.returGiNumber}`}
                                  >
                                    GI Retur: {wo.returGiNumber} ✓
                                  </span>
                                ) : (
                                  <span className="text-[10px] font-semibold text-amber-700 bg-amber-50 px-2 py-0.2 rounded border border-amber-200">
                                    ⚠️ Belum GI Retur
                                  </span>
                                )
                              )}
                            </div>
                          </td>

                          {/* 5. STATUS SWEEPING */}
                          <td className="py-3 px-3 text-center align-middle">
                            {linkedSweeping ? (
                              <div className="inline-flex flex-col items-center gap-0.5">
                                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-300">
                                  <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0" />
                                  <span>Sudah Dibuat</span>
                                </span>
                                <span className="font-mono text-[10px] font-bold text-blue-700 mt-0.5">
                                  {linkedSweeping.nomorSweeping}
                                </span>
                                <span className="text-[9.5px] text-slate-500">
                                  {linkedSweeping.status === 'DISETUJUI_GUDANG'
                                    ? 'Disetujui Gudang'
                                    : linkedSweeping.status === 'DIVERIFIKASI_PENGAWAS'
                                    ? 'Menunggu Gudang'
                                    : 'Menunggu Pengawas'}
                                </span>
                              </div>
                            ) : isEligible ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
                                <Check className="w-3 h-3 shrink-0" />
                                <span>Siap Dibuat Sweeping</span>
                              </span>
                            ) : (
                              <div className="inline-flex flex-col items-center gap-0.5 max-w-[155px]">
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-600 border border-slate-200">
                                  Belum Siap
                                </span>
                                <span className="text-[9.5px] text-slate-400 leading-tight">
                                  {getShortLockLabel(eligibility.reason)}
                                </span>
                              </div>
                            )}
                          </td>

                          {/* 6. AKSI */}
                          <td className="py-3 px-3.5 text-center align-middle">
                            <div className="flex items-center gap-1.5 justify-center">
                              {!isEligible ? (
                                <div
                                  className="flex-1 py-2 px-2.5 bg-slate-100 text-slate-500 border border-slate-200 rounded-xl font-bold text-[11px] flex items-center justify-center gap-1.5 cursor-not-allowed select-none"
                                  title={eligibility.reason}
                                >
                                  <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                  <span>{getShortLockLabel(eligibility.reason)}</span>
                                </div>
                              ) : linkedSweeping ? (
                                <div className="flex items-center gap-1 flex-1">
                                  <button
                                    type="button"
                                    onClick={() => handleOpenPreviewSweeping(linkedSweeping)}
                                    className="flex-1 py-2 px-2.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 transition cursor-pointer"
                                    title={`Lihat & cetak dokumen ${linkedSweeping.nomorSweeping}`}
                                  >
                                    <Eye className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                                    <span>Lihat Sweeping ✓</span>
                                  </button>
                                  {canCreateSweeping && linkedSweeping.status === 'DRAFT' && linkedSweeping.woIds.length === 1 && (
                                    <button
                                      type="button"
                                      onClick={() => setSelectedWoForSweeping(wo)}
                                      className="p-2 bg-white hover:bg-blue-50 text-blue-700 border border-slate-200 hover:border-blue-300 rounded-xl transition cursor-pointer"
                                      title="Edit TTD atau perbarui dokumen Sweeping"
                                    >
                                      <Pencil className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setSelectedWoForSweeping(wo)}
                                  className="flex-1 py-2 px-3 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 shadow-2xs transition active:scale-[0.98] cursor-pointer"
                                  title="Buat lembar Sweeping Material resmi PLN untuk WO ini"
                                >
                                  <Plus className="w-3.5 h-3.5 shrink-0" />
                                  <span>Buat Sweeping</span>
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
              currentPage={Math.min(woPage, Math.max(1, Math.ceil(filteredActiveWos.length / woPageSize)))}
              totalItems={filteredActiveWos.length}
              itemsPerPage={woPageSize}
              onPageChange={setWoPage}
              onItemsPerPageChange={setWoPageSize}
              pageSizeOptions={[5, 10, 25, 50]}
            />
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 2: DOKUMEN & PERSETUJUAN SWEEPING                                     */}
      {/* ========================================================================= */}
      {activeMainTab === 'ARSIP' && (
        <div className="space-y-4">
          {/* Summary KPI Cards - Urutan Alur Kerja: Total -> Menunggu Pengawas -> Menunggu Gudang -> Disetujui */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div 
              onClick={() => { setStatusFilter('ALL'); setArsipPage(1); }}
              className={`p-3.5 rounded-xl border transition cursor-pointer shadow-2xs ${
                statusFilter === 'ALL' 
                  ? 'bg-blue-50/60 border-blue-400 ring-2 ring-blue-500/20' 
                  : 'bg-white border-slate-200/90 hover:border-slate-300'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-slate-600">Semua Dokumen</span>
                <div className="w-6 h-6 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center">
                  <ClipboardCheck className="w-3.5 h-3.5" />
                </div>
              </div>
              <div className="text-xl font-black text-slate-900 font-mono mt-1.5">{stats.total}</div>
              <div className="text-[10px] text-slate-400 mt-0.5">Total dokumen sweeping</div>
            </div>

            <div 
              onClick={() => { setStatusFilter('DRAFT'); setArsipPage(1); }}
              className={`p-3.5 rounded-xl border transition cursor-pointer shadow-2xs ${
                statusFilter === 'DRAFT' 
                  ? 'bg-amber-50/60 border-amber-400 ring-2 ring-amber-500/20' 
                  : 'bg-white border-slate-200/90 hover:border-slate-300'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-amber-800">Menunggu Pengawas</span>
                <div className="w-6 h-6 rounded-lg bg-amber-100 text-amber-700 flex items-center justify-center">
                  <Clock className="w-3.5 h-3.5" />
                </div>
              </div>
              <div className="text-xl font-black text-amber-900 font-mono mt-1.5">{stats.draft}</div>
              <div className="text-[10px] text-amber-700 mt-0.5">Perlu verifikasi pengawas</div>
            </div>

            <div 
              onClick={() => { setStatusFilter('DIVERIFIKASI_PENGAWAS'); setArsipPage(1); }}
              className={`p-3.5 rounded-xl border transition cursor-pointer shadow-2xs ${
                statusFilter === 'DIVERIFIKASI_PENGAWAS' 
                  ? 'bg-blue-50/60 border-blue-400 ring-2 ring-blue-500/20' 
                  : 'bg-white border-slate-200/90 hover:border-slate-300'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-blue-800">Menunggu Gudang</span>
                <div className="w-6 h-6 rounded-lg bg-blue-100 text-blue-700 flex items-center justify-center">
                  <ShieldCheck className="w-3.5 h-3.5" />
                </div>
              </div>
              <div className="text-xl font-black text-blue-900 font-mono mt-1.5">{stats.verified}</div>
              <div className="text-[10px] text-blue-600 mt-0.5">Sudah dicek pengawas</div>
            </div>

            <div 
              onClick={() => { setStatusFilter('DISETUJUI_GUDANG'); setArsipPage(1); }}
              className={`p-3.5 rounded-xl border transition cursor-pointer shadow-2xs ${
                statusFilter === 'DISETUJUI_GUDANG' 
                  ? 'bg-emerald-50/60 border-emerald-400 ring-2 ring-emerald-500/20' 
                  : 'bg-white border-slate-200/90 hover:border-slate-300'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-emerald-800">Disetujui Final</span>
                <div className="w-6 h-6 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                </div>
              </div>
              <div className="text-xl font-black text-emerald-900 font-mono mt-1.5">{stats.approved}</div>
              <div className="text-[10px] text-emerald-600 mt-0.5">Disahkan Gudang &amp; terkunci</div>
            </div>
          </div>

          {/* Search & Filter Bar */}
          <div className="bg-white rounded-xl border border-slate-200/90 p-3 shadow-2xs flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => {
                  setSearchTerm(e.target.value);
                  setArsipPage(1);
                }}
                placeholder="Cari No. Sweeping, No. WO, No. SPK, Pekerjaan, atau Vendor..."
                className="w-full pl-9 pr-8 py-1.5 text-xs bg-slate-50 hover:bg-slate-100/70 border border-slate-200 rounded-lg font-medium text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 focus:bg-white transition"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 md:inline-flex p-1 bg-slate-100 rounded-lg border border-slate-200 shrink-0 gap-1 w-full md:w-auto">
              <button
                type="button"
                onClick={() => { setStatusFilter('ALL'); setArsipPage(1); }}
                className={`px-2.5 md:px-3 py-1.5 rounded-md text-[11px] md:text-xs font-bold transition whitespace-nowrap text-center cursor-pointer ${
                  statusFilter === 'ALL'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Semua ({stats.total})
              </button>
              <button
                type="button"
                onClick={() => { setStatusFilter('DRAFT'); setArsipPage(1); }}
                className={`px-2.5 md:px-3 py-1.5 rounded-md text-[11px] md:text-xs font-bold transition whitespace-nowrap text-center cursor-pointer ${
                  statusFilter === 'DRAFT'
                    ? 'bg-white text-amber-800 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Menunggu Pengawas ({stats.draft})
              </button>
              <button
                type="button"
                onClick={() => { setStatusFilter('DIVERIFIKASI_PENGAWAS'); setArsipPage(1); }}
                className={`px-2.5 md:px-3 py-1.5 rounded-md text-[11px] md:text-xs font-bold transition whitespace-nowrap text-center cursor-pointer ${
                  statusFilter === 'DIVERIFIKASI_PENGAWAS'
                    ? 'bg-white text-blue-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Menunggu Gudang ({stats.verified})
              </button>
              <button
                type="button"
                onClick={() => { setStatusFilter('DISETUJUI_GUDANG'); setArsipPage(1); }}
                className={`px-2.5 md:px-3 py-1.5 rounded-md text-[11px] md:text-xs font-bold transition whitespace-nowrap text-center cursor-pointer ${
                  statusFilter === 'DISETUJUI_GUDANG'
                    ? 'bg-white text-emerald-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Disetujui Final ({stats.approved})
              </button>
            </div>
          </div>

          {/* Tabel Dokumen Sweeping — Mobile Cards (< md) + Desktop 6 Kolom (md+) */}
          <div className="bg-white rounded-xl border border-slate-200/90 shadow-2xs overflow-hidden">
            {/* MOBILE CARD VIEW (< md) */}
            <div className="md:hidden divide-y divide-slate-100">
              {filteredSweepings.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-400">
                  <ClipboardCheck className="w-8 h-8 mx-auto mb-2 opacity-30 text-blue-500" />
                  Belum ada dokumen Sweeping Material yang sesuai filter.
                </div>
              ) : (
                filteredSweepings
                  .slice(
                    (Math.min(arsipPage, Math.max(1, Math.ceil(filteredSweepings.length / arsipPageSize))) - 1) * arsipPageSize,
                    Math.min(arsipPage, Math.max(1, Math.ceil(filteredSweepings.length / arsipPageSize))) * arsipPageSize
                  )
                  .map((swp) => {
                    const liveItems = resolveSweepingItemsWithLiveGi(
                      swp.items,
                      swp.woIds || [],
                      workOrders,
                      vendorPickupTransactions
                    );
                    const missingPickupGi = liveItems.some(
                      (it) => (it.volPengambilan || 0) > 0 && (!it.noTug9 || it.noTug9 === '—')
                    );
                    const missingReturGi = liveItems.some(
                      (it) => (it.volDikembalikan || 0) > 0 && (!it.noTug10 || it.noTug10 === '—')
                    );
                    const isGiComplete = !missingPickupGi && !missingReturGi;
                    const jenisCount = groupSavedSweepingItems(liveItems).length;
                    const canVerifyPengawas =
                      swp.status === 'DRAFT' && (currentRole === 'Pengawas' || currentRole === 'Super Admin');
                    const canApproveGudang =
                      swp.status === 'DIVERIFIKASI_PENGAWAS' && (currentRole === 'Admin Gudang' || currentRole === 'Super Admin');

                    return (
                      <div key={swp.id} className="p-3.5 space-y-2.5">
                        {/* Header: No. Sweeping + Status */}
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-mono font-bold text-blue-700 text-xs truncate">{swp.nomorSweeping}</div>
                            <div className="text-[10px] text-slate-500 mt-0.5 flex items-center gap-1">
                              <Calendar className="w-3 h-3 text-slate-400 shrink-0" />
                              <span>{swp.tanggal || new Date(swp.createdAt).toLocaleDateString('id-ID')}</span>
                            </div>
                          </div>
                          {swp.status === 'DISETUJUI_GUDANG' ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-300 shrink-0">
                              <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0" />
                              <span>Disetujui ✓</span>
                            </span>
                          ) : swp.status === 'DIVERIFIKASI_PENGAWAS' ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-blue-50 text-blue-800 border border-blue-200 shrink-0">
                              <ShieldCheck className="w-3 h-3 text-blue-600 shrink-0" />
                              <span>Menunggu Gudang</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200 shrink-0">
                              <Clock className="w-3 h-3 text-amber-600 shrink-0" />
                              <span>Menunggu Pengawas</span>
                            </span>
                          )}
                        </div>

                        {/* Pekerjaan & Vendor */}
                        <div className="space-y-1">
                          <div className="font-bold text-slate-900 text-xs leading-snug">{swp.namaPekerjaan}</div>
                          <div className="text-[11px] font-semibold text-slate-700 flex items-center gap-1.5">
                            <Building2 className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                            <span className="truncate">{swp.pelaksana}</span>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                            {swp.woIds.map((id) => (
                              <span key={id} className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200">
                                {id}
                              </span>
                            ))}
                            <span className="text-[10px] text-slate-500 font-semibold">• {jenisCount} Material</span>
                            {isGiComplete ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
                                <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0" />
                                <span>GI Lengkap</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-300">
                                <AlertTriangle className="w-3 h-3 text-amber-600 shrink-0" />
                                <span>
                                  {missingPickupGi && missingReturGi
                                    ? 'Kurang GI Ambil & Retur'
                                    : missingPickupGi
                                    ? 'Kurang GI Ambil'
                                    : 'Kurang GI Retur'}
                                </span>
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Footer Aksi Compact & Simetris */}
                        <div className="flex items-center gap-1.5 pt-2 border-t border-slate-100">
                          {canVerifyPengawas && (
                            <button
                              type="button"
                              onClick={() => setSigActionTarget({ swp, mode: 'PENGAWAS' })}
                              className="flex-1 py-2 px-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold inline-flex items-center justify-center gap-1 transition cursor-pointer"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                              <span>Verifikasi</span>
                            </button>
                          )}

                          {canApproveGudang && (
                            <button
                              type="button"
                              onClick={() => {
                                if (!isGiComplete) {
                                  showToast(
                                    '⛔ Nomor Good Issue (GI) belum lengkap! Lengkapi Nomor GI TUG-9/TUG-10 di menu Mutasi Material terlebih dahulu sebelum menyetujui final.'
                                  );
                                  return;
                                }
                                setSigActionTarget({ swp, mode: 'GUDANG' });
                              }}
                              className={`flex-1 py-2 px-2.5 rounded-lg text-[11px] font-bold inline-flex items-center justify-center gap-1 transition cursor-pointer ${
                                isGiComplete
                                  ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                                  : 'bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300'
                              }`}
                            >
                              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                              <span>Setujui</span>
                            </button>
                          )}

                          {(canVerifyPengawas || canApproveGudang) && (
                            <button
                              type="button"
                              onClick={() => {
                                setRejectSwpTarget(swp);
                                setRejectSwpReason('');
                              }}
                              className="flex-1 py-2 px-2.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-[11px] font-bold inline-flex items-center justify-center gap-1 transition cursor-pointer"
                            >
                              <XCircle className="w-3.5 h-3.5 shrink-0" />
                              <span>Revisi</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => setPreviewSweeping({ ...swp, items: liveItems })}
                            className="flex-1 py-2 px-2.5 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-lg text-[11px] font-bold inline-flex items-center justify-center gap-1 transition cursor-pointer"
                          >
                            <Printer className="w-3.5 h-3.5 shrink-0" />
                            <span>Cetak</span>
                          </button>

                          {(swp.status !== 'DISETUJUI_GUDANG' || currentRole === 'Super Admin') && (
                            <DeleteActionButton
                              size="md"
                              onClick={() => {
                                if (confirm(`Hapus dokumen sweeping ${swp.nomorSweeping}?`)) {
                                  deleteSweeping(swp.id);
                                }
                              }}
                              title="Hapus Dokumen Sweeping"
                            />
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
                    <th className="py-3 px-3.5 w-[18%]">No. Sweeping</th>
                    <th className="py-3 px-3 w-[22%]">Pekerjaan &amp; SPK</th>
                    <th className="py-3 px-3 w-[19%]">Vendor &amp; WO</th>
                    <th className="py-3 px-2.5 text-center w-[11%]">GI</th>
                    <th className="py-3 px-2.5 text-center w-[13%]">Status</th>
                    <th className="py-3 px-3.5 text-center w-[17%]">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredSweepings.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-12 text-center text-slate-400">
                        <ClipboardCheck className="w-10 h-10 mx-auto mb-2 opacity-30 text-blue-500" />
                        Belum ada dokumen Sweeping Material yang sesuai filter.
                      </td>
                    </tr>
                  ) : (
                    filteredSweepings
                      .slice(
                        (Math.min(arsipPage, Math.max(1, Math.ceil(filteredSweepings.length / arsipPageSize))) - 1) * arsipPageSize,
                        Math.min(arsipPage, Math.max(1, Math.ceil(filteredSweepings.length / arsipPageSize))) * arsipPageSize
                      )
                      .map((swp) => {
                      const liveItems = resolveSweepingItemsWithLiveGi(
                        swp.items,
                        swp.woIds || [],
                        workOrders,
                        vendorPickupTransactions
                      );
                      const missingPickupGi = liveItems.some(
                        (it) => (it.volPengambilan || 0) > 0 && (!it.noTug9 || it.noTug9 === '—')
                      );
                      const missingReturGi = liveItems.some(
                        (it) => (it.volDikembalikan || 0) > 0 && (!it.noTug10 || it.noTug10 === '—')
                      );
                      const isGiComplete = !missingPickupGi && !missingReturGi;
                      const jenisCount = groupSavedSweepingItems(liveItems).length;

                      const canVerifyPengawas =
                        swp.status === 'DRAFT' && (currentRole === 'Pengawas' || currentRole === 'Super Admin');
                      const canApproveGudang =
                        swp.status === 'DIVERIFIKASI_PENGAWAS' && (currentRole === 'Admin Gudang' || currentRole === 'Super Admin');

                      return (
                        <tr key={swp.id} className="hover:bg-slate-50/70 transition-colors">
                          {/* 1. NO. SWEEPING & TANGGAL */}
                          <td className="py-3 px-3.5 align-middle">
                            <span
                              className="font-mono font-bold text-blue-700 text-[11px] block truncate"
                              title={swp.nomorSweeping}
                            >
                              {swp.nomorSweeping}
                            </span>
                            <div className="text-[10px] text-slate-500 mt-1 flex items-center gap-1">
                              <Calendar className="w-3 h-3 text-slate-400 shrink-0" />
                              <span>{swp.tanggal || new Date(swp.createdAt).toLocaleDateString('id-ID')}</span>
                            </div>
                          </td>

                          {/* 2. PEKERJAAN & NO. SPK */}
                          <td className="py-3 px-3 align-middle">
                            <div className="font-semibold text-slate-900 leading-snug text-xs line-clamp-2" title={swp.namaPekerjaan}>
                              {swp.namaPekerjaan}
                            </div>
                            <div
                              className="font-mono text-[10px] font-semibold text-slate-600 bg-slate-50 px-1.5 py-0.5 rounded border border-slate-200 mt-1 truncate max-w-full"
                              title={`SPK: ${swp.noSpk}`}
                            >
                              SPK: {swp.noSpk}
                            </div>
                          </td>

                          {/* 3. VENDOR & CAKUPAN WO */}
                          <td className="py-3 px-3.5 align-middle">
                            <div className="text-xs font-bold text-slate-800 flex items-center gap-1.5 leading-snug">
                              <Building2 className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                              <span className="truncate">{swp.pelaksana}</span>
                            </div>
                            <div className="flex flex-wrap items-center gap-1 mt-1.5">
                              {swp.woIds.map((id) => (
                                <span key={id} className="font-mono text-[9.5px] font-bold px-1.5 py-0.2 rounded bg-blue-50 text-blue-700 border border-blue-200">
                                  {id}
                                </span>
                              ))}
                              <span className="text-[10px] text-slate-500 font-semibold ml-0.5">
                                • {jenisCount} Material
                              </span>
                            </div>
                          </td>

                          {/* 4. KELENGKAPAN NO. GI */}
                          <td className="py-3 px-3 text-center align-middle">
                            {isGiComplete ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-300">
                                <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0" />
                                <span>No. GI Lengkap</span>
                              </span>
                            ) : (
                              <div className="inline-flex flex-col items-center gap-0.5">
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-300">
                                  <AlertTriangle className="w-3 h-3 text-amber-600 shrink-0" />
                                  <span>GI Belum Lengkap</span>
                                </span>
                                <span className="text-[9.5px] text-amber-700 font-medium">
                                  {missingPickupGi && missingReturGi
                                    ? 'Kurang GI Ambil & Retur'
                                    : missingPickupGi
                                    ? 'Kurang GI Pengambilan'
                                    : 'Kurang GI Retur'}
                                </span>
                              </div>
                            )}
                          </td>

                          {/* 5. STATUS PENGESAHAN */}
                          <td className="py-3 px-3 text-center align-middle">
                            {swp.status === 'DISETUJUI_GUDANG' ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-300">
                                <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0" />
                                <span>Disetujui Gudang ✓</span>
                              </span>
                            ) : swp.status === 'DIVERIFIKASI_PENGAWAS' ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-blue-50 text-blue-800 border border-blue-200">
                                <ShieldCheck className="w-3 h-3 text-blue-600 shrink-0" />
                                <span>Menunggu Gudang</span>
                              </span>
                            ) : (
                              <div className="inline-flex flex-col items-center gap-1">
                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                                  <Clock className="w-3 h-3 text-amber-600 shrink-0" />
                                  <span>Menunggu Pengawas</span>
                                </span>
                                {swp.rejectionReason && (
                                  <span
                                    className="text-[9.5px] font-semibold text-rose-700 bg-rose-50 px-2 py-0.5 rounded border border-rose-200 max-w-[155px] line-clamp-2"
                                    title={`Dikembalikan oleh ${swp.rejectedBy || 'Pemeriksa'}: ${swp.rejectionReason}`}
                                  >
                                    Revisi: {swp.rejectionReason}
                                  </span>
                                )}
                              </div>
                            )}
                          </td>

                          {/* 6. AKSI BERLABEL TEKS JELAS (WRAP RAPI TANPA OVERFLOW) */}
                          <td className="py-3 px-3.5 text-center align-middle">
                            <div className="flex flex-wrap items-center justify-center gap-1">
                              {canVerifyPengawas && (
                                <button
                                  type="button"
                                  onClick={() => setSigActionTarget({ swp, mode: 'PENGAWAS' })}
                                  className="px-2 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[10.5px] font-bold inline-flex items-center gap-1 shadow-2xs transition cursor-pointer"
                                  title="Tanda tangan & sahkan verifikasi Pengawas"
                                >
                                  <CheckCircle2 className="w-3 h-3 shrink-0" />
                                  <span>Verifikasi</span>
                                </button>
                              )}

                              {canApproveGudang && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (!isGiComplete) {
                                      showToast(
                                        '⛔ Nomor Good Issue (GI) belum lengkap! Lengkapi Nomor GI TUG-9/TUG-10 di menu Mutasi Material terlebih dahulu sebelum menyetujui final.'
                                      );
                                      return;
                                    }
                                    setSigActionTarget({ swp, mode: 'GUDANG' });
                                  }}
                                  className={`px-2 py-1 rounded-lg text-[10.5px] font-bold inline-flex items-center gap-1 shadow-2xs transition cursor-pointer ${
                                    isGiComplete
                                      ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                                      : 'bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300'
                                  }`}
                                  title={
                                    isGiComplete
                                      ? 'Tanda tangan & setujui final dokumen Sweeping oleh Gudang'
                                      : 'Lengkapi Nomor GI di menu Mutasi Material terlebih dahulu'
                                  }
                                >
                                  <CheckCircle2 className="w-3 h-3 shrink-0" />
                                  <span>Setujui</span>
                                </button>
                              )}

                              {(canVerifyPengawas || canApproveGudang) && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setRejectSwpTarget(swp);
                                    setRejectSwpReason('');
                                  }}
                                  className="px-2 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-[10.5px] font-bold inline-flex items-center gap-1 transition cursor-pointer"
                                  title="Kembalikan dokumen Sweeping untuk revisi"
                                >
                                  <XCircle className="w-3 h-3 shrink-0" />
                                  <span>Revisi</span>
                                </button>
                              )}

                              <button
                                type="button"
                                onClick={() => setPreviewSweeping({ ...swp, items: liveItems })}
                                className="px-2 py-1 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-lg text-[10.5px] font-bold inline-flex items-center gap-1 transition cursor-pointer"
                                title="Lihat, Cetak PDF, atau Unduh Excel"
                              >
                                <Printer className="w-3 h-3 shrink-0" />
                                <span>Cetak</span>
                              </button>

                              {(swp.status !== 'DISETUJUI_GUDANG' || currentRole === 'Super Admin') && (
                                <DeleteActionButton
                                  size="sm"
                                  onClick={() => {
                                    if (confirm(`Hapus dokumen sweeping ${swp.nomorSweeping}?`)) {
                                      deleteSweeping(swp.id);
                                    }
                                  }}
                                  title="Hapus Dokumen Sweeping"
                                />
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
              currentPage={Math.min(arsipPage, Math.max(1, Math.ceil(filteredSweepings.length / arsipPageSize)))}
              totalItems={filteredSweepings.length}
              itemsPerPage={arsipPageSize}
              onPageChange={setArsipPage}
              onItemsPerPageChange={setArsipPageSize}
              pageSizeOptions={[5, 10, 25, 50]}
            />
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 1-KLIK SWEEPING MATERIAL DARI WO TERTENTU (FORMAT PERSIS FOTO PLN)   */}
      {/* ========================================================================= */}
      {selectedWoForSweeping && (
        <SweepingWoModal
          wo={selectedWoForSweeping}
          transactions={vendorPickupTransactions}
          onClose={() => setSelectedWoForSweeping(null)}
        />
      )}

      {/* ========================================================================= */}
      {/* MODAL BUAT SWEEPING MATERIAL GABUNGAN (MULTI-WO)                          */}
      {/* ========================================================================= */}
      {isCreateModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 md:p-6 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-4xl w-full shadow-2xl border border-slate-200 overflow-hidden my-auto max-h-[92vh] flex flex-col">
            {/* Modal Header */}
            <div className="p-4 bg-gradient-to-r from-blue-900 to-indigo-900 text-white flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                <ClipboardCheck className="w-5 h-5 text-blue-300" />
                <div>
                  <h3 className="text-sm font-bold">Buat Dokumen Sweeping Material Gabungan (Multi-WO)</h3>
                  <p className="text-[11px] text-blue-200">
                    Step {step} dari 2: {step === 1 ? 'Pilih Vendor & Centang WO yang Dimasukkan' : 'Review & Rekapitulasi Material TUG 9 vs Terpasang vs TUG 10'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsCreateModalOpen(false)}
                className="p-1 rounded-lg text-white/70 hover:text-white hover:bg-white/10 transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-5 overflow-y-auto flex-1 space-y-5 text-xs">
              {step === 1 && (
                <div className="space-y-4">
                  {/* Pilih Vendor */}
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5">
                      1. Pilih Rekanan Vendor Pelaksana <span className="text-rose-500">*</span>
                    </label>
                    <select
                      value={selectedVendor}
                      onChange={(e) => {
                        setSelectedVendor(e.target.value);
                        setSelectedWoIds([]);
                      }}
                      className="w-full px-3.5 py-2.5 text-xs bg-slate-50 border border-slate-300 rounded-xl font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                    >
                      {vendorOptions.map((v) => (
                        <option key={v.id} value={v.name}>{v.name}</option>
                      ))}
                    </select>
                  </div>

                  {/* Checklist WO yang dimasukkan kedalam Sweeping */}
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <div>
                        <label className="text-xs font-bold text-slate-800">
                          2. Centang WO yang Dimasukkan ke Dokumen Sweeping <span className="text-rose-500">*</span>
                        </label>
                        <p className="text-[11px] text-slate-500">
                          Pilih satu atau beberapa Work Order untuk direkonsiliasi materialnya secara bersamaan.
                        </p>
                      </div>
                      {eligibleWosForVendor.length > 0 && (
                        <button
                          type="button"
                          onClick={handleToggleSelectAllWos}
                          className="text-[11px] font-bold text-blue-600 hover:text-blue-800 bg-blue-50 px-2.5 py-1 rounded-lg border border-blue-200 transition cursor-pointer"
                        >
                          {selectedWoIds.length === eligibleWosForVendor.length ? 'Batalkan Semua' : `Pilih Semua WO Siap (${eligibleWosForVendor.length})`}
                        </button>
                      )}
                    </div>

                    {availableWosForVendor.length === 0 ? (
                      <div className="p-6 text-center bg-slate-50 border border-slate-200 rounded-xl text-slate-500">
                        Tidak ada Work Order untuk vendor {selectedVendor}.
                      </div>
                    ) : (
                      <div className="border border-slate-200 rounded-xl overflow-hidden divide-y divide-slate-100 max-h-72 overflow-y-auto">
                        {availableWosForVendor.map((wo) => {
                          const isChecked = selectedWoIds.includes(wo.id);
                          const totalMats = (wo.materials || []).length;
                          const takenMats = (wo.materials || []).filter((m) => (m.qtyTaken || 0) > 0).length;
                          const eligibility = checkWoSweepingEligibility(wo);
                          const isAllTaken = eligibility.eligible;
                          const sjCount = (wo.suratJalanList || []).length;

                          return (
                            <label
                              key={wo.id}
                              className={`flex items-start gap-3 p-3 transition ${
                                !isAllTaken
                                  ? 'bg-slate-50/70 opacity-60 cursor-not-allowed select-none'
                                  : isChecked
                                  ? 'bg-blue-50/70 border-l-4 border-blue-600 cursor-pointer'
                                  : 'hover:bg-slate-50 cursor-pointer'
                              }`}
                            >
                              <input
                                type="checkbox"
                                disabled={!isAllTaken}
                                checked={isChecked}
                                onChange={() => isAllTaken && handleToggleWo(wo.id)}
                                className="mt-1 w-4 h-4 rounded text-blue-600 focus:ring-blue-500 cursor-pointer disabled:cursor-not-allowed"
                              />
                              <div className="flex-1 min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-mono font-bold text-blue-700 text-xs">
                                    {wo.noWorkOrder || wo.id}
                                  </span>
                                  <span className="font-mono text-[10px] text-slate-600 bg-slate-100 px-1.5 py-0.2 rounded border border-slate-200">
                                    SPK: {wo.spkNumber || '-'}
                                  </span>
                                  <span className="text-[9.5px] px-1.5 py-0.2 rounded font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200">
                                    {wo.category || 'Paket WO'}
                                  </span>
                                  {!isAllTaken && (
                                    <span
                                      className="text-[9px] px-1.5 py-0.2 rounded font-bold bg-amber-100 text-amber-800 border border-amber-300 flex items-center gap-1"
                                      title={eligibility.reason}
                                    >
                                      <Lock className="w-2.5 h-2.5" />
                                      <span>{eligibility.reason}</span>
                                    </span>
                                  )}
                                </div>
                                <div className="font-semibold text-slate-800 text-[11px] mt-0.5 truncate">
                                  {wo.customerName}
                                </div>
                                <div className="text-[10px] text-slate-500 flex flex-wrap items-center gap-2 mt-1">
                                  <span>📦 {totalMats} Material ({takenMats} diambil)</span>
                                  <span>•</span>
                                  <span>
                                    TUG-9: {wo.suratJalanNumber || 'Belum terbit'}
                                    {sjCount > 1 ? ` (${sjCount} SJ)` : ''}
                                  </span>
                                  {wo.slipReturNumber && (
                                    <>
                                      <span>•</span>
                                      <span>TUG-10: {wo.slipReturNumber}</span>
                                    </>
                                  )}
                                </div>
                              </div>
                            </label>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {step === 2 && (
                <div className="space-y-4">
                  {/* Banner Auto-Lock Relasi TUG-9 & TUG-10 */}
                  <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 text-[11px] text-blue-900 flex items-start gap-2">
                    <Lock className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" />
                    <div>
                      <b className="font-bold">Terkunci Otomatis (Relasi TUG-9 &amp; TUG-10 Vendor):</b> Seluruh baris material, nomor referensi TUG-9, volume terpasang, dan pengembalian TUG-10 ditarik langsung dari dokumen yang telah diisi Vendor dan tidak dapat ditambah atau diubah manual.
                    </div>
                  </div>

                  {/* Header Form Metadata */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 bg-slate-50 p-3.5 rounded-xl border border-slate-200">
                    <div>
                      <label className="block text-[10.5px] font-bold text-slate-700 mb-1">
                        Nama Pekerjaan <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="text"
                        value={namaPekerjaan}
                        onChange={(e) => setNamaPekerjaan(e.target.value)}
                        placeholder="Contoh: PENGGANTIAN KUBIKEL RAWAN GANGGUAN"
                        className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg font-semibold text-slate-900"
                      />
                    </div>
                    <div>
                      <label className="block text-[10.5px] font-bold text-slate-700 mb-1">
                        Nomor SPK <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="text"
                        value={noSpk}
                        onChange={(e) => setNoSpk(e.target.value)}
                        className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg font-mono font-bold text-slate-900"
                      />
                    </div>
                    <div>
                      <label className="block text-[10.5px] font-bold text-slate-700 mb-1">
                        Tanggal Sweeping
                      </label>
                      <input
                        type="text"
                        value={tanggal}
                        onChange={(e) => setTanggal(e.target.value)}
                        className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-slate-800"
                      />
                    </div>
                    <div>
                      <label className="block text-[10.5px] font-bold text-slate-700 mb-1">
                        Lokasi / Unit
                      </label>
                      <input
                        type="text"
                        value={lokasi}
                        onChange={(e) => setLokasi(e.target.value)}
                        className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg font-bold text-slate-800"
                      />
                    </div>
                  </div>

                  {/* Tabel Preview Rekonsiliasi Material (100% Read-Only dari TUG-9 & TUG-10) */}
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <span className="font-bold text-slate-800 text-xs">
                        Rincian Material: Pengambilan (TUG 9) vs Terpasang vs Dikembalikan (TUG 10)
                      </span>
                      <span className="px-2.5 py-1 text-[10px] font-bold text-slate-700 bg-slate-100 border border-slate-300 rounded-lg inline-flex items-center gap-1">
                        <Lock className="w-3 h-3 text-slate-500" />
                        <span>Read-Only ({draftGroups.length} Jenis Material)</span>
                      </span>
                    </div>

                    <div className="border border-slate-200 rounded-xl overflow-x-auto max-h-72 overflow-y-auto">
                      <table className="w-full text-left text-[11px] border-collapse min-w-[780px]">
                        <thead className="bg-slate-100 text-slate-700 text-[10px] font-bold uppercase sticky top-0 z-10">
                          <tr className="divide-x divide-slate-200">
                            <th className="p-2 w-8 text-center">NO</th>
                            <th className="p-2 min-w-[210px]">JENIS MATERIAL</th>
                            <th className="p-2 w-24 text-center bg-blue-50/60">VOL AMBIL</th>
                            <th className="p-2 w-36 bg-blue-50/60">NO. GI PENGAMBILAN</th>
                            <th className="p-2 w-24 text-center bg-emerald-50/60">TERPASANG</th>
                            <th className="p-2 w-24 text-center bg-amber-50/60">RETUR</th>
                            <th className="p-2 w-36 bg-amber-50/60">NO. GI PENGEMBALIAN</th>
                            <th className="p-2 w-28 bg-amber-50/60">KETERANGAN</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200">
                          {draftGroups.map((grp, idx) => {
                            const uniqueTug9 = Array.from(
                              new Set(grp.picks.map((p) => p.ref).filter((r) => r && r !== '—'))
                            );
                            const uniqueTug10 = Array.from(
                              new Set(grp.returs.map((r) => r.tug10).filter((t) => t && t !== '—'))
                            );
                            return (
                              <tr key={grp.material} className="divide-x divide-slate-200 bg-white hover:bg-slate-50/70">
                                <td className="p-2 text-center font-bold text-slate-600">{idx + 1}</td>
                                <td className="p-2 font-semibold text-slate-900 text-xs uppercase">
                                  {grp.material}
                                </td>
                                <td className="p-2 bg-blue-50/20 text-center font-bold font-mono text-blue-900">
                                  {fmtNum(grp.totalPick)} <span className="text-[9.5px] font-sans font-semibold text-slate-500">{grp.unit}</span>
                                </td>
                                <td className="p-2 bg-blue-50/20 font-mono text-[10px] text-slate-800">
                                  {uniqueTug9.length > 0 ? uniqueTug9.join(', ') : '—'}
                                </td>
                                <td className="p-2 bg-emerald-50/20 text-center font-bold font-mono text-emerald-900">
                                  {fmtNum(grp.totalInstalled)} <span className="text-[9.5px] font-sans font-semibold text-slate-500">{grp.unit}</span>
                                </td>
                                <td className="p-2 bg-amber-50/20 text-center font-bold font-mono text-amber-900">
                                  {fmtNum(grp.totalReturned)} <span className="text-[9.5px] font-sans font-semibold text-slate-500">{grp.unit}</span>
                                </td>
                                <td className="p-2 bg-amber-50/20 font-mono text-[10px] text-slate-800">
                                  {grp.totalReturned > 0 && uniqueTug10.length > 0 ? uniqueTug10.join(', ') : '—'}
                                </td>
                                <td className="p-2 bg-amber-50/20 text-[10px] font-semibold text-amber-900 uppercase">
                                  {grp.totalReturned > 0 ? 'SISA MATERIAL (TUG-10)' : 'TERPASANG PENUH'}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="p-4 bg-slate-50 border-t border-slate-200 flex items-center justify-between shrink-0">
              {step === 2 ? (
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-200 rounded-xl transition flex items-center gap-1.5 cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Kembali ke Pilih WO</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setIsCreateModalOpen(false)}
                  className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-200 rounded-xl transition cursor-pointer"
                >
                  Batal
                </button>
              )}

              {step === 1 ? (
                <button
                  type="button"
                  disabled={selectedWoIds.length === 0}
                  onClick={handleProceedToStep2}
                  className={`px-5 py-2 text-xs font-bold rounded-xl shadow-xs transition flex items-center gap-1.5 cursor-pointer ${
                    selectedWoIds.length > 0
                      ? 'bg-blue-600 hover:bg-blue-700 text-white'
                      : 'bg-slate-300 text-slate-500 cursor-not-allowed'
                  }`}
                >
                  <span>Lanjut Rekap Material ({selectedWoIds.length} WO)</span>
                  <ChevronRight className="w-4 h-4" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleSaveSweeping}
                  className="px-6 py-2.5 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-xl shadow-xs transition flex items-center gap-1.5 cursor-pointer"
                >
                  <Check className="w-4 h-4" />
                  <span>Simpan & Terbitkan Dokumen Sweeping</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 6. MODAL PREVIEW & CETAK DOKUMEN SWEEPING RESMI */}
      {previewSweeping && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-2 md:p-6 bg-black/70 backdrop-blur-xs animate-in fade-in duration-150 overflow-y-auto print:p-0 print:bg-white print:fixed print:inset-0">
          <div className="bg-white rounded-2xl max-w-5xl w-full shadow-2xl border border-slate-300 overflow-hidden my-auto max-h-[96vh] flex flex-col print:border-none print:shadow-none print:max-w-none print:max-h-none print:m-0 print:rounded-none">
            {/* Header Toolbar */}
            <div className="p-3.5 bg-slate-900 text-white flex items-center justify-between shrink-0 print:hidden">
              <div className="flex items-center gap-2">
                <Printer className="w-4 h-4 text-blue-400" />
                <span className="font-bold text-xs">
                  Preview Dokumen Cetak Sweeping Material ({previewSweeping.nomorSweeping})
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    exportSavedSweepingToExcel(previewSweeping);
                    showToast(`✓ Berhasil mengunduh ${previewSweeping.nomorSweeping} ke format Excel (.xlsx)!`);
                  }}
                  className="px-3.5 py-1.5 bg-emerald-700 hover:bg-emerald-600 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-xs transition cursor-pointer"
                  title="Unduh format tabel resmi ke Microsoft Excel (.xlsx)"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-200" />
                  <span>Cetak Excel</span>
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-500 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 shadow transition cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Cetak Dokumen (Print / PDF)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewSweeping(null)}
                  className="p-1.5 text-white/70 hover:text-white rounded-lg hover:bg-white/10 transition"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Document Printable Paper Area */}
            <div className="p-6 md:p-10 overflow-y-auto flex-1 bg-white text-black font-sans print:p-4 print:overflow-visible text-[11px] leading-normal">
              {/* Document Title */}
              <div className="text-center font-bold text-base md:text-lg tracking-wider mb-5 uppercase underline decoration-1 underline-offset-4">
                SWEEPING MATERIAL
              </div>

              {/* Two Column Metadata Header Block */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-1 text-xs mb-4 font-semibold">
                <div className="space-y-1">
                  <div className="flex">
                    <span className="w-36 text-slate-700">NAMA PEKERJAAN</span>
                    <span className="mr-2">:</span>
                    <span className="font-bold text-slate-900 uppercase flex-1">{previewSweeping.namaPekerjaan}</span>
                  </div>
                  <div className="flex">
                    <span className="w-36 text-slate-700">NO SPK</span>
                    <span className="mr-2">:</span>
                    <span className="font-mono font-bold text-slate-900 flex-1">{previewSweeping.noSpk}</span>
                  </div>
                  <div className="flex">
                    <span className="w-36 text-slate-700">TANGGAL</span>
                    <span className="mr-2">:</span>
                    <span className="text-slate-900 flex-1">{previewSweeping.tanggal}</span>
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="flex">
                    <span className="w-32 text-slate-700">LOKASI</span>
                    <span className="mr-2">:</span>
                    <span className="font-bold text-slate-900 flex-1">{previewSweeping.lokasi}</span>
                  </div>
                  <div className="flex">
                    <span className="w-32 text-slate-700">PELAKSANA</span>
                    <span className="mr-2">:</span>
                    <span className="font-bold text-slate-900 flex-1 uppercase">{previewSweeping.pelaksana}</span>
                  </div>
                  <div className="flex">
                    <span className="w-32 text-slate-700">NO. DOKUMEN</span>
                    <span className="mr-2">:</span>
                    <span className="font-mono text-slate-700 flex-1">{previewSweeping.nomorSweeping}</span>
                  </div>
                </div>
              </div>

              {/* Exact PLN Sweeping Table Layout */}
              <div className="overflow-x-auto border border-black mb-6">
                <table className="w-full border-collapse text-[10px] text-center">
                  <thead>
                    <tr className="border-b border-black font-bold uppercase bg-slate-50 print:bg-transparent">
                      <th rowSpan={2} className="border-r border-black p-2 w-8">NO</th>
                      <th rowSpan={2} className="border-r border-black p-2 min-w-[220px] text-left">JENIS MATERIAL</th>
                      <th colSpan={4} className="border-r border-black p-1.5">MATERIAL PENGAMBILAN</th>
                      <th colSpan={3} className="border-r border-black p-1.5">MATERIAL TERPASANG</th>
                      <th colSpan={4} className="p-1.5">MATERIAL DIKEMBALIKAN</th>
                    </tr>
                    <tr className="border-b border-black font-bold uppercase text-[9.5px] bg-slate-50 print:bg-transparent">
                      <th className="border-r border-black p-1 w-12">VOL</th>
                      <th className="border-r border-black p-1 w-12">SAT</th>
                      <th className="border-r border-black p-1 min-w-[120px]">RESERVASI / TUG 9<br/><span className="text-[8.5px] font-normal">NOMOR</span></th>
                      <th className="border-r border-black p-1 w-16">KETERANGAN</th>

                      <th className="border-r border-black p-1 w-12">VOL</th>
                      <th className="border-r border-black p-1 w-12">SAT</th>
                      <th className="border-r border-black p-1 min-w-[100px]">KETERANGAN</th>

                      <th className="border-r border-black p-1 w-12">VOL</th>
                      <th className="border-r border-black p-1 w-12">SAT</th>
                      <th className="border-r border-black p-1 min-w-[120px]">RESERVASI / TUG 10<br/><span className="text-[8.5px] font-normal">NOMOR</span></th>
                      <th className="p-1 w-24">KETERANGAN</th>
                    </tr>
                  </thead>
                  <tbody>
                    {groupSavedSweepingItems(previewSweeping.items).map((g, gIdx) => {
                      const rowCount = Math.max(g.picks.length, g.installed.length, g.returs.length, 1);
                      return Array.from({ length: rowCount }).map((_, rIdx) => {
                        const p = g.picks[rIdx];
                        const inst = g.installed[rIdx];
                        const ret = g.returs[rIdx];
                        const hasPick = Boolean(p && (p.vol > 0 || (p.ref && p.ref !== '—')));
                        const hasInstalled = Boolean(inst && (inst.vol > 0 || (inst.ket && inst.ket !== '—')));
                        const hasRetur = Boolean(ret && (ret.vol > 0 || (ret.tug10 && ret.tug10 !== '—')));
                        return (
                          <tr key={`${gIdx}-${rIdx}`} className="border-b border-black">
                            {rIdx === 0 && (
                              <>
                                <td rowSpan={rowCount} className="border-r border-black p-1.5 font-bold align-middle">{gIdx + 1}</td>
                                <td rowSpan={rowCount} className="border-r border-black p-1.5 text-left font-semibold uppercase align-middle">{g.material}</td>
                              </>
                            )}
                            <td className="border-r border-black p-1.5 font-mono">{hasPick && p ? fmtNum(p.vol || 0) : ''}</td>
                            <td className="border-r border-black p-1.5 uppercase">{hasPick ? (g.unit || 'SET') : ''}</td>
                            <td className="border-r border-black p-1.5 font-mono text-[9px]">{hasPick && p ? (p.ref || '—') : ''}</td>
                            <td className="border-r border-black p-1.5">{hasPick && p ? (p.ket || fmtNum(p.vol || 0) || '—') : ''}</td>

                            <td className="border-r border-black p-1.5 font-mono">{hasInstalled && inst ? fmtNum(inst.vol || 0) : ''}</td>
                            <td className="border-r border-black p-1.5 uppercase">{hasInstalled ? (g.unit || 'SET') : ''}</td>
                            <td className="border-r border-black p-1.5 text-left text-[9px]">{hasInstalled && inst ? (inst.ket || '—') : ''}</td>

                            <td className="border-r border-black p-1.5 font-mono">{hasRetur && ret ? fmtNum(ret.vol || 0) : ''}</td>
                            <td className="border-r border-black p-1.5 uppercase">{hasRetur ? (g.unit || 'SET') : ''}</td>
                            <td className="border-r border-black p-1.5 font-mono text-[9px]">{hasRetur && ret ? (ret.tug10 || '—') : ''}</td>
                            <td className="p-1.5 text-[9px] font-semibold uppercase">{hasRetur && ret ? (ret.ket || '—') : ''}</td>
                          </tr>
                        );
                      });
                    })}

                    <tr className="border-t-2 border-black font-bold bg-slate-100 print:bg-transparent">
                      <td colSpan={2} className="border-r border-black p-2 text-right uppercase">TOTAL VOLUME :</td>
                      <td className="border-r border-black p-2 font-mono">
                        {fmtNum(previewSweeping.items.reduce((s, i) => s + (i.volPengambilan || 0), 0))}
                      </td>
                      <td colSpan={3} className="border-r border-black p-2"></td>
                      <td className="border-r border-black p-2 font-mono">
                        {fmtNum(previewSweeping.items.reduce((s, i) => s + (i.volTerpasang || 0), 0))}
                      </td>
                      <td colSpan={2} className="border-r border-black p-2"></td>
                      <td className="border-r border-black p-2 font-mono">
                        {fmtNum(previewSweeping.items.reduce((s, i) => s + (i.volDikembalikan || 0), 0))}
                      </td>
                      <td colSpan={3} className="p-2"></td>
                    </tr>
                  </tbody>
                </table>
              </div>

              {/* Tanda Tangan 4 Penanggung Jawab Sesuai Format Resmi PLN */}
              <div className="grid grid-cols-4 gap-4 text-center text-[10.5px] mt-8 pt-4">
                {/* 1. Direksi Pekerjaan */}
                <div className="flex flex-col justify-between">
                  <div>
                    <div className="font-semibold text-slate-800">Direksi Pekerjaan</div>
                    <div className="text-[10px] text-slate-600">UP3 Banten Selatan</div>
                    <div className="text-[10px] font-bold text-slate-900">Asisten Manager Jaringan</div>
                  </div>
                  <div className="h-16 flex flex-col items-center justify-center my-1 gap-1">
                    {previewSweeping.ttdAsmanSignature ? (
                      <img src={previewSweeping.ttdAsmanSignature} alt="TTD Asman" className="max-h-14 max-w-[110px] object-contain" />
                    ) : (
                      (currentRole === 'Approval' || currentRole === 'Super Admin') && (
                        <button
                          type="button"
                          onClick={() => setSigActionTarget({ swp: previewSweeping, mode: 'ASMAN' })}
                          className="print:hidden px-2 py-1 rounded bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-[9px] font-bold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <PenTool className="w-2.5 h-2.5" />
                          <span>TTD Asman</span>
                        </button>
                      )
                    )}
                  </div>
                  <div>
                    <div className="border-b border-black w-36 mx-auto"></div>
                    <div className="h-4 mt-1">
                      {previewSweeping.ttdAsmanName && (
                        <span className="font-bold underline uppercase text-[10.5px]">
                          {previewSweeping.ttdAsmanName}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* 2. Pemeriksa */}
                <div className="flex flex-col justify-between">
                  <div>
                    <div className="font-semibold text-slate-800">Pemeriksa</div>
                    <div className="text-[10px] text-slate-600">UP3 Banten Selatan</div>
                    <div className="text-[10px] font-bold text-slate-900">TL Logistik</div>
                  </div>
                  <div className="h-16 flex items-center justify-center my-1">
                    {previewSweeping.ttdGudangSignature ? (
                      <img src={previewSweeping.ttdGudangSignature} alt="TTD Gudang" className="max-h-14 max-w-[110px] object-contain" />
                    ) : !previewSweeping.ttdGudangName ? (
                      <span className="print:hidden text-[9px] text-slate-400 italic">
                        (Menunggu Gudang)
                      </span>
                    ) : null}
                  </div>
                  <div>
                    <div className="border-b border-black w-36 mx-auto"></div>
                    <div className="h-4 mt-1">
                      {previewSweeping.ttdGudangName && (
                        <span className="font-bold underline uppercase text-[10.5px]">
                          {previewSweeping.ttdGudangName}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* 3. Direksi Pengawas */}
                <div className="flex flex-col justify-between">
                  <div>
                    <div className="font-semibold text-slate-800">Direksi Pengawas</div>
                    <div className="text-[10px] text-slate-600">UP3 Banten Selatan</div>
                    <div className="text-[10px] font-bold text-slate-900">TL Pemeliharaan</div>
                  </div>
                  <div className="h-16 flex items-center justify-center my-1">
                    {previewSweeping.ttdPengawasSignature ? (
                      <img src={previewSweeping.ttdPengawasSignature} alt="TTD Pengawas" className="max-h-14 max-w-[110px] object-contain" />
                    ) : !previewSweeping.ttdPengawasName ? (
                      <span className="print:hidden text-[9px] text-slate-400 italic">
                        (Menunggu Pengawas)
                      </span>
                    ) : null}
                  </div>
                  <div>
                    <div className="border-b border-black w-36 mx-auto"></div>
                    <div className="h-4 mt-1">
                      {previewSweeping.ttdPengawasName && (
                        <span className="font-bold underline uppercase text-[10.5px]">
                          {previewSweeping.ttdPengawasName}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* 4. Pelaksana (Vendor) */}
                <div className="flex flex-col justify-between">
                  <div>
                    <div className="font-semibold text-slate-800">Pelaksana</div>
                    <div className="text-[10px] font-bold uppercase truncate px-1 text-slate-900">
                      {previewSweeping.pelaksana}
                    </div>
                    <div className="text-[10px] font-bold text-slate-900">DIREKTUR</div>
                  </div>
                  <div className="relative h-16 flex items-center justify-center my-1">
                    {/* TTD & Cap Stempel Pelaksana */}
                    <div className="relative flex items-center justify-center">
                      {previewSweeping.ttdVendorSignature ? (
                        <img
                          src={previewSweeping.ttdVendorSignature}
                          alt="TTD Vendor"
                          className="max-h-14 max-w-[110px] object-contain"
                        />
                      ) : (
                        <svg
                          className="w-24 h-12 text-blue-900"
                          viewBox="0 0 100 50"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <path d="M10,38 C20,10 25,45 35,15 C42,8 48,40 58,20 C63,12 68,30 85,25 M40,28 Q52,8 70,12 C80,18 78,40 64,40 C50,42 54,18 66,22" />
                        </svg>
                      )}
                      <div className="absolute -right-2 -top-1 w-14 h-14 rounded-full border border-blue-600/70 border-dashed flex flex-col items-center justify-center text-[6px] font-black text-blue-700 uppercase rotate-[-12deg] pointer-events-none select-none bg-blue-50/20">
                        <span className="text-[5.5px] tracking-tighter truncate max-w-[46px]">
                          {previewSweeping.pelaksana?.slice(0, 16)}
                        </span>
                        <span className="text-[7px] font-bold">DISETUJUI</span>
                        <span className="text-[5.5px]">DIREKTUR</span>
                      </div>
                    </div>
                  </div>
                  <div>
                    <div className="border-b border-black w-36 mx-auto"></div>
                    <span className="font-bold underline uppercase text-[10.5px] block mt-1">
                      {previewSweeping.ttdVendorName || ''}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal Tanda Tangan Pengesahan (Pengawas / Gudang / Asman) */}
      {sigActionTarget && (
        <SignaturePadModal
          isOpen={Boolean(sigActionTarget)}
          onClose={() => setSigActionTarget(null)}
          title={
            sigActionTarget.mode === 'PENGAWAS'
              ? `Pengesahan Pengawas — ${sigActionTarget.swp.nomorSweeping}`
              : sigActionTarget.mode === 'GUDANG'
              ? `Persetujuan Final Gudang — ${sigActionTarget.swp.nomorSweeping}`
              : `Pengesahan Direksi Pekerjaan (Asman) — ${sigActionTarget.swp.nomorSweeping}`
          }
          initialName={
            sigActionTarget.mode === 'PENGAWAS'
              ? currentUser?.name || sigActionTarget.swp.ttdPengawasName || ''
              : sigActionTarget.mode === 'GUDANG'
              ? currentUser?.name || sigActionTarget.swp.ttdGudangName || ''
              : currentUser?.name || sigActionTarget.swp.ttdAsmanName || ''
          }
          initialRole={
            sigActionTarget.mode === 'PENGAWAS'
              ? 'DIREKSI PENGAWAS'
              : sigActionTarget.mode === 'GUDANG'
              ? 'PEMERIKSA / TL LOGISTIK'
              : 'DIREKSI PEKERJAAN (ASMAN)'
          }
          signerType={sigActionTarget.mode === 'ASMAN' ? 'approver' : 'creator'}
          onSave={(sigDataUrl, signerName) => {
            const nowIso = new Date().toISOString();
            const cleanName = (signerName || currentUser?.name || '').trim();
            if (sigActionTarget.mode === 'PENGAWAS') {
              updateSweeping(sigActionTarget.swp.id, {
                status: 'DIVERIFIKASI_PENGAWAS',
                ttdPengawasName: cleanName,
                ttdPengawasSignature: sigDataUrl,
                verifiedAt: nowIso,
                rejectionReason: undefined,
                rejectedBy: undefined,
                rejectedAt: undefined,
              });
              showToast(`✓ Dokumen ${sigActionTarget.swp.nomorSweeping} diverifikasi & ditandatangani Pengawas.`);
            } else if (sigActionTarget.mode === 'GUDANG') {
              updateSweeping(sigActionTarget.swp.id, {
                status: 'DISETUJUI_GUDANG',
                ttdGudangName: cleanName,
                ttdGudangSignature: sigDataUrl,
                approvedAt: nowIso,
                rejectionReason: undefined,
                rejectedBy: undefined,
                rejectedAt: undefined,
              });
              showToast(`✓ Dokumen ${sigActionTarget.swp.nomorSweeping} resmi disetujui & ditandatangani Gudang (Final).`);
            } else {
              updateSweeping(sigActionTarget.swp.id, {
                ttdAsmanName: cleanName,
                ttdAsmanSignature: sigDataUrl,
              });
              if (previewSweeping?.id === sigActionTarget.swp.id) {
                setPreviewSweeping((prev) =>
                  prev ? { ...prev, ttdAsmanName: cleanName, ttdAsmanSignature: sigDataUrl } : prev
                );
              }
              showToast(`✓ Tanda tangan Direksi Pekerjaan (Asman) tersimpan.`);
            }
            setSigActionTarget(null);
          }}
        />
      )}

      {/* Modal Kembalikan ke Draft / Revisi Sweeping */}
      {rejectSwpTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl border border-slate-200 overflow-hidden">
            <div className="px-5 py-3.5 bg-rose-600 text-white flex items-center justify-between">
              <div className="text-xs font-bold flex items-center gap-2">
                <XCircle className="w-4 h-4" />
                <span>Kembalikan Sweeping untuk Revisi</span>
              </div>
              <button
                type="button"
                onClick={() => setRejectSwpTarget(null)}
                className="p-1 rounded hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs">
              <p className="text-slate-600">
                Dokumen <b className="font-mono text-slate-900">{rejectSwpTarget.nomorSweeping}</b> akan dikembalikan ke status <b>DRAFT</b> agar dapat diperbaiki sebelum pengesahan ulang.
              </p>
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Alasan / Catatan Revisi <span className="text-rose-500">*</span>
                </label>
                <textarea
                  rows={3}
                  value={rejectSwpReason}
                  onChange={(e) => setRejectSwpReason(e.target.value)}
                  placeholder="Contoh: Nomor GI TUG-10 masih kurang atau perlu digabung dengan WO Tiang..."
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-500"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setRejectSwpTarget(null)}
                  className="px-3.5 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!rejectSwpReason.trim()) {
                      showToast('⚠️ Cantumkan alasan revisi terlebih dahulu.');
                      return;
                    }
                    updateSweeping(rejectSwpTarget.id, {
                      status: 'DRAFT',
                      rejectionReason: rejectSwpReason.trim(),
                      rejectedBy: currentUser?.name || currentRole || 'Pemeriksa',
                      rejectedAt: new Date().toISOString(),
                    });
                    showToast(`↩️ Dokumen ${rejectSwpTarget.nomorSweeping} dikembalikan ke DRAFT untuk revisi.`);
                    setRejectSwpTarget(null);
                  }}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 cursor-pointer"
                >
                  Kembalikan ke Draft
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
