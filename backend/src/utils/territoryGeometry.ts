import polygonClipping, { MultiPolygon, Pair, Polygon, Ring } from 'polygon-clipping';

export interface LatLng {
  latitude: number;
  longitude: number;
}

export interface GeoJsonMultiPolygon {
  type: 'MultiPolygon';
  coordinates: MultiPolygon;
}

export interface TerritoryMetrics {
  geometry: GeoJsonMultiPolygon;
  boundary: LatLng[];
  polygons: LatLng[][];
  center: LatLng;
  areaKm2: number;
  polygonsCount: number;
}

export interface TerritoryAreaRankInput {
  userId: string;
  areaKm2: number;
  name?: string;
  dominanceScore?: number;
  territoriesCount?: number;
}

// 1e-6 km² = 1 m² — filters sub-meter floating-point sliver artifacts from boolean clipping
export const MIN_TERRITORY_AREA_KM2 = 1e-6;
// Consistent underlying stored numeric precision (1 m² resolution in km²), never display-string rounding
export const TERRITORY_AREA_COMPARISON_DECIMALS = 6;

export function normalizeComparableAreaKm2(areaKm2: unknown): number {
  if (typeof areaKm2 !== 'number' || !Number.isFinite(areaKm2) || areaKm2 <= 0) {
    return 0;
  }
  return Number(areaKm2.toFixed(TERRITORY_AREA_COMPARISON_DECIMALS));
}

/**
 * Ranks eligible users strictly descending by underlying captured territory area (km²),
 * assigning competition ranks (1, 2, 2, 4) for equal underlying numeric areas.
 * By default omits zero-area entries (used for map marker ranks); pass `includeZeroArea: true`
 * to rank every eligible user including zero-territory users at the bottom.
 */
export function rankTerritoryOwnersByArea<T extends TerritoryAreaRankInput>(
  entries: T[],
  options: { includeZeroArea?: boolean } = {}
): Array<T & { rank: number; areaKm2: number }> {
  const { includeZeroArea = false } = options;
  const aggregated = new Map<string, { item: T; rawAreaKm2: number }>();

  for (const entry of entries) {
    if (!entry || !entry.userId) continue;
    const uid = String(entry.userId);
    const rawArea =
      typeof entry.areaKm2 === 'number' && Number.isFinite(entry.areaKm2) && entry.areaKm2 > 0
        ? entry.areaKm2
        : 0;

    const existing = aggregated.get(uid);
    if (!existing) {
      aggregated.set(uid, { item: { ...entry, userId: uid }, rawAreaKm2: rawArea });
    } else {
      aggregated.set(uid, {
        item: { ...existing.item, ...entry, userId: uid },
        rawAreaKm2: existing.rawAreaKm2 + rawArea,
      });
    }
  }

  const normalizedEntries: Array<T & { areaKm2: number }> = [];
  for (const { item, rawAreaKm2 } of aggregated.values()) {
    const normalized = normalizeComparableAreaKm2(rawAreaKm2);
    const comparableArea = normalized < MIN_TERRITORY_AREA_KM2 ? 0 : normalized;
    if (!includeZeroArea && comparableArea <= 0) {
      continue;
    }
    normalizedEntries.push({
      ...item,
      areaKm2: comparableArea,
    });
  }

  const sorted = normalizedEntries.sort((a, b) => {
    if (b.areaKm2 !== a.areaKm2) {
      return b.areaKm2 - a.areaKm2;
    }
    const nameDiff = String(a.name || '').localeCompare(String(b.name || ''), undefined, {
      sensitivity: 'base',
    });
    if (nameDiff !== 0) return nameDiff;
    return a.userId.localeCompare(b.userId);
  });

  let prevArea: number | null = null;
  let currentRank = 0;

  return sorted.map((entry, index) => {
    if (prevArea === null || entry.areaKm2 < prevArea) {
      currentRank = index + 1;
      prevArea = entry.areaKm2;
    }
    return {
      ...entry,
      rank: currentRank,
    };
  });
}

function roundCoord(n: number): number {
  return Number(n.toFixed(7));
}

