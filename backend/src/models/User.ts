import mongoose, { Document, Schema } from 'mongoose';

export const VALID_GENDERS = ['Male', 'Female', 'Other', 'Prefer not to say'] as const;
export type UserGender = (typeof VALID_GENDERS)[number];

export const VALID_USER_ROLES = ['user', 'admin'] as const;
export type UserRole = (typeof VALID_USER_ROLES)[number];

export interface IUser extends Document {
  fullName: string;
  username: string;
  email: string;
  passwordHash: string;
  role: UserRole;
  isVerified: boolean;
  age?: number;
  gender?: UserGender;
  bio?: string;
  avatarUrl?: string;
  privacySettings: {
    discoveryEnabled: boolean;
    showInLeaderboards: boolean;
  };
  lastActiveLocation?: {
    latitude: number;
    longitude: number;
    updatedAt: Date;
  };
  createdAt: Date;
  updatedAt: Date;
}

const UserSchema = new Schema<IUser>(
  {
    fullName: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
    },
    username: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      minlength: 3,
    },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      match: [/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'Please enter a valid email address'],
    },
    passwordHash: {
      type: String,
      required: true,
    },
    role: {
      type: String,
      enum: VALID_USER_ROLES,
      default: 'user',
      index: true,
    },
    isVerified: {
      type: Boolean,
      default: false,
    },
    // Optional in schema so pre-existing Atlas accounts remain valid until profile completion
    age: {
      type: Number,
      min: 1,
      max: 120,
    },
    gender: {
      type: String,
      enum: VALID_GENDERS,
    },
    bio: {
      type: String,
      trim: true,
      maxlength: 200,
      default: '',
    },
    avatarUrl: {
      type: String,
      trim: true,
      default: '',
    },
    privacySettings: {
      discoveryEnabled: {
        type: Boolean,
        default: false, // Strict opt-in privacy default
      },
      showInLeaderboards: {
        type: Boolean,
        default: true,
      },
    },
    lastActiveLocation: {
      latitude: Number,
      longitude: Number,
      updatedAt: Date,
    },
  },
  {
    timestamps: true,
  }
);

// Supports verified-user eligibility queries on leaderboards and territory sync
UserSchema.index({ isVerified: 1 });

export const User = mongoose.model<IUser>('User', UserSchema);
