import { Platform } from 'react-native';
import { UserGender, VALID_GENDERS } from '../utils/avatars';
import {
  API_CACHE_TTLS_MS,
  ApiCacheNamespace,
  buildAuthScopeKey,
  sharedApiCache,
} from './apiCache';

export { VALID_GENDERS };
export type { UserGender };

export interface CacheReadOptions {
  forceRefresh?: boolean;
}

const pendingNotificationReads = new Map<string, Map<string, number>>();

function addPendingNotificationRead(scopeKey: string, notificationId: string): void {
  let scopeMap = pendingNotificationReads.get(scopeKey);
  if (!scopeMap) {
    scopeMap = new Map<string, number>();
    pendingNotificationReads.set(scopeKey, scopeMap);
  }
  scopeMap.set(notificationId, (scopeMap.get(notificationId) ?? 0) + 1);
}

function removePendingNotificationRead(scopeKey: string, notificationId: string): void {
  const scopeMap = pendingNotificationReads.get(scopeKey);
  if (!scopeMap) return;
  const nextCount = (scopeMap.get(notificationId) ?? 0) - 1;
  if (nextCount <= 0) {
    scopeMap.delete(notificationId);
    if (scopeMap.size === 0) {
      pendingNotificationReads.delete(scopeKey);
    }
  } else {
    scopeMap.set(notificationId, nextCount);
  }
}

function applyPendingNotificationReads(
  response: NotificationsResponse,
  scopeKey: string
): NotificationsResponse {
  const scopeMap = pendingNotificationReads.get(scopeKey);
  if (!scopeMap || scopeMap.size === 0) return response;

  let newlyMarkedRead = 0;
  const notifications = response.notifications.map((n) => {
    if (!n.isRead && scopeMap.has(n.id)) {
      newlyMarkedRead += 1;
      return { ...n, isRead: true };
    }
    return n;
  });

  if (newlyMarkedRead === 0) return response;
  return {
    unreadCount: Math.max(0, response.unreadCount - newlyMarkedRead),
    notifications,
  };
}

export function clearApiCache(): void {
  pendingNotificationReads.clear();
  sharedApiCache.clearAll();
}

export function invalidateApiCacheNamespaces(namespaces: ApiCacheNamespace[]): void {
  sharedApiCache.invalidateNamespaces(namespaces);
}

const DEFAULT_PRODUCTION_API_URL = 'https://runwars-backend-eyco.onrender.com';

const API_URL_PLACEHOLDERS = [
  'your-render-service',
  'your-render-service-name',
  'your_render_url',
  '<your-render-url>',
  'example.onrender.com',
];

const MISSING_PROD_API_ERROR =
  'RunWars API URL is invalid for production. Configure an HTTPS EXPO_PUBLIC_API_URL before building the release APK.';

function normalizeBaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/\/+$/, '');
  return trimmed.replace(/\/api$/i, '');
}

function isPlaceholderUrl(rawUrl: string): boolean {
  const lower = rawUrl.toLowerCase();
  return API_URL_PLACEHOLDERS.some((token) => lower.includes(token));
}

function isLocalDevelopmentUrl(url: string): boolean {
  return /^https?:\/\/(127\.0\.0\.1|localhost|10\.0\.2\.2)(:\d+)?$/i.test(url.trim());
}

