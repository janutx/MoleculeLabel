export type PropertyValueType = 'S' | 'R' | 'I' | 'L';

export interface PropertySchemaEntry {
  name: string;
  type: PropertyValueType;
  count: number;
}

export type Vec3Tuple = [number, number, number];

export interface LatticeVectors {
  a: Vec3Tuple;
  b: Vec3Tuple;
  c: Vec3Tuple;
}

export interface CommentMetadataToken {
  key: string;
  rawToken: string;
}

export interface ParsedXYZComment {
  rawComment: string;
  lattice: LatticeVectors | null;
  latticeRaw: string | null;
  properties: PropertySchemaEntry[];
  hasExplicitProperties: boolean;
  metadataTokens: CommentMetadataToken[];
}

export interface AtomRecord {
  /** Strictly sequential 1-based integer matching original row order (1..N) */
  id: number;
  /** Original element symbol (e.g., H, C, N, O, Cl) */
  element: string;
  /** Original Cartesian coordinates in Angstroms */
  x: number;
  y: number;
  z: number;
  /** Optional force components if forces/forces_dft are present */
  fx?: number;
  fy?: number;
  fz?: number;
  /** Exact original whitespace-separated row tokens */
  rawTokens: string[];
  /** Assigned molecule ID (0 = unassigned) */
  mol: number;
}

export interface XYZDataset {
  id: string;
  fingerprint: string;
  fileName: string;
  atomCount: number;
  atoms: AtomRecord[];
  commentMeta: ParsedXYZComment;
  hasForces: boolean;
  notices: string[];
  /** Column indices in original rawTokens for id and mol if present in input */
  originalIdRange?: { start: number; count: number } | null;
  originalMolRange?: { start: number; count: number } | null;
}

export type ValidationMode = 'generic' | 'urea';
export type PeriodicRange = 'face' | 'full26';
export type CameraProjection = 'perspective' | 'orthographic';
export type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';

export interface CameraSnapshot {
  position: Vec3Tuple;
  target: Vec3Tuple;
  projection: CameraProjection;
  orthoZoom?: number;
}

export interface MoleculeTemplate {
  id: string;
  name: string;
  totalAtoms: number;
  elements: Record<string, number>;
}

export interface UIPreferences {
  showAssignedMolecules: boolean;
  showPeriodicImages: boolean;
  periodicRange: PeriodicRange;
  showAtomIds: boolean;
  showSimulationBox: boolean;
  atomSizeScale: number;
  atomSizeDefaultVersion?: number;
  projectionDefaultVersion?: number;
  validationMode: ValidationMode;
  checkDistances: boolean;
  isolatedMoleculeId: number | null;
  requiredMolecules?: MoleculeTemplate[];
}

export interface MoleculeSummary {
  molId: number;
  atomCount: number;
  atomIds: number[];
  composition: Record<string, number>;
  status: 'complete' | 'incomplete' | 'warning';
  warnings: string[];
}

export interface ValidationReport {
  isValidStructure: boolean;
  structuralErrors: string[];
  moleculeWarnings: Map<number, string[]>;
  warningCount: number;
  totalAtoms: number;
  assignedAtoms: number;
  unassignedAtoms: number;
  uniqueMoleculeCount: number;
  completionPercent: number;
  molecules: MoleculeSummary[];
}

export interface StoredProject {
  id: string;
  fingerprint: string;
  fileName: string;
  atomCount: number;
  assignedCount: number;
  uniqueMoleculeCount: number;
  updatedAt: number;
  dataset: XYZDataset;
  /** Explicit map/array of mol assignments (1-indexed atom order) */
  molAssignments: number[];
  uiPrefs: UIPreferences;
  cameraState?: CameraSnapshot | null;
}

export interface StoredProjectSummary {
  id: string;
  fingerprint: string;
  fileName: string;
  atomCount: number;
  assignedCount: number;
  uniqueMoleculeCount: number;
  updatedAt: number;
}
