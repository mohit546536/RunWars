import React, { useState, useRef, useCallback } from 'react';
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
import { useFocusEffect } from '@react-navigation/native';
import { colors, shadows } from '../../theme/colors';
import { useAuth } from '../../context/AuthContext';
import {
  activitiesApi,
  ActivityRecord,
  ActivitySummary,
  RegisteredPlayerRecord,
  territoryApi,
} from '../../services/api';
import {
  EnrichedTerritoryRecord,
  buildOpponentPaletteMap,
  calculateTerritoryAreaKm2,
  clusterTerritoriesByProximity,
  formatRemainingOwnership,
  formatRunDistanceKm,
  formatTerritoryArea,
  getTerritoryVisualTheme,
  sumVerifiedRunningDistanceKm,
} from '../../utils/territory';
import { PlayerAvatar } from '../../components/PlayerAvatar';
import {
  TerritoryMapView,
  TerritoryMapViewRef,
} from '../../components/territory/TerritoryMapView';

async function fetchAllUserActivities(token: string): Promise<ActivityRecord[]> {
  const pageSize = 100;
  const collected: ActivityRecord[] = [];
  for (let page = 1; page <= 10; page++) {
    const batch = await activitiesApi.getActivities(token, page, pageSize);
    collected.push(...batch);
    if (batch.length < pageSize) {
      break;
    }
  }
  return collected;
}

