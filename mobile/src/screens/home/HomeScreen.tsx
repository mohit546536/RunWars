import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Animated,
  RefreshControl,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { BottomTabScreenProps } from '@react-navigation/bottom-tabs';
import { CompositeScreenProps, useFocusEffect } from '@react-navigation/native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { MainTabParamList, RootStackParamList } from '../../types/navigation';
import { colors, shadows } from '../../theme/colors';
import { StatTile } from '../../components/StatTile';
import { GlowingCard } from '../../components/GlowingCard';
import { NeonButton } from '../../components/NeonButton';
import { PlayerAvatar } from '../../components/PlayerAvatar';
import { SectionHeader } from '../../components/SectionHeader';
import { ActivityCard } from '../../components/ActivityCard';
import { TerritoryMapView } from '../../components/territory/TerritoryMapView';
import { useAuth } from '../../context/AuthContext';
import { useRunning } from '../../context/RunningContext';
import { TopGamificationBar } from '../../components/TopGamificationBar';
import { useGamificationSummary } from '../../hooks/useGamificationSummary';
import {
  activitiesApi,
  ActivitySummary,
  territoryApi,
  MyTerritoriesSummary,
} from '../../services/api';
import {
  EnrichedTerritoryRecord,
  calculateTerritoryAreaKm2,
} from '../../utils/territory';

type Props = CompositeScreenProps<
  BottomTabScreenProps<MainTabParamList, 'HomeTab'>,
  NativeStackScreenProps<RootStackParamList>
>;

