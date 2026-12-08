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
import { GenderSelector } from '../../components/GenderSelector';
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

  // Entrance animations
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
      const res = await authApi.sendOtp(email.trim().toLowerCase(), 'signup');
      setIsLoading(false);
      navigation.navigate('VerifyEmailOtp', {
        email: email.trim().toLowerCase(),
        fullName: fullName.trim(),
        username: username.trim(),
        password,
        age: parsedAge,
        gender,
        devOtp: res.devOtp,
        isDevMock: res.isDevMock,
      });
    } catch (err: any) {
      setIsLoading(false);
      setApiError(err.message || 'Failed to send verification code. Please check your connection.');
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
                  <Text style={styles.heroTagline}>JOIN THE PACK</Text>
                  <Text style={styles.heroSubtitle}>
                    Create your runner account. Track every run, crush goals, and climb the leaderboard.
                  </Text>
                </View>
              </View>
            </View>

            {/* Authentication Form Card */}
            <View style={[styles.card, isDesktop && styles.cardDesktop]}>
              <View style={styles.cardHeader}>
                <Text style={styles.cardHeading}>Create Runner Account</Text>
                <Text style={styles.cardSubtitle}>
                  Enter your details to receive an email verification code.
                </Text>
              </View>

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
              />

              {/* Login Link */}
              <View style={styles.loginContainer}>
                <Text style={styles.loginPromptText}>Already registered? </Text>
                <TouchableOpacity
                  onPress={() => navigation.navigate('Login')}
                  activeOpacity={0.7}
                >
                  <Text style={styles.loginLinkText}>Log In</Text>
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
    maxWidth: 900,
    flexDirection: 'row',
    alignItems: 'stretch',
    minHeight: 580,
  },
  heroSection: {
    width: '100%',
    height: 180,
    position: 'relative',
    overflow: 'hidden',
    backgroundColor: '#070A0F',
  },
  heroSectionDesktop: {
    width: '42%',
    height: 'auto',
    minHeight: 580,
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
    marginBottom: 18,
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
  submitBtn: {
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
    color: '#94A3B8',
  },
  loginLinkText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#00FF87',
  },
});
