import type { SaveStatus } from '../types/molecule';

export type OfflineBadgeState = 'offline' | 'update-ready' | 'offline-ready' | 'online';

export interface OfflineStatusInput {
  isOnline: boolean;
  offlineReady: boolean;
  needRefresh: boolean;
  swSupported: boolean;
  swActive: boolean;
  storageSupported: boolean;
  storagePersisted: boolean;
  saveStatus: SaveStatus;
}

export interface OfflineBadgeSummary {
  state: OfflineBadgeState;
  label: string;
  shortLabel: string;
  headline: string;
  detail: string;
  storageSummary: string;
  saveSummary: string;
}

export function getOfflineBadgeSummary(
  input: OfflineStatusInput,
): OfflineBadgeSummary {
  const storageSummary = input.storageSupported
    ? input.storagePersisted
      ? 'Protected persistent IndexedDB storage granted'
      : 'IndexedDB local auto-save active (browser-managed)'
    : 'Browser IndexedDB local storage unavailable';

  const saveSummary =
    input.saveStatus === 'error'
      ? 'Last IndexedDB write failed — export JSON backup'
      : input.saveStatus === 'saving'
        ? 'Saving workspace changes locally...'
        : input.saveStatus === 'saved'
          ? 'Latest workspace snapshot saved locally'
          : 'Ready to persist imported XYZ projects locally';

  if (!input.isOnline) {
    return {
      state: 'offline',
      label: 'Offline',
      shortLabel: 'Offline',
      headline: 'Running Offline',
      detail:
        input.swActive || input.offlineReady
          ? 'Working from local offline cache. Fonts, 3D rendering, formula validation, and XYZ/JSON exports run with zero internet connection.'
          : 'Network disconnected. Your active project and labelling work remain stored locally in IndexedDB.',
      storageSummary,
      saveSummary,
    };
  }

  if (input.needRefresh) {
    return {
      state: 'update-ready',
      label: 'Update ready',
      shortLabel: 'Update',
      headline: 'Update Downloaded',
      detail:
        'A newer version of Molecule ID Labeller is ready. Reload when convenient so active atom selections are never interrupted.',
      storageSummary,
      saveSummary,
    };
  }

  if (input.offlineReady || input.swActive) {
    return {
      state: 'offline-ready',
      label: 'Offline Ready',
      shortLabel: 'Cached',
      headline: 'Ready for Offline Use',
      detail:
        'Application shell, local fonts, and 3D assets are cached for offline launches in this browser or from a local localhost server.',
      storageSummary,
      saveSummary,
    };
  }

  return {
    state: 'online',
    label: 'Local Ready',
    shortLabel: 'Online',
    headline: input.swSupported
      ? 'Preparing Offline Cache'
      : 'Local Workstation Storage',
    detail: input.swSupported
      ? 'Caching application shell and bundled fonts for full offline availability.'
      : 'Service worker caching is unavailable in this context; IndexedDB persistence and local XYZ/JSON exports remain active.',
    storageSummary,
    saveSummary,
  };
}

export function shouldShowUpdatePrompt(
  needRefresh: boolean,
  updateDismissed: boolean,
): boolean {
  return needRefresh && !updateDismissed;
}

export function canTriggerManualSwReload(
  needRefresh: boolean,
  isUpdating: boolean,
): boolean {
  return needRefresh && !isUpdating;
}
