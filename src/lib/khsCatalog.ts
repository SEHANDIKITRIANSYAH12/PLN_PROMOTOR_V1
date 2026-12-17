import {
  PAKET_1_TEMPLATE_RAW,
  PAKET_2_TEMPLATE_RAW,
  RabRowItem,
} from '@/data/rabMasterData';
import type { KhsCatalogOverrideRecord } from '@/types';

export type KhsTemplateRow = Omit<
  RabRowItem,
  'rencanaVol' | 'rencanaTotal' | 'realisasiVol' | 'realisasiTotal'
>;

export interface ResolvedKhsItem {
  id: string;
  paket: 'paket1' | 'paket2';
  rowNumber: string;
  no: string;
  kode: string;
  desc: string;
  sat: string;
  isHeader: boolean;
  headerLevel: string | null;
  section: 'MATERIAL' | 'JASA';
  subSection: string;
  hargaSatuan: number;
  defaultHargaSatuan: number;
  keterangan: string;
  tahunBerlaku?: string;
  isCustom: boolean;
  isOverridden: boolean;
  isActive: boolean;
  updatedBy?: string;
  updatedAt?: string;
}

const NON_CATALOG_FOOTER_IDS = new Set([
  'p1-475',
  'p2-135',
  'p2-138',
  'p2-145',
  'p2-146',
]);

function isNonCatalogFooterRow(raw: KhsTemplateRow): boolean {
  if (NON_CATALOG_FOOTER_IDS.has(raw.id)) return true;
  if (!raw.isHeader) {
    const descTrim = (raw.desc || '').trim();
    if (!descTrim || descTrim.toLowerCase() === 'catatan') return true;
  }
  return false;
}

export function getBaseTemplateForPaket(paket: 'paket1' | 'paket2'): KhsTemplateRow[] {
  return (paket === 'paket1' ? PAKET_1_TEMPLATE_RAW : PAKET_2_TEMPLATE_RAW).filter(
    (r) => !isNonCatalogFooterRow(r)
  );
}

/**
 * Daftar sub-bagian pekerjaan unik untuk dropdown Create/Edit KHS.
 */
export function getSubSectionsForPaket(
  paket: 'paket1' | 'paket2',
  section?: 'MATERIAL' | 'JASA',
  overrides: KhsCatalogOverrideRecord[] = []
): string[] {
  const seen = new Set<string>();
  const template = getBaseTemplateForPaket(paket);

  for (const row of template) {
    if (section && row.section !== section) continue;
    const sub = (row.subSection || '').trim();
    if (sub && sub !== 'KELOMPOK MATERIAL' && sub !== 'KELOMPOK JASA') {
      seen.add(sub);
    }
  }

  for (const ov of overrides) {
    if (ov.paket !== paket) continue;
    if (section && ov.section !== section) continue;
    const sub = (ov.subSection || '').trim();
    if (sub && sub !== 'KELOMPOK MATERIAL' && sub !== 'KELOMPOK JASA') {
      seen.add(sub);
    }
  }

  return Array.from(seen);
}

/**
 * Gabungkan template dasar (`PAKET_1_TEMPLATE_RAW` / `PAKET_2_TEMPLATE_RAW`)
 * dengan `customKhsPrices` (map harga) dan `khsCatalogOverrides` (metadata, status aktif, & item baru).
 */
