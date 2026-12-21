/**
 * RunWars - GPS & Location Utilities
 * Real-time GPS distance calculation, filtering, and running telemetry.
 */

export interface GpsCoordinate {
  latitude: number;
  longitude: number;
  altitude?: number | null;
  accuracy?: number | null;
  speed?: number | null;
  heading?: number | null;
  timestamp: number;
}

export interface RoutePoint {
  latitude: number;
  longitude: number;
}

export interface GpsValidationResult {
  isValid: boolean;
  distanceKm: number;
  isStationary: boolean;
  reason?: string;
}

export type GpsTrackingStatus = 'standby' | 'searching' | 'locked' | 'paused' | 'error';

export type GpsPermissionAccuracyLevel = 'unknown' | 'fine' | 'coarse' | 'none';

export interface GpsDiagnostics {
  receivedPoints: number;
  acceptedPoints: number;
  rejectedPoints: number;
  stationarySkips: number;
  currentAccuracyMeters: number | null;
  lastSegmentMeters: number;
  lastRejectedReason: string | null;
  totalDistanceKm: number;
  gpsStatus: GpsTrackingStatus;
}

export interface GpsTrackingState {
  lastAcceptedPoint: GpsCoordinate | null;
  totalDistanceKm: number;
  diagnostics: GpsDiagnostics;
}

export interface GpsUpdateOutcome {
  nextState: GpsTrackingState;
  accepted: boolean;
  isStationary: boolean;
  addToRoute: boolean;
  addedDistanceKm: number;
  nextStatus: GpsTrackingStatus;
  errorMessage: string | null;
  reason: string | null;
}

export interface PermissionPrecisionInput {
  status: string;
  android?: { accuracy?: 'fine' | 'coarse' | 'none' };
  ios?: { accuracy?: 'full' | 'reduced' };
}

export function createInitialGpsDiagnostics(
  gpsStatus: GpsTrackingStatus = 'standby'
): GpsDiagnostics {
  return {
    receivedPoints: 0,
    acceptedPoints: 0,
    rejectedPoints: 0,
    stationarySkips: 0,
    currentAccuracyMeters: null,
    lastSegmentMeters: 0,
    lastRejectedReason: null,
    totalDistanceKm: 0,
    gpsStatus,
  };
}

export function createInitialGpsTrackingState(
  gpsStatus: GpsTrackingStatus = 'standby'
): GpsTrackingState {
  return {
    lastAcceptedPoint: null,
    totalDistanceKm: 0,
    diagnostics: createInitialGpsDiagnostics(gpsStatus),
  };
}

/**
 * Checks whether foreground location permission includes precise GPS access.
 * Android 12+ returns top-level status "granted" even for Approximate location,
 * exposing "coarse" vs "fine" under permission.android.accuracy.
 */
export function evaluatePermissionPrecision(permission: PermissionPrecisionInput): {
  granted: boolean;
  precise: boolean;
  accuracyLevel: Exclude<GpsPermissionAccuracyLevel, 'unknown'>;
} {
  if (permission.status !== 'granted') {
    return { granted: false, precise: false, accuracyLevel: 'none' };
  }
  if (permission.android && permission.android.accuracy) {
    if (permission.android.accuracy === 'fine') {
      return { granted: true, precise: true, accuracyLevel: 'fine' };
    }
    return {
      granted: true,
      precise: false,
      accuracyLevel: permission.android.accuracy,
    };
  }
  if (permission.ios && permission.ios.accuracy === 'reduced') {
    return { granted: true, precise: false, accuracyLevel: 'coarse' };
  }
  return { granted: true, precise: true, accuracyLevel: 'fine' };
}

/**
 * Pure state-transition processor for incoming live GPS updates.
 * Preserves the last accepted anchor on stationary/rejected fixes so small
 * consecutive walking movements accumulate cleanly without counting jitter.
 */
