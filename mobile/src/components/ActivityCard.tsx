import React from 'react';
import { View, Text, StyleSheet, StyleProp, ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ActivityRecord } from '../services/api';
import { colors } from '../theme/colors';
import { GlowingCard } from './GlowingCard';

interface ActivityCardProps {
  activity: ActivityRecord;
  onPress: () => void;
  style?: StyleProp<ViewStyle>;
}

export const ActivityCard: React.FC<ActivityCardProps> = ({
  activity,
  onPress,
  style,
}) => {
  const formattedDate = new Date(activity.completedAt).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  const mins = Math.floor(activity.durationSeconds / 60);
  const secs = (activity.durationSeconds % 60).toString().padStart(2, '0');

  return (
    <GlowingCard glow="cyan" onPress={onPress} style={[styles.card, style]}>
      <View style={styles.topRow}>
        <View style={styles.titleRow}>
          <View style={styles.iconCircle}>
            <Ionicons name="footsteps" size={17} color={colors.neonCyan} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.title} numberOfLines={1}>
              {activity.title || 'Outdoor Run'}
            </Text>
            <Text style={styles.date}>{formattedDate}</Text>
          </View>
        </View>
        <View style={styles.chevronBadge}>
          <Ionicons name="chevron-forward" size={16} color={colors.neonCyan} />
        </View>
      </View>

      <View style={styles.metricsRow}>
        <View style={styles.metricBlock}>
          <Text style={[styles.metricValue, { color: colors.neonCyan }]}>
            {activity.distanceKm.toFixed(2)}
          </Text>
          <Text style={styles.metricLabel}>KM</Text>
        </View>
        <View style={styles.divider} />
        <View style={styles.metricBlock}>
          <Text style={styles.metricValue}>
            {mins}:{secs}
          </Text>
          <Text style={styles.metricLabel}>TIME</Text>
        </View>
        <View style={styles.divider} />
        <View style={styles.metricBlock}>
          <Text style={[styles.metricValue, { color: colors.purple }]}>
            {activity.avgPace || "0'00\""}
          </Text>
          <Text style={styles.metricLabel}>PACE</Text>
        </View>
        <View style={styles.divider} />
        <View style={styles.metricBlock}>
          <Text style={[styles.metricValue, { color: colors.gold }]}>
            {activity.calories}
          </Text>
          <Text style={styles.metricLabel}>KCAL</Text>
        </View>
      </View>
    </GlowingCard>
  );
};

const styles = StyleSheet.create({
  card: {
    borderRadius: 20,
    padding: 16,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    paddingRight: 10,
  },
  iconCircle: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: 'rgba(39, 232, 255, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(39, 232, 255, 0.35)',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  title: {
    fontSize: 15,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  date: {
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 2,
  },
  chevronBadge: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: '#10162D',
    borderWidth: 1,
    borderColor: '#24315E',
    justifyContent: 'center',
    alignItems: 'center',
  },
  metricsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#10162D',
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: 8,
    borderWidth: 1,
    borderColor: '#1E2A52',
  },
  metricBlock: {
    flex: 1,
    alignItems: 'center',
  },
  metricValue: {
    fontSize: 15,
    fontWeight: '900',
    color: '#FFFFFF',
  },
  metricLabel: {
    fontSize: 9,
    fontWeight: '800',
    color: colors.textMuted,
    letterSpacing: 0.6,
    marginTop: 3,
  },
  divider: {
    width: 1,
    height: 24,
    backgroundColor: '#24315E',
  },
});
