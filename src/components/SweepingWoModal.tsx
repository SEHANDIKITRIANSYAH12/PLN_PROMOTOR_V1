'use client';

import React, { useMemo, useRef, useState } from 'react';
import { Printer, X, ClipboardCheck, Check, Save, PenTool, FileSpreadsheet, Lock } from 'lucide-react';
import { WorkOrderRecord, VendorPickupTransaction } from '@/types';
import { generateWorkTitlePln } from '@/data/surveyRabCalculator';
import { usePromotorStore } from '@/store/usePromotorStore';
import { SignaturePadModal } from './SignaturePadModal';
import { exportSweepingToExcel } from '@/lib/exportSweepingExcel';
import { deriveSweepingGroupsFromWos, flattenSweepingGroupsToItems } from '@/lib/sweepingMapper';

interface Props {
  wo: WorkOrderRecord;
  transactions: VendorPickupTransaction[];
  onClose: () => void;
}

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100));

export const SweepingWoModal: React.FC<Props> = ({ wo, transactions, onClose }) => {
  const { addSweeping, updateSweeping, sweepings, vendors, showToast } = usePromotorStore();
  const printRef = useRef<HTMLDivElement>(null);
  const [isSaved, setIsSaved] = useState(false);

  const defaultDirector = useMemo(() => {
    const matched = (vendors || []).find(
      (v) => v.name.trim().toLowerCase() === (wo.vendor || '').trim().toLowerCase()
    );
    return (matched?.director || wo.narahubung || `DIREKTUR ${wo.vendor || 'REKANAN'}`).toUpperCase();
  }, [vendors, wo.vendor, wo.narahubung]);

  const [vendorSignerName, setVendorSignerName] = useState(defaultDirector);
  const [vendorSignature, setVendorSignature] = useState<string | null>('DEFAULT');
  const [isSigPadOpen, setIsSigPadOpen] = useState(false);

  // Seluruh baris Sweeping terkunci otomatis (Read-Only) mengikuti TUG-9 & TUG-10 yang diisi Vendor
  const sweepingGroups = useMemo(
    () => deriveSweepingGroupsFromWos([wo], transactions),
    [wo, transactions]
  );

  const title = useMemo(() => {
    const paket = wo.category === 'WO Tiang' ? 'tiang' : wo.category === 'WO Paket 2' ? 'paket2' : 'paket1';
    try {
      const t = generateWorkTitlePln(wo, paket);
      if (t && t !== '-') return t;
    } catch {
      /* fallback */
    }
    return `PEKERJAAN ${wo.customerName}`;
  }, [wo]);

  const today = new Date().toLocaleDateString('id-ID', { day: '2-digit', month: 'long', year: 'numeric' }).toUpperCase();

  const handlePrint = () => {
    if (!printRef.current) return;
    printRef.current.querySelectorAll('input').forEach((inp) => inp.setAttribute('value', inp.value));
    const html = printRef.current.innerHTML;
    const w = window.open('', '_blank', 'width=1200,height=800');
    if (!w) return;
    w.document.write(`<html><head><title>Sweeping Material ${wo.noWorkOrder || wo.id}</title>
<style>
@page { size: A4 landscape; margin: 10mm; }
body { font-family: Arial, sans-serif; font-size: 10px; color: #000; }
table { border-collapse: collapse; width: 100%; }
th, td { border: 1px solid #000; padding: 3px 4px; text-align: center; }
td.l, th.l { text-align: left; }
tr.sub td { background: #d9d9d9; font-weight: bold; }
.meta div { margin: 1px 0; }
.title { text-align: center; font-weight: bold; font-size: 14px; margin-bottom: 8px; }
.noprint { display: none; }
input { border: none; background: transparent; font-size: 10px; width: 100%; text-align: center; }
</style></head><body>${html}</body></html>`);
    w.document.close();
    w.focus();
    setTimeout(() => w.print(), 300);
  };

  const handleSaveToStore = () => {
    if (sweepingGroups.length === 0) {
      showToast('⚠️ Belum ada data pengambilan material (TUG-9) pada WO ini.');
      return;
    }

    const hasReturnedMat = (wo.materials || []).some((m) => !m.isHold && (m.qtyReturned || 0) > 0);
    if (hasReturnedMat && !(wo.slipReturNumber || '').trim()) {
      showToast('⚠️ Nomor Slip Retur (TUG-10) belum terisi pada data TUG-10 Vendor.');
      return;
    }

    for (const g of sweepingGroups) {
      if (Math.abs(g.totalPick - (g.totalInstalled + g.totalReturned)) > 1e-6) {
        showToast(
          `⚠️ Neraca material "${g.material}" pada TUG-9 & TUG-10 belum seimbang: Pengambilan (${g.totalPick}) ≠ Terpasang (${g.totalInstalled}) + Dikembalikan (${g.totalReturned}).`
        );
        return;
      }
    }

    const items = flattenSweepingGroupsToItems(sweepingGroups);

    // Hindari duplikasi arsip DRAFT untuk WO tunggal yang sama: perbarui draft eksisting jika sudah ada
    const existingDraft = sweepings.find(
      (s) => s.status === 'DRAFT' && s.woIds.length === 1 && s.woIds[0] === wo.id
    );
    if (existingDraft) {
      updateSweeping(existingDraft.id, {
        items,
        tanggal: today,
        ttdVendorName: vendorSignerName,
        ttdVendorSignature: vendorSignature && vendorSignature !== 'DEFAULT' ? vendorSignature : undefined,
      });
      setIsSaved(true);
      return;
    }

    const maxSeq = sweepings.reduce((mx, s) => {
      const lastSeg = parseInt((s.nomorSweeping || '').split('/').pop() || '0', 10);
      return !isNaN(lastSeg) && lastSeg > mx ? lastSeg : mx;
    }, 0);
    const nextSeq = Math.max(sweepings.length + 1, maxSeq + 1);
    const nomorSweeping = `SWP/UP3-BTS/${new Date().getFullYear()}/${String(new Date().getMonth() + 1).padStart(2, '0')}/${String(nextSeq).padStart(3, '0')}`;

    const createdId = addSweeping({
      nomorSweeping,
      namaPekerjaan: title,
      noSpk: wo.spkNumber || '—',
      tanggal: today,
      lokasi: `UP3 BANTEN SELATAN${wo.location ? ` — ${wo.location}` : ''}`,
      pelaksana: wo.vendor,
      woIds: [wo.id],
      items,
      status: 'DRAFT',
      catatan: `Dokumen Sweeping Material otomatis dari relasi TUG-9 & TUG-10 WO ${wo.noWorkOrder || wo.id}`,
      ttdVendorName: vendorSignerName,
      ttdVendorSignature: vendorSignature && vendorSignature !== 'DEFAULT' ? vendorSignature : undefined,
      ttdPengawasName: '',
      ttdGudangName: '',
    });

    if (createdId) {
      setIsSaved(true);
    }
  };

  const handleExportExcel = () => {
    const items = sweepingGroups.map((g) => ({
      material: g.material,
      unit: g.unit,
      picks: g.picks.map((p) => ({ vol: p.vol, ref: p.ref, ket: p.ket })),
      installed: g.installed.map((inst) => ({
        vol: inst.vol,
        ket: inst.ket,
      })),
      returs: g.returs.map((r) => ({ vol: r.vol, tug10: r.tug10, ket: r.ket })),
    }));

    exportSweepingToExcel(
      {
        title,
        namaPekerjaan: title,
        noSpk: wo.spkNumber || '—',
        tanggal: today,
        lokasi: `UP3 BANTEN SELATAN${wo.location ? ` — ${wo.location}` : ''}`,
        pelaksana: wo.vendor || 'PT HILMAN PRIMA PERKASA',
        items,
        signatories: {
          direksiPekerjaan: {
            jabatan1: 'Direksi Pekerjaan',
            jabatan2: 'Asisten Manager Jaringan',
            unit: 'UP3 Banten Selatan',
            nama: '',
          },
          pemeriksa: {
            jabatan1: 'Pemeriksa',
            jabatan2: 'TL Logistik',
            unit: 'UP3 Banten Selatan',
            nama: '',
          },
          direksiPengawas: {
            jabatan1: 'Direksi Pengawas',
            jabatan2: 'TL Pemeliharaan',
            unit: 'UP3 Banten Selatan',
            nama: '',
          },
          pelaksana: {
            perusahaan: wo.vendor || '',
            jabatan: 'DIREKTUR',
            nama: vendorSignerName || '',
          },
        },
      },
      `SWEEPING_MATERIAL_${(wo.noWorkOrder || wo.id).replace(/[^a-zA-Z0-9_-]/g, '_')}`
    );
    showToast('✓ Berhasil mengunduh dokumen Sweeping Material ke format Excel (.xlsx)!');
  };

  const totalPick = sweepingGroups.reduce((acc, g) => acc + g.totalPick, 0);
  const totalInst = sweepingGroups.reduce((acc, g) => acc + g.totalInstalled, 0);
  const totalRet = sweepingGroups.reduce((acc, g) => acc + g.totalReturned, 0);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-3 bg-black/60 backdrop-blur-xs">
      <div className="bg-white rounded-2xl w-full max-w-7xl max-h-[94vh] flex flex-col shadow-2xl border border-slate-200 overflow-hidden">
        <div className="p-3.5 bg-slate-900 text-white flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2">
            <ClipboardCheck className="w-4 h-4 text-emerald-400" />
            <span className="font-bold text-xs">
              Sweeping Material (Terkunci Otomatis TUG-9 &amp; TUG-10) — WO {wo.noWorkOrder || wo.id}
            </span>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              disabled={isSaved}
              onClick={handleSaveToStore}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition cursor-pointer ${isSaved
                ? 'bg-emerald-800 text-emerald-200 cursor-default'
                : 'bg-blue-600 hover:bg-blue-500 text-white shadow-xs'
                }`}
            >
              {isSaved ? <Check className="w-3.5 h-3.5" /> : <Save className="w-3.5 h-3.5" />}
              <span>{isSaved ? 'Tersimpan ke Arsip' : 'Simpan Sweeping'}</span>
            </button>
            <button
              type="button"
              onClick={handleExportExcel}
              className="px-3.5 py-1.5 bg-emerald-700 hover:bg-emerald-600 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer text-white shadow-xs transition"
              title="Unduh format tabel resmi ke Microsoft Excel (.xlsx)"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-200" />
              <span>Cetak Excel</span>
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className="px-3.5 py-1.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer text-white shadow-xs transition"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Cetak / PDF</span>
            </button>
            <button type="button" onClick={onClose} className="p-1.5 text-white/70 hover:text-white cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="px-4 py-2.5 bg-blue-50 border-b border-blue-200 text-[11px] text-blue-900 flex items-center gap-2">
          <Lock className="w-3.5 h-3.5 text-blue-700 shrink-0" />
          <span>
            <b>Auto-Lock Good Issue (GI) SAP:</b> Kolom <b>NOMOR</b> pada Pengambilan (TUG-9) maupun Pengembalian (TUG-10) otomatis terisi <b>Nomor Good Issue (GI)</b> yang diinput Admin Gudang pada menu <b>Mutasi Material</b>.
          </span>
        </div>
        {sweepingGroups.some(
          (g) =>
            g.picks.some((p) => p.vol > 0 && (!p.ref || p.ref === '—')) ||
            g.returs.some((r) => r.vol > 0 && (!r.tug10 || r.tug10 === '—'))
        ) && (
            <div className="px-4 py-2 bg-amber-50 border-b border-amber-200 text-[11px] text-amber-900 font-medium">
              ⚠️ Terdapat baris Pengambilan / Pengembalian yang <b>Nomor Good Issue (GI)</b>-nya masih kosong (<code>—</code>). Silakan lengkapi Nomor GI terlebih dahulu pada menu <b>Mutasi Material</b>.
            </div>
          )}

        <div className="overflow-auto p-5 flex-1">
          <div ref={printRef}>
            <div className="title text-center font-bold text-base mb-3 uppercase">SWEEPING MATERIAL</div>
            <div className="meta text-xs mb-3 space-y-0.5">
              <div><span className="inline-block w-32">NAMA PEKERJAAN</span>: <b className="uppercase">{title}</b></div>
              <div><span className="inline-block w-32">NO SPK</span>: <b>{wo.spkNumber || '-'}</b></div>
              <div><span className="inline-block w-32">TANGGAL</span>: {today}</div>
              <div><span className="inline-block w-32">LOKASI</span>: UP3 BANTEN SELATAN{wo.location ? ` — ${wo.location}` : ''}</div>
              <div><span className="inline-block w-32">PELAKSANA</span>: <b className="uppercase">{wo.vendor}</b></div>
            </div>

            <table className="w-full border-collapse text-[10px] text-center border border-black">
              <thead>
                <tr className="bg-slate-100 font-bold uppercase">
                  <th rowSpan={3} className="border border-black p-1 w-8">NO</th>
                  <th rowSpan={3} className="l border border-black p-1 text-left min-w-[200px]">JENIS MATERIAL</th>
                  <th colSpan={4} className="border border-black p-1">MATERIAL PENGAMBILAN</th>
                  <th colSpan={3} className="border border-black p-1">MATERIAL TERPASANG</th>
                  <th colSpan={4} className="border border-black p-1">MATERIAL DIKEMBALIKAN</th>
                </tr>
                <tr className="bg-slate-100 font-bold uppercase">
                  <th rowSpan={2} className="border border-black p-1 w-10">VOL</th>
                  <th rowSpan={2} className="border border-black p-1 w-10">SAT</th>
                  <th colSpan={2} className="border border-black p-1">RESERVASI/TUG 9</th>
                  <th rowSpan={2} className="border border-black p-1 w-10">VOL</th>
                  <th rowSpan={2} className="border border-black p-1 w-10">SAT</th>
                  <th rowSpan={2} className="border border-black p-1">KETERANGAN</th>
                  <th rowSpan={2} className="border border-black p-1 w-10">VOL</th>
                  <th rowSpan={2} className="border border-black p-1 w-10">SAT</th>
                  <th colSpan={2} className="border border-black p-1">RESERVASI/TUG 10</th>
                </tr>
                <tr className="bg-slate-100 font-bold uppercase">
                  <th className="border border-black p-1 min-w-[120px]">NOMOR</th>
                  <th className="border border-black p-1 w-14">KETERANGAN</th>
                  <th className="border border-black p-1 min-w-[120px]">NOMOR</th>
                  <th className="border border-black p-1 min-w-[90px]">KETERANGAN</th>
                </tr>
              </thead>
              <tbody>
                {sweepingGroups.length === 0 && (
                  <tr>
                    <td colSpan={13} className="border border-black p-4 text-slate-400 italic">
                      Belum ada material yang diambil pada WO ini.
                    </td>
                  </tr>
                )}
                {sweepingGroups.map((g, mi) => {
                  const n = Math.max(g.picks.length, g.installed.length, g.returs.length, 1);
                  return (
                    <React.Fragment key={g.material}>
                      {Array.from({ length: n }).map((_, i) => {
                        const p = g.picks[i];
                        const inst = g.installed[i];
                        const r = g.returs[i];
                        return (
                          <tr key={i}>
                            {i === 0 && (
                              <>
                                <td rowSpan={n} className="border border-black p-1 align-top font-bold">{mi + 1}</td>
                                <td rowSpan={n} className="l border border-black p-1 text-left align-top font-semibold uppercase">
                                  {g.material}
                                </td>
                              </>
                            )}
                            <td className="border border-black p-1 font-mono">{p ? fmt(p.vol) : ''}</td>
                            <td className="border border-black p-1">{p ? g.unit : ''}</td>
                            <td className="border border-black p-1 font-mono text-[9px]">{p ? p.ref : ''}</td>
                            <td className="border border-black p-1">{p ? p.ket : ''}</td>

                            <td className="border border-black p-1 font-mono">{inst ? fmt(inst.vol) : ''}</td>
                            <td className="border border-black p-1">{inst ? g.unit : ''}</td>
                            <td className="border border-black p-1 text-[9px] uppercase">{inst ? inst.ket : ''}</td>

                            <td className="border border-black p-1 font-mono">{r ? fmt(r.vol) : ''}</td>
                            <td className="border border-black p-1">{r ? g.unit : ''}</td>
                            <td className="border border-black p-1 font-mono text-[9px]">{r ? r.tug10 : ''}</td>
                            <td className="border border-black p-1 text-[9px] uppercase">{r ? r.ket : ''}</td>
                          </tr>
                        );
                      })}
                    </React.Fragment>
                  );
                })}
                {sweepingGroups.length > 0 && (
                  <tr className="sub bg-slate-200 font-black">
                    <td colSpan={2} className="border border-black p-1.5 text-right">TOTAL VOLUME :</td>
                    <td className="border border-black p-1.5 font-mono">{fmt(totalPick)}</td>
                    <td colSpan={3} className="border border-black p-1.5"></td>
                    <td className="border border-black p-1.5 font-mono">{fmt(totalInst)}</td>
                    <td colSpan={2} className="border border-black p-1.5"></td>
                    <td className="border border-black p-1.5 font-mono">{fmt(totalRet)}</td>
                    <td colSpan={3} className="border border-black p-1.5"></td>
                  </tr>
                )}
              </tbody>
            </table>

            {/* Tanda Tangan 4 Penanggung Jawab Sesuai Format Resmi PLN */}
            <div className="grid grid-cols-4 gap-4 text-center text-[10.5px] mt-8 pt-2">
              {/* 1. Direksi Pekerjaan (PLN) - Nama diisi nanti oleh Pengawas */}
              <div className="flex flex-col justify-between">
                <div>
                  <div className="font-semibold">Direksi Pekerjaan</div>
                  <div className="text-[10px] text-slate-700">UP3 Banten Selatan</div>
                  <div className="text-[10px] font-bold">Asisten Manager Jaringan</div>
                </div>
                <div className="h-20 flex items-center justify-center my-1">
                  <span className="noprint text-[9px] text-slate-400 italic">
                    (Diisi Pengawas)
                  </span>
                </div>
                <div>
                  <div className="border-b border-black w-36 mx-auto" />
                  <div className="h-4 mt-1" />
                </div>
              </div>

              {/* 2. Pemeriksa (TL Logistik UP3) - Nama diisi nanti oleh Pengawas */}
              <div className="flex flex-col justify-between">
                <div>
                  <div className="font-semibold">Pemeriksa</div>
                  <div className="text-[10px] text-slate-700">UP3 Banten Selatan</div>
                  <div className="text-[10px] font-bold">TL Logistik</div>
                </div>
                <div className="h-20 flex items-center justify-center my-1">
                  <span className="noprint text-[9px] text-slate-400 italic">
                    (Diisi Pengawas)
                  </span>
                </div>
                <div>
                  <div className="border-b border-black w-36 mx-auto" />
                  <div className="h-4 mt-1" />
                </div>
              </div>

              {/* 3. Direksi Pengawas (TL Pemeliharaan / Konstruksi) - Nama diisi nanti oleh Pengawas */}
              <div className="flex flex-col justify-between">
                <div>
                  <div className="font-semibold">Direksi Pengawas</div>
                  <div className="text-[10px] text-slate-700">UP3 Banten Selatan</div>
                  <div className="text-[10px] font-bold">TL Pemeliharaan</div>
                </div>
                <div className="h-20 flex items-center justify-center my-1">
                  <span className="noprint text-[9px] text-slate-400 italic">
                    (Diisi Pengawas)
                  </span>
                </div>
                <div>
                  <div className="border-b border-black w-36 mx-auto" />
                  <div className="h-4 mt-1" />
                </div>
              </div>

              {/* 4. Pelaksana (Vendor Pelaksana - Bertanda Tangan & Nama Bisa Diganti) */}
              <div className="flex flex-col justify-between">
                <div>
                  <div className="font-semibold">Pelaksana</div>
                  <div className="text-[10px] font-bold uppercase truncate px-1">
                    {wo.vendor || 'PT HAFIZH PUTRA PERKASA'}
                  </div>
                  <div className="text-[10px] font-bold">DIREKTUR</div>
                </div>

                <div className="relative h-20 flex items-center justify-center my-1">
                  {vendorSignature ? (
                    <div className="relative flex items-center justify-center">
                      {vendorSignature === 'DEFAULT' ? (
                        <svg
                          className="w-24 h-14 text-blue-900"
                          viewBox="0 0 100 55"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.3"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <path d="M10,40 C18,8 24,46 34,14 C40,6 46,38 56,18 C62,10 68,28 86,22 M38,26 Q50,6 68,10 C78,16 76,38 64,40 C50,42 54,18 66,22" />
                        </svg>
                      ) : (
                        <img
                          src={vendorSignature}
                          alt="Tanda Tangan Vendor"
                          className="h-16 max-w-[130px] object-contain"
                        />
                      )}

                      <div className="absolute -right-3 -top-1 w-16 h-16 rounded-full border-2 border-blue-600/75 border-dashed flex flex-col items-center justify-center text-[6px] font-black text-blue-700 uppercase rotate-[-12deg] pointer-events-none select-none bg-blue-50/25">
                        <span className="text-[5px] tracking-tighter truncate max-w-[52px]">
                          {wo.vendor?.slice(0, 20) || 'REKANAN'}
                        </span>
                        <span className="text-[7.5px] font-black text-blue-800">DISETUJUI</span>
                        <span className="text-[5.5px]">DIREKTUR</span>
                      </div>

                      <button
                        type="button"
                        onClick={() => setIsSigPadOpen(true)}
                        className="noprint absolute -bottom-1.5 bg-white/95 hover:bg-blue-50 text-blue-700 border border-blue-300 rounded px-1.5 py-0.5 text-[8px] font-bold shadow-xs cursor-pointer transition flex items-center gap-0.5"
                        title="Klik untuk menggambar / mengganti tanda tangan vendor"
                      >
                        <PenTool className="w-2.5 h-2.5" />
                        <span>Ganti TTD</span>
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setIsSigPadOpen(true)}
                      className="noprint px-2.5 py-1 rounded bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-300 font-bold text-[9px] flex items-center gap-1 cursor-pointer transition shadow-2xs"
                    >
                      <PenTool className="w-3 h-3" />
                      <span>Goreskan TTD</span>
                    </button>
                  )}
                </div>

                <div>
                  <div className="border-b border-black w-36 mx-auto" />
                  <div className="mt-1">
                    <input
                      type="text"
                      value={vendorSignerName}
                      onChange={(e) => setVendorSignerName(e.target.value.toUpperCase())}
                      className="font-bold underline uppercase text-center w-full bg-transparent hover:bg-slate-50 focus:bg-white border border-transparent hover:border-slate-300 focus:border-blue-500 rounded px-1 py-0.5 text-[10.5px] tracking-tight transition"
                      placeholder="NAMA PENANGGUNG JAWAB VENDOR"
                      title="Klik untuk mengubah nama penanggung jawab vendor"
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {isSigPadOpen && (
        <SignaturePadModal
          isOpen={isSigPadOpen}
          onClose={() => setIsSigPadOpen(false)}
          title={`Tanda Tangan Penanggung Jawab Vendor (${wo.vendor})`}
          initialName={vendorSignerName}
          initialRole="DIREKTUR"
          initialSignature={vendorSignature && vendorSignature !== 'DEFAULT' ? vendorSignature : undefined}
          signerType="creator"
          onSave={(sigDataUrl, name) => {
            setVendorSignature(sigDataUrl);
            if (name) setVendorSignerName(name.toUpperCase());
            setIsSigPadOpen(false);
            showToast('✓ Tanda tangan & nama penanggung jawab vendor berhasil diperbarui');
          }}
        />
      )}
    </div>
  );
};