export function processGpsUpdate(
  newPoint: GpsCoordinate,
  state: GpsTrackingState
): GpsUpdateOutcome {
  const result = validateGpsPoint(newPoint, state.lastAcceptedPoint);
  const currentAccuracyMeters =
    typeof newPoint.accuracy === 'number' && Number.isFinite(newPoint.accuracy)
      ? newPoint.accuracy
      : null;
  const receivedPoints = state.diagnostics.receivedPoints + 1;

  // Invalid fix (poor accuracy or speed spike) — never advance anchor or append route point
  if (!result.isValid) {
    const isPoorAccuracy =
      currentAccuracyMeters !== null &&
      currentAccuracyMeters > GPS_CONFIG.MAX_ACCURACY_METERS;
    const nextStatus: GpsTrackingStatus = isPoorAccuracy ? 'searching' : 'locked';
    const reason = result.reason || 'GPS point rejected.';
    const errorMessage = isPoorAccuracy
      ? `Poor GPS accuracy (±${currentAccuracyMeters.toFixed(1)}m > ${GPS_CONFIG.MAX_ACCURACY_METERS}m). Move to open sky.`
      : reason;

    return {
      nextState: {
        lastAcceptedPoint: state.lastAcceptedPoint,
        totalDistanceKm: state.totalDistanceKm,
        diagnostics: {
          ...state.diagnostics,
          receivedPoints,
          rejectedPoints: state.diagnostics.rejectedPoints + 1,
          currentAccuracyMeters,
          lastRejectedReason: reason,
          totalDistanceKm: state.totalDistanceKm,
          gpsStatus: nextStatus,
        },
      },
      accepted: false,
      isStationary: false,
      addToRoute: false,
      addedDistanceKm: 0,
      nextStatus,
      errorMessage,
      reason,
    };
  }

  // Stationary jitter (< MIN_MOVEMENT_METERS) — keep anchor intact and skip duplicate point
  if (result.isStationary) {
    const reason = result.reason || `Movement below ${GPS_CONFIG.MIN_MOVEMENT_METERS}m threshold`;
    return {
      nextState: {
        lastAcceptedPoint: state.lastAcceptedPoint,
        totalDistanceKm: state.totalDistanceKm,
        diagnostics: {
          ...state.diagnostics,
          receivedPoints,
          stationarySkips: state.diagnostics.stationarySkips + 1,
          currentAccuracyMeters,
          lastRejectedReason: reason,
          totalDistanceKm: state.totalDistanceKm,
          gpsStatus: 'locked',
        },
      },
      accepted: false,
      isStationary: true,
      addToRoute: false,
      addedDistanceKm: 0,
      nextStatus: 'locked',
      errorMessage: null,
      reason,
    };
  }

  // Initial anchor point or accepted movement >= MIN_MOVEMENT_METERS
  const addedDistanceKm = result.distanceKm > 0 ? result.distanceKm : 0;
  const totalDistanceKm = state.totalDistanceKm + addedDistanceKm;
  const lastSegmentMeters = addedDistanceKm * 1000;

  return {
    nextState: {
      lastAcceptedPoint: newPoint,
      totalDistanceKm,
      diagnostics: {
        ...state.diagnostics,
        receivedPoints,
        acceptedPoints: state.diagnostics.acceptedPoints + 1,
        currentAccuracyMeters,
        lastSegmentMeters,
        lastRejectedReason: null,
        totalDistanceKm,
        gpsStatus: 'locked',
      },
    },
    accepted: true,
    isStationary: false,
    addToRoute: true,
    addedDistanceKm,
    nextStatus: 'locked',
    errorMessage: null,
    reason: null,
  };
}

// GPS Quality Filtering Thresholds
export const GPS_CONFIG = {
  // Reject GPS fixes with accuracy worse than 25 meters
  MAX_ACCURACY_METERS: 25,
  // Minimum distance in meters to count as movement (avoid GPS jitter drift)
  MIN_MOVEMENT_METERS: 2.0,
  // Maximum human running speed in meters per second (~43.2 km/h)
  MAX_SPEED_METERS_PER_SECOND: 12.0,
  // Maximum time gap in milliseconds to consider points continuous (e.g. 15s)
  MAX_TIME_GAP_MS: 30000,
  // Estimated average calories burned per kilometer (standard metabolic equivalent for 70kg runner)
  ESTIMATED_CALORIES_PER_KM: 65,
};

const EARTH_RADIUS_KM = 6371.0088;

/**
 * Computes exact Great Circle distance between two lat/lon coordinates using the Haversine formula.
 * @returns Distance in kilometers
 */
export function haversineDistanceKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  if (lat1 === lat2 && lon1 === lon2) {
    return 0;
  }

  const toRad = (angle: number) => (angle * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);

  const radLat1 = toRad(lat1);
  const radLat2 = toRad(lat2);

  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.sin(dLon / 2) * Math.sin(dLon / 2) * Math.cos(radLat1) * Math.cos(radLat2);

  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_KM * c;
}

