export type ApiCacheNamespace =
  | 'auth'
  | 'activities'
  | 'territories'
  | 'territoryLeaderboard'
  | 'players'
  | 'leaderboard'
  | 'dailyLeaderboard'
  | 'events'
  | 'points'
  | 'streak'
  | 'notifications'
  | 'admin';

export const API_CACHE_TTLS_MS = {
  activitiesSummary: 20_000,
  activitiesList: 20_000,
  territories: 30_000,
  myTerritories: 25_000,
  territoryLeaderboard: 45_000,
  players: 30_000,
  leaderboard: 45_000,
  dailyLeaderboard: 30_000,
  events: 30_000,
  points: 20_000,
  streak: 30_000,
  notifications: 15_000,
} as const;

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
  namespace: ApiCacheNamespace;
  scopeKey: string;
}

interface InFlightEntry<T> {
  promise: Promise<T>;
  globalGeneration: number;
  namespaceVersion: number;
  namespace: ApiCacheNamespace;
  scopeKey: string;
}

export interface FetchCachedOptions {
  namespace: ApiCacheNamespace;
  key: string;
  ttlMs: number;
  scopeKey?: string;
  forceRefresh?: boolean;
}

const MAX_CACHE_ENTRIES = 128;

/**
 * Lightweight, dependency-free in-memory GET cache with:
 * - Short endpoint-specific TTLs
 * - In-flight request deduplication
 * - User/session isolation via `scopeKey`
 * - Generation counters so older in-flight responses can NEVER repopulate cache
 *   after logout, account switch, or mutation invalidation
 * - Never caches rejected/failed requests
 */
export class ApiResponseCache {
  private entries = new Map<string, CacheEntry<any>>();
  private inFlight = new Map<string, InFlightEntry<any>>();
  private namespaceVersions = new Map<ApiCacheNamespace, number>();
  private keyVersions = new Map<string, number>();
  private globalGeneration = 0;

  private now: () => number;

  constructor(now: () => number = () => Date.now()) {
    this.now = now;
  }

  private getNamespaceVersion(namespace: ApiCacheNamespace): number {
    return this.namespaceVersions.get(namespace) ?? 0;
  }

  private getKeyVersion(fullKey: string): number {
    return this.keyVersions.get(fullKey) ?? 0;
  }

  private setEntry<T>(
    fullKey: string,
    value: T,
    ttlMs: number,
    namespace: ApiCacheNamespace,
    scopeKey: string
  ): void {
    if (ttlMs <= 0) return;
    if (this.entries.has(fullKey)) {
      this.entries.delete(fullKey);
    } else if (this.entries.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey !== undefined) {
        this.entries.delete(oldestKey);
      }
    }
    this.entries.set(fullKey, {
      value,
      expiresAt: this.now() + ttlMs,
      namespace,
      scopeKey,
    });
  }

  public makeKey(scopeKey: string, key: string): string {
    return `${scopeKey}::${key}`;
  }

  /**
   * Synchronously reads a cached value if present.
   * By default returns only unexpired entries; pass `allowStale: true` for SWR UI rendering.
   */
  public peek<T>(
    key: string,
    scopeKey = 'public',
    options?: { allowStale?: boolean }
  ): { value: T; isFresh: boolean } | null {
    const fullKey = this.makeKey(scopeKey, key);
    const entry = this.entries.get(fullKey);
    if (!entry) return null;
    const isFresh = this.now() < entry.expiresAt;
    if (!isFresh && !options?.allowStale) {
      return null;
    }
    return { value: entry.value as T, isFresh };
  }

  /**
   * Returns fresh cached data, joins an identical in-flight request, or executes `fetcher`.
   * Rejected requests are never cached.
   */
  public async getOrFetch<T>(
    options: FetchCachedOptions,
    fetcher: () => Promise<T>
  ): Promise<T> {
    const scopeKey = options.scopeKey ?? 'public';
    const fullKey = this.makeKey(scopeKey, options.key);

    if (options.forceRefresh) {
      this.entries.delete(fullKey);
      this.inFlight.delete(fullKey);
      this.keyVersions.set(fullKey, this.getKeyVersion(fullKey) + 1);
    } else {
      const cached = this.entries.get(fullKey);
      if (cached && this.now() < cached.expiresAt) {
        return cached.value as T;
      }

      const pending = this.inFlight.get(fullKey);
      if (pending) {
        return pending.promise as Promise<T>;
      }
    }

    const capturedGlobalGen = this.globalGeneration;
    const capturedNamespaceVersion = this.getNamespaceVersion(options.namespace);
    const capturedKeyVersion = this.getKeyVersion(fullKey);

    let requestPromise!: Promise<T>;
    requestPromise = (async (): Promise<T> => {
      try {
        const result = await fetcher();
        if (
          this.globalGeneration === capturedGlobalGen &&
          this.getNamespaceVersion(options.namespace) === capturedNamespaceVersion &&
          this.getKeyVersion(fullKey) === capturedKeyVersion
        ) {
          this.setEntry(fullKey, result, options.ttlMs, options.namespace, scopeKey);
        }
        return result;
      } finally {
        const current = this.inFlight.get(fullKey);
        if (current && current.promise === requestPromise) {
          this.inFlight.delete(fullKey);
        }
      }
    })();

    this.inFlight.set(fullKey, {
      promise: requestPromise,
      globalGeneration: capturedGlobalGen,
      namespaceVersion: capturedNamespaceVersion,
      namespace: options.namespace,
      scopeKey,
    });

    return requestPromise;
  }

  /**
   * Invalidates one or more logical namespaces (e.g. after a mutation).
   * Bumps each namespace's version so any older in-flight GET cannot repopulate cache.
   */
  public invalidateNamespaces(namespaces: ApiCacheNamespace[]): void {
    const nsSet = new Set(namespaces);
    for (const ns of nsSet) {
      this.namespaceVersions.set(ns, this.getNamespaceVersion(ns) + 1);
    }
    for (const [key, entry] of this.entries.entries()) {
      if (nsSet.has(entry.namespace)) {
        this.entries.delete(key);
      }
    }
    for (const [key, entry] of this.inFlight.entries()) {
      if (nsSet.has(entry.namespace)) {
        this.inFlight.delete(key);
      }
    }
  }

  /**
   * Clears every cached entry and in-flight tracking pointer (call on logout / account switch).
   */
  public clearAll(): void {
    this.globalGeneration += 1;
    this.entries.clear();
    this.inFlight.clear();
    this.keyVersions.clear();
  }

  /**
   * Diagnostics helper for tests.
   */
  public getStats(): { entries: number; inFlight: number; globalGeneration: number } {
    return {
      entries: this.entries.size,
      inFlight: this.inFlight.size,
      globalGeneration: this.globalGeneration,
    };
  }
}

/**
 * Produces a deterministic in-memory session isolation key for a bearer token.
 * Never logs or persists the token itself.
 */
export function buildAuthScopeKey(token?: string | null): string {
  const normalized = token?.trim();
  if (!normalized) return 'public';
  // FNV-1a 32-bit hash combined with length to avoid storing raw JWT strings as map keys
  let hash = 2166136261;
  for (let i = 0; i < normalized.length; i++) {
    hash ^= normalized.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `auth_${normalized.length}_${(hash >>> 0).toString(36)}`;
}

export const sharedApiCache = new ApiResponseCache();
