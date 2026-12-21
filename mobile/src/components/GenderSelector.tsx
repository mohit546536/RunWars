import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { VALID_GENDERS, UserGender } from '../utils/avatars';

interface GenderSelectorProps {
  label?: string;
  value: UserGender | '' | null | undefined;
  onChange: (gender: UserGender) => void;
  error?: string;
}

const GENDER_ICONS: Record<UserGender, keyof typeof Ionicons.glyphMap> = {
  Male: 'male-outline',
  Female: 'female-outline',
  Other: 'sparkles-outline',
  'Prefer not to say': 'shield-outline',
};

export const GenderSelector: React.FC<GenderSelectorProps> = ({
  label = 'Gender',
  value,
  onChange,
  error,
}) => {
  return (
    <View style={styles.container}>
      {label ? <Text style={styles.label}>{label}</Text> : null}

      <View style={styles.grid} accessibilityRole="radiogroup" accessibilityLabel={label}>
        {VALID_GENDERS.map((option) => {
          const isSelected = value === option;
          return (
            <TouchableOpacity
              key={option}
              style={[
                styles.optionChip,
                isSelected && styles.optionChipSelected,
                error && !value ? styles.optionChipError : null,
              ]}
              onPress={() => onChange(option)}
              activeOpacity={0.82}
              accessibilityRole="radio"
              accessibilityState={{ selected: isSelected }}
              accessibilityLabel={option}
            >
              <Ionicons
                name={GENDER_ICONS[option]}
                size={16}
                color={isSelected ? '#050708' : '#9CA8AD'}
              />
              <Text style={[styles.optionText, isSelected && styles.optionTextSelected]}>
                {option}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {error ? <Text style={styles.errorText}>{error}</Text> : null}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    marginBottom: 16,
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
    color: '#CBD5E1',
    marginBottom: 8,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  optionChip: {
    minWidth: '47%',
    flexGrow: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: '#0B0F10',
    borderWidth: 1,
    borderColor: '#212D2E',
  },
  optionChipSelected: {
    backgroundColor: '#5FF218',
    borderColor: '#5FF218',
  },
  optionChipError: {
    borderColor: 'rgba(255, 84, 126, 0.7)',
  },
  optionText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#CBD5E1',
  },
  optionTextSelected: {
    color: '#050708',
    fontWeight: '800',
  },
  errorText: {
    fontSize: 12,
    color: '#EF4444',
    fontWeight: '500',
    marginTop: 6,
  },
});
