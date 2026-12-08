import { Router, Request, Response } from 'express';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import { Event, IEvent } from '../models/Event';
import { EventParticipant } from '../models/EventParticipant';
import { User } from '../models/User';
import { Activity } from '../models/Activity';
import { getJwtSecret } from '../config/env';
import { requireAuth, AuthenticatedRequest } from '../middleware/authMiddleware';
import {
  computeEventStatus,
  isRegistrationOpenForEvent,
  resolveLifecycleMode,
  syncEventLifecycles,
} from '../services/eventLifecycleService';
import { getEffectiveTargetDistanceKm } from '../services/eventProgressService';
import { createNotificationIdempotent } from '../services/notificationService';

export const eventsRouter = Router();

/**
 * Best-effort optional authentication extractor for public/hybrid endpoints
 * so authenticated callers automatically receive personal challenge progress.
 */
async function resolveOptionalUser(req: Request): Promise<{ userId: string | null; isAdmin: boolean }> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return { userId: null, isAdmin: false };
  }
  try {
    const token = authHeader.split(' ')[1];
    const decoded: any = jwt.verify(token, getJwtSecret());
    const id = (decoded?.id || decoded?.userId)?.toString();
    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return { userId: null, isAdmin: false };
    }
    const user = await User.findById(id).select('_id role').lean();
    if (!user) {
      return { userId: null, isAdmin: false };
    }
    return { userId: String(user._id), isAdmin: user.role === 'admin' };
  } catch {
    return { userId: null, isAdmin: false };
  }
}

export function buildQualifyingConditionLabel(event: Pick<IEvent, 'challengeType' | 'targetDistanceKm' | 'minActivityDistanceKm' | 'targetDays' | 'targetKm' | 'targetDistanceMeters'>): string {
  const targetKm = getEffectiveTargetDistanceKm(event);
  const minRunKm = event.minActivityDistanceKm || 0.5;
  const days = event.targetDays || 1;

  switch (event.challengeType) {
    case 'DAILY_RUNNING':
      return `Complete GPS runs of at least ${minRunKm} km on ${days} different day${days > 1 ? 's' : ''}`;
    case 'WEEKLY_CHALLENGE':
      return `Cover ${targetKm} km this week (min ${minRunKm} km per GPS run)`;
    case 'MONTHLY_CHALLENGE':
      return `Cover ${targetKm} km this month (min ${minRunKm} km per GPS run)`;
    case 'COMMUNITY_TARGET':
      return `Help the community reach ${targetKm} km combined (min ${minRunKm} km run to qualify)`;
    case 'DISTANCE_TARGET':
    default:
      return days > 1
        ? `Cover ${targetKm} km across ${days} qualifying day${days > 1 ? 's' : ''} (min ${minRunKm} km/run)`
        : `Cover ${targetKm} km in valid GPS runs (min ${minRunKm} km/run)`;
  }
}

function serializeParticipantSummary(p: any, rewardPoints: number) {
  if (!p) return null;
  return {
    id: String(p._id),
    joinedAt: p.joinedAt,
    totalDistanceKm: Number((p.totalDistanceKm || 0).toFixed(3)),
    qualifyingDays: Array.isArray(p.qualifyingDays) ? p.qualifyingDays : [],
    qualifyingDaysCount: Array.isArray(p.qualifyingDays) ? p.qualifyingDays.length : 0,
    qualifyingRunsCount: p.qualifyingRunsCount || 0,
    progressPercentage: p.progressPercentage || 0,
    completionStatus: p.completionStatus,
    completedAt: p.completedAt || null,
    rewardAwarded: Boolean(p.rewardAwarded),
    pointsEarned: p.rewardAwarded ? rewardPoints : 0,
  };
}

