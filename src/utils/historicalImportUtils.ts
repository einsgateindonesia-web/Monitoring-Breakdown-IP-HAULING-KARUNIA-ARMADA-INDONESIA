import * as XLSX from 'xlsx';
import {
  BD_STATUS_CATALOG,
  PART_STATUS_CATALOG,
  detectFleetGroup,
  normalizePartStatus,
} from '../data/initialUnits';
import { BdStatus, PartStatus, RfuHistoryRecord } from '../types/fleet';
import {
  parseExcelBdStatus,
  parseExcelDateToYYYYMMDD,
  parseExcelTimeTo24h,
} from './bdImportUtils';
import { getCurrentDateYYYYMMDD, parseMrInput } from './fleetUtils';

export interface ParsedHistoricalImportRow {
  rowNumber: number;
  unitCode: string;
  hm: string;
  km: string;
  tanggalBd: string;
  jamBd: string;
  tanggalRfu: string;
  jamRfu: string;
  etr: string;
  lokasi: string;
  mrNumbers: string[];
  prNumber: string;
  poNumber: string;
  partName: string;
  partStatus: PartStatus;
  waitingPartMinutes: number;
  picMekanik: string;
  keterangan: string;
  komponen: string;
  subKomponen: string;
  detailSubKomponen: string;
  activityPerbaikan: string;
  lastStatus: BdStatus;
  dedupKey: string;
}

export interface ParsedHistoricalWorkbookResult {
  sheetNames: string[];
  activeSheet: string;
  rows: ParsedHistoricalImportRow[];
  emptySkipped: number;
}

type HistColKey =
  | 'no'
  | 'unit'
  | 'hm'
  | 'km'
  | 'tglBd'
  | 'jamBd'
  | 'tglRfu'
  | 'jamRfu'
  | 'etr'
  | 'lokasi'
  | 'mr'
  | 'prPo'
  | 'pr'
  | 'po'
  | 'partName'
  | 'partStatus'
  | 'waitingPart'
  | 'pic'
  | 'keterangan'
  | 'komponen'
  | 'subKomponen'
  | 'detailSubKomponen'
  | 'activity'
  | 'status';

function normalizeCellText(val: unknown): string {
  if (val === null || val === undefined) return '';
  return String(val).trim();
}

function normalizeUnitCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/\s+/g, ' ');
}

function looksLikeUnitCode(raw: string): boolean {
  const clean = normalizeUnitCode(raw);
  if (!clean || /^\d+$/.test(clean)) return false;
  return /[A-Z]/.test(clean) && /\d/.test(clean);
}

export function buildRfuDedupKey(item: {
  unitCode: string;
  tanggalBd: string;
  jamBd: string;
  tanggalRfu: string;
  jamRfu: string;
}): string {
  return [
    item.unitCode.trim().toUpperCase(),
    item.tanggalBd.trim(),
    item.jamBd.trim(),
    item.tanggalRfu.trim(),
    item.jamRfu.trim(),
  ].join('|');
}

function parseDurationTextToMinutes(raw: string): number {
  const text = raw.trim().toLowerCase();
  if (!text || text === '-' || text === '—') return 0;

  // Plain integer treated as minutes
  if (/^\d+$/.test(text)) {
    return Math.max(0, Number(text));
  }

  let minutes = 0;
  let matched = false;
  const dayMatch = text.match(/(\d+(?:[.,]\d+)?)\s*(?:h(?:ari)?|d)\b/);
  if (dayMatch && text.includes('hari')) {
    minutes += Math.round(Number(dayMatch[1].replace(',', '.')) * 24 * 60);
    matched = true;
  }
  const hourMatch = text.match(/(\d+(?:[.,]\d+)?)\s*(?:jam|j|hr|hrs|h)\b/);
  if (hourMatch && !text.includes('hari')) {
    minutes += Math.round(Number(hourMatch[1].replace(',', '.')) * 60);
    matched = true;
  }
  const minMatch = text.match(/(\d+(?:[.,]\d+)?)\s*(?:menit|mnt|m|min)\b/);
  if (minMatch) {
    minutes += Math.round(Number(minMatch[1].replace(',', '.')));
    matched = true;
  }
  return matched ? Math.max(0, minutes) : 0;
}

