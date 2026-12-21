import React, { useState, useCallback, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  Image,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useFocusEffect } from '@react-navigation/native';
import { RootStackParamList } from '../../types/navigation';
import { colors, spacing } from '../../theme/colors';
import { GlowingCard } from '../../components/GlowingCard';
import { ConfirmDialogModal } from '../../components/ConfirmDialogModal';
import { useAuth } from '../../context/AuthContext';
import { eventsApi, EventRecord } from '../../services/api';
import {
  formatDateTime,
  formatTimeRemaining,
  getChallengeTypeLabel,
  getParticipantStatusMeta,
} from '../../utils/eventFormat';

type Props = NativeStackScreenProps<RootStackParamList, 'EventDetail'>;

export const EventDetailScreen: React.FC<Props> = ({ route, navigation }) => {
  const { eventId } = route.params;
  const { token } = useAuth();

  const [event, setEvent] = useState<EventRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [leaveModalVisible, setLeaveModalVisible] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadDetail = useCallback(async () => {
    try {
      setErrorMsg(null);
      const ev = await eventsApi.getEventDetail(eventId, token);
      setEvent(ev);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to load event details.');
    } finally {
      setLoading(false);
    }
  }, [eventId, token]);

  useEffect(() => {
    loadDetail();
  }, [loadDetail]);

  useFocusEffect(
    useCallback(() => {
      loadDetail();
    }, [loadDetail])
  );

  const handleJoin = async () => {
    if (!token || !event) return;
    setSubmitting(true);
    try {
      const res = await eventsApi.joinEvent(token, event._id);
      Alert.alert('Joined Challenge', res?.message || 'You are registered! Start running with GPS to progress.');
      await loadDetail();
    } catch (err: any) {
      Alert.alert('Cannot Join', err?.message || 'Registration failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmLeave = async () => {
    if (!token || !event) return;
    setLeaveModalVisible(false);
    setSubmitting(true);
    try {
      await eventsApi.leaveEvent(token, event._id);
      Alert.alert('Left Challenge', 'Your registration for this event has been removed.');
      await loadDetail();
    } catch (err: any) {
      Alert.alert('Cannot Leave', err?.message || 'Failed to leave event.');
    } finally {
      setSubmitting(false);
    }
  };

  const part = event?.myParticipation;
  const partMeta = getParticipantStatusMeta(part?.completionStatus);
  const isLive = event?.status === 'live' || event?.status === 'active';
  const isCompleted = event?.status === 'completed';
  const isCancelled = event?.status === 'cancelled';
  const isCommunity = event?.challengeType === 'COMMUNITY_TARGET';
  const communityTotalKm = event?.communityTotalDistanceKm ?? 0;
  const communityTargetKm = event?.targetDistanceKm ?? 5;
  const communityPct =
    communityTargetKm > 0
      ? Math.min(100, Math.round((communityTotalKm / communityTargetKm) * 100))
      : 0;

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
      <View style={styles.navBar}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
          <Ionicons name="arrow-back" size={22} color={colors.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.navTitle} numberOfLines={1}>
          Challenge Details
        </Text>
        <View style={{ width: 38 }} />
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={colors.neonGreen} />
        </View>
      ) : errorMsg ? (
        <View style={styles.errorWrap}>
          <GlowingCard style={styles.errorCard}>
            <Ionicons name="cloud-offline-outline" size={34} color={colors.pink} />
            <Text style={styles.errorTitle}>Unable to Load Event</Text>
            <Text style={styles.errorText}>{errorMsg}</Text>
            <TouchableOpacity
              style={styles.retryBtn}
              onPress={() => {
                setLoading(true);
                loadDetail();
              }}
            >
              <Text style={styles.retryBtnText}>Retry</Text>
            </TouchableOpacity>
          </GlowingCard>
        </View>
      ) : !event ? (
        <View style={styles.center}>
          <Text style={styles.errorText}>Event not found.</Text>
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
          <GlowingCard glow={isLive ? 'green' : 'blue'} style={styles.heroCard}>
            {event.bannerUrl ? (
              <Image source={{ uri: event.bannerUrl }} style={styles.bannerImage} resizeMode="cover" />
            ) : null}

            <View style={styles.badgesRow}>
              <View
                style={[
                  styles.badge,
                  isLive
                    ? styles.liveBadge
                    : isCancelled
                      ? styles.cancelledBadge
                      : styles.defaultBadge,
                ]}
              >
                <Text
                  style={[
                    styles.badgeText,
                    isLive && { color: colors.neonGreen },
                    isCancelled && { color: colors.pink },
                  ]}
                >
                  {event.status.toUpperCase()}
                </Text>
              </View>
              <View style={styles.categoryBadge}>
                <Text style={styles.categoryBadgeText}>{event.category || 'Running Challenge'}</Text>
              </View>
              {part && (
                <View style={[styles.badge, { backgroundColor: partMeta.bg }]}>
                  <Text style={[styles.badgeText, { color: partMeta.color }]}>{partMeta.label}</Text>
                </View>
              )}
            </View>

            <Text style={styles.title}>{event.title}</Text>
            <Text style={styles.description}>{event.description}</Text>

            <View style={styles.rewardBanner}>
              <Text style={{ fontSize: 18 }}>⭐</Text>
              <View style={{ flex: 1 }}>
                <Text style={styles.rewardTitle}>+{event.rewardPoints ?? 100} RunWars Points</Text>
                <Text style={styles.rewardSub}>Awarded once upon challenge completion</Text>
              </View>
              <Text style={styles.countdownPill}>
                {isCancelled
                  ? 'Cancelled'
                  : isLive
                    ? formatTimeRemaining(event.endDate, 'Ends in')
                    : event.status === 'upcoming'
                      ? formatTimeRemaining(event.startDate, 'Starts in')
                      : 'Completed'}
              </Text>
            </View>
          </GlowingCard>

          {/* Community Progress Card */}
          {isCommunity && (
            <GlowingCard style={styles.sectionCard}>
              <Text style={styles.sectionTitle}>Community Goal Progress</Text>
              <View style={styles.progressHeader}>
                <Text style={styles.progressLabel}>
                  {communityTotalKm.toFixed(2)} / {communityTargetKm} km collective distance
                </Text>
                <Text style={styles.progressPct}>{communityPct}%</Text>
              </View>
              <View style={styles.progressTrack}>
                <View
                  style={[
                    styles.progressFill,
                    {
                      width: `${communityPct}%`,
                      backgroundColor:
                        communityPct >= 100 ? '#22C55E' : colors.purple,
                    },
                  ]}
                />
              </View>
              <View style={styles.statsRow}>
                <View style={styles.statBox}>
                  <Text style={styles.statValue}>
                    {(part?.totalDistanceKm ?? 0).toFixed(2)} km
                  </Text>
                  <Text style={styles.statLabel}>Your Distance</Text>
                </View>
                <View style={styles.statBox}>
                  <Text style={styles.statValue}>{communityTotalKm.toFixed(2)} km</Text>
                  <Text style={styles.statLabel}>Community Total</Text>
                </View>
                <View style={styles.statBox}>
                  <Text style={styles.statValue}>{communityTargetKm} km</Text>
                  <Text style={styles.statLabel}>Target Goal</Text>
                </View>
              </View>
            </GlowingCard>
          )}

          {/* My Progress Section */}
          {part && (
            <GlowingCard style={styles.sectionCard}>
              <Text style={styles.sectionTitle}>Your Challenge Progress</Text>
              <View style={styles.progressHeader}>
                <Text style={styles.progressLabel}>
                  {part.totalDistanceKm.toFixed(2)} km covered · {part.qualifyingRunsCount} qualifying runs
                </Text>
                <Text style={styles.progressPct}>{part.progressPercentage}%</Text>
              </View>
              <View style={styles.progressTrack}>
                <View
                  style={[
                    styles.progressFill,
                    {
                      width: `${Math.min(100, Math.max(0, part.progressPercentage))}%`,
                      backgroundColor:
                        part.completionStatus === 'completed'
                          ? colors.neonGreen
                          : part.completionStatus === 'expired'
                            ? colors.pink
                            : colors.neonCyan,
                    },
                  ]}
                />
              </View>

              <View style={styles.statsRow}>
                <View style={styles.statBox}>
                  <Text style={styles.statValue}>{part.totalDistanceKm.toFixed(2)} km</Text>
                  <Text style={styles.statLabel}>Distance</Text>
                </View>
                <View style={styles.statBox}>
                  <Text style={styles.statValue}>
                    {part.qualifyingDaysCount}/{event.targetDays || 1}
                  </Text>
                  <Text style={styles.statLabel}>Active Days</Text>
                </View>
                <View style={styles.statBox}>
                  <Text style={styles.statValue}>{part.rewardAwarded ? `+${part.pointsEarned}` : '0'}</Text>
                  <Text style={styles.statLabel}>Points Earned</Text>
                </View>
              </View>

              {part.completedAt && (
                <Text style={styles.completedAtNote}>
                  Completed on {formatDateTime(part.completedAt)}
                </Text>
              )}
            </GlowingCard>
          )}

          {/* Rules & Schedule Card */}
          <GlowingCard style={styles.sectionCard}>
            <Text style={styles.sectionTitle}>Rules & Schedule</Text>
            <View style={styles.ruleRow}>
              <Ionicons name="checkmark-circle-outline" size={16} color={colors.neonCyan} />
              <Text style={styles.ruleText}>
                {event.qualifyingCondition || `Cover ${event.targetDistanceKm || 5} km`}
              </Text>
            </View>
            <View style={styles.ruleRow}>
              <Ionicons name="navigate-circle-outline" size={16} color={colors.neonCyan} />
              <Text style={styles.ruleText}>
                GPS verification required: manual runs do not count. Minimum run: {event.minActivityDistanceKm || 0.5} km.
              </Text>
            </View>
            <View style={styles.ruleRow}>
              <Ionicons name="layers-outline" size={16} color={colors.purple} />
              <Text style={styles.ruleText}>Type: {getChallengeTypeLabel(event.challengeType)}</Text>
            </View>
            <View style={styles.ruleRow}>
              <Ionicons name="people-outline" size={16} color={colors.gold} />
              <Text style={styles.ruleText}>
                Participants: {event.participantCount ?? 0}
                {event.maxParticipants ? ` / ${event.maxParticipants} max` : ' (Unlimited)'}
              </Text>
            </View>
            <View style={styles.ruleRow}>
              <Ionicons name="calendar-outline" size={16} color={colors.textSecondary} />
              <Text style={styles.ruleText}>
                Window: {formatDateTime(event.startDate)} → {formatDateTime(event.endDate)}
              </Text>
            </View>
            <View style={styles.ruleRow}>
              <Ionicons name="timer-outline" size={16} color={colors.textSecondary} />
              <Text style={styles.ruleText}>
                Registration: {formatDateTime(event.registrationStartDate)} → {formatDateTime(event.registrationEndDate)}
              </Text>
            </View>
          </GlowingCard>

          {/* Actions */}
          <View style={styles.footerActions}>
            {!part && event.registrationOpen && !isCompleted && !isCancelled && (
              <TouchableOpacity
                style={styles.primaryBtn}
                onPress={handleJoin}
                disabled={submitting}
              >
                {submitting ? (
                  <ActivityIndicator size="small" color="#050708" />
                ) : (
                  <Text style={styles.primaryBtnText}>Join Challenge</Text>
                )}
              </TouchableOpacity>
            )}

            {part && isLive && part.completionStatus !== 'completed' && (
              <TouchableOpacity
                style={styles.primaryBtn}
                onPress={() => navigation.navigate('RunningMap')}
              >
                <Ionicons name="play" size={16} color="#050708" />
                <Text style={styles.primaryBtnText}>Start GPS Run</Text>
              </TouchableOpacity>
            )}

            <TouchableOpacity
              style={styles.secondaryBtn}
              onPress={() =>
                navigation.navigate('EventLeaderboard', {
                  eventId: event._id,
                  eventTitle: event.title,
                })
              }
            >
              <Ionicons name="podium-outline" size={16} color={colors.neonGreen} />
              <Text style={styles.secondaryBtnText}>View Event Leaderboard</Text>
            </TouchableOpacity>

            {part && !isCompleted && !isCancelled && part.completionStatus !== 'completed' && (
              <TouchableOpacity
                style={styles.leaveBtn}
                onPress={() => setLeaveModalVisible(true)}
                disabled={submitting}
              >
                <Text style={styles.leaveBtnText}>Leave Challenge</Text>
              </TouchableOpacity>
            )}
          </View>
        </ScrollView>
      )}

      <ConfirmDialogModal
        visible={leaveModalVisible}
        title="Leave Challenge?"
        message="You will lose tracked progress for this event if you withdraw before completion."
        cancelLabel="Stay"
        confirmLabel="Leave"
        destructive
        onCancel={() => setLeaveModalVisible(false)}
        onConfirm={handleConfirmLeave}
      />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.background,
  },
  navBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.surfaceBorder,
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  navTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  center: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  errorText: {
    color: colors.textSecondary,
    fontSize: 14,
  },
  content: {
    padding: spacing.md,
    paddingBottom: 36,
    gap: 14,
  },
  heroCard: {
    padding: 16,
  },
  bannerImage: {
    width: '100%',
    height: 160,
    borderRadius: 14,
    marginBottom: 14,
    backgroundColor: colors.backgroundElevated,
  },
  badgesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 10,
  },
  badge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 10,
  },
  liveBadge: {
    backgroundColor: 'rgba(95, 242, 24, 0.14)',
  },
  cancelledBadge: {
    backgroundColor: 'rgba(255, 84, 126, 0.16)',
  },
  defaultBadge: {
    backgroundColor: colors.surfaceElevated,
  },
  errorWrap: {
    padding: spacing.md,
  },
  errorCard: {
    padding: 26,
    alignItems: 'center',
    gap: 8,
  },
  errorTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.textPrimary,
    marginTop: 4,
  },
  retryBtn: {
    marginTop: 8,
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 999,
    backgroundColor: colors.neonGreen,
  },
  retryBtnText: {
    fontSize: 13.5,
    fontWeight: '900',
    color: '#050708',
  },
  badgeText: {
    fontSize: 11,
    fontWeight: '900',
    color: colors.textPrimary,
  },
  categoryBadge: {
    backgroundColor: 'rgba(167, 107, 255, 0.16)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 10,
  },
  categoryBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.purple,
  },
  title: {
    fontSize: 21,
    fontWeight: '900',
    color: colors.textPrimary,
    marginBottom: 6,
  },
  description: {
    fontSize: 14,
    lineHeight: 20,
    color: colors.textSecondary,
    marginBottom: 14,
  },
  rewardBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: 'rgba(255, 212, 71, 0.1)',
    borderWidth: 1,
    borderColor: 'rgba(255, 212, 71, 0.35)',
    borderRadius: 14,
    padding: 12,
  },
  rewardTitle: {
    fontSize: 14.5,
    fontWeight: '900',
    color: colors.gold,
  },
  rewardSub: {
    fontSize: 11.5,
    color: colors.textSecondary,
  },
  countdownPill: {
    fontSize: 11.5,
    fontWeight: '800',
    color: colors.neonCyan,
  },
  sectionCard: {
    padding: 16,
    gap: 10,
  },
  sectionTitle: {
    fontSize: 15.5,
    fontWeight: '900',
    color: colors.textPrimary,
    marginBottom: 2,
  },
  progressHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  progressLabel: {
    fontSize: 12.5,
    color: colors.textSecondary,
    fontWeight: '700',
  },
  progressPct: {
    fontSize: 14,
    fontWeight: '900',
    color: colors.neonCyan,
  },
  progressTrack: {
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.surfaceBorder,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 5,
  },
  statsRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 4,
  },
  statBox: {
    flex: 1,
    backgroundColor: colors.backgroundElevated,
    borderRadius: 12,
    padding: 10,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
  },
  statValue: {
    fontSize: 15,
    fontWeight: '900',
    color: colors.textPrimary,
  },
  statLabel: {
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 2,
  },
  completedAtNote: {
    fontSize: 12,
    fontWeight: '700',
    color: '#22C55E',
  },
  ruleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  ruleText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
    color: colors.textSecondary,
  },
  footerActions: {
    gap: 10,
    marginTop: 4,
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.neonGreen,
    borderRadius: 999,
    paddingVertical: 14,
  },
  primaryBtnText: {
    fontSize: 15,
    fontWeight: '900',
    color: '#050708',
  },
  secondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    borderRadius: 14,
    paddingVertical: 13,
  },
  secondaryBtnText: {
    fontSize: 14,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  leaveBtn: {
    alignItems: 'center',
    paddingVertical: 12,
    borderRadius: 14,
    backgroundColor: 'rgba(255, 84, 126, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(255, 84, 126, 0.4)',
  },
  leaveBtnText: {
    fontSize: 13.5,
    fontWeight: '800',
    color: colors.pink,
  },
});
