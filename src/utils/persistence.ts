import type {
  CameraProjection,
  CameraSnapshot,
  StoredProject,
  StoredProjectSummary,
  UIPreferences,
  XYZDataset,
} from '../types/molecule';

export const ATOM_SIZE_DEFAULT_VERSION = 2;
export const PROJECTION_DEFAULT_VERSION = 2;

export const DEFAULT_UI_PREFS: UIPreferences = {
  showAssignedMolecules: false,
  showPeriodicImages: false,
  periodicRange: 'face',
  showAtomIds: false,
  showSimulationBox: true,
  atomSizeScale: 1.2,
  atomSizeDefaultVersion: ATOM_SIZE_DEFAULT_VERSION,
  projectionDefaultVersion: PROJECTION_DEFAULT_VERSION,
  validationMode: 'urea',
  checkDistances: false,
  isolatedMoleculeId: null,
  requiredMolecules: [],
};

export function normalizeRestoredPreferences(
  saved?: Partial<UIPreferences>,
  savedCamera?: CameraSnapshot | null,
): {
  prefs: UIPreferences;
  projection: CameraProjection;
  cameraState: CameraSnapshot | null;
} {
  const safeRequired = Array.isArray(saved?.requiredMolecules)
    ? saved!.requiredMolecules.filter(
        (m) =>
          m &&
          typeof m.id === 'string' &&
          typeof m.name === 'string' &&
          Number.isInteger(m.totalAtoms) &&
          m.totalAtoms > 0 &&
          m.elements &&
          typeof m.elements === 'object',
      )
    : [];

  const merged: UIPreferences = {
    ...DEFAULT_UI_PREFS,
    ...(saved ?? {}),
    requiredMolecules: safeRequired,
    showAssignedMolecules: false,
    isolatedMoleculeId: null,
  };
  if (
    (saved?.atomSizeDefaultVersion ?? 1) < ATOM_SIZE_DEFAULT_VERSION &&
    merged.atomSizeScale === 1.0
  ) {
    merged.atomSizeScale = 1.2;
  }
  merged.atomSizeDefaultVersion = ATOM_SIZE_DEFAULT_VERSION;

  const shouldMigrateProjection =
    (saved?.projectionDefaultVersion ?? 1) < PROJECTION_DEFAULT_VERSION;
  const projection: CameraProjection = shouldMigrateProjection
    ? 'orthographic'
    : (savedCamera?.projection ?? 'orthographic');
  merged.projectionDefaultVersion = PROJECTION_DEFAULT_VERSION;

  const cameraState: CameraSnapshot | null = savedCamera
    ? { ...savedCamera, projection }
    : null;

  return { prefs: merged, projection, cameraState };
}

const DB_NAME = 'molecule-id-labeller-db';
const DB_VERSION = 1;
const STORE_PROJECTS = 'projects';
const STORE_META = 'app_meta';
const META_LAST_PROJECT_KEY = 'lastProjectId';

export interface ProgressBackupPayload {
  schemaVersion: 1;
  app: 'Molecule ID Labeller';
  exportedAt: string;
  fingerprint: string;
  fileName: string;
  atomCount: number;
  molAssignments: number[];
  dataset: XYZDataset;
  uiPrefs: UIPreferences;
  cameraState?: CameraSnapshot | null;
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is not available in this browser environment.'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_PROJECTS)) {
        const store = db.createObjectStore(STORE_PROJECTS, { keyPath: 'id' });
        store.createIndex('updatedAt', 'updatedAt', { unique: false });
        store.createIndex('fingerprint', 'fingerprint', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META, { keyPath: 'key' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error('Failed to open IndexedDB database.'));
    request.onblocked = () =>
      reject(new Error('IndexedDB upgrade blocked by another open tab.'));
  });
}

/**
 * Persists a complete project to IndexedDB and resolves ONLY after tx.oncomplete fires.
 */
