import {
  GPS_CONFIG,
  GpsCoordinate,
  createInitialGpsTrackingState,
  evaluatePermissionPrecision,
  haversineDistanceKm,
  processGpsUpdate,
} from '../src/utils/location';

const assert = Object.assign(
  (condition: unknown, message?: string) => {
    if (!condition) {
      throw new Error(message || 'Assertion failed');
    }
  },
  {
    strictEqual(actual: unknown, expected: unknown, message?: string) {
      if (actual !== expected) {
        throw new Error(
          `${message ? `${message}: ` : ''}Expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`
        );
      }
    },
    near(actual: number, expected: number, tolerance: number, message?: string) {
      if (Math.abs(actual - expected) > tolerance) {
        throw new Error(
          `${message ? `${message}: ` : ''}Expected ${actual} to be within ±${tolerance} of ${expected}`
        );
      }
    },
  }
);

const BASE_LAT = 21.1458;
const BASE_LNG = 79.0882;
const DEG_PER_METER_LAT = 1 / 111194.9266;

function pointAtMetersNorth(
  metersNorth: number,
  timestampMs: number,
  accuracy: number = 5
): GpsCoordinate {
  return {
    latitude: BASE_LAT + metersNorth * DEG_PER_METER_LAT,
    longitude: BASE_LNG,
    accuracy,
    timestamp: timestampMs,
  };
}

function runSequence(points: GpsCoordinate[], initialState = createInitialGpsTrackingState('searching')) {
  let state = initialState;
  const routePoints: GpsCoordinate[] = [];
  const outcomes = [];

  for (const pt of points) {
    const outcome = processGpsUpdate(pt, state);
    state = outcome.nextState;
    outcomes.push(outcome);
    if (outcome.addToRoute) {
      routePoints.push(pt);
    }
  }

  return { state, routePoints, outcomes };
}

console.log('--- RUNWARS MOBILE GPS TRACKING TESTS ---');
let passed = 0;

function check(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`✅ [PASS] ${name}`);
}

check('0. Existing GPS thresholds preserved (25m accuracy, 2.0m movement, 12 m/s speed)', () => {
  assert.strictEqual(GPS_CONFIG.MAX_ACCURACY_METERS, 25);
  assert.strictEqual(GPS_CONFIG.MIN_MOVEMENT_METERS, 2.0);
  assert.strictEqual(GPS_CONFIG.MAX_SPEED_METERS_PER_SECOND, 12.0);
});

check('1. Walking 1.0 m per 1s update for 60 seconds accumulates full ~60 m', () => {
  const points: GpsCoordinate[] = [];
  for (let t = 0; t <= 60; t += 1) {
    points.push(pointAtMetersNorth(t * 1.0, t * 1000, 5));
  }
  const { state, routePoints } = runSequence(points);
  const totalMeters = state.totalDistanceKm * 1000;

  assert.near(totalMeters, 60.0, 0.5, '60s walk at 1.0 m/s');
  assert.strictEqual(state.diagnostics.receivedPoints, 61);
  assert.strictEqual(state.diagnostics.rejectedPoints, 0);
  assert(state.diagnostics.stationarySkips > 0, 'Expected small 1m steps to skip before accumulating');
  assert.strictEqual(routePoints.length, state.diagnostics.acceptedPoints);
  assert(routePoints.length < 61, 'Duplicate/sub-threshold points must not bloat routeCoordinates');
  assert.strictEqual(state.diagnostics.gpsStatus, 'locked');
});

check('2. Walking 1.4 m per 1s update for 60 seconds accumulates full ~84 m', () => {
  const points: GpsCoordinate[] = [];
  for (let t = 0; t <= 60; t += 1) {
    points.push(pointAtMetersNorth(t * 1.4, t * 1000, 6));
  }
  const { state, routePoints } = runSequence(points);
  const totalMeters = state.totalDistanceKm * 1000;

  assert.near(totalMeters, 84.0, 0.5, '60s walk at 1.4 m/s');
  assert.strictEqual(state.diagnostics.receivedPoints, 61);
  assert.strictEqual(state.diagnostics.acceptedPoints, 31, 'Expected anchor + 30 accepted 2.8m steps');
  assert.strictEqual(state.diagnostics.stationarySkips, 30);
  assert.strictEqual(routePoints.length, 31);
  assert.near(state.diagnostics.lastSegmentMeters, 2.8, 0.05);
});

