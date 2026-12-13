import { Router, Request, Response } from 'express';
import mongoose from 'mongoose';
import { MultiPolygon } from 'polygon-clipping';
import { requireAuth, AuthenticatedRequest } from '../middleware/authMiddleware';
import { Territory } from '../models/Territory';
import { Activity } from '../models/Activity';
import { User } from '../models/User';
import {
  MIN_TERRITORY_RUN_DISTANCE_KM,
  buildProportionalRouteTerritory,
  validateRunForTerritory,
} from '../utils/geoGrid';
import {
  MIN_TERRITORY_AREA_KM2,
  buildTerritoryMetrics,
  calculateMultiPolygonAreaKm2,
  differenceMultiPolygons,
  extractMultiPolygonFromRecord,
  intersectAreaKm2,
  multiPolygonFromLatLngBoundary,
  multiPolygonIntersectsViewport,
  normalizeComparableAreaKm2,
  rankTerritoryOwnersByArea,
  unionMultiPolygons,
} from '../utils/territoryGeometry';

export const territoryRouter = Router();

export function getUserTerritoryCellId(userId: string): string {
  return `user_${userId}`;
}

/**
 * Serializes territory write operations (claim, auto-sync, legacy consolidation, deletion recalculation)
 * so concurrent requests never race or produce duplicate territory records for the same owner.
 */
let territoryMutationChain: Promise<void> = Promise.resolve();
function withTerritoryLock<T>(fn: () => Promise<T>): Promise<T> {
  const result = territoryMutationChain.then(fn, fn);
  territoryMutationChain = result.then(
    () => undefined,
    () => undefined
  );
  return result;
}

/**
 * Normalizes a Territory record for API clients with full MultiPolygon geometry,
 * polygons[], primary boundary[], interior anchor center, and cumulative areaKm2.
 */
function formatTerritoryForClient(t: any) {
  const multiPoly = extractMultiPolygonFromRecord(t);
  const metrics = buildTerritoryMetrics(multiPoly);

  const fallbackCenter =
    t.center && typeof t.center.latitude === 'number' && typeof t.center.longitude === 'number'
      ? { latitude: Number(t.center.latitude), longitude: Number(t.center.longitude) }
      : { latitude: 28.6139, longitude: 77.209 };

  return {
    _id: String(t._id),
    cellId:
      t.cellId ||
      (t.ownerId ? getUserTerritoryCellId(String(t.ownerId)) : `cell_${String(t._id)}`),
    ownerId: t.ownerId ? String(t.ownerId) : '',
    ownerName: t.ownerName || t.name || 'Unclaimed',
    ownerUsername: t.ownerUsername || 'unclaimed',
    center: metrics ? metrics.center : fallbackCenter,
    boundary: metrics ? metrics.boundary : [],
    polygons: metrics ? metrics.polygons : [],
    ...(metrics ? { geometry: metrics.geometry } : {}),
    areaKm2: metrics
      ? metrics.areaKm2
      : typeof t.areaKm2 === 'number' && Number.isFinite(t.areaKm2)
        ? t.areaKm2
        : null,
    polygonsCount: metrics ? metrics.polygonsCount : Number(t.polygonsCount || 0),
    score: t.score || 100,
    defenseCount: t.defenseCount || 0,
    capturedAt: t.capturedAt || t.updatedAt || t.createdAt || new Date(),
  };
}

/**
 * Idempotently merges any legacy multi-document territories belonging to the same user
 * into that user's single logical territory (`user_<ownerId>`), preserving all captured land,
 * score, and defense history without deleting user activities.
 */
