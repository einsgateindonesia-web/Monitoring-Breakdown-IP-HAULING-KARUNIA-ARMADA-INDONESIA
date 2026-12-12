import {
  BD_STATUS_CATALOG,
  BD_STATUS_LABELS,
  PART_STATUS_LABELS,
  detectFleetGroup,
  formatBdStatus,
  normalizeBdStatus,
  normalizePartStatus,
} from '../data/initialUnits';
import {
  AuditLogEntry,
  BdStatus,
  BreakdownRecord,
  FleetGroup,
  FleetUnit,
  HourlySlotOverride,
  PartStatus,
  RfuHistoryRecord,
  ScmPartTrackingRecord,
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
  getEffectiveScmLines,
  getNonEmptyPartLines,
  isActivelyWaitingPart,
  normalizeMrList,
  parseMrInput,
} from '../utils/fleetUtils';
import { buildHistoricalTimeline } from '../utils/historicalBdUtils';
import { buildHourlyShiftRows, getCurrentOperationalShiftDate } from '../utils/hourlyShiftUtils';
import { buildDmcrSheetRows } from '../utils/dmcrUtils';
import {
  AppsScriptSyncPayload,
  pushSyncViaAppsScript,
  readTabsViaAppsScript,
} from './appsScriptBridge';

export const MASTER_SPREADSHEET_DEFAULT_TITLE =
  'Master Data Monitoring Breakdown & RFU — IP HAULING KAI';

export const SHEET_TABS = [
  'Ringkasan',
  'Unit_BD_Aktif',
  'Riwayat_RFU',
  'Rekap_BD_RFU',
  'DMCR',
  'ROLE_SCM',
  'Detail_Part',
  'PA_Per_Jam',
  'Populasi_Unit',
  'Log_Aktivitas',
] as const;

export type MasterSheetTabName = (typeof SHEET_TABS)[number];

export class SheetsApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'SheetsApiError';
    this.status = status;
  }
}

export function extractSpreadsheetIdFromInput(rawInput: string): string | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;
  const urlMatch = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]{10,128})/);
  if (urlMatch?.[1]) return urlMatch[1];
  if (/^[a-zA-Z0-9_-]{15,128}$/.test(trimmed)) return trimmed;
  return null;
}

export function buildSpreadsheetUrl(spreadsheetId: string): string {
  return `https://docs.google.com/spreadsheets/d/${encodeURIComponent(spreadsheetId)}/edit`;
}

function quoteSheetRange(sheetTitle: string, range = 'A1:AZ'): string {
  const safe = sheetTitle.replace(/'/g, "''");
  return `'${safe}'!${range}`;
}

async function sheetsFetch<T>(
  url: string,
  accessToken: string,
  options: RequestInit = {}
): Promise<T> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeoutId = controller ? setTimeout(() => controller.abort(), 90_000) : null;
  let res: Response;
  try {
    res = await fetch(url, {
      ...options,
      signal: controller?.signal,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        ...(options.headers ?? {}),
      },
    });
  } catch (err) {
    const isAbort =
      typeof err === 'object' &&
      err !== null &&
      'name' in err &&
      (err as { name?: unknown }).name === 'AbortError';
    throw new SheetsApiError(
      isAbort
        ? 'Koneksi ke Google Sheets melebihi batas waktu (90 detik). Periksa internet lalu ulangi sinkronisasi.'
        : 'Gagal menghubungi server Google Sheets. Periksa koneksi internet Anda.',
      isAbort ? 408 : 0
    );
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }

  if (!res.ok) {
    let message = `Google Sheets API error (${res.status})`;
    try {
      const errJson = (await res.json()) as { error?: { message?: string } };
      if (errJson?.error?.message) {
        message = errJson.error.message;
      }
    } catch {
      // ignore json parse failure
    }
    throw new SheetsApiError(message, res.status);
  }

  return (await res.json()) as T;
}

interface SpreadsheetMetadataResponse {
  spreadsheetId: string;
  spreadsheetUrl?: string;
  properties?: { title?: string };
  sheets?: Array<{
    properties?: {
      sheetId?: number;
      title?: string;
    };
  }>;
}

interface BatchGetValuesResponse {
  spreadsheetId: string;
  valueRanges?: Array<{
    range?: string;
    values?: unknown[][];
  }>;
}

interface SheetsColor {
  red: number;
  green: number;
  blue: number;
}

function hexColor(hex: string): SheetsColor {
  const clean = hex.replace('#', '');
  const num = parseInt(clean, 16);
  return {
    red: ((num >> 16) & 255) / 255,
    green: ((num >> 8) & 255) / 255,
    blue: (num & 255) / 255,
  };
}

const SHEET_COLORS = {
  navy: hexColor('#0F172A'),
  slateDark: hexColor('#1E293B'),
  slateText: hexColor('#1E293B'),
  slateMuted: hexColor('#475569'),
  slateSoft: hexColor('#F1F5F9'),
  zebra: hexColor('#F8FAFC'),
  white: hexColor('#FFFFFF'),
  borderLight: hexColor('#CBD5E1'),
  borderHeader: hexColor('#334155'),
  borderSection: hexColor('#94A3B8'),
  // Badges & status highlights
  greenBg: hexColor('#DCFCE7'),
  greenText: hexColor('#166534'),
  redBg: hexColor('#FEE2E2'),
  redText: hexColor('#991B1B'),
  roseBg: hexColor('#FFE4E6'),
  roseText: hexColor('#BE123C'),
  amberBg: hexColor('#FEF3C7'),
  amberText: hexColor('#92400E'),
  blueBg: hexColor('#DBEAFE'),
  blueText: hexColor('#1E40AF'),
  skyBg: hexColor('#E0F2FE'),
  skyText: hexColor('#0369A1'),
  indigoBg: hexColor('#E0E7FF'),
  indigoText: hexColor('#3730A3'),
  violetBg: hexColor('#EDE9FE'),
  violetText: hexColor('#5B21B6'),
  tealBg: hexColor('#CCFBF1'),
  tealText: hexColor('#115E59'),
  orangeBg: hexColor('#FFEDD5'),
  orangeText: hexColor('#9A3412'),
  // Grouped header & soft row tints
  headerEmerald: hexColor('#047857'),
  headerIndigo: hexColor('#3730A3'),
  headerTeal: hexColor('#0F766E'),
  headerCrimson: hexColor('#991B1B'),
  headerAmber: hexColor('#B45309'),
  rowRedSoft: hexColor('#FFF1F2'),
  rowAmberSoft: hexColor('#FFFBEB'),
  rowVioletSoft: hexColor('#F5F3FF'),
  rowSkySoft: hexColor('#F0F9FF'),
  dividerSlate: hexColor('#64748B'),
};

const TAB_COLORS: Record<MasterSheetTabName, SheetsColor> = {
  Ringkasan: hexColor('#0F172A'),
  Unit_BD_Aktif: hexColor('#DC2626'),
  Riwayat_RFU: hexColor('#059669'),
  Rekap_BD_RFU: hexColor('#0284C7'),
  DMCR: hexColor('#0369A1'),
  ROLE_SCM: hexColor('#D97706'),
  Detail_Part: hexColor('#2563EB'),
  PA_Per_Jam: hexColor('#4F46E5'),
  Populasi_Unit: hexColor('#0D9488'),
  Log_Aktivitas: hexColor('#475569'),
};

function makeThinBorder(color: SheetsColor) {
  return { style: 'SOLID', color };
}

function makeAllBorders(color: SheetsColor) {
  const b = makeThinBorder(color);
  return { top: b, bottom: b, left: b, right: b, innerHorizontal: b, innerVertical: b };
}

function makeCellStyleRequest(
  sheetId: number,
  startRowIndex: number,
  endRowIndex: number,
  startColumnIndex: number,
  endColumnIndex: number,
  options: {
    bg?: SheetsColor;
    fg?: SheetsColor;
    bold?: boolean;
    italic?: boolean;
    fontSize?: number;
    hAlign?: 'LEFT' | 'CENTER' | 'RIGHT';
    vAlign?: 'TOP' | 'MIDDLE' | 'BOTTOM';
    numberFormat?: { type: 'NUMBER' | 'PERCENT'; pattern: string };
  }
) {
  const userEnteredFormat: Record<string, unknown> = {
    wrapStrategy: 'WRAP',
    verticalAlignment: options.vAlign ?? 'MIDDLE',
  };
  const fields: string[] = [
    'userEnteredFormat.wrapStrategy',
    'userEnteredFormat.verticalAlignment',
  ];

  if (options.bg) {
    userEnteredFormat.backgroundColor = options.bg;
    fields.push('userEnteredFormat.backgroundColor');
  }
  if (options.hAlign) {
    userEnteredFormat.horizontalAlignment = options.hAlign;
    fields.push('userEnteredFormat.horizontalAlignment');
  }
  if (options.numberFormat) {
    userEnteredFormat.numberFormat = options.numberFormat;
    fields.push('userEnteredFormat.numberFormat');
  }

  if (options.fg || options.bold !== undefined || options.italic !== undefined || options.fontSize !== undefined) {
    const textFormat: Record<string, unknown> = {
      fontFamily: 'Roboto',
    };
    fields.push('userEnteredFormat.textFormat.fontFamily');
    if (options.fg) {
      textFormat.foregroundColor = options.fg;
      fields.push('userEnteredFormat.textFormat.foregroundColor');
    }
    if (options.bold !== undefined) {
      textFormat.bold = options.bold;
      fields.push('userEnteredFormat.textFormat.bold');
    }
    if (options.italic !== undefined) {
      textFormat.italic = options.italic;
      fields.push('userEnteredFormat.textFormat.italic');
    }
    if (options.fontSize !== undefined) {
      textFormat.fontSize = Math.round(options.fontSize);
      fields.push('userEnteredFormat.textFormat.fontSize');
    }
    userEnteredFormat.textFormat = textFormat;
  }

  return {
    repeatCell: {
      range: {
        sheetId,
        startRowIndex,
        endRowIndex,
        startColumnIndex,
        endColumnIndex,
      },
      cell: { userEnteredFormat },
      fields: fields.join(','),
    },
  };
}

export async function createOfficialMasterSpreadsheet(
  accessToken: string,
  title = MASTER_SPREADSHEET_DEFAULT_TITLE
): Promise<{
  spreadsheetId: string;
  spreadsheetUrl: string;
  spreadsheetTitle: string;
}> {
  const created = await sheetsFetch<SpreadsheetMetadataResponse>(
    'https://sheets.googleapis.com/v4/spreadsheets',
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        properties: {
          title,
        },
        sheets: SHEET_TABS.map((tabTitle, index) => ({
          properties: {
            title: tabTitle,
            index,
            gridProperties: {
              frozenRowCount: 1,
            },
          },
        })),
      }),
    }
  );

  const id = created.spreadsheetId;
  return {
    spreadsheetId: id,
    spreadsheetUrl: created.spreadsheetUrl || buildSpreadsheetUrl(id),
    spreadsheetTitle: created.properties?.title || title,
  };
}

export interface SyncWorkspaceSheetsParams {
  accessToken?: string;
  appsScriptUrl?: string;
  appsScriptSecret?: string;
  spreadsheetId: string;
  masterUnits: FleetUnit[];
  runningUnits: FleetUnit[];
  bdRecords: BreakdownRecord[];
  rfuHistory: RfuHistoryRecord[];
  hourlyOverrides: Record<string, HourlySlotOverride>;
  scmTrackingMap?: Record<string, ScmPartTrackingRecord>;
  auditLogs?: AuditLogEntry[];
  targetPaPct: number;
  activeShiftDate: string;
}

export interface SyncWorkspaceSheetsResult {
  spreadsheetId: string;
  spreadsheetUrl: string;
  spreadsheetTitle: string;
  lastRowSummary: string;
  counts: {
    activeBd: number;
    rfuHistory: number;
    rekapBdRfu: number;
    dmcrRows: number;
    scmRows: number;
    detailPartRows: number;
    hourlyRows: number;
    population: number;
    auditRows: number;
  };
}

