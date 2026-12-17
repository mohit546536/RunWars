process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test_runwars_phase1_perf_secret_1234567890';

import assert from 'assert';
import http from 'http';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { MongoMemoryServer } from 'mongodb-memory-server';
import app from './index';
import { getJwtSecret } from './config/env';
import { User } from './models/User';
import { Activity } from './models/Activity';
import { Territory } from './models/Territory';
import { ensureLegacyTerritoriesConsolidatedOnStartup } from './routes/territory';
import {
  MIN_TERRITORY_AREA_KM2,
  buildTerritoryMetrics,
  calculateMultiPolygonAreaKm2,
  intersectAreaKm2,
  multiPolygonFromLatLngBoundary,
} from './utils/territoryGeometry';

function makeLoopRoute(centerLat: number, centerLng: number, radiusLat = 0.002, radiusLng = 0.0022) {
  return [
    { latitude: centerLat - radiusLat, longitude: centerLng - radiusLng },
    { latitude: centerLat + radiusLat, longitude: centerLng - radiusLng },
    { latitude: centerLat + radiusLat, longitude: centerLng + radiusLng },
    { latitude: centerLat - radiusLat, longitude: centerLng + radiusLng },
    { latitude: centerLat - radiusLat, longitude: centerLng - radiusLng },
  ];
}