function isHttpsUrl(url: string): boolean {
  return /^https:\/\/[^\s/$.?#].[^\s]*$/i.test(url.trim());
}

interface ResolvedApiConfig {
  baseUrl: string;
  isConfigured: boolean;
  configError: string | null;
}

const resolveApiConfig = (): ResolvedApiConfig => {
  const configuredRaw = process.env.EXPO_PUBLIC_API_URL?.trim() || '';
  const isDevRuntime =
    typeof __DEV__ !== 'undefined' ? __DEV__ : process.env.NODE_ENV !== 'production';

  if (isDevRuntime) {
    if (configuredRaw && !isPlaceholderUrl(configuredRaw)) {
      return {
        baseUrl: normalizeBaseUrl(configuredRaw),
        isConfigured: true,
        configError: null,
      };
    }

    if (Platform.OS === 'android') {
      if (process.env.EXPO_PUBLIC_USE_EMULATOR === 'true') {
        return { baseUrl: 'http://10.0.2.2:5000', isConfigured: true, configError: null };
      }
      return { baseUrl: 'http://127.0.0.1:5000', isConfigured: true, configError: null };
    }
    return { baseUrl: 'http://localhost:5000', isConfigured: true, configError: null };
  }

  // Production / release builds must never accidentally target localhost, 127.0.0.1, or cleartext HTTP
  if (configuredRaw && !isPlaceholderUrl(configuredRaw)) {
    const normalized = normalizeBaseUrl(configuredRaw);
    if (isHttpsUrl(normalized)) {
      return {
        baseUrl: normalized,
        isConfigured: true,
        configError: null,
      };
    }
    if (
      process.env.EXPO_PUBLIC_ALLOW_LOCAL_IN_RELEASE === 'true' &&
      isLocalDevelopmentUrl(normalized)
    ) {
      return {
        baseUrl: normalized,
        isConfigured: true,
        configError: null,
      };
    }
    if (isLocalDevelopmentUrl(normalized)) {
      return {
        baseUrl: DEFAULT_PRODUCTION_API_URL,
        isConfigured: true,
        configError: null,
      };
    }
    return {
      baseUrl: '',
      isConfigured: false,
      configError: MISSING_PROD_API_ERROR,
    };
  }

  return {
    baseUrl: DEFAULT_PRODUCTION_API_URL,
    isConfigured: true,
    configError: null,
  };
};

const resolvedApiConfig = resolveApiConfig();

export const BASE_URL = resolvedApiConfig.baseUrl;
export const API_URL = BASE_URL ? `${BASE_URL}/api` : '';
export const IS_API_CONFIGURED = resolvedApiConfig.isConfigured;

function buildApiUrl(path: string): string {
  if (!resolvedApiConfig.isConfigured || !BASE_URL) {
    throw new Error(resolvedApiConfig.configError || MISSING_PROD_API_ERROR);
  }
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${BASE_URL}${normalizedPath}`;
}

async function apiFetch(path: string, init?: RequestInit): Promise<Response> {
  return fetch(buildApiUrl(path), init);
}

export interface UserProfile {
  id: string;
  _id?: string;
  fullName: string;
  username: string;
  email: string;
  age?: number | null;
  gender?: UserGender | string | null;
  profileComplete?: boolean;
  bio?: string;
  avatarUrl?: string;
  role?: 'admin' | 'user';
  privacySettings?: {
    discoveryEnabled: boolean;
    showInLeaderboards: boolean;
  };
  createdAt?: string;
}

export interface ActivityRecord {
  _id: string;
  userId: string;
  title: string;
  distanceKm: number;
  durationSeconds: number;
  calories: number;
  avgPace: string;
  routeCoordinates?: { latitude: number; longitude: number }[];
  completedAt: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface ActivitySummary {
  today: {
    distanceKm: number;
    calories: number;
    durationMinutes: number;
  };
  week: {
    distanceKm: number;
    runsCount: number;
    days: {
      day: string;
      date: string;
      km: number;
      active: boolean;
      isToday: boolean;
    }[];
  };
  allTime: {
    totalKm: number;
    totalRuns: number;
    totalCalories: number;
    avgPace: string;
  };
  recentRun: ActivityRecord | null;
}

export interface LeaderboardRunner {
  rank: number;
  userId: string;
  name: string;
  username: string;
  avatarUrl?: string;
  gender?: UserGender | string | null;
  totalDistanceKm: number;
  runsCount: number;
}

export interface TerritoryRecord {
  _id: string;
  cellId: string;
  ownerId: string;
  ownerName: string;
  ownerUsername: string;
  ownerAvatarUrl?: string;
  ownerGender?: UserGender | string | null;
  ownerRank?: string;
  ownerDistanceKm?: number;
  ownerRunsCount?: number;
  lastQualifyingRunAt?: string | null;
  center: { latitude: number; longitude: number };
  boundary: { latitude: number; longitude: number }[];
  polygons?: { latitude: number; longitude: number }[][];
  geometry?: {
    type: 'MultiPolygon' | 'Polygon';
    coordinates: any;
  };
  areaKm2?: number | null;
  polygonsCount?: number;
  score: number | null;
  defenseCount: number | null;
  capturedAt: string | null;
  // Optional fields for upcoming territory gameplay features
  status?: 'owned' | 'opponent' | 'unclaimed' | 'contested' | 'under_attack' | string;
  lastDefendedAt?: string | null;
  expiresAt?: string | null;
  remainingOwnershipSeconds?: number | null;
  attackStatus?: string | null;
  atRisk?: boolean;
  isHexagon?: boolean;
}

export interface MyTerritoriesSummary {
  count: number | null;
  dominanceScore: number | null;
  totalAreaKm2?: number | null;
  atRiskCount: number | null;
  data: TerritoryRecord[];
}

export interface TerritoryLeaderboardRunner {
  rank: number;
  userId: string;
  name: string;
  username: string;
  avatarUrl?: string;
  gender?: UserGender | string | null;
  territoriesCount: number;
  areaKm2?: number | null;
  dominanceScore: number;
  totalDefenses: number;
}

export interface RegisteredPlayerRecord {
  userId: string;
  name: string;
  username: string;
  avatarUrl?: string;
  gender?: UserGender | string | null;
  isVerified: boolean;
  isCurrentUser: boolean;
  totalDistanceKm: number;
  runsCount: number;
  lastRunAt: string | null;
  territoriesCount: number;
  dominanceScore: number;
  territoryAreaKm2: number | null;
  rank: number | null;
  distanceRank: number | null;
  territoryRank: number | null;
}

export interface TerritoryPlayersResponse {
  currentUserId: string;
  count: number;
  territorySystemStatus?: {
    minimumRunDistanceKm: number;
    distanceScalingFormulaImplemented: boolean;
    expirationImplemented: boolean;
  };
  data: RegisteredPlayerRecord[];
}

export interface NearbyRunner {
  userId: string;
  name: string;
  username: string;
  avatarUrl?: string;
  bio?: string;
  coarseLocation: { latitude: number; longitude: number };
  distanceKm: number;
  lastActiveMinutesAgo: number;
}

export interface ApiResponse<T = any> {
  success: boolean;
  message?: string;
  data?: T;
  token?: string;
  user?: UserProfile;
  summary?: ActivitySummary;
  verificationToken?: string;
}

export function isHtmlPayload(raw: string, contentType?: string | null): boolean {
  const ct = (contentType || '').toLowerCase();
  if (ct.includes('text/html') || ct.includes('application/xhtml+xml')) {
    return true;
  }
  const trimmed = (raw || '').trimStart();
  return (
    /^<!doctype\s+html/i.test(trimmed) ||
    /^<html[\s>]/i.test(trimmed) ||
    /^<(head|body|title|div|center|pre|script|style)[\s>]/i.test(trimmed)
  );
}

export function buildSafeHttpErrorMessage(
  status: number,
  rawText: string,
  contentType?: string | null
): string {
  const isHtml = isHtmlPayload(rawText, contentType);
  if (isHtml || rawText.length > 300 || /<\s*\/?\s*[a-z][\s\S]*>/i.test(rawText)) {
    if (status === 429) {
      return 'Too many requests. Please wait a moment and try again.';
    }
    if (status === 404) {
      return 'The requested service endpoint is temporarily unavailable. Please try again.';
    }
    if (status === 502 || status === 503 || status === 504) {
      return 'The server is waking up or temporarily unavailable. Please try again in a few seconds.';
    }
    return 'Unable to complete your request right now. Please try again.';
  }
  const clean = rawText.trim();
  return clean || `Request failed with status ${status}.`;
}

async function handleResponse<T>(res: Response): Promise<ApiResponse<T>> {
  const contentType = res.headers.get('content-type');
  if (contentType && contentType.includes('application/json')) {
    const rawBody = await res.text();
    let data: any = null;
    if (rawBody.trim()) {
      try {
        data = JSON.parse(rawBody);
      } catch {
        throw new Error(buildSafeHttpErrorMessage(res.status, rawBody, contentType));
      }
    }
    if (!res.ok) {
      const serverMsg = typeof data?.message === 'string' ? data.message : '';
      const safeMsg =
        serverMsg && !isHtmlPayload(serverMsg) && serverMsg.length <= 300
          ? serverMsg
          : buildSafeHttpErrorMessage(res.status, serverMsg || rawBody, contentType);
      throw new Error(safeMsg);
    }
    return (data || { success: false }) as ApiResponse<T>;
  }

  const text = await res.text();
  if (!res.ok) {
    throw new Error(buildSafeHttpErrorMessage(res.status, text, contentType));
  }

  if (isHtmlPayload(text, contentType) || text.trim().length > 0) {
    throw new Error('The server returned an unexpected response. Please try again in a few seconds.');
  }

  return { success: true } as ApiResponse<T>;
}

function formatNetworkError(err: any): Error {
  if (!resolvedApiConfig.isConfigured || !BASE_URL) {
    return new Error(resolvedApiConfig.configError || MISSING_PROD_API_ERROR);
  }

  const msg = err?.message || '';
  if (
    msg.includes('Network request failed') ||
    msg.includes('Failed to fetch') ||
    msg.includes('ConnectException') ||
    msg.includes('ECONNREFUSED')
  ) {
    if (isLocalDevelopmentUrl(BASE_URL)) {
      if (Platform.OS === 'android') {
        return new Error(
          `Cannot connect to RunWars server at ${BASE_URL}. Ensure backend is running (port 5000) and run 'adb reverse tcp:5000 tcp:5000' for physical device USB debugging.`
        );
      }
      return new Error(
        `Cannot connect to RunWars server at ${BASE_URL}. Ensure the backend server is running on port 5000.`
      );
    }

    return new Error(
      `Unable to reach the RunWars server at ${BASE_URL}. Check your internet connection and try again.`
    );
  }
  return err instanceof Error ? err : new Error(String(err));
}

export const authApi = {
  /**
   * 1. Send OTP for signup or forgot-password
   */
  async sendOtp(email: string, type: 'signup' | 'forgot-password'): Promise<ApiResponse> {
    try {
      const res = await apiFetch('/api/auth/send-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, type }),
      });
      const json = await handleResponse(res);
      return {
        success: Boolean(json.success),
        message: json.message,
      };
    } catch (err: any) {
      throw formatNetworkError(err);
    }
  },

  /**
   * 2. Verify 6-digit OTP code
   */
  async verifyOtp(email: string, otp: string, type: 'signup' | 'forgot-password'): Promise<ApiResponse> {
    try {
      const res = await apiFetch('/api/auth/verify-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, otp, type }),
      });
      return await handleResponse(res);
    } catch (err: any) {
      throw formatNetworkError(err);
    }
  },

  /**
   * 3. Complete user registration after verified OTP
   */
  async register(data: {
    fullName: string;
    username: string;
    email: string;
    password: string;
    age: number;
    gender: UserGender;
    verificationToken?: string;
  }): Promise<ApiResponse> {
    try {
      const res = await apiFetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      });
      return await handleResponse(res);
    } catch (err: any) {
      throw formatNetworkError(err);
    }
  },

  /**
   * 4. Login user (only verified accounts allowed)
   */
  async login(data: { email: string; password: string }): Promise<ApiResponse> {
    try {
      const res = await apiFetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      });
      return await handleResponse(res);
    } catch (err: any) {
      throw formatNetworkError(err);
    }
  },

  /**
   * 4b. Fetch authenticated user profile from MongoDB Atlas
   */
  async getMe(token: string): Promise<ApiResponse<UserProfile>> {
    try {
      const res = await apiFetch('/api/auth/me', {
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
      });
      return await handleResponse<UserProfile>(res);
    } catch (err: any) {
      throw formatNetworkError(err);
    }
  },

  /**
   * 4c. Update runner profile and privacy settings
   */
  async updateProfile(
    token: string,
    data: {
      fullName?: string;
      age?: number;
      gender?: UserGender;
      bio?: string;
      avatarUrl?: string;
      discoveryEnabled?: boolean;
      showInLeaderboards?: boolean;
    }
  ): Promise<ApiResponse<UserProfile>> {
    try {
      const res = await apiFetch('/api/auth/profile', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(data),
      });
      const json = await handleResponse<UserProfile>(res);
      sharedApiCache.invalidateNamespaces([
        'auth',
        'territories',
        'territoryLeaderboard',
        'players',
        'leaderboard',
      ]);
      return json;
    } catch (err: any) {
      throw formatNetworkError(err);
    }
  },

  /**
   * 5. Initiate Forgot Password recovery
   */
  async forgotPassword(email: string): Promise<ApiResponse> {
    try {
      const res = await apiFetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      const json = await handleResponse(res);
      return {
        success: Boolean(json.success),
        message: json.message,
      };
    } catch (err: any) {
      throw formatNetworkError(err);
    }
  },

  /**
   * 6. Reset Password with verified token
   */
  async resetPassword(data: {
    email: string;
    newPassword: string;
    verificationToken?: string;
  }): Promise<ApiResponse> {
    try {
      const res = await apiFetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      });
      return await handleResponse(res);
    } catch (err: any) {
      throw formatNetworkError(err);
    }
  },
};

export const activitiesApi = {
  /**
   * Fetch authenticated user's actual saved activities (newest first, with optional pagination)
   */
  async getActivities(
    token: string,
    page = 1,
    limit = 50,
    options?: CacheReadOptions
  ): Promise<ActivityRecord[]> {
    const scopeKey = buildAuthScopeKey(token);
    const cacheKey = `GET:/api/activities?page=${page}&limit=${limit}`;
    try {
      return await sharedApiCache.getOrFetch(
        {
          namespace: 'activities',
          key: cacheKey,
          ttlMs: API_CACHE_TTLS_MS.activitiesList,
          scopeKey,
          forceRefresh: options?.forceRefresh,
        },
        async () => {
          const res = await apiFetch(`/api/activities?page=${page}&limit=${limit}`, {
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
          });
          const json = await handleResponse<ActivityRecord[]>(res);
          if (!Array.isArray(json?.data)) {
            throw new Error('Invalid activities response from server.');
          }
          return json.data;
        }
      );
    } catch (err: any) {
      throw formatNetworkError(err);
    }
  },

  /**
   * Fetch a single workout by ID, including routeCoordinates
   */
  async getActivityById(token: string, id: string): Promise<ActivityRecord> {
    try {
      const res = await apiFetch(`/api/activities/${id}`, {
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
      });
      const json = await handleResponse<{ activity?: ActivityRecord; data?: ActivityRecord }>(res);
      const activity = json.data || (json as any).activity;
      if (!activity) {
        throw new Error(json.message || 'Activity not found.');
      }
      return activity;
    } catch (err: any) {
      throw formatNetworkError(err);
    }
  },

  /**
   * Fetch real activity summary for today, this week, and all-time
   */
  async getSummary(token: string, options?: CacheReadOptions): Promise<ActivitySummary> {
    const scopeKey = buildAuthScopeKey(token);
    try {
      return await sharedApiCache.getOrFetch(
        {
          namespace: 'activities',
          key: 'GET:/api/activities/summary',
          ttlMs: API_CACHE_TTLS_MS.activitiesSummary,
          scopeKey,
          forceRefresh: options?.forceRefresh,
        },
        async () => {
          const res = await apiFetch('/api/activities/summary', {
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
          });
          const json = await handleResponse<ActivitySummary>(res);
          if (!json?.summary) {
            throw new Error('Invalid activity summary response from server.');
          }
          return json.summary;
        }
      );
    } catch (err: any) {
      throw formatNetworkError(err);
    }
  },

  /**
   * Record a completed workout to MongoDB Atlas
   */
  async saveActivity(
    token: string,
    data: {
      title?: string;
      distanceKm: number;
      durationSeconds: number;
      calories?: number;
      avgPace?: string;
      routeCoordinates?: { latitude: number; longitude: number }[];
      source?: 'gps' | 'manual';
    }
  ): Promise<ApiResponse> {
    try {
      const res = await apiFetch('/api/activities', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(data),
      });
      const json = await handleResponse(res);
      sharedApiCache.invalidateNamespaces([
        'activities',
        'streak',
        'events',
        'points',
        'notifications',
        'leaderboard',
        'dailyLeaderboard',
        'territoryLeaderboard',
        'territories',
        'players',
      ]);
      return json;
    } catch (err: any) {
      throw formatNetworkError(err);
    }
  },

  /**
   * Delete one saved activity owned by the authenticated runner
   */
  async deleteActivity(token: string, id: string): Promise<ApiResponse<{ deletedId?: string }>> {
    try {
      const res = await apiFetch(`/api/activities/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
      });
      const json = await handleResponse<{ deletedId?: string }>(res);
      sharedApiCache.invalidateNamespaces([
        'activities',
        'streak',
        'events',
        'points',
        'notifications',
        'leaderboard',
        'dailyLeaderboard',
        'territoryLeaderboard',
        'territories',
        'players',
      ]);
      return json;
    } catch (err: any) {
      throw formatNetworkError(err);
    }
  },
};

