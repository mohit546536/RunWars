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
import { CompositeScreenProps } from '@react-navigation/native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { MainTabParamList, RootStackParamList } from '../../types/navigation';
import { colors, shadows } from '../../theme/colors';
import { PlayerAvatar, getInitialsFromName } from '../../components/PlayerAvatar';
import { GlowingCard } from '../../components/GlowingCard';
import { RankBadge, RANK_TIER_CONFIG, RankTier } from '../../components/RankBadge';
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

type LeaderboardTab = 'allTime' | 'weekly' | 'territory';

const RANK_TIERS: RankTier[] = ['E', 'D', 'C', 'B', 'A', 'S'];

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

  const [activeTab, setActiveTab] = useState<LeaderboardTab>('territory');
  const [selectedTier, setSelectedTier] = useState<RankTier>('B');
  const [runners, setRunners] = useState<LeaderboardRunner[]>([]);
  const [territoryRunners, setTerritoryRunners] = useState<TerritoryLeaderboardRunner[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState('');

  const requestSeqRef = useRef(0);

  const fetchRankings = useCallback(
    async (tabToLoad: LeaderboardTab = activeTab) => {
      const seq = ++requestSeqRef.current;
      setError('');
      try {
        if (tabToLoad === 'territory') {
          const tData = await territoryApi.getLeaderboard();
          if (seq === requestSeqRef.current) {
            setTerritoryRunners(Array.isArray(tData) ? tData : []);
          }
        } else {
          const data = await leaderboardApi.getLeaderboard(tabToLoad);
          if (seq === requestSeqRef.current) {
            setRunners(Array.isArray(data) ? data : []);
          }
        }
      } catch (err: any) {
        if (seq === requestSeqRef.current) {
          console.warn('[Leaderboard] Fetch error:', err);
          setError(err?.message || 'Unable to load leaderboard. Please check your connection.');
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

  useEffect(() => {
    setIsLoading(true);
    fetchRankings(activeTab);
  }, [activeTab, fetchRankings]);

  const onRefresh = () => {
    setIsRefreshing(true);
    fetchRankings(activeTab);
  };

  const handleRetry = () => {
    setIsLoading(true);
    fetchRankings(activeTab);
  };

  const currentUserId = user?.id || user?._id;
  const normalizedTerritoryRunners = React.useMemo(
    () => sortAndRankTerritoryLeaderboard(territoryRunners),
    [territoryRunners]
  );
  const activeList = activeTab === 'territory' ? normalizedTerritoryRunners : runners;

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
      ? runners.find((r) => String(r.userId) === String(currentUserId))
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
    if (activeTab === 'weekly') {
      return {
        title: 'No Weekly Runs Yet',
        subtitle:
          'No verified runs have been recorded this week. Start a run to claim the weekly lead.',
      };
    }
    return {
      title: 'No Rankings Available',
      subtitle:
        'No verified running activities have been recorded yet. Complete a run to rank on the leaderboard.',
    };
  };

  const emptyCopy = getEmptyCopy();
  const inspectedTier = RANK_TIER_CONFIG[selectedTier];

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
        <View style={[styles.containerWrapper, isDesktop && styles.containerWrapperDesktop]}>
          {/* A. Header */}
          <View style={styles.header}>
            <Text style={styles.headerTitle}>LEADERBOARD</Text>
            <Text style={styles.headerSubtitle}>Global Dominance Rankings</Text>
          </View>

          {/* Supported Ranking Filter Tabs (with Reference Cyan Dot Underline) */}
          <View style={styles.tabRow}>
            {(
              [
                { key: 'allTime', label: 'Global' },
                { key: 'weekly', label: 'Weekly Sprint' },
                { key: 'territory', label: 'Territory' },
              ] as { key: LeaderboardTab; label: string }[]
            ).map((tab) => {
              const isActive = activeTab === tab.key;
              return (
                <TouchableOpacity
                  key={tab.key}
                  style={styles.tabBtn}
                  onPress={() => setActiveTab(tab.key)}
                  activeOpacity={0.8}
                >
                  <Text style={[styles.tabLabel, isActive && styles.tabLabelActive]}>
                    {tab.label}
                  </Text>
                  <View style={[styles.tabDot, isActive && styles.tabDotActive]} />
                </TouchableOpacity>
              );
            })}
          </View>

          {/* B. Rank Progression Visual Track (E -> S) */}
          <View style={styles.progressionCard}>
            <View style={styles.progressionTrackWrap}>
              <View style={styles.progressionLine} />
              <View style={styles.progressionBadgesRow}>
                {RANK_TIERS.map((tier) => (
                  <RankBadge
                    key={tier}
                    tier={tier}
                    size={tier === selectedTier ? 42 : 34}
                    active={tier === selectedTier}
                    onPress={() => setSelectedTier(tier)}
                  />
                ))}
              </View>
            </View>
            <Text style={[styles.tierCaption, { color: inspectedTier.color }]}>
              {inspectedTier.label} •{' '}
              <Text style={styles.tierCaptionSub}>
                {inspectedTier.subtitle} (Visual tier categories)
              </Text>
            </Text>
          </View>

          {/* Loading / Error / Empty / Real Data States */}
          {isLoading ? (
            <View style={styles.loadingContainer}>
              <ActivityIndicator size="large" color={colors.neonCyan} />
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
            <GlowingCard glow="cyan" style={styles.stateCard}>
              <View style={styles.stateIconWrap}>
                <Ionicons name="podium-outline" size={30} color={colors.neonCyan} />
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
                <GlowingCard glow="cyan" style={styles.currentUserCard}>
                  <View style={styles.userCardLeft}>
                    <Text style={styles.currentUserRank}>
                      {currentUserEntry ? `#${currentUserEntry.rank}` : '#--'}
                    </Text>
                    <PlayerAvatar
                      name={currentUserEntry?.name || user.fullName || user.username}
                      avatarUrl={user.avatarUrl}
                      gender={user.gender}
                      size={40}
                      tone="cyan"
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
                              : '0 Runs • 0.00 km'}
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
                        key={item.userId || idx}
                        style={[styles.runnerRowCard, isCurrent && styles.runnerRowCardActive]}
                      >
                        <Text
                          style={[
                            styles.rowRankNum,
                            isTopThree && { color: pillBgOverride },
                            isCurrent && { color: colors.neonCyan },
                          ]}
                        >
                          {rankNum}
                        </Text>

                        <PlayerAvatar
                          name={item.name || item.username}
                          avatarUrl={item.avatarUrl}
                          gender={item.gender}
                          size={38}
                          tone={isCurrent ? 'cyan' : isTopThree ? 'gold' : 'purple'}
                        />

                        <View style={styles.rowInfo}>
                          <View style={styles.nameWithBadge}>
                            <Text
                              style={[styles.rowName, isCurrent && { color: colors.neonCyan }]}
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
                              isCurrent && { color: '#070B1B' },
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
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 18,
    gap: 26,
  },
  tabBtn: {
    alignItems: 'center',
    paddingVertical: 4,
  },
  tabLabel: {
    fontSize: 13.5,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  tabLabelActive: {
    color: colors.neonCyan,
    fontWeight: '800',
  },
  tabDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: 'transparent',
    marginTop: 5,
  },
  tabDotActive: {
    backgroundColor: colors.neonCyan,
    shadowColor: colors.neonCyan,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.9,
    shadowRadius: 6,
  },
  progressionCard: {
    backgroundColor: colors.backgroundElevated,
    borderRadius: 20,
    paddingVertical: 14,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    marginBottom: 22,
    alignItems: 'center',
  },
  progressionTrackWrap: {
    width: '100%',
    justifyContent: 'center',
    position: 'relative',
    marginBottom: 10,
  },
  progressionLine: {
    position: 'absolute',
    left: 26,
    right: 26,
    height: 2,
    backgroundColor: '#24315E',
  },
  progressionBadgesRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 4,
  },
  tierCaption: {
    fontSize: 11,
    fontWeight: '800',
    textAlign: 'center',
  },
  tierCaptionSub: {
    color: colors.textSecondary,
    fontWeight: '600',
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
    borderColor: 'rgba(39, 232, 255, 0.38)',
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
    backgroundColor: colors.neonCyan,
    paddingHorizontal: 22,
    paddingVertical: 10,
    borderRadius: 14,
    ...shadows.cyanGlow,
  },
  retryBtnText: {
    color: '#070B1B',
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
    backgroundColor: '#101A3B',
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
    color: colors.neonCyan,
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
    backgroundColor: colors.neonCyan,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 1,
  },
  youPillText: {
    fontSize: 9,
    fontWeight: '900',
    color: '#070B1B',
  },
  userMetaText: {
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 2,
  },
  currentUserScore: {
    fontSize: 14,
    fontWeight: '900',
    color: colors.neonCyan,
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
    borderColor: colors.neonCyan,
    backgroundColor: '#112247',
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
    backgroundColor: colors.neonCyan,
    borderRadius: 5,
    paddingHorizontal: 5,
    paddingVertical: 1,
  },
  youSmallText: {
    fontSize: 8.5,
    fontWeight: '900',
    color: '#070B1B',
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
    backgroundColor: 'rgba(167, 107, 255, 0.16)',
    borderWidth: 1.5,
    borderColor: colors.purple,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 6,
  },
  rowRankPillActive: {
    backgroundColor: colors.neonCyan,
    borderColor: colors.neonCyan,
  },
  rowRankPillText: {
    fontSize: 11.5,
    fontWeight: '900',
    color: '#E9D5FF',
  },
});
