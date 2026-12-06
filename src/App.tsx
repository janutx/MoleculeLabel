import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  Database,
  Download,
  FlaskConical,
  FolderOpen,
  HardDrive,
  PanelLeft,
  PanelLeftClose,
  PanelRight,
  PanelRightClose,
  Redo2,
  Save,
  Sliders,
  Undo2,
  Upload,
  X,
} from 'lucide-react';
import type {
  CameraProjection,
  CameraSnapshot,
  LatticeVectors,
  MoleculeTemplate,
  SaveStatus,
  StoredProject,
  StoredProjectSummary,
  UIPreferences,
  XYZDataset,
} from './types/molecule';
import {
  exportLabelledXYZ,
  parseXYZFile,
  suggestExportFileName,
  XYZParseError,
} from './utils/xyzParser';
import { matchSelectionToTemplates } from './utils/moleculeRules';
import {
  getNextAvailableMoleculeId,
  validateMoleculeAssignments,
} from './utils/validation';
import { generateSample512UreaXYZ } from './utils/sampleUrea';
import {
  createProgressBackupJSON,
  DEFAULT_UI_PREFS,
  deleteProjectFromIDB,
  listProjectsFromIDB,
  loadMostRecentProjectFromIDB,
  loadProjectByIdFromIDB,
  normalizeRestoredPreferences,
  parseProgressBackupJSON,
  requestPersistentStorage,
  saveProjectToIDB,
  setActiveProjectIdInIDB,
} from './utils/persistence';
import {
  type FenceOperation,
  type InteractionMode,
  mergeFenceSelection,
} from './utils/fenceSelection';
import {
  MolecularViewport,
  type MolecularViewportHandle,
} from './components/MolecularViewport';
import { DisplayControlsPanel } from './components/DisplayControlsPanel';
import { MoleculeAssignmentPanel } from './components/MoleculeAssignmentPanel';
import {
  ExportWarningModal,
  LatticeEditorModal,
  RequiredMoleculesModal,
  SavedProjectsModal,
} from './components/Modals';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineStatusBadge } from './components/OfflineStatusBadge';
import { ServiceWorkerToast } from './components/ServiceWorkerToast';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { usePwaLifecycle } from './hooks/usePwaLifecycle';
import {
  getOfflineBadgeSummary,
  shouldShowUpdatePrompt,
} from './utils/offlineStatus';

