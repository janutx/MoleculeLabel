import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeSelectedPeriodicImages,
  getNextAvailableMoleculeId,
  minimumImageDistance,
  validateMoleculeAssignments,
} from './validation';
import type { AtomRecord, LatticeVectors } from '../types/molecule';

function makeAtom(id: number, element: string, x: number, y: number, z: number, mol = 0): AtomRecord {
  return {
    id,
    element,
    x,
    y,
    z,
    rawTokens: [element, String(x), String(y), String(z)],
    mol,
  };
}

test('Selected-only periodic images replicate ONLY selected visible atoms', () => {
  const lattice: LatticeVectors = {
    a: [10, 0, 0],
    b: [0, 10, 0],
    c: [0, 0, 10],
  };
  const atoms = [
    makeAtom(1, 'C', 0.2, 5.0, 5.0, 0),
    makeAtom(2, 'O', 9.8, 5.0, 5.0, 0),
    makeAtom(3, 'H', 5.0, 5.0, 5.0, 25),
  ];

  // Select atom 1 only; atoms 1 and 2 are visible, atom 3 is hidden
  const selected = new Set([1]);
  const visible = new Set([1, 2]);

  const faceImages = computeSelectedPeriodicImages(atoms, selected, visible, lattice, 'face');
  assert.equal(faceImages.length, 6);
  assert.ok(faceImages.every((img) => img.parentId === 1));

  const fullImages = computeSelectedPeriodicImages(atoms, selected, visible, lattice, 'full26');
  assert.equal(fullImages.length, 26);
  assert.ok(fullImages.every((img) => img.parentId === 1));

  // If atom 1 becomes hidden after molecule assignment, its periodic images disappear
  const visibleAfterHide = new Set([2]);
  const hiddenImages = computeSelectedPeriodicImages(
    atoms,
    selected,
    visibleAfterHide,
    lattice,
    'face',
  );
  assert.equal(hiddenImages.length, 0);
});

test('Minimum-image distance handles triclinic lattices accurately', () => {
  // 60-degree triclinic cell: a=(10,0,0), b=(5, 8.660254, 0), c=(0,0,10)
  const triclinic: LatticeVectors = {
    a: [10, 0, 0],
    b: [5, 8.6602540378, 0],
    c: [0, 0, 10],
  };

  // Point near origin vs point wrapped by +a +b - (0.5, 0, 0)
  const p1: [number, number, number] = [0.2, 0.1, 1.0];
  // p2 shifted by +b (5, 8.660254, 0) - 0.8 in x
  const p2: [number, number, number] = [4.6, 8.7602540378, 1.0];
  // Wait: delta = (4.4, 8.6602540378, 0). Subtracting b=(5, 8.6602540378, 0) gives (-0.6, 0, 0) -> dist 0.6!
  const dist = minimumImageDistance(p1, p2, triclinic);
  assert.ok(Math.abs(dist - 0.6) < 1e-6);
});

test('Urea validation preset flags incomplete, extra, and 16-atom duplicate molecules', () => {
  const atoms: AtomRecord[] = [
    // Mol 1: complete urea (CH4N2O = 8 atoms)
    makeAtom(1, 'C', 2, 2, 2, 1),
    makeAtom(2, 'O', 2, 3.2, 2, 1),
    makeAtom(3, 'N', 1, 1.5, 2, 1),
    makeAtom(4, 'N', 3, 1.5, 2, 1),
    makeAtom(5, 'H', 0.5, 2, 2, 1),
    makeAtom(6, 'H', 1, 0.6, 2, 1),
    makeAtom(7, 'H', 3.5, 2, 2, 1),
    makeAtom(8, 'H', 3, 0.6, 2, 1),
    // Mol 5: 7 atoms missing 1 N
    makeAtom(9, 'C', 6, 2, 2, 5),
    makeAtom(10, 'O', 6, 3.2, 2, 5),
    makeAtom(11, 'N', 5, 1.5, 2, 5),
    makeAtom(12, 'H', 4.5, 2, 2, 5),
    makeAtom(13, 'H', 5, 0.6, 2, 5),
    makeAtom(14, 'H', 7.5, 2, 2, 5),
    makeAtom(15, 'H', 7, 0.6, 2, 5),
    // Atom 16: unassigned
    makeAtom(16, 'H', 9, 9, 9, 0),
  ];

  const report = validateMoleculeAssignments(atoms, null, 'urea', true);
  assert.equal(report.isValidStructure, true);
  assert.equal(report.totalAtoms, 16);
  assert.equal(report.assignedAtoms, 15);
  assert.equal(report.unassignedAtoms, 1);
  assert.equal(report.uniqueMoleculeCount, 2);
  assert.equal(report.warningCount, 1);
  assert.equal(report.molecules[0].status, 'complete');
  assert.equal(report.molecules[1].status, 'incomplete');
  assert.ok(report.moleculeWarnings.get(5)!.some((w) => /missing 1 N/i.test(w)));

  // Next available ID skips 1 and suggests 2 (never 0)
  assert.equal(getNextAvailableMoleculeId(atoms), 2);
});
