import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Switch,
  ActivityIndicator,
  Alert,
  Platform,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../types/navigation';
import { colors, shadows } from '../../theme/colors';
import { Card } from '../../components/Card';
import { Button } from '../../components/Button';
import { PlayerAvatar } from '../../components/PlayerAvatar';
import { GenderSelector } from '../../components/GenderSelector';
import { useAuth } from '../../context/AuthContext';
import { authApi, UserGender } from '../../services/api';
import { isUploadedImageAvatar, isValidUserGender } from '../../utils/avatars';

type Props = NativeStackScreenProps<RootStackParamList, 'EditProfile'>;

export const EditProfileScreen: React.FC<Props> = ({ navigation }) => {
  const { user, token, updateUser } = useAuth();
  const { width: windowWidth } = useWindowDimensions();
  const isDesktop = windowWidth >= 768;

  const [fullName, setFullName] = useState(user?.fullName || '');
  const [age, setAge] = useState(
    typeof user?.age === 'number' && Number.isFinite(user.age) ? String(user.age) : ''
  );
  const [gender, setGender] = useState<UserGender | null>(
    isValidUserGender(user?.gender) ? user!.gender : null
  );
  const [bio, setBio] = useState(user?.bio || '');
  const [avatarUrlInput, setAvatarUrlInput] = useState(
    isUploadedImageAvatar(user?.avatarUrl) ? user!.avatarUrl! : ''
  );
  const [discoveryEnabled, setDiscoveryEnabled] = useState(
    user?.privacySettings?.discoveryEnabled ?? false
  );
  const [showInLeaderboards, setShowInLeaderboards] = useState(
    user?.privacySettings?.showInLeaderboards ?? true
  );

  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSave = async () => {
    if (!token) return;
    const cleanName = fullName.trim();
    if (cleanName.length < 2) {
      setErrorMsg('Full name must be at least 2 characters long.');
      return;
    }

    const trimmedAge = age.trim();
    const parsedAge = Number(trimmedAge);
    if (!trimmedAge || !/^\d+$/.test(trimmedAge) || !Number.isInteger(parsedAge) || parsedAge < 1 || parsedAge > 120) {
      setErrorMsg('Please enter a valid numeric age between 1 and 120.');
      return;
    }

    if (!gender || !isValidUserGender(gender)) {
      setErrorMsg('Please select a gender option.');
      return;
    }

    const trimmedAvatar = avatarUrlInput.trim();
    if (trimmedAvatar && !isUploadedImageAvatar(trimmedAvatar)) {
      setErrorMsg('Avatar URL must be a valid image URL (https://...) or leave empty for gender default.');
      return;
    }

    setIsSaving(true);
    setErrorMsg(null);

    try {
      const res = await authApi.updateProfile(token, {
        fullName: cleanName,
        age: parsedAge,
        gender,
        bio: bio.trim(),
        avatarUrl: trimmedAvatar,
        discoveryEnabled,
        showInLeaderboards,
      });

      if (res.user) {
        await updateUser(res.user);
      }

      if (Platform.OS === 'web') {
        navigation.goBack();
      } else {
        Alert.alert('Profile Saved', 'Your runner profile has been updated.', [
          { text: 'OK', onPress: () => navigation.goBack() },
        ]);
      }
    } catch (err: any) {
      console.warn('[EditProfile] Save error:', err);
      setErrorMsg(err.message || 'Failed to update profile. Please try again.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      {/* Top Header */}
      <View style={styles.topHud}>
        <TouchableOpacity
          style={styles.backBtn}
          onPress={() => navigation.goBack()}
          activeOpacity={0.8}
        >
          <Ionicons name="arrow-back" size={20} color="#FFFFFF" />
        </TouchableOpacity>

        <Text style={styles.headerTitle}>Edit Profile</Text>

        <TouchableOpacity
          style={[styles.saveHeaderBtn, isSaving && styles.saveHeaderBtnDisabled]}
          onPress={handleSave}
          disabled={isSaving}
          activeOpacity={0.8}
        >
          {isSaving ? (
            <ActivityIndicator size="small" color={colors.primary} />
          ) : (
            <Text style={styles.saveHeaderText}>Save</Text>
          )}
        </TouchableOpacity>
      </View>

      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          isDesktop && styles.scrollContentDesktop,
        ]}
        showsVerticalScrollIndicator={false}
      >
        <View style={[styles.containerWrapper, isDesktop && styles.containerWrapperDesktop]}>
          {errorMsg ? (
            <View style={styles.errorBanner}>
              <Ionicons name="alert-circle" size={16} color="#DC2626" />
              <Text style={styles.errorText}>{errorMsg}</Text>
            </View>
          ) : null}

          {/* Runner Profile Avatar (Uploaded Image or Gender Default) */}
          <Card style={styles.card}>
            <Text style={styles.sectionTitle}>RUNNER AVATAR</Text>
            <View style={styles.avatarPreviewWrap}>
              <PlayerAvatar
                name={fullName || user?.fullName}
                avatarUrl={avatarUrlInput}
                gender={gender}
                size={84}
                tone="cyan"
              />
              <Text style={[styles.avatarLabel, { marginTop: 10 }]}>
                {isUploadedImageAvatar(avatarUrlInput)
                  ? 'Custom Profile Image'
                  : `Default ${gender || 'Runner'} Avatar`}
              </Text>
            </View>

            <View style={styles.fieldGroup}>
              <Text style={styles.fieldLabel}>PROFILE IMAGE URL (OPTIONAL)</Text>
              <TextInput
                style={styles.textInput}
                value={avatarUrlInput}
                onChangeText={setAvatarUrlInput}
                placeholder="https://... (leave blank for gender avatar)"
                placeholderTextColor="#94A3B8"
                autoCapitalize="none"
              />
            </View>

            {avatarUrlInput.trim().length > 0 ? (
              <TouchableOpacity
                style={styles.resetAvatarBtn}
                onPress={() => setAvatarUrlInput('')}
                activeOpacity={0.8}
              >
                <Ionicons name="refresh-outline" size={14} color={colors.neonCyan} />
                <Text style={styles.resetAvatarText}>Use Default Gender Avatar</Text>
              </TouchableOpacity>
            ) : null}
          </Card>

          {/* Personal Information */}
          <Card style={styles.card}>
            <Text style={styles.sectionTitle}>PERSONAL DETAILS</Text>

            <View style={styles.fieldGroup}>
              <Text style={styles.fieldLabel}>FULL NAME</Text>
              <TextInput
                style={styles.textInput}
                value={fullName}
                onChangeText={setFullName}
                placeholder="Enter your full name"
                placeholderTextColor="#94A3B8"
              />
            </View>

            <View style={styles.fieldGroup}>
              <Text style={styles.fieldLabel}>AGE</Text>
              <TextInput
                style={styles.textInput}
                value={age}
                onChangeText={setAge}
                placeholder="e.g. 24"
                placeholderTextColor="#94A3B8"
                keyboardType="numeric"
              />
            </View>

            <GenderSelector
              label="GENDER"
              value={gender}
              onChange={setGender}
            />

            <View style={styles.fieldGroup}>
              <Text style={styles.fieldLabel}>USERNAME (PERMANENT)</Text>
              <View style={styles.disabledInput}>
                <Text style={styles.disabledText}>@{user?.username || 'runner'}</Text>
                <Ionicons name="lock-closed" size={14} color="#94A3B8" />
              </View>
            </View>

            <View style={styles.fieldGroup}>
              <Text style={styles.fieldLabel}>EMAIL ADDRESS (VERIFIED)</Text>
              <View style={styles.disabledInput}>
                <Text style={styles.disabledText}>{user?.email || 'N/A'}</Text>
                <Ionicons name="checkmark-circle" size={15} color="#16A34A" />
              </View>
            </View>

            <View style={styles.fieldGroup}>
              <View style={styles.bioHeaderRow}>
                <Text style={styles.fieldLabel}>RUNNER BIO</Text>
                <Text style={styles.charCount}>{bio.length}/200</Text>
              </View>
              <TextInput
                style={[styles.textInput, styles.bioInput]}
                value={bio}
                onChangeText={setBio}
                placeholder="Share your running goals, pace, or motto..."
                placeholderTextColor="#94A3B8"
                multiline
                maxLength={200}
                numberOfLines={3}
              />
            </View>
          </Card>

          {/* Privacy & Discovery Settings */}
          <Card style={styles.card}>
            <Text style={styles.sectionTitle}>PRIVACY & COMMUNITY</Text>

            <View style={styles.settingRow}>
              <View style={styles.settingInfo}>
                <View style={styles.settingTitleRow}>
                  <Ionicons name="location-outline" size={16} color={colors.primary} />
                  <Text style={styles.settingTitle}>Nearby Runner Discovery</Text>
                </View>
                <Text style={styles.settingSubtitle}>
                  Opt-in to allow nearby runners to see your coarse location on the map during runs. Exact coordinates are never shared.
                </Text>
              </View>
              <Switch
                value={discoveryEnabled}
                onValueChange={setDiscoveryEnabled}
                trackColor={{ false: '#E2E8F0', true: '#93C5FD' }}
                thumbColor={discoveryEnabled ? colors.primary : '#94A3B8'}
              />
            </View>

            <View style={styles.divider} />

            <View style={styles.settingRow}>
              <View style={styles.settingInfo}>
                <View style={styles.settingTitleRow}>
                  <Ionicons name="trophy-outline" size={16} color="#D97706" />
                  <Text style={styles.settingTitle}>Leaderboard Visibility</Text>
                </View>
                <Text style={styles.settingSubtitle}>
                  Include your mileage and territory score in community rankings.
                </Text>
              </View>
              <Switch
                value={showInLeaderboards}
                onValueChange={setShowInLeaderboards}
                trackColor={{ false: '#E2E8F0', true: '#93C5FD' }}
                thumbColor={showInLeaderboards ? colors.primary : '#94A3B8'}
              />
            </View>
          </Card>

          {/* Save Button */}
          <Button
            title={isSaving ? 'Saving Changes...' : 'Save Profile Changes'}
            onPress={handleSave}
            disabled={isSaving}
            variant="primary"
            size="lg"
            style={styles.saveBtn}
          />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#070A0F',
  },
  topHud: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#070A0F',
    borderBottomWidth: 1,
    borderBottomColor: '#1E293B',
    zIndex: 10,
    ...shadows.subtle,
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#111622',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#1E293B',
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  saveHeaderBtn: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: '#00FF87',
  },
  saveHeaderBtnDisabled: {
    opacity: 0.6,
  },
  saveHeaderText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#070A0F',
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingVertical: 16,
    paddingBottom: 40,
    alignItems: 'center',
  },
  scrollContentDesktop: {
    paddingVertical: 24,
  },
  containerWrapper: {
    width: '100%',
    maxWidth: 540,
  },
  containerWrapperDesktop: {
    maxWidth: 680,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#2A0D11',
    borderWidth: 1,
    borderColor: '#EF4444',
    borderRadius: 12,
    padding: 12,
    marginBottom: 16,
  },
  errorText: {
    fontSize: 12,
    color: '#F87171',
    marginLeft: 8,
    fontWeight: '600',
    flex: 1,
  },
  card: {
    padding: 20,
    borderRadius: 18,
    backgroundColor: '#111622',
    borderWidth: 1,
    borderColor: '#1E293B',
    marginBottom: 16,
    ...shadows.sm,
  },
  sectionTitle: {
    fontSize: 11,
    fontWeight: '800',
    color: '#94A3B8',
    letterSpacing: 0.8,
    marginBottom: 16,
  },
  avatarPreviewWrap: {
    alignItems: 'center',
    marginBottom: 16,
  },
  avatarBig: {
    width: 72,
    height: 72,
    borderRadius: 36,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 2,
    marginBottom: 8,
  },
  avatarLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  resetAvatarBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: 'rgba(39, 232, 255, 0.1)',
    borderWidth: 1,
    borderColor: 'rgba(39, 232, 255, 0.3)',
  },
  resetAvatarText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.neonCyan,
  },
  fieldGroup: {
    marginBottom: 16,
  },
  fieldLabel: {
    fontSize: 10,
    fontWeight: '800',
    color: '#94A3B8',
    letterSpacing: 0.5,
    marginBottom: 6,
  },
  textInput: {
    backgroundColor: '#0B0F17',
    borderWidth: 1,
    borderColor: '#1E293B',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 14,
    color: '#FFFFFF',
    fontWeight: '600',
  },
  disabledInput: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#090D14',
    borderWidth: 1,
    borderColor: '#1E293B',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  disabledText: {
    fontSize: 14,
    color: '#64748B',
    fontWeight: '500',
  },
  bioHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  charCount: {
    fontSize: 10,
    color: '#64748B',
    marginBottom: 6,
  },
  bioInput: {
    height: 80,
    textAlignVertical: 'top',
  },
  settingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
  },
  settingInfo: {
    flex: 1,
    marginRight: 16,
  },
  settingTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 4,
  },
  settingTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FFFFFF',
    marginLeft: 6,
  },
  settingSubtitle: {
    fontSize: 11,
    color: '#94A3B8',
    lineHeight: 16,
  },
  divider: {
    height: 1,
    backgroundColor: '#1E293B',
    marginVertical: 12,
  },
  saveBtn: {
    marginTop: 8,
    marginBottom: 24,
  },
});
