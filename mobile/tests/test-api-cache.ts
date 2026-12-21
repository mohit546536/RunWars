declare const require: any;
declare const __dirname: string;
declare const process: any;

const assert = require('assert');
const fs = require('fs');
const path = require('path');
import {
  API_CACHE_TTLS_MS,
  ApiResponseCache,
  buildAuthScopeKey,
} from '../src/services/apiCache';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: any) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function runTests() {
  let passed = 0;
  const test = async (name: string, fn: () => Promise<void> | void) => {
    await fn();
    passed += 1;
    console.log(`✅ [PASS] ${name}`);
  };

  await test('1. Cache returns fresh hits within TTL and refetches after TTL expiry', async () => {
    let now = 1_000_000;
    const cache = new ApiResponseCache(() => now);
    let calls = 0;
    const fetcher = async () => {
      calls += 1;
      return { value: calls };
    };

    const opts = {
      namespace: 'territories' as const,
      key: 'GET:/api/territories',
      ttlMs: API_CACHE_TTLS_MS.territories,
      scopeKey: 'public',
    };

    const r1 = await cache.getOrFetch(opts, fetcher);
    assert.deepStrictEqual(r1, { value: 1 });
    assert.strictEqual(calls, 1);

    now += API_CACHE_TTLS_MS.territories - 1;
    const r2 = await cache.getOrFetch(opts, fetcher);
    assert.deepStrictEqual(r2, { value: 1 });
    assert.strictEqual(calls, 1);

    now += 2;
    assert.strictEqual(cache.peek(opts.key, opts.scopeKey), null);
    assert.deepStrictEqual(cache.peek(opts.key, opts.scopeKey, { allowStale: true }), {
      value: { value: 1 },
      isFresh: false,
    });

    const r3 = await cache.getOrFetch(opts, fetcher);
    assert.deepStrictEqual(r3, { value: 2 });
    assert.strictEqual(calls, 2);
  });

  await test('2. Deduplicates identical concurrent in-flight GET requests', async () => {
    const cache = new ApiResponseCache();
    const d = deferred<string>();
    let calls = 0;
    const fetcher = () => {
      calls += 1;
      return d.promise;
    };

    const opts = {
      namespace: 'leaderboard' as const,
      key: 'GET:/api/leaderboard?timeframe=allTime',
      ttlMs: API_CACHE_TTLS_MS.leaderboard,
      scopeKey: 'public',
    };

    const p = Promise.all([
      cache.getOrFetch(opts, fetcher),
      cache.getOrFetch(opts, fetcher),
      cache.getOrFetch(opts, fetcher),
      cache.getOrFetch(opts, fetcher),
      cache.getOrFetch(opts, fetcher),
    ]);

    assert.strictEqual(calls, 1);
    d.resolve('ranking-v1');
    const results = await p;
    assert.deepStrictEqual(results, [
      'ranking-v1',
      'ranking-v1',
      'ranking-v1',
      'ranking-v1',
      'ranking-v1',
    ]);
    assert.strictEqual(cache.getStats().inFlight, 0);
  });

  await test('3. Failed/rejected requests are never cached and retry calls network', async () => {
    const cache = new ApiResponseCache();
    let calls = 0;
    const opts = {
      namespace: 'streak' as const,
      key: 'GET:/api/streak',
      ttlMs: API_CACHE_TTLS_MS.streak,
      scopeKey: buildAuthScopeKey('token_user_a'),
    };

    await assert.rejects(
      () =>
        cache.getOrFetch(opts, async () => {
          calls += 1;
          throw new Error('Network offline');
        }),
      /Network offline/
    );
    assert.strictEqual(calls, 1);
    assert.strictEqual(cache.peek(opts.key, opts.scopeKey, { allowStale: true }), null);
    assert.strictEqual(cache.getStats().inFlight, 0);

    const retry = await cache.getOrFetch(opts, async () => {
      calls += 1;
      return { currentStreak: 5 };
    });
    assert.deepStrictEqual(retry, { currentStreak: 5 });
    assert.strictEqual(calls, 2);
  });

  await test('4. Mutation invalidation drops cached entries and blocks older in-flight responses', async () => {
    const cache = new ApiResponseCache();
    const slowOldReq = deferred<string>();
    const scope = buildAuthScopeKey('token_runner_1');
    const opts = {
      namespace: 'activities' as const,
      key: 'GET:/api/activities/summary',
      ttlMs: API_CACHE_TTLS_MS.activitiesSummary,
      scopeKey: scope,
    };

    const oldPromise = cache.getOrFetch(opts, () => slowOldReq.promise);
    // Simulate run finish/delete mutation invalidating `activities` while old GET is still in flight
    cache.invalidateNamespaces(['activities']);

    slowOldReq.resolve('stale-pre-run-summary');
    await oldPromise;

    assert.strictEqual(
      cache.peek(opts.key, scope, { allowStale: true }),
      null,
      'Pre-invalidation in-flight response must NEVER repopulate cache'
    );

    const fresh = await cache.getOrFetch(opts, async () => 'fresh-post-run-summary');
    assert.strictEqual(fresh, 'fresh-post-run-summary');
  });

  await test('5. Logout/account switch isolates users and blocks pre-logout in-flight responses', async () => {
    const cache = new ApiResponseCache();
    const scopeA = buildAuthScopeKey('jwt_user_alpha_secret');
    const scopeB = buildAuthScopeKey('jwt_user_beta_secret');
    assert.notStrictEqual(scopeA, scopeB);
    assert(!scopeA.includes('jwt_user_alpha_secret'), 'Scope key must not embed raw JWT string');

    await cache.getOrFetch(
      {
        namespace: 'notifications',
        key: 'GET:/api/notifications',
        ttlMs: API_CACHE_TTLS_MS.notifications,
        scopeKey: scopeA,
      },
      async () => ({ unreadCount: 7 })
    );

    // User B must never see User A's cached data even before clearAll
    assert.strictEqual(cache.peek('GET:/api/notifications', scopeB, { allowStale: true }), null);

    // Start in-flight request for User A, then logout (`clearAll`)
    const oldReqA = deferred<{ unreadCount: number }>();
    const inflightA = cache.getOrFetch(
      {
        namespace: 'streak',
        key: 'GET:/api/streak',
        ttlMs: API_CACHE_TTLS_MS.streak,
        scopeKey: scopeA,
      },
      () => oldReqA.promise
    );

    cache.clearAll();
    assert.strictEqual(cache.peek('GET:/api/notifications', scopeA, { allowStale: true }), null);

    oldReqA.resolve({ unreadCount: 99 });
    await inflightA;
    assert.strictEqual(
      cache.peek('GET:/api/streak', scopeA, { allowStale: true }),
      null,
      'Pre-logout in-flight response must NEVER repopulate cache after clearAll'
    );
  });

  await test('6. forceRefresh on one key does not clobber a concurrent sibling key in the same namespace', async () => {
    const cache = new ApiResponseCache();
    const d1 = deferred<string>();
    const d2 = deferred<string>();
    const scope = buildAuthScopeKey('tok_parallel');

    const p1 = cache.getOrFetch(
      { namespace: 'territories', key: 'GET:/api/territories', ttlMs: 30_000, scopeKey: scope, forceRefresh: true },
      () => d1.promise
    );
    const p2 = cache.getOrFetch(
      { namespace: 'territories', key: 'GET:/api/territories/my', ttlMs: 25_000, scopeKey: scope, forceRefresh: true },
      () => d2.promise
    );

    d1.resolve('world-fresh');
    d2.resolve('mine-fresh');
    await Promise.all([p1, p2]);

    assert.strictEqual(cache.peek('GET:/api/territories', scope)?.value, 'world-fresh');
    assert.strictEqual(cache.peek('GET:/api/territories/my', scope)?.value, 'mine-fresh');
  });

  await test('7. TTL values stay within the 15-60s range', () => {
    for (const [name, ttl] of Object.entries(API_CACHE_TTLS_MS)) {
      assert(ttl >= 15_000 && ttl <= 60_000, `TTL for ${name} (${ttl}ms) must be within 15-60s`);
    }
  });

  await test('8. Screen wiring invariants: Home 6 requests, Territory no activity paging, Leaderboard SWR', () => {
    const root = path.resolve(__dirname, '..');
    const home = fs.readFileSync(path.join(root, 'src/screens/home/HomeScreen.tsx'), 'utf8');
    const territory = fs.readFileSync(path.join(root, 'src/screens/territory/TerritoryScreen.tsx'), 'utf8');
    const leaderboard = fs.readFileSync(path.join(root, 'src/screens/leaderboard/LeaderboardScreen.tsx'), 'utf8');
    const authCtx = fs.readFileSync(path.join(root, 'src/context/AuthContext.tsx'), 'utf8');
    const apiSrc = fs.readFileSync(path.join(root, 'src/services/api.ts'), 'utf8');
    const hist = fs.readFileSync(path.join(root, 'src/screens/activity/ActivityHistoryScreen.tsx'), 'utf8');

    // Home: single focus-driven fetch, unused points skipped, finishTrigger guarded
    assert(home.includes('includePoints: false'), 'HomeScreen must disable unused points fetch');
    assert(home.includes('autoFetch: false'), 'HomeScreen must disable duplicate gamification mount fetch');
    assert(home.includes('lastFinishTriggerRef'), 'HomeScreen must guard finishTrigger refresh');
    assert(!/useEffect\(\(\) => \{\s*loadData\(\);/.test(home), 'HomeScreen must not duplicate loadData in useEffect + useFocusEffect');

    // Territory: no fetchAllUserActivities or getActivities downloads
    assert(!territory.includes('fetchAllUserActivities'), 'TerritoryScreen must not define fetchAllUserActivities');
    assert(!territory.includes('activitiesApi.getActivities'), 'TerritoryScreen must not download paginated activity histories');
    assert(territory.includes('showFullLoading'), 'TerritoryScreen must avoid full-screen loading when data exists');
    assert(territory.includes('peekCachedTerritories'), 'TerritoryScreen must seed initial state from shared cache');

    // Leaderboard: SWR caching across tab switches
    assert(leaderboard.includes('peekCachedLeaderboard'), 'LeaderboardScreen must seed from shared cache');
    assert(leaderboard.includes('loadedTabs'), 'LeaderboardScreen must track loaded state per tab');
    assert(leaderboard.includes('useFocusEffect'), 'LeaderboardScreen must refresh on focus via TTL cache');

    // AuthContext clears cache on logout and account change
    assert(authCtx.includes('clearApiCache()'), 'AuthContext must clear API cache on logout/session switch');

    // Mutations invalidate cache namespaces
    assert(apiSrc.includes("sharedApiCache.invalidateNamespaces(['events', 'notifications'])"));
    assert(apiSrc.includes("sharedApiCache.invalidateNamespaces(['notifications'])"));
    assert(apiSrc.includes("sharedApiCache.invalidateNamespaces(['points', 'notifications'])"));

    // ActivityHistory retains GPS Route badge (no silent regression)
    assert(hist.includes('GPS Route'), 'ActivityHistoryScreen GPS Route badge must be preserved');
  });

  await test('9. Phase 2 audit fixes regression invariants (Home, Territory, Notifications, Admin)', () => {
    const root = path.resolve(__dirname, '..');
    const home = fs.readFileSync(path.join(root, 'src/screens/home/HomeScreen.tsx'), 'utf8');
    const territory = fs.readFileSync(path.join(root, 'src/screens/territory/TerritoryScreen.tsx'), 'utf8');
    const apiSrc = fs.readFileSync(path.join(root, 'src/services/api.ts'), 'utf8');

    // FIX 1: Home single focus-driven finishTrigger refresh (no duplicate useEffect + useFocusEffect)
    assert(!/useEffect\(\(\) => \{\s*if \(finishTrigger > 0/.test(home), 'HomeScreen must not trigger finishTrigger in a separate useEffect');
    assert(home.includes('[loadData, finishTrigger]'), 'HomeScreen useFocusEffect must coordinate finishTrigger refreshes');
    assert(home.includes('loadData(true);'), 'HomeScreen must preserve forced refresh on run mutation');

    // FIX 2: Home preserves previously loaded cards on refresh failure
    assert(!home.includes('setLiveChallenge(null);'), 'HomeScreen must not wipe liveChallenge on failed refresh');
    assert(!home.includes('setTerritorySummary(null);'), 'HomeScreen must not wipe territorySummary on failed refresh');
    assert(!home.includes('setWorldTerritories([]);'), 'HomeScreen must not wipe worldTerritories on failed refresh');
    assert(home.includes('setTerritoryError(true);'), 'HomeScreen must still record territoryError on failure');

    // FIX 3: Territory empty successful response marks loaded without render-time ref mutations
    assert(!territory.includes('hasLoadedDataRef.current = list.length > 0'), 'TerritoryScreen must mark empty successful responses as loaded');
    assert(territory.includes('hasLoadedDataRef.current = true;'), 'TerritoryScreen must set hasLoadedDataRef on fulfilled worldRes');
    assert(territory.includes('useState(() => !initialCachedWorld)'), 'TerritoryScreen must treat cached empty array as already loaded');
    assert(!/if \(territories\.length > 0\) \{\s*hasLoadedDataRef\.current = true;/.test(territory), 'TerritoryScreen must not mutate hasLoadedDataRef during render');

    // FIX 4: Territory validates finite totalDistanceKm and runsCount from playersRes
    assert(territory.includes('Number.isFinite(myPlayer.totalDistanceKm)'), 'TerritoryScreen must guard totalDistanceKm with Number.isFinite');
    assert(territory.includes('Number.isFinite(myPlayer.runsCount)'), 'TerritoryScreen must guard runsCount with Number.isFinite');

    // FIX 5: Territory seeds topRankedUserId and preserves array reference on unchanged silent refresh
    assert(territory.includes('initialCachedLeaderboard'), 'TerritoryScreen must seed topRankedUserId from cached leaderboard');
    assert(territory.includes('areEnrichedTerritoriesEquivalent'), 'TerritoryScreen must preserve territories reference on unchanged refresh');

    // FIX 6: adminApi.endEvent intentionally does not invalidate points (finalizeEndedEvent awards no points)
    const endEventBlock = apiSrc.slice(apiSrc.indexOf('async endEvent('), apiSrc.indexOf('async cancelEvent('));
    assert(
      endEventBlock.includes("sharedApiCache.invalidateNamespaces(['events', 'notifications'])"),
      'adminApi.endEvent must keep invalidating events and notifications after success'
    );

    // FIX 7: Notifications pending-read overlay prevents stale unread badge while markRead is in flight
    assert(apiSrc.includes('applyPendingNotificationReads(response, scopeKey)'), 'getNotifications must apply in-flight pending reads');
    assert(apiSrc.includes('pendingNotificationReads.clear();'), 'clearApiCache must clear pending notification reads on logout/switch');
    assert(apiSrc.includes('generationAtStart'), 'markRead must guard cleanup/invalidation against logout generation change');
  });

  await test('10. Leaderboard Today vs Territory cache isolation, expiry, and tab-to-data mapping', async () => {
    let now = 2_000_000;
    const cache = new ApiResponseCache(() => now);
    const todayKey = 'GET:/api/leaderboard/today';
    const territoryKey = 'GET:/api/territories/leaderboard';
    let todayCalls = 0;
    let territoryCalls = 0;

    const todayV1 = [{ rank: 1, userId: 'u1', name: 'Runner One', totalDistanceKm: 3.03, runsCount: 2 }];
    const territoryV1 = [{ rank: 1, userId: 'u1', name: 'Runner One', areaKm2: 1.239291, territoriesCount: 1 }];
    const todayV2 = [{ rank: 1, userId: 'u2', name: 'Runner Two', totalDistanceKm: 5.5, runsCount: 2 }];
    const territoryV2 = [{ rank: 1, userId: 'u3', name: 'Runner Three', areaKm2: 2.1, territoriesCount: 1 }];

    // Warm Today then Territory; keys/namespaces must remain strictly isolated
    const d1 = await cache.getOrFetch(
      { namespace: 'dailyLeaderboard', key: todayKey, ttlMs: API_CACHE_TTLS_MS.dailyLeaderboard, scopeKey: 'public' },
      async () => {
        todayCalls += 1;
        return todayV1;
      }
    );
    const t1 = await cache.getOrFetch(
      {
        namespace: 'territoryLeaderboard',
        key: territoryKey,
        ttlMs: API_CACHE_TTLS_MS.territoryLeaderboard,
        scopeKey: 'public',
      },
      async () => {
        territoryCalls += 1;
        return territoryV1;
      }
    );
    assert.deepStrictEqual(d1, todayV1);
    assert.deepStrictEqual(t1, territoryV1);
    assert.deepStrictEqual(cache.peek(todayKey, 'public')?.value, todayV1);
    assert.deepStrictEqual(cache.peek(territoryKey, 'public')?.value, territoryV1);
    assert.strictEqual(todayCalls, 1);
    assert.strictEqual(territoryCalls, 1);

    // Rapid warm switches hit respective caches without cross-contamination
    assert.deepStrictEqual(
      await cache.getOrFetch(
        { namespace: 'territoryLeaderboard', key: territoryKey, ttlMs: API_CACHE_TTLS_MS.territoryLeaderboard, scopeKey: 'public' },
        async () => {
          territoryCalls += 1;
          return territoryV2;
        }
      ),
      territoryV1
    );
    assert.deepStrictEqual(
      await cache.getOrFetch(
        { namespace: 'dailyLeaderboard', key: todayKey, ttlMs: API_CACHE_TTLS_MS.dailyLeaderboard, scopeKey: 'public' },
        async () => {
          todayCalls += 1;
          return todayV2;
        }
      ),
      todayV1
    );
    assert.strictEqual(todayCalls, 1);
    assert.strictEqual(territoryCalls, 1);

    // After Today TTL expires (30s) while Territory (45s) is still fresh, only Today refetches
    now += API_CACHE_TTLS_MS.dailyLeaderboard + 1;
    assert.strictEqual(cache.peek(todayKey, 'public'), null);
    assert.deepStrictEqual(cache.peek(territoryKey, 'public')?.value, territoryV1);
    assert.deepStrictEqual(
      await cache.getOrFetch(
        { namespace: 'dailyLeaderboard', key: todayKey, ttlMs: API_CACHE_TTLS_MS.dailyLeaderboard, scopeKey: 'public' },
        async () => {
          todayCalls += 1;
          return todayV2;
        }
      ),
      todayV2
    );
    assert.deepStrictEqual(cache.peek(territoryKey, 'public')?.value, territoryV1);

    // After Territory TTL also expires, Territory refetches independently
    now += API_CACHE_TTLS_MS.territoryLeaderboard;
    assert.deepStrictEqual(
      await cache.getOrFetch(
        { namespace: 'territoryLeaderboard', key: territoryKey, ttlMs: API_CACHE_TTLS_MS.territoryLeaderboard, scopeKey: 'public' },
        async () => {
          territoryCalls += 1;
          return territoryV2;
        }
      ),
      territoryV2
    );
    assert.strictEqual(todayCalls, 2);
    assert.strictEqual(territoryCalls, 2);

    // Verify invalidating dailyLeaderboard (run save/delete) never wipes territoryLeaderboard
    cache.invalidateNamespaces(['dailyLeaderboard']);
    assert.strictEqual(cache.peek(todayKey, 'public', { allowStale: true }), null);
    assert.deepStrictEqual(cache.peek(territoryKey, 'public', { allowStale: true })?.value, territoryV2);

    // Verify LeaderboardScreen exposes ONLY Today | Territory and maps APIs, data, subtitles & empty state cleanly
    const root = path.resolve(__dirname, '..');
    const lb = fs.readFileSync(path.join(root, 'src/screens/leaderboard/LeaderboardScreen.tsx'), 'utf8');
    assert(lb.includes("type LeaderboardTab = 'today' | 'territory';"), 'LeaderboardTab must only include today and territory');
    assert(!lb.includes("label: 'Global'"), 'Global tab label must be removed');
    assert(lb.includes("label: 'Today'"), 'Today tab label must be present');
    assert(lb.includes("label: 'Territory'"), 'Territory tab label must be present');
    assert(lb.includes("tabToLoad === 'territory'"), 'LeaderboardScreen must branch fetch by tab');
    assert(lb.includes('territoryApi.getLeaderboard(readOpts)'), 'Territory tab must fetch territory leaderboard API');
    assert(lb.includes('leaderboardApi.getTodayLeaderboard(readOpts)'), 'Today tab must fetch daily leaderboard API');
    assert(
      lb.includes("const activeList = activeTab === 'territory' ? normalizedTerritoryRunners : todayRunners;"),
      'activeList must map Territory to normalizedTerritoryRunners and Today to todayRunners'
    );
    assert(
      lb.includes("Today's Distance Rankings (IST)") && lb.includes("'Territory Area Rankings'"),
      'Header subtitle must reflect Today (IST) vs Territory'
    );
    assert(lb.includes("'No Runs Completed Today'"), 'Today tab must show a clear empty state when no runs exist today');
    assert(
      lb.includes('key={`${activeTab}-${item.userId || idx}`}'),
      'Leaderboard rows must be keyed per activeTab to avoid reusing native rows across tabs'
    );
    assert(
      lb.includes('const isCurrentTabLoading ='),
      'LeaderboardScreen must derive loading per tab to avoid empty-state flashes when switching tabs'
    );
    assert(
      lb.includes("accessibilityRole=\"tab\"") &&
        lb.includes("accessibilityLabel: 'Today distance leaderboard'") &&
        lb.includes("accessibilityLabel: 'Territory area leaderboard'"),
      'Leaderboard tab buttons must expose tab accessibility roles and labels'
    );

    // Verify API cache keys, namespaces, and run-mutation invalidations stay distinct in api.ts
    const apiSrc = fs.readFileSync(path.join(root, 'src/services/api.ts'), 'utf8');
    assert(apiSrc.includes("'GET:/api/leaderboard/today'"), 'Today cache key must target /api/leaderboard/today');
    assert(apiSrc.includes("'GET:/api/territories/leaderboard'"), 'Territory cache key must be distinct');
    assert(apiSrc.includes("namespace: 'dailyLeaderboard'"), 'Today cache must use dailyLeaderboard namespace');
    assert(apiSrc.includes("namespace: 'territoryLeaderboard'"), 'Territory cache must use territoryLeaderboard namespace');
    assert(apiSrc.includes("'dailyLeaderboard',"), 'Activity save/delete must invalidate dailyLeaderboard');
  });

  console.log(`\nALL API CACHE & PHASE 2 OPTIMIZATION TESTS PASSED (${passed}/${passed})!`);
}

runTests().catch((err) => {
  console.error('❌ Test failure:', err);
  process.exit(1);
});
