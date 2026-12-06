import type {
  AtomRecord,
  LatticeVectors,
  MoleculeSummary,
  MoleculeTemplate,
  PeriodicRange,
  ValidationMode,
  ValidationReport,
  Vec3Tuple,
} from '../types/molecule';
import { matchSelectionToTemplates } from './moleculeRules';

/**
 * Computes minimum-image periodic distance between two Cartesian points under an arbitrary (orthorhombic or triclinic) lattice.
 */
export function minimumImageDistance(
  p1: Vec3Tuple,
  p2: Vec3Tuple,
  lattice: LatticeVectors | null,
): number {
  const dx = p2[0] - p1[0];
  const dy = p2[1] - p1[1];
  const dz = p2[2] - p1[2];

  if (!lattice) {
    return Math.hypot(dx, dy, dz);
  }

  // Cell matrix H = [a | b | c] as columns
  const [ax, ay, az] = lattice.a;
  const [bx, by, bz] = lattice.b;
  const [cx, cy, cz] = lattice.c;

  const det =
    ax * (by * cz - bz * cy) -
    bx * (ay * cz - az * cy) +
    cx * (ay * bz - az * by);

  if (Math.abs(det) < 1e-8) {
    return Math.hypot(dx, dy, dz);
  }

  // Inverse of H to convert Cartesian delta -> fractional delta
  const inv00 = (by * cz - bz * cy) / det;
  const inv01 = (bz * cx - bx * cz) / det;
  const inv02 = (bx * cy - by * cx) / det;

  const inv10 = (az * cy - ay * cz) / det;
  const inv11 = (ax * cz - az * cx) / det;
  const inv12 = (ay * cx - ax * cy) / det;

  const inv20 = (ay * bz - az * by) / det;
  const inv21 = (az * bx - ax * bz) / det;
  const inv22 = (ax * by - ay * bx) / det;

  let fx = inv00 * dx + inv01 * dy + inv02 * dz;
  let fy = inv10 * dx + inv11 * dy + inv12 * dz;
  let fz = inv20 * dx + inv21 * dy + inv22 * dz;

  // Wrap fractional vector into [-0.5, 0.5]
  fx -= Math.round(fx);
  fy -= Math.round(fy);
  fz -= Math.round(fz);

  // Convert back to Cartesian
  const rx = fx * ax + fy * bx + fz * cx;
  const ry = fx * ay + fy * by + fz * cy;
  const rz = fx * az + fy * bz + fz * cz;

  return Math.hypot(rx, ry, rz);
}

/**
 * Returns the periodic translation offsets (na, nb, nc) excluding (0, 0, 0).
 */
export function getPeriodicOffsets(range: PeriodicRange): Vec3Tuple[] {
  if (range === 'face') {
    return [
      [1, 0, 0],
      [-1, 0, 0],
      [0, 1, 0],
      [0, -1, 0],
      [0, 0, 1],
      [0, 0, -1],
    ];
  }
  const offsets: Vec3Tuple[] = [];
  for (let na = -1; na <= 1; na++) {
    for (let nb = -1; nb <= 1; nb++) {
      for (let nc = -1; nc <= 1; nc++) {
        if (na === 0 && nb === 0 && nc === 0) continue;
        offsets.push([na, nb, nc]);
      }
    }
  }
  return offsets;
}

/**
 * Generates display-only periodic image positions for selected visible atoms.
 * Never mutates dataset or returns unselected atoms.
 */
