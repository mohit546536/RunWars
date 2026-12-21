import {
  INDIA_EVENTS_CACHE_KEY,
  INDIA_EVENTS_CACHE_TTL_MS,
  INDIA_EVENTS_CATALOG_URL,
  IndiaEventsStorageAdapter,
  deduplicateIndiaEvents,
  fetchIndiaEventsCatalog,
  filterAndGroupIndiaEvents,
  getSavedIndiaEventsStorageKey,
  getSelectedIndiaCity,
  isIndiaEventCancelled,
  isIndiaEventExpired,
  isIndiaEventsCacheStale,
  listSavedIndiaEventIds,
  parseIndiaEventsCatalog,
  readCachedIndiaEvents,
  setSelectedIndiaCity,
  toggleSavedIndiaEvent,
  validateHttpsUrl,
  validateIndiaEvent,
} from '../src/services/indiaEventsService';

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
  }
);

function createMemoryStorage(): IndiaEventsStorageAdapter & { raw: Map<string, string> } {
  const raw = new Map<string, string>();
  return {
    raw,
    async getItem(key: string) {
      return raw.has(key) ? raw.get(key)! : null;
    },
    async setItem(key: string, value: string) {
      raw.set(key, value);
    },
    async removeItem(key: string) {
      raw.delete(key);
    },
  };
}

function makeFixture(overrides: Record<string, unknown> = {}) {
  return {
    id: 'evt-1',
    name: 'Test Marathon 2027',
    category: 'Marathon',
    description: 'Unit test fixture event.',
    date: '2027-01-17',
    city: 'Mumbai',
    state: 'Maharashtra',
    venue: 'Test Ground',
    distance: '21.1K, 42.2K',
    registrationFee: 1500,
    registrationStatus: 'open',
    organizer: 'Test Organizer',
    sourceName: 'Official Site',
    sourceUrl: 'https://example.org/event',
    registrationUrl: 'https://example.org/register',
    imageUrl: 'https://example.org/banner.jpg',
    lastVerifiedAt: '2026-12-15T10:00:00+05:30',
    featured: true,
    trending: true,
    isVirtual: false,
    ...overrides,
  };
}

