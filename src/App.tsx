import { onAuthStateChanged, signInWithPopup, signOut, User } from 'firebase/auth';
import { doc, serverTimestamp, setDoc, Unsubscribe } from 'firebase/firestore';
import {
  ArrowDownToLine,
  Cloud,
  CloudUpload,
  FileSpreadsheet,
  History,
  LogOut,
  RefreshCw,
  Users,
  WifiOff,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AreaDashboardBdView } from './components/AreaDashboardBdView';
import { AuditLogModal } from './components/AuditLogModal';
import { DashboardSummaryStrip } from './components/DashboardSummaryStrip';
import { ForecastPaView } from './components/ForecastPaView';
import { HistoricalBdView } from './components/HistoricalBdView';
import { InputBdModal } from './components/InputBdModal';
import { InputBdPanel } from './components/InputBdPanel';
import { MarkRfuConfirmPayload, MarkRfuModal } from './components/MarkRfuModal';
import { MobileBottomNav } from './components/MobileBottomNav';
import { OnlineAuthGate } from './components/OnlineAuthGate';
import {
  FilteredRfuReportScope,
  PdfReportModal,
  PdfReportMode,
} from './components/PdfReportModal';
import { PopulationManagerModal } from './components/PopulationManagerModal';
import { RfuHistoryView } from './components/RfuHistoryView';
import { ScmTrackingView } from './components/ScmTrackingView';
import { SparepartMrTrackingSection } from './components/SparepartMrTrackingSection';
import { SpreadsheetLinkModal } from './components/SpreadsheetLinkModal';
import { TeamManagementModal } from './components/TeamManagementModal';
import { TopBar } from './components/TopBar';
import { UnitPaDashboardView } from './components/UnitPaDashboardView';
import { UnitRunningPanel } from './components/UnitRunningPanel';
import { BdBulkImportPayload, UploadBdModal } from './components/UploadBdModal';
import {
  HistoricalBulkImportPayload,
  UploadHistoricalBdModal,
} from './components/UploadHistoricalBdModal';
import {
  INITIAL_FLEET_UNITS,
  PART_STATUS_LABELS,
  detectFleetGroup,
  normalizeBdStatus,
  normalizePartStatus,
} from './data/initialUnits';
import {
  auth,
  db,
  DEFAULT_WORKSPACE_ID,
  getCachedWorkspaceAccessToken,
  googleProvider,
  isRecoverableWatchStreamError,
  isTransientNetworkError,
  parseFirestoreOrAuthError,
  probeFirestoreConnection,
  reconnectFirestoreNetwork,
  requestGoogleSheetsAccessToken,
  sanitizeDisplayName,
  setCachedWorkspaceAccessToken,
} from './firebase';
import {
  inspectSpreadsheetChanges,
  SheetPullDiffPreview,
  SheetsApiError,
  syncAllDataToSingleSpreadsheet,
} from './services/googleSheetsService';
import {
  ackOutboxClearHourly,
  ackOutboxDeleteBd,
  ackOutboxDeleteRfu,
  ackOutboxSetHourly,
  ackOutboxUpsertBd,
  ackOutboxUpsertRfu,
  ackOutboxUpsertScm,
  applyOutboxToBdRecords,
  applyOutboxToHourlyMonthMap,
  applyOutboxToRfuMonthMap,
  applyOutboxToScmMap,
  clearOfflineOutbox,
  countOfflineOutboxItems,
  readOfflineOutbox,
  recordOutboxClearHourly,
  recordOutboxDeleteBd,
  recordOutboxDeleteRfu,
  recordOutboxSetHourly,
  recordOutboxUpsertBd,
  recordOutboxUpsertRfu,
  recordOutboxUpsertScm,
} from './services/offlineOutbox';
import {
  allowEmailInWorkspace,
  appendAuditLogCloud,
  autoJoinIfEmailAllowed,
  BoardMetaState,
  clearHourlyOverrideCloud,
  createNewInviteCode,
  deleteBdRecordCloud,
  deleteBdRecordsCloud,
  deleteFleetUnitCloud,
  deleteRfuRecordCloud,
  deleteScmTrackingRecordCloud,
  ensureWorkspaceForBootstrappedAdmin,
  fetchActiveBoardSnapshotFromServer,
  fetchMembership,
  fetchWorkspaceInfo,
  forceRefreshWorkspaceFromServer,
  getMonthKeyFromDate,
  isBootstrappedAdminUser,
  joinWorkspaceWithInvite,
  listAllowedEmails,
  listWorkspaceInvites,
  listWorkspaceMembers,
  migrateLocalSnapshotToCloud,
  planRfuShardAssignments,
  removeAllowedEmail,
  removeWorkspaceMember,
  replaceActiveBdCloud,
  saveFleetUnitsReplace,
  saveInitialSheetConfigCloud,
  setHourlyOverrideCloud,
  setInviteActiveState,
  subscribeBoardActiveBd,
  subscribeBoardAuditLog,
  subscribeBoardFleet,
  subscribeBoardMeta,
  subscribeBoardScmTracking,
  subscribeBoardSheetConfig,
  subscribeCurrentMembership,
  subscribeHourlyMonth,
  subscribeRfuMonth,
  syncUserProfile,
  updateSheetAppsScriptConfigCloud,
  updateSheetSyncStatusCloud,
  updateTargetPaCloud,
  updateWorkspaceMemberRole,
  upsertBdRecordCloud,
  upsertFleetUnitsCloud,
  upsertManyBdRecordsCloud,
  upsertRfuRecordsCloud,
  upsertScmTrackingRecordCloud,
  WorkspaceInfo,
  WorkspaceMemberInfo,
} from './services/workspaceService';
import {
  ActiveTab,
  AuditActionType,
  AuditLogEntry,
  BdStatus,
  BreakdownRecord,
  FleetUnit,
  HourlySlotOverride,
  PartProcurementLine,
  PartStatus,
  RfuHistoryRecord,
  ScmPartTrackingRecord,
  WorkspaceSheetConfig,
} from './types/fleet';
import {
  buildWhatsappReport,
  cleanPartLineItem,
  computeBdTimeSplit,
  deriveLegacyFieldsFromPartLines,
  exportBoardCsv,
  exportRfuHistoryCsv,
  formatMrNumbers,
  formatPrPoDisplay,
  getCurrentDateYYYYMMDD,
  getCurrentTimeHHMM,
  getEffectivePartLines,
  getNonEmptyPartLines,
  isActivelyWaitingPart,
  normalizeMrList,
} from './utils/fleetUtils';
import {
  buildRfuDedupKey,
  convertHistoricalImportRowToRfu,
} from './utils/historicalImportUtils';
import { useTheme } from './hooks/useTheme';
import { getCurrentOperationalShiftDate } from './utils/hourlyShiftUtils';

const STORAGE_KEYS = {
  masterFleet: 'fleetbd_master_units_v1',
  bdRecords: 'fleetbd_active_bd_v1',
  rfuHistory: 'fleetbd_rfu_history_v1',
  hourlyOverrides: 'fleetbd_hourly_overrides_v1',
  migratedFlag: 'fleetbd_cloud_migrated_v1',
  autoCheckSheets: 'fleetbd_auto_check_sheets_v1',
  autoPushSheets: 'fleetbd_auto_push_sheets_v1',
  lastSession: 'fleetbd_last_session_v1',
};

interface CachedSessionSnapshot {
  uid: string;
  workspaceId: string;
  workspaceInfo: WorkspaceInfo | null;
  membership: WorkspaceMemberInfo;
}

function loadFromStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

const PENDING_INVITE_STORAGE_KEY = 'fleetbd_pending_invite_v1';

function readPersistedPendingInvite(): { workspaceId: string; inviteCode: string } | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(PENDING_INVITE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { workspaceId?: unknown; inviteCode?: unknown };
    const ws = typeof parsed.workspaceId === 'string' ? parsed.workspaceId.trim() : '';
    const invite = typeof parsed.inviteCode === 'string' ? parsed.inviteCode.trim().toUpperCase() : '';
    if (!invite) return null;
    return {
      workspaceId: ws || DEFAULT_WORKSPACE_ID,
      inviteCode: invite,
    };
  } catch {
    return null;
  }
}

function writePersistedPendingInvite(workspaceId: string, inviteCode: string): void {
  if (typeof window === 'undefined') return;
  try {
    if (!inviteCode) {
      sessionStorage.removeItem(PENDING_INVITE_STORAGE_KEY);
    } else {
      sessionStorage.setItem(
        PENDING_INVITE_STORAGE_KEY,
        JSON.stringify({ workspaceId, inviteCode })
      );
    }
  } catch {
    // Ignore storage restriction
  }
}

function getInviteParamsFromUrl(): { workspaceId: string; inviteCode: string } {
  if (typeof window === 'undefined') {
    return { workspaceId: DEFAULT_WORKSPACE_ID, inviteCode: '' };
  }
  const params = new URLSearchParams(window.location.search);
  const urlWs = (params.get('ws') || '').trim();
  const urlInvite = (params.get('invite') || '').trim().toUpperCase();

  if (urlInvite) {
    const resolvedWs = urlWs || DEFAULT_WORKSPACE_ID;
    writePersistedPendingInvite(resolvedWs, urlInvite);
    return { workspaceId: resolvedWs, inviteCode: urlInvite };
  }

  const persisted = readPersistedPendingInvite();
  if (persisted) {
    return {
      workspaceId: urlWs || persisted.workspaceId || DEFAULT_WORKSPACE_ID,
      inviteCode: persisted.inviteCode,
    };
  }

  return { workspaceId: urlWs || DEFAULT_WORKSPACE_ID, inviteCode: '' };
}

