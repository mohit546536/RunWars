import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet, StyleProp, ViewStyle } from 'react-native';
import { colors } from '../theme/colors';

interface SectionHeaderProps {
  title: string;
  subtitle?: string;
  accentColor?: string;
  actionLabel?: string;
  onActionPress?: () => void;
  rightText?: string;
  style?: StyleProp<ViewStyle>;
}

export const SectionHeader: React.FC<SectionHeaderProps> = ({
  title,
  subtitle,
  accentColor = colors.neonGreen,
  actionLabel,
  onActionPress,
  rightText,
  style,
}) => {
  return (
    <View style={[styles.row, style]}>
      <View style={styles.left}>
        <View style={[styles.indicator, { backgroundColor: accentColor, shadowColor: accentColor }]} />
        <View>
          <Text style={styles.title}>{title}</Text>
          {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
        </View>
      </View>

      {actionLabel && onActionPress ? (
        <TouchableOpacity onPress={onActionPress} activeOpacity={0.75}>
          <Text style={[styles.actionText, { color: accentColor }]}>{actionLabel}</Text>
        </TouchableOpacity>
      ) : rightText ? (
        <Text style={[styles.rightText, { color: accentColor }]}>{rightText}</Text>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
    marginTop: 6,
  },
  left: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  indicator: {
    width: 4,
    height: 15,
    borderRadius: 2,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.85,
    shadowRadius: 6,
  },
  title: {
    fontSize: 12,
    fontWeight: '900',
    color: '#FFFFFF',
    letterSpacing: 1,
    textTransform: 'uppercase',
  },
  subtitle: {
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 1,
  },
  actionText: {
    fontSize: 12,
    fontWeight: '700',
  },
  rightText: {
    fontSize: 11,
    fontWeight: '800',
  },
});