export async function syncAllDataToSingleSpreadsheet(
  params: SyncWorkspaceSheetsParams
): Promise<SyncWorkspaceSheetsResult> {
  const {
    accessToken,
    appsScriptUrl,
    appsScriptSecret,
    spreadsheetId,
    masterUnits,
    runningUnits,
    bdRecords,
    rfuHistory,
    hourlyOverrides,
    scmTrackingMap = {},
    auditLogs = [],
    targetPaPct,
    activeShiftDate,
  } = params;

  const useAppsScript = Boolean(appsScriptUrl?.trim());
  if (!useAppsScript && !accessToken) {
    throw new SheetsApiError('Sesi akses Google Sheets belum aktif.', 401);
  }

  const nowMs = Date.now();
  const todayStr = getCurrentDateYYYYMMDD();
  const nowTimeStr = getCurrentTimeHHMM();

  // 2. Build Sheet 1: Ringkasan
  const totalPop = masterUnits.length;
  const livePaPct = totalPop > 0 ? Number(((runningUnits.length / totalPop) * 100).toFixed(1)) : 0;
  const pmscRun = runningUnits.filter((u) => u.fleetGroup === 'PMSC').length;
  const pmscBd = bdRecords.filter((b) => b.fleetGroup === 'PMSC').length;
  const pmvvRun = runningUnits.filter((u) => u.fleetGroup === 'PMVV').length;
  const pmvvBd = bdRecords.filter((b) => b.fleetGroup === 'PMVV').length;

  let activeRepairMinsTotal = 0;
  let waitingPartMinsTotal = 0;
  let overdueEtrCount = 0;
  for (const rec of bdRecords) {
    const split = computeBdTimeSplit(rec, nowMs);
    activeRepairMinsTotal += split.activeRepairMinutes;
    waitingPartMinsTotal += split.waitingPartMinutes;
    if (rec.etr?.trim()) {
      const etrEval = computeEtrStatus(rec.tanggalBd, rec.jamBd, rec.etr, nowMs);
      if (etrEval?.isOverdue) overdueEtrCount += 1;
    }
  }
  for (const rfu of rfuHistory) {
    const split = computeRfuTimeSplit(rfu);
    activeRepairMinsTotal += split.activeRepairMinutes;
    waitingPartMinsTotal += split.waitingPartMinutes;
  }

  const timeline = buildHistoricalTimeline(bdRecords, rfuHistory, nowMs);
  const repeatEventById = new Map<string, boolean>();
  for (const ev of timeline) {
    repeatEventById.set(ev.id, ev.isRepeatBd);
  }
  const totalRepeatCount = timeline.filter((ev) => ev.isRepeatBd).length;

  const b1ScmRecords = bdRecords.filter((rec) => rec.status === 'B1');
  const pmscTotal = pmscRun + pmscBd;
  const pmvvTotal = pmvvRun + pmvvBd;
  const pmscPaPct = pmscTotal > 0 ? Number(((pmscRun / pmscTotal) * 100).toFixed(1)) : 0;
  const pmvvPaPct = pmvvTotal > 0 ? Number(((pmvvRun / pmvvTotal) * 100).toFixed(1)) : 0;

  const activeStatusBreakdown = BD_STATUS_CATALOG.map((meta) => {
    const count = bdRecords.filter((r) => r.status === meta.code).length;
    return { code: meta.code, label: meta.label, count };
  }).filter((item) => item.count > 0);

  // Build 2-panel executive dashboard layout on Ringkasan (Cols A-C = KPI Live, Col D = Gutter, Cols E-G = Armada & Status BD)
  const leftTableRows: Array<[string, string | number, string]> = [
    ['METRIK OPERASIONAL', 'NILAI', 'KETERANGAN / TARGET'],
    ['Total Populasi Armada', totalPop, 'Unit terdaftar aktif'],
    ['Unit Running Saat Ini', runningUnits.length, `${livePaPct.toFixed(1)}% siap operasi`],
    ['Unit Breakdown (BD) Aktif', bdRecords.length, `Overdue ETR: ${overdueEtrCount} unit`],
    ['Unit BD B1 (Waiting Part / SCM)', b1ScmRecords.length, 'Dipantau khusus di tab ROLE_SCM'],
    [
      'Physical Availability (PA %)',
      livePaPct,
      `Target: ${targetPaPct.toFixed(1)}% (${livePaPct >= targetPaPct ? 'MEMENUHI TARGET' : 'DI BAWAH TARGET'})`,
    ],
    ['Total Riwayat RFU & Histori BD', rfuHistory.length, 'Rekap perbaikan selesai'],
    ['Repeat BD (<= 72 Jam)', totalRepeatCount, totalRepeatCount > 0 ? 'Perlu perhatian khusus' : 'Terkendali'],
    ['Akumulasi Kerja Mekanik (Menit)', activeRepairMinsTotal, formatDurationId(activeRepairMinsTotal)],
    ['Akumulasi Tunggu Part (Menit)', waitingPartMinsTotal, formatDurationId(waitingPartMinsTotal)],
    ['Total Log Aktivitas Tim', auditLogs.length, 'Tercatat di tab Log_Aktivitas'],
  ];

  const rightTableRows: Array<[string, string | number, string]> = [
    ['ARMADA / KATEGORI', 'KOMPOSISI', 'PA / KETERANGAN'],
    ['Armada PMSC', `${pmscRun} Run / ${pmscBd} BD`, `PA ${pmscPaPct.toFixed(1)}% (${pmscTotal} unit)`],
    ['Armada PMVV', `${pmvvRun} Run / ${pmvvBd} BD`, `PA ${pmvvPaPct.toFixed(1)}% (${pmvvTotal} unit)`],
    [`DISTRIBUSI STATUS BD AKTIF (${bdRecords.length} UNIT)`, '', ''],
    ['KODE & STATUS BD', 'JUMLAH', 'PORSI DARI TOTAL BD'],
    ...(activeStatusBreakdown.length > 0
      ? activeStatusBreakdown.map(
          (st): [string, number, string] => [
            `${st.code} - ${st.label}`,
            st.count,
            bdRecords.length > 0
              ? `${((st.count / bdRecords.length) * 100).toFixed(1)}% dari BD aktif`
              : '0.0%',
          ]
        )
      : [['Tidak ada unit BD aktif', 0, '100% Armada Running'] as [string, number, string]]),
  ];

  const totalRingkasanBodyRows = Math.max(leftTableRows.length, rightTableRows.length);
  const ringkasanRows: (string | number)[][] = [
    ['DASHBOARD MONITORING BREAKDOWN & RFU — IP HAULING KAI', '', '', '', '', '', ''],
    [
      `Sinkronisasi Terakhir: ${todayStr} ${nowTimeStr}  |  Shift Aktif: ${formatReadableDateId(activeShiftDate)}  |  Target PA: ${targetPaPct.toFixed(1)}%  |  PT Karunia Armada Indonesia`,
      '',
      '',
      '',
      '',
      '',
      '',
    ],
    ['', '', '', '', '', '', ''],
    ['RINGKASAN KINERJA & KPI LIVE', '', '', '', 'KOMPOSISI ARMADA & STATUS BD', '', ''],
  ];

  for (let i = 0; i < totalRingkasanBodyRows; i++) {
    const left = leftTableRows[i] ?? ['', '', ''];
    const right = rightTableRows[i] ?? ['', '', ''];
    ringkasanRows.push([left[0], left[1], left[2], '', right[0], right[1], right[2]]);
  }

  // 3. Build Sheet 2: Unit_BD_Aktif
  const bdRows: (string | number)[][] = [
    [
      'No',
      'ID',
      'Kode Unit',
      'Grup Armada',
      'Tanggal BD',
      'Jam BD',
      'Durasi Total',
      'Durasi Total (Menit)',
      'Kerja Mekanik (Menit)',
      'Tunggu Part (Menit)',
      'Kode Status',
      'Status BD',
      'Lokasi / Posisi',
      'Nomor MR',
      'Nomor PR',
      'Nomor PO',
      'Status Part',
      'Nama Part Utama',
      'Catatan Part',
      'PIC Mekanik',
      'ETR',
      'Ket. Estimasi Ready',
      'Keterangan Problem',
      'Aksi (BD / RFU / BATAL)',
      'Terakhir Diubah',
      'HM',
      'KM',
      'Komponen',
      'Sub Komponen',
      'Detail Sub Komponen',
      'Activity Perbaikan',
    ],
  ];
  bdRecords.forEach((rec, idx) => {
    const split = computeBdTimeSplit(rec, nowMs);
    const lines = getNonEmptyPartLines(rec);
    const hasMulti = lines.length > 1;
    const mrSheet = hasMulti
      ? lines.map((l) => l.mr || '-').join('\n')
      : formatMrNumbers(rec.mrNumbers, '');
    const prSheet = hasMulti
      ? lines.map((l) => l.prPo || '-').join('\n')
      : rec.prNumber ?? '';
    const poSheet = hasMulti ? '' : rec.poNumber ?? '';
    const statusSheet = hasMulti
      ? lines.map((l) => l.status || '-').join('\n')
      : rec.partStatus
      ? PART_STATUS_LABELS[rec.partStatus] ?? rec.partStatus
      : '';
    const itemSheet = hasMulti
      ? lines.map((l) => l.item?.trim() || '').filter(Boolean).join('\n') || (rec.partName ?? '')
      : rec.partName ?? '';

    bdRows.push([
      idx + 1,
      rec.id,
      rec.unitCode,
      rec.fleetGroup,
      rec.tanggalBd,
      rec.jamBd,
      formatDurationId(split.totalMinutes),
      split.totalMinutes,
      split.activeRepairMinutes,
      split.waitingPartMinutes,
      rec.status,
      BD_STATUS_LABELS[rec.status] ?? rec.status,
      rec.lokasi ?? '',
      mrSheet,
      prSheet,
      poSheet,
      statusSheet,
      itemSheet,
      rec.partNote ?? '',
      rec.picMekanik ?? '',
      rec.etr ?? '',
      rec.etrNote ?? '',
      rec.keterangan ?? '',
      'BD',
      rec.updatedAt ?? '',
      rec.hm ?? '',
      rec.km ?? '',
      rec.komponen ?? '',
      rec.subKomponen ?? '',
      rec.detailSubKomponen ?? '',
      rec.activityPerbaikan ?? '',
    ]);
  });

  // 4. Build Sheet 3: Riwayat_RFU
  const rfuRows: (string | number)[][] = [
    [
      'No',
      'ID',
      'Kode Unit',
      'Grup Armada',
      'Tanggal BD',
      'Jam BD',
      'Tanggal RFU',
      'Jam RFU',
      'Durasi Total',
      'Durasi Total (Menit)',
      'Kerja Mekanik (Menit)',
      'Tunggu Part (Menit)',
      'Status Terakhir',
      'Lokasi / Posisi',
      'Nomor MR',
      'Nomor PR',
      'Nomor PO',
      'Status Part',
      'Nama Part Utama',
      'Komponen',
      'Sub Komponen',
      'Detail Sub Komponen',
      'Activity Perbaikan',
      'PIC Mekanik',
      'ETR',
      'Ket. Estimasi Ready',
      'Keterangan Problem',
      'Repeat BD <=72 Jam',
      'HM',
      'KM',
    ],
  ];
  rfuHistory.forEach((item, idx) => {
    const split = computeRfuTimeSplit(item);
    const isRepeat = repeatEventById.get(item.id) ?? false;
    const lines = getNonEmptyPartLines(item);
    const hasMulti = lines.length > 1;
    const mrSheet = hasMulti
      ? lines.map((l) => l.mr || '-').join('\n')
      : formatMrNumbers(normalizeMrList(item.mrNumbers), '');
    const prSheet = hasMulti
      ? lines.map((l) => l.prPo || '-').join('\n')
      : item.prNumber ?? '';
    const poSheet = hasMulti ? '' : item.poNumber ?? '';
    const statusSheet = hasMulti
      ? lines.map((l) => l.status || '-').join('\n')
      : item.partStatus
      ? PART_STATUS_LABELS[item.partStatus] ?? item.partStatus
      : '';
    const itemSheet = hasMulti
      ? lines.map((l) => l.item?.trim() || '').filter(Boolean).join('\n') || (item.partName ?? '')
      : item.partName ?? '';

    rfuRows.push([
      idx + 1,
      item.id,
      item.unitCode,
      item.fleetGroup,
      item.tanggalBd,
      item.jamBd,
      item.tanggalRfu,
      item.jamRfu,
      formatDurationId(split.totalMinutes),
      split.totalMinutes,
      split.activeRepairMinutes,
      split.waitingPartMinutes,
      formatBdStatus(item.lastStatus),
      item.lokasi ?? '',
      mrSheet,
      prSheet,
      poSheet,
      statusSheet,
      itemSheet,
      item.komponen ?? '',
      item.subKomponen ?? '',
      item.detailSubKomponen ?? '',
      item.activityPerbaikan ?? '',
      item.picMekanik ?? '',
      item.etr ?? '',
      item.etrNote ?? '',
      item.keterangan ?? '',
      isRepeat ? 'YA (Repeat <=72j)' : 'Normal',
      item.hm ?? '',
      item.km ?? '',
    ]);
  });

  // 4a. Build Sheet 4: Rekap_BD_RFU (Chronological combined BD Aktif + Riwayat RFU, exact 14 requested columns)
  interface RekapCombinedItem {
    sortKey: string;
    tanggalBd: string;
    isRfu: boolean;
    statusCode: BdStatus;
    fleetGroup: FleetGroup;
    row: (string | number)[];
  }
  const rekapCombined: RekapCombinedItem[] = [];

  bdRecords.forEach((rec) => {
    rekapCombined.push({
      sortKey: `${rec.tanggalBd || '9999-99-99'} ${rec.jamBd || '00:00'} ${rec.unitCode}`,
      tanggalBd: rec.tanggalBd ?? '',
      isRfu: false,
      statusCode: rec.status,
      fleetGroup: rec.fleetGroup,
      row: [
        rec.tanggalBd ?? '',
        rec.unitCode,
        rec.hm ?? '',
        rec.km ?? '',
        rec.jamBd ?? '',
        '',
        rec.status,
        rec.etr ?? '',
        rec.lokasi ?? '',
        rec.keterangan ?? '',
        rec.komponen ?? '',
        rec.subKomponen ?? '',
        rec.detailSubKomponen ?? '',
        rec.activityPerbaikan ?? '',
      ],
    });
  });

  rfuHistory.forEach((item) => {
    rekapCombined.push({
      sortKey: `${item.tanggalBd || '9999-99-99'} ${item.jamBd || '00:00'} ${item.unitCode}`,
      tanggalBd: item.tanggalBd ?? '',
      isRfu: true,
      statusCode: item.lastStatus,
      fleetGroup: item.fleetGroup,
      row: [
        item.tanggalBd ?? '',
        item.unitCode,
        item.hm ?? '',
        item.km ?? '',
        item.jamBd ?? '',
        item.jamRfu ?? '',
        item.lastStatus,
        item.etr ?? '',
        item.lokasi ?? '',
        item.keterangan ?? '',
        item.komponen ?? '',
        item.subKomponen ?? '',
        item.detailSubKomponen ?? '',
        item.activityPerbaikan ?? '',
      ],
    });
  });

  rekapCombined.sort((a, b) => (a.sortKey < b.sortKey ? -1 : a.sortKey > b.sortKey ? 1 : 0));

  const rekapRows: (string | number)[][] = [
    [
      'TANGGAL',
      'UNIT CODE',
      'HM',
      'KM',
      'BD TIME',
      'JAM READY',
      'STATUS CODE',
      'EST RFU',
      'POSITION',
      'PROBLEM',
      'KOMPONEN',
      'SUB KOMPONEN',
      'DETAIL SUB KOMPONEN',
      'ACTIVITY PERBAIKAN',
    ],
    ...rekapCombined.map((item) => item.row),
  ];

  // 4a-bis. Build Sheet 4b: DMCR (Daily operational 06:00-06:00 breakdown log, oldest to newest)
  const { entries: dmcrEntries, rows: dmcrRows } = buildDmcrSheetRows({
    bdRecords,
    rfuHistory,
  });

  // 4b. Build Sheet 4: ROLE_SCM (B1 Waiting Part Tracking & Vendor/ETA)
  const scmRows: (string | number)[][] = [
    [
      'No',
      'ID BD',
      'Kode Unit',
      'Grup Armada',
      'Tanggal BD',
      'Jam BD',
      'Aging BD',
      'Problem / Ket',
      'Nama Item / Part',
      'Nomor MR',
      'PR / PO',
      'Status Part',
      'Vendor',
      'Estimasi Tiba (ETA)',
      'Catatan SCM',
      'Update Terakhir SCM',
      'Petugas Update SCM',
    ],
  ];
  let scmRowNo = 0;
  b1ScmRecords.forEach((rec) => {
    const scmRec = scmTrackingMap[rec.id];
    const split = computeBdTimeSplit(rec, nowMs);
    const durText = formatDurationId(split.totalMinutes);
    const partLines = getEffectiveScmLines(rec, scmRec).filter(
      (l) =>
        Boolean(l.item?.trim()) ||
        Boolean(l.mr.trim()) ||
        Boolean(l.prPo.trim()) ||
        Boolean(l.status.trim()) ||
        Boolean(l.vendor?.trim()) ||
        Boolean(l.eta?.trim())
    );
    const scmNote = scmRec?.scmNote?.trim() || rec.partNote?.trim() || '';
    const updatedAtText = scmRec?.updatedAt
      ? new Date(scmRec.updatedAt).toLocaleString('id-ID')
      : '';
    const updatedByName = scmRec?.updatedByName ?? '';

    if (partLines.length === 0) {
      scmRowNo += 1;
      scmRows.push([
        scmRowNo,
        rec.id,
        rec.unitCode,
        rec.fleetGroup,
        rec.tanggalBd,
        rec.jamBd,
        durText,
        rec.keterangan ?? '',
        '',
        '',
        '',
        '',
        '',
        '',
        scmNote,
        updatedAtText,
        updatedByName,
      ]);
    } else {
      partLines.forEach((pl) => {
        scmRowNo += 1;
        scmRows.push([
          scmRowNo,
          rec.id,
          rec.unitCode,
          rec.fleetGroup,
          rec.tanggalBd,
          rec.jamBd,
          durText,
          rec.keterangan ?? '',
          pl.item ?? '',
          pl.mr ?? '',
          pl.prPo ?? '',
          pl.status ?? '',
          pl.vendor ?? '',
          pl.eta ?? '',
          scmNote,
          updatedAtText,
          updatedByName,
        ]);
      });
    }
  });

  // 4c. Build Sheet 5: Detail_Part (Normalized 1 row per part line across BD Aktif & Riwayat RFU)
  const detailPartRows: (string | number)[][] = [
    [
      'No',
      'Sumber',
      'ID Record',
      'Kode Unit',
      'Grup Armada',
      'Tanggal BD',
      'Jam BD',
      'Status BD / Akhir',
      'Nama Item / Part',
      'Nomor MR',
      'PR / PO',
      'Status Part',
      'Vendor',
      'Estimasi Tiba (ETA)',
      'Catatan Part / SCM',
    ],
  ];
  let detailPartNo = 0;
  bdRecords.forEach((rec) => {
    const scmRec = rec.status === 'B1' ? scmTrackingMap[rec.id] : undefined;
    const lines = (
      rec.status === 'B1'
        ? getEffectiveScmLines(rec, scmRec)
        : getNonEmptyPartLines(rec)
    ).filter(
      (l) =>
        Boolean(l.item?.trim()) ||
        Boolean(l.mr.trim()) ||
        Boolean(l.prPo.trim()) ||
        Boolean(l.status.trim()) ||
        Boolean(l.vendor?.trim()) ||
        Boolean(l.eta?.trim())
    );
    const note = scmRec?.scmNote?.trim() || rec.partNote?.trim() || '';
    lines.forEach((pl) => {
      detailPartNo += 1;
      detailPartRows.push([
        detailPartNo,
        'BD AKTIF',
        rec.id,
        rec.unitCode,
        rec.fleetGroup,
        rec.tanggalBd,
        rec.jamBd,
        formatBdStatus(rec.status),
        pl.item ?? '',
        pl.mr ?? '',
        pl.prPo ?? '',
        pl.status ?? '',
        pl.vendor ?? '',
        pl.eta ?? '',
        note,
      ]);
    });
  });
  rfuHistory.forEach((item) => {
    const lines = getNonEmptyPartLines(item);
    lines.forEach((pl) => {
      detailPartNo += 1;
      detailPartRows.push([
        detailPartNo,
        'RIWAYAT RFU',
        item.id,
        item.unitCode,
        item.fleetGroup,
        item.tanggalBd,
        item.jamBd,
        formatBdStatus(item.lastStatus),
        pl.item ?? '',
        pl.mr ?? '',
        pl.prPo ?? '',
        pl.status ?? '',
        pl.vendor ?? '',
        pl.eta ?? '',
        '',
      ]);
    });
  });

  // 5. Build Sheet 4: PA_Per_Jam (all shift dates from overrides + activeShiftDate + today operational)
  const shiftDatesSet = new Set<string>([
    activeShiftDate,
    getCurrentOperationalShiftDate(),
  ]);
  for (const ov of Object.values(hourlyOverrides)) {
    if (ov.shiftDate && /^\d{4}-\d{2}-\d{2}$/.test(ov.shiftDate)) {
      shiftDatesSet.add(ov.shiftDate);
    }
  }
  const sortedShiftDates = Array.from(shiftDatesSet).sort((a, b) => (a < b ? 1 : -1));

  const hourlyRows: (string | number)[][] = [
    [
      'Tanggal Shift',
      'Jam',
      'Tanggal Kalender',
      'Shift',
      'Total Populasi',
      'Unit Running',
      'Total BD',
      'PA (%)',
      'Sumber Data',
      'Unit BD Tercatat',
    ],
  ];

  for (const sDate of sortedShiftDates) {
    const rows = buildHourlyShiftRows({
      shiftDate: sDate,
      totalPopulasi: totalPop,
      bdRecords,
      rfuHistory,
      overrides: hourlyOverrides,
      nowMs,
    });
    for (const r of rows) {
      const active = r.isElapsed || r.isManual;
      hourlyRows.push([
        sDate,
        r.hourLabel,
        r.calendarDate,
        r.shiftLabel,
        active ? r.totalPopulasi : '',
        active ? r.runningCount : '',
        active ? r.bdCount : '',
        active ? Number(r.paPct.toFixed(1)) : '',
        r.isManual ? 'Manual' : active ? 'Otomatis' : 'Menunggu',
        r.bdUnitCodes.join(', '),
      ]);
    }
  }

  // 6. Build Sheet 5: Populasi_Unit
  const bdUnitSet = new Set(bdRecords.map((b) => b.unitCode.trim().toUpperCase()));
  const populationRows: (string | number)[][] = [
    ['No', 'ID', 'Kode Unit', 'Grup Armada', 'Status Saat Ini', 'Urutan'],
  ];
  masterUnits.forEach((unit, idx) => {
    const isBd = bdUnitSet.has(unit.code.trim().toUpperCase());
    populationRows.push([
      idx + 1,
      unit.id,
      unit.code,
      unit.fleetGroup,
      isBd ? 'BREAKDOWN' : 'RUNNING',
      unit.orderIndex,
    ]);
  });

  // 7. Build Sheet 8: Log_Aktivitas
  const sortedAuditLogs = [...auditLogs].sort((a, b) =>
    a.timestamp < b.timestamp ? 1 : a.timestamp > b.timestamp ? -1 : 0
  );
  const auditRows: (string | number)[][] = [
    ['No', 'Waktu (Lokal)', 'Timestamp ISO', 'Pelaku', 'Jenis Aksi', 'Kode Unit', 'Ringkasan Perubahan'],
  ];
  sortedAuditLogs.forEach((entry, idx) => {
    const parsedMs = Date.parse(entry.timestamp);
    const localTime = Number.isFinite(parsedMs)
      ? new Date(parsedMs).toLocaleString('id-ID')
      : entry.timestamp;
    auditRows.push([
      idx + 1,
      localTime,
      entry.timestamp,
      entry.actorName ?? '',
      entry.actionType ?? '',
      entry.unitCode ?? '',
      entry.summary ?? '',
    ]);
  });

  const lastRowSummary = `${bdRecords.length} BD aktif · ${rfuHistory.length} Riwayat RFU · ${rekapCombined.length} Rekap BD+RFU · ${dmcrEntries.length} baris DMCR · ${b1ScmRecords.length} B1 SCM · ${detailPartRows.length - 1} baris part · ${hourlyRows.length - 1} slot PA jam · ${masterUnits.length} unit · ${sortedAuditLogs.length} log`;

  // 8a. If Apps Script Web App bridge is configured, push everything without requiring Google OAuth login
  if (useAppsScript && appsScriptUrl) {
    const bridgePayload: AppsScriptSyncPayload = {
      spreadsheetId,
      ringkasanRows,
      ringkasanMeta: {
        leftRowCount: leftTableRows.length,
        rightRowCount: rightTableRows.length,
        bdCount: bdRecords.length,
        b1Count: b1ScmRecords.length,
        livePaPct,
        targetPaPct,
        totalRepeatCount,
        pmscPaPct,
        pmvvPaPct,
      },
      sheets: [
        {
          title: 'Unit_BD_Aktif',
          tabColorHex: '#DC2626',
          rows: bdRows,
          colWidths: [48, 130, 105, 78, 100, 72, 100, 95, 95, 95, 78, 175, 130, 140, 120, 120, 135, 190, 200, 125, 72, 185, 250, 115, 155, 85, 85, 145, 145, 155, 210],
          centerCols: [0, 3, 4, 5, 10, 20, 23],
          rightCols: [25, 26],
          integerCols: [7, 8, 9],
          boldCols: [2],
          headerSegments: [
            { startCol: 0, endCol: 4, bgHex: '#0F172A' },
            { startCol: 4, endCol: 10, bgHex: '#991B1B' },
            { startCol: 10, endCol: 13, bgHex: '#3730A3' },
            { startCol: 13, endCol: 20, bgHex: '#B45309' },
            { startCol: 20, endCol: 25, bgHex: '#1E293B' },
            { startCol: 25, endCol: 31, bgHex: '#0F766E' },
          ],
        },
        {
          title: 'Riwayat_RFU',
          tabColorHex: '#059669',
          rows: rfuRows,
          colWidths: [48, 130, 105, 78, 100, 72, 100, 72, 100, 95, 95, 95, 165, 125, 140, 120, 120, 135, 190, 140, 140, 150, 180, 125, 72, 180, 250, 145, 85, 85],
          centerCols: [0, 3, 4, 5, 6, 7, 24, 27],
          rightCols: [28, 29],
          integerCols: [9, 10, 11],
          boldCols: [2],
          headerSegments: [
            { startCol: 0, endCol: 4, bgHex: '#0F172A' },
            { startCol: 4, endCol: 8, bgHex: '#047857' },
            { startCol: 8, endCol: 14, bgHex: '#3730A3' },
            { startCol: 14, endCol: 19, bgHex: '#B45309' },
            { startCol: 19, endCol: 23, bgHex: '#0F766E' },
            { startCol: 23, endCol: 30, bgHex: '#1E293B' },
          ],
        },
        {
          title: 'Rekap_BD_RFU',
          tabColorHex: '#0284C7',
          rows: rekapRows,
          colWidths: [105, 115, 88, 88, 88, 108, 98, 88, 135, 240, 150, 150, 160, 230],
          centerCols: [0, 4, 5, 6, 7],
          rightCols: [2, 3],
          boldCols: [1],
          headerSegments: [
            { startCol: 0, endCol: 5, bgHex: '#0F172A' },
            { startCol: 5, endCol: 6, bgHex: '#047857' },
            { startCol: 6, endCol: 9, bgHex: '#3730A3' },
            { startCol: 9, endCol: 14, bgHex: '#0F766E' },
          ],
        },
        {
          title: 'DMCR',
          tabColorHex: '#0369A1',
          rows: dmcrRows,
          colWidths: [105, 115, 88, 92, 96, 250, 175, 270],
          centerCols: [0, 2, 3, 4],
          boldCols: [1],
          headerSegments: [
            { startCol: 0, endCol: 2, bgHex: '#0F172A' },
            { startCol: 2, endCol: 3, bgHex: '#991B1B' },
            { startCol: 3, endCol: 4, bgHex: '#047857' },
            { startCol: 4, endCol: 5, bgHex: '#3730A3' },
            { startCol: 5, endCol: 8, bgHex: '#0F766E' },
          ],
        },
        {
          title: 'ROLE_SCM',
          tabColorHex: '#D97706',
          rows: scmRows,
          colWidths: [48, 130, 105, 78, 100, 72, 95, 220, 200, 135, 145, 155, 155, 130, 210, 145, 135],
          centerCols: [0, 3, 4, 5, 6, 11, 13],
          boldCols: [2],
        },
        {
          title: 'Detail_Part',
          tabColorHex: '#2563EB',
          rows: detailPartRows,
          colWidths: [48, 115, 130, 105, 78, 100, 72, 165, 200, 135, 145, 150, 150, 125, 210],
          centerCols: [0, 1, 4, 5, 6, 11, 13],
          boldCols: [3],
        },
        {
          title: 'PA_Per_Jam',
          tabColorHex: '#4F46E5',
          rows: hourlyRows,
          colWidths: [110, 72, 115, 110, 105, 105, 90, 88, 105, 320],
          centerCols: [0, 1, 2, 3, 8],
          integerCols: [4, 5, 6],
          decimalCols: [7],
          boldCols: [1, 7],
        },
        {
          title: 'Populasi_Unit',
          tabColorHex: '#0D9488',
          rows: populationRows,
          colWidths: [52, 165, 125, 110, 140, 80],
          centerCols: [0, 3, 4],
          integerCols: [5],
          boldCols: [2],
        },
        {
          title: 'Log_Aktivitas',
          tabColorHex: '#475569',
          rows: auditRows,
          colWidths: [48, 155, 185, 150, 145, 110, 360],
          centerCols: [0, 4, 5],
          boldCols: [5],
        },
      ],
      rekapRowMeta: rekapCombined.map((item) => ({
        tanggalBd: item.tanggalBd,
        isRfu: item.isRfu,
        statusCode: item.statusCode,
        fleetGroup: item.fleetGroup,
        hasEtr: Boolean(String(item.row[7] ?? '').trim()),
        hasKomponen: Boolean(String(item.row[10] ?? '').trim()),
      })),
      dmcrRowMeta: dmcrEntries.map((entry) => ({
        tanggal: entry.tanggal,
        isOngoingOnThisDay: entry.isOngoingOnThisDay,
        isCompletedOnThisDay: entry.isCompletedOnThisDay,
        statusCode: entry.statusBd,
        fleetGroup: entry.fleetGroup,
      })),
      targetPaPct,
    };

    const bridgeRes = await pushSyncViaAppsScript({
      appsScriptUrl,
      appsScriptSecret,
      payload: bridgePayload,
    });

    return {
      spreadsheetId,
      spreadsheetUrl: bridgeRes.spreadsheetUrl || buildSpreadsheetUrl(spreadsheetId),
      spreadsheetTitle: bridgeRes.spreadsheetTitle || MASTER_SPREADSHEET_DEFAULT_TITLE,
      lastRowSummary,
      counts: {
        activeBd: bdRecords.length,
        rfuHistory: rfuHistory.length,
        rekapBdRfu: rekapCombined.length,
        dmcrRows: dmcrEntries.length,
        scmRows: scmRows.length - 1,
        detailPartRows: detailPartRows.length - 1,
        hourlyRows: hourlyRows.length - 1,
        population: masterUnits.length,
        auditRows: sortedAuditLogs.length,
      },
    };
  }

  const oauthToken = accessToken!;

  // 8b. Inspect existing spreadsheet metadata & create missing tabs via Google Sheets REST API
  const meta = await sheetsFetch<SpreadsheetMetadataResponse>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}?fields=spreadsheetId,spreadsheetUrl,properties.title,sheets(properties(sheetId,title))`,
    oauthToken
  );

  const existingTitles = new Map<string, number>();
  for (const s of meta.sheets ?? []) {
    if (s.properties?.title && typeof s.properties.sheetId === 'number') {
      existingTitles.set(s.properties.title, s.properties.sheetId);
    }
  }

  const missingTabs = SHEET_TABS.filter((tab) => !existingTitles.has(tab));
  if (missingTabs.length > 0) {
    const addResp = await sheetsFetch<{
      replies?: Array<{ addSheet?: { properties?: { sheetId?: number; title?: string } } }>;
    }>(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        spreadsheetId
      )}:batchUpdate`,
      oauthToken,
      {
        method: 'POST',
        body: JSON.stringify({
          requests: missingTabs.map((tabTitle) => ({
            addSheet: {
              properties: {
                title: tabTitle,
                gridProperties: { frozenRowCount: 1 },
              },
            },
          })),
        }),
      }
    );

    for (const rep of addResp.replies ?? []) {
      const props = rep.addSheet?.properties;
      if (props?.title && typeof props.sheetId === 'number') {
        existingTitles.set(props.title, props.sheetId);
      }
    }
  }

  // Clear previous contents & write all 9 sheets atomically
  await sheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values:batchClear`,
    oauthToken,
    {
      method: 'POST',
      body: JSON.stringify({
        ranges: SHEET_TABS.map((t) => quoteSheetRange(t, 'A1:AZ')),
      }),
    }
  );

  await sheetsFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values:batchUpdate`,
    oauthToken,
    {
      method: 'POST',
      body: JSON.stringify({
        valueInputOption: 'RAW',
        data: [
          { range: quoteSheetRange('Ringkasan', 'A1'), values: ringkasanRows },
          { range: quoteSheetRange('Unit_BD_Aktif', 'A1'), values: bdRows },
          { range: quoteSheetRange('Riwayat_RFU', 'A1'), values: rfuRows },
          { range: quoteSheetRange('Rekap_BD_RFU', 'A1'), values: rekapRows },
          { range: quoteSheetRange('DMCR', 'A1'), values: dmcrRows },
          { range: quoteSheetRange('ROLE_SCM', 'A1'), values: scmRows },
          { range: quoteSheetRange('Detail_Part', 'A1'), values: detailPartRows },
          { range: quoteSheetRange('PA_Per_Jam', 'A1'), values: hourlyRows },
          { range: quoteSheetRange('Populasi_Unit', 'A1'), values: populationRows },
          { range: quoteSheetRange('Log_Aktivitas', 'A1'), values: auditRows },
        ],
      }),
    }
  );

  // 9. Apply rich visual layout, column widths, borders, zebra rows, status colors & AutoFilters
  const formatRequests: unknown[] = [];

  // Helper to configure a standard data table sheet
  const styleDataSheet = (
    tabName: MasterSheetTabName,
    rows: (string | number)[][],
    colWidths: number[],
    opts?: {
      centerCols?: number[];
      rightCols?: number[];
      decimalCols?: number[];
      integerCols?: number[];
      boldCols?: number[];
      headerSegments?: Array<{
        startCol: number;
        endCol: number;
        bg: SheetsColor;
        fg?: SheetsColor;
      }>;
      perRowStyler?: (rowIdx: number, row: (string | number)[]) => void;
      afterGridStyled?: () => void;
      newestAtBottom?: boolean;
    }
  ) => {
    const sheetId = existingTitles.get(tabName);
    if (sheetId === undefined) return;
    const rowCount = rows.length;
    const colCount = colWidths.length;

    // Sheet tab color & frozen header row
    formatRequests.push({
      updateSheetProperties: {
        properties: {
          sheetId,
          gridProperties: { frozenRowCount: 1, hideGridlines: false },
          tabColorStyle: { rgbColor: TAB_COLORS[tabName] },
        },
        fields: 'gridProperties.frozenRowCount,gridProperties.hideGridlines,tabColorStyle',
      },
    });

    // Clear stale formatting & borders across entire sheet so shrunk tables leave zero ghost styling
    formatRequests.push({
      repeatCell: {
        range: { sheetId },
        cell: {
          userEnteredFormat: {
            backgroundColor: SHEET_COLORS.white,
            textFormat: {
              fontFamily: 'Roboto',
              fontSize: 10,
              bold: false,
              italic: false,
              foregroundColor: SHEET_COLORS.slateText,
            },
            verticalAlignment: 'MIDDLE',
            horizontalAlignment: 'LEFT',
            wrapStrategy: 'WRAP',
          },
        },
        fields: 'userEnteredFormat',
      },
    });
    formatRequests.push({
      updateBorders: {
        range: { sheetId },
        top: { style: 'NONE' },
        bottom: { style: 'NONE' },
        left: { style: 'NONE' },
        right: { style: 'NONE' },
        innerHorizontal: { style: 'NONE' },
        innerVertical: { style: 'NONE' },
      },
    });

    // Column widths
    colWidths.forEach((px, cIdx) => {
      formatRequests.push({
        updateDimensionProperties: {
          range: {
            sheetId,
            dimension: 'COLUMNS',
            startIndex: cIdx,
            endIndex: cIdx + 1,
          },
          properties: { pixelSize: px },
          fields: 'pixelSize',
        },
      });
    });

    // Header row (Row 0) styling & height
    formatRequests.push({
      updateDimensionProperties: {
        range: { sheetId, dimension: 'ROWS', startIndex: 0, endIndex: 1 },
        properties: { pixelSize: 38 },
        fields: 'pixelSize',
      },
    });
    if (opts?.headerSegments && opts.headerSegments.length > 0) {
      formatRequests.push(
        makeCellStyleRequest(sheetId, 0, 1, 0, colCount, {
          bg: SHEET_COLORS.navy,
          fg: SHEET_COLORS.white,
          bold: true,
          fontSize: 10,
          hAlign: 'CENTER',
          vAlign: 'MIDDLE',
        })
      );
      for (const seg of opts.headerSegments) {
        formatRequests.push(
          makeCellStyleRequest(sheetId, 0, 1, seg.startCol, seg.endCol, {
            bg: seg.bg,
            fg: seg.fg ?? SHEET_COLORS.white,
            bold: true,
            fontSize: 10,
            hAlign: 'CENTER',
            vAlign: 'MIDDLE',
          })
        );
      }
    } else {
      formatRequests.push(
        makeCellStyleRequest(sheetId, 0, 1, 0, colCount, {
          bg: SHEET_COLORS.navy,
          fg: SHEET_COLORS.white,
          bold: true,
          fontSize: 10,
          hAlign: 'CENTER',
          vAlign: 'MIDDLE',
        })
      );
    }

    if (rowCount > 1) {
      // Zebra stripes on data rows (only for compact sheets so large archives don't generate thousands of repeatCell calls)
      if (rowCount <= 160) {
        for (let r = 1; r < rowCount; r++) {
          if (r % 2 === 0) {
            formatRequests.push(
              makeCellStyleRequest(sheetId, r, r + 1, 0, colCount, {
                bg: SHEET_COLORS.zebra,
                fg: SHEET_COLORS.slateText,
                fontSize: 10,
              })
            );
          }
        }
      }

      // Column alignments, bold columns & numeric formatting
      for (const c of opts?.centerCols ?? []) {
        formatRequests.push(
          makeCellStyleRequest(sheetId, 1, rowCount, c, c + 1, { hAlign: 'CENTER' })
        );
      }
      for (const c of opts?.rightCols ?? []) {
        formatRequests.push(
          makeCellStyleRequest(sheetId, 1, rowCount, c, c + 1, { hAlign: 'RIGHT' })
        );
      }
      for (const c of opts?.integerCols ?? []) {
        formatRequests.push(
          makeCellStyleRequest(sheetId, 1, rowCount, c, c + 1, {
            hAlign: 'RIGHT',
            numberFormat: { type: 'NUMBER', pattern: '0' },
          })
        );
      }
      for (const c of opts?.decimalCols ?? []) {
        formatRequests.push(
          makeCellStyleRequest(sheetId, 1, rowCount, c, c + 1, {
            hAlign: 'RIGHT',
            numberFormat: { type: 'NUMBER', pattern: '0.0' },
          })
        );
      }
      for (const c of opts?.boldCols ?? []) {
        formatRequests.push(
          makeCellStyleRequest(sheetId, 1, rowCount, c, c + 1, {
            bold: true,
            fg: SHEET_COLORS.navy,
          })
        );
      }

      // Per-row semantic status badges (all rows for compact sheets, newest 120 rows for large archives)
      if (opts?.perRowStyler) {
        const startRow =
          rowCount > 160 && opts.newestAtBottom ? Math.max(1, rowCount - 120) : 1;
        const endRow =
          rowCount > 160 && !opts.newestAtBottom ? Math.min(rowCount, 121) : rowCount;
        for (let r = startRow; r < endRow; r++) {
          opts.perRowStyler(r, rows[r]);
        }
      }

      // Auto-fit row heights for active/compact sheets; use fixed comfortable row height on huge archive sheets
      formatRequests.push({
        updateDimensionProperties: {
          range: { sheetId, dimension: 'ROWS', startIndex: 1, endIndex: rowCount },
          properties: { pixelSize: rowCount > 250 ? 28 : 26 },
          fields: 'pixelSize',
        },
      });
      if (rowCount <= 250) {
        formatRequests.push({
          autoResizeDimensions: {
            dimensions: {
              sheetId,
              dimension: 'ROWS',
              startIndex: 1,
              endIndex: rowCount,
            },
          },
        });
      }
    }

    // Crisp table grid borders
    formatRequests.push({
      updateBorders: {
        range: {
          sheetId,
          startRowIndex: 0,
          endRowIndex: rowCount,
          startColumnIndex: 0,
          endColumnIndex: colCount,
        },
        ...makeAllBorders(SHEET_COLORS.borderLight),
      },
    });
    formatRequests.push({
      updateBorders: {
        range: {
          sheetId,
          startRowIndex: 0,
          endRowIndex: 1,
          startColumnIndex: 0,
          endColumnIndex: colCount,
        },
        top: makeThinBorder(SHEET_COLORS.borderHeader),
        bottom: { style: 'SOLID_MEDIUM', color: SHEET_COLORS.borderHeader },
        left: makeThinBorder(SHEET_COLORS.borderHeader),
        right: makeThinBorder(SHEET_COLORS.borderHeader),
        innerVertical: makeThinBorder(
          opts?.headerSegments && opts.headerSegments.length > 0
            ? SHEET_COLORS.borderSection
            : SHEET_COLORS.borderHeader
        ),
      },
    });

    if (opts?.afterGridStyled) {
      opts.afterGridStyled();
    }

    // Built-in Google Sheets Filter funnel on header row
    formatRequests.push({
      setBasicFilter: {
        filter: {
          range: {
            sheetId,
            startRowIndex: 0,
            endRowIndex: rowCount,
            startColumnIndex: 0,
            endColumnIndex: colCount,
          },
        },
      },
    });
  };

  // --- Style Sheet 1: Ringkasan (Executive Dashboard) ---
  const ringkasanSheetId = existingTitles.get('Ringkasan');
  if (ringkasanSheetId !== undefined) {
    formatRequests.push({
      updateSheetProperties: {
        properties: {
          sheetId: ringkasanSheetId,
          gridProperties: { frozenRowCount: 2, hideGridlines: true },
          tabColorStyle: { rgbColor: TAB_COLORS.Ringkasan },
        },
        fields: 'gridProperties.frozenRowCount,gridProperties.hideGridlines,tabColorStyle',
      },
    });
    formatRequests.push({ clearBasicFilter: { sheetId: ringkasanSheetId } });
    formatRequests.push({
      unmergeCells: {
        range: {
          sheetId: ringkasanSheetId,
          startRowIndex: 0,
          endRowIndex: 60,
          startColumnIndex: 0,
          endColumnIndex: 12,
        },
      },
    });
    formatRequests.push({
      repeatCell: {
        range: { sheetId: ringkasanSheetId },
        cell: {
          userEnteredFormat: {
            backgroundColor: SHEET_COLORS.white,
            textFormat: {
              fontFamily: 'Roboto',
              fontSize: 10,
              bold: false,
              foregroundColor: SHEET_COLORS.slateText,
            },
            verticalAlignment: 'MIDDLE',
            horizontalAlignment: 'LEFT',
            wrapStrategy: 'WRAP',
          },
        },
        fields: 'userEnteredFormat',
      },
    });
    formatRequests.push({
      updateBorders: {
        range: { sheetId: ringkasanSheetId },
        top: { style: 'NONE' },
        bottom: { style: 'NONE' },
        left: { style: 'NONE' },
        right: { style: 'NONE' },
        innerHorizontal: { style: 'NONE' },
        innerVertical: { style: 'NONE' },
      },
    });

    // Column widths A..G
    [255, 130, 260, 28, 240, 135, 210].forEach((px, cIdx) => {
      formatRequests.push({
        updateDimensionProperties: {
          range: {
            sheetId: ringkasanSheetId,
            dimension: 'COLUMNS',
            startIndex: cIdx,
            endIndex: cIdx + 1,
          },
          properties: { pixelSize: px },
          fields: 'pixelSize',
        },
      });
    });

    // Merges for Banner, Subtitle & Section Headers
    const ringkasanMerges = [
      { r1: 0, r2: 1, c1: 0, c2: 7 }, // Title A1:G1
      { r1: 1, r2: 2, c1: 0, c2: 7 }, // Subtitle A2:G2
      { r1: 3, r2: 4, c1: 0, c2: 3 }, // Left section A4:C4
      { r1: 3, r2: 4, c1: 4, c2: 7 }, // Right section E4:G4
      { r1: 7, r2: 8, c1: 4, c2: 7 }, // Right sub-section E8:G8
    ];
    for (const m of ringkasanMerges) {
      formatRequests.push({
        mergeCells: {
          range: {
            sheetId: ringkasanSheetId,
            startRowIndex: m.r1,
            endRowIndex: m.r2,
            startColumnIndex: m.c1,
            endColumnIndex: m.c2,
          },
          mergeType: 'MERGE_ALL',
        },
      });
    }

    // Row heights
    formatRequests.push(
      {
        updateDimensionProperties: {
          range: { sheetId: ringkasanSheetId, dimension: 'ROWS', startIndex: 0, endIndex: 1 },
          properties: { pixelSize: 44 },
          fields: 'pixelSize',
        },
      },
      {
        updateDimensionProperties: {
          range: { sheetId: ringkasanSheetId, dimension: 'ROWS', startIndex: 1, endIndex: 2 },
          properties: { pixelSize: 26 },
          fields: 'pixelSize',
        },
      },
      {
        updateDimensionProperties: {
          range: { sheetId: ringkasanSheetId, dimension: 'ROWS', startIndex: 2, endIndex: 3 },
          properties: { pixelSize: 14 },
          fields: 'pixelSize',
        },
      },
      {
        updateDimensionProperties: {
          range: { sheetId: ringkasanSheetId, dimension: 'ROWS', startIndex: 3, endIndex: 5 },
          properties: { pixelSize: 32 },
          fields: 'pixelSize',
        },
      },
      {
        updateDimensionProperties: {
          range: {
            sheetId: ringkasanSheetId,
            dimension: 'ROWS',
            startIndex: 5,
            endIndex: ringkasanRows.length,
          },
          properties: { pixelSize: 28 },
          fields: 'pixelSize',
        },
      }
    );

    // Banner & Section styling
    formatRequests.push(
      makeCellStyleRequest(ringkasanSheetId, 0, 1, 0, 7, {
        bg: SHEET_COLORS.navy,
        fg: SHEET_COLORS.white,
        bold: true,
        fontSize: 13,
        hAlign: 'LEFT',
      }),
      makeCellStyleRequest(ringkasanSheetId, 1, 2, 0, 7, {
        bg: SHEET_COLORS.slateSoft,
        fg: SHEET_COLORS.slateMuted,
        italic: true,
        fontSize: 9,
        hAlign: 'LEFT',
      }),
      makeCellStyleRequest(ringkasanSheetId, 3, 4, 0, 3, {
        bg: SHEET_COLORS.slateDark,
        fg: SHEET_COLORS.white,
        bold: true,
        fontSize: 10,
        hAlign: 'LEFT',
      }),
      makeCellStyleRequest(ringkasanSheetId, 3, 4, 4, 7, {
        bg: SHEET_COLORS.slateDark,
        fg: SHEET_COLORS.white,
        bold: true,
        fontSize: 10,
        hAlign: 'LEFT',
      }),
      makeCellStyleRequest(ringkasanSheetId, 4, 5, 0, 3, {
        bg: SHEET_COLORS.blueBg,
        fg: SHEET_COLORS.navy,
        bold: true,
        fontSize: 10,
        hAlign: 'CENTER',
      }),
      makeCellStyleRequest(ringkasanSheetId, 4, 5, 4, 7, {
        bg: SHEET_COLORS.blueBg,
        fg: SHEET_COLORS.navy,
        bold: true,
        fontSize: 10,
        hAlign: 'CENTER',
      }),
      // Right Sub-section header (Row 7 & Row 8)
      makeCellStyleRequest(ringkasanSheetId, 7, 8, 4, 7, {
        bg: SHEET_COLORS.slateDark,
        fg: SHEET_COLORS.white,
        bold: true,
        fontSize: 10,
        hAlign: 'LEFT',
      }),
      makeCellStyleRequest(ringkasanSheetId, 8, 9, 4, 7, {
        bg: SHEET_COLORS.slateSoft,
        fg: SHEET_COLORS.navy,
        bold: true,
        fontSize: 10,
        hAlign: 'CENTER',
      })
    );

    // Left KPI table borders & formatting (rows 4..4+leftTableRows.length-1)
    const leftEndRow = 4 + leftTableRows.length;
    formatRequests.push({
      updateBorders: {
        range: {
          sheetId: ringkasanSheetId,
          startRowIndex: 3,
          endRowIndex: leftEndRow,
          startColumnIndex: 0,
          endColumnIndex: 3,
        },
        ...makeAllBorders(SHEET_COLORS.borderLight),
      },
    });
    for (let r = 5; r < leftEndRow; r++) {
      const isEven = r % 2 === 0;
      if (isEven) {
        formatRequests.push(
          makeCellStyleRequest(ringkasanSheetId, r, r + 1, 0, 3, { bg: SHEET_COLORS.zebra })
        );
      }
      formatRequests.push(
        makeCellStyleRequest(ringkasanSheetId, r, r + 1, 0, 1, {
          bold: true,
          fg: SHEET_COLORS.slateText,
        }),
        makeCellStyleRequest(ringkasanSheetId, r, r + 1, 1, 2, {
          bold: true,
          hAlign: 'RIGHT',
          numberFormat:
            r === 9
              ? { type: 'NUMBER', pattern: '0.0"%"' }
              : { type: 'NUMBER', pattern: '#,##0' },
        })
      );
    }

    // Highlight key KPI rows on Left Table
    // Row 6: Unit Running (Green), Row 7: Unit BD (Red if >0 else Green), Row 8: B1 SCM (Amber if >0), Row 9: PA% (Green/Red vs Target), Row 11: Repeat BD (Rose if >0)
    formatRequests.push(
      makeCellStyleRequest(ringkasanSheetId, 6, 7, 1, 3, {
        bg: SHEET_COLORS.greenBg,
        fg: SHEET_COLORS.greenText,
        bold: true,
      }),
      makeCellStyleRequest(ringkasanSheetId, 7, 8, 1, 3, {
        bg: bdRecords.length > 0 ? SHEET_COLORS.redBg : SHEET_COLORS.greenBg,
        fg: bdRecords.length > 0 ? SHEET_COLORS.redText : SHEET_COLORS.greenText,
        bold: true,
      }),
      ...(b1ScmRecords.length > 0
        ? [
            makeCellStyleRequest(ringkasanSheetId, 8, 9, 1, 3, {
              bg: SHEET_COLORS.amberBg,
              fg: SHEET_COLORS.amberText,
              bold: true,
            }),
          ]
        : []),
      makeCellStyleRequest(ringkasanSheetId, 9, 10, 1, 3, {
        bg: livePaPct >= targetPaPct ? SHEET_COLORS.greenBg : SHEET_COLORS.redBg,
        fg: livePaPct >= targetPaPct ? SHEET_COLORS.greenText : SHEET_COLORS.redText,
        bold: true,
      }),
      ...(totalRepeatCount > 0
        ? [
            makeCellStyleRequest(ringkasanSheetId, 11, 12, 1, 3, {
              bg: SHEET_COLORS.roseBg,
              fg: SHEET_COLORS.roseText,
              bold: true,
            }),
          ]
        : [])
    );

    // Right table borders & styling
    const rightEndRow = 4 + rightTableRows.length;
    formatRequests.push({
      updateBorders: {
        range: {
          sheetId: ringkasanSheetId,
          startRowIndex: 3,
          endRowIndex: rightEndRow,
          startColumnIndex: 4,
          endColumnIndex: 7,
        },
        ...makeAllBorders(SHEET_COLORS.borderLight),
      },
    });
    // Armada rows (5, 6)
    formatRequests.push(
      makeCellStyleRequest(ringkasanSheetId, 5, 7, 4, 5, { bold: true }),
      makeCellStyleRequest(ringkasanSheetId, 5, 7, 5, 6, { hAlign: 'CENTER', bold: true }),
      makeCellStyleRequest(ringkasanSheetId, 5, 6, 6, 7, {
        bg: pmscPaPct >= targetPaPct ? SHEET_COLORS.greenBg : SHEET_COLORS.amberBg,
        fg: pmscPaPct >= targetPaPct ? SHEET_COLORS.greenText : SHEET_COLORS.amberText,
        bold: true,
      }),
      makeCellStyleRequest(ringkasanSheetId, 6, 7, 6, 7, {
        bg: pmvvPaPct >= targetPaPct ? SHEET_COLORS.greenBg : SHEET_COLORS.amberBg,
        fg: pmvvPaPct >= targetPaPct ? SHEET_COLORS.greenText : SHEET_COLORS.amberText,
        bold: true,
      })
    );
    for (let r = 9; r < rightEndRow; r++) {
      if (r % 2 === 0) {
        formatRequests.push(
          makeCellStyleRequest(ringkasanSheetId, r, r + 1, 4, 7, { bg: SHEET_COLORS.zebra })
        );
      }
      formatRequests.push(
        makeCellStyleRequest(ringkasanSheetId, r, r + 1, 4, 5, { bold: true }),
        makeCellStyleRequest(ringkasanSheetId, r, r + 1, 5, 6, {
          hAlign: 'CENTER',
          bold: true,
          numberFormat: { type: 'NUMBER', pattern: '#,##0' },
        })
      );
    }
  }

  // --- Style Sheet 2: Unit_BD_Aktif ---
  const bdSheetId = existingTitles.get('Unit_BD_Aktif');
  styleDataSheet(
    'Unit_BD_Aktif',
    bdRows,
    [48, 130, 105, 78, 100, 72, 100, 95, 95, 95, 78, 175, 130, 140, 120, 120, 135, 190, 200, 125, 72, 185, 250, 115, 155, 85, 85, 145, 145, 155, 210],
    {
      centerCols: [0, 3, 4, 5, 10, 20, 23],
      rightCols: [25, 26],
      integerCols: [7, 8, 9],
      boldCols: [2],
      headerSegments: [
        { startCol: 0, endCol: 4, bg: SHEET_COLORS.navy },
        { startCol: 4, endCol: 10, bg: SHEET_COLORS.headerCrimson },
        { startCol: 10, endCol: 13, bg: SHEET_COLORS.headerIndigo },
        { startCol: 13, endCol: 20, bg: SHEET_COLORS.headerAmber },
        { startCol: 20, endCol: 25, bg: SHEET_COLORS.slateDark },
        { startCol: 25, endCol: 31, bg: SHEET_COLORS.headerTeal },
      ],
      perRowStyler: (r, row) => {
        if (bdSheetId === undefined) return;
        const fleetGrp = String(row[3] ?? '').toUpperCase();
        if (fleetGrp === 'PMSC') {
          formatRequests.push(
            makeCellStyleRequest(bdSheetId, r, r + 1, 3, 4, {
              bg: SHEET_COLORS.blueBg,
              fg: SHEET_COLORS.blueText,
              bold: true,
              hAlign: 'CENTER',
            })
          );
        } else if (fleetGrp === 'PMVV') {
          formatRequests.push(
            makeCellStyleRequest(bdSheetId, r, r + 1, 3, 4, {
              bg: SHEET_COLORS.tealBg,
              fg: SHEET_COLORS.tealText,
              bold: true,
              hAlign: 'CENTER',
            })
          );
        }
        const totalMins = Number(row[7]);
        if (Number.isFinite(totalMins) && totalMins >= 720) {
          formatRequests.push(
            makeCellStyleRequest(bdSheetId, r, r + 1, 6, 8, {
              bg: SHEET_COLORS.redBg,
              fg: SHEET_COLORS.redText,
              bold: true,
            })
          );
        } else if (Number.isFinite(totalMins) && totalMins >= 360) {
          formatRequests.push(
            makeCellStyleRequest(bdSheetId, r, r + 1, 6, 8, {
              bg: SHEET_COLORS.amberBg,
              fg: SHEET_COLORS.amberText,
              bold: true,
            })
          );
        }
        const statusCode = String(row[10] ?? '').toUpperCase();
        if (statusCode === 'B1') {
          formatRequests.push(
            makeCellStyleRequest(bdSheetId, r, r + 1, 10, 12, {
              bg: SHEET_COLORS.amberBg,
              fg: SHEET_COLORS.amberText,
              bold: true,
            })
          );
        } else if (statusCode === 'BS') {
          formatRequests.push(
            makeCellStyleRequest(bdSheetId, r, r + 1, 10, 12, {
              bg: SHEET_COLORS.violetBg,
              fg: SHEET_COLORS.violetText,
              bold: true,
            })
          );
        } else if (statusCode === 'B0' || statusCode === 'B2' || statusCode === 'B3') {
          formatRequests.push(
            makeCellStyleRequest(bdSheetId, r, r + 1, 10, 12, {
              bg: SHEET_COLORS.redBg,
              fg: SHEET_COLORS.redText,
              bold: true,
            })
          );
        } else if (statusCode) {
          formatRequests.push(
            makeCellStyleRequest(bdSheetId, r, r + 1, 10, 12, {
              bg: SHEET_COLORS.skyBg,
              fg: SHEET_COLORS.skyText,
              bold: true,
            })
          );
        }
        // Highlight Aksi trigger column
        formatRequests.push(
          makeCellStyleRequest(bdSheetId, r, r + 1, 23, 24, {
            bg: SHEET_COLORS.blueBg,
            fg: SHEET_COLORS.blueText,
            bold: true,
            hAlign: 'CENTER',
          })
        );
      },
    }
  );

  // --- Style Sheet 3: Riwayat_RFU ---
  const rfuSheetId = existingTitles.get('Riwayat_RFU');
  styleDataSheet(
    'Riwayat_RFU',
    rfuRows,
    [48, 130, 105, 78, 100, 72, 100, 72, 100, 95, 95, 95, 165, 125, 140, 120, 120, 135, 190, 140, 140, 150, 180, 125, 72, 180, 250, 145, 85, 85],
    {
      centerCols: [0, 3, 4, 5, 6, 7, 24, 27],
      rightCols: [28, 29],
      integerCols: [9, 10, 11],
      boldCols: [2],
      headerSegments: [
        { startCol: 0, endCol: 4, bg: SHEET_COLORS.navy },
        { startCol: 4, endCol: 8, bg: SHEET_COLORS.headerEmerald },
        { startCol: 8, endCol: 14, bg: SHEET_COLORS.headerIndigo },
        { startCol: 14, endCol: 19, bg: SHEET_COLORS.headerAmber },
        { startCol: 19, endCol: 23, bg: SHEET_COLORS.headerTeal },
        { startCol: 23, endCol: 30, bg: SHEET_COLORS.slateDark },
      ],
      perRowStyler: (r, row) => {
        if (rfuSheetId === undefined) return;
        const fleetGrp = String(row[3] ?? '').toUpperCase();
        if (fleetGrp === 'PMSC') {
          formatRequests.push(
            makeCellStyleRequest(rfuSheetId, r, r + 1, 3, 4, {
              bg: SHEET_COLORS.blueBg,
              fg: SHEET_COLORS.blueText,
              bold: true,
              hAlign: 'CENTER',
            })
          );
        } else if (fleetGrp === 'PMVV') {
          formatRequests.push(
            makeCellStyleRequest(rfuSheetId, r, r + 1, 3, 4, {
              bg: SHEET_COLORS.tealBg,
              fg: SHEET_COLORS.tealText,
              bold: true,
              hAlign: 'CENTER',
            })
          );
        }
        formatRequests.push(
          makeCellStyleRequest(rfuSheetId, r, r + 1, 7, 8, {
            bg: SHEET_COLORS.greenBg,
            fg: SHEET_COLORS.greenText,
            bold: true,
            hAlign: 'CENTER',
          })
        );
        const repeatText = String(row[27] ?? '');
        if (repeatText.startsWith('YA')) {
          formatRequests.push(
            makeCellStyleRequest(rfuSheetId, r, r + 1, 27, 28, {
              bg: SHEET_COLORS.roseBg,
              fg: SHEET_COLORS.roseText,
              bold: true,
              hAlign: 'CENTER',
            })
          );
        } else {
          formatRequests.push(
            makeCellStyleRequest(rfuSheetId, r, r + 1, 27, 28, {
              bg: SHEET_COLORS.greenBg,
              fg: SHEET_COLORS.greenText,
              bold: true,
              hAlign: 'CENTER',
            })
          );
        }
      },
    }
  );

  // --- Style Sheet 4: Rekap_BD_RFU ---
  const rekapSheetId = existingTitles.get('Rekap_BD_RFU');
  styleDataSheet(
    'Rekap_BD_RFU',
    rekapRows,
    [105, 115, 88, 88, 88, 108, 98, 88, 135, 240, 150, 150, 160, 230],
    {
      centerCols: [0, 4, 5, 6, 7],
      rightCols: [2, 3],
      boldCols: [1],
      newestAtBottom: true,
      headerSegments: [
        { startCol: 0, endCol: 5, bg: SHEET_COLORS.navy },
        { startCol: 5, endCol: 6, bg: SHEET_COLORS.headerEmerald },
        { startCol: 6, endCol: 9, bg: SHEET_COLORS.headerIndigo },
        { startCol: 9, endCol: 14, bg: SHEET_COLORS.headerTeal },
      ],
      perRowStyler: (r, row) => {
        if (rekapSheetId === undefined) return;
        const entry = rekapCombined[r - 1];
        if (!entry) return;
        const st = String(row[6] ?? '').toUpperCase();
        const statusStyle =
          st === 'B1'
            ? { bg: SHEET_COLORS.amberBg, fg: SHEET_COLORS.amberText, rowSoft: SHEET_COLORS.rowAmberSoft }
            : st === 'BS'
            ? { bg: SHEET_COLORS.violetBg, fg: SHEET_COLORS.violetText, rowSoft: SHEET_COLORS.rowVioletSoft }
            : st === 'B0' || st === 'B2' || st === 'B3'
            ? { bg: SHEET_COLORS.redBg, fg: SHEET_COLORS.redText, rowSoft: SHEET_COLORS.rowRedSoft }
            : { bg: SHEET_COLORS.skyBg, fg: SHEET_COLORS.skyText, rowSoft: SHEET_COLORS.rowSkySoft };

        if (!entry.isRfu) {
          // Highlight entire active BD row gently so unfinished breakdowns stand out immediately
          formatRequests.push(
            makeCellStyleRequest(rekapSheetId, r, r + 1, 0, 14, {
              bg: statusStyle.rowSoft,
              fg: SHEET_COLORS.slateText,
              fontSize: 10,
            })
          );
          formatRequests.push(
            makeCellStyleRequest(rekapSheetId, r, r + 1, 1, 2, {
              bg: statusStyle.rowSoft,
              fg: statusStyle.fg,
              bold: true,
            })
          );
          formatRequests.push(
            makeCellStyleRequest(rekapSheetId, r, r + 1, 6, 7, {
              bg: statusStyle.bg,
              fg: statusStyle.fg,
              bold: true,
              hAlign: 'CENTER',
            })
          );
          if (String(row[7] ?? '').trim()) {
            formatRequests.push(
              makeCellStyleRequest(rekapSheetId, r, r + 1, 7, 8, {
                bg: SHEET_COLORS.orangeBg,
                fg: SHEET_COLORS.orangeText,
                bold: true,
                hAlign: 'CENTER',
              })
            );
          }
        } else {
          // Completed RFU row: colorful fleet badge on UNIT CODE, fresh emerald JAM READY, semantic STATUS badge
          const unitBadge =
            entry.fleetGroup === 'PMSC'
              ? { bg: SHEET_COLORS.blueBg, fg: SHEET_COLORS.blueText }
              : entry.fleetGroup === 'PMVV'
              ? { bg: SHEET_COLORS.tealBg, fg: SHEET_COLORS.tealText }
              : { bg: SHEET_COLORS.slateSoft, fg: SHEET_COLORS.slateText };

          formatRequests.push(
            makeCellStyleRequest(rekapSheetId, r, r + 1, 1, 2, {
              bg: unitBadge.bg,
              fg: unitBadge.fg,
              bold: true,
            })
          );
          formatRequests.push(
            makeCellStyleRequest(rekapSheetId, r, r + 1, 4, 5, {
              bold: true,
              fg: SHEET_COLORS.slateText,
              hAlign: 'CENTER',
            })
          );
          formatRequests.push(
            makeCellStyleRequest(rekapSheetId, r, r + 1, 5, 6, {
              bg: SHEET_COLORS.greenBg,
              fg: SHEET_COLORS.greenText,
              bold: true,
              hAlign: 'CENTER',
            })
          );
          formatRequests.push(
            makeCellStyleRequest(rekapSheetId, r, r + 1, 6, 7, {
              bg: statusStyle.bg,
              fg: statusStyle.fg,
              bold: true,
              hAlign: 'CENTER',
            })
          );
        }

        if (String(row[10] ?? '').trim()) {
          formatRequests.push(
            makeCellStyleRequest(rekapSheetId, r, r + 1, 10, 11, {
              bg: entry.isRfu ? SHEET_COLORS.skyBg : statusStyle.rowSoft,
              fg: SHEET_COLORS.skyText,
              bold: true,
            })
          );
        }
      },
      afterGridStyled: () => {
        if (rekapSheetId === undefined) return;
        // Draw crisp medium slate divider line whenever TANGGAL changes between rows (recent 120 rows)
        const startIdx = Math.max(0, rekapCombined.length - 120);
        for (let i = startIdx; i < rekapCombined.length - 1; i++) {
          if (rekapCombined[i].tanggalBd !== rekapCombined[i + 1].tanggalBd) {
            const rowIdx = i + 1;
            formatRequests.push({
              updateBorders: {
                range: {
                  sheetId: rekapSheetId,
                  startRowIndex: rowIdx,
                  endRowIndex: rowIdx + 1,
                  startColumnIndex: 0,
                  endColumnIndex: 14,
                },
                bottom: { style: 'SOLID_MEDIUM', color: SHEET_COLORS.dividerSlate },
              },
            });
          }
        }
      },
    }
  );

  // --- Style Sheet 4b: DMCR ---
  const dmcrSheetId = existingTitles.get('DMCR');
  styleDataSheet(
    'DMCR',
    dmcrRows,
    [105, 115, 88, 92, 96, 250, 175, 270],
    {
      centerCols: [0, 2, 3, 4],
      boldCols: [1],
      newestAtBottom: true,
      headerSegments: [
        { startCol: 0, endCol: 2, bg: SHEET_COLORS.navy },
        { startCol: 2, endCol: 3, bg: SHEET_COLORS.headerCrimson },
        { startCol: 3, endCol: 4, bg: SHEET_COLORS.headerEmerald },
        { startCol: 4, endCol: 5, bg: SHEET_COLORS.headerIndigo },
        { startCol: 5, endCol: 8, bg: SHEET_COLORS.headerTeal },
      ],
      perRowStyler: (r, row) => {
        if (dmcrSheetId === undefined) return;
        const entry = dmcrEntries[r - 1];
        if (!entry) return;
        const st = String(row[4] ?? '').toUpperCase();
        const statusStyle =
          st === 'B1'
            ? { bg: SHEET_COLORS.amberBg, fg: SHEET_COLORS.amberText, rowSoft: SHEET_COLORS.rowAmberSoft }
            : st === 'BS'
            ? { bg: SHEET_COLORS.violetBg, fg: SHEET_COLORS.violetText, rowSoft: SHEET_COLORS.rowVioletSoft }
            : st === 'B0' || st === 'B2' || st === 'B3'
            ? { bg: SHEET_COLORS.redBg, fg: SHEET_COLORS.redText, rowSoft: SHEET_COLORS.rowRedSoft }
            : { bg: SHEET_COLORS.skyBg, fg: SHEET_COLORS.skyText, rowSoft: SHEET_COLORS.rowSkySoft };

        if (entry.isOngoingOnThisDay) {
          formatRequests.push(
            makeCellStyleRequest(dmcrSheetId, r, r + 1, 0, 8, {
              bg: statusStyle.rowSoft,
              fg: SHEET_COLORS.slateText,
              fontSize: 10,
            })
          );
          formatRequests.push(
            makeCellStyleRequest(dmcrSheetId, r, r + 1, 1, 2, {
              bg: statusStyle.rowSoft,
              fg: statusStyle.fg,
              bold: true,
            })
          );
        } else {
          const unitBadge =
            entry.fleetGroup === 'PMSC'
              ? { bg: SHEET_COLORS.blueBg, fg: SHEET_COLORS.blueText }
              : entry.fleetGroup === 'PMVV'
              ? { bg: SHEET_COLORS.tealBg, fg: SHEET_COLORS.tealText }
              : { bg: SHEET_COLORS.slateSoft, fg: SHEET_COLORS.slateText };

          formatRequests.push(
            makeCellStyleRequest(dmcrSheetId, r, r + 1, 1, 2, {
              bg: unitBadge.bg,
              fg: unitBadge.fg,
              bold: true,
            })
          );
          if (entry.isCompletedOnThisDay) {
            formatRequests.push(
              makeCellStyleRequest(dmcrSheetId, r, r + 1, 3, 4, {
                bg: SHEET_COLORS.greenBg,
                fg: SHEET_COLORS.greenText,
                bold: true,
                hAlign: 'CENTER',
              })
            );
          }
        }

        formatRequests.push(
          makeCellStyleRequest(dmcrSheetId, r, r + 1, 4, 5, {
            bg: statusStyle.bg,
            fg: statusStyle.fg,
            bold: true,
            hAlign: 'CENTER',
          })
        );
      },
      afterGridStyled: () => {
        if (dmcrSheetId === undefined) return;
        const startIdx = Math.max(0, dmcrEntries.length - 120);
        for (let i = startIdx; i < dmcrEntries.length - 1; i++) {
          if (dmcrEntries[i].tanggal !== dmcrEntries[i + 1].tanggal) {
            const rowIdx = i + 1;
            formatRequests.push({
              updateBorders: {
                range: {
                  sheetId: dmcrSheetId,
                  startRowIndex: rowIdx,
                  endRowIndex: rowIdx + 1,
                  startColumnIndex: 0,
                  endColumnIndex: 8,
                },
                bottom: { style: 'SOLID_MEDIUM', color: SHEET_COLORS.dividerSlate },
              },
            });
          }
        }
      },
    }
  );

  // --- Style Sheet 4: ROLE_SCM ---
  const scmSheetId = existingTitles.get('ROLE_SCM');
  styleDataSheet(
    'ROLE_SCM',
    scmRows,
    [48, 130, 105, 78, 100, 72, 95, 220, 200, 135, 145, 155, 155, 130, 210, 145, 135],
    {
      centerCols: [0, 3, 4, 5, 6, 11, 13],
      boldCols: [2],
      perRowStyler: (r, row) => {
        if (scmSheetId === undefined) return;
        const statusUpper = String(row[11] ?? '').toUpperCase();
        if (!statusUpper) return;
        if (
          statusUpper.includes('READY') ||
          statusUpper.includes('WAREHOUSE') ||
          statusUpper.includes('STOCK') ||
          statusUpper.includes('INSTALLED')
        ) {
          formatRequests.push(
            makeCellStyleRequest(scmSheetId, r, r + 1, 11, 12, {
              bg: SHEET_COLORS.greenBg,
              fg: SHEET_COLORS.greenText,
              bold: true,
              hAlign: 'CENTER',
            })
          );
        } else if (statusUpper.includes('TRANSIT') || statusUpper.includes('KIRIM') || statusUpper.includes('OTW')) {
          formatRequests.push(
            makeCellStyleRequest(scmSheetId, r, r + 1, 11, 12, {
              bg: SHEET_COLORS.skyBg,
              fg: SHEET_COLORS.skyText,
              bold: true,
              hAlign: 'CENTER',
            })
          );
        } else if (statusUpper.includes('ORDER') || statusUpper.includes('PO') || statusUpper.includes('PR')) {
          formatRequests.push(
            makeCellStyleRequest(scmSheetId, r, r + 1, 11, 12, {
              bg: SHEET_COLORS.indigoBg,
              fg: SHEET_COLORS.indigoText,
              bold: true,
              hAlign: 'CENTER',
            })
          );
        } else {
          formatRequests.push(
            makeCellStyleRequest(scmSheetId, r, r + 1, 11, 12, {
              bg: SHEET_COLORS.amberBg,
              fg: SHEET_COLORS.amberText,
              bold: true,
              hAlign: 'CENTER',
            })
          );
        }
      },
    }
  );

  // --- Style Sheet 5: Detail_Part ---
  const partSheetId = existingTitles.get('Detail_Part');
  styleDataSheet(
    'Detail_Part',
    detailPartRows,
    [48, 115, 130, 105, 78, 100, 72, 165, 200, 135, 145, 150, 150, 125, 210],
    {
      centerCols: [0, 1, 4, 5, 6, 11, 13],
      boldCols: [3],
      perRowStyler: (r, row) => {
        if (partSheetId === undefined) return;
        const src = String(row[1] ?? '');
        if (src === 'BD AKTIF') {
          formatRequests.push(
            makeCellStyleRequest(partSheetId, r, r + 1, 1, 2, {
              bg: SHEET_COLORS.redBg,
              fg: SHEET_COLORS.redText,
              bold: true,
              hAlign: 'CENTER',
            })
          );
        } else if (src === 'RIWAYAT RFU') {
          formatRequests.push(
            makeCellStyleRequest(partSheetId, r, r + 1, 1, 2, {
              bg: SHEET_COLORS.greenBg,
              fg: SHEET_COLORS.greenText,
              bold: true,
              hAlign: 'CENTER',
            })
          );
        }
      },
    }
  );

  // --- Style Sheet 6: PA_Per_Jam ---
  const hourlySheetId = existingTitles.get('PA_Per_Jam');
  styleDataSheet(
    'PA_Per_Jam',
    hourlyRows,
    [110, 72, 115, 110, 105, 105, 90, 88, 105, 320],
    {
      centerCols: [0, 1, 2, 3, 8],
      integerCols: [4, 5, 6],
      decimalCols: [7],
      boldCols: [1, 7],
      perRowStyler: (r, row) => {
        if (hourlySheetId === undefined) return;
        const shiftText = String(row[3] ?? '');
        if (shiftText === 'Shift 1') {
          formatRequests.push(
            makeCellStyleRequest(hourlySheetId, r, r + 1, 3, 4, {
              bg: SHEET_COLORS.skyBg,
              fg: SHEET_COLORS.skyText,
              bold: true,
              hAlign: 'CENTER',
            })
          );
        } else if (shiftText === 'Shift 2') {
          formatRequests.push(
            makeCellStyleRequest(hourlySheetId, r, r + 1, 3, 4, {
              bg: SHEET_COLORS.indigoBg,
              fg: SHEET_COLORS.indigoText,
              bold: true,
              hAlign: 'CENTER',
            })
          );
        } else if (shiftText.includes('Akhir')) {
          formatRequests.push(
            makeCellStyleRequest(hourlySheetId, r, r + 1, 3, 4, {
              bg: SHEET_COLORS.slateSoft,
              fg: SHEET_COLORS.navy,
              bold: true,
              hAlign: 'CENTER',
            })
          );
        }
        const paVal = row[7];
        if (typeof paVal === 'number' && Number.isFinite(paVal)) {
          const isGood = paVal >= targetPaPct;
          const isWarn = !isGood && paVal >= targetPaPct - 5;
          formatRequests.push(
            makeCellStyleRequest(hourlySheetId, r, r + 1, 7, 8, {
              bg: isGood ? SHEET_COLORS.greenBg : isWarn ? SHEET_COLORS.amberBg : SHEET_COLORS.redBg,
              fg: isGood ? SHEET_COLORS.greenText : isWarn ? SHEET_COLORS.amberText : SHEET_COLORS.redText,
              bold: true,
            })
          );
        }
        const srcText = String(row[8] ?? '');
        if (srcText === 'Manual') {
          formatRequests.push(
            makeCellStyleRequest(hourlySheetId, r, r + 1, 8, 9, {
              bg: SHEET_COLORS.amberBg,
              fg: SHEET_COLORS.amberText,
              bold: true,
              hAlign: 'CENTER',
            })
          );
        }
      },
    }
  );

  // --- Style Sheet 7: Populasi_Unit ---
  const popSheetId = existingTitles.get('Populasi_Unit');
  styleDataSheet('Populasi_Unit', populationRows, [52, 165, 125, 110, 140, 80], {
    centerCols: [0, 3, 4],
    integerCols: [5],
    boldCols: [2],
    perRowStyler: (r, row) => {
      if (popSheetId === undefined) return;
      const grp = String(row[3] ?? '').toUpperCase();
      if (grp === 'PMSC') {
        formatRequests.push(
          makeCellStyleRequest(popSheetId, r, r + 1, 3, 4, {
            bg: SHEET_COLORS.skyBg,
            fg: SHEET_COLORS.skyText,
            bold: true,
            hAlign: 'CENTER',
          })
        );
      } else if (grp === 'PMVV') {
        formatRequests.push(
          makeCellStyleRequest(popSheetId, r, r + 1, 3, 4, {
            bg: SHEET_COLORS.violetBg,
            fg: SHEET_COLORS.violetText,
            bold: true,
            hAlign: 'CENTER',
          })
        );
      }
      const st = String(row[4] ?? '').toUpperCase();
      if (st === 'RUNNING') {
        formatRequests.push(
          makeCellStyleRequest(popSheetId, r, r + 1, 4, 5, {
            bg: SHEET_COLORS.greenBg,
            fg: SHEET_COLORS.greenText,
            bold: true,
            hAlign: 'CENTER',
          })
        );
      } else if (st === 'BREAKDOWN') {
        formatRequests.push(
          makeCellStyleRequest(popSheetId, r, r + 1, 4, 5, {
            bg: SHEET_COLORS.redBg,
            fg: SHEET_COLORS.redText,
            bold: true,
            hAlign: 'CENTER',
          })
        );
      }
    },
  });

  // --- Style Sheet 8: Log_Aktivitas ---
  const logSheetId = existingTitles.get('Log_Aktivitas');
  styleDataSheet(
    'Log_Aktivitas',
    auditRows,
    [48, 155, 185, 150, 145, 110, 360],
    {
      centerCols: [0, 4, 5],
      boldCols: [5],
      perRowStyler: (r, row) => {
        if (logSheetId === undefined) return;
        const act = String(row[4] ?? '').toUpperCase();
        if (act === 'MARK_RFU') {
          formatRequests.push(
            makeCellStyleRequest(logSheetId, r, r + 1, 4, 5, {
              bg: SHEET_COLORS.greenBg,
              fg: SHEET_COLORS.greenText,
              bold: true,
              hAlign: 'CENTER',
            })
          );
        } else if (act === 'INPUT_BD') {
          formatRequests.push(
            makeCellStyleRequest(logSheetId, r, r + 1, 4, 5, {
              bg: SHEET_COLORS.redBg,
              fg: SHEET_COLORS.redText,
              bold: true,
              hAlign: 'CENTER',
            })
          );
        } else if (act === 'UPDATE_PART') {
          formatRequests.push(
            makeCellStyleRequest(logSheetId, r, r + 1, 4, 5, {
              bg: SHEET_COLORS.amberBg,
              fg: SHEET_COLORS.amberText,
              bold: true,
              hAlign: 'CENTER',
            })
          );
        } else if (act === 'SHEET_SYNC') {
          formatRequests.push(
            makeCellStyleRequest(logSheetId, r, r + 1, 4, 5, {
              bg: SHEET_COLORS.blueBg,
              fg: SHEET_COLORS.blueText,
              bold: true,
              hAlign: 'CENTER',
            })
          );
        } else {
          formatRequests.push(
            makeCellStyleRequest(logSheetId, r, r + 1, 4, 5, {
              bg: SHEET_COLORS.slateSoft,
              fg: SHEET_COLORS.slateMuted,
              bold: true,
              hAlign: 'CENTER',
            })
          );
        }
      },
    }
  );

  if (formatRequests.length > 0) {
    const CHUNK_SIZE = 2500;
    for (let i = 0; i < formatRequests.length; i += CHUNK_SIZE) {
      const chunk = formatRequests.slice(i, i + CHUNK_SIZE);
      try {
        await sheetsFetch(
          `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
            spreadsheetId
          )}:batchUpdate`,
          oauthToken,
          {
            method: 'POST',
            body: JSON.stringify({ requests: chunk }),
          }
        );
      } catch (err) {
        if (err instanceof SheetsApiError && (err.status === 401 || err.status === 403)) {
          throw err;
        }
        console.warn('Google Sheets styling warning:', err);
      }
    }
  }

  return {
    spreadsheetId,
    spreadsheetUrl: meta.spreadsheetUrl || buildSpreadsheetUrl(spreadsheetId),
    spreadsheetTitle: meta.properties?.title || MASTER_SPREADSHEET_DEFAULT_TITLE,
    lastRowSummary,
    counts: {
      activeBd: bdRecords.length,
      rfuHistory: rfuHistory.length,
      rekapBdRfu: rekapCombined.length,
      dmcrRows: dmcrEntries.length,
      scmRows: scmRows.length - 1,
      detailPartRows: detailPartRows.length - 1,
      hourlyRows: hourlyRows.length - 1,
      population: masterUnits.length,
      auditRows: sortedAuditLogs.length,
    },
  };
}

