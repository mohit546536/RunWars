import mongoose, { Document, Schema } from 'mongoose';

export interface IUser extends Document {
  fullName: string;
  username: string;
  email: string;
  passwordHash: string;
  isVerified: boolean;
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
    isVerified: {
      type: Boolean,
      default: false,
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

export const User = mongoose.model<IUser>('User', UserSchema);
