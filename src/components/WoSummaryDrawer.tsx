'use client';

import React from 'react';
import type { WorkOrderRecord } from '@/types';
import { formatDaya } from '@/data/surveyRabCalculator';
import {
  X,
  Building2,
  UserCheck,
  MapPin,
  Package,
  FileCheck2,
  ArrowRight,
  Phone,
} from 'lucide-react';

interface WoSummaryDrawerProps {
  wo: WorkOrderRecord | null;
  onClose: () => void;
  /** Slot aksi kontekstual sesuai prinsip Open/Closed (OCP) */
  footerActions?: React.ReactNode;
  /** Shortcut opsional untuk membuka halaman pemilik (deep link) */
  onNavigate?: (pageId: string) => void;
  navigateLabel?: string;
  navigateTarget?: string;
}

const parseSupervisor = (raw?: string) => {
  if (!raw || raw === '—' || raw === '-') return { name: '—', role: '' };
  const parts = raw.split('(');
  return {
    name: parts[0].trim(),
    role: parts.length > 1 ? parts[1].replace(')', '').trim() : '',
  };
};

/**
 * Komponen panel detail Work Order read-only bersama (SRP + OCP).
 * Dipakai lintas halaman agar informasi WO, material, SJ, GI, dan retur
 * selalu tampil konsisten tanpa duplikasi markup di tiap view.
 */
