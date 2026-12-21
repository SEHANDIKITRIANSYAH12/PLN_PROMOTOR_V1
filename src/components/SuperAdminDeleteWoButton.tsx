'use client';

import React from 'react';
import { WorkOrderRecord } from '@/types';
import { usePromotorStore } from '@/store/usePromotorStore';
import { DeleteActionButton } from '@/components/ActionIconButtons';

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

  return (
    <DeleteActionButton
      onClick={handleClick}
      size={size}
      className={className}
      title="Hapus data WO (Super Admin)"
    />
  );
};
