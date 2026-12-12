import {
  BreakdownRecord,
  HourlySlotOverride,
  RfuHistoryRecord,
  ScmPartTrackingRecord,
} from '../types/fleet';
import { getMonthKeyFromDate } from './workspaceService';

export interface OutboxUpsertBdItem {
  record: BreakdownRecord;
  savedAtMs: number;
}

export interface OutboxDeleteBdItem {
  ids: string[];
  unitCode: string;
  savedAtMs: number;
}

export interface OutboxUpsertScmItem {
  record: ScmPartTrackingRecord;
  savedAtMs: number;
}

export interface OutboxUpsertRfuItem {
  record: RfuHistoryRecord;
  rfuMonths: string[];
  savedAtMs: number;
}

export interface OutboxDeleteRfuItem {
  record: RfuHistoryRecord;
  shardKey?: string;
  savedAtMs: number;
}

export interface OutboxSetHourlyItem {
  override: HourlySlotOverride;
  hourlyMonths: string[];
  savedAtMs: number;
}

export interface OutboxClearHourlyItem {
  key: string;
  savedAtMs: number;
}

export interface OfflineOutboxState {
  upsertBd: Record<string, OutboxUpsertBdItem>;
  deleteBd: Record<string, OutboxDeleteBdItem>;
  upsertScm: Record<string, OutboxUpsertScmItem>;
  upsertRfu: Record<string, OutboxUpsertRfuItem>;
  deleteRfu: Record<string, OutboxDeleteRfuItem>;
  setHourly: Record<string, OutboxSetHourlyItem>;
  clearHourly: Record<string, OutboxClearHourlyItem>;
}

const OUTBOX_KEY_PREFIX = 'fleetbd_offline_outbox_v1_';

function createEmptyOutbox(): OfflineOutboxState {
  return {
    upsertBd: {},
    deleteBd: {},
    upsertScm: {},
    upsertRfu: {},
    deleteRfu: {},
    setHourly: {},
    clearHourly: {},
  };
}

function getStorageKey(workspaceId: string): string {
  const safeWs = (workspaceId || 'ip-hauling-kai').trim() || 'ip-hauling-kai';
  return `${OUTBOX_KEY_PREFIX}${safeWs}`;
}

export function readOfflineOutbox(workspaceId: string): OfflineOutboxState {
  if (typeof localStorage === 'undefined') return createEmptyOutbox();
  try {
    const raw = localStorage.getItem(getStorageKey(workspaceId));
    if (!raw) return createEmptyOutbox();
    const parsed = JSON.parse(raw) as Partial<OfflineOutboxState> | null;
    if (!parsed || typeof parsed !== 'object') return createEmptyOutbox();
    return {
      upsertBd: parsed.upsertBd && typeof parsed.upsertBd === 'object' ? parsed.upsertBd : {},
      deleteBd: parsed.deleteBd && typeof parsed.deleteBd === 'object' ? parsed.deleteBd : {},
      upsertScm: parsed.upsertScm && typeof parsed.upsertScm === 'object' ? parsed.upsertScm : {},
      upsertRfu: parsed.upsertRfu && typeof parsed.upsertRfu === 'object' ? parsed.upsertRfu : {},
      deleteRfu: parsed.deleteRfu && typeof parsed.deleteRfu === 'object' ? parsed.deleteRfu : {},
      setHourly: parsed.setHourly && typeof parsed.setHourly === 'object' ? parsed.setHourly : {},
      clearHourly:
        parsed.clearHourly && typeof parsed.clearHourly === 'object' ? parsed.clearHourly : {},
    };
  } catch {
    return createEmptyOutbox();
  }
}

export function countOfflineOutboxItems(outbox: OfflineOutboxState): number {
  return (
    Object.keys(outbox.upsertBd).length +
    Object.keys(outbox.deleteBd).length +
    Object.keys(outbox.upsertScm).length +
    Object.keys(outbox.upsertRfu).length +
    Object.keys(outbox.deleteRfu).length +
    Object.keys(outbox.setHourly).length +
    Object.keys(outbox.clearHourly).length
  );
}

function writeOfflineOutbox(workspaceId: string, outbox: OfflineOutboxState): number {
  const count = countOfflineOutboxItems(outbox);
  if (typeof localStorage === 'undefined') return count;
  try {
    const key = getStorageKey(workspaceId);
    if (count === 0) {
      localStorage.removeItem(key);
    } else {
      localStorage.setItem(key, JSON.stringify(outbox));
    }
  } catch {
    // Ignore storage quota / private mode error
  }
  return count;
}

export function clearOfflineOutbox(workspaceId: string): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(getStorageKey(workspaceId));
  } catch {
    // Ignore
  }
}

export function recordOutboxUpsertBd(workspaceId: string, record: BreakdownRecord): number {
  const outbox = readOfflineOutbox(workspaceId);
  const unitUpper = record.unitCode.trim().toUpperCase();
  if (unitUpper && outbox.deleteBd[unitUpper]) {
    delete outbox.deleteBd[unitUpper];
  }
  outbox.upsertBd[record.id] = {
    record,
    savedAtMs: Date.now(),
  };
  return writeOfflineOutbox(workspaceId, outbox);
}

