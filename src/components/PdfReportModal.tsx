import { useEffect, useMemo, useRef, useState } from 'react';
import { Calendar, Clock, FileText, ImageDown, Printer, X } from 'lucide-react';
import { exportReportAsPagedPngs } from '../utils/pngReportExporter';
import {
  BD_STATUS_CATALOG,
  BD_STATUS_LABELS,
  PART_STATUS_LABELS,
  formatBdStatus,
} from '../data/initialUnits';
import {
  BreakdownRecord,
  FleetGroup,
  FleetUnit,
  HourlySlotOverride,
  RfuHistoryRecord,
} from '../types/fleet';
import {
  computeBdTimeSplit,
  computeEtrStatus,
  computeRfuTimeSplit,
  formatDurationId,
  formatMrNumbers,
  formatReadableDateId,
  getCurrentDateYYYYMMDD,
  getCurrentTimeHHMM,
  getNonEmptyPartLines,
  normalizeMrList,
  parseDateTimeToMs,
} from '../utils/fleetUtils';
import { buildHistoricalTimeline } from '../utils/historicalBdUtils';
import { buildHourlyShiftRows, getCurrentOperationalShiftDate } from '../utils/hourlyShiftUtils';

export interface FilteredRfuReportScope {
  records: RfuHistoryRecord[];
  totalCount: number;
  isFiltered: boolean;
  filterSummary: string;
}

interface PdfReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  runningUnits: FleetUnit[];
  bdRecords: BreakdownRecord[];
  rfuHistory: RfuHistoryRecord[];
  hourlyOverrides: Record<string, HourlySlotOverride>;
  totalFleetCount: number;
  targetPaPct: number;
  defaultShiftDate?: string;
  preparedByName?: string;
  defaultMode?: PdfReportMode;
  filteredRfuScope?: FilteredRfuReportScope | null;
}

export type PdfReportMode = 'HOURLY' | 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'WAITING_PART' | 'RFU_FILTERED';
type WaitPartFilter = 'ALL' | 'B1_ONLY' | 'WAIT_PO_PR' | 'READY_STOCK';

const MODE_LABELS: Record<PdfReportMode, string> = {
  RFU_FILTERED: 'RFU Terfilter',
  HOURLY: 'Per Jam',
  DAILY: 'Per Hari',
  WEEKLY: 'Per 7 Hari',
  MONTHLY: 'Per Bulan',
  WAITING_PART: 'Waiting Part',
};

const WAIT_PART_FILTER_LABELS: Record<WaitPartFilter, string> = {
  ALL: 'Semua Terkait Part / MR',
  B1_ONLY: 'Khusus Status B1 (Waiting Part)',
  WAIT_PO_PR: 'Ada Status Wait PO / PR',
  READY_STOCK: 'Ada Part Ready / Stock',
};

const DOCUMENT_TITLES: Record<PdfReportMode, string> = {
  RFU_FILTERED: 'LAPORAN RIWAYAT UNIT READY FOR USE (RFU)',
  HOURLY: 'LAPORAN MONITORING PA & STATUS UNIT PER JAM (SHIFT 1 & 2)',
  DAILY: 'LAPORAN HARIAN STATUS UNIT BREAKDOWN & RIWAYAT RFU',
  WEEKLY: 'LAPORAN MINGGUAN (7 HARI) KINERJA ARMADA, BD & RFU',
  MONTHLY: 'LAPORAN BULANAN KINERJA ARMADA, BREAKDOWN & RIWAYAT RFU',
  WAITING_PART: 'LAPORAN KHUSUS UNIT WAITING PART (MR · PR / PO · STATUS)',
};

function addDaysYYYYMMDD(dateStr: string, deltaDays: number): string {
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) return dateStr;
  const dt = new Date(parts[0], parts[1] - 1, parts[2] + deltaDays);
  const yy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function formatMonthLabelId(yyyyMm: string): string {
  const [y, m] = yyyyMm.split('-').map(Number);
  if (!y || !m) return yyyyMm;
  const dt = new Date(y, m - 1, 1);
  return dt.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });
}

function getMonthDatesInfo(yyyyMm: string): {
  startDate: string;
  endDate: string;
  daysInMonth: number;
} {
  const [y, m] = yyyyMm.split('-').map(Number);
  const year = Number.isFinite(y) && y > 1990 ? y : new Date().getFullYear();
  const month = Number.isFinite(m) && m >= 1 && m <= 12 ? m : new Date().getMonth() + 1;
  const daysInMonth = new Date(year, month, 0).getDate();
  const mmStr = String(month).padStart(2, '0');
  return {
    startDate: `${year}-${mmStr}-01`,
    endDate: `${year}-${mmStr}-${String(daysInMonth).padStart(2, '0')}`,
    daysInMonth,
  };
}

interface DailyRecapRow {
  date: string;
  shortLabel: string;
  bdInCount: number;
  rfuOutCount: number;
  downtimeHours: number;
  paPct: number;
  source: 'hourly_manual' | 'estimated';
}

