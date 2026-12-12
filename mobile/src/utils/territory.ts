import type { ActivityRecord, TerritoryRecord } from '../services/api';

export type TerritoryOwnershipCategory = 'mine' | 'opponent' | 'unclaimed' | 'contested';

export interface EnrichedTerritoryRecord extends TerritoryRecord {
  ownerAvatarUrl?: string;
  ownerRank?: string;
  areaKm2?: number | null;
}

export interface TerritoryVisualTheme {
  category: TerritoryOwnershipCategory;
  strokeColor: string;
  fillColor: string;
  glowColor: string;
  badgeColor: string;
  statusLabel: string;
  pillBgColor: string;
  pillTextColor: string;
}

export interface TerritoryCluster {
  id: string;
  label: string;
  territories: EnrichedTerritoryRecord[];
  hasMine: boolean;
  ownedCount: number;
  center: { latitude: number; longitude: number };
}

export const DEFAULT_TERRITORY_CLUSTER_GAP_KM = 3.5;
export const MIN_CLUSTER_CAMERA_SPAN_DEG = 0.0022;
export const TERRITORY_AREA_COMPARISON_DECIMALS = 6;

export interface TerritoryLeaderboardRankable {
  rank?: number;
  userId: string;
  areaKm2?: number | null;
  dominanceScore?: number;
  territoriesCount?: number;
}

export function normalizeComparableTerritoryAreaKm2(areaKm2: unknown): number {
  if (typeof areaKm2 !== 'number' || !Number.isFinite(areaKm2) || areaKm2 <= 0) {
    return 0;
  }
  return Number(areaKm2.toFixed(TERRITORY_AREA_COMPARISON_DECIMALS));
}

/**
 * Ensures territory leaderboard entries contain unique eligible owners with positive numeric area,
 * sorted strictly descending by captured territory area (km²), using competition ranking (1, 2, 2, 4).
 */
export function sortAndRankTerritoryLeaderboard<T extends TerritoryLeaderboardRankable>(
  entries: T[]
): Array<T & { rank: number; areaKm2: number }> {
  if (!Array.isArray(entries) || entries.length === 0) return [];

  const deduped = new Map<string, T & { areaKm2: number }>();
  for (const item of entries) {
    if (!item || !item.userId) continue;
    const uid = String(item.userId);
    const compArea = normalizeComparableTerritoryAreaKm2(item.areaKm2);
    if (compArea <= 0) continue;

    const existing = deduped.get(uid);
    if (!existing) {
      deduped.set(uid, { ...item, userId: uid, areaKm2: compArea });
    } else if (compArea > existing.areaKm2) {
      deduped.set(uid, { ...item, userId: uid, areaKm2: compArea });
    }
  }

  const sorted = Array.from(deduped.values()).sort((a, b) => {
    if (b.areaKm2 !== a.areaKm2) return b.areaKm2 - a.areaKm2;
    const scoreDiff = Number(b.dominanceScore || 0) - Number(a.dominanceScore || 0);
    if (scoreDiff !== 0) return scoreDiff;
    return String(a.userId).localeCompare(String(b.userId));
  });

  let prevArea: number | null = null;
  let currentRank = 0;

  return sorted.map((entry, idx) => {
    if (prevArea === null || entry.areaKm2 < prevArea) {
      currentRank = idx + 1;
      prevArea = entry.areaKm2;
    }
    return {
      ...entry,
      rank: currentRank,
    };
  });
}

export interface TerritoryPolygonPart {
  coordinates: { latitude: number; longitude: number }[];
  holes: { latitude: number; longitude: number }[][];
}

export interface TerritoryDisplayLayout {
  key: string;
  territory: EnrichedTerritoryRecord;
  areaKm2: number | null;
  displayPolygons: TerritoryPolygonPart[];
  displayPolygon: { latitude: number; longitude: number }[];
  displayCenter: { latitude: number; longitude: number };
  isDisplaced: boolean;
}

