import { Router, Request, Response } from 'express';
import mongoose from 'mongoose';
import { requireAuth, AuthenticatedRequest } from '../middleware/authMiddleware';
import { Territory } from '../models/Territory';
import { Activity } from '../models/Activity';
import { User } from '../models/User';
import {
  MIN_TERRITORY_RUN_DISTANCE_KM,
  buildProportionalRouteTerritory,
  extractTraversedCells,
  latLngToCellId,
  validateRunForTerritory,
} from '../utils/geoGrid';

export const territoryRouter = Router();

/**
 * Normalizes territory records so boundary is guaranteed to be an array of { latitude, longitude }
 * Compatible with both GeoJSON and direct coordinate arrays.
 */
function formatTerritoryForClient(t: any) {
  let boundary: { latitude: number; longitude: number }[] = [];
  if (Array.isArray(t.boundary)) {
    boundary = t.boundary
      .filter((p: any) => p && typeof p.latitude === 'number' && typeof p.longitude === 'number' && !isNaN(p.latitude) && !isNaN(p.longitude))
      .map((p: any) => ({ latitude: Number(p.latitude), longitude: Number(p.longitude) }));
  } else if (
    t.boundary &&
    t.boundary.type === 'Polygon' &&
    Array.isArray(t.boundary.coordinates) &&
    Array.isArray(t.boundary.coordinates[0])
  ) {
    boundary = t.boundary.coordinates[0]
      .filter((pt: any) => Array.isArray(pt) && typeof pt[1] === 'number' && typeof pt[0] === 'number')
      .map((pt: any) => ({ latitude: Number(pt[1]), longitude: Number(pt[0]) }));
  }

  const center =
    t.center && typeof t.center.latitude === 'number' && typeof t.center.longitude === 'number'
      ? { latitude: Number(t.center.latitude), longitude: Number(t.center.longitude) }
      : boundary.length > 0
        ? {
            latitude: boundary.reduce((acc, p) => acc + p.latitude, 0) / boundary.length,
            longitude: boundary.reduce((acc, p) => acc + p.longitude, 0) / boundary.length,
          }
        : { latitude: 28.6139, longitude: 77.2090 };

  return {
    _id: String(t._id),
    cellId: t.cellId || t.code || `cell_${String(t._id)}`,
    ownerId: t.ownerId ? String(t.ownerId) : '',
    ownerName: t.ownerName || t.name || 'Unclaimed',
    ownerUsername: t.ownerUsername || 'unclaimed',
    center,
    boundary,
    score: t.score || 100,
    defenseCount: t.defenseCount || 0,
    capturedAt: t.capturedAt || t.updatedAt || t.createdAt || new Date(),
  };
}

/**
 * Computes genuine geodesic polygon area in km² from verified boundary points.
 * Returns null if boundary has fewer than 3 unique points (never invents area).
 */
