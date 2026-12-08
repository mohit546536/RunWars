import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
  Alert,
  Image,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { BottomTabScreenProps } from '@react-navigation/bottom-tabs';
import { CompositeScreenProps, useFocusEffect } from '@react-navigation/native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { MainTabParamList, RootStackParamList } from '../../types/navigation';
import { colors, spacing } from '../../theme/colors';
import { Header } from '../../components/Header';
import { GlowingCard } from '../../components/GlowingCard';
import { TopGamificationBar } from '../../components/TopGamificationBar';
import { useAuth } from '../../context/AuthContext';
import { useRunning } from '../../context/RunningContext';
import { useGamificationSummary } from '../../hooks/useGamificationSummary';
import { eventsApi, EventRecord } from '../../services/api';
import {
  formatShortDate,
  formatTimeRemaining,
  getChallengeTypeLabel,
  getParticipantStatusMeta,
} from '../../utils/eventFormat';

type Props = CompositeScreenProps<
  BottomTabScreenProps<MainTabParamList, 'EventsTab'>,
  NativeStackScreenProps<RootStackParamList>
>;

type EventTabKey = 'live' | 'upcoming' | 'my' | 'completed';

export const EventsScreen: React.FC<Props> = ({ navigation }) => {
  const { token } = useAuth();
  const { finishTrigger } = useRunning();
  const { width: windowWidth } = useWindowDimensions();
  const isDesktop = windowWidth >= 768;

  const {
    streak,
    points,
    unreadNotifications,
    refresh: refreshGamification,
  } = useGamificationSummary(token, finishTrigger);

  const [activeTab, setActiveTab] = useState<EventTabKey>('live');
  const [events, setEvents] = useState<EventRecord[]>([]);
  const [myEvents, setMyEvents] = useState<EventRecord[]>([]);
  const [completedEvents, setCompletedEvents] = useState<EventRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [joiningId, setJoiningId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const fetchAll = useCallback(async () => {
    try {
      setErrorMsg(null);
      const calls: Promise<any>[] = [
        eventsApi.getEvents(token),
        eventsApi.getCompletedEvents(token),
        refreshGamification(),
      ];
      if (token) {
        calls.push(eventsApi.getMyEvents(token));
      }

      const [allRes, completedRes, _gamRes, myRes] = await Promise.allSettled(calls);

      if (allRes.status === 'fulfilled') {
        setEvents(allRes.value);
      } else {
        setErrorMsg(allRes.reason?.message || 'Unable to load events.');
      }

      if (completedRes.status === 'fulfilled') {
        setCompletedEvents(completedRes.value);
      }

      if (myRes && myRes.status === 'fulfilled') {
        setMyEvents(myRes.value);
      } else if (!token) {
        setMyEvents([]);
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [token, refreshGamification]);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  useFocusEffect(
    useCallback(() => {
      fetchAll();
    }, [fetchAll])
  );

  useEffect(() => {
    if (finishTrigger > 0) {
      fetchAll();
    }
  }, [finishTrigger, fetchAll]);

  const onRefresh = () => {
    setRefreshing(true);
    fetchAll();
  };

  const handleJoin = async (event: EventRecord) => {
    if (!token) {
      Alert.alert('Sign In Required', 'Please log in to join challenges.');
      return;
    }
    setJoiningId(event._id);
    try {
      const res = await eventsApi.joinEvent(token, event._id);
      Alert.alert('Challenge Joined', res?.message || `Registered for ${event.title}!`);
      await fetchAll();
    } catch (err: any) {
      Alert.alert('Unable to Join', err?.message || 'Could not join event right now.');
    } finally {
      setJoiningId(null);
    }
  };

  const liveList = events.filter((e) => e.status === 'live' || e.status === 'active');
  const upcomingList = events.filter((e) => e.status === 'upcoming');

  const currentList =
    activeTab === 'live'
      ? liveList
      : activeTab === 'upcoming'
        ? upcomingList
        : activeTab === 'my'
          ? myEvents
          : completedEvents;

  const renderEventCard = (item: EventRecord) => {
    const isLive = item.status === 'live' || item.status === 'active';
    const isUpcoming = item.status === 'upcoming';
    const isCompletedEvent = item.status === 'completed';
    const isCancelled = item.status === 'cancelled';
    const joined = Boolean(item.isJoined || item.myParticipation);
    const part = item.myParticipation;
    const partMeta = getParticipantStatusMeta(part?.completionStatus);
    const countdownText = isCancelled
      ? 'Cancelled'
      : isLive
        ? formatTimeRemaining(item.endDate, 'Ends in')
        : isUpcoming
          ? formatTimeRemaining(item.startDate, 'Starts in')
          : `Ended ${formatShortDate(item.endDate)}`;

    return (
      <GlowingCard
        key={item._id}
        glow={isLive ? 'cyan' : isUpcoming ? 'blue' : 'none'}
        style={styles.card}
      >
        {item.bannerUrl ? (
          <Image
            source={{ uri: item.bannerUrl }}
            style={styles.bannerImage}
            resizeMode="cover"
          />
        ) : null}

        {/* Badges Row */}
        <View style={styles.badgeRow}>
          <View
            style={[
              styles.statusBadge,
              isLive
                ? styles.badgeLive
                : isUpcoming
                  ? styles.badgeUpcoming
                  : isCancelled
                    ? styles.badgeCancelled
                    : styles.badgeCompleted,
            ]}
          >
            {isLive && <View style={styles.livePulseDot} />}
            <Text
              style={[
                styles.statusBadgeText,
                isLive
                  ? { color: '#22C55E' }
                  : isUpcoming
                    ? { color: colors.electricBlue }
                    : isCancelled
                      ? { color: colors.pink }
                      : { color: colors.textSecondary },
              ]}
            >
              {isLive
                ? 'LIVE'
                : isUpcoming
                  ? 'UPCOMING'
                  : isCancelled
                    ? 'CANCELLED'
                    : 'COMPLETED'}
            </Text>
          </View>

          <View style={styles.categoryChip}>
            <Text style={styles.categoryChipText} numberOfLines={1}>
              {item.category || 'Running Challenge'}
            </Text>
          </View>

          {joined && (
            <View style={[styles.participantChip, { backgroundColor: partMeta.bg }]}>
              <Text style={[styles.participantChipText, { color: partMeta.color }]}>
                {partMeta.label}
              </Text>
            </View>
          )}
        </View>

        <TouchableOpacity
          activeOpacity={0.85}
          onPress={() => navigation.navigate('EventDetail', { eventId: item._id })}
        >
          <Text style={styles.eventTitle}>{item.title}</Text>
          <Text style={styles.eventDesc} numberOfLines={2}>
            {item.description}
          </Text>
        </TouchableOpacity>

        {/* Key Challenge Metrics */}
        <View style={styles.metricsGrid}>
          <View style={styles.metricPill}>
            <Ionicons name="flag-outline" size={13} color={colors.neonCyan} />
            <Text style={styles.metricText}>
              {item.challengeType === 'DAILY_RUNNING'
                ? `${item.targetDays || 1} Days (${item.minActivityDistanceKm || 0.5} km/day)`
                : `${item.targetDistanceKm || 5} km Goal`}
            </Text>
          </View>

          <View style={styles.metricPillGold}>
            <Text style={styles.starIcon}>⭐</Text>
            <Text style={styles.metricTextGold}>+{item.rewardPoints ?? 100} Points</Text>
          </View>
        </View>

        <View style={styles.metaFooterRow}>
          <View style={styles.metaItem}>
            <Ionicons name="time-outline" size={13} color={colors.textSecondary} />
            <Text style={styles.metaText}>{countdownText}</Text>
          </View>
          <View style={styles.metaItem}>
            <Ionicons name="people-outline" size={13} color={colors.textSecondary} />
            <Text style={styles.metaText}>
              {item.participantCount ?? 0}
              {item.maxParticipants ? `/${item.maxParticipants}` : ''} joined
            </Text>
          </View>
          <Text style={styles.typeTag}>{getChallengeTypeLabel(item.challengeType)}</Text>
        </View>

        {/* Personal Progress Bar when joined */}
        {joined && part && (
          <View style={styles.progressSection}>
            <View style={styles.progressHeader}>
              <Text style={styles.progressLabel}>
                Your Progress: {part.totalDistanceKm.toFixed(2)} km
                {item.challengeType === 'DAILY_RUNNING'
                  ? ` · ${part.qualifyingDaysCount}/${item.targetDays || 1} days`
                  : ` / ${item.targetDistanceKm || 5} km`}
              </Text>
              <Text style={styles.progressPct}>{part.progressPercentage}%</Text>
            </View>
            <View style={styles.progressTrack}>
              <View
                style={[
                  styles.progressFill,
                  {
                    width: `${Math.min(100, Math.max(0, part.progressPercentage))}%`,
                    backgroundColor:
                      part.completionStatus === 'completed'
                        ? '#22C55E'
                        : part.completionStatus === 'expired'
                          ? colors.pink
                          : colors.neonCyan,
                  },
                ]}
              />
            </View>
          </View>
        )}

        {/* Completed Results Block */}
        {isCompletedEvent && (
          <View style={styles.resultsBox}>
            <View style={styles.resultRow}>
              <Ionicons name="trophy" size={14} color={colors.gold} />
              <Text style={styles.resultText}>
                {item.winner
                  ? `Winner: ${item.winner.fullName} (@${item.winner.username}) · ${item.winner.totalDistanceKm.toFixed(2)} km`
                  : 'No qualifying winner recorded'}
              </Text>
            </View>
            {typeof item.myPosition === 'number' && (
              <Text style={styles.myResultSub}>
                Your Rank: #{item.myPosition}
                {part?.rewardAwarded
                  ? ` · Earned +${part.pointsEarned} pts (${formatShortDate(part.completedAt)})`
                  : part?.completionStatus === 'expired'
                    ? ' · Challenge target not completed'
                    : ''}
              </Text>
            )}
          </View>
        )}

        {/* Action Buttons */}
        <View style={styles.actionRow}>
          {!joined && item.registrationOpen && !isCompletedEvent && !isCancelled && (
            <TouchableOpacity
              style={styles.primaryActionBtn}
              onPress={() => handleJoin(item)}
              disabled={joiningId === item._id}
              activeOpacity={0.85}
            >
              {joiningId === item._id ? (
                <ActivityIndicator size="small" color="#070B1B" />
              ) : (
                <>
                  <Ionicons name="flash" size={15} color="#070B1B" />
                  <Text style={styles.primaryActionText}>Join Event</Text>
                </>
              )}
            </TouchableOpacity>
          )}

          <TouchableOpacity
            style={styles.secondaryActionBtn}
            onPress={() => navigation.navigate('EventDetail', { eventId: item._id })}
            activeOpacity={0.8}
          >
            <Text style={styles.secondaryActionText}>
              {joined ? 'View Progress' : 'View Details'}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.leaderboardIconBtn}
            onPress={() =>
              navigation.navigate('EventLeaderboard', {
                eventId: item._id,
                eventTitle: item.title,
              })
            }
            activeOpacity={0.8}
          >
            <Ionicons name="podium-outline" size={16} color={colors.neonCyan} />
            <Text style={styles.leaderboardBtnText}>Leaderboard</Text>
          </TouchableOpacity>
        </View>
      </GlowingCard>
    );
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
      <ScrollView
        contentContainerStyle={[styles.scrollContent, isDesktop && styles.desktopContainer]}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colors.neonCyan}
            colors={[colors.neonCyan]}
          />
        }
        showsVerticalScrollIndicator={false}
      >
        <Header
          title="Live Events & Challenges"
          subtitle="Compete with GPS runs, track progress, and earn points"
        />

        <TopGamificationBar
          currentStreak={streak?.currentStreak ?? 0}
          ranToday={streak?.ranToday}
          pointsBalance={points?.balance ?? 0}
          unreadCount={unreadNotifications}
          onPressStreak={() => navigation.navigate('StreakDetails')}
          onPressPoints={() => navigation.navigate('PointsHistory')}
          onPressNotifications={() => navigation.navigate('Notifications')}
        />

        {/* Sub-navigation Tabs */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.tabsRow}
        >
          {(
            [
              { key: 'live', label: `Live (${liveList.length})` },
              { key: 'upcoming', label: `Upcoming (${upcomingList.length})` },
              { key: 'my', label: `My Challenges (${myEvents.length})` },
              { key: 'completed', label: `Completed (${completedEvents.length})` },
            ] as const
          ).map((tab) => {
            const active = activeTab === tab.key;
            return (
              <TouchableOpacity
                key={tab.key}
                style={[styles.tabPill, active && styles.tabPillActive]}
                onPress={() => setActiveTab(tab.key)}
                activeOpacity={0.8}
              >
                <Text style={[styles.tabText, active && styles.tabTextActive]}>
                  {tab.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {loading ? (
          <View style={styles.centerBox}>
            <ActivityIndicator size="large" color={colors.neonCyan} />
            <Text style={styles.loadingText}>Loading live events...</Text>
          </View>
        ) : errorMsg ? (
          <GlowingCard style={styles.emptyCard}>
            <Ionicons name="cloud-offline-outline" size={32} color={colors.pink} />
            <Text style={styles.emptyTitle}>Connection Issue</Text>
            <Text style={styles.emptySub}>{errorMsg}</Text>
            <TouchableOpacity style={styles.retryBtn} onPress={fetchAll}>
              <Text style={styles.retryBtnText}>Retry</Text>
            </TouchableOpacity>
          </GlowingCard>
        ) : currentList.length === 0 ? (
          <GlowingCard style={styles.emptyCard}>
            <Ionicons
              name={
                activeTab === 'live'
                  ? 'flame-outline'
                  : activeTab === 'upcoming'
                    ? 'calendar-outline'
                    : activeTab === 'my'
                      ? 'ribbon-outline'
                      : 'trophy-outline'
              }
              size={34}
              color={colors.neonCyan}
            />
            <Text style={styles.emptyTitle}>
              {activeTab === 'live'
                ? 'No Live Events Right Now'
                : activeTab === 'upcoming'
                  ? 'No Upcoming Events Scheduled'
                  : activeTab === 'my'
                    ? 'No Challenges Joined Yet'
                    : 'No Completed Events Yet'}
            </Text>
            <Text style={styles.emptySub}>
              {activeTab === 'my'
                ? 'Join a live or upcoming challenge to start tracking GPS runs toward rewards.'
                : 'New community challenges published by RunWars admins will appear here automatically.'}
            </Text>
          </GlowingCard>
        ) : (
          <View style={styles.listStack}>{currentList.map(renderEventCard)}</View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.background,
  },
  scrollContent: {
    paddingHorizontal: spacing.md,
    paddingBottom: 36,
  },
  desktopContainer: {
    maxWidth: 760,
    alignSelf: 'center',
    width: '100%',
  },
  tabsRow: {
    flexDirection: 'row',
    gap: 8,
    paddingVertical: 4,
    marginBottom: 14,
  },
  tabPill: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
  },
  tabPillActive: {
    backgroundColor: colors.neonCyan,
    borderColor: colors.neonCyan,
  },
  tabText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  tabTextActive: {
    color: '#070B1B',
    fontWeight: '900',
  },
  listStack: {
    gap: 14,
  },
  card: {
    padding: 16,
  },
  bannerImage: {
    width: '100%',
    height: 130,
    borderRadius: 14,
    marginBottom: 12,
    backgroundColor: colors.backgroundElevated,
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 10,
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 10,
    gap: 5,
  },
  badgeLive: {
    backgroundColor: 'rgba(34, 197, 94, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(34, 197, 94, 0.45)',
  },
  badgeUpcoming: {
    backgroundColor: 'rgba(57, 140, 255, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(57, 140, 255, 0.45)',
  },
  badgeCompleted: {
    backgroundColor: 'rgba(170, 180, 208, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(170, 180, 208, 0.35)',
  },
  badgeCancelled: {
    backgroundColor: 'rgba(255, 84, 126, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(255, 84, 126, 0.45)',
  },
  livePulseDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: '#22C55E',
  },
  statusBadgeText: {
    fontSize: 10.5,
    fontWeight: '900',
    letterSpacing: 0.6,
  },
  categoryChip: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 10,
    backgroundColor: 'rgba(167, 107, 255, 0.16)',
    maxWidth: 170,
  },
  categoryChipText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: colors.purple,
  },
  participantChip: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 10,
  },
  participantChipText: {
    fontSize: 10.5,
    fontWeight: '800',
  },
  eventTitle: {
    fontSize: 18,
    fontWeight: '900',
    color: colors.textPrimary,
    marginBottom: 5,
  },
  eventDesc: {
    fontSize: 13.5,
    color: colors.textSecondary,
    lineHeight: 19,
    marginBottom: 12,
  },
  metricsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 10,
  },
  metricPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(39, 232, 255, 0.1)',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  metricText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  metricPillGold: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(255, 212, 71, 0.14)',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  starIcon: {
    fontSize: 12,
  },
  metricTextGold: {
    fontSize: 12,
    fontWeight: '800',
    color: colors.gold,
  },
  metaFooterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 12,
    marginBottom: 12,
  },
  metaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  metaText: {
    fontSize: 11.5,
    color: colors.textSecondary,
    fontWeight: '600',
  },
  typeTag: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.textMuted,
    marginLeft: 'auto',
  },
  progressSection: {
    backgroundColor: colors.backgroundElevated,
    borderRadius: 12,
    padding: 10,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    marginBottom: 12,
  },
  progressHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  progressLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  progressPct: {
    fontSize: 12,
    fontWeight: '900',
    color: colors.neonCyan,
  },
  progressTrack: {
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.surfaceBorder,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 4,
  },
  resultsBox: {
    backgroundColor: 'rgba(255, 212, 71, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255, 212, 71, 0.28)',
    borderRadius: 12,
    padding: 10,
    marginBottom: 12,
  },
  resultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  resultText: {
    fontSize: 12.5,
    fontWeight: '800',
    color: colors.textPrimary,
    flex: 1,
  },
  myResultSub: {
    fontSize: 11.5,
    color: colors.gold,
    fontWeight: '700',
    marginTop: 4,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  primaryActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.neonCyan,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 12,
  },
  primaryActionText: {
    fontSize: 13,
    fontWeight: '900',
    color: '#070B1B',
  },
  secondaryActionBtn: {
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
  },
  secondaryActionText: {
    fontSize: 12.5,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  leaderboardIconBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(39, 232, 255, 0.1)',
    borderWidth: 1,
    borderColor: 'rgba(39, 232, 255, 0.35)',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    marginLeft: 'auto',
  },
  leaderboardBtnText: {
    fontSize: 12,
    fontWeight: '800',
    color: colors.neonCyan,
  },
  centerBox: {
    paddingVertical: 48,
    alignItems: 'center',
    gap: 10,
  },
  loadingText: {
    color: colors.textSecondary,
    fontSize: 13,
  },
  emptyCard: {
    padding: 28,
    alignItems: 'center',
    gap: 8,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.textPrimary,
    marginTop: 6,
  },
  emptySub: {
    fontSize: 13,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 19,
  },
  retryBtn: {
    marginTop: 8,
    paddingHorizontal: 18,
    paddingVertical: 9,
    borderRadius: 12,
    backgroundColor: colors.neonCyan,
  },
  retryBtnText: {
    fontSize: 13,
    fontWeight: '900',
    color: '#070B1B',
  },
});