export function buildEventLeaderboardQueryRows(participants: any[], challengeType: string) {
  const sorted = [...participants].sort((a, b) => {
    const aDone = a.completionStatus === 'completed' ? 1 : 0;
    const bDone = b.completionStatus === 'completed' ? 1 : 0;
    if (bDone !== aDone) return bDone - aDone;

    if (challengeType === 'DAILY_RUNNING') {
      const aDays = Array.isArray(a.qualifyingDays) ? a.qualifyingDays.length : 0;
      const bDays = Array.isArray(b.qualifyingDays) ? b.qualifyingDays.length : 0;
      if (bDays !== aDays) return bDays - aDays;
    }

    const distDiff = (b.totalDistanceKm || 0) - (a.totalDistanceKm || 0);
    if (Math.abs(distDiff) > 0.0001) return distDiff;

    if (a.completedAt && b.completedAt) {
      return new Date(a.completedAt).getTime() - new Date(b.completedAt).getTime();
    }
    return new Date(a.joinedAt).getTime() - new Date(b.joinedAt).getTime();
  });

  return sorted;
}

export async function serializeEventsForUser(
  events: any[],
  userId: string | null,
  now: Date = new Date()
) {
  if (events.length === 0) return [];

  const eventIds = events.map((e) => e._id);
  const [countAgg, communityAgg, myParticipations] = await Promise.all([
    EventParticipant.aggregate([
      { $match: { eventId: { $in: eventIds } } },
      {
        $group: {
          _id: '$eventId',
          count: { $sum: 1 },
          completedCount: {
            $sum: { $cond: [{ $eq: ['$completionStatus', 'completed'] }, 1, 0] },
          },
          communityDistanceKm: { $sum: '$totalDistanceKm' },
        },
      },
    ]),
    Promise.resolve(null),
    userId
      ? EventParticipant.find({
          eventId: { $in: eventIds },
          userId: new mongoose.Types.ObjectId(userId),
        }).lean()
      : Promise.resolve([]),
  ]);
  void communityAgg;

  const statsMap = new Map(countAgg.map((row: any) => [String(row._id), row]));
  const myMap = new Map(myParticipations.map((p: any) => [String(p.eventId), p]));

  return events.map((ev) => {
    const idStr = String(ev._id);
    const stats = statsMap.get(idStr);
    const myPart = myMap.get(idStr);
    const targetDistanceKm = getEffectiveTargetDistanceKm(ev);
    const status = computeEventStatus(ev, now);
    const regCheck = isRegistrationOpenForEvent(ev, now);
    const participantCount = Math.max(
      stats?.count || 0,
      Array.isArray(ev.registeredUserIds) ? ev.registeredUserIds.length : 0
    );

    return {
      _id: idStr,
      id: idStr,
      title: ev.title,
      description: ev.description,
      bannerUrl: ev.bannerUrl || '',
      category: ev.category || 'Running Challenge',
      challengeType: ev.challengeType || 'DISTANCE_TARGET',
      targetDistanceKm,
      minActivityDistanceKm: ev.minActivityDistanceKm || 0.5,
      targetDays: ev.targetDays || 1,
      rewardPoints: ev.rewardPoints ?? 100,
      rewardText: ev.rewardText || `${ev.rewardPoints ?? 100} RunWars Points`,
      qualifyingCondition: buildQualifyingConditionLabel(ev),
      startDate: ev.startDate,
      endDate: ev.endDate,
      registrationStartDate: ev.registrationStartDate || ev.createdAt || ev.startDate,
      registrationEndDate: ev.registrationEndDate || ev.endDate,
      maxParticipants: ev.maxParticipants ?? null,
      visibility: ev.visibility || 'public',
      lifecycleMode: resolveLifecycleMode(ev),
      status,
      registrationOpen: regCheck.open,
      registrationClosedReason: regCheck.reason || null,
      participantCount,
      completedCount: stats?.completedCount || 0,
      communityTotalDistanceKm: Number((stats?.communityDistanceKm || 0).toFixed(3)),
      resultsFinalizedAt: ev.resultsFinalizedAt || null,
      bannerAccent: ev.bannerAccent || '#27E8FF',
      isJoined: Boolean(myPart),
      myParticipation: serializeParticipantSummary(myPart, ev.rewardPoints ?? 100),
      createdAt: ev.createdAt,
      updatedAt: ev.updatedAt,
    };
  });
}

