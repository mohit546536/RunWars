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

export const MIN_ARENA_CAMERA_SPAN_DEG = 0.0024;
export const TERRITORY_CAMERA_TRANSITION_DELAY_MS = 2000;
export const TERRITORY_AREA_COMPARISON_DECIMALS = 6;

export interface TerritoryLeaderboardRankable {
  rank?: number;
  userId: string;
  name?: string;
  areaKm2?: number | null;
  dominanceScore?: number;
  territoriesCount?: number;
}

export function normalizeComparableTerritoryAreaKm2(areaKm2: unknown): number {
  if (typeof areaKm2 !== 'number' || !Number.isFinite(areaKm2) || areaKm2 <= 0) {
    return 0;
  }
  const rounded = Number(areaKm2.toFixed(TERRITORY_AREA_COMPARISON_DECIMALS));
  return rounded < 1e-6 ? 0 : rounded;
}

/**
 * Ensures territory leaderboard entries contain every unique eligible registered user
 * (including 0.000000 km² users at the bottom), sorted strictly descending by captured
 * numeric territory area (km²), using competition ranking (1, 2, 2, 4).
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

    const existing = deduped.get(uid);
    if (!existing) {
      deduped.set(uid, { ...item, userId: uid, areaKm2: compArea });
    } else if (compArea > existing.areaKm2) {
      deduped.set(uid, { ...item, userId: uid, areaKm2: compArea });
    }
  }

  const sorted = Array.from(deduped.values()).sort((a, b) => {
    if (b.areaKm2 !== a.areaKm2) return b.areaKm2 - a.areaKm2;
    const nameDiff = String(a.name || '').localeCompare(String(b.name || ''), undefined, {
      sensitivity: 'base',
    });
    if (nameDiff !== 0) return nameDiff;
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
  polygonAnchor: { latitude: number; longitude: number };
  displayCenter: { latitude: number; longitude: number };
  isDisplaced: boolean;
}

export interface ArenaViewportMetrics {
  widthDp: number;
  heightDp: number;
  spanLatDeg: number;
  spanLngDeg: number;
  compact?: boolean;
  measuredLabelSizes?: Record<string, { width: number; height: number }>;
}

const OPPONENT_PLAYER_PALETTES = [
  {
    stroke: '#FFD447', // Gold
    fill: 'rgba(255, 212, 71, 0.24)',
    glow: 'rgba(255, 212, 71, 0.55)',
    badge: '#EAB308',
    pillBg: 'rgba(11, 15, 16, 0.95)',
    pillText: '#FFD447',
  },
  {
    stroke: '#FF547E', // Pink / Crimson
    fill: 'rgba(255, 84, 126, 0.24)',
    glow: 'rgba(255, 84, 126, 0.55)',
    badge: '#E11D48',
    pillBg: 'rgba(11, 15, 16, 0.95)',
    pillText: '#FF547E',
  },
  {
    stroke: '#398CFF', // Electric Blue
    fill: 'rgba(57, 140, 255, 0.24)',
    glow: 'rgba(57, 140, 255, 0.55)',
    badge: '#2563EB',
    pillBg: 'rgba(11, 15, 16, 0.95)',
    pillText: '#60A5FA',
  },
  {
    stroke: '#A76BFF', // Neon Purple
    fill: 'rgba(167, 107, 255, 0.24)',
    glow: 'rgba(167, 107, 255, 0.52)',
    badge: '#7C3AED',
    pillBg: 'rgba(11, 15, 16, 0.95)',
    pillText: '#C084FC',
  },
  {
    stroke: '#27E8FF', // Neon Cyan
    fill: 'rgba(39, 232, 255, 0.22)',
    glow: 'rgba(39, 232, 255, 0.48)',
    badge: '#0891B2',
    pillBg: 'rgba(11, 15, 16, 0.95)',
    pillText: '#27E8FF',
  },
  {
    stroke: '#FB923C', // Vibrant Amber
    fill: 'rgba(251, 146, 60, 0.24)',
    glow: 'rgba(251, 146, 60, 0.50)',
    badge: '#EA580C',
    pillBg: 'rgba(11, 15, 16, 0.95)',
    pillText: '#FB923C',
  },
  {
    stroke: '#F472B6', // Rose Magenta
    fill: 'rgba(244, 114, 182, 0.24)',
    glow: 'rgba(244, 114, 182, 0.48)',
    badge: '#DB2777',
    pillBg: 'rgba(11, 15, 16, 0.95)',
    pillText: '#F472B6',
  },
  {
    stroke: '#2DD4BF', // Arctic Teal
    fill: 'rgba(45, 212, 191, 0.22)',
    glow: 'rgba(45, 212, 191, 0.48)',
    badge: '#0D9488',
    pillBg: 'rgba(11, 15, 16, 0.95)',
    pillText: '#2DD4BF',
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
        strokeColor: '#5FF218',
        fillColor: 'rgba(95, 242, 24, 0.26)',
        glowColor: 'rgba(95, 242, 24, 0.65)',
        badgeColor: '#5FF218',
        statusLabel: territory.status || 'Your Territory',
        pillBgColor: '#5FF218',
        pillTextColor: '#050708',
      };
    case 'contested':
      return {
        category,
        strokeColor: '#F97316',
        fillColor: 'rgba(249, 115, 22, 0.26)',
        glowColor: 'rgba(249, 115, 22, 0.55)',
        badgeColor: '#EA580C',
        statusLabel: territory.status || 'Under Attack',
        pillBgColor: 'rgba(11, 15, 16, 0.95)',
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
        pillBgColor: 'rgba(11, 15, 16, 0.90)',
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
 * Formats computed geographical area in km² preserving stored sub-hectare precision
 * (e.g. 0.230538 km², 0.001455 km², 0.000189 km², 0.000099 km²) while keeping round values concise.
 */
