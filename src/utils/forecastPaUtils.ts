import { BD_STATUS_LABELS, formatBdStatus } from '../data/initialUnits';
import {
  BdStatus,
  BreakdownRecord,
  FleetGroup,
  FleetUnit,
  RfuHistoryRecord,
} from '../types/fleet';
import {
  computeEtrStatus,
  formatDurationId,
  formatReadableDateId,
  getOperationalShiftDateLocal,
  parseDateTimeToMs,
} from './fleetUtils';

function addDaysYYYYMMDD(dateStr: string, deltaDays: number): string {
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) return dateStr;
  const dt = new Date(parts[0], parts[1] - 1, parts[2] + deltaDays);
  const yy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export type ForecastFleetScope = 'ALL' | FleetGroup;

export type PredictionSource =
  | 'SIMULATION'
  | 'EST_RFU'
  | 'HIST_COMP_STATUS'
  | 'HIST_COMPONENT'
  | 'HIST_STATUS'
  | 'HIST_GLOBAL'
  | 'DEFAULT_FALLBACK';

export interface WhatIfUnitSimulation {
  mode: 'RFU_NOW' | 'CUSTOM_HOURS' | 'KEEP_BD';
  customHoursFromNow?: number;
}

export interface UnitForecastPrediction {
  bdId: string;
  unitCode: string;
  fleetGroup: FleetGroup;
  status: BdStatus;
  statusLabel: string;
  komponen: string;
  lokasi: string;
  keterangan: string;
  etrInput: string;
  bdStartMs: number;
  elapsedMinutes: number;
  predictedEndMs: number;
  remainingMinutes: number;
  expectedDurationMinutes: number;
  source: PredictionSource;
  sourceLabel: string;
  sampleCount: number;
  isOverdueEtr: boolean;
  hasSimulationOverride: boolean;
  impactTodayPaPct: number;
  impactShiftPaPct: number;
}

export interface ShiftWindowForecast {
  id: 'SHIFT_1' | 'SHIFT_2' | 'TODAY_24H';
  label: string;
  shortLabel: string;
  windowRangeLabel: string;
  windowStartMs: number;
  windowEndMs: number;
  isCompleted: boolean;
  hasStarted: boolean;
  realizedPaPct: number | null;
  predictedPaPct: number;
  riskPaPct: number;
  conservativePaPct: number;
  deltaVsTargetPct: number;
  realizedBdMinutes: number;
  projectedRemainingBdMinutes: number;
  totalWindowUnitMinutes: number;
}

export interface HourlyForecastPoint {
  slotIndex: number;
  hourLabel: string;
  slotMs: number;
  shiftLabel: 'Shift 1' | 'Shift 2' | 'Akhir Shift 2';
  isFuture: boolean;
  actualBdCount: number | null;
  actualPaPct: number | null;
  projectedBdCount: number;
  projectedRunningCount: number;
  projectedPaPct: number;
  conservativePaPct: number;
  predictedBdUnits: string[];
}

export interface DailyMonthTrajectoryPoint {
  dayNumber: number;
  dateStr: string;
  dayLabel: string;
  isFuture: boolean;
  isToday: boolean;
  dailyPaPct: number;
  cumulativePaPct: number;
  conservativeCumulativePaPct: number;
  bdMinutes: number;
}

export interface MonthlyForecastReport {
  monthLabel: string;
  totalDaysInMonth: number;
  elapsedDaysFloat: number;
  remainingDaysFloat: number;
  elapsedUnitMinutes: number;
  totalMonthUnitMinutes: number;
  mtdRealizedPaPct: number;
  recent7dAvgPaPct: number;
  projectedEomOptimisticPct: number;
  projectedEomRealisticPct: number;
  projectedEomConservativePct: number;
  requiredRemainingDailyPaPct: number;
  maxAvgBdUnitsToHitTarget: number;
  isAchievable: boolean;
  targetStatus: 'ON_TRACK' | 'NEED_PUSH' | 'CRITICAL';
  trajectory: DailyMonthTrajectoryPoint[];
}

export interface HistoricalMttrSummary {
  totalSamples: number;
  globalAvgMinutes: number;
  globalP75Minutes: number;
  avgDailyNewBdMinutesPerUnit: number;
  avgDailyEvents: number;
  byStatus: Array<{
    status: BdStatus;
    label: string;
    sampleCount: number;
    avgMinutes: number;
    p75Minutes: number;
  }>;
  byComponent: Array<{
    komponen: string;
    sampleCount: number;
    avgMinutes: number;
  }>;
}

export interface ForecastPaReport {
  generatedAtMs: number;
  opShiftDate: string;
  fleetScope: ForecastFleetScope;
  totalFleetCount: number;
  currentRunningCount: number;
  currentBdCount: number;
  livePaPct: number;
  targetPaPct: number;
  activeShiftId: 'SHIFT_1' | 'SHIFT_2';
  shiftForecasts: ShiftWindowForecast[];
  hourlyCurve: HourlyForecastPoint[];
  monthlyForecast: MonthlyForecastReport;
  unitPredictions: UnitForecastPrediction[];
  historicalSummary: HistoricalMttrSummary;
  simulationActiveCount: number;
}

interface DurationBucketStats {
  count: number;
  avgMinutes: number;
  p75Minutes: number;
}

interface EventInterval {
  unitCode: string;
  startMs: number;
  endMs: number;
}

function calcStats(durations: number[]): DurationBucketStats {
  if (durations.length === 0) {
    return { count: 0, avgMinutes: 240, p75Minutes: 360 };
  }
  const sorted = [...durations].sort((a, b) => a - b);
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  const avgMinutes = Math.max(15, Math.round(sum / sorted.length));
  const p75Idx = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.75));
  const p75Minutes = Math.max(avgMinutes, Math.round(sorted[p75Idx]));
  return { count: sorted.length, avgMinutes, p75Minutes };
}

function mergeIntervalsMs(intervals: Array<[number, number]>): number {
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
  return totalMs;
}

