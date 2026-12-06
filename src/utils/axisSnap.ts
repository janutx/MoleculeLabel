export type CardinalAxisId = '+X' | '-X' | '+Y' | '-Y' | '+Z' | '-Z';

export const DEFAULT_AXIS_SNAP_THRESHOLD_DEG = 5;

export interface CardinalAxisSpec {
  id: CardinalAxisId;
  direction: [number, number, number];
}

export const CARDINAL_AXES: readonly CardinalAxisSpec[] = [
  { id: '+X', direction: [1, 0, 0] },
  { id: '-X', direction: [-1, 0, 0] },
  { id: '+Y', direction: [0, 1, 0] },
  { id: '-Y', direction: [0, -1, 0] },
  { id: '+Z', direction: [0, 0, 1] },
  { id: '-Z', direction: [0, 0, -1] },
];

export interface AxisSnapMatch {
  axis: CardinalAxisId;
  direction: [number, number, number];
  angleDeg: number;
}

export function findNearestCardinalAxis(
  offset: readonly [number, number, number],
  thresholdDeg: number = DEFAULT_AXIS_SNAP_THRESHOLD_DEG,
): AxisSnapMatch | null {
  const len = Math.hypot(offset[0], offset[1], offset[2]);
  if (len < 1e-8) return null;

  const nx = offset[0] / len;
  const ny = offset[1] / len;
  const nz = offset[2] / len;

  let bestAxis: CardinalAxisSpec | null = null;
  let bestDot = -Infinity;

  for (let i = 0; i < CARDINAL_AXES.length; i++) {
    const candidate = CARDINAL_AXES[i];
    const dot =
      nx * candidate.direction[0] +
      ny * candidate.direction[1] +
      nz * candidate.direction[2];
    if (dot > bestDot) {
      bestDot = dot;
      bestAxis = candidate;
    }
  }

  if (!bestAxis) return null;
  const clampedDot = Math.max(-1, Math.min(1, bestDot));
  const angleDeg = (Math.acos(clampedDot) * 180) / Math.PI;
  if (angleDeg > thresholdDeg) return null;

  return {
    axis: bestAxis.id,
    direction: bestAxis.direction,
    angleDeg,
  };
}

/**
 * Computes the camera offset vector from `controls.target` for a cardinal axis view.
 * For +Y and -Y poles, a 1e-5 +Z bias locks OrbitControls azimuth theta=0 so the
 * top/bottom square box stays strictly upright (horizontal/vertical edges).
 */
export function computeSnappedCameraOffset(
  axis: CardinalAxisId,
  distance: number,
): [number, number, number] {
  const d = Math.max(distance, 1e-3);
  switch (axis) {
    case '+X':
      return [d, 0, 0];
    case '-X':
      return [-d, 0, 0];
    case '+Z':
      return [0, 0, d];
    case '-Z':
      return [0, 0, -d];
    case '+Y':
      return [0, d, d * 1e-5];
    case '-Y':
      return [0, -d, d * 1e-5];
  }
}
