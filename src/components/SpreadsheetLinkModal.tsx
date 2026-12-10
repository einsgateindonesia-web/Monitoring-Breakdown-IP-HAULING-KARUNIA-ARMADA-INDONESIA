import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowUpFromLine,
  Check,
  Code2,
  Copy,
  ExternalLink,
  FileSpreadsheet,
  Lock,
  RefreshCw,
  ShieldCheck,
  Unplug,
  X,
  Zap,
} from 'lucide-react';
import {
  AuditLogEntry,
  BreakdownRecord,
  FleetUnit,
  HourlySlotOverride,
  RfuHistoryRecord,
  ScmPartTrackingRecord,
  WorkspaceSheetConfig,
} from '../types/fleet';
import {
  getCachedWorkspaceAccessToken,
  requestGoogleSheetsAccessToken,
  setCachedWorkspaceAccessToken,
} from '../firebase';
import {
  AppsScriptBridgeError,
  buildGoogleAppsScriptCode,
  generateAppsScriptSecret,
  pingAppsScriptBridge,
  validateAppsScriptWebAppUrl,
} from '../services/appsScriptBridge';
import {
  createOfficialMasterSpreadsheet,
  extractSpreadsheetIdFromInput,
  inspectSpreadsheetChanges,
  MASTER_SPREADSHEET_DEFAULT_TITLE,
  SheetPullDiffPreview,
  SheetsApiError,
  syncAllDataToSingleSpreadsheet,
} from '../services/googleSheetsService';
import { buildDmcrEntries } from '../utils/dmcrUtils';

interface SpreadsheetLinkModalProps {
  isOpen: boolean;
  onClose: () => void;
  isOwnerOrAdmin: boolean;
  sheetConfig: WorkspaceSheetConfig | null;
  masterUnits: FleetUnit[];
  runningUnits: FleetUnit[];
  bdRecords: BreakdownRecord[];
  rfuHistory: RfuHistoryRecord[];
  hourlyOverrides: Record<string, HourlySlotOverride>;
  scmTrackingMap?: Record<string, ScmPartTrackingRecord>;
  auditLogs?: AuditLogEntry[];
  targetPaPct: number;
  activeShiftDate: string;
  autoCheckEnabled: boolean;
  onToggleAutoCheck: (enabled: boolean) => void;
  autoPushEnabled?: boolean;
  onToggleAutoPush?: (enabled: boolean) => void;
  onGoogleAuthorized?: () => void;
  lastSyncErrorMsg?: string | null;
  initialTab?: 'PULL' | 'PUSH';
  externalPreview: SheetPullDiffPreview | null;
  onUpdateExternalPreview: (preview: SheetPullDiffPreview | null) => void;
  onApplyPulledChanges: (preview: SheetPullDiffPreview) => Promise<void>;
  onSaveInitialSheetConfig: (payload: {
    spreadsheetId: string;
    spreadsheetUrl: string;
    spreadsheetTitle: string;
    lastSyncedAt: string;
    lastRowSummary: string;
  }) => Promise<void>;
  onUpdateSheetSyncStatus: (payload: {
    spreadsheetTitle: string;
    lastSyncedAt: string;
    lastRowSummary: string;
  }) => Promise<void>;
  onSaveAppsScriptConfig?: (payload: {
    appsScriptUrl: string;
    appsScriptSecret: string;
  }) => Promise<void>;
}

type PendingAction =
  | { type: 'CREATE_NEW' }
  | { type: 'LINK_EXISTING'; spreadsheetId: string }
  | { type: 'SYNC_EXISTING' };