export function formatTerritoryArea(areaKm2?: number | null): string {
  if (typeof areaKm2 !== 'number' || !Number.isFinite(areaKm2) || areaKm2 < 0) {
    return 'Area unavailable';
  }
  if (areaKm2 === 0 || areaKm2 < 1e-6) {
    return '0.000000 km²';
  }
  const fixed6 = areaKm2.toFixed(6);
  const trimmed = fixed6.replace(/(\.\d{2,}?)0+$/, '$1');
  return `${trimmed} km²`;
}

interface Box2D {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

function boxesOverlap(a: Box2D, b: Box2D): boolean {
  return !(a.maxX <= b.minX || b.maxX <= a.minX || a.maxY <= b.minY || b.maxY <= a.minY);
}

function getLocalMetersScale(refLatDeg: number): { mPerLat: number; mPerLng: number } {
  const rad = (refLatDeg * Math.PI) / 180;
  const mPerLat = 111132.92 - 559.82 * Math.cos(2 * rad) + 1.175 * Math.cos(4 * rad);
  const mPerLng = Math.max(1, 111412.84 * Math.cos(rad) - 93.5 * Math.cos(3 * rad));
  return { mPerLat, mPerLng };
}

function computePolygonInteriorAnchor(
  outerRing: { latitude: number; longitude: number }[],
  fallbackCenter: { latitude: number; longitude: number }
): { latitude: number; longitude: number } {
  if (!outerRing || outerRing.length < 3) return fallbackCenter;
  const centroid = {
    latitude: Number(
      (outerRing.reduce((s, p) => s + p.latitude, 0) / outerRing.length).toFixed(7)
    ),
    longitude: Number(
      (outerRing.reduce((s, p) => s + p.longitude, 0) / outerRing.length).toFixed(7)
    ),
  };
  if (isPointInLatLngPolygon(centroid, outerRing)) {
    return centroid;
  }
  let best = outerRing[0];
  let bestDist = Infinity;
  for (const pt of outerRing) {
    const d = Math.hypot(pt.latitude - centroid.latitude, pt.longitude - centroid.longitude);
    if (d < bestDist) {
      bestDist = d;
      best = pt;
    }
  }
  for (const frac of [0.2, 0.5, 0.8]) {
    const cand = {
      latitude: Number((best.latitude + (centroid.latitude - best.latitude) * frac).toFixed(7)),
      longitude: Number((best.longitude + (centroid.longitude - best.longitude) * frac).toFixed(7)),
    };
    if (isPointInLatLngPolygon(cand, outerRing)) {
      return cand;
    }
  }
  return best;
}

/**
 * Rigid presentation-layer arrangement placing ALL eligible users' genuine MultiPolygon territory
 * geometries into ONE compact, non-overlapping common arena anchored on the #1 ranked owner's
 * real coordinates. Preserves exact 1:1 relative and absolute polygon sizes and original vertices
 * without any per-owner upscaling, inflation, or area distortion.
 */
export function computeArenaTerritoryLayouts(
  territories: EnrichedTerritoryRecord[],
  currentUserId?: string,
  topRankedUserId?: string,
  viewport?: Partial<ArenaViewportMetrics>
): TerritoryDisplayLayout[] {
  const valid = territories.filter(
    (t) =>
      t?.center &&
      typeof t.center.latitude === 'number' &&
      typeof t.center.longitude === 'number' &&
      Number.isFinite(t.center.latitude) &&
      Number.isFinite(t.center.longitude) &&
      toOrganicPolygonParts(t).length > 0 &&
      (calculateTerritoryAreaKm2(t) ?? 0) >= 1e-6
  );
  if (valid.length === 0) return [];

  // Order highest captured area first (#1 ranked owner promotes first when provided)
  const ordered = [...valid].sort((a, b) => {
    if (topRankedUserId) {
      const aTop = String(a.ownerId) === String(topRankedUserId) ? 0 : 1;
      const bTop = String(b.ownerId) === String(topRankedUserId) ? 0 : 1;
      if (aTop !== bTop) return aTop - bTop;
    }
    const aArea = calculateTerritoryAreaKm2(a) ?? 0;
    const bArea = calculateTerritoryAreaKm2(b) ?? 0;
    if (Math.abs(bArea - aArea) > 1e-9) return bArea - aArea;
    return String(a._id || a.ownerId).localeCompare(String(b._id || b.ownerId));
  });

  const origin = ordered[0].center;
  const { mPerLat, mPerLng } = getLocalMetersScale(origin.latitude);

  // 1. Convert each territory's genuine MultiPolygon into exact 1:1 metric coordinates
  interface PreparedArenaItem {
    key: string;
    territory: EnrichedTerritoryRecord;
    areaKm2: number;
    partsMeters: Array<{
      outer: { x: number; y: number }[];
      holes: { x: number; y: number }[][];
    }>;
    localBox: Box2D;
    visualRadius: number;
    rawSpanM: number;
  }

  const prepared: PreparedArenaItem[] = ordered.map((t, idx) => {
    const key = String(t._id || t.cellId || `terr-${idx}`);
    const computedArea = calculateTerritoryAreaKm2(t) ?? 0;
    const rawParts = toOrganicPolygonParts(t);
    const localScale = getLocalMetersScale(t.center.latitude);

    const primaryOuter = rawParts[0]?.coordinates;
    const primaryRef =
      primaryOuter && primaryOuter.length >= 3
        ? computePolygonInteriorAnchor(primaryOuter, t.center)
        : t.center;

    // Preserve 1:1 true meters relative to this owner's primary center (NO per-owner scaling)
    const rawMeterParts = rawParts.map((part) => ({
      outer: part.coordinates.map((pt) => ({
        x: (pt.longitude - primaryRef.longitude) * localScale.mPerLng,
        y: (pt.latitude - primaryRef.latitude) * localScale.mPerLat,
      })),
      holes: part.holes.map((h) =>
        h.map((pt) => ({
          x: (pt.longitude - primaryRef.longitude) * localScale.mPerLng,
          y: (pt.latitude - primaryRef.latitude) * localScale.mPerLat,
        }))
      ),
    }));

    // Compact only far-apart disconnected satellite islands strictly as rigid translation components
    let rigidParts = rawMeterParts;
    if (rawMeterParts.length > 1) {
      const p0xs = rawMeterParts[0].outer.map((p) => p.x);
      const p0ys = rawMeterParts[0].outer.map((p) => p.y);
      const p0HalfW = (Math.max(...p0xs) - Math.min(...p0xs)) / 2;
      const p0HalfH = (Math.max(...p0ys) - Math.min(...p0ys)) / 2;
      const p0Radius = Math.hypot(p0HalfW, p0HalfH);

      rigidParts = rawMeterParts.map((part, partIdx) => {
        if (partIdx === 0 || part.outer.length === 0) return part;
        const xs = part.outer.map((p) => p.x);
        const ys = part.outer.map((p) => p.y);
        const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
        const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
        const dist = Math.hypot(cx, cy);
        const satRadius = Math.hypot(
          (Math.max(...xs) - Math.min(...xs)) / 2,
          (Math.max(...ys) - Math.min(...ys)) / 2
        );
        const maxKeepDist = p0Radius + satRadius + 140;
        if (dist <= maxKeepDist || dist < 1e-3) {
          return part;
        }
        const targetDist = p0Radius + satRadius + 28;
        const shiftX = (cx / dist) * targetDist - cx;
        const shiftY = (cy / dist) * targetDist - cy;
        return {
          outer: part.outer.map((p) => ({ x: p.x + shiftX, y: p.y + shiftY })),
          holes: part.holes.map((h) => h.map((p) => ({ x: p.x + shiftX, y: p.y + shiftY }))),
        };
      });
    }

    const pts = rigidParts.flatMap((p) => p.outer);
    const xs = pts.map((p) => p.x);
    const ys = pts.map((p) => p.y);
    const localBox: Box2D =
      pts.length > 0
        ? {
            minX: Math.min(...xs),
            maxX: Math.max(...xs),
            minY: Math.min(...ys),
            maxY: Math.max(...ys),
          }
        : { minX: -5, maxX: 5, minY: -5, maxY: 5 };

    const rawSpanM = Math.max(localBox.maxX - localBox.minX, localBox.maxY - localBox.minY, 1);

    return {
      key,
      territory: t,
      areaKm2: computedArea,
      partsMeters: rigidParts,
      localBox,
      visualRadius: Math.hypot(
        (localBox.maxX - localBox.minX) / 2,
        (localBox.maxY - localBox.minY) / 2
      ),
      rawSpanM,
    };
  });

  // 2. Arrange all territories via strict rigid translation around #1 with zero-overlap slot corridors
  const maxRawSpan = Math.max(...prepared.map((p) => p.rawSpanM), 10);
  const slotGapM = Math.max(48, Math.min(95, maxRawSpan * 0.13));
  const placedSlots: Array<{ offsetX: number; offsetY: number; box: Box2D }> = [];

  for (let i = 0; i < prepared.length; i++) {
    const cur = prepared[i];
    if (i === 0) {
      const padded: Box2D = {
        minX: cur.localBox.minX - slotGapM * 0.5,
        maxX: cur.localBox.maxX + slotGapM * 0.5,
        minY: cur.localBox.minY - slotGapM * 0.5,
        maxY: cur.localBox.maxY + slotGapM * 0.5,
      };
      placedSlots.push({ offsetX: 0, offsetY: 0, box: padded });
      continue;
    }

    const r0 = prepared[0].visualRadius;
    const minStartRadius = Math.max(r0 * 0.72 + cur.visualRadius + slotGapM, 75);
    let chosenOffsetX = 0;
    let chosenOffsetY = 0;
    let chosenBox: Box2D | null = null;

    const maxRings = 45;
    const baseAngle = i * 2.3999632;
    outerSearch: for (let ring = 0; ring < maxRings; ring++) {
      const radius = minStartRadius + ring * Math.max(26, slotGapM * 0.5);
      for (let a = 0; a < 16; a++) {
        const theta = baseAngle + (a * 2 * Math.PI) / 16;
        const candX = Math.cos(theta) * radius;
        const candY = Math.sin(theta) * radius;
        const candBox: Box2D = {
          minX: candX + cur.localBox.minX - slotGapM * 0.5,
          maxX: candX + cur.localBox.maxX + slotGapM * 0.5,
          minY: candY + cur.localBox.minY - slotGapM * 0.5,
          maxY: candY + cur.localBox.maxY + slotGapM * 0.5,
        };
        if (!placedSlots.some((p) => boxesOverlap(candBox, p.box))) {
          chosenOffsetX = candX;
          chosenOffsetY = candY;
          chosenBox = candBox;
          break outerSearch;
        }
      }
    }

    if (!chosenBox) {
      const fallbackDist = minStartRadius + prepared.length * 140;
      chosenOffsetX = Math.cos(baseAngle) * fallbackDist;
      chosenOffsetY = Math.sin(baseAngle) * fallbackDist;
      chosenBox = {
        minX: chosenOffsetX + cur.localBox.minX - slotGapM * 0.5,
        maxX: chosenOffsetX + cur.localBox.maxX + slotGapM * 0.5,
        minY: chosenOffsetY + cur.localBox.minY - slotGapM * 0.5,
        maxY: chosenOffsetY + cur.localBox.maxY + slotGapM * 0.5,
      };
    }

    placedSlots.push({ offsetX: chosenOffsetX, offsetY: chosenOffsetY, box: chosenBox });
  }

  // 3. Emit exact rigidly translated GeoJSON polygons (polygon geometry stays fixed across zoom/resize)
  const toLatLng = (xM: number, yM: number) => ({
    latitude: Number((origin.latitude + yM / mPerLat).toFixed(7)),
    longitude: Number((origin.longitude + xM / mPerLng).toFixed(7)),
  });

  const baseLayouts: TerritoryDisplayLayout[] = prepared.map((item, i) => {
    const slot = placedSlots[i];
    const displayPolygons: TerritoryPolygonPart[] = item.partsMeters.map((part) => ({
      coordinates: part.outer.map((pt) => toLatLng(slot.offsetX + pt.x, slot.offsetY + pt.y)),
      holes: part.holes.map((h) => h.map((pt) => toLatLng(slot.offsetX + pt.x, slot.offsetY + pt.y))),
    }));
    const displayPolygon = displayPolygons[0]?.coordinates || [];
    const anchorFallback = toLatLng(slot.offsetX, slot.offsetY);
    const polygonAnchor =
      displayPolygon.length >= 3
        ? computePolygonInteriorAnchor(displayPolygon, anchorFallback)
        : anchorFallback;

    return {
      key: item.key,
      territory: item.territory,
      areaKm2: item.areaKm2 > 0 ? item.areaKm2 : null,
      displayPolygons,
      displayPolygon,
      polygonAnchor,
      displayCenter: polygonAnchor,
      isDisplaced: false,
    };
  });

  return resolveArenaScreenSpaceLabels(baseLayouts, currentUserId, viewport);
}

function estimateOwnerBadgeDpSize(
  layout: TerritoryDisplayLayout,
  currentUserId: string | undefined,
  compact: boolean,
  measured?: Record<string, { width: number; height: number }>
): { widthDp: number; heightDp: number } {
  const custom = measured?.[layout.key];
  if (custom && custom.width > 0 && custom.height > 0) {
    return { widthDp: custom.width, heightDp: custom.height };
  }

  const t = layout.territory;
  const isMine = Boolean(currentUserId && String(t.ownerId) === String(currentUserId));
  const rawName = t.ownerName || t.ownerUsername || 'Runner';
  const shortName = isMine ? 'You' : rawName.trim().split(/\s+/)[0] || rawName;
  // Default map marker labels display owner name only (area is shown on tap in the detail card)
  const pillText = shortName;
  const normalizedRank =
    typeof t.ownerRank === 'string' && t.ownerRank.trim() ? t.ownerRank.trim() : '';

  const textAdvanceDp = compact ? 5.8 : 6.8;
  const pillWidthDp = pillText.length * textAdvanceDp + (compact ? 16 : 22);
  const widthDp = Math.max(compact ? 60 : 76, Math.ceil(pillWidthDp) + 14);
  const heightDp = compact ? 52 : normalizedRank === '#1' || normalizedRank === '1' ? 92 : 76;

  return { widthDp, heightDp };
}

/**
 * Resolves marker & owner label positions cleanly in screen space (dp) using measured/estimated
 * label dimensions, moving labels outside small or crowded polygons with subtle connector tethers
 * while leaving all polygon coordinates untouched. Designed to re-run whenever viewport or zoom changes.
 */
export function resolveArenaScreenSpaceLabels(
  layouts: TerritoryDisplayLayout[],
  currentUserId?: string,
  viewport?: Partial<ArenaViewportMetrics>
): TerritoryDisplayLayout[] {
  if (!layouts || layouts.length === 0) return [];

  const allPolyPts = layouts.flatMap((l) => [
    l.polygonAnchor,
    ...l.displayPolygons.flatMap((p) => p.coordinates),
  ]);
  const allLats = allPolyPts.map((p) => p.latitude);
  const allLngs = allPolyPts.map((p) => p.longitude);
  const arenaMinLat = Math.min(...allLats);
  const arenaMaxLat = Math.max(...allLats);
  const arenaMinLng = Math.min(...allLngs);
  const arenaMaxLng = Math.max(...allLngs);

  const widthDp = Math.max(240, viewport?.widthDp || 360);
  const heightDp = Math.max(240, viewport?.heightDp || 560);
  const compact = Boolean(viewport?.compact);
  const measuredSizes = viewport?.measuredLabelSizes;

  // Estimate visible angular span conservatively (wider span -> tighter screen separation) when map zoom isn't supplied yet
  const defaultSpanLat = Math.max((arenaMaxLat - arenaMinLat) * 1.45, MIN_ARENA_CAMERA_SPAN_DEG * 1.4);
  const defaultSpanLng = Math.max((arenaMaxLng - arenaMinLng) * 1.45, MIN_ARENA_CAMERA_SPAN_DEG * 1.4);
  const spanLatDeg = Math.max(viewport?.spanLatDeg || defaultSpanLat, 1e-5);
  const spanLngDeg = Math.max(viewport?.spanLngDeg || defaultSpanLng, 1e-5);

  const dpPerDegLng = widthDp / spanLngDeg;
  const dpPerDegLat = heightDp / spanLatDeg;
  const refLat = (arenaMinLat + arenaMaxLat) / 2;
  const refLng = (arenaMinLng + arenaMaxLng) / 2;

  const toScreenDp = (pt: { latitude: number; longitude: number }) => ({
    x: (pt.longitude - refLng) * dpPerDegLng,
    y: -(pt.latitude - refLat) * dpPerDegLat,
  });

  const toLatLng = (dp: { x: number; y: number }) => ({
    latitude: Number((refLat - dp.y / dpPerDegLat).toFixed(7)),
    longitude: Number((refLng + dp.x / dpPerDegLng).toFixed(7)),
  });

  const labelGapDp = compact ? 6 : 12;

  interface DraftDp {
    layout: TerritoryDisplayLayout;
    anchorDp: { x: number; y: number };
    polyBoxDp: Box2D;
    badgeW: number;
    badgeH: number;
    fitsInsideOwn: boolean;
  }

  const drafts: DraftDp[] = layouts.map((layout) => {
    const anchorDp = toScreenDp(layout.polygonAnchor);
    const polyPtsDp = layout.displayPolygons.flatMap((p) => p.coordinates.map(toScreenDp));
    const pxs = polyPtsDp.length > 0 ? polyPtsDp.map((p) => p.x) : [anchorDp.x];
    const pys = polyPtsDp.length > 0 ? polyPtsDp.map((p) => p.y) : [anchorDp.y];
    const polyBoxDp: Box2D = {
      minX: Math.min(...pxs),
      maxX: Math.max(...pxs),
      minY: Math.min(...pys),
      maxY: Math.max(...pys),
    };

    const { widthDp: badgeW, heightDp: badgeH } = estimateOwnerBadgeDpSize(
      layout,
      currentUserId,
      compact,
      measuredSizes
    );

    const polySpanW = polyBoxDp.maxX - polyBoxDp.minX;
    const polySpanH = polyBoxDp.maxY - polyBoxDp.minY;
    const fitsInsideOwn = polySpanW >= badgeW * 1.1 && polySpanH >= badgeH * 1.1;

    return { layout, anchorDp, polyBoxDp, badgeW, badgeH, fitsInsideOwn };
  });

  const makeMarkerRectDp = (cx: number, cy: number, w: number, h: number): Box2D => ({
    minX: cx - w / 2 - labelGapDp * 0.5,
    maxX: cx + w / 2 + labelGapDp * 0.5,
    minY: cy - h * 0.45 - labelGapDp * 0.5,
    maxY: cy + h * 0.55 + labelGapDp * 0.5,
  });

  // Largest polygons first (so #1 keeps center if large enough), then logged-in user, then others
  const placementOrder = [...drafts].sort((a, b) => {
    if (a.fitsInsideOwn !== b.fitsInsideOwn) return a.fitsInsideOwn ? -1 : 1;
    const aArea = a.layout.areaKm2 || 0;
    const bArea = b.layout.areaKm2 || 0;
    if (Math.abs(bArea - aArea) > 1e-9) return bArea - aArea;
    return a.layout.key.localeCompare(b.layout.key);
  });

  const placedLabelRects: Array<{ key: string; cx: number; cy: number; rect: Box2D }> = [];

  const collidesWithPlacedLabel = (candRect: Box2D) =>
    placedLabelRects.some((placed) => boxesOverlap(candRect, placed.rect));

  const coversAnySmallPolygon = (candRect: Box2D, selfKey: string) =>
    drafts.some((d) => {
      if (d.layout.key === selfKey && d.fitsInsideOwn) return false;
      const smallPolyBuffer: Box2D = {
        minX: d.anchorDp.x - 14,
        maxX: d.anchorDp.x + 14,
        minY: d.anchorDp.y - 14,
        maxY: d.anchorDp.y + 14,
      };
      return boxesOverlap(candRect, smallPolyBuffer);
    });

  const arenaCenterDp = toScreenDp({ latitude: refLat, longitude: refLng });
  const chosenCenterByKey = new Map<string, { x: number; y: number }>();

  for (let idx = 0; idx < placementOrder.length; idx++) {
    const cur = placementOrder[idx];
    const ax = cur.anchorDp.x;
    const ay = cur.anchorDp.y;

    if (cur.fitsInsideOwn) {
      const centerRect = makeMarkerRectDp(ax, ay, cur.badgeW, cur.badgeH);
      if (!collidesWithPlacedLabel(centerRect) && !coversAnySmallPolygon(centerRect, cur.layout.key)) {
        chosenCenterByKey.set(cur.layout.key, { x: ax, y: ay });
        placedLabelRects.push({ key: cur.layout.key, cx: ax, cy: ay, rect: centerRect });
        continue;
      }
    }

    // Bias outward radially from arena center so labels clear small polygons cleanly toward open map space
    const outDx = ax - arenaCenterDp.x;
    const outDy = ay - arenaCenterDp.y;
    const baseAngle =
      Math.hypot(outDx, outDy) > 4
        ? Math.atan2(outDy, outDx)
        : (idx * 2.3999632) % (2 * Math.PI);

    const minClearY = Math.max((cur.polyBoxDp.maxY - cur.polyBoxDp.minY) / 2, 10) + cur.badgeH * 0.55 + 14;
    const minClearX = Math.max((cur.polyBoxDp.maxX - cur.polyBoxDp.minX) / 2, 10) + cur.badgeW * 0.5 + 14;
    const baseClear = Math.max(Math.min(minClearX, minClearY), 46);

    const candidates: Array<{ x: number; y: number; rect: Box2D; distDp: number }> = [];
    for (let ring = 0; ring < 9; ring++) {
      const rX = minClearX * (ring === 0 ? 0.92 : 1) + ring * 26;
      const rY = minClearY * (ring === 0 ? 0.92 : 1) + ring * 22;
      const distRingBase = baseClear + ring * 26;
      for (let step = 0; step < 16; step++) {
        // Alternate symmetric angles around outward direction
        const signedIdx = step % 2 === 0 ? step / 2 : -Math.ceil(step / 2);
        const theta = baseAngle + (signedIdx * Math.PI) / 8;
        const cx = ax + Math.cos(theta) * Math.max(rX, distRingBase);
        const cy = ay + Math.sin(theta) * Math.max(rY, distRingBase);
        const rect = makeMarkerRectDp(cx, cy, cur.badgeW, cur.badgeH);
        candidates.push({ x: cx, y: cy, rect, distDp: Math.hypot(cx - ax, cy - ay) });
      }
    }

    const bestNonPolyCover = candidates.find(
      (c) => !collidesWithPlacedLabel(c.rect) && !coversAnySmallPolygon(c.rect, cur.layout.key)
    );
    const bestLabelClear = candidates.find((c) => !collidesWithPlacedLabel(c.rect));
    const chosen = bestNonPolyCover || bestLabelClear || candidates[0] || {
      x: ax,
      y: ay - cur.badgeH * 0.7,
      rect: makeMarkerRectDp(ax, ay - cur.badgeH * 0.7, cur.badgeW, cur.badgeH),
    };

    chosenCenterByKey.set(cur.layout.key, { x: chosen.x, y: chosen.y });
    placedLabelRects.push({ key: cur.layout.key, cx: chosen.x, cy: chosen.y, rect: chosen.rect });
  }

  return drafts.map((d) => {
    const chosenDp = chosenCenterByKey.get(d.layout.key) || d.anchorDp;
    const distMovedDp = Math.hypot(chosenDp.x - d.anchorDp.x, chosenDp.y - d.anchorDp.y);
    const isDisplaced = distMovedDp > 6;
    const displayCenter = isDisplaced ? toLatLng(chosenDp) : d.layout.polygonAnchor;

    return {
      ...d.layout,
      displayCenter,
      isDisplaced,
    };
  });
}

/**
 * Computes visual pin coordinate anchored inside each territory (delegates to unified arena layout).
 */
export function computeDisplayPinCoordinates(
  territories: TerritoryRecord[],
  currentUserId?: string,
  viewport?: Partial<ArenaViewportMetrics>
): Map<string, { latitude: number; longitude: number }> {
  const layouts = computeArenaTerritoryLayouts(
    territories as EnrichedTerritoryRecord[],
    currentUserId,
    undefined,
    viewport
  );
  const map = new Map<string, { latitude: number; longitude: number }>();
  layouts.forEach((l) => map.set(l.key, l.displayCenter));
  return map;
}

/**
 * Legacy helper name aliasing the compact unified Territory Arena layout builder.
 */
export function computeNonOverlappingTerritoryLayouts(
  territories: EnrichedTerritoryRecord[],
  currentUserId?: string,
  topRankedUserId?: string
): TerritoryDisplayLayout[] {
  return computeArenaTerritoryLayouts(territories, currentUserId, topRankedUserId);
}

/**
 * Converts all MultiPolygon parts of a logical territory into Android/Web-safe polygon rings
 * preserving exact original GeoJSON / boundary vertices and validated interior holes.
 */
export function toOrganicPolygonParts(territory: TerritoryRecord): TerritoryPolygonPart[] {
  const parts = getTerritoryPolygonParts(territory);
  return parts
    .map((part) => {
      const cleanOuter = deduplicateClosedRing(part.coordinates);
      if (cleanOuter.length < 3) {
        return { coordinates: [], holes: [] };
      }

      const validHoles = part.holes
        .map((h) => deduplicateClosedRing(h))
        .filter((h) => h.length >= 3 && h.every((pt) => isPointInLatLngPolygon(pt, cleanOuter)));

      return {
        coordinates: cleanOuter,
        holes: validHoles,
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
 * Collects readable framing coordinates for a single territory layout inside the arena.
 */
export function buildOwnerFocusCoordinates(
  layout: TerritoryDisplayLayout
): { latitude: number; longitude: number }[] {
  const pts: { latitude: number; longitude: number }[] = [
    layout.polygonAnchor,
    layout.displayCenter,
  ];
  for (const part of layout.displayPolygons) {
    pts.push(...part.coordinates);
  }
  const lats = pts.map((p) => p.latitude);
  const lngs = pts.map((p) => p.longitude);
  const minLat = Math.min(...lats);
  const maxLat = Math.max(...lats);
  const minLng = Math.min(...lngs);
  const maxLng = Math.max(...lngs);
  const midLat = (minLat + maxLat) / 2;
  const midLng = (minLng + maxLng) / 2;

  if (maxLat - minLat < MIN_ARENA_CAMERA_SPAN_DEG || maxLng - minLng < MIN_ARENA_CAMERA_SPAN_DEG) {
    const half = MIN_ARENA_CAMERA_SPAN_DEG / 2;
    pts.push(
      { latitude: midLat - half, longitude: midLng - half },
      { latitude: midLat + half, longitude: midLng + half }
    );
  }
  return pts;
}

/**
 * Collects framing coordinates covering EVERY territory inside the unified Territory Arena.
 * When `centerOnLayout` is provided (e.g. after transitioning to the logged-in user),
 * mirrors arena bounds around `centerOnLayout.displayCenter` so the target owner sits centered
 * while all other territories in the arena remain visible in the same viewport.
 */
export function buildArenaFrameCoordinates(
  layouts: TerritoryDisplayLayout[],
  centerOnLayout?: TerritoryDisplayLayout | null
): { latitude: number; longitude: number }[] {
  if (!layouts || layouts.length === 0) return [];

  const allPoints: { latitude: number; longitude: number }[] = [];
  for (const l of layouts) {
    allPoints.push(l.polygonAnchor, l.displayCenter);
    for (const part of l.displayPolygons) {
      allPoints.push(...part.coordinates);
    }
  }
  if (allPoints.length === 0) return [];

  const lats = allPoints.map((p) => p.latitude);
  const lngs = allPoints.map((p) => p.longitude);
  const minLat = Math.min(...lats);
  const maxLat = Math.max(...lats);
  const minLng = Math.min(...lngs);
  const maxLng = Math.max(...lngs);

  if (centerOnLayout) {
    const ctr = centerOnLayout.displayCenter || centerOnLayout.polygonAnchor;
    const halfLat = Math.max(
      MIN_ARENA_CAMERA_SPAN_DEG / 2,
      Math.abs(maxLat - ctr.latitude),
      Math.abs(ctr.latitude - minLat)
    );
    const halfLng = Math.max(
      MIN_ARENA_CAMERA_SPAN_DEG / 2,
      Math.abs(maxLng - ctr.longitude),
      Math.abs(ctr.longitude - minLng)
    );
    return [
      { latitude: ctr.latitude - halfLat, longitude: ctr.longitude - halfLng },
      { latitude: ctr.latitude + halfLat, longitude: ctr.longitude + halfLng },
    ];
  }

  const midLat = (minLat + maxLat) / 2;
  const midLng = (minLng + maxLng) / 2;
  if (maxLat - minLat < MIN_ARENA_CAMERA_SPAN_DEG || maxLng - minLng < MIN_ARENA_CAMERA_SPAN_DEG) {
    const half = MIN_ARENA_CAMERA_SPAN_DEG / 2;
    allPoints.push(
      { latitude: midLat - half, longitude: midLng - half },
      { latitude: midLat + half, longitude: midLng + half }
    );
  }
  return allPoints;
}

export interface ArenaCameraSequencePlan {
  empty: boolean;
  initialLayout: TerritoryDisplayLayout | null;
  delayedTargetLayout: TerritoryDisplayLayout | null;
  isCurrentUserRankOne: boolean;
  delayMs: number;
}

/**
 * Plans the initial Territory Arena camera sequence:
 * 1. Always starts focused on the #1 ranked territory owner (by captured area).
 * 2. If logged-in user owns a territory and is not #1, schedules a ~2s transition centering the user
 *    inside the complete arena where all owners stay visible.
 * 3. If logged-in user is already #1, avoids any redundant delayed jump.
 */
export function planInitialArenaCameraSequence(params: {
  layouts: TerritoryDisplayLayout[];
  topRankedUserId?: string;
  currentUserId?: string;
}): ArenaCameraSequencePlan {
  const { layouts, topRankedUserId, currentUserId } = params;
  if (!layouts || layouts.length === 0) {
    return {
      empty: true,
      initialLayout: null,
      delayedTargetLayout: null,
      isCurrentUserRankOne: false,
      delayMs: TERRITORY_CAMERA_TRANSITION_DELAY_MS,
    };
  }

  const initialLayout =
    (topRankedUserId &&
      layouts.find((l) => String(l.territory.ownerId) === String(topRankedUserId))) ||
    layouts[0];

  const myLayout = currentUserId
    ? layouts.find((l) => String(l.territory.ownerId) === String(currentUserId)) || null
    : null;

  const isCurrentUserRankOne = Boolean(
    currentUserId && String(initialLayout.territory.ownerId) === String(currentUserId)
  );

  return {
    empty: false,
    initialLayout,
    delayedTargetLayout: !isCurrentUserRankOne && myLayout ? myLayout : null,
    isCurrentUserRankOne,
    delayMs: TERRITORY_CAMERA_TRANSITION_DELAY_MS,
  };
}

/**
 * Executes the initial Arena camera sequence with strict unmount/blur cancellation safety.
 */
export function scheduleArenaCameraSequence(params: {
  plan: ArenaCameraSequencePlan;
  onInitialFocus: (layout: TerritoryDisplayLayout, isAlreadyRankOne: boolean) => void;
  onDelayedTransition: (targetLayout: TerritoryDisplayLayout) => void;
  isCancelled: () => boolean;
}): () => void {
  const { plan, onInitialFocus, onDelayedTransition, isCancelled } = params;
  if (plan.empty || !plan.initialLayout || isCancelled()) {
    return () => {};
  }

  onInitialFocus(plan.initialLayout, plan.isCurrentUserRankOne);

  if (!plan.delayedTargetLayout) {
    return () => {};
  }

  let timer: ReturnType<typeof setTimeout> | null = setTimeout(() => {
    timer = null;
    if (isCancelled()) return;
    onDelayedTransition(plan.delayedTargetLayout!);
  }, plan.delayMs);

  return () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };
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
 * Clean, label-free dark cartographic Google Maps styling for PROVIDER_GOOGLE on Android/iOS.
 * Hides all road names, localities, cities, neighbourhoods, admin labels, POIs, businesses,
 * buildings, and transit labels while preserving road hierarchy, parks (dark green), and water (dark blue/teal).
 */
export const DARK_GOOGLE_MAP_STYLE = [
  // Base dark charcoal/black land geometry
  { elementType: 'geometry', stylers: [{ color: '#0A0D0E' }] },
  // Global suppression of all map text labels and icons
  { elementType: 'labels', stylers: [{ visibility: 'off' }] },
  { elementType: 'labels.icon', stylers: [{ visibility: 'off' }] },
  { elementType: 'labels.text', stylers: [{ visibility: 'off' }] },

  // Explicit category label suppression for consistent Android Google Maps behavior
  { featureType: 'administrative', elementType: 'labels', stylers: [{ visibility: 'off' }] },
  { featureType: 'administrative.country', elementType: 'labels', stylers: [{ visibility: 'off' }] },
  { featureType: 'administrative.province', elementType: 'labels', stylers: [{ visibility: 'off' }] },
  { featureType: 'administrative.locality', elementType: 'labels', stylers: [{ visibility: 'off' }] },
  { featureType: 'administrative.neighborhood', elementType: 'labels', stylers: [{ visibility: 'off' }] },
  { featureType: 'administrative.land_parcel', stylers: [{ visibility: 'off' }] },
  { featureType: 'administrative', elementType: 'geometry.stroke', stylers: [{ color: '#1E272A' }] },

  // Subtle dark charcoal land layers
  { featureType: 'landscape', elementType: 'geometry', stylers: [{ color: '#0B0F10' }] },
  { featureType: 'landscape.man_made', elementType: 'geometry', stylers: [{ color: '#0E1315' }] },
  { featureType: 'landscape.natural', elementType: 'geometry', stylers: [{ color: '#090D0E' }] },
  { featureType: 'landscape.natural.landcover', elementType: 'geometry', stylers: [{ color: '#0C1A12' }] },
  { featureType: 'landscape.natural.terrain', elementType: 'geometry', stylers: [{ color: '#0C1712' }] },

  // Hide POIs/business/attraction labels; keep parks in restrained dark green
  { featureType: 'poi', elementType: 'labels', stylers: [{ visibility: 'off' }] },
  { featureType: 'poi', elementType: 'geometry', stylers: [{ color: '#0E1416' }] },
  { featureType: 'poi.business', stylers: [{ visibility: 'off' }] },
  { featureType: 'poi.attraction', elementType: 'labels', stylers: [{ visibility: 'off' }] },
  { featureType: 'poi.park', elementType: 'geometry', stylers: [{ color: '#0F2418' }] },
  { featureType: 'poi.park', elementType: 'labels', stylers: [{ visibility: 'off' }] },

  // Retain road geometry and clear subtle grey hierarchy with zero road-name labels
  { featureType: 'road', elementType: 'labels', stylers: [{ visibility: 'off' }] },
  { featureType: 'road', elementType: 'geometry.fill', stylers: [{ color: '#1E2528' }] },
  { featureType: 'road', elementType: 'geometry.stroke', stylers: [{ color: '#101517' }] },
  { featureType: 'road.local', elementType: 'geometry.fill', stylers: [{ color: '#192023' }] },
  { featureType: 'road.arterial', elementType: 'geometry.fill', stylers: [{ color: '#273136' }] },
  { featureType: 'road.highway', elementType: 'geometry.fill', stylers: [{ color: '#334046' }] },
  { featureType: 'road.highway', elementType: 'geometry.stroke', stylers: [{ color: '#182024' }] },
  { featureType: 'road.highway.controlled_access', elementType: 'geometry.fill', stylers: [{ color: '#3A4950' }] },

  // Hide transit labels & stations; keep rail geometry muted
  { featureType: 'transit', elementType: 'labels', stylers: [{ visibility: 'off' }] },
  { featureType: 'transit', elementType: 'geometry', stylers: [{ color: '#141B1E' }] },
  { featureType: 'transit.station', stylers: [{ visibility: 'off' }] },

  // Retain rivers, lakes, and water bodies in dark blue/teal with zero text labels
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#0C2530' }] },
  { featureType: 'water', elementType: 'labels', stylers: [{ visibility: 'off' }] },
];