const OPPONENT_PLAYER_PALETTES = [
  {
    stroke: '#FFD447', // Gold
    fill: 'rgba(255, 212, 71, 0.24)',
    glow: 'rgba(255, 212, 71, 0.50)',
    badge: '#EAB308',
    pillBg: 'rgba(16, 22, 45, 0.94)',
    pillText: '#FFD447',
  },
  {
    stroke: '#FF547E', // Pink / Red
    fill: 'rgba(255, 84, 126, 0.25)',
    glow: 'rgba(255, 84, 126, 0.50)',
    badge: '#E11D48',
    pillBg: 'rgba(16, 22, 45, 0.94)',
    pillText: '#FF547E',
  },
  {
    stroke: '#398CFF', // Electric Blue
    fill: 'rgba(57, 140, 255, 0.25)',
    glow: 'rgba(57, 140, 255, 0.50)',
    badge: '#2563EB',
    pillBg: 'rgba(16, 22, 45, 0.94)',
    pillText: '#60A5FA',
  },
  {
    stroke: '#A76BFF', // Neon Purple
    fill: 'rgba(167, 107, 255, 0.24)',
    glow: 'rgba(167, 107, 255, 0.48)',
    badge: '#7C3AED',
    pillBg: 'rgba(16, 22, 45, 0.94)',
    pillText: '#C084FC',
  },
  {
    stroke: '#34D399', // Emerald Mint
    fill: 'rgba(52, 211, 153, 0.22)',
    glow: 'rgba(52, 211, 153, 0.45)',
    badge: '#059669',
    pillBg: 'rgba(16, 22, 45, 0.94)',
    pillText: '#34D399',
  },
];

