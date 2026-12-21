import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet, StyleProp, ViewStyle } from 'react-native';
import { colors } from '../theme/colors';

export type RankTier = 'E' | 'D' | 'C' | 'B' | 'A' | 'S';

interface RankBadgeProps {
  tier: RankTier;
  active?: boolean;
  size?: number;
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
}

export const RANK_TIER_CONFIG: Record<
  RankTier,
  { color: string; bg: string; label: string; subtitle: string }
> = {
  E: {
    color: '#94A3B8',
    bg: 'rgba(148, 163, 184, 0.14)',
    label: 'E Rank',
    subtitle: 'Starting Challenger Tier',
  },
  D: {
    color: '#2DD4BF',
    bg: 'rgba(45, 212, 191, 0.16)',
    label: 'D Rank',
    subtitle: 'Active Runner Tier',
  },
  C: {
    color: colors.electricBlue,
    bg: 'rgba(57, 140, 255, 0.18)',
    label: 'C Rank',
    subtitle: 'Street Contender Tier',
  },
  B: {
    color: colors.purple,
    bg: 'rgba(167, 107, 255, 0.24)',
    label: 'B Rank',
    subtitle: 'Sector Striker Tier',
  },
  A: {
    color: colors.pink,
    bg: 'rgba(255, 84, 126, 0.22)',
    label: 'A Rank',
    subtitle: 'Elite Conqueror Tier',
  },
  S: {
    color: colors.gold,
    bg: 'rgba(255, 212, 71, 0.22)',
    label: 'S Rank',
    subtitle: 'Supreme Battlefield Apex',
  },
};

export const RankBadge: React.FC<RankBadgeProps> = ({
  tier,
  active = false,
  size = 36,
  onPress,
  style,
}) => {
  const cfg = RANK_TIER_CONFIG[tier];
  const node = (
    <View
      style={[
        styles.badge,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          borderColor: cfg.color,
          backgroundColor: active ? cfg.color : cfg.bg,
          shadowColor: cfg.color,
          shadowOpacity: active ? 0.85 : 0.35,
          shadowRadius: active ? 14 : 6,
          elevation: active ? 8 : 3,
          borderWidth: active ? 2.5 : 1.75,
        },
        style,
      ]}
    >
      <Text
        style={[
          styles.letter,
          {
            color: active ? '#050708' : cfg.color,
            fontSize: Math.max(12, Math.round(size * 0.44)),
          },
        ]}
      >
        {tier}
      </Text>
    </View>
  );

  if (onPress) {
    return (
      <TouchableOpacity activeOpacity={0.8} onPress={onPress}>
        {node}
      </TouchableOpacity>
    );
  }

  return node;
};

const styles = StyleSheet.create({
  badge: {
    justifyContent: 'center',
    alignItems: 'center',
    shadowOffset: { width: 0, height: 0 },
  },
  letter: {
    fontWeight: '900',
    letterSpacing: 0.4,
  },
});
