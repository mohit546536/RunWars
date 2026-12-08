import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../types/navigation';
import { colors, spacing } from '../../theme/colors';
import { GlowingCard } from '../../components/GlowingCard';
import { useAuth } from '../../context/AuthContext';
import { streakApi, StreakSnapshotData } from '../../services/api';

type Props = NativeStackScreenProps<RootStackParamList, 'StreakDetails'>;

function buildCalendarDays(todayKey: string, qualifyingDates: string[]) {
  const set = new Set(qualifyingDates);
  const parts = todayKey.split('-').map(Number);
  if (parts.length !== 3) return [];
  const todayUtc = Date.UTC(parts[0], parts[1] - 1, parts[2], 12, 0, 0);

  const days: { key: string; dayNum: string; label: string; qualified: boolean; isToday: boolean }[] = [];
  for (let offset = 27; offset >= 0; offset--) {
    const dt = new Date(todayUtc - offset * 24 * 60 * 60 * 1000);
    const key = dt.toISOString().slice(0, 10);
    days.push({
      key,
      dayNum: String(dt.getUTCDate()),
      label: dt.toLocaleDateString(undefined, { weekday: 'short', timeZone: 'UTC' }).slice(0, 1),
      qualified: set.has(key),
      isToday: offset === 0,
    });
  }
  return days;
}