/**
 * 1. GET /api/events
 * Returns published non-demo events (live, upcoming, and optional completed).
 */
eventsRouter.get('/', async (req: Request, res: Response): Promise<any> => {
  try {
    const now = new Date();
    await syncEventLifecycles(now);

    const { userId } = await resolveOptionalUser(req);
    const tab = String(req.query.tab || '').toLowerCase();

    const query: Record<string, any> = {
      isSeededDemo: { $ne: true },
      lifecycleMode: { $nin: ['draft', 'cancelled'] },
      status: { $nin: ['draft', 'cancelled'] },
    };

    const events = await Event.find(query).sort({ startDate: 1 }).lean();
    let serialized = await serializeEventsForUser(events, userId, now);

    if (tab === 'live') {
      serialized = serialized.filter((e) => e.status === 'live');
    } else if (tab === 'upcoming') {
      serialized = serialized.filter((e) => e.status === 'upcoming');
    } else if (tab === 'completed') {
      serialized = serialized.filter((e) => e.status === 'completed');
    }

    return res.status(200).json({
      success: true,
      data: serialized,
    });
  } catch (error: any) {
    console.error('[getEvents Error]', error);
    return res.status(500).json({ success: false, message: 'Failed to retrieve events.' });
  }
});

/**
 * 2. GET /api/events/my
 * Returns events joined by the authenticated runner along with personal progress.
 */
eventsRouter.get('/my', requireAuth, async (req: AuthenticatedRequest, res: Response): Promise<any> => {
  try {
    const now = new Date();
    await syncEventLifecycles(now);

    const participations = await EventParticipant.find({
      userId: new mongoose.Types.ObjectId(String(req.userId)),
    })
      .sort({ joinedAt: -1 })
      .lean();

    if (participations.length === 0) {
      return res.status(200).json({ success: true, data: [] });
    }

    const eventIds = participations.map((p) => p.eventId);
    const events = await Event.find({
      _id: { $in: eventIds },
      isSeededDemo: { $ne: true },
    }).lean();

    const serialized = await serializeEventsForUser(events, String(req.userId), now);
    return res.status(200).json({
      success: true,
      data: serialized,
    });
  } catch (error: any) {
    console.error('[getMyEvents Error]', error);
    return res.status(500).json({ success: false, message: 'Failed to retrieve your challenges.' });
  }
});

/**
 * 3. GET /api/events/completed
 * Returns completed/ended events with winner info and caller's final position & points.
 */
eventsRouter.get('/completed', async (req: Request, res: Response): Promise<any> => {
  try {
    const now = new Date();
    await syncEventLifecycles(now);

    const { userId } = await resolveOptionalUser(req);
    const events = await Event.find({
      isSeededDemo: { $ne: true },
      lifecycleMode: 'published',
      status: 'completed',
    })
      .sort({ endDate: -1 })
      .lean();

    const serialized = await serializeEventsForUser(events, userId, now);

    // Enrich with winner & user's final position per completed event
    const enriched = await Promise.all(
      serialized.map(async (ev) => {
        const parts = await EventParticipant.find({ eventId: ev._id })
          .populate('userId', 'fullName username avatarUrl')
          .lean();

        const validParts = parts.filter((p: any) => p.userId);
        const ranked = buildEventLeaderboardQueryRows(validParts, ev.challengeType);

        const top = ranked[0];
        const winner = top
          ? {
              userId: String(top.userId._id),
              fullName: top.userId.fullName,
              username: top.userId.username,
              totalDistanceKm: Number((top.totalDistanceKm || 0).toFixed(3)),
              completionStatus: top.completionStatus,
              completedAt: top.completedAt || null,
            }
          : null;

        let myPosition: number | null = null;
        if (userId) {
          const idx = ranked.findIndex((p: any) => String(p.userId._id) === userId);
          if (idx !== -1) myPosition = idx + 1;
        }

        return {
          ...ev,
          winner,
          myPosition,
        };
      })
    );

    return res.status(200).json({
      success: true,
      data: enriched,
    });
  } catch (error: any) {
    console.error('[getCompletedEvents Error]', error);
    return res.status(500).json({ success: false, message: 'Failed to load completed events.' });
  }
});

