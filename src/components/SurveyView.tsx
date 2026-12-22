'use client';

import React, { useState, useMemo, useEffect, useRef, useSyncExternalStore } from 'react';
import { usePromotorStore } from '@/store/usePromotorStore';
import { PoleData, SurveyRecord } from '@/types';
import { GeotagMap } from '@/components/GeotagMap';
import { Pagination } from '@/components/Pagination';
import { RabDocumentModal } from '@/components/RabDocumentModal';
import { uploadImageToServer } from '@/lib/uploadClient';
import { syncNowAndReload } from '@/lib/clientSync';
import { idbResolveMediaUrlsToDataUrls } from '@/lib/offlineDb';
import { lookupPowerLimiterSpec } from '@/lib/powerLimiterStandard';
import { PowerTierSelect } from '@/components/PowerTierSelect';
import {
  countAutoMatrixPoles,
  countSurveyNewPoles,
  getSurveyPackages,
  listSurveyDocs,
  parseDayaVA,
  formatDaya,
  formatDayaInput,
  resolvePerluasan,
  SurveyDocType,
} from '@/data/surveyRabCalculator';

// Konstruksi non-jaringan (sesuai Excel ISIAN PEKERJAAN): tidak memiliki bentangan konduktor gawang
// dan tidak diinputkan tiang jalur (tiang Gardu/Kontramask dihitung otomatis dari matriks konstruksi).
const NON_LINE_TM_CONSTRUCTIONS = new Set([
  'GARDUCANTOLDISTRIBUSI',
  'GARDUCANTOLKHUSUS',
  'GARDUPORTALDISTRIBUSI',
  'GARDUPORTALKHUSUS',
  'GARDUPORTALRMU',
  'GARDUBETON',
  'STAYSET',
  'KONTRAMASK',
  'COAFTAK',
]);
const NON_LINE_TR_CONSTRUCTIONS = new Set(['PEMBUMIANTR', 'STAYSETTR']);
const normalizeConstKey = (v?: string) => (v || '').trim().toUpperCase().replace(/\s+/g, '');
import {
  Plus,
  MapPin,
  Camera,
  Trash2,
  ArrowRight,
  ArrowLeft,
  Check,
  Search,
  Eye,
  X,
  Zap,
  CheckCircle2,
  RefreshCw,
  FileText,
  Wrench,
  Wifi,
  WifiOff,
  CloudOff,
  Download,
  Upload,
  Radio,
  AlertTriangle,
  Layers,
  Lock,
  RotateCcw
} from 'lucide-react';
import { isSurveyEditable } from '@/lib/permissions';

/** Label & warna dokumen output RAB per paket survey. */
const SURVEY_DOC_BADGES: Record<SurveyDocType, { long: string; className: string }> = {
  paket1: { long: 'Paket 1 (JTM)', className: 'bg-purple-50 text-purple-700 border-purple-200 hover:bg-purple-100' },
  paket2: { long: 'Paket 2 (JTR)', className: 'bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100' },
  tiang: { long: 'WO Tiang', className: 'bg-sky-50 text-sky-700 border-sky-200 hover:bg-sky-100' },
};

// Status koneksi browser dibaca lewat useSyncExternalStore (tanpa setState di effect).
const subscribeOnlineStatus = (onChange: () => void) => {
  window.addEventListener('online', onChange);
  window.addEventListener('offline', onChange);
  return () => {
    window.removeEventListener('online', onChange);
    window.removeEventListener('offline', onChange);
  };
};
const getOnlineSnapshot = () => navigator.onLine;
const getOnlineServerSnapshot = () => true;

const getGpsErrorMessage = (error: GeolocationPositionError): string => {
  if (error.code === error.PERMISSION_DENIED) {
    return 'Izin lokasi ditolak. Izinkan akses lokasi untuk browser ini di pengaturan ponsel.';
  }
  if (error.code === error.POSITION_UNAVAILABLE) {
    return 'Lokasi belum tersedia. Aktifkan layanan lokasi/GPS dan coba di area terbuka.';
  }
  if (error.code === error.TIMEOUT) {
    return 'Pencarian GPS terlalu lama. Coba lagi setelah GPS ponsel aktif.';
  }
  return 'GPS gagal membaca lokasi. Periksa izin lokasi dan pengaturan GPS ponsel.';
};

