import mongoose, { Document, Schema } from 'mongoose';

export type PointsTransactionType = 'CHALLENGE_REWARD' | 'ADMIN_ADJUSTMENT';

export interface IPointsTransaction extends Document {
  userId: mongoose.Types.ObjectId;
  eventId?: mongoose.Types.ObjectId | null;
  participantId?: mongoose.Types.ObjectId | null;
  points: number;
  balanceAfter: number;
  transactionType: PointsTransactionType;
  description: string;
  adjustedBy?: mongoose.Types.ObjectId | null;
  adjustmentReason?: string;
  idempotencyKey: string;
  createdAt: Date;
}

const PointsTransactionSchema = new Schema<IPointsTransaction>(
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
      index: true,
    },
    participantId: {
      type: Schema.Types.ObjectId,
      ref: 'EventParticipant',
      default: null,
    },
    points: {
      type: Number,
      required: true,
    },
    balanceAfter: {
      type: Number,
      required: true,
      min: 0,
    },
    transactionType: {
      type: String,
      enum: ['CHALLENGE_REWARD', 'ADMIN_ADJUSTMENT'],
      required: true,
    },
    description: {
      type: String,
      required: true,
      trim: true,
    },
    adjustedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    adjustmentReason: {
      type: String,
      trim: true,
    },
    idempotencyKey: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
  }
);

PointsTransactionSchema.index({ userId: 1, createdAt: -1 });

export const PointsTransaction = mongoose.model<IPointsTransaction>(
  'PointsTransaction',
  PointsTransactionSchema
);
