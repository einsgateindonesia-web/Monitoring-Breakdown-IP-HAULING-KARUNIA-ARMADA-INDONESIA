import { User } from 'firebase/auth';
import {
  arrayUnion,
  collection,
  deleteDoc,
  deleteField,
  doc,
  enableNetwork,
  getDoc,
  getDocFromServer,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  Unsubscribe,
  updateDoc,
  where,
} from 'firebase/firestore';
import { INITIAL_FLEET_UNITS, normalizePartStatus } from '../data/initialUnits';
import {
  BLUEPRINT_LIMITS,
  BOOTSTRAPPED_ADMIN_EMAIL,
  db,
  DEFAULT_WORKSPACE_ID,
  DEFAULT_WORKSPACE_NAME,
  handleFirestoreError,
  hashNormalizedEmail,
  OperationType,
  sanitizeDisplayName,
  sanitizeId,
} from '../firebase';
import {
  AuditLogEntry,
  BreakdownRecord,
  FleetUnit,
  HourlySlotOverride,
  RfuHistoryRecord,
  ScmPartTrackingRecord,
  WorkspaceRole,
  WorkspaceSheetConfig,
} from '../types/fleet';
import {
  cleanPartLineItem,
  getCurrentDateYYYYMMDD,
  normalizeMrList,
} from '../utils/fleetUtils';

export function normalizeWorkspaceRole(raw: unknown): WorkspaceRole {
  if (raw === 'admin') return 'admin';
  if (raw === 'scm') return 'scm';
  if (raw === 'viewer') return 'viewer';
  return 'operator';
}

export interface WorkspaceMemberInfo {
  uid: string;
  workspaceId: string;
  ownerUid: string;
  displayName: string;
  role: WorkspaceRole;
  inviteCode: string;
  joinedAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export type InviteRole = 'operator' | 'scm' | 'viewer';

export interface WorkspaceInviteInfo {
  code: string;
  workspaceId: string;
  ownerUid: string;
  role: InviteRole;
  active: boolean;
  createdByUid: string;
}

export interface WorkspaceAllowedEmailInfo {
  emailHash: string;
  email: string;
  workspaceId: string;
  ownerUid: string;
  role: WorkspaceRole;
  addedByUid: string;
  addedByName: string;
}

export interface WorkspaceInfo {
  id: string;
  name: string;
  ownerUid: string;
}

export interface BoardMetaState {
  rfuMonths: string[];
  hourlyMonths: string[];
  targetPaPct: number;
}

export interface SyncActor {
  uid: string;
  displayName: string;
}

export interface SnapshotSyncMeta {
  updatedByName?: string;
  hasPendingWrites?: boolean;
  fromCache?: boolean;
  rawIdsByUnit?: Record<string, string[]>;
}

const MAX_RFU_PER_SHARD = 320;
const MAX_RFU_SHARD_BYTES = 450_000;

function estimateJsonBytes(value: unknown): number {
  try {
    return JSON.stringify(value).length;
  } catch {
    return 1024;
  }
}

function isNotFoundFirestoreError(err: unknown): boolean {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code ?? '')
      : '';
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return code === 'not-found' || msg.toLowerCase().includes('no document to update');
}

export function getBaseMonthFromShardKey(shardKey: string): string {
  const match = shardKey.trim().match(/^(\d{4}-\d{2})/);
  return match ? match[1] : getMonthKeyFromDate(shardKey);
}

const DEFAULT_INVITE_CODE = 'KAI-IPHAULING';
export const DEFAULT_SCM_INVITE_CODE = 'KAI-SCM';
export const DEFAULT_VIEWER_INVITE_CODE = 'KAI-VIEWER';

function toActor(user: User): SyncActor {
  return {
    uid: user.uid,
    displayName: sanitizeDisplayName(user.displayName, user.email),
  };
}

export function cleanFleetUnit(unit: FleetUnit): FleetUnit {
  return {
    id: sanitizeId(unit.id || `unit-${Date.now()}`),
    code: String(unit.code ?? '').trim().toUpperCase().slice(0, 40),
    fleetGroup: unit.fleetGroup,
    orderIndex: Number.isFinite(unit.orderIndex) ? unit.orderIndex : 0,
  };
}

export function cleanBreakdownRecord(rec: BreakdownRecord): BreakdownRecord {
  const accMins =
    typeof rec.waitingPartAccumulatedMinutes === 'number' &&
    Number.isFinite(rec.waitingPartAccumulatedMinutes)
      ? Math.max(0, Math.min(60 * 24 * 365, Math.round(rec.waitingPartAccumulatedMinutes)))
      : 0;

  return {
    id: sanitizeId(rec.id || `bd-${Date.now()}`),
    unitCode: String(rec.unitCode ?? '').trim().toUpperCase().slice(0, 40),
    fleetGroup: rec.fleetGroup,
    jamBd: String(rec.jamBd ?? '').slice(0, 10),
    tanggalBd: String(rec.tanggalBd ?? '').slice(0, 16),
    hm: String(rec.hm ?? '').trim().slice(0, 30),
    km: String(rec.km ?? '').trim().slice(0, 30),
    lokasi: String(rec.lokasi ?? '').slice(0, 160),
    mrNumbers: normalizeMrList(rec.mrNumbers).slice(0, 30),
    prNumber: String(rec.prNumber ?? '').trim().toUpperCase().slice(0, 120),
    poNumber: String(rec.poNumber ?? '').trim().toUpperCase().slice(0, 120),
    partName: String(rec.partName ?? '').slice(0, 160),
    partLines: Array.isArray(rec.partLines)
      ? rec.partLines.slice(0, 40).map((pl, idx) => cleanPartLineItem(pl, idx))
      : [],
    keterangan: String(rec.keterangan ?? '').slice(0, 500),
    komponen: String(rec.komponen ?? '').slice(0, 120),
    subKomponen: String(rec.subKomponen ?? '').slice(0, 120),
    detailSubKomponen: String(rec.detailSubKomponen ?? '').slice(0, 160),
    activityPerbaikan: String(rec.activityPerbaikan ?? '').slice(0, 4000),
    status: rec.status,
    picMekanik: String(rec.picMekanik ?? '').slice(0, 80),
    etr: String(rec.etr ?? '').slice(0, 10),
    etrNote: String(rec.etrNote ?? '').trim().slice(0, 160),
    partStatus: normalizePartStatus(rec.partStatus),
    partNote: String(rec.partNote ?? '').slice(0, 300),
    waitingPartStartedAt: String(rec.waitingPartStartedAt ?? '').slice(0, 40),
    waitingPartAccumulatedMinutes: accMins,
    updatedAt: String(rec.updatedAt ?? new Date().toISOString()).slice(0, 40),
  };
}

export function cleanRfuRecord(rec: RfuHistoryRecord): RfuHistoryRecord {
  const waitMins =
    typeof rec.waitingPartMinutes === 'number' && Number.isFinite(rec.waitingPartMinutes)
      ? Math.max(0, Math.min(60 * 24 * 365, Math.round(rec.waitingPartMinutes)))
      : 0;

  return {
    id: sanitizeId(rec.id || `rfu-${Date.now()}`),
    unitCode: String(rec.unitCode ?? '').trim().toUpperCase().slice(0, 40),
    fleetGroup: rec.fleetGroup,
    jamBd: String(rec.jamBd ?? '').slice(0, 10),
    tanggalBd: String(rec.tanggalBd ?? '').slice(0, 16),
    jamRfu: String(rec.jamRfu ?? '').slice(0, 10),
    tanggalRfu: String(rec.tanggalRfu ?? '').slice(0, 16),
    hm: String(rec.hm ?? '').trim().slice(0, 30),
    km: String(rec.km ?? '').trim().slice(0, 30),
    lokasi: String(rec.lokasi ?? '').slice(0, 160),
    mrNumbers: normalizeMrList(rec.mrNumbers).slice(0, 30),
    prNumber: String(rec.prNumber ?? '').trim().toUpperCase().slice(0, 120),
    poNumber: String(rec.poNumber ?? '').trim().toUpperCase().slice(0, 120),
    partName: String(rec.partName ?? '').slice(0, 160),
    partLines: Array.isArray(rec.partLines)
      ? rec.partLines.slice(0, 40).map((pl, idx) => cleanPartLineItem(pl, idx))
      : [],
    keterangan: String(rec.keterangan ?? '').slice(0, 500),
    komponen: String(rec.komponen ?? '').slice(0, 120),
    subKomponen: String(rec.subKomponen ?? '').slice(0, 120),
    detailSubKomponen: String(rec.detailSubKomponen ?? '').slice(0, 160),
    activityPerbaikan: String(rec.activityPerbaikan ?? '').slice(0, 4000),
    lastStatus: rec.lastStatus,
    picMekanik: String(rec.picMekanik ?? '').slice(0, 80),
    etr: String(rec.etr ?? '').slice(0, 10),
    etrNote: String(rec.etrNote ?? '').trim().slice(0, 160),
    partStatus: normalizePartStatus(rec.partStatus),
    waitingPartMinutes: waitMins,
  };
}

export function cleanHourlyOverride(ov: HourlySlotOverride): HourlySlotOverride {
  return {
    key: sanitizeId(ov.key),
    shiftDate: String(ov.shiftDate ?? '').slice(0, 16),
    slotIndex: Number.isFinite(ov.slotIndex) ? ov.slotIndex : 0,
    totalPopulasi: Number.isFinite(ov.totalPopulasi) ? ov.totalPopulasi : 0,
    bdCount: Number.isFinite(ov.bdCount) ? ov.bdCount : 0,
    updatedAt: String(ov.updatedAt ?? new Date().toISOString()).slice(0, 40),
  };
}

export function getMonthKeyFromDate(dateStr?: string): string {
  const candidate = (dateStr ?? '').trim().slice(0, 7);
  if (/^\d{4}-\d{2}$/.test(candidate)) return candidate;
  return getCurrentDateYYYYMMDD().slice(0, 7);
}