function parsePrPoText(raw: string): { prNumber: string; poNumber: string } {
  const text = raw.trim();
  if (!text || text === '-' || text === '—') {
    return { prNumber: '', poNumber: '' };
  }
  let prNumber = '';
  let poNumber = '';

  const prMatch = text.match(/PR\s*[:\-]?\s*([A-Z0-9\-\/]+)/i);
  const poMatch = text.match(/PO\s*[:\-]?\s*([A-Z0-9\-\/]+)/i);
  if (prMatch) prNumber = prMatch[1].trim().toUpperCase();
  if (poMatch) poNumber = poMatch[1].trim().toUpperCase();

  if (!prNumber && !poNumber && text.includes('/')) {
    const [left, right] = text.split('/').map((s) => s.trim());
    if (left && left !== '-') prNumber = left.toUpperCase();
    if (right && right !== '-') poNumber = right.toUpperCase();
  }

  return { prNumber, poNumber };
}

function parsePartStatusText(raw: string): PartStatus {
  const text = raw.trim();
  if (!text) return '';
  const direct = normalizePartStatus(text);
  if (direct) return direct;

  const upper = text.toUpperCase();
  for (const item of PART_STATUS_CATALOG) {
    if (upper.includes(item.label.toUpperCase())) {
      return item.code;
    }
  }
  if (upper.includes('TERPASANG') || upper.includes('INSTALLED')) {
    return 'INSTALLED';
  }
  if (
    upper.includes('READY') ||
    upper.includes('GUDANG') ||
    upper.includes('TERSEDIA') ||
    upper.includes('STOCK')
  ) {
    return 'READY_WAREHOUSE';
  }
  if (upper.includes('PENGIRIMAN') || upper.includes('TRANSIT') || upper.includes('KIRIM')) {
    return 'IN_TRANSIT';
  }
  if (upper.includes('PO TERBIT') || upper.includes('PROSES BELI') || upper.includes('ORDERED')) {
    return 'ORDERED';
  }
  if (upper.includes('SUDAH PR') || upper.includes('PROSES PO')) {
    return 'PR_CREATED';
  }
  if (upper.includes('MENUNGGU') || upper.includes('WAIT') || upper.includes('PR') || upper.includes('PO')) {
    return 'WAITING_PR_PO';
  }
  return '';
}