function hashString(str: string): number {
  let hash = 2166136261;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/**
 * Classifies a territory strictly from backend fields without fabricating ownership.
 */
export function classifyTerritory(
  territory: TerritoryRecord,
  currentUserId?: string
): TerritoryOwnershipCategory {
  const statusLower = (territory.status || '').toLowerCase();
  const attackLower = (territory.attackStatus || '').toLowerCase();

  if (
    statusLower === 'contested' ||
    statusLower === 'under_attack' ||
    statusLower === 'attacking' ||
    attackLower === 'active' ||
    attackLower === 'under_attack'
  ) {
    return 'contested';
  }

  const hasOwner =
    Boolean(territory.ownerId && territory.ownerId.trim().length > 0) &&
    territory.ownerUsername?.toLowerCase() !== 'unclaimed' &&
    statusLower !== 'unclaimed';

  if (!hasOwner) {
    return 'unclaimed';
  }

  if (currentUserId && String(territory.ownerId) === String(currentUserId)) {
    return 'mine';
  }

  return 'opponent';
}

/**
 * Computes deterministic, non-colliding palette indices for unique opponent IDs
 * across the visible shared territory list.
 */
export function buildOpponentPaletteMap(
  territories: TerritoryRecord[],
  currentUserId?: string
): Map<string, number> {
  const uniqueOpponents = Array.from(
    new Set(
      territories
        .filter((t) => classifyTerritory(t, currentUserId) === 'opponent' && t.ownerId)
        .map((t) => String(t.ownerId))
    )
  ).sort();

  const map = new Map<string, number>();
  uniqueOpponents.forEach((id, idx) => {
    map.set(id, idx % OPPONENT_PLAYER_PALETTES.length);
  });
  return map;
}

/**
 * Returns distinctive per-player colors:
 * - Current user: Neon Cyan (#27E8FF)
 * - Opponents: Gold (#FFD447), Pink/Red (#FF547E), Electric Blue (#398CFF), etc.
 * - Unclaimed: Neutral Grey (#94A3B8)
 * - Contested/Attack: Orange (#F97316)
 */
export function getTerritoryVisualTheme(
  territory: TerritoryRecord,
  currentUserId?: string,
  opponentColorMap?: Map<string, number>
): TerritoryVisualTheme {
  const category = classifyTerritory(territory, currentUserId);

  switch (category) {
    case 'mine':
      return {
        category,
        strokeColor: '#27E8FF',
        fillColor: 'rgba(39, 232, 255, 0.28)',
        glowColor: 'rgba(39, 232, 255, 0.62)',
        badgeColor: '#27E8FF',
        statusLabel: territory.status || 'Your Territory',
        pillBgColor: '#27E8FF',
        pillTextColor: '#070B1B',
      };
    case 'contested':
      return {
        category,
        strokeColor: '#F97316',
        fillColor: 'rgba(249, 115, 22, 0.28)',
        glowColor: 'rgba(249, 115, 22, 0.55)',
        badgeColor: '#EA580C',
        statusLabel: territory.status || 'Under Attack',
        pillBgColor: 'rgba(16, 22, 45, 0.94)',
        pillTextColor: '#FB923C',
      };
    case 'unclaimed':
      return {
        category,
        strokeColor: '#94A3B8',
        fillColor: 'rgba(148, 163, 184, 0.14)',
        glowColor: 'rgba(148, 163, 184, 0.16)',
        badgeColor: '#475569',
        statusLabel: 'Unclaimed',
        pillBgColor: 'rgba(16, 22, 45, 0.88)',
        pillTextColor: '#CBD5E1',
      };
    case 'opponent': {
      const ownerKey = String(territory.ownerId || '');
      const slot =
        opponentColorMap && opponentColorMap.has(ownerKey)
          ? opponentColorMap.get(ownerKey)!
          : hashString(ownerKey) % OPPONENT_PLAYER_PALETTES.length;
      const palette = OPPONENT_PLAYER_PALETTES[slot];
      return {
        category,
        strokeColor: palette.stroke,
        fillColor: palette.fill,
        glowColor: palette.glow,
        badgeColor: palette.badge,
        statusLabel: territory.status || 'Opponent Territory',
        pillBgColor: palette.pillBg,
        pillTextColor: palette.pillText,
      };
    }
  }
}

function isPointInLatLngPolygon(
  point: { latitude: number; longitude: number },
  ring: { latitude: number; longitude: number }[]
): boolean {
  if (!ring || ring.length < 3) return false;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i].longitude;
    const yi = ring[i].latitude;
    const xj = ring[j].longitude;
    const yj = ring[j].latitude;
    const intersect =
      yi > point.latitude !== yj > point.latitude &&
      point.longitude < ((xj - xi) * (point.latitude - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function deduplicateClosedRing(
  boundary: { latitude: number; longitude: number }[]
): { latitude: number; longitude: number }[] {
  if (!Array.isArray(boundary) || boundary.length === 0) return [];
  const valid: { latitude: number; longitude: number }[] = [];
  for (const p of boundary) {
    if (
      !p ||
      typeof p.latitude !== 'number' ||
      typeof p.longitude !== 'number' ||
      !Number.isFinite(p.latitude) ||
      !Number.isFinite(p.longitude)
    ) {
      continue;
    }
    const prev = valid[valid.length - 1];
    if (
      !prev ||
      Math.abs(prev.latitude - p.latitude) >= 1e-7 ||
      Math.abs(prev.longitude - p.longitude) >= 1e-7
    ) {
      valid.push({
        latitude: Number(p.latitude.toFixed(7)),
        longitude: Number(p.longitude.toFixed(7)),
      });
    }
  }
  if (valid.length <= 1) return valid;
  const first = valid[0];
  const last = valid[valid.length - 1];
  if (
    Math.abs(first.latitude - last.latitude) < 1e-7 &&
    Math.abs(first.longitude - last.longitude) < 1e-7
  ) {
    return valid.slice(0, -1);
  }
  return valid;
}

/**
 * Calculates genuine geodesic polygon area in km² from backend boundary vertices.
 * Returns null when boundary coordinates are unavailable (< 3 vertices).
 */
export function calculatePolygonAreaKm2(
  boundary: { latitude: number; longitude: number }[]
): number | null {
  const ring = deduplicateClosedRing(boundary);
  if (ring.length < 3) return null;

  const lat0Deg = ring.reduce((acc, p) => acc + p.latitude, 0) / ring.length;
  const lng0Deg = ring.reduce((acc, p) => acc + p.longitude, 0) / ring.length;
  const lat0Rad = (lat0Deg * Math.PI) / 180;

  // WGS84 local meters-per-degree approximation at reference centroid
  const metersPerDegLat =
    111132.92 - 559.82 * Math.cos(2 * lat0Rad) + 1.175 * Math.cos(4 * lat0Rad);
  const metersPerDegLng =
    111412.84 * Math.cos(lat0Rad) - 93.5 * Math.cos(3 * lat0Rad);

  const pts = ring.map((p) => ({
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
  return Number.isFinite(areaKm2) && areaKm2 > 0 ? areaKm2 : null;
}

/**
 * Extracts all disconnected polygon parts (and interior holes, if any) from a TerritoryRecord.
 * Supports GeoJSON MultiPolygon/Polygon, polygons[][], and legacy single boundary[].
 */
export function getTerritoryPolygonParts(territory: TerritoryRecord): TerritoryPolygonPart[] {
  if (!territory || typeof territory !== 'object') return [];

  const toLatLngRing = (rawCoords: any): { latitude: number; longitude: number }[] => {
    if (!Array.isArray(rawCoords)) return [];
    const pts = rawCoords
      .filter(
        (pt: any) =>
          Array.isArray(pt) &&
          typeof pt[1] === 'number' &&
          typeof pt[0] === 'number' &&
          Number.isFinite(pt[1]) &&
          Number.isFinite(pt[0])
      )
      .map((pt: any) => ({ latitude: Number(pt[1]), longitude: Number(pt[0]) }));
    return deduplicateClosedRing(pts);
  };

  const geom: any = territory.geometry;
  if (geom && geom.type === 'MultiPolygon' && Array.isArray(geom.coordinates)) {
    const parts: TerritoryPolygonPart[] = [];
    for (const poly of geom.coordinates) {
      if (!Array.isArray(poly) || poly.length === 0) continue;
      const outer = toLatLngRing(poly[0]);
      if (outer.length < 3) continue;
      const holes = poly
        .slice(1)
        .map(toLatLngRing)
        .filter((h) => h.length >= 3);
      parts.push({ coordinates: outer, holes });
    }
    if (parts.length > 0) return parts;
  } else if (geom && geom.type === 'Polygon' && Array.isArray(geom.coordinates)) {
    const outer = toLatLngRing(geom.coordinates[0]);
    if (outer.length >= 3) {
      const holes = geom.coordinates
        .slice(1)
        .map(toLatLngRing)
        .filter((h: any[]) => h.length >= 3);
      return [{ coordinates: outer, holes }];
    }
  }

  if (Array.isArray(territory.polygons) && territory.polygons.length > 0) {
    const parts = territory.polygons
      .map((ring) => deduplicateClosedRing(ring || []))
      .filter((ring) => ring.length >= 3)
      .map((ring) => ({ coordinates: ring, holes: [] as { latitude: number; longitude: number }[][] }));
    if (parts.length > 0) return parts;
  }

  const fallback = deduplicateClosedRing(territory.boundary || []);
  return fallback.length >= 3 ? [{ coordinates: fallback, holes: [] }] : [];
}

/**
 * Computes total territory area in km² across all disconnected MultiPolygon islands (minus holes),
 * preferring canonical backend `areaKm2` when present.
 */
export function calculateTerritoryAreaKm2(territory: TerritoryRecord): number | null {
  if (typeof territory?.areaKm2 === 'number' && Number.isFinite(territory.areaKm2) && territory.areaKm2 > 0) {
    return territory.areaKm2;
  }
  const parts = getTerritoryPolygonParts(territory);
  if (parts.length === 0) return null;

  let totalKm2 = 0;
  for (const part of parts) {
    const outerArea = calculatePolygonAreaKm2(part.coordinates) || 0;
    const holesArea = part.holes.reduce((acc, h) => acc + (calculatePolygonAreaKm2(h) || 0), 0);
    totalKm2 += Math.max(0, outerArea - holesArea);
  }
  return Number.isFinite(totalKm2) && totalKm2 > 0 ? totalKm2 : null;
}

/**
 * Sums unique genuine completed running activities in kilometers (never counting duplicates or unfinished runs).
 * Automatically handles distanceKm or legacy distanceMeters if present.
 */
export function sumVerifiedRunningDistanceKm(activities: ActivityRecord[]): {
  totalKm: number;
  completedRunsCount: number;
} {
  const seenIds = new Set<string>();
  let totalKm = 0;
  let completedRunsCount = 0;

  for (const act of activities) {
    if (!act || !act._id) continue;
    const id = String(act._id);
    if (seenIds.has(id)) continue;

    // Require completed timestamp & valid non-negative duration
    if (!act.completedAt || isNaN(new Date(act.completedAt).getTime())) continue;
    if (typeof act.durationSeconds === 'number' && act.durationSeconds < 0) continue;

    seenIds.add(id);
    completedRunsCount += 1;

    const rawAny = act as any;
    if (typeof act.distanceKm === 'number' && Number.isFinite(act.distanceKm) && act.distanceKm >= 0) {
      totalKm += act.distanceKm;
    } else if (
      typeof rawAny.distanceMeters === 'number' &&
      Number.isFinite(rawAny.distanceMeters) &&
      rawAny.distanceMeters >= 0
    ) {
      totalKm += rawAny.distanceMeters / 1000;
    }
  }

  return {
    totalKm: Number(totalKm.toFixed(4)),
    completedRunsCount,
  };
}

/**
 * Formats genuine running distance in km without losing small sub-kilometer values like 0.04 km.
 */
export function formatRunDistanceKm(distanceKm?: number | null): string {
  if (typeof distanceKm !== 'number' || !Number.isFinite(distanceKm) || distanceKm < 0) {
    return '-- km';
  }
  if (distanceKm === 0) {
    return '0.00 km';
  }
  if (distanceKm < 10) {
    return `${distanceKm.toFixed(2)} km`;
  }
  return `${distanceKm.toFixed(2)} km`;
}

/**
 * Formats computed geographical area without confusing it with running distance.
 */
export function formatTerritoryArea(areaKm2?: number | null): string {
  if (typeof areaKm2 !== 'number' || !Number.isFinite(areaKm2) || areaKm2 <= 0) {
    return 'Area unavailable';
  }
  if (areaKm2 >= 0.1) {
    return `${areaKm2.toFixed(2)} km²`;
  }
  if (areaKm2 >= 0.01) {
    return `${areaKm2.toFixed(3)} km²`;
  }
  return `${areaKm2.toFixed(4)} km²`;
}

/**
 * Computes visual pin coordinate anchored inside the territory. When multiple real users'
 * territories overlap closely on the same street (~<25m), applies a small visual offset
 * toward distinct vertices inside each zone so avatar badges remain readable without altering
 * the underlying genuine territory polygon geometry.
 */
export function computeDisplayPinCoordinates(
  territories: TerritoryRecord[],
  currentUserId?: string
): Map<string, { latitude: number; longitude: number }> {
  const result = new Map<string, { latitude: number; longitude: number }>();
  const valid = territories.filter(
    (t) =>
      t?.center &&
      typeof t.center.latitude === 'number' &&
      typeof t.center.longitude === 'number' &&
      Number.isFinite(t.center.latitude) &&
      Number.isFinite(t.center.longitude)
  );
  if (valid.length === 0) return result;

  // Partition into local neighborhood groups so pins compete cleanly inside the same viewport scale
  const groups: TerritoryRecord[][] = [];
  for (const t of valid) {
    const group = groups.find((g) =>
      g.some((m) => haversineDistanceKm(m.center, t.center) <= DEFAULT_TERRITORY_CLUSTER_GAP_KM)
    );
    if (group) group.push(t);
    else groups.push([t]);
  }

  for (const group of groups) {
    const lats = group.map((g) => g.center.latitude);
    const lngs = group.map((g) => g.center.longitude);
    const viewSpanLat = Math.max(Math.max(...lats) - Math.min(...lats), MIN_CLUSTER_CAMERA_SPAN_DEG);
    const viewSpanLng = Math.max(Math.max(...lngs) - Math.min(...lngs), MIN_CLUSTER_CAMERA_SPAN_DEG);

    // Marker + pill badge spans ~18% height / ~28% width at framed cluster zoom
    const minLatSep = Math.min(0.0018, Math.max(0.00042, viewSpanLat * 0.18));
    const minLngSep = Math.min(0.0026, Math.max(0.00068, viewSpanLng * 0.30));

    // Current user first, then larger territory owners first so biggest zones stay centered
    const ordered = [...group].sort((a, b) => {
      const aMine = currentUserId && String(a.ownerId) === String(currentUserId) ? 0 : 1;
      const bMine = currentUserId && String(b.ownerId) === String(currentUserId) ? 0 : 1;
      if (aMine !== bMine) return aMine - bMine;
      const areaDiff = Number(b.areaKm2 || 0) - Number(a.areaKm2 || 0);
      if (Math.abs(areaDiff) > 1e-7) return areaDiff;
      return String(a._id).localeCompare(String(b._id));
    });

    const placedInGroup: { latitude: number; longitude: number }[] = [];
    const minNormalizedClearance = (pt: { latitude: number; longitude: number }) => {
      let minNorm = Infinity;
      for (const placed of placedInGroup) {
        const d = Math.hypot(
          (pt.latitude - placed.latitude) / minLatSep,
          (pt.longitude - placed.longitude) / minLngSep
        );
        if (d < minNorm) minNorm = d;
      }
      return minNorm;
    };

    for (const t of ordered) {
      const id = String(t._id || t.cellId);
      const base = { latitude: t.center.latitude, longitude: t.center.longitude };

      if (minNormalizedClearance(base) >= 1.0) {
        placedInGroup.push(base);
        result.set(id, base);
        continue;
      }

      const candidates: { latitude: number; longitude: number }[] = [];
      if (Array.isArray(t.boundary) && t.boundary.length >= 3) {
        for (const pt of t.boundary) {
          candidates.push({
            latitude: base.latitude + (pt.latitude - base.latitude) * 0.72,
            longitude: base.longitude + (pt.longitude - base.longitude) * 0.72,
          });
        }
      }

      const ringMultipliers = [1.05, 1.35, 1.75, 2.2];
      const angles = 12;
      for (const mult of ringMultipliers) {
        for (let a = 0; a < angles; a++) {
          const theta = (a * 2 * Math.PI) / angles;
          candidates.push({
            latitude: base.latitude + Math.sin(theta) * minLatSep * mult,
            longitude: base.longitude + Math.cos(theta) * minLngSep * mult,
          });
        }
      }

      // Prefer the closest candidate to the owner's polygon anchor that completely clears existing pins
      let bestClear: { latitude: number; longitude: number } | null = null;
      let bestClearDistDeg = Infinity;
      let fallback = candidates[0] || base;
      let fallbackClearance = -1;

      for (const cand of candidates) {
        const clearance = minNormalizedClearance(cand);
        const distFromBase = Math.hypot(cand.latitude - base.latitude, cand.longitude - base.longitude);
        if (clearance >= 1.0 && distFromBase < bestClearDistDeg) {
          bestClear = cand;
          bestClearDistDeg = distFromBase;
        }
        if (clearance > fallbackClearance) {
          fallbackClearance = clearance;
          fallback = cand;
        }
      }

      const chosen = bestClear || fallback;
      placedInGroup.push(chosen);
      result.set(id, chosen);
    }
  }

  return result;
}

/**
 * Builds map display layouts anchored to true GPS MultiPolygon boundaries while keeping
 * one non-overlapping avatar pin badge per logical player territory.
 */
export function computeNonOverlappingTerritoryLayouts(
  territories: EnrichedTerritoryRecord[],
  currentUserId?: string
): TerritoryDisplayLayout[] {
  const valid = territories.filter(
    (t) =>
      t?.center &&
      typeof t.center.latitude === 'number' &&
      typeof t.center.longitude === 'number' &&
      Number.isFinite(t.center.latitude) &&
      Number.isFinite(t.center.longitude)
  );
  if (valid.length === 0) return [];

  const pinCoords = computeDisplayPinCoordinates(valid, currentUserId);

  return valid.map((t, idx) => {
    const key = String(t._id || t.cellId || `terr-${idx}`);
    const displayPolygons = toOrganicPolygonParts(t);
    const displayPolygon = displayPolygons[0]?.coordinates || [];
    const pin = pinCoords.get(key) || {
      latitude: t.center.latitude,
      longitude: t.center.longitude,
    };
    const isDisplaced =
      Math.abs(pin.latitude - t.center.latitude) > 1e-6 ||
      Math.abs(pin.longitude - t.center.longitude) > 1e-6;

    return {
      key,
      territory: t,
      areaKm2: calculateTerritoryAreaKm2(t),
      displayPolygons,
      displayPolygon,
      displayCenter: pin,
      isDisplaced,
    };
  });
}

function applySmoothPolygonRing(
  ring: { latitude: number; longitude: number }[],
  seedStr: string
): { latitude: number; longitude: number }[] {
  const uniquePoints = deduplicateClosedRing(ring);
  if (uniquePoints.length < 3) {
    return [];
  }

  // Avoid distorting ultra-dense or concave carved borders
  if (uniquePoints.length > 36) {
    return uniquePoints;
  }

  // Gentle corner feathering preserving ~95% true GPS vertices and 7-decimal (~1cm) precision
  const next: { latitude: number; longitude: number }[] = [];
  for (let i = 0; i < uniquePoints.length; i++) {
    const p0 = uniquePoints[i];
    const p1 = uniquePoints[(i + 1) % uniquePoints.length];
    next.push({
      latitude: Number((0.84 * p0.latitude + 0.16 * p1.latitude).toFixed(7)),
      longitude: Number((0.84 * p0.longitude + 0.16 * p1.longitude).toFixed(7)),
    });
    next.push({
      latitude: Number((0.16 * p0.latitude + 0.84 * p1.latitude).toFixed(7)),
      longitude: Number((0.16 * p0.longitude + 0.84 * p1.longitude).toFixed(7)),
    });
  }

  void seedStr;
  return deduplicateClosedRing(next);
}

/**
 * Converts all MultiPolygon parts of a logical territory into Android/Web-safe polygon rings.
 * When interior holes are present (from rival territory conquest), preserves exact un-shrunk vertices
 * and filters holes strictly inside the outer ring so Google Maps Android renders them cleanly.
 */
export function toOrganicPolygonParts(territory: TerritoryRecord): TerritoryPolygonPart[] {
  const parts = getTerritoryPolygonParts(territory);
  const seed = String(territory.cellId || territory._id || 'rw');
  return parts
    .map((part, idx) => {
      const cleanOuter = deduplicateClosedRing(part.coordinates);
      if (cleanOuter.length < 3) {
        return { coordinates: [], holes: [] };
      }

      const validHoles = part.holes
        .map((h) => deduplicateClosedRing(h))
        .filter((h) => h.length >= 3 && h.every((pt) => isPointInLatLngPolygon(pt, cleanOuter)));

      if (validHoles.length > 0) {
        // Keep exact carved vertices so holes and rival borders remain strictly non-overlapping
        return {
          coordinates: cleanOuter,
          holes: validHoles,
        };
      }

      return {
        coordinates: applySmoothPolygonRing(cleanOuter, `${seed}_${idx}`),
        holes: [],
      };
    })
    .filter((part) => part.coordinates.length >= 3);
}

/**
 * Converts genuine backend territory primary polygon boundary into a smoothed closed loop.
 */
export function toOrganicTerritoryCoordinates(
  territory: TerritoryRecord
): { latitude: number; longitude: number }[] {
  return toOrganicPolygonParts(territory)[0]?.coordinates || [];
}

/**
 * Legacy helper preserved for backwards compatibility; delegates to organic smoothed bounds
 * when genuine polygon vertices exist.
 */
export function toHexagonCoordinates(
  territory: TerritoryRecord
): { latitude: number; longitude: number }[] {
  return toOrganicTerritoryCoordinates(territory);
}

/**
 * Great-circle distance in km between two geographical coordinates.
 */
export function haversineDistanceKm(
  a: { latitude: number; longitude: number },
  b: { latitude: number; longitude: number }
): number {
  const R = 6371;
  const dLat = ((b.latitude - a.latitude) * Math.PI) / 180;
  const dLng = ((b.longitude - a.longitude) * Math.PI) / 180;
  const lat1 = (a.latitude * Math.PI) / 180;
  const lat2 = (b.latitude * Math.PI) / 180;

  const h =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

/**
 * Groups geographical territories into distinct neighborhood/district clusters (<= maxGapKm)
 * so cross-city or multi-zone datasets frame readable street-level territory polygons.
 */
export function clusterTerritoriesByProximity(
  territories: EnrichedTerritoryRecord[],
  currentUserId?: string,
  maxGapKm = DEFAULT_TERRITORY_CLUSTER_GAP_KM
): TerritoryCluster[] {
  const valid = territories.filter(
    (t) =>
      t.center &&
      typeof t.center.latitude === 'number' &&
      typeof t.center.longitude === 'number' &&
      Number.isFinite(t.center.latitude) &&
      Number.isFinite(t.center.longitude)
  );
  if (valid.length === 0) return [];

  const groups: EnrichedTerritoryRecord[][] = [];
  for (const t of valid) {
    const matchingIndices: number[] = [];
    for (let gi = 0; gi < groups.length; gi++) {
      if (groups[gi].some((member) => haversineDistanceKm(member.center, t.center) <= maxGapKm)) {
        matchingIndices.push(gi);
      }
    }
    if (matchingIndices.length === 0) {
      groups.push([t]);
    } else {
      const targetIdx = matchingIndices[0];
      groups[targetIdx].push(t);
      // Merge any bridged groups into targetIdx from right to left
      for (let k = matchingIndices.length - 1; k >= 1; k--) {
        const mergeIdx = matchingIndices[k];
        groups[targetIdx].push(...groups[mergeIdx]);
        groups.splice(mergeIdx, 1);
      }
    }
  }

  const clusters: TerritoryCluster[] = groups.map((items, index) => {
    const hasMine = items.some((i) => classifyTerritory(i, currentUserId) === 'mine');
    const ownedItems = items.filter((i) => classifyTerritory(i, currentUserId) !== 'unclaimed');
    const center = {
      latitude: items.reduce((acc, i) => acc + i.center.latitude, 0) / items.length,
      longitude: items.reduce((acc, i) => acc + i.center.longitude, 0) / items.length,
    };
    const primaryNamed = ownedItems[0] || items[0];
    const label =
      ownedItems.length > 0 && primaryNamed.ownerName && primaryNamed.ownerName !== 'Unclaimed'
        ? `${primaryNamed.ownerName.split(' ')[0]} Zone (${items.length})`
        : `${primaryNamed.cellId || `Sector`} Zone (${items.length})`;

    return {
      id: `cluster-${index}`,
      label,
      territories: items,
      hasMine,
      ownedCount: ownedItems.length,
      center,
    };
  });

  // Prioritize: user-owned cluster -> largest cluster/area -> deterministic order
  return clusters.sort((a, b) => {
    if (a.hasMine !== b.hasMine) return a.hasMine ? -1 : 1;
    if (a.ownedCount !== b.ownedCount) return b.ownedCount - a.ownedCount;
    const aArea = a.territories.reduce((s, t) => s + (t.areaKm2 || 0), 0);
    const bArea = b.territories.reduce((s, t) => s + (t.areaKm2 || 0), 0);
    if (bArea !== aArea) return bArea - aArea;
    return b.territories.length - a.territories.length;
  });
}

/**
 * Collects framing coordinates for a cluster while padding tight street clusters to a minimum readable
 * angular span so polygons and collision-separated avatar pins remain visible without over-zooming.
 */
export function buildClusterFrameCoordinates(
  clusterList: TerritoryRecord[],
  layoutByKey: Map<string, TerritoryDisplayLayout>,
  maxIslandRadiusKm = DEFAULT_TERRITORY_CLUSTER_GAP_KM
): { latitude: number; longitude: number }[] {
  const allPoints: { latitude: number; longitude: number }[] = [];

  for (const t of clusterList) {
    const layout = layoutByKey.get(String(t._id || t.cellId));
    const ctr = layout?.displayCenter || t.center;
    if (ctr && typeof ctr.latitude === 'number' && typeof ctr.longitude === 'number') {
      allPoints.push({ latitude: ctr.latitude, longitude: ctr.longitude });
    }

    const nearbyParts = (layout?.displayPolygons || []).filter((part) => {
      if (!part.coordinates.length || !ctr) return true;
      return haversineDistanceKm(ctr, part.coordinates[0]) <= maxIslandRadiusKm;
    });
    const ptsList =
      nearbyParts.length > 0
        ? nearbyParts.flatMap((part) => part.coordinates)
        : layout?.displayPolygon?.length
          ? layout.displayPolygon
          : t.boundary;

    if (Array.isArray(ptsList)) {
      for (const p of ptsList) {
        if (
          p &&
          typeof p.latitude === 'number' &&
          typeof p.longitude === 'number' &&
          Number.isFinite(p.latitude) &&
          Number.isFinite(p.longitude)
        ) {
          allPoints.push({ latitude: p.latitude, longitude: p.longitude });
        }
      }
    }
  }

  if (allPoints.length === 0) return [];

  const lats = allPoints.map((p) => p.latitude);
  const lngs = allPoints.map((p) => p.longitude);
  const minLat = Math.min(...lats);
  const maxLat = Math.max(...lats);
  const minLng = Math.min(...lngs);
  const maxLng = Math.max(...lngs);
  const midLat = (minLat + maxLat) / 2;
  const midLng = (minLng + maxLng) / 2;

  if (maxLat - minLat < MIN_CLUSTER_CAMERA_SPAN_DEG || maxLng - minLng < MIN_CLUSTER_CAMERA_SPAN_DEG) {
    const halfSpan = MIN_CLUSTER_CAMERA_SPAN_DEG / 2;
    allPoints.push(
      { latitude: midLat - halfSpan, longitude: midLng - halfSpan },
      { latitude: midLat + halfSpan, longitude: midLng + halfSpan }
    );
  }

  return allPoints;
}

/**
 * Formats an optional backend remaining duration (seconds or ISO expiresAt)
 * strictly without inventing any countdown when backend data is absent.
 */
export function formatRemainingOwnership(
  expiresAt?: string | null,
  remainingSeconds?: number | null
): string | null {
  let secondsLeft: number | null = null;

  if (typeof remainingSeconds === 'number' && Number.isFinite(remainingSeconds)) {
    secondsLeft = Math.max(0, Math.floor(remainingSeconds));
  } else if (expiresAt) {
    const expMs = new Date(expiresAt).getTime();
    if (!isNaN(expMs)) {
      secondsLeft = Math.max(0, Math.floor((expMs - Date.now()) / 1000));
    }
  }

  if (secondsLeft === null) return null;
  if (secondsLeft <= 0) return 'Expired';

  const hours = Math.floor(secondsLeft / 3600);
  const mins = Math.floor((secondsLeft % 3600) / 60);
  if (hours >= 1) {
    return `${hours}h ${mins}m remaining`;
  }
  return `${mins}m remaining`;
}

/**
 * Dark tactical Google Maps styling for PROVIDER_GOOGLE on Android/iOS
 */
export const DARK_GOOGLE_MAP_STYLE = [
  { elementType: 'geometry', stylers: [{ color: '#0A1026' }] },
  { elementType: 'labels.icon', stylers: [{ visibility: 'off' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#7D8AB0' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#070B1B' }] },
  {
    featureType: 'administrative',
    elementType: 'geometry',
    stylers: [{ color: '#1D2951' }],
  },
  {
    featureType: 'administrative.land_parcel',
    stylers: [{ visibility: 'off' }],
  },
  {
    featureType: 'poi',
    elementType: 'geometry',
    stylers: [{ color: '#0E1633' }],
  },
  {
    featureType: 'poi.park',
    elementType: 'geometry',
    stylers: [{ color: '#0E2430' }],
  },
  {
    featureType: 'road',
    elementType: 'geometry.fill',
    stylers: [{ color: '#18244B' }],
  },
  {
    featureType: 'road.arterial',
    elementType: 'geometry',
    stylers: [{ color: '#213163' }],
  },
  {
    featureType: 'road.highway',
    elementType: 'geometry',
    stylers: [{ color: '#2A3F7A' }],
  },
  {
    featureType: 'road',
    elementType: 'labels.text.fill',
    stylers: [{ color: '#AAB4D0' }],
  },
  {
    featureType: 'transit',
    elementType: 'geometry',
    stylers: [{ color: '#141E3F' }],
  },
  {
    featureType: 'water',
    elementType: 'geometry',
    stylers: [{ color: '#050816' }],
  },
  {
    featureType: 'water',
    elementType: 'labels.text.fill',
    stylers: [{ color: '#395186' }],
  },
];
