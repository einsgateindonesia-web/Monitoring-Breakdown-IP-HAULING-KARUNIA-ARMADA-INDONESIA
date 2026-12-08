export type FleetGroup = 'PMSC' | 'PMVV' | 'LAINNYA';

export type BdStatus =
  | 'BS'
  | 'B0'
  | 'B1'
  | 'B2'
  | 'B3'
  | 'B4'
  | 'B5'
  | 'B6'
  | 'B7'
  | 'B8'
  | 'B9'
  | 'B10';

export type PartStatus =
  | ''
  | 'WAITING_PR_PO'
  | 'PR_CREATED'
  | 'ORDERED'
  | 'IN_TRANSIT'
  | 'READY_WAREHOUSE'
  | 'INSTALLED';

export type WorkspaceRole = 'admin' | 'operator' | 'scm' | 'viewer';

export interface PartProcurementLine {
  id: string;
  item?: string;
  mr: string;
  prPo: string;
  status: string;
  vendor?: string;
  eta?: string;
}

export interface ScmPartTrackingRecord {
  bdId: string;
  unitCode: string;
  lines: PartProcurementLine[];
  scmNote: string;
  updatedAt: string;
  updatedByName?: string;
}

export interface FleetUnit {
  id: string;
  code: string;
  fleetGroup: FleetGroup;
  orderIndex: number;
}

export interface BreakdownRecord {
  id: string;
  unitCode: string;
  fleetGroup: FleetGroup;
  jamBd: string; // HH:mm format
  tanggalBd: string; // YYYY-MM-DD
  hm?: string;
  km?: string;
  lokasi: string;
  mrNumbers: string[];
  prNumber?: string;
  poNumber?: string;
  partName?: string;
  partLines?: PartProcurementLine[];
  keterangan: string;
  komponen?: string;
  subKomponen?: string;
  detailSubKomponen?: string;
  activityPerbaikan?: string;
  status: BdStatus;
  picMekanik?: string;
  etr?: string; // HH:mm estimasi ready
  etrNote?: string; // Keterangan estimasi ready (Troubleshooting, Recommended Part, dll.)
  partStatus?: PartStatus;
  partNote?: string;
  waitingPartStartedAt?: string; // ISO timestamp when waiting part started (B1 / waiting part status)
  waitingPartAccumulatedMinutes?: number; // Completed waiting-part duration in minutes
  updatedAt: string;
}

export interface RfuHistoryRecord {
  id: string;
  unitCode: string;
  fleetGroup: FleetGroup;
  jamBd: string;
  tanggalBd: string;
  jamRfu: string;
  tanggalRfu: string;
  hm?: string;
  km?: string;
  lokasi: string;
  mrNumbers: string[];
  prNumber?: string;
  poNumber?: string;
  partName?: string;
  partLines?: PartProcurementLine[];
  keterangan: string; // Keterangan Problem
  komponen: string;
  subKomponen: string;
  detailSubKomponen: string;
  activityPerbaikan: string;
  lastStatus: BdStatus;
  picMekanik?: string;
  etr?: string;
  etrNote?: string;
  partStatus?: PartStatus;
  waitingPartMinutes?: number;
}

export type ActiveTab =
  | 'board'
  | 'waiting_part'
  | 'scm_role'
  | 'dashboard'
  | 'unit_pa'
  | 'forecast_pa'
  | 'riwayat'
  | 'historical';

export interface HourlySlotOverride {
  key: string; // `${shiftDate}__${slotIndex}`
  shiftDate: string; // YYYY-MM-DD
  slotIndex: number; // 0..24 (0 = 06:00 Shift 1, 12 = 18:00 Shift 2, 24 = 06:00 Akhir Shift 2)
  totalPopulasi: number;
  bdCount: number;
  updatedAt: string;
}

export interface HourlyMonitoringRow {
  key: string;
  slotIndex: number;
  hourLabel: string; // "06:00", "07:00", ...
  calendarDate: string; // YYYY-MM-DD
  shiftLabel: 'Shift 1' | 'Shift 2' | 'Akhir Shift 2';
  isElapsed: boolean;
  isCurrentHour: boolean;
  isManual: boolean;
  totalPopulasi: number;
  runningCount: number;
  bdCount: number;
  paPct: number;
  bdUnitCodes: string[];
}

export type AuditActionType =
  | 'INPUT_BD'
  | 'UPDATE_BD'
  | 'MARK_RFU'
  | 'CANCEL_BD'
  | 'IMPORT_BD'
  | 'UPDATE_PART'
  | 'HOURLY_OVERRIDE'
  | 'RFU_HISTORY'
  | 'FLEET_MASTER'
  | 'TARGET_PA'
  | 'TEAM_ROLE'
  | 'SHEET_SYNC';

export interface WorkspaceSheetConfig {
  spreadsheetId: string;
  spreadsheetUrl: string;
  spreadsheetTitle: string;
  createdByUid: string;
  createdByName: string;
  lastSyncedAt: string;
  lastSyncedByUid: string;
  lastSyncedByName: string;
  lastRowSummary: string;
  appsScriptUrl?: string;
  appsScriptSecret?: string;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string; // ISO string
  actorUid: string;
  actorName: string;
  actionType: AuditActionType;
  summary: string;
  unitCode?: string;
}
