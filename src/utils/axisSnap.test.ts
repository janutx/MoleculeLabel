import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeSnappedCameraOffset,
  findNearestCardinalAxis,
} from './axisSnap';

test('findNearestCardinalAxis detects all 6 cardinal axes within threshold and ignores oblique angles', () => {
  assert.equal(findNearestCardinalAxis([10, 0.5, -0.4])?.axis, '+X');
  assert.equal(findNearestCardinalAxis([-10, -0.3, 0.5])?.axis, '-X');
  assert.equal(findNearestCardinalAxis([0.3, 10, -0.5])?.axis, '+Y');
  assert.equal(findNearestCardinalAxis([-0.4, -10, 0.3])?.axis, '-Y');
  assert.equal(findNearestCardinalAxis([0.5, -0.4, 10])?.axis, '+Z');
  assert.equal(findNearestCardinalAxis([-0.4, 0.3, -10])?.axis, '-Z');

  // Isometric view (~42+ deg from axes) should not snap
  assert.equal(findNearestCardinalAxis([0.65, 0.45, 0.72]), null);
  // 6 deg and 11 deg off +Z exceed tighter 5 deg threshold
  const rad6 = (6 * Math.PI) / 180;
  assert.equal(
    findNearestCardinalAxis([Math.sin(rad6), 0, Math.cos(rad6)]),
    null,
  );
  const rad11 = (11 * Math.PI) / 180;
  assert.equal(
    findNearestCardinalAxis([Math.sin(rad11), 0, Math.cos(rad11)]),
    null,
  );
  // 4 deg off +Z snaps cleanly
  const rad4 = (4 * Math.PI) / 180;
  const nearZ = findNearestCardinalAxis([Math.sin(rad4), 0, Math.cos(rad4)]);
  assert.equal(nearZ?.axis, '+Z');
  assert.ok(nearZ && Math.abs(nearZ.angleDeg - 4) < 0.01);
});

test('computeSnappedCameraOffset produces exact orthogonal vectors and upright +Y/-Y azimuth lock', () => {
  assert.deepEqual(computeSnappedCameraOffset('+X', 40), [40, 0, 0]);
  assert.deepEqual(computeSnappedCameraOffset('-Z', 35), [0, 0, -35]);
  const plusY = computeSnappedCameraOffset('+Y', 50);
  assert.equal(plusY[0], 0);
  assert.equal(plusY[1], 50);
  assert.ok(plusY[2] > 0 && plusY[2] < 0.001);
  const minusY = computeSnappedCameraOffset('-Y', 50);
  assert.equal(minusY[0], 0);
  assert.equal(minusY[1], -50);
  assert.ok(minusY[2] > 0 && minusY[2] < 0.001);
});