function identifyHistHeaderKey(headerRaw: string): HistColKey | null {
  const h = headerRaw.trim().toUpperCase().replace(/\s+/g, ' ');
  if (!h) return null;

  if (h === 'NO' || h === 'NO.' || h === 'NOMOR') return 'no';
  if (
    h === 'UNIT' ||
    h === 'UNIT BD' ||
    h === 'UNIT CODE' ||
    h === 'KODE UNIT' ||
    h === 'NO UNIT' ||
    h === 'CN' ||
    h.includes('UNIT BD') ||
    h.includes('UNIT CODE') ||
    h.includes('KODE UNIT')
  ) {
    return 'unit';
  }
  if (h === 'HM' || h === 'HOUR METER') return 'hm';
  if (h === 'KM' || h === 'KILOMETER') return 'km';
  if (
    h.includes('TGL RFU') ||
    h.includes('TANGGAL RFU') ||
    h.includes('TGL SELESAI') ||
    h.includes('TANGGAL SELESAI') ||
    h === 'DATE RFU'
  ) {
    return 'tglRfu';
  }
  if (
    h.includes('JAM RFU') ||
    h.includes('WAKTU RFU') ||
    h.includes('JAM SELESAI') ||
    h === 'JAM READY' ||
    h === 'TIME RFU'
  ) {
    return 'jamRfu';
  }
  if (h.includes('EST RFU') || h === 'ETR' || h.includes('ESTIMASI RFU')) {
    return 'etr';
  }
  if (
    h.includes('TGL BD') ||
    h.includes('TANGGAL BD') ||
    h.includes('TANGGAL') ||
    h.includes('TGL') ||
    h === 'DATE'
  ) {
    return 'tglBd';
  }
  if (
    h.includes('JAM BD') ||
    h.includes('WAKTU BD') ||
    h === 'BD TIME' ||
    h.includes('JAM') ||
    h === 'TIME' ||
    h === 'PUKUL'
  ) {
    return 'jamBd';
  }
  if (
    h.includes('LOKASI') ||
    h.includes('POSISI') ||
    h === 'POSITION' ||
    h.includes('AREA') ||
    h.includes('SITE')
  ) {
    return 'lokasi';
  }
  if (
    h === 'MR' ||
    h === 'NO MR' ||
    h === 'NO. MR' ||
    h === 'NOMOR MR' ||
    h.includes('NOMOR MR') ||
    h.includes('NO MR') ||
    h.includes('MATERIAL REQUEST')
  ) {
    return 'mr';
  }
  if (h === 'PR / PO' || h === 'PR/PO') return 'prPo';
  if (h === 'PR' || h === 'NO PR' || h === 'NOMOR PR') return 'pr';
  if (h === 'PO' || h === 'NO PO' || h === 'NOMOR PO') return 'po';
  if (h === 'ITEM / PART' || h === 'NAMA PART' || h === 'PART NAME' || h === 'PART') {
    return 'partName';
  }
  if (h === 'STATUS PART' || h.includes('STATUS PART')) return 'partStatus';
  if (h === 'TUNGGU PART' || h.includes('WAITING PART')) return 'waitingPart';
  if (h.includes('PIC') || h.includes('MEKANIK')) return 'pic';
  if (h.includes('DETAIL SUB')) return 'detailSubKomponen';
  if (h.includes('SUB KOMPONEN') || h.includes('SUBKOMPONEN')) return 'subKomponen';
  if (h === 'KOMPONEN' || h.includes('KOMPONEN')) return 'komponen';
  if (
    h.includes('ACTIVITY') ||
    h.includes('PERBAIKAN') ||
    h.includes('TINDAKAN') ||
    h.includes('ACTION')
  ) {
    return 'activity';
  }
  if (
    h.includes('KETERANGAN') ||
    h.includes('PROBLEM') ||
    h.includes('KELUHAN') ||
    h.includes('REMARK') ||
    h.includes('DESC')
  ) {
    return 'keterangan';
  }
  if (h.includes('STATUS')) return 'status';

  return null;
}

