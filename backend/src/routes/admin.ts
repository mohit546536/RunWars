import { Router, Response } from 'express';
import mongoose from 'mongoose';
import {
  Event,
  EVENT_CATEGORIES,
  CHALLENGE_TYPES,
  EventCategory,
  ChallengeType,
} from '../models/Event';
import { EventParticipant } from '../models/EventParticipant';
import { User } from '../models/User';
import { Activity } from '../models/Activity';
import { UserPoints } from '../models/UserPoints';
import { PointsTransaction } from '../models/PointsTransaction';
import { UserStreak } from '../models/UserStreak';
import {
  requireAuth,
  requireAdmin,
  AuthenticatedRequest,
} from '../middleware/authMiddleware';
import {
  computeEventStatus,
  finalizeEndedEvent,
  resolveLifecycleMode,
  syncEventLifecycles,
} from '../services/eventLifecycleService';
import {
  buildEventLeaderboardQueryRows,
  serializeEventsForUser,
} from './events';
import { adjustUserPointsByAdmin } from '../services/pointsService';
import { broadcastNotificationToUsers } from '../services/notificationService';
import { getEffectiveTargetDistanceKm } from '../services/eventProgressService';

export const adminRouter = Router();

// Strictly enforce server-side authentication + admin role on every admin route
adminRouter.use(requireAuth, requireAdmin);

async function broadcastEventPublishedIfPublic(event: any): Promise<void> {
  if (event.lifecycleMode !== 'published' || event.visibility === 'private') {
    return;
  }
  const now = new Date();
  const status = computeEventStatus(event, now);
  if (status !== 'upcoming' && status !== 'live') {
    return;
  }
  const verifiedUsers = await User.find({ isVerified: true }).select('_id').lean();
  if (verifiedUsers.length === 0) return;

  await broadcastNotificationToUsers({
    userIds: verifiedUsers.map((u) => String(u._id)),
    eventId: String(event._id),
    type: 'EVENT_PUBLISHED',
    title: 'New Challenge Published!',
    message: `"${event.title}" (${event.rewardPoints} pts) is now open. Join and start running!`,
    dedupePrefix: `event_published:${event._id}`,
  });
}

