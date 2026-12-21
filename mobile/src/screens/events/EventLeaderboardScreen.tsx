import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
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
import { PlayerAvatar } from '../../components/PlayerAvatar';
import { useAuth } from '../../context/AuthContext';
import { eventsApi, EventLeaderboardResponse, EventLeaderboardRow } from '../../services/api';
import { getParticipantStatusMeta } from '../../utils/eventFormat';

type Props = NativeStackScreenProps<RootStackParamList, 'EventLeaderboard'>;

export const EventLeaderboardScreen: React.FC<Props> = ({ route, navigation }) => {
  const { eventId, eventTitle } = route.params;
  const { token } = useAuth();

  const [data, setData] = useState<EventLeaderboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadLeaderboard = useCallback(async () => {
    try {
      setErrorMsg(null);
      const res = await eventsApi.getEventLeaderboard(eventId, token);
      setData(res);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to load event leaderboard.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [eventId, token]);

  useEffect(() => {
    loadLeaderboard();
  }, [loadLeaderboard]);

  const onRefresh = () => {
    setRefreshing(true);
    loadLeaderboard();
  };

  const renderRow = ({ item }: { item: EventLeaderboardRow }) => {
    const statusMeta = getParticipantStatusMeta(item.completionStatus);
    const medalColor =
      item.rank === 1
        ? colors.gold
        : item.rank === 2
          ? '#E2E8F0'
          : item.rank === 3
            ? '#FB923C'
            : colors.textSecondary;

    return (
      <GlowingCard
        glow={item.isCurrentUser ? 'green' : 'none'}
        style={[styles.rowCard, item.isCurrentUser && styles.myRowCard]}
      >
        <View style={styles.rankCol}>
          <Text style={[styles.rankNum, { color: medalColor }]}>#{item.rank}</Text>
        </View>

        <PlayerAvatar name={item.fullName} avatarUrl={item.avatarUrl} size={40} />

        <View style={styles.infoCol}>
          <Text style={styles.runnerName} numberOfLines={1}>
            {item.fullName} {item.isCurrentUser ? '(You)' : ''}
          </Text>
          <Text style={styles.runnerHandle} numberOfLines={1}>
            @{item.username} · {item.qualifyingRunsCount} runs
          </Text>
          <View style={[styles.statusChip, { backgroundColor: statusMeta.bg }]}>
            <Text style={[styles.statusChipText, { color: statusMeta.color }]}>
              {statusMeta.label} · {item.progressPercentage}%
            </Text>
          </View>
        </View>

        <View style={styles.rightCol}>
          <Text style={styles.distanceText}>{item.totalDistanceKm.toFixed(2)} km</Text>
          {item.rewardAwarded && (
            <Text style={styles.pointsText}>+{item.pointsEarned} pts</Text>
          )}
        </View>
      </GlowingCard>
    );
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
      <View style={styles.navBar}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
          <Ionicons name="arrow-back" size={22} color={colors.textPrimary} />
        </TouchableOpacity>
        <View style={{ flex: 1, marginLeft: 10 }}>
          <Text style={styles.navTitle} numberOfLines={1}>
            {data?.event?.title || eventTitle || 'Event Leaderboard'}
          </Text>
          <Text style={styles.navSub}>
            {data?.participantCount ?? 0} participants · Goal {data?.event?.targetDistanceKm ?? '-'} km
          </Text>
        </View>
      </View>

      {data?.myStanding && (
        <View style={styles.myStandingWrap}>
          <GlowingCard glow="green" style={styles.myStandingCard}>
            <Text style={styles.myStandingLabel}>
              Your Rank: #{data.myStanding.rank} · {data.myStanding.totalDistanceKm.toFixed(2)} km (
              {data.myStanding.progressPercentage}%)
            </Text>
          </GlowingCard>
        </View>
      )}

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={colors.neonGreen} />
        </View>
      ) : errorMsg ? (
        <View style={styles.errorWrap}>
          <GlowingCard style={styles.emptyCard}>
            <Ionicons name="cloud-offline-outline" size={34} color={colors.pink} />
            <Text style={styles.emptyTitle}>Connection Issue</Text>
            <Text style={styles.emptySub}>{errorMsg}</Text>
            <TouchableOpacity
              style={styles.retryBtn}
              onPress={() => {
                setLoading(true);
                loadLeaderboard();
              }}
            >
              <Text style={styles.retryBtnText}>Retry</Text>
            </TouchableOpacity>
          </GlowingCard>
        </View>
      ) : (
        <FlatList
          data={data?.leaderboard || []}
          keyExtractor={(item) => item.userId}
          renderItem={renderRow}
          contentContainerStyle={styles.listContent}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={colors.neonGreen}
            />
          }
          ListEmptyComponent={
            <GlowingCard style={styles.emptyCard}>
              <Ionicons name="podium-outline" size={32} color={colors.textSecondary} />
              <Text style={styles.emptyTitle}>No Participants Yet</Text>
              <Text style={styles.emptySub}>
                Be the first runner to join and record a qualifying GPS run!
              </Text>
            </GlowingCard>
          }
        />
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
    fontSize: 16.5,
    fontWeight: '900',
    color: colors.textPrimary,
  },
  navSub: {
    fontSize: 11.5,
    color: colors.textSecondary,
    marginTop: 1,
  },
  myStandingWrap: {
    paddingHorizontal: spacing.md,
    paddingTop: 12,
  },
  myStandingCard: {
    padding: 12,
    alignItems: 'center',
  },
  myStandingLabel: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.neonGreen,
  },
  center: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  listContent: {
    padding: spacing.md,
    gap: 10,
    paddingBottom: 32,
  },
  rowCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    gap: 10,
  },
  myRowCard: {
    borderColor: colors.neonGreen,
  },
  rankCol: {
    width: 36,
    alignItems: 'center',
  },
  rankNum: {
    fontSize: 15,
    fontWeight: '900',
  },
  infoCol: {
    flex: 1,
  },
  runnerName: {
    fontSize: 14,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  runnerHandle: {
    fontSize: 11.5,
    color: colors.textSecondary,
    marginTop: 1,
  },
  statusChip: {
    alignSelf: 'flex-start',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 8,
    marginTop: 4,
  },
  statusChipText: {
    fontSize: 10,
    fontWeight: '800',
  },
  rightCol: {
    alignItems: 'flex-end',
  },
  distanceText: {
    fontSize: 14.5,
    fontWeight: '900',
    color: colors.textPrimary,
  },
  pointsText: {
    fontSize: 11.5,
    fontWeight: '800',
    color: colors.gold,
    marginTop: 2,
  },
  emptyCard: {
    padding: 28,
    alignItems: 'center',
    gap: 8,
  },
  emptyTitle: {
    fontSize: 15.5,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  emptySub: {
    fontSize: 13,
    color: colors.textSecondary,
    textAlign: 'center',
  },
  errorWrap: {
    padding: spacing.md,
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
    color: '#050708',
  },
});