export const leaderboardApi = {
  peekCachedTodayLeaderboard(): { data: LeaderboardRunner[]; isFresh: boolean } | null {
    const hit = sharedApiCache.peek<LeaderboardRunner[]>(
      'GET:/api/leaderboard/today',
      'public',
      { allowStale: true }
    );
    return hit ? { data: hit.value, isFresh: hit.isFresh } : null;
  },

  /**
   * Fetch verified users ranked by completed running distance for today (IST)
   */
  async getTodayLeaderboard(options?: CacheReadOptions): Promise<LeaderboardRunner[]> {
    try {
      return await sharedApiCache.getOrFetch(
        {
          namespace: 'dailyLeaderboard',
          key: 'GET:/api/leaderboard/today',
          ttlMs: API_CACHE_TTLS_MS.dailyLeaderboard,
          scopeKey: 'public',
          forceRefresh: options?.forceRefresh,
        },
        async () => {
          const res = await apiFetch('/api/leaderboard/today', {
            headers: { 'Content-Type': 'application/json' },
          });
          const json = await handleResponse<LeaderboardRunner[]>(res);
          return Array.isArray(json.data) ? json.data : [];
        }
      );
    } catch (err: any) {
      throw formatNetworkError(err);
    }
  },

  peekCachedLeaderboard(
    timeframe: 'weekly' | 'allTime' = 'allTime'
  ): { data: LeaderboardRunner[]; isFresh: boolean } | null {
    const hit = sharedApiCache.peek<LeaderboardRunner[]>(
      `GET:/api/leaderboard?timeframe=${timeframe}`,
      'public',
      { allowStale: true }
    );
    return hit ? { data: hit.value, isFresh: hit.isFresh } : null;
  },

  /**
   * Fetch real community rankings from MongoDB Atlas (never fake data)
   */
  async getLeaderboard(
    timeframe: 'weekly' | 'allTime' = 'allTime',
    options?: CacheReadOptions
  ): Promise<LeaderboardRunner[]> {
    const cacheKey = `GET:/api/leaderboard?timeframe=${timeframe}`;
    try {
      return await sharedApiCache.getOrFetch(
        {
          namespace: 'leaderboard',
          key: cacheKey,
          ttlMs: API_CACHE_TTLS_MS.leaderboard,
          scopeKey: 'public',
          forceRefresh: options?.forceRefresh,
        },
        async () => {
          const res = await apiFetch(`/api/leaderboard?timeframe=${timeframe}`, {
            headers: { 'Content-Type': 'application/json' },
          });
          const json = await handleResponse<LeaderboardRunner[]>(res);
          return json.data || [];
        }
      );
    } catch (err: any) {
      throw formatNetworkError(err);
    }
  },
};

function sanitizePointList(rawList: any): { latitude: number; longitude: number }[] {
  if (!Array.isArray(rawList)) return [];
  return rawList
    .filter(
      (p: any) =>
        p &&
        typeof p.latitude === 'number' &&
        typeof p.longitude === 'number' &&
        Number.isFinite(p.latitude) &&
        Number.isFinite(p.longitude)
    )
    .map((p: any) => ({ latitude: Number(p.latitude), longitude: Number(p.longitude) }));
}

function extractPolygonsFromGeoJson(geometry: any): { latitude: number; longitude: number }[][] {
  if (!geometry || typeof geometry !== 'object' || !Array.isArray(geometry.coordinates)) {
    return [];
  }
  const toRing = (coords: any) =>
    Array.isArray(coords)
      ? coords
          .filter(
            (pt: any) =>
              Array.isArray(pt) &&
              typeof pt[1] === 'number' &&
              typeof pt[0] === 'number' &&
              Number.isFinite(pt[1]) &&
              Number.isFinite(pt[0])
          )
          .map((pt: any) => ({ latitude: Number(pt[1]), longitude: Number(pt[0]) }))
      : [];

  if (geometry.type === 'MultiPolygon') {
    return geometry.coordinates
      .map((poly: any) => (Array.isArray(poly) && Array.isArray(poly[0]) ? toRing(poly[0]) : []))
      .filter((r: any[]) => r.length >= 3);
  }
  if (geometry.type === 'Polygon' && Array.isArray(geometry.coordinates[0])) {
    const r = toRing(geometry.coordinates[0]);
    return r.length >= 3 ? [r] : [];
  }
  return [];
}

