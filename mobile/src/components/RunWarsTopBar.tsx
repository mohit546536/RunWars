import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, borderRadius, spacing } from '../theme/colors';

interface RunWarsTopBarProps {
  onBackPress?: () => void;
  showBack?: boolean;
  onTourPress?: () => void;
  onPauseTour?: () => void;
  onDevicePress?: () => void;
  onMenuPress?: () => void;
  buildVersion?: string;
}

export const RunWarsTopBar: React.FC<RunWarsTopBarProps> = ({
  onBackPress,
  showBack = false,
  onTourPress,
  onPauseTour,
  onDevicePress,
  onMenuPress,
  buildVersion = 'V2.4',
}) => {
  const handleTour = onTourPress || onPauseTour;
  return (
    <View style={styles.container}>
      <View style={styles.leftRow}>
        {showBack && onBackPress ? (
          <TouchableOpacity
            style={styles.backBtn}
            onPress={onBackPress}
            activeOpacity={0.7}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <Ionicons name="chevron-back" size={24} color="#FFFFFF" />
          </TouchableOpacity>
        ) : null}

        {/* [RW] Neon Badge */}
        <View style={styles.logoPill}>
          <Text style={styles.logoPillText}>RW</Text>
        </View>

        {/* RUNWARS Brand */}
        <Text style={styles.brandTitle}>RUNWARS</Text>

        {/* MOBILE BUILD V2.4 Outline Pill */}
        <View style={styles.buildPill}>
          <Text style={styles.buildPillText}>MOBILE</Text>
          <Text style={styles.buildPillText}>BUILD {buildVersion}</Text>
        </View>
      </View>

      <View style={styles.rightRow}>
        {/* Pause Tour button */}
        <TouchableOpacity
          style={styles.tourBtn}
          onPress={handleTour}
          activeOpacity={0.75}
        >
          <Ionicons name="pause" size={13} color="#F59E0B" style={{ marginRight: 5 }} />
          <Text style={styles.tourBtnText}>Pause</Text>
          <Text style={styles.tourBtnText}> Tour</Text>
        </TouchableOpacity>

        {/* Device Icon Button */}
        <TouchableOpacity
          style={styles.iconBtn}
          onPress={onDevicePress}
          activeOpacity={0.75}
        >
          <Ionicons name="phone-portrait-outline" size={16} color="#FFFFFF" />
        </TouchableOpacity>

        {/* Three dots menu */}
        <TouchableOpacity
          style={styles.iconBtn}
          onPress={onMenuPress}
          activeOpacity={0.75}
        >
          <Ionicons name="ellipsis-horizontal" size={18} color="#FFFFFF" />
        </TouchableOpacity>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
    backgroundColor: colors.background,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(30, 41, 59, 0.5)',
  },
  leftRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  backBtn: {
    paddingRight: 4,
  },
  logoPill: {
    backgroundColor: colors.primary,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    shadowColor: colors.primary,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.5,
    shadowRadius: 8,
    elevation: 4,
  },
  logoPillText: {
    color: '#070A0F',
    fontWeight: '900',
    fontSize: 14,
    letterSpacing: -0.5,
  },
  brandTitle: {
    color: '#FFFFFF',
    fontSize: 17,
    fontWeight: '900',
    letterSpacing: 1,
  },
  buildPill: {
    borderWidth: 1,
    borderColor: 'rgba(39, 232, 255, 0.45)',
    borderRadius: 16,
    paddingHorizontal: 8,
    paddingVertical: 2,
    backgroundColor: 'rgba(39, 232, 255, 0.1)',
  },
  buildPillText: {
    color: colors.primary,
    fontSize: 8.5,
    fontWeight: '800',
    letterSpacing: 0.5,
    textAlign: 'center',
  },
  rightRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  tourBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    borderRadius: 10,
    paddingHorizontal: 9,
    paddingVertical: 6,
  },
  tourBtnText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700',
  },
  iconBtn: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    borderRadius: 10,
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
