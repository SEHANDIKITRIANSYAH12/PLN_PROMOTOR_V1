import { WorkOrderRecord, WoJasaItem, WoMaterialItem } from '@/types';

export interface AutoMaterialRealizationRow {
  material: string;
  kode?: string;
  unit: string;
  qtyAllocated: number;
  qtyTaken: number;
  qtyInstalled: number;
  qtyReturned: number;
  /** Penjelasan transparan asal perhitungan otomatis (audit trail UI) */
  jasaSourceLabel: string;
  /** Rasio capaian jasa efektif (0..1+) */
  jasaRatio: number;
  notes: string;
}

export interface Tug10JasaGateStatus {
  ready: boolean;
  reason?: string;
  badgeLabel: string;
}

/**
 * Cek apakah WO sudah memenuhi syarat wajib Opsi 1 untuk memproses TUG-10:
 * 1. Ada material yang sudah diambil (TUG-9)
 * 2. Surat Jalan (TUG-9) sudah diverifikasi SESUAI oleh Pengawas
 * 3. Progres Jasa sudah disubmit & disahkan oleh Pengawas (tidak sedang pending/ditolak/kosong)
 */
export function getTug10JasaGateStatus(wo: WorkOrderRecord): Tug10JasaGateStatus {
  const takenMats = (wo.materials || []).filter((m) => (m.qtyTaken || 0) > 0);
  if (takenMats.length === 0) {
    return {
      ready: false,
      reason: 'Belum ada material yang diambil dari gudang (TUG-9).',
      badgeLabel: 'Belum Ambil TUG-9',
    };
  }

  if (wo.sjVerificationStatus !== 'SESUAI') {
    return {
      ready: false,
      reason: 'Surat Jalan (TUG-9) wajib diverifikasi SESUAI oleh Pengawas terlebih dahulu.',
      badgeLabel: 'Menunggu Verif SJ',
    };
  }

  const jasaList = wo.jasaItems || [];
  if (jasaList.length === 0) {
    // WO murni pengadaan material tanpa item jasa konstruksi
    return {
      ready: true,
      badgeLabel: 'Siap TUG-10',
    };
  }

  if (wo.progressStatus === 'MENUNGGU_VERIFIKASI_PROGRESS') {
    return {
      ready: false,
      reason:
        'Pengajuan Progres Jasa sedang menunggu verifikasi Pengawas. TUG-10 otomatis terkunci mengikuti hasil verifikasi Pengawas.',
      badgeLabel: 'Menunggu Verif Jasa',
    };
  }

  if (wo.progressStatus === 'DITOLAK') {
    return {
      ready: false,
      reason: `Progres Jasa ditolak Pengawas${wo.progressRejectedReason ? ` ("${wo.progressRejectedReason}")` : ''}. Revisi & sahkan Progres Jasa terlebih dahulu.`,
      badgeLabel: 'Revisi Jasa Dulu',
    };
  }

  const hasVerifiedJasa =
    wo.progressStatus === 'DISETUJUI' ||
    Boolean(wo.progressVerifiedAt) ||
    Boolean(wo.progressJasaLocked);

  if (!hasVerifiedJasa) {
    return {
      ready: false,
      reason:
        'Wajib melaporkan Progres Jasa dan disahkan oleh Pengawas terlebih dahulu agar Qty Terpasang & Retur TUG-10 terhitung otomatis.',
      badgeLabel: 'Wajib Verif Jasa Dulu',
    };
  }

  const isClosedOut = Boolean(wo.progressJasaLocked) || wo.status === 'Closeout';
  if (!isClosedOut) {
    return {
      ready: false,
      reason: 'Vendor hanya dapat melakukan TUG-10 setelah Pengawas menyatakan pekerjaan selesai (Closeout).',
      badgeLabel: 'Menunggu Closeout',
    };
  }

  return {
    ready: true,
    badgeLabel: 'Siap TUG-10 (Auto)',
  };
}