function sanitizeTerritoryRecord(raw: any): TerritoryRecord | null {
  if (!raw || typeof raw !== 'object') return null;

  const rawCenter = raw.center;
  const validCenter =
    rawCenter &&
    typeof rawCenter.latitude === 'number' &&
    typeof rawCenter.longitude === 'number' &&
    Number.isFinite(rawCenter.latitude) &&
    Number.isFinite(rawCenter.longitude);

  let polygons: { latitude: number; longitude: number }[][] = Array.isArray(raw.polygons)
    ? raw.polygons.map(sanitizePointList).filter((r: any[]) => r.length >= 3)
    : [];

  if (polygons.length === 0 && raw.geometry) {
    polygons = extractPolygonsFromGeoJson(raw.geometry);
  }

  let boundary = sanitizePointList(raw.boundary);
  if (boundary.length < 3 && raw.boundary?.type === 'Polygon') {
    boundary = extractPolygonsFromGeoJson(raw.boundary)[0] || [];
  }
  if (boundary.length === 0 && polygons.length > 0) {
    boundary = polygons[0];
  }
  if (polygons.length === 0 && boundary.length >= 3) {
    polygons = [boundary];
  }

  if (!validCenter && boundary.length === 0) {
    return null;
  }

  const center = validCenter
    ? { latitude: Number(rawCenter.latitude), longitude: Number(rawCenter.longitude) }
    : {
        latitude: boundary.reduce((acc, p) => acc + p.latitude, 0) / boundary.length,
        longitude: boundary.reduce((acc, p) => acc + p.longitude, 0) / boundary.length,
      };

  return {
    _id: String(raw._id || raw.cellId || `${center.latitude}_${center.longitude}`),
    cellId: String(raw.cellId || raw._id || ''),
    ownerId: typeof raw.ownerId === 'string' ? raw.ownerId : raw.ownerId ? String(raw.ownerId) : '',
    ownerName: typeof raw.ownerName === 'string' ? raw.ownerName : '',
    ownerUsername: typeof raw.ownerUsername === 'string' ? raw.ownerUsername : '',
    ownerAvatarUrl: typeof raw.ownerAvatarUrl === 'string' ? raw.ownerAvatarUrl : undefined,
    ownerGender: typeof raw.ownerGender === 'string' ? raw.ownerGender : undefined,
    ownerRank:
      typeof raw.ownerRank === 'string' && raw.ownerRank.trim()
        ? raw.ownerRank.trim()
        : typeof raw.ownerRank === 'number' && Number.isFinite(raw.ownerRank)
          ? `#${raw.ownerRank}`
          : undefined,
    ownerDistanceKm:
      typeof raw.ownerDistanceKm === 'number' && Number.isFinite(raw.ownerDistanceKm)
        ? raw.ownerDistanceKm
        : undefined,
    ownerRunsCount:
      typeof raw.ownerRunsCount === 'number' && Number.isFinite(raw.ownerRunsCount)
        ? raw.ownerRunsCount
        : undefined,
    lastQualifyingRunAt: typeof raw.lastQualifyingRunAt === 'string' ? raw.lastQualifyingRunAt : null,
    center,
    boundary,
    polygons,
    geometry:
      raw.geometry && (raw.geometry.type === 'MultiPolygon' || raw.geometry.type === 'Polygon')
        ? raw.geometry
        : undefined,
    areaKm2: typeof raw.areaKm2 === 'number' && Number.isFinite(raw.areaKm2) ? raw.areaKm2 : null,
    polygonsCount:
      typeof raw.polygonsCount === 'number' && Number.isFinite(raw.polygonsCount)
        ? raw.polygonsCount
        : polygons.length,
    score: typeof raw.score === 'number' && Number.isFinite(raw.score) ? raw.score : null,
    defenseCount:
      typeof raw.defenseCount === 'number' && Number.isFinite(raw.defenseCount)
        ? raw.defenseCount
        : null,
    capturedAt: typeof raw.capturedAt === 'string' ? raw.capturedAt : null,
    status: typeof raw.status === 'string' ? raw.status : undefined,
    lastDefendedAt: typeof raw.lastDefendedAt === 'string' ? raw.lastDefendedAt : null,
    expiresAt: typeof raw.expiresAt === 'string' ? raw.expiresAt : null,
    remainingOwnershipSeconds:
      typeof raw.remainingOwnershipSeconds === 'number' &&
      Number.isFinite(raw.remainingOwnershipSeconds)
        ? raw.remainingOwnershipSeconds
        : null,
    attackStatus: typeof raw.attackStatus === 'string' ? raw.attackStatus : null,
    atRisk: typeof raw.atRisk === 'boolean' ? raw.atRisk : undefined,
    isHexagon: typeof raw.isHexagon === 'boolean' ? raw.isHexagon : undefined,
  };
}

export const territoryApi = {
  peekCachedTerritories(
    minLat?: number,
    maxLat?: number,
    minLng?: number,
    maxLng?: number,
    token?: string
  ): { data: TerritoryRecord[]; isFresh: boolean } | null {
    let path = '/api/territories';
    if (
      minLat !== undefined &&
      maxLat !== undefined &&
      minLng !== undefined &&
      maxLng !== undefined
    ) {
      path += `?minLat=${minLat}&maxLat=${maxLat}&minLng=${minLng}&maxLng=${maxLng}`;
    }
    const hit = sharedApiCache.peek<TerritoryRecord[]>(
      `GET:${path}`,
      buildAuthScopeKey(token),
      { allowStale: true }
    );
    return hit ? { data: hit.value, isFresh: hit.isFresh } : null;
  },

  peekCachedMyTerritories(token: string): { data: MyTerritoriesSummary; isFresh: boolean } | null {
    const hit = sharedApiCache.peek<MyTerritoriesSummary>(
      'GET:/api/territories/my',
      buildAuthScopeKey(token),
      { allowStale: true }
    );
    return hit ? { data: hit.value, isFresh: hit.isFresh } : null;
  },

  peekCachedLeaderboard(): { data: TerritoryLeaderboardRunner[]; isFresh: boolean } | null {
    const hit = sharedApiCache.peek<TerritoryLeaderboardRunner[]>(
      'GET:/api/territories/leaderboard',
      'public',
      { allowStale: true }
    );
    return hit ? { data: hit.value, isFresh: hit.isFresh } : null;
  },

  peekCachedPlayers(token: string): { data: TerritoryPlayersResponse; isFresh: boolean } | null {
    const hit = sharedApiCache.peek<TerritoryPlayersResponse>(
      'GET:/api/territories/players',
      buildAuthScopeKey(token),
      { allowStale: true }
    );
    return hit ? { data: hit.value, isFresh: hit.isFresh } : null;
  },

  /**
   * Fetch shared map territories from backend (with response validation)
   */
  async getTerritories(
    minLat?: number,
    maxLat?: number,
    minLng?: number,
    maxLng?: number,
    token?: string,
    options?: CacheReadOptions
  ): Promise<TerritoryRecord[]> {
    let path = '/api/territories';
    if (
      minLat !== undefined &&
      maxLat !== undefined &&
      minLng !== undefined &&
      maxLng !== undefined
    ) {
      path += `?minLat=${minLat}&maxLat=${maxLat}&minLng=${minLng}&maxLng=${maxLng}`;
    }
    const scopeKey = buildAuthScopeKey(token);
    try {
      return await sharedApiCache.getOrFetch(
        {
          namespace: 'territories',
          key: `GET:${path}`,
          ttlMs: API_CACHE_TTLS_MS.territories,
          scopeKey,
          forceRefresh: options?.forceRefresh,
        },
        async () => {
          const headers: Record<string, string> = { 'Content-Type': 'application/json' };
          if (token) {
            headers.Authorization = `Bearer ${token}`;
          }
          const res = await apiFetch(path, { headers });
          const json = await handleResponse<TerritoryRecord[]>(res);
          if (!Array.isArray(json?.data)) {
            throw new Error('Invalid territories response from server.');
          }
          return json.data
            .map(sanitizeTerritoryRecord)
            .filter((item): item is TerritoryRecord => item !== null);
        }
      );
    } catch (err: any) {
      throw formatNetworkError(err);
    }
  },

  /**
   * Fetch authenticated runner's territory summary and owned zones
   */
  async getMyTerritories(
    token: string,
    options?: CacheReadOptions
  ): Promise<MyTerritoriesSummary> {
    const scopeKey = buildAuthScopeKey(token);
    try {
      return await sharedApiCache.getOrFetch(
        {
          namespace: 'territories',
          key: 'GET:/api/territories/my',
          ttlMs: API_CACHE_TTLS_MS.myTerritories,
          scopeKey,
          forceRefresh: options?.forceRefresh,
        },
        async () => {
          const res = await apiFetch('/api/territories/my', {
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          });
          const json: any = await handleResponse<TerritoryRecord[]>(res);
          const validList = Array.isArray(json?.data)
            ? json.data
                .map(sanitizeTerritoryRecord)
                .filter((item: TerritoryRecord | null): item is TerritoryRecord => item !== null)
            : [];
          return {
            count: typeof json?.count === 'number' && Number.isFinite(json.count) ? json.count : null,
            dominanceScore:
              typeof json?.dominanceScore === 'number' && Number.isFinite(json.dominanceScore)
                ? json.dominanceScore
                : null,
            totalAreaKm2:
              typeof json?.totalAreaKm2 === 'number' && Number.isFinite(json.totalAreaKm2)
                ? json.totalAreaKm2
                : null,
            atRiskCount:
              typeof json?.atRiskCount === 'number' && Number.isFinite(json.atRiskCount)
                ? json.atRiskCount
                : null,
            data: validList,
          };
        }
      );
    } catch (err: any) {
      throw formatNetworkError(err);
    }
  },

  /**
   * Evaluate a completed workout run to claim/conquer/reinforce territory cells
   */
  async claimTerritories(token: string, activityId: string): Promise<any> {
    try {
      const res = await apiFetch('/api/territories/claim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ activityId }),
      });
      const json = await handleResponse(res);
      sharedApiCache.invalidateNamespaces([
        'territories',
        'territoryLeaderboard',
        'players',
        'points',
        'notifications',
        'activities',
      ]);
      return json;
    } catch (err: any) {
      throw formatNetworkError(err);
    }
  },

  /**
   * Fetch complete territory leaderboard across all paginated pages (including zero-territory users)
   */
  async getLeaderboard(options?: CacheReadOptions): Promise<TerritoryLeaderboardRunner[]> {
    try {
      return await sharedApiCache.getOrFetch(
        {
          namespace: 'territoryLeaderboard',
          key: 'GET:/api/territories/leaderboard',
          ttlMs: API_CACHE_TTLS_MS.territoryLeaderboard,
          scopeKey: 'public',
          forceRefresh: options?.forceRefresh,
        },
        async () => {
          const pageLimit = 100;
          const byUser = new Map<string, TerritoryLeaderboardRunner>();
          const pushBatch = (batch: TerritoryLeaderboardRunner[]) => {
            for (const item of batch) {
              if (!item || !item.userId) continue;
              const uid = String(item.userId);
              const existing = byUser.get(uid);
              if (!existing || (item.areaKm2 || 0) > (existing.areaKm2 || 0)) {
                byUser.set(uid, item);
              }
            }
          };

          const res = await apiFetch(`/api/territories/leaderboard?page=1&limit=${pageLimit}`, {
            headers: { 'Content-Type': 'application/json' },
          });
          const json: any = await handleResponse<TerritoryLeaderboardRunner[]>(res);
          const firstBatch: TerritoryLeaderboardRunner[] = Array.isArray(json?.data) ? json.data : [];
          pushBatch(firstBatch);

          if (json?.hasMore === true) {
            const limit =
              typeof json.limit === 'number' && json.limit > 0 ? json.limit : firstBatch.length || pageLimit;
            const maxPages =
              typeof json.totalPages === 'number' && json.totalPages > 0 ? json.totalPages : 1000;
            let page = (typeof json.page === 'number' ? json.page : 1) + 1;
            while (page <= maxPages) {
              const nextRes = await apiFetch(`/api/territories/leaderboard?page=${page}&limit=${limit}`, {
                headers: { 'Content-Type': 'application/json' },
              });
              const nextJson: any = await handleResponse<TerritoryLeaderboardRunner[]>(nextRes);
              const batch: TerritoryLeaderboardRunner[] = Array.isArray(nextJson?.data)
                ? nextJson.data
                : [];
              if (batch.length === 0) break;
              pushBatch(batch);
              if (!nextJson?.hasMore) break;
              page += 1;
            }
          }

          return Array.from(byUser.values());
        }
      );
    } catch (err: any) {
      throw formatNetworkError(err);
    }
  },

  /**
   * Fetch all genuine registered players with real running distance & territory stats
   */
  async getPlayers(
    token: string,
    options?: CacheReadOptions
  ): Promise<TerritoryPlayersResponse> {
    const scopeKey = buildAuthScopeKey(token);
    try {
      return await sharedApiCache.getOrFetch(
        {
          namespace: 'players',
          key: 'GET:/api/territories/players',
          ttlMs: API_CACHE_TTLS_MS.players,
          scopeKey,
          forceRefresh: options?.forceRefresh,
        },
        async () => {
          const res = await apiFetch('/api/territories/players', {
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          });
          const json: any = await handleResponse<RegisteredPlayerRecord[]>(res);
          if (!Array.isArray(json?.data)) {
            throw new Error('Invalid registered players response from server.');
          }
          return {
            currentUserId: String(json.currentUserId || ''),
            count: typeof json.count === 'number' ? json.count : json.data.length,
            territorySystemStatus: json.territorySystemStatus,
            data: json.data,
          };
        }
      );
    } catch (err: any) {
      throw formatNetworkError(err);
    }
  },
};

