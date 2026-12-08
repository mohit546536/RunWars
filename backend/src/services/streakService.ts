import mongoose from 'mongoose';
import { Activity, IActivity } from '../models/Activity';
import { UserStreak, IUserStreak } from '../models/UserStreak';
import { validateRunForTerritory } from '../utils/geoGrid';

const DEFAULT_STREAK_TIMEZONE = 'Asia/Kolkata';
const DEFAULT_MIN_STREAK_DISTANCE_KM = 0.5;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

export function getStreakTimezone(): string {
  const configured = process.env.STREAK_TIMEZONE?.trim();
  if (!configured) return DEFAULT_STREAK_TIMEZONE;
  try {
    // Validate timezone identifier supported by Intl
    Intl.DateTimeFormat('en-CA', { timeZone: configured }).format(new Date());
    return configured;
  } catch {
    return DEFAULT_STREAK_TIMEZONE;
  }
}

export function getMinStreakDistanceKm(): number {
  const raw = Number(process.env.MIN_STREAK_DISTANCE_KM);
  if (Number.isFinite(raw) && raw > 0 && raw <= 100) {
    return raw;
  }
  return DEFAULT_MIN_STREAK_DISTANCE_KM;
}

export function getDateKeyInTimezone(
  date: Date = new Date(),
  timezone: string = getStreakTimezone()
): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);

  const year = parts.find((p) => p.type === 'year')?.value;
  const month = parts.find((p) => p.type === 'month')?.value;
  const day = parts.find((p) => p.type === 'day')?.value;

  if (year && month && day) {
    return `${year}-${month}-${day}`;
  }
  return date.toISOString().slice(0, 10);
}

export function parseDateKeyUtcMs(dateKey: string): number {
  const [y, m, d] = dateKey.split('-').map(Number);
  return Date.UTC(y, m - 1, d, 12, 0, 0);
}

export function addDaysToDateKey(dateKey: string, deltaDays: number): string {
  const ms = parseDateKeyUtcMs(dateKey) + deltaDays * MS_PER_DAY;
  return new Date(ms).toISOString().slice(0, 10);
}

export function dateKeyDiffDays(earlierKey: string, laterKey: string): number {
  return Math.round((parseDateKeyUtcMs(laterKey) - parseDateKeyUtcMs(earlierKey)) / MS_PER_DAY);
}

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return R * (2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

export interface GpsValidationResult {
  valid: boolean;
  reason?: string;
}

/**
 * Validates that an activity is an authentic GPS-tracked outdoor run
 * before updating streaks or challenge event progress.
 */
export function validateGpsActivityEligibility(activity: {
  source?: string;
  distanceKm: number;
  durationSeconds: number;
  routeCoordinates?: Array<{ latitude: number; longitude: number }>;
}): GpsValidationResult {
  if (activity.source === 'manual') {
    return { valid: false, reason: 'Manual activities do not qualify for streaks or events.' };
  }

  const coords = Array.isArray(activity.routeCoordinates) ? activity.routeCoordinates : [];
  if (coords.length < 4) {
    return { valid: false, reason: 'At least 4 valid GPS route coordinates are required.' };
  }

  for (const pt of coords) {
    if (
      typeof pt?.latitude !== 'number' ||
      typeof pt?.longitude !== 'number' ||
      !Number.isFinite(pt.latitude) ||
      !Number.isFinite(pt.longitude) ||
      pt.latitude < -90 ||
      pt.latitude > 90 ||
      pt.longitude < -180 ||
      pt.longitude > 180
    ) {
      return { valid: false, reason: 'Route contains invalid GPS coordinates.' };
    }
  }

  const baseCheck = validateRunForTerritory({
    distanceKm: activity.distanceKm,
    durationSeconds: activity.durationSeconds,
    routeCoordinates: coords,
  });

  if (!baseCheck.isValid) {
    return { valid: false, reason: baseCheck.reason };
  }

  // Prevent spoofed stationary GPS coordinates (e.g. 4 identical points claiming distance)
  let routePathKm = 0;
  for (let i = 1; i < coords.length; i++) {
    routePathKm += haversineKm(
      coords[i - 1].latitude,
      coords[i - 1].longitude,
      coords[i].latitude,
      coords[i].longitude
    );
  }

  if (activity.distanceKm >= 0.05 && routePathKm < 0.01) {
    return {
      valid: false,
      reason: 'GPS coordinates show stationary position; run must cover real GPS distance.',
    };
  }

  // Reject extreme mismatch where claimed distance is >4x measured GPS path length (for runs >= 0.2km)
  if (activity.distanceKm >= 0.2 && routePathKm > 0 && activity.distanceKm > routePathKm * 4) {
    return {
      valid: false,
      reason: 'Claimed distance does not match recorded GPS route path.',
    };
  }

  return { valid: true };
}

export function computeStreakStats(
  rawDateKeys: string[],
  todayKey: string
): {
  sortedDates: string[];
  currentStreak: number;
  longestStreak: number;
  lastQualifyingRunDate: string | null;
} {
  const uniqueSorted = Array.from(new Set(rawDateKeys.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))))
    .filter((d) => d <= todayKey)
    .sort();

  if (uniqueSorted.length === 0) {
    return {
      sortedDates: [],
      currentStreak: 0,
      longestStreak: 0,
      lastQualifyingRunDate: null,
    };
  }

  let longestStreak = 1;
  let running = 1;

  for (let i = 1; i < uniqueSorted.length; i++) {
    const diff = dateKeyDiffDays(uniqueSorted[i - 1], uniqueSorted[i]);
    if (diff === 1) {
      running += 1;
      if (running > longestStreak) longestStreak = running;
    } else if (diff > 1) {
      running = 1;
    }
  }

  // Determine active streak: must include todayKey or yesterdayKey
  const yesterdayKey = addDaysToDateKey(todayKey, -1);
  const lastDate = uniqueSorted[uniqueSorted.length - 1];

  let currentStreak = 0;
  if (lastDate === todayKey || lastDate === yesterdayKey) {
    currentStreak = 1;
    for (let i = uniqueSorted.length - 1; i > 0; i--) {
      if (dateKeyDiffDays(uniqueSorted[i - 1], uniqueSorted[i]) === 1) {
        currentStreak += 1;
      } else {
        break;
      }
    }
  }

  return {
    sortedDates: uniqueSorted,
    currentStreak,
    longestStreak,
    lastQualifyingRunDate: uniqueSorted[uniqueSorted.length - 1],
  };
}

