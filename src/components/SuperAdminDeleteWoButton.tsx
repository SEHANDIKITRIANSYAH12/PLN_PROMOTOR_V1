'use client';

import React from 'react';
import { Trash2 } from 'lucide-react';
import { WorkOrderRecord } from '@/types';
import { usePromotorStore } from '@/store/usePromotorStore';

interface Props {
  wo: WorkOrderRecord;
  /** Ukuran tombol: 'sm' (w-7) untuk tabel padat, 'md' (w-8) default. */
  size?: 'sm' | 'md';
  className?: string;
}

/**
 * Icon hapus Work Order khusus Super Admin (maintenance data).
 * Menghapus WO beserta transaksi pengambilan, reservasi & sweeping terkait,
 * lalu mengembalikan stok gudang secara otomatis.
 */
export const SuperAdminDeleteWoButton: React.FC<Props> = ({ wo, size = 'md', className = '' }) => {
  const { currentRole, forceDeleteWorkOrder, vendorPickupTransactions = [], sweepings } = usePromotorStore();
  if (currentRole !== 'Super Admin') return null;

  const handleClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    const label = wo.noWorkOrder || wo.id;
    const pickupCount = vendorPickupTransactions.filter((t) => t.woId === wo.id).length;
    const swpCount = sweepings.filter((s) => (s.woIds || []).includes(wo.id)).length;
    const hasTaken = (wo.materials || []).some((m) => (m.qtyTaken || 0) > 0);

    const lines = [
      `🗑️ HAPUS DATA (Super Admin)`,
      ``,
      `Work Order: ${label}`,
      `Pelanggan : ${wo.customerName || '-'}`,
      ``,
      `Yang ikut terhapus:`,
      `• Transaksi pengambilan / Surat Jalan (TUG-9): ${pickupCount}`,
      `• Dokumen Sweeping terkait: ${swpCount}`,
      `• Riwayat reservasi WO ini`,
      hasTaken ? `• Stok gudang yang sudah diambil akan DIKEMBALIKAN otomatis` : `• Alokasi stok reservasi akan dilepas`,
      ``,
      `Tindakan ini tidak dapat dibatalkan. Lanjutkan?`,
    ];
    if (confirm(lines.join('\n'))) {
      forceDeleteWorkOrder(wo.id);
    }
  };

  const dim = size === 'sm' ? 'w-7 h-7' : 'w-8 h-8';

  return (
    <button
      type="button"
      onClick={handleClick}
      className={`${dim} inline-flex items-center justify-center shrink-0 text-rose-500 hover:text-rose-700 bg-white hover:bg-rose-50 border border-slate-200 hover:border-rose-300 rounded-lg transition cursor-pointer shadow-2xs active:scale-95 ${className}`}
      title="Hapus data WO (Super Admin)"
      aria-label="Hapus data WO"
    >
      <Trash2 className="w-4 h-4" />
    </button>
  );
};