/**
 * Penentu tunggal status akhir "Selesai" (Opsi A):
 * Sebuah WO baru dinyatakan resmi Selesai apabila:
 * 1. Pengawas telah melakukan Kunci & Closeout (`progressJasaLocked` / `status === 'Closeout'`) — di persentase jasa berapa pun.
 * 2. Apabila ada material TUG-9 yang diambil:
 *    - Vendor telah melaporkan Realisasi & TUG-10 (`vendorRealizationSubmitted`)
 *    - Pengawas telah mengesahkan TUG-10 (`pengawasRealizationVerified`)
 *    - Apabila terdapat sisa material retur (`qtyReturned > 0`), Admin Gudang telah menyetujui fisik retur (`returStatus === 'RETUR_DISETUJUI'`).
 */
export function isWoSelesaiOpsiA(wo: WorkOrderRecord): boolean {
  const hasJasa = (wo.jasaItems || []).length > 0;
  const isClosedOut = Boolean(wo.progressJasaLocked) || wo.status === 'Closeout';
  if (hasJasa && !isClosedOut) return false;
  if (!hasJasa && !isClosedOut && wo.status !== 'Selesai' && !wo.pengawasRealizationVerified) return false;

  const mats = wo.materials || [];
  const hasTakenMats = mats.some((m) => !m.isHold && (m.qtyTaken || 0) > 0);
  if (!hasTakenMats) return true;

  if (!wo.vendorRealizationSubmitted || !wo.pengawasRealizationVerified) return false;

  if (
    wo.returStatus === 'MENUNGGU_VERIFIKASI_PENGAWAS' ||
    wo.returStatus === 'MENUNGGU_VERIFIKASI_GUDANG' ||
    wo.returStatus === 'RETUR_DITOLAK'
  ) {
    return false;
  }

  const hasReturnedItems = mats.some((m) => !m.isHold && (m.qtyReturned || 0) > 0);
  if (hasReturnedItems && wo.returStatus !== 'RETUR_DISETUJUI') {
    return false;
  }

  return true;
}

/** Apakah satuan material merupakan satuan kontinu (meter/kg/kms/m3) vs diskrit (bh/set/btg/unit) */
function isContinuousUnit(unit?: string): boolean {
  const u = (unit || '').trim().toLowerCase();
  return u === 'mtr' || u === 'm' || u === "m'" || u === 'meter' || u === 'kms' || u === 'kg' || u === 'm3';
}

function roundClean(val: number, decimals = 2): number {
  const factor = 10 ** decimals;
  return Math.round((val + Number.EPSILON) * factor) / factor;
}

/** Bulatkan volume terpasang sesuai jenis satuan dan pastikan berada di rentang [0, qtyTaken] */
function clampInstalled(rawInstalled: number, qtyTaken: number, unit?: string): { installed: number; returned: number } {
  if (qtyTaken <= 0) return { installed: 0, returned: 0 };
  const takenHasFraction = Math.abs(qtyTaken - Math.round(qtyTaken)) > 1e-6;
  const useDecimals = isContinuousUnit(unit) || takenHasFraction;

  const rounded = useDecimals ? roundClean(rawInstalled, 2) : Math.round(rawInstalled);
  const installed = Math.min(qtyTaken, Math.max(0, rounded));
  const returned = roundClean(Math.max(0, qtyTaken - installed), useDecimals ? 2 : 0);
  return { installed, returned };
}