export function computeSelectedPeriodicImages(
  atoms: AtomRecord[],
  selectedIds: Set<number>,
  visibleAtomIds: Set<number>,
  lattice: LatticeVectors | null,
  range: PeriodicRange,
): Array<{ parentId: number; element: string; x: number; y: number; z: number }> {
  if (!lattice || selectedIds.size === 0) return [];
  const offsets = getPeriodicOffsets(range);
  const { a, b, c } = lattice;
  const images: Array<{ parentId: number; element: string; x: number; y: number; z: number }> = [];

  for (const atom of atoms) {
    if (!selectedIds.has(atom.id) || !visibleAtomIds.has(atom.id)) continue;
    for (const [na, nb, nc] of offsets) {
      images.push({
        parentId: atom.id,
        element: atom.element,
        x: atom.x + na * a[0] + nb * b[0] + nc * c[0],
        y: atom.y + na * a[1] + nb * b[1] + nc * c[1],
        z: atom.z + na * a[2] + nb * b[2] + nc * c[2],
      });
    }
  }
  return images;
}

/**
 * Computes the lowest positive integer molecule ID not currently used by any atom.
 * Never returns 0 (0 is reserved for unassigned).
 */
export function getNextAvailableMoleculeId(atoms: AtomRecord[]): number {
  const used = new Set<number>();
  for (const atom of atoms) {
    if (atom.mol > 0) used.add(atom.mol);
  }
  let candidate = 1;
  while (used.has(candidate)) {
    candidate++;
  }
  return candidate;
}

/**
 * Formats an elemental composition map as a readable formula string (C, H, N, O, Cl, then alphabetical).
 */
export function formatComposition(composition: Record<string, number>): string {
  const priority = ['C', 'H', 'N', 'O', 'Cl'];
  const keys = Object.keys(composition).sort((a, b) => {
    const ia = priority.indexOf(a);
    const ib = priority.indexOf(b);
    if (ia !== -1 && ib !== -1) return ia - ib;
    if (ia !== -1) return -1;
    if (ib !== -1) return 1;
    return a.localeCompare(b);
  });
  return keys.map((k) => `${k}${composition[k] > 1 ? composition[k] : ''}`).join(' ');
}

const UREA_EXPECTED: Record<string, number> = {
  C: 1,
  H: 4,
  N: 2,
  O: 1,
};

function describeUreaMismatch(comp: Record<string, number>, count: number): string[] {
  const warnings: string[] = [];
  if (count === 16) {
    warnings.push('16 atoms — possible duplicate molecule assignment (2× urea size)');
  } else if (count < 8) {
    warnings.push(`${count} atoms — incomplete urea (expected 8)`);
  } else if (count > 8) {
    warnings.push(`${count} atoms — oversized group (expected 8)`);
  }

  const diffs: string[] = [];
  const allElems = new Set([...Object.keys(UREA_EXPECTED), ...Object.keys(comp)]);
  for (const elem of allElems) {
    const actual = comp[elem] ?? 0;
    const expected = UREA_EXPECTED[elem] ?? 0;
    if (actual < expected) {
      diffs.push(`missing ${expected - actual} ${elem}`);
    } else if (actual > expected) {
      diffs.push(`+${actual - expected} extra ${elem}`);
    }
  }
  if (diffs.length > 0) {
    warnings.push(diffs.join(', '));
  }
  return warnings;
}

/**
 * Validates molecule assignments against structural invariants, optional Urea formula (CH4N2O),
 * and optional minimum-image periodic distance connectivity.
 */