function validateEventPayload(body: any, isUpdate = false): { valid: boolean; error?: string; data?: any } {
  const title = body.title !== undefined ? String(body.title).trim() : undefined;
  const description = body.description !== undefined ? String(body.description).trim() : undefined;

  if (!isUpdate || title !== undefined) {
    if (!title || title.length < 3 || title.length > 120) {
      return { valid: false, error: 'Title must be between 3 and 120 characters.' };
    }
  }
  if (!isUpdate || description !== undefined) {
    if (!description || description.length < 5 || description.length > 2000) {
      return { valid: false, error: 'Description must be between 5 and 2000 characters.' };
    }
  }

  let category: EventCategory | undefined;
  if (body.category !== undefined) {
    if (!EVENT_CATEGORIES.includes(body.category)) {
      return { valid: false, error: `Invalid category. Must be one of: ${EVENT_CATEGORIES.join(', ')}` };
    }
    category = body.category;
  } else if (!isUpdate) {
    category = 'Running Challenge';
  }

  let challengeType: ChallengeType | undefined;
  if (body.challengeType !== undefined) {
    if (!CHALLENGE_TYPES.includes(body.challengeType)) {
      return { valid: false, error: `Invalid challengeType. Must be one of: ${CHALLENGE_TYPES.join(', ')}` };
    }
    challengeType = body.challengeType;
  } else if (!isUpdate) {
    challengeType = 'DISTANCE_TARGET';
  }

  let targetDistanceKm: number | undefined;
  if (body.targetDistanceKm !== undefined) {
    targetDistanceKm = Number(body.targetDistanceKm);
    if (!Number.isFinite(targetDistanceKm) || targetDistanceKm < 0.1 || targetDistanceKm > 50000) {
      return { valid: false, error: 'Target distance must be between 0.1 km and 50,000 km.' };
    }
  } else if (!isUpdate) {
    targetDistanceKm = 5;
  }

  let minActivityDistanceKm: number | undefined;
  if (body.minActivityDistanceKm !== undefined) {
    minActivityDistanceKm = Number(body.minActivityDistanceKm);
    if (!Number.isFinite(minActivityDistanceKm) || minActivityDistanceKm < 0.01 || minActivityDistanceKm > 500) {
      return { valid: false, error: 'Minimum qualifying activity distance must be between 0.01 km and 500 km.' };
    }
  } else if (!isUpdate) {
    minActivityDistanceKm = 0.5;
  }

  let targetDays: number | undefined;
  if (body.targetDays !== undefined) {
    targetDays = Math.round(Number(body.targetDays));
    if (!Number.isFinite(targetDays) || targetDays < 1 || targetDays > 365) {
      return { valid: false, error: 'Target days must be between 1 and 365.' };
    }
  } else if (!isUpdate) {
    targetDays = 1;
  }

  let rewardPoints: number | undefined;
  if (body.rewardPoints !== undefined) {
    rewardPoints = Math.round(Number(body.rewardPoints));
    if (!Number.isFinite(rewardPoints) || rewardPoints < 0 || rewardPoints > 1000000) {
      return { valid: false, error: 'Reward points must be a non-negative integer.' };
    }
  } else if (!isUpdate) {
    rewardPoints = 100;
  }

  let maxParticipants: number | null | undefined;
  if (body.maxParticipants !== undefined) {
    if (body.maxParticipants === null || body.maxParticipants === '') {
      maxParticipants = null;
    } else {
      const parsed = Math.round(Number(body.maxParticipants));
      if (!Number.isFinite(parsed) || parsed < 1) {
        return { valid: false, error: 'Max participants must be a positive integer or empty.' };
      }
      maxParticipants = parsed;
    }
  }

  let visibility: 'public' | 'private' | undefined;
  if (body.visibility !== undefined) {
    if (body.visibility !== 'public' && body.visibility !== 'private') {
      return { valid: false, error: 'Visibility must be public or private.' };
    }
    visibility = body.visibility;
  } else if (!isUpdate) {
    visibility = 'public';
  }

  let lifecycleMode: 'draft' | 'published' | 'cancelled' | undefined;
  if (body.lifecycleMode !== undefined) {
    if (!['draft', 'published', 'cancelled'].includes(body.lifecycleMode)) {
      return { valid: false, error: 'lifecycleMode must be draft, published, or cancelled.' };
    }
    lifecycleMode = body.lifecycleMode;
  } else if (!isUpdate) {
    lifecycleMode = 'published';
  }

  const startDate = body.startDate !== undefined ? new Date(body.startDate) : undefined;
  const endDate = body.endDate !== undefined ? new Date(body.endDate) : undefined;
  const registrationStartDate =
    body.registrationStartDate !== undefined ? new Date(body.registrationStartDate) : undefined;
  const registrationEndDate =
    body.registrationEndDate !== undefined ? new Date(body.registrationEndDate) : undefined;

  if (startDate && Number.isNaN(startDate.getTime())) {
    return { valid: false, error: 'Invalid startDate.' };
  }
  if (endDate && Number.isNaN(endDate.getTime())) {
    return { valid: false, error: 'Invalid endDate.' };
  }
  if (registrationStartDate && Number.isNaN(registrationStartDate.getTime())) {
    return { valid: false, error: 'Invalid registrationStartDate.' };
  }
  if (registrationEndDate && Number.isNaN(registrationEndDate.getTime())) {
    return { valid: false, error: 'Invalid registrationEndDate.' };
  }

  if (!isUpdate) {
    if (!startDate || !endDate) {
      return { valid: false, error: 'Both startDate and endDate are required.' };
    }
  }

  const bannerUrl = body.bannerUrl !== undefined ? String(body.bannerUrl).trim() : undefined;
  const bannerAccent = body.bannerAccent !== undefined ? String(body.bannerAccent).trim() : undefined;

  return {
    valid: true,
    data: {
      ...(title !== undefined ? { title } : {}),
      ...(description !== undefined ? { description } : {}),
      ...(bannerUrl !== undefined ? { bannerUrl } : {}),
      ...(bannerAccent !== undefined ? { bannerAccent } : {}),
      ...(category !== undefined ? { category } : {}),
      ...(challengeType !== undefined ? { challengeType } : {}),
      ...(targetDistanceKm !== undefined ? { targetDistanceKm } : {}),
      ...(minActivityDistanceKm !== undefined ? { minActivityDistanceKm } : {}),
      ...(targetDays !== undefined ? { targetDays } : {}),
      ...(rewardPoints !== undefined ? { rewardPoints } : {}),
      ...(startDate !== undefined ? { startDate } : {}),
      ...(endDate !== undefined ? { endDate } : {}),
      ...(registrationStartDate !== undefined ? { registrationStartDate } : {}),
      ...(registrationEndDate !== undefined ? { registrationEndDate } : {}),
      ...(maxParticipants !== undefined ? { maxParticipants } : {}),
      ...(visibility !== undefined ? { visibility } : {}),
      ...(lifecycleMode !== undefined ? { lifecycleMode } : {}),
    },
  };
}

