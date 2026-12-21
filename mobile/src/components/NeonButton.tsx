import React from 'react';
import {
  TouchableOpacity,
  Text,
  StyleSheet,
  View,
  ActivityIndicator,
  StyleProp,
  ViewStyle,
  TextStyle,
} from 'react-native';
import { colors, shadows } from '../theme/colors';

type NeonAccent = 'green' | 'cyan' | 'blue' | 'purple' | 'gold' | 'pink';

interface NeonButtonProps {
  title: string;
  onPress: () => void;
  accent?: NeonAccent;
  shape?: 'pill' | 'circle' | 'rounded';
  size?: number;
  subtitle?: string;
  loading?: boolean;
  disabled?: boolean;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
  accessibilityLabel?: string;
}

const ACCENT_MAP: Record<
  NeonAccent,
  { bg: string; glow: string; border: string; ring: string; text: string }
> = {
  green: {
    bg: colors.neonGreen,
    glow: colors.neonGreen,
    border: '#B9FF7D',
    ring: 'rgba(95, 242, 24, 0.24)',
    text: '#050708',
  },
  cyan: {
    bg: colors.neonCyan,
    glow: colors.neonCyan,
    border: '#99F6FF',
    ring: 'rgba(39, 232, 255, 0.24)',
    text: '#050708',
  },
  blue: {
    bg: colors.electricBlue,
    glow: colors.electricBlue,
    border: '#93C5FD',
    ring: 'rgba(57, 140, 255, 0.24)',
    text: '#FFFFFF',
  },
  purple: {
    bg: colors.purple,
    glow: colors.purple,
    border: '#D8B4FE',
    ring: 'rgba(167, 107, 255, 0.24)',
    text: '#FFFFFF',
  },
  gold: {
    bg: colors.gold,
    glow: colors.gold,
    border: '#FEF08A',
    ring: 'rgba(255, 212, 71, 0.24)',
    text: '#050708',
  },
  pink: {
    bg: colors.pink,
    glow: colors.pink,
    border: '#FDA4AF',
    ring: 'rgba(255, 84, 126, 0.24)',
    text: '#FFFFFF',
  },
};

export const NeonButton: React.FC<NeonButtonProps> = ({
  title,
  onPress,
  accent = 'green',
  shape = 'pill',
  size = 92,
  subtitle,
  loading = false,
  disabled = false,
  leftIcon,
  rightIcon,
  style,
  textStyle,
  accessibilityLabel,
}) => {
  const palette = ACCENT_MAP[accent];

  if (shape === 'circle') {
    const outerSize = size + 18;
    return (
      <View
        style={[
          styles.circleOuterHalo,
          {
            width: outerSize,
            height: outerSize,
            borderRadius: outerSize / 2,
            backgroundColor: palette.ring,
            borderColor: `${palette.bg}66`,
            shadowColor: palette.glow,
          },
          style,
        ]}
      >
        <TouchableOpacity
          activeOpacity={0.82}
          onPress={onPress}
          disabled={disabled || loading}
          accessibilityLabel={accessibilityLabel || title}
          style={[
            styles.circleBtn,
            {
              width: size,
              height: size,
              borderRadius: size / 2,
              backgroundColor: palette.bg,
              borderColor: palette.border,
              shadowColor: palette.glow,
              opacity: disabled ? 0.55 : 1,
            },
          ]}
        >
          {loading ? (
            <ActivityIndicator size="small" color={palette.text} />
          ) : (
            <View style={styles.circleContent}>
              {leftIcon}
              <Text style={[styles.circleTitle, { color: palette.text }, textStyle]}>
                {title}
              </Text>
              {subtitle ? (
                <Text style={[styles.circleSub, { color: palette.text }]}>{subtitle}</Text>
              ) : null}
            </View>
          )}
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <TouchableOpacity
      activeOpacity={0.84}
      onPress={onPress}
      disabled={disabled || loading}
      accessibilityLabel={accessibilityLabel || title}
      style={[
        styles.btnBase,
        shape === 'pill' ? styles.pillShape : styles.roundedShape,
        {
          backgroundColor: palette.bg,
          borderColor: palette.border,
          shadowColor: palette.glow,
          opacity: disabled ? 0.55 : 1,
        },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={palette.text} />
      ) : (
        <View style={styles.rowContent}>
          {leftIcon ? <View style={styles.iconLeft}>{leftIcon}</View> : null}
          <Text style={[styles.btnText, { color: palette.text }, textStyle]}>{title}</Text>
          {rightIcon ? <View style={styles.iconRight}>{rightIcon}</View> : null}
        </View>
      )}
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  circleOuterHalo: {
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1.5,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.65,
    shadowRadius: 20,
    elevation: 10,
  },
  circleBtn: {
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 3,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.85,
    shadowRadius: 16,
    elevation: 8,
  },
  circleContent: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  circleTitle: {
    fontSize: 20,
    fontWeight: '900',
    letterSpacing: 1.4,
  },
  circleSub: {
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.8,
    marginTop: 1,
    opacity: 0.85,
  },
  btnBase: {
    paddingVertical: 12,
    paddingHorizontal: 20,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.45,
    shadowRadius: 14,
    elevation: 6,
  },
  pillShape: {
    borderRadius: 999,
  },
  roundedShape: {
    borderRadius: 16,
  },
  rowContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnText: {
    fontSize: 14,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  iconLeft: {
    marginRight: 8,
  },
  iconRight: {
    marginLeft: 8,
  },
});