export function PdfReportModal({
  isOpen,
  onClose,
  runningUnits,
  bdRecords,
  rfuHistory,
  hourlyOverrides,
  totalFleetCount,
  targetPaPct,
  defaultShiftDate,
  preparedByName = '',
  defaultMode = 'DAILY',
  filteredRfuScope = null,
}: PdfReportModalProps) {
  const todayStr = getCurrentDateYYYYMMDD();
  const currentOperationalShift = defaultShiftDate || getCurrentOperationalShiftDate();

  const [reportMode, setReportMode] = useState<PdfReportMode>(defaultMode);
  const [waitPartFilter, setWaitPartFilter] = useState<WaitPartFilter>('ALL');
  const [selectedShiftDate, setSelectedShiftDate] = useState(currentOperationalShift);
  const [selectedDayDate, setSelectedDayDate] = useState(todayStr);
  const [weeklyEndDate, setWeeklyEndDate] = useState(todayStr);
  const [selectedMonth, setSelectedMonth] = useState(todayStr.slice(0, 7));

  const [includeSummary, setIncludeSummary] = useState(true);
  const [includePeriodDetail, setIncludePeriodDetail] = useState(true);
  const [includeBdList, setIncludeBdList] = useState(true);
  const [includeRfuList, setIncludeRfuList] = useState(true);

  const [groupFilter, setGroupFilter] = useState<'ALL' | FleetGroup>('ALL');
  const [authorName, setAuthorName] = useState(preparedByName);
  const [shiftNote, setShiftNote] = useState('');
  const [exportingPng, setExportingPng] = useState(false);
  const [pngProgress, setPngProgress] = useState<string | null>(null);
  const [pngInfo, setPngInfo] = useState<string | null>(null);
  const [pngError, setPngError] = useState<string | null>(null);
  const printSheetRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      setReportMode(defaultMode);
      if (defaultMode === 'RFU_FILTERED') {
        setGroupFilter('ALL');
      }
      setPngError(null);
      setPngInfo(null);
      setPngProgress(null);
    }
  }, [isOpen, defaultMode]);

  useEffect(() => {
    if (isOpen && preparedByName && !authorName) {
      setAuthorName(preparedByName);
    }
  }, [isOpen, preparedByName, authorName]);

  useEffect(() => {
    if (isOpen && defaultShiftDate) {
      setSelectedShiftDate(defaultShiftDate);
    }
  }, [isOpen, defaultShiftDate]);

  const nowMs = Date.now();
  const nowTimeStr = getCurrentTimeHHMM();
  const readablePrintDate = new Date().toLocaleDateString('id-ID', {
    weekday: 'long',
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });

  // Group-scoped base collections
  const filteredRunning = useMemo(
    () =>
      groupFilter === 'ALL'
        ? runningUnits
        : runningUnits.filter((u) => u.fleetGroup === groupFilter),
    [runningUnits, groupFilter]
  );

  const groupBdAll = useMemo(
    () =>
      groupFilter === 'ALL'
        ? bdRecords
        : bdRecords.filter((b) => b.fleetGroup === groupFilter),
    [bdRecords, groupFilter]
  );

  const groupRfuAll = useMemo(
    () =>
      groupFilter === 'ALL'
        ? rfuHistory
        : rfuHistory.filter((h) => h.fleetGroup === groupFilter),
    [rfuHistory, groupFilter]
  );

  const scopedTotalFleet =
    groupFilter === 'ALL' ? totalFleetCount : filteredRunning.length + groupBdAll.length;

  const livePaPct =
    scopedTotalFleet > 0 ? (filteredRunning.length / scopedTotalFleet) * 100 : 0;

  // Date range resolved for HOURLY / DAILY / WEEKLY / MONTHLY / WAITING_PART
  const periodRange = useMemo(() => {
    if (reportMode === 'RFU_FILTERED') {
      return {
        startDate: todayStr,
        endDate: todayStr,
        displayLabel: filteredRfuScope?.filterSummary || 'Semua Data (Tanpa Filter)',
        includesToday: false,
      };
    }
    if (reportMode === 'WAITING_PART') {
      return {
        startDate: todayStr,
        endDate: todayStr,
        displayLabel: `Posisi Aktif per ${formatReadableDateId(todayStr)}`,
        includesToday: true,
      };
    }
    if (reportMode === 'HOURLY') {
      return {
        startDate: selectedShiftDate,
        endDate: addDaysYYYYMMDD(selectedShiftDate, 1),
        displayLabel: `${formatReadableDateId(selectedShiftDate)} (06:00) s/d ${formatReadableDateId(
          addDaysYYYYMMDD(selectedShiftDate, 1)
        )} (06:00)`,
        includesToday:
          selectedShiftDate === currentOperationalShift || selectedShiftDate === todayStr,
      };
    }
    if (reportMode === 'DAILY') {
      return {
        startDate: selectedDayDate,
        endDate: selectedDayDate,
        displayLabel: formatReadableDateId(selectedDayDate),
        includesToday: selectedDayDate === todayStr,
      };
    }
    if (reportMode === 'WEEKLY') {
      const start = addDaysYYYYMMDD(weeklyEndDate, -6);
      return {
        startDate: start,
        endDate: weeklyEndDate,
        displayLabel: `${formatReadableDateId(start)} s/d ${formatReadableDateId(weeklyEndDate)} (7 Hari)`,
        includesToday: start <= todayStr && weeklyEndDate >= todayStr,
      };
    }
    const monthInfo = getMonthDatesInfo(selectedMonth);
    const cappedEnd =
      selectedMonth === todayStr.slice(0, 7)
        ? todayStr
        : monthInfo.endDate;
    return {
      startDate: monthInfo.startDate,
      endDate: cappedEnd,
      fullMonthEnd: monthInfo.endDate,
      displayLabel: formatMonthLabelId(selectedMonth),
      includesToday: selectedMonth === todayStr.slice(0, 7),
    };
  }, [
    reportMode,
    filteredRfuScope,
    selectedShiftDate,
    selectedDayDate,
    weeklyEndDate,
    selectedMonth,
    currentOperationalShift,
    todayStr,
  ]);

  // 1) HOURLY rows & shift averages
  const hourlyReportData = useMemo(() => {
    const rows = buildHourlyShiftRows({
      shiftDate: selectedShiftDate,
      totalPopulasi: scopedTotalFleet,
      bdRecords: groupBdAll,
      rfuHistory: groupRfuAll,
      overrides: groupFilter === 'ALL' ? hourlyOverrides : {},
      nowMs,
    });

    const activeRows = rows.filter((r) => r.isElapsed || r.isManual);
    const shift1Rows = activeRows.filter((r) => r.slotIndex < 12);
    const shift2Rows = activeRows.filter((r) => r.slotIndex >= 12);

    const avg = (list: typeof activeRows) =>
      list.length > 0 ? list.reduce((s, r) => s + r.paPct, 0) / list.length : null;

    const shiftStartMs = parseDateTimeToMs(selectedShiftDate, '06:00') ?? nowMs;
    const shiftEndMs = shiftStartMs + 24 * 3600 * 1000;

    const shiftRfu = groupRfuAll.filter((h) => {
      const rfuMs = parseDateTimeToMs(h.tanggalRfu, h.jamRfu);
      if (rfuMs === null) return false;
      return rfuMs >= shiftStartMs && rfuMs <= shiftEndMs;
    });

    const shiftBd = groupBdAll.filter((b) => {
      const bdMs = parseDateTimeToMs(b.tanggalBd, b.jamBd);
      if (bdMs === null) return true;
      return bdMs <= shiftEndMs;
    });

    const manualCount = activeRows.filter((r) => r.isManual).length;

    return {
      rows,
      activeCount: activeRows.length,
      manualCount,
      avgShift1: avg(shift1Rows),
      avgShift2: avg(shift2Rows),
      avgCombined: avg(activeRows),
      shiftRfu,
      shiftBd,
    };
  }, [
    selectedShiftDate,
    scopedTotalFleet,
    groupBdAll,
    groupRfuAll,
    groupFilter,
    hourlyOverrides,
    nowMs,
  ]);

  // 2) RFU & BD records scoped to the selected mode
  const scopedRfu = useMemo(() => {
    if (reportMode === 'RFU_FILTERED') {
      const base = filteredRfuScope?.records ?? rfuHistory;
      return groupFilter === 'ALL'
        ? base
        : base.filter((h) => h.fleetGroup === groupFilter);
    }
    if (reportMode === 'HOURLY') {
      return hourlyReportData.shiftRfu;
    }
    return groupRfuAll.filter((h) => {
      const refDate = h.tanggalRfu || h.tanggalBd;
      if (!refDate) return false;
      return refDate >= periodRange.startDate && refDate <= periodRange.endDate;
    });
  }, [
    reportMode,
    filteredRfuScope,
    rfuHistory,
    groupFilter,
    hourlyReportData.shiftRfu,
    groupRfuAll,
    periodRange,
  ]);

  const scopedBd = useMemo(() => {
    if (reportMode === 'RFU_FILTERED') {
      return [];
    }
    if (reportMode === 'HOURLY') {
      return hourlyReportData.shiftBd;
    }
    return groupBdAll.filter((b) => !b.tanggalBd || b.tanggalBd <= periodRange.endDate);
  }, [reportMode, hourlyReportData.shiftBd, groupBdAll, periodRange.endDate]);

  // 2b) Waiting Part dedicated collection & KPI summary
  const waitingPartAll = useMemo(() => {
    const tracked = groupBdAll.filter(
      (rec) =>
        rec.status === 'B1' ||
        getNonEmptyPartLines(rec).length > 0 ||
        Boolean(rec.partNote?.trim())
    );
    return [...tracked].sort((a, b) => {
      if (a.status === 'B1' && b.status !== 'B1') return -1;
      if (b.status === 'B1' && a.status !== 'B1') return 1;
      const splitA = computeBdTimeSplit(a, nowMs);
      const splitB = computeBdTimeSplit(b, nowMs);
      if (splitB.waitingPartMinutes !== splitA.waitingPartMinutes) {
        return splitB.waitingPartMinutes - splitA.waitingPartMinutes;
      }
      return splitB.totalMinutes - splitA.totalMinutes;
    });
  }, [groupBdAll, nowMs]);

  const waitingPartFiltered = useMemo(() => {
    return waitingPartAll.filter((rec) => {
      const lines = getNonEmptyPartLines(rec);
      const hasMr = lines.some((l) => l.mr.trim() !== '');
      if (waitPartFilter === 'B1_ONLY') return rec.status === 'B1';
      if (waitPartFilter === 'WAIT_PO_PR') {
        return (
          lines.some((l) => {
            const s = l.status.toLowerCase();
            return s.includes('wait') || s.includes('menunggu') || s.includes('tunggu');
          }) || (rec.status === 'B1' && !hasMr)
        );
      }
      if (waitPartFilter === 'READY_STOCK') {
        return lines.some((l) => {
          const s = l.status.toLowerCase();
          return s.includes('ready') || s.includes('stock') || s.includes('terpasang');
        });
      }
      return true;
    });
  }, [waitingPartAll, waitPartFilter]);

  const waitingPartSummary = useMemo(() => {
    const totalUnits = waitingPartFiltered.length;
    const b1Count = waitingPartFiltered.filter((r) => r.status === 'B1').length;
    const totalMrLines = waitingPartFiltered.reduce(
      (sum, r) => sum + getNonEmptyPartLines(r).filter((l) => l.mr.trim() !== '').length,
      0
    );
    const totalPartRows = waitingPartFiltered.reduce(
      (sum, r) => sum + getNonEmptyPartLines(r).length,
      0
    );
    const b1MissingMrCount = waitingPartFiltered.filter(
      (r) =>
        r.status === 'B1' &&
        getNonEmptyPartLines(r).every((l) => l.mr.trim() === '')
    ).length;
    const readyUnitCount = waitingPartFiltered.filter((r) =>
      getNonEmptyPartLines(r).some((l) => {
        const s = l.status.toLowerCase();
        return s.includes('ready') || s.includes('stock') || s.includes('terpasang');
      })
    ).length;
    const totalWaitMinutes = waitingPartFiltered.reduce(
      (sum, r) => sum + computeBdTimeSplit(r, nowMs).waitingPartMinutes,
      0
    );
    return {
      totalUnits,
      b1Count,
      totalMrLines,
      totalPartRows,
      b1MissingMrCount,
      readyUnitCount,
      totalWaitMinutes,
    };
  }, [waitingPartFiltered, nowMs]);

  // 3) Daily Recap Rows (used in DAILY, WEEKLY, MONTHLY)
  const dailyRecapRows = useMemo((): DailyRecapRow[] => {
    if (reportMode === 'HOURLY' || reportMode === 'WAITING_PART' || reportMode === 'RFU_FILTERED') {
      return [];
    }

    const overridesByDate = new Map<string, HourlySlotOverride[]>();
    if (groupFilter === 'ALL') {
      for (const ov of Object.values(hourlyOverrides)) {
        if (!ov.shiftDate) continue;
        const list = overridesByDate.get(ov.shiftDate) ?? [];
        list.push(ov);
        overridesByDate.set(ov.shiftDate, list);
      }
    }

    const days: string[] = [];
    let cursor = periodRange.startDate;
    let guard = 0;
    const limitEnd = periodRange.endDate > todayStr ? todayStr : periodRange.endDate;
    while (cursor <= limitEnd && guard < 35) {
      days.push(cursor);
      cursor = addDaysYYYYMMDD(cursor, 1);
      guard += 1;
    }

    const safeFleet = Math.max(1, scopedTotalFleet);

    return days.map((dateStr) => {
      const dayStartMs = parseDateTimeToMs(dateStr, '00:00') ?? nowMs;
      const dayEndMs = Math.min(nowMs, dayStartMs + 24 * 3600 * 1000);
      const elapsedDayHours = Math.max(1, (dayEndMs - dayStartMs) / (3600 * 1000));

      let bdInCount = 0;
      let rfuOutCount = 0;
      let downtimeMs = 0;

      for (const rfu of groupRfuAll) {
        if (rfu.tanggalBd === dateStr) bdInCount += 1;
        if (rfu.tanggalRfu === dateStr) rfuOutCount += 1;
        const sMs = parseDateTimeToMs(rfu.tanggalBd, rfu.jamBd);
        const eMs = parseDateTimeToMs(rfu.tanggalRfu, rfu.jamRfu);
        if (sMs === null || eMs === null) continue;
        const overlapStart = Math.max(dayStartMs, sMs);
        const overlapEnd = Math.min(dayEndMs, eMs);
        if (overlapEnd > overlapStart) {
          downtimeMs += overlapEnd - overlapStart;
        }
      }

      for (const bd of groupBdAll) {
        if (bd.tanggalBd === dateStr) bdInCount += 1;
        const sMs = parseDateTimeToMs(bd.tanggalBd, bd.jamBd);
        if (sMs === null) continue;
        const overlapStart = Math.max(dayStartMs, sMs);
        const overlapEnd = dayEndMs;
        if (overlapEnd > overlapStart) {
          downtimeMs += overlapEnd - overlapStart;
        }
      }

      const downtimeHours = downtimeMs / (3600 * 1000);
      const dayOverrides = overridesByDate.get(dateStr) ?? [];

      let paPct: number;
      let source: DailyRecapRow['source'] = 'estimated';

      if (dayOverrides.length > 0) {
        const sumPa = dayOverrides.reduce((acc, ov) => {
          const pop = Math.max(1, ov.totalPopulasi);
          const run = Math.max(0, pop - Math.min(pop, ov.bdCount));
          return acc + (run / pop) * 100;
        }, 0);
        paPct = sumPa / dayOverrides.length;
        source = 'hourly_manual';
      } else {
        const maxFleetHours = safeFleet * elapsedDayHours;
        paPct = Math.max(0, Math.min(100, ((maxFleetHours - downtimeHours) / maxFleetHours) * 100));
      }

      return {
        date: dateStr,
        shortLabel: formatReadableDateId(dateStr).slice(0, 5),
        bdInCount,
        rfuOutCount,
        downtimeHours,
        paPct,
        source,
      };
    });
  }, [
    reportMode,
    groupFilter,
    hourlyOverrides,
    periodRange.startDate,
    periodRange.endDate,
    todayStr,
    scopedTotalFleet,
    groupRfuAll,
    groupBdAll,
    nowMs,
  ]);

  // 4) Period KPI, Time Split (Active Repair vs Waiting Part), Scheduled vs Unscheduled, Repeat BD, Bad Actors & Pareto
  const periodMetrics = useMemo(() => {
    let totalDowntimeMinutes = 0;
    let totalActiveRepairMinutes = 0;
    let totalWaitingPartMinutes = 0;
    let scheduledCount = 0;
    let unscheduledCount = 0;
    const rfuDurations: number[] = [];

    for (const rfu of scopedRfu) {
      const split = computeRfuTimeSplit(rfu);
      rfuDurations.push(split.totalMinutes);
      totalDowntimeMinutes += split.totalMinutes;
      totalActiveRepairMinutes += split.activeRepairMinutes;
      totalWaitingPartMinutes += split.waitingPartMinutes;
      if (rfu.lastStatus === 'BS') scheduledCount += 1;
      else unscheduledCount += 1;
    }

    let activeWaitingNowCount = 0;
    let overdueEtrCount = 0;
    let agingOver6hCount = 0;

    if (periodRange.includesToday || reportMode === 'HOURLY') {
      for (const bd of scopedBd) {
        const split = computeBdTimeSplit(bd, nowMs);
        totalDowntimeMinutes += split.totalMinutes;
        totalActiveRepairMinutes += split.activeRepairMinutes;
        totalWaitingPartMinutes += split.waitingPartMinutes;
        if (split.isWaitingNow) activeWaitingNowCount += 1;
        if (split.totalMinutes >= 360) agingOver6hCount += 1;
        if (bd.status === 'BS') scheduledCount += 1;
        else unscheduledCount += 1;

        if (bd.etr?.trim()) {
          const etrEval = computeEtrStatus(bd.tanggalBd, bd.jamBd, bd.etr, nowMs);
          if (etrEval?.isOverdue) overdueEtrCount += 1;
        }
      }
    }

    const avgMttrMinutes =
      rfuDurations.length > 0
        ? Math.round(rfuDurations.reduce((s, v) => s + v, 0) / rfuDurations.length)
        : null;

    const avgPeriodPaPct =
      reportMode === 'HOURLY'
        ? hourlyReportData.avgCombined
        : dailyRecapRows.length > 0
        ? dailyRecapRows.reduce((s, d) => s + d.paPct, 0) / dailyRecapRows.length
        : null;

    // Repeat BD (<= 72h) within period
    const timeline = buildHistoricalTimeline(
      periodRange.includesToday || reportMode === 'HOURLY' ? scopedBd : [],
      groupRfuAll,
      nowMs
    );
    const periodEvents = timeline.filter((ev) => {
      if (ev.isActiveBd) return true;
      const ref = ev.tanggalRfu || ev.tanggalBd;
      return ref >= periodRange.startDate && ref <= periodRange.endDate;
    });
    const repeatEventsCount = periodEvents.filter((ev) => ev.isRepeatBd).length;
    const sameCompRepeatCount = periodEvents.filter((ev) => ev.isSameComponentRepeat).length;

    // Bad Actors (Top 5)
    const unitMap = new Map<
      string,
      {
        unitCode: string;
        fleetGroup: FleetGroup;
        bdCount: number;
        activeCount: number;
        totalMinutes: number;
      }
    >();
    for (const rfu of scopedRfu) {
      const split = computeRfuTimeSplit(rfu);
      const prev = unitMap.get(rfu.unitCode) ?? {
        unitCode: rfu.unitCode,
        fleetGroup: rfu.fleetGroup,
        bdCount: 0,
        activeCount: 0,
        totalMinutes: 0,
      };
      prev.bdCount += 1;
      prev.totalMinutes += split.totalMinutes;
      unitMap.set(rfu.unitCode, prev);
    }
    if (periodRange.includesToday || reportMode === 'HOURLY') {
      for (const bd of scopedBd) {
        const split = computeBdTimeSplit(bd, nowMs);
        const prev = unitMap.get(bd.unitCode) ?? {
          unitCode: bd.unitCode,
          fleetGroup: bd.fleetGroup,
          bdCount: 0,
          activeCount: 0,
          totalMinutes: 0,
        };
        prev.bdCount += 1;
        prev.activeCount += 1;
        prev.totalMinutes += split.totalMinutes;
        unitMap.set(bd.unitCode, prev);
      }
    }
    const badActors = Array.from(unitMap.values())
      .sort((a, b) => (b.bdCount !== a.bdCount ? b.bdCount - a.bdCount : b.totalMinutes - a.totalMinutes))
      .slice(0, 5);

    // Pareto Komponen (Top 5 from scopedRfu)
    const compMap = new Map<string, { count: number; totalMinutes: number }>();
    let categorizedCount = 0;
    for (const rfu of scopedRfu) {
      const comp = (rfu.komponen ?? '').trim();
      if (!comp) continue;
      categorizedCount += 1;
      const split = computeRfuTimeSplit(rfu);
      const prev = compMap.get(comp) ?? { count: 0, totalMinutes: 0 };
      prev.count += 1;
      prev.totalMinutes += split.totalMinutes;
      compMap.set(comp, prev);
    }
    const paretoComponents = Array.from(compMap.entries())
      .map(([komponen, v]) => ({
        komponen,
        count: v.count,
        totalMinutes: v.totalMinutes,
        sharePct: categorizedCount > 0 ? (v.count / categorizedCount) * 100 : 0,
      }))
      .sort((a, b) => (b.count !== a.count ? b.count - a.count : b.totalMinutes - a.totalMinutes))
      .slice(0, 5);

    const repairPct =
      totalDowntimeMinutes > 0
        ? Math.round((totalActiveRepairMinutes / totalDowntimeMinutes) * 100)
        : 0;
    const waitingPct =
      totalDowntimeMinutes > 0 ? Math.max(0, 100 - repairPct) : 0;

    return {
      totalDowntimeMinutes,
      totalActiveRepairMinutes,
      totalWaitingPartMinutes,
      repairPct,
      waitingPct,
      scheduledCount,
      unscheduledCount,
      activeWaitingNowCount,
      overdueEtrCount,
      agingOver6hCount,
      avgMttrMinutes,
      avgPeriodPaPct,
      repeatEventsCount,
      sameCompRepeatCount,
      badActors,
      paretoComponents,
    };
  }, [
    scopedRfu,
    scopedBd,
    groupRfuAll,
    periodRange,
    reportMode,
    hourlyReportData.avgCombined,
    dailyRecapRows,
    nowMs,
  ]);

  const groupRows = useMemo(() => {
    const groups: FleetGroup[] =
      groupFilter === 'ALL' ? ['PMSC', 'PMVV', 'LAINNYA'] : [groupFilter];
    return groups
      .map((grp) => {
        const run = runningUnits.filter((u) => u.fleetGroup === grp).length;
        const bd = bdRecords.filter((b) => b.fleetGroup === grp).length;
        const total = run + bd;
        const pa = total > 0 ? ((run / total) * 100).toFixed(1) : '0.0';
        return { grp, run, bd, total, pa };
      })
      .filter((g) => g.total > 0);
  }, [runningUnits, bdRecords, groupFilter]);

  const activeStatusBreakdown = useMemo(
    () =>
      BD_STATUS_CATALOG.map((meta) => {
        const items = scopedBd.filter((b) => b.status === meta.code);
        return {
          code: meta.code,
          label: meta.label,
          count: items.length,
          units: items.map((i) => i.unitCode),
        };
      }).filter((row) => row.count > 0),
    [scopedBd]
  );

  if (!isOpen) return null;

  const isWaitingPartMode = reportMode === 'WAITING_PART';
  const isRfuOnlyMode = reportMode === 'RFU_FILTERED';
  const hasDetailSection =
    reportMode === 'HOURLY' || reportMode === 'WEEKLY' || reportMode === 'MONTHLY';
  const nothingSelected = isWaitingPartMode
    ? !includeSummary && !includeBdList
    : isRfuOnlyMode
    ? !includeSummary && !includeRfuList
    : !includeSummary &&
      !(hasDetailSection && includePeriodDetail) &&
      !includeBdList &&
      !includeRfuList;

  // Dynamic section numbering
  let secIdx = 0;
  const secNumSummary = includeSummary ? ++secIdx : 0;
  const secNumDetail =
    !isWaitingPartMode && !isRfuOnlyMode && hasDetailSection && includePeriodDetail ? ++secIdx : 0;
  const secNumBd = !isRfuOnlyMode && includeBdList ? ++secIdx : 0;
  const secNumRfu = !isWaitingPartMode && includeRfuList ? ++secIdx : 0;

  const handleTriggerPrint = () => {
    window.print();
  };

  const handleExportPng = async () => {
    const node = printSheetRef.current;
    if (!node || exportingPng || nothingSelected) return;
    setPngError(null);
    setPngInfo(null);
    setPngProgress(null);
    setExportingPng(true);
    try {
      const dateStamp = getCurrentDateYYYYMMDD();
      const timeStamp = getCurrentTimeHHMM().replace(':', '');
      const modeSlug =
        reportMode === 'RFU_FILTERED'
          ? filteredRfuScope?.isFiltered
            ? 'Riwayat_RFU_Terfilter'
            : 'Riwayat_RFU'
          : reportMode === 'WAITING_PART'
          ? 'Waiting_Part'
          : reportMode === 'HOURLY'
          ? 'Per_Jam'
          : reportMode === 'DAILY'
          ? 'Harian'
          : reportMode === 'WEEKLY'
          ? '7_Hari'
          : 'Bulanan';

      const scopeSummary = isRfuOnlyMode
        ? `Filter: ${periodRange.displayLabel} · ${scopedRfu.length} dari ${
            filteredRfuScope?.totalCount ?? rfuHistory.length
          } catatan`
        : `${isWaitingPartMode ? 'Status Data' : 'Periode'}: ${
            periodRange.displayLabel
          } · Cakupan: ${
            groupFilter === 'ALL' ? 'Seluruh Armada (PMSC & PMVV)' : `Grup ${groupFilter}`
          }`;

      const result = await exportReportAsPagedPngs({
        sourceElement: node,
        documentTitle:
          isRfuOnlyMode && filteredRfuScope?.isFiltered
            ? `${DOCUMENT_TITLES[reportMode]} (HASIL FILTER)`
            : DOCUMENT_TITLES[reportMode],
        periodSummaryText: scopeSummary,
        fileBaseName: `Laporan_${modeSlug}_IP_Hauling_${dateStamp}_${timeStamp}`,
        pixelRatio: 2,
        onProgress: (current, total) => {
          setPngProgress(`Hal ${current}/${total}`);
        },
      });

      if (result.pageCount > 1) {
        setPngInfo(
          `Berhasil mengunduh ${result.pageCount} gambar PNG (Hal. 1–${result.pageCount}) proporsional A4 agar tajam di WhatsApp.`
        );
      } else {
        setPngInfo('Berhasil mengunduh 1 gambar PNG proporsional A4.');
      }
    } catch (err) {
      setPngError(
        err instanceof Error
          ? `Gagal menyimpan gambar PNG: ${err.message}`
          : 'Gagal menyimpan gambar PNG.'
      );
    } finally {
      setExportingPng(false);
      setPngProgress(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 dark:bg-slate-950/80 backdrop-blur-[1px] flex items-center justify-center p-2 sm:p-4 print-modal-root"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pdf-report-modal-title"
    >
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg shadow-2xl w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden print-sheet-wrapper">
        {/* Non-Print Configuration Header & Toolbar */}
        <div className="no-print px-4 sm:px-5 py-3.5 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 space-y-3 shrink-0">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-md bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300 flex items-center justify-center shrink-0 mt-0.5">
                <FileText className="w-4 h-4" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <h2
                  id="pdf-report-modal-title"
                  className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100"
                >
                  Unduh Laporan PDF &amp; PNG (Berkala &amp; Khusus Waiting Part)
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Pilih jenis laporan berkala atau{' '}
                  <strong className="text-red-700 dark:text-red-400">Waiting Part</strong>, lalu klik{' '}
                  <strong className="text-slate-700 dark:text-slate-200">Simpan PNG</strong> atau{' '}
                  <strong className="text-slate-700 dark:text-slate-200">Cetak / Simpan PDF</strong> untuk dibagikan via WhatsApp atau Email.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup modal laporan PDF"
              className="p-1.5 text-slate-400 dark:text-slate-500 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-700 rounded-md cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          {/* Row 1: 5 Report Modes + Period/Filter Picker + Group Filter */}
          <div className="pt-2 border-t border-slate-200/80 dark:border-slate-700/80 grid grid-cols-1 lg:grid-cols-12 gap-2.5 text-xs">
            <div className="lg:col-span-5 space-y-1">
              <span className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                JENIS LAPORAN PDF
              </span>
              <div className="inline-flex flex-wrap items-center p-0.5 bg-slate-200/80 dark:bg-slate-800 border border-transparent dark:border-slate-700 rounded-md w-full sm:w-auto">
                {(
                  (filteredRfuScope
                    ? ['RFU_FILTERED', 'HOURLY', 'DAILY', 'WEEKLY', 'MONTHLY', 'WAITING_PART']
                    : ['HOURLY', 'DAILY', 'WEEKLY', 'MONTHLY', 'WAITING_PART']) as PdfReportMode[]
                ).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setReportMode(mode)}
                    className={`flex-1 sm:flex-initial min-h-[34px] sm:min-h-0 px-2.5 py-1.5 text-[11px] font-medium rounded cursor-pointer whitespace-nowrap transition-colors ${
                      reportMode === mode
                        ? mode === 'WAITING_PART'
                          ? 'bg-white dark:bg-slate-900 text-red-700 dark:text-red-400 shadow-xs font-semibold'
                          : mode === 'RFU_FILTERED'
                          ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-xs font-semibold'
                          : 'bg-white dark:bg-slate-900 text-blue-800 dark:text-blue-300 shadow-xs font-semibold'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    {MODE_LABELS[mode]}
                  </button>
                ))}
              </div>
            </div>

            <div className="lg:col-span-4 space-y-1">
              <span className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                {reportMode === 'RFU_FILTERED'
                  ? 'FILTER RIWAYAT RFU AKTIF'
                  : reportMode === 'WAITING_PART'
                  ? 'FILTER STATUS WAITING PART & GRUP'
                  : reportMode === 'HOURLY'
                  ? 'TANGGAL SHIFT (06:00 – 06:00)'
                  : reportMode === 'DAILY'
                  ? 'PILIH TANGGAL LAPORAN'
                  : reportMode === 'WEEKLY'
                  ? 'TANGGAL AKHIR (RENTANG 7 HARI)'
                  : 'PILIH BULAN LAPORAN'}
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                {reportMode === 'RFU_FILTERED' && (
                  <span
                    className="px-2 py-1 text-[11px] bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 rounded text-emerald-900 dark:text-emerald-200 max-w-[230px] truncate"
                    title={periodRange.displayLabel}
                  >
                    {scopedRfu.length}/{filteredRfuScope?.totalCount ?? rfuHistory.length} catatan ·{' '}
                    {periodRange.displayLabel}
                  </span>
                )}
                {reportMode === 'WAITING_PART' && (
                  <select
                    aria-label="Filter unit waiting part untuk PDF"
                    value={waitPartFilter}
                    onChange={(e) => setWaitPartFilter(e.target.value as WaitPartFilter)}
                    className="px-2 py-1.5 text-[11px] font-medium bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-red-600"
                  >
                    {(Object.keys(WAIT_PART_FILTER_LABELS) as WaitPartFilter[]).map((key) => (
                      <option
                        key={key}
                        value={key}
                        className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                      >
                        {WAIT_PART_FILTER_LABELS[key]}
                      </option>
                    ))}
                  </select>
                )}

                {reportMode === 'HOURLY' && (
                  <div className="inline-flex items-center gap-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded px-2 py-1">
                    <Clock className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 shrink-0" aria-hidden="true" />
                    <input
                      type="date"
                      value={selectedShiftDate}
                      onChange={(e) => setSelectedShiftDate(e.target.value || currentOperationalShift)}
                      aria-label="Tanggal shift laporan per jam"
                      className="text-[11px] font-mono text-slate-800 dark:text-slate-100 bg-transparent focus:outline-none dark:[color-scheme:dark]"
                    />
                  </div>
                )}

                {reportMode === 'DAILY' && (
                  <div className="inline-flex items-center gap-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded px-2 py-1">
                    <Calendar className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 shrink-0" aria-hidden="true" />
                    <input
                      type="date"
                      value={selectedDayDate}
                      onChange={(e) => setSelectedDayDate(e.target.value || todayStr)}
                      aria-label="Tanggal laporan harian"
                      className="text-[11px] font-mono text-slate-800 dark:text-slate-100 bg-transparent focus:outline-none dark:[color-scheme:dark]"
                    />
                  </div>
                )}

                {reportMode === 'WEEKLY' && (
                  <div className="inline-flex items-center gap-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded px-2 py-1">
                    <Calendar className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 shrink-0" aria-hidden="true" />
                    <input
                      type="date"
                      value={weeklyEndDate}
                      onChange={(e) => setWeeklyEndDate(e.target.value || todayStr)}
                      aria-label="Tanggal akhir laporan 7 hari"
                      className="text-[11px] font-mono text-slate-800 dark:text-slate-100 bg-transparent focus:outline-none dark:[color-scheme:dark]"
                    />
                  </div>
                )}

                {reportMode === 'MONTHLY' && (
                  <div className="inline-flex items-center gap-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded px-2 py-1">
                    <Calendar className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 shrink-0" aria-hidden="true" />
                    <input
                      type="month"
                      value={selectedMonth}
                      onChange={(e) => setSelectedMonth(e.target.value || todayStr.slice(0, 7))}
                      aria-label="Bulan laporan bulanan"
                      className="text-[11px] font-mono text-slate-800 dark:text-slate-100 bg-transparent focus:outline-none dark:[color-scheme:dark]"
                    />
                  </div>
                )}

                <select
                  aria-label="Filter grup armada untuk PDF"
                  value={groupFilter}
                  onChange={(e) => setGroupFilter(e.target.value as 'ALL' | FleetGroup)}
                  className="px-2 py-1.5 text-[11px] font-medium bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  <option value="ALL" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">Semua Grup</option>
                  <option value="PMSC" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">PMSC</option>
                  <option value="PMVV" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">PMVV</option>
                  <option value="LAINNYA" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">LAINNYA</option>
                </select>
              </div>
            </div>

            <div className="lg:col-span-3 space-y-1">
              <span className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                PENYUSUN &amp; CATATAN
              </span>
              <div className="grid grid-cols-2 gap-1.5">
                <input
                  type="text"
                  value={authorName}
                  onChange={(e) => setAuthorName(e.target.value)}
                  placeholder="Disusun oleh..."
                  aria-label="Disusun oleh"
                  className="px-2 py-1.5 text-[11px] bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded text-slate-800 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
                <input
                  type="text"
                  value={shiftNote}
                  onChange={(e) => setShiftNote(e.target.value)}
                  placeholder="Catatan shift/catatan..."
                  aria-label="Catatan shift"
                  className="px-2 py-1.5 text-[11px] bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded text-slate-800 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>
          </div>

          {/* Row 2: Sections included */}
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 mr-1">
              ISI LAPORAN:
            </span>

            <label className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded cursor-pointer select-none">
              <input
                type="checkbox"
                checked={includeSummary}
                onChange={(e) => setIncludeSummary(e.target.checked)}
                className="rounded border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-blue-700 focus:ring-blue-600"
              />
              <span className="font-medium text-slate-800 dark:text-slate-200">
                {isWaitingPartMode ? 'Ringkasan & KPI Waiting Part' : 'Ringkasan & KPI'}
              </span>
            </label>

            {!isWaitingPartMode && hasDetailSection && (
              <label className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={includePeriodDetail}
                  onChange={(e) => setIncludePeriodDetail(e.target.checked)}
                  className="rounded border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-blue-700 focus:ring-blue-600"
                />
                <span className="font-medium text-slate-800 dark:text-slate-200">
                  {reportMode === 'HOURLY'
                    ? 'Tabel PA Per Jam (25 Slot)'
                    : 'Rekap Harian & Top Masalah'}
                </span>
              </label>
            )}

            {!isRfuOnlyMode && (
              <label className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={includeBdList}
                  onChange={(e) => setIncludeBdList(e.target.checked)}
                  className="rounded border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-blue-700 focus:ring-blue-600"
                />
                <span className="font-medium text-slate-800 dark:text-slate-200">
                  {isWaitingPartMode
                    ? `Tabel MR · PR/PO · Status (${waitingPartFiltered.length} Unit)`
                    : `Unit BD Aktif (${scopedBd.length})`}
                </span>
              </label>
            )}

            {!isWaitingPartMode && (
              <label className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={includeRfuList}
                  onChange={(e) => setIncludeRfuList(e.target.checked)}
                  className="rounded border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-blue-700 focus:ring-blue-600"
                />
                <span className="font-medium text-slate-800 dark:text-slate-200">
                  Riwayat RFU ({scopedRfu.length})
                </span>
              </label>
            )}
          </div>
        </div>

        {/* Scrollable Preview Area (Becomes Full Unbounded Print Document on Print) */}
        <div className="flex-1 overflow-y-auto ops-scroll bg-slate-100/80 dark:bg-slate-950/80 p-3 sm:p-6 print-sheet-wrapper">
          {nothingSelected ? (
            <div className="no-print max-w-md mx-auto my-12 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 text-center space-y-2">
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Belum ada bagian laporan yang dipilih
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Centang minimal satu bagian di toolbar atas untuk melihat pratinjau PDF.
              </p>
            </div>
          ) : (
            <div
              id="pdf-print-sheet"
              ref={printSheetRef}
              className="max-w-[820px] mx-auto bg-white border border-slate-200 rounded-md shadow-xs p-5 sm:p-8 text-slate-900 space-y-5 print-sheet-wrapper"
            >
              {/* Formal Document Letterhead */}
              <header
                data-png-letterhead
                className="border-b-2 border-slate-900 pb-3.5 flex flex-col sm:flex-row sm:items-end justify-between gap-3 print-avoid-break"
              >
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-blue-800">
                    PT KARUNIA ARMADA INDONESIA · IP HAULING
                  </p>
                  <h1 className="text-base sm:text-lg font-bold tracking-tight text-slate-900 mt-0.5">
                    {isRfuOnlyMode && filteredRfuScope?.isFiltered
                      ? `${DOCUMENT_TITLES[reportMode]} — HASIL FILTER`
                      : DOCUMENT_TITLES[reportMode]}
                  </h1>
                  <p className="text-[11px] text-slate-600 mt-0.5">
                    {isRfuOnlyMode ? (
                      <>
                        Filter Aktif:{' '}
                        <strong className="text-slate-900">{periodRange.displayLabel}</strong>
                        {' · '}Data Tercetak:{' '}
                        <strong className="text-emerald-700">
                          {scopedRfu.length} dari {filteredRfuScope?.totalCount ?? rfuHistory.length} catatan
                        </strong>
                        {groupFilter !== 'ALL' && (
                          <>
                            {' · '}Grup:{' '}
                            <strong className="text-slate-900">{groupFilter}</strong>
                          </>
                        )}
                      </>
                    ) : (
                      <>
                        {isWaitingPartMode ? 'Status Data:' : 'Periode:'}{' '}
                        <strong className="text-slate-900">{periodRange.displayLabel}</strong>
                        {' · '}Cakupan:{' '}
                        <strong className="text-slate-900">
                          {groupFilter === 'ALL' ? 'Seluruh Armada (PMSC & PMVV)' : `Grup ${groupFilter}`}
                        </strong>
                        {isWaitingPartMode && waitPartFilter !== 'ALL' && (
                          <>
                            {' · '}Filter:{' '}
                            <strong className="text-red-700">
                              {WAIT_PART_FILTER_LABELS[waitPartFilter]}
                            </strong>
                          </>
                        )}
                      </>
                    )}
                  </p>
                </div>

                <div
                  data-png-letterhead-meta
                  className="text-[11px] text-slate-600 sm:text-right space-y-0.5 font-mono tabular-nums shrink-0"
                >
                  <div>
                    <span className="font-sans text-slate-500">Tanggal Cetak: </span>
                    <span className="font-semibold text-slate-900">{readablePrintDate}</span>
                  </div>
                  <div>
                    <span className="font-sans text-slate-500">Pukul: </span>
                    <span className="font-semibold text-slate-900">{nowTimeStr}</span>
                    <span className="font-sans text-slate-400"> · </span>
                    {isWaitingPartMode ? (
                      <>
                        <span className="font-sans text-slate-500">Unit B1: </span>
                        <span className="font-semibold text-red-700">
                          {waitingPartSummary.b1Count} Unit
                        </span>
                      </>
                    ) : (
                      <>
                        <span className="font-sans text-slate-500">Target PA: </span>
                        <span className="font-semibold text-slate-900">{targetPaPct.toFixed(1)}%</span>
                      </>
                    )}
                  </div>
                  {authorName.trim() && (
                    <div className="font-sans">
                      <span className="text-slate-500">Disusun oleh: </span>
                      <span className="font-semibold text-slate-900">{authorName.trim()}</span>
                    </div>
                  )}
                </div>
              </header>

              {shiftNote.trim() && (
                <div className="px-3 py-2 bg-slate-50 border border-slate-200 rounded text-[11px] text-slate-700 print-avoid-break">
                  <span className="font-semibold text-slate-900">Catatan Shift / Manajemen: </span>
                  <span>{shiftNote.trim()}</span>
                </div>
              )}

              {/* Section: Summary & KPI */}
              {includeSummary && (
                <section data-png-section className="space-y-3 print-avoid-break">
                  <h2
                    data-png-section-header
                    className={`text-xs font-bold uppercase tracking-wider text-slate-800 border-l-3 pl-2 ${
                      isWaitingPartMode
                        ? 'border-red-700'
                        : isRfuOnlyMode
                        ? 'border-emerald-600'
                        : 'border-blue-700'
                    }`}
                  >
                    {isWaitingPartMode
                      ? `${secNumSummary}. Ringkasan Unit Waiting Part & Pengadaan Sparepart`
                      : isRfuOnlyMode
                      ? `${secNumSummary}. Ringkasan Riwayat RFU (${
                          filteredRfuScope?.isFiltered ? 'Hasil Filter' : 'Seluruh Data'
                        })`
                      : `${secNumSummary}. Ringkasan Kinerja & Ketersediaan Armada (${MODE_LABELS[reportMode]})`}
                  </h2>

                  {isRfuOnlyMode ? (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                      <div className="p-2.5 border border-slate-200 rounded bg-slate-50/70">
                        <span className="block text-[10px] font-semibold uppercase text-slate-500">
                          Catatan RFU Tercetak
                        </span>
                        <span className="block text-base font-bold font-mono tabular-nums text-emerald-700 mt-0.5">
                          {scopedRfu.length} Catatan
                        </span>
                        <span className="block text-[10px] text-slate-500 mt-0.5 tabular-nums">
                          dari total {filteredRfuScope?.totalCount ?? rfuHistory.length} riwayat
                        </span>
                      </div>

                      <div className="p-2.5 border border-slate-200 rounded bg-slate-50/70">
                        <span className="block text-[10px] font-semibold uppercase text-slate-500">
                          Total Downtime &amp; MTTR
                        </span>
                        <span className="block text-base font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                          {formatDurationId(periodMetrics.totalDowntimeMinutes)}
                        </span>
                        <span className="block text-[10px] text-slate-500 mt-0.5 tabular-nums">
                          MTTR rata-rata: {formatDurationId(periodMetrics.avgMttrMinutes)}
                        </span>
                      </div>

                      <div className="p-2.5 border border-slate-200 rounded bg-slate-50/70">
                        <span className="block text-[10px] font-semibold uppercase text-slate-500">
                          Kerja Mekanik vs Part
                        </span>
                        <span className="block text-sm font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                          {formatDurationId(periodMetrics.totalActiveRepairMinutes)}{' '}
                          <span className="text-slate-400 font-normal">/</span>{' '}
                          <span className="text-amber-700">
                            {formatDurationId(periodMetrics.totalWaitingPartMinutes)}
                          </span>
                        </span>
                        <span className="block text-[10px] text-slate-500 mt-0.5 tabular-nums">
                          Mekanik {periodMetrics.repairPct}% · Tunggu Part {periodMetrics.waitingPct}%
                        </span>
                      </div>

                      <div className="p-2.5 border border-slate-200 rounded bg-slate-50/70">
                        <span className="block text-[10px] font-semibold uppercase text-slate-500">
                          Klasifikasi &amp; Komponen
                        </span>
                        <span className="block text-sm font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                          BS: {periodMetrics.scheduledCount} · Unsched: {periodMetrics.unscheduledCount}
                        </span>
                        <span className="block text-[10px] text-slate-500 mt-0.5 truncate">
                          Top: {periodMetrics.paretoComponents[0]?.komponen ?? '—'}
                        </span>
                      </div>
                    </div>
                  ) : isWaitingPartMode ? (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                      <div className="p-2.5 border border-slate-200 rounded bg-slate-50/70">
                        <span className="block text-[10px] font-semibold uppercase text-slate-500">
                          Unit Terkait Part / MR
                        </span>
                        <span className="block text-base font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                          {waitingPartSummary.totalUnits} Unit
                        </span>
                        <span className="block text-[10px] text-slate-500 mt-0.5 tabular-nums">
                          Status B1 aktif: {waitingPartSummary.b1Count} unit
                        </span>
                      </div>

                      <div className="p-2.5 border border-slate-200 rounded bg-slate-50/70">
                        <span className="block text-[10px] font-semibold uppercase text-slate-500">
                          Total Baris MR Aktif
                        </span>
                        <span className="block text-base font-bold font-mono tabular-nums text-blue-800 mt-0.5">
                          {waitingPartSummary.totalMrLines} MR
                        </span>
                        <span className="block text-[10px] text-slate-500 mt-0.5 tabular-nums">
                          Total item baris: {waitingPartSummary.totalPartRows}
                        </span>
                      </div>

                      <div className="p-2.5 border border-slate-200 rounded bg-slate-50/70">
                        <span className="block text-[10px] font-semibold uppercase text-slate-500">
                          B1 Belum Ada MR
                        </span>
                        <span
                          className={`block text-base font-bold font-mono tabular-nums mt-0.5 ${
                            waitingPartSummary.b1MissingMrCount > 0
                              ? 'text-red-700'
                              : 'text-emerald-700'
                          }`}
                        >
                          {waitingPartSummary.b1MissingMrCount} Unit
                        </span>
                        <span className="block text-[10px] text-slate-500 mt-0.5">
                          {waitingPartSummary.b1MissingMrCount > 0
                            ? 'Perlu segera terbit nomor MR'
                            : 'Semua unit B1 sudah ada MR'}
                        </span>
                      </div>

                      <div className="p-2.5 border border-slate-200 rounded bg-slate-50/70">
                        <span className="block text-[10px] font-semibold uppercase text-slate-500">
                          Akumulasi Tunggu Part
                        </span>
                        <span className="block text-base font-bold font-mono tabular-nums text-amber-700 mt-0.5">
                          {formatDurationId(waitingPartSummary.totalWaitMinutes)}
                        </span>
                        <span className="block text-[10px] text-slate-500 mt-0.5 tabular-nums">
                          Unit ada part ready: {waitingPartSummary.readyUnitCount}
                        </span>
                      </div>
                    </div>
                  ) : reportMode === 'HOURLY' ? (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                      <div className="p-2.5 border border-slate-200 rounded bg-slate-50/70">
                        <span className="block text-[10px] font-semibold uppercase text-slate-500">
                          Total Populasi
                        </span>
                        <span className="block text-base font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                          {scopedTotalFleet} Unit
                        </span>
                        <span className="block text-[10px] text-slate-500 mt-0.5">
                          Slot terisi: {hourlyReportData.activeCount}/25 jam
                        </span>
                      </div>

                      <div className="p-2.5 border border-slate-200 rounded bg-slate-50/70">
                        <span className="block text-[10px] font-semibold uppercase text-slate-500">
                          Rata-rata PA Shift 1
                        </span>
                        <span
                          className={`block text-base font-bold font-mono tabular-nums mt-0.5 ${
                            hourlyReportData.avgShift1 !== null &&
                            hourlyReportData.avgShift1 >= targetPaPct
                              ? 'text-emerald-700'
                              : 'text-amber-700'
                          }`}
                        >
                          {hourlyReportData.avgShift1 !== null
                            ? `${hourlyReportData.avgShift1.toFixed(1)}%`
                            : '—'}
                        </span>
                        <span className="block text-[10px] text-slate-500 mt-0.5">
                          Jam 06:00 – 17:00
                        </span>
                      </div>

                      <div className="p-2.5 border border-slate-200 rounded bg-slate-50/70">
                        <span className="block text-[10px] font-semibold uppercase text-slate-500">
                          Rata-rata PA Shift 2
                        </span>
                        <span
                          className={`block text-base font-bold font-mono tabular-nums mt-0.5 ${
                            hourlyReportData.avgShift2 !== null &&
                            hourlyReportData.avgShift2 >= targetPaPct
                              ? 'text-emerald-700'
                              : 'text-amber-700'
                          }`}
                        >
                          {hourlyReportData.avgShift2 !== null
                            ? `${hourlyReportData.avgShift2.toFixed(1)}%`
                            : '—'}
                        </span>
                        <span className="block text-[10px] text-slate-500 mt-0.5">
                          Jam 18:00 – 06:00
                        </span>
                      </div>

                      <div className="p-2.5 border border-slate-200 rounded bg-slate-50/70">
                        <span className="block text-[10px] font-semibold uppercase text-slate-500">
                          PA Gabungan 24 Jam
                        </span>
                        <span
                          className={`block text-base font-bold font-mono tabular-nums mt-0.5 ${
                            hourlyReportData.avgCombined !== null &&
                            hourlyReportData.avgCombined >= targetPaPct
                              ? 'text-emerald-700'
                              : 'text-amber-700'
                          }`}
                        >
                          {hourlyReportData.avgCombined !== null
                            ? `${hourlyReportData.avgCombined.toFixed(1)}%`
                            : '—'}
                        </span>
                        <span className="block text-[10px] text-slate-500 mt-0.5 tabular-nums">
                          RFU shift: {scopedRfu.length}x · Input manual: {hourlyReportData.manualCount}
                        </span>
                      </div>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                      <div className="p-2.5 border border-slate-200 rounded bg-slate-50/70">
                        <span className="block text-[10px] font-semibold uppercase text-slate-500">
                          {reportMode === 'DAILY' && periodRange.includesToday
                            ? 'PA Saat Ini & Populasi'
                            : `Rata-rata PA (${MODE_LABELS[reportMode]})`}
                        </span>
                        <span
                          className={`block text-base font-bold font-mono tabular-nums mt-0.5 ${
                            (reportMode === 'DAILY' && periodRange.includesToday
                              ? livePaPct
                              : periodMetrics.avgPeriodPaPct ?? 0) >= targetPaPct
                              ? 'text-emerald-700'
                              : 'text-amber-700'
                          }`}
                        >
                          {reportMode === 'DAILY' && periodRange.includesToday
                            ? `${livePaPct.toFixed(1)}%`
                            : periodMetrics.avgPeriodPaPct !== null
                            ? `${periodMetrics.avgPeriodPaPct.toFixed(1)}%`
                            : '—'}
                        </span>
                        <span className="block text-[10px] text-slate-500 mt-0.5 tabular-nums">
                          Populasi: {scopedTotalFleet} unit · Target ≥ {targetPaPct.toFixed(1)}%
                        </span>
                      </div>

                      <div className="p-2.5 border border-slate-200 rounded bg-slate-50/70">
                        <span className="block text-[10px] font-semibold uppercase text-slate-500">
                          RFU Selesai &amp; MTTR
                        </span>
                        <span className="block text-base font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                          {scopedRfu.length} Kali
                        </span>
                        <span className="block text-[10px] text-slate-500 mt-0.5 tabular-nums">
                          MTTR rata-rata: {formatDurationId(periodMetrics.avgMttrMinutes)}
                        </span>
                      </div>

                      <div className="p-2.5 border border-slate-200 rounded bg-slate-50/70">
                        <span className="block text-[10px] font-semibold uppercase text-slate-500">
                          Kerja Mekanik vs Part
                        </span>
                        <span className="block text-sm font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                          {formatDurationId(periodMetrics.totalActiveRepairMinutes)}{' '}
                          <span className="text-slate-400 font-normal">/</span>{' '}
                          <span className="text-amber-700">
                            {formatDurationId(periodMetrics.totalWaitingPartMinutes)}
                          </span>
                        </span>
                        <span className="block text-[10px] text-slate-500 mt-0.5 tabular-nums">
                          Porsi Mekanik {periodMetrics.repairPct}% · Tunggu Part {periodMetrics.waitingPct}%
                        </span>
                      </div>

                      <div className="p-2.5 border border-slate-200 rounded bg-slate-50/70">
                        <span className="block text-[10px] font-semibold uppercase text-slate-500">
                          {periodRange.includesToday ? 'BD Aktif & Overdue ETR' : 'Repeat BD & Jenis'}
                        </span>
                        {periodRange.includesToday ? (
                          <>
                            <span className="block text-base font-bold font-mono tabular-nums text-red-700 mt-0.5">
                              {scopedBd.length} Unit BD
                            </span>
                            <span className="block text-[10px] text-slate-500 mt-0.5 tabular-nums">
                              Overdue ETR: {periodMetrics.overdueEtrCount} · Repeat ≤72j: {periodMetrics.repeatEventsCount}
                            </span>
                          </>
                        ) : (
                          <>
                            <span className="block text-base font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                              {periodMetrics.repeatEventsCount} Repeat BD
                            </span>
                            <span className="block text-[10px] text-slate-500 mt-0.5 tabular-nums">
                              BS: {periodMetrics.scheduledCount} · Unsched: {periodMetrics.unscheduledCount}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Group Snapshot & Active BD Code Distribution (shown when current status relevant) */}
                  {!isWaitingPartMode && !isRfuOnlyMode && (periodRange.includesToday || reportMode === 'HOURLY') && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="border border-slate-200 rounded overflow-hidden">
                        <table className="w-full text-left border-collapse text-[11px]">
                          <thead className="bg-slate-100 border-b border-slate-200 text-[10px] font-semibold text-slate-600">
                            <tr>
                              <th className="py-1.5 px-2.5">GRUP UNIT (POSISI SAAT INI)</th>
                              <th className="py-1.5 px-2 text-right">TOTAL</th>
                              <th className="py-1.5 px-2 text-right">RUN</th>
                              <th className="py-1.5 px-2 text-right">BD</th>
                              <th className="py-1.5 px-2.5 text-right">PA %</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {groupRows.map((g) => (
                              <tr key={g.grp}>
                                <td className="py-1.5 px-2.5 font-mono font-semibold text-slate-900">
                                  {g.grp}
                                </td>
                                <td className="py-1.5 px-2 text-right font-mono tabular-nums">
                                  {g.total}
                                </td>
                                <td className="py-1.5 px-2 text-right font-mono tabular-nums text-emerald-700 font-semibold">
                                  {g.run}
                                </td>
                                <td className="py-1.5 px-2 text-right font-mono tabular-nums text-red-700 font-semibold">
                                  {g.bd}
                                </td>
                                <td className="py-1.5 px-2.5 text-right font-mono tabular-nums font-bold">
                                  {g.pa}%
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>

                      <div className="border border-slate-200 rounded overflow-hidden">
                        <div className="bg-slate-100 border-b border-slate-200 px-2.5 py-1.5 text-[10px] font-semibold text-slate-600 uppercase">
                          Distribusi Kode Status BD Aktif
                        </div>
                        {activeStatusBreakdown.length === 0 ? (
                          <div className="p-3 text-[11px] text-slate-500">
                            Seluruh unit sedang beroperasi normal (100% Running).
                          </div>
                        ) : (
                          <div className="divide-y divide-slate-100">
                            {activeStatusBreakdown.map((st) => (
                              <div
                                key={st.code}
                                className="px-2.5 py-1.5 flex items-start justify-between gap-2 text-[11px]"
                              >
                                <div className="min-w-0">
                                  <span className="font-mono font-bold text-slate-900">
                                    {st.code}
                                  </span>{' '}
                                  <span className="text-slate-700">{st.label}</span>
                                  <p className="text-[10px] font-mono text-slate-500 truncate">
                                    {st.units.join(', ')}
                                  </p>
                                </div>
                                <span className="font-mono font-semibold tabular-nums text-red-700 shrink-0">
                                  {st.count} unit
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </section>
              )}

              {/* Section: Mode-Specific Period Table (HOURLY 25-row OR WEEKLY/MONTHLY Daily Recap & Top Problems) */}
              {!isWaitingPartMode && hasDetailSection && includePeriodDetail && reportMode === 'HOURLY' && (
                <section data-png-section className="space-y-2">
                  <div data-png-section-header className="flex items-center justify-between gap-2">
                    <h2 className="text-xs font-bold uppercase tracking-wider text-slate-800 border-l-3 border-indigo-700 pl-2">
                      {secNumDetail}. Tabel Monitoring PA, Populasi &amp; BD Per Jam (06:00 – 06:00)
                    </h2>
                    <span className="text-[10px] font-mono text-slate-500">
                      {groupFilter === 'ALL' ? 'Auto + Override Manual' : `Otomatis Grup ${groupFilter}`}
                    </span>
                  </div>

                  <div data-png-table-wrap className="border border-slate-200 rounded overflow-hidden">
                    <table className="w-full text-left border-collapse text-[10px] leading-tight">
                      <thead className="bg-slate-100 border-b border-slate-300 font-semibold text-slate-700 uppercase">
                        <tr>
                          <th className="py-1.5 pl-2 pr-1 w-[46px]">Jam</th>
                          <th className="py-1.5 px-1.5 w-[72px]">Tanggal</th>
                          <th className="py-1.5 px-1.5 w-[74px]">Shift</th>
                          <th className="py-1.5 px-1.5 w-[42px] text-right">Pop</th>
                          <th className="py-1.5 px-1.5 w-[42px] text-right">Run</th>
                          <th className="py-1.5 px-1.5 w-[40px] text-right">BD</th>
                          <th className="py-1.5 px-1.5 w-[52px] text-right">PA %</th>
                          <th className="py-1.5 px-1.5 w-[56px]">Sumber</th>
                          <th className="py-1.5 pl-1.5 pr-2">Unit BD Tercatat</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {hourlyReportData.rows.map((row) => {
                          const active = row.isElapsed || row.isManual;
                          const belowTarget = active && row.paPct < targetPaPct;
                          return (
                            <tr
                              key={row.key}
                              className={
                                row.slotIndex === 12
                                  ? 'border-t-2 border-slate-300 bg-slate-50/40'
                                  : undefined
                              }
                            >
                              <td className="py-1 pl-2 pr-1 font-mono font-bold text-slate-900 whitespace-nowrap">
                                {row.hourLabel}
                              </td>
                              <td className="py-1 px-1.5 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                                {formatReadableDateId(row.calendarDate)}
                              </td>
                              <td className="py-1 px-1.5 whitespace-nowrap">
                                <span
                                  className={`font-medium ${
                                    row.slotIndex < 12 ? 'text-blue-800' : 'text-indigo-800'
                                  }`}
                                >
                                  {row.shiftLabel}
                                </span>
                              </td>
                              <td className="py-1 px-1.5 text-right font-mono tabular-nums text-slate-700">
                                {active ? row.totalPopulasi : '—'}
                              </td>
                              <td className="py-1 px-1.5 text-right font-mono tabular-nums font-semibold text-emerald-700">
                                {active ? row.runningCount : '—'}
                              </td>
                              <td className="py-1 px-1.5 text-right font-mono tabular-nums font-semibold text-red-700">
                                {active ? row.bdCount : '—'}
                              </td>
                              <td
                                className={`py-1 px-1.5 text-right font-mono tabular-nums font-bold ${
                                  !active
                                    ? 'text-slate-400'
                                    : belowTarget
                                    ? 'text-amber-700'
                                    : 'text-emerald-700'
                                }`}
                              >
                                {active ? `${row.paPct.toFixed(1)}%` : '—'}
                              </td>
                              <td className="py-1 px-1.5 text-[9px] text-slate-600 whitespace-nowrap">
                                {row.isManual ? 'Manual' : active ? 'Otomatis' : 'Menunggu'}
                              </td>
                              <td className="py-1 pl-1.5 pr-2 font-mono text-[9.5px] text-slate-700 break-words">
                                {active
                                  ? row.bdUnitCodes.length > 0
                                    ? row.bdUnitCodes.join(', ')
                                    : 'Nihil (100% Running)'
                                  : '—'}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}

              {hasDetailSection &&
                includePeriodDetail &&
                (reportMode === 'WEEKLY' || reportMode === 'MONTHLY') && (
                  <section data-png-section className="space-y-3">
                    <div data-png-section-header className="flex items-center justify-between gap-2">
                      <h2 className="text-xs font-bold uppercase tracking-wider text-slate-800 border-l-3 border-indigo-700 pl-2">
                        {secNumDetail}. Rekap Harian, Top Bad Actors &amp; Pareto Komponen ({MODE_LABELS[reportMode]})
                      </h2>
                      <span className="text-[10px] font-mono text-slate-500">
                        {dailyRecapRows.length} Hari Tercatat
                      </span>
                    </div>

                    {dailyRecapRows.length === 0 ? (
                      <div className="border border-slate-200 rounded p-4 text-center text-xs text-slate-500">
                        Belum ada data operasional pada periode {periodRange.displayLabel}.
                      </div>
                    ) : (
                      <div data-png-table-wrap className="border border-slate-200 rounded overflow-hidden">
                        <table className="w-full text-left border-collapse text-[10px] leading-tight">
                          <thead className="bg-slate-100 border-b border-slate-300 font-semibold text-slate-700 uppercase">
                            <tr>
                              <th className="py-1.5 pl-2.5 pr-1.5">Tanggal</th>
                              <th className="py-1.5 px-2 text-right">BD Masuk</th>
                              <th className="py-1.5 px-2 text-right">RFU Selesai</th>
                              <th className="py-1.5 px-2 text-right">Downtime (Jam)</th>
                              <th className="py-1.5 px-2 text-right">PA Harian %</th>
                              <th className="py-1.5 pl-2 pr-2.5">Basis Perhitungan</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200">
                            {dailyRecapRows.map((d) => (
                              <tr key={d.date}>
                                <td className="py-1 pl-2.5 pr-1.5 font-mono font-medium text-slate-900">
                                  {formatReadableDateId(d.date)}
                                </td>
                                <td className="py-1 px-2 text-right font-mono tabular-nums text-red-700 font-semibold">
                                  {d.bdInCount}
                                </td>
                                <td className="py-1 px-2 text-right font-mono tabular-nums text-emerald-700 font-semibold">
                                  {d.rfuOutCount}
                                </td>
                                <td className="py-1 px-2 text-right font-mono tabular-nums text-slate-700">
                                  {d.downtimeHours.toFixed(1)} jam
                                </td>
                                <td
                                  className={`py-1 px-2 text-right font-mono tabular-nums font-bold ${
                                    d.paPct >= targetPaPct ? 'text-emerald-700' : 'text-amber-700'
                                  }`}
                                >
                                  {d.paPct.toFixed(1)}%
                                </td>
                                <td className="py-1 pl-2 pr-2.5 text-[9.5px] text-slate-500">
                                  {d.source === 'hourly_manual'
                                    ? 'Input Manual Per Jam'
                                    : 'Estimasi Downtime Armada'}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}

                    {/* Top Bad Actors & Top Pareto Components side-by-side */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 print-avoid-break">
                      <div className="border border-slate-200 rounded overflow-hidden">
                        <div className="bg-slate-100 border-b border-slate-200 px-2.5 py-1.5 text-[10px] font-semibold text-slate-600 uppercase">
                          Top 5 Unit Bad Actor (Frekuensi &amp; Downtime)
                        </div>
                        {periodMetrics.badActors.length === 0 ? (
                          <div className="p-3 text-[11px] text-slate-500">
                            Tidak ada kejadian breakdown pada periode ini.
                          </div>
                        ) : (
                          <table className="w-full text-left border-collapse text-[10px]">
                            <thead className="border-b border-slate-200 text-slate-500">
                              <tr>
                                <th className="py-1 px-2">Unit</th>
                                <th className="py-1 px-2 text-right">Kejadian</th>
                                <th className="py-1 px-2 text-right">Total Durasi</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {periodMetrics.badActors.map((u) => (
                                <tr key={u.unitCode}>
                                  <td className="py-1 px-2 font-mono font-bold text-slate-900">
                                    {u.unitCode}{' '}
                                    <span className="font-sans font-normal text-[9px] text-slate-400">
                                      ({u.fleetGroup})
                                    </span>
                                  </td>
                                  <td className="py-1 px-2 text-right font-mono tabular-nums text-red-700 font-semibold">
                                    {u.bdCount}x
                                  </td>
                                  <td className="py-1 px-2 text-right font-mono tabular-nums text-slate-700">
                                    {formatDurationId(u.totalMinutes)}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        )}
                      </div>

                      <div className="border border-slate-200 rounded overflow-hidden">
                        <div className="bg-slate-100 border-b border-slate-200 px-2.5 py-1.5 text-[10px] font-semibold text-slate-600 uppercase">
                          Top 5 Pareto Komponen Bermasalah (RFU)
                        </div>
                        {periodMetrics.paretoComponents.length === 0 ? (
                          <div className="p-3 text-[11px] text-slate-500">
                            Belum ada data kategori komponen pada periode ini.
                          </div>
                        ) : (
                          <table className="w-full text-left border-collapse text-[10px]">
                            <thead className="border-b border-slate-200 text-slate-500">
                              <tr>
                                <th className="py-1 px-2">Komponen</th>
                                <th className="py-1 px-2 text-right">Kasus</th>
                                <th className="py-1 px-2 text-right">Porsi</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {periodMetrics.paretoComponents.map((c) => (
                                <tr key={c.komponen}>
                                  <td className="py-1 px-2 font-medium text-slate-800">
                                    {c.komponen}
                                  </td>
                                  <td className="py-1 px-2 text-right font-mono tabular-nums font-semibold text-slate-900">
                                    {c.count}x
                                  </td>
                                  <td className="py-1 px-2 text-right font-mono tabular-nums text-slate-600">
                                    {c.sharePct.toFixed(0)}%
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        )}
                      </div>
                    </div>
                  </section>
                )}

              {/* Section: Dedicated Waiting Part Tables (Item | MR | PR / PO | Status per Unit) */}
              {isWaitingPartMode && includeBdList && (
                <section data-png-section className="space-y-3">
                  <div data-png-section-header className="flex items-center justify-between gap-2">
                    <h2 className="text-xs font-bold uppercase tracking-wider text-slate-800 border-l-3 border-red-600 pl-2">
                      {secNumBd}. Daftar Detail Unit Waiting Part ({waitingPartFiltered.length} Unit)
                    </h2>
                    <span className="text-[10px] font-mono text-slate-500 tabular-nums">
                      Urutan kolom: MR · PR / PO · Status · per {nowTimeStr}
                    </span>
                  </div>

                  {waitingPartFiltered.length === 0 ? (
                    <div className="border border-slate-200 rounded p-4 text-center text-xs text-slate-500">
                      Tidak ada unit Waiting Part / tracking sparepart yang sesuai dengan filter saat ini.
                    </div>
                  ) : (
                    <div data-png-card-list className="space-y-2.5">
                      {waitingPartFiltered.map((rec, idx) => {
                        const split = computeBdTimeSplit(rec, nowMs);
                        const partRows = getNonEmptyPartLines(rec);
                        const hasMr = partRows.some((l) => l.mr.trim() !== '');

                        return (
                          <div
                            key={rec.id}
                            className="border border-slate-300 rounded overflow-hidden print-avoid-break"
                          >
                            {/* Unit Identity Banner */}
                            <div className="bg-slate-100 border-b border-slate-300 px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[10px]">
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
                                <span className="font-mono font-bold text-slate-900 text-[11px]">
                                  {idx + 1}. {rec.unitCode}
                                </span>
                                <span
                                  className={`font-mono font-bold ${
                                    rec.status === 'B1' ? 'text-red-700' : 'text-slate-700'
                                  }`}
                                >
                                  [{rec.status} · {BD_STATUS_LABELS[rec.status]}]
                                </span>
                                {rec.lokasi?.trim() && (
                                  <span className="text-slate-600">
                                    Lokasi: <strong className="text-slate-800">{rec.lokasi.trim()}</strong>
                                  </span>
                                )}
                                {rec.picMekanik?.trim() && (
                                  <span className="text-slate-600">
                                    PIC: <strong className="text-slate-800">{rec.picMekanik.trim()}</strong>
                                  </span>
                                )}
                                {rec.status === 'B1' && !hasMr && (
                                  <span className="font-bold text-red-700">
                                    · BELUM ADA MR
                                  </span>
                                )}
                              </div>

                              <div className="flex flex-wrap items-center gap-x-2 font-mono tabular-nums text-[9.5px] text-slate-700 shrink-0">
                                <span>
                                  Mulai: {formatReadableDateId(rec.tanggalBd).slice(0, 5)} {rec.jamBd}
                                </span>
                                <span className="text-slate-400">·</span>
                                <span>
                                  Aging: <strong>{formatDurationId(split.totalMinutes)}</strong>
                                </span>
                                {split.waitingPartMinutes > 0 && (
                                  <>
                                    <span className="text-slate-400">·</span>
                                    <span className="text-amber-800 font-bold">
                                      Tunggu Part: {formatDurationId(split.waitingPartMinutes)}
                                    </span>
                                  </>
                                )}
                              </div>
                            </div>

                            {(rec.keterangan?.trim() || rec.partNote?.trim()) && (
                              <div className="px-2.5 py-1 bg-slate-50/70 border-b border-slate-200 text-[9.5px] text-slate-700 flex flex-wrap gap-x-4 gap-y-0.5">
                                {rec.keterangan?.trim() && (
                                  <span>
                                    <strong className="text-slate-800">Problem:</strong>{' '}
                                    {rec.keterangan.trim()}
                                  </span>
                                )}
                                {rec.partNote?.trim() && (
                                  <span>
                                    <strong className="text-slate-800">Catatan Part:</strong>{' '}
                                    {rec.partNote.trim()}
                                  </span>
                                )}
                              </div>
                            )}

                            {/* Spreadsheet Columns: MR | PR / PO | Status */}
                            <table className="w-full text-left border-collapse text-[10px] leading-snug">
                              <thead className="bg-slate-50 border-b border-slate-200 font-semibold text-slate-700">
                                <tr>
                                  <th className="py-1 px-2.5 w-[26%] border-r border-slate-200">
                                    MR
                                  </th>
                                  <th className="py-1 px-2.5 w-[42%] border-r border-slate-200">
                                    PR / PO
                                  </th>
                                  <th className="py-1 px-2.5 w-[32%]">
                                    Status
                                  </th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-200">
                                {partRows.length === 0 ? (
                                  <tr className="align-top">
                                    <td
                                      className={`py-1.5 px-2.5 border-r border-slate-200 font-mono ${
                                        rec.status === 'B1'
                                          ? 'text-red-700 font-semibold'
                                          : 'text-slate-400'
                                      }`}
                                    >
                                      {rec.status === 'B1' ? 'Belum ada MR' : '—'}
                                    </td>
                                    <td className="py-1.5 px-2.5 border-r border-slate-200 font-mono text-slate-400">
                                      —
                                    </td>
                                    <td className="py-1.5 px-2.5 text-amber-800 font-medium">
                                      {rec.partStatus
                                        ? PART_STATUS_LABELS[rec.partStatus]
                                        : 'Menunggu input MR / PR / PO'}
                                    </td>
                                  </tr>
                                ) : (
                                  partRows.map((pl, plIdx) => {
                                    const stLower = pl.status.toLowerCase();
                                    const stColor =
                                      stLower.includes('ready') ||
                                      stLower.includes('stock') ||
                                      stLower.includes('terpasang')
                                        ? 'text-emerald-800 font-semibold'
                                        : stLower.includes('wait po') ||
                                          stLower.includes('indent') ||
                                          stLower.includes('kosong')
                                        ? 'text-red-700 font-semibold'
                                        : stLower.includes('wait') ||
                                          stLower.includes('pr') ||
                                          stLower.includes('menunggu') ||
                                          stLower.includes('tunggu')
                                        ? 'text-amber-800 font-semibold'
                                        : 'text-slate-800';

                                    return (
                                      <tr key={pl.id || plIdx} className="align-top">
                                        <td className="py-1 px-2.5 border-r border-slate-200 font-mono text-slate-900 break-words">
                                          {pl.mr || '—'}
                                        </td>
                                        <td className="py-1 px-2.5 border-r border-slate-200 font-mono text-slate-900 break-words">
                                          {pl.prPo || '—'}
                                        </td>
                                        <td className={`py-1 px-2.5 break-words ${stColor}`}>
                                          {pl.status || '—'}
                                        </td>
                                      </tr>
                                    );
                                  })
                                )}
                              </tbody>
                            </table>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              )}

              {/* Section: Active Breakdown Units */}
              {!isWaitingPartMode && !isRfuOnlyMode && includeBdList && (
                <section data-png-section className="space-y-2">
                  <div data-png-section-header className="flex items-center justify-between gap-2">
                    <h2 className="text-xs font-bold uppercase tracking-wider text-slate-800 border-l-3 border-red-600 pl-2">
                      {secNumBd}. Daftar Unit Breakdown Aktif ({scopedBd.length} Unit)
                    </h2>
                    <span className="text-[10px] font-mono text-slate-500 tabular-nums">
                      Posisi &amp; status per {nowTimeStr}
                    </span>
                  </div>

                  {scopedBd.length === 0 ? (
                    <div className="border border-slate-200 rounded p-4 text-center text-xs text-slate-500">
                      Tidak ada unit berstatus Breakdown (BD) aktif pada cakupan periode ini.
                    </div>
                  ) : (
                    <div data-png-table-wrap className="border border-slate-200 rounded overflow-hidden">
                      <table className="w-full text-left border-collapse text-[10px] leading-snug">
                        <thead className="bg-slate-100 border-b border-slate-300 font-semibold text-slate-700 uppercase">
                          <tr>
                            <th className="py-1.5 pl-2 pr-1 w-6 font-mono">No</th>
                            <th className="py-1.5 px-1.5 w-[70px]">Unit</th>
                            <th className="py-1.5 px-1.5 w-[72px]">Mulai BD</th>
                            <th className="py-1.5 px-1.5 w-[72px]">Durasi &amp; Split</th>
                            <th className="py-1.5 px-1.5 w-[70px]">Lokasi</th>
                            <th className="py-1.5 px-1.5 w-[96px]">MR &amp; Sparepart</th>
                            <th className="py-1.5 px-1.5 w-[76px]">PIC / ETR</th>
                            <th className="py-1.5 px-1.5">Keterangan Problem</th>
                            <th className="py-1.5 pl-1.5 pr-2 w-[96px]">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200">
                          {scopedBd.map((rec, idx) => {
                            const split = computeBdTimeSplit(rec, nowMs);
                            const mrText = formatMrNumbers(rec.mrNumbers, '—');
                            const partStatusLabel = rec.partStatus
                              ? PART_STATUS_LABELS[rec.partStatus]
                              : '';
                            const etrEval = rec.etr?.trim()
                              ? computeEtrStatus(rec.tanggalBd, rec.jamBd, rec.etr, nowMs)
                              : null;

                            return (
                              <tr key={rec.id} className="align-top">
                                <td className="py-1.5 pl-2 pr-1 font-mono tabular-nums text-slate-500">
                                  {idx + 1}
                                </td>
                                <td className="py-1.5 px-1.5 font-mono font-bold text-slate-900 whitespace-nowrap">
                                  <div>{rec.unitCode}</div>
                                  <div className="text-[9px] font-sans font-normal text-slate-400">
                                    {rec.fleetGroup}
                                  </div>
                                </td>
                                <td className="py-1.5 px-1.5 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                                  <div>{rec.jamBd}</div>
                                  <div className="text-[9px] text-slate-400">
                                    {formatReadableDateId(rec.tanggalBd)}
                                  </div>
                                </td>
                                <td className="py-1.5 px-1.5 font-mono tabular-nums whitespace-nowrap">
                                  <div className="font-semibold text-slate-900">
                                    {formatDurationId(split.totalMinutes)}
                                  </div>
                                  {split.waitingPartMinutes > 0 && (
                                    <div className="text-[8.5px] font-sans text-slate-500">
                                      Mek: {formatDurationId(split.activeRepairMinutes)} · Part:{' '}
                                      <span className="text-amber-700 font-semibold">
                                        {formatDurationId(split.waitingPartMinutes)}
                                      </span>
                                    </div>
                                  )}
                                </td>
                                <td className="py-1.5 px-1.5 text-slate-700 break-words">
                                  {rec.lokasi?.trim() || '—'}
                                </td>
                                <td className="py-1.5 px-1.5 break-words">
                                  {(() => {
                                    const partRows = getNonEmptyPartLines(rec);
                                    if (partRows.length > 1) {
                                      return (
                                        <div className="space-y-1">
                                          {partRows.map((pl, plIdx) => (
                                            <div key={pl.id || plIdx} className="text-[8.5px] leading-tight border-b border-slate-100 last:border-b-0 pb-0.5 last:pb-0">
                                              {pl.item?.trim() && (
                                                <div className="font-semibold text-slate-800">
                                                  {pl.item.trim()}
                                                </div>
                                              )}
                                              <div className="font-mono text-slate-900">
                                                {pl.mr || '—'} · {pl.prPo || '—'}
                                              </div>
                                              {pl.status && (
                                                <div className="text-slate-600">{pl.status}</div>
                                              )}
                                            </div>
                                          ))}
                                          {rec.partNote?.trim() && (
                                            <div className="text-[8.5px] text-slate-500">
                                              {rec.partNote.trim()}
                                            </div>
                                          )}
                                        </div>
                                      );
                                    }
                                    return (
                                      <>
                                        <div className="font-mono font-medium text-slate-900">
                                          {mrText}
                                        </div>
                                        {(rec.prNumber?.trim() || rec.poNumber?.trim()) && (
                                          <div className="font-mono text-[8.5px] text-slate-600">
                                            {rec.prNumber?.trim() ? `PR: ${rec.prNumber.trim()}` : ''}
                                            {rec.prNumber?.trim() && rec.poNumber?.trim() ? ' · ' : ''}
                                            {rec.poNumber?.trim() ? `PO: ${rec.poNumber.trim()}` : ''}
                                          </div>
                                        )}
                                        {partStatusLabel && (
                                          <div className="text-[9px] text-slate-600 mt-0.5">
                                            {partStatusLabel}
                                          </div>
                                        )}
                                        {rec.partName?.trim() && (
                                          <div className="text-[9px] font-semibold text-slate-700">
                                            {rec.partName.trim()}
                                          </div>
                                        )}
                                        {rec.partNote?.trim() && (
                                          <div className="text-[8.5px] text-slate-500">
                                            {rec.partNote.trim()}
                                          </div>
                                        )}
                                      </>
                                    );
                                  })()}
                                </td>
                                <td className="py-1.5 px-1.5 break-words">
                                  <div className="text-slate-800">
                                    {rec.picMekanik?.trim() || '—'}
                                  </div>
                                  {rec.etr?.trim() && (
                                    <div
                                      className={`font-mono text-[9px] ${
                                        etrEval?.isOverdue
                                          ? 'text-red-700 font-bold'
                                          : 'text-slate-500'
                                      }`}
                                    >
                                      ETR: {rec.etr.trim()}
                                      {etrEval?.isOverdue ? ' (LEWAT)' : ''}
                                    </div>
                                  )}
                                  {rec.etrNote?.trim() && (
                                    <div className="text-[8.5px] text-slate-600">
                                      Ket: {rec.etrNote.trim()}
                                    </div>
                                  )}
                                </td>
                                <td className="py-1.5 px-1.5 text-slate-800 break-words">
                                  {rec.keterangan?.trim() || '—'}
                                </td>
                                <td className="py-1.5 pl-1.5 pr-2 text-slate-800 break-words">
                                  <span className="font-mono font-bold text-slate-900">
                                    {rec.status}
                                  </span>{' '}
                                  <span className="text-[9px] text-slate-600">
                                    {BD_STATUS_LABELS[rec.status]}
                                  </span>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              )}

              {/* Section: RFU History */}
              {!isWaitingPartMode && includeRfuList && (
                <section data-png-section className="space-y-2">
                  <div data-png-section-header className="flex items-center justify-between gap-2">
                    <h2 className="text-xs font-bold uppercase tracking-wider text-slate-800 border-l-3 border-emerald-600 pl-2">
                      {secNumRfu}. Riwayat Unit Ready For Use / RFU ({scopedRfu.length} Catatan)
                    </h2>
                    <span className="text-[10px] font-mono text-slate-500">
                      {isRfuOnlyMode
                        ? `Filter: ${periodRange.displayLabel}`
                        : `Periode: ${periodRange.displayLabel}`}
                    </span>
                  </div>

                  {scopedRfu.length === 0 ? (
                    <div className="border border-slate-200 rounded p-4 text-center text-xs text-slate-500">
                      {isRfuOnlyMode
                        ? 'Tidak ada catatan unit RFU yang sesuai dengan filter saat ini.'
                        : `Belum ada catatan unit RFU pada periode ${periodRange.displayLabel}.`}
                    </div>
                  ) : (
                    <div data-png-table-wrap className="border border-slate-200 rounded overflow-hidden">
                      <table className="w-full text-left border-collapse text-[10px] leading-snug">
                        <thead className="bg-slate-100 border-b border-slate-300 font-semibold text-slate-700 uppercase">
                          <tr>
                            <th className="py-1.5 pl-2 pr-1 w-6 font-mono">No</th>
                            <th className="py-1.5 px-1.5 w-[72px]">Unit / PIC</th>
                            <th className="py-1.5 px-1.5 w-[92px]">BD → RFU</th>
                            <th className="py-1.5 px-1.5 w-[72px]">Durasi &amp; Split</th>
                            <th className="py-1.5 px-1.5 w-[90px]">Lokasi, MR &amp; Part</th>
                            <th className="py-1.5 px-1.5 w-[160px]">Komponen &amp; Activity</th>
                            <th className="py-1.5 pl-1.5 pr-2">Problem &amp; Status Akhir</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200">
                          {scopedRfu.map((item, idx) => {
                            const split = computeRfuTimeSplit(item);
                            const componentPath = [
                              item.komponen?.trim(),
                              item.subKomponen?.trim(),
                              item.detailSubKomponen?.trim(),
                            ]
                              .filter(Boolean)
                              .join(' → ');
                            const mrText = formatMrNumbers(normalizeMrList(item.mrNumbers), '—');

                            return (
                              <tr key={item.id} className="align-top">
                                <td className="py-1.5 pl-2 pr-1 font-mono tabular-nums text-slate-500">
                                  {idx + 1}
                                </td>
                                <td className="py-1.5 px-1.5 break-words">
                                  <div className="font-mono font-bold text-slate-900">
                                    {item.unitCode}
                                  </div>
                                  {item.picMekanik?.trim() && (
                                    <div className="text-[9px] text-slate-500">
                                      PIC: {item.picMekanik.trim()}
                                    </div>
                                  )}
                                </td>
                                <td className="py-1.5 px-1.5 font-mono tabular-nums whitespace-nowrap">
                                  <div className="text-slate-600">
                                    BD: {formatReadableDateId(item.tanggalBd).slice(0, 5)} {item.jamBd}
                                  </div>
                                  <div className="text-emerald-700 font-semibold">
                                    RFU: {formatReadableDateId(item.tanggalRfu).slice(0, 5)} {item.jamRfu}
                                  </div>
                                </td>
                                <td className="py-1.5 px-1.5 font-mono tabular-nums whitespace-nowrap">
                                  <div className="font-semibold text-slate-900">
                                    {formatDurationId(split.totalMinutes)}
                                  </div>
                                  {split.waitingPartMinutes > 0 && (
                                    <div className="text-[8.5px] font-sans text-slate-500">
                                      Mek: {formatDurationId(split.activeRepairMinutes)} · Part:{' '}
                                      <span className="text-amber-700 font-semibold">
                                        {formatDurationId(split.waitingPartMinutes)}
                                      </span>
                                    </div>
                                  )}
                                </td>
                                <td className="py-1.5 px-1.5 break-words">
                                  <div className="text-slate-800">
                                    {item.lokasi?.trim() || '—'}
                                  </div>
                                  <div className="font-mono text-[9px] text-slate-500 mt-0.5">
                                    MR: {mrText}
                                  </div>
                                  {(item.prNumber?.trim() || item.poNumber?.trim()) && (
                                    <div className="font-mono text-[8.5px] text-slate-500">
                                      {item.prNumber?.trim() ? `PR: ${item.prNumber.trim()}` : ''}
                                      {item.prNumber?.trim() && item.poNumber?.trim() ? ' · ' : ''}
                                      {item.poNumber?.trim() ? `PO: ${item.poNumber.trim()}` : ''}
                                    </div>
                                  )}
                                  {item.partName?.trim() && (
                                    <div className="text-[9px] font-medium text-slate-700">
                                      Part: {item.partName.trim()}
                                    </div>
                                  )}
                                </td>
                                <td className="py-1.5 px-1.5 break-words">
                                  {componentPath ? (
                                    <div className="font-semibold text-slate-800">
                                      {componentPath}
                                    </div>
                                  ) : (
                                    <div className="text-slate-400">—</div>
                                  )}
                                  {item.activityPerbaikan?.trim() && (
                                    <div className="text-slate-600 mt-0.5 whitespace-pre-line break-words">
                                      Act: {item.activityPerbaikan.trim()}
                                    </div>
                                  )}
                                </td>
                                <td className="py-1.5 pl-1.5 pr-2 break-words">
                                  <div className="text-slate-800">
                                    {item.keterangan?.trim() || '—'}
                                  </div>
                                  <div className="text-[9px] text-slate-500 mt-0.5">
                                    Status: {formatBdStatus(item.lastStatus)}
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              )}

              {/* Formal Document Footer */}
              <footer
                data-png-footer
                className="border-t border-slate-200 pt-2.5 flex items-center justify-between text-[10px] text-slate-500 print-avoid-break"
              >
                <span>
                  Monitoring Breakdown IP HAULING — Karunia Armada Indonesia ({MODE_LABELS[reportMode]})
                </span>
                <span className="font-mono tabular-nums">
                  Dicetak: {formatReadableDateId(todayStr)} {nowTimeStr}
                </span>
              </footer>
            </div>
          )}
        </div>

        {/* Non-Print Footer Action Bar */}
        <div className="no-print px-4 sm:px-5 py-3 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3 shrink-0">
          <div className="min-w-0">
            {pngError ? (
              <p className="text-[11px] font-medium text-red-600 dark:text-red-400">
                {pngError}
              </p>
            ) : pngInfo ? (
              <p className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                {pngInfo}
              </p>
            ) : (
              <p className="hidden sm:block text-[11px] text-slate-500 dark:text-slate-400">
                Tips: <strong className="text-slate-700 dark:text-slate-200">Simpan PNG</strong> otomatis dibagi per halaman proporsional A4 (Hal. 1/N) agar tetap tajam di WhatsApp.
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2 w-full sm:w-auto">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] sm:min-h-0 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 rounded-md cursor-pointer"
            >
              Tutup
            </button>
            <button
              type="button"
              onClick={() => void handleExportPng()}
              disabled={nothingSelected || exportingPng}
              className="min-h-[40px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-700 disabled:opacity-50 rounded-md cursor-pointer whitespace-nowrap"
            >
              <ImageDown className="w-3.5 h-3.5" aria-hidden="true" />
              <span>
                {exportingPng
                  ? `Membuat PNG${pngProgress ? ` (${pngProgress})` : '...'}`
                  : `Simpan PNG (${MODE_LABELS[reportMode]})`}
              </span>
            </button>
            <button
              type="button"
              onClick={handleTriggerPrint}
              disabled={nothingSelected}
              className="min-h-[40px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-700 disabled:opacity-50 rounded-md cursor-pointer whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Cetak / Simpan PDF ({MODE_LABELS[reportMode]})</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
