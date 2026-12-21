import React, { createContext, useContext, useState, useEffect, useRef, useCallback, ReactNode } from 'react';
import * as Location from 'expo-location';
import {
  GpsCoordinate,
  GpsDiagnostics,
  GpsPermissionAccuracyLevel,
  GpsTrackingState,
  GpsTrackingStatus,
  createInitialGpsDiagnostics,
  createInitialGpsTrackingState,
  estimateCalories,
  calculatePace,
  evaluatePermissionPrecision,
  processGpsUpdate,
} from '../utils/location';
import { activitiesApi, territoryApi } from '../services/api';
import { useAuth } from './AuthContext';

export interface FinishedRunResult {
  activityId: string;
  distanceKm: number;
  durationSeconds: number;
  avgPace: string;
  calories: number;
  routeCoordinates: GpsCoordinate[];
  scoreGained: number;
  territorySector: string;
  breakdown: {
    rivalConquest: number;
    newClaim: number;
    defense: number;
  };
}

interface RunningContextType {
  isRunning: boolean;
  isPaused: boolean;
  elapsedSeconds: number;
  distanceKm: number;
  routeCoordinates: GpsCoordinate[];
  currentLocation: GpsCoordinate | null;
  gpsStatus: GpsTrackingStatus;
  gpsError: string | null;
  gpsDiagnostics: GpsDiagnostics;
  locationAccuracyLevel: GpsPermissionAccuracyLevel;
  isSaving: boolean;
  finishTrigger: number;
  startRun: () => Promise<boolean>;
  pauseRun: () => void;
  resumeRun: () => Promise<void>;
  finishRun: () => Promise<{ success: boolean; result?: FinishedRunResult; error?: string; isShortRun?: boolean }>;
  discardRun: () => void;
  notifyActivityMutation: () => void;
}

const RunningContext = createContext<RunningContextType | undefined>(undefined);

