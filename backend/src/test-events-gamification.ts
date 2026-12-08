process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test_runwars_events_gamification_secret_1234567890';
process.env.STREAK_TIMEZONE = 'UTC';
process.env.MIN_STREAK_DISTANCE_KM = '0.5';

import assert from 'assert';
import http from 'http';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { MongoMemoryServer } from 'mongodb-memory-server';
import app from './index';
import { User } from './models/User';
import { Otp } from './models/Otp';
import { Activity } from './models/Activity';
import { Event } from './models/Event';
import { EventParticipant } from './models/EventParticipant';
import { UserPoints } from './models/UserPoints';
import { PointsTransaction } from './models/PointsTransaction';
import { UserStreak } from './models/UserStreak';
import { Notification } from './models/Notification';
import { ensurePrimaryAdminRole } from './config/adminSetup';
import {
  getDateKeyInTimezone,
  getEffectiveStreakSnapshot,
  addDaysToDateKey,
} from './services/streakService';
import { evaluateActivityAgainstJoinedEvents } from './services/eventProgressService';
import { syncEventLifecycles } from './services/eventLifecycleService';
import { awardChallengePointsIdempotent } from './services/pointsService';

function generateGpsRoute(distanceKm: number, startLat = 18.5204, startLon = 73.8567) {
  // ~0.009 deg latitude ≈ 1.0 km
  const totalLatDelta = (distanceKm / 111.0);
  const points = [];
  const count = 8;
  for (let i = 0; i < count; i++) {
    points.push({
      latitude: Number((startLat + (totalLatDelta * i) / (count - 1)).toFixed(6)),
      longitude: Number((startLon + (i % 2 === 0 ? 0.0001 : 0.0002)).toFixed(6)),
    });
  }
  return points;
}