function computeMergedBdMinutesInWindow(
  intervalsByUnit: Map<string, Array<[number, number]>>,
  windowStartMs: number,
  windowEndMs: number
): number {
  if (windowEndMs <= windowStartMs) return 0;
  let totalMs = 0;
  for (const unitIntervals of intervalsByUnit.values()) {
    const clipped: Array<[number, number]> = [];
    for (const [s, e] of unitIntervals) {
      const start = Math.max(s, windowStartMs);
      const end = Math.min(e, windowEndMs);
      if (end > start) {
        clipped.push([start, end]);
      }
    }
    if (clipped.length > 0) {
      totalMs += mergeIntervalsMs(clipped);
    }
  }
  return Math.round(totalMs / 60000);
}

function normalizeCompKey(raw?: string): string {
  return (raw ?? '').trim().toUpperCase().replace(/\s+/g, ' ');
}

function buildHistoricalMttrStats(
  rfuHistory: RfuHistoryRecord[],
  nowMs: number,
  totalFleetCount: number
): {
  compStatusMap: Map<string, DurationBucketStats>;
  compMap: Map<string, DurationBucketStats>;
  statusMap: Map<BdStatus, DurationBucketStats>;
  globalStats: DurationBucketStats;
  summary: HistoricalMttrSummary;
} {
  const compStatusBuckets = new Map<string, number[]>();
  const compBuckets = new Map<string, number[]>();
  const statusBuckets = new Map<BdStatus, number[]>();
  const allDurations: number[] = [];

  // Track recent 14-day BD intensity per unit
  const recentCutoffMs = nowMs - 14 * 24 * 3600 * 1000;
  const recentDaySet = new Set<string>();
  let recentDurationMinutes = 0;
  let recentEventsCount = 0;

  for (const item of rfuHistory) {
    const startMs = parseDateTimeToMs(item.tanggalBd, item.jamBd);
    const endMs = parseDateTimeToMs(item.tanggalRfu, item.jamRfu);
    if (startMs === null || endMs === null || endMs <= startMs) continue;
    const durMins = Math.round((endMs - startMs) / 60000);
    if (durMins < 5 || durMins > 60 * 24 * 45) continue;

    allDurations.push(durMins);

    const st = item.lastStatus;
    const sList = statusBuckets.get(st) ?? [];
    sList.push(durMins);
    statusBuckets.set(st, sList);

    const compKey = normalizeCompKey(item.komponen);
    if (compKey) {
      const cList = compBuckets.get(compKey) ?? [];
      cList.push(durMins);
      compBuckets.set(compKey, cList);

      const csKey = `${st}||${compKey}`;
      const csList = compStatusBuckets.get(csKey) ?? [];
      csList.push(durMins);
      compStatusBuckets.set(csKey, csList);
    }

    if (startMs >= recentCutoffMs && startMs <= nowMs) {
      recentDaySet.add(item.tanggalBd);
      recentDurationMinutes += Math.min(durMins, 24 * 60);
      recentEventsCount += 1;
    }
  }

  const compStatusMap = new Map<string, DurationBucketStats>();
  for (const [k, list] of compStatusBuckets.entries()) {
    compStatusMap.set(k, calcStats(list));
  }

  const compMap = new Map<string, DurationBucketStats>();
  for (const [k, list] of compBuckets.entries()) {
    compMap.set(k, calcStats(list));
  }

  const statusMap = new Map<BdStatus, DurationBucketStats>();
  for (const [k, list] of statusBuckets.entries()) {
    statusMap.set(k, calcStats(list));
  }

  const globalStats =
    allDurations.length > 0
      ? calcStats(allDurations)
      : { count: 0, avgMinutes: 240, p75Minutes: 360 };

  const activeDaysSpan = Math.max(1, Math.min(14, recentDaySet.size || 1));
  const avgDailyEvents = recentEventsCount > 0 ? recentEventsCount / activeDaysSpan : 0;
  const avgDailyNewBdMinutesPerUnit =
    totalFleetCount > 0 && recentDurationMinutes > 0
      ? recentDurationMinutes / activeDaysSpan / totalFleetCount
      : 0;

  const byStatus = Array.from(statusMap.entries())
    .map(([status, st]) => ({
      status,
      label: BD_STATUS_LABELS[status] ?? status,
      sampleCount: st.count,
      avgMinutes: st.avgMinutes,
      p75Minutes: st.p75Minutes,
    }))
    .sort((a, b) => b.sampleCount - a.sampleCount);

  const byComponent = Array.from(compMap.entries())
    .map(([komponen, st]) => ({
      komponen,
      sampleCount: st.count,
      avgMinutes: st.avgMinutes,
    }))
    .sort((a, b) => b.sampleCount - a.sampleCount)
    .slice(0, 8);

  return {
    compStatusMap,
    compMap,
    statusMap,
    globalStats,
    summary: {
      totalSamples: allDurations.length,
      globalAvgMinutes: globalStats.avgMinutes,
      globalP75Minutes: globalStats.p75Minutes,
      avgDailyNewBdMinutesPerUnit,
      avgDailyEvents,
      byStatus,
      byComponent,
    },
  };
}