check('3. Walking 1.8 m per 1s update for 60 seconds accumulates full ~108 m', () => {
  const points: GpsCoordinate[] = [];
  for (let t = 0; t <= 60; t += 1) {
    points.push(pointAtMetersNorth(t * 1.8, t * 1000, 4));
  }
  const { state, routePoints } = runSequence(points);
  const totalMeters = state.totalDistanceKm * 1000;

  assert.near(totalMeters, 108.0, 0.5, '60s walk at 1.8 m/s');
  assert.strictEqual(state.diagnostics.acceptedPoints, 31, 'Expected anchor + 30 accepted 3.6m steps');
  assert.strictEqual(state.diagnostics.stationarySkips, 30);
  assert.strictEqual(routePoints.length, 31);
  assert.near(state.diagnostics.lastSegmentMeters, 3.6, 0.05);
});

check('4. Stationary GPS jitter (< 2m oscillation) adds 0 m and no duplicate route points', () => {
  const offsetsMeters = [0, 1.2, -1.1, 0.8, -0.9, 1.5, 0.2, -1.4, 0.9, -0.3];
  const points = offsetsMeters.map((offset, idx) => pointAtMetersNorth(offset, idx * 1000, 5));

  const { state, routePoints } = runSequence(points);

  assert.strictEqual(state.totalDistanceKm, 0, 'Stationary jitter must not add distance');
  assert.strictEqual(routePoints.length, 1, 'Only initial anchor point should be added to route');
  assert.strictEqual(state.diagnostics.acceptedPoints, 1);
  assert.strictEqual(state.diagnostics.stationarySkips, offsetsMeters.length - 1);
  assert.strictEqual(state.diagnostics.rejectedPoints, 0);
  assert.strictEqual(state.lastAcceptedPoint?.timestamp, 0, 'Anchor must never advance on jitter');
});

check('5. Poor accuracy (> 25m) is rejected, preserves anchor, and reports reason & searching status', () => {
  const points = [
    pointAtMetersNorth(0, 0, 5),
    pointAtMetersNorth(10, 1000, 42.5), // Poor accuracy
    pointAtMetersNorth(20, 2000, 60.0), // Poor accuracy
    pointAtMetersNorth(5, 5000, 8),     // Valid recovery (5m in 5s = 1 m/s from anchor 0)
  ];

  const { state, routePoints, outcomes } = runSequence(points);

  assert.strictEqual(outcomes[1].accepted, false);
  assert.strictEqual(outcomes[1].addToRoute, false);
  assert.strictEqual(outcomes[1].nextStatus, 'searching');
  assert(
    outcomes[1].reason?.includes('Accuracy too low'),
    `Expected accuracy rejection reason, got: ${outcomes[1].reason}`
  );
  assert(
    outcomes[1].errorMessage?.includes('42.5m'),
    `Expected UI error message with actual accuracy, got: ${outcomes[1].errorMessage}`
  );
  assert.strictEqual(state.diagnostics.rejectedPoints, 2);
  assert.strictEqual(state.diagnostics.acceptedPoints, 2);
  assert.strictEqual(routePoints.length, 2);
  assert.near(state.totalDistanceKm * 1000, 5.0, 0.05, 'Distance from original anchor to recovered fix');
  assert.strictEqual(state.diagnostics.gpsStatus, 'locked');
  assert.strictEqual(state.diagnostics.lastRejectedReason, null, 'Clears rejection reason after valid fix');
});

check('6. GPS speed spike (> 12 m/s) is rejected without advancing anchor', () => {
  const points = [
    pointAtMetersNorth(0, 0, 5),
    pointAtMetersNorth(50, 1000, 5), // 50 m/s = 180 km/h spike
    pointAtMetersNorth(6, 4000, 5),  // Normal movement from original anchor: 6m in 4s = 1.5 m/s
  ];

  const { state, routePoints, outcomes } = runSequence(points);

  assert.strictEqual(outcomes[1].accepted, false);
  assert.strictEqual(outcomes[1].addToRoute, false);
  assert(
    outcomes[1].reason?.includes('Speed jump rejected'),
    `Expected speed jump reason, got: ${outcomes[1].reason}`
  );
  assert(
    outcomes[1].errorMessage?.includes('Speed jump rejected'),
    'Speed jump error must surface to UI'
  );
  assert.strictEqual(state.diagnostics.rejectedPoints, 1);
  assert.strictEqual(state.diagnostics.acceptedPoints, 2);
  assert.strictEqual(routePoints.length, 2);
  assert.near(state.totalDistanceKm * 1000, 6.0, 0.05);
});

