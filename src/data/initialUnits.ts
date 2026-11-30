import { BdStatus, FleetGroup, FleetUnit } from '../types/fleet';

export const RAW_INITIAL_UNIT_CODES: string[] = [
  'PMSC 037',
  'PMSC 039',
  'PMSC 050',
  'PMSC 051',
  'PMSC 052',
  'PMSC 053',
  'PMSC 055',
  'PMSC 056',
  'PMSC 208',
  'PMSC 209',
  'PMSC 210',
  'PMSC 211',
  'PMSC 212',
  'PMSC 215',
  'PMSC 216',
  'PMSC 217',
  'PMSC 218',
  'PMSC 219',
  'PMSC 101',
  'PMVV 103',
  'PMVV 110',
  'PMVV 111',
  'PMVV 112',
  'PMVV 118',
  'PMVV 120',
  'PMVV 121',
  'PMVV 122',
  'PMVV 123',
  'PMVV 125',
  'PMVV 136',
  'PMVV 137',
  'PMVV 138',
  'PMVV 151',
  'PMVV 152',
  'PMVV 155',
  'PMVV 156',
  'PMVV 158',
  'PMVV 159',
  'PMVV 160',
  'PMVV 161',
  'PMVV 162',
  'PMVV 163',
  'PMVV 165',
  'PMVV 166',
  'PMVV 169',
  'PMVV 170',
  'PMVV 171',
  'PMVV 172',
  'PMVV 173',
  'PMVV 175',
  'PMVV 176',
  'PMVV 177',
  'PMVV 178',
  'PMVV 179',
  'PMVV 180',
  'PMVV 181',
  'PMVV 182',
  'PMVV 185',
  'PMVV 187',
  'PMVV 190',
  'PMVV 191',
  'PMVV 192',
  'PMVV 195',
  'PMVV 196',
  'PMVV 197',
  'PMVV 198',
  'PMVV 199',
  'PMVV 200',
  'PMVV 201',
  'PMVV 203',
  'PMVV 205',
  'PMVV 206',
  'PMVV 207',
  'PMVV 233',
  'PMVV 235',
];

export const MAX_SPREADSHEET_SLOTS = 114;

export function detectFleetGroup(code: string): FleetGroup {
  const upper = code.trim().toUpperCase();
  if (upper.startsWith('PMSC')) return 'PMSC';
  if (upper.startsWith('PMVV')) return 'PMVV';
  return 'LAINNYA';
}

export const INITIAL_FLEET_UNITS: FleetUnit[] = RAW_INITIAL_UNIT_CODES.map((code, index) => ({
  id: `unit-${index + 1}`,
  code,
  fleetGroup: detectFleetGroup(code),
  orderIndex: index + 1,
}));

export const BD_LOCATION_SUGGESTIONS: string[] = [
  'Workshop IP',
  'Hauling Road',
  'KM 0',
  'KM 5',
  'KM 10',
  'KM 15',
  'KM 20',
  'Pit / Front Loading',
  'ROM / Stockpile',
  'Crusher / Hopper',
  'Jetty / Port',
  'Fuel Station',
  'Parkiran / Staging',
];

export const COMPONENT_SUGGESTIONS: string[] = [
  'Engine',
  'Transmission',
  'Hydraulic System',
  'Brake System',
  'Electrical',
  'Differential / Axle',
  'Suspension / Spring',
  'Tyre / Rim',
  'Cooling System',
  'Pneumatic / Air System',
  'Steering System',
  'Chassis / Vessel / Cabin',
  'Scheduled PM / Service',
];

export interface BdStatusMeta {
  no: number;
  code: BdStatus;
  label: string;
}

export const BD_STATUS_CATALOG: BdStatusMeta[] = [
  { no: 1, code: 'BS', label: 'Scheduled Maintenance' },
  { no: 2, code: 'B0', label: 'BUS (On Progress)' },
  { no: 3, code: 'B1', label: 'BUS (Waiting Part)' },
  { no: 4, code: 'B2', label: 'BUS (Waiting Man power)' },
  { no: 5, code: 'B3', label: 'BUS (Warranty Dealer)' },
  { no: 6, code: 'B4', label: 'BUS (Accident, Fiss Opt, Fiss Apl)' },
  { no: 7, code: 'B5', label: 'BUS (Breakdown Tyre)' },
  { no: 8, code: 'B6', label: 'BUS (Out Site Repair)' },
  { no: 9, code: 'B7', label: 'BUS (Waiting Transportation)' },
  { no: 10, code: 'B8', label: 'BUS (Waiting Vessel)' },
  { no: 11, code: 'B9', label: 'BUS (Waiting Tool)' },
  { no: 12, code: 'B10', label: 'BUS (Bad Weather)' },
];

export const BD_STATUS_OPTIONS: BdStatus[] = BD_STATUS_CATALOG.map((item) => item.code);

export const BD_STATUS_LABELS: Record<BdStatus, string> = BD_STATUS_CATALOG.reduce(
  (acc, item) => {
    acc[item.code] = item.label;
    return acc;
  },
  {} as Record<BdStatus, string>
);

