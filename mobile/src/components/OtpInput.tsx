import React, { useRef } from 'react';
import {
  View,
  TextInput,
  StyleSheet,
  Text,
  NativeSyntheticEvent,
  Platform,
} from 'react-native';
import { colors, borderRadius, spacing } from '../theme/colors';

interface OtpInputProps {
  value: string;
  onChangeText: (code: string) => void;
  length?: number;
  error?: string;
}

const webDigitStyle: any = Platform.OS === 'web' ? {
  outlineStyle: 'none',
  outlineWidth: 0,
  outlineColor: 'transparent',
} : null;

export const OtpInput: React.FC<OtpInputProps> = ({
  value,
  onChangeText,
  length = 6,
  error,
}) => {
  const inputRefs = useRef<Array<React.ComponentRef<typeof TextInput> | null>>([]);

  const handleDigitChange = (text: string, index: number) => {
    // Handle pasting multi-character code
    if (text.length > 1) {
      const cleaned = text.replace(/[^0-9]/g, '').slice(0, length);
      onChangeText(cleaned);
      const nextIndex = Math.min(cleaned.length, length - 1);
      inputRefs.current[nextIndex]?.focus();
      return;
    }

    const digit = text.replace(/[^0-9]/g, '');
    const currentCodeArr = value.split('');
    currentCodeArr[index] = digit;
    const newCode = currentCodeArr.join('').slice(0, length);
    onChangeText(newCode);

    if (digit && index < length - 1) {
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handleKeyPress = (
    e: NativeSyntheticEvent<{ key: string }>,
    index: number
  ) => {
    if (e.nativeEvent.key === 'Backspace' && !value[index] && index > 0) {
      inputRefs.current[index - 1]?.focus();
    }
  };

  return (
    <View style={styles.container}>
      <View style={styles.inputsRow}>
        {Array.from({ length }).map((_, index) => {
          const char = value[index] || '';
          const isCurrentFocused = value.length === index;

          return (
            <TextInput
              key={index}
              ref={(ref) => {
                inputRefs.current[index] = ref;
              }}
              style={[
                styles.digitBox,
                char ? styles.digitFilled : null,
                isCurrentFocused && styles.digitActive,
                error ? styles.digitError : null,
                webDigitStyle,
              ]}
              value={char}
              onChangeText={(text) => handleDigitChange(text, index)}
              onKeyPress={(e) => handleKeyPress(e, index)}
              keyboardType="number-pad"
              maxLength={index === 0 ? length : 1}
              textAlign="center"
              selectTextOnFocus
              returnKeyType="done"
            />
          );
        })}
      </View>
      {error ? <Text style={styles.errorText}>{error}</Text> : null}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    marginVertical: spacing.md,
    alignItems: 'center',
  },
  inputsRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
  },
  digitBox: {
    width: 44,
    height: 52,
    borderRadius: borderRadius.md,
    borderWidth: 1.5,
    borderColor: colors.surfaceBorder,
    backgroundColor: colors.surface,
    fontSize: 22,
    fontWeight: '800',
    color: colors.textPrimary,
    textAlign: 'center',
  },
  digitFilled: {
    borderColor: colors.primary,
    backgroundColor: 'rgba(0, 255, 135, 0.08)',
  },
  digitActive: {
    borderColor: colors.primary,
    borderWidth: 2,
  },
  digitError: {
    borderColor: colors.danger,
    borderWidth: 1.5,
  },
  errorText: {
    color: colors.danger,
    fontSize: 12,
    marginTop: 6,
    textAlign: 'center',
  },
});
