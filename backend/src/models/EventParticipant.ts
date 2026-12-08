import mongoose, { Document, Schema } from 'mongoose';

export type ParticipantCompletionStatus = 'joined' | 'in_progress' | 'completed' | 'expired';

export interface IEventParticipant extends Document {
  eventId: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  joinedAt: Date;
  countedActivityIds: mongoose.Types.ObjectId[];
  totalDistanceKm: number;
  qualifyingDays: string[];
  qualifyingRunsCount: number;
  progressPercentage: number;
  completionStatus: ParticipantCompletionStatus;
  completedAt?: Date | null;
  rewardAwarded: boolean;
  rewardTransactionId?: mongoose.Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const EventParticipantSchema = new Schema<IEventParticipant>(
  {
    eventId: {
      type: Schema.Types.ObjectId,
      ref: 'Event',
      required: true,
      index: true,
    },
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    joinedAt: {
      type: Date,
      default: Date.now,
    },
    countedActivityIds: [
      {
        type: Schema.Types.ObjectId,
        ref: 'Activity',
      },
    ],
    totalDistanceKm: {
      type: Number,
      default: 0,
      min: 0,
    },
    qualifyingDays: {
      type: [String],
      default: [],
    },
    qualifyingRunsCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    progressPercentage: {
      type: Number,
      default: 0,
      min: 0,
      max: 100,
    },
    completionStatus: {
      type: String,
      enum: ['joined', 'in_progress', 'completed', 'expired'],
      default: 'joined',
      index: true,
    },
    completedAt: {
      type: Date,
      default: null,
    },
    rewardAwarded: {
      type: Boolean,
      default: false,
    },
    rewardTransactionId: {
      type: Schema.Types.ObjectId,
      ref: 'PointsTransaction',
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

EventParticipantSchema.index({ eventId: 1, userId: 1 }, { unique: true });
EventParticipantSchema.index({ eventId: 1, completionStatus: 1, totalDistanceKm: -1 });

export const EventParticipant = mongoose.model<IEventParticipant>(
  'EventParticipant',
  EventParticipantSchema
);
