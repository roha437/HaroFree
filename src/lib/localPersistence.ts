import type { DraftRecoveryMetadata } from '../types/harofree';
import { PersistedProjectDraftSchema } from './schema';

export const DRAFT_DB_NAME = 'harofree_v3_db';
export const DRAFT_STORE_NAME = 'drafts';
export const DRAFT_DB_VERSION = 1;
export const DRAFT_SCHEMA_VERSION = 1;
export const ACTIVE_DRAFT_KEY = 'active_project_draft';
export const RECOVERY_PREF_KEY = 'harofree_local_recovery_enabled';

export type PersistenceResult<T = void> =
  | { ok: true; data: T }
  | { ok: false; reason: 'unavailable' | 'corrupted' | 'schema_mismatch' | 'quota_exceeded' | 'io_error' | 'empty'; message: string };

export interface PersistedProjectDraftPayload {
  schemaVersion: number;
  savedAtIso: string;
  projectId: string;
  projectTitle: string;
  originalMessage: string;
  draftInput: string;
  analysisMode: 'local' | 'ai';
  preferredMode: 'local' | 'ai';
  domain: 'web' | 'ecommerce' | 'mobile' | 'logo' | 'graphic' | 'software' | 'general';
  hasActiveAnalysis: boolean;
  findings: Record<string, unknown>[];
  tasks: Record<string, unknown>[];
  questions: Record<string, unknown>[];
  briefSections: Record<string, unknown>[];
  clientReplies: Record<string, unknown>[];
  replyProposals: Record<string, unknown>[];
  scopeChangeCandidates: Record<string, unknown>[];
  approvedBaselines: Record<string, unknown>[];
  activeBaselineId: string | null;
  scopeChangeRequests: Record<string, unknown>[];
  scopeChangeRecords: Record<string, unknown>[];
  activeScopeRequestId: string | null;
  workingRevisionAppliedBaselineId: string | null;
  questionSortMode: 'manual' | 'impact';
  messagePreviewCustom: string | null;
  messagePreviewEdited: boolean;
  selectedExportSections?: Record<string, boolean>;
  privacyOptions?: Record<string, unknown>;
}

/** Validates raw parsed draft data strictly against schemaVersion and Zod schema */
export function validatePersistedDraftPayload(
  raw: unknown
): PersistenceResult<PersistedProjectDraftPayload> {
  if (!raw || typeof raw !== 'object') {
    return {
      ok: false,
      reason: 'corrupted',
      message: 'Saved draft data appears corrupted and could not be restored. You can continue with a fresh workspace.',
    };
  }

  const versionCandidate = (raw as { schemaVersion?: unknown }).schemaVersion;
  if (typeof versionCandidate !== 'number' || versionCandidate !== DRAFT_SCHEMA_VERSION) {
    return {
      ok: false,
      reason: 'schema_mismatch',
      message: 'Saved draft uses an older or incompatible local storage version. Please clear it or start a fresh workspace.',
    };
  }

  const parsed = PersistedProjectDraftSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      reason: 'corrupted',
      message: 'Saved draft failed integrity validation. Your workspace remains safe and you can continue without restoring.',
    };
  }

  return { ok: true, data: parsed.data as PersistedProjectDraftPayload };
}

export function extractDraftMetadata(draft: PersistedProjectDraftPayload): DraftRecoveryMetadata {
  return {
    projectId: draft.projectId,
    projectTitle: draft.projectTitle || 'Untitled Project',
    savedAtIso: draft.savedAtIso,
    schemaVersion: draft.schemaVersion,
    baselineCount: draft.approvedBaselines.length,
    findingsCount: draft.findings.length,
    hasActiveAnalysis: draft.hasActiveAnalysis,
  };
}

export function isIndexedDbAvailable(): boolean {
  try {
    return typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined' && window.indexedDB !== null;
  } catch {
    return false;
  }
}

export function getDraftRecoveryPreference(): boolean {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return false;
    const val = window.localStorage.getItem(RECOVERY_PREF_KEY);
    return val === 'true';
  } catch {
    return false;
  }
}

export function setDraftRecoveryPreference(enabled: boolean): boolean {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return false;
    window.localStorage.setItem(RECOVERY_PREF_KEY, enabled ? 'true' : 'false');
    return true;
  } catch {
    return false;
  }
}

function openDraftDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!isIndexedDbAvailable()) {
      reject(new Error('INDEXEDDB_UNAVAILABLE'));
      return;
    }
    try {
      const req = window.indexedDB.open(DRAFT_DB_NAME, DRAFT_DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(DRAFT_STORE_NAME)) {
          db.createObjectStore(DRAFT_STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error('INDEXEDDB_OPEN_FAILED'));
      req.onblocked = () => reject(new Error('INDEXEDDB_BLOCKED'));
    } catch (err) {
      reject(err);
    }
  });
}

function mapStorageError(err: unknown): { reason: 'unavailable' | 'quota_exceeded' | 'io_error'; message: string } {
  const name = err && typeof err === 'object' && 'name' in err ? String((err as { name: unknown }).name) : '';
  const msg = err instanceof Error ? err.message : String(err);
  if (name === 'QuotaExceededError' || /quota/i.test(msg)) {
    return {
      reason: 'quota_exceeded',
      message: 'Browser storage quota exceeded. Export your brief or clear old saved drafts to free space.',
    };
  }
  if (/UNAVAILABLE|SecurityError|InvalidStateError|blocked/i.test(msg) || name === 'SecurityError') {
    return {
      reason: 'unavailable',
      message: 'Local browser storage is unavailable (private browsing or restricted context). You can continue working in this session.',
    };
  }
  return {
    reason: 'io_error',
    message: 'Unable to access local draft recovery storage. You can continue working safely in memory.',
  };
}

export async function saveProjectDraft(
  payload: PersistedProjectDraftPayload
): Promise<PersistenceResult<DraftRecoveryMetadata>> {
  const validated = validatePersistedDraftPayload(payload);
  if (!validated.ok) return validated;

  if (!isIndexedDbAvailable()) {
    return {
      ok: false,
      reason: 'unavailable',
      message: 'IndexedDB is unavailable in this browser context. Your project remains open in memory.',
    };
  }

  let db: IDBDatabase | null = null;
  try {
    db = await openDraftDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db!.transaction(DRAFT_STORE_NAME, 'readwrite');
      const store = tx.objectStore(DRAFT_STORE_NAME);
      const req = store.put(validated.data, ACTIVE_DRAFT_KEY);
      req.onerror = () => reject(req.error ?? new Error('PUT_FAILED'));
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('TX_FAILED'));
      tx.onabort = () => reject(tx.error ?? new Error('TX_ABORTED'));
    });
    return { ok: true, data: extractDraftMetadata(validated.data) };
  } catch (err) {
    return { ok: false, ...mapStorageError(err) };
  } finally {
    try {
      db?.close();
    } catch {
      // ignore close errors
    }
  }
}

export async function loadProjectDraft(): Promise<PersistenceResult<PersistedProjectDraftPayload>> {
  if (!isIndexedDbAvailable()) {
    return {
      ok: false,
      reason: 'unavailable',
      message: 'IndexedDB is unavailable in this browser context. You can continue working without local draft recovery.',
    };
  }

  let db: IDBDatabase | null = null;
  try {
    db = await openDraftDb();
    const raw = await new Promise<unknown>((resolve, reject) => {
      const tx = db!.transaction(DRAFT_STORE_NAME, 'readonly');
      const store = tx.objectStore(DRAFT_STORE_NAME);
      const req = store.get(ACTIVE_DRAFT_KEY);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error('GET_FAILED'));
    });
    if (raw === undefined || raw === null) {
      return { ok: false, reason: 'empty', message: 'No locally saved draft found.' };
    }
    return validatePersistedDraftPayload(raw);
  } catch (err) {
    return { ok: false, ...mapStorageError(err) };
  } finally {
    try {
      db?.close();
    } catch {
      // ignore close errors
    }
  }
}

export async function clearSavedProjectDraft(): Promise<PersistenceResult<void>> {
  if (!isIndexedDbAvailable()) {
    return { ok: true, data: undefined };
  }
  let db: IDBDatabase | null = null;
  try {
    db = await openDraftDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db!.transaction(DRAFT_STORE_NAME, 'readwrite');
      const store = tx.objectStore(DRAFT_STORE_NAME);
      const req = store.delete(ACTIVE_DRAFT_KEY);
      req.onerror = () => reject(req.error ?? new Error('DELETE_FAILED'));
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('TX_FAILED'));
    });
    return { ok: true, data: undefined };
  } catch (err) {
    return { ok: false, ...mapStorageError(err) };
  } finally {
    try {
      db?.close();
    } catch {
      // ignore close errors
    }
  }
}
