import mongoose, { Document, Schema } from 'mongoose';

export interface IActivity extends Document {
  userId: mongoose.Types.ObjectId;
  title: string;
  distanceKm: number;
  durationSeconds: number;
  calories: number;
  avgPace: string;
  routeCoordinates?: { latitude: number; longitude: number }[];
  source?: 'gps' | 'manual';
  territoryEvaluated?: boolean;
  completedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const ActivitySchema = new Schema<IActivity>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    title: {
      type: String,
      default: 'Outdoor Run',
      trim: true,
    },
    distanceKm: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
    },
    durationSeconds: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
    },
    calories: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
    },
    avgPace: {
      type: String,
      default: '0\'00"',
    },
    routeCoordinates: [
      {
        latitude: Number,
        longitude: Number,
      },
    ],
    source: {
      type: String,
      enum: ['gps', 'manual'],
      default: 'gps',
    },
    territoryEvaluated: {
      type: Boolean,
      default: false,
    },
    completedAt: {
      type: Date,
      default: Date.now,
      index: true,
    },
  },
  {
    timestamps: true,
  }
);

// Compound indexes for user activity feeds/summaries and pending territory sync checks
ActivitySchema.index({ userId: 1, completedAt: -1 });
ActivitySchema.index({ territoryEvaluated: 1, completedAt: 1, distanceKm: 1 });

export const Activity = mongoose.model<IActivity>('Activity', ActivitySchema);