check('7. Pause and resume clears movement anchor without adding jump distance or losing prior distance', () => {
  // Pre-pause walk: 0 -> 10m in 1s ticks (2.0 m/s? No, use 1.4 m/s for 10s = 14m)
  const prePause: GpsCoordinate[] = [];
  for (let t = 0; t <= 10; t += 1) {
    prePause.push(pointAtMetersNorth(t * 1.4, t * 1000, 5));
  }
  const beforePause = runSequence(prePause);
  const prePauseMeters = beforePause.state.totalDistanceKm * 1000;
  assert.near(prePauseMeters, 14.0, 0.3);

  // Simulate pauseRun() + resumeRun(): clear lastAcceptedPoint while preserving totalDistanceKm & diagnostics
  const resumedState = {
    ...beforePause.state,
    lastAcceptedPoint: null,
  };

  // User moved 500m during pause, then walks another 14m at 1.4 m/s
  const postResume: GpsCoordinate[] = [];
  for (let t = 0; t <= 10; t += 1) {
    postResume.push(pointAtMetersNorth(514 + t * 1.4, (120 + t) * 1000, 5));
  }
  const afterResume = runSequence(postResume, resumedState);
  const totalMeters = afterResume.state.totalDistanceKm * 1000;

  assert.near(totalMeters, 28.0, 0.5, 'Must equal pre-pause (14m) + post-resume (14m), NOT +500m jump');
  assert.strictEqual(afterResume.state.diagnostics.receivedPoints, 22);
});

check('8. Initial GPS point handling: poor initial fix ignored, valid initial fix sets anchor with 0 distance', () => {
  const poorFirst = pointAtMetersNorth(0, 0, 80);
  const firstOut = processGpsUpdate(poorFirst, createInitialGpsTrackingState('searching'));
  assert.strictEqual(firstOut.accepted, false);
  assert.strictEqual(firstOut.addToRoute, false);
  assert.strictEqual(firstOut.nextState.lastAcceptedPoint, null, 'Poor initial fix must not become anchor');
  assert.strictEqual(firstOut.nextStatus, 'searching');

  const validFirst = pointAtMetersNorth(100, 2000, 7);
  const secondOut = processGpsUpdate(validFirst, firstOut.nextState);
  assert.strictEqual(secondOut.accepted, true);
  assert.strictEqual(secondOut.addToRoute, true);
  assert.strictEqual(secondOut.addedDistanceKm, 0, 'Initial anchor adds 0 distance');
  assert.strictEqual(secondOut.nextState.totalDistanceKm, 0);
  assert.strictEqual(secondOut.nextState.lastAcceptedPoint?.timestamp, 2000);
  assert.strictEqual(secondOut.nextStatus, 'locked');
  assert.strictEqual(secondOut.nextState.diagnostics.currentAccuracyMeters, 7);
});

check('9. Android 12+ Precise vs Approximate location permission evaluation', () => {
  assert.strictEqual(
    evaluatePermissionPrecision({ status: 'granted', android: { accuracy: 'fine' } }).precise,
    true
  );
  const coarse = evaluatePermissionPrecision({ status: 'granted', android: { accuracy: 'coarse' } });
  assert.strictEqual(coarse.granted, true);
  assert.strictEqual(coarse.precise, false);
  assert.strictEqual(coarse.accuracyLevel, 'coarse');

  const denied = evaluatePermissionPrecision({ status: 'denied', android: { accuracy: 'none' } });
  assert.strictEqual(denied.granted, false);
  assert.strictEqual(denied.precise, false);

  const iosReduced = evaluatePermissionPrecision({ status: 'granted', ios: { accuracy: 'reduced' } });
  assert.strictEqual(iosReduced.granted, true);
  assert.strictEqual(iosReduced.precise, false);
});

check('10. Haversine sanity check matches expected 100 m distance', () => {
  const distMeters = haversineDistanceKm(BASE_LAT, BASE_LNG, BASE_LAT + 100 * DEG_PER_METER_LAT, BASE_LNG) * 1000;
  assert.near(distMeters, 100.0, 0.05);
});

console.log(`\nALL ${passed} GPS TRACKING TESTS PASSED ✅`);
