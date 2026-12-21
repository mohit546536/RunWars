import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { CompositeScreenProps, useFocusEffect } from '@react-navigation/native';
import { AuthStackParamList, RootStackParamList } from '../../types/navigation';
import { colors, shadows } from '../../theme/colors';
import { OtpInput, OtpDialStatus } from '../../components/OtpInput';
import { Button } from '../../components/Button';
import { KeyboardAwareScrollView } from '../../components/KeyboardAwareScrollView';
import { authApi } from '../../services/api';
import { useAuth } from '../../context/AuthContext';

type Props = CompositeScreenProps<
  NativeStackScreenProps<AuthStackParamList, 'VerifyEmailOtp'>,
  NativeStackScreenProps<RootStackParamList>
>;

export const VerifyEmailOtpScreen: React.FC<Props> = ({ navigation, route }) => {
  const { setSession } = useAuth();
  const { email, fullName, username, password, age, gender } = route.params;
  const [otp, setOtp] = useState('');
  const [error, setError] = useState('');
  const [dialStatus, setDialStatus] = useState<OtpDialStatus>('idle');
  const [errorTrigger, setErrorTrigger] = useState(0);
  const [resendStatus, setResendStatus] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [resendCountdown, setResendCountdown] = useState(60);
  const [canResend, setCanResend] = useState(false);
  const successTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isMountedRef = useRef(true);

  const clearSuccessTimer = useCallback(() => {
    if (successTimerRef.current) {
      clearTimeout(successTimerRef.current);
      successTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      clearSuccessTimer();
    };
  }, [clearSuccessTimer]);

  // Cancel pending success navigation if user leaves this screen via back/cancel before the timer fires
  useFocusEffect(
    useCallback(() => {
      return () => {
        clearSuccessTimer();
      };
    }, [clearSuccessTimer])
  );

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
    if (!canResend || isLoading || dialStatus === 'success') return;
    setError('');
    setResendStatus('');

    try {
      await authApi.sendOtp(email, 'signup');
      setOtp('');
      setDialStatus('idle');
      setCanResend(false);
      setResendCountdown(60);
      setResendStatus('A new 6-digit code has been sent to your email.');
    } catch (err: any) {
      setError(err.message || 'Failed to resend verification code.');
    }
  };

  const handleVerifyOtp = async () => {
    if (isLoading || dialStatus === 'success') return;
    const submittedOtp = otp;
    if (submittedOtp.length < 6) {
      setError('Please enter the full 6-digit verification code.');
      return;
    }

    setIsLoading(true);
    setError('');
    setDialStatus('idle');
    setResendStatus('');

    try {
      // Step 1: Verify OTP with backend
      const verifyRes = await authApi.verifyOtp(email, submittedOtp, 'signup');

      // Step 2: Complete user account creation ONLY after verified OTP
      if (fullName && username && password) {
        if (typeof age !== 'number' || !gender) {
          setIsLoading(false);
          setError('Age and gender are required. Please go back and complete the registration form.');
          return;
        }
        const registerRes = await authApi.register({
          fullName,
          username,
          email,
          password,
          age,
          gender,
          verificationToken: verifyRes.verificationToken,
        });

        setIsLoading(false);
        setDialStatus('success');

        successTimerRef.current = setTimeout(async () => {
          if (!isMountedRef.current) return;
          if (registerRes.token && registerRes.user) {
            await setSession(registerRes.token, registerRes.user);
          } else {
            navigation.navigate('Login', {
              verifiedMessage: 'Account created and verified successfully! You can now log in.',
              prefillEmail: email,
            });
          }
        }, 1050);
      } else {
        setIsLoading(false);
        setDialStatus('success');
        successTimerRef.current = setTimeout(() => {
          if (!isMountedRef.current) return;
          navigation.navigate('Login', {
            verifiedMessage: 'Email verified successfully! You can now log in.',
            prefillEmail: email,
          });
        }, 1050);
      }
    } catch (err: any) {
      setIsLoading(false);
      setError(err.message || 'Verification failed. Please check the code and try again.');
      setDialStatus('error');
      setErrorTrigger((n) => n + 1);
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
                onPress={() => navigation.navigate('Signup')}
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
                <Ionicons name="mail-open-outline" size={28} color={colors.primary} />
              </View>

              <Text style={styles.cardHeading}>Verify Your Email</Text>
              <Text style={styles.cardSubtitle}>
                We've sent a 6-digit verification code to
              </Text>
              <Text style={styles.emailHighlight}>{email}</Text>

              {/* 5-minute expiry alert badge */}
              <View style={styles.expiryBadge}>
                <Ionicons name="time-outline" size={14} color={colors.accentOrange} />
                <Text style={styles.expiryText}>Code expires in 5 minutes</Text>
              </View>

              <View style={styles.inboxHintRow}>
                <Ionicons name="mail-unread-outline" size={13} color="#94A3B8" style={styles.inboxHintIcon} />
                <Text style={styles.inboxHintText}>
                  If you don't see the email in your Inbox, check your Spam or Promotions folder.
                </Text>
              </View>

              {resendStatus ? (
                <View style={styles.statusBox}>
                  <Ionicons name="checkmark-circle" size={14} color={colors.success} />
                  <Text style={styles.statusText}>{resendStatus}</Text>
                </View>
              ) : null}

              {/* 6-Digit OTP Input */}
              <OtpInput
                value={otp}
                onChangeText={(code) => {
                  setOtp(code);
                  if (error) setError('');
                  if (dialStatus === 'error') setDialStatus('idle');
                }}
                error={error}
                status={dialStatus}
                errorTrigger={errorTrigger}
                onErrorAnimationEnd={() => {
                  setOtp('');
                  setDialStatus((prev) => (prev === 'error' ? 'idle' : prev));
                }}
                editable={!isLoading}
              />

              {/* Verify OTP Button */}
              <Button
                title="Verify OTP"
                onPress={handleVerifyOtp}
                variant="primary"
                size="lg"
                loading={isLoading}
                disabled={otp.length < 6 || dialStatus === 'success'}
                style={styles.verifyBtn}
              />

              {/* Resend Countdown */}
              <View style={styles.resendContainer}>
                {canResend ? (
                  <TouchableOpacity
                    onPress={handleResend}
                    disabled={isLoading || dialStatus === 'success'}
                    style={[
                      styles.resendBtn,
                      (isLoading || dialStatus === 'success') && { opacity: 0.45 },
                    ]}
                  >
                    <Text style={styles.resendActiveText}>Resend Code</Text>
                  </TouchableOpacity>
                ) : (
                  <Text style={styles.resendCountdownText}>
                    Resend code in {resendCountdown}s
                  </Text>
                )}
              </View>

              {/* Backend Verification Policy Notice */}
              <View style={styles.noticeBox}>
                <Ionicons
                  name="shield-checkmark-outline"
                  size={15}
                  color={colors.textSecondary}
                  style={styles.noticeIcon}
                />
                <Text style={styles.noticeText}>
                  Your account will be officially activated once verified by our authentication server.
                </Text>
              </View>

              {/* Back to Signup Option */}
              <TouchableOpacity
                style={styles.backToSignup}
                onPress={() => navigation.navigate('Signup')}
              >
                <Text style={styles.backToSignupText}>Back to Signup</Text>
              </TouchableOpacity>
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
    textAlign: 'center',
  },
  emailHighlight: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.neonGreen,
    marginTop: 2,
    marginBottom: 12,
    textAlign: 'center',
  },
  expiryBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(245, 158, 11, 0.1)',
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(245, 158, 11, 0.3)',
    marginBottom: 8,
  },
  expiryText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#F59E0B',
    marginLeft: 5,
  },
  inboxHintRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: colors.surface,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    marginTop: 2,
    marginBottom: 10,
    width: '100%',
  },
  inboxHintIcon: {
    marginTop: 1,
    marginRight: 7,
  },
  inboxHintText: {
    flex: 1,
    fontSize: 11.5,
    color: '#94A3B8',
    lineHeight: 16,
  },
  statusBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(95, 242, 24, 0.1)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: 'rgba(95, 242, 24, 0.35)',
    marginBottom: 10,
  },
  statusText: {
    fontSize: 12,
    color: colors.neonGreen,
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
    color: '#94A3B8',
    fontWeight: '500',
  },
  resendBtn: {
    paddingVertical: 4,
    paddingHorizontal: 8,
  },
  resendActiveText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.neonGreen,
  },
  noticeBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: colors.surface,
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    marginTop: 18,
    width: '100%',
  },
  noticeIcon: {
    marginTop: 1,
    marginRight: 8,
  },
  noticeText: {
    flex: 1,
    fontSize: 11,
    color: '#94A3B8',
    lineHeight: 16,
  },
  backToSignup: {
    marginTop: 18,
    paddingVertical: 6,
  },
  backToSignupText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#94A3B8',
  },
});