/** Matriks BOM Konstruksi JTR (Paket 2) untuk perhitungan eksak aksesoris SUTR dari baris Jasa TR-1B..TR-11B */
const JTR_JASA_BOM: Array<{
  match: (descUpper: string) => boolean;
  bom: Record<string, number>;
}> = [
  { match: (d) => /PEMASANGAN KONSTRUKSI SUTR.*TR\s*-\s*1\s*B/.test(d), bom: { suspension70: 1 } },
  { match: (d) => /PEMASANGAN KONSTRUKSI SUTR.*TR\s*-\s*2\s*B/.test(d), bom: { largeAngle70: 1 } },
  { match: (d) => /PEMASANGAN KONSTRUKSI SUTR.*TR\s*-\s*3\s*B/.test(d), bom: { deadEndFixed: 1, deadEndAdj: 1 } },
  { match: (d) => /PEMASANGAN KONSTRUKSI SUTR.*TR\s*-\s*4\s*B/.test(d), bom: { suspension70: 1, deadEndFixed: 1 } },
  { match: (d) => /PEMASANGAN KONSTRUKSI SUTR.*TR\s*-\s*5\s*B/.test(d), bom: { largeAngle70: 1, deadEndFixed: 1 } },
  { match: (d) => /PEMASANGAN KONSTRUKSI SUTR.*TR\s*-\s*6\s*B/.test(d), bom: { deadEndFixed: 1, deadEndAdj: 2 } },
  { match: (d) => /PEMASANGAN KONSTRUKSI SUTR.*TR\s*-\s*7\s*B/.test(d), bom: { suspension70: 1, deadEndFixed: 2 } },
  { match: (d) => /PEMASANGAN KONSTRUKSI SUTR.*TR\s*-\s*8\s*B/.test(d), bom: { largeAngle70: 1, deadEndFixed: 2 } },
  { match: (d) => /PEMASANGAN KONSTRUKSI SUTR.*TR\s*-\s*9\s*B/.test(d), bom: { largeAngle70: 2 } },
  { match: (d) => /PEMASANGAN KONSTRUKSI SUTR.*TR\s*-\s*10\s*B.*AWAL/.test(d), bom: { deadEndFixed: 1, cco70: 4 } },
  {
    match: (d) => /PEMASANGAN KONSTRUKSI SUTR.*TR\s*-\s*10\s*B.*UJUNG/.test(d) || /TR\s*-\s*10\s*B\s*AKHIR/.test(d),
    bom: { deadEndAdj: 1, bundleProtection: 1, groundRod: 1, cableShoeCu70: 1, cco70: 1, jointAlCu70: 1 },
  },
  {
    match: (d) => /PEMASANGAN KONSTRUKSI SUTR.*TR\s*-\s*11\s*B/.test(d),
    bom: { deadEndFixed: 1, cableShoeCu70: 4, jointAlCu70: 4, nyy1x70: 40 },
  },
];

function classifyJtrBomKey(matUpper: string): string | null {
  if (matUpper.includes('SUSPENSION ASSY 70')) return 'suspension70';
  if (matUpper.includes('LARGE ANGLE ASSY 70')) return 'largeAngle70';
  if (matUpper.includes('DEAD END ASSY FIXED 70')) return 'deadEndFixed';
  if (matUpper.includes('DEAD END ASSY ADJ 70')) return 'deadEndAdj';
  if (matUpper.includes('BUNDLE END PROTECTION')) return 'bundleProtection';
  if (matUpper.includes('CCO;AL;35-70') || matUpper.includes('CCO;AL;50-70')) return 'cco70';
  if (matUpper.includes('JOINT ALCU 50-70') || matUpper.includes('JOINT AL 70') || matUpper.includes('JOINT AL-CU 70')) return 'jointAlCu70';
  return null;
}

function sumJasaStats(items: WoJasaItem[]): { target: number; real: number; ratio: number; label: string } | null {
  if (items.length === 0) return null;
  const target = items.reduce((s, j) => s + (Number(j.qtyTarget) || 0), 0);
  const real = items.reduce((s, j) => s + (Number(j.qtyRealisasi) || 0), 0);
  if (target <= 0) return null;
  const ratio = real / target;
  const firstDesc = items[0].deskripsi.length > 42 ? `${items[0].deskripsi.slice(0, 42)}…` : items[0].deskripsi;
  const label =
    items.length === 1
      ? `${firstDesc} (${roundClean(real, 3)}/${roundClean(target, 3)} ${items[0].unit || ''})`.trim()
      : `${items.length} item jasa terkait (${Math.round(ratio * 100)}%)`;
  return { target, real, ratio, label };
}

