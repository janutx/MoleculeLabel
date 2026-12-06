import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  HardDrive,
  RefreshCw,
  WifiOff,
  X,
} from 'lucide-react';
import type { OfflineBadgeSummary } from '../utils/offlineStatus';
import { canTriggerManualSwReload } from '../utils/offlineStatus';

interface OfflineStatusBadgeProps {
  summary: OfflineBadgeSummary;
  needRefresh: boolean;
  isUpdating: boolean;
  onApplyUpdate: () => void;
}

export const OfflineStatusBadge: React.FC<OfflineStatusBadgeProps> = ({
  summary,
  needRefresh,
  isUpdating,
  onApplyUpdate,
}) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };

    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const badgeTone = (() => {
    switch (summary.state) {
      case 'offline':
        return 'border-amber-500/40 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20';
      case 'update-ready':
        return 'border-cyan-500/45 bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/25';
      case 'offline-ready':
        return 'border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800';
      default:
        return 'border-slate-800 bg-slate-900/70 text-slate-300 hover:bg-slate-800';
    }
  })();

  const Icon =
    summary.state === 'offline'
      ? WifiOff
      : summary.state === 'update-ready'
        ? RefreshCw
        : summary.state === 'offline-ready'
          ? CheckCircle2
          : HardDrive;

  const iconTone =
    summary.state === 'offline'
      ? 'text-amber-400'
      : summary.state === 'update-ready'
        ? 'text-cyan-400'
        : summary.state === 'offline-ready'
          ? 'text-emerald-400'
          : 'text-slate-400';

  const labelVisibility =
    summary.state === 'offline' || summary.state === 'update-ready'
      ? 'inline'
      : 'hidden md:inline';

  const showReloadButton = canTriggerManualSwReload(needRefresh, isUpdating);

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        data-testid="offline-status-badge"
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={`${summary.headline}: ${summary.label}`}
        title={summary.headline}
        className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer min-h-[36px] ${badgeTone}`}
      >
        <Icon className={`h-3.5 w-3.5 shrink-0 ${iconTone}`} />
        <span className={`font-mono text-[11px] ${labelVisibility}`}>
          {summary.label}
        </span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Offline availability and storage status"
          className="absolute right-0 mt-2 w-76 sm:w-80 rounded-lg border border-slate-700 bg-[#111622] p-3.5 shadow-2xl z-50 text-left"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Icon className={`h-4 w-4 shrink-0 ${iconTone}`} />
              <span className="text-xs font-semibold text-white">
                {summary.headline}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close offline status details"
              className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <p className="mt-2 text-xs text-slate-300 leading-relaxed">
            {summary.detail}
          </p>

          <div className="mt-3 space-y-1.5 border-t border-slate-800 pt-2.5 text-[11px] text-slate-400">
            <div className="flex items-start gap-2">
              <HardDrive className="h-3.5 w-3.5 mt-0.5 shrink-0 text-slate-500" />
              <span>{summary.storageSummary}</span>
            </div>
            <div className="flex items-start gap-2">
              <CheckCircle2 className="h-3.5 w-3.5 mt-0.5 shrink-0 text-slate-500" />
              <span>{summary.saveSummary}</span>
            </div>
          </div>

          <div className="mt-2.5 border-t border-slate-800 pt-2 text-[11px] font-mono text-slate-400">
            Local terminal launch: npm run start:offline
          </div>

          {needRefresh && (
            <button
              type="button"
              disabled={!showReloadButton}
              onClick={() => {
                setOpen(false);
                onApplyUpdate();
              }}
              className="mt-3 w-full inline-flex items-center justify-center gap-1.5 rounded-md bg-cyan-600 px-3 py-2 text-xs font-semibold text-white hover:bg-cyan-500 disabled:opacity-50 transition-colors cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>{isUpdating ? 'Reloading...' : 'Reload to Update'}</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
};