export function formatBdStatus(code: BdStatus): string {
  const label = BD_STATUS_LABELS[code];
  return label ? `${code} · ${label}` : code;
}

const LEGACY_STATUS_MAP: Record<string, BdStatus> = {
  'Scheduled PM': 'BS',
  Diagnosa: 'B0',
  'In Progress': 'B0',
  'Waiting Part': 'B1',
  'Waiting Mechanic': 'B2',
  'Vendor / Subkon': 'B6',
  Hold: 'B10',
};

export function normalizeBdStatus(raw: string | undefined): BdStatus {
  if (!raw) return 'B0';
  if ((BD_STATUS_OPTIONS as string[]).includes(raw)) {
    return raw as BdStatus;
  }
  return LEGACY_STATUS_MAP[raw] ?? 'B0';
}

export const BD_STATUS_STYLES: Record<
  BdStatus,
  { text: string; bg: string; border: string; bar: string }
> = {
  BS: {
    text: 'text-teal-800 dark:text-teal-300',
    bg: 'bg-teal-50 dark:bg-teal-950/60',
    border: 'border-teal-200 dark:border-teal-800/80',
    bar: 'bg-teal-600 dark:bg-teal-500',
  },
  B0: {
    text: 'text-blue-800 dark:text-blue-300',
    bg: 'bg-blue-50 dark:bg-blue-950/60',
    border: 'border-blue-200 dark:border-blue-800/80',
    bar: 'bg-blue-600 dark:bg-blue-500',
  },
  B1: {
    text: 'text-red-800 dark:text-red-300',
    bg: 'bg-red-50 dark:bg-red-950/60',
    border: 'border-red-200 dark:border-red-800/80',
    bar: 'bg-red-600 dark:bg-red-500',
  },
  B2: {
    text: 'text-orange-800 dark:text-orange-300',
    bg: 'bg-orange-50 dark:bg-orange-950/60',
    border: 'border-orange-200 dark:border-orange-800/80',
    bar: 'bg-orange-500',
  },
  B3: {
    text: 'text-indigo-800 dark:text-indigo-300',
    bg: 'bg-indigo-50 dark:bg-indigo-950/60',
    border: 'border-indigo-200 dark:border-indigo-800/80',
    bar: 'bg-indigo-600 dark:bg-indigo-500',
  },
  B4: {
    text: 'text-rose-900 dark:text-rose-300',
    bg: 'bg-rose-50 dark:bg-rose-950/60',
    border: 'border-rose-200 dark:border-rose-800/80',
    bar: 'bg-rose-700 dark:bg-rose-500',
  },
  B5: {
    text: 'text-amber-800 dark:text-amber-300',
    bg: 'bg-amber-50 dark:bg-amber-950/60',
    border: 'border-amber-200 dark:border-amber-800/80',
    bar: 'bg-amber-500',
  },
  B6: {
    text: 'text-slate-800 dark:text-slate-200',
    bg: 'bg-slate-100 dark:bg-slate-800',
    border: 'border-slate-300 dark:border-slate-700',
    bar: 'bg-slate-600 dark:bg-slate-400',
  },
  B7: {
    text: 'text-amber-900 dark:text-amber-300',
    bg: 'bg-amber-50 dark:bg-amber-950/60',
    border: 'border-amber-200 dark:border-amber-800/80',
    bar: 'bg-amber-600 dark:bg-amber-500',
  },
  B8: {
    text: 'text-cyan-800 dark:text-cyan-300',
    bg: 'bg-cyan-50 dark:bg-cyan-950/60',
    border: 'border-cyan-200 dark:border-cyan-800/80',
    bar: 'bg-cyan-600 dark:bg-cyan-500',
  },
  B9: {
    text: 'text-orange-900 dark:text-orange-300',
    bg: 'bg-orange-50 dark:bg-orange-950/60',
    border: 'border-orange-200 dark:border-orange-800/80',
    bar: 'bg-orange-600 dark:bg-orange-500',
  },
  B10: {
    text: 'text-slate-700 dark:text-slate-300',
    bg: 'bg-slate-100 dark:bg-slate-800',
    border: 'border-slate-300 dark:border-slate-700',
    bar: 'bg-slate-500 dark:bg-slate-400',
  },
};

import { PartStatus } from '../types/fleet';

export interface PartStatusMeta {
  code: Exclude<PartStatus, ''>;
  label: string;
}

export const PART_STATUS_CATALOG: PartStatusMeta[] = [
  { code: 'WAITING_PR_PO', label: 'Menunggu PR / PO' },
  { code: 'PR_CREATED', label: 'Sudah PR / Proses PO' },
  { code: 'ORDERED', label: 'PO Terbit / Proses Beli' },
  { code: 'IN_TRANSIT', label: 'Dalam Pengiriman' },
  { code: 'READY_WAREHOUSE', label: 'Ready di Gudang' },
  { code: 'INSTALLED', label: 'Sudah Terpasang' },
];