export function resolveKhsCatalog(
  paket: 'paket1' | 'paket2',
  customKhsPrices: Record<string, number> = {},
  khsCatalogOverrides: KhsCatalogOverrideRecord[] = []
): ResolvedKhsItem[] {
  const baseRows = getBaseTemplateForPaket(paket);
  const overrideMap = new Map<string, KhsCatalogOverrideRecord>();
  const customRows: KhsCatalogOverrideRecord[] = [];

  for (const ov of khsCatalogOverrides) {
    if (ov.paket !== paket) continue;
    if (ov.isCustom) {
      customRows.push(ov);
    } else {
      overrideMap.set(ov.id, ov);
    }
  }

  const resolved: ResolvedKhsItem[] = baseRows.map((raw) => {
    if (raw.isHeader) {
      return {
        id: raw.id,
        paket,
        rowNumber: raw.rowNumber,
        no: raw.no || '',
        kode: raw.kode || '',
        desc: raw.desc,
        sat: raw.sat || '',
        isHeader: true,
        headerLevel: raw.headerLevel ?? null,
        section: raw.section === 'JASA' ? 'JASA' : 'MATERIAL',
        subSection: raw.subSection || '',
        hargaSatuan: 0,
        defaultHargaSatuan: 0,
        keterangan: raw.keterangan || '',
        isCustom: false,
        isOverridden: false,
        isActive: true,
      };
    }

    const ov = overrideMap.get(raw.id);
    const defaultHarga = raw.hargaSatuan || 0;
    const priceFromMap = customKhsPrices[raw.id];
    const effectivePrice = ov
      ? ov.hargaSatuan
      : priceFromMap !== undefined
        ? priceFromMap
        : defaultHarga;

    return {
      id: raw.id,
      paket,
      rowNumber: raw.rowNumber,
      no: ov ? ov.no : raw.no || '',
      kode: ov ? ov.kode : raw.kode || '',
      desc: ov ? ov.desc : raw.desc,
      sat: ov ? ov.sat : raw.sat || '',
      isHeader: false,
      headerLevel: null,
      section: ov ? ov.section : raw.section === 'JASA' ? 'JASA' : 'MATERIAL',
      subSection: ov ? ov.subSection : raw.subSection || '',
      hargaSatuan: effectivePrice,
      defaultHargaSatuan: defaultHarga,
      keterangan: ov ? ov.keterangan : raw.keterangan || '',
      tahunBerlaku: ov?.tahunBerlaku,
      isCustom: false,
      isOverridden: Boolean(ov) || priceFromMap !== undefined,
      isActive: ov ? ov.isActive !== false : true,
      updatedBy: ov?.updatedBy,
      updatedAt: ov?.updatedAt,
    };
  });

  if (customRows.length > 0) {
    const mapCustom = (ov: KhsCatalogOverrideRecord, idx: number): ResolvedKhsItem => ({
      id: ov.id,
      paket,
      rowNumber: `C-${idx + 1}`,
      no: ov.no || 'NEW',
      kode: ov.kode || '',
      desc: ov.desc,
      sat: ov.sat || 'bh',
      isHeader: false,
      headerLevel: null,
      section: ov.section === 'MATERIAL' ? 'MATERIAL' : 'JASA',
      subSection: ov.subSection || (ov.section === 'MATERIAL' ? 'ITEM MATERIAL TAMBAHAN KHS' : 'ITEM JASA TAMBAHAN KHS'),
      hargaSatuan: customKhsPrices[ov.id] !== undefined ? customKhsPrices[ov.id] : ov.hargaSatuan,
      defaultHargaSatuan: ov.hargaSatuan,
      keterangan: ov.keterangan || 'Item KHS Tambahan',
      tahunBerlaku: ov.tahunBerlaku,
      isCustom: true,
      isOverridden: customKhsPrices[ov.id] !== undefined,
      isActive: ov.isActive !== false,
      updatedBy: ov.updatedBy,
      updatedAt: ov.updatedAt,
    });

    const materialCustom = customRows.filter((c) => c.section === 'MATERIAL').map(mapCustom);
    const jasaCustom = customRows.filter((c) => c.section !== 'MATERIAL').map(mapCustom);

    // Sisipkan item MATERIAL custom sebelum header KELOMPOK JASA, dan item JASA custom di akhir daftar
    const jasaHeaderIdx = resolved.findIndex((r) => r.isHeader && r.section === 'JASA');
    if (materialCustom.length > 0) {
      if (jasaHeaderIdx >= 0) {
        resolved.splice(jasaHeaderIdx, 0, ...materialCustom);
      } else {
        resolved.push(...materialCustom);
      }
    }
    if (jasaCustom.length > 0) {
      resolved.push(...jasaCustom);
    }
  }

  return resolved;
}
