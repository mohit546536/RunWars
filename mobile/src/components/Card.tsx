import React from 'react';
import { View, StyleSheet, TouchableOpacity, StyleProp, ViewStyle } from 'react-native';
import { colors, borderRadius, spacing, shadows } from '../theme/colors';

interface CardProps {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  onPress?: () => void;
  variant?: 'default' | 'elevated' | 'highlighted';
}

export const Card: React.FC<CardProps> = ({
  children,
  style,
  onPress,
  variant = 'default',
}) => {
  const getCardStyle = (): StyleProp<ViewStyle> => {
    return [
      styles.base,
      variant === 'elevated' && styles.elevated,
      variant === 'highlighted' && styles.highlighted,
      style,
    ];
  };

  if (onPress) {
    return (
      <TouchableOpacity
        activeOpacity={0.85}
        onPress={onPress}
        style={getCardStyle()}
      >
        {children}
      </TouchableOpacity>
    );
  }

  return <View style={getCardStyle()}>{children}</View>;
};

const styles = StyleSheet.create({
  base: {
    backgroundColor: colors.surface,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    padding: spacing.md,
    ...shadows.subtle,
  },
  elevated: {
    backgroundColor: colors.surface,
    borderColor: colors.surfaceBorder,
    ...shadows.card,
  },
  highlighted: {
    borderColor: colors.primary,
    ...shadows.card,
  },
});
