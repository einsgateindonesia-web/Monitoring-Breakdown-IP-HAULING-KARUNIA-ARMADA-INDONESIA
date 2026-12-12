export interface AppsScriptValidationResult {
  ok: boolean;
  normalized: string;
  error?: string;
}

export function validateAppsScriptWebAppUrl(raw: string): AppsScriptValidationResult {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: true, normalized: '' };
  }
  if (!/^https:\/\/script\.google\.com\/(a\/)?macros\//.test(trimmed)) {
    return {
      ok: false,
      normalized: trimmed,
      error:
        'URL harus diawali https://script.google.com/macros/... (salin dari menu Deploy -> Aplikasi Web).',
    };
  }
  if (/\/dev(\?.*)?$/i.test(trimmed)) {
    return {
      ok: false,
      normalized: trimmed,
      error:
        'Jangan gunakan URL /dev (khusus editor). Gunakan URL Aplikasi Web yang berakhiran /exec.',
    };
  }
  if (!/\/exec(\?.*)?$/i.test(trimmed)) {
    return {
      ok: false,
      normalized: trimmed,
      error: 'URL Aplikasi Web Apps Script harus berakhiran /exec.',
    };
  }
  return { ok: true, normalized: trimmed.slice(0, 400) };
}

export function generateAppsScriptSecret(): string {
  const bytes = new Uint8Array(12);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return (
    'kai_' +
    Array.from(bytes)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
  );
}

export class AppsScriptBridgeError extends Error {
  status: number;
  constructor(message: string, status = 500) {
    super(message);
    this.name = 'AppsScriptBridgeError';
    this.status = status;
  }
}

async function callAppsScriptBridge<T>(
  appsScriptUrl: string,
  payload: Record<string, unknown>
): Promise<T> {
  const check = validateAppsScriptWebAppUrl(appsScriptUrl);
  if (!check.ok || !check.normalized) {
    throw new AppsScriptBridgeError(
      check.error || 'URL Apps Script Web App belum dikonfigurasi.',
      400
    );
  }

  let res: Response;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeoutId = controller ? setTimeout(() => controller.abort(), 120_000) : null;
  try {
    // Use text/plain;charset=utf-8 to send a simple POST without triggering a CORS preflight
    // (Google Apps Script Web Apps reject OPTIONS preflight requests).
    res = await fetch(check.normalized, {
      method: 'POST',
      redirect: 'follow',
      signal: controller?.signal,
      headers: {
        'Content-Type': 'text/plain;charset=utf-8',
      },
      body: JSON.stringify(payload),
    });
  } catch (err) {
    const isAbort =
      typeof err === 'object' &&
      err !== null &&
      'name' in err &&
      (err as { name?: unknown }).name === 'AbortError';
    throw new AppsScriptBridgeError(
      isAbort
        ? 'Sinkronisasi ke Google Apps Script melebihi batas waktu (120 detik). Coba tekan "Ulangi" atau perbarui kode Bridge v5 di menu Link Spreadsheet.'
        : 'Gagal menghubungi Google Apps Script Web App. Periksa koneksi internet dan pastikan URL /exec sudah dideploy dengan akses "Siapa saja (Anyone)".',
      isAbort ? 408 : 0
    );
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }

  const rawText = await res.text();
  if (rawText.trim().startsWith('<')) {
    throw new AppsScriptBridgeError(
      'Apps Script mengembalikan halaman login Google. Pastikan saat Deploy Aplikasi Web: "Eksekusi sebagai = Saya" dan "Yang memiliki akses = Siapa saja (Anyone)".',
      403
    );
  }

  let parsed: (T & { ok?: boolean; error?: string }) | null = null;
  try {
    parsed = JSON.parse(rawText) as T & { ok?: boolean; error?: string };
  } catch {
    throw new AppsScriptBridgeError(
      `Respon Apps Script tidak valid (HTTP ${res.status}). Pastikan Anda menyalin kode Code.gs versi terbaru.`,
      res.status || 500
    );
  }

  if (!res.ok || !parsed || parsed.ok === false) {
    throw new AppsScriptBridgeError(
      parsed?.error || `Apps Script gagal merespon (HTTP ${res.status}).`,
      res.status || 500
    );
  }

  return parsed;
}