export function ackOutboxUpsertBd(
  workspaceId: string,
  id: string,
  expectedUpdatedAt: string
): number {
  const outbox = readOfflineOutbox(workspaceId);
  const current = outbox.upsertBd[id];
  if (!current) return countOfflineOutboxItems(outbox);
  if (current.record.updatedAt !== expectedUpdatedAt) {
    return countOfflineOutboxItems(outbox);
  }
  delete outbox.upsertBd[id];
  return writeOfflineOutbox(workspaceId, outbox);
}

export function recordOutboxDeleteBd(
  workspaceId: string,
  ids: string[],
  unitCode: string
): number {
  const outbox = readOfflineOutbox(workspaceId);
  const unitUpper = unitCode.trim().toUpperCase();
  const idSet = new Set(ids);
  for (const [bdId, entry] of Object.entries(outbox.upsertBd)) {
    if (idSet.has(bdId) || entry.record.unitCode.trim().toUpperCase() === unitUpper) {
      delete outbox.upsertBd[bdId];
    }
  }
  for (const bdId of ids) {
    delete outbox.upsertScm[bdId];
  }
  if (unitUpper) {
    outbox.deleteBd[unitUpper] = {
      ids,
      unitCode,
      savedAtMs: Date.now(),
    };
  }
  return writeOfflineOutbox(workspaceId, outbox);
}

export function ackOutboxDeleteBd(
  workspaceId: string,
  unitCode: string,
  savedAtMsLimit?: number
): number {
  const outbox = readOfflineOutbox(workspaceId);
  const unitUpper = unitCode.trim().toUpperCase();
  const current = outbox.deleteBd[unitUpper];
  if (!current) return countOfflineOutboxItems(outbox);
  if (savedAtMsLimit !== undefined && current.savedAtMs > savedAtMsLimit) {
    return countOfflineOutboxItems(outbox);
  }
  delete outbox.deleteBd[unitUpper];
  return writeOfflineOutbox(workspaceId, outbox);
}

export function recordOutboxUpsertScm(
  workspaceId: string,
  record: ScmPartTrackingRecord
): number {
  const outbox = readOfflineOutbox(workspaceId);
  outbox.upsertScm[record.bdId] = {
    record,
    savedAtMs: Date.now(),
  };
  return writeOfflineOutbox(workspaceId, outbox);
}

export function ackOutboxUpsertScm(
  workspaceId: string,
  bdId: string,
  expectedUpdatedAt: string
): number {
  const outbox = readOfflineOutbox(workspaceId);
  const current = outbox.upsertScm[bdId];
  if (!current) return countOfflineOutboxItems(outbox);
  if (current.record.updatedAt !== expectedUpdatedAt) {
    return countOfflineOutboxItems(outbox);
  }
  delete outbox.upsertScm[bdId];
  return writeOfflineOutbox(workspaceId, outbox);
}

export function recordOutboxUpsertRfu(
  workspaceId: string,
  record: RfuHistoryRecord,
  rfuMonths: string[]
): number {
  const outbox = readOfflineOutbox(workspaceId);
  delete outbox.deleteRfu[record.id];
  outbox.upsertRfu[record.id] = {
    record,
    rfuMonths,
    savedAtMs: Date.now(),
  };
  return writeOfflineOutbox(workspaceId, outbox);
}

export function ackOutboxUpsertRfu(
  workspaceId: string,
  id: string,
  savedAtMsLimit?: number
): number {
  const outbox = readOfflineOutbox(workspaceId);
  const current = outbox.upsertRfu[id];
  if (!current) return countOfflineOutboxItems(outbox);
  if (savedAtMsLimit !== undefined && current.savedAtMs > savedAtMsLimit) {
    return countOfflineOutboxItems(outbox);
  }
  delete outbox.upsertRfu[id];
  return writeOfflineOutbox(workspaceId, outbox);
}

export function recordOutboxDeleteRfu(
  workspaceId: string,
  record: RfuHistoryRecord,
  shardKey?: string
): number {
  const outbox = readOfflineOutbox(workspaceId);
  delete outbox.upsertRfu[record.id];
  outbox.deleteRfu[record.id] = {
    record,
    shardKey,
    savedAtMs: Date.now(),
  };
  return writeOfflineOutbox(workspaceId, outbox);
}

export function ackOutboxDeleteRfu(
  workspaceId: string,
  id: string,
  savedAtMsLimit?: number
): number {
  const outbox = readOfflineOutbox(workspaceId);
  const current = outbox.deleteRfu[id];
  if (!current) return countOfflineOutboxItems(outbox);
  if (savedAtMsLimit !== undefined && current.savedAtMs > savedAtMsLimit) {
    return countOfflineOutboxItems(outbox);
  }
  delete outbox.deleteRfu[id];
  return writeOfflineOutbox(workspaceId, outbox);
}