/**
 * 1. GET /api/admin/overview
 */
adminRouter.get('/overview', async (_req: AuthenticatedRequest, res: Response): Promise<any> => {
  try {
    const now = new Date();
    await syncEventLifecycles(now);

    const [
      events,
      totalUsers,
      totalActivities,
      totalParticipants,
      totalCompletedChallenges,
      pointsStats,
    ] = await Promise.all([
      Event.find({ isSeededDemo: { $ne: true } }).lean(),
      User.countDocuments({ isVerified: true }),
      Activity.countDocuments({}),
      EventParticipant.countDocuments({}),
      EventParticipant.countDocuments({ completionStatus: 'completed' }),
      PointsTransaction.aggregate([
        { $match: { points: { $gt: 0 } } },
        { $group: { _id: null, totalIssued: { $sum: '$points' } } },
      ]),
    ]);

    const statusCounts = {
      draft: 0,
      upcoming: 0,
      live: 0,
      completed: 0,
      cancelled: 0,
    };

    for (const ev of events) {
      const status = computeEventStatus(ev, now);
      if (status in statusCounts) {
        statusCounts[status as keyof typeof statusCounts] += 1;
      }
    }

    return res.status(200).json({
      success: true,
      overview: {
        totalEvents: events.length,
        ...statusCounts,
        totalUsers,
        totalActivities,
        totalRegistrations: totalParticipants,
        totalCompletedChallenges,
        totalPointsDistributed: pointsStats[0]?.totalIssued || 0,
      },
    });
  } catch (error: any) {
    console.error('[adminOverview Error]', error);
    return res.status(500).json({ success: false, message: 'Failed to load admin overview.' });
  }
});

/**
 * 2. GET /api/admin/events
 */
adminRouter.get('/events', async (req: AuthenticatedRequest, res: Response): Promise<any> => {
  try {
    const now = new Date();
    await syncEventLifecycles(now);

    const statusFilter = String(req.query.status || '').toLowerCase();
    const events = await Event.find({ isSeededDemo: { $ne: true } })
      .sort({ createdAt: -1 })
      .lean();

    let serialized = await serializeEventsForUser(events, String(req.userId), now);
    if (statusFilter && statusFilter !== 'all') {
      serialized = serialized.filter((ev) => ev.status === statusFilter);
    }

    return res.status(200).json({
      success: true,
      events: serialized,
    });
  } catch (error: any) {
    console.error('[adminGetEvents Error]', error);
    return res.status(500).json({ success: false, message: 'Failed to load admin events.' });
  }
});

/**
 * 3. POST /api/admin/events
 */
