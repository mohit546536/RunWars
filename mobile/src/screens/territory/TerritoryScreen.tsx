import React, { useState, useRef, useCallback, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  Pressable,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useIsFocused, useNavigation } from '@react-navigation/native';
import { colors, shadows } from '../../theme/colors';
import { useAuth } from '../../context/AuthContext';
import {
  activitiesApi,
  ActivitySummary,
  RegisteredPlayerRecord,
  territoryApi,
  TerritoryRecord,
} from '../../services/api';
import {
  EnrichedTerritoryRecord,
  buildOpponentPaletteMap,
  calculateTerritoryAreaKm2,
  formatRemainingOwnership,
  formatRunDistanceKm,
  formatTerritoryArea,
  getTerritoryVisualTheme,
  sortAndRankTerritoryLeaderboard,
} from '../../utils/territory';
import { PlayerAvatar } from '../../components/PlayerAvatar';
import {
  TerritoryMapView,
  TerritoryMapViewRef,
} from '../../components/territory/TerritoryMapView';

function areEnrichedTerritoriesEquivalent(
  prev: EnrichedTerritoryRecord[],
  next: EnrichedTerritoryRecord[],
  sameRawWorld: boolean
): boolean {
  if (prev.length !== next.length) return false;
  for (let i = 0; i < prev.length; i += 1) {
    const a = prev[i];
    const b = next[i];
    if (
      a._id !== b._id ||
      a.ownerId !== b.ownerId ||
      a.ownerName !== b.ownerName ||
      a.ownerUsername !== b.ownerUsername ||
      a.ownerAvatarUrl !== b.ownerAvatarUrl ||
      a.ownerGender !== b.ownerGender ||
      a.ownerRank !== b.ownerRank ||
      a.ownerDistanceKm !== b.ownerDistanceKm ||
      a.ownerRunsCount !== b.ownerRunsCount ||
      a.areaKm2 !== b.areaKm2 ||
      a.status !== b.status ||
      a.capturedAt !== b.capturedAt ||
      a.lastQualifyingRunAt !== b.lastQualifyingRunAt ||
      a.expiresAt !== b.expiresAt ||
      a.atRisk !== b.atRisk ||
      a.attackStatus !== b.attackStatus
    ) {
      return false;
    }
    if (
      !sameRawWorld &&
      (JSON.stringify(a.geometry) !== JSON.stringify(b.geometry) ||
        JSON.stringify(a.polygons) !== JSON.stringify(b.polygons))
    ) {
      return false;
    }
  }
  return true;
}