export const runnersApi = {
  /**
   * Broadcast runner's active coarse location (opt-in only, ~110m privacy precision)
   */
  async broadcastLocation(token: string, coords: { latitude: number; longitude: number }): Promise<any> {
    try {
      const res = await apiFetch('/api/runners/location', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(coords),
      });
      return await handleResponse(res);
    } catch (err: any) {
      throw formatNetworkError(err);
    }
  },

  /**
   * Fetch nearby active runners who have discovery enabled
   */
  async getNearbyRunners(token: string, coords: { latitude: number; longitude: number }, radiusKm = 5): Promise<NearbyRunner[]> {
    try {
      const res = await apiFetch(
        `/api/runners/nearby?latitude=${coords.latitude}&longitude=${coords.longitude}&radiusKm=${radiusKm}`,
        { headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` } }
      );
      const json = await handleResponse<NearbyRunner[]>(res);
      return json.data || [];
    } catch (err: any) {
      throw formatNetworkError(err);
    }
  },
};

export type EventCategory =
  | 'Running Challenge'
  | 'Daily Fitness Challenge'
  | 'Weekly Running Challenge'
  | 'Monthly Distance Challenge'
  | 'Community Run';

export type ChallengeType =
  | 'DISTANCE_TARGET'
  | 'DAILY_RUNNING'
  | 'WEEKLY_CHALLENGE'
  | 'MONTHLY_CHALLENGE'
  | 'COMMUNITY_TARGET';

export type EventLifecycleMode = 'draft' | 'published' | 'cancelled';

export interface EventParticipationSummary {
  id: string;
  joinedAt: string;
  totalDistanceKm: number;
  qualifyingDays: string[];
  qualifyingDaysCount: number;
  qualifyingRunsCount: number;
  progressPercentage: number;
  completionStatus: 'joined' | 'in_progress' | 'completed' | 'expired';
  completedAt?: string | null;
  rewardAwarded: boolean;
  pointsEarned: number;
}

export interface EventRecord {
  _id: string;
  id?: string;
  title: string;
  description: string;
  bannerUrl?: string;
  category?: EventCategory | string;
  challengeType?: ChallengeType | string;
  targetDistanceKm?: number;
  minActivityDistanceKm?: number;
  targetDays?: number;
  rewardPoints?: number;
  rewardText?: string;
  qualifyingCondition?: string;
  startDate: string;
  endDate: string;
  registrationStartDate?: string;
  registrationEndDate?: string;
  maxParticipants?: number | null;
  visibility?: 'public' | 'private';
  lifecycleMode?: EventLifecycleMode;
  status: 'draft' | 'upcoming' | 'live' | 'completed' | 'cancelled' | 'active';
  registrationOpen?: boolean;
  registrationClosedReason?: string | null;
  participantCount?: number;
  completedCount?: number;
  communityTotalDistanceKm?: number;
  resultsFinalizedAt?: string | null;
  bannerAccent?: string;
  isJoined?: boolean;
  myParticipation?: EventParticipationSummary | null;
  winner?: {
    userId: string;
    fullName: string;
    username: string;
    totalDistanceKm: number;
    completionStatus: string;
    completedAt?: string | null;
  } | null;
  myPosition?: number | null;
  // Legacy compat fields
  type?: string;
  subtitle?: string;
  badgeText?: string;
  location?: string;
  revealDate?: string;
  targetKm?: number;
  targetDistanceMeters?: number;
  registeredUserIds?: string[];
}

export interface EventLeaderboardRow {
  rank: number;
  userId: string;
  fullName: string;
  username: string;
  avatarUrl?: string;
  totalDistanceKm: number;
  qualifyingRunsCount: number;
  qualifyingDaysCount: number;
  progressPercentage: number;
  completionStatus: 'joined' | 'in_progress' | 'completed' | 'expired';
  completedAt?: string | null;
  rewardAwarded: boolean;
  pointsEarned: number;
  isCurrentUser: boolean;
}

export interface EventLeaderboardResponse {
  event: {
    id: string;
    title: string;
    status: string;
    challengeType: string;
    targetDistanceKm: number;
    targetDays: number;
    rewardPoints: number;
  };
  participantCount: number;
  myStanding: EventLeaderboardRow | null;
  leaderboard: EventLeaderboardRow[];
}

export interface EventStandingResponse {
  topThree: { rank: number; name: string; label: string }[];
  userStanding: {
    rank: number;
    gapKm: number;
    gapText: string;
  } | null;
}

export const eventsApi = {
  /**
   * Fetch all published community events (live, upcoming, completed)
   */
  async getEvents(
    token?: string | null,
    tab?: string,
    options?: CacheReadOptions
  ): Promise<EventRecord[]> {
    const query = tab ? `?tab=${encodeURIComponent(tab)}` : '';
    const scopeKey = buildAuthScopeKey(token);
    try {
      return await sharedApiCache.getOrFetch(
        {
          namespace: 'events',
          key: `GET:/api/events${query}`,
          ttlMs: API_CACHE_TTLS_MS.events,
          scopeKey,
          forceRefresh: options?.forceRefresh,
        },
        async () => {
          const headers: Record<string, string> = { 'Content-Type': 'application/json' };
          if (token) {
            headers.Authorization = `Bearer ${token}`;
          }
          const res = await apiFetch(`/api/events${query}`, { headers });
          const json = await handleResponse<EventRecord[]>(res);
          return json.data || [];
        }
      );
    } catch (err: any) {
      throw formatNetworkError(err);
    }
  },

  /**
   * Fetch events joined by the authenticated runner
   */
  async getMyEvents(token: string, options?: CacheReadOptions): Promise<EventRecord[]> {
    const scopeKey = buildAuthScopeKey(token);
    try {
      return await sharedApiCache.getOrFetch(
        {
          namespace: 'events',
          key: 'GET:/api/events/my',
          ttlMs: API_CACHE_TTLS_MS.events,
          scopeKey,
          forceRefresh: options?.forceRefresh,
        },
        async () => {
          const res = await apiFetch('/api/events/my', {
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          });
          const json = await handleResponse<EventRecord[]>(res);
          return json.data || [];
        }
      );
    } catch (err: any) {
      throw formatNetworkError(err);
    }
  },

  /**
   * Fetch completed events with winners and user placement
   */
  async getCompletedEvents(
    token?: string | null,
    options?: CacheReadOptions
  ): Promise<EventRecord[]> {
    const scopeKey = buildAuthScopeKey(token);
    try {
      return await sharedApiCache.getOrFetch(
        {
          namespace: 'events',
          key: 'GET:/api/events/completed',
          ttlMs: API_CACHE_TTLS_MS.events,
          scopeKey,
          forceRefresh: options?.forceRefresh,
        },
        async () => {
          const headers: Record<string, string> = { 'Content-Type': 'application/json' };
          if (token) {
            headers.Authorization = `Bearer ${token}`;
          }
          const res = await apiFetch('/api/events/completed', { headers });
          const json = await handleResponse<EventRecord[]>(res);
          return json.data || [];
        }
      );
    } catch (err: any) {
      throw formatNetworkError(err);
    }
  },

  /**
   * Fetch single event details
   */
  async getEventDetail(eventId: string, token?: string | null): Promise<EventRecord> {
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
      const res = await apiFetch(`/api/events/${eventId}`, { headers });
      const json = await handleResponse(res);
      return (json as any).event;
    } catch (err: any) {
      throw formatNetworkError(err);
    }
  },

  /**
   * Fetch live event leaderboard
   */
  async getEventLeaderboard(eventId: string, token?: string | null): Promise<EventLeaderboardResponse> {
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
      const res = await apiFetch(`/api/events/${eventId}/leaderboard`, { headers });
      const json = await handleResponse(res);
      return json as any;
    } catch (err: any) {
      throw formatNetworkError(err);
    }
  },

  /**
   * Join an event/challenge
   */
  async joinEvent(token: string, eventId: string): Promise<any> {
    try {
      const res = await apiFetch(`/api/events/${eventId}/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      });
      const json = await handleResponse(res);
      sharedApiCache.invalidateNamespaces(['events', 'notifications']);
      return json;
    } catch (err: any) {
      throw formatNetworkError(err);
    }
  },

  /**
   * Leave an event before completion
   */
  async leaveEvent(token: string, eventId: string): Promise<any> {
    try {
      const res = await apiFetch(`/api/events/${eventId}/leave`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      });
      const json = await handleResponse(res);
      sharedApiCache.invalidateNamespaces(['events', 'notifications']);
      return json;
    } catch (err: any) {
      throw formatNetworkError(err);
    }
  },

  /**
   * Fetch live standing for Surprise Gifts challenge
   */
  async getSurpriseGiftsStanding(token?: string): Promise<EventStandingResponse> {
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
      const res = await apiFetch('/api/events/surprise-gifts-standing', { headers });
      const json = await handleResponse<EventStandingResponse>(res);
      return json as any;
    } catch (err: any) {
      throw formatNetworkError(err);
    }
  },

  /**
   * Register runner for upcoming event (compat alias)
   */
  async registerForEvent(token: string, eventId: string): Promise<any> {
    return eventsApi.joinEvent(token, eventId);
  },
};

