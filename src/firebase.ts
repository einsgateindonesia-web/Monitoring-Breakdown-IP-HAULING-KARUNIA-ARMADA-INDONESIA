import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithPopup, User } from 'firebase/auth';
import {
  clearIndexedDbPersistence,
  doc,
  enableNetwork,
  Firestore,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  memoryLocalCache,
  terminate,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);

const firestoreDatabaseId =
  (firebaseConfig as { firestoreDatabaseId?: string }).firestoreDatabaseId ||
  'ai-studio-fleetbdopsmonito-8b5955b7-cbb3-4d59-bf9a-9650e1e2f2e5';

const LEGACY_CACHE_CLEANED_KEY = 'fleetbd_memcache_migrated_v3';

async function deleteLegacyFirestoreIndexedDbs(): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  try {
    const dbFactory = indexedDB as IDBFactory & {
      databases?: () => Promise<Array<{ name?: string }>>;
    };
    if (typeof dbFactory.databases === 'function') {
      const list = await dbFactory.databases();
      await Promise.all(
        list
          .map((d) => d.name)
          .filter((name): name is string => Boolean(name && name.toLowerCase().includes('firestore')))
          .map(
            (name) =>
              new Promise<void>((resolve) => {
                try {
                  const req = indexedDB.deleteDatabase(name);
                  req.onsuccess = () => resolve();
                  req.onerror = () => resolve();
                  req.onblocked = () => resolve();
                } catch {
                  resolve();
                }
              })
          )
      );
    }
  } catch {
    // Ignore storage enumeration restriction
  }
}

if (typeof window !== 'undefined') {
  try {
    if (!localStorage.getItem(LEGACY_CACHE_CLEANED_KEY)) {
      localStorage.setItem(LEGACY_CACHE_CLEANED_KEY, '1');
      void deleteLegacyFirestoreIndexedDbs();
    }
  } catch {
    // Ignore storage restriction
  }
}

let dbInstance: Firestore;
try {
  dbInstance = initializeFirestore(
    app,
    {
      localCache: memoryLocalCache(),
    },
    firestoreDatabaseId
  );
} catch {
  dbInstance = getFirestore(app, firestoreDatabaseId);
}

export const db = dbInstance;
export const auth = getAuth(app);

export const SCOPES = [
  'https://www.googleapis.com/auth/spreadsheets',
] as const;

// Basic Google Sign-In provider (no sensitive Workspace scopes) so any personal email can sign in seamlessly
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

// Dedicated provider with Google Sheets scope, requested on-demand only when syncing Spreadsheet
export const sheetsGoogleProvider = new GoogleAuthProvider();
for (const scope of SCOPES) {
  sheetsGoogleProvider.addScope(scope);
}
sheetsGoogleProvider.setCustomParameters({ prompt: 'select_account consent' });

// Session storage backed cache for Google Workspace OAuth access token so page refreshes retain authorization
let cachedWorkspaceAccessToken: string | null =
  typeof sessionStorage !== 'undefined'
    ? sessionStorage.getItem('ip_hauling_sheets_token')
    : null;

export function setCachedWorkspaceAccessToken(token: string | null): void {
  cachedWorkspaceAccessToken = token && token.trim() ? token.trim() : null;
  if (typeof sessionStorage !== 'undefined') {
    if (cachedWorkspaceAccessToken) {
      sessionStorage.setItem('ip_hauling_sheets_token', cachedWorkspaceAccessToken);
    } else {
      sessionStorage.removeItem('ip_hauling_sheets_token');
    }
  }
}

export function getCachedWorkspaceAccessToken(): string | null {
  if (!cachedWorkspaceAccessToken && typeof sessionStorage !== 'undefined') {
    cachedWorkspaceAccessToken = sessionStorage.getItem('ip_hauling_sheets_token');
  }
  return cachedWorkspaceAccessToken;
}

