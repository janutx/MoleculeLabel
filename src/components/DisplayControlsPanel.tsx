import React, { useState } from 'react';
import {
  Box,
  Compass,
  Eye,
  EyeOff,
  Focus,
  Layers,
  RotateCcw,
  Search,
  SlidersHorizontal,
} from 'lucide-react';
import type {
  CameraProjection,
  LatticeVectors,
  PeriodicRange,
  UIPreferences,
} from '../types/molecule';

interface DisplayControlsPanelProps {
  prefs: UIPreferences;
  projection: CameraProjection;
  lattice: LatticeVectors | null;
  hasDataset: boolean;
  onUpdatePrefs: (patch: Partial<UIPreferences>) => void;
  onChangeProjection: (proj: CameraProjection) => void;
  onResetCamera: () => void;
  onFitToBox: () => void;
  onOpenLatticeModal: () => void;
  onFindAtom: (atomId: number) => void;
  onFindMolecule: (molId: number) => void;
}

export const DisplayControlsPanel: React.FC<DisplayControlsPanelProps> = ({
  prefs,
  projection,
  lattice,
  hasDataset,
  onUpdatePrefs,
  onChangeProjection,
  onResetCamera,
  onFitToBox,
  onOpenLatticeModal,
  onFindAtom,
  onFindMolecule,
}) => {
  const [findAtomInput, setFindAtomInput] = useState('');
  const [findMolInput, setFindMolInput] = useState('');

  const handleFindAtomSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const id = Number.parseInt(findAtomInput.trim(), 10);
    if (Number.isInteger(id) && id > 0) {
      onFindAtom(id);
    }
  };

  const handleFindMolSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const mol = Number.parseInt(findMolInput.trim(), 10);
    if (Number.isInteger(mol) && mol > 0) {
      onFindMolecule(mol);
    }
  };

  return (
    <div className="flex flex-col gap-3.5 p-3.5 text-sm text-slate-200">
      {/* Visibility Controls */}
      <section aria-labelledby="display-visibility-heading" className="space-y-2">
        <div className="flex items-center justify-between">
          <h2
            id="display-visibility-heading"
            className="text-[11px] font-semibold tracking-wide text-slate-400 uppercase"
          >
            Visibility &amp; Simplification
          </h2>
          {prefs.isolatedMoleculeId !== null && (
            <button
              type="button"
              onClick={() => onUpdatePrefs({ isolatedMoleculeId: null })}
              className="text-xs font-medium text-amber-400 hover:text-amber-300 underline cursor-pointer"
            >
              Exit Isolate (Mol {prefs.isolatedMoleculeId})
            </button>
          )}
        </div>

        <label className="flex items-center justify-between gap-2.5 rounded-lg border border-slate-800 bg-[#0D111A] px-3 py-2 cursor-pointer hover:border-slate-700 transition-colors min-h-[42px]">
          <div className="flex items-start gap-2">
            {prefs.showAssignedMolecules ? (
              <Eye className="mt-0.5 h-4 w-4 text-cyan-400 shrink-0" />
            ) : (
              <EyeOff className="mt-0.5 h-4 w-4 text-slate-400 shrink-0" />
            )}
            <div>
              <span className="block text-[13px] font-medium text-slate-100 leading-tight">
                Show Assigned Molecules
              </span>
              <span className="block text-[11px] text-slate-400 leading-tight mt-0.5">
                {prefs.showAssignedMolecules
                  ? 'Assigned atoms visible for edit'
                  : 'Hidden after assignment'}
              </span>
            </div>
          </div>
          <input
            type="checkbox"
            checked={prefs.showAssignedMolecules}
            onChange={(e) =>
              onUpdatePrefs({
                showAssignedMolecules: e.target.checked,
                isolatedMoleculeId: null,
              })
            }
            className="h-4 w-4 accent-cyan-500 shrink-0 cursor-pointer"
          />
        </label>

        <label className="flex items-center justify-between gap-3 rounded-lg border border-slate-800 bg-[#0D111A] px-3 py-2 cursor-pointer hover:border-slate-700 transition-colors min-h-[40px]">
          <span className="text-[13px] font-medium text-slate-200">Show Atom IDs</span>
          <input
            type="checkbox"
            checked={prefs.showAtomIds}
            onChange={(e) => onUpdatePrefs({ showAtomIds: e.target.checked })}
            className="h-4 w-4 accent-cyan-500 shrink-0 cursor-pointer"
          />
        </label>

        <div className="rounded-lg border border-slate-800 bg-[#0D111A] px-3 py-2 space-y-1.5">
          <label className="flex items-center justify-between gap-3 cursor-pointer min-h-[28px]">
            <span className="inline-flex items-center gap-2 text-[13px] font-medium text-slate-200">
              <Box className="h-4 w-4 text-slate-400" />
              Show Simulation Box
            </span>
            <input
              type="checkbox"
              checked={prefs.showSimulationBox}
              onChange={(e) =>
                onUpdatePrefs({ showSimulationBox: e.target.checked })
              }
              className="h-4 w-4 accent-cyan-500 shrink-0 cursor-pointer"
            />
          </label>
          <div className="flex items-center justify-between text-[11px] text-slate-400 pt-1 border-t border-slate-800/80">
            <span className="font-mono truncate">
              {lattice
                ? `${Math.hypot(...lattice.a).toFixed(2)} × ${Math.hypot(...lattice.b).toFixed(2)} × ${Math.hypot(...lattice.c).toFixed(2)} Å`
                : 'No lattice defined'}
            </span>
            <button
              type="button"
              disabled={!hasDataset}
              onClick={onOpenLatticeModal}
              className="text-cyan-400 hover:text-cyan-300 disabled:opacity-40 font-medium whitespace-nowrap ml-2 cursor-pointer"
            >
              {lattice ? 'Edit Lattice' : 'Set Lattice'}
            </button>
          </div>
        </div>
      </section>

      {/* Selected-Only Periodic Boundary Visualization */}
      <section aria-labelledby="pbc-heading" className="space-y-2 border-t border-slate-800/80 pt-3">
        <h2
          id="pbc-heading"
          className="text-[11px] font-semibold tracking-wide text-slate-400 uppercase"
        >
          Periodic Boundary Images
        </h2>

        <label className="flex items-center justify-between gap-2.5 rounded-lg border border-slate-800 bg-[#0D111A] px-3 py-2 cursor-pointer hover:border-slate-700 transition-colors min-h-[42px]">
          <div className="flex items-start gap-2">
            <Layers className="mt-0.5 h-4 w-4 text-sky-400 shrink-0" />
            <div>
              <span className="block text-[13px] font-medium text-slate-100 leading-tight">
                Show Periodic Images of Selected Atoms
              </span>
              <span className="block text-[11px] text-slate-400 leading-tight mt-0.5">
                Selected atoms only across boundaries
              </span>
            </div>
          </div>
          <input
            type="checkbox"
            checked={prefs.showPeriodicImages}
            disabled={!lattice}
            onChange={(e) =>
              onUpdatePrefs({ showPeriodicImages: e.target.checked })
            }
            className="h-4 w-4 accent-sky-500 shrink-0 cursor-pointer"
          />
        </label>

        {!lattice && hasDataset && (
          <p className="text-xs text-amber-400">
            Define a simulation lattice to enable periodic image display.
          </p>
        )}

        <div className="space-y-1">
          <span className="block text-[11px] text-slate-400">
            Periodic Image Range
          </span>
          <div className="grid grid-cols-2 gap-1 rounded-lg bg-[#0D111A] p-1 border border-slate-800">
            {(
              [
                { value: 'face', label: 'Face Neighbours (6)' },
                { value: 'full26', label: 'Full Box (26)' },
              ] as Array<{ value: PeriodicRange; label: string }>
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => onUpdatePrefs({ periodicRange: opt.value })}
                className={`rounded-md px-2 py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap cursor-pointer min-h-[34px] ${
                  prefs.periodicRange === opt.value
                    ? 'bg-slate-700 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Atom Size & Camera */}
      <section aria-labelledby="camera-heading" className="space-y-2 border-t border-slate-800/80 pt-3">
        <h2
          id="camera-heading"
          className="text-[11px] font-semibold tracking-wide text-slate-400 uppercase"
        >
          Geometry &amp; Camera
        </h2>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <label htmlFor="atom-size-slider" className="inline-flex items-center gap-1.5 text-slate-300">
              <SlidersHorizontal className="h-3.5 w-3.5 text-slate-400" />
              Atom Size
            </label>
            <span className="font-mono text-slate-400">
              {prefs.atomSizeScale.toFixed(2)}×
            </span>
          </div>
          <input
            id="atom-size-slider"
            type="range"
            min="0.45"
            max="2.0"
            step="0.05"
            value={prefs.atomSizeScale}
            onChange={(e) =>
              onUpdatePrefs({ atomSizeScale: Number(e.target.value) })
            }
            className="w-full accent-cyan-500 cursor-pointer"
          />
        </div>

        <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-[#0D111A] p-1 border border-slate-800">
          <button
            type="button"
            onClick={() => onChangeProjection('orthographic')}
            className={`rounded-md px-2 py-2 text-xs font-medium transition-colors cursor-pointer min-h-[38px] ${
              projection === 'orthographic'
                ? 'bg-slate-700 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Orthographic
          </button>
          <button
            type="button"
            onClick={() => onChangeProjection('perspective')}
            className={`rounded-md px-2 py-2 text-xs font-medium transition-colors cursor-pointer min-h-[38px] ${
              projection === 'perspective'
                ? 'bg-slate-700 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Perspective
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={!hasDataset}
            onClick={onResetCamera}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/70 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-40 transition-colors cursor-pointer min-h-[42px]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset Camera
          </button>
          <button
            type="button"
            disabled={!hasDataset}
            onClick={onFitToBox}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/70 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-40 transition-colors cursor-pointer min-h-[42px]"
          >
            <Focus className="h-3.5 w-3.5" />
            Fit Box
          </button>
        </div>
      </section>

      {/* Search Atom / Molecule */}
      <section aria-labelledby="search-heading" className="space-y-2.5 border-t border-slate-800/80 pt-4">
        <h2
          id="search-heading"
          className="text-xs font-semibold tracking-wide text-slate-400 uppercase"
        >
          Locate Atom or Molecule
        </h2>

        <form onSubmit={handleFindAtomSubmit} className="flex gap-1.5">
          <label htmlFor="find-atom-id" className="sr-only">
            Find Atom ID
          </label>
          <input
            id="find-atom-id"
            type="number"
            min={1}
            placeholder="Find Atom ID (e.g. 73)"
            value={findAtomInput}
            onChange={(e) => setFindAtomInput(e.target.value)}
            disabled={!hasDataset}
            className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-[#0D111A] px-2.5 py-2 text-xs font-mono text-slate-100 placeholder-slate-500 focus:border-cyan-500 focus:outline-none min-h-[40px]"
          />
          <button
            type="submit"
            disabled={!hasDataset || !findAtomInput.trim()}
            aria-label="Find Atom ID"
            className="inline-flex items-center justify-center rounded-lg border border-slate-700 bg-slate-800 px-3 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-40 cursor-pointer min-h-[40px]"
          >
            <Search className="h-3.5 w-3.5" />
          </button>
        </form>

        <form onSubmit={handleFindMolSubmit} className="flex gap-1.5">
          <label htmlFor="find-mol-id" className="sr-only">
            Find Molecule ID
          </label>
          <input
            id="find-mol-id"
            type="number"
            min={1}
            placeholder="Find Molecule ID (e.g. 25)"
            value={findMolInput}
            onChange={(e) => setFindMolInput(e.target.value)}
            disabled={!hasDataset}
            className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-[#0D111A] px-2.5 py-2 text-xs font-mono text-slate-100 placeholder-slate-500 focus:border-cyan-500 focus:outline-none min-h-[40px]"
          />
          <button
            type="submit"
            disabled={!hasDataset || !findMolInput.trim()}
            aria-label="Find Molecule ID"
            className="inline-flex items-center justify-center rounded-lg border border-slate-700 bg-slate-800 px-3 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-40 cursor-pointer min-h-[40px]"
          >
            <Compass className="h-3.5 w-3.5" />
          </button>
        </form>
      </section>
    </div>
  );
};
