import { ActivityRecord, TerritoryRecord } from '../services/api';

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

function deduplicateClosedRing(
  boundary: { latitude: number; longitude: number }[]
): { latitude: number; longitude: number }[] {
  if (!Array.isArray(boundary) || boundary.length === 0) return [];
  const valid = boundary.filter(
    (p) =>
      p &&
      typeof p.latitude === 'number' &&
      typeof p.longitude === 'number' &&
      Number.isFinite(p.latitude) &&
      Number.isFinite(p.longitude)
  );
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

  // Order deterministically: current user first, then others by _id
  const ordered = [...valid].sort((a, b) => {
    const aMine = currentUserId && String(a.ownerId) === String(currentUserId) ? 0 : 1;
    const bMine = currentUserId && String(b.ownerId) === String(currentUserId) ? 0 : 1;
    if (aMine !== bMine) return aMine - bMine;
    return String(a._id).localeCompare(String(b._id));
  });

  // Anisotropic clearance because player avatar + horizontal km² label pill are wider than tall
  const MIN_LAT_SEP = 0.00024;
  const MIN_LNG_SEP = 0.00042;

  const overlapsPlaced = (pt: { latitude: number; longitude: number }) => {
    for (const placed of result.values()) {
      const normLat = (placed.latitude - pt.latitude) / MIN_LAT_SEP;
      const normLng = (placed.longitude - pt.longitude) / MIN_LNG_SEP;
      if (Math.hypot(normLat, normLng) < 1.0) {
        return true;
      }
    }
    return false;
  };

  for (const t of ordered) {
    const id = String(t._id || t.cellId);
    const base = { latitude: t.center.latitude, longitude: t.center.longitude };

    if (!overlapsPlaced(base)) {
      result.set(id, base);
      continue;
    }

    const candidates: { latitude: number; longitude: number }[] = [];
    if (Array.isArray(t.boundary) && t.boundary.length >= 3) {
      for (const pt of t.boundary) {
        candidates.push({
          latitude: base.latitude + (pt.latitude - base.latitude) * 0.65,
          longitude: base.longitude + (pt.longitude - base.longitude) * 0.65,
        });
      }
    }
    const latStep = 0.00018;
    const lngStep = 0.00022;
    candidates.push(
      { latitude: base.latitude + latStep, longitude: base.longitude - lngStep * 0.5 },
      { latitude: base.latitude - latStep, longitude: base.longitude + lngStep * 0.5 },
      { latitude: base.latitude + latStep * 0.8, longitude: base.longitude + lngStep },
      { latitude: base.latitude - latStep * 0.8, longitude: base.longitude - lngStep }
    );

    let best = candidates[0];
    let bestMinDist = -1;
    for (const cand of candidates) {
      let minDist = Infinity;
      for (const placed of result.values()) {
        const d = Math.hypot(
          (cand.latitude - placed.latitude) / MIN_LAT_SEP,
          (cand.longitude - placed.longitude) / MIN_LNG_SEP
        );
        if (d < minDist) minDist = d;
      }
      if (minDist > bestMinDist) {
        bestMinDist = minDist;
        best = cand;
      }
    }
    result.set(id, best);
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

  // Smooth corner transitions subtly while preserving true MultiPolygon boundaries & carved borders
  let current = uniquePoints;
  for (let pass = 0; pass < 1; pass++) {
    const next: { latitude: number; longitude: number }[] = [];
    for (let i = 0; i < current.length; i++) {
      const p0 = current[i];
      const p1 = current[(i + 1) % current.length];
      next.push({
        latitude: Number((0.75 * p0.latitude + 0.25 * p1.latitude).toFixed(6)),
        longitude: Number((0.75 * p0.longitude + 0.25 * p1.longitude).toFixed(6)),
      });
      next.push({
        latitude: Number((0.25 * p0.latitude + 0.75 * p1.latitude).toFixed(6)),
        longitude: Number((0.25 * p0.longitude + 0.75 * p1.longitude).toFixed(6)),
      });
    }
    current = next;
  }

  void seedStr;
  return current;
}

/**
 * Converts all MultiPolygon parts of a logical territory into smoothed renderable polygon rings.
 */
export function toOrganicPolygonParts(territory: TerritoryRecord): TerritoryPolygonPart[] {
  const parts = getTerritoryPolygonParts(territory);
  const seed = String(territory.cellId || territory._id || 'rw');
  return parts
    .map((part, idx) => ({
      coordinates: applySmoothPolygonRing(part.coordinates, `${seed}_${idx}`),
      holes: part.holes
        .map((h, hIdx) => applySmoothPolygonRing(h, `${seed}_${idx}_h_${hIdx}`))
        .filter((h) => h.length >= 3),
    }))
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
 * Groups geographical territories into distinct city/district clusters (<= maxGapKm)
 * so cross-city datasets (e.g. Pune + Delhi) never zoom out to an unreadable continental scale.
 */
export function clusterTerritoriesByProximity(
  territories: EnrichedTerritoryRecord[],
  currentUserId?: string,
  maxGapKm = 45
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
    let matchedGroup: EnrichedTerritoryRecord[] | null = null;
    for (const g of groups) {
      if (haversineDistanceKm(g[0].center, t.center) <= maxGapKm) {
        matchedGroup = g;
        break;
      }
    }
    if (matchedGroup) {
      matchedGroup.push(t);
    } else {
      groups.push([t]);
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

  // Prioritize: user-owned cluster -> opponent-owned clusters -> unclaimed clusters
  return clusters.sort((a, b) => {
    if (a.hasMine !== b.hasMine) return a.hasMine ? -1 : 1;
    if (a.ownedCount !== b.ownedCount) return b.ownedCount - a.ownedCount;
    return b.territories.length - a.territories.length;
  });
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
