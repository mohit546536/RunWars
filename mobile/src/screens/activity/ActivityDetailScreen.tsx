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
import { colors, borderRadius, spacing, shadows } from '../../theme/colors';
import { ActivityRouteMap } from '../../components/map/ActivityRouteMap';
import { RunWarsTopBar } from '../../components/RunWarsTopBar';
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

  const shortId = activity?._id ? `RW-${activity._id.slice(-4).toUpperCase()}` : 'RW-9482';
  const sectorTag = 'Sector #B-04 Captured (+150 PTS)';

  return (
    <SafeAreaView style={styles.safeArea}>
      <RunWarsTopBar
        showBack={true}
        onBackPress={() => navigation.goBack()}
        buildVersion="V2.4"
      />

      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          isDesktop && styles.scrollContentDesktop,
        ]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.contentWrap}>
          {/* 1. Anti-Cheat Verified Pill */}
          <View style={styles.verifiedPill}>
            <Ionicons
              name="checkmark-circle"
              size={14}
              color={colors.primary}
              style={{ marginRight: 6 }}
            />
            <Text style={styles.verifiedPillText}>ANTI-CHEAT VERIFIED RUN</Text>
          </View>

          {/* 2. Main Sector Conquered Title */}
          <Text style={styles.mainTitle}>SECTOR CONQUERED!</Text>
          <Text style={styles.subTitle}>
            Activity ID #{shortId} • Just Completed
          </Text>

          {/* 3. Stylized Dark Route Map */}
          {isLoading ? (
            <View style={styles.mapLoadingWrap}>
              <ActivityIndicator size="large" color={colors.primary} />
            </View>
          ) : (
            <ActivityRouteMap
              routeCoordinates={routeCoordinates}
              sectorTag={sectorTag}
              style={styles.mapCard}
            />
          )}

          {/* 4. 2x2 Telemetry Grid Cards */}
          <View style={styles.gridRow}>
            {/* Box 1: Total Distance */}
            <View style={styles.statBox}>
              <Text style={styles.statLabel}>TOTAL DISTANCE</Text>
              <View style={styles.valueRow}>
                <Text style={styles.statValWhite}>{distanceKm.toFixed(2)}</Text>
                <Text style={styles.statUnit}> km</Text>
              </View>
            </View>

            {/* Box 2: Duration */}
            <View style={styles.statBox}>
              <Text style={styles.statLabel}>DURATION</Text>
              <View style={styles.valueRow}>
                <Text style={styles.statValCyan}>{formatDuration(durationSeconds)}</Text>
              </View>
            </View>
          </View>

          <View style={styles.gridRow}>
            {/* Box 3: Avg Pace */}
            <View style={styles.statBox}>
              <Text style={styles.statLabel}>AVG PACE</Text>
              <View style={styles.valueRow}>
                <Text style={styles.statValGreen}>{avgPace}</Text>
                <Text style={styles.statUnit}> /km</Text>
              </View>
            </View>

            {/* Box 4: Est. Calories */}
            <View style={styles.statBox}>
              <Text style={styles.statLabel}>EST. CALORIES</Text>
              <View style={styles.valueRow}>
                <Text style={styles.statValAmber}>{Math.round(calories)}</Text>
                <Text style={styles.statUnit}> kcal</Text>
              </View>
            </View>
          </View>

          {/* 5. Territory Engine Scoring Card */}
          <View style={styles.scoringCard}>
            <View style={styles.scoringHeader}>
              <Text style={styles.scoringTitle}>Territory Engine Scoring</Text>
              <View style={styles.xpBadge}>
                <Text style={styles.xpBadgeText}>+275 DOMINANCE XP</Text>
              </View>
            </View>

            <View style={styles.scoringList}>
              <View style={styles.scoreRow}>
                <Text style={styles.scoreBullet}>• Rival Sector Conquest (#B-04):</Text>
                <Text style={styles.scorePtsRed}>+150 pts</Text>
              </View>

              <View style={styles.scoreRow}>
                <Text style={styles.scoreBullet}>• Sector Claim Bonus (New Grid):</Text>
                <Text style={styles.scorePtsGreen}>+100 pts</Text>
              </View>

              <View style={styles.scoreRow}>
                <Text style={styles.scoreBullet}>• Route Defense Consolidation:</Text>
                <Text style={styles.scorePtsCyan}>+25 pts</Text>
              </View>
            </View>
          </View>

          {/* 6. Bottom Action Bar (View Map / Home) */}
          <View style={styles.bottomBar}>
            <TouchableOpacity
              style={styles.viewMapBtn}
              onPress={() => navigation.navigate('Main', { screen: 'MapTab' } as any)}
              activeOpacity={0.82}
            >
              <Ionicons
                name="map"
                size={18}
                color="#070A0F"
                style={{ marginRight: 8 }}
              />
              <Text style={styles.viewMapText}>VIEW MAP</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.centerSparkleBtn}
              activeOpacity={0.85}
              onPress={() => navigation.navigate('Main', { screen: 'MapTab' } as any)}
            >
              <Ionicons name="sparkles" size={20} color={colors.primary} />
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.homeIconBtn}
              onPress={() => navigation.navigate('Main', { screen: 'HomeTab' } as any)}
              activeOpacity={0.82}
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
  verifiedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(0, 255, 135, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(0, 255, 135, 0.4)',
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 6,
    marginBottom: 10,
  },
  verifiedPillText: {
    color: colors.primary,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  mainTitle: {
    fontSize: 26,
    fontWeight: '900',
    color: '#FFFFFF',
    letterSpacing: 0.5,
    textAlign: 'center',
    marginBottom: 4,
  },
  subTitle: {
    fontSize: 13,
    color: colors.textSecondary,
    marginBottom: 16,
    textAlign: 'center',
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
