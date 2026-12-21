import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../theme/colors';

interface TopGamificationBarProps {
  currentStreak: number;
  ranToday?: boolean;
  pointsBalance: number;
  unreadCount: number;
  onPressStreak: () => void;
  onPressPoints: () => void;
  onPressNotifications: () => void;
}

export const TopGamificationBar: React.FC<TopGamificationBarProps> = ({
  currentStreak,
  ranToday,
  pointsBalance,
  unreadCount,
  onPressStreak,
  onPressPoints,
  onPressNotifications,
}) => {
  return (
    <View style={styles.container}>
      <TouchableOpacity
        activeOpacity={0.8}
        style={[styles.pill, styles.streakPill, ranToday && styles.streakPillActive]}
        onPress={onPressStreak}
        accessibilityLabel={`${currentStreak} Day Streak`}
      >
        <Text style={styles.emojiIcon}>🔥</Text>
        <View>
          <Text style={styles.pillValue} numberOfLines={1}>
            {currentStreak} Day Streak
          </Text>
        </View>
      </TouchableOpacity>

      <TouchableOpacity
        activeOpacity={0.8}
        style={[styles.pill, styles.pointsPill]}
        onPress={onPressPoints}
        accessibilityLabel={`${pointsBalance} Points`}
      >
        <Text style={styles.emojiIcon}>⭐</Text>
        <Text style={styles.pillValue} numberOfLines={1}>
          {pointsBalance} Points
        </Text>
      </TouchableOpacity>

      <TouchableOpacity
        activeOpacity={0.8}
        style={styles.bellButton}
        onPress={onPressNotifications}
        accessibilityLabel="Notifications"
      >
        <Ionicons
          name={unreadCount > 0 ? 'notifications' : 'notifications-outline'}
          size={19}
          color={unreadCount > 0 ? colors.neonGreen : colors.textPrimary}
        />
        {unreadCount > 0 && (
          <View style={styles.unreadBadge}>
            <Text style={styles.unreadBadgeText}>
              {unreadCount > 99 ? '99+' : unreadCount}
            </Text>
          </View>
        )}
      </TouchableOpacity>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 12,
  },
  pill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 9,
    paddingHorizontal: 10,
    borderRadius: 14,
    borderWidth: 1,
    gap: 6,
  },
  streakPill: {
    backgroundColor: 'rgba(255, 138, 76, 0.12)',
    borderColor: 'rgba(255, 138, 76, 0.4)',
  },
  streakPillActive: {
    backgroundColor: 'rgba(255, 138, 76, 0.2)',
    borderColor: '#FF8A4C',
  },
  pointsPill: {
    backgroundColor: 'rgba(95, 242, 24, 0.10)',
    borderColor: 'rgba(95, 242, 24, 0.36)',
  },
  emojiIcon: {
    fontSize: 15,
  },
  pillValue: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  bellButton: {
    width: 42,
    height: 38,
    borderRadius: 14,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  unreadBadge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: colors.neonGreen,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: colors.background,
  },
  unreadBadgeText: {
    fontSize: 9.5,
    fontWeight: '900',
    color: '#050708',
  },
});