async function main() {
  console.log('--- RUNWARS INDIA EVENTS DISCOVERY TESTS ---');
  let passed = 0;

  async function check(name: string, fn: () => Promise<void> | void) {
    await fn();
    passed += 1;
    console.log(`✅ [PASS] ${name}`);
  }

  await check('1. Uses exact GitHub Pages catalog URL constant', () => {
    assert.strictEqual(
      INDIA_EVENTS_CATALOG_URL,
      'https://mohit546536.github.io/RunWars-India-Events/events.json'
    );
  });

  await check('2. Rejects unsafe/invalid URLs and allows clean HTTPS URLs only', () => {
    assert(validateHttpsUrl('https://example.org/register') !== null);
    assert.strictEqual(validateHttpsUrl('http://example.org/register'), null);
    assert.strictEqual(validateHttpsUrl('javascript:alert(1)'), null);
    assert.strictEqual(validateHttpsUrl('file:///etc/passwd'), null);
    assert.strictEqual(validateHttpsUrl('intent://scan/#Intent;end'), null);
    assert.strictEqual(validateHttpsUrl('data:text/html,<h1>hi</h1>'), null);
    assert.strictEqual(validateHttpsUrl('https://user:pass@example.org/x'), null);
    assert.strictEqual(validateHttpsUrl(''), null);
  });

  await check('3. Validates events, strips unsafe imageUrl, and drops malformed records', () => {
    assert.strictEqual(validateIndiaEvent(null), null);
    assert.strictEqual(validateIndiaEvent({ id: 'bad' }), null);
    assert.strictEqual(
      validateIndiaEvent(makeFixture({ registrationUrl: 'http://insecure.example.com' })),
      null
    );
    assert.strictEqual(
      validateIndiaEvent(makeFixture({ sourceUrl: 'javascript:void(0)' })),
      null
    );
    assert.strictEqual(validateIndiaEvent(makeFixture({ date: '2027-02-30' })), null);

    const strippedImg = validateIndiaEvent(makeFixture({ imageUrl: 'http://bad.example/img.png' }));
    assert(strippedImg !== null);
    assert.strictEqual(strippedImg!.imageUrl, '');

    const valid = validateIndiaEvent(makeFixture({ registrationFee: 0 }));
    assert(valid !== null);
    assert.strictEqual(valid!.registrationFee, 'Free');
  });

  await check('4. Handles malformed catalog JSON cleanly without fake fallback events', async () => {
    assert.strictEqual(parseIndiaEventsCatalog(null), null);
    assert.strictEqual(parseIndiaEventsCatalog({}), null);
    assert.strictEqual(parseIndiaEventsCatalog({ events: 'nope' }), null);

    const empty = parseIndiaEventsCatalog({ version: '1', updatedAt: '2026-12-15', events: [] });
    assert(empty !== null && empty.events.length === 0);

    const storage = createMemoryStorage();
    let threw = false;
    try {
      await fetchIndiaEventsCatalog({
        storage,
        fetchImpl: (async () => ({
          ok: true,
          status: 200,
          json: async () => {
            throw new SyntaxError('Unexpected token');
          },
        })) as unknown as typeof fetch,
      });
    } catch (err: any) {
      threw = /malformed JSON/i.test(err.message);
    }
    assert(threw, 'Expected malformed JSON error');
  });

  await check('5. Deduplicates events by normalized name, IST date, and city keeping newest verified', () => {
    const older = validateIndiaEvent(
      makeFixture({
        id: 'dup-old',
        name: 'Tata Mumbai Marathon 2027!',
        date: '2027-01-17',
        city: 'mumbai',
        lastVerifiedAt: '2026-12-01T10:00:00+05:30',
        registrationFee: '₹2,000',
      })
    )!;
    const newer = validateIndiaEvent(
      makeFixture({
        id: 'dup-new',
        name: 'tata mumbai marathon 2027',
        date: '2027-01-17T05:30:00+05:30',
        city: 'Mumbai',
        lastVerifiedAt: '2026-12-15T10:00:00+05:30',
        registrationFee: '₹2,500',
      })
    )!;
    const deduped = deduplicateIndiaEvents([older, newer]);
    assert.strictEqual(deduped.length, 1);
    assert.strictEqual(deduped[0].id, 'dup-new');
    assert.strictEqual(deduped[0].registrationFee, '₹2,500');
  });

  await check('6. Detects expired events accurately in Asia/Kolkata timezone and preserves cancelled status', () => {
    // 2026-12-15 23:00 IST == 2026-12-15T17:30:00Z -> date 2026-12-15 is NOT expired yet
    const nowBeforeMidnightIst = Date.parse('2026-12-15T17:30:00Z');
    // 2026-12-16 00:30 IST == 2026-12-15T19:00:00Z -> date 2026-12-15 IS expired
    const nowAfterMidnightIst = Date.parse('2026-12-15T19:00:00Z');

    const todayEvent = validateIndiaEvent(makeFixture({ date: '2026-12-15' }))!;
    assert.strictEqual(isIndiaEventExpired(todayEvent, nowBeforeMidnightIst), false);
    assert.strictEqual(isIndiaEventExpired(todayEvent, nowAfterMidnightIst), true);

    const cancelledEvent = validateIndiaEvent(
      makeFixture({ id: 'cancel-1', date: '2027-02-01', registrationStatus: 'cancelled' })
    )!;
    assert.strictEqual(isIndiaEventCancelled(cancelledEvent), true);

    const grouped = filterAndGroupIndiaEvents(
      [todayEvent, cancelledEvent],
      { searchQuery: '', category: 'all', city: 'all', dateFilter: 'all' },
      [],
      '',
      nowAfterMidnightIst
    );
    assert.strictEqual(grouped.activeEventsCount, 1);
    assert.strictEqual(grouped.allFiltered[0].id, 'cancel-1');
    assert.strictEqual(grouped.featured.length, 0, 'Cancelled event must not appear in Featured');
  });

  await check('7. Recovers cleanly from corrupted AsyncStorage cache and honors 30-min TTL', async () => {
    const storage = createMemoryStorage();
    await storage.setItem(INDIA_EVENTS_CACHE_KEY, '{corrupt-json');
    const recovered = await readCachedIndiaEvents(storage);
    assert.strictEqual(recovered, null);
    assert.strictEqual(storage.raw.has(INDIA_EVENTS_CACHE_KEY), false);

    const now = Date.parse('2026-12-15T12:00:00Z');
    const freshRecord = await fetchIndiaEventsCatalog({
      storage,
      nowMs: now,
      fetchImpl: (async () => ({
        ok: true,
        status: 200,
        json: async () => ({
          version: '1',
          updatedAt: '2026-12-15T10:00:00Z',
          events: [makeFixture()],
        }),
      })) as unknown as typeof fetch,
    });
    assert.strictEqual(isIndiaEventsCacheStale(freshRecord, now + INDIA_EVENTS_CACHE_TTL_MS - 1000), false);
    assert.strictEqual(isIndiaEventsCacheStale(freshRecord, now + INDIA_EVENTS_CACHE_TTL_MS + 1000), true);

    const loadedCache = await readCachedIndiaEvents(storage);
    assert(loadedCache !== null && loadedCache.payload.events.length === 1);
  });

  await check('8. Handles request timeout via AbortController cleanly', async () => {
    const storage = createMemoryStorage();
    let timedOut = false;
    try {
      await fetchIndiaEventsCatalog({
        storage,
        timeoutMs: 25,
        fetchImpl: ((_url: string, init?: RequestInit) =>
          new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => {
              const e = new Error('Aborted');
              e.name = 'AbortError';
              reject(e);
            });
          })) as unknown as typeof fetch,
      });
    } catch (err: any) {
      timedOut = /timed out/i.test(err.message);
    }
    assert(timedOut, 'Expected friendly timeout message');
  });

  await check('9. Isolates saved events & selected city per authenticated user account', async () => {
    const storage = createMemoryStorage();
    assert.strictEqual(getSavedIndiaEventsStorageKey('userA'), '@runwars_india_events_saved_v1:userA');
    assert.strictEqual(getSavedIndiaEventsStorageKey('userB'), '@runwars_india_events_saved_v1:userB');

    await toggleSavedIndiaEvent('userA', 'evt-1', storage);
    await toggleSavedIndiaEvent('userB', 'evt-2', storage);
    await setSelectedIndiaCity('userA', 'Indore', storage);

    const aSaved = await listSavedIndiaEventIds('userA', storage);
    const bSaved = await listSavedIndiaEventIds('userB', storage);
    assert.strictEqual(aSaved.join(','), 'evt-1');
    assert.strictEqual(bSaved.join(','), 'evt-2');
    assert.strictEqual(await getSelectedIndiaCity('userA', storage), 'Indore');
    assert.strictEqual(await getSelectedIndiaCity('userB', storage), '');

    const removedA = await toggleSavedIndiaEvent('userA', 'evt-1', storage);
    assert.strictEqual(removedA.length, 0);
  });

  await check('10. Filters by search/category/city/date and suppresses empty sections', () => {
    const now = Date.parse('2026-12-15T10:00:00+05:30');
    const marathon = validateIndiaEvent(
      makeFixture({ id: 'm1', name: 'Mumbai Marathon', category: 'Marathon', city: 'Mumbai', date: '2026-12-20', featured: true, trending: false })
    )!;
    const cycling = validateIndiaEvent(
      makeFixture({ id: 'c1', name: 'Goa Cycling Classic', category: 'Cycling', city: 'Panaji', date: '2027-01-24', featured: false, trending: true })
    )!;
    const virtualEv = validateIndiaEvent(
      makeFixture({ id: 'v1', name: 'Winter Virtual Run', category: 'Virtual Challenge', city: 'Online', isVirtual: true, date: '2027-01-10', featured: false, trending: false })
    )!;

    const defaultSections = filterAndGroupIndiaEvents(
      [marathon, cycling, virtualEv],
      { searchQuery: '', category: 'all', city: 'all', dateFilter: 'all' },
      ['c1'],
      'Panaji',
      now
    );
    assert.strictEqual(defaultSections.featured.length, 1);
    assert.strictEqual(defaultSections.nearYou.length, 1);
    assert.strictEqual(defaultSections.trending.length, 1);
    assert.strictEqual(defaultSections.marathons.length, 1);
    assert.strictEqual(defaultSections.cyclingTriathlon.length, 1);
    assert.strictEqual(defaultSections.competitions.length, 0);
    assert.strictEqual(defaultSections.virtual.length, 1);
    assert.strictEqual(defaultSections.saved.length, 1);

    const weekOnly = filterAndGroupIndiaEvents(
      [marathon, cycling, virtualEv],
      { searchQuery: 'mumbai', category: 'Marathon', city: 'Mumbai', dateFilter: 'next_7_days' },
      [],
      '',
      now
    );
    assert.strictEqual(weekOnly.allFiltered.length, 1);
    assert.strictEqual(weekOnly.allFiltered[0].id, 'm1');
  });

  console.log(`\nALL ${passed} INDIA EVENTS TESTS PASSED ✅`);
}

main().catch((err) => {
  console.error('❌ INDIA EVENTS TEST FAILED:', err);
  process.exit(1);
});
