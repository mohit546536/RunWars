import mongoose from 'mongoose';
import { Notification, NotificationType, INotification } from '../models/Notification';

export interface CreateNotificationInput {
  userId: string | mongoose.Types.ObjectId;
  eventId?: string | mongoose.Types.ObjectId | null;
  type: NotificationType;
  title: string;
  message: string;
  dedupeKey: string;
}

/**
 * Persists an in-app notification idempotently using (userId, dedupeKey).
 * Duplicate triggers silently return null without throwing errors.
 */
export async function createNotificationIdempotent(
  input: CreateNotificationInput
): Promise<INotification | null> {
  try {
    const doc = await Notification.create({
      userId: new mongoose.Types.ObjectId(String(input.userId)),
      eventId: input.eventId ? new mongoose.Types.ObjectId(String(input.eventId)) : null,
      type: input.type,
      title: input.title,
      message: input.message,
      isRead: false,
      dedupeKey: input.dedupeKey,
    });
    return doc;
  } catch (error: any) {
    if (error?.code === 11000) {
      return null;
    }
    console.error('[createNotificationIdempotent Error]', error?.message || error);
    return null;
  }
}

export async function broadcastNotificationToUsers(params: {
  userIds: Array<string | mongoose.Types.ObjectId>;
  eventId?: string | mongoose.Types.ObjectId | null;
  type: NotificationType;
  title: string;
  message: string;
  dedupePrefix: string;
}): Promise<number> {
  const uniqueIds = Array.from(new Set(params.userIds.map((id) => String(id))));
  if (uniqueIds.length === 0) {
    return 0;
  }

  let createdCount = 0;
  const eventObjectId = params.eventId
    ? new mongoose.Types.ObjectId(String(params.eventId))
    : null;

  try {
    const docs = uniqueIds.map((uid) => ({
      userId: new mongoose.Types.ObjectId(uid),
      eventId: eventObjectId,
      type: params.type,
      title: params.title,
      message: params.message,
      isRead: false,
      dedupeKey: `${params.dedupePrefix}:${uid}`,
    }));

    const inserted = await Notification.insertMany(docs, { ordered: false });
    createdCount = inserted.length;
  } catch (error: any) {
    if (typeof error?.result?.nInserted === 'number') {
      createdCount = error.result.nInserted;
    } else if (Array.isArray(error?.insertedDocs)) {
      createdCount = error.insertedDocs.length;
    } else if (error?.code !== 11000) {
      console.error('[broadcastNotificationToUsers Error]', error?.message || error);
    }
  }

  return createdCount;
}
