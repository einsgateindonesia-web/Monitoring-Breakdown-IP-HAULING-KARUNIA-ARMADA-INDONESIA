import { BD_STATUS_CATALOG, formatBdStatus } from '../data/initialUnits';
import {
  BdStatus,
  BreakdownRecord,
  FleetGroup,
  FleetUnit,
  RfuHistoryRecord,
} from '../types/fleet';
import {
  formatDurationId,
  formatReadableDateId,
  parseDateTimeToMs,
} from './fleetUtils';
import { getCurrentOperationalShiftDate } from './hourlyShiftUtils';

export type UnitPaPeriodPreset =
  | 'SHIFT_1'
  | 'SHIFT_2'
  | 'TODAY_24H'
  | '7D'
  | 'THIS_MONTH'
  | 'CUSTOM';

export interface UnitPaPeriodSelection {
  preset: UnitPaPeriodPreset;
  shiftDate: string; // YYYY-MM-DD (used for SHIFT_1, SHIFT_2, TODAY_24H)
  customStartDate: string; // YYYY-MM-DD (used for CUSTOM)
  customEndDate: string; // YYYY-MM-DD (used for CUSTOM)
}

export interface UnitPaEventSlice {
  id: string;
  source: 'ACTIVE_BD' | 'RFU_HISTORY';
  isActiveBd: boolean;
  unitCode: string;
  fleetGroup: FleetGroup;
  status: BdStatus;
  tanggalBd: string;
  jamBd: string;
  tanggalRfu: string | null;
  jamRfu: string | null;
  overlapStartMs: number;
  overlapEndMs: number;
  overlapMinutes: number;
  waitingPartMinutesInSlice: number;
  lokasi: string;
  keterangan: string;
  komponen: string;
  subKomponen?: string;
  activityPerbaikan?: string;
  picMekanik: string;
}

export interface UnitPaStatusSlice {
  status: BdStatus;
  label: string;
  minutes: number;
  events: number;
}

export interface UnitPaRow {
  unitCode: string;
  fleetGroup: FleetGroup;
  orderIndex: number;
  currentState: 'RUNNING' | 'BD';
  activeBdStatus: BdStatus | null;
  periodMinutes: number;
  readyMinutes: number;
  bdMinutes: number;
  paPct: number;
  bdEventCount: number;
  mttrMinutes: number | null;
  mtbfMinutes: number | null;
  waitingPartMinutes: number;
  statusSlices: UnitPaStatusSlice[];
  events: UnitPaEventSlice[];
}

export interface StatusDistributionUnitItem {
  unitCode: string;
  fleetGroup: FleetGroup;
  minutes: number;
  eventCount: number;
}

export interface StatusDistributionRow {
  no: number;
  code: BdStatus;
  label: string;
  eventCount: number;
  unitCount: number;
  totalMinutes: number;
  shareOfBdPct: number;
  unitBreakdowns: StatusDistributionUnitItem[];
}

export interface UnitPaReport {
  preset: UnitPaPeriodPreset;
  windowLabel: string;
  windowRangeText: string;
  windowStartMs: number;
  windowEndMs: number;
  effectiveEndMs: number;
  periodMinutes: number;
  isOngoing: boolean;
  hasStarted: boolean;
  targetPaPct: number;
  totalFleetCount: number;
  avgPaPct: number;
  totalPeriodUnitMinutes: number;
  totalReadyUnitMinutes: number;
  totalBdUnitMinutes: number;
  totalWaitingPartMinutes: number;
  totalBdEventCount: number;
  avgMttrMinutes: number | null;
  avgMtbfMinutes: number | null;
  unitsMeetingTargetCount: number;
  unitsBelowTargetCount: number;
  unitsWithBdCount: number;
  unitsPerfectCount: number;
  rows: UnitPaRow[];
  worstUnits: UnitPaRow[];
  statusDistribution: StatusDistributionRow[];
}

function addDaysYYYYMMDD(dateStr: string, deltaDays: number): string {
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) return dateStr;
  const dt = new Date(parts[0], parts[1] - 1, parts[2] + deltaDays);
  const yy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function formatDateTimeShortId(ms: number): string {
  const dt = new Date(ms);
  const dd = String(dt.getDate()).padStart(2, '0');
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const yyyy = dt.getFullYear();
  const hh = String(dt.getHours()).padStart(2, '0');
  const min = String(dt.getMinutes()).padStart(2, '0');
  return `${dd}/${mm}/${yyyy} ${hh}:${min}`;
}

export function formatHoursDecimalId(minutes: number): string {
  const hours = minutes / 60;
  if (!Number.isFinite(hours) || hours <= 0) return '0.0 jam';
  if (hours < 10) return `${hours.toFixed(1)} jam`;
  return `${hours.toFixed(1)} jam`;
}