// =========================================================================
// TWO-WAY PULL: Read & Diff Spreadsheet -> Web Preview
// =========================================================================

export interface SheetPullDiffPreview {
  checkedAt: string;
  spreadsheetTitle: string;
  newUnits: FleetUnit[];
  newBdRecords: BreakdownRecord[];
  updatedBdRecords: Array<{
    record: BreakdownRecord;
    changedFields: string[];
  }>;
  rfuFromActiveBd: Array<{
    bdId: string;
    unitCode: string;
    rfuEntry: RfuHistoryRecord;
  }>;
  cancelFromActiveBd: Array<{
    bdId: string;
    unitCode: string;
  }>;
  newRfuRecords: RfuHistoryRecord[];
  updatedRfuRecords: Array<{
    record: RfuHistoryRecord;
    changedFields: string[];
  }>;
  updatedScmRecords: Array<{
    record: ScmPartTrackingRecord;
    changedFields: string[];
  }>;
  hourlyOverridesToSave: HourlySlotOverride[];
  warnings: string[];
  totalChanges: number;
  summaryText: string;
}

function cellStr(row: unknown[], idx: number | undefined): string {
  if (idx === undefined || idx < 0 || idx >= row.length) return '';
  const v = row[idx];
  return v === null || v === undefined ? '' : String(v).trim();
}