export interface StreakSnapshot {
  currentStreak: number;
  longestStreak: number;
  lastQualifyingRunDate: string | null;
  qualifyingRunDates: string[];
  ranToday: boolean;
  todayKey: string;
  minDistanceKm: number;
  timezone: string;
}

export function formatStreakSnapshot(
  streakDoc: Pick<IUserStreak, 'currentStreak' | 'longestStreak' | 'lastQualifyingRunDate' | 'qualifyingRunDates' | 'timezone'> | null,
  now: Date = new Date()
): StreakSnapshot {
  const timezone = streakDoc?.timezone || getStreakTimezone();
  const minDistanceKm = getMinStreakDistanceKm();
  const todayKey = getDateKeyInTimezone(now, timezone);
  const dates = streakDoc?.qualifyingRunDates || [];
  const stats = computeStreakStats(dates, todayKey);
  const longestStreak = Math.max(stats.longestStreak, streakDoc?.longestStreak || 0);

  return {
    currentStreak: stats.currentStreak,
    longestStreak,
    lastQualifyingRunDate: stats.lastQualifyingRunDate,
    qualifyingRunDates: stats.sortedDates,
    ranToday: stats.sortedDates.includes(todayKey),
    todayKey,
    minDistanceKm,
    timezone,
  };
}

export async function getOrCreateStreakDoc(userId: string): Promise<IUserStreak> {
  const userObjId = new mongoose.Types.ObjectId(userId);
  const timezone = getStreakTimezone();
  const existing = await UserStreak.findOne({ userId: userObjId });
  if (existing) {
    return existing;
  }

  try {
    return await UserStreak.create({
      userId: userObjId,
      currentStreak: 0,
      longestStreak: 0,
      lastQualifyingRunDate: null,
      qualifyingRunDates: [],
      countedActivityIds: [],
      timezone,
    });
  } catch (err: any) {
    if (err?.code === 11000) {
      const refetched = await UserStreak.findOne({ userId: userObjId });
      if (refetched) return refetched;
    }
    throw err;
  }
}

export async function getEffectiveStreakSnapshot(
  userId: string,
  now: Date = new Date()
): Promise<StreakSnapshot> {
  const streakDoc = await getOrCreateStreakDoc(userId);
  const snapshot = formatStreakSnapshot(streakDoc, now);

  // Sync persisted doc if effective streak reset due to a missed calendar day
  if (
    streakDoc.currentStreak !== snapshot.currentStreak ||
    streakDoc.longestStreak !== snapshot.longestStreak ||
    streakDoc.lastQualifyingRunDate !== snapshot.lastQualifyingRunDate
  ) {
    streakDoc.currentStreak = snapshot.currentStreak;
    streakDoc.longestStreak = snapshot.longestStreak;
    streakDoc.lastQualifyingRunDate = snapshot.lastQualifyingRunDate;
    await streakDoc.save();
  }

  return snapshot;
}

export interface ProcessActivityStreakResult {
  qualified: boolean;
  alreadyCounted: boolean;
  streakIncremented: boolean;
  reason?: string;
  snapshot: StreakSnapshot;
}

/**
 * Evaluates a saved GPS activity against daily streak rules.
 * - Rejects manual/invalid GPS runs or runs below MIN_STREAK_DISTANCE_KM (default 0.5 km).
 * - Prevents duplicate counting via atomic $ne + $addToSet on countedActivityIds.
 * - Counts at most 1 streak increment per calendar day in the user's configured timezone.
 */