export function recordOutboxSetHourly(
  workspaceId: string,
  override: HourlySlotOverride,
  hourlyMonths: string[]
): number {
  const outbox = readOfflineOutbox(workspaceId);
  delete outbox.clearHourly[override.key];
  outbox.setHourly[override.key] = {
    override,
    hourlyMonths,
    savedAtMs: Date.now(),
  };
  return writeOfflineOutbox(workspaceId, outbox);
}

export function ackOutboxSetHourly(
  workspaceId: string,
  key: string,
  expectedUpdatedAt: string
): number {
  const outbox = readOfflineOutbox(workspaceId);
  const current = outbox.setHourly[key];
  if (!current) return countOfflineOutboxItems(outbox);
  if (current.override.updatedAt !== expectedUpdatedAt) {
    return countOfflineOutboxItems(outbox);
  }
  delete outbox.setHourly[key];
  return writeOfflineOutbox(workspaceId, outbox);
}

export function recordOutboxClearHourly(workspaceId: string, key: string): number {
  const outbox = readOfflineOutbox(workspaceId);
  delete outbox.setHourly[key];
  outbox.clearHourly[key] = {
    key,
    savedAtMs: Date.now(),
  };
  return writeOfflineOutbox(workspaceId, outbox);
}

export function ackOutboxClearHourly(
  workspaceId: string,
  key: string,
  savedAtMsLimit?: number
): number {
  const outbox = readOfflineOutbox(workspaceId);
  const current = outbox.clearHourly[key];
  if (!current) return countOfflineOutboxItems(outbox);
  if (savedAtMsLimit !== undefined && current.savedAtMs > savedAtMsLimit) {
    return countOfflineOutboxItems(outbox);
  }
  delete outbox.clearHourly[key];
  return writeOfflineOutbox(workspaceId, outbox);
}

export function applyOutboxToBdRecords(
  serverRecords: BreakdownRecord[],
  outbox: OfflineOutboxState
): BreakdownRecord[] {
  const deletedUnits = new Set(Object.keys(outbox.deleteBd));
  const deletedIds = new Set<string>();
  for (const d of Object.values(outbox.deleteBd)) {
    for (const id of d.ids) deletedIds.add(id);
  }

  let next = serverRecords.filter(
    (rec) => !deletedIds.has(rec.id) && !deletedUnits.has(rec.unitCode.trim().toUpperCase())
  );

  const upsertEntries = Object.values(outbox.upsertBd);
  if (upsertEntries.length === 0) return next;

  const byId = new Map(upsertEntries.map((item) => [item.record.id, item.record]));
  const seenIds = new Set<string>();
  next = next.map((rec) => {
    const localRec = byId.get(rec.id);
    if (!localRec) return rec;
    seenIds.add(rec.id);
    return localRec;
  });

  const extra: BreakdownRecord[] = [];
  for (const item of upsertEntries) {
    if (!seenIds.has(item.record.id)) {
      extra.push(item.record);
    }
  }
  return extra.length > 0 ? [...extra, ...next] : next;
}

export function applyOutboxToScmMap(
  serverMap: Record<string, ScmPartTrackingRecord>,
  outbox: OfflineOutboxState
): Record<string, ScmPartTrackingRecord> {
  const entries = Object.values(outbox.upsertScm);
  const deletedIds = new Set<string>();
  for (const d of Object.values(outbox.deleteBd)) {
    for (const id of d.ids) deletedIds.add(id);
  }
  if (entries.length === 0 && deletedIds.size === 0) return serverMap;

  const next = { ...serverMap };
  for (const id of deletedIds) {
    delete next[id];
  }
  for (const item of entries) {
    next[item.record.bdId] = item.record;
  }
  return next;
}

export function applyOutboxToRfuMonthMap(
  monthKey: string,
  serverMonthMap: Record<string, RfuHistoryRecord>,
  outbox: OfflineOutboxState
): Record<string, RfuHistoryRecord> {
  const next = { ...serverMonthMap };
  for (const del of Object.values(outbox.deleteRfu)) {
    delete next[del.record.id];
  }
  for (const up of Object.values(outbox.upsertRfu)) {
    const recMonth = getMonthKeyFromDate(up.record.tanggalRfu);
    if (monthKey === recMonth || monthKey.startsWith(`${recMonth}__`)) {
      next[up.record.id] = up.record;
    }
  }
  return next;
}

export function applyOutboxToHourlyMonthMap(
  monthKey: string,
  serverMonthMap: Record<string, HourlySlotOverride>,
  outbox: OfflineOutboxState
): Record<string, HourlySlotOverride> {
  const next = { ...serverMonthMap };
  for (const clr of Object.values(outbox.clearHourly)) {
    delete next[clr.key];
  }
  for (const item of Object.values(outbox.setHourly)) {
    const recMonth = getMonthKeyFromDate(item.override.shiftDate);
    if (recMonth === monthKey) {
      next[item.override.key] = item.override;
    }
  }
  return next;
}