function buildHeaderIndexMap(headerRow: unknown[]): Map<string, number> {
  const map = new Map<string, number>();
  headerRow.forEach((cell, idx) => {
    const key = String(cell ?? '').trim().toLowerCase();
    if (key) map.set(key, idx);
  });
  return map;
}

function normalizeSheetDate(raw: string, fallback = ''): string {
  const s = raw.trim();
  if (!s) return fallback;
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const isoSlashMatch = s.match(/^(\d{4})[/.](\d{1,2})[/.](\d{1,2})/);
  if (isoSlashMatch) {
    return `${isoSlashMatch[1]}-${isoSlashMatch[2].padStart(2, '0')}-${isoSlashMatch[3].padStart(2, '0')}`;
  }
  const slashMatch = s.match(/^(\d{1,2})[/. -](\d{1,2})[/. -](\d{2,4})$/);
  if (slashMatch) {
    const dd = slashMatch[1].padStart(2, '0');
    const mm = slashMatch[2].padStart(2, '0');
    const rawYear = slashMatch[3];
    const yyyy = rawYear.length === 2 ? `20${rawYear}` : rawYear;
    return `${yyyy}-${mm}-${dd}`;
  }
  const monthTextMatch = s.match(/^(\d{1,2})[\s,-]+([a-zA-Z]{3,12})[\s,-]+(\d{2,4})$/);
  if (monthTextMatch) {
    const monthLookup: Record<string, string> = {
      jan: '01', januari: '01', january: '01',
      feb: '02', februari: '02', february: '02',
      mar: '03', maret: '03', march: '03',
      apr: '04', april: '04',
      mei: '05', may: '05',
      jun: '06', juni: '06', june: '06',
      jul: '07', juli: '07', july: '07',
      agu: '08', agt: '08', agustus: '08', aug: '08', august: '08',
      sep: '09', sept: '09', september: '09',
      okt: '10', oktober: '10', oct: '10', october: '10',
      nov: '11', november: '11', nop: '11',
      des: '12', desember: '12', dec: '12', december: '12',
    };
    const mm = monthLookup[monthTextMatch[2].toLowerCase()];
    if (mm) {
      const rawYear = monthTextMatch[3];
      const yyyy = rawYear.length === 2 ? `20${rawYear}` : rawYear;
      return `${yyyy}-${mm}-${monthTextMatch[1].padStart(2, '0')}`;
    }
  }
  if (/^\d{5}(\.\d+)?$/.test(s)) {
    const serial = Math.floor(Number(s));
    if (serial > 30000 && serial < 75000) {
      const ms = Date.UTC(1899, 11, 30) + serial * 86400000;
      return new Date(ms).toISOString().slice(0, 10);
    }
  }
  return fallback;
}

