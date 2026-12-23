'use client';

import React, { useState, useEffect, useEffectEvent, useMemo } from 'react';
import { usePromotorStore, deriveVendorOptions, nextFreeWoBase } from '@/store/usePromotorStore';
import { SuperAdminDeleteWoButton } from '@/components/SuperAdminDeleteWoButton';
import { WorkOrderRecord } from '@/types';
import {
  HardHat,
  Clock,
  Search,
  Eye,
  Filter,
  X,
  FileText,
  Trash2,
  Printer,
  PlusCircle,
  ShieldCheck,
  PenTool,
  Check,
  Layers,
  ArrowRight,
  RotateCcw,
  AlertTriangle,
  Building2,
  Briefcase,
  ChevronDown,
  Phone,
  UserCheck,
  Lock,
  Send
} from 'lucide-react';
import { Pagination } from '@/components/Pagination';
import { RabDocumentModal } from '@/components/RabDocumentModal';
import { formatDaya } from '@/data/surveyRabCalculator';
import { isWoSelesaiOpsiA } from '@/lib/jasaToMaterialMapper';
import { SignaturePadModal } from '@/components/SignaturePadModal';
import { getSurveyPackages, calculateRabFromSurvey, calculateTiangRabFromSurvey } from '@/data/surveyRabCalculator';
import { WoMaterialItem, WoJasaItem } from '@/types';
import { filterWorkOrdersForUser } from '@/lib/permissions';

const parseSupervisor = (s?: string) => {
  if (!s || s === '—' || s === '-') return { name: '—', role: '' };
  const parts = s.split('(');
  const name = parts[0].trim();
  const role = parts.length > 1 ? parts[1].replace(')', '').trim() : '';
  return { name, role };
};