async function consolidateLegacyTerritories(): Promise<void> {
  const allDocs = await Territory.find({ ownerId: { $ne: null } })
    .sort({ capturedAt: 1, createdAt: 1 })
    .lean();

  if (allDocs.length === 0) return;

  const docsByOwner = new Map<string, any[]>();
  for (const doc of allDocs) {
    if (!doc?.ownerId) continue;
    const uid = String(doc.ownerId);
    const list = docsByOwner.get(uid) || [];
    list.push(doc);
    docsByOwner.set(uid, list);
  }

  let consolidatedAnyLegacy = false;

  for (const [uid, docs] of docsByOwner.entries()) {
    const canonicalCellId = getUserTerritoryCellId(uid);
    const alreadyCanonical =
      docs.length === 1 &&
      docs[0].cellId === canonicalCellId &&
      docs[0].geometry?.type === 'MultiPolygon' &&
      Array.isArray(docs[0].geometry?.coordinates) &&
      docs[0].geometry.coordinates.length > 0 &&
      typeof docs[0].areaKm2 === 'number';

    if (alreadyCanonical) {
      continue;
    }

    consolidatedAnyLegacy = true;

    const geoms: MultiPolygon[] = docs
      .map(extractMultiPolygonFromRecord)
      .filter((g) => g.length > 0);

    const merged = unionMultiPolygons(geoms);
    const metrics = buildTerritoryMetrics(merged);

    if (!metrics) {
      await Territory.deleteMany({ ownerId: docs[0].ownerId });
      continue;
    }

    const latestDoc = [...docs].sort(
      (a, b) =>
        new Date(b.capturedAt || b.updatedAt || b.createdAt || 0).getTime() -
        new Date(a.capturedAt || a.updatedAt || a.createdAt || 0).getTime()
    )[0];

    const totalScore = Math.max(
      100,
      docs.reduce((acc, d) => acc + Number(d.score || 100), 0)
    );
    const totalDefenseCount = Math.max(
      1,
      docs.reduce((acc, d) => acc + Number(d.defenseCount || 1), 0)
    );

    // Ensure cellId uniqueness cleanly before updating
    const existingCanonical = docs.find((d) => d.cellId === canonicalCellId);
    if (existingCanonical) {
      await Territory.updateOne(
        { _id: existingCanonical._id },
        {
          $set: {
            cellId: canonicalCellId,
            ownerId: latestDoc.ownerId,
            ownerName: latestDoc.ownerName || 'Runner',
            ownerUsername: latestDoc.ownerUsername || 'runner',
            center: metrics.center,
            boundary: metrics.boundary,
            geometry: metrics.geometry,
            areaKm2: metrics.areaKm2,
            polygonsCount: metrics.polygonsCount,
            score: totalScore,
            defenseCount: totalDefenseCount,
            capturedAt: latestDoc.capturedAt || new Date(),
            lastActivityId: latestDoc.lastActivityId,
          },
        }
      );
      await Territory.deleteMany({
        ownerId: latestDoc.ownerId,
        _id: { $ne: existingCanonical._id },
      });
    } else {
      await Territory.create({
        cellId: canonicalCellId,
        ownerId: latestDoc.ownerId,
        ownerName: latestDoc.ownerName || 'Runner',
        ownerUsername: latestDoc.ownerUsername || 'runner',
        center: metrics.center,
        boundary: metrics.boundary,
        geometry: metrics.geometry,
        areaKm2: metrics.areaKm2,
        polygonsCount: metrics.polygonsCount,
        score: totalScore,
        defenseCount: totalDefenseCount,
        capturedAt: latestDoc.capturedAt || new Date(),
        lastActivityId: latestDoc.lastActivityId,
      });
      await Territory.deleteMany({
        ownerId: latestDoc.ownerId,
        cellId: { $ne: canonicalCellId },
      });
    }
  }

  // Resolve any residual cross-owner overlap created when legacy multi-cell records were consolidated
  if (consolidatedAnyLegacy) {
    const consolidatedDocs = await Territory.find({ ownerId: { $ne: null } })
      .sort({ capturedAt: 1, updatedAt: 1, createdAt: 1 })
      .exec();

    const newerGeoms: MultiPolygon[] = [];
    for (let i = consolidatedDocs.length - 1; i >= 0; i--) {
      const doc = consolidatedDocs[i];
      const docGeom = extractMultiPolygonFromRecord(doc);
      if (docGeom.length === 0) {
        await Territory.deleteOne({ _id: doc._id });
        continue;
      }

      if (newerGeoms.length > 0) {
        const hasOverlap = newerGeoms.some(
          (ng) => intersectAreaKm2(docGeom, ng) > MIN_TERRITORY_AREA_KM2
        );
        if (hasOverlap) {
          const clippedGeom = differenceMultiPolygons(docGeom, newerGeoms);
          const clippedMetrics = buildTerritoryMetrics(clippedGeom);
          if (!clippedMetrics || clippedMetrics.areaKm2 < MIN_TERRITORY_AREA_KM2) {
            await Territory.deleteOne({ _id: doc._id });
            continue;
          }
          doc.center = clippedMetrics.center;
          doc.boundary = clippedMetrics.boundary;
          doc.geometry = clippedMetrics.geometry;
          doc.areaKm2 = clippedMetrics.areaKm2;
          doc.polygonsCount = clippedMetrics.polygonsCount;
          await doc.save();
          newerGeoms.push(clippedMetrics.geometry.coordinates);
          continue;
        }
      }

      newerGeoms.push(docGeom);
    }
  }
}

/**
 * Evaluates a single valid Activity against the runner's unified territory:
 * - Builds the newly captured polygon around this run's genuine GPS coordinates.
 * - Preserves rival ownership and subtracts conquered overlaps from rivals.
 * - Creates or expands/merges the runner's single logical Territory (maintaining disconnected
 *   islands as a MultiPolygon inside the same record).
 */
