import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../types/navigation';
import { colors, spacing, shadows } from '../../theme/colors';
import { ActivityRouteMap } from '../../components/map/ActivityRouteMap';
import { useAuth } from '../../context/AuthContext';
import { activitiesApi, ActivityRecord } from '../../services/api';

type Props = NativeStackScreenProps<RootStackParamList, 'ActivityDetail'>;

export const ActivityDetailScreen: React.FC<Props> = ({ route, navigation }) => {
  const { activityId, initialData } = route.params;
  const { token } = useAuth();
  const { width: windowWidth } = useWindowDimensions();
  const isDesktop = windowWidth >= 768;

  const [activity, setActivity] = useState<ActivityRecord | null>(initialData || null);
  const [isLoading, setIsLoading] = useState(!initialData);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let isMounted = true;
    async function loadFullDetails() {
      if (!token || !activityId) {
        setIsLoading(false);
        return;
      }
      try {
        const fullRecord = await activitiesApi.getActivityById(token, activityId);
        if (isMounted) {
          setActivity(fullRecord);
        }
      } catch (err: any) {
        console.warn('[ActivityDetail] Error loading detail:', err);
        if (isMounted && !activity) {
          setErrorMsg(err.message || 'Failed to load activity details.');
        }
      } finally {
        if (isMounted) setIsLoading(false);
      }
    }

    loadFullDetails();
    return () => {
      isMounted = false;
    };
  }, [activityId, token]);

  const formatDuration = (seconds: number): string => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    if (mins >= 60) {
      const hrs = Math.floor(mins / 60);
      const remMins = mins % 60;
      return `${hrs}:${remMins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
    }
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  const distanceKm = activity?.distanceKm || 0;
  const durationSeconds = activity?.durationSeconds || 0;
  const calories = activity?.calories || 0;
  const avgPace = activity?.avgPace || "0'00\"";
  const routeCoordinates = activity?.routeCoordinates || [];

  const avgSpeedKmh =
    durationSeconds > 0 && distanceKm > 0
      ? (distanceKm / (durationSeconds / 3600)).toFixed(1)
      : '0.0';

  const formattedDate = activity?.completedAt
    ? new Date(activity.completedAt).toLocaleString(undefined, {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : 'Completed Activity';

  const activityTitle = activity?.title?.trim() || 'Outdoor Run';

  return (
    <SafeAreaView style={styles.safeArea}>
      {/* Clean Top Bar without Mobile Build / Pause Tour / App Logo */}
      <View style={styles.topHud}>
        <TouchableOpacity
          style={styles.backBtn}
          onPress={() => navigation.goBack()}
          activeOpacity={0.8}
          accessibilityLabel="Go back"
        >
          <Ionicons name="arrow-back" size={20} color="#FFFFFF" />
        </TouchableOpacity>

        <View style={styles.headerCenter}>
          <Text style={styles.headerTitle} numberOfLines={1}>
            Activity Details
          </Text>
          <Text style={styles.headerSub} numberOfLines={1}>
            {formattedDate}
          </Text>
        </View>

        <View style={styles.headerSpacer} />
      </View>

      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          isDesktop && styles.scrollContentDesktop,
        ]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.contentWrap}>
          <Text style={styles.mainTitle}>{activityTitle}</Text>
          <Text style={styles.subTitle}>{formattedDate}</Text>

          {errorMsg ? (
            <View style={styles.errorBanner}>
              <Ionicons name="alert-circle-outline" size={16} color="#FCA5A5" />
              <Text style={styles.errorBannerText}>{errorMsg}</Text>
            </View>
          ) : null}

          {/* Route Map */}
          {isLoading ? (
            <View style={styles.mapLoadingWrap}>
              <ActivityIndicator size="large" color={colors.primary} />
            </View>
          ) : (
            <ActivityRouteMap
              routeCoordinates={routeCoordinates}
              sectorTag={`${distanceKm.toFixed(2)} km • ${avgSpeedKmh} km/h`}
              style={styles.mapCard}
            />
          )}

          {/* Telemetry Grid Cards */}
          <View style={styles.gridRow}>
            <View style={styles.statBox}>
              <Text style={styles.statLabel}>DISTANCE</Text>
              <View style={styles.valueRow}>
                <Text style={styles.statValWhite}>{distanceKm.toFixed(2)}</Text>
                <Text style={styles.statUnit}> km</Text>
              </View>
            </View>

            <View style={styles.statBox}>
              <Text style={styles.statLabel}>DURATION</Text>
              <View style={styles.valueRow}>
                <Text style={styles.statValCyan}>{formatDuration(durationSeconds)}</Text>
              </View>
            </View>
          </View>

          <View style={styles.gridRow}>
            <View style={styles.statBox}>
              <Text style={styles.statLabel}>AVG SPEED</Text>
              <View style={styles.valueRow}>
                <Text style={styles.statValGreen}>{avgSpeedKmh}</Text>
                <Text style={styles.statUnit}> km/h</Text>
              </View>
            </View>

            <View style={styles.statBox}>
              <Text style={styles.statLabel}>AVG PACE</Text>
              <View style={styles.valueRow}>
                <Text style={styles.statValWhite}>{avgPace}</Text>
                <Text style={styles.statUnit}> /km</Text>
              </View>
            </View>
          </View>

          <View style={styles.gridRow}>
            <View style={styles.statBox}>
              <Text style={styles.statLabel}>CALORIES</Text>
              <View style={styles.valueRow}>
                <Text style={styles.statValAmber}>{Math.round(calories)}</Text>
                <Text style={styles.statUnit}> kcal</Text>
              </View>
            </View>

            <View style={styles.statBox}>
              <Text style={styles.statLabel}>ROUTE POINTS</Text>
              <View style={styles.valueRow}>
                <Text style={styles.statValCyan}>{routeCoordinates.length}</Text>
                <Text style={styles.statUnit}> pts</Text>
              </View>
            </View>
          </View>

          {/* Bottom Action Bar */}
          <View style={styles.bottomBar}>
            <TouchableOpacity
              style={styles.viewMapBtn}
              onPress={() => navigation.navigate('Main', { screen: 'TerritoryTab' } as any)}
              activeOpacity={0.82}
            >
              <Ionicons
                name="map"
                size={18}
                color="#070A0F"
                style={{ marginRight: 8 }}
              />
              <Text style={styles.viewMapText}>VIEW TERRITORIES</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.homeIconBtn}
              onPress={() => navigation.navigate('Main', { screen: 'HomeTab' } as any)}
              activeOpacity={0.82}
              accessibilityLabel="Go to Home"
            >
              <Ionicons name="home" size={20} color="#FFFFFF" />
            </TouchableOpacity>
          </View>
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
  topHud: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: colors.background,
    borderBottomWidth: 1,
    borderBottomColor: '#1E293B',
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
  headerCenter: {
    flex: 1,
    alignItems: 'center',
    paddingHorizontal: 12,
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
    marginTop: 1,
  },
  headerSpacer: {
    width: 38,
  },
  scrollContent: {
    paddingHorizontal: spacing.md,
    paddingTop: spacing.md,
    paddingBottom: 40,
  },
  scrollContentDesktop: {
    maxWidth: 580,
    alignSelf: 'center',
    width: '100%',
  },
  contentWrap: {
    alignItems: 'center',
  },
  mainTitle: {
    fontSize: 22,
    fontWeight: '900',
    color: '#FFFFFF',
    letterSpacing: 0.3,
    textAlign: 'center',
    marginBottom: 4,
  },
  subTitle: {
    fontSize: 13,
    color: colors.textSecondary,
    marginBottom: 16,
    textAlign: 'center',
  },
  errorBanner: {
    width: '100%',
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
  errorBannerText: {
    flex: 1,
    color: '#FECACA',
    fontSize: 12,
    fontWeight: '600',
  },
  mapLoadingWrap: {
    height: 190,
    width: '100%',
    borderRadius: 18,
    backgroundColor: '#0D131F',
    borderWidth: 1,
    borderColor: '#1E293B',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 14,
  },
  mapCard: {
    width: '100%',
    marginBottom: 14,
  },
  gridRow: {
    flexDirection: 'row',
    width: '100%',
    gap: 12,
    marginBottom: 12,
  },
  statBox: {
    flex: 1,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    borderRadius: 16,
    paddingVertical: 14,
    paddingHorizontal: 16,
  },
  statLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.textMuted,
    letterSpacing: 0.5,
    marginBottom: 4,
  },
  valueRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
  },
  statValWhite: {
    fontSize: 24,
    fontWeight: '900',
    color: '#FFFFFF',
  },
  statValCyan: {
    fontSize: 24,
    fontWeight: '900',
    color: '#38BDF8',
  },
  statValGreen: {
    fontSize: 24,
    fontWeight: '900',
    color: colors.primary,
  },
  statValAmber: {
    fontSize: 24,
    fontWeight: '900',
    color: '#F59E0B',
  },
  statUnit: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  scoringCard: {
    width: '100%',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    borderRadius: 16,
    padding: 16,
    marginTop: 4,
    marginBottom: 18,
  },
  scoringHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  scoringTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  xpBadge: {
    backgroundColor: 'rgba(0, 255, 135, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(0, 255, 135, 0.4)',
    borderRadius: 12,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  xpBadgeText: {
    color: colors.primary,
    fontSize: 11,
    fontWeight: '900',
  },
  scoringList: {
    gap: 8,
  },
  scoreRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  scoreBullet: {
    fontSize: 12.5,
    color: '#CBD5E1',
    fontWeight: '600',
  },
  scorePtsRed: {
    fontSize: 13,
    fontWeight: '800',
    color: '#F43F5E',
  },
  scorePtsGreen: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.primary,
  },
  scorePtsCyan: {
    fontSize: 13,
    fontWeight: '800',
    color: '#38BDF8',
  },
  bottomBar: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '100%',
    gap: 12,
    marginTop: 6,
  },
  viewMapBtn: {
    flex: 1,
    flexDirection: 'row',
    backgroundColor: colors.primary,
    borderRadius: 24,
    height: 52,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: colors.primary,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.5,
    shadowRadius: 10,
    elevation: 4,
  },
  viewMapText: {
    color: '#070A0F',
    fontSize: 15,
    fontWeight: '900',
    letterSpacing: 0.5,
  },
  centerSparkleBtn: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: '#131B2A',
    borderWidth: 1.5,
    borderColor: 'rgba(0, 255, 135, 0.4)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  homeIconBtn: {
    width: 52,
    height: 52,
    borderRadius: 16,
    backgroundColor: '#131B2A',
    borderWidth: 1,
    borderColor: '#1E293B',
    justifyContent: 'center',
    alignItems: 'center',
  },
});