export const PART_STATUS_LABELS: Record<PartStatus, string> = {
  '': 'Belum Diatur',
  WAITING_PR_PO: 'Menunggu PR / PO',
  PR_CREATED: 'Sudah PR / Proses PO',
  ORDERED: 'PO Terbit / Proses Beli',
  IN_TRANSIT: 'Dalam Pengiriman',
  READY_WAREHOUSE: 'Ready di Gudang',
  INSTALLED: 'Sudah Terpasang',
};

export function normalizePartStatus(raw?: string | null): PartStatus {
  const val = String(raw ?? '').trim().toUpperCase();
  if (
    val === 'WAITING_PR_PO' ||
    val === 'PR_CREATED' ||
    val === 'ORDERED' ||
    val === 'IN_TRANSIT' ||
    val === 'READY_WAREHOUSE' ||
    val === 'INSTALLED'
  ) {
    return val;
  }
  return '';
}

export const PART_STATUS_STYLES: Record<
  PartStatus,
  { text: string; bg: string; border: string }
> = {
  '': {
    text: 'text-slate-600 dark:text-slate-300',
    bg: 'bg-slate-50 dark:bg-slate-800/80',
    border: 'border-slate-200 dark:border-slate-700',
  },
  WAITING_PR_PO: {
    text: 'text-red-700 dark:text-red-300',
    bg: 'bg-red-50 dark:bg-red-950/60',
    border: 'border-red-200 dark:border-red-800/80',
  },
  PR_CREATED: {
    text: 'text-orange-800 dark:text-orange-300',
    bg: 'bg-orange-50 dark:bg-orange-950/60',
    border: 'border-orange-200 dark:border-orange-800/80',
  },
  ORDERED: {
    text: 'text-amber-800 dark:text-amber-300',
    bg: 'bg-amber-50 dark:bg-amber-950/60',
    border: 'border-amber-200 dark:border-amber-800/80',
  },
  IN_TRANSIT: {
    text: 'text-blue-800 dark:text-blue-300',
    bg: 'bg-blue-50 dark:bg-blue-950/60',
    border: 'border-blue-200 dark:border-blue-800/80',
  },
  READY_WAREHOUSE: {
    text: 'text-emerald-800 dark:text-emerald-300',
    bg: 'bg-emerald-50 dark:bg-emerald-950/60',
    border: 'border-emerald-200 dark:border-emerald-800/80',
  },
  INSTALLED: {
    text: 'text-teal-800 dark:text-teal-300',
    bg: 'bg-teal-50 dark:bg-teal-950/60',
    border: 'border-teal-200 dark:border-teal-800/80',
  },
};

export const ETR_NOTE_SUGGESTIONS: string[] = [
  'Troubleshooting',
  'Recommended Part',
  'Repair On Progress',
  'Pemasangan Part',
  'Test Run / Commissioning',
  'Waiting Manpower',
];

export const PART_LINE_STATUS_SUGGESTIONS: string[] = [
  'WAIT PR',
  'WAIT PO',
  'WAIT PO, Opsi Vendor Lokal',
  'PO Terbit / Proses Beli',
  'Dalam Pengiriman',
  'Part Ready EDJS Site',
  'Stock Ready SCM',
  'Ready di Gudang',
  'Sudah Terpasang',
];

export function getPartLineStatusTone(status?: string): {
  text: string;
  bg: string;
  border: string;
} {
  const s = String(status ?? '').trim().toLowerCase();
  if (!s) {
    return {
      text: 'text-slate-600 dark:text-slate-300',
      bg: 'bg-white dark:bg-slate-800',
      border: 'border-slate-200 dark:border-slate-700',
    };
  }
  if (
    s.includes('ready') ||
    s.includes('stock') ||
    s.includes('terpasang') ||
    s.includes('installed') ||
    s.includes('tersedia')
  ) {
    return {
      text: 'text-emerald-800 dark:text-emerald-300',
      bg: 'bg-emerald-50/80 dark:bg-emerald-950/60',
      border: 'border-emerald-200 dark:border-emerald-800/80',
    };
  }
  if (
    s.includes('wait') ||
    s.includes('menunggu') ||
    s.includes('tunggu') ||
    s.includes('belum')
  ) {
    return {
      text: 'text-red-800 dark:text-red-300',
      bg: 'bg-red-50/80 dark:bg-red-950/60',
      border: 'border-red-200 dark:border-red-800/80',
    };
  }
  if (
    s.includes('kirim') ||
    s.includes('transit') ||
    s.includes('po terbit') ||
    s.includes('proses')
  ) {
    return {
      text: 'text-amber-800 dark:text-amber-300',
      bg: 'bg-amber-50/80 dark:bg-amber-950/60',
      border: 'border-amber-200 dark:border-amber-800/80',
    };
  }
  return {
    text: 'text-blue-800 dark:text-blue-300',
    bg: 'bg-blue-50/70 dark:bg-blue-950/60',
    border: 'border-blue-200 dark:border-blue-800/80',
  };
}