export interface PointsSummary {
  balance: number;
  totalEarned: number;
  totalAdjusted: number;
}

export interface PointsTransactionRecord {
  id: string;
  points: number;
  balanceAfter: number;
  transactionType: 'CHALLENGE_REWARD' | 'ADMIN_ADJUSTMENT';
  description: string;
  adjustmentReason?: string | null;
  event?: { id: string; title: string; category?: string | null } | null;
  adjustedBy?: { id: string; fullName: string; username: string } | null;
  createdAt: string;
}

export interface PointsHistoryResponse extends PointsSummary {
  transactions: PointsTransactionRecord[];
}

export const pointsApi = {
  async getBalance(token: string, options?: CacheReadOptions): Promise<PointsSummary> {
    const scopeKey = buildAuthScopeKey(token);
    try {
      return await sharedApiCache.getOrFetch(
        {
          namespace: 'points',
          key: 'GET:/api/points',
          ttlMs: API_CACHE_TTLS_MS.points,
          scopeKey,
          forceRefresh: options?.forceRefresh,
        },
        async () => {
          const res = await apiFetch('/api/points', {
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          });
          const json: any = await handleResponse(res);
          return {
            balance: json.balance ?? 0,
            totalEarned: json.totalEarned ?? 0,
            totalAdjusted: json.totalAdjusted ?? 0,
          };
        }
      );
    } catch (err: any) {
      throw formatNetworkError(err);
    }
  },

  async getHistory(
    token: string,
    limit = 100,
    options?: CacheReadOptions
  ): Promise<PointsHistoryResponse> {
    const scopeKey = buildAuthScopeKey(token);
    try {
      return await sharedApiCache.getOrFetch(
        {
          namespace: 'points',
          key: `GET:/api/points/history?limit=${limit}`,
          ttlMs: API_CACHE_TTLS_MS.points,
          scopeKey,
          forceRefresh: options?.forceRefresh,
        },
        async () => {
          const res = await apiFetch(`/api/points/history?limit=${limit}`, {
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          });
          const json: any = await handleResponse(res);
          return {
            balance: json.balance ?? 0,
            totalEarned: json.totalEarned ?? 0,
            totalAdjusted: json.totalAdjusted ?? 0,
            transactions: json.transactions || [],
          };
        }
      );
    } catch (err: any) {
      throw formatNetworkError(err);
    }
  },
};

export interface StreakSnapshotData {
  currentStreak: number;
  longestStreak: number;
  lastQualifyingRunDate: string | null;
  qualifyingRunDates: string[];
  ranToday: boolean;
  todayKey: string;
  minDistanceKm: number;
  timezone: string;
}

export const streakApi = {
  async getStreak(token: string, options?: CacheReadOptions): Promise<StreakSnapshotData> {
    const scopeKey = buildAuthScopeKey(token);
    try {
      return await sharedApiCache.getOrFetch(
        {
          namespace: 'streak',
          key: 'GET:/api/streak',
          ttlMs: API_CACHE_TTLS_MS.streak,
          scopeKey,
          forceRefresh: options?.forceRefresh,
        },
        async () => {
          const res = await apiFetch('/api/streak', {
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          });
          const json: any = await handleResponse(res);
          return json.streak;
        }
      );
    } catch (err: any) {
      throw formatNetworkError(err);
    }
  },
};

export interface NotificationRecord {
  id: string;
  type: string;
  title: string;
  message: string;
  isRead: boolean;
  eventId?: string | null;
  eventTitle?: string | null;
  createdAt: string;
}

export interface NotificationsResponse {
  unreadCount: number;
  notifications: NotificationRecord[];
}

