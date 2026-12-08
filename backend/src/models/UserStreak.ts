import mongoose, { Document, Schema } from 'mongoose';

export interface IUserStreak extends Document {
  userId: mongoose.Types.ObjectId;
  currentStreak: number;
  longestStreak: number;
  lastQualifyingRunDate: string | null;
  qualifyingRunDates: string[];
  countedActivityIds: mongoose.Types.ObjectId[];
  timezone: string;
  createdAt: Date;
  updatedAt: Date;
}

const UserStreakSchema = new Schema<IUserStreak>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true,
      index: true,
    },
    currentStreak: {
      type: Number,
      default: 0,
      min: 0,
    },
    longestStreak: {
      type: Number,
      default: 0,
      min: 0,
    },
    lastQualifyingRunDate: {
      type: String,
      default: null,
    },
    qualifyingRunDates: {
      type: [String],
      default: [],
    },
    countedActivityIds: [
      {
        type: Schema.Types.ObjectId,
        ref: 'Activity',
      },
    ],
    timezone: {
      type: String,
      default: 'Asia/Kolkata',
    },
  },
  {
    timestamps: true,
  }
);

export const UserStreak = mongoose.model<IUserStreak>('UserStreak', UserStreakSchema);
