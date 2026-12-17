import { SweepingMaterialItem, VendorPickupTransaction, WorkOrderRecord } from '@/types';

export interface SweepingPickSubRow {
  vol: number;
  ref: string;
  sjNumber?: string;
  resNumber?: string;
  woNumber?: string;
  ket: string;
}

export interface SweepingInstalledSubRow {
  vol: number;
  ket: string;
}

export interface SweepingReturSubRow {
  vol: number;
  tug10: string;
  ket: string;
}

export interface SweepingMaterialGroup {
  kode?: string;
  material: string;
  unit: string;
  picks: SweepingPickSubRow[];
  installed: SweepingInstalledSubRow[];
  returs: SweepingReturSubRow[];
  totalPick: number;
  totalInstalled: number;
  totalReturned: number;
}

const fmtVol = (n: number): string =>
  Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100);

const roundQty = (n: number): number => Math.round(n * 10000) / 10000;

/**
 * Mengecek kelayakan WO untuk masuk ke Sweeping Material.
 * Wajib: TUG-9 sudah diverifikasi SESUAI dan TUG-10 (Realisasi & Retur) sudah disahkan penuh.
 */
export function checkWoSweepingEligibility(wo: WorkOrderRecord): { eligible: boolean; reason: string } {
  const mats = wo.materials || [];
  if (mats.length === 0) {
    return { eligible: false, reason: 'Tidak ada material pada WO ini' };
  }
  const hasAnyTaken = mats.some(
    (m) => !m.isHold && ((m.qtyTaken || 0) > 0 || (m.qtyTakenSap || 0) > 0 || (m.qtyTakenNonSap || 0) > 0)
  );
  if (!hasAnyTaken) {
    return { eligible: false, reason: 'Belum ada material yang diambil vendor dari gudang (TUG-9)' };
  }
  if (wo.isHold || wo.reservationStatus === 'Hold') {
    return { eligible: false, reason: 'WO sedang berstatus HOLD oleh Pengawas' };
  }
  if (wo.status === 'Verifikasi SJ' || !wo.sjVerificationStatus || wo.sjVerificationStatus === 'BELUM_DIPERIKSA') {
    return { eligible: false, reason: 'Surat Jalan (TUG-9) masih menunggu verifikasi pengawas lapangan' };
  }
  if (wo.sjVerificationStatus === 'ADA_SELISIH') {
    return { eligible: false, reason: 'Surat Jalan (TUG-9) terdapat selisih fisik yang belum diselesaikan' };
  }
  const pendingSjEntry = (wo.suratJalanList || []).find(
    (s) => s.status === 'BELUM_DIPERIKSA' || s.status === 'ADA_SELISIH'
  );
  if (pendingSjEntry) {
    return {
      eligible: false,
      reason: `Surat Jalan (TUG-9) No. ${pendingSjEntry.suratJalanNumber} belum berstatus SESUAI`,
    };
  }
  if ((wo.jasaItems || []).length > 0 && !wo.progressJasaLocked && wo.status !== 'Closeout') {
    return { eligible: false, reason: 'WO belum dinyatakan selesai (Closeout) oleh Pengawas' };
  }
  if (!wo.vendorRealizationSubmitted) {
    return { eligible: false, reason: 'Vendor belum melaporkan Realisasi Terpasang / Retur (TUG-10)' };
  }
  if (!wo.pengawasRealizationVerified) {
    return { eligible: false, reason: 'Realisasi material terpasang & retur (TUG-10) belum disahkan Pengawas' };
  }
  if (wo.returStatus === 'MENUNGGU_VERIFIKASI_PENGAWAS') {
    return { eligible: false, reason: 'Slip Retur (TUG-10) masih menunggu pengesahan Pengawas' };
  }
  if (wo.returStatus === 'MENUNGGU_VERIFIKASI_GUDANG') {
    return { eligible: false, reason: 'Slip Retur (TUG-10) masih menunggu verifikasi Admin Gudang di menu Mutasi' };
  }
  if (wo.returStatus === 'RETUR_DITOLAK') {
    return { eligible: false, reason: 'Slip Retur (TUG-10) ditolak Gudang — perlu revisi di menu Vendor' };
  }
  const hasReturnedItems = mats.some((m) => !m.isHold && (m.qtyReturned || 0) > 0);
  if (hasReturnedItems) {
    if (!(wo.slipReturNumber || '').trim()) {
      return { eligible: false, reason: 'Nomor Slip Retur (TUG-10) belum diisi oleh Vendor' };
    }
    if (wo.returStatus !== 'RETUR_DISETUJUI') {
      return { eligible: false, reason: 'Slip Retur (TUG-10) belum disetujui penuh oleh Gudang' };
    }
  }
  return { eligible: true, reason: 'Siap direkonsiliasi Sweeping Material' };
}