function downloadTextFile(content: string, filename: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function App() {
  const [dataset, setDataset] = useState<XYZDataset | null>(null);
  const [selectedAtomIds, setSelectedAtomIds] = useState<Set<number>>(new Set());
  const [prefs, setPrefs] = useState<UIPreferences>(DEFAULT_UI_PREFS);
  const [projection, setProjection] = useState<CameraProjection>('orthographic');
  const [restoredCamera, setRestoredCamera] = useState<CameraSnapshot | null>(null);
  const latestCameraRef = useRef<CameraSnapshot | null>(null);

  // Undo / Redo stacks storing molecule ID assignment snapshots
  const [undoStack, setUndoStack] = useState<number[][]>([]);
  const [redoStack, setRedoStack] = useState<number[][]>([]);

  // Persistence & recovery state
  const [isHydrating, setIsHydrating] = useState(true);
  const hasHydratedRef = useRef(false);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
  const [saveErrorDetail, setSaveErrorDetail] = useState<string | null>(null);
  const [storagePersistence, setStoragePersistence] = useState<{
    supported: boolean;
    persisted: boolean;
  }>({ supported: false, persisted: false });
  const [savedProjects, setSavedProjects] = useState<StoredProjectSummary[]>([]);

  const isOnline = useOnlineStatus();
  const pwa = usePwaLifecycle();
  const offlineSummary = useMemo(
    () =>
      getOfflineBadgeSummary({
        isOnline,
        offlineReady: pwa.offlineReady,
        needRefresh: pwa.needRefresh,
        swSupported: pwa.swSupported,
        swActive: pwa.swActive,
        storageSupported: storagePersistence.supported,
        storagePersisted: storagePersistence.persisted,
        saveStatus,
      }),
    [
      isOnline,
      pwa.offlineReady,
      pwa.needRefresh,
      pwa.swSupported,
      pwa.swActive,
      storagePersistence.supported,
      storagePersistence.persisted,
      saveStatus,
    ],
  );
  const showSwUpdatePrompt = shouldShowUpdatePrompt(
    pwa.needRefresh,
    pwa.updateDismissed,
  );

  // Notices, errors & modals
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [bannerNotice, setBannerNotice] = useState<string | null>(null);
  const [showExportWarning, setShowExportWarning] = useState(false);
  const [showLatticeModal, setShowLatticeModal] = useState(false);
  const [showProjectsModal, setShowProjectsModal] = useState(false);
  const [showRequiredMoleculesModal, setShowRequiredMoleculesModal] =
    useState(false);

  // Desktop / horizontal sidebar visibility state
  const [leftSidebarOpen, setLeftSidebarOpen] = useState(true);
  const [rightSidebarOpen, setRightSidebarOpen] = useState(true);
  const [interactionMode, setInteractionMode] = useState<InteractionMode>('orbit');

  // Mobile sheet state
  const [mobileSheet, setMobileSheet] = useState<
    'none' | 'display' | 'selection' | 'molecules'
  >('none');

  const viewportRef = useRef<MolecularViewportHandle>(null);
  const xyzFileInputRef = useRef<HTMLInputElement>(null);
  const jsonFileInputRef = useRef<HTMLInputElement>(null);

  // Latest state ref for visibilitychange / async saves
  const persistStateRef = useRef<{
    dataset: XYZDataset | null;
    prefs: UIPreferences;
  }>({ dataset: null, prefs: DEFAULT_UI_PREFS });
  persistStateRef.current = { dataset, prefs };

  const refreshProjectList = useCallback(async () => {
    try {
      const list = await listProjectsFromIDB();
      setSavedProjects(list);
    } catch {
      // Non-fatal
    }
  }, []);

  const persistSnapshot = useCallback(
    async (
      targetDataset: XYZDataset,
      targetPrefs: UIPreferences,
      targetCamera?: CameraSnapshot | null,
    ) => {
      if (!hasHydratedRef.current) return;
      setSaveStatus('saving');
      setSaveErrorDetail(null);

      let assignedCount = 0;
      const molSet = new Set<number>();
      const molAssignments = new Array<number>(targetDataset.atoms.length);
      for (let i = 0; i < targetDataset.atoms.length; i++) {
        const m = targetDataset.atoms[i].mol;
        molAssignments[i] = m;
        if (m > 0) {
          assignedCount++;
          molSet.add(m);
        }
      }

      const record: StoredProject = {
        id: targetDataset.id,
        fingerprint: targetDataset.fingerprint,
        fileName: targetDataset.fileName,
        atomCount: targetDataset.atomCount,
        assignedCount,
        uniqueMoleculeCount: molSet.size,
        updatedAt: Date.now(),
        dataset: targetDataset,
        molAssignments,
        uiPrefs: targetPrefs,
        cameraState:
          targetCamera !== undefined ? targetCamera : latestCameraRef.current,
      };

      try {
        await saveProjectToIDB(record);
        setSaveStatus('saved');
        setSaveErrorDetail(null);
        refreshProjectList();
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Unable to persist progress to browser IndexedDB.';
        setSaveStatus('error');
        setSaveErrorDetail(msg);
      }
    },
    [refreshProjectList],
  );

  // Hydrate most recent project from IndexedDB on initial launch
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const persistResult = await requestPersistentStorage();
        if (active) setStoragePersistence(persistResult);

        const recent = await loadMostRecentProjectFromIDB();
        if (!active) return;

        if (recent) {
          const restoredAtoms = recent.dataset.atoms.map((a, idx) => ({
            ...a,
            id: idx + 1,
            mol:
              recent.molAssignments && recent.molAssignments[idx] !== undefined
                ? recent.molAssignments[idx]
                : a.mol,
          }));
          const restoredDataset: XYZDataset = {
            ...recent.dataset,
            atoms: restoredAtoms,
          };
          // Ensure assigned molecules stay hidden and defaults normalize on restoration
          const restored = normalizeRestoredPreferences(
            recent.uiPrefs,
            recent.cameraState,
          );
          setDataset(restoredDataset);
          setPrefs(restored.prefs);
          setProjection(restored.projection);
          if (restored.cameraState) {
            setRestoredCamera(restored.cameraState);
            latestCameraRef.current = restored.cameraState;
          }
          setSaveStatus('saved');
        }
        await refreshProjectList();
      } catch (err) {
        if (active) {
          setSaveStatus('error');
          setSaveErrorDetail(
            err instanceof Error
              ? err.message
              : 'Failed to read saved projects from IndexedDB.',
          );
        }
      } finally {
        if (active) {
          hasHydratedRef.current = true;
          setIsHydrating(false);
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [refreshProjectList]);

  // Mobile & desktop browser lifecycle: save when tab becomes hidden
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        const { dataset: ds, prefs: pf } = persistStateRef.current;
        if (ds && hasHydratedRef.current) {
          void persistSnapshot(ds, pf, latestCameraRef.current);
        }
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [persistSnapshot]);

  // Derived validation report & next ID
  const validationReport = useMemo(() => {
    if (!dataset) {
      return validateMoleculeAssignments(
        [],
        null,
        prefs.validationMode,
        prefs.checkDistances,
        prefs.requiredMolecules ?? [],
      );
    }
    return validateMoleculeAssignments(
      dataset.atoms,
      dataset.commentMeta.lattice,
      prefs.validationMode,
      prefs.checkDistances,
      prefs.requiredMolecules ?? [],
    );
  }, [
    dataset,
    prefs.validationMode,
    prefs.checkDistances,
    prefs.requiredMolecules,
  ]);

  const availableElements = useMemo(() => {
    if (!dataset) return ['C', 'H', 'N', 'O', 'Cl'];
    const set = new Set<string>();
    for (let i = 0; i < dataset.atoms.length; i++) {
      set.add(dataset.atoms[i].element);
    }
    return Array.from(set);
  }, [dataset]);

  const selectionRuleCheck = useMemo(() => {
    if (!dataset || selectedAtomIds.size === 0) {
      return matchSelectionToTemplates([], prefs.requiredMolecules);
    }
    const chosen = dataset.atoms.filter((a) => selectedAtomIds.has(a.id));
    return matchSelectionToTemplates(chosen, prefs.requiredMolecules);
  }, [dataset, selectedAtomIds, prefs.requiredMolecules]);

  const nextAvailableMolId = useMemo(() => {
    return dataset ? getNextAvailableMoleculeId(dataset.atoms) : 1;
  }, [dataset]);

  // Import XYZ handler
  const loadXYZText = useCallback(
    async (text: string, fileName: string) => {
      setBannerError(null);
      setBannerNotice(null);
      try {
        const parsed = parseXYZFile(text, fileName);
        const nextPrefs: UIPreferences = {
          ...prefs,
          showAssignedMolecules: false,
          isolatedMoleculeId: null,
          requiredMolecules: [],
        };
        setDataset(parsed);
        setSelectedAtomIds(new Set());
        setUndoStack([]);
        setRedoStack([]);
        setPrefs(nextPrefs);
        setRestoredCamera(null);
        latestCameraRef.current = null;

        if (parsed.notices.length > 0) {
          setBannerNotice(parsed.notices.join(' '));
        }

        // Save immediately after import and prompt for required molecule compositions
        hasHydratedRef.current = true;
        await persistSnapshot(parsed, nextPrefs, null);
        setShowRequiredMoleculesModal(true);
      } catch (err) {
        if (err instanceof XYZParseError || err instanceof Error) {
          setBannerError(err.message);
        } else {
          setBannerError('Unable to parse the selected XYZ file.');
        }
      }
    },
    [prefs, persistSnapshot],
  );

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const text = await file.text();
    await loadXYZText(text, file.name);
  };

  const handleLoadSample512 = async () => {
    const sample = generateSample512UreaXYZ();
    await loadXYZText(sample, 'urea_512_sample.xyz');
  };

  // Selection actions
  const handleToggleAtomSelection = useCallback((atomId: number) => {
    setSelectedAtomIds((prev) => {
      const next = new Set(prev);
      if (next.has(atomId)) next.delete(atomId);
      else next.add(atomId);
      return next;
    });
  }, []);

  const handleRemoveAtomFromSelection = useCallback((atomId: number) => {
    setSelectedAtomIds((prev) => {
      const next = new Set(prev);
      next.delete(atomId);
      return next;
    });
  }, []);

  const handleSelectAtomsByIds = useCallback((atomIds: number[]) => {
    setSelectedAtomIds((prev) => {
      const next = new Set(prev);
      for (const id of atomIds) next.add(id);
      return next;
    });
  }, []);

  const handleFenceSelectAtoms = useCallback(
    (atomIds: number[], operation: FenceOperation) => {
      if (atomIds.length === 0) return;
      setSelectedAtomIds((prev) =>
        mergeFenceSelection(prev, atomIds, operation),
      );
    },
    [],
  );

  const handleClearSelection = useCallback(() => {
    setSelectedAtomIds(new Set());
  }, []);

  // Mutation helper with Undo/Redo & immediate IndexedDB save
  const applyMolSnapshot = useCallback(
    (newAssignments: number[], pushUndo: boolean) => {
      if (!dataset) return;
      if (pushUndo) {
        const prevSnapshot = dataset.atoms.map((a) => a.mol);
        setUndoStack((prev) => [...prev.slice(-99), prevSnapshot]);
        setRedoStack([]);
      }
      const nextAtoms = dataset.atoms.map((a, idx) => ({
        ...a,
        mol: newAssignments[idx],
      }));
      const nextDataset: XYZDataset = {
        ...dataset,
        atoms: nextAtoms,
      };
      setDataset(nextDataset);
      void persistSnapshot(nextDataset, prefs);
    },
    [dataset, prefs, persistSnapshot],
  );

  const handleAssignMolecule = useCallback(
    (molId: number) => {
      if (!dataset || selectedAtomIds.size === 0) return;
      const selectedAtoms = dataset.atoms.filter((a) => selectedAtomIds.has(a.id));
      const check = matchSelectionToTemplates(
        selectedAtoms,
        prefs.requiredMolecules,
      );
      if (check.gated && !check.allowed) {
        setBannerError(
          check.reason ??
            'Selection does not match any required molecule composition.',
        );
        return;
      }
      setBannerError(null);
      const nextAssignments = dataset.atoms.map((a) =>
        selectedAtomIds.has(a.id) ? molId : a.mol,
      );
      applyMolSnapshot(nextAssignments, true);
      // Clear selection immediately; newly assigned atoms auto-hide when showAssignedMolecules is OFF
      setSelectedAtomIds(new Set());
    },
    [dataset, selectedAtomIds, prefs.requiredMolecules, applyMolSnapshot],
  );

  const handleUnassignSelected = useCallback(() => {
    if (!dataset || selectedAtomIds.size === 0) return;
    const nextAssignments = dataset.atoms.map((a) =>
      selectedAtomIds.has(a.id) ? 0 : a.mol,
    );
    applyMolSnapshot(nextAssignments, true);
    setSelectedAtomIds(new Set());
  }, [dataset, selectedAtomIds, applyMolSnapshot]);

  const handleClearMoleculeId = useCallback(
    (molId: number) => {
      if (!dataset) return;
      const nextAssignments = dataset.atoms.map((a) =>
        a.mol === molId ? 0 : a.mol,
      );
      applyMolSnapshot(nextAssignments, true);
      if (prefs.isolatedMoleculeId === molId) {
        const nextPrefs = { ...prefs, isolatedMoleculeId: null };
        setPrefs(nextPrefs);
      }
    },
    [dataset, prefs, applyMolSnapshot],
  );

  const handleUndo = useCallback(() => {
    if (!dataset || undoStack.length === 0) return;
    const previous = undoStack[undoStack.length - 1];
    const current = dataset.atoms.map((a) => a.mol);
    setUndoStack((prev) => prev.slice(0, -1));
    setRedoStack((prev) => [...prev, current]);

    const nextDataset: XYZDataset = {
      ...dataset,
      atoms: dataset.atoms.map((a, idx) => ({ ...a, mol: previous[idx] })),
    };
    setDataset(nextDataset);
    setSelectedAtomIds(new Set());
    void persistSnapshot(nextDataset, prefs);
  }, [dataset, undoStack, prefs, persistSnapshot]);

  const handleRedo = useCallback(() => {
    if (!dataset || redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    const current = dataset.atoms.map((a) => a.mol);
    setRedoStack((prev) => prev.slice(0, -1));
    setUndoStack((prev) => [...prev, current]);

    const nextDataset: XYZDataset = {
      ...dataset,
      atoms: dataset.atoms.map((a, idx) => ({ ...a, mol: next[idx] })),
    };
    setDataset(nextDataset);
    setSelectedAtomIds(new Set());
    void persistSnapshot(nextDataset, prefs);
  }, [dataset, redoStack, prefs, persistSnapshot]);

  // Keyboard shortcuts (Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z / Ctrl+Y, Escape to clear selection)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT');
      if (isInput) return;

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
      } else if (e.key === 'Escape') {
        setSelectedAtomIds(new Set());
      } else if (!e.metaKey && !e.ctrlKey && !e.altKey) {
        const lower = e.key.toLowerCase();
        if (lower === 'b') setInteractionMode('box');
        else if (lower === 'l') setInteractionMode('lasso');
        else if (lower === 'v' || lower === 'o') setInteractionMode('orbit');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleUndo, handleRedo]);

  const handleUpdatePrefs = useCallback(
    (patch: Partial<UIPreferences>) => {
      setPrefs((prev) => {
        const next = { ...prev, ...patch };
        if (dataset) {
          void persistSnapshot(dataset, next);
        }
        return next;
      });
    },
    [dataset, persistSnapshot],
  );

  const handleSelectMolecule = useCallback(
    (molId: number) => {
      if (!dataset) return;
      const ids = dataset.atoms.filter((a) => a.mol === molId).map((a) => a.id);
      setSelectedAtomIds(new Set(ids));
      // Ensure molecule is visible if currently hidden
      if (!prefs.showAssignedMolecules && prefs.isolatedMoleculeId !== molId) {
        handleUpdatePrefs({ isolatedMoleculeId: molId });
      }
      if (ids.length > 0) {
        viewportRef.current?.focusAtom(ids[0]);
      }
    },
    [dataset, prefs.showAssignedMolecules, prefs.isolatedMoleculeId, handleUpdatePrefs],
  );

  const handleFindAtom = useCallback(
    (atomId: number) => {
      if (!dataset) return;
      const atom = dataset.atoms.find((a) => a.id === atomId);
      if (!atom) {
        setBannerError(`Atom ID ${atomId} does not exist (valid range: 1–${dataset.atomCount}).`);
        return;
      }
      setBannerError(null);
      if (atom.mol > 0 && !prefs.showAssignedMolecules) {
        handleUpdatePrefs({ showAssignedMolecules: true, isolatedMoleculeId: null });
      }
      setSelectedAtomIds(new Set([atom.id]));
      viewportRef.current?.focusAtom(atom.id);
    },
    [dataset, prefs.showAssignedMolecules, handleUpdatePrefs],
  );

  const handleFindMolecule = useCallback(
    (molId: number) => {
      if (!dataset) return;
      const matches = dataset.atoms.filter((a) => a.mol === molId);
      if (matches.length === 0) {
        setBannerError(`No atoms are currently assigned to Molecule ID ${molId}.`);
        return;
      }
      setBannerError(null);
      handleUpdatePrefs({ isolatedMoleculeId: molId });
      setSelectedAtomIds(new Set(matches.map((a) => a.id)));
      viewportRef.current?.focusAtom(matches[0].id);
    },
    [dataset, handleUpdatePrefs],
  );

  // Export Labelled XYZ
  const performExportXYZ = useCallback(() => {
    if (!dataset) return;
    const text = exportLabelledXYZ(dataset);
    const outName = suggestExportFileName(dataset.fileName);
    downloadTextFile(text, outName, 'chemical/x-xyz;charset=utf-8');
    setShowExportWarning(false);
    setBannerNotice(`Exported ${dataset.atomCount} atoms to ${outName}.`);
  }, [dataset]);

  const handleExportClick = () => {
    if (!dataset) return;
    if (validationReport.unassignedAtoms > 0) {
      setShowExportWarning(true);
    } else {
      performExportXYZ();
    }
  };

  // JSON Backup Save / Load
  const handleSaveProgressJSON = () => {
    if (!dataset) return;
    const json = createProgressBackupJSON(dataset, prefs, latestCameraRef.current);
    const base = dataset.fileName.replace(/\.[^.]+$/, '');
    downloadTextFile(json, `${base}-progress.json`, 'application/json');
    setBannerNotice(`Saved JSON progress backup for ${dataset.fileName}.`);
  };

  const handleLoadProgressJSON = async (
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBannerError(null);
    setBannerNotice(null);
    try {
      const text = await file.text();
      const res = parseProgressBackupJSON(text, dataset);
      if (res.mode === 'apply-to-current' && dataset) {
        applyMolSnapshot(res.molAssignments, true);
        const restored = normalizeRestoredPreferences(
          res.uiPrefs,
          res.cameraState,
        );
        setPrefs(restored.prefs);
        if (restored.cameraState) {
          setProjection(restored.projection);
          setRestoredCamera(restored.cameraState);
          latestCameraRef.current = restored.cameraState;
        }
        setBannerNotice(`Applied saved progress to ${dataset.fileName}.`);
      } else if (res.mode === 'load-full-project') {
        const restored = normalizeRestoredPreferences(
          res.uiPrefs,
          res.cameraState,
        );
        setDataset(res.dataset);
        setPrefs(restored.prefs);
        setSelectedAtomIds(new Set());
        setUndoStack([]);
        setRedoStack([]);
        setProjection(restored.projection);
        if (restored.cameraState) {
          setRestoredCamera(restored.cameraState);
          latestCameraRef.current = restored.cameraState;
        }
        hasHydratedRef.current = true;
        await persistSnapshot(res.dataset, restored.prefs, restored.cameraState ?? null);
        setBannerNotice(`Restored project ${res.dataset.fileName} from JSON backup.`);
      }
    } catch (err) {
      setBannerError(
        err instanceof Error ? err.message : 'Failed to load JSON progress file.',
      );
    }
  };

  // Manual Lattice editing
  const handleSaveLattice = (lattice: LatticeVectors) => {
    if (!dataset) return;
    const nextDataset: XYZDataset = {
      ...dataset,
      commentMeta: {
        ...dataset.commentMeta,
        lattice,
      },
    };
    setDataset(nextDataset);
    setShowLatticeModal(false);
    void persistSnapshot(nextDataset, prefs);
  };

  const handleClearLattice = () => {
    if (!dataset) return;
    const nextDataset: XYZDataset = {
      ...dataset,
      commentMeta: {
        ...dataset.commentMeta,
        lattice: null,
        latticeRaw: null,
      },
    };
    setDataset(nextDataset);
    setPrefs((prev) => ({ ...prev, showPeriodicImages: false }));
    setShowLatticeModal(false);
    void persistSnapshot(nextDataset, { ...prefs, showPeriodicImages: false });
  };

  // Switch or delete IndexedDB project
  const handleOpenSavedProject = async (id: string) => {
    try {
      const proj = await loadProjectByIdFromIDB(id);
      if (!proj) return;
      await setActiveProjectIdInIDB(id);
      const restoredAtoms = proj.dataset.atoms.map((a, idx) => ({
        ...a,
        id: idx + 1,
        mol:
          proj.molAssignments && proj.molAssignments[idx] !== undefined
            ? proj.molAssignments[idx]
            : a.mol,
      }));
      const restoredDataset: XYZDataset = {
        ...proj.dataset,
        atoms: restoredAtoms,
      };
      const restored = normalizeRestoredPreferences(
        proj.uiPrefs,
        proj.cameraState,
      );
      setDataset(restoredDataset);
      setPrefs(restored.prefs);
      setSelectedAtomIds(new Set());
      setUndoStack([]);
      setRedoStack([]);
      setProjection(restored.projection);
      if (restored.cameraState) {
        setRestoredCamera(restored.cameraState);
        latestCameraRef.current = restored.cameraState;
      } else {
        setRestoredCamera(null);
      }
      setShowProjectsModal(false);
      setSaveStatus('saved');
    } catch (err) {
      setBannerError(
        err instanceof Error ? err.message : 'Unable to open saved project.',
      );
    }
  };

  const handleDeleteSavedProject = async (id: string) => {
    try {
      await deleteProjectFromIDB(id);
      await refreshProjectList();
      if (dataset?.id === id) {
        setDataset(null);
        setSelectedAtomIds(new Set());
        setUndoStack([]);
        setRedoStack([]);
        setSaveStatus('idle');
      }
    } catch (err) {
      setBannerError(
        err instanceof Error ? err.message : 'Unable to delete project.',
      );
    }
  };

  const handleCameraChange = useCallback(
    (snapshot: CameraSnapshot) => {
      latestCameraRef.current = snapshot;
      if (dataset && hasHydratedRef.current) {
        void persistSnapshot(dataset, prefs, snapshot);
      }
    },
    [dataset, prefs, persistSnapshot],
  );

  const handleChangeProjection = useCallback(
    (p: CameraProjection) => {
      setProjection(p);
      if (latestCameraRef.current) {
        handleCameraChange({ ...latestCameraRef.current, projection: p });
      }
    },
    [handleCameraChange],
  );

  // Mobile quick assign ID state
  const [mobileQuickMolId, setMobileQuickMolId] = useState(String(nextAvailableMolId));
  useEffect(() => {
    setMobileQuickMolId(String(nextAvailableMolId));
  }, [nextAvailableMolId]);

  const saveIndicator = (() => {
    if (saveStatus === 'saving') {
      return { text: 'Saving...', color: 'text-amber-300', icon: Save };
    }
    if (saveStatus === 'error') {
      return { text: 'Save failed', color: 'text-rose-400', icon: AlertCircle };
    }
    if (saveStatus === 'saved') {
      return { text: 'Saved locally', color: 'text-emerald-400', icon: CheckCircle2 };
    }
    return { text: 'Local storage ready', color: 'text-slate-400', icon: Database };
  })();
  const SaveIcon = saveIndicator.icon;

  return (
    <div className="flex h-dvh w-screen flex-col overflow-hidden bg-[#090C12] text-slate-100">
      {/* Hidden File Inputs */}
      <input
        ref={xyzFileInputRef}
        type="file"
        accept=".xyz,.extxyz,.txt"
        onChange={handleFileUpload}
        className="hidden"
        aria-label="Upload XYZ file"
      />
      <input
        ref={jsonFileInputRef}
        type="file"
        accept=".json,application/json"
        onChange={handleLoadProgressJSON}
        className="hidden"
        aria-label="Upload Progress JSON file"
      />

      {/* Top Toolbar */}
      <header className="flex h-12 lg:h-13 shrink-0 items-center justify-between gap-2.5 border-b border-slate-800 bg-[#0D111A] px-3 lg:px-4 z-30">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
            <FlaskConical className="h-4 w-4 text-cyan-400 shrink-0" />
            <h1 className="text-sm lg:text-base font-semibold tracking-tight text-white truncate">
              Molecule ID Labeller
            </h1>
          </div>

          {/* Horizontal / Desktop sidebar toggle buttons */}
          <div className="hidden lg:flex shrink-0 items-center gap-1 border-l border-slate-800 pl-2.5">
            <button
              type="button"
              onClick={() => setLeftSidebarOpen((v) => !v)}
              aria-label={leftSidebarOpen ? 'Close Display sidebar' : 'Open Display sidebar'}
              aria-pressed={leftSidebarOpen}
              title={leftSidebarOpen ? 'Close Display sidebar' : 'Open Display sidebar'}
              className={`inline-flex h-8 w-8 items-center justify-center rounded-md border transition-colors cursor-pointer ${
                leftSidebarOpen
                  ? 'border-slate-700 bg-slate-800 text-cyan-300 hover:bg-slate-700'
                  : 'border-slate-800 bg-slate-900 text-slate-400 hover:bg-slate-800 hover:text-slate-200'
              }`}
            >
              <PanelLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setRightSidebarOpen((v) => !v)}
              aria-label={rightSidebarOpen ? 'Close Assignment sidebar' : 'Open Assignment sidebar'}
              aria-pressed={rightSidebarOpen}
              title={rightSidebarOpen ? 'Close Assignment sidebar' : 'Open Assignment sidebar'}
              className={`inline-flex h-8 w-8 items-center justify-center rounded-md border transition-colors cursor-pointer ${
                rightSidebarOpen
                  ? 'border-slate-700 bg-slate-800 text-cyan-300 hover:bg-slate-700'
                  : 'border-slate-800 bg-slate-900 text-slate-400 hover:bg-slate-800 hover:text-slate-200'
              }`}
            >
              <PanelRight className="h-4 w-4" />
            </button>
          </div>

          {dataset && (
            <div className="hidden md:flex items-center gap-2 text-xs text-slate-400 min-w-0 border-l border-slate-800 pl-2.5">
              <span className="font-mono text-slate-200 truncate max-w-[170px] xl:max-w-[220px]">
                {dataset.fileName}
              </span>
              <span aria-hidden="true" className="shrink-0">·</span>
              <span className="font-mono whitespace-nowrap shrink-0">
                {dataset.atomCount} atoms
              </span>
            </div>
          )}
        </div>

        {/* Center/Right Toolbar Actions */}
        <div className="flex items-center gap-1.5 lg:gap-2 shrink-0">
          <button
            type="button"
            onClick={() => xyzFileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-100 hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer min-h-[36px]"
          >
            <Upload className="h-3.5 w-3.5 text-cyan-400" />
            <span>Import XYZ</span>
          </button>

          <button
            type="button"
            onClick={() => setShowProjectsModal(true)}
            className="hidden sm:inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-800/70 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer min-h-[36px]"
            title="Switch or manage saved IndexedDB projects"
          >
            <FolderOpen className="h-3.5 w-3.5 text-slate-400" />
            <span className="hidden 2xl:inline">Projects ({savedProjects.length})</span>
          </button>

          <div className="hidden md:flex items-center gap-1 border-l border-slate-800 pl-2">
            <button
              type="button"
              disabled={!dataset || undoStack.length === 0}
              onClick={handleUndo}
              title="Undo (Ctrl+Z)"
              aria-label="Undo"
              className="inline-flex items-center gap-1 rounded-md border border-slate-800 bg-slate-900 px-2 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-35 cursor-pointer min-h-[36px]"
            >
              <Undo2 className="h-3.5 w-3.5" />
              <span className="hidden 2xl:inline">Undo</span>
            </button>
            <button
              type="button"
              disabled={!dataset || redoStack.length === 0}
              onClick={handleRedo}
              title="Redo (Ctrl+Shift+Z)"
              aria-label="Redo"
              className="inline-flex items-center gap-1 rounded-md border border-slate-800 bg-slate-900 px-2 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-35 cursor-pointer min-h-[36px]"
            >
              <Redo2 className="h-3.5 w-3.5" />
              <span className="hidden 2xl:inline">Redo</span>
            </button>
          </div>

          <div className="hidden lg:flex items-center gap-1.5 border-l border-slate-800 pl-2">
            <button
              type="button"
              disabled={!dataset}
              onClick={handleSaveProgressJSON}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-800/70 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer min-h-[36px]"
              title="Export Progress JSON Backup"
            >
              <Save className="h-3.5 w-3.5 text-slate-400" />
              <span className="hidden 2xl:inline">Save Progress</span>
            </button>
            <button
              type="button"
              onClick={() => jsonFileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-800/70 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 whitespace-nowrap shrink-0 cursor-pointer min-h-[36px]"
              title="Load Progress JSON Backup"
            >
              <Upload className="h-3.5 w-3.5 text-slate-400" />
              <span className="hidden 2xl:inline">Load Progress</span>
            </button>
          </div>

          <OfflineStatusBadge
            summary={offlineSummary}
            needRefresh={pwa.needRefresh}
            isUpdating={pwa.isUpdating}
            onApplyUpdate={() => void pwa.applyUpdate()}
          />

          <PWAInstallButton />

          {/* Save status indicator (especially prominent on mobile & desktop) */}
          <div
            className={`hidden sm:inline-flex items-center gap-1.5 px-2 text-xs font-medium whitespace-nowrap ${saveIndicator.color}`}
            data-testid="save-status"
            title={saveErrorDetail ?? undefined}
          >
            <SaveIcon className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden xl:inline">{saveIndicator.text}</span>
          </div>

          <button
            type="button"
            disabled={!dataset}
            onClick={handleExportClick}
            className="inline-flex items-center gap-1.5 rounded-md bg-cyan-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-cyan-500 disabled:bg-slate-800 disabled:text-slate-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer min-h-[36px]"
          >
            <Download className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Export Labelled XYZ</span>
            <span className="sm:hidden">Export</span>
          </button>
        </div>
      </header>

      {/* Critical Save Failure Banner */}
      {saveStatus === 'error' && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 border-b border-rose-700/60 bg-rose-950/90 px-4 py-2 text-xs text-rose-100 z-30"
        >
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0" />
            <span className="font-semibold">Warning: Save failed.</span>
            <span className="truncate text-rose-200">
              {saveErrorDetail ?? 'Changes are not persisted in IndexedDB.'}{' '}
              Download a JSON backup or Export XYZ to avoid losing work.
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {dataset && (
              <button
                type="button"
                onClick={() => void persistSnapshot(dataset, prefs)}
                className="rounded border border-rose-500 bg-rose-800/70 px-2.5 py-1 text-xs font-medium text-white hover:bg-rose-700 cursor-pointer"
              >
                Retry Save
              </button>
            )}
            {dataset && (
              <button
                type="button"
                onClick={handleSaveProgressJSON}
                className="rounded border border-rose-400/60 px-2.5 py-1 text-xs font-medium text-rose-100 hover:bg-rose-900 cursor-pointer"
              >
                Backup JSON
              </button>
            )}
          </div>
        </div>
      )}

      {/* Error / Notice Banners */}
      {bannerError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 border-b border-rose-800/60 bg-rose-950/70 px-4 py-2 text-xs text-rose-100 z-30"
        >
          <span>{bannerError}</span>
          <button
            type="button"
            onClick={() => setBannerError(null)}
            aria-label="Dismiss error"
            className="rounded p-1 hover:bg-rose-900 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {bannerNotice && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 border-b border-cyan-800/50 bg-cyan-950/50 px-4 py-2 text-xs text-cyan-100 z-30"
        >
          <span>{bannerNotice}</span>
          <button
            type="button"
            onClick={() => setBannerNotice(null)}
            aria-label="Dismiss notice"
            className="rounded p-1 hover:bg-cyan-900 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Main 3-Column Workstation Body */}
      <div className="flex min-h-0 flex-1 overflow-hidden relative">
        {/* Left Panel: Display Controls (Desktop / Horizontal) */}
        {leftSidebarOpen && (
          <aside
            aria-label="Display Controls"
            className="hidden lg:flex lg:flex-col w-76 xl:w-80 shrink-0 border-r border-slate-800 bg-[#111622]"
          >
            <div className="flex h-9 shrink-0 items-center justify-between border-b border-slate-800 px-3.5">
              <span className="text-[11px] font-semibold tracking-wide text-slate-400 uppercase">
                Display Controls
              </span>
              <button
                type="button"
                onClick={() => setLeftSidebarOpen(false)}
                aria-label="Close Display Controls sidebar"
                title="Close Display Controls sidebar"
                className="inline-flex h-7 w-7 items-center justify-center rounded text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
              >
                <PanelLeftClose className="h-4 w-4" />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
              <DisplayControlsPanel
                prefs={prefs}
                projection={projection}
                lattice={dataset?.commentMeta.lattice ?? null}
                hasDataset={dataset !== null}
                onUpdatePrefs={handleUpdatePrefs}
                onChangeProjection={handleChangeProjection}
                onResetCamera={() => viewportRef.current?.resetCamera()}
                onFitToBox={() => viewportRef.current?.fitToBox()}
                onOpenLatticeModal={() => setShowLatticeModal(true)}
                onFindAtom={handleFindAtom}
                onFindMolecule={handleFindMolecule}
              />
            </div>
          </aside>
        )}

        {/* Center Panel: 3D Molecular Viewport or Empty State */}
        <main className="relative flex-1 min-w-0 min-h-0 bg-[#090C12]">
          {!leftSidebarOpen && (
            <button
              type="button"
              onClick={() => setLeftSidebarOpen(true)}
              aria-label="Open Display Controls sidebar"
              title="Open Display Controls sidebar"
              className="hidden lg:flex absolute left-0 top-1/2 -translate-y-1/2 z-20 h-14 w-7 items-center justify-center rounded-r-lg border border-l-0 border-slate-700 bg-[#0D111A]/95 text-slate-300 hover:bg-slate-800 hover:text-cyan-300 shadow-lg cursor-pointer"
            >
              <PanelLeft className="h-4 w-4" />
            </button>
          )}
          {!rightSidebarOpen && (
            <button
              type="button"
              onClick={() => setRightSidebarOpen(true)}
              aria-label="Open Molecule Assignment sidebar"
              title="Open Molecule Assignment sidebar"
              className="hidden lg:flex absolute right-0 top-1/2 -translate-y-1/2 z-20 h-14 w-7 items-center justify-center rounded-l-lg border border-r-0 border-slate-700 bg-[#0D111A]/95 text-slate-300 hover:bg-slate-800 hover:text-cyan-300 shadow-lg cursor-pointer"
            >
              <PanelRight className="h-4 w-4" />
            </button>
          )}
          {isHydrating ? (
            <div className="flex h-full items-center justify-center p-6 text-sm text-slate-400">
              Restoring local workspace...
            </div>
          ) : dataset ? (
            <MolecularViewport
              ref={viewportRef}
              atoms={dataset.atoms}
              lattice={dataset.commentMeta.lattice}
              selectedAtomIds={selectedAtomIds}
              showAssignedMolecules={prefs.showAssignedMolecules}
              isolatedMoleculeId={prefs.isolatedMoleculeId}
              showPeriodicImages={prefs.showPeriodicImages}
              periodicRange={prefs.periodicRange}
              showAtomIds={prefs.showAtomIds}
              showSimulationBox={prefs.showSimulationBox}
              atomSizeScale={prefs.atomSizeScale}
              projection={projection}
              interactionMode={interactionMode}
              initialCamera={restoredCamera}
              onToggleAtomSelection={handleToggleAtomSelection}
              onFenceSelectAtoms={handleFenceSelectAtoms}
              onChangeInteractionMode={setInteractionMode}
              onCameraChange={handleCameraChange}
            />
          ) : (
            <div className="flex h-full items-center justify-center p-6">
              <div className="w-full max-w-lg rounded-xl border border-slate-800 bg-[#111622] p-6 space-y-5 shadow-xl">
                <div className="space-y-1.5">
                  <h2 className="text-lg font-semibold text-white">
                    Import Molecular Simulation XYZ
                  </h2>
                  <p className="text-sm text-slate-400 leading-relaxed">
                    Load a standard or extended XYZ file (<code className="font-mono text-cyan-300">.xyz</code> / <code className="font-mono text-cyan-300">.extxyz</code>) to assign molecule IDs atom-by-atom. All coordinates, forces, lattice vectors, and metadata are preserved verbatim.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => xyzFileInputRef.current?.click()}
                    className="inline-flex items-center justify-center gap-2 rounded-lg bg-cyan-600 px-4 py-3 text-sm font-semibold text-white hover:bg-cyan-500 transition-colors cursor-pointer min-h-[46px]"
                  >
                    <Upload className="h-4 w-4" />
                    Import XYZ File
                  </button>
                  <button
                    type="button"
                    onClick={handleLoadSample512}
                    className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-700 bg-slate-800 px-4 py-3 text-sm font-medium text-slate-100 hover:bg-slate-700 transition-colors cursor-pointer min-h-[46px]"
                  >
                    <FlaskConical className="h-4 w-4 text-cyan-400" />
                    Load 512-Atom Urea
                  </button>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800 text-xs text-slate-400">
                  <button
                    type="button"
                    onClick={() => jsonFileInputRef.current?.click()}
                    className="text-cyan-400 hover:text-cyan-300 font-medium cursor-pointer"
                  >
                    Restore from Progress JSON
                  </button>
                  {savedProjects.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowProjectsModal(true)}
                      className="text-slate-300 hover:text-white font-medium cursor-pointer"
                    >
                      Open Saved Project ({savedProjects.length})
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Mobile Quick Floating Undo/Redo + Status Badge (non-obstructive) */}
          {dataset && (
            <>
              <div className="lg:hidden absolute top-2.5 left-2.5 z-20 flex items-center gap-2 rounded-lg border border-slate-800 bg-[#0D111A]/95 px-2.5 py-1.5 text-[11px] font-mono text-slate-200">
                <span>
                  {validationReport.assignedAtoms}/{validationReport.totalAtoms}
                </span>
                <span className="text-slate-600">·</span>
                <span className={saveIndicator.color}>{saveIndicator.text}</span>
              </div>
              <div className="lg:hidden absolute top-2.5 right-2.5 z-20 flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={undoStack.length === 0}
                  onClick={handleUndo}
                  aria-label="Undo"
                  className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-700 bg-[#0D111A]/95 text-slate-200 disabled:opacity-35 cursor-pointer"
                >
                  <Undo2 className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  disabled={redoStack.length === 0}
                  onClick={handleRedo}
                  aria-label="Redo"
                  className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-700 bg-[#0D111A]/95 text-slate-200 disabled:opacity-35 cursor-pointer"
                >
                  <Redo2 className="h-4 w-4" />
                </button>
              </div>
            </>
          )}
        </main>

        {/* Right Panel: Molecule Assignment & Validation (Desktop / Horizontal) */}
        {rightSidebarOpen && (
          <aside
            aria-label="Molecule Assignment"
            className="hidden lg:flex lg:flex-col w-84 xl:w-92 shrink-0 border-l border-slate-800 bg-[#111622]"
          >
            <div className="flex h-9 shrink-0 items-center justify-between border-b border-slate-800 px-3.5">
              <span className="text-[11px] font-semibold tracking-wide text-slate-400 uppercase">
                Molecule Assignment
              </span>
              <button
                type="button"
                onClick={() => setRightSidebarOpen(false)}
                aria-label="Close Molecule Assignment sidebar"
                title="Close Molecule Assignment sidebar"
                className="inline-flex h-7 w-7 items-center justify-center rounded text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
              >
                <PanelRightClose className="h-4 w-4" />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
              <MoleculeAssignmentPanel
                atoms={dataset?.atoms ?? []}
                selectedAtomIds={selectedAtomIds}
                nextAvailableMolId={nextAvailableMolId}
                validationReport={validationReport}
                prefs={prefs}
                onAssignMolecule={handleAssignMolecule}
                onUnassignSelected={handleUnassignSelected}
                onClearSelection={handleClearSelection}
                onRemoveAtomFromSelection={handleRemoveAtomFromSelection}
                onSelectAtomsByIds={handleSelectAtomsByIds}
                onSelectMolecule={handleSelectMolecule}
                onIsolateMolecule={(molId) =>
                  handleUpdatePrefs({ isolatedMoleculeId: molId })
                }
                onClearMoleculeId={handleClearMoleculeId}
                onUpdatePrefs={handleUpdatePrefs}
                onOpenRequiredMoleculesModal={() =>
                  setShowRequiredMoleculesModal(true)
                }
              />
            </div>
          </aside>
        )}

        {/* Mobile Bottom Sheet Drawer */}
        {mobileSheet !== 'none' && dataset && (
          <div className="lg:hidden fixed inset-x-0 bottom-[56px] top-14 z-30 flex flex-col justify-end bg-black/55">
            <div className="max-h-[76dvh] w-full overflow-y-auto rounded-t-2xl border-t border-slate-700 bg-[#111622] shadow-2xl">
              <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-800 bg-[#111622] px-4 py-2.5">
                <span className="text-xs font-semibold uppercase tracking-wide text-slate-300">
                  {mobileSheet === 'display'
                    ? 'Display Controls'
                    : mobileSheet === 'selection'
                      ? `Selection & Assign (${selectedAtomIds.size})`
                      : `Molecules (${validationReport.uniqueMoleculeCount})`}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleSaveProgressJSON}
                    className="rounded border border-slate-700 px-2 py-1 text-[11px] text-slate-300 cursor-pointer"
                  >
                    Backup JSON
                  </button>
                  <button
                    type="button"
                    onClick={() => setMobileSheet('none')}
                    aria-label="Close panel"
                    className="rounded-md p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {mobileSheet === 'display' ? (
                <DisplayControlsPanel
                  prefs={prefs}
                  projection={projection}
                  lattice={dataset.commentMeta.lattice}
                  hasDataset={true}
                  onUpdatePrefs={handleUpdatePrefs}
                  onChangeProjection={handleChangeProjection}
                  onResetCamera={() => viewportRef.current?.resetCamera()}
                  onFitToBox={() => viewportRef.current?.fitToBox()}
                  onOpenLatticeModal={() => setShowLatticeModal(true)}
                  onFindAtom={(id) => {
                    handleFindAtom(id);
                    setMobileSheet('none');
                  }}
                  onFindMolecule={(id) => {
                    handleFindMolecule(id);
                    setMobileSheet('none');
                  }}
                />
              ) : (
                <MoleculeAssignmentPanel
                  atoms={dataset.atoms}
                  selectedAtomIds={selectedAtomIds}
                  nextAvailableMolId={nextAvailableMolId}
                  validationReport={validationReport}
                  prefs={prefs}
                  activeTab={mobileSheet === 'selection' ? 'selection' : 'molecules'}
                  onAssignMolecule={(molId) => {
                    handleAssignMolecule(molId);
                    setMobileSheet('none');
                  }}
                  onUnassignSelected={handleUnassignSelected}
                  onClearSelection={handleClearSelection}
                  onRemoveAtomFromSelection={handleRemoveAtomFromSelection}
                  onSelectAtomsByIds={handleSelectAtomsByIds}
                  onSelectMolecule={(molId) => {
                    handleSelectMolecule(molId);
                    setMobileSheet('none');
                  }}
                  onIsolateMolecule={(molId) =>
                    handleUpdatePrefs({ isolatedMoleculeId: molId })
                  }
                  onClearMoleculeId={handleClearMoleculeId}
                  onUpdatePrefs={handleUpdatePrefs}
                  onOpenRequiredMoleculesModal={() =>
                    setShowRequiredMoleculesModal(true)
                  }
                />
              )}
            </div>
          </div>
        )}
      </div>

      {/* Mobile Quick Assign Bar (only when atoms are selected and drawer closed) */}
      {dataset && selectedAtomIds.size > 0 && mobileSheet === 'none' && (
        <div className="lg:hidden flex items-center justify-between gap-2 border-t border-slate-800 bg-[#0D111A] px-3 py-2 z-30">
          <div className="flex items-center gap-2 text-xs font-mono min-w-0">
            <span className="font-semibold text-amber-300 shrink-0">
              {selectedAtomIds.size} sel
            </span>
            {selectionRuleCheck.gated && (
              <span
                className={`truncate text-[11px] ${
                  selectionRuleCheck.allowed ? 'text-emerald-400' : 'text-amber-400'
                }`}
              >
                {selectionRuleCheck.allowed
                  ? `✓ ${selectionRuleCheck.matchedTemplate?.name}`
                  : 'Mismatch'}
              </span>
            )}
            <label htmlFor="mobile-mol-id" className="text-slate-400 shrink-0">
              Mol:
            </label>
            <input
              id="mobile-mol-id"
              type="number"
              min={1}
              value={mobileQuickMolId}
              onChange={(e) => setMobileQuickMolId(e.target.value)}
              className="w-14 rounded border border-slate-700 bg-[#111622] px-2 py-1.5 text-xs font-mono text-white"
            />
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleClearSelection}
              className="rounded-md border border-slate-700 px-2.5 py-2 text-xs text-slate-300 min-h-[40px] cursor-pointer"
            >
              Clear
            </button>
            <button
              type="button"
              disabled={selectionRuleCheck.gated && !selectionRuleCheck.allowed}
              onClick={() => {
                const m = Number.parseInt(mobileQuickMolId, 10);
                if (Number.isInteger(m) && m > 0) handleAssignMolecule(m);
              }}
              className="inline-flex items-center gap-1 rounded-md bg-cyan-600 px-3 py-2 text-xs font-semibold text-white disabled:bg-slate-800 disabled:text-slate-500 min-h-[40px] cursor-pointer"
            >
              <Check className="h-3.5 w-3.5" />
              Assign
            </button>
          </div>
        </div>
      )}

      {/* Mobile Bottom Navigation Bar (<= 56px, respects 15% cap with compact top header) */}
      <nav
        aria-label="Mobile workspace panels"
        className="lg:hidden grid grid-cols-3 h-14 shrink-0 border-t border-slate-800 bg-[#0D111A] z-30"
      >
        <button
          type="button"
          onClick={() =>
            setMobileSheet((s) => (s === 'display' ? 'none' : 'display'))
          }
          className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium cursor-pointer ${
            mobileSheet === 'display' ? 'text-cyan-400' : 'text-slate-400'
          }`}
        >
          <Sliders className="h-4 w-4" />
          <span>Display</span>
        </button>
        <button
          type="button"
          onClick={() =>
            setMobileSheet((s) => (s === 'selection' ? 'none' : 'selection'))
          }
          className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium cursor-pointer ${
            mobileSheet === 'selection' ? 'text-cyan-400' : 'text-slate-400'
          }`}
        >
          <Check className="h-4 w-4" />
          <span>Assign ({selectedAtomIds.size})</span>
        </button>
        <button
          type="button"
          onClick={() =>
            setMobileSheet((s) => (s === 'molecules' ? 'none' : 'molecules'))
          }
          className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium cursor-pointer ${
            mobileSheet === 'molecules' ? 'text-cyan-400' : 'text-slate-400'
          }`}
        >
          <FlaskConical className="h-4 w-4" />
          <span>
            Mols ({validationReport.uniqueMoleculeCount})
          </span>
        </button>
      </nav>

      {/* Desktop Bottom Status Ribbon */}
      <footer
        data-testid="status-bar"
        className="hidden lg:flex h-9 shrink-0 items-center justify-between gap-4 border-t border-slate-800 bg-[#0D111A] px-4 text-xs text-slate-300 z-20"
      >
        <div className="flex items-center gap-3 font-mono">
          <span>
            Total: <strong className="text-white">{validationReport.totalAtoms}</strong>
          </span>
          <span className="text-slate-600">|</span>
          <span>
            Assigned:{' '}
            <strong className="text-emerald-400">
              {validationReport.assignedAtoms}
            </strong>
          </span>
          <span className="text-slate-600">|</span>
          <span>
            Unassigned:{' '}
            <strong className="text-amber-300">
              {validationReport.unassignedAtoms}
            </strong>
          </span>
          <span className="text-slate-600">|</span>
          <span>
            Molecules:{' '}
            <strong className="text-cyan-300">
              {validationReport.uniqueMoleculeCount}
            </strong>
          </span>
          <span className="text-slate-600">|</span>
          <span>
            Progress:{' '}
            <strong className="text-white">
              {validationReport.completionPercent}%
            </strong>
          </span>
          {validationReport.warningCount > 0 && (
            <>
              <span className="text-slate-600">|</span>
              <span className="text-amber-400">
                Warnings: {validationReport.warningCount}
              </span>
            </>
          )}
        </div>

        <div className="flex items-center gap-3 text-xs text-slate-400">
          <span className={`inline-flex items-center gap-1.5 ${saveIndicator.color}`}>
            <SaveIcon className="h-3.5 w-3.5" />
            {saveIndicator.text}
          </span>
          <span className="text-slate-700">|</span>
          <span className="inline-flex items-center gap-1 text-slate-400">
            <HardDrive className="h-3.5 w-3.5" />
            {storagePersistence.supported
              ? storagePersistence.persisted
                ? 'Persistent storage granted'
                : 'Standard browser quota'
              : 'IndexedDB'}
          </span>
        </div>
      </footer>

      {/* Modals */}
      {showExportWarning && dataset && (
        <ExportWarningModal
          fileName={suggestExportFileName(dataset.fileName)}
          validationReport={validationReport}
          onConfirmExport={performExportXYZ}
          onCancel={() => setShowExportWarning(false)}
        />
      )}

      {showLatticeModal && dataset && (
        <LatticeEditorModal
          initialLattice={dataset.commentMeta.lattice}
          onSave={handleSaveLattice}
          onClearLattice={handleClearLattice}
          onCancel={() => setShowLatticeModal(false)}
        />
      )}

      {showProjectsModal && (
        <SavedProjectsModal
          projects={savedProjects}
          currentProjectId={dataset?.id ?? null}
          onOpenProject={handleOpenSavedProject}
          onDeleteProject={handleDeleteSavedProject}
          onClose={() => setShowProjectsModal(false)}
        />
      )}

      {showRequiredMoleculesModal && (
        <RequiredMoleculesModal
          initialTemplates={prefs.requiredMolecules ?? []}
          availableElements={availableElements}
          onSave={(templates: MoleculeTemplate[]) => {
            handleUpdatePrefs({ requiredMolecules: templates });
            setShowRequiredMoleculesModal(false);
            setBannerError(null);
          }}
          onCancel={() => setShowRequiredMoleculesModal(false)}
        />
      )}

      <ServiceWorkerToast
        showUpdatePrompt={showSwUpdatePrompt}
        showOfflineReadyNotice={pwa.offlineReadyNoticeVisible}
        isUpdating={pwa.isUpdating}
        onApplyUpdate={() => void pwa.applyUpdate()}
        onDismissUpdate={pwa.dismissUpdate}
        onDismissOfflineReady={pwa.dismissOfflineReadyNotice}
      />
    </div>
  );
}
