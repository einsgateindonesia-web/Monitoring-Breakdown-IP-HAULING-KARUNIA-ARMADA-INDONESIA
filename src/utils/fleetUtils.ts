import { BD_STATUS_CATALOG, BD_STATUS_LABELS, formatBdStatus } from '../data/initialUnits';
import {
  BdStatus,
  BreakdownRecord,
  FleetGroup,
  FleetUnit,
  PartProcurementLine,
  PartStatus,
  RfuHistoryRecord,
  ScmPartTrackingRecord,
} from '../types/fleet';

export const PART_STATUS_LABELS: Record<string, string> = {
  WAITING_PR_PO: 'Wait PR/PO',
  PR_CREATED: 'PR Created',
  ORDERED: 'Ordered',
  IN_TRANSIT: 'In Transit',
  READY_WAREHOUSE: 'Ready WH',
  INSTALLED: 'Installed',
};

function downloadCsvFile(filename: string, csvContent: string): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return;
  try {
    const blob = new Blob([`\uFEFF${csvContent}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  } catch {
    // Ignore download errors in non-browser environments
  }
}

function csvCell(val: unknown): string {
  const s = String(val ?? '').replace(/\r?\n/g, ' ').replace(/"/g, '""');
  return `"${s}"`;
}

function formatDateLocalYYYYMMDD(d: Date): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getCurrentDateYYYYMMDD(): string {
  return formatDateLocalYYYYMMDD(new Date());
}

export function getCurrentTimeHHMM(): string {
  const d = new Date();
  const hours = String(d.getHours()).padStart(2, '0');
  const minutes = String(d.getMinutes()).padStart(2, '0');
  return `${hours}:${minutes}`;
}

export function getOperationalShiftDateLocal(date: Date = new Date()): string {
  const d = new Date(date.getTime());
  if (d.getHours() < 6) {
    d.setDate(d.getDate() - 1);
  }
  return formatDateLocalYYYYMMDD(d);
}

export function parseDateTimeToMs(dateStr?: string, timeStr?: string): number {
  if (!dateStr) return 0;
  const partsDate = dateStr.trim().split('-').map(Number);
  if (partsDate.length !== 3) return 0;
  const [y, m, d] = partsDate;
  if (!y || !m || !d) return 0;
  let hrs = 0;
  let mins = 0;
  if (timeStr && timeStr.includes(':')) {
    const parts = timeStr.trim().split(':').map(Number);
    hrs = Number.isFinite(parts[0]) ? parts[0] : 0;
    mins = Number.isFinite(parts[1]) ? parts[1] : 0;
  }
  return new Date(y, m - 1, d, hrs, mins, 0, 0).getTime();
}

export function calculateDurationMinutes(
  bdDate?: string,
  bdTime?: string,
  rfuDate?: string,
  rfuTime?: string,
  nowMs: number = Date.now()
): number {
  const startMs = parseDateTimeToMs(bdDate, bdTime);
  if (!startMs) return 0;
  let endMs = nowMs;
  if (rfuDate) {
    const rfuMs = parseDateTimeToMs(rfuDate, rfuTime || '00:00');
    if (rfuMs > startMs) {
      endMs = rfuMs;
    } else {
      return 0;
    }
  }
  const diffMs = endMs - startMs;
  if (diffMs <= 0) return 0;
  return Math.floor(diffMs / 60000);
}

export function formatDurationId(totalMinutes: number | null | undefined): string {
  if (totalMinutes === null || totalMinutes === undefined || !Number.isFinite(totalMinutes)) {
    return '-';
  }
  const safeMin = Math.max(0, Math.floor(totalMinutes));
  if (safeMin === 0) return '0m';
  const days = Math.floor(safeMin / (24 * 60));
  const rem = safeMin % (24 * 60);
  const hours = Math.floor(rem / 60);
  const mins = rem % 60;
  const parts: string[] = [];
  if (days > 0) parts.push(`${days}h`);
  if (hours > 0) parts.push(`${hours}j`);
  if (mins > 0 && days === 0) parts.push(`${mins}m`);
  return parts.length > 0 ? parts.join(' ') : '0m';
}

export function formatReadableDateId(dateStr?: string): string {
  if (!dateStr) return '-';
  const parts = dateStr.trim().split('-');
  if (parts.length !== 3) return dateStr;
  const [y, m, d] = parts;
  const months = [
    'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun',
    'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des',
  ];
  const mIndex = parseInt(m, 10) - 1;
  const monthName = months[mIndex] || m;
  return `${d} ${monthName} ${y}`;
}

export function normalizeMrList(mrInput?: string | string[]): string[] {
  if (!mrInput) return [];
  const rawList = Array.isArray(mrInput) ? mrInput : [mrInput];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const entry of rawList) {
    if (typeof entry !== 'string') continue;
    const tokens = entry.split(/[,;\n]+/);
    for (const tok of tokens) {
      const clean = tok.trim().toUpperCase();
      if (!clean || clean === '-' || seen.has(clean)) continue;
      seen.add(clean);
      out.push(clean);
    }
  }
  return out;
}

export function parseMrInput(raw?: string): string[] {
  return normalizeMrList(raw);
}

export function formatMrNumbers(mrNumbers?: string | string[], fallback: string = '-'): string {
  const list = normalizeMrList(mrNumbers);
  if (list.length === 0) return fallback;
  return list.join(', ');
}

export function formatPrPoDisplay(prNumber?: string, poNumber?: string): string {
  const pr = prNumber?.trim() || '';
  const po = poNumber?.trim() || '';
  if (pr && po) return `${pr} > ${po}`;
  if (pr) return pr;
  if (po) return po;
  return '';
}

export function cleanPartLineItem(item: PartProcurementLine, idx?: number): PartProcurementLine {
  return {
    id:
      item.id?.trim() ||
      (idx !== undefined
        ? `pl-${idx + 1}`
        : `pl-${Math.random().toString(36).slice(2, 10)}`),
    item: item.item?.trim() || '',
    mr: item.mr?.trim() || '',
    prPo: item.prPo?.trim() || '',
    status: item.status?.trim() || '',
    vendor: item.vendor?.trim() || '',
    eta: item.eta?.trim() || '',
  };
}

export function getEffectivePartLines(
  rec: BreakdownRecord | RfuHistoryRecord
): PartProcurementLine[] {
  if (rec.partLines && rec.partLines.length > 0) {
    return rec.partLines.map((pl, idx) => cleanPartLineItem(pl, idx));
  }
  const mrText = formatMrNumbers(rec.mrNumbers, '');
  const prPoText = formatPrPoDisplay(rec.prNumber, rec.poNumber);
  const statusText = rec.partStatus ? PART_STATUS_LABELS[rec.partStatus] || rec.partStatus : '';
  const itemText = rec.partName?.trim() || '';
  if (itemText || mrText || prPoText || statusText) {
    return [
      {
        id: 'legacy-1',
        item: itemText,
        mr: mrText,
        prPo: prPoText,
        status: statusText,
        vendor: '',
        eta: '',
      },
    ];
  }
  return [];
}

export function getNonEmptyPartLines(
  rec: BreakdownRecord | RfuHistoryRecord
): PartProcurementLine[] {
  return getEffectivePartLines(rec).filter(
    (pl) =>
      Boolean(pl.item?.trim()) ||
      Boolean(pl.mr.trim()) ||
      Boolean(pl.prPo.trim()) ||
      Boolean(pl.status.trim()) ||
      Boolean(pl.vendor?.trim()) ||
      Boolean(pl.eta?.trim())
  );
}

export function getEffectiveScmLines(
  rec: BreakdownRecord,
  scmRec?: ScmPartTrackingRecord
): PartProcurementLine[] {
  if (scmRec && scmRec.lines && scmRec.lines.length > 0) {
    return scmRec.lines.map((pl, idx) => cleanPartLineItem(pl, idx));
  }
  return getEffectivePartLines(rec);
}

export function deriveLegacyFieldsFromPartLines(lines: PartProcurementLine[]): {
  mrNumbers: string[];
  prNumber: string;
  poNumber: string;
  partName: string;
} {
  const mrSet = new Set<string>();
  let firstPr = '';
  let firstPo = '';
  let firstItem = '';

  for (const line of lines) {
    if (line.mr) {
      normalizeMrList(line.mr).forEach((m) => mrSet.add(m));
    }
    if (line.prPo) {
      const parts = line.prPo.split('>').map((s) => s.trim());
      if (parts[0] && !firstPr) firstPr = parts[0];
      if (parts[1] && !firstPo) firstPo = parts[1];
    }
    if (line.item?.trim() && !firstItem) {
      firstItem = line.item.trim();
    }
  }

  return {
    mrNumbers: Array.from(mrSet),
    prNumber: firstPr,
    poNumber: firstPo,
    partName: firstItem,
  };
}

export function isActivelyWaitingPart(rec: BreakdownRecord): boolean;
export function isActivelyWaitingPart(status: BdStatus, partStatus?: PartStatus | string): boolean;
export function isActivelyWaitingPart(
  arg1: BreakdownRecord | BdStatus,
  partStatus?: PartStatus | string
): boolean {
  if (typeof arg1 === 'string') {
    if (arg1 === 'B1') return true;
    const ps = (partStatus || '').trim();
    if (ps && ps !== 'READY_WAREHOUSE' && ps !== 'INSTALLED') {
      return true;
    }
    return false;
  }
  const rec = arg1;
  if (rec.status === 'B1') return true;
  if (rec.partStatus && rec.partStatus !== 'READY_WAREHOUSE' && rec.partStatus !== 'INSTALLED') {
    return true;
  }
  return false;
}

export function getAgingSeverity(totalMinutes: number): 'critical' | 'warning' | 'normal' {
  const hours = totalMinutes / 60;
  if (hours >= 24) return 'critical';
  if (hours >= 12) return 'warning';
  return 'normal';
}

export function getEstimasiReadyBdRecords(records: BreakdownRecord[]): BreakdownRecord[] {
  const orderIndex = (code: BdStatus) => {
    if (code === 'B1') return -1;
    const found = BD_STATUS_CATALOG.find((c) => c.code === code);
    return found ? found.no : 999;
  };
  return [...records].sort((a, b) => orderIndex(a.status) - orderIndex(b.status));
}

function parseTimeToMinutes(hhmm?: string): number | null {
  if (!hhmm || !hhmm.includes(':')) return null;
  const [h, m] = hhmm.trim().split(':').map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m) || h < 0 || h > 23 || m < 0 || m > 59) {
    return null;
  }
  return h * 60 + m;
}

function formatMinutesHHMM(totalMin: number): string {
  const norm = ((totalMin % 1440) + 1440) % 1440;
  const hh = String(Math.floor(norm / 60)).padStart(2, '0');
  const mm = String(norm % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function getHourlyWindowRfuRecords(
  rfuHistory: RfuHistoryRecord[],
  refDate: Date = new Date(),
  overrideStart?: string,
  overrideEnd?: string
): {
  records: RfuHistoryRecord[];
  defaultStart: string;
  defaultEnd: string;
  startLabel: string;
  endLabel: string;
} {
  const currentHour = refDate.getHours();
  const prevHour = (currentHour + 23) % 24;
  const defaultStartMin = prevHour * 60 - 15;
  const defaultEndMin = prevHour * 60 + 15;
  const defaultStart = formatMinutesHHMM(defaultStartMin);
  const defaultEnd = formatMinutesHHMM(defaultEndMin);

  const startStr = overrideStart?.trim() || defaultStart;
  const endStr = overrideEnd?.trim() || defaultEnd;
  const startMin = parseTimeToMinutes(startStr) ?? ((defaultStartMin % 1440) + 1440) % 1440;
  const endMin = parseTimeToMinutes(endStr) ?? ((defaultEndMin % 1440) + 1440) % 1440;

  const refDateStr = formatDateLocalYYYYMMDD(refDate);
  const prevDateObj = new Date(refDate.getTime());
  prevDateObj.setDate(prevDateObj.getDate() - 1);
  const prevDateStr = formatDateLocalYYYYMMDD(prevDateObj);

  const wrapsMidnight = startMin > endMin;

  const records = rfuHistory
    .filter((rec) => {
      if (!rec.tanggalRfu || !rec.jamRfu) return false;
      const rfuMin = parseTimeToMinutes(rec.jamRfu);
      if (rfuMin === null) return false;
      if (wrapsMidnight) {
        return (
          (rec.tanggalRfu === prevDateStr && rfuMin >= startMin) ||
          (rec.tanggalRfu === refDateStr && rfuMin <= endMin)
        );
      }
      return rec.tanggalRfu === refDateStr && rfuMin >= startMin && rfuMin <= endMin;
    })
    .sort((a, b) => {
      const am = parseDateTimeToMs(a.tanggalRfu, a.jamRfu);
      const bm = parseDateTimeToMs(b.tanggalRfu, b.jamRfu);
      return bm - am;
    });

  return {
    records,
    defaultStart,
    defaultEnd,
    startLabel: startStr,
    endLabel: endStr,
  };
}

export interface BdTimeSplitSingle {
  totalMinutes: number;
  waitingPartMinutes: number;
  activeRepairMinutes: number;
  isWaitingNow: boolean;
}

export interface BdTimeSplitAggregate {
  statusMinutes: Record<BdStatus, number>;
  totalBdMinutes: number;
  waitingPartMinutes: number;
  activeRepairMinutes: number;
  totalMinutes: number;
  readyMinutes: number;
}

export function computeBdTimeSplit(
  rec: BreakdownRecord,
  nowMs?: number
): BdTimeSplitSingle;
export function computeBdTimeSplit(
  records: BreakdownRecord[],
  totalPeriodMinutes?: number
): BdTimeSplitAggregate;
export function computeBdTimeSplit(
  recordOrRecords: BreakdownRecord | BreakdownRecord[],
  arg2: number = Date.now()
): BdTimeSplitSingle | BdTimeSplitAggregate {
  if (!Array.isArray(recordOrRecords)) {
    const rec = recordOrRecords;
    const nowMs = Number.isFinite(arg2) ? arg2 : Date.now();
    const totalMinutes = calculateDurationMinutes(rec.tanggalBd, rec.jamBd, undefined, undefined, nowMs);
    const isWaitingNow = isActivelyWaitingPart(rec);

    let waitingPartMinutes = Math.max(0, rec.waitingPartAccumulatedMinutes ?? 0);
    const startedMs = rec.waitingPartStartedAt ? Date.parse(rec.waitingPartStartedAt) : NaN;
    if (isWaitingNow) {
      if (Number.isFinite(startedMs) && nowMs > startedMs) {
        waitingPartMinutes += Math.floor((nowMs - startedMs) / 60000);
      } else if (waitingPartMinutes === 0 && rec.status === 'B1') {
        waitingPartMinutes = totalMinutes;
      }
    }
    waitingPartMinutes = Math.min(totalMinutes, waitingPartMinutes);
    const activeRepairMinutes = Math.max(0, totalMinutes - waitingPartMinutes);

    return {
      totalMinutes,
      waitingPartMinutes,
      activeRepairMinutes,
      isWaitingNow,
    };
  }

  const records = recordOrRecords;
  const totalPeriodMinutes = Number.isFinite(arg2) ? arg2 : 24 * 60;
  const nowMs = Date.now();
  const statusMinutes: Record<BdStatus, number> = {
    BS: 0, B0: 0, B1: 0, B2: 0, B3: 0, B4: 0, B5: 0, B6: 0, B7: 0, B8: 0, B9: 0, B10: 0,
  };

  let totalBdMinutes = 0;
  let waitingPartMinutes = 0;
  let activeRepairMinutes = 0;

  for (const rec of records) {
    const split = computeBdTimeSplit(rec, nowMs);
    const st = rec.status || 'B0';
    if (statusMinutes[st] !== undefined) {
      statusMinutes[st] += split.totalMinutes;
    }
    totalBdMinutes += split.totalMinutes;
    waitingPartMinutes += split.waitingPartMinutes;
    activeRepairMinutes += split.activeRepairMinutes;
  }

  const readyMinutes = Math.max(0, totalPeriodMinutes - totalBdMinutes);
  return {
    statusMinutes,
    totalBdMinutes,
    waitingPartMinutes,
    activeRepairMinutes,
    totalMinutes: totalBdMinutes,
    readyMinutes,
  };
}

export function computeEtrStatus(
  bdDate?: string,
  bdTime?: string,
  etr?: string,
  nowMs: number = Date.now()
): {
  text: string;
  isOverdue: boolean;
  expectedEtrMs: number;
  deltaMinutes: number;
} {
  const cleanEtr = etr?.trim() || '';
  if (!cleanEtr || cleanEtr === '-') {
    return { text: '-', isOverdue: false, expectedEtrMs: 0, deltaMinutes: 0 };
  }
  const etrMin = parseTimeToMinutes(cleanEtr);
  if (etrMin === null) {
    return { text: cleanEtr, isOverdue: false, expectedEtrMs: 0, deltaMinutes: 0 };
  }

  const baseDate = bdDate?.trim() || getCurrentDateYYYYMMDD();
  const bdStartMs = parseDateTimeToMs(baseDate, bdTime || '00:00');
  const [y, m, d] = baseDate.split('-').map(Number);
  const hh = Math.floor(etrMin / 60);
  const mm = etrMin % 60;
  let expectedEtrMs = new Date(y, m - 1, d, hh, mm, 0, 0).getTime();
  if (bdStartMs && expectedEtrMs < bdStartMs) {
    expectedEtrMs += 24 * 60 * 60 * 1000;
  }

  const deltaMinutes = Math.floor((nowMs - expectedEtrMs) / 60000);
  return {
    text: cleanEtr,
    isOverdue: deltaMinutes > 0,
    expectedEtrMs,
    deltaMinutes,
  };
}

export function computeRfuTimeSplit(rfu: RfuHistoryRecord): {
  totalMinutes: number;
  waitingPartMinutes: number;
  activeRepairMinutes: number;
} {
  const totalMinutes = calculateDurationMinutes(rfu.tanggalBd, rfu.jamBd, rfu.tanggalRfu, rfu.jamRfu);
  const rawWait =
    rfu.waitingPartMinutes !== undefined
      ? rfu.waitingPartMinutes
      : rfu.lastStatus === 'B1'
      ? totalMinutes
      : 0;
  const waitingPartMinutes = Math.min(totalMinutes, Math.max(0, rawWait));
  const activeRepairMinutes = Math.max(0, totalMinutes - waitingPartMinutes);
  return {
    totalMinutes,
    waitingPartMinutes,
    activeRepairMinutes,
  };
}

export function exportBoardCsv(
  arg1: FleetUnit[] | BreakdownRecord[],
  arg2?: BreakdownRecord[]
): string {
  const runningUnits = Array.isArray(arg2) ? (arg1 as FleetUnit[]) : [];
  const bdRecords = Array.isArray(arg2) ? arg2 : (arg1 as BreakdownRecord[]);

  const headers = [
    'Kondisi',
    'Unit',
    'Grup',
    'Status BD',
    'Tanggal BD',
    'Jam BD',
    'Durasi',
    'PIC',
    'ETR',
    'Ket ETR',
    'Lokasi',
    'MR',
    'PR/PO',
    'Keterangan',
  ];
  const nowMs = Date.now();
  const rows: string[][] = [];

  for (const r of bdRecords) {
    const durMin = calculateDurationMinutes(r.tanggalBd, r.jamBd, undefined, undefined, nowMs);
    rows.push([
      'BD',
      r.unitCode,
      r.fleetGroup,
      formatBdStatus(r.status),
      r.tanggalBd,
      r.jamBd,
      formatDurationId(durMin),
      r.picMekanik || '',
      r.etr || '',
      r.etrNote || '',
      r.lokasi || '',
      formatMrNumbers(r.mrNumbers, ''),
      formatPrPoDisplay(r.prNumber, r.poNumber),
      r.keterangan || '',
    ]);
  }
  for (const u of runningUnits) {
    rows.push(['RUNNING', u.code, u.fleetGroup, '', '', '', '', '', '', '', '', '', '', '']);
  }

  const csv = [
    headers.map(csvCell).join(','),
    ...rows.map((row) => row.map(csvCell).join(',')),
  ].join('\n');

  downloadCsvFile(`laporan-bd-${getCurrentDateYYYYMMDD()}.csv`, csv);
  return csv;
}

export function exportRfuHistoryCsv(records: RfuHistoryRecord[], scopeLabel?: string): string {
  const headers = [
    'Unit',
    'Grup',
    'Status Terakhir',
    'Tanggal BD',
    'Jam BD',
    'Tanggal RFU',
    'Jam RFU',
    'Durasi',
    'Waiting Part',
    'Lokasi',
    'MR',
    'PIC',
    'Keterangan',
    'Komponen',
    'Sub Komponen',
    'Detail Sub',
    'Activity Perbaikan',
  ];
  const rows = records.map((r) => {
    const split = computeRfuTimeSplit(r);
    return [
      r.unitCode,
      r.fleetGroup,
      formatBdStatus(r.lastStatus),
      r.tanggalBd,
      r.jamBd,
      r.tanggalRfu || '',
      r.jamRfu || '',
      formatDurationId(split.totalMinutes),
      formatDurationId(split.waitingPartMinutes),
      r.lokasi || '',
      formatMrNumbers(r.mrNumbers, ''),
      r.picMekanik || '',
      r.keterangan || '',
      r.komponen || '',
      r.subKomponen || '',
      r.detailSubKomponen || '',
      r.activityPerbaikan || '',
    ];
  });
  const csv = [
    headers.map(csvCell).join(','),
    ...rows.map((row) => row.map(csvCell).join(',')),
  ].join('\n');

  const suffix = scopeLabel ? `-${scopeLabel}` : '';
  downloadCsvFile(`riwayat-rfu${suffix}-${getCurrentDateYYYYMMDD()}.csv`, csv);
  return csv;
}

export function exportPopulationCsv(units: FleetUnit[]): string {
  const headers = ['No', 'Unit Code', 'Fleet Group'];
  const rows = units.map((u, i) => [String(i + 1), u.code, u.fleetGroup]);
  const csv = [
    headers.map(csvCell).join(','),
    ...rows.map((row) => row.map(csvCell).join(',')),
  ].join('\n');
  downloadCsvFile(`populasi-armada-${getCurrentDateYYYYMMDD()}.csv`, csv);
  return csv;
}

export function parseFleetPopulationText(text: string): {
  units: FleetUnit[];
  codes: string[];
  duplicateInInput: number;
  invalidCodes: string[];
} {
  const lines = text.split(/\r?\n/);
  const result: FleetUnit[] = [];
  const codes: string[] = [];
  const codeSet = new Set<string>();
  let duplicateInInput = 0;
  let idx = 1;

  for (const line of lines) {
    const clean = line.trim();
    if (!clean) continue;
    const lower = clean.toLowerCase();
    if (lower.startsWith('no,') || lower.startsWith('no\t') || lower.startsWith('unit code')) {
      continue;
    }
    const parts = clean.split(/[,\t;|]/).map((p) => p.trim()).filter(Boolean);
    const candidate = (parts.length >= 2 && /^\d+$/.test(parts[0]) ? parts[1] : parts[0]) || '';
    const code = candidate.trim().toUpperCase().replace(/\s+/g, ' ');
    if (!code) continue;

    if (codeSet.has(code)) {
      duplicateInInput += 1;
      continue;
    }
    codeSet.add(code);
    codes.push(code);
    const group: FleetGroup = code.startsWith('PMSC')
      ? 'PMSC'
      : code.startsWith('PMVV')
      ? 'PMVV'
      : 'LAINNYA';
    result.push({
      id: `unit-${idx}`,
      code,
      fleetGroup: group,
      orderIndex: idx++,
    });
  }

  return {
    units: result,
    codes,
    duplicateInInput,
    invalidCodes: [],
  };
}

export function parseBulkExcelPartRows(rawText: string): PartProcurementLine[] {
  const lines = rawText.split(/\r?\n/);
  const results: PartProcurementLine[] = [];
  let idx = 0;
  for (const l of lines) {
    if (!l.trim()) continue;
    const parts = l.split('\t');
    if (parts.length >= 2) {
      results.push({
        id: `pl-${Date.now()}-${idx++}`,
        item: parts[0]?.trim() || '',
        mr: parts[1]?.trim() || '',
        prPo: parts[2]?.trim() || '',
        status: parts[3]?.trim() || '',
        vendor: parts[4]?.trim() || '',
        eta: parts[5]?.trim() || '',
      });
    } else {
      results.push({
        id: `pl-${Date.now()}-${idx++}`,
        item: '',
        mr: l.trim(),
        prPo: '',
        status: '',
        vendor: '',
        eta: '',
      });
    }
  }
  return results;
}

export function parseBulkScmExcelRows(rawText: string): PartProcurementLine[] {
  return parseBulkExcelPartRows(rawText);
}

export function buildScmWhatsappReport(
  records: BreakdownRecord[],
  scmTrackingMap?: Record<string, ScmPartTrackingRecord>
): string {
  const waitingRecords = records.filter((r) => r.status === 'B1' || isActivelyWaitingPart(r));
  const lines: string[] = [];
  lines.push(`*LAPORAN TRACKING SPAREPART & SCM*`);
  lines.push(``);
  lines.push(`Tanggal : ${formatReadableDateId(getCurrentDateYYYYMMDD())} | Pukul : ${getCurrentTimeHHMM()}`);
  lines.push(`Total Unit Waiting Part (B1) : ${waitingRecords.length} Unit`);
  lines.push(``);
  lines.push(`────────────────────`);
  lines.push(``);

  waitingRecords.forEach((r, idx) => {
    const scmRec = scmTrackingMap?.[r.id];
    const partLines = getEffectiveScmLines(r, scmRec).filter(
      (pl) =>
        Boolean(pl.item?.trim()) ||
        Boolean(pl.mr.trim()) ||
        Boolean(pl.prPo.trim()) ||
        Boolean(pl.status.trim()) ||
        Boolean(pl.vendor?.trim()) ||
        Boolean(pl.eta?.trim())
    );
    const note = scmRec?.scmNote?.trim() || r.partNote?.trim() || '';

    lines.push(`${idx + 1}. *${r.unitCode}*`);
    lines.push(`   • Posisi    : ${r.lokasi?.trim() || '-'}`);
    lines.push(`   • Breakdown : ${r.keterangan?.trim() || '-'}`);
    if (partLines.length > 0) {
      partLines.forEach((pl, pIdx) => {
        if (partLines.length > 1) {
          lines.push(`   • Part #${pIdx + 1}`);
        }
        if (pl.item?.trim()) lines.push(`     - Item   : ${pl.item.trim()}`);
        if (pl.mr.trim()) lines.push(`     - MR     : ${pl.mr.trim()}`);
        if (pl.prPo.trim()) lines.push(`     - PR/PO  : ${pl.prPo.trim()}`);
        if (pl.status.trim()) lines.push(`     - Status : ${pl.status.trim()}`);
        if (pl.vendor?.trim()) lines.push(`     - Vendor : ${pl.vendor.trim()}`);
        if (pl.eta?.trim()) lines.push(`     - ETA    : ${pl.eta.trim()}`);
      });
    }
    if (note) {
      lines.push(`   • Catatan   : ${note}`);
    }
    lines.push(``);
  });

  return lines.join('\n').trimEnd();
}

