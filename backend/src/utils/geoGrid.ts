/**
 * RunWars Geographic Grid & Territory System
 *
 * Deterministic, geospatial cell grid with anti-cheat validation.
 * Resolution: ~220m x ~200m per territory zone (approximate city block scale).
 */

export const LAT_STEP = 0.002;  // ~222 meters
export const LNG_STEP = 0.0025; // ~200-240 meters (varies by latitude)

export interface GridCell {
  cellId: string;
  center: { latitude: number; longitude: number };
  boundary: { latitude: number; longitude: number }[];
}

export interface Coordinate {
  latitude: number;
  longitude: number;
  timestamp?: number;
}

/**
 * Maps any latitude/longitude coordinate to a deterministic cell ID
 */
export function latLngToCellId(lat: number, lng: number): string {
  const latIndex = Math.floor(lat / LAT_STEP);
  const lngIndex = Math.floor(lng / LNG_STEP);
  return `rw_${latIndex}_${lngIndex}`;
}

/**
 * Computes the boundary polygon and center point for a given cell ID
 */
export function getCellDetails(cellId: string): GridCell | null {
  const parts = cellId.split('_');
  if (parts.length !== 3 || parts[0] !== 'rw') return null;

  const latIndex = parseInt(parts[1], 10);
  const lngIndex = parseInt(parts[2], 10);

  if (isNaN(latIndex) || isNaN(lngIndex)) return null;

  const minLat = Number((latIndex * LAT_STEP).toFixed(6));
  const maxLat = Number(((latIndex + 1) * LAT_STEP).toFixed(6));
  const minLng = Number((lngIndex * LNG_STEP).toFixed(6));
  const maxLng = Number(((lngIndex + 1) * LNG_STEP).toFixed(6));

  const center = {
    latitude: Number(((minLat + maxLat) / 2).toFixed(6)),
    longitude: Number(((minLng + maxLng) / 2).toFixed(6)),
  };

  // 4 corners of the territory cell
  const boundary = [
    { latitude: minLat, longitude: minLng },
    { latitude: maxLat, longitude: minLng },
    { latitude: maxLat, longitude: maxLng },
    { latitude: minLat, longitude: maxLng },
  ];

  return { cellId, center, boundary };
}

/**
 * Extract distinct territory cells traversed by a runner's GPS route.
 * Filters out stationary jitter and validates point sequences.
 */
export function extractTraversedCells(coordinates: Coordinate[]): string[] {
  if (!Array.isArray(coordinates) || coordinates.length < 2) return [];

  const cellHits = new Map<string, number>();

  for (const pt of coordinates) {
    if (typeof pt.latitude !== 'number' || typeof pt.longitude !== 'number') continue;
    const cellId = latLngToCellId(pt.latitude, pt.longitude);
    cellHits.set(cellId, (cellHits.get(cellId) || 0) + 1);
  }

  // A runner qualifies to claim a cell if they record at least 2 GPS fixes within it
  // (or if total points are sparse, at least 1 fix for non-jitter routes)
  const qualifiedCells: string[] = [];
  for (const [cellId, count] of cellHits.entries()) {
    if (count >= (coordinates.length > 10 ? 2 : 1)) {
      qualifiedCells.push(cellId);
    }
  }

  return qualifiedCells;
}

export const MIN_TERRITORY_RUN_DISTANCE_KM = 0.01; // 10 meters minimum qualifying run
export const MIN_TERRITORY_RUN_DURATION_SEC = 10; // 10 seconds minimum duration

/**
 * Computes WGS84 local meters-per-degree conversion factors at a reference latitude.
 */
function metersPerDegree(latDeg: number): { mPerLat: number; mPerLng: number } {
  const rad = (latDeg * Math.PI) / 180;
  const mPerLat = 111132.92 - 559.82 * Math.cos(2 * rad) + 1.175 * Math.cos(4 * rad);
  const mPerLng = 111412.84 * Math.cos(rad) - 93.5 * Math.cos(3 * rad);
  return { mPerLat, mPerLng };
}

/**
 * Computes Andrew's monotone chain convex hull on local 2D meter coordinates.
 */
function computeConvexHull2D(pts: { x: number; y: number }[]): { x: number; y: number }[] {
  if (pts.length <= 2) return pts;
  const sorted = [...pts].sort((a, b) => (a.x !== b.x ? a.x - b.x : a.y - b.y));
  const cross = (o: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }) =>
    (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

  const lower: { x: number; y: number }[] = [];
  for (const p of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) {
      lower.pop();
    }
    lower.push(p);
  }
  const upper: { x: number; y: number }[] = [];
  for (let i = sorted.length - 1; i >= 0; i--) {
    const p = sorted[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) {
      upper.pop();
    }
    upper.push(p);
  }
  lower.pop();
  upper.pop();
  return lower.concat(upper);
}

/**
 * Builds a proportional, smooth geographical territory polygon strictly around a runner's
 * genuine GPS route coordinates. Buffer radius scales proportionally with valid running
 * distance so short qualifying runs produce small territories and longer runs produce larger ones.
 */
