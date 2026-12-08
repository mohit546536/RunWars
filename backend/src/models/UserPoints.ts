import mongoose, { Document, Schema } from 'mongoose';

export interface IUserPoints extends Document {
  userId: mongoose.Types.ObjectId;
  balance: number;
  totalEarned: number;
  totalAdjusted: number;
  createdAt: Date;
  updatedAt: Date;
}

const UserPointsSchema = new Schema<IUserPoints>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true,
      index: true,
    },
    balance: {
      type: Number,
      default: 0,
      min: 0,
    },
    totalEarned: {
      type: Number,
      default: 0,
      min: 0,
    },
    totalAdjusted: {
      type: Number,
      default: 0,
    },
  },
  {
    timestamps: true,
  }
);

export const UserPoints = mongoose.model<IUserPoints>('UserPoints', UserPointsSchema);
