import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Image,
  Animated,
  Easing,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { CompositeScreenProps, useFocusEffect } from '@react-navigation/native';
import { AuthStackParamList, RootStackParamList } from '../../types/navigation';
import { colors, shadows } from '../../theme/colors';
import { InputField } from '../../components/InputField';
import { Button } from '../../components/Button';
import { KeyboardAwareScrollView } from '../../components/KeyboardAwareScrollView';
import { useAuth } from '../../context/AuthContext';

type Props = CompositeScreenProps<
  NativeStackScreenProps<AuthStackParamList, 'Login'>,
  NativeStackScreenProps<RootStackParamList>
>;

export const LoginScreen: React.FC<Props> = ({ navigation, route }) => {
  const { login } = useAuth();
  const { width: windowWidth } = useWindowDimensions();
  const isDesktop = windowWidth >= 768;

  const [email, setEmail] = useState(route.params?.prefillEmail || '');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState<{ [key: string]: string }>({});
  const [apiError, setApiError] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [verifiedAlert, setVerifiedAlert] = useState(route.params?.verifiedMessage || '');

  // Subtle directional slide + fade animations (left-to-right opposite of Signup)
  const fadeAnim = useRef(new Animated.Value(0.65)).current;
  const slideAnim = useRef(new Animated.Value(-16)).current;
  const isFirstFocusRef = useRef(true);

  useEffect(() => {
    const anim = Animated.parallel([
      Animated.timing(fadeAnim, {
        toValue: 1,
        duration: 280,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(slideAnim, {
        toValue: 0,
        duration: 280,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]);
    anim.start();
    return () => anim.stop();
  }, [fadeAnim, slideAnim]);

  useFocusEffect(
    useCallback(() => {
      if (isFirstFocusRef.current) {
        isFirstFocusRef.current = false;
        return;
      }
      fadeAnim.setValue(0.85);
      slideAnim.setValue(-12);
      const anim = Animated.parallel([
        Animated.timing(fadeAnim, {
          toValue: 1,
          duration: 260,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(slideAnim, {
          toValue: 0,
          duration: 260,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
      ]);
      anim.start();
      return () => anim.stop();
    }, [fadeAnim, slideAnim])
  );

  useEffect(() => {
    if (route.params?.verifiedMessage) {
      setVerifiedAlert(route.params.verifiedMessage);
    }
    if (route.params?.prefillEmail) {
      setEmail(route.params.prefillEmail);
    }
  }, [route.params]);

  const validate = (): boolean => {
    const newErrors: { [key: string]: string } = {};
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    if (!email.trim()) {
      newErrors.email = 'Email address is required.';
    } else if (!emailRegex.test(email.trim())) {
      newErrors.email = 'Please enter a valid email address.';
    }

    if (!password) {
      newErrors.password = 'Password is required.';
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleLogin = async () => {
    if (!validate()) return;

    setIsLoading(true);
    setApiError('');

    try {
      await login({
        email: email.trim().toLowerCase(),
        password,
      });

      setIsLoading(false);
    } catch (err: any) {
      setIsLoading(false);
      setApiError(err.message || 'Invalid email or password. Please try again.');
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <Image
        source={require('../../../assets/images/auth-runner-bg.jpg')}
        style={styles.bgImage}
        resizeMode="cover"
      />
      <KeyboardAwareScrollView
        contentContainerStyle={[
          styles.scrollContent,
          isDesktop && styles.scrollContentDesktop,
        ]}
      >
          <Animated.View
            style={[
              styles.mainContainer,
              isDesktop && styles.mainContainerDesktop,
              {
                opacity: fadeAnim,
                transform: [{ translateX: slideAnim }],
              },
            ]}
          >
            {/* Brand Logo Header */}
            <View style={styles.brandHeader}>
              <Image
                source={require('../../../assets/images/runwars-neon-runner-logo.jpg')}
                style={styles.logoImg}
                resizeMode="contain"
              />
              <Text style={styles.brandWordmark}>
                Run<Text style={styles.brandWordmarkAccent}>Wars</Text>
              </Text>
            </View>

            {/* Heading */}
            <View style={styles.cardHeader}>
              <Text style={styles.cardHeading}>Welcome Back!</Text>
              <Text style={styles.cardSubtitle}>Continue your journey</Text>
            </View>

            {/* Login / Sign Up Pill Switch */}
            <View style={styles.modeSwitchTrack}>
              <View style={[styles.modeSwitchBtn, styles.modeSwitchBtnActive]}>
                <Text style={[styles.modeSwitchText, styles.modeSwitchTextActive]}>Login</Text>
              </View>
              <TouchableOpacity
                style={styles.modeSwitchBtn}
                onPress={() => navigation.navigate('Signup')}
                activeOpacity={0.8}
              >
                <Text style={styles.modeSwitchText}>Sign Up</Text>
              </TouchableOpacity>
            </View>

            {/* Authentication Form Card */}
            <View style={styles.card}>
              {/* Verified Success Alert */}
              {verifiedAlert ? (
                <View style={styles.verifiedBanner}>
                  <Ionicons name="checkmark-circle" size={16} color={colors.neonGreen} />
                  <Text style={styles.verifiedBannerText}>{verifiedAlert}</Text>
                </View>
              ) : null}

              {/* Server Error Alert */}
              {apiError ? (
                <View style={styles.errorBanner}>
                  <Ionicons name="alert-circle" size={16} color={colors.error} />
                  <Text style={styles.errorBannerText}>{apiError}</Text>
                </View>
              ) : null}

              {/* Email Input */}
              <InputField
                label="Email Address"
                placeholder="runner@example.com"
                value={email}
                onChangeText={(text) => {
                  setEmail(text);
                  if (errors.email) setErrors((prev) => ({ ...prev, email: '' }));
                }}
                keyboardType="email-address"
                autoCapitalize="none"
                leftIcon="mail-outline"
                error={errors.email}
              />

              {/* Password Input with Visibility Toggle */}
              <InputField
                label="Password"
                placeholder="Enter your password"
                value={password}
                onChangeText={(text) => {
                  setPassword(text);
                  if (errors.password) setErrors((prev) => ({ ...prev, password: '' }));
                }}
                secureTextEntry={!showPassword}
                leftIcon="lock-closed-outline"
                rightIcon={showPassword ? 'eye-off-outline' : 'eye-outline'}
                onRightIconPress={() => setShowPassword((prev) => !prev)}
                error={errors.password}
              />

              {/* Forgot Password Link */}
              <View style={styles.forgotPasswordContainer}>
                <TouchableOpacity
                  onPress={() => navigation.navigate('ForgotPassword')}
                  activeOpacity={0.7}
                >
                  <Text style={styles.forgotPasswordText}>Forgot Password?</Text>
                </TouchableOpacity>
              </View>

              {/* Primary Login Button */}
              <Button
                title="Login"
                onPress={handleLogin}
                variant="primary"
                size="lg"
                loading={isLoading}
                style={styles.loginBtn}
                rightIcon={<Ionicons name="arrow-forward" size={18} color={colors.textInverse} />}
              />

              {/* Signup Prompt */}
              <View style={styles.signupContainer}>
                <Text style={styles.signupPromptText}>Don't have an account? </Text>
                <TouchableOpacity
                  onPress={() => navigation.navigate('Signup')}
                  activeOpacity={0.7}
                >
                  <Text style={styles.signupLinkText}>Sign Up</Text>
                </TouchableOpacity>
              </View>
            </View>
          </Animated.View>
      </KeyboardAwareScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.background,
  },
  bgImage: {
    ...StyleSheet.absoluteFill,
    width: '100%',
    height: '100%',
    opacity: 0.9,
  },
  keyboardContainer: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 24,
    paddingHorizontal: 20,
  },
  scrollContentDesktop: {
    paddingVertical: 40,
  },
  mainContainer: {
    width: '100%',
    maxWidth: 420,
  },
  mainContainerDesktop: {
    maxWidth: 460,
  },
  brandHeader: {
    alignItems: 'center',
    marginBottom: 14,
  },
  logoImg: {
    width: 108,
    height: 108,
    marginBottom: -4,
  },
  brandWordmark: {
    fontSize: 28,
    fontWeight: '900',
    fontStyle: 'italic',
    color: '#FFFFFF',
    letterSpacing: 0.5,
  },
  brandWordmarkAccent: {
    color: colors.neonGreen,
  },
  cardHeader: {
    alignItems: 'center',
    marginBottom: 18,
  },
  cardHeading: {
    fontSize: 26,
    fontWeight: '900',
    color: '#FFFFFF',
    marginBottom: 4,
    letterSpacing: -0.2,
  },
  cardSubtitle: {
    fontSize: 13.5,
    color: colors.textSecondary,
    textAlign: 'center',
  },
  modeSwitchTrack: {
    flexDirection: 'row',
    backgroundColor: 'rgba(17, 22, 24, 0.92)',
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    padding: 4,
    marginBottom: 18,
  },
  modeSwitchBtn: {
    flex: 1,
    paddingVertical: 11,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modeSwitchBtnActive: {
    backgroundColor: colors.neonGreen,
    ...shadows.greenGlow,
  },
  modeSwitchText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  modeSwitchTextActive: {
    color: colors.textInverse,
    fontWeight: '900',
  },
  card: {
    backgroundColor: 'rgba(12, 16, 18, 0.9)',
    borderRadius: 24,
    padding: 22,
    borderWidth: 1,
    borderColor: 'rgba(33, 45, 46, 0.95)',
    ...shadows.card,
  },
  verifiedBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(95, 242, 24, 0.1)',
    borderColor: 'rgba(95, 242, 24, 0.35)',
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 16,
  },
  verifiedBannerText: {
    fontSize: 12,
    color: colors.neonGreen,
    fontWeight: '600',
    marginLeft: 8,
    flex: 1,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 84, 126, 0.12)',
    borderColor: 'rgba(255, 84, 126, 0.45)',
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 16,
  },
  errorBannerText: {
    fontSize: 12,
    color: '#FDA4AF',
    fontWeight: '500',
    marginLeft: 8,
    flex: 1,
  },
  forgotPasswordContainer: {
    alignItems: 'flex-end',
    marginTop: -4,
    marginBottom: 16,
  },
  forgotPasswordText: {
    fontSize: 12.5,
    color: colors.neonGreen,
    fontWeight: '700',
  },
  loginBtn: {
    borderRadius: 999,
    marginTop: 4,
    marginBottom: 16,
  },
  signupContainer: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    paddingTop: 6,
  },
  signupPromptText: {
    fontSize: 13,
    color: colors.textSecondary,
  },
  signupLinkText: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.neonGreen,
  },
});