function makeBoxRing(minLat: number, minLng: number, size: number) {
  return [
    { latitude: minLat, longitude: minLng },
    { latitude: minLat + size, longitude: minLng },
    { latitude: minLat + size, longitude: minLng + size },
    { latitude: minLat, longitude: minLng + size },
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

async function runTests() {
  const mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  await Promise.all([Activity.init(), Territory.init(), User.init()]);

  let server: http.Server | null = null;
  let passed = 0;

  const check = async (name: string, fn: () => Promise<void>) => {
    await fn();
    passed += 1;
    console.log(`✅ [PASS] ${name}`);
  };

  try {
    server = app.listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => server!.once('listening', resolve));
    const addr: any = server.address();
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    await check('1. Expected compound database indexes exist on Activity, Territory, and User', async () => {
      const actIdx = await Activity.collection.indexes();
      const terrIdx = await Territory.collection.indexes();
      const userIdx = await User.collection.indexes();

      assert(
        actIdx.some((i) => i.key.userId === 1 && i.key.completedAt === -1),
        'Activity must have { userId: 1, completedAt: -1 } index'
      );
      assert(
        actIdx.some((i) => i.key.territoryEvaluated === 1 && i.key.completedAt === 1 && i.key.distanceKm === 1),
        'Activity must have { territoryEvaluated: 1, completedAt: 1, distanceKm: 1 } index'
      );
      assert(
        terrIdx.some((i) => i.key.areaKm2 === -1 && i.key.score === -1 && i.key.updatedAt === -1),
        'Territory must have { areaKm2: -1, score: -1, updatedAt: -1 } index'
      );
      assert(
        userIdx.some((i) => i.key.isVerified === 1),
        'User must have { isVerified: 1 } index'
      );
    });

    await check('2. Login and /api/auth/me remain identical with lean queries', async () => {
      const passwordHash = await bcrypt.hash('SecurePass@99', 6);
      const user = await User.create({
        fullName: 'Lean Auth Runner',
        username: 'lean_auth_runner',
        email: 'lean_auth@example.com',
        passwordHash,
        age: 26,
        gender: 'Male',
        isVerified: true,
      });

      const loginRes = await apiReq(baseUrl, 'POST', '/api/auth/login', undefined, {
        email: 'lean_auth@example.com',
        password: 'SecurePass@99',
      });
      assert.strictEqual(loginRes.status, 200);
      assert(loginRes.data.token);
      assert.strictEqual(String(loginRes.data.user.id), String(user._id));
      assert.strictEqual(loginRes.data.user.profileComplete, true);
      assert(!('passwordHash' in loginRes.data.user));

      const meRes = await apiReq(baseUrl, 'GET', '/api/auth/me', loginRes.data.token);
      assert.strictEqual(meRes.status, 200);
      assert.strictEqual(String(meRes.data.user.id), String(user._id));
      assert.strictEqual(meRes.data.user.email, 'lean_auth@example.com');
    });

    await check('3. Activity summary projects out routeCoordinates while keeping full recentRun, and includeRoute=false works', async () => {
      const user = await User.findOne({ email: 'lean_auth@example.com' })!;
      const token = jwt.sign({ id: String(user!._id) }, getJwtSecret(), { expiresIn: '1h' });

      const now = Date.now();
      await Activity.create({
        userId: user!._id,
        title: 'Older Run',
        distanceKm: 4.5,
        durationSeconds: 1800,
        calories: 300,
        avgPace: '6\'40"',
        routeCoordinates: makeLoopRoute(23.25, 77.42),
        completedAt: new Date(now - 86400000),
        territoryEvaluated: true,
      });
      await Activity.create({
        userId: user!._id,
        title: 'Newest Run',
        distanceKm: 3.2,
        durationSeconds: 1200,
        calories: 210,
        avgPace: '6\'15"',
        routeCoordinates: makeLoopRoute(23.26, 77.43),
        completedAt: new Date(now),
        territoryEvaluated: true,
      });

      const sumRes = await apiReq(baseUrl, 'GET', '/api/activities/summary', token);
      assert.strictEqual(sumRes.status, 200);
      assert.strictEqual(sumRes.data.summary.allTime.totalRuns, 2);
      assert.strictEqual(sumRes.data.summary.allTime.totalKm, 7.7);
      assert.strictEqual(sumRes.data.summary.allTime.totalCalories, 510);
      assert.strictEqual(sumRes.data.summary.recentRun.title, 'Newest Run');
      assert(
        Array.isArray(sumRes.data.summary.recentRun.routeCoordinates) &&
          sumRes.data.summary.recentRun.routeCoordinates.length === 5,
        'recentRun must keep full routeCoordinates'
      );

      // Default GET /api/activities keeps routeCoordinates
      const listDefault = await apiReq(baseUrl, 'GET', '/api/activities', token);
      assert.strictEqual(listDefault.status, 200);
      assert.strictEqual(listDefault.data.data[0].routeCoordinates.length, 5);

      // Opt-in includeRoute=false omits routeCoordinates
      const listSlim = await apiReq(baseUrl, 'GET', '/api/activities?includeRoute=false', token);
      assert.strictEqual(listSlim.status, 200);
      assert.strictEqual(listSlim.data.data[0].routeCoordinates, undefined);
    });

    await check('4. Concurrent territory reads + overlapping conquest write stay consistent with zero duplicates', async () => {
      const pw = await bcrypt.hash('Password@123', 6);
      const uA = await User.create({
        fullName: 'Runner A',
        username: 'conc_runner_a',
        email: 'conca@example.com',
        passwordHash: pw,
        isVerified: true,
      });
      const uB = await User.create({
        fullName: 'Runner B',
        username: 'conc_runner_b',
        email: 'concb@example.com',
        passwordHash: pw,
        isVerified: true,
      });
      const tokA = jwt.sign({ id: String(uA._id) }, getJwtSecret(), { expiresIn: '1h' });
      const tokB = jwt.sign({ id: String(uB._id) }, getJwtSecret(), { expiresIn: '1h' });

      const actA = await apiReq(baseUrl, 'POST', '/api/activities', tokA, {
        title: 'Run A',
        distanceKm: 1.5,
        durationSeconds: 480,
        routeCoordinates: makeLoopRoute(23.3, 77.5, 0.0025, 0.0025),
      });
      const actB = await apiReq(baseUrl, 'POST', '/api/activities', tokB, {
        title: 'Run B Overlap',
        distanceKm: 1.2,
        durationSeconds: 400,
        routeCoordinates: makeLoopRoute(23.3015, 77.5015, 0.0018, 0.0018),
      });

      // Fire claim + multiple concurrent reads across all territory endpoints
      const [claimA, claimB, r1, r2, r3, r4] = await Promise.all([
        apiReq(baseUrl, 'POST', '/api/territories/claim', tokA, { activityId: actA.data.activity._id }),
        apiReq(baseUrl, 'POST', '/api/territories/claim', tokB, { activityId: actB.data.activity._id }),
        apiReq(baseUrl, 'GET', '/api/territories'),
        apiReq(baseUrl, 'GET', '/api/territories/leaderboard?page=1&limit=100'),
        apiReq(baseUrl, 'GET', '/api/territories/players', tokA),
        apiReq(baseUrl, 'GET', '/api/territories/my', tokA),
      ]);

      // Either claim succeeded (200) or background coalesced sync already evaluated the activity (409)
      assert([200, 409].includes(claimA.status), `Unexpected claimA status: ${claimA.status}`);
      assert([200, 409].includes(claimB.status), `Unexpected claimB status: ${claimB.status}`);
      assert.strictEqual(r1.status, 200);
      assert.strictEqual(r2.status, 200);
      assert.strictEqual(r3.status, 200);
      assert.strictEqual(r4.status, 200);

      // Final DB & API state must contain exactly 1 doc per owner with zero overlap
      const docs = await Territory.find({ ownerId: { $in: [uA._id, uB._id] } }).lean();
      assert.strictEqual(docs.length, 2, `Expected 2 unified docs, got ${docs.length}`);
      const dA = docs.find((d) => String(d.ownerId) === String(uA._id))!;
      const dB = docs.find((d) => String(d.ownerId) === String(uB._id))!;
      const overlap = intersectAreaKm2(dA.geometry!.coordinates as any, dB.geometry!.coordinates as any);
      assert(overlap <= MIN_TERRITORY_AREA_KM2, `Territories must not overlap, got ${overlap}`);

      const finalWorld = await apiReq(baseUrl, 'GET', '/api/territories');
      assert.strictEqual(finalWorld.status, 200);
      assert.strictEqual(finalWorld.data.data.length, 2);
      assert(finalWorld.data.data.every((t: any) => t.geometry?.type === 'MultiPolygon' && t.areaKm2 > 0));
    });

    await check('5. GET requests and routine sync/claims never auto-consolidate legacy docs; explicit flag authorizes migration', async () => {
      const prevAllowFlag = process.env.ALLOW_STARTUP_TERRITORY_CONSOLIDATION;
      delete process.env.ALLOW_STARTUP_TERRITORY_CONSOLIDATION;

      try {
        const pw = await bcrypt.hash('Password@123', 6);
        const legacyUser = await User.create({
          fullName: 'Legacy User',
          username: 'legacy_phase1_user',
          email: 'legacy_phase1@example.com',
          passwordHash: pw,
          isVerified: true,
        });
        const legTok = jwt.sign({ id: String(legacyUser._id) }, getJwtSecret(), { expiresIn: '1h' });

        // Snapshot existing canonical territories created in Test 4 to prove geometry/area remain untouched
        const canonicalBefore = await Territory.find({ cellId: /^user_/ }).sort({ cellId: 1 }).lean();
        assert(canonicalBefore.length >= 2, 'Expected canonical territories from Test 4');
        const canonicalSnapshot = canonicalBefore.map((d) => ({
          id: String(d._id),
          cellId: d.cellId,
          areaKm2: d.areaKm2,
          geometry: JSON.stringify(d.geometry),
        }));

        for (let i = 0; i < 2; i++) {
          const box = makeBoxRing(23.5 + i * 0.005, 77.7, 0.002);
          const mp = multiPolygonFromLatLngBoundary(box);
          const metrics = buildTerritoryMetrics(mp)!;
          await Territory.create({
            cellId: `old_legacy_${legacyUser._id}_${i}`,
            ownerId: legacyUser._id,
            ownerName: legacyUser.fullName,
            ownerUsername: legacyUser.username,
            center: metrics.center,
            boundary: metrics.boundary,
            geometry: metrics.geometry,
            areaKm2: calculateMultiPolygonAreaKm2(mp),
            polygonsCount: 1,
            score: 100,
            defenseCount: 1,
            capturedAt: new Date(Date.now() - i * 1000),
            lastActivityId: new mongoose.Types.ObjectId(),
          });
        }
        const legacyBefore = await Territory.find({ ownerId: legacyUser._id }).sort({ cellId: 1 }).lean();
        const legacySnapshot = legacyBefore.map((d) => ({
          id: String(d._id),
          cellId: d.cellId,
          areaKm2: d.areaKm2,
          geometry: JSON.stringify(d.geometry),
        }));

        // Create an anti-cheat-invalid run (impossible teleport speed / empty route)
        const invalidAct = await Activity.create({
          userId: legacyUser._id,
          title: 'Invalid Teleport Run',
          distanceKm: 5.0,
          durationSeconds: 30,
          calories: 300,
          avgPace: '0\'06"',
          routeCoordinates: [],
          completedAt: new Date(),
          territoryEvaluated: false,
        });

        // All territory GET endpoints must succeed WITHOUT consolidating legacy docs
        const [g1, g2, g3, g4] = await Promise.all([
          apiReq(baseUrl, 'GET', '/api/territories'),
          apiReq(baseUrl, 'GET', '/api/territories/leaderboard?page=1&limit=100'),
          apiReq(baseUrl, 'GET', '/api/territories/my', legTok),
          apiReq(baseUrl, 'GET', '/api/territories/players', legTok),
        ]);
        assert.strictEqual(g1.status, 200);
        assert.strictEqual(g2.status, 200);
        assert.strictEqual(g3.status, 200);
        assert.strictEqual(g4.status, 200);

        const legAfterGets = await Territory.find({ ownerId: legacyUser._id }).sort({ cellId: 1 }).lean();
        assert.deepStrictEqual(
          legAfterGets.map((d) => ({
            id: String(d._id),
            cellId: d.cellId,
            areaKm2: d.areaKm2,
            geometry: JSON.stringify(d.geometry),
          })),
          legacySnapshot,
          'GET requests must NOT merge, clip, or delete legacy docs when flag is disabled'
        );

        // Subsequent GET must succeed cleanly with invalid activity skipped in cache
        const worldRes2 = await apiReq(baseUrl, 'GET', '/api/territories');
        assert.strictEqual(worldRes2.status, 200);

        // Explicit POST /claim must still reject invalid activity directly against MongoDB (400)
        const badClaim = await apiReq(baseUrl, 'POST', '/api/territories/claim', legTok, {
          activityId: invalidAct._id,
        });
        assert.strictEqual(badClaim.status, 400);

        // Routine qualifying activity sync via GET MUST still work while leaving unrelated legacy docs untouched
        const syncUser = await User.create({
          fullName: 'Routine Sync User',
          username: 'routine_sync_user',
          email: 'routine_sync@example.com',
          passwordHash: pw,
          isVerified: true,
        });
        const syncTok = jwt.sign({ id: String(syncUser._id) }, getJwtSecret(), { expiresIn: '1h' });
        const routineActRes = await apiReq(baseUrl, 'POST', '/api/activities', syncTok, {
          title: 'Qualifying Routine Run',
          distanceKm: 1.5,
          durationSeconds: 480,
          routeCoordinates: makeLoopRoute(23.9, 77.9, 0.002, 0.002),
        });
        assert.strictEqual(routineActRes.status, 201);

        const syncWorldRes = await apiReq(baseUrl, 'GET', '/api/territories');
        assert.strictEqual(syncWorldRes.status, 200);
        const syncedActivity = await Activity.findById(routineActRes.data.activity._id).lean();
        assert.strictEqual(syncedActivity?.territoryEvaluated, true, 'Routine qualifying GPS run must still sync');
        const syncedDocs = await Territory.find({ ownerId: syncUser._id }).lean();
        assert.strictEqual(syncedDocs.length, 1);
        assert.strictEqual(syncedDocs[0].cellId, `user_${syncUser._id}`);

        // Explicit claim by another user (non-overlapping) must also leave legacy docs untouched
        const claimActRes = await apiReq(baseUrl, 'POST', '/api/activities', syncTok, {
          title: 'Second Disconnected Run',
          distanceKm: 1.4,
          durationSeconds: 450,
          routeCoordinates: makeLoopRoute(23.95, 77.95, 0.002, 0.002),
        });
        assert.strictEqual(claimActRes.status, 201);
        const secondClaim = await apiReq(baseUrl, 'POST', '/api/territories/claim', syncTok, {
          activityId: claimActRes.data.activity._id,
        });
        assert.strictEqual(secondClaim.status, 200);
        const expandedDocs = await Territory.find({ ownerId: syncUser._id }).lean();
        assert.strictEqual(expandedDocs.length, 1);
        assert.strictEqual(expandedDocs[0].polygonsCount, 2);

        const legAfterSyncAndClaim = await Territory.find({ ownerId: legacyUser._id }).sort({ cellId: 1 }).lean();
        assert.deepStrictEqual(
          legAfterSyncAndClaim.map((d) => ({
            id: String(d._id),
            cellId: d.cellId,
            areaKm2: d.areaKm2,
            geometry: JSON.stringify(d.geometry),
          })),
          legacySnapshot,
          'Routine sync and unrelated claims must NOT consolidate legacy docs when flag is disabled'
        );

        // Existing canonical territories must remain completely unchanged
        const canonicalAfterSync = await Territory.find({
          _id: { $in: canonicalBefore.map((d) => d._id) },
        })
          .sort({ cellId: 1 })
          .lean();
        assert.deepStrictEqual(
          canonicalAfterSync.map((d) => ({
            id: String(d._id),
            cellId: d.cellId,
            areaKm2: d.areaKm2,
            geometry: JSON.stringify(d.geometry),
          })),
          canonicalSnapshot,
          'Existing canonical territory geometry and area must remain unchanged'
        );

        // Explicitly authorizing migration via ALLOW_STARTUP_TERRITORY_CONSOLIDATION='true' consolidates cleanly
        process.env.ALLOW_STARTUP_TERRITORY_CONSOLIDATION = 'true';
        const migrated = await ensureLegacyTerritoriesConsolidatedOnStartup();
        assert.strictEqual(migrated.status, 'consolidated');
        assert.strictEqual(migrated.ranConsolidation, true);
        assert.strictEqual(migrated.duplicateOwnersCount, 1);
        assert.strictEqual(migrated.nonCanonicalDocsCount, 2);

        const legMigrated = await Territory.find({ ownerId: legacyUser._id }).lean();
        assert.strictEqual(legMigrated.length, 1, 'Authorized migration must consolidate legacy docs into 1 unified MultiPolygon');
        assert.strictEqual(legMigrated[0].cellId, `user_${legacyUser._id}`);
        assert.strictEqual(legMigrated[0].polygonsCount, 2);

        const canonicalAfterMigration = await Territory.find({
          _id: { $in: canonicalBefore.map((d) => d._id) },
        })
          .sort({ cellId: 1 })
          .lean();
        assert.deepStrictEqual(
          canonicalAfterMigration.map((d) => ({
            id: String(d._id),
            cellId: d.cellId,
            areaKm2: d.areaKm2,
            geometry: JSON.stringify(d.geometry),
          })),
          canonicalSnapshot,
          'Authorized migration must not alter unrelated canonical territory geometry or area'
        );
      } finally {
        if (prevAllowFlag !== undefined) {
          process.env.ALLOW_STARTUP_TERRITORY_CONSOLIDATION = prevAllowFlag;
        } else {
          delete process.env.ALLOW_STARTUP_TERRITORY_CONSOLIDATION;
        }
      }
    });

    await check('6. Startup check skips full geometry load when clean, distinguishes routine sync, and never auto-merges/deletes legacy docs', async () => {
      await Territory.deleteMany({});
      await Activity.deleteMany({});
      await User.deleteMany({});

      const pw = await bcrypt.hash('Password@123', 6);
      const u = await User.create({
        fullName: 'Startup Check Runner',
        username: 'startup_check_runner',
        email: 'startup_check@example.com',
        passwordHash: pw,
        isVerified: true,
      });
      const tok = jwt.sign({ id: String(u._id) }, getJwtSecret(), { expiresIn: '1h' });

      // A. Canonical doc + no pending runs -> clean, zero full Territory.find scans
      const mp = multiPolygonFromLatLngBoundary(makeBoxRing(23.6, 77.8, 0.002));
      const metrics = buildTerritoryMetrics(mp)!;
      await Territory.create({
        cellId: `user_${u._id}`,
        ownerId: u._id,
        ownerName: u.fullName,
        ownerUsername: u.username,
        center: metrics.center,
        boundary: metrics.boundary,
        geometry: metrics.geometry,
        areaKm2: metrics.areaKm2,
        polygonsCount: 1,
        score: 100,
        defenseCount: 1,
        capturedAt: new Date(),
        lastActivityId: new mongoose.Types.ObjectId(),
      });

      let fullTerritoryFindCount = 0;
      const origFind = Territory.find.bind(Territory);
      (Territory as any).find = (...args: any[]) => {
        fullTerritoryFindCount += 1;
        return (origFind as any)(...args);
      };
      try {
        const cleanResult = await ensureLegacyTerritoriesConsolidatedOnStartup();
        assert.strictEqual(cleanResult.status, 'clean');
        assert.strictEqual(cleanResult.ranConsolidation, false);
        assert.strictEqual(cleanResult.needsConsolidation, false);
        assert.strictEqual(cleanResult.needsActivitySync, false);
        assert.strictEqual(fullTerritoryFindCount, 0, 'Clean startup must never run Territory.find()');

        // B. Routine pending qualifying activity (canonical territory intact) -> distinguished cleanly without consolidation
        const newAct = await apiReq(baseUrl, 'POST', '/api/activities', tok, {
          title: 'Routine Pending Run',
          distanceKm: 1.5,
          durationSeconds: 480,
          routeCoordinates: makeLoopRoute(23.61, 77.81, 0.002, 0.002),
        });
        assert.strictEqual(newAct.status, 201);

        const routineResult = await ensureLegacyTerritoriesConsolidatedOnStartup();
        assert.strictEqual(routineResult.status, 'clean');
        assert.strictEqual(routineResult.ranConsolidation, false);
        assert.strictEqual(routineResult.needsConsolidation, false);
        assert.strictEqual(routineResult.needsActivitySync, true);
        assert.strictEqual(fullTerritoryFindCount, 0, 'Routine pending run must not trigger startup consolidation');
      } finally {
        (Territory as any).find = origFind;
      }

      // Claiming the legitimate new run through normal API still works and merges properly
      const pendingAct = await Activity.findOne({ userId: u._id }).lean();
      const claimRes = await apiReq(baseUrl, 'POST', '/api/territories/claim', tok, {
        activityId: pendingAct!._id,
      });
      assert.strictEqual(claimRes.status, 200);
      assert.strictEqual((await Territory.find({ ownerId: u._id }).lean())[0].polygonsCount, 2);

      // C. Legacy/non-canonical docs present -> MUST NOT auto-merge or auto-delete on startup
      const legUser = await User.create({
        fullName: 'Startup Legacy User',
        username: 'startup_legacy_user',
        email: 'startup_legacy@example.com',
        passwordHash: pw,
        isVerified: true,
      });
      for (let i = 0; i < 2; i++) {
        const lmp = multiPolygonFromLatLngBoundary(makeBoxRing(23.7 + i * 0.005, 77.9, 0.002));
        const lm = buildTerritoryMetrics(lmp)!;
        await Territory.create({
          cellId: `legacy_keep_${legUser._id}_${i}`,
          ownerId: legUser._id,
          ownerName: legUser.fullName,
          ownerUsername: legUser.username,
          center: lm.center,
          boundary: lm.boundary,
          geometry: lm.geometry,
          areaKm2: lm.areaKm2,
          polygonsCount: 1,
          score: 100,
          defenseCount: 1,
          capturedAt: new Date(Date.now() - i * 1000),
          lastActivityId: new mongoose.Types.ObjectId(),
        });
      }

      const prevAllowFlag = process.env.ALLOW_STARTUP_TERRITORY_CONSOLIDATION;
      delete process.env.ALLOW_STARTUP_TERRITORY_CONSOLIDATION;
      try {
        const guardedResult = await ensureLegacyTerritoriesConsolidatedOnStartup();
        assert.strictEqual(guardedResult.status, 'migration_required');
        assert.strictEqual(guardedResult.ranConsolidation, false);
        assert.strictEqual(guardedResult.needsConsolidation, true);
        assert.strictEqual(guardedResult.duplicateOwnersCount, 1);
        assert.strictEqual(guardedResult.nonCanonicalDocsCount, 2);

        const untouchedDocs = await Territory.find({ ownerId: legUser._id }).lean();
        assert.strictEqual(untouchedDocs.length, 2, 'Startup must NOT merge or delete legacy records automatically');
      } finally {
        if (prevAllowFlag !== undefined) {
          process.env.ALLOW_STARTUP_TERRITORY_CONSOLIDATION = prevAllowFlag;
        }
      }
    });

    await check('7. Partial unique index cellId_1 enforces unique strings while allowing missing cellId docs', async () => {
      const schemaCellIndexes = Territory.schema
        .indexes()
        .filter(([fields]) => Object.prototype.hasOwnProperty.call(fields, 'cellId'));
      assert.strictEqual(
        schemaCellIndexes.length,
        1,
        `Schema must declare exactly one index on cellId, got ${schemaCellIndexes.length}`
      );
      const [schemaFields, schemaOpts] = schemaCellIndexes[0];
      assert.deepStrictEqual(schemaFields, { cellId: 1 });
      assert.strictEqual(schemaOpts.name, 'cellId_1');
      assert.strictEqual(schemaOpts.unique, true);
      assert.deepStrictEqual(schemaOpts.partialFilterExpression, { cellId: { $type: 'string' } });

      const terrIdx = await Territory.collection.indexes();
      const liveCellIndexes = terrIdx.filter((i) => Object.prototype.hasOwnProperty.call(i.key, 'cellId'));
      assert.strictEqual(
        liveCellIndexes.length,
        1,
        `Collection must have exactly one index on cellId, got ${liveCellIndexes.length}`
      );
      assert.strictEqual(liveCellIndexes[0].name, 'cellId_1');
      assert.deepStrictEqual(liveCellIndexes[0].key, { cellId: 1 });
      assert.strictEqual(liveCellIndexes[0].unique, true);
      assert.deepStrictEqual(liveCellIndexes[0].partialFilterExpression, { cellId: { $type: 'string' } });

      await Territory.deleteMany({});
      await Activity.deleteMany({});
      await User.deleteMany({});

      // Multiple old-schema ownerless docs missing cellId must NOT conflict
      const ownerlessA = await Territory.collection.insertOne({
        name: 'Old Zone A',
        currentPeriodKey: '2026-10-26',
        status: 'unclaimed',
        center: { latitude: 18.52, longitude: 73.85 },
        boundary: {},
      });
      const ownerlessB = await Territory.collection.insertOne({
        name: 'Old Zone B',
        currentPeriodKey: '2026-10-26',
        status: 'unclaimed',
        center: { latitude: 18.53, longitude: 73.86 },
        boundary: {},
      });
      assert(ownerlessA.insertedId && ownerlessB.insertedId);
      assert.strictEqual(await Territory.collection.countDocuments({ cellId: { $exists: false } }), 2);

      // Canonical territory with string cellId succeeds; duplicate string cellId is rejected (11000)
      const pw = await bcrypt.hash('Password@123', 6);
      const u = await User.create({
        fullName: 'Unique Cell Runner',
        username: 'unique_cell_runner',
        email: 'unique_cell@example.com',
        passwordHash: pw,
        isVerified: true,
      });
      const canonicalCellId = `user_${u._id}`;
      const mp = multiPolygonFromLatLngBoundary(makeBoxRing(23.4, 77.6, 0.002));
      const metrics = buildTerritoryMetrics(mp)!;
      await Territory.create({
        cellId: canonicalCellId,
        ownerId: u._id,
        ownerName: u.fullName,
        ownerUsername: u.username,
        center: metrics.center,
        boundary: metrics.boundary,
        geometry: metrics.geometry,
        areaKm2: metrics.areaKm2,
        polygonsCount: 1,
        score: 100,
        defenseCount: 1,
        capturedAt: new Date(),
        lastActivityId: new mongoose.Types.ObjectId(),
      });

      let dupErr: any = null;
      try {
        await Territory.create({
          cellId: canonicalCellId,
          ownerId: new mongoose.Types.ObjectId(),
          ownerName: 'Duplicate Attempt',
          ownerUsername: 'dup_attempt',
          center: metrics.center,
          boundary: metrics.boundary,
          geometry: metrics.geometry,
          areaKm2: metrics.areaKm2,
          polygonsCount: 1,
          score: 100,
          defenseCount: 1,
          capturedAt: new Date(),
          lastActivityId: new mongoose.Types.ObjectId(),
        });
      } catch (err) {
        dupErr = err;
      }
      assert(dupErr && dupErr.code === 11000, `Expected MongoDB duplicate key error 11000, got ${dupErr}`);

      // Existing canonical territory read behavior remains unchanged and ignores ownerless missing-cellId docs
      const worldRes = await apiReq(baseUrl, 'GET', '/api/territories');
      assert.strictEqual(worldRes.status, 200);
      assert.strictEqual(worldRes.data.data.length, 1);
      assert.strictEqual(worldRes.data.data[0].cellId, canonicalCellId);
      assert.strictEqual(worldRes.data.data[0].areaKm2, metrics.areaKm2);
    });

    console.log(`\nALL PHASE 1 PERFORMANCE & CONCURRENCY TESTS PASSED (${passed}/${passed})!`);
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