function addOneDayYmd(ymd: string): string {
  const m = ymd.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return ymd;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + 1));
  return d.toISOString().slice(0, 10);
}

function normalizeSheetTime(raw: string, fallback = ''): string {
  const s = raw.trim().replace('.', ':');
  if (!s) return fallback;
  const ampmMatch = s.match(/^(\d{1,2}):(\d{1,2})(?::\d{1,2})?\s*(AM|PM)$/i);
  if (ampmMatch) {
    let hh = Number(ampmMatch[1]);
    const mm = Math.min(59, Math.max(0, Number(ampmMatch[2])));
    const meridiem = ampmMatch[3].toUpperCase();
    if (meridiem === 'PM' && hh < 12) hh += 12;
    if (meridiem === 'AM' && hh === 12) hh = 0;
    hh = Math.min(23, Math.max(0, hh));
    return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  }
  const m = s.match(/^(\d{1,2}):(\d{1,2})/);
  if (m) {
    const hh = Math.min(23, Math.max(0, Number(m[1])));
    const mm = Math.min(59, Math.max(0, Number(m[2])));
    return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  }
  return fallback;
}

function parseSheetNumber(raw: string): number {
  const trimmed = raw.trim();
  if (!trimmed) return Number.NaN;
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(trimmed)) {
    return Number(trimmed.replace(/\./g, '').replace(',', '.'));
  }
  if (/^\d+,\d+$/.test(trimmed)) {
    return Number(trimmed.replace(',', '.'));
  }
  return Number(trimmed);
}

