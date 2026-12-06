import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  ScrollView,
  useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, spacing, borderRadius } from '../theme/colors';
import { ActivityRouteMap } from './map/ActivityRouteMap';
import { GpsCoordinate } from '../utils/location';

interface SectorConqueredModalProps {
  visible: boolean;
  onClose: () => void;
  onViewMap: () => void;
  distanceKm: number;
  durationSeconds: number;
  avgPace: string;
  calories: number;
  routeCoordinates: GpsCoordinate[];
  conqueredCount?: number;
  defendedCount?: number;
  scoreGained?: number;
  activityId?: string;
  territorySector?: string;
  breakdown?: {
    rivalConquest: number;
    newClaim: number;
    defense: number;
  };
}

export const SectorConqueredModal: React.FC<SectorConqueredModalProps> = ({
  visible,
  onClose,
  onViewMap,
  distanceKm,
  durationSeconds,
  avgPace,
  calories,
  routeCoordinates,
  conqueredCount = 1,
  defendedCount = 0,
  scoreGained = 150,
  activityId,
  territorySector,
  breakdown,
}) => {
  const { width: windowWidth } = useWindowDimensions();
  const isDesktop = windowWidth >= 768;

  const resolvedSector = territorySector || 'Sector #B-04 Captured (+150 PTS)';
  const rivalPts = breakdown?.rivalConquest ?? (conqueredCount > 0 ? conqueredCount * 150 : 150);
  const claimPts = breakdown?.newClaim ?? 100;
  const defPts = breakdown?.defense ?? (defendedCount > 0 ? defendedCount * 25 : 25);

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

  const shortId = activityId ? `RW-${activityId.slice(-4).toUpperCase()}` : 'RW-9482';
  const totalXp = Math.max(scoreGained, (conqueredCount * 150) + (defendedCount * 25) + 100);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={styles.overlay}>
        <View style={[styles.modalCard, isDesktop && styles.modalCardDesktop]}>
          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollBody}>
            {/* 1. Verified Run Badge */}
            <View style={styles.verifiedPill}>
              <Ionicons
                name="checkmark-circle"
                size={14}
                color={colors.primary}
                style={{ marginRight: 6 }}
              />
              <Text style={styles.verifiedPillText}>ANTI-CHEAT VERIFIED RUN</Text>
            </View>

            {/* 2. Headline */}
            <Text style={styles.mainTitle}>SECTOR CONQUERED!</Text>
            <Text style={styles.subTitle}>
              Activity ID #{shortId} • Just Completed
            </Text>

            {/* 3. Dark Map with Polyline */}
            <ActivityRouteMap
              routeCoordinates={routeCoordinates}
              sectorTag={resolvedSector}
              style={styles.mapCard}
            />

            {/* 4. 2x2 Telemetry Grid Cards */}
            <View style={styles.gridRow}>
              <View style={styles.statBox}>
                <Text style={styles.statLabel}>TOTAL DISTANCE</Text>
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
                <Text style={styles.statLabel}>AVG PACE</Text>
                <View style={styles.valueRow}>
                  <Text style={styles.statValGreen}>{avgPace}</Text>
                  <Text style={styles.statUnit}> /km</Text>
                </View>
              </View>

              <View style={styles.statBox}>
                <Text style={styles.statLabel}>EST. CALORIES</Text>
                <View style={styles.valueRow}>
                  <Text style={styles.statValAmber}>{Math.round(calories)}</Text>
                  <Text style={styles.statUnit}> kcal</Text>
                </View>
              </View>
            </View>

            {/* 5. Territory Engine Scoring */}
            <View style={styles.scoringCard}>
              <View style={styles.scoringHeader}>
                <Text style={styles.scoringTitle}>Territory Engine Scoring</Text>
                <View style={styles.xpBadge}>
                  <Text style={styles.xpBadgeText}>+{scoreGained || totalXp} DOMINANCE XP</Text>
                </View>
              </View>

              <View style={styles.scoringList}>
                <View style={styles.scoreRow}>
                  <Text style={styles.scoreBullet}>• Rival Sector Conquest (#B-04):</Text>
                  <Text style={styles.scorePtsRed}>+{rivalPts} pts</Text>
                </View>

                <View style={styles.scoreRow}>
                  <Text style={styles.scoreBullet}>• Sector Claim Bonus (New Grid):</Text>
                  <Text style={styles.scorePtsGreen}>+{claimPts} pts</Text>
                </View>

                <View style={styles.scoreRow}>
                  <Text style={styles.scoreBullet}>• Route Defense Consolidation:</Text>
                  <Text style={styles.scorePtsCyan}>+{defPts} pts</Text>
                </View>
              </View>
            </View>

            {/* 6. Action Bar */}
            <View style={styles.bottomBar}>
              <TouchableOpacity
                style={styles.viewMapBtn}
                onPress={() => {
                  onClose();
                  onViewMap();
                }}
                activeOpacity={0.82}
              >
                <Ionicons name="map" size={18} color="#070A0F" style={{ marginRight: 8 }} />
                <Text style={styles.viewMapText}>VIEW MAP</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.closeBtn}
                onPress={onClose}
                activeOpacity={0.82}
              >
                <Ionicons name="close" size={20} color="#FFFFFF" />
              </TouchableOpacity>
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.85)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.md,
  },
  modalCard: {
    width: '100%',
    maxHeight: '92%',
    backgroundColor: '#0B0F17',
    borderRadius: 24,
    borderWidth: 1.5,
    borderColor: 'rgba(0, 255, 135, 0.3)',
    overflow: 'hidden',
  },
  modalCardDesktop: {
    maxWidth: 500,
  },
  scrollBody: {
    padding: spacing.md,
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
    marginBottom: 8,
  },
  verifiedPillText: {
    color: colors.primary,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  mainTitle: {
    fontSize: 24,
    fontWeight: '900',
    color: '#FFFFFF',
    letterSpacing: 0.5,
    textAlign: 'center',
    marginBottom: 4,
  },
  subTitle: {
    fontSize: 12.5,
    color: colors.textSecondary,
    marginBottom: 14,
    textAlign: 'center',
  },
  mapCard: {
    width: '100%',
    marginBottom: 12,
  },
  gridRow: {
    flexDirection: 'row',
    width: '100%',
    gap: 10,
    marginBottom: 10,
  },
  statBox: {
    flex: 1,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  statLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.textMuted,
    letterSpacing: 0.5,
    marginBottom: 2,
  },
  valueRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
  },
  statValWhite: {
    fontSize: 22,
    fontWeight: '900',
    color: '#FFFFFF',
  },
  statValCyan: {
    fontSize: 22,
    fontWeight: '900',
    color: '#38BDF8',
  },
  statValGreen: {
    fontSize: 22,
    fontWeight: '900',
    color: colors.primary,
  },
  statValAmber: {
    fontSize: 22,
    fontWeight: '900',
    color: '#F59E0B',
  },
  statUnit: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  scoringCard: {
    width: '100%',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    borderRadius: 14,
    padding: 14,
    marginBottom: 14,
  },
  scoringHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  scoringTitle: {
    fontSize: 13.5,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  xpBadge: {
    backgroundColor: 'rgba(0, 255, 135, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(0, 255, 135, 0.4)',
    borderRadius: 12,
    paddingHorizontal: 8,
    paddingVertical: 2.5,
  },
  xpBadgeText: {
    color: colors.primary,
    fontSize: 10.5,
    fontWeight: '900',
  },
  scoringList: {
    gap: 6,
  },
  scoreRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  scoreBullet: {
    fontSize: 12,
    color: '#CBD5E1',
    fontWeight: '600',
  },
  scorePtsRed: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#F43F5E',
  },
  scorePtsGreen: {
    fontSize: 12.5,
    fontWeight: '800',
    color: colors.primary,
  },
  scorePtsCyan: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#38BDF8',
  },
  bottomBar: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '100%',
    gap: 10,
  },
  viewMapBtn: {
    flex: 1,
    flexDirection: 'row',
    backgroundColor: colors.primary,
    borderRadius: 20,
    height: 48,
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
    fontSize: 14,
    fontWeight: '900',
    letterSpacing: 0.5,
  },
  closeBtn: {
    width: 48,
    height: 48,
    borderRadius: 16,
    backgroundColor: '#131B2A',
    borderWidth: 1,
    borderColor: '#1E293B',
    justifyContent: 'center',
    alignItems: 'center',
  },
});