export async function saveProjectToIDB(project: StoredProject): Promise<void> {
  // Optional test hook for simulating IDB write failures in browser verification
  if (
    typeof window !== 'undefined' &&
    (window as unknown as { __FORCE_IDB_ERROR__?: boolean }).__FORCE_IDB_ERROR__
  ) {
    throw new Error('Simulated IndexedDB write failure (storage quota or I/O error).');
  }

  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    let tx: IDBTransaction;
    try {
      tx = db.transaction([STORE_PROJECTS, STORE_META], 'readwrite');
    } catch (err) {
      db.close();
      reject(err instanceof Error ? err : new Error('Failed to create IndexedDB transaction.'));
      return;
    }

    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      const err = tx.error ?? new Error('IndexedDB transaction failed while saving.');
      db.close();
      reject(err);
    };
    tx.onabort = () => {
      const err = tx.error ?? new Error('IndexedDB transaction aborted before commit.');
      db.close();
      reject(err);
    };

    const projectStore = tx.objectStore(STORE_PROJECTS);
    const metaStore = tx.objectStore(STORE_META);

    projectStore.put(project);
    metaStore.put({ key: META_LAST_PROJECT_KEY, value: project.id });
  });
}

export async function loadProjectByIdFromIDB(id: string): Promise<StoredProject | null> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([STORE_PROJECTS], 'readonly');
    const store = tx.objectStore(STORE_PROJECTS);
    const req = store.get(id);
    req.onsuccess = () => {
      resolve((req.result as StoredProject | undefined) ?? null);
    };
    req.onerror = () => {
      reject(req.error ?? new Error('Failed to read project from IndexedDB.'));
    };
    tx.oncomplete = () => db.close();
    tx.onerror = () => db.close();
  });
}

export async function loadMostRecentProjectFromIDB(): Promise<StoredProject | null> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([STORE_PROJECTS, STORE_META], 'readonly');
    const metaStore = tx.objectStore(STORE_META);
    const projectStore = tx.objectStore(STORE_PROJECTS);

    const lastReq = metaStore.get(META_LAST_PROJECT_KEY);
    lastReq.onsuccess = () => {
      const lastId = (lastReq.result as { key: string; value: string } | undefined)?.value;
      if (lastId) {
        const projReq = projectStore.get(lastId);
        projReq.onsuccess = () => {
          if (projReq.result) {
            resolve(projReq.result as StoredProject);
            return;
          }
          // Fallback to latest by updatedAt
          const allReq = projectStore.getAll();
          allReq.onsuccess = () => {
            const all = (allReq.result as StoredProject[]) ?? [];
            all.sort((a, b) => b.updatedAt - a.updatedAt);
            resolve(all[0] ?? null);
          };
          allReq.onerror = () => reject(allReq.error ?? new Error('Failed to list projects.'));
        };
        projReq.onerror = () => reject(projReq.error ?? new Error('Failed to read last project.'));
      } else {
        const allReq = projectStore.getAll();
        allReq.onsuccess = () => {
          const all = (allReq.result as StoredProject[]) ?? [];
          all.sort((a, b) => b.updatedAt - a.updatedAt);
          resolve(all[0] ?? null);
        };
        allReq.onerror = () => reject(allReq.error ?? new Error('Failed to list projects.'));
      }
    };
    lastReq.onerror = () => reject(lastReq.error ?? new Error('Failed to read project metadata.'));
    tx.oncomplete = () => db.close();
    tx.onerror = () => db.close();
  });
}

export async function listProjectsFromIDB(): Promise<StoredProjectSummary[]> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([STORE_PROJECTS], 'readonly');
    const store = tx.objectStore(STORE_PROJECTS);
    const req = store.getAll();
    req.onsuccess = () => {
      const all = (req.result as StoredProject[]) ?? [];
      const summaries: StoredProjectSummary[] = all
        .map((p) => ({
          id: p.id,
          fingerprint: p.fingerprint,
          fileName: p.fileName,
          atomCount: p.atomCount,
          assignedCount: p.assignedCount,
          uniqueMoleculeCount: p.uniqueMoleculeCount,
          updatedAt: p.updatedAt,
        }))
        .sort((a, b) => b.updatedAt - a.updatedAt);
      resolve(summaries);
    };
    req.onerror = () => reject(req.error ?? new Error('Failed to list saved projects.'));
    tx.oncomplete = () => db.close();
    tx.onerror = () => db.close();
  });
}

export async function deleteProjectFromIDB(id: string): Promise<void> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([STORE_PROJECTS, STORE_META], 'readwrite');
    tx.objectStore(STORE_PROJECTS).delete(id);
    const metaStore = tx.objectStore(STORE_META);
    const lastReq = metaStore.get(META_LAST_PROJECT_KEY);
    lastReq.onsuccess = () => {
      const lastId = (lastReq.result as { key: string; value: string } | undefined)?.value;
      if (lastId === id) {
        metaStore.delete(META_LAST_PROJECT_KEY);
      }
    };
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      const err = tx.error ?? new Error('Failed to delete project from IndexedDB.');
      db.close();
      reject(err);
    };
  });
}

