'use client';

import React, { useState, useEffect } from 'react';
import { Settings, Users, Database, RotateCcw, Plus, Trash2, Shield, Search, X, Check, Building2, UserCheck } from 'lucide-react';
import { usePromotorStore, deriveVendorOptions } from '@/store/usePromotorStore';
import { onSyncStatusChange, cancelPendingSync, clearLocalSyncCache, type SyncStatus } from '@/lib/clientSync';
import { Role, UserProfile } from '@/types';
import { Pagination } from '@/components/Pagination';
import { EditActionButton, DeleteActionButton } from '@/components/ActionIconButtons';
import { APP_MODULES, BUILT_IN_ROLES } from '@/lib/rbac';

type PengaturanTab = 'users' | 'roles' | 'konfigurasi';
type AccessRole = { name: string; modulePermissions: string[] };

const STATUS_DB: Record<SyncStatus, { label: string; cls: string }> = {
  off: {
    label: 'Belum terhubung',
    cls: 'bg-slate-50 border-slate-200 text-slate-600',
  },
  hydrating: {
    label: 'Mengambil data dari database…',
    cls: 'bg-amber-50 border-amber-200 text-amber-700',
  },
  live: {
    label: 'Terhubung ke PostgreSQL — setiap perubahan langsung tersimpan',
    cls: 'bg-emerald-50 border-emerald-200 text-emerald-700',
  },
  unavailable: {
    label: 'Database tidak terjangkau — aplikasi berjalan dengan seed in-memory',
    cls: 'bg-rose-50 border-rose-200 text-rose-700',
  },
};

export const PengaturanView: React.FC = () => {
  const [activeTab, setActiveTab] = useState<PengaturanTab>('users');
  const [statusDb, setStatusDb] = useState<SyncStatus>('off');
  const [resetting, setResetting] = useState(false);
  const { users, setUsers, addUser, updateUser, deleteUser, vendors, contracts, supervisors, currentRole, showToast } = usePromotorStore();
  const vendorOptions = React.useMemo(
    () =>
      deriveVendorOptions(
        vendors,
        contracts.map((c) => ({ vendorName: c.vendorName, jenisPekerjaan: c.jenisPekerjaan }))
      ),
    [vendors, contracts]
  );

  const [searchUser, setSearchUser] = useState('');
  const [filterRole, setFilterRole] = useState<string>('ALL');
  const [userPage, setUserPage] = useState(1);
  const [userPageSize, setUserPageSize] = useState(10);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [savingUser, setSavingUser] = useState(false);
  const [roles, setRoles] = useState<AccessRole[]>([]);
  const [roleName, setRoleName] = useState('');
  const [roleModules, setRoleModules] = useState<string[]>([]);
  const [editingRoleName, setEditingRoleName] = useState<string | null>(null);
  const [savingRole, setSavingRole] = useState(false);
  const normalizedRoleName = roleName.trim().toLocaleLowerCase('id-ID');
  const reservedRoleName = BUILT_IN_ROLES.some((role) => role.toLocaleLowerCase('id-ID') === normalizedRoleName);
  const duplicateRoleName = roles.some((role) => role.name.toLocaleLowerCase('id-ID') === normalizedRoleName && role.name !== editingRoleName);
  const roleNameError = normalizedRoleName && reservedRoleName
    ? 'Nama Super Admin sudah dicadangkan.'
    : normalizedRoleName && duplicateRoleName
    ? 'Nama role ini sudah digunakan.'
    : '';

  // Form State
  const [formName, setFormName] = useState('');
  const [formUsername, setFormUsername] = useState('');
  const [formPassword, setFormPassword] = useState('');
  const [formRole, setFormRole] = useState<Role>('Super Admin');
  const [formUnit, setFormUnit] = useState('');
  const [formNip, setFormNip] = useState('');
  const [formPhone, setFormPhone] = useState('');
  const [formEmail, setFormEmail] = useState('');
  const [formVendorId, setFormVendorId] = useState('');
  const [formSupervisorId, setFormSupervisorId] = useState('');
  const [formStatus, setFormStatus] = useState<'AKTIF' | 'NONAKTIF'>('AKTIF');

  const filteredUsers = (users || []).filter((u) => {
    if (filterRole !== 'ALL' && u.role !== filterRole) return false;
    if (searchUser.trim()) {
      const q = searchUser.toLowerCase();
      const matchName = u.name.toLowerCase().includes(q);
      const matchUser = u.username.toLowerCase().includes(q);
      const matchRole = u.role.toLowerCase().includes(q);
      const matchUnit = (u.unit || '').toLowerCase().includes(q);
      const matchVendor = (u.vendorName || '').toLowerCase().includes(q);
      return matchName || matchUser || matchRole || matchUnit || matchVendor;
    }
    return true;
  });

  const safeUserPage = Math.min(userPage, Math.max(1, Math.ceil(filteredUsers.length / userPageSize)));
  const paginatedUsers = filteredUsers.slice(
    (safeUserPage - 1) * userPageSize,
    safeUserPage * userPageSize
  );

  const handleOpenAddModal = () => {
    setEditingUserId(null);
    setFormName('');
    setFormUsername('');
    setFormPassword('');
    setFormRole('Super Admin');
    setFormUnit('UP3 Banten Selatan');
    setFormNip('');
    setFormPhone('');
    setFormEmail('');
    setFormVendorId('');
    setFormSupervisorId('');
    setFormStatus('AKTIF');
    setModalOpen(true);
  };

  const handleOpenEditModal = (u: UserProfile) => {
    setEditingUserId(u.id);
    setFormName(u.name);
    setFormUsername(u.username);
    setFormPassword('');
    setFormRole(u.role);
    setFormUnit(u.unit || '');
    setFormNip(u.nip || '');
    setFormPhone(u.phone || '');
    setFormEmail(u.email || '');
    setFormVendorId(u.vendorId || '');
    setFormSupervisorId(u.supervisorId || '');
    setFormStatus(u.status);
    setModalOpen(true);
  };

  const handleSaveUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formName.trim() || !formUsername.trim()) {
      showToast('⚠️ Nama dan Username wajib diisi!');
      return;
    }
    if (!editingUserId && formPassword.length < 6) {
      showToast('⚠️ Password pengguna baru minimal 6 karakter.');
      return;
    }
    if (editingUserId && formPassword.length > 0 && formPassword.length < 6) {
      showToast('⚠️ Password baru minimal 6 karakter.');
      return;
    }

    const matchedVendor = vendors.find((v) => v.id === formVendorId);
    const matchedSupervisor = supervisors.find((s) => s.id === formSupervisorId);

    const payload: Omit<UserProfile, 'id'> & { password?: string } = {
      name: formName.trim(),
      username: formUsername.trim().toLowerCase(),
      role: formRole,
      unit: formUnit.trim() || undefined,
      nip: formNip.trim() || undefined,
      phone: formPhone.trim() || undefined,
      email: formEmail.trim() || undefined,
      vendorId: formRole === 'Vendor' ? formVendorId : undefined,
      vendorName: formRole === 'Vendor' ? matchedVendor?.name : undefined,
      supervisorId: formRole === 'Pengawas' ? formSupervisorId : undefined,
      supervisorName: formRole === 'Pengawas' ? matchedSupervisor?.name : undefined,
      status: formStatus,
      ...(formPassword ? { password: formPassword } : {}),
    };

    setSavingUser(true);
    try {
      if (editingUserId) {
        const res = await fetch(`/api/users/${editingUserId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const json = (await res.json()) as { success?: boolean; user?: UserProfile; message?: string };
        if (!res.ok || !json.success || !json.user) {
          showToast(`⚠️ ${json.message || 'Gagal memperbarui user di database.'}`);
          return;
        }
        updateUser(editingUserId, json.user);
      } else {
        const res = await fetch('/api/users', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const json = (await res.json()) as { success?: boolean; user?: UserProfile; message?: string };
        if (!res.ok || !json.success || !json.user) {
          showToast(`⚠️ ${json.message || 'Gagal menyimpan user baru ke database.'}`);
          return;
        }
        addUser(json.user);
      }
      setModalOpen(false);
    } catch {
      showToast('⚠️ Gagal menghubungi server saat menyimpan user.');
    } finally {
      setSavingUser(false);
    }
  };

  const handleDeleteUser = async (u: UserProfile) => {
    if (u.role === 'Super Admin' && currentRole !== 'Super Admin') {
      showToast('⚠️ Hanya Super Admin yang berwenang menghapus akun Super Admin.');
      return;
    }
    if (!confirm(`Hapus pengguna "${u.name}" (${u.role})? Tindakan ini tidak dapat dibatalkan.`)) {
      return;
    }
    try {
      const res = await fetch(`/api/users/${u.id}`, { method: 'DELETE' });
      const json = (await res.json()) as { success?: boolean; message?: string };
      if (!res.ok || !json.success) {
        showToast(`⚠️ ${json.message || 'Gagal menghapus user di database.'}`);
        return;
      }
      deleteUser(u.id);
    } catch {
      showToast('⚠️ Gagal menghubungi server saat menghapus user.');
    }
  };

  useEffect(() => {
    const unsubscribe = onSyncStatusChange(setStatusDb);
    return () => {
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    let active = true;
    fetch('/api/users', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((json: { success?: boolean; users?: UserProfile[] } | null) => {
        if (active && json?.success && Array.isArray(json.users)) {
          setUsers(json.users);
        }
      })
      .catch(() => {
        // abaikan bila jaringan gagal
      });
    return () => {
      active = false;
    };
  }, [setUsers]);

  const refreshRoles = async () => {
    try {
      const res = await fetch('/api/roles', { cache: 'no-store' });
      const json = (await res.json()) as { success?: boolean; roles?: AccessRole[] };
      if (res.ok && json.success && Array.isArray(json.roles)) setRoles(json.roles);
    } catch { /* ditampilkan saat role dimuat kembali */ }
  };

  useEffect(() => {
    let active = true;
    fetch('/api/roles', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((json: { success?: boolean; roles?: AccessRole[] } | null) => {
        if (active && json?.success && Array.isArray(json.roles)) setRoles(json.roles);
      })
      .catch(() => { /* role dapat dimuat ulang saat disimpan */ });
    return () => { active = false; };
  }, []);

  const startNewRole = () => {
    setEditingRoleName(null);
    setRoleName('');
    setRoleModules([]);
  };

  const editRole = (role: AccessRole) => {
    setEditingRoleName(role.name);
    setRoleName(role.name);
    setRoleModules(role.modulePermissions);
  };

  const saveRole = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!roleName.trim() || roleNameError) return;
    setSavingRole(true);
    try {
      const endpoint = editingRoleName ? `/api/roles/${encodeURIComponent(editingRoleName)}` : '/api/roles';
      const res = await fetch(endpoint, {
        method: editingRoleName ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: roleName.trim(), modulePermissions: roleModules }),
      });
      const json = (await res.json()) as { success?: boolean; role?: AccessRole; message?: string };
      if (!res.ok || !json.success || !json.role) {
        showToast(`⚠️ ${json.message || 'Gagal menyimpan role.'}`);
        return;
      }
      await refreshRoles();
      if (editingRoleName && editingRoleName !== json.role.name) {
        const usersRes = await fetch('/api/users', { cache: 'no-store' });
        const usersJson = (await usersRes.json()) as { success?: boolean; users?: UserProfile[] };
        if (usersJson.success && usersJson.users) setUsers(usersJson.users);
      }
      editRole(json.role);
      showToast(`✓ Role ${json.role.name} berhasil disimpan.`);
    } catch {
      showToast('⚠️ Gagal menghubungi server saat menyimpan role.');
    } finally {
      setSavingRole(false);
    }
  };

  const deleteRole = async (role: AccessRole) => {
    if (!window.confirm(`Hapus role "${role.name}"? Role yang masih dipakai user tidak dapat dihapus.`)) return;
    try {
      const res = await fetch(`/api/roles/${encodeURIComponent(role.name)}`, { method: 'DELETE' });
      const json = (await res.json()) as { success?: boolean; message?: string };
      if (!res.ok || !json.success) {
        showToast(`⚠️ ${json.message || 'Gagal menghapus role.'}`);
        return;
      }
      setRoles((prev) => prev.filter((item) => item.name !== role.name));
      if (editingRoleName === role.name) startNewRole();
      showToast(`✓ Role ${role.name} berhasil dihapus.`);
    } catch { showToast('⚠️ Gagal menghubungi server saat menghapus role.'); }
  };

  // Isi ulang database dari src/data/seedData.ts. Ini jalur yang sama dengan
  // POST /api/admin/seed; antrean tulis dibatalkan lebih dulu supaya perubahan
  // lama tidak menyusul tertulis setelah seed.
  const handleResetSeed = async () => {
    if (currentRole !== 'Super Admin') {
      showToast('⚠️ Hanya Super Admin yang berwenang melakukan reset database.');
      return;
    }
    const yakin = window.confirm(
      'KEMBALIKAN DATABASE KE SEED AWAL?\n\n' +
        'Semua pekerjaan Anda di aplikasi (survey, daftung, WO, reservasi,\n' +
        'pengambilan material, sweeping) akan DIGANTI dengan data seed awal.\n' +
        'Data master (material, vendor, kontrak, pengawas) ikut dikembalikan.\n\n' +
        'Tindakan ini tidak bisa dibatalkan. Lanjutkan?'
    );
    if (!yakin) return;

    setResetting(true);
    cancelPendingSync();
    try {
      const res = await fetch('/api/admin/seed', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const json = (await res.json()) as { success?: boolean; message?: string };
      if (!res.ok || !json.success) throw new Error(json.message || `HTTP ${res.status}`);
      await clearLocalSyncCache();
      showToast('✓ Data dikembalikan ke seed awal');
      window.location.reload();
    } catch (err) {
      showToast(`✗ Reset gagal: ${err instanceof Error ? err.message : String(err)}`);
      setResetting(false);
    }
  };

  const tabs: { id: PengaturanTab; label: string; icon: React.ReactNode }[] = [
    { id: 'users',       label: '1. Manajemen User',    icon: <Users className="w-4 h-4" /> },
    { id: 'roles',       label: '2. Role & Modul', icon: <Shield className="w-4 h-4" /> },
    { id: 'konfigurasi', label: '3. Konfigurasi Sistem', icon: <Database className="w-4 h-4" /> },
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center">
            <Settings className="w-5 h-5 text-slate-600" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900">Pengaturan Sistem</h2>
            <p className="text-xs text-slate-500">
              Manajemen akun pengguna dan konfigurasi sistem — hanya untuk Admin Master
            </p>
          </div>
        </div>

        {/* Tabs */}
        <div className="grid grid-cols-3 sm:inline-flex items-center gap-1 mt-4 bg-slate-100 p-1 rounded-xl w-full sm:w-fit">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`flex items-center justify-center gap-1.5 px-2 sm:px-3.5 py-2 rounded-lg text-[11px] sm:text-xs font-semibold transition cursor-pointer truncate ${
                activeTab === tab.id
                  ? 'bg-white text-slate-800 shadow-xs font-bold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.icon}
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Tab Content */}
      {activeTab === 'users' && (
        <div className="space-y-4">
          {/* Toolbar */}
          <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex items-center gap-2 flex-1 max-w-md">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Cari nama, username, role, ULP..."
                  value={searchUser}
                  onChange={(e) => setSearchUser(e.target.value)}
                  className="w-full pl-9 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                />
              </div>
              <select
                value={filterRole}
                onChange={(e) => setFilterRole(e.target.value)}
                className="text-xs py-1.5 px-2.5 rounded-lg border border-slate-200 bg-white text-slate-700"
              >
                <option value="ALL">Semua Role</option>
                <option value="Super Admin">Super Admin</option>
                {roles.map((role) => <option key={role.name} value={role.name}>{role.name}</option>)}
                {[...new Set((users || []).map((user) => user.role))]
                  .filter((role) => role !== 'Super Admin' && !roles.some((custom) => custom.name === role))
                  .sort()
                  .map((role) => <option key={role} value={role}>{role} (akun lama)</option>)}
              </select>
            </div>

            <button
              type="button"
              onClick={handleOpenAddModal}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition shadow-xs cursor-pointer shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Tambah User Baru</span>
            </button>
          </div>

          {/* Table — Mobile Cards + Desktop 5 Kolom */}
          <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
            {/* MOBILE CARD VIEW (< md) */}
            <div className="md:hidden divide-y divide-slate-100">
              {filteredUsers.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-400">
                  Tidak ada pengguna yang sesuai dengan pencarian / filter.
                </div>
              ) : (
                paginatedUsers.map((u) => (
                  <div key={u.id} className="p-4 flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="font-bold text-slate-900 text-xs">{u.name}</div>
                      <div className="text-[10.5px] font-mono text-slate-400">@{u.username}</div>
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold border bg-blue-50 text-blue-700 border-blue-200">
                          {u.role}
                        </span>
                        <span className={`px-2 py-0.5 rounded-full text-[9.5px] font-bold ${u.status === 'AKTIF' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-slate-100 text-slate-500'}`}>
                          {u.status}
                        </span>
                      </div>
                      <div className="text-[10.5px] text-slate-500 truncate">
                        {u.vendorName || u.supervisorName || u.unit || 'PLN UP3 Banten Selatan'}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <EditActionButton size="sm" onClick={() => handleOpenEditModal(u)} title="Edit User" />
                      {u.username !== 'superadmin' && (
                        <DeleteActionButton size="sm" onClick={() => handleDeleteUser(u)} title="Hapus User" />
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* DESKTOP TABLE VIEW (md+) */}
            <div className="hidden md:block w-full overflow-x-auto">
              <table className="w-full min-w-[680px] lg:min-w-0 lg:table-fixed text-left text-xs">
                <thead className="bg-slate-50 text-slate-500 font-bold border-b border-slate-200 uppercase text-[10.5px] tracking-wider">
                  <tr>
                    <th className="py-3 px-4 w-[27%]">Pengguna</th>
                    <th className="py-3 px-3 w-[28%]">Role &amp; Unit Kerja</th>
                    <th className="py-3 px-3 w-[21%]">Kontak / NIP</th>
                    <th className="py-3 px-3 w-[12%] text-center">Status</th>
                    <th className="py-3 px-4 w-[12%] text-center">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredUsers.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-slate-400">
                        Tidak ada pengguna yang sesuai dengan pencarian / filter.
                      </td>
                    </tr>
                  ) : (
                    paginatedUsers.map((u) => (
                      <tr key={u.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-3 px-4 align-middle">
                          <div className="font-bold text-slate-900 truncate">{u.name}</div>
                          <div className="text-[10.5px] font-mono text-slate-400 truncate">@{u.username}</div>
                        </td>
                        <td className="py-3 px-3 align-middle">
                          <span className="inline-block px-2 py-0.5 rounded text-[10px] font-bold border bg-blue-50 text-blue-700 border-blue-200">
                            {u.role}
                          </span>
                          <div className="text-[11px] text-slate-600 mt-1 truncate">
                            {u.role === 'Vendor' ? (
                              <span className="font-medium text-amber-800 inline-flex items-center gap-1">
                                <Building2 className="w-3 h-3 text-amber-600 shrink-0" />
                                <span className="truncate">{u.vendorName || 'Belum ditautkan ke Vendor'}</span>
                              </span>
                            ) : u.role === 'Pengawas' ? (
                              <span className="font-medium text-teal-800 inline-flex items-center gap-1">
                                <UserCheck className="w-3 h-3 text-teal-600 shrink-0" />
                                <span className="truncate">{u.supervisorName || u.unit || 'Pengawas Lapangan'}</span>
                              </span>
                            ) : (
                              <span>{u.unit || 'PLN UP3 Banten Selatan'}</span>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-slate-600 align-middle">
                          {u.nip && <div className="font-mono text-[10.5px] truncate">NIP: {u.nip}</div>}
                          {u.phone && <div className="text-[10.5px] text-slate-500 truncate">{u.phone}</div>}
                        </td>
                        <td className="py-3 px-3 text-center align-middle">
                          <span className={`inline-block px-2 py-0.5 rounded-full text-[9.5px] font-bold ${u.status === 'AKTIF' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-slate-100 text-slate-500'}`}>
                            {u.status}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-center align-middle">
                          <div className="inline-flex items-center justify-center gap-1.5">
                            <EditActionButton size="sm" onClick={() => handleOpenEditModal(u)} title="Edit User" />
                            {u.username !== 'superadmin' && (
                              <DeleteActionButton size="sm" onClick={() => handleDeleteUser(u)} title="Hapus User" />
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            <Pagination
              currentPage={safeUserPage}
              totalItems={filteredUsers.length}
              itemsPerPage={userPageSize}
              onPageChange={setUserPage}
              onItemsPerPageChange={setUserPageSize}
              pageSizeOptions={[5, 10, 25, 50]}
            />
          </div>

          {/* User Form Modal */}
          {modalOpen && (
            <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4 backdrop-blur-xs">
              <div className="bg-white rounded-2xl max-w-lg w-full overflow-hidden shadow-2xl border border-slate-200 flex flex-col max-h-[90vh]">
                <div className="p-4 bg-slate-900 text-white flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Users className="w-4 h-4 text-blue-400" />
                    <span className="font-bold text-sm">
                      {editingUserId ? 'Edit Akun Pengguna' : 'Tambah Akun Pengguna Baru'}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setModalOpen(false)}
                    className="p-1 rounded text-slate-400 hover:text-white cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <form onSubmit={handleSaveUser} className="p-5 overflow-y-auto space-y-3.5 text-xs flex-1">
                  <div>
                    <label className="block text-slate-600 font-bold mb-1">Nama Lengkap *</label>
                    <input
                      type="text"
                      required
                      value={formName}
                      onChange={(e) => setFormName(e.target.value)}
                      placeholder="Contoh: Budi Santoso, S.T."
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-slate-600 font-bold mb-1">Username *</label>
                      <input
                        type="text"
                        required
                        value={formUsername}
                        onChange={(e) => setFormUsername(e.target.value)}
                        placeholder="Contoh: budi.santoso"
                        className="w-full px-3 py-2 rounded-lg border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-600 font-bold mb-1">Role Hak Akses *</label>
                      <select
                        value={formRole}
                        onChange={(e) => setFormRole(e.target.value as Role)}
                        className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white"
                      >
                        <option value="Super Admin">Super Admin</option>
                        {roles.map((role) => <option key={role.name} value={role.name}>{role.name}</option>)}
                        {editingUserId && formRole !== 'Super Admin' && (
                          !roles.some((role) => role.name === formRole) && <option value={formRole}>{formRole} (role akun lama)</option>
                        )}
                      </select>
                    </div>
                  </div>

                  {!editingUserId && roles.length === 0 && (
                    <div className="rounded-lg border border-blue-100 bg-blue-50 px-3 py-2 text-[11px] leading-relaxed text-blue-800">
                      Role kustom belum dibuat. Buat role dan tentukan modul yang dapat diakses melalui tab Role &amp; Modul.
                    </div>
                  )}

                  {/* Dynamic Fields based on Role */}
                  {formRole === 'Vendor' && (
                    <div className="p-3 bg-amber-50 rounded-xl border border-amber-200 space-y-2">
                      <label className="block text-amber-900 font-bold">Tautkan ke Perusahaan Rekanan Vendor *</label>
                      <select
                        value={formVendorId}
                        onChange={(e) => setFormVendorId(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg border border-amber-300 bg-white text-xs"
                      >
                        <option value="">-- Pilih Rekanan Vendor --</option>
                        {vendorOptions.map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.name} {v.director ? `(${v.director})` : ''}
                          </option>
                        ))}
                      </select>
                      <p className="text-[10px] text-amber-700">
                        Akun vendor hanya akan memiliki akses ke Work Order yang dikontrakkan ke perusahaan ini.
                      </p>
                    </div>
                  )}

                  {formRole === 'Pengawas' && (
                    <div className="p-3 bg-teal-50 rounded-xl border border-teal-200 space-y-2">
                      <label className="block text-teal-900 font-bold">Tautkan ke Master Pengawas *</label>
                      <select
                        value={formSupervisorId}
                        onChange={(e) => setFormSupervisorId(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg border border-teal-300 bg-white text-xs"
                      >
                        <option value="">-- Pilih Nama Pengawas Lapangan --</option>
                        {supervisors.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name} - {s.role} ({s.unit})
                          </option>
                        ))}
                      </select>
                      <p className="text-[10px] text-teal-700">
                        Akun pengawas hanya akan dapat menerbitkan reservasi dan memverifikasi progres WO yang ditugaskan kepadanya.
                      </p>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-slate-600 font-bold mb-1">Unit Kerja / ULP</label>
                      <input
                        type="text"
                        value={formUnit}
                        onChange={(e) => setFormUnit(e.target.value)}
                        placeholder="Contoh: ULP Rangkasbitung"
                        className="w-full px-3 py-2 rounded-lg border border-slate-200"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-600 font-bold mb-1">NIP (Pegawai)</label>
                      <input
                        type="text"
                        value={formNip}
                        onChange={(e) => setFormNip(e.target.value)}
                        placeholder="Contoh: 8914234ZY"
                        className="w-full px-3 py-2 rounded-lg border border-slate-200 font-mono"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-slate-600 font-bold mb-1">No. HP / WhatsApp</label>
                      <input
                        type="text"
                        value={formPhone}
                        onChange={(e) => setFormPhone(e.target.value)}
                        placeholder="Contoh: 0812-xxxx-xxxx"
                        className="w-full px-3 py-2 rounded-lg border border-slate-200"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-600 font-bold mb-1">Status Pengguna</label>
                      <select
                        value={formStatus}
                        onChange={(e) => setFormStatus(e.target.value as 'AKTIF' | 'NONAKTIF')}
                        className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white"
                      >
                        <option value="AKTIF">AKTIF</option>
                        <option value="NONAKTIF">NONAKTIF</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-slate-600 font-bold mb-1">
                      {editingUserId ? 'Password Baru (opsional, min. 6 karakter)' : 'Password Akun (min. 6 karakter) *'}
                    </label>
                    <input
                      type="password"
                      required={!editingUserId}
                      minLength={editingUserId ? undefined : 6}
                      value={formPassword}
                      onChange={(e) => setFormPassword(e.target.value)}
                      placeholder={editingUserId ? 'Kosongkan jika tidak ingin mengganti password' : 'Minimal 6 karakter'}
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                    />
                  </div>

                  <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setModalOpen(false)}
                      className="px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold cursor-pointer"
                    >
                      Batal
                    </button>
                    <button
                      type="submit"
                      disabled={savingUser}
                      className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-bold cursor-pointer"
                    >
                      {savingUser ? 'Menyimpan...' : editingUserId ? 'Simpan Perubahan' : 'Buat User'}
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}
        </div>
      )}

      {activeTab === 'roles' && (
        <div className="grid gap-4 xl:grid-cols-[minmax(240px,0.8fr)_minmax(420px,1.6fr)]">
          <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
            <div className="mb-3 flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Role Kustom</h3>
                <p className="mt-1 text-[11px] text-slate-500">Role bawaan lama tetap berjalan.</p>
              </div>
              <button type="button" onClick={startNewRole} className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-blue-700">
                <Plus className="h-3.5 w-3.5" /> Buat Role
              </button>
            </div>
            <div className="space-y-2">
              {roles.length === 0 ? (
                <div className="rounded-lg border border-dashed border-slate-300 p-4 text-center text-xs text-slate-500">Belum ada role kustom.</div>
              ) : roles.map((role) => (
                <div key={role.name} className={`flex items-center justify-between gap-2 rounded-lg border p-3 ${editingRoleName === role.name ? 'border-blue-300 bg-blue-50' : 'border-slate-200'}`}>
                  <button type="button" onClick={() => editRole(role)} className="min-w-0 flex-1 text-left">
                    <span className="block truncate text-xs font-bold text-slate-800">{role.name}</span>
                    <span className="mt-0.5 block text-[10px] text-slate-500">{role.modulePermissions.length} modul</span>
                  </button>
                  <button type="button" onClick={() => void deleteRole(role)} title="Hapus role" className="rounded-md p-1.5 text-rose-500 hover:bg-rose-50"><Trash2 className="h-4 w-4" /></button>
                </div>
              ))}
            </div>
            <div className="mt-4 rounded-lg border border-violet-100 bg-violet-50 p-3 text-[11px] leading-relaxed text-violet-800">
              Super Admin selalu memiliki akses penuh. Role kustom hanya memperoleh akses ke modul yang dicentang.
            </div>
          </section>

          <form onSubmit={saveRole} className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
            <div className="mb-4 flex items-center gap-2">
              <Shield className="h-4 w-4 text-blue-600" />
              <h3 className="text-sm font-bold text-slate-900">{editingRoleName ? 'Ubah Role & Akses Modul' : 'Buat Role & Atur Akses Modul'}</h3>
            </div>
            <label className="mb-1 block text-xs font-bold text-slate-700">Nama Role</label>
            <input required maxLength={50} value={roleName} onChange={(e) => setRoleName(e.target.value)} placeholder="Contoh: Admin Lapangan" aria-invalid={Boolean(roleNameError)} className={`w-full rounded-lg border px-3 py-2 text-xs focus:outline-none focus:ring-2 ${roleNameError ? 'border-rose-300 focus:border-rose-500 focus:ring-rose-500/20' : 'border-slate-200 focus:border-blue-500 focus:ring-blue-500/20'}`} />
            {roleNameError ? <p className="mb-4 mt-1.5 text-[11px] font-medium text-rose-600">{roleNameError}</p> : <div className="mb-4" />}
            <div className="mb-2 flex items-center justify-between gap-2">
              <div>
                <p className="text-xs font-bold text-slate-700">Modul yang dapat diakses</p>
                <p className="mt-0.5 text-[10px] text-slate-500">Akses modul mengizinkan user membuka dan mengubah data modul tersebut.</p>
              </div>
              <button type="button" onClick={() => setRoleModules(roleModules.length === APP_MODULES.length ? [] : APP_MODULES.map((module) => module.id))} className="shrink-0 text-[10px] font-bold text-blue-700 hover:underline">
                {roleModules.length === APP_MODULES.length ? 'Kosongkan' : 'Pilih semua'}
              </button>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              {APP_MODULES.filter((module) => module.id !== 'pengaturan').map((module) => (
                <label key={module.id} className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-700 hover:border-blue-300 hover:bg-blue-50/50">
                  <input type="checkbox" checked={roleModules.includes(module.id)} onChange={(e) => setRoleModules((prev) => e.target.checked ? [...prev, module.id] : prev.filter((id) => id !== module.id))} className="h-3.5 w-3.5 accent-blue-600" />
                  <span>{module.label}</span>
                </label>
              ))}
            </div>
            <div className="mt-4 flex justify-end gap-2 border-t border-slate-100 pt-3">
              {editingRoleName && <button type="button" onClick={startNewRole} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50">Batal Edit</button>}
              <button type="submit" disabled={savingRole || !roleName.trim() || Boolean(roleNameError)} className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-bold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50">
                <Check className="h-3.5 w-3.5" /> {savingRole ? 'Menyimpan…' : editingRoleName ? 'Simpan Role' : 'Buat Role'}
              </button>
            </div>
          </form>
        </div>
      )}

      {activeTab === 'konfigurasi' && (
        <div className="space-y-4">
          {/* Status koneksi database */}
          <div className="bg-white rounded-xl border border-slate-200 shadow-xs p-6">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center shrink-0">
                <Database className="w-5 h-5 text-slate-600" />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-slate-800">Penyimpanan Data</h3>
                <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                  Seluruh data aplikasi disimpan di PostgreSQL dan dimuat ulang saat halaman dibuka,
                  sehingga perubahan Anda tetap ada setelah browser di-refresh.
                </p>
                <div className={`mt-3 inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-semibold ${STATUS_DB[statusDb].cls}`}>
                  <span className={`w-2 h-2 rounded-full ${statusDb === 'live' ? 'bg-emerald-500' : statusDb === 'unavailable' ? 'bg-rose-500' : 'bg-amber-500'}`} />
                  {STATUS_DB[statusDb].label}
                </div>
              </div>
            </div>
          </div>

          {/* Reset data */}
          <div className="bg-white rounded-xl border border-rose-200 shadow-xs p-6">
            <h3 className="text-sm font-bold text-slate-800">Kembalikan ke Data Seed Awal</h3>
            <p className="text-xs text-slate-500 mt-1 leading-relaxed max-w-2xl">
              Memakai ulang isi <span className="font-mono text-[11px]">src/data/seedData.ts</span> ke database:
              6 survey pelanggan, 70 material, 4 kontrak, 4 vendor, 6 pengawas, dan menghapus seluruh
              transaksi hasil testing Anda. Halaman akan dimuat ulang setelah selesai.
            </p>
            {currentRole === 'Super Admin' ? (
              <button
                type="button"
                onClick={handleResetSeed}
                disabled={resetting}
                className="mt-4 inline-flex items-center gap-2 px-4 py-2.5 bg-rose-600 hover:bg-rose-500 disabled:opacity-60 disabled:cursor-not-allowed text-white rounded-xl text-xs font-bold transition shadow-xs cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                <span>{resetting ? 'Mengembalikan data…' : 'Reset Data ke Seed Awal'}</span>
              </button>
            ) : (
              <p className="mt-3 text-xs font-semibold text-rose-600">
                Hanya Super Admin yang berwenang melakukan reset database.
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