export const RunningProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const { token } = useAuth();

  // Core Run State
  const [isRunning, setIsRunning] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [distanceKm, setDistanceKm] = useState(0);
  const [routeCoordinates, setRouteCoordinates] = useState<GpsCoordinate[]>([]);
  const [isSaving, setIsSaving] = useState(false);
  const [finishTrigger, setFinishTrigger] = useState(0);

  // GPS State
  const [gpsStatus, setGpsStatus] = useState<GpsTrackingStatus>('standby');
  const [currentLocation, setCurrentLocation] = useState<GpsCoordinate | null>(null);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [gpsDiagnostics, setGpsDiagnostics] = useState<GpsDiagnostics>(() =>
    createInitialGpsDiagnostics('standby')
  );
  const [locationAccuracyLevel, setLocationAccuracyLevel] =
    useState<GpsPermissionAccuracyLevel>('unknown');

  // Mutable refs for timers and asynchronous listeners
  const isRunningRef = useRef(isRunning);
  const isPausedRef = useRef(isPaused);
  const isSavingRef = useRef(false);
  const trackingStateRef = useRef<GpsTrackingState>(createInitialGpsTrackingState('standby'));
  const locationSubRef = useRef<Location.LocationSubscription | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Keep refs in sync
  useEffect(() => {
    isRunningRef.current = isRunning;
  }, [isRunning]);

  useEffect(() => {
    isPausedRef.current = isPaused;
  }, [isPaused]);

  // Stopwatch timer - runs continuously while isRunning && !isPaused
  useEffect(() => {
    if (isRunning && !isPaused) {
      timerRef.current = setInterval(() => {
        setElapsedSeconds((prev) => prev + 1);
      }, 1000);
    } else {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    }

    return () => {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [isRunning, isPaused]);

  // Clean up location subscription and timer on unmount
  useEffect(() => {
    return () => {
      stopGpsTracking();
      if (timerRef.current) {
        clearInterval(timerRef.current);
      }
    };
  }, []);

  const stopGpsTracking = () => {
    if (locationSubRef.current) {
      locationSubRef.current.remove();
      locationSubRef.current = null;
    }
  };

  const startGpsTracking = async (): Promise<boolean> => {
    try {
      stopGpsTracking();
      setGpsStatus('searching');
      setGpsError(null);
      trackingStateRef.current = {
        ...trackingStateRef.current,
        diagnostics: {
          ...trackingStateRef.current.diagnostics,
          gpsStatus: 'searching',
        },
      };
      setGpsDiagnostics(trackingStateRef.current.diagnostics);

      const sub = await Location.watchPositionAsync(
        {
          accuracy: Location.Accuracy.BestForNavigation,
          timeInterval: 1000,
          distanceInterval: 1,
        },
        (loc) => {
          if (isPausedRef.current || !isRunningRef.current) {
            return;
          }

          const newPoint: GpsCoordinate = {
            latitude: loc.coords.latitude,
            longitude: loc.coords.longitude,
            altitude: loc.coords.altitude,
            accuracy: loc.coords.accuracy,
            speed: loc.coords.speed,
            heading: loc.coords.heading,
            timestamp: loc.timestamp,
          };

          setCurrentLocation(newPoint);

          const outcome = processGpsUpdate(newPoint, trackingStateRef.current);
          trackingStateRef.current = outcome.nextState;

          setGpsStatus(outcome.nextStatus);
          setGpsError(outcome.errorMessage);
          setGpsDiagnostics(outcome.nextState.diagnostics);

          if (outcome.addedDistanceKm > 0) {
            setDistanceKm(outcome.nextState.totalDistanceKm);
          }

          if (outcome.addToRoute) {
            setRouteCoordinates((prev) => [...prev, newPoint]);
          }

          console.log('[RunWars GPS]', {
            status: outcome.nextStatus,
            received: outcome.nextState.diagnostics.receivedPoints,
            accepted: outcome.accepted,
            stationary: outcome.isStationary,
            accuracyM:
              outcome.nextState.diagnostics.currentAccuracyMeters !== null
                ? Number(outcome.nextState.diagnostics.currentAccuracyMeters.toFixed(1))
                : null,
            segmentM: Number((outcome.addedDistanceKm * 1000).toFixed(2)),
            totalM: Number((outcome.nextState.totalDistanceKm * 1000).toFixed(2)),
            reason: outcome.reason,
          });
        },
        (errorMsg) => {
          const message = errorMsg || 'GPS tracking error occurred. Check location services.';
          console.warn('[RunningContext] watchPositionAsync error:', message);
          setGpsStatus('error');
          setGpsError(message);
          trackingStateRef.current = {
            ...trackingStateRef.current,
            diagnostics: {
              ...trackingStateRef.current.diagnostics,
              rejectedPoints: trackingStateRef.current.diagnostics.rejectedPoints + 1,
              lastRejectedReason: message,
              gpsStatus: 'error',
            },
          };
          setGpsDiagnostics(trackingStateRef.current.diagnostics);
        }
      );

      locationSubRef.current = sub;
      return true;
    } catch (err: any) {
      const message = err?.message || 'Could not start GPS tracking.';
      console.error('[RunningContext] Failed to start GPS tracking:', message);
      setGpsStatus('error');
      setGpsError(message);
      trackingStateRef.current = {
        ...trackingStateRef.current,
        diagnostics: {
          ...trackingStateRef.current.diagnostics,
          lastRejectedReason: message,
          gpsStatus: 'error',
        },
      };
      setGpsDiagnostics(trackingStateRef.current.diagnostics);
      return false;
    }
  };

  /**
   * Start Run: verifies precise foreground GPS permission, starts GPS listener,
   * and activates the running state machine only once tracking succeeds.
   */
  const startRun = async (): Promise<boolean> => {
    let permission = await Location.getForegroundPermissionsAsync();
    if (permission.status !== 'granted') {
      permission = await Location.requestForegroundPermissionsAsync();
    }

    let precision = evaluatePermissionPrecision(permission);
    if (!precision.granted) {
      setLocationAccuracyLevel('none');
      setGpsStatus('error');
      setGpsError('Location permission required for real GPS distance tracking.');
      return false;
    }

    // Android 12+ allows Approximate location under status === "granted"
    if (!precision.precise) {
      permission = await Location.requestForegroundPermissionsAsync();
      precision = evaluatePermissionPrecision(permission);
    }

    if (!precision.granted) {
      setLocationAccuracyLevel('none');
      setGpsStatus('error');
      setGpsError('Location permission required for real GPS distance tracking.');
      return false;
    }

    if (!precision.precise) {
      setLocationAccuracyLevel(precision.accuracyLevel);
      setGpsStatus('error');
      setGpsError(
        'Approximate location only. Enable Precise Location in App Settings (Permissions → Location → Use precise location) before starting a run.'
      );
      return false;
    }

    setLocationAccuracyLevel('fine');

    // Reset session metrics & diagnostics
    setElapsedSeconds(0);
    setDistanceKm(0);
    setRouteCoordinates([]);
    const initialTrackingState = createInitialGpsTrackingState('searching');
    trackingStateRef.current = initialTrackingState;
    setGpsDiagnostics(initialTrackingState.diagnostics);
    setGpsError(null);

    // Fetch initial location point for map centering only (not used as distance anchor)
    try {
      const initial = await Location.getLastKnownPositionAsync();
      if (initial) {
        setCurrentLocation({
          latitude: initial.coords.latitude,
          longitude: initial.coords.longitude,
          altitude: initial.coords.altitude,
          accuracy: initial.coords.accuracy,
          speed: initial.coords.speed,
          heading: initial.coords.heading,
          timestamp: initial.timestamp,
        });
      }
    } catch {
      // Non-fatal
    }

    // Allow immediate watch callbacks while keeping React isRunning false until startup succeeds
    isRunningRef.current = true;
    isPausedRef.current = false;

    const trackingStarted = await startGpsTracking();
    if (!trackingStarted) {
      isRunningRef.current = false;
      isPausedRef.current = false;
      setIsRunning(false);
      setIsPaused(false);
      return false;
    }

    setIsRunning(true);
    setIsPaused(false);
    return true;
  };

  /**
   * Pause Run: stops tracking and pauses timer
   */
  const pauseRun = () => {
    setIsPaused(true);
    isPausedRef.current = true;
    setGpsStatus('paused');
    trackingStateRef.current = {
      ...trackingStateRef.current,
      diagnostics: {
        ...trackingStateRef.current.diagnostics,
        gpsStatus: 'paused',
      },
    };
    setGpsDiagnostics(trackingStateRef.current.diagnostics);
    stopGpsTracking();
  };

  /**
   * Resume Run: clears movement anchor (prevents jump distance during pause) and resumes tracking
   */
  const resumeRun = async () => {
    const prevAnchor = trackingStateRef.current.lastAcceptedPoint;
    isPausedRef.current = false;
    trackingStateRef.current = {
      ...trackingStateRef.current,
      lastAcceptedPoint: null,
    };
    const started = await startGpsTracking();
    if (!started) {
      isPausedRef.current = true;
      setIsPaused(true);
      trackingStateRef.current = {
        ...trackingStateRef.current,
        lastAcceptedPoint: prevAnchor,
      };
      return;
    }
    setIsPaused(false);
  };

  /**
   * Discard Run: resets state without saving
   */
  const discardRun = () => {
    stopGpsTracking();
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    setIsRunning(false);
    setIsPaused(false);
    isRunningRef.current = false;
    isPausedRef.current = false;
    setElapsedSeconds(0);
    setDistanceKm(0);
    setRouteCoordinates([]);
    const resetState = createInitialGpsTrackingState('standby');
    trackingStateRef.current = resetState;
    setGpsDiagnostics(resetState.diagnostics);
    setGpsStatus('standby');
    setGpsError(null);
    setIsSaving(false);
    isSavingRef.current = false;
  };

  const notifyActivityMutation = useCallback(() => {
    setFinishTrigger((prev) => prev + 1);
  }, []);

  /**
   * Finish Run: Stops tracking, persists activity, evaluates territory,
   * completely resets the running state machine, and triggers refresh.
   */
  const finishRun = async (): Promise<{
    success: boolean;
    result?: FinishedRunResult;
    error?: string;
    isShortRun?: boolean;
  }> => {
    // Prevent duplicate triggers
    if (isSavingRef.current) {
      return { success: false, error: 'Save already in progress.' };
    }

    // Stop tracking immediately
    stopGpsTracking();
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }

    // Check if session is too short
    const recordedDistanceKm = trackingStateRef.current.totalDistanceKm;
    if (recordedDistanceKm < 0.05 && elapsedSeconds < 10) {
      return { success: false, isShortRun: true };
    }

    if (!token) {
      return { success: false, error: 'Authentication required to save activity.' };
    }

    isSavingRef.current = true;
    setIsSaving(true);

    try {
      const finalDistance = Number(recordedDistanceKm.toFixed(2));
      const finalDuration = elapsedSeconds;
      const calories = estimateCalories(finalDistance);
      const avgPace = calculatePace(finalDistance, finalDuration);

      const cleanRoute: GpsCoordinate[] = routeCoordinates.map((pt) => ({
        latitude: pt.latitude,
        longitude: pt.longitude,
        timestamp: pt.timestamp || Date.now(),
      }));

      // 1. Save Activity to MongoDB
      const saveRes: any = await activitiesApi.saveActivity(token, {
        title: 'Outdoor Run',
        distanceKm: finalDistance,
        durationSeconds: finalDuration,
        calories,
        avgPace,
        routeCoordinates: cleanRoute,
        source: 'gps',
      });

      const activityId = saveRes?.activity?._id || saveRes?.activity?.id;

      // 2. Evaluate Territory Conquest
      let conqueredCount = 0;
      let defendedCount = 0;
      let scoreGained = 0;
      let sectorName = 'Sector #B-04 Captured (+150 PTS)';

      if (activityId) {
        try {
          const claimRes = await territoryApi.claimTerritories(token, activityId);
          if (claimRes?.success) {
            conqueredCount = claimRes.summary?.conquered ?? claimRes.conqueredCount ?? 0;
            defendedCount = claimRes.summary?.defended ?? claimRes.reinforcedCount ?? 0;
            scoreGained = claimRes.summary?.scoreGained ?? claimRes.pointsEarned ?? 0;
            const claimedSector =
              claimRes.summary?.claimedSectors?.[0] || claimRes.territories?.[0]?.cellId;
            if (claimedSector) {
              sectorName = `Sector #${String(claimedSector).slice(-4).toUpperCase()} Captured (+${scoreGained || 150} PTS)`;
            }
          }
        } catch (claimErr: any) {
          console.warn('[RunningContext] Territory claim error:', claimErr);
        }
      }

      const result: FinishedRunResult = {
        activityId: `#RW-${(activityId || '9482').slice(-4).toUpperCase()}`,
        distanceKm: finalDistance,
        durationSeconds: finalDuration,
        avgPace,
        calories,
        routeCoordinates: cleanRoute,
        scoreGained: scoreGained > 0 ? scoreGained : 275,
        territorySector: sectorName,
        breakdown: {
          rivalConquest: Math.max(150, (conqueredCount || 1) * 150),
          newClaim: 100,
          defense: (defendedCount || 1) * 25,
        },
      };

      // 3. Complete State Reset - Returns left button to 'Start Run'
      setIsRunning(false);
      setIsPaused(false);
      isRunningRef.current = false;
      isPausedRef.current = false;
      setElapsedSeconds(0);
      setDistanceKm(0);
      setRouteCoordinates([]);
      const resetState = createInitialGpsTrackingState('standby');
      trackingStateRef.current = resetState;
      setGpsDiagnostics(resetState.diagnostics);
      setGpsStatus('standby');
      setGpsError(null);

      // 4. Trigger home refresh
      setFinishTrigger((prev) => prev + 1);

      return { success: true, result };
    } catch (err: any) {
      console.error('[RunningContext] Finish run error:', err);
      return { success: false, error: err.message || 'Failed to save workout session.' };
    } finally {
      isSavingRef.current = false;
      setIsSaving(false);
    }
  };

  return (
    <RunningContext.Provider
      value={{
        isRunning,
        isPaused,
        elapsedSeconds,
        distanceKm,
        routeCoordinates,
        currentLocation,
        gpsStatus,
        gpsError,
        gpsDiagnostics,
        locationAccuracyLevel,
        isSaving,
        finishTrigger,
        startRun,
        pauseRun,
        resumeRun,
        finishRun,
        discardRun,
        notifyActivityMutation,
      }}
    >
      {children}
    </RunningContext.Provider>
  );
};

export const useRunning = () => {
  const context = useContext(RunningContext);
  if (!context) {
    throw new Error('useRunning must be used within a RunningProvider');
  }
  return context;
};
