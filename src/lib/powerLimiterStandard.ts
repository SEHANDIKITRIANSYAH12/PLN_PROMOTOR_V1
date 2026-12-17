export type PowerLimiterGroup =
  | '1_PHASA'
  | '3_PHASA_LANGSUNG'
  | '3_PHASA_TAK_LANGSUNG_TR'
  | '3_PHASA_TAK_LANGSUNG_TM';

export interface PowerLimiterEntry {
  group: PowerLimiterGroup;
  groupLabel: string;
  dayaVA: number;
  dayaLabel: string;
  breakerLabel: string; // MCB / MCCB / Setting Relay
  breakerType: 'MCB' | 'MCCB' | 'SETTING_RELAY';
  kwhMeter: string;
  ctRatio?: string;
  ptRatio?: string;
  faktorKali: number;
  deprecated?: boolean;
  note?: string;
}

export const POWER_LIMITER_1_PHASA: PowerLimiterEntry[] = [
  { group: '1_PHASA', groupLabel: 'Pelanggan 1 Phasa', dayaVA: 450, dayaLabel: '450 VA', breakerType: 'MCB', breakerLabel: 'MCB 2 A', kwhMeter: 'kWh 1 Phasa 5(20)A', faktorKali: 1 },
  { group: '1_PHASA', groupLabel: 'Pelanggan 1 Phasa', dayaVA: 900, dayaLabel: '900 VA', breakerType: 'MCB', breakerLabel: 'MCB 4 A', kwhMeter: 'kWh 1 Phasa 5(20)A', faktorKali: 1 },
  { group: '1_PHASA', groupLabel: 'Pelanggan 1 Phasa', dayaVA: 1300, dayaLabel: '1.300 VA', breakerType: 'MCB', breakerLabel: 'MCB 6 A', kwhMeter: 'kWh 1 Phasa 5(20)A', faktorKali: 1 },
  { group: '1_PHASA', groupLabel: 'Pelanggan 1 Phasa', dayaVA: 2200, dayaLabel: '2.200 VA', breakerType: 'MCB', breakerLabel: 'MCB 10 A', kwhMeter: 'kWh 1 Phasa 5(20)A', faktorKali: 1 },
  { group: '1_PHASA', groupLabel: 'Pelanggan 1 Phasa', dayaVA: 3500, dayaLabel: '3.500 VA', breakerType: 'MCB', breakerLabel: 'MCB 16 A', kwhMeter: 'kWh 1 Phasa 5(20)A', faktorKali: 1 },
  { group: '1_PHASA', groupLabel: 'Pelanggan 1 Phasa', dayaVA: 4400, dayaLabel: '4.400 VA', breakerType: 'MCB', breakerLabel: 'MCB 20 A', kwhMeter: 'kWh 1 Phasa 5(20)A', faktorKali: 1 },
  { group: '1_PHASA', groupLabel: 'Pelanggan 1 Phasa', dayaVA: 5500, dayaLabel: '5.500 VA', breakerType: 'MCB', breakerLabel: 'MCB 25 A', kwhMeter: 'kWh 1 Phasa 20(60)A', faktorKali: 1 },
  {
    group: '1_PHASA',
    groupLabel: 'Pelanggan 1 Phasa',
    dayaVA: 7700,
    dayaLabel: '7.700 VA',
    breakerType: 'MCB',
    breakerLabel: 'MCB 35 A',
    kwhMeter: 'kWh 1 Phasa 20(60)A',
    faktorKali: 1,
    deprecated: true,
    note: 'Daya 1P 7.700 VA sudah tidak digunakan lagi.',
  },
];