async function evaluateActivityToUnifiedTerritory(activity: any, user: any): Promise<{
  claimedCount: number;
  conqueredCount: number;
  reinforcedCount: number;
  pointsEarned: number;
  territories: any[];
}> {
  const uid = String(user._id);
  const canonicalCellId = getUserTerritoryCellId(uid);
  const route = Array.isArray(activity.routeCoordinates) ? activity.routeCoordinates : [];
  const proportional = buildProportionalRouteTerritory(route, activity.distanceKm, uid);

  if (!proportional) {
    return { claimedCount: 0, conqueredCount: 0, reinforcedCount: 0, pointsEarned: 0, territories: [] };
  }

  const runMultiPoly = multiPolygonFromLatLngBoundary(proportional.boundary);
  if (runMultiPoly.length === 0) {
    return { claimedCount: 0, conqueredCount: 0, reinforcedCount: 0, pointsEarned: 0, territories: [] };
  }

  // Ensure no legacy duplicates remain before evaluating ownership changes
  await consolidateLegacyTerritories();

  // 1. Handle rival ownership and takeover where newly captured geometry overlaps another player
  const rivals = await Territory.find({ ownerId: { $ne: user._id } });
  let conqueredCount = 0;

  for (const rival of rivals) {
    if (!rival.ownerId) continue;
    const rivalGeom = extractMultiPolygonFromRecord(rival);
    if (rivalGeom.length === 0) continue;

    const overlapArea = intersectAreaKm2(rivalGeom, runMultiPoly);
    if (overlapArea <= MIN_TERRITORY_AREA_KM2) {
      continue;
    }

    conqueredCount += 1;
    const remainingRivalGeom = differenceMultiPolygons(rivalGeom, [runMultiPoly]);
    const remainingMetrics = buildTerritoryMetrics(remainingRivalGeom);

    if (remainingMetrics && remainingMetrics.areaKm2 >= MIN_TERRITORY_AREA_KM2) {
      rival.center = remainingMetrics.center;
      rival.boundary = remainingMetrics.boundary;
      rival.geometry = remainingMetrics.geometry;
      rival.areaKm2 = remainingMetrics.areaKm2;
      rival.polygonsCount = remainingMetrics.polygonsCount;
      await rival.save();
    } else {
      await Territory.deleteOne({ _id: rival._id });
    }
  }

  // 2. Create or update the runner's ONE logical Territory
  const ownerDisplayName = user.fullName || user.name || 'Runner';
  const ownerHandle =
    user.username || (user.email && String(user.email).includes('@') ? String(user.email).split('@')[0] : 'runner');

  const existingMine = await Territory.findOne({ ownerId: user._id });

  let claimedCount = 0;
  let reinforcedCount = 0;
  let pointsEarned = 0;
  let savedTerritory: any;

  if (!existingMine) {
    const metrics = buildTerritoryMetrics(runMultiPoly);
    if (!metrics) {
      return { claimedCount: 0, conqueredCount: 0, reinforcedCount: 0, pointsEarned: 0, territories: [] };
    }

    claimedCount = 1;
    pointsEarned = 100 + conqueredCount * 150;

    savedTerritory = await Territory.create({
      cellId: canonicalCellId,
      ownerId: user._id,
      ownerName: ownerDisplayName,
      ownerUsername: ownerHandle,
      center: metrics.center,
      boundary: metrics.boundary,
      geometry: metrics.geometry,
      areaKm2: metrics.areaKm2,
      polygonsCount: metrics.polygonsCount,
      score: pointsEarned,
      defenseCount: 1,
      capturedAt: activity.completedAt || new Date(),
      lastActivityId: activity._id,
    });
  } else {
    const existingGeom = extractMultiPolygonFromRecord(existingMine);
    const mergedGeom = unionMultiPolygons([existingGeom, runMultiPoly]);
    const metrics = buildTerritoryMetrics(mergedGeom);

    if (!metrics) {
      return { claimedCount: 0, conqueredCount: 0, reinforcedCount: 0, pointsEarned: 0, territories: [] };
    }

    reinforcedCount = 1;
    pointsEarned = 25 + conqueredCount * 150;

    existingMine.cellId = canonicalCellId;
    existingMine.ownerName = ownerDisplayName;
    existingMine.ownerUsername = ownerHandle;
    existingMine.center = metrics.center;
    existingMine.boundary = metrics.boundary;
    existingMine.geometry = metrics.geometry;
    existingMine.areaKm2 = metrics.areaKm2;
    existingMine.polygonsCount = metrics.polygonsCount;
    existingMine.defenseCount += 1;
    existingMine.score += pointsEarned;
    existingMine.capturedAt = activity.completedAt || new Date();
    existingMine.lastActivityId = activity._id as any;
    await existingMine.save();
    savedTerritory = existingMine;
  }

  await Activity.updateOne({ _id: activity._id }, { $set: { territoryEvaluated: true } });

  return {
    claimedCount,
    conqueredCount,
    reinforcedCount,
    pointsEarned,
    territories: savedTerritory ? [formatTerritoryForClient(savedTerritory)] : [],
  };
}

/**
 * Rebuilds a single user's unified Territory cleanly from their remaining qualifying activities
 * (used safely after activity deletion so deleted runs shrink or remove the user's owned territory
 * without recreating duplicates or reclaiming land conquered later by rival players).
 */
