import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
  Alert,
  Image,
  Modal,
  TextInput,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { BottomTabScreenProps } from '@react-navigation/bottom-tabs';
import { CompositeScreenProps, useFocusEffect } from '@react-navigation/native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { MainTabParamList, RootStackParamList } from '../../types/navigation';
import { colors, spacing } from '../../theme/colors';
import { Header } from '../../components/Header';
import { GlowingCard } from '../../components/GlowingCard';
import { TopGamificationBar } from '../../components/TopGamificationBar';
import { useAuth } from '../../context/AuthContext';
import { useRunning } from '../../context/RunningContext';
import { useGamificationSummary } from '../../hooks/useGamificationSummary';
import { eventsApi, EventRecord } from '../../services/api';
import {
  IndiaDateFilter,
  IndiaFitnessEvent,
  fetchIndiaEventsCatalog,
  filterAndGroupIndiaEvents,
  formatVerifiedDate,
  getSelectedIndiaCity,
  isIndiaEventsCacheStale,
  listSavedIndiaEventIds,
  readCachedIndiaEvents,
  setSelectedIndiaCity,
  toggleSavedIndiaEvent,
} from '../../services/indiaEventsService';
import { openExternalUrl } from '../../utils/externalLink';
import { ExternalEventCard } from '../../components/events/ExternalEventCard';
import {
  formatShortDate,
  formatTimeRemaining,
  getChallengeTypeLabel,
  getParticipantStatusMeta,
} from '../../utils/eventFormat';

const EVENT_HERO_FALLBACK = require('../../../assets/images/event-challenge-hero.jpg');
const SUGGESTED_INDIA_CITIES = [
  'Bengaluru',
  'Chennai',
  'Goa',
  'Hyderabad',
  'Indore',
  'Jaipur',
  'Kolkata',
  'Mumbai',
  'New Delhi',
  'Pune',
];

const DATE_FILTER_OPTIONS: Array<{ key: IndiaDateFilter; label: string }> = [
  { key: 'all', label: 'Any Date' },
  { key: 'next_7_days', label: 'Next 7 Days' },
  { key: 'this_month', label: 'This Month' },
  { key: 'next_3_months', label: 'Next 3 Months' },
];

type Props = CompositeScreenProps<
  BottomTabScreenProps<MainTabParamList, 'EventsTab'>,
  NativeStackScreenProps<RootStackParamList>
>;

type EventsModeKey = 'challenges' | 'india';
type EventTabKey = 'live' | 'upcoming' | 'my' | 'completed';

