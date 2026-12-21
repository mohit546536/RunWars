import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Animated,
  Image,
  RefreshControl,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { BottomTabScreenProps } from '@react-navigation/bottom-tabs';
import { CompositeScreenProps, useFocusEffect } from '@react-navigation/native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { MainTabParamList, RootStackParamList } from '../../types/navigation';
import { colors, shadows } from '../../theme/colors';
import { GlowingCard } from '../../components/GlowingCard';
import { NeonButton } from '../../components/NeonButton';
import { NeonStartButton } from '../../components/NeonStartButton';
import { PlayerAvatar } from '../../components/PlayerAvatar';
import { SectionHeader } from '../../components/SectionHeader';
import { ActivityCard } from '../../components/ActivityCard';
import { TerritoryMapView } from '../../components/territory/TerritoryMapView';
import { useAuth } from '../../context/AuthContext';
import { useRunning } from '../../context/RunningContext';
import { useGamificationSummary } from '../../hooks/useGamificationSummary';
import {
  activitiesApi,
  ActivitySummary,
  eventsApi,
  EventRecord,
  territoryApi,
  MyTerritoriesSummary,
} from '../../services/api';
import { formatTimeRemaining } from '../../utils/eventFormat';

const EVENT_HERO_FALLBACK = require('../../../assets/images/event-challenge-hero.jpg');
const START_SMOKE_BG = require('../../../assets/images/start-smoke-bg.jpg');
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
    unreadNotifications,
    refresh: refreshGamification,
  } = useGamificationSummary(token, finishTrigger, {
    includePoints: false,
    autoFetch: false,
  });
  const lastFinishTriggerRef = useRef(finishTrigger);
  const { width: windowWidth } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const isDesktop = windowWidth >= 768;

  const [summary, setSummary] = useState<ActivitySummary | null>(null);
  const [territorySummary, setTerritorySummary] = useState<MyTerritoriesSummary | null>(null);
  const [worldTerritories, setWorldTerritories] = useState<EnrichedTerritoryRecord[]>([]);
  const [liveChallenge, setLiveChallenge] = useState<EventRecord | null>(null);
  const [territoryError, setTerritoryError] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [trendWidth, setTrendWidth] = useState(146);

  // Entrance, ambient streak flame & smoke drift animations
  const fadeAnim = useRef(new Animated.Value(0)).current;
  const slideAnim = useRef(new Animated.Value(15)).current;
  const flamePulseAnim = useRef(new Animated.Value(0)).current;
  const smokeDriftAnim = useRef(new Animated.Value(0)).current;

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

    const streakPulse = Animated.loop(
      Animated.sequence([
        Animated.timing(flamePulseAnim, {
          toValue: 1,
          duration: 950,
          useNativeDriver: true,
        }),
        Animated.timing(flamePulseAnim, {
          toValue: 0,
          duration: 950,
          useNativeDriver: true,
        }),
      ])
    );

    const smokeDrift = Animated.loop(
      Animated.sequence([
        Animated.timing(smokeDriftAnim, {
          toValue: 1,
          duration: 6000,
          useNativeDriver: true,
        }),
        Animated.timing(smokeDriftAnim, {
          toValue: 0,
          duration: 6000,
          useNativeDriver: true,
        }),
      ])
    );

    streakPulse.start();
    smokeDrift.start();
    return () => {
      streakPulse.stop();
      smokeDrift.stop();
    };
  }, [fadeAnim, flamePulseAnim, slideAnim, smokeDriftAnim]);

  const loadData = useCallback(
    async (forceRefresh = false) => {
      if (!token) {
        setIsLoading(false);
        setIsRefreshing(false);
        return;
      }
      const readOpts = forceRefresh ? { forceRefresh: true } : undefined;
      try {
        const [activityRes, territoryRes, worldRes, eventsRes] = await Promise.allSettled([
          activitiesApi.getSummary(token, readOpts),
          territoryApi.getMyTerritories(token, readOpts),
          territoryApi.getTerritories(undefined, undefined, undefined, undefined, token, readOpts),
          eventsApi.getEvents(token, undefined, readOpts),
          refreshGamification(readOpts),
        ]);

        if (eventsRes.status === 'fulfilled' && Array.isArray(eventsRes.value)) {
          const active = eventsRes.value.find(
            (e) => e.status === 'live' || e.status === 'active'
          );
          const upcoming = eventsRes.value.find((e) => e.status === 'upcoming');
          setLiveChallenge(active || upcoming || null);
        } else if (eventsRes.status === 'rejected') {
          console.warn('[HomeScreen] Error loading events:', eventsRes.reason);
        }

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
        } else if (worldRes.status === 'rejected') {
          console.warn('[HomeScreen] Error loading world territories:', worldRes.reason);
        }
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [token, refreshGamification]
  );

  // Single focus-driven refresh handles initial mount, tab returns (TTL cache),
  // and one forced refresh per run save/delete (even when finishTrigger changes while unfocused or on the same tick).
  useFocusEffect(
    useCallback(() => {
      if (finishTrigger > 0 && finishTrigger !== lastFinishTriggerRef.current) {
        lastFinishTriggerRef.current = finishTrigger;
        loadData(true);
        return;
      }
      loadData(false);
    }, [loadData, finishTrigger])
  );

  const onRefresh = () => {
    setIsRefreshing(true);
    loadData(true);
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
  const firstName = user?.fullName?.trim().split(/\s+/)[0] || user?.username || 'Runner';
  const elapsedFormatted = `${Math.floor(elapsedSeconds / 60)}:${(elapsedSeconds % 60)
    .toString()
    .padStart(2, '0')}`;

  // Genuine today pace derived strictly from today's backend totals
  const todayPaceLabel = (() => {
    if (todayDistance > 0 && todayDuration > 0) {
      const totalPaceSec = Math.round((todayDuration * 60) / todayDistance);
      const mins = Math.floor(totalPaceSec / 60);
      const secs = (totalPaceSec % 60).toString().padStart(2, '0');
      return `${mins}:${secs}/km`;
    }
    return '--:--/km';
  })();

  // Genuine user total captured area (km²) from backend summary or live territories
  const myOwnedAreaKm2 = (() => {
    if (
      typeof territorySummary?.totalAreaKm2 === 'number' &&
      Number.isFinite(territorySummary.totalAreaKm2)
    ) {
      return territorySummary.totalAreaKm2;
    }
    if (!currentUserId || worldTerritories.length === 0) return null;
    const owned = worldTerritories.filter(
      (t) => String(t.ownerId) === String(currentUserId)
    );
    if (owned.length === 0) return 0;
    const total = owned.reduce(
      (acc, item) => acc + (calculateTerritoryAreaKm2(item) ?? 0),
      0
    );
    return Number.isFinite(total) ? total : null;
  })();

  const formattedMyArea =
    myOwnedAreaKm2 === null
      ? '--'
      : myOwnedAreaKm2 >= 0.01
        ? `${myOwnedAreaKm2.toFixed(2)} km²`
        : myOwnedAreaKm2 > 0
          ? `${myOwnedAreaKm2.toFixed(4)} km²`
          : '0.00 km²';

  // Build real weekly trend wave segments (falls back to flat baseline when 0)
  const trendChartHeight = 52;
  const trendValues =
    weeklyDays.length > 0 ? weeklyDays.map((d) => Math.max(0, d.km)) : [0, 0, 0, 0, 0, 0, 0];
  const trendMax = Math.max(1, ...trendValues);
  const trendPoints = trendValues.map((val, idx) => {
    const x =
      trendValues.length > 1 ? (idx / (trendValues.length - 1)) * (trendWidth - 8) + 4 : 4;
    const y = trendChartHeight - 8 - (val / trendMax) * (trendChartHeight - 16);
    return { x, y, val };
  });

  const streakFlameScale = flamePulseAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.95, 1.08],
  });
  const streakGlowOpacity = flamePulseAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.42, 0.78],
  });
  const smokeTranslateX = smokeDriftAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [-14, 14],
  });
  const smokeScale = smokeDriftAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [1.08, 1.18],
  });

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
      <ScrollView
        contentContainerStyle={[styles.scrollContent, isDesktop && styles.scrollContentDesktop]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={onRefresh}
            tintColor={colors.neonGreen}
            colors={[colors.neonGreen]}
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
          {/* 1. Reference-Style Top Header (Avatar + Bell only, Greeting below) */}
          <View style={styles.refTopBar}>
            <View style={styles.refTopRow}>
              <TouchableOpacity
                activeOpacity={0.85}
                onPress={() => navigation.navigate('ProfileTab')}
                accessibilityLabel="Open profile"
              >
                <PlayerAvatar
                  name={user?.fullName}
                  avatarUrl={user?.avatarUrl}
                  gender={user?.gender}
                  size={48}
                  tone="green"
                />
              </TouchableOpacity>

              <TouchableOpacity
                activeOpacity={0.8}
                onPress={() => navigation.navigate('Notifications')}
                style={styles.refBellBtn}
                accessibilityLabel="Notifications"
              >
                <Ionicons
                  name={unreadNotifications > 0 ? 'notifications' : 'notifications-outline'}
                  size={23}
                  color="#FFFFFF"
                />
                {unreadNotifications > 0 && (
                  <View style={styles.refBellBadge}>
                    <Text style={styles.refBellBadgeText}>
                      {unreadNotifications > 99 ? '99+' : unreadNotifications}
                    </Text>
                  </View>
                )}
              </TouchableOpacity>
            </View>

            <Text style={styles.refGreeting} numberOfLines={1}>
              Hi, {firstName}! 👋
            </Text>
            <Text style={styles.refSubGreeting}>Keep running, stay ahead!</Text>
          </View>

          {/* 2. Animated Neon START Button Section with Emerald Smoke Backdrop */}
          <GlowingCard style={styles.runArenaCard}>
            <Animated.Image
              source={START_SMOKE_BG}
              style={[
                styles.smokeBgImage,
                { transform: [{ scale: smokeScale }, { translateX: smokeTranslateX }] },
              ]}
              resizeMode="cover"
            />
            <View style={styles.smokeOverlay} pointerEvents="none" />

            <View style={styles.runStatusPill}>
              <View
                style={[
                  styles.statusDot,
                  {
                    backgroundColor: isRunning
                      ? isPaused
                        ? colors.gold
                        : '#00FF9D'
                      : '#00FF9D',
                  },
                ]}
              />
              <Text style={styles.runStatusText}>
                {isRunning
                  ? isPaused
                    ? 'SESSION PAUSED'
                    : 'LIVE GPS TRACKING ACTIVE'
                  : 'READY TO RUN'}
              </Text>
            </View>

            <View style={styles.runButtonCenterWrap}>
              <NeonStartButton
                title={isRunning ? (isPaused ? 'RESUME' : 'OPEN') : 'START'}
                subtitle={isRunning ? elapsedFormatted : undefined}
                size={138}
                isActive={isRunning && !isPaused}
                isPaused={isPaused}
                onPress={() => navigation.navigate('RunningMap')}
                accessibilityLabel={
                  isRunning ? (isPaused ? 'Resume Run on Map' : 'View Running Map') : 'Start Run'
                }
              />
            </View>

            <Text style={styles.runArenaSub}>
              {isRunning
                ? `${distanceKm.toFixed(2)} km recorded • ${elapsedFormatted} elapsed. Tap to open map.`
                : 'Tap START to begin live GPS tracking and capture territory.'}
            </Text>
          </GlowingCard>

          {/* 3. Today's Activity Card (Exact Reference Layout + Real Trend Line) */}
          <GlowingCard style={styles.refActivityCard}>
            <View style={styles.refActivityHeader}>
              <View style={styles.refCardTitleRow}>
                <MaterialCommunityIcons name="run-fast" size={24} color={colors.neonGreen} />
                <Text style={styles.refCardTitle}>Today's Activity</Text>
              </View>
              <View style={styles.refActivityBadge}>
                <Ionicons name="flame-outline" size={12} color={colors.neonGreen} />
                <Text style={styles.refActivityBadgeText}>{todayCalories} kcal</Text>
              </View>
            </View>

            <View style={styles.refActivityBody}>
              <View style={styles.refActivityLeft}>
                <View style={styles.refDistRow}>
                  <Text style={styles.refDistBig}>{todayDistance.toFixed(2)}</Text>
                  <Text style={styles.refDistUnit}>km</Text>
                </View>
                <View style={styles.refMetaRow}>
                  <Ionicons name="time-outline" size={14} color={colors.textSecondary} />
                  <Text style={styles.refMetaText}>
                    {todayDuration} min • {todayPaceLabel}
                  </Text>
                </View>
              </View>

              {/* Real Weekly Trend Line Graph */}
              <View
                style={[styles.trendWrap, { height: trendChartHeight }]}
                onLayout={(e) => {
                  const w = e.nativeEvent.layout.width;
                  if (w > 40 && Math.abs(w - trendWidth) > 2) {
                    setTrendWidth(w);
                  }
                }}
              >
                {trendPoints.map((pt, idx) => {
                  if (idx === 0) return null;
                  const prev = trendPoints[idx - 1];
                  const dx = pt.x - prev.x;
                  const dy = pt.y - prev.y;
                  const length = Math.sqrt(dx * dx + dy * dy);
                  const angle = (Math.atan2(dy, dx) * 180) / Math.PI;
                  const midX = (prev.x + pt.x) / 2;
                  const midY = (prev.y + pt.y) / 2;
                  return (
                    <View
                      key={`seg-${idx}`}
                      style={[
                        styles.trendSegment,
                        {
                          width: length,
                          left: midX - length / 2,
                          top: midY - 1.5,
                          transform: [{ rotate: `${angle}deg` }],
                        },
                      ]}
                    />
                  );
                })}
                {trendPoints.map((pt, idx) => (
                  <View
                    key={`pt-${idx}`}
                    style={[
                      styles.trendFillBar,
                      {
                        left: pt.x - 4,
                        top: pt.y + 2,
                        height: Math.max(0, trendChartHeight - pt.y - 2),
                      },
                    ]}
                  />
                ))}
                {trendPoints.length > 0 && (
                  <View
                    style={[
                      styles.trendLastDot,
                      {
                        left: trendPoints[trendPoints.length - 1].x - 4,
                        top: trendPoints[trendPoints.length - 1].y - 4,
                      },
                    ]}
                  />
                )}
              </View>
            </View>
          </GlowingCard>

          {/* 4. Daily Streak Card (Directly below Today's Activity, exact Reference Style) */}
          <GlowingCard
            onPress={() => navigation.navigate('StreakDetails')}
            style={styles.streakHighlightCard}
          >
            <View style={styles.streakHighlightLeft}>
              <View style={styles.streakTitleRow}>
                <Text style={styles.streakFireEmoji}>🔥</Text>
                <Text style={styles.streakTitle}>Daily Streak</Text>
              </View>
              <Text style={styles.streakCountValue}>
                {streak?.currentStreak ?? 0}{' '}
                {(streak?.currentStreak ?? 0) === 1 ? 'Day' : 'Days'}
              </Text>
              <Text style={styles.streakSubText}>
                {streak?.ranToday ? 'Great job — streak active today!' : 'Keep it going!'}
              </Text>
            </View>

            <View style={styles.streakFlameVisual}>
              <Animated.View
                pointerEvents="none"
                style={[
                  styles.streakGlowAura,
                  { opacity: streakGlowOpacity, transform: [{ scale: streakFlameScale }] },
                ]}
              />
              <Animated.View
                style={[
                  styles.streakFlameLayers,
                  { transform: [{ scale: streakFlameScale }] },
                ]}
              >
                <Ionicons name="flame" size={76} color="#FF6A00" style={styles.flameOuter} />
                <Ionicons name="flame" size={54} color="#FFB82E" style={styles.flameMid} />
                <Ionicons name="flame" size={32} color="#FFF1A8" style={styles.flameCore} />
              </Animated.View>
            </View>
          </GlowingCard>

          {/* 5. Territory Overview Card (Reference Split Layout + Real Map Preview) */}
          <GlowingCard glow="green" style={styles.refTerritoryCard}>
            <View style={styles.refTerritorySplit}>
              <View style={styles.refTerritoryLeft}>
                <View style={styles.refCardTitleRow}>
                  <Ionicons name="location-sharp" size={20} color={colors.neonGreen} />
                  <Text style={styles.refCardTitle}>Territory Overview</Text>
                </View>

                <Text style={styles.refTerritoryArea}>{formattedMyArea}</Text>
                <Text style={styles.refTerritorySub}>Your Territory</Text>

                <View style={styles.refTerritoryMiniStats}>
                  <Text style={styles.refTerritoryMiniText}>
                    {territorySummary?.count ?? '--'} owned •{' '}
                    {territorySummary?.dominanceScore !== null &&
                    territorySummary?.dominanceScore !== undefined
                      ? `${territorySummary.dominanceScore.toLocaleString()} pts`
                      : '-- pts'}
                  </Text>
                </View>
              </View>

              <View style={styles.refTerritoryRight}>
                <TouchableOpacity
                  activeOpacity={0.9}
                  onPress={() => navigation.navigate('TerritoryTab')}
                  style={styles.refMapThumb}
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
                        <Ionicons name="map-outline" size={22} color={colors.neonGreen} />
                        <Text style={styles.mapThumbEmptyText} numberOfLines={2}>
                          {territoryError ? 'Map offline' : isLoading ? 'Loading...' : 'No sectors'}
                        </Text>
                      </View>
                    )}
                  </View>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.refViewMapBtn}
                  onPress={() => navigation.navigate('TerritoryTab')}
                  activeOpacity={0.85}
                >
                  <Text style={styles.refViewMapBtnText}>View Map →</Text>
                </TouchableOpacity>
              </View>
            </View>
          </GlowingCard>

          {/* Live Challenge Highlight Card (Real Backend Event Data) */}
          {liveChallenge && (
            <GlowingCard
              glow="blue"
              onPress={() =>
                navigation.navigate('EventDetail', { eventId: liveChallenge._id })
              }
              style={styles.challengeBannerCard}
            >
              <Image
                source={
                  liveChallenge.bannerUrl
                    ? { uri: liveChallenge.bannerUrl }
                    : EVENT_HERO_FALLBACK
                }
                style={styles.challengeBannerImg}
                resizeMode="cover"
              />
              <View style={styles.challengeBannerOverlay}>
                <View style={styles.challengeBadgePill}>
                  <View style={styles.challengeLiveDot} />
                  <Text style={styles.challengeBadgeText}>
                    {liveChallenge.status === 'upcoming' ? 'Upcoming Challenge' : 'Live Challenge'}
                  </Text>
                </View>
                <Text style={styles.challengeTitle} numberOfLines={1}>
                  {liveChallenge.title}
                </Text>
                <View style={styles.challengeMetaRow}>
                  <Text style={styles.challengeMetaText}>
                    {liveChallenge.status === 'upcoming'
                      ? formatTimeRemaining(liveChallenge.startDate, 'Starts in')
                      : formatTimeRemaining(liveChallenge.endDate, 'Ends in')}
                  </Text>
                  <Text style={styles.challengeRewardText}>
                    +{liveChallenge.rewardPoints ?? 100} pts →
                  </Text>
                </View>
              </View>
            </GlowingCard>
          )}

          {/* Career All-Time Stats Grid */}
          <SectionHeader title="Career Stats" accentColor={colors.purple} />

          <View style={styles.careerGrid}>
            <GlowingCard style={styles.careerTile}>
              <Text style={[styles.careerVal, { color: colors.gold }]}>
                {summary ? `${allTimeKm.toFixed(2)} km` : '--'}
              </Text>
              <Text style={styles.careerLabel}>TOTAL DISTANCE</Text>
            </GlowingCard>

            <GlowingCard style={styles.careerTile}>
              <Text style={[styles.careerVal, { color: colors.neonGreen }]}>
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
              <Text style={[styles.careerVal, { color: colors.neonCyan }]}>
                {summary ? `${allTimePace}/km` : '--'}
              </Text>
              <Text style={styles.careerLabel}>AVERAGE PACE</Text>
            </GlowingCard>
          </View>

          {/* E. Weekly Overview */}
          <SectionHeader
            title="Weekly Overview"
            rightText={weekDistance > 0 ? `${weekRunsCount} runs` : undefined}
            accentColor={colors.neonGreen}
          />

          {isLoading ? (
            <GlowingCard style={styles.loadingCard}>
              <ActivityIndicator size="small" color={colors.neonGreen} />
              <Text style={styles.loadingText}>Syncing activity records...</Text>
            </GlowingCard>
          ) : weekDistance > 0 ? (
            <GlowingCard glow="green" style={styles.weeklyCard}>
              <View style={styles.weeklyHeader}>
                <View>
                  <Text style={styles.weeklyMileage}>{weekDistance.toFixed(2)} km</Text>
                  <Text style={styles.weeklyGoalText}>
                    Logged this week across {weekRunsCount}{' '}
                    {weekRunsCount === 1 ? 'session' : 'sessions'}
                  </Text>
                </View>
                <View style={styles.weeklyBadge}>
                  <Ionicons name="trending-up" size={14} color={colors.neonGreen} />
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
                <Ionicons name="bar-chart-outline" size={24} color={colors.neonGreen} />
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
            accentColor={colors.neonGreen}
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
              <View style={styles.emptyIconCircle}>
                <Ionicons name="footsteps-outline" size={24} color={colors.neonGreen} />
              </View>
              <Text style={styles.emptyTitle}>No workouts recorded yet</Text>
              <Text style={styles.emptySubtitle}>
                Lace up your shoes and press RUN to capture sectors and track real GPS stats.
              </Text>
              <NeonButton
                title="Start Your First Run"
                accent="green"
                shape="pill"
                leftIcon={<Ionicons name="play" size={14} color={colors.textInverse} />}
                onPress={() => navigation.navigate('RunningMap')}
                style={{ marginTop: 14 }}
              />
            </GlowingCard>
          )}
        </Animated.View>
      </ScrollView>

      {/* Floating AI Fitness Coach Action Button (stays pinned above bottom tab bar while scrolling) */}
      <TouchableOpacity
        activeOpacity={0.85}
        onPress={() => navigation.navigate('AiCoach')}
        accessibilityRole="button"
        accessibilityLabel="Open AI Fitness Coach"
        hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
        style={[
          styles.aiFab,
          { right: Math.max(insets.right, 16) },
        ]}
      >
        <View style={styles.aiFabInner}>
          <Ionicons name="sparkles" size={25} color={colors.neonGreen} />
        </View>
      </TouchableOpacity>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    position: 'relative',
    backgroundColor: colors.background,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 92,
    alignItems: 'center',
  },
  scrollContentDesktop: {
    paddingVertical: 22,
    paddingBottom: 96,
  },
  containerWrapper: {
    width: '100%',
    maxWidth: 540,
  },
  containerWrapperDesktop: {
    maxWidth: 720,
  },
  aiFab: {
    position: 'absolute',
    bottom: 18,
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: '#0B100D',
    borderWidth: 1.75,
    borderColor: colors.neonGreen,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 40,
    ...shadows.greenGlowStrong,
  },
  aiFabInner: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: 'rgba(95, 242, 24, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(95, 242, 24, 0.34)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  refTopBar: {
    marginBottom: 14,
  },
  refTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  refBellBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(17, 22, 24, 0.9)',
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  refBellBadge: {
    position: 'absolute',
    top: -2,
    right: -2,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: colors.neonGreen,
    borderWidth: 1.5,
    borderColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
  },
  refBellBadgeText: {
    fontSize: 9.5,
    fontWeight: '900',
    color: '#050708',
  },
  refGreeting: {
    fontSize: 28,
    fontWeight: '900',
    color: '#FFFFFF',
    letterSpacing: -0.3,
  },
  refSubGreeting: {
    fontSize: 14,
    color: colors.textSecondary,
    marginTop: 2,
    fontWeight: '500',
  },
  runArenaCard: {
    backgroundColor: '#040706',
    borderRadius: 24,
    borderWidth: 1,
    borderColor: 'rgba(0, 255, 157, 0.28)',
    paddingTop: 16,
    paddingBottom: 16,
    paddingHorizontal: 16,
    alignItems: 'center',
    marginBottom: 14,
    overflow: 'hidden',
    position: 'relative',
  },
  smokeBgImage: {
    ...StyleSheet.absoluteFill,
    width: '100%',
    height: '100%',
    opacity: 0.92,
  },
  smokeOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(3, 8, 6, 0.22)',
  },
  runStatusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(4, 12, 9, 0.78)',
    borderWidth: 1,
    borderColor: 'rgba(0, 255, 157, 0.28)',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 5,
    gap: 6,
    marginBottom: 6,
  },
  statusDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  runStatusText: {
    fontSize: 10,
    fontWeight: '900',
    color: '#A9FFE0',
    letterSpacing: 1.0,
  },
  runButtonCenterWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: 2,
  },
  runArenaSub: {
    fontSize: 12,
    color: '#95B5A7',
    textAlign: 'center',
    lineHeight: 17,
    maxWidth: 300,
    marginTop: 4,
  },
  refActivityCard: {
    backgroundColor: '#0D1311',
    borderRadius: 22,
    borderWidth: 1,
    borderColor: 'rgba(95, 242, 24, 0.24)',
    padding: 16,
    marginBottom: 14,
  },
  refActivityHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  refCardTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  refCardTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  refActivityBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(95, 242, 24, 0.12)',
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 4,
    gap: 4,
  },
  refActivityBadgeText: {
    fontSize: 11.5,
    fontWeight: '800',
    color: colors.neonGreen,
  },
  refActivityBody: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 12,
  },
  refActivityLeft: {
    flex: 1,
  },
  refDistRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 5,
  },
  refDistBig: {
    fontSize: 34,
    fontWeight: '900',
    color: '#FFFFFF',
    letterSpacing: -0.8,
  },
  refDistUnit: {
    fontSize: 16,
    fontWeight: '700',
    color: '#CBD5D9',
  },
  refMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 4,
  },
  refMetaText: {
    fontSize: 12.5,
    color: colors.textSecondary,
    fontWeight: '600',
  },
  trendWrap: {
    width: '46%',
    position: 'relative',
    overflow: 'hidden',
  },
  trendFillBar: {
    position: 'absolute',
    width: 8,
    borderTopLeftRadius: 4,
    borderTopRightRadius: 4,
    backgroundColor: 'rgba(95, 242, 24, 0.14)',
  },
  trendSegment: {
    position: 'absolute',
    height: 3,
    borderRadius: 1.5,
    backgroundColor: colors.neonGreen,
    shadowColor: colors.neonGreen,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.9,
    shadowRadius: 6,
  },
  trendLastDot: {
    position: 'absolute',
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#C8FF8A',
    shadowColor: colors.neonGreen,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 1,
    shadowRadius: 6,
  },
  streakHighlightCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#12100C',
    borderColor: 'rgba(255, 159, 46, 0.34)',
    borderRadius: 22,
    paddingVertical: 16,
    paddingHorizontal: 18,
    marginBottom: 14,
    overflow: 'hidden',
  },
  streakHighlightLeft: {
    flex: 1,
    paddingRight: 8,
  },
  streakTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 6,
  },
  streakFireEmoji: {
    fontSize: 18,
  },
  streakTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  streakCountValue: {
    fontSize: 30,
    fontWeight: '900',
    color: '#FFFFFF',
    letterSpacing: -0.5,
  },
  streakSubText: {
    fontSize: 12.5,
    color: colors.textSecondary,
    marginTop: 2,
    fontWeight: '500',
  },
  streakFlameVisual: {
    width: 96,
    height: 88,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  streakGlowAura: {
    position: 'absolute',
    width: 86,
    height: 86,
    borderRadius: 43,
    backgroundColor: 'rgba(255, 120, 20, 0.28)',
    shadowColor: '#FF8C00',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.95,
    shadowRadius: 24,
    elevation: 10,
  },
  streakFlameLayers: {
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    width: 76,
    height: 76,
  },
  flameOuter: {
    position: 'absolute',
    shadowColor: '#FF5A14',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.9,
    shadowRadius: 12,
  },
  flameMid: {
    position: 'absolute',
    bottom: 4,
  },
  flameCore: {
    position: 'absolute',
    bottom: 8,
  },
  refTerritoryCard: {
    backgroundColor: '#0D1311',
    borderRadius: 22,
    padding: 16,
    marginBottom: 14,
  },
  refTerritorySplit: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  refTerritoryLeft: {
    flex: 1,
  },
  refTerritoryArea: {
    fontSize: 28,
    fontWeight: '900',
    color: '#FFFFFF',
    marginTop: 10,
    letterSpacing: -0.5,
  },
  refTerritorySub: {
    fontSize: 13,
    color: colors.textSecondary,
    fontWeight: '500',
    marginTop: 2,
  },
  refTerritoryMiniStats: {
    marginTop: 10,
    alignSelf: 'flex-start',
    backgroundColor: '#070A0B',
    borderWidth: 1,
    borderColor: '#1E2829',
    borderRadius: 10,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  refTerritoryMiniText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#CBD5D9',
  },
  refTerritoryRight: {
    width: 132,
    alignItems: 'center',
    gap: 8,
  },
  refMapThumb: {
    width: '100%',
    height: 88,
    borderRadius: 16,
    overflow: 'hidden',
    backgroundColor: '#070A0B',
    borderWidth: 1.5,
    borderColor: 'rgba(95, 242, 24, 0.5)',
    position: 'relative',
  },
  mapPreviewEmpty: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#090F0B',
    paddingHorizontal: 8,
    gap: 4,
  },
  mapThumbEmptyText: {
    fontSize: 10,
    color: colors.textSecondary,
    fontWeight: '600',
    textAlign: 'center',
  },
  refViewMapBtn: {
    width: '100%',
    backgroundColor: 'rgba(95, 242, 24, 0.14)',
    borderWidth: 1,
    borderColor: colors.neonGreen,
    borderRadius: 999,
    paddingVertical: 7,
    alignItems: 'center',
    justifyContent: 'center',
  },
  refViewMapBtnText: {
    fontSize: 12.5,
    fontWeight: '800',
    color: colors.neonGreen,
  },
  challengeBannerCard: {
    padding: 0,
    overflow: 'hidden',
    borderRadius: 20,
    height: 116,
    marginBottom: 16,
    position: 'relative',
  },
  challengeBannerImg: {
    ...StyleSheet.absoluteFill,
    width: '100%',
    height: '100%',
  },
  challengeBannerOverlay: {
    flex: 1,
    backgroundColor: 'rgba(5, 7, 8, 0.56)',
    padding: 14,
    justifyContent: 'space-between',
  },
  challengeBadgePill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    backgroundColor: 'rgba(95, 242, 24, 0.2)',
    borderWidth: 1,
    borderColor: colors.neonGreen,
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 3,
    gap: 5,
  },
  challengeLiveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.neonGreen,
  },
  challengeBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    color: colors.neonGreen,
  },
  challengeTitle: {
    fontSize: 17,
    fontWeight: '900',
    color: '#FFFFFF',
  },
  challengeMetaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  challengeMetaText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#D7E0E3',
  },
  challengeRewardText: {
    fontSize: 12.5,
    fontWeight: '900',
    color: colors.neonGreen,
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
    backgroundColor: 'rgba(95, 242, 24, 0.12)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(95, 242, 24, 0.34)',
    gap: 4,
  },
  weeklyBadgeText: {
    fontSize: 11,
    fontWeight: '800',
    color: colors.neonGreen,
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
    backgroundColor: '#0B0F10',
    borderRadius: 8,
    justifyContent: 'flex-end',
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#1E2829',
  },
  chartBarFill: {
    width: '100%',
    backgroundColor: 'rgba(95, 242, 24, 0.45)',
    borderRadius: 8,
  },
  todayBarFill: {
    backgroundColor: colors.neonGreen,
  },
  chartDayLabel: {
    fontSize: 10.5,
    fontWeight: '700',
    color: colors.textSecondary,
    marginTop: 6,
  },
  todayDayLabel: {
    color: colors.neonGreen,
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
    backgroundColor: '#0B0F10',
    borderWidth: 1,
    borderColor: 'rgba(95, 242, 24, 0.34)',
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
