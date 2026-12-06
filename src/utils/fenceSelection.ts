export type FenceShape = 'box' | 'lasso';
export type InteractionMode = 'orbit' | 'box' | 'lasso';
export type FenceOperation = 'add' | 'subtract' | 'replace';

export interface ScreenPoint {
  x: number;
  y: number;
}

export interface ProjectedAtomPoint {
  id: number;
  x: number;
  y: number;
}

export interface FenceGeometry {
  shape: FenceShape;
  start: ScreenPoint;
  end: ScreenPoint;
  points: ScreenPoint[];
}

export function isPointInBox(
  px: number,
  py: number,
  start: ScreenPoint,
  end: ScreenPoint,
): boolean {
  const minX = Math.min(start.x, end.x);
  const maxX = Math.max(start.x, end.x);
  const minY = Math.min(start.y, end.y);
  const maxY = Math.max(start.y, end.y);
  return px >= minX && px <= maxX && py >= minY && py <= maxY;
}

export function isPointInPolygon(
  px: number,
  py: number,
  polygon: ScreenPoint[],
): boolean {
  const n = polygon.length;
  if (n < 3) return false;

  let inside = false;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = polygon[i].x;
    const yi = polygon[i].y;
    const xj = polygon[j].x;
    const yj = polygon[j].y;

    const intersect =
      yi > py !== yj > py &&
      px < ((xj - xi) * (py - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function simplifyLassoPoints(
  points: ScreenPoint[],
  minDistancePx = 4,
): ScreenPoint[] {
  if (points.length <= 1) return points.slice();
  const out: ScreenPoint[] = [points[0]];
  const minDistSq = minDistancePx * minDistancePx;

  for (let i = 1; i < points.length; i++) {
    const prev = out[out.length - 1];
    const curr = points[i];
    const dx = curr.x - prev.x;
    const dy = curr.y - prev.y;
    if (dx * dx + dy * dy >= minDistSq) {
      out.push(curr);
    }
  }
  return out;
}

export function hasFenceArea(
  fence: FenceGeometry,
  minDragPx = 6,
): boolean {
  if (fence.shape === 'box') {
    const w = Math.abs(fence.end.x - fence.start.x);
    const h = Math.abs(fence.end.y - fence.start.y);
    return Math.hypot(w, h) >= minDragPx;
  }
  if (fence.points.length < 3) return false;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < fence.points.length; i++) {
    const p = fence.points[i];
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  return Math.hypot(maxX - minX, maxY - minY) >= minDragPx;
}

export function selectAtomIdsInFence(
  projectedAtoms: ProjectedAtomPoint[],
  fence: FenceGeometry,
): number[] {
  if (!hasFenceArea(fence)) return [];

  const matched: number[] = [];
  if (fence.shape === 'box') {
    const minX = Math.min(fence.start.x, fence.end.x);
    const maxX = Math.max(fence.start.x, fence.end.x);
    const minY = Math.min(fence.start.y, fence.end.y);
    const maxY = Math.max(fence.start.y, fence.end.y);
    for (let i = 0; i < projectedAtoms.length; i++) {
      const a = projectedAtoms[i];
      if (a.x >= minX && a.x <= maxX && a.y >= minY && a.y <= maxY) {
        matched.push(a.id);
      }
    }
    return matched;
  }

  // Pre-compute polygon bounding box for fast rejection before ray-casting
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < fence.points.length; i++) {
    const p = fence.points[i];
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }

  for (let i = 0; i < projectedAtoms.length; i++) {
    const a = projectedAtoms[i];
    if (a.x < minX || a.x > maxX || a.y < minY || a.y > maxY) continue;
    if (isPointInPolygon(a.x, a.y, fence.points)) {
      matched.push(a.id);
    }
  }
  return matched;
}

export function mergeFenceSelection(
  currentSelection: Set<number>,
  fencedIds: number[],
  operation: FenceOperation,
): Set<number> {
  if (operation === 'replace') {
    return new Set(fencedIds);
  }
  const next = new Set(currentSelection);
  if (operation === 'add') {
    for (let i = 0; i < fencedIds.length; i++) {
      next.add(fencedIds[i]);
    }
  } else {
    for (let i = 0; i < fencedIds.length; i++) {
      next.delete(fencedIds[i]);
    }
  }
  return next;
}