export function buildSparepartWhatsappReport(records: BreakdownRecord[]): string {
  return buildScmWhatsappReport(records);
}

export function exportScmTrackingCsv(
  records: BreakdownRecord[],
  scmTrackingMap?: Record<string, ScmPartTrackingRecord>
): string {
  const headers = [
    'Unit',
    'Grup',
    'Lokasi',
    'Breakdown',
    'Item Part',
    'No MR',
    'PR / PO',
    'Status Part',
    'Vendor',
    'ETA',
    'Catatan SCM',
  ];
  const rows: string[][] = [];
  for (const rec of records) {
    const scmRec = scmTrackingMap?.[rec.id];
    const partLines = getEffectiveScmLines(rec, scmRec).filter(
      (pl) =>
        Boolean(pl.item?.trim()) ||
        Boolean(pl.mr.trim()) ||
        Boolean(pl.prPo.trim()) ||
        Boolean(pl.status.trim()) ||
        Boolean(pl.vendor?.trim()) ||
        Boolean(pl.eta?.trim())
    );
    const note = scmRec?.scmNote?.trim() || rec.partNote?.trim() || '';
    if (partLines.length === 0) {
      rows.push([
        rec.unitCode,
        rec.fleetGroup,
        rec.lokasi || '',
        rec.keterangan || '',
        '',
        '',
        '',
        '',
        '',
        '',
        note,
      ]);
    } else {
      for (const pl of partLines) {
        rows.push([
          rec.unitCode,
          rec.fleetGroup,
          rec.lokasi || '',
          rec.keterangan || '',
          pl.item || '',
          pl.mr || '',
          pl.prPo || '',
          pl.status || '',
          pl.vendor || '',
          pl.eta || '',
          note,
        ]);
      }
    }
  }
  const csv = [
    headers.map(csvCell).join(','),
    ...rows.map((row) => row.map(csvCell).join(',')),
  ].join('\n');
  downloadCsvFile(`tracking-scm-b1-${getCurrentDateYYYYMMDD()}.csv`, csv);
  return csv;
}

