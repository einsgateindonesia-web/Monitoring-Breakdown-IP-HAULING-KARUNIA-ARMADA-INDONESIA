import { BreakdownRecord, FleetGroup, RfuHistoryRecord } from '../types/fleet';
import { getCurrentOperationalShiftDate } from './hourlyShiftUtils';

export interface DmcrRowEntry {
  tanggal: string; // Operational shift date YYYY-MM-DD (06:00 D to 06:00 D+1)
  unitCode: string;
  jamBd: string;
  jamRfu: string;
  statusBd: string;
  problem: string;
  komponen: string;
  activityPerbaikan: string;
  sortMs: number;
  isOngoingOnThisDay: boolean;
  isCompletedOnThisDay: boolean;
  fleetGroup: FleetGroup;
}

export const DMCR_HEADERS: string[] = [
  'TANGGAL',
  'UNIT CODE',
  'JAM BD',
  'JAM RFU',
  'STATUS BD',
  'PROBLEM',
  'KOMPONEN',
  'ACTIVITY PERBAIKAN',
];

const MAX_CARRY_OVER_DAYS = 1825; // Safety guard (5 years) against malformed dates

function parseDateParts(ymd: string): { y: number; m: number; d: number } | null {
  const match = ymd.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d) || m < 1 || m > 12 || d < 1 || d > 31) {
    return null;
  }
  return { y, m, d };
}

function parseTimeParts(hm: string): { hh: number; mm: number } {
  const match = hm.trim().replace('.', ':').match(/^(\d{1,2}):(\d{1,2})/);
  if (!match) return { hh: 0, mm: 0 };
  const hh = Math.min(23, Math.max(0, Number(match[1])));
  const mm = Math.min(59, Math.max(0, Number(match[2])));
  return { hh, mm };
}

function parseWallClockUtcMs(dateStr: string, timeStr: string): number | null {
  const dp = parseDateParts(dateStr);
  if (!dp) return null;
  const tp = parseTimeParts(timeStr);
  return Date.UTC(dp.y, dp.m - 1, dp.d, tp.hh, tp.mm, 0, 0);
}