export const POWER_LIMITER_3_PHASA_LANGSUNG: PowerLimiterEntry[] = [
  { group: '3_PHASA_LANGSUNG', groupLabel: 'Pelanggan 3 Phasa Langsung', dayaVA: 6600, dayaLabel: '6.600 VA', breakerType: 'MCB', breakerLabel: 'MCB 3x10 A', kwhMeter: 'kWh 3 Phasa 5(20)A', faktorKali: 1 },
  { group: '3_PHASA_LANGSUNG', groupLabel: 'Pelanggan 3 Phasa Langsung', dayaVA: 10600, dayaLabel: '10.600 VA', breakerType: 'MCB', breakerLabel: 'MCB 3x16 A', kwhMeter: 'kWh 3 Phasa 5(20)A', faktorKali: 1 },
  { group: '3_PHASA_LANGSUNG', groupLabel: 'Pelanggan 3 Phasa Langsung', dayaVA: 13200, dayaLabel: '13.200 VA', breakerType: 'MCB', breakerLabel: 'MCB 3x20 A', kwhMeter: 'kWh 3 Phasa 5(20)A', faktorKali: 1 },
  { group: '3_PHASA_LANGSUNG', groupLabel: 'Pelanggan 3 Phasa Langsung', dayaVA: 16500, dayaLabel: '16.500 VA', breakerType: 'MCB', breakerLabel: 'MCB 3x25 A', kwhMeter: 'kWh 3 Phasa 20(60)A', faktorKali: 1 },
  { group: '3_PHASA_LANGSUNG', groupLabel: 'Pelanggan 3 Phasa Langsung', dayaVA: 23000, dayaLabel: '23.000 VA', breakerType: 'MCB', breakerLabel: 'MCB 3x35 A', kwhMeter: 'kWh 3 Phasa 20(60)A', faktorKali: 1 },
  { group: '3_PHASA_LANGSUNG', groupLabel: 'Pelanggan 3 Phasa Langsung', dayaVA: 33000, dayaLabel: '33.000 VA', breakerType: 'MCB', breakerLabel: 'MCB 3x50 A', kwhMeter: 'kWh 3 Phasa 5(80)A', faktorKali: 1 },
  { group: '3_PHASA_LANGSUNG', groupLabel: 'Pelanggan 3 Phasa Langsung', dayaVA: 41500, dayaLabel: '41.500 VA', breakerType: 'MCB', breakerLabel: 'MCB 3x63 A', kwhMeter: 'kWh 3 Phasa 5(80)A', faktorKali: 1 },
];

export const POWER_LIMITER_3_PHASA_TR: PowerLimiterEntry[] = [
  { group: '3_PHASA_TAK_LANGSUNG_TR', groupLabel: 'Pelanggan 3 Phasa Tak Langsung (TR)', dayaVA: 53000, dayaLabel: '53.000 VA', breakerType: 'MCCB', breakerLabel: 'MCCB 80 A', ctRatio: '100/5 A', faktorKali: 20, kwhMeter: 'kWh Meter 3x57.7/100-240/415 Cls 0.5s' },
  { group: '3_PHASA_TAK_LANGSUNG_TR', groupLabel: 'Pelanggan 3 Phasa Tak Langsung (TR)', dayaVA: 66000, dayaLabel: '66.000 VA', breakerType: 'MCCB', breakerLabel: 'MCCB 100 A', ctRatio: '100/5 A', faktorKali: 20, kwhMeter: 'kWh Meter 3x57.7/100-240/415 Cls 0.5s' },
  { group: '3_PHASA_TAK_LANGSUNG_TR', groupLabel: 'Pelanggan 3 Phasa Tak Langsung (TR)', dayaVA: 82500, dayaLabel: '82.500 VA', breakerType: 'MCCB', breakerLabel: 'MCCB 125 A', ctRatio: '150/5 A', faktorKali: 30, kwhMeter: 'kWh Meter 3x57.7/100-240/415 Cls 0.5s' },
  { group: '3_PHASA_TAK_LANGSUNG_TR', groupLabel: 'Pelanggan 3 Phasa Tak Langsung (TR)', dayaVA: 105000, dayaLabel: '105.000 VA', breakerType: 'MCCB', breakerLabel: 'MCCB 160 A', ctRatio: '150/5 A', faktorKali: 40, kwhMeter: 'kWh Meter 3x57.7/100-240/415 Cls 0.5s' },
  { group: '3_PHASA_TAK_LANGSUNG_TR', groupLabel: 'Pelanggan 3 Phasa Tak Langsung (TR)', dayaVA: 131000, dayaLabel: '131.000 VA', breakerType: 'MCCB', breakerLabel: 'MCCB 200 A', ctRatio: '200/5 A', faktorKali: 40, kwhMeter: 'kWh Meter 3x57.7/100-240/415 Cls 0.5s' },
  { group: '3_PHASA_TAK_LANGSUNG_TR', groupLabel: 'Pelanggan 3 Phasa Tak Langsung (TR)', dayaVA: 147000, dayaLabel: '147.000 VA', breakerType: 'MCCB', breakerLabel: 'MCCB 225 A', ctRatio: '250/5 A', faktorKali: 50, kwhMeter: 'kWh Meter 3x57.7/100-240/415 Cls 0.5s' },
  { group: '3_PHASA_TAK_LANGSUNG_TR', groupLabel: 'Pelanggan 3 Phasa Tak Langsung (TR)', dayaVA: 164000, dayaLabel: '164.000 VA', breakerType: 'MCCB', breakerLabel: 'MCCB 250 A', ctRatio: '250/5 A', faktorKali: 50, kwhMeter: 'kWh Meter 3x57.7/100-240/415 Cls 0.5s' },
  { group: '3_PHASA_TAK_LANGSUNG_TR', groupLabel: 'Pelanggan 3 Phasa Tak Langsung (TR)', dayaVA: 197000, dayaLabel: '197.000 VA', breakerType: 'MCCB', breakerLabel: 'MCCB 300 A', ctRatio: '300/5 A', faktorKali: 60, kwhMeter: 'kWh Meter 3x57.7/100-240/415 Cls 0.5s' },
];