/**
 * Validates an incoming GPS coordinate against the previous point.
 * Filters out:
 * 1. Inaccurate GPS fixes (accuracy > MAX_ACCURACY_METERS)
 * 2. Stationary jitter (distance < MIN_MOVEMENT_METERS)
 * 3. Impossible speed jumps / teleportation (speed > MAX_SPEED_METERS_PER_SECOND)
 */
export function validateGpsPoint(
  newPoint: GpsCoordinate,
  lastPoint: GpsCoordinate | null
): GpsValidationResult {
  // 1. Check GPS accuracy
  if (
    typeof newPoint.accuracy === 'number' &&
    newPoint.accuracy > GPS_CONFIG.MAX_ACCURACY_METERS
  ) {
    return {
      isValid: false,
      distanceKm: 0,
      isStationary: false,
      reason: `Accuracy too low (${newPoint.accuracy.toFixed(1)}m > ${GPS_CONFIG.MAX_ACCURACY_METERS}m)`,
    };
  }

  // First point is always valid starting fix (distance 0)
  if (!lastPoint) {
    return {
      isValid: true,
      distanceKm: 0,
      isStationary: false,
    };
  }

  const distanceKm = haversineDistanceKm(
    lastPoint.latitude,
    lastPoint.longitude,
    newPoint.latitude,
    newPoint.longitude
  );
  const distanceMeters = distanceKm * 1000;

  // 2. Stationary jitter check
  if (distanceMeters < GPS_CONFIG.MIN_MOVEMENT_METERS) {
    return {
      isValid: true,
      distanceKm: 0,
      isStationary: true,
      reason: `Stationary jitter (${distanceMeters.toFixed(1)}m < ${GPS_CONFIG.MIN_MOVEMENT_METERS}m)`,
    };
  }

  // 3. Time difference & speed check
  const timeDeltaSeconds = (newPoint.timestamp - lastPoint.timestamp) / 1000;
  if (timeDeltaSeconds > 0) {
    const calculatedSpeedMps = distanceMeters / timeDeltaSeconds;
    if (calculatedSpeedMps > GPS_CONFIG.MAX_SPEED_METERS_PER_SECOND) {
      return {
        isValid: false,
        distanceKm: 0,
        isStationary: false,
        reason: `Speed jump rejected (${(calculatedSpeedMps * 3.6).toFixed(1)} km/h > ${(GPS_CONFIG.MAX_SPEED_METERS_PER_SECOND * 3.6).toFixed(1)} km/h)`,
      };
    }
  }

  return {
    isValid: true,
    distanceKm,
    isStationary: false,
  };
}

/**
 * Computes runner's average or live pace in standard minutes'seconds" per km format.
 * e.g. "5'30\""
 */
export function calculatePace(distanceKm: number, durationSeconds: number): string {
  if (distanceKm <= 0.01 || durationSeconds <= 0) {
    return "0'00\"";
  }

  const minutes = durationSeconds / 60;
  const paceDecimal = minutes / distanceKm;

  // Capped at 59'59" for sanity
  if (paceDecimal >= 60) {
    return "59'59\"";
  }

  const paceMin = Math.floor(paceDecimal);
  const paceSec = Math.round((paceDecimal - paceMin) * 60);

  // Handle rounding rollover (e.g. 5'60" -> 6'00")
  if (paceSec >= 60) {
    return `${paceMin + 1}'00"`;
  }

  return `${paceMin}'${paceSec.toString().padStart(2, '0')}"`;
}

/**
 * Estimates calories burned during a run session based on distance.
 * Clearly identified as an estimate (~65 kcal/km for standard adult runner).
 */
export function estimateCalories(distanceKm: number): number {
  if (distanceKm <= 0) return 0;
  return Math.round(distanceKm * GPS_CONFIG.ESTIMATED_CALORIES_PER_KM);
}

/**
 * Formats duration in seconds into MM:SS or HH:MM:SS.
 */
export function formatDuration(totalSeconds: number): string {
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = Math.floor(totalSeconds % 60);

  const pad = (n: number) => n.toString().padStart(2, '0');
  if (hours > 0) {
    return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
  }
  return `${pad(minutes)}:${pad(seconds)}`;
}
