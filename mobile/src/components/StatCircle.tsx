import React from 'react';
import { View, Text, StyleSheet, StyleProp, ViewStyle } from 'react-native';
import { colors } from '../theme/colors';

type CircleTone = 'green' | 'gold' | 'cyan' | 'pink' | 'purple' | 'blue';

interface StatCircleProps {
  value: string;
  label: string;
  sublabel?: string;
  tone?: CircleTone;
  filled?: boolean;
  size?: number;
  style?: StyleProp<ViewStyle>;
}

const CIRCLE_PALETTE: Record<CircleTone, { color: string; bg: string }> = {
  green: { color: colors.neonGreen, bg: 'rgba(95, 242, 24, 0.12)' },
  gold: { color: colors.gold, bg: 'rgba(255, 212, 71, 0.08)' },
  cyan: { color: colors.neonCyan, bg: 'rgba(39, 232, 255, 0.12)' },
  pink: { color: colors.pink, bg: 'rgba(255, 84, 126, 0.10)' },
  purple: { color: colors.purple, bg: 'rgba(167, 107, 255, 0.10)' },
  blue: { color: colors.electricBlue, bg: 'rgba(57, 140, 255, 0.10)' },
};

export const StatCircle: React.FC<StatCircleProps> = ({
  value,
  label,
  sublabel,
  tone = 'green',
  filled = false,
  size = 86,
  style,
}) => {
  const palette = CIRCLE_PALETTE[tone];

  return (
    <View
      style={[
        styles.circle,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          borderColor: palette.color,
          backgroundColor: filled ? palette.color : palette.bg,
          shadowColor: palette.color,
          borderWidth: filled ? 2 : 2.5,
        },
        style,
      ]}
    >
      <Text
        style={[
          styles.value,
          {
            color: filled ? '#050708' : '#FFFFFF',
            fontSize: size >= 96 ? 21 : 17,
          },
        ]}
        numberOfLines={1}
        adjustsFontSizeToFit
      >
        {value}
      </Text>
      <Text
        style={[
          styles.label,
          { color: filled ? '#050708' : colors.textSecondary },
        ]}
        numberOfLines={1}
      >
        {label}
      </Text>
      {sublabel ? (
        <Text
          style={[
            styles.sublabel,
            { color: filled ? 'rgba(5, 7, 8, 0.78)' : colors.textMuted },
          ]}
          numberOfLines={1}
        >
          {sublabel}
        </Text>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  circle: {
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 8,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.55,
    shadowRadius: 16,
    elevation: 8,
  },
  value: {
    fontWeight: '900',
    letterSpacing: -0.3,
  },
  label: {
    fontSize: 10,
    fontWeight: '700',
    marginTop: 1,
    textAlign: 'center',
  },
  sublabel: {
    fontSize: 9,
    fontWeight: '700',
    marginTop: 1,
    textAlign: 'center',
  },
});
