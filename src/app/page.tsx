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
import { MasterKhsView } from '@/components/MasterKhsView';
import { MasterPengawasView } from '@/components/MasterPengawasView';
import { ContractView } from '@/components/ContractView';
import { MasterMaterialView } from '@/components/MasterMaterialView';
import { WorkOrderView } from '@/components/WorkOrderView';
import { PersetujuanWoView } from '@/components/PersetujuanWoView';
import { VendorPengambilanView } from '@/components/VendorPengambilanView';
import { ReservasiMaterialView } from '@/components/ReservasiMaterialView';
import { VerifikasiPengawasView } from '@/components/VerifikasiPengawasView';
import { WarehouseView } from '@/components/WarehouseView';
import { MutasiMaterialView } from '@/components/MutasiMaterialView';
import { SweepingMaterialView } from '@/components/SweepingMaterialView';
import { AnalisisKebutuhanMaterialView } from '@/components/AnalisisKebutuhanMaterialView';
import { AuditView } from '@/components/AuditView';
import { PengaturanView } from '@/components/PengaturanView';

export default function Home() {
  const { currentPage, currentRole, setCurrentPage, setCurrentUser, setUsers, showToast } = usePromotorStore();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  // Mode rail desktop: sidebar ditutup jadi lajur ikon. Tidak effect drawer mobile.
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  const [authState, setAuthState] = useState<'checking' | 'unauthenticated' | 'authenticated'>('checking');
  const [isDevMode, setIsDevMode] = useState(false);
  const [devUsers, setDevUsers] = useState<UserProfile[]>([]);
  const [dbOffline, setDbOffline] = useState(false);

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
      setDbOffline(false);
      setAuthState('authenticated');
      void startDbSync();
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
          setCurrentUser(json.user);
          void saveCachedAuthSession(json.user, {
            isDevMode: Boolean(json.isDevMode),
            devUsers: Array.isArray(json.devUsers) ? json.devUsers : [],
          });
          setAuthState('authenticated');
          void startDbSync();
        } else {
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
    void startDbSync();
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

  const effectivePage = canAccessPage(currentRole, currentPage) ? currentPage : 'dashboard';

  useEffect(() => {
    if (authState === 'authenticated' && !canAccessPage(currentRole, currentPage)) {
      setCurrentPage('dashboard');
    }
  }, [authState, currentRole, currentPage, setCurrentPage]);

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

  return (
    <div className="min-h-screen bg-slate-100 flex">
      {/* Sidebar Navigation */}
      <Sidebar
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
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
          {effectivePage === 'stok-gudang'              && <WarehouseView />}
          {effectivePage === 'mutasi-material'          && <MutasiMaterialView />}
          {effectivePage === 'analisis-material'        && <AnalisisKebutuhanMaterialView />}

          {/* 5. MASTER DATA & STANDAR */}
          {effectivePage === 'kontrak'         && <ContractView />}
          {effectivePage === 'master-material' && <MasterMaterialView />}
          {effectivePage === 'pengawas'   && <MasterPengawasView />}
          {effectivePage === 'khs'        && <MasterKhsView />}
          {effectivePage === 'std'        && <StandardConstructionView />}
          {effectivePage === 'audit'      && <AuditView />}
          {effectivePage === 'pengaturan' && <PengaturanView />}
        </main>
      </div>
    </div>
  );
}
