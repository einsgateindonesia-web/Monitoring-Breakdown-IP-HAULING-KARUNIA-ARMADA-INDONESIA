import { BD_STATUS_CATALOG, formatBdStatus, PART_STATUS_LABELS } from '../data/initialUnits';
import {
  BdStatus,
  BreakdownRecord,
  FleetUnit,
  PartProcurementLine,
  PartStatus,
  RfuHistoryRecord,
  ScmPartTrackingRecord,
} from '../types/fleet';

export function getCurrentTimeHHMM(): string {
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function getCurrentDateYYYYMMDD(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getOperationalShiftDateLocal(now: Date = new Date()): string {
  const dt = new Date(now.getTime());
  if (dt.getHours() < 6) {
    dt.setDate(dt.getDate() - 1);
  }
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatReadableDateId(yyyyMmDd: string): string {
  if (!yyyyMmDd) return '-';
  const parts = yyyyMmDd.split('-');
  if (parts.length !== 3) return yyyyMmDd;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function parseDateTimeToMs(dateStr?: string, timeStr?: string): number | null {
  if (!dateStr) return null;
  const parts = dateStr.trim().split('-').map(Number);
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) return null;
  const [y, m, d] = parts;
  const timeParts = (timeStr || '00:00').trim().split(':').map(Number);
  const hh = Number.isFinite(timeParts[0]) ? timeParts[0] : 0;
  const mm = Number.isFinite(timeParts[1]) ? timeParts[1] : 0;
  return new Date(y, m - 1, d, hh, mm, 0, 0).getTime();
}

export function calculateDurationMinutes(
  startDate?: string,
  startTime?: string,
  endDate?: string,
  endTime?: string,
  nowMs: number = Date.now()
): number | null {
  const startMs = parseDateTimeToMs(startDate, startTime);
  if (startMs === null) return null;
  const endMs =
    endDate && endTime
      ? parseDateTimeToMs(endDate, endTime)
      : endDate
      ? parseDateTimeToMs(endDate, '23:59')
      : nowMs;
  if (endMs === null) return null;
  const diffMin = Math.floor((endMs - startMs) / 60000);
  return Math.max(0, diffMin);
}

export function formatDurationId(minutes: number | null): string {
  if (minutes === null || !Number.isFinite(minutes) || minutes < 0) return '—';
  if (minutes < 60) return `${minutes}m`;
  const totalHours = Math.floor(minutes / 60);
  const remMins = minutes % 60;
  if (totalHours < 24) {
    return remMins > 0 ? `${totalHours}j ${remMins}m` : `${totalHours}j`;
  }
  const days = Math.floor(totalHours / 24);
  const remHours = totalHours % 24;
  return remHours > 0 ? `${days}h ${remHours}j` : `${days}h`;
}

export function getAgingSeverity(minutes: number | null): 'normal' | 'warning' | 'critical' {
  if (minutes === null) return 'normal';
  if (minutes >= 12 * 60) return 'critical';
  if (minutes >= 6 * 60) return 'warning';
  return 'normal';
}

export function isActivelyWaitingPart(status: BdStatus, partStatus?: PartStatus): boolean {
  if (partStatus === 'READY_WAREHOUSE' || partStatus === 'INSTALLED') {
    return false;
  }
  if (status === 'B1') return true;
  return (
    partStatus === 'WAITING_PR_PO' ||
    partStatus === 'PR_CREATED' ||
    partStatus === 'ORDERED' ||
    partStatus === 'IN_TRANSIT'
  );
}

export function computeBdTimeSplit(
  rec: BreakdownRecord,
  nowMs: number = Date.now()
): {
  totalMinutes: number;
  waitingPartMinutes: number;
  activeRepairMinutes: number;
  isWaitingNow: boolean;
} {
  const rawTotal = calculateDurationMinutes(rec.tanggalBd, rec.jamBd, undefined, undefined, nowMs);
  const totalMinutes = rawTotal !== null && rawTotal >= 0 ? rawTotal : 0;

  const accMins =
    typeof rec.waitingPartAccumulatedMinutes === 'number' &&
    Number.isFinite(rec.waitingPartAccumulatedMinutes)
      ? Math.max(0, rec.waitingPartAccumulatedMinutes)
      : 0;

  let activeSegMins = 0;
  const startedIso = (rec.waitingPartStartedAt ?? '').trim();
  if (startedIso) {
    const startedMs = Date.parse(startedIso);
    if (Number.isFinite(startedMs) && nowMs > startedMs) {
      activeSegMins = Math.floor((nowMs - startedMs) / 60000);
    }
  }

  const waitingPartMinutes = Math.min(totalMinutes, accMins + activeSegMins);
  const activeRepairMinutes = Math.max(0, totalMinutes - waitingPartMinutes);
  const isWaitingNow = Boolean(startedIso) || isActivelyWaitingPart(rec.status, rec.partStatus);

  return {
    totalMinutes,
    waitingPartMinutes,
    activeRepairMinutes,
    isWaitingNow,
  };
}

export function computeRfuTimeSplit(rfu: RfuHistoryRecord): {
  totalMinutes: number;
  waitingPartMinutes: number;
  activeRepairMinutes: number;
} {
  const rawTotal = calculateDurationMinutes(
    rfu.tanggalBd,
    rfu.jamBd,
    rfu.tanggalRfu,
    rfu.jamRfu
  );
  const totalMinutes =
    rawTotal !== null && rawTotal >= 0 && rawTotal <= 60 * 24 * 60 ? rawTotal : 0;
  const rawWait =
    typeof rfu.waitingPartMinutes === 'number' && Number.isFinite(rfu.waitingPartMinutes)
      ? Math.max(0, Math.round(rfu.waitingPartMinutes))
      : 0;
  const waitingPartMinutes = Math.min(totalMinutes, rawWait);
  const activeRepairMinutes = Math.max(0, totalMinutes - waitingPartMinutes);
  return { totalMinutes, waitingPartMinutes, activeRepairMinutes };
}

export function computeEtrStatus(
  tanggalBd?: string,
  jamBd?: string,
  etr?: string,
  compareMs: number = Date.now()
): {
  expectedEtrMs: number;
  isOverdue: boolean;
  deltaMinutes: number;
} | null {
  const cleanEtr = (etr ?? '').trim();
  if (!/^\d{1,2}:\d{2}$/.test(cleanEtr)) return null;
  const bdMs = parseDateTimeToMs(tanggalBd, jamBd);
  let etrMs = parseDateTimeToMs(tanggalBd, cleanEtr);
  if (bdMs === null || etrMs === null) return null;
  // Cross-midnight repair (e.g., BD 22:00 -> ETR 02:00 next day)
  if (etrMs < bdMs) {
    etrMs += 24 * 3600 * 1000;
  }
  const deltaMinutes = Math.round((compareMs - etrMs) / 60000);
  return {
    expectedEtrMs: etrMs,
    isOverdue: deltaMinutes > 0,
    deltaMinutes,
  };
}

export function normalizeMrList(list?: string[] | null): string[] {
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of list) {
    const clean = String(item ?? '').trim().toUpperCase();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    result.push(clean);
  }
  return result;
}

export function parseMrInput(raw: string): string[] {
  if (!raw) return [];
  const parts = raw.split(/[,;\r\n]+/);
  return normalizeMrList(parts);
}

export function formatMrNumbers(mrNumbers?: string[] | null, emptyFallback = '-'): string {
  const normalized = normalizeMrList(mrNumbers);
  return normalized.length > 0 ? normalized.join(', ') : emptyFallback;
}

export function getShiftRfuRecords(
  rfuHistory: RfuHistoryRecord[],
  shiftDate?: string
): RfuHistoryRecord[] {
  const effectiveShiftDate = shiftDate?.trim() || getOperationalShiftDateLocal();
  const parts = effectiveShiftDate.split('-').map(Number);
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) {
    return [];
  }
  const [y, m, d] = parts;
  const shiftStartMs = new Date(y, m - 1, d, 6, 0, 0, 0).getTime();
  const shiftEndMs = new Date(y, m - 1, d + 1, 6, 0, 0, 0).getTime();

  return rfuHistory
    .filter((rec) => {
      const hasTime = /^\d{1,2}:\d{2}$/.test((rec.jamRfu ?? '').trim());
      if (hasTime) {
        const rfuMs = parseDateTimeToMs(rec.tanggalRfu, rec.jamRfu);
        return rfuMs !== null && rfuMs >= shiftStartMs && rfuMs <= shiftEndMs;
      }
      return rec.tanggalRfu === effectiveShiftDate;
    })
    .sort((a, b) => {
      const aMs = parseDateTimeToMs(a.tanggalRfu, a.jamRfu) ?? 0;
      const bMs = parseDateTimeToMs(b.tanggalRfu, b.jamRfu) ?? 0;
      if (aMs !== bMs) return aMs - bMs;
      return a.unitCode.localeCompare(b.unitCode);
    });
}

export function formatPrPoDisplay(prNumber?: string, poNumber?: string): string {
  const pr = String(prNumber ?? '').trim().toUpperCase();
  const po = String(poNumber ?? '').trim().toUpperCase();
  if (pr && po) return `${pr} > ${po}`;
  return pr || po || '';
}

export function cleanPartLineItem(line: PartProcurementLine, fallbackIdx = 0): PartProcurementLine {
  const vendor = String(line.vendor ?? '').trim().slice(0, 100);
  const eta = String(line.eta ?? '').trim().slice(0, 80);
  return {
    id: String(line.id || `pl-${Date.now()}-${fallbackIdx}`).slice(0, 64),
    item: String(line.item ?? '').slice(0, 120),
    mr: String(line.mr ?? '').trim().toUpperCase().slice(0, 60),
    prPo: String(line.prPo ?? '').trim().slice(0, 160),
    status: String(line.status ?? '').trim().slice(0, 120),
    ...(vendor ? { vendor } : {}),
    ...(eta ? { eta } : {}),
  };
}

export function getEffectivePartLines(
  rec: Pick<
    BreakdownRecord,
    'partLines' | 'mrNumbers' | 'prNumber' | 'poNumber' | 'partName' | 'partStatus'
  >
): PartProcurementLine[] {
  if (Array.isArray(rec.partLines) && rec.partLines.length > 0) {
    return rec.partLines;
  }
  const mrs = normalizeMrList(rec.mrNumbers);
  const prPo = formatPrPoDisplay(rec.prNumber, rec.poNumber);
  const statusStr = rec.partStatus ? PART_STATUS_LABELS[rec.partStatus] ?? rec.partStatus : '';
  const itemStr = (rec.partName ?? '').trim();

  if (mrs.length > 0) {
    return mrs.map((mr, idx) => ({
      id: `legacy-${idx}-${mr}`,
      item: idx === 0 ? itemStr : '',
      mr,
      prPo: idx === 0 ? prPo : '',
      status: idx === 0 ? statusStr : '',
    }));
  }

  if (itemStr || prPo || statusStr) {
    return [
      {
        id: 'legacy-0',
        item: itemStr,
        mr: '',
        prPo,
        status: statusStr,
      },
    ];
  }

  return [];
}

export function getNonEmptyPartLines(
  rec: Pick<
    BreakdownRecord,
    'partLines' | 'mrNumbers' | 'prNumber' | 'poNumber' | 'partName' | 'partStatus'
  >
): PartProcurementLine[] {
  return getEffectivePartLines(rec).filter(
    (line) =>
      Boolean(line.item?.trim()) ||
      Boolean(line.mr.trim()) ||
      Boolean(line.prPo.trim()) ||
      Boolean(line.status.trim())
  );
}

export function deriveLegacyFieldsFromPartLines(lines: PartProcurementLine[]): {
  mrNumbers: string[];
  prNumber: string;
  poNumber: string;
  partName: string;
} {
  const mrSeen = new Set<string>();
  const mrNumbers: string[] = [];
  const prTokens: string[] = [];
  const poTokens: string[] = [];
  let firstItem = '';

  for (const line of lines) {
    const item = (line.item ?? '').trim();
    if (!firstItem && item) firstItem = item;

    const mr = line.mr.trim().toUpperCase();
    if (mr && !mrSeen.has(mr)) {
      mrSeen.add(mr);
      mrNumbers.push(mr);
    }

    const prPo = line.prPo.trim();
    if (prPo && prPo !== '-') {
      const parts = prPo.split('>').map((p) => p.trim()).filter(Boolean);
      for (const part of parts) {
        const upper = part.toUpperCase();
        if (upper.startsWith('PO') || upper.includes('PO1') || upper.includes('PO-')) {
          if (!poTokens.includes(part)) poTokens.push(part);
        } else if (upper.startsWith('PR') || upper.includes('PR1') || upper.includes('PR-')) {
          if (!prTokens.includes(part)) prTokens.push(part);
        } else if (!prTokens.includes(part)) {
          prTokens.push(part);
        }
      }
    }
  }

  return {
    mrNumbers,
    prNumber: prTokens.slice(0, 3).join(', ').slice(0, 120),
    poNumber: poTokens.slice(0, 3).join(', ').slice(0, 120),
    partName: firstItem.slice(0, 160),
  };
}

export function parseBulkExcelPartRows(rawText: string): PartProcurementLine[] {
  const rawLines = rawText
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter((l) => l.trim().length > 0);

  const parsed: PartProcurementLine[] = [];
  let seq = 0;

  for (const line of rawLines) {
    const trimmed = line.trim();
    const cols = trimmed.includes('\t')
      ? line.split('\t').map((c) => c.trim())
      : trimmed.includes('|')
      ? trimmed.split('|').map((c) => c.trim())
      : [trimmed];

    if (cols.length === 1) {
      // Single text token: skip unit title header lines like "3. PMVV166"
      if (/^\d+\.\s*[A-Z]{2,}/i.test(cols[0])) continue;
    }

    const lowerJoined = cols.join(' ').toLowerCase();
    if (
      cols.length >= 2 &&
      (cols[0].toLowerCase() === 'item' || cols[1]?.toLowerCase() === 'mr') &&
      lowerJoined.includes('status')
    ) {
      // Header row: Item | MR | PR / PO | Status
      continue;
    }

    seq += 1;
    const id = `pl-${Date.now()}-${seq}-${Math.random().toString(36).slice(2, 5)}`;

    if (cols.length >= 4) {
      parsed.push({
        id,
        item: cols[0] ?? '',
        mr: (cols[1] ?? '').toUpperCase(),
        prPo: cols[2] ?? '',
        status: cols.slice(3).join(' ').trim(),
      });
    } else if (cols.length === 3) {
      // Could be MR | PR/PO | Status (when Item column omitted)
      const col0Upper = (cols[0] ?? '').toUpperCase();
      if (col0Upper.startsWith('MR')) {
        parsed.push({
          id,
          item: '',
          mr: col0Upper,
          prPo: cols[1] ?? '',
          status: cols[2] ?? '',
        });
      } else {
        parsed.push({
          id,
          item: cols[0] ?? '',
          mr: (cols[1] ?? '').toUpperCase(),
          prPo: cols[2] ?? '',
          status: '',
        });
      }
    } else if (cols.length === 2) {
      const col0Upper = (cols[0] ?? '').toUpperCase();
      if (col0Upper.startsWith('MR')) {
        parsed.push({ id, item: '', mr: col0Upper, prPo: cols[1] ?? '', status: '' });
      } else {
        parsed.push({
          id,
          item: cols[0] ?? '',
          mr: (cols[1] ?? '').toUpperCase(),
          prPo: '',
          status: '',
        });
      }
    } else {
      const val = cols[0] ?? '';
      if (val.toUpperCase().startsWith('MR')) {
        parsed.push({ id, item: '', mr: val.toUpperCase(), prPo: '', status: '' });
      } else {
        parsed.push({ id, item: val, mr: '', prPo: '', status: '' });
      }
    }
  }

  return parsed.filter(
    (p) =>
      Boolean(p.item?.trim()) ||
      Boolean(p.mr.trim()) ||
      Boolean(p.prPo.trim()) ||
      Boolean(p.status.trim())
  );
}

export function getEstimasiReadyBdRecords(bdRecords: BreakdownRecord[]): BreakdownRecord[] {
  const statusRank = (status: BreakdownRecord['status']): number => {
    if (status === 'B1') return 0;
    const idx = BD_STATUS_CATALOG.findIndex((item) => item.code === status);
    return idx >= 0 ? idx + 1 : BD_STATUS_CATALOG.length + 1;
  };
  const fallbackNowMs = Date.now();
  return [...bdRecords].sort((a, b) => {
    const rankDiff = statusRank(a.status) - statusRank(b.status);
    if (rankDiff !== 0) return rankDiff;
    const aMs = parseDateTimeToMs(a.tanggalBd, a.jamBd) ?? fallbackNowMs;
    const bMs = parseDateTimeToMs(b.tanggalBd, b.jamBd) ?? fallbackNowMs;
    if (aMs !== bMs) return aMs - bMs;
    return a.unitCode.localeCompare(b.unitCode);
  });
}

function formatDateLocalYYYYMMDD(dt: Date): string {
  const yy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function formatTimeHHMMFromDate(dt: Date): string {
  const hh = String(dt.getHours()).padStart(2, '0');
  const mi = String(dt.getMinutes()).padStart(2, '0');
  return `${hh}:${mi}`;
}

export function getHourlyWindowRfuRecords(
  rfuHistory: RfuHistoryRecord[],
  now: Date = new Date(),
  overrideStartHHMM?: string,
  overrideEndHHMM?: string
): {
  records: RfuHistoryRecord[];
  startLabel: string;
  endLabel: string;
  defaultStart: string;
  defaultEnd: string;
} {
  const anchorHour = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    now.getHours(),
    0,
    0,
    0
  );
  const defaultStartDt = new Date(anchorHour.getTime() - 75 * 60 * 1000); // 1 jam sebelumnya - 15 menit
  const defaultEndDt = new Date(anchorHour.getTime() + 15 * 60 * 1000); // batas jam + 15 menit
  const defaultStart = formatTimeHHMMFromDate(defaultStartDt);
  const defaultEnd = formatTimeHHMMFromDate(defaultEndDt);

  const cleanStart = (overrideStartHHMM ?? '').trim();
  const cleanEnd = (overrideEndHHMM ?? '').trim();
  const hasValidStart = /^\d{2}:\d{2}$/.test(cleanStart);
  const hasValidEnd = /^\d{2}:\d{2}$/.test(cleanEnd);

  const startLabel = hasValidStart ? cleanStart : defaultStart;
  const endLabel = hasValidEnd ? cleanEnd : defaultEnd;

  const todayStr = formatDateLocalYYYYMMDD(now);
  let startMs = parseDateTimeToMs(todayStr, startLabel);
  let endMs = parseDateTimeToMs(todayStr, endLabel);

  if (startMs === null || endMs === null) {
    startMs = defaultStartDt.getTime();
    endMs = defaultEndDt.getTime();
  } else {
    // Handle cross-midnight window (e.g., 22:45 - 00:15)
    if (startMs > endMs) {
      startMs -= 24 * 3600 * 1000;
    }
    endMs += 59 * 1000 + 999; // inclusive of seconds within end minute
  }

  const records = rfuHistory
    .filter((rec) => {
      const rfuMs = parseDateTimeToMs(rec.tanggalRfu, rec.jamRfu);
      return rfuMs !== null && rfuMs >= startMs && rfuMs <= endMs;
    })
    .sort((a, b) => {
      const aMs = parseDateTimeToMs(a.tanggalRfu, a.jamRfu) ?? 0;
      const bMs = parseDateTimeToMs(b.tanggalRfu, b.jamRfu) ?? 0;
      if (aMs !== bMs) return aMs - bMs;
      return a.unitCode.localeCompare(b.unitCode);
    });

  return {
    records,
    startLabel,
    endLabel,
    defaultStart,
    defaultEnd,
  };
}

export function buildWhatsappReport(
  runningUnits: FleetUnit[],
  bdRecords: BreakdownRecord[],
  totalFleetCount: number,
  options?: {
    includeReadyUnits?: boolean;
    includePicEtr?: boolean;
    includeHourlyRfu?: boolean;
    rfuHistory?: RfuHistoryRecord[];
    rfuStartTime?: string;
    rfuEndTime?: string;
    shiftDate?: string;
  }
): string {
  const includeReadyUnits = options?.includeReadyUnits ?? true;
  const includePicEtr = options?.includePicEtr ?? true;
  const includeHourlyRfu = options?.includeHourlyRfu ?? false;
  const now = new Date();
  const nowMs = now.getTime();
  const effectiveShiftDate = options?.shiftDate?.trim() || getOperationalShiftDateLocal(now);
  const dateStr = now.toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  const timeStr = getCurrentTimeHHMM();
  const paPct =
    totalFleetCount > 0 ? ((runningUnits.length / totalFleetCount) * 100).toFixed(1) : '0.0';

  const pmscReady = runningUnits.filter((u) => u.fleetGroup === 'PMSC');
  const pmvvReady = runningUnits.filter((u) => u.fleetGroup === 'PMVV');

  const pmscTotal =
    pmscReady.length + bdRecords.filter((b) => b.fleetGroup === 'PMSC').length;
  const pmscRun = pmscReady.length;
  const pmscBd = bdRecords.filter((b) => b.fleetGroup === 'PMSC').length;

  const pmvvTotal =
    pmvvReady.length + bdRecords.filter((b) => b.fleetGroup === 'PMVV').length;
  const pmvvRun = pmvvReady.length;
  const pmvvBd = bdRecords.filter((b) => b.fleetGroup === 'PMVV').length;

  const agingOver6h = bdRecords.filter((r) => {
    const mins = calculateDurationMinutes(r.tanggalBd, r.jamBd, undefined, undefined, nowMs);
    return mins !== null && mins >= 360;
  }).length;
  const waitingPartCount = bdRecords.filter(
    (r) =>
      r.status === 'B1' ||
      getNonEmptyPartLines(r).length > 0 ||
      Boolean(r.partNote?.trim())
  ).length;

  // Group and sort BD units following BD_STATUS_CATALOG order (Distribusi Status Unit BD yang ada)
  const groupedByStatus = BD_STATUS_CATALOG.map((meta) => {
    const items = bdRecords
      .filter((rec) => rec.status === meta.code)
      .sort((a, b) => {
        const aMs = parseDateTimeToMs(a.tanggalBd, a.jamBd) ?? nowMs;
        const bMs = parseDateTimeToMs(b.tanggalBd, b.jamBd) ?? nowMs;
        if (aMs !== bMs) return aMs - bMs;
        return a.unitCode.localeCompare(b.unitCode);
      });
    return { meta, items };
  }).filter((group) => group.items.length > 0);

  const sortedBdRecords = groupedByStatus.flatMap((g) => g.items);

  const lines: string[] = [
    `*LAPORAN STATUS & UNIT BD*`,
    ``,
    `Tanggal : ${dateStr} | Pukul : ${timeStr}`,
    `Shift   : ${formatReadableDateId(effectiveShiftDate)} (06:00 - 06:00)`,
    ``,
    ``,
    `*RINGKASAN AREA DASHBOARD BD*`,
    ``,
    `Total Armada : ${totalFleetCount} Unit`,
    `Unit Running : ${runningUnits.length} Unit (${paPct}%)`,
    `Unit BD      : ${bdRecords.length} Unit (Aging ≥6j: ${agingOver6h} | Track Part/MR: ${waitingPartCount})`,
    `• PMSC : ${pmscRun}/${pmscTotal} Running (${pmscBd} BD)`,
    `• PMVV : ${pmvvRun}/${pmvvTotal} Running (${pmvvBd} BD)`,
  ];

  if (groupedByStatus.length > 0) {
    lines.push(``, ``, `*DISTRIBUSI STATUS UNIT BD YANG ADA*`, ``);
    groupedByStatus.forEach(({ meta, items }) => {
      lines.push(`• ${meta.code} - ${meta.label} : ${items.length} Unit`);
    });
  }

  lines.push(
    ``,
    ``,
    `────────────────────`,
    `*DETAIL UNIT BD PER STATUS (${bdRecords.length} UNIT)*`,
    ``
  );

  if (bdRecords.length === 0) {
    lines.push(`Tidak ada unit BD saat ini (100% Running).`);
  } else {
    groupedByStatus.forEach(({ meta, items }, groupIdx) => {
      if (groupIdx > 0) {
        lines.push(``, ``);
      }
      lines.push(`*[${meta.code}] ${meta.label} (${items.length} Unit)*`, ``);
      items.forEach((rec, idx) => {
        const lok = rec.lokasi?.trim() ? rec.lokasi.trim() : '-';
        const ket = rec.keterangan.trim() ? rec.keterangan.trim() : '-';
        const durMin = calculateDurationMinutes(rec.tanggalBd, rec.jamBd, undefined, undefined, nowMs);
        const durText = formatDurationId(durMin);

        const timeAndPic: string[] = [`Jam BD: ${rec.jamBd || '-'} (Dur: ${durText})`];
        if (rec.picMekanik?.trim()) timeAndPic.push(`PIC: ${rec.picMekanik.trim()}`);
        if (rec.etr?.trim()) {
          timeAndPic.push(
            `ETR: ${rec.etr.trim()}${rec.etrNote?.trim() ? ` (${rec.etrNote.trim()})` : ''}`
          );
        } else if (rec.etrNote?.trim()) {
          timeAndPic.push(`Ket : ${rec.etrNote.trim()}`);
        }

        const partLines = getNonEmptyPartLines(rec);

        lines.push(`${idx + 1}. *${rec.unitCode}*`);
        lines.push(`   • ${timeAndPic.join(' | ')}`);

        if (partLines.length <= 1) {
          const single = partLines[0];
          const mrText = single?.mr?.trim() || formatMrNumbers(rec.mrNumbers, '-');
          const prPoText = single?.prPo?.trim() || formatPrPoDisplay(rec.prNumber, rec.poNumber);
          const statusText =
            single?.status?.trim() || (rec.partStatus ? PART_STATUS_LABELS[rec.partStatus] : '');
          const procParts = [`MR: ${mrText}`];
          if (prPoText) procParts.push(`PR/PO: ${prPoText}`);
          if (statusText) procParts.push(`Status: ${statusText}`);
          lines.push(`   • Posisi: ${lok} | ${procParts.join(' | ')}`);
        } else {
          lines.push(`   • Posisi: ${lok}`);
          partLines.forEach((pl) => {
            const parts = [
              pl.item?.trim() ? `Item: ${pl.item.trim()}` : null,
              pl.mr.trim() ? `MR: ${pl.mr.trim()}` : null,
              pl.prPo.trim() ? `PR/PO: ${pl.prPo.trim()}` : null,
              pl.status.trim() ? `Status: ${pl.status.trim()}` : null,
            ].filter(Boolean);
            if (parts.length > 0) {
              lines.push(`     - ${parts.join(' | ')}`);
            }
          });
        }
        lines.push(`   • Ket: ${ket}`);
        if (idx < items.length - 1) {
          lines.push(``, ``);
        }
      });
    });
  }

  const estimasiReadyRecords = getEstimasiReadyBdRecords(sortedBdRecords);

  if (includePicEtr) {
    lines.push(
      ``,
      ``,
      `────────────────────`,
      `*ESTIMASI READY UNIT (${estimasiReadyRecords.length} UNIT)*`,
      ``
    );
    if (sortedBdRecords.length === 0 || estimasiReadyRecords.length === 0) {
      lines.push(`Tidak ada unit BD (seluruh unit Ready).`);
    } else {
      const estimasiOrder = [
        ...BD_STATUS_CATALOG.filter((m) => m.code === 'B1'),
        ...BD_STATUS_CATALOG.filter((m) => m.code !== 'B1'),
      ];
      const estimasiGroups = estimasiOrder
        .map((meta) => ({
          meta,
          items: estimasiReadyRecords.filter((rec) => rec.status === meta.code),
        }))
        .filter((g) => g.items.length > 0);

      let estimasiNum = 0;
      estimasiGroups.forEach(({ meta, items }, groupIdx) => {
        if (groupIdx > 0) {
          lines.push(``, `• • • • •`, ``);
        }
        lines.push(`*[${meta.code}] ${meta.label} (${items.length} Unit)*`, ``);
        items.forEach((rec, idx) => {
          estimasiNum += 1;
          const etr = rec.etr?.trim() ? rec.etr.trim() : '-';
          const etrKet = rec.etrNote?.trim() ? ` | Ket : ${rec.etrNote.trim()}` : '';
          const bdKet = rec.keterangan?.trim() ? rec.keterangan.trim() : '-';
          const lok = rec.lokasi?.trim() ? rec.lokasi.trim() : '-';
          lines.push(`${estimasiNum}. *${rec.unitCode}*`);
          lines.push(`   • Estimasi  : ${etr}${etrKet}`);
          lines.push(`   • Breakdown : ${bdKet}`);
          lines.push(`   • Lokasi    : ${lok}`);
          if (idx < items.length - 1) {
            lines.push(``, ``);
          }
        });
      });
    }
  }

  if (includeReadyUnits) {
    lines.push(
      ``,
      ``,
      `────────────────────`,
      `*DAFTAR UNIT READY / RUNNING (${runningUnits.length} UNIT)*`,
      ``
    );
    if (runningUnits.length === 0) {
      lines.push('Tidak ada unit Ready saat ini.');
    } else {
      runningUnits.forEach((unit, idx) => {
        lines.push(`${idx + 1}. ${unit.code}`);
      });
    }
  }

  if (includeHourlyRfu) {
    const rfuWindow = getHourlyWindowRfuRecords(
      options?.rfuHistory ?? [],
      now,
      options?.rfuStartTime,
      options?.rfuEndTime
    );
    lines.push(
      ``,
      ``,
      `────────────────────`,
      `*LAST RFU (${rfuWindow.records.length} UNIT)*`,
      ``
    );
    if (rfuWindow.records.length === 0) {
      lines.push(`Tidak ada unit Last RFU.`);
    } else {
      rfuWindow.records.forEach((rec, idx) => {
        const jamRfu = rec.jamRfu?.trim() ? rec.jamRfu.trim() : '-';
        const ket = rec.keterangan?.trim() ? rec.keterangan.trim() : '-';
        lines.push(`${idx + 1}. *${rec.unitCode}* — RFU: ${jamRfu}`);
        lines.push(`   • Ket: ${ket}`);
        if (idx < rfuWindow.records.length - 1) {
          lines.push(``);
        }
      });
    }
  }

  return lines.join('\n');
}

export function buildSparepartWhatsappReport(bdRecords: BreakdownRecord[]): string {
  const now = new Date();
  const nowMs = now.getTime();
  const dateStr = now.toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  const timeStr = getCurrentTimeHHMM();

  const partUnits = bdRecords.filter(
    (rec) =>
      rec.status === 'B1' ||
      getNonEmptyPartLines(rec).length > 0 ||
      Boolean(rec.partNote?.trim())
  );

  const lines: string[] = [
    `*TRACKING SPAREPART & WAITING PART (MR / PR-PO / STATUS)*`,
    `Tanggal: ${dateStr} | Pukul: ${timeStr}`,
    `Total Unit Terkait Part/MR: ${partUnits.length} Unit`,
    ``,
  ];

  if (partUnits.length === 0) {
    lines.push('Tidak ada unit BD dengan waiting part atau nomor MR/PR/PO aktif.');
  } else {
    partUnits.forEach((rec, idx) => {
      const split = computeBdTimeSplit(rec, nowMs);
      const durText = formatDurationId(split.totalMinutes);
      const waitInfo =
        split.waitingPartMinutes > 0
          ? `, Tunggu Part ${formatDurationId(split.waitingPartMinutes)}`
          : '';
      const partRows = getNonEmptyPartLines(rec);

      lines.push(
        `${idx + 1}. *${rec.unitCode}* (${rec.status}, Aging ${durText}${waitInfo})`
      );
      if (partRows.length === 0) {
        lines.push(`   • BELUM ADA MR / PR-PO`);
      } else {
        partRows.forEach((pl) => {
          const mrCol = pl.mr.trim() || '-';
          const prPoCol = pl.prPo.trim() || '-';
          const statusCol = pl.status.trim() || 'Belum Diatur';
          lines.push(`   • ${mrCol} | ${prPoCol} | ${statusCol}`);
        });
      }
      if (rec.partNote?.trim()) {
        lines.push(`   • Catatan: ${rec.partNote.trim()}`);
      }
      if (idx < partUnits.length - 1) {
        lines.push('');
      }
    });
  }

  return lines.join('\n');
}

export function getEffectiveScmLines(
  bd: BreakdownRecord,
  scmRec?: ScmPartTrackingRecord
): PartProcurementLine[] {
  if (scmRec && Array.isArray(scmRec.lines) && scmRec.lines.length > 0) {
    return scmRec.lines;
  }
  return getNonEmptyPartLines(bd);
}

export function parseBulkScmExcelRows(rawText: string): PartProcurementLine[] {
  const rawLines = rawText
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter((l) => l.trim().length > 0);

  const parsed: PartProcurementLine[] = [];
  let seq = 0;

  for (const line of rawLines) {
    const trimmed = line.trim();
    const cols = trimmed.includes('\t')
      ? line.split('\t').map((c) => c.trim())
      : trimmed.includes('|')
      ? trimmed.split('|').map((c) => c.trim())
      : [trimmed];

    if (cols.length === 1 && /^\d+\.\s*[A-Z]{2,}/i.test(cols[0])) {
      continue;
    }

    const lowerJoined = cols.join(' ').toLowerCase();
    if (
      cols.length >= 2 &&
      (lowerJoined.includes('item') || lowerJoined.includes('mr')) &&
      lowerJoined.includes('status')
    ) {
      continue;
    }

    seq += 1;
    const id = `scm-${Date.now()}-${seq}-${Math.random().toString(36).slice(2, 5)}`;

    if (cols.length >= 6) {
      parsed.push({
        id,
        item: cols[0] ?? '',
        mr: (cols[1] ?? '').toUpperCase(),
        prPo: cols[2] ?? '',
        status: cols[3] ?? '',
        vendor: cols[4] ?? '',
        eta: cols.slice(5).join(' ').trim(),
      });
    } else if (cols.length === 5) {
      parsed.push({
        id,
        item: cols[0] ?? '',
        mr: (cols[1] ?? '').toUpperCase(),
        prPo: cols[2] ?? '',
        status: cols[3] ?? '',
        vendor: cols[4] ?? '',
        eta: '',
      });
    } else if (cols.length === 4) {
      parsed.push({
        id,
        item: cols[0] ?? '',
        mr: (cols[1] ?? '').toUpperCase(),
        prPo: cols[2] ?? '',
        status: cols[3] ?? '',
      });
    } else if (cols.length === 3) {
      const col0Upper = (cols[0] ?? '').toUpperCase();
      if (col0Upper.startsWith('MR')) {
        parsed.push({
          id,
          item: '',
          mr: col0Upper,
          prPo: cols[1] ?? '',
          status: cols[2] ?? '',
        });
      } else {
        parsed.push({
          id,
          item: cols[0] ?? '',
          mr: (cols[1] ?? '').toUpperCase(),
          prPo: cols[2] ?? '',
          status: '',
        });
      }
    } else if (cols.length === 2) {
      const col0Upper = (cols[0] ?? '').toUpperCase();
      parsed.push({
        id,
        item: col0Upper.startsWith('MR') ? '' : cols[0] ?? '',
        mr: col0Upper.startsWith('MR') ? col0Upper : (cols[1] ?? '').toUpperCase(),
        prPo: '',
        status: '',
      });
    } else {
      const single = cols[0] ?? '';
      const upper = single.toUpperCase();
      parsed.push({
        id,
        item: upper.startsWith('MR') ? '' : single,
        mr: upper.startsWith('MR') ? upper : '',
        prPo: '',
        status: '',
      });
    }
  }

  return parsed;
}

export function buildScmWhatsappReport(
  b1Records: BreakdownRecord[],
  scmMap: Record<string, ScmPartTrackingRecord>
): string {
  const now = new Date();
  const nowMs = now.getTime();
  const dateStr = now.toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  const timeStr = getCurrentTimeHHMM();

  const lines: string[] = [
    `*ROLE SCM — TRACKING PART UNIT BD B1*`,
    `Tanggal: ${dateStr} | Pukul: ${timeStr}`,
    `Total Unit B1: ${b1Records.length} Unit`,
    ``,
  ];

  if (b1Records.length === 0) {
    lines.push('Tidak ada unit breakdown berstatus B1 (Waiting Part) saat ini.');
  } else {
    b1Records.forEach((rec, idx) => {
      const scmRec = scmMap[rec.id];
      const split = computeBdTimeSplit(rec, nowMs);
      const durText = formatDurationId(split.totalMinutes);
      const partRows = getEffectiveScmLines(rec, scmRec).filter(
        (l) =>
          Boolean(l.item?.trim()) ||
          Boolean(l.mr.trim()) ||
          Boolean(l.prPo.trim()) ||
          Boolean(l.status.trim()) ||
          Boolean(l.vendor?.trim()) ||
          Boolean(l.eta?.trim())
      );

      lines.push(`${idx + 1}. *${rec.unitCode}* (B1, Aging ${durText})`);
      if (partRows.length === 0) {
        lines.push(`   • Belum ada update Item / MR / PR-PO dari SCM`);
      } else {
        partRows.forEach((pl) => {
          const itemCol = pl.item?.trim() || '-';
          const mrCol = pl.mr.trim() || '-';
          const prPoCol = pl.prPo.trim() || '-';
          const statusCol = pl.status.trim() || '-';
          const vendorCol = pl.vendor?.trim() || '-';
          const etaCol = pl.eta?.trim() || '-';
          lines.push(
            `   • ${itemCol} | MR: ${mrCol} | PR/PO: ${prPoCol} | Status: ${statusCol} | Vendor: ${vendorCol} | ETA: ${etaCol}`
          );
        });
      }
      const note = scmRec?.scmNote?.trim() || rec.partNote?.trim() || '';
      if (note) {
        lines.push(`   • Catatan SCM: ${note}`);
      }
      if (idx < b1Records.length - 1) {
        lines.push('');
      }
    });
  }

  return lines.join('\n');
}

export function exportScmTrackingCsv(
  b1Records: BreakdownRecord[],
  scmMap: Record<string, ScmPartTrackingRecord>
): void {
  const nowMs = Date.now();
  const headers = [
    'NO',
    'UNIT BD',
    'GRUP',
    'TANGGAL BD',
    'JAM BD',
    'AGING BD',
    'PROBLEM / KET',
    'NAMA ITEM / PART',
    'MR',
    'PR / PO',
    'STATUS PART',
    'VENDOR',
    'ESTIMASI TIBA (ETA)',
    'CATATAN SCM',
    'UPDATE TERAKHIR SCM',
  ];

  const rows: string[] = [headers.map(escapeCsvCell).join(',')];

  b1Records.forEach((rec, idx) => {
    const scmRec = scmMap[rec.id];
    const split = computeBdTimeSplit(rec, nowMs);
    const durText = formatDurationId(split.totalMinutes);
    const partRows = getEffectiveScmLines(rec, scmRec).filter(
      (l) =>
        Boolean(l.item?.trim()) ||
        Boolean(l.mr.trim()) ||
        Boolean(l.prPo.trim()) ||
        Boolean(l.status.trim()) ||
        Boolean(l.vendor?.trim()) ||
        Boolean(l.eta?.trim())
    );
    const note = scmRec?.scmNote?.trim() || rec.partNote?.trim() || '';
    const updatedInfo = scmRec?.updatedByName ? `${scmRec.updatedByName}` : '';

    if (partRows.length === 0) {
      rows.push(
        [
          idx + 1,
          rec.unitCode,
          rec.fleetGroup,
          rec.tanggalBd,
          rec.jamBd,
          durText,
          rec.keterangan,
          '',
          '',
          '',
          '',
          '',
          '',
          note,
          updatedInfo,
        ]
          .map(escapeCsvCell)
          .join(',')
      );
    } else {
      partRows.forEach((pl, rowIdx) => {
        rows.push(
          [
            rowIdx === 0 ? idx + 1 : '',
            rowIdx === 0 ? rec.unitCode : '',
            rowIdx === 0 ? rec.fleetGroup : '',
            rowIdx === 0 ? rec.tanggalBd : '',
            rowIdx === 0 ? rec.jamBd : '',
            rowIdx === 0 ? durText : '',
            rowIdx === 0 ? rec.keterangan : '',
            pl.item ?? '',
            pl.mr ?? '',
            pl.prPo ?? '',
            pl.status ?? '',
            pl.vendor ?? '',
            pl.eta ?? '',
            rowIdx === 0 ? note : '',
            rowIdx === 0 ? updatedInfo : '',
          ]
            .map(escapeCsvCell)
            .join(',')
        );
      });
    }
  });

  const csvContent = '\uFEFF' + rows.join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `role-scm-b1-tracking-${getCurrentDateYYYYMMDD()}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

function escapeCsvCell(val: string | number): string {
  const str = String(val ?? '');
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportBoardCsv(runningUnits: FleetUnit[], bdRecords: BreakdownRecord[]): void {
  const nowMs = Date.now();
  const maxRows = Math.max(runningUnits.length, bdRecords.length, 1);
  const headers = [
    'NO',
    'UNIT RUNNING',
    '',
    'NO BD',
    'UNIT BD',
    'HM',
    'KM',
    'JAM BD',
    'TANGGAL BD',
    'DURASI BD',
    'KERJA MEKANIK',
    'TUNGGU PART',
    'POSISI / LOKASI BD',
    'ITEM / PART',
    'NOMOR MR',
    'PR / PO',
    'STATUS PART',
    'PIC MEKANIK',
    'ETR',
    'CATATAN PART',
    'KETERANGAN',
    'KOMPONEN',
    'SUB KOMPONEN',
    'DETAIL SUB KOMPONEN',
    'ACTIVITY PERBAIKAN',
    'STATUS',
  ];

  const rows: string[] = [headers.map(escapeCsvCell).join(',')];

  for (let i = 0; i < maxRows; i++) {
    const run = runningUnits[i];
    const bd = bdRecords[i];
    const split = bd ? computeBdTimeSplit(bd, nowMs) : null;
    const durStr = split ? formatDurationId(split.totalMinutes) : '';
    const repairStr = split ? formatDurationId(split.activeRepairMinutes) : '';
    const waitStr = split ? formatDurationId(split.waitingPartMinutes) : '';
    const partLines = bd ? getNonEmptyPartLines(bd) : [];
    const itemCsv = partLines.length > 0
      ? partLines.map((l) => l.item?.trim() || '').filter(Boolean).join('; ') || bd?.partName || ''
      : bd?.partName ?? '';
    const mrCsv = partLines.length > 0
      ? partLines.map((l) => l.mr.trim()).filter(Boolean).join('; ')
      : bd ? formatMrNumbers(bd.mrNumbers, '') : '';
    const prPoCsv = partLines.length > 0
      ? partLines.map((l) => l.prPo.trim() || '-').join('; ')
      : bd ? formatPrPoDisplay(bd.prNumber, bd.poNumber) : '';
    const statusCsv = partLines.length > 0
      ? partLines.map((l) => l.status.trim()).filter(Boolean).join('; ')
      : bd && bd.partStatus ? PART_STATUS_LABELS[bd.partStatus] : '';

    rows.push(
      [
        run ? i + 1 : '',
        run ? run.code : '',
        '',
        bd ? i + 1 : '',
        bd ? bd.unitCode : '',
        bd ? bd.hm ?? '' : '',
        bd ? bd.km ?? '' : '',
        bd ? bd.jamBd : '',
        bd ? bd.tanggalBd : '',
        durStr,
        repairStr,
        waitStr,
        bd ? bd.lokasi ?? '' : '',
        itemCsv,
        mrCsv,
        prPoCsv,
        statusCsv,
        bd ? bd.picMekanik ?? '' : '',
        bd ? bd.etr ?? '' : '',
        bd ? bd.partNote ?? '' : '',
        bd ? bd.keterangan : '',
        bd ? bd.komponen ?? '' : '',
        bd ? bd.subKomponen ?? '' : '',
        bd ? bd.detailSubKomponen ?? '' : '',
        bd ? bd.activityPerbaikan ?? '' : '',
        bd ? formatBdStatus(bd.status) : '',
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }

  const csvContent = '\uFEFF' + rows.join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `fleet-bd-board-${getCurrentDateYYYYMMDD()}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export function exportRfuHistoryCsv(history: RfuHistoryRecord[], fileSuffix?: string): void {
  const headers = [
    'NO',
    'TANGGAL',
    'UNIT CODE',
    'HM',
    'KM',
    'BD TIME',
    'JAM READY',
    'TANGGAL RFU',
    'STATUS CODE',
    'EST RFU',
    'POSITION',
    'PROBLEM',
    'KOMPONEN',
    'SUB KOMPONEN',
    'DETAIL SUB KOMPONEN',
    'ACTIVITY PERBAIKAN',
    'DURASI TOTAL',
    'KERJA MEKANIK',
    'TUNGGU PART',
    'ITEM / PART',
    'NOMOR MR',
    'PR / PO',
    'STATUS PART',
    'PIC MEKANIK',
    'GRUP',
  ];

  const rows: string[] = [headers.map(escapeCsvCell).join(',')];
  history.forEach((h, idx) => {
    const split = computeRfuTimeSplit(h);
    const partLines = getNonEmptyPartLines(h);
    const itemCsv = partLines.length > 0
      ? partLines.map((l) => l.item?.trim() || '').filter(Boolean).join('; ') || h.partName || ''
      : h.partName ?? '';
    const mrCsv = partLines.length > 0
      ? partLines.map((l) => l.mr.trim()).filter(Boolean).join('; ')
      : formatMrNumbers(h.mrNumbers, '');
    const prPoCsv = partLines.length > 0
      ? partLines.map((l) => l.prPo.trim() || '-').join('; ')
      : formatPrPoDisplay(h.prNumber, h.poNumber);
    const statusCsv = partLines.length > 0
      ? partLines.map((l) => l.status.trim()).filter(Boolean).join('; ')
      : h.partStatus ? PART_STATUS_LABELS[h.partStatus] ?? h.partStatus : '';
    rows.push(
      [
        idx + 1,
        h.tanggalBd,
        h.unitCode,
        h.hm ?? '',
        h.km ?? '',
        h.jamBd,
        h.jamRfu,
        h.tanggalRfu,
        formatBdStatus(h.lastStatus),
        h.etr ?? '',
        h.lokasi ?? '',
        h.keterangan,
        h.komponen ?? '',
        h.subKomponen ?? '',
        h.detailSubKomponen ?? '',
        h.activityPerbaikan ?? '',
        formatDurationId(split.totalMinutes),
        formatDurationId(split.activeRepairMinutes),
        formatDurationId(split.waitingPartMinutes),
        itemCsv,
        mrCsv,
        prPoCsv,
        statusCsv,
        h.picMekanik ?? '',
        h.fleetGroup,
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  });

  const csvContent = '\uFEFF' + rows.join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  const safeSuffix = fileSuffix?.trim() ? `-${fileSuffix.trim()}` : '';
  a.download = `riwayat-rfu${safeSuffix}-${getCurrentDateYYYYMMDD()}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

const IGNORED_HEADERS = new Set([
  'NO',
  'UNIT',
  'UNIT RUNNING',
  'UNIT BD',
  'KODE UNIT',
  'KODE',
  'ARMADA',
  'POPULASI',
  'GRUP',
]);

export function parseFleetPopulationText(rawText: string): {
  codes: string[];
  duplicateInInput: number;
} {
  const lines = rawText.split(/\r?\n/);
  const seen = new Set<string>();
  const codes: string[] = [];
  let duplicateInInput = 0;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    // Support Tab (Excel paste), Comma, or Semicolon separated columns
    const cells = line
      .split(/[\t,;]+/)
      .map((c) => c.replace(/^["']|["']$/g, '').trim())
      .filter(Boolean);

    if (cells.length === 0) continue;

    // If first cell is purely numeric (row number NO) and there is a second cell, take second cell
    let candidate = cells[0];
    if (/^\d+$/.test(cells[0]) && cells.length >= 2) {
      candidate = cells[1];
    }

    const normalized = candidate.toUpperCase().replace(/\s+/g, ' ').trim();
    if (!normalized || IGNORED_HEADERS.has(normalized) || /^\d+$/.test(normalized)) {
      continue;
    }

    if (seen.has(normalized)) {
      duplicateInInput += 1;
      continue;
    }

    seen.add(normalized);
    codes.push(normalized);
  }

  return { codes, duplicateInInput };
}

export function exportPopulationCsv(masterUnits: FleetUnit[]): void {
  const headers = ['NO', 'KODE UNIT', 'GRUP'];
  const rows: string[] = [headers.map(escapeCsvCell).join(',')];

  masterUnits.forEach((u, idx) => {
    rows.push([idx + 1, u.code, u.fleetGroup].map(escapeCsvCell).join(','));
  });

  const csvContent = '\uFEFF' + rows.join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `populasi-unit-${getCurrentDateYYYYMMDD()}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}