export const StreakDetailsScreen: React.FC<Props> = ({ navigation }) => {
  const { token } = useAuth();
  const [streak, setStreak] = useState<StreakSnapshotData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadStreak = useCallback(async () => {
    if (!token) {
      setLoading(false);
      setRefreshing(false);
      return;
    }
    try {
      setErrorMsg(null);
      const res = await streakApi.getStreak(token);
      setStreak(res);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to load daily streak.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [token]);

  useEffect(() => {
    loadStreak();
  }, [loadStreak]);

  const calendarDays = streak
    ? buildCalendarDays(streak.todayKey, streak.qualifyingRunDates)
    : [];
  const calendarWeeks = [0, 7, 14, 21].map((start) =>
    calendarDays.slice(start, start + 7)
  );

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
      <View style={styles.navBar}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
          <Ionicons name="arrow-back" size={22} color={colors.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.navTitle}>Daily Running Streak</Text>
        <View style={{ width: 38 }} />
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color="#FF8A4C" />
        </View>
      ) : errorMsg ? (
        <View style={styles.errorContainer}>
          <GlowingCard style={styles.errorCard}>
            <Ionicons name="cloud-offline-outline" size={34} color={colors.pink} />
            <Text style={styles.errorTitle}>Unable to Load Streak</Text>
            <Text style={styles.errorSub}>{errorMsg}</Text>
            <TouchableOpacity
              style={styles.retryBtn}
              onPress={() => {
                setLoading(true);
                loadStreak();
              }}
            >
              <Text style={styles.retryBtnText}>Retry</Text>
            </TouchableOpacity>
          </GlowingCard>
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.content}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                loadStreak();
              }}
              tintColor="#FF8A4C"
            />
          }
        >
          <GlowingCard glow="cyan" style={styles.heroCard}>
            <Text style={styles.fireEmoji}>🔥</Text>
            <Text style={styles.streakNum}>{streak?.currentStreak ?? 0} Day Streak</Text>
            <Text style={styles.bestBadge}>🏆 Longest Streak: {streak?.longestStreak ?? 0} Days</Text>

            <View
              style={[
                styles.statusPill,
                {
                  backgroundColor: streak?.ranToday
                    ? 'rgba(34, 197, 94, 0.16)'
                    : 'rgba(255, 138, 76, 0.16)',
                  borderColor: streak?.ranToday ? '#22C55E' : '#FF8A4C',
                },
              ]}
            >
              <Text
                style={[
                  styles.statusText,
                  { color: streak?.ranToday ? '#22C55E' : '#FF8A4C' },
                ]}
              >
                {streak?.ranToday
                  ? 'Today’s qualifying run completed!'
                  : `Run at least ${streak?.minDistanceKm ?? 0.5} km via GPS today`}
              </Text>
            </View>
          </GlowingCard>

          <GlowingCard style={styles.calendarCard}>
            <Text style={styles.sectionTitle}>Last 28 Days Activity Calendar</Text>
            <View style={styles.weeksStack}>
              {calendarWeeks.map((week, rowIdx) => (
                <View key={rowIdx} style={styles.weekRow}>
                  {week.map((d) => (
                    <View
                      key={d.key}
                      style={[
                        styles.dayCell,
                        d.qualified && styles.dayCellQualified,
                        d.isToday && styles.dayCellToday,
                      ]}
                    >
                      <Text style={styles.dayLetter} numberOfLines={1}>
                        {d.label}
                      </Text>
                      <Text
                        style={[
                          styles.dayNumber,
                          d.qualified && { color: '#070B1B', fontWeight: '900' },
                        ]}
                      >
                        {d.dayNum}
                      </Text>
                    </View>
                  ))}
                </View>
              ))}
            </View>
          </GlowingCard>

          <GlowingCard style={styles.rulesCard}>
            <Text style={styles.sectionTitle}>Streak Rules</Text>
            <Text style={styles.ruleLine}>
              • Complete at least {streak?.minDistanceKm ?? 0.5} km in a valid GPS-tracked outdoor run to earn your daily streak.
            </Text>
            <Text style={styles.ruleLine}>
              • Multiple runs in the same calendar day strengthen your distance, while your streak increments once per day ({streak?.timezone || 'Asia/Kolkata'}).
            </Text>
            <Text style={styles.ruleLine}>
              • Missing a full calendar day resets your Current Streak to 0 while permanently preserving your Longest Streak record.
            </Text>
            <Text style={styles.ruleLine}>
              • Manual or discarded runs never count toward streaks.
            </Text>
          </GlowingCard>

          {!streak?.ranToday && (
            <TouchableOpacity
              style={styles.runBtn}
              onPress={() => navigation.navigate('RunningMap')}
            >
              <Ionicons name="navigate" size={18} color="#070B1B" />
              <Text style={styles.runBtnText}>Start GPS Run Now</Text>
            </TouchableOpacity>
          )}
        </ScrollView>
      )}
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.background,
  },
  navBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.surfaceBorder,
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  navTitle: {
    fontSize: 17,
    fontWeight: '900',
    color: colors.textPrimary,
  },
  center: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  content: {
    padding: spacing.md,
    gap: 14,
    paddingBottom: 36,
  },
  heroCard: {
    padding: 20,
    alignItems: 'center',
  },
  fireEmoji: {
    fontSize: 36,
  },
  streakNum: {
    fontSize: 28,
    fontWeight: '900',
    color: colors.textPrimary,
    marginTop: 4,
  },
  bestBadge: {
    fontSize: 13.5,
    fontWeight: '800',
    color: colors.gold,
    marginTop: 4,
  },
  statusPill: {
    marginTop: 12,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 14,
    borderWidth: 1,
  },
  statusText: {
    fontSize: 12.5,
    fontWeight: '800',
    textAlign: 'center',
  },
  calendarCard: {
    padding: 16,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '900',
    color: colors.textPrimary,
    marginBottom: 10,
  },
  weeksStack: {
    gap: 6,
  },
  weekRow: {
    flexDirection: 'row',
    gap: 5,
    width: '100%',
  },
  dayCell: {
    flex: 1,
    minWidth: 0,
    aspectRatio: 0.88,
    borderRadius: 10,
    backgroundColor: colors.backgroundElevated,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorContainer: {
    padding: spacing.md,
  },
  errorCard: {
    padding: 26,
    alignItems: 'center',
    gap: 8,
  },
  errorTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.textPrimary,
    marginTop: 4,
  },
  errorSub: {
    fontSize: 13,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 19,
  },
  retryBtn: {
    marginTop: 8,
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: colors.neonCyan,
  },
  retryBtnText: {
    fontSize: 13.5,
    fontWeight: '900',
    color: '#070B1B',
  },
  dayCellQualified: {
    backgroundColor: '#FF8A4C',
    borderColor: '#FF8A4C',
  },
  dayCellToday: {
    borderWidth: 2,
    borderColor: colors.neonCyan,
  },
  dayLetter: {
    fontSize: 9,
    color: colors.textSecondary,
    fontWeight: '700',
  },
  dayNumber: {
    fontSize: 12,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  rulesCard: {
    padding: 16,
    gap: 6,
  },
  ruleLine: {
    fontSize: 12.5,
    color: colors.textSecondary,
    lineHeight: 18,
  },
  runBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.neonCyan,
    borderRadius: 14,
    paddingVertical: 14,
  },
  runBtnText: {
    fontSize: 15,
    fontWeight: '900',
    color: '#070B1B',
  },
});