/**
 * 4. GET /api/events/surprise-gifts-standing
 * Preserved existing overall standing endpoint.
 */
eventsRouter.get('/surprise-gifts-standing', async (req: Request, res: Response): Promise<any> => {
  try {
    const distanceAgg = await Activity.aggregate([
      {
        $group: {
          _id: '$userId',
          totalKm: { $sum: '$distanceKm' },
          runsCount: { $sum: 1 },
        },
      },
      { $sort: { totalKm: -1 } },
    ]);

    const userIds = distanceAgg.map((a) => a._id).filter(Boolean);
    const users = await User.find({ _id: { $in: userIds }, isVerified: true })
      .select('fullName username privacySettings')
      .lean();
    const userMap = new Map(users.map((u) => [u._id.toString(), u]));

    const rankedRunners = distanceAgg
      .filter((item) => {
        const u = userMap.get(item._id.toString());
        return u && u.privacySettings?.showInLeaderboards !== false;
      })
      .map((item, index) => {
        const u = userMap.get(item._id.toString())!;
        return {
          rank: index + 1,
          userId: u._id.toString(),
          name: u.fullName || u.username,
          username: u.username,
          totalKm: Number(item.totalKm.toFixed(2)),
        };
      });

    const podiumEntries: { rank: number; name: string; label: string }[] = [];
    if (rankedRunners[1]) podiumEntries.push({ rank: 2, name: rankedRunners[1].name, label: '#2' });
    if (rankedRunners[0]) podiumEntries.push({ rank: 1, name: rankedRunners[0].name, label: '#1' });
    if (rankedRunners[2]) podiumEntries.push({ rank: 3, name: rankedRunners[2].name, label: '#3' });

    let userStanding: { rank: number; gapKm: number; gapText: string } | null = null;
    const { userId } = await resolveOptionalUser(req);
    if (userId && rankedRunners.length > 0) {
      const foundIdx = rankedRunners.findIndex((r) => r.userId === userId);
      if (foundIdx !== -1) {
        const rank = foundIdx + 1;
        const thirdPlace = rankedRunners[2];
        const myScore = rankedRunners[foundIdx].totalKm;
        const gapKm = thirdPlace ? Math.max(0, Number((thirdPlace.totalKm - myScore).toFixed(2))) : 0;
        const gapText =
          rank <= 3
            ? `You are #${rank} • Currently in top 3`
            : `You are #${rank} • ${gapKm.toFixed(2)} km behind #3`;
        userStanding = { rank, gapKm, gapText };
      }
    }

    return res.status(200).json({
      success: true,
      topThree: podiumEntries,
      userStanding,
    });
  } catch (error: any) {
    console.error('[getSurpriseGiftsStanding Error]', error);
    return res.status(500).json({ success: false, message: 'Failed to compute event standing.' });
  }
});

/**
 * 5. GET /api/events/:id
 * Returns full details of a published event (or any status for admin).
 */
eventsRouter.get('/:id', async (req: Request, res: Response): Promise<any> => {
  try {
    const id = String(req.params.id || '');
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid event ID.' });
    }

    const now = new Date();
    await syncEventLifecycles(now);

    const { userId, isAdmin } = await resolveOptionalUser(req);
    const event = await Event.findOne({ _id: id, isSeededDemo: { $ne: true } }).lean();
    if (!event) {
      return res.status(404).json({ success: false, message: 'Event not found.' });
    }

    const mode = resolveLifecycleMode(event);
    if (mode === 'draft' && !isAdmin) {
      return res.status(404).json({ success: false, message: 'Event not found.' });
    }

    const [serialized] = await serializeEventsForUser([event], userId, now);
    return res.status(200).json({
      success: true,
      event: serialized,
    });
  } catch (error: any) {
    console.error('[getEventDetail Error]', error);
    return res.status(500).json({ success: false, message: 'Failed to fetch event details.' });
  }
});

