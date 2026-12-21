import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  TouchableOpacity,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { CompositeScreenProps } from '@react-navigation/native';
import { AuthStackParamList, RootStackParamList } from '../../types/navigation';
import { colors, shadows } from '../../theme/colors';
import { InputField } from '../../components/InputField';
import { Button } from '../../components/Button';
import { authApi } from '../../services/api';

type Props = CompositeScreenProps<
  NativeStackScreenProps<AuthStackParamList, 'NewPassword'>,
  NativeStackScreenProps<RootStackParamList>
>;

export const NewPasswordScreen: React.FC<Props> = ({ navigation, route }) => {
  const { email, verificationToken } = route.params;
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [errors, setErrors] = useState<{ [key: string]: string }>({});
  const [apiError, setApiError] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  const validate = (): boolean => {
    const newErrors: { [key: string]: string } = {};

    if (!password) {
      newErrors.password = 'New password is required.';
    } else if (password.length < 6) {
      newErrors.password = 'Password must be at least 6 characters.';
    }

    if (!confirmPassword) {
      newErrors.confirmPassword = 'Confirm your new password.';
    } else if (password !== confirmPassword) {
      newErrors.confirmPassword = 'Passwords do not match.';
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleResetPassword = async () => {
    if (!validate()) return;

    setIsLoading(true);
    setApiError('');

    try {
      await authApi.resetPassword({
        email,
        newPassword: password,
        verificationToken,
      });

      setIsLoading(false);
      navigation.navigate('PasswordResetSuccess');
    } catch (err: any) {
      setIsLoading(false);
      setApiError(err.message || 'Failed to reset password. Please try again.');
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.keyboardContainer}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.contentWrapper}>
            {/* Top Navigation Row */}
            <View style={styles.topRow}>
              <TouchableOpacity
                style={styles.backButton}
                onPress={() => navigation.goBack()}
              >
                <Ionicons name="arrow-back" size={20} color={colors.textPrimary} />
              </TouchableOpacity>
              <View style={styles.logoRow}>
                <Ionicons name="flash" size={20} color={colors.primary} />
                <Text style={styles.brandSmall}>RunWars</Text>
              </View>
            </View>

            {/* Compact White Card */}
            <View style={styles.card}>
              <View style={styles.iconCircle}>
                <Ionicons name="lock-closed-outline" size={28} color={colors.primary} />
              </View>

              <Text style={styles.cardHeading}>Set New Password</Text>
              <Text style={styles.cardSubtitle}>
                Create a strong new password for your RunWars runner profile
              </Text>

              {/* API Error Box */}
              {apiError ? (
                <View style={styles.errorBanner}>
                  <Ionicons name="alert-circle" size={16} color={colors.danger} />
                  <Text style={styles.errorBannerText}>{apiError}</Text>
                </View>
              ) : null}

              <InputField
                label="NEW PASSWORD"
                placeholder="••••••••"
                secureTextEntry
                leftIcon="lock-closed-outline"
                value={password}
                onChangeText={(text) => {
                  setPassword(text);
                  if (errors.password) setErrors((prev) => ({ ...prev, password: '' }));
                  if (apiError) setApiError('');
                }}
                error={errors.password}
              />

              <InputField
                label="CONFIRM NEW PASSWORD"
                placeholder="••••••••"
                secureTextEntry
                leftIcon="shield-checkmark-outline"
                value={confirmPassword}
                onChangeText={(text) => {
                  setConfirmPassword(text);
                  if (errors.confirmPassword) {
                    setErrors((prev) => ({ ...prev, confirmPassword: '' }));
                  }
                  if (apiError) setApiError('');
                }}
                error={errors.confirmPassword}
              />

              <Button
                title="Reset Password"
                onPress={handleResetPassword}
                variant="primary"
                size="lg"
                loading={isLoading}
                style={styles.actionBtn}
              />

              <View style={styles.footerRow}>
                <TouchableOpacity onPress={() => navigation.navigate('Login')}>
                  <Text style={styles.footerLink}>Cancel and Return to Login</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.background,
  },
  keyboardContainer: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 24,
  },
  contentWrapper: {
    width: '100%',
    maxWidth: 420,
    alignItems: 'center',
  },
  topRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  backButton: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadows.subtle,
  },
  logoRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  brandSmall: {
    fontSize: 16,
    fontWeight: '800',
    color: '#FFFFFF',
    marginLeft: 4,
    letterSpacing: -0.3,
  },
  card: {
    width: '100%',
    backgroundColor: colors.backgroundElevated,
    borderRadius: 24,
    padding: 24,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    alignItems: 'center',
    ...shadows.card,
  },
  iconCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.neonGreenMuted,
    borderWidth: 1,
    borderColor: 'rgba(95, 242, 24, 0.3)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  cardHeading: {
    fontSize: 20,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: -0.3,
    textAlign: 'center',
  },
  cardSubtitle: {
    fontSize: 13,
    color: '#94A3B8',
    marginTop: 4,
    marginBottom: 16,
    textAlign: 'center',
    lineHeight: 18,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 84, 126, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(255, 84, 126, 0.45)',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
    marginBottom: 14,
    width: '100%',
  },
  errorBannerText: {
    fontSize: 12,
    color: colors.danger,
    marginLeft: 8,
    flex: 1,
    fontWeight: '600',
  },
  actionBtn: {
    marginTop: 6,
    width: '100%',
  },
  footerRow: {
    marginTop: 20,
    paddingTop: 16,
    borderTopWidth: 1,
    borderTopColor: colors.surfaceBorder,
    width: '100%',
    alignItems: 'center',
  },
  footerLink: {
    color: colors.textSecondary,
    fontSize: 13,
    fontWeight: '600',
  },
});