function calculateTerritoryAreaKm2(boundary: { latitude: number; longitude: number }[]): number | null {
  if (!Array.isArray(boundary) || boundary.length < 3) return null;
  const ring = boundary.filter(
    (p) =>
      p &&
      typeof p.latitude === 'number' &&
      typeof p.longitude === 'number' &&
      Number.isFinite(p.latitude) &&
      Number.isFinite(p.longitude)
  );
  if (ring.length < 3) return null;

  const lat0Deg = ring.reduce((acc, p) => acc + p.latitude, 0) / ring.length;
  const lng0Deg = ring.reduce((acc, p) => acc + p.longitude, 0) / ring.length;
  const lat0Rad = (lat0Deg * Math.PI) / 180;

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

let activeSyncPromise: Promise<void> | null = null;

/**
 * Evaluates a single valid Activity against the runner's qualifying runs in the traversed
 * neighborhood sector and creates/updates a real GPS-anchored proportional Territory polygon.
 */
async function evaluateActivityToProportionalTerritory(activity: any, user: any): Promise<{
  claimedCount: number;
  conqueredCount: number;
  reinforcedCount: number;
  pointsEarned: number;
  territories: any[];
}> {
  const route = Array.isArray(activity.routeCoordinates) ? activity.routeCoordinates : [];
  const traversedBaseCells = extractTraversedCells(route);
  const firstValidPt = route.find(
    (p: any) => p && typeof p.latitude === 'number' && typeof p.longitude === 'number'
  );
  const anchorBaseCellId =
    traversedBaseCells[0] ||
    (firstValidPt ? latLngToCellId(firstValidPt.latitude, firstValidPt.longitude) : null);

  if (!anchorBaseCellId) {
    return { claimedCount: 0, conqueredCount: 0, reinforcedCount: 0, pointsEarned: 0, territories: [] };
  }

  // Gather all qualifying runs by this same user inside this neighborhood grid sector
  // so multiple valid micro-runs accumulate proportionally into their real route polygon.
  const userRuns = await Activity.find({
    userId: user._id,
    completedAt: { $ne: null },
    distanceKm: { $gte: MIN_TERRITORY_RUN_DISTANCE_KM },
  })
    .sort({ completedAt: 1 })
    .lean();

  const matchingRuns = userRuns.filter((run: any) => {
    if (String(run._id) === String(activity._id)) return true;
    const isAlreadyOrNowValid =
      Boolean(run.territoryEvaluated) ||
      validateRunForTerritory({
        distanceKm: run.distanceKm,
        durationSeconds: run.durationSeconds,
        routeCoordinates: run.routeCoordinates,
      }).isValid;
    if (!isAlreadyOrNowValid) return false;
    const pts = Array.isArray(run.routeCoordinates) ? run.routeCoordinates : [];
    return pts.some(
      (pt: any) =>
        pt &&
        typeof pt.latitude === 'number' &&
        typeof pt.longitude === 'number' &&
        latLngToCellId(pt.latitude, pt.longitude) === anchorBaseCellId
    );
  });

  const combinedCoords: { latitude: number; longitude: number }[] = [];
  let combinedDistanceKm = 0;
  for (const r of matchingRuns) {
    combinedDistanceKm += Number(r.distanceKm || 0);
    if (Array.isArray(r.routeCoordinates)) {
      for (const pt of r.routeCoordinates) {
        if (
          pt &&
          typeof pt.latitude === 'number' &&
          typeof pt.longitude === 'number' &&
          Number.isFinite(pt.latitude) &&
          Number.isFinite(pt.longitude)
        ) {
          combinedCoords.push({ latitude: pt.latitude, longitude: pt.longitude });
        }
      }
    }
  }

  const proportional = buildProportionalRouteTerritory(
    combinedCoords,
    combinedDistanceKm,
    String(user._id)
  );
  if (!proportional) {
    return { claimedCount: 0, conqueredCount: 0, reinforcedCount: 0, pointsEarned: 0, territories: [] };
  }

  const sectorCellId = `${anchorBaseCellId}_u_${String(user._id)}`;
  const ownerDisplayName = user.fullName || user.name || 'Runner';
  const ownerHandle =
    user.username || (user.email && String(user.email).includes('@') ? String(user.email).split('@')[0] : 'runner');
  const existingTerritory = await Territory.findOne({ cellId: sectorCellId });

  let claimedCount = 0;
  let reinforcedCount = 0;
  let pointsEarned = 0;
  let savedTerritory: any;

  if (!existingTerritory) {
    savedTerritory = await Territory.create({
      cellId: sectorCellId,
      ownerId: user._id,
      ownerName: ownerDisplayName,
      ownerUsername: ownerHandle,
      center: proportional.center,
      boundary: proportional.boundary,
      score: 100,
      defenseCount: 1,
      capturedAt: activity.completedAt || new Date(),
      lastActivityId: activity._id,
    });
    claimedCount = 1;
    pointsEarned = 100;
  } else {
    existingTerritory.ownerName = ownerDisplayName;
    existingTerritory.ownerUsername = ownerHandle;
    existingTerritory.center = proportional.center;
    existingTerritory.boundary = proportional.boundary;
    existingTerritory.defenseCount += 1;
    existingTerritory.score += 25;
    existingTerritory.capturedAt = activity.completedAt || new Date();
    existingTerritory.lastActivityId = activity._id as any;
    await existingTerritory.save();
    savedTerritory = existingTerritory;
    reinforcedCount = 1;
    pointsEarned = 25;
  }

  await Activity.updateOne({ _id: activity._id }, { $set: { territoryEvaluated: true } });

  return {
    claimedCount,
    conqueredCount: 0,
    reinforcedCount,
    pointsEarned,
    territories: savedTerritory ? [savedTerritory] : [],
  };
}

/**
 * Evaluates pending genuine completed activities belonging to registered RunWars users
 * so valid runs under the earlier 0.2 km cap produce real GPS-anchored territories cleanly.
 */
async function syncQualifyingActivitiesToTerritories(): Promise<void> {
  if (activeSyncPromise) {
    await activeSyncPromise;
    return;
  }
  activeSyncPromise = (async () => {
    try {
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
        await evaluateActivityToProportionalTerritory(act, owner);
      }
    } catch (syncErr) {
      console.warn('[syncQualifyingActivitiesToTerritories Error]', syncErr);
    } finally {
      activeSyncPromise = null;
    }
  })();

  await activeSyncPromise;
}