function predictSingleBdUnit(
  rec: BreakdownRecord,
  nowMs: number,
  mttr: ReturnType<typeof buildHistoricalMttrStats>,
  simulation?: WhatIfUnitSimulation
): Omit<UnitForecastPrediction, 'impactTodayPaPct' | 'impactShiftPaPct'> {
  const bdStartMs = parseDateTimeToMs(rec.tanggalBd, rec.jamBd) ?? nowMs;
  const elapsedMinutes = Math.max(0, Math.round((nowMs - bdStartMs) / 60000));
  const compKey = normalizeCompKey(rec.komponen);
  const compStatusKey = compKey ? `${rec.status}||${compKey}` : '';

  // Historical bucket selection (Component+Status -> Component -> Status -> Global -> Default)
  const compStatusStats = compStatusKey ? mttr.compStatusMap.get(compStatusKey) : undefined;
  const compStats = compKey ? mttr.compMap.get(compKey) : undefined;
  const statusStats = mttr.statusMap.get(rec.status);

  let histSource: PredictionSource = 'DEFAULT_FALLBACK';
  let histSourceLabel = 'Default (4 jam)';
  let chosenStats = mttr.globalStats;

  if (compStatusStats && compStatusStats.count >= 2) {
    chosenStats = compStatusStats;
    histSource = 'HIST_COMP_STATUS';
    histSourceLabel = `Histori ${rec.komponen?.trim()} (${formatBdStatus(rec.status)}) · ${compStatusStats.count}x`;
  } else if (compStats && compStats.count >= 2) {
    chosenStats = compStats;
    histSource = 'HIST_COMPONENT';
    histSourceLabel = `Histori Komponen ${rec.komponen?.trim()} · ${compStats.count}x`;
  } else if (statusStats && statusStats.count >= 1) {
    chosenStats = statusStats;
    histSource = 'HIST_STATUS';
    histSourceLabel = `Histori Status ${rec.status} · ${statusStats.count}x`;
  } else if (mttr.globalStats.count >= 1) {
    chosenStats = mttr.globalStats;
    histSource = 'HIST_GLOBAL';
    histSourceLabel = `Rata-rata Histori (${mttr.globalStats.count} RFU)`;
  }

  // 1. Simulation override first
  if (simulation) {
    if (simulation.mode === 'RFU_NOW') {
      return {
        bdId: rec.id,
        unitCode: rec.unitCode,
        fleetGroup: rec.fleetGroup,
        status: rec.status,
        statusLabel: BD_STATUS_LABELS[rec.status] ?? rec.status,
        komponen: rec.komponen?.trim() || '-',
        lokasi: rec.lokasi?.trim() || '-',
        keterangan: rec.keterangan,
        etrInput: rec.etr?.trim() || '',
        bdStartMs,
        elapsedMinutes,
        predictedEndMs: nowMs,
        remainingMinutes: 0,
        expectedDurationMinutes: elapsedMinutes,
        source: 'SIMULATION',
        sourceLabel: 'Simulasi: RFU Sekarang',
        sampleCount: chosenStats.count,
        isOverdueEtr: false,
        hasSimulationOverride: true,
      };
    }
    if (simulation.mode === 'KEEP_BD') {
      const endFarMs = nowMs + 72 * 3600 * 1000;
      return {
        bdId: rec.id,
        unitCode: rec.unitCode,
        fleetGroup: rec.fleetGroup,
        status: rec.status,
        statusLabel: BD_STATUS_LABELS[rec.status] ?? rec.status,
        komponen: rec.komponen?.trim() || '-',
        lokasi: rec.lokasi?.trim() || '-',
        keterangan: rec.keterangan,
        etrInput: rec.etr?.trim() || '',
        bdStartMs,
        elapsedMinutes,
        predictedEndMs: endFarMs,
        remainingMinutes: 72 * 60,
        expectedDurationMinutes: elapsedMinutes + 72 * 60,
        source: 'SIMULATION',
        sourceLabel: 'Simulasi: Tetap BD',
        sampleCount: chosenStats.count,
        isOverdueEtr: false,
        hasSimulationOverride: true,
      };
    }
    const hrs = Math.max(0.5, Math.min(48, simulation.customHoursFromNow ?? 2));
    const addMins = Math.round(hrs * 60);
    return {
      bdId: rec.id,
      unitCode: rec.unitCode,
      fleetGroup: rec.fleetGroup,
      status: rec.status,
      statusLabel: BD_STATUS_LABELS[rec.status] ?? rec.status,
      komponen: rec.komponen?.trim() || '-',
      lokasi: rec.lokasi?.trim() || '-',
      keterangan: rec.keterangan,
      etrInput: rec.etr?.trim() || '',
      bdStartMs,
      elapsedMinutes,
      predictedEndMs: nowMs + addMins * 60000,
      remainingMinutes: addMins,
      expectedDurationMinutes: elapsedMinutes + addMins,
      source: 'SIMULATION',
      sourceLabel: `Simulasi: +${hrs}j`,
      sampleCount: chosenStats.count,
      isOverdueEtr: false,
      hasSimulationOverride: true,
    };
  }

  // 2. Active EST RFU if valid and not yet overdue
  const etrEval = computeEtrStatus(rec.tanggalBd, rec.jamBd, rec.etr, nowMs);
  if (etrEval && !etrEval.isOverdue && etrEval.expectedEtrMs > nowMs) {
    const remainingMinutes = Math.max(1, Math.round((etrEval.expectedEtrMs - nowMs) / 60000));
    const expectedDurationMinutes = Math.max(
      1,
      Math.round((etrEval.expectedEtrMs - bdStartMs) / 60000)
    );
    return {
      bdId: rec.id,
      unitCode: rec.unitCode,
      fleetGroup: rec.fleetGroup,
      status: rec.status,
      statusLabel: BD_STATUS_LABELS[rec.status] ?? rec.status,
      komponen: rec.komponen?.trim() || '-',
      lokasi: rec.lokasi?.trim() || '-',
      keterangan: rec.keterangan,
      etrInput: rec.etr?.trim() || '',
      bdStartMs,
      elapsedMinutes,
      predictedEndMs: etrEval.expectedEtrMs,
      remainingMinutes,
      expectedDurationMinutes,
      source: 'EST_RFU',
      sourceLabel: `EST RFU ${rec.etr?.trim()}`,
      sampleCount: chosenStats.count,
      isOverdueEtr: false,
      hasSimulationOverride: false,
    };
  }

  // 3. Automatic prediction using Historical MTTR (when EST RFU is empty or overdue)
  const isOverdueEtr = Boolean(etrEval && etrEval.isOverdue);
  const avgEndMs = bdStartMs + chosenStats.avgMinutes * 60000;
  let predictedEndMs: number;
  let sourceLabel = histSourceLabel;

  if (avgEndMs > nowMs + 15 * 60000) {
    predictedEndMs = avgEndMs;
    if (isOverdueEtr) {
      sourceLabel = `ETR Lewat · ${histSourceLabel}`;
    }
  } else {
    // Elapsed time has already reached or exceeded historical average (or ETR overdue)
    const minTail = rec.status === 'B1' ? 180 : 60;
    const p75Rem =
      chosenStats.p75Minutes > elapsedMinutes + 30
        ? chosenStats.p75Minutes - elapsedMinutes
        : Math.round(chosenStats.avgMinutes * 0.45);
    const tailMinutes = Math.max(minTail, Math.min(720, p75Rem));
    predictedEndMs = nowMs + tailMinutes * 60000;
    sourceLabel = isOverdueEtr
      ? `ETR Lewat · Est +${formatDurationId(tailMinutes)} (${histSourceLabel})`
      : `Melewati Avg · Est +${formatDurationId(tailMinutes)}`;
  }

  const remainingMinutes = Math.max(1, Math.round((predictedEndMs - nowMs) / 60000));
  const expectedDurationMinutes = elapsedMinutes + remainingMinutes;

  return {
    bdId: rec.id,
    unitCode: rec.unitCode,
    fleetGroup: rec.fleetGroup,
    status: rec.status,
    statusLabel: BD_STATUS_LABELS[rec.status] ?? rec.status,
    komponen: rec.komponen?.trim() || '-',
    lokasi: rec.lokasi?.trim() || '-',
    keterangan: rec.keterangan,
    etrInput: rec.etr?.trim() || '',
    bdStartMs,
    elapsedMinutes,
    predictedEndMs,
    remainingMinutes,
    expectedDurationMinutes,
    source: histSource,
    sourceLabel,
    sampleCount: chosenStats.count,
    isOverdueEtr,
    hasSimulationOverride: false,
  };
}