export function isBootstrappedAdminUser(user: User | null): boolean {
  return Boolean(
    user &&
      user.emailVerified &&
      user.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase()
  );
}

export async function syncUserProfile(user: User): Promise<void> {
  const displayName = sanitizeDisplayName(user.displayName, user.email);
  const email = (user.email ?? '').trim().slice(0, BLUEPRINT_LIMITS.maxEmailLength);
  const publicPath = `users/${user.uid}`;
  const privatePath = `users/${user.uid}/private/info`;

  try {
    const publicRef = doc(db, 'users', user.uid);
    const existingPublic = await getDoc(publicRef);
    if (!existingPublic.exists()) {
      await setDoc(publicRef, {
        uid: user.uid,
        displayName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else if (existingPublic.data()?.displayName !== displayName) {
      await updateDoc(publicRef, {
        displayName,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, publicPath);
  }

  if (email) {
    try {
      const privateRef = doc(db, 'users', user.uid, 'private', 'info');
      const existingPrivate = await getDoc(privateRef);
      if (!existingPrivate.exists()) {
        await setDoc(privateRef, {
          uid: user.uid,
          email,
          updatedAt: serverTimestamp(),
        });
      } else if (existingPrivate.data()?.email !== email) {
        await updateDoc(privateRef, {
          email,
          updatedAt: serverTimestamp(),
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, privatePath);
    }
  }
}

export async function ensureWorkspaceForBootstrappedAdmin(
  user: User,
  workspaceId = DEFAULT_WORKSPACE_ID
): Promise<{ workspace: WorkspaceInfo; membership: WorkspaceMemberInfo }> {
  const actor = toActor(user);
  const wsPath = `workspaces/${workspaceId}`;
  const wsRef = doc(db, 'workspaces', workspaceId);

  let ownerUid = user.uid;
  let name = DEFAULT_WORKSPACE_NAME;

  try {
    const wsSnap = await getDoc(wsRef);
    if (!wsSnap.exists()) {
      await setDoc(wsRef, {
        name: DEFAULT_WORKSPACE_NAME,
        ownerUid: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      ownerUid = String(wsSnap.data().ownerUid ?? user.uid);
      name = String(wsSnap.data().name ?? DEFAULT_WORKSPACE_NAME);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, wsPath);
  }

  // Ensure admin marker doc exists
  const adminRef = doc(db, 'admins', user.uid);
  try {
    const adminSnap = await getDoc(adminRef);
    if (!adminSnap.exists()) {
      await setDoc(adminRef, {
        uid: user.uid,
        createdAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `admins/${user.uid}`);
  }

  // Ensure admin membership doc exists
  const memberPath = `workspaces/${workspaceId}/members/${user.uid}`;
  const memberRef = doc(db, 'workspaces', workspaceId, 'members', user.uid);
  let membership: WorkspaceMemberInfo = {
    uid: user.uid,
    workspaceId,
    ownerUid,
    displayName: actor.displayName,
    role: 'admin',
    inviteCode: DEFAULT_INVITE_CODE,
  };

  try {
    const memberSnap = await getDoc(memberRef);
    if (!memberSnap.exists()) {
      await setDoc(memberRef, {
        ...membership,
        joinedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const data = memberSnap.data();
      membership = {
        uid: String(data.uid ?? user.uid),
        workspaceId,
        ownerUid: String(data.ownerUid ?? ownerUid),
        displayName: String(data.displayName ?? actor.displayName),
        role: normalizeWorkspaceRole(data.role),
        inviteCode: String(data.inviteCode ?? DEFAULT_INVITE_CODE),
      };
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, memberPath);
  }

  // Ensure default Operator and SCM invite codes exist if user is owner
  if (ownerUid === user.uid) {
    try {
      const inviteRef = doc(db, 'workspaces', workspaceId, 'invites', DEFAULT_INVITE_CODE);
      const inviteSnap = await getDoc(inviteRef);
      if (!inviteSnap.exists()) {
        await setDoc(inviteRef, {
          code: DEFAULT_INVITE_CODE,
          workspaceId,
          ownerUid,
          role: 'operator',
          active: true,
          createdByUid: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `workspaces/${workspaceId}/invites/${DEFAULT_INVITE_CODE}`);
    }

    try {
      const scmInviteRef = doc(db, 'workspaces', workspaceId, 'invites', DEFAULT_SCM_INVITE_CODE);
      const scmInviteSnap = await getDoc(scmInviteRef);
      if (!scmInviteSnap.exists()) {
        await setDoc(scmInviteRef, {
          code: DEFAULT_SCM_INVITE_CODE,
          workspaceId,
          ownerUid,
          role: 'scm',
          active: true,
          createdByUid: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `workspaces/${workspaceId}/invites/${DEFAULT_SCM_INVITE_CODE}`);
    }

    try {
      const viewerInviteRef = doc(db, 'workspaces', workspaceId, 'invites', DEFAULT_VIEWER_INVITE_CODE);
      const viewerInviteSnap = await getDoc(viewerInviteRef);
      if (!viewerInviteSnap.exists()) {
        await setDoc(viewerInviteRef, {
          code: DEFAULT_VIEWER_INVITE_CODE,
          workspaceId,
          ownerUid,
          role: 'viewer',
          active: true,
          createdByUid: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `workspaces/${workspaceId}/invites/${DEFAULT_VIEWER_INVITE_CODE}`);
    }
  }

  // Ensure initial board documents exist
  await ensureInitialBoardDocs(workspaceId, actor);

  return {
    workspace: { id: workspaceId, name, ownerUid },
    membership,
  };
}

export async function ensureInitialBoardDocs(
  workspaceId: string,
  actor: SyncActor
): Promise<void> {
  const fleetRef = doc(db, 'workspaces', workspaceId, 'board', 'fleet');
  const activeBdRef = doc(db, 'workspaces', workspaceId, 'board', 'activeBd');
  const metaRef = doc(db, 'workspaces', workspaceId, 'board', 'meta');

  try {
    const [fleetSnap, bdSnap, metaSnap] = await Promise.all([
      getDoc(fleetRef),
      getDoc(activeBdRef),
      getDoc(metaRef),
    ]);

    if (!fleetSnap.exists()) {
      const unitsMap: Record<string, FleetUnit> = {};
      for (const u of INITIAL_FLEET_UNITS) {
        const cleaned = cleanFleetUnit(u);
        unitsMap[cleaned.id] = cleaned;
      }
      await setDoc(fleetRef, {
        units: unitsMap,
        updatedAt: serverTimestamp(),
        updatedByUid: actor.uid,
        updatedByName: actor.displayName,
      });
    }

    if (!bdSnap.exists()) {
      await setDoc(activeBdRef, {
        records: {},
        updatedAt: serverTimestamp(),
        updatedByUid: actor.uid,
        updatedByName: actor.displayName,
      });
    }

    if (!metaSnap.exists()) {
      const currentMonth = getMonthKeyFromDate();
      await setDoc(metaRef, {
        rfuMonths: [currentMonth],
        hourlyMonths: [currentMonth],
        targetPaPct: 90,
        updatedAt: serverTimestamp(),
        updatedByUid: actor.uid,
      });
    }

    const auditRef = doc(db, 'workspaces', workspaceId, 'board', 'auditLog');
    const auditSnap = await getDoc(auditRef);
    if (!auditSnap.exists()) {
      await setDoc(auditRef, {
        entries: [],
        updatedAt: serverTimestamp(),
        updatedByUid: actor.uid,
        updatedByName: actor.displayName,
      });
    }

    const scmRef = doc(db, 'workspaces', workspaceId, 'board', 'scmTracking');
    const scmSnap = await getDoc(scmRef);
    if (!scmSnap.exists()) {
      await setDoc(scmRef, {
        records: {},
        updatedAt: serverTimestamp(),
        updatedByUid: actor.uid,
        updatedByName: actor.displayName,
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `workspaces/${workspaceId}/board`);
  }
}

export async function fetchMembership(
  workspaceId: string,
  uid: string
): Promise<WorkspaceMemberInfo | null> {
  const path = `workspaces/${workspaceId}/members/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'workspaces', workspaceId, 'members', uid));
    if (!snap.exists()) return null;
    const data = snap.data();
    return {
      uid: String(data.uid ?? uid),
      workspaceId: String(data.workspaceId ?? workspaceId),
      ownerUid: String(data.ownerUid ?? ''),
      displayName: String(data.displayName ?? 'Operator Tim'),
      role: normalizeWorkspaceRole(data.role),
      inviteCode: String(data.inviteCode ?? ''),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function fetchWorkspaceInfo(workspaceId: string): Promise<WorkspaceInfo | null> {
  const path = `workspaces/${workspaceId}`;
  try {
    const snap = await getDoc(doc(db, 'workspaces', workspaceId));
    if (!snap.exists()) return null;
    const data = snap.data();
    return {
      id: snap.id,
      name: String(data.name ?? DEFAULT_WORKSPACE_NAME),
      ownerUid: String(data.ownerUid ?? ''),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export function extractInviteCodeFromInput(rawInput: string): string {
  const trimmed = rawInput.trim();
  if (!trimmed) return '';

  let normalized = trimmed;
  try {
    normalized = decodeURIComponent(trimmed);
  } catch {
    normalized = trimmed;
  }

  // Handle full invite URL pasted directly into code box
  if (/^https?:\/\//i.test(normalized) || normalized.includes('invite=')) {
    const match = normalized.match(/[?&]invite=([a-zA-Z0-9_-]+)/i);
    if (match?.[1]) {
      return sanitizeId(match[1].trim().toUpperCase());
    }
  }

  return sanitizeId(normalized.toUpperCase());
}

export async function joinWorkspaceWithInvite(
  workspaceId: string,
  rawInviteCode: string,
  user: User
): Promise<{ ok: boolean; message?: string; membership?: WorkspaceMemberInfo }> {
  if (!user.emailVerified) {
    return {
      ok: false,
      message:
        'Email akun Google Anda belum terverifikasi oleh Google. Gunakan akun @gmail.com atau verifikasi email Anda di pengaturan Akun Google.',
    };
  }

  const safeWorkspaceId = sanitizeId(workspaceId) || DEFAULT_WORKSPACE_ID;
  const inviteCode = extractInviteCodeFromInput(rawInviteCode);
  if (!inviteCode) {
    return { ok: false, message: 'Masukkan kode undangan tim terlebih dahulu.' };
  }

  const invitePath = `workspaces/${safeWorkspaceId}/invites/${inviteCode}`;
  const memberPath = `workspaces/${safeWorkspaceId}/members/${user.uid}`;
  try {
    // If coworker is already registered as a member, return existing record cleanly instead of overwriting immutable joinedAt/inviteCode
    const memberRef = doc(db, 'workspaces', safeWorkspaceId, 'members', user.uid);
    const existingMemberSnap = await getDoc(memberRef);
    if (existingMemberSnap.exists()) {
      const existingData = existingMemberSnap.data();
      return {
        ok: true,
        membership: {
          uid: String(existingData.uid ?? user.uid),
          workspaceId: String(existingData.workspaceId ?? safeWorkspaceId),
          ownerUid: String(existingData.ownerUid ?? ''),
          displayName: String(existingData.displayName ?? sanitizeDisplayName(user.displayName, user.email)),
          role: normalizeWorkspaceRole(existingData.role),
          inviteCode: String(existingData.inviteCode ?? inviteCode),
        },
      };
    }

    const inviteSnap = await getDoc(doc(db, 'workspaces', safeWorkspaceId, 'invites', inviteCode));
    if (!inviteSnap.exists()) {
      return {
        ok: false,
        message: `Kode undangan "${inviteCode}" tidak ditemukan di workspace "${safeWorkspaceId}". Minta Admin membuka menu Tim & Undangan untuk memastikan kode aktif.`,
      };
    }

    const inviteData = inviteSnap.data();
    if (!inviteData.active) {
      return {
        ok: false,
        message: `Kode undangan "${inviteCode}" sudah dinonaktifkan. Minta link atau kode terbaru ke Admin tim.`,
      };
    }

    const ownerUid = String(inviteData.ownerUid ?? '').trim();
    if (!ownerUid) {
      return {
        ok: false,
        message: 'Data undangan tim belum lengkap (owner tidak ditemukan). Hubungi Admin tim.',
      };
    }

    const assignedRole: InviteRole =
      inviteData.role === 'scm'
        ? 'scm'
        : inviteData.role === 'viewer'
          ? 'viewer'
          : 'operator';
    const displayName = sanitizeDisplayName(user.displayName, user.email);

    try {
      await setDoc(memberRef, {
        uid: user.uid,
        workspaceId: safeWorkspaceId,
        ownerUid,
        displayName,
        role: assignedRole,
        inviteCode,
        joinedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (writeErr) {
      handleFirestoreError(writeErr, OperationType.CREATE, memberPath);
    }

    return {
      ok: true,
      membership: {
        uid: user.uid,
        workspaceId: safeWorkspaceId,
        ownerUid,
        displayName,
        role: assignedRole,
        inviteCode,
      },
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, invitePath);
  }
}

export async function autoJoinIfEmailAllowed(
  workspaceId: string,
  user: User
): Promise<WorkspaceMemberInfo | null> {
  if (!user.email || !user.emailVerified) {
    return null;
  }

  const emailHash = await hashNormalizedEmail(user.email);
  const allowPath = `workspaces/${workspaceId}/allowedEmails/${emailHash}`;
  try {
    const allowSnap = await getDoc(doc(db, 'workspaces', workspaceId, 'allowedEmails', emailHash));
    if (!allowSnap.exists()) {
      return null;
    }

    const allowData = allowSnap.data();
    const ownerUid = String(allowData.ownerUid ?? '');
    if (!ownerUid) return null;

    const role: WorkspaceRole = normalizeWorkspaceRole(allowData.role);
    const displayName = sanitizeDisplayName(user.displayName, user.email);
    const memberRef = doc(db, 'workspaces', workspaceId, 'members', user.uid);

    await setDoc(memberRef, {
      uid: user.uid,
      workspaceId,
      ownerUid,
      displayName,
      role,
      inviteCode: 'EMAIL-DIRECT',
      joinedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    return {
      uid: user.uid,
      workspaceId,
      ownerUid,
      displayName,
      role,
      inviteCode: 'EMAIL-DIRECT',
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, allowPath);
  }
}

export async function listWorkspaceMembers(
  workspaceId: string,
  ownerUid: string
): Promise<WorkspaceMemberInfo[]> {
  const path = `workspaces/${workspaceId}/members`;
  try {
    const q = query(
      collection(db, 'workspaces', workspaceId, 'members'),
      where('ownerUid', '==', ownerUid)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        uid: String(data.uid ?? d.id),
        workspaceId: String(data.workspaceId ?? workspaceId),
        ownerUid: String(data.ownerUid ?? ownerUid),
        displayName: String(data.displayName ?? 'Operator Tim'),
        role: normalizeWorkspaceRole(data.role),
        inviteCode: String(data.inviteCode ?? ''),
        joinedAt: (data.joinedAt as Timestamp | undefined) ?? null,
        updatedAt: (data.updatedAt as Timestamp | undefined) ?? null,
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function listWorkspaceInvites(
  workspaceId: string,
  ownerUid: string
): Promise<WorkspaceInviteInfo[]> {
  const path = `workspaces/${workspaceId}/invites`;
  try {
    const q = query(
      collection(db, 'workspaces', workspaceId, 'invites'),
      where('ownerUid', '==', ownerUid)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      const role: InviteRole =
        data.role === 'scm'
          ? 'scm'
          : data.role === 'viewer'
            ? 'viewer'
            : 'operator';
      return {
        code: String(data.code ?? d.id),
        workspaceId: String(data.workspaceId ?? workspaceId),
        ownerUid: String(data.ownerUid ?? ownerUid),
        role,
        active: Boolean(data.active),
        createdByUid: String(data.createdByUid ?? ''),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createNewInviteCode(
  workspaceId: string,
  ownerUid: string,
  user: User,
  role: InviteRole = 'operator'
): Promise<WorkspaceInviteInfo> {
  const suffix = Math.random().toString(36).slice(2, 6).toUpperCase();
  let code = role === 'scm' ? `SCM-${suffix}` : role === 'viewer' ? `VIEW-${suffix}` : `KAI-${suffix}`;
  if (role === 'scm') {
    try {
      const defaultScmRef = doc(db, 'workspaces', workspaceId, 'invites', DEFAULT_SCM_INVITE_CODE);
      const defaultScmSnap = await getDoc(defaultScmRef);
      if (!defaultScmSnap.exists()) {
        code = DEFAULT_SCM_INVITE_CODE;
      }
    } catch {
      // Fallback to generated SCM-XXXX code
    }
  } else if (role === 'viewer') {
    try {
      const defaultViewerRef = doc(db, 'workspaces', workspaceId, 'invites', DEFAULT_VIEWER_INVITE_CODE);
      const defaultViewerSnap = await getDoc(defaultViewerRef);
      if (!defaultViewerSnap.exists()) {
        code = DEFAULT_VIEWER_INVITE_CODE;
      }
    } catch {
      // Fallback to generated VIEW-XXXX code
    }
  }
  const path = `workspaces/${workspaceId}/invites/${code}`;
  try {
    await setDoc(doc(db, 'workspaces', workspaceId, 'invites', code), {
      code,
      workspaceId,
      ownerUid,
      role,
      active: true,
      createdByUid: user.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return {
      code,
      workspaceId,
      ownerUid,
      role,
      active: true,
      createdByUid: user.uid,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function setInviteActiveState(
  workspaceId: string,
  inviteCode: string,
  active: boolean
): Promise<void> {
  const path = `workspaces/${workspaceId}/invites/${inviteCode}`;
  try {
    await updateDoc(doc(db, 'workspaces', workspaceId, 'invites', inviteCode), {
      active,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function removeWorkspaceMember(
  workspaceId: string,
  memberUid: string
): Promise<void> {
  const path = `workspaces/${workspaceId}/members/${memberUid}`;
  try {
    await deleteDoc(doc(db, 'workspaces', workspaceId, 'members', memberUid));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function updateWorkspaceMemberRole(
  workspaceId: string,
  memberUid: string,
  role: WorkspaceRole
): Promise<void> {
  const path = `workspaces/${workspaceId}/members/${memberUid}`;
  try {
    await updateDoc(doc(db, 'workspaces', workspaceId, 'members', memberUid), {
      role,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function listAllowedEmails(
  workspaceId: string,
  ownerUid: string
): Promise<WorkspaceAllowedEmailInfo[]> {
  const path = `workspaces/${workspaceId}/allowedEmails`;
  try {
    const q = query(
      collection(db, 'workspaces', workspaceId, 'allowedEmails'),
      where('ownerUid', '==', ownerUid)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        emailHash: String(data.emailHash ?? d.id),
        email: String(data.email ?? ''),
        workspaceId: String(data.workspaceId ?? workspaceId),
        ownerUid: String(data.ownerUid ?? ownerUid),
        role: normalizeWorkspaceRole(data.role),
        addedByUid: String(data.addedByUid ?? ''),
        addedByName: String(data.addedByName ?? ''),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function allowEmailInWorkspace(
  workspaceId: string,
  ownerUid: string,
  rawEmail: string,
  role: WorkspaceRole,
  user: User
): Promise<WorkspaceAllowedEmailInfo> {
  const normalizedEmail = rawEmail.trim().toLowerCase().slice(0, BLUEPRINT_LIMITS.maxEmailLength);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
    throw new Error('Format email tidak valid. Contoh: namarekan@gmail.com');
  }

  const emailHash = await hashNormalizedEmail(normalizedEmail);
  const path = `workspaces/${workspaceId}/allowedEmails/${emailHash}`;
  const actor = toActor(user);

  try {
    const ref = doc(db, 'workspaces', workspaceId, 'allowedEmails', emailHash);
    const existingSnap = await getDoc(ref);
    if (!existingSnap.exists()) {
      await setDoc(ref, {
        emailHash,
        email: normalizedEmail,
        workspaceId,
        ownerUid,
        role,
        addedByUid: actor.uid,
        addedByName: actor.displayName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        role,
        updatedAt: serverTimestamp(),
      });
    }

    return {
      emailHash,
      email: normalizedEmail,
      workspaceId,
      ownerUid,
      role,
      addedByUid: actor.uid,
      addedByName: actor.displayName,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function removeAllowedEmail(
  workspaceId: string,
  emailHash: string
): Promise<void> {
  const path = `workspaces/${workspaceId}/allowedEmails/${emailHash}`;
  try {
    await deleteDoc(doc(db, 'workspaces', workspaceId, 'allowedEmails', emailHash));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

function dispatchSnapshotError(
  error: unknown,
  path: string,
  onError?: (err: Error) => void
): void {
  try {
    handleFirestoreError(error, OperationType.GET, path);
  } catch (wrapped) {
    if (onError) {
      onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
    }
  }
}

export function collectActiveBdIdsByUnit(
  rawRecords: Record<string, BreakdownRecord> | undefined | null
): Record<string, string[]> {
  const map: Record<string, string[]> = {};
  for (const [entryKey, raw] of Object.entries(rawRecords ?? {})) {
    if (!raw || typeof raw !== 'object') continue;
    const cleaned = cleanBreakdownRecord(raw);
    const unitKey = cleaned.unitCode.trim().toUpperCase() || cleaned.id;
    const list = map[unitKey] ?? [];
    if (entryKey && !list.includes(entryKey)) list.push(entryKey);
    if (cleaned.id && !list.includes(cleaned.id)) list.push(cleaned.id);
    map[unitKey] = list;
  }
  return map;
}

export function parseActiveBdSnapshotMap(
  rawRecords: Record<string, BreakdownRecord> | undefined | null
): BreakdownRecord[] {
  const byUnit = new Map<string, BreakdownRecord>();
  for (const raw of Object.values(rawRecords ?? {})) {
    if (!raw || typeof raw !== 'object') continue;
    const cleaned = cleanBreakdownRecord(raw);
    const unitKey = cleaned.unitCode.trim().toUpperCase() || cleaned.id;
    const prev = byUnit.get(unitKey);
    if (!prev) {
      byUnit.set(unitKey, cleaned);
      continue;
    }
    const prevStamp = prev.updatedAt || '';
    const nextStamp = cleaned.updatedAt || '';
    if (nextStamp > prevStamp || (nextStamp === prevStamp && cleaned.id > prev.id)) {
      byUnit.set(unitKey, cleaned);
    }
  }
  return Array.from(byUnit.values()).sort((a, b) => {
    if (a.updatedAt !== b.updatedAt) return a.updatedAt < b.updatedAt ? 1 : -1;
    return a.id < b.id ? 1 : -1;
  });
}

export function subscribeCurrentMembership(
  workspaceId: string,
  uid: string,
  onData: (membership: WorkspaceMemberInfo | null) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = `workspaces/${workspaceId}/members/${uid}`;
  return onSnapshot(
    doc(db, 'workspaces', workspaceId, 'members', uid),
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      const data = snap.data();
      onData({
        uid: String(data.uid ?? uid),
        workspaceId: String(data.workspaceId ?? workspaceId),
        ownerUid: String(data.ownerUid ?? ''),
        displayName: String(data.displayName ?? 'Operator Tim'),
        role: normalizeWorkspaceRole(data.role),
        inviteCode: String(data.inviteCode ?? ''),
      });
    },
    (error) => {
      dispatchSnapshotError(error, path, onError);
    }
  );
}

export function subscribeBoardFleet(
  workspaceId: string,
  onData: (units: FleetUnit[], meta: SnapshotSyncMeta) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = `workspaces/${workspaceId}/board/fleet`;
  return onSnapshot(
    doc(db, 'workspaces', workspaceId, 'board', 'fleet'),
    { includeMetadataChanges: true },
    (snap) => {
      if (!snap.exists()) return;
      const data = snap.data();
      const rawUnits = (data.units ?? {}) as Record<string, FleetUnit>;
      const list = Object.values(rawUnits)
        .map(cleanFleetUnit)
        .sort((a, b) => a.orderIndex - b.orderIndex);
      onData(list, {
        updatedByName: typeof data.updatedByName === 'string' ? data.updatedByName : undefined,
        hasPendingWrites: snap.metadata.hasPendingWrites,
        fromCache: snap.metadata.fromCache,
      });
    },
    (error) => {
      dispatchSnapshotError(error, path, onError);
    }
  );
}

export function subscribeBoardActiveBd(
  workspaceId: string,
  onData: (records: BreakdownRecord[], meta: SnapshotSyncMeta) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = `workspaces/${workspaceId}/board/activeBd`;
  return onSnapshot(
    doc(db, 'workspaces', workspaceId, 'board', 'activeBd'),
    { includeMetadataChanges: true },
    (snap) => {
      if (!snap.exists()) return;
      const data = snap.data();
      const rawRecords = (data.records ?? {}) as Record<string, BreakdownRecord>;
      const list = parseActiveBdSnapshotMap(rawRecords);
      onData(list, {
        updatedByName: typeof data.updatedByName === 'string' ? data.updatedByName : undefined,
        hasPendingWrites: snap.metadata.hasPendingWrites,
        fromCache: snap.metadata.fromCache,
        rawIdsByUnit: collectActiveBdIdsByUnit(rawRecords),
      });
    },
    (error) => {
      dispatchSnapshotError(error, path, onError);
    }
  );
}

export function cleanScmTrackingRecord(rec: ScmPartTrackingRecord): ScmPartTrackingRecord {
  return {
    bdId: sanitizeId(rec.bdId || `bd-${Date.now()}`),
    unitCode: String(rec.unitCode ?? '').trim().toUpperCase().slice(0, 40),
    lines: Array.isArray(rec.lines)
      ? rec.lines.slice(0, 40).map((pl, idx) => cleanPartLineItem(pl, idx))
      : [],
    scmNote: String(rec.scmNote ?? '').slice(0, 400),
    updatedAt: String(rec.updatedAt ?? new Date().toISOString()).slice(0, 40),
    updatedByName: String(rec.updatedByName ?? '').slice(0, 80),
  };
}

export function subscribeBoardScmTracking(
  workspaceId: string,
  onData: (
    recordsMap: Record<string, ScmPartTrackingRecord>,
    meta: SnapshotSyncMeta
  ) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = `workspaces/${workspaceId}/board/scmTracking`;
  return onSnapshot(
    doc(db, 'workspaces', workspaceId, 'board', 'scmTracking'),
    { includeMetadataChanges: true },
    (snap) => {
      if (!snap.exists()) {
        onData({}, {
          hasPendingWrites: snap.metadata.hasPendingWrites,
          fromCache: snap.metadata.fromCache,
        });
        return;
      }
      const data = snap.data();
      const rawRecords = (data.records ?? {}) as Record<string, ScmPartTrackingRecord>;
      const cleanedMap: Record<string, ScmPartTrackingRecord> = {};
      for (const [k, v] of Object.entries(rawRecords)) {
        if (v && typeof v === 'object') {
          cleanedMap[k] = cleanScmTrackingRecord(v);
        }
      }
      onData(cleanedMap, {
        updatedByName: typeof data.updatedByName === 'string' ? data.updatedByName : undefined,
        hasPendingWrites: snap.metadata.hasPendingWrites,
        fromCache: snap.metadata.fromCache,
      });
    },
    (error) => {
      dispatchSnapshotError(error, path, onError);
    }
  );
}

export async function upsertScmTrackingRecordCloud(
  workspaceId: string,
  record: ScmPartTrackingRecord,
  user: User
): Promise<void> {
  const actor = toActor(user);
  const cleaned = cleanScmTrackingRecord({
    ...record,
    updatedByName: actor.displayName,
  });
  const path = `workspaces/${workspaceId}/board/scmTracking`;
  const ref = doc(db, 'workspaces', workspaceId, 'board', 'scmTracking');
  try {
    await setDoc(
      ref,
      {
        records: { [cleaned.bdId]: cleaned },
        updatedAt: serverTimestamp(),
        updatedByUid: actor.uid,
        updatedByName: actor.displayName,
      },
      { merge: true }
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteScmTrackingRecordCloud(
  workspaceId: string,
  bdId: string,
  user: User
): Promise<void> {
  const actor = toActor(user);
  const safeId = sanitizeId(bdId);
  const path = `workspaces/${workspaceId}/board/scmTracking`;
  const ref = doc(db, 'workspaces', workspaceId, 'board', 'scmTracking');
  try {
    await updateDoc(ref, {
      [`records.${safeId}`]: deleteField(),
      updatedAt: serverTimestamp(),
      updatedByUid: actor.uid,
      updatedByName: actor.displayName,
    });
  } catch (err) {
    if (isNotFoundFirestoreError(err)) return;
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export function subscribeBoardMeta(
  workspaceId: string,
  onData: (meta: BoardMetaState, syncMeta?: SnapshotSyncMeta) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = `workspaces/${workspaceId}/board/meta`;
  return onSnapshot(
    doc(db, 'workspaces', workspaceId, 'board', 'meta'),
    { includeMetadataChanges: true },
    (snap) => {
      if (!snap.exists()) return;
      const data = snap.data();
      const rawTarget = Number(data.targetPaPct);
      const targetPaPct =
        Number.isFinite(rawTarget) && rawTarget >= 50 && rawTarget <= 100 ? rawTarget : 90;
      onData(
        {
          rfuMonths: Array.isArray(data.rfuMonths)
            ? data.rfuMonths.filter((m): m is string => typeof m === 'string')
            : [],
          hourlyMonths: Array.isArray(data.hourlyMonths)
            ? data.hourlyMonths.filter((m): m is string => typeof m === 'string')
            : [],
          targetPaPct,
        },
        {
          hasPendingWrites: snap.metadata.hasPendingWrites,
          fromCache: snap.metadata.fromCache,
        }
      );
    },
    (error) => {
      dispatchSnapshotError(error, path, onError);
    }
  );
}

export function cleanAuditLogEntry(entry: AuditLogEntry): AuditLogEntry {
  return {
    id: sanitizeId(entry.id || `log-${Date.now()}`),
    timestamp: String(entry.timestamp ?? new Date().toISOString()).slice(0, 40),
    actorUid: sanitizeId(entry.actorUid || 'unknown'),
    actorName: String(entry.actorName ?? 'Anggota Tim').slice(0, 80),
    actionType: entry.actionType,
    summary: String(entry.summary ?? '').slice(0, 260),
    unitCode: entry.unitCode ? String(entry.unitCode).trim().toUpperCase().slice(0, 40) : '',
  };
}

export function subscribeBoardAuditLog(
  workspaceId: string,
  onData: (entries: AuditLogEntry[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = `workspaces/${workspaceId}/board/auditLog`;
  return onSnapshot(
    doc(db, 'workspaces', workspaceId, 'board', 'auditLog'),
    (snap) => {
      if (!snap.exists()) {
        onData([]);
        return;
      }
      const rawEntries = Array.isArray(snap.data().entries)
        ? (snap.data().entries as AuditLogEntry[])
        : [];
      const cleaned = rawEntries
        .filter((e) => e && typeof e === 'object')
        .map(cleanAuditLogEntry)
        .sort((a, b) => (a.timestamp < b.timestamp ? 1 : -1));
      onData(cleaned);
    },
    (error) => {
      dispatchSnapshotError(error, path, onError);
    }
  );
}

export async function appendAuditLogCloud(
  workspaceId: string,
  entry: Omit<AuditLogEntry, 'id' | 'timestamp' | 'actorUid' | 'actorName'>,
  user: User
): Promise<void> {
  const actor = toActor(user);
  const auditPath = `workspaces/${workspaceId}/board/auditLog`;
  const auditRef = doc(db, 'workspaces', workspaceId, 'board', 'auditLog');
  const fullEntry = cleanAuditLogEntry({
    id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
    actorUid: actor.uid,
    actorName: actor.displayName,
    actionType: entry.actionType,
    summary: entry.summary,
    unitCode: entry.unitCode,
  });

  try {
    const snap = await getDoc(auditRef);
    const existingEntries = snap.exists() && Array.isArray(snap.data().entries)
      ? (snap.data().entries as AuditLogEntry[])
      : [];
    const nextEntries = [fullEntry, ...existingEntries].slice(0, 80);

    if (!snap.exists()) {
      await setDoc(auditRef, {
        entries: nextEntries,
        updatedAt: serverTimestamp(),
        updatedByUid: actor.uid,
        updatedByName: actor.displayName,
      });
    } else {
      await updateDoc(auditRef, {
        entries: nextEntries,
        updatedAt: serverTimestamp(),
        updatedByUid: actor.uid,
        updatedByName: actor.displayName,
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, auditPath);
  }
}

export async function updateTargetPaCloud(
  workspaceId: string,
  targetPaPct: number,
  user: User
): Promise<void> {
  const clamped = Math.min(100, Math.max(50, Math.round(targetPaPct * 10) / 10));
  const metaPath = `workspaces/${workspaceId}/board/meta`;
  try {
    await updateDoc(doc(db, 'workspaces', workspaceId, 'board', 'meta'), {
      targetPaPct: clamped,
      updatedAt: serverTimestamp(),
      updatedByUid: user.uid,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, metaPath);
  }
}

export function subscribeBoardSheetConfig(
  workspaceId: string,
  onData: (config: WorkspaceSheetConfig | null) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = `workspaces/${workspaceId}/board/sheetConfig`;
  return onSnapshot(
    doc(db, 'workspaces', workspaceId, 'board', 'sheetConfig'),
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      const data = snap.data();
      onData({
        spreadsheetId: String(data.spreadsheetId ?? ''),
        spreadsheetUrl: String(data.spreadsheetUrl ?? ''),
        spreadsheetTitle: String(data.spreadsheetTitle ?? 'Master Data Monitoring Breakdown'),
        createdByUid: String(data.createdByUid ?? ''),
        createdByName: String(data.createdByName ?? ''),
        lastSyncedAt: String(data.lastSyncedAt ?? ''),
        lastSyncedByUid: String(data.lastSyncedByUid ?? ''),
        lastSyncedByName: String(data.lastSyncedByName ?? ''),
        lastRowSummary: String(data.lastRowSummary ?? ''),
        appsScriptUrl: typeof data.appsScriptUrl === 'string' ? data.appsScriptUrl : '',
        appsScriptSecret: typeof data.appsScriptSecret === 'string' ? data.appsScriptSecret : '',
      });
    },
    (error) => {
      dispatchSnapshotError(error, path, onError);
    }
  );
}

export async function saveInitialSheetConfigCloud(
  workspaceId: string,
  payload: {
    spreadsheetId: string;
    spreadsheetUrl: string;
    spreadsheetTitle: string;
    lastSyncedAt: string;
    lastRowSummary: string;
  },
  user: User
): Promise<void> {
  const actor = toActor(user);
  const path = `workspaces/${workspaceId}/board/sheetConfig`;
  const ref = doc(db, 'workspaces', workspaceId, 'board', 'sheetConfig');
  const safeId = sanitizeId(payload.spreadsheetId);
  const cleanTitle =
    String(payload.spreadsheetTitle ?? '').trim().slice(0, 160) ||
    'Master Data Monitoring Breakdown IP HAULING KAI';

  try {
    const existing = await getDoc(ref);
    if (existing.exists()) {
      throw new Error('Link Spreadsheet resmi sudah terdaftar untuk workspace ini dan tidak boleh digandakan.');
    }
    await setDoc(ref, {
      spreadsheetId: safeId,
      spreadsheetUrl: String(payload.spreadsheetUrl).trim().slice(0, 300),
      spreadsheetTitle: cleanTitle,
      createdByUid: actor.uid,
      createdByName: actor.displayName,
      lastSyncedAt: String(payload.lastSyncedAt ?? new Date().toISOString()).slice(0, 40),
      lastSyncedByUid: actor.uid,
      lastSyncedByName: actor.displayName,
      lastRowSummary: String(payload.lastRowSummary ?? '').slice(0, 200),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateSheetSyncStatusCloud(
  workspaceId: string,
  payload: {
    spreadsheetTitle: string;
    lastSyncedAt: string;
    lastRowSummary: string;
  },
  user: User
): Promise<void> {
  const actor = toActor(user);
  const path = `workspaces/${workspaceId}/board/sheetConfig`;
  const cleanTitle =
    String(payload.spreadsheetTitle ?? '').trim().slice(0, 160) ||
    'Master Data Monitoring Breakdown IP HAULING KAI';
  try {
    await updateDoc(doc(db, 'workspaces', workspaceId, 'board', 'sheetConfig'), {
      spreadsheetTitle: cleanTitle,
      lastSyncedAt: String(payload.lastSyncedAt ?? new Date().toISOString()).slice(0, 40),
      lastSyncedByUid: actor.uid,
      lastSyncedByName: actor.displayName,
      lastRowSummary: String(payload.lastRowSummary ?? '').slice(0, 200),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updateSheetAppsScriptConfigCloud(
  workspaceId: string,
  payload: {
    appsScriptUrl: string;
    appsScriptSecret: string;
  }
): Promise<void> {
  const path = `workspaces/${workspaceId}/board/sheetConfig`;
  const cleanUrl = String(payload.appsScriptUrl ?? '').trim().slice(0, 400);
  const cleanSecret = String(payload.appsScriptSecret ?? '').trim().slice(0, 120);
  if (cleanUrl && !/^https:\/\/script\.google\.com\/(a\/)?macros\/.*$/.test(cleanUrl)) {
    throw new Error(
      'URL Web App Apps Script tidak valid. Harus diawali https://script.google.com/macros/...'
    );
  }
  try {
    await updateDoc(doc(db, 'workspaces', workspaceId, 'board', 'sheetConfig'), {
      appsScriptUrl: cleanUrl,
      appsScriptSecret: cleanSecret,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export function subscribeRfuMonth(
  workspaceId: string,
  monthKey: string,
  onData: (
    records: Record<string, RfuHistoryRecord>,
    meta: SnapshotSyncMeta
  ) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = `workspaces/${workspaceId}/rfuMonths/${monthKey}`;
  return onSnapshot(
    doc(db, 'workspaces', workspaceId, 'rfuMonths', monthKey),
    { includeMetadataChanges: true },
    (snap) => {
      if (!snap.exists()) {
        onData(
          {},
          {
            hasPendingWrites: snap.metadata.hasPendingWrites,
            fromCache: snap.metadata.fromCache,
          }
        );
        return;
      }
      const raw = (snap.data().records ?? {}) as Record<string, RfuHistoryRecord>;
      const cleaned: Record<string, RfuHistoryRecord> = {};
      for (const [k, v] of Object.entries(raw)) {
        cleaned[k] = cleanRfuRecord(v);
      }
      onData(cleaned, {
        hasPendingWrites: snap.metadata.hasPendingWrites,
        fromCache: snap.metadata.fromCache,
      });
    },
    (error) => {
      dispatchSnapshotError(error, path, onError);
    }
  );
}

export function subscribeHourlyMonth(
  workspaceId: string,
  monthKey: string,
  onData: (
    overrides: Record<string, HourlySlotOverride>,
    meta: SnapshotSyncMeta
  ) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = `workspaces/${workspaceId}/hourlyMonths/${monthKey}`;
  return onSnapshot(
    doc(db, 'workspaces', workspaceId, 'hourlyMonths', monthKey),
    { includeMetadataChanges: true },
    (snap) => {
      if (!snap.exists()) {
        onData(
          {},
          {
            hasPendingWrites: snap.metadata.hasPendingWrites,
            fromCache: snap.metadata.fromCache,
          }
        );
        return;
      }
      const raw = (snap.data().overrides ?? {}) as Record<string, HourlySlotOverride>;
      const cleaned: Record<string, HourlySlotOverride> = {};
      for (const [k, v] of Object.entries(raw)) {
        cleaned[k] = cleanHourlyOverride(v);
      }
      onData(cleaned, {
        hasPendingWrites: snap.metadata.hasPendingWrites,
        fromCache: snap.metadata.fromCache,
      });
    },
    (error) => {
      dispatchSnapshotError(error, path, onError);
    }
  );
}

// --- Cloud Mutation Helpers ---

export async function saveFleetUnitsReplace(
  workspaceId: string,
  units: FleetUnit[],
  user: User
): Promise<void> {
  const actor = toActor(user);
  const path = `workspaces/${workspaceId}/board/fleet`;
  const unitsMap: Record<string, FleetUnit> = {};
  for (const unit of units.slice(0, BLUEPRINT_LIMITS.maxUnitsCount)) {
    const cleaned = cleanFleetUnit(unit);
    unitsMap[cleaned.id] = cleaned;
  }
  try {
    await setDoc(doc(db, 'workspaces', workspaceId, 'board', 'fleet'), {
      units: unitsMap,
      updatedAt: serverTimestamp(),
      updatedByUid: actor.uid,
      updatedByName: actor.displayName,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function upsertFleetUnitsCloud(
  workspaceId: string,
  units: FleetUnit[],
  user: User
): Promise<void> {
  if (units.length === 0) return;
  const actor = toActor(user);
  const path = `workspaces/${workspaceId}/board/fleet`;
  const unitsPatch: Record<string, FleetUnit> = {};
  for (const unit of units) {
    const cleaned = cleanFleetUnit(unit);
    unitsPatch[cleaned.id] = cleaned;
  }
  try {
    await setDoc(
      doc(db, 'workspaces', workspaceId, 'board', 'fleet'),
      {
        units: unitsPatch,
        updatedAt: serverTimestamp(),
        updatedByUid: actor.uid,
        updatedByName: actor.displayName,
      },
      { merge: true }
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteFleetUnitCloud(
  workspaceId: string,
  unitId: string,
  user: User
): Promise<void> {
  const actor = toActor(user);
  const safeId = sanitizeId(unitId);
  const path = `workspaces/${workspaceId}/board/fleet`;
  try {
    await updateDoc(doc(db, 'workspaces', workspaceId, 'board', 'fleet'), {
      [`units.${safeId}`]: deleteField(),
      updatedAt: serverTimestamp(),
      updatedByUid: actor.uid,
      updatedByName: actor.displayName,
    });
  } catch (err) {
    if (isNotFoundFirestoreError(err)) return;
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function upsertBdRecordCloud(
  workspaceId: string,
  record: BreakdownRecord,
  user: User
): Promise<void> {
  const actor = toActor(user);
  const cleaned = cleanBreakdownRecord(record);
  const path = `workspaces/${workspaceId}/board/activeBd`;
  try {
    await setDoc(
      doc(db, 'workspaces', workspaceId, 'board', 'activeBd'),
      {
        records: { [cleaned.id]: cleaned },
        updatedAt: serverTimestamp(),
        updatedByUid: actor.uid,
        updatedByName: actor.displayName,
      },
      { merge: true }
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteBdRecordCloud(
  workspaceId: string,
  recordId: string,
  user: User
): Promise<void> {
  return deleteBdRecordsCloud(workspaceId, [recordId], user);
}

export async function deleteBdRecordsCloud(
  workspaceId: string,
  recordIds: string[],
  user: User
): Promise<void> {
  const uniqueIds = Array.from(new Set(recordIds.map((id) => sanitizeId(id)).filter(Boolean)));
  if (uniqueIds.length === 0) return;
  const actor = toActor(user);
  const path = `workspaces/${workspaceId}/board/activeBd`;
  const patch: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
    updatedByUid: actor.uid,
    updatedByName: actor.displayName,
  };
  for (const safeId of uniqueIds) {
    patch[`records.${safeId}`] = deleteField();
  }
  try {
    await updateDoc(doc(db, 'workspaces', workspaceId, 'board', 'activeBd'), patch);
  } catch (err) {
    if (isNotFoundFirestoreError(err)) return;
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function replaceActiveBdCloud(
  workspaceId: string,
  records: BreakdownRecord[],
  user: User
): Promise<void> {
  const actor = toActor(user);
  const path = `workspaces/${workspaceId}/board/activeBd`;
  const map: Record<string, BreakdownRecord> = {};
  for (const rec of records.slice(0, BLUEPRINT_LIMITS.maxActiveBdCount)) {
    const cleaned = cleanBreakdownRecord(rec);
    map[cleaned.id] = cleaned;
  }
  try {
    await setDoc(doc(db, 'workspaces', workspaceId, 'board', 'activeBd'), {
      records: map,
      updatedAt: serverTimestamp(),
      updatedByUid: actor.uid,
      updatedByName: actor.displayName,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function upsertManyBdRecordsCloud(
  workspaceId: string,
  records: BreakdownRecord[],
  user: User
): Promise<void> {
  if (records.length === 0) return;
  const actor = toActor(user);
  const path = `workspaces/${workspaceId}/board/activeBd`;
  const recordsPatch: Record<string, BreakdownRecord> = {};
  for (const rec of records) {
    const cleaned = cleanBreakdownRecord(rec);
    recordsPatch[cleaned.id] = cleaned;
  }
  try {
    await setDoc(
      doc(db, 'workspaces', workspaceId, 'board', 'activeBd'),
      {
        records: recordsPatch,
        updatedAt: serverTimestamp(),
        updatedByUid: actor.uid,
        updatedByName: actor.displayName,
      },
      { merge: true }
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

async function ensureMonthKeyInMeta(
  workspaceId: string,
  field: 'rfuMonths' | 'hourlyMonths',
  monthKey: string,
  uid: string
): Promise<void> {
  const metaPath = `workspaces/${workspaceId}/board/meta`;
  const metaRef = doc(db, 'workspaces', workspaceId, 'board', 'meta');
  try {
    await updateDoc(metaRef, {
      [field]: arrayUnion(monthKey),
      updatedAt: serverTimestamp(),
      updatedByUid: uid,
    });
  } catch (err) {
    if (isNotFoundFirestoreError(err)) {
      await setDoc(metaRef, {
        rfuMonths: field === 'rfuMonths' ? [monthKey] : [],
        hourlyMonths: field === 'hourlyMonths' ? [monthKey] : [],
        targetPaPct: 90,
        updatedAt: serverTimestamp(),
        updatedByUid: uid,
      });
      return;
    }
    handleFirestoreError(err, OperationType.UPDATE, metaPath);
  }
}

export interface RfuShardContext {
  existingByMonth?: Record<string, Record<string, RfuHistoryRecord>>;
  shardById?: Record<string, string>;
}

function getSortedShardsForBaseMonth(
  baseMonth: string,
  allKeys: Iterable<string>
): string[] {
  const matches = new Set<string>([baseMonth]);
  for (const key of allKeys) {
    if (key === baseMonth || key.startsWith(`${baseMonth}_`)) {
      matches.add(key);
    }
  }
  return Array.from(matches).sort((a, b) => {
    if (a === baseMonth) return -1;
    if (b === baseMonth) return 1;
    const aNum = Number(a.slice(baseMonth.length + 1)) || 1;
    const bNum = Number(b.slice(baseMonth.length + 1)) || 1;
    return aNum - bNum;
  });
}

export function planRfuShardAssignments(
  entries: RfuHistoryRecord[],
  knownRfuMonths: string[],
  shardContext?: RfuShardContext
): {
  byShard: Map<string, Record<string, RfuHistoryRecord>>;
  shardByItemId: Record<string, string>;
} {
  const existingByMonth = shardContext?.existingByMonth ?? {};
  const shardById = shardContext?.shardById ?? {};
  const allKnownShardKeys = new Set<string>([
    ...knownRfuMonths,
    ...Object.keys(existingByMonth),
  ]);

  const countByShard = new Map<string, number>();
  const bytesByShard = new Map<string, number>();
  for (const shardKey of allKnownShardKeys) {
    const map = existingByMonth[shardKey] ?? {};
    const vals = Object.values(map);
    countByShard.set(shardKey, vals.length);
    bytesByShard.set(shardKey, estimateJsonBytes(map));
  }

  const byShard = new Map<string, Record<string, RfuHistoryRecord>>();
  const shardByItemId: Record<string, string> = {};

  for (const item of entries) {
    const cleaned = cleanRfuRecord(item);
    const baseMonth = getMonthKeyFromDate(cleaned.tanggalRfu);
    const currentShard = shardById[cleaned.id];
    const itemBytes = estimateJsonBytes(cleaned) + 64;

    let targetShard = '';
    if (
      currentShard &&
      getBaseMonthFromShardKey(currentShard) === baseMonth
    ) {
      targetShard = currentShard;
    } else {
      const candidateShards = getSortedShardsForBaseMonth(
        baseMonth,
        allKnownShardKeys
      );
      for (const candidate of candidateShards) {
        const cnt = countByShard.get(candidate) ?? 0;
        const b = bytesByShard.get(candidate) ?? 0;
        if (cnt < MAX_RFU_PER_SHARD && b + itemBytes < MAX_RFU_SHARD_BYTES) {
          targetShard = candidate;
          break;
        }
      }
      if (!targetShard) {
        let suffix = 2;
        while (allKnownShardKeys.has(`${baseMonth}_${suffix}`)) {
          suffix += 1;
        }
        targetShard = `${baseMonth}_${suffix}`.slice(0, 16);
      }
      allKnownShardKeys.add(targetShard);
      countByShard.set(targetShard, (countByShard.get(targetShard) ?? 0) + 1);
      bytesByShard.set(targetShard, (bytesByShard.get(targetShard) ?? 0) + itemBytes);
    }

    const bucket = byShard.get(targetShard) ?? {};
    bucket[cleaned.id] = cleaned;
    byShard.set(targetShard, bucket);
    shardByItemId[cleaned.id] = targetShard;
  }

  return { byShard, shardByItemId };
}

export async function upsertRfuRecordsCloud(
  workspaceId: string,
  entries: RfuHistoryRecord[],
  knownRfuMonths: string[],
  user: User,
  shardContext?: RfuShardContext
): Promise<string[]> {
  if (entries.length === 0) return [];
  const actor = toActor(user);

  const { byShard } = planRfuShardAssignments(entries, knownRfuMonths, shardContext);
  const createdOrUsedShards: string[] = [];

  for (const [shardKey, recordsPatch] of byShard.entries()) {
    const monthPath = `workspaces/${workspaceId}/rfuMonths/${shardKey}`;
    const monthRef = doc(db, 'workspaces', workspaceId, 'rfuMonths', shardKey);

    try {
      await setDoc(
        monthRef,
        {
          monthKey: shardKey,
          records: recordsPatch,
          updatedAt: serverTimestamp(),
          updatedByUid: actor.uid,
          updatedByName: actor.displayName,
        },
        { merge: true }
      );
      createdOrUsedShards.push(shardKey);

      if (!knownRfuMonths.includes(shardKey)) {
        await ensureMonthKeyInMeta(workspaceId, 'rfuMonths', shardKey, actor.uid);
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, monthPath);
    }
  }

  return createdOrUsedShards;
}

export function findOversizedRfuShards(
  rfuByMonth: Record<string, Record<string, RfuHistoryRecord>>
): { shardKey: string; count: number; approxKb: number }[] {
  const result: { shardKey: string; count: number; approxKb: number }[] = [];
  for (const [shardKey, map] of Object.entries(rfuByMonth)) {
    const count = Object.keys(map).length;
    const bytes = estimateJsonBytes(map);
    if (count > MAX_RFU_PER_SHARD || bytes > MAX_RFU_SHARD_BYTES) {
      result.push({ shardKey, count, approxKb: Math.round(bytes / 1024) });
    }
  }
  return result;
}

export async function rebalanceOversizedRfuShardsCloud(
  workspaceId: string,
  rfuByMonth: Record<string, Record<string, RfuHistoryRecord>>,
  knownRfuMonths: string[],
  user: User
): Promise<{ splitCount: number; newShards: string[] }> {
  const actor = toActor(user);
  const allKnown = new Set<string>([...knownRfuMonths, ...Object.keys(rfuByMonth)]);
  const oversized = findOversizedRfuShards(rfuByMonth);
  if (oversized.length === 0) {
    return { splitCount: 0, newShards: [] };
  }

  const newShards: string[] = [];
  let splitCount = 0;

  for (const { shardKey } of oversized) {
    const sourceMap = rfuByMonth[shardKey] ?? {};
    const items = Object.values(sourceMap).map(cleanRfuRecord);
    if (items.length === 0) continue;

    const baseMonth = getBaseMonthFromShardKey(shardKey);
    const chunks: Record<string, RfuHistoryRecord>[] = [];
    let currentChunk: Record<string, RfuHistoryRecord> = {};
    let currentCount = 0;
    let currentBytes = 0;

    for (const item of items) {
      const itemBytes = estimateJsonBytes(item) + 64;
      if (
        currentCount > 0 &&
        (currentCount >= 240 || currentBytes + itemBytes >= 350_000)
      ) {
        chunks.push(currentChunk);
        currentChunk = {};
        currentCount = 0;
        currentBytes = 0;
      }
      currentChunk[item.id] = item;
      currentCount += 1;
      currentBytes += itemBytes;
    }
    if (currentCount > 0) {
      chunks.push(currentChunk);
    }

    if (chunks.length <= 1) continue;

    // 1. Write overflow shards FIRST so no records can ever be lost
    const createdOverflowKeys: string[] = [];
    let suffix = 2;
    for (let i = 1; i < chunks.length; i += 1) {
      while (allKnown.has(`${baseMonth}_${suffix}`)) {
        suffix += 1;
      }
      const overflowKey = `${baseMonth}_${suffix}`.slice(0, 16);
      allKnown.add(overflowKey);
      suffix += 1;

      const overflowPath = `workspaces/${workspaceId}/rfuMonths/${overflowKey}`;
      try {
        await setDoc(doc(db, 'workspaces', workspaceId, 'rfuMonths', overflowKey), {
          monthKey: overflowKey,
          records: chunks[i],
          updatedAt: serverTimestamp(),
          updatedByUid: actor.uid,
          updatedByName: actor.displayName,
        });
        createdOverflowKeys.push(overflowKey);
        newShards.push(overflowKey);
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, overflowPath);
      }
    }

    // 2. Register new shards in board/meta BEFORE shrinking the original doc
    for (const overflowKey of createdOverflowKeys) {
      await ensureMonthKeyInMeta(workspaceId, 'rfuMonths', overflowKey, actor.uid);
    }

    // 3. Shrink the original oversized shard to only the first chunk
    const origPath = `workspaces/${workspaceId}/rfuMonths/${shardKey}`;
    try {
      await setDoc(doc(db, 'workspaces', workspaceId, 'rfuMonths', shardKey), {
        monthKey: shardKey,
        records: chunks[0],
        updatedAt: serverTimestamp(),
        updatedByUid: actor.uid,
        updatedByName: actor.displayName,
      });
      splitCount += 1;
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, origPath);
    }
  }

  return { splitCount, newShards };
}

export async function deleteRfuRecordCloud(
  workspaceId: string,
  record: RfuHistoryRecord,
  user: User,
  shardKeyOverride?: string
): Promise<void> {
  const actor = toActor(user);
  const safeId = sanitizeId(record.id);
  const monthKey = shardKeyOverride || getMonthKeyFromDate(record.tanggalRfu);
  const monthPath = `workspaces/${workspaceId}/rfuMonths/${monthKey}`;
  try {
    await updateDoc(doc(db, 'workspaces', workspaceId, 'rfuMonths', monthKey), {
      [`records.${safeId}`]: deleteField(),
      updatedAt: serverTimestamp(),
      updatedByUid: actor.uid,
      updatedByName: actor.displayName,
    });
  } catch (err) {
    if (isNotFoundFirestoreError(err)) return;
    handleFirestoreError(err, OperationType.UPDATE, monthPath);
  }
}

export async function clearAllRfuMonthsCloud(
  workspaceId: string,
  monthKeys: string[],
  user: User
): Promise<void> {
  const actor = toActor(user);
  for (const monthKey of monthKeys) {
    const path = `workspaces/${workspaceId}/rfuMonths/${monthKey}`;
    try {
      const ref = doc(db, 'workspaces', workspaceId, 'rfuMonths', monthKey);
      const snap = await getDoc(ref);
      if (snap.exists()) {
        await setDoc(ref, {
          monthKey,
          records: {},
          updatedAt: serverTimestamp(),
          updatedByUid: actor.uid,
          updatedByName: actor.displayName,
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, path);
    }
  }
}

export async function setHourlyOverrideCloud(
  workspaceId: string,
  override: HourlySlotOverride,
  knownHourlyMonths: string[],
  user: User
): Promise<void> {
  const actor = toActor(user);
  const cleaned = cleanHourlyOverride(override);
  const monthKey = getMonthKeyFromDate(cleaned.shiftDate);
  const monthPath = `workspaces/${workspaceId}/hourlyMonths/${monthKey}`;
  const monthRef = doc(db, 'workspaces', workspaceId, 'hourlyMonths', monthKey);

  try {
    await setDoc(
      monthRef,
      {
        monthKey,
        overrides: { [cleaned.key]: cleaned },
        updatedAt: serverTimestamp(),
        updatedByUid: actor.uid,
        updatedByName: actor.displayName,
      },
      { merge: true }
    );

    if (!knownHourlyMonths.includes(monthKey)) {
      await ensureMonthKeyInMeta(workspaceId, 'hourlyMonths', monthKey, actor.uid);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, monthPath);
  }
}

export async function clearHourlyOverrideCloud(
  workspaceId: string,
  overrideKey: string,
  user: User
): Promise<void> {
  const actor = toActor(user);
  const safeKey = sanitizeId(overrideKey);
  const shiftDatePart = overrideKey.split('__')[0] ?? '';
  const monthKey = getMonthKeyFromDate(shiftDatePart);
  const monthPath = `workspaces/${workspaceId}/hourlyMonths/${monthKey}`;

  try {
    await updateDoc(doc(db, 'workspaces', workspaceId, 'hourlyMonths', monthKey), {
      [`overrides.${safeKey}`]: deleteField(),
      updatedAt: serverTimestamp(),
      updatedByUid: actor.uid,
      updatedByName: actor.displayName,
    });
  } catch (err) {
    if (isNotFoundFirestoreError(err)) return;
    handleFirestoreError(err, OperationType.UPDATE, monthPath);
  }
}

export interface ForceRefreshWorkspaceResult {
  activeBd?: BreakdownRecord[];
  activeBdIdsByUnit?: Record<string, string[]>;
  scmTracking?: Record<string, ScmPartTrackingRecord>;
  fleet?: FleetUnit[];
  meta?: BoardMetaState;
  sheetConfig?: WorkspaceSheetConfig | null;
  rfuByMonth: Record<string, Record<string, RfuHistoryRecord>>;
  hourlyByMonth: Record<string, Record<string, HourlySlotOverride>>;
  lastEditorName?: string;
}

export async function forceRefreshWorkspaceFromServer(
  workspaceId: string,
  options?: {
    includeFleet?: boolean;
    includeMeta?: boolean;
    includeSheetConfig?: boolean;
    rfuMonths?: string[];
    hourlyMonths?: string[];
  }
): Promise<ForceRefreshWorkspaceResult> {
  await enableNetwork(db);

  const result: ForceRefreshWorkspaceResult = {
    rfuByMonth: {},
    hourlyByMonth: {},
  };

  let serverRfuMonths = options?.rfuMonths ?? [];
  let serverHourlyMonths = options?.hourlyMonths ?? [];

  if (options?.includeMeta !== false) {
    const metaSnap = await getDocFromServer(
      doc(db, 'workspaces', workspaceId, 'board', 'meta')
    ).catch(() => null);
    if (metaSnap?.exists()) {
      const data = metaSnap.data();
      const rawTarget = Number(data.targetPaPct);
      const targetPaPct =
        Number.isFinite(rawTarget) && rawTarget >= 50 && rawTarget <= 100 ? rawTarget : 90;
      const rfuMonths = Array.isArray(data.rfuMonths)
        ? data.rfuMonths.filter((m): m is string => typeof m === 'string')
        : [];
      const hourlyMonths = Array.isArray(data.hourlyMonths)
        ? data.hourlyMonths.filter((m): m is string => typeof m === 'string')
        : [];
      result.meta = { rfuMonths, hourlyMonths, targetPaPct };
      serverRfuMonths = Array.from(new Set([...serverRfuMonths, ...rfuMonths]));
      serverHourlyMonths = Array.from(new Set([...serverHourlyMonths, ...hourlyMonths]));
    }
  }

  const [bdRes, scmRes, fleetRes, sheetRes, rfuResList, hourlyResList] = await Promise.all([
    getDocFromServer(doc(db, 'workspaces', workspaceId, 'board', 'activeBd')).catch(() => null),
    getDocFromServer(doc(db, 'workspaces', workspaceId, 'board', 'scmTracking')).catch(() => null),
    options?.includeFleet !== false
      ? getDocFromServer(doc(db, 'workspaces', workspaceId, 'board', 'fleet')).catch(() => null)
      : Promise.resolve(null),
    options?.includeSheetConfig
      ? getDocFromServer(doc(db, 'workspaces', workspaceId, 'board', 'sheetConfig')).catch(() => null)
      : Promise.resolve(null),
    Promise.all(
      serverRfuMonths.map(async (monthKey) => {
        const snap = await getDocFromServer(
          doc(db, 'workspaces', workspaceId, 'rfuMonths', monthKey)
        ).catch(() => null);
        return { monthKey, snap };
      })
    ),
    Promise.all(
      serverHourlyMonths.map(async (monthKey) => {
        const snap = await getDocFromServer(
          doc(db, 'workspaces', workspaceId, 'hourlyMonths', monthKey)
        ).catch(() => null);
        return { monthKey, snap };
      })
    ),
  ]);

  if (bdRes?.exists()) {
    const data = bdRes.data();
    const rawRecords = (data.records ?? {}) as Record<string, BreakdownRecord>;
    result.activeBd = parseActiveBdSnapshotMap(rawRecords);
    result.activeBdIdsByUnit = collectActiveBdIdsByUnit(rawRecords);
    if (typeof data.updatedByName === 'string') {
      result.lastEditorName = data.updatedByName;
    }
  }

  if (scmRes) {
    if (!scmRes.exists()) {
      result.scmTracking = {};
    } else {
      const data = scmRes.data();
      const rawRecords = (data.records ?? {}) as Record<string, ScmPartTrackingRecord>;
      const cleanedMap: Record<string, ScmPartTrackingRecord> = {};
      for (const [k, v] of Object.entries(rawRecords)) {
        if (v && typeof v === 'object') {
          cleanedMap[k] = cleanScmTrackingRecord(v);
        }
      }
      result.scmTracking = cleanedMap;
    }
  }

  if (fleetRes?.exists()) {
    const data = fleetRes.data();
    const rawUnits = (data.units ?? {}) as Record<string, FleetUnit>;
    result.fleet = Object.values(rawUnits)
      .map(cleanFleetUnit)
      .sort((a, b) => a.orderIndex - b.orderIndex);
  }

  if (sheetRes) {
    if (!sheetRes.exists()) {
      result.sheetConfig = null;
    } else {
      const data = sheetRes.data();
      result.sheetConfig = {
        spreadsheetId: String(data.spreadsheetId ?? ''),
        spreadsheetUrl: String(data.spreadsheetUrl ?? ''),
        spreadsheetTitle: String(data.spreadsheetTitle ?? 'Master Data Monitoring Breakdown'),
        createdByUid: String(data.createdByUid ?? ''),
        createdByName: String(data.createdByName ?? ''),
        lastSyncedAt: String(data.lastSyncedAt ?? ''),
        lastSyncedByUid: String(data.lastSyncedByUid ?? ''),
        lastSyncedByName: String(data.lastSyncedByName ?? ''),
        lastRowSummary: String(data.lastRowSummary ?? ''),
        appsScriptUrl: typeof data.appsScriptUrl === 'string' ? data.appsScriptUrl : '',
        appsScriptSecret: typeof data.appsScriptSecret === 'string' ? data.appsScriptSecret : '',
      };
    }
  }

  for (const { monthKey, snap } of rfuResList) {
    if (!snap) continue;
    if (!snap.exists()) {
      result.rfuByMonth[monthKey] = {};
      continue;
    }
    const raw = (snap.data().records ?? {}) as Record<string, RfuHistoryRecord>;
    const cleaned: Record<string, RfuHistoryRecord> = {};
    for (const [k, v] of Object.entries(raw)) {
      cleaned[k] = cleanRfuRecord(v);
    }
    result.rfuByMonth[monthKey] = cleaned;
  }

  for (const { monthKey, snap } of hourlyResList) {
    if (!snap) continue;
    if (!snap.exists()) {
      result.hourlyByMonth[monthKey] = {};
      continue;
    }
    const raw = (snap.data().overrides ?? {}) as Record<string, HourlySlotOverride>;
    const cleaned: Record<string, HourlySlotOverride> = {};
    for (const [k, v] of Object.entries(raw)) {
      cleaned[k] = cleanHourlyOverride(v);
    }
    result.hourlyByMonth[monthKey] = cleaned;
  }

  return result;
}

export async function fetchActiveBoardSnapshotFromServer(
  workspaceId: string
): Promise<{
  activeBd?: BreakdownRecord[];
  activeBdIdsByUnit?: Record<string, string[]>;
  scmTracking?: Record<string, ScmPartTrackingRecord>;
  lastEditorName?: string;
}> {
  await enableNetwork(db);
  const [bdRes, scmRes] = await Promise.all([
    getDocFromServer(doc(db, 'workspaces', workspaceId, 'board', 'activeBd')).catch(() => null),
    getDocFromServer(doc(db, 'workspaces', workspaceId, 'board', 'scmTracking')).catch(() => null),
  ]);

  const out: {
    activeBd?: BreakdownRecord[];
    activeBdIdsByUnit?: Record<string, string[]>;
    scmTracking?: Record<string, ScmPartTrackingRecord>;
    lastEditorName?: string;
  } = {};

  if (bdRes?.exists()) {
    const data = bdRes.data();
    const rawRecords = (data.records ?? {}) as Record<string, BreakdownRecord>;
    out.activeBd = parseActiveBdSnapshotMap(rawRecords);
    out.activeBdIdsByUnit = collectActiveBdIdsByUnit(rawRecords);
    if (typeof data.updatedByName === 'string') {
      out.lastEditorName = data.updatedByName;
    }
  }

  if (scmRes) {
    if (!scmRes.exists()) {
      out.scmTracking = {};
    } else {
      const data = scmRes.data();
      const rawRecords = (data.records ?? {}) as Record<string, ScmPartTrackingRecord>;
      const cleanedMap: Record<string, ScmPartTrackingRecord> = {};
      for (const [k, v] of Object.entries(rawRecords)) {
        if (v && typeof v === 'object') {
          cleanedMap[k] = cleanScmTrackingRecord(v);
        }
      }
      out.scmTracking = cleanedMap;
    }
  }

  return out;
}

export async function migrateLocalSnapshotToCloud(
  workspaceId: string,
  localData: {
    masterUnits: FleetUnit[];
    bdRecords: BreakdownRecord[];
    rfuHistory: RfuHistoryRecord[];
    hourlyOverrides: Record<string, HourlySlotOverride>;
  },
  knownRfuMonths: string[],
  knownHourlyMonths: string[],
  user: User
): Promise<void> {
  if (localData.masterUnits.length > 0) {
    await saveFleetUnitsReplace(workspaceId, localData.masterUnits, user);
  }
  if (localData.bdRecords.length > 0) {
    await upsertManyBdRecordsCloud(workspaceId, localData.bdRecords, user);
  }
  if (localData.rfuHistory.length > 0) {
    await upsertRfuRecordsCloud(workspaceId, localData.rfuHistory, knownRfuMonths, user);
  }
  for (const ov of Object.values(localData.hourlyOverrides)) {
    await setHourlyOverrideCloud(workspaceId, ov, knownHourlyMonths, user);
  }
}
