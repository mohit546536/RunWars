import React from 'react';
import {
  View,
  TouchableOpacity,
  StyleSheet,
  StyleProp,
  ViewStyle,
} from 'react-native';
import { colors, shadows } from '../theme/colors';

type GlowTone = 'none' | 'green' | 'cyan' | 'blue' | 'purple' | 'gold' | 'pink';

interface GlowingCardProps {
  children: React.ReactNode;
  glow?: GlowTone;
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
}

const GLOW_STYLES: Record<GlowTone, ViewStyle> = {
  none: {
    borderColor: colors.surfaceBorder,
    ...shadows.card,
  },
  green: {
    borderColor: 'rgba(95, 242, 24, 0.46)',
    ...shadows.greenGlow,
  },
  cyan: {
    borderColor: 'rgba(39, 232, 255, 0.46)',
    ...shadows.cyanGlow,
  },
  blue: {
    borderColor: 'rgba(57, 140, 255, 0.46)',
    ...shadows.blueGlow,
  },
  purple: {
    borderColor: 'rgba(167, 107, 255, 0.48)',
    ...shadows.purpleGlow,
  },
  gold: {
    borderColor: 'rgba(255, 212, 71, 0.48)',
    ...shadows.goldGlow,
  },
  pink: {
    borderColor: 'rgba(255, 84, 126, 0.48)',
    ...shadows.pinkGlow,
  },
};

export const GlowingCard: React.FC<GlowingCardProps> = ({
  children,
  glow = 'none',
  onPress,
  style,
}) => {
  const combinedStyle = [styles.card, GLOW_STYLES[glow], style];

  if (onPress) {
    return (
      <TouchableOpacity activeOpacity={0.85} onPress={onPress} style={combinedStyle}>
        {children}
      </TouchableOpacity>
    );
  }

  return <View style={combinedStyle}>{children}</View>;
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: 20,
    borderWidth: 1.25,
    padding: 16,
  },
});