async function apiReq(
  baseUrl: string,
  method: string,
  path: string,
  token?: string,
  body?: any
): Promise<{ status: number; data: any }> {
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
  const uri = mongod.getUri();
  await mongoose.connect(uri);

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

    let adminToken = '';
    let runner1Token = '';
    let runner2Token = '';
    let runner3Token = '';
    let runner1Id = '';
    let runner2Id = '';

    await check('1. Admin promotion promotes existing normalized email without duplication', async () => {
      const salt = await bcrypt.genSalt(10);
      const passwordHash = await bcrypt.hash('Password123!', salt);

      await User.create({
        fullName: 'Devesh Pawar',
        username: 'deveshpawar',
        email: 'deveshpawar172@gmail.com',
        passwordHash,
        age: 24,
        gender: 'Male',
        role: 'user',
        isVerified: true,
      });

      const res1 = await ensurePrimaryAdminRole();
      assert.strictEqual(res1.found, true);
      assert.strictEqual(res1.updated, true);
      assert.strictEqual(res1.role, 'admin');

      const res2 = await ensurePrimaryAdminRole();
      assert.strictEqual(res2.found, true);
      assert.strictEqual(res2.updated, false);

      const count = await User.countDocuments({ email: 'deveshpawar172@gmail.com' });
      assert.strictEqual(count, 1);

      const loginRes = await apiReq(baseUrl, 'POST', '/api/auth/login', undefined, {
        email: 'deveshpawar172@gmail.com',
        password: 'Password123!',
      });
      assert.strictEqual(loginRes.status, 200);
      assert.strictEqual(loginRes.data.user.role, 'admin');
      adminToken = loginRes.data.token;
    });

    await check('2. Public registration prevents self-assigned admin privilege', async () => {
      const salt = await bcrypt.genSalt(10);
      const otpHash = await bcrypt.hash('123456', salt);

      const registerRunner = async (email: string, username: string, fullName: string) => {
        await Otp.create({
          email,
          otpHash,
          type: 'signup',
          expiresAt: new Date(Date.now() + 300_000),
          isVerified: true,
          verificationToken: `vtok-${username}`,
        });
        const reg = await apiReq(baseUrl, 'POST', '/api/auth/register', undefined, {
          fullName,
          username,
          email,
          password: 'RunnerPassword1!',
          age: 23,
          gender: 'Male',
          role: 'admin', // malicious privilege escalation attempt
          verificationToken: `vtok-${username}`,
        });
        assert.strictEqual(reg.status, 201);
        assert.strictEqual(reg.data.user.role, 'user');
        return reg.data;
      };

      const r1 = await registerRunner('runner1@test.com', 'runnerone', 'Runner One');
      const r2 = await registerRunner('runner2@test.com', 'runnertwo', 'Runner Two');
      const r3 = await registerRunner('runner3@test.com', 'runnerthree', 'Runner Three');

      runner1Token = r1.token;
      runner1Id = r1.user.id;
      runner2Token = r2.token;
      runner2Id = r2.user.id;
      runner3Token = r3.token;
    });

    await check('3. Non-admin users receive 403 on admin endpoints and unauthenticated receive 401', async () => {
      const unauth = await apiReq(baseUrl, 'GET', '/api/admin/overview');
      assert.strictEqual(unauth.status, 401);

      const nonAdminOverview = await apiReq(baseUrl, 'GET', '/api/admin/overview', runner1Token);
      assert.strictEqual(nonAdminOverview.status, 403);

      const nonAdminCreate = await apiReq(baseUrl, 'POST', '/api/admin/events', runner1Token, {
        title: 'Unauthorized Event',
        description: 'Should fail',
      });
      assert.strictEqual(nonAdminCreate.status, 403);

      const nonAdminAdjust = await apiReq(baseUrl, 'POST', '/api/admin/points/adjust', runner1Token, {
        userId: runner1Id,
        points: 1000,
        reason: 'Cheat attempt',
      });
      assert.strictEqual(nonAdminAdjust.status, 403);
    });

    let liveEventId = '';
    let draftEventId = '';
    let communityEventId = '';

    await check('4. Admin creates live, draft, and community events & broadcasts notifications', async () => {
      const now = Date.now();
      const createLive = await apiReq(baseUrl, 'POST', '/api/admin/events', adminToken, {
        title: '1K Sprint Showdown',
        description: 'Run 1 km outdoors with GPS to claim 250 bonus points.',
        category: 'Running Challenge',
        challengeType: 'DISTANCE_TARGET',
        targetDistanceKm: 1.0,
        minActivityDistanceKm: 0.3,
        targetDays: 1,
        rewardPoints: 250,
        maxParticipants: 2,
        visibility: 'public',
        lifecycleMode: 'published',
        startDate: new Date(now - 60_000).toISOString(),
        endDate: new Date(now + 24 * 3600_000).toISOString(),
        registrationStartDate: new Date(now - 120_000).toISOString(),
        registrationEndDate: new Date(now + 24 * 3600_000).toISOString(),
      });
      assert.strictEqual(createLive.status, 201);
      assert.strictEqual(createLive.data.event.status, 'live');
      liveEventId = createLive.data.event._id;

      // Verify notifications arrived
      const notifRes = await apiReq(baseUrl, 'GET', '/api/notifications', runner1Token);
      assert.strictEqual(notifRes.status, 200);
      assert.ok(notifRes.data.unreadCount >= 1);

      const createDraft = await apiReq(baseUrl, 'POST', '/api/admin/events', adminToken, {
        title: 'Secret Draft Marathon',
        description: 'Hidden until published.',
        category: 'Monthly Distance Challenge',
        challengeType: 'MONTHLY_CHALLENGE',
        targetDistanceKm: 20,
        rewardPoints: 500,
        lifecycleMode: 'draft',
        startDate: new Date(now + 3600_000).toISOString(),
        endDate: new Date(now + 72 * 3600_000).toISOString(),
      });
      assert.strictEqual(createDraft.status, 201);
      assert.strictEqual(createDraft.data.event.status, 'draft');
      draftEventId = createDraft.data.event._id;

      const publicList = await apiReq(baseUrl, 'GET', '/api/events', runner1Token);
      assert.strictEqual(publicList.status, 200);
      assert.ok(!publicList.data.data.some((e: any) => e._id === draftEventId));

      const createCommunity = await apiReq(baseUrl, 'POST', '/api/admin/events', adminToken, {
        title: 'Community 2K Push',
        description: 'Run together to reach 2.0 km collective distance.',
        category: 'Community Run',
        challengeType: 'COMMUNITY_TARGET',
        targetDistanceKm: 2.0,
        minActivityDistanceKm: 0.4,
        rewardPoints: 100,
        lifecycleMode: 'published',
        startDate: new Date(now - 60_000).toISOString(),
        endDate: new Date(now + 24 * 3600_000).toISOString(),
        registrationStartDate: new Date(now - 60_000).toISOString(),
        registrationEndDate: new Date(now + 24 * 3600_000).toISOString(),
      });
      assert.strictEqual(createCommunity.status, 201);
      communityEventId = createCommunity.data.event._id;
    });

    await check('5. Event registration, duplicate join block, and maxParticipants enforcement', async () => {
      const j1 = await apiReq(baseUrl, 'POST', `/api/events/${liveEventId}/join`, runner1Token);
      assert.strictEqual(j1.status, 200);
      assert.strictEqual(j1.data.registered, true);

      const j1Dup = await apiReq(baseUrl, 'POST', `/api/events/${liveEventId}/join`, runner1Token);
      assert.strictEqual(j1Dup.status, 409);

      const j2 = await apiReq(baseUrl, 'POST', `/api/events/${liveEventId}/join`, runner2Token);
      assert.strictEqual(j2.status, 200);

      const j3Max = await apiReq(baseUrl, 'POST', `/api/events/${liveEventId}/join`, runner3Token);
      assert.strictEqual(j3Max.status, 400);

      // Runner 3 leaves draft after publish test later, and runner 1+2 join community event
      await apiReq(baseUrl, 'POST', `/api/events/${communityEventId}/join`, runner1Token);
      await apiReq(baseUrl, 'POST', `/api/events/${communityEventId}/join`, runner2Token);
    });

    await check('6. Manual and stationary spoofed runs are excluded from streaks & challenges', async () => {
      const manualRes = await apiReq(baseUrl, 'POST', '/api/activities', runner1Token, {
        title: 'Manual Treadmill Entry',
        distanceKm: 5.0,
        durationSeconds: 1800,
        avgPace: '6\'00"',
        source: 'manual',
        routeCoordinates: generateGpsRoute(5.0),
      });
      assert.strictEqual(manualRes.status, 201);
      assert.strictEqual(manualRes.data.gamification.streak.qualified, false);
      assert.strictEqual(manualRes.data.gamification.eventUpdates.length, 0);

      const stationaryRes = await apiReq(baseUrl, 'POST', '/api/activities', runner1Token, {
        title: 'Stationary Spoof Run',
        distanceKm: 2.5,
        durationSeconds: 900,
        avgPace: '6\'00"',
        source: 'gps',
        routeCoordinates: [
          { latitude: 18.52, longitude: 73.85 },
          { latitude: 18.52, longitude: 73.85 },
          { latitude: 18.52, longitude: 73.85 },
          { latitude: 18.52, longitude: 73.85 },
        ],
      });
      assert.strictEqual(stationaryRes.status, 201);
      assert.strictEqual(stationaryRes.data.gamification.streak.qualified, false);
      assert.strictEqual(stationaryRes.data.gamification.eventUpdates.length, 0);

      // Also ensure pre-join historical activity does NOT count
      const oldAct = await Activity.create({
        userId: runner2Id,
        title: 'Old Pre-Join Run',
        distanceKm: 1.5,
        durationSeconds: 540,
        calories: 95,
        avgPace: '6\'00"',
        source: 'gps',
        routeCoordinates: generateGpsRoute(1.5),
        completedAt: new Date(Date.now() - 3 * 3600_000),
      });
      const preJoinEval = await evaluateActivityAgainstJoinedEvents(runner2Id, oldAct);
      assert.strictEqual(preJoinEval.length, 0);
    });

    await check('7. Valid GPS run increments daily streak once/day, completes challenge, and awards points once', async () => {
      const run1 = await apiReq(baseUrl, 'POST', '/api/activities', runner1Token, {
        title: 'Morning GPS Conquest',
        distanceKm: 1.2,
        durationSeconds: 420,
        avgPace: '5\'50"',
        source: 'gps',
        routeCoordinates: generateGpsRoute(1.2),
      });
      assert.strictEqual(run1.status, 201);
      assert.strictEqual(run1.data.gamification.streak.qualified, true);
      assert.strictEqual(run1.data.gamification.streak.snapshot.currentStreak, 1);
      assert.strictEqual(run1.data.gamification.streak.snapshot.longestStreak, 1);

      const sprintUpdate = run1.data.gamification.eventUpdates.find(
        (u: any) => u.eventId === liveEventId
      );
      assert.ok(sprintUpdate);
      assert.strictEqual(sprintUpdate.completionStatus, 'completed');
      assert.strictEqual(sprintUpdate.progressPercentage, 100);
      assert.strictEqual(sprintUpdate.pointsAwarded, 250);

      // Second GPS run same calendar day: streak remains 1!
      const run2SameDay = await apiReq(baseUrl, 'POST', '/api/activities', runner1Token, {
        title: 'Evening Recovery GPS',
        distanceKm: 0.9,
        durationSeconds: 320,
        avgPace: '5\'55"',
        source: 'gps',
        routeCoordinates: generateGpsRoute(0.9),
      });
      assert.strictEqual(run2SameDay.status, 201);
      assert.strictEqual(run2SameDay.data.gamification.streak.snapshot.currentStreak, 1);

      // Explicit idempotency attack check on reward points + duplicate activity evaluation
      const participantDoc = await EventParticipant.findOne({
        eventId: liveEventId,
        userId: runner1Id,
      });
      assert.ok(participantDoc);
      const dupAward = await awardChallengePointsIdempotent({
        userId: runner1Id,
        eventId: liveEventId,
        participantId: String(participantDoc!._id),
        points: 250,
        eventTitle: '1K Sprint Showdown',
      });
      assert.strictEqual(dupAward.awarded, false);

      // Community challenge completes when Runner 1 (1.2km + 0.9km > 2.0km) and Runner 2 contributes (Wait: Runner 2 runs 0.6km!)
      const runner2Run = await apiReq(baseUrl, 'POST', '/api/activities', runner2Token, {
        title: 'Team Push GPS',
        distanceKm: 0.6,
        durationSeconds: 220,
        avgPace: '6\'06"',
        source: 'gps',
        routeCoordinates: generateGpsRoute(0.6),
      });
      assert.strictEqual(runner2Run.status, 201);

      // Verify Runner 1 points balance: 250 (1K Sprint) + 100 (Community 2K) = 350!
      const ptsRes = await apiReq(baseUrl, 'GET', '/api/points/history', runner1Token);
      assert.strictEqual(ptsRes.status, 200);
      assert.strictEqual(ptsRes.data.balance, 350);
      assert.strictEqual(ptsRes.data.transactions.length, 2);

      // Leave after completion blocked + Delete event with finalized rewards blocked
      const leaveRes = await apiReq(baseUrl, 'POST', `/api/events/${liveEventId}/leave`, runner1Token);
      assert.strictEqual(leaveRes.status, 400);

      const delBlocked = await apiReq(baseUrl, 'DELETE', `/api/admin/events/${liveEventId}`, adminToken);
      assert.strictEqual(delBlocked.status, 400);
    });

    await check('8. Live event leaderboard and completed event expiration preserve ledger integrity', async () => {
      const lbRes = await apiReq(baseUrl, 'GET', `/api/events/${liveEventId}/leaderboard`, runner1Token);
      assert.strictEqual(lbRes.status, 200);
      assert.strictEqual(lbRes.data.leaderboard.length, 2);
      assert.strictEqual(lbRes.data.leaderboard[0].userId, runner1Id);
      assert.strictEqual(lbRes.data.leaderboard[0].rank, 1);

      // End live event -> moves to completed; Runner 2 (incomplete in 1K Sprint -> expired); Runner 1 stays completed
      const endRes = await apiReq(baseUrl, 'POST', `/api/admin/events/${liveEventId}/end`, adminToken);
      assert.strictEqual(endRes.status, 200);
      assert.strictEqual(endRes.data.event.status, 'completed');

      const p2 = await EventParticipant.findOne({ eventId: liveEventId, userId: runner2Id });
      assert.strictEqual(p2?.completionStatus, 'expired');
      const p1 = await EventParticipant.findOne({ eventId: liveEventId, userId: runner1Id });
      assert.strictEqual(p1?.completionStatus, 'completed');

      const liveTab = await apiReq(baseUrl, 'GET', '/api/events?tab=live', runner1Token);
      assert.ok(!liveTab.data.data.some((e: any) => e._id === liveEventId));

      const compTab = await apiReq(baseUrl, 'GET', '/api/events/completed', runner1Token);
      const compItem = compTab.data.data.find((e: any) => e._id === liveEventId);
      assert.ok(compItem);
      assert.strictEqual(compItem.winner.userId, runner1Id);
      assert.strictEqual(compItem.myPosition, 1);
    });

    await check('9. Daily streak resets currentStreak on missed calendar day while keeping longestStreak', async () => {
      const today = getDateKeyInTimezone(new Date(), 'UTC');
      const d3 = addDaysToDateKey(today, -4);
      const d2 = addDaysToDateKey(today, -3);
      const d1 = addDaysToDateKey(today, -2); // missed yesterday & today

      await UserStreak.updateOne(
        { userId: runner2Id },
        {
          $set: {
            qualifyingRunDates: [d3, d2, d1],
            currentStreak: 3,
            longestStreak: 3,
            lastQualifyingRunDate: d1,
            timezone: 'UTC',
          },
        },
        { upsert: true }
      );

      const snapshot = await getEffectiveStreakSnapshot(runner2Id);
      assert.strictEqual(snapshot.currentStreak, 0);
      assert.strictEqual(snapshot.longestStreak, 3);
    });

    await check('10. Admin publish, leave/delete unrewarded event, and auditable points adjust with non-negative guard', async () => {
      const pubRes = await apiReq(baseUrl, 'POST', `/api/admin/events/${draftEventId}/publish`, adminToken);
      assert.strictEqual(pubRes.status, 200);
      assert.strictEqual(pubRes.data.event.status, 'upcoming');

      // Runner 3 joins & leaves cleanly before completion
      const j3 = await apiReq(baseUrl, 'POST', `/api/events/${draftEventId}/join`, runner3Token);
      assert.strictEqual(j3.status, 200);
      const l3 = await apiReq(baseUrl, 'POST', `/api/events/${draftEventId}/leave`, runner3Token);
      assert.strictEqual(l3.status, 200);

      // Delete draft event with zero awarded points succeeds
      const delOk = await apiReq(baseUrl, 'DELETE', `/api/admin/events/${draftEventId}`, adminToken);
      assert.strictEqual(delOk.status, 200);

      // Missing reason rejected
      const badReason = await apiReq(baseUrl, 'POST', '/api/admin/points/adjust', adminToken, {
        userId: runner1Id,
        points: 50,
        reason: 'no',
      });
      assert.strictEqual(badReason.status, 400);

      // Positive adjustment logged
      const goodAdj = await apiReq(baseUrl, 'POST', '/api/admin/points/adjust', adminToken, {
        userId: runner1Id,
        points: 50,
        reason: 'Community podium bonus',
      });
      assert.strictEqual(goodAdj.status, 200);
      assert.strictEqual(goodAdj.data.balance, 400);

      // Negative balance guard rejects -500 when balance is 400
      const negGuard = await apiReq(baseUrl, 'POST', '/api/admin/points/adjust', adminToken, {
        userId: runner1Id,
        points: -500,
        reason: 'Over-deduction test',
      });
      assert.strictEqual(negGuard.status, 400);

      const finalPts = await UserPoints.findOne({ userId: runner1Id });
      assert.strictEqual(finalPts?.balance, 400);

      // Test expired lifecycle transition via syncEventLifecycles
      await Event.updateOne(
        { _id: communityEventId },
        { $set: { endDate: new Date(Date.now() - 1000) } }
      );
      await syncEventLifecycles();
      const updatedComm = await Event.findById(communityEventId);
      assert.strictEqual(updatedComm?.status, 'completed');
    });

    console.log(`\n🎉 ALL ${passed}/10 INTEGRATION SUITES PASSED SUCCESSFULLY!\n`);
  } finally {
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
    }
    await mongoose.disconnect();
    await mongod.stop();
  }
}

runTests().catch((err) => {
  console.error('❌ Integration test failure:', err);
  process.exit(1);
});
