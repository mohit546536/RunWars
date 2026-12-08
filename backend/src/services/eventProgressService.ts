import mongoose from 'mongoose';
import { Activity, IActivity } from '../models/Activity';
import { Event, IEvent } from '../models/Event';
import { EventParticipant, IEventParticipant, ParticipantCompletionStatus } from '../models/EventParticipant';
import {
  getDateKeyInTimezone,
  getStreakTimezone,
  validateGpsActivityEligibility,
} from './streakService';
import { computeEventStatus, syncEventLifecycles } from './eventLifecycleService';
import { awardChallengePointsIdempotent } from './pointsService';
import { createNotificationIdempotent } from './notificationService';

function roundKm(val: number): number {
  return Math.round(val * 1000) / 1000;
}

export function getEffectiveTargetDistanceKm(event: Pick<IEvent, 'targetDistanceKm' | 'targetKm' | 'targetDistanceMeters'>): number {
  if (typeof event.targetDistanceKm === 'number' && event.targetDistanceKm > 0) {
    return event.targetDistanceKm;
  }
  if (typeof event.targetKm === 'number' && event.targetKm > 0) {
    return event.targetKm;
  }
  if (typeof event.targetDistanceMeters === 'number' && event.targetDistanceMeters > 0) {
    return event.targetDistanceMeters / 1000;
  }
  return 5;
}

export function computeIndividualProgress(
  event: Pick<IEvent, 'challengeType' | 'targetDistanceKm' | 'targetDays' | 'targetKm' | 'targetDistanceMeters'>,
  participant: Pick<IEventParticipant, 'totalDistanceKm' | 'qualifyingDays' | 'qualifyingRunsCount'>
): { progressPercentage: number; completed: boolean } {
  const targetKm = getEffectiveTargetDistanceKm(event);
  const targetDays = Math.max(1, event.targetDays || 1);
  const uniqueDaysCount = Array.isArray(participant.qualifyingDays)
    ? new Set(participant.qualifyingDays).size
    : 0;

  if (event.challengeType === 'DAILY_RUNNING') {
    const pct = Math.min(100, Math.round((uniqueDaysCount / targetDays) * 100));
    return {
      progressPercentage: pct,
      completed: uniqueDaysCount >= targetDays,
    };
  }

  if (targetDays > 1) {
    const distanceRatio = Math.min(1, participant.totalDistanceKm / targetKm);
    const daysRatio = Math.min(1, uniqueDaysCount / targetDays);
    const pct = Math.min(100, Math.round(Math.min(distanceRatio, daysRatio) * 100));
    return {
      progressPercentage: pct,
      completed: participant.totalDistanceKm >= targetKm && uniqueDaysCount >= targetDays,
    };
  }

  const pct = Math.min(100, Math.round((participant.totalDistanceKm / targetKm) * 100));
  return {
    progressPercentage: pct,
    completed: participant.totalDistanceKm >= targetKm,
  };
}

export interface EvaluatedEventUpdate {
  eventId: string;
  eventTitle: string;
  progressPercentage: number;
  completionStatus: ParticipantCompletionStatus;
  pointsAwarded: number;
}

/**
 * Evaluates a newly saved GPS activity against every live challenge the runner
 * has joined. Strictly rejects:
 * - non-GPS / manual / spoofed activities
 * - runs completed outside the event's [max(startDate, joinedAt), endDate] window
 * - runs shorter than event.minActivityDistanceKm
 * - duplicate evaluation of the same activityId
 */
