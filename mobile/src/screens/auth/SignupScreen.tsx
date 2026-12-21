import React, { useState, useEffect, useRef } from 'react';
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
import { CompositeScreenProps } from '@react-navigation/native';
import { AuthStackParamList, RootStackParamList } from '../../types/navigation';
import { colors, shadows } from '../../theme/colors';
import { InputField } from '../../components/InputField';
import { Button } from '../../components/Button';
import { GenderSelector } from '../../components/GenderSelector';
import { KeyboardAwareScrollView } from '../../components/KeyboardAwareScrollView';
import { authApi, UserGender } from '../../services/api';
import { isValidUserGender } from '../../utils/avatars';

type Props = CompositeScreenProps<
  NativeStackScreenProps<AuthStackParamList, 'Signup'>,
  NativeStackScreenProps<RootStackParamList>
>;

export const SignupScreen: React.FC<Props> = ({ navigation }) => {
  const { width: windowWidth } = useWindowDimensions();
  const isDesktop = windowWidth >= 768;

  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [age, setAge] = useState('');
  const [gender, setGender] = useState<UserGender | null>(null);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [errors, setErrors] = useState<{ [key: string]: string }>({});
  const [apiError, setApiError] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  // Subtle directional slide + fade entrance animations (slides in from right)
  const fadeAnim = useRef(new Animated.Value(0.65)).current;
  const slideAnim = useRef(new Animated.Value(16)).current;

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

  const validate = (): boolean => {
    const newErrors: { [key: string]: string } = {};
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    if (!fullName.trim()) {
      newErrors.fullName = 'Full Name is required.';
    } else if (fullName.trim().length < 2) {
      newErrors.fullName = 'Name must be at least 2 characters.';
    }

    if (!username.trim()) {
      newErrors.username = 'Username is required.';
    } else if (username.trim().length < 3) {
      newErrors.username = 'Username must be at least 3 characters.';
    } else if (/\s/.test(username)) {
      newErrors.username = 'Username cannot contain spaces.';
    }

    if (!email.trim()) {
      newErrors.email = 'Email address is required.';
    } else if (!emailRegex.test(email.trim())) {
      newErrors.email = 'Please enter a valid email address.';
    }

    const trimmedAge = age.trim();
    const parsedAge = Number(trimmedAge);
    if (!trimmedAge) {
      newErrors.age = 'Age is required.';
    } else if (!/^\d+$/.test(trimmedAge) || !Number.isInteger(parsedAge)) {
      newErrors.age = 'Age must be a valid whole number.';
    } else if (parsedAge < 1 || parsedAge > 120) {
      newErrors.age = 'Please enter a realistic age between 1 and 120.';
    }

    if (!gender || !isValidUserGender(gender)) {
      newErrors.gender = 'Please select your gender.';
    }

    if (!password) {
      newErrors.password = 'Password is required.';
    } else if (password.length < 6) {
      newErrors.password = 'Password must be at least 6 characters.';
    }

    if (!confirmPassword) {
      newErrors.confirmPassword = 'Confirm your password.';
    } else if (password !== confirmPassword) {
      newErrors.confirmPassword = 'Passwords do not match.';
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSendOtp = async () => {
    if (!validate() || !gender) return;

    const parsedAge = Number(age.trim());
    setIsLoading(true);
    setApiError('');

    try {
      await authApi.sendOtp(email.trim().toLowerCase(), 'signup');
      setIsLoading(false);
      navigation.navigate('VerifyEmailOtp', {
        email: email.trim().toLowerCase(),
        fullName: fullName.trim(),
        username: username.trim(),
        password,
        age: parsedAge,
        gender,
      });
    } catch (err: any) {
      setIsLoading(false);
      setApiError(err.message || 'Failed to send verification code. Please check your connection.');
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

            <View style={styles.cardHeader}>
              <Text style={styles.cardHeading}>Create Account</Text>
              <Text style={styles.cardSubtitle}>
                Enter your details to receive an email verification code.
              </Text>
            </View>

            {/* Login / Sign Up Pill Switch */}
            <View style={styles.modeSwitchTrack}>
              <TouchableOpacity
                style={styles.modeSwitchBtn}
                onPress={() => navigation.popTo('Login')}
                activeOpacity={0.8}
              >
                <Text style={styles.modeSwitchText}>Login</Text>
              </TouchableOpacity>
              <View style={[styles.modeSwitchBtn, styles.modeSwitchBtnActive]}>
                <Text style={[styles.modeSwitchText, styles.modeSwitchTextActive]}>Sign Up</Text>
              </View>
            </View>

            {/* Authentication Form Card */}
            <View style={styles.card}>

              {/* Error Banner */}
              {apiError ? (
                <View style={styles.errorBanner}>
                  <Ionicons name="alert-circle" size={16} color={colors.error} />
                  <Text style={styles.errorBannerText}>{apiError}</Text>
                </View>
              ) : null}

              {/* Full Name */}
              <InputField
                label="Full Name"
                placeholder="e.g. Devesh Pawar"
                value={fullName}
                onChangeText={(text) => {
                  setFullName(text);
                  if (errors.fullName) setErrors((prev) => ({ ...prev, fullName: '' }));
                }}
                autoCapitalize="words"
                leftIcon="person-outline"
                error={errors.fullName}
              />

              {/* Username */}
              <InputField
                label="Username"
                placeholder="e.g. runner_devesh"
                value={username}
                onChangeText={(text) => {
                  setUsername(text);
                  if (errors.username) setErrors((prev) => ({ ...prev, username: '' }));
                }}
                autoCapitalize="none"
                leftIcon="at-outline"
                error={errors.username}
              />

              {/* Email Address */}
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

              {/* Mandatory Numeric Age */}
              <InputField
                label="Age"
                placeholder="e.g. 24"
                value={age}
                onChangeText={(text) => {
                  setAge(text);
                  if (errors.age) setErrors((prev) => ({ ...prev, age: '' }));
                }}
                keyboardType="numeric"
                leftIcon="calendar-outline"
                error={errors.age}
              />

              {/* Mandatory Gender Selection (no default selection) */}
              <GenderSelector
                label="Gender"
                value={gender}
                onChange={(selectedGender) => {
                  setGender(selectedGender);
                  if (errors.gender) setErrors((prev) => ({ ...prev, gender: '' }));
                }}
                error={errors.gender}
              />

              {/* Password */}
              <InputField
                label="Password"
                placeholder="At least 6 characters"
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

              {/* Confirm Password */}
              <InputField
                label="Confirm Password"
                placeholder="Re-enter your password"
                value={confirmPassword}
                onChangeText={(text) => {
                  setConfirmPassword(text);
                  if (errors.confirmPassword) setErrors((prev) => ({ ...prev, confirmPassword: '' }));
                }}
                secureTextEntry={!showConfirmPassword}
                leftIcon="shield-checkmark-outline"
                rightIcon={showConfirmPassword ? 'eye-off-outline' : 'eye-outline'}
                onRightIconPress={() => setShowConfirmPassword((prev) => !prev)}
                error={errors.confirmPassword}
              />

              {/* Send OTP Button */}
              <Button
                title="Send Verification OTP"
                onPress={handleSendOtp}
                variant="primary"
                size="lg"
                loading={isLoading}
                style={styles.submitBtn}
                rightIcon={<Ionicons name="arrow-forward" size={18} color={colors.textInverse} />}
              />

              {/* Login Link */}
              <View style={styles.loginContainer}>
                <Text style={styles.loginPromptText}>Already registered? </Text>
                <TouchableOpacity
                  onPress={() => navigation.popTo('Login')}
                  activeOpacity={0.7}
                >
                  <Text style={styles.loginLinkText}>Log In</Text>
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
    opacity: 0.85,
  },
  keyboardContainer: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 20,
    paddingHorizontal: 18,
  },
  scrollContentDesktop: {
    paddingVertical: 40,
  },
  mainContainer: {
    width: '100%',
    maxWidth: 440,
  },
  mainContainerDesktop: {
    maxWidth: 480,
  },
  brandHeader: {
    alignItems: 'center',
    marginBottom: 12,
  },
  logoImg: {
    width: 96,
    height: 96,
    marginBottom: -4,
  },
  brandWordmark: {
    fontSize: 25,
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
    marginBottom: 16,
  },
  cardHeading: {
    fontSize: 24,
    fontWeight: '900',
    color: '#FFFFFF',
    marginBottom: 4,
  },
  cardSubtitle: {
    fontSize: 13,
    color: colors.textSecondary,
    lineHeight: 18,
    textAlign: 'center',
  },
  modeSwitchTrack: {
    flexDirection: 'row',
    backgroundColor: 'rgba(17, 22, 24, 0.92)',
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    padding: 4,
    marginBottom: 16,
  },
  modeSwitchBtn: {
    flex: 1,
    paddingVertical: 10,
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
    padding: 22,
    borderRadius: 24,
    backgroundColor: 'rgba(12, 16, 18, 0.92)',
    borderWidth: 1,
    borderColor: 'rgba(33, 45, 46, 0.95)',
    ...shadows.card,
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
  submitBtn: {
    borderRadius: 999,
    marginTop: 8,
    marginBottom: 16,
  },
  loginContainer: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    paddingTop: 4,
  },
  loginPromptText: {
    fontSize: 13,
    color: colors.textSecondary,
  },
  loginLinkText: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.neonGreen,
  },
});