export const TerritoryScreen: React.FC = () => {
  const { user, token } = useAuth();
  const isScreenFocused = useIsFocused();
  const navigation = useNavigation<any>();

  const mapRef = useRef<TerritoryMapViewRef | null>(null);
  const fetchSeqRef = useRef(0);
  const userAvatarRef = useRef(user?.avatarUrl);
  const userGenderRef = useRef(user?.gender);

  useEffect(() => {
    userAvatarRef.current = user?.avatarUrl;
    userGenderRef.current = user?.gender;
  }, [user?.avatarUrl, user?.gender]);

  // Seed initial state synchronously from shared cache (stale-while-revalidate)
  const initialCachedWorld = React.useMemo(
    () =>
      token
        ? territoryApi.peekCachedTerritories(undefined, undefined, undefined, undefined, token)
        : null,
    // Seed once on mount only; updates flow through loadTerritoryData
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );
  const initialCachedPlayers = React.useMemo(
    () => (token ? territoryApi.peekCachedPlayers(token) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );
  const initialCachedLeaderboard = React.useMemo(
    () => territoryApi.peekCachedLeaderboard(),
    []
  );

  const hasLoadedDataRef = useRef(Boolean(initialCachedWorld));
  const lastRawWorldRef = useRef<TerritoryRecord[] | null>(initialCachedWorld?.data ?? null);

  const initialTopRankedUserId = React.useMemo(() => {
    if (initialCachedLeaderboard?.data) {
      const ranked = sortAndRankTerritoryLeaderboard(initialCachedLeaderboard.data);
      const topPositive = ranked.find((entry) => entry.areaKm2 > 0);
      if (topPositive?.userId) return String(topPositive.userId);
    }
    if (initialCachedWorld?.data) {
      const owned = initialCachedWorld.data.filter(
        (item) =>
          Boolean(item.ownerId && item.ownerId.trim().length > 0) &&
          item.status !== 'unclaimed' &&
          item.ownerUsername !== 'unclaimed'
      );
      const fallbackTop = [...owned].sort(
        (a, b) => (calculateTerritoryAreaKm2(b) || 0) - (calculateTerritoryAreaKm2(a) || 0)
      )[0]?.ownerId;
      if (fallbackTop) return String(fallbackTop);
    }
    return undefined;
  }, [initialCachedLeaderboard, initialCachedWorld]);

  const [territories, setTerritories] = useState<EnrichedTerritoryRecord[]>(() => {
    if (!initialCachedWorld?.data) return [];
    return initialCachedWorld.data
      .filter(
        (item) =>
          Boolean(item.ownerId && item.ownerId.trim().length > 0) &&
          item.status !== 'unclaimed' &&
          item.ownerUsername !== 'unclaimed'
      )
      .map((item) => ({
        ...item,
        areaKm2: calculateTerritoryAreaKm2(item),
      }));
  });
  const [playersById, setPlayersById] = useState<Record<string, RegisteredPlayerRecord>>(() => {
    const map: Record<string, RegisteredPlayerRecord> = {};
    if (initialCachedPlayers?.data?.data) {
      for (const p of initialCachedPlayers.data.data) {
        if (p?.userId) map[String(p.userId)] = p;
      }
    }
    return map;
  });
  const [myDistanceKm, setMyDistanceKm] = useState<number | null>(null);
  const [myCompletedRuns, setMyCompletedRuns] = useState<number | null>(null);
  const [resolvedUserId, setResolvedUserId] = useState<string | undefined>(
    initialCachedPlayers?.data?.currentUserId || user?.id || user?._id
  );
  const [topRankedUserId, setTopRankedUserId] = useState<string | undefined>(initialTopRankedUserId);
  const [cameraSequenceTrigger, setCameraSequenceTrigger] = useState(0);

  const [selectedTerritory, setSelectedTerritory] = useState<EnrichedTerritoryRecord | null>(null);

  const [isLoading, setIsLoading] = useState(() => !initialCachedWorld);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const authUserId = user?.id || user?._id;
  const currentUserId = resolvedUserId || authUserId;

  const handleFitArena = useCallback(() => {
    mapRef.current?.cancelAutoSequence?.();
    mapRef.current?.fitArena();
  }, []);

  const loadTerritoryData = useCallback(async (forceRefresh = false) => {
    const seq = ++fetchSeqRef.current;
    const showFullLoading = !hasLoadedDataRef.current;
    if (showFullLoading) {
      setIsLoading(true);
    } else {
      setIsRefreshing(true);
    }
    setError(null);

    if (!token) {
      hasLoadedDataRef.current = false;
      setTerritories([]);
      setPlayersById({});
      setMyDistanceKm(null);
      setMyCompletedRuns(null);
      setError('Please log in to view shared territories.');
      setIsLoading(false);
      setIsRefreshing(false);
      return;
    }

    const readOpts = forceRefresh ? { forceRefresh: true } : undefined;

    try {
      // Avoid downloading paginated full activity histories / routeCoordinates;
      // players & territories already supply verified distance and run counts.
      const [worldRes, leaderboardRes, playersRes] = await Promise.allSettled([
        territoryApi.getTerritories(undefined, undefined, undefined, undefined, token, readOpts),
        territoryApi.getLeaderboard(readOpts),
        territoryApi.getPlayers(token, readOpts),
      ]);

      if (seq !== fetchSeqRef.current) return;

      const rankedLeaderboard =
        leaderboardRes.status === 'fulfilled'
          ? sortAndRankTerritoryLeaderboard(leaderboardRes.value)
          : [];
      const rankByOwnerId = new Map<string, number>();
      rankedLeaderboard.forEach((entry) => {
        rankByOwnerId.set(String(entry.userId), entry.rank);
      });

      const playerMap: Record<string, RegisteredPlayerRecord> = {};
      let activeUid = authUserId ? String(authUserId) : '';

      if (playersRes.status === 'fulfilled') {
        if (playersRes.value.currentUserId) {
          activeUid = String(playersRes.value.currentUserId);
          setResolvedUserId(activeUid);
        }
        for (const p of playersRes.value.data) {
          if (p?.userId) {
            playerMap[String(p.userId)] = p;
          }
        }
        setPlayersById(playerMap);
      }

      const myPlayer = activeUid ? playerMap[activeUid] : undefined;
      if (
        myPlayer &&
        typeof myPlayer.totalDistanceKm === 'number' &&
        Number.isFinite(myPlayer.totalDistanceKm)
      ) {
        setMyDistanceKm(myPlayer.totalDistanceKm);
        setMyCompletedRuns(
          typeof myPlayer.runsCount === 'number' && Number.isFinite(myPlayer.runsCount)
            ? myPlayer.runsCount
            : null
        );
      } else {
        // Fallback to cached/lightweight summary ONLY when players response lacks current user stats
        try {
          const summary: ActivitySummary = await activitiesApi.getSummary(token, readOpts);
          if (seq !== fetchSeqRef.current) return;
          setMyDistanceKm(
            typeof summary?.allTime?.totalKm === 'number' && Number.isFinite(summary.allTime.totalKm)
              ? summary.allTime.totalKm
              : null
          );
          setMyCompletedRuns(
            typeof summary?.allTime?.totalRuns === 'number' ? summary.allTime.totalRuns : null
          );
        } catch {
          if (seq === fetchSeqRef.current && !hasLoadedDataRef.current) {
            setMyDistanceKm(null);
            setMyCompletedRuns(null);
          }
        }
      }

      if (worldRes.status === 'fulfilled') {
        const list: EnrichedTerritoryRecord[] = worldRes.value
          .filter(
            (item) =>
              Boolean(item.ownerId && item.ownerId.trim().length > 0) &&
              item.status !== 'unclaimed' &&
              item.ownerUsername !== 'unclaimed'
          )
          .map((item) => {
            const areaKm2 = calculateTerritoryAreaKm2(item);
            const ownerPlayer = item.ownerId ? playerMap[String(item.ownerId)] : undefined;
            const ownerAvatarUrl =
              ownerPlayer?.avatarUrl ||
              item.ownerAvatarUrl ||
              (activeUid && String(item.ownerId) === activeUid ? userAvatarRef.current : undefined);
            const ownerGender =
              ownerPlayer?.gender ||
              item.ownerGender ||
              (activeUid && String(item.ownerId) === activeUid ? userGenderRef.current : undefined);
            const leaderboardRank = item.ownerId ? rankByOwnerId.get(String(item.ownerId)) : undefined;
            const rawRank =
              (typeof leaderboardRank === 'number' ? `#${leaderboardRank}` : undefined) ||
              (ownerPlayer && typeof ownerPlayer.territoryRank === 'number'
                ? `#${ownerPlayer.territoryRank}`
                : undefined) ||
              (ownerPlayer && typeof ownerPlayer.rank === 'number' ? `#${ownerPlayer.rank}` : undefined) ||
              item.ownerRank ||
              (item as any).rank;

            return {
              ...item,
              areaKm2,
              ownerAvatarUrl: ownerAvatarUrl || undefined,
              ownerGender: ownerGender || undefined,
              ownerRank:
                typeof rawRank === 'string' && rawRank.trim()
                  ? rawRank.trim()
                  : typeof rawRank === 'number' && Number.isFinite(rawRank)
                    ? `#${rawRank}`
                    : undefined,
              ownerDistanceKm:
                typeof ownerPlayer?.totalDistanceKm === 'number'
                  ? ownerPlayer.totalDistanceKm
                  : item.ownerDistanceKm,
              ownerRunsCount:
                typeof ownerPlayer?.runsCount === 'number'
                  ? ownerPlayer.runsCount
                  : item.ownerRunsCount,
              lastQualifyingRunAt: item.lastQualifyingRunAt || item.capturedAt,
            };
          });

        const fallbackTop =
          [...list].sort((a, b) => (b.areaKm2 || 0) - (a.areaKm2 || 0))[0]?.ownerId;
        const topPositiveOwner = rankedLeaderboard.find((entry) => entry.areaKm2 > 0);
        const resolvedTopId = topPositiveOwner?.userId
          ? String(topPositiveOwner.userId)
          : fallbackTop
            ? String(fallbackTop)
            : undefined;

        const sameRawWorld = lastRawWorldRef.current === worldRes.value;
        lastRawWorldRef.current = worldRes.value;
        hasLoadedDataRef.current = true;
        setTopRankedUserId((prev) => (prev === resolvedTopId ? prev : resolvedTopId));
        setTerritories((prev) =>
          areEnrichedTerritoriesEquivalent(prev, list, sameRawWorld) ? prev : list
        );
        if (showFullLoading || forceRefresh) {
          setCameraSequenceTrigger((n) => n + 1);
        }
        setSelectedTerritory((prev) =>
          prev ? list.find((item) => item._id === prev._id) || null : null
        );
      } else if (!hasLoadedDataRef.current) {
        setTopRankedUserId(undefined);
        setTerritories([]);
        setError(worldRes.reason?.message || 'Unable to connect to territory servers.');
      }
    } catch (err: any) {
      if (seq !== fetchSeqRef.current) return;
      if (!hasLoadedDataRef.current) {
        setError(err?.message || 'Failed to load shared territory map.');
      }
    } finally {
      if (seq === fetchSeqRef.current) {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    }
  }, [token, authUserId]);

  const handleManualRefresh = useCallback(() => {
    loadTerritoryData(true);
  }, [loadTerritoryData]);

  // Refresh data (honoring TTL cache) & trigger map resize whenever Territory tab gains focus
  useFocusEffect(
    useCallback(() => {
      loadTerritoryData(false);
      mapRef.current?.invalidateSize?.();
      const t = setTimeout(() => {
        mapRef.current?.invalidateSize?.();
      }, 160);
      return () => {
        clearTimeout(t);
        mapRef.current?.cancelAutoSequence?.();
      };
    }, [loadTerritoryData])
  );

  const formatTimestamp = (iso?: string | null) => {
    if (!iso) return null;
    const d = new Date(iso);
    if (isNaN(d.getTime())) return null;
    return d.toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const opponentPaletteMap = buildOpponentPaletteMap(territories, currentUserId);

  const renderSelectedDetailsSheet = () => {
    if (!selectedTerritory) return null;

    const theme = getTerritoryVisualTheme(selectedTerritory, currentUserId, opponentPaletteMap);
    const isMine = theme.category === 'mine';
    const ownerIdKey = String(selectedTerritory.ownerId || '');
    const ownerProfile = playersById[ownerIdKey];

    const ownerName =
      ownerProfile?.name ||
      selectedTerritory.ownerName ||
      selectedTerritory.ownerUsername ||
      'Unavailable';
    const ownerUsername = ownerProfile?.username || selectedTerritory.ownerUsername;

    const ownerDistanceKm =
      typeof selectedTerritory.ownerDistanceKm === 'number'
        ? selectedTerritory.ownerDistanceKm
        : typeof ownerProfile?.totalDistanceKm === 'number'
          ? ownerProfile.totalDistanceKm
          : isMine
            ? myDistanceKm
            : null;

    const ownerRunsCount =
      typeof selectedTerritory.ownerRunsCount === 'number'
        ? selectedTerritory.ownerRunsCount
        : typeof ownerProfile?.runsCount === 'number'
          ? ownerProfile.runsCount
          : isMine
            ? myCompletedRuns
            : null;

    const areaKm2 =
      typeof selectedTerritory.areaKm2 === 'number'
        ? selectedTerritory.areaKm2
        : calculateTerritoryAreaKm2(selectedTerritory);
    const areaText = areaKm2 !== null ? formatTerritoryArea(areaKm2) : 'Unavailable';

    const rankText =
      selectedTerritory.ownerRank ||
      (ownerProfile && typeof ownerProfile.rank === 'number' ? `#${ownerProfile.rank}` : 'Unavailable');

    const pointsText =
      typeof selectedTerritory.score === 'number' && Number.isFinite(selectedTerritory.score)
        ? `${selectedTerritory.score.toLocaleString()} pts`
        : 'Unavailable';

    const ownershipStatus = isMine ? 'Your Territory' : theme.statusLabel;

    const remainingText =
      formatRemainingOwnership(
        selectedTerritory.expiresAt,
        selectedTerritory.remainingOwnershipSeconds
      ) || 'Unavailable';

    const lastQualifyingRun =
      formatTimestamp(selectedTerritory.lastQualifyingRunAt || selectedTerritory.capturedAt) ||
      'Unavailable';

    return (
      <View style={styles.detailOverlayRoot} pointerEvents="box-none">
        {/* Tap outside card backdrop closes the detail sheet */}
        <Pressable
          style={styles.detailBackdrop}
          onPress={() => {
            mapRef.current?.cancelAutoSequence?.();
            setSelectedTerritory(null);
          }}
          accessibilityLabel="Dismiss territory details"
        />

        <View
          style={[styles.detailSheet, { borderColor: theme.strokeColor }]}
          onStartShouldSetResponder={() => {
            mapRef.current?.cancelAutoSequence?.();
            return true;
          }}
        >
          <View style={styles.detailHeader}>
            <View style={styles.detailHeaderLeft}>
              <PlayerAvatar
                name={ownerName}
                avatarUrl={ownerProfile?.avatarUrl || selectedTerritory.ownerAvatarUrl}
                gender={ownerProfile?.gender || selectedTerritory.ownerGender}
                size={40}
                tone={isMine ? 'green' : 'gold'}
                badgeText={rankText !== 'Unavailable' ? rankText : undefined}
              />
              <View style={styles.detailIdentity}>
                <View style={styles.detailNameRow}>
                  <Text style={styles.detailOwnerName} numberOfLines={1}>
                    {ownerName}
                  </Text>
                  <View style={[styles.statusBadge, { backgroundColor: theme.badgeColor }]}>
                    <Text
                      style={[
                        styles.statusBadgeText,
                        isMine && { color: '#050708' },
                      ]}
                    >
                      {ownershipStatus}
                    </Text>
                  </View>
                </View>
                {ownerUsername ? (
                  <Text style={styles.detailHandle} numberOfLines={1}>
                    @{ownerUsername}
                  </Text>
                ) : null}
              </View>
            </View>

            <TouchableOpacity
              onPress={() => {
                mapRef.current?.cancelAutoSequence?.();
                setSelectedTerritory(null);
              }}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              accessibilityLabel="Close territory details"
            >
              <Ionicons name="close-circle" size={24} color="#64748B" />
            </TouchableOpacity>
          </View>

          <View style={styles.detailGrid}>
            <View style={styles.detailItem}>
              <Text style={styles.detailLabel}>TOTAL RUN DISTANCE</Text>
              <Text style={[styles.detailValue, { color: colors.neonGreen }]} numberOfLines={1}>
                {ownerDistanceKm !== null ? formatRunDistanceKm(ownerDistanceKm) : 'Unavailable'}
              </Text>
              {ownerRunsCount !== null ? (
                <Text style={styles.detailSub} numberOfLines={1}>
                  {ownerRunsCount} {ownerRunsCount === 1 ? 'run' : 'runs'}
                </Text>
              ) : null}
            </View>

            <View style={styles.detailItem}>
              <Text style={styles.detailLabel}>TERRITORY AREA</Text>
              <Text style={[styles.detailValue, { color: theme.strokeColor }]} numberOfLines={1}>
                {areaText}
              </Text>
              <Text style={styles.detailSub} numberOfLines={1}>
                {pointsText}
              </Text>
            </View>

            <View style={styles.detailItem}>
              <Text style={styles.detailLabel}>RANK</Text>
              <Text
                style={[
                  styles.detailValue,
                  rankText === 'Unavailable' && styles.unavailableValue,
                ]}
                numberOfLines={1}
              >
                {rankText}
              </Text>
              <Text style={styles.detailSub} numberOfLines={1}>
                {ownershipStatus}
              </Text>
            </View>

            <View style={styles.detailItem}>
              <Text style={styles.detailLabel}>OWNERSHIP TIME</Text>
              <Text
                style={[
                  styles.detailValue,
                  remainingText === 'Unavailable' && styles.unavailableValue,
                ]}
                numberOfLines={1}
              >
                {remainingText}
              </Text>
              <Text style={styles.detailSub} numberOfLines={1}>
                Last run: {lastQualifyingRun}
              </Text>
            </View>
          </View>
        </View>
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
      <View style={styles.rootWrap}>
        {/* Minimal Compact Territory Header + Map/Leaderboard Switch */}
        <View style={styles.headerPanel}>
          <View style={styles.headerTitleRow}>
            <Text style={styles.title}>TERRITORY</Text>
            <TouchableOpacity
              style={styles.refreshBtn}
              onPress={handleManualRefresh}
              activeOpacity={0.8}
              accessibilityLabel="Refresh territories"
            >
              {isLoading || isRefreshing ? (
                <ActivityIndicator size="small" color={colors.neonGreen} />
              ) : (
                <Ionicons name="refresh" size={16} color="#FFFFFF" />
              )}
            </TouchableOpacity>
          </View>
          <View style={styles.modeSwitchRow}>
            <View style={[styles.modeSwitchPill, styles.modeSwitchPillActive]}>
              <Text style={styles.modeSwitchTextActive}>Map</Text>
            </View>
            <TouchableOpacity
              style={styles.modeSwitchPill}
              onPress={() => navigation.navigate('LeaderboardTab')}
              activeOpacity={0.8}
              accessibilityLabel="Open Leaderboard"
            >
              <Text style={styles.modeSwitchText}>Leaderboard</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Full-Height Shared Territory Arena Map */}
        <View style={styles.mapWrap}>
          <TerritoryMapView
            ref={mapRef}
            territories={territories}
            selectedTerritory={selectedTerritory}
            currentUserId={currentUserId}
            topRankedUserId={topRankedUserId}
            isScreenFocused={isScreenFocused}
            cameraSequenceTrigger={cameraSequenceTrigger}
            isLoadingData={isLoading}
            onSelectTerritory={setSelectedTerritory}
          />

          {/* Compact Arena Zoom & Fit-All Controls */}
          {!isLoading && !error && territories.length > 0 && !selectedTerritory ? (
            <View style={styles.mapControlsCol}>
              <TouchableOpacity
                style={styles.mapCtrlBtn}
                onPress={() => {
                  mapRef.current?.cancelAutoSequence?.();
                  mapRef.current?.zoomIn();
                }}
                activeOpacity={0.8}
                accessibilityLabel="Zoom in"
              >
                <Ionicons name="add" size={18} color="#FFFFFF" />
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.mapCtrlBtn}
                onPress={() => {
                  mapRef.current?.cancelAutoSequence?.();
                  mapRef.current?.zoomOut();
                }}
                activeOpacity={0.8}
                accessibilityLabel="Zoom out"
              >
                <Ionicons name="remove" size={18} color="#FFFFFF" />
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.mapCtrlBtn}
                onPress={handleFitArena}
                activeOpacity={0.8}
                accessibilityLabel="Fit territory arena"
              >
                <Ionicons name="scan-outline" size={17} color={colors.neonGreen} />
              </TouchableOpacity>
            </View>
          ) : null}

          {/* Connection / Auth Error State */}
          {!isLoading && error ? (
            <View style={styles.overlayBanner}>
              <View style={styles.errorCard}>
                <Ionicons name="cloud-offline-outline" size={26} color={colors.accentRed} />
                <Text style={styles.stateTitle}>Territory Map Offline</Text>
                <Text style={styles.stateSubtitle}>{error}</Text>
                <TouchableOpacity style={styles.retryBtn} onPress={handleManualRefresh}>
                  <Text style={styles.retryBtnText}>Retry</Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : null}

          {/* Clean Territory Details Bottom Sheet (Shown ONLY when a territory is tapped) */}
          {renderSelectedDetailsSheet()}
        </View>
      </View>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    width: '100%',
    height: '100%',
    backgroundColor: colors.background,
  },
  rootWrap: {
    flex: 1,
    width: '100%',
    height: '100%',
    backgroundColor: colors.background,
  },
  headerPanel: {
    width: '100%',
    backgroundColor: colors.backgroundElevated,
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(95, 242, 24, 0.22)',
    gap: 10,
    zIndex: 10,
  },
  headerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  modeSwitchRow: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    padding: 3,
  },
  modeSwitchPill: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modeSwitchPillActive: {
    backgroundColor: colors.neonGreen,
    ...shadows.greenGlow,
  },
  modeSwitchText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  modeSwitchTextActive: {
    fontSize: 13,
    fontWeight: '900',
    color: colors.textInverse,
  },
  title: {
    fontSize: 17,
    fontWeight: '900',
    color: '#FFFFFF',
    letterSpacing: 1.1,
  },
  refreshBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    justifyContent: 'center',
    alignItems: 'center',
  },
  mapWrap: {
    flex: 1,
    width: '100%',
    height: '100%',
    minHeight: 0,
    position: 'relative',
    overflow: 'hidden',
    backgroundColor: colors.background,
  },
  mapControlsCol: {
    position: 'absolute',
    right: 12,
    bottom: 18,
    gap: 8,
    zIndex: 18,
  },
  mapCtrlBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(11, 15, 16, 0.94)',
    borderWidth: 1,
    borderColor: 'rgba(95, 242, 24, 0.34)',
    justifyContent: 'center',
    alignItems: 'center',
    ...shadows.md,
  },
  overlayBanner: {
    position: 'absolute',
    bottom: 20,
    left: 16,
    right: 16,
    zIndex: 20,
  },
  errorCard: {
    backgroundColor: colors.surface,
    borderRadius: 18,
    padding: 18,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255, 84, 126, 0.45)',
    ...shadows.lg,
  },
  stateTitle: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '800',
    marginTop: 8,
  },
  stateSubtitle: {
    color: colors.textSecondary,
    fontSize: 12,
    textAlign: 'center',
    marginTop: 4,
    marginBottom: 12,
  },
  retryBtn: {
    backgroundColor: colors.neonGreen,
    paddingHorizontal: 18,
    paddingVertical: 8,
    borderRadius: 999,
    ...shadows.greenGlow,
  },
  retryBtnText: {
    color: '#050708',
    fontWeight: '900',
    fontSize: 12,
  },
  detailOverlayRoot: {
    ...StyleSheet.absoluteFill,
    justifyContent: 'flex-end',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingBottom: 14,
    zIndex: 35,
  },
  detailBackdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(5, 7, 8, 0.42)',
  },
  detailSheet: {
    width: '100%',
    maxWidth: 520,
    backgroundColor: colors.backgroundElevated,
    borderRadius: 22,
    padding: 16,
    borderWidth: 1.5,
    borderColor: 'rgba(95, 242, 24, 0.5)',
    ...shadows.greenGlow,
    zIndex: 36,
  },
  detailHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  detailHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    paddingRight: 8,
    gap: 10,
  },
  detailIdentity: {
    flex: 1,
    minWidth: 0,
  },
  detailNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  detailOwnerName: {
    fontSize: 15,
    fontWeight: '900',
    color: '#FFFFFF',
  },
  detailHandle: {
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 2,
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 9,
  },
  statusBadgeText: {
    color: '#FFFFFF',
    fontSize: 9.5,
    fontWeight: '900',
  },
  detailGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  detailItem: {
    width: '48%',
    backgroundColor: colors.surface,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
  },
  detailLabel: {
    fontSize: 9,
    fontWeight: '800',
    color: colors.textMuted,
    letterSpacing: 0.6,
    marginBottom: 2,
  },
  detailValue: {
    fontSize: 13.5,
    fontWeight: '900',
    color: '#FFFFFF',
  },
  detailSub: {
    fontSize: 10,
    color: colors.textSecondary,
    marginTop: 2,
  },
  unavailableValue: {
    color: colors.textMuted,
    fontWeight: '600',
  },
});