export const notificationsApi = {
  async getNotifications(
    token: string,
    options?: CacheReadOptions
  ): Promise<NotificationsResponse> {
    const scopeKey = buildAuthScopeKey(token);
    try {
      const response = await sharedApiCache.getOrFetch(
        {
          namespace: 'notifications',
          key: 'GET:/api/notifications',
          ttlMs: API_CACHE_TTLS_MS.notifications,
          scopeKey,
          forceRefresh: options?.forceRefresh,
        },
        async () => {
          const res = await apiFetch('/api/notifications', {
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          });
          const json: any = await handleResponse(res);
          return {
            unreadCount: json.unreadCount ?? 0,
            notifications: json.notifications || [],
          };
        }
      );
      return applyPendingNotificationReads(response, scopeKey);
    } catch (err: any) {
      throw formatNetworkError(err);
    }
  },

  async markRead(token: string, notificationId: string): Promise<{ unreadCount: number }> {
    const scopeKey = buildAuthScopeKey(token);
    const generationAtStart = sharedApiCache.getStats().globalGeneration;
    addPendingNotificationRead(scopeKey, notificationId);
    try {
      const res = await apiFetch(`/api/notifications/${notificationId}/read`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      });
      const json: any = await handleResponse(res);
      if (sharedApiCache.getStats().globalGeneration === generationAtStart) {
        removePendingNotificationRead(scopeKey, notificationId);
        sharedApiCache.invalidateNamespaces(['notifications']);
      }
      return { unreadCount: json.unreadCount ?? 0 };
    } catch (err: any) {
      if (sharedApiCache.getStats().globalGeneration === generationAtStart) {
        removePendingNotificationRead(scopeKey, notificationId);
      }
      throw formatNetworkError(err);
    }
  },

  async markAllRead(token: string): Promise<{ unreadCount: number }> {
    try {
      const res = await apiFetch('/api/notifications/read-all', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      });
      const json: any = await handleResponse(res);
      sharedApiCache.invalidateNamespaces(['notifications']);
      return { unreadCount: json.unreadCount ?? 0 };
    } catch (err: any) {
      throw formatNetworkError(err);
    }
  },
};

export interface AdminOverviewStats {
  totalEvents: number;
  draft: number;
  upcoming: number;
  live: number;
  completed: number;
  cancelled: number;
  totalUsers: number;
  totalActivities: number;
  totalRegistrations: number;
  totalCompletedChallenges: number;
  totalPointsDistributed: number;
}

export interface AdminParticipantRecord {
  id: string;
  userId: string;
  fullName: string;
  username: string;
  email: string;
  joinedAt: string;
  totalDistanceKm: number;
  qualifyingRunsCount: number;
  qualifyingDaysCount: number;
  progressPercentage: number;
  completionStatus: string;
  completedAt?: string | null;
  rewardAwarded: boolean;
}

export interface AdminUserSummary {
  id: string;
  fullName: string;
  username: string;
  email: string;
  role: 'admin' | 'user';
  pointsBalance: number;
  totalEarned: number;
  currentStreak: number;
  longestStreak: number;
}

export interface AdminCreateEventPayload {
  title: string;
  description: string;
  bannerUrl?: string;
  category: EventCategory;
  challengeType: ChallengeType;
  targetDistanceKm: number;
  minActivityDistanceKm?: number;
  targetDays?: number;
  rewardPoints: number;
  startDate: string;
  endDate: string;
  registrationStartDate?: string;
  registrationEndDate?: string;
  maxParticipants?: number | null;
  visibility?: 'public' | 'private';
  lifecycleMode?: EventLifecycleMode;
}

export const adminApi = {
  async getOverview(token: string): Promise<AdminOverviewStats> {
    try {
      const res = await apiFetch('/api/admin/overview', {
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      });
      const json: any = await handleResponse(res);
      return json.overview;
    } catch (err: any) {
      throw formatNetworkError(err);
    }
  },

  async getEvents(token: string, status?: string): Promise<EventRecord[]> {
    try {
      const query = status && status !== 'all' ? `?status=${encodeURIComponent(status)}` : '';
      const res = await apiFetch(`/api/admin/events${query}`, {
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      });
      const json: any = await handleResponse(res);
      return json.events || [];
    } catch (err: any) {
      throw formatNetworkError(err);
    }
  },

  async createEvent(token: string, payload: AdminCreateEventPayload): Promise<EventRecord> {
    try {
      const res = await apiFetch('/api/admin/events', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(payload),
      });
      const json: any = await handleResponse(res);
      sharedApiCache.invalidateNamespaces(['events', 'notifications']);
      return json.event;
    } catch (err: any) {
      throw formatNetworkError(err);
    }
  },

  async updateEvent(token: string, eventId: string, payload: Partial<AdminCreateEventPayload>): Promise<EventRecord> {
    try {
      const res = await apiFetch(`/api/admin/events/${eventId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(payload),
      });
      const json: any = await handleResponse(res);
      sharedApiCache.invalidateNamespaces(['events', 'notifications']);
      return json.event;
    } catch (err: any) {
      throw formatNetworkError(err);
    }
  },

  async publishEvent(token: string, eventId: string): Promise<EventRecord> {
    try {
      const res = await apiFetch(`/api/admin/events/${eventId}/publish`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      });
      const json: any = await handleResponse(res);
      sharedApiCache.invalidateNamespaces(['events', 'notifications']);
      return json.event;
    } catch (err: any) {
      throw formatNetworkError(err);
    }
  },

  async startEvent(token: string, eventId: string): Promise<EventRecord> {
    try {
      const res = await apiFetch(`/api/admin/events/${eventId}/start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      });
      const json: any = await handleResponse(res);
      sharedApiCache.invalidateNamespaces(['events', 'notifications']);
      return json.event;
    } catch (err: any) {
      throw formatNetworkError(err);
    }
  },

  async endEvent(token: string, eventId: string): Promise<EventRecord> {
    try {
      const res = await apiFetch(`/api/admin/events/${eventId}/end`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      });
      const json: any = await handleResponse(res);
      sharedApiCache.invalidateNamespaces(['events', 'notifications']);
      return json.event;
    } catch (err: any) {
      throw formatNetworkError(err);
    }
  },

  async cancelEvent(token: string, eventId: string): Promise<EventRecord> {
    try {
      const res = await apiFetch(`/api/admin/events/${eventId}/cancel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      });
      const json: any = await handleResponse(res);
      sharedApiCache.invalidateNamespaces(['events', 'notifications']);
      return json.event;
    } catch (err: any) {
      throw formatNetworkError(err);
    }
  },

  async deleteEvent(token: string, eventId: string): Promise<void> {
    try {
      const res = await apiFetch(`/api/admin/events/${eventId}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      });
      await handleResponse(res);
      sharedApiCache.invalidateNamespaces(['events', 'notifications']);
    } catch (err: any) {
      throw formatNetworkError(err);
    }
  },

  async getParticipants(token: string, eventId: string): Promise<{ participants: AdminParticipantRecord[] }> {
    try {
      const res = await apiFetch(`/api/admin/events/${eventId}/participants`, {
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      });
      const json: any = await handleResponse(res);
      return { participants: json.participants || [] };
    } catch (err: any) {
      throw formatNetworkError(err);
    }
  },

  async getUsers(token: string, query?: string): Promise<AdminUserSummary[]> {
    try {
      const qs = query ? `?q=${encodeURIComponent(query)}` : '';
      const res = await apiFetch(`/api/admin/users${qs}`, {
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      });
      const json: any = await handleResponse(res);
      return json.users || [];
    } catch (err: any) {
      throw formatNetworkError(err);
    }
  },

  async getPointsLedger(token: string, limit = 100): Promise<any[]> {
    try {
      const res = await apiFetch(`/api/admin/points/ledger?limit=${limit}`, {
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      });
      const json: any = await handleResponse(res);
      return json.transactions || [];
    } catch (err: any) {
      throw formatNetworkError(err);
    }
  },

  async adjustPoints(
    token: string,
    payload: { userId: string; points: number; reason: string }
  ): Promise<{ balance: number }> {
    try {
      const res = await apiFetch('/api/admin/points/adjust', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(payload),
      });
      const json: any = await handleResponse(res);
      sharedApiCache.invalidateNamespaces(['points', 'notifications']);
      return { balance: json.balance ?? 0 };
    } catch (err: any) {
      throw formatNetworkError(err);
    }
  },
};

export interface AiChatApiHistoryTurn {
  role: 'user' | 'assistant';
  text: string;
}

export interface AiChatApiResponse {
  reply: string;
  model: string;
  contextUsed: boolean;
  remainingRequests?: number;
}

export const AI_MAX_MESSAGE_LENGTH = 1500;
export const AI_MAX_HISTORY_TURNS = 8;
export const AI_MAX_HISTORY_TURN_CHARS = 2000;
export const AI_MAX_HISTORY_TOTAL_CHARS = 4000;
const AI_APP_VERSION = '1.0.2';

export interface AiValidationIssue {
  field: string;
  message: string;
}