export default function App() {
  const { theme, toggleTheme } = useTheme();
  const initialUrlParams = useMemo(() => getInviteParamsFromUrl(), []);
  const [workspaceId] = useState<string>(initialUrlParams.workspaceId);
  const [pendingInviteCode, setPendingInviteCode] = useState<string>(
    initialUrlParams.inviteCode
  );

  // Auth & Workspace Collaboration State
  const [authReady, setAuthReady] = useState(false);
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [workspaceLoading, setWorkspaceLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authErrorCode, setAuthErrorCode] = useState<string | null>(null);
  const [workspaceInfo, setWorkspaceInfo] = useState<WorkspaceInfo | null>(null);
  const [membership, setMembership] = useState<WorkspaceMemberInfo | null>(null);
  const [lastEditorName, setLastEditorName] = useState<string | null>(null);
  const [teamModalOpen, setTeamModalOpen] = useState(false);
  const [auditModalOpen, setAuditModalOpen] = useState(false);
  const [syncError, setSyncError] = useState<Error | null>(null);
  const pendingInviteRef = useRef<string>(initialUrlParams.inviteCode);
  const auditDebounceRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const scmSaveDebounceRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  // Operational Board State (real-time synced from Firestore once member)
  const [masterUnits, setMasterUnits] = useState<FleetUnit[]>(INITIAL_FLEET_UNITS);
  const [bdRecords, setBdRecords] = useState<BreakdownRecord[]>([]);
  const [scmTrackingMap, setScmTrackingMap] = useState<Record<string, ScmPartTrackingRecord>>({});
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [rfuByMonth, setRfuByMonth] = useState<Record<string, Record<string, RfuHistoryRecord>>>(
    {}
  );
  const [hourlyByMonth, setHourlyByMonth] = useState<
    Record<string, Record<string, HourlySlotOverride>>
  >({});
  const [boardMeta, setBoardMeta] = useState<BoardMetaState>({
    rfuMonths: [],
    hourlyMonths: [],
    targetPaPct: 90,
  });

  const [shiftDate, setShiftDate] = useState<string>(() => getCurrentOperationalShiftDate());
  const [activeTab, setActiveTab] = useState<ActiveTab>('board');
  const [mobileBoardPanel, setMobileBoardPanel] = useState<'bd' | 'running'>('bd');
  const [modalOpen, setModalOpen] = useState(false);
  const [modalUnitCode, setModalUnitCode] = useState<string | null>(null);
  const [markRfuRecordId, setMarkRfuRecordId] = useState<string | null>(null);
  const [populationModalOpen, setPopulationModalOpen] = useState(false);
  const [uploadBdModalOpen, setUploadBdModalOpen] = useState(false);
  const [uploadHistModalOpen, setUploadHistModalOpen] = useState(false);
  const [uploadHistContext, setUploadHistContext] = useState<'historical' | 'rfu'>('historical');
  const [pdfModalOpen, setPdfModalOpen] = useState(false);
  const [pdfModalMode, setPdfModalMode] = useState<PdfReportMode>('DAILY');
  const [pdfRfuScope, setPdfRfuScope] = useState<FilteredRfuReportScope | null>(null);
  const [sheetModalOpen, setSheetModalOpen] = useState(false);
  const [sheetModalInitialTab, setSheetModalInitialTab] = useState<'PULL' | 'PUSH'>('PULL');
  const [sheetConfig, setSheetConfig] = useState<WorkspaceSheetConfig | null>(null);
  const [autoCheckSheets, setAutoCheckSheets] = useState<boolean>(() =>
    loadFromStorage<boolean>(STORAGE_KEYS.autoCheckSheets, true)
  );
  const [autoPushSheets, setAutoPushSheets] = useState<boolean>(() =>
    loadFromStorage<boolean>(STORAGE_KEYS.autoPushSheets, true)
  );
  const [sheetPushMutationSeq, setSheetPushMutationSeq] = useState(0);
  const [hasSheetToken, setHasSheetToken] = useState<boolean>(() =>
    Boolean(getCachedWorkspaceAccessToken())
  );
  const [sheetAutoSyncState, setSheetAutoSyncState] = useState<
    'IDLE' | 'SYNCING' | 'SYNCED' | 'NEEDS_AUTH' | 'ERROR'
  >('IDLE');
  const [sheetSyncErrorMsg, setSheetSyncErrorMsg] = useState<string | null>(null);
  const [sheetPullPreview, setSheetPullPreview] = useState<SheetPullDiffPreview | null>(null);
  const lastAutoPushedMutationMsRef = useRef<number>(0);
  const sheetPushInFlightRef = useRef<boolean>(false);
  const sheetPushQueuedRef = useRef<boolean>(false);
  const isUnmountedRef = useRef<boolean>(false);
  const [isBrowserOnline, setIsBrowserOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [activeWriteCount, setActiveWriteCount] = useState<number>(0);
  const [cloudErrorMsg, setCloudErrorMsg] = useState<string | null>(null);
  const [checkingCloudSync, setCheckingCloudSync] = useState<boolean>(false);
  const [offlineBannerDismissed, setOfflineBannerDismissed] = useState<boolean>(false);
  const inFlightWritesRef = useRef<number>(0);
  const rawBdIdsByUnitRef = useRef<Record<string, string[]>>({});
  const bdSaveTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const pendingBdRecordsRef = useRef<Map<string, BreakdownRecord>>(new Map());
  const activeSessionReadyRef = useRef<boolean>(false);
  const failedCloudWritesRef = useRef<
    Array<{ id: string; label: string; run: () => Promise<unknown> }>
  >([]);
  const [failedCloudWriteLabels, setFailedCloudWriteLabels] = useState<string[]>([]);
  const [outboxPendingCount, setOutboxPendingCount] = useState<number>(() =>
    countOfflineOutboxItems(readOfflineOutbox(initialUrlParams.workspaceId))
  );
  const outboxFlushInFlightRef = useRef<boolean>(false);
  const [listenerEpoch, setListenerEpoch] = useState(0);
  const snapshotRecoverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const snapshotRecoverAttemptsRef = useRef<number>(0);
  const currentUserRef = useRef<User | null>(currentUser);
  currentUserRef.current = currentUser;
  const activeUserUid = currentUser?.uid ?? null;
  const [copiedWa, setCopiedWa] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [localMigrationDismissed, setLocalMigrationDismissed] = useState<boolean>(() =>
    loadFromStorage<boolean>(STORAGE_KEYS.migratedFlag, false)
  );

  if (syncError) {
    throw syncError;
  }

  const rfuShardById = useMemo<Record<string, string>>(() => {
    const map: Record<string, string> = {};
    for (const [shardKey, monthRecords] of Object.entries(rfuByMonth)) {
      for (const id of Object.keys(monthRecords)) {
        map[id] = shardKey;
      }
    }
    return map;
  }, [rfuByMonth]);

  const rfuHistory = useMemo<RfuHistoryRecord[]>(() => {
    const deduped = new Map<string, RfuHistoryRecord>();
    for (const monthRecords of Object.values(rfuByMonth)) {
      for (const item of Object.values(monthRecords)) {
        deduped.set(item.id, item);
      }
    }
    return Array.from(deduped.values()).sort((a, b) => {
      const aStamp = `${a.tanggalRfu} ${a.jamRfu}`;
      const bStamp = `${b.tanggalRfu} ${b.jamRfu}`;
      if (aStamp !== bStamp) return aStamp < bStamp ? 1 : -1;
      return a.id < b.id ? 1 : -1;
    });
  }, [rfuByMonth]);

  const hourlyOverrides = useMemo<Record<string, HourlySlotOverride>>(() => {
    const merged: Record<string, HourlySlotOverride> = {};
    for (const monthOverrides of Object.values(hourlyByMonth)) {
      Object.assign(merged, monthOverrides);
    }
    return merged;
  }, [hourlyByMonth]);

  // Detect pre-existing local browser data that can be uploaded to cloud
  const localSnapshot = useMemo(() => {
    const localFleet = loadFromStorage<FleetUnit[]>(STORAGE_KEYS.masterFleet, []);
    const localBd = loadFromStorage<BreakdownRecord[]>(STORAGE_KEYS.bdRecords, []).map((rec) => ({
      ...rec,
      lokasi: rec.lokasi ?? '',
      mrNumbers: normalizeMrList(rec.mrNumbers),
      status: normalizeBdStatus(rec.status),
    }));
    const localRfu = loadFromStorage<RfuHistoryRecord[]>(STORAGE_KEYS.rfuHistory, []).map(
      (item) => ({
        ...item,
        lokasi: item.lokasi ?? '',
        mrNumbers: normalizeMrList(item.mrNumbers),
        komponen: item.komponen ?? '',
        subKomponen: item.subKomponen ?? '',
        detailSubKomponen: item.detailSubKomponen ?? '',
        activityPerbaikan: item.activityPerbaikan ?? '',
        lastStatus: normalizeBdStatus(item.lastStatus),
      })
    );
    const localHourly = loadFromStorage<Record<string, HourlySlotOverride>>(
      STORAGE_KEYS.hourlyOverrides,
      {}
    );
    const hasCustomFleet =
      localFleet.length > 0 &&
      (localFleet.length !== INITIAL_FLEET_UNITS.length ||
        localFleet.some((u, i) => u.code !== INITIAL_FLEET_UNITS[i]?.code));
    const hasData =
      !localMigrationDismissed &&
      (localBd.length > 0 ||
        localRfu.length > 0 ||
        Object.keys(localHourly).length > 0 ||
        hasCustomFleet);
    return {
      hasData,
      masterUnits: localFleet.length > 0 ? localFleet : INITIAL_FLEET_UNITS,
      bdRecords: localBd,
      rfuHistory: localRfu,
      hourlyOverrides: localHourly,
      summaryText: `${localBd.length} Unit BD aktif · ${localRfu.length} Riwayat RFU · ${Object.keys(localHourly).length} slot PA manual`,
    };
  }, [localMigrationDismissed]);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
  }, []);

  useEffect(() => {
    if (!toastMsg) return;
    const timer = setTimeout(() => setToastMsg(null), 3400);
    return () => clearTimeout(timer);
  }, [toastMsg]);

  const isOwnerOrAdmin = Boolean(
    currentUser &&
      (isBootstrappedAdminUser(currentUser) ||
        workspaceInfo?.ownerUid === currentUser.uid ||
        membership?.role === 'admin')
  );

  const isScmOnly = Boolean(membership?.role === 'scm' && !isOwnerOrAdmin);
  const isReadOnlyViewer = Boolean(membership?.role === 'viewer' && !isOwnerOrAdmin);

  const mergePendingBdRecords = useCallback(
    (serverRecords: BreakdownRecord[]): BreakdownRecord[] => {
      const outboxMerged = applyOutboxToBdRecords(serverRecords, readOfflineOutbox(workspaceId));
      if (pendingBdRecordsRef.current.size === 0) return outboxMerged;
      const merged = outboxMerged.map(
        (rec) => pendingBdRecordsRef.current.get(rec.id) ?? rec
      );
      const existingIds = new Set(outboxMerged.map((r) => r.id));
      const extraPending: BreakdownRecord[] = [];
      for (const [id, pendingRec] of pendingBdRecordsRef.current.entries()) {
        if (!existingIds.has(id)) {
          extraPending.push(pendingRec);
        }
      }
      return extraPending.length > 0 ? [...extraPending, ...merged] : merged;
    },
    [workspaceId]
  );

  useEffect(() => {
    activeSessionReadyRef.current = Boolean(authReady && currentUser && membership);
  }, [authReady, currentUser, membership]);

  const runCloudTask = useCallback(
    async (
      taskOrFactory: Promise<unknown> | (() => Promise<unknown>),
      label = 'Perubahan data'
    ): Promise<boolean> => {
      const factory =
        typeof taskOrFactory === 'function' ? taskOrFactory : () => taskOrFactory;
      const isRetryable = typeof taskOrFactory === 'function';
      const opId = `op-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

      inFlightWritesRef.current += 1;
      setActiveWriteCount(inFlightWritesRef.current);

      try {
        await factory();
        if (failedCloudWritesRef.current.length === 0) {
          setCloudErrorMsg(null);
        }
        return true;
      } catch (err) {
        if (isRetryable) {
          failedCloudWritesRef.current = [
            ...failedCloudWritesRef.current.filter((item) => item.id !== opId),
            { id: opId, label, run: factory },
          ];
          setFailedCloudWriteLabels(failedCloudWritesRef.current.map((item) => item.label));
        }
        if (isTransientNetworkError(err)) {
          setCloudErrorMsg(
            `Koneksi ke Cloud terganggu saat mengirim "${label}". Klik Kirim Ulang saat online.`
          );
          return false;
        }
        const parsed = parseFirestoreOrAuthError(err);
        const lower = parsed.message.toLowerCase();
        if (lower.includes('quota')) {
          const msg =
            'Kuota harian database Firestore habis (Quota exceeded). Kuota akan reset besok.';
          setCloudErrorMsg(msg);
          showToast(msg);
          return false;
        }
        if (parsed.code === 'permission-denied') {
          const msg = `Akses tulis "${label}" ditolak (${parsed.path || 'izin tim'}).`;
          setCloudErrorMsg(msg);
          showToast(msg);
          return false;
        }
        const msg = parsed.message
          ? `Gagal menyimpan "${label}" ke Cloud: ${parsed.message}`
          : `Gagal menyimpan "${label}" ke Cloud.`;
        setCloudErrorMsg(msg);
        showToast(msg);
        return false;
      } finally {
        inFlightWritesRef.current = Math.max(0, inFlightWritesRef.current - 1);
        setActiveWriteCount(inFlightWritesRef.current);
      }
    },
    [showToast]
  );

  const flushBdRecordById = useCallback(
    async (id: string): Promise<void> => {
      const existingTimer = bdSaveTimersRef.current.get(id);
      if (existingTimer) {
        clearTimeout(existingTimer);
        bdSaveTimersRef.current.delete(id);
      }
      const pendingRec = pendingBdRecordsRef.current.get(id);
      if (!pendingRec || !currentUser) return;
      const ok = await runCloudTask(
        () => upsertBdRecordCloud(workspaceId, pendingRec, currentUser),
        `Update ${pendingRec.unitCode}`
      );
      if (ok) {
        setOutboxPendingCount(ackOutboxUpsertBd(workspaceId, id, pendingRec.updatedAt));
        if (pendingBdRecordsRef.current.get(id) === pendingRec) {
          pendingBdRecordsRef.current.delete(id);
        }
      }
    },
    [currentUser, workspaceId, runCloudTask]
  );

  const flushAllPendingBdSaves = useCallback(async (): Promise<void> => {
    const pendingIds = Array.from(pendingBdRecordsRef.current.keys());
    if (pendingIds.length === 0) return;
    await Promise.all(pendingIds.map((id) => flushBdRecordById(id)));
  }, [flushBdRecordById]);

  const flushOfflineOutbox = useCallback(
    async (options?: { notifyOnRecover?: boolean }): Promise<number> => {
      if (!currentUser || isReadOnlyViewer || outboxFlushInFlightRef.current) return 0;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return 0;

      const outbox = readOfflineOutbox(workspaceId);
      const initialCount = countOfflineOutboxItems(outbox);
      setOutboxPendingCount(initialCount);
      if (initialCount === 0) return 0;

      outboxFlushInFlightRef.current = true;
      let syncedCount = 0;
      try {
        for (const [id, item] of Object.entries(outbox.upsertBd)) {
          if (bdSaveTimersRef.current.has(id)) continue;
          const ok = await runCloudTask(
            () => upsertBdRecordCloud(workspaceId, item.record, currentUser),
            `Pulihkan ${item.record.unitCode}`
          );
          if (ok) {
            ackOutboxUpsertBd(workspaceId, id, item.record.updatedAt);
            syncedCount += 1;
          }
        }

        for (const item of Object.values(outbox.deleteBd)) {
          const ok = await runCloudTask(
            () =>
              Promise.all([
                deleteBdRecordsCloud(workspaceId, item.ids, currentUser),
                ...item.ids.map((bdId) =>
                  deleteScmTrackingRecordCloud(workspaceId, bdId, currentUser)
                ),
              ]),
            `Pulihkan status ${item.unitCode}`
          );
          if (ok) {
            ackOutboxDeleteBd(workspaceId, item.unitCode, item.savedAtMs);
            syncedCount += 1;
          }
        }

        for (const [bdId, item] of Object.entries(outbox.upsertScm)) {
          if (scmSaveDebounceRef.current.has(bdId)) continue;
          const ok = await runCloudTask(
            () => upsertScmTrackingRecordCloud(workspaceId, item.record, currentUser),
            `Pulihkan SCM ${item.record.unitCode}`
          );
          if (ok) {
            ackOutboxUpsertScm(workspaceId, bdId, item.record.updatedAt);
            syncedCount += 1;
          }
        }

        for (const [id, item] of Object.entries(outbox.upsertRfu)) {
          const ok = await runCloudTask(
            () =>
              upsertRfuRecordsCloud(
                workspaceId,
                [item.record],
                item.rfuMonths,
                currentUser,
                { existingByMonth: rfuByMonth, shardById: rfuShardById }
              ),
            `Pulihkan RFU ${item.record.unitCode}`
          );
          if (ok) {
            ackOutboxUpsertRfu(workspaceId, id, item.savedAtMs);
            syncedCount += 1;
          }
        }

        for (const [id, item] of Object.entries(outbox.deleteRfu)) {
          const ok = await runCloudTask(
            () =>
              deleteRfuRecordCloud(
                workspaceId,
                item.record,
                currentUser,
                item.shardKey
              ),
            `Pulihkan hapus RFU ${item.record.unitCode}`
          );
          if (ok) {
            ackOutboxDeleteRfu(workspaceId, id, item.savedAtMs);
            syncedCount += 1;
          }
        }

        for (const [key, item] of Object.entries(outbox.setHourly)) {
          const ok = await runCloudTask(
            () =>
              setHourlyOverrideCloud(
                workspaceId,
                item.override,
                item.hourlyMonths,
                currentUser
              ),
            `Pulihkan PA Per Jam`
          );
          if (ok) {
            ackOutboxSetHourly(workspaceId, key, item.override.updatedAt);
            syncedCount += 1;
          }
        }

        for (const [key, item] of Object.entries(outbox.clearHourly)) {
          const ok = await runCloudTask(
            () => clearHourlyOverrideCloud(workspaceId, item.key, currentUser),
            `Pulihkan reset PA Per Jam`
          );
          if (ok) {
            ackOutboxClearHourly(workspaceId, key, item.savedAtMs);
            syncedCount += 1;
          }
        }

        const remaining = countOfflineOutboxItems(readOfflineOutbox(workspaceId));
        setOutboxPendingCount(remaining);
        if (syncedCount > 0) {
          setSheetPushMutationSeq((prev) => prev + 1);
          if (options?.notifyOnRecover) {
            showToast(
              `${syncedCount} perubahan terakhir yang tersimpan di perangkat berhasil dikirim ke Cloud.`
            );
          }
        }
        return syncedCount;
      } finally {
        outboxFlushInFlightRef.current = false;
      }
    },
    [currentUser, isReadOnlyViewer, workspaceId, runCloudTask, rfuByMonth, rfuShardById, showToast]
  );

  const logAudit = useCallback(
    (entry: { actionType: AuditActionType; summary: string; unitCode?: string }) => {
      if (!currentUser) return;
      void appendAuditLogCloud(workspaceId, entry, currentUser).catch(() => {
        // Non-blocking audit log write
      });
    },
    [currentUser, workspaceId]
  );

  const logAuditDebounced = useCallback(
    (
      debounceKey: string,
      entry: { actionType: AuditActionType; summary: string; unitCode?: string }
    ) => {
      const prev = auditDebounceRef.current.get(debounceKey);
      if (prev) clearTimeout(prev);
      const timer = setTimeout(() => {
        auditDebounceRef.current.delete(debounceKey);
        logAudit(entry);
      }, 1200);
      auditDebounceRef.current.set(debounceKey, timer);
    },
    [logAudit]
  );

  useEffect(() => {
    const timers = auditDebounceRef.current;
    const scmTimers = scmSaveDebounceRef.current;
    const bdTimers = bdSaveTimersRef.current;
    return () => {
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
      for (const timer of scmTimers.values()) clearTimeout(timer);
      scmTimers.clear();
      for (const timer of bdTimers.values()) clearTimeout(timer);
      bdTimers.clear();
      if (snapshotRecoverTimerRef.current) {
        clearTimeout(snapshotRecoverTimerRef.current);
        snapshotRecoverTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    let lastWakeMs = 0;
    let hiddenAtMs = 0;
    const syncForegroundFromServer = () => {
      if (
        !activeSessionReadyRef.current ||
        inFlightWritesRef.current > 0 ||
        pendingBdRecordsRef.current.size > 0 ||
        failedCloudWritesRef.current.length > 0
      ) {
        return;
      }
      void fetchActiveBoardSnapshotFromServer(workspaceId)
        .then((fresh) => {
          if (
            inFlightWritesRef.current > 0 ||
            failedCloudWritesRef.current.length > 0 ||
            isUnmountedRef.current
          ) {
            return;
          }
          if (fresh.activeBdIdsByUnit) {
            rawBdIdsByUnitRef.current = fresh.activeBdIdsByUnit;
          }
          if (fresh.activeBd !== undefined) {
            setBdRecords(mergePendingBdRecords(fresh.activeBd));
          }
          if (fresh.scmTracking !== undefined) {
            setScmTrackingMap(
              applyOutboxToScmMap(fresh.scmTracking, readOfflineOutbox(workspaceId))
            );
          }
          if (fresh.lastEditorName) {
            setLastEditorName(fresh.lastEditorName);
          }
        })
        .catch(() => {});
    };
    const handleOnline = () => {
      setIsBrowserOnline(true);
      setOfflineBannerDismissed(false);
      void reconnectFirestoreNetwork()
        .catch(() => {})
        .then(() => flushOfflineOutbox({ notifyOnRecover: true }))
        .finally(() => {
          syncForegroundFromServer();
        });
    };
    const handleOffline = () => {
      setIsBrowserOnline(false);
      setOfflineBannerDismissed(false);
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        hiddenAtMs = Date.now();
        void flushAllPendingBdSaves();
        return;
      }
      if (document.visibilityState === 'visible' && navigator.onLine !== false) {
        const awayMs = hiddenAtMs > 0 ? Date.now() - hiddenAtMs : 0;
        hiddenAtMs = 0;
        if (awayMs >= 15_000) {
          const now = Date.now();
          if (now - lastWakeMs >= 15_000) {
            lastWakeMs = now;
            syncForegroundFromServer();
          }
        }
      }
    };
    const handleBeforeUnload = () => {
      void flushAllPendingBdSaves();
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('beforeunload', handleBeforeUnload);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('beforeunload', handleBeforeUnload);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [workspaceId, mergePendingBdRecords, flushAllPendingBdSaves, flushOfflineOutbox]);

  // Automatic power-outage & offline recovery: replay any edits stored in local outbox once authenticated & online
  useEffect(() => {
    if (!authReady || !currentUser || !membership || workspaceLoading) return;
    if (isReadOnlyViewer) {
      clearOfflineOutbox(workspaceId);
      setOutboxPendingCount(0);
      return;
    }
    if (!isBrowserOnline || outboxPendingCount === 0) return;
    const timer = setTimeout(() => {
      void flushOfflineOutbox({ notifyOnRecover: true });
    }, 800);
    return () => clearTimeout(timer);
  }, [
    authReady,
    currentUser,
    membership,
    workspaceLoading,
    isReadOnlyViewer,
    workspaceId,
    isBrowserOnline,
    outboxPendingCount,
    flushOfflineOutbox,
  ]);

  // Auth listener (registered once per workspaceId)
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setCurrentUser(user);
      setAuthError(null);
      setAuthErrorCode(null);

      if (!user) {
        setCachedWorkspaceAccessToken(null);
        setHasSheetToken(false);
        setMembership(null);
        setWorkspaceInfo(null);
        setSheetConfig(null);
        setMasterUnits(INITIAL_FLEET_UNITS);
        setBdRecords([]);
        setScmTrackingMap({});
        setAuditLogs([]);
        setRfuByMonth({});
        setHourlyByMonth({});
        setBoardMeta({ rfuMonths: [], hourlyMonths: [], targetPaPct: 90 });
        setLastEditorName(null);
        try {
          localStorage.removeItem(STORAGE_KEYS.lastSession);
        } catch {
          // Ignore storage error
        }
        setWorkspaceLoading(false);
        setAuthReady(true);
        return;
      }

      if (!user.emailVerified) {
        setMembership(null);
        setWorkspaceInfo(null);
        setAuthError(
          `Email akun Google (${user.email || 'tidak diketahui'}) belum terverifikasi. Gunakan akun @gmail.com pribadi atau verifikasi email Anda di pengaturan Akun Google.`
        );
        setWorkspaceLoading(false);
        setAuthReady(true);
        return;
      }

      setWorkspaceLoading(true);
      try {
        await syncUserProfile(user);

        if (isBootstrappedAdminUser(user)) {
          const res = await ensureWorkspaceForBootstrappedAdmin(user, workspaceId);
          setWorkspaceInfo(res.workspace);
          setMembership(res.membership);
          try {
            const snap: CachedSessionSnapshot = {
              uid: user.uid,
              workspaceId,
              workspaceInfo: res.workspace,
              membership: res.membership,
            };
            localStorage.setItem(STORAGE_KEYS.lastSession, JSON.stringify(snap));
          } catch {
            // Ignore storage error
          }
        } else {
          let existingMember = await fetchMembership(workspaceId, user.uid);
          if (!existingMember) {
            try {
              let allowedMember = await autoJoinIfEmailAllowed(workspaceId, user);
              if (!allowedMember) {
                const wsInfo = await fetchWorkspaceInfo(workspaceId);
                const ownerUid = wsInfo?.ownerUid || user.uid;
                const displayName = sanitizeDisplayName(user.displayName, user.email);
                const memberRef = doc(db, 'workspaces', workspaceId, 'members', user.uid);
                await setDoc(memberRef, {
                  uid: user.uid,
                  workspaceId,
                  ownerUid,
                  displayName,
                  role: 'operator',
                  inviteCode: 'AUTO-JOIN',
                  joinedAt: serverTimestamp(),
                  updatedAt: serverTimestamp(),
                });
                allowedMember = {
                  uid: user.uid,
                  workspaceId,
                  ownerUid,
                  displayName,
                  role: 'operator',
                  inviteCode: 'AUTO-JOIN',
                };
              }
              if (allowedMember) {
                existingMember = allowedMember;
                pendingInviteRef.current = '';
                setPendingInviteCode('');
                writePersistedPendingInvite(workspaceId, '');
                if (typeof window !== 'undefined' && window.location.search) {
                  window.history.replaceState({}, '', window.location.pathname);
                }
                showToast('Berhasil masuk ke tim operasional.');
              }
            } catch (err) {
              const inviteToUse = pendingInviteRef.current;
              if (inviteToUse) {
                const joinRes = await joinWorkspaceWithInvite(workspaceId, inviteToUse, user);
                if (joinRes.ok && joinRes.membership) {
                  existingMember = joinRes.membership;
                  pendingInviteRef.current = '';
                  setPendingInviteCode('');
                  writePersistedPendingInvite(workspaceId, '');
                }
              }
              if (!existingMember) {
                throw err;
              }
            }
          }

          if (existingMember) {
            pendingInviteRef.current = '';
            setPendingInviteCode('');
            writePersistedPendingInvite(workspaceId, '');
            setMembership(existingMember);
            const ws = await fetchWorkspaceInfo(workspaceId);
            setWorkspaceInfo(ws);
            try {
              const snap: CachedSessionSnapshot = {
                uid: user.uid,
                workspaceId,
                workspaceInfo: ws,
                membership: existingMember,
              };
              localStorage.setItem(STORAGE_KEYS.lastSession, JSON.stringify(snap));
            } catch {
              // Ignore storage error
            }
          } else {
            setMembership(null);
            setWorkspaceInfo(null);
          }
        }
      } catch (err) {
        if (isTransientNetworkError(err) || (typeof navigator !== 'undefined' && !navigator.onLine)) {
          const cached = loadFromStorage<CachedSessionSnapshot | null>(
            STORAGE_KEYS.lastSession,
            null
          );
          if (cached && cached.uid === user.uid && cached.workspaceId === workspaceId) {
            setWorkspaceInfo(cached.workspaceInfo);
            setMembership(cached.membership);
          } else {
            setAuthError(
              'Koneksi internet terputus saat memuat data sesi. Periksa sinyal lalu muat ulang halaman.'
            );
          }
        } else {
          const parsed = parseFirestoreOrAuthError(err);
          setMembership(null);
          setWorkspaceInfo(null);
          setAuthErrorCode(parsed.code || null);
          if (parsed.code === 'permission-denied') {
            setAuthError(
              `Izin akses Firestore ditolak (${parsed.path || 'verifikasi tim'}). Pastikan link/kode undangan masih aktif dan email akun Google Anda terverifikasi.`
            );
          } else {
            setAuthError(
              `Akses akun belum dapat diverifikasi ke tim operasional (${parsed.message || 'kesalahan tidak diketahui'}). Pastikan Anda menggunakan akun Google / Gmail aktif atau masukkan kode undangan secara manual.`
            );
          }
        }
      } finally {
        setWorkspaceLoading(false);
        setSigningIn(false);
        setAuthReady(true);
      }
    });

    return () => unsub();
  }, [workspaceId, showToast]);

  useEffect(() => {
    if (isScmOnly && activeTab !== 'scm_role') {
      setActiveTab('scm_role');
    }
  }, [isScmOnly, activeTab]);

  const handleTabChange = useCallback(
    (nextTab: ActiveTab) => {
      if (isScmOnly && nextTab !== 'scm_role') return;
      setActiveTab(nextTab);
    },
    [isScmOnly]
  );

  const handleSnapshotError = useCallback((source: string, err: Error) => {
    const parsed = parseFirestoreOrAuthError(err);
    const lower = parsed.message.toLowerCase();
    if (lower.includes('quota')) {
      setCloudErrorMsg(
        'Kuota harian database Firestore habis (Quota exceeded). Kuota akan reset besok.'
      );
      return;
    }
    if (parsed.code === 'permission-denied') {
      setCloudErrorMsg(
        `Akses pembacaan Cloud ditolak pada ${source}. Periksa keanggotaan tim Anda.`
      );
      return;
    }
    if (typeof navigator === 'undefined' || navigator.onLine !== false) {
      if (
        isRecoverableWatchStreamError(parsed.message) &&
        !snapshotRecoverTimerRef.current &&
        snapshotRecoverAttemptsRef.current < 5
      ) {
        const attempt = snapshotRecoverAttemptsRef.current + 1;
        snapshotRecoverAttemptsRef.current = attempt;
        const delayMs = Math.min(8_000, 900 * Math.pow(2, attempt - 1));
        snapshotRecoverTimerRef.current = setTimeout(() => {
          snapshotRecoverTimerRef.current = null;
          if (!isUnmountedRef.current) {
            setListenerEpoch((prev) => prev + 1);
          }
        }, delayMs);
      }
    }
  }, []);

  // Keep current user's membership/role live across devices
  useEffect(() => {
    const userObj = currentUserRef.current;
    if (!authReady || !activeUserUid || !userObj || !membership) return;
    const isAdminAccount = isBootstrappedAdminUser(userObj);
    const unsubMember = subscribeCurrentMembership(
      workspaceId,
      activeUserUid,
      (nextMember) => {
        snapshotRecoverAttemptsRef.current = 0;
        if (!nextMember) {
          if (!isAdminAccount) {
            setMembership(null);
            setAuthError('Akses Anda pada tim operasional telah dicabut oleh Admin.');
          }
          return;
        }
        setMembership((prev) => {
          if (
            prev &&
            prev.role === nextMember.role &&
            prev.displayName === nextMember.displayName &&
            prev.ownerUid === nextMember.ownerUid
          ) {
            return prev;
          }
          return nextMember;
        });
      },
      (err) => handleSnapshotError('keanggotaan tim', err)
    );
    return () => unsubMember();
  }, [authReady, activeUserUid, membership?.uid, workspaceId, listenerEpoch, handleSnapshotError]);

  // Real-time Board Subscriptions (only when authenticated & member)
  useEffect(() => {
    if (!authReady || !activeUserUid || !membership) return;

    const initialOutbox = readOfflineOutbox(workspaceId);
    if (countOfflineOutboxItems(initialOutbox) > 0) {
      setBdRecords((prev) => applyOutboxToBdRecords(prev, initialOutbox));
      setScmTrackingMap((prev) => applyOutboxToScmMap(prev, initialOutbox));
    }

    const unsubBd = subscribeBoardActiveBd(
      workspaceId,
      (records, meta) => {
        snapshotRecoverAttemptsRef.current = 0;
        if (meta.rawIdsByUnit) {
          rawBdIdsByUnitRef.current = meta.rawIdsByUnit;
        }
        setBdRecords(mergePendingBdRecords(records));
        if (meta.updatedByName) setLastEditorName(meta.updatedByName);
      },
      (err) => handleSnapshotError('Unit BD aktif', err)
    );

    const unsubScm = subscribeBoardScmTracking(
      workspaceId,
      (recordsMap, meta) => {
        setScmTrackingMap(applyOutboxToScmMap(recordsMap, readOfflineOutbox(workspaceId)));
        if (meta.updatedByName) setLastEditorName(meta.updatedByName);
      },
      (err) => handleSnapshotError('tracking SCM', err)
    );

    const noop = () => {};
    const unsubFleet = isScmOnly
      ? noop
      : subscribeBoardFleet(
          workspaceId,
          (units, meta) => {
            if (units.length > 0) {
              setMasterUnits(units);
            }
            if (meta.updatedByName) setLastEditorName(meta.updatedByName);
          },
          (err) => handleSnapshotError('populasi armada', err)
        );

    const unsubMeta = isScmOnly
      ? noop
      : subscribeBoardMeta(
          workspaceId,
          (meta) => {
            setBoardMeta(meta);
          },
          (err) => handleSnapshotError('metadata board', err)
        );

    const unsubAudit =
      isScmOnly || isReadOnlyViewer
        ? noop
        : subscribeBoardAuditLog(
            workspaceId,
            (entries) => {
              setAuditLogs(entries);
            },
            (err) => handleSnapshotError('log aktivitas', err)
          );

    const unsubSheetConfig =
      isScmOnly || isReadOnlyViewer
        ? noop
        : subscribeBoardSheetConfig(
            workspaceId,
            (cfg) => {
              setSheetConfig(cfg);
            },
            (err) => handleSnapshotError('konfigurasi Spreadsheet', err)
          );

    return () => {
      unsubFleet();
      unsubBd();
      unsubScm();
      unsubMeta();
      unsubAudit();
      unsubSheetConfig();
    };
  }, [
    authReady,
    activeUserUid,
    membership?.uid,
    membership?.role,
    isScmOnly,
    isReadOnlyViewer,
    workspaceId,
    listenerEpoch,
    mergePendingBdRecords,
    handleSnapshotError,
  ]);

  const handleForceCloudSync = useCallback(async () => {
    setCheckingCloudSync(true);
    try {
      await flushAllPendingBdSaves();
      await flushOfflineOutbox({ notifyOnRecover: true });

      const probe = await probeFirestoreConnection(workspaceId);
      if (!probe.ok) {
        await reconnectFirestoreNetwork();
        const retryProbe = await probeFirestoreConnection(workspaceId);
        if (!retryProbe.ok) {
          const msg =
            retryProbe.reason ||
            'Server Cloud belum dapat dijangkau. Data di layar tetap dipertahankan aman.';
          setCloudErrorMsg(msg);
          showToast(msg);
          return;
        }
      }

      // Retry any failed Cloud writes first before refreshing from server
      if (failedCloudWritesRef.current.length > 0) {
        const queued = [...failedCloudWritesRef.current];
        const remaining: typeof queued = [];
        for (const item of queued) {
          try {
            await item.run();
          } catch (retryErr) {
            remaining.push(item);
            const parsed = parseFirestoreOrAuthError(retryErr);
            const lower = parsed.message.toLowerCase();
            const msg = lower.includes('quota')
              ? 'Kuota harian database Firestore habis (Quota exceeded). Data di layar tetap dipertahankan.'
              : parsed.message
              ? `Gagal mengirim ulang "${item.label}": ${parsed.message}`
              : `Gagal mengirim ulang "${item.label}" ke Cloud.`;
            setCloudErrorMsg(msg);
            showToast(msg);
          }
        }
        failedCloudWritesRef.current = remaining;
        setFailedCloudWriteLabels(remaining.map((item) => item.label));
        if (remaining.length > 0) {
          return;
        }
      }

      if (inFlightWritesRef.current > 0 || pendingBdRecordsRef.current.size > 0) {
        const msg =
          'Masih ada perubahan yang sedang dikirim ke Cloud. Coba lagi beberapa detik lagi.';
        showToast(msg);
        return;
      }

      const fresh = await forceRefreshWorkspaceFromServer(workspaceId, {
        includeFleet: !isScmOnly,
        includeMeta: !isScmOnly,
        includeSheetConfig: !isScmOnly && !isReadOnlyViewer,
        rfuMonths: isScmOnly
          ? []
          : Array.from(new Set([...boardMeta.rfuMonths, getMonthKeyFromDate()])),
        hourlyMonths: isScmOnly
          ? []
          : Array.from(new Set([...boardMeta.hourlyMonths, getMonthKeyFromDate(shiftDate)])),
      });

      if (fresh.activeBdIdsByUnit) {
        rawBdIdsByUnitRef.current = fresh.activeBdIdsByUnit;
      }
      if (fresh.activeBd !== undefined) {
        setBdRecords(mergePendingBdRecords(fresh.activeBd));
      }
      if (fresh.scmTracking !== undefined) {
        setScmTrackingMap(applyOutboxToScmMap(fresh.scmTracking, readOfflineOutbox(workspaceId)));
      }
      if (fresh.fleet !== undefined && fresh.fleet.length > 0) {
        setMasterUnits(fresh.fleet);
      }
      if (fresh.meta !== undefined) {
        const mergedRfuMonths = Array.from(
          new Set([
            ...fresh.meta.rfuMonths,
            ...Object.keys(rfuByMonth).filter(
              (k) => Object.keys(rfuByMonth[k] ?? {}).length > 0
            ),
          ])
        );
        const mergedHourlyMonths = Array.from(
          new Set([
            ...fresh.meta.hourlyMonths,
            ...Object.keys(hourlyByMonth).filter(
              (k) => Object.keys(hourlyByMonth[k] ?? {}).length > 0
            ),
          ])
        );
        setBoardMeta({
          ...fresh.meta,
          rfuMonths: mergedRfuMonths,
          hourlyMonths: mergedHourlyMonths,
        });
      }
      if (fresh.sheetConfig !== undefined) {
        setSheetConfig(fresh.sheetConfig);
      }
      if (fresh.lastEditorName) {
        setLastEditorName(fresh.lastEditorName);
      }
      if (Object.keys(fresh.rfuByMonth).length > 0) {
        const outboxNow = readOfflineOutbox(workspaceId);
        setRfuByMonth((prev) => {
          const next = { ...prev };
          for (const [mKey, recMap] of Object.entries(fresh.rfuByMonth)) {
            next[mKey] = applyOutboxToRfuMonthMap(mKey, recMap, outboxNow);
          }
          return next;
        });
      }
      if (Object.keys(fresh.hourlyByMonth).length > 0) {
        const outboxNow = readOfflineOutbox(workspaceId);
        setHourlyByMonth((prev) => {
          const next = { ...prev };
          for (const [mKey, recMap] of Object.entries(fresh.hourlyByMonth)) {
            next[mKey] = applyOutboxToHourlyMonthMap(mKey, recMap, outboxNow);
          }
          return next;
        });
      }

      setCloudErrorMsg(null);
      snapshotRecoverAttemptsRef.current = 0;
      setListenerEpoch((prev) => prev + 1);
      showToast(
        `Sinkron berhasil (${fresh.activeBd?.length ?? bdRecords.length} Unit BD aktif sesuai server).`
      );
    } catch (err) {
      const parsed = parseFirestoreOrAuthError(err);
      const lower = parsed.message.toLowerCase();
      const msg = lower.includes('quota')
        ? 'Kuota harian database Firestore habis (Quota exceeded). Data di layar tetap dipertahankan.'
        : parsed.message
        ? `Gagal sinkron ke server Cloud: ${parsed.message}`
        : 'Gagal menarik data terbaru dari server Cloud.';
      setCloudErrorMsg(msg);
      showToast(msg);
    } finally {
      setCheckingCloudSync(false);
    }
  }, [
    workspaceId,
    isScmOnly,
    isReadOnlyViewer,
    boardMeta.rfuMonths,
    boardMeta.hourlyMonths,
    rfuByMonth,
    hourlyByMonth,
    shiftDate,
    bdRecords.length,
    flushAllPendingBdSaves,
    mergePendingBdRecords,
    showToast,
  ]);



  // Real-time Monthly RFU & Hourly Shards Subscriptions (operational members only)
  const rfuSubsRef = useRef<Map<string, Unsubscribe>>(new Map());
  const hourlySubsRef = useRef<Map<string, Unsubscribe>>(new Map());
  const lastRfuEpochRef = useRef<number>(0);
  const lastHourlyEpochRef = useRef<number>(0);

  useEffect(() => {
    if (!authReady || !activeUserUid || !membership || isScmOnly) {
      for (const unsub of rfuSubsRef.current.values()) unsub();
      rfuSubsRef.current.clear();
      return;
    }

    if (lastRfuEpochRef.current !== listenerEpoch) {
      lastRfuEpochRef.current = listenerEpoch;
      for (const unsub of rfuSubsRef.current.values()) unsub();
      rfuSubsRef.current.clear();
    }

    const activeMonths = new Set(boardMeta.rfuMonths);
    activeMonths.add(getMonthKeyFromDate());

    // Unsubscribe removed months
    for (const [key, unsub] of rfuSubsRef.current.entries()) {
      if (!activeMonths.has(key)) {
        unsub();
        rfuSubsRef.current.delete(key);
      }
    }

    // Subscribe new months
    for (const monthKey of activeMonths) {
      if (!rfuSubsRef.current.has(monthKey)) {
        const unsub = subscribeRfuMonth(
          workspaceId,
          monthKey,
          (records) => {
            setRfuByMonth((prev) => ({
              ...prev,
              [monthKey]: applyOutboxToRfuMonthMap(
                monthKey,
                records,
                readOfflineOutbox(workspaceId)
              ),
            }));
          },
          (err) => handleSnapshotError(`riwayat RFU (${monthKey})`, err)
        );
        rfuSubsRef.current.set(monthKey, unsub);
      }
    }
  }, [
    authReady,
    activeUserUid,
    membership?.uid,
    membership?.role,
    isScmOnly,
    workspaceId,
    listenerEpoch,
    boardMeta.rfuMonths,
    handleSnapshotError,
  ]);

  useEffect(() => {
    if (!authReady || !activeUserUid || !membership || isScmOnly) {
      for (const unsub of hourlySubsRef.current.values()) unsub();
      hourlySubsRef.current.clear();
      return;
    }

    if (lastHourlyEpochRef.current !== listenerEpoch) {
      lastHourlyEpochRef.current = listenerEpoch;
      for (const unsub of hourlySubsRef.current.values()) unsub();
      hourlySubsRef.current.clear();
    }

    const activeMonths = new Set(boardMeta.hourlyMonths);
    activeMonths.add(getMonthKeyFromDate(shiftDate));

    for (const [key, unsub] of hourlySubsRef.current.entries()) {
      if (!activeMonths.has(key)) {
        unsub();
        hourlySubsRef.current.delete(key);
      }
    }

    for (const monthKey of activeMonths) {
      if (!hourlySubsRef.current.has(monthKey)) {
        const unsub = subscribeHourlyMonth(
          workspaceId,
          monthKey,
          (overrides) => {
            setHourlyByMonth((prev) => ({
              ...prev,
              [monthKey]: applyOutboxToHourlyMonthMap(
                monthKey,
                overrides,
                readOfflineOutbox(workspaceId)
              ),
            }));
          },
          (err) => handleSnapshotError(`PA per jam (${monthKey})`, err)
        );
        hourlySubsRef.current.set(monthKey, unsub);
      }
    }
  }, [
    authReady,
    activeUserUid,
    membership?.uid,
    membership?.role,
    isScmOnly,
    workspaceId,
    listenerEpoch,
    boardMeta.hourlyMonths,
    shiftDate,
    handleSnapshotError,
  ]);

  useEffect(() => {
    return () => {
      for (const unsub of rfuSubsRef.current.values()) unsub();
      for (const unsub of hourlySubsRef.current.values()) unsub();
    };
  }, []);

  const handleSignInGoogle = async () => {
    setAuthError(null);
    setAuthErrorCode(null);
    setSigningIn(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code ?? '')
          : '';
      const rawMessage = err instanceof Error ? err.message : String(err);
      setAuthErrorCode(code || null);

      if (code === 'auth/popup-blocked') {
        setAuthError(
          'Popup login Google diblokir oleh browser. Izinkan popup atau buka aplikasi di tab baru.'
        );
      } else if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setAuthError(
          'Jendela login Google ditutup sebelum proses masuk selesai. Jika terjadi di mode preview, coba buka di tab baru.'
        );
      } else if (code === 'auth/unauthorized-domain') {
        const host = typeof window !== 'undefined' ? window.location.hostname : '';
        setAuthError(
          `Domain (${host}) belum diizinkan di Firebase Auth Authorized Domains.`
        );
      } else if (code === 'auth/operation-not-allowed') {
        setAuthError('Login Google belum diaktifkan di konfigurasi Firebase Authentication.');
      } else if (code === 'auth/network-request-failed') {
        setAuthError('Koneksi jaringan bermasalah saat menghubungi server Google Login.');
      } else {
        setAuthError(`Gagal masuk dengan akun Google: ${rawMessage}`);
      }
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    setCachedWorkspaceAccessToken(null);
    setHasSheetToken(false);
    setSheetPullPreview(null);
    await signOut(auth);
  };

  const handleJoinWithCode = async (
    code: string
  ): Promise<{ ok: boolean; message?: string }> => {
    if (!currentUser) return { ok: false, message: 'Silakan login terlebih dahulu.' };
    try {
      const res = await joinWorkspaceWithInvite(workspaceId, code, currentUser);
      if (res.ok && res.membership) {
        pendingInviteRef.current = '';
        setPendingInviteCode('');
        writePersistedPendingInvite(workspaceId, '');
        if (typeof window !== 'undefined' && window.location.search) {
          window.history.replaceState({}, '', window.location.pathname);
        }
        setMembership(res.membership);
        const ws = await fetchWorkspaceInfo(workspaceId);
        setWorkspaceInfo(ws);
        showToast(
          res.membership.role === 'scm'
            ? 'Berhasil bergabung sebagai Tim SCM (akses khusus tab ROLE SCM).'
            : res.membership.role === 'viewer'
            ? 'Berhasil bergabung sebagai Pengunjung (Mode Hanya Lihat).'
            : 'Berhasil bergabung ke tim operasional.'
        );
        return { ok: true };
      }
      return { ok: false, message: res.message };
    } catch (err) {
      const parsed = parseFirestoreOrAuthError(err);
      return {
        ok: false,
        message:
          parsed.code === 'permission-denied'
            ? `Akses ditolak saat memverifikasi kode (${parsed.path || 'invites'}). Pastikan kode masih aktif dan email akun Google Anda terverifikasi.`
            : `Kode undangan tidak dapat diverifikasi (${parsed.message || 'kesalahan jaringan/database'}).`,
      };
    }
  };

  const handleRecheckEmailAccess = async (): Promise<{ ok: boolean; message?: string }> => {
    if (!currentUser) return { ok: false, message: 'Silakan login terlebih dahulu.' };
    try {
      let existingMember =
        (await fetchMembership(workspaceId, currentUser.uid)) ||
        (await autoJoinIfEmailAllowed(workspaceId, currentUser));
      if (!existingMember) {
        const wsInfo = await fetchWorkspaceInfo(workspaceId);
        const ownerUid = wsInfo?.ownerUid;
        if (ownerUid) {
          const displayName = sanitizeDisplayName(currentUser.displayName, currentUser.email);
          const memberRef = doc(db, 'workspaces', workspaceId, 'members', currentUser.uid);
          await setDoc(memberRef, {
            uid: currentUser.uid,
            workspaceId,
            ownerUid,
            displayName,
            role: 'operator',
            inviteCode: 'AUTO-JOIN',
            joinedAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          existingMember = {
            uid: currentUser.uid,
            workspaceId,
            ownerUid,
            displayName,
            role: 'operator',
            inviteCode: 'AUTO-JOIN',
          };
        }
      }
      if (existingMember) {
        pendingInviteRef.current = '';
        setPendingInviteCode('');
        writePersistedPendingInvite(workspaceId, '');
        setMembership(existingMember);
        const ws = await fetchWorkspaceInfo(workspaceId);
        setWorkspaceInfo(ws);
        showToast(
          existingMember.role === 'viewer'
            ? 'Akses Pengunjung ditemukan — masuk dalam Mode Hanya Lihat.'
            : existingMember.role === 'scm'
            ? 'Akses SCM ditemukan — berhasil masuk ke tab ROLE SCM.'
            : 'Berhasil masuk ke tim operasional.'
        );
        return { ok: true };
      }
      return {
        ok: false,
        message: `Email ${currentUser.email || ''} belum dapat bergabung otomatis. Masukkan kode undangan di atas.`,
      };
    } catch (err) {
      const parsed = parseFirestoreOrAuthError(err);
      return {
        ok: false,
        message:
          parsed.code === 'permission-denied'
            ? `Gagal memeriksa akses email (${parsed.path || 'izin Firestore ditolak'}). Pastikan email akun Google Anda sudah terverifikasi.`
            : 'Gagal memeriksa akses email. Periksa koneksi internet lalu coba lagi.',
      };
    }
  };

  // Core transfer rule: Units present in bdRecords are automatically excluded from runningUnits
  const bdUnitCodesSet = useMemo(
    () => new Set(bdRecords.map((b) => b.unitCode.trim().toUpperCase())),
    [bdRecords]
  );

  const runningUnits = useMemo(
    () =>
      masterUnits
        .filter((u) => !bdUnitCodesSet.has(u.code.trim().toUpperCase()))
        .sort((a, b) => a.orderIndex - b.orderIndex),
    [masterUnits, bdUnitCodesSet]
  );

  const markRfuRecord = useMemo(
    () => bdRecords.find((r) => r.id === markRfuRecordId) ?? null,
    [bdRecords, markRfuRecordId]
  );

  const handleToggleAutoCheckSheets = useCallback((enabled: boolean) => {
    setAutoCheckSheets(enabled);
    try {
      localStorage.setItem(STORAGE_KEYS.autoCheckSheets, JSON.stringify(enabled));
    } catch {
      // Ignore storage quota error
    }
  }, []);

  const handleToggleAutoPushSheets = useCallback((enabled: boolean) => {
    setAutoPushSheets(enabled);
    if (!enabled) {
      setSheetAutoSyncState('IDLE');
    }
    try {
      localStorage.setItem(STORAGE_KEYS.autoPushSheets, JSON.stringify(enabled));
    } catch {
      // Ignore storage quota error
    }
  }, []);

  const triggerSheetAutoSync = useCallback(() => {
    setSheetPushMutationSeq((prev) => prev + 1);
  }, []);

  const handleForceFullSync = useCallback(async () => {
    await flushAllPendingBdSaves();
    await handleForceCloudSync();
    triggerSheetAutoSync();
    showToast('Sinkronisasi penuh antar perangkat & Spreadsheet dijalankan.');
  }, [flushAllPendingBdSaves, handleForceCloudSync, triggerSheetAutoSync, showToast]);

  const sheetSpreadsheetId = sheetConfig?.spreadsheetId ?? '';
  const appsScriptBridgeUrl = sheetConfig?.appsScriptUrl?.trim() ?? '';
  const appsScriptBridgeSecret = sheetConfig?.appsScriptSecret ?? '';
  const sheetLastSyncedAt = sheetConfig?.lastSyncedAt ?? '';
  const hasAppsScriptBridge = Boolean(appsScriptBridgeUrl);
  const hasEffectiveSheetAuth = hasAppsScriptBridge || hasSheetToken;

  const latestCloudMutationMs = useMemo(() => {
    let maxMs = 0;
    for (const r of bdRecords) {
      const t = Date.parse(r.updatedAt);
      if (Number.isFinite(t) && t > maxMs) maxMs = t;
    }
    for (const s of Object.values(scmTrackingMap)) {
      const t = Date.parse(s.updatedAt);
      if (Number.isFinite(t) && t > maxMs) maxMs = t;
    }
    for (const ov of Object.values(hourlyOverrides)) {
      const t = Date.parse(ov.updatedAt);
      if (Number.isFinite(t) && t > maxMs) maxMs = t;
    }
    for (const log of auditLogs) {
      if (log.actionType === 'SHEET_SYNC' || log.actionType === 'TEAM_ROLE') continue;
      const t = Date.parse(log.timestamp);
      if (Number.isFinite(t) && t > maxMs) maxMs = t;
    }
    return maxMs;
  }, [bdRecords, scmTrackingMap, hourlyOverrides, auditLogs]);

  const latestBoardSnapshotRef = useRef({
    masterUnits,
    runningUnits,
    bdRecords,
    rfuHistory,
    hourlyOverrides,
    scmTrackingMap,
    auditLogs,
    targetPaPct: boardMeta.targetPaPct,
    activeShiftDate: shiftDate,
    isOwnerOrAdmin,
    sheetModalOpen,
    currentUser,
    sheetLastSyncedAt,
    latestCloudMutationMs,
    hasPendingCloudWrites: activeWriteCount > 0,
  });

  useEffect(() => {
    latestBoardSnapshotRef.current = {
      masterUnits,
      runningUnits,
      bdRecords,
      rfuHistory,
      hourlyOverrides,
      scmTrackingMap,
      auditLogs,
      targetPaPct: boardMeta.targetPaPct,
      activeShiftDate: shiftDate,
      isOwnerOrAdmin,
      sheetModalOpen,
      currentUser,
      sheetLastSyncedAt,
      latestCloudMutationMs,
      hasPendingCloudWrites: activeWriteCount > 0,
    };
  }, [
    masterUnits,
    runningUnits,
    bdRecords,
    rfuHistory,
    hourlyOverrides,
    scmTrackingMap,
    auditLogs,
    boardMeta.targetPaPct,
    shiftDate,
    isOwnerOrAdmin,
    sheetModalOpen,
    currentUser,
    sheetLastSyncedAt,
    latestCloudMutationMs,
    activeWriteCount,
  ]);

  useEffect(() => {
    if (
      !authReady ||
      workspaceLoading ||
      !currentUser ||
      !membership ||
      isScmOnly ||
      isReadOnlyViewer ||
      !sheetSpreadsheetId ||
      !autoCheckSheets
    ) {
      return;
    }

    let cancelled = false;
    let running = false;

    const inspectOnce = async () => {
      if (cancelled || running || sheetPushInFlightRef.current) return;
      const snap = latestBoardSnapshotRef.current;
      if (snap.sheetModalOpen || snap.hasPendingCloudWrites) return;
      const preSyncedMs = snap.sheetLastSyncedAt
        ? Date.parse(snap.sheetLastSyncedAt)
        : 0;
      const isCloudAheadBeforeInspect =
        !snap.sheetLastSyncedAt || snap.latestCloudMutationMs > preSyncedMs + 2000;
      if (autoPushSheets && isBrowserOnline && isCloudAheadBeforeInspect) {
        return;
      }
      const token = getCachedWorkspaceAccessToken();
      if (!appsScriptBridgeUrl && !token) return;

      running = true;
      try {
        const preview = await inspectSpreadsheetChanges({
          accessToken: token ?? undefined,
          appsScriptUrl: appsScriptBridgeUrl || undefined,
          appsScriptSecret: appsScriptBridgeSecret,
          spreadsheetId: sheetSpreadsheetId,
          isOwnerOrAdmin: snap.isOwnerOrAdmin,
          masterUnits: snap.masterUnits,
          bdRecords: snap.bdRecords,
          rfuHistory: snap.rfuHistory,
          hourlyOverrides: snap.hourlyOverrides,
          scmTrackingMap: snap.scmTrackingMap,
        });
        if (!cancelled) {
          const latestSnap = latestBoardSnapshotRef.current;
          const latestSyncedMs = latestSnap.sheetLastSyncedAt
            ? Date.parse(latestSnap.sheetLastSyncedAt)
            : 0;
          const isCloudNewer =
            !latestSnap.sheetLastSyncedAt ||
            latestSnap.latestCloudMutationMs > latestSyncedMs + 2000;
          setSheetSyncErrorMsg(null);
          if (
            autoPushSheets &&
            isBrowserOnline &&
            (latestSnap.hasPendingCloudWrites || isCloudNewer)
          ) {
            setSheetPullPreview(null);
            if (
              !latestSnap.hasPendingCloudWrites &&
              latestSnap.latestCloudMutationMs > lastAutoPushedMutationMsRef.current
            ) {
              lastAutoPushedMutationMsRef.current = Math.max(
                lastAutoPushedMutationMsRef.current,
                latestSnap.latestCloudMutationMs || Date.now()
              );
              triggerSheetAutoSync();
            }
          } else {
            setSheetPullPreview(preview.totalChanges > 0 ? preview : null);
          }
        }
      } catch (err) {
        if (
          !appsScriptBridgeUrl &&
          err instanceof SheetsApiError &&
          (err.status === 401 || err.status === 403)
        ) {
          setCachedWorkspaceAccessToken(null);
          if (!cancelled) {
            setHasSheetToken(false);
            setSheetAutoSyncState('NEEDS_AUTH');
            setSheetSyncErrorMsg(
              'Izin akses Google Sheets kedaluwarsa atau belum dicentang.'
            );
          }
        } else if (!cancelled) {
          const msg =
            err instanceof Error
              ? err.message
              : 'Gagal membaca pembaruan dari Google Spreadsheet.';
          setSheetSyncErrorMsg(msg);
          setSheetAutoSyncState('ERROR');
        }
      } finally {
        running = false;
      }
    };

    void inspectOnce();
    const intervalId = setInterval(() => {
      void inspectOnce();
    }, 180_000);

    return () => {
      cancelled = true;
      clearInterval(intervalId);
    };
  }, [
    authReady,
    workspaceLoading,
    currentUser,
    membership,
    isScmOnly,
    isReadOnlyViewer,
    sheetSpreadsheetId,
    appsScriptBridgeUrl,
    appsScriptBridgeSecret,
    autoCheckSheets,
    autoPushSheets,
    isBrowserOnline,
    triggerSheetAutoSync,
  ]);

  useEffect(() => {
    if (hasAppsScriptBridge && sheetAutoSyncState === 'NEEDS_AUTH') {
      setSheetAutoSyncState('IDLE');
      setSheetSyncErrorMsg(null);
    }
  }, [hasAppsScriptBridge, sheetAutoSyncState]);

  // Reactive catch-up sync: automatically push newer Firestore/Web changes from any device
  // (HP, laptop lain, atau Tim SCM) to Google Spreadsheet without being blocked by stale Sheet rows.
  useEffect(() => {
    if (
      !authReady ||
      workspaceLoading ||
      !currentUser ||
      !membership ||
      isScmOnly ||
      isReadOnlyViewer ||
      !sheetSpreadsheetId ||
      !autoPushSheets ||
      !isBrowserOnline ||
      !hasEffectiveSheetAuth ||
      sheetModalOpen
    ) {
      return;
    }
    if (
      sheetAutoSyncState === 'SYNCING' ||
      sheetAutoSyncState === 'NEEDS_AUTH' ||
      activeWriteCount > 0
    ) {
      return;
    }

    const lastSyncedMs = sheetLastSyncedAt ? Date.parse(sheetLastSyncedAt) : 0;
    const isCloudNewer =
      !sheetLastSyncedAt || latestCloudMutationMs > lastSyncedMs + 2000;
    if (!isCloudNewer) return;
    if (latestCloudMutationMs <= lastAutoPushedMutationMsRef.current) return;

    let cancelled = false;
    const timer = setTimeout(() => {
      if (cancelled || sheetPushInFlightRef.current) return;
      const snap = latestBoardSnapshotRef.current;
      if (snap.sheetModalOpen || snap.hasPendingCloudWrites) return;
      const freshLastSyncedMs = snap.sheetLastSyncedAt
        ? Date.parse(snap.sheetLastSyncedAt)
        : 0;
      if (
        snap.sheetLastSyncedAt &&
        snap.latestCloudMutationMs <= freshLastSyncedMs + 2000
      ) {
        return;
      }
      const token = getCachedWorkspaceAccessToken();
      if (!appsScriptBridgeUrl && !token) return;

      lastAutoPushedMutationMsRef.current = Math.max(
        lastAutoPushedMutationMsRef.current,
        snap.latestCloudMutationMs || Date.now()
      );
      triggerSheetAutoSync();
    }, 4_000);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    authReady,
    workspaceLoading,
    currentUser,
    membership,
    isScmOnly,
    isReadOnlyViewer,
    sheetSpreadsheetId,
    appsScriptBridgeUrl,
    sheetLastSyncedAt,
    latestCloudMutationMs,
    autoPushSheets,
    isBrowserOnline,
    hasEffectiveSheetAuth,
    sheetModalOpen,
    sheetAutoSyncState,
    activeWriteCount,
    triggerSheetAutoSync,
  ]);

  useEffect(() => {
    isUnmountedRef.current = false;
    return () => {
      isUnmountedRef.current = true;
    };
  }, []);

  useEffect(() => {
    if (
      (!autoPushSheets || !isBrowserOnline || !sheetSpreadsheetId) &&
      sheetAutoSyncState === 'SYNCING' &&
      !sheetPushInFlightRef.current
    ) {
      setSheetAutoSyncState('IDLE');
    }
  }, [autoPushSheets, isBrowserOnline, sheetSpreadsheetId, sheetAutoSyncState]);

  // Debounced Auto-Sync Otomatis: push operational mutations automatically to Google Spreadsheet
  useEffect(() => {
    if (
      sheetPushMutationSeq === 0 ||
      !authReady ||
      !currentUser ||
      !membership ||
      isScmOnly ||
      isReadOnlyViewer ||
      !sheetSpreadsheetId ||
      !autoPushSheets ||
      !isBrowserOnline
    ) {
      return;
    }

    let timerCancelled = false;
    const timer = setTimeout(async () => {
      if (timerCancelled || isUnmountedRef.current) return;
      if (sheetPushInFlightRef.current) {
        sheetPushQueuedRef.current = true;
        return;
      }

      const token = getCachedWorkspaceAccessToken();
      if (!appsScriptBridgeUrl && !token) {
        setHasSheetToken(false);
        setSheetAutoSyncState('NEEDS_AUTH');
        showToast(
          'Data tersimpan di Web. Klik "Aktifkan Auto-Sync Sheet" agar masuk ke Google Spreadsheet.'
        );
        return;
      }

      const snap = latestBoardSnapshotRef.current;
      if (!snap.currentUser) return;

      sheetPushInFlightRef.current = true;
      setSheetSyncErrorMsg(null);
      setSheetAutoSyncState('SYNCING');
      try {
        const result = await syncAllDataToSingleSpreadsheet({
          accessToken: token ?? undefined,
          appsScriptUrl: appsScriptBridgeUrl || undefined,
          appsScriptSecret: appsScriptBridgeSecret,
          spreadsheetId: sheetSpreadsheetId,
          masterUnits: snap.masterUnits,
          runningUnits: snap.runningUnits,
          bdRecords: snap.bdRecords,
          rfuHistory: snap.rfuHistory,
          hourlyOverrides: snap.hourlyOverrides,
          scmTrackingMap: snap.scmTrackingMap,
          auditLogs: snap.auditLogs,
          targetPaPct: snap.targetPaPct,
          activeShiftDate: snap.activeShiftDate,
        });
        if (isUnmountedRef.current) return;
        lastAutoPushedMutationMsRef.current = Math.max(
          lastAutoPushedMutationMsRef.current,
          snap.latestCloudMutationMs || Date.now()
        );
        await updateSheetSyncStatusCloud(
          workspaceId,
          {
            spreadsheetTitle: result.spreadsheetTitle,
            lastSyncedAt: new Date().toISOString(),
            lastRowSummary: result.lastRowSummary,
          },
          snap.currentUser
        ).catch(() => {
          // Non-blocking sync status update
        });
        if (!isUnmountedRef.current) {
          setSheetSyncErrorMsg(null);
          setSheetPullPreview(null);
          setSheetAutoSyncState('SYNCED');
        }
      } catch (err) {
        if (isUnmountedRef.current) return;
        if (
          !appsScriptBridgeUrl &&
          err instanceof SheetsApiError &&
          (err.status === 401 || err.status === 403)
        ) {
          setCachedWorkspaceAccessToken(null);
          setHasSheetToken(false);
          setSheetAutoSyncState('NEEDS_AUTH');
          const lowerMsg = err.message.toLowerCase();
          let uiMsg = `Sinkronisasi Google Sheets ditolak (${err.status}): ${err.message}`;
          if (lowerMsg.includes('scope') || lowerMsg.includes('insufficient')) {
            uiMsg =
              'Izin Google Sheets belum dicentang saat login. Klik "Aktifkan Auto-Sync Sheet" lalu centang semua izin Spreadsheet.';
          } else if (lowerMsg.includes('permission') || lowerMsg.includes('caller')) {
            uiMsg =
              'Akses ditolak Google Sheets (403): pastikan akun Google yang dipilih punya izin Editor pada Spreadsheet ini.';
          }
          setSheetSyncErrorMsg(uiMsg);
          showToast(uiMsg);
        } else {
          const errMsg =
            err instanceof Error
              ? err.message
              : 'Gagal menyinkronkan data ke Google Spreadsheet.';
          setSheetSyncErrorMsg(errMsg);
          setSheetAutoSyncState('ERROR');
          showToast(`Auto-Sync Sheet gagal: ${errMsg}`);
        }
      } finally {
        sheetPushInFlightRef.current = false;
        if (!isUnmountedRef.current && sheetPushQueuedRef.current) {
          sheetPushQueuedRef.current = false;
          triggerSheetAutoSync();
        }
      }
    }, 1500);

    return () => {
      timerCancelled = true;
      clearTimeout(timer);
    };
  }, [
    sheetPushMutationSeq,
    authReady,
    currentUser,
    membership,
    isScmOnly,
    isReadOnlyViewer,
    sheetSpreadsheetId,
    appsScriptBridgeUrl,
    appsScriptBridgeSecret,
    autoPushSheets,
    isBrowserOnline,
    workspaceId,
    showToast,
    triggerSheetAutoSync,
  ]);

  const handleQuickAuthorizeAutoSync = useCallback(async () => {
    try {
      await requestGoogleSheetsAccessToken();
      setHasSheetToken(true);
      setSheetSyncErrorMsg(null);
      setSheetAutoSyncState('IDLE');
      triggerSheetAutoSync();
      showToast('Google Sheets terhubung — auto-sync otomatis aktif & menyinkronkan data...');
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code ?? '')
          : '';
      const rawMsg = err instanceof Error ? err.message : '';
      const lower = rawMsg.toLowerCase();
      if (code === 'sheets/missing-scope') {
        const msg =
          rawMsg ||
          'Izin Google Sheets belum dicentang saat login. Klik ulang tombol lalu centang izin Google Sheets.';
        setSheetSyncErrorMsg(msg);
        showToast(msg);
      } else if (code === 'auth/popup-blocked') {
        showToast('Popup login Google diblokir browser. Izinkan popup atau buka aplikasi di tab baru.');
      } else if (lower.includes('access_denied')) {
        showToast(
          'Akses Google Sheets ditolak (access_denied). Gunakan "Mode Tanpa Login (Apps Script Bridge)" di menu Link Spreadsheet.'
        );
      } else if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        showToast(
          'Jendela login Google tertutup sebelum selesai. Buka di tab baru atau pakai Bridge di Link Spreadsheet.'
        );
      } else if (code === 'auth/unauthorized-domain') {
        showToast('Domain ini belum terdaftar di Authorized Domains Firebase Authentication.');
      } else {
        const msg = rawMsg
          ? `Gagal menghubungkan Google Sheets: ${rawMsg}`
          : 'Izin Google Sheets belum diberikan. Coba buka Link Spreadsheet untuk menghubungkan.';
        setSheetSyncErrorMsg(msg);
        showToast(msg);
      }
    }
  }, [triggerSheetAutoSync, showToast]);

  const partTrackCount = useMemo(
    () =>
      bdRecords.filter(
        (rec) =>
          rec.status === 'B1' ||
          getNonEmptyPartLines(rec).length > 0 ||
          Boolean(rec.partNote?.trim())
      ).length,
    [bdRecords]
  );

  const scmB1Count = useMemo(
    () => bdRecords.filter((rec) => rec.status === 'B1').length,
    [bdRecords]
  );

  const handleSaveScmUnit = useCallback(
    (bd: BreakdownRecord, lines: PartProcurementLine[], scmNote: string) => {
      if (!currentUser || isReadOnlyViewer) return;
      const actorName = sanitizeDisplayName(currentUser.displayName, currentUser.email);
      const nextRec: ScmPartTrackingRecord = {
        bdId: bd.id,
        unitCode: bd.unitCode,
        lines: lines.slice(0, 40).map((pl, idx) => cleanPartLineItem(pl, idx)),
        scmNote: scmNote.slice(0, 400),
        updatedAt: new Date().toISOString(),
        updatedByName: actorName,
      };

      setScmTrackingMap((prev) => ({ ...prev, [bd.id]: nextRec }));
      setOutboxPendingCount(recordOutboxUpsertScm(workspaceId, nextRec));

      const prevTimer = scmSaveDebounceRef.current.get(bd.id);
      if (prevTimer) clearTimeout(prevTimer);
      const timer = setTimeout(() => {
        scmSaveDebounceRef.current.delete(bd.id);
        void runCloudTask(
          () => upsertScmTrackingRecordCloud(workspaceId, nextRec, currentUser),
          `SCM ${bd.unitCode}`
        ).then((ok) => {
          if (ok) {
            setOutboxPendingCount(ackOutboxUpsertScm(workspaceId, bd.id, nextRec.updatedAt));
          }
        });
        triggerSheetAutoSync();
      }, 350);
      scmSaveDebounceRef.current.set(bd.id, timer);

      const filledCount = nextRec.lines.filter(
        (l) =>
          Boolean(l.item?.trim()) ||
          Boolean(l.mr.trim()) ||
          Boolean(l.prPo.trim()) ||
          Boolean(l.status.trim()) ||
          Boolean(l.vendor?.trim()) ||
          Boolean(l.eta?.trim())
      ).length;
      logAuditDebounced(`scm-track-${bd.id}`, {
        actionType: 'UPDATE_PART',
        unitCode: bd.unitCode,
        summary: `SCM update tracking part B1 (${filledCount} baris item/MR)`,
      });
    },
    [currentUser, isReadOnlyViewer, workspaceId, runCloudTask, logAuditDebounced, triggerSheetAutoSync]
  );

  const handleAddBd = (payload: {
    unitCode: string;
    hm?: string;
    km?: string;
    jamBd: string;
    lokasi: string;
    mrNumbers: string[];
    prNumber?: string;
    poNumber?: string;
    partName?: string;
    partStatus?: PartStatus;
    keterangan: string;
    komponen?: string;
    subKomponen?: string;
    detailSubKomponen?: string;
    activityPerbaikan?: string;
    status: BdStatus;
    picMekanik?: string;
    etr?: string;
    etrNote?: string;
  }): { ok: boolean; message?: string } => {
    if (!currentUser) return { ok: false, message: 'Sesi login tidak aktif.' };
    if (isReadOnlyViewer) {
      return { ok: false, message: 'Akun Pengunjung hanya memiliki akses lihat (read-only).' };
    }

    const normalizedCode = payload.unitCode.trim().toUpperCase().replace(/\s+/g, ' ');
    if (!normalizedCode) {
      return { ok: false, message: 'Masukkan atau pilih kode unit terlebih dahulu.' };
    }

    if (bdUnitCodesSet.has(normalizedCode)) {
      return {
        ok: false,
        message: `Unit ${normalizedCode} sudah berada di daftar Unit BD.`,
      };
    }

    const matchedMaster = masterUnits.find(
      (u) => u.code.trim().toUpperCase() === normalizedCode
    );

    if (!matchedMaster) {
      return {
        ok: false,
        message: `Unit "${normalizedCode}" tidak ditemukan di daftar Unit Running. Tambahkan unit terlebih dahulu jika unit baru.`,
      };
    }

    const nowIso = new Date().toISOString();
    const nextPartStatus = normalizePartStatus(payload.partStatus);
    const startsWaiting = isActivelyWaitingPart(payload.status, nextPartStatus);
    const cleanMrs = normalizeMrList(payload.mrNumbers);
    const cleanPr = (payload.prNumber ?? '').trim().toUpperCase();
    const cleanPo = (payload.poNumber ?? '').trim().toUpperCase();
    const cleanItem = (payload.partName ?? '').trim();
    const statusLabel = nextPartStatus ? PART_STATUS_LABELS[nextPartStatus] ?? '' : '';
    const prPoStr = formatPrPoDisplay(cleanPr, cleanPo);

    const initialPartLines: PartProcurementLine[] =
      cleanMrs.length > 0
        ? cleanMrs.map((mr, idx) => ({
            id: `pl-${Date.now()}-${idx}`,
            item: idx === 0 ? cleanItem : '',
            mr,
            prPo: idx === 0 ? prPoStr : '',
            status: idx === 0 ? statusLabel : '',
          }))
        : cleanItem || prPoStr || statusLabel
        ? [
            {
              id: `pl-${Date.now()}-0`,
              item: cleanItem,
              mr: '',
              prPo: prPoStr,
              status: statusLabel,
            },
          ]
        : [];

    const newRecord: BreakdownRecord = {
      id: `bd-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      unitCode: matchedMaster.code,
      fleetGroup: matchedMaster.fleetGroup,
      hm: (payload.hm ?? '').trim(),
      km: (payload.km ?? '').trim(),
      jamBd: payload.jamBd || getCurrentTimeHHMM(),
      tanggalBd: getCurrentDateYYYYMMDD(),
      lokasi: payload.lokasi.trim(),
      mrNumbers: cleanMrs,
      prNumber: cleanPr,
      poNumber: cleanPo,
      partName: cleanItem,
      partLines: initialPartLines,
      keterangan: payload.keterangan.trim(),
      komponen: (payload.komponen ?? '').trim(),
      subKomponen: (payload.subKomponen ?? '').trim(),
      detailSubKomponen: (payload.detailSubKomponen ?? '').trim(),
      activityPerbaikan: (payload.activityPerbaikan ?? '').trim(),
      status: payload.status,
      picMekanik: (payload.picMekanik ?? '').trim(),
      etr: (payload.etr ?? '').trim(),
      etrNote: (payload.etrNote ?? '').trim(),
      partStatus: nextPartStatus,
      partNote: '',
      waitingPartStartedAt: startsWaiting ? nowIso : '',
      waitingPartAccumulatedMinutes: 0,
      updatedAt: nowIso,
    };

    setBdRecords((prev) => [newRecord, ...prev]);
    setOutboxPendingCount(recordOutboxUpsertBd(workspaceId, newRecord));
    void runCloudTask(
      () => upsertBdRecordCloud(workspaceId, newRecord, currentUser),
      `Input BD ${matchedMaster.code}`
    ).then((ok) => {
      if (ok) {
        setOutboxPendingCount(
          ackOutboxUpsertBd(workspaceId, newRecord.id, newRecord.updatedAt)
        );
      }
    });
    triggerSheetAutoSync();
    logAudit({
      actionType: 'INPUT_BD',
      unitCode: matchedMaster.code,
      summary: `Input BD (${payload.status})${newRecord.lokasi ? ` di ${newRecord.lokasi}` : ''}${newRecord.keterangan ? `: ${newRecord.keterangan}` : ''}`,
    });
    showToast(`${matchedMaster.code} dipindahkan dari Unit Running ke Unit BD.`);
    return { ok: true };
  };

  const handleUpdateBd = (
    id: string,
    patch: Partial<
      Pick<
        BreakdownRecord,
        | 'hm'
        | 'km'
        | 'jamBd'
        | 'lokasi'
        | 'mrNumbers'
        | 'prNumber'
        | 'poNumber'
        | 'partName'
        | 'partLines'
        | 'keterangan'
        | 'komponen'
        | 'subKomponen'
        | 'detailSubKomponen'
        | 'activityPerbaikan'
        | 'status'
        | 'picMekanik'
        | 'etr'
        | 'etrNote'
        | 'partStatus'
        | 'partNote'
      >
    >
  ) => {
    if (!currentUser || isReadOnlyViewer) return;
    const existing =
      pendingBdRecordsRef.current.get(id) ?? bdRecords.find((r) => r.id === id);
    if (!existing) return;

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();

    const nextStatus = patch.status ?? existing.status;
    const nextPartStatus =
      patch.partStatus !== undefined
        ? normalizePartStatus(patch.partStatus)
        : existing.partStatus;

    const wasWaiting = Boolean((existing.waitingPartStartedAt ?? '').trim());
    const willWait = isActivelyWaitingPart(nextStatus, nextPartStatus);

    let nextStartedAt = existing.waitingPartStartedAt ?? '';
    let nextAccumulated = existing.waitingPartAccumulatedMinutes ?? 0;

    if (!wasWaiting && willWait) {
      nextStartedAt = nowIso;
    } else if (wasWaiting && !willWait) {
      const startedMs = Date.parse(existing.waitingPartStartedAt ?? '');
      if (Number.isFinite(startedMs) && nowMs > startedMs) {
        nextAccumulated += Math.floor((nowMs - startedMs) / 60000);
      }
      nextStartedAt = '';
    }

    let nextPartLines = existing.partLines;
    let nextMrNumbers =
      patch.mrNumbers !== undefined
        ? normalizeMrList(patch.mrNumbers)
        : existing.mrNumbers;
    let nextPrNumber =
      patch.prNumber !== undefined
        ? patch.prNumber.toUpperCase()
        : existing.prNumber ?? '';
    let nextPoNumber =
      patch.poNumber !== undefined
        ? patch.poNumber.toUpperCase()
        : existing.poNumber ?? '';
    let nextPartName =
      patch.partName !== undefined ? patch.partName : existing.partName ?? '';

    if (patch.partLines !== undefined) {
      const cleanedLines = patch.partLines
        .slice(0, 40)
        .map((pl, idx) => cleanPartLineItem(pl, idx));
      nextPartLines = cleanedLines;
      const derived = deriveLegacyFieldsFromPartLines(cleanedLines);
      nextMrNumbers = derived.mrNumbers;
      nextPrNumber = derived.prNumber;
      nextPoNumber = derived.poNumber;
      nextPartName = derived.partName;
    } else if (
      patch.mrNumbers !== undefined ||
      patch.prNumber !== undefined ||
      patch.poNumber !== undefined ||
      patch.partName !== undefined ||
      patch.partStatus !== undefined
    ) {
      const currentEffective = getEffectivePartLines(existing);
      if (currentEffective.length <= 1) {
        const prPoMerged = formatPrPoDisplay(nextPrNumber, nextPoNumber);
        const statusMerged =
          patch.partStatus !== undefined
            ? nextPartStatus
              ? PART_STATUS_LABELS[nextPartStatus] ?? ''
              : ''
            : currentEffective[0]?.status ??
              (nextPartStatus ? PART_STATUS_LABELS[nextPartStatus] ?? '' : '');
        const mrMerged = nextMrNumbers[0] ?? '';
        if (nextPartName.trim() || mrMerged || prPoMerged || statusMerged) {
          nextPartLines = [
            {
              id: currentEffective[0]?.id || `pl-${nowMs}-0`,
              item: nextPartName.trim(),
              mr: mrMerged,
              prPo: prPoMerged,
              status: statusMerged,
            },
          ];
        } else {
          nextPartLines = [];
        }
      }
    }

    const updated: BreakdownRecord = {
      ...existing,
      ...patch,
      hm: patch.hm !== undefined ? patch.hm.trim() : existing.hm ?? '',
      km: patch.km !== undefined ? patch.km.trim() : existing.km ?? '',
      komponen:
        patch.komponen !== undefined ? patch.komponen.trim() : existing.komponen ?? '',
      subKomponen:
        patch.subKomponen !== undefined
          ? patch.subKomponen.trim()
          : existing.subKomponen ?? '',
      detailSubKomponen:
        patch.detailSubKomponen !== undefined
          ? patch.detailSubKomponen.trim()
          : existing.detailSubKomponen ?? '',
      activityPerbaikan:
        patch.activityPerbaikan !== undefined
          ? patch.activityPerbaikan.trim()
          : existing.activityPerbaikan ?? '',
      mrNumbers: nextMrNumbers,
      prNumber: nextPrNumber,
      poNumber: nextPoNumber,
      partName: nextPartName,
      partLines: nextPartLines,
      partStatus: nextPartStatus,
      waitingPartStartedAt: nextStartedAt,
      waitingPartAccumulatedMinutes: nextAccumulated,
      updatedAt: nowIso,
    };

    pendingBdRecordsRef.current.set(id, updated);
    setOutboxPendingCount(recordOutboxUpsertBd(workspaceId, updated));
    setBdRecords((prev) => prev.map((rec) => (rec.id === id ? updated : rec)));

    const isDiscreteUpdate =
      patch.status !== undefined ||
      patch.partStatus !== undefined ||
      patch.partLines !== undefined ||
      patch.mrNumbers !== undefined ||
      patch.jamBd !== undefined ||
      patch.etr !== undefined;

    const prevTimer = bdSaveTimersRef.current.get(id);
    if (prevTimer) {
      clearTimeout(prevTimer);
      bdSaveTimersRef.current.delete(id);
    }

    if (isDiscreteUpdate) {
      void flushBdRecordById(id);
    } else {
      const timer = setTimeout(() => {
        void flushBdRecordById(id);
      }, 350);
      bdSaveTimersRef.current.set(id, timer);
    }

    triggerSheetAutoSync();

    if (patch.status !== undefined && patch.status !== existing.status) {
      logAudit({
        actionType: 'UPDATE_BD',
        unitCode: existing.unitCode,
        summary: `Ubah status BD dari ${existing.status} ke ${patch.status}`,
      });
    } else if (patch.partLines !== undefined) {
      const activeCount = patch.partLines.filter(
        (l) => l.item?.trim() || l.mr.trim() || l.prPo.trim() || l.status.trim()
      ).length;
      logAuditDebounced(`bd-partlines-${id}`, {
        actionType: 'UPDATE_PART',
        unitCode: existing.unitCode,
        summary: `Update daftar Item / MR / PR-PO / Status (${activeCount} baris)`,
      });
    } else if (patch.partStatus !== undefined && patch.partStatus !== (existing.partStatus ?? '')) {
      const lbl = PART_STATUS_LABELS[updated.partStatus ?? ''] || 'Belum Diatur';
      logAudit({
        actionType: 'UPDATE_PART',
        unitCode: existing.unitCode,
        summary: `Update status sparepart: ${lbl}`,
      });
    } else if (patch.mrNumbers !== undefined) {
      logAudit({
        actionType: 'UPDATE_PART',
        unitCode: existing.unitCode,
        summary: `Update nomor MR: ${formatMrNumbers(updated.mrNumbers, 'Kosong')}`,
      });
    } else if (patch.prNumber !== undefined && patch.prNumber !== (existing.prNumber ?? '')) {
      logAuditDebounced(`bd-pr-${id}`, {
        actionType: 'UPDATE_PART',
        unitCode: existing.unitCode,
        summary: `Update nomor PR: ${patch.prNumber.trim().toUpperCase() || 'kosong'}`,
      });
    } else if (patch.poNumber !== undefined && patch.poNumber !== (existing.poNumber ?? '')) {
      logAuditDebounced(`bd-po-${id}`, {
        actionType: 'UPDATE_PART',
        unitCode: existing.unitCode,
        summary: `Update nomor PO: ${patch.poNumber.trim().toUpperCase() || 'kosong'}`,
      });
    } else if (patch.partName !== undefined && patch.partName !== (existing.partName ?? '')) {
      logAuditDebounced(`bd-partname-${id}`, {
        actionType: 'UPDATE_PART',
        unitCode: existing.unitCode,
        summary: `Update nama part utama: ${patch.partName.trim() || 'kosong'}`,
      });
    } else if (patch.jamBd !== undefined && patch.jamBd !== existing.jamBd) {
      logAuditDebounced(`bd-jam-${id}`, {
        actionType: 'UPDATE_BD',
        unitCode: existing.unitCode,
        summary: `Koreksi jam BD menjadi ${patch.jamBd}`,
      });
    } else if (patch.etr !== undefined && patch.etr !== (existing.etr ?? '')) {
      logAuditDebounced(`bd-etr-${id}`, {
        actionType: 'UPDATE_BD',
        unitCode: existing.unitCode,
        summary: `Update ETR menjadi ${patch.etr || 'kosong'}`,
      });
    } else if (patch.etrNote !== undefined && patch.etrNote !== (existing.etrNote ?? '')) {
      logAuditDebounced(`bd-etrnote-${id}`, {
        actionType: 'UPDATE_BD',
        unitCode: existing.unitCode,
        summary: `Update ket. estimasi ready: ${patch.etrNote.trim() || 'kosong'}`,
      });
    } else if (patch.partNote !== undefined) {
      logAuditDebounced(`bd-partnote-${id}`, {
        actionType: 'UPDATE_PART',
        unitCode: existing.unitCode,
        summary: `Update catatan part: ${patch.partNote.trim() || 'kosong'}`,
      });
    } else if (
      patch.hm !== undefined ||
      patch.km !== undefined ||
      patch.komponen !== undefined ||
      patch.subKomponen !== undefined ||
      patch.detailSubKomponen !== undefined ||
      patch.activityPerbaikan !== undefined ||
      patch.keterangan !== undefined ||
      patch.lokasi !== undefined ||
      patch.picMekanik !== undefined
    ) {
      const parts: string[] = [];
      if (patch.hm !== undefined) parts.push(`HM "${patch.hm.trim() || '-'}"`);
      if (patch.km !== undefined) parts.push(`KM "${patch.km.trim() || '-'}"`);
      if (patch.lokasi !== undefined) parts.push(`posisi "${patch.lokasi.trim() || '-'}"`);
      if (patch.picMekanik !== undefined) parts.push(`PIC "${patch.picMekanik.trim() || '-'}"`);
      if (patch.keterangan !== undefined) parts.push(`keterangan`);
      if (patch.komponen !== undefined || patch.subKomponen !== undefined || patch.detailSubKomponen !== undefined) {
        parts.push(`komponen`);
      }
      if (patch.activityPerbaikan !== undefined) parts.push(`activity perbaikan`);
      logAuditDebounced(`bd-text-${id}`, {
        actionType: 'UPDATE_BD',
        unitCode: existing.unitCode,
        summary: `Memperbarui ${parts.join(', ')}`,
      });
    }
  };

  const handleRequestMarkRfu = (id: string) => {
    if (!currentUser || isReadOnlyViewer) return;
    if (!bdRecords.some((r) => r.id === id)) return;
    setMarkRfuRecordId(id);
  };

  const handleConfirmMarkRfu = (id: string, payload: MarkRfuConfirmPayload) => {
    if (!currentUser || isReadOnlyViewer) return;
    const target = bdRecords.find((r) => r.id === id);
    if (!target) return;

    const nowMs = Date.now();
    const split = computeBdTimeSplit(target, nowMs);

    const historyEntry: RfuHistoryRecord = {
      id: `rfu-${nowMs}-${Math.random().toString(36).slice(2, 6)}`,
      unitCode: target.unitCode,
      fleetGroup: target.fleetGroup,
      hm: payload.hm.trim(),
      km: payload.km.trim(),
      jamBd: target.jamBd,
      tanggalBd: target.tanggalBd,
      jamRfu: payload.jamRfu || getCurrentTimeHHMM(),
      tanggalRfu: payload.tanggalRfu || getCurrentDateYYYYMMDD(),
      lokasi: payload.lokasi.trim(),
      mrNumbers: normalizeMrList(target.mrNumbers),
      prNumber: (target.prNumber ?? '').trim().toUpperCase(),
      poNumber: (target.poNumber ?? '').trim().toUpperCase(),
      partName: (target.partName ?? '').trim(),
      partLines: getNonEmptyPartLines(target),
      keterangan: payload.keterangan.trim(),
      komponen: payload.komponen.trim(),
      subKomponen: payload.subKomponen.trim(),
      detailSubKomponen: payload.detailSubKomponen.trim(),
      activityPerbaikan: payload.activityPerbaikan.trim(),
      lastStatus: payload.lastStatus,
      picMekanik: payload.picMekanik.trim(),
      etr: payload.etr.trim(),
      etrNote: target.etrNote ?? '',
      partStatus: normalizePartStatus(target.partStatus),
      waitingPartMinutes: split.waitingPartMinutes,
    };

    const targetCodeUpper = target.unitCode.trim().toUpperCase();
    const matchingBdIds = Array.from(
      new Set([
        ...bdRecords
          .filter((r) => r.id === id || r.unitCode.trim().toUpperCase() === targetCodeUpper)
          .map((r) => r.id),
        ...(rawBdIdsByUnitRef.current[targetCodeUpper] ?? []),
      ])
    );

    for (const bdId of matchingBdIds) {
      const pendingTimer = bdSaveTimersRef.current.get(bdId);
      if (pendingTimer) {
        clearTimeout(pendingTimer);
        bdSaveTimersRef.current.delete(bdId);
      }
      pendingBdRecordsRef.current.delete(bdId);
    }

    setBdRecords((prev) =>
      prev.filter(
        (r) => r.id !== id && r.unitCode.trim().toUpperCase() !== targetCodeUpper
      )
    );
    setScmTrackingMap((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const bdId of matchingBdIds) {
        if (bdId in next) {
          delete next[bdId];
          changed = true;
        }
      }
      return changed ? next : prev;
    });
    const { byShard: rfuPatchByShard } = planRfuShardAssignments(
      [historyEntry],
      boardMeta.rfuMonths,
      { existingByMonth: rfuByMonth, shardById: rfuShardById }
    );
    setRfuByMonth((prev) => {
      const next = { ...prev };
      for (const [shardKey, shardPatch] of rfuPatchByShard.entries()) {
        next[shardKey] = { ...(next[shardKey] ?? {}), ...shardPatch };
      }
      return next;
    });

    const markSavedAtMs = Date.now();
    recordOutboxDeleteBd(workspaceId, matchingBdIds, target.unitCode);
    setOutboxPendingCount(
      recordOutboxUpsertRfu(workspaceId, historyEntry, boardMeta.rfuMonths)
    );

    void runCloudTask(
      () =>
        Promise.all([
          deleteBdRecordsCloud(workspaceId, matchingBdIds, currentUser),
          ...matchingBdIds.map((bdId) =>
            deleteScmTrackingRecordCloud(workspaceId, bdId, currentUser)
          ),
          upsertRfuRecordsCloud(
            workspaceId,
            [historyEntry],
            boardMeta.rfuMonths,
            currentUser,
            { existingByMonth: rfuByMonth, shardById: rfuShardById }
          ),
        ]),
      `Tandai RFU ${target.unitCode}`
    ).then((ok) => {
      if (ok) {
        ackOutboxDeleteBd(workspaceId, target.unitCode, markSavedAtMs + 100);
        ackOutboxUpsertRfu(workspaceId, historyEntry.id, markSavedAtMs + 100);
        setOutboxPendingCount(countOfflineOutboxItems(readOfflineOutbox(workspaceId)));
      }
    });
    triggerSheetAutoSync();
    logAudit({
      actionType: 'MARK_RFU',
      unitCode: target.unitCode,
      summary: `Unit dinyatakan RFU pada ${historyEntry.jamRfu} (status terakhir ${historyEntry.lastStatus})`,
    });
    showToast(`${target.unitCode} selesai (RFU) dan dikembalikan ke Unit Running.`);
  };

  const handleCancelBd = (id: string) => {
    if (!currentUser || isReadOnlyViewer) return;
    const target = bdRecords.find((r) => r.id === id);
    if (!target) return;

    const targetCodeUpper = target.unitCode.trim().toUpperCase();
    const matchingBdIds = Array.from(
      new Set([
        ...bdRecords
          .filter((r) => r.id === id || r.unitCode.trim().toUpperCase() === targetCodeUpper)
          .map((r) => r.id),
        ...(rawBdIdsByUnitRef.current[targetCodeUpper] ?? []),
      ])
    );

    for (const bdId of matchingBdIds) {
      const pendingTimer = bdSaveTimersRef.current.get(bdId);
      if (pendingTimer) {
        clearTimeout(pendingTimer);
        bdSaveTimersRef.current.delete(bdId);
      }
      pendingBdRecordsRef.current.delete(bdId);
    }

    setBdRecords((prev) =>
      prev.filter(
        (r) => r.id !== id && r.unitCode.trim().toUpperCase() !== targetCodeUpper
      )
    );
    setScmTrackingMap((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const bdId of matchingBdIds) {
        if (bdId in next) {
          delete next[bdId];
          changed = true;
        }
      }
      return changed ? next : prev;
    });
    const cancelSavedAtMs = Date.now();
    setOutboxPendingCount(
      recordOutboxDeleteBd(workspaceId, matchingBdIds, target.unitCode)
    );
    void runCloudTask(
      () =>
        Promise.all([
          deleteBdRecordsCloud(workspaceId, matchingBdIds, currentUser),
          ...matchingBdIds.map((bdId) =>
            deleteScmTrackingRecordCloud(workspaceId, bdId, currentUser)
          ),
        ]),
      `Batal BD ${target.unitCode}`
    ).then((ok) => {
      if (ok) {
        setOutboxPendingCount(
          ackOutboxDeleteBd(workspaceId, target.unitCode, cancelSavedAtMs + 100)
        );
      }
    });
    triggerSheetAutoSync();
    logAudit({
      actionType: 'CANCEL_BD',
      unitCode: target.unitCode,
      summary: `Membatalkan status BD (kembali Running)`,
    });
    showToast(`${target.unitCode} dibatalkan dari BD dan kembali ke Unit Running.`);
  };

  const handleAddNewUnit = (rawCode: string): { ok: boolean; message?: string } => {
    if (!currentUser) return { ok: false, message: 'Sesi login tidak aktif.' };
    if (!isOwnerOrAdmin) {
      return { ok: false, message: 'Penambahan master unit khusus Admin.' };
    }

    const code = rawCode.trim().toUpperCase().replace(/\s+/g, ' ');
    if (!code) {
      return { ok: false, message: 'Kode unit tidak boleh kosong.' };
    }
    const exists = masterUnits.some((u) => u.code.toUpperCase() === code);
    if (exists) {
      return { ok: false, message: `Unit ${code} sudah terdaftar di armada.` };
    }

    const nextIndex =
      masterUnits.length > 0
        ? Math.max(...masterUnits.map((u) => u.orderIndex)) + 1
        : 1;

    const newUnit: FleetUnit = {
      id: `unit-${Date.now()}`,
      code,
      fleetGroup: detectFleetGroup(code),
      orderIndex: nextIndex,
    };

    setMasterUnits((prev) => [...prev, newUnit]);
    runCloudTask(upsertFleetUnitsCloud(workspaceId, [newUnit], currentUser));
    triggerSheetAutoSync();
    logAudit({
      actionType: 'FLEET_MASTER',
      unitCode: code,
      summary: `Menambah unit baru ke populasi master armada`,
    });
    showToast(`Unit ${code} ditambahkan ke Unit Running (No. ${runningUnits.length + 1}).`);
    return { ok: true };
  };

  const handleImportPopulation = (
    codes: string[],
    mode: 'append' | 'replace'
  ): { ok: boolean; added: number; total: number; message?: string } => {
    if (!currentUser) {
      return { ok: false, added: 0, total: masterUnits.length, message: 'Sesi login tidak aktif.' };
    }
    if (!isOwnerOrAdmin) {
      return { ok: false, added: 0, total: masterUnits.length, message: 'Kelola populasi unit khusus Admin.' };
    }
    if (codes.length === 0) {
      return { ok: false, added: 0, total: masterUnits.length, message: 'Daftar unit kosong.' };
    }

    if (mode === 'replace') {
      const nextUnits: FleetUnit[] = codes.map((code, idx) => ({
        id: `unit-${Date.now()}-${idx + 1}`,
        code,
        fleetGroup: detectFleetGroup(code),
        orderIndex: idx + 1,
      }));
      const nextCodeSet = new Set(nextUnits.map((u) => u.code.toUpperCase()));
      const filteredBd = bdRecords.filter((b) =>
        nextCodeSet.has(b.unitCode.trim().toUpperCase())
      );
      setMasterUnits(nextUnits);
      setBdRecords(filteredBd);

      runCloudTask(
        Promise.all([
          saveFleetUnitsReplace(workspaceId, nextUnits, currentUser),
          filteredBd.length !== bdRecords.length
            ? replaceActiveBdCloud(workspaceId, filteredBd, currentUser)
            : Promise.resolve(),
        ])
      );
      triggerSheetAutoSync();
      logAudit({
        actionType: 'FLEET_MASTER',
        summary: `Mengganti populasi armada menjadi ${nextUnits.length} unit`,
      });
      showToast(`Populasi unit diperbarui: ${nextUnits.length} unit terdaftar.`);
      return { ok: true, added: nextUnits.length, total: nextUnits.length };
    }

    const existingSet = new Set(masterUnits.map((u) => u.code.trim().toUpperCase()));
    const newCodes = codes.filter((c) => !existingSet.has(c.toUpperCase()));
    if (newCodes.length === 0) {
      return {
        ok: false,
        added: 0,
        total: masterUnits.length,
        message: 'Semua kode unit dari file/input sudah ada di populasi saat ini.',
      };
    }

    const startIdx =
      masterUnits.length > 0
        ? Math.max(...masterUnits.map((u) => u.orderIndex)) + 1
        : 1;

    const addedUnits: FleetUnit[] = newCodes.map((code, idx) => ({
      id: `unit-${Date.now()}-${idx + 1}`,
      code,
      fleetGroup: detectFleetGroup(code),
      orderIndex: startIdx + idx,
    }));

    const totalAfter = masterUnits.length + addedUnits.length;
    setMasterUnits((prev) => [...prev, ...addedUnits]);
    runCloudTask(upsertFleetUnitsCloud(workspaceId, addedUnits, currentUser));
    triggerSheetAutoSync();
    logAudit({
      actionType: 'FLEET_MASTER',
      summary: `Menambah ${addedUnits.length} unit baru ke populasi armada (Total ${totalAfter})`,
    });
    showToast(`${addedUnits.length} unit baru ditambahkan ke populasi (Total ${totalAfter}).`);
    return { ok: true, added: addedUnits.length, total: totalAfter };
  };

  const handleUpdateMasterUnitCode = (
    unitId: string,
    rawNewCode: string
  ): { ok: boolean; message?: string } => {
    if (!currentUser) return { ok: false, message: 'Sesi login tidak aktif.' };
    if (!isOwnerOrAdmin) return { ok: false, message: 'Ubah kode unit khusus Admin.' };

    const newCode = rawNewCode.trim().toUpperCase().replace(/\s+/g, ' ');
    if (!newCode) {
      return { ok: false, message: 'Kode unit tidak boleh kosong.' };
    }

    const target = masterUnits.find((u) => u.id === unitId);
    if (!target) {
      return { ok: false, message: 'Unit tidak ditemukan.' };
    }

    const duplicate = masterUnits.some(
      (u) => u.id !== unitId && u.code.trim().toUpperCase() === newCode
    );
    if (duplicate) {
      return { ok: false, message: `Kode unit ${newCode} sudah digunakan unit lain.` };
    }

    const oldCodeUpper = target.code.trim().toUpperCase();
    const newGroup = detectFleetGroup(newCode);
    const updatedUnit: FleetUnit = { ...target, code: newCode, fleetGroup: newGroup };

    const affectedBd: BreakdownRecord[] = [];
    const nextBd = bdRecords.map((rec) => {
      if (rec.unitCode.trim().toUpperCase() === oldCodeUpper) {
        const patched = { ...rec, unitCode: newCode, fleetGroup: newGroup };
        affectedBd.push(patched);
        return patched;
      }
      return rec;
    });

    setMasterUnits((prev) => prev.map((u) => (u.id === unitId ? updatedUnit : u)));
    setBdRecords(nextBd);

    runCloudTask(
      Promise.all([
        upsertFleetUnitsCloud(workspaceId, [updatedUnit], currentUser),
        affectedBd.length > 0
          ? upsertManyBdRecordsCloud(workspaceId, affectedBd, currentUser)
          : Promise.resolve(),
      ])
    );
    triggerSheetAutoSync();

    logAudit({
      actionType: 'FLEET_MASTER',
      unitCode: newCode,
      summary: `Mengubah kode unit master dari ${target.code} menjadi ${newCode}`,
    });
    showToast(`Kode unit ${target.code} diubah menjadi ${newCode}.`);
    return { ok: true };
  };

  const handleDeleteMasterUnit = (unitId: string) => {
    if (!currentUser || !isOwnerOrAdmin) return;
    const target = masterUnits.find((u) => u.id === unitId);
    if (!target) return;
    const codeUpper = target.code.trim().toUpperCase();
    const removedBds = bdRecords.filter(
      (rec) => rec.unitCode.trim().toUpperCase() === codeUpper
    );

    setMasterUnits((prev) => prev.filter((u) => u.id !== unitId));
    setBdRecords((prev) =>
      prev.filter((rec) => rec.unitCode.trim().toUpperCase() !== codeUpper)
    );

    runCloudTask(
      Promise.all([
        deleteFleetUnitCloud(workspaceId, unitId, currentUser),
        ...removedBds.map((rec) => deleteBdRecordCloud(workspaceId, rec.id, currentUser)),
      ])
    );
    triggerSheetAutoSync();
    logAudit({
      actionType: 'FLEET_MASTER',
      unitCode: target.code,
      summary: `Menghapus unit dari populasi master armada`,
    });
    showToast(`Unit ${target.code} dihapus dari populasi armada.`);
  };

  const handleResetDefaultPopulation = () => {
    if (!currentUser || !isOwnerOrAdmin) return;
    const defaultSet = new Set(INITIAL_FLEET_UNITS.map((u) => u.code.toUpperCase()));
    const filteredBd = bdRecords.filter((rec) =>
      defaultSet.has(rec.unitCode.trim().toUpperCase())
    );
    setMasterUnits(INITIAL_FLEET_UNITS);
    setBdRecords(filteredBd);

    runCloudTask(
      Promise.all([
        saveFleetUnitsReplace(workspaceId, INITIAL_FLEET_UNITS, currentUser),
        filteredBd.length !== bdRecords.length
          ? replaceActiveBdCloud(workspaceId, filteredBd, currentUser)
          : Promise.resolve(),
      ])
    );
    triggerSheetAutoSync();
    logAudit({
      actionType: 'FLEET_MASTER',
      summary: `Mengembalikan populasi armada ke ${INITIAL_FLEET_UNITS.length} unit standar awal`,
    });
    showToast('Populasi armada dikembalikan ke 75 unit awal.');
  };

  const handleCopyWaReport = async (
    opts?: {
      includeReadyUnits?: boolean;
      includePicEtr?: boolean;
      includeHourlyRfu?: boolean;
      rfuStartTime?: string;
      rfuEndTime?: string;
    }
  ) => {
    const isPlainOpts =
      typeof opts === 'object' && opts !== null && !('nativeEvent' in opts);
    const includeReadyUnits = isPlainOpts ? opts.includeReadyUnits ?? true : true;
    const includePicEtr = isPlainOpts ? opts.includePicEtr ?? true : true;
    const includeHourlyRfu = isPlainOpts ? opts.includeHourlyRfu ?? false : false;
    const report = buildWhatsappReport(runningUnits, bdRecords, masterUnits.length, {
      includeReadyUnits,
      includePicEtr,
      includeHourlyRfu,
      rfuHistory,
      rfuStartTime: isPlainOpts ? opts.rfuStartTime : undefined,
      rfuEndTime: isPlainOpts ? opts.rfuEndTime : undefined,
      shiftDate,
    });
    try {
      await navigator.clipboard.writeText(report);
      setCopiedWa(true);
      setTimeout(() => setCopiedWa(false), 2200);
    } catch {
      showToast('Gagal menyalin otomatis. Buka tab Area Dashboard BD untuk menyalin manual.');
    }
  };

  const handleSetHourlyOverride = (slot: {
    shiftDate: string;
    slotIndex: number;
    totalPopulasi: number;
    bdCount: number;
  }) => {
    if (!currentUser || isReadOnlyViewer) return;
    const key = `${slot.shiftDate}__${slot.slotIndex}`;
    const override: HourlySlotOverride = {
      key,
      shiftDate: slot.shiftDate,
      slotIndex: slot.slotIndex,
      totalPopulasi: slot.totalPopulasi,
      bdCount: slot.bdCount,
      updatedAt: new Date().toISOString(),
    };
    const mKey = getMonthKeyFromDate(slot.shiftDate);
    setHourlyByMonth((prev) => ({
      ...prev,
      [mKey]: { ...(prev[mKey] ?? {}), [key]: override },
    }));
    setOutboxPendingCount(
      recordOutboxSetHourly(workspaceId, override, boardMeta.hourlyMonths)
    );
    void runCloudTask(
      () => setHourlyOverrideCloud(workspaceId, override, boardMeta.hourlyMonths, currentUser),
      'Koreksi PA Per Jam'
    ).then((ok) => {
      if (ok) {
        setOutboxPendingCount(ackOutboxSetHourly(workspaceId, key, override.updatedAt));
      }
    });
    triggerSheetAutoSync();
    logAuditDebounced(`hourly-${key}`, {
      actionType: 'HOURLY_OVERRIDE',
      summary: `Koreksi PA slot #${slot.slotIndex + 1} (${slot.shiftDate}): Pop ${slot.totalPopulasi}, BD ${slot.bdCount}`,
    });
  };

  const handleClearHourlyOverride = (key: string) => {
    if (!currentUser || isReadOnlyViewer) return;
    const shiftDatePart = key.split('__')[0] ?? '';
    const mKey = getMonthKeyFromDate(shiftDatePart);
    setHourlyByMonth((prev) => {
      const monthMap = { ...(prev[mKey] ?? {}) };
      delete monthMap[key];
      return { ...prev, [mKey]: monthMap };
    });
    const clearSavedAtMs = Date.now();
    setOutboxPendingCount(recordOutboxClearHourly(workspaceId, key));
    void runCloudTask(
      () => clearHourlyOverrideCloud(workspaceId, key, currentUser),
      'Reset PA Per Jam'
    ).then((ok) => {
      if (ok) {
        setOutboxPendingCount(ackOutboxClearHourly(workspaceId, key, clearSavedAtMs + 100));
      }
    });
    triggerSheetAutoSync();
    logAudit({
      actionType: 'HOURLY_OVERRIDE',
      summary: `Reset koreksi manual PA jam (${key.replace('__', ' slot #')}) ke hitungan otomatis`,
    });
  };

  const handleUpdateTargetPa = (nextTarget: number) => {
    if (!currentUser || !isOwnerOrAdmin) return;
    const clamped = Math.min(100, Math.max(50, Math.round(nextTarget * 10) / 10));
    setBoardMeta((prev) => ({ ...prev, targetPaPct: clamped }));
    runCloudTask(updateTargetPaCloud(workspaceId, clamped, currentUser));
    triggerSheetAutoSync();
    logAudit({
      actionType: 'TARGET_PA',
      summary: `Mengubah Target PA harian menjadi ${clamped}%`,
    });
    showToast(`Target PA diperbarui menjadi ${clamped}%.`);
  };

  const handleUpdateRfuHistory = (
    id: string,
    patch: Partial<Omit<RfuHistoryRecord, 'id' | 'fleetGroup'>>
  ) => {
    if (!currentUser || isReadOnlyViewer) return;
    const existing = rfuHistory.find((r) => r.id === id);
    if (!existing) return;

    const nextCode =
      patch.unitCode !== undefined
        ? patch.unitCode.trim().toUpperCase().replace(/\s+/g, ' ') || existing.unitCode
        : existing.unitCode;
    const candidateTanggalRfu = patch.tanggalRfu ?? existing.tanggalRfu;
    const oldMonth = getMonthKeyFromDate(existing.tanggalRfu);
    const candidateNewMonth = getMonthKeyFromDate(candidateTanggalRfu);
    const safeTanggalRfu =
      !isOwnerOrAdmin && oldMonth !== candidateNewMonth
        ? existing.tanggalRfu
        : candidateTanggalRfu;

    const updated: RfuHistoryRecord = {
      ...existing,
      ...patch,
      hm: patch.hm !== undefined ? patch.hm.trim() : existing.hm ?? '',
      km: patch.km !== undefined ? patch.km.trim() : existing.km ?? '',
      etr: patch.etr !== undefined ? patch.etr.trim() : existing.etr ?? '',
      tanggalRfu: safeTanggalRfu,
      mrNumbers:
        patch.mrNumbers !== undefined
          ? normalizeMrList(patch.mrNumbers)
          : existing.mrNumbers,
      picMekanik:
        patch.picMekanik !== undefined
          ? patch.picMekanik.trim()
          : existing.picMekanik ?? '',
      unitCode: nextCode,
      fleetGroup: detectFleetGroup(nextCode),
    };

    const newMonth = getMonthKeyFromDate(updated.tanggalRfu);
    const oldShardKey = rfuShardById[id] || oldMonth;
    const { byShard: rfuPatchByShard } = planRfuShardAssignments(
      [updated],
      boardMeta.rfuMonths,
      { existingByMonth: rfuByMonth, shardById: rfuShardById }
    );

    setRfuByMonth((prev) => {
      const next = { ...prev };
      if (oldMonth !== newMonth && next[oldShardKey]) {
        const oldCopy = { ...next[oldShardKey] };
        delete oldCopy[id];
        next[oldShardKey] = oldCopy;
      }
      for (const [shardKey, shardPatch] of rfuPatchByShard.entries()) {
        next[shardKey] = { ...(next[shardKey] ?? {}), ...shardPatch };
      }
      return next;
    });

    const rfuUpdateSavedAtMs = Date.now();
    setOutboxPendingCount(
      recordOutboxUpsertRfu(workspaceId, updated, boardMeta.rfuMonths)
    );
    void runCloudTask(
      async () => {
        if (oldMonth !== newMonth) {
          await deleteRfuRecordCloud(
            workspaceId,
            existing,
            currentUser,
            rfuShardById[existing.id]
          );
        }
        await upsertRfuRecordsCloud(
          workspaceId,
          [updated],
          boardMeta.rfuMonths,
          currentUser,
          { existingByMonth: rfuByMonth, shardById: rfuShardById }
        );
      },
      `Update RFU ${updated.unitCode}`
    ).then((ok) => {
      if (ok) {
        setOutboxPendingCount(
          ackOutboxUpsertRfu(workspaceId, updated.id, rfuUpdateSavedAtMs + 100)
        );
      }
    });
    triggerSheetAutoSync();
    logAudit({
      actionType: 'RFU_HISTORY',
      unitCode: updated.unitCode,
      summary: `Memperbarui catatan RFU${updated.komponen ? ` (${updated.komponen})` : ''}`,
    });
    showToast('Catatan riwayat RFU diperbarui.');
  };

  const handleAddRfuHistory = (payload: {
    unitCode: string;
    hm?: string;
    km?: string;
    tanggalBd: string;
    jamBd: string;
    tanggalRfu: string;
    jamRfu: string;
    lokasi: string;
    mrNumbers: string[];
    keterangan: string;
    komponen: string;
    subKomponen: string;
    detailSubKomponen: string;
    activityPerbaikan: string;
    lastStatus: BdStatus;
    picMekanik?: string;
    etr?: string;
  }): { ok: boolean; message?: string } => {
    if (!currentUser) return { ok: false, message: 'Sesi login tidak aktif.' };
    if (isReadOnlyViewer) {
      return { ok: false, message: 'Akun Pengunjung hanya memiliki akses lihat (read-only).' };
    }

    const code = payload.unitCode.trim().toUpperCase().replace(/\s+/g, ' ');
    if (!code) {
      return { ok: false, message: 'Kode unit tidak boleh kosong.' };
    }
    const newEntry: RfuHistoryRecord = {
      id: `rfu-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      unitCode: code,
      fleetGroup: detectFleetGroup(code),
      hm: (payload.hm ?? '').trim(),
      km: (payload.km ?? '').trim(),
      tanggalBd: payload.tanggalBd || getCurrentDateYYYYMMDD(),
      jamBd: payload.jamBd || getCurrentTimeHHMM(),
      tanggalRfu: payload.tanggalRfu || getCurrentDateYYYYMMDD(),
      jamRfu: payload.jamRfu || getCurrentTimeHHMM(),
      lokasi: payload.lokasi.trim(),
      mrNumbers: normalizeMrList(payload.mrNumbers),
      keterangan: payload.keterangan.trim(),
      komponen: payload.komponen.trim(),
      subKomponen: payload.subKomponen.trim(),
      detailSubKomponen: payload.detailSubKomponen.trim(),
      activityPerbaikan: payload.activityPerbaikan.trim(),
      lastStatus: payload.lastStatus,
      picMekanik: (payload.picMekanik ?? '').trim(),
      etr: (payload.etr ?? '').trim(),
    };

    const { byShard: rfuPatchByShard } = planRfuShardAssignments(
      [newEntry],
      boardMeta.rfuMonths,
      { existingByMonth: rfuByMonth, shardById: rfuShardById }
    );
    setRfuByMonth((prev) => {
      const next = { ...prev };
      for (const [shardKey, shardPatch] of rfuPatchByShard.entries()) {
        next[shardKey] = { ...(next[shardKey] ?? {}), ...shardPatch };
      }
      return next;
    });
    const addRfuSavedAtMs = Date.now();
    setOutboxPendingCount(
      recordOutboxUpsertRfu(workspaceId, newEntry, boardMeta.rfuMonths)
    );
    void runCloudTask(
      () =>
        upsertRfuRecordsCloud(
          workspaceId,
          [newEntry],
          boardMeta.rfuMonths,
          currentUser,
          { existingByMonth: rfuByMonth, shardById: rfuShardById }
        ),
      `Tambah RFU ${code}`
    ).then((ok) => {
      if (ok) {
        setOutboxPendingCount(
          ackOutboxUpsertRfu(workspaceId, newEntry.id, addRfuSavedAtMs + 100)
        );
      }
    });
    triggerSheetAutoSync();
    logAudit({
      actionType: 'RFU_HISTORY',
      unitCode: code,
      summary: `Menambah catatan RFU manual (${newEntry.tanggalRfu})`,
    });
    showToast(`Catatan RFU untuk ${code} ditambahkan.`);
    return { ok: true };
  };

  const handleDeleteRfuHistoryItem = (id: string) => {
    if (!currentUser || !isOwnerOrAdmin) return;
    const target = rfuHistory.find((r) => r.id === id);
    if (!target) return;
    const mKey = rfuShardById[id] || getMonthKeyFromDate(target.tanggalRfu);
    setRfuByMonth((prev) => {
      const monthCopy = { ...(prev[mKey] ?? {}) };
      delete monthCopy[id];
      return { ...prev, [mKey]: monthCopy };
    });
    const delRfuSavedAtMs = Date.now();
    setOutboxPendingCount(recordOutboxDeleteRfu(workspaceId, target, mKey));
    void runCloudTask(
      () => deleteRfuRecordCloud(workspaceId, target, currentUser, mKey),
      `Hapus RFU ${target.unitCode}`
    ).then((ok) => {
      if (ok) {
        setOutboxPendingCount(
          ackOutboxDeleteRfu(workspaceId, target.id, delRfuSavedAtMs + 100)
        );
      }
    });
    triggerSheetAutoSync();
    logAudit({
      actionType: 'RFU_HISTORY',
      unitCode: target.unitCode,
      summary: `Menghapus catatan riwayat RFU`,
    });
    showToast(`Catatan RFU ${target.unitCode} dihapus.`);
  };

  const handleOpenModalForUnit = (unitCode: string | null) => {
    if (isScmOnly || isReadOnlyViewer) return;
    setModalUnitCode(unitCode);
    setModalOpen(true);
  };

  const handleBulkImportBd = async (
    payload: BdBulkImportPayload
  ): Promise<{ ok: boolean; message?: string }> => {
    if (!currentUser) return { ok: false, message: 'Sesi login tidak aktif.' };
    if (isReadOnlyViewer) {
      return { ok: false, message: 'Akun Pengunjung hanya memiliki akses lihat (read-only).' };
    }

    const nowIso = new Date().toISOString();
    const nowTime = getCurrentTimeHHMM();
    const nowDate = getCurrentDateYYYYMMDD();

    const masterMap = new Map<string, FleetUnit>();
    masterUnits.forEach((u) => {
      masterMap.set(u.code.trim().toUpperCase(), u);
    });

    const newlyRegisteredUnits: FleetUnit[] = [];
    let nextOrderIdx =
      masterUnits.length > 0
        ? Math.max(...masterUnits.map((u) => u.orderIndex)) + 1
        : 1;

    if (payload.autoRegisterUnknownUnits && isOwnerOrAdmin) {
      for (const row of payload.rows) {
        const key = row.unitCode.trim().toUpperCase();
        if (!masterMap.has(key)) {
          const newUnit: FleetUnit = {
            id: `unit-${Date.now()}-${nextOrderIdx}`,
            code: key,
            fleetGroup: detectFleetGroup(key),
            orderIndex: nextOrderIdx,
          };
          nextOrderIdx += 1;
          masterMap.set(key, newUnit);
          newlyRegisteredUnits.push(newUnit);
        }
      }
    }

    const existingBdMap = new Map<string, BreakdownRecord>();
    bdRecords.forEach((rec) => {
      existingBdMap.set(rec.unitCode.trim().toUpperCase(), rec);
    });

    const importedRecords: BreakdownRecord[] = [];
    const importedCodeSet = new Set<string>();
    let updatedCount = 0;
    let addedBdCount = 0;

    for (const row of payload.rows) {
      const key = row.unitCode.trim().toUpperCase();
      const matchedUnit = masterMap.get(key);
      if (!matchedUnit) continue;

      importedCodeSet.add(key);
      const prevRec = existingBdMap.get(key);

      if (prevRec) {
        updatedCount += 1;
        importedRecords.push({
          ...prevRec,
          jamBd: row.jamBd || prevRec.jamBd,
          tanggalBd: row.tanggalBd || prevRec.tanggalBd,
          lokasi: row.lokasi || prevRec.lokasi,
          mrNumbers:
            row.mrNumbers.length > 0 ? normalizeMrList(row.mrNumbers) : prevRec.mrNumbers ?? [],
          keterangan: row.keterangan || prevRec.keterangan,
          status: row.status,
          picMekanik: row.picMekanik || prevRec.picMekanik || '',
          etr: row.etr || prevRec.etr || '',
          updatedAt: nowIso,
        });
      } else {
        addedBdCount += 1;
        importedRecords.push({
          id: `bd-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          unitCode: matchedUnit.code,
          fleetGroup: matchedUnit.fleetGroup,
          jamBd: row.jamBd || nowTime,
          tanggalBd: row.tanggalBd || nowDate,
          lokasi: row.lokasi,
          mrNumbers: normalizeMrList(row.mrNumbers),
          prNumber: '',
          poNumber: '',
          partName: '',
          keterangan: row.keterangan,
          status: row.status,
          picMekanik: row.picMekanik || '',
          etr: row.etr || '',
          partStatus: '',
          partNote: '',
          waitingPartStartedAt: isActivelyWaitingPart(row.status, '') ? nowIso : '',
          waitingPartAccumulatedMinutes: 0,
          updatedAt: nowIso,
        });
      }
    }

    let nextBdList: BreakdownRecord[];
    let rfuEntries: RfuHistoryRecord[] = [];

    if (payload.mode === 'replace') {
      if (payload.markMissingAsRfu) {
        const missingRecords = bdRecords.filter(
          (rec) => !importedCodeSet.has(rec.unitCode.trim().toUpperCase())
        );
        if (missingRecords.length > 0) {
          rfuEntries = missingRecords.map((rec, idx) => ({
            id: `rfu-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
            unitCode: rec.unitCode,
            fleetGroup: rec.fleetGroup,
            jamBd: rec.jamBd,
            tanggalBd: rec.tanggalBd,
            jamRfu: nowTime,
            tanggalRfu: nowDate,
            lokasi: rec.lokasi ?? '',
            mrNumbers: normalizeMrList(rec.mrNumbers),
            prNumber: (rec.prNumber ?? '').trim().toUpperCase(),
            poNumber: (rec.poNumber ?? '').trim().toUpperCase(),
            partName: (rec.partName ?? '').trim(),
            partLines: getNonEmptyPartLines(rec),
            keterangan: rec.keterangan,
            komponen: '',
            subKomponen: '',
            detailSubKomponen: '',
            activityPerbaikan: '',
            lastStatus: rec.status,
            picMekanik: rec.picMekanik ?? '',
            partStatus: normalizePartStatus(rec.partStatus),
          }));
        }
      }
      nextBdList = importedRecords;
    } else {
      const updatedMap = new Map<string, BreakdownRecord>();
      importedRecords.forEach((rec) => {
        updatedMap.set(rec.unitCode.trim().toUpperCase(), rec);
      });
      const mergedExisting = bdRecords.map((rec) => {
        const key = rec.unitCode.trim().toUpperCase();
        return updatedMap.get(key) ?? rec;
      });
      const newlyAddedBd = importedRecords.filter(
        (rec) => !existingBdMap.has(rec.unitCode.trim().toUpperCase())
      );
      nextBdList = [...mergedExisting, ...newlyAddedBd];
    }

    if (newlyRegisteredUnits.length > 0) {
      setMasterUnits((prev) => [...prev, ...newlyRegisteredUnits]);
    }
    setBdRecords(nextBdList);

    const savedOk = await runCloudTask(
      () =>
        Promise.all([
          newlyRegisteredUnits.length > 0
            ? upsertFleetUnitsCloud(workspaceId, newlyRegisteredUnits, currentUser)
            : Promise.resolve(),
          payload.mode === 'replace'
            ? replaceActiveBdCloud(workspaceId, nextBdList, currentUser)
            : upsertManyBdRecordsCloud(workspaceId, importedRecords, currentUser),
          rfuEntries.length > 0
            ? upsertRfuRecordsCloud(
                workspaceId,
                rfuEntries,
                boardMeta.rfuMonths,
                currentUser,
                { existingByMonth: rfuByMonth, shardById: rfuShardById }
              )
            : Promise.resolve(),
        ]),
      'Upload Excel BD'
    );
    if (!savedOk) {
      return {
        ok: false,
        message:
          'Data Excel belum berhasil tersimpan ke Cloud (periksa koneksi atau kuota Firestore) — coba tekan Terapkan lagi.',
      };
    }
    triggerSheetAutoSync();

    const parts: string[] = [];
    if (addedBdCount > 0) parts.push(`${addedBdCount} BD baru`);
    if (updatedCount > 0) parts.push(`${updatedCount} diperbarui`);
    if (newlyRegisteredUnits.length > 0) {
      parts.push(`${newlyRegisteredUnits.length} unit baru terdaftar`);
    }
    if (rfuEntries.length > 0) parts.push(`${rfuEntries.length} dicatat RFU`);

    logAudit({
      actionType: 'IMPORT_BD',
      summary: `Upload Excel BD (${payload.mode}): ${parts.join(', ') || 'Sinkronisasi daftar BD'}`,
    });

    showToast(
      parts.length > 0
        ? `Upload Excel BD berhasil: ${parts.join(', ')}.`
        : 'Daftar Unit BD disinkronkan.'
    );
    return { ok: true };
  };

  const handleBulkImportHistorical = async (
    payload: HistoricalBulkImportPayload
  ): Promise<{ ok: boolean; message?: string }> => {
    if (!currentUser) return { ok: false, message: 'Sesi login tidak aktif.' };
    if (isReadOnlyViewer) {
      return { ok: false, message: 'Akun Pengunjung hanya memiliki akses lihat (read-only).' };
    }
    if (payload.rows.length === 0) {
      return { ok: false, message: 'Tidak ada baris data histori untuk diimpor.' };
    }

    const existingKeys = new Set<string>(rfuHistory.map((item) => buildRfuDedupKey(item)));
    const batchSeenKeys = new Set<string>();
    const rowsToImport = payload.rows.filter((row) => {
      const key = buildRfuDedupKey(row);
      if (payload.skipDuplicates && (existingKeys.has(key) || batchSeenKeys.has(key))) {
        return false;
      }
      batchSeenKeys.add(key);
      return true;
    });

    if (rowsToImport.length === 0) {
      return {
        ok: false,
        message: 'Semua baris pada file/input sudah ada di riwayat histori (terdeteksi duplikat).',
      };
    }

    const masterMap = new Map<string, FleetUnit>();
    masterUnits.forEach((u) => {
      masterMap.set(u.code.trim().toUpperCase(), u);
    });

    const newlyRegisteredUnits: FleetUnit[] = [];
    let nextOrderIdx =
      masterUnits.length > 0
        ? Math.max(...masterUnits.map((u) => u.orderIndex)) + 1
        : 1;

    if (payload.autoRegisterUnknownUnits && isOwnerOrAdmin) {
      for (const row of rowsToImport) {
        const key = row.unitCode.trim().toUpperCase();
        if (!masterMap.has(key)) {
          const newUnit: FleetUnit = {
            id: `unit-${Date.now()}-${nextOrderIdx}`,
            code: key,
            fleetGroup: detectFleetGroup(key),
            orderIndex: nextOrderIdx,
          };
          nextOrderIdx += 1;
          masterMap.set(key, newUnit);
          newlyRegisteredUnits.push(newUnit);
        }
      }
    }

    const newEntries: RfuHistoryRecord[] = rowsToImport.map((row, idx) =>
      convertHistoricalImportRowToRfu(row, idx)
    );

    const skippedCount = payload.rows.length - newEntries.length;

    if (newlyRegisteredUnits.length > 0) {
      setMasterUnits((prev) => [...prev, ...newlyRegisteredUnits]);
    }

    const { byShard: rfuPatchByShard } = planRfuShardAssignments(
      newEntries,
      boardMeta.rfuMonths,
      { existingByMonth: rfuByMonth, shardById: rfuShardById }
    );
    setRfuByMonth((prev) => {
      const next = { ...prev };
      for (const [shardKey, shardPatch] of rfuPatchByShard.entries()) {
        next[shardKey] = { ...(next[shardKey] ?? {}), ...shardPatch };
      }
      return next;
    });

    const savedOk = await runCloudTask(
      () =>
        Promise.all([
          newlyRegisteredUnits.length > 0
            ? upsertFleetUnitsCloud(workspaceId, newlyRegisteredUnits, currentUser)
            : Promise.resolve(),
          upsertRfuRecordsCloud(
            workspaceId,
            newEntries,
            boardMeta.rfuMonths,
            currentUser,
            { existingByMonth: rfuByMonth, shardById: rfuShardById }
          ),
        ]),
      'Upload Histori BD/RFU'
    );
    if (!savedOk) {
      return {
        ok: false,
        message:
          'Data histori belum berhasil tersimpan ke Cloud (periksa koneksi atau kuota Firestore) — coba tekan Import lagi.',
      };
    }
    triggerSheetAutoSync();

    const summaryParts = [`${newEntries.length} catatan histori diimpor`];
    if (skippedCount > 0) summaryParts.push(`${skippedCount} duplikat dilewati`);
    if (newlyRegisteredUnits.length > 0) {
      summaryParts.push(`${newlyRegisteredUnits.length} unit baru terdaftar`);
    }

    logAudit({
      actionType: 'RFU_HISTORY',
      summary: `Import Excel Histori BD/RFU: ${summaryParts.join(', ')}`,
    });

    showToast(`Import histori berhasil: ${summaryParts.join(', ')}.`);
    return { ok: true };
  };

  const handleMigrateLocalToCloud = async () => {
    if (!currentUser || isReadOnlyViewer) return;
    await migrateLocalSnapshotToCloud(
      workspaceId,
      {
        masterUnits: localSnapshot.masterUnits,
        bdRecords: localSnapshot.bdRecords,
        rfuHistory: localSnapshot.rfuHistory,
        hourlyOverrides: localSnapshot.hourlyOverrides,
      },
      boardMeta.rfuMonths,
      boardMeta.hourlyMonths,
      currentUser
    );
    try {
      localStorage.setItem(STORAGE_KEYS.migratedFlag, 'true');
    } catch {
      // Ignore storage error
    }
    setLocalMigrationDismissed(true);
    triggerSheetAutoSync();
    showToast('Data lokal berhasil disinkronkan ke Cloud tim.');
  };

  const handleApplyPulledChanges = async (preview: SheetPullDiffPreview) => {
    if (!currentUser || isReadOnlyViewer) {
      throw new Error('Akses tulis tidak tersedia untuk akun Pengunjung.');
    }

    const unitsToAdd = isOwnerOrAdmin ? preview.newUnits : [];
    const deleteBdIds = new Set<string>([
      ...preview.rfuFromActiveBd.map((x) => x.bdId),
      ...preview.cancelFromActiveBd.map((x) => x.bdId),
    ]);
    const bdToUpsert = [
      ...preview.newBdRecords,
      ...preview.updatedBdRecords.map((x) => x.record),
    ];
    const rfuEntriesToUpsert = [
      ...preview.rfuFromActiveBd.map((x) => x.rfuEntry),
      ...preview.newRfuRecords,
      ...preview.updatedRfuRecords.map((x) => x.record),
    ];
    const scmToUpsert = (preview.updatedScmRecords ?? []).map((x) => x.record);

    const prevRfuById = new Map(rfuHistory.map((r) => [r.id, r]));
    const crossMonthOldRfuToDelete: RfuHistoryRecord[] = [];
    for (const { record } of preview.updatedRfuRecords) {
      const prevRec = prevRfuById.get(record.id);
      if (
        prevRec &&
        getMonthKeyFromDate(prevRec.tanggalRfu) !== getMonthKeyFromDate(record.tanggalRfu)
      ) {
        crossMonthOldRfuToDelete.push(prevRec);
      }
    }

    if (unitsToAdd.length > 0) {
      setMasterUnits((prev) => {
        const existingCodes = new Set(prev.map((u) => u.code.trim().toUpperCase()));
        const added = unitsToAdd.filter(
          (u) => !existingCodes.has(u.code.trim().toUpperCase())
        );
        return added.length > 0 ? [...prev, ...added] : prev;
      });
    }

    if (bdToUpsert.length > 0 || deleteBdIds.size > 0) {
      const updatedMap = new Map(
        preview.updatedBdRecords.map((x) => [x.record.id, x.record])
      );
      setBdRecords((prev) => {
        const filtered = prev
          .filter((r) => !deleteBdIds.has(r.id))
          .map((r) => updatedMap.get(r.id) ?? r);
        const existingIds = new Set(filtered.map((r) => r.id));
        const newOnes = preview.newBdRecords.filter((r) => !existingIds.has(r.id));
        return [...newOnes, ...filtered];
      });
    }

    if (rfuEntriesToUpsert.length > 0 || crossMonthOldRfuToDelete.length > 0) {
      const { byShard: rfuPatchByShard } = planRfuShardAssignments(
        rfuEntriesToUpsert,
        boardMeta.rfuMonths,
        { existingByMonth: rfuByMonth, shardById: rfuShardById }
      );
      setRfuByMonth((prev) => {
        const next = { ...prev };
        for (const oldRec of crossMonthOldRfuToDelete) {
          const oldMKey = rfuShardById[oldRec.id] || getMonthKeyFromDate(oldRec.tanggalRfu);
          if (next[oldMKey]?.[oldRec.id]) {
            const monthCopy = { ...next[oldMKey] };
            delete monthCopy[oldRec.id];
            next[oldMKey] = monthCopy;
          }
        }
        for (const [shardKey, shardPatch] of rfuPatchByShard.entries()) {
          next[shardKey] = { ...(next[shardKey] ?? {}), ...shardPatch };
        }
        return next;
      });
    }

    if (scmToUpsert.length > 0) {
      setScmTrackingMap((prev) => {
        const next = { ...prev };
        for (const rec of scmToUpsert) {
          next[rec.bdId] = rec;
        }
        return next;
      });
    }

    if (preview.hourlyOverridesToSave.length > 0) {
      setHourlyByMonth((prev) => {
        const next = { ...prev };
        for (const ov of preview.hourlyOverridesToSave) {
          const mKey = getMonthKeyFromDate(ov.shiftDate);
          next[mKey] = { ...(next[mKey] ?? {}), [ov.key]: ov };
        }
        return next;
      });
    }

    if (unitsToAdd.length > 0) {
      await upsertFleetUnitsCloud(workspaceId, unitsToAdd, currentUser);
    }
    if (bdToUpsert.length > 0) {
      await upsertManyBdRecordsCloud(workspaceId, bdToUpsert, currentUser);
    }
    for (const bdId of deleteBdIds) {
      await deleteBdRecordCloud(workspaceId, bdId, currentUser);
    }
    for (const oldRec of crossMonthOldRfuToDelete) {
      await deleteRfuRecordCloud(
        workspaceId,
        oldRec,
        currentUser,
        rfuShardById[oldRec.id]
      );
    }
    if (rfuEntriesToUpsert.length > 0) {
      await upsertRfuRecordsCloud(
        workspaceId,
        rfuEntriesToUpsert,
        boardMeta.rfuMonths,
        currentUser,
        { existingByMonth: rfuByMonth, shardById: rfuShardById }
      );
    }
    for (const rec of scmToUpsert) {
      await upsertScmTrackingRecordCloud(workspaceId, rec, currentUser);
    }
    for (const ov of preview.hourlyOverridesToSave) {
      await setHourlyOverrideCloud(workspaceId, ov, boardMeta.hourlyMonths, currentUser);
    }

    await updateSheetSyncStatusCloud(
      workspaceId,
      {
        spreadsheetTitle:
          preview.spreadsheetTitle || sheetConfig?.spreadsheetTitle || 'Master Spreadsheet',
        lastSyncedAt: new Date().toISOString(),
        lastRowSummary: `Tarik dari Spreadsheet: ${preview.summaryText}`,
      },
      currentUser
    );

    setSheetPullPreview(null);
    setSheetSyncErrorMsg(null);
    logAudit({
      actionType: 'SHEET_SYNC',
      summary: `Tarik perubahan Spreadsheet -> Web (${preview.summaryText})`,
    });
    if (autoPushSheets && hasEffectiveSheetAuth) {
      triggerSheetAutoSync();
    }
    showToast(`Pembaruan Spreadsheet diterapkan ke Web: ${preview.summaryText}.`);
  };

  // Show loading spinner while checking initial auth or setting up workspace after sign-in
  if (!authReady || (currentUser && workspaceLoading)) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] dark:bg-slate-950 flex items-center justify-center p-4">
        <div className="text-center space-y-2">
          <div className="w-6 h-6 border-2 border-blue-700 dark:border-blue-500 border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-xs font-medium text-slate-600 dark:text-slate-400">
            Menghubungkan sinkronisasi tim online...
          </p>
        </div>
      </div>
    );
  }

  if (!currentUser) {
    return (
      <OnlineAuthGate
        mode="signin"
        pendingInviteCode={pendingInviteCode}
        loading={signingIn}
        errorMessage={authError}
        errorCode={authErrorCode}
        onSignInGoogle={handleSignInGoogle}
        onSignOut={handleSignOut}
        onJoinWithCode={handleJoinWithCode}
        theme={theme}
        onToggleTheme={toggleTheme}
      />
    );
  }

  if (!membership) {
    return (
      <OnlineAuthGate
        mode="join"
        userDisplayName={sanitizeDisplayName(currentUser.displayName, currentUser.email)}
        userEmail={currentUser.email}
        userEmailVerified={currentUser.emailVerified}
        pendingInviteCode={pendingInviteCode}
        loading={workspaceLoading}
        errorMessage={authError}
        errorCode={authErrorCode}
        onSignInGoogle={handleSignInGoogle}
        onSignOut={handleSignOut}
        onJoinWithCode={handleJoinWithCode}
        onRecheckEmailAccess={handleRecheckEmailAccess}
        theme={theme}
        onToggleTheme={toggleTheme}
      />
    );
  }

  const effectiveOwnerUid = workspaceInfo?.ownerUid || membership.ownerUid || currentUser.uid;

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC] dark:bg-slate-950 text-[#0F172A] dark:text-slate-100">
      <TopBar
        activeTab={activeTab}
        onChangeTab={handleTabChange}
        onOpenInputModal={() => handleOpenModalForUnit(null)}
        bdCount={bdRecords.length}
        rfuCount={rfuHistory.length}
        waitingPartCount={partTrackCount}
        scmB1Count={scmB1Count}
        isScmOnly={isScmOnly}
        isReadOnlyViewer={isReadOnlyViewer}
        theme={theme}
        onToggleTheme={toggleTheme}
      />

      <main className="no-print flex-1 max-w-[1680px] w-full mx-auto px-3 sm:px-5 pt-3 pb-20 sm:py-4 md:pb-5 space-y-3 sm:space-y-4">
        {/* Compact Online Team Sync Strip (Keeps TopBar cleanly 3-zone) */}
        <div
          className={`flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 px-3 sm:px-3.5 py-2.5 sm:py-2 border rounded-md text-xs ${
            !isBrowserOnline || failedCloudWriteLabels.length > 0
              ? 'bg-red-50/70 dark:bg-red-950/40 border-red-200 dark:border-red-900'
              : cloudErrorMsg || outboxPendingCount > 0
              ? 'bg-amber-50/70 dark:bg-amber-950/40 border-amber-200 dark:border-amber-900'
              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
          }`}
        >
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-slate-600 dark:text-slate-400">
            {!isBrowserOnline ? (
              <>
                <WifiOff className="w-3.5 h-3.5 text-red-600 dark:text-red-400 shrink-0" aria-hidden="true" />
                <span className="font-semibold text-red-800 dark:text-red-300">
                  {outboxPendingCount > 0
                    ? `Mode Offline · ${outboxPendingCount} perubahan terakhir aman tersimpan di perangkat (tahan mati lampu)`
                    : 'Mode Offline · Perubahan otomatis disimpan di perangkat'}
                </span>
              </>
            ) : outboxPendingCount > 0 ? (
              <>
                <RefreshCw
                  className={`w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0 ${
                    checkingCloudSync || activeWriteCount > 0 ? 'animate-spin' : ''
                  }`}
                  aria-hidden="true"
                />
                <span className="font-semibold text-amber-900 dark:text-amber-300">
                  {outboxPendingCount} perubahan lokal siap/sedang dikirim ke Cloud
                </span>
                <button
                  type="button"
                  disabled={checkingCloudSync}
                  onClick={() => void handleForceCloudSync()}
                  className="ml-1 px-2 py-0.5 text-[11px] font-semibold text-amber-950 dark:text-amber-200 bg-amber-100 dark:bg-amber-900/60 hover:bg-amber-200 dark:hover:bg-amber-900 border border-amber-300 dark:border-amber-700 rounded cursor-pointer disabled:opacity-60"
                >
                  {checkingCloudSync ? 'Mengirim...' : 'Kirim Sekarang'}
                </button>
              </>
            ) : failedCloudWriteLabels.length > 0 ? (
              <>
                <RefreshCw
                  className={`w-3.5 h-3.5 text-red-600 dark:text-red-400 shrink-0 ${
                    checkingCloudSync ? 'animate-spin' : ''
                  }`}
                  aria-hidden="true"
                />
                <span className="font-semibold text-red-800 dark:text-red-300">
                  {cloudErrorMsg ||
                    `Gagal mengirim "${failedCloudWriteLabels[failedCloudWriteLabels.length - 1]}" ke Cloud.`}
                </span>
                <button
                  type="button"
                  disabled={checkingCloudSync}
                  onClick={() => void handleForceCloudSync()}
                  className="ml-1 px-2 py-0.5 text-[11px] font-semibold text-white bg-red-600 hover:bg-red-700 border border-red-700 rounded cursor-pointer disabled:opacity-60"
                >
                  {checkingCloudSync ? 'Mengirim Ulang...' : 'Kirim Ulang'}
                </button>
              </>
            ) : cloudErrorMsg ? (
              <>
                <RefreshCw
                  className={`w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0 ${
                    checkingCloudSync ? 'animate-spin' : ''
                  }`}
                  aria-hidden="true"
                />
                <span className="font-semibold text-amber-900 dark:text-amber-300">
                  {cloudErrorMsg}
                </span>
                <button
                  type="button"
                  disabled={checkingCloudSync}
                  onClick={() => void handleForceCloudSync()}
                  className="ml-1 px-2 py-0.5 text-[11px] font-semibold text-amber-900 dark:text-amber-200 bg-amber-100 dark:bg-amber-900/60 hover:bg-amber-200 dark:hover:bg-amber-900 border border-amber-300 dark:border-amber-700 rounded cursor-pointer disabled:opacity-60"
                >
                  {checkingCloudSync ? 'Menyinkron...' : 'Sinkron Cloud'}
                </button>
              </>
            ) : (
              <>
                <Cloud className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  {activeWriteCount > 0 ? 'Menyimpan ke Cloud...' : 'Mode Online Aktif'}
                </span>
                <button
                  type="button"
                  disabled={checkingCloudSync}
                  onClick={() => void handleForceCloudSync()}
                  title="Segarkan data terbaru langsung dari server Cloud"
                  className="ml-0.5 inline-flex items-center gap-1 px-1.5 py-0.5 text-[11px] font-medium text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 rounded cursor-pointer disabled:opacity-60"
                >
                  <RefreshCw className={`w-3 h-3 ${checkingCloudSync ? 'animate-spin' : ''}`} aria-hidden="true" />
                  <span>{checkingCloudSync ? 'Sinkron...' : 'Sinkron Cloud'}</span>
                </button>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span>
              Masuk sebagai{' '}
              <strong className="font-semibold text-slate-800 dark:text-slate-200">
                {membership.displayName}
              </strong>{' '}
              ({isOwnerOrAdmin
                ? 'Admin'
                : membership.role === 'scm'
                ? 'Role SCM'
                : membership.role === 'viewer'
                ? 'Pengunjung · Hanya Lihat'
                : 'Operator'})
            </span>
            {lastEditorName && (
              <>
                <span className="hidden sm:inline" aria-hidden="true">·</span>
                <span className="text-slate-500 dark:text-slate-400 w-full sm:w-auto">
                  Update terakhir oleh {lastEditorName}
                </span>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {!isScmOnly && !isReadOnlyViewer && localSnapshot.hasData && (
              <button
                type="button"
                onClick={() => void handleMigrateLocalToCloud()}
                className="inline-flex items-center justify-center gap-1.5 min-h-[36px] sm:min-h-0 px-2.5 py-1 text-xs font-semibold text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/60 hover:bg-amber-100 dark:hover:bg-amber-950 border border-amber-300 dark:border-amber-800 rounded cursor-pointer whitespace-nowrap shrink-0"
              >
                <CloudUpload className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Unggah Data Lokal</span>
              </button>
            )}
            {!isScmOnly && !isReadOnlyViewer && (
              <>
                {sheetConfig && autoPushSheets && sheetAutoSyncState === 'SYNCING' && (
                  <span className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-400 whitespace-nowrap shrink-0">
                    <RefreshCw className="w-3 h-3 animate-spin" aria-hidden="true" />
                    <span>Auto-Sync Sheet...</span>
                  </span>
                )}
                {sheetConfig && autoPushSheets && sheetAutoSyncState === 'SYNCED' && (
                  <span className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-400 whitespace-nowrap shrink-0">
                    <span>Sheet Auto-Synced</span>
                  </span>
                )}
                {sheetConfig && autoPushSheets && (!hasEffectiveSheetAuth || sheetAutoSyncState === 'NEEDS_AUTH') && (
                  <button
                    type="button"
                    onClick={() => void handleQuickAuthorizeAutoSync()}
                    className="inline-flex items-center justify-center gap-1.5 min-h-[36px] sm:min-h-0 px-2.5 py-1 text-[11px] font-semibold text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/60 hover:bg-amber-100 dark:hover:bg-amber-950 border border-amber-300 dark:border-amber-800 rounded cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Aktifkan Auto-Sync Sheet</span>
                  </button>
                )}
                {sheetConfig && autoPushSheets && hasEffectiveSheetAuth && sheetAutoSyncState !== 'SYNCING' && sheetAutoSyncState !== 'NEEDS_AUTH' && sheetAutoSyncState !== 'ERROR' && (
                  <button
                    type="button"
                    onClick={() => {
                      triggerSheetAutoSync();
                      showToast(
                        hasAppsScriptBridge
                          ? 'Menyinkronkan data ke Spreadsheet via Bridge (tanpa login)...'
                          : 'Menyinkronkan data & tampilan Spreadsheet...'
                      );
                    }}
                    className="inline-flex items-center justify-center gap-1 min-h-[36px] sm:min-h-0 px-2.5 py-1 text-[11px] font-semibold text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/60 hover:bg-sky-100 dark:hover:bg-sky-950 border border-sky-200 dark:border-sky-800 rounded cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <RefreshCw className="w-3 h-3" aria-hidden="true" />
                    <span>{hasAppsScriptBridge ? 'Sync Sheet · Tanpa Login' : 'Sync Sheet'}</span>
                  </button>
                )}
                {sheetConfig && autoPushSheets && sheetAutoSyncState === 'ERROR' && (
                  <button
                    type="button"
                    onClick={triggerSheetAutoSync}
                    className="inline-flex items-center justify-center gap-1.5 min-h-[36px] sm:min-h-0 px-2.5 py-1 text-[11px] font-semibold text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/60 hover:bg-red-100 dark:hover:bg-red-950 border border-red-200 dark:border-red-800 rounded cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <RefreshCw className="w-3 h-3" aria-hidden="true" />
                    <span>Ulangi Auto-Sync Sheet</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleForceFullSync()}
                  className="inline-flex items-center justify-center gap-1.5 min-h-[36px] sm:min-h-0 px-2.5 py-1 text-xs font-semibold text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-950 border border-emerald-300 dark:border-emerald-800 rounded cursor-pointer whitespace-nowrap shrink-0"
                  title="Paksa sinkronisasi penuh data antar perangkat dan Google Spreadsheet"
                >
                  <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Paksa Sinkron Semua</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSheetModalInitialTab('PULL');
                    setSheetModalOpen(true);
                  }}
                  className="inline-flex items-center justify-center gap-1.5 min-h-[36px] sm:min-h-0 px-3 sm:px-2.5 py-1 text-xs font-semibold text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-950 border border-emerald-200 dark:border-emerald-800 rounded cursor-pointer whitespace-nowrap shrink-0"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
                  <span>{sheetConfig ? 'Link Spreadsheet (1)' : 'Siapkan Spreadsheet'}</span>
                  {sheetPullPreview && sheetPullPreview.totalChanges > 0 && (
                    <span className="px-1.5 py-0.5 text-[10px] font-bold bg-amber-500 text-white rounded tabular-nums">
                      {sheetPullPreview.totalChanges}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setAuditModalOpen(true)}
                  className="inline-flex items-center justify-center gap-1.5 min-h-[36px] sm:min-h-0 px-3 sm:px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 rounded cursor-pointer whitespace-nowrap shrink-0"
                >
                  <History className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                  <span>Log Tim</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTeamModalOpen(true)}
                  className="inline-flex items-center justify-center gap-1.5 min-h-[36px] sm:min-h-0 px-3 sm:px-2.5 py-1 text-xs font-semibold text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/60 hover:bg-blue-100 dark:hover:bg-blue-950 border border-blue-200 dark:border-blue-800 rounded cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Users className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Tim &amp; Undangan</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="inline-flex items-center justify-center gap-1 min-h-[36px] sm:min-h-0 px-3 sm:px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 rounded cursor-pointer whitespace-nowrap shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Keluar</span>
            </button>
          </div>
        </div>

        {/* Non-intrusive offline / queued-sync safety banner */}
        {!isBrowserOnline && !offlineBannerDismissed && !isReadOnlyViewer && (
          <div
            role="status"
            className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-3.5 py-2.5 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 rounded-md text-xs text-red-950 dark:text-red-200"
          >
            <div className="flex items-start sm:items-center gap-2 min-w-0">
              <WifiOff className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5 sm:mt-0" aria-hidden="true" />
              <p className="min-w-0 leading-relaxed">
                <strong>Koneksi internet sedang terputus.</strong> Anda tetap bisa menginput dan memperbarui data — semua ketikan &amp; perubahan langsung dikunci ke penyimpanan permanen perangkat (tidak hilang meski listrik padam) dan otomatis terkirim ke Cloud saat internet kembali.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setOfflineBannerDismissed(true)}
              className="self-end sm:self-center px-2.5 py-1 text-xs font-medium text-red-800 dark:text-red-200 bg-white dark:bg-slate-900 hover:bg-red-100 dark:hover:bg-red-950 border border-red-200 dark:border-red-800 rounded cursor-pointer whitespace-nowrap shrink-0"
            >
              Mengerti
            </button>
          </div>
        )}

        {/* Clear reminder when Web edits need browser Sheets authorization or Bridge setup */}
        {!isScmOnly &&
          !isReadOnlyViewer &&
          sheetConfig &&
          autoPushSheets &&
          !hasEffectiveSheetAuth && (
            <div
              role="status"
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-3.5 py-2.5 bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 rounded-md text-xs text-amber-950 dark:text-amber-200"
            >
              <div className="min-w-0 leading-relaxed">
                <strong>Perubahan di Web belum terkirim ke Google Spreadsheet:</strong>{' '}
                <span>
                  Izin sesi Google Sheets di browser ini reset setelah halaman dimuat ulang. Klik{' '}
                  <strong>Aktifkan Auto-Sync Sheet</strong> untuk mengirim sekarang, atau pasang{' '}
                  <strong>Bridge Tanpa Login</strong> agar otomatis tanpa perlu otorisasi ulang.
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleQuickAuthorizeAutoSync()}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-white bg-amber-700 hover:bg-amber-800 rounded cursor-pointer whitespace-nowrap"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Aktifkan Auto-Sync Sheet</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSheetModalInitialTab('PUSH');
                    setSheetModalOpen(true);
                  }}
                  className="px-2.5 py-1 text-xs font-medium text-amber-950 dark:text-amber-200 bg-white dark:bg-slate-900 hover:bg-amber-100 dark:hover:bg-amber-950 border border-amber-300 dark:border-amber-700 rounded cursor-pointer whitespace-nowrap"
                >
                  Pasang Bridge Tanpa Login
                </button>
              </div>
            </div>
          )}

        {/* Visible Spreadsheet sync error strip with quick retry */}
        {!isScmOnly &&
          !isReadOnlyViewer &&
          sheetConfig &&
          autoPushSheets &&
          sheetAutoSyncState === 'ERROR' &&
          sheetSyncErrorMsg && (
            <div
              role="alert"
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-3.5 py-2.5 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 rounded-md text-xs text-red-900 dark:text-red-200"
            >
              <div className="min-w-0 leading-relaxed">
                <strong>Sinkronisasi Spreadsheet gagal:</strong>{' '}
                <span>{sheetSyncErrorMsg}</span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={triggerSheetAutoSync}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 rounded cursor-pointer whitespace-nowrap"
                >
                  <RefreshCw className="w-3 h-3" aria-hidden="true" />
                  <span>Coba Lagi</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSheetModalInitialTab('PUSH');
                    setSheetModalOpen(true);
                  }}
                  className="px-2.5 py-1 text-xs font-medium text-red-900 dark:text-red-200 bg-white dark:bg-slate-900 hover:bg-red-100 dark:hover:bg-red-950 border border-red-300 dark:border-red-700 rounded cursor-pointer whitespace-nowrap"
                >
                  Buka Pengaturan
                </button>
              </div>
            </div>
          )}

        {/* Non-intrusive banner when periodic Spreadsheet inspection detects changes */}
        {!isScmOnly && !isReadOnlyViewer && sheetConfig && sheetPullPreview && sheetPullPreview.totalChanges > 0 && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-3.5 py-2.5 bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 rounded-md text-xs text-amber-950 dark:text-amber-200">
            <div className="flex items-start sm:items-center gap-2 min-w-0">
              <ArrowDownToLine className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5 sm:mt-0" aria-hidden="true" />
              <div className="min-w-0">
                <span className="font-semibold">
                  Terdeteksi pembaruan di Google Spreadsheet:
                </span>{' '}
                <span className="font-mono text-[11px]">{sheetPullPreview.summaryText}</span>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setSheetModalInitialTab('PULL');
                  setSheetModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded cursor-pointer whitespace-nowrap"
              >
                <ArrowDownToLine className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Tinjau &amp; Tarik ke Web</span>
              </button>
              <button
                type="button"
                onClick={() => setSheetPullPreview(null)}
                className="px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 rounded cursor-pointer whitespace-nowrap"
              >
                Tutup
              </button>
            </div>
          </div>
        )}

        {!isScmOnly && activeTab === 'board' && (
          <>
            <DashboardSummaryStrip
              runningUnits={runningUnits}
              bdRecords={bdRecords}
              totalFleetCount={masterUnits.length}
              targetPaPct={boardMeta.targetPaPct}
              onOpenDashboardTab={() => setActiveTab('dashboard')}
            />

            {/* Mobile Board Panel Switcher (< lg) */}
            <div
              className="lg:hidden grid grid-cols-2 gap-1 p-1 bg-slate-200/80 dark:bg-slate-800 rounded-lg"
              role="tablist"
              aria-label="Pilih Panel Board"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mobileBoardPanel === 'bd'}
                onClick={() => setMobileBoardPanel('bd')}
                className={`min-h-[42px] px-2 py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer tabular-nums whitespace-nowrap ${
                  mobileBoardPanel === 'bd'
                    ? 'bg-white dark:bg-slate-900 text-red-700 dark:text-red-400 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                Unit BD ({bdRecords.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mobileBoardPanel === 'running'}
                onClick={() => setMobileBoardPanel('running')}
                className={`min-h-[42px] px-2 py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer tabular-nums whitespace-nowrap ${
                  mobileBoardPanel === 'running'
                    ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                Running ({runningUnits.length})
              </button>
            </div>

            <div className="grid grid-cols-1 xl:grid-cols-[280px_minmax(0,1fr)] gap-4 items-start">
              <div
                className={`order-2 xl:order-1 xl:sticky xl:top-4 ${
                  mobileBoardPanel === 'running' ? 'block' : 'hidden lg:block'
                }`}
              >
                <UnitRunningPanel
                  runningUnits={runningUnits}
                  totalFleetCount={masterUnits.length}
                  isOwnerOrAdmin={isOwnerOrAdmin}
                  isReadOnlyViewer={isReadOnlyViewer}
                  onSelectUnitForBd={(code) => handleOpenModalForUnit(code)}
                  onAddNewUnit={handleAddNewUnit}
                  onOpenPopulationManager={() => {
                    if (isOwnerOrAdmin) setPopulationModalOpen(true);
                  }}
                />
              </div>

              <div
                className={`order-1 xl:order-2 min-w-0 ${
                  mobileBoardPanel === 'bd' ? 'block' : 'hidden lg:block'
                }`}
              >
                <InputBdPanel
                  runningUnits={runningUnits}
                  bdRecords={bdRecords}
                  onAddBd={handleAddBd}
                  onUpdateBd={handleUpdateBd}
                  onMarkRfu={handleRequestMarkRfu}
                  onCancelBd={handleCancelBd}
                  onCopyWaReport={() => void handleCopyWaReport()}
                  onExportCsv={() => exportBoardCsv(runningUnits, bdRecords)}
                  onOpenUploadBd={() => setUploadBdModalOpen(true)}
                  onOpenPdfReport={() => {
                    setPdfRfuScope(null);
                    setPdfModalMode('DAILY');
                    setPdfModalOpen(true);
                  }}
                  copiedWa={copiedWa}
                  readOnly={isReadOnlyViewer}
                />
              </div>
            </div>
          </>
        )}

        {!isScmOnly && activeTab === 'waiting_part' && (
          <SparepartMrTrackingSection
            bdRecords={bdRecords}
            onUpdateBd={handleUpdateBd}
            onOpenWaitingPartPdf={() => {
              setPdfRfuScope(null);
              setPdfModalMode('WAITING_PART');
              setPdfModalOpen(true);
            }}
            onBackToBoard={() => handleTabChange('board')}
            readOnly={isReadOnlyViewer}
          />
        )}

        {(isScmOnly || activeTab === 'scm_role') && (
          <ScmTrackingView
            bdRecords={bdRecords}
            scmTrackingMap={scmTrackingMap}
            isScmOnly={isScmOnly}
            onSaveScmUnit={handleSaveScmUnit}
            onBackToBoard={() => handleTabChange('board')}
            readOnly={isReadOnlyViewer}
          />
        )}

        {!isScmOnly && activeTab === 'dashboard' && (
          <AreaDashboardBdView
            runningUnits={runningUnits}
            bdRecords={bdRecords}
            rfuHistory={rfuHistory}
            totalFleetCount={masterUnits.length}
            targetPaPct={boardMeta.targetPaPct}
            isOwnerOrAdmin={isOwnerOrAdmin}
            onUpdateTargetPa={handleUpdateTargetPa}
            shiftDate={shiftDate}
            onChangeShiftDate={setShiftDate}
            hourlyOverrides={hourlyOverrides}
            onSetHourlyOverride={handleSetHourlyOverride}
            onClearHourlyOverride={handleClearHourlyOverride}
            onCopyWaReport={handleCopyWaReport}
            onExportCsv={() => exportBoardCsv(runningUnits, bdRecords)}
            onOpenPdfReport={() => {
              setPdfRfuScope(null);
              setPdfModalMode('DAILY');
              setPdfModalOpen(true);
            }}
            copiedWa={copiedWa}
            onUpdateBd={handleUpdateBd}
            onBackToBoard={() => handleTabChange('board')}
            onOpenHistoricalTab={() => handleTabChange('historical')}
            readOnly={isReadOnlyViewer}
          />
        )}

        {!isScmOnly && activeTab === 'unit_pa' && (
          <UnitPaDashboardView
            masterUnits={masterUnits}
            bdRecords={bdRecords}
            rfuHistory={rfuHistory}
            targetPaPct={boardMeta.targetPaPct}
            onBackToBoard={() => handleTabChange('board')}
          />
        )}

        {!isScmOnly && activeTab === 'forecast_pa' && (
          <ForecastPaView
            masterUnits={masterUnits}
            bdRecords={bdRecords}
            rfuHistory={rfuHistory}
            targetPaPct={boardMeta.targetPaPct}
            onBackToBoard={() => handleTabChange('board')}
          />
        )}

        {!isScmOnly && activeTab === 'riwayat' && (
          <RfuHistoryView
            history={rfuHistory}
            masterUnits={masterUnits}
            isOwnerOrAdmin={isOwnerOrAdmin}
            onUpdateItem={handleUpdateRfuHistory}
            onAddItem={handleAddRfuHistory}
            onDeleteItem={handleDeleteRfuHistoryItem}
            onExportCsv={(records, isFiltered) =>
              exportRfuHistoryCsv(records, isFiltered ? 'terfilter' : undefined)
            }
            onOpenPdfReport={(scope) => {
              setPdfRfuScope(scope);
              setPdfModalMode('RFU_FILTERED');
              setPdfModalOpen(true);
            }}
            onOpenImportExcel={() => {
              setUploadHistContext('rfu');
              setUploadHistModalOpen(true);
            }}
            onBackToBoard={() => handleTabChange('board')}
            readOnly={isReadOnlyViewer}
            sheetConfigured={Boolean(sheetConfig)}
            autoPushSheets={autoPushSheets}
            hasSheetToken={hasEffectiveSheetAuth}
            sheetAutoSyncState={sheetAutoSyncState}
            sheetSyncErrorMsg={sheetSyncErrorMsg}
            onAuthorizeAutoSync={() => void handleQuickAuthorizeAutoSync()}
            onRetryAutoSync={triggerSheetAutoSync}
            onOpenSpreadsheetModal={() => {
              setSheetModalInitialTab('PULL');
              setSheetModalOpen(true);
            }}
          />
        )}

        {!isScmOnly && activeTab === 'historical' && (
          <HistoricalBdView
            masterUnits={masterUnits}
            bdRecords={bdRecords}
            rfuHistory={rfuHistory}
            onOpenUploadHistorical={() => {
              setUploadHistContext('historical');
              setUploadHistModalOpen(true);
            }}
            onOpenPdfReport={() => {
              setPdfRfuScope(null);
              setPdfModalMode('DAILY');
              setPdfModalOpen(true);
            }}
            onBackToBoard={() => handleTabChange('board')}
            readOnly={isReadOnlyViewer}
          />
        )}
      </main>

      {!isScmOnly && (
        <PdfReportModal
          isOpen={pdfModalOpen}
          onClose={() => {
            setPdfModalOpen(false);
            setPdfRfuScope(null);
          }}
          runningUnits={runningUnits}
          bdRecords={bdRecords}
          rfuHistory={rfuHistory}
          hourlyOverrides={hourlyOverrides}
          totalFleetCount={masterUnits.length}
          targetPaPct={boardMeta.targetPaPct}
          defaultShiftDate={shiftDate}
          preparedByName={membership.displayName}
          defaultMode={pdfModalMode}
          filteredRfuScope={pdfRfuScope}
        />
      )}

      {!isScmOnly && !isReadOnlyViewer && (
        <>
          <InputBdModal
            isOpen={modalOpen}
            initialUnitCode={modalUnitCode}
            runningUnits={runningUnits}
            onClose={() => setModalOpen(false)}
            onSubmit={handleAddBd}
          />

          <MarkRfuModal
            isOpen={Boolean(markRfuRecord)}
            record={markRfuRecord}
            onClose={() => setMarkRfuRecordId(null)}
            onConfirm={handleConfirmMarkRfu}
          />

          <PopulationManagerModal
            isOpen={populationModalOpen && isOwnerOrAdmin}
            masterUnits={masterUnits}
            bdUnitCodesSet={bdUnitCodesSet}
            onClose={() => setPopulationModalOpen(false)}
            onImportPopulation={handleImportPopulation}
            onAddSingleUnit={handleAddNewUnit}
            onUpdateUnitCode={handleUpdateMasterUnitCode}
            onDeleteUnit={handleDeleteMasterUnit}
            onResetDefault={handleResetDefaultPopulation}
          />

          <UploadBdModal
            isOpen={uploadBdModalOpen}
            isOwnerOrAdmin={isOwnerOrAdmin}
            masterUnits={masterUnits}
            bdRecords={bdRecords}
            onClose={() => setUploadBdModalOpen(false)}
            onApplyImport={handleBulkImportBd}
          />

          <UploadHistoricalBdModal
            isOpen={uploadHistModalOpen}
            isOwnerOrAdmin={isOwnerOrAdmin}
            masterUnits={masterUnits}
            existingRfuHistory={rfuHistory}
            context={uploadHistContext}
            onClose={() => setUploadHistModalOpen(false)}
            onApplyImport={handleBulkImportHistorical}
          />

          <AuditLogModal
            isOpen={auditModalOpen}
            entries={auditLogs}
            onClose={() => setAuditModalOpen(false)}
          />

          <TeamManagementModal
            isOpen={teamModalOpen}
            workspace={workspaceInfo}
            membership={membership}
            isOwnerOrAdmin={isOwnerOrAdmin}
            currentUserUid={currentUser.uid}
            ownerUid={effectiveOwnerUid}
            hasLocalMigrationData={localSnapshot.hasData}
            localSummaryText={localSnapshot.summaryText}
            onClose={() => setTeamModalOpen(false)}
            onLoadTeamDetails={async () => {
              const [membersRes, invitesRes, allowedRes] = await Promise.allSettled([
                listWorkspaceMembers(workspaceId, effectiveOwnerUid),
                listWorkspaceInvites(workspaceId, effectiveOwnerUid),
                listAllowedEmails(workspaceId, effectiveOwnerUid),
              ]);
              return {
                members: membersRes.status === 'fulfilled' ? membersRes.value : [],
                invites: invitesRes.status === 'fulfilled' ? invitesRes.value : [],
                allowedEmails: allowedRes.status === 'fulfilled' ? allowedRes.value : [],
              };
            }}
            onCreateInviteCode={async (role) => {
              const created = await createNewInviteCode(
                workspaceId,
                effectiveOwnerUid,
                currentUser,
                role
              );
              showToast(
                role === 'scm'
                  ? `Kode undangan khusus Team SCM dibuat: ${created.code}`
                  : role === 'viewer'
                  ? `Kode undangan Pengunjung (Hanya Lihat) dibuat: ${created.code}`
                  : `Kode undangan Operator dibuat: ${created.code}`
              );
              return created;
            }}
            onToggleInviteActive={async (code, active) => {
              await setInviteActiveState(workspaceId, code, active);
            }}
            onAllowEmail={async (email, role) => {
              const added = await allowEmailInWorkspace(
                workspaceId,
                effectiveOwnerUid,
                email,
                role,
                currentUser
              );
              const roleLabel =
                role === 'admin'
                  ? 'Admin'
                  : role === 'scm'
                  ? 'SCM'
                  : role === 'viewer'
                  ? 'Pengunjung (Hanya Lihat)'
                  : 'Operator';
              logAudit({
                actionType: 'TEAM_ROLE',
                summary: `Mendaftarkan email rekan kerja (${added.email}) sebagai ${roleLabel}`,
              });
              showToast(`Email ${added.email} diizinkan masuk otomatis sebagai ${roleLabel}.`);
              return added;
            }}
            onRemoveAllowedEmail={async (emailHash) => {
              await removeAllowedEmail(workspaceId, emailHash);
              logAudit({
                actionType: 'TEAM_ROLE',
                summary: 'Menghapus email dari daftar akses langsung tim',
              });
              showToast('Email dihapus dari daftar akses langsung.');
            }}
            onUpdateMemberRole={async (memberUid, nextRole) => {
              await updateWorkspaceMemberRole(workspaceId, memberUid, nextRole);
              const roleLabel =
                nextRole === 'admin'
                  ? 'Admin'
                  : nextRole === 'scm'
                  ? 'SCM'
                  : nextRole === 'viewer'
                  ? 'Pengunjung (Hanya Lihat)'
                  : 'Operator';
              logAudit({
                actionType: 'TEAM_ROLE',
                summary: `Mengubah peran anggota tim menjadi ${roleLabel}`,
              });
              showToast(`Peran anggota diperbarui menjadi ${roleLabel}.`);
            }}
            onRemoveMember={async (memberUid) => {
              await removeWorkspaceMember(workspaceId, memberUid);
              logAudit({
                actionType: 'TEAM_ROLE',
                summary: `Mencabut akses seorang anggota tim dari workspace`,
              });
              showToast('Akses anggota tim dicabut.');
            }}
            onMigrateLocalToCloud={handleMigrateLocalToCloud}
          />

          <SpreadsheetLinkModal
            isOpen={sheetModalOpen}
            onClose={() => setSheetModalOpen(false)}
            isOwnerOrAdmin={isOwnerOrAdmin}
            sheetConfig={sheetConfig}
            masterUnits={masterUnits}
            runningUnits={runningUnits}
            bdRecords={bdRecords}
            rfuHistory={rfuHistory}
            hourlyOverrides={hourlyOverrides}
            scmTrackingMap={scmTrackingMap}
            auditLogs={auditLogs}
            targetPaPct={boardMeta.targetPaPct}
            activeShiftDate={shiftDate}
            autoCheckEnabled={autoCheckSheets}
            onToggleAutoCheck={handleToggleAutoCheckSheets}
            autoPushEnabled={autoPushSheets}
            onToggleAutoPush={handleToggleAutoPushSheets}
            onGoogleAuthorized={() => {
              setHasSheetToken(true);
              setSheetSyncErrorMsg(null);
              setSheetAutoSyncState('IDLE');
              if (
                sheetConfig &&
                autoPushSheets &&
                (!sheetPullPreview || sheetPullPreview.totalChanges === 0)
              ) {
                triggerSheetAutoSync();
              }
            }}
            lastSyncErrorMsg={sheetSyncErrorMsg}
            initialTab={sheetModalInitialTab}
            externalPreview={sheetPullPreview}
            onUpdateExternalPreview={setSheetPullPreview}
            onApplyPulledChanges={handleApplyPulledChanges}
            onSaveInitialSheetConfig={async (payload) => {
              await saveInitialSheetConfigCloud(workspaceId, payload, currentUser);
              setSheetSyncErrorMsg(null);
              setSheetAutoSyncState('SYNCED');
              logAudit({
                actionType: 'SHEET_SYNC',
                summary: `Menyiapkan 1 Link Spreadsheet resmi (${payload.lastRowSummary})`,
              });
              showToast('1 Link Spreadsheet resmi berhasil disimpan untuk tim.');
            }}
            onUpdateSheetSyncStatus={async (payload) => {
              await updateSheetSyncStatusCloud(workspaceId, payload, currentUser);
              setSheetSyncErrorMsg(null);
              setSheetAutoSyncState('SYNCED');
              logAudit({
                actionType: 'SHEET_SYNC',
                summary: `Sinkronisasi data ke Spreadsheet resmi (${payload.lastRowSummary})`,
              });
              showToast('Seluruh data berhasil disinkronkan ke Link Spreadsheet.');
            }}
            onSaveAppsScriptConfig={async (payload) => {
              await updateSheetAppsScriptConfigCloud(workspaceId, payload);
              setSheetSyncErrorMsg(null);
              logAudit({
                actionType: 'SHEET_SYNC',
                summary: payload.appsScriptUrl
                  ? 'Mengaktifkan Mode Auto-Sync Tanpa Login (Apps Script Bridge)'
                  : 'Menonaktifkan Mode Apps Script Bridge Spreadsheet',
              });
              if (payload.appsScriptUrl) {
                setSheetAutoSyncState('SYNCED');
              }
            }}
          />
        </>
      )}

      <MobileBottomNav
        activeTab={activeTab}
        bdCount={bdRecords.length}
        rfuCount={rfuHistory.length}
        waitingPartCount={partTrackCount}
        scmB1Count={scmB1Count}
        isScmOnly={isScmOnly}
        isReadOnlyViewer={isReadOnlyViewer}
        onChangeTab={handleTabChange}
        onOpenInputModal={() => handleOpenModalForUnit(null)}
      />

      {toastMsg && (
        <div
          role="status"
          aria-live="polite"
          className="no-print fixed bottom-20 md:bottom-5 left-3 right-3 sm:left-auto sm:right-5 z-50 bg-slate-900 dark:bg-slate-800 text-white text-xs font-medium px-4 py-2.5 rounded-md shadow-lg border border-slate-700 dark:border-slate-600 text-center sm:text-left"
        >
          {toastMsg}
        </div>
      )}
    </div>
  );
}
