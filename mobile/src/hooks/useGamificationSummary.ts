import { useState, useCallback, useEffect } from 'react';
import {
  pointsApi,
  streakApi,
  notificationsApi,
  PointsSummary,
  StreakSnapshotData,
} from '../services/api';

export interface GamificationSummaryState {
  streak: StreakSnapshotData | null;
  points: PointsSummary | null;
  unreadNotifications: number;
  loading: boolean;
  refresh: () => Promise<void>;
}

/**
 * Loads live Streak, Points balance, and Unread Notifications count from the backend.
 */
export function useGamificationSummary(
  token: string | null | undefined,
  refreshTrigger = 0
): GamificationSummaryState {
  const [streak, setStreak] = useState<StreakSnapshotData | null>(null);
  const [points, setPoints] = useState<PointsSummary | null>(null);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [loading, setLoading] = useState(false);

  const refresh = useCallback(async () => {
    if (!token) {
      setStreak(null);
      setPoints(null);
      setUnreadNotifications(0);
      return;
    }
    setLoading(true);
    try {
      const [streakRes, pointsRes, notifRes] = await Promise.allSettled([
        streakApi.getStreak(token),
        pointsApi.getBalance(token),
        notificationsApi.getNotifications(token),
      ]);

      if (streakRes.status === 'fulfilled') {
        setStreak(streakRes.value);
      }
      if (pointsRes.status === 'fulfilled') {
        setPoints(pointsRes.value);
      }
      if (notifRes.status === 'fulfilled') {
        setUnreadNotifications(notifRes.value.unreadCount || 0);
      }
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    refresh();
  }, [refresh, refreshTrigger]);

  return {
    streak,
    points,
    unreadNotifications,
    loading,
    refresh,
  };
}