function pairsAlmostEqual(a: Pair, b: Pair, eps = 1e-8): boolean {
  return Math.abs(a[0] - b[0]) < eps && Math.abs(a[1] - b[1]) < eps;
}

/**
 * Converts a sequence of { latitude, longitude } points into a closed [lng, lat] Ring
 * suitable for GeoJSON and polygon-clipping. Returns null if fewer than 3 unique points exist.
 */
export function latLngPointsToClosedRing(points: LatLng[]): Ring | null {
  if (!Array.isArray(points) || points.length < 3) return null;

  const deduped: Pair[] = [];
  for (const pt of points) {
    if (
      !pt ||
      typeof pt.latitude !== 'number' ||
      typeof pt.longitude !== 'number' ||
      !Number.isFinite(pt.latitude) ||
      !Number.isFinite(pt.longitude)
    ) {
      continue;
    }
    const pair: Pair = [roundCoord(pt.longitude), roundCoord(pt.latitude)];
    if (deduped.length === 0 || !pairsAlmostEqual(deduped[deduped.length - 1], pair)) {
      deduped.push(pair);
    }
  }

  if (deduped.length >= 2 && pairsAlmostEqual(deduped[0], deduped[deduped.length - 1])) {
    deduped.pop();
  }

  if (deduped.length < 3) return null;
  deduped.push([deduped[0][0], deduped[0][1]]);
  return deduped;
}

/**
 * Normalizes an arbitrary raw GeoJSON/clipping ring ([lng, lat][]) into a valid closed Ring.
 */
function normalizeRawRing(rawRing: any): Ring | null {
  if (!Array.isArray(rawRing) || rawRing.length < 3) return null;

  const deduped: Pair[] = [];
  for (const pt of rawRing) {
    if (!Array.isArray(pt) || pt.length < 2) continue;
    const lng = Number(pt[0]);
    const lat = Number(pt[1]);
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) continue;

    const pair: Pair = [roundCoord(lng), roundCoord(lat)];
    if (deduped.length === 0 || !pairsAlmostEqual(deduped[deduped.length - 1], pair)) {
      deduped.push(pair);
    }
  }

  if (deduped.length >= 2 && pairsAlmostEqual(deduped[0], deduped[deduped.length - 1])) {
    deduped.pop();
  }

  if (deduped.length < 3) return null;
  deduped.push([deduped[0][0], deduped[0][1]]);
  return deduped;
}

/**
 * Converts a closed [lng, lat] Ring into an open { latitude, longitude }[] array for clients.
 */
export function ringToLatLngPoints(ring: Ring): LatLng[] {
  if (!Array.isArray(ring) || ring.length < 3) return [];
  const lastIdx =
    ring.length > 1 && pairsAlmostEqual(ring[0], ring[ring.length - 1])
      ? ring.length - 1
      : ring.length;

  const out: LatLng[] = [];
  for (let i = 0; i < lastIdx; i++) {
    const pair = ring[i];
    if (Array.isArray(pair) && Number.isFinite(pair[0]) && Number.isFinite(pair[1])) {
      out.push({ latitude: pair[1], longitude: pair[0] });
    }
  }
  return out;
}

/**
 * Computes genuine geodesic ring area in km² using local WGS84 planar shoelace projection.
 */
export function calculateRingAreaKm2(ring: Ring): number {
  const open = ringToLatLngPoints(ring);
  if (open.length < 3) return 0;

  const lat0Deg = open.reduce((acc, p) => acc + p.latitude, 0) / open.length;
  const lng0Deg = open.reduce((acc, p) => acc + p.longitude, 0) / open.length;
  const lat0Rad = (lat0Deg * Math.PI) / 180;

  const metersPerDegLat =
    111132.92 - 559.82 * Math.cos(2 * lat0Rad) + 1.175 * Math.cos(4 * lat0Rad);
  const metersPerDegLng = Math.max(
    1,
    111412.84 * Math.cos(lat0Rad) - 93.5 * Math.cos(3 * lat0Rad)
  );

  const pts = open.map((p) => ({
    x: (p.longitude - lng0Deg) * metersPerDegLng,
    y: (p.latitude - lat0Deg) * metersPerDegLat,
  }));

  let doubleAreaM2 = 0;
  for (let i = 0; i < pts.length; i++) {
    const cur = pts[i];
    const next = pts[(i + 1) % pts.length];
    doubleAreaM2 += cur.x * next.y - next.x * cur.y;
  }

  const areaKm2 = Math.abs(doubleAreaM2) / 2_000_000;
  return Number.isFinite(areaKm2) && areaKm2 > 0 ? areaKm2 : 0;
}