function cleanSheetMrInput(raw: string): string[] {
  return parseMrInput(raw).filter((token) => token !== '-' && token !== '—');
}

function computeExpectedSheetPartDisplay(rec: BreakdownRecord | RfuHistoryRecord): {
  mrSheet: string;
  prSheet: string;
  poSheet: string;
  statusSheet: string;
  itemSheet: string;
  hasMulti: boolean;
} {
  const lines = getNonEmptyPartLines(rec);
  const hasMulti = lines.length > 1;
  const mrSheet = hasMulti
    ? lines.map((l) => l.mr || '-').join('\n')
    : formatMrNumbers(normalizeMrList(rec.mrNumbers), '');
  const prSheet = hasMulti ? lines.map((l) => l.prPo || '-').join('\n') : rec.prNumber ?? '';
  const poSheet = hasMulti ? '' : rec.poNumber ?? '';
  const statusSheet = hasMulti
    ? lines.map((l) => l.status || '-').join('\n')
    : rec.partStatus
    ? PART_STATUS_LABELS[rec.partStatus] ?? rec.partStatus
    : '';
  const itemSheet = hasMulti
    ? lines.map((l) => l.item?.trim() || '').filter(Boolean).join('\n') || (rec.partName ?? '')
    : rec.partName ?? '';
  return { mrSheet, prSheet, poSheet, statusSheet, itemSheet, hasMulti };
}

function parseSheetBdStatus(rawCode: string, rawLabel?: string): BdStatus {
  const candidates = [rawCode, rawLabel ?? ''];
  for (const cand of candidates) {
    const clean = cand.trim().toUpperCase();
    if (!clean) continue;
    const prefix = clean.split(/[\s\-–]+/)[0];
    const valid = BD_STATUS_CATALOG.find((item) => item.code === prefix);
    if (valid) return valid.code;
    const byLabel = BD_STATUS_CATALOG.find(
      (item) => item.label.toUpperCase() === clean
    );
    if (byLabel) return byLabel.code;
  }
  return normalizeBdStatus(rawCode || rawLabel || 'B0');
}

function parseSheetPartStatus(raw: string): PartStatus {
  const clean = raw.trim();
  if (!clean) return '';
  const direct = normalizePartStatus(clean);
  if (direct) return direct;
  const lower = clean.toLowerCase();
  for (const [key, label] of Object.entries(PART_STATUS_LABELS)) {
    if (label.toLowerCase() === lower) {
      return key as PartStatus;
    }
  }
  return '';
}

function parseSheetFleetGroup(raw: string, unitCode: string): FleetGroup {
  const upper = raw.trim().toUpperCase();
  if (upper === 'PMSC' || upper === 'PMVV' || upper === 'LAINNYA') {
    return upper;
  }
  return detectFleetGroup(unitCode);
}

function resolveHourlySlotIndex(hourLabel: string, shiftLabel: string): number | null {
  const normHour = normalizeSheetTime(hourLabel);
  if (!normHour) return null;
  const hh = Number(normHour.split(':')[0]);
  if (!Number.isFinite(hh)) return null;
  const shiftLower = shiftLabel.trim().toLowerCase();
  if (shiftLower.includes('akhir')) return 24;
  if (hh >= 6 && hh <= 17) return hh - 6;
  if (hh >= 18 && hh <= 23) return hh - 6;
  if (hh >= 0 && hh <= 5) return hh + 18;
  return null;
}