/** Hitung rasio konstruksi inti WO (mengabaikan baris administrasi murni seperti Foto / As Built / Angkutan bila ada jasa fisik) */
function computeCoreConstructionRatio(jasaItems: WoJasaItem[], fallbackProgressJasa?: number): { ratio: number; label: string } {
  if (!jasaItems || jasaItems.length === 0) {
    const pct = fallbackProgressJasa !== undefined && fallbackProgressJasa > 0 ? fallbackProgressJasa : 100;
    return { ratio: Math.max(0, Math.min(1, pct / 100)), label: `Progres WO (${pct}%)` };
  }

  const physicalItems = jasaItems.filter((j) => {
    const d = (j.deskripsi || '').toUpperCase();
    const isAdminOrTransport =
      d.includes('FOTO DOKUMENTASI') ||
      d.includes('AS BUILT') ||
      d.includes('AS. BUILT') ||
      d.includes('ANGKUTAN') ||
      d.includes('PEMBERSIHAN');
    return !isAdminOrTransport && (Number(j.qtyTarget) || 0) > 0;
  });

  const pool = physicalItems.length > 0 ? physicalItems : jasaItems.filter((j) => (Number(j.qtyTarget) || 0) > 0);
  if (pool.length === 0) {
    const pct = fallbackProgressJasa !== undefined ? fallbackProgressJasa : 0;
    return { ratio: Math.max(0, Math.min(1, pct / 100)), label: `Progres Jasa (${pct}%)` };
  }

  const totalTargetRp = pool.reduce((s, j) => s + (Number(j.qtyTarget) || 0) * (Number(j.hargaSatuan) || 1), 0);
  const totalRealRp = pool.reduce((s, j) => s + (Number(j.qtyRealisasi) || 0) * (Number(j.hargaSatuan) || 1), 0);
  const ratio = totalTargetRp > 0 ? totalRealRp / totalTargetRp : 0;
  const pct = Math.round(ratio * 100);
  return {
    ratio,
    label: `Progres Konstruksi Fisik (${pct}%)`,
  };
}

/**
 * Hitung volume `qtyInstalled` & `qtyReturned` secara OTOMATIS & TERKUNCI PENUH (Opsi 1)
 * untuk seluruh material yang telah diambil vendor pada suatu Work Order berdasarkan `wo.jasaItems`.
 */
