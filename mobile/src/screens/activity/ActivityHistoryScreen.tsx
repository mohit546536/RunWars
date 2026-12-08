import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../types/navigation';
import { colors, shadows } from '../../theme/colors';
import { Card } from '../../components/Card';
import { ConfirmDialogModal } from '../../components/ConfirmDialogModal';
import { useAuth } from '../../context/AuthContext';
import { useRunning } from '../../context/RunningContext';
import { activitiesApi, ActivityRecord } from '../../services/api';

type Props = NativeStackScreenProps<RootStackParamList, 'ActivityHistory'>;

export const ActivityHistoryScreen: React.FC<Props> = ({ navigation }) => {
  const { token } = useAuth();
  const { notifyActivityMutation } = useRunning();
  const { width: windowWidth } = useWindowDimensions();
  const isDesktop = windowWidth >= 768;

  const [activities, setActivities] = useState<ActivityRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [activityToDelete, setActivityToDelete] = useState<ActivityRecord | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const fetchActivities = useCallback(async () => {
    if (!token) {
      setIsLoading(false);
      return;
    }
    setErrorMsg(null);
    try {
      const records = await activitiesApi.getActivities(token, 1, 100);
      setActivities(records);
    } catch (err: any) {
      console.warn('[ActivityHistory] Error fetching runs:', err);
      setErrorMsg(err.message || 'Failed to load activity records.');
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [token]);

  useEffect(() => {
    fetchActivities();
  }, [fetchActivities]);

  useFocusEffect(
    useCallback(() => {
      fetchActivities();
    }, [fetchActivities])
  );

  const onRefresh = () => {
    setIsRefreshing(true);
    fetchActivities();
  };

  const handleRequestDelete = (item: ActivityRecord) => {
    if (deletingId) return;
    setDeleteError(null);
    setActivityToDelete(item);
  };

  const handleConfirmDelete = async () => {
    if (!token || !activityToDelete || deletingId) return;
    const target = activityToDelete;
    setDeletingId(target._id);
    setDeleteError(null);
    try {
      await activitiesApi.deleteActivity(token, target._id);
      setActivities((prev) => prev.filter((item) => item._id !== target._id));
      setActivityToDelete(null);
      notifyActivityMutation();
      // Sync with backend list to guarantee summary accuracy
      fetchActivities();
    } catch (err: any) {
      setActivityToDelete(null);
      setDeleteError(err?.message || 'Unable to delete activity. Please try again.');
    } finally {
      setDeletingId(null);
    }
  };

  const formatDuration = (seconds: number): string => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    if (mins >= 60) {
      const hrs = Math.floor(mins / 60);
      const remMins = mins % 60;
      return `${hrs}h ${remMins}m ${secs}s`;
    }
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  const formatDateTime = (dateString: string): string => {
    const d = new Date(dateString);
    if (isNaN(d.getTime())) return 'Recent Run';
    return d.toLocaleDateString(undefined, {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  // Cumulative stats
  const totalKm = activities.reduce((acc, a) => acc + (a.distanceKm || 0), 0);
  const totalCalories = activities.reduce((acc, a) => acc + (a.calories || 0), 0);
  const totalRuns = activities.length;

  const renderActivityCard = ({ item }: { item: ActivityRecord }) => {
    const hasRoute =
      Array.isArray(item.routeCoordinates) && item.routeCoordinates.length >= 2;

    return (
      <TouchableOpacity
        onPress={() =>
          navigation.navigate('ActivityDetail', {
            activityId: item._id,
            initialData: item,
          })
        }
        activeOpacity={0.75}
        style={styles.cardTouchWrap}
      >
        <Card style={styles.activityCard}>
          {/* Card Top: Title, Date, Chevron */}
          <View style={styles.cardHeader}>
            <View style={styles.headerLeft}>
              <View style={styles.typeIconCircle}>
                <Ionicons name="footsteps" size={16} color={colors.primary} />
              </View>
              <View>
                <Text style={styles.activityTitle}>{item.title || 'Outdoor Run'}</Text>
                <Text style={styles.activityDate}>{formatDateTime(item.completedAt)}</Text>
              </View>
            </View>

            <View style={styles.headerRight}>
              {hasRoute && (
                <View style={styles.routeBadge}>
                  <Ionicons name="navigate-outline" size={12} color={colors.primary} />
                  <Text style={styles.routeBadgeText}>GPS Route</Text>
                </View>
              )}
              <TouchableOpacity
                style={styles.deleteIconBtn}
                onPress={(e: any) => {
                  e?.stopPropagation?.();
                  handleRequestDelete(item);
                }}
                disabled={deletingId === item._id}
                accessibilityLabel={`Delete ${item.title || 'Outdoor Run'}`}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                {deletingId === item._id ? (
                  <ActivityIndicator size="small" color="#F87171" />
                ) : (
                  <Ionicons name="trash-outline" size={16} color="#F87171" />
                )}
              </TouchableOpacity>
              <Ionicons name="chevron-forward" size={18} color="#94A3B8" />
            </View>
          </View>

          {/* Primary Distance Highlight */}
          <View style={styles.distanceRow}>
            <Text style={styles.distanceValue}>{item.distanceKm.toFixed(2)}</Text>
            <Text style={styles.distanceUnit}>KM</Text>
          </View>

          {/* Metrics Grid Row */}
          <View style={styles.metricsGridRow}>
            <View style={styles.metricItem}>
              <Text style={styles.metricLabel}>DURATION</Text>
              <Text style={styles.metricValue}>
                {formatDuration(item.durationSeconds || 0)}
              </Text>
            </View>

            <View style={styles.metricDivider} />

            <View style={styles.metricItem}>
              <Text style={styles.metricLabel}>AVG PACE</Text>
              <Text style={styles.metricValue}>{item.avgPace || "0'00\""}/km</Text>
            </View>

            <View style={styles.metricDivider} />

            <View style={styles.metricItem}>
              <Text style={styles.metricLabel}>CALORIES</Text>
              <Text style={styles.metricValue}>{item.calories || 0} kcal</Text>
            </View>
          </View>
        </Card>
      </TouchableOpacity>
    );
  };

  const renderHeader = () => (
    <View style={styles.listHeaderContainer}>
      {/* Top Banner with Stats Summary */}
      {totalRuns > 0 && (
        <Card style={styles.summaryRibbon}>
          <View style={styles.ribbonItem}>
            <Text style={styles.ribbonNumber}>{totalKm.toFixed(1)}</Text>
            <Text style={styles.ribbonLabel}>TOTAL KM</Text>
          </View>

          <View style={styles.ribbonDivider} />

          <View style={styles.ribbonItem}>
            <Text style={styles.ribbonNumber}>{totalRuns}</Text>
            <Text style={styles.ribbonLabel}>TOTAL RUNS</Text>
          </View>

          <View style={styles.ribbonDivider} />

          <View style={styles.ribbonItem}>
            <Text style={styles.ribbonNumber}>{Math.round(totalCalories)}</Text>
            <Text style={styles.ribbonLabel}>KCAL BURNED</Text>
          </View>
        </Card>
      )}

      <View style={styles.sectionHeaderRow}>
        <Text style={styles.sectionTitle}>
          {totalRuns > 0 ? `ALL WORKOUTS (${totalRuns})` : 'WORKOUT LOG'}
        </Text>
        <Text style={styles.sectionSubtitle}>Sorted newest first</Text>
      </View>

      {deleteError ? (
        <View style={styles.deleteErrorBanner}>
          <Ionicons name="alert-circle-outline" size={16} color="#FCA5A5" />
          <Text style={styles.deleteErrorText}>{deleteError}</Text>
        </View>
      ) : null}
    </View>
  );

  const renderEmpty = () => {
    if (isLoading) return null;

    if (errorMsg) {
      return (
        <Card style={styles.emptyCard}>
          <View style={[styles.emptyIconCircle, { backgroundColor: '#FEF2F2' }]}>
            <Ionicons name="alert-circle-outline" size={32} color="#DC2626" />
          </View>
          <Text style={styles.emptyTitle}>Could not load activities</Text>
          <Text style={styles.emptySubtitle}>{errorMsg}</Text>
          <TouchableOpacity
            style={styles.retryBtn}
            onPress={fetchActivities}
            activeOpacity={0.8}
          >
            <Ionicons name="refresh" size={14} color="#FFFFFF" style={{ marginRight: 6 }} />
            <Text style={styles.retryBtnText}>Retry Connection</Text>
          </TouchableOpacity>
        </Card>
      );
    }

    return (
      <Card style={styles.emptyCard}>
        <View style={styles.emptyIconCircle}>
          <Ionicons name="footsteps-outline" size={36} color={colors.primary} />
        </View>
        <Text style={styles.emptyTitle}>No Recorded Runs Yet</Text>
        <Text style={styles.emptySubtitle}>
          Complete your first outdoor running session using the GPS Map tracker. All your distance, pace, and route records will be safely archived here.
        </Text>
        <TouchableOpacity
          style={styles.startRunBtn}
          onPress={() => navigation.navigate('Main', { screen: 'MapTab' } as any)}
          activeOpacity={0.85}
        >
          <Ionicons name="play" size={16} color="#FFFFFF" style={{ marginRight: 8 }} />
          <Text style={styles.startRunBtnText}>Record Your First Run</Text>
        </TouchableOpacity>
      </Card>
    );
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      {/* Top Header Bar */}
      <View style={styles.topHud}>
        <TouchableOpacity
          style={styles.backBtn}
          onPress={() => navigation.goBack()}
          activeOpacity={0.8}
          accessibilityLabel="Go back"
        >
          <Ionicons name="arrow-back" size={20} color="#FFFFFF" />
        </TouchableOpacity>

        <View style={styles.titleWrap}>
          <Text style={styles.headerTitle}>Activity History</Text>
          <Text style={styles.headerSub}>Personal Running Archive</Text>
        </View>

        <View style={styles.headerRightPlaceholder} />
      </View>

      {/* Main Content List */}
      <View style={[styles.mainLayout, isDesktop && styles.mainLayoutDesktop]}>
        {isLoading && !isRefreshing ? (
          <View style={styles.loadingContainer}>
            <ActivityIndicator size="large" color={colors.primary} />
            <Text style={styles.loadingText}>Fetching authenticated activity records...</Text>
          </View>
        ) : (
          <FlatList
            data={activities}
            keyExtractor={(item) => item._id}
            renderItem={renderActivityCard}
            ListHeaderComponent={renderHeader}
            ListEmptyComponent={renderEmpty}
            contentContainerStyle={styles.listContent}
            showsVerticalScrollIndicator={false}
            refreshControl={
              <RefreshControl
                refreshing={isRefreshing}
                onRefresh={onRefresh}
                tintColor={colors.primary}
                colors={[colors.primary]}
              />
            }
          />
        )}
      </View>

      <ConfirmDialogModal
        visible={!!activityToDelete}
        title="Delete Saved Activity?"
        message={
          activityToDelete
            ? `Are you sure you want to permanently delete "${activityToDelete.title || 'Outdoor Run'}" (${activityToDelete.distanceKm.toFixed(2)} km)? Your stats and territories will be recalculated.`
            : ''
        }
        cancelLabel="Cancel"
        confirmLabel="Delete"
        destructive
        isLoading={!!deletingId}
        onCancel={() => {
          if (!deletingId) setActivityToDelete(null);
        }}
        onConfirm={handleConfirmDelete}
      />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#070A0F',
  },
  topHud: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#070A0F',
    borderBottomWidth: 1,
    borderBottomColor: '#1E293B',
    zIndex: 10,
    ...shadows.subtle,
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#111622',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#1E293B',
  },
  titleWrap: {
    alignItems: 'center',
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  headerSub: {
    fontSize: 11,
    color: '#94A3B8',
    fontWeight: '500',
  },
  headerRightPlaceholder: {
    width: 38,
  },
  mainLayout: {
    flex: 1,
    width: '100%',
  },
  mainLayoutDesktop: {
    maxWidth: 680,
    alignSelf: 'center',
  },
  listContent: {
    paddingHorizontal: 16,
    paddingVertical: 16,
    paddingBottom: 40,
  },
  listHeaderContainer: {
    marginBottom: 8,
  },
  summaryRibbon: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    alignItems: 'center',
    paddingVertical: 16,
    paddingHorizontal: 12,
    borderRadius: 18,
    backgroundColor: '#111622',
    borderWidth: 1,
    borderColor: '#1E293B',
    marginBottom: 20,
    ...shadows.sm,
  },
  ribbonItem: {
    alignItems: 'center',
    flex: 1,
  },
  ribbonNumber: {
    fontSize: 20,
    fontWeight: '800',
    color: '#FFFFFF',
    marginBottom: 2,
  },
  ribbonLabel: {
    fontSize: 9,
    fontWeight: '700',
    color: '#00FF87',
    letterSpacing: 0.6,
  },
  ribbonDivider: {
    width: 1,
    height: 30,
    backgroundColor: '#1E293B',
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
    marginTop: 4,
  },
  sectionTitle: {
    fontSize: 11,
    fontWeight: '800',
    color: '#94A3B8',
    letterSpacing: 0.8,
  },
  sectionSubtitle: {
    fontSize: 11,
    color: '#64748B',
  },
  cardTouchWrap: {
    marginBottom: 14,
  },
  activityCard: {
    padding: 16,
    borderRadius: 18,
    backgroundColor: '#111622',
    borderWidth: 1,
    borderColor: '#1E293B',
    ...shadows.sm,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  typeIconCircle: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: '#161F2E',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 10,
  },
  activityTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  activityDate: {
    fontSize: 11,
    color: '#94A3B8',
    marginTop: 1,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  deleteIconBtn: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: 'rgba(239, 68, 68, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.35)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  deleteErrorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(220, 38, 38, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.45)',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 12,
  },
  deleteErrorText: {
    flex: 1,
    color: '#FECACA',
    fontSize: 12,
    fontWeight: '600',
  },
  routeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#0D1A18',
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 3,
    marginRight: 8,
    borderWidth: 1,
    borderColor: 'rgba(0, 255, 135, 0.3)',
  },
  routeBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#00FF87',
    marginLeft: 3,
  },
  distanceRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    marginBottom: 14,
  },
  distanceValue: {
    fontSize: 32,
    fontWeight: '900',
    color: '#FFFFFF',
    letterSpacing: -0.5,
  },
  distanceUnit: {
    fontSize: 14,
    fontWeight: '800',
    color: '#00FF87',
    marginLeft: 6,
    letterSpacing: 1,
  },
  metricsGridRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#0B0F17',
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: '#1E293B',
  },
  metricItem: {
    alignItems: 'center',
    flex: 1,
  },
  metricLabel: {
    fontSize: 9,
    fontWeight: '700',
    color: '#94A3B8',
    marginBottom: 2,
    letterSpacing: 0.5,
  },
  metricValue: {
    fontSize: 13,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  metricDivider: {
    width: 1,
    height: 22,
    backgroundColor: '#1E293B',
  },
  emptyCard: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
    borderRadius: 20,
    backgroundColor: '#111622',
    borderWidth: 1,
    borderColor: '#1E293B',
    marginTop: 20,
    ...shadows.sm,
  },
  emptyIconCircle: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: '#161F2E',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
  },
  emptyTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: '#FFFFFF',
    marginBottom: 6,
    textAlign: 'center',
  },
  emptySubtitle: {
    fontSize: 13,
    color: '#94A3B8',
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 20,
    maxWidth: 340,
  },
  startRunBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#00FF87',
    paddingVertical: 12,
    paddingHorizontal: 22,
    borderRadius: 14,
    ...shadows.sm,
  },
  startRunBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#070A0F',
  },
  retryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#EF4444',
    paddingVertical: 10,
    paddingHorizontal: 18,
    borderRadius: 12,
  },
  retryBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 60,
  },
  loadingText: {
    fontSize: 13,
    color: '#94A3B8',
    marginTop: 12,
    fontWeight: '500',
  },
});