export async function inspectSpreadsheetChanges(params: {
  accessToken?: string;
  appsScriptUrl?: string;
  appsScriptSecret?: string;
  spreadsheetId: string;
  isOwnerOrAdmin: boolean;
  masterUnits: FleetUnit[];
  bdRecords: BreakdownRecord[];
  rfuHistory: RfuHistoryRecord[];
  hourlyOverrides: Record<string, HourlySlotOverride>;
  scmTrackingMap?: Record<string, ScmPartTrackingRecord>;
}): Promise<SheetPullDiffPreview> {
  const {
    accessToken,
    appsScriptUrl,
    appsScriptSecret,
    spreadsheetId,
    isOwnerOrAdmin,
    masterUnits,
    bdRecords,
    rfuHistory,
    hourlyOverrides,
    scmTrackingMap = {},
  } = params;

  const useAppsScript = Boolean(appsScriptUrl?.trim());
  if (!useAppsScript && !accessToken) {
    throw new SheetsApiError('Sesi akses Google Sheets belum aktif.', 401);
  }

  const nowMs = Date.now();
  const todayStr = getCurrentDateYYYYMMDD();
  const nowTimeStr = getCurrentTimeHHMM();

  const TARGET_PULL_TABS = [
    'Populasi_Unit',
    'Unit_BD_Aktif',
    'Riwayat_RFU',
    'Rekap_BD_RFU',
    'ROLE_SCM',
    'PA_Per_Jam',
  ] as const;

  let resolvedTitle = MASTER_SPREADSHEET_DEFAULT_TITLE;
  const rowsByTab = new Map<string, unknown[][]>();

  if (useAppsScript && appsScriptUrl) {
    const res = await readTabsViaAppsScript({
      appsScriptUrl,
      appsScriptSecret,
      spreadsheetId,
      tabs: [...TARGET_PULL_TABS],
    });
    resolvedTitle = res.spreadsheetTitle || MASTER_SPREADSHEET_DEFAULT_TITLE;
    for (const tab of TARGET_PULL_TABS) {
      rowsByTab.set(tab, res.sheets?.[tab] ?? []);
    }
  } else {
    const oauthToken = accessToken!;
    // 1. Metadata check
    const meta = await sheetsFetch<SpreadsheetMetadataResponse>(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        spreadsheetId
      )}?fields=spreadsheetId,properties.title,sheets(properties(title))`,
      oauthToken
    );
    resolvedTitle = meta.properties?.title || MASTER_SPREADSHEET_DEFAULT_TITLE;

    const availableTabs = new Set(
      (meta.sheets ?? [])
        .map((s) => s.properties?.title)
        .filter((t): t is string => Boolean(t))
    );

    const tabsToRead = TARGET_PULL_TABS.filter((t) => availableTabs.has(t));

    if (tabsToRead.length > 0) {
      const rangesQuery = tabsToRead
        .map((t) => `ranges=${encodeURIComponent(quoteSheetRange(t, 'A1:AZ'))}`)
        .join('&');
      const batchRes = await sheetsFetch<BatchGetValuesResponse>(
        `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
          spreadsheetId
        )}/values:batchGet?${rangesQuery}`,
        oauthToken
      );

      tabsToRead.forEach((tab, idx) => {
        rowsByTab.set(tab, batchRes.valueRanges?.[idx]?.values ?? []);
      });
    }
  }

  const warnings: string[] = [];

  // 2. Parse Populasi_Unit
  const newUnits: FleetUnit[] = [];
  const masterByCode = new Map<string, FleetUnit>();
  for (const u of masterUnits) {
    masterByCode.set(u.code.trim().toUpperCase(), u);
  }
  let maxOrderIdx = masterUnits.reduce((m, u) => Math.max(m, u.orderIndex), 0);

  const popValues = rowsByTab.get('Populasi_Unit') ?? [];
  if (popValues.length > 1) {
    const h = buildHeaderIndexMap(popValues[0]);
    for (let r = 1; r < popValues.length; r++) {
      const row = popValues[r];
      const unitCode = cellStr(row, h.get('kode unit') ?? 2).toUpperCase().replace(/\s+/g, ' ');
      if (!unitCode) continue;
      if (!masterByCode.has(unitCode)) {
        if (!isOwnerOrAdmin) {
          warnings.push(`Populasi_Unit baris ${r + 1}: Penambahan unit baru ${unitCode} khusus Admin.`);
          continue;
        }
        maxOrderIdx += 1;
        const grp = parseSheetFleetGroup(cellStr(row, h.get('grup armada') ?? 3), unitCode);
        const rawId = cellStr(row, h.get('id') ?? 1);
        const unit: FleetUnit = {
          id: rawId || `unit-sheet-${nowMs}-${r}`,
          code: unitCode,
          fleetGroup: grp,
          orderIndex: maxOrderIdx,
        };
        newUnits.push(unit);
        masterByCode.set(unitCode, unit);
      }
    }
  }

  // 3. Parse Unit_BD_Aktif
  const newBdRecords: BreakdownRecord[] = [];
  const updatedBdRecords: Array<{ record: BreakdownRecord; changedFields: string[] }> = [];
  const rfuFromActiveBd: Array<{ bdId: string; unitCode: string; rfuEntry: RfuHistoryRecord }> = [];
  const cancelFromActiveBd: Array<{ bdId: string; unitCode: string }> = [];

  const bdById = new Map<string, BreakdownRecord>();
  const bdByUnitCode = new Map<string, BreakdownRecord>();
  for (const rec of bdRecords) {
    bdById.set(rec.id, rec);
    bdByUnitCode.set(rec.unitCode.trim().toUpperCase(), rec);
  }
  const seenNewBdCodes = new Set<string>();

  const bdValues = rowsByTab.get('Unit_BD_Aktif') ?? [];
  if (bdValues.length > 1) {
    const h = buildHeaderIndexMap(bdValues[0]);
    for (let r = 1; r < bdValues.length; r++) {
      const row = bdValues[r];
      const rawId = cellStr(row, h.get('id') ?? 1);
      const unitCode = cellStr(row, h.get('kode unit') ?? 2).toUpperCase().replace(/\s+/g, ' ');
      if (!unitCode) continue;

      const existing =
        (rawId ? bdById.get(rawId) : undefined) ?? bdByUnitCode.get(unitCode);

      const actionRaw = cellStr(row, h.get('aksi (bd / rfu / batal)') ?? h.get('aksi')).toUpperCase();
      const tanggalBd = normalizeSheetDate(
        cellStr(row, h.get('tanggal bd') ?? 4),
        existing?.tanggalBd || todayStr
      );
      const jamBd = normalizeSheetTime(
        cellStr(row, h.get('jam bd') ?? 5),
        existing?.jamBd || nowTimeStr
      );
      const status = parseSheetBdStatus(
        cellStr(row, h.get('kode status') ?? 10),
        cellStr(row, h.get('status bd') ?? 11)
      );
      const lokasi = cellStr(row, h.get('lokasi / posisi') ?? 12);
      const existingExpectedParts = existing ? computeExpectedSheetPartDisplay(existing) : null;
      const rawMrCell = cellStr(row, h.get('nomor mr') ?? 13);
      const rawPrCell = h.has('nomor pr') ? cellStr(row, h.get('nomor pr')) : '';
      const rawPoCell = h.has('nomor po') ? cellStr(row, h.get('nomor po')) : '';
      const rawPartStatusCell = cellStr(row, h.get('status part') ?? 16);
      const rawPartNameCell = cellStr(row, h.get('nama part utama') ?? 17);

      const mrNumbers =
        existing && existingExpectedParts?.hasMulti && rawMrCell === existingExpectedParts.mrSheet.trim()
          ? normalizeMrList(existing.mrNumbers)
          : cleanSheetMrInput(rawMrCell);
      const prNumber =
        existing && existingExpectedParts?.hasMulti && rawPrCell === existingExpectedParts.prSheet.trim()
          ? (existing.prNumber ?? '').trim().toUpperCase()
          : (h.has('nomor pr') ? rawPrCell : existing?.prNumber ?? '').trim().toUpperCase();
      const poNumber =
        existing && existingExpectedParts?.hasMulti && rawPoCell === existingExpectedParts.poSheet.trim()
          ? (existing.poNumber ?? '').trim().toUpperCase()
          : (h.has('nomor po') ? rawPoCell : existing?.poNumber ?? '').trim().toUpperCase();
      const partStatus =
        existing &&
        existingExpectedParts?.hasMulti &&
        rawPartStatusCell === existingExpectedParts.statusSheet.trim()
          ? normalizePartStatus(existing.partStatus)
          : parseSheetPartStatus(rawPartStatusCell);
      const partName =
        existing && existingExpectedParts?.hasMulti && rawPartNameCell === existingExpectedParts.itemSheet.trim()
          ? existing.partName ?? ''
          : rawPartNameCell;
      const partNote = cellStr(row, h.get('catatan part') ?? 18);
      const picMekanik = cellStr(row, h.get('pic mekanik') ?? 19);
      const etr = normalizeSheetTime(cellStr(row, h.get('etr') ?? 20), cellStr(row, h.get('etr') ?? 20));
      const etrNote = h.has('ket. estimasi ready')
        ? cellStr(row, h.get('ket. estimasi ready'))
        : existing?.etrNote ?? '';
      const keterangan = cellStr(row, h.get('keterangan problem') ?? 22);
      const hm = h.has('hm') ? cellStr(row, h.get('hm')) : existing?.hm ?? '';
      const km = h.has('km') ? cellStr(row, h.get('km')) : existing?.km ?? '';
      const komponen = h.has('komponen')
        ? cellStr(row, h.get('komponen'))
        : existing?.komponen ?? '';
      const subKomponen = h.has('sub komponen')
        ? cellStr(row, h.get('sub komponen'))
        : existing?.subKomponen ?? '';
      const detailSubKomponen = h.has('detail sub komponen')
        ? cellStr(row, h.get('detail sub komponen'))
        : existing?.detailSubKomponen ?? '';
      const activityPerbaikan = h.has('activity perbaikan')
        ? cellStr(row, h.get('activity perbaikan'))
        : existing?.activityPerbaikan ?? '';

      if (existing) {
        if (actionRaw === 'RFU') {
          const split = computeBdTimeSplit({ ...existing, status, partStatus }, nowMs);
          rfuFromActiveBd.push({
            bdId: existing.id,
            unitCode: existing.unitCode,
            rfuEntry: {
              id: `rfu-sheet-${nowMs}-${r}`,
              unitCode: existing.unitCode,
              fleetGroup: existing.fleetGroup,
              hm,
              km,
              jamBd,
              tanggalBd,
              jamRfu: nowTimeStr,
              tanggalRfu: todayStr,
              lokasi,
              mrNumbers,
              prNumber,
              poNumber,
              partName,
              partLines: existing.partLines,
              keterangan,
              komponen,
              subKomponen,
              detailSubKomponen,
              activityPerbaikan,
              lastStatus: status,
              picMekanik,
              etr,
              etrNote,
              partStatus,
              waitingPartMinutes: split.waitingPartMinutes,
            },
          });
          continue;
        }

        if (actionRaw === 'BATAL' || actionRaw === 'CANCEL') {
          cancelFromActiveBd.push({
            bdId: existing.id,
            unitCode: existing.unitCode,
          });
          continue;
        }

        const changedFields: string[] = [];
        if (tanggalBd !== existing.tanggalBd) changedFields.push('Tanggal BD');
        if (jamBd !== existing.jamBd) changedFields.push('Jam BD');
        if (hm !== (existing.hm ?? '')) changedFields.push('HM');
        if (km !== (existing.km ?? '')) changedFields.push('KM');
        if (status !== existing.status) changedFields.push('Status BD');
        if (lokasi !== (existing.lokasi ?? '')) changedFields.push('Lokasi');
        if (mrNumbers.join(',') !== normalizeMrList(existing.mrNumbers).join(',')) {
          changedFields.push('Nomor MR');
        }
        if (prNumber !== (existing.prNumber ?? '').trim().toUpperCase()) {
          changedFields.push('Nomor PR');
        }
        if (poNumber !== (existing.poNumber ?? '').trim().toUpperCase()) {
          changedFields.push('Nomor PO');
        }
        if (partName !== (existing.partName ?? '')) changedFields.push('Nama Part');
        if (partStatus !== normalizePartStatus(existing.partStatus)) {
          changedFields.push('Status Part');
        }
        if (partNote !== (existing.partNote ?? '')) changedFields.push('Catatan Part');
        if (picMekanik !== (existing.picMekanik ?? '')) changedFields.push('PIC Mekanik');
        if (etr !== (existing.etr ?? '')) changedFields.push('ETR');
        if (etrNote !== (existing.etrNote ?? '')) changedFields.push('Ket. Estimasi');
        if (keterangan !== (existing.keterangan ?? '')) changedFields.push('Keterangan');
        if (komponen !== (existing.komponen ?? '')) changedFields.push('Komponen');
        if (subKomponen !== (existing.subKomponen ?? '')) changedFields.push('Sub Komponen');
        if (detailSubKomponen !== (existing.detailSubKomponen ?? '')) changedFields.push('Detail Sub');
        if (activityPerbaikan !== (existing.activityPerbaikan ?? '')) changedFields.push('Activity');

        if (changedFields.length > 0) {
          const wasWaiting = Boolean((existing.waitingPartStartedAt ?? '').trim());
          const willWait = isActivelyWaitingPart(status, partStatus);
          let nextStartedAt = existing.waitingPartStartedAt ?? '';
          let nextAccumulated = existing.waitingPartAccumulatedMinutes ?? 0;
          const nowIso = new Date(nowMs).toISOString();

          if (!wasWaiting && willWait) {
            nextStartedAt = nowIso;
          } else if (wasWaiting && !willWait) {
            const startedMs = Date.parse(existing.waitingPartStartedAt ?? '');
            if (Number.isFinite(startedMs) && nowMs > startedMs) {
              nextAccumulated += Math.floor((nowMs - startedMs) / 60000);
            }
            nextStartedAt = '';
          }

          updatedBdRecords.push({
            changedFields,
            record: {
              ...existing,
              hm,
              km,
              tanggalBd,
              jamBd,
              status,
              lokasi,
              mrNumbers,
              prNumber,
              poNumber,
              partName,
              partStatus,
              partNote,
              picMekanik,
              etr,
              etrNote,
              keterangan,
              komponen,
              subKomponen,
              detailSubKomponen,
              activityPerbaikan,
              waitingPartStartedAt: nextStartedAt,
              waitingPartAccumulatedMinutes: nextAccumulated,
              updatedAt: nowIso,
            },
          });
        }
      } else {
        if (actionRaw === 'BATAL' || actionRaw === 'CANCEL' || actionRaw === 'RFU') {
          continue;
        }
        const registeredUnit = masterByCode.get(unitCode);
        if (!registeredUnit) {
          warnings.push(
            `Unit_BD_Aktif baris ${r + 1}: Unit "${unitCode}" tidak terdaftar di populasi armada.`
          );
          continue;
        }
        if (seenNewBdCodes.has(unitCode)) continue;
        seenNewBdCodes.add(unitCode);

        const nowIso = new Date(nowMs).toISOString();
        const startsWaiting = isActivelyWaitingPart(status, partStatus);
        newBdRecords.push({
          id: rawId || `bd-sheet-${nowMs}-${r}`,
          unitCode: registeredUnit.code,
          fleetGroup: registeredUnit.fleetGroup,
          hm,
          km,
          tanggalBd,
          jamBd,
          lokasi,
          mrNumbers,
          prNumber,
          poNumber,
          partName,
          keterangan,
          komponen,
          subKomponen,
          detailSubKomponen,
          activityPerbaikan,
          status,
          picMekanik,
          etr,
          etrNote,
          partStatus,
          partNote,
          waitingPartStartedAt: startsWaiting ? nowIso : '',
          waitingPartAccumulatedMinutes: 0,
          updatedAt: nowIso,
        });
      }
    }
  }

  // 4. Parse Riwayat_RFU
  const newRfuRecords: RfuHistoryRecord[] = [];
  const updatedRfuRecords: Array<{ record: RfuHistoryRecord; changedFields: string[] }> = [];

  const rfuById = new Map<string, RfuHistoryRecord>();
  const rfuByDedup = new Map<string, RfuHistoryRecord>();
  const makeRfuKey = (u: string, tb: string, jb: string, tr: string, jr: string) =>
    `${u.trim().toUpperCase()}|${tb}|${jb}|${tr}|${jr}`;
  for (const item of rfuHistory) {
    rfuById.set(item.id, item);
    rfuByDedup.set(
      makeRfuKey(item.unitCode, item.tanggalBd, item.jamBd, item.tanggalRfu, item.jamRfu),
      item
    );
  }

  const rfuValues = rowsByTab.get('Riwayat_RFU') ?? [];
  if (rfuValues.length > 1) {
    const h = buildHeaderIndexMap(rfuValues[0]);
    for (let r = 1; r < rfuValues.length; r++) {
      const row = rfuValues[r];
      const rawId = cellStr(row, h.get('id') ?? 1);
      const unitCode = cellStr(row, h.get('kode unit') ?? 2).toUpperCase().replace(/\s+/g, ' ');
      if (!unitCode) continue;

      const tanggalBd = normalizeSheetDate(cellStr(row, h.get('tanggal bd') ?? 4), todayStr);
      const jamBd = normalizeSheetTime(cellStr(row, h.get('jam bd') ?? 5), '00:00');
      const tanggalRfu = normalizeSheetDate(cellStr(row, h.get('tanggal rfu') ?? 6), tanggalBd);
      const jamRfu = normalizeSheetTime(cellStr(row, h.get('jam rfu') ?? 7), jamBd);

      const dedupKey = makeRfuKey(unitCode, tanggalBd, jamBd, tanggalRfu, jamRfu);
      const matchedById = rawId ? rfuById.get(rawId) : undefined;
      const existing = matchedById ?? rfuByDedup.get(dedupKey);

      const rawWaitNum = parseSheetNumber(cellStr(row, h.get('tunggu part (menit)') ?? 11));
      const waitingPartMinutes =
        Number.isFinite(rawWaitNum) && rawWaitNum >= 0 ? Math.round(rawWaitNum) : existing?.waitingPartMinutes ?? 0;

      const lastStatus = parseSheetBdStatus(cellStr(row, h.get('status terakhir') ?? 12));
      const lokasi = cellStr(row, h.get('lokasi / posisi') ?? 13);
      const existingExpectedParts = existing ? computeExpectedSheetPartDisplay(existing) : null;
      const rawMrCell = cellStr(row, h.get('nomor mr') ?? 14);
      const rawPrCell = h.has('nomor pr') ? cellStr(row, h.get('nomor pr')) : '';
      const rawPoCell = h.has('nomor po') ? cellStr(row, h.get('nomor po')) : '';
      const rawPartStatusCell = h.has('status part') ? cellStr(row, h.get('status part')) : '';
      const rawPartNameCell = cellStr(row, h.get('nama part utama') ?? 18);

      const mrNumbers =
        existing && existingExpectedParts?.hasMulti && rawMrCell === existingExpectedParts.mrSheet.trim()
          ? normalizeMrList(existing.mrNumbers)
          : cleanSheetMrInput(rawMrCell);
      const prNumber =
        existing && existingExpectedParts?.hasMulti && rawPrCell === existingExpectedParts.prSheet.trim()
          ? (existing.prNumber ?? '').trim().toUpperCase()
          : (h.has('nomor pr') ? rawPrCell : existing?.prNumber ?? '').trim().toUpperCase();
      const poNumber =
        existing && existingExpectedParts?.hasMulti && rawPoCell === existingExpectedParts.poSheet.trim()
          ? (existing.poNumber ?? '').trim().toUpperCase()
          : (h.has('nomor po') ? rawPoCell : existing?.poNumber ?? '').trim().toUpperCase();
      const partStatus =
        existing &&
        existingExpectedParts?.hasMulti &&
        rawPartStatusCell === existingExpectedParts.statusSheet.trim()
          ? normalizePartStatus(existing.partStatus)
          : h.has('status part')
          ? parseSheetPartStatus(rawPartStatusCell)
          : existing?.partStatus ?? '';
      const partName =
        existing && existingExpectedParts?.hasMulti && rawPartNameCell === existingExpectedParts.itemSheet.trim()
          ? existing.partName ?? ''
          : rawPartNameCell;
      const komponen = cellStr(row, h.get('komponen') ?? 19);
      const subKomponen = cellStr(row, h.get('sub komponen') ?? 20);
      const detailSubKomponen = cellStr(row, h.get('detail sub komponen') ?? 21);
      const activityPerbaikan = cellStr(row, h.get('activity perbaikan') ?? 22);
      const picMekanik = cellStr(row, h.get('pic mekanik') ?? 23);
      const etr = normalizeSheetTime(cellStr(row, h.get('etr') ?? 24), cellStr(row, h.get('etr') ?? 24));
      const etrNote = h.has('ket. estimasi ready')
        ? cellStr(row, h.get('ket. estimasi ready'))
        : existing?.etrNote ?? '';
      const keterangan = cellStr(row, h.get('keterangan problem') ?? 26);
      const hm = h.has('hm') ? cellStr(row, h.get('hm')) : existing?.hm ?? '';
      const km = h.has('km') ? cellStr(row, h.get('km')) : existing?.km ?? '';
      const fleetGroup = parseSheetFleetGroup(
        cellStr(row, h.get('grup armada') ?? 3),
        unitCode
      );

      if (existing) {
        const changedFields: string[] = [];
        if (matchedById && unitCode !== existing.unitCode.trim().toUpperCase()) {
          changedFields.push('Kode Unit');
        }
        if (matchedById && tanggalBd !== existing.tanggalBd) changedFields.push('Tanggal BD');
        if (matchedById && jamBd !== existing.jamBd) changedFields.push('Jam BD');
        if (matchedById && tanggalRfu !== existing.tanggalRfu) changedFields.push('Tanggal RFU');
        if (matchedById && jamRfu !== existing.jamRfu) changedFields.push('Jam RFU');
        if (hm !== (existing.hm ?? '')) changedFields.push('HM');
        if (km !== (existing.km ?? '')) changedFields.push('KM');
        if (lastStatus !== existing.lastStatus) changedFields.push('Status Akhir');
        if (lokasi !== (existing.lokasi ?? '')) changedFields.push('Lokasi');
        if (mrNumbers.join(',') !== normalizeMrList(existing.mrNumbers).join(',')) {
          changedFields.push('Nomor MR');
        }
        if (prNumber !== (existing.prNumber ?? '').trim().toUpperCase()) {
          changedFields.push('Nomor PR');
        }
        if (poNumber !== (existing.poNumber ?? '').trim().toUpperCase()) {
          changedFields.push('Nomor PO');
        }
        if (partStatus !== normalizePartStatus(existing.partStatus)) {
          changedFields.push('Status Part');
        }
        if (partName !== (existing.partName ?? '')) changedFields.push('Nama Part');
        if (komponen !== (existing.komponen ?? '')) changedFields.push('Komponen');
        if (subKomponen !== (existing.subKomponen ?? '')) changedFields.push('Sub Komponen');
        if (detailSubKomponen !== (existing.detailSubKomponen ?? '')) changedFields.push('Detail Sub');
        if (activityPerbaikan !== (existing.activityPerbaikan ?? '')) changedFields.push('Activity');
        if (picMekanik !== (existing.picMekanik ?? '')) changedFields.push('PIC');
        if (etr !== (existing.etr ?? '')) changedFields.push('ETR');
        if (etrNote !== (existing.etrNote ?? '')) changedFields.push('Ket. Estimasi');
        if (keterangan !== (existing.keterangan ?? '')) changedFields.push('Keterangan');
        if (waitingPartMinutes !== (existing.waitingPartMinutes ?? 0)) {
          changedFields.push('Tunggu Part');
        }

        if (changedFields.length > 0) {
          updatedRfuRecords.push({
            changedFields,
            record: {
              ...existing,
              unitCode: matchedById ? unitCode : existing.unitCode,
              tanggalBd: matchedById ? tanggalBd : existing.tanggalBd,
              jamBd: matchedById ? jamBd : existing.jamBd,
              tanggalRfu: matchedById ? tanggalRfu : existing.tanggalRfu,
              jamRfu: matchedById ? jamRfu : existing.jamRfu,
              fleetGroup,
              hm,
              km,
              lokasi,
              mrNumbers,
              prNumber,
              poNumber,
              partStatus,
              partName,
              komponen,
              subKomponen,
              detailSubKomponen,
              activityPerbaikan,
              lastStatus,
              picMekanik,
              etr,
              etrNote,
              keterangan,
              waitingPartMinutes,
            },
          });
        }
      } else {
        // Also avoid duplicate if this unit is being marked RFU from Unit_BD_Aktif in the same pull
        const alreadyRfuFromBd = rfuFromActiveBd.some(
          (x) => x.unitCode.toUpperCase() === unitCode && x.rfuEntry.tanggalRfu === tanggalRfu
        );
        if (alreadyRfuFromBd) continue;

        const newEntry: RfuHistoryRecord = {
          id: rawId || `rfu-sheet-${nowMs}-${r}`,
          unitCode,
          fleetGroup,
          hm,
          km,
          jamBd,
          tanggalBd,
          jamRfu,
          tanggalRfu,
          lokasi,
          mrNumbers,
          prNumber,
          poNumber,
          partStatus,
          partName,
          keterangan,
          komponen,
          subKomponen,
          detailSubKomponen,
          activityPerbaikan,
          lastStatus,
          picMekanik,
          etr,
          etrNote,
          waitingPartMinutes,
        };
        newRfuRecords.push(newEntry);
        rfuByDedup.set(dedupKey, newEntry);
      }
    }
  }

  // 4b. Parse Rekap_BD_RFU (14-column chronological combined tab — catches rows/edits made directly in Rekap_BD_RFU)
  const rekapValues = rowsByTab.get('Rekap_BD_RFU') ?? [];
  if (rekapValues.length > 1) {
    const h = buildHeaderIndexMap(rekapValues[0]);
    const makeShortRfuKey = (u: string, tb: string, jb: string, jr: string) =>
      `${u.trim().toUpperCase()}|${tb}|${jb}|${jr}`;

    const rfuByShortKey = new Map<string, RfuHistoryRecord>();
    for (const item of rfuHistory) {
      rfuByShortKey.set(
        makeShortRfuKey(item.unitCode, item.tanggalBd, item.jamBd, item.jamRfu),
        item
      );
    }
    for (const item of newRfuRecords) {
      rfuByShortKey.set(
        makeShortRfuKey(item.unitCode, item.tanggalBd, item.jamBd, item.jamRfu),
        item
      );
    }

    const rfuHandledIds = new Set<string>(updatedRfuRecords.map((x) => x.record.id));
    const bdHandledIds = new Set<string>([
      ...updatedBdRecords.map((x) => x.record.id),
      ...rfuFromActiveBd.map((x) => x.bdId),
      ...cancelFromActiveBd.map((x) => x.bdId),
    ]);

    for (let r = 1; r < rekapValues.length; r++) {
      const row = rekapValues[r];
      const unitCode = cellStr(row, h.get('unit code') ?? 1).toUpperCase().replace(/\s+/g, ' ');
      if (!unitCode) continue;

      const tanggalBd = normalizeSheetDate(cellStr(row, h.get('tanggal') ?? 0), todayStr);
      const hm = cellStr(row, h.get('hm') ?? 2);
      const km = cellStr(row, h.get('km') ?? 3);
      const jamBd = normalizeSheetTime(cellStr(row, h.get('bd time') ?? 4), '00:00');
      const jamRfu = normalizeSheetTime(cellStr(row, h.get('jam ready') ?? 5), '');
      const status = parseSheetBdStatus(cellStr(row, h.get('status code') ?? 6));
      const etrRaw = cellStr(row, h.get('est rfu') ?? 7);
      const etr = normalizeSheetTime(etrRaw, etrRaw);
      const lokasi = cellStr(row, h.get('position') ?? 8);
      const keterangan = cellStr(row, h.get('problem') ?? 9);
      const komponen = cellStr(row, h.get('komponen') ?? 10);
      const subKomponen = cellStr(row, h.get('sub komponen') ?? 11);
      const detailSubKomponen = cellStr(row, h.get('detail sub komponen') ?? 12);
      const activityPerbaikan = cellStr(row, h.get('activity perbaikan') ?? 13);

      if (jamRfu) {
        const shortKey = makeShortRfuKey(unitCode, tanggalBd, jamBd, jamRfu);
        const existingRfu = rfuByShortKey.get(shortKey);
        if (existingRfu) {
          if (!rfuHandledIds.has(existingRfu.id)) {
            const changedFields: string[] = [];
            if (hm !== (existingRfu.hm ?? '')) changedFields.push('HM');
            if (km !== (existingRfu.km ?? '')) changedFields.push('KM');
            if (status !== existingRfu.lastStatus) changedFields.push('Status Akhir');
            if (etr !== (existingRfu.etr ?? '')) changedFields.push('ETR');
            if (lokasi !== (existingRfu.lokasi ?? '')) changedFields.push('Lokasi');
            if (keterangan !== (existingRfu.keterangan ?? '')) changedFields.push('Keterangan');
            if (komponen !== (existingRfu.komponen ?? '')) changedFields.push('Komponen');
            if (subKomponen !== (existingRfu.subKomponen ?? '')) changedFields.push('Sub Komponen');
            if (detailSubKomponen !== (existingRfu.detailSubKomponen ?? '')) changedFields.push('Detail Sub');
            if (activityPerbaikan !== (existingRfu.activityPerbaikan ?? '')) changedFields.push('Activity');

            if (changedFields.length > 0) {
              rfuHandledIds.add(existingRfu.id);
              updatedRfuRecords.push({
                changedFields,
                record: {
                  ...existingRfu,
                  hm,
                  km,
                  lastStatus: status,
                  etr,
                  lokasi,
                  keterangan,
                  komponen,
                  subKomponen,
                  detailSubKomponen,
                  activityPerbaikan,
                },
              });
            }
          }
          continue;
        }

        const bdMatch = bdByUnitCode.get(unitCode);
        if (bdMatch && !bdHandledIds.has(bdMatch.id)) {
          const tanggalRfu = jamRfu < jamBd ? addOneDayYmd(tanggalBd) : tanggalBd;
          const split = computeBdTimeSplit({ ...bdMatch, status }, nowMs);
          bdHandledIds.add(bdMatch.id);
          const entry: RfuHistoryRecord = {
            id: `rfu-rekap-${nowMs}-${r}`,
            unitCode: bdMatch.unitCode,
            fleetGroup: bdMatch.fleetGroup,
            hm,
            km,
            jamBd,
            tanggalBd,
            jamRfu,
            tanggalRfu,
            lokasi,
            mrNumbers: bdMatch.mrNumbers,
            prNumber: bdMatch.prNumber ?? '',
            poNumber: bdMatch.poNumber ?? '',
            partName: bdMatch.partName ?? '',
            partLines: bdMatch.partLines,
            keterangan,
            komponen,
            subKomponen,
            detailSubKomponen,
            activityPerbaikan,
            lastStatus: status,
            picMekanik: bdMatch.picMekanik ?? '',
            etr,
            etrNote: bdMatch.etrNote ?? '',
            partStatus: bdMatch.partStatus ?? '',
            waitingPartMinutes: split.waitingPartMinutes,
          };
          rfuFromActiveBd.push({
            bdId: bdMatch.id,
            unitCode: bdMatch.unitCode,
            rfuEntry: entry,
          });
          rfuByShortKey.set(shortKey, entry);
          continue;
        }

        const alreadyRfuFromBd = rfuFromActiveBd.some(
          (x) =>
            x.unitCode.toUpperCase() === unitCode &&
            x.rfuEntry.jamBd === jamBd &&
            x.rfuEntry.jamRfu === jamRfu
        );
        if (alreadyRfuFromBd) continue;

        const tanggalRfu = jamRfu < jamBd ? addOneDayYmd(tanggalBd) : tanggalBd;
        const registeredUnit = masterByCode.get(unitCode);
        const newEntry: RfuHistoryRecord = {
          id: `rfu-rekap-${nowMs}-${r}`,
          unitCode: registeredUnit?.code ?? unitCode,
          fleetGroup: registeredUnit?.fleetGroup ?? detectFleetGroup(unitCode),
          hm,
          km,
          jamBd,
          tanggalBd,
          jamRfu,
          tanggalRfu,
          lokasi,
          mrNumbers: [],
          keterangan,
          komponen,
          subKomponen,
          detailSubKomponen,
          activityPerbaikan,
          lastStatus: status,
          etr,
          waitingPartMinutes: 0,
        };
        newRfuRecords.push(newEntry);
        rfuByShortKey.set(shortKey, newEntry);
      } else {
        const bdMatch = bdByUnitCode.get(unitCode);
        if (bdMatch) {
          if (!bdHandledIds.has(bdMatch.id)) {
            const changedFields: string[] = [];
            if (tanggalBd !== bdMatch.tanggalBd) changedFields.push('Tanggal BD');
            if (jamBd !== bdMatch.jamBd) changedFields.push('Jam BD');
            if (hm !== (bdMatch.hm ?? '')) changedFields.push('HM');
            if (km !== (bdMatch.km ?? '')) changedFields.push('KM');
            if (status !== bdMatch.status) changedFields.push('Status BD');
            if (etr !== (bdMatch.etr ?? '')) changedFields.push('ETR');
            if (lokasi !== (bdMatch.lokasi ?? '')) changedFields.push('Lokasi');
            if (keterangan !== (bdMatch.keterangan ?? '')) changedFields.push('Keterangan');
            if (komponen !== (bdMatch.komponen ?? '')) changedFields.push('Komponen');
            if (subKomponen !== (bdMatch.subKomponen ?? '')) changedFields.push('Sub Komponen');
            if (detailSubKomponen !== (bdMatch.detailSubKomponen ?? '')) changedFields.push('Detail Sub');
            if (activityPerbaikan !== (bdMatch.activityPerbaikan ?? '')) changedFields.push('Activity');

            if (changedFields.length > 0) {
              bdHandledIds.add(bdMatch.id);
              updatedBdRecords.push({
                changedFields,
                record: {
                  ...bdMatch,
                  tanggalBd,
                  jamBd,
                  hm,
                  km,
                  status,
                  etr,
                  lokasi,
                  keterangan,
                  komponen,
                  subKomponen,
                  detailSubKomponen,
                  activityPerbaikan,
                  updatedAt: new Date(nowMs).toISOString(),
                },
              });
            }
          }
          continue;
        }

        const registeredUnit = masterByCode.get(unitCode);
        if (!registeredUnit) {
          warnings.push(
            `Rekap_BD_RFU baris ${r + 1}: Unit "${unitCode}" tidak terdaftar di populasi armada.`
          );
          continue;
        }
        if (seenNewBdCodes.has(unitCode)) continue;
        seenNewBdCodes.add(unitCode);

        const nowIso = new Date(nowMs).toISOString();
        newBdRecords.push({
          id: `bd-rekap-${nowMs}-${r}`,
          unitCode: registeredUnit.code,
          fleetGroup: registeredUnit.fleetGroup,
          hm,
          km,
          tanggalBd,
          jamBd,
          lokasi,
          mrNumbers: [],
          keterangan,
          komponen,
          subKomponen,
          detailSubKomponen,
          activityPerbaikan,
          status,
          etr,
          waitingPartStartedAt: status === 'B1' ? nowIso : '',
          waitingPartAccumulatedMinutes: 0,
          updatedAt: nowIso,
        });
      }
    }
  }

  // 5. Parse PA_Per_Jam
  const hourlyOverridesToSave: HourlySlotOverride[] = [];
  const hourlyValues = rowsByTab.get('PA_Per_Jam') ?? [];
  if (hourlyValues.length > 1) {
    const h = buildHeaderIndexMap(hourlyValues[0]);
    const autoCache = new Map<string, ReturnType<typeof buildHourlyShiftRows>>();
    const totalPopMaster = masterByCode.size;

    for (let r = 1; r < hourlyValues.length; r++) {
      const row = hourlyValues[r];
      const shiftDate = normalizeSheetDate(cellStr(row, h.get('tanggal shift') ?? 0));
      if (!shiftDate) continue;
      const hourLabel = cellStr(row, h.get('jam') ?? 1);
      const shiftLabel = cellStr(row, h.get('shift') ?? 3);
      const slotIndex = resolveHourlySlotIndex(hourLabel, shiftLabel);
      if (slotIndex === null) continue;

      const rawPop = cellStr(row, h.get('total populasi') ?? 4);
      const rawBd = cellStr(row, h.get('total bd') ?? 6);
      if (!rawPop && !rawBd) continue;
      const pop = parseSheetNumber(rawPop);
      const bd = parseSheetNumber(rawBd);
      if (!Number.isFinite(pop) || !Number.isFinite(bd) || pop <= 0 || bd < 0) continue;

      const sourceRaw = cellStr(row, h.get('sumber data') ?? 8).toLowerCase();
      const key = `${shiftDate}__${slotIndex}`;
      const existingOv = hourlyOverrides[key];

      if (existingOv) {
        if (existingOv.totalPopulasi !== Math.round(pop) || existingOv.bdCount !== Math.round(bd)) {
          hourlyOverridesToSave.push({
            key,
            shiftDate,
            slotIndex,
            totalPopulasi: Math.round(pop),
            bdCount: Math.min(Math.round(pop), Math.round(bd)),
            updatedAt: new Date(nowMs).toISOString(),
          });
        }
      } else {
        let computedRows = autoCache.get(shiftDate);
        if (!computedRows) {
          computedRows = buildHourlyShiftRows({
            shiftDate,
            totalPopulasi: totalPopMaster,
            bdRecords,
            rfuHistory,
            overrides: hourlyOverrides,
            nowMs,
          });
          autoCache.set(shiftDate, computedRows);
        }
        const computedRow = computedRows.find((cr) => cr.slotIndex === slotIndex);
        const matchesAuto =
          computedRow &&
          (computedRow.isElapsed || computedRow.isManual) &&
          computedRow.totalPopulasi === Math.round(pop) &&
          computedRow.bdCount === Math.round(bd);

        if (sourceRaw === 'manual' || !matchesAuto) {
          hourlyOverridesToSave.push({
            key,
            shiftDate,
            slotIndex,
            totalPopulasi: Math.round(pop),
            bdCount: Math.min(Math.round(pop), Math.round(bd)),
            updatedAt: new Date(nowMs).toISOString(),
          });
        }
      }
    }
  }

  // 6. Parse ROLE_SCM (B1 SCM Part Tracking: Vendor, ETA, Status Part, Catatan SCM)
  const updatedScmRecords: Array<{ record: ScmPartTrackingRecord; changedFields: string[] }> = [];
  const scmValues = rowsByTab.get('ROLE_SCM') ?? [];
  if (scmValues.length > 1) {
    const h = buildHeaderIndexMap(scmValues[0]);
    const b1ById = new Map<string, BreakdownRecord>();
    const b1ByCode = new Map<string, BreakdownRecord>();
    for (const rec of bdRecords) {
      if (rec.status === 'B1') {
        b1ById.set(rec.id, rec);
        b1ByCode.set(rec.unitCode.trim().toUpperCase(), rec);
      }
    }

    const groupedSheetRows = new Map<
      string,
      {
        bdRec: BreakdownRecord;
        lines: Array<{
          item: string;
          mr: string;
          prPo: string;
          status: string;
          vendor: string;
          eta: string;
        }>;
        scmNote: string;
      }
    >();

    for (let r = 1; r < scmValues.length; r++) {
      const row = scmValues[r];
      const rawBdId = cellStr(row, h.get('id bd') ?? 1);
      const unitCode = cellStr(row, h.get('kode unit') ?? 2).toUpperCase().replace(/\s+/g, ' ');
      const bdRec = (rawBdId ? b1ById.get(rawBdId) : undefined) ?? (unitCode ? b1ByCode.get(unitCode) : undefined);
      if (!bdRec) continue;

      const item = cellStr(row, h.get('nama item / part') ?? 8);
      const mr = cellStr(row, h.get('nomor mr') ?? 9);
      const prPo = cellStr(row, h.get('pr / po') ?? 10);
      const status = cellStr(row, h.get('status part') ?? 11);
      const vendor = cellStr(row, h.get('vendor') ?? 12);
      const eta = cellStr(row, h.get('estimasi tiba (eta)') ?? 13);
      const scmNote = cellStr(row, h.get('catatan scm') ?? 14);

      let bucket = groupedSheetRows.get(bdRec.id);
      if (!bucket) {
        bucket = { bdRec, lines: [], scmNote };
        groupedSheetRows.set(bdRec.id, bucket);
      }
      if (scmNote && !bucket.scmNote) bucket.scmNote = scmNote;

      if (item || mr || prPo || status || vendor || eta) {
        bucket.lines.push({ item, mr, prPo, status, vendor, eta });
      }
    }

    for (const [bdId, bucket] of groupedSheetRows.entries()) {
      const existingScm = scmTrackingMap[bdId];
      const currentLines = getEffectiveScmLines(bucket.bdRec, existingScm).filter(
        (l) =>
          Boolean(l.item?.trim()) ||
          Boolean(l.mr.trim()) ||
          Boolean(l.prPo.trim()) ||
          Boolean(l.status.trim()) ||
          Boolean(l.vendor?.trim()) ||
          Boolean(l.eta?.trim())
      );
      const currentNote = existingScm?.scmNote?.trim() || bucket.bdRec.partNote?.trim() || '';

      const changedFields: string[] = [];
      if (bucket.scmNote !== currentNote) changedFields.push('Catatan SCM');

      const serializeLines = (
        arr: Array<{
          item?: string;
          mr?: string;
          prPo?: string;
          status?: string;
          vendor?: string;
          eta?: string;
        }>
      ) =>
        arr
          .map((l) =>
            [
              (l.item ?? '').trim(),
              (l.mr ?? '').trim(),
              (l.prPo ?? '').trim(),
              (l.status ?? '').trim(),
              (l.vendor ?? '').trim(),
              (l.eta ?? '').trim(),
            ].join('|')
          )
          .join('\n');

      if (serializeLines(bucket.lines) !== serializeLines(currentLines)) {
        changedFields.push('Tracking Item/Vendor/ETA');
      }

      if (changedFields.length > 0) {
        updatedScmRecords.push({
          changedFields,
          record: {
            bdId,
            unitCode: bucket.bdRec.unitCode,
            lines: bucket.lines.map((l, idx) => ({
              id: currentLines[idx]?.id || `scm-${nowMs}-${idx}`,
              item: l.item,
              mr: l.mr,
              prPo: l.prPo,
              status: l.status,
              vendor: l.vendor,
              eta: l.eta,
            })),
            scmNote: bucket.scmNote,
            updatedAt: new Date(nowMs).toISOString(),
            updatedByName: existingScm?.updatedByName || 'Spreadsheet SCM',
          },
        });
      }
    }
  }

  const totalChanges =
    newUnits.length +
    newBdRecords.length +
    updatedBdRecords.length +
    rfuFromActiveBd.length +
    cancelFromActiveBd.length +
    newRfuRecords.length +
    updatedRfuRecords.length +
    updatedScmRecords.length +
    hourlyOverridesToSave.length;

  const summaryParts: string[] = [];
  if (newBdRecords.length > 0) summaryParts.push(`+${newBdRecords.length} BD baru`);
  if (updatedBdRecords.length > 0) summaryParts.push(`${updatedBdRecords.length} BD diupdate`);
  if (rfuFromActiveBd.length > 0) summaryParts.push(`${rfuFromActiveBd.length} unit RFU`);
  if (cancelFromActiveBd.length > 0) summaryParts.push(`${cancelFromActiveBd.length} batal BD`);
  if (newRfuRecords.length > 0) summaryParts.push(`+${newRfuRecords.length} riwayat RFU`);
  if (updatedRfuRecords.length > 0) summaryParts.push(`${updatedRfuRecords.length} RFU diupdate`);
  if (updatedScmRecords.length > 0) summaryParts.push(`${updatedScmRecords.length} part SCM diupdate`);
  if (hourlyOverridesToSave.length > 0) summaryParts.push(`${hourlyOverridesToSave.length} slot PA jam`);
  if (newUnits.length > 0) summaryParts.push(`+${newUnits.length} unit baru`);

  return {
    checkedAt: new Date(nowMs).toISOString(),
    spreadsheetTitle: resolvedTitle,
    newUnits,
    newBdRecords,
    updatedBdRecords,
    rfuFromActiveBd,
    cancelFromActiveBd,
    newRfuRecords,
    updatedRfuRecords,
    updatedScmRecords,
    hourlyOverridesToSave,
    warnings,
    totalChanges,
    summaryText:
      summaryParts.length > 0
        ? summaryParts.join(', ')
        : 'Sudah sinkron (tidak ada perubahan baru di Spreadsheet)',
  };
}