export function computeAutoMaterialRealizationFromJasa(
  wo: WorkOrderRecord,
  overrideJasaItems?: WoJasaItem[]
): AutoMaterialRealizationRow[] {
  const jasaItems = overrideJasaItems || wo.jasaItems || [];
  const core = computeCoreConstructionRatio(jasaItems, wo.progressJasa);

  // Precompute agregat BOM JTR dari baris Jasa Konstruksi SUTR (TR-1B s/d TR-11B) jika ada
  const jtrBomTarget: Record<string, number> = {};
  const jtrBomReal: Record<string, number> = {};
  let totalJtrConstTarget = 0;
  let totalJtrConstReal = 0;

  for (const j of jasaItems) {
    const dUpper = (j.deskripsi || '').toUpperCase();
    if (dUpper.includes('PEMBONGKARAN')) continue;
    for (const rule of JTR_JASA_BOM) {
      if (rule.match(dUpper)) {
        const t = Number(j.qtyTarget) || 0;
        const r = Number(j.qtyRealisasi) || 0;
        totalJtrConstTarget += t;
        totalJtrConstReal += r;
        for (const [k, coef] of Object.entries(rule.bom)) {
          jtrBomTarget[k] = (jtrBomTarget[k] || 0) + t * coef;
          jtrBomReal[k] = (jtrBomReal[k] || 0) + r * coef;
        }
        break;
      }
    }
  }

  const findJasa = (predicate: (descUpper: string, j: WoJasaItem) => boolean): WoJasaItem[] =>
    jasaItems.filter((j) => {
      const d = (j.deskripsi || '').toUpperCase();
      if (d.includes('PEMBONGKARAN') || d.startsWith('BONGKAR ') || d.includes('ANGKUTAN')) return false;
      return predicate(d, j);
    });

  return (wo.materials || [])
    .filter((m) => (m.qtyTaken || 0) > 0)
    .map((m: WoMaterialItem) => {
      const taken = Number(m.qtyTaken) || 0;
      const alloc = Number(m.qtyAllocated || m.qtyReksis) || taken;
      // Gunakan nama material asli bila item pernah disubstitusi agar tetap terhubung ke item Jasa asalnya
      const refNameUpper = (m.originalMaterialName || m.material || '').toUpperCase();

      let matchedRatio: number | null = null;
      let directInstalled: number | null = null;
      let sourceLabel = '';

      // 1. Cek Matriks BOM Konstruksi SUTR (Paket 2: Suspension, Large Angle, Dead End, Bundle Protection, CCO, Joint)
      const jtrKey = classifyJtrBomKey(refNameUpper);
      if (jtrKey && (jtrBomTarget[jtrKey] || 0) > 0) {
        matchedRatio = (jtrBomReal[jtrKey] || 0) / jtrBomTarget[jtrKey];
        sourceLabel = `Matriks Jasa SUTR (${roundClean(jtrBomReal[jtrKey] || 0, 2)}/${roundClean(jtrBomTarget[jtrKey], 2)} ${m.unit || 'bh'})`;
      }

      // 2. Transformator Distribusi & Cover Bushing Trafo
      if (matchedRatio === null && (refNameUpper.startsWith('TRF DIS') || refNameUpper.includes('TRAFO INPUT ATAS') || refNameUpper.includes('TRANSFORMATOR'))) {
        const stats =
          sumJasaStats(
            findJasa(
              (d) =>
                (d.includes('PASANG TRAFO') || d.includes('PEMASANGAN TRAFO') || d.includes('TRANSFORMATOR')) &&
                !d.includes('SINGLE CORE') &&
                !d.includes('DUDUKAN')
            )
          ) ||
          sumJasaStats(findJasa((d) => d.includes('TRAFO') && !d.includes('SINGLE CORE'))) ||
          sumJasaStats(
            findJasa(
              (d) =>
                d.includes('RANGKA DUDUKAN GARDU') ||
                d.includes('PASANG RANGKA GARDU') ||
                d.includes('PEMASANGAN HARDWARE')
            )
          );
        if (stats) {
          matchedRatio = stats.ratio;
          sourceLabel = stats.label;
        }
      }

      // 3. Box APP TR (Paket 2)
      if (matchedRatio === null && refNameUpper.includes('BOX APP')) {
        const stats = sumJasaStats(findJasa((d) => d.includes('PEMASANGAN BOX TR') || d.includes('PASANG / BONGKAR BOX')));
        if (stats) {
          matchedRatio = stats.ratio;
          sourceLabel = stats.label;
        }
      }

      // 4. Kubikel 20kV (CBOG, LBS, Metering, TP/PB)
      if (matchedRatio === null && (refNameUpper.startsWith('CUB;') || refNameUpper.includes('KUBIKEL'))) {
        const isCbog = refNameUpper.includes('CBOG');
        const stats = sumJasaStats(
          findJasa((d) =>
            isCbog
              ? d.includes('PGDB') || d.includes('CBOM') || d.includes('CBOG') || d.includes('KUBIKEL')
              : d.includes('KUBIKEL') || d.includes('CUBIKEL')
          )
        );
        if (stats) {
          matchedRatio = stats.ratio;
          sourceLabel = stats.label;
        }
      }

      // 5. Traves Tumpu / Double / Afspan & Cross Arm UNP
      if (matchedRatio === null && (refNameUpper.includes('TRAVES') || refNameUpper.includes('TRAVERS'))) {
        const isGanda = refNameUpper.includes('DOUBLE') || refNameUpper.includes('AFSPAN');
        const stats = sumJasaStats(
          findJasa((d) =>
            isGanda ? d.includes('TRAVERS GANDA') : d.includes('TRAVERS TUNGGAL')
          )
        ) || sumJasaStats(findJasa((d) => d.includes('TRAVERS') || d.includes('RANGKA DUDUKAN GARDU')));
        if (stats) {
          matchedRatio = stats.ratio;
          sourceLabel = stats.label;
        }
      }

      if (matchedRatio === null && refNameUpper.includes('UNP')) {
        const tunggal = sumJasaStats(findJasa((d) => d.includes('TRAVERS TUNGGAL')));
        const ganda = sumJasaStats(findJasa((d) => d.includes('TRAVERS GANDA')));
        if (tunggal || ganda) {
          const unpTarget = (tunggal?.target || 0) * 1 + (ganda?.target || 0) * 2;
          const unpReal = (tunggal?.real || 0) * 1 + (ganda?.real || 0) * 2;
          if (unpTarget > 0) {
            matchedRatio = unpReal / unpTarget;
            sourceLabel = `Jasa Travers UNP (${roundClean(unpReal, 2)}/${roundClean(unpTarget, 2)} btg)`;
          }
        }
      }

      // 6. Pin Isolator & Cover Isolator
      if (matchedRatio === null && (refNameUpper.includes('PINPOST') || refNameUpper.includes('PIN ISOLATOR') || refNameUpper.includes('COVER ISOLATOR'))) {
        const stats = sumJasaStats(findJasa((d) => d.includes('PIN ISOLATOR')));
        if (stats) {
          matchedRatio = stats.ratio;
          sourceLabel = stats.label;
        }
      }

      // 7. Hang / Strain Isolator
      if (matchedRatio === null && (refNameUpper.includes('STRAIN KAP PIN') || refNameUpper.includes('HANG ISOLATOR'))) {
        const stats = sumJasaStats(findJasa((d) => d.includes('HANG ISOLATOR')));
        if (stats) {
          matchedRatio = stats.ratio;
          sourceLabel = stats.label;
        }
      }

      // 8. Top Ties & Double Ties
      if (matchedRatio === null && refNameUpper.includes('TOP TIES')) {
        const stats = sumJasaStats(findJasa((d) => d.includes('TOP TIES')));
        if (stats) {
          matchedRatio = stats.ratio;
          sourceLabel = stats.label;
        }
      }

      if (matchedRatio === null && refNameUpper.includes('DOUBLE TIES')) {
        const stats = sumJasaStats(findJasa((d) => d.includes('DOUBLE SIDE TIES') || d.includes('DOUBLE TIES')));
        if (stats) {
          matchedRatio = stats.ratio;
          sourceLabel = stats.label;
        }
      }

      // 9. Stayset TM & Stayset TR
      if (matchedRatio === null && refNameUpper.includes('STAYSET')) {
        const stats = sumJasaStats(findJasa((d) => d.includes('STAYSET') || d.includes('STAY-SET') || d.includes('TUPANG TARIK')));
        if (stats) {
          matchedRatio = stats.ratio;
          sourceLabel = stats.label;
        }
      }

      // 10. Lightning Arrester (LA), Cut Out, Fuse Link, Serandang, LVSB
      if (matchedRatio === null && (refNameUpper.startsWith('LA;') || refNameUpper.includes('ARRESTER'))) {
        const stats = sumJasaStats(findJasa((d) => d.includes('ARRESTER')));
        if (stats) {
          matchedRatio = stats.ratio;
          sourceLabel = stats.label;
        }
      }

      if (matchedRatio === null && (refNameUpper.includes('CUT OUT') || refNameUpper.includes('FUSE LINK'))) {
        const stats =
          sumJasaStats(findJasa((d) => d.includes('CUT OUT'))) ||
          sumJasaStats(findJasa((d) => d.includes('TRAFO')));
        if (stats) {
          matchedRatio = stats.ratio;
          sourceLabel = stats.label;
        }
      }

      if (matchedRatio === null && (refNameUpper.includes('SERANDANG') || refNameUpper.startsWith('LVSB'))) {
        const stats =
          sumJasaStats(findJasa((d) => d.includes('RANGKA DUDUKAN GARDU') || d.includes('PEMASANGAN HARDWARE'))) ||
          sumJasaStats(findJasa((d) => d.includes('TRAFO')));
        if (stats) {
          matchedRatio = stats.ratio;
          sourceLabel = stats.label;
        }
      }

      // 11. Ground Rod & Pipa Arde & Sepatu Kabel Cu 50mm2
      if (matchedRatio === null && (refNameUpper.includes('GROUND ROD') || refNameUpper.includes('PIPA ARDE') || refNameUpper.includes('PIPE GALV 0.75') || refNameUpper.includes('SHOE CU 50'))) {
        const stats = sumJasaStats(
          findJasa((d) => d.includes('EARTHING ROD') || d.includes('PEMBUMIAN') || d.includes('PIPA ARDE'))
        );
        if (stats) {
          matchedRatio = stats.ratio;
          sourceLabel = stats.label;
        }
      }

      // 12. Konduktor & Kabel Meteran (Opsi 1: Full Auto-Lock mengikuti Jasa Penarikan!)
      if (matchedRatio === null && refNameUpper.includes('AAAC')) {
        const stats = sumJasaStats(findJasa((d) => d.includes('KAWAT A3CS') || d.includes('KAWAT A3C') || d.includes('KAWAT HANTARAN')));
        if (stats) {
          matchedRatio = stats.ratio;
          sourceLabel = stats.label;
        }
      }

      if (matchedRatio === null && refNameUpper.includes('NFA2X-T')) {
        const ticJasa = findJasa((d) => d.includes('PASANG TIC'));
        const stats = sumJasaStats(ticJasa);
        if (stats) {
          // Jika satuan jasa dalam kms dan material dalam mtr, cek volume langsung (kms * 1000) atau rasio
          if ((ticJasa[0]?.unit || '').toLowerCase() === 'kms') {
            directInstalled = stats.real * 1000;
          }
          matchedRatio = stats.ratio;
          sourceLabel = stats.label;
        }
      }

      if (matchedRatio === null && (refNameUpper.includes('NFA2XSY-T') || refNameUpper.includes('MVTIC'))) {
        const stats = sumJasaStats(findJasa((d) => d.includes('MVTIC') || d.includes('SUTM TWISTED')));
        if (stats) {
          matchedRatio = stats.ratio;
          sourceLabel = stats.label;
        }
      }

      if (matchedRatio === null && refNameUpper.includes('NA2XSEYBY')) {
        const stats = sumJasaStats(findJasa((d) => d.includes('PENARIKAN SKTM')));
        if (stats) {
          matchedRatio = stats.ratio;
          sourceLabel = stats.label;
        }
      }

      if (
        matchedRatio === null &&
        (refNameUpper.includes('CABLE PWR;NYY') ||
          refNameUpper.includes('NYFGBY') ||
          refNameUpper.includes('N2XSY') ||
          refNameUpper.includes('PIPA GALVANIZED 3"'))
      ) {
        const stats =
          sumJasaStats(findJasa((d) => d.includes('PENARIKAN KABEL') || d.includes('KABEL NAIK'))) ||
          sumJasaStats(findJasa((d) => d.includes('TERMINASI KABEL'))) ||
          sumJasaStats(findJasa((d) => d.includes('PEMASANGAN HARDWARE') || d.includes('TRAFO')));
        if (stats) {
          matchedRatio = stats.ratio;
          sourceLabel = stats.label;
        }
      }

      if (
        matchedRatio === null &&
        (refNameUpper.includes('CABLE-SHOE') || refNameUpper.includes('CABLE SHOE'))
      ) {
        const stats =
          sumJasaStats(findJasa((d) => d.includes('TERMINASI KABEL'))) ||
          sumJasaStats(findJasa((d) => d.includes('PENARIKAN KABEL') || d.includes('KABEL NAIK'))) ||
          sumJasaStats(findJasa((d) => d.includes('PEMASANGAN HARDWARE') || d.includes('TRAFO')));
        if (stats) {
          matchedRatio = stats.ratio;
          sourceLabel = stats.label;
        }
      }

      // 13. Tiang Beton (WO Tiang / Paket 1 / Paket 2)
      if (matchedRatio === null && (refNameUpper.includes('POLE;CONCRETE') || refNameUpper.startsWith('TIANG BETON') || (refNameUpper.includes('TIANG') && !refNameUpper.includes('SERANDANG')))) {
        const is9m = refNameUpper.includes('9M') || refNameUpper.includes('9 M') || refNameUpper.includes('9/');
        const is12m = refNameUpper.includes('12M') || refNameUpper.includes('12 M') || refNameUpper.includes('12/');
        const is350 = refNameUpper.includes('350');
        const is200 = refNameUpper.includes('200');

        const specificPoleJasa = findJasa((d) => {
          const isPoleWork = d.includes('PONDASI TIANG') || d.includes('PEMASANGAN, TIANG') || d.includes('PENANAMAN TIANG');
          if (!isPoleWork) return false;
          const matchLen = is9m ? d.includes('9') : is12m ? d.includes('12') || d.includes('11 -13') || d.includes('11 - 13') : true;
          const matchDan = is350 ? d.includes('350') : is200 ? d.includes('200') : true;
          return matchLen && matchDan;
        });

        const stats =
          sumJasaStats(specificPoleJasa) ||
          sumJasaStats(findJasa((d) => d.includes('PONDASI TIANG') || d.includes('PEMASANGAN, TIANG') || d.includes('PENANAMAN TIANG')));
        if (stats) {
          matchedRatio = stats.ratio;
          sourceLabel = stats.label;
        }
      }

      // 14. Aksesoris Tiang Umum (Link 25x25, Stainless Steel Strap, Stopping Buckle, Conn H, Non Tension Joint)
      if (
        matchedRatio === null &&
        (refNameUpper.includes('LINK 25X25') ||
          refNameUpper.includes('STAINLESS STEEL STRAP') ||
          refNameUpper.includes('STOPPING BUCKLE') ||
          refNameUpper.includes('CONN;20KV') ||
          refNameUpper.includes('NON TENSION JOINT'))
      ) {
        if (totalJtrConstTarget > 0) {
          matchedRatio = totalJtrConstReal / totalJtrConstTarget;
          sourceLabel = `Jasa Konstruksi SUTR (${roundClean(totalJtrConstReal, 2)}/${roundClean(totalJtrConstTarget, 2)} set)`;
        } else {
          const jtmStructStats = sumJasaStats(
            findJasa((d) => d.includes('TRAVERS') || d.includes('ISOLATOR') || d.includes('KAWAT HANTARAN'))
          );
          if (jtmStructStats) {
            matchedRatio = jtmStructStats.ratio;
            sourceLabel = jtmStructStats.label;
          }
        }
      }

      // Fallback ke rasio konstruksi fisik WO keseluruhan bila material custom/umum
      const effectiveRatio = matchedRatio !== null ? matchedRatio : core.ratio;
      const effectiveLabel = sourceLabel || core.label;

      // Hitung kebutuhan terpasang berdasarkan realisasi Jasa (dibatasi maksimal sebesar yang diambil TUG-9)
      const rawDemand = directInstalled !== null ? directInstalled : alloc * effectiveRatio;
      const { installed, returned } = clampInstalled(rawDemand, taken, m.unit);

      return {
        material: m.material,
        kode: m.kode,
        unit: m.unit || 'bh',
        qtyAllocated: alloc,
        qtyTaken: taken,
        qtyInstalled: installed,
        qtyReturned: returned,
        jasaSourceLabel: effectiveLabel,
        jasaRatio: effectiveRatio,
        notes: m.vendorNotes || (returned > 0 ? `Auto TUG-10 dari Jasa: Retur ${returned} ${m.unit || 'bh'}` : 'Auto dari Jasa: Terpasang Penuh'),
      };
    });
}
