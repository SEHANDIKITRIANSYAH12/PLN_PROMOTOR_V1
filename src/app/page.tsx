'use client';

import React, { useState, useEffect } from 'react';
import { usePromotorStore, loadStoredUsers } from '@/store/usePromotorStore';
import { startDbSync, cancelPendingSync } from '@/lib/clientSync';
import { canAccessPage } from '@/lib/permissions';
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
  const { currentPage, currentRole, setCurrentPage } = usePromotorStore();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  // Mode rail desktop: sidebar ditutup jadi lajur ikon. Tidak effect drawer mobile.
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  // Ambil data dari PostgreSQL sekali per sesi & pulihkan daftar user lokal tanpa SSR hydration mismatch.
  useEffect(() => {
    const storedUsers = loadStoredUsers();
    if (storedUsers) {
      usePromotorStore.setState({ users: storedUsers });
    }
    void startDbSync();
    return () => cancelPendingSync();
  }, []);

  const effectivePage = canAccessPage(currentRole, currentPage) ? currentPage : 'dashboard';

  useEffect(() => {
    if (!canAccessPage(currentRole, currentPage)) {
      setCurrentPage('dashboard');
    }
  }, [currentRole, currentPage, setCurrentPage]);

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
        <Navbar onToggleSidebar={() => setSidebarOpen(true)} />

        <main className="flex-1 p-4 lg:p-8 max-w-7xl w-full mx-auto print:p-0 print:m-0 print:max-w-none">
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

