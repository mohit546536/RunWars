import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  TouchableOpacity,
  Image,
  Animated,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { CompositeScreenProps } from '@react-navigation/native';
import { AuthStackParamList, RootStackParamList } from '../../types/navigation';
import { colors, shadows } from '../../theme/colors';
import { InputField } from '../../components/InputField';
import { Button } from '../../components/Button';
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

  // Subtle entrance animations
  const fadeAnim = useRef(new Animated.Value(0)).current;
  const slideAnim = useRef(new Animated.Value(18)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.timing(fadeAnim, {
        toValue: 1,
        duration: 450,
        useNativeDriver: true,
      }),
      Animated.timing(slideAnim, {
        toValue: 0,
        duration: 450,
        useNativeDriver: true,
      }),
    ]).start();
  }, []);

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
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.keyboardContainer}
      >
        <ScrollView
          contentContainerStyle={[
            styles.scrollContent,
            isDesktop && styles.scrollContentDesktop,
          ]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <Animated.View
            style={[
              styles.mainContainer,
              isDesktop && styles.mainContainerDesktop,
              {
                opacity: fadeAnim,
                transform: [{ translateY: slideAnim }],
              },
            ]}
          >
            {/* Athletic Hero Image Banner */}
            <View style={[styles.heroSection, isDesktop && styles.heroSectionDesktop]}>
              <Image
                source={require('../../../assets/images/fitness-hero.jpg')}
                style={styles.heroImage}
                resizeMode="cover"
              />
              <View style={styles.heroOverlay}>
                <View style={styles.heroBrandRow}>
                  <View style={styles.heroIconBadge}>
                    <Ionicons name="flash" size={18} color="#FFFFFF" />
                  </View>
                  <Text style={styles.heroBrandTitle}>RUNWARS</Text>
                </View>

                <View style={styles.heroTextWrap}>
                  <Text style={styles.heroTagline}>ELEVATE YOUR STRIDE</Text>
                  <Text style={styles.heroSubtitle}>
                    Real GPS tracking, community competition, and athletic fitness performance.
                  </Text>
                </View>
              </View>
            </View>

            {/* Authentication Form Card */}
            <View style={[styles.card, isDesktop && styles.cardDesktop]}>
              <View style={styles.cardHeader}>
                <Text style={styles.cardHeading}>Welcome Back</Text>
                <Text style={styles.cardSubtitle}>
                  Log in to sync your runs and track live fitness performance.
                </Text>
              </View>

              {/* Verified Success Alert */}
              {verifiedAlert ? (
                <View style={styles.verifiedBanner}>
                  <Ionicons name="checkmark-circle" size={16} color={colors.success} />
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
                title="Log In"
                onPress={handleLogin}
                variant="primary"
                size="lg"
                loading={isLoading}
                style={styles.loginBtn}
              />

              {/* Signup Prompt */}
              <View style={styles.signupContainer}>
                <Text style={styles.signupPromptText}>Don't have an account? </Text>
                <TouchableOpacity
                  onPress={() => navigation.navigate('Signup')}
                  activeOpacity={0.7}
                >
                  <Text style={styles.signupLinkText}>Create Account</Text>
                </TouchableOpacity>
              </View>
            </View>
          </Animated.View>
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
    paddingVertical: 16,
    paddingHorizontal: 16,
  },
  scrollContentDesktop: {
    paddingVertical: 40,
  },
  mainContainer: {
    width: '100%',
    maxWidth: 440,
    backgroundColor: '#111622',
    borderRadius: 20,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#1E293B',
    ...shadows.md,
  },
  mainContainerDesktop: {
    maxWidth: 860,
    flexDirection: 'row',
    alignItems: 'stretch',
    minHeight: 520,
  },
  heroSection: {
    width: '100%',
    height: 180,
    position: 'relative',
    overflow: 'hidden',
    backgroundColor: '#070A0F',
  },
  heroSectionDesktop: {
    width: '46%',
    height: 'auto',
    minHeight: 520,
  },
  heroImage: {
    width: '100%',
    height: '100%',
  },
  heroOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(7, 10, 15, 0.72)',
    padding: 20,
    justifyContent: 'space-between',
  },
  heroBrandRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  heroIconBadge: {
    width: 32,
    height: 32,
    borderRadius: 8,
    backgroundColor: '#00FF87',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 8,
  },
  heroBrandTitle: {
    fontSize: 18,
    fontWeight: '900',
    color: '#FFFFFF',
    letterSpacing: 1.5,
  },
  heroTextWrap: {
    marginTop: 'auto',
  },
  heroTagline: {
    fontSize: 18,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: 0.5,
    marginBottom: 4,
  },
  heroSubtitle: {
    fontSize: 12,
    color: '#94A3B8',
    lineHeight: 16,
  },
  card: {
    padding: 24,
    backgroundColor: '#111622',
  },
  cardDesktop: {
    flex: 1,
    padding: 36,
    justifyContent: 'center',
  },
  cardHeader: {
    marginBottom: 20,
  },
  cardHeading: {
    fontSize: 22,
    fontWeight: '800',
    color: '#FFFFFF',
    marginBottom: 6,
  },
  cardSubtitle: {
    fontSize: 13,
    color: '#94A3B8',
    lineHeight: 18,
  },
  verifiedBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#0D1A18',
    borderColor: 'rgba(0, 255, 135, 0.3)',
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 16,
  },
  verifiedBannerText: {
    fontSize: 12,
    color: '#00FF87',
    fontWeight: '600',
    marginLeft: 8,
    flex: 1,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#2A0D11',
    borderColor: '#EF4444',
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 16,
  },
  errorBannerText: {
    fontSize: 12,
    color: '#F87171',
    fontWeight: '500',
    marginLeft: 8,
    flex: 1,
  },
  forgotPasswordContainer: {
    alignItems: 'flex-end',
    marginTop: 4,
    marginBottom: 16,
  },
  forgotPasswordText: {
    fontSize: 12,
    color: '#00FF87',
    fontWeight: '600',
  },
  loginBtn: {
    marginTop: 4,
    marginBottom: 16,
  },
  signupContainer: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    paddingTop: 8,
  },
  signupPromptText: {
    fontSize: 13,
    color: '#94A3B8',
  },
  signupLinkText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#00FF87',
  },
});