export interface AppsScriptPingResponse {
  ok: true;
  spreadsheetTitle: string;
  spreadsheetUrl: string;
  tabs: string[];
}

export async function pingAppsScriptBridge(params: {
  appsScriptUrl: string;
  appsScriptSecret?: string;
  spreadsheetId: string;
}): Promise<AppsScriptPingResponse> {
  return callAppsScriptBridge<AppsScriptPingResponse>(params.appsScriptUrl, {
    action: 'ping',
    secret: params.appsScriptSecret ?? '',
    spreadsheetId: params.spreadsheetId,
  });
}

export interface AppsScriptReadTabsResponse {
  ok: true;
  spreadsheetTitle: string;
  spreadsheetUrl: string;
  sheets: Record<string, unknown[][]>;
}

export async function readTabsViaAppsScript(params: {
  appsScriptUrl: string;
  appsScriptSecret?: string;
  spreadsheetId: string;
  tabs: string[];
}): Promise<AppsScriptReadTabsResponse> {
  return callAppsScriptBridge<AppsScriptReadTabsResponse>(params.appsScriptUrl, {
    action: 'readTabs',
    secret: params.appsScriptSecret ?? '',
    spreadsheetId: params.spreadsheetId,
    tabs: params.tabs,
  });
}

export interface AppsScriptSheetPayload {
  title: string;
  tabColorHex: string;
  rows: (string | number)[][];
  colWidths: number[];
  centerCols?: number[];
  rightCols?: number[];
  integerCols?: number[];
  decimalCols?: number[];
  boldCols?: number[];
  headerSegments?: Array<{
    startCol: number;
    endCol: number;
    bgHex: string;
    fgHex?: string;
  }>;
}

export interface AppsScriptSyncPayload {
  spreadsheetId: string;
  ringkasanRows: (string | number)[][];
  ringkasanMeta: {
    leftRowCount: number;
    rightRowCount: number;
    bdCount: number;
    b1Count: number;
    livePaPct: number;
    targetPaPct: number;
    totalRepeatCount: number;
    pmscPaPct: number;
    pmvvPaPct: number;
  };
  sheets: AppsScriptSheetPayload[];
  rekapRowMeta: Array<{
    tanggalBd: string;
    isRfu: boolean;
    statusCode: string;
    fleetGroup: string;
    hasEtr: boolean;
    hasKomponen: boolean;
  }>;
  dmcrRowMeta?: Array<{
    tanggal: string;
    isOngoingOnThisDay: boolean;
    isCompletedOnThisDay: boolean;
    statusCode: string;
    fleetGroup: string;
  }>;
  targetPaPct: number;
}

export interface AppsScriptSyncResponse {
  ok: true;
  spreadsheetTitle: string;
  spreadsheetUrl: string;
}

export async function pushSyncViaAppsScript(params: {
  appsScriptUrl: string;
  appsScriptSecret?: string;
  payload: AppsScriptSyncPayload;
}): Promise<AppsScriptSyncResponse> {
  return callAppsScriptBridge<AppsScriptSyncResponse>(params.appsScriptUrl, {
    action: 'syncAll',
    secret: params.appsScriptSecret ?? '',
    ...params.payload,
  });
}