export const WorkOrderView: React.FC = () => {
  const { 
    workOrders, 
    daftungs, 
    surveys,
    vendors, 
    contracts, 
    supervisors,
    createWorkOrdersFromDaftung, 
    selectedDaftungIdForWo,
    setSelectedDaftungIdForWo,
    deleteWorkOrder, 
    showToast,
    customKhsPrices,
    khsCatalogOverrides,
    submitWoToAsman,
    reassignSupervisor,
    currentUser,
    currentRole
  } = usePromotorStore();

  // Sumber tunggal daftar rekanan: seed master + vendor yang lahir dari Master
  // Kontrak (SPK), sehingga vendor baru cukup dibuat di menu Kontrak.
  const vendorOptions = useMemo(
    () =>
      deriveVendorOptions(
        vendors,
        contracts.map((c) => ({ vendorName: c.vendorName, jenisPekerjaan: c.jenisPekerjaan }))
      ),
    [vendors, contracts]
  );

  // Vendor per paket pekerjaan (hanya vendor yang terdaftar memiliki kontrak/penugasan di paket terkait)
  const vendorP1Options = useMemo(() => {
    const activeVendors = contracts
      .filter((c) => c.jenisPekerjaan === 'Paket 1')
      .map((c) => c.vendorName.trim().toLowerCase());
    return vendorOptions.filter((v) => 
      v.jenisPekerjaan?.includes('Paket 1') || activeVendors.includes(v.name.trim().toLowerCase())
    );
  }, [vendorOptions, contracts]);

  const vendorP2Options = useMemo(() => {
    const activeVendors = contracts
      .filter((c) => c.jenisPekerjaan === 'Paket 2')
      .map((c) => c.vendorName.trim().toLowerCase());
    return vendorOptions.filter((v) => 
      v.jenisPekerjaan?.includes('Paket 2') || activeVendors.includes(v.name.trim().toLowerCase())
    );
  }, [vendorOptions, contracts]);

  const vendorTbOptions = useMemo(() => {
    const activeVendors = contracts
      .filter((c) => c.jenisPekerjaan === 'Tiang')
      .map((c) => c.vendorName.trim().toLowerCase());
    return vendorOptions.filter((v) => 
      v.jenisPekerjaan?.includes('Tiang') || activeVendors.includes(v.name.trim().toLowerCase())
    );
  }, [vendorOptions, contracts]);

  const [selectedDocWo, setSelectedDocWo] = useState<WorkOrderRecord | null>(null);
  const [detailWoId, setDetailWoId] = useState<string | null>(null);
  const detailWo = useMemo(
    () => (detailWoId ? workOrders.find((w) => w.id === detailWoId) ?? null : null),
    [workOrders, detailWoId]
  );
  const [searchTerm, setSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [woPage, setWoPage] = useState(1);
  const [woPageSize, setWoPageSize] = useState(10);

  // Modal Alihkan Pengawas
  const [reassignModalWo, setReassignModalWo] = useState<WorkOrderRecord | null>(null);
  const [reassignType, setReassignType] = useState<'Pengawas 1' | 'Pengawas 2'>('Pengawas 1');
  const [reassignNewSupervisor, setReassignNewSupervisor] = useState<string>('');
  const [reassignReason, setReassignReason] = useState<string>('');

  // State Modal Apply WO Baru di Menu Work Order
  const [isApplyModalOpen, setIsApplyModalOpen] = useState(false);
  const [selectedDaftungId, setSelectedDaftungId] = useState('');

  // Aturan Penomoran WO: [NO URUT].[BULAN].WO.[P1/P2/TB].[TAHUN]
  const [woNoUrut, setWoNoUrut] = useState('001');
  const [woBulan, setWoBulan] = useState(String(new Date().getMonth() + 1).padStart(2, '0'));
  const [woTahun, setWoTahun] = useState(String(new Date().getFullYear()));

  // Helper penomoran standar WO
  const formatWoNumber = (noUrutStr: string, bulanStr: string, kode: 'P1' | 'P2' | 'TB', tahunStr: string) => {
    const u = noUrutStr ? String(noUrutStr).trim().padStart(3, '0') : '001';
    const b = bulanStr ? String(bulanStr).trim().padStart(2, '0') : '11';
    const y = tahunStr ? String(tahunStr).trim() : '2026';
    return `${u}.${b}.WO.${kode}.${y}`;
  };

  // State Paket 1 (P1)
  const [p1Enabled, setP1Enabled] = useState(true);
  const [p1ContractId, setP1ContractId] = useState('');
  const [p1Vendor, setP1Vendor] = useState('PT. HILMAN PRIMA PERKASA');
  const [p1NoWo, setP1NoWo] = useState('001.11.WO.P1.2026');
  const [p1Pengawas1, setP1Pengawas1] = useState('Hasian Sitorus (TC Lola Konstruksi)');
  const [p1Pengawas2, setP1Pengawas2] = useState('Daud Febrizer (TL Teknik ULP Rangkasbitung)');

  // State Paket 2 (P2)
  const [p2Enabled, setP2Enabled] = useState(true);
  const [p2ContractId, setP2ContractId] = useState('');
  const [p2Vendor, setP2Vendor] = useState('PT. TAWAKAL KARYA TEKNIK');
  const [p2NoWo, setP2NoWo] = useState('002.11.WO.P2.2026');
  const [p2Pengawas1, setP2Pengawas1] = useState('Winnetou Chandra Sadli (Officer Kinerja Konstruksi)');
  const [p2Pengawas2, setP2Pengawas2] = useState('');

  // State WO Tiang (TB)
  const [tbEnabled, setTbEnabled] = useState(true);
  const [tbContractId, setTbContractId] = useState('');
  const [tbVendor, setTbVendor] = useState('PT. ENERGI BANTEN SEJAHTERA');
  const [tbNarahubung, setTbNarahubung] = useState('Ir. Dedi Mulyadi / Koordinator');
  const [tbPhone, setTbPhone] = useState('0812-3456-7890');
  const [tbNoWo, setTbNoWo] = useState('003.11.WO.TB.2026');
  const [tbPengawas1, setTbPengawas1] = useState('Hasian Sitorus (TC Lola Konstruksi)');
  const [tbPengawas2, setTbPengawas2] = useState('');

  // Simpan override volume yang telah diedit di modal pratinjau WO sebelum di-apply
  const [previewCustomVolumes, setPreviewCustomVolumes] = useState<{
    materials?: WoMaterialItem[];
    jasaItems?: WoJasaItem[];
  }>({});

  // Handler auto-generate penomoran serentak
  const handleRegenerateWoNumbers = (urut: string, bln: string, thn: string) => {
    setWoNoUrut(urut);
    setWoBulan(bln);
    setWoTahun(thn);
    const base = parseInt(urut, 10);
    if (!isNaN(base)) {
      setP1NoWo(formatWoNumber(String(base), bln, 'P1', thn));
      setP2NoWo(formatWoNumber(String(base + 1), bln, 'P2', thn));
      setTbNoWo(formatWoNumber(String(base + 2), bln, 'TB', thn));
    } else {
      setP1NoWo(formatWoNumber(urut, bln, 'P1', thn));
      setP2NoWo(formatWoNumber(urut, bln, 'P2', thn));
      setTbNoWo(formatWoNumber(urut, bln, 'TB', thn));
    }
  };

  // Handler perubahan vendor WO Tiang (otomatis isi Narahubung, Telepon, & Pengawas 1 dari Kontrak)
  const handleTbVendorChange = (vName: string) => {
    setTbVendor(vName);
    const matched = vendors.find((v) => v.name === vName);
    if (matched) {
      if (matched.director) setTbNarahubung(matched.director);
      if (matched.phone) setTbPhone(matched.phone);
    }
    const matchedContract = contracts.find((c) => c.vendorName.trim().toLowerCase() === vName.trim().toLowerCase() && c.jenisPekerjaan === 'Tiang' && c.status === 'AKTIF');
    if (matchedContract) {
      setTbContractId(matchedContract.id);
      if (matchedContract.supervisorName) setTbPengawas1(matchedContract.supervisorName);
    }
  };

  // State ketersediaan paket dan tiang berdasarkan data survey kandidat yang dipilih
  const [candidateHasP1, setCandidateHasP1] = useState(true);
  const [candidateHasP2, setCandidateHasP2] = useState(true);
  const [candidateHasTiang, setCandidateHasTiang] = useState(true);

  // Kumpulan kandidat permohonan yang siap dibuatkan WO (dideduplikasi berdasarkan surveyId agar pelanggan tidak muncul ganda)
  const allApplyCandidates = useMemo(() => {
    const seenSurveyIds = new Set<string>();
    const list: {
      id: string;
      surveyId?: string;
      customerName: string;
      idpel: string;
      status: string;
      source: string;
    }[] = [];

    // Utamakan record Daftung yang sudah ada
    for (const d of daftungs) {
      if (d.surveyId && seenSurveyIds.has(d.surveyId)) continue;
      if (d.surveyId) seenSurveyIds.add(d.surveyId);
      list.push({
        id: d.id,
        surveyId: d.surveyId,
        customerName: d.customerName,
        idpel: d.idpel || '',
        status: d.status,
        source: d.source || 'Daftung',
      });
    }

    // Tambahkan survey siap apply yang belum terwakili di daftungs
    for (const s of surveys) {
      const eligible =
        s.status === 'Siap Apply WO' || s.paymentStatus === 'Sudah Bayar' || s.status === 'Terverifikasi';
      if (!eligible || seenSurveyIds.has(s.id)) continue;
      seenSurveyIds.add(s.id);
      list.push({
        id: s.id,
        surveyId: s.id,
        customerName: s.customerName,
        idpel: s.idpel || '',
        status: s.status,
        source: 'Potensi Daftung',
      });
    }

    return list;
  }, [daftungs, surveys]);

  // Helper untuk mendeteksi paket & tiang dari kandidat pelanggan (mendukung ID Survey maupun ID Daftung)
  const detectCandidatePackages = (candidateId: string) => {
    const cand = allApplyCandidates.find((c) => c.id === candidateId);
    const s =
      surveys.find((item) => item.id === candidateId) ||
      (cand?.surveyId ? surveys.find((item) => item.id === cand.surveyId) : undefined);

    if (!s) {
      return { hasP1: true, hasP2: true, hasTiang: false };
    }

    // Aturan paket sama dengan output RAB di menu Survey (lihat getSurveyPackages).
    const packages = getSurveyPackages(s);
    return { hasP1: packages.paket1, hasP2: packages.paket2, hasTiang: packages.tiang };
  };

  // State Pembuat WO (Admin WO / Penanggung Jawab Konsep)
  const [creatorName, setCreatorName] = useState('');
  const [creatorRole, setCreatorRole] = useState('');
  const [creatorSig, setCreatorSig] = useState<string>('');
  const [isCreatorSignPadOpen, setIsCreatorSignPadOpen] = useState(false);

  const resetCreatorIdentity = () => {
    setCreatorName('');
    setCreatorRole('');
    setCreatorSig('');
  };

  // Helper perubahan kandidat di Modal Apply WO
  const handleCandidateChange = (candidateId: string) => {
    setSelectedDaftungId(candidateId);
    setPreviewCustomVolumes({});
    const targetCandidate = allApplyCandidates.find((c) => c.id === candidateId);
    if (!targetCandidate) return;

    const currentMonth = String(new Date().getMonth() + 1).padStart(2, '0');
    const currentYear = String(new Date().getFullYear());
    const seqNum = nextFreeWoBase(workOrders.map((w) => w.id), currentMonth, currentYear);
    const u1 = String(seqNum).padStart(3, '0');
    const u2 = String(seqNum + 1).padStart(3, '0');
    const u3 = String(seqNum + 2).padStart(3, '0');

    setWoNoUrut(u1);
    setWoBulan(currentMonth);
    setWoTahun(currentYear);

    const activeP1 = contracts.filter((c) => c.jenisPekerjaan === 'Paket 1' && c.status === 'AKTIF');
    const activeP2 = contracts.filter((c) => c.jenisPekerjaan === 'Paket 2' && c.status === 'AKTIF');
    const activeTb = contracts.filter((c) => c.jenisPekerjaan === 'Tiang' && c.status === 'AKTIF');

    const existingWos = workOrders.filter(
      (w) =>
        w.daftungId === targetCandidate.id ||
        (!!targetCandidate.surveyId &&
          (w.surveyId === targetCandidate.surveyId || w.daftungId === targetCandidate.surveyId))
    );
    const isRevision = (w?: WorkOrderRecord) => Boolean(w && (w.status === 'Dikembalikan' || w.approvalStatus === 'REJECTED'));
    const existingP1 = existingWos.find((w) => w.category === 'WO Paket 1');
    const existingP2 = existingWos.find((w) => w.category === 'WO Paket 2');
    const existingTb = existingWos.find((w) => w.category === 'WO Tiang');

    const detected = detectCandidatePackages(targetCandidate.id);
    const hasAny = detected.hasP1 || detected.hasP2 || detected.hasTiang;
    const hasP1 = hasAny ? detected.hasP1 : true;
    const hasP2 = hasAny ? detected.hasP2 : true;
    const hasTiang = hasAny ? detected.hasTiang : false;

    setCandidateHasP1(hasP1);
    setCandidateHasP2(hasP2);
    setCandidateHasTiang(hasTiang);

    const initialP1Vendor = existingP1?.vendor || activeP1[0]?.vendorName || 'PT. HILMAN PRIMA PERKASA';
    const initialP1Contract = activeP1.find((c) => c.vendorName.trim().toLowerCase() === initialP1Vendor.trim().toLowerCase()) || activeP1[0];

    const initialP2Vendor = existingP2?.vendor || activeP2[0]?.vendorName || 'PT. TAWAKAL KARYA TEKNIK';
    const initialP2Contract = activeP2.find((c) => c.vendorName.trim().toLowerCase() === initialP2Vendor.trim().toLowerCase()) || activeP2[0];

    const defaultTbVendor = existingTb?.vendor || activeTb[0]?.vendorName || 'PT. ENERGI BANTEN SEJAHTERA';
    const initialTbContract = activeTb.find((c) => c.vendorName.trim().toLowerCase() === defaultTbVendor.trim().toLowerCase()) || activeTb[0];
    const matchedTbVendor = vendors.find((v) => v.name === defaultTbVendor);

    setP1Enabled(hasP1 && (!existingP1 || isRevision(existingP1)));
    setP1ContractId(existingP1?.contractId || initialP1Contract?.id || '');
    setP1Vendor(initialP1Vendor);
    setP1NoWo(isRevision(existingP1) ? existingP1!.id : formatWoNumber(u1, currentMonth, 'P1', currentYear));
    setP1Pengawas1(initialP1Contract?.supervisorName || existingP1?.supervisor1 || 'Hasian Sitorus (TC Lola Konstruksi)');
    setP1Pengawas2(existingP1?.supervisor2 || 'Daud Febrizer (TL Teknik ULP Rangkasbitung)');

    setP2Enabled(hasP2 && (!existingP2 || isRevision(existingP2)));
    setP2ContractId(existingP2?.contractId || initialP2Contract?.id || '');
    setP2Vendor(initialP2Vendor);
    setP2NoWo(isRevision(existingP2) ? existingP2!.id : formatWoNumber(u2, currentMonth, 'P2', currentYear));
    setP2Pengawas1(initialP2Contract?.supervisorName || existingP2?.supervisor1 || 'Daud Febrizer (TL Teknik ULP Rangkasbitung)');
    setP2Pengawas2(existingP2?.supervisor2 || '');

    setTbEnabled(hasTiang && (!existingTb || isRevision(existingTb)));
    setTbContractId(existingTb?.contractId || initialTbContract?.id || '');
    setTbVendor(defaultTbVendor);
    setTbNarahubung(existingTb?.narahubung || matchedTbVendor?.director || 'Ir. Dedi Mulyadi / Koordinator');
    setTbPhone(existingTb?.phone || matchedTbVendor?.phone || '0812-3456-7890');
    setTbNoWo(isRevision(existingTb) ? existingTb!.id : formatWoNumber(u3, currentMonth, 'TB', currentYear));
    setTbPengawas1(initialTbContract?.supervisorName || existingTb?.supervisor1 || 'Winnetou Chandra Sadli (Officer Kinerja Konstruksi)');
    setTbPengawas2(existingTb?.supervisor2 || '');
  };

  // Buka Modal Apply WO
  const handleOpenApplyModal = (preselectedDfId?: string) => {
    resetCreatorIdentity();
    // Cari kandidat yang belum pernah terbit WO, atau yang perlu revisi
    const candidateWithoutWo = allApplyCandidates.find((c) => {
      const hasWo = workOrders.some(
        (w) =>
          (w.daftungId === c.id || (!!c.surveyId && (w.surveyId === c.surveyId || w.daftungId === c.surveyId))) &&
          w.status !== 'Dikembalikan' &&
          w.approvalStatus !== 'REJECTED'
      );
      return !hasWo;
    });
    const targetCandidate = preselectedDfId 
      ? allApplyCandidates.find((c) => c.id === preselectedDfId) 
      : (candidateWithoutWo || allApplyCandidates.find((c) => c.status === 'Siap Apply WO' || c.status === 'Siap Apply' || c.status === 'Perlu Revisi') || allApplyCandidates[0]);
    
    if (targetCandidate) {
      handleCandidateChange(targetCandidate.id);
    } else {
      setSelectedDaftungId('');
    }

    setIsApplyModalOpen(true);
  };

  // Navigasi otomatis jika dipicu dari menu Daftung: intent dari store eksternal
  // dikonsumsi sekali lalu dikosongkan.
  const openApplyFromDaftung = useEffectEvent((daftungId: string) => {
    handleOpenApplyModal(daftungId);
    setSelectedDaftungIdForWo(null);
  });
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- sinkronisasi dengan store navigasi eksternal
    if (selectedDaftungIdForWo) openApplyFromDaftung(selectedDaftungIdForWo);
  }, [selectedDaftungIdForWo]);

  // Handler cepat jika klik Revisi pada baris WO yang ditolak
  const handleOpenRevision = (wo: WorkOrderRecord) => {
    if (wo.daftungId) {
      handleOpenApplyModal(wo.daftungId);
    } else {
      resetCreatorIdentity();
      setIsApplyModalOpen(true);
    }
  };

  // Submit Apply WO -> Berstatus Menunggu Persetujuan Asman
  // Submit Apply WO -> Berstatus Menunggu Persetujuan Asman & Tampilkan Output Dokumen WO
  const handleSubmitApplyWo = (e: React.FormEvent) => {
    e.preventDefault();
    const selCandidate = allApplyCandidates.find((d) => d.id === selectedDaftungId);
    if (!selCandidate) {
      showToast('Pilih data Pelanggan terlebih dahulu');
      return;
    }
    if (!p1Enabled && !p2Enabled && !tbEnabled) {
      showToast('Pilih minimal satu paket (Paket 1, Paket 2, atau WO Tiang)');
      return;
    }

    const selP1 = contracts.find((c) => c.id === p1ContractId) ||
      contracts.find((c) => c.vendorName.trim().toLowerCase() === p1Vendor.trim().toLowerCase() && c.jenisPekerjaan === 'Paket 1' && c.status === 'AKTIF');
    const selP2 = contracts.find((c) => c.id === p2ContractId) ||
      contracts.find((c) => c.vendorName.trim().toLowerCase() === p2Vendor.trim().toLowerCase() && c.jenisPekerjaan === 'Paket 2' && c.status === 'AKTIF');
    const selTb = contracts.find((c) => c.id === tbContractId) ||
      contracts.find((c) => c.vendorName.trim().toLowerCase() === tbVendor.trim().toLowerCase() && c.jenisPekerjaan === 'Tiang' && c.status === 'AKTIF');

    const success = createWorkOrdersFromDaftung(selCandidate.id, selCandidate.idpel, selCandidate.customerName, {
      paket1: {
        enabled: p1Enabled,
        vendor: p1Vendor.trim(),
        contractId: p1ContractId,
        noSpk: selP1 ? selP1.spkNumber : '0021.PJ/DAN.02.03/UP3-BTS/2026',
        validFrom: selP1 ? selP1.validFrom : '02 Jan 2026',
        validTo: selP1 ? selP1.validTo : '31 Des 2026',
        noWorkOrder: p1NoWo.trim(),
        pengawas1: p1Pengawas1.trim(),
        pengawas2: p1Pengawas2.trim(),
        materials: p1Enabled && previewCustomVolumes.materials ? previewCustomVolumes.materials : undefined,
        jasaItems: p1Enabled && previewCustomVolumes.jasaItems ? previewCustomVolumes.jasaItems : undefined,
      },
      paket2: {
        enabled: p2Enabled,
        vendor: p2Vendor.trim(),
        contractId: p2ContractId,
        noSpk: selP2 ? selP2.spkNumber : '0022.PJ/DAN.02.03/UP3-BTS/2026',
        validFrom: selP2 ? selP2.validFrom : '02 Jan 2026',
        validTo: selP2 ? selP2.validTo : '31 Des 2026',
        noWorkOrder: p2NoWo.trim(),
        pengawas1: p2Pengawas1.trim(),
        pengawas2: p2Pengawas2.trim(),
        materials: !p1Enabled && p2Enabled && previewCustomVolumes.materials ? previewCustomVolumes.materials : undefined,
        jasaItems: !p1Enabled && p2Enabled && previewCustomVolumes.jasaItems ? previewCustomVolumes.jasaItems : undefined,
      },
      woTiang: {
        enabled: tbEnabled,
        vendor: tbVendor.trim(),
        contractId: tbContractId,
        noSpk: selTb ? selTb.spkNumber : '0023.PJ/DAN.02.03/UP3-BTS/2026',
        validFrom: selTb ? selTb.validFrom : '02 Jan 2026',
        validTo: selTb ? selTb.validTo : '31 Des 2026',
        noWorkOrder: tbNoWo.trim(),
        pengawas1: tbPengawas1.trim(),
        pengawas2: tbPengawas2.trim(),
        narahubung: tbNarahubung.trim(),
        phone: tbPhone.trim(),
        materials: !p1Enabled && !p2Enabled && tbEnabled && previewCustomVolumes.materials ? previewCustomVolumes.materials : undefined,
        jasaItems: !p1Enabled && !p2Enabled && tbEnabled && previewCustomVolumes.jasaItems ? previewCustomVolumes.jasaItems : undefined,
      },
      signatures: {
        approverName: 'WEGIG DIDIK KURNIAWAN',
        approverRole: 'ASMAN KONSTRUKSI',
        approverSignature: undefined,
        creatorName: creatorName.trim(),
        creatorRole: creatorRole.trim(),
        creatorSignature: creatorSig || undefined,
        catatan: '*) Mulai kegiatan disesuaikan dengan kesiapan sarana pendukung (Tiang Beton, Gardu Distribusi dll)',
      },
    });

    if (success === false) return;

    setCategoryFilter('ALL');
    setSearchTerm('');
    setWoPage(1);
    setPreviewCustomVolumes({});
    setIsApplyModalOpen(false);
    showToast(`✓ Berhasil Apply WO untuk ${selCandidate.customerName}.`);
  };

  // Preview Dokumen WO Output
  const handlePreviewOutput = () => {
    const selCandidate = allApplyCandidates.find((d) => d.id === selectedDaftungId) || allApplyCandidates[0];
    if (!selCandidate) {
      showToast('Pilih data Pelanggan terlebih dahulu');
      return;
    }

    // Gunakan paket aktif yang dicentang (utamakan Paket 1 jika aktif, atau Paket 2, atau WO Tiang)
    const isP1 = p1Enabled;
    const isP2 = !p1Enabled && p2Enabled;

    const previewCategory = isP1 ? 'WO Paket 1' : isP2 ? 'WO Paket 2' : 'WO Tiang';
    const previewNoWo = isP1 ? p1NoWo : isP2 ? p2NoWo : tbNoWo;
    const previewVendor = isP1 ? p1Vendor : isP2 ? p2Vendor : tbVendor;
    const previewPengawas1 = isP1 ? p1Pengawas1 : isP2 ? p2Pengawas1 : tbPengawas1;
    const previewPengawas2 = isP1 ? p1Pengawas2 : isP2 ? p2Pengawas2 : tbPengawas2;

    const matchedSurvey =
      surveys.find((s) => s.id === selCandidate.id || (!!selCandidate.surveyId && s.id === selCandidate.surveyId)) ||
      surveys.find((s) => s.customerName.trim().toLowerCase() === selCandidate.customerName.trim().toLowerCase());

    let calculatedMaterials: WoMaterialItem[] = [];
    let calculatedJasa: WoJasaItem[] = [];

    if (matchedSurvey) {
      if (isP1) {
        const rab = calculateRabFromSurvey(matchedSurvey, 'paket1', customKhsPrices, khsCatalogOverrides);
        calculatedMaterials = rab
          .filter((r) => !r.isHeader && r.rencanaVol > 0 && r.section === 'MATERIAL')
          .map((r) => ({
            material: r.desc,
            qtyReksis: r.rencanaVol,
            qtyAllocated: r.rencanaVol,
            unit: r.sat || 'Buah',
            kategori: r.subSection || r.section || 'KELOMPOK MATERIAL',
            hargaSatuan: r.hargaSatuan,
            kode: r.kode,
          }));
        const rawJasa = rab.filter((r) => !r.isHeader && r.rencanaVol > 0 && r.section === 'JASA');
        const totJasa = rawJasa.reduce((acc, r) => acc + r.rencanaVol * (r.hargaSatuan || 0), 0);
        calculatedJasa = rawJasa.map((r, idx) => ({
          id: r.id || `p1-jsa-${idx + 1}`,
          kode: r.kode || r.id,
          subKategori: r.subSection,
          deskripsi: r.desc,
          qtyTarget: r.rencanaVol,
          qtyRealisasi: 0,
          unit: r.sat || 'kms',
          hargaSatuan: r.hargaSatuan,
          bobotPersen: totJasa > 0 ? Math.round((r.rencanaVol * (r.hargaSatuan || 0) / totJasa) * 1000) / 10 : 0,
          progresPersen: 0,
        }));
      } else if (isP2) {
        const rab = calculateRabFromSurvey(matchedSurvey, 'paket2', customKhsPrices, khsCatalogOverrides);
        calculatedMaterials = rab
          .filter((r) => !r.isHeader && r.rencanaVol > 0 && r.section === 'MATERIAL')
          .map((r) => ({
            material: r.desc,
            qtyReksis: r.rencanaVol,
            qtyAllocated: r.rencanaVol,
            unit: r.sat || 'Buah',
            kategori: r.subSection || r.section || 'KELOMPOK MATERIAL',
            hargaSatuan: r.hargaSatuan,
            kode: r.kode,
          }));
        const rawJasa = rab.filter((r) => !r.isHeader && r.rencanaVol > 0 && r.section === 'JASA');
        const totJasa = rawJasa.reduce((acc, r) => acc + r.rencanaVol * (r.hargaSatuan || 0), 0);
        calculatedJasa = rawJasa.map((r, idx) => ({
          id: r.id || `p2-jsa-${idx + 1}`,
          kode: r.kode || r.id,
          subKategori: r.subSection,
          deskripsi: r.desc,
          qtyTarget: r.rencanaVol,
          qtyRealisasi: 0,
          unit: r.sat || 'kms',
          hargaSatuan: r.hargaSatuan,
          bobotPersen: totJasa > 0 ? Math.round((r.rencanaVol * (r.hargaSatuan || 0) / totJasa) * 1000) / 10 : 0,
          progresPersen: 0,
        }));
      } else {
        // WO Tiang
        const tiangRab = calculateTiangRabFromSurvey(matchedSurvey, customKhsPrices, khsCatalogOverrides);
        calculatedMaterials = tiangRab
          .filter((r) => !r.isHeader && r.rencanaVol > 0 && r.section === 'MATERIAL')
          .map((r) => ({
            material: r.desc,
            qtyReksis: r.rencanaVol,
            qtyAllocated: r.rencanaVol,
            unit: r.sat || 'Batang',
            kategori: 'TIANG BETON',
            hargaSatuan: r.hargaSatuan,
            kode: r.kode,
          }));
        const rawJasa = tiangRab.filter((r) => !r.isHeader && r.rencanaVol > 0 && r.section === 'JASA');
        const totJasa = rawJasa.reduce((acc, r) => acc + r.rencanaVol * (r.hargaSatuan || 0), 0);
        calculatedJasa = rawJasa.map((r, idx) => ({
          id: r.id || `tb-jsa-${idx + 1}`,
          kode: r.kode || r.id,
          subKategori: 'PEKERJAAN PENDIRIAN TIANG BETON',
          deskripsi: r.desc,
          qtyTarget: r.rencanaVol,
          qtyRealisasi: 0,
          unit: r.sat || 'btg',
          hargaSatuan: r.hargaSatuan,
          bobotPersen: totJasa > 0 ? Math.round((r.rencanaVol * (r.hargaSatuan || 0) / totJasa) * 1000) / 10 : 0,
          progresPersen: 0,
        }));
      }
    }

    // Gunakan custom volumes jika sudah pernah diedit di preview
    const finalMaterials = previewCustomVolumes.materials && previewCustomVolumes.materials.length > 0
      ? previewCustomVolumes.materials
      : calculatedMaterials;
    const finalJasa = previewCustomVolumes.jasaItems && previewCustomVolumes.jasaItems.length > 0
      ? previewCustomVolumes.jasaItems
      : calculatedJasa;

    const previewWo: WorkOrderRecord = {
      id: previewNoWo || '537.10.WO.2026',
      noWorkOrder: previewNoWo || '537.10.WO.2026',
      customerName: selCandidate.customerName,
      idpel: selCandidate.idpel,
      category: previewCategory,
      vendor: previewVendor || 'PT. HILMAN PRIMA PERKASA',
      spkNumber: isP1 ? '0021.PJ/DAN.02.03/UP3-BTS/2026' : isP2 ? '0022.PJ/DAN.02.03/UP3-BTS/2026' : '0023.PJ/DAN.02.03/UP3-BTS/2026',
      validFrom: '02 Jan 2026',
      validTo: '31 Des 2026',
      supervisor: previewPengawas1 || 'Hasian Sitorus (TC Lola Konstruksi)',
      supervisor1: previewPengawas1 || 'Hasian Sitorus (TC Lola Konstruksi)',
      supervisor2: previewPengawas2 || '',
      progress: 0,
      status: 'Menunggu Persetujuan Asman',
      appliedAt: '02 Jan 2026',
      daftungId: selCandidate.id,
      surveyId: matchedSurvey?.id || selCandidate.id,
      reservationStatus: 'Belum Reservasi',
      approverName: 'WEGIG DIDIK KURNIAWAN',
      approverRole: 'ASMAN KONSTRUKSI',
      approverSignature: undefined,
      creatorName: creatorName.trim(),
      creatorRole: creatorRole.trim(),
      creatorSignature: creatorSig || undefined,
      materials: finalMaterials,
      jasaItems: finalJasa,
    };
    setSelectedDocWo(previewWo);
  };

  const visibleWorkOrders = useMemo(
    () => filterWorkOrdersForUser(workOrders, currentUser),
    [workOrders, currentUser]
  );

  const canManageWo = currentRole === 'Super Admin' || currentRole === 'Admin WO' || currentRole === 'Admin Daftung';

  const filteredWorkOrders = visibleWorkOrders.filter((w) => {
    const q = searchTerm.toLowerCase();
    const matchSearch =
      w.id.toLowerCase().includes(q) ||
      w.customerName.toLowerCase().includes(q) ||
      (w.daftungId || '').toLowerCase().includes(q) ||
      w.vendor.toLowerCase().includes(q) ||
      (w.supervisor1 || w.supervisor).toLowerCase().includes(q) ||
      (w.supervisor2 || '').toLowerCase().includes(q);

    const matchCategory =
      categoryFilter === 'ALL' ? true :
      categoryFilter === 'PENDING' ? (w.status === 'Menunggu Persetujuan Asman' || w.approvalStatus === 'PENDING') :
      categoryFilter === 'APPROVED' ? (w.approvalStatus === 'APPROVED' || w.status === 'Konstruksi' || w.status === 'Selesai' || w.status === 'Closeout') :
      categoryFilter === 'DRAFT' ? (w.status === 'Draf' || w.approvalStatus === 'DRAFT') :
      w.category === categoryFilter;

    return matchSearch && matchCategory;
  });

  const paginatedWorkOrders = filteredWorkOrders.slice(
    (woPage - 1) * woPageSize,
    woPage * woPageSize
  );

  const draftWoCount = visibleWorkOrders.filter((w) => w.status === 'Draf' || w.approvalStatus === 'DRAFT').length;
  const pendingApprovalCount = visibleWorkOrders.filter((w) => w.status === 'Menunggu Persetujuan Asman' || w.approvalStatus === 'PENDING').length;
  const currentDaftung = allApplyCandidates.find((d) => d.id === selectedDaftungId);

  return (
    <div className="space-y-6">
      {/* Header Bar dengan Tombol Utama + Apply Work Order */}
      <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h2 className="text-base font-bold text-slate-900">Work Order & Penerbitan Dokumen Pelaksanaan</h2>
            {draftWoCount > 0 && (
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-black bg-indigo-100 text-indigo-800 border border-indigo-300 flex items-center gap-1">
                <FileText className="w-3 h-3 text-indigo-600" />
                <span>{draftWoCount} Draf Siap Diajukan</span>
              </span>
            )}
            {pendingApprovalCount > 0 && (
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-black bg-amber-100 text-amber-800 border border-amber-300 flex items-center gap-1 animate-pulse">
                <Clock className="w-3 h-3 text-amber-600" />
                <span>{pendingApprovalCount} Menunggu Approval Asman</span>
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Kelola penerbitan Work Order, persetujuan Asman Konstruksi, penugasan vendor dan pengawas lapangan.
          </p>
        </div>

        {/* Tombol Apply WO langsung di Menu Work Order */}
        {canManageWo && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => handleOpenApplyModal()}
              className="px-4 py-2.5 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-bold transition shadow-xs flex items-center justify-center gap-2 cursor-pointer shrink-0"
            >
              <PlusCircle className="w-4 h-4" />
              <span>+ Apply Work Order</span>
            </button>
          </div>
        )}
      </div>

      {/* Filter and Search Toolbar */}
      <div className="bg-white p-3.5 sm:p-4 rounded-xl border border-slate-200 shadow-xs flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5 sm:gap-3 text-xs">
        <div className="relative w-full sm:flex-1 sm:max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Cari No. WO, Daftung, Pelanggan, Vendor, Pengawas..."
            value={searchTerm}
            onChange={(e) => {
              setSearchTerm(e.target.value);
              setWoPage(1);
            }}
            className="w-full pl-9 pr-4 py-2 border border-slate-200 rounded-lg text-xs bg-slate-50/50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition"
          />
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto">
          <Filter className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          <span className="text-slate-500 font-semibold text-[11px] shrink-0">Filter:</span>
          <select
            value={categoryFilter}
            onChange={(e) => {
              setCategoryFilter(e.target.value);
              setWoPage(1);
            }}
            className="flex-1 sm:flex-none min-w-0 p-2 border border-slate-200 rounded-lg text-xs font-semibold bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500/20 cursor-pointer"
          >
            <option value="ALL">📋 Semua Work Order ({visibleWorkOrders.length})</option>
            <option value="PENDING">⏳ Menunggu Persetujuan Asman ({visibleWorkOrders.filter(w => w.status === 'Menunggu Persetujuan Asman' || w.approvalStatus === 'PENDING').length})</option>
            <option value="APPROVED">✓ Disetujui Asman ({visibleWorkOrders.filter(w => w.approvalStatus === 'APPROVED' || w.status === 'Konstruksi' || w.status === 'Selesai' || w.status === 'Closeout').length})</option>
            <option value="DRAFT">📝 Draf Konsep ({visibleWorkOrders.filter(w => w.status === 'Draf' || w.approvalStatus === 'DRAFT').length})</option>
            <option value="WO Paket 1">WO Paket 1</option>
            <option value="WO Tiang">WO Tiang</option>
            <option value="WO Paket 2">WO Paket 2</option>
          </select>
        </div>
      </div>

      {/* Tabel Ringkas Work Order (Mobile Cards + Desktop 5 Kolom) */}
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs overflow-hidden">
        {/* MOBILE CARD VIEW (< md) */}
        <div className="md:hidden divide-y divide-slate-100">
          {filteredWorkOrders.length === 0 ? (
            <div className="py-10 text-center text-slate-400 text-xs">
              Tidak ada data Work Order yang sesuai dengan pencarian atau filter.
            </div>
          ) : (
            paginatedWorkOrders.map((w) => {
              const isDraft = w.status === 'Draf' || w.approvalStatus === 'DRAFT';
              const isPending = w.status === 'Menunggu Persetujuan Asman';
              const isRejected = w.status === 'Dikembalikan' || w.approvalStatus === 'REJECTED';
              const isCompleted = isWoSelesaiOpsiA(w);
              const progMat = w.progressMaterial !== undefined ? w.progressMaterial : 0;
              const progJas = w.progressJasa !== undefined ? w.progressJasa : (isCompleted ? 100 : w.progress || 0);
              const s1 = parseSupervisor(w.supervisor1 || w.supervisor);
              const s2 = w.supervisor2 ? parseSupervisor(w.supervisor2) : null;

              return (
                <div
                  key={w.id}
                  onClick={() => setDetailWoId(w.id)}
                  className="p-4 space-y-2.5 active:bg-slate-50 transition-colors cursor-pointer"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-mono font-bold text-slate-900 text-xs">{w.id}</span>
                        <span className="px-1.5 py-0.5 rounded text-[9.5px] font-bold bg-blue-50 text-blue-800 border border-blue-200">
                          {w.category === 'WO Paket 1' ? 'Paket 1' : w.category === 'WO Paket 2' ? 'Paket 2' : 'WO Tiang'}
                        </span>
                      </div>
                      <div className="font-bold text-slate-800 text-xs mt-1">{w.customerName}</div>
                      <div className="text-[10.5px] text-slate-600 font-medium mt-0.5 truncate">
                        {w.vendor}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-1 text-[10px] text-slate-500">
                        <span className="inline-flex items-center gap-1 min-w-0">
                          <span className="text-[8.5px] font-black px-1 py-0.2 rounded bg-blue-50 text-blue-700 border border-blue-200 shrink-0">P1</span>
                          <span className="truncate">{s1.name}</span>
                        </span>
                        {s2 && (
                          <span className="inline-flex items-center gap-1 min-w-0">
                            <span className="text-[8.5px] font-black px-1 py-0.2 rounded bg-amber-50 text-amber-800 border border-amber-200 shrink-0">P2</span>
                            <span className="truncate">{s2.name}</span>
                          </span>
                        )}
                      </div>
                    </div>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 border ${
                      isCompleted
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : isRejected
                        ? 'bg-rose-50 text-rose-700 border-rose-200'
                        : isPending
                        ? 'bg-amber-50 text-amber-800 border-amber-200'
                        : 'bg-blue-50 text-blue-700 border-blue-200'
                    }`}>
                      {isCompleted ? 'Selesai' : isPending ? 'Tunggu Asman' : w.status}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-[10.5px]">
                    <div className="bg-slate-50 p-2 rounded-lg border border-slate-100">
                      <div className="flex justify-between mb-1">
                        <span className="text-slate-500">Material</span>
                        <b className="text-slate-800">{progMat}%</b>
                      </div>
                      <div className="w-full bg-slate-200 rounded-full h-1.5 overflow-hidden">
                        <div className="h-1.5 rounded-full bg-amber-500" style={{ width: `${progMat}%` }} />
                      </div>
                    </div>
                    <div className="bg-slate-50 p-2 rounded-lg border border-slate-100">
                      <div className="flex justify-between mb-1">
                        <span className="text-slate-500">Jasa</span>
                        <b className="text-slate-800">{progJas}%</b>
                      </div>
                      <div className="w-full bg-slate-200 rounded-full h-1.5 overflow-hidden">
                        <div className="h-1.5 rounded-full bg-blue-500" style={{ width: `${progJas}%` }} />
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      onClick={() => setDetailWoId(w.id)}
                      className="w-full py-2 px-3 text-[11px] font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200/80 border border-slate-200 rounded-lg inline-flex items-center justify-center gap-1.5 cursor-pointer transition"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>Detail</span>
                    </button>

                    {isDraft && canManageWo ? (
                      <button
                        type="button"
                        onClick={() => {
                          if (confirm(`Ajukan Work Order ${w.id} ke Asman Konstruksi?`)) {
                            submitWoToAsman(w.id);
                          }
                        }}
                        className="w-full py-2 px-3 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-[11px] font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition"
                      >
                        <Send className="w-3 h-3" />
                        <span>Ajukan</span>
                      </button>
                    ) : isRejected && canManageWo ? (
                      <button
                        type="button"
                        onClick={() => handleOpenRevision(w)}
                        className="w-full py-2 px-3 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-[11px] font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Revisi</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setSelectedDocWo(w)}
                        className="w-full py-2 px-3 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-lg text-[11px] font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        <span>{isPending || isDraft ? 'Draf' : 'Dokumen'}</span>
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
            <thead className="bg-slate-50/90 border-b border-slate-200 text-slate-500 uppercase font-bold text-[10.5px] tracking-wider">
              <tr>
                <th className="py-3 px-4 w-[27%]">Work Order &amp; Pelanggan</th>
                <th className="py-3 px-3 w-[24%]">Vendor &amp; Pengawas</th>
                <th className="py-3 px-3 w-[17%]">Progres</th>
                <th className="py-3 px-3 w-[15%] text-center">Status</th>
                <th className="py-3 px-4 w-[17%] text-center">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredWorkOrders.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-slate-400 text-xs">
                    Tidak ada data Work Order yang sesuai dengan pencarian atau filter.
                  </td>
                </tr>
              ) : (
                paginatedWorkOrders.map((w) => {
                  const isDraft = w.status === 'Draf' || w.approvalStatus === 'DRAFT';
                  const isPending = w.status === 'Menunggu Persetujuan Asman';
                  const isRejected = w.status === 'Dikembalikan' || w.approvalStatus === 'REJECTED';
                  const isCompleted = isWoSelesaiOpsiA(w);
                  const isSelected = detailWoId === w.id;

                  const mats = w.materials || [];
                  const isAllMatVerified = mats.length > 0 && mats.every((m) => {
                    if (m.isHold || !m.isVerified) return false;
                    const req = m.qtyReserved !== undefined ? m.qtyReserved : (m.qtyAllocated ?? m.qtyReksis ?? 0);
                    return req > 0 ? (m.qtyTaken || 0) >= req : true;
                  });

                  const progMat = isAllMatVerified
                    ? 100
                    : (w.progressMaterial !== undefined ? w.progressMaterial : 0);
                  const progJas = w.progressJasa !== undefined ? w.progressJasa : (isCompleted ? 100 : w.progress || 0);

                  const s1 = parseSupervisor(w.supervisor1 || w.supervisor);
                  const s2 = w.supervisor2 ? parseSupervisor(w.supervisor2) : null;

                  return (
                    <tr
                      key={w.id}
                      onClick={() => setDetailWoId(w.id)}
                      className={`transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-blue-50/70'
                          : isRejected
                          ? 'bg-rose-50/30 hover:bg-rose-50/60'
                          : isDraft
                          ? 'bg-indigo-50/20 hover:bg-indigo-50/40'
                          : isPending
                          ? 'bg-amber-50/25 hover:bg-amber-50/50'
                          : 'hover:bg-slate-50/80'
                      }`}
                    >
                      {/* 1. WORK ORDER, PAKET & PELANGGAN */}
                      <td className="py-3 px-4 align-middle">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-bold font-mono text-slate-900 text-xs">
                            {w.id}
                          </span>
                          <span
                            className={`px-1.5 py-0.5 rounded text-[9.5px] font-bold border ${
                              w.category === 'WO Paket 1'
                                ? 'bg-amber-50 text-amber-800 border-amber-200'
                                : w.category === 'WO Paket 2'
                                ? 'bg-blue-50 text-blue-800 border-blue-200'
                                : w.category === 'WO Tiang'
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                : 'bg-slate-100 text-slate-800 border-slate-300'
                            }`}
                          >
                            {w.category === 'WO Paket 1' ? 'Paket 1' : w.category === 'WO Paket 2' ? 'Paket 2' : w.category === 'WO Tiang' ? 'WO Tiang' : w.category}
                          </span>
                        </div>
                        <div className="font-semibold text-slate-800 text-xs mt-0.5 whitespace-normal break-words leading-snug" title={w.customerName}>
                          {w.customerName}
                        </div>
                        <div className="flex items-center gap-1.5 mt-0.5 text-[10.5px] text-slate-400">
                          <span className="font-mono text-slate-500">{w.daftungId || '-'}</span>
                          {w.ulp && (
                            <>
                              <span>•</span>
                              <span className="truncate">{w.ulp}</span>
                            </>
                          )}
                        </div>
                      </td>

                      {/* 2. VENDOR & PENGAWAS */}
                      <td className="py-3 px-3 align-middle">
                        <div className="font-semibold text-slate-800 text-xs truncate" title={w.vendor}>
                          {w.vendor}
                        </div>
                        <div className="flex items-center gap-1 mt-1 text-[10.5px] text-slate-600 min-w-0">
                          <span className="text-[8.5px] font-black px-1 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 shrink-0">
                            P1
                          </span>
                          <span className="truncate" title={w.supervisor1 || w.supervisor}>
                            {s1.name}
                          </span>
                        </div>
                        {s2 && (
                          <div className="flex items-center gap-1 mt-0.5 text-[10.5px] text-slate-600 min-w-0">
                            <span className="text-[8.5px] font-black px-1 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 shrink-0">
                              P2
                            </span>
                            <span className="truncate" title={`Pengawas 2: ${s2.name}${s2.role ? ` (${s2.role})` : ''}`}>
                              {s2.name}
                            </span>
                          </div>
                        )}
                        {w.supervisorHistory && w.supervisorHistory.length > 0 && (
                          <div className="mt-0.5">
                            <span className="inline-flex items-center gap-0.5 text-[9.5px] font-semibold text-amber-700">
                              <Clock className="w-2.5 h-2.5" />
                              {w.supervisorHistory.length}x Dialihkan
                            </span>
                          </div>
                        )}
                      </td>

                      {/* 3. PROGRES MATERIAL & JASA (RINGKAS) */}
                      <td className="py-3 px-3 align-middle">
                        <div className="space-y-1.5">
                          <div>
                            <div className="flex items-center justify-between text-[10px] mb-0.5">
                              <span className="text-slate-500 font-medium">Material</span>
                              <span className="font-bold text-slate-700 tabular-nums">{progMat}%</span>
                            </div>
                            <div className="w-full bg-slate-200 rounded-full h-1.5 overflow-hidden">
                              <div
                                className={`h-1.5 rounded-full transition-all duration-300 ${
                                  progMat === 100 ? 'bg-emerald-500' : progMat > 0 ? 'bg-amber-500' : 'bg-slate-300'
                                }`}
                                style={{ width: `${progMat}%` }}
                              />
                            </div>
                          </div>
                          <div>
                            <div className="flex items-center justify-between text-[10px] mb-0.5">
                              <span className="text-slate-500 font-medium">Jasa</span>
                              <span className="font-bold text-slate-700 tabular-nums">{progJas}%</span>
                            </div>
                            <div className="w-full bg-slate-200 rounded-full h-1.5 overflow-hidden">
                              <div
                                className={`h-1.5 rounded-full transition-all duration-300 ${
                                  progJas === 100 ? 'bg-emerald-500' : progJas > 0 ? 'bg-blue-500' : 'bg-slate-300'
                                }`}
                                style={{ width: `${progJas}%` }}
                              />
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* 4. STATUS */}
                      <td className="py-3 px-3 align-middle text-center">
                        {isRejected ? (
                          <div className="flex flex-col items-center gap-0.5">
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800 border border-rose-300">
                              <AlertTriangle className="w-3 h-3 text-rose-600 shrink-0" />
                              <span>Dikembalikan</span>
                            </span>
                            {w.rejectionReason && (
                              <span className="text-[9.5px] text-rose-600 max-w-full truncate" title={w.rejectionReason}>
                                {w.rejectionReason}
                              </span>
                            )}
                          </div>
                        ) : isDraft ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-900 border border-indigo-200">
                            <FileText className="w-3 h-3 text-indigo-600 shrink-0" />
                            <span>Draf</span>
                          </span>
                        ) : isPending ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-900 border border-amber-200">
                            <Clock className="w-3 h-3 text-amber-700 shrink-0" />
                            <span>Tunggu Asman</span>
                          </span>
                        ) : isCompleted ? (
                          <span
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200"
                            title={`Selesai & Closeout oleh ${w.progressLockedBy || 'Pengawas'}`}
                          >
                            <Check className="w-3 h-3 text-emerald-600 shrink-0" />
                            <span>Selesai</span>
                          </span>
                        ) : w.status === 'Closeout' || w.progressJasaLocked ? (
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                              w.returStatus === 'RETUR_DITOLAK'
                                ? 'bg-rose-50 text-rose-800 border-rose-200'
                                : w.returStatus === 'MENUNGGU_VERIFIKASI_GUDANG'
                                ? 'bg-orange-50 text-orange-800 border-orange-200'
                                : w.vendorRealizationSubmitted && !w.pengawasRealizationVerified
                                ? 'bg-purple-50 text-purple-800 border-purple-200'
                                : 'bg-amber-50 text-amber-900 border-amber-200'
                            }`}
                          >
                            <Lock className="w-3 h-3 shrink-0" />
                            <span>
                              {w.returStatus === 'RETUR_DITOLAK'
                                ? 'Revisi Retur'
                                : w.returStatus === 'MENUNGGU_VERIFIKASI_GUDANG'
                                ? 'Verif Gudang'
                                : w.vendorRealizationSubmitted && !w.pengawasRealizationVerified
                                ? 'Verif TUG-10'
                                : 'Closeout'}
                            </span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 text-blue-800 border border-blue-200">
                            <span>
                              {w.status === 'Selesai'
                                ? (w.progress || 0) >= 100
                                  ? 'Tunggu Closeout'
                                  : 'Konstruksi'
                                : (w.progress || 0) >= 100 && w.sjVerificationStatus === 'SESUAI' && w.progressStatus === 'DISETUJUI'
                                ? 'Tunggu Closeout'
                                : w.status}
                            </span>
                          </span>
                        )}
                      </td>

                      {/* 5. AKSI RINGKAS + DETAIL */}
                      <td
                        className="py-3 px-4 text-center align-middle"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="flex items-center justify-center gap-1.5">
                          {isDraft && canManageWo ? (
                            <button
                              type="button"
                              onClick={() => {
                                if (confirm(`Ajukan Work Order ${w.id} (${w.category}) ke Asman Konstruksi untuk diverifikasi dan disetujui?`)) {
                                  submitWoToAsman(w.id);
                                }
                              }}
                              className="px-2.5 py-1.5 inline-flex items-center gap-1 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg transition cursor-pointer shadow-xs font-bold text-[11px] whitespace-nowrap"
                              title="Ajukan Work Order ke Asman Konstruksi"
                            >
                              <Send className="w-3 h-3" />
                              <span>Ajukan</span>
                            </button>
                          ) : isRejected && canManageWo ? (
                            <button
                              type="button"
                              onClick={() => handleOpenRevision(w)}
                              className="px-2.5 py-1.5 inline-flex items-center gap-1 bg-rose-600 hover:bg-rose-700 text-white rounded-lg transition cursor-pointer shadow-xs font-bold text-[11px] whitespace-nowrap"
                              title="Perbaiki Data & Ajukan Ulang ke Asman"
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>Revisi</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setSelectedDocWo(w)}
                              className={`px-2.5 py-1.5 inline-flex items-center gap-1 rounded-lg transition cursor-pointer shadow-2xs font-bold text-[11px] border whitespace-nowrap ${
                                isPending || isDraft
                                  ? 'bg-amber-50 hover:bg-amber-100 text-amber-800 border-amber-200'
                                  : 'bg-blue-50 hover:bg-blue-100 text-blue-700 border-blue-200'
                              }`}
                              title={isPending || isDraft ? 'Lihat Draf Dokumen Work Order' : 'Cetak Dokumen Resmi Work Order & RAB'}
                            >
                              <Printer className="w-3.5 h-3.5" />
                              <span>{isPending || isDraft ? 'Draf' : 'Dokumen'}</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => setDetailWoId(w.id)}
                            className="p-1.5 text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg transition border border-slate-200 cursor-pointer"
                            title="Buka Detail & Aksi Lainnya"
                          >
                            <Eye className="w-3.5 h-3.5" />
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
          currentPage={woPage}
          totalItems={filteredWorkOrders.length}
          itemsPerPage={woPageSize}
          onPageChange={setWoPage}
          onItemsPerPageChange={setWoPageSize}
          pageSizeOptions={[5, 10, 25, 50]}
        />
      </div>

      {/* PANEL DETAIL WORK ORDER (SLIDE-OVER DRAWER) */}
      {detailWo && (() => {
        const w = detailWo;
        const isDraft = w.status === 'Draf' || w.approvalStatus === 'DRAFT';
        const isPending = w.status === 'Menunggu Persetujuan Asman';
        const isRejected = w.status === 'Dikembalikan' || w.approvalStatus === 'REJECTED';
        const isCompleted = isWoSelesaiOpsiA(w);

        const mats = w.materials || [];
        const isAllMatVerified = mats.length > 0 && mats.every((m) => {
          if (m.isHold || !m.isVerified) return false;
          const req = m.qtyReserved !== undefined ? m.qtyReserved : (m.qtyAllocated ?? m.qtyReksis ?? 0);
          return req > 0 ? (m.qtyTaken || 0) >= req : true;
        });
        const progMat = isAllMatVerified ? 100 : (w.progressMaterial !== undefined ? w.progressMaterial : 0);
        const progJas = w.progressJasa !== undefined ? w.progressJasa : (isCompleted ? 100 : w.progress || 0);
        const s1 = parseSupervisor(w.supervisor1 || w.supervisor);
        const s2 = w.supervisor2 ? parseSupervisor(w.supervisor2) : null;

        return (
          <div
            className="fixed inset-0 z-40 bg-slate-900/40 backdrop-blur-[1px] flex justify-end"
            onClick={() => setDetailWoId(null)}
          >
            <div
              className="bg-white w-full max-w-md h-full shadow-2xl border-l border-slate-200 flex flex-col animate-in slide-in-from-right duration-200"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Header Drawer */}
              <div className="p-5 border-b border-slate-100 flex items-start justify-between gap-3 bg-slate-50/70">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap mb-1">
                    <span className="font-mono text-[11px] font-bold text-slate-900 bg-white px-2 py-0.5 rounded border border-slate-200">
                      {w.id}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                        w.category === 'WO Paket 1'
                          ? 'bg-amber-50 text-amber-800 border-amber-200'
                          : w.category === 'WO Paket 2'
                          ? 'bg-blue-50 text-blue-800 border-blue-200'
                          : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      }`}
                    >
                      {w.category}
                    </span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-200">
                      {w.status}
                    </span>
                  </div>
                  <h3 className="text-sm font-extrabold text-slate-900 leading-snug break-words">
                    {w.customerName}
                  </h3>
                  <p className="text-[11px] text-slate-500 mt-0.5 font-mono">
                    Daftung: {w.daftungId || '-'} {w.idpel ? `• IDPEL ${w.idpel}` : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setDetailWoId(null)}
                  className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 rounded-lg transition cursor-pointer shrink-0"
                  title="Tutup panel detail"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Body Drawer */}
              <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
                {isRejected && w.rejectionReason && (
                  <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 space-y-1">
                    <div className="font-bold text-[11px] flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 text-rose-600" />
                      <span>Catatan Pengembalian Asman</span>
                    </div>
                    <p className="text-[11px] leading-relaxed">{w.rejectionReason}</p>
                  </div>
                )}

                {/* Progres Material & Jasa */}
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 space-y-3">
                  <div className="text-[10.5px] font-bold uppercase tracking-wider text-slate-500">
                    Ringkasan Progres Pelaksanaan
                  </div>
                  <div className="space-y-2.5">
                    <div>
                      <div className="flex items-center justify-between text-[11px] mb-1">
                        <span className="font-semibold text-slate-700">Progres Material ({mats.length} item)</span>
                        <span className="font-bold text-slate-900 tabular-nums">{progMat}%</span>
                      </div>
                      <div className="w-full bg-slate-200 rounded-full h-2 overflow-hidden">
                        <div
                          className={`h-2 rounded-full ${progMat === 100 ? 'bg-emerald-500' : progMat > 0 ? 'bg-amber-500' : 'bg-slate-300'}`}
                          style={{ width: `${progMat}%` }}
                        />
                      </div>
                    </div>
                    <div>
                      <div className="flex items-center justify-between text-[11px] mb-1">
                        <span className="font-semibold text-slate-700">Progres Jasa ({(w.jasaItems || []).length} item)</span>
                        <span className="font-bold text-slate-900 tabular-nums">{progJas}%</span>
                      </div>
                      <div className="w-full bg-slate-200 rounded-full h-2 overflow-hidden">
                        <div
                          className={`h-2 rounded-full ${progJas === 100 ? 'bg-emerald-500' : progJas > 0 ? 'bg-blue-500' : 'bg-slate-300'}`}
                          style={{ width: `${progJas}%` }}
                        />
                      </div>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-200/70 text-[11px]">
                    <div>
                      <span className="text-slate-400 block text-[10px]">Status Reservasi</span>
                      <span className="font-semibold text-slate-700">{w.reservationStatus || 'Belum Reservasi'}</span>
                    </div>
                    <div>
                      <span className="text-slate-400 block text-[10px]">No. Reservasi / SJ</span>
                      <span className="font-mono font-semibold text-slate-700 truncate block">
                        {w.suratJalanNumber || w.reservationNumber || '—'}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Vendor & Kontrak */}
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2">
                  <div className="flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-wider text-slate-500">
                    <Building2 className="w-3.5 h-3.5 text-slate-400" />
                    <span>Vendor &amp; Kontrak SPK</span>
                  </div>
                  <div className="font-bold text-slate-900">{w.vendor}</div>
                  {w.spkNumber && (
                    <div className="text-[11px] font-mono text-slate-600 bg-white px-2.5 py-1.5 rounded-lg border border-slate-200">
                      SPK: {w.spkNumber}
                    </div>
                  )}
                  {(w.narahubung || w.phone) && (
                    <div className="flex items-center gap-3 text-[11px] text-slate-600 pt-1">
                      {w.narahubung && <span>PIC: <b>{w.narahubung}</b></span>}
                      {w.phone && (
                        <span className="inline-flex items-center gap-1 font-mono">
                          <Phone className="w-3 h-3 text-slate-400" />
                          {w.phone}
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {/* Pengawas Lapangan */}
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-wider text-slate-500">
                      <UserCheck className="w-3.5 h-3.5 text-blue-500" />
                      <span>Pengawas Lapangan</span>
                    </div>
                    {(currentRole === 'Super Admin' || currentRole === 'Admin WO') && (
                      <button
                        type="button"
                        onClick={() => {
                          setReassignModalWo(w);
                          setReassignType('Pengawas 1');
                          setReassignNewSupervisor(supervisors[0] ? `${supervisors[0].name} (${supervisors[0].role})` : '');
                          setReassignReason('');
                        }}
                        className="inline-flex items-center gap-1 text-[10.5px] font-bold text-blue-700 hover:text-blue-900 bg-blue-50 hover:bg-blue-100 px-2 py-1 rounded-lg border border-blue-200 transition cursor-pointer"
                      >
                        <UserCheck className="w-3 h-3" />
                        <span>Alihkan</span>
                      </button>
                    )}
                  </div>
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2 p-2 bg-white rounded-lg border border-slate-200">
                      <span className="text-[9px] font-black px-1.5 py-0.5 rounded bg-blue-100 text-blue-800 border border-blue-200 shrink-0">P1</span>
                      <div className="min-w-0">
                        <div className="font-bold text-slate-800 text-[11.5px] truncate">{s1.name}</div>
                        {s1.role && <div className="text-[10px] text-slate-500 truncate">{s1.role}</div>}
                      </div>
                    </div>
                    {s2 && (
                      <div className="flex items-center gap-2 p-2 bg-white rounded-lg border border-slate-200">
                        <span className="text-[9px] font-black px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200 shrink-0">P2</span>
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-800 text-[11.5px] truncate">{s2.name}</div>
                          {s2.role && <div className="text-[10px] text-slate-500 truncate">{s2.role}</div>}
                        </div>
                      </div>
                    )}
                  </div>
                  {w.supervisorHistory && w.supervisorHistory.length > 0 && (
                    <div className="text-[10.5px] text-amber-700 font-semibold flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      <span>Riwayat pengalihan: {w.supervisorHistory.length} kali</span>
                    </div>
                  )}
                </div>

                {/* Info Teknis & Lokasi */}
                {(w.location || w.daya || w.ulp || w.penyulang) && (
                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2">
                    <div className="text-[10.5px] font-bold uppercase tracking-wider text-slate-500">
                      Data Teknis &amp; Lokasi
                    </div>
                    {w.location && <p className="text-slate-700 leading-relaxed">{w.location}</p>}
                    <div className="grid grid-cols-2 gap-2 pt-1.5 border-t border-slate-200/70 text-[11px]">
                      <div>
                        <span className="text-slate-400 block text-[10px]">Daya &amp; Tarif</span>
                        <span className="font-semibold text-slate-700">
                          {w.daya ? `${formatDaya(w.daya)} VA` : '—'} {w.tarif ? `(${w.tarif})` : ''}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-400 block text-[10px]">ULP / Penyulang</span>
                        <span className="font-semibold text-slate-700 truncate block">
                          {w.ulp || '—'}{w.penyulang ? ` • ${w.penyulang}` : ''}
                        </span>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Footer Aksi Drawer */}
              <div className="p-4 border-t border-slate-200 bg-slate-50/80 space-y-2">
                <button
                  type="button"
                  onClick={() => setSelectedDocWo(w)}
                  className="w-full py-2.5 px-4 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-bold transition shadow-xs flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                  <span>{isDraft || isPending ? 'Lihat Draf Dokumen WO' : 'Cetak / Lihat Dokumen WO & RAB'}</span>
                </button>

                <div className="flex items-center gap-2">
                  {isDraft && canManageWo && (
                    <button
                      type="button"
                      onClick={() => {
                        if (confirm(`Ajukan Work Order ${w.id} (${w.category}) ke Asman Konstruksi untuk diverifikasi dan disetujui?`)) {
                          submitWoToAsman(w.id);
                        }
                      }}
                      className="flex-1 py-2 px-3 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-[11px] font-bold transition inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>Ajukan ke Asman</span>
                    </button>
                  )}

                  {isRejected && canManageWo && (
                    <button
                      type="button"
                      onClick={() => {
                        setDetailWoId(null);
                        handleOpenRevision(w);
                      }}
                      className="flex-1 py-2 px-3 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-[11px] font-bold transition inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Perbaiki &amp; Ajukan Ulang</span>
                    </button>
                  )}

                  {(isDraft || isRejected || isPending) && canManageWo ? (
                    <button
                      type="button"
                      onClick={() => {
                        if (confirm(`Apakah Anda yakin ingin membatalkan/menghapus Work Order ${w.id}?`)) {
                          deleteWorkOrder(w.id);
                          setDetailWoId(null);
                        }
                      }}
                      className="py-2 px-3 text-[11px] font-semibold text-rose-600 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-xl transition inline-flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>{isPending ? 'Batalkan' : 'Hapus'}</span>
                    </button>
                  ) : (
                    <div className="ml-auto">
                      <SuperAdminDeleteWoButton wo={w} />
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* MODAL 1: APPLY WORK ORDER BARU (EXCEL INPUT MATRIX) */}
      {isApplyModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-6xl w-full shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[94vh] animate-in fade-in zoom-in-95 duration-150">
            {/* Header Modal */}
            <div className="p-4 px-6 bg-slate-900 text-white flex items-center justify-between">
              <div>
                <h3 className="font-extrabold text-sm flex items-center gap-2">
                  <HardHat className="w-4 h-4 text-emerald-400" />
                  <span>Inputan Apply Work Order (WO) — Paket 1, Paket 2 & WO Tiang</span>
                </h3>
                <p className="text-[11px] text-slate-300 mt-0.5">
                  Aturan format penomoran WO: <code className="text-emerald-300 font-mono font-bold">[NO URUT].[BULAN].WO.[P1/P2/TB].[TAHUN]</code>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsApplyModalOpen(false)}
                className="text-slate-400 hover:text-white p-1 rounded-lg transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Resolved Survey untuk Data Pelanggan */}
            {(() => {
              const matchedSurvey = surveys.find(
                (s) =>
                  s.id === selectedDaftungId ||
                  (currentDaftung && s.customerName.toLowerCase() === currentDaftung.customerName.toLowerCase())
              );

              const dayaDisplay = formatDaya(matchedSurvey?.dayaBaru || matchedSurvey?.daya);
              const tarifDisplay = matchedSurvey?.tarifBaru || matchedSurvey?.tarif || '-';
              const alamatDisplay = matchedSurvey?.address || matchedSurvey?.location || '-';
              const koordinatDisplay = (matchedSurvey?.poles && matchedSurvey.poles[0]?.lat)
                ? `${matchedSurvey.poles[0].lat.toFixed(6)}, ${matchedSurvey.poles[0].lng?.toFixed(6)}`
                : (matchedSurvey?.latitude ? `${matchedSurvey.latitude.toFixed(6)}, ${matchedSurvey.longitude?.toFixed(6)}` : '-');

              return (
                <form onSubmit={handleSubmitApplyWo} className="p-6 overflow-y-auto space-y-5 text-xs flex-1">
                  {/* 1. Data Pelanggan Terpilih dari Potensi Daftung (Otomatis & Terkunci) */}
                  <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-3">
                    <div className="flex items-center justify-between pb-2 border-b border-slate-200">
                      <div className="flex items-center gap-2">
                        <span className="w-2 h-2 rounded-full bg-blue-600"></span>
                        <label className="text-slate-800 font-bold text-xs uppercase tracking-wide">
                          Data Pelanggan Potensi Daftung (Siap Apply WO)
                        </label>
                      </div>
                      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-blue-100 text-blue-800 border border-blue-200">
                        Otomatis Sesuai Pilihan
                      </span>
                    </div>

                    {allApplyCandidates.length > 1 && (
                      <div className="space-y-1">
                        <label className="text-[11px] font-bold text-slate-700 block">
                          Pilih Pelanggan / ID Permohonan:
                        </label>
                        <select
                          value={selectedDaftungId}
                          onChange={(e) => handleCandidateChange(e.target.value)}
                          className="w-full px-3 py-2 border border-blue-300 rounded-xl text-xs bg-white text-slate-900 font-bold focus:ring-2 focus:ring-blue-500/20 cursor-pointer"
                        >
                          {allApplyCandidates.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.customerName} ({c.id}) • {c.status}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    {currentDaftung ? (
                      /* Data Identitas Pelanggan (Tanpa pemotongan teks) */
                      <div className="p-3.5 bg-white border border-blue-200 rounded-xl text-xs text-slate-700 shadow-2xs space-y-2.5">
                        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-start">
                          <div className="md:col-span-5">
                            <span className="text-slate-500 block text-[10px] uppercase font-bold tracking-wider">Nama Pelanggan:</span>
                            <b className="text-slate-900 text-sm font-black leading-snug break-words">
                              {currentDaftung.customerName}
                            </b>
                          </div>
                          <div className="md:col-span-3">
                            <span className="text-slate-500 block text-[10px] uppercase font-bold tracking-wider">IDPEL:</span>
                            <b className="font-mono text-slate-900 text-xs block">{currentDaftung.idpel || '-'}</b>
                          </div>
                          <div className="md:col-span-2">
                            <span className="text-slate-500 block text-[10px] uppercase font-bold tracking-wider">Tarif / Daya:</span>
                            <span className="font-bold text-slate-900">{tarifDisplay} / {dayaDisplay} VA</span>
                          </div>
                          <div className="md:col-span-2">
                            <span className="text-slate-500 block text-[10px] uppercase font-bold tracking-wider">Status:</span>
                            <span className={`inline-block px-2 py-0.5 rounded text-[11px] font-bold ${
                              currentDaftung.status === 'Perlu Revisi' 
                                ? 'bg-rose-100 text-rose-700 border border-rose-300' 
                                : 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                            }`}>
                              {currentDaftung.status}
                            </span>
                          </div>
                        </div>

                        <div className="pt-2 border-t border-slate-100 text-[11px] flex flex-wrap items-center gap-x-6 gap-y-1 text-slate-600">
                          <div>
                            <span className="text-slate-400 font-semibold">Alamat: </span>
                            <span className="text-slate-800 font-medium break-words">{alamatDisplay}</span>
                          </div>
                          <div>
                            <span className="text-slate-400 font-semibold">Titik Koordinat: </span>
                            <span className="font-mono text-slate-800">{koordinatDisplay}</span>
                          </div>
                          <div>
                            <span className="text-slate-400 font-semibold">Sumber: </span>
                            <span className="text-slate-800 font-medium">{currentDaftung.source} ({currentDaftung.id})</span>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-amber-800 text-xs font-semibold">
                        Tidak ada pelanggan yang dipilih. Silakan klik Apply WO dari tabel Potensi Daftung.
                      </div>
                    )}
                  </div>

              {/* Banner Informasi Seleksi Otomatis Paket Sesuai Survey */}
              {(!candidateHasP1 || !candidateHasP2 || !candidateHasTiang) && (
                <div className="p-3 bg-blue-50/80 border border-blue-200 rounded-xl text-blue-900 text-xs flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="p-1.5 bg-blue-600 text-white rounded-lg text-xs font-bold">⚡ Aturan PLN</span>
                    <span>
                      Paket WO otomatis disesuaikan dengan hasil survey lapangan:{' '}
                      <b>{!candidateHasP1 ? 'Tanpa JTM • ' : ''}{!candidateHasP2 ? 'Tanpa JTR • ' : ''}{!candidateHasTiang ? 'Tanpa Pengadaan Tiang (Semua Tiang Eksisting / Underbuilt)' : ''}</b>
                    </span>
                  </div>
                  <span className="text-[11px] font-semibold text-blue-700 bg-white px-2.5 py-0.5 rounded-lg border border-blue-200">
                    Otomatis Filter
                  </span>
                </div>
              )}

              {/* 3. FORM PENUGASAN PAKET: PAKET 1, PAKET 2 & WO TIANG (Hanya muncul jika ada di hasil survey) */}
              <div className={`grid grid-cols-1 gap-4 ${
                [candidateHasP1, candidateHasP2, candidateHasTiang].filter(Boolean).length === 1
                  ? 'lg:grid-cols-1 max-w-xl mx-auto'
                  : [candidateHasP1, candidateHasP2, candidateHasTiang].filter(Boolean).length === 2
                  ? 'lg:grid-cols-2'
                  : 'lg:grid-cols-3'
              }`}>
                {/* ================= CARD 1: PAKET 1 (P1) ================= */}
                {candidateHasP1 && (
                  <div className={`rounded-xl border transition-all p-4 space-y-3.5 flex flex-col justify-between ${
                    p1Enabled ? 'bg-slate-50/90 border-slate-200' : 'bg-slate-100/50 border-slate-200 opacity-60'
                  }`}>
                  <div className="space-y-3.5">
                    {/* Header Card */}
                    <div className="flex items-center justify-between pb-2.5 border-b border-slate-200">
                      <label className="flex items-center gap-2 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={p1Enabled}
                          onChange={(e) => setP1Enabled(e.target.checked)}
                          className="w-4 h-4 rounded text-blue-600 focus:ring-blue-500 cursor-pointer"
                        />
                        <div className="flex items-center gap-1.5">
                          <div className="p-1 bg-amber-100 text-amber-800 rounded">
                            <Briefcase className="w-3.5 h-3.5" />
                          </div>
                          <div>
                            <h4 className="font-extrabold text-slate-900 text-xs">PAKET 1</h4>
                            <p className="text-[10px] text-slate-500">JTM, Gardu Distribusi & SKTM</p>
                          </div>
                        </div>
                      </label>
                      <div className="flex items-center gap-1.5">
                        <span className="text-[9px] font-extrabold px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-300 font-mono">
                          P1 • TM
                        </span>
                        <span className="text-[10px] font-mono font-bold text-amber-900 bg-amber-100/80 px-2 py-0.5 rounded border border-amber-300" title="Nomor Work Order Berurutan Otomatis">
                          {p1NoWo}
                        </span>
                      </div>
                    </div>

                    {/* Vendor Pelaksana */}
                    <div>
                      <label className="block text-slate-700 font-bold mb-1">
                        Vendor Pelaksana: {p1Enabled && <span className="text-rose-500">*</span>}
                      </label>
                      <div className="relative">
                        <Building2 className="w-4 h-4 text-slate-400 absolute left-3 top-3 pointer-events-none" />
                        <select
                          disabled={!p1Enabled}
                          value={p1Vendor}
                          onChange={(e) => {
                            const val = e.target.value;
                            setP1Vendor(val);
                            const matched = contracts.find((c) => c.vendorName.trim().toLowerCase() === val.trim().toLowerCase() && c.jenisPekerjaan === 'Paket 1' && c.status === 'AKTIF');
                            if (matched) {
                              setP1ContractId(matched.id);
                              if (matched.supervisorName) setP1Pengawas1(matched.supervisorName);
                            }
                          }}
                          className="w-full pl-9 pr-8 py-2.5 border border-slate-300 rounded-xl text-xs bg-white text-slate-800 font-semibold focus:outline-none focus:ring-2 focus:ring-amber-500/20 cursor-pointer appearance-none disabled:bg-slate-100"
                          required={p1Enabled}
                        >
                          <option value="" disabled>-- Pilih Vendor Pelaksana Paket 1 --</option>
                          {vendorP1Options.map((v) => (
                            <option key={v.id} value={v.name}>
                              {v.name}
                            </option>
                          ))}
                          {!vendorP1Options.some((v) => v.name === p1Vendor) && p1Vendor && (
                            <option value={p1Vendor}>{p1Vendor}</option>
                          )}
                        </select>
                        <ChevronDown className="w-4 h-4 text-slate-400 absolute right-3 top-3 pointer-events-none" />
                      </div>
                    </div>

                    {/* Pengawas 1 (UP3) - Terkunci Sesuai Master Kontrak */}
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="block text-slate-700 font-bold">
                          Pengawas 1 (UP3): {p1Enabled && <span className="text-rose-500">*</span>}
                        </label>
                        <span className="text-[10px] text-amber-700 font-semibold flex items-center gap-1 bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200">
                          <Lock className="w-3 h-3 text-amber-600" /> Sesuai Kontrak
                        </span>
                      </div>
                      <div className="flex min-h-[42px] items-center gap-2 rounded-xl border border-slate-300 bg-slate-100 px-3 py-2 text-xs font-bold text-slate-800" title="Pengawas 1 mutlak sesuai data Master Kontrak SPK">
                        <ShieldCheck className="h-4 w-4 shrink-0 text-amber-600" />
                        <span className="min-w-0 flex-1 break-words leading-snug">{p1Pengawas1 || 'Hasian Sitorus (TC Lola Konstruksi)'}</span>
                        <Lock className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                      </div>
                    </div>

                    {/* Pengawas 2 (ULP) */}
                    <div>
                      <label className="block text-slate-700 font-bold mb-1">
                        Pengawas 2 (TL Teknik ULP):
                      </label>
                      <div className="relative">
                        <HardHat className="w-4 h-4 text-amber-500 absolute left-3 top-3 pointer-events-none" />
                        <select
                          disabled={!p1Enabled}
                          value={p1Pengawas2}
                          onChange={(e) => setP1Pengawas2(e.target.value)}
                          className="w-full pl-9 pr-8 py-2.5 border border-slate-300 rounded-xl text-xs bg-white text-slate-800 font-medium focus:outline-none focus:ring-2 focus:ring-amber-500/20 cursor-pointer appearance-none disabled:bg-slate-100"
                        >
                          <option value="">— (Kosong / Tanpa Pengawas 2)</option>
                          {supervisors.map((s) => {
                            const val = `${s.name} (${s.role})`;
                            return (
                              <option key={s.id} value={val}>
                                {val} - {s.unit}
                              </option>
                            );
                          })}
                          {!supervisors.some((s) => `${s.name} (${s.role})` === p1Pengawas2) && p1Pengawas2 && (
                            <option value={p1Pengawas2}>{p1Pengawas2}</option>
                          )}
                        </select>
                        <ChevronDown className="w-4 h-4 text-slate-400 absolute right-3 top-3 pointer-events-none" />
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* ================= CARD 2: PAKET 2 (P2) ================= */}
              {candidateHasP2 && (
                <div className={`rounded-xl border transition-all p-4 space-y-3.5 flex flex-col justify-between ${
                  p2Enabled ? 'bg-slate-50/90 border-slate-200' : 'bg-slate-100/50 border-slate-200 opacity-60'
                }`}>
                  <div className="space-y-3.5">
                    {/* Header Card */}
                    <div className="flex items-center justify-between pb-2.5 border-b border-slate-200">
                      <label className="flex items-center gap-2 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={p2Enabled}
                          onChange={(e) => setP2Enabled(e.target.checked)}
                          className="w-4 h-4 rounded text-blue-600 focus:ring-blue-500 cursor-pointer"
                        />
                        <div className="flex items-center gap-1.5">
                          <div className="p-1 bg-blue-100 text-blue-800 rounded">
                            <Briefcase className="w-3.5 h-3.5" />
                          </div>
                          <div>
                            <h4 className="font-extrabold text-slate-900 text-xs">PAKET 2</h4>
                            <p className="text-[10px] text-slate-500">JTR & Sambungan Rumah (SR)</p>
                          </div>
                        </div>
                      </label>
                      <div className="flex items-center gap-1.5">
                        <span className="text-[9px] font-extrabold px-2 py-0.5 rounded bg-blue-50 text-blue-800 border border-blue-300 font-mono">
                          P2 • TR
                        </span>
                        <span className="text-[10px] font-mono font-bold text-blue-900 bg-blue-100/80 px-2 py-0.5 rounded border border-blue-300" title="Nomor Work Order Berurutan Otomatis">
                          {p2NoWo}
                        </span>
                      </div>
                    </div>

                    {/* Vendor Pelaksana */}
                    <div>
                      <label className="block text-slate-700 font-bold mb-1">
                        Vendor Pelaksana: {p2Enabled && <span className="text-rose-500">*</span>}
                      </label>
                      <div className="relative">
                        <Building2 className="w-4 h-4 text-slate-400 absolute left-3 top-3 pointer-events-none" />
                        <select
                          disabled={!p2Enabled}
                          value={p2Vendor}
                          onChange={(e) => {
                            const val = e.target.value;
                            setP2Vendor(val);
                            const matched = contracts.find((c) => c.vendorName.trim().toLowerCase() === val.trim().toLowerCase() && c.jenisPekerjaan === 'Paket 2' && c.status === 'AKTIF');
                            if (matched) {
                              setP2ContractId(matched.id);
                              if (matched.supervisorName) setP2Pengawas1(matched.supervisorName);
                            }
                          }}
                          className="w-full pl-9 pr-8 py-2.5 border border-slate-300 rounded-xl text-xs bg-white text-slate-800 font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500/20 cursor-pointer appearance-none disabled:bg-slate-100"
                          required={p2Enabled}
                        >
                          <option value="" disabled>-- Pilih Vendor Pelaksana Paket 2 --</option>
                          {vendorP2Options.map((v) => (
                            <option key={v.id} value={v.name}>
                              {v.name}
                            </option>
                          ))}
                          {!vendorP2Options.some((v) => v.name === p2Vendor) && p2Vendor && (
                            <option value={p2Vendor}>{p2Vendor}</option>
                          )}
                        </select>
                        <ChevronDown className="w-4 h-4 text-slate-400 absolute right-3 top-3 pointer-events-none" />
                      </div>
                    </div>

                    {/* Pengawas 1 (UP3) - Terkunci Sesuai Master Kontrak */}
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="block text-slate-700 font-bold">
                          Pengawas 1 (UP3): {p2Enabled && <span className="text-rose-500">*</span>}
                        </label>
                        <span className="text-[10px] text-blue-700 font-semibold flex items-center gap-1 bg-blue-50 px-1.5 py-0.5 rounded border border-blue-200">
                          <Lock className="w-3 h-3 text-blue-600" /> Sesuai Kontrak
                        </span>
                      </div>
                      <div className="flex min-h-[42px] items-center gap-2 rounded-xl border border-slate-300 bg-slate-100 px-3 py-2 text-xs font-bold text-slate-800" title="Pengawas 1 mutlak sesuai data Master Kontrak SPK">
                        <ShieldCheck className="h-4 w-4 shrink-0 text-blue-600" />
                        <span className="min-w-0 flex-1 break-words leading-snug">{p2Pengawas1 || 'Daud Febrizer (TL Teknik ULP Rangkasbitung)'}</span>
                        <Lock className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                      </div>
                    </div>

                    {/* Pengawas 2 (ULP) */}
                    <div>
                      <label className="block text-slate-700 font-bold mb-1">
                        Pengawas 2 (TL Teknik ULP):
                      </label>
                      <div className="relative">
                        <HardHat className="w-4 h-4 text-slate-400 absolute left-3 top-3 pointer-events-none" />
                        <select
                          disabled={!p2Enabled}
                          value={p2Pengawas2}
                          onChange={(e) => setP2Pengawas2(e.target.value)}
                          className="w-full pl-9 pr-8 py-2.5 border border-slate-300 rounded-xl text-xs bg-white text-slate-800 font-medium focus:outline-none focus:ring-2 focus:ring-blue-500/20 cursor-pointer appearance-none disabled:bg-slate-100"
                        >
                          <option value="">— (Kosong / Tanpa Pengawas 2)</option>
                          {supervisors.map((s) => {
                            const val = `${s.name} (${s.role})`;
                            return (
                              <option key={s.id} value={val}>
                                {val} - {s.unit}
                              </option>
                            );
                          })}
                          {!supervisors.some((s) => `${s.name} (${s.role})` === p2Pengawas2) && p2Pengawas2 && (
                            <option value={p2Pengawas2}>{p2Pengawas2}</option>
                          )}
                        </select>
                        <ChevronDown className="w-4 h-4 text-slate-400 absolute right-3 top-3 pointer-events-none" />
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* ================= CARD 3: WO TIANG (TB) ================= */}
              {candidateHasTiang && (
                <div className={`rounded-xl border transition-all p-4 space-y-3.5 flex flex-col justify-between ${
                  tbEnabled ? 'bg-emerald-50/30 border-emerald-300/80 shadow-2xs' : 'bg-slate-100/50 border-slate-200 opacity-60'
                }`}>
                  <div className="space-y-3.5">
                    {/* Header Card */}
                    <div className="flex items-center justify-between pb-2.5 border-b border-emerald-200">
                      <label className="flex items-center gap-2 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={tbEnabled}
                          onChange={(e) => setTbEnabled(e.target.checked)}
                          className="w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                        />
                        <div className="flex items-center gap-1.5">
                          <div className="p-1 bg-emerald-100 text-emerald-800 rounded">
                            <Layers className="w-3.5 h-3.5" />
                          </div>
                          <div>
                            <h4 className="font-extrabold text-slate-900 text-xs">WO TIANG</h4>
                            <p className="text-[10px] text-slate-500">Pengadaan & Penanaman Tiang Beton</p>
                          </div>
                        </div>
                      </label>
                      <div className="flex items-center gap-1.5">
                        <span className="text-[9px] font-extrabold px-2 py-0.5 rounded bg-emerald-100 text-emerald-900 border border-emerald-300 font-mono">
                          TB • Tiang
                        </span>
                        <span className="text-[10px] font-mono font-bold text-emerald-900 bg-emerald-100/80 px-2 py-0.5 rounded border border-emerald-300" title="Nomor Work Order Berurutan Otomatis">
                          {tbNoWo}
                        </span>
                      </div>
                    </div>

                    {/* Vendor Pelaksana */}
                    <div>
                      <label className="block text-slate-700 font-bold mb-1">
                        Vendor Pelaksana: {tbEnabled && <span className="text-rose-500">*</span>}
                      </label>
                      <div className="relative">
                        <Building2 className="w-4 h-4 text-emerald-600 absolute left-3 top-3 pointer-events-none" />
                        <select
                          disabled={!tbEnabled}
                          value={tbVendor}
                          onChange={(e) => handleTbVendorChange(e.target.value)}
                          className="w-full pl-9 pr-8 py-2.5 border border-slate-300 rounded-xl text-xs bg-white text-slate-800 font-semibold focus:outline-none focus:ring-2 focus:ring-emerald-500/20 cursor-pointer appearance-none disabled:bg-slate-100"
                          required={tbEnabled}
                        >
                          <option value="" disabled>-- Pilih Vendor Pelaksana Tiang --</option>
                          {vendorTbOptions.map((v) => (
                            <option key={v.id} value={v.name}>
                              {v.name}
                            </option>
                          ))}
                          {!vendorTbOptions.some((v) => v.name === tbVendor) && tbVendor && (
                            <option value={tbVendor}>{tbVendor}</option>
                          )}
                        </select>
                        <ChevronDown className="w-4 h-4 text-slate-400 absolute right-3 top-3 pointer-events-none" />
                      </div>
                    </div>

                    {/* Narahubung & No Telepon */}
                    <div className="grid grid-cols-1 gap-2 rounded-xl border border-emerald-100 bg-white/70 p-2.5 sm:grid-cols-2">
                      <div>
                        <label className="block text-slate-700 font-bold mb-1 text-[11px]">
                          Narahubung (PIC): {tbEnabled && <span className="text-rose-500">*</span>}
                        </label>
                        <div className="relative">
                          <UserCheck className="w-3.5 h-3.5 text-emerald-600 absolute left-2.5 top-2.5" />
                          <input
                            disabled={!tbEnabled}
                            type="text"
                            value={tbNarahubung}
                            onChange={(e) => setTbNarahubung(e.target.value)}
                            placeholder="Nama Koordinator"
                            className="w-full pl-8 pr-2 py-2 border border-slate-300 rounded-xl text-xs bg-white text-slate-900 font-medium placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 disabled:bg-slate-100"
                            required={tbEnabled}
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-slate-700 font-bold mb-1 text-[11px]">
                          No. Telepon: {tbEnabled && <span className="text-rose-500">*</span>}
                        </label>
                        <div className="relative">
                          <Phone className="w-3.5 h-3.5 text-emerald-600 absolute left-2.5 top-2.5" />
                          <input
                            disabled={!tbEnabled}
                            type="text"
                            value={tbPhone}
                            onChange={(e) => setTbPhone(e.target.value)}
                            placeholder="0812-xxxx-xxxx"
                            className="w-full pl-8 pr-2 py-2 border border-slate-300 rounded-xl text-xs bg-white text-slate-900 font-mono font-medium placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 disabled:bg-slate-100"
                            required={tbEnabled}
                          />
                        </div>
                      </div>
                    </div>

                    {/* Pengawas 1 (UP3) - Terkunci Sesuai Master Kontrak */}
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="block text-slate-700 font-bold">
                          Pengawas 1 (UP3): {tbEnabled && <span className="text-rose-500">*</span>}
                        </label>
                        <span className="text-[10px] text-emerald-700 font-semibold flex items-center gap-1 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200">
                          <Lock className="w-3 h-3 text-emerald-600" /> Sesuai Kontrak
                        </span>
                      </div>
                      <div className="flex min-h-[42px] items-center gap-2 rounded-xl border border-slate-300 bg-slate-100 px-3 py-2 text-xs font-bold text-slate-800" title="Pengawas 1 mutlak sesuai data Master Kontrak SPK">
                        <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600" />
                        <span className="min-w-0 flex-1 break-words leading-snug">{tbPengawas1 || 'Winnetou Chandra Sadli (Officer Kinerja Konstruksi)'}</span>
                        <Lock className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                      </div>
                    </div>

                    {/* Pengawas 2 (ULP) */}
                    <div>
                      <label className="block text-slate-700 font-bold mb-1">
                        Pengawas 2 (TL Teknik ULP):
                      </label>
                      <div className="relative">
                        <HardHat className="w-4 h-4 text-slate-400 absolute left-3 top-3 pointer-events-none" />
                        <select
                          disabled={!tbEnabled}
                          value={tbPengawas2}
                          onChange={(e) => setTbPengawas2(e.target.value)}
                          className="w-full pl-9 pr-8 py-2.5 border border-slate-300 rounded-xl text-xs bg-white text-slate-800 font-medium focus:outline-none focus:ring-2 focus:ring-emerald-500/20 cursor-pointer appearance-none disabled:bg-slate-100"
                        >
                          <option value="">— (Kosong / Tanpa Pengawas 2)</option>
                          {supervisors.map((s) => {
                            const val = `${s.name} (${s.role})`;
                            return (
                              <option key={s.id} value={val}>
                                {val} - {s.unit}
                              </option>
                            );
                          })}
                          {!supervisors.some((s) => `${s.name} (${s.role})` === tbPengawas2) && tbPengawas2 && (
                            <option value={tbPengawas2}>{tbPengawas2}</option>
                          )}
                        </select>
                        <ChevronDown className="w-4 h-4 text-slate-400 absolute right-3 top-3 pointer-events-none" />
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* CARD PENANGGUNG JAWAB PEMBUAT WO (ADMIN WO / TC LOLA KONSTRUKSI) */}
              <div className="bg-slate-50/90 border border-slate-200/90 rounded-2xl p-4.5 space-y-3.5">
                <div className="flex items-center justify-between pb-2.5 border-b border-slate-200">
                  <div className="flex items-center gap-2">
                    <div className="p-1.5 bg-blue-100 text-blue-700 rounded-lg">
                      <PenTool className="w-4 h-4" />
                    </div>
                    <div>
                      <h4 className="font-extrabold text-slate-900 text-xs uppercase tracking-wider">
                        Penanggung Jawab Pembuat Work Order (Admin WO)
                      </h4>
                      <p className="text-[11px] text-slate-500">
                        Identitas pejabat/staf pembuat konsep dan tanda tangan digital sebelum diajukan ke Asman
                      </p>
                    </div>
                  </div>
                  <span className="text-[10px] font-bold text-blue-700 bg-blue-50 border border-blue-200 px-2.5 py-0.5 rounded-full">
                    Konseptor WO
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Kolom Kiri: Nama & Jabatan */}
                  <div className="space-y-3">
                    <div>
                      <label className="block text-slate-700 font-bold mb-1">
                        Nama Pembuat / Penanggung Jawab: <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="text"
                        required
                        value={creatorName}
                        onChange={(e) => setCreatorName(e.target.value)}
                        placeholder="Contoh: HASIAN EFRAVODITUS SITORUS"
                        className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs bg-white text-slate-900 font-bold uppercase focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                      />
                    </div>

                    <div>
                      <label className="block text-slate-700 font-bold mb-1">
                        Jabatan / Posisi: <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="text"
                        required
                        value={creatorRole}
                        onChange={(e) => setCreatorRole(e.target.value)}
                        placeholder="Contoh: TC LOLA KONS"
                        className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs bg-white text-slate-900 font-semibold uppercase focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                      />
                    </div>
                  </div>

                  {/* Kolom Kanan: Tanda Tangan Digital */}
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-slate-700 font-bold">
                        Tanda Tangan Digital Pembuat WO:
                      </label>
                      <button
                        type="button"
                        onClick={() => setIsCreatorSignPadOpen(true)}
                        className="text-xs text-blue-600 hover:text-blue-800 font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <PenTool className="w-3 h-3" />
                        <span>{creatorSig ? 'Ubah Tanda Tangan' : 'Goreskan Tanda Tangan'}</span>
                      </button>
                    </div>

                    <div
                      onClick={() => setIsCreatorSignPadOpen(true)}
                      className="border-2 border-dashed border-slate-300 hover:border-blue-500 rounded-xl p-3 bg-white hover:bg-blue-50/30 transition cursor-pointer flex flex-col items-center justify-center min-h-[92px]"
                      title="Klik untuk menggambar tanda tangan digital"
                    >
                      {creatorSig ? (
                        <div className="flex flex-col items-center gap-1">
                          <img src={creatorSig} alt="Paraf Pembuat" className="h-12 w-auto object-contain" />
                          <span className="text-[10px] text-blue-700 font-semibold bg-blue-50 px-2 py-0.5 rounded-full">
                            ✓ Tanda Tangan Tersemat
                          </span>
                        </div>
                      ) : (
                        <div className="text-center text-slate-400">
                          <PenTool className="w-5 h-5 mx-auto mb-1 opacity-50" />
                          <span className="text-xs font-semibold text-slate-600">Goreskan Tanda Tangan Digital</span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setIsApplyModalOpen(false)}
                  className="px-4 py-2 border border-slate-300 rounded-xl text-slate-700 font-semibold hover:bg-slate-50 transition cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className={`px-5 py-2 font-bold rounded-xl shadow-xs transition flex items-center justify-center gap-2 cursor-pointer text-white ${
                    currentDaftung?.status === 'Perlu Revisi'
                      ? 'bg-rose-600 hover:bg-rose-500 shadow-rose-600/20'
                      : 'bg-emerald-600 hover:bg-emerald-500 shadow-emerald-600/20'
                  }`}
                >
                  <span>
                    {currentDaftung?.status === 'Perlu Revisi' ? 'Ajukan Ulang WO' : 'Apply WO'}
                  </span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </form>
          );
        })()}
      </div>
    </div>
  )}

      {/* MODAL: DOKUMEN RESMI WORK ORDER & RAB */}
      {selectedDocWo && (
        <RabDocumentModal
          isOpen={Boolean(selectedDocWo)}
          onClose={() => setSelectedDocWo(null)}
          woData={selectedDocWo}
          initialPaket={selectedDocWo.category === 'WO Paket 1' ? 'paket1' : 'paket2'}
          mode="wo"
          allowVolumeEdit
          onSavePreviewVolumes={(_woId, vols) => {
            if (selectedDocWo) {
              const updatedMats = selectedDocWo.materials?.map((m, idx) => ({
                ...m,
                qtyAllocated: vols.materials[idx] !== undefined ? vols.materials[idx] : m.qtyAllocated,
                qtyReksis: vols.materials[idx] !== undefined ? vols.materials[idx] : m.qtyReksis,
              })) || [];
              const updatedJasa = selectedDocWo.jasaItems?.map((j, idx) => ({
                ...j,
                qtyTarget: vols.jasaItems[idx] !== undefined ? vols.jasaItems[idx] : j.qtyTarget,
              })) || [];
              setPreviewCustomVolumes({
                materials: updatedMats,
                jasaItems: updatedJasa,
              });
              showToast('✓ Volume rencana preview berhasil disimpan!');
            }
          }}
        />
      )}

      {/* MODAL 7: TANDA TANGAN DIGITAL PEMBUAT WO (ADMIN WO / TC LOLA KONS) */}
      <SignaturePadModal
        isOpen={isCreatorSignPadOpen}
        onClose={() => setIsCreatorSignPadOpen(false)}
        title="Tanda Tangan Digital Pembuat Work Order"
        signerType="creator"
        initialName={creatorName}
        initialRole={creatorRole}
        initialSignature={creatorSig}
        blankInitially
        onSave={(dataUrl, newName, newRole) => {
          setCreatorName(newName);
          setCreatorRole(newRole);
          setCreatorSig(dataUrl);
          setIsCreatorSignPadOpen(false);
        }}
      />

      {/* MODAL: ALIHKAN PENGAWAS LAPANGAN (Super Admin & Admin WO) */}
      {reassignModalWo && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-2xl w-full max-w-xl max-h-[92vh] flex flex-col shadow-2xl border border-slate-200 overflow-hidden">
            {/* Header */}
            <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="p-2 bg-blue-100 text-blue-700 rounded-xl">
                  <UserCheck className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-800 text-sm">Alihkan Penugasan Pengawas Lapangan</h3>
                  <p className="text-[11px] text-slate-500 font-mono">WO: {reassignModalWo.id} • {reassignModalWo.category}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setReassignModalWo(null)}
                className="p-1.5 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-lg transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Body */}
            <div className="p-5 overflow-y-auto space-y-4 text-xs">
              {/* Info WO */}
              <div className="p-3 bg-blue-50/60 rounded-xl border border-blue-100 grid grid-cols-2 gap-2 text-slate-700">
                <div>
                  <span className="text-[10px] text-slate-400 uppercase font-bold block">Pelanggan</span>
                  <span className="font-bold text-slate-800">{reassignModalWo.customerName}</span>
                </div>
                <div>
                  <span className="text-[10px] text-slate-400 uppercase font-bold block">Vendor Pelaksana</span>
                  <span className="font-medium text-slate-800 truncate block">{reassignModalWo.vendor}</span>
                </div>
                <div>
                  <span className="text-[10px] text-slate-400 uppercase font-bold block">Pengawas 1 Saat Ini</span>
                  <span className="font-semibold text-blue-800">{reassignModalWo.supervisor1 || reassignModalWo.supervisor}</span>
                </div>
                <div>
                  <span className="text-[10px] text-slate-400 uppercase font-bold block">Pengawas 2 Saat Ini</span>
                  <span className="font-semibold text-slate-700">{reassignModalWo.supervisor2 || '—'}</span>
                </div>
              </div>

              {/* Form Pengalihan (hanya untuk Super Admin & Admin WO) */}
              {(currentRole === 'Super Admin' || currentRole === 'Admin WO') ? (
                <div className="space-y-3.5 pt-1">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1.5">
                      Pilih Posisi Pengawas yang Dialihkan:
                    </label>
                    <div className="grid grid-cols-2 gap-3">
                      <button
                        type="button"
                        onClick={() => setReassignType('Pengawas 1')}
                        className={`p-2.5 rounded-xl border text-left font-bold transition cursor-pointer ${
                          reassignType === 'Pengawas 1'
                            ? 'bg-blue-50 border-blue-500 text-blue-900 shadow-xs'
                            : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <div className="text-[10px] font-normal text-slate-500">Posisi Utama</div>
                        <div>Pengawas 1 (P1)</div>
                      </button>
                      <button
                        type="button"
                        onClick={() => setReassignType('Pengawas 2')}
                        className={`p-2.5 rounded-xl border text-left font-bold transition cursor-pointer ${
                          reassignType === 'Pengawas 2'
                            ? 'bg-blue-50 border-blue-500 text-blue-900 shadow-xs'
                            : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <div className="text-[10px] font-normal text-slate-500">Posisi Pendamping</div>
                        <div>Pengawas 2 (P2)</div>
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1.5">
                      Pilih Pengawas Pengganti Baru:
                    </label>
                    <select
                      value={reassignNewSupervisor}
                      onChange={(e) => setReassignNewSupervisor(e.target.value)}
                      className="w-full px-3 py-2 border border-slate-200 rounded-xl bg-white text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    >
                      <option value="">-- Pilih Pengawas Baru --</option>
                      {supervisors.map((s) => {
                        const full = `${s.name} (${s.role})`;
                        return (
                          <option key={s.id} value={full}>
                            {s.name} — {s.role} ({s.unit})
                          </option>
                        );
                      })}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1.5">
                      Alasan Pengalihan (Wajib dicatat pada Audit Log):
                    </label>
                    <textarea
                      rows={2}
                      value={reassignReason}
                      onChange={(e) => setReassignReason(e.target.value)}
                      placeholder="Contoh: Pengawas sebelumnya sakit / cuti dinas / mutasi penugasan ke ULP lain..."
                      className="w-full px-3 py-2 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                </div>
              ) : (
                <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-amber-800 text-xs">
                  ℹ️ Anda tidak memiliki izin untuk mengalihkan pengawas. Pengalihan hanya dapat dilakukan oleh <b>Admin WO</b> atau <b>Super Admin</b>.
                </div>
              )}

              {/* Riwayat Pengalihan Sebelumnya */}
              {reassignModalWo.supervisorHistory && reassignModalWo.supervisorHistory.length > 0 && (
                <div className="pt-2 border-t border-slate-100">
                  <h4 className="font-bold text-slate-700 text-[11px] uppercase tracking-wider mb-2 flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-slate-400" />
                    <span>Riwayat Pengalihan Pengawas ({reassignModalWo.supervisorHistory.length})</span>
                  </h4>
                  <div className="space-y-2 max-h-40 overflow-y-auto pr-1">
                    {reassignModalWo.supervisorHistory.map((h, idx) => (
                      <div key={idx} className="p-2.5 bg-slate-50 rounded-xl border border-slate-200 text-[11px]">
                        <div className="flex items-center justify-between font-semibold text-slate-800">
                          <span className="font-bold text-blue-700">{h.type}</span>
                          <span className="text-[10px] text-slate-400 font-mono">
                            {new Date(h.changedAt).toLocaleString('id-ID')}
                          </span>
                        </div>
                        <div className="mt-1 text-slate-600">
                          <span className="line-through text-slate-400">{h.previousSupervisor}</span>
                          <span className="mx-1 text-slate-400">→</span>
                          <span className="font-bold text-emerald-700">{h.newSupervisor}</span>
                        </div>
                        <div className="mt-1 text-[10.5px] text-slate-500 italic">
                          &ldquo;{h.reason}&rdquo; • <span className="font-medium text-slate-600">Oleh: {h.changedBy}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between">
              <button
                type="button"
                onClick={() => setReassignModalWo(null)}
                className="px-4 py-2 border border-slate-200 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 transition cursor-pointer"
              >
                Tutup
              </button>
              {(currentRole === 'Super Admin' || currentRole === 'Admin WO') && (
                <button
                  type="button"
                  onClick={() => {
                    if (!reassignNewSupervisor.trim()) {
                      showToast('⚠️ Silakan pilih pengawas baru!');
                      return;
                    }
                    if (!reassignReason.trim()) {
                      showToast('⚠️ Silakan isi alasan pengalihan pengawas!');
                      return;
                    }
                    reassignSupervisor(
                      reassignModalWo.id,
                      reassignType === 'Pengawas 1' ? '1' : '2',
                      reassignNewSupervisor,
                      reassignReason,
                      currentUser.name
                    );
                    setReassignModalWo(null);
                  }}
                  className="px-5 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-bold transition shadow-xs flex items-center gap-1.5 cursor-pointer"
                >
                  <Check className="w-4 h-4" />
                  <span>Simpan Pengalihan</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