export async function processActivityForStreak(
  userId: string,
  activity: IActivity,
  now: Date = new Date()
): Promise<ProcessActivityStreakResult> {
  const streakDoc = await getOrCreateStreakDoc(userId);
  const timezone = streakDoc.timezone || getStreakTimezone();
  const minDistanceKm = getMinStreakDistanceKm();

  const gpsCheck = validateGpsActivityEligibility(activity);
  if (!gpsCheck.valid) {
    return {
      qualified: false,
      alreadyCounted: false,
      streakIncremented: false,
      reason: gpsCheck.reason,
      snapshot: formatStreakSnapshot(streakDoc, now),
    };
  }

  if (activity.distanceKm < minDistanceKm) {
    return {
      qualified: false,
      alreadyCounted: false,
      streakIncremented: false,
      reason: `Minimum ${minDistanceKm} km GPS run required for daily streak.`,
      snapshot: formatStreakSnapshot(streakDoc, now),
    };
  }

  const activityObjId = new mongoose.Types.ObjectId(String(activity._id));
  const activityDate = activity.completedAt ? new Date(activity.completedAt) : now;
  const runDateKey = getDateKeyInTimezone(activityDate, timezone);
  const todayKey = getDateKeyInTimezone(now, timezone);

  // Guard against future-dated spoofed activities
  if (runDateKey > todayKey) {
    return {
      qualified: false,
      alreadyCounted: false,
      streakIncremented: false,
      reason: 'Activity timestamp cannot be in the future.',
      snapshot: formatStreakSnapshot(streakDoc, now),
    };
  }

  const prevSnapshot = formatStreakSnapshot(streakDoc, now);
  const prevRanOnThatDay = streakDoc.qualifyingRunDates.includes(runDateKey);

  // Atomically mark activityId as counted so duplicate submissions cannot double-count
  const claimed = await UserStreak.findOneAndUpdate(
    {
      userId: new mongoose.Types.ObjectId(userId),
      countedActivityIds: { $ne: activityObjId },
    },
    {
      $addToSet: {
        countedActivityIds: activityObjId,
        qualifyingRunDates: runDateKey,
      },
    },
    { new: true }
  );

  if (!claimed) {
    const latest = await getOrCreateStreakDoc(userId);
    return {
      qualified: true,
      alreadyCounted: true,
      streakIncremented: false,
      snapshot: formatStreakSnapshot(latest, now),
    };
  }

  const stats = computeStreakStats(claimed.qualifyingRunDates, todayKey);
  const newLongest = Math.max(claimed.longestStreak || 0, stats.longestStreak);

  claimed.qualifyingRunDates = stats.sortedDates;
  claimed.currentStreak = stats.currentStreak;
  claimed.longestStreak = newLongest;
  claimed.lastQualifyingRunDate = stats.lastQualifyingRunDate;
  await claimed.save();

  const updatedSnapshot = formatStreakSnapshot(claimed, now);
  const streakIncremented =
    !prevRanOnThatDay && updatedSnapshot.currentStreak > prevSnapshot.currentStreak;

  return {
    qualified: true,
    alreadyCounted: false,
    streakIncremented,
    snapshot: updatedSnapshot,
  };
}

/**
 * Rebuilds a user's streak cleanly from remaining valid GPS activities (e.g., on activity deletion).
 */
export async function recomputeStreakFromActivities(
  userId: string,
  now: Date = new Date()
): Promise<StreakSnapshot> {
  const userObjId = new mongoose.Types.ObjectId(userId);
  const streakDoc = await getOrCreateStreakDoc(userId);
  const timezone = streakDoc.timezone || getStreakTimezone();
  const minDistanceKm = getMinStreakDistanceKm();
  const todayKey = getDateKeyInTimezone(now, timezone);

  const activities = await Activity.find({
    userId: userObjId,
    distanceKm: { $gte: minDistanceKm },
  }).sort({ completedAt: 1 });

  const validDateKeys: string[] = [];
  const countedIds: mongoose.Types.ObjectId[] = [];

  for (const act of activities) {
    if (!validateGpsActivityEligibility(act).valid) continue;
    const key = getDateKeyInTimezone(new Date(act.completedAt), timezone);
    if (key <= todayKey) {
      validDateKeys.push(key);
      countedIds.push(new mongoose.Types.ObjectId(String(act._id)));
    }
  }

  const stats = computeStreakStats(validDateKeys, todayKey);
  streakDoc.qualifyingRunDates = stats.sortedDates;
  streakDoc.countedActivityIds = countedIds;
  streakDoc.currentStreak = stats.currentStreak;
  streakDoc.longestStreak = stats.longestStreak;
  streakDoc.lastQualifyingRunDate = stats.lastQualifyingRunDate;
  await streakDoc.save();

  return formatStreakSnapshot(streakDoc, now);
}