export const SurveyView: React.FC = () => {
  const { 
    surveys, 
    workOrders,
    addSurvey, 
    updateSurvey,
    updateSurveyStatus, 
    deleteSurvey, 
    syncOfflineSurvey,
    syncAllOfflineSurveys,
    showToast, 
    setCurrentPage,
    setActiveDaftungTab,
    constructionRules,
    penyulangs,
    ulps,
    currentRole
  } = usePromotorStore();

  const activePenyulangs = useMemo(
    () => (penyulangs || []).filter((p) => p.status === 'AKTIF'),
    [penyulangs]
  );
  const activeUlps = useMemo(
    () => (ulps || []).filter((u) => u.status === 'AKTIF'),
    [ulps]
  );

  // Connectivity & Offline (Blankspot) state
  const isOnline = useSyncExternalStore(subscribeOnlineStatus, getOnlineSnapshot, getOnlineServerSnapshot);
  const [isManualOfflineSim, setIsManualOfflineSim] = useState<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const handleOnline = () => {
      showToast('📶 Jaringan terhubung kembali. Menyelaraskan draf survey...');
      // Auto-sync if not in manual simulation mode
      if (!isManualOfflineSim) {
        syncAllOfflineSurveys();
      }
    };

    const handleOffline = () => {
      showToast('⚠️ Koneksi terputus. Beralih ke Mode Blankspot (Offline-First).');
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [isManualOfflineSim, syncAllOfflineSurveys, showToast]);

  const effectiveIsOffline = !isOnline || isManualOfflineSim;
  const offlineSurveysCount = useMemo(() => surveys.filter((s) => s.isOfflineDraft).length, [surveys]);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isDetailMode, setIsDetailMode] = useState(false);
  const [showExitConfirmModal, setShowExitConfirmModal] = useState(false);
  const [detailSurveyId, setDetailSurveyId] = useState<string | null>(null);
  const [step, setStep] = useState<1 | 2 | 3 | 4 | 5>(1);
  const [selectedRabDoc, setSelectedRabDoc] = useState<{ survey: SurveyRecord; paket: SurveyDocType } | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [surveyPage, setSurveyPage] = useState(1);
  const [surveyPageSize, setSurveyPageSize] = useState(10);

  // Selected Photo Preview Modal
  const [previewPhoto, setPreviewPhoto] = useState<{ url: string; title: string; caption: string } | null>(null);

  // Form Step 1: Data Pelanggan Terperinci (Sesuai Format PLN)
  const [namaDasar, setNamaDasar] = useState('');
  const [jumlahUnit, setJumlahUnit] = useState('');
  const [dayaPerUnit, setDayaPerUnit] = useState('1.300');

  // Daya & Tarif (Lama vs Baru)
  const [dayaLama, setDayaLama] = useState('');
  const [tarifLama, setTarifLama] = useState('');
  const [dayaBaru, setDayaBaru] = useState('');
  const [tarifBaru, setTarifBaru] = useState('');
  // Ada daya lama berarti permohonan perubahan daya
  const jobType = dayaLama ? 'Perubahan Daya' : 'Pasang Baru';

  // Alamat Terstruktur
  const [kampung, setKampung] = useState('');
  const [desa, setDesa] = useState('');
  const [kecamatan, setKecamatan] = useState('');
  const [kabupaten, setKabupaten] = useState('Kabupaten Lebak');

  const [name, setName] = useState('');
  const [idpel, setIdpel] = useState('');
  const [location, setLocation] = useState('');
  const [address, setAddress] = useState('');
  const [officer, setOfficer] = useState('');

  // Koordinat Lokasi Pelanggan (Lat / Long)
  const [latitude, setLatitude] = useState<string>('');
  const [longitude, setLongitude] = useState<string>('');
  const [isGettingLocation, setIsGettingLocation] = useState(false);

  // Ambil GPS perangkat untuk lokasi pelanggan
  const handleGetCurrentLocation = () => {
    if (!window.isSecureContext) {
      showToast('⚠️ GPS hanya berfungsi melalui HTTPS. Buka alamat web HTTPS, bukan HTTP/IP lokal.');
      return;
    }
    if (!navigator.geolocation) {
      showToast('⚠️ Perangkat tidak mendukung GPS Geolocation.');
      return;
    }
    setIsGettingLocation(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = pos.coords.latitude.toFixed(6);
        const lng = pos.coords.longitude.toFixed(6);
        setLatitude(lat);
        setLongitude(lng);
        setIsGettingLocation(false);
        showToast(`✓ Koordinat GPS terkunci: ${lat}, ${lng}`);
      },
      (error) => {
        setIsGettingLocation(false);
        showToast(`⚠️ ${getGpsErrorMessage(error)}`);
      },
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 }
    );
  };

  // Computed Full Customer Name & Full Location
  const computedCustomerName = (jumlahUnit && dayaPerUnit)
    ? `${namaDasar.trim()} ${jumlahUnit} x ${dayaPerUnit} VA`
    : namaDasar.trim() || name;

  const computedLocation = [kampung.trim(), desa.trim(), kecamatan.trim(), kabupaten.trim()]
    .filter(Boolean)
    .join(', ') || location;


  // Form Step 2: Data Teknis (Sesuai Isian Excel Baris 21 - 38)
  const [daya, setDaya] = useState('');
  const [tarif, setTarif] = useState('');
  const [garduInduk, setGarduInduk] = useState(''); // Baris 21
  const [penyulang, setPenyulang] = useState(''); // Baris 22
  const [gardu, setGardu] = useState(''); // Baris 23
  const [ulp, setUlp] = useState(''); // Baris 24

  const [perluasanJTM, setPerluasanJTM] = useState(''); // Baris 26
  const [tipeGardu, setTipeGardu] = useState(''); // Baris 27
  const [kapasitasTrafo, setKapasitasTrafo] = useState(''); // Baris 28
  const [jumlahKabelNaik, setJumlahKabelNaik] = useState(''); // Baris 29
  const [perluasanJTR, setPerluasanJTR] = useState(''); // Baris 30

  // Mutasi Trafo Distribusi (Baris 32)
  const [trafoLama, setTrafoLama] = useState(''); // Baris 33
  const [trafoBaru, setTrafoBaru] = useState(''); // Baris 34

  // Gardu Beton Distribusi (Baris 36)
  const [jenisPekerjaanGardu, setJenisPekerjaanGardu] = useState(''); // Baris 37
  const [jumlahKubikelLBS, setJumlahKubikelLBS] = useState(''); // Baris 38

  // Form Step 3 & 4: Sub-Tab Tipe Jaringan JTM & JTR
  // Saat ini yang aktif digunakan hanya SUTM (JTM) dan SKUTR (JTR).
  const [jtmTypeTab, setJtmTypeTab] = useState<'SUTM' | 'SKTM' | 'SKUTM'>('SUTM');
  const [jtrTypeTab, setJtrTypeTab] = useState<'SUTR' | 'SKUTR' | 'SKTR'>('SKUTR');

  // Form Step 3: Data Survey Lapangan (Pilihan Sub-Tab: JTM, JTR, dan Upload Foto Lokasi)
  const [locationPhotos, setLocationPhotos] = useState<Array<{ id: string; url: string; caption: string; date: string }>>([]);

  const handleLocationPhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    const pickedFiles = Array.from(files);
    e.target.value = '';

    for (let i = 0; i < pickedFiles.length; i++) {
      const file = pickedFiles[i];
      try {
        const { url, usedOfflineFallback } = await uploadImageToServer(file, 'survey');
        setLocationPhotos((prev) => [
          ...prev,
          {
            id: `FOTO-${Date.now()}-${i}`,
            url,
            caption: file.name.replace(/\.[^/.]+$/, ''),
            date: new Date().toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' }),
          },
        ]);
        showToast(
          usedOfflineFallback
            ? `✓ Foto "${file.name}" dikompres & disimpan lokal (mode offline)`
            : `✓ Foto lokasi "${file.name}" berhasil diunggah`
        );
      } catch (err) {
        showToast(`⚠️ Gagal mengunggah "${file.name}": ${err instanceof Error ? err.message : 'Format tidak didukung'}`);
      }
    }
  };

  const removeLocationPhoto = (id: string) => {
    setLocationPhotos((prev) => prev.filter((p) => p.id !== id));
    showToast('Foto lokasi dihapus');
  };

  // Form Step 4 & 5: Data Tiang JTM dan JTR dipisahkan (Awalnya kosong 0 baris, klik tambah jika dibutuhkan)
  const [tmPoles, setTmPoles] = useState<PoleData[]>([]);
  const [trPoles, setTrPoles] = useState<PoleData[]>([]);

  // Gabungan semua tiang untuk Peta & Review (di-memo agar peta tidak menggambar ulang tiap render)
  const allPoles = useMemo(() => [...tmPoles, ...trPoles], [tmPoles, trPoles]);
  // Perluasan yang dipakai untuk review, output paket & penyimpanan (mengikuti isian eksplisit Step 2).
  const effectivePerluasan = resolvePerluasan(perluasanJTM, perluasanJTR, allPoles);

  // Fungsi khusus tambah baris JTR (tidak memaksa Perluasan JTR agar sesuai ISIAN PEKERJAAN!B24)
  const addTrPoleRow = () => {
    const nextIdx = trPoles.length + 1;
    setTrPoles([
      ...trPoles,
      {
        id: `TR ${nextIdx}`,
        name: `Tiang TR #${nextIdx}`,
        std: '',
        networkType: 'JTR',
        poleStatus: 'RENCANA',
        poleType: '',
        trConstruction: '',
        lvTwisted: '',
        conductorLength: undefined,
        qty: 1,
        coordStr: '',
        lat: null,
        lng: null,
        note: '',
        photo: '',
      },
    ]);
  };

  // Fungsi khusus tambah baris JTM (tidak memaksa Perluasan JTM agar sesuai ISIAN PEKERJAAN!B20)
  const addTmPoleRow = () => {
    const nextIdx = tmPoles.length + 1;
    setTmPoles([
      ...tmPoles,
      {
        id: `TM ${nextIdx}`,
        name: `Tiang TM #${nextIdx}`,
        std: '',
        networkType: 'JTM',
        poleStatus: 'RENCANA',
        poleType: '',
        tmConstruction: '',
        a3cs: '',
        conductorLength: undefined,
        qty: 1,
        coordStr: '',
        lat: null,
        lng: null,
        note: '',
        photo: '',
      },
    ]);
  };

  const removePoleRow = (index: number, type: 'JTM' | 'JTR') => {
    if (type === 'JTM') {
      const oldIds = tmPoles.map((p, i) => p.id || `TM ${i + 1}`);
      const idRemap = new Map<string, string>();
      const remaining = tmPoles.filter((_, i) => i !== index);
      const updated = remaining.map((p, idx) => {
        const oldIdx = idx < index ? idx : idx + 1;
        const oldId = oldIds[oldIdx];
        const nextId = `TM ${idx + 1}`;
        idRemap.set(oldId, nextId);
        return {
          ...p,
          id: nextId,
          name: `Tiang TM #${idx + 1}`,
        };
      });
      const removedOldId = oldIds[index];
      setTmPoles(updated);
      setTrPoles((prev) =>
        prev.map((tr) => {
          const pType = tr.poleType || '';
          if (!pType.startsWith('Terusan ')) return tr;
          const refTm = pType.replace('Terusan ', '').trim();
          if (refTm === removedOldId) {
            return { ...tr, poleType: '', std: '', id: tr.id.replace(`(${removedOldId})`, 'Terhapus') };
          }
          const remapped = idRemap.get(refTm);
          if (remapped && remapped !== refTm) {
            return {
              ...tr,
              id: tr.id === `TR (${refTm})` ? `TR (${remapped})` : tr.id,
              name: tr.name === `Tiang TR Terusan ${refTm}` ? `Tiang TR Terusan ${remapped}` : tr.name,
              poleType: `Terusan ${remapped}`,
            };
          }
          return tr;
        })
      );
      showToast('Baris tiang JTM dihapus');
    } else {
      let trSeq = 0;
      const updated = trPoles
        .filter((_, i) => i !== index)
        .map((p) => {
          if (p.id && p.id.startsWith('TR (TM')) {
            return p;
          }
          trSeq += 1;
          return {
            ...p,
            id: `TR ${trSeq}`,
            name: `Tiang TR #${trSeq}`,
          };
        });
      setTrPoles(updated);
      showToast('Baris tiang JTR dihapus');
    }
  };

  const handleGpsCurrentLocation = (index: number, type: 'JTM' | 'JTR') => {
    if (!window.isSecureContext) {
      showToast('⚠️ GPS hanya berfungsi melalui HTTPS. Buka alamat web HTTPS, bukan HTTP/IP lokal.');
      return;
    }
    if (!navigator.geolocation) {
      showToast('⚠️ Perangkat atau browser ini tidak mendukung GPS Geolocation.');
      return;
    }

    navigator.geolocation.getCurrentPosition(
        (pos) => {
          const lat = parseFloat(pos.coords.latitude.toFixed(6));
          const lng = parseFloat(pos.coords.longitude.toFixed(6));
          if (type === 'JTM') {
            const updated = [...tmPoles];
            updated[index].lat = lat;
            updated[index].lng = lng;
            updated[index].coordStr = `${lat}, ${lng}`;
            setTmPoles(updated);
          } else {
            const updated = [...trPoles];
            updated[index].lat = lat;
            updated[index].lng = lng;
            updated[index].coordStr = `${lat}, ${lng}`;
            setTrPoles(updated);
          }
          showToast(`📍 GPS terisi: ${lat}, ${lng}`);
        },
        (error) => {
          showToast(`⚠️ ${getGpsErrorMessage(error)}`);
        },
        { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 }
      );
  };

  // Tiang digeser manual di peta: perbarui koordinat GPS-nya (mode detail langsung tersimpan ke survey).
  const handlePoleMove = (poleId: string, rawLat: number, rawLng: number) => {
    const lat = parseFloat(rawLat.toFixed(6));
    const lng = parseFloat(rawLng.toFixed(6));
    const move = (list: PoleData[]) =>
      list.map((p) => (p.id === poleId ? { ...p, lat, lng, coordStr: `${lat}, ${lng}` } : p));
    const nextTm = move(tmPoles);
    const nextTr = move(trPoles);
    setTmPoles(nextTm);
    setTrPoles(nextTr);
    if (isDetailMode && detailSurveyId) {
      updateSurvey(detailSurveyId, { poles: [...nextTm, ...nextTr] });
    }
    showToast(`📍 ${poleId} dipindahkan ke ${lat}, ${lng}`);
  };

  // Mencegah kehilangan data saat user mengklik icon exit (X) sebelum survey disimpan
  const handleRequestClose = () => {
    // Mode detail hanya melihat data yang sudah tersimpan permanen
    if (isDetailMode) {
      setIsModalOpen(false);
      return;
    }

    // Cek apakah ada data yang sudah diisi di wizard survey
    const hasFilledData = Boolean(
      (name && name.trim()) ||
      (namaDasar && namaDasar.trim()) ||
      (address && address.trim()) ||
      (location && location.trim()) ||
      tmPoles.length > 0 ||
      trPoles.length > 0 ||
      locationPhotos.length > 0 ||
      step > 1
    );

    if (hasFilledData) {
      setShowExitConfirmModal(true);
    } else {
      setIsModalOpen(false);
    }
  };

  const resetSurveyForm = () => {
    setIsDetailMode(false);
    setDetailSurveyId(null);
    setStep(1);
    setNamaDasar('');
    setJumlahUnit('');
    setDayaPerUnit('1.300');
    setDayaLama('');
    setTarifLama('');
    setDayaBaru('');
    setTarifBaru('');
    setKampung('');
    setDesa('');
    setKecamatan('');
    setKabupaten('Kabupaten Lebak');
    setName('');
    setIdpel('');
    setLocation('');
    setAddress('');
    setLatitude('');
    setLongitude('');
    setOfficer('Petugas Lapangan');
    setDaya('');
    setTarif('');
    setGarduInduk('');
    setPenyulang('');
    setGardu('');
    setUlp('');
    setPerluasanJTM('');
    setTipeGardu('');
    setKapasitasTrafo('');
    setJumlahKabelNaik('');
    setPerluasanJTR('');
    setTrafoLama('');
    setTrafoBaru('');
    setJenisPekerjaanGardu('');
    setJumlahKubikelLBS('');
    setLocationPhotos([]);
    setTmPoles([]);
    setTrPoles([]);
  };

  // User mengonfirmasi keluar dari form dan membatalkan draf
  const handleConfirmExit = () => {
    setShowExitConfirmModal(false);
    setIsModalOpen(false);
    resetSurveyForm();
    showToast('Form survey ditutup & draf baru dibatalkan');
  };

  // Bangun objek SurveyRecord pratinjau dari isian draf wizard aktif (untuk melihat detail RAB read-only sebelum disimpan)
  const getDraftPreviewSurvey = (): SurveyRecord => {
    const finalCustomerName = (name.trim() || computedCustomerName || 'Calon Pelanggan Baru').trim();
    const finalLocation = (address.trim() || computedLocation || location || 'Wilayah Kerja UP3 Banten Selatan').trim();
    const latNum = latitude ? parseFloat(latitude) : null;
    const lngNum = longitude ? parseFloat(longitude) : null;
    const existing = isDetailMode && detailSurveyId ? surveys.find((x) => x.id === detailSurveyId) : undefined;
    const coordString = (latitude && longitude) ? `${latitude}, ${longitude}` : (existing?.coordStr || '');

    return {
      ...(existing || {}),
      id: detailSurveyId || 'DRAFT-PREVIEW',
      customerName: finalCustomerName,
      namaDasar: finalCustomerName,
      idpel: idpel || existing?.idpel || '',
      jobType: jobType || 'Pasang Baru',
      location: finalLocation,
      address: finalLocation,
      latitude: latNum,
      longitude: lngNum,
      coordStr: coordString,
      kampung,
      desa,
      kecamatan,
      kabupaten,
      officerName: officer || existing?.officerName || 'Petugas Survey Lapangan',
      dayaLama: dayaLama ? formatDaya(dayaLama) : undefined,
      tarifLama: tarifLama || undefined,
      dayaBaru: formatDaya(dayaBaru || daya || '1.300'),
      tarifBaru: tarifBaru || tarif,
      daya: formatDaya(dayaBaru || daya || '1.300'),
      tarif: tarifBaru || tarif,
      garduInduk,
      penyulang,
      gardu,
      ulp: ulp || 'UP3 Banten Selatan',
      tipePembangunanGardu: tipeGardu,
      tipeGardu,
      kapasitasTrafo,
      jumlahKabelNaik,
      perluasanJTM: effectivePerluasan.jtm,
      perluasanJTR: effectivePerluasan.jtr,
      trafoLama: trafoLama || undefined,
      trafoBaru: trafoBaru || undefined,
      jenisPekerjaanGardu: jenisPekerjaanGardu || undefined,
      jumlahKubikelLBS: jumlahKubikelLBS || undefined,
      status: existing?.status || 'Draf',
      poles: allPoles,
      locationPhotos: locationPhotos.map((lp) => lp.url),
      createdAt: existing?.createdAt || new Date().toISOString(),
    };
  };

  const handleOpenDraftRab = (targetPaket?: SurveyDocType) => {
    const preview = getDraftPreviewSurvey();
    const draftPackages = getSurveyPackages(preview);
    const docs = listSurveyDocs(draftPackages);
    const chosenPaket = targetPaket || docs[0] || 'paket1';
    setSelectedRabDoc({ survey: preview, paket: chosenPaket });
  };

  const handleSaveSurvey = () => {
    const finalCustomerName = (name.trim() || computedCustomerName).trim();
    const finalLocation = (address.trim() || computedLocation || location).trim();

    if (!finalCustomerName || !finalLocation) {
      showToast('Nama pelanggan dan alamat lokasi pekerjaan wajib diisi');
      return;
    }

    const latNum = latitude ? parseFloat(latitude) : undefined;
    const lngNum = longitude ? parseFloat(longitude) : undefined;
    const coordString = (latitude && longitude) ? `${latitude}, ${longitude}` : undefined;
    const parsedJumlahUnit = jumlahUnit ? parseInt(jumlahUnit, 10) : undefined;
    const surveyPayload = {
      customerName: finalCustomerName,
      namaDasar: finalCustomerName,
      jumlahUnit: parsedJumlahUnit && Number.isFinite(parsedJumlahUnit) && parsedJumlahUnit > 0 ? parsedJumlahUnit : undefined,
      dayaPerUnit: dayaPerUnit ? formatDaya(dayaPerUnit) : undefined,
      latitude: latNum,
      longitude: lngNum,
      coordStr: coordString,
      kampung: kampung.trim() || undefined,
      desa: desa.trim() || undefined,
      kecamatan: kecamatan.trim() || undefined,
      kabupaten: kabupaten.trim() || undefined,
      dayaLama: dayaLama ? formatDaya(dayaLama) : undefined,
      tarifLama: tarifLama || undefined,
      dayaBaru: formatDaya(dayaBaru || daya || '1.300'),
      tarifBaru: tarifBaru || tarif,
      idpel: idpel || undefined,
      location: finalLocation,
      jobType,
      address: finalLocation,
      officerName: officer || 'Petugas Lapangan',
      daya: formatDaya(dayaBaru || daya || '1.300'),
      tarif: tarifBaru || tarif,
      garduInduk,
      penyulang,
      gardu,
      ulp,
      perluasanJTM: effectivePerluasan.jtm,
      tipePembangunanGardu: tipeGardu,
      tipeGardu,
      kapasitasTrafo,
      jumlahKabelNaik,
      perluasanJTR: effectivePerluasan.jtr,
      trafoLama: trafoLama || undefined,
      trafoBaru: trafoBaru || undefined,
      jenisPekerjaanGardu: jenisPekerjaanGardu || undefined,
      jumlahKubikelLBS: jumlahKubikelLBS || undefined,
      poles: allPoles,
      locationPhotos: locationPhotos.map((lp) => lp.url),
      isOfflineDraft: effectiveIsOffline,
    };

    if (detailSurveyId) {
      updateSurvey(detailSurveyId, {
        ...surveyPayload,
        status: effectiveIsOffline ? ('Draf' as const) : ('Masuk Antrean AP2T' as const),
        revisiReason: undefined,
      });
      showToast(
        effectiveIsOffline
          ? `📦 Perubahan survey ${detailSurveyId} disimpan secara OFFLINE di perangkat.`
          : `✓ Perubahan survey ${detailSurveyId} berhasil disimpan & diteruskan ke Potensi Daftung!`
      );
    } else {
      addSurvey(surveyPayload);
      if (effectiveIsOffline) {
        showToast(`📦 Data survey berhasil disimpan secara OFFLINE (Tersimpan di perangkat). Siap disinkronkan ke server saat ada jaringan.`);
      } else {
        showToast(`✓ Survey berhasil disimpan! Data siap dikirim ke Potensi Daftung untuk verifikasi AP2T & pembuatan RAB.`);
      }
    }

    // Reset Form cleanly
    setIsModalOpen(false);
    resetSurveyForm();
  };

  const openSurveyFromRecord = (s: (typeof surveys)[number], detailMode: boolean) => {
    setIsDetailMode(detailMode);
    setDetailSurveyId(s.id);
    const isJtrRecordPole = (p: PoleData) =>
      p.networkType
        ? p.networkType === 'JTR' || p.networkType === 'SUTR'
        : ((p.id || '').toUpperCase().startsWith('TR') || Boolean(p.trConstruction)) &&
          !(p.id || '').toUpperCase().startsWith('TM');
    const tr = s.poles.filter(isJtrRecordPole);
    const tm = s.poles.filter((p) => !isJtrRecordPole(p));
    setTmPoles(tm.length > 0 ? tm : []);
    setTrPoles(tr.length > 0 ? tr : []);
    setName(s.customerName);
    setNamaDasar(s.namaDasar || s.customerName);
    setJumlahUnit(s.jumlahUnit ? String(s.jumlahUnit) : '');
    setDayaPerUnit(formatDaya(s.dayaPerUnit || '1.300'));
    setDayaLama(s.dayaLama ? formatDaya(s.dayaLama) : '');
    setTarifLama(s.tarifLama || '');
    setDayaBaru(formatDaya(s.dayaBaru || s.daya || '1.300'));
    setTarifBaru(s.tarifBaru || s.tarif || 'R1T');
    setKampung(s.kampung || '');
    setDesa(s.desa || '');
    setKecamatan(s.kecamatan || '');
    setKabupaten(s.kabupaten || 'Kabupaten Lebak');
    setIdpel(s.idpel || '');
    setLocation(s.location);
    setAddress(s.address || '');
    setLatitude(s.latitude !== undefined && s.latitude !== null ? String(s.latitude) : '');
    setLongitude(s.longitude !== undefined && s.longitude !== null ? String(s.longitude) : '');
    setOfficer(s.officerName || '');
    setDaya(formatDaya(s.daya || ''));
    setTarif(s.tarif || '');
    setGarduInduk(s.garduInduk || '');
    setPenyulang(s.penyulang || '');
    setGardu(s.gardu || '');
    setUlp(s.ulp || '');
    setTipeGardu(s.tipePembangunanGardu || s.tipeGardu || '');
    setKapasitasTrafo(s.kapasitasTrafo || '');
    setJumlahKabelNaik(s.jumlahKabelNaik || '');
    const loadedPerluasan = resolvePerluasan(s.perluasanJTM, s.perluasanJTR, s.poles);
    setPerluasanJTM(loadedPerluasan.jtm);
    setPerluasanJTR(loadedPerluasan.jtr);
    setTrafoLama(s.trafoLama || '');
    setTrafoBaru(s.trafoBaru || '');
    setJenisPekerjaanGardu(s.jenisPekerjaanGardu || '');
    setJumlahKubikelLBS(s.jumlahKubikelLBS || '');
    setLocationPhotos(
      (s.locationPhotos || []).map((url, idx) => ({
        id: `FOTO-DETAIL-${idx}`,
        url,
        caption: `Foto Lokasi #${idx + 1}`,
        date: 'Tersimpan',
      }))
    );
    setStep(detailMode ? 5 : 1);
    setIsModalOpen(true);
  };

  // Export Offline Surveys to JSON backup file (resolve IndexedDB blobs into portable DataURL)
  const handleExportOfflineDrafts = async () => {
    const offlineDrafts = surveys.filter((s) => s.isOfflineDraft);
    if (offlineDrafts.length === 0) {
      showToast('Tidak ada draf survey offline untuk diekspor.');
      return;
    }
    const allMediaUrls = offlineDrafts.flatMap((s) => [
      ...(s.locationPhotos || []),
      ...(s.poles || []).map((p) => p.photo || '').filter(Boolean),
    ]);
    const urlToDataMap = await idbResolveMediaUrlsToDataUrls(allMediaUrls);
    const portableDrafts = offlineDrafts.map((s) => ({
      ...s,
      locationPhotos: (s.locationPhotos || []).map((u) => urlToDataMap.get(u) || u),
      poles: (s.poles || []).map((p) => ({
        ...p,
        photo: p.photo ? (urlToDataMap.get(p.photo) || p.photo) : p.photo,
      })),
    }));

    const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(portableDrafts, null, 2));
    const downloadAnchor = document.createElement('a');
    downloadAnchor.setAttribute('href', dataStr);
    downloadAnchor.setAttribute('download', `Draf_Survey_Blankspot_${new Date().toISOString().slice(0, 10)}.json`);
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();
    showToast(`✓ Berhasil mengekspor ${offlineDrafts.length} draf survey offline ke file JSON (termasuk foto)`);
  };

  // Import Offline Surveys from JSON backup file (deduplikasi ID)
  const handleImportOfflineDrafts = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const importedData = JSON.parse(event.target?.result as string);
        if (Array.isArray(importedData)) {
          const existingIds = new Set(surveys.map((s) => s.id));
          let count = 0;
          let skipped = 0;
          importedData.forEach((item: Parameters<typeof addSurvey>[0] & { id?: string }) => {
            if (!item.customerName) return;
            if (item.id && existingIds.has(item.id)) {
              skipped++;
              return;
            }
            addSurvey({
              ...item,
              isOfflineDraft: true,
            });
            if (item.id) existingIds.add(item.id);
            count++;
          });
          showToast(
            skipped > 0
              ? `✓ ${count} draf diimpor (${skipped} duplikat dilewati).`
              : `✓ Berhasil mengimpor ${count} draf survey offline dari cadangan`
          );
        } else {
          showToast('⚠️ Format file cadangan JSON tidak sesuai.');
        }
      } catch {
        showToast('⚠️ Gagal membaca file cadangan survey.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const filteredSurveys = surveys.filter(
    (s) =>
      s.customerName.toLowerCase().includes(searchTerm.toLowerCase()) ||
      s.id.toLowerCase().includes(searchTerm.toLowerCase()) ||
      s.location.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const paginatedSurveys = filteredSurveys.slice(
    (surveyPage - 1) * surveyPageSize,
    surveyPage * surveyPageSize
  );

  return (
    <div className="space-y-6">
      {/* Hidden File Input for JSON Backup Import */}
      <input
        type="file"
        ref={fileInputRef}
        onChange={handleImportOfflineDrafts}
        accept=".json"
        className="hidden"
      />

      {/* Connectivity & Blankspot Indicator Bar */}
      <div className={`p-4 rounded-xl border transition-all ${
        effectiveIsOffline 
          ? 'bg-amber-500/10 border-amber-300 text-amber-950' 
          : 'bg-emerald-500/10 border-emerald-300 text-emerald-950'
      }`}>
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
              effectiveIsOffline ? 'bg-amber-500 text-white shadow-sm' : 'bg-emerald-600 text-white shadow-sm'
            }`}>
              {effectiveIsOffline ? <CloudOff className="w-5 h-5 animate-pulse" /> : <Wifi className="w-5 h-5" />}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[11px] font-bold uppercase tracking-wider ${
                  effectiveIsOffline ? 'bg-amber-100 text-amber-800 border border-amber-300' : 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                }`}>
                  <span className={`w-2 h-2 rounded-full ${effectiveIsOffline ? 'bg-amber-500 animate-ping' : 'bg-emerald-500'}`} />
                  {effectiveIsOffline ? 'Mode Offline / Blankspot Aktif' : 'Online (Terkoneksi Server PLN)'}
                </span>
                {isManualOfflineSim && (
                  <span className="text-[10px] font-semibold bg-slate-200 text-slate-700 px-1.5 py-0.5 rounded">
                    Simulasi Aktif
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-600 mt-1">
                {effectiveIsOffline
                  ? 'Perangkat dalam kondisi tanpa sinyal seluler. GPS Tiang & Foto tetap bekerja sempurna dan tersimpan aman di memori lokal.'
                  : 'Koneksi internet stabil. Data survey yang tersimpan dapat langsung diverifikasi dan diteruskan ke Potensi Daftung.'}
              </p>
            </div>
          </div>

          {/* Action buttons & Sim toggle */}
          <div className="flex flex-wrap items-center gap-2 self-start md:self-center">
            {/* Simulation Toggle */}
            <button
              type="button"
              onClick={() => {
                const nextState = !isManualOfflineSim;
                setIsManualOfflineSim(nextState);
                if (nextState) {
                  showToast('🟡 Simulasi Mode Blankspot diaktifkan.');
                } else {
                  showToast('🟢 Simulasi Mode Blankspot dinonaktifkan.');
                  if (navigator.onLine) {
                    syncAllOfflineSurveys();
                  }
                }
              }}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition flex items-center gap-1.5 cursor-pointer ${
                isManualOfflineSim
                  ? 'bg-amber-600 text-white border-amber-700 shadow-xs'
                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
              }`}
              title="Aktifkan simulasi untuk menguji sistem saat berada di area tanpa sinyal seluler"
            >
              <Radio className="w-3.5 h-3.5" />
              <span>{isManualOfflineSim ? 'Matikan Simulasi Blankspot' : 'Simulasi Blankspot'}</span>
            </button>

            {/* Backup / Export / Import JSON */}
            <div className="flex items-center gap-1 bg-white p-1 rounded-lg border border-slate-200">
              <button
                type="button"
                onClick={handleExportOfflineDrafts}
                className="px-2 py-1 text-slate-600 hover:text-slate-900 text-xs font-medium rounded flex items-center gap-1 hover:bg-slate-100 transition cursor-pointer"
                title="Cadangkan Draf Offline ke file JSON"
              >
                <Download className="w-3 h-3 text-slate-500" />
                <span>Cadangkan</span>
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="px-2 py-1 text-slate-600 hover:text-slate-900 text-xs font-medium rounded flex items-center gap-1 hover:bg-slate-100 transition cursor-pointer"
                title="Pulihkan Draf dari file JSON"
              >
                <Upload className="w-3 h-3 text-slate-500" />
                <span>Pulihkan</span>
              </button>
            </div>

            {/* Sync All Button when offline drafts exist */}
            {offlineSurveysCount > 0 && !effectiveIsOffline && (
              <button
                type="button"
                onClick={() => {
                  syncAllOfflineSurveys();
                  showToast(`✓ Berhasil menyinkronkan ${offlineSurveysCount} draf survey ke sistem server PLN`);
                }}
                className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold rounded-lg shadow-sm flex items-center gap-1.5 cursor-pointer transition animate-bounce"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Sinkronkan Semua ({offlineSurveysCount})</span>
              </button>
            )}
          </div>
        </div>

        {/* Offline Banner alert if drafts pending */}
        {offlineSurveysCount > 0 && (
          <div className="mt-3 pt-3 border-t border-slate-200/60 flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-700 flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 text-amber-600" />
              Terdapat <b>{offlineSurveysCount} draf survey</b> yang tersimpan di perangkat lokal.
            </span>
            {effectiveIsOffline ? (
              <span className="text-amber-800 font-medium">
                * Data aman tersimpan lokal & siap disinkronkan saat kembali online.
              </span>
            ) : (
              <button
                type="button"
                onClick={() => {
                  syncAllOfflineSurveys();
                  showToast(`✓ Berhasil menyinkronkan ${offlineSurveysCount} draf survey ke server`);
                }}
                className="text-blue-600 hover:underline font-bold cursor-pointer"
              >
                Klik di sini untuk sinkronkan sekarang →
              </button>
            )}
          </div>
        )}
      </div>

      {/* Header Bar */}
      <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200/90 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-50 border border-blue-200 text-blue-600 flex items-center justify-center shrink-0 mt-0.5">
              <MapPin className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-extrabold text-slate-900 leading-snug">
                Survey Pelanggan &amp; Geotagging Tiang
              </h2>
              <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                Catat rincian teknis tiang, kabel, dan koordinat lapangan sebelum diteruskan ke verifikasi AP2T &amp; penerbitan RAB.
              </p>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              resetSurveyForm();
              setIsModalOpen(true);
            }}
            className="w-full sm:w-auto justify-center px-4 py-2.5 sm:py-2.5 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-bold transition-all duration-150 shadow-sm flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>Survey Baru</span>
          </button>
        </div>
      </div>

      {/* Filter and Table */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="p-3.5 sm:p-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-4">
          <div className="relative w-full sm:flex-1 sm:max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3 sm:top-2.5" />
            <input
              type="text"
              placeholder="Cari nama pekerjaan, no. survey, lokasi..."
              value={searchTerm}
              onChange={(e) => {
                setSearchTerm(e.target.value);
                setSurveyPage(1);
              }}
              className="w-full pl-9 pr-3 py-2.5 sm:py-2 text-xs border border-slate-200 rounded-xl sm:rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 promotor-table-control"
            />
          </div>
          <div className="text-xs text-slate-500 font-medium flex items-center justify-between sm:justify-end">
            <span className="sm:hidden text-[11px] text-slate-400">Daftar Survey</span>
            <span>
              Total: <b className="text-slate-700">{filteredSurveys.length}</b> Data Survey
            </span>
          </div>
        </div>

        {/* MOBILE CARD VIEW (< md) */}
        <div className="md:hidden divide-y divide-slate-200">
          {filteredSurveys.length === 0 ? (
            <div className="py-8 px-4 text-center text-xs text-slate-400">
              Tidak ada data survey yang ditemukan.
            </div>
          ) : (
            paginatedSurveys.map((s) => {
              const relatedWos = workOrders.filter(
                (w) =>
                  w.surveyId === s.id ||
                  w.daftungId === s.id ||
                  (w.customerName && s.customerName && w.customerName.toLowerCase().trim() === s.customerName.toLowerCase().trim())
              );
              const editLock = isSurveyEditable(s, currentRole, relatedWos.length);
              return (
                <div key={s.id} className="p-3.5 space-y-2.5 bg-white">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 font-mono text-[11px] font-bold text-blue-700">
                        {s.isOfflineDraft && (
                          <span className="w-2 h-2 rounded-full bg-amber-500 animate-ping shrink-0" />
                        )}
                        <span>{s.id}</span>
                      </div>
                      <div className="font-bold text-slate-900 text-sm leading-snug mt-0.5">
                        {s.customerName}
                      </div>
                    </div>

                    <div className="shrink-0 text-right">
                      {s.isOfflineDraft ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-300">
                          <WifiOff className="w-3 h-3 text-amber-600" />
                          <span>Draf Offline</span>
                        </span>
                      ) : s.status === 'Perlu Revisi' ? (
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-rose-100 text-rose-800 border border-rose-300 inline-flex items-center gap-1">
                          <AlertTriangle className="w-3 h-3 text-rose-600" />
                          <span>Perlu Revisi</span>
                        </span>
                      ) : (
                        <span className={`px-2 py-0.5 rounded text-[10px] font-semibold inline-block ${
                          s.status === 'Terverifikasi'
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : s.status === 'Masuk Antrean AP2T'
                            ? 'bg-amber-50 text-amber-700 border border-amber-200'
                            : 'bg-blue-50 text-blue-700 border border-blue-200'
                        }`}>
                          {s.status}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="text-xs text-slate-600 flex items-start gap-1.5">
                    <span className="shrink-0">📍</span>
                    <span className="line-clamp-2">{s.location}</span>
                  </div>

                  {s.status === 'Perlu Revisi' && s.revisiReason && (
                    <div className="p-2 rounded-lg bg-rose-50 border border-rose-200 text-[11px] text-rose-700 font-medium">
                      Catatan Revisi: {s.revisiReason}
                    </div>
                  )}

                  <div className="pt-1.5 flex flex-wrap items-center gap-1.5">
                    {s.isOfflineDraft && (
                      <button
                        type="button"
                        onClick={async () => {
                          if (effectiveIsOffline) {
                            showToast('⚠️ Anda sedang dalam Mode Offline/Blankspot. Hubungkan ke jaringan untuk sinkronisasi.');
                            return;
                          }
                          syncOfflineSurvey(s.id);
                          await syncNowAndReload();
                          showToast(`✓ Survey ${s.id} berhasil disinkronkan ke server PLN!`);
                        }}
                        className="flex-1 min-w-[110px] justify-center px-3 py-2 text-xs text-white bg-emerald-600 hover:bg-emerald-500 font-bold rounded-lg transition shadow-xs flex items-center gap-1 cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>Sinkronkan</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => openSurveyFromRecord(s, true)}
                      className="px-3 py-2 text-xs text-blue-700 bg-blue-50 hover:bg-blue-100 font-bold rounded-lg transition border border-blue-200 cursor-pointer"
                    >
                      Detail
                    </button>

                    {(s.status === 'Perlu Revisi' || s.status === 'Draf' || s.isOfflineDraft) && (
                      <button
                        type="button"
                        onClick={() => openSurveyFromRecord(s, false)}
                        className="flex-1 justify-center px-3 py-2 text-xs text-white bg-amber-600 hover:bg-amber-500 font-bold rounded-lg transition shadow-xs flex items-center gap-1 cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>{s.status === 'Perlu Revisi' ? 'Revisi Survey' : 'Edit Draf'}</span>
                      </button>
                    )}

                    {s.status === 'Menunggu verifikasi Daftung' && (
                      <button
                        type="button"
                        onClick={() => {
                          updateSurveyStatus(s.id, 'Masuk Antrean AP2T');
                          setCurrentPage('pradaftung');
                          showToast(`✓ Survey ${s.id} masuk ke Potensi Daftung (Menunggu Verifikasi AP2T)`);
                        }}
                        className="flex-1 justify-center px-3 py-2 text-xs text-white bg-blue-600 hover:bg-blue-500 font-bold rounded-lg transition shadow-xs flex items-center gap-1 cursor-pointer"
                      >
                        <span>Kirim Potensi Daftung →</span>
                      </button>
                    )}

                    {s.status === 'Masuk Antrean AP2T' && (
                      <button
                        type="button"
                        onClick={() => setCurrentPage('pradaftung')}
                        className="flex-1 justify-center px-3 py-2 text-xs text-amber-800 font-bold bg-amber-50 hover:bg-amber-100 rounded-lg border border-amber-200 flex items-center gap-1.5 transition cursor-pointer"
                      >
                        <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse"></span>
                        <span>Verifikasi AP2T →</span>
                      </button>
                    )}

                    {s.status === 'Siap Apply WO' && (
                      <button
                        type="button"
                        onClick={() => setCurrentPage('pradaftung')}
                        className="flex-1 justify-center px-3 py-2 text-xs text-emerald-800 font-bold bg-emerald-50 hover:bg-emerald-100 rounded-lg border border-emerald-200 flex items-center gap-1.5 transition cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                        <span>Siap WO →</span>
                      </button>
                    )}

                    {s.status === 'Terverifikasi' && (
                      <button
                        type="button"
                        onClick={() => {
                          setActiveDaftungTab('daftung');
                          setCurrentPage('daftung');
                        }}
                        className="flex-1 justify-center px-3 py-2 text-xs text-emerald-800 font-bold bg-emerald-50 hover:bg-emerald-100 rounded-lg border border-emerald-200 flex items-center gap-1.5 transition cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                        <span>Masuk Daftung ✓</span>
                      </button>
                    )}

                    {editLock.editable ? (
                      <button
                        type="button"
                        onClick={() => {
                          if (confirm(`Apakah Anda yakin ingin menghapus data survey ${s.id} (${s.customerName})?`)) {
                            deleteSurvey(s.id);
                          }
                        }}
                        className="p-2 text-xs text-rose-600 bg-rose-50 hover:bg-rose-100 font-semibold rounded-lg transition border border-rose-200 cursor-pointer ml-auto"
                        title="Hapus data survey"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled
                        className="p-2 text-xs text-slate-300 bg-slate-100 rounded-lg border border-slate-200 cursor-not-allowed inline-flex items-center ml-auto"
                        title={`Terkunci: ${editLock.reason || 'Data tidak dapat diubah'}`}
                      >
                        <Lock className="w-4 h-4 text-slate-400" />
                      </button>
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
            <thead className="bg-blue-100/80 border-b border-blue-200 text-slate-900 uppercase font-bold text-[11px] tracking-wider">
              <tr className="divide-x divide-blue-200">
                <th className="py-3.5 px-4">No. Survey</th>
                <th className="py-3.5 px-4">Nama Pelanggan</th>
                <th className="py-3.5 px-4">Lokasi</th>
                <th className="py-3.5 px-4">Status</th>
                <th className="py-3.5 px-4 text-center">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filteredSurveys.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-400">
                    Tidak ada data survey yang ditemukan.
                  </td>
                </tr>
              ) : (
                paginatedSurveys.map((s) => {
                  const relatedWos = workOrders.filter(
                    (w) =>
                      w.surveyId === s.id ||
                      w.daftungId === s.id ||
                      (w.customerName && s.customerName && w.customerName.toLowerCase().trim() === s.customerName.toLowerCase().trim())
                  );
                  const editLock = isSurveyEditable(s, currentRole, relatedWos.length);
                  return (
                <tr key={s.id} className="hover:bg-slate-50/80 transition-colors divide-x divide-slate-200">
                  <td className="py-3 px-4 font-bold text-slate-900 whitespace-nowrap">
                    <div className="flex items-center gap-1.5">
                      {s.isOfflineDraft && (
                        <span className="w-2 h-2 rounded-full bg-amber-500 animate-ping shrink-0" title="Draf Offline" />
                      )}
                      <span>{s.id}</span>
                    </div>
                  </td>
                  <td className="py-3 px-4 font-bold text-slate-900">{s.customerName}</td>
                  <td className="py-3 px-4 font-bold text-slate-800">{s.location}</td>
                  <td className="py-3 px-4 whitespace-nowrap">
                    {s.isOfflineDraft ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-300">
                        <WifiOff className="w-3 h-3 text-amber-600" />
                        <span>Draf Offline (Blankspot)</span>
                      </span>
                    ) : s.status === 'Perlu Revisi' ? (
                      <div className="flex flex-col items-center gap-0.5">
                        <span
                          className="px-2 py-0.5 rounded text-[11px] font-bold bg-rose-100 text-rose-800 border border-rose-300 inline-flex items-center gap-1 cursor-help"
                          title={`Alasan: ${s.revisiReason || 'Perlu perbaikan teknis'}${s.revisiRequestedBy ? ` (Oleh: ${s.revisiRequestedBy})` : ''}`}
                        >
                          <AlertTriangle className="w-3 h-3 text-rose-600 animate-pulse" />
                          <span>Perlu Revisi</span>
                        </span>
                        {s.revisiReason && (
                          <span className="text-[10px] text-rose-600 font-medium max-w-[130px] truncate" title={s.revisiReason}>
                            {s.revisiReason}
                          </span>
                        )}
                      </div>
                    ) : (
                      <span className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                        s.status === 'Terverifikasi'
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          : s.status === 'Masuk Antrean AP2T'
                          ? 'bg-amber-50 text-amber-700 border border-amber-200'
                          : 'bg-blue-50 text-blue-700 border border-blue-200'
                      }`}>
                        {s.status}
                      </span>
                    )}
                  </td>
                  <td className="py-3 px-4 text-center whitespace-nowrap">
                    <div className="flex items-center justify-center gap-1.5">
                      {s.isOfflineDraft && (
                        <button
                          type="button"
                          onClick={async () => {
                            if (effectiveIsOffline) {
                              showToast('⚠️ Anda sedang dalam Mode Offline/Blankspot. Hubungkan ke jaringan untuk sinkronisasi.');
                              return;
                            }
                            syncOfflineSurvey(s.id);
                            await syncNowAndReload();
                            showToast(`✓ Survey ${s.id} berhasil disinkronkan ke server PLN!`);
                          }}
                          className="px-2.5 py-1.5 text-xs text-white bg-emerald-600 hover:bg-emerald-500 font-bold rounded-lg transition shadow-xs flex items-center gap-1 cursor-pointer"
                          title="Sinkronkan data offline ini ke server PLN"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          <span>Sinkronkan</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => openSurveyFromRecord(s, true)}
                        className="px-2.5 py-1.5 text-xs text-blue-600 bg-blue-50 hover:bg-blue-100 font-semibold rounded-lg transition border border-blue-200 cursor-pointer"
                      >
                        Detail
                      </button>

                      {/* Tombol Revisi / Edit Draf */}
                      {(s.status === 'Perlu Revisi' || s.status === 'Draf' || s.isOfflineDraft) && (
                        <button
                          type="button"
                          onClick={() => openSurveyFromRecord(s, false)}
                          className="px-2.5 py-1.5 text-xs text-white bg-amber-600 hover:bg-amber-500 font-bold rounded-lg transition shadow-xs flex items-center gap-1 cursor-pointer"
                          title={s.status === 'Perlu Revisi' ? `Revisi teknis survey: ${s.revisiReason || ''}` : 'Ubah draf survey'}
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>{s.status === 'Perlu Revisi' ? 'Revisi Survey' : 'Edit Draf'}</span>
                        </button>
                      )}

                      {s.status === 'Menunggu verifikasi Daftung' && (
                        <button
                          onClick={() => {
                            updateSurveyStatus(s.id, 'Masuk Antrean AP2T');
                            setCurrentPage('pradaftung');
                            showToast(`✓ Survey ${s.id} masuk ke Potensi Daftung (Menunggu Verifikasi AP2T)`);
                          }}
                          className="px-3 py-1.5 text-xs text-white bg-blue-600 hover:bg-blue-500 font-bold rounded-lg transition shadow-xs flex items-center gap-1.5 cursor-pointer"
                          title="Kirim survey ini ke Potensi Daftung untuk Verifikasi AP2T"
                        >
                          <span>Kirim ke Potensi Daftung →</span>
                        </button>
                      )}

                      {s.status === 'Masuk Antrean AP2T' && (
                        <button
                          type="button"
                          onClick={() => {
                            setCurrentPage('pradaftung');
                          }}
                          className="px-2.5 py-1.5 text-xs text-amber-800 font-bold bg-amber-50 hover:bg-amber-100 rounded-lg border border-amber-200 flex items-center gap-1.5 transition cursor-pointer"
                          title="Buka Verifikasi AP2T di menu Potensi Daftung"
                        >
                          <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse"></span>
                          <span>Verifikasi AP2T →</span>
                        </button>
                      )}

                      {s.status === 'Siap Apply WO' && (
                        <button
                          type="button"
                          onClick={() => {
                            setCurrentPage('pradaftung');
                          }}
                          className="px-2.5 py-1.5 text-xs text-emerald-800 font-bold bg-emerald-50 hover:bg-emerald-100 rounded-lg border border-emerald-200 flex items-center gap-1.5 transition cursor-pointer"
                          title="Buka data di Tabel Potensi Daftung"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                          <span>Potensi Daftung (Siap WO) →</span>
                        </button>
                      )}

                      {s.status === 'Terverifikasi' && (
                        <button
                          type="button"
                          onClick={() => {
                            setActiveDaftungTab('daftung');
                            setCurrentPage('daftung');
                          }}
                          className="px-2.5 py-1.5 text-xs text-emerald-800 font-bold bg-emerald-50 hover:bg-emerald-100 rounded-lg border border-emerald-200 flex items-center gap-1.5 transition cursor-pointer"
                          title="Buka data resmi di Daftar Tunggu"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                          <span>Masuk Daftung ✓</span>
                        </button>
                      )}

                      {editLock.editable ? (
                        <button
                          type="button"
                          onClick={() => {
                            if (confirm(`Apakah Anda yakin ingin menghapus data survey ${s.id} (${s.customerName})?`)) {
                              deleteSurvey(s.id);
                            }
                          }}
                          className="p-1.5 text-xs text-rose-600 bg-rose-50 hover:bg-rose-100 hover:text-rose-700 font-semibold rounded-lg transition border border-rose-200 cursor-pointer"
                          title="Hapus data survey"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled
                          className="p-1.5 text-xs text-slate-300 bg-slate-100 rounded-lg border border-slate-200 cursor-not-allowed inline-flex items-center"
                          title={`Terkunci: ${editLock.reason || 'Data tidak dapat diubah'}`}
                        >
                          <Lock className="w-3.5 h-3.5 text-slate-400" />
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
          currentPage={surveyPage}
          totalItems={filteredSurveys.length}
          itemsPerPage={surveyPageSize}
          onPageChange={setSurveyPage}
          onItemsPerPageChange={setSurveyPageSize}
          pageSizeOptions={[5, 10, 25, 50]}
        />
      </div>

      {/* Survey Modal (3 Steps) */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white rounded-none sm:rounded-2xl w-full max-w-5xl h-dvh sm:h-auto sm:max-h-[96vh] flex flex-col shadow-2xl border-0 sm:border border-slate-200 overflow-hidden">
            {/* Modal Header */}
            <div className="p-3 px-4 sm:px-5 border-b border-slate-100 flex items-center justify-between gap-2 bg-slate-50 shrink-0">
              <div className="min-w-0">
                <h3 className="font-bold text-slate-900 text-xs sm:text-sm truncate">
                  {isDetailMode ? `Detail Data Survey: ${detailSurveyId || ''} (${name})` : 'Form Survey Lapangan & Geotagging'}
                </h3>
                <p className="text-[11px] text-slate-500">
                  {isDetailMode
                    ? `Data Lengkap Survey Lapangan & Dokumentasi Visual • ${tmPoles.length} Tiang JTM, ${trPoles.length} Tiang JTR, ${locationPhotos.length} Foto`
                    : `Tahap ${step} dari 5: ${step === 1 ? 'Data Pelanggan' : step === 2 ? 'Data Teknis' : step === 3 ? 'Konstruksi JTM' : step === 4 ? 'Konstruksi JTR' : 'Review & Simpan Survey'}`}
                </p>
              </div>
              <button
                type="button"
                onClick={handleRequestClose}
                className="text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 p-1.5 rounded-lg transition cursor-pointer"
                title="Tutup Form Survey"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Stepper Tabs (Hanya ditampilkan pada mode Input Survey Baru, disembunyikan saat lihat Detail) */}
            {!isDetailMode && (
              <div className="border-b border-slate-200 bg-slate-100/90 shrink-0 shadow-2xs">
                {/* Mobile Step Progress Bar */}
                <div className="sm:hidden px-3 pt-2 pb-1">
                  <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${step === 4 ? 'bg-emerald-600' : 'bg-blue-600'}`}
                      style={{ width: `${(step / 5) * 100}%` }}
                    />
                  </div>
                </div>
                <div className="flex text-[11px] sm:text-xs font-semibold overflow-x-auto no-scrollbar">
                  {[
                    { num: 1, short: 'Pelanggan', full: 'Data Pelanggan', activeCls: 'border-blue-600 text-blue-600 bg-white', badgeCls: 'bg-blue-600 text-white' },
                    { num: 2, short: 'Teknis', full: 'Data Teknis', activeCls: 'border-blue-600 text-blue-600 bg-white', badgeCls: 'bg-blue-600 text-white' },
                    { num: 3, short: `JTM (${tmPoles.length})`, full: `Konstruksi JTM (${tmPoles.length})`, activeCls: 'border-blue-600 text-blue-600 bg-white', badgeCls: 'bg-blue-600 text-white' },
                    { num: 4, short: `JTR (${trPoles.length})`, full: `Konstruksi JTR (${trPoles.length})`, activeCls: 'border-emerald-600 text-emerald-700 bg-white', badgeCls: 'bg-emerald-600 text-white' },
                    { num: 5, short: 'Simpan', full: 'Review & Simpan', activeCls: 'border-blue-600 text-blue-600 bg-white', badgeCls: 'bg-blue-600 text-white' },
                  ].map((item) => {
                    const isActive = step === item.num;
                    return (
                      <button
                        key={item.num}
                        type="button"
                        onClick={() => setStep(item.num as typeof step)}
                        className={`flex-1 min-w-[74px] py-2.5 sm:py-2 px-2 sm:px-2.5 text-center border-b-2 whitespace-nowrap transition flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-1.5 cursor-pointer ${
                          isActive ? `${item.activeCls} font-bold shadow-xs` : 'border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-200/50'
                        }`}
                      >
                        <span className={`w-5 h-5 sm:w-4.5 sm:h-4.5 rounded-full flex items-center justify-center text-[10px] font-bold shrink-0 ${isActive ? item.badgeCls : 'bg-slate-200 text-slate-600'}`}>
                          {item.num}
                        </span>
                        <span className="sm:hidden text-[10px] leading-tight">{item.short}</span>
                        <span className="hidden sm:inline">{item.full}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Modal Body */}
            <div className="p-3.5 sm:p-4 overflow-y-auto flex-1 space-y-3">
              {/* STEP 1: Data Pelanggan */}
              {step === 1 && (
                <div className="space-y-3 text-xs">
                  {/* Notice Banner */}
                  <div className="p-2.5 bg-blue-50/80 border border-blue-200/80 rounded-xl text-blue-900 text-xs flex items-center gap-2 shadow-2xs">
                    <span className="p-1 rounded-lg bg-blue-600 text-white shadow-2xs shrink-0">
                      <FileText className="w-3.5 h-3.5" />
                    </span>
                    <span className="leading-snug text-[11.5px]">
                      <b>Data Identitas Pemohon / Pelanggan:</b> Masukkan data identitas pemohon dan tarif daya sesuai formulir pendaftaran resmi PLN.
                    </span>
                  </div>

                  {/* Section 1: Data Identitas Pemohon */}
                  <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
                    <div className="px-4 py-2 bg-slate-50/90 border-b border-slate-200 flex items-center justify-between">
                      <div className="flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-blue-600"></span>
                        <h4 className="font-bold text-slate-800 text-xs tracking-wide">1. Identitas Pelanggan & Lokasi</h4>
                      </div>
                      <span className="text-[10.5px] text-slate-400 font-medium">Informasi Utama</span>
                    </div>

                    <div className="p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {/* Nama Pelanggan */}
                      <div className="sm:col-span-1">
                        <label className="block font-semibold text-slate-700 text-xs mb-1">
                          Nama Pelanggan <span className="text-rose-500">*</span>
                        </label>
                        <input
                          type="text"
                          value={name}
                          onChange={(e) => {
                            setName(e.target.value);
                            setNamaDasar(e.target.value);
                          }}
                          placeholder="Contoh: PT BANTEN STEEL MANUFACTURING"
                          className="w-full px-3 py-1.5 border border-slate-300 rounded-lg text-xs font-semibold text-slate-900 bg-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition"
                        />
                      </div>

                      {/* IDPEL (Opsional — untuk Tambah Daya / jika sudah ada) */}
                      <div className="sm:col-span-1">
                        <label className="block font-semibold text-slate-700 text-xs mb-1">
                          IDPEL <span className="text-[10px] font-normal text-slate-400">(Opsional / Tambah Daya)</span>
                        </label>
                        <input
                          type="text"
                          value={idpel}
                          onChange={(e) => setIdpel(e.target.value)}
                          placeholder="Contoh: 538112345001 (otomatis di AP2T jika kosong)"
                          className="w-full px-3 py-1.5 border border-slate-300 rounded-lg text-xs font-mono font-semibold text-slate-900 bg-white placeholder:text-slate-400 placeholder:font-sans focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition"
                        />
                      </div>

                      {/* Alamat Lokasi */}
                      <div className="sm:col-span-2">
                        <label className="block font-semibold text-slate-700 text-xs mb-1">
                          Alamat Lokasi Pelanggan <span className="text-rose-500">*</span>
                        </label>
                        <input
                          type="text"
                          value={address}
                          onChange={(e) => {
                            setAddress(e.target.value);
                            setLocation(e.target.value);
                          }}
                          placeholder="Contoh: Jl. Industri Modern Raya No. 88, Cikande, Serang"
                          className="w-full px-3 py-1.5 border border-slate-300 rounded-lg text-xs font-semibold text-slate-900 bg-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition"
                        />
                      </div>

                      {/* Koordinat Lokasi & Foto Dokumentasi Lapangan */}
                      <div className="sm:col-span-2 bg-slate-50 p-2.5 rounded-lg border border-slate-200 space-y-2.5">
                        {/* Koordinat Lat Long */}
                        <div>
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 mb-2">
                            <label className="font-semibold text-slate-700 text-xs flex items-center gap-1.5">
                              <MapPin className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                              <span>Koordinat Lokasi Pelanggan</span>
                            </label>
                            <button
                              type="button"
                              onClick={handleGetCurrentLocation}
                              disabled={isGettingLocation}
                              className="w-full sm:w-auto px-3 py-2 sm:py-1 text-xs sm:text-[10.5px] font-bold text-blue-700 bg-blue-100/90 hover:bg-blue-200 rounded-lg sm:rounded-md transition flex items-center justify-center gap-1.5 cursor-pointer"
                              title="Ambil koordinat GPS perangkat saat ini"
                            >
                              <MapPin className="w-3.5 h-3.5 sm:w-3 sm:h-3 text-blue-600" />
                              <span>{isGettingLocation ? 'Mencari GPS...' : 'Ambil GPS Lokasi Sekarang'}</span>
                            </button>
                          </div>

                          <div className="grid grid-cols-2 gap-2">
                            <div>
                              <span className="text-[10px] font-medium text-slate-500 block mb-0.5">Latitude (Lintang):</span>
                              <input
                                type="text"
                                inputMode="decimal"
                                value={latitude}
                                onChange={(e) => setLatitude(e.target.value)}
                                placeholder="-6.185200"
                                className="w-full px-2.5 py-2 sm:py-1.5 border border-slate-300 rounded-lg text-xs font-mono font-semibold text-slate-900 bg-white placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-blue-500"
                              />
                            </div>
                            <div>
                              <span className="text-[10px] font-medium text-slate-500 block mb-0.5">Longitude (Bujur):</span>
                              <input
                                type="text"
                                inputMode="decimal"
                                value={longitude}
                                onChange={(e) => setLongitude(e.target.value)}
                                placeholder="106.345100"
                                className="w-full px-2.5 py-2 sm:py-1.5 border border-slate-300 rounded-lg text-xs font-mono font-semibold text-slate-900 bg-white placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-blue-500"
                              />
                            </div>
                          </div>
                        </div>

                        {/* Foto Dokumentasi Lokasi (Disatukan di sini) */}
                        <div className="pt-2 border-t border-slate-200/80">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 mb-2">
                            <label className="font-semibold text-slate-700 text-xs flex items-center gap-1.5">
                              <Camera className="w-3.5 h-3.5 text-purple-600 shrink-0" />
                              <span>Foto Dokumentasi Lokasi ({locationPhotos.length} Foto)</span>
                            </label>
                            <label className="w-full sm:w-auto px-3 py-2 sm:py-1 text-xs sm:text-[10.5px] font-bold text-purple-700 bg-purple-100/90 hover:bg-purple-200 rounded-lg sm:rounded-md transition flex items-center justify-center gap-1.5 cursor-pointer">
                              <Camera className="w-3.5 h-3.5 sm:w-3 sm:h-3 text-purple-600" />
                              <span>+ Upload / Kamera HP</span>
                              <input
                                type="file"
                                accept="image/*"
                                multiple
                                onChange={handleLocationPhotoUpload}
                                className="hidden"
                              />
                            </label>
                          </div>

                          {locationPhotos.length === 0 ? (
                            <label className="border-2 border-dashed border-slate-300 hover:border-purple-400 bg-white rounded-lg p-2.5 text-center transition flex flex-col items-center justify-center cursor-pointer group">
                              <Camera className="w-5 h-5 text-slate-400 group-hover:text-purple-600 transition mb-0.5" />
                              <span className="text-xs font-semibold text-slate-700">Klik untuk ambil foto dari kamera atau pilih file</span>
                              <span className="text-[10px] text-slate-400">Mendukung format JPG, PNG, atau kamera HP</span>
                              <input
                                type="file"
                                accept="image/*"
                                multiple
                                onChange={handleLocationPhotoUpload}
                                className="hidden"
                              />
                            </label>
                          ) : (
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                              {locationPhotos.map((photo, pIdx) => (
                                <div key={photo.id} className="relative group bg-white border border-slate-200 rounded-lg overflow-hidden shadow-2xs">
                                  <div
                                    className="relative aspect-4/3 bg-slate-100 overflow-hidden cursor-pointer"
                                    onClick={() => setPreviewPhoto({ url: photo.url, title: `Foto Lokasi #${pIdx + 1}`, caption: photo.caption })}
                                  >
                                    <img
                                      src={photo.url}
                                      alt={photo.caption}
                                      className="w-full h-full object-cover group-hover:scale-105 transition duration-300"
                                    />
                                    <div className="absolute inset-0 bg-black/30 opacity-0 group-hover:opacity-100 transition flex items-center justify-center text-white text-[10px] font-bold gap-1">
                                      <Eye className="w-3.5 h-3.5" /> Lihat
                                    </div>
                                  </div>
                                  <div className="p-1.5 bg-white">
                                    <input
                                      type="text"
                                      value={photo.caption}
                                      onChange={(e) => {
                                        const updated = [...locationPhotos];
                                        updated[pIdx].caption = e.target.value;
                                        setLocationPhotos(updated);
                                      }}
                                      placeholder="Ket. foto..."
                                      className="w-full text-[10px] font-semibold text-slate-800 border-b border-transparent hover:border-slate-300 focus:border-blue-500 focus:outline-none py-0.5 bg-transparent truncate"
                                    />
                                    <div className="flex items-center justify-end mt-0.5">
                                      <button
                                        type="button"
                                        onClick={() => removeLocationPhoto(photo.id)}
                                        className="text-[9.5px] text-rose-500 hover:text-rose-700 font-bold hover:underline cursor-pointer"
                                      >
                                        Hapus
                                      </button>
                                    </div>
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Section 2: Tarif & Daya (Lama vs Baru) */}
                  <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
                    <div className="px-4 py-2 bg-slate-50/90 border-b border-slate-200 flex items-center justify-between">
                      <div className="flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-emerald-600"></span>
                        <h4 className="font-bold text-slate-800 text-xs tracking-wide">2. Spesifikasi Tarif & Daya</h4>
                      </div>
                      <span className="text-[10.5px] text-slate-400 font-medium">Lama vs Baru</span>
                    </div>

                    <div className="p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {/* Daya Baru */}
                      <div>
                        <label className="block font-semibold text-slate-700 text-xs mb-1">
                          Daya Baru (VA) <span className="text-rose-500">*</span>
                        </label>
                        <PowerTierSelect
                          value={dayaBaru}
                          onChange={(val) => {
                            setDayaBaru(val);
                            setDaya(val);
                          }}
                          placeholder="-- Pilih Tangga Daya Baru --"
                          title="Pilih Tangga Daya Baru (PLN)"
                        />
                      </div>

                      {/* Tarif Baru */}
                      <div>
                        <label className="block font-semibold text-slate-700 text-xs mb-1">
                          Tarif Baru <span className="text-rose-500">*</span>
                        </label>
                        <input
                          type="text"
                          value={tarifBaru}
                          onChange={(e) => {
                            setTarifBaru(e.target.value);
                            setTarif(e.target.value);
                          }}
                          placeholder="Contoh: R1T"
                          className="w-full px-3 py-1.5 border border-slate-300 rounded-lg text-xs font-semibold text-slate-900 bg-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition"
                        />
                      </div>

                      {/* Daya Lama */}
                      <div>
                        <label className="block font-semibold text-slate-700 text-xs mb-1">
                          Daya Lama (VA) <span className="text-[10px] text-slate-400 font-normal">(opsional jika perubahan daya)</span>
                        </label>
                        <PowerTierSelect
                          value={dayaLama}
                          onChange={setDayaLama}
                          placeholder="Kosongkan jika Pasang Baru"
                          allowClear
                          title="Pilih Tangga Daya Lama (Opsional)"
                        />
                      </div>

                      {/* Tarif Lama */}
                      <div>
                        <label className="block font-semibold text-slate-700 text-xs mb-1">
                          Tarif Lama <span className="text-[10px] text-slate-400 font-normal">(opsional jika perubahan daya)</span>
                        </label>
                        <input
                          type="text"
                          value={tarifLama}
                          onChange={(e) => setTarifLama(e.target.value)}
                          placeholder="Kosongkan jika Pasang Baru"
                          className="w-full px-3 py-1.5 border border-slate-300 rounded-lg text-xs font-semibold text-slate-900 bg-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition"
                        />
                      </div>
                    </div>

                    {/* Rekomendasi Otomatis Pembatas Daya, APP & Faktor Kali */}
                    {(() => {
                      const dayaVA = parseDayaVA(dayaBaru);
                      const spec = lookupPowerLimiterSpec(dayaVA);
                      if (!spec) return null;
                      const { entry, isExactMatch } = spec;
                      return (
                        <div
                          className={`mx-3.5 mb-3.5 p-3 rounded-xl border text-xs ${
                            entry.deprecated
                              ? 'bg-rose-50 border-rose-300 text-rose-900'
                              : 'bg-sky-50/70 border-sky-200 text-slate-800'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                            <span className="font-bold text-[11.5px] flex items-center gap-1.5">
                              <Zap className={`w-3.5 h-3.5 ${entry.deprecated ? 'text-rose-600' : 'text-sky-600'}`} />
                              Spesifikasi Pembatas Daya &amp; APP ({entry.groupLabel})
                            </span>
                            {!isExactMatch && (
                              <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-semibold">
                                Acuan daya terdekat: {entry.dayaLabel}
                              </span>
                            )}
                          </div>

                          {entry.deprecated && (
                            <div className="mb-2 px-2.5 py-1.5 rounded-lg bg-rose-100 border border-rose-300 text-rose-800 font-bold text-[11px]">
                              ⚠ {entry.note || 'Daya 1P 7.700 VA sudah tidak digunakan lagi.'}
                            </div>
                          )}

                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                            <div className="bg-white/90 rounded-lg px-2.5 py-1.5 border border-slate-200/80">
                              <div className="text-[10px] text-slate-400 font-medium">Pembatas Daya</div>
                              <div className="font-bold text-slate-900">{entry.breakerLabel}</div>
                            </div>
                            <div className="bg-white/90 rounded-lg px-2.5 py-1.5 border border-slate-200/80">
                              <div className="text-[10px] text-slate-400 font-medium">kWh Meter</div>
                              <div className="font-bold text-slate-900">{entry.kwhMeter}</div>
                            </div>
                            <div className="bg-white/90 rounded-lg px-2.5 py-1.5 border border-slate-200/80">
                              <div className="text-[10px] text-slate-400 font-medium">CT / PT</div>
                              <div className="font-bold text-slate-900">
                                {entry.ctRatio ? `${entry.ctRatio}${entry.ptRatio ? ` • PT ${entry.ptRatio}` : ''}` : 'Langsung (Tanpa CT)'}
                              </div>
                            </div>
                            <div className="bg-white/90 rounded-lg px-2.5 py-1.5 border border-slate-200/80">
                              <div className="text-[10px] text-slate-400 font-medium">Faktor Kali</div>
                              <div className="font-bold text-slate-900 font-mono">{entry.faktorKali.toLocaleString('id-ID')}x</div>
                            </div>
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                </div>
              )}

              {/* STEP 2: Data Teknis */}
              {step === 2 && (
                <div className="space-y-3 text-xs">
                  {/* Notice Banner */}
                  <div className="p-2.5 bg-blue-50/80 border border-blue-200/80 rounded-xl text-blue-900 text-xs flex items-center gap-2 shadow-2xs">
                    <span className="p-1 rounded-lg bg-blue-600 text-white shadow-2xs shrink-0">
                      <Wrench className="w-3.5 h-3.5" />
                    </span>
                    <span className="leading-snug text-[11.5px]">
                      <b>Data Teknis Jaringan & Distribusi:</b> Masukkan data gardu induk, penyulang, gardu, perluasan jaringan, mutasi trafo, dan gardu beton sesuai kebutuhan survey lapangan PLN.
                    </span>
                  </div>

                  {/* Section 1: Data Gardu Induk & Penyulang */}
                  <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
                    <div className="px-4 py-2 bg-slate-50/90 border-b border-slate-200 flex items-center justify-between">
                      <div className="flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-blue-600"></span>
                        <h4 className="font-bold text-slate-800 text-xs tracking-wide">1. Gardu Induk & Titik Pasok</h4>
                      </div>
                      <span className="text-[10.5px] text-slate-400 font-medium">Wajib diisi</span>
                    </div>

                    <div className="p-3.5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                      {/* Gardu Induk */}
                      <div>
                        <label className="block font-semibold text-slate-700 text-xs mb-1">
                          Gardu Induk <span className="text-rose-500">*</span>
                        </label>
                        <input
                          type="text"
                          value={garduInduk}
                          onChange={(e) => setGarduInduk(e.target.value)}
                          placeholder="Contoh: RANGKASBITUNG BARU"
                          className="w-full px-3 py-2.5 sm:py-1.5 border border-slate-300 rounded-xl sm:rounded-lg text-xs font-semibold text-slate-900 bg-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition"
                        />
                      </div>

                      {/* Penyulang */}
                      <div>
                        <label className="block font-semibold text-slate-700 text-xs mb-1">
                          Penyulang <span className="text-rose-500">*</span>
                        </label>
                        <select
                          value={penyulang}
                          onChange={(e) => setPenyulang(e.target.value)}
                          className="w-full px-3 py-2.5 sm:py-1.5 border border-slate-300 rounded-xl sm:rounded-lg text-xs font-semibold text-slate-900 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 cursor-pointer transition"
                        >
                          <option value="">-- Pilih Penyulang --</option>
                          {penyulang && !activePenyulangs.some((p) => p.name === penyulang) && (
                            <option value={penyulang}>{penyulang} (Non-Master / Legacy)</option>
                          )}
                          {activePenyulangs.map((p) => (
                            <option key={p.id} value={p.name}>
                              {p.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      {/* Gardu */}
                      <div>
                        <label className="block font-semibold text-slate-700 text-xs mb-1">
                          Gardu Distribusi <span className="text-rose-500">*</span>
                        </label>
                        <input
                          type="text"
                          value={gardu}
                          onChange={(e) => setGardu(e.target.value)}
                          placeholder="Contoh: MAJA045"
                          className="w-full px-3 py-2.5 sm:py-1.5 border border-slate-300 rounded-xl sm:rounded-lg text-xs font-semibold text-slate-900 bg-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 font-mono transition"
                        />
                      </div>

                      {/* ULP */}
                      <div>
                        <label className="block font-semibold text-slate-700 text-xs mb-1">
                          Unit Layanan Pelanggan (ULP) <span className="text-rose-500">*</span>
                        </label>
                        <select
                          value={ulp}
                          onChange={(e) => setUlp(e.target.value)}
                          className="w-full px-3 py-2.5 sm:py-1.5 border border-slate-300 rounded-xl sm:rounded-lg text-xs font-semibold text-slate-900 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 cursor-pointer transition"
                        >
                          <option value="">-- Pilih ULP --</option>
                          {ulp && !activeUlps.some((u) => u.name === ulp) && (
                            <option value={ulp}>{ulp} (Non-Master / Legacy)</option>
                          )}
                          {activeUlps.map((u) => (
                            <option key={u.id} value={u.name}>
                              {u.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  </div>

                  {/* Section 2: Spesifikasi Distribusi & Perluasan Jaringan */}
                  <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xs">
                    <div className="px-4 py-2 bg-slate-50/90 border-b border-slate-200 flex items-center justify-between">
                      <div className="flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-emerald-600"></span>
                        <h4 className="font-bold text-slate-800 text-xs tracking-wide">2. Spesifikasi Gardu & Jaringan</h4>
                      </div>
                      <span className="text-[10.5px] text-slate-400 font-medium">Konstruksi Distribusi</span>
                    </div>

                    <div className="p-3.5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
                      {/* Perluasan JTM */}
                      <div>
                        <label className="block font-semibold text-slate-700 text-xs mb-1">
                          Perluasan JTM
                        </label>
                        <select
                          value={perluasanJTM}
                          onChange={(e) => setPerluasanJTM(e.target.value)}
                          className="w-full px-3 py-2.5 sm:py-1.5 border border-slate-300 rounded-xl sm:rounded-lg text-xs font-semibold text-slate-900 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 cursor-pointer transition"
                        >
                          <option value="">— Tidak Ada —</option>
                          <option value="SUTM">SUTM (Saluran Udara)</option>
                          <option value="SKUTM (MVTIC)">SKUTM (MVTIC)</option>
                          <option value="SKTM">SKTM (Kabel Tanah)</option>
                          {perluasanJTM && !['SUTM', 'SKUTM (MVTIC)', 'SKTM'].includes(perluasanJTM) && (
                            <option value={perluasanJTM}>{perluasanJTM}</option>
                          )}
                        </select>
                      </div>

                      {/* Tipe Pembangunan Gardu */}
                      <div>
                        <label className="block font-semibold text-slate-700 text-xs mb-1">
                          Pembangunan Gardu
                        </label>
                        <select
                          value={tipeGardu}
                          onChange={(e) => setTipeGardu(e.target.value)}
                          className="w-full px-3 py-2.5 sm:py-1.5 border border-slate-300 rounded-xl sm:rounded-lg text-xs font-semibold text-slate-900 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 cursor-pointer transition"
                        >
                          <option value="">— Tidak Ada —</option>
                          <option value="Gardu Cantol Distribusi">Gardu Cantol Distribusi</option>
                          <option value="Gardu Cantol Khusus">Gardu Cantol Khusus</option>
                          <option value="Gardu Portal Distribusi">Gardu Portal Distribusi</option>
                          <option value="Gardu Portal Khusus">Gardu Portal Khusus</option>
                          <option value="Gardu Portal RMU">Gardu Portal RMU</option>
                          <option value="Gardu Beton">Gardu Beton</option>
                        </select>
                      </div>

                      {/* Kapasitas Trafo */}
                      <div>
                        <label className="block font-semibold text-slate-700 text-xs mb-1">
                          Kapasitas Trafo
                        </label>
                        <select
                          value={kapasitasTrafo}
                          onChange={(e) => setKapasitasTrafo(e.target.value)}
                          className="w-full px-3 py-2.5 sm:py-1.5 border border-slate-300 rounded-xl sm:rounded-lg text-xs font-semibold text-slate-900 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 cursor-pointer font-mono transition"
                        >
                          <option value="">— Tidak Ada —</option>
                          <option value="25 kVA">25 kVA</option>
                          <option value="50 kVA">50 kVA</option>
                          <option value="100 kVA">100 kVA</option>
                          <option value="160 kVA">160 kVA</option>
                          <option value="200 kVA">200 kVA</option>
                          <option value="250 kVA">250 kVA</option>
                          <option value="400 kVA">400 kVA</option>
                          <option value="630 kVA">630 kVA</option>
                        </select>
                      </div>

                      {/* Jumlah Kabel Naik */}
                      <div>
                        <label className="block font-semibold text-slate-700 text-xs mb-1">
                          Kabel Naik
                        </label>
                        <select
                          value={jumlahKabelNaik}
                          onChange={(e) => setJumlahKabelNaik(e.target.value)}
                          className="w-full px-3 py-2.5 sm:py-1.5 border border-slate-300 rounded-xl sm:rounded-lg text-xs font-semibold text-slate-900 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 cursor-pointer font-mono transition"
                        >
                          <option value="">— Tidak Ada —</option>
                          <option value="1">1 Jurusan</option>
                          <option value="2">2 Jurusan</option>
                          <option value="3">3 Jurusan</option>
                          <option value="4">4 Jurusan</option>
                        </select>
                      </div>

                      {/* Perluasan JTR */}
                      <div>
                        <label className="block font-semibold text-slate-700 text-xs mb-1">
                          Perluasan JTR
                        </label>
                        <select
                          value={perluasanJTR}
                          onChange={(e) => setPerluasanJTR(e.target.value)}
                          className="w-full px-3 py-2.5 sm:py-1.5 border border-slate-300 rounded-xl sm:rounded-lg text-xs font-semibold text-slate-900 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 cursor-pointer transition"
                        >
                          <option value="">— Tidak Ada —</option>
                          <option value="SKUTR">SKUTR (Kabel Udara)</option>
                          <option value="SUTR">SUTR (Saluran Udara)</option>
                          <option value="SKTR">SKTR (Kabel Tanah)</option>
                          {perluasanJTR && !['SKUTR', 'SUTR', 'SKTR'].includes(perluasanJTR) && (
                            <option value={perluasanJTR}>{perluasanJTR}</option>
                          )}
                        </select>
                      </div>
                    </div>
                  </div>

                  {/* Section 3: Tambahan (Mutasi Trafo & Gardu Beton) */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {/* Mutasi Trafo Distribusi */}
                    <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xs flex flex-col">
                      <div className="px-4 py-2 bg-slate-50/90 border-b border-slate-200 flex items-center justify-between">
                        <div className="flex items-center gap-1.5">
                          <span className="w-2 h-2 rounded-full bg-amber-500"></span>
                          <h4 className="font-bold text-slate-800 text-xs tracking-wide">Mutasi Trafo Distribusi</h4>
                        </div>
                        <span className="text-[10px] text-slate-400">Opsional</span>
                      </div>

                      <div className="p-3 grid grid-cols-1 sm:grid-cols-2 gap-2.5 flex-1">
                        <div>
                          <label className="block font-semibold text-slate-700 text-[11px] mb-1">
                            Trafo Lama (Eksisting)
                          </label>
                          <select
                            value={trafoLama}
                            onChange={(e) => setTrafoLama(e.target.value)}
                            className="w-full px-2.5 py-2.5 sm:py-1.5 border border-slate-300 rounded-xl sm:rounded-lg text-xs font-semibold text-slate-900 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 cursor-pointer font-mono transition"
                          >
                            <option value="">— Tidak Ada —</option>
                            <option value="25 kVA">25 kVA</option>
                            <option value="50 kVA">50 kVA</option>
                            <option value="100 kVA">100 kVA</option>
                            <option value="160 kVA">160 kVA</option>
                            <option value="200 kVA">200 kVA</option>
                            <option value="250 kVA">250 kVA</option>
                            <option value="315 kVA">315 kVA</option>
                            <option value="400 kVA">400 kVA</option>
                            <option value="630 kVA">630 kVA</option>
                          </select>
                        </div>

                        <div>
                          <label className="block font-semibold text-slate-700 text-[11px] mb-1">
                            Trafo Baru (Pengganti)
                          </label>
                          <select
                            value={trafoBaru}
                            onChange={(e) => setTrafoBaru(e.target.value)}
                            className="w-full px-2.5 py-2.5 sm:py-1.5 border border-slate-300 rounded-xl sm:rounded-lg text-xs font-semibold text-slate-900 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 cursor-pointer font-mono transition"
                          >
                            <option value="">— Tidak Ada —</option>
                            <option value="25 kVA">25 kVA</option>
                            <option value="50 kVA">50 kVA</option>
                            <option value="100 kVA">100 kVA</option>
                            <option value="160 kVA">160 kVA</option>
                            <option value="200 kVA">200 kVA</option>
                            <option value="250 kVA">250 kVA</option>
                            <option value="315 kVA">315 kVA</option>
                            <option value="400 kVA">400 kVA</option>
                            <option value="630 kVA">630 kVA</option>
                          </select>
                        </div>
                      </div>
                    </div>

                    {/* Gardu Beton Distribusi */}
                    <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xs flex flex-col">
                      <div className="px-4 py-2 bg-slate-50/90 border-b border-slate-200 flex items-center justify-between">
                        <div className="flex items-center gap-1.5">
                          <span className="w-2 h-2 rounded-full bg-purple-600"></span>
                          <h4 className="font-bold text-slate-800 text-xs tracking-wide">Gardu Beton Distribusi</h4>
                        </div>
                        <span className="text-[10px] text-slate-400">Opsional</span>
                      </div>

                      <div className="p-3 grid grid-cols-1 sm:grid-cols-2 gap-2.5 flex-1">
                        <div>
                          <label className="block font-semibold text-slate-700 text-[11px] mb-1">
                            Jenis Pekerjaan
                          </label>
                          <select
                            value={jenisPekerjaanGardu}
                            onChange={(e) => setJenisPekerjaanGardu(e.target.value)}
                            className="w-full px-2.5 py-2.5 sm:py-1.5 border border-slate-300 rounded-xl sm:rounded-lg text-xs font-semibold text-slate-900 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 cursor-pointer transition"
                          >
                            <option value="">— Tidak Ada —</option>
                            <option value="Pemasangan Instalasi Gardu">Pemasangan Instalasi</option>
                            <option value="Bongkar Pasang CT TM Gardu">Bongkar Pasang CT TM</option>
                          </select>
                        </div>

                        <div>
                          <label className="block font-semibold text-slate-700 text-[11px] mb-1">
                            Jumlah Kubikel LBS
                          </label>
                          <select
                            value={jumlahKubikelLBS}
                            onChange={(e) => setJumlahKubikelLBS(e.target.value)}
                            className="w-full px-2.5 py-2.5 sm:py-1.5 border border-slate-300 rounded-xl sm:rounded-lg text-xs font-semibold text-slate-900 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 cursor-pointer font-mono transition"
                          >
                            <option value="">— Tidak Ada —</option>
                            <option value="1">1 Unit</option>
                            <option value="2">2 Unit</option>
                            <option value="3">3 Unit</option>
                            <option value="4">4 Unit</option>
                          </select>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* STEP 3: Survey Konstruksi JTM (Tegangan Menengah) */}
              {step === 3 && (
                <div className="space-y-4 text-xs">
                  {/* Notice Banner */}
                  <div className="p-3 sm:p-3.5 bg-blue-50/80 border border-blue-200/80 rounded-xl text-blue-900 text-xs leading-relaxed flex flex-col sm:flex-row sm:items-center justify-between gap-2 shadow-2xs">
                    <div className="flex items-start sm:items-center gap-2.5">
                      <span className="p-1.5 rounded-lg bg-blue-600 text-white shadow-2xs shrink-0">
                        <Zap className="w-4 h-4" />
                      </span>
                      <span>
                        <b>Survey Konstruksi JTM (Jaringan Tegangan Menengah):</b> Tentukan tipe jaringan JTM, spesifikasi tiang, konstruksi standar TM, dan panjang konduktor (meter).
                      </span>
                    </div>
                    <span className="self-start sm:self-auto font-bold text-[11px] px-2.5 py-1 bg-white text-blue-700 rounded-lg border border-blue-200 shadow-2xs font-mono shrink-0">
                      {tmPoles.length} Tiang TM
                    </span>
                  </div>

                  {/* Pilihan Sub-Tab Tipe Jaringan JTM: SUTM | SKTM | SKUTM (MVTIC) */}
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-1.5 p-1 bg-slate-100 rounded-xl border border-slate-200/90 shadow-2xs">
                    <button
                      type="button"
                      onClick={() => setJtmTypeTab('SUTM')}
                      className={`flex-1 py-2 px-3 rounded-lg font-bold text-xs transition flex items-center justify-center gap-2 cursor-pointer ${
                        jtmTypeTab === 'SUTM'
                          ? 'bg-white text-blue-700 shadow-xs border border-blue-200'
                          : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
                      }`}
                    >
                      <span>SUTM (Saluran Udara)</span>
                      <span className={`text-[9.5px] px-1.5 py-0.2 rounded-full font-bold border ${
                        jtmTypeTab === 'SUTM'
                          ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                          : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      }`}>
                        ● Aktif Digunakan
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setJtmTypeTab('SKTM')}
                      className={`flex-1 py-2 px-3 rounded-lg font-bold text-xs transition flex items-center justify-center gap-2 cursor-pointer ${
                        jtmTypeTab === 'SKTM'
                          ? 'bg-white text-blue-700 shadow-xs border border-blue-200'
                          : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
                      }`}
                    >
                      <span>SKTM (Kabel Bawah Tanah)</span>
                      <span className="text-[9.5px] px-1.5 py-0.2 rounded-full bg-slate-200 text-slate-600 font-medium">
                        Belum Digunakan
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setJtmTypeTab('SKUTM')}
                      className={`flex-1 py-2 px-3 rounded-lg font-bold text-xs transition flex items-center justify-center gap-2 cursor-pointer ${
                        jtmTypeTab === 'SKUTM'
                          ? 'bg-white text-blue-700 shadow-xs border border-blue-200'
                          : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
                      }`}
                    >
                      <span>SKUTM (MVTIC)</span>
                      <span className="text-[9.5px] px-1.5 py-0.2 rounded-full bg-slate-200 text-slate-600 font-medium">
                        Belum Digunakan
                      </span>
                    </button>
                  </div>

                  {/* KONTEN BERDASARKAN SUB-TAB JTM */}
                  {jtmTypeTab === 'SUTM' ? (
                    <>
                      {/* Tabular Form Container for TM Poles */}
                      <div className="border border-slate-200/90 rounded-2xl overflow-hidden bg-white shadow-2xs">
                        {tmPoles.length > 0 ? (
                          <>
                            {/* MOBILE CARD VIEW (JTM) */}
                            <div className="md:hidden divide-y divide-slate-200">
                              {tmPoles.map((p, idx) => (
                                <div key={p.id || idx} className="p-3.5 space-y-2.5 bg-white">
                                  <div className="flex items-center justify-between gap-2">
                                    <div className="flex items-center gap-2 min-w-0">
                                      <span className="px-2 py-0.5 rounded-lg bg-blue-50 text-blue-700 border border-blue-200 font-bold text-[11px]">
                                        Tiang TM #{idx + 1}
                                      </span>
                                      {p.poleType === 'Tanpa Tiang' && countAutoMatrixPoles(p) === 0 && (
                                        <span className="text-[10px] text-slate-700 bg-slate-100 px-2 py-0.5 rounded font-medium border border-slate-300">
                                          Eksisting
                                        </span>
                                      )}
                                      {countAutoMatrixPoles(p) > 0 && (
                                        <span className="text-[10px] text-blue-700 bg-blue-50 px-2 py-0.5 rounded font-medium border border-blue-200 truncate">
                                          Auto {countAutoMatrixPoles(p)} btg
                                        </span>
                                      )}
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => removePoleRow(idx, 'JTM')}
                                      className="px-2.5 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200 rounded-lg text-[11px] font-bold transition cursor-pointer shrink-0"
                                    >
                                      Hapus
                                    </button>
                                  </div>

                                  <div className="grid grid-cols-1 gap-2">
                                    <div>
                                      <label className="block text-[10.5px] font-bold text-slate-600 mb-1">
                                        {constructionRules?.jtm?.tiangLabel || 'Tiang'}
                                      </label>
                                      <select
                                        value={p.poleType ?? ''}
                                        onChange={(e) => {
                                          const val = e.target.value;
                                          const updated = [...tmPoles];
                                          updated[idx].poleType = val;
                                          updated[idx].std = val && val !== 'Tanpa Tiang' ? `Tiang ${val}` : '';
                                          updated[idx].poleStatus = val === 'Tanpa Tiang' ? 'EXISTING' : 'RENCANA';
                                          setTmPoles(updated);
                                        }}
                                        className={`w-full p-2.5 border border-slate-300 rounded-xl text-xs bg-white focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition font-medium ${
                                          !p.poleType ? 'text-slate-400' : 'text-slate-900'
                                        }`}
                                      >
                                        <option value="">— Pilih Tiang —</option>
                                        <option value="Tanpa Tiang">— Tanpa Tiang (Tiang Eksisting) —</option>
                                        <optgroup label="Tiang Beton TM (Standar Konstruksi)">
                                          {(constructionRules?.jtm?.tiangList || ['12/200', '12/350']).map((t) => (
                                            <option key={t} value={t}>{t}</option>
                                          ))}
                                        </optgroup>
                                        {p.poleType &&
                                          p.poleType !== 'Tanpa Tiang' &&
                                          !(constructionRules?.jtm?.tiangList || ['12/200', '12/350']).includes(p.poleType) && (
                                            <option value={p.poleType}>{p.poleType}</option>
                                          )}
                                      </select>
                                    </div>

                                    <div className="grid grid-cols-5 gap-2">
                                      <div className="col-span-3">
                                        <label className="block text-[10.5px] font-bold text-slate-600 mb-1">
                                          {constructionRules?.jtm?.konstruksiLabel || 'Konstruksi TM'}
                                        </label>
                                        <select
                                          value={p.tmConstruction ?? ''}
                                          onChange={(e) => {
                                            const nextConst = e.target.value;
                                            const prevIsNonLine = NON_LINE_TM_CONSTRUCTIONS.has(normalizeConstKey(p.tmConstruction));
                                            const nextIsNonLine = NON_LINE_TM_CONSTRUCTIONS.has(normalizeConstKey(nextConst));
                                            const updated = [...tmPoles];
                                            updated[idx] = { ...updated[idx], tmConstruction: nextConst };
                                            if (nextIsNonLine) {
                                              updated[idx].poleType = 'Tanpa Tiang';
                                              updated[idx].std = '';
                                              updated[idx].poleStatus = 'EXISTING';
                                              updated[idx].conductorLength = 0;
                                              updated[idx].a3cs = '0 m';
                                            } else if (prevIsNonLine) {
                                              updated[idx].poleType = '';
                                              updated[idx].std = '';
                                              updated[idx].poleStatus = 'RENCANA';
                                              updated[idx].conductorLength = undefined;
                                              updated[idx].a3cs = '';
                                            }
                                            setTmPoles(updated);
                                          }}
                                          className={`w-full p-2.5 border border-slate-300 rounded-xl text-xs bg-white focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition font-medium ${
                                            !p.tmConstruction ? 'text-slate-400' : 'text-slate-900'
                                          }`}
                                        >
                                          <option value="">— Pilih —</option>
                                          {(constructionRules?.jtm?.konstruksiList || [
                                            'TM - 1B', 'TM - 2B', 'TM - 3B', 'TM - 4B', 'TM - 5B', 'TM - 6B',
                                            'TM - 7B', 'TM - 8B', 'TM - 9B', 'TM - 10B', 'TM - 11B', 'TM - 12B',
                                            'TM - 13B', 'TM - 14B',
                                            'GARDU CANTOL DISTRIBUSI', 'GARDU CANTOL KHUSUS',
                                            'GARDU PORTAL DISTRIBUSI', 'GARDU PORTAL KHUSUS',
                                            'GARDU PORTAL RMU', 'GARDU BETON',
                                            'STAYSET', 'KONTRAMASK', 'CO AFTAK'
                                          ]).map((k) => (
                                            <option key={k} value={k}>{k}</option>
                                          ))}
                                          {p.tmConstruction &&
                                            !(constructionRules?.jtm?.konstruksiList || []).includes(p.tmConstruction) && (
                                              <option value={p.tmConstruction}>{p.tmConstruction}</option>
                                            )}
                                        </select>
                                      </div>

                                      <div className="col-span-2">
                                        <label className="block text-[10.5px] font-bold text-slate-600 mb-1 truncate">
                                          {constructionRules?.jtm?.conductorLabel || 'Konduktor (m)'}
                                        </label>
                                        <div className="relative flex items-center">
                                          <input
                                            type="number"
                                            inputMode="decimal"
                                            min="0"
                                            value={
                                              p.conductorLength !== undefined
                                                ? p.conductorLength
                                                : p.a3cs && !/x/i.test(p.a3cs)
                                                ? parseFloat(p.a3cs) || ''
                                                : ''
                                            }
                                            onChange={(e) => {
                                              const raw = e.target.value;
                                              const updated = [...tmPoles];
                                              if (raw === '') {
                                                updated[idx].conductorLength = undefined;
                                                updated[idx].a3cs = '';
                                              } else {
                                                const val = Math.max(0, parseFloat(raw) || 0);
                                                updated[idx].conductorLength = val;
                                                updated[idx].a3cs = `${val} m`;
                                              }
                                              setTmPoles(updated);
                                            }}
                                            className="w-full p-2.5 pr-7 border border-slate-300 rounded-xl text-xs text-center font-mono font-bold text-blue-700 bg-white focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition placeholder:font-normal placeholder:text-slate-400"
                                            placeholder="0"
                                          />
                                          <span className="absolute right-2.5 text-[11px] font-bold text-slate-400 pointer-events-none">m</span>
                                        </div>
                                      </div>
                                    </div>

                                    <div>
                                      <label className="block text-[10.5px] font-bold text-slate-600 mb-1">
                                        Koordinat GPS (Lat, Long)
                                      </label>
                                      <div className="flex items-center gap-1.5">
                                        <input
                                          type="text"
                                          placeholder="-6.xxxxxx, 106.xxxxxx"
                                          value={p.coordStr}
                                          onChange={(e) => {
                                            const updated = [...tmPoles];
                                            updated[idx].coordStr = e.target.value;
                                            const val = e.target.value.trim();
                                            const parts = val.includes(',') ? val.split(',') : val.split(/\s+/);
                                            if (parts.length >= 2) {
                                              const lat = parseFloat(parts[0].trim());
                                              const lng = parseFloat(parts[1].trim());
                                              updated[idx].lat = isNaN(lat) ? null : lat;
                                              updated[idx].lng = isNaN(lng) ? null : lng;
                                            } else if (val === '') {
                                              updated[idx].lat = null;
                                              updated[idx].lng = null;
                                            }
                                            setTmPoles(updated);
                                          }}
                                          className="flex-1 p-2.5 border border-slate-300 rounded-xl text-xs font-mono font-medium bg-white focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition"
                                        />
                                        <button
                                          type="button"
                                          onClick={() => handleGpsCurrentLocation(idx, 'JTM')}
                                          className="px-3.5 py-2.5 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-xl text-xs font-bold transition flex items-center gap-1 shrink-0 shadow-2xs cursor-pointer"
                                        >
                                          <span>📍</span>
                                          <span>GPS</span>
                                        </button>
                                      </div>
                                    </div>
                                  </div>
                                </div>
                              ))}
                            </div>

                            {/* DESKTOP TABLE VIEW (JTM) */}
                            <div className="hidden md:block overflow-x-auto">
                            <table className="w-full text-left text-xs border-collapse">
                              <thead className="bg-[#f8fafc] border-b border-slate-200 text-slate-700 font-bold text-[11px]">
                                <tr className="divide-x divide-slate-200">
                                  <th className="py-3.5 px-3 w-[26%]">{constructionRules?.jtm?.tiangLabel || 'Tiang'}</th>
                                  <th className="py-3.5 px-3 w-[34%]">{constructionRules?.jtm?.konstruksiLabel || 'Konstruksi TM (Standar)'}</th>
                                  <th className="py-3.5 px-3 w-[16%] text-center">{constructionRules?.jtm?.conductorLabel || 'Panjang Konduktor (m)'}</th>
                                  <th className="py-3.5 px-3 w-[18%]">Koordinat GPS (Lat, Long)</th>
                                  <th className="py-3.5 px-2 w-[6%] text-center">Aksi</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-200">
                                {tmPoles.map((p, idx) => (
                                  <tr key={p.id || idx} className="hover:bg-slate-50/60 transition-colors divide-x divide-slate-200">
                                    {/* 1. Input Tiang */}
                                    <td className="py-3 px-3">
                                      <select
                                        value={p.poleType ?? ''}
                                        onChange={(e) => {
                                          const val = e.target.value;
                                          const updated = [...tmPoles];
                                          updated[idx].poleType = val;
                                          updated[idx].std = val && val !== 'Tanpa Tiang' ? `Tiang ${val}` : '';
                                          // Logika otomatis PLN: Tanpa Tiang = Tiang Existing, Ukuran Tiang = Rencana Baru
                                          updated[idx].poleStatus = val === 'Tanpa Tiang' ? 'EXISTING' : 'RENCANA';
                                          setTmPoles(updated);
                                        }}
                                        className={`w-full p-2 border border-slate-200 rounded-xl text-xs bg-white focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition font-medium ${
                                          !p.poleType ? 'text-slate-400' : 'text-slate-900'
                                        }`}
                                      >
                                        <option value="">— Pilih Tiang —</option>
                                        <option value="Tanpa Tiang">— Tanpa Tiang (Tiang Eksisting / Tidak Tambah Tiang) —</option>
                                        <optgroup label="Tiang Beton TM (Standar Konstruksi)">
                                          {(constructionRules?.jtm?.tiangList || ['12/200', '12/350']).map((t) => (
                                            <option key={t} value={t}>{t}</option>
                                          ))}
                                        </optgroup>
                                        {p.poleType &&
                                          p.poleType !== 'Tanpa Tiang' &&
                                          !(constructionRules?.jtm?.tiangList || ['12/200', '12/350']).includes(p.poleType) && (
                                            <option value={p.poleType}>{p.poleType}</option>
                                          )}
                                      </select>
                                      {p.poleType === 'Tanpa Tiang' && countAutoMatrixPoles(p) === 0 && (
                                        <span className="text-[10px] text-slate-700 bg-slate-100 px-2 py-0.5 rounded font-medium mt-1 inline-block border border-slate-300">
                                          ⚫ Tiang Eksisting
                                        </span>
                                      )}
                                      {countAutoMatrixPoles(p) > 0 && (
                                        <span className="text-[10px] text-blue-700 bg-blue-50 px-2 py-0.5 rounded font-medium mt-1 inline-block border border-blue-200">
                                          ⚡ {(p.tmConstruction || '').toUpperCase().includes('KONTRAMASK')
                                            ? `Otomatis ${countAutoMatrixPoles(p)} btg Tiang 9/200 Kontramask`
                                            : `Otomatis ${countAutoMatrixPoles(p)} btg Tiang 12/350 Gardu`}
                                        </span>
                                      )}
                                    </td>

                                    {/* 2. Input Konstruksi TM */}
                                    <td className="py-3 px-3">
                                      <select
                                        value={p.tmConstruction ?? ''}
                                        onChange={(e) => {
                                          const nextConst = e.target.value;
                                          const prevIsNonLine = NON_LINE_TM_CONSTRUCTIONS.has(normalizeConstKey(p.tmConstruction));
                                          const nextIsNonLine = NON_LINE_TM_CONSTRUCTIONS.has(normalizeConstKey(nextConst));
                                          const updated = [...tmPoles];
                                          updated[idx] = {
                                            ...updated[idx],
                                            tmConstruction: nextConst,
                                          };
                                          if (nextIsNonLine) {
                                            updated[idx].poleType = 'Tanpa Tiang';
                                            updated[idx].std = '';
                                            updated[idx].poleStatus = 'EXISTING';
                                            updated[idx].conductorLength = 0;
                                            updated[idx].a3cs = '0 m';
                                          } else if (prevIsNonLine) {
                                            updated[idx].poleType = '';
                                            updated[idx].std = '';
                                            updated[idx].poleStatus = 'RENCANA';
                                            updated[idx].conductorLength = undefined;
                                            updated[idx].a3cs = '';
                                          }
                                          setTmPoles(updated);
                                        }}
                                        className={`w-full p-2 border border-slate-200 rounded-xl text-xs bg-white focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition font-medium ${
                                          !p.tmConstruction ? 'text-slate-400' : 'text-slate-900'
                                        }`}
                                      >
                                        <option value="">— Pilih Konstruksi TM —</option>
                                        {(constructionRules?.jtm?.konstruksiList || [
                                          'TM - 1B', 'TM - 2B', 'TM - 3B', 'TM - 4B', 'TM - 5B', 'TM - 6B',
                                          'TM - 7B', 'TM - 8B', 'TM - 9B', 'TM - 10B', 'TM - 11B', 'TM - 12B',
                                          'TM - 13B', 'TM - 14B',
                                          'GARDU CANTOL DISTRIBUSI', 'GARDU CANTOL KHUSUS',
                                          'GARDU PORTAL DISTRIBUSI', 'GARDU PORTAL KHUSUS',
                                          'GARDU PORTAL RMU', 'GARDU BETON',
                                          'STAYSET', 'KONTRAMASK', 'CO AFTAK'
                                        ]).map((k) => (
                                          <option key={k} value={k}>{k}</option>
                                        ))}
                                        {p.tmConstruction &&
                                          !(constructionRules?.jtm?.konstruksiList || []).includes(p.tmConstruction) && (
                                            <option value={p.tmConstruction}>{p.tmConstruction}</option>
                                          )}
                                      </select>
                                    </td>

                                    {/* 3. Input A3CS (meter) */}
                                    <td className="py-3 px-3">
                                      <div className="relative flex items-center">
                                        <input
                                          type="number"
                                          min="0"
                                          value={
                                            p.conductorLength !== undefined
                                              ? p.conductorLength
                                              : p.a3cs && !/x/i.test(p.a3cs)
                                              ? parseFloat(p.a3cs) || ''
                                              : ''
                                          }
                                          onChange={(e) => {
                                            const raw = e.target.value;
                                            const updated = [...tmPoles];
                                            if (raw === '') {
                                              updated[idx].conductorLength = undefined;
                                              updated[idx].a3cs = '';
                                            } else {
                                              const val = Math.max(0, parseFloat(raw) || 0);
                                              updated[idx].conductorLength = val;
                                              updated[idx].a3cs = `${val} m`;
                                            }
                                            setTmPoles(updated);
                                          }}
                                          className="w-full p-2 pr-7 border border-slate-200 rounded-xl text-xs text-center font-mono font-bold text-blue-700 bg-white focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition placeholder:font-normal placeholder:text-slate-400"
                                          placeholder="0"
                                        />
                                        <span className="absolute right-2.5 text-[11px] font-bold text-slate-400 pointer-events-none">m</span>
                                      </div>
                                    </td>

                                    {/* 4. Koordinat (Lat, Long) & Tombol GPS */}
                                    <td className="py-3 px-3">
                                      <div className="flex items-center gap-1.5">
                                        <input
                                          type="text"
                                          placeholder="-6.xxxxxx, 106.xxxxxx"
                                          value={p.coordStr}
                                          onChange={(e) => {
                                            const updated = [...tmPoles];
                                            updated[idx].coordStr = e.target.value;
                                            const val = e.target.value.trim();
                                            const parts = val.includes(',') ? val.split(',') : val.split(/\s+/);
                                            if (parts.length >= 2) {
                                              const lat = parseFloat(parts[0].trim());
                                              const lng = parseFloat(parts[1].trim());
                                              updated[idx].lat = isNaN(lat) ? null : lat;
                                              updated[idx].lng = isNaN(lng) ? null : lng;
                                            } else if (val === '') {
                                              updated[idx].lat = null;
                                              updated[idx].lng = null;
                                            }
                                            setTmPoles(updated);
                                          }}
                                          className="flex-1 p-2 border border-slate-200 rounded-xl text-xs font-mono font-medium bg-white focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition"
                                        />
                                        <button
                                          type="button"
                                          onClick={() => {
                                            handleGpsCurrentLocation(idx, 'JTM');
                                          }}
                                          className="px-2.5 py-2 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-xl text-xs font-bold transition flex items-center gap-1 shrink-0 shadow-2xs cursor-pointer"
                                          title="Ambil titik GPS real-time saat ini"
                                        >
                                          <span>📍</span>
                                          <span>GPS</span>
                                        </button>
                                      </div>
                                    </td>

                                    {/* 5. Tombol Hapus */}
                                    <td className="py-3 px-2 text-center">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          removePoleRow(idx, 'JTM');
                                        }}
                                        className="px-2.5 py-1.5 bg-slate-100 hover:bg-rose-50 hover:text-rose-600 text-slate-700 border border-slate-200 rounded-xl text-xs font-semibold transition cursor-pointer"
                                      >
                                        Hapus
                                      </button>
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                            </div>
                          </>
                        ) : (
                          <div className="p-8 text-center bg-slate-50/50">
                            <div className="w-12 h-12 rounded-2xl bg-blue-50 border border-blue-200 text-blue-600 flex items-center justify-center mx-auto mb-3">
                              <Zap className="w-6 h-6" />
                            </div>
                            <h4 className="font-bold text-slate-800 text-xs mb-1">Belum Ada Tiang JTM yang Ditambahkan</h4>
                            <p className="text-[11px] text-slate-500 max-w-md mx-auto mb-4">
                              Jika survey ini hanya pekerjaan JTR (tanpa konstruksi JTM), Anda dapat mengosongkan bagian ini dan langsung lanjut ke tahap berikutnya.
                            </p>
                            <button
                              type="button"
                              onClick={() => {
                                addTmPoleRow();
                              }}
                              className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs rounded-xl shadow-xs inline-flex items-center gap-1.5 cursor-pointer transition"
                            >
                              <Plus className="w-4 h-4" />
                              <span>Tambah Baris Tiang JTM</span>
                            </button>
                          </div>
                        )}
                      </div>

                      {/* Tombol Tambah Baris TM */}
                      {tmPoles.length > 0 && (
                        <div className="pt-1">
                          <button
                            type="button"
                            onClick={() => {
                              addTmPoleRow();
                            }}
                            className="w-full sm:w-auto justify-center px-4 py-3 sm:py-2 bg-blue-50 hover:bg-blue-100 text-blue-700 font-bold text-xs rounded-xl border border-blue-200 transition flex items-center gap-1.5 shadow-2xs cursor-pointer"
                          >
                            <Plus className="w-4 h-4" />
                            <span>Tambah Baris Tiang JTM</span>
                          </button>
                        </div>
                      )}
                    </>
                  ) : jtmTypeTab === 'SKTM' ? (
                    <div className="p-8 text-center bg-white border border-slate-200 rounded-2xl shadow-2xs space-y-3">
                      <div className="w-12 h-12 rounded-2xl bg-amber-50 border border-amber-200 text-amber-600 flex items-center justify-center mx-auto">
                        <Layers className="w-6 h-6" />
                      </div>
                      <h4 className="font-bold text-slate-900 text-sm">
                        Konstruksi SKTM (Saluran Kabel Tegangan Menengah 20 kV Bawah Tanah)
                      </h4>
                      <p className="text-xs text-slate-500 max-w-lg mx-auto leading-relaxed">
                        Konstruksi SKTM menggunakan penanaman kabel tanah 20 kV (XLPE/Underground) langsung ditanam atau melalui ducting. Saat ini, <b>standar survey yang aktif digunakan di wilayah UP3 Banten Selatan adalah SUTM (Saluran Udara)</b>. Fitur isian teknis SKTM disiapkan untuk pengembangan proyek kabel tanah mendatang.
                      </p>
                      <div className="pt-2">
                        <button
                          type="button"
                          onClick={() => {
                            setJtmTypeTab('SUTM');
                            setPerluasanJTM('SUTM');
                          }}
                          className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs rounded-xl shadow-xs inline-flex items-center gap-1.5 cursor-pointer transition"
                        >
                          <Zap className="w-3.5 h-3.5" />
                          <span>Beralih ke Form SUTM (Aktif Digunakan)</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="p-8 text-center bg-white border border-slate-200 rounded-2xl shadow-2xs space-y-3">
                      <div className="w-12 h-12 rounded-2xl bg-amber-50 border border-amber-200 text-amber-600 flex items-center justify-center mx-auto">
                        <Layers className="w-6 h-6" />
                      </div>
                      <h4 className="font-bold text-slate-900 text-sm">
                        Konstruksi SKUTM (Saluran Kabel Udara Tegangan Menengah MVTIC)
                      </h4>
                      <p className="text-xs text-slate-500 max-w-lg mx-auto leading-relaxed">
                        Konstruksi SKUTM menggunakan kabel udara berisolasi penuh (MVTIC 3x150 mm²) untuk area khusus/padat pohon. Saat ini, <b>standar survey yang aktif digunakan di sistem adalah SUTM (Saluran Udara kawat A3CS)</b>.
                      </p>
                      <div className="pt-2">
                        <button
                          type="button"
                          onClick={() => {
                            setJtmTypeTab('SUTM');
                            setPerluasanJTM('SUTM');
                          }}
                          className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs rounded-xl shadow-xs inline-flex items-center gap-1.5 cursor-pointer transition"
                        >
                          <Zap className="w-3.5 h-3.5" />
                          <span>Beralih ke Form SUTM (Aktif Digunakan)</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* STEP 4: Survey Konstruksi JTR (Tegangan Rendah) */}
              {step === 4 && (
                <div className="space-y-4 text-xs">
                  {/* Notice Banner */}
                  <div className="p-3.5 bg-emerald-50/80 border border-emerald-200/80 rounded-xl text-emerald-900 text-xs leading-relaxed flex items-center justify-between shadow-2xs">
                    <div className="flex items-center gap-2.5">
                      <span className="p-1.5 rounded-lg bg-emerald-600 text-white shadow-2xs">
                        <Zap className="w-4 h-4" />
                      </span>
                      <span>
                        <b>Survey Konstruksi JTR (Jaringan Tegangan Rendah):</b> Tentukan spesifikasi tiang, konstruksi standar TR, panjang kabel JTR 70 (meter), dan koordinat GPS.
                      </span>
                    </div>
                    <span className="font-bold text-[11px] px-2.5 py-1 bg-white text-emerald-700 rounded-lg border border-emerald-200 shadow-2xs font-mono">
                      {trPoles.length} Tiang TR
                    </span>
                  </div>

                  {/* Pilihan Sub-Tab Tipe Jaringan JTR: SKUTR (aktif) | SUTR | SKTR */}
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-1.5 p-1 bg-slate-100 rounded-xl border border-slate-200/90 shadow-2xs">
                    <button
                      type="button"
                      onClick={() => setJtrTypeTab('SKUTR')}
                      className={`flex-1 py-2 px-3 rounded-lg font-bold text-xs transition flex items-center justify-center gap-2 cursor-pointer ${
                        jtrTypeTab === 'SKUTR'
                          ? 'bg-white text-emerald-700 shadow-xs border border-emerald-200'
                          : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
                      }`}
                    >
                      <span>SKUTR (Kabel Udara TR)</span>
                      <span className={`text-[9.5px] px-1.5 py-0.2 rounded-full font-bold border ${
                        jtrTypeTab === 'SKUTR'
                          ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                          : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      }`}>
                        ● Aktif Digunakan
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setJtrTypeTab('SUTR')}
                      className={`flex-1 py-2 px-3 rounded-lg font-bold text-xs transition flex items-center justify-center gap-2 cursor-pointer ${
                        jtrTypeTab === 'SUTR'
                          ? 'bg-white text-emerald-700 shadow-xs border border-emerald-200'
                          : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
                      }`}
                    >
                      <span>SUTR (Saluran Udara TIC)</span>
                      <span className="text-[9.5px] px-1.5 py-0.2 rounded-full bg-slate-200 text-slate-600 font-medium">
                        Belum Digunakan
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setJtrTypeTab('SKTR')}
                      className={`flex-1 py-2 px-3 rounded-lg font-bold text-xs transition flex items-center justify-center gap-2 cursor-pointer ${
                        jtrTypeTab === 'SKTR'
                          ? 'bg-white text-emerald-700 shadow-xs border border-emerald-200'
                          : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
                      }`}
                    >
                      <span>SKTR (Kabel Tanah TR)</span>
                      <span className="text-[9.5px] px-1.5 py-0.2 rounded-full bg-slate-200 text-slate-600 font-medium">
                        Belum Digunakan
                      </span>
                    </button>
                  </div>

                  {jtrTypeTab === 'SKUTR' ? (
                    <>
                      {/* Tombol Cepat: Ambil Data Tiang dari JTM jika ada */}
                      {tmPoles.length > 0 && (
                    <div className="p-3 bg-blue-50/80 border border-blue-200 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                      <div className="flex items-center gap-2">
                        <span className="p-1.5 rounded-lg bg-blue-600 text-white font-bold text-[10px] shrink-0">TM ➔ TR</span>
                        <span className="text-blue-900">
                          Terdapat <b>{tmPoles.length} Tiang JTM</b>. Anda bisa memakai tiang TM tersebut untuk saluran JTR (Underbuilt).
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const existingTrIds = new Set(trPoles.map((p) => p.id));
                          const newTrPoles: PoleData[] = tmPoles
                            .map((tm, origIdx) => ({ tm, tmLabel: tm.id || `TM ${origIdx + 1}` }))
                            .filter(({ tm, tmLabel }) => {
                              const isNonLine = NON_LINE_TM_CONSTRUCTIONS.has(normalizeConstKey(tm.tmConstruction));
                              return !isNonLine && !existingTrIds.has(`TR (${tmLabel})`);
                            })
                            .map(({ tm, tmLabel }) => ({
                              id: `TR (${tmLabel})`,
                              name: `Tiang TR Terusan ${tmLabel}`,
                              std: 'Underbuilt TM',
                              networkType: 'JTR' as const,
                              poleStatus: tm.poleStatus || 'RENCANA',
                              poleType: `Terusan ${tmLabel}`,
                              trConstruction: '',
                              lvTwisted: tm.conductorLength !== undefined ? `${tm.conductorLength} m` : '',
                              conductorLength: tm.conductorLength,
                              qty: 1,
                              coordStr: tm.coordStr || '',
                              lat: tm.lat,
                              lng: tm.lng,
                              note: `Terusan underbuilt dari ${tmLabel}`,
                              photo: tm.photo || '',
                            }));
                          if (newTrPoles.length === 0) {
                            showToast('ℹ️ Semua tiang jalur JTM sudah disalin ke JTR.');
                            return;
                          }
                          setTrPoles((prev) => [...prev, ...newTrPoles]);
                          showToast(`✓ Berhasil menambahkan ${newTrPoles.length} tiang terusan dari JTM ke JTR`);
                        }}
                        className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-lg transition shrink-0 shadow-2xs flex items-center gap-1.5 cursor-pointer text-xs"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Salin Semua Tiang JTM ke JTR (Underbuilt)</span>
                      </button>
                    </div>
                  )}

                  {/* Tabular Form Container for TR Poles */}
                  <div className="border border-slate-200/90 rounded-2xl overflow-hidden bg-white shadow-2xs">
                    {trPoles.length > 0 ? (
                      <>
                        {/* MOBILE CARD VIEW (JTR) */}
                        <div className="md:hidden divide-y divide-slate-200">
                          {trPoles.map((p, idx) => (
                            <div key={p.id || idx} className="p-3.5 space-y-2.5 bg-white">
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2 min-w-0">
                                  <span className="px-2 py-0.5 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 font-bold text-[11px]">
                                    Tiang TR #{idx + 1}
                                  </span>
                                  {p.poleType?.startsWith('Terusan') && (
                                    <span className="text-[10px] text-blue-700 bg-blue-50 px-2 py-0.5 rounded font-medium border border-blue-200">
                                      Underbuilt
                                    </span>
                                  )}
                                  {p.poleType === 'Tanpa Tiang' && (
                                    <span className="text-[10px] text-slate-700 bg-slate-100 px-2 py-0.5 rounded font-medium border border-slate-300">
                                      Eksisting
                                    </span>
                                  )}
                                </div>
                                <button
                                  type="button"
                                  onClick={() => removePoleRow(idx, 'JTR')}
                                  className="px-2.5 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200 rounded-lg text-[11px] font-bold transition cursor-pointer shrink-0"
                                >
                                  Hapus
                                </button>
                              </div>

                              <div className="grid grid-cols-1 gap-2">
                                <div>
                                  <label className="block text-[10.5px] font-bold text-slate-600 mb-1">
                                    {constructionRules?.jtr?.tiangLabel || 'Tiang'}
                                  </label>
                                  <select
                                    value={p.poleType ?? ''}
                                    onChange={(e) => {
                                      const val = e.target.value;
                                      const updated = [...trPoles];
                                      updated[idx].poleType = val;
                                      updated[idx].std =
                                        val.startsWith('Terusan ')
                                          ? 'Underbuilt TM'
                                          : val && val !== 'Tanpa Tiang'
                                          ? `Tiang ${val}`
                                          : '';
                                      updated[idx].poleStatus = val === 'Tanpa Tiang' ? 'EXISTING' : 'RENCANA';
                                      if (val.startsWith('Terusan ')) {
                                        const tmId = val.replace('Terusan ', '').trim();
                                        const matchedTm = tmPoles.find((tm, tIdx) => (tm.id && tm.id.trim() === tmId) || `TM ${tIdx + 1}` === tmId || `TM #${tIdx + 1}` === tmId);
                                        if (matchedTm) {
                                          if (matchedTm.coordStr) updated[idx].coordStr = matchedTm.coordStr;
                                          if (matchedTm.lat !== null) updated[idx].lat = matchedTm.lat;
                                          if (matchedTm.lng !== null) updated[idx].lng = matchedTm.lng;
                                          if (matchedTm.poleStatus) updated[idx].poleStatus = matchedTm.poleStatus;
                                        }
                                      }
                                      setTrPoles(updated);
                                    }}
                                    className={`w-full p-2.5 border border-slate-300 rounded-xl text-xs bg-white focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition font-medium ${
                                      !p.poleType ? 'text-slate-400' : 'text-slate-900'
                                    }`}
                                  >
                                    <option value="">— Pilih Tiang —</option>
                                    <option value="Tanpa Tiang">— Tanpa Tiang (Tiang Eksisting) —</option>
                                    {tmPoles.length > 0 && (
                                      <optgroup label="━━ Terusan dari Tiang JTM (Underbuilt) ━━">
                                        {tmPoles.map((tm, tIdx) => {
                                          const tmLabel = tm.id || `TM ${tIdx + 1}`;
                                          const tmVal = `Terusan ${tmLabel}`;
                                          return (
                                            <option key={tIdx} value={tmVal}>
                                              Gunakan Tiang {tmLabel} ({tm.poleType === 'Tanpa Tiang' ? 'Eksisting' : tm.poleType || 'Belum dipilih'})
                                            </option>
                                          );
                                        })}
                                      </optgroup>
                                    )}
                                    <optgroup label="━━ Tiang Standar TR ━━">
                                      {(constructionRules?.jtr?.tiangList || ['9/200', '9/350']).map((t) => (
                                        <option key={t} value={t}>{t}</option>
                                      ))}
                                    </optgroup>
                                    {p.poleType &&
                                      p.poleType !== 'Tanpa Tiang' &&
                                      !p.poleType.startsWith('Terusan ') &&
                                      !(constructionRules?.jtr?.tiangList || ['9/200', '9/350']).includes(p.poleType) && (
                                        <option value={p.poleType}>{p.poleType}</option>
                                      )}
                                  </select>
                                </div>

                                <div className="grid grid-cols-5 gap-2">
                                  <div className="col-span-3">
                                    <label className="block text-[10.5px] font-bold text-slate-600 mb-1">
                                      {constructionRules?.jtr?.konstruksiLabel || 'Konstruksi TR'}
                                    </label>
                                    <select
                                      value={p.trConstruction ?? ''}
                                      onChange={(e) => {
                                        const nextConst = e.target.value;
                                        const prevIsNonLine = NON_LINE_TR_CONSTRUCTIONS.has(normalizeConstKey(p.trConstruction));
                                        const nextIsNonLine = NON_LINE_TR_CONSTRUCTIONS.has(normalizeConstKey(nextConst));
                                        const updated = [...trPoles];
                                        updated[idx] = { ...updated[idx], trConstruction: nextConst };
                                        if (nextIsNonLine) {
                                          updated[idx].poleType = 'Tanpa Tiang';
                                          updated[idx].std = '';
                                          updated[idx].poleStatus = 'EXISTING';
                                          updated[idx].conductorLength = 0;
                                          updated[idx].lvTwisted = '0 m';
                                        } else if (prevIsNonLine) {
                                          updated[idx].poleType = '';
                                          updated[idx].std = '';
                                          updated[idx].poleStatus = 'RENCANA';
                                          updated[idx].conductorLength = undefined;
                                          updated[idx].lvTwisted = '';
                                        }
                                        setTrPoles(updated);
                                      }}
                                      className={`w-full p-2.5 border border-slate-300 rounded-xl text-xs bg-white focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition font-medium ${
                                        !p.trConstruction ? 'text-slate-400' : 'text-slate-900'
                                      }`}
                                    >
                                      <option value="">— Pilih —</option>
                                      {(constructionRules?.jtr?.konstruksiList || [
                                        'TR - 1B', 'TR - 2B', 'TR - 3B', 'TR - 4B', 'TR - 5B', 'TR - 6B', 'TR - 7B',
                                        'TR - 8B', 'TR - 9B', 'TR - 10B AWAL', 'TR - 10 B AKHIR', 'TR - 11B', 'PEMBUMIAN TR', 'STAY SET TR'
                                      ]).map((c) => (
                                        <option key={c} value={c}>{c}</option>
                                      ))}
                                      {p.trConstruction && !(constructionRules?.jtr?.konstruksiList || []).includes(p.trConstruction) && (
                                        <option value={p.trConstruction}>{p.trConstruction}</option>
                                      )}
                                    </select>
                                  </div>

                                  <div className="col-span-2">
                                    <label className="block text-[10.5px] font-bold text-slate-600 mb-1 truncate">
                                      {constructionRules?.jtr?.conductorLabel || 'JTR 70 (m)'}
                                    </label>
                                    <div className="relative flex items-center">
                                      <input
                                        type="number"
                                        inputMode="decimal"
                                        min="0"
                                        value={
                                          p.conductorLength !== undefined
                                            ? p.conductorLength
                                            : p.lvTwisted && !/x/i.test(p.lvTwisted)
                                            ? parseFloat(p.lvTwisted) || ''
                                            : ''
                                        }
                                        onChange={(e) => {
                                          const raw = e.target.value;
                                          const updated = [...trPoles];
                                          if (raw === '') {
                                            updated[idx].conductorLength = undefined;
                                            updated[idx].lvTwisted = '';
                                          } else {
                                            const val = Math.max(0, parseFloat(raw) || 0);
                                            updated[idx].conductorLength = val;
                                            updated[idx].lvTwisted = `${val} m`;
                                          }
                                          setTrPoles(updated);
                                        }}
                                        className="w-full p-2.5 pr-7 border border-slate-300 rounded-xl text-xs text-center font-mono font-bold text-emerald-700 bg-white focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition placeholder:font-normal placeholder:text-slate-400"
                                        placeholder="0"
                                      />
                                      <span className="absolute right-2.5 text-[11px] font-bold text-slate-400 pointer-events-none">m</span>
                                    </div>
                                  </div>
                                </div>

                                <div>
                                  <label className="block text-[10.5px] font-bold text-slate-600 mb-1">
                                    Koordinat GPS (Lat, Long)
                                  </label>
                                  <div className="flex items-center gap-1.5">
                                    <input
                                      type="text"
                                      placeholder="-6.xxxxxx, 106.xxxxxx"
                                      value={p.coordStr}
                                      onChange={(e) => {
                                        const updated = [...trPoles];
                                        updated[idx].coordStr = e.target.value;
                                        const val = e.target.value.trim();
                                        const parts = val.includes(',') ? val.split(',') : val.split(/\s+/);
                                        if (parts.length >= 2) {
                                          const lat = parseFloat(parts[0].trim());
                                          const lng = parseFloat(parts[1].trim());
                                          updated[idx].lat = isNaN(lat) ? null : lat;
                                          updated[idx].lng = isNaN(lng) ? null : lng;
                                        } else if (val === '') {
                                          updated[idx].lat = null;
                                          updated[idx].lng = null;
                                        }
                                        setTrPoles(updated);
                                      }}
                                      className="flex-1 p-2.5 border border-slate-300 rounded-xl text-xs font-mono font-medium bg-white focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition"
                                    />
                                    <button
                                      type="button"
                                      onClick={() => handleGpsCurrentLocation(idx, 'JTR')}
                                      className="px-3.5 py-2.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-xl text-xs font-bold transition flex items-center gap-1 shrink-0 shadow-2xs cursor-pointer"
                                    >
                                      <span>📍</span>
                                      <span>GPS</span>
                                    </button>
                                  </div>
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>

                        {/* DESKTOP TABLE VIEW (JTR) */}
                        <div className="hidden md:block overflow-x-auto">
                        <table className="w-full text-left text-xs border-collapse">
                          <thead className="bg-[#f8fafc] border-b border-slate-200 text-slate-700 font-bold text-[11px]">
                            <tr className="divide-x divide-slate-200">
                              <th className="py-3.5 px-3 w-[26%]">{constructionRules?.jtr?.tiangLabel || 'Tiang'}</th>
                              <th className="py-3.5 px-3 w-[34%]">{constructionRules?.jtr?.konstruksiLabel || 'Konstruksi TR (Standar)'}</th>
                              <th className="py-3.5 px-3 w-[16%] text-center">{constructionRules?.jtr?.conductorLabel || 'JTR 70 (m)'}</th>
                              <th className="py-3.5 px-3 w-[18%]">Koordinat GPS (Lat, Long)</th>
                              <th className="py-3.5 px-2 w-[6%] text-center">Aksi</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200">
                            {trPoles.map((p, idx) => (
                              <tr key={p.id || idx} className="hover:bg-slate-50/60 transition-colors divide-x divide-slate-200">
                                {/* 1. Input Tiang */}
                                <td className="py-3 px-3">
                                  <select
                                    value={p.poleType ?? ''}
                                    onChange={(e) => {
                                      const val = e.target.value;
                                      const updated = [...trPoles];
                                      updated[idx].poleType = val;
                                      updated[idx].std =
                                        val.startsWith('Terusan ')
                                          ? 'Underbuilt TM'
                                          : val && val !== 'Tanpa Tiang'
                                          ? `Tiang ${val}`
                                          : '';

                                      // Logika otomatis PLN: Tanpa Tiang = Tiang Existing, Ukuran Tiang = Rencana Baru
                                      updated[idx].poleStatus = val === 'Tanpa Tiang' ? 'EXISTING' : 'RENCANA';

                                      // Jika memilih terusan dari TM, otomatis salin koordinat GPS dari tiang TM jika ada
                                      if (val.startsWith('Terusan ')) {
                                        const tmId = val.replace('Terusan ', '').trim();
                                        const matchedTm = tmPoles.find((tm, tIdx) => (tm.id && tm.id.trim() === tmId) || `TM ${tIdx + 1}` === tmId || `TM #${tIdx + 1}` === tmId);
                                        if (matchedTm) {
                                          if (matchedTm.coordStr) updated[idx].coordStr = matchedTm.coordStr;
                                          if (matchedTm.lat !== null) updated[idx].lat = matchedTm.lat;
                                          if (matchedTm.lng !== null) updated[idx].lng = matchedTm.lng;
                                          if (matchedTm.poleStatus) updated[idx].poleStatus = matchedTm.poleStatus;
                                        }
                                      }
                                      setTrPoles(updated);
                                    }}
                                    className={`w-full p-2 border border-slate-200 rounded-xl text-xs bg-white focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition font-medium ${
                                      !p.poleType ? 'text-slate-400' : 'text-slate-900'
                                    }`}
                                  >
                                    <option value="">— Pilih Tiang —</option>
                                    <option value="Tanpa Tiang">— Tanpa Tiang (Tiang Eksisting / Tidak Tambah Tiang) —</option>

                                    {tmPoles.length > 0 && (
                                      <optgroup label="━━ Terusan dari Tiang JTM (Underbuilt) ━━">
                                        {tmPoles.map((tm, tIdx) => {
                                          const tmLabel = tm.id || `TM ${tIdx + 1}`;
                                          const tmVal = `Terusan ${tmLabel}`;
                                          return (
                                            <option key={tIdx} value={tmVal}>
                                              Gunakan Tiang {tmLabel} ({tm.poleType === 'Tanpa Tiang' ? 'Eksisting' : tm.poleType || 'Belum dipilih'})
                                            </option>
                                          );
                                        })}
                                      </optgroup>
                                    )}

                                    <optgroup label="━━ Tiang Standar TR (Dari Standar Konstruksi) ━━">
                                      {(constructionRules?.jtr?.tiangList || ['9/200', '9/350']).map((t) => (
                                        <option key={t} value={t}>{t}</option>
                                      ))}
                                    </optgroup>
                                    {p.poleType &&
                                      p.poleType !== 'Tanpa Tiang' &&
                                      !p.poleType.startsWith('Terusan ') &&
                                      !(constructionRules?.jtr?.tiangList || ['9/200', '9/350']).includes(p.poleType) && (
                                        <option value={p.poleType}>{p.poleType}</option>
                                      )}
                                  </select>
                                  {p.poleType?.startsWith('Terusan') && (
                                    <span className="text-[10px] text-blue-700 bg-blue-50 px-2 py-0.5 rounded font-medium inline-block border border-blue-200 mt-1">
                                      ⚡ Underbuilt (Nempel Tiang TM)
                                    </span>
                                  )}
                                  {p.poleType === 'Tanpa Tiang' && (
                                    <span className="text-[10px] text-slate-700 bg-slate-100 px-2 py-0.5 rounded font-medium inline-block border border-slate-300 mt-1">
                                      ⚫ Tiang Eksisting
                                    </span>
                                  )}
                                </td>

                                {/* 2. Input Konstruksi TR */}
                                <td className="py-3 px-3">
                                  <select
                                    value={p.trConstruction ?? ''}
                                    onChange={(e) => {
                                      const nextConst = e.target.value;
                                      const prevIsNonLine = NON_LINE_TR_CONSTRUCTIONS.has(normalizeConstKey(p.trConstruction));
                                      const nextIsNonLine = NON_LINE_TR_CONSTRUCTIONS.has(normalizeConstKey(nextConst));
                                      const updated = [...trPoles];
                                      updated[idx] = {
                                        ...updated[idx],
                                        trConstruction: nextConst,
                                      };
                                      if (nextIsNonLine) {
                                        updated[idx].poleType = 'Tanpa Tiang';
                                        updated[idx].std = '';
                                        updated[idx].poleStatus = 'EXISTING';
                                        updated[idx].conductorLength = 0;
                                        updated[idx].lvTwisted = '0 m';
                                      } else if (prevIsNonLine) {
                                        updated[idx].poleType = '';
                                        updated[idx].std = '';
                                        updated[idx].poleStatus = 'RENCANA';
                                        updated[idx].conductorLength = undefined;
                                        updated[idx].lvTwisted = '';
                                      }
                                      setTrPoles(updated);
                                    }}
                                    className={`w-full p-2 border border-slate-200 rounded-xl text-xs bg-white focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition font-medium ${
                                      !p.trConstruction ? 'text-slate-400' : 'text-slate-900'
                                    }`}
                                  >
                                    <option value="">— Pilih Konstruksi TR —</option>
                                    {(constructionRules?.jtr?.konstruksiList || [
                                      'TR - 1B', 'TR - 2B', 'TR - 3B', 'TR - 4B', 'TR - 5B', 'TR - 6B', 'TR - 7B',
                                      'TR - 8B', 'TR - 9B', 'TR - 10B AWAL', 'TR - 10 B AKHIR', 'TR - 11B', 'PEMBUMIAN TR', 'STAY SET TR'
                                    ]).map((c) => (
                                      <option key={c} value={c}>{c}</option>
                                    ))}
                                    {p.trConstruction && !(constructionRules?.jtr?.konstruksiList || []).includes(p.trConstruction) && (
                                      <option value={p.trConstruction}>{p.trConstruction}</option>
                                    )}
                                  </select>
                                </td>

                                {/* 3. Input JTR 70 (meter) */}
                                <td className="py-3 px-3">
                                  <div className="relative flex items-center">
                                    <input
                                      type="number"
                                      min="0"
                                      value={
                                        p.conductorLength !== undefined
                                          ? p.conductorLength
                                          : p.lvTwisted && !/x/i.test(p.lvTwisted)
                                          ? parseFloat(p.lvTwisted) || ''
                                          : ''
                                      }
                                      onChange={(e) => {
                                        const raw = e.target.value;
                                        const updated = [...trPoles];
                                        if (raw === '') {
                                          updated[idx].conductorLength = undefined;
                                          updated[idx].lvTwisted = '';
                                        } else {
                                          const val = Math.max(0, parseFloat(raw) || 0);
                                          updated[idx].conductorLength = val;
                                          updated[idx].lvTwisted = `${val} m`;
                                        }
                                        setTrPoles(updated);
                                      }}
                                      className="w-full p-2 pr-7 border border-slate-200 rounded-xl text-xs text-center font-mono font-bold text-emerald-700 bg-white focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition placeholder:font-normal placeholder:text-slate-400"
                                      placeholder="0"
                                    />
                                    <span className="absolute right-2.5 text-[11px] font-bold text-slate-400 pointer-events-none">m</span>
                                  </div>
                                </td>

                                {/* 4. Koordinat (Lat, Long) & Tombol GPS */}
                                <td className="py-3 px-3">
                                  <div className="flex items-center gap-1.5">
                                    <input
                                      type="text"
                                      placeholder="-6.xxxxxx, 106.xxxxxx"
                                      value={p.coordStr}
                                      onChange={(e) => {
                                        const updated = [...trPoles];
                                        updated[idx].coordStr = e.target.value;
                                        const val = e.target.value.trim();
                                        const parts = val.includes(',') ? val.split(',') : val.split(/\s+/);
                                        if (parts.length >= 2) {
                                          const lat = parseFloat(parts[0].trim());
                                          const lng = parseFloat(parts[1].trim());
                                          updated[idx].lat = isNaN(lat) ? null : lat;
                                          updated[idx].lng = isNaN(lng) ? null : lng;
                                        } else if (val === '') {
                                          updated[idx].lat = null;
                                          updated[idx].lng = null;
                                        }
                                        setTrPoles(updated);
                                      }}
                                      className="flex-1 p-2 border border-slate-200 rounded-xl text-xs font-mono font-medium bg-white focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition"
                                    />
                                    <button
                                      type="button"
                                      onClick={() => {
                                        handleGpsCurrentLocation(idx, 'JTR');
                                      }}
                                      className="px-2.5 py-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-xl text-xs font-bold transition flex items-center gap-1 shrink-0 shadow-2xs cursor-pointer"
                                      title="Ambil titik GPS real-time saat ini"
                                    >
                                      <span>📍</span>
                                      <span>GPS</span>
                                    </button>
                                  </div>
                                </td>

                                {/* 5. Tombol Hapus */}
                                <td className="py-3 px-2 text-center">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      removePoleRow(idx, 'JTR');
                                    }}
                                    className="px-2.5 py-1.5 bg-slate-100 hover:bg-rose-50 hover:text-rose-600 text-slate-700 border border-slate-200 rounded-xl text-xs font-semibold transition cursor-pointer"
                                  >
                                    Hapus
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                        </div>
                      </>
                    ) : (
                      <div className="p-8 text-center bg-slate-50/50">
                        <div className="w-12 h-12 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-600 flex items-center justify-center mx-auto mb-3">
                          <Zap className="w-6 h-6" />
                        </div>
                        <h4 className="font-bold text-slate-800 text-xs mb-1">Belum Ada Tiang JTR yang Ditambahkan</h4>
                        <p className="text-[11px] text-slate-500 max-w-md mx-auto mb-4">
                          Jika survey ini hanya pekerjaan JTM / Gardu (tanpa perluasan JTR), Anda dapat mengosongkan bagian ini dan langsung lanjut ke tahap berikutnya.
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            addTrPoleRow();
                          }}
                          className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs rounded-xl shadow-xs inline-flex items-center gap-1.5 cursor-pointer transition"
                        >
                          <Plus className="w-4 h-4" />
                          <span>Tambah Baris Tiang JTR</span>
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Tombol Tambah Baris TR */}
                  {trPoles.length > 0 && (
                    <div className="pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          addTrPoleRow();
                        }}
                        className="w-full sm:w-auto justify-center px-4 py-3 sm:py-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 font-bold text-xs rounded-xl border border-emerald-200 transition flex items-center gap-1.5 shadow-2xs cursor-pointer"
                      >
                        <Plus className="w-4 h-4" />
                        <span>Tambah Baris Tiang JTR</span>
                      </button>
                    </div>
                  )}
                    </>
                  ) : jtrTypeTab === 'SUTR' ? (
                    <div className="p-8 text-center bg-white border border-slate-200 rounded-2xl shadow-2xs space-y-3">
                      <div className="w-12 h-12 rounded-2xl bg-amber-50 border border-amber-200 text-amber-600 flex items-center justify-center mx-auto">
                        <Layers className="w-6 h-6" />
                      </div>
                      <h4 className="font-bold text-slate-900 text-sm">
                        Konstruksi SUTR (Saluran Udara Tegangan Rendah)
                      </h4>
                      <p className="text-xs text-slate-500 max-w-lg mx-auto leading-relaxed">
                        Konstruksi SUTR menggunakan saluran udara kabel twisted/TIC. Saat ini, <b>standar survey yang aktif digunakan di wilayah kerja adalah SKUTR (Saluran Kabel Udara Tegangan Rendah)</b>.
                      </p>
                      <div className="pt-2">
                        <button
                          type="button"
                          onClick={() => {
                            setJtrTypeTab('SKUTR');
                            setPerluasanJTR('SKUTR');
                          }}
                          className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-xs inline-flex items-center gap-1.5 cursor-pointer transition"
                        >
                          <Zap className="w-3.5 h-3.5" />
                          <span>Beralih ke Form SKUTR (Aktif Digunakan)</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="p-8 text-center bg-white border border-slate-200 rounded-2xl shadow-2xs space-y-3">
                      <div className="w-12 h-12 rounded-2xl bg-indigo-50 border border-indigo-200 text-indigo-600 flex items-center justify-center mx-auto">
                        <Layers className="w-6 h-6" />
                      </div>
                      <h4 className="font-bold text-slate-900 text-sm">
                        Konstruksi SKTR (Saluran Kabel Tanah Tegangan Rendah)
                      </h4>
                      <p className="text-xs text-slate-500 max-w-lg mx-auto leading-relaxed">
                        Konstruksi SKTR menggunakan penanaman kabel tanah TR (NYFGBY/Underground). Saat ini, <b>standar survey yang aktif digunakan adalah SKUTR (Saluran Kabel Udara TR)</b>. Fitur isian teknis SKTR disiapkan untuk proyek jaringan bawah tanah mendatang.
                      </p>
                      <div className="pt-2">
                        <button
                          type="button"
                          onClick={() => {
                            setJtrTypeTab('SKUTR');
                            setPerluasanJTR('SKUTR');
                          }}
                          className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-xs inline-flex items-center gap-1.5 cursor-pointer transition"
                        >
                          <Zap className="w-3.5 h-3.5" />
                          <span>Beralih ke Form SKUTR (Aktif Digunakan)</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* STEP 5: Review & Simpan */}
              {step === 5 && (
                <div className="space-y-4">
                  {/* Customer summary */}
                  <div className="bg-white p-3.5 sm:p-5 border border-slate-200 rounded-xl grid grid-cols-1 sm:grid-cols-3 gap-y-3 sm:gap-y-4 gap-x-6 text-xs shadow-2xs">
                    {/* Baris 1: Identitas Utama (2 Kolom Sejajar) */}
                    <div>
                      <span className="text-[11px] text-slate-500 block font-semibold mb-0.5">Nama Pelanggan:</span>
                      <b className="text-slate-900 text-xs block leading-snug">{name || computedCustomerName || '— (Belum diisi)'}</b>
                    </div>
                    <div>
                      <span className="text-[11px] text-slate-500 block font-semibold mb-0.5">Petugas Survey:</span>
                      <b className="text-slate-800 text-xs">{officer || 'Petugas Lapangan'}</b>
                    </div>
                    <div>
                      <span className="text-[11px] text-slate-500 block font-semibold mb-0.5">Jenis Permohonan:</span>
                      <b className="text-slate-800 text-xs block">{jobType}</b>
                    </div>

                    {/* Baris 2: Lokasi & Koordinat */}
                    <div>
                      <span className="text-[11px] text-slate-500 block font-semibold mb-0.5">Alamat Lokasi:</span>
                      <b className="text-slate-800 text-xs block leading-snug">{address || computedLocation || location || '— (Belum diisi)'}</b>
                    </div>
                    <div>
                      <span className="text-[11px] text-slate-500 block font-semibold mb-0.5">Koordinat Lokasi (Lat, Long):</span>
                      <b className="text-slate-800 font-mono text-xs block">
                        {(latitude && longitude) ? `${latitude}, ${longitude}` : '—'}
                      </b>
                    </div>
                    <div>
                      <span className="text-[11px] text-slate-500 block font-semibold mb-0.5">Unit Layanan Pelanggan (ULP):</span>
                      <b className="text-slate-800 text-xs block">{ulp || '-'}</b>
                    </div>

                    {/* Baris 3: Tarif & Daya (3 Kolom Sejajar) */}
                    <div>
                      <span className="text-[11px] text-slate-500 block font-semibold mb-0.5">Daya & Tarif Baru:</span>
                      <b className="text-blue-700 font-mono text-xs">{formatDaya(dayaBaru || daya)} VA ({tarifBaru || tarif})</b>
                    </div>
                    <div>
                      <span className="text-[11px] text-slate-500 block font-semibold mb-0.5">Daya & Tarif Lama:</span>
                      <b className="text-slate-700 font-mono text-xs">{dayaLama ? `${formatDaya(dayaLama)} VA (${tarifLama || '-'})` : '— (Pasang Baru)'}</b>
                    </div>
                    <div>
                      <span className="text-[11px] text-slate-500 block font-semibold mb-0.5">Unit / Sambungan:</span>
                      <b className="text-slate-800 text-xs block">{jumlahUnit ? `${jumlahUnit} Unit (${formatDaya(dayaPerUnit)} VA)` : '1 Pelanggan'}</b>
                    </div>
                  </div>

                  {/* Technical Data summary */}
                  <div className="p-4 bg-blue-50/70 border border-blue-200/80 rounded-xl grid grid-cols-2 sm:grid-cols-4 gap-3.5 text-xs text-slate-800 shadow-2xs">
                    <div>
                      <span className="text-[10px] text-blue-900/60 font-semibold uppercase tracking-wider block mb-0.5">Gardu Induk</span>
                      <b className="text-slate-900 truncate block text-xs">{garduInduk || '-'}</b>
                    </div>
                    <div>
                      <span className="text-[10px] text-blue-900/60 font-semibold uppercase tracking-wider block mb-0.5">Penyulang</span>
                      <b className="text-slate-900 truncate block text-xs">{penyulang || '-'}</b>
                    </div>
                    <div>
                      <span className="text-[10px] text-blue-900/60 font-semibold uppercase tracking-wider block mb-0.5">Gardu</span>
                      <b className="text-slate-900 font-mono text-xs">{gardu || '-'}</b>
                    </div>
                    <div>
                      <span className="text-[10px] text-blue-900/60 font-semibold uppercase tracking-wider block mb-0.5">ULP</span>
                      <b className="text-slate-900 text-xs">{ulp || '-'}</b>
                    </div>
                    <div>
                      <span className="text-[10px] text-blue-900/60 font-semibold uppercase tracking-wider block mb-0.5">Tipe Gardu</span>
                      <b className="text-slate-900 text-xs">{tipeGardu || '-'}</b>
                    </div>
                    <div>
                      <span className="text-[10px] text-blue-900/60 font-semibold uppercase tracking-wider block mb-0.5">Kapasitas Trafo</span>
                      <b className="font-mono text-slate-900 text-xs">{kapasitasTrafo || '-'}</b>
                    </div>
                    <div>
                      <span className="text-[10px] text-blue-900/60 font-semibold uppercase tracking-wider block mb-0.5">Kabel Naik</span>
                      <b className="text-slate-900 text-xs">{jumlahKabelNaik || '-'}</b>
                    </div>
                    <div>
                      <span className="text-[10px] text-blue-900/60 font-semibold uppercase tracking-wider block mb-0.5">Perluasan JTM / JTR</span>
                      <b className="text-slate-900 text-xs">{[effectivePerluasan.jtm, effectivePerluasan.jtr].filter(Boolean).join(' • ') || '-'}</b>
                    </div>
                  </div>

                  {/* Output Paket Pekerjaan (mengikuti isian survey) */}
                  {(() => {
                    const draftSurvey = {
                      perluasanJTM,
                      perluasanJTR,
                      tipePembangunanGardu: tipeGardu,
                      trafoLama,
                      trafoBaru,
                      jenisPekerjaanGardu,
                      dayaLama,
                      dayaBaru: dayaBaru || daya,
                      poles: allPoles,
                    };
                    const docs = listSurveyDocs(getSurveyPackages(draftSurvey));
                    const savedSurvey = isDetailMode ? surveys.find((x) => x.id === detailSurveyId) : undefined;
                    const reasons: Record<SurveyDocType, string> = {
                      paket1: [
                        effectivePerluasan.jtm && `Perluasan ${effectivePerluasan.jtm}`,
                        !effectivePerluasan.jtm && tmPoles.length > 0 && `${tmPoles.length} item konstruksi JTM`,
                        tipeGardu && tipeGardu,
                        (trafoLama || trafoBaru) && 'Mutasi Trafo',
                        jenisPekerjaanGardu && jenisPekerjaanGardu,
                      ].filter(Boolean).join(' • '),
                      paket2: [
                        parseDayaVA(dayaBaru || daya) >= 53000 && parseDayaVA(dayaBaru || daya) <= 197000 && `Daya Baru ${formatDaya(dayaBaru || daya)} (53–197 kVA)`,
                        parseDayaVA(dayaLama) >= 53000 && parseDayaVA(dayaLama) <= 197000 && `Daya Lama ${formatDaya(dayaLama)} (53–197 kVA)`,
                        effectivePerluasan.jtr && `Perluasan ${effectivePerluasan.jtr}`,
                        !effectivePerluasan.jtr && trPoles.length > 0 && `${trPoles.length} item konstruksi JTR`,
                      ].filter(Boolean).join(' • '),
                      tiang: `${countSurveyNewPoles(allPoles)} tiang baru JTM/JTR`,
                    };
                    return (
                      <div className="p-4 bg-white border border-slate-200 rounded-xl shadow-2xs space-y-2.5">
                        <div className="flex items-center gap-2 border-b border-slate-100 pb-2">
                          <FileText className="w-4 h-4 text-blue-600" />
                          <span className="font-bold text-slate-800 text-xs">Output Paket Pekerjaan (RAB)</span>
                        </div>
                        {docs.length === 0 ? (
                          <p className="text-[11px] text-slate-500">
                            Belum ada paket. Isi Perluasan JTM / Tipe Gardu / Mutasi Trafo / Gardu Beton (Paket 1), Daya Baru / Daya Lama ≥ 53.000 VA / Perluasan JTR (Paket 2), atau tambah tiang baru (WO Tiang).
                          </p>
                        ) : (
                          <div className="flex flex-col sm:flex-row sm:flex-wrap gap-2">
                            {docs.map((doc) => (
                              <div key={doc} className={`flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-3 py-2 sm:py-1.5 rounded-lg border text-xs ${SURVEY_DOC_BADGES[doc].className}`}>
                                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                  <span className="font-bold">{SURVEY_DOC_BADGES[doc].long}</span>
                                  <span className="text-[11px] opacity-80">{reasons[doc]}</span>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => handleOpenDraftRab(doc)}
                                  className="w-full sm:w-auto justify-center px-2.5 py-1.5 sm:py-0.5 rounded bg-white hover:bg-slate-100 text-slate-800 border border-slate-300 text-[11px] sm:text-[10px] font-bold cursor-pointer transition shadow-2xs flex items-center gap-1 shrink-0"
                                  title={`Lihat Rincian Dokumen RAB ${SURVEY_DOC_BADGES[doc].long} (Read-Only)`}
                                >
                                  <Eye className="w-3.5 h-3.5 sm:w-3 sm:h-3 text-blue-600" />
                                  <span>Lihat RAB</span>
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  {/* Peta Jalur & Hasil Geotagging Tiang */}
                  <div className="space-y-3 p-4 bg-white border border-slate-200 rounded-xl shadow-2xs">
                    <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                      <div className="flex items-center gap-2">
                        <MapPin className="w-4 h-4 text-blue-600" />
                        <span className="font-bold text-slate-800 text-xs">
                          Peta Jalur & Geotagging Titik Tiang ({allPoles.length} Titik Tiang)
                        </span>
                      </div>
                      <span className="text-[11px] text-slate-500 font-medium">
                        Peta Satelit Hybrid & Koordinat GPS
                      </span>
                    </div>

                    {/* Leaflet Geotag Map */}
                    <div className="rounded-xl overflow-hidden border border-slate-200">
                      <GeotagMap
                        poles={allPoles}
                        onPoleMove={handlePoleMove}
                        titleLabel={name || computedCustomerName || detailSurveyId || undefined}
                      />
                    </div>

                    {/* Rincian Titik Tiang: Card di Mobile, Tabel di Desktop */}
                    {allPoles.length > 0 ? (
                      <>
                        <div className="md:hidden space-y-2 mt-3">
                          {allPoles.map((p, idx) => {
                            const isJtm = (p.networkType || 'JTM') === 'JTM' || p.networkType === 'SUTM';
                            const lenStr = isJtm
                              ? (p.conductorLength !== undefined ? `${p.conductorLength} m` : (p.a3cs || '0 m'))
                              : (p.conductorLength !== undefined ? `${p.conductorLength} m` : (p.lvTwisted || '0 m'));
                            return (
                              <div key={p.id || idx} className="p-3 bg-slate-50/70 border border-slate-200 rounded-xl space-y-1.5 text-xs">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-bold text-slate-900">{p.poleType || '— Belum dipilih —'}</span>
                                  <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                    isJtm ? 'bg-blue-100 text-blue-700' : 'bg-emerald-100 text-emerald-700'
                                  }`}>
                                    {isJtm ? 'JTM' : 'JTR'}
                                  </span>
                                </div>
                                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                                  <span className={`px-2 py-0.5 rounded font-bold border text-[10px] ${
                                    isJtm
                                      ? 'bg-purple-50 text-purple-800 border-purple-200'
                                      : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                  }`}>
                                    {isJtm ? `TM: ${p.tmConstruction || '—'}` : `TR: ${p.trConstruction || '—'}`}
                                  </span>
                                  <span className={`font-mono font-bold ${isJtm ? 'text-blue-700' : 'text-emerald-700'}`}>
                                    {lenStr}
                                  </span>
                                </div>
                                <div className="text-[11px] font-mono pt-1 border-t border-slate-200/70">
                                  {p.lat && p.lng ? (
                                    <span className="text-blue-700 font-bold">📍 {p.lat.toFixed(6)}, {p.lng.toFixed(6)}</span>
                                  ) : (
                                    <span className="text-amber-600">Belum ada GPS</span>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>

                        <div className="hidden md:block border border-slate-200 rounded-xl overflow-hidden mt-3">
                        <table className="w-full text-left text-xs border-collapse">
                          <thead className="bg-slate-50 text-slate-700 font-semibold text-[11px] border-b border-slate-200">
                            <tr className="divide-x divide-slate-200">
                              <th className="p-2.5">Jaringan & Tiang</th>
                              <th className="p-2.5">Konstruksi</th>
                              <th className="p-2.5">Panjang Konduktor (m)</th>
                              <th className="p-2.5">Koordinat (GPS)</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200">
                            {allPoles.map((p) => (
                              <tr key={p.id} className="divide-x divide-slate-200 hover:bg-slate-50/60 transition">
                                <td className="p-2.5">
                                  <div className="font-semibold text-slate-800">{p.poleType || '— Belum dipilih —'}</div>
                                  <span className={`inline-block mt-0.5 px-1.5 py-0.2 rounded text-[9px] font-bold ${
                                    ((p.networkType || 'JTM') === 'JTM' || p.networkType === 'SUTM') ? 'bg-blue-100 text-blue-700' : 'bg-emerald-100 text-emerald-700'
                                  }`}>
                                    {((p.networkType || 'JTM') === 'JTM' || p.networkType === 'SUTM') ? 'JTM' : 'JTR'}
                                  </span>
                                </td>
                                <td className="p-2.5">
                                  {((p.networkType || 'JTM') === 'JTM' || p.networkType === 'SUTM') ? (
                                    <span className="px-2 py-0.5 rounded bg-purple-50 text-purple-800 font-bold border border-purple-200 text-[10px]">
                                      TM: {p.tmConstruction || '—'}
                                    </span>
                                  ) : (
                                    <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 font-bold border border-emerald-200 text-[10px]">
                                      TR: {p.trConstruction || '—'}
                                    </span>
                                  )}
                                </td>
                                <td className="p-2.5 font-mono font-bold text-slate-800">
                                  {((p.networkType || 'JTM') === 'JTM' || p.networkType === 'SUTM') ? (
                                    <span className="text-blue-700">{p.conductorLength !== undefined ? `${p.conductorLength} m` : (p.a3cs || '0 m')}</span>
                                  ) : (
                                    <span className="text-emerald-700">{p.conductorLength !== undefined ? `${p.conductorLength} m` : (p.lvTwisted || '0 m')}</span>
                                  )}
                                </td>
                                <td className="p-2.5 font-mono text-[11px]">
                                  {p.lat && p.lng ? (
                                    <span className="text-blue-700 font-bold">{p.lat.toFixed(6)}, {p.lng.toFixed(6)}</span>
                                  ) : (
                                    <span className="text-amber-600">Belum ada GPS</span>
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                        </div>
                      </>
                    ) : (
                      <div className="p-4 text-center text-slate-400 bg-slate-50 border border-slate-200 rounded-xl mt-3 text-xs">
                        Tidak ada titik tiang jaringan (JTM/JTR) yang didaftarkan pada survey ini.
                      </div>
                    )}
                  </div>

                  {/* Foto Dokumentasi Lokasi */}
                  <div className="p-4 bg-white border border-slate-200 rounded-xl space-y-3 shadow-2xs">
                    <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                      <span className="font-bold text-slate-800 text-xs flex items-center gap-1.5">
                        <Camera className="w-4 h-4 text-purple-600" /> Foto Dokumentasi Lokasi ({locationPhotos.length} Foto)
                      </span>
                    </div>
                    {locationPhotos.length > 0 ? (
                      <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-3">
                        {locationPhotos.map((lp, idx) => (
                          <div
                            key={lp.id || idx}
                            onClick={() => setPreviewPhoto({ url: lp.url, title: lp.caption || `Foto Lokasi #${idx + 1}`, caption: lp.date })}
                            className="group relative aspect-4/3 rounded-lg overflow-hidden border border-slate-200 bg-slate-50 cursor-pointer shadow-2xs hover:shadow-md transition"
                          >
                            <img src={lp.url} alt={lp.caption} className="w-full h-full object-cover group-hover:scale-105 transition" />
                            <div className="absolute inset-0 bg-black/30 opacity-0 group-hover:opacity-100 transition flex items-center justify-center text-white text-[10px] font-bold">
                              Perbesar
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="text-center py-6 text-xs text-slate-400 italic bg-slate-50 rounded-lg border border-dashed border-slate-200">
                        Belum ada foto dokumentasi lokasi tambahan yang diupload
                      </div>
                    )}
                  </div>
                  </div>
              )}
            </div>


            {/* Modal Footer Actions */}
            <div className="p-3 sm:p-4 sm:px-6 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-2 shrink-0 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
              {step > 1 ? (
                <button
                  type="button"
                  onClick={() => setStep((step - 1) as typeof step)}
                  className="flex-1 sm:flex-initial justify-center px-3.5 sm:px-4 py-3 sm:py-2 border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 rounded-xl sm:rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  <ArrowLeft className="w-4 h-4 sm:w-3.5 sm:h-3.5" /> Sebelumnya
                </button>
              ) : isDetailMode ? (
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="flex-1 sm:flex-initial justify-center px-3.5 sm:px-4 py-3 sm:py-2 border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 rounded-xl sm:rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4 sm:w-3.5 sm:h-3.5" /> Tutup
                </button>
              ) : (
                <div className="hidden sm:block" />
              )}

              {step < 5 ? (
                <button
                  type="button"
                  onClick={() => setStep((step + 1) as typeof step)}
                  className="flex-1 sm:flex-initial justify-center px-4 py-3 sm:py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-xl sm:rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-xs cursor-pointer"
                >
                  <span className="hidden sm:inline">Lanjut Tahap Berikutnya</span>
                  <span className="sm:hidden">Lanjut</span>
                  <ArrowRight className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                </button>
              ) : isDetailMode ? (
                <div className="flex items-center gap-2 flex-1 sm:flex-initial justify-end">
                  <button
                    type="button"
                    onClick={() => handleOpenDraftRab()}
                    className="flex-1 sm:flex-initial justify-center px-3 sm:px-4 py-3 sm:py-2.5 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-xl sm:rounded-lg text-xs font-bold flex items-center gap-1.5 transition cursor-pointer shadow-2xs"
                    title="Buka Dokumen Rincian Anggaran Biaya (RAB) lengkap dalam mode Baca (Read-Only)"
                  >
                    <Eye className="w-4 h-4 text-blue-600" />
                    <span className="hidden sm:inline">Lihat Detail RAB (Read-Only)</span>
                    <span className="sm:hidden">Detail RAB</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsModalOpen(false)}
                    className="flex-1 sm:flex-initial justify-center px-4 sm:px-5 py-3 sm:py-2.5 bg-slate-800 hover:bg-slate-700 text-white rounded-xl sm:rounded-lg text-xs font-bold flex items-center gap-1.5 sm:gap-2 shadow-md cursor-pointer"
                  >
                    <X className="w-4 h-4" /> Tutup
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-2 flex-1 sm:flex-initial justify-end">
                  <button
                    type="button"
                    onClick={() => handleOpenDraftRab()}
                    className="px-3.5 sm:px-4 py-3 sm:py-2.5 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-xl sm:rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer shadow-2xs"
                    title="Pratinjau Dokumen RAB resmi PLN (Read-Only) sebelum menyimpan data survey"
                  >
                    <Eye className="w-4 h-4 text-blue-600" />
                    <span className="hidden sm:inline">Lihat Detail RAB (Read-Only)</span>
                    <span className="sm:hidden">RAB</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveSurvey}
                    className="flex-1 sm:flex-initial justify-center px-4 sm:px-5 py-3 sm:py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl sm:rounded-lg text-xs font-bold flex items-center gap-1.5 sm:gap-2 shadow-md cursor-pointer"
                  >
                    <Check className="w-4 h-4" />
                    <span className="hidden sm:inline">Simpan Survey Lapangan</span>
                    <span className="sm:hidden">Simpan Survey</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Full Resolution Photo Viewer Modal */}
      {previewPhoto && (
        <div className="fixed inset-0 z-60 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full overflow-hidden shadow-2xl border border-slate-800">
            <div className="p-4 border-b border-slate-100 flex items-center justify-between">
              <h4 className="font-bold text-slate-800 text-sm">{previewPhoto.title}</h4>
              <button onClick={() => setPreviewPhoto(null)} className="text-slate-400 hover:text-slate-700 p-1">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4 bg-slate-950 flex items-center justify-center">
              <img
                src={previewPhoto.url}
                alt={previewPhoto.title}
                className="max-h-[360px] max-w-full rounded-lg object-contain shadow-lg"
              />
            </div>
            <div className="p-3 px-4 bg-slate-50 border-t border-slate-100 flex items-center justify-between text-xs text-slate-600">
              <span>{previewPhoto.caption || 'Dokumentasi visual fisik lapangan'}</span>
              <button
                onClick={() => setPreviewPhoto(null)}
                className="px-3 py-1 bg-slate-200 text-slate-700 rounded font-semibold text-xs hover:bg-slate-300"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Alert Konfirmasi Keluar Form Survey (Cegah Data Ter-reset Tidak Sengaja) */}
      {showExitConfirmModal && (
        <div className="fixed inset-0 z-[80] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4 animate-in zoom-in-95 duration-150">
            <div className="flex items-start gap-3.5">
              <div className="w-11 h-11 rounded-2xl bg-amber-100 text-amber-600 flex items-center justify-center shrink-0 border border-amber-200 shadow-2xs">
                <AlertTriangle className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <h4 className="font-black text-slate-900 text-base">
                  Survey Belum Disimpan!
                </h4>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Data survey lapangan untuk calon pelanggan{' '}
                  <b className="text-slate-900">&quot;{name || computedCustomerName || 'Calon Pelanggan'}&quot;</b>{' '}
                  belum Anda simpan. Jika Anda keluar sekarang, seluruh data teknis,{' '}
                  <b className="text-blue-700">{allPoles.length} titik tiang</b>, dan kalkulasi RAB yang sudah dibuat akan{' '}
                  <b className="text-rose-600">ter-reset</b>.
                </p>
              </div>
            </div>

            <div className="p-3 bg-amber-50/80 border border-amber-200 rounded-xl text-[11px] text-amber-900 flex items-center gap-2">
              <span className="font-bold">⚠️ Perhatian:</span>
              <span>Pastikan klik &quot;Simpan Survey Lapangan&quot; jika ingin data tersimpan permanen ke sistem.</span>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowExitConfirmModal(false)}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition shadow-xs cursor-pointer flex items-center gap-1.5"
              >
                <span>Batal & Lanjut Mengisi</span>
              </button>
              <button
                type="button"
                onClick={handleConfirmExit}
                className="px-4 py-2 bg-white hover:bg-rose-50 text-rose-600 hover:text-rose-700 border border-slate-300 hover:border-rose-300 rounded-xl text-xs font-bold transition cursor-pointer"
              >
                <span>Keluar & Reset Data</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Dokumen Resmi Output RAB Paket 1 (JTM) & Paket 2 (JTR) */}
      {selectedRabDoc && (
        <RabDocumentModal
          isOpen={!!selectedRabDoc}
          onClose={() => setSelectedRabDoc(null)}
          survey={selectedRabDoc.survey}
          initialPaket={selectedRabDoc.paket}
          mode="rab"
        />
      )}
    </div>
  );
};