export function validateMoleculeAssignments(
  atoms: AtomRecord[],
  lattice: LatticeVectors | null,
  mode: ValidationMode,
  checkDistances: boolean,
  requiredMolecules: MoleculeTemplate[] = [],
): ValidationReport {
  const structuralErrors: string[] = [];
  const seenIds = new Set<number>();
  const molGroups = new Map<number, AtomRecord[]>();
  let unassignedAtoms = 0;
  let assignedAtoms = 0;

  for (let i = 0; i < atoms.length; i++) {
    const atom = atoms[i];
    const expectedId = i + 1;
    if (atom.id !== expectedId) {
      structuralErrors.push(`Atom at row ${expectedId} has non-sequential ID ${atom.id}.`);
    }
    if (seenIds.has(atom.id)) {
      structuralErrors.push(`Duplicate atom ID ${atom.id} detected.`);
    }
    seenIds.add(atom.id);

    if (!Number.isInteger(atom.mol) || atom.mol < 0) {
      structuralErrors.push(`Atom ${atom.id} has invalid molecule ID (${atom.mol}).`);
    }

    if (atom.mol === 0) {
      unassignedAtoms++;
    } else {
      assignedAtoms++;
      let list = molGroups.get(atom.mol);
      if (!list) {
        list = [];
        molGroups.set(atom.mol, list);
      }
      list.push(atom);
    }
  }

  const totalAtoms = atoms.length;
  if (assignedAtoms + unassignedAtoms !== totalAtoms) {
    structuralErrors.push('Assigned + unassigned atom counts do not sum to N.');
  }

  const moleculeWarnings = new Map<number, string[]>();
  const molecules: MoleculeSummary[] = [];
  const sortedMolIds = Array.from(molGroups.keys()).sort((a, b) => a - b);

  for (const molId of sortedMolIds) {
    const group = molGroups.get(molId)!;
    const composition: Record<string, number> = {};
    const atomIds: number[] = [];

    for (const a of group) {
      atomIds.push(a.id);
      composition[a.element] = (composition[a.element] ?? 0) + 1;
    }

    const warnings: string[] = [];
    if (requiredMolecules.length > 0) {
      const ruleCheck = matchSelectionToTemplates(group, requiredMolecules);
      if (!ruleCheck.allowed && ruleCheck.nearestTemplate && ruleCheck.nearestSummary) {
        warnings.push(
          `Does not match required molecules (nearest: ${ruleCheck.nearestTemplate.name} · ${ruleCheck.nearestSummary})`,
        );
      }
    } else if (mode === 'urea') {
      warnings.push(...describeUreaMismatch(composition, group.length));
    }

    // Optional distance connectivity check (minimum-image distance to nearest atom in same molecule)
    if (checkDistances && group.length > 1) {
      const MAX_NEIGHBOUR_DIST = 2.6; // Angstroms (generous covalent + H-bond margin for atom-in-molecule check)
      let disconnectedCount = 0;
      for (let i = 0; i < group.length; i++) {
        let minDist = Infinity;
        for (let j = 0; j < group.length; j++) {
          if (i === j) continue;
          const d = minimumImageDistance(
            [group[i].x, group[i].y, group[i].z],
            [group[j].x, group[j].y, group[j].z],
            lattice,
          );
          if (d < minDist) minDist = d;
        }
        if (minDist > MAX_NEIGHBOUR_DIST) {
          disconnectedCount++;
        }
      }
      if (disconnectedCount > 0) {
        warnings.push(
          `${disconnectedCount} atom${disconnectedCount > 1 ? 's' : ''} > ${MAX_NEIGHBOUR_DIST.toFixed(1)} Å from nearest intra-molecule neighbour (PBC check)`,
        );
      }
    }

    if (warnings.length > 0) {
      moleculeWarnings.set(molId, warnings);
    }

    let status: MoleculeSummary['status'] = 'complete';
    if (warnings.length > 0) {
      if (requiredMolecules.length > 0) {
        const minExpected = Math.min(...requiredMolecules.map((t) => t.totalAtoms));
        status = group.length < minExpected ? 'incomplete' : 'warning';
      } else {
        status = mode === 'urea' && group.length < 8 ? 'incomplete' : 'warning';
      }
    }

    molecules.push({
      molId,
      atomCount: group.length,
      atomIds,
      composition,
      status,
      warnings,
    });
  }

  const completionPercent =
    totalAtoms > 0 ? Math.round((assignedAtoms / totalAtoms) * 100) : 0;

  return {
    isValidStructure: structuralErrors.length === 0,
    structuralErrors,
    moleculeWarnings,
    warningCount: moleculeWarnings.size,
    totalAtoms,
    assignedAtoms,
    unassignedAtoms,
    uniqueMoleculeCount: sortedMolIds.length,
    completionPercent,
    molecules,
  };
}
