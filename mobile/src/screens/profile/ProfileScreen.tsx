import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { BottomTabScreenProps } from '@react-navigation/bottom-tabs';
import { CompositeScreenProps, useFocusEffect } from '@react-navigation/native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { MainTabParamList, RootStackParamList } from '../../types/navigation';
import { colors, shadows } from '../../theme/colors';
import { PlayerAvatar } from '../../components/PlayerAvatar';
import { GlowingCard } from '../../components/GlowingCard';
import { SectionHeader } from '../../components/SectionHeader';
import { ConfirmDialogModal } from '../../components/ConfirmDialogModal';
import { useAuth } from '../../context/AuthContext';
import { useRunning } from '../../context/RunningContext';
import { useGamificationSummary } from '../../hooks/useGamificationSummary';
import {
  activitiesApi,
  ActivitySummary,
  territoryApi,
  MyTerritoriesSummary,
} from '../../services/api';
import {
  calculateTerritoryAreaKm2,
  formatRemainingOwnership,
  formatTerritoryArea,
} from '../../utils/territory';

type Props = CompositeScreenProps<
  BottomTabScreenProps<MainTabParamList, 'ProfileTab'>,
  NativeStackScreenProps<RootStackParamList>
>;

type ProfileSubTab = 'week' | 'land' | 'badges';