export async function setActiveProjectIdInIDB(id: string): Promise<void> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([STORE_META], 'readwrite');
    tx.objectStore(STORE_META).put({ key: META_LAST_PROJECT_KEY, value: id });
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('Failed to update active project pointer.'));
    };
  });
}

export async function requestPersistentStorage(): Promise<{
  supported: boolean;
  persisted: boolean;
}> {
  if (typeof navigator === 'undefined' || !navigator.storage || !navigator.storage.persist) {
    return { supported: false, persisted: false };
  }
  try {
    const already = navigator.storage.persisted ? await navigator.storage.persisted() : false;
    if (already) return { supported: true, persisted: true };
    const granted = await navigator.storage.persist();
    return { supported: true, persisted: granted };
  } catch {
    return { supported: true, persisted: false };
  }
}

export function createProgressBackupJSON(
  dataset: XYZDataset,
  uiPrefs: UIPreferences,
  cameraState?: CameraSnapshot | null,
): string {
  const payload: ProgressBackupPayload = {
    schemaVersion: 1,
    app: 'Molecule ID Labeller',
    exportedAt: new Date().toISOString(),
    fingerprint: dataset.fingerprint,
    fileName: dataset.fileName,
    atomCount: dataset.atomCount,
    molAssignments: dataset.atoms.map((a) => a.mol),
    dataset,
    uiPrefs,
    cameraState: cameraState ?? null,
  };
  return JSON.stringify(payload, null, 2);
}

export type ProgressRestoreResult =
  | { mode: 'apply-to-current'; molAssignments: number[]; uiPrefs: UIPreferences; cameraState?: CameraSnapshot | null }
  | { mode: 'load-full-project'; dataset: XYZDataset; uiPrefs: UIPreferences; cameraState?: CameraSnapshot | null };

export function parseProgressBackupJSON(
  jsonText: string,
  currentDataset: XYZDataset | null,
): ProgressRestoreResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error('Invalid JSON file: unable to parse progress backup.');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Malformed progress JSON structure.');
  }

  const obj = parsed as Partial<ProgressBackupPayload>;
  if (
    obj.app !== 'Molecule ID Labeller' ||
    typeof obj.fingerprint !== 'string' ||
    typeof obj.atomCount !== 'number' ||
    !Array.isArray(obj.molAssignments) ||
    !obj.dataset
  ) {
    throw new Error('Unrecognized progress backup format.');
  }

  if (obj.molAssignments.length !== obj.atomCount) {
    throw new Error(
      `Corrupted progress backup: expected ${obj.atomCount} assignments, found ${obj.molAssignments.length}.`,
    );
  }

  for (let i = 0; i < obj.molAssignments.length; i++) {
    const m = obj.molAssignments[i];
    if (typeof m !== 'number' || !Number.isInteger(m) || m < 0) {
      throw new Error(`Invalid molecule ID at atom index ${i + 1} in backup file.`);
    }
  }

  const uiPrefs: UIPreferences = { ...DEFAULT_UI_PREFS, ...(obj.uiPrefs ?? {}) };

  if (currentDataset) {
    if (
      currentDataset.fingerprint !== obj.fingerprint ||
      currentDataset.atomCount !== obj.atomCount
    ) {
      throw new Error(
        `Dataset mismatch: backup belongs to "${obj.fileName}" (${obj.atomCount} atoms, fingerprint ${obj.fingerprint.slice(0, 8)}), which does not match the currently loaded file "${currentDataset.fileName}" (${currentDataset.atomCount} atoms, fingerprint ${currentDataset.fingerprint.slice(0, 8)}). Close or switch projects before importing this backup.`,
      );
    }
    return {
      mode: 'apply-to-current',
      molAssignments: obj.molAssignments,
      uiPrefs,
      cameraState: obj.cameraState ?? null,
    };
  }

  // Restore full embedded dataset if no file is currently open
  const restoredDataset: XYZDataset = {
    ...obj.dataset,
    atoms: obj.dataset.atoms.map((a, idx) => ({
      ...a,
      id: idx + 1,
      mol: obj.molAssignments![idx],
    })),
  };

  return {
    mode: 'load-full-project',
    dataset: restoredDataset,
    uiPrefs,
    cameraState: obj.cameraState ?? null,
  };
}