export function resolveUnitPaWindow(
  selection: UnitPaPeriodSelection,
  nowMs: number = Date.now()
): {
  windowStartMs: number;
  windowEndMs: number;
  effectiveEndMs: number;
  periodMinutes: number;
  isOngoing: boolean;
  hasStarted: boolean;
  windowLabel: string;
  windowRangeText: string;
} {
  const opToday = getCurrentOperationalShiftDate();
  const baseDate = selection.shiftDate || opToday;

  let windowStartMs = 0;
  let windowEndMs = 0;
  let windowLabel = '';

  if (selection.preset === 'SHIFT_1') {
    const start = parseDateTimeToMs(baseDate, '06:00') ?? nowMs;
    const end = parseDateTimeToMs(baseDate, '18:00') ?? nowMs;
    windowStartMs = start;
    windowEndMs = end;
    windowLabel = `Shift 1 (06:00 – 18:00) · ${formatReadableDateId(baseDate)}`;
  } else if (selection.preset === 'SHIFT_2') {
    const nextDate = addDaysYYYYMMDD(baseDate, 1);
    const start = parseDateTimeToMs(baseDate, '18:00') ?? nowMs;
    const end = parseDateTimeToMs(nextDate, '06:00') ?? nowMs;
    windowStartMs = start;
    windowEndMs = end;
    windowLabel = `Shift 2 (18:00 – 06:00) · ${formatReadableDateId(baseDate)}`;
  } else if (selection.preset === 'TODAY_24H') {
    const nextDate = addDaysYYYYMMDD(baseDate, 1);
    const start = parseDateTimeToMs(baseDate, '06:00') ?? nowMs;
    const end = parseDateTimeToMs(nextDate, '06:00') ?? nowMs;
    windowStartMs = start;
    windowEndMs = end;
    windowLabel = `Harian 24 Jam (06:00 – 06:00) · ${formatReadableDateId(baseDate)}`;
  } else if (selection.preset === '7D') {
    const startDate = addDaysYYYYMMDD(opToday, -6);
    const endDate = addDaysYYYYMMDD(opToday, 1);
    windowStartMs = parseDateTimeToMs(startDate, '06:00') ?? nowMs;
    windowEndMs = parseDateTimeToMs(endDate, '06:00') ?? nowMs;
    windowLabel = `7 Hari Terakhir (${formatReadableDateId(startDate)} – ${formatReadableDateId(opToday)})`;
  } else if (selection.preset === 'THIS_MONTH') {
    const [yy, mm] = opToday.split('-').map(Number);
    const year = yy || new Date(nowMs).getFullYear();
    const month = mm || new Date(nowMs).getMonth() + 1;
    const monthStart = `${year}-${String(month).padStart(2, '0')}-01`;
    const nextMonthDt = new Date(year, month, 1);
    const nextMonthStart = `${nextMonthDt.getFullYear()}-${String(nextMonthDt.getMonth() + 1).padStart(2, '0')}-01`;
    windowStartMs = parseDateTimeToMs(monthStart, '06:00') ?? nowMs;
    windowEndMs = parseDateTimeToMs(nextMonthStart, '06:00') ?? nowMs;
    const monthLabel = new Date(year, month - 1, 1).toLocaleDateString('id-ID', {
      month: 'long',
      year: 'numeric',
    });
    windowLabel = `Bulan Ini (${monthLabel})`;
  } else {
    const rawStart = selection.customStartDate || opToday;
    const rawEnd = selection.customEndDate || rawStart;
    const [orderedStart, orderedEnd] =
      rawStart <= rawEnd ? [rawStart, rawEnd] : [rawEnd, rawStart];
    const endPlusOne = addDaysYYYYMMDD(orderedEnd, 1);
    windowStartMs = parseDateTimeToMs(orderedStart, '06:00') ?? nowMs;
    windowEndMs = parseDateTimeToMs(endPlusOne, '06:00') ?? nowMs;
    windowLabel = `Rentang Custom (${formatReadableDateId(orderedStart)} – ${formatReadableDateId(orderedEnd)})`;
  }

  const hasStarted = nowMs > windowStartMs;
  const isOngoing = hasStarted && nowMs < windowEndMs;
  const effectiveEndMs = hasStarted ? Math.min(nowMs, windowEndMs) : windowStartMs;
  const periodMinutes = hasStarted
    ? Math.max(1, Math.round((effectiveEndMs - windowStartMs) / 60000))
    : 0;

  const windowRangeText = `${formatDateTimeShortId(windowStartMs)} – ${formatDateTimeShortId(
    effectiveEndMs
  )}`;

  return {
    windowStartMs,
    windowEndMs,
    effectiveEndMs,
    periodMinutes,
    isOngoing,
    hasStarted,
    windowLabel,
    windowRangeText,
  };
}

function mergeIntervals(intervals: Array<[number, number]>): number {
  if (intervals.length === 0) return 0;
  const sorted = [...intervals].sort((a, b) => a[0] - b[0]);
  let totalMs = 0;
  let curStart = sorted[0][0];
  let curEnd = sorted[0][1];

  for (let i = 1; i < sorted.length; i += 1) {
    const [s, e] = sorted[i];
    if (s <= curEnd) {
      if (e > curEnd) curEnd = e;
    } else {
      totalMs += curEnd - curStart;
      curStart = s;
      curEnd = e;
    }
  }
  totalMs += curEnd - curStart;
  return Math.max(0, Math.round(totalMs / 60000));
}