export const POWER_LIMITER_3_PHASA_TM: PowerLimiterEntry[] = [
  { group: '3_PHASA_TAK_LANGSUNG_TM', groupLabel: 'Pelanggan 3 Phasa Tak Langsung (TM)', dayaVA: 240000, dayaLabel: '240 kVA', breakerType: 'SETTING_RELAY', breakerLabel: 'Setting Relay 6,9 A', ctRatio: '10/5 A', ptRatio: '20000/100 V', faktorKali: 400, kwhMeter: 'kWh Meter 3x57.7/100-240/415 Cls 0.2s' },
  { group: '3_PHASA_TAK_LANGSUNG_TM', groupLabel: 'Pelanggan 3 Phasa Tak Langsung (TM)', dayaVA: 345000, dayaLabel: '345 kVA', breakerType: 'SETTING_RELAY', breakerLabel: 'Setting Relay 10 A', ctRatio: '10/5 A', ptRatio: '20000/100 V', faktorKali: 400, kwhMeter: 'kWh Meter 3x57.7/100-240/415 Cls 0.2s' },
  { group: '3_PHASA_TAK_LANGSUNG_TM', groupLabel: 'Pelanggan 3 Phasa Tak Langsung (TM)', dayaVA: 555000, dayaLabel: '555 kVA', breakerType: 'SETTING_RELAY', breakerLabel: 'Setting Relay 16 A', ctRatio: '20/5 A', ptRatio: '20000/100 V', faktorKali: 800, kwhMeter: 'kWh Meter 3x57.7/100-240/415 Cls 0.2s' },
  { group: '3_PHASA_TAK_LANGSUNG_TM', groupLabel: 'Pelanggan 3 Phasa Tak Langsung (TM)', dayaVA: 690000, dayaLabel: '690 kVA', breakerType: 'SETTING_RELAY', breakerLabel: 'Setting Relay 20 A', ctRatio: '20/5 A', ptRatio: '20000/100 V', faktorKali: 800, kwhMeter: 'kWh Meter 3x57.7/100-240/415 Cls 0.2s' },
  { group: '3_PHASA_TAK_LANGSUNG_TM', groupLabel: 'Pelanggan 3 Phasa Tak Langsung (TM)', dayaVA: 865000, dayaLabel: '865 kVA', breakerType: 'SETTING_RELAY', breakerLabel: 'Setting Relay 25 A', ctRatio: '25/5 A', ptRatio: '20000/100 V', faktorKali: 1000, kwhMeter: 'kWh Meter 3x57.7/100-240/415 Cls 0.2s' },
  { group: '3_PHASA_TAK_LANGSUNG_TM', groupLabel: 'Pelanggan 3 Phasa Tak Langsung (TM)', dayaVA: 1110000, dayaLabel: '1.110 kVA', breakerType: 'SETTING_RELAY', breakerLabel: 'Setting Relay 32 A', ctRatio: '40/5 A', ptRatio: '20000/100 V', faktorKali: 1600, kwhMeter: 'kWh Meter 3x57.7/100-240/415 Cls 0.2s' },
  { group: '3_PHASA_TAK_LANGSUNG_TM', groupLabel: 'Pelanggan 3 Phasa Tak Langsung (TM)', dayaVA: 1385000, dayaLabel: '1.385 kVA', breakerType: 'SETTING_RELAY', breakerLabel: 'Setting Relay 40 A', ctRatio: '40/5 A', ptRatio: '20000/100 V', faktorKali: 1600, kwhMeter: 'kWh Meter 3x57.7/100-240/415 Cls 0.2s' },
  { group: '3_PHASA_TAK_LANGSUNG_TM', groupLabel: 'Pelanggan 3 Phasa Tak Langsung (TM)', dayaVA: 1730000, dayaLabel: '1.730 kVA', breakerType: 'SETTING_RELAY', breakerLabel: 'Setting Relay 50 A', ctRatio: '50/5 A', ptRatio: '20000/100 V', faktorKali: 2000, kwhMeter: 'kWh Meter 3x57.7/100-240/415 Cls 0.2s' },
  { group: '3_PHASA_TAK_LANGSUNG_TM', groupLabel: 'Pelanggan 3 Phasa Tak Langsung (TM)', dayaVA: 2180000, dayaLabel: '2.180 kVA', breakerType: 'SETTING_RELAY', breakerLabel: 'Setting Relay 63 A', ctRatio: '75/5 A', ptRatio: '20000/100 V', faktorKali: 3000, kwhMeter: 'kWh Meter 3x57.7/100-240/415 Cls 0.2s' },
  { group: '3_PHASA_TAK_LANGSUNG_TM', groupLabel: 'Pelanggan 3 Phasa Tak Langsung (TM)', dayaVA: 2770000, dayaLabel: '2.770 kVA', breakerType: 'SETTING_RELAY', breakerLabel: 'Setting Relay 80 A', ctRatio: '80/5 A', ptRatio: '20000/100 V', faktorKali: 4000, kwhMeter: 'kWh Meter 3x57.7/100-240/415 Cls 0.2s' },
  { group: '3_PHASA_TAK_LANGSUNG_TM', groupLabel: 'Pelanggan 3 Phasa Tak Langsung (TM)', dayaVA: 3465000, dayaLabel: '3.465 kVA', breakerType: 'SETTING_RELAY', breakerLabel: 'Setting Relay 100 A', ctRatio: '100/5 A', ptRatio: '20000/100 V', faktorKali: 4000, kwhMeter: 'kWh Meter 3x57.7/100-240/415 Cls 0.2s' },
  { group: '3_PHASA_TAK_LANGSUNG_TM', groupLabel: 'Pelanggan 3 Phasa Tak Langsung (TM)', dayaVA: 4360000, dayaLabel: '4.360 kVA', breakerType: 'SETTING_RELAY', breakerLabel: 'Setting Relay 125 A', ctRatio: '150/5 A', ptRatio: '20000/100 V', faktorKali: 6000, kwhMeter: 'kWh Meter 3x57.7/100-240/415 Cls 0.2s' },
  { group: '3_PHASA_TAK_LANGSUNG_TM', groupLabel: 'Pelanggan 3 Phasa Tak Langsung (TM)', dayaVA: 8660000, dayaLabel: '8.660 kVA', breakerType: 'SETTING_RELAY', breakerLabel: 'Setting Relay 250 A', ctRatio: '250/5 A', ptRatio: '20000/100 V', faktorKali: 10000, kwhMeter: 'kWh Meter 3x57.7/100-240/415 Cls 0.2s' },
];