export const EventsScreen: React.FC<Props> = ({ navigation }) => {
  const { user, token } = useAuth();
  const userId = String(user?.id || user?._id || 'anonymous');
  const { finishTrigger } = useRunning();
  const { width: windowWidth } = useWindowDimensions();
  const isDesktop = windowWidth >= 768;

  const {
    streak,
    points,
    unreadNotifications,
    refresh: refreshGamification,
  } = useGamificationSummary(token, finishTrigger);

  // Top-level mode keeping internal challenges strictly separate from external India events
  const [eventsMode, setEventsMode] = useState<EventsModeKey>('challenges');

  // Existing RunWars Internal Challenges state (unchanged)
  const [activeTab, setActiveTab] = useState<EventTabKey>('live');
  const [events, setEvents] = useState<EventRecord[]>([]);
  const [myEvents, setMyEvents] = useState<EventRecord[]>([]);
  const [completedEvents, setCompletedEvents] = useState<EventRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [joiningId, setJoiningId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Separate External India Fitness Events Discovery state
  const [indiaEvents, setIndiaEvents] = useState<IndiaFitnessEvent[]>([]);
  const [indiaLoading, setIndiaLoading] = useState(false);
  const [indiaRefreshing, setIndiaRefreshing] = useState(false);
  const [indiaError, setIndiaError] = useState<string | null>(null);
  const [indiaOfflineCacheAt, setIndiaOfflineCacheAt] = useState<number | null>(null);
  const [indiaCatalogUpdatedAt, setIndiaCatalogUpdatedAt] = useState<string | null>(null);
  const [indiaLoadedOnce, setIndiaLoadedOnce] = useState(false);
  const [savedIndiaIds, setSavedIndiaIds] = useState<string[]>([]);
  const [userCity, setUserCity] = useState('');
  const [cityModalVisible, setCityModalVisible] = useState(false);
  const [cityDraft, setCityDraft] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [selectedCityFilter, setSelectedCityFilter] = useState('all');
  const [selectedDateFilter, setSelectedDateFilter] = useState<IndiaDateFilter>('all');

  const fetchAll = useCallback(async () => {
    try {
      setErrorMsg(null);
      const calls: Promise<any>[] = [
        eventsApi.getEvents(token),
        eventsApi.getCompletedEvents(token),
        refreshGamification(),
      ];
      if (token) {
        calls.push(eventsApi.getMyEvents(token));
      }

      const [allRes, completedRes, _gamRes, myRes] = await Promise.allSettled(calls);

      if (allRes.status === 'fulfilled') {
        setEvents(allRes.value);
      } else {
        setErrorMsg(allRes.reason?.message || 'Unable to load events.');
      }

      if (completedRes.status === 'fulfilled') {
        setCompletedEvents(completedRes.value);
      }

      if (myRes && myRes.status === 'fulfilled') {
        setMyEvents(myRes.value);
      } else if (!token) {
        setMyEvents([]);
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [token, refreshGamification]);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  const loadSavedAndCity = useCallback(async () => {
    const [saved, storedCity] = await Promise.all([
      listSavedIndiaEventIds(userId),
      getSelectedIndiaCity(userId),
    ]);
    setSavedIndiaIds(saved);
    setUserCity(storedCity);
  }, [userId]);

  const loadIndiaCatalog = useCallback(
    async (forceRefresh = false) => {
      if (forceRefresh) {
        setIndiaRefreshing(true);
      }
      setIndiaError(null);

      // Step 1: Serve valid cached data immediately when available
      const cached = await readCachedIndiaEvents();
      if (cached) {
        setIndiaEvents(cached.payload.events);
        setIndiaCatalogUpdatedAt(cached.payload.updatedAt);
        setIndiaLoadedOnce(true);
      } else if (!forceRefresh) {
        setIndiaLoading(true);
      }

      const shouldFetch = forceRefresh || isIndiaEventsCacheStale(cached);
      if (!shouldFetch) {
        setIndiaOfflineCacheAt(null);
        setIndiaLoading(false);
        setIndiaRefreshing(false);
        return;
      }

      try {
        const fresh = await fetchIndiaEventsCatalog();
        setIndiaEvents(fresh.payload.events);
        setIndiaCatalogUpdatedAt(fresh.payload.updatedAt);
        setIndiaOfflineCacheAt(null);
        setIndiaError(null);
      } catch (err: any) {
        const msg = err?.message || 'Unable to load India events catalog.';
        if (cached) {
          // Keep cached events visible and surface non-blocking offline indicator
          setIndiaOfflineCacheAt(cached.fetchedAt);
          setIndiaError(msg);
        } else {
          setIndiaError(msg);
        }
      } finally {
        setIndiaLoadedOnce(true);
        setIndiaLoading(false);
        setIndiaRefreshing(false);
      }
    },
    []
  );

  useEffect(() => {
    loadSavedAndCity();
  }, [loadSavedAndCity]);

  useEffect(() => {
    if (eventsMode === 'india' && !indiaLoadedOnce) {
      loadIndiaCatalog(false);
    }
  }, [eventsMode, indiaLoadedOnce, loadIndiaCatalog]);

  useFocusEffect(
    useCallback(() => {
      fetchAll();
      loadSavedAndCity();
    }, [fetchAll, loadSavedAndCity])
  );

  useEffect(() => {
    if (finishTrigger > 0) {
      fetchAll();
    }
  }, [finishTrigger, fetchAll]);

  const onRefresh = () => {
    if (eventsMode === 'india') {
      loadIndiaCatalog(true);
      return;
    }
    setRefreshing(true);
    fetchAll();
  };

  const handleToggleSaveIndiaEvent = useCallback(
    async (event: IndiaFitnessEvent) => {
      const next = await toggleSavedIndiaEvent(userId, event.id);
      setSavedIndiaIds(next);
    },
    [userId]
  );

  const handleOpenExternalDetails = useCallback(
    (event: IndiaFitnessEvent) => {
      navigation.navigate('ExternalEventDetail', { event });
    },
    [navigation]
  );

  const handleRegisterExternal = useCallback((event: IndiaFitnessEvent) => {
    openExternalUrl(event.registrationUrl, {
      title: 'Open Official Registration',
      eventName: event.name,
    });
  }, []);

  const handleSaveCity = useCallback(
    async (cityName: string) => {
      const clean = cityName.trim();
      await setSelectedIndiaCity(userId, clean);
      setUserCity(clean);
      setCityDraft('');
      setCityModalVisible(false);
    },
    [userId]
  );

  const clearIndiaFilters = () => {
    setSearchQuery('');
    setSelectedCategory('all');
    setSelectedCityFilter('all');
    setSelectedDateFilter('all');
  };

  const hasActiveIndiaFilters =
    searchQuery.trim().length > 0 ||
    selectedCategory !== 'all' ||
    selectedCityFilter !== 'all' ||
    selectedDateFilter !== 'all';

  const indiaSections = React.useMemo(
    () =>
      filterAndGroupIndiaEvents(
        indiaEvents,
        {
          searchQuery,
          category: selectedCategory,
          city: selectedCityFilter,
          dateFilter: selectedDateFilter,
        },
        savedIndiaIds,
        userCity
      ),
    [indiaEvents, savedIndiaIds, searchQuery, selectedCategory, selectedCityFilter, selectedDateFilter, userCity]
  );

  const cityPickerOptions = React.useMemo(() => {
    const merged = new Set([...indiaSections.availableCities, ...SUGGESTED_INDIA_CITIES]);
    return Array.from(merged).sort((a, b) => a.localeCompare(b));
  }, [indiaSections.availableCities]);

  const handleJoin = async (event: EventRecord) => {
    if (!token) {
      Alert.alert('Sign In Required', 'Please log in to join challenges.');
      return;
    }
    setJoiningId(event._id);
    try {
      const res = await eventsApi.joinEvent(token, event._id);
      Alert.alert('Challenge Joined', res?.message || `Registered for ${event.title}!`);
      await fetchAll();
    } catch (err: any) {
      Alert.alert('Unable to Join', err?.message || 'Could not join event right now.');
    } finally {
      setJoiningId(null);
    }
  };

  const liveList = events.filter((e) => e.status === 'live' || e.status === 'active');
  const upcomingList = events.filter((e) => e.status === 'upcoming');

  const currentList =
    activeTab === 'live'
      ? liveList
      : activeTab === 'upcoming'
        ? upcomingList
        : activeTab === 'my'
          ? myEvents
          : completedEvents;

  const renderEventCard = (item: EventRecord) => {
    const isLive = item.status === 'live' || item.status === 'active';
    const isUpcoming = item.status === 'upcoming';
    const isCompletedEvent = item.status === 'completed';
    const isCancelled = item.status === 'cancelled';
    const joined = Boolean(item.isJoined || item.myParticipation);
    const part = item.myParticipation;
    const partMeta = getParticipantStatusMeta(part?.completionStatus);
    const countdownText = isCancelled
      ? 'Cancelled'
      : isLive
        ? formatTimeRemaining(item.endDate, 'Ends in')
        : isUpcoming
          ? formatTimeRemaining(item.startDate, 'Starts in')
          : `Ended ${formatShortDate(item.endDate)}`;

    return (
      <GlowingCard
        key={item._id}
        glow={isLive ? 'green' : isUpcoming ? 'blue' : 'none'}
        style={styles.card}
      >
        {(isLive || isUpcoming || item.bannerUrl) && (
          <View style={styles.bannerWrap}>
            <Image
              source={item.bannerUrl ? { uri: item.bannerUrl } : EVENT_HERO_FALLBACK}
              style={styles.bannerImage}
              resizeMode="cover"
            />
            <View style={styles.bannerOverlay}>
              <View
                style={[
                  styles.statusBadge,
                  isLive
                    ? styles.badgeLive
                    : isUpcoming
                      ? styles.badgeUpcoming
                      : isCancelled
                        ? styles.badgeCancelled
                        : styles.badgeCompleted,
                ]}
              >
                {isLive && <View style={styles.livePulseDot} />}
                <Text
                  style={[
                    styles.statusBadgeText,
                    isLive
                      ? { color: '#050708' }
                      : isUpcoming
                        ? { color: '#FFFFFF' }
                        : isCancelled
                          ? { color: colors.pink }
                          : { color: colors.textSecondary },
                  ]}
                >
                  {isLive
                    ? 'LIVE'
                    : isUpcoming
                      ? 'UPCOMING'
                      : isCancelled
                        ? 'CANCELLED'
                        : 'COMPLETED'}
                </Text>
              </View>
            </View>
          </View>
        )}

        {/* Badges Row */}
        <View style={styles.badgeRow}>
          {!(isLive || isUpcoming || item.bannerUrl) && (
            <View
              style={[
                styles.statusBadge,
                isCancelled ? styles.badgeCancelled : styles.badgeCompleted,
              ]}
            >
              <Text
                style={[
                  styles.statusBadgeText,
                  isCancelled
                    ? { color: colors.pink }
                    : { color: colors.textSecondary },
                ]}
              >
                {isCancelled ? 'CANCELLED' : 'COMPLETED'}
              </Text>
            </View>
          )}

          <View style={styles.categoryChip}>
            <Text style={styles.categoryChipText} numberOfLines={1}>
              {item.category || 'Running Challenge'}
            </Text>
          </View>

          {joined && (
            <View style={[styles.participantChip, { backgroundColor: partMeta.bg }]}>
              <Text style={[styles.participantChipText, { color: partMeta.color }]}>
                {partMeta.label}
              </Text>
            </View>
          )}
        </View>

        <TouchableOpacity
          activeOpacity={0.85}
          onPress={() => navigation.navigate('EventDetail', { eventId: item._id })}
        >
          <Text style={styles.eventTitle}>{item.title}</Text>
          <Text style={styles.eventDesc} numberOfLines={2}>
            {item.description}
          </Text>
        </TouchableOpacity>

        {/* Key Challenge Metrics */}
        <View style={styles.metricsGrid}>
          <View style={styles.metricPill}>
            <Ionicons name="flag-outline" size={13} color={colors.neonGreen} />
            <Text style={styles.metricText}>
              {item.challengeType === 'DAILY_RUNNING'
                ? `${item.targetDays || 1} Days (${item.minActivityDistanceKm || 0.5} km/day)`
                : `${item.targetDistanceKm || 5} km Goal`}
            </Text>
          </View>

          <View style={styles.metricPillGold}>
            <Text style={styles.starIcon}>⭐</Text>
            <Text style={styles.metricTextGold}>+{item.rewardPoints ?? 100} Points</Text>
          </View>
        </View>

        <View style={styles.metaFooterRow}>
          <View style={styles.metaItem}>
            <Ionicons name="time-outline" size={13} color={colors.textSecondary} />
            <Text style={styles.metaText}>{countdownText}</Text>
          </View>
          <View style={styles.metaItem}>
            <Ionicons name="people-outline" size={13} color={colors.textSecondary} />
            <Text style={styles.metaText}>
              {item.participantCount ?? 0}
              {item.maxParticipants ? `/${item.maxParticipants}` : ''} joined
            </Text>
          </View>
          <Text style={styles.typeTag}>{getChallengeTypeLabel(item.challengeType)}</Text>
        </View>

        {/* Personal Progress Bar when joined */}
        {joined && part && (
          <View style={styles.progressSection}>
            <View style={styles.progressHeader}>
              <Text style={styles.progressLabel}>
                Your Progress: {part.totalDistanceKm.toFixed(2)} km
                {item.challengeType === 'DAILY_RUNNING'
                  ? ` · ${part.qualifyingDaysCount}/${item.targetDays || 1} days`
                  : ` / ${item.targetDistanceKm || 5} km`}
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
          </View>
        )}

        {/* Completed Results Block */}
        {isCompletedEvent && (
          <View style={styles.resultsBox}>
            <View style={styles.resultRow}>
              <Ionicons name="trophy" size={14} color={colors.gold} />
              <Text style={styles.resultText}>
                {item.winner
                  ? `Winner: ${item.winner.fullName} (@${item.winner.username}) · ${item.winner.totalDistanceKm.toFixed(2)} km`
                  : 'No qualifying winner recorded'}
              </Text>
            </View>
            {typeof item.myPosition === 'number' && (
              <Text style={styles.myResultSub}>
                Your Rank: #{item.myPosition}
                {part?.rewardAwarded
                  ? ` · Earned +${part.pointsEarned} pts (${formatShortDate(part.completedAt)})`
                  : part?.completionStatus === 'expired'
                    ? ' · Challenge target not completed'
                    : ''}
              </Text>
            )}
          </View>
        )}

        {/* Action Buttons */}
        <View style={styles.actionRow}>
          {!joined && item.registrationOpen && !isCompletedEvent && !isCancelled && (
            <TouchableOpacity
              style={styles.primaryActionBtn}
              onPress={() => handleJoin(item)}
              disabled={joiningId === item._id}
              activeOpacity={0.85}
            >
              {joiningId === item._id ? (
                <ActivityIndicator size="small" color="#050708" />
              ) : (
                <>
                  <Ionicons name="flash" size={15} color="#050708" />
                  <Text style={styles.primaryActionText}>Join Challenge</Text>
                  <Ionicons name="arrow-forward" size={14} color="#050708" />
                </>
              )}
            </TouchableOpacity>
          )}

          <TouchableOpacity
            style={styles.secondaryActionBtn}
            onPress={() => navigation.navigate('EventDetail', { eventId: item._id })}
            activeOpacity={0.8}
          >
            <Text style={styles.secondaryActionText}>
              {joined ? 'View Progress' : 'View Details'}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.leaderboardIconBtn}
            onPress={() =>
              navigation.navigate('EventLeaderboard', {
                eventId: item._id,
                eventTitle: item.title,
              })
            }
            activeOpacity={0.8}
          >
            <Ionicons name="podium-outline" size={16} color={colors.neonGreen} />
            <Text style={styles.leaderboardBtnText}>Leaderboard</Text>
          </TouchableOpacity>
        </View>
      </GlowingCard>
    );
  };

  const renderIndiaSkeleton = () => (
    <View style={styles.listStack}>
      {[0, 1].map((idx) => (
        <View key={idx} style={styles.skeletonCard}>
          <View style={styles.skeletonMedia} />
          <View style={[styles.skeletonLine, { width: '40%' }]} />
          <View style={[styles.skeletonLine, { width: '82%', height: 18 }]} />
          <View style={[styles.skeletonLine, { width: '60%' }]} />
          <View style={styles.skeletonBtnRow}>
            <View style={styles.skeletonBtn} />
            <View style={styles.skeletonBtn} />
          </View>
        </View>
      ))}
    </View>
  );

  const renderIndiaSectionCarousel = (title: string, icon: keyof typeof Ionicons.glyphMap, list: IndiaFitnessEvent[]) => {
    if (list.length === 0) return null;
    return (
      <View style={styles.indiaSectionWrap}>
        <View style={styles.indiaSectionHeader}>
          <View style={styles.indiaSectionTitleRow}>
            <Ionicons name={icon} size={17} color={colors.neonGreen} />
            <Text style={styles.indiaSectionTitle}>{title}</Text>
          </View>
          <Text style={styles.indiaSectionCount}>{list.length}</Text>
        </View>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.carouselRow}
        >
          {list.map((ev) => (
            <ExternalEventCard
              key={`${title}-${ev.id}`}
              event={ev}
              compact
              isSaved={savedIndiaIds.includes(ev.id)}
              onPressDetails={handleOpenExternalDetails}
              onPressRegister={handleRegisterExternal}
              onToggleSave={handleToggleSaveIndiaEvent}
            />
          ))}
        </ScrollView>
      </View>
    );
  };

  const renderIndiaEventsView = () => (
    <View>
      {/* Search Bar */}
      <View style={styles.searchWrap}>
        <Ionicons name="search-outline" size={18} color={colors.textMuted} />
        <TextInput
          style={styles.searchInput}
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder="Search races, cities, organizers..."
          placeholderTextColor={colors.textMuted}
          returnKeyType="search"
        />
        {searchQuery.length > 0 && (
          <TouchableOpacity onPress={() => setSearchQuery('')} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
            <Ionicons name="close-circle" size={18} color={colors.textMuted} />
          </TouchableOpacity>
        )}
      </View>

      {/* Manual City Selector Row (Zero automatic location permission prompt) */}
      <View style={styles.cityRow}>
        <TouchableOpacity
          style={styles.citySelectorBtn}
          onPress={() => {
            setCityDraft(userCity);
            setCityModalVisible(true);
          }}
          activeOpacity={0.82}
        >
          <Ionicons name="location-outline" size={15} color={colors.neonGreen} />
          <Text style={styles.citySelectorText} numberOfLines={1}>
            {userCity ? `Near: ${userCity}` : 'Select your city'}
          </Text>
          <Ionicons name="chevron-down" size={14} color={colors.textSecondary} />
        </TouchableOpacity>

        {hasActiveIndiaFilters && (
          <TouchableOpacity style={styles.clearFiltersBtn} onPress={clearIndiaFilters}>
            <Ionicons name="refresh-outline" size={14} color={colors.pink} />
            <Text style={styles.clearFiltersText}>Clear filters</Text>
          </TouchableOpacity>
        )}
      </View>

      {/* Date Filter Chips */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.filterChipsRow}
      >
        {DATE_FILTER_OPTIONS.map((opt) => {
          const active = selectedDateFilter === opt.key;
          return (
            <TouchableOpacity
              key={opt.key}
              style={[styles.filterChip, active && styles.filterChipActive]}
              onPress={() => setSelectedDateFilter(opt.key)}
            >
              <Text style={[styles.filterChipText, active && styles.filterChipTextActive]}>
                {opt.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {/* Category Filter Chips (Dynamic from verified catalog) */}
      {indiaSections.availableCategories.length > 0 && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterChipsRow}
        >
          <TouchableOpacity
            style={[styles.filterChip, selectedCategory === 'all' && styles.filterChipActive]}
            onPress={() => setSelectedCategory('all')}
          >
            <Text
              style={[
                styles.filterChipText,
                selectedCategory === 'all' && styles.filterChipTextActive,
              ]}
            >
              All Categories
            </Text>
          </TouchableOpacity>
          {indiaSections.availableCategories.map((cat) => {
            const active = selectedCategory === cat;
            return (
              <TouchableOpacity
                key={cat}
                style={[styles.filterChip, active && styles.filterChipActive]}
                onPress={() => setSelectedCategory(cat)}
              >
                <Text style={[styles.filterChipText, active && styles.filterChipTextActive]}>
                  {cat}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      )}

      {/* City Filter Chips (Dynamic from verified catalog) */}
      {indiaSections.availableCities.length > 0 && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterChipsRow}
        >
          <TouchableOpacity
            style={[styles.filterChip, selectedCityFilter === 'all' && styles.filterChipActive]}
            onPress={() => setSelectedCityFilter('all')}
          >
            <Text
              style={[
                styles.filterChipText,
                selectedCityFilter === 'all' && styles.filterChipTextActive,
              ]}
            >
              All Cities
            </Text>
          </TouchableOpacity>
          {indiaSections.availableCities.map((city) => {
            const active = selectedCityFilter === city;
            return (
              <TouchableOpacity
                key={city}
                style={[styles.filterChip, active && styles.filterChipActive]}
                onPress={() => setSelectedCityFilter(city)}
              >
                <Text style={[styles.filterChipText, active && styles.filterChipTextActive]}>
                  {city}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      )}

      {/* Offline / Stale Cache Indicator */}
      {indiaOfflineCacheAt !== null && (
        <View style={styles.offlineBanner}>
          <Ionicons name="cloud-offline-outline" size={16} color={colors.gold} />
          <Text style={styles.offlineBannerText}>
            Offline — showing cached events from{' '}
            {formatVerifiedDate(new Date(indiaOfflineCacheAt).toISOString())}
          </Text>
          <TouchableOpacity onPress={() => loadIndiaCatalog(true)}>
            <Text style={styles.offlineRetryText}>Retry</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Freshness Disclaimer */}
      {indiaCatalogUpdatedAt && indiaEvents.length > 0 && (
        <Text style={styles.catalogMetaText}>
          Catalog updated {formatVerifiedDate(indiaCatalogUpdatedAt)} · External events — confirm slots & fees on organizer site.
        </Text>
      )}

      {/* Main Content States */}
      {indiaLoading && !indiaLoadedOnce ? (
        renderIndiaSkeleton()
      ) : indiaError && indiaEvents.length === 0 ? (
        <GlowingCard style={styles.emptyCard}>
          <Ionicons name="cloud-offline-outline" size={32} color={colors.pink} />
          <Text style={styles.emptyTitle}>Unable to Load India Events</Text>
          <Text style={styles.emptySub}>{indiaError}</Text>
          <TouchableOpacity style={styles.retryBtn} onPress={() => loadIndiaCatalog(true)}>
            <Text style={styles.retryBtnText}>Retry</Text>
          </TouchableOpacity>
        </GlowingCard>
      ) : indiaSections.activeEventsCount === 0 ? (
        <GlowingCard style={styles.emptyCard}>
          <Ionicons name="calendar-outline" size={34} color={colors.neonGreen} />
          <Text style={styles.emptyTitle}>No Upcoming India Events Yet</Text>
          <Text style={styles.emptySub}>
            Verified fitness events published to the RunWars-India-Events catalog will appear here automatically without an app update.
          </Text>
          <TouchableOpacity style={styles.retryBtn} onPress={() => loadIndiaCatalog(true)}>
            <Text style={styles.retryBtnText}>Refresh Catalog</Text>
          </TouchableOpacity>
        </GlowingCard>
      ) : hasActiveIndiaFilters ? (
        indiaSections.allFiltered.length === 0 ? (
          <GlowingCard style={styles.emptyCard}>
            <Ionicons name="search-outline" size={32} color={colors.neonGreen} />
            <Text style={styles.emptyTitle}>No Matching Events</Text>
            <Text style={styles.emptySub}>
              Try adjusting your search query, city, category, or date range.
            </Text>
            <TouchableOpacity style={styles.retryBtn} onPress={clearIndiaFilters}>
              <Text style={styles.retryBtnText}>Clear Filters</Text>
            </TouchableOpacity>
          </GlowingCard>
        ) : (
          <View style={styles.listStack}>
            <Text style={styles.filteredCountText}>
              Showing {indiaSections.allFiltered.length}{' '}
              {indiaSections.allFiltered.length === 1 ? 'event' : 'events'}
            </Text>
            {indiaSections.allFiltered.map((ev) => (
              <ExternalEventCard
                key={ev.id}
                event={ev}
                isSaved={savedIndiaIds.includes(ev.id)}
                onPressDetails={handleOpenExternalDetails}
                onPressRegister={handleRegisterExternal}
                onToggleSave={handleToggleSaveIndiaEvent}
              />
            ))}
          </View>
        )
      ) : (
        <View>
          {renderIndiaSectionCarousel('Featured Events', 'sparkles-outline', indiaSections.featured)}
          {renderIndiaSectionCarousel(
            userCity ? `Near You (${userCity})` : 'Near You',
            'location-outline',
            indiaSections.nearYou
          )}
          {renderIndiaSectionCarousel('Trending in India', 'flame-outline', indiaSections.trending)}
          {renderIndiaSectionCarousel('Upcoming Marathons', 'footsteps-outline', indiaSections.marathons)}
          {renderIndiaSectionCarousel('Cycling & Triathlon', 'bicycle-outline', indiaSections.cyclingTriathlon)}
          {renderIndiaSectionCarousel('Fitness Competitions', 'barbell-outline', indiaSections.competitions)}
          {renderIndiaSectionCarousel('Virtual Challenges', 'globe-outline', indiaSections.virtual)}
          {renderIndiaSectionCarousel('Saved / My Events', 'bookmark-outline', indiaSections.saved)}

          {/* Fallback list if verified events exist in catalog without matching curated bucket */}
          {indiaSections.featured.length === 0 &&
            indiaSections.nearYou.length === 0 &&
            indiaSections.trending.length === 0 &&
            indiaSections.marathons.length === 0 &&
            indiaSections.cyclingTriathlon.length === 0 &&
            indiaSections.competitions.length === 0 &&
            indiaSections.virtual.length === 0 &&
            indiaSections.saved.length === 0 && (
              <View style={styles.listStack}>
                {indiaSections.allFiltered.map((ev) => (
                  <ExternalEventCard
                    key={ev.id}
                    event={ev}
                    isSaved={savedIndiaIds.includes(ev.id)}
                    onPressDetails={handleOpenExternalDetails}
                    onPressRegister={handleRegisterExternal}
                    onToggleSave={handleToggleSaveIndiaEvent}
                  />
                ))}
              </View>
            )}
        </View>
      )}
    </View>
  );

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
      <ScrollView
        contentContainerStyle={[styles.scrollContent, isDesktop && styles.desktopContainer]}
        refreshControl={
          <RefreshControl
            refreshing={eventsMode === 'india' ? indiaRefreshing : refreshing}
            onRefresh={onRefresh}
            tintColor={colors.neonGreen}
            colors={[colors.neonGreen]}
          />
        }
        showsVerticalScrollIndicator={false}
      >
        <Header
          title={eventsMode === 'india' ? 'India Fitness Events' : 'Live Events & Challenges'}
          subtitle={
            eventsMode === 'india'
              ? 'Discover verified marathons, rides & competitions across India'
              : 'Compete with GPS runs, track progress, and earn points'
          }
        />

        <TopGamificationBar
          currentStreak={streak?.currentStreak ?? 0}
          ranToday={streak?.ranToday}
          pointsBalance={points?.balance ?? 0}
          unreadCount={unreadNotifications}
          onPressStreak={() => navigation.navigate('StreakDetails')}
          onPressPoints={() => navigation.navigate('PointsHistory')}
          onPressNotifications={() => navigation.navigate('Notifications')}
        />

        {/* Top-Level Segmented Switch: RunWars Challenges | India Events */}
        <View style={styles.modeSwitchTrack}>
          <TouchableOpacity
            style={[
              styles.modeSwitchBtn,
              eventsMode === 'challenges' && styles.modeSwitchBtnActive,
            ]}
            onPress={() => setEventsMode('challenges')}
            activeOpacity={0.85}
          >
            <Text
              style={[
                styles.modeSwitchText,
                eventsMode === 'challenges' && styles.modeSwitchTextActive,
              ]}
              numberOfLines={1}
            >
              RunWars Challenges
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[
              styles.modeSwitchBtn,
              eventsMode === 'india' && styles.modeSwitchBtnActive,
            ]}
            onPress={() => setEventsMode('india')}
            activeOpacity={0.85}
          >
            <Text
              style={[
                styles.modeSwitchText,
                eventsMode === 'india' && styles.modeSwitchTextActive,
              ]}
              numberOfLines={1}
            >
              India Events
            </Text>
          </TouchableOpacity>
        </View>

        {eventsMode === 'india' ? (
          renderIndiaEventsView()
        ) : (
          <>
            {/* Sub-navigation Tabs (Existing 4 RunWars Challenge tabs unchanged) */}
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.tabsRow}
            >
              {(
                [
                  { key: 'live', label: `Live (${liveList.length})` },
                  { key: 'upcoming', label: `Upcoming (${upcomingList.length})` },
                  { key: 'my', label: `My Challenges (${myEvents.length})` },
                  { key: 'completed', label: `Completed (${completedEvents.length})` },
                ] as const
              ).map((tab) => {
                const active = activeTab === tab.key;
                return (
                  <TouchableOpacity
                    key={tab.key}
                    style={[styles.tabPill, active && styles.tabPillActive]}
                    onPress={() => setActiveTab(tab.key)}
                    activeOpacity={0.8}
                  >
                    <Text style={[styles.tabText, active && styles.tabTextActive]}>
                      {tab.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            {loading ? (
              <View style={styles.centerBox}>
                <ActivityIndicator size="large" color={colors.neonGreen} />
                <Text style={styles.loadingText}>Loading live events...</Text>
              </View>
            ) : errorMsg ? (
              <GlowingCard style={styles.emptyCard}>
                <Ionicons name="cloud-offline-outline" size={32} color={colors.pink} />
                <Text style={styles.emptyTitle}>Connection Issue</Text>
                <Text style={styles.emptySub}>{errorMsg}</Text>
                <TouchableOpacity style={styles.retryBtn} onPress={fetchAll}>
                  <Text style={styles.retryBtnText}>Retry</Text>
                </TouchableOpacity>
              </GlowingCard>
            ) : currentList.length === 0 ? (
              <GlowingCard style={styles.emptyCard}>
                <Ionicons
                  name={
                    activeTab === 'live'
                      ? 'flame-outline'
                      : activeTab === 'upcoming'
                        ? 'calendar-outline'
                        : activeTab === 'my'
                          ? 'ribbon-outline'
                          : 'trophy-outline'
                  }
                  size={34}
                  color={colors.neonGreen}
                />
                <Text style={styles.emptyTitle}>
                  {activeTab === 'live'
                    ? 'No Live Events Right Now'
                    : activeTab === 'upcoming'
                      ? 'No Upcoming Events Scheduled'
                      : activeTab === 'my'
                        ? 'No Challenges Joined Yet'
                        : 'No Completed Events Yet'}
                </Text>
                <Text style={styles.emptySub}>
                  {activeTab === 'my'
                    ? 'Join a live or upcoming challenge to start tracking GPS runs toward rewards.'
                    : 'New community challenges published by RunWars admins will appear here automatically.'}
                </Text>
              </GlowingCard>
            ) : (
              <View style={styles.listStack}>{currentList.map(renderEventCard)}</View>
            )}
          </>
        )}
      </ScrollView>

      {/* Manual City Selection Modal (No automatic GPS prompt) */}
      <Modal
        visible={cityModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setCityModalVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.cityModalSheet}>
            <View style={styles.modalHeaderRow}>
              <Text style={styles.modalTitle}>Select Your City</Text>
              <TouchableOpacity onPress={() => setCityModalVisible(false)}>
                <Ionicons name="close" size={22} color="#FFFFFF" />
              </TouchableOpacity>
            </View>
            <Text style={styles.modalSub}>
              Personalize the "Near You" section manually without sharing GPS location.
            </Text>

            <View style={styles.cityInputRow}>
              <TextInput
                style={styles.cityInput}
                value={cityDraft}
                onChangeText={setCityDraft}
                placeholder="Type a city name (e.g. Indore)"
                placeholderTextColor={colors.textMuted}
              />
              <TouchableOpacity
                style={styles.citySaveBtn}
                onPress={() => handleSaveCity(cityDraft)}
              >
                <Text style={styles.citySaveBtnText}>Save</Text>
              </TouchableOpacity>
            </View>

            <ScrollView style={{ maxHeight: 260 }} showsVerticalScrollIndicator={false}>
              <View style={styles.cityGrid}>
                {cityPickerOptions.map((c) => {
                  const selected = userCity.toLowerCase() === c.toLowerCase();
                  return (
                    <TouchableOpacity
                      key={c}
                      style={[styles.cityOptionChip, selected && styles.cityOptionChipActive]}
                      onPress={() => handleSaveCity(c)}
                    >
                      <Text
                        style={[
                          styles.cityOptionText,
                          selected && styles.cityOptionTextActive,
                        ]}
                      >
                        {c}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </ScrollView>

            {userCity ? (
              <TouchableOpacity
                style={styles.clearCityBtn}
                onPress={() => handleSaveCity('')}
              >
                <Text style={styles.clearCityText}>Clear Selected City</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.background,
  },
  scrollContent: {
    paddingHorizontal: spacing.md,
    paddingBottom: 36,
  },
  desktopContainer: {
    maxWidth: 760,
    alignSelf: 'center',
    width: '100%',
  },
  tabsRow: {
    flexDirection: 'row',
    gap: 8,
    paddingVertical: 4,
    marginBottom: 14,
  },
  tabPill: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
  },
  tabPillActive: {
    backgroundColor: colors.neonGreen,
    borderColor: colors.neonGreen,
  },
  tabText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  tabTextActive: {
    color: '#050708',
    fontWeight: '900',
  },
  listStack: {
    gap: 14,
  },
  card: {
    padding: 16,
    overflow: 'hidden',
  },
  bannerWrap: {
    width: '100%',
    height: 138,
    borderRadius: 14,
    marginBottom: 12,
    overflow: 'hidden',
    backgroundColor: colors.backgroundElevated,
    position: 'relative',
  },
  bannerImage: {
    width: '100%',
    height: '100%',
  },
  bannerOverlay: {
    position: 'absolute',
    top: 10,
    right: 10,
    flexDirection: 'row',
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 10,
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    gap: 5,
  },
  badgeLive: {
    backgroundColor: colors.neonGreen,
    borderWidth: 1,
    borderColor: '#B9FF7D',
  },
  badgeUpcoming: {
    backgroundColor: 'rgba(57, 140, 255, 0.9)',
    borderWidth: 1,
    borderColor: 'rgba(147, 197, 253, 0.5)',
  },
  badgeCompleted: {
    backgroundColor: 'rgba(156, 168, 173, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(156, 168, 173, 0.35)',
  },
  badgeCancelled: {
    backgroundColor: 'rgba(255, 84, 126, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(255, 84, 126, 0.45)',
  },
  livePulseDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#050708',
  },
  statusBadgeText: {
    fontSize: 10.5,
    fontWeight: '900',
    letterSpacing: 0.6,
  },
  categoryChip: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 10,
    backgroundColor: 'rgba(167, 107, 255, 0.16)',
    maxWidth: 170,
  },
  categoryChipText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: colors.purple,
  },
  participantChip: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 10,
  },
  participantChipText: {
    fontSize: 10.5,
    fontWeight: '800',
  },
  eventTitle: {
    fontSize: 18,
    fontWeight: '900',
    color: colors.textPrimary,
    marginBottom: 5,
  },
  eventDesc: {
    fontSize: 13.5,
    color: colors.textSecondary,
    lineHeight: 19,
    marginBottom: 12,
  },
  metricsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 10,
  },
  metricPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(95, 242, 24, 0.1)',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  metricText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  metricPillGold: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(255, 212, 71, 0.14)',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  starIcon: {
    fontSize: 12,
  },
  metricTextGold: {
    fontSize: 12,
    fontWeight: '800',
    color: colors.gold,
  },
  metaFooterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 12,
    marginBottom: 12,
  },
  metaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  metaText: {
    fontSize: 11.5,
    color: colors.textSecondary,
    fontWeight: '600',
  },
  typeTag: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.textMuted,
    marginLeft: 'auto',
  },
  progressSection: {
    backgroundColor: colors.backgroundElevated,
    borderRadius: 12,
    padding: 10,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    marginBottom: 12,
  },
  progressHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  progressLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  progressPct: {
    fontSize: 12,
    fontWeight: '900',
    color: colors.neonGreen,
  },
  progressTrack: {
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.surfaceBorder,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 4,
  },
  resultsBox: {
    backgroundColor: 'rgba(255, 212, 71, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255, 212, 71, 0.28)',
    borderRadius: 12,
    padding: 10,
    marginBottom: 12,
  },
  resultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  resultText: {
    fontSize: 12.5,
    fontWeight: '800',
    color: colors.textPrimary,
    flex: 1,
  },
  myResultSub: {
    fontSize: 11.5,
    color: colors.gold,
    fontWeight: '700',
    marginTop: 4,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  primaryActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.neonGreen,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 999,
  },
  primaryActionText: {
    fontSize: 13,
    fontWeight: '900',
    color: '#050708',
  },
  secondaryActionBtn: {
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 999,
  },
  secondaryActionText: {
    fontSize: 12.5,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  leaderboardIconBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(95, 242, 24, 0.1)',
    borderWidth: 1,
    borderColor: 'rgba(95, 242, 24, 0.34)',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 999,
    marginLeft: 'auto',
  },
  leaderboardBtnText: {
    fontSize: 12,
    fontWeight: '800',
    color: colors.neonGreen,
  },
  centerBox: {
    paddingVertical: 48,
    alignItems: 'center',
    gap: 10,
  },
  loadingText: {
    color: colors.textSecondary,
    fontSize: 13,
  },
  emptyCard: {
    padding: 28,
    alignItems: 'center',
    gap: 8,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.textPrimary,
    marginTop: 6,
  },
  emptySub: {
    fontSize: 13,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 19,
  },
  retryBtn: {
    marginTop: 8,
    paddingHorizontal: 18,
    paddingVertical: 9,
    borderRadius: 999,
    backgroundColor: colors.neonGreen,
  },
  retryBtnText: {
    fontSize: 13,
    fontWeight: '900',
    color: '#050708',
  },
  modeSwitchTrack: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    padding: 4,
    marginBottom: 14,
  },
  modeSwitchBtn: {
    flex: 1,
    paddingVertical: 10,
    paddingHorizontal: 8,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modeSwitchBtnActive: {
    backgroundColor: colors.neonGreen,
  },
  modeSwitchText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  modeSwitchTextActive: {
    color: '#050708',
    fontWeight: '900',
  },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    borderRadius: 14,
    paddingHorizontal: 12,
    height: 44,
    marginBottom: 10,
  },
  searchInput: {
    flex: 1,
    color: '#FFFFFF',
    fontSize: 13.5,
    paddingVertical: 0,
  },
  cityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 8,
  },
  citySelectorBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(95, 242, 24, 0.1)',
    borderWidth: 1,
    borderColor: 'rgba(95, 242, 24, 0.34)',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 7,
    maxWidth: '64%',
  },
  citySelectorText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.neonGreen,
    flexShrink: 1,
  },
  clearFiltersBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: 'rgba(255, 84, 126, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(255, 84, 126, 0.35)',
  },
  clearFiltersText: {
    fontSize: 11.5,
    fontWeight: '800',
    color: colors.pink,
  },
  filterChipsRow: {
    flexDirection: 'row',
    gap: 7,
    paddingVertical: 3,
    marginBottom: 6,
  },
  filterChip: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  filterChipActive: {
    backgroundColor: 'rgba(95, 242, 24, 0.16)',
    borderColor: colors.neonGreen,
  },
  filterChipText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  filterChipTextActive: {
    color: colors.neonGreen,
    fontWeight: '800',
  },
  offlineBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: 'rgba(255, 212, 71, 0.1)',
    borderWidth: 1,
    borderColor: 'rgba(255, 212, 71, 0.35)',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
    marginTop: 6,
    marginBottom: 10,
  },
  offlineBannerText: {
    flex: 1,
    fontSize: 11.5,
    color: '#F5E4A8',
    fontWeight: '600',
  },
  offlineRetryText: {
    fontSize: 12,
    fontWeight: '800',
    color: colors.gold,
  },
  catalogMetaText: {
    fontSize: 11,
    color: colors.textMuted,
    marginTop: 4,
    marginBottom: 12,
  },
  filteredCountText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  indiaSectionWrap: {
    marginBottom: 18,
  },
  indiaSectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 9,
  },
  indiaSectionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  indiaSectionTitle: {
    fontSize: 15,
    fontWeight: '900',
    color: '#FFFFFF',
  },
  indiaSectionCount: {
    fontSize: 11.5,
    fontWeight: '800',
    color: colors.neonGreen,
    backgroundColor: 'rgba(95, 242, 24, 0.12)',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  carouselRow: {
    gap: 12,
    paddingRight: 8,
  },
  skeletonCard: {
    backgroundColor: colors.surface,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    padding: 14,
    gap: 10,
  },
  skeletonMedia: {
    height: 118,
    borderRadius: 14,
    backgroundColor: '#192123',
  },
  skeletonLine: {
    height: 12,
    borderRadius: 6,
    backgroundColor: '#1E272A',
  },
  skeletonBtnRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 4,
  },
  skeletonBtn: {
    flex: 1,
    height: 36,
    borderRadius: 999,
    backgroundColor: '#1E272A',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.72)',
    justifyContent: 'flex-end',
  },
  cityModalSheet: {
    backgroundColor: colors.backgroundElevated,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    borderColor: colors.surfaceBorder,
    padding: 18,
    paddingBottom: 28,
    gap: 12,
  },
  modalHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '900',
    color: '#FFFFFF',
  },
  modalSub: {
    fontSize: 12.5,
    color: colors.textSecondary,
    lineHeight: 18,
  },
  cityInputRow: {
    flexDirection: 'row',
    gap: 8,
  },
  cityInput: {
    flex: 1,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    borderRadius: 12,
    paddingHorizontal: 12,
    height: 42,
    color: '#FFFFFF',
    fontSize: 14,
  },
  citySaveBtn: {
    backgroundColor: colors.neonGreen,
    borderRadius: 12,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  citySaveBtnText: {
    fontSize: 13.5,
    fontWeight: '900',
    color: '#050708',
  },
  cityGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  cityOptionChip: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  cityOptionChipActive: {
    backgroundColor: colors.neonGreen,
    borderColor: colors.neonGreen,
  },
  cityOptionText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#DCE4E6',
  },
  cityOptionTextActive: {
    color: '#050708',
    fontWeight: '900',
  },
  clearCityBtn: {
    alignItems: 'center',
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: 'rgba(255, 84, 126, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(255, 84, 126, 0.35)',
  },
  clearCityText: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.pink,
  },
});