export function SpreadsheetLinkModal({
  isOpen,
  onClose,
  isOwnerOrAdmin,
  sheetConfig,
  masterUnits,
  runningUnits,
  bdRecords,
  rfuHistory,
  hourlyOverrides,
  scmTrackingMap = {},
  auditLogs = [],
  targetPaPct,
  activeShiftDate,
  autoCheckEnabled,
  onToggleAutoCheck,
  autoPushEnabled = true,
  onToggleAutoPush,
  onGoogleAuthorized,
  lastSyncErrorMsg = null,
  initialTab = 'PULL',
  externalPreview,
  onUpdateExternalPreview,
  onApplyPulledChanges,
  onSaveInitialSheetConfig,
  onUpdateSheetSyncStatus,
  onSaveAppsScriptConfig,
}: SpreadsheetLinkModalProps) {
  const [hasToken, setHasToken] = useState<boolean>(() => Boolean(getCachedWorkspaceAccessToken()));
  const [activeMode, setActiveMode] = useState<'PULL' | 'PUSH'>(initialTab);
  const [connectingGoogle, setConnectingGoogle] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [inspecting, setInspecting] = useState(false);
  const [applyingPull, setApplyingPull] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [existingUrlInput, setExistingUrlInput] = useState('');
  const [showAttachExisting, setShowAttachExisting] = useState(false);
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [bridgePanelOpen, setBridgePanelOpen] = useState(false);
  const [scriptUrlInput, setScriptUrlInput] = useState('');
  const [scriptSecretInput, setScriptSecretInput] = useState('');
  const [copiedScript, setCopiedScript] = useState(false);
  const [savingBridge, setSavingBridge] = useState(false);
  const autoInspectedOnOpenRef = useRef(false);

  const hasAppsScriptBridge = Boolean(sheetConfig?.appsScriptUrl?.trim());

  const runInspectChanges = useCallback(async () => {
    if (!sheetConfig) return;
    const bridgeUrl = sheetConfig.appsScriptUrl?.trim() || '';
    const token = getCachedWorkspaceAccessToken();
    if (!bridgeUrl && !token) {
      setHasToken(false);
      return;
    }

    setErrorMsg(null);
    setInspecting(true);
    try {
      const preview = await inspectSpreadsheetChanges({
        accessToken: token ?? undefined,
        appsScriptUrl: bridgeUrl || undefined,
        appsScriptSecret: sheetConfig.appsScriptSecret ?? '',
        spreadsheetId: sheetConfig.spreadsheetId,
        isOwnerOrAdmin,
        masterUnits,
        bdRecords,
        rfuHistory,
        hourlyOverrides,
        scmTrackingMap,
      });
      onUpdateExternalPreview(preview);
    } catch (err) {
      if (err instanceof SheetsApiError && (err.status === 401 || err.status === 403)) {
        setCachedWorkspaceAccessToken(null);
        setHasToken(false);
        setErrorMsg(
          'Izin akses Google Sheets kedaluwarsa atau belum dicentang. Klik "Sign in with Google · Izinkan Sheets" lalu coba lagi.'
        );
      } else {
        setErrorMsg(
          err instanceof Error ? err.message : 'Gagal membaca pembaruan dari Google Spreadsheet.'
        );
      }
    } finally {
      setInspecting(false);
    }
  }, [
    sheetConfig,
    isOwnerOrAdmin,
    masterUnits,
    bdRecords,
    rfuHistory,
    hourlyOverrides,
    scmTrackingMap,
    onUpdateExternalPreview,
  ]);

  useEffect(() => {
    if (!isOpen) {
      autoInspectedOnOpenRef.current = false;
      return;
    }

    const tokenNow = Boolean(getCachedWorkspaceAccessToken());
    const bridgeNow = Boolean(sheetConfig?.appsScriptUrl?.trim());
    setHasToken(tokenNow);
    setErrorMsg(null);
    setSuccessMsg(null);
    setPendingAction(null);
    setActiveMode(initialTab === 'PUSH' ? 'PUSH' : 'PULL');
    setScriptUrlInput(sheetConfig?.appsScriptUrl ?? '');
    setScriptSecretInput(sheetConfig?.appsScriptSecret?.trim() || generateAppsScriptSecret());
    setBridgePanelOpen(false);

    if (
      sheetConfig &&
      autoCheckEnabled &&
      (bridgeNow || tokenNow) &&
      !autoInspectedOnOpenRef.current
    ) {
      autoInspectedOnOpenRef.current = true;
      void runInspectChanges();
    }
  }, [isOpen, initialTab, sheetConfig, autoCheckEnabled, runInspectChanges]);

  const dmcrRowCount = useMemo(
    () => (isOpen ? buildDmcrEntries({ bdRecords, rfuHistory }).length : 0),
    [isOpen, bdRecords, rfuHistory]
  );

  if (!isOpen) return null;

  const currentTokenAvailable = hasToken && Boolean(getCachedWorkspaceAccessToken());
  const effectiveSyncReady = hasAppsScriptBridge || currentTokenAvailable;

  const handleConnectGoogleSheets = async () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setConnectingGoogle(true);
    try {
      await requestGoogleSheetsAccessToken();
      setHasToken(true);
      onGoogleAuthorized?.();
      setSuccessMsg('Akun Google terhubung dengan izin Google Sheets.');
      if (sheetConfig && autoCheckEnabled) {
        await runInspectChanges();
      }
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code ?? '')
          : '';
      const msg = err instanceof Error ? err.message : '';
      const lower = msg.toLowerCase();
      if (code === 'sheets/missing-scope') {
        setErrorMsg(
          msg ||
            'Login Google berhasil, tetapi izin Google Sheets belum dicentang. Klik ulang "Sign in with Google · Izinkan Sheets" lalu centang kotak izin Google Sheets, atau gunakan Mode Tanpa Login (Apps Script Bridge) di bawah.'
        );
        if (isOwnerOrAdmin && sheetConfig && !hasAppsScriptBridge) {
          setBridgePanelOpen(true);
        }
      } else if (code === 'auth/popup-blocked') {
        setErrorMsg(
          'Popup login Google diblokir oleh browser (auth/popup-blocked). Izinkan popup untuk situs ini atau buka aplikasi di tab baru, lalu coba lagi.'
        );
      } else if (lower.includes('access_denied')) {
        setErrorMsg(
          'Akses Google Sheets ditolak oleh Google (access_denied): email ini belum masuk Test Users di OAuth Consent Screen Google Cloud, atau izin Spreadsheet tidak dicentang. Gunakan "Mode Tanpa Login (Apps Script Bridge)" di bawah agar langsung terhubung tanpa login OAuth.'
        );
        if (isOwnerOrAdmin && sheetConfig && !hasAppsScriptBridge) {
          setBridgePanelOpen(true);
        }
      } else if (
        lower.includes('popup-closed-by-user') ||
        code === 'auth/popup-closed-by-user' ||
        code === 'auth/cancelled-popup-request'
      ) {
        setErrorMsg(
          `Jendela login Google tertutup sebelum selesai (${code || 'popup-closed'}). Jika Anda membukanya dari preview iframe, buka aplikasi di tab baru atau gunakan "Mode Tanpa Login (Apps Script Bridge)" di bawah.`
        );
        if (isOwnerOrAdmin && sheetConfig && !hasAppsScriptBridge) {
          setBridgePanelOpen(true);
        }
      } else {
        setErrorMsg(
          msg
            ? `Gagal menghubungkan Google Sheets (${code || 'error'}): ${msg}`
            : 'Gagal menghubungkan izin Google Sheets. Pastikan popup diizinkan.'
        );
      }
    } finally {
      setConnectingGoogle(false);
    }
  };

  const handleCopySingleLink = async () => {
    if (!sheetConfig?.spreadsheetUrl) return;
    try {
      await navigator.clipboard.writeText(sheetConfig.spreadsheetUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2200);
    } catch {
      setErrorMsg('Gagal menyalin otomatis. Salin link langsung dari kotak URL di atas.');
    }
  };

  const handleCopyAppsScriptCode = async () => {
    if (!sheetConfig) return;
    const code = buildGoogleAppsScriptCode({
      spreadsheetId: sheetConfig.spreadsheetId,
      secret: scriptSecretInput.trim(),
    });
    try {
      await navigator.clipboard.writeText(code);
      setCopiedScript(true);
      setTimeout(() => setCopiedScript(false), 2400);
    } catch {
      setErrorMsg('Gagal menyalin kode otomatis. Coba ulang atau aktifkan izin clipboard.');
    }
  };

  const handleSaveAndTestBridge = async () => {
    if (!sheetConfig || !onSaveAppsScriptConfig) return;
    setErrorMsg(null);
    setSuccessMsg(null);

    const check = validateAppsScriptWebAppUrl(scriptUrlInput);
    if (!check.ok || !check.normalized) {
      setErrorMsg(
        check.error || 'Masukkan URL Aplikasi Web Google Apps Script (berakhiran /exec).'
      );
      return;
    }

    const cleanSecret = scriptSecretInput.trim();
    setSavingBridge(true);
    try {
      await pingAppsScriptBridge({
        appsScriptUrl: check.normalized,
        appsScriptSecret: cleanSecret,
        spreadsheetId: sheetConfig.spreadsheetId,
      });

      await onSaveAppsScriptConfig({
        appsScriptUrl: check.normalized,
        appsScriptSecret: cleanSecret,
      });

      const syncRes = await syncAllDataToSingleSpreadsheet({
        appsScriptUrl: check.normalized,
        appsScriptSecret: cleanSecret,
        spreadsheetId: sheetConfig.spreadsheetId,
        masterUnits,
        runningUnits,
        bdRecords,
        rfuHistory,
        hourlyOverrides,
        scmTrackingMap,
        auditLogs,
        targetPaPct,
        activeShiftDate,
      });

      await onUpdateSheetSyncStatus({
        spreadsheetTitle: syncRes.spreadsheetTitle,
        lastSyncedAt: new Date().toISOString(),
        lastRowSummary: syncRes.lastRowSummary,
      });

      setBridgePanelOpen(false);
      setSuccessMsg(
        'Mode Tanpa Login (Apps Script Bridge) aktif! Auto-Sync berjalan otomatis di semua perangkat tanpa login Google Sheet lagi.'
      );
    } catch (err) {
      setErrorMsg(
        err instanceof AppsScriptBridgeError || err instanceof Error
          ? err.message
          : 'Gagal menguji koneksi Apps Script Web App.'
      );
    } finally {
      setSavingBridge(false);
    }
  };

  const handleDisableBridge = async () => {
    if (!onSaveAppsScriptConfig) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    setSavingBridge(true);
    try {
      await onSaveAppsScriptConfig({
        appsScriptUrl: '',
        appsScriptSecret: '',
      });
      setScriptUrlInput('');
      setBridgePanelOpen(false);
      setSuccessMsg('Apps Script Bridge dinonaktifkan. Sinkronisasi kembali memakai izin Google OAuth.');
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal menonaktifkan Apps Script Bridge.'
      );
    } finally {
      setSavingBridge(false);
    }
  };

  const executeConfirmedAction = async () => {
    if (!pendingAction) return;
    setErrorMsg(null);
    setSuccessMsg(null);

    const bridgeUrl =
      pendingAction.type === 'SYNC_EXISTING' ? sheetConfig?.appsScriptUrl?.trim() || '' : '';
    const token = getCachedWorkspaceAccessToken();
    if (!bridgeUrl && !token) {
      setHasToken(false);
      setPendingAction(null);
      setErrorMsg('Sesi akses Google Sheets belum aktif. Klik "Hubungkan Google Sheets" di atas terlebih dahulu.');
      return;
    }

    setSyncing(true);
    try {
      let targetSpreadsheetId = sheetConfig?.spreadsheetId || '';

      if (pendingAction.type === 'CREATE_NEW') {
        if (sheetConfig) {
          throw new Error('Link Spreadsheet tunggal sudah terdaftar untuk workspace ini.');
        }
        const created = await createOfficialMasterSpreadsheet(
          token!,
          MASTER_SPREADSHEET_DEFAULT_TITLE
        );
        targetSpreadsheetId = created.spreadsheetId;
      } else if (pendingAction.type === 'LINK_EXISTING') {
        if (sheetConfig) {
          throw new Error('Link Spreadsheet tunggal sudah terdaftar untuk workspace ini.');
        }
        targetSpreadsheetId = pendingAction.spreadsheetId;
      }

      const result = await syncAllDataToSingleSpreadsheet({
        accessToken: token ?? undefined,
        appsScriptUrl: bridgeUrl || undefined,
        appsScriptSecret: sheetConfig?.appsScriptSecret ?? '',
        spreadsheetId: targetSpreadsheetId,
        masterUnits,
        runningUnits,
        bdRecords,
        rfuHistory,
        hourlyOverrides,
        scmTrackingMap,
        auditLogs,
        targetPaPct,
        activeShiftDate,
      });

      const syncedIso = new Date().toISOString();

      if (pendingAction.type === 'CREATE_NEW' || pendingAction.type === 'LINK_EXISTING') {
        await onSaveInitialSheetConfig({
          spreadsheetId: result.spreadsheetId,
          spreadsheetUrl: result.spreadsheetUrl,
          spreadsheetTitle: result.spreadsheetTitle,
          lastSyncedAt: syncedIso,
          lastRowSummary: result.lastRowSummary,
        });
        setSuccessMsg(
          '1 Link Spreadsheet resmi berhasil disiapkan dan seluruh data aplikasi telah ditulis.'
        );
      } else {
        await onUpdateSheetSyncStatus({
          spreadsheetTitle: result.spreadsheetTitle,
          lastSyncedAt: syncedIso,
          lastRowSummary: result.lastRowSummary,
        });
        setSuccessMsg(
          `Data terbaru (${result.lastRowSummary}) berhasil disinkronkan ke 1 Spreadsheet resmi.`
        );
      }

      onUpdateExternalPreview(null);
      setPendingAction(null);
      setExistingUrlInput('');
      setShowAttachExisting(false);
    } catch (err) {
      if (err instanceof SheetsApiError && (err.status === 401 || err.status === 403)) {
        setCachedWorkspaceAccessToken(null);
        setHasToken(false);
        setErrorMsg(
          'Izin akses Google Sheets kedaluwarsa atau belum dicentang. Klik "Hubungkan Google Sheets" lalu coba lagi.'
        );
      } else {
        setErrorMsg(
          err instanceof Error ? err.message : 'Gagal menyinkronkan data ke Google Sheets.'
        );
      }
      setPendingAction(null);
    } finally {
      setSyncing(false);
    }
  };

  const handleConfirmApplyPull = async () => {
    if (!externalPreview || externalPreview.totalChanges === 0) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    setApplyingPull(true);
    try {
      const appliedSummary = externalPreview.summaryText;
      await onApplyPulledChanges(externalPreview);
      onUpdateExternalPreview(null);
      setSuccessMsg(`Berhasil menerapkan perubahan dari Spreadsheet ke Web (${appliedSummary}).`);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal menerapkan perubahan dari Spreadsheet ke Web.'
      );
    } finally {
      setApplyingPull(false);
    }
  };

  const handleRequestSyncExisting = () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setPendingAction({ type: 'SYNC_EXISTING' });
  };

  const handleRequestCreateNew = () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setPendingAction({ type: 'CREATE_NEW' });
  };

  const handleRequestAttachExisting = () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    const extracted = extractSpreadsheetIdFromInput(existingUrlInput);
    if (!extracted) {
      setErrorMsg('URL atau ID Google Spreadsheet tidak valid. Tempel link Google Sheets yang lengkap.');
      return;
    }
    setPendingAction({ type: 'LINK_EXISTING', spreadsheetId: extracted });
  };

  const totalHourlyDates = new Set([
    activeShiftDate,
    ...Object.values(hourlyOverrides).map((o) => o.shiftDate).filter(Boolean),
  ]).size;
  const b1ScmCount = bdRecords.filter((rec) => rec.status === 'B1').length;

  const pendingChangesCount = externalPreview?.totalChanges ?? 0;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 dark:bg-slate-950/80 backdrop-blur-[1px] flex items-center justify-center p-3 sm:p-4 no-print"
      role="dialog"
      aria-modal="true"
      aria-labelledby="spreadsheet-modal-title"
    >
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-md bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0 mt-0.5">
              <FileSpreadsheet className="w-4 h-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2
                id="spreadsheet-modal-title"
                className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100"
              >
                1 Link Spreadsheet Resmi (Sinkronisasi 2 Arah)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Seluruh data Board BD, Riwayat RFU, Role SCM (B1), Detail Part, PA Per Jam, Populasi Armada, dan Log Aktivitas terhubung dalam 1 file Google Spreadsheet yang sama.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup modal spreadsheet"
            className="p-1.5 text-slate-400 dark:text-slate-500 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-700 rounded-md cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 overflow-y-auto ops-scroll space-y-4 text-xs">
          {(errorMsg || lastSyncErrorMsg) && (
            <div className="p-3 rounded-md bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-red-900 dark:text-red-200 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{errorMsg || lastSyncErrorMsg}</span>
            </div>
          )}

          {successMsg && (
            <div className="p-3 rounded-md bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200 flex items-start gap-2">
              <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{successMsg}</span>
            </div>
          )}

          {/* Mandatory Confirmation Dialog Before Mutating Spreadsheet */}
          {pendingAction && (
            <div className="p-4 rounded-md bg-amber-50 dark:bg-amber-950/40 border-2 border-amber-300 dark:border-amber-700 space-y-3">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="space-y-1">
                  <p className="font-bold text-slate-900 dark:text-slate-100 text-xs sm:text-sm">
                    Konfirmasi Perubahan Data Google Sheets
                  </p>
                  <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
                    {pendingAction.type === 'CREATE_NEW'
                      ? 'Aplikasi akan membuat 1 Google Spreadsheet resmi baru dan mengisi seluruh data operasional saat ini ke dalam 10 sheet:'
                      : pendingAction.type === 'LINK_EXISTING'
                      ? 'Aplikasi akan menautkan spreadsheet tersebut sebagai 1 link resmi tim dan memperbarui isi 10 sheet di dalamnya:'
                      : 'Seluruh isi 10 sheet pada spreadsheet resmi di bawah ini akan diperbarui/ditimpa dengan data operasional terbaru dari aplikasi:'}
                  </p>
                </div>
              </div>

              <ul className="pl-6 list-disc text-[11px] text-slate-800 dark:text-slate-200 space-y-0.5 font-mono">
                <li>Ringkasan (KPI Live, Target PA {targetPaPct.toFixed(1)}%, PMSC/PMVV)</li>
                <li>Unit_BD_Aktif ({bdRecords.length} baris + Ket. Estimasi Ready)</li>
                <li>Riwayat_RFU ({rfuHistory.length} baris riwayat &amp; histori)</li>
                <li>Rekap_BD_RFU ({bdRecords.length + rfuHistory.length} baris rekap kronologis 14 kolom)</li>
                <li>DMCR ({dmcrRowCount} baris breakdown harian 06:00–06:00, 8 kolom)</li>
                <li>ROLE_SCM ({b1ScmCount} unit BD B1: Vendor, ETA, Catatan SCM)</li>
                <li>Detail_Part (Rincian multi-baris item part BD &amp; RFU)</li>
                <li>PA_Per_Jam ({totalHourlyDates} tanggal shift × 25 slot jam)</li>
                <li>Populasi_Unit ({masterUnits.length} unit terdaftar)</li>
                <li>Log_Aktivitas ({auditLogs.length} catatan aktivitas tim)</li>
              </ul>

              {sheetConfig && (
                <p className="text-[11px] font-mono text-slate-600 dark:text-slate-300 break-all bg-white/80 dark:bg-slate-900/80 px-2.5 py-1.5 rounded border border-amber-200 dark:border-amber-800">
                  Target: {sheetConfig.spreadsheetUrl}
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={syncing}
                  onClick={() => setPendingAction(null)}
                  className="px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 rounded cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={syncing}
                  onClick={() => void executeConfirmedAction()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-700 disabled:opacity-60 rounded cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} aria-hidden="true" />
                  <span>{syncing ? 'Menyinkronkan...' : 'Konfirmasi & Sinkronkan'}</span>
                </button>
              </div>
            </div>
          )}

          {/* Google Sheets OAuth Connection Box (hidden when Apps Script zero-login bridge is active) */}
          {!currentTokenAvailable && !hasAppsScriptBridge && (
            <div className="p-3.5 rounded-md bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2.5">
              <div className="flex items-start gap-2">
                <ShieldCheck className="w-4 h-4 text-blue-700 dark:text-blue-400 shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <p className="font-semibold text-slate-900 dark:text-slate-100">
                    Hubungkan Izin Google Sheets untuk Sinkronisasi 2 Arah
                  </p>
                  <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                    {sheetConfig
                      ? 'Login sementara sesi ini, atau pasang Mode Tanpa Login (Apps Script Bridge) di bawah agar tidak perlu login ulang.'
                      : 'Klik tombol Google di bawah untuk membuat/menautkan 1 file Google Spreadsheet resmi.'}
                  </p>
                </div>
              </div>

              <button
                type="button"
                disabled={connectingGoogle}
                onClick={() => void handleConnectGoogleSheets()}
                className="inline-flex items-center gap-2.5 px-4 py-2 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-600 rounded-md shadow-xs text-xs font-semibold text-slate-800 dark:text-slate-100 cursor-pointer disabled:opacity-60"
              >
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 48 48" aria-hidden="true">
                  <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                  <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                  <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                  <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
                </svg>
                <span>
                  {connectingGoogle ? 'Menghubungkan Google...' : 'Sign in with Google · Izinkan Sheets'}
                </span>
              </button>
            </div>
          )}

          {/* Case A: Single Spreadsheet Link Already Configured (STRICTLY 1 LINK ONLY) */}
          {sheetConfig ? (
            <div className="space-y-3.5">
              {/* Locked Single Link Card */}
              <div className="p-3.5 rounded-md bg-emerald-50/70 dark:bg-emerald-950/35 border border-emerald-200 dark:border-emerald-800 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
                    <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Link Spreadsheet Tunggal Terkunci</span>
                  </span>
                  <a
                    href={sheetConfig.spreadsheetUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-700 rounded whitespace-nowrap"
                  >
                    <ExternalLink className="w-3 h-3" aria-hidden="true" />
                    <span>Buka Spreadsheet</span>
                  </a>
                </div>

                <div>
                  <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {sheetConfig.spreadsheetTitle}
                  </p>
                  <div className="mt-1.5 flex items-center gap-1.5">
                    <input
                      type="text"
                      readOnly
                      value={sheetConfig.spreadsheetUrl}
                      aria-label="Link satu-satunya Google Spreadsheet"
                      onClick={(e) => (e.target as HTMLInputElement).select()}
                      className="flex-1 min-w-0 px-2.5 py-1.5 text-[11px] font-mono bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-700 rounded text-slate-800 dark:text-slate-100"
                    />
                    <button
                      type="button"
                      onClick={() => void handleCopySingleLink()}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold bg-white dark:bg-slate-800 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700 rounded cursor-pointer whitespace-nowrap shrink-0"
                    >
                      {copiedLink ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedLink ? 'Tersalin' : 'Salin Link'}</span>
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-[11px] text-slate-600 dark:text-slate-400">
                  <div>
                    {sheetConfig.lastSyncedAt ? (
                      <span>
                        Sinkronisasi terakhir:{' '}
                        <strong className="text-slate-800 dark:text-slate-200">
                          {new Date(sheetConfig.lastSyncedAt).toLocaleString('id-ID')}
                        </strong>{' '}
                        oleh <strong className="text-slate-800 dark:text-slate-200">{sheetConfig.lastSyncedByName}</strong>
                      </span>
                    ) : (
                      <span>Belum ada riwayat sinkronisasi</span>
                    )}
                    {sheetConfig.lastRowSummary && (
                      <p className="font-mono text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                        {sheetConfig.lastRowSummary}
                      </p>
                    )}
                  </div>
                </div>
              </div>

              {/* Mode Tanpa Login (Google Apps Script Web App Bridge) Card */}
              <div
                className={`p-3.5 rounded-md border space-y-2.5 ${
                  hasAppsScriptBridge
                    ? 'bg-teal-50/70 dark:bg-teal-950/30 border-teal-200 dark:border-teal-800'
                    : 'bg-indigo-50/70 dark:bg-indigo-950/30 border-indigo-200 dark:border-indigo-800'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-start gap-2 min-w-0">
                    <Zap
                      className={`w-4 h-4 shrink-0 mt-0.5 ${
                        hasAppsScriptBridge
                          ? 'text-teal-700 dark:text-teal-400'
                          : 'text-indigo-700 dark:text-indigo-400'
                      }`}
                      aria-hidden="true"
                    />
                    <div className="min-w-0">
                      <p className="font-bold text-slate-900 dark:text-slate-100">
                        {hasAppsScriptBridge
                          ? 'Mode Tanpa Login Aktif (Apps Script Bridge)'
                          : 'Jalur 2: Auto-Sync Tanpa Login Berulang (Apps Script Bridge)'}
                      </p>
                      <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5 leading-relaxed">
                        {hasAppsScriptBridge
                          ? 'Sinkronisasi 2 arah berjalan otomatis setelah refresh maupun di HP/PC manapun tanpa perlu popup login Google Sheets lagi.'
                          : 'Pasang 1 kali di Google Spreadsheet agar semua operator dapat Auto-Sync otomatis meski halaman direfresh atau ganti perangkat.'}
                      </p>
                    </div>
                  </div>

                  {isOwnerOrAdmin && onSaveAppsScriptConfig && (
                    <button
                      type="button"
                      onClick={() => setBridgePanelOpen((v) => !v)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold rounded border cursor-pointer whitespace-nowrap shrink-0 ${
                        hasAppsScriptBridge
                          ? 'bg-white dark:bg-slate-800 hover:bg-teal-100 dark:hover:bg-teal-900/50 text-teal-800 dark:text-teal-300 border-teal-300 dark:border-teal-700'
                          : 'bg-indigo-700 hover:bg-indigo-800 dark:bg-indigo-600 dark:hover:bg-indigo-700 text-white border-indigo-700 dark:border-indigo-600'
                      }`}
                    >
                      <Code2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>
                        {bridgePanelOpen
                          ? 'Tutup Pengaturan Bridge'
                          : hasAppsScriptBridge
                          ? 'Atur / Ubah URL Bridge'
                          : 'Pasang Bridge Tanpa Login (1× Setup)'}
                      </span>
                    </button>
                  )}
                </div>

                {!isOwnerOrAdmin && !hasAppsScriptBridge && (
                  <p className="text-[11px] text-indigo-900/80 dark:text-indigo-200/80 pl-6">
                    Minta Admin tim untuk menempel script &amp; URL Web App sekali saja agar seluruh tim otomatis bebas popup login Google Sheet.
                  </p>
                )}

                {isOwnerOrAdmin && bridgePanelOpen && onSaveAppsScriptConfig && (
                  <div className="pt-2 border-t border-slate-200/80 dark:border-slate-700/80 space-y-3">
                    <div className="p-3 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 space-y-2">
                      <p className="font-semibold text-slate-900 dark:text-slate-100 text-[11px]">
                        Langkah 1× Setup di Google Spreadsheet (Estimasi 1 Menit):
                      </p>
                      <ol className="list-decimal pl-4 space-y-1.5 text-[11px] text-slate-700 dark:text-slate-300 leading-relaxed">
                        <li>
                          Buka Spreadsheet resmi di atas, lalu klik menu{' '}
                          <strong className="text-slate-900 dark:text-slate-100">Ekstensi → Apps Script</strong>.
                        </li>
                        <li>
                          Hapus isi default <span className="font-mono">Code.gs</span>, klik tombol salin di bawah lalu tempel (<span className="font-mono">Ctrl+V</span>) &amp; simpan (<span className="font-mono">Ctrl+S</span>).
                        </li>
                        <li>
                          Klik <strong className="text-slate-900 dark:text-slate-100">Deploy → Deployment Baru</strong> → pilih jenis{' '}
                          <strong className="text-slate-900 dark:text-slate-100">Aplikasi Web (Web app)</strong> → atur{' '}
                          <em>Eksekusi sebagai:</em> <strong className="text-slate-900 dark:text-slate-100">Saya (Me)</strong> dan{' '}
                          <em>Yang memiliki akses:</em> <strong className="text-slate-900 dark:text-slate-100">Siapa saja (Anyone)</strong> → klik{' '}
                          <strong className="text-slate-900 dark:text-slate-100">Deploy</strong>.
                        </li>
                        <li>
                          Izinkan akses Google Apps Script sekali saja, lalu salin{' '}
                          <strong className="text-slate-900 dark:text-slate-100">URL Aplikasi Web</strong> (akhiran <span className="font-mono">/exec</span>) dan tempel di kolom di bawah ini.
                        </li>
                      </ol>

                      <div className="pt-1 flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleCopyAppsScriptCode()}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold text-indigo-800 dark:text-indigo-200 bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 border border-indigo-300 dark:border-indigo-700 rounded cursor-pointer"
                        >
                          {copiedScript ? (
                            <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                          )}
                          <span>
                            {copiedScript
                              ? 'Script Code.gs Tersalin!'
                              : 'Salin Script Code.gs (Sudah Termasuk ID & Secret)'}
                          </span>
                        </button>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <div>
                        <label
                          htmlFor="apps-script-url-input"
                          className="block text-[11px] font-semibold text-slate-700 dark:text-slate-200 mb-1"
                        >
                          URL Web App Apps Script (akhiran <span className="font-mono">/exec</span>)
                        </label>
                        <input
                          id="apps-script-url-input"
                          type="url"
                          value={scriptUrlInput}
                          onChange={(e) => setScriptUrlInput(e.target.value)}
                          placeholder="https://script.google.com/macros/s/AKfycb.../exec"
                          className="w-full px-2.5 py-1.5 text-xs font-mono bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 border border-slate-300 dark:border-slate-700 rounded focus:outline-none focus:ring-2 focus:ring-indigo-600"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="apps-script-secret-input"
                          className="block text-[11px] font-semibold text-slate-700 dark:text-slate-200 mb-1"
                        >
                          Kode Rahasia Bridge (otomatis tertanam di Code.gs yang disalin)
                        </label>
                        <input
                          id="apps-script-secret-input"
                          type="text"
                          value={scriptSecretInput}
                          onChange={(e) => setScriptSecretInput(e.target.value)}
                          placeholder="kai_..."
                          className="w-full px-2.5 py-1.5 text-xs font-mono bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded focus:outline-none focus:ring-2 focus:ring-indigo-600"
                        />
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        {hasAppsScriptBridge ? (
                          <button
                            type="button"
                            disabled={savingBridge}
                            onClick={() => void handleDisableBridge()}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-red-700 dark:text-red-400 bg-white dark:bg-slate-900 hover:bg-red-50 dark:hover:bg-red-950/40 border border-red-200 dark:border-red-800 rounded cursor-pointer disabled:opacity-50"
                          >
                            <Unplug className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Putuskan Bridge</span>
                          </button>
                        ) : (
                          <span />
                        )}

                        <button
                          type="button"
                          disabled={savingBridge || !scriptUrlInput.trim()}
                          onClick={() => void handleSaveAndTestBridge()}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-indigo-700 hover:bg-indigo-800 dark:bg-indigo-600 dark:hover:bg-indigo-700 disabled:opacity-50 rounded cursor-pointer"
                        >
                          <RefreshCw
                            className={`w-3.5 h-3.5 ${savingBridge ? 'animate-spin' : ''}`}
                            aria-hidden="true"
                          />
                          <span>
                            {savingBridge
                              ? 'Menguji & Menyinkronkan...'
                              : 'Simpan, Tes Koneksi & Sinkronkan'}
                          </span>
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* 2-Way Sync Mode Switcher */}
              <div
                className="grid grid-cols-2 gap-1 p-1 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md"
                role="tablist"
                aria-label="Arah Sinkronisasi Spreadsheet"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeMode === 'PULL'}
                  onClick={() => {
                    setActiveMode('PULL');
                    setPendingAction(null);
                  }}
                  className={`flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded transition-colors cursor-pointer whitespace-nowrap ${
                    activeMode === 'PULL'
                      ? 'bg-white dark:bg-slate-900 text-blue-800 dark:text-blue-300 shadow-xs border border-slate-200/80 dark:border-slate-700'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  <ArrowDownToLine className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Tarik Spreadsheet → Web</span>
                  {pendingChangesCount > 0 && (
                    <span className="px-1.5 py-0.5 text-[10px] font-bold bg-amber-500 text-white rounded tabular-nums">
                      {pendingChangesCount}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeMode === 'PUSH'}
                  onClick={() => setActiveMode('PUSH')}
                  className={`flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded transition-colors cursor-pointer whitespace-nowrap ${
                    activeMode === 'PUSH'
                      ? 'bg-white dark:bg-slate-900 text-emerald-800 dark:text-emerald-300 shadow-xs border border-slate-200/80 dark:border-slate-700'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  <ArrowUpFromLine className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Kirim Web → Spreadsheet</span>
                </button>
              </div>

              {/* TAB 1: PULL (Spreadsheet -> Web with Diff Preview & Mandatory Confirmation) */}
              {activeMode === 'PULL' && (
                <div className="p-3.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/60 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-bold text-slate-900 dark:text-slate-100">
                        Periksa &amp; Tarik Editan dari Spreadsheet ke Aplikasi Web
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        Edit langsung di tab <span className="font-mono">Unit_BD_Aktif</span> (ubah kolom <span className="font-mono">Aksi</span> ke <span className="font-mono font-semibold">RFU</span> / <span className="font-mono font-semibold">BATAL</span> atau tambah baris unit baru), <span className="font-mono">Riwayat_RFU</span>, <span className="font-mono">Rekap_BD_RFU</span>, atau <span className="font-mono">PA_Per_Jam</span>.
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={!effectiveSyncReady || inspecting || applyingPull}
                      onClick={() => void runInspectChanges()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-800 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/60 hover:bg-blue-100 dark:hover:bg-blue-900/60 border border-blue-200 dark:border-blue-800 disabled:opacity-50 rounded cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${inspecting ? 'animate-spin' : ''}`} aria-hidden="true" />
                      <span>{inspecting ? 'Memeriksa...' : 'Cek Ulang Sekarang'}</span>
                    </button>
                  </div>

                  {/* Auto-check status bar */}
                  {externalPreview && (
                    <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded text-[11px]">
                      <span className="text-slate-600 dark:text-slate-400">
                        Dicek pada:{' '}
                        <strong className="text-slate-800 dark:text-slate-200">
                          {new Date(externalPreview.checkedAt).toLocaleTimeString('id-ID')}
                        </strong>
                      </span>
                      {externalPreview.totalChanges > 0 ? (
                        <span className="px-2 py-0.5 rounded font-semibold bg-amber-100 dark:bg-amber-950/60 text-amber-900 dark:text-amber-300 border border-amber-300 dark:border-amber-700">
                          Ada {externalPreview.totalChanges} Perubahan Siap Diterapkan
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded font-semibold bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                          Sudah Sinkron
                        </span>
                      )}
                    </div>
                  )}

                  {!externalPreview && effectiveSyncReady && !inspecting && (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 italic">
                      Klik &quot;Cek Ulang Sekarang&quot; untuk membandingkan isi Google Spreadsheet dengan aplikasi web saat ini.
                    </p>
                  )}

                  {/* Warnings from sheet inspection */}
                  {externalPreview && externalPreview.warnings.length > 0 && (
                    <div className="p-2.5 rounded bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-[11px] text-amber-900 dark:text-amber-200 space-y-1">
                      <p className="font-semibold">Catatan Pemeriksaan:</p>
                      <ul className="list-disc pl-4 space-y-0.5">
                        {externalPreview.warnings.map((w, idx) => (
                          <li key={idx}>{w}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {/* Detailed Categorized Diff Preview & Confirmation */}
                  {externalPreview && externalPreview.totalChanges > 0 && (
                    <div className="p-3.5 rounded-md bg-blue-50/60 dark:bg-blue-950/30 border-2 border-blue-200 dark:border-blue-800 space-y-3">
                      <div>
                        <p className="font-bold text-slate-900 dark:text-slate-100">
                          Preview Perubahan dari Spreadsheet ({externalPreview.summaryText})
                        </p>
                        <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                          Periksa daftar berikut sebelum diterapkan ke database tim (Web):
                        </p>
                      </div>

                      <div className="max-h-56 overflow-y-auto ops-scroll space-y-2 pr-1">
                        {externalPreview.newUnits.length > 0 && (
                          <div className="p-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded space-y-1">
                            <p className="text-[11px] font-bold text-emerald-800 dark:text-emerald-400">
                              + Populasi Unit Baru ({externalPreview.newUnits.length})
                            </p>
                            <div className="flex flex-wrap gap-1">
                              {externalPreview.newUnits.map((u) => (
                                <span
                                  key={u.id}
                                  className="px-1.5 py-0.5 text-[10px] font-mono bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200 rounded"
                                >
                                  {u.code} ({u.fleetGroup})
                                </span>
                              ))}
                            </div>
                          </div>
                        )}

                        {externalPreview.newBdRecords.length > 0 && (
                          <div className="p-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded space-y-1">
                            <p className="text-[11px] font-bold text-red-800 dark:text-red-400">
                              + Unit BD Baru ({externalPreview.newBdRecords.length})
                            </p>
                            <ul className="space-y-0.5 text-[11px] font-mono text-slate-700 dark:text-slate-300">
                              {externalPreview.newBdRecords.map((rec) => (
                                <li key={rec.id}>
                                  {rec.unitCode} · {rec.status} · {rec.tanggalBd} {rec.jamBd}
                                  {rec.keterangan ? ` — ${rec.keterangan}` : ''}
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}

                        {externalPreview.updatedBdRecords.length > 0 && (
                          <div className="p-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded space-y-1.5">
                            <p className="text-[11px] font-bold text-blue-800 dark:text-blue-400">
                              Update Unit BD Aktif ({externalPreview.updatedBdRecords.length})
                            </p>
                            <ul className="space-y-1 text-[11px]">
                              {externalPreview.updatedBdRecords.map((item) => (
                                <li
                                  key={item.record.id}
                                  className="flex flex-wrap items-center gap-1.5 text-slate-800 dark:text-slate-200"
                                >
                                  <span className="font-mono font-bold">{item.record.unitCode}</span>
                                  {item.changedFields.map((field) => (
                                    <span
                                      key={field}
                                      className="px-1.5 py-0.5 text-[10px] bg-blue-50 dark:bg-blue-950/60 text-blue-800 dark:text-blue-300 border border-blue-200 dark:border-blue-800 rounded"
                                    >
                                      {field}
                                    </span>
                                  ))}
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}

                        {externalPreview.rfuFromActiveBd.length > 0 && (
                          <div className="p-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded space-y-1">
                            <p className="text-[11px] font-bold text-emerald-800 dark:text-emerald-400">
                              Unit Selesai / RFU dari Kolom Aksi ({externalPreview.rfuFromActiveBd.length})
                            </p>
                            <div className="flex flex-wrap gap-1">
                              {externalPreview.rfuFromActiveBd.map((item) => (
                                <span
                                  key={item.bdId}
                                  className="px-1.5 py-0.5 text-[10px] font-mono bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200 rounded"
                                >
                                  {item.unitCode} → RFU
                                </span>
                              ))}
                            </div>
                          </div>
                        )}

                        {externalPreview.cancelFromActiveBd.length > 0 && (
                          <div className="p-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded space-y-1">
                            <p className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                              Batal BD dari Kolom Aksi ({externalPreview.cancelFromActiveBd.length})
                            </p>
                            <div className="flex flex-wrap gap-1">
                              {externalPreview.cancelFromActiveBd.map((item) => (
                                <span
                                  key={item.bdId}
                                  className="px-1.5 py-0.5 text-[10px] font-mono bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-600 text-slate-800 dark:text-slate-200 rounded"
                                >
                                  {item.unitCode} → Batal BD
                                </span>
                              ))}
                            </div>
                          </div>
                        )}

                        {(externalPreview.newRfuRecords.length > 0 ||
                          externalPreview.updatedRfuRecords.length > 0) && (
                          <div className="p-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded space-y-1">
                            <p className="text-[11px] font-bold text-indigo-800 dark:text-indigo-400">
                              Riwayat RFU ({externalPreview.newRfuRecords.length} baru,{' '}
                              {externalPreview.updatedRfuRecords.length} diupdate)
                            </p>
                            <ul className="space-y-0.5 text-[11px] text-slate-700 dark:text-slate-300">
                              {externalPreview.newRfuRecords.slice(0, 6).map((r) => (
                                <li key={r.id} className="font-mono">
                                  + {r.unitCode} ({r.tanggalRfu} {r.jamRfu})
                                </li>
                              ))}
                              {externalPreview.updatedRfuRecords.slice(0, 6).map((u) => (
                                <li key={u.record.id}>
                                  <span className="font-mono font-semibold">{u.record.unitCode}</span>:{' '}
                                  {u.changedFields.join(', ')}
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}

                        {externalPreview.updatedScmRecords &&
                          externalPreview.updatedScmRecords.length > 0 && (
                            <div className="p-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded space-y-1">
                              <p className="text-[11px] font-bold text-teal-800 dark:text-teal-400">
                                Update Tracking SCM B1 ({externalPreview.updatedScmRecords.length} unit)
                              </p>
                              <ul className="space-y-0.5 text-[11px] text-slate-700 dark:text-slate-300">
                                {externalPreview.updatedScmRecords.slice(0, 6).map((item) => (
                                  <li key={item.record.bdId}>
                                    <span className="font-mono font-semibold">{item.record.unitCode}</span>:{' '}
                                    {item.changedFields.join(', ')}
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}

                        {externalPreview.hourlyOverridesToSave.length > 0 && (
                          <div className="p-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded space-y-1">
                            <p className="text-[11px] font-bold text-amber-800 dark:text-amber-400">
                              Koreksi PA Per Jam ({externalPreview.hourlyOverridesToSave.length} slot)
                            </p>
                            <ul className="space-y-0.5 text-[11px] font-mono text-slate-700 dark:text-slate-300">
                              {externalPreview.hourlyOverridesToSave.slice(0, 6).map((ov) => (
                                <li key={ov.key}>
                                  {ov.shiftDate} slot #{ov.slotIndex + 1}: Pop {ov.totalPopulasi}, BD{' '}
                                  {ov.bdCount}
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center justify-end gap-2 pt-1 border-t border-blue-200 dark:border-blue-800">
                        <button
                          type="button"
                          disabled={applyingPull}
                          onClick={() => onUpdateExternalPreview(null)}
                          className="px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 rounded cursor-pointer"
                        >
                          Batal / Abaikan
                        </button>
                        <button
                          type="button"
                          disabled={applyingPull}
                          onClick={() => void handleConfirmApplyPull()}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-700 disabled:opacity-60 rounded cursor-pointer"
                        >
                          <ArrowDownToLine className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>
                            {applyingPull
                              ? 'Menerapkan ke Web...'
                              : `Konfirmasi & Terapkan ke Web (${externalPreview.totalChanges} Perubahan)`}
                          </span>
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Periodic auto-check toggle */}
                  <label className="flex items-center gap-2 pt-1 text-[11px] text-slate-700 dark:text-slate-300 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={autoCheckEnabled}
                      onChange={(e) => onToggleAutoCheck(e.target.checked)}
                      className="rounded border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-blue-700 focus:ring-blue-600 cursor-pointer"
                    />
                    <span>
                      Cek pembaruan Spreadsheet otomatis saat web/modal dibuka (tiap 3 menit)
                    </span>
                  </label>
                </div>
              )}

              {/* TAB 2: PUSH (Web -> Spreadsheet) */}
              {activeMode === 'PUSH' && (
                <div className="p-3.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/60 space-y-3">
                  <div>
                    <p className="font-bold text-slate-900 dark:text-slate-100">
                      Kirim Data Terbaru dari Aplikasi Web ke Google Spreadsheet
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      Memperbarui seluruh 10 sheet (<span className="font-mono">Ringkasan</span>,{' '}
                      <span className="font-mono">Unit_BD_Aktif</span>,{' '}
                      <span className="font-mono">Riwayat_RFU</span>,{' '}
                      <span className="font-mono">Rekap_BD_RFU</span>,{' '}
                      <span className="font-mono">DMCR</span>,{' '}
                      <span className="font-mono">ROLE_SCM</span>,{' '}
                      <span className="font-mono">Detail_Part</span>,{' '}
                      <span className="font-mono">PA_Per_Jam</span>,{' '}
                      <span className="font-mono">Populasi_Unit</span>,{' '}
                      <span className="font-mono">Log_Aktivitas</span>) pada 1 link resmi sesuai data web saat ini.
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={!effectiveSyncReady || syncing}
                    onClick={handleRequestSyncExisting}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-700 disabled:opacity-50 rounded-md cursor-pointer whitespace-nowrap"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} aria-hidden="true" />
                    <span>Kirim &amp; Sinkronkan Web → Spreadsheet</span>
                  </button>

                  {onToggleAutoPush && (
                    <label className="flex items-center gap-2 pt-1 text-[11px] text-slate-700 dark:text-slate-300 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={autoPushEnabled}
                        onChange={(e) => onToggleAutoPush(e.target.checked)}
                        className="rounded border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-emerald-700 focus:ring-emerald-600 cursor-pointer"
                      />
                      <span>
                        {hasAppsScriptBridge
                          ? 'Auto-sync otomatis ke Spreadsheet setiap ada input atau perubahan data di web (Aktif tanpa login ulang)'
                          : 'Auto-sync otomatis ke Spreadsheet setiap ada input atau perubahan data di web (saat izin Google Sheets aktif)'}
                      </span>
                    </label>
                  )}
                </div>
              )}

              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                Sesuai kebijakan tim, hanya tersedia <strong className="text-slate-700 dark:text-slate-200">1 Link Spreadsheet</strong> ini untuk seluruh inputan. Tidak ada link tambahan lain agar semua laporan mengacu ke satu dokumen yang sama.
              </p>
            </div>
          ) : (
            /* Case B: Initial Setup — Create OR Link THAT ONE Spreadsheet (Admin only) */
            <div className="space-y-3">
              {isOwnerOrAdmin ? (
                <>
                  <div className="p-3.5 rounded-md bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 space-y-2.5">
                    <p className="font-semibold text-slate-900 dark:text-slate-100">
                      Siapkan 1 Link Spreadsheet Resmi untuk Workspace Ini
                    </p>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                      Setelah dibuat, link ini dikunci menjadi satu-satunya spreadsheet resmi untuk seluruh anggota tim (berisi 10 tab: <span className="font-mono">Ringkasan</span>, <span className="font-mono">Unit_BD_Aktif</span>, <span className="font-mono">Riwayat_RFU</span>, <span className="font-mono">Rekap_BD_RFU</span>, <span className="font-mono">DMCR</span>, <span className="font-mono">ROLE_SCM</span>, <span className="font-mono">Detail_Part</span>, <span className="font-mono">PA_Per_Jam</span>, <span className="font-mono">Populasi_Unit</span>, dan <span className="font-mono">Log_Aktivitas</span>).
                    </p>
                    <button
                      type="button"
                      disabled={!currentTokenAvailable || syncing}
                      onClick={handleRequestCreateNew}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-700 disabled:opacity-50 rounded-md cursor-pointer whitespace-nowrap"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Buat 1 Link Spreadsheet &amp; Isi Semua Data</span>
                    </button>
                  </div>

                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={() => setShowAttachExisting((v) => !v)}
                      className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 underline cursor-pointer"
                    >
                      {showAttachExisting
                        ? 'Tutup opsi tautkan spreadsheet yang sudah ada'
                        : 'Sudah punya 1 link Google Spreadsheet? Tautkan sebagai link resmi'}
                    </button>

                    {showAttachExisting && (
                      <div className="mt-2 p-3 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-md space-y-2">
                        <label
                          htmlFor="existing-sheet-url"
                          className="block text-[11px] font-semibold text-slate-700 dark:text-slate-200"
                        >
                          Tempel URL Google Spreadsheet (hanya 1 link ini yang akan dipakai)
                        </label>
                        <div className="flex flex-col sm:flex-row gap-2">
                          <input
                            id="existing-sheet-url"
                            type="url"
                            value={existingUrlInput}
                            onChange={(e) => setExistingUrlInput(e.target.value)}
                            placeholder="https://docs.google.com/spreadsheets/d/..."
                            className="flex-1 min-w-0 px-2.5 py-1.5 text-xs font-mono bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 border border-slate-300 dark:border-slate-700 rounded focus:outline-none focus:ring-2 focus:ring-blue-600"
                          />
                          <button
                            type="button"
                            disabled={!currentTokenAvailable || syncing || !existingUrlInput.trim()}
                            onClick={handleRequestAttachExisting}
                            className="px-3 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-700 disabled:opacity-50 rounded cursor-pointer whitespace-nowrap shrink-0"
                          >
                            Kunci &amp; Sinkronkan
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </>
              ) : (
                <div className="p-4 rounded-md bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 leading-relaxed">
                  Admin tim belum menyiapkan <strong className="text-slate-800 dark:text-slate-100">1 Link Spreadsheet resmi</strong> untuk workspace ini. Hubungi Admin agar menyiapkan link tersebut terlebih dahulu.
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-5 py-3 bg-slate-50 dark:bg-slate-800/60 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 rounded-md cursor-pointer"
          >
            Tutup
          </button>
        </div>
      </div>
    </div>
  );
}