const ALL_POWER_LIMITERS: PowerLimiterEntry[] = [
  ...POWER_LIMITER_1_PHASA,
  ...POWER_LIMITER_3_PHASA_LANGSUNG,
  ...POWER_LIMITER_3_PHASA_TR,
  ...POWER_LIMITER_3_PHASA_TM,
].sort((a, b) => a.dayaVA - b.dayaVA);

export interface PowerLimiterLookupResult {
  entry: PowerLimiterEntry;
  isExactMatch: boolean;
}

export const TANGGA_DAYA_GROUPS = [
  {
    label: '1 Phasa (TR)',
    items: POWER_LIMITER_1_PHASA.filter((e) => !e.deprecated),
  },
  {
    label: '3 Phasa Langsung (TR)',
    items: POWER_LIMITER_3_PHASA_LANGSUNG,
  },
  {
    label: '3 Phasa Tak Langsung (TR)',
    items: POWER_LIMITER_3_PHASA_TR,
  },
  {
    label: '3 Phasa Tak Langsung (TM)',
    items: POWER_LIMITER_3_PHASA_TM,
  },
];

export const ALL_STANDARD_DAYA_VALUES = new Set(
  TANGGA_DAYA_GROUPS.flatMap((g) => g.items.map((i) => i.dayaVA.toLocaleString('id-ID')))
);

/**
 * Cari spesifikasi pembatas daya (MCB/MCCB/Setting Relay), kWh Meter,
 * CT/PT, dan Faktor Kali berdasarkan nilai Daya (VA).
 */
export function lookupPowerLimiterSpec(dayaVA: number): PowerLimiterLookupResult | null {
  if (!dayaVA || dayaVA <= 0) return null;
  const exact = ALL_POWER_LIMITERS.find((e) => e.dayaVA === dayaVA);
  if (exact) return { entry: exact, isExactMatch: true };

  const upper = ALL_POWER_LIMITERS.find((e) => e.dayaVA > dayaVA);
  return {
    entry: upper || ALL_POWER_LIMITERS[ALL_POWER_LIMITERS.length - 1],
    isExactMatch: false,
  };
}
