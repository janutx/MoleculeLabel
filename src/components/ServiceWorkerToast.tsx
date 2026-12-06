import React from 'react';
import { CheckCircle2, RefreshCw, X } from 'lucide-react';
import { canTriggerManualSwReload } from '../utils/offlineStatus';

interface ServiceWorkerToastProps {
  showUpdatePrompt: boolean;
  showOfflineReadyNotice: boolean;
  isUpdating: boolean;
  onApplyUpdate: () => void;
  onDismissUpdate: () => void;
  onDismissOfflineReady: () => void;
}

export const ServiceWorkerToast: React.FC<ServiceWorkerToastProps> = ({
  showUpdatePrompt,
  showOfflineReadyNotice,
  isUpdating,
  onApplyUpdate,
  onDismissUpdate,
  onDismissOfflineReady,
}) => {
  if (showUpdatePrompt) {
    const canReload = canTriggerManualSwReload(showUpdatePrompt, isUpdating);

    return (
      <div
        role="status"
        aria-live="polite"
        data-testid="sw-update-toast"
        className="fixed bottom-16 lg:bottom-11 right-3 lg:right-4 z-40 w-[min(22rem,calc(100vw-1.5rem))] rounded-lg border border-cyan-500/45 bg-[#111622] p-3.5 shadow-2xl"
      >
        <div className="flex items-start gap-2.5">
          <RefreshCw className="h-4 w-4 text-cyan-400 shrink-0 mt-0.5" />
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-white">Update available</p>
            <p className="mt-1 text-xs text-slate-300 leading-relaxed">
              A newer build is ready. Reload when convenient so your active
              atom selections are not interrupted.
            </p>
            <div className="mt-3 flex items-center gap-2">
              <button
                type="button"
                disabled={!canReload}
                onClick={onApplyUpdate}
                className="inline-flex items-center justify-center rounded-md bg-cyan-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-cyan-500 disabled:opacity-50 transition-colors cursor-pointer"
              >
                {isUpdating ? 'Reloading...' : 'Reload to Update'}
              </button>
              <button
                type="button"
                onClick={onDismissUpdate}
                className="inline-flex items-center justify-center rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 transition-colors cursor-pointer"
              >
                Later
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (showOfflineReadyNotice) {
    return (
      <div
        role="status"
        aria-live="polite"
        data-testid="sw-offline-ready-toast"
        className="fixed bottom-16 lg:bottom-11 right-3 lg:right-4 z-40 w-[min(21rem,calc(100vw-1.5rem))] rounded-lg border border-slate-700 bg-[#111622] p-3 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-2.5">
          <div className="flex items-start gap-2.5 min-w-0">
            <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <p className="text-xs font-semibold text-white">
                Ready for offline use
              </p>
              <p className="mt-0.5 text-xs text-slate-300">
                App shell, fonts, and 3D assets are cached locally.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onDismissOfflineReady}
            aria-label="Dismiss offline ready notice"
            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer shrink-0"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    );
  }

  return null;
};
