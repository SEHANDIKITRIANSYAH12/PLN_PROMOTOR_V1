'use client';

import React, { useState, useEffect } from 'react';
import { usePromotorStore } from '@/store/usePromotorStore';
import { startDbSync, resetDbSync, clearLocalSyncCache, flushPendingAndWait } from '@/lib/clientSync';
import {
  saveCachedAuthSession,
  loadCachedAuthSession,
  clearCachedAuthSession,
} from '@/lib/offlineDb';
import { canAccessPage } from '@/lib/permissions';
import type { UserProfile } from '@/types';
import { LoginView } from '@/components/LoginView';
import { Sidebar } from '@/components/Sidebar';
import { Navbar } from '@/components/Navbar';
import { DashboardView } from '@/components/DashboardView';
import { SurveyView } from '@/components/SurveyView';
import { PraDaftungView } from '@/components/PraDaftungView';
import { DaftungView } from '@/components/DaftungView';
import { StandardConstructionView } from '@/components/StandardConstructionView';
import { MasterPenyulangUlpView } from '@/components/MasterPenyulangUlpView';
import { MasterKhsView } from '@/components/MasterKhsView';
import { MasterPengawasView } from '@/components/MasterPengawasView';
import { ContractView } from '@/components/ContractView';
import { MasterMaterialView } from '@/components/MasterMaterialView';
import { WorkOrderView } from '@/components/WorkOrderView';
import { PersetujuanWoView } from '@/components/PersetujuanWoView';
import { VendorPengambilanView } from '@/components/VendorPengambilanView';
import { ReservasiMaterialView } from '@/components/ReservasiMaterialView';
import { VerifikasiPengawasView } from '@/components/VerifikasiPengawasView';
import { StokAnalisisView } from '@/components/StokAnalisisView';
import { MutasiMaterialView } from '@/components/MutasiMaterialView';
import { SweepingMaterialView } from '@/components/SweepingMaterialView';
import { AuditView } from '@/components/AuditView';
import { PengaturanView } from '@/components/PengaturanView';