export async function recalculateTerritoriesForUser(userId: string): Promise<void> {
  if (!userId || !mongoose.Types.ObjectId.isValid(userId)) {
    return;
  }

  return withTerritoryLock(async () => {
    const user = await User.findById(userId).lean();
    if (!user) {
      return;
    }

    const uid = String(user._id);
    const canonicalCellId = getUserTerritoryCellId(uid);
    const ownerDisplayName = (user as any).fullName || (user as any).name || 'Runner';
    const ownerHandle =
      user.username ||
      (user.email && String(user.email).includes('@') ? String(user.email).split('@')[0] : 'runner');

    const remainingRuns = await Activity.find({
      userId: user._id,
      completedAt: { $ne: null },
      distanceKm: { $gte: MIN_TERRITORY_RUN_DISTANCE_KM },
    })
      .sort({ completedAt: 1 })
      .lean();

    const validRuns: any[] = [];
    for (const run of remainingRuns) {
      const check = validateRunForTerritory({
        distanceKm: run.distanceKm,
        durationSeconds: run.durationSeconds,
        routeCoordinates: run.routeCoordinates,
      });
      if (check.isValid) {
        validRuns.push(run);
      }
    }

    if (validRuns.length === 0) {
      await Territory.deleteMany({ ownerId: user._id });
      return;
    }

    // Preserve any land conquered more recently by rival players
    const rivalTerritories = await Territory.find({ ownerId: { $ne: user._id } })
      .select('geometry boundary capturedAt')
      .lean();

    const perRunGeoms: MultiPolygon[] = [];
    const evaluatedActivityIds: any[] = [];

    for (const run of validRuns) {
      const route = Array.isArray(run.routeCoordinates) ? run.routeCoordinates : [];
      const proportional = buildProportionalRouteTerritory(route, run.distanceKm, uid);
      if (!proportional) continue;

      let runGeom = multiPolygonFromLatLngBoundary(proportional.boundary);
      if (runGeom.length === 0) continue;

      const runTime = new Date(run.completedAt || run.createdAt || 0).getTime();
      const newerRivalClips: MultiPolygon[] = [];
      for (const rival of rivalTerritories) {
        const rivalTime = new Date(rival.capturedAt || 0).getTime();
        if (rivalTime > runTime) {
          const rGeom = extractMultiPolygonFromRecord(rival);
          if (rGeom.length > 0) newerRivalClips.push(rGeom);
        }
      }
      if (newerRivalClips.length > 0) {
        runGeom = differenceMultiPolygons(runGeom, newerRivalClips);
      }

      if (runGeom.length > 0) {
        perRunGeoms.push(runGeom);
        evaluatedActivityIds.push(run._id);
      }
    }

    const mergedGeom = unionMultiPolygons(perRunGeoms);
    const metrics = buildTerritoryMetrics(mergedGeom);

    if (!metrics) {
      await Territory.deleteMany({ ownerId: user._id });
      return;
    }

    const latestRun = validRuns[validRuns.length - 1];
    const defenseCount = evaluatedActivityIds.length;
    const score = 100 + Math.max(0, defenseCount - 1) * 25;

    const existingDocs = await Territory.find({ ownerId: user._id }).lean();
    const canonicalDoc = existingDocs.find((d: any) => d.cellId === canonicalCellId);

    if (canonicalDoc) {
      await Territory.updateOne(
        { _id: canonicalDoc._id },
        {
          $set: {
            cellId: canonicalCellId,
            ownerId: user._id,
            ownerName: ownerDisplayName,
            ownerUsername: ownerHandle,
            center: metrics.center,
            boundary: metrics.boundary,
            geometry: metrics.geometry,
            areaKm2: metrics.areaKm2,
            polygonsCount: metrics.polygonsCount,
            score,
            defenseCount,
            capturedAt: latestRun.completedAt || new Date(),
            lastActivityId: latestRun._id,
          },
        }
      );
      await Territory.deleteMany({
        ownerId: user._id,
        _id: { $ne: canonicalDoc._id },
      });
    } else {
      await Territory.create({
        cellId: canonicalCellId,
        ownerId: user._id,
        ownerName: ownerDisplayName,
        ownerUsername: ownerHandle,
        center: metrics.center,
        boundary: metrics.boundary,
        geometry: metrics.geometry,
        areaKm2: metrics.areaKm2,
        polygonsCount: metrics.polygonsCount,
        score,
        defenseCount,
        capturedAt: latestRun.completedAt || new Date(),
        lastActivityId: latestRun._id,
      });
      await Territory.deleteMany({
        ownerId: user._id,
        cellId: { $ne: canonicalCellId },
      });
    }

    if (evaluatedActivityIds.length > 0) {
      await Activity.updateMany(
        { _id: { $in: evaluatedActivityIds } },
        { $set: { territoryEvaluated: true } }
      );
    }
  });
}

/**
 * Consolidates legacy multi-doc territories and evaluates pending genuine completed activities
 * belonging to verified RunWars users into unified per-user logical territories.
 */
async function syncQualifyingActivitiesToTerritories(): Promise<void> {
  return withTerritoryLock(async () => {
    try {
      await consolidateLegacyTerritories();

      const users = await User.find({ isVerified: { $ne: false } })
        .select('_id fullName name username email')
        .lean();
      if (users.length === 0) return;

      const userMap = new Map(users.map((u: any) => [String(u._id), u]));
      const userIds = users.map((u: any) => u._id);

      const pendingActivities = await Activity.find({
        userId: { $in: userIds },
        territoryEvaluated: { $ne: true },
        completedAt: { $ne: null },
        distanceKm: { $gte: MIN_TERRITORY_RUN_DISTANCE_KM },
      })
        .sort({ completedAt: 1 })
        .lean();

      for (const act of pendingActivities) {
        const owner = userMap.get(String(act.userId));
        if (!owner) continue;
        const validation = validateRunForTerritory({
          distanceKm: act.distanceKm,
          durationSeconds: act.durationSeconds,
          routeCoordinates: act.routeCoordinates,
        });
        if (!validation.isValid) continue;
        await evaluateActivityToUnifiedTerritory(act, owner);
      }
    } catch (syncErr) {
      console.warn('[syncQualifyingActivitiesToTerritories Error]', syncErr);
    }
  });
}

/**
 * 1. GET /api/territories
 * Returns unified territories (1 logical territory per user), with optional bounding box filtering.
 */