export const WoSummaryDrawer: React.FC<WoSummaryDrawerProps> = ({
  wo,
  onClose,
  footerActions,
  onNavigate,
  navigateLabel,
  navigateTarget,
}) => {
  if (!wo) return null;

  const mats = wo.materials || [];
  const matProg = Math.round(wo.progressMaterial ?? 0);
  const jasaProg = Math.round(wo.progressJasa ?? wo.progress ?? 0);
  const s1 = parseSupervisor(wo.supervisor1 || wo.supervisor);
  const s2 = wo.supervisor2 ? parseSupervisor(wo.supervisor2) : null;

  return (
    <div
      className="fixed inset-0 z-40 bg-slate-900/40 backdrop-blur-[1px] flex justify-end"
      onClick={onClose}
    >
      <div
        className="bg-white w-full max-w-md h-full shadow-2xl border-l border-slate-200 flex flex-col animate-in slide-in-from-right duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-5 border-b border-slate-100 flex items-start justify-between gap-3 bg-slate-50/70">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap mb-1">
              <span className="font-mono text-[11px] font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded border border-blue-200">
                {wo.id}
              </span>
              <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-200">
                {wo.category}
              </span>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                {wo.status}
              </span>
            </div>
            <h3 className="text-sm font-extrabold text-slate-900 leading-snug break-words">
              {wo.customerName}
            </h3>
            <p className="text-[11px] text-slate-500 mt-0.5 font-mono">
              {wo.daftungId ? `Daftung: ${wo.daftungId}` : ''}
              {wo.idpel ? `${wo.daftungId ? ' • ' : ''}IDPEL ${wo.idpel}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 rounded-lg transition cursor-pointer shrink-0"
            title="Tutup panel"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
          {/* Progres Ringkas */}
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2.5">
            <div className="text-[10.5px] font-bold uppercase tracking-wider text-slate-500">
              Progres Pelaksanaan
            </div>
            <div className="space-y-2">
              <div>
                <div className="flex items-center justify-between text-[11px] mb-1">
                  <span className="font-semibold text-slate-700">Material ({mats.length} item)</span>
                  <span className="font-bold text-slate-900 tabular-nums">{matProg}%</span>
                </div>
                <div className="w-full bg-slate-200 rounded-full h-1.5 overflow-hidden">
                  <div
                    className={`h-1.5 rounded-full ${matProg === 100 ? 'bg-emerald-500' : matProg > 0 ? 'bg-amber-500' : 'bg-slate-300'}`}
                    style={{ width: `${Math.min(100, Math.max(0, matProg))}%` }}
                  />
                </div>
              </div>
              <div>
                <div className="flex items-center justify-between text-[11px] mb-1">
                  <span className="font-semibold text-slate-700">Jasa ({(wo.jasaItems || []).length} item)</span>
                  <span className="font-bold text-slate-900 tabular-nums">{jasaProg}%</span>
                </div>
                <div className="w-full bg-slate-200 rounded-full h-1.5 overflow-hidden">
                  <div
                    className={`h-1.5 rounded-full ${jasaProg === 100 ? 'bg-emerald-500' : jasaProg > 0 ? 'bg-blue-500' : 'bg-slate-300'}`}
                    style={{ width: `${Math.min(100, Math.max(0, jasaProg))}%` }}
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Dokumen Logistik (Reservasi, SJ, GI, Retur) */}
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2">
            <div className="flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-wider text-slate-500">
              <FileCheck2 className="w-3.5 h-3.5 text-blue-500" />
              <span>Status Logistik &amp; Gudang</span>
            </div>
            <div className="grid grid-cols-2 gap-2 text-[11px]">
              <div className="p-2 bg-white rounded-lg border border-slate-200">
                <span className="text-[10px] text-slate-400 block">Reservasi</span>
                <span className="font-semibold text-slate-800 truncate block">
                  {wo.reservationNumber || wo.reservationStatus || 'Belum'}
                </span>
              </div>
              <div className="p-2 bg-white rounded-lg border border-slate-200">
                <span className="text-[10px] text-slate-400 block">Surat Jalan (TUG-9)</span>
                <span className="font-mono font-semibold text-slate-800 truncate block">
                  {wo.suratJalanNumber || '—'}
                </span>
              </div>
              <div className="p-2 bg-white rounded-lg border border-slate-200">
                <span className="text-[10px] text-slate-400 block">Good Issue (GI)</span>
                <span className="font-mono font-semibold text-slate-800 truncate block">
                  {wo.giNumber || '—'}
                </span>
              </div>
              <div className="p-2 bg-white rounded-lg border border-slate-200">
                <span className="text-[10px] text-slate-400 block">Retur (TUG-10)</span>
                <span className="font-semibold text-slate-800 truncate block">
                  {wo.slipReturNumber || (wo.returStatus ? wo.returStatus.replace(/_/g, ' ') : '—')}
                </span>
              </div>
            </div>
          </div>

          {/* Vendor & Pengawas */}
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2.5">
            <div className="flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-wider text-slate-500">
              <Building2 className="w-3.5 h-3.5 text-slate-400" />
              <span>Vendor Jasa &amp; Pengawas</span>
            </div>
            <div>
              <div className="font-bold text-slate-900">{wo.vendor}</div>
              {wo.spkNumber && (
                <div className="text-[10.5px] font-mono text-slate-500 mt-0.5">SPK: {wo.spkNumber}</div>
              )}
              {(wo.narahubung || wo.phone) && (
                <div className="text-[10.5px] text-slate-500 mt-0.5 flex items-center gap-2">
                  {wo.narahubung && <span>PIC: {wo.narahubung}</span>}
                  {wo.phone && (
                    <span className="inline-flex items-center gap-0.5 font-mono">
                      <Phone className="w-2.5 h-2.5" /> {wo.phone}
                    </span>
                  )}
                </div>
              )}
            </div>
            <div className="pt-2 border-t border-slate-200/70 space-y-1">
              <div className="flex items-center gap-1.5 text-[11px]">
                <UserCheck className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                <span className="font-semibold text-slate-800">{s1.name}</span>
                {s1.role && <span className="text-slate-400 text-[10px]">({s1.role})</span>}
              </div>
              {s2 && (
                <div className="flex items-center gap-1.5 text-[11px] pl-5 text-slate-600">
                  <span>{s2.name}</span>
                  {s2.role && <span className="text-slate-400 text-[10px]">({s2.role})</span>}
                </div>
              )}
            </div>
          </div>

          {/* Lokasi & Teknis */}
          {(wo.location || wo.daya || wo.ulp) && (
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 space-y-1.5">
              <div className="flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-wider text-slate-500">
                <MapPin className="w-3.5 h-3.5 text-slate-400" />
                <span>Lokasi &amp; Data Teknis</span>
              </div>
              {wo.location && <p className="text-slate-700 leading-relaxed">{wo.location}</p>}
              <div className="flex flex-wrap gap-2 pt-1 text-[10.5px] text-slate-600">
                {wo.daya && (
                  <span className="px-2 py-0.5 bg-white rounded border border-slate-200 font-mono font-semibold">
                    {formatDaya(wo.daya)} VA {wo.tarif ? `(${wo.tarif})` : ''}
                  </span>
                )}
                {wo.ulp && (
                  <span className="px-2 py-0.5 bg-white rounded border border-slate-200 font-semibold">
                    {wo.ulp}
                  </span>
                )}
              </div>
            </div>
          )}

          {/* Daftar Ringkas Material */}
          {mats.length > 0 && (
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-wider text-slate-500">
                  <Package className="w-3.5 h-3.5 text-slate-400" />
                  Rincian Material ({mats.length})
                </span>
                <span className="text-[10px] text-slate-400">Ambil / Target</span>
              </div>
              <div className="divide-y divide-slate-200/70 max-h-52 overflow-y-auto pr-1">
                {mats.map((m, i) => (
                  <div key={i} className="py-1.5 flex items-center justify-between gap-2 text-[11px]">
                    <span className="text-slate-700 truncate" title={m.material}>
                      {m.material}
                    </span>
                    <span className="font-mono font-bold text-slate-800 shrink-0">
                      {m.qtyTaken || 0}/{m.qtyAllocated || m.qtyReksis || 0} {m.unit}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        {(footerActions || (onNavigate && navigateTarget)) && (
          <div className="p-4 border-t border-slate-200 bg-slate-50/80 space-y-2">
            {footerActions}
            {onNavigate && navigateTarget && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onNavigate(navigateTarget);
                }}
                className="w-full py-2.5 px-4 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <span>{navigateLabel || 'Buka di Work Order'}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