adminRouter.post('/events', async (req: AuthenticatedRequest, res: Response): Promise<any> => {
  try {
    const validation = validateEventPayload(req.body, false);
    if (!validation.valid) {
      return res.status(400).json({ success: false, message: validation.error });
    }

    const now = new Date();
    const data = validation.data;
    const startDate: Date = data.startDate;
    const endDate: Date = data.endDate;
    const registrationStartDate: Date = data.registrationStartDate || now;
    const registrationEndDate: Date = data.registrationEndDate || endDate;

    if (endDate.getTime() <= startDate.getTime()) {
      return res.status(400).json({ success: false, message: 'End date must be after start date.' });
    }
    if (registrationEndDate.getTime() < registrationStartDate.getTime()) {
      return res.status(400).json({ success: false, message: 'Registration close date must be after open date.' });
    }
    if (registrationEndDate.getTime() > endDate.getTime()) {
      return res.status(400).json({ success: false, message: 'Registration close date cannot exceed event end date.' });
    }

    const event = new Event({
      ...data,
      registrationStartDate,
      registrationEndDate,
      createdBy: req.userId,
      registeredUserIds: [],
      isSeededDemo: false,
    });

    event.status = computeEventStatus(event, now);
    await event.save();

    await broadcastEventPublishedIfPublic(event);

    const [serialized] = await serializeEventsForUser([event.toObject()], String(req.userId), now);
    return res.status(201).json({
      success: true,
      message: 'Event created successfully.',
      event: serialized,
    });
  } catch (error: any) {
    console.error('[adminCreateEvent Error]', error);
    return res.status(500).json({ success: false, message: 'Failed to create event.' });
  }
});

/**
 * 4. PUT /api/admin/events/:id
 */
adminRouter.put('/events/:id', async (req: AuthenticatedRequest, res: Response): Promise<any> => {
  try {
    const id = String(req.params.id || '');
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid event ID.' });
    }

    const event = await Event.findById(id);
    if (!event) {
      return res.status(404).json({ success: false, message: 'Event not found.' });
    }

    const validation = validateEventPayload(req.body, true);
    if (!validation.valid) {
      return res.status(400).json({ success: false, message: validation.error });
    }

    const prevMode = resolveLifecycleMode(event);
    const data = validation.data;

    Object.assign(event, data);

    const startMs = new Date(event.startDate).getTime();
    const endMs = new Date(event.endDate).getTime();
    const regStartMs = new Date(event.registrationStartDate).getTime();
    const regEndMs = new Date(event.registrationEndDate).getTime();

    if (endMs <= startMs) {
      return res.status(400).json({ success: false, message: 'End date must be after start date.' });
    }
    if (regEndMs < regStartMs) {
      return res.status(400).json({ success: false, message: 'Registration close date must be after open date.' });
    }
    if (regEndMs > endMs) {
      return res.status(400).json({ success: false, message: 'Registration close date cannot exceed event end date.' });
    }

    const now = new Date();
    event.status = computeEventStatus(event, now);
    await event.save();

    if (prevMode === 'draft' && event.lifecycleMode === 'published') {
      await broadcastEventPublishedIfPublic(event);
    }

    const [serialized] = await serializeEventsForUser([event.toObject()], String(req.userId), now);
    return res.status(200).json({
      success: true,
      message: 'Event updated successfully.',
      event: serialized,
    });
  } catch (error: any) {
    console.error('[adminUpdateEvent Error]', error);
    return res.status(500).json({ success: false, message: 'Failed to update event.' });
  }
});

/**
 * 5. POST /api/admin/events/:id/publish
 */
adminRouter.post('/events/:id/publish', async (req: AuthenticatedRequest, res: Response): Promise<any> => {
  try {
    const id = String(req.params.id || '');
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid event ID.' });
    }

    const event = await Event.findById(id);
    if (!event) {
      return res.status(404).json({ success: false, message: 'Event not found.' });
    }

    const now = new Date();
    event.lifecycleMode = 'published';
    event.status = computeEventStatus(event, now);
    await event.save();

    await broadcastEventPublishedIfPublic(event);

    const [serialized] = await serializeEventsForUser([event.toObject()], String(req.userId), now);
    return res.status(200).json({
      success: true,
      message: 'Event published successfully.',
      event: serialized,
    });
  } catch (error: any) {
    console.error('[adminPublishEvent Error]', error);
    return res.status(500).json({ success: false, message: 'Failed to publish event.' });
  }
});

/**
 * 6. POST /api/admin/events/:id/start
 */