export function normalizeAiHistoryPayload(
  history: unknown
): AiChatApiHistoryTurn[] {
  if (!Array.isArray(history) || history.length === 0) return [];
  const sliced = history.slice(-AI_MAX_HISTORY_TURNS);
  const selected: AiChatApiHistoryTurn[] = [];
  let totalChars = 0;

  for (let i = sliced.length - 1; i >= 0; i -= 1) {
    const item: any = sliced[i];
    if (!item || typeof item !== 'object') continue;
    const rawRole = typeof item.role === 'string' ? item.role.trim().toLowerCase() : '';
    const role: 'user' | 'assistant' | null =
      rawRole === 'user'
        ? 'user'
        : rawRole === 'assistant' || rawRole === 'model' || rawRole === 'ai' || rawRole === 'bot'
          ? 'assistant'
          : null;
    if (!role) continue;
    const rawText =
      typeof item.text === 'string'
        ? item.text
        : typeof item.content === 'string'
          ? item.content
          : '';
    const trimmed = rawText.trim();
    if (!trimmed) continue;
    const clipped =
      trimmed.length > AI_MAX_HISTORY_TURN_CHARS
        ? trimmed.slice(0, AI_MAX_HISTORY_TURN_CHARS).trimEnd()
        : trimmed;
    if (!clipped) continue;
    if (selected.length > 0 && totalChars + clipped.length > AI_MAX_HISTORY_TOTAL_CHARS) {
      break;
    }
    selected.unshift({ role, text: clipped });
    totalChars += clipped.length;
  }

  while (selected.length > 0 && selected[0].role === 'assistant') {
    selected.shift();
  }

  return selected;
}

export class AiApiError extends Error {
  status?: number;
  errorCode?: string;
  stage?: string;
  failedFields?: string[];
  validationErrors?: AiValidationIssue[];
  appVersion?: string;

  constructor(
    message: string,
    status?: number,
    errorCode?: string,
    meta?: {
      stage?: string;
      failedFields?: string[];
      validationErrors?: AiValidationIssue[];
      appVersion?: string;
    }
  ) {
    super(message);
    this.name = 'AiApiError';
    this.status = status;
    this.errorCode = errorCode;
    this.stage = meta?.stage;
    this.failedFields = meta?.failedFields;
    this.validationErrors = meta?.validationErrors;
    this.appVersion = meta?.appVersion || AI_APP_VERSION;
  }
}

function logSafeAiError(err: AiApiError): void {
  // Production-safe metadata only: never logs prompt/message text, tokens, or personal data
  console.warn('[AICoach]', {
    stage: err.stage || 'unknown',
    status: err.status ?? null,
    errorCode: err.errorCode || 'unknown',
    failedFields: err.failedFields || [],
    appVersion: err.appVersion || AI_APP_VERSION,
  });
}

export const aiApi = {
  /**
   * Sends a message (plus normalized, bounded recent conversation turns only) to POST /api/ai/chat.
   * Never sends userId; backend derives identity strictly from the Bearer JWT.
   */
  async sendMessage(
    token: string,
    payload: { message: string; history?: AiChatApiHistoryTurn[] },
    timeoutMs = 50000
  ): Promise<AiChatApiResponse> {
    const cleanMessage = typeof payload?.message === 'string' ? payload.message.trim() : '';
    if (!cleanMessage) {
      const err = new AiApiError(
        'Please enter a message for the AI coach.',
        400,
        'validation_error',
        { stage: 'client_validation', failedFields: ['message'], appVersion: AI_APP_VERSION }
      );
      logSafeAiError(err);
      throw err;
    }
    if (cleanMessage.length > AI_MAX_MESSAGE_LENGTH) {
      const err = new AiApiError(
        `Please keep your message under ${AI_MAX_MESSAGE_LENGTH} characters.`,
        400,
        'validation_error',
        { stage: 'client_validation', failedFields: ['message'], appVersion: AI_APP_VERSION }
      );
      logSafeAiError(err);
      throw err;
    }

    const normalizedHistory = normalizeAiHistoryPayload(payload?.history);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let stage = 'network_request';
    try {
      const res = await apiFetch('/api/ai/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'X-App-Version': AI_APP_VERSION,
        },
        body: JSON.stringify({
          message: cleanMessage,
          history: normalizedHistory,
        }),
        signal: controller.signal,
      });

      stage = 'response_parse';
      const contentType = res.headers.get('content-type');
      const isJson = Boolean(contentType && contentType.toLowerCase().includes('application/json'));
      const rawBody = await res.text();
      let data: any = null;

      if (isJson && rawBody.trim()) {
        try {
          data = JSON.parse(rawBody);
        } catch {
          const err = new AiApiError(
            'The AI coach returned an unexpected response. Please try again.',
            res.status,
            'invalid_json',
            { stage: 'response_parse', appVersion: AI_APP_VERSION }
          );
          logSafeAiError(err);
          throw err;
        }
      }

      if (!res.ok) {
        const validationErrors: AiValidationIssue[] = Array.isArray(data?.errors)
          ? data.errors
              .filter(
                (e: any) =>
                  e && typeof e.field === 'string' && typeof e.message === 'string'
              )
              .map((e: any) => ({ field: e.field, message: e.message }))
          : [];
        const failedFields = validationErrors
          .map((e) => e.field)
          .filter((f) => /^[a-zA-Z0-9._-]{1,64}$/.test(f));
        const serverStage =
          typeof data?.stage === 'string' && /^[a-z0-9_]{1,40}$/i.test(data.stage)
            ? data.stage
            : 'server_response';
        const serverCode =
          typeof data?.errorCode === 'string' && /^[a-z0-9_]+$/i.test(data.errorCode)
            ? data.errorCode
            : res.status === 400
              ? 'validation_error'
              : undefined;
        const serverMsg = typeof data?.message === 'string' ? data.message.trim() : '';
        const hasSafeServerMsg =
          Boolean(serverMsg) && !isHtmlPayload(serverMsg) && serverMsg.length <= 300;
        const isGenericInvalid = serverMsg.toLowerCase() === 'invalid request data.';
        const meta = {
          stage: serverStage,
          failedFields,
          validationErrors: validationErrors.length > 0 ? validationErrors : undefined,
          appVersion: AI_APP_VERSION,
        };

        let aiErr: AiApiError;
        if (res.status === 400) {
          const friendly =
            hasSafeServerMsg && !isGenericInvalid
              ? serverMsg
              : 'Your message or conversation context could not be validated. Please shorten your message or try Retry.';
          aiErr = new AiApiError(friendly, 400, serverCode || 'validation_error', meta);
        } else if (res.status === 401) {
          aiErr = new AiApiError(
            'Your session has expired. Please sign in again to continue chatting.',
            401,
            serverCode || 'auth_required',
            meta
          );
        } else if (res.status === 409) {
          aiErr = new AiApiError(
            hasSafeServerMsg
              ? serverMsg
              : 'Your previous AI coach message is still being processed. Please wait a moment.',
            409,
            serverCode || 'in_flight',
            meta
          );
        } else if (res.status === 429) {
          aiErr = new AiApiError(
            hasSafeServerMsg
              ? serverMsg
              : 'AI Fitness Coach is temporarily busy due to usage limits. Please try again shortly.',
            429,
            serverCode || 'rate_limit',
            meta
          );
        } else if (res.status === 502 || res.status === 503 || res.status === 504) {
          aiErr = new AiApiError(
            hasSafeServerMsg
              ? serverMsg
              : buildSafeHttpErrorMessage(res.status, rawBody, contentType),
            res.status,
            serverCode || 'upstream_unavailable',
            meta
          );
        } else {
          aiErr = new AiApiError(
            hasSafeServerMsg
              ? serverMsg
              : buildSafeHttpErrorMessage(res.status, rawBody, contentType),
            res.status,
            serverCode,
            meta
          );
        }
        logSafeAiError(aiErr);
        throw aiErr;
      }

      if (!isJson || !data || typeof data !== 'object') {
        const err = new AiApiError(
          'The AI coach returned an unexpected response. Please try again.',
          res.status,
          'invalid_response',
          { stage: 'response_parse', appVersion: AI_APP_VERSION }
        );
        logSafeAiError(err);
        throw err;
      }

      if (typeof data.reply !== 'string' || !data.reply.trim()) {
        const err = new AiApiError(
          'The AI coach returned an empty response. Please try again.',
          res.status,
          'empty_reply',
          { stage: 'response_validation', appVersion: AI_APP_VERSION }
        );
        logSafeAiError(err);
        throw err;
      }

      return {
        reply: data.reply,
        model: String(data.model || ''),
        contextUsed: Boolean(data.contextUsed),
        remainingRequests:
          typeof data.remainingRequests === 'number' ? data.remainingRequests : undefined,
      };
    } catch (err: any) {
      if (err instanceof AiApiError) {
        throw err;
      }
      if (err?.name === 'AbortError') {
        const timeoutErr = new AiApiError(
          'The AI coach took too long to respond. Please try again.',
          504,
          'timeout',
          { stage, appVersion: AI_APP_VERSION }
        );
        logSafeAiError(timeoutErr);
        throw timeoutErr;
      }
      throw formatNetworkError(err);
    } finally {
      clearTimeout(timer);
    }
  },
};