/**
 * Computes exact polygon area in km² (outer ring minus any interior holes).
 */
export function calculateSinglePolygonAreaKm2(polygon: Polygon): number {
  if (!Array.isArray(polygon) || polygon.length === 0) return 0;
  const outerArea = calculateRingAreaKm2(polygon[0]);
  let holesArea = 0;
  for (let i = 1; i < polygon.length; i++) {
    holesArea += calculateRingAreaKm2(polygon[i]);
  }
  return Math.max(0, outerArea - holesArea);
}

/**
 * Computes total cumulative area in km² across all disconnected islands in a MultiPolygon.
 */
export function calculateMultiPolygonAreaKm2(multiPoly: MultiPolygon): number {
  if (!Array.isArray(multiPoly) || multiPoly.length === 0) return 0;
  let total = 0;
  for (const poly of multiPoly) {
    total += calculateSinglePolygonAreaKm2(poly);
  }
  return Number.isFinite(total) && total > 0 ? total : 0;
}

/**
 * Strips degenerate rings and sub-square-meter boolean slivers from a MultiPolygon.
 */
export function sanitizeMultiPolygon(multiPoly: MultiPolygon): MultiPolygon {
  if (!Array.isArray(multiPoly)) return [];

  const cleaned: MultiPolygon = [];
  for (const rawPoly of multiPoly) {
    if (!Array.isArray(rawPoly) || rawPoly.length === 0) continue;
    const outer = normalizeRawRing(rawPoly[0]);
    if (!outer) continue;
    if (calculateRingAreaKm2(outer) < MIN_TERRITORY_AREA_KM2) continue;

    const polyRings: Polygon = [outer];
    for (let i = 1; i < rawPoly.length; i++) {
      const hole = normalizeRawRing(rawPoly[i]);
      if (hole && calculateRingAreaKm2(hole) >= MIN_TERRITORY_AREA_KM2) {
        polyRings.push(hole);
      }
    }

    if (calculateSinglePolygonAreaKm2(polyRings) >= MIN_TERRITORY_AREA_KM2) {
      cleaned.push(polyRings);
    }
  }

  return cleaned;
}

/**
 * Extracts a normalized MultiPolygon from either new GeoJSON `geometry` or legacy `boundary` fields.
 */
export function extractMultiPolygonFromRecord(record: any): MultiPolygon {
  if (!record || typeof record !== 'object') return [];

  const geom = record.geometry;
  if (geom && geom.type === 'MultiPolygon' && Array.isArray(geom.coordinates)) {
    const parsed = sanitizeMultiPolygon(geom.coordinates);
    if (parsed.length > 0) return parsed;
  } else if (geom && geom.type === 'Polygon' && Array.isArray(geom.coordinates)) {
    const parsed = sanitizeMultiPolygon([geom.coordinates]);
    if (parsed.length > 0) return parsed;
  }

  if (Array.isArray(record.polygons) && record.polygons.length > 0) {
    const fromPolygons: MultiPolygon = [];
    for (const p of record.polygons) {
      if (Array.isArray(p)) {
        const ring = latLngPointsToClosedRing(p);
        if (ring) fromPolygons.push([ring]);
      }
    }
    const sanitized = sanitizeMultiPolygon(fromPolygons);
    if (sanitized.length > 0) return sanitized;
  }

  const rawBoundary = record.boundary;
  if (Array.isArray(rawBoundary) && rawBoundary.length >= 3) {
    const ring = latLngPointsToClosedRing(rawBoundary);
    if (ring) {
      return sanitizeMultiPolygon([[ring]]);
    }
  } else if (
    rawBoundary &&
    rawBoundary.type === 'Polygon' &&
    Array.isArray(rawBoundary.coordinates)
  ) {
    return sanitizeMultiPolygon([rawBoundary.coordinates]);
  } else if (
    rawBoundary &&
    rawBoundary.type === 'MultiPolygon' &&
    Array.isArray(rawBoundary.coordinates)
  ) {
    return sanitizeMultiPolygon(rawBoundary.coordinates);
  }

  return [];
}