function parseMatrixToHistoricalRows(matrix: unknown[][]): {
  rows: ParsedHistoricalImportRow[];
  emptySkipped: number;
} {
  const defaultDate = getCurrentDateYYYYMMDD();

  const nonEmptyRows = matrix
    .map((cells, idx) => ({
      originalRowNumber: idx + 1,
      cells: Array.isArray(cells) ? cells : [],
    }))
    .filter((r) => r.cells.some((c) => normalizeCellText(c) !== ''));

  if (nonEmptyRows.length === 0) {
    return { rows: [], emptySkipped: 0 };
  }

  let headerRowIdx = -1;
  let colMap: Partial<Record<HistColKey, number>> = {};

  for (let i = 0; i < Math.min(5, nonEmptyRows.length); i++) {
    const candidateMap: Partial<Record<HistColKey, number>> = {};
    let matchedCount = 0;
    nonEmptyRows[i].cells.forEach((cell, colIdx) => {
      const key = identifyHistHeaderKey(normalizeCellText(cell));
      if (key && candidateMap[key] === undefined) {
        candidateMap[key] = colIdx;
        matchedCount += 1;
      }
    });
    if (candidateMap.unit !== undefined && matchedCount >= 2) {
      headerRowIdx = i;
      colMap = candidateMap;
      break;
    }
  }

  const dataRows = headerRowIdx >= 0 ? nonEmptyRows.slice(headerRowIdx + 1) : nonEmptyRows;
  const parsedRows: ParsedHistoricalImportRow[] = [];
  let emptySkipped = 0;

  for (const row of dataRows) {
    const cells = row.cells;

    let unitRaw = '';
    let hmRaw = '';
    let kmRaw = '';
    let tglBdRaw: unknown = '';
    let jamBdRaw: unknown = '';
    let tglRfuRaw: unknown = '';
    let jamRfuRaw: unknown = '';
    let etrRaw: unknown = '';
    let lokasiRaw = '';
    let mrRaw = '';
    let prPoRaw = '';
    let prRaw = '';
    let poRaw = '';
    let partNameRaw = '';
    let partStatusRaw = '';
    let waitingPartRaw = '';
    let picRaw = '';
    let ketRaw = '';
    let komponenRaw = '';
    let subKomponenRaw = '';
    let detailSubRaw = '';
    let activityRaw = '';
    let statusRaw = '';

    if (headerRowIdx >= 0) {
      unitRaw = colMap.unit !== undefined ? normalizeCellText(cells[colMap.unit]) : '';
      hmRaw = colMap.hm !== undefined ? normalizeCellText(cells[colMap.hm]) : '';
      kmRaw = colMap.km !== undefined ? normalizeCellText(cells[colMap.km]) : '';
      tglBdRaw = colMap.tglBd !== undefined ? cells[colMap.tglBd] : '';
      jamBdRaw = colMap.jamBd !== undefined ? cells[colMap.jamBd] : '';
      tglRfuRaw = colMap.tglRfu !== undefined ? cells[colMap.tglRfu] : '';
      jamRfuRaw = colMap.jamRfu !== undefined ? cells[colMap.jamRfu] : '';
      etrRaw = colMap.etr !== undefined ? cells[colMap.etr] : '';
      lokasiRaw = colMap.lokasi !== undefined ? normalizeCellText(cells[colMap.lokasi]) : '';
      mrRaw = colMap.mr !== undefined ? normalizeCellText(cells[colMap.mr]) : '';
      prPoRaw = colMap.prPo !== undefined ? normalizeCellText(cells[colMap.prPo]) : '';
      prRaw = colMap.pr !== undefined ? normalizeCellText(cells[colMap.pr]) : '';
      poRaw = colMap.po !== undefined ? normalizeCellText(cells[colMap.po]) : '';
      partNameRaw = colMap.partName !== undefined ? normalizeCellText(cells[colMap.partName]) : '';
      partStatusRaw =
        colMap.partStatus !== undefined ? normalizeCellText(cells[colMap.partStatus]) : '';
      waitingPartRaw =
        colMap.waitingPart !== undefined ? normalizeCellText(cells[colMap.waitingPart]) : '';
      picRaw = colMap.pic !== undefined ? normalizeCellText(cells[colMap.pic]) : '';
      ketRaw = colMap.keterangan !== undefined ? normalizeCellText(cells[colMap.keterangan]) : '';
      komponenRaw = colMap.komponen !== undefined ? normalizeCellText(cells[colMap.komponen]) : '';
      subKomponenRaw =
        colMap.subKomponen !== undefined ? normalizeCellText(cells[colMap.subKomponen]) : '';
      detailSubRaw =
        colMap.detailSubKomponen !== undefined
          ? normalizeCellText(cells[colMap.detailSubKomponen])
          : '';
      activityRaw = colMap.activity !== undefined ? normalizeCellText(cells[colMap.activity]) : '';
      statusRaw = colMap.status !== undefined ? normalizeCellText(cells[colMap.status]) : '';
    } else {
      // Positional fallback without header:
      // [NO?], UNIT, TGL BD, JAM BD, TGL RFU, JAM RFU, LOKASI, MR, KETERANGAN, KOMPONEN, ACTIVITY, STATUS
      const c0 = normalizeCellText(cells[0]);
      const c1 = normalizeCellText(cells[1]);
      const startCol = /^\d+$/.test(c0) && looksLikeUnitCode(c1) ? 1 : 0;

      unitRaw = normalizeCellText(cells[startCol]);
      tglBdRaw = cells[startCol + 1];
      jamBdRaw = cells[startCol + 2];
      tglRfuRaw = cells[startCol + 3];
      jamRfuRaw = cells[startCol + 4];
      lokasiRaw = normalizeCellText(cells[startCol + 5]);
      mrRaw = normalizeCellText(cells[startCol + 6]);
      ketRaw = normalizeCellText(cells[startCol + 7]);
      komponenRaw = normalizeCellText(cells[startCol + 8]);
      activityRaw = normalizeCellText(cells[startCol + 9]);
      statusRaw = normalizeCellText(cells[startCol + 10]);
    }

    const unitCode = normalizeUnitCode(unitRaw);
    if (!unitCode || identifyHistHeaderKey(unitCode) === 'unit') {
      emptySkipped += 1;
      continue;
    }

    const tanggalBd = parseExcelDateToYYYYMMDD(tglBdRaw, defaultDate);
    const jamBd = parseExcelTimeTo24h(jamBdRaw, '00:00');
    const tanggalRfu = parseExcelDateToYYYYMMDD(tglRfuRaw, tanggalBd);
    const jamRfu = parseExcelTimeTo24h(jamRfuRaw, jamBd);
    const etrStr = normalizeCellText(etrRaw) ? parseExcelTimeTo24h(etrRaw, '') : '';
    const parsedPrPo = parsePrPoText(prPoRaw);
    const prNumber = prRaw ? prRaw.toUpperCase() : parsedPrPo.prNumber;
    const poNumber = poRaw ? poRaw.toUpperCase() : parsedPrPo.poNumber;

    const dedupKey = buildRfuDedupKey({
      unitCode,
      tanggalBd,
      jamBd,
      tanggalRfu,
      jamRfu,
    });

    parsedRows.push({
      rowNumber: row.originalRowNumber,
      unitCode,
      hm: hmRaw,
      km: kmRaw,
      tanggalBd,
      jamBd,
      tanggalRfu,
      jamRfu,
      etr: etrStr,
      lokasi: lokasiRaw,
      mrNumbers: parseMrInput(mrRaw),
      prNumber,
      poNumber,
      partName: partNameRaw,
      partStatus: parsePartStatusText(partStatusRaw),
      waitingPartMinutes: parseDurationTextToMinutes(waitingPartRaw),
      picMekanik: picRaw,
      keterangan: ketRaw,
      komponen: komponenRaw,
      subKomponen: subKomponenRaw,
      detailSubKomponen: detailSubRaw,
      activityPerbaikan: activityRaw.slice(0, 4000),
      lastStatus: parseExcelBdStatus(statusRaw),
      dedupKey,
    });
  }

  return { rows: parsedRows, emptySkipped };
}