export function buildProportionalRouteTerritory(
  coordinates: Coordinate[],
  distanceKm: number,
  userId?: string
): GridCell | null {
  const validPts = (Array.isArray(coordinates) ? coordinates : []).filter(
    (p) =>
      p &&
      typeof p.latitude === 'number' &&
      typeof p.longitude === 'number' &&
      Number.isFinite(p.latitude) &&
      Number.isFinite(p.longitude)
  );
  if (validPts.length < 3) return null;

  const refLat = validPts.reduce((acc, p) => acc + p.latitude, 0) / validPts.length;
  const refLng = validPts.reduce((acc, p) => acc + p.longitude, 0) / validPts.length;
  const { mPerLat, mPerLng } = metersPerDegree(refLat);

  // Proportional buffer radius in meters: scales smoothly from ~10m for micro-runs up to ~110m for longer runs
  const safeDist = Math.max(MIN_TERRITORY_RUN_DISTANCE_KM, Number.isFinite(distanceKm) ? distanceKm : 0);
  const bufferMeters = Math.min(110, Math.max(9.5, 6.5 + safeDist * 135));

  const localPts = validPts.map((p) => ({
    x: (p.longitude - refLng) * mPerLng,
    y: (p.latitude - refLat) * mPerLat,
  }));

  const hull = computeConvexHull2D(localPts);
  const perimeterBase = hull.length >= 3 ? hull : localPts;

  // Sample 14 directional rays around the route geometry and find furthest point + proportional buffer,
  // ensuring every polygon follows the real GPS route shape with an irregular smooth organic contour.
  const cx = perimeterBase.reduce((s, p) => s + p.x, 0) / perimeterBase.length;
  const cy = perimeterBase.reduce((s, p) => s + p.y, 0) / perimeterBase.length;

  const numSectors = 14;
  const boundary: { latitude: number; longitude: number }[] = [];

  for (let i = 0; i < numSectors; i++) {
    const theta = (2 * Math.PI * i) / numSectors;
    const ux = Math.cos(theta);
    const uy = Math.sin(theta);

    // Distance along this direction to the furthest genuine recorded GPS point
    let maxProj = 0;
    for (const p of localPts) {
      const dx = p.x - cx;
      const dy = p.y - cy;
      const proj = dx * ux + dy * uy;
      if (proj > maxProj) {
        maxProj = proj;
      }
    }

    // Natural subtle contour modulation anchored deterministically to route direction + index
    const wobble = 1 + 0.08 * Math.sin(i * 2.1 + refLat * 100);
    const radialMeters = maxProj + bufferMeters * wobble;

    const px = cx + ux * radialMeters;
    const py = cy + uy * radialMeters;

    boundary.push({
      latitude: Number((refLat + py / mPerLat).toFixed(7)),
      longitude: Number((refLng + px / mPerLng).toFixed(7)),
    });
  }

  const center = {
    latitude: Number((boundary.reduce((s, p) => s + p.latitude, 0) / boundary.length).toFixed(7)),
    longitude: Number((boundary.reduce((s, p) => s + p.longitude, 0) / boundary.length).toFixed(7)),
  };

  const latIndex = Math.floor(center.latitude / LAT_STEP);
  const lngIndex = Math.floor(center.longitude / LNG_STEP);
  const baseCellId = `rw_${latIndex}_${lngIndex}`;
  const cellId = userId ? `${baseCellId}_u_${userId}` : baseCellId;

  return { cellId, center, boundary };
}

/**
 * Anti-cheat validation: ensures workout data reflects genuine human movement.
 * Supports genuine short outdoor runs/walks (>= 0.01 km) while rejecting 0 km runs,
 * sparse jitter, and motor vehicle speeds.
 */
export function validateRunForTerritory(activity: {
  distanceKm: number;
  durationSeconds: number;
  routeCoordinates?: Coordinate[];
}): { isValid: boolean; reason?: string } {
  const { distanceKm, durationSeconds, routeCoordinates } = activity;

  if (typeof distanceKm !== 'number' || !Number.isFinite(distanceKm) || distanceKm < MIN_TERRITORY_RUN_DISTANCE_KM) {
    return {
      isValid: false,
      reason: `Run must be at least ${MIN_TERRITORY_RUN_DISTANCE_KM} km (10 m) to qualify for territory capture.`,
    };
  }

  if (typeof durationSeconds !== 'number' || !Number.isFinite(durationSeconds) || durationSeconds < MIN_TERRITORY_RUN_DURATION_SEC) {
    return {
      isValid: false,
      reason: `Run duration must be at least ${MIN_TERRITORY_RUN_DURATION_SEC}s for territory verification.`,
    };
  }

  // Speed in km/h: distance / (duration / 3600)
  const speedKmh = distanceKm / (durationSeconds / 3600);
  if (speedKmh > 30) {
    // 30 km/h is faster than sprint speed over distance; likely car/bike
    return {
      isValid: false,
      reason: `Average speed (${speedKmh.toFixed(1)} km/h) exceeds running threshold. Anti-cheat triggered.`,
    };
  }

  if (speedKmh < 0.5) {
    return { isValid: false, reason: 'Pace is too slow to qualify as an active running/walking session.' };
  }

  if (!routeCoordinates || routeCoordinates.length < 4) {
    return { isValid: false, reason: 'Insufficient GPS route fixes to verify territory boundaries.' };
  }

  return { isValid: true };
}