/**
 * 6. GET /api/events/:id/leaderboard
 * Live event leaderboard derived strictly from registered EventParticipant records.
 */
eventsRouter.get('/:id/leaderboard', async (req: Request, res: Response): Promise<any> => {
  try {
    const id = String(req.params.id || '');
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid event ID.' });
    }

    const now = new Date();
    await syncEventLifecycles(now);

    const { userId, isAdmin } = await resolveOptionalUser(req);
    const event = await Event.findOne({ _id: id, isSeededDemo: { $ne: true } }).lean();
    if (!event) {
      return res.status(404).json({ success: false, message: 'Event not found.' });
    }

    if (resolveLifecycleMode(event) === 'draft' && !isAdmin) {
      return res.status(404).json({ success: false, message: 'Event not found.' });
    }

    const participants = await EventParticipant.find({ eventId: event._id })
      .populate('userId', 'fullName username avatarUrl')
      .lean();

    const validParticipants = participants.filter((p: any) => p.userId);
    const rankedRaw = buildEventLeaderboardQueryRows(validParticipants, event.challengeType);

    const leaderboard = rankedRaw.map((p: any, idx: number) => ({
      rank: idx + 1,
      userId: String(p.userId._id),
      fullName: p.userId.fullName,
      username: p.userId.username,
      avatarUrl: p.userId.avatarUrl || '',
      totalDistanceKm: Number((p.totalDistanceKm || 0).toFixed(3)),
      qualifyingRunsCount: p.qualifyingRunsCount || 0,
      qualifyingDaysCount: Array.isArray(p.qualifyingDays) ? p.qualifyingDays.length : 0,
      progressPercentage: p.progressPercentage || 0,
      completionStatus: p.completionStatus,
      completedAt: p.completedAt || null,
      rewardAwarded: Boolean(p.rewardAwarded),
      pointsEarned: p.rewardAwarded ? event.rewardPoints ?? 100 : 0,
      isCurrentUser: Boolean(userId && String(p.userId._id) === userId),
    }));

    const myStanding = userId ? leaderboard.find((row) => row.userId === userId) || null : null;

    return res.status(200).json({
      success: true,
      event: {
        id: String(event._id),
        title: event.title,
        status: computeEventStatus(event, now),
        challengeType: event.challengeType,
        targetDistanceKm: getEffectiveTargetDistanceKm(event),
        targetDays: event.targetDays || 1,
        rewardPoints: event.rewardPoints ?? 100,
      },
      participantCount: leaderboard.length,
      myStanding,
      leaderboard,
    });
  } catch (error: any) {
    console.error('[getEventLeaderboard Error]', error);
    return res.status(500).json({ success: false, message: 'Failed to retrieve event leaderboard.' });
  }
});

/**
 * Shared handler for joining an event (mounted at both /:id/join and /:id/register).
 */