function addDaysYmdUtc(dateStr: string, days: number): string {
  const dp = parseDateParts(dateStr);
  if (!dp) return dateStr;
  const dt = new Date(Date.UTC(dp.y, dp.m - 1, dp.d + days));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

/**
 * Operational day cutoff is 06:00 -> 06:00 next day.
 * Events between 00:00 and 05:59 belong to the previous operational shift date.
 */
export function getOperationalShiftDateForEvent(dateStr: string, timeStr: string): string | null {
  if (!parseDateParts(dateStr)) return null;
  const { hh } = parseTimeParts(timeStr);
  if (hh < 6) {
    return addDaysYmdUtc(dateStr, -1);
  }
  return dateStr.trim();
}

function formatWallClockHm(utcMs: number): string {
  const dt = new Date(utcMs);
  const hh = String(dt.getUTCHours()).padStart(2, '0');
  const mm = String(dt.getUTCMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

function formatKomponenCombined(
  komponen?: string,
  subKomponen?: string,
  detailSubKomponen?: string
): string {
  return [komponen, subKomponen, detailSubKomponen]
    .map((part) => (part ?? '').trim())
    .filter(Boolean)
    .join(' > ');
}

export function buildDmcrEntries(params: {
  bdRecords: BreakdownRecord[];
  rfuHistory: RfuHistoryRecord[];
  currentOperationalDate?: string;
}): DmcrRowEntry[] {
  const {
    bdRecords,
    rfuHistory,
    currentOperationalDate = getCurrentOperationalShiftDate(),
  } = params;

  const entries: DmcrRowEntry[] = [];

  // 1. Expand completed RFU records across every operational shift day (06:00 - 06:00) overlapped
  for (const item of rfuHistory) {
    const startOpDate = getOperationalShiftDateForEvent(item.tanggalBd, item.jamBd);
    const bdStartMs = parseWallClockUtcMs(item.tanggalBd, item.jamBd);
    if (!startOpDate || bdStartMs === null) continue;

    const rfuMs = parseWallClockUtcMs(item.tanggalRfu, item.jamRfu);
    const komponenText = formatKomponenCombined(
      item.komponen,
      item.subKomponen,
      item.detailSubKomponen
    );
    const problemText = item.keterangan ?? '';
    const activityText = item.activityPerbaikan ?? '';

    // Edge case: 0-minute RFU or invalid RFU time before BD start
    if (rfuMs === null || rfuMs <= bdStartMs) {
      entries.push({
        tanggal: startOpDate,
        unitCode: item.unitCode,
        jamBd: formatWallClockHm(bdStartMs),
        jamRfu: rfuMs !== null ? formatWallClockHm(rfuMs) : (item.jamRfu || formatWallClockHm(bdStartMs)),
        statusBd: item.lastStatus,
        problem: problemText,
        komponen: komponenText,
        activityPerbaikan: activityText,
        sortMs: bdStartMs,
        isOngoingOnThisDay: false,
        isCompletedOnThisDay: true,
        fleetGroup: item.fleetGroup,
      });
      continue;
    }

    let opDate = startOpDate;
    for (let step = 0; step < MAX_CARRY_OVER_DAYS; step++) {
      const dayStartMs = parseWallClockUtcMs(opDate, '06:00');
      const nextOpDate = addDaysYmdUtc(opDate, 1);
      const dayEndMs = parseWallClockUtcMs(nextOpDate, '06:00');
      if (dayStartMs === null || dayEndMs === null) break;
      if (dayStartMs >= rfuMs) break;

      const overlapStart = Math.max(bdStartMs, dayStartMs);
      const overlapEnd = Math.min(rfuMs, dayEndMs);

      if (overlapStart < overlapEnd) {
        const isFirstDay = overlapStart === bdStartMs;
        const isLastDayEndBeforeCutoff = overlapEnd < dayEndMs;
        const isCompletedExactCutoff = rfuMs === dayEndMs;

        entries.push({
          tanggal: opDate,
          unitCode: item.unitCode,
          jamBd: isFirstDay ? formatWallClockHm(bdStartMs) : '06:00',
          jamRfu: isLastDayEndBeforeCutoff ? formatWallClockHm(overlapEnd) : '06:00',
          statusBd: item.lastStatus,
          problem: problemText,
          komponen: komponenText,
          activityPerbaikan: activityText,
          sortMs: overlapStart,
          isOngoingOnThisDay: false,
          isCompletedOnThisDay: isLastDayEndBeforeCutoff || isCompletedExactCutoff,
          fleetGroup: item.fleetGroup,
        });
      }

      opDate = nextOpDate;
    }
  }

  // 2. Expand active BD records from their start operational shift date through currentOperationalDate
  for (const rec of bdRecords) {
    const startOpDate = getOperationalShiftDateForEvent(rec.tanggalBd, rec.jamBd);
    const bdStartMs = parseWallClockUtcMs(rec.tanggalBd, rec.jamBd);
    if (!startOpDate || bdStartMs === null) continue;

    const endOpDate =
      startOpDate > currentOperationalDate ? startOpDate : currentOperationalDate;
    const komponenText = formatKomponenCombined(
      rec.komponen,
      rec.subKomponen,
      rec.detailSubKomponen
    );
    const problemText = rec.keterangan ?? '';
    const activityText = rec.activityPerbaikan ?? '';

    let opDate = startOpDate;
    for (let step = 0; step < MAX_CARRY_OVER_DAYS; step++) {
      if (opDate > endOpDate) break;

      const dayStartMs = parseWallClockUtcMs(opDate, '06:00');
      const nextOpDate = addDaysYmdUtc(opDate, 1);
      const dayEndMs = parseWallClockUtcMs(nextOpDate, '06:00');
      if (dayStartMs === null || dayEndMs === null) break;

      const overlapStart = Math.max(bdStartMs, dayStartMs);
      if (overlapStart < dayEndMs) {
        const isOngoingToday = opDate === endOpDate;
        const isFirstDay = overlapStart === bdStartMs;

        entries.push({
          tanggal: opDate,
          unitCode: rec.unitCode,
          jamBd: isFirstDay ? formatWallClockHm(bdStartMs) : '06:00',
          jamRfu: isOngoingToday ? '' : '06:00',
          statusBd: rec.status,
          problem: problemText,
          komponen: komponenText,
          activityPerbaikan: activityText,
          sortMs: overlapStart,
          isOngoingOnThisDay: isOngoingToday,
          isCompletedOnThisDay: false,
          fleetGroup: rec.fleetGroup,
        });
      }

      opDate = nextOpDate;
    }
  }

  // Sort chronologically oldest operational date at top -> newest at bottom
  entries.sort((a, b) => {
    if (a.tanggal !== b.tanggal) return a.tanggal < b.tanggal ? -1 : 1;
    if (a.sortMs !== b.sortMs) return a.sortMs - b.sortMs;
    return a.unitCode.localeCompare(b.unitCode);
  });

  return entries;
}

export function buildDmcrSheetRows(params: {
  bdRecords: BreakdownRecord[];
  rfuHistory: RfuHistoryRecord[];
  currentOperationalDate?: string;
}): {
  entries: DmcrRowEntry[];
  rows: (string | number)[][];
} {
  const entries = buildDmcrEntries(params);
  const rows: (string | number)[][] = [
    DMCR_HEADERS,
    ...entries.map((e) => [
      e.tanggal,
      e.unitCode,
      e.jamBd,
      e.jamRfu,
      e.statusBd,
      e.problem,
      e.komponen,
      e.activityPerbaikan,
    ]),
  ];
  return { entries, rows };
}