territoryRouter.get('/', async (req: Request, res: Response): Promise<any> => {
  try {
    await syncQualifyingActivitiesToTerritories();
    const { minLat, maxLat, minLng, maxLng, limit } = req.query;

    const hasBounds =
      minLat !== undefined &&
      maxLat !== undefined &&
      minLng !== undefined &&
      maxLng !== undefined &&
      !isNaN(parseFloat(minLat as string)) &&
      !isNaN(parseFloat(maxLat as string)) &&
      !isNaN(parseFloat(minLng as string)) &&
      !isNaN(parseFloat(maxLng as string));

    const bounds = hasBounds
      ? {
          minLat: parseFloat(minLat as string),
          maxLat: parseFloat(maxLat as string),
          minLng: parseFloat(minLng as string),
          maxLng: parseFloat(maxLng as string),
        }
      : null;

    const maxRecords = Math.min(1000, parseInt(limit as string) || 500);

    const territories = await Territory.find({ ownerId: { $ne: null } })
      .sort({ areaKm2: -1, score: -1, updatedAt: -1 })
      .limit(maxRecords)
      .lean();

    const filteredTerritories = bounds
      ? territories.filter((t: any) => {
          const mp = extractMultiPolygonFromRecord(t);
          if (mp.length > 0) {
            return multiPolygonIntersectsViewport(mp, bounds);
          }
          const c = t.center;
          return (
            c &&
            c.latitude >= bounds.minLat &&
            c.latitude <= bounds.maxLat &&
            c.longitude >= bounds.minLng &&
            c.longitude <= bounds.maxLng
          );
        })
      : territories;

    const ownerIds = filteredTerritories.map((t: any) => t.ownerId).filter(Boolean);

    const users =
      ownerIds.length > 0
        ? await User.find({ _id: { $in: ownerIds }, isVerified: { $ne: false } })
            .select('fullName name username avatarUrl gender')
            .lean()
        : [];

    const userMap = new Map(users.map((u: any) => [u._id.toString(), u]));

    const verifiedTerritories = filteredTerritories.filter((t: any) => {
      if (!t.ownerId || !userMap.has(t.ownerId.toString())) return false;
      const mp = extractMultiPolygonFromRecord(t);
      const area =
        mp.length > 0
          ? calculateMultiPolygonAreaKm2(mp)
          : typeof t.areaKm2 === 'number' && Number.isFinite(t.areaKm2)
            ? t.areaKm2
            : 0;
      const hasGeom = mp.length > 0 || (Array.isArray(t.boundary) && t.boundary.length >= 3);
      return hasGeom && normalizeComparableAreaKm2(area) >= MIN_TERRITORY_AREA_KM2;
    });

    const verifiedOwnerIds = verifiedTerritories.map((t: any) => t.ownerId);
    const [activityTotals, allTerritoriesForRank] = await Promise.all([
      verifiedOwnerIds.length > 0
        ? Activity.aggregate([
            {
              $match: {
                userId: { $in: verifiedOwnerIds },
                completedAt: { $ne: null },
                distanceKm: { $gte: 0 },
              },
            },
            {
              $group: {
                _id: '$userId',
                totalDistanceKm: { $sum: '$distanceKm' },
                runsCount: { $sum: 1 },
              },
            },
          ])
        : Promise.resolve([]),
      Territory.find({ ownerId: { $ne: null } })
        .select('ownerId boundary geometry areaKm2 polygonsCount score')
        .lean(),
    ]);

    const distanceMap = new Map(
      activityTotals.map((a: any) => [
        a._id.toString(),
        {
          totalDistanceKm: Number(Number(a.totalDistanceKm || 0).toFixed(4)),
          runsCount: Number(a.runsCount || 0),
        },
      ])
    );

    const rankInputByOwner = new Map<
      string,
      { userId: string; areaKm2: number; dominanceScore: number; territoriesCount: number }
    >();
    for (const row of allTerritoriesForRank) {
      if (!row?.ownerId) continue;
      const uid = String(row.ownerId);
      if (!userMap.has(uid)) continue;
      const mp = extractMultiPolygonFromRecord(row);
      const area =
        mp.length > 0
          ? calculateMultiPolygonAreaKm2(mp)
          : typeof row.areaKm2 === 'number' && Number.isFinite(row.areaKm2)
            ? row.areaKm2
            : 0;
      const cur = rankInputByOwner.get(uid) || {
        userId: uid,
        areaKm2: 0,
        dominanceScore: 0,
        territoriesCount: 0,
      };
      cur.areaKm2 += area;
      cur.dominanceScore += Number(row.score || 0);
      cur.territoriesCount += 1;
      rankInputByOwner.set(uid, cur);
    }

    const rankedOwners = rankTerritoryOwnersByArea(Array.from(rankInputByOwner.values()));
    const rankMap = new Map<string, number>();
    for (const entry of rankedOwners) {
      rankMap.set(entry.userId, entry.rank);
    }

    const formatted = verifiedTerritories.map((t: any) => {
      const base = formatTerritoryForClient(t);
      const ownerIdStr = t.ownerId.toString();
      const owner: any = userMap.get(ownerIdStr);
      const displayName = owner?.fullName || owner?.name || base.ownerName;
      const stats = distanceMap.get(ownerIdStr);
      const rank = rankMap.get(ownerIdStr);
      return {
        ...base,
        ownerName: displayName,
        ownerUsername: owner?.username || base.ownerUsername,
        ...(owner?.avatarUrl ? { ownerAvatarUrl: owner.avatarUrl } : {}),
        ...(owner?.gender ? { ownerGender: owner.gender } : {}),
        ...(stats ? { ownerDistanceKm: stats.totalDistanceKm, ownerRunsCount: stats.runsCount } : {}),
        ...(rank ? { ownerRank: `#${rank}` } : {}),
        lastQualifyingRunAt: t.capturedAt || base.capturedAt,
      };
    });

    return res.status(200).json({
      success: true,
      count: formatted.length,
      data: formatted,
    });
  } catch (error: any) {
    console.error('[getTerritories Error]', error);
    return res.status(500).json({ success: false, message: 'Server error retrieving territories.' });
  }
});

