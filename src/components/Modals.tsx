import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Download,
  FlaskConical,
  FolderOpen,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import type {
  LatticeVectors,
  MoleculeTemplate,
  StoredProjectSummary,
  ValidationReport,
} from '../types/molecule';
import {
  areTemplatesEquivalent,
  buildMoleculeTemplate,
  formatTemplateFormula,
  parseMoleculeFormula,
} from '../utils/moleculeRules';

interface ExportModalProps {
  fileName: string;
  validationReport: ValidationReport;
  onConfirmExport: () => void;
  onCancel: () => void;
}

export const ExportWarningModal: React.FC<ExportModalProps> = ({
  fileName,
  validationReport,
  onConfirmExport,
  onCancel,
}) => {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-modal-title"
    >
      <div className="w-full max-w-md rounded-xl border border-slate-700 bg-[#111622] p-5 shadow-2xl space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="h-5 w-5 text-amber-400 shrink-0" />
            <h3 id="export-modal-title" className="text-base font-semibold text-white">
              Incomplete Molecule Assignments
            </h3>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close export warning"
            className="rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-2 text-sm text-slate-300">
          <p>
            <span className="font-mono font-semibold text-amber-300">
              {validationReport.unassignedAtoms}
            </span>{' '}
            of{' '}
            <span className="font-mono font-semibold text-white">
              {validationReport.totalAtoms}
            </span>{' '}
            atoms still have <code className="font-mono text-cyan-300">mol = 0</code>{' '}
            (unassigned).
          </p>
          {validationReport.warningCount > 0 && (
            <p className="text-amber-300 text-xs">
              Additionally, {validationReport.warningCount} assigned molecule
              {validationReport.warningCount > 1 ? 's' : ''} have validation warnings.
            </p>
          )}
          <p className="text-xs text-slate-400">
            Unassigned atoms will retain <code className="font-mono">mol = 0</code> in{' '}
            <span className="font-mono text-slate-200">{fileName}</span>.
          </p>
        </div>

        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg border border-slate-700 bg-slate-800 px-4 py-2 text-sm font-medium text-slate-200 hover:bg-slate-700 cursor-pointer min-h-[42px]"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirmExport}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-amber-600 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-500 cursor-pointer min-h-[42px]"
          >
            <Download className="h-4 w-4" />
            Export Incomplete File
          </button>
        </div>
      </div>
    </div>
  );
};

interface LatticeModalProps {
  initialLattice: LatticeVectors | null;
  onSave: (lattice: LatticeVectors) => void;
  onClearLattice: () => void;
  onCancel: () => void;
}

