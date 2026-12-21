import { useState, useCallback, useEffect } from 'react';
import {
  pointsApi,
  streakApi,
  notificationsApi,
  PointsSummary,
  StreakSnapshotData,
  CacheReadOptions,
} from '../services/api';

export interface GamificationSummaryOptions {
  includePoints?: boolean;
  autoFetch?: boolean;
}

export interface GamificationSummaryState {
  streak: StreakSnapshotData | null;
  points: PointsSummary | null;
  unreadNotifications: number;
  loading: boolean;
  refresh: (options?: CacheReadOptions) => Promise<void>;
}

/**
 * Loads live Streak, optional Points balance, and Unread Notifications count from the backend.
 * Callers that coordinate their own fetch lifecycle (e.g. HomeScreen) can pass `autoFetch: false`
 * to prevent duplicate mount requests.
 */
export function useGamificationSummary(
  token: string | null | undefined,
  refreshTrigger = 0,
  options?: GamificationSummaryOptions
): GamificationSummaryState {
  const includePoints = options?.includePoints ?? true;
  const autoFetch = options?.autoFetch ?? true;

  const [streak, setStreak] = useState<StreakSnapshotData | null>(null);
  const [points, setPoints] = useState<PointsSummary | null>(null);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [loading, setLoading] = useState(false);

  const refresh = useCallback(
    async (readOptions?: CacheReadOptions) => {
      if (!token) {
        setStreak(null);
        setPoints(null);
        setUnreadNotifications(0);
        return;
      }
      setLoading(true);
      try {
        const [streakRes, notifRes, pointsRes] = await Promise.allSettled([
          streakApi.getStreak(token, readOptions),
          notificationsApi.getNotifications(token, readOptions),
          includePoints ? pointsApi.getBalance(token, readOptions) : Promise.resolve(null),
        ]);

        if (streakRes.status === 'fulfilled') {
          setStreak(streakRes.value);
        }
        if (notifRes.status === 'fulfilled') {
          setUnreadNotifications(notifRes.value.unreadCount || 0);
        }
        if (includePoints && pointsRes.status === 'fulfilled' && pointsRes.value) {
          setPoints(pointsRes.value);
        }
      } finally {
        setLoading(false);
      }
    },
    [token, includePoints]
  );

  useEffect(() => {
    if (!autoFetch) return;
    refresh();
  }, [autoFetch, refresh, refreshTrigger]);

  return {
    streak,
    points,
    unreadNotifications,
    loading,
    refresh,
  };
}
