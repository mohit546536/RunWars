import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  TouchableOpacity,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../../theme/colors';
import { InputField } from '../../components/InputField';
import { Button } from '../../components/Button';
import { GenderSelector } from '../../components/GenderSelector';
import { PlayerAvatar } from '../../components/PlayerAvatar';
import { authApi } from '../../services/api';
import { UserGender, isValidUserGender } from '../../utils/avatars';
import { useAuth } from '../../context/AuthContext';

export const ProfileCompletionScreen: React.FC = () => {
  const { user, token, updateUser, logout } = useAuth();
  const { width: windowWidth } = useWindowDimensions();
  const isDesktop = windowWidth >= 768;

  const [age, setAge] = useState(
    typeof user?.age === 'number' && Number.isFinite(user.age) ? String(user.age) : ''
  );
  const [gender, setGender] = useState<UserGender | null>(
    isValidUserGender(user?.gender) ? user!.gender : null
  );
  const [errors, setErrors] = useState<{ age?: string; gender?: string }>({});
  const [apiError, setApiError] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const validate = (): { age: number; gender: UserGender } | null => {
    const nextErrors: { age?: string; gender?: string } = {};
    const trimmedAge = age.trim();
    const parsedAge = Number(trimmedAge);

    if (!trimmedAge) {
      nextErrors.age = 'Age is required.';
    } else if (!/^\d+$/.test(trimmedAge) || !Number.isInteger(parsedAge)) {
      nextErrors.age = 'Age must be a valid whole number.';
    } else if (parsedAge < 1 || parsedAge > 120) {
      nextErrors.age = 'Please enter a realistic age between 1 and 120.';
    }

    if (!gender || !isValidUserGender(gender)) {
      nextErrors.gender = 'Please select your gender to continue.';
    }

    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0 || !gender) {
      return null;
    }

    return { age: parsedAge, gender };
  };

  const handleCompleteProfile = async () => {
    if (!token) return;
    const valid = validate();
    if (!valid) return;

    setIsSaving(true);
    setApiError('');

    try {
      const res = await authApi.updateProfile(token, {
        age: valid.age,
        gender: valid.gender,
      });

      if (res.user) {
        await updateUser({
          ...res.user,
          age: res.user.age ?? valid.age,
          gender: res.user.gender ?? valid.gender,
          profileComplete: true,
        });
      } else {
        await updateUser({
          age: valid.age,
          gender: valid.gender,
          profileComplete: true,
        });
      }
    } catch (err: any) {
      setApiError(err?.message || 'Could not save profile details. Please try again.');
    } finally {
      setIsSaving(false);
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
          <View style={[styles.card, isDesktop && styles.cardDesktop]}>
            <View style={styles.topRow}>
              <View style={styles.badge}>
                <Ionicons name="person-add-outline" size={14} color={colors.neonCyan} />
                <Text style={styles.badgeText}>PROFILE UPDATE REQUIRED</Text>
              </View>

              <TouchableOpacity onPress={logout} activeOpacity={0.75} style={styles.logoutLink}>
                <Ionicons name="log-out-outline" size={15} color={colors.pink} />
                <Text style={styles.logoutLinkText}>Log Out</Text>
              </TouchableOpacity>
            </View>

            <View style={styles.avatarPreview}>
              <PlayerAvatar
                name={user?.fullName}
                avatarUrl={user?.avatarUrl}
                gender={gender}
                size={76}
                tone="cyan"
              />
            </View>

            <Text style={styles.heading}>Complete Your Runner Profile</Text>
            <Text style={styles.subtitle}>
              Please add your age and gender to unlock territory visuals, avatar defaults, and leaderboard features.
            </Text>

            {apiError ? (
              <View style={styles.errorBanner}>
                <Ionicons name="alert-circle" size={16} color="#EF4444" />
                <Text style={styles.errorBannerText}>{apiError}</Text>
              </View>
            ) : null}

            <InputField
              label="Age"
              placeholder="e.g. 24"
              value={age}
              onChangeText={(text) => {
                setAge(text);
                if (errors.age) setErrors((prev) => ({ ...prev, age: undefined }));
              }}
              keyboardType="numeric"
              leftIcon="calendar-outline"
              error={errors.age}
            />

            <GenderSelector
              label="Gender"
              value={gender}
              onChange={(selected) => {
                setGender(selected);
                if (errors.gender) setErrors((prev) => ({ ...prev, gender: undefined }));
              }}
              error={errors.gender}
            />

            <Button
              title={isSaving ? 'Saving Profile...' : 'Save & Continue'}
              onPress={handleCompleteProfile}
              loading={isSaving}
              disabled={isSaving}
              variant="primary"
              size="lg"
              style={styles.submitBtn}
            />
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
    paddingHorizontal: 20,
    paddingVertical: 28,
  },
  scrollContentDesktop: {
    alignItems: 'center',
  },
  card: {
    width: '100%',
    backgroundColor: '#111622',
    borderRadius: 22,
    padding: 24,
    borderWidth: 1,
    borderColor: '#1E293B',
  },
  cardDesktop: {
    maxWidth: 480,
    padding: 32,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 18,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(39, 232, 255, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(39, 232, 255, 0.35)',
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  badgeText: {
    fontSize: 10,
    fontWeight: '800',
    color: colors.neonCyan,
    letterSpacing: 0.5,
  },
  logoutLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 4,
    paddingHorizontal: 8,
  },
  logoutLinkText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.pink,
  },
  avatarPreview: {
    alignItems: 'center',
    marginBottom: 14,
  },
  heading: {
    fontSize: 22,
    fontWeight: '800',
    color: '#FFFFFF',
    textAlign: 'center',
    marginBottom: 6,
  },
  subtitle: {
    fontSize: 13,
    color: '#94A3B8',
    textAlign: 'center',
    lineHeight: 19,
    marginBottom: 22,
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
    marginTop: 6,
  },
});
