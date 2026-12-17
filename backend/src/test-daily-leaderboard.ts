process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test_runwars_daily_leaderboard_secret_1234567890';

import assert from 'assert';
import http from 'http';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { MongoMemoryServer } from 'mongodb-memory-server';
import app from './index';
import { User } from './models/User';
import { Activity } from './models/Activity';
import {
  DAILY_LEADERBOARD_TIMEZONE,
  getDailyLeaderboard,
  getIstDayBounds,
  rankDailyLeaderboardEntries,
} from './services/dailyLeaderboardService';

async function runTests() {
  let passed = 0;
  const check = async (name: string, fn: () => Promise<void> | void) => {
    await fn();
    passed += 1;
    console.log(`✅ [PASS] ${name}`);
  };

  await check('1. IST day boundaries convert UTC accurately including midnight and year rollover', () => {
    const midday = getIstDayBounds(new Date('2026-12-17T10:00:00.000Z'));
    assert.strictEqual(midday.timezone, DAILY_LEADERBOARD_TIMEZONE);
    assert.strictEqual(midday.dateKey, '2026-12-17');
    assert.strictEqual(midday.startUtc.toISOString(), '2026-12-16T18:30:00.000Z');
    assert.strictEqual(midday.endUtc.toISOString(), '2026-12-17T18:30:00.000Z');

    const oneMsBeforeMidnight = getIstDayBounds(new Date('2026-12-16T18:29:59.999Z'));
    assert.strictEqual(oneMsBeforeMidnight.dateKey, '2026-12-16');
    assert.strictEqual(oneMsBeforeMidnight.startUtc.toISOString(), '2026-12-15T18:30:00.000Z');
    assert.strictEqual(oneMsBeforeMidnight.endUtc.toISOString(), '2026-12-16T18:30:00.000Z');

    const exactMidnight = getIstDayBounds(new Date('2026-12-16T18:30:00.000Z'));
    assert.strictEqual(exactMidnight.dateKey, '2026-12-17');

    const yearRollover = getIstDayBounds(new Date('2026-12-31T18:30:00.000Z'));
    assert.strictEqual(yearRollover.dateKey, '2027-01-01');
    assert.strictEqual(yearRollover.startUtc.toISOString(), '2026-12-31T18:30:00.000Z');
    assert.strictEqual(yearRollover.endUtc.toISOString(), '2027-01-01T18:30:00.000Z');
  });

  await check('2. rankDailyLeaderboardEntries sorts by unrounded distance, ranks ties 1, 2, 2, 4, and rounds only for display', () => {
    const ranked = rankDailyLeaderboardEntries([
      { userId: 'u4', name: 'Delta', username: 'delta', totalDistanceKm: 1.0, runsCount: 1 },
      { userId: 'u3', name: 'Charlie', username: 'charlie', totalDistanceKm: 2.5, runsCount: 2 },
      { userId: 'u2', name: 'Bravo', username: 'bravo', totalDistanceKm: 1.2 + 1.3, runsCount: 2 },
      { userId: 'u1', name: 'Alpha', username: 'alpha', totalDistanceKm: 5.0, runsCount: 1 },
      { userId: 'u5', name: 'Zero', username: 'zero', totalDistanceKm: 0, runsCount: 1 },
    ]);

    assert.strictEqual(ranked.length, 4);
    assert.deepStrictEqual(
      ranked.map((r) => [r.name, r.totalDistanceKm, r.rank]),
      [
        ['Alpha', 5, 1],
        ['Bravo', 2.5, 2],
        ['Charlie', 2.5, 2],
        ['Delta', 1, 4],
      ]
    );

    // Full precision: 5.124 > 5.121 -> ranks 1 and 2 even though both display as 5.12 km
    const precisionRanked = rankDailyLeaderboardEntries([
      { userId: 'ub', name: 'Zeta', username: 'zeta', totalDistanceKm: 5.121, runsCount: 1 },
      { userId: 'ua', name: 'Avery', username: 'avery', totalDistanceKm: 5.124, runsCount: 1 },
      // Reverse name order check: higher unrounded distance must still beat earlier alphabetical name
      { userId: 'uc', name: 'Aaron', username: 'aaron', totalDistanceKm: 5.121, runsCount: 1 },
    ]);
    assert.deepStrictEqual(
      precisionRanked.map((r) => [r.name, r.totalDistanceKm, r.rank]),
      [
        ['Avery', 5.12, 1],
        ['Aaron', 5.12, 2],
        ['Zeta', 5.12, 2],
      ]
    );

    // IEEE-754 equivalent sums (0.1 + 0.2 vs 0.3) receive identical competition rank
    const ieeeRanked = rankDailyLeaderboardEntries([
      { userId: 'uA', name: 'Sum A', username: 'suma', totalDistanceKm: 0.1 + 0.2, runsCount: 2 },
      { userId: 'uB', name: 'Sum B', username: 'sumb', totalDistanceKm: 0.3, runsCount: 1 },
    ]);
    assert.deepStrictEqual(
      ieeeRanked.map((r) => [r.name, r.totalDistanceKm, r.rank]),
      [
        ['Sum A', 0.3, 1],
        ['Sum B', 0.3, 1],
      ]
    );
  });

  let mongod: MongoMemoryServer | null = null;
  let server: http.Server | null = null;

  try {
    mongod = await MongoMemoryServer.create();
    await mongoose.connect(mongod.getUri());

    const passwordHash = await bcrypt.hash('TestPass123!', 10);
    const fixedNow = new Date('2026-12-17T10:00:00.000Z'); // 2026-12-17 15:30 IST
    const bounds = getIstDayBounds(fixedNow);

    const [uAlpha, uBravo, uCharlie, uDelta, uUnverified, uPrivate, uNoRuns] = await User.create([
      {
        fullName: 'Alpha Runner',
        username: 'alpha_r',
        email: 'alpha@example.com',
        passwordHash,
        isVerified: true,
        privacySettings: { showInLeaderboards: true },
      },
      {
        fullName: 'Bravo Runner',
        username: 'bravo_r',
        email: 'bravo@example.com',
        passwordHash,
        isVerified: true,
        privacySettings: { showInLeaderboards: true },
      },
      {
        fullName: 'Charlie Runner',
        username: 'charlie_r',
        email: 'charlie@example.com',
        passwordHash,
        isVerified: true,
        privacySettings: { showInLeaderboards: true },
      },
      {
        fullName: 'Delta Runner',
        username: 'delta_r',
        email: 'delta@example.com',
        passwordHash,
        isVerified: true,
        privacySettings: { showInLeaderboards: true },
      },
      {
        fullName: 'Unverified Runner',
        username: 'unver_r',
        email: 'unver@example.com',
        passwordHash,
        isVerified: false,
        privacySettings: { showInLeaderboards: true },
      },
      {
        fullName: 'Private Runner',
        username: 'priv_r',
        email: 'priv@example.com',
        passwordHash,
        isVerified: true,
        privacySettings: { showInLeaderboards: false },
      },
      {
        fullName: 'Rest Day Runner',
        username: 'rest_r',
        email: 'rest@example.com',
        passwordHash,
        isVerified: true,
        privacySettings: { showInLeaderboards: true },
      },
    ]);

    await check('3. Empty Today leaderboard returns [] when no completed runs exist today', async () => {
      const empty = await getDailyLeaderboard(fixedNow);
      assert.strictEqual(empty.dateKey, '2026-12-17');
      assert.strictEqual(empty.timezone, 'Asia/Kolkata');
      assert.deepStrictEqual(empty.data, []);
    });

    // Seed activities across IST boundaries, ties, multiple runs, and ineligible cases
    const deletedDoc = await Activity.create({
      userId: uDelta._id,
      title: 'Deleted Run',
      distanceKm: 50,
      durationSeconds: 3600,
      calories: 500,
      completedAt: new Date(bounds.startUtc.getTime() + 60_000),
    });
    await Activity.findByIdAndDelete(deletedDoc._id);

    await Activity.create([
      // Alpha: multiple runs summed (1.25 + 2.75 = 4.00 km), including exact 00:00:00 IST start
      {
        userId: uAlpha._id,
        title: 'Midnight Start Run',
        distanceKm: 1.25,
        durationSeconds: 400,
        calories: 80,
        completedAt: bounds.startUtc, // 2026-12-16T18:30:00.000Z (included)
      },
      {
        userId: uAlpha._id,
        title: 'End Of Day Run',
        distanceKm: 2.75,
        durationSeconds: 900,
        calories: 180,
        completedAt: new Date(bounds.endUtc.getTime() - 1), // 2026-12-17T18:29:59.999Z (included)
      },
      // Alpha: 1 ms BEFORE midnight IST (previous day -> excluded)
      {
        userId: uAlpha._id,
        title: 'Yesterday Late Run',
        distanceKm: 9.0,
        durationSeconds: 2000,
        calories: 500,
        completedAt: new Date(bounds.startUtc.getTime() - 1), // excluded
      },
      // Alpha: exact NEXT midnight IST (tomorrow -> excluded)
      {
        userId: uAlpha._id,
        title: 'Tomorrow Midnight Run',
        distanceKm: 8.0,
        durationSeconds: 1800,
        calories: 450,
        completedAt: bounds.endUtc, // excluded
      },
      // Bravo & Charlie: tie at 2.50 km (competition rank 2, 2)
      {
        userId: uBravo._id,
        title: 'Bravo Run 1',
        distanceKm: 1.2,
        durationSeconds: 360,
        calories: 70,
        completedAt: new Date(bounds.startUtc.getTime() + 3600_000),
      },
      {
        userId: uBravo._id,
        title: 'Bravo Run 2',
        distanceKm: 1.3,
        durationSeconds: 390,
        calories: 80,
        completedAt: new Date(bounds.startUtc.getTime() + 7200_000),
      },
      {
        userId: uCharlie._id,
        title: 'Charlie Tie Run',
        distanceKm: 2.5,
        durationSeconds: 800,
        calories: 160,
        completedAt: new Date(bounds.startUtc.getTime() + 5400_000),
      },
      // Delta: rank 4 (1.00 km) + zero distance run ignored
      {
        userId: uDelta._id,
        title: 'Delta Run',
        distanceKm: 1.0,
        durationSeconds: 350,
        calories: 65,
        completedAt: new Date(bounds.startUtc.getTime() + 9000_000),
      },
      {
        userId: uDelta._id,
        title: 'Zero Distance Run',
        distanceKm: 0,
        durationSeconds: 60,
        calories: 0,
        completedAt: new Date(bounds.startUtc.getTime() + 9100_000),
      },
      // Unverified & Private users (must be excluded even with huge distance)
      {
        userId: uUnverified._id,
        title: 'Unverified Run',
        distanceKm: 42.0,
        durationSeconds: 9000,
        calories: 2500,
        completedAt: new Date(bounds.startUtc.getTime() + 3600_000),
      },
      {
        userId: uPrivate._id,
        title: 'Private Run',
        distanceKm: 30.0,
        durationSeconds: 7000,
        calories: 1800,
        completedAt: new Date(bounds.startUtc.getTime() + 3600_000),
      },
      // Orphaned activity referencing a non-existent/deleted user (must be dropped safely by $unwind)
      {
        userId: new mongoose.Types.ObjectId(),
        title: 'Deleted User Run',
        distanceKm: 99.0,
        durationSeconds: 9000,
        calories: 3000,
        completedAt: new Date(bounds.startUtc.getTime() + 3600_000),
      },
    ]);

    // Insert non-completed/soft-deleted documents via raw collection to simulate paused/incomplete/failed/deleted flags
    await Activity.collection.insertMany([
      {
        userId: uDelta._id,
        title: 'Paused Run',
        distanceKm: 15,
        durationSeconds: 1800,
        calories: 400,
        status: 'paused',
        completedAt: new Date(bounds.startUtc.getTime() + 1000),
      },
      {
        userId: uDelta._id,
        title: 'Incomplete Run',
        distanceKm: 12,
        durationSeconds: 1200,
        calories: 300,
        status: 'incomplete',
        completedAt: new Date(bounds.startUtc.getTime() + 2000),
      },
      {
        userId: uDelta._id,
        title: 'Failed Run',
        distanceKm: 10,
        durationSeconds: 1000,
        calories: 250,
        status: 'failed',
        completedAt: new Date(bounds.startUtc.getTime() + 3000),
      },
      {
        userId: uDelta._id,
        title: 'Soft Deleted Run',
        distanceKm: 20,
        durationSeconds: 2000,
        calories: 600,
        isDeleted: true,
        completedAt: new Date(bounds.startUtc.getTime() + 4000),
      },
    ]);

    await check('4. MongoDB aggregation sums daily runs, enforces IST midnight bounds, filters ineligible/private/unverified, and ranks ties 1,2,2,4', async () => {
      const result = await getDailyLeaderboard(fixedNow);
      assert.strictEqual(result.dateKey, '2026-12-17');
      assert.strictEqual(result.timezone, 'Asia/Kolkata');
      assert.strictEqual(result.windowStartUtc, '2026-12-16T18:30:00.000Z');
      assert.strictEqual(result.windowEndUtc, '2026-12-17T18:30:00.000Z');
      assert.strictEqual(result.data.length, 4, `Expected 4 ranked users, got ${result.data.length}`);

      assert.deepStrictEqual(
        result.data.map((r) => ({
          rank: r.rank,
          name: r.name,
          totalDistanceKm: r.totalDistanceKm,
          runsCount: r.runsCount,
        })),
        [
          { rank: 1, name: 'Alpha Runner', totalDistanceKm: 4, runsCount: 2 },
          { rank: 2, name: 'Bravo Runner', totalDistanceKm: 2.5, runsCount: 2 },
          { rank: 2, name: 'Charlie Runner', totalDistanceKm: 2.5, runsCount: 1 },
          { rank: 4, name: 'Delta Runner', totalDistanceKm: 1, runsCount: 1 },
        ]
      );

      // Users with no runs today are omitted; private fields never exposed
      const ids = new Set(result.data.map((r) => r.userId));
      assert(!ids.has(String(uNoRuns._id)), 'User with no runs today must be excluded');
      assert(!ids.has(String(uUnverified._id)), 'Unverified user must be excluded');
      assert(!ids.has(String(uPrivate._id)), 'Privacy opt-out user must be excluded');
      for (const row of result.data as any[]) {
        assert.strictEqual(row.email, undefined, 'Public leaderboard must never expose email');
        assert.strictEqual(row.passwordHash, undefined, 'Public leaderboard must never expose passwordHash');
        assert.strictEqual(row.privacySettings, undefined, 'Public leaderboard must never expose privacySettings');
      }
    });

    await check('5. MongoDB aggregation preserves unrounded distance for 5.124 vs 5.121 ranking while displaying 5.12', async () => {
      await Activity.deleteMany({});
      await Activity.create([
        {
          userId: uAlpha._id,
          title: 'Sub-rounded B Run',
          distanceKm: 5.121,
          durationSeconds: 1500,
          calories: 320,
          completedAt: new Date(bounds.startUtc.getTime() + 1000),
        },
        {
          userId: uBravo._id,
          title: 'Sub-rounded A Part 1',
          distanceKm: 2.0,
          durationSeconds: 600,
          calories: 130,
          completedAt: new Date(bounds.startUtc.getTime() + 2000),
        },
        {
          userId: uBravo._id,
          title: 'Sub-rounded A Part 2',
          distanceKm: 3.124,
          durationSeconds: 900,
          calories: 200,
          completedAt: new Date(bounds.startUtc.getTime() + 3000),
        },
      ]);

      const precisionResult = await getDailyLeaderboard(fixedNow);
      assert.deepStrictEqual(
        precisionResult.data.map((r) => ({
          rank: r.rank,
          name: r.name,
          totalDistanceKm: r.totalDistanceKm,
          runsCount: r.runsCount,
        })),
        [
          { rank: 1, name: 'Bravo Runner', totalDistanceKm: 5.12, runsCount: 2 },
          { rank: 2, name: 'Alpha Runner', totalDistanceKm: 5.12, runsCount: 1 },
        ]
      );
    });

    await check('6. HTTP GET /api/leaderboard/today responds with contract fields without breaking /api/territories/leaderboard', async () => {
      server = app.listen(0);
      await new Promise<void>((resolve) => server!.once('listening', resolve));
      const addr = server.address() as { port: number };
      const baseUrl = `http://127.0.0.1:${addr.port}`;

      const todayRes = await fetch(`${baseUrl}/api/leaderboard/today`);
      assert.strictEqual(todayRes.status, 200);
      const todayJson: any = await todayRes.json();
      assert.strictEqual(todayJson.success, true);
      assert.strictEqual(todayJson.timeframe, 'today');
      assert.strictEqual(todayJson.timezone, 'Asia/Kolkata');
      assert.match(todayJson.dateKey, /^\d{4}-\d{2}-\d{2}$/);
      assert(typeof todayJson.windowStartUtc === 'string');
      assert(typeof todayJson.windowEndUtc === 'string');
      assert(Array.isArray(todayJson.data));

      const terrRes = await fetch(`${baseUrl}/api/territories/leaderboard?page=1&limit=100`);
      assert.strictEqual(terrRes.status, 200);
      const terrJson: any = await terrRes.json();
      assert.strictEqual(terrJson.success, true);
      assert(Array.isArray(terrJson.data));

      const globalRes = await fetch(`${baseUrl}/api/leaderboard?timeframe=allTime`);
      assert.strictEqual(globalRes.status, 200);
      const globalJson: any = await globalRes.json();
      assert.strictEqual(globalJson.success, true);
      assert.strictEqual(globalJson.timeframe, 'allTime');
      assert(Array.isArray(globalJson.data));

      const weeklyRes = await fetch(`${baseUrl}/api/leaderboard?timeframe=weekly`);
      assert.strictEqual(weeklyRes.status, 200);
      const weeklyJson: any = await weeklyRes.json();
      assert.strictEqual(weeklyJson.success, true);
      assert.strictEqual(weeklyJson.timeframe, 'weekly');
      assert(Array.isArray(weeklyJson.data));
    });

    console.log(`\nALL DAILY LEADERBOARD BACKEND TESTS PASSED (${passed}/${passed})!`);
  } finally {
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
    }
    await mongoose.disconnect().catch(() => {});
    if (mongod) {
      await mongod.stop().catch(() => {});
    }
  }
}

runTests().catch((err) => {
  console.error('❌ Daily leaderboard test failure:', err);
  process.exit(1);
});
