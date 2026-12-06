import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
  useWindowDimensions,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { colors, shadows } from '../../theme/colors';
import { useAuth } from '../../context/AuthContext';
import { eventsApi, EventRecord, EventStandingResponse } from '../../services/api';
import { GlowingCard } from '../../components/GlowingCard';

export const EventsScreen: React.FC = () => {
  const { user, token } = useAuth();
  const { width: windowWidth } = useWindowDimensions();
  const isDesktop = windowWidth >= 768;

  const [events, setEvents] = useState<EventRecord[]>([]);
  const [standing, setStanding] = useState<EventStandingResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [registeringId, setRegisteringId] = useState<string | null>(null);

  const loadEventData = useCallback(async () => {
    setError('');
    try {
      const eventsData = await eventsApi.getEvents();
      const validEvents = Array.isArray(eventsData) ? eventsData : [];
      setEvents(validEvents);

      const hasSurpriseEvent = validEvents.some((e) => e.type === 'surprise_gifts');
      if (hasSurpriseEvent) {
        const standingData = await eventsApi
          .getSurpriseGiftsStanding(token || undefined)
          .catch(() => null);
        setStanding(standingData);
      } else {
        setStanding(null);
      }
    } catch (err: any) {
      console.warn('[EventsScreen] Failed to load event data:', err);
      setError(err?.message || 'Unable to load events. Please check your connection.');
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [token]);

  useEffect(() => {
    setIsLoading(true);
    loadEventData();
  }, [loadEventData]);

  const onRefresh = () => {
    setIsRefreshing(true);
    loadEventData();
  };

  const handleRetry = () => {
    setIsLoading(true);
    loadEventData();
  };

  const handleRegister = async (eventId: string) => {
    if (!token) {
      Alert.alert('Sign In Required', 'Please sign in to register for official RunWars events.');
      return;
    }
    setRegisteringId(eventId);
    try {
      const res = await eventsApi.registerForEvent(token, eventId);
      Alert.alert('Registration Confirmed!', res.message || 'You are registered for this event.');
      loadEventData();
    } catch (err: any) {
      Alert.alert('Registration Error', err?.message || 'Could not register for event.');
    } finally {
      setRegisteringId(null);
    }
  };

  const formatDateBadge = (isoDate?: string) => {
    if (!isoDate) return { day: '--', month: 'TBD' };
    const parsed = new Date(isoDate);
    if (isNaN(parsed.getTime())) return { day: '--', month: 'TBD' };
    return {
      day: String(parsed.getDate()),
      month: parsed.toLocaleString('en-US', { month: 'short' }).toUpperCase(),
    };
  };

  const formatGenuineCountdown = (targetIso?: string): string | null => {
    if (!targetIso) return null;
    const targetMs = new Date(targetIso).getTime();
    if (isNaN(targetMs)) return null;
    const diffMs = targetMs - Date.now();
    if (diffMs <= 0) return null;
    const days = Math.floor(diffMs / (1000 * 60 * 60 * 24));
    const hours = Math.floor((diffMs % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
    if (days >= 1) return `${days}d ${hours}h left`;
    const mins = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60));
    return `${hours}h ${mins}m left`;
  };

  const currentUserId = user?.id || (user?._id as string | undefined);

  const renderSurpriseGiftsEvent = (event: EventRecord) => {
    const topRunners = standing?.topThree || [];
    const standingText = standing?.userStanding?.gapText;
    const countdownText = formatGenuineCountdown(event.revealDate || event.endDate);

    return (
      <GlowingCard key={event._id} glow="gold" style={styles.surpriseCard}>
        {/* Featured Circular Mystery Gift Emblem (matches reference panel) */}
        <View style={styles.giftOuterRing}>
          <View style={styles.giftInnerCircle}>
            <Ionicons name="gift" size={54} color={colors.pink} />
            <View style={styles.giftRibbonH} />
            <View style={styles.giftRibbonV} />
          </View>
          <View style={styles.questionBadge}>
            <Text style={styles.questionText}>?</Text>
          </View>
        </View>

        <Text style={styles.giftTitle}>{event.title}</Text>
        {(event.subtitle || event.description) ? (
          <Text style={styles.giftSubtitle}>{event.subtitle || event.description}</Text>
        ) : null}

        {event.rewardText ? (
          <View style={styles.rewardTag}>
            <Ionicons name="sparkles" size={12} color={colors.gold} />
            <Text style={styles.rewardTagText}>{event.rewardText}</Text>
          </View>
        ) : null}

        {(event.badgeText || countdownText) ? (
          <View style={styles.revealPill}>
            <Ionicons name="time-outline" size={13} color={colors.neonCyan} />
            <Text style={styles.revealPillText}>
              {event.badgeText || countdownText}
            </Text>
          </View>
        ) : null}

        {/* Rewards Podium Circles (#2 Silver Left, #1 Gold Center, #3 Bronze Right) */}
        {topRunners.length > 0 ? (
          <View style={styles.podiumRow}>
            {topRunners.map((runner) => (
              <View
                key={`${event._id}-rank-${runner.rank}`}
                style={[styles.podiumItem, runner.rank === 1 && styles.podiumItemCenter]}
              >
                <View
                  style={[
                    styles.avatarCircle,
                    runner.rank === 1
                      ? styles.avatarRank1
                      : runner.rank === 2
                        ? styles.avatarRank2
                        : styles.avatarRank3,
                  ]}
                >
                  <Text style={styles.avatarRankText}>{runner.label}</Text>
                </View>
                <Text
                  style={[styles.runnerNameText, runner.rank === 1 && styles.runnerNameTextGold]}
                  numberOfLines={1}
                >
                  {runner.name}
                </Text>
              </View>
            ))}
          </View>
        ) : null}

        {standingText ? <Text style={styles.standingText}>{standingText}</Text> : null}
      </GlowingCard>
    );
  };

  const renderStandardEvent = (event: EventRecord) => {
    const badge = formatDateBadge(event.startDate);
    const countdown = formatGenuineCountdown(event.endDate || event.startDate);
    const isUserRegistered = Boolean(
      currentUserId && event.registeredUserIds?.some((id) => String(id) === String(currentUserId))
    );

    return (
      <GlowingCard key={event._id} glow="cyan" style={styles.eventCard}>
        {/* Circular Sunset Illustration Frame with White Date Badge (matches Reference Panel 3) */}
        <View style={styles.scenicOuterWrap}>
          <View style={styles.dateBadge}>
            <Text style={styles.dateDayText}>{badge.day}</Text>
            <Text style={styles.dateMonthText}>{badge.month}</Text>
          </View>

          <View style={styles.graphicCircle}>
            <View style={styles.sunCircle} />
            <View style={styles.mountainBack} />
            <View style={styles.mountainFront} />
            <View style={styles.groundTrack} />
            <View style={styles.runnerGraphic}>
              <Ionicons name="walk" size={62} color="#070B1B" />
            </View>
            <View style={styles.speedLine1} />
            <View style={styles.speedLine2} />
          </View>
        </View>

        {/* Event Metadata & Action */}
        <View style={styles.eventMetaCol}>
          <View style={styles.metaPillsRow}>
            {event.startDate ? (
              <View style={styles.metaChip}>
                <Ionicons name="calendar-outline" size={12} color={colors.neonCyan} />
                <Text style={styles.metaChipText}>
                  {new Date(event.startDate).toLocaleDateString(undefined, {
                    month: 'short',
                    day: 'numeric',
                  })}
                </Text>
              </View>
            ) : null}

            {countdown ? (
              <View style={styles.metaChip}>
                <Ionicons name="hourglass-outline" size={12} color={colors.purple} />
                <Text style={[styles.metaChipText, { color: '#D8B4FE' }]}>{countdown}</Text>
              </View>
            ) : null}

            {event.rewardText ? (
              <View style={[styles.metaChip, { borderColor: 'rgba(255, 212, 71, 0.45)' }]}>
                <Ionicons name="trophy-outline" size={12} color={colors.gold} />
                <Text style={[styles.metaChipText, { color: colors.gold }]} numberOfLines={1}>
                  {event.rewardText}
                </Text>
              </View>
            ) : null}
          </View>

          <View style={styles.eventInfoRow}>
            <View style={{ flex: 1, paddingRight: 10 }}>
              <Text style={styles.eventTitleText}>{event.title}</Text>
              {(event.subtitle || event.description) ? (
                <Text style={styles.eventSubtitleText} numberOfLines={2}>
                  {event.subtitle || event.description}
                </Text>
              ) : null}
            </View>

            <TouchableOpacity
              style={[styles.registerBtn, isUserRegistered && styles.registeredBtn]}
              onPress={() => handleRegister(event._id)}
              disabled={isUserRegistered || registeringId === event._id}
              activeOpacity={0.8}
            >
              {registeringId === event._id ? (
                <ActivityIndicator size="small" color="#070B1B" />
              ) : (
                <Text
                  style={[styles.registerBtnText, isUserRegistered && styles.registeredBtnText]}
                >
                  {isUserRegistered ? 'Registered' : 'Register'}
                </Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </GlowingCard>
    );
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
      {/* Top Header */}
      <View style={styles.header}>
        <Text style={styles.headerTitle}>ALL EVENTS</Text>
        <Text style={styles.headerSub}>Seasonal Competitions & Rewards</Text>
      </View>

      <ScrollView
        contentContainerStyle={[styles.scrollContent, isDesktop && styles.scrollContentDesktop]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={onRefresh}
            tintColor={colors.neonCyan}
            colors={[colors.neonCyan]}
          />
        }
      >
        {isLoading ? (
          <View style={styles.loadingWrap}>
            <ActivityIndicator size="large" color={colors.neonCyan} />
            <Text style={styles.statusSubtitle}>Loading live events...</Text>
          </View>
        ) : error ? (
          <GlowingCard glow="pink" style={styles.stateCard}>
            <View style={[styles.stateIconCircle, styles.errorIconCircle]}>
              <Ionicons name="cloud-offline-outline" size={32} color={colors.pink} />
            </View>
            <Text style={styles.stateTitle}>Unable to Load Events</Text>
            <Text style={styles.stateSubtitle}>{error}</Text>
            <TouchableOpacity style={styles.actionBtn} onPress={handleRetry} activeOpacity={0.8}>
              <Text style={styles.actionBtnText}>Retry</Text>
            </TouchableOpacity>
          </GlowingCard>
        ) : events.length === 0 ? (
          <GlowingCard glow="cyan" style={styles.stateCard}>
            <View style={styles.stateIconCircle}>
              <Ionicons name="calendar-outline" size={32} color={colors.neonCyan} />
            </View>
            <Text style={styles.stateTitle}>No events available</Text>
            <Text style={styles.stateSubtitle}>
              There are currently no active or upcoming RunWars events. Pull down to refresh or check back soon.
            </Text>
            <TouchableOpacity style={styles.actionBtn} onPress={handleRetry} activeOpacity={0.8}>
              <Text style={styles.actionBtnText}>Refresh</Text>
            </TouchableOpacity>
          </GlowingCard>
        ) : (
          <View style={styles.contentWrap}>
            {events.map((event) =>
              event.type === 'surprise_gifts'
                ? renderSurpriseGiftsEvent(event)
                : renderStandardEvent(event)
            )}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.background,
  },
  header: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 12,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#1A2447',
  },
  headerTitle: {
    fontSize: 22,
    fontWeight: '900',
    color: '#FFFFFF',
    letterSpacing: 1.3,
  },
  headerSub: {
    fontSize: 11.5,
    color: colors.textSecondary,
    fontWeight: '600',
    marginTop: 2,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 34,
  },
  scrollContentDesktop: {
    maxWidth: 640,
    width: '100%',
    alignSelf: 'center',
  },
  loadingWrap: {
    paddingVertical: 64,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusSubtitle: {
    color: colors.textSecondary,
    fontSize: 13,
    marginTop: 12,
  },
  stateCard: {
    paddingVertical: 34,
    paddingHorizontal: 24,
    alignItems: 'center',
    marginTop: 12,
  },
  stateIconCircle: {
    width: 66,
    height: 66,
    borderRadius: 33,
    backgroundColor: colors.backgroundElevated,
    borderWidth: 1.5,
    borderColor: 'rgba(39, 232, 255, 0.4)',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
  },
  errorIconCircle: {
    borderColor: 'rgba(255, 84, 126, 0.45)',
  },
  stateTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#FFFFFF',
    textAlign: 'center',
    marginBottom: 8,
  },
  stateSubtitle: {
    fontSize: 13,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 20,
  },
  actionBtn: {
    backgroundColor: colors.neonCyan,
    paddingVertical: 11,
    paddingHorizontal: 26,
    borderRadius: 14,
    ...shadows.cyanGlow,
  },
  actionBtnText: {
    fontSize: 13,
    fontWeight: '900',
    color: '#070B1B',
  },
  contentWrap: {
    gap: 20,
  },
  surpriseCard: {
    backgroundColor: colors.backgroundElevated,
    borderRadius: 24,
    paddingVertical: 24,
    paddingHorizontal: 20,
    alignItems: 'center',
  },
  giftOuterRing: {
    width: 124,
    height: 124,
    borderRadius: 62,
    borderWidth: 3.5,
    borderColor: colors.gold,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 212, 71, 0.12)',
    position: 'relative',
    marginBottom: 16,
    ...shadows.goldGlow,
  },
  giftInnerCircle: {
    width: 102,
    height: 102,
    borderRadius: 51,
    backgroundColor: '#371B7A',
    justifyContent: 'center',
    alignItems: 'center',
    position: 'relative',
    overflow: 'hidden',
  },
  giftRibbonH: {
    position: 'absolute',
    height: 6,
    width: '100%',
    backgroundColor: colors.gold,
    top: 48,
  },
  giftRibbonV: {
    position: 'absolute',
    width: 6,
    height: '100%',
    backgroundColor: colors.gold,
    left: 48,
  },
  questionBadge: {
    position: 'absolute',
    top: -2,
    right: -2,
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#FFFFFF',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 2,
    borderColor: colors.backgroundElevated,
  },
  questionText: {
    fontSize: 18,
    fontWeight: '900',
    color: '#070B1B',
  },
  giftTitle: {
    fontSize: 23,
    fontWeight: '900',
    color: colors.gold,
    letterSpacing: 0.3,
    marginBottom: 4,
    textAlign: 'center',
  },
  giftSubtitle: {
    fontSize: 13.5,
    fontWeight: '600',
    color: '#E2E8F0',
    marginBottom: 12,
    textAlign: 'center',
  },
  rewardTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginBottom: 10,
  },
  rewardTagText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.gold,
  },
  revealPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.surface,
    paddingVertical: 6,
    paddingHorizontal: 16,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#24315E',
    marginBottom: 20,
  },
  revealPillText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.neonCyan,
  },
  podiumRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'flex-end',
    width: '100%',
    marginBottom: 14,
    gap: 20,
  },
  podiumItem: {
    alignItems: 'center',
    maxWidth: 92,
  },
  podiumItemCenter: {
    marginBottom: 4,
  },
  avatarCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 6,
  },
  avatarRank1: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: colors.gold,
    borderWidth: 2.5,
    borderColor: '#FEF08A',
    ...shadows.goldGlow,
  },
  avatarRank2: {
    backgroundColor: '#E2E8F0',
    borderWidth: 2,
    borderColor: '#FFFFFF',
  },
  avatarRank3: {
    backgroundColor: '#FB923C',
    borderWidth: 2,
    borderColor: '#FDBA74',
  },
  avatarRankText: {
    fontSize: 15,
    fontWeight: '900',
    color: '#070B1B',
  },
  runnerNameText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: colors.textSecondary,
    textAlign: 'center',
  },
  runnerNameTextGold: {
    color: colors.gold,
    fontWeight: '800',
  },
  standingText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: colors.textSecondary,
    marginTop: 4,
    textAlign: 'center',
  },
  eventCard: {
    backgroundColor: colors.backgroundElevated,
    borderRadius: 24,
    padding: 18,
    alignItems: 'center',
  },
  scenicOuterWrap: {
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  dateBadge: {
    position: 'absolute',
    top: 4,
    left: -6,
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: '#FFFFFF',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 10,
    borderWidth: 2,
    borderColor: colors.backgroundElevated,
    ...shadows.md,
  },
  dateDayText: {
    fontSize: 19,
    fontWeight: '900',
    color: '#070B1B',
    lineHeight: 20,
  },
  dateMonthText: {
    fontSize: 9,
    fontWeight: '800',
    color: '#070B1B',
    letterSpacing: 0.5,
  },
  graphicCircle: {
    width: 210,
    height: 210,
    borderRadius: 105,
    backgroundColor: '#FB923C',
    borderWidth: 3.5,
    borderColor: colors.neonCyan,
    position: 'relative',
    overflow: 'hidden',
    justifyContent: 'flex-end',
    ...shadows.cyanGlow,
  },
  sunCircle: {
    position: 'absolute',
    top: 26,
    right: 38,
    width: 82,
    height: 82,
    borderRadius: 41,
    backgroundColor: '#FDE047',
    shadowColor: '#FDE047',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.9,
    shadowRadius: 18,
  },
  mountainBack: {
    position: 'absolute',
    bottom: 42,
    left: -30,
    width: '130%',
    height: 68,
    backgroundColor: '#8B5CF6',
    borderTopLeftRadius: 100,
    borderTopRightRadius: 140,
  },
  mountainFront: {
    position: 'absolute',
    bottom: 32,
    right: -20,
    width: '120%',
    height: 58,
    backgroundColor: '#5B21B6',
    borderTopLeftRadius: 120,
    borderTopRightRadius: 80,
  },
  groundTrack: {
    width: '100%',
    height: 40,
    backgroundColor: '#0E7490',
  },
  runnerGraphic: {
    position: 'absolute',
    bottom: 24,
    left: 66,
    zIndex: 5,
  },
  speedLine1: {
    position: 'absolute',
    bottom: 34,
    left: 36,
    width: 28,
    height: 3,
    backgroundColor: 'rgba(255, 255, 255, 0.72)',
    borderRadius: 2,
  },
  speedLine2: {
    position: 'absolute',
    bottom: 27,
    left: 112,
    width: 40,
    height: 3,
    backgroundColor: 'rgba(255, 255, 255, 0.72)',
    borderRadius: 2,
  },
  eventMetaCol: {
    width: '100%',
  },
  metaPillsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 12,
  },
  metaChip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    gap: 5,
  },
  metaChipText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.neonCyan,
  },
  eventInfoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 2,
  },
  eventTitleText: {
    fontSize: 16.5,
    fontWeight: '900',
    color: '#FFFFFF',
    marginBottom: 3,
  },
  eventSubtitleText: {
    fontSize: 12.5,
    color: colors.textSecondary,
    fontWeight: '500',
    lineHeight: 17,
  },
  registerBtn: {
    backgroundColor: colors.neonCyan,
    paddingVertical: 10,
    paddingHorizontal: 18,
    borderRadius: 14,
    ...shadows.cyanGlow,
  },
  registeredBtn: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    shadowOpacity: 0,
    elevation: 0,
  },
  registerBtnText: {
    fontSize: 13,
    fontWeight: '900',
    color: '#070B1B',
  },
  registeredBtnText: {
    color: colors.textSecondary,
  },
});
