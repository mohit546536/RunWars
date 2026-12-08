import mongoose, { Document, Schema } from 'mongoose';

export const NOTIFICATION_TYPES = [
  'EVENT_PUBLISHED',
  'REGISTRATION_SUCCESS',
  'EVENT_STARTING_SOON',
  'PROGRESS_MILESTONE',
  'CHALLENGE_COMPLETED',
  'POINTS_AWARDED',
  'EVENT_ENDING_SOON',
  'EVENT_EXPIRED',
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export interface INotification extends Document {
  userId: mongoose.Types.ObjectId;
  eventId?: mongoose.Types.ObjectId | null;
  type: NotificationType;
  title: string;
  message: string;
  isRead: boolean;
  dedupeKey: string;
  createdAt: Date;
  updatedAt: Date;
}

const NotificationSchema = new Schema<INotification>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    eventId: {
      type: Schema.Types.ObjectId,
      ref: 'Event',
      default: null,
    },
    type: {
      type: String,
      enum: NOTIFICATION_TYPES,
      required: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
    },
    message: {
      type: String,
      required: true,
      trim: true,
    },
    isRead: {
      type: Boolean,
      default: false,
      index: true,
    },
    dedupeKey: {
      type: String,
      required: true,
    },
  },
  {
    timestamps: true,
  }
);

NotificationSchema.index({ userId: 1, dedupeKey: 1 }, { unique: true });
NotificationSchema.index({ userId: 1, createdAt: -1 });

export const Notification = mongoose.model<INotification>(
  'Notification',
  NotificationSchema
);
