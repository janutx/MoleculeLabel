import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isPointInBox,
  isPointInPolygon,
  mergeFenceSelection,
  selectAtomIdsInFence,
  simplifyLassoPoints,
} from './fenceSelection';

test('isPointInBox handles arbitrary drag directions', () => {
  assert.equal(isPointInBox(50, 50, { x: 10, y: 10 }, { x: 100, y: 100 }), true);
  assert.equal(isPointInBox(50, 50, { x: 100, y: 100 }, { x: 10, y: 10 }), true);
  assert.equal(isPointInBox(101, 50, { x: 10, y: 10 }, { x: 100, y: 100 }), false);
});

test('isPointInPolygon accurately classifies concave lasso regions', () => {
  // U-shaped concave polygon
  const uShape = [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 100 },
    { x: 70, y: 100 },
    { x: 70, y: 30 },
    { x: 30, y: 30 },
    { x: 30, y: 100 },
    { x: 0, y: 100 },
  ];
  // Inside left arm
  assert.equal(isPointInPolygon(15, 75, uShape), true);
  // Inside bottom bridge
  assert.equal(isPointInPolygon(50, 15, uShape), true);
  // Inside concave notch (outside polygon!)
  assert.equal(isPointInPolygon(50, 75, uShape), false);
});

test('selectAtomIdsInFence filters atoms in box and lasso and ignores tiny clicks', () => {
  const atoms = [
    { id: 1, x: 20, y: 20 },
    { id: 2, x: 50, y: 50 },
    { id: 3, x: 90, y: 90 },
    { id: 4, x: 150, y: 150 },
  ];

  // Tiny click below drag threshold returns no fence matches
  assert.deepEqual(
    selectAtomIdsInFence(atoms, {
      shape: 'box',
      start: { x: 20, y: 20 },
      end: { x: 21, y: 21 },
      points: [],
    }),
    [],
  );

  assert.deepEqual(
    selectAtomIdsInFence(atoms, {
      shape: 'box',
      start: { x: 10, y: 10 },
      end: { x: 100, y: 100 },
      points: [],
    }),
    [1, 2, 3],
  );

  assert.deepEqual(
    selectAtomIdsInFence(atoms, {
      shape: 'lasso',
      start: { x: 0, y: 0 },
      end: { x: 60, y: 60 },
      points: [
        { x: 0, y: 0 },
        { x: 75, y: 0 },
        { x: 75, y: 75 },
        { x: 0, y: 75 },
      ],
    }),
    [1, 2],
  );
});

test('simplifyLassoPoints deduplicates dense pointer points and mergeFenceSelection supports add/subtract/replace', () => {
  const raw = [
    { x: 0, y: 0 },
    { x: 1, y: 1 },
    { x: 2, y: 2 },
    { x: 10, y: 0 },
    { x: 10, y: 10 },
  ];
  assert.deepEqual(simplifyLassoPoints(raw, 4), [
    { x: 0, y: 0 },
    { x: 10, y: 0 },
    { x: 10, y: 10 },
  ]);

  const initial = new Set([1, 2, 3]);
  assert.deepEqual(
    Array.from(mergeFenceSelection(initial, [3, 4, 5], 'add')).sort(),
    [1, 2, 3, 4, 5],
  );
  assert.deepEqual(
    Array.from(mergeFenceSelection(initial, [2, 3, 9], 'subtract')).sort(),
    [1],
  );
  assert.deepEqual(
    Array.from(mergeFenceSelection(initial, [8, 9], 'replace')).sort(),
    [8, 9],
  );
});
