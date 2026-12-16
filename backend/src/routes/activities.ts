import { Router, Response } from 'express';
import mongoose from 'mongoose';
import { requireAuth, AuthenticatedRequest } from '../middleware/authMiddleware';
import { Activity } from '../models/Activity';
import { recalculateTerritoriesForUser } from './territory';
import {
  processActivityForStreak,
  recomputeStreakFromActivities,
} from '../services/streakService';
import {
  evaluateActivityAgainstJoinedEvents,
  recalculateEventsOnActivityDeleted,
} from '../services/eventProgressService';

export const activitiesRouter = Router();

// All activity routes require authentication
activitiesRouter.use(requireAuth);

/**
 * 1. GET /api/activities
 * Returns authenticated runner's actual recorded activities (sorted newest first)
 * Supports optional pagination: ?page=1&limit=50
 */
activitiesRouter.get('/', async (req: AuthenticatedRequest, res: Response): Promise<any> => {
  try {
    const page = Math.max(1, parseInt(req.query.page as string) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string) || 50));
    const skip = (page - 1) * limit;
    const includeRoute = String(req.query.includeRoute ?? 'true').toLowerCase() !== 'false';

    const listQuery = Activity.find({ userId: req.userId })
      .sort({ completedAt: -1 })
      .skip(skip)
      .limit(limit);
    if (!includeRoute) {
      listQuery.select('-routeCoordinates');
    }

    const [activities, total] = await Promise.all([
      listQuery.lean(),
      Activity.countDocuments({ userId: req.userId }),
    ]);

    return res.status(200).json({
      success: true,
      data: activities,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    });
  } catch (error: any) {
    console.error('[getActivities Error]', error);
    return res.status(500).json({ success: false, message: 'Server error retrieving activities.' });
  }
});

/**
 * 2. GET /api/activities/summary
 * Computes actual metrics from saved records for today, this week, and all-time
 */
activitiesRouter.get('/summary', async (req: AuthenticatedRequest, res: Response): Promise<any> => {
  try {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());

    // Start of current week (Monday)
    const day = now.getDay();
    const diffToMonday = now.getDate() - day + (day === 0 ? -6 : 1);
    const startOfWeek = new Date(now.getFullYear(), now.getMonth(), diffToMonday);
    startOfWeek.setHours(0, 0, 0, 0);

    // Project only summary fields so large GPS routeCoordinates arrays are never loaded for aggregation.
    // Fetch the single newest activity separately in parallel so recentRun preserves full route data.
    const [allRuns, recentRun] = await Promise.all([
      Activity.find({ userId: req.userId })
        .select('distanceKm durationSeconds calories completedAt')
        .sort({ completedAt: -1 })
        .lean(),
      Activity.findOne({ userId: req.userId })
        .sort({ completedAt: -1 })
        .lean(),
    ]);

    let todayDistance = 0;
    let todayCalories = 0;
    let todayDurationSeconds = 0;

    let weekDistance = 0;
    let weekRunsCount = 0;

    let totalDistance = 0;
    let totalCalories = 0;
    let totalDurationSeconds = 0;

    for (const run of allRuns) {
      const runDate = new Date(run.completedAt);

      totalDistance += run.distanceKm;
      totalCalories += run.calories;
      totalDurationSeconds += run.durationSeconds;

      if (runDate >= startOfWeek) {
        weekDistance += run.distanceKm;
        weekRunsCount += 1;
      }

      if (runDate >= startOfToday) {
        todayDistance += run.distanceKm;
        todayCalories += run.calories;
        todayDurationSeconds += run.durationSeconds;
      }
    }

    // Weekly day-by-day distribution for 7-day chart (only actual saved data!)
    const daysOfWeek = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
    const weeklyDaysData = daysOfWeek.map((label, index) => {
      const dayDate = new Date(startOfWeek);
      dayDate.setDate(dayDate.getDate() + index);

      const nextDay = new Date(dayDate);
      nextDay.setDate(nextDay.getDate() + 1);

      const runsForDay = allRuns.filter((r) => {
        const d = new Date(r.completedAt);
        return d >= dayDate && d < nextDay;
      });

      const km = runsForDay.reduce((acc, r) => acc + r.distanceKm, 0);
      const isToday = dayDate.toDateString() === now.toDateString();

      return {
        day: label,
        date: dayDate.toISOString().slice(0, 10),
        km: Number(km.toFixed(2)),
        active: km > 0,
        isToday,
      };
    });

    const totalRuns = allRuns.length;
    let avgPace = '0\'00"';
    if (totalDistance > 0 && totalDurationSeconds > 0) {
      const totalMinutes = totalDurationSeconds / 60;
      const paceDecimal = totalMinutes / totalDistance;
      const paceMin = Math.floor(paceDecimal);
      const paceSec = Math.round((paceDecimal - paceMin) * 60);
      avgPace = `${paceMin}'${paceSec.toString().padStart(2, '0')}"`;
    }

    return res.status(200).json({
      success: true,
      summary: {
        today: {
          distanceKm: Number(todayDistance.toFixed(2)),
          calories: Math.round(todayCalories),
          durationMinutes: Math.round(todayDurationSeconds / 60),
        },
        week: {
          distanceKm: Number(weekDistance.toFixed(2)),
          runsCount: weekRunsCount,
          days: weeklyDaysData,
        },
        allTime: {
          totalKm: Number(totalDistance.toFixed(2)),
          totalRuns,
          totalCalories: Math.round(totalCalories),
          avgPace,
        },
        recentRun: recentRun || null,
      },
    });
  } catch (error: any) {
    console.error('[getSummary Error]', error);
    return res.status(500).json({ success: false, message: 'Server error computing activity summary.' });
  }
});