export function computeUnitPaReport(params: {
  masterUnits: FleetUnit[];
  bdRecords: BreakdownRecord[];
  rfuHistory: RfuHistoryRecord[];
  selection: UnitPaPeriodSelection;
  targetPaPct: number;
  nowMs?: number;
}): UnitPaReport {
  const {
    masterUnits,
    bdRecords,
    rfuHistory,
    selection,
    targetPaPct,
    nowMs = Date.now(),
  } = params;

  const win = resolveUnitPaWindow(selection, nowMs);

  const activeByCode = new Map<string, BreakdownRecord>();
  for (const rec of bdRecords) {
    activeByCode.set(rec.unitCode.trim().toUpperCase(), rec);
  }

  // Raw events mapped by normalized unitCode
  interface RawSliceBuild {
    slice: UnitPaEventSlice;
  }

  const slicesByUnit = new Map<string, RawSliceBuild[]>();

  const pushOverlapEvent = (ev: {
    id: string;
    source: 'ACTIVE_BD' | 'RFU_HISTORY';
    isActiveBd: boolean;
    unitCode: string;
    fleetGroup: FleetGroup;
    status: BdStatus;
    tanggalBd: string;
    jamBd: string;
    tanggalRfu: string | null;
    jamRfu: string | null;
    startMs: number | null;
    endMs: number | null;
    waitingPartMinutes: number;
    lokasi: string;
    keterangan: string;
    komponen: string;
    picMekanik: string;
  }) => {
    if (!win.hasStarted || ev.startMs === null || ev.endMs === null) return;
    if (ev.endMs <= ev.startMs) return;
    const overlapStartMs = Math.max(ev.startMs, win.windowStartMs);
    const overlapEndMs = Math.min(ev.endMs, win.effectiveEndMs);
    if (overlapEndMs <= overlapStartMs) return;

    const overlapMinutes = Math.max(1, Math.round((overlapEndMs - overlapStartMs) / 60000));
    const totalEventMinutes = Math.max(1, Math.round((ev.endMs - ev.startMs) / 60000));
    const effectiveWaitMinutes =
      ev.waitingPartMinutes > 0
        ? ev.waitingPartMinutes
        : ev.status === 'B1'
        ? totalEventMinutes
        : 0;
    const proportionalWait =
      effectiveWaitMinutes > 0
        ? Math.min(
            overlapMinutes,
            Math.round((effectiveWaitMinutes * overlapMinutes) / totalEventMinutes)
          )
        : 0;

    const code = ev.unitCode.trim().toUpperCase();
    const list = slicesByUnit.get(code) ?? [];
    list.push({
      slice: {
        id: ev.id,
        source: ev.source,
        isActiveBd: ev.isActiveBd,
        unitCode: code,
        fleetGroup: ev.fleetGroup,
        status: ev.status,
        tanggalBd: ev.tanggalBd,
        jamBd: ev.jamBd,
        tanggalRfu: ev.tanggalRfu,
        jamRfu: ev.jamRfu,
        overlapStartMs,
        overlapEndMs,
        overlapMinutes,
        waitingPartMinutesInSlice: proportionalWait,
        lokasi: ev.lokasi,
        keterangan: ev.keterangan,
        komponen: ev.komponen,
        picMekanik: ev.picMekanik,
      },
    });
    slicesByUnit.set(code, list);
  };

  for (const rec of bdRecords) {
    const startMs = parseDateTimeToMs(rec.tanggalBd, rec.jamBd);
    const waitAcc =
      typeof rec.waitingPartAccumulatedMinutes === 'number' &&
      Number.isFinite(rec.waitingPartAccumulatedMinutes)
        ? Math.max(0, rec.waitingPartAccumulatedMinutes)
        : 0;
    const startedIso = (rec.waitingPartStartedAt ?? '').trim();
    let activeWait = 0;
    if (startedIso) {
      const sMs = Date.parse(startedIso);
      if (Number.isFinite(sMs) && nowMs > sMs) {
        activeWait = Math.floor((nowMs - sMs) / 60000);
      }
    }
    pushOverlapEvent({
      id: `active:${rec.id}`,
      source: 'ACTIVE_BD',
      isActiveBd: true,
      unitCode: rec.unitCode,
      fleetGroup: rec.fleetGroup,
      status: rec.status,
      tanggalBd: rec.tanggalBd,
      jamBd: rec.jamBd,
      tanggalRfu: null,
      jamRfu: null,
      startMs,
      endMs: nowMs,
      waitingPartMinutes: waitAcc + activeWait,
      lokasi: rec.lokasi ?? '',
      keterangan: rec.keterangan ?? '',
      komponen: rec.komponen ?? '',
      picMekanik: rec.picMekanik ?? '',
    });
  }

  for (const hist of rfuHistory) {
    const startMs = parseDateTimeToMs(hist.tanggalBd, hist.jamBd);
    const endMs = parseDateTimeToMs(hist.tanggalRfu, hist.jamRfu);
    const waitMins =
      typeof hist.waitingPartMinutes === 'number' && Number.isFinite(hist.waitingPartMinutes)
        ? Math.max(0, hist.waitingPartMinutes)
        : 0;
    pushOverlapEvent({
      id: `rfu:${hist.id}`,
      source: 'RFU_HISTORY',
      isActiveBd: false,
      unitCode: hist.unitCode,
      fleetGroup: hist.fleetGroup,
      status: hist.lastStatus,
      tanggalBd: hist.tanggalBd,
      jamBd: hist.jamBd,
      tanggalRfu: hist.tanggalRfu,
      jamRfu: hist.jamRfu,
      startMs,
      endMs,
      waitingPartMinutes: waitMins,
      lokasi: hist.lokasi ?? '',
      keterangan: hist.keterangan ?? '',
      komponen: hist.komponen ?? '',
      picMekanik: hist.picMekanik ?? '',
    });
  }

  // Status distribution accumulators
  const statusAggMap = new Map<
    BdStatus,
    {
      eventCount: number;
      totalMinutes: number;
      byUnit: Map<string, { fleetGroup: FleetGroup; minutes: number; eventCount: number }>;
    }
  >();

  for (const meta of BD_STATUS_CATALOG) {
    statusAggMap.set(meta.code, {
      eventCount: 0,
      totalMinutes: 0,
      byUnit: new Map(),
    });
  }

  const labelByStatus = new Map<BdStatus, string>(
    BD_STATUS_CATALOG.map((m) => [m.code, m.label])
  );

  const sortedMaster = [...masterUnits].sort((a, b) => a.orderIndex - b.orderIndex);
  const rows: UnitPaRow[] = [];

  for (const unit of sortedMaster) {
    const code = unit.code.trim().toUpperCase();
    const activeBd = activeByCode.get(code) ?? null;
    const rawSlices = slicesByUnit.get(code) ?? [];
    const events = rawSlices
      .map((x) => x.slice)
      .sort((a, b) => b.overlapStartMs - a.overlapStartMs);

    const intervals: Array<[number, number]> = events.map((ev) => [
      ev.overlapStartMs,
      ev.overlapEndMs,
    ]);
    const rawMergedBdMinutes = mergeIntervals(intervals);
    const bdMinutes = win.periodMinutes > 0 ? Math.min(win.periodMinutes, rawMergedBdMinutes) : 0;
    const readyMinutes = Math.max(0, win.periodMinutes - bdMinutes);
    const paPct =
      win.periodMinutes > 0 ? (readyMinutes / win.periodMinutes) * 100 : 100;

    const unitStatusMap = new Map<BdStatus, { minutes: number; events: number }>();
    let unitWaitMinutes = 0;
    let totalSliceSumMinutes = 0;

    for (const ev of events) {
      totalSliceSumMinutes += ev.overlapMinutes;
      unitWaitMinutes += ev.waitingPartMinutesInSlice;

      const prevUnitSlice = unitStatusMap.get(ev.status) ?? { minutes: 0, events: 0 };
      prevUnitSlice.minutes += ev.overlapMinutes;
      prevUnitSlice.events += 1;
      unitStatusMap.set(ev.status, prevUnitSlice);

      const globalAgg = statusAggMap.get(ev.status);
      if (globalAgg) {
        globalAgg.eventCount += 1;
        globalAgg.totalMinutes += ev.overlapMinutes;
        const unitEntry = globalAgg.byUnit.get(code) ?? {
          fleetGroup: unit.fleetGroup,
          minutes: 0,
          eventCount: 0,
        };
        unitEntry.minutes += ev.overlapMinutes;
        unitEntry.eventCount += 1;
        globalAgg.byUnit.set(code, unitEntry);
      }
    }

    const statusSlices: UnitPaStatusSlice[] = Array.from(unitStatusMap.entries())
      .map(([status, agg]) => ({
        status,
        label: labelByStatus.get(status) ?? status,
        minutes: agg.minutes,
        events: agg.events,
      }))
      .sort((a, b) => b.minutes - a.minutes);

    const mttrMinutes =
      events.length > 0 ? Math.round(totalSliceSumMinutes / events.length) : null;
    const mtbfMinutes =
      events.length > 0 ? Math.round(readyMinutes / events.length) : null;

    rows.push({
      unitCode: unit.code,
      fleetGroup: unit.fleetGroup,
      orderIndex: unit.orderIndex,
      currentState: activeBd ? 'BD' : 'RUNNING',
      activeBdStatus: activeBd ? activeBd.status : null,
      periodMinutes: win.periodMinutes,
      readyMinutes,
      bdMinutes,
      paPct,
      bdEventCount: events.length,
      mttrMinutes,
      mtbfMinutes,
      waitingPartMinutes: Math.min(bdMinutes, unitWaitMinutes),
      statusSlices,
      events,
    });
  }

  let totalPeriodUnitMinutes = 0;
  let totalReadyUnitMinutes = 0;
  let totalBdUnitMinutes = 0;
  let totalWaitingPartMinutes = 0;
  let totalBdEventCount = 0;
  let unitsMeetingTargetCount = 0;
  let unitsBelowTargetCount = 0;
  let unitsWithBdCount = 0;
  let unitsPerfectCount = 0;

  for (const row of rows) {
    totalPeriodUnitMinutes += row.periodMinutes;
    totalReadyUnitMinutes += row.readyMinutes;
    totalBdUnitMinutes += row.bdMinutes;
    totalWaitingPartMinutes += row.waitingPartMinutes;
    totalBdEventCount += row.bdEventCount;
    if (row.paPct >= targetPaPct) {
      unitsMeetingTargetCount += 1;
    } else {
      unitsBelowTargetCount += 1;
    }
    if (row.bdMinutes > 0) {
      unitsWithBdCount += 1;
    } else {
      unitsPerfectCount += 1;
    }
  }

  const avgPaPct =
    totalPeriodUnitMinutes > 0
      ? (totalReadyUnitMinutes / totalPeriodUnitMinutes) * 100
      : 100;

  const avgMttrMinutes =
    totalBdEventCount > 0 ? Math.round(totalBdUnitMinutes / totalBdEventCount) : null;
  const avgMtbfMinutes =
    totalBdEventCount > 0 ? Math.round(totalReadyUnitMinutes / totalBdEventCount) : null;

  const worstUnits = [...rows]
    .filter((r) => r.bdMinutes > 0)
    .sort((a, b) => {
      if (a.paPct !== b.paPct) return a.paPct - b.paPct;
      return b.bdMinutes - a.bdMinutes;
    })
    .slice(0, 8);

  const totalStatusBdMinutes = Array.from(statusAggMap.values()).reduce(
    (sum, item) => sum + item.totalMinutes,
    0
  );

  const statusDistribution: StatusDistributionRow[] = BD_STATUS_CATALOG.map((meta) => {
    const agg = statusAggMap.get(meta.code)!;
    const unitBreakdowns: StatusDistributionUnitItem[] = Array.from(agg.byUnit.entries())
      .map(([unitCode, val]) => ({
        unitCode,
        fleetGroup: val.fleetGroup,
        minutes: val.minutes,
        eventCount: val.eventCount,
      }))
      .sort((a, b) => b.minutes - a.minutes);

    return {
      no: meta.no,
      code: meta.code,
      label: meta.label,
      eventCount: agg.eventCount,
      unitCount: unitBreakdowns.length,
      totalMinutes: agg.totalMinutes,
      shareOfBdPct:
        totalStatusBdMinutes > 0 ? (agg.totalMinutes / totalStatusBdMinutes) * 100 : 0,
      unitBreakdowns,
    };
  });

  return {
    preset: selection.preset,
    windowLabel: win.windowLabel,
    windowRangeText: win.windowRangeText,
    windowStartMs: win.windowStartMs,
    windowEndMs: win.windowEndMs,
    effectiveEndMs: win.effectiveEndMs,
    periodMinutes: win.periodMinutes,
    isOngoing: win.isOngoing,
    hasStarted: win.hasStarted,
    targetPaPct,
    totalFleetCount: rows.length,
    avgPaPct,
    totalPeriodUnitMinutes,
    totalReadyUnitMinutes,
    totalBdUnitMinutes,
    totalWaitingPartMinutes,
    totalBdEventCount,
    avgMttrMinutes,
    avgMtbfMinutes,
    unitsMeetingTargetCount,
    unitsBelowTargetCount,
    unitsWithBdCount,
    unitsPerfectCount,
    rows,
    worstUnits,
    statusDistribution,
  };
}