/**
 * 1. GET /api/territories
 * Returns real captured territories, with optional bounding box filtering.
 */
territoryRouter.get('/', async (req: Request, res: Response): Promise<any> => {
  try {
    await syncQualifyingActivitiesToTerritories();
    const { minLat, maxLat, minLng, maxLng, limit } = req.query;

    const query: any = {};

    if (minLat && maxLat && minLng && maxLng) {
      query['center.latitude'] = {
        $gte: parseFloat(minLat as string),
        $lte: parseFloat(maxLat as string),
      };
      query['center.longitude'] = {
        $gte: parseFloat(minLng as string),
        $lte: parseFloat(maxLng as string),
      };
    }

    const maxRecords = Math.min(250, parseInt(limit as string) || 100);
    // Display only territories owned by actual verified registered users
    const territories = await Territory.find({
      ...query,
      ownerId: { $ne: null },
    })
      .sort({ score: -1, updatedAt: -1 })
      .limit(maxRecords)
      .lean();

    const ownerIds = territories
      .map((t: any) => t.ownerId)
      .filter(Boolean);

    const users =
      ownerIds.length > 0
        ? await User.find({ _id: { $in: ownerIds }, isVerified: { $ne: false } })
            .select('fullName name username avatarUrl')
            .lean()
        : [];

    const userMap = new Map(users.map((u: any) => [u._id.toString(), u]));

    const verifiedTerritories = territories.filter(
      (t: any) => t.ownerId && userMap.has(t.ownerId.toString())
    );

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
      Territory.aggregate([
        { $match: { ownerId: { $ne: null } } },
        {
          $group: {
            _id: '$ownerId',
            score: { $sum: '$score' },
            count: { $sum: 1 },
          },
        },
        { $sort: { score: -1, count: -1 } },
      ]),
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
    const rankMap = new Map<string, number>();
    let rankIdx = 1;
    for (const row of allTerritoriesForRank) {
      if (row?._id && userMap.has(String(row._id))) {
        rankMap.set(String(row._id), rankIdx++);
      }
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
 * Returns authenticated runner's currently controlled territories & dominance score
 */
territoryRouter.get('/my', requireAuth, async (req: AuthenticatedRequest, res: Response): Promise<any> => {
  try {
    await syncQualifyingActivitiesToTerritories();
    const myTerritories = await Territory.find({ ownerId: req.userId })
      .sort({ score: -1, capturedAt: -1 })
      .lean();

    const formatted = myTerritories.map(formatTerritoryForClient);
    const totalDominanceScore = formatted.reduce((acc, t) => acc + (t.score || 0), 0);

    return res.status(200).json({
      success: true,
      count: formatted.length,
      dominanceScore: totalDominanceScore,
      data: formatted,
    });
  } catch (error: any) {
    console.error('[getMyTerritories Error]', error);
    return res.status(500).json({ success: false, message: 'Server error retrieving your territories.' });
  }
});

/**
 * 3. POST /api/territories/claim
 * Evaluates a completed workout run for territory conquest, defense, and capture.
 */
territoryRouter.post('/claim', requireAuth, async (req: AuthenticatedRequest, res: Response): Promise<any> => {
  try {
    const { activityId } = req.body;

    if (!activityId || !mongoose.Types.ObjectId.isValid(activityId)) {
      return res.status(400).json({ success: false, message: 'Valid activity ID is required.' });
    }

    const activity = await Activity.findOne({
      _id: activityId,
      userId: req.userId,
    });

    if (!activity) {
      return res.status(404).json({ success: false, message: 'Workout not found or unauthorized.' });
    }

    // Check if this run has already been evaluated for territory capture
    if (activity.territoryEvaluated) {
      return res.status(409).json({
        success: false,
        message: 'This activity has already been evaluated for territory capture. Duplicate claims are not allowed.',
        claimedCount: 0,
        conqueredCount: 0,
        reinforcedCount: 0,
        pointsEarned: 0,
      });
    }

    const user = await User.findById(req.userId);
    if (!user) {
      return res.status(404).json({ success: false, message: 'Runner account not found.' });
    }

    // 1. Anti-cheat and eligibility verification
    const validation = validateRunForTerritory({
      distanceKm: activity.distanceKm,
      durationSeconds: activity.durationSeconds,
      routeCoordinates: activity.routeCoordinates,
    });

    if (!validation.isValid) {
      return res.status(400).json({
        success: false,
        message: validation.reason || 'Workout does not meet territory capture eligibility.',
      });
    }

    // 2. Build proportional GPS-anchored route territory around genuine coordinates
    const evalResult = await evaluateActivityToProportionalTerritory(activity, user);

    if (evalResult.territories.length === 0) {
      return res.status(200).json({
        success: true,
        message: 'No distinct territory boundaries traversed in this session.',
        claimedCount: 0,
        conqueredCount: 0,
        reinforcedCount: 0,
        pointsEarned: 0,
        territories: [],
      });
    }

    return res.status(200).json({
      success: true,
      message: `Conquest complete: ${evalResult.claimedCount} captured, ${evalResult.conqueredCount} conquered, ${evalResult.reinforcedCount} reinforced!`,
      claimedCount: evalResult.claimedCount,
      conqueredCount: evalResult.conqueredCount,
      reinforcedCount: evalResult.reinforcedCount,
      pointsEarned: evalResult.pointsEarned,
      totalCellsTraversed: evalResult.territories.length,
      territories: evalResult.territories,
    });
  } catch (error: any) {
    console.error('[claimTerritory Error]', error);
    return res.status(500).json({ success: false, message: 'Server error processing territory capture.' });
  }
});

/**
 * 4. GET /api/territories/leaderboard
 * Community rankings strictly by Territory Dominance Score and Territory Count
 */
territoryRouter.get('/leaderboard', async (req: Request, res: Response): Promise<any> => {
  try {
    await syncQualifyingActivitiesToTerritories();
    const aggregated = await Territory.aggregate([
      { $match: { ownerId: { $ne: null } } },
      {
        $group: {
          _id: '$ownerId',
          territoriesCount: { $sum: 1 },
          totalDominanceScore: { $sum: '$score' },
          totalDefenses: { $sum: '$defenseCount' },
        },
      },
      { $sort: { totalDominanceScore: -1, territoriesCount: -1 } },
      { $limit: 25 },
    ]);

    if (aggregated.length > 0) {
      const userIds = aggregated.map((a) => a._id).filter(Boolean);
      const users = await User.find({ _id: { $in: userIds }, isVerified: true })
        .select('fullName username avatarUrl privacySettings')
        .lean();

      const userMap = new Map(users.map((u) => [u._id.toString(), u]));

      const rankings = aggregated
        .filter((item) => {
          if (!item._id) return false;
          const u = userMap.get(item._id.toString());
          return u && u.privacySettings?.showInLeaderboards !== false;
        })
        .map((item, index) => {
          const user = userMap.get(item._id.toString())!;
          return {
            rank: index + 1,
            userId: user._id,
            name: user.fullName,
            username: user.username,
            avatarUrl: user.avatarUrl,
            territoriesCount: item.territoriesCount,
            dominanceScore: item.totalDominanceScore,
            totalDefenses: item.totalDefenses,
          };
        });

      return res.status(200).json({
        success: true,
        data: rankings,
      });
    }

    return res.status(200).json({
      success: true,
      data: [],
    });
  } catch (error: any) {
    console.error('[TerritoryLeaderboard Error]', error);
    return res.status(500).json({ success: false, message: 'Server error retrieving territory leaderboard.' });
  }
});

/**
 * 5. GET /api/territories/players
 * Returns all genuine registered users with their real completed running distances,
 * genuine owned territory counts/areas (if any), and genuine rankings.
 * Never fabricates polygons, territories, or fake distances for users without records.
 */
territoryRouter.get('/players', requireAuth, async (req: AuthenticatedRequest, res: Response): Promise<any> => {
  try {
    await syncQualifyingActivitiesToTerritories();
    const users = await User.find({ isVerified: { $ne: false } })
      .select('_id fullName name username email avatarUrl isVerified privacySettings createdAt')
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
            .select('_id ownerId boundary score capturedAt updatedAt')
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
      const formatted = formatTerritoryForClient(t);
      const cellArea = calculateTerritoryAreaKm2(formatted.boundary);
      const cur = territoriesByUser.get(uid) || { count: 0, score: 0, areaKm2: 0, hasValidArea: false };
      cur.count += 1;
      cur.score += Number(t.score || 0);
      if (cellArea !== null) {
        cur.areaKm2 += cellArea;
        cur.hasValidArea = true;
      }
      territoriesByUser.set(uid, cur);
    });

    // Build genuine rankings separately for territory dominance & running distance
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

    const territoryRankable = eligibleUsers
      .filter((u: any) => {
        const ts = territoriesByUser.get(String(u._id));
        return (ts?.count || 0) > 0 && u.privacySettings?.showInLeaderboards !== false;
      })
      .sort((a: any, b: any) => {
        const ta = territoriesByUser.get(String(a._id))!;
        const tb = territoriesByUser.get(String(b._id))!;
        return tb.score - ta.score || tb.count - ta.count;
      });
    const territoryRankMap = new Map<string, number>();
    territoryRankable.forEach((u: any, idx: number) => territoryRankMap.set(String(u._id), idx + 1));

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
        isVerified: Boolean(u.isVerified),
        isCurrentUser: uid === String(req.userId),
        totalDistanceKm: act ? act.totalDistanceKm : 0,
        runsCount: act ? act.runsCount : 0,
        lastRunAt: act ? act.lastRunAt : null,
        territoriesCount: terr ? terr.count : 0,
        dominanceScore: terr ? terr.score : 0,
        territoryAreaKm2: terr && terr.hasValidArea ? Number(terr.areaKm2.toFixed(4)) : null,
        rank: territoryRank ?? distanceRank,
        distanceRank,
        territoryRank,
      };
    });

    // Sort logged-in user first, then by territories/distance descending
    players.sort((a, b) => {
      if (a.isCurrentUser !== b.isCurrentUser) return a.isCurrentUser ? -1 : 1;
      return (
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