adminRouter.post('/events/:id/start', async (req: AuthenticatedRequest, res: Response): Promise<any> => {
  try {
    const id = String(req.params.id || '');
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid event ID.' });
    }

    const event = await Event.findById(id);
    if (!event) {
      return res.status(404).json({ success: false, message: 'Event not found.' });
    }

    const now = new Date();
    if (new Date(event.endDate).getTime() <= now.getTime()) {
      return res.status(400).json({
        success: false,
        message: 'Cannot start an event whose end date has already passed. Extend end date first.',
      });
    }

    const wasDraft = resolveLifecycleMode(event) === 'draft';
    event.lifecycleMode = 'published';
    if (new Date(event.startDate).getTime() > now.getTime()) {
      event.startDate = now;
    }
    if (new Date(event.registrationStartDate).getTime() > now.getTime()) {
      event.registrationStartDate = now;
    }
    event.resultsFinalizedAt = null;
    event.status = 'live';
    await event.save();

    if (wasDraft) {
      await broadcastEventPublishedIfPublic(event);
    }

    const [serialized] = await serializeEventsForUser([event.toObject()], String(req.userId), now);
    return res.status(200).json({
      success: true,
      message: 'Event started and is now live.',
      event: serialized,
    });
  } catch (error: any) {
    console.error('[adminStartEvent Error]', error);
    return res.status(500).json({ success: false, message: 'Failed to start event.' });
  }
});

/**
 * 7. POST /api/admin/events/:id/end
 */
adminRouter.post('/events/:id/end', async (req: AuthenticatedRequest, res: Response): Promise<any> => {
  try {
    const id = String(req.params.id || '');
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid event ID.' });
    }

    const event = await Event.findById(id);
    if (!event) {
      return res.status(404).json({ success: false, message: 'Event not found.' });
    }

    const now = new Date();
    const endedAt = new Date(now.getTime() - 1);
    event.lifecycleMode = 'published';
    if (new Date(event.endDate).getTime() >= now.getTime()) {
      event.endDate = endedAt;
    }
    if (new Date(event.registrationEndDate).getTime() >= now.getTime()) {
      event.registrationEndDate = endedAt;
    }
    await event.save();
    await finalizeEndedEvent(event, now);

    const [serialized] = await serializeEventsForUser([event.toObject()], String(req.userId), now);
    return res.status(200).json({
      success: true,
      message: 'Event ended and results finalized.',
      event: serialized,
    });
  } catch (error: any) {
    console.error('[adminEndEvent Error]', error);
    return res.status(500).json({ success: false, message: 'Failed to end event.' });
  }
});

/**
 * 8. POST /api/admin/events/:id/cancel
 */
adminRouter.post('/events/:id/cancel', async (req: AuthenticatedRequest, res: Response): Promise<any> => {
  try {
    const id = String(req.params.id || '');
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid event ID.' });
    }

    const event = await Event.findById(id);
    if (!event) {
      return res.status(404).json({ success: false, message: 'Event not found.' });
    }

    event.lifecycleMode = 'cancelled';
    event.status = 'cancelled';
    await event.save();

    const [serialized] = await serializeEventsForUser([event.toObject()], String(req.userId));
    return res.status(200).json({
      success: true,
      message: 'Event cancelled.',
      event: serialized,
    });
  } catch (error: any) {
    console.error('[adminCancelEvent Error]', error);
    return res.status(500).json({ success: false, message: 'Failed to cancel event.' });
  }
});

/**
 * 9. DELETE /api/admin/events/:id
 * Blocks deleting events that have awarded challenge rewards unless ?force=true, preserving points history.
 */
adminRouter.delete('/events/:id', async (req: AuthenticatedRequest, res: Response): Promise<any> => {
  try {
    const id = String(req.params.id || '');
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid event ID.' });
    }

    const event = await Event.findById(id);
    if (!event) {
      return res.status(404).json({ success: false, message: 'Event not found.' });
    }

    const hasAwardedRewards = await EventParticipant.exists({
      eventId: event._id,
      rewardAwarded: true,
    });

    if (hasAwardedRewards) {
      return res.status(400).json({
        success: false,
        message: 'Cannot delete an event with finalized challenge rewards. Cancel or keep it in Completed Events to preserve ledger integrity.',
      });
    }

    await EventParticipant.deleteMany({ eventId: event._id });
    await Event.deleteOne({ _id: event._id });

    return res.status(200).json({
      success: true,
      message: 'Event deleted successfully.',
      deletedId: id,
    });
  } catch (error: any) {
    console.error('[adminDeleteEvent Error]', error);
    return res.status(500).json({ success: false, message: 'Failed to delete event.' });
  }
});

/**
 * 10. GET /api/admin/events/:id/participants
 */