export function multiPolygonFromLatLngBoundary(boundary: LatLng[]): MultiPolygon {
  const ring = latLngPointsToClosedRing(boundary);
  if (!ring) return [];
  return sanitizeMultiPolygon([[ring]]);
}

interface BBox {
  minLng: number;
  minLat: number;
  maxLng: number;
  maxLat: number;
}

function getMultiPolygonBBox(multiPoly: MultiPolygon): BBox | null {
  let minLng = Infinity;
  let minLat = Infinity;
  let maxLng = -Infinity;
  let maxLat = -Infinity;
  let count = 0;

  for (const poly of multiPoly) {
    for (const ring of poly) {
      for (const pair of ring) {
        if (!Array.isArray(pair) || pair.length < 2) continue;
        if (pair[0] < minLng) minLng = pair[0];
        if (pair[0] > maxLng) maxLng = pair[0];
        if (pair[1] < minLat) minLat = pair[1];
        if (pair[1] > maxLat) maxLat = pair[1];
        count++;
      }
    }
  }

  if (count === 0) return null;
  return { minLng, minLat, maxLng, maxLat };
}

export function multiPolygonIntersectsViewport(
  multiPoly: MultiPolygon,
  bounds: { minLat: number; maxLat: number; minLng: number; maxLng: number }
): boolean {
  const bbox = getMultiPolygonBBox(multiPoly);
  if (!bbox) return false;
  return !(
    bbox.maxLat < bounds.minLat ||
    bbox.minLat > bounds.maxLat ||
    bbox.maxLng < bounds.minLng ||
    bbox.minLng > bounds.maxLng
  );
}

function bboxesOverlap(a: BBox | null, b: BBox | null): boolean {
  if (!a || !b) return false;
  return !(a.maxLng < b.minLng || b.maxLng < a.minLng || a.maxLat < b.minLat || b.maxLat < a.minLat);
}

/**
 * Merges two or more MultiPolygons cleanly (connecting overlapping/touching regions and
 * maintaining disconnected areas as distinct polygon parts within one MultiPolygon).
 */
export function unionMultiPolygons(geoms: MultiPolygon[]): MultiPolygon {
  const nonEmpty = geoms.map(sanitizeMultiPolygon).filter((g) => g.length > 0);
  if (nonEmpty.length === 0) return [];
  if (nonEmpty.length === 1) return nonEmpty[0];

  try {
    const [first, ...rest] = nonEmpty;
    const merged = polygonClipping.union(first, ...rest);
    return sanitizeMultiPolygon(merged);
  } catch (err) {
    console.warn('[territoryGeometry.unionMultiPolygons Fallback]', err);
    return sanitizeMultiPolygon(nonEmpty.flat());
  }
}

/**
 * Computes the geometric intersection area in km² between two MultiPolygons.
 */
export function intersectAreaKm2(a: MultiPolygon, b: MultiPolygon): number {
  const cleanA = sanitizeMultiPolygon(a);
  const cleanB = sanitizeMultiPolygon(b);
  if (cleanA.length === 0 || cleanB.length === 0) return 0;

  if (!bboxesOverlap(getMultiPolygonBBox(cleanA), getMultiPolygonBBox(cleanB))) {
    return 0;
  }

  try {
    const inter = polygonClipping.intersection(cleanA, cleanB);
    const cleaned = sanitizeMultiPolygon(inter);
    return calculateMultiPolygonAreaKm2(cleaned);
  } catch (err) {
    console.warn('[territoryGeometry.intersectAreaKm2 Error]', err);
    return 0;
  }
}