export function buildGoogleAppsScriptCode(options: {
  spreadsheetId?: string;
  secret?: string;
}): string {
  const safeSheetId = (options.spreadsheetId ?? '').replace(/['"\\]/g, '');
  const safeSecret = (options.secret ?? '').replace(/['"\\]/g, '');

  return `/**
 * BRIDGE OTOMATIS TANPA LOGIN — MONITORING BREAKDOWN & RFU (IP HAULING KAI)
 * Tempel seluruh kode ini ke Ekstensi -> Apps Script pada Google Spreadsheet resmi Anda,
 * lalu Deploy sebagai Aplikasi Web (Eksekusi sebagai: Saya | Akses: Siapa saja).
 */

var DEFAULT_SPREADSHEET_ID = '${safeSheetId}';
var BRIDGE_SECRET = '${safeSecret}';

function jsonOut_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function openTargetSpreadsheet_(spreadsheetId) {
  var id = spreadsheetId || DEFAULT_SPREADSHEET_ID;
  if (id) {
    return SpreadsheetApp.openById(id);
  }
  return SpreadsheetApp.getActiveSpreadsheet();
}

function doGet() {
  return jsonOut_({
    ok: true,
    service: 'IP_HAULING_KAI_SHEETS_BRIDGE',
    version: 5
  });
}

function doPost(e) {
  try {
    var raw = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    var body = JSON.parse(raw);

    if (BRIDGE_SECRET && String(body.secret || '') !== BRIDGE_SECRET) {
      return jsonOut_({ ok: false, error: 'Kode rahasia (Secret) tidak cocok.' });
    }

    var ss = openTargetSpreadsheet_(body.spreadsheetId);
    var action = String(body.action || 'ping');

    if (action === 'ping') {
      return jsonOut_({
        ok: true,
        spreadsheetTitle: ss.getName(),
        spreadsheetUrl: ss.getUrl(),
        tabs: ss.getSheets().map(function(s) { return s.getName(); })
      });
    }

    if (action === 'readTabs') {
      var requested = Array.isArray(body.tabs) ? body.tabs : [];
      var sheetsData = {};
      for (var i = 0; i < requested.length; i++) {
        var tabName = String(requested[i]);
        var sh = ss.getSheetByName(tabName);
        if (sh && sh.getLastRow() > 0 && sh.getLastColumn() > 0) {
          sheetsData[tabName] = sh.getDataRange().getDisplayValues();
        } else {
          sheetsData[tabName] = [];
        }
      }
      return jsonOut_({
        ok: true,
        spreadsheetTitle: ss.getName(),
        spreadsheetUrl: ss.getUrl(),
        sheets: sheetsData
      });
    }

    if (action === 'syncAll') {
      var lock = LockService.getScriptLock();
      lock.waitLock(25000);
      try {
        syncAllSheets_(ss, body);
        SpreadsheetApp.flush();
      } finally {
        lock.releaseLock();
      }
      return jsonOut_({
        ok: true,
        spreadsheetTitle: ss.getName(),
        spreadsheetUrl: ss.getUrl()
      });
    }

    return jsonOut_({ ok: false, error: 'Action tidak dikenal: ' + action });
  } catch (err) {
    return jsonOut_({
      ok: false,
      error: err && err.message ? err.message : String(err)
    });
  }
}

function getOrCreateSheet_(ss, title) {
  var sh = ss.getSheetByName(title);
  if (!sh) {
    sh = ss.insertSheet(title);
  }
  return sh;
}

function normalizeMatrix_(rows, colCount) {
  var out = [];
  for (var r = 0; r < rows.length; r++) {
    var src = rows[r] || [];
    var row = [];
    for (var c = 0; c < colCount; c++) {
      var v = c < src.length ? src[c] : '';
      row.push(v === null || v === undefined ? '' : v);
    }
    out.push(row);
  }
  return out;
}

function makeMatrix_(rowCount, colCount, fillVal) {
  var m = [];
  for (var r = 0; r < rowCount; r++) {
    var row = [];
    for (var c = 0; c < colCount; c++) {
      row.push(fillVal);
    }
    m.push(row);
  }
  return m;
}

function syncAllSheets_(ss, body) {
  if (Array.isArray(body.ringkasanRows) && body.ringkasanRows.length > 0) {
    writeRingkasanSheet_(ss, body.ringkasanRows, body.ringkasanMeta || {});
  }

  var sheets = Array.isArray(body.sheets) ? body.sheets : [];
  for (var i = 0; i < sheets.length; i++) {
    writeDataSheet_(
      ss,
      sheets[i],
      body.rekapRowMeta || [],
      body.dmcrRowMeta || [],
      Number(body.targetPaPct || 90)
    );
  }
}

function writeRingkasanSheet_(ss, rows, meta) {
  var sh = getOrCreateSheet_(ss, 'Ringkasan');
  if (sh.getFilter()) sh.getFilter().remove();
  sh.getRange(1, 1, Math.max(sh.getMaxRows(), 60), Math.max(sh.getMaxColumns(), 12)).breakApart();
  sh.clear();
  sh.setTabColor('#0F172A');
  sh.setHiddenGridlines(true);
  sh.setFrozenRows(2);

  var colWidths = [255, 130, 260, 28, 240, 135, 210];
  for (var c = 0; c < colWidths.length; c++) {
    sh.setColumnWidth(c + 1, colWidths[c]);
  }

  var matrix = normalizeMatrix_(rows, 7);
  var rCount = matrix.length;
  var fullRange = sh.getRange(1, 1, rCount, 7);
  fullRange.setNumberFormat('@');
  if (rCount > 5) {
    sh.getRange(6, 2, rCount - 5, 1).setNumberFormat('#,##0');
    if (rCount >= 10) sh.getRange(10, 2, 1, 1).setNumberFormat('0.0');
  }
  fullRange.setValues(matrix);
  fullRange
    .setFontFamily('Roboto')
    .setFontSize(10)
    .setFontColor('#1E293B')
    .setVerticalAlignment('middle')
    .setWrapStrategy(SpreadsheetApp.WrapStrategy.WRAP);

  sh.getRange(1, 1, 1, 7).merge().setBackground('#0F172A').setFontColor('#FFFFFF').setFontWeight('bold').setFontSize(13).setHorizontalAlignment('left');
  sh.getRange(2, 1, 1, 7).merge().setBackground('#F1F5F9').setFontColor('#475569').setFontStyle('italic').setFontSize(9).setHorizontalAlignment('left');
  sh.setRowHeight(1, 44);
  sh.setRowHeight(2, 26);
  sh.setRowHeight(3, 14);
  sh.setRowHeight(4, 32);
  sh.setRowHeight(5, 32);

  sh.getRange(4, 1, 1, 3).merge().setBackground('#1E293B').setFontColor('#FFFFFF').setFontWeight('bold');
  sh.getRange(4, 5, 1, 3).merge().setBackground('#1E293B').setFontColor('#FFFFFF').setFontWeight('bold');
  sh.getRange(5, 1, 1, 3).setBackground('#DBEAFE').setFontColor('#0F172A').setFontWeight('bold').setHorizontalAlignment('center');
  sh.getRange(5, 5, 1, 3).setBackground('#DBEAFE').setFontColor('#0F172A').setFontWeight('bold').setHorizontalAlignment('center');
  sh.getRange(8, 5, 1, 3).merge().setBackground('#1E293B').setFontColor('#FFFFFF').setFontWeight('bold');
  sh.getRange(9, 5, 1, 3).setBackground('#F1F5F9').setFontColor('#0F172A').setFontWeight('bold').setHorizontalAlignment('center');

  var leftEndRow = 4 + Number(meta.leftRowCount || 11);
  if (leftEndRow >= 4) {
    sh.getRange(4, 1, leftEndRow - 3, 3).setBorder(true, true, true, true, true, true, '#CBD5E1', SpreadsheetApp.BorderStyle.SOLID);
    if (leftEndRow >= 6) {
      sh.setRowHeights(6, leftEndRow - 5, 28);
    }
    for (var lr = 6; lr <= leftEndRow; lr++) {
      if (lr % 2 === 1) sh.getRange(lr, 1, 1, 3).setBackground('#F8FAFC');
    }
    if (leftEndRow >= 7) sh.getRange(7, 2, 1, 2).setBackground('#DCFCE7').setFontColor('#166534').setFontWeight('bold');
    if (leftEndRow >= 8) {
      var bdPos = Number(meta.bdCount || 0) > 0;
      sh.getRange(8, 2, 1, 2).setBackground(bdPos ? '#FEE2E2' : '#DCFCE7').setFontColor(bdPos ? '#991B1B' : '#166534').setFontWeight('bold');
    }
    if (leftEndRow >= 9 && Number(meta.b1Count || 0) > 0) {
      sh.getRange(9, 2, 1, 2).setBackground('#FEF3C7').setFontColor('#92400E').setFontWeight('bold');
    }
    if (leftEndRow >= 10) {
      var paOk = Number(meta.livePaPct || 0) >= Number(meta.targetPaPct || 90);
      sh.getRange(10, 2, 1, 2).setBackground(paOk ? '#DCFCE7' : '#FEE2E2').setFontColor(paOk ? '#166534' : '#991B1B').setFontWeight('bold');
    }
    if (leftEndRow >= 12 && Number(meta.totalRepeatCount || 0) > 0) {
      sh.getRange(12, 2, 1, 2).setBackground('#FFE4E6').setFontColor('#BE123C').setFontWeight('bold');
    }
  }

  var rightEndRow = 4 + Number(meta.rightRowCount || 6);
  if (rightEndRow >= 4) {
    sh.getRange(4, 5, rightEndRow - 3, 3).setBorder(true, true, true, true, true, true, '#CBD5E1', SpreadsheetApp.BorderStyle.SOLID);
    var tgt = Number(meta.targetPaPct || 90);
    if (rightEndRow >= 6) {
      var pmscOk = Number(meta.pmscPaPct || 0) >= tgt;
      sh.getRange(6, 7, 1, 1).setBackground(pmscOk ? '#DCFCE7' : '#FEF3C7').setFontColor(pmscOk ? '#166534' : '#92400E').setFontWeight('bold');
    }
    if (rightEndRow >= 7) {
      var pmvvOk = Number(meta.pmvvPaPct || 0) >= tgt;
      sh.getRange(7, 7, 1, 1).setBackground(pmvvOk ? '#DCFCE7' : '#FEF3C7').setFontColor(pmvvOk ? '#166534' : '#92400E').setFontWeight('bold');
    }
  }
}

function writeDataSheet_(ss, cfg, rekapRowMeta, dmcrRowMeta, targetPaPct) {
  var sh = getOrCreateSheet_(ss, cfg.title);
  if (sh.getFilter()) sh.getFilter().remove();
  sh.clear();
  if (cfg.tabColorHex) sh.setTabColor(cfg.tabColorHex);
  sh.setFrozenRows(1);
  sh.setHiddenGridlines(false);

  var colWidths = cfg.colWidths || [];
  var colCount = colWidths.length || ((cfg.rows && cfg.rows[0]) ? cfg.rows[0].length : 1);
  var rows = normalizeMatrix_(cfg.rows || [], colCount);
  var rowCount = rows.length;
  if (rowCount === 0) return;

  for (var c = 0; c < colWidths.length; c++) {
    sh.setColumnWidth(c + 1, colWidths[c]);
  }

  var fullRange = sh.getRange(1, 1, rowCount, colCount);
  fullRange.setNumberFormat('@');

  var intCols = cfg.integerCols || [];
  var decCols = cfg.decimalCols || [];
  if (rowCount > 1) {
    for (var ic = 0; ic < intCols.length; ic++) {
      sh.getRange(2, intCols[ic] + 1, rowCount - 1, 1).setNumberFormat('0');
    }
    for (var dc = 0; dc < decCols.length; dc++) {
      sh.getRange(2, decCols[dc] + 1, rowCount - 1, 1).setNumberFormat('0.0');
    }
  }

  fullRange.setValues(rows);
  fullRange
    .setFontFamily('Roboto')
    .setFontSize(10)
    .setVerticalAlignment('middle')
    .setWrapStrategy(SpreadsheetApp.WrapStrategy.WRAP);

  sh.setRowHeight(1, 38);

  var bgM = makeMatrix_(rowCount, colCount, '#FFFFFF');
  var fgM = makeMatrix_(rowCount, colCount, '#1E293B');
  var wtM = makeMatrix_(rowCount, colCount, 'normal');
  var alM = makeMatrix_(rowCount, colCount, 'left');

  // Header row (index 0)
  for (var hc = 0; hc < colCount; hc++) {
    bgM[0][hc] = '#0F172A';
    fgM[0][hc] = '#FFFFFF';
    wtM[0][hc] = 'bold';
    alM[0][hc] = 'center';
  }
  var segs = cfg.headerSegments || [];
  for (var s = 0; s < segs.length; s++) {
    var seg = segs[s];
    for (var sc = seg.startCol; sc < Math.min(seg.endCol, colCount); sc++) {
      bgM[0][sc] = seg.bgHex || '#0F172A';
      fgM[0][sc] = seg.fgHex || '#FFFFFF';
    }
  }

  var centerSet = {};
  (cfg.centerCols || []).forEach(function(col) { centerSet[col] = true; });
  var rightSet = {};
  (cfg.rightCols || []).forEach(function(col) { rightSet[col] = true; });
  intCols.forEach(function(col) { rightSet[col] = true; });
  decCols.forEach(function(col) { rightSet[col] = true; });
  var boldSet = {};
  (cfg.boldCols || []).forEach(function(col) { boldSet[col] = true; });

  for (var r = 1; r < rowCount; r++) {
    var isEven = r % 2 === 0;
    for (var c = 0; c < colCount; c++) {
      if (isEven) bgM[r][c] = '#F8FAFC';
      if (centerSet[c]) alM[r][c] = 'center';
      else if (rightSet[c]) alM[r][c] = 'right';
      if (boldSet[c]) {
        wtM[r][c] = 'bold';
        fgM[r][c] = '#0F172A';
      }
    }

    var row = rows[r];
    if (cfg.title === 'Rekap_BD_RFU') {
      var meta = rekapRowMeta[r - 1];
      if (meta) {
        var st = String(row[6] || '').toUpperCase();
        var stBg = '#E0F2FE', stFg = '#0369A1', rowSoft = '#F0F9FF';
        if (st === 'B1') { stBg = '#FEF3C7'; stFg = '#92400E'; rowSoft = '#FFFBEB'; }
        else if (st === 'BS') { stBg = '#EDE9FE'; stFg = '#5B21B6'; rowSoft = '#F5F3FF'; }
        else if (st === 'B0' || st === 'B2' || st === 'B3') { stBg = '#FEE2E2'; stFg = '#991B1B'; rowSoft = '#FFF1F2'; }

        if (!meta.isRfu) {
          for (var rc = 0; rc < colCount; rc++) {
            bgM[r][rc] = rowSoft;
          }
          fgM[r][1] = stFg;
          wtM[r][1] = 'bold';
          bgM[r][6] = stBg; fgM[r][6] = stFg; wtM[r][6] = 'bold'; alM[r][6] = 'center';
          if (String(row[7] || '').trim()) {
            bgM[r][7] = '#FFEDD5'; fgM[r][7] = '#9A3412'; wtM[r][7] = 'bold';
          }
        } else {
          if (meta.fleetGroup === 'PMSC') { bgM[r][1] = '#DBEAFE'; fgM[r][1] = '#1E40AF'; }
          else if (meta.fleetGroup === 'PMVV') { bgM[r][1] = '#CCFBF1'; fgM[r][1] = '#115E59'; }
          else { bgM[r][1] = '#F1F5F9'; fgM[r][1] = '#1E293B'; }
          wtM[r][1] = 'bold';
          wtM[r][4] = 'bold';
          bgM[r][5] = '#DCFCE7'; fgM[r][5] = '#166534'; wtM[r][5] = 'bold';
          bgM[r][6] = stBg; fgM[r][6] = stFg; wtM[r][6] = 'bold';
        }
        if (String(row[10] || '').trim()) {
          bgM[r][10] = meta.isRfu ? '#E0F2FE' : rowSoft;
          fgM[r][10] = '#0369A1';
          wtM[r][10] = 'bold';
        }
      }
    } else if (cfg.title === 'DMCR') {
      var dMeta = (dmcrRowMeta || [])[r - 1];
      if (dMeta) {
        var dSt = String(row[4] || '').toUpperCase();
        var dStBg = '#E0F2FE', dStFg = '#0369A1', dRowSoft = '#F0F9FF';
        if (dSt === 'B1') { dStBg = '#FEF3C7'; dStFg = '#92400E'; dRowSoft = '#FFFBEB'; }
        else if (dSt === 'BS') { dStBg = '#EDE9FE'; dStFg = '#5B21B6'; dRowSoft = '#F5F3FF'; }
        else if (dSt === 'B0' || dSt === 'B2' || dSt === 'B3') { dStBg = '#FEE2E2'; dStFg = '#991B1B'; dRowSoft = '#FFF1F2'; }

        if (dMeta.isOngoingOnThisDay) {
          for (var drc = 0; drc < colCount; drc++) {
            bgM[r][drc] = dRowSoft;
          }
          fgM[r][1] = dStFg;
          wtM[r][1] = 'bold';
        } else {
          if (dMeta.fleetGroup === 'PMSC') { bgM[r][1] = '#DBEAFE'; fgM[r][1] = '#1E40AF'; }
          else if (dMeta.fleetGroup === 'PMVV') { bgM[r][1] = '#CCFBF1'; fgM[r][1] = '#115E59'; }
          else { bgM[r][1] = '#F1F5F9'; fgM[r][1] = '#1E293B'; }
          wtM[r][1] = 'bold';
          if (dMeta.isCompletedOnThisDay) {
            bgM[r][3] = '#DCFCE7'; fgM[r][3] = '#166534'; wtM[r][3] = 'bold';
          }
        }
        bgM[r][4] = dStBg; fgM[r][4] = dStFg; wtM[r][4] = 'bold'; alM[r][4] = 'center';
      }
    } else if (cfg.title === 'Unit_BD_Aktif') {
      var fgGrp = String(row[3] || '').toUpperCase();
      if (fgGrp === 'PMSC') { bgM[r][3] = '#DBEAFE'; fgM[r][3] = '#1E40AF'; wtM[r][3] = 'bold'; }
      else if (fgGrp === 'PMVV') { bgM[r][3] = '#CCFBF1'; fgM[r][3] = '#115E59'; wtM[r][3] = 'bold'; }
      var mins = Number(row[7]);
      if (!isNaN(mins) && mins >= 720) {
        bgM[r][6] = '#FEE2E2'; fgM[r][6] = '#991B1B'; wtM[r][6] = 'bold';
        bgM[r][7] = '#FEE2E2'; fgM[r][7] = '#991B1B'; wtM[r][7] = 'bold';
      } else if (!isNaN(mins) && mins >= 360) {
        bgM[r][6] = '#FEF3C7'; fgM[r][6] = '#92400E'; wtM[r][6] = 'bold';
        bgM[r][7] = '#FEF3C7'; fgM[r][7] = '#92400E'; wtM[r][7] = 'bold';
      }
      var scode = String(row[10] || '').toUpperCase();
      var sbg = '#E0F2FE', sfg = '#0369A1';
      if (scode === 'B1') { sbg = '#FEF3C7'; sfg = '#92400E'; }
      else if (scode === 'BS') { sbg = '#EDE9FE'; sfg = '#5B21B6'; }
      else if (scode === 'B0' || scode === 'B2' || scode === 'B3') { sbg = '#FEE2E2'; sfg = '#991B1B'; }
      if (scode) {
        bgM[r][10] = sbg; fgM[r][10] = sfg; wtM[r][10] = 'bold';
        bgM[r][11] = sbg; fgM[r][11] = sfg; wtM[r][11] = 'bold';
      }
      bgM[r][23] = '#DBEAFE'; fgM[r][23] = '#1E40AF'; wtM[r][23] = 'bold';
    } else if (cfg.title === 'Riwayat_RFU') {
      var rGrp = String(row[3] || '').toUpperCase();
      if (rGrp === 'PMSC') { bgM[r][3] = '#DBEAFE'; fgM[r][3] = '#1E40AF'; wtM[r][3] = 'bold'; }
      else if (rGrp === 'PMVV') { bgM[r][3] = '#CCFBF1'; fgM[r][3] = '#115E59'; wtM[r][3] = 'bold'; }
      bgM[r][7] = '#DCFCE7'; fgM[r][7] = '#166534'; wtM[r][7] = 'bold';
      var rep = String(row[27] || '');
      if (rep.indexOf('YA') === 0) { bgM[r][27] = '#FFE4E6'; fgM[r][27] = '#BE123C'; wtM[r][27] = 'bold'; }
      else { bgM[r][27] = '#DCFCE7'; fgM[r][27] = '#166534'; wtM[r][27] = 'bold'; }
    } else if (cfg.title === 'PA_Per_Jam') {
      var paVal = Number(row[7]);
      if (row[7] !== '' && !isNaN(paVal)) {
        var isG = paVal >= targetPaPct;
        var isW = !isG && paVal >= targetPaPct - 5;
        bgM[r][7] = isG ? '#DCFCE7' : isW ? '#FEF3C7' : '#FEE2E2';
        fgM[r][7] = isG ? '#166534' : isW ? '#92400E' : '#991B1B';
        wtM[r][7] = 'bold';
      }
    } else if (cfg.title === 'Populasi_Unit') {
      var pSt = String(row[4] || '').toUpperCase();
      if (pSt === 'RUNNING') { bgM[r][4] = '#DCFCE7'; fgM[r][4] = '#166534'; wtM[r][4] = 'bold'; }
      else if (pSt === 'BREAKDOWN') { bgM[r][4] = '#FEE2E2'; fgM[r][4] = '#991B1B'; wtM[r][4] = 'bold'; }
    }
  }

  fullRange.setBackgrounds(bgM);
  fullRange.setFontColors(fgM);
  fullRange.setFontWeights(wtM);
  fullRange.setHorizontalAlignments(alM);
  fullRange.setBorder(true, true, true, true, true, true, '#CBD5E1', SpreadsheetApp.BorderStyle.SOLID);
  sh.getRange(1, 1, 1, colCount).setBorder(true, true, true, true, true, null, '#334155', SpreadsheetApp.BorderStyle.SOLID_MEDIUM);

  var toColLetter_ = function(colNum) {
    var s = '';
    var n = colNum;
    while (n > 0) {
      var m = (n - 1) % 26;
      s = String.fromCharCode(65 + m) + s;
      n = Math.floor((n - 1) / 26);
    }
    return s;
  };
  var endColLetter = toColLetter_(colCount);
  var dividerA1s = [];

  if (cfg.title === 'Rekap_BD_RFU' && rekapRowMeta.length > 1) {
    var rStart = Math.max(0, rekapRowMeta.length - 120);
    for (var i = rStart; i < rekapRowMeta.length - 1; i++) {
      if (rekapRowMeta[i].tanggalBd !== rekapRowMeta[i + 1].tanggalBd) {
        dividerA1s.push('A' + (i + 2) + ':' + endColLetter + (i + 2));
      }
    }
  } else if (cfg.title === 'DMCR' && dmcrRowMeta && dmcrRowMeta.length > 1) {
    var dStart = Math.max(0, dmcrRowMeta.length - 120);
    for (var di = dStart; di < dmcrRowMeta.length - 1; di++) {
      if (dmcrRowMeta[di].tanggal !== dmcrRowMeta[di + 1].tanggal) {
        dividerA1s.push('A' + (di + 2) + ':' + endColLetter + (di + 2));
      }
    }
  }

  if (dividerA1s.length > 0) {
    sh.getRangeList(dividerA1s).setBorder(null, null, true, null, null, null, '#64748B', SpreadsheetApp.BorderStyle.SOLID_MEDIUM);
  }

  if (rowCount > 1) {
    sh.setRowHeights(2, rowCount - 1, 26);
  }
  fullRange.createFilter();
}
`;
}