export async function requestGoogleSheetsAccessToken(): Promise<{
  user: User;
  accessToken: string;
}> {
  const result = await signInWithPopup(auth, sheetsGoogleProvider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  if (!credential?.accessToken) {
    throw new Error('Izin akses Google Sheets tidak diperoleh. Pastikan izin Spreadsheet dicentang saat masuk.');
  }

  try {
    const infoRes = await fetch(
      `https://www.googleapis.com/oauth2/v3/tokeninfo?access_token=${encodeURIComponent(
        credential.accessToken
      )}`
    );
    if (infoRes.ok) {
      const info = (await infoRes.json()) as { scope?: string };
      const granted = String(info.scope ?? '');
      if (!granted.includes('https://www.googleapis.com/auth/spreadsheets')) {
        const scopeErr = new Error(
          'Kotak izin Google Sheets belum dicentang saat login Google. Silakan ulangi dan centang izin Google Sheets, atau gunakan Apps Script Bridge.'
        ) as Error & { code?: string };
        scopeErr.code = 'sheets/missing-scope';
        throw scopeErr;
      }
    }
  } catch (err) {
    if (
      typeof err === 'object' &&
      err !== null &&
      'code' in err &&
      (err as { code?: unknown }).code === 'sheets/missing-scope'
    ) {
      throw err;
    }
    // If tokeninfo endpoint is unreachable, proceed and let Sheets API validate
  }

  setCachedWorkspaceAccessToken(credential.accessToken);
  return { user: result.user, accessToken: credential.accessToken };
}

export async function hashNormalizedEmail(email: string): Promise<string> {
  const normalized = email.trim().toLowerCase();
  const encoder = new TextEncoder();
  const data = encoder.encode(normalized);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export const BOOTSTRAPPED_ADMIN_EMAIL = 'einsgateindonesia@gmail.com';
export const DEFAULT_WORKSPACE_ID = 'ip-hauling-kai';
export const DEFAULT_WORKSPACE_NAME = 'IP HAULING KARUNIA ARMADA INDONESIA';

export const BLUEPRINT_LIMITS = {
  maxIdLength: 128,
  maxDisplayNameLength: 80,
  maxEmailLength: 160,
  maxWorkspaceNameLength: 120,
  maxInviteCodeLength: 64,
  maxMonthsCount: 120,
  maxUnitsCount: 1000,
  maxActiveBdCount: 500,
  maxRfuPerMonthCount: 1500,
  maxHourlyPerMonthCount: 1000,
  validIdRegex: /^[a-zA-Z0-9_-]+$/,
} as const;

export function sanitizeDisplayName(rawName: string | null | undefined, email?: string | null): string {
  const fallback = email ? email.split('@')[0] : 'Operator Tim';
  const cleaned = (rawName || fallback || 'Operator Tim').trim().replace(/\s+/g, ' ');
  return cleaned.slice(0, BLUEPRINT_LIMITS.maxDisplayNameLength) || 'Operator Tim';
}

export function sanitizeId(raw: string): string {
  return raw.trim().replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, BLUEPRINT_LIMITS.maxIdLength);
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function isTransientNetworkError(error: unknown): boolean {
  const raw =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
      ? error
      : JSON.stringify(error ?? '');
  const lower = raw.toLowerCase();
  if (lower.includes('permission') || lower.includes('insufficient')) {
    return false;
  }
  return (
    lower.includes('unavailable') ||
    lower.includes('client is offline') ||
    lower.includes('network-request-failed') ||
    lower.includes('networkerror') ||
    lower.includes('failed to fetch') ||
    lower.includes('err_internet_disconnected') ||
    lower.includes('aborted')
  );
}

export function isRecoverableWatchStreamError(error: unknown): boolean {
  const raw =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
      ? error
      : JSON.stringify(error ?? '');
  const lower = raw.toLowerCase();
  if (
    lower.includes('permission') ||
    lower.includes('insufficient') ||
    lower.includes('quota')
  ) {
    return false;
  }
  return (
    lower.includes('target id already exists') ||
    lower.includes('already-exists') ||
    lower.includes('unavailable') ||
    lower.includes('client is offline') ||
    lower.includes('aborted') ||
    lower.includes('internal')
  );
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function parseFirestoreOrAuthError(error: unknown): {
  code: string;
  message: string;
  path: string | null;
} {
  const fallbackCode =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code ?? '')
      : '';
  const rawMessage = error instanceof Error ? error.message : String(error ?? '');

  try {
    const parsed = JSON.parse(rawMessage) as { error?: unknown; path?: unknown };
    if (parsed && typeof parsed.error === 'string') {
      const innerMsg = parsed.error;
      const lower = innerMsg.toLowerCase();
      const derivedCode =
        fallbackCode ||
        (lower.includes('permission') || lower.includes('insufficient')
          ? 'permission-denied'
          : lower.includes('unavailable') || lower.includes('offline')
          ? 'unavailable'
          : '');
      return {
        code: derivedCode,
        message: innerMsg,
        path: typeof parsed.path === 'string' ? parsed.path : null,
      };
    }
  } catch {
    // Plain error message
  }

  const lowerRaw = rawMessage.toLowerCase();
  const derivedCode =
    fallbackCode ||
    (lowerRaw.includes('permission') || lowerRaw.includes('insufficient')
      ? 'permission-denied'
      : lowerRaw.includes('unavailable') || lowerRaw.includes('offline')
      ? 'unavailable'
      : '');

  return {
    code: derivedCode,
    message: rawMessage,
    path: null,
  };
}

async function testConnection() {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return;
  }
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        return;
      }
      try {
        await getDocFromServer(doc(db, 'test', 'connection'));
      } catch (retryError) {
        if (retryError instanceof Error && retryError.message.includes('the client is offline')) {
          console.error('Please check your Firebase configuration.');
        }
      }
    }
  }
}