/**
 * 3. GET /api/activities/:id
 * Returns a single activity by ID, strictly verifying ownership by authenticated user
 */
activitiesRouter.get('/:id', async (req: AuthenticatedRequest, res: Response): Promise<any> => {
  try {
    const rawId = req.params.id;
    const id = Array.isArray(rawId) ? rawId[0] : rawId;

    if (!id || typeof id !== 'string' || !mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid activity identifier format.',
      });
    }

    const activity = await Activity.findOne({
      _id: id,
      userId: req.userId,
    }).lean();

    if (!activity) {
      return res.status(404).json({
        success: false,
        message: 'Activity not found or does not belong to the current user.',
      });
    }

    return res.status(200).json({
      success: true,
      data: activity,
    });
  } catch (error: any) {
    console.error('[getActivityById Error]', error);
    return res.status(500).json({ success: false, message: 'Server error retrieving activity details.' });
  }
});

/**
 * 4. POST /api/activities
 * Saves a completed run record to MongoDB Atlas
 */
activitiesRouter.post('/', async (req: AuthenticatedRequest, res: Response): Promise<any> => {
  try {
    const { title, distanceKm, durationSeconds, calories, avgPace, routeCoordinates, source } = req.body;

    if (typeof distanceKm !== 'number' || distanceKm < 0) {
      return res.status(400).json({ success: false, message: 'Valid distance in kilometers is required.' });
    }

    const normalizedSource = source === 'manual' ? 'manual' : 'gps';

    const newActivity = await Activity.create({
      userId: req.userId,
      title: title?.trim() || 'Outdoor Run',
      distanceKm: Number(distanceKm),
      durationSeconds: Number(durationSeconds) || 0,
      calories: Number(calories) || Math.round(distanceKm * 65), // approximate ~65 kcal/km running
      avgPace: avgPace || '0\'00"',
      routeCoordinates: routeCoordinates || [],
      source: normalizedSource,
      completedAt: new Date(),
    });

    const userIdStr = String(req.userId);
    const [streakResult, eventUpdates] = await Promise.all([
      processActivityForStreak(userIdStr, newActivity),
      evaluateActivityAgainstJoinedEvents(userIdStr, newActivity),
    ]);

    return res.status(201).json({
      success: true,
      message: 'Workout session recorded successfully.',
      activity: newActivity,
      gamification: {
        streak: streakResult,
        eventUpdates,
      },
    });
  } catch (error: any) {
    console.error('[saveActivity Error]', error);
    return res.status(500).json({ success: false, message: 'Server error saving workout.' });
  }
});

/**
 * 5. DELETE /api/activities/:id
 * Deletes a single activity owned by the authenticated runner and recalculates affected territories.
 */
activitiesRouter.delete('/:id', async (req: AuthenticatedRequest, res: Response): Promise<any> => {
  try {
    const rawId = req.params.id;
    const id = Array.isArray(rawId) ? rawId[0] : rawId;

    if (!id || typeof id !== 'string' || !mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid activity identifier format.',
      });
    }

    const deletedActivity = await Activity.findOneAndDelete({
      _id: id,
      userId: req.userId,
    });

    if (!deletedActivity) {
      return res.status(404).json({
        success: false,
        message: 'Activity not found or does not belong to the current user.',
      });
    }

    await Promise.all([
      recalculateTerritoriesForUser(String(req.userId)),
      recomputeStreakFromActivities(String(req.userId)),
      recalculateEventsOnActivityDeleted(String(req.userId), String(deletedActivity._id)),
    ]);

    return res.status(200).json({
      success: true,
      message: 'Activity deleted successfully.',
      deletedId: String(deletedActivity._id),
    });
  } catch (error: any) {
    console.error('[deleteActivity Error]', error);
    return res.status(500).json({ success: false, message: 'Server error deleting workout.' });
  }
});