export function parseHistoricalExcelBuffer(
  buffer: ArrayBuffer,
  preferredSheet?: string
): ParsedHistoricalWorkbookResult {
  const workbook = XLSX.read(buffer, { type: 'array', cellDates: false });
  const sheetNames = workbook.SheetNames;
  const activeSheet =
    preferredSheet && sheetNames.includes(preferredSheet)
      ? preferredSheet
      : sheetNames[0] ?? '';

  if (!activeSheet) {
    return {
      sheetNames: [],
      activeSheet: '',
      rows: [],
      emptySkipped: 0,
    };
  }

  const sheet = workbook.Sheets[activeSheet];
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    raw: true,
    defval: '',
  });

  const parsed = parseMatrixToHistoricalRows(matrix);
  return {
    sheetNames,
    activeSheet,
    ...parsed,
  };
}

function splitDelimitedTextToMatrix(rawText: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < rawText.length; i++) {
    const ch = rawText[i];
    const next = rawText[i + 1];

    if (ch === '"') {
      if (inQuotes && next === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }

    if (ch === delimiter && !inQuotes) {
      row.push(current.trim());
      current = '';
      continue;
    }

    if ((ch === '\r' || ch === '\n') && !inQuotes) {
      if (ch === '\r' && next === '\n') {
        i += 1;
      }
      row.push(current.trim());
      rows.push(row);
      row = [];
      current = '';
      continue;
    }

    current += ch;
  }

  if (current.length > 0 || row.length > 0) {
    row.push(current.trim());
    rows.push(row);
  }

  return rows;
}

export function parseHistoricalPastedOrCsvText(rawText: string): {
  rows: ParsedHistoricalImportRow[];
  emptySkipped: number;
} {
  const cleaned = rawText.replace(/^\uFEFF/, '').trim();
  if (!cleaned) {
    return { rows: [], emptySkipped: 0 };
  }

  const firstLine = cleaned.split(/\r?\n/)[0] ?? '';
  const delimiter = firstLine.includes('\t')
    ? '\t'
    : firstLine.includes(';')
    ? ';'
    : ',';

  const matrix = splitDelimitedTextToMatrix(cleaned, delimiter);
  return parseMatrixToHistoricalRows(matrix);
}