void testConnection();

let reconnectPromise: Promise<void> | null = null;
let lastReconnectAttemptMs = 0;

export async function reconnectFirestoreNetwork(): Promise<void> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return;
  }
  if (reconnectPromise) {
    return reconnectPromise;
  }
  const now = Date.now();
  if (now - lastReconnectAttemptMs < 8_000) {
    return;
  }
  lastReconnectAttemptMs = now;
  reconnectPromise = enableNetwork(db)
    .catch(() => {})
    .finally(() => {
      reconnectPromise = null;
    });
  return reconnectPromise;
}

export async function resetFirestoreLocalCache(): Promise<void> {
  try {
    await terminate(db);
  } catch {
    // Ignore terminate error
  }
  try {
    await clearIndexedDbPersistence(db);
  } catch {
    // Ignore if memory cache active
  }
  await deleteLegacyFirestoreIndexedDbs();
  if (typeof window !== 'undefined') {
    window.location.reload();
  }
}

export async function probeFirestoreConnection(workspaceId: string): Promise<{
  ok: boolean;
  reason?: string;
}> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      ok: false,
      reason: 'Perangkat sedang offline. Perubahan tersimpan lokal dan akan dikirim saat internet aktif.',
    };
  }
  try {
    await Promise.race([
      getDocFromServer(doc(db, 'workspaces', workspaceId)),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('timeout probing firestore')), 8_000)
      ),
    ]);
    return { ok: true };
  } catch (err) {
    const parsed = parseFirestoreOrAuthError(err);
    const lower = parsed.message.toLowerCase();
    if (lower.includes('quota')) {
      return {
        ok: false,
        reason:
          'Kuota harian database Firestore habis (Quota exceeded). Data tetap aman di perangkat dan kuota reset besok.',
      };
    }
    if (parsed.code === 'permission-denied') {
      return {
        ok: false,
        reason: `Akses tulis ke Cloud ditolak (${parsed.path || 'permission-denied'}).`,
      };
    }
    return {
      ok: false,
      reason:
        'Server Cloud belum merespons (koneksi lambat/terblokir). Perubahan lokal tetap tersimpan aman di perangkat.',
    };
  }
}
