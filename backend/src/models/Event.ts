import mongoose, { Document, Schema } from 'mongoose';

export const EVENT_CATEGORIES = [
  'Running Challenge',
  'Daily Fitness Challenge',
  'Weekly Running Challenge',
  'Monthly Distance Challenge',
  'Community Run',
] as const;
export type EventCategory = (typeof EVENT_CATEGORIES)[number];

export const CHALLENGE_TYPES = [
  'DISTANCE_TARGET',
  'DAILY_RUNNING',
  'WEEKLY_CHALLENGE',
  'MONTHLY_CHALLENGE',
  'COMMUNITY_TARGET',
] as const;
export type ChallengeType = (typeof CHALLENGE_TYPES)[number];

export type EventLifecycleMode = 'draft' | 'published' | 'cancelled';
export type EventStatus = 'draft' | 'upcoming' | 'live' | 'completed' | 'cancelled';
export type EventVisibility = 'public' | 'private';

export interface IEvent extends Document {
  title: string;
  description: string;
  bannerUrl?: string;
  category: EventCategory;
  challengeType: ChallengeType;
  targetDistanceKm: number;
  minActivityDistanceKm: number;
  targetDays: number;
  rewardPoints: number;
  startDate: Date;
  endDate: Date;
  registrationStartDate: Date;
  registrationEndDate: Date;
  maxParticipants?: number | null;
  visibility: EventVisibility;
  lifecycleMode: EventLifecycleMode;
  status: EventStatus;
  resultsFinalizedAt?: Date | null;
  createdBy?: mongoose.Types.ObjectId;
  // Legacy compatibility fields (for older documents if present)
  type?: string;
  subtitle?: string;
  badgeText?: string;
  rewardText?: string;
  location?: string;
  revealDate?: Date;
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
      minlength: 3,
      maxlength: 120,
    },
    description: {
      type: String,
      required: true,
      trim: true,
      maxlength: 2000,
    },
    bannerUrl: {
      type: String,
      trim: true,
      default: '',
    },
    category: {
      type: String,
      enum: EVENT_CATEGORIES,
      default: 'Running Challenge',
    },
    challengeType: {
      type: String,
      enum: CHALLENGE_TYPES,
      default: 'DISTANCE_TARGET',
    },
    targetDistanceKm: {
      type: Number,
      required: true,
      default: 5,
      min: 0.1,
    },
    minActivityDistanceKm: {
      type: Number,
      default: 0.5,
      min: 0.01,
    },
    targetDays: {
      type: Number,
      default: 1,
      min: 1,
    },
    rewardPoints: {
      type: Number,
      required: true,
      default: 100,
      min: 0,
    },
    startDate: {
      type: Date,
      required: true,
      index: true,
    },
    endDate: {
      type: Date,
      required: true,
      index: true,
    },
    registrationStartDate: {
      type: Date,
      required: true,
    },
    registrationEndDate: {
      type: Date,
      required: true,
    },
    maxParticipants: {
      type: Number,
      default: null,
      min: 1,
    },
    visibility: {
      type: String,
      enum: ['public', 'private'],
      default: 'public',
    },
    lifecycleMode: {
      type: String,
      enum: ['draft', 'published', 'cancelled'],
      default: 'published',
      index: true,
    },
    status: {
      type: String,
      enum: ['draft', 'upcoming', 'live', 'completed', 'cancelled', 'active'],
      default: 'upcoming',
      index: true,
    },
    resultsFinalizedAt: {
      type: Date,
      default: null,
    },
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
    },
    // Legacy compatibility fields
    type: { type: String, trim: true },
    subtitle: { type: String, trim: true },
    badgeText: { type: String, trim: true },
    rewardText: { type: String, trim: true },
    location: { type: String, trim: true },
    revealDate: { type: Date },
    targetKm: { type: Number },
    targetDistanceMeters: { type: Number },
    registeredUserIds: [
      {
        type: Schema.Types.ObjectId,
        ref: 'User',
      },
    ],
    bannerAccent: {
      type: String,
      default: '#27E8FF',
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

EventSchema.index({ lifecycleMode: 1, status: 1, startDate: 1, endDate: 1 });

export const Event = mongoose.model<IEvent>('Event', EventSchema);
