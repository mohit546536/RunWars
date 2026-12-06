import mongoose, { Document, Schema } from 'mongoose';

export interface IEvent extends Document {
  title: string;
  type: 'surprise_gifts' | 'sprint_challenge' | 'territory_war';
  description: string;
  subtitle?: string;
  badgeText?: string;
  rewardText?: string;
  location?: string;
  startDate: Date;
  endDate: Date;
  revealDate?: Date;
  status: 'active' | 'upcoming' | 'completed';
  targetKm?: number;
  targetDistanceMeters?: number;
  registeredUserIds: mongoose.Types.ObjectId[];
  bannerAccent?: string;
  isSeededDemo?: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const EventSchema = new Schema<IEvent>(
  {
    title: {
      type: String,
      required: true,
      trim: true,
    },
    type: {
      type: String,
      enum: ['surprise_gifts', 'sprint_challenge', 'territory_war'],
      default: 'sprint_challenge',
    },
    description: {
      type: String,
      required: true,
      trim: true,
    },
    subtitle: {
      type: String,
      trim: true,
    },
    badgeText: {
      type: String,
      trim: true,
    },
    rewardText: {
      type: String,
      trim: true,
    },
    location: {
      type: String,
      trim: true,
    },
    startDate: {
      type: Date,
      required: true,
    },
    endDate: {
      type: Date,
      required: true,
    },
    revealDate: {
      type: Date,
    },
    status: {
      type: String,
      enum: ['active', 'upcoming', 'completed'],
      default: 'active',
      index: true,
    },
    targetKm: {
      type: Number,
    },
    targetDistanceMeters: {
      type: Number,
    },
    registeredUserIds: [
      {
        type: Schema.Types.ObjectId,
        ref: 'User',
      },
    ],
    bannerAccent: {
      type: String,
      default: '#00F0FF',
    },
    isSeededDemo: {
      type: Boolean,
      default: false,
    },
  },
  {
    timestamps: true,
  }
);

export const Event = mongoose.model<IEvent>('Event', EventSchema);