export const LatticeEditorModal: React.FC<LatticeModalProps> = ({
  initialLattice,
  onSave,
  onClearLattice,
  onCancel,
}) => {
  const def = initialLattice ?? {
    a: [17.2, 0, 0],
    b: [0, 17.2, 0],
    c: [0, 0, 17.2],
  };

  const [a, setA] = useState<[string, string, string]>(def.a.map(String) as [string, string, string]);
  const [b, setB] = useState<[string, string, string]>(def.b.map(String) as [string, string, string]);
  const [c, setC] = useState<[string, string, string]>(def.c.map(String) as [string, string, string]);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const va = a.map(Number) as [number, number, number];
    const vb = b.map(Number) as [number, number, number];
    const vc = c.map(Number) as [number, number, number];
    if ([...va, ...vb, ...vc].some((n) => !Number.isFinite(n))) {
      setError('All 9 lattice vector components must be valid finite numbers.');
      return;
    }
    const vol =
      va[0] * (vb[1] * vc[2] - vb[2] * vc[1]) -
      va[1] * (vb[0] * vc[2] - vb[2] * vc[0]) +
      va[2] * (vb[0] * vc[1] - vb[1] * vc[0]);
    if (Math.abs(vol) < 1e-8) {
      setError('Lattice vectors cannot be coplanar or zero-volume.');
      return;
    }
    onSave({ a: va, b: vb, c: vc });
  };

  const renderVectorRow = (
    label: string,
    vec: [string, string, string],
    setter: React.Dispatch<React.SetStateAction<[string, string, string]>>,
  ) => (
    <div className="space-y-1">
      <span className="text-xs font-mono text-slate-400">{label} (Å)</span>
      <div className="grid grid-cols-3 gap-2">
        {[0, 1, 2].map((idx) => (
          <input
            key={idx}
            type="number"
            step="any"
            value={vec[idx]}
            onChange={(e) => {
              const next = [...vec] as [string, string, string];
              next[idx] = e.target.value;
              setter(next);
              setError(null);
            }}
            aria-label={`${label} component ${['x', 'y', 'z'][idx]}`}
            className="rounded-lg border border-slate-700 bg-[#0D111A] px-2.5 py-2 text-xs font-mono text-white focus:border-cyan-500 focus:outline-none"
          />
        ))}
      </div>
    </div>
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="lattice-modal-title"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md rounded-xl border border-slate-700 bg-[#111622] p-5 shadow-2xl space-y-4"
      >
        <div className="flex items-center justify-between">
          <h3 id="lattice-modal-title" className="text-base font-semibold text-white">
            Simulation Cell Lattice Vectors
          </h3>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close lattice editor"
            className="rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="text-xs text-slate-400">
          Enter the three Cartesian lattice vectors (orthorhombic or triclinic). Used for the box wireframe and selected-atom periodic images.
        </p>

        <div className="space-y-3">
          {renderVectorRow('Vector a', a, setA)}
          {renderVectorRow('Vector b', b, setB)}
          {renderVectorRow('Vector c', c, setC)}
        </div>

        {error && (
          <p className="text-xs text-rose-400" role="alert">
            {error}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
          {initialLattice ? (
            <button
              type="button"
              onClick={onClearLattice}
              className="text-xs text-slate-400 hover:text-rose-300 cursor-pointer"
            >
              Remove Lattice
            </button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onCancel}
              className="rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-lg bg-cyan-600 px-4 py-2 text-xs font-semibold text-white hover:bg-cyan-500 cursor-pointer"
            >
              Apply Lattice
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};

interface ProjectsModalProps {
  projects: StoredProjectSummary[];
  currentProjectId: string | null;
  onOpenProject: (id: string) => void;
  onDeleteProject: (id: string) => void;
  onClose: () => void;
}

export const SavedProjectsModal: React.FC<ProjectsModalProps> = ({
  projects,
  currentProjectId,
  onOpenProject,
  onDeleteProject,
  onClose,
}) => {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="projects-modal-title"
    >
      <div className="w-full max-w-lg rounded-xl border border-slate-700 bg-[#111622] p-5 shadow-2xl space-y-4">
        <div className="flex items-center justify-between">
          <h3 id="projects-modal-title" className="text-base font-semibold text-white">
            Saved Browser Projects ({projects.length})
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close projects dialog"
            className="rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="text-xs text-slate-400">
          Each imported XYZ file and its molecule assignments are automatically persisted in IndexedDB.
        </p>

        {projects.length === 0 ? (
          <p className="py-6 text-center text-sm text-slate-500">
            No saved projects in local browser storage yet.
          </p>
        ) : (
          <div className="max-h-80 overflow-y-auto divide-y divide-slate-800 rounded-lg border border-slate-800 bg-[#0D111A]">
            {projects.map((p) => {
              const isCurrent = p.id === currentProjectId;
              const pct =
                p.atomCount > 0
                  ? Math.round((p.assignedCount / p.atomCount) * 100)
                  : 0;
              return (
                <div
                  key={p.id}
                  className="flex items-center justify-between gap-3 p-3"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-sm font-medium text-white">
                        {p.fileName}
                      </span>
                      {isCurrent && (
                        <span className="text-[11px] font-medium text-cyan-400">
                          Active
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 text-xs font-mono text-slate-400">
                      <span>{p.atomCount} atoms</span>
                      <span>·</span>
                      <span>
                        {p.assignedCount}/{p.atomCount} ({pct}%)
                      </span>
                      <span>·</span>
                      <span>{p.uniqueMoleculeCount} mols</span>
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Updated {new Date(p.updatedAt).toLocaleString()}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {!isCurrent && (
                      <button
                        type="button"
                        onClick={() => onOpenProject(p.id)}
                        className="inline-flex items-center gap-1 rounded-md bg-cyan-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-cyan-500 cursor-pointer"
                      >
                        <FolderOpen className="h-3.5 w-3.5" />
                        Open
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onDeleteProject(p.id)}
                      aria-label={`Delete saved project ${p.fileName}`}
                      className="rounded-md border border-slate-800 p-1.5 text-slate-400 hover:border-rose-800 hover:bg-rose-950/40 hover:text-rose-300 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

interface RequiredMoleculesModalProps {
  initialTemplates: MoleculeTemplate[];
  availableElements: string[];
  onSave: (templates: MoleculeTemplate[]) => void;
  onCancel: () => void;
}

const DEFAULT_ELEMENT_ORDER = ['C', 'H', 'N', 'O', 'Cl'];

function sortElementSymbols(symbols: Iterable<string>): string[] {
  const unique = Array.from(new Set(symbols));
  return unique.sort((a, b) => {
    const ia = DEFAULT_ELEMENT_ORDER.indexOf(a);
    const ib = DEFAULT_ELEMENT_ORDER.indexOf(b);
    if (ia !== -1 && ib !== -1) return ia - ib;
    if (ia !== -1) return -1;
    if (ib !== -1) return 1;
    return a.localeCompare(b);
  });
}

export const RequiredMoleculesModal: React.FC<RequiredMoleculesModalProps> = ({
  initialTemplates,
  availableElements,
  onSave,
  onCancel,
}) => {
  const [templates, setTemplates] = useState<MoleculeTemplate[]>(initialTemplates);
  const [formulaInput, setFormulaInput] = useState('');
  const [nameInput, setNameInput] = useState('');
  const [totalAtomsInput, setTotalAtomsInput] = useState('');
  const [elementInputs, setElementInputs] = useState<Record<string, string>>({});
  const [customElementInput, setCustomElementInput] = useState('');
  const [extraElements, setExtraElements] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);

  const displayedElements = useMemo(() => {
    const base = availableElements.length > 0 ? availableElements : DEFAULT_ELEMENT_ORDER;
    const fromRules: string[] = [];
    for (const t of templates) {
      fromRules.push(...Object.keys(t.elements));
    }
    return sortElementSymbols([
      ...base,
      ...extraElements,
      ...Object.keys(elementInputs),
      ...fromRules,
    ]);
  }, [availableElements, extraElements, elementInputs, templates]);

  const draftElementSum = useMemo(() => {
    let sum = 0;
    for (const val of Object.values(elementInputs)) {
      const n = Number.parseInt(val.trim(), 10);
      if (Number.isInteger(n) && n > 0) sum += n;
    }
    return sum;
  }, [elementInputs]);

  const hasDraftInput = useMemo(() => {
    return (
      totalAtomsInput.trim() !== '' ||
      formulaInput.trim() !== '' ||
      Object.values(elementInputs).some((v) => v.trim() !== '' && v.trim() !== '0')
    );
  }, [totalAtomsInput, formulaInput, elementInputs]);

  const resetDraft = () => {
    setFormulaInput('');
    setNameInput('');
    setTotalAtomsInput('');
    setElementInputs({});
    setError(null);
  };

  const applyFormulaText = (rawFormula: string, labelOverride?: string) => {
    const parsed = parseMoleculeFormula(rawFormula);
    const nextCounts: Record<string, string> = {};
    const newExtras: string[] = [];
    for (const [el, count] of Object.entries(parsed.elements)) {
      nextCounts[el] = String(count);
      if (!displayedElements.includes(el)) {
        newExtras.push(el);
      }
    }
    if (newExtras.length > 0) {
      setExtraElements((prev) => Array.from(new Set([...prev, ...newExtras])));
    }
    setElementInputs(nextCounts);
    setTotalAtomsInput(String(parsed.totalAtoms));
    if (labelOverride) {
      setNameInput(labelOverride);
    } else if (!nameInput.trim()) {
      setNameInput(parsed.formula);
    }
    setError(null);
  };

  const handleApplyFormula = () => {
    try {
      applyFormulaText(formulaInput);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to parse formula.');
    }
  };

  const handleAddCustomElement = () => {
    const cleaned = customElementInput.trim();
    if (!/^[A-Z][a-z]?$/.test(cleaned)) {
      setError('Enter a valid element symbol (e.g. S, P, Na, Br).');
      return;
    }
    setExtraElements((prev) => Array.from(new Set([...prev, cleaned])));
    setCustomElementInput('');
    setError(null);
  };

  const buildDraftTemplate = (): MoleculeTemplate => {
    if (
      formulaInput.trim() &&
      totalAtomsInput.trim() === '' &&
      draftElementSum === 0
    ) {
      const parsed = parseMoleculeFormula(formulaInput);
      return buildMoleculeTemplate(
        parsed.totalAtoms,
        parsed.elements,
        nameInput.trim() || parsed.formula,
      );
    }

    const total = Number.parseInt(totalAtomsInput.trim(), 10);
    const numericElements: Record<string, number> = {};
    for (const [el, raw] of Object.entries(elementInputs)) {
      if (raw.trim() === '') continue;
      const count = Number.parseInt(raw.trim(), 10);
      if (!Number.isInteger(count) || count < 0) {
        throw new Error(`Count for ${el} must be a non-negative integer.`);
      }
      if (count > 0) numericElements[el] = count;
    }
    return buildMoleculeTemplate(total, numericElements, nameInput);
  };

  const appendTemplateIfUnique = (
    list: MoleculeTemplate[],
    tpl: MoleculeTemplate,
  ): MoleculeTemplate[] => {
    if (list.some((existing) => areTemplatesEquivalent(existing, tpl))) {
      throw new Error(`A molecule with stoichiometry ${formatTemplateFormula(tpl.elements)} is already in the list.`);
    }
    return [...list, tpl];
  };

  const handleAddDraftToList = () => {
    try {
      const tpl = buildDraftTemplate();
      setTemplates((prev) => appendTemplateIfUnique(prev, tpl));
      resetDraft();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid molecule rule.');
    }
  };

  const handleQuickAddPreset = (formula: string, label: string) => {
    try {
      const parsed = parseMoleculeFormula(formula);
      const tpl = buildMoleculeTemplate(parsed.totalAtoms, parsed.elements, label);
      setTemplates((prev) => appendTemplateIfUnique(prev, tpl));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add preset.');
    }
  };

  const handleSave = () => {
    try {
      let nextList = templates;
      if (hasDraftInput) {
        const draftTpl = buildDraftTemplate();
        if (!nextList.some((existing) => areTemplatesEquivalent(existing, draftTpl))) {
          nextList = [...nextList, draftTpl];
        }
      }
      onSave(nextList);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Check the molecule counts before saving.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="required-molecules-title"
    >
      <div className="flex max-h-[90dvh] w-full max-w-xl flex-col rounded-xl border border-slate-700 bg-[#111622] shadow-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-slate-800 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <FlaskConical className="h-5 w-5 text-cyan-400 shrink-0" />
            <div>
              <h3
                id="required-molecules-title"
                className="text-base font-semibold text-white"
              >
                Required Molecules for Assignment
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Specify the atom count and element counts for each molecule type you will select. Assignment is allowed only when a selection matches one of these rules.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close required molecules dialog"
            className="rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {/* Active Rules List */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                Allowed Molecules ({templates.length})
              </span>
              {templates.length > 0 && (
                <button
                  type="button"
                  onClick={() => setTemplates([])}
                  className="text-xs text-slate-400 hover:text-rose-300 cursor-pointer"
                >
                  Clear All
                </button>
              )}
            </div>

            {templates.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-800 bg-[#0D111A] px-3 py-2.5 text-xs text-slate-400">
                No required molecules added yet. Add one or more below (e.g.{' '}
                <code className="font-mono text-cyan-300">N2H4CO</code>), or choose Allow Any to assign freely.
              </div>
            ) : (
              <div className="space-y-1.5" data-testid="required-molecules-list">
                {templates.map((tpl) => (
                  <div
                    key={tpl.id}
                    className="flex items-center justify-between gap-3 rounded-lg border border-slate-800 bg-[#0D111A] px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-white">
                          {tpl.name}
                        </span>
                        <span className="rounded bg-cyan-950/70 px-1.5 py-0.5 font-mono text-[11px] text-cyan-300 border border-cyan-800/50">
                          {tpl.totalAtoms} {tpl.totalAtoms === 1 ? 'atom' : 'atoms'}
                        </span>
                      </div>
                      <div className="mt-0.5 font-mono text-[11px] text-slate-400">
                        {Object.entries(tpl.elements)
                          .map(([el, count]) => `${el}: ${count}`)
                          .join(' · ')}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setTemplates((prev) => prev.filter((item) => item.id !== tpl.id))
                      }
                      aria-label={`Remove required molecule ${tpl.name}`}
                      className="rounded p-1.5 text-slate-400 hover:bg-rose-950/40 hover:text-rose-300 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Molecule Builder */}
          <div className="space-y-3 rounded-xl border border-slate-800 bg-[#0D111A] p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wide text-slate-300">
                Add Molecule Type
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  { label: '+ Urea (N2H4CO)', formula: 'N2H4CO', name: 'Urea' },
                  { label: '+ Choline (C5H14NO)', formula: 'C5H14NO', name: 'Choline' },
                  { label: '+ Chloride (Cl)', formula: 'Cl', name: 'Chloride' },
                ].map((preset) => (
                  <button
                    key={preset.formula}
                    type="button"
                    onClick={() => handleQuickAddPreset(preset.formula, preset.name)}
                    className="rounded border border-slate-700 bg-slate-800/80 px-2 py-1 text-[11px] font-medium text-cyan-300 hover:bg-slate-700 cursor-pointer"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Quick Formula Fill */}
            <div className="flex flex-col sm:flex-row gap-2">
              <div className="flex-1">
                <label
                  htmlFor="mol-formula-input"
                  className="block text-[11px] text-slate-400 mb-1"
                >
                  Quick Fill from Formula (e.g. N2H4CO, C5H14NO, Cl)
                </label>
                <div className="flex gap-1.5">
                  <input
                    id="mol-formula-input"
                    type="text"
                    placeholder="e.g. N2H4CO"
                    value={formulaInput}
                    onChange={(e) => {
                      setFormulaInput(e.target.value);
                      setError(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleApplyFormula();
                      }
                    }}
                    className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-[#111622] px-2.5 py-2 text-xs font-mono text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleApplyFormula}
                    disabled={!formulaInput.trim()}
                    className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-40 cursor-pointer whitespace-nowrap"
                  >
                    Fill Counts
                  </button>
                </div>
              </div>
            </div>

            {/* Explicit Total Atoms + Label */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label
                  htmlFor="mol-total-atoms-input"
                  className="block text-[11px] text-slate-400 mb-1"
                >
                  Total Atoms in Molecule
                </label>
                <input
                  id="mol-total-atoms-input"
                  type="number"
                  min={1}
                  step={1}
                  placeholder="e.g. 8"
                  value={totalAtomsInput}
                  onChange={(e) => {
                    setTotalAtomsInput(e.target.value);
                    setError(null);
                  }}
                  className="w-full rounded-lg border border-slate-700 bg-[#111622] px-2.5 py-2 text-xs font-mono text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="mol-name-input"
                  className="block text-[11px] text-slate-400 mb-1"
                >
                  Label (optional)
                </label>
                <input
                  id="mol-name-input"
                  type="text"
                  placeholder="e.g. Urea"
                  value={nameInput}
                  onChange={(e) => {
                    setNameInput(e.target.value);
                    setError(null);
                  }}
                  className="w-full rounded-lg border border-slate-700 bg-[#111622] px-2.5 py-2 text-xs text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
                />
              </div>
            </div>

            {/* Per-element Counts */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-slate-400">Number of Each Element</span>
                <span
                  className={`font-mono ${
                    totalAtomsInput.trim() &&
                    Number.parseInt(totalAtomsInput, 10) === draftElementSum &&
                    draftElementSum > 0
                      ? 'text-emerald-400'
                      : 'text-slate-400'
                  }`}
                >
                  Sum: {draftElementSum}
                  {totalAtomsInput.trim() ? ` / ${totalAtomsInput.trim()}` : ''}
                </span>
              </div>
              <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                {displayedElements.map((el) => (
                  <div key={el} className="space-y-1">
                    <label
                      htmlFor={`mol-elem-${el}`}
                      className="block text-[11px] font-mono font-semibold text-slate-300"
                    >
                      {el}
                    </label>
                    <input
                      id={`mol-elem-${el}`}
                      type="number"
                      min={0}
                      step={1}
                      placeholder="0"
                      value={elementInputs[el] ?? ''}
                      onChange={(e) => {
                        setElementInputs((prev) => ({
                          ...prev,
                          [el]: e.target.value,
                        }));
                        setError(null);
                      }}
                      className="w-full rounded-lg border border-slate-700 bg-[#111622] px-2 py-1.5 text-xs font-mono text-white placeholder-slate-600 focus:border-cyan-500 focus:outline-none"
                    />
                  </div>
                ))}
              </div>

              {/* Add extra element symbol */}
              <div className="flex items-center gap-1.5 pt-1">
                <input
                  type="text"
                  maxLength={2}
                  placeholder="Other (e.g. S)"
                  aria-label="Add custom element symbol"
                  value={customElementInput}
                  onChange={(e) => setCustomElementInput(e.target.value)}
                  className="min-w-0 w-32 rounded border border-slate-700 bg-[#111622] px-2 py-1 text-[11px] font-mono text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleAddCustomElement}
                  disabled={!customElementInput.trim()}
                  className="rounded border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] text-slate-200 hover:bg-slate-700 disabled:opacity-40 cursor-pointer"
                >
                  + Element
                </button>
                <button
                  type="button"
                  onClick={handleAddDraftToList}
                  className="ml-auto inline-flex items-center gap-1 rounded-lg border border-cyan-600/60 bg-cyan-950/50 px-3 py-1.5 text-xs font-semibold text-cyan-200 hover:bg-cyan-900/60 cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Molecule
                </button>
              </div>
            </div>

            {error && (
              <p className="text-xs text-rose-400" role="alert">
                {error}
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 px-5 py-3.5">
          <button
            type="button"
            onClick={() => onSave([])}
            className="text-xs font-medium text-slate-400 hover:text-white cursor-pointer"
          >
            Allow Any (No Restriction)
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onCancel}
              className="rounded-lg border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-600 px-4 py-2 text-xs font-semibold text-white hover:bg-cyan-500 cursor-pointer"
            >
              <Check className="h-3.5 w-3.5" />
              Save Rules
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