export default function Home() {
  const { currentPage, currentRole, currentUser, setCurrentPage, setCurrentUser, setUsers, showToast } = usePromotorStore();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  // Mode rail desktop: sidebar ditutup jadi lajur ikon. Tidak effect drawer mobile.
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  const [authState, setAuthState] = useState<'checking' | 'unauthenticated' | 'authenticated'>('checking');
  const [isDevMode, setIsDevMode] = useState(false);
  const [devUsers, setDevUsers] = useState<UserProfile[]>([]);
  const [dbOffline, setDbOffline] = useState(false);

  const startSyncForUser = async (user: UserProfile) => {
    const ownerKey = 'promotor_pln_sync_owner_v1';
    let owner: string | null = null;
    try { owner = localStorage.getItem(ownerKey); } catch { /* storage may be unavailable */ }
    if (owner && owner !== user.id) await clearLocalSyncCache();
    if (!owner) await clearLocalSyncCache();
    try { localStorage.setItem(ownerKey, user.id); } catch { /* storage may be unavailable */ }
    startDbSync();
  };

  useEffect(() => {
    let active = true;

    const tryRestoreOfflineSession = async () => {
      const cached = await loadCachedAuthSession();
      if (!active) return false;
      if (!cached?.user) return false;

      setIsDevMode(Boolean(cached.isDevMode));
      if (Array.isArray(cached.devUsers) && cached.devUsers.length > 0) {
        setDevUsers(cached.devUsers);
        setUsers(cached.devUsers);
      }
      setCurrentUser(cached.user);
      try { localStorage.setItem('promotor_pln_sync_owner_v1', cached.user.id); } catch { /* storage may be unavailable */ }
      setDbOffline(false);
      setAuthState('authenticated');
      await startSyncForUser(cached.user);
      showToast(`📶 Mode Offline Aktif — masuk menggunakan sesi tersimpan (${cached.user.name}).`);
      return true;
    };

    const checkAuth = async () => {
      // Jika perangkat benar-benar tidak ada sinyal saat dibuka di lapangan, langsung pulihkan sesi lokal tanpa jeda timeout
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        const restored = await tryRestoreOfflineSession();
        if (!restored && active) {
          setDbOffline(true);
          setAuthState('unauthenticated');
        }
        return;
      }

      try {
        const res = await fetch('/api/auth/me', { cache: 'no-store' });
        const json = (await res.json()) as {
          authenticated?: boolean;
          user?: UserProfile | null;
          isDevMode?: boolean;
          devUsers?: UserProfile[];
        };
        if (!active) return;

        setIsDevMode(Boolean(json.isDevMode));
        setDevUsers(Array.isArray(json.devUsers) ? json.devUsers : []);
        if (Array.isArray(json.devUsers) && json.devUsers.length > 0) {
          setUsers(json.devUsers);
        }

        if (res.status === 503) {
          const restored = await tryRestoreOfflineSession();
          if (!restored && active) {
            setDbOffline(true);
            setAuthState('unauthenticated');
          }
          return;
        }

        setDbOffline(false);
        if (json.authenticated && json.user) {
          const priorSession = await loadCachedAuthSession();
          if (priorSession && priorSession.user.id !== json.user.id) await clearLocalSyncCache();
          if (priorSession?.user.id === json.user.id) {
            try { localStorage.setItem('promotor_pln_sync_owner_v1', json.user.id); } catch { /* storage may be unavailable */ }
          }
          setCurrentUser(json.user);
          void saveCachedAuthSession(json.user, {
            isDevMode: Boolean(json.isDevMode),
            devUsers: Array.isArray(json.devUsers) ? json.devUsers : [],
          });
          setAuthState('authenticated');
          await startSyncForUser(json.user);
        } else {
          const priorSession = await loadCachedAuthSession();
          if (priorSession) {
            try { localStorage.setItem('promotor_pln_sync_owner_v1', priorSession.user.id); } catch { /* storage may be unavailable */ }
          }
          void clearCachedAuthSession();
          resetDbSync();
          setAuthState('unauthenticated');
        }
      } catch {
        if (!active) return;
        const restored = await tryRestoreOfflineSession();
        if (!restored && active) {
          setDbOffline(true);
          setAuthState('unauthenticated');
        }
      }
    };

    void checkAuth();

    return () => {
      active = false;
      resetDbSync();
    };
  }, [setCurrentUser, setUsers, showToast]);

  const handleLoginSuccess = (user: UserProfile) => {
    setCurrentUser(user);
    void saveCachedAuthSession(user, { isDevMode, devUsers });
    setAuthState('authenticated');
    void startSyncForUser(user);
  };

  const handleLogout = async () => {
    await flushPendingAndWait();
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // tetap bersihkan sesi lokal
    }
    await clearCachedAuthSession();
    await clearLocalSyncCache();
    resetDbSync();
    setAuthState('unauthenticated');
  };

  const effectivePage = canAccessPage(currentRole, currentPage, currentUser?.modulePermissions) ? currentPage : 'dashboard';

  useEffect(() => {
    if (authState === 'authenticated' && !canAccessPage(currentRole, currentPage, currentUser?.modulePermissions)) {
      setCurrentPage('dashboard');
    }
  }, [authState, currentRole, currentPage, currentUser?.modulePermissions, setCurrentPage]);

  if (authState === 'checking') {
    return (
      <div className="min-h-screen bg-slate-100 flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl border border-slate-200 px-6 py-5 shadow-sm flex items-center gap-3 text-xs font-semibold text-slate-700">
          <span className="w-4 h-4 rounded-full border-2 border-blue-600 border-t-transparent animate-spin" />
          <span>Memeriksa sesi login PROMOTOR...</span>
        </div>
      </div>
    );
  }

  if (authState === 'unauthenticated') {
    return (
      <LoginView
        isDevMode={isDevMode}
        devUsers={devUsers}
        dbOffline={dbOffline}
        onLoginSuccess={handleLoginSuccess}
      />
    );
  }

  if (currentUser.mustChangePass) {
    return <InitialPasswordChange user={currentUser} onComplete={(user) => {
      setCurrentUser(user);
      void saveCachedAuthSession(user, { isDevMode, devUsers });
    }} />;
  }

  return (
    <div className="min-h-screen bg-slate-100 flex">
      {/* Sidebar Navigation */}
      <Sidebar
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        onLogout={handleLogout}
        collapsed={sidebarCollapsed}
        onToggleCollapsed={() => setSidebarCollapsed((prev) => !prev)}
      />

      {/* Main Content Area */}
      <div className={`flex-1 flex flex-col min-w-0 print:pl-0 ${sidebarCollapsed ? 'lg:pl-20' : 'lg:pl-64'}`}>
        <Navbar
          onToggleSidebar={() => setSidebarOpen(true)}
          isDevMode={isDevMode}
          devUsers={devUsers}
          onLogout={handleLogout}
        />

        <main className="flex-1 p-3 sm:p-5 lg:p-8 max-w-7xl w-full mx-auto print:p-0 print:m-0 print:max-w-none">
          {/* 1. WORKSPACE */}
          {effectivePage === 'dashboard'        && <DashboardView />}
          {effectivePage === 'survey'           && <SurveyView />}
          {effectivePage === 'pradaftung'       && <PraDaftungView />}

          {/* 2. PELAKSANAAN */}
          {effectivePage === 'wo'               && <WorkOrderView />}
          {effectivePage === 'daftung'          && <DaftungView />}
          {effectivePage === 'persetujuan-wo'   && <PersetujuanWoView />}
          {effectivePage === 'vendor-ambil'     && <VendorPengambilanView />}
          {effectivePage === 'sweeping-material'   && <SweepingMaterialView />}

          {/* 3. PENGAWASAN & RESERVASI */}
          {effectivePage === 'reservasi-material'  && <ReservasiMaterialView />}
          {effectivePage === 'verifikasi-pengawas' && <VerifikasiPengawasView />}

          {/* 4. PERSEDIAAN */}
          {effectivePage === 'stok-gudang'              && <StokAnalisisView initialTab="stok" />}
          {effectivePage === 'mutasi-material'          && <MutasiMaterialView />}
          {effectivePage === 'analisis-material'        && <StokAnalisisView initialTab="analisis" />}

          {/* 5. MASTER DATA */}
          {effectivePage === 'kontrak'         && <ContractView />}
          {effectivePage === 'master-material' && <MasterMaterialView />}
          {effectivePage === 'khs'             && <MasterKhsView />}
          {effectivePage === 'pengawas'        && <MasterPengawasView />}
          {effectivePage === 'std'             && <StandardConstructionView />}
          {effectivePage === 'penyulang-ulp'   && <MasterPenyulangUlpView />}

          {/* 6. SISTEM */}
          {effectivePage === 'audit'           && <AuditView />}
          {effectivePage === 'pengaturan'      && <PengaturanView />}
        </main>
      </div>
    </div>
  );
}