export function convertHistoricalImportRowToRfu(
  row: ParsedHistoricalImportRow,
  idx: number
): RfuHistoryRecord {
  return {
    id: `rfu-imp-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
    unitCode: row.unitCode,
    fleetGroup: detectFleetGroup(row.unitCode),
    hm: row.hm || undefined,
    km: row.km || undefined,
    tanggalBd: row.tanggalBd,
    jamBd: row.jamBd,
    tanggalRfu: row.tanggalRfu,
    jamRfu: row.jamRfu,
    etr: row.etr || undefined,
    lokasi: row.lokasi,
    mrNumbers: row.mrNumbers,
    prNumber: row.prNumber || undefined,
    poNumber: row.poNumber || undefined,
    partName: row.partName || undefined,
    partStatus: row.partStatus || undefined,
    waitingPartMinutes: row.waitingPartMinutes > 0 ? row.waitingPartMinutes : undefined,
    keterangan: row.keterangan,
    komponen: row.komponen,
    subKomponen: row.subKomponen,
    detailSubKomponen: row.detailSubKomponen,
    activityPerbaikan: row.activityPerbaikan,
    lastStatus: row.lastStatus,
    picMekanik: row.picMekanik,
  };
}

export function downloadHistoricalExcelTemplate(variant: 'historical' | 'rfu' = 'historical'): void {
  const today = getCurrentDateYYYYMMDD();
  const sampleRows = [
    [
      'NO',
      'UNIT CODE',
      'HM',
      'KM',
      'TGL BD',
      'JAM BD',
      'TGL RFU',
      'JAM RFU',
      'EST RFU',
      'LOKASI',
      'NOMOR MR',
      'PIC MEKANIK',
      'PROBLEM',
      'KOMPONEN',
      'SUB KOMPONEN',
      'DETAIL SUB KOMPONEN',
      'ACTIVITY PERBAIKAN',
      'STATUS',
    ],
    [
      1,
      'PMSC 037',
      '12450',
      '84210',
      today,
      '07:30',
      today,
      '11:45',
      '12:00',
      'KM 12',
      'MR-24011',
      'Budi',
      'Hose hidrolik dump bocor',
      'Hydraulic System',
      'Hose & Fitting',
      'Hose High Pressure',
      'Replace hose hidrolik, top up oli hydraulic & test fungsi normal',
      'B0',
    ],
    [
      2,
      'PMVV 110',
      '18920',
      '102340',
      today,
      '13:00',
      today,
      '16:15',
      '16:30',
      'Workshop IP',
      'MR-24015, MR-24016',
      'Andi',
      'Filter solar buntu / low power',
      'Engine',
      'Fuel System',
      'Fuel Filter',
      'Replace fuel filter, bleeding sistem bahan bakar & road test',
      'B1',
    ],
  ];

  const statusRefRows = [
    ['NO', 'CODE', 'KETERANGAN STATUS'],
    ...BD_STATUS_CATALOG.map((s) => [s.no, s.code, s.label]),
  ];

  const wb = XLSX.utils.book_new();
  const wsHist = XLSX.utils.aoa_to_sheet(sampleRows);
  wsHist['!cols'] = [
    { wch: 5 },
    { wch: 13 },
    { wch: 9 },
    { wch: 9 },
    { wch: 12 },
    { wch: 9 },
    { wch: 12 },
    { wch: 9 },
    { wch: 9 },
    { wch: 18 },
    { wch: 20 },
    { wch: 14 },
    { wch: 28 },
    { wch: 18 },
    { wch: 18 },
    { wch: 20 },
    { wch: 36 },
    { wch: 10 },
  ];

  const wsRef = XLSX.utils.aoa_to_sheet(statusRefRows);
  wsRef['!cols'] = [{ wch: 6 }, { wch: 10 }, { wch: 38 }];

  XLSX.utils.book_append_sheet(
    wb,
    wsHist,
    variant === 'rfu' ? 'Riwayat_RFU' : 'Histori_BD_RFU'
  );
  XLSX.utils.book_append_sheet(wb, wsRef, 'Referensi_Status');

  const prefix =
    variant === 'rfu' ? 'template-import-riwayat-rfu' : 'template-import-histori-bd';
  XLSX.writeFile(wb, `${prefix}-${today}.xlsx`);
}