/**
 * 2. GET /api/territories/my
 * Returns authenticated runner's single logical territory & dominance score
 */
territoryRouter.get('/my', requireAuth, async (req: AuthenticatedRequest, res: Response): Promise<any> => {
  try {
    await syncQualifyingActivitiesToTerritories();
    const myTerritories = await Territory.find({ ownerId: req.userId })
      .sort({ score: -1, capturedAt: -1 })
      .lean();

    const formatted = myTerritories.map(formatTerritoryForClient);
    const totalDominanceScore = formatted.reduce((acc, t) => acc + (t.score || 0), 0);
    const totalAreaKm2 = formatted.reduce(
      (acc, t) => acc + (typeof t.areaKm2 === 'number' ? t.areaKm2 : 0),
      0
    );

    return res.status(200).json({
      success: true,
      count: formatted.length,
      dominanceScore: totalDominanceScore,
      totalAreaKm2: Number(totalAreaKm2.toFixed(6)),
      data: formatted,
    });
  } catch (error: any) {
    console.error('[getMyTerritories Error]', error);
    return res.status(500).json({ success: false, message: 'Server error retrieving your territories.' });
  }
});

/**
 * 3. POST /api/territories/claim
 * Evaluates a completed workout run for territory conquest, expansion, and defense.
 */
territoryRouter.post('/claim', requireAuth, async (req: AuthenticatedRequest, res: Response): Promise<any> => {
  try {
    const { activityId } = req.body;

    if (!activityId || !mongoose.Types.ObjectId.isValid(activityId)) {
      return res.status(400).json({ success: false, message: 'Valid activity ID is required.' });
    }

    const result = await withTerritoryLock(async () => {
      const activity = await Activity.findOne({
        _id: activityId,
        userId: req.userId,
      });

      if (!activity) {
        return { httpStatus: 404, body: { success: false, message: 'Workout not found or unauthorized.' } };
      }

      if (activity.territoryEvaluated) {
        return {
          httpStatus: 409,
          body: {
            success: false,
            message: 'This activity has already been evaluated for territory capture. Duplicate claims are not allowed.',
            claimedCount: 0,
            conqueredCount: 0,
            reinforcedCount: 0,
            pointsEarned: 0,
          },
        };
      }

      const user = await User.findById(req.userId);
      if (!user) {
        return { httpStatus: 404, body: { success: false, message: 'Runner account not found.' } };
      }

      // 1. Anti-cheat and eligibility verification
      const validation = validateRunForTerritory({
        distanceKm: activity.distanceKm,
        durationSeconds: activity.durationSeconds,
        routeCoordinates: activity.routeCoordinates,
      });

      if (!validation.isValid) {
        return {
          httpStatus: 400,
          body: {
            success: false,
            message: validation.reason || 'Workout does not meet territory capture eligibility.',
          },
        };
      }

      // 2. Merge captured GPS route into runner's unified territory and carve any conquered rival zones
      const evalResult = await evaluateActivityToUnifiedTerritory(activity, user);

      if (evalResult.territories.length === 0) {
        return {
          httpStatus: 200,
          body: {
            success: true,
            message: 'No distinct territory boundaries traversed in this session.',
            claimedCount: 0,
            conqueredCount: 0,
            reinforcedCount: 0,
            pointsEarned: 0,
            territories: [],
          },
        };
      }

      return {
        httpStatus: 200,
        body: {
          success: true,
          message: `Conquest complete: ${evalResult.claimedCount} captured, ${evalResult.conqueredCount} conquered, ${evalResult.reinforcedCount} reinforced!`,
          claimedCount: evalResult.claimedCount,
          conqueredCount: evalResult.conqueredCount,
          reinforcedCount: evalResult.reinforcedCount,
          pointsEarned: evalResult.pointsEarned,
          totalCellsTraversed: evalResult.territories.length,
          territories: evalResult.territories,
        },
      };
    });

    return res.status(result.httpStatus).json(result.body);
  } catch (error: any) {
    console.error('[claimTerritory Error]', error);
    return res.status(500).json({ success: false, message: 'Server error processing territory capture.' });
  }
});

/**
 * 4. GET /api/territories/leaderboard
 * Community rankings strictly by total captured territory area (km²), highest first,
 * including EVERY eligible registered/verified user (0.000000 km² at the bottom)
 * using competition ranking (1, 2, 2, 4) over exact underlying numeric area.
 */
