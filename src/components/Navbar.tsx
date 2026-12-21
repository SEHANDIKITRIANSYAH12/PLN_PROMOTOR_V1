'use client';

import React, { useState, useEffect } from 'react';
import { usePromotorStore } from '@/store/usePromotorStore';
import { syncNowAndReload } from '@/lib/clientSync';
import {
  getOfflineSyncStats,
  subscribeOfflineSyncStats,
  saveCachedAuthSession,
  idbDeleteSyncConflict,
  idbGetSyncConflicts,
  type OfflineSyncStats,
  type SyncConflictRecord,
} from '@/lib/offlineDb';
import { Role, UserProfile } from '@/types';
import { RefreshCw, ChevronDown, Check, LogOut, Menu, KeyRound, X, WifiOff, CloudUpload, AlertTriangle, Download } from 'lucide-react';

interface NavbarProps {
  onToggleSidebar: () => void;
  isDevMode?: boolean;
  devUsers?: UserProfile[];
  onLogout?: () => void | Promise<void>;
}

export const Navbar: React.FC<NavbarProps> = ({
  onToggleSidebar,
  isDevMode = false,
  devUsers,
  onLogout,
}) => {
  const { currentRole, currentUser, setCurrentUser, users, surveys, currentPage, toastMessage, clearToast, showToast } = usePromotorStore();
  const [isRbacOpen, setIsRbacOpen] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [offlineStats, setOfflineStats] = useState<OfflineSyncStats>(() => getOfflineSyncStats());
  const [switchingId, setSwitchingId] = useState<string | null>(null);
  const [isPwdModalOpen, setIsPwdModalOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingPwd, setSavingPwd] = useState(false);
  const [syncConflicts, setSyncConflicts] = useState<SyncConflictRecord[]>([]);
  const [isConflictModalOpen, setIsConflictModalOpen] = useState(false);

  useEffect(() => {
    return subscribeOfflineSyncStats((next) => setOfflineStats(next));
  }, []);

  useEffect(() => {
    let active = true;
    void idbGetSyncConflicts().then((conflicts) => {
      if (active) setSyncConflicts(conflicts.sort((a, b) => b.createdAt - a.createdAt));
    });
    return () => { active = false; };
  }, [offlineStats.conflictCount]);

  const downloadConflict = (conflict: SyncConflictRecord) => {
    const blob = new Blob([JSON.stringify(conflict, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `konflik-sync-${conflict.slice}-${conflict.createdAt}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const dismissConflict = async (id: string) => {
    await idbDeleteSyncConflict(id);
    setSyncConflicts((current) => current.filter((item) => item.id !== id));
    showToast('Salinan konflik lokal dihapus dari perangkat. Pastikan perubahan yang diperlukan sudah dicatat.');
  };

  const offlineDraftSurveyCount = (surveys || []).filter((s) => s.isOfflineDraft).length;
  const totalPendingLocal = offlineStats.pendingMediaCount + offlineStats.dirtySliceCount + offlineDraftSurveyCount;

  const switchableUsers = (users && users.length > 0 ? users : devUsers || []).filter(
    (u) => u.status === 'AKTIF'
  );

  const handleDevSwitch = async (u: UserProfile) => {
    if (!isDevMode) return;
    setSwitchingId(u.id);
    try {
      const res = await fetch('/api/auth/dev-switch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: u.id }),
      });
      const json = (await res.json()) as { success?: boolean; user?: UserProfile; message?: string };
      if (!res.ok || !json.success || !json.user) {
        showToast(`⚠️ ${json.message || 'Gagal mengganti akun simulasi'}`);
        return;
      }
      setCurrentUser(json.user);
      void saveCachedAuthSession(json.user, { isDevMode, devUsers });
      setIsRbacOpen(false);
      showToast(`Hak akses berganti ke: ${json.user.name} (${json.user.role})`);
    } catch {
      showToast('⚠️ Gagal menghubungi server saat ganti role dev.');
    } finally {
      setSwitchingId(null);
    }
  };

  const handleChangeOwnPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 12) {
      showToast('⚠️ Password baru minimal 12 karakter.');
      return;
    }
    if (newPassword !== confirmPassword) {
      showToast('⚠️ Konfirmasi password baru tidak cocok.');
      return;
    }
    setSavingPwd(true);
    try {
      const res = await fetch('/api/auth/password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const json = (await res.json()) as { success?: boolean; message?: string };
      if (!res.ok || !json.success) {
        showToast(`⚠️ ${json.message || 'Gagal mengganti password.'}`);
        return;
      }
      showToast('✓ Password akun Anda berhasil diperbarui.');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setIsPwdModalOpen(false);
    } catch {
      showToast('⚠️ Gagal menghubungi server.');
    } finally {
      setSavingPwd(false);
    }
  };

  const titles: Record<string, { title: string; sub: string }> = {
    dashboard: { title: 'DASHBOARD PROMOTOR', sub: 'Ringkasan alur survey, daftung, Work Order, dan eksekusi lapangan' },
    survey: { title: 'SURVEY PELANGGAN', sub: 'Proses survey lapangan & kalkulasi material otomatis' },
    pradaftung: { title: 'POTENSI DAFTUNG', sub: 'Verifikasi data AP2T & prakiraan potensi calon pelanggan sebelum masuk daftar tunggu' },
    daftung: { title: 'DAFTAR TUNGGU (DAFTUNG)', sub: 'Monitoring SLA & verifikasi data pelanggan AP2T' },
    wo: { title: 'WORK ORDER (WO)', sub: 'Penerbitan perintah kerja & alokasi kontrak vendor' },
    'persetujuan-wo': { title: 'PERSETUJUAN WORK ORDER', sub: 'Approval Asman atas WO, penerbitan nomor WO, & beban pagu kontrak rekanan' },
    'reservasi-material': { title: 'RESERVASI MATERIAL GUDANG', sub: 'Alokasi stok gudang PLN, nomor reservasi ERP/SAP, substitusi & penahanan material' },
    'verifikasi-pengawas': { title: 'VERIFIKASI & PROGRES LAPANGAN', sub: 'Verifikasi fisik Surat Jalan, monitoring progres fisik (%), dan opname realisasi/retur' },
    'vendor-ambil': { title: 'MENU VENDOR PELAKSANA', sub: 'Pengambilan material di gudang, penerimaan Surat Jalan, & laporan progres pekerjaan' },
    'stok-gudang': { title: 'GUDANG & LOGISTIK', sub: 'Stok fisik gudang & sinkronisasi SAP' },
    'mutasi-material': { title: 'MUTASI MATERIAL (GI SAP)', sub: 'Pergerakan material gudang ke GI/SAP: nomor reservasi, surat jalan, dan posting GI Sistem/Non-Sistem' },
    'sweeping-material': { title: 'SWEEPING MATERIAL', sub: 'Rekonsiliasi material pengambilan (TUG-9) vs terpasang vs pengembalian/bongkaran (TUG-10)' },
    'analisis-material': { title: 'ANALISIS KEBUTUHAN MATERIAL', sub: 'Neraca ketersediaan material: Potensi Daftung, Reservasi vs Stok Fisik Gudang' },
    kontrak: { title: 'MASTER KONTRAK (KHS)', sub: 'SPK rekanan, pagu anggaran, tautan pengawas, dan realisasi terpakai dari Work Order' },
    'master-material': { title: 'KONTRAK PENGADAAN MATERIAL', sub: 'SPK pabrikan, HPS/RAB Nodin, masa kontrak, & rincian pasokan material ke gudang UP3' },
    pengawas: { title: 'MASTER PENGAWAS', sub: 'Data pengawas teknik 1 & 2, unit kerja, dan cakupan wilayah pengawasan' },
    khs: { title: 'MASTER HS WO PAKET 1 & 2', sub: 'Katalog harga satuan material dan jasa distribusi UP3 Banten Selatan' },
    audit: { title: 'AUDIT LOG AKTIVITAS', sub: 'Jejak rekam historis setiap aktivitas sistem' },
    std: { title: 'STANDAR KONSTRUKSI', sub: 'Master matriks konstruksi TM/TR & BOM' },
    pengaturan: { title: 'PENGATURAN SISTEM', sub: 'Manajemen akun pengguna dan konfigurasi sistem' },
  };

  const headerInfo = titles[currentPage] || { title: 'PROMOTOR PLN', sub: 'Sistem Monitoring & Material Kontrol' };

  const getRoleBadgeStyle = (role: Role) => {
    switch (role) {
      case 'Super Admin':
        return { badge: 'Super Admin', color: 'bg-purple-100 text-purple-700 border-purple-200' };
      case 'Admin Survey':
        return { badge: 'Admin Survey', color: 'bg-sky-100 text-sky-700 border-sky-200' };
      case 'Admin Daftung':
        return { badge: 'Admin Daftung', color: 'bg-violet-100 text-violet-700 border-violet-200' };
      case 'Admin WO':
        return { badge: 'Admin WO', color: 'bg-blue-100 text-blue-700 border-blue-200' };
      case 'Pengawas':
        return { badge: 'Pengawas', color: 'bg-teal-100 text-teal-700 border-teal-200' };
      case 'Vendor':
        return { badge: 'Vendor', color: 'bg-amber-100 text-amber-800 border-amber-200' };
      case 'Admin Gudang':
        return { badge: 'Admin Gudang', color: 'bg-emerald-100 text-emerald-700 border-emerald-200' };
      case 'Approval':
        return { badge: 'Asman (Approval)', color: 'bg-rose-100 text-rose-700 border-rose-200' };
      default:
        return { badge: role, color: 'bg-slate-100 text-slate-700 border-slate-200' };
    }
  };

  return (
    <>
      <header className="h-14 sm:h-20 bg-white border-b border-slate-200/80 sticky top-0 z-20 px-3 sm:px-6 lg:px-8 flex items-center justify-between gap-2 shadow-2xs print:hidden">
        {/* Left: Module Title & Breadcrumbs */}
        <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
          <button 
            onClick={onToggleSidebar}
            className="p-2 -ml-1 rounded-lg text-slate-600 hover:bg-slate-100 lg:hidden shrink-0 cursor-pointer"
            aria-label="Toggle menu"
          >
            <Menu className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <h1 className="text-xs sm:text-base lg:text-lg font-black text-slate-900 tracking-tight uppercase truncate">
              {headerInfo.title}
            </h1>
            <p className="text-[11px] text-slate-500 font-medium hidden sm:block truncate">
              {headerInfo.sub}
            </p>
          </div>
        </div>

        {/* Right: PLN Unit Badge, Sync Data Button, and RBAC User Switcher Dropdown */}
        <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
          {/* PLN UP3 Banten Selatan Small Logo Badge */}
          <div className="hidden md:flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-700 text-xs">
            <img
              src="/Logo_PLN.png"
              alt="PLN Logo"
              className="h-5 w-auto object-contain shrink-0"
            />
            <span className="font-bold text-[11px] text-slate-800">PLN UP3 BANTEN SELATAN</span>
          </div>

          {/* Indikator Live Mode Offline / Antrean Foto & Data */}
          {!offlineStats.isOnline ? (
            <div
              className="px-2.5 py-1.5 rounded-lg bg-amber-50 border border-amber-300 text-amber-900 text-[11px] font-bold flex items-center gap-1.5 shadow-2xs"
              title="Perangkat tidak terhubung ke internet. Seluruh input & foto disimpan aman di memori IndexedDB HP dan otomatis terkirim saat mendapat sinyal."
            >
              <WifiOff className="w-3.5 h-3.5 text-amber-600 shrink-0" />
              <span>Mode Offline</span>
              {(offlineStats.pendingMediaCount > 0 || offlineStats.dirtySliceCount > 0) && (
                <span className="hidden sm:inline px-1.5 py-0.2 rounded-full bg-amber-200/80 text-amber-950 text-[10px] font-extrabold">
                  {offlineStats.pendingMediaCount > 0 ? `${offlineStats.pendingMediaCount} Foto · ` : ''}
                  {Math.max(1, offlineStats.dirtySliceCount + offlineDraftSurveyCount)} Tersimpan di HP
                </span>
              )}
            </div>
          ) : offlineStats.isUploadingMedia ? (
            <div className="px-2.5 py-1.5 rounded-lg bg-blue-50 border border-blue-200 text-blue-800 text-[11px] font-bold flex items-center gap-1.5 shadow-2xs">
              <CloudUpload className="w-3.5 h-3.5 text-blue-600 animate-bounce shrink-0" />
              <span className="hidden sm:inline">
                Mengunggah {offlineStats.pendingMediaCount} Foto...
              </span>
            </div>
          ) : null}

          {offlineStats.conflictCount > 0 && (
            <button
              type="button"
              onClick={() => setIsConflictModalOpen(true)}
              className="px-2 py-1.5 rounded-lg border border-rose-300 bg-rose-50 text-rose-800 text-[11px] font-bold flex items-center gap-1.5 cursor-pointer"
              title="Ada perubahan lokal yang berbenturan. Buka untuk meninjau dan mengunduh salinannya."
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Konflik {offlineStats.conflictCount}</span>
              <span className="sm:hidden">{offlineStats.conflictCount}</span>
            </button>
          )}

          {/* Sync Data Button */}
          <button
            type="button"
            disabled={isSyncing || !offlineStats.isOnline}
            onClick={async () => {
              if (!offlineStats.isOnline) {
                showToast('📶 Perangkat sedang offline. Data Anda sudah aman di HP dan akan disinkronkan saat ada sinyal.');
                return;
              }
              setIsSyncing(true);
              const ok = await syncNowAndReload();
              setIsSyncing(false);
              if (ok) {
                showToast('✓ Sinkronisasi foto & database PostgreSQL berhasil');
              } else {
                showToast('⚠️ Sebagian perubahan belum diterima. Tinjau panel Konflik atau pesan validasi sebelum mengulang sinkronisasi.');
              }
            }}
            title={
              !offlineStats.isOnline
                ? 'Menunggu koneksi internet untuk sinkronisasi ke server'
                : totalPendingLocal > 0
                ? 'Klik untuk mengunggah antrean data & foto lokal ke server sekarang'
                : 'Sinkronkan data terbaru dengan PostgreSQL'
            }
            className={`px-2.5 sm:px-3.5 py-2 sm:py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-2 shadow-2xs transition cursor-pointer disabled:opacity-55 ${
              offlineStats.isOnline && totalPendingLocal > 0
                ? 'border-blue-300 bg-blue-50 hover:bg-blue-100 text-blue-800 font-bold'
                : 'border-slate-200/90 bg-white hover:bg-slate-50 text-slate-700'
            }`}
          >
            {offlineStats.isOnline && totalPendingLocal === 0 && !isSyncing && (
              <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" title="Online & Tersinkron" />
            )}
            <RefreshCw className={`w-4 h-4 sm:w-3.5 sm:h-3.5 ${offlineStats.isOnline && totalPendingLocal > 0 ? 'text-blue-600' : 'text-slate-500'} ${isSyncing ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">
              {isSyncing
                ? 'Menyinkronkan...'
                : offlineStats.isOnline && totalPendingLocal > 0
                ? `Sync Sekarang (${offlineStats.pendingMediaCount > 0 ? `${offlineStats.pendingMediaCount} Foto` : 'Pending'})`
                : 'Sync Data'}
            </span>
          </button>

          {/* RBAC User Account Trigger */}
          <div className="relative">
            <button
              onClick={() => setIsRbacOpen(!isRbacOpen)}
              className="flex items-center gap-1.5 sm:gap-2.5 p-1 sm:p-1.5 sm:pl-2.5 pr-1.5 sm:pr-2 rounded-xl border border-slate-200/90 bg-white hover:bg-slate-50 shadow-2xs transition text-left cursor-pointer"
            >
              <div className="w-8 h-8 rounded-full bg-amber-100 border border-amber-300 flex items-center justify-center text-xs shadow-2xs shrink-0">
                {currentUser?.role === 'Vendor' ? '🏢' : currentUser?.role === 'Pengawas' ? '👷' : currentUser?.role === 'Approval' ? '👔' : '👨‍💼'}
              </div>
              <div className="hidden sm:block">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-slate-800">{currentUser?.name || 'Pengguna'}</span>
                  <span className={`text-[9.5px] font-bold px-1.5 py-0.2 rounded border ${getRoleBadgeStyle(currentRole).color}`}>
                    {getRoleBadgeStyle(currentRole).badge}
                  </span>
                </div>
                <div className="text-[10px] text-slate-400 font-medium truncate max-w-[180px]">
                  {currentUser?.unit || currentUser?.vendorName || 'PLN UP3 Banten Selatan'}
                </div>
              </div>
              <ChevronDown className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-slate-400" />
            </button>

            {/* Account & Dev RBAC Modal Dropdown */}
            {isRbacOpen && (
              <>
                <div
                  className="fixed inset-0 z-40 sm:hidden"
                  onClick={() => setIsRbacOpen(false)}
                />
                <div className="fixed sm:absolute left-3 right-3 sm:left-auto sm:right-0 top-15 sm:top-14 sm:w-88 bg-white rounded-2xl shadow-2xl border border-slate-200 p-3.5 sm:p-4 z-50 animate-in fade-in slide-in-from-top-2 duration-150">
                <div className="pb-3 border-b border-slate-100">
                  <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                    AKUN AKTIF (@{currentUser?.username || '-'})
                  </div>
                  <div className="text-xs font-bold text-slate-900 mt-1">{currentUser?.name || 'Pengguna'}</div>
                  <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                    {currentUser?.role} • {currentUser?.unit || currentUser?.vendorName || 'PLN UP3 Banten Selatan'}
                  </div>
                </div>

                {isDevMode && (
                  <>
                    <div className="pt-2.5 pb-1 text-[10px] font-bold text-amber-700 uppercase tracking-wider">
                      Mode Dev: Simulasi Ganti Role (Localhost)
                    </div>
                    <div className="py-1.5 space-y-1.5 max-h-72 overflow-y-auto">
                      {switchableUsers.map((u) => {
                        const isSelected = currentUser?.id === u.id;
                        const badgeInfo = getRoleBadgeStyle(u.role);
                        return (
                          <button
                            key={u.id}
                            type="button"
                            disabled={switchingId === u.id}
                            onClick={() => void handleDevSwitch(u)}
                            className={`
                              w-full p-2 rounded-xl border flex items-center justify-between text-left transition-all cursor-pointer
                              ${isSelected
                                ? 'bg-blue-50/70 border-blue-300 shadow-2xs'
                                : 'bg-white border-slate-100 hover:bg-slate-50 hover:border-slate-200'}
                            `}
                          >
                            <div className="flex items-center gap-2.5 min-w-0 pr-2">
                              <div className="w-7 h-7 rounded-full bg-slate-100 flex items-center justify-center text-xs shrink-0">
                                {u.role === 'Vendor' ? '🏢' : u.role === 'Pengawas' ? '👷' : u.role === 'Approval' ? '👔' : '👤'}
                              </div>
                              <div className="min-w-0">
                                <div className="text-xs font-bold text-slate-800 truncate">{u.name}</div>
                                <div className="text-[10px] text-slate-400 truncate">{u.unit || u.vendorName || u.role}</div>
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              <span className={`text-[9.5px] font-bold px-1.5 py-0.5 rounded border ${badgeInfo.color}`}>
                                {badgeInfo.badge}
                              </span>
                              {isSelected && <Check className="w-3.5 h-3.5 text-blue-600 stroke-[3]" />}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </>
                )}

                <div className="pt-3 mt-1 border-t border-slate-100 flex items-center justify-between gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      setIsRbacOpen(false);
                      setIsPwdModalOpen(true);
                    }}
                    className="px-2.5 py-1.5 text-slate-700 hover:bg-slate-100 border border-slate-200 rounded-lg font-semibold text-xs flex items-center gap-1.5 cursor-pointer"
                  >
                    <KeyRound className="w-3.5 h-3.5 text-blue-600" /> Ganti Password
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsRbacOpen(false);
                      if (onLogout) void onLogout();
                    }}
                    className="px-2.5 py-1.5 text-rose-600 hover:bg-rose-50 border border-rose-200 rounded-lg font-bold text-xs flex items-center gap-1 cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" /> Keluar
                  </button>
                </div>
              </div>
              </>
            )}
          </div>
        </div>
      </header>

      {isConflictModalOpen && (
        <div className="fixed inset-0 bg-black/55 z-50 flex items-center justify-center p-4 backdrop-blur-xs">
          <div className="bg-white rounded-2xl max-w-2xl w-full max-h-[85vh] overflow-hidden shadow-2xl border border-rose-200 flex flex-col">
            <div className="p-4 bg-rose-50 border-b border-rose-100 flex items-start justify-between gap-4">
              <div>
                <div className="flex items-center gap-2 text-rose-900 font-black text-sm">
                  <AlertTriangle className="w-4 h-4" /> Perubahan berbenturan dengan server
                </div>
                <p className="text-xs text-rose-800 mt-1">Data server terbaru sudah dimuat. Salinan lokal disimpan di perangkat agar perubahan Anda dapat ditinjau dan dicatat ulang bila diperlukan.</p>
              </div>
              <button type="button" onClick={() => setIsConflictModalOpen(false)} className="p-1 text-slate-500 hover:text-slate-900 cursor-pointer" aria-label="Tutup konflik">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 overflow-y-auto space-y-3">
              {syncConflicts.length === 0 ? (
                <p className="text-xs text-slate-500">Tidak ada konflik yang tersimpan.</p>
              ) : syncConflicts.map((conflict) => (
                <article key={conflict.id} className="border border-slate-200 rounded-xl p-3 space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className="text-xs font-black text-slate-800">Data {conflict.slice}</h3>
                      <p className="text-[11px] text-slate-500">{new Date(conflict.createdAt).toLocaleString('id-ID')} · Kunci: {conflict.itemKeys.length ? conflict.itemKeys.join(', ') : 'perubahan umum'}</p>
                    </div>
                    <button type="button" onClick={() => downloadConflict(conflict)} className="shrink-0 px-2.5 py-1.5 rounded-lg border border-blue-200 bg-blue-50 text-blue-800 text-[11px] font-bold flex items-center gap-1.5 cursor-pointer">
                      <Download className="w-3.5 h-3.5" /> Unduh salinan
                    </button>
                  </div>
                  <p className="text-[11px] text-slate-600">{conflict.message}</p>
                  <details className="text-[11px]">
                    <summary className="cursor-pointer font-bold text-slate-700">Lihat data lokal dan data server</summary>
                    <div className="grid md:grid-cols-2 gap-2 mt-2">
                      <div><p className="font-bold mb-1">Salinan lokal</p><pre className="max-h-48 overflow-auto rounded-lg bg-slate-950 text-slate-100 p-2 text-[10px] whitespace-pre-wrap break-all">{JSON.stringify(conflict.localPayload, null, 2)}</pre></div>
                      <div><p className="font-bold mb-1">Data server</p><pre className="max-h-48 overflow-auto rounded-lg bg-slate-950 text-slate-100 p-2 text-[10px] whitespace-pre-wrap break-all">{JSON.stringify(conflict.serverPayload, null, 2)}</pre></div>
                    </div>
                  </details>
                  <div className="flex justify-end">
                    <button type="button" onClick={() => void dismissConflict(conflict.id)} className="px-2.5 py-1.5 rounded-lg text-slate-600 hover:bg-slate-100 text-[11px] font-semibold cursor-pointer">Hapus salinan setelah ditinjau</button>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Modal Ganti Password Pribadi */}
      {isPwdModalOpen && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4 backdrop-blur-xs">
          <div className="bg-white rounded-2xl max-w-sm w-full overflow-hidden shadow-2xl border border-slate-200">
            <div className="p-4 bg-slate-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2 font-bold text-xs">
                <KeyRound className="w-4 h-4 text-blue-400" />
                <span>Ganti Password (@{currentUser?.username})</span>
              </div>
              <button
                type="button"
                onClick={() => setIsPwdModalOpen(false)}
                className="p-1 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleChangeOwnPassword} className="p-4 space-y-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Password Saat Ini *</label>
                <input
                  type="password"
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Password Baru (min. 12 karakter) *</label>
                <input
                  type="password"
                  required
                  minLength={12}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Ulangi Password Baru *</label>
                <input
                  type="password"
                  required
                  minLength={12}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300"
                />
              </div>
              <div className="pt-2 border-t border-slate-100 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsPwdModalOpen(false)}
                  className="px-3.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingPwd}
                  className="px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-bold cursor-pointer"
                >
                  {savingPwd ? 'Menyimpan...' : 'Simpan Password'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Centralized Toast Notification */}
      {toastMessage && (
        <div className="fixed bottom-4 sm:bottom-6 left-3 right-3 sm:left-auto sm:right-6 sm:max-w-md z-50 flex items-center justify-between gap-3 bg-slate-900 text-white px-4 py-3 rounded-xl shadow-2xl border border-slate-700 animate-in fade-in slide-in-from-bottom-3 duration-200">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-2 h-2 rounded-full bg-emerald-400 animate-ping shrink-0"></div>
            <span className="text-xs font-medium leading-snug">{toastMessage}</span>
          </div>
          <button 
            onClick={clearToast}
            className="text-slate-400 hover:text-white text-xs p-1 shrink-0 cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}
    </>
  );
};
