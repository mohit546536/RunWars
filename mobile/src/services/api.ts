import { Platform } from 'react-native';

const API_URL_PLACEHOLDERS = [
  'your-render-service',
  'your-render-service-name',
  'your_render_url',
  '<your-render-url>',
  'example.onrender.com',
];

const MISSING_PROD_API_ERROR =
  'RunWars API URL is not configured for production. Set EXPO_PUBLIC_API_URL in mobile/.env before building the release APK.';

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

interface ResolvedApiConfig {
  baseUrl: string;
  isConfigured: boolean;
  configError: string | null;
}

const resolveApiConfig = (): ResolvedApiConfig => {
  const configuredRaw = process.env.EXPO_PUBLIC_API_URL?.trim() || '';

  if (configuredRaw && !isPlaceholderUrl(configuredRaw)) {
    return {
      baseUrl: normalizeBaseUrl(configuredRaw),
      isConfigured: true,
      configError: null,
    };
  }

  const isDevRuntime =
    typeof __DEV__ !== 'undefined' ? __DEV__ : process.env.NODE_ENV !== 'production';

  if (isDevRuntime) {
    if (Platform.OS === 'android') {
      if (process.env.EXPO_PUBLIC_USE_EMULATOR === 'true') {
        return { baseUrl: 'http://10.0.2.2:5000', isConfigured: true, configError: null };
      }
      return { baseUrl: 'http://127.0.0.1:5000', isConfigured: true, configError: null };
    }
    return { baseUrl: 'http://localhost:5000', isConfigured: true, configError: null };
  }

  // Production / release builds without EXPO_PUBLIC_API_URL must not silently point at localhost/127.0.0.1
  return {
    baseUrl: '',
    isConfigured: false,
    configError: MISSING_PROD_API_ERROR,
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
  bio?: string;
  avatarUrl?: string;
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
  ownerRank?: string;
  ownerDistanceKm?: number;
  ownerRunsCount?: number;
  lastQualifyingRunAt?: string | null;
  center: { latitude: number; longitude: number };
  boundary: { latitude: number; longitude: number }[];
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
  atRiskCount: number | null;
  data: TerritoryRecord[];
}

export interface TerritoryLeaderboardRunner {
  rank: number;
  userId: string;
  name: string;
  username: string;
  avatarUrl?: string;
  territoriesCount: number;
  dominanceScore: number;
  totalDefenses: number;
}

export interface RegisteredPlayerRecord {
  userId: string;
  name: string;
  username: string;
  avatarUrl?: string;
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
  isDevMock?: boolean;
  devOtp?: string;
}

async function handleResponse<T>(res: Response): Promise<ApiResponse<T>> {
  const contentType = res.headers.get('content-type');
  if (contentType && contentType.includes('application/json')) {
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.message || `Request failed with status ${res.status}`);
    }
    return data;
  }

  if (!res.ok) {
    const text = await res.text();
    throw new Error(text || `Request failed with status ${res.status}`);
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
      return await handleResponse(res);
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
      return await handleResponse<UserProfile>(res);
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
      return await handleResponse(res);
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
  async getActivities(token: string, page = 1, limit = 50): Promise<ActivityRecord[]> {
    try {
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
  async getSummary(token: string): Promise<ActivitySummary> {
    try {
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
      return await handleResponse(res);
    } catch (err: any) {
      throw formatNetworkError(err);
    }
  },
};

export const leaderboardApi = {
  /**
   * Fetch real community rankings from MongoDB Atlas (never fake data)
   */
  async getLeaderboard(timeframe: 'weekly' | 'allTime' = 'allTime'): Promise<LeaderboardRunner[]> {
    try {
      const res = await apiFetch(`/api/leaderboard?timeframe=${timeframe}`, {
        headers: { 'Content-Type': 'application/json' },
      });
      const json = await handleResponse<LeaderboardRunner[]>(res);
      return json.data || [];
    } catch (err: any) {
      throw formatNetworkError(err);
    }
  },
};

function sanitizeTerritoryRecord(raw: any): TerritoryRecord | null {
  if (!raw || typeof raw !== 'object') return null;

  const rawCenter = raw.center;
  const validCenter =
    rawCenter &&
    typeof rawCenter.latitude === 'number' &&
    typeof rawCenter.longitude === 'number' &&
    Number.isFinite(rawCenter.latitude) &&
    Number.isFinite(rawCenter.longitude);

  let boundary: { latitude: number; longitude: number }[] = [];
  if (Array.isArray(raw.boundary)) {
    boundary = raw.boundary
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
  /**
   * Fetch shared map territories from backend (with response validation)
   */
  async getTerritories(
    minLat?: number,
    maxLat?: number,
    minLng?: number,
    maxLng?: number,
    token?: string
  ): Promise<TerritoryRecord[]> {
    try {
      let path = '/api/territories';
      if (
        minLat !== undefined &&
        maxLat !== undefined &&
        minLng !== undefined &&
        maxLng !== undefined
      ) {
        path += `?minLat=${minLat}&maxLat=${maxLat}&minLng=${minLng}&maxLng=${maxLng}`;
      }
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
    } catch (err: any) {
      throw formatNetworkError(err);
    }
  },

  /**
   * Fetch authenticated runner's territory summary and owned zones
   */
  async getMyTerritories(token: string): Promise<MyTerritoriesSummary> {
    try {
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
        atRiskCount:
          typeof json?.atRiskCount === 'number' && Number.isFinite(json.atRiskCount)
            ? json.atRiskCount
            : null,
        data: validList,
      };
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
      return await handleResponse(res);
    } catch (err: any) {
      throw formatNetworkError(err);
    }
  },

  /**
   * Fetch territory dominance leaderboard
   */
  async getLeaderboard(): Promise<TerritoryLeaderboardRunner[]> {
    try {
      const res = await apiFetch('/api/territories/leaderboard', {
        headers: { 'Content-Type': 'application/json' },
      });
      const json = await handleResponse<TerritoryLeaderboardRunner[]>(res);
      return json.data || [];
    } catch (err: any) {
      throw formatNetworkError(err);
    }
  },

  /**
   * Fetch all genuine registered players with real running distance & territory stats
   */
  async getPlayers(token: string): Promise<TerritoryPlayersResponse> {
    try {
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

export interface EventRecord {
  _id: string;
  title: string;
  type?: string;
  description: string;
  subtitle?: string;
  badgeText?: string;
  rewardText?: string;
  location?: string;
  startDate: string;
  endDate: string;
  revealDate?: string;
  status: 'active' | 'upcoming' | 'completed';
  targetKm?: number;
  targetDistanceMeters?: number;
  registeredUserIds?: string[];
  bannerAccent?: string;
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
   * Fetch all active & upcoming community events
   */
  async getEvents(): Promise<EventRecord[]> {
    try {
      const res = await apiFetch('/api/events', {
        headers: { 'Content-Type': 'application/json' },
      });
      const json = await handleResponse<EventRecord[]>(res);
      return json.data || [];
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
      return (
        json as any
      );
    } catch (err: any) {
      throw formatNetworkError(err);
    }
  },

  /**
   * Register runner for upcoming event
   */
  async registerForEvent(token: string, eventId: string): Promise<any> {
    try {
      const res = await apiFetch(`/api/events/${eventId}/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      });
      return await handleResponse(res);
    } catch (err: any) {
      throw formatNetworkError(err);
    }
  },
};