export async function evaluateActivityAgainstJoinedEvents(
  userId: string,
  activity: IActivity,
  now: Date = new Date()
): Promise<EvaluatedEventUpdate[]> {
  const gpsCheck = validateGpsActivityEligibility(activity);
  if (!gpsCheck.valid) {
    return [];
  }

  await syncEventLifecycles(now);

  const userObjId = new mongoose.Types.ObjectId(userId);
  const activityObjId = new mongoose.Types.ObjectId(String(activity._id));
  const activityCompletedAt = activity.completedAt ? new Date(activity.completedAt) : now;
  const activityMs = activityCompletedAt.getTime();
  const timezone = getStreakTimezone();
  const runDateKey = getDateKeyInTimezone(activityCompletedAt, timezone);

  const openParticipations = await EventParticipant.find({
    userId: userObjId,
    completionStatus: { $in: ['joined', 'in_progress'] },
  });

  if (openParticipations.length === 0) {
    return [];
  }

  const eventIds = openParticipations.map((p) => p.eventId);
  const events = await Event.find({
    _id: { $in: eventIds },
    lifecycleMode: 'published',
  });
  const eventMap = new Map(events.map((ev) => [String(ev._id), ev]));

  const results: EvaluatedEventUpdate[] = [];

  for (const participant of openParticipations) {
    const event = eventMap.get(String(participant.eventId));
    if (!event) continue;

    const currentStatus = computeEventStatus(event, now);
    if (currentStatus !== 'live') {
      continue;
    }

    const startMs = new Date(event.startDate).getTime();
    const endMs = new Date(event.endDate).getTime();
    const joinedMs = new Date(participant.joinedAt).getTime();

    // Must occur during active event AND after user registered
    if (activityMs < startMs || activityMs > endMs || activityMs < joinedMs) {
      continue;
    }

    const minActDist = Math.max(0.01, event.minActivityDistanceKm || 0.01);
    if (activity.distanceKm < minActDist) {
      continue;
    }

    const prevProgress = participant.progressPercentage || 0;

    // Atomically prevent duplicate activity counting
    const claimed = await EventParticipant.findOneAndUpdate(
      {
        _id: participant._id,
        countedActivityIds: { $ne: activityObjId },
        completionStatus: { $in: ['joined', 'in_progress'] },
      },
      {
        $addToSet: {
          countedActivityIds: activityObjId,
          qualifyingDays: runDateKey,
        },
        $inc: {
          totalDistanceKm: roundKm(activity.distanceKm),
          qualifyingRunsCount: 1,
        },
      },
      { new: true }
    );

    if (!claimed) {
      continue;
    }

    claimed.totalDistanceKm = roundKm(claimed.totalDistanceKm);
    let pointsAwarded = 0;

    if (event.challengeType === 'COMMUNITY_TARGET') {
      const targetKm = getEffectiveTargetDistanceKm(event);
      const agg = await EventParticipant.aggregate([
        { $match: { eventId: event._id } },
        { $group: { _id: '$eventId', communityTotalKm: { $sum: '$totalDistanceKm' } } },
      ]);
      const communityTotalKm = roundKm(agg[0]?.communityTotalKm || claimed.totalDistanceKm);
      const communityPct = Math.min(100, Math.round((communityTotalKm / targetKm) * 100));
      const communityComplete = communityTotalKm >= targetKm;

      claimed.progressPercentage = communityPct;
      if (communityComplete && claimed.qualifyingRunsCount >= 1) {
        claimed.completionStatus = 'completed';
        claimed.completedAt = now;
      } else {
        claimed.completionStatus = 'in_progress';
      }
      await claimed.save();

      if (claimed.completionStatus === 'completed') {
        await createNotificationIdempotent({
          userId,
          eventId: String(event._id),
          type: 'CHALLENGE_COMPLETED',
          title: 'Community Challenge Completed!',
          message: `The RunWars community reached ${targetKm} km in "${event.title}"!`,
          dedupeKey: `challenge_completed:${event._id}:${userId}`,
        });

        const rewardRes = await awardChallengePointsIdempotent({
          userId,
          eventId: String(event._id),
          participantId: String(claimed._id),
          points: event.rewardPoints,
          eventTitle: event.title,
        });
        if (rewardRes.awarded) {
          pointsAwarded = rewardRes.pointsAwarded;
        }

        // Complete all other active contributors in the same community event
        const teammates = await EventParticipant.find({
          eventId: event._id,
          _id: { $ne: claimed._id },
          completionStatus: 'in_progress',
          qualifyingRunsCount: { $gte: 1 },
        });
        for (const mate of teammates) {
          mate.progressPercentage = 100;
          mate.completionStatus = 'completed';
          mate.completedAt = now;
          await mate.save();

          await createNotificationIdempotent({
            userId: String(mate.userId),
            eventId: String(event._id),
            type: 'CHALLENGE_COMPLETED',
            title: 'Community Challenge Completed!',
            message: `The community reached the goal for "${event.title}"!`,
            dedupeKey: `challenge_completed:${event._id}:${mate.userId}`,
          });

          await awardChallengePointsIdempotent({
            userId: String(mate.userId),
            eventId: String(event._id),
            participantId: String(mate._id),
            points: event.rewardPoints,
            eventTitle: event.title,
          });
        }
      } else if (prevProgress < 50 && claimed.progressPercentage >= 50) {
        await createNotificationIdempotent({
          userId,
          eventId: String(event._id),
          type: 'PROGRESS_MILESTONE',
          title: '50% Community Goal Reached!',
          message: `The community passed 50% progress on "${event.title}". Keep running!`,
          dedupeKey: `milestone_50:${event._id}:${userId}`,
        });
      }
    } else {
      const { progressPercentage, completed } = computeIndividualProgress(event, claimed);
      claimed.progressPercentage = progressPercentage;

      if (completed) {
        claimed.completionStatus = 'completed';
        claimed.completedAt = now;
      } else {
        claimed.completionStatus = 'in_progress';
      }
      await claimed.save();

      if (completed) {
        await createNotificationIdempotent({
          userId,
          eventId: String(event._id),
          type: 'CHALLENGE_COMPLETED',
          title: 'Challenge Completed!',
          message: `Congratulations! You completed "${event.title}".`,
          dedupeKey: `challenge_completed:${event._id}:${userId}`,
        });

        const rewardRes = await awardChallengePointsIdempotent({
          userId,
          eventId: String(event._id),
          participantId: String(claimed._id),
          points: event.rewardPoints,
          eventTitle: event.title,
        });
        if (rewardRes.awarded) {
          pointsAwarded = rewardRes.pointsAwarded;
        }
      } else if (prevProgress < 50 && progressPercentage >= 50) {
        await createNotificationIdempotent({
          userId,
          eventId: String(event._id),
          type: 'PROGRESS_MILESTONE',
          title: '50% Challenge Milestone!',
          message: `You are ${progressPercentage}% of the way through "${event.title}". Keep going!`,
          dedupeKey: `milestone_50:${event._id}:${userId}`,
        });
      }
    }

    results.push({
      eventId: String(event._id),
      eventTitle: event.title,
      progressPercentage: claimed.progressPercentage,
      completionStatus: claimed.completionStatus,
      pointsAwarded,
    });
  }

  return results;
}