territoryRouter.get('/leaderboard', async (req: Request, res: Response): Promise<any> => {
  try {
    await syncQualifyingActivitiesToTerritories();

    const [users, territories] = await Promise.all([
      User.find({ isVerified: true })
        .select('_id fullName name username avatarUrl gender privacySettings')
        .lean(),
      Territory.find({ ownerId: { $ne: null } })
        .select('ownerId boundary geometry areaKm2 polygonsCount score defenseCount')
        .lean(),
    ]);

    const byOwner = new Map<
      string,
      {
        userId: string;
        territoriesCount: number;
        zonesCount: number;
        dominanceScore: number;
        totalDefenses: number;
        areaKm2: number;
      }
    >();

    for (const t of territories) {
      if (!t.ownerId) continue;
      const uid = String(t.ownerId);
      const mp = extractMultiPolygonFromRecord(t);
      const docArea =
        mp.length > 0
          ? calculateMultiPolygonAreaKm2(mp)
          : typeof t.areaKm2 === 'number' && Number.isFinite(t.areaKm2)
            ? t.areaKm2
            : 0;

      if (!Number.isFinite(docArea) || docArea <= 0) {
        continue;
      }

      const cur = byOwner.get(uid) || {
        userId: uid,
        territoriesCount: 0,
        zonesCount: 0,
        dominanceScore: 0,
        totalDefenses: 0,
        areaKm2: 0,
      };
      cur.territoriesCount += 1;
      cur.zonesCount += mp.length > 0 ? mp.length : Number(t.polygonsCount || 1);
      cur.dominanceScore += Number(t.score || 0);
      cur.totalDefenses += Number(t.defenseCount || 0);
      cur.areaKm2 += docArea;
      byOwner.set(uid, cur);
    }

    const userMap = new Map<string, any>();
    const leaderboardInputs: Array<{
      userId: string;
      name: string;
      territoriesCount: number;
      zonesCount: number;
      dominanceScore: number;
      totalDefenses: number;
      areaKm2: number;
    }> = [];

    for (const u of users as any[]) {
      if (!u?._id || u.privacySettings?.showInLeaderboards === false) continue;
      const displayName = String(u.fullName || u.name || u.username || '').trim();
      if (!displayName) continue;

      const uid = String(u._id);
      if (userMap.has(uid)) continue;
      userMap.set(uid, u);

      const stats = byOwner.get(uid);
      const aggArea = stats ? normalizeComparableAreaKm2(stats.areaKm2) : 0;
      const hasPositive = aggArea >= MIN_TERRITORY_AREA_KM2;

      leaderboardInputs.push({
        userId: uid,
        name: displayName,
        territoriesCount: hasPositive && stats ? stats.territoriesCount : 0,
        zonesCount: hasPositive && stats ? stats.zonesCount : 0,
        dominanceScore: hasPositive && stats ? stats.dominanceScore : 0,
        totalDefenses: hasPositive && stats ? stats.totalDefenses : 0,
        areaKm2: hasPositive ? aggArea : 0,
      });
    }

    if (leaderboardInputs.length === 0) {
      return res.status(200).json({ success: true, totalCount: 0, data: [] });
    }

    const ranked = rankTerritoryOwnersByArea(leaderboardInputs, { includeZeroArea: true }).map((stats) => {
      const user = userMap.get(stats.userId)!;
      return {
        rank: stats.rank,
        userId: user._id,
        name: stats.name,
        username: user.username,
        avatarUrl: user.avatarUrl || '',
        gender: user.gender || null,
        territoriesCount: stats.territoriesCount,
        zonesCount: stats.zonesCount,
        areaKm2: stats.areaKm2,
        dominanceScore: stats.dominanceScore,
        totalDefenses: stats.totalDefenses,
      };
    });

    const hasPagination = req.query.page !== undefined || req.query.limit !== undefined;
    if (hasPagination) {
      const page = Math.max(1, parseInt(String(req.query.page || '1'), 10) || 1);
      const limit = Math.min(500, Math.max(1, parseInt(String(req.query.limit || '50'), 10) || 50));
      const start = (page - 1) * limit;
      const pagedData = ranked.slice(start, start + limit);
      return res.status(200).json({
        success: true,
        totalCount: ranked.length,
        page,
        limit,
        totalPages: Math.max(1, Math.ceil(ranked.length / limit)),
        hasMore: start + limit < ranked.length,
        data: pagedData,
      });
    }

    return res.status(200).json({
      success: true,
      totalCount: ranked.length,
      data: ranked,
    });
  } catch (error: any) {
    console.error('[TerritoryLeaderboard Error]', error);
    return res.status(500).json({ success: false, message: 'Server error retrieving territory leaderboard.' });
  }
});

/**
 * 5. GET /api/territories/players
 * Returns all genuine registered users with real completed running distances,
 * unified owned territory counts/areas, and rankings.
 */