adminRouter.get('/events/:id/participants', async (req: AuthenticatedRequest, res: Response): Promise<any> => {
  try {
    const id = String(req.params.id || '');
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid event ID.' });
    }

    const event = await Event.findById(id).lean();
    if (!event) {
      return res.status(404).json({ success: false, message: 'Event not found.' });
    }

    const participants = await EventParticipant.find({ eventId: event._id })
      .sort({ totalDistanceKm: -1, joinedAt: 1 })
      .populate('userId', 'fullName username email role')
      .lean();

    return res.status(200).json({
      success: true,
      event: {
        id: String(event._id),
        title: event.title,
        status: computeEventStatus(event),
        targetDistanceKm: getEffectiveTargetDistanceKm(event),
        rewardPoints: event.rewardPoints ?? 100,
      },
      participants: participants
        .filter((p: any) => p.userId)
        .map((p: any) => ({
          id: String(p._id),
          userId: String(p.userId._id),
          fullName: p.userId.fullName,
          username: p.userId.username,
          email: p.userId.email,
          joinedAt: p.joinedAt,
          totalDistanceKm: Number((p.totalDistanceKm || 0).toFixed(3)),
          qualifyingRunsCount: p.qualifyingRunsCount || 0,
          qualifyingDaysCount: Array.isArray(p.qualifyingDays) ? p.qualifyingDays.length : 0,
          progressPercentage: p.progressPercentage || 0,
          completionStatus: p.completionStatus,
          completedAt: p.completedAt || null,
          rewardAwarded: Boolean(p.rewardAwarded),
        })),
    });
  } catch (error: any) {
    console.error('[adminEventParticipants Error]', error);
    return res.status(500).json({ success: false, message: 'Failed to load participants.' });
  }
});

/**
 * 11. GET /api/admin/events/:id/leaderboard
 */
adminRouter.get('/events/:id/leaderboard', async (req: AuthenticatedRequest, res: Response): Promise<any> => {
  try {
    const id = String(req.params.id || '');
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid event ID.' });
    }

    const event = await Event.findById(id).lean();
    if (!event) {
      return res.status(404).json({ success: false, message: 'Event not found.' });
    }

    const participants = await EventParticipant.find({ eventId: event._id })
      .populate('userId', 'fullName username email')
      .lean();

    const valid = participants.filter((p: any) => p.userId);
    const ranked = buildEventLeaderboardQueryRows(valid, event.challengeType);

    return res.status(200).json({
      success: true,
      event: {
        id: String(event._id),
        title: event.title,
        status: computeEventStatus(event),
        targetDistanceKm: getEffectiveTargetDistanceKm(event),
        rewardPoints: event.rewardPoints ?? 100,
      },
      leaderboard: ranked.map((p: any, idx: number) => ({
        rank: idx + 1,
        userId: String(p.userId._id),
        fullName: p.userId.fullName,
        username: p.userId.username,
        email: p.userId.email,
        totalDistanceKm: Number((p.totalDistanceKm || 0).toFixed(3)),
        qualifyingRunsCount: p.qualifyingRunsCount || 0,
        qualifyingDaysCount: Array.isArray(p.qualifyingDays) ? p.qualifyingDays.length : 0,
        progressPercentage: p.progressPercentage || 0,
        completionStatus: p.completionStatus,
        completedAt: p.completedAt || null,
        rewardAwarded: Boolean(p.rewardAwarded),
      })),
    });
  } catch (error: any) {
    console.error('[adminEventLeaderboard Error]', error);
    return res.status(500).json({ success: false, message: 'Failed to load admin event leaderboard.' });
  }
});

/**
 * 12. GET /api/admin/users
 * Lists users with current points balances and streak snapshots for admin management.
 */
