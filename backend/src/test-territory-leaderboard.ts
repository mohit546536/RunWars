process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test_runwars_territory_leaderboard_secret_1234567890';

import assert from 'assert';
import http from 'http';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { MongoMemoryServer } from 'mongodb-memory-server';
import polygonClipping from 'polygon-clipping';
import app from './index';
import { getJwtSecret } from './config/env';
import { User } from './models/User';
import { Activity } from './models/Activity';
import { Territory } from './models/Territory';
import {
  MIN_TERRITORY_AREA_KM2,
  buildTerritoryMetrics,
  calculateMultiPolygonAreaKm2,
  intersectAreaKm2,
  multiPolygonFromLatLngBoundary,
  rankTerritoryOwnersByArea,
  unionMultiPolygons,
} from './utils/territoryGeometry';

function makeBoxRing(minLat: number, minLng: number, latSize: number, lngSize: number) {
  return [
    { latitude: minLat, longitude: minLng },
    { latitude: minLat + latSize, longitude: minLng },
    { latitude: minLat + latSize, longitude: minLng + lngSize },
    { latitude: minLat, longitude: minLng + lngSize },
  ];
}

function makeLoopRoute(centerLat: number, centerLng: number, radiusLat = 0.002, radiusLng = 0.0022) {
  return [
    { latitude: centerLat - radiusLat, longitude: centerLng - radiusLng },
    { latitude: centerLat + radiusLat, longitude: centerLng - radiusLng },
    { latitude: centerLat + radiusLat, longitude: centerLng + radiusLng },
    { latitude: centerLat - radiusLat, longitude: centerLng + radiusLng },
    { latitude: centerLat - radiusLat, longitude: centerLng - radiusLng },
  ];
}

async function apiReq(baseUrl: string, method: string, path: string, token?: string, body?: any) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