async function handleJoinEvent(req: AuthenticatedRequest, res: Response): Promise<any> {
  try {
    const id = String(req.params.id || '');
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid event ID.' });
    }

    const now = new Date();
    await syncEventLifecycles(now);

    const event = await Event.findOne({ _id: id, isSeededDemo: { $ne: true } });
    if (!event) {
      return res.status(404).json({ success: false, message: 'Event not found.' });
    }

    const regCheck = isRegistrationOpenForEvent(event, now);
    if (!regCheck.open) {
      return res.status(400).json({
        success: false,
        message: regCheck.reason || 'Registration is closed for this event.',
      });
    }

    const userObjId = new mongoose.Types.ObjectId(String(req.userId));
    const existingParticipant = await EventParticipant.findOne({
      eventId: event._id,
      userId: userObjId,
    });

    if (existingParticipant) {
      return res.status(409).json({
        success: false,
        alreadyJoined: true,
        message: 'You have already joined this event.',
        participant: serializeParticipantSummary(existingParticipant, event.rewardPoints),
      });
    }

    if (typeof event.maxParticipants === 'number' && event.maxParticipants > 0) {
      const currentCount = await EventParticipant.countDocuments({ eventId: event._id });
      if (currentCount >= event.maxParticipants) {
        return res.status(400).json({
          success: false,
          message: 'This event has reached its maximum participant limit.',
        });
      }
    }

    const participant = await EventParticipant.create({
      eventId: event._id,
      userId: userObjId,
      joinedAt: now,
      completionStatus: 'joined',
      progressPercentage: 0,
      totalDistanceKm: 0,
      qualifyingDays: [],
      qualifyingRunsCount: 0,
      countedActivityIds: [],
      rewardAwarded: false,
    });

    await Event.updateOne(
      { _id: event._id },
      { $addToSet: { registeredUserIds: userObjId } }
    );

    await createNotificationIdempotent({
      userId: String(req.userId),
      eventId: String(event._id),
      type: 'REGISTRATION_SUCCESS',
      title: 'Challenge Joined!',
      message: `You are registered for "${event.title}". Runs completed from now until ${new Date(event.endDate).toLocaleDateString()} count toward your goal!`,
      dedupeKey: `reg_success:${event._id}:${req.userId}`,
    });

    const participantCount = await EventParticipant.countDocuments({ eventId: event._id });

    return res.status(200).json({
      success: true,
      message: 'Successfully joined event.',
      registered: true,
      participantCount,
      participant: serializeParticipantSummary(participant, event.rewardPoints),
    });
  } catch (error: any) {
    if (error?.code === 11000) {
      return res.status(409).json({
        success: false,
        alreadyJoined: true,
        message: 'You have already joined this event.',
      });
    }
    console.error('[joinEvent Error]', error);
    return res.status(500).json({ success: false, message: 'Failed to join event.' });
  }
}

eventsRouter.post('/:id/join', requireAuth, handleJoinEvent);
eventsRouter.post('/:id/register', requireAuth, handleJoinEvent);

/**
 * 7. POST /api/events/:id/leave
 * Withdraws from an active/upcoming event unless already completed or event ended.
 */
eventsRouter.post('/:id/leave', requireAuth, async (req: AuthenticatedRequest, res: Response): Promise<any> => {
  try {
    const id = String(req.params.id || '');
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid event ID.' });
    }

    const now = new Date();
    await syncEventLifecycles(now);

    const event = await Event.findById(id);
    if (!event) {
      return res.status(404).json({ success: false, message: 'Event not found.' });
    }

    if (computeEventStatus(event, now) === 'completed') {
      return res.status(400).json({
        success: false,
        message: 'Cannot leave an event that has already completed.',
      });
    }

    const userObjId = new mongoose.Types.ObjectId(String(req.userId));
    const participant = await EventParticipant.findOne({
      eventId: event._id,
      userId: userObjId,
    });

    if (!participant) {
      return res.status(404).json({
        success: false,
        message: 'You are not registered for this event.',
      });
    }

    if (participant.completionStatus === 'completed' || participant.rewardAwarded) {
      return res.status(400).json({
        success: false,
        message: 'Cannot leave a challenge after completing it and earning rewards.',
      });
    }

    await EventParticipant.deleteOne({ _id: participant._id });
    await Event.updateOne(
      { _id: event._id },
      { $pull: { registeredUserIds: userObjId } }
    );

    return res.status(200).json({
      success: true,
      message: 'Left event successfully.',
    });
  } catch (error: any) {
    console.error('[leaveEvent Error]', error);
    return res.status(500).json({ success: false, message: 'Failed to leave event.' });
  }
});