adminRouter.get('/users', async (req: AuthenticatedRequest, res: Response): Promise<any> => {
  try {
    const q = String(req.query.q || '').trim();
    const filter: Record<string, any> = { isVerified: true };
    if (q) {
      const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(escaped, 'i');
      filter.$or = [{ fullName: regex }, { username: regex }, { email: regex }];
    }

    const users = await User.find(filter)
      .select('fullName username email role createdAt')
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();

    const userIds = users.map((u) => u._id);
    const [pointsDocs, streakDocs] = await Promise.all([
      UserPoints.find({ userId: { $in: userIds } }).lean(),
      UserStreak.find({ userId: { $in: userIds } }).lean(),
    ]);

    const pointsMap = new Map(pointsDocs.map((p) => [String(p.userId), p]));
    const streakMap = new Map(streakDocs.map((s) => [String(s.userId), s]));

    return res.status(200).json({
      success: true,
      users: users.map((u: any) => {
        const uid = String(u._id);
        const pts = pointsMap.get(uid);
        const st = streakMap.get(uid);
        return {
          id: uid,
          fullName: u.fullName,
          username: u.username,
          email: u.email,
          role: u.role === 'admin' ? 'admin' : 'user',
          pointsBalance: pts?.balance || 0,
          totalEarned: pts?.totalEarned || 0,
          currentStreak: st?.currentStreak || 0,
          longestStreak: st?.longestStreak || 0,
        };
      }),
    });
  } catch (error: any) {
    console.error('[adminUsers Error]', error);
    return res.status(500).json({ success: false, message: 'Failed to load users.' });
  }
});

/**
 * 13. GET /api/admin/points/ledger
 */
adminRouter.get('/points/ledger', async (req: AuthenticatedRequest, res: Response): Promise<any> => {
  try {
    const limitParam = Number(req.query.limit);
    const limit = Number.isFinite(limitParam) && limitParam > 0 ? Math.min(limitParam, 200) : 100;

    const txs = await PointsTransaction.find({})
      .sort({ createdAt: -1 })
      .limit(limit)
      .populate('userId', 'fullName username email')
      .populate('eventId', 'title')
      .populate('adjustedBy', 'fullName username email')
      .lean();

    return res.status(200).json({
      success: true,
      transactions: txs.map((tx: any) => ({
        id: String(tx._id),
        user: tx.userId
          ? {
              id: String(tx.userId._id),
              fullName: tx.userId.fullName,
              username: tx.userId.username,
              email: tx.userId.email,
            }
          : null,
        event: tx.eventId
          ? {
              id: String(tx.eventId._id),
              title: tx.eventId.title,
            }
          : null,
        adjustedBy: tx.adjustedBy
          ? {
              id: String(tx.adjustedBy._id),
              fullName: tx.adjustedBy.fullName,
              username: tx.adjustedBy.username,
            }
          : null,
        points: tx.points,
        balanceAfter: tx.balanceAfter,
        transactionType: tx.transactionType,
        description: tx.description,
        adjustmentReason: tx.adjustmentReason || null,
        createdAt: tx.createdAt,
      })),
    });
  } catch (error: any) {
    console.error('[adminPointsLedger Error]', error);
    return res.status(500).json({ success: false, message: 'Failed to load points ledger.' });
  }
});

/**
 * 14. POST /api/admin/points/adjust
 */
adminRouter.post('/points/adjust', async (req: AuthenticatedRequest, res: Response): Promise<any> => {
  try {
    const { userId, points, reason } = req.body;
    if (!userId || !mongoose.Types.ObjectId.isValid(String(userId))) {
      return res.status(400).json({ success: false, message: 'Valid target userId is required.' });
    }

    const targetUser = await User.findById(userId).select('_id fullName username email');
    if (!targetUser) {
      return res.status(404).json({ success: false, message: 'Target user not found.' });
    }

    const result = await adjustUserPointsByAdmin({
      targetUserId: String(targetUser._id),
      adminUserId: String(req.userId),
      points: Number(points),
      reason: String(reason || ''),
    });

    if (!result.success) {
      return res.status(result.statusCode).json({
        success: false,
        message: result.error,
      });
    }

    return res.status(200).json({
      success: true,
      message: 'Points balance adjusted and logged.',
      user: {
        id: String(targetUser._id),
        fullName: targetUser.fullName,
        username: targetUser.username,
        email: targetUser.email,
      },
      balance: result.balance,
      totalEarned: result.totalEarned,
      totalAdjusted: result.totalAdjusted,
      transaction: result.transaction,
    });
  } catch (error: any) {
    console.error('[adminAdjustPoints Error]', error);
    return res.status(500).json({ success: false, message: 'Failed to adjust user points.' });
  }
});