function InitialPasswordChange({ user, onComplete }: { user: UserProfile; onComplete: (user: UserProfile) => void }) {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    if (password.length < 12) return setError('Gunakan password minimal 12 karakter.');
    if (password !== confirm) return setError('Konfirmasi password belum sama.');
    setSaving(true);
    try {
      const response = await fetch('/api/auth/password', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ newPassword: password }),
      });
      const json = await response.json();
      if (!response.ok || !json.success) throw new Error(json.message || 'Password gagal diperbarui.');
      onComplete({ ...user, mustChangePass: false });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Password gagal diperbarui.');
    } finally { setSaving(false); }
  };

  return <main className="min-h-screen bg-slate-100 flex items-center justify-center p-4">
    <form onSubmit={submit} className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-7 shadow-sm">
      <h1 className="text-xl font-bold text-slate-900">Buat password baru</h1>
      <p className="mt-2 text-sm text-slate-600">Akun {user.username} harus mengganti password awal sebelum menggunakan aplikasi.</p>
      <label className="mt-6 block text-sm font-medium">Password baru<input className="mt-1 w-full rounded-lg border p-3" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={12} /></label>
      <label className="mt-4 block text-sm font-medium">Ulangi password<input className="mt-1 w-full rounded-lg border p-3" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required minLength={12} /></label>
      {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
      <button className="mt-5 w-full rounded-lg bg-blue-700 p-3 font-semibold text-white disabled:opacity-60" disabled={saving}>{saving ? 'Menyimpan…' : 'Simpan password dan lanjutkan'}</button>
    </form>
  </main>;
}