function escapeCsvCell(value: string): string {
  const safe = value.replace(/\r?\n/g, ' ').trim();
  if (safe.includes(',') || safe.includes('"') || safe.includes(';')) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function exportUnitPaCsv(report: UnitPaReport, rows: UnitPaRow[]): void {
  const header = [
    'No',
    'Kode Unit',
    'Grup Fleet',
    'Status Saat Ini',
    'Periode',
    'Jam Periode (Jam)',
    'Jam Ready (Jam)',
    'Jam BD (Jam)',
    'Durasi BD (Format)',
    'PA (%)',
    'Jumlah Kejadian BD',
    'MTTR Rata-rata',
    'MTBF Rata-rata',
    'Rincian Status BD & Jam',
  ];

  const lines: string[] = [header.join(',')];

  rows.forEach((row, idx) => {
    const statusText =
      row.statusSlices.length > 0
        ? row.statusSlices
            .map(
              (s) =>
                `${formatBdStatus(s.status)}: ${formatDurationId(s.minutes)} (${(
                  s.minutes / 60
                ).toFixed(1)} jam)`
            )
            .join(' | ')
        : 'Tidak Ada BD';

    const line = [
      String(idx + 1),
      row.unitCode,
      row.fleetGroup,
      row.currentState === 'BD' && row.activeBdStatus
        ? `BD (${row.activeBdStatus})`
        : 'Running',
      report.windowLabel,
      (row.periodMinutes / 60).toFixed(2),
      (row.readyMinutes / 60).toFixed(2),
      (row.bdMinutes / 60).toFixed(2),
      row.bdMinutes > 0 ? formatDurationId(row.bdMinutes) : '0m',
      row.paPct.toFixed(1),
      String(row.bdEventCount),
      row.mttrMinutes !== null ? formatDurationId(row.mttrMinutes) : '-',
      row.mtbfMinutes !== null ? formatDurationId(row.mtbfMinutes) : '-',
      statusText,
    ]
      .map(escapeCsvCell)
      .join(',');

    lines.push(line);
  });

  const csvContent = '\uFEFF' + lines.join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const stamp = new Date().toISOString().slice(0, 10);
  a.href = url;
  a.download = `PA_Per_Unit_${report.preset}_${stamp}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

// ============================================================================
// DAILY PA MATRIX (Rows: Units descending, Columns: Dates left-to-right)
// ============================================================================

export interface DailyPaMatrixDayColumn {
  dateStr: string; // YYYY-MM-DD (operational date: 06:00 D to 06:00 D+1)
  dayNumberLabel: string; // e.g. "01"
  shortDateLabel: string; // e.g. "01/12"
  weekdayShort: string; // e.g. "Sen"
  readableDate: string;
  dayStartMs: number;
  dayEndMs: number;
  effectiveEndMs: number;
  periodMinutes: number;
  hasStarted: boolean;
  isOngoing: boolean;
  isFuture: boolean;
  fleetAvgPaPct: number | null;
  fleetReadyMinutes: number;
  fleetPeriodMinutes: number;
  fleetBdMinutes: number;
  fleetBdUnitCount: number;
}

export interface DailyPaMatrixCell {
  dateStr: string;
  hasStarted: boolean;
  isOngoing: boolean;
  periodMinutes: number;
  readyMinutes: number;
  bdMinutes: number;
  paPct: number | null; // null if future day
  bdEventCount: number;
  events: UnitPaEventSlice[];
}

export type PaBracketKey =
  | 'ALL'
  | '90_100'
  | '80_90'
  | '70_80'
  | '60_70'
  | '50_60'
  | '40_50'
  | '30_40'
  | '20_30'
  | '10_20'
  | '0_10';

export interface PaBracketDefinition {
  key: Exclude<PaBracketKey, 'ALL'>;
  label: string;
  shortLabel: string;
  rangeNote: string;
  minInclusive: number;
  maxExclusive: number | null;
  tone: 'emerald' | 'amber' | 'orange' | 'red';
}

export interface PaBracketBucketSummary extends PaBracketDefinition {
  unitCount: number;
  sharePct: number;
  totalBdMinutes: number;
  totalBdEvents: number;
  unitCodes: string[];
}

export const PA_BRACKET_DEFINITIONS: readonly PaBracketDefinition[] = [
  {
    key: '90_100',
    label: '100% – 90%',
    shortLabel: '100–90%',
    rangeNote: '90.0% – 100.0%',
    minInclusive: 90,
    maxExclusive: null,
    tone: 'emerald',
  },
  {
    key: '80_90',
    label: '90% – 80%',
    shortLabel: '90–80%',
    rangeNote: '80.0% – <90.0%',
    minInclusive: 80,
    maxExclusive: 90,
    tone: 'amber',
  },
  {
    key: '70_80',
    label: '80% – 70%',
    shortLabel: '80–70%',
    rangeNote: '70.0% – <80.0%',
    minInclusive: 70,
    maxExclusive: 80,
    tone: 'orange',
  },
  {
    key: '60_70',
    label: '70% – 60%',
    shortLabel: '70–60%',
    rangeNote: '60.0% – <70.0%',
    minInclusive: 60,
    maxExclusive: 70,
    tone: 'red',
  },
  {
    key: '50_60',
    label: '60% – 50%',
    shortLabel: '60–50%',
    rangeNote: '50.0% – <60.0%',
    minInclusive: 50,
    maxExclusive: 60,
    tone: 'red',
  },
  {
    key: '40_50',
    label: '50% – 40%',
    shortLabel: '50–40%',
    rangeNote: '40.0% – <50.0%',
    minInclusive: 40,
    maxExclusive: 50,
    tone: 'red',
  },
  {
    key: '30_40',
    label: '40% – 30%',
    shortLabel: '40–30%',
    rangeNote: '30.0% – <40.0%',
    minInclusive: 30,
    maxExclusive: 40,
    tone: 'red',
  },
  {
    key: '20_30',
    label: '30% – 20%',
    shortLabel: '30–20%',
    rangeNote: '20.0% – <30.0%',
    minInclusive: 20,
    maxExclusive: 30,
    tone: 'red',
  },
  {
    key: '10_20',
    label: '20% – 10%',
    shortLabel: '20–10%',
    rangeNote: '10.0% – <20.0%',
    minInclusive: 10,
    maxExclusive: 20,
    tone: 'red',
  },
  {
    key: '0_10',
    label: '10% – 0%',
    shortLabel: '10–0%',
    rangeNote: '0.0% – <10.0%',
    minInclusive: 0,
    maxExclusive: 10,
    tone: 'red',
  },
] as const;

export function getPaBracketKeyForPct(
  paPct: number | null
): Exclude<PaBracketKey, 'ALL'> | null {
  if (paPct === null || !Number.isFinite(paPct)) return null;
  for (const def of PA_BRACKET_DEFINITIONS) {
    if (def.maxExclusive === null) {
      if (paPct >= def.minInclusive) return def.key;
    } else if (def.minInclusive === 0) {
      if (paPct < def.maxExclusive) return def.key;
    } else if (paPct >= def.minInclusive && paPct < def.maxExclusive) {
      return def.key;
    }
  }
  return '0_10';
}

export function getPaBracketLabel(key: PaBracketKey): string {
  if (key === 'ALL') return 'Semua Rentang PA';
  return PA_BRACKET_DEFINITIONS.find((d) => d.key === key)?.label ?? key;
}

export function matchesPaBracket(
  paPct: number | null,
  bracket: PaBracketKey
): boolean {
  if (bracket === 'ALL') return true;
  const resolved = getPaBracketKeyForPct(paPct);
  return resolved === bracket;
}

export function computePaBracketDistribution(
  rows: DailyPaMatrixRow[]
): PaBracketBucketSummary[] {
  const buckets = new Map<
    Exclude<PaBracketKey, 'ALL'>,
    {
      unitCount: number;
      totalBdMinutes: number;
      totalBdEvents: number;
      unitCodes: string[];
    }
  >();

  for (const def of PA_BRACKET_DEFINITIONS) {
    buckets.set(def.key, {
      unitCount: 0,
      totalBdMinutes: 0,
      totalBdEvents: 0,
      unitCodes: [],
    });
  }

  let evaluatedCount = 0;
  for (const row of rows) {
    const key = getPaBracketKeyForPct(row.avgPaPct);
    if (!key) continue;
    evaluatedCount += 1;
    const entry = buckets.get(key)!;
    entry.unitCount += 1;
    entry.totalBdMinutes += row.totalBdMinutes;
    entry.totalBdEvents += row.totalBdEvents;
    entry.unitCodes.push(row.unitCode);
  }

  return PA_BRACKET_DEFINITIONS.map((def) => {
    const agg = buckets.get(def.key)!;
    return {
      ...def,
      unitCount: agg.unitCount,
      sharePct: evaluatedCount > 0 ? (agg.unitCount / evaluatedCount) * 100 : 0,
      totalBdMinutes: agg.totalBdMinutes,
      totalBdEvents: agg.totalBdEvents,
      unitCodes: agg.unitCodes,
    };
  });
}

export interface DailyPaUnitEventSummary {
  id: string;
  source: 'ACTIVE_BD' | 'RFU_HISTORY';
  isActiveBd: boolean;
  status: BdStatus;
  tanggalBd: string;
  jamBd: string;
  tanggalRfu: string | null;
  jamRfu: string | null;
  lokasi: string;
  komponen: string;
  subKomponen: string;
  keterangan: string;
  activityPerbaikan: string;
  picMekanik: string;
  minutesInMatrixWindow: number;
  firstOverlapMs: number;
  lastOverlapMs: number;
}

export interface DailyPaMatrixRow {
  unitCode: string;
  fleetGroup: FleetGroup;
  orderIndex: number;
  currentState: 'RUNNING' | 'BD';
  activeBdStatus: BdStatus | null;
  avgPaPct: number | null;
  paBracketKey: Exclude<PaBracketKey, 'ALL'> | null;
  totalPeriodMinutes: number;
  totalReadyMinutes: number;
  totalBdMinutes: number;
  totalBdEvents: number;
  daysWithBdCount: number;
  periodEvents: DailyPaUnitEventSummary[];
  justificationSummary: string;
  cells: DailyPaMatrixCell[];
}

export interface DailyPaMatrixReport {
  rangeLabel: string;
  targetPaPct: number;
  days: DailyPaMatrixDayColumn[];
  rows: DailyPaMatrixRow[];
  overallFleetPaPct: number | null;
  totalFleetReadyMinutes: number;
  totalFleetPeriodMinutes: number;
  totalFleetBdMinutes: number;
  wasTruncated: boolean;
}

const WEEKDAY_ID_SHORT = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];

function listDatesInclusive(startDate: string, endDate: string, maxDays = 62): {
  dates: string[];
  wasTruncated: boolean;
} {
  const [orderedStart, orderedEnd] =
    startDate <= endDate ? [startDate, endDate] : [endDate, startDate];
  const dates: string[] = [];
  let cur = orderedStart;
  let wasTruncated = false;

  for (let i = 0; i < 400; i += 1) {
    if (cur > orderedEnd) break;
    if (dates.length >= maxDays) {
      wasTruncated = true;
      break;
    }
    dates.push(cur);
    const next = addDaysYYYYMMDD(cur, 1);
    if (next === cur) break;
    cur = next;
  }

  return { dates, wasTruncated };
}

function resolveDailyMatrixDateRange(
  selection: UnitPaPeriodSelection,
  nowMs: number
): {
  dates: string[];
  rangeLabel: string;
  wasTruncated: boolean;
} {
  const opToday = getCurrentOperationalShiftDate();

  if (selection.preset === '7D') {
    const startDate = addDaysYYYYMMDD(opToday, -6);
    const { dates, wasTruncated } = listDatesInclusive(startDate, opToday);
    return {
      dates,
      rangeLabel: `7 Hari Terakhir (${formatReadableDateId(startDate)} – ${formatReadableDateId(opToday)})`,
      wasTruncated,
    };
  }

  if (selection.preset === 'THIS_MONTH') {
    const [yy, mm] = opToday.split('-').map(Number);
    const year = yy || new Date(nowMs).getFullYear();
    const month = mm || new Date(nowMs).getMonth() + 1;
    const monthStart = `${year}-${String(month).padStart(2, '0')}-01`;
    const lastDayNum = new Date(year, month, 0).getDate();
    const monthEnd = `${year}-${String(month).padStart(2, '0')}-${String(lastDayNum).padStart(2, '0')}`;
    const { dates, wasTruncated } = listDatesInclusive(monthStart, monthEnd);
    const monthLabel = new Date(year, month - 1, 1).toLocaleDateString('id-ID', {
      month: 'long',
      year: 'numeric',
    });
    return {
      dates,
      rangeLabel: `Bulan Ini (${monthLabel})`,
      wasTruncated,
    };
  }

  if (selection.preset === 'CUSTOM') {
    const rawStart = selection.customStartDate || opToday;
    const rawEnd = selection.customEndDate || rawStart;
    const [orderedStart, orderedEnd] =
      rawStart <= rawEnd ? [rawStart, rawEnd] : [rawEnd, rawStart];
    const { dates, wasTruncated } = listDatesInclusive(orderedStart, orderedEnd, 62);
    return {
      dates,
      rangeLabel: `Rentang Custom (${formatReadableDateId(orderedStart)} – ${formatReadableDateId(
        dates[dates.length - 1] ?? orderedEnd
      )})`,
      wasTruncated,
    };
  }

  // Single-day presets (SHIFT_1, SHIFT_2, TODAY_24H): show selected operational date
  const baseDate = selection.shiftDate || opToday;
  return {
    dates: [baseDate],
    rangeLabel: `Harian (${formatReadableDateId(baseDate)})`,
    wasTruncated: false,
  };
}

export function computeDailyPaMatrix(params: {
  masterUnits: FleetUnit[];
  bdRecords: BreakdownRecord[];
  rfuHistory: RfuHistoryRecord[];
  selection: UnitPaPeriodSelection;
  targetPaPct: number;
  nowMs?: number;
}): DailyPaMatrixReport {
  const {
    masterUnits,
    bdRecords,
    rfuHistory,
    selection,
    targetPaPct,
    nowMs = Date.now(),
  } = params;

  const { dates, rangeLabel, wasTruncated } = resolveDailyMatrixDateRange(selection, nowMs);

  const activeByCode = new Map<string, BreakdownRecord>();
  for (const rec of bdRecords) {
    activeByCode.set(rec.unitCode.trim().toUpperCase(), rec);
  }

  interface RawEventInput {
    id: string;
    source: 'ACTIVE_BD' | 'RFU_HISTORY';
    isActiveBd: boolean;
    unitCode: string;
    fleetGroup: FleetGroup;
    status: BdStatus;
    tanggalBd: string;
    jamBd: string;
    tanggalRfu: string | null;
    jamRfu: string | null;
    startMs: number;
    endMs: number;
    waitingPartMinutes: number;
    lokasi: string;
    keterangan: string;
    komponen: string;
    subKomponen: string;
    activityPerbaikan: string;
    picMekanik: string;
  }

  const eventsByUnit = new Map<string, RawEventInput[]>();

  for (const rec of bdRecords) {
    const startMs = parseDateTimeToMs(rec.tanggalBd, rec.jamBd);
    if (startMs === null || nowMs <= startMs) continue;
    const waitAcc =
      typeof rec.waitingPartAccumulatedMinutes === 'number' &&
      Number.isFinite(rec.waitingPartAccumulatedMinutes)
        ? Math.max(0, rec.waitingPartAccumulatedMinutes)
        : 0;
    const startedIso = (rec.waitingPartStartedAt ?? '').trim();
    let activeWait = 0;
    if (startedIso) {
      const sMs = Date.parse(startedIso);
      if (Number.isFinite(sMs) && nowMs > sMs) {
        activeWait = Math.floor((nowMs - sMs) / 60000);
      }
    }
    const code = rec.unitCode.trim().toUpperCase();
    const list = eventsByUnit.get(code) ?? [];
    list.push({
      id: `active:${rec.id}`,
      source: 'ACTIVE_BD',
      isActiveBd: true,
      unitCode: code,
      fleetGroup: rec.fleetGroup,
      status: rec.status,
      tanggalBd: rec.tanggalBd,
      jamBd: rec.jamBd,
      tanggalRfu: null,
      jamRfu: null,
      startMs,
      endMs: nowMs,
      waitingPartMinutes: waitAcc + activeWait,
      lokasi: rec.lokasi ?? '',
      keterangan: rec.keterangan ?? '',
      komponen: rec.komponen ?? '',
      subKomponen: rec.subKomponen ?? '',
      activityPerbaikan: rec.activityPerbaikan ?? '',
      picMekanik: rec.picMekanik ?? '',
    });
    eventsByUnit.set(code, list);
  }

  for (const hist of rfuHistory) {
    const startMs = parseDateTimeToMs(hist.tanggalBd, hist.jamBd);
    const endMs = parseDateTimeToMs(hist.tanggalRfu, hist.jamRfu);
    if (startMs === null || endMs === null || endMs <= startMs) continue;
    const waitMins =
      typeof hist.waitingPartMinutes === 'number' && Number.isFinite(hist.waitingPartMinutes)
        ? Math.max(0, hist.waitingPartMinutes)
        : 0;
    const code = hist.unitCode.trim().toUpperCase();
    const list = eventsByUnit.get(code) ?? [];
    list.push({
      id: `rfu:${hist.id}`,
      source: 'RFU_HISTORY',
      isActiveBd: false,
      unitCode: code,
      fleetGroup: hist.fleetGroup,
      status: hist.lastStatus,
      tanggalBd: hist.tanggalBd,
      jamBd: hist.jamBd,
      tanggalRfu: hist.tanggalRfu,
      jamRfu: hist.jamRfu,
      startMs,
      endMs,
      waitingPartMinutes: waitMins,
      lokasi: hist.lokasi ?? '',
      keterangan: hist.keterangan ?? '',
      komponen: hist.komponen ?? '',
      subKomponen: hist.subKomponen ?? '',
      activityPerbaikan: hist.activityPerbaikan ?? '',
      picMekanik: hist.picMekanik ?? '',
    });
    eventsByUnit.set(code, list);
  }

  // Build day windows (06:00 D to 06:00 D+1)
  const dayMetaList = dates.map((dateStr) => {
    const nextDate = addDaysYYYYMMDD(dateStr, 1);
    const dayStartMs = parseDateTimeToMs(dateStr, '06:00') ?? nowMs;
    const dayEndMs = parseDateTimeToMs(nextDate, '06:00') ?? nowMs;
    const hasStarted = nowMs > dayStartMs;
    const isOngoing = hasStarted && nowMs < dayEndMs;
    const effectiveEndMs = hasStarted ? Math.min(nowMs, dayEndMs) : dayStartMs;
    const periodMinutes = hasStarted
      ? Math.max(1, Math.round((effectiveEndMs - dayStartMs) / 60000))
      : 0;

    const parts = dateStr.split('-').map(Number);
    const dt =
      parts.length === 3 && parts[0] && parts[1] && parts[2]
        ? new Date(parts[0], parts[1] - 1, parts[2])
        : new Date(dayStartMs);
    const dd = String(dt.getDate()).padStart(2, '0');
    const mm = String(dt.getMonth() + 1).padStart(2, '0');
    const weekdayShort = WEEKDAY_ID_SHORT[dt.getDay()] ?? '';

    return {
      dateStr,
      dayNumberLabel: dd,
      shortDateLabel: `${dd}/${mm}`,
      weekdayShort,
      readableDate: formatReadableDateId(dateStr),
      dayStartMs,
      dayEndMs,
      effectiveEndMs,
      periodMinutes,
      hasStarted,
      isOngoing,
      isFuture: !hasStarted,
    };
  });

  const sortedMaster = [...masterUnits].sort((a, b) => a.orderIndex - b.orderIndex);

  const dayFleetAgg = dayMetaList.map(() => ({
    readyMinutes: 0,
    periodMinutes: 0,
    bdMinutes: 0,
    bdUnitCount: 0,
  }));

  const rows: DailyPaMatrixRow[] = [];

  for (const unit of sortedMaster) {
    const code = unit.code.trim().toUpperCase();
    const activeBd = activeByCode.get(code) ?? null;
    const unitEvents = eventsByUnit.get(code) ?? [];

    let unitPeriodTotal = 0;
    let unitReadyTotal = 0;
    let unitBdTotal = 0;
    let daysWithBdCount = 0;
    const uniqueEventIds = new Set<string>();
    const unitEventAggMap = new Map<string, DailyPaUnitEventSummary>();

    const cells: DailyPaMatrixCell[] = dayMetaList.map((day, dayIdx) => {
      if (!day.hasStarted || day.periodMinutes <= 0) {
        return {
          dateStr: day.dateStr,
          hasStarted: false,
          isOngoing: false,
          periodMinutes: 0,
          readyMinutes: 0,
          bdMinutes: 0,
          paPct: null,
          bdEventCount: 0,
          events: [],
        };
      }

      const daySlices: UnitPaEventSlice[] = [];
      for (const ev of unitEvents) {
        const overlapStartMs = Math.max(ev.startMs, day.dayStartMs);
        const overlapEndMs = Math.min(ev.endMs, day.effectiveEndMs);
        if (overlapEndMs <= overlapStartMs) continue;

        const overlapMinutes = Math.max(1, Math.round((overlapEndMs - overlapStartMs) / 60000));
        const totalEventMinutes = Math.max(1, Math.round((ev.endMs - ev.startMs) / 60000));
        const effectiveWaitMinutes =
          ev.waitingPartMinutes > 0
            ? ev.waitingPartMinutes
            : ev.status === 'B1'
            ? totalEventMinutes
            : 0;
        const proportionalWait =
          effectiveWaitMinutes > 0
            ? Math.min(
                overlapMinutes,
                Math.round((effectiveWaitMinutes * overlapMinutes) / totalEventMinutes)
              )
            : 0;

        uniqueEventIds.add(ev.id);

        const prevAgg = unitEventAggMap.get(ev.id);
        if (prevAgg) {
          prevAgg.minutesInMatrixWindow += overlapMinutes;
          prevAgg.firstOverlapMs = Math.min(prevAgg.firstOverlapMs, overlapStartMs);
          prevAgg.lastOverlapMs = Math.max(prevAgg.lastOverlapMs, overlapEndMs);
        } else {
          unitEventAggMap.set(ev.id, {
            id: ev.id,
            source: ev.source,
            isActiveBd: ev.isActiveBd,
            status: ev.status,
            tanggalBd: ev.tanggalBd,
            jamBd: ev.jamBd,
            tanggalRfu: ev.tanggalRfu,
            jamRfu: ev.jamRfu,
            lokasi: ev.lokasi,
            komponen: ev.komponen,
            subKomponen: ev.subKomponen,
            keterangan: ev.keterangan,
            activityPerbaikan: ev.activityPerbaikan,
            picMekanik: ev.picMekanik,
            minutesInMatrixWindow: overlapMinutes,
            firstOverlapMs: overlapStartMs,
            lastOverlapMs: overlapEndMs,
          });
        }

        daySlices.push({
          id: ev.id,
          source: ev.source,
          isActiveBd: ev.isActiveBd,
          unitCode: code,
          fleetGroup: ev.fleetGroup,
          status: ev.status,
          tanggalBd: ev.tanggalBd,
          jamBd: ev.jamBd,
          tanggalRfu: ev.tanggalRfu,
          jamRfu: ev.jamRfu,
          overlapStartMs,
          overlapEndMs,
          overlapMinutes,
          waitingPartMinutesInSlice: proportionalWait,
          lokasi: ev.lokasi,
          keterangan: ev.keterangan,
          komponen: ev.komponen,
          subKomponen: ev.subKomponen,
          activityPerbaikan: ev.activityPerbaikan,
          picMekanik: ev.picMekanik,
        });
      }

      daySlices.sort((a, b) => b.overlapStartMs - a.overlapStartMs);

      const rawMergedBdMinutes = mergeIntervals(
        daySlices.map((s) => [s.overlapStartMs, s.overlapEndMs])
      );
      const bdMinutes = Math.min(day.periodMinutes, rawMergedBdMinutes);
      const readyMinutes = Math.max(0, day.periodMinutes - bdMinutes);
      const paPct = (readyMinutes / day.periodMinutes) * 100;

      unitPeriodTotal += day.periodMinutes;
      unitReadyTotal += readyMinutes;
      unitBdTotal += bdMinutes;
      if (bdMinutes > 0) daysWithBdCount += 1;

      dayFleetAgg[dayIdx].periodMinutes += day.periodMinutes;
      dayFleetAgg[dayIdx].readyMinutes += readyMinutes;
      dayFleetAgg[dayIdx].bdMinutes += bdMinutes;
      if (bdMinutes > 0) dayFleetAgg[dayIdx].bdUnitCount += 1;

      return {
        dateStr: day.dateStr,
        hasStarted: true,
        isOngoing: day.isOngoing,
        periodMinutes: day.periodMinutes,
        readyMinutes,
        bdMinutes,
        paPct,
        bdEventCount: daySlices.length,
        events: daySlices,
      };
    });

    const avgPaPct =
      unitPeriodTotal > 0 ? (unitReadyTotal / unitPeriodTotal) * 100 : null;
    const paBracketKey = getPaBracketKeyForPct(avgPaPct);

    const periodEvents = Array.from(unitEventAggMap.values()).sort((a, b) => {
      if (b.minutesInMatrixWindow !== a.minutesInMatrixWindow) {
        return b.minutesInMatrixWindow - a.minutesInMatrixWindow;
      }
      return b.firstOverlapMs - a.firstOverlapMs;
    });

    const justificationSummary =
      periodEvents.length === 0
        ? ''
        : periodEvents
            .map((ev) => {
              const compParts = [ev.komponen.trim(), ev.subKomponen.trim()].filter(Boolean);
              const compText = compParts.join(' / ');
              const noteText = ev.keterangan.trim();
              const detailText =
                compText && noteText
                  ? `${compText} — ${noteText}`
                  : compText || noteText || formatBdStatus(ev.status);
              const statusTag = ev.isActiveBd ? `${ev.status} Aktif` : ev.status;
              return `[${statusTag} · ${formatDurationId(ev.minutesInMatrixWindow)}] ${detailText}`;
            })
            .join('; ');

    rows.push({
      unitCode: unit.code,
      fleetGroup: unit.fleetGroup,
      orderIndex: unit.orderIndex,
      currentState: activeBd ? 'BD' : 'RUNNING',
      activeBdStatus: activeBd ? activeBd.status : null,
      avgPaPct,
      paBracketKey,
      totalPeriodMinutes: unitPeriodTotal,
      totalReadyMinutes: unitReadyTotal,
      totalBdMinutes: unitBdTotal,
      totalBdEvents: uniqueEventIds.size,
      daysWithBdCount,
      periodEvents,
      justificationSummary,
      cells,
    });
  }

  const days: DailyPaMatrixDayColumn[] = dayMetaList.map((d, idx) => {
    const agg = dayFleetAgg[idx];
    return {
      ...d,
      fleetAvgPaPct:
        d.hasStarted && agg.periodMinutes > 0
          ? (agg.readyMinutes / agg.periodMinutes) * 100
          : null,
      fleetReadyMinutes: agg.readyMinutes,
      fleetPeriodMinutes: agg.periodMinutes,
      fleetBdMinutes: agg.bdMinutes,
      fleetBdUnitCount: agg.bdUnitCount,
    };
  });

  let totalFleetReadyMinutes = 0;
  let totalFleetPeriodMinutes = 0;
  let totalFleetBdMinutes = 0;
  for (const row of rows) {
    totalFleetReadyMinutes += row.totalReadyMinutes;
    totalFleetPeriodMinutes += row.totalPeriodMinutes;
    totalFleetBdMinutes += row.totalBdMinutes;
  }

  const overallFleetPaPct =
    totalFleetPeriodMinutes > 0
      ? (totalFleetReadyMinutes / totalFleetPeriodMinutes) * 100
      : null;

  return {
    rangeLabel,
    targetPaPct,
    days,
    rows,
    overallFleetPaPct,
    totalFleetReadyMinutes,
    totalFleetPeriodMinutes,
    totalFleetBdMinutes,
    wasTruncated,
  };
}

export function exportDailyPaMatrixCsv(
  matrix: DailyPaMatrixReport,
  filteredRows: DailyPaMatrixRow[]
): void {
  const header = [
    'No',
    'Kode Unit',
    'Grup Fleet',
    'Status Saat Ini',
    ...matrix.days.map((d) => d.shortDateLabel),
    'Rata-rata PA (%)',
    'Rentang PA',
    'Jumlah Kejadian BD',
    'Total Jam BD (Jam)',
    'Justifikasi Breakdown',
  ];

  const lines: string[] = [header.map(escapeCsvCell).join(',')];

  filteredRows.forEach((row, idx) => {
    const dayCells = row.cells.map((cell) =>
      cell.paPct !== null ? `${cell.paPct.toFixed(1)}%` : '-'
    );
    const bracketLabel = row.paBracketKey ? getPaBracketLabel(row.paBracketKey) : '-';
    const line = [
      String(idx + 1),
      row.unitCode,
      row.fleetGroup,
      row.currentState === 'BD' && row.activeBdStatus
        ? `BD (${row.activeBdStatus})`
        : 'Running',
      ...dayCells,
      row.avgPaPct !== null ? `${row.avgPaPct.toFixed(1)}%` : '-',
      bracketLabel,
      String(row.totalBdEvents),
      (row.totalBdMinutes / 60).toFixed(2),
      row.justificationSummary || '100% Ready (Tanpa BD)',
    ]
      .map(escapeCsvCell)
      .join(',');

    lines.push(line);
  });

  // Footer summary row (computed for the exported/filtered rows)
  const fleetDailyCells = matrix.days.map((day, dayIdx) => {
    if (!day.hasStarted) return '-';
    let p = 0;
    let r = 0;
    for (const row of filteredRows) {
      const cell = row.cells[dayIdx];
      if (cell && cell.hasStarted) {
        p += cell.periodMinutes;
        r += cell.readyMinutes;
      }
    }
    return p > 0 ? `${((r / p) * 100).toFixed(1)}%` : '-';
  });

  const totPeriod = filteredRows.reduce((acc, row) => acc + row.totalPeriodMinutes, 0);
  const totReady = filteredRows.reduce((acc, row) => acc + row.totalReadyMinutes, 0);
  const totBd = filteredRows.reduce((acc, row) => acc + row.totalBdMinutes, 0);
  const totEvents = filteredRows.reduce((acc, row) => acc + row.totalBdEvents, 0);
  const totAvg = totPeriod > 0 ? `${((totReady / totPeriod) * 100).toFixed(1)}%` : '-';

  lines.push(
    [
      '',
      'PA FLEET (RATA-RATA)',
      `${filteredRows.length} Unit`,
      '',
      ...fleetDailyCells,
      totAvg,
      '',
      String(totEvents),
      (totBd / 60).toFixed(2),
      '',
    ]
      .map(escapeCsvCell)
      .join(',')
  );

  const csvContent = '\uFEFF' + lines.join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const stamp = new Date().toISOString().slice(0, 10);
  a.href = url;
  a.download = `Matriks_PA_Daily_${stamp}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