territoryRouter.get('/players', requireAuth, async (req: AuthenticatedRequest, res: Response): Promise<any> => {
  try {
    await syncQualifyingActivitiesToTerritories();
    const users = await User.find({ isVerified: { $ne: false } })
      .select('_id fullName name username email avatarUrl gender isVerified privacySettings createdAt')
      .sort({ createdAt: 1 })
      .lean();

    const userIds = users.map((u: any) => u._id);

    const [activityAgg, rawTerritories] = await Promise.all([
      userIds.length > 0
        ? Activity.aggregate([
            {
              $match: {
                userId: { $in: userIds },
                completedAt: { $ne: null },
                distanceKm: { $gte: 0 },
              },
            },
            {
              $group: {
                _id: '$userId',
                totalDistanceKm: { $sum: '$distanceKm' },
                runsCount: { $sum: 1 },
                lastRunAt: { $max: '$completedAt' },
              },
            },
          ])
        : Promise.resolve([]),
      userIds.length > 0
        ? Territory.find({ ownerId: { $in: userIds } })
            .select('_id ownerId boundary geometry areaKm2 polygonsCount score capturedAt updatedAt')
            .lean()
        : Promise.resolve([]),
    ]);

    const activityByUser = new Map<string, { totalDistanceKm: number; runsCount: number; lastRunAt: Date | null }>();
    activityAgg.forEach((row: any) => {
      if (!row?._id) return;
      activityByUser.set(String(row._id), {
        totalDistanceKm: Number(Number(row.totalDistanceKm || 0).toFixed(4)),
        runsCount: Number(row.runsCount || 0),
        lastRunAt: row.lastRunAt || null,
      });
    });

    const territoriesByUser = new Map<
      string,
      { count: number; score: number; areaKm2: number; hasValidArea: boolean }
    >();
    rawTerritories.forEach((t: any) => {
      if (!t?.ownerId) return;
      const uid = String(t.ownerId);
      const mp = extractMultiPolygonFromRecord(t);
      const docArea =
        mp.length > 0
          ? calculateMultiPolygonAreaKm2(mp)
          : typeof t.areaKm2 === 'number' && Number.isFinite(t.areaKm2) && t.areaKm2 > 0
            ? t.areaKm2
            : null;

      const cur = territoriesByUser.get(uid) || { count: 0, score: 0, areaKm2: 0, hasValidArea: false };
      cur.count += 1;
      cur.score += Number(t.score || 0);
      if (docArea !== null && docArea > 0) {
        cur.areaKm2 += docArea;
        cur.hasValidArea = true;
      }
      territoriesByUser.set(uid, cur);
    });

    const eligibleUsers = users.filter((u: any) => {
      const displayName = (u.fullName || u.name || '').trim();
      return displayName.length > 0;
    });

    const distanceRankable = eligibleUsers
      .filter((u: any) => {
        const stats = activityByUser.get(String(u._id));
        return (stats?.totalDistanceKm || 0) > 0 && u.privacySettings?.showInLeaderboards !== false;
      })
      .sort((a: any, b: any) => {
        const sa = activityByUser.get(String(a._id))!;
        const sb = activityByUser.get(String(b._id))!;
        return sb.totalDistanceKm - sa.totalDistanceKm || sb.runsCount - sa.runsCount;
      });
    const distanceRankMap = new Map<string, number>();
    distanceRankable.forEach((u: any, idx: number) => distanceRankMap.set(String(u._id), idx + 1));

    const territoryRankInputs = eligibleUsers
      .filter((u: any) => {
        const ts = territoriesByUser.get(String(u._id));
        return (
          (ts?.count || 0) > 0 &&
          ts?.hasValidArea &&
          u.privacySettings?.showInLeaderboards !== false
        );
      })
      .map((u: any) => {
        const uid = String(u._id);
        const ts = territoriesByUser.get(uid)!;
        return {
          userId: uid,
          areaKm2: ts.areaKm2,
          dominanceScore: ts.score,
          territoriesCount: ts.count,
        };
      });
    const territoryRankMap = new Map<string, number>();
    for (const entry of rankTerritoryOwnersByArea(territoryRankInputs)) {
      territoryRankMap.set(entry.userId, entry.rank);
    }

    const players = eligibleUsers.map((u: any) => {
      const uid = String(u._id);
      const displayName = (u.fullName || u.name || 'Runner').trim();
      const username =
        (u.username && String(u.username).trim()) ||
        (u.email && String(u.email).includes('@') ? String(u.email).split('@')[0] : '');
      const act = activityByUser.get(uid);
      const terr = territoriesByUser.get(uid);
      const distanceRank = distanceRankMap.get(uid) ?? null;
      const territoryRank = territoryRankMap.get(uid) ?? null;

      return {
        userId: uid,
        name: displayName,
        username,
        avatarUrl: u.avatarUrl || '',
        gender: u.gender || null,
        isVerified: Boolean(u.isVerified),
        isCurrentUser: uid === String(req.userId),
        totalDistanceKm: act ? act.totalDistanceKm : 0,
        runsCount: act ? act.runsCount : 0,
        lastRunAt: act ? act.lastRunAt : null,
        territoriesCount: terr ? terr.count : 0,
        dominanceScore: terr ? terr.score : 0,
        territoryAreaKm2:
          terr && terr.hasValidArea ? normalizeComparableAreaKm2(terr.areaKm2) : null,
        rank: territoryRank ?? distanceRank,
        distanceRank,
        territoryRank,
      };
    });

    players.sort((a, b) => {
      if (a.isCurrentUser !== b.isCurrentUser) return a.isCurrentUser ? -1 : 1;
      return (
        (b.territoryAreaKm2 || 0) - (a.territoryAreaKm2 || 0) ||
        b.territoriesCount - a.territoriesCount ||
        b.totalDistanceKm - a.totalDistanceKm ||
        a.name.localeCompare(b.name)
      );
    });

    return res.status(200).json({
      success: true,
      currentUserId: String(req.userId),
      count: players.length,
      territorySystemStatus: {
        minimumRunDistanceKm: MIN_TERRITORY_RUN_DISTANCE_KM,
        distanceScalingFormulaImplemented: true,
        expirationImplemented: false,
      },
      data: players,
    });
  } catch (error: any) {
    console.error('[getTerritoryPlayers Error]', error);
    return res.status(500).json({ success: false, message: 'Server error retrieving registered players.' });
  }
});