function getSjChannel(
  wo: WorkOrderRecord,
  s: NonNullable<WorkOrderRecord['suratJalanList']>[number]
): 'SAP' | 'NON_SAP' {
  if (s.channel) return s.channel;
  if (s.reservationNumber && wo.reservationNumberNonStock && s.reservationNumber === wo.reservationNumberNonStock) {
    return 'NON_SAP';
  }
  if (s.suratJalanNumber && s.suratJalanNumber.toLowerCase().includes('nonsap')) {
    return 'NON_SAP';
  }
  return 'SAP';
}

/**
 * Ambil Nomor Good Issue (GI) resmi untuk satu Surat Jalan / Transaksi Pengambilan (TUG-9).
 * Kolom NOMOR Pengambilan di Sweeping wajib berisi Nomor Good Issue (bukan Nomor SJ).
 */
function resolvePickupGiNumber(
  wo: WorkOrderRecord,
  sj: NonNullable<WorkOrderRecord['suratJalanList']>[number] | undefined,
  trx: VendorPickupTransaction | undefined,
  sjIndex: number,
  totalSjCount: number,
  isNonSap: boolean
): string {
  const directSjGi = (sj?.giNumber || '').trim();
  if (directSjGi) return directSjGi;

  const directTrxGi = (trx?.giNumber || '').trim();
  if (directTrxGi) return directTrxGi;

  const headerGiParts = (wo.giNumber || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (totalSjCount <= 1 && headerGiParts[0]) {
    return headerGiParts[0];
  }
  if (sjIndex >= 0 && headerGiParts.length === totalSjCount && headerGiParts[sjIndex]) {
    return headerGiParts[sjIndex];
  }

  // Untuk material Non-SAP (misal Tiang Pabrikan) yang tidak memiliki GI Gudang SAP, fallback ke No. Reservasi Non-SAP
  if (isNonSap) {
    return (sj?.reservationNumber || trx?.reservationNumber || wo.reservationNumberNonStock || '—').trim();
  }

  return '—';
}

/**
 * Ambil Nomor Good Issue (GI) resmi untuk Pengembalian / Retur Material (TUG-10).
 * Kolom NOMOR Dikembalikan di Sweeping wajib berisi Nomor Good Issue Retur (bukan Nomor Slip TUG-10).
 */
function resolveReturGiNumber(wo: WorkOrderRecord, isNonSap: boolean): string {
  const returGi = (wo.returGiNumber || '').trim();
  if (returGi) return returGi;

  if (isNonSap) {
    return (wo.slipReturNumber || '—').trim();
  }

  return '—';
}

/**
 * Menurunkan rincian grup Sweeping Material secara OTOMATIS & READ-ONLY
 * langsung dari Nomor Good Issue (GI) Pengambilan TUG-9 dan Nomor Good Issue (GI) Retur TUG-10.
 */
export function deriveSweepingGroupsFromWos(
  wos: WorkOrderRecord[],
  transactions: VendorPickupTransaction[] = []
): SweepingMaterialGroup[] {
  const groupMap = new Map<string, SweepingMaterialGroup>();

  wos.forEach((wo) => {
    const sjListChronological = [...(wo.suratJalanList || [])].reverse();
    const primarySapSjIdx = sjListChronological.findIndex((s) => getSjChannel(wo, s) === 'SAP');
    const primaryNonSapSjIdx = sjListChronological.findIndex((s) => getSjChannel(wo, s) === 'NON_SAP');
    const primarySapSj = primarySapSjIdx >= 0 ? sjListChronological[primarySapSjIdx] : undefined;
    const primaryNonSapSj = primaryNonSapSjIdx >= 0 ? sjListChronological[primaryNonSapSjIdx] : undefined;
    const woTrxChronological = [...transactions.filter((t) => t.woId === wo.id)].reverse();

    (wo.materials || []).forEach((m) => {
      if (m.isHold) return;

      const isTiang =
        (m.kategori || '').toUpperCase().includes('TIANG') ||
        m.material.toLowerCase().includes('pole;concrete') ||
        m.material.toLowerCase().startsWith('tiang beton') ||
        (m.material.toLowerCase().includes('tiang') && !m.material.toLowerCase().includes('serandang')) ||
        Boolean(m.kode && m.kode.toLowerCase().includes('tng'));
      const isNonSapMaterial = m.stockType === 'NON_STOK' || isTiang;

      const resSap = m.qtyReservedSap !== undefined ? m.qtyReservedSap : isTiang ? 0 : m.qtyReserved || 0;
      const qtySap = m.qtyTakenSap !== undefined ? m.qtyTakenSap : Math.min(m.qtyTaken || 0, resSap);
      const qtyNonSap = m.qtyTakenNonSap !== undefined ? m.qtyTakenNonSap : Math.max(0, (m.qtyTaken || 0) - resSap);
      const totalTaken = roundQty((m.qtyTaken || 0) > 0 ? m.qtyTaken || 0 : qtySap + qtyNonSap);

      if (totalTaken <= 0) return;

      const normMatName = m.material.trim().toLowerCase();
      const rawPicks: SweepingPickSubRow[] = [];

      // 1. Utamakan rincian Surat Jalan (TUG-9) aktual dan ambil Nomor Good Issue (GI)-nya
      sjListChronological.forEach((sj, sjIdx) => {
        const matchedItem = (sj.items || []).find(
          (it) => it.material.trim().toLowerCase() === normMatName && (it.qtyTaken || 0) > 0
        );
        if (matchedItem && (matchedItem.qtyTaken || 0) > 0) {
          const sjNo = (sj.suratJalanNumber || '').trim();
          const resNo = (sj.reservationNumber || wo.reservationNumber || '').trim();
          const matchedTrx = woTrxChronological.find((t) => t.suratJalanNumber === sjNo);
          const isSjNonSap = getSjChannel(wo, sj) === 'NON_SAP' || isNonSapMaterial;
          const giLabel = resolvePickupGiNumber(
            wo,
            sj,
            matchedTrx,
            sjIdx,
            sjListChronological.length,
            isSjNonSap
          );
          rawPicks.push({
            vol: roundQty(matchedItem.qtyTaken),
            ref: giLabel,
            sjNumber: sjNo || undefined,
            resNumber: resNo || undefined,
            woNumber: wo.noWorkOrder || wo.id,
            ket: fmtVol(matchedItem.qtyTaken),
          });
        }
      });

      // 2. Fallback ke histori transaksi pickup vendor bila suratJalanList belum memuat rincian items
      if (rawPicks.length === 0 && woTrxChronological.length > 0) {
        woTrxChronological.forEach((trx, trxIdx) => {
          const matchedItem = (trx.items || []).find(
            (it) => it.material.trim().toLowerCase() === normMatName && (it.qtyTakenCurrent || 0) > 0
          );
          if (matchedItem && (matchedItem.qtyTakenCurrent || 0) > 0) {
            const sjNo = (trx.suratJalanNumber || '').trim();
            const resNo = (trx.reservationNumber || wo.reservationNumber || '').trim();
            const matchedSjIdx = sjListChronological.findIndex((s) => s.suratJalanNumber === sjNo);
            const matchedSj = matchedSjIdx >= 0 ? sjListChronological[matchedSjIdx] : undefined;
            const isTrxNonSap = matchedItem.categoryType === 'NON_STOK' || isNonSapMaterial;
            const giLabel = resolvePickupGiNumber(
              wo,
              matchedSj,
              trx,
              matchedSjIdx >= 0 ? matchedSjIdx : trxIdx,
              Math.max(sjListChronological.length, woTrxChronological.length),
              isTrxNonSap
            );
            rawPicks.push({
              vol: roundQty(matchedItem.qtyTakenCurrent),
              ref: giLabel,
              sjNumber: sjNo || undefined,
              resNumber: resNo || undefined,
              woNumber: wo.noWorkOrder || wo.id,
              ket: fmtVol(matchedItem.qtyTakenCurrent),
            });
          }
        });
      }

      // 3. Rekonsiliasi agar jumlah sub-baris pengambilan TUG-9 selalu 100% sama dengan totalTaken WO
      const woPicks: SweepingPickSubRow[] = [];
      if (rawPicks.length > 0) {
        const sumRaw = roundQty(rawPicks.reduce((s, p) => s + p.vol, 0));
        if (Math.abs(sumRaw - totalTaken) <= 1e-6) {
          woPicks.push(...rawPicks);
        } else if (sumRaw < totalTaken) {
          woPicks.push(...rawPicks);
          const diff = roundQty(totalTaken - sumRaw);
          const fallbackGi = ((wo.giNumber || '').split(',')[0] || rawPicks[0].ref || '—').trim();
          woPicks.push({
            vol: diff,
            ref: fallbackGi,
            woNumber: wo.noWorkOrder || wo.id,
            ket: fmtVol(diff),
          });
        } else {
          let remainPick = totalTaken;
          for (const p of rawPicks) {
            if (remainPick <= 1e-6) break;
            const clipped = roundQty(Math.min(p.vol, remainPick));
            remainPick = roundQty(remainPick - clipped);
            if (clipped > 0) {
              woPicks.push({
                ...p,
                vol: clipped,
                ket: fmtVol(clipped),
              });
            }
          }
        }
      } else {
        // 4. Fallback jalur SAP & Non-SAP dari header WO (tetap menggunakan Nomor Good Issue)
        if (qtySap > 0) {
          const sapGi = resolvePickupGiNumber(
            wo,
            primarySapSj,
            undefined,
            primarySapSjIdx,
            sjListChronological.length || 1,
            false
          );
          woPicks.push({
            vol: roundQty(qtySap),
            ref: sapGi,
            sjNumber: primarySapSj?.suratJalanNumber || wo.suratJalanNumber,
            resNumber: primarySapSj?.reservationNumber || wo.reservationNumber,
            woNumber: wo.noWorkOrder || wo.id,
            ket: fmtVol(qtySap),
          });
        }
        if (qtyNonSap > 0) {
          const nonSapGi = resolvePickupGiNumber(
            wo,
            primaryNonSapSj,
            undefined,
            primaryNonSapSjIdx,
            sjListChronological.length || 1,
            true
          );
          woPicks.push({
            vol: roundQty(qtyNonSap),
            ref: nonSapGi,
            sjNumber: primaryNonSapSj?.suratJalanNumber || wo.suratJalanNumberNonStock || wo.suratJalanNumber,
            resNumber: primaryNonSapSj?.reservationNumber || wo.reservationNumberNonStock,
            woNumber: wo.noWorkOrder || wo.id,
            ket: fmtVol(qtyNonSap),
          });
        }
        if (woPicks.length === 0) {
          const defaultGi = ((wo.giNumber || '').split(',')[0] || '—').trim();
          woPicks.push({
            vol: totalTaken,
            ref: defaultGi || '—',
            woNumber: wo.noWorkOrder || wo.id,
            ket: fmtVol(totalTaken),
          });
        }
      }

      // 5. Realisasi Terpasang & Retur TUG-10 langsung dari data WO (utamakan qtyReturnedAccepted dari verifikasi fisik Gudang bila tersedia)
      const rawReturned = Math.max(
        0,
        Number(m.qtyReturnedAccepted !== undefined ? m.qtyReturnedAccepted : m.qtyReturned) || 0
      );
      const qtyReturned = roundQty(Math.min(totalTaken, rawReturned));
      const qtyInstalled = roundQty(Math.max(0, totalTaken - qtyReturned));

      let remainInst = qtyInstalled;
      const woInstalled: SweepingInstalledSubRow[] = woPicks.map((p) => {
        const v = roundQty(Math.min(p.vol, remainInst));
        remainInst = roundQty(Math.max(0, remainInst - v));
        return {
          vol: v,
          ket: v > 0 ? 'TERPASANG SESUAI TUG-10' : '—',
        };
      });
      if (remainInst > 1e-6 && woInstalled.length > 0) {
        woInstalled[0].vol = roundQty(woInstalled[0].vol + remainInst);
        woInstalled[0].ket = 'TERPASANG SESUAI TUG-10';
      }

      const woReturs: SweepingReturSubRow[] =
        qtyReturned > 0
          ? [
              {
                vol: qtyReturned,
                tug10: resolveReturGiNumber(wo, isNonSapMaterial),
                ket: m.returConditionNote && m.returConditionNote !== 'Baik / Lengkap'
                  ? `SISA MATERIAL (${m.returConditionNote})`
                  : 'SISA MATERIAL (TUG-10)',
              },
            ]
          : [];

      const matKey = m.material.trim();
      const unitLabel = (m.unit || 'SET').toUpperCase();

      if (!groupMap.has(matKey)) {
        groupMap.set(matKey, {
          kode: m.kode,
          material: matKey,
          unit: unitLabel,
          picks: [...woPicks],
          installed: [...woInstalled],
          returs: [...woReturs],
          totalPick: totalTaken,
          totalInstalled: qtyInstalled,
          totalReturned: qtyReturned,
        });
      } else {
        const existing = groupMap.get(matKey)!;
        if (woReturs.length > 0) {
          const padCount = Math.max(existing.picks.length, existing.installed.length) - existing.returs.length;
          for (let p = 0; p < padCount; p++) {
            existing.returs.push({ vol: 0, tug10: '—', ket: '—' });
          }
          existing.returs.push(...woReturs);
        }
        existing.picks.push(...woPicks);
        existing.installed.push(...woInstalled);
        existing.totalPick = roundQty(existing.totalPick + totalTaken);
        existing.totalInstalled = roundQty(existing.totalInstalled + qtyInstalled);
        existing.totalReturned = roundQty(existing.totalReturned + qtyReturned);
      }
    });
  });

  return Array.from(groupMap.values());
}

/**
 * Mengubah daftar grup SweepingMaterialGroup menjadi flat SweepingMaterialItem[] untuk disimpan di SweepingRecord.
 */
export function flattenSweepingGroupsToItems(groups: SweepingMaterialGroup[]): SweepingMaterialItem[] {
  const items: SweepingMaterialItem[] = [];

  groups.forEach((g, gi) => {
    const rowCount = Math.max(g.picks.length, g.installed.length, g.returs.length, 1);
    for (let i = 0; i < rowCount; i++) {
      const p = g.picks[i];
      const inst = g.installed[i];
      const r = g.returs[i];

      items.push({
        id: `swp-item-${gi}-${i}`,
        kode: g.kode,
        material: g.material,
        volPengambilan: p ? p.vol : 0,
        satPengambilan: g.unit,
        noTug9: p ? p.ref : '—',
        sjNumber: p?.sjNumber,
        ketPengambilan: p ? p.ket : '—',
        volTerpasang: inst ? inst.vol : 0,
        satTerpasang: g.unit,
        ketTerpasang: inst ? inst.ket : '—',
        volDikembalikan: r ? r.vol : 0,
        satDikembalikan: g.unit,
        noTug10: r && r.vol > 0 ? r.tug10 : '—',
        ketDikembalikan: r && r.vol > 0 ? r.ket : '—',
      });
    }
  });

  return items;
}

/**
 * Mengelompokkan kembali SweepingRecord.items yang sudah tersimpan menjadi SweepingMaterialGroup[]
 * agar tampilan Preview Cetak Arsip sama persis dengan tabel resmi PLN.
 */
export function groupSavedSweepingItems(items: SweepingMaterialItem[]): SweepingMaterialGroup[] {
  const map = new Map<string, SweepingMaterialGroup>();

  (items || []).forEach((it) => {
    const key = (it.material || '').trim();
    if (!key) return;
    const unit = (it.satPengambilan || it.satTerpasang || it.satDikembalikan || 'SET').toUpperCase();
    if (!map.has(key)) {
      map.set(key, {
        kode: it.kode,
        material: key,
        unit,
        picks: [],
        installed: [],
        returs: [],
        totalPick: 0,
        totalInstalled: 0,
        totalReturned: 0,
      });
    }
    const g = map.get(key)!;
    const vPick = Number(it.volPengambilan) || 0;
    const vInst = Number(it.volTerpasang) || 0;
    const vRet = Number(it.volDikembalikan) || 0;

    if (vPick > 0 || (it.noTug9 && it.noTug9 !== '—')) {
      g.picks.push({
        vol: vPick,
        ref: it.noTug9 || '—',
        ket: it.ketPengambilan || fmtVol(vPick),
      });
    }
    if (vInst > 0 || vPick > 0 || (it.ketTerpasang && it.ketTerpasang !== '—')) {
      g.installed.push({
        vol: vInst,
        ket: it.ketTerpasang || (vInst > 0 ? 'TERPASANG SESUAI TUG-10' : '—'),
      });
    }
    if (vRet > 0 || (it.noTug10 && it.noTug10 !== '—')) {
      g.returs.push({
        vol: vRet,
        tug10: it.noTug10 || '—',
        ket: it.ketDikembalikan || (vRet > 0 ? 'SISA MATERIAL (TUG-10)' : '—'),
      });
    }

    g.totalPick = roundQty(g.totalPick + vPick);
    g.totalInstalled = roundQty(g.totalInstalled + vInst);
    g.totalReturned = roundQty(g.totalReturned + vRet);
  });

  return Array.from(map.values());
}

/**
 * Menyegarkan item arsip Sweeping yang pernah tersimpan dengan NomorSJ / SlipRetur lama
 * menjadi Nomor Good Issue (GI) aktual dari Work Order terkait bila tersedia.
 */
export function resolveSweepingItemsWithLiveGi(
  items: SweepingMaterialItem[],
  woIds: string[],
  workOrders: WorkOrderRecord[],
  transactions: VendorPickupTransaction[] = []
): SweepingMaterialItem[] {
  if (!woIds || woIds.length === 0) return items;
  const linkedWos = workOrders.filter((w) => woIds.includes(w.id));
  if (linkedWos.length === 0) return items;

  const sjToGiMap = new Map<string, string>();
  const slipToReturGiMap = new Map<string, string>();
  let singlePickupGi = '';
  let singleReturGi = '';

  linkedWos.forEach((wo) => {
    const sjList = [...(wo.suratJalanList || [])].reverse();
    const trxList = [...transactions.filter((t) => t.woId === wo.id)].reverse();
    sjList.forEach((sj, idx) => {
      const sjNo = (sj.suratJalanNumber || '').trim();
      if (!sjNo) return;
      const matchedTrx = trxList.find((t) => t.suratJalanNumber === sjNo);
      const gi = resolvePickupGiNumber(wo, sj, matchedTrx, idx, sjList.length, getSjChannel(wo, sj) === 'NON_SAP');
      if (gi && gi !== '—') {
        sjToGiMap.set(sjNo, gi);
      }
    });
    if (linkedWos.length === 1 && sjList.length <= 1 && (wo.giNumber || '').trim()) {
      singlePickupGi = wo.giNumber!.split(',')[0].trim();
    }
    if ((wo.returGiNumber || '').trim()) {
      if (wo.slipReturNumber) {
        slipToReturGiMap.set(wo.slipReturNumber.trim(), wo.returGiNumber!.trim());
      }
      if (linkedWos.length === 1) {
        singleReturGi = wo.returGiNumber!.trim();
      }
    }
  });

  return (items || []).map((it) => {
    let nextNoTug9 = it.noTug9;
    const trimmedSj = (it.sjNumber || '').trim();
    if (trimmedSj && sjToGiMap.has(trimmedSj)) {
      nextNoTug9 = sjToGiMap.get(trimmedSj);
    } else if (nextNoTug9 && sjToGiMap.has(nextNoTug9.trim())) {
      nextNoTug9 = sjToGiMap.get(nextNoTug9.trim());
    } else if ((!nextNoTug9 || nextNoTug9.trim() === '—' || /^SJ[-/]/i.test(nextNoTug9.trim())) && (it.volPengambilan || 0) > 0) {
      if (singlePickupGi) {
        nextNoTug9 = singlePickupGi;
      } else if (nextNoTug9 && /^SJ[-/]/i.test(nextNoTug9.trim())) {
        nextNoTug9 = '—';
      }
    }

    let nextNoTug10 = it.noTug10;
    if (nextNoTug10 && slipToReturGiMap.has(nextNoTug10.trim())) {
      nextNoTug10 = slipToReturGiMap.get(nextNoTug10.trim());
    } else if (
      (it.volDikembalikan || 0) > 0 &&
      singleReturGi &&
      (!nextNoTug10 || nextNoTug10.trim() === '—' || /^TUG10[-/]/i.test(nextNoTug10.trim()))
    ) {
      // Hanya timpa nomor TUG-10 jika GI Retur aktual sudah terisi; pertahankan TUG10-... untuk WO Tiang / Non-SAP
      nextNoTug10 = singleReturGi;
    }

    return {
      ...it,
      noTug9: nextNoTug9,
      noTug10: nextNoTug10,
    };
  });
}
