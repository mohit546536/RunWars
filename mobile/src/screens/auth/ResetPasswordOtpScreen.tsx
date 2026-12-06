import React, { useState, useEffect } from 'react';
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
import { OtpInput } from '../../components/OtpInput';
import { Button } from '../../components/Button';
import { authApi } from '../../services/api';

type Props = CompositeScreenProps<
  NativeStackScreenProps<AuthStackParamList, 'ResetPasswordOtp'>,
  NativeStackScreenProps<RootStackParamList>
>;

export const ResetPasswordOtpScreen: React.FC<Props> = ({ navigation, route }) => {
  const email = route.params?.email || 'runner@runwars.app';
  const initialDevOtp = route.params?.devOtp;
  const initialIsDevMock = route.params?.isDevMock;

  const [otp, setOtp] = useState('');
  const [error, setError] = useState('');
  const [resendStatus, setResendStatus] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [resendCountdown, setResendCountdown] = useState(60);
  const [canResend, setCanResend] = useState(false);
  const [devOtpCode, setDevOtpCode] = useState(initialDevOtp || '');
  const [isMockDelivery, setIsMockDelivery] = useState(Boolean(initialIsDevMock || initialDevOtp));

  useEffect(() => {
    let interval: ReturnType<typeof setInterval> | null = null;
    if (resendCountdown > 0) {
      interval = setInterval(() => {
        setResendCountdown((prev) => prev - 1);
      }, 1000);
    } else {
      setCanResend(true);
    }

    return () => {
      if (interval) clearInterval(interval);
    };
  }, [resendCountdown]);

  const handleResend = async () => {
    if (!canResend) return;
    setError('');
    setResendStatus('');

    try {
      const res = await authApi.forgotPassword(email);
      setOtp('');
      setCanResend(false);
      setResendCountdown(60);
      if (res.devOtp) {
        setDevOtpCode(res.devOtp);
        setIsMockDelivery(true);
      }
      setResendStatus('A new recovery code has been sent.');
    } catch (err: any) {
      setError(err.message || 'Failed to resend recovery code.');
    }
  };

  const handleVerifyOtp = async () => {
    if (otp.length < 6) {
      setError('Please enter the full 6-digit recovery code.');
      return;
    }

    setIsLoading(true);
    setError('');
    setResendStatus('');

    try {
      const res = await authApi.verifyOtp(email, otp, 'forgot-password');
      setIsLoading(false);
      navigation.navigate('NewPassword', {
        email,
        otpCode: otp,
        verificationToken: res.verificationToken,
      });
    } catch (err: any) {
      setIsLoading(false);
      setError(err.message || 'Recovery code verification failed. Please try again.');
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
                <Ionicons name="shield-checkmark-outline" size={28} color={colors.primary} />
              </View>

              <Text style={styles.cardHeading}>Enter Recovery Code</Text>
              <Text style={styles.cardSubtitle}>
                We sent a 6-digit verification code to
              </Text>
              <Text style={styles.emailHighlight}>{email}</Text>

              {/* Expiry badge */}
              <View style={styles.expiryBadge}>
                <Ionicons name="time-outline" size={14} color={colors.accentOrange} />
                <Text style={styles.expiryText}>Code expires in 5 minutes</Text>
              </View>

              {resendStatus ? (
                <View style={styles.statusBox}>
                  <Ionicons name="checkmark-circle" size={14} color={colors.success} />
                  <Text style={styles.statusText}>{resendStatus}</Text>
                </View>
              ) : null}

              {/* Development Mode Notice if Gmail SMTP is not yet configured */}
              {isMockDelivery && devOtpCode ? (
                <View style={styles.devNoticeBox}>
                  <View style={styles.devNoticeHeader}>
                    <Ionicons name="information-circle" size={16} color="#0284C7" />
                    <Text style={styles.devNoticeTitle}>Development Mode</Text>
                  </View>
                  <Text style={styles.devNoticeText}>
                    Gmail credentials are not configured in backend/.env yet. For testing, your recovery code is:
                  </Text>
                  <TouchableOpacity
                    style={styles.devOtpBadge}
                    onPress={() => {
                      setOtp(devOtpCode);
                      if (error) setError('');
                    }}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.devOtpText}>{devOtpCode}</Text>
                    <Text style={styles.devOtpAction}>Tap to fill</Text>
                  </TouchableOpacity>
                </View>
              ) : null}

              {/* 6-Digit OTP */}
              <OtpInput
                value={otp}
                onChangeText={(code) => {
                  setOtp(code);
                  if (error) setError('');
                }}
                error={error}
              />

              <Button
                title="Verify Code"
                onPress={handleVerifyOtp}
                variant="primary"
                size="lg"
                loading={isLoading}
                disabled={otp.length < 6}
                style={styles.verifyBtn}
              />

              {/* Resend Countdown */}
              <View style={styles.resendContainer}>
                {canResend ? (
                  <TouchableOpacity onPress={handleResend} style={styles.resendBtn}>
                    <Text style={styles.resendActiveText}>Resend Code</Text>
                  </TouchableOpacity>
                ) : (
                  <Text style={styles.resendCountdownText}>
                    Resend code in {resendCountdown}s
                  </Text>
                )}
              </View>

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
    backgroundColor: '#070A0F',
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
    backgroundColor: '#111622',
    borderWidth: 1,
    borderColor: '#1E293B',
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
    backgroundColor: '#111622',
    borderRadius: 20,
    padding: 24,
    borderWidth: 1,
    borderColor: '#1E293B',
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
    marginTop: 4,
    textAlign: 'center',
  },
  emailHighlight: {
    fontSize: 13,
    fontWeight: '700',
    color: '#00FF87',
    marginTop: 2,
    marginBottom: 12,
    textAlign: 'center',
  },
  expiryBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFF7ED',
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#FED7AA',
    marginBottom: 8,
  },
  expiryText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.accentOrange,
    marginLeft: 5,
  },
  statusBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F0FDF4',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#BBF7D0',
    marginBottom: 10,
  },
  statusText: {
    fontSize: 12,
    color: colors.success,
    fontWeight: '600',
    marginLeft: 6,
  },
  verifyBtn: {
    marginTop: 10,
    width: '100%',
  },
  resendContainer: {
    marginTop: 16,
    alignItems: 'center',
  },
  resendCountdownText: {
    fontSize: 13,
    color: colors.textSecondary,
    fontWeight: '500',
  },
  resendBtn: {
    paddingVertical: 4,
    paddingHorizontal: 8,
  },
  resendActiveText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.primary,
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
  devNoticeBox: {
    width: '100%',
    backgroundColor: '#F0F9FF',
    borderWidth: 1,
    borderColor: '#BAE6FD',
    borderRadius: 12,
    padding: 12,
    marginBottom: 16,
  },
  devNoticeHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 4,
  },
  devNoticeTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0369A1',
    marginLeft: 6,
  },
  devNoticeText: {
    fontSize: 12,
    color: '#0C4A6E',
    lineHeight: 16,
    marginBottom: 8,
  },
  devOtpBadge: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#7DD3FC',
    borderRadius: 8,
    paddingVertical: 8,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  devOtpText: {
    fontSize: 18,
    fontWeight: '800',
    color: '#0284C7',
    letterSpacing: 2,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
  },
  devOtpAction: {
    fontSize: 12,
    fontWeight: '600',
    color: '#0284C7',
  },
});