/**
 * Subtracts clipping geometries (e.g. a rival's newly captured polygon) from subject geometry.
 */
export function differenceMultiPolygons(
  subject: MultiPolygon,
  clipping: MultiPolygon[]
): MultiPolygon {
  const cleanSubject = sanitizeMultiPolygon(subject);
  if (cleanSubject.length === 0) return [];

  const subjectBox = getMultiPolygonBBox(cleanSubject);
  const relevantClips = clipping
    .map(sanitizeMultiPolygon)
    .filter((c) => c.length > 0 && bboxesOverlap(subjectBox, getMultiPolygonBBox(c)));

  if (relevantClips.length === 0) return cleanSubject;

  try {
    const remaining = polygonClipping.difference(cleanSubject, ...relevantClips);
    return sanitizeMultiPolygon(remaining);
  } catch (err) {
    console.warn('[territoryGeometry.differenceMultiPolygons Fallback]', err);
    return cleanSubject;
  }
}

function isPointInRing(lng: number, lat: number, ring: Ring): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    const intersects = yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi + 0.0) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

function isPointInPolygon(lng: number, lat: number, poly: Polygon): boolean {
  if (poly.length === 0 || !isPointInRing(lng, lat, poly[0])) return false;
  for (let i = 1; i < poly.length; i++) {
    if (isPointInRing(lng, lat, poly[i])) return false;
  }
  return true;
}

function computePolygonAnchor(poly: Polygon): LatLng {
  const outer = ringToLatLngPoints(poly[0]);
  if (outer.length === 0) {
    return { latitude: 28.6139, longitude: 77.209 };
  }

  const centroid = {
    latitude: roundCoord(outer.reduce((s, p) => s + p.latitude, 0) / outer.length),
    longitude: roundCoord(outer.reduce((s, p) => s + p.longitude, 0) / outer.length),
  };

  if (isPointInPolygon(centroid.longitude, centroid.latitude, poly)) {
    return centroid;
  }

  // Fallback for concave/ring shapes: midpoint between centroid and nearest outer vertex nudged inward
  let best = outer[0];
  let bestDist = Infinity;
  for (const pt of outer) {
    const d = Math.hypot(pt.latitude - centroid.latitude, pt.longitude - centroid.longitude);
    if (d < bestDist) {
      bestDist = d;
      best = pt;
    }
  }
  for (const frac of [0.2, 0.5, 0.8]) {
    const candidate = {
      latitude: roundCoord(best.latitude + (centroid.latitude - best.latitude) * frac),
      longitude: roundCoord(best.longitude + (centroid.longitude - best.longitude) * frac),
    };
    if (isPointInPolygon(candidate.longitude, candidate.latitude, poly)) {
      return candidate;
    }
  }

  return best;
}

/**
 * Computes consistent geometry, boundary, polygons[], primary center anchor, and cumulative area
 * for a single logical user Territory record.
 */
export function buildTerritoryMetrics(rawMultiPoly: MultiPolygon): TerritoryMetrics | null {
  const multiPoly = sanitizeMultiPolygon(rawMultiPoly);
  if (multiPoly.length === 0) return null;

  // Order islands largest-first so primary `boundary` and `center` always track the largest zone
  const sorted = [...multiPoly].sort(
    (a, b) => calculateSinglePolygonAreaKm2(b) - calculateSinglePolygonAreaKm2(a)
  );

  const polygons = sorted.map((poly) => ringToLatLngPoints(poly[0])).filter((r) => r.length >= 3);
  if (polygons.length === 0) return null;

  const boundary = polygons[0];
  const center = computePolygonAnchor(sorted[0]);
  const areaKm2 = Number(calculateMultiPolygonAreaKm2(sorted).toFixed(6));

  return {
    geometry: {
      type: 'MultiPolygon',
      coordinates: sorted,
    },
    boundary,
    polygons,
    center,
    areaKm2,
    polygonsCount: sorted.length,
  };
}