async function createVerifiedUser(idx: number) {
  const passwordHash = await bcrypt.hash('Password@123', 6);
  const user = await User.create({
    fullName: `Runner ${idx}`,
    username: `runner_t_${idx}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    email: `runner_t_${idx}_${Math.random().toString(36).slice(2, 6)}@example.com`,
    passwordHash,
    isVerified: true,
    gender: idx % 2 === 0 ? 'Male' : 'Female',
  });
  const token = jwt.sign({ id: String(user._id) }, getJwtSecret(), { expiresIn: '1h' });
  return { user, token };
}

async function runTests() {
  const mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());

  let server: http.Server | null = null;
  let passed = 0;

  const check = async (name: string, fn: () => Promise<void> | void) => {
    await fn();
    passed += 1;
    console.log(`✅ [PASS] ${name}`);
  };

  try {
    server = app.listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => server!.once('listening', resolve));
    const addr: any = server.address();
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    await check('1. Empty territory & empty leaderboard states return clean empty arrays', async () => {
      const tRes = await apiReq(baseUrl, 'GET', '/api/territories');
      assert.strictEqual(tRes.status, 200);
      assert.strictEqual(tRes.data.success, true);
      assert.deepStrictEqual(tRes.data.data, []);

      const lbRes = await apiReq(baseUrl, 'GET', '/api/territories/leaderboard');
      assert.strictEqual(lbRes.status, 200);
      assert.strictEqual(lbRes.data.success, true);
      assert.deepStrictEqual(lbRes.data.data, []);
    });

    await check('2. GeoJSON MultiPolygon union merges adjacent cells & preserves disconnected islands', async () => {
      const leftBox = multiPolygonFromLatLngBoundary(makeBoxRing(23.25, 77.42, 0.002, 0.002));
      const adjacentRightBox = multiPolygonFromLatLngBoundary(makeBoxRing(23.25, 77.422, 0.002, 0.002));
      const farIsland = multiPolygonFromLatLngBoundary(makeBoxRing(23.28, 77.45, 0.001, 0.001));

      const mergedAdjacent = unionMultiPolygons([leftBox, adjacentRightBox]);
      assert.strictEqual(mergedAdjacent.length, 1, 'Adjacent cells must merge into 1 contiguous polygon without internal border');

      const withIsland = unionMultiPolygons([mergedAdjacent, farIsland]);
      const metrics = buildTerritoryMetrics(withIsland);
      assert(metrics, 'Merged MultiPolygon metrics must exist');
      assert.strictEqual(metrics.geometry.type, 'MultiPolygon');
      assert.strictEqual(metrics.polygonsCount, 2, 'Disconnected region + merged contiguous region = 2 islands');

      // Validate [lng, lat] GeoJSON vs { latitude, longitude } boundary ordering
      const firstGeoCoord = metrics.geometry.coordinates[0][0][0];
      assert(firstGeoCoord[0] > 70 && firstGeoCoord[0] < 85, 'GeoJSON coordinate index 0 must be longitude');
      assert(firstGeoCoord[1] > 15 && firstGeoCoord[1] < 30, 'GeoJSON coordinate index 1 must be latitude');
      assert(metrics.boundary[0].latitude > 15 && metrics.boundary[0].latitude < 30);
      assert(metrics.boundary[0].longitude > 70 && metrics.boundary[0].longitude < 85);
    });

    await check('3. Rival conquest resolves ownership without overlapping polygons', async () => {
      const u1 = await createVerifiedUser(101);
      const u2 = await createVerifiedUser(102);

      // u1 claims a loop run
      const act1Res = await apiReq(baseUrl, 'POST', '/api/activities', u1.token, {
        title: 'Run U1',
        distanceKm: 1.5,
        durationSeconds: 480,
        routeCoordinates: makeLoopRoute(23.255, 77.43, 0.0025, 0.0025),
      });
      assert.strictEqual(act1Res.status, 201);
      const activity1Id = act1Res.data?.activity?._id;
      assert(activity1Id);
      const claim1 = await apiReq(baseUrl, 'POST', '/api/territories/claim', u1.token, {
        activityId: activity1Id,
      });
      assert.strictEqual(claim1.status, 200, `Expected 200 on claim1, got ${claim1.status}: ${JSON.stringify(claim1.data)}`);

      // u2 runs overlapping loop across part of u1's zone
      const act2Res = await apiReq(baseUrl, 'POST', '/api/activities', u2.token, {
        title: 'Run U2 Conquest',
        distanceKm: 1.0,
        durationSeconds: 320,
        routeCoordinates: makeLoopRoute(23.2565, 77.4315, 0.0018, 0.0018),
      });
      assert.strictEqual(act2Res.status, 201);
      const activity2Id = act2Res.data?.activity?._id;
      assert(activity2Id);
      const claim2 = await apiReq(baseUrl, 'POST', '/api/territories/claim', u2.token, {
        activityId: activity2Id,
      });
      assert.strictEqual(claim2.status, 200, `Expected 200 on claim2, got ${claim2.status}: ${JSON.stringify(claim2.data)}`);

      const listRes = await apiReq(baseUrl, 'GET', '/api/territories');
      assert.strictEqual(listRes.status, 200);
      const t1 = listRes.data.data.find((t: any) => t.ownerId === String(u1.user._id));
      const t2 = listRes.data.data.find((t: any) => t.ownerId === String(u2.user._id));
      assert(t1 && t2, 'Both owners must keep valid territories');

      const overlap = intersectAreaKm2(t1.geometry.coordinates, t2.geometry.coordinates);
      assert(overlap <= MIN_TERRITORY_AREA_KM2, `Overlapping territory area must be ~0, got ${overlap}`);

      const rawInter = polygonClipping.intersection(t1.geometry.coordinates, t2.geometry.coordinates);
      const remainingArea = rawInter.length > 0 ? calculateMultiPolygonAreaKm2(rawInter) : 0;
      assert(remainingArea <= MIN_TERRITORY_AREA_KM2, `Polygon clipping overlap must be <= 1e-6 km², got ${remainingArea}`);

      await Territory.deleteMany({});
      await Activity.deleteMany({});
      await User.deleteMany({});
    });

    await check('4. Competition ranking unit check: sorts by numeric area (NOT XP/distance) & ranks 1, 2, 2, 4 + shared bottom zero-area rank', () => {
      const sampleInputs = [
        { userId: 'u_low_area_high_xp', name: 'Low', areaKm2: 0.12341, dominanceScore: 9999, territoriesCount: 1 },
        { userId: 'u_tie_a', name: 'TieA', areaKm2: 0.25, dominanceScore: 100, territoriesCount: 1 },
        { userId: 'u_tie_b', name: 'TieB', areaKm2: 0.25, dominanceScore: 300, territoriesCount: 2 },
        { userId: 'u_top', name: 'Top', areaKm2: 0.5, dominanceScore: 50, territoriesCount: 1 },
        { userId: 'u_near_tie_higher', name: 'Near', areaKm2: 0.12344, dominanceScore: 10, territoriesCount: 1 },
        { userId: 'u_zero_b', name: 'Zero B', areaKm2: 0, dominanceScore: 500, territoriesCount: 0 },
        { userId: 'u_zero_a', name: 'Zero A', areaKm2: 0, dominanceScore: 10, territoriesCount: 0 },
      ];

      // Default mode excludes 0-area entries (map tooltips only)
      const mapOnly = rankTerritoryOwnersByArea(sampleInputs);
      assert.strictEqual(mapOnly.length, 5, 'Map-only ranking must exclude zero-area entries');

      // Leaderboard mode includes all eligible users, putting 0-area entries at bottom with shared rank
      const ranked = rankTerritoryOwnersByArea(sampleInputs, { includeZeroArea: true });
      assert.strictEqual(ranked.length, 7, 'Leaderboard ranking must include all positive and zero-area users');
      assert.strictEqual(ranked[0].userId, 'u_top');
      assert.strictEqual(ranked[0].rank, 1);

      // Next two tie at 0.25 -> both rank 2
      assert.strictEqual(ranked[1].areaKm2, 0.25);
      assert.strictEqual(ranked[2].areaKm2, 0.25);
      assert.strictEqual(ranked[1].rank, 2);
      assert.strictEqual(ranked[2].rank, 2);

      // Rank 4 after double-2 tie; 0.12344 > 0.12341 must NOT tie
      assert.strictEqual(ranked[3].userId, 'u_near_tie_higher');
      assert.strictEqual(ranked[3].rank, 4);
      assert.strictEqual(ranked[4].userId, 'u_low_area_high_xp');
      assert.strictEqual(ranked[4].rank, 5);

      // Both zero-area users appear at the bottom sharing rank 6 (alphabetical tie order, not XP)
      assert.strictEqual(ranked[5].areaKm2, 0);
      assert.strictEqual(ranked[6].areaKm2, 0);
      assert.strictEqual(ranked[5].rank, 6);
      assert.strictEqual(ranked[6].rank, 6);
      assert.strictEqual(ranked[5].userId, 'u_zero_a');
      assert.strictEqual(ranked[6].userId, 'u_zero_b');

      // Multi-entry pre-threshold aggregation: 3 entries of 4e-7 km² (< 1e-6 individually) sum to 1.2e-6 -> 0.000001 km² (>= 1e-6)!
      const subAgg = rankTerritoryOwnersByArea([
        { userId: 'u_multi_tiny', name: 'Tiny Combined', areaKm2: 0.0000004, dominanceScore: 10 },
        { userId: 'u_multi_tiny', name: 'Tiny Combined', areaKm2: 0.0000004, dominanceScore: 10 },
        { userId: 'u_multi_tiny', name: 'Tiny Combined', areaKm2: 0.0000004, dominanceScore: 10 },
        { userId: 'u_zero_only', name: 'Zero Only', areaKm2: 0, dominanceScore: 999 },
      ], { includeZeroArea: true });
      assert.strictEqual(subAgg.length, 2);
      assert.strictEqual(subAgg[0].userId, 'u_multi_tiny');
      assert.strictEqual(subAgg[0].areaKm2, 0.000001, 'Combined positive area must not be dropped per-entry');
      assert.strictEqual(subAgg[0].rank, 1);
      assert.strictEqual(subAgg[1].userId, 'u_zero_only');
      assert.strictEqual(subAgg[1].areaKm2, 0);
      assert.strictEqual(subAgg[1].rank, 2);
    });

    await check('5. Leaderboard endpoint returns ALL eligible registered users (positive, MultiPolygon & 0-area), excludes unverified/opt-out, hides PII, paginates & preserves Global/Weekly sprints', async () => {
      const created: Array<{ user: any; token: string; expectedArea: number; xp: number }> = [];

      // Create 30 users with valid territories (including a MultiPolygon with 2 disconnected islands for user 0)
      for (let i = 0; i < 30; i++) {
        const u = await createVerifiedUser(i + 1);
        const mp =
          i === 0
            ? unionMultiPolygons([
                multiPolygonFromLatLngBoundary(makeBoxRing(23.2, 77.4, 0.006, 0.004)),
                multiPolygonFromLatLngBoundary(makeBoxRing(23.28, 77.48, 0.002, 0.002)),
              ])
            : multiPolygonFromLatLngBoundary(
                i === 1 || i === 2
                  ? makeBoxRing(23.25, i === 1 ? 77.4 : 77.45, 0.005, 0.004) // Exact rank-2 WGS84 tie
                  : makeBoxRing(23.2 + i * 0.01, 77.5, 0.0045 - i * 0.0001, 0.004)
              );
        const metrics = buildTerritoryMetrics(mp)!;
        // Deliberately give smaller-area users HUGE XP so XP-sorting bugs fail immediately
        const score = (i + 1) * 100;

        const act = await Activity.create({
          userId: u.user._id,
          title: `Dist ${i}`,
          distanceKm: i === 29 ? 25.0 : 1.0 + i * 0.1,
          durationSeconds: 300,
          calories: 100,
          avgPace: '5:00',
          completedAt: new Date(),
          territoryEvaluated: true,
        });

        await Territory.create({
          cellId: `user_${u.user._id}`,
          ownerId: u.user._id,
          ownerName: u.user.fullName,
          ownerUsername: u.user.username,
          center: metrics.center,
          boundary: metrics.boundary,
          geometry: metrics.geometry,
          areaKm2: metrics.areaKm2,
          polygonsCount: metrics.polygonsCount,
          score,
          defenseCount: i + 1,
          capturedAt: new Date(),
          lastActivityId: act._id,
        });
        created.push({ ...u, expectedArea: metrics.areaKm2, xp: score });
      }

      // User 31 has NO territory doc at all; User 32 has zero-area record & huge XP/distance
      const noTerrUser = await createVerifiedUser(31);
      await User.findByIdAndUpdate(noTerrUser.user._id, {
        avatarUrl: 'https://example.com/no-terr-avatar.png',
      });
      const zeroTerrUser = await createVerifiedUser(32);
      await Territory.create({
        cellId: `user_${zeroTerrUser.user._id}`,
        ownerId: zeroTerrUser.user._id,
        ownerName: zeroTerrUser.user.fullName,
        ownerUsername: zeroTerrUser.user.username,
        center: { latitude: 23.25, longitude: 77.43 },
        boundary: [],
        geometry: { type: 'MultiPolygon', coordinates: [] },
        areaKm2: 0,
        polygonsCount: 1,
        score: 99999,
        defenseCount: 1,
        capturedAt: new Date(),
        lastActivityId: new mongoose.Types.ObjectId(),
      });

      // User 33 has 3 separate legacy Territory docs (each valid > 1e-6 km²); consolidated & aggregated into 1 ranked row
      const multiTinyUser = await createVerifiedUser(33);
      for (let k = 0; k < 3; k++) {
        const boxCoords = makeBoxRing(23.8 + k * 0.001, 77.9, 0.00004, 0.00004);
        const tinyMp = multiPolygonFromLatLngBoundary(boxCoords);
        await Territory.create({
          cellId: `legacy_tiny_${multiTinyUser.user._id}_${k}`,
          ownerId: multiTinyUser.user._id,
          ownerName: multiTinyUser.user.fullName,
          ownerUsername: multiTinyUser.user.username,
          center: { latitude: 23.8 + k * 0.001, longitude: 77.9 },
          boundary: boxCoords,
          geometry: { type: 'MultiPolygon', coordinates: tinyMp },
          areaKm2: calculateMultiPolygonAreaKm2(tinyMp),
          polygonsCount: 1,
          score: 100,
          defenseCount: 1,
          capturedAt: new Date(Date.now() - k * 1000),
          lastActivityId: new mongoose.Types.ObjectId(),
        });
      }

      // User 34 is unverified (false), User 35 is missing isVerified field, User 36 opted out of leaderboards -> all excluded
      const pwHash = await bcrypt.hash('Password@123', 6);
      const unverifiedUser = await User.create({
        fullName: 'Unverified Runner',
        username: `unverified_${Date.now()}`,
        email: `unverified_${Date.now()}@example.com`,
        passwordHash: pwHash,
        isVerified: false,
      });
      const missingVerifiedUser = await User.create({
        fullName: 'Legacy Missing Verified',
        username: `missingver_${Date.now()}`,
        email: `missingver_${Date.now()}@example.com`,
        passwordHash: pwHash,
        isVerified: false,
      });
      await User.collection.updateOne(
        { _id: missingVerifiedUser._id },
        { $unset: { isVerified: '' } }
      );
      const privateUser = await User.create({
        fullName: 'Private Runner',
        username: `private_${Date.now()}`,
        email: `private_${Date.now()}@example.com`,
        passwordHash: pwHash,
        isVerified: true,
        privacySettings: { discoveryEnabled: false, showInLeaderboards: false },
      });

      const lbRes = await apiReq(baseUrl, 'GET', '/api/territories/leaderboard');
      assert.strictEqual(lbRes.status, 200);
      assert.strictEqual(lbRes.data.success, true);
      const rows = lbRes.data.data;

      assert.strictEqual(rows.length, 33, `Must return all 33 eligible verified users (30 owners + multiTiny + 2 zero-area); got ${rows.length}`);
      assert.strictEqual(lbRes.data.totalCount, 33);

      // Ensure unique users, inclusion of zero-area & multi-tiny users, exclusion of false/missing isVerified & private users, zero PII leaks
      const returnedIds = new Set(rows.map((r: any) => String(r.userId)));
      assert.strictEqual(returnedIds.size, 33, 'Every eligible registered user must appear exactly once');
      assert(returnedIds.has(String(noTerrUser.user._id)), 'Verified user without territory must be included');
      assert(returnedIds.has(String(zeroTerrUser.user._id)), 'Verified user with 0 area must be included');
      assert(returnedIds.has(String(multiTinyUser.user._id)), 'User with combined positive legacy docs must be included');
      assert(!returnedIds.has(String(unverifiedUser._id)), 'Unverified signup (false) must be excluded');
      assert(!returnedIds.has(String(missingVerifiedUser._id)), 'Legacy user missing isVerified must be excluded');
      assert(!returnedIds.has(String(privateUser._id)), 'Privacy opt-out user must be excluded');

      for (const row of rows) {
        assert(!('email' in row), 'Leaderboard API must NOT expose user email addresses');
        assert(!('passwordHash' in row), 'Leaderboard API must NOT expose password hashes');
        assert(!('privacySettings' in row), 'Leaderboard API must NOT expose privacySettings');
        assert(typeof row.name === 'string' && row.name.length > 0, 'Must expose registered display name');
      }

      const multiTinyRow = rows.find((r: any) => String(r.userId) === String(multiTinyUser.user._id));
      const noTerrRow = rows.find((r: any) => String(r.userId) === String(noTerrUser.user._id));
      const zeroTerrRow = rows.find((r: any) => String(r.userId) === String(zeroTerrUser.user._id));
      assert(multiTinyRow.areaKm2 >= MIN_TERRITORY_AREA_KM2, `Combined tiny docs must be >= 1e-6 km², got ${multiTinyRow.areaKm2}`);
      assert.strictEqual(multiTinyRow.rank, 31, 'Combined positive legacy docs owner must outrank zero-area users');
      assert.strictEqual(noTerrRow.areaKm2, 0);
      assert.strictEqual(zeroTerrRow.areaKm2, 0);
      assert.strictEqual(noTerrRow.avatarUrl, 'https://example.com/no-terr-avatar.png');
      assert.strictEqual(noTerrRow.rank, 32, 'Both 0-area users at bottom must share competition rank 32');
      assert.strictEqual(zeroTerrRow.rank, 32, 'Both 0-area users at bottom must share competition rank 32');

      // Ensure strict descending numeric areaKm2 sort across all 33 users
      for (let i = 1; i < rows.length; i++) {
        assert(
          rows[i - 1].areaKm2 >= rows[i].areaKm2,
          `Row ${i - 1} (${rows[i - 1].areaKm2}) must be >= Row ${i} (${rows[i].areaKm2})`
        );
      }

      // Verify exact competition ranking 1, 2, 2, 4 on top 4 entries and MultiPolygon aggregation on #1
      assert.strictEqual(rows[0].rank, 1);
      assert.strictEqual(rows[0].zonesCount, 2, 'MultiPolygon owner must aggregate both islands');
      assert.strictEqual(rows[1].rank, 2);
      assert.strictEqual(rows[2].rank, 2);
      assert.strictEqual(rows[3].rank, 4);

      // Pagination across all 3 pages returns all 33 entries completely
      const [p1, p2, p3] = await Promise.all([
        apiReq(baseUrl, 'GET', '/api/territories/leaderboard?page=1&limit=12'),
        apiReq(baseUrl, 'GET', '/api/territories/leaderboard?page=2&limit=12'),
        apiReq(baseUrl, 'GET', '/api/territories/leaderboard?page=3&limit=12'),
      ]);
      assert.strictEqual(p1.data.data.length, 12);
      assert.strictEqual(p1.data.hasMore, true);
      assert.strictEqual(p2.data.data.length, 12);
      assert.strictEqual(p2.data.hasMore, true);
      assert.strictEqual(p3.data.data.length, 9);
      assert.strictEqual(p3.data.hasMore, false);

      // Dynamically register/verify a new eligible user -> immediately included automatically without hardcoding
      const freshUser = await createVerifiedUser(37);
      const afterNewLb = await apiReq(baseUrl, 'GET', '/api/territories/leaderboard');
      assert.strictEqual(afterNewLb.data.data.length, 34);
      assert(afterNewLb.data.data.some((r: any) => String(r.userId) === String(freshUser.user._id) && r.areaKm2 === 0));

      // Check GET /api/territories returns positive territories only (30 canonical + 3 unconsolidated legacy docs for multiTinyUser = 33 docs, 31 distinct owners) and NO 0-area users
      const worldRes = await apiReq(baseUrl, 'GET', '/api/territories');
      assert.strictEqual(worldRes.status, 200);
      assert.strictEqual(worldRes.data.data.length, 33, 'World map must return all positive territory docs without auto-consolidating legacy docs');
      const uniqueWorldOwners = new Set(worldRes.data.data.map((t: any) => String(t.ownerId)));
      assert.strictEqual(uniqueWorldOwners.size, 31, 'World map must represent 31 positive territory owners only, never 0-area users');
      assert.strictEqual(
        await Territory.countDocuments({ ownerId: multiTinyUser.user._id }),
        3,
        'GET endpoints must leave legacy territory documents untouched when migration flag is disabled'
      );
      const topWorld = worldRes.data.data.find((t: any) => t.ownerId === String(rows[0].userId));
      assert.strictEqual(topWorld.ownerRank, `#${rows[0].rank}`);

      // Verify Global leaderboard remains strictly distance-ranked (User 29 had 25km distance -> Rank #1 in Global!)
      const globalLb = await apiReq(baseUrl, 'GET', '/api/leaderboard?timeframe=allTime');
      assert.strictEqual(globalLb.status, 200);
      assert.strictEqual(
        String(globalLb.data.data[0].userId),
        String(created[29].user._id),
        'Global distance leaderboard must remain sorted by distance (unchanged)'
      );
      const weeklyLb = await apiReq(baseUrl, 'GET', '/api/leaderboard?timeframe=weekly');
      assert.strictEqual(weeklyLb.status, 200);
      assert.strictEqual(
        String(weeklyLb.data.data[0].userId),
        String(created[29].user._id),
        'Weekly Sprint distance leaderboard must remain sorted by distance (unchanged)'
      );
    });

    console.log(`\n====================================`);
    console.log(`ALL TERRITORY & LEADERBOARD BACKEND TESTS PASSED (${passed}/${passed})!`);
  } finally {
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
    }
    await mongoose.disconnect();
    await mongod.stop();
  }
}

runTests().catch((err) => {
  console.error('❌ Test failure:', err);
  process.exit(1);
});
