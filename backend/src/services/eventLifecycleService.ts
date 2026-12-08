import mongoose from 'mongoose';
import { Event, IEvent, EventStatus, EventLifecycleMode } from '../models/Event';
import { EventParticipant } from '../models/EventParticipant';
import { broadcastNotificationToUsers } from './notificationService';

const HOURS_24_MS = 24 * 60 * 60 * 1000;
let lifecycleTimer: NodeJS.Timeout | null = null;
let syncPromise: Promise<void> | null = null;

export function resolveLifecycleMode(event: Pick<IEvent, 'lifecycleMode' | 'status'>): EventLifecycleMode {
  if (event.lifecycleMode === 'draft' || event.lifecycleMode === 'cancelled' || event.lifecycleMode === 'published') {
    return event.lifecycleMode;
  }
  if (event.status === 'draft') return 'draft';
  if (event.status === 'cancelled') return 'cancelled';
  return 'published';
}

/**
 * Computes authoritative event status from lifecycleMode and event start/end window.
 */
export function computeEventStatus(
  event: Pick<IEvent, 'lifecycleMode' | 'status' | 'startDate' | 'endDate' | 'resultsFinalizedAt'>,
  now: Date = new Date()
): EventStatus {
  const mode = resolveLifecycleMode(event);
  if (mode === 'draft') return 'draft';
  if (mode === 'cancelled') return 'cancelled';

  if (event.resultsFinalizedAt) {
    return 'completed';
  }

  const nowMs = now.getTime();
  const startMs = new Date(event.startDate).getTime();
  const endMs = new Date(event.endDate).getTime();

  if (nowMs < startMs) return 'upcoming';
  if (nowMs < endMs) return 'live';
  return 'completed';
}

export function isRegistrationOpenForEvent(
  event: Pick<IEvent, 'lifecycleMode' | 'status' | 'startDate' | 'endDate' | 'registrationStartDate' | 'registrationEndDate'>,
  now: Date = new Date()
): { open: boolean; reason?: string } {
  const status = computeEventStatus(event, now);
  if (status === 'draft') {
    return { open: false, reason: 'This event has not been published yet.' };
  }
  if (status === 'cancelled') {
    return { open: false, reason: 'This event has been cancelled.' };
  }
  if (status === 'completed') {
    return { open: false, reason: 'This event has already ended.' };
  }

  const nowMs = now.getTime();
  const regStartMs = event.registrationStartDate
    ? new Date(event.registrationStartDate).getTime()
    : 0;
  const regEndMs = event.registrationEndDate
    ? new Date(event.registrationEndDate).getTime()
    : new Date(event.endDate).getTime();

  if (nowMs < regStartMs) {
    return { open: false, reason: 'Registration has not opened yet.' };
  }
  if (nowMs > regEndMs) {
    return { open: false, reason: 'Registration window for this event has closed.' };
  }

  return { open: true };
}

/**
 * Transitions non-completed participants on an ended event to 'expired'
 * while strictly preserving completed participants, rankings, and points ledger records.
 */
export async function finalizeEndedEvent(
  event: IEvent,
  now: Date = new Date()
): Promise<void> {
  const eventObjId = new mongoose.Types.ObjectId(String(event._id));

  const incompleteParticipants = await EventParticipant.find({
    eventId: eventObjId,
    completionStatus: { $in: ['joined', 'in_progress'] },
  }).select('_id userId');

  if (incompleteParticipants.length > 0) {
    await EventParticipant.updateMany(
      {
        eventId: eventObjId,
        completionStatus: { $in: ['joined', 'in_progress'] },
      },
      {
        $set: { completionStatus: 'expired' },
      }
    );

    const expiredUserIds = incompleteParticipants.map((p) => String(p.userId));
    await broadcastNotificationToUsers({
      userIds: expiredUserIds,
      eventId: String(event._id),
      type: 'EVENT_EXPIRED',
      title: 'Event Completed',
      message: `"${event.title}" has ended. Check final standings and results in Completed Events.`,
      dedupePrefix: `event_expired:${event._id}`,
    });
  }

  if (event.status !== 'completed' || !event.resultsFinalizedAt) {
    event.status = 'completed';
    event.resultsFinalizedAt = event.resultsFinalizedAt || now;
    await event.save();
  }
}

/**
 * Synchronizes lifecycle status across all published events and sends timely
 * EVENT_STARTING_SOON / EVENT_ENDING_SOON / EVENT_EXPIRED notifications idempotently.
 */
export async function syncEventLifecycles(now: Date = new Date()): Promise<void> {
  if (syncPromise) {
    return syncPromise;
  }

  syncPromise = (async () => {
    try {
      const publishedEvents = await Event.find({
        lifecycleMode: 'published',
        $or: [
          { status: { $in: ['upcoming', 'live', 'active'] } },
          { endDate: { $lte: now }, resultsFinalizedAt: null },
        ],
      });

      const nowMs = now.getTime();

      for (const ev of publishedEvents) {
        const computed = computeEventStatus(ev, now);
        const startMs = new Date(ev.startDate).getTime();
        const endMs = new Date(ev.endDate).getTime();

        if (computed === 'completed') {
          await finalizeEndedEvent(ev, now);
          continue;
        }

        if (ev.status !== computed) {
          ev.status = computed;
          await ev.save();
        }

        // Send starting-soon notice to registered runners within 24h before start
        if (computed === 'upcoming' && startMs - nowMs > 0 && startMs - nowMs <= HOURS_24_MS) {
          const participants = await EventParticipant.find({ eventId: ev._id }).select('userId');
          if (participants.length > 0) {
            await broadcastNotificationToUsers({
              userIds: participants.map((p) => String(p.userId)),
              eventId: String(ev._id),
              type: 'EVENT_STARTING_SOON',
              title: 'Event Starting Soon',
              message: `"${ev.title}" starts soon! Lace up your running shoes.`,
              dedupePrefix: `event_starting_soon:${ev._id}`,
            });
          }
        }

        // Send ending-soon notice to non-completed runners within 24h before end
        if (computed === 'live' && endMs - nowMs > 0 && endMs - nowMs <= HOURS_24_MS) {
          const activeParticipants = await EventParticipant.find({
            eventId: ev._id,
            completionStatus: { $in: ['joined', 'in_progress'] },
          }).select('userId');
          if (activeParticipants.length > 0) {
            await broadcastNotificationToUsers({
              userIds: activeParticipants.map((p) => String(p.userId)),
              eventId: String(ev._id),
              type: 'EVENT_ENDING_SOON',
              title: 'Event Ending Soon',
              message: `"${ev.title}" ends in less than 24 hours. Complete your target distance before it closes!`,
              dedupePrefix: `event_ending_soon:${ev._id}`,
            });
          }
        }
      }
    } catch (error: any) {
      console.error('[syncEventLifecycles Error]', error?.message || error);
    } finally {
      syncPromise = null;
    }
  })();

  return syncPromise;
}

export function startEventScheduler(intervalMs = 60_000): void {
  if (lifecycleTimer) return;
  lifecycleTimer = setInterval(() => {
    syncEventLifecycles().catch((err) => {
      console.error('[EventScheduler Error]', err?.message || err);
    });
  }, intervalMs);
  lifecycleTimer.unref();
}

export function stopEventScheduler(): void {
  if (lifecycleTimer) {
    clearInterval(lifecycleTimer);
    lifecycleTimer = null;
  }
}
