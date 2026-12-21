import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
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
import { PlayerAvatar, getInitialsFromName } from '../../components/PlayerAvatar';
import { GlowingCard } from '../../components/GlowingCard';
import {
  leaderboardApi,
  territoryApi,
  LeaderboardRunner,
  TerritoryLeaderboardRunner,
} from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { formatTerritoryArea, sortAndRankTerritoryLeaderboard } from '../../utils/territory';

type Props = CompositeScreenProps<
  BottomTabScreenProps<MainTabParamList, 'LeaderboardTab'>,
  NativeStackScreenProps<RootStackParamList>
>;

type LeaderboardTab = 'today' | 'territory';

interface PodiumRunner {
  rank: number;
  name: string;
  initials: string;
  avatarUrl?: string;
  gender?: string | null;
  sectorsOrRuns: string;
  scoreOrDist: string;
  isCurrentUser: boolean;
  scoreNumber: number;
}

export const LeaderboardScreen: React.FC<Props> = () => {
  const { user } = useAuth();
  const { width: windowWidth } = useWindowDimensions();
  const isDesktop = windowWidth >= 768;

  const [activeTab, setActiveTab] = useState<LeaderboardTab>('today');
  const initialTodayCache = React.useMemo(() => leaderboardApi.peekCachedTodayLeaderboard(), []);
  const initialTerritoryCache = React.useMemo(() => territoryApi.peekCachedLeaderboard(), []);

  const [todayRunners, setTodayRunners] = useState<LeaderboardRunner[]>(
    () => initialTodayCache?.data ?? []
  );
  const [territoryRunners, setTerritoryRunners] = useState<TerritoryLeaderboardRunner[]>(
    () => initialTerritoryCache?.data ?? []
  );
  const [loadedTabs, setLoadedTabs] = useState<{ today: boolean; territory: boolean }>(() => ({
    today: Boolean(initialTodayCache),
    territory: Boolean(initialTerritoryCache),
  }));
  const [isLoading, setIsLoading] = useState(() => !initialTodayCache);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [errorByTab, setErrorByTab] = useState<{ today: string; territory: string }>({
    today: '',
    territory: '',
  });

  const requestSeqRef = useRef(0);
  const loadedTabsRef = useRef(loadedTabs);
  loadedTabsRef.current = loadedTabs;

  const fetchRankings = useCallback(
    async (tabToLoad: LeaderboardTab = activeTab, forceRefresh = false) => {
      const seq = ++requestSeqRef.current;
      const alreadyLoaded = loadedTabsRef.current[tabToLoad];
      const readOpts = forceRefresh ? { forceRefresh: true } : undefined;

      if (!alreadyLoaded && !forceRefresh) {
        setIsLoading(true);
      }
      setErrorByTab((prev) => (prev[tabToLoad] ? { ...prev, [tabToLoad]: '' } : prev));

      try {
        if (tabToLoad === 'territory') {
          const tData = await territoryApi.getLeaderboard(readOpts);
          if (seq === requestSeqRef.current) {
            setTerritoryRunners(Array.isArray(tData) ? tData : []);
            setLoadedTabs((prev) => (prev.territory ? prev : { ...prev, territory: true }));
          }
        } else {
          const data = await leaderboardApi.getTodayLeaderboard(readOpts);
          if (seq === requestSeqRef.current) {
            setTodayRunners(Array.isArray(data) ? data : []);
            setLoadedTabs((prev) => (prev.today ? prev : { ...prev, today: true }));
          }
        }
      } catch (err: any) {
        if (seq === requestSeqRef.current) {
          console.warn('[Leaderboard] Fetch error:', err);
          if (!loadedTabsRef.current[tabToLoad]) {
            setErrorByTab((prev) => ({
              ...prev,
              [tabToLoad]:
                err?.message || 'Unable to load leaderboard. Please check your connection.',
            }));
          }
        }
      } finally {
        if (seq === requestSeqRef.current) {
          setIsLoading(false);
          setIsRefreshing(false);
        }
      }
    },
    [activeTab]
  );

  useFocusEffect(
    useCallback(() => {
      // Keep already-fetched tab data visible (stale-while-revalidate) while honoring TTL & post-mutation invalidation
      if (loadedTabsRef.current[activeTab]) {
        setIsLoading(false);
      }
      fetchRankings(activeTab, false);
    }, [activeTab, fetchRankings])
  );

  const onRefresh = () => {
    setIsRefreshing(true);
    fetchRankings(activeTab, true);
  };

  const handleRetry = () => {
    setIsLoading(!loadedTabsRef.current[activeTab]);
    fetchRankings(activeTab, true);
  };

  const error = errorByTab[activeTab];
  const isCurrentTabLoading =
    (!loadedTabs[activeTab] && !error) || (isLoading && !loadedTabs[activeTab]);

  const currentUserId = user?.id || user?._id;
  const normalizedTerritoryRunners = React.useMemo(
    () => sortAndRankTerritoryLeaderboard(territoryRunners),
    [territoryRunners]
  );
  const activeList = activeTab === 'territory' ? normalizedTerritoryRunners : todayRunners;

  const toPodiumRunner = (item: any | undefined, fallbackRank: number): PodiumRunner | undefined => {
    if (!item) return undefined;
    const displayName = item.name || item.username || 'Runner';
    const isCurrent = Boolean(currentUserId && String(item.userId) === String(currentUserId));

    const runsCount = typeof item.runsCount === 'number' ? item.runsCount : 0;
    const distanceKm = typeof item.totalDistanceKm === 'number' ? item.totalDistanceKm : 0;
    return {
      rank: item.rank || fallbackRank,
      name: displayName,
      initials: getInitialsFromName(displayName),
      avatarUrl: item.avatarUrl,
      gender: item.gender,
      sectorsOrRuns: `${runsCount} ${runsCount === 1 ? 'Run' : 'Runs'}`,
      scoreOrDist: `${distanceKm.toFixed(2)} km`,
      isCurrentUser: isCurrent,
      scoreNumber: distanceKm,
    };
  };

  const podium = {
    first: activeTab === 'territory' ? undefined : toPodiumRunner(activeList[0], 1),
    second: activeTab === 'territory' ? undefined : toPodiumRunner(activeList[1], 2),
    third: activeTab === 'territory' ? undefined : toPodiumRunner(activeList[2], 3),
  };

  const currentUserTerritory =
    activeTab === 'territory' && currentUserId
      ? normalizedTerritoryRunners.find((t) => String(t.userId) === String(currentUserId))
      : undefined;

  const currentUserDistance =
    activeTab !== 'territory' && currentUserId
      ? todayRunners.find((r) => String(r.userId) === String(currentUserId))
      : undefined;

  const currentUserEntry = activeTab === 'territory' ? currentUserTerritory : currentUserDistance;

  const getEmptyCopy = () => {
    if (activeTab === 'territory') {
      return {
        title: 'No Territory Rankings Yet',
        subtitle:
          'No claimed territory scores are recorded yet. Complete valid GPS runs to capture sectors and appear on the leaderboard.',
      };
    }
    return {
      title: 'No Runs Completed Today',
      subtitle:
        'No verified runners have completed a run today (IST). Complete a run to take the daily lead.',
    };
  };

  const emptyCopy = getEmptyCopy();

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
        <View style={[styles.containerWrapper, isDesktop && styles.containerWrapperDesktop]}>
          {/* A. Header */}
          <View style={styles.header}>
            <View style={styles.headerTitleRow}>
              <Ionicons name="trophy" size={22} color={colors.gold} />
              <Text style={styles.headerTitle}>LEADERBOARD</Text>
            </View>
            <Text style={styles.headerSubtitle}>
              {activeTab === 'territory'
                ? 'Territory Area Rankings'
                : "Today's Distance Rankings (IST)"}
            </Text>
          </View>

          {/* Pill Segmented Filter Tabs */}
          <View style={styles.tabRow}>
            {(
              [
                {
                  key: 'today',
                  label: 'Today',
                  accessibilityLabel: 'Today distance leaderboard',
                },
                {
                  key: 'territory',
                  label: 'Territory',
                  accessibilityLabel: 'Territory area leaderboard',
                },
              ] as { key: LeaderboardTab; label: string; accessibilityLabel: string }[]
            ).map((tab) => {
              const isActive = activeTab === tab.key;
              return (
                <TouchableOpacity
                  key={tab.key}
                  accessibilityRole="tab"
                  accessibilityLabel={tab.accessibilityLabel}
                  accessibilityState={{ selected: isActive }}
                  style={[styles.tabBtn, isActive && styles.tabBtnActive]}
                  onPress={() => setActiveTab(tab.key)}
                  activeOpacity={0.82}
                >
                  <Text
                    style={[styles.tabLabel, isActive && styles.tabLabelActive]}
                    numberOfLines={1}
                  >
                    {tab.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {/* Loading / Error / Empty / Real Data States */}
          {isCurrentTabLoading ? (
            <View style={styles.loadingContainer}>
              <ActivityIndicator size="large" color={colors.neonGreen} />
              <Text style={styles.loadingText}>Syncing live rankings...</Text>
            </View>
          ) : error ? (
            <GlowingCard glow="pink" style={styles.stateCard}>
              <View style={[styles.stateIconWrap, { borderColor: 'rgba(255, 84, 126, 0.4)' }]}>
                <Ionicons name="cloud-offline-outline" size={30} color={colors.pink} />
              </View>
              <Text style={styles.errorTitle}>Matrix Uplink Offline</Text>
              <Text style={styles.errorSubtitle}>{error}</Text>
              <TouchableOpacity style={styles.retryBtn} onPress={handleRetry} activeOpacity={0.8}>
                <Text style={styles.retryBtnText}>Reconnect</Text>
              </TouchableOpacity>
            </GlowingCard>
          ) : activeList.length === 0 ? (
            <GlowingCard glow="green" style={styles.stateCard}>
              <View style={styles.stateIconWrap}>
                <Ionicons name="podium-outline" size={30} color={colors.neonGreen} />
              </View>
              <Text style={styles.errorTitle}>{emptyCopy.title}</Text>
              <Text style={styles.errorSubtitle}>{emptyCopy.subtitle}</Text>
              <TouchableOpacity style={styles.retryBtn} onPress={handleRetry} activeOpacity={0.8}>
                <Text style={styles.retryBtnText}>Refresh</Text>
              </TouchableOpacity>
            </GlowingCard>
          ) : (
            <>
              {/* C. Top Three Players Podium (Distance tabs only; Territory renders complete list from #1) */}
              {activeTab !== 'territory' && (
                <View style={styles.podiumContainer}>
                  {/* #2 Left */}
                  <View style={[styles.podiumCol, !podium.second && styles.podiumColVacant]}>
                    <PlayerAvatar
                      name={podium.second?.name}
                      avatarUrl={podium.second?.avatarUrl}
                      gender={podium.second?.gender}
                      size={62}
                      tone="gold"
                      badgeText={podium.second ? `#${podium.second.rank}` : undefined}
                      badgeColor="#CBD5E1"
                    />
                    <Text style={styles.podiumName} numberOfLines={1}>
                      {podium.second ? podium.second.name : 'Unclaimed'}
                    </Text>
                    <Text style={styles.podiumMetric} numberOfLines={1}>
                      {podium.second ? `#${podium.second.rank} • ${podium.second.scoreOrDist}` : 'Open slot'}
                    </Text>
                    <Text style={styles.podiumSub} numberOfLines={1}>
                      {podium.second ? podium.second.sectorsOrRuns : '--'}
                    </Text>
                  </View>

                  {/* #1 Center Elevated */}
                  <View style={[styles.podiumCol, styles.podiumColCenter]}>
                    <PlayerAvatar
                      name={podium.first?.name}
                      avatarUrl={podium.first?.avatarUrl}
                      gender={podium.first?.gender}
                      size={78}
                      tone="gold"
                      showCrown
                      badgeText={podium.first ? `#${podium.first.rank}` : '#1'}
                      badgeColor={colors.gold}
                    />
                    <Text style={[styles.podiumName, styles.podiumNameFirst]} numberOfLines={1}>
                      {podium.first?.name}
                    </Text>
                    <Text style={[styles.podiumMetric, styles.podiumMetricFirst]} numberOfLines={1}>
                      #{podium.first?.rank || 1} • {podium.first?.scoreOrDist}
                    </Text>
                    <Text style={styles.podiumSub} numberOfLines={1}>
                      {podium.first?.sectorsOrRuns}
                    </Text>
                  </View>

                  {/* #3 Right */}
                  <View style={[styles.podiumCol, !podium.third && styles.podiumColVacant]}>
                    <PlayerAvatar
                      name={podium.third?.name}
                      avatarUrl={podium.third?.avatarUrl}
                      gender={podium.third?.gender}
                      size={62}
                      tone="gold"
                      badgeText={podium.third ? `#${podium.third.rank}` : undefined}
                      badgeColor="#FB923C"
                    />
                    <Text style={styles.podiumName} numberOfLines={1}>
                      {podium.third ? podium.third.name : 'Unclaimed'}
                    </Text>
                    <Text style={styles.podiumMetric} numberOfLines={1}>
                      {podium.third ? `#${podium.third.rank} • ${podium.third.scoreOrDist}` : 'Open slot'}
                    </Text>
                    <Text style={styles.podiumSub} numberOfLines={1}>
                      {podium.third ? podium.third.sectorsOrRuns : '--'}
                    </Text>
                  </View>
                </View>
              )}

              {/* Highlighted Current Authenticated Player Standing */}
              {user && (
                <GlowingCard glow="green" style={styles.currentUserCard}>
                  <View style={styles.userCardLeft}>
                    <Text style={styles.currentUserRank}>
                      {currentUserEntry ? `#${currentUserEntry.rank}` : '#--'}
                    </Text>
                    <PlayerAvatar
                      name={currentUserEntry?.name || user.fullName || user.username}
                      avatarUrl={user.avatarUrl}
                      gender={user.gender}
                      size={40}
                      tone="green"
                    />
                    <View style={styles.userInfoCol}>
                      <View style={styles.userNameRow}>
                        <Text style={styles.currentUserName} numberOfLines={1}>
                          {currentUserEntry?.name || user.fullName || user.username}
                        </Text>
                        <View style={styles.youPill}>
                          <Text style={styles.youPillText}>YOU</Text>
                        </View>
                      </View>
                      <Text style={styles.userMetaText} numberOfLines={1}>
                        {activeTab === 'territory'
                          ? currentUserTerritory
                            ? currentUserTerritory.areaKm2 > 0
                              ? `Captured Territory • Rank #${currentUserTerritory.rank}`
                              : `No territory yet • Rank #${currentUserTerritory.rank}`
                            : user.privacySettings?.showInLeaderboards === false
                              ? 'Hidden in privacy settings'
                              : 'No territory yet'
                          : currentUserDistance
                            ? `${currentUserDistance.runsCount} ${
                                currentUserDistance.runsCount === 1 ? 'Run' : 'Runs'
                              } • ${currentUserDistance.totalDistanceKm.toFixed(2)} km`
                            : user.privacySettings?.showInLeaderboards === false
                              ? 'Hidden in privacy settings'
                              : 'No runs today yet'}
                      </Text>
                    </View>
                  </View>
                  <Text style={styles.currentUserScore}>
                    {activeTab === 'territory'
                      ? currentUserTerritory
                        ? formatTerritoryArea(currentUserTerritory.areaKm2)
                        : '0.000000 km²'
                      : `${(currentUserDistance?.totalDistanceKm ?? 0).toFixed(2)} km`}
                  </Text>
                </GlowingCard>
              )}

              {/* D. Complete Scrollable Ranking List (ALL owners #1..#N on Territory; #4..#N below podium on Distance tabs) */}
              {(activeTab === 'territory' ? activeList.length > 0 : activeList.length > 3) && (
                <View style={styles.runnerList}>
                  {(activeTab === 'territory' ? activeList : activeList.slice(3)).map((item: any, idx) => {
                    const rankNum = item.rank || (activeTab === 'territory' ? idx + 1 : idx + 4);
                    const isCurrent = Boolean(
                      currentUserId && String(item.userId) === String(currentUserId)
                    );
                    const scoreStr =
                      activeTab === 'territory'
                        ? formatTerritoryArea(item.areaKm2)
                        : `${(item.totalDistanceKm ?? 0).toFixed(2)} km`;
                    const metaStr =
                      activeTab === 'territory'
                        ? (item.areaKm2 || 0) > 0
                          ? 'Captured Area'
                          : 'No territory yet'
                        : `${item.runsCount || 0} ${
                            (item.runsCount || 0) === 1 ? 'Run' : 'Runs'
                          }`;

                    const isTopThree = activeTab === 'territory' && rankNum <= 3;
                    const pillBgOverride =
                      rankNum === 1
                        ? '#FACC15'
                        : rankNum === 2
                          ? '#CBD5E1'
                          : rankNum === 3
                            ? '#FB923C'
                            : undefined;

                    return (
                      <View
                        key={`${activeTab}-${item.userId || idx}`}
                        style={[styles.runnerRowCard, isCurrent && styles.runnerRowCardActive]}
                      >
                        <Text
                          style={[
                            styles.rowRankNum,
                            isTopThree && { color: pillBgOverride },
                            isCurrent && { color: colors.neonGreen },
                          ]}
                        >
                          {rankNum}
                        </Text>

                        <PlayerAvatar
                          name={item.name || item.username}
                          avatarUrl={item.avatarUrl}
                          gender={item.gender}
                          size={38}
                          tone={isCurrent ? 'green' : isTopThree ? 'gold' : 'purple'}
                        />

                        <View style={styles.rowInfo}>
                          <View style={styles.nameWithBadge}>
                            <Text
                              style={[styles.rowName, isCurrent && { color: colors.neonGreen }]}
                              numberOfLines={1}
                            >
                              {item.name || item.username}
                            </Text>
                            {isCurrent && (
                              <View style={styles.youSmallPill}>
                                <Text style={styles.youSmallText}>YOU</Text>
                              </View>
                            )}
                          </View>
                          <Text style={styles.rowMeta} numberOfLines={1}>
                            {scoreStr} • {metaStr}
                          </Text>
                        </View>

                        <View
                          style={[
                            styles.rowRankPill,
                            isTopThree && { borderColor: pillBgOverride, backgroundColor: `${pillBgOverride}22` },
                            isCurrent && styles.rowRankPillActive,
                          ]}
                        >
                          <Text
                            style={[
                              styles.rowRankPillText,
                              isTopThree && { color: pillBgOverride },
                              isCurrent && { color: '#050708' },
                            ]}
                          >
                            #{rankNum}
                          </Text>
                        </View>
                      </View>
                    );
                  })}
                </View>
              )}
            </>
          )}
        </View>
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
    paddingTop: 12,
    paddingBottom: 32,
    alignItems: 'center',
  },
  scrollContentDesktop: {
    paddingVertical: 24,
  },
  containerWrapper: {
    width: '100%',
    maxWidth: 520,
  },
  containerWrapperDesktop: {
    maxWidth: 700,
  },
  header: {
    alignItems: 'center',
    marginBottom: 14,
  },
  headerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerTitle: {
    fontSize: 22,
    fontWeight: '900',
    color: '#FFFFFF',
    letterSpacing: 1.4,
  },
  headerSubtitle: {
    fontSize: 11.5,
    color: colors.textSecondary,
    marginTop: 2,
    fontWeight: '600',
  },
  tabRow: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    padding: 4,
    marginBottom: 18,
  },
  tabBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 9,
    paddingHorizontal: 6,
    borderRadius: 999,
  },
  tabBtnActive: {
    backgroundColor: colors.neonGreen,
    ...shadows.greenGlow,
  },
  tabLabel: {
    fontSize: 12.5,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  tabLabelActive: {
    color: colors.textInverse,
    fontWeight: '900',
  },
  loadingContainer: {
    paddingVertical: 56,
    alignItems: 'center',
  },
  loadingText: {
    color: colors.textSecondary,
    fontSize: 13,
    marginTop: 12,
  },
  stateCard: {
    alignItems: 'center',
    paddingVertical: 30,
    paddingHorizontal: 22,
  },
  stateIconWrap: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: colors.backgroundElevated,
    borderWidth: 1,
    borderColor: 'rgba(95, 242, 24, 0.36)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  errorTitle: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '800',
    marginTop: 12,
    textAlign: 'center',
  },
  errorSubtitle: {
    color: colors.textSecondary,
    fontSize: 12,
    textAlign: 'center',
    marginTop: 6,
    marginBottom: 18,
    lineHeight: 18,
  },
  retryBtn: {
    backgroundColor: colors.neonGreen,
    paddingHorizontal: 22,
    paddingVertical: 10,
    borderRadius: 999,
    ...shadows.greenGlow,
  },
  retryBtnText: {
    color: '#050708',
    fontWeight: '900',
    fontSize: 13,
  },
  // Podium
  podiumContainer: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    alignItems: 'flex-end',
    backgroundColor: colors.backgroundElevated,
    borderRadius: 24,
    paddingTop: 16,
    paddingBottom: 18,
    paddingHorizontal: 8,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    marginBottom: 16,
    ...shadows.md,
  },
  podiumCol: {
    flex: 1,
    alignItems: 'center',
    paddingHorizontal: 4,
  },
  podiumColVacant: {
    opacity: 0.45,
  },
  podiumColCenter: {
    flex: 1.15,
    paddingBottom: 8,
  },
  podiumName: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#FFFFFF',
    marginTop: 10,
    textAlign: 'center',
  },
  podiumNameFirst: {
    color: colors.gold,
    fontSize: 14,
  },
  podiumMetric: {
    fontSize: 11.5,
    fontWeight: '800',
    color: colors.gold,
    marginTop: 2,
    textAlign: 'center',
  },
  podiumMetricFirst: {
    fontSize: 12.5,
  },
  podiumSub: {
    fontSize: 10,
    color: colors.textSecondary,
    marginTop: 2,
    fontWeight: '600',
  },
  // Authenticated User Card
  currentUserCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#0F180D',
    borderRadius: 18,
    padding: 14,
    marginBottom: 14,
  },
  userCardLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    paddingRight: 8,
  },
  currentUserRank: {
    fontSize: 16,
    fontWeight: '900',
    color: colors.neonGreen,
    minWidth: 32,
  },
  userInfoCol: {
    flex: 1,
    marginLeft: 10,
  },
  userNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  currentUserName: {
    fontSize: 14,
    fontWeight: '800',
    color: '#FFFFFF',
    flexShrink: 1,
  },
  youPill: {
    backgroundColor: colors.neonGreen,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 1,
  },
  youPillText: {
    fontSize: 9,
    fontWeight: '900',
    color: '#050708',
  },
  userMetaText: {
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 2,
  },
  currentUserScore: {
    fontSize: 14,
    fontWeight: '900',
    color: colors.neonGreen,
  },
  // Remaining Runners List
  runnerList: {
    gap: 10,
  },
  runnerRowCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
  },
  runnerRowCardActive: {
    borderColor: colors.neonGreen,
    backgroundColor: '#0F190D',
  },
  rowRankNum: {
    fontSize: 14,
    fontWeight: '900',
    color: colors.textSecondary,
    width: 28,
  },
  rowInfo: {
    flex: 1,
    marginLeft: 12,
    paddingRight: 8,
  },
  nameWithBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  rowName: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#FFFFFF',
    flexShrink: 1,
  },
  youSmallPill: {
    backgroundColor: colors.neonGreen,
    borderRadius: 5,
    paddingHorizontal: 5,
    paddingVertical: 1,
  },
  youSmallText: {
    fontSize: 8.5,
    fontWeight: '900',
    color: '#050708',
  },
  rowMeta: {
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 2,
    fontWeight: '600',
  },
  rowRankPill: {
    minWidth: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    borderWidth: 1.5,
    borderColor: colors.surfaceBorder,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 6,
  },
  rowRankPillActive: {
    backgroundColor: colors.neonGreen,
    borderColor: colors.neonGreen,
  },
  rowRankPillText: {
    fontSize: 11.5,
    fontWeight: '900',
    color: '#D7E0E3',
  },
});