export const HomeScreen: React.FC<Props> = ({ navigation }) => {
  const { user, token } = useAuth();
  const { isRunning, isPaused, distanceKm, elapsedSeconds, finishTrigger } = useRunning();
  const {
    streak,
    points,
    unreadNotifications,
    refresh: refreshGamification,
  } = useGamificationSummary(token, finishTrigger);
  const { width: windowWidth } = useWindowDimensions();
  const isDesktop = windowWidth >= 768;

  const [summary, setSummary] = useState<ActivitySummary | null>(null);
  const [territorySummary, setTerritorySummary] = useState<MyTerritoriesSummary | null>(null);
  const [worldTerritories, setWorldTerritories] = useState<EnrichedTerritoryRecord[]>([]);
  const [territoryError, setTerritoryError] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);

  // Entrance animations
  const fadeAnim = useRef(new Animated.Value(0)).current;
  const slideAnim = useRef(new Animated.Value(15)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.timing(fadeAnim, {
        toValue: 1,
        duration: 400,
        useNativeDriver: true,
      }),
      Animated.timing(slideAnim, {
        toValue: 0,
        duration: 400,
        useNativeDriver: true,
      }),
    ]).start();
  }, []);

  const loadData = useCallback(async () => {
    if (!token) {
      setIsLoading(false);
      return;
    }
    try {
      const [activityRes, territoryRes, worldRes] = await Promise.allSettled([
        activitiesApi.getSummary(token),
        territoryApi.getMyTerritories(token),
        territoryApi.getTerritories(undefined, undefined, undefined, undefined, token),
        refreshGamification(),
      ]);

      if (activityRes.status === 'fulfilled') {
        setSummary(activityRes.value);
      } else {
        console.warn('[HomeScreen] Error loading activity summary:', activityRes.reason);
      }

      if (territoryRes.status === 'fulfilled') {
        setTerritorySummary(territoryRes.value);
        setTerritoryError(false);
      } else {
        console.warn('[HomeScreen] Error loading territory summary:', territoryRes.reason);
        setTerritorySummary(null);
        setTerritoryError(true);
      }

      if (worldRes.status === 'fulfilled' && Array.isArray(worldRes.value)) {
        setWorldTerritories(
          worldRes.value
            .filter(
              (item) =>
                Boolean(item.ownerId && item.ownerId.trim().length > 0) &&
                item.status !== 'unclaimed' &&
                item.ownerUsername !== 'unclaimed'
            )
            .map((item) => ({
              ...item,
              areaKm2: calculateTerritoryAreaKm2(item),
            }))
        );
      } else {
        setWorldTerritories([]);
      }
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [token]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useFocusEffect(
    useCallback(() => {
      loadData();
    }, [loadData])
  );

  // Automatically refresh home summary when a run finishes or deletes
  useEffect(() => {
    if (finishTrigger > 0) {
      loadData();
    }
  }, [finishTrigger, loadData]);

  const onRefresh = () => {
    setIsRefreshing(true);
    loadData();
  };

  // Safe genuine data defaults
  const todayDistance = summary?.today.distanceKm ?? 0;
  const todayCalories = summary?.today.calories ?? 0;
  const todayDuration = summary?.today.durationMinutes ?? 0;
  const weekDistance = summary?.week.distanceKm ?? 0;
  const weekRunsCount = summary?.week.runsCount ?? 0;
  const weeklyDays = summary?.week.days ?? [];
  const recentRun = summary?.recentRun ?? null;
  const allTimeKm = summary?.allTime.totalKm ?? 0;
  const allTimeRuns = summary?.allTime.totalRuns ?? 0;
  const allTimeCalories = summary?.allTime.totalCalories ?? 0;
  const allTimePace = summary?.allTime.avgPace ?? "0'00\"";

  const currentUserId = user?.id || user?._id;
  const elapsedFormatted = `${Math.floor(elapsedSeconds / 60)}:${(elapsedSeconds % 60)
    .toString()
    .padStart(2, '0')}`;

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
      <ScrollView
        contentContainerStyle={[styles.scrollContent, isDesktop && styles.scrollContentDesktop]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={onRefresh}
            tintColor={colors.neonCyan}
            colors={[colors.neonCyan]}
          />
        }
      >
        <Animated.View
          style={[
            styles.containerWrapper,
            isDesktop && styles.containerWrapperDesktop,
            {
              opacity: fadeAnim,
              transform: [{ translateY: slideAnim }],
            },
          ]}
        >
          {/* A. Top Player Header Bar */}
          <View style={styles.topHeader}>
            <View style={styles.playerIdentity}>
              <PlayerAvatar
                name={user?.fullName}
                avatarUrl={user?.avatarUrl}
                gender={user?.gender}
                size={50}
                tone="purple"
              />
              <View style={styles.playerNameWrap}>
                <Text style={styles.playerName} numberOfLines={1}>
                  {user?.fullName || 'Runner'}
                </Text>
                <View style={styles.playerMetaRow}>
                  <Text style={styles.playerHandle} numberOfLines={1}>
                    @{user?.username || 'runner'}
                  </Text>
                  <View style={styles.verifiedTag}>
                    <Ionicons name="shield-checkmark" size={11} color={colors.neonCyan} />
                    <Text style={styles.verifiedTagText}>Verified</Text>
                  </View>
                </View>
              </View>
            </View>

            <View style={styles.headerRightGroup}>
              {/* Prominent Glowing Heart Distance Badge */}
              <View style={styles.heartBadge}>
                <Ionicons name="heart" size={15} color="#FF547E" style={styles.heartIconGlow} />
                <View>
                  <Text style={styles.heartValue}>
                    {summary ? allTimeKm.toFixed(1) : '--'}
                  </Text>
                  <Text style={styles.heartUnit}>km run</Text>
                </View>
              </View>
            </View>
          </View>

          <TopGamificationBar
            currentStreak={streak?.currentStreak ?? 0}
            ranToday={streak?.ranToday}
            pointsBalance={points?.balance ?? 0}
            unreadCount={unreadNotifications}
            onPressStreak={() => navigation.navigate('StreakDetails')}
            onPressPoints={() => navigation.navigate('PointsHistory')}
            onPressNotifications={() => navigation.navigate('Notifications')}
          />

          {/* B. Prominent Glowing Circular RUN Battle Action */}
          <GlowingCard glow="cyan" style={styles.runArenaCard}>
            <View style={styles.arenaOrbLeft} />
            <View style={styles.arenaOrbRight} />

            <View style={styles.runStatusPill}>
              <View
                style={[
                  styles.statusDot,
                  {
                    backgroundColor: isRunning
                      ? isPaused
                        ? colors.gold
                        : colors.neonCyan
                      : colors.electricBlue,
                  },
                ]}
              />
              <Text style={styles.runStatusText}>
                {isRunning
                  ? isPaused
                    ? 'SESSION PAUSED'
                    : 'LIVE GPS TRACKING ACTIVE'
                  : 'REAL-WORLD TERRITORY BATTLE'}
              </Text>
            </View>

            <Text style={styles.runArenaTitle}>
              {isRunning
                ? isPaused
                  ? 'Run Paused'
                  : 'Active Run in Progress'
                : 'Ready to Capture Sectors?'}
            </Text>
            <Text style={styles.runArenaSub}>
              {isRunning
                ? `${distanceKm.toFixed(2)} km recorded • ${elapsedFormatted} elapsed. Tap RUN to return to map.`
                : 'Track live GPS route, pace, calories & territory dominance.'}
            </Text>

            <View style={styles.runButtonCenterWrap}>
              <NeonButton
                title={isRunning ? (isPaused ? 'RESUME' : 'OPEN') : 'RUN'}
                subtitle={isRunning ? elapsedFormatted : 'GPS GO'}
                shape="circle"
                accent="cyan"
                size={104}
                onPress={() => navigation.navigate('RunningMap')}
                accessibilityLabel={
                  isRunning ? (isPaused ? 'Resume Run on Map' : 'View Running Map') : 'Start Run'
                }
              />
            </View>
          </GlowingCard>

          {/* B2. AI Fitness Coach Card (Powered by Gemini API; local chat history only) */}
          <TouchableOpacity
            activeOpacity={0.86}
            onPress={() => navigation.navigate('AiCoach')}
            accessibilityRole="button"
            accessibilityLabel="Open AI Fitness Coach"
            style={styles.aiCoachCardWrap}
          >
            <GlowingCard glow="purple" style={styles.aiCoachCard}>
              <View style={styles.aiCoachLeft}>
                <View style={styles.aiCoachIconWrap}>
                  <Ionicons name="sparkles" size={22} color="#27E8FF" />
                </View>
                <View style={styles.aiCoachCopy}>
                  <View style={styles.aiCoachTitleRow}>
                    <Text style={styles.aiCoachTitle}>AI Fitness Coach</Text>
                    <View style={styles.aiCoachBadge}>
                      <Text style={styles.aiCoachBadgeText}>GEMINI</Text>
                    </View>
                  </View>
                  <Text style={styles.aiCoachSub} numberOfLines={2}>
                    Ask for training plans, pacing tips, nutrition advice, or a review of your recent runs.
                  </Text>
                </View>
              </View>
              <View style={styles.aiCoachArrowWrap}>
                <Ionicons name="chevron-forward" size={18} color={colors.neonCyan} />
              </View>
            </GlowingCard>
          </TouchableOpacity>

          {/* C. Today's Activity (Primary section directly above Territory Overview) */}
          <SectionHeader title="Today's Activity" accentColor={colors.neonCyan} />

          <View style={styles.statsRow}>
            <StatTile
              label="Distance"
              value={todayDistance > 0 ? todayDistance.toFixed(2) : '0.00'}
              unit="km"
              icon="flag-outline"
              accentColor={colors.neonCyan}
            />
            <View style={styles.statGap} />
            <StatTile
              label="Calories"
              value={todayCalories.toString()}
              unit="kcal"
              icon="flame-outline"
              accentColor={colors.gold}
            />
            <View style={styles.statGap} />
            <StatTile
              label="Time"
              value={todayDuration.toString()}
              unit="min"
              icon="time-outline"
              accentColor={colors.electricBlue}
            />
          </View>

          {/* D. Territory Overview Card (Immediately below Today's Activity) */}
          <SectionHeader
            title="Territory Overview"
            subtitle="Shared Battlefield"
            accentColor={colors.electricBlue}
          />

          <GlowingCard glow="blue" style={styles.territoryCard}>
            <TouchableOpacity
              activeOpacity={0.9}
              onPress={() => navigation.navigate('TerritoryTab')}
              style={styles.mapPreviewFrame}
            >
              <View style={StyleSheet.absoluteFill} pointerEvents="none">
                {worldTerritories.length > 0 ? (
                  <TerritoryMapView
                    compact
                    currentLocation={null}
                    territories={worldTerritories}
                    selectedTerritory={null}
                    currentUserId={currentUserId}
                    isLoadingData={isLoading}
                    onSelectTerritory={() => {}}
                    onLocatePress={() => {}}
                  />
                ) : (
                  <View style={styles.mapPreviewEmpty}>
                    <Ionicons name="map-outline" size={26} color={colors.electricBlue} />
                    <Text style={styles.mapPreviewEmptyText}>
                      {territoryError
                        ? 'Shared territory map currently unavailable'
                        : isLoading
                          ? 'Syncing battlefield map...'
                          : 'No claimed sectors on map yet'}
                    </Text>
                  </View>
                )}
              </View>

              <View style={styles.mapPreviewBadge}>
                <View style={styles.liveDot} />
                <Text style={styles.mapPreviewBadgeText}>WORLD MAP</Text>
              </View>
            </TouchableOpacity>

            {/* Territory Color Legend */}
            <View style={styles.miniLegendRow}>
              <View style={styles.miniLegendItem}>
                <View style={[styles.legendDot, { backgroundColor: '#27E8FF' }]} />
                <Text style={styles.legendText}>You</Text>
              </View>
              <View style={styles.miniLegendItem}>
                <View style={[styles.legendDot, { backgroundColor: '#FFD447' }]} />
                <View style={[styles.legendDot, { backgroundColor: '#FF547E', marginLeft: -2 }]} />
                <Text style={styles.legendText}>Opponents</Text>
              </View>
              <View style={styles.miniLegendItem}>
                <View style={[styles.legendDot, { backgroundColor: '#94A3B8' }]} />
                <Text style={styles.legendText}>Unclaimed</Text>
              </View>
              <View style={styles.miniLegendItem}>
                <View style={[styles.legendDot, { backgroundColor: '#F97316' }]} />
                <Text style={styles.legendText}>Attack</Text>
              </View>
            </View>

            {/* Real User Territory Stats */}
            <View style={styles.territoryMetricsRow}>
              <View style={styles.metricBlock}>
                <Text style={styles.metricBig}>
                  {territorySummary?.count !== null && territorySummary?.count !== undefined
                    ? String(territorySummary.count)
                    : '--'}
                </Text>
                <Text style={styles.metricSmall}>MY TERRITORIES</Text>
              </View>
              <View style={styles.metricDivider} />
              <View style={styles.metricBlock}>
                <Text style={[styles.metricBig, { color: colors.neonCyan }]}>
                  {territorySummary?.dominanceScore !== null &&
                  territorySummary?.dominanceScore !== undefined
                    ? territorySummary.dominanceScore.toLocaleString()
                    : '--'}
                </Text>
                <Text style={styles.metricSmall}>TERRITORY PTS</Text>
              </View>
              <View style={styles.metricDivider} />
              <View style={styles.metricBlock}>
                <Text style={[styles.metricBig, { color: colors.gold }]}>
                  {territorySummary?.atRiskCount !== null &&
                  territorySummary?.atRiskCount !== undefined
                    ? String(territorySummary.atRiskCount)
                    : '--'}
                </Text>
                <Text style={styles.metricSmall}>AT RISK</Text>
              </View>
            </View>

            <TouchableOpacity
              style={styles.exploreTerritoryBtn}
              onPress={() => navigation.navigate('TerritoryTab')}
              activeOpacity={0.82}
            >
              <Ionicons name="compass-outline" size={17} color={colors.neonCyan} />
              <Text style={styles.exploreTerritoryBtnText}>Explore Territory Map</Text>
              <Ionicons name="arrow-forward" size={16} color={colors.neonCyan} />
            </TouchableOpacity>
          </GlowingCard>

          {/* Career All-Time Stats Grid (Genuine Backend Summary Only) */}
          <SectionHeader title="Career Stats" accentColor={colors.purple} />

          <View style={styles.careerGrid}>
            <GlowingCard style={styles.careerTile}>
              <Text style={[styles.careerVal, { color: colors.gold }]}>
                {summary ? `${allTimeKm.toFixed(2)} km` : '--'}
              </Text>
              <Text style={styles.careerLabel}>TOTAL DISTANCE</Text>
            </GlowingCard>

            <GlowingCard style={styles.careerTile}>
              <Text style={[styles.careerVal, { color: colors.neonCyan }]}>
                {summary ? String(allTimeRuns) : '--'}
              </Text>
              <Text style={styles.careerLabel}>TOTAL RUNS</Text>
            </GlowingCard>

            <GlowingCard style={styles.careerTile}>
              <Text style={[styles.careerVal, { color: colors.pink }]}>
                {summary ? `${allTimeCalories.toLocaleString()} kcal` : '--'}
              </Text>
              <Text style={styles.careerLabel}>CALORIES BURNED</Text>
            </GlowingCard>

            <GlowingCard style={styles.careerTile}>
              <Text style={[styles.careerVal, { color: colors.purple }]}>
                {summary ? `${allTimePace}/km` : '--'}
              </Text>
              <Text style={styles.careerLabel}>AVERAGE PACE</Text>
            </GlowingCard>
          </View>

          {/* E. Weekly Overview */}
          <SectionHeader
            title="Weekly Overview"
            rightText={weekDistance > 0 ? `${weekRunsCount} runs` : undefined}
            accentColor={colors.gold}
          />

          {isLoading ? (
            <GlowingCard style={styles.loadingCard}>
              <ActivityIndicator size="small" color={colors.neonCyan} />
              <Text style={styles.loadingText}>Syncing activity records...</Text>
            </GlowingCard>
          ) : weekDistance > 0 ? (
            <GlowingCard glow="purple" style={styles.weeklyCard}>
              <View style={styles.weeklyHeader}>
                <View>
                  <Text style={styles.weeklyMileage}>{weekDistance.toFixed(2)} km</Text>
                  <Text style={styles.weeklyGoalText}>
                    Logged this week across {weekRunsCount}{' '}
                    {weekRunsCount === 1 ? 'session' : 'sessions'}
                  </Text>
                </View>
                <View style={styles.weeklyBadge}>
                  <Ionicons name="trending-up" size={14} color={colors.neonCyan} />
                  <Text style={styles.weeklyBadgeText}>Active</Text>
                </View>
              </View>

              <View style={styles.chartContainer}>
                {weeklyDays.map((item, index) => {
                  const maxKm = Math.max(6.0, ...weeklyDays.map((d) => d.km));
                  const fillPercent = item.km > 0 ? Math.min((item.km / maxKm) * 100, 100) : 0;

                  return (
                    <View key={index} style={styles.chartColumn}>
                      <Text style={styles.chartBarValue}>
                        {item.km > 0 ? item.km.toFixed(1) : '-'}
                      </Text>
                      <View style={styles.chartBarTrack}>
                        <View
                          style={[
                            styles.chartBarFill,
                            { height: `${Math.max(fillPercent, item.km > 0 ? 10 : 0)}%` },
                            item.isToday && styles.todayBarFill,
                          ]}
                        />
                      </View>
                      <Text
                        style={[styles.chartDayLabel, item.isToday && styles.todayDayLabel]}
                      >
                        {item.day}
                      </Text>
                    </View>
                  );
                })}
              </View>
            </GlowingCard>
          ) : (
            <GlowingCard style={styles.emptyCard}>
              <View style={styles.emptyIconCircle}>
                <Ionicons name="bar-chart-outline" size={24} color={colors.neonCyan} />
              </View>
              <Text style={styles.emptyTitle}>No weekly mileage logged yet</Text>
              <Text style={styles.emptySubtitle}>
                Your running distances and daily milestones will appear here as soon as you record a run.
              </Text>
            </GlowingCard>
          )}

          {/* F. Recent Runs */}
          <SectionHeader
            title="Recent Runs"
            accentColor={colors.pink}
            actionLabel={recentRun ? 'View All History →' : undefined}
            onActionPress={recentRun ? () => navigation.navigate('ActivityHistory') : undefined}
          />

          {recentRun ? (
            <ActivityCard
              activity={recentRun}
              onPress={() =>
                navigation.navigate('ActivityDetail', {
                  activityId: recentRun._id,
                  initialData: recentRun,
                })
              }
            />
          ) : (
            <GlowingCard style={styles.emptyCard}>
              <View style={[styles.emptyIconCircle, { borderColor: 'rgba(255, 84, 126, 0.35)' }]}>
                <Ionicons name="footsteps-outline" size={24} color={colors.pink} />
              </View>
              <Text style={styles.emptyTitle}>No workouts recorded yet</Text>
              <Text style={styles.emptySubtitle}>
                Lace up your shoes and press RUN to capture sectors and track real GPS stats.
              </Text>
              <NeonButton
                title="Start Your First Run"
                accent="cyan"
                shape="pill"
                leftIcon={<Ionicons name="play" size={14} color="#070B1B" />}
                onPress={() => navigation.navigate('RunningMap')}
                style={{ marginTop: 14 }}
              />
            </GlowingCard>
          )}
        </Animated.View>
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
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 28,
    alignItems: 'center',
  },
  scrollContentDesktop: {
    paddingVertical: 22,
  },
  containerWrapper: {
    width: '100%',
    maxWidth: 540,
  },
  containerWrapperDesktop: {
    maxWidth: 720,
  },
  aiCoachCardWrap: {
    marginBottom: 16,
  },
  aiCoachCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 14,
    paddingHorizontal: 14,
    gap: 12,
  },
  aiCoachLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  aiCoachIconWrap: {
    width: 46,
    height: 46,
    borderRadius: 14,
    backgroundColor: 'rgba(39, 232, 255, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(39, 232, 255, 0.35)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  aiCoachCopy: {
    flex: 1,
  },
  aiCoachTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 3,
  },
  aiCoachTitle: {
    color: colors.textPrimary,
    fontSize: 15.5,
    fontWeight: '800',
  },
  aiCoachBadge: {
    backgroundColor: 'rgba(167, 107, 255, 0.2)',
    borderWidth: 1,
    borderColor: 'rgba(167, 107, 255, 0.45)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  aiCoachBadgeText: {
    color: '#D8B4FE',
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.7,
  },
  aiCoachSub: {
    color: colors.textSecondary,
    fontSize: 12,
    lineHeight: 16,
  },
  aiCoachArrowWrap: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: 'rgba(39, 232, 255, 0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  topHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.backgroundElevated,
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    marginBottom: 16,
    ...shadows.md,
  },
  playerIdentity: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    paddingRight: 8,
  },
  playerNameWrap: {
    marginLeft: 12,
    flex: 1,
  },
  playerName: {
    fontSize: 17,
    fontWeight: '900',
    color: '#FFFFFF',
    letterSpacing: 0.2,
  },
  playerMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 2,
    gap: 6,
    flexWrap: 'wrap',
  },
  playerHandle: {
    fontSize: 11.5,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  verifiedTag: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(39, 232, 255, 0.12)',
    borderRadius: 10,
    paddingHorizontal: 6,
    paddingVertical: 2,
    gap: 3,
  },
  verifiedTagText: {
    fontSize: 9.5,
    fontWeight: '800',
    color: colors.neonCyan,
  },
  headerRightGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  heartBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 84, 126, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(255, 84, 126, 0.5)',
    borderRadius: 16,
    paddingHorizontal: 10,
    paddingVertical: 6,
    gap: 6,
    shadowColor: '#FF547E',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.45,
    shadowRadius: 10,
    elevation: 4,
  },
  heartIconGlow: {
    shadowColor: '#FF547E',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.9,
    shadowRadius: 6,
  },
  heartValue: {
    fontSize: 13,
    fontWeight: '900',
    color: '#FFFFFF',
    lineHeight: 14,
  },
  heartUnit: {
    fontSize: 8.5,
    fontWeight: '700',
    color: '#FDA4AF',
  },
  runArenaCard: {
    backgroundColor: '#101736',
    borderRadius: 24,
    paddingVertical: 20,
    paddingHorizontal: 18,
    alignItems: 'center',
    marginBottom: 18,
    overflow: 'hidden',
    position: 'relative',
  },
  arenaOrbLeft: {
    position: 'absolute',
    width: 140,
    height: 140,
    borderRadius: 70,
    backgroundColor: 'rgba(39, 232, 255, 0.08)',
    top: -50,
    left: -40,
  },
  arenaOrbRight: {
    position: 'absolute',
    width: 160,
    height: 160,
    borderRadius: 80,
    backgroundColor: 'rgba(167, 107, 255, 0.09)',
    bottom: -60,
    right: -40,
  },
  runStatusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#0A1026',
    borderWidth: 1,
    borderColor: '#24315E',
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 5,
    gap: 6,
    marginBottom: 10,
  },
  statusDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  runStatusText: {
    fontSize: 10,
    fontWeight: '900',
    color: colors.textSecondary,
    letterSpacing: 0.8,
  },
  runArenaTitle: {
    fontSize: 20,
    fontWeight: '900',
    color: '#FFFFFF',
    textAlign: 'center',
    marginBottom: 4,
  },
  runArenaSub: {
    fontSize: 12.5,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 18,
    maxWidth: 320,
    marginBottom: 18,
  },
  runButtonCenterWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: 2,
  },
  territoryCard: {
    padding: 14,
    marginBottom: 18,
  },
  mapPreviewFrame: {
    width: '100%',
    height: 170,
    borderRadius: 16,
    overflow: 'hidden',
    backgroundColor: '#070B1B',
    borderWidth: 1,
    borderColor: '#24315E',
    marginBottom: 12,
    position: 'relative',
  },
  mapPreviewEmpty: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#0B1128',
    paddingHorizontal: 20,
    gap: 8,
  },
  mapPreviewEmptyText: {
    fontSize: 12,
    color: colors.textSecondary,
    fontWeight: '600',
    textAlign: 'center',
  },
  mapPreviewBadge: {
    position: 'absolute',
    top: 10,
    left: 10,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(7, 11, 27, 0.86)',
    borderRadius: 12,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderWidth: 1,
    borderColor: 'rgba(39, 232, 255, 0.35)',
    gap: 5,
  },
  liveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.neonCyan,
  },
  mapPreviewBadgeText: {
    fontSize: 9.5,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: 0.7,
  },
  miniLegendRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    alignItems: 'center',
    paddingVertical: 6,
    marginBottom: 10,
    backgroundColor: '#10162D',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#1E2A52',
  },
  miniLegendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  legendDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  legendText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  territoryMetricsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#10162D',
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: 8,
    borderWidth: 1,
    borderColor: '#1E2A52',
    marginBottom: 12,
  },
  metricBlock: {
    flex: 1,
    alignItems: 'center',
  },
  metricBig: {
    fontSize: 18,
    fontWeight: '900',
    color: '#FFFFFF',
  },
  metricSmall: {
    fontSize: 9,
    fontWeight: '800',
    color: colors.textMuted,
    letterSpacing: 0.5,
    marginTop: 2,
  },
  metricDivider: {
    width: 1,
    height: 24,
    backgroundColor: '#24315E',
  },
  exploreTerritoryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(39, 232, 255, 0.1)',
    borderRadius: 14,
    paddingVertical: 11,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: 'rgba(39, 232, 255, 0.4)',
    gap: 8,
  },
  exploreTerritoryBtnText: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.neonCyan,
  },
  statsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  statGap: {
    width: 10,
  },
  careerGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    marginBottom: 10,
    gap: 10,
  },
  careerTile: {
    width: '48%',
    paddingVertical: 14,
    paddingHorizontal: 14,
    borderRadius: 18,
  },
  careerVal: {
    fontSize: 18,
    fontWeight: '900',
  },
  careerLabel: {
    fontSize: 9.5,
    fontWeight: '800',
    color: colors.textMuted,
    letterSpacing: 0.6,
    marginTop: 4,
  },
  loadingCard: {
    padding: 24,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 18,
  },
  loadingText: {
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 8,
  },
  weeklyCard: {
    marginBottom: 18,
    padding: 16,
  },
  weeklyHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 16,
  },
  weeklyMileage: {
    fontSize: 22,
    fontWeight: '900',
    color: '#FFFFFF',
  },
  weeklyGoalText: {
    fontSize: 11.5,
    color: colors.textSecondary,
    marginTop: 2,
  },
  weeklyBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(39, 232, 255, 0.14)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(39, 232, 255, 0.35)',
    gap: 4,
  },
  weeklyBadgeText: {
    fontSize: 11,
    fontWeight: '800',
    color: colors.neonCyan,
  },
  chartContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    height: 116,
    paddingTop: 8,
  },
  chartColumn: {
    flex: 1,
    alignItems: 'center',
    height: '100%',
  },
  chartBarValue: {
    fontSize: 9.5,
    fontWeight: '700',
    color: colors.textMuted,
    marginBottom: 4,
  },
  chartBarTrack: {
    flex: 1,
    width: 14,
    backgroundColor: '#10162D',
    borderRadius: 8,
    justifyContent: 'flex-end',
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#1E2A52',
  },
  chartBarFill: {
    width: '100%',
    backgroundColor: colors.electricBlue,
    borderRadius: 8,
  },
  todayBarFill: {
    backgroundColor: colors.neonCyan,
  },
  chartDayLabel: {
    fontSize: 10.5,
    fontWeight: '700',
    color: colors.textSecondary,
    marginTop: 6,
  },
  todayDayLabel: {
    color: colors.neonCyan,
    fontWeight: '900',
  },
  emptyCard: {
    alignItems: 'center',
    paddingVertical: 24,
    paddingHorizontal: 20,
    marginBottom: 18,
  },
  emptyIconCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: '#10162D',
    borderWidth: 1,
    borderColor: 'rgba(39, 232, 255, 0.35)',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 12,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: '#FFFFFF',
    textAlign: 'center',
    marginBottom: 4,
  },
  emptySubtitle: {
    fontSize: 12,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 18,
  },
});
