import { Activity } from '../models/Activity';
import { User } from '../models/User';
import { getDateKeyInTimezone } from './streakService';

export const DAILY_LEADERBOARD_TIMEZONE = 'Asia/Kolkata';
const IST_OFFSET_MS = 330 * 60 * 1000; // UTC+05:30 (Asia/Kolkata does not observe DST)
const MS_PER_DAY = 24 * 60 * 60 * 1000;
const DISTANCE_TIE_EPSILON_KM = 1e-12; // Absorbs IEEE-754 sum noise (e.g. 0.1 + 0.2 vs 0.3) without rounding real differences

export interface IstDayBounds {
  dateKey: string;
  timezone: string;
  startUtc: Date;
  endUtc: Date;
}

export interface DailyLeaderboardRawEntry {
  userId: string;
  name: string;
  username: string;
  avatarUrl?: string;
  gender?: string | null;
  totalDistanceKm: number;
  runsCount: number;
}

export interface DailyLeaderboardEntry extends DailyLeaderboardRawEntry {
  rank: number;
}

export interface DailyLeaderboardResult {
  dateKey: string;
  timezone: string;
  windowStartUtc: string;
  windowEndUtc: string;
  data: DailyLeaderboardEntry[];
}

/**
 * Computes exact half-open UTC bounds [startUtc, endUtc) for the current calendar day
 * in Asia/Kolkata (12:00 AM IST to next 12:00 AM IST).
 */
export function getIstDayBounds(now: Date = new Date()): IstDayBounds {
  const dateKey = getDateKeyInTimezone(now, DAILY_LEADERBOARD_TIMEZONE);
  const [year, month, day] = dateKey.split('-').map(Number);
  const startUtcMs = Date.UTC(year, month - 1, day, 0, 0, 0, 0) - IST_OFFSET_MS;
  return {
    dateKey,
    timezone: DAILY_LEADERBOARD_TIMEZONE,
    startUtc: new Date(startUtcMs),
    endUtc: new Date(startUtcMs + MS_PER_DAY),
  };
}

/**
 * Sorts daily distance totals descending using full unrounded precision,
 * assigns standard competition ranks (1, 2, 2, 4) from unrounded values,
 * and rounds totalDistanceKm to 2 decimals only in the returned display object.
 */
export function rankDailyLeaderboardEntries(
  entries: DailyLeaderboardRawEntry[]
): DailyLeaderboardEntry[] {
  if (!Array.isArray(entries) || entries.length === 0) return [];

  const normalized = entries
    .map((entry) => {
      const rawDistanceKm =
        typeof entry.totalDistanceKm === 'number' && Number.isFinite(entry.totalDistanceKm)
          ? entry.totalDistanceKm
          : 0;
      const runsCount =
        typeof entry.runsCount === 'number' && Number.isFinite(entry.runsCount)
          ? Math.max(0, Math.floor(entry.runsCount))
          : 0;
      return {
        ...entry,
        userId: String(entry.userId),
        name: String(entry.name || entry.username || '').trim(),
        username: String(entry.username || '').trim(),
        avatarUrl: typeof entry.avatarUrl === 'string' ? entry.avatarUrl : '',
        gender: entry.gender ?? null,
        rawDistanceKm,
        runsCount,
      };
    })
    .filter((entry) => entry.userId && entry.name && entry.rawDistanceKm > 0 && entry.runsCount > 0);

  normalized.sort((a, b) => {
    if (Math.abs(b.rawDistanceKm - a.rawDistanceKm) > DISTANCE_TIE_EPSILON_KM) {
      return b.rawDistanceKm - a.rawDistanceKm;
    }
    const nameDiff = a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
    if (nameDiff !== 0) return nameDiff;
    return a.userId.localeCompare(b.userId);
  });

  let prevRawDistance: number | null = null;
  let currentRank = 0;

  return normalized.map(({ rawDistanceKm, ...entry }, idx) => {
    if (prevRawDistance === null || prevRawDistance - rawDistanceKm > DISTANCE_TIE_EPSILON_KM) {
      currentRank = idx + 1;
      prevRawDistance = rawDistanceKm;
    }
    return {
      ...entry,
      totalDistanceKm: Number(rawDistanceKm.toFixed(2)),
      rank: currentRank,
    };
  });
}

/**
 * Aggregates eligible completed runs for the current IST day directly in MongoDB.
 * Excludes unverified users, leaderboard opt-outs, non-positive distances,
 * and any paused/incomplete/deleted/failed activities.
 */
export async function getDailyLeaderboard(now: Date = new Date()): Promise<DailyLeaderboardResult> {
  const bounds = getIstDayBounds(now);

  const aggregated = await Activity.aggregate([
    {
      $match: {
        userId: { $ne: null },
        completedAt: { $gte: bounds.startUtc, $lt: bounds.endUtc },
        distanceKm: { $gt: 0 },
        isDeleted: { $ne: true },
        status: { $nin: ['paused', 'incomplete', 'failed', 'deleted'] },
      },
    },
    {
      $group: {
        _id: '$userId',
        totalDistanceKm: { $sum: '$distanceKm' },
        runsCount: { $sum: 1 },
      },
    },
    {
      $lookup: {
        from: User.collection.name,
        let: { uid: '$_id' },
        pipeline: [
          {
            $match: {
              $expr: { $eq: ['$_id', '$$uid'] },
              isVerified: true,
              'privacySettings.showInLeaderboards': { $ne: false },
            },
          },
          {
            $project: {
              _id: 1,
              fullName: 1,
              name: 1,
              username: 1,
              avatarUrl: 1,
              gender: 1,
            },
          },
        ],
        as: 'user',
      },
    },
    { $unwind: '$user' },
    {
      $project: {
        _id: 0,
        userId: { $toString: '$user._id' },
        name: { $ifNull: ['$user.fullName', '$user.name'] },
        username: { $ifNull: ['$user.username', ''] },
        avatarUrl: { $ifNull: ['$user.avatarUrl', ''] },
        gender: { $ifNull: ['$user.gender', null] },
        totalDistanceKm: 1,
        runsCount: 1,
      },
    },
    { $sort: { totalDistanceKm: -1, userId: 1 } },
  ]);

  const ranked = rankDailyLeaderboardEntries(aggregated as DailyLeaderboardRawEntry[]);

  return {
    dateKey: bounds.dateKey,
    timezone: bounds.timezone,
    windowStartUtc: bounds.startUtc.toISOString(),
    windowEndUtc: bounds.endUtc.toISOString(),
    data: ranked,
  };
}
