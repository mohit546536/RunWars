import mongoose, { Document, Schema } from 'mongoose';

export interface ITerritory extends Document {
  cellId: string;
  ownerId: mongoose.Types.ObjectId;
  ownerName: string;
  ownerUsername: string;
  center: { latitude: number; longitude: number };
  boundary: { latitude: number; longitude: number }[];
  geometry?: {
    type: 'MultiPolygon';
    coordinates: number[][][][];
  };
  areaKm2?: number;
  polygonsCount?: number;
  score: number;
  defenseCount: number;
  capturedAt: Date;
  lastActivityId: mongoose.Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const TerritorySchema = new Schema<ITerritory>(
  {
    cellId: {
      type: String,
      required: true,
    },
    ownerId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    ownerName: {
      type: String,
      required: true,
      trim: true,
    },
    ownerUsername: {
      type: String,
      required: true,
      trim: true,
    },
    center: {
      latitude: { type: Number, required: true },
      longitude: { type: Number, required: true },
    },
    boundary: [
      {
        latitude: { type: Number, required: true },
        longitude: { type: Number, required: true },
      },
    ],
    geometry: {
      type: {
        type: String,
        enum: ['MultiPolygon'],
      },
      coordinates: {
        type: [[[[Number]]]],
        default: undefined,
      },
    },
    areaKm2: {
      type: Number,
      min: 0,
    },
    polygonsCount: {
      type: Number,
      default: 1,
      min: 1,
    },
    score: {
      type: Number,
      default: 100, // 100 pts per newly captured territory
      min: 100,
    },
    defenseCount: {
      type: Number,
      default: 1,
      min: 1,
    },
    capturedAt: {
      type: Date,
      default: Date.now,
      index: true,
    },
    lastActivityId: {
      type: Schema.Types.ObjectId,
      ref: 'Activity',
      required: true,
    },
  },
  {
    timestamps: true,
  }
);

// Partial unique index enforces unique canonical string cellIds while allowing old-schema docs missing cellId
TerritorySchema.index(
  { cellId: 1 },
  {
    name: 'cellId_1',
    unique: true,
    partialFilterExpression: { cellId: { $type: 'string' } },
  }
);
// Compound geospatial index on center coordinates for bounding box and radius queries
TerritorySchema.index({ 'center.latitude': 1, 'center.longitude': 1 });
// Compound sort index matching GET /api/territories default ordering
TerritorySchema.index({ areaKm2: -1, score: -1, updatedAt: -1 });

export const Territory = mongoose.model<ITerritory>('Territory', TerritorySchema);