/**
 * Recalculates active (non-completed) challenge progress if an activity is deleted.
 * Completed challenges and settled reward ledger entries are preserved intentionally.
 */
export async function recalculateEventsOnActivityDeleted(
  userId: string,
  deletedActivityId: string
): Promise<void> {
  const userObjId = new mongoose.Types.ObjectId(userId);
  const actObjId = new mongoose.Types.ObjectId(deletedActivityId);
  const timezone = getStreakTimezone();

  const affected = await EventParticipant.find({
    userId: userObjId,
    countedActivityIds: actObjId,
    completionStatus: { $in: ['joined', 'in_progress'] },
  });

  if (affected.length === 0) {
    return;
  }

  for (const participant of affected) {
    const remainingIds = participant.countedActivityIds.filter(
      (id) => String(id) !== deletedActivityId
    );
    const remainingActivities =
      remainingIds.length > 0
        ? await Activity.find({ _id: { $in: remainingIds }, userId: userObjId })
        : [];

    const validRemaining = remainingActivities.filter(
      (a) => validateGpsActivityEligibility(a).valid
    );

    const totalDistanceKm = roundKm(
      validRemaining.reduce((sum, a) => sum + (a.distanceKm || 0), 0)
    );
    const qualifyingDays = Array.from(
      new Set(
        validRemaining.map((a) =>
          getDateKeyInTimezone(new Date(a.completedAt), timezone)
        )
      )
    ).sort();

    participant.countedActivityIds = validRemaining.map(
      (a) => new mongoose.Types.ObjectId(String(a._id))
    );
    participant.totalDistanceKm = totalDistanceKm;
    participant.qualifyingDays = qualifyingDays;
    participant.qualifyingRunsCount = validRemaining.length;

    const event = await Event.findById(participant.eventId);
    if (event) {
      const { progressPercentage } = computeIndividualProgress(event, participant);
      participant.progressPercentage = progressPercentage;
    } else {
      participant.progressPercentage = 0;
    }

    participant.completionStatus =
      participant.qualifyingRunsCount > 0 ? 'in_progress' : 'joined';
    await participant.save();
  }
}