export const ProfileScreen: React.FC<Props> = ({ navigation }) => {
  const { user, token, logout, refreshUser } = useAuth();
  const refreshUserRef = useRef(refreshUser);
  refreshUserRef.current = refreshUser;
  const { finishTrigger } = useRunning();
  const { streak, points, refresh: refreshGamification } = useGamificationSummary(token, finishTrigger);
  const { width: windowWidth } = useWindowDimensions();
  const isDesktop = windowWidth >= 768;

  const [summary, setSummary] = useState<ActivitySummary | null>(null);
  const [myTerritorySummary, setMyTerritorySummary] = useState<MyTerritoriesSummary | null>(null);
  const [territoryUnavailable, setTerritoryUnavailable] = useState(false);
  const [activeSubTab, setActiveSubTab] = useState<ProfileSubTab>('week');
  const [selectedDayIdx, setSelectedDayIdx] = useState<number | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [logoutModalVisible, setLogoutModalVisible] = useState(false);

  const loadStats = useCallback(async () => {
    if (!token) {
      setIsLoading(false);
      return;
    }
    try {
      const [activityRes, territoryRes] = await Promise.allSettled([
        activitiesApi.getSummary(token),
        territoryApi.getMyTerritories(token),
        refreshGamification(),
      ]);

      if (activityRes.status === 'fulfilled') {
        setSummary(activityRes.value);
        const days = activityRes.value?.week?.days || [];
        const todayIdx = days.findIndex((d) => d.isToday);
        setSelectedDayIdx(todayIdx >= 0 ? todayIdx : days.length > 0 ? days.length - 1 : null);
      } else {
        console.warn('[ProfileScreen] Error loading summary:', activityRes.reason);
      }

      if (territoryRes.status === 'fulfilled' && territoryRes.value) {
        setMyTerritorySummary(territoryRes.value);
        setTerritoryUnavailable(false);
      } else {
        setMyTerritorySummary(null);
        setTerritoryUnavailable(true);
      }
    } finally {
      setIsLoading(false);
    }
  }, [token]);

  useEffect(() => {
    loadStats();
  }, [loadStats]);

  useFocusEffect(
    useCallback(() => {
      refreshUserRef.current();
      loadStats();
    }, [loadStats])
  );

  useEffect(() => {
    if (finishTrigger > 0) {
      loadStats();
    }
  }, [finishTrigger, loadStats]);

  const handleLogout = async () => {
    setLogoutModalVisible(false);
    try {
      await logout();
    } catch (err) {
      console.warn('Logout error:', err);
    }
  };

  const confirmLogout = () => {
    setLogoutModalVisible(true);
  };

  const totalKm = summary?.allTime.totalKm ?? 0;
  const totalRuns = summary?.allTime.totalRuns ?? 0;
  const avgPace = summary?.allTime.avgPace ?? "0'00\"";
  const totalCalories = summary?.allTime.totalCalories ?? 0;
  const weeklyDays = summary?.week.days ?? [];
  const weekDistance = summary?.week.distanceKm ?? 0;

  const memberSinceText = user?.createdAt
    ? new Date(user.createdAt).toLocaleDateString(undefined, {
      month: 'long',
      year: 'numeric',
    })
    : 'Recently';

  const ownedSectorsCount =
    !territoryUnavailable &&
      myTerritorySummary?.count !== null &&
      myTerritorySummary?.count !== undefined
      ? String(myTerritorySummary.count)
      : '--';

  const selectedDay =
    selectedDayIdx !== null && weeklyDays[selectedDayIdx] ? weeklyDays[selectedDayIdx] : null;

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
      <ScrollView
        contentContainerStyle={[styles.scrollContent, isDesktop && styles.scrollContentDesktop]}
        showsVerticalScrollIndicator={false}
      >
        <View style={[styles.containerWrapper, isDesktop && styles.containerWrapperDesktop]}>
          {/* Top Header */}
          <View style={styles.screenTopBar}>
            <Text style={styles.screenTopTitle}>Profile</Text>
            <TouchableOpacity
              style={styles.settingsIconBtn}
              onPress={() => navigation.navigate('EditProfile')}
              accessibilityLabel="Edit profile settings"
              activeOpacity={0.8}
            >
              <Ionicons name="settings-outline" size={20} color="#FFFFFF" />
            </TouchableOpacity>
          </View>

          {/* A. Obsidian Neon Hero Header */}
          <View style={styles.heroCard}>
            <View style={styles.orbTopLeft} />
            <View style={styles.orbTopRight} />
            <View style={styles.orbCenterGlow} />

            <TouchableOpacity
              style={styles.avatarContainer}
              onPress={() => navigation.navigate('EditProfile')}
              activeOpacity={0.86}
            >
              <PlayerAvatar
                name={user?.fullName}
                avatarUrl={user?.avatarUrl}
                gender={user?.gender}
                size={102}
                tone="green"
              />
              <View style={styles.avatarEditBadge}>
                <Ionicons name="pencil" size={12} color="#050708" />
              </View>
            </TouchableOpacity>

            <View style={styles.nameWithCrown}>
              <Text style={styles.profileName}>{user?.fullName || 'Runner'}</Text>
              <Ionicons name="shield-checkmark" size={16} color={colors.neonGreen} />
            </View>
            <Text style={styles.profileUsername}>
              @{user?.username || 'runner'} • {(points?.balance ?? 0).toLocaleString()} Points
            </Text>

            <View style={styles.verifiedBadge}>
              <Ionicons name="flame" size={12} color="#FF9F2E" />
              <Text style={styles.verifiedBadgeText}>
                {streak?.currentStreak ?? 0} DAY STREAK • VERIFIED RUNNER
              </Text>
            </View>

            <View style={styles.metaInfoGroup}>
              <View style={styles.infoRow}>
                <Ionicons name="mail-outline" size={13} color={colors.textSecondary} />
                <Text style={styles.infoText}>{user?.email || 'N/A'}</Text>
              </View>
              {(user?.age || user?.gender) && (
                <View style={styles.infoRow}>
                  <Ionicons name="person-outline" size={13} color={colors.textSecondary} />
                  <Text style={styles.infoText}>
                    {[user?.age ? `Age ${user.age}` : null, user?.gender || null]
                      .filter(Boolean)
                      .join(' • ')}
                  </Text>
                </View>
              )}
              <View style={styles.infoRow}>
                <Ionicons name="calendar-outline" size={13} color={colors.textSecondary} />
                <Text style={styles.infoText}>Member since {memberSinceText}</Text>
              </View>
            </View>

            {user?.bio ? <Text style={styles.profileBio}>"{user.bio}"</Text> : null}

            <TouchableOpacity
              style={styles.editProfileBtn}
              onPress={() => navigation.navigate('EditProfile')}
              activeOpacity={0.82}
            >
              <Ionicons name="pencil" size={13} color={colors.neonGreen} />
              <Text style={styles.editProfileBtnText}>Edit Profile</Text>
            </TouchableOpacity>
          </View>

          {/* B. Three Sleek Obsidian Stat Cards (Runs • Distance • Calories) */}
          {isLoading ? (
            <GlowingCard style={styles.loadingCard}>
              <ActivityIndicator size="small" color={colors.neonGreen} />
              <Text style={styles.loadingText}>Syncing player metrics...</Text>
            </GlowingCard>
          ) : (
            <View style={styles.statCardsRow}>
              <View style={styles.statBoxCard}>
                <Ionicons name="footsteps-outline" size={18} color={colors.neonGreen} />
                <Text style={styles.statBoxVal}>{summary ? String(totalRuns) : '--'}</Text>
                <Text style={styles.statBoxLabel}>Runs</Text>
              </View>
              <View style={[styles.statBoxCard, styles.statBoxCardMid]}>
                <Ionicons name="map-outline" size={18} color={colors.neonCyan} />
                <Text style={[styles.statBoxVal, { color: colors.neonGreen }]}>
                  {summary ? `${totalKm.toFixed(1)} km` : '--'}
                </Text>
                <Text style={styles.statBoxLabel}>Distance</Text>
              </View>
              <View style={styles.statBoxCard}>
                <Ionicons name="flame-outline" size={18} color="#FF9F2E" />
                <Text style={styles.statBoxVal}>
                  {summary ? totalCalories.toLocaleString() : '--'}
                </Text>
                <Text style={styles.statBoxLabel}>Calories</Text>
              </View>
            </View>
          )}

          {/* C. Profile Interactive Tabs: Week • My Land • Badges */}
          <View style={styles.subTabBar}>
            {(
              [
                { key: 'week', label: 'Week' },
                { key: 'land', label: 'My land' },
                { key: 'badges', label: 'Badges' },
              ] as { key: ProfileSubTab; label: string }[]
            ).map((tab) => {
              const active = activeSubTab === tab.key;
              return (
                <TouchableOpacity
                  key={tab.key}
                  style={styles.subTabBtn}
                  onPress={() => setActiveSubTab(tab.key)}
                  activeOpacity={0.8}
                >
                  <Text style={[styles.subTabText, active && styles.subTabTextActive]}>
                    {tab.label}
                  </Text>
                  <View style={[styles.subTabDot, active && styles.subTabDotActive]} />
                </TouchableOpacity>
              );
            })}
          </View>

          {/* D. Tab Panel Content */}
          {activeSubTab === 'week' && (
            <GlowingCard glow="green" style={styles.subTabCard}>
              {weeklyDays.length > 0 ? (
                <>
                  <View style={styles.weeklyBubbleRow}>
                    {weeklyDays.map((day, idx) => {
                      const maxKm = Math.max(4, ...weeklyDays.map((d) => d.km));
                      const ratio = day.km > 0 ? Math.min(day.km / maxKm, 1) : 0;
                      const dotSize = day.km > 0 ? Math.round(18 + ratio * 20) : 14;
                      const isSelected = selectedDayIdx === idx;

                      return (
                        <TouchableOpacity
                          key={`${day.date}-${idx}`}
                          style={styles.dayCol}
                          onPress={() => setSelectedDayIdx(idx)}
                          activeOpacity={0.75}
                        >
                          <View style={styles.bubbleSlot}>
                            <View
                              style={[
                                styles.dayBubble,
                                {
                                  width: dotSize,
                                  height: dotSize,
                                  borderRadius: dotSize / 2,
                                },
                                day.km > 0 && styles.dayBubbleActiveData,
                                isSelected && styles.dayBubbleSelected,
                              ]}
                            />
                          </View>
                          <Text
                            style={[
                              styles.dayChar,
                              isSelected && { color: colors.neonGreen, fontWeight: '900' },
                            ]}
                          >
                            {day.day?.slice(0, 1).toUpperCase() || '-'}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>

                  <Text style={styles.weeklySelectedSummary}>
                    {selectedDay
                      ? `${selectedDay.day} • ${selectedDay.km.toFixed(2)} km`
                      : `Weekly Total • ${weekDistance.toFixed(2)} km`}
                  </Text>
                </>
              ) : (
                <Text style={styles.emptyPanelText}>
                  {weekDistance > 0
                    ? `Weekly Distance: ${weekDistance.toFixed(2)} km`
                    : 'No running sessions recorded this week yet.'}
                </Text>
              )}
            </GlowingCard>
          )}

          {activeSubTab === 'land' && (
            <GlowingCard glow="green" style={styles.subTabCard}>
              {territoryUnavailable ? (
                <Text style={styles.emptyPanelText}>
                  Territory data currently unavailable. Open Territory to retry.
                </Text>
              ) : myTerritorySummary && myTerritorySummary.data.length > 0 ? (
                <View style={styles.landList}>
                  {myTerritorySummary.data.slice(0, 4).map((sector) => {
                    const rem =
                      formatRemainingOwnership(
                        sector.expiresAt,
                        sector.remainingOwnershipSeconds
                      ) || 'Active';
                    const areaKm2 = calculateTerritoryAreaKm2(sector);
                    const areaText = areaKm2 !== null ? formatTerritoryArea(areaKm2) : null;
                    return (
                      <View key={sector._id} style={styles.landRow}>
                        <View style={styles.landLeft}>
                          <View style={styles.landHexDot} />
                          <View>
                            <Text style={styles.landCellTitle}>
                              Captured Territory
                            </Text>
                            <Text style={styles.landCellSub}>
                              {[rem, areaText, `${sector.defenseCount ?? 0} runs`]
                                .filter(Boolean)
                                .join(' • ')}
                            </Text>
                          </View>
                        </View>
                        <Text style={styles.landScore}>
                          {sector.score !== null ? `${sector.score} pts` : '--'}
                        </Text>
                      </View>
                    );
                  })}

                  <TouchableOpacity
                    style={styles.openTerritoryLink}
                    onPress={() => navigation.navigate('TerritoryTab')}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.openTerritoryLinkText}>View All on Territory Map →</Text>
                  </TouchableOpacity>
                </View>
              ) : (
                <View style={styles.emptyLandWrap}>
                  <Text style={styles.emptyPanelText}>
                    You haven't captured any sectors yet. Record GPS runs on the battlefield!
                  </Text>
                  <TouchableOpacity
                    style={styles.openTerritoryLink}
                    onPress={() => navigation.navigate('TerritoryTab')}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.openTerritoryLinkText}>Open Territory Map →</Text>
                  </TouchableOpacity>
                </View>
              )}
            </GlowingCard>
          )}

          {activeSubTab === 'badges' && (
            <GlowingCard glow="gold" style={styles.subTabCard}>
              <View style={styles.badgesGrid}>
                <View style={styles.badgeChip}>
                  <Ionicons name="shield-checkmark" size={18} color={colors.neonCyan} />
                  <Text style={styles.badgeTitle}>Verified Athlete</Text>
                  <Text style={styles.badgeSub}>Authenticated profile</Text>
                </View>
                <View style={styles.badgeChip}>
                  <Ionicons name="speedometer-outline" size={18} color={colors.gold} />
                  <Text style={styles.badgeTitle}>{summary ? `${avgPace}/km` : '--'}</Text>
                  <Text style={styles.badgeSub}>Career avg pace</Text>
                </View>
                <View style={styles.badgeChip}>
                  <Ionicons name="flame-outline" size={18} color={colors.pink} />
                  <Text style={styles.badgeTitle}>
                    {summary ? `${totalCalories.toLocaleString()} kcal` : '--'}
                  </Text>
                  <Text style={styles.badgeSub}>Energy burned</Text>
                </View>
              </View>
            </GlowingCard>
          )}

          {/* E. Account Settings / Actions */}
          <SectionHeader title="Account Actions" accentColor={colors.neonGreen} />

          <GlowingCard style={styles.actionCard}>
            <TouchableOpacity
              style={styles.actionRow}
              onPress={() => navigation.navigate('TerritoryTab')}
              activeOpacity={0.7}
            >
              <View style={styles.actionLeft}>
                <View style={[styles.actionIconWrap, { backgroundColor: 'rgba(95, 242, 24, 0.14)' }]}>
                  <Ionicons name="location-outline" size={18} color={colors.neonGreen} />
                </View>
                <View>
                  <Text style={styles.actionLabel}>My Territory</Text>
                  <Text style={styles.actionSubLabel}>
                    {ownedSectorsCount !== '--' ? `${ownedSectorsCount} owned` : 'View battlefield map'}
                  </Text>
                </View>
              </View>
              <Ionicons name="chevron-forward" size={16} color={colors.textSecondary} />
            </TouchableOpacity>

            <View style={styles.actionDivider} />

            <TouchableOpacity
              style={styles.actionRow}
              onPress={() => navigation.navigate('ActivityHistory')}
              activeOpacity={0.7}
            >
              <View style={styles.actionLeft}>
                <View style={[styles.actionIconWrap, { backgroundColor: 'rgba(167, 107, 255, 0.16)' }]}>
                  <Ionicons name="time-outline" size={18} color={colors.purple} />
                </View>
                <View>
                  <Text style={styles.actionLabel}>Activity History</Text>
                  <Text style={styles.actionSubLabel}>View all completed runs & route maps</Text>
                </View>
              </View>
              <Ionicons name="chevron-forward" size={16} color={colors.textSecondary} />
            </TouchableOpacity>

            <View style={styles.actionDivider} />

            <TouchableOpacity
              style={styles.actionRow}
              onPress={() => navigation.navigate('RunningMap')}
              activeOpacity={0.7}
            >
              <View style={styles.actionLeft}>
                <View style={[styles.actionIconWrap, { backgroundColor: 'rgba(57, 140, 255, 0.16)' }]}>
                  <Ionicons name="navigate-outline" size={18} color={colors.electricBlue} />
                </View>
                <Text style={styles.actionLabel}>GPS Route Tracker</Text>
              </View>
              <Ionicons name="chevron-forward" size={16} color={colors.textSecondary} />
            </TouchableOpacity>

            <View style={styles.actionDivider} />

            <TouchableOpacity
              style={styles.actionRow}
              onPress={() => navigation.navigate('LeaderboardTab')}
              activeOpacity={0.7}
            >
              <View style={styles.actionLeft}>
                <View style={[styles.actionIconWrap, { backgroundColor: 'rgba(255, 212, 71, 0.14)' }]}>
                  <Ionicons name="trophy-outline" size={18} color={colors.gold} />
                </View>
                <Text style={styles.actionLabel}>Community Leaderboard</Text>
              </View>
              <Ionicons name="chevron-forward" size={16} color={colors.textSecondary} />
            </TouchableOpacity>

            <View style={styles.actionDivider} />

            <TouchableOpacity
              style={styles.actionRow}
              onPress={() => navigation.navigate('PointsHistory')}
              activeOpacity={0.7}
            >
              <View style={styles.actionLeft}>
                <View style={[styles.actionIconWrap, { backgroundColor: 'rgba(255, 212, 71, 0.14)' }]}>
                  <Ionicons name="star-outline" size={18} color={colors.gold} />
                </View>
                <View>
                  <Text style={styles.actionLabel}>Points History</Text>
                  <Text style={styles.actionSubLabel}>View earned rewards & ledger</Text>
                </View>
              </View>
              <Ionicons name="chevron-forward" size={16} color={colors.textSecondary} />
            </TouchableOpacity>

            <View style={styles.actionDivider} />

            <TouchableOpacity
              style={styles.actionRow}
              onPress={() => navigation.navigate('StreakDetails')}
              activeOpacity={0.7}
            >
              <View style={styles.actionLeft}>
                <View style={[styles.actionIconWrap, { backgroundColor: 'rgba(255, 138, 76, 0.16)' }]}>
                  <Ionicons name="flame-outline" size={18} color="#FF8A4C" />
                </View>
                <View>
                  <Text style={styles.actionLabel}>Daily Running Streak</Text>
                  <Text style={styles.actionSubLabel}>Calendar & streak milestones</Text>
                </View>
              </View>
              <Ionicons name="chevron-forward" size={16} color={colors.textSecondary} />
            </TouchableOpacity>

            <View style={styles.actionDivider} />

            <TouchableOpacity
              style={styles.actionRow}
              onPress={() => navigation.navigate('Notifications')}
              activeOpacity={0.7}
            >
              <View style={styles.actionLeft}>
                <View style={[styles.actionIconWrap, { backgroundColor: 'rgba(39, 232, 255, 0.14)' }]}>
                  <Ionicons name="notifications-outline" size={18} color={colors.neonCyan} />
                </View>
                <Text style={styles.actionLabel}>Notifications</Text>
              </View>
              <Ionicons name="chevron-forward" size={16} color={colors.textSecondary} />
            </TouchableOpacity>

            {user?.role === 'admin' && (
              <>
                <View style={styles.actionDivider} />
                <TouchableOpacity
                  style={styles.actionRow}
                  onPress={() => navigation.navigate('AdminDashboard')}
                  activeOpacity={0.7}
                >
                  <View style={styles.actionLeft}>
                    <View style={[styles.actionIconWrap, { backgroundColor: 'rgba(167, 107, 255, 0.2)' }]}>
                      <Ionicons name="shield-checkmark-outline" size={18} color={colors.purple} />
                    </View>
                    <View>
                      <Text style={[styles.actionLabel, { color: colors.purple, fontWeight: '800' }]}>
                        Admin Dashboard
                      </Text>
                      <Text style={styles.actionSubLabel}>
                        Manage events, challenges, participants & points
                      </Text>
                    </View>
                  </View>
                  <Ionicons name="chevron-forward" size={16} color={colors.purple} />
                </TouchableOpacity>
              </>
            )}

            <View style={styles.actionDivider} />

            <TouchableOpacity
              style={styles.actionRow}
              onPress={confirmLogout}
              activeOpacity={0.7}
            >
              <View style={styles.actionLeft}>
                <View style={[styles.actionIconWrap, { backgroundColor: 'rgba(255, 84, 126, 0.16)' }]}>
                  <Ionicons name="log-out-outline" size={18} color={colors.pink} />
                </View>
                <Text style={[styles.actionLabel, { color: colors.pink, fontWeight: '800' }]}>
                  Log Out
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={16} color={colors.pink} />
            </TouchableOpacity>
          </GlowingCard>
        </View>
      </ScrollView>

      <ConfirmDialogModal
        visible={logoutModalVisible}
        title="Log Out?"
        message="Are you sure you want to log out of your RunWars account?"
        cancelLabel="Cancel"
        confirmLabel="Log Out"
        destructive
        onCancel={() => setLogoutModalVisible(false)}
        onConfirm={handleLogout}
      />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.background,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 34,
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
  screenTopBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  screenTopTitle: {
    fontSize: 22,
    fontWeight: '900',
    color: '#FFFFFF',
    letterSpacing: 0.3,
  },
  settingsIconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroCard: {
    alignItems: 'center',
    paddingVertical: 24,
    paddingHorizontal: 20,
    borderRadius: 28,
    backgroundColor: '#0D1311',
    borderWidth: 1.25,
    borderColor: 'rgba(95, 242, 24, 0.3)',
    marginBottom: 18,
    overflow: 'hidden',
    position: 'relative',
    ...shadows.card,
  },
  orbTopLeft: {
    position: 'absolute',
    width: 150,
    height: 150,
    borderRadius: 75,
    backgroundColor: 'rgba(95, 242, 24, 0.08)',
    top: -55,
    left: -40,
  },
  orbTopRight: {
    position: 'absolute',
    width: 170,
    height: 170,
    borderRadius: 85,
    backgroundColor: 'rgba(39, 232, 255, 0.06)',
    top: -35,
    right: -50,
  },
  orbCenterGlow: {
    position: 'absolute',
    width: 120,
    height: 120,
    borderRadius: 60,
    backgroundColor: 'rgba(95, 242, 24, 0.06)',
    bottom: -40,
    left: '30%',
  },
  avatarContainer: {
    marginBottom: 12,
    position: 'relative',
  },
  avatarEditBadge: {
    position: 'absolute',
    bottom: 2,
    right: 2,
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: colors.neonGreen,
    borderWidth: 2,
    borderColor: '#0D1311',
    alignItems: 'center',
    justifyContent: 'center',
  },
  nameWithCrown: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  profileName: {
    fontSize: 22,
    fontWeight: '900',
    color: '#FFFFFF',
    letterSpacing: 0.2,
  },
  profileUsername: {
    fontSize: 13,
    color: colors.textSecondary,
    fontWeight: '700',
    marginTop: 2,
    marginBottom: 10,
  },
  verifiedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(95, 242, 24, 0.12)',
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingVertical: 4,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: 'rgba(95, 242, 24, 0.36)',
    gap: 5,
  },
  verifiedBadgeText: {
    fontSize: 10,
    fontWeight: '900',
    color: colors.neonGreen,
    letterSpacing: 0.6,
  },
  metaInfoGroup: {
    alignItems: 'center',
    gap: 4,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  infoText: {
    fontSize: 12,
    color: colors.textSecondary,
    fontWeight: '600',
  },
  profileBio: {
    fontSize: 12,
    color: '#DCE4E6',
    textAlign: 'center',
    fontStyle: 'italic',
    marginTop: 10,
    paddingHorizontal: 14,
    lineHeight: 18,
  },
  editProfileBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(5, 7, 8, 0.78)',
    borderRadius: 999,
    paddingHorizontal: 18,
    paddingVertical: 8,
    marginTop: 14,
    borderWidth: 1,
    borderColor: 'rgba(95, 242, 24, 0.42)',
    gap: 6,
  },
  editProfileBtnText: {
    fontSize: 12,
    fontWeight: '800',
    color: colors.neonGreen,
  },
  statCardsRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 20,
  },
  statBoxCard: {
    flex: 1,
    backgroundColor: colors.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    paddingVertical: 14,
    paddingHorizontal: 8,
    alignItems: 'center',
    gap: 4,
  },
  statBoxCardMid: {
    borderColor: 'rgba(95, 242, 24, 0.34)',
    backgroundColor: '#0E150F',
  },
  statBoxVal: {
    fontSize: 18,
    fontWeight: '900',
    color: '#FFFFFF',
  },
  statBoxLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  loadingCard: {
    padding: 24,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 22,
  },
  loadingText: {
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 8,
  },
  subTabBar: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 32,
    marginBottom: 14,
  },
  subTabBtn: {
    alignItems: 'center',
    paddingVertical: 4,
  },
  subTabText: {
    fontSize: 13.5,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  subTabTextActive: {
    color: colors.neonGreen,
    fontWeight: '800',
  },
  subTabDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: 'transparent',
    marginTop: 5,
  },
  subTabDotActive: {
    backgroundColor: colors.neonGreen,
    shadowColor: colors.neonGreen,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.9,
    shadowRadius: 6,
  },
  subTabCard: {
    backgroundColor: colors.backgroundElevated,
    borderRadius: 20,
    padding: 16,
    marginBottom: 22,
  },
  weeklyBubbleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  dayCol: {
    flex: 1,
    alignItems: 'center',
  },
  bubbleSlot: {
    height: 44,
    justifyContent: 'center',
    alignItems: 'center',
  },
  dayBubble: {
    backgroundColor: '#1B2527',
    borderWidth: 1,
    borderColor: '#29373A',
  },
  dayBubbleActiveData: {
    backgroundColor: '#24461B',
    borderColor: colors.neonGreenDark,
  },
  dayBubbleSelected: {
    backgroundColor: colors.neonGreen,
    borderColor: '#FFFFFF',
    shadowColor: colors.neonGreen,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.85,
    shadowRadius: 12,
    elevation: 6,
  },
  dayChar: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.textSecondary,
    marginTop: 4,
  },
  weeklySelectedSummary: {
    fontSize: 13,
    fontWeight: '800',
    color: '#FFFFFF',
    textAlign: 'center',
  },
  emptyPanelText: {
    fontSize: 12.5,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 18,
  },
  landList: {
    gap: 10,
  },
  landRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.surface,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
  },
  landLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  landHexDot: {
    width: 12,
    height: 12,
    borderRadius: 4,
    backgroundColor: colors.electricBlue,
  },
  landCellTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  landCellSub: {
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 1,
  },
  landScore: {
    fontSize: 13,
    fontWeight: '900',
    color: colors.neonGreen,
  },
  emptyLandWrap: {
    alignItems: 'center',
    gap: 10,
  },
  openTerritoryLink: {
    alignItems: 'center',
    paddingTop: 6,
  },
  openTerritoryLinkText: {
    fontSize: 12.5,
    fontWeight: '800',
    color: colors.neonGreen,
  },
  badgesGrid: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
  },
  badgeChip: {
    flex: 1,
    backgroundColor: colors.surface,
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: 8,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
  },
  badgeTitle: {
    fontSize: 12.5,
    fontWeight: '900',
    color: '#FFFFFF',
    marginTop: 6,
    textAlign: 'center',
  },
  badgeSub: {
    fontSize: 10,
    color: colors.textSecondary,
    marginTop: 2,
    textAlign: 'center',
  },
  actionCard: {
    borderRadius: 20,
    paddingVertical: 4,
    paddingHorizontal: 0,
    marginBottom: 16,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  actionLeft: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  actionIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 11,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  actionLabel: {
    fontSize: 14,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  actionSubLabel: {
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 1,
  },
  actionDivider: {
    height: 1,
    backgroundColor: colors.surfaceBorder,
    marginLeft: 64,
  },
});