export const TerritoryScreen: React.FC = () => {
  const { user, token } = useAuth();

  const mapRef = useRef<TerritoryMapViewRef | null>(null);
  const fetchSeqRef = useRef(0);

  const [territories, setTerritories] = useState<EnrichedTerritoryRecord[]>([]);
  const [playersById, setPlayersById] = useState<Record<string, RegisteredPlayerRecord>>({});
  const [myDistanceKm, setMyDistanceKm] = useState<number | null>(null);
  const [myCompletedRuns, setMyCompletedRuns] = useState<number | null>(null);
  const [resolvedUserId, setResolvedUserId] = useState<string | undefined>(user?.id || user?._id);

  const [selectedTerritory, setSelectedTerritory] = useState<EnrichedTerritoryRecord | null>(null);

  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeClusterIdx, setActiveClusterIdx] = useState(0);

  const authUserId = user?.id || user?._id;
  const currentUserId = resolvedUserId || authUserId;
  const clusters = React.useMemo(
    () => clusterTerritoriesByProximity(territories, currentUserId),
    [territories, currentUserId]
  );

  const handleCycleCluster = useCallback(() => {
    if (clusters.length === 0) return;
    const nextIdx = (activeClusterIdx + 1) % clusters.length;
    setActiveClusterIdx(nextIdx);
    mapRef.current?.fitTerritories(clusters[nextIdx].territories);
  }, [clusters, activeClusterIdx]);

  const handleFitActiveCluster = useCallback(() => {
    if (clusters.length === 0) {
      mapRef.current?.fitTerritories(territories);
      return;
    }
    const cur = clusters[activeClusterIdx % clusters.length];
    mapRef.current?.fitTerritories(cur.territories);
  }, [clusters, activeClusterIdx, territories]);

  const loadTerritoryData = useCallback(async () => {
    const seq = ++fetchSeqRef.current;
    setIsLoading(true);
    setError(null);

    if (!token) {
      setTerritories([]);
      setPlayersById({});
      setMyDistanceKm(null);
      setMyCompletedRuns(null);
      setError('Please log in to view shared territories.');
      setIsLoading(false);
      return;
    }

    try {
      const [worldRes, playersRes, activitiesRes, summaryRes] = await Promise.allSettled([
        territoryApi.getTerritories(undefined, undefined, undefined, undefined, token),
        territoryApi.getPlayers(token),
        fetchAllUserActivities(token),
        activitiesApi.getSummary(token),
      ]);

      if (seq !== fetchSeqRef.current) return;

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
      }
      setPlayersById(playerMap);

      if (activitiesRes.status === 'fulfilled') {
        const computed = sumVerifiedRunningDistanceKm(activitiesRes.value);
        setMyDistanceKm(computed.totalKm);
        setMyCompletedRuns(computed.completedRunsCount);
      } else if (summaryRes.status === 'fulfilled') {
        const summary: ActivitySummary = summaryRes.value;
        setMyDistanceKm(
          typeof summary?.allTime?.totalKm === 'number' && Number.isFinite(summary.allTime.totalKm)
            ? summary.allTime.totalKm
            : null
        );
        setMyCompletedRuns(
          typeof summary?.allTime?.totalRuns === 'number' ? summary.allTime.totalRuns : null
        );
      } else {
        setMyDistanceKm(null);
        setMyCompletedRuns(null);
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
              (activeUid && String(item.ownerId) === activeUid ? user?.avatarUrl : undefined);
            const ownerGender =
              ownerPlayer?.gender ||
              item.ownerGender ||
              (activeUid && String(item.ownerId) === activeUid ? user?.gender : undefined);
            const rawRank =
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

        setTerritories(list);
        setSelectedTerritory((prev) =>
          prev ? list.find((item) => item._id === prev._id) || null : null
        );
      } else {
        setTerritories([]);
        setError(worldRes.reason?.message || 'Unable to connect to territory servers.');
      }
    } catch (err: any) {
      if (seq !== fetchSeqRef.current) return;
      setError(err?.message || 'Failed to load shared territory map.');
    } finally {
      if (seq === fetchSeqRef.current) {
        setIsLoading(false);
      }
    }
  }, [token, authUserId, user?.avatarUrl, user?.gender]);

  // Refresh data & trigger map resize whenever Territory tab gains focus
  useFocusEffect(
    useCallback(() => {
      loadTerritoryData();
      mapRef.current?.invalidateSize?.();
      const t = setTimeout(() => {
        mapRef.current?.invalidateSize?.();
      }, 160);
      return () => clearTimeout(t);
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
          onPress={() => setSelectedTerritory(null)}
          accessibilityLabel="Dismiss territory details"
        />

        <View
          style={[styles.detailSheet, { borderColor: theme.strokeColor }]}
          onStartShouldSetResponder={() => true}
        >
          <View style={styles.detailHeader}>
            <View style={styles.detailHeaderLeft}>
              <PlayerAvatar
                name={ownerName}
                avatarUrl={ownerProfile?.avatarUrl || selectedTerritory.ownerAvatarUrl}
                gender={ownerProfile?.gender || selectedTerritory.ownerGender}
                size={40}
                tone={isMine ? 'cyan' : 'gold'}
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
                        isMine && { color: '#070B1B' },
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
              onPress={() => setSelectedTerritory(null)}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              accessibilityLabel="Close territory details"
            >
              <Ionicons name="close-circle" size={24} color="#64748B" />
            </TouchableOpacity>
          </View>

          <View style={styles.detailGrid}>
            <View style={styles.detailItem}>
              <Text style={styles.detailLabel}>TOTAL RUN DISTANCE</Text>
              <Text style={[styles.detailValue, { color: colors.neonCyan }]} numberOfLines={1}>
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
        {/* Minimal Compact Territory Header (No Dashboard Cards) */}
        <View style={styles.headerPanel}>
          <Text style={styles.title}>TERRITORY</Text>
          <TouchableOpacity
            style={styles.refreshBtn}
            onPress={loadTerritoryData}
            activeOpacity={0.8}
            accessibilityLabel="Refresh territories"
          >
            {isLoading ? (
              <ActivityIndicator size="small" color={colors.neonCyan} />
            ) : (
              <Ionicons name="refresh" size={16} color="#E2E8F0" />
            )}
          </TouchableOpacity>
        </View>

        {/* Full-Height Geographical Background + Player Territory Boundaries */}
        <View style={styles.mapWrap}>
          <TerritoryMapView
            ref={mapRef}
            territories={territories}
            selectedTerritory={selectedTerritory}
            currentUserId={currentUserId}
            isLoadingData={isLoading}
            onSelectTerritory={setSelectedTerritory}
          />

          {/* Compact Battle Zone & Interactive Zoom Controls */}
          {!isLoading && !error && territories.length > 0 && !selectedTerritory ? (
            <>
              {clusters.length > 0 && (
                <TouchableOpacity
                  style={styles.zoneChip}
                  onPress={clusters.length > 1 ? handleCycleCluster : handleFitActiveCluster}
                  activeOpacity={0.85}
                  accessibilityLabel={
                    clusters.length > 1 ? 'Switch territory battle zone' : 'Center territory zone'
                  }
                >
                  <Ionicons name="navigate-circle" size={16} color={colors.neonCyan} />
                  <Text style={styles.zoneChipText} numberOfLines={1}>
                    {clusters.length > 1
                      ? `Zone ${(activeClusterIdx % clusters.length) + 1}/${clusters.length}: ${
                          clusters[activeClusterIdx % clusters.length].label
                        }`
                      : clusters[0].label}
                  </Text>
                  {clusters.length > 1 && (
                    <Ionicons name="chevron-forward" size={14} color={colors.textSecondary} />
                  )}
                </TouchableOpacity>
              )}

              <View style={styles.mapControlsCol}>
                <TouchableOpacity
                  style={styles.mapCtrlBtn}
                  onPress={() => mapRef.current?.zoomIn()}
                  activeOpacity={0.8}
                  accessibilityLabel="Zoom in"
                >
                  <Ionicons name="add" size={18} color="#FFFFFF" />
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.mapCtrlBtn}
                  onPress={() => mapRef.current?.zoomOut()}
                  activeOpacity={0.8}
                  accessibilityLabel="Zoom out"
                >
                  <Ionicons name="remove" size={18} color="#FFFFFF" />
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.mapCtrlBtn}
                  onPress={handleFitActiveCluster}
                  activeOpacity={0.8}
                  accessibilityLabel="Fit active territory zone"
                >
                  <Ionicons name="scan-outline" size={17} color={colors.neonCyan} />
                </TouchableOpacity>
              </View>
            </>
          ) : null}

          {/* Connection / Auth Error State */}
          {!isLoading && error ? (
            <View style={styles.overlayBanner}>
              <View style={styles.errorCard}>
                <Ionicons name="cloud-offline-outline" size={26} color={colors.accentRed} />
                <Text style={styles.stateTitle}>Territory Map Offline</Text>
                <Text style={styles.stateSubtitle}>{error}</Text>
                <TouchableOpacity style={styles.retryBtn} onPress={loadTerritoryData}>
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
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.backgroundElevated,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(39, 232, 255, 0.2)',
    zIndex: 10,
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
  zoneChip: {
    position: 'absolute',
    top: 12,
    left: 12,
    maxWidth: '72%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(11, 18, 40, 0.92)',
    borderWidth: 1,
    borderColor: 'rgba(39, 232, 255, 0.4)',
    borderRadius: 18,
    paddingHorizontal: 11,
    paddingVertical: 7,
    zIndex: 18,
    ...shadows.md,
  },
  zoneChipText: {
    color: '#F1F5F9',
    fontSize: 11.5,
    fontWeight: '800',
    flexShrink: 1,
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
    backgroundColor: 'rgba(11, 18, 40, 0.92)',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.35)',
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
    backgroundColor: colors.neonCyan,
    paddingHorizontal: 18,
    paddingVertical: 8,
    borderRadius: 12,
    ...shadows.cyanGlow,
  },
  retryBtnText: {
    color: '#070B1B',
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
    backgroundColor: 'rgba(4, 8, 22, 0.25)',
  },
  detailSheet: {
    width: '100%',
    maxWidth: 520,
    backgroundColor: colors.backgroundElevated,
    borderRadius: 22,
    padding: 16,
    borderWidth: 1.5,
    borderColor: 'rgba(39, 232, 255, 0.5)',
    ...shadows.cyanGlow,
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