export interface WhatsappReportOptions {
  includeReadyUnits?: boolean;
  includePicEtr?: boolean;
  includeHourlyRfu?: boolean;
  rfuHistory?: RfuHistoryRecord[];
  rfuStartTime?: string;
  rfuEndTime?: string;
  shiftDate?: string;
  nowMs?: number;
}

/**
 * WhatsApp Shift Report Builder:
 * - B1 (Waiting Part) prioritized FIRST at the top across all sections.
 * - Vertical line-by-line unit details in Detail Unit BD per Status for clean mobile scanning.
 * - Extra blank-line spacing between units, status groups, and headings for older readers.
 * - Estimasi Ready Unit numbered sequentially matching total BD unit count.
 */
export function buildWhatsappReport(
  runningUnits: FleetUnit[],
  bdRecords: BreakdownRecord[],
  totalFleetCount: number,
  options: WhatsappReportOptions = {}
): string {
  const {
    includeReadyUnits = true,
    includePicEtr = true,
    includeHourlyRfu = false,
    rfuHistory = [],
    rfuStartTime,
    rfuEndTime,
    shiftDate,
    nowMs = Date.now(),
  } = options;

  const totalFleet = totalFleetCount || runningUnits.length + bdRecords.length;
  const totalBd = bdRecords.length;
  const runningCount = Math.max(0, runningUnits.length);
  const runningPct = totalFleet > 0 ? ((runningCount / totalFleet) * 100).toFixed(1) : '0.0';

  const agingCount = bdRecords.filter(
    (r) => calculateDurationMinutes(r.tanggalBd, r.jamBd, undefined, undefined, nowMs) >= 6 * 60
  ).length;
  const trackPartCount = bdRecords.filter((r) => {
    const hasMr = normalizeMrList(r.mrNumbers).length > 0;
    const hasPartLines = getNonEmptyPartLines(r).length > 0;
    return isActivelyWaitingPart(r) || hasMr || hasPartLines;
  }).length;

  const pmscRunning = runningUnits.filter((u) => u.fleetGroup === 'PMSC').length;
  const pmscBd = bdRecords.filter((r) => r.fleetGroup === 'PMSC').length;
  const pmscTotal = pmscRunning + pmscBd;

  const pmvvRunning = runningUnits.filter((u) => u.fleetGroup === 'PMVV').length;
  const pmvvBd = bdRecords.filter((r) => r.fleetGroup === 'PMVV').length;
  const pmvvTotal = pmvvRunning + pmvvBd;

  // Always place B1 (Waiting Part) FIRST at the very top
  const bdStatusCatalogOrdered = [...BD_STATUS_CATALOG].sort((a, b) => {
    if (a.code === 'B1') return -1;
    if (b.code === 'B1') return 1;
    return a.no - b.no;
  });

  const recordsByStatus: Record<BdStatus, BreakdownRecord[]> = {
    BS: [], B0: [], B1: [], B2: [], B3: [], B4: [],
    B5: [], B6: [], B7: [], B8: [], B9: [], B10: [],
  };

  bdRecords.forEach((rec) => {
    const st = rec.status || 'B0';
    if (recordsByStatus[st]) {
      recordsByStatus[st].push(rec);
    } else {
      recordsByStatus.B0.push(rec);
    }
  });

  // Sort each status group by oldest BD first (longest downtime at top)
  bdStatusCatalogOrdered.forEach((meta) => {
    recordsByStatus[meta.code].sort((a, b) => {
      const aDur = calculateDurationMinutes(a.tanggalBd, a.jamBd, undefined, undefined, nowMs);
      const bDur = calculateDurationMinutes(b.tanggalBd, b.jamBd, undefined, undefined, nowMs);
      return bDur - aDur;
    });
  });

  const nowDate = new Date(nowMs);
  const currentDateStr = formatDateLocalYYYYMMDD(nowDate);
  const currentTimeStr = `${String(nowDate.getHours()).padStart(2, '0')}:${String(
    nowDate.getMinutes()
  ).padStart(2, '0')}`;
  const formattedDate = formatReadableDateId(currentDateStr);
  const shiftDisplayDate = shiftDate
    ? shiftDate.split('-').reverse().join('/')
    : currentDateStr.split('-').reverse().join('/');

  const lines: string[] = [];

  // Header
  lines.push(`*LAPORAN STATUS & UNIT BD*`);
  lines.push(``);
  lines.push(`Tanggal : ${formattedDate} | Pukul : ${currentTimeStr}`);
  lines.push(`Shift   : ${shiftDisplayDate} (06:00 - 06:00)`);
  lines.push(``);
  lines.push(``);

  // Ringkasan Area Dashboard BD
  lines.push(`*RINGKASAN AREA DASHBOARD BD*`);
  lines.push(``);
  lines.push(`Total Armada : ${totalFleet} Unit`);
  lines.push(`Unit Running : ${runningCount} Unit (${runningPct}%)`);
  lines.push(`Unit BD      : ${totalBd} Unit (Aging ≥6j: ${agingCount} | Track Part/MR: ${trackPartCount})`);
  if (pmscTotal > 0) {
    lines.push(`• PMSC : ${pmscRunning}/${pmscTotal} Running (${pmscBd} BD)`);
  }
  if (pmvvTotal > 0) {
    lines.push(`• PMVV : ${pmvvRunning}/${pmvvTotal} Running (${pmvvBd} BD)`);
  }
  lines.push(``);
  lines.push(``);

  // Distribusi Status Unit BD (B1 first)
  lines.push(`*DISTRIBUSI STATUS UNIT BD YANG ADA*`);
  lines.push(``);
  bdStatusCatalogOrdered.forEach((meta) => {
    const count = recordsByStatus[meta.code].length;
    if (count > 0) {
      lines.push(`• ${meta.code} - ${meta.label} : ${count} Unit`);
    }
  });
  lines.push(``);
  lines.push(``);

  // Detail Unit BD per Status (B1 first, vertical line-by-line per unit, zero duplication)
  lines.push(`────────────────────`);
  lines.push(`*DETAIL UNIT BD PER STATUS (${totalBd} UNIT)*`);
  lines.push(``);

  let bdNo = 1;
  bdStatusCatalogOrdered.forEach((meta) => {
    const items = recordsByStatus[meta.code];
    if (items.length === 0) return;

    lines.push(`*[${meta.code}] ${meta.label} (${items.length} Unit)*`);
    lines.push(``);

    items.forEach((rec, idx) => {
      const lok = rec.lokasi?.trim() || '-';
      const ket = rec.keterangan?.trim() || '-';
      const ketLower = ket.toLowerCase();
      const durMin = calculateDurationMinutes(rec.tanggalBd, rec.jamBd, undefined, undefined, nowMs);
      const durText = formatDurationId(durMin);
      const pic = rec.picMekanik?.trim() || '-';
      const etrVal = rec.etr?.trim() && rec.etr.trim() !== '-' ? rec.etr.trim() : '';
      const etrNoteVal = rec.etrNote?.trim() || '';
      const etrSummary =
        etrVal && etrNoteVal
          ? `${etrVal} (${etrNoteVal})`
          : etrVal || etrNoteVal || '';
      const partLines = getNonEmptyPartLines(rec);

      lines.push(`${bdNo}. *${rec.unitCode}*`);
      bdNo += 1;
      lines.push(`   • Jam BD    : ${rec.jamBd || '-'} (Dur: ${durText})`);
      if (includePicEtr) {
        lines.push(`   • PIC       : ${pic}`);
        if (etrSummary) {
          lines.push(`   • ETR       : ${etrSummary}`);
        }
      }
      lines.push(`   • Posisi    : ${lok}`);

      if (partLines.length === 0) {
        const mrText = formatMrNumbers(rec.mrNumbers, '');
        const prPoText = formatPrPoDisplay(rec.prNumber, rec.poNumber);
        const statusText = rec.partStatus ? PART_STATUS_LABELS[rec.partStatus] || rec.partStatus : '';
        if (mrText) lines.push(`   • MR        : ${mrText}`);
        if (prPoText) lines.push(`   • PR/PO     : ${prPoText}`);
        if (statusText) lines.push(`   • Status    : ${statusText}`);
      } else if (partLines.length === 1) {
        const single = partLines[0];
        const itemClean = single.item?.trim() || '';
        if (itemClean && itemClean.toLowerCase() !== ketLower) {
          lines.push(`   • Part      : ${itemClean}`);
        }
        if (single.mr.trim()) lines.push(`   • MR        : ${single.mr.trim()}`);
        if (single.prPo.trim()) lines.push(`   • PR/PO     : ${single.prPo.trim()}`);
        if (single.status.trim()) lines.push(`   • Status    : ${single.status.trim()}`);
      } else {
        lines.push(`   • Part (${partLines.length} item):`);
        partLines.forEach((pl, pIdx) => {
          const itemLabel = pl.item?.trim() ? ` ${pl.item.trim()}` : '';
          lines.push(`     ${pIdx + 1})${itemLabel}`);
          if (pl.mr.trim()) lines.push(`        - MR     : ${pl.mr.trim()}`);
          if (pl.prPo.trim()) lines.push(`        - PR/PO  : ${pl.prPo.trim()}`);
          if (pl.status.trim()) lines.push(`        - Status : ${pl.status.trim()}`);
        });
      }

      lines.push(`   • Breakdown : ${ket}`);

      if (idx < items.length - 1) {
        lines.push(``);
      }
    });

    lines.push(``);
    lines.push(``);
  });

  // Daftar Unit Ready / Running (toggled by includeReadyUnits, vertical continuous numbering 1..total)
  if (includeReadyUnits && runningUnits.length > 0) {
    lines.push(`────────────────────`);
    lines.push(`*DAFTAR UNIT READY / RUNNING (${runningUnits.length} UNIT)*`);
    lines.push(``);

    const sortByCode = (a: FleetUnit, b: FleetUnit) => a.code.localeCompare(b.code);
    const pmscUnits = runningUnits
      .filter((u) => u.fleetGroup === 'PMSC')
      .sort(sortByCode)
      .map((u) => u.code);
    const pmvvUnits = runningUnits
      .filter((u) => u.fleetGroup === 'PMVV')
      .sort(sortByCode)
      .map((u) => u.code);
    const otherUnits = runningUnits
      .filter((u) => u.fleetGroup !== 'PMSC' && u.fleetGroup !== 'PMVV')
      .sort(sortByCode)
      .map((u) => u.code);

    let readyNo = 1;
    if (pmscUnits.length > 0) {
      lines.push(`*PMSC (${pmscUnits.length} Unit)*`);
      pmscUnits.forEach((code) => {
        lines.push(`${readyNo}. ${code}`);
        readyNo += 1;
      });
      lines.push(``);
    }
    if (pmvvUnits.length > 0) {
      lines.push(`*PMVV (${pmvvUnits.length} Unit)*`);
      pmvvUnits.forEach((code) => {
        lines.push(`${readyNo}. ${code}`);
        readyNo += 1;
      });
      lines.push(``);
    }
    if (otherUnits.length > 0) {
      lines.push(`*Lainnya (${otherUnits.length} Unit)*`);
      otherUnits.forEach((code) => {
        lines.push(`${readyNo}. ${code}`);
        readyNo += 1;
      });
      lines.push(``);
    }
    lines.push(``);
  }

  // Last RFU Jam Sebelumnya (opsional)
  if (includeHourlyRfu) {
    const win = getHourlyWindowRfuRecords(rfuHistory, nowDate, rfuStartTime, rfuEndTime);
    lines.push(`────────────────────`);
    lines.push(`*LAST RFU (${win.startLabel} - ${win.endLabel}) · ${win.records.length} UNIT*`);
    lines.push(``);
    if (win.records.length === 0) {
      lines.push(`• Tidak ada unit RFU pada rentang jam ini.`);
    } else {
      win.records.forEach((rec, idx) => {
        const split = computeRfuTimeSplit(rec);
        lines.push(`${idx + 1}. *${rec.unitCode}*`);
        lines.push(`   • Jam RFU   : ${rec.jamRfu || '-'} (Durasi BD: ${formatDurationId(split.totalMinutes)})`);
        lines.push(`   • Breakdown : ${rec.keterangan?.trim() || '-'}`);
        if (idx < win.records.length - 1) {
          lines.push(``);
        }
      });
    }
    lines.push(``);
  }

  return lines.join('\n').trimEnd();
}