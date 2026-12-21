'use client';

import React, { useState, useMemo } from 'react';
import { usePromotorStore } from '@/store/usePromotorStore';
import { canAccessPage } from '@/lib/permissions';
import {
  NAV_GROUPS,
  getDefaultOpenNavGroups,
  type NavGroupConfig,
  type NavItemConfig,
} from '@/lib/navigation';
import {
  Minus,
  Plus,
  X,
  Search,
  PanelLeftClose,
  PanelLeftOpen,
} from 'lucide-react';

interface SidebarProps {
  isOpen: boolean;
  onClose: () => void;
  onLogout?: () => void | Promise<void>;
  /** Mode rail (hanya berlaku di layar besar): ikon saja tanpa teks. */
  collapsed: boolean;
  onToggleCollapsed: () => void;
}

interface SidebarNavItemProps {
  item: NavItemConfig;
  isActive: boolean;
  collapsed: boolean;
  onSelect: (id: string) => void;
}

const SidebarNavItem: React.FC<SidebarNavItemProps> = ({
  item,
  isActive,
  collapsed,
  onSelect,
}) => {
  const Icon = item.icon;
  return (
    <button
      type="button"
      onClick={() => onSelect(item.id)}
      title={item.label}
      className={`
        w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold transition-all text-left cursor-pointer
        ${collapsed ? 'lg:justify-center lg:px-0' : ''}
        ${isActive
          ? 'bg-[#0066cc] text-white font-bold shadow-md shadow-blue-500/20'
          : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'}
      `}
    >
      <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-white' : 'text-slate-500'}`} />
      <span className={`truncate ${collapsed ? 'lg:hidden' : ''}`}>{item.label}</span>
    </button>
  );
};

interface SidebarNavGroupProps {
  group: NavGroupConfig;
  isOpen: boolean;
  collapsed: boolean;
  currentPage: string;
  onToggle: (groupId: string) => void;
  onSelectPage: (pageId: string) => void;
}

const SidebarNavGroup: React.FC<SidebarNavGroupProps> = ({
  group,
  isOpen,
  collapsed,
  currentPage,
  onToggle,
  onSelectPage,
}) => (
  <div className="space-y-1">
    <button
      type="button"
      onClick={() => onToggle(group.id)}
      className={`w-full flex items-center justify-between py-1 px-1 text-[10.5px] font-bold tracking-wider text-slate-400 hover:text-slate-700 transition-colors uppercase cursor-pointer ${collapsed ? 'lg:hidden' : ''}`}
    >
      <span>{group.title}</span>
      <span className="text-slate-400 hover:text-slate-600 p-0.5">
        {isOpen ? <Minus className="w-3.5 h-3.5 stroke-[2.5]" /> : <Plus className="w-3.5 h-3.5 stroke-[2.5]" />}
      </span>
    </button>

    {collapsed && (
      <button
        type="button"
        onClick={() => onToggle(group.id)}
        title={group.title}
        aria-label={`${group.title} — ${isOpen ? 'tutup grup' : 'buka grup'}`}
        className="hidden lg:flex w-full items-center justify-center py-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
      >
        {isOpen ? <Minus className="w-3.5 h-3.5 stroke-[2.5]" /> : <Plus className="w-3.5 h-3.5 stroke-[2.5]" />}
      </button>
    )}

    {isOpen && (
      <div className="space-y-0.5 animate-in fade-in duration-150">
        {group.items.map((item) => (
          <SidebarNavItem
            key={item.id}
            item={item}
            isActive={currentPage === item.id}
            collapsed={collapsed}
            onSelect={onSelectPage}
          />
        ))}
      </div>
    )}
  </div>
);

export const Sidebar: React.FC<SidebarProps> = ({
  isOpen,
  onClose,
  collapsed,
  onToggleCollapsed,
}) => {
  const { currentPage, setCurrentPage, currentRole, currentUser } = usePromotorStore();
  const [menuSearch, setMenuSearch] = useState('');
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>(getDefaultOpenNavGroups);

  const toggleGroup = (groupId: string) => {
    setOpenGroups((prev) => ({
      ...prev,
      [groupId]: !prev[groupId],
    }));
  };

  const normalizedSearch = menuSearch.trim().toLocaleLowerCase('id-ID');

  const visibleGroups = useMemo(
    () =>
      NAV_GROUPS.map((group) => ({
        ...group,
        items: group.items.filter(
          (item) =>
            canAccessPage(currentRole, item.id, currentUser?.modulePermissions) &&
            (!normalizedSearch ||
              item.label.toLocaleLowerCase('id-ID').includes(normalizedSearch) ||
              group.title.toLocaleLowerCase('id-ID').includes(normalizedSearch))
        ),
      })).filter((group) => group.items.length > 0),
    [currentRole, currentUser?.modulePermissions, normalizedSearch]
  );

  const handleSelectPage = (pageId: string) => {
    setCurrentPage(pageId);
    setMenuSearch('');
    onClose();
  };

  return (
    <>
      {/* Mobile Backdrop */}
      {isOpen && (
        <div
          className="fixed inset-0 bg-black/40 z-30 lg:hidden backdrop-blur-xs"
          onClick={onClose}
        />
      )}

      <aside
        className={`
          fixed top-0 bottom-0 left-0 z-40 bg-white text-slate-800 border-r border-slate-200/90 flex flex-col transition-all duration-200 font-sans shadow-xs print:hidden
          w-64 ${collapsed ? 'lg:w-20' : 'lg:w-64'}
          ${isOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}
        `}
      >
        {/* Brand Header */}
        <div
          className={`h-16 flex items-center justify-between px-4 border-b border-slate-100 bg-white ${
            collapsed ? 'lg:h-auto lg:flex-col lg:items-center lg:justify-center lg:gap-1.5 lg:py-2.5 lg:px-2' : ''
          }`}
        >
          <div className={`flex items-center gap-2.5 min-w-0 ${collapsed ? 'lg:flex-col lg:items-center lg:gap-1.5' : ''}`}>
            <img
              src="/Logo_PLN.png"
              alt="Logo PLN"
              className={`w-auto object-contain shrink-0 ${collapsed ? 'h-9 lg:h-7' : 'h-9'}`}
            />
            <div className={collapsed ? 'lg:hidden' : ''}>
              <div className="flex items-center gap-1.5 font-black text-sm text-[#0c3c60] tracking-tight">
                PLN <span className="text-[10px] text-slate-400 font-semibold">UP3 BANTEN SELATAN</span>
              </div>
              <div className="text-[10px] font-bold text-slate-700 tracking-wider flex items-center gap-1">
                PROMOTOR <span className="text-[9px] bg-sky-100 text-sky-700 font-mono px-1 py-0.2 rounded font-semibold">V1.0</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup menu"
              className="lg:hidden text-slate-400 hover:text-slate-600 p-1"
            >
              <X className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={onToggleCollapsed}
              aria-label={collapsed ? 'Buka sidebar' : 'Tutup sidebar'}
              aria-expanded={!collapsed}
              title={collapsed ? 'Perluas sidebar' : 'Ciutkan sidebar'}
              className="hidden lg:flex items-center justify-center w-8 h-8 rounded-lg border border-slate-200 bg-white text-slate-500 hover:bg-slate-100 hover:text-slate-800 transition cursor-pointer"
            >
              {collapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Navigation Menu */}
        <div className={`flex-1 overflow-y-auto px-3.5 py-3 space-y-3 scrollbar-thin ${collapsed ? 'lg:px-2' : ''}`}>
          <label className={`relative block ${collapsed ? 'lg:hidden' : ''}`}>
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" aria-hidden="true" />
            <input
              type="search"
              value={menuSearch}
              onChange={(event) => setMenuSearch(event.target.value)}
              placeholder="Cari menu..."
              aria-label="Cari menu navigasi"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-xs text-slate-800 placeholder:text-slate-400 outline-none transition focus:border-blue-400 focus:bg-white focus:ring-2 focus:ring-blue-100"
            />
          </label>

          {visibleGroups.length === 0 && (
            <p className="rounded-xl border border-dashed border-slate-200 px-3 py-4 text-center text-xs text-slate-500">
              Menu tidak ditemukan.
            </p>
          )}

          {visibleGroups.map((group) => (
            <SidebarNavGroup
              key={group.id}
              group={group}
              isOpen={Boolean(normalizedSearch) || Boolean(openGroups[group.id])}
              collapsed={collapsed}
              currentPage={currentPage}
              onToggle={toggleGroup}
              onSelectPage={handleSelectPage}
            />
          ))}
        </div>
      </aside>
    </>
  );
};
