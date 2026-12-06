import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Eye,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AtomRecord,
  UIPreferences,
  ValidationMode,
  ValidationReport,
} from '../types/molecule';
import {
  formatTemplateFormula,
  matchSelectionToTemplates,
} from '../utils/moleculeRules';
import { formatComposition } from '../utils/validation';
import { parseAtomIdListInput } from '../utils/xyzParser';

interface MoleculeAssignmentPanelProps {
  atoms: AtomRecord[];
  selectedAtomIds: Set<number>;
  nextAvailableMolId: number;
  validationReport: ValidationReport;
  prefs: UIPreferences;
  activeTab?: 'selection' | 'molecules';
  onAssignMolecule: (molId: number) => void;
  onUnassignSelected: () => void;
  onClearSelection: () => void;
  onRemoveAtomFromSelection: (atomId: number) => void;
  onSelectAtomsByIds: (atomIds: number[]) => void;
  onSelectMolecule: (molId: number) => void;
  onIsolateMolecule: (molId: number | null) => void;
  onClearMoleculeId: (molId: number) => void;
  onUpdatePrefs: (patch: Partial<UIPreferences>) => void;
  onOpenRequiredMoleculesModal: () => void;
}

export const MoleculeAssignmentPanel: React.FC<MoleculeAssignmentPanelProps> = ({
  atoms,
  selectedAtomIds,
  nextAvailableMolId,
  validationReport,
  prefs,
  activeTab,
  onAssignMolecule,
  onUnassignSelected,
  onClearSelection,
  onRemoveAtomFromSelection,
  onSelectAtomsByIds,
  onSelectMolecule,
  onIsolateMolecule,
  onClearMoleculeId,
  onUpdatePrefs,
  onOpenRequiredMoleculesModal,
}) => {
  const [molIdInput, setMolIdInput] = useState<string>(
    String(nextAvailableMolId),
  );
  const [manualIdInput, setManualIdInput] = useState('');
  const [molFilter, setMolFilter] = useState('');
  const [assignError, setAssignError] = useState<string | null>(null);

  // Sync suggested ID if input matches previous suggestion or is empty
  React.useEffect(() => {
    setMolIdInput(String(nextAvailableMolId));
    setAssignError(null);
  }, [nextAvailableMolId]);

  const selectedAtoms = useMemo(() => {
    if (selectedAtomIds.size === 0) return [];
    const list: AtomRecord[] = [];
    for (const a of atoms) {
      if (selectedAtomIds.has(a.id)) list.push(a);
    }
    return list;
  }, [atoms, selectedAtomIds]);

  const selectionComposition = useMemo(() => {
    const comp: Record<string, number> = {};
    for (const a of selectedAtoms) {
      comp[a.element] = (comp[a.element] ?? 0) + 1;
    }
    return comp;
  }, [selectedAtoms]);

  const requiredMolecules = prefs.requiredMolecules ?? [];

  const ruleCheck = useMemo(
    () => matchSelectionToTemplates(selectedAtoms, requiredMolecules),
    [selectedAtoms, requiredMolecules],
  );

  const selectionMolIds = useMemo(() => {
    const set = new Set<number>();
    for (const a of selectedAtoms) set.add(a.mol);
    return Array.from(set).sort((a, b) => a - b);
  }, [selectedAtoms]);

  const handleAssignSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = Number.parseInt(molIdInput.trim(), 10);
    if (!Number.isInteger(parsed) || parsed <= 0) {
      setAssignError('Enter a positive integer Molecule ID (≥ 1). ID 0 is reserved for unassigned.');
      return;
    }
    if (selectedAtoms.length === 0) {
      setAssignError('Select at least one atom in the 3D view first.');
      return;
    }
    if (ruleCheck.gated && !ruleCheck.allowed) {
      setAssignError(
        ruleCheck.reason ??
          'Selection does not fit any required molecule composition.',
      );
      return;
    }
    setAssignError(null);
    onAssignMolecule(parsed);
  };

  const handleManualSelectSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const ids = parseAtomIdListInput(manualIdInput, atoms.length);
    if (ids.length > 0) {
      onSelectAtomsByIds(ids);
      setManualIdInput('');
    }
  };

  const filteredMolecules = useMemo(() => {
    const q = molFilter.trim().toLowerCase();
    if (!q) return validationReport.molecules;
    return validationReport.molecules.filter(
      (m) =>
        String(m.molId).includes(q) ||
        m.warnings.some((w) => w.toLowerCase().includes(q)),
    );
  }, [validationReport.molecules, molFilter]);

  const showSelectionSection = !activeTab || activeTab === 'selection';
  const showMoleculesSection = !activeTab || activeTab === 'molecules';

  return (
    <div className="flex flex-col gap-4 p-4 text-sm text-slate-200">
      {showSelectionSection && (
        <>
          {/* Current Selection Panel */}
          <section aria-labelledby="selection-heading" className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2
                id="selection-heading"
                className="text-xs font-semibold tracking-wide text-slate-400 uppercase"
              >
                Selected Atoms ({selectedAtoms.length})
              </h2>
              {selectedAtoms.length > 0 && (
                <button
                  type="button"
                  onClick={onClearSelection}
                  className="text-xs font-medium text-slate-400 hover:text-white transition-colors cursor-pointer"
                >
                  Deselect All
                </button>
              )}
            </div>

            {selectedAtoms.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-800 bg-[#0D111A] p-3 text-xs text-slate-400">
                Click or tap atoms in the 3D viewport to build a molecule selection. Multiple atoms can be picked without holding Shift.
              </div>
            ) : (
              <div className="space-y-2.5">
                <div className="rounded-lg border border-slate-800 bg-[#0D111A] p-2.5 text-xs space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-400">Composition</span>
                    <span className="font-mono font-semibold text-cyan-300">
                      {formatComposition(selectionComposition)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-400">Current Mol IDs</span>
                    <span className="font-mono text-slate-200">
                      {selectionMolIds.join(', ')}
                    </span>
                  </div>
                  <div className="flex items-start justify-between gap-2 pt-1 border-t border-slate-800/80">
                    <span className="text-slate-400 shrink-0">Atom IDs</span>
                    <span className="font-mono text-right text-amber-300 break-all">
                      {selectedAtoms.map((a) => a.id).join(', ')}
                    </span>
                  </div>
                </div>

                <div className="max-h-40 overflow-y-auto rounded-lg border border-slate-800 bg-[#0D111A] divide-y divide-slate-800/70">
                  {selectedAtoms.map((atom) => (
                    <div
                      key={atom.id}
                      className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-xs"
                    >
                      <div className="min-w-0 flex items-center gap-2 font-mono">
                        <span className="font-semibold text-amber-300">
                          #{atom.id}
                        </span>
                        <span className="font-semibold text-white">
                          {atom.element}
                        </span>
                        <span className="text-slate-500">
                          m:{atom.mol}
                        </span>
                        <span className="text-slate-400 truncate">
                          ({atom.x.toFixed(2)}, {atom.y.toFixed(2)}, {atom.z.toFixed(2)})
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => onRemoveAtomFromSelection(atom.id)}
                        aria-label={`Remove atom ${atom.id} from selection`}
                        className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white shrink-0 cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Manual Atom ID selection */}
            <form onSubmit={handleManualSelectSubmit} className="flex gap-1.5">
              <label htmlFor="manual-atom-ids" className="sr-only">
                Select by Atom IDs
              </label>
              <input
                id="manual-atom-ids"
                type="text"
                placeholder="Atom IDs (e.g. 1-8, 73)"
                value={manualIdInput}
                onChange={(e) => setManualIdInput(e.target.value)}
                disabled={atoms.length === 0}
                className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-[#0D111A] px-2.5 py-2 text-xs font-mono text-slate-100 placeholder-slate-500 focus:border-cyan-500 focus:outline-none min-h-[40px]"
              />
              <button
                type="submit"
                disabled={atoms.length === 0 || !manualIdInput.trim()}
                aria-label="Select entered atom IDs"
                className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-3 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-40 cursor-pointer min-h-[40px]"
              >
                <Plus className="h-3.5 w-3.5" />
                Select
              </button>
            </form>
          </section>

          {/* Required Molecules Gate Card */}
          <section
            aria-labelledby="required-rules-heading"
            className="space-y-2 rounded-xl border border-slate-800 bg-[#0D111A] p-3"
          >
            <div className="flex items-center justify-between gap-2">
              <h2
                id="required-rules-heading"
                className="text-xs font-semibold tracking-wide text-slate-400 uppercase"
              >
                Required Molecules ({requiredMolecules.length})
              </h2>
              <button
                type="button"
                onClick={onOpenRequiredMoleculesModal}
                className="text-xs font-medium text-cyan-400 hover:text-cyan-300 cursor-pointer"
              >
                {requiredMolecules.length > 0 ? 'Edit Rules' : 'Define Rules'}
              </button>
            </div>
            {requiredMolecules.length === 0 ? (
              <p className="text-[11px] text-slate-400">
                No composition filter set — any atom selection can be assigned.
              </p>
            ) : (
              <div className="flex flex-wrap gap-1.5" data-testid="active-required-molecules">
                {requiredMolecules.map((tpl) => {
                  const isMatched = ruleCheck.matchedTemplate?.id === tpl.id;
                  return (
                    <span
                      key={tpl.id}
                      className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-mono ${
                        isMatched
                          ? 'border-emerald-500/70 bg-emerald-950/50 text-emerald-200'
                          : 'border-slate-700 bg-[#111622] text-slate-300'
                      }`}
                    >
                      <span className="font-semibold">{tpl.name}</span>
                      <span className="text-slate-400">
                        ({tpl.totalAtoms} · {formatTemplateFormula(tpl.elements)})
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          onUpdatePrefs({
                            requiredMolecules: requiredMolecules.filter(
                              (item) => item.id !== tpl.id,
                            ),
                          })
                        }
                        aria-label={`Remove rule ${tpl.name}`}
                        className="ml-0.5 text-slate-400 hover:text-rose-300 cursor-pointer"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  );
                })}
              </div>
            )}
          </section>

          {/* Assign Molecule ID Form */}
          <section
            aria-labelledby="assign-heading"
            className="space-y-3 rounded-xl border border-slate-800 bg-[#0D111A] p-3.5"
          >
            <div className="flex items-center justify-between gap-2">
              <h2
                id="assign-heading"
                className="text-xs font-semibold tracking-wide text-slate-400 uppercase"
              >
                Assign Molecule ID
              </h2>
              <button
                type="button"
                onClick={() => {
                  setMolIdInput(String(nextAvailableMolId));
                  setAssignError(null);
                }}
                className="inline-flex items-center gap-1 text-xs font-medium text-cyan-400 hover:text-cyan-300 cursor-pointer"
              >
                <Sparkles className="h-3 w-3" />
                Next Available ID ({nextAvailableMolId})
              </button>
            </div>

            {ruleCheck.gated && selectedAtoms.length > 0 && (
              ruleCheck.allowed && ruleCheck.matchedTemplate ? (
                <div
                  data-testid="assignment-rule-matched"
                  className="rounded-lg border border-emerald-500/40 bg-emerald-950/30 px-2.5 py-2 text-xs text-emerald-200 flex items-center gap-2"
                >
                  <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
                  <span>
                    Fits <strong>{ruleCheck.matchedTemplate.name}</strong> (
                    {ruleCheck.matchedTemplate.totalAtoms} atoms) — ready to assign.
                  </span>
                </div>
              ) : (
                <div
                  data-testid="assignment-rule-blocked"
                  className="rounded-lg border border-amber-500/40 bg-amber-950/30 px-2.5 py-2 text-xs text-amber-200 flex items-start gap-2"
                >
                  <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
                  <span>{ruleCheck.reason}</span>
                </div>
              )
            )}

            <form onSubmit={handleAssignSubmit} className="space-y-2.5">
              <div className="flex items-center gap-2">
                <label htmlFor="assign-mol-id-input" className="text-xs text-slate-400 shrink-0">
                  Mol ID
                </label>
                <input
                  id="assign-mol-id-input"
                  type="number"
                  min={1}
                  step={1}
                  value={molIdInput}
                  onChange={(e) => {
                    setMolIdInput(e.target.value);
                    setAssignError(null);
                  }}
                  className="w-full rounded-lg border border-slate-700 bg-[#111622] px-3 py-2 text-sm font-mono font-semibold text-white focus:border-cyan-500 focus:outline-none min-h-[44px]"
                />
              </div>

              {assignError && (
                <p className="text-xs text-rose-400" role="alert">
                  {assignError}
                </p>
              )}

              <button
                type="submit"
                disabled={
                  selectedAtoms.length === 0 ||
                  (ruleCheck.gated && !ruleCheck.allowed)
                }
                title={
                  ruleCheck.gated && !ruleCheck.allowed && ruleCheck.reason
                    ? ruleCheck.reason
                    : undefined
                }
                className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-cyan-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-cyan-500 disabled:bg-slate-800 disabled:text-slate-500 transition-colors cursor-pointer min-h-[44px]"
              >
                <Check className="h-4 w-4" />
                Assign Molecule ID
              </button>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={selectedAtoms.length === 0}
                  onClick={onClearSelection}
                  className="rounded-lg border border-slate-700 bg-slate-800/70 px-3 py-2 text-xs font-medium text-slate-300 hover:bg-slate-700 disabled:opacity-40 cursor-pointer min-h-[40px]"
                >
                  Clear Selection
                </button>
                <button
                  type="button"
                  disabled={
                    selectedAtoms.length === 0 ||
                    selectedAtoms.every((a) => a.mol === 0)
                  }
                  onClick={onUnassignSelected}
                  className="rounded-lg border border-slate-700 bg-slate-800/70 px-3 py-2 text-xs font-medium text-amber-300 hover:bg-slate-700 disabled:opacity-40 cursor-pointer min-h-[40px]"
                >
                  Unassign (mol = 0)
                </button>
              </div>
            </form>
          </section>
        </>
      )}

      {showMoleculesSection && (
        /* Validation & Molecule List */
        <section
          aria-labelledby="molecules-heading"
          className="space-y-3 border-t border-slate-800/80 pt-4"
        >
          <div className="flex items-center justify-between gap-2">
            <h2
              id="molecules-heading"
              className="text-xs font-semibold tracking-wide text-slate-400 uppercase"
            >
              Molecules ({validationReport.uniqueMoleculeCount})
            </h2>
            <span className="text-xs font-mono text-slate-400">
              {validationReport.completionPercent}% done
            </span>
          </div>

          {/* Validation Mode */}
          <div className="space-y-2 rounded-lg border border-slate-800 bg-[#0D111A] p-2.5">
            {requiredMolecules.length > 0 ? (
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-slate-400">
                  Validating against {requiredMolecules.length} custom rule
                  {requiredMolecules.length > 1 ? 's' : ''}
                </span>
                <button
                  type="button"
                  onClick={onOpenRequiredMoleculesModal}
                  className="text-cyan-400 hover:text-cyan-300 font-medium cursor-pointer"
                >
                  Edit Rules
                </button>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-2 text-xs">
                <label htmlFor="validation-preset-select" className="text-slate-400">
                  Validation Preset
                </label>
                <select
                  id="validation-preset-select"
                  value={prefs.validationMode}
                  onChange={(e) =>
                    onUpdatePrefs({
                      validationMode: e.target.value as ValidationMode,
                    })
                  }
                  className="rounded border border-slate-700 bg-[#111622] px-2 py-1 text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
                >
                  <option value="urea">Pure Urea (CH₄N₂O · 8 atoms)</option>
                  <option value="generic">Custom / No Formula</option>
                </select>
              </div>
            )}
            <label className="flex items-center justify-between gap-2 text-xs text-slate-300 cursor-pointer pt-1 border-t border-slate-800/80">
              <span>PBC distance sanity check</span>
              <input
                type="checkbox"
                checked={prefs.checkDistances}
                onChange={(e) =>
                  onUpdatePrefs({ checkDistances: e.target.checked })
                }
                className="h-3.5 w-3.5 accent-cyan-500 cursor-pointer"
              />
            </label>
          </div>

          {/* Validation summary banner */}
          {validationReport.warningCount > 0 ? (
            <div className="rounded-lg border border-amber-500/35 bg-amber-950/25 px-3 py-2 text-xs text-amber-200 flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
              <span>
                {validationReport.warningCount} molecule
                {validationReport.warningCount > 1 ? 's' : ''} flagged with
                composition or distance warnings.
              </span>
            </div>
          ) : validationReport.uniqueMoleculeCount > 0 ? (
            <div className="rounded-lg border border-emerald-500/30 bg-emerald-950/20 px-3 py-2 text-xs text-emerald-200 flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
              <span>All assigned molecules pass validation checks.</span>
            </div>
          ) : null}

          {/* Filter molecules */}
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
            <input
              type="text"
              placeholder="Filter molecule ID or warning..."
              value={molFilter}
              onChange={(e) => setMolFilter(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-[#0D111A] pl-8 pr-3 py-1.5 text-xs text-slate-100 placeholder-slate-500 focus:border-cyan-500 focus:outline-none min-h-[38px]"
            />
          </div>

          {/* Molecule Table */}
          {filteredMolecules.length === 0 ? (
            <p className="py-4 text-center text-xs text-slate-500">
              {validationReport.uniqueMoleculeCount === 0
                ? 'No molecules assigned yet.'
                : 'No molecules match this filter.'}
            </p>
          ) : (
            <div className="max-h-72 overflow-y-auto rounded-lg border border-slate-800 bg-[#0D111A] divide-y divide-slate-800/80">
              {filteredMolecules.map((mol) => {
                const isIsolated = prefs.isolatedMoleculeId === mol.molId;
                return (
                  <div key={mol.molId} className="p-2.5 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-mono text-xs font-semibold text-white">
                          Mol {mol.molId}
                        </span>
                        <span className="font-mono text-xs text-slate-400">
                          {mol.atomCount} atoms · {formatComposition(mol.composition)}
                        </span>
                      </div>
                      <span
                        className={`text-[11px] font-medium whitespace-nowrap ${
                          mol.status === 'complete'
                            ? 'text-emerald-400'
                            : 'text-amber-400'
                        }`}
                      >
                        {mol.status === 'complete'
                          ? 'Complete'
                          : mol.status === 'incomplete'
                            ? 'Incomplete'
                            : 'Warning'}
                      </span>
                    </div>

                    {mol.warnings.length > 0 && (
                      <p className="text-[11px] text-amber-300/90">
                        {mol.warnings.join(' · ')}
                      </p>
                    )}

                    <div className="flex items-center gap-1.5 pt-0.5">
                      <button
                        type="button"
                        onClick={() => onSelectMolecule(mol.molId)}
                        className="rounded border border-slate-700 bg-slate-800/80 px-2 py-1 text-[11px] font-medium text-slate-200 hover:bg-slate-700 cursor-pointer"
                      >
                        Select
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onIsolateMolecule(isIsolated ? null : mol.molId)
                        }
                        className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-medium cursor-pointer ${
                          isIsolated
                            ? 'border-cyan-500 bg-cyan-600/30 text-cyan-200'
                            : 'border-slate-700 bg-slate-800/80 text-slate-200 hover:bg-slate-700'
                        }`}
                      >
                        <Eye className="h-3 w-3" />
                        {isIsolated ? 'Showing' : 'Show'}
                      </button>
                      <button
                        type="button"
                        onClick={() => onClearMoleculeId(mol.molId)}
                        aria-label={`Clear Molecule ${mol.molId}`}
                        className="ml-auto inline-flex items-center gap-1 rounded border border-slate-800 px-2 py-1 text-[11px] font-medium text-rose-300 hover:bg-rose-950/40 hover:border-rose-800 cursor-pointer"
                      >
                        <Trash2 className="h-3 w-3" />
                        Clear
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
};
