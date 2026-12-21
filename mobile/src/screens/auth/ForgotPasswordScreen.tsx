import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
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
import { KeyboardAwareScrollView } from '../../components/KeyboardAwareScrollView';
import { authApi } from '../../services/api';

type Props = CompositeScreenProps<
  NativeStackScreenProps<AuthStackParamList, 'ForgotPassword'>,
  NativeStackScreenProps<RootStackParamList>
>;

export const ForgotPasswordScreen: React.FC<Props> = ({ navigation }) => {
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [apiError, setApiError] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  const handleSendCode = async () => {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!email.trim()) {
      setError('Email address is required.');
      return;
    }
    if (!emailRegex.test(email.trim())) {
      setError('Please enter a valid email address.');
      return;
    }

    setIsLoading(true);
    setError('');
    setApiError('');

    try {
      const res = await authApi.forgotPassword(email.trim().toLowerCase());
      if (!res.success) {
        setIsLoading(false);
        setApiError(res.message || 'Unable to send recovery code. Please try again.');
        return;
      }
      setIsLoading(false);
      navigation.navigate('ResetPasswordOtp', {
        email: email.trim().toLowerCase(),
      });
    } catch (err: any) {
      setIsLoading(false);
      setApiError(err.message || 'No registered runner account found with this email address.');
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <KeyboardAwareScrollView contentContainerStyle={styles.scrollContent}>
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
                <Ionicons name="key-outline" size={28} color={colors.primary} />
              </View>

              <Text style={styles.cardHeading}>Reset Password</Text>
              <Text style={styles.cardSubtitle}>
                Enter your registered email address and we'll send a 6-digit recovery code to verify your identity.
              </Text>

              {/* API Error Banner */}
              {apiError ? (
                <View style={styles.errorBanner}>
                  <Ionicons name="alert-circle" size={16} color={colors.danger} />
                  <Text style={styles.errorBannerText}>{apiError}</Text>
                </View>
              ) : null}

              <InputField
                label="REGISTERED EMAIL"
                placeholder="runner@runwars.app"
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
                multiline={false}
                leftIcon="mail-outline"
                containerStyle={styles.emailInputContainer}
                value={email}
                onChangeText={(text) => {
                  setEmail(text);
                  if (error) setError('');
                  if (apiError) setApiError('');
                }}
                error={error}
              />

              <Button
                title="Send Recovery OTP"
                onPress={handleSendCode}
                variant="primary"
                size="lg"
                loading={isLoading}
                style={styles.actionBtn}
                rightIcon={<Ionicons name="arrow-forward" size={18} color={colors.textInverse} />}
              />

              <View style={styles.footerRow}>
                <Text style={styles.footerPromptText}>Remember your password? </Text>
                <TouchableOpacity onPress={() => navigation.navigate('Login')}>
                  <Text style={styles.footerLink}>Sign In</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
      </KeyboardAwareScrollView>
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
    backgroundColor: '#161F2E',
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
    marginTop: 6,
    marginBottom: 16,
    textAlign: 'center',
    lineHeight: 18,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 10,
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
  emailInputContainer: {
    width: '100%',
  },
  actionBtn: {
    marginTop: 6,
    width: '100%',
  },
  footerRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 20,
    paddingTop: 16,
    borderTopWidth: 1,
    borderTopColor: colors.surfaceBorder,
    width: '100%',
  },
  footerPromptText: {
    color: colors.textSecondary,
    fontSize: 13,
  },
  footerLink: {
    color: colors.primary,
    fontWeight: '700',
    fontSize: 13,
  },
});