export function computeForecastPaReport(params: {
  masterUnits: FleetUnit[];
  bdRecords: BreakdownRecord[];
  rfuHistory: RfuHistoryRecord[];
  targetPaPct: number;
  fleetScope?: ForecastFleetScope;
  simulations?: Record<string, WhatIfUnitSimulation>;
  nowMs?: number;
}): ForecastPaReport {
  const {
    masterUnits,
    bdRecords,
    rfuHistory,
    targetPaPct,
    fleetScope = 'ALL',
    simulations = {},
    nowMs = Date.now(),
  } = params;

  const opShiftDate = getOperationalShiftDateLocal(new Date(nowMs));
  const scopedUnits =
    fleetScope === 'ALL'
      ? masterUnits
      : masterUnits.filter((u) => u.fleetGroup === fleetScope);
  const scopedUnitSet = new Set(scopedUnits.map((u) => u.code.trim().toUpperCase()));

  const scopedBd = bdRecords.filter(
    (b) => fleetScope === 'ALL' || b.fleetGroup === fleetScope || scopedUnitSet.has(b.unitCode.trim().toUpperCase())
  );
  const scopedRfu = rfuHistory.filter(
    (h) => fleetScope === 'ALL' || h.fleetGroup === fleetScope || scopedUnitSet.has(h.unitCode.trim().toUpperCase())
  );

  const totalFleetCount = scopedUnits.length;
  const bdUnitCodeSet = new Set(scopedBd.map((b) => b.unitCode.trim().toUpperCase()));
  const currentBdCount = bdUnitCodeSet.size;
  const currentRunningCount = Math.max(0, totalFleetCount - currentBdCount);
  const livePaPct =
    totalFleetCount > 0 ? Number(((currentRunningCount / totalFleetCount) * 100).toFixed(1)) : 100;

  // Historical MTTR uses full history if scoped history is sparse, preferring scoped if >= 5 samples
  const mttrSourceHistory = scopedRfu.length >= 5 ? scopedRfu : rfuHistory;
  const mttr = buildHistoricalMttrStats(mttrSourceHistory, nowMs, Math.max(1, masterUnits.length));

  // Predict each active BD unit
  const rawPredictions = scopedBd.map((rec) =>
    predictSingleBdUnit(rec, nowMs, mttr, simulations[rec.id])
  );

  // Build realized interval map per unit up to nowMs (RFU history + active BD up to nowMs)
  const realizedIntervalsByUnit = new Map<string, Array<[number, number]>>();
  const pushRealizedInterval = (unitCode: string, startMs: number, endMs: number) => {
    const code = unitCode.trim().toUpperCase();
    if (!code || endMs <= startMs) return;
    const arr = realizedIntervalsByUnit.get(code) ?? [];
    arr.push([startMs, endMs]);
    realizedIntervalsByUnit.set(code, arr);
  };

  for (const h of scopedRfu) {
    const s = parseDateTimeToMs(h.tanggalBd, h.jamBd);
    const e = parseDateTimeToMs(h.tanggalRfu, h.jamRfu);
    if (s !== null && e !== null && e > s) {
      pushRealizedInterval(h.unitCode, s, Math.min(e, nowMs));
    }
  }
  for (const pred of rawPredictions) {
    pushRealizedInterval(pred.unitCode, pred.bdStartMs, nowMs);
  }

  // Projected future intervals [nowMs, predictedEndMs] per unit
  const futurePredictedIntervalsByUnit = new Map<string, Array<[number, number]>>();
  const futureConservativeIntervalsByUnit = new Map<string, Array<[number, number]>>();
  for (const pred of rawPredictions) {
    const code = pred.unitCode.trim().toUpperCase();
    if (pred.predictedEndMs > nowMs) {
      const arr = futurePredictedIntervalsByUnit.get(code) ?? [];
      arr.push([nowMs, pred.predictedEndMs]);
      futurePredictedIntervalsByUnit.set(code, arr);
    }
    const consArr = futureConservativeIntervalsByUnit.get(code) ?? [];
    consArr.push([nowMs, nowMs + 60 * 24 * 3600 * 1000]);
    futureConservativeIntervalsByUnit.set(code, consArr);
  }

  // Shift & 24H windows for opShiftDate
  const shift1StartMs = parseDateTimeToMs(opShiftDate, '06:00') ?? nowMs;
  const shift1EndMs = parseDateTimeToMs(opShiftDate, '18:00') ?? nowMs;
  const nextOpDate = addDaysYYYYMMDD(opShiftDate, 1);
  const shift2StartMs = shift1EndMs;
  const shift2EndMs = parseDateTimeToMs(nextOpDate, '06:00') ?? nowMs;
  const activeShiftId: 'SHIFT_1' | 'SHIFT_2' = nowMs < shift1EndMs ? 'SHIFT_1' : 'SHIFT_2';

  const shiftDefs: Array<{
    id: 'SHIFT_1' | 'SHIFT_2' | 'TODAY_24H';
    label: string;
    shortLabel: string;
    startMs: number;
    endMs: number;
  }> = [
    {
      id: 'SHIFT_1',
      label: `Shift 1 (06:00 – 18:00)`,
      shortLabel: 'Shift 1',
      startMs: shift1StartMs,
      endMs: shift1EndMs,
    },
    {
      id: 'SHIFT_2',
      label: `Shift 2 (18:00 – 06:00)`,
      shortLabel: 'Shift 2',
      startMs: shift2StartMs,
      endMs: shift2EndMs,
    },
    {
      id: 'TODAY_24H',
      label: `Harian 24 Jam (${formatReadableDateId(opShiftDate)})`,
      shortLabel: 'Hari Ini 24J',
      startMs: shift1StartMs,
      endMs: shift2EndMs,
    },
  ];

  const computeWindowForecast = (def: (typeof shiftDefs)[number]): ShiftWindowForecast => {
    const windowDurationMins = Math.max(1, Math.round((def.endMs - def.startMs) / 60000));
    const totalWindowUnitMinutes = totalFleetCount * windowDurationMins;
    const hasStarted = nowMs > def.startMs;
    const isCompleted = nowMs >= def.endMs;
    const realizedEndMs = Math.min(nowMs, def.endMs);
    const realizedWindowMins = hasStarted
      ? Math.max(1, Math.round((realizedEndMs - def.startMs) / 60000))
      : 0;
    const realizedTotalUnitMins = totalFleetCount * realizedWindowMins;

    const realizedBdMinutes = hasStarted
      ? computeMergedBdMinutesInWindow(realizedIntervalsByUnit, def.startMs, realizedEndMs)
      : 0;
    const realizedPaPct =
      hasStarted && realizedTotalUnitMins > 0
        ? Number(
            (
              ((realizedTotalUnitMins - Math.min(realizedBdMinutes, realizedTotalUnitMins)) /
                realizedTotalUnitMins) *
              100
            ).toFixed(1)
          )
        : null;

    const futureStartMs = Math.max(nowMs, def.startMs);
    const projectedRemainingBdMinutes =
      !isCompleted && def.endMs > futureStartMs
        ? computeMergedBdMinutesInWindow(futurePredictedIntervalsByUnit, futureStartMs, def.endMs)
        : 0;
    const conservativeRemainingBdMinutes =
      !isCompleted && def.endMs > futureStartMs
        ? computeMergedBdMinutesInWindow(futureConservativeIntervalsByUnit, futureStartMs, def.endMs)
        : 0;

    // Historical risk: expected new BD unit-minutes arriving during remaining hours
    const remainingHours = !isCompleted
      ? Math.max(0, (def.endMs - futureStartMs) / (3600 * 1000))
      : 0;
    const newBdRiskMinutes = Math.round(
      mttr.summary.avgDailyNewBdMinutesPerUnit * totalFleetCount * (remainingHours / 24)
    );

    const calcPa = (totalBdMins: number) => {
      if (totalWindowUnitMinutes <= 0) return 100;
      const clamped = Math.min(totalWindowUnitMinutes, Math.max(0, totalBdMins));
      return Number((((totalWindowUnitMinutes - clamped) / totalWindowUnitMinutes) * 100).toFixed(1));
    };

    const predictedPaPct = calcPa(realizedBdMinutes + projectedRemainingBdMinutes);
    const riskPaPct = calcPa(realizedBdMinutes + projectedRemainingBdMinutes + newBdRiskMinutes);
    const conservativePaPct = calcPa(realizedBdMinutes + conservativeRemainingBdMinutes);

    return {
      id: def.id,
      label: def.label,
      shortLabel: def.shortLabel,
      windowRangeLabel: `${formatReadableDateId(opShiftDate)}`,
      windowStartMs: def.startMs,
      windowEndMs: def.endMs,
      isCompleted,
      hasStarted,
      realizedPaPct,
      predictedPaPct,
      riskPaPct,
      conservativePaPct,
      deltaVsTargetPct: Number((predictedPaPct - targetPaPct).toFixed(1)),
      realizedBdMinutes,
      projectedRemainingBdMinutes,
      totalWindowUnitMinutes,
    };
  };

  const shiftForecasts = shiftDefs.map(computeWindowForecast);

  // Rank active BD units by impact on Today 24H PA and Active Shift PA if RFU'd immediately
  const activeShiftDef = activeShiftId === 'SHIFT_1' ? shiftDefs[0] : shiftDefs[1];
  const todayDef = shiftDefs[2];
  const todayTotalUnitMins = Math.max(1, totalFleetCount * 1440);
  const shiftTotalUnitMins = Math.max(1, totalFleetCount * 720);

  const unitPredictions: UnitForecastPrediction[] = rawPredictions
    .map((pred) => {
      const savedTodayMins =
        pred.predictedEndMs > nowMs && todayDef.endMs > nowMs
          ? Math.max(
              0,
              Math.round((Math.min(pred.predictedEndMs, todayDef.endMs) - nowMs) / 60000)
            )
          : 0;
      const savedShiftMins =
        pred.predictedEndMs > nowMs && activeShiftDef.endMs > nowMs
          ? Math.max(
              0,
              Math.round((Math.min(pred.predictedEndMs, activeShiftDef.endMs) - nowMs) / 60000)
            )
          : 0;
      return {
        ...pred,
        impactTodayPaPct: Number(((savedTodayMins / todayTotalUnitMins) * 100).toFixed(2)),
        impactShiftPaPct: Number(((savedShiftMins / shiftTotalUnitMins) * 100).toFixed(2)),
      };
    })
    .sort((a, b) => b.impactTodayPaPct - a.impactTodayPaPct || b.remainingMinutes - a.remainingMinutes);

  // Build 25-point hourly projection curve for opShiftDate (06:00 -> 06:00 next day)
  const hourlyCurve: HourlyForecastPoint[] = [];
  for (let slotIndex = 0; slotIndex <= 24; slotIndex += 1) {
    const slotMs = shift1StartMs + slotIndex * 3600 * 1000;
    const slotDt = new Date(slotMs);
    const hourLabel = `${String(slotDt.getHours()).padStart(2, '0')}:00`;
    const shiftLabel: HourlyForecastPoint['shiftLabel'] =
      slotIndex < 12 ? 'Shift 1' : slotIndex < 24 ? 'Shift 2' : 'Akhir Shift 2';
    const isFuture = slotMs > nowMs;

    if (!isFuture) {
      const activeAtSlot = new Set<string>();
      for (const [code, intervals] of realizedIntervalsByUnit.entries()) {
        if (intervals.some(([s, e]) => s <= slotMs && e >= slotMs)) {
          activeAtSlot.add(code);
        }
      }
      const bdCount = activeAtSlot.size;
      const runCount = Math.max(0, totalFleetCount - bdCount);
      const paPct =
        totalFleetCount > 0 ? Number(((runCount / totalFleetCount) * 100).toFixed(1)) : 100;
      hourlyCurve.push({
        slotIndex,
        hourLabel,
        slotMs,
        shiftLabel,
        isFuture: false,
        actualBdCount: bdCount,
        actualPaPct: paPct,
        projectedBdCount: bdCount,
        projectedRunningCount: runCount,
        projectedPaPct: paPct,
        conservativePaPct: paPct,
        predictedBdUnits: Array.from(activeAtSlot).sort(),
      });
    } else {
      const projectedActiveUnits = rawPredictions
        .filter((p) => p.bdStartMs <= slotMs && p.predictedEndMs > slotMs)
        .map((p) => p.unitCode);
      const uniqueProjected = Array.from(new Set(projectedActiveUnits)).sort();
      const projBd = uniqueProjected.length;
      const projRun = Math.max(0, totalFleetCount - projBd);
      const projPa =
        totalFleetCount > 0 ? Number(((projRun / totalFleetCount) * 100).toFixed(1)) : 100;

      // Conservative: every currently active BD (except simulation RFU_NOW) remains BD
      const consBd = rawPredictions.filter(
        (p) => p.predictedEndMs > nowMs && p.bdStartMs <= slotMs
      ).length;
      const consRun = Math.max(0, totalFleetCount - consBd);
      const consPa =
        totalFleetCount > 0 ? Number(((consRun / totalFleetCount) * 100).toFixed(1)) : 100;

      hourlyCurve.push({
        slotIndex,
        hourLabel,
        slotMs,
        shiftLabel,
        isFuture: true,
        actualBdCount: null,
        actualPaPct: null,
        projectedBdCount: projBd,
        projectedRunningCount: projRun,
        projectedPaPct: projPa,
        conservativePaPct: consPa,
        predictedBdUnits: uniqueProjected,
      });
    }
  }

  // Monthly MTD -> End-of-Month Forecast
  const [yyStr, mmStr] = opShiftDate.split('-');
  const yearNum = Number(yyStr) || new Date(nowMs).getFullYear();
  const monthNum = Number(mmStr) || new Date(nowMs).getMonth() + 1;
  const totalDaysInMonth = new Date(yearNum, monthNum, 0).getDate();
  const monthLabel = new Date(yearNum, monthNum - 1, 1).toLocaleDateString('id-ID', {
    month: 'long',
    year: 'numeric',
  });
  const monthStartStr = `${yearNum}-${String(monthNum).padStart(2, '0')}-01`;
  const monthStartMs = parseDateTimeToMs(monthStartStr, '06:00') ?? nowMs;
  const nextMonthDt = new Date(yearNum, monthNum, 1);
  const nextMonthStartStr = `${nextMonthDt.getFullYear()}-${String(
    nextMonthDt.getMonth() + 1
  ).padStart(2, '0')}-01`;
  const monthEndMs = parseDateTimeToMs(nextMonthStartStr, '06:00') ?? nowMs;

  const elapsedMs = Math.max(60000, Math.min(nowMs, monthEndMs) - monthStartMs);
  const totalMonthMs = Math.max(60000, monthEndMs - monthStartMs);
  const elapsedMinutes = Math.round(elapsedMs / 60000);
  const totalMonthMinutes = Math.round(totalMonthMs / 60000);
  const elapsedUnitMinutes = totalFleetCount * elapsedMinutes;
  const totalMonthUnitMinutes = totalFleetCount * totalMonthMinutes;
  const mtdRealizedBdMinutes = computeMergedBdMinutesInWindow(
    realizedIntervalsByUnit,
    monthStartMs,
    Math.min(nowMs, monthEndMs)
  );
  const mtdRealizedPaPct =
    elapsedUnitMinutes > 0
      ? Number(
          (
            ((elapsedUnitMinutes - Math.min(mtdRealizedBdMinutes, elapsedUnitMinutes)) /
              elapsedUnitMinutes) *
            100
          ).toFixed(1)
        )
      : 100;

  // Build daily MTD actuals up to today
  const dayActualPaList: number[] = [];
  const todayDayNum = Math.min(
    totalDaysInMonth,
    Math.max(1, Number(opShiftDate.split('-')[2]) || 1)
  );

  for (let d = 1; d <= todayDayNum; d += 1) {
    const dStr = `${yearNum}-${String(monthNum).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const dNext = addDaysYYYYMMDD(dStr, 1);
    const dStartMs = parseDateTimeToMs(dStr, '06:00') ?? nowMs;
    const dEndMs = parseDateTimeToMs(dNext, '06:00') ?? nowMs;
    const effEnd = Math.min(nowMs, dEndMs);
    const durMins = Math.max(1, Math.round((effEnd - dStartMs) / 60000));
    const unitMins = totalFleetCount * durMins;
    const bdMins =
      effEnd > dStartMs
        ? computeMergedBdMinutesInWindow(realizedIntervalsByUnit, dStartMs, effEnd)
        : 0;
    const dPa =
      unitMins > 0
        ? Number((((unitMins - Math.min(bdMins, unitMins)) / unitMins) * 100).toFixed(1))
        : 100;
    dayActualPaList.push(dPa);
  }

  // Recent 7-day completed operational days average PA%
  const recent7WindowStartMs = Math.max(
    monthStartMs - 7 * 24 * 3600 * 1000,
    shift1StartMs - 7 * 24 * 3600 * 1000
  );
  const recent7TotalMins = Math.max(1, Math.round((nowMs - recent7WindowStartMs) / 60000));
  const recent7UnitMins = totalFleetCount * recent7TotalMins;
  const recent7BdMins = computeMergedBdMinutesInWindow(
    realizedIntervalsByUnit,
    recent7WindowStartMs,
    nowMs
  );
  const recent7dAvgPaPct =
    recent7UnitMins > 0
      ? Number(
          (
            ((recent7UnitMins - Math.min(recent7BdMins, recent7UnitMins)) / recent7UnitMins) *
            100
          ).toFixed(1)
        )
      : mtdRealizedPaPct;

  const todayForecast = shiftForecasts[2];
  const todayPredPa = todayForecast?.predictedPaPct ?? mtdRealizedPaPct;

  // Baseline daily PA projections for remaining days of the month:
  // Realistic blends recent 7-day trend (65%) + today's projected PA (35%) minus long-running carry-over drag
  const longWaitingCarryOverUnits = rawPredictions.filter((p) => p.remainingMinutes >= 12 * 60).length;
  const longDragPa =
    totalFleetCount > 0 ? Math.min(8, (longWaitingCarryOverUnits / totalFleetCount) * 45) : 0;

  const realisticFutureDailyPa = Math.max(
    50,
    Math.min(99.5, recent7dAvgPaPct * 0.65 + todayPredPa * 0.35 - longDragPa * 0.25)
  );
  const optimisticFutureDailyPa = Math.max(
    realisticFutureDailyPa,
    Math.min(99.5, Math.max(targetPaPct, recent7dAvgPaPct + 2.0, todayPredPa + 1.5))
  );
  const conservativeFutureDailyPa = Math.max(
    40,
    Math.min(realisticFutureDailyPa - 1.5, livePaPct, todayForecast?.conservativePaPct ?? livePaPct)
  );

  // Build Day 1..totalDaysInMonth cumulative trajectory
  const trajectory: DailyMonthTrajectoryPoint[] = [];
  let cumElapsedUnitMins = 0;
  let cumRealisticBdMins = 0;
  let cumConservativeBdMins = 0;
  let cumOptimisticBdMins = 0;

  for (let d = 1; d <= totalDaysInMonth; d += 1) {
    const dStr = `${yearNum}-${String(monthNum).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const dNext = addDaysYYYYMMDD(dStr, 1);
    const dStartMs = parseDateTimeToMs(dStr, '06:00') ?? nowMs;
    const dEndMs = parseDateTimeToMs(dNext, '06:00') ?? nowMs;
    const isToday = d === todayDayNum;
    const isFuture = d > todayDayNum;

    if (!isFuture) {
      const effEnd = Math.min(nowMs, dEndMs);
      const realizedDurMins = Math.max(1, Math.round((effEnd - dStartMs) / 60000));
      const realizedUnitMins = totalFleetCount * realizedDurMins;
      const realizedBdMins = computeMergedBdMinutesInWindow(realizedIntervalsByUnit, dStartMs, effEnd);

      // For today, also project remaining hours until dEndMs
      const remDurMins = isToday && dEndMs > nowMs ? Math.round((dEndMs - nowMs) / 60000) : 0;
      const remUnitMins = totalFleetCount * remDurMins;
      const remPredBdMins =
        remDurMins > 0
          ? computeMergedBdMinutesInWindow(futurePredictedIntervalsByUnit, nowMs, dEndMs)
          : 0;
      const remConsBdMins =
        remDurMins > 0
          ? computeMergedBdMinutesInWindow(futureConservativeIntervalsByUnit, nowMs, dEndMs)
          : 0;

      cumElapsedUnitMins += realizedUnitMins + remUnitMins;
      cumRealisticBdMins += realizedBdMins + remPredBdMins;
      cumOptimisticBdMins += realizedBdMins + Math.round(remPredBdMins * 0.8);
      cumConservativeBdMins += realizedBdMins + remConsBdMins;

      const dayUnitMins = realizedUnitMins + remUnitMins;
      const dayBdMins = realizedBdMins + remPredBdMins;
      const dailyPaPct =
        dayUnitMins > 0
          ? Number((((dayUnitMins - Math.min(dayBdMins, dayUnitMins)) / dayUnitMins) * 100).toFixed(1))
          : 100;
      const cumulativePaPct =
        cumElapsedUnitMins > 0
          ? Number(
              (
                ((cumElapsedUnitMins - Math.min(cumRealisticBdMins, cumElapsedUnitMins)) /
                  cumElapsedUnitMins) *
                100
              ).toFixed(1)
            )
          : 100;
      const conservativeCumulativePaPct =
        cumElapsedUnitMins > 0
          ? Number(
              (
                ((cumElapsedUnitMins - Math.min(cumConservativeBdMins, cumElapsedUnitMins)) /
                  cumElapsedUnitMins) *
                100
              ).toFixed(1)
            )
          : 100;

      trajectory.push({
        dayNumber: d,
        dateStr: dStr,
        dayLabel: String(d).padStart(2, '0'),
        isFuture: false,
        isToday,
        dailyPaPct,
        cumulativePaPct,
        conservativeCumulativePaPct,
        bdMinutes: dayBdMins,
      });
    } else {
      const dayUnitMins = totalFleetCount * 1440;
      // Blend active BD tail overlapping this future day if any + baseline daily BD load
      const tailBdMins = computeMergedBdMinutesInWindow(futurePredictedIntervalsByUnit, dStartMs, dEndMs);
      const baselineRealBd = Math.round(dayUnitMins * (1 - realisticFutureDailyPa / 100));
      const dayRealBdMins = Math.min(dayUnitMins, Math.max(tailBdMins, baselineRealBd));
      const dayOptBdMins = Math.round(dayUnitMins * (1 - optimisticFutureDailyPa / 100));
      const dayConsBdMins = Math.min(
        dayUnitMins,
        Math.max(tailBdMins, Math.round(dayUnitMins * (1 - conservativeFutureDailyPa / 100)))
      );

      cumElapsedUnitMins += dayUnitMins;
      cumRealisticBdMins += dayRealBdMins;
      cumOptimisticBdMins += dayOptBdMins;
      cumConservativeBdMins += dayConsBdMins;

      const dailyPaPct =
        dayUnitMins > 0
          ? Number((((dayUnitMins - dayRealBdMins) / dayUnitMins) * 100).toFixed(1))
          : 100;
      const cumulativePaPct =
        cumElapsedUnitMins > 0
          ? Number((((cumElapsedUnitMins - cumRealisticBdMins) / cumElapsedUnitMins) * 100).toFixed(1))
          : 100;
      const conservativeCumulativePaPct =
        cumElapsedUnitMins > 0
          ? Number(
              (
                ((cumElapsedUnitMins - cumConservativeBdMins) / cumElapsedUnitMins) *
                100
              ).toFixed(1)
            )
          : 100;

      trajectory.push({
        dayNumber: d,
        dateStr: dStr,
        dayLabel: String(d).padStart(2, '0'),
        isFuture: true,
        isToday: false,
        dailyPaPct,
        cumulativePaPct,
        conservativeCumulativePaPct,
        bdMinutes: dayRealBdMins,
      });
    }
  }

  const lastPt = trajectory[trajectory.length - 1];
  const projectedEomRealisticPct = lastPt?.cumulativePaPct ?? mtdRealizedPaPct;
  const projectedEomConservativePct = lastPt?.conservativeCumulativePaPct ?? mtdRealizedPaPct;
  const projectedEomOptimisticPct =
    cumElapsedUnitMins > 0
      ? Number(
          (
            ((cumElapsedUnitMins - Math.min(cumOptimisticBdMins, cumElapsedUnitMins)) /
              cumElapsedUnitMins) *
            100
          ).toFixed(1)
        )
      : mtdRealizedPaPct;

  // Required Remaining Run-Rate to hit monthly targetPaPct
  const remainingUnitMinutes = Math.max(0, totalMonthUnitMinutes - elapsedUnitMinutes);
  const maxTotalMonthBdMinutes = totalMonthUnitMinutes * (1 - targetPaPct / 100);
  const remainingAllowedBdMinutes = maxTotalMonthBdMinutes - mtdRealizedBdMinutes;

  let requiredRemainingDailyPaPct = targetPaPct;
  let isAchievable = true;
  if (remainingUnitMinutes > 0) {
    requiredRemainingDailyPaPct = Number(
      (((remainingUnitMinutes - remainingAllowedBdMinutes) / remainingUnitMinutes) * 100).toFixed(1)
    );
    if (requiredRemainingDailyPaPct > 100) {
      isAchievable = false;
    }
    requiredRemainingDailyPaPct = Math.max(0, requiredRemainingDailyPaPct);
  } else {
    isAchievable = mtdRealizedPaPct >= targetPaPct;
    requiredRemainingDailyPaPct = mtdRealizedPaPct;
  }

  const maxAvgBdUnitsToHitTarget =
    totalFleetCount > 0
      ? Number(
          Math.max(
            0,
            totalFleetCount * (1 - Math.min(100, requiredRemainingDailyPaPct) / 100)
          ).toFixed(1)
        )
      : 0;

  const targetStatus: MonthlyForecastReport['targetStatus'] = !isAchievable
    ? 'CRITICAL'
    : projectedEomRealisticPct >= targetPaPct
    ? 'ON_TRACK'
    : 'NEED_PUSH';

  const elapsedDaysFloat = Number((elapsedMinutes / 1440).toFixed(1));
  const remainingDaysFloat = Number(Math.max(0, (totalMonthMinutes - elapsedMinutes) / 1440).toFixed(1));

  return {
    generatedAtMs: nowMs,
    opShiftDate,
    fleetScope,
    totalFleetCount,
    currentRunningCount,
    currentBdCount,
    livePaPct,
    targetPaPct,
    activeShiftId,
    shiftForecasts,
    hourlyCurve,
    monthlyForecast: {
      monthLabel,
      totalDaysInMonth,
      elapsedDaysFloat,
      remainingDaysFloat,
      elapsedUnitMinutes,
      totalMonthUnitMinutes,
      mtdRealizedPaPct,
      recent7dAvgPaPct,
      projectedEomOptimisticPct,
      projectedEomRealisticPct,
      projectedEomConservativePct,
      requiredRemainingDailyPaPct,
      maxAvgBdUnitsToHitTarget,
      isAchievable,
      targetStatus,
      trajectory,
    },
    unitPredictions,
    historicalSummary: mttr.summary,
    simulationActiveCount: Object.keys(simulations).length,
  };
}
