import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Alert,
  Modal,
  RefreshControl,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../../types/navigation';
import { colors, spacing } from '../../theme/colors';
import { GlowingCard } from '../../components/GlowingCard';
import { ConfirmDialogModal } from '../../components/ConfirmDialogModal';
import { useAuth } from '../../context/AuthContext';
import {
  adminApi,
  AdminOverviewStats,
  AdminParticipantRecord,
  AdminUserSummary,
  ChallengeType,
  EventCategory,
  EventLifecycleMode,
  EventRecord,
} from '../../services/api';
import { formatDateTime } from '../../utils/eventFormat';

type Props = NativeStackScreenProps<RootStackParamList, 'AdminDashboard'>;

type AdminTab = 'overview' | 'create' | 'manage' | 'points';

const CATEGORIES: EventCategory[] = [
  'Running Challenge',
  'Daily Fitness Challenge',
  'Weekly Running Challenge',
  'Monthly Distance Challenge',
  'Community Run',
];

const CHALLENGE_TYPES: { key: ChallengeType; label: string }[] = [
  { key: 'DISTANCE_TARGET', label: 'Distance Target' },
  { key: 'DAILY_RUNNING', label: 'Daily Streak' },
  { key: 'WEEKLY_CHALLENGE', label: 'Weekly' },
  { key: 'MONTHLY_CHALLENGE', label: 'Monthly' },
  { key: 'COMMUNITY_TARGET', label: 'Community Goal' },
];

function formatDateInput(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}

function parseDateInput(value: string): Date | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  // Support both "YYYY-MM-DD HH:mm" and ISO timestamps
  const normalized = trimmed.includes('T') ? trimmed : trimmed.replace(' ', 'T');
  const parsed = new Date(normalized);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }
  return parsed;
}

export const AdminDashboardScreen: React.FC<Props> = ({ navigation }) => {
  const { user, token } = useAuth();
  const isAdmin = user?.role === 'admin';

  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [overview, setOverview] = useState<AdminOverviewStats | null>(null);
  const [events, setEvents] = useState<EventRecord[]>([]);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [usersList, setUsersList] = useState<AdminUserSummary[]>([]);
  const [ledger, setLedger] = useState<any[]>([]);
  const [userSearch, setUserSearch] = useState('');

  // Create / Edit Event Form State
  const [editingEventId, setEditingEventId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [bannerUrl, setBannerUrl] = useState('');
  const [category, setCategory] = useState<EventCategory>('Running Challenge');
  const [challengeType, setChallengeType] = useState<ChallengeType>('DISTANCE_TARGET');
  const [targetDistanceKm, setTargetDistanceKm] = useState('10');
  const [minActivityDistanceKm, setMinActivityDistanceKm] = useState('0.5');
  const [targetDays, setTargetDays] = useState('1');
  const [rewardPoints, setRewardPoints] = useState('250');
  const [maxParticipants, setMaxParticipants] = useState('');
  const [visibility, setVisibility] = useState<'public' | 'private'>('public');
  const [lifecycleMode, setLifecycleMode] = useState<EventLifecycleMode>('published');
  const [startStr, setStartStr] = useState(() => formatDateInput(new Date()));
  const [endStr, setEndStr] = useState(() =>
    formatDateInput(new Date(Date.now() + 7 * 24 * 60 * 60 * 1000))
  );
  const [regStartStr, setRegStartStr] = useState(() => formatDateInput(new Date()));
  const [regEndStr, setRegEndStr] = useState(() =>
    formatDateInput(new Date(Date.now() + 7 * 24 * 60 * 60 * 1000))
  );
  const [submittingEvent, setSubmittingEvent] = useState(false);
  const [previewVisible, setPreviewVisible] = useState(false);

  // Modals
  const [deleteTargetEvent, setDeleteTargetEvent] = useState<EventRecord | null>(null);
  const [participantsModalEvent, setParticipantsModalEvent] = useState<EventRecord | null>(null);
  const [participantsList, setParticipantsList] = useState<AdminParticipantRecord[]>([]);
  const [participantsLoading, setParticipantsLoading] = useState(false);

  const [adjustUser, setAdjustUser] = useState<AdminUserSummary | null>(null);
  const [adjustPointsVal, setAdjustPointsVal] = useState('');
  const [adjustReason, setAdjustReason] = useState('');
  const [adjustSubmitting, setAdjustSubmitting] = useState(false);
  const [usersSearching, setUsersSearching] = useState(false);

  const userSearchRef = useRef(userSearch);
  userSearchRef.current = userSearch;
  const searchMountedRef = useRef(false);

  const searchUsersOnly = useCallback(
    async (query: string) => {
      if (!token || !isAdmin) return;
      setUsersSearching(true);
      try {
        const users = await adminApi.getUsers(token, query);
        setUsersList(users);
      } catch (err: any) {
        Alert.alert('Search Failed', err?.message || 'Unable to search users.');
      } finally {
        setUsersSearching(false);
      }
    },
    [token, isAdmin]
  );

  const loadDashboard = useCallback(async () => {
    if (!token || !isAdmin) {
      setLoading(false);
      return;
    }
    try {
      const [ovRes, evRes, usrRes, ledgerRes] = await Promise.allSettled([
        adminApi.getOverview(token),
        adminApi.getEvents(token, 'all'),
        adminApi.getUsers(token, userSearchRef.current),
        adminApi.getPointsLedger(token, 50),
      ]);

      if (ovRes.status === 'fulfilled') setOverview(ovRes.value);
      if (evRes.status === 'fulfilled') setEvents(evRes.value);
      if (usrRes.status === 'fulfilled') setUsersList(usrRes.value);
      if (ledgerRes.status === 'fulfilled') setLedger(ledgerRes.value);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [token, isAdmin]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  // Debounce user search so typing only triggers adminApi.getUsers after 350ms
  useEffect(() => {
    if (!searchMountedRef.current) {
      searchMountedRef.current = true;
      return;
    }
    const timer = setTimeout(() => {
      searchUsersOnly(userSearch);
    }, 350);
    return () => clearTimeout(timer);
  }, [userSearch, searchUsersOnly]);

  const applySchedulePreset = (startOffsetHours: number, durationHours: number) => {
    const now = new Date();
    const start = new Date(now.getTime() + startOffsetHours * 3600_000);
    const end = new Date(start.getTime() + durationHours * 3600_000);
    setStartStr(formatDateInput(start));
    setEndStr(formatDateInput(end));
    setRegStartStr(formatDateInput(now));
    setRegEndStr(formatDateInput(end));
  };

  const resetForm = () => {
    setEditingEventId(null);
    setTitle('');
    setDescription('');
    setBannerUrl('');
    setCategory('Running Challenge');
    setChallengeType('DISTANCE_TARGET');
    setTargetDistanceKm('10');
    setMinActivityDistanceKm('0.5');
    setTargetDays('1');
    setRewardPoints('250');
    setMaxParticipants('');
    setVisibility('public');
    setLifecycleMode('published');
    applySchedulePreset(0, 7 * 24);
  };

  const startEditingEvent = (ev: EventRecord) => {
    setEditingEventId(ev._id);
    setTitle(ev.title);
    setDescription(ev.description);
    setBannerUrl(ev.bannerUrl || '');
    setCategory((ev.category as EventCategory) || 'Running Challenge');
    setChallengeType((ev.challengeType as ChallengeType) || 'DISTANCE_TARGET');
    setTargetDistanceKm(String(ev.targetDistanceKm ?? 10));
    setMinActivityDistanceKm(String(ev.minActivityDistanceKm ?? 0.5));
    setTargetDays(String(ev.targetDays ?? 1));
    setRewardPoints(String(ev.rewardPoints ?? 100));
    setMaxParticipants(ev.maxParticipants ? String(ev.maxParticipants) : '');
    setVisibility(ev.visibility || 'public');
    setLifecycleMode(ev.lifecycleMode || 'published');
    setStartStr(formatDateInput(new Date(ev.startDate)));
    setEndStr(formatDateInput(new Date(ev.endDate)));
    setRegStartStr(
      formatDateInput(new Date(ev.registrationStartDate || ev.startDate))
    );
    setRegEndStr(formatDateInput(new Date(ev.registrationEndDate || ev.endDate)));
    setActiveTab('create');
  };

  const handleSaveEvent = async () => {
    if (!token) return;
    const startDate = parseDateInput(startStr);
    const endDate = parseDateInput(endStr);
    const regStart = parseDateInput(regStartStr);
    const regEnd = parseDateInput(regEndStr);

    if (!title.trim() || !description.trim()) {
      Alert.alert('Validation Error', 'Title and description are required.');
      return;
    }
    if (!startDate || !endDate || !regStart || !regEnd) {
      Alert.alert(
        'Invalid Dates',
        'Use format YYYY-MM-DD HH:mm (e.g. 2026-12-10 18:00).'
      );
      return;
    }

    const payload = {
      title: title.trim(),
      description: description.trim(),
      bannerUrl: bannerUrl.trim() || undefined,
      category,
      challengeType,
      targetDistanceKm: Number(targetDistanceKm) || 5,
      minActivityDistanceKm: Number(minActivityDistanceKm) || 0.5,
      targetDays: Math.max(1, Math.round(Number(targetDays) || 1)),
      rewardPoints: Math.max(0, Math.round(Number(rewardPoints) || 0)),
      maxParticipants: maxParticipants.trim() ? Number(maxParticipants) : null,
      visibility,
      lifecycleMode,
      startDate: startDate.toISOString(),
      endDate: endDate.toISOString(),
      registrationStartDate: regStart.toISOString(),
      registrationEndDate: regEnd.toISOString(),
    };

    setSubmittingEvent(true);
    try {
      if (editingEventId) {
        await adminApi.updateEvent(token, editingEventId, payload);
        Alert.alert('Event Updated', `"${payload.title}" has been updated.`);
      } else {
        await adminApi.createEvent(token, payload);
        Alert.alert(
          lifecycleMode === 'draft' ? 'Draft Saved' : 'Event Published',
          `"${payload.title}" was created successfully.`
        );
      }
      resetForm();
      setPreviewVisible(false);
      setActiveTab('manage');
      await loadDashboard();
    } catch (err: any) {
      Alert.alert('Save Failed', err?.message || 'Unable to save event.');
    } finally {
      setSubmittingEvent(false);
    }
  };

  const handleLifecycleAction = async (
    action: 'publish' | 'start' | 'end' | 'cancel',
    ev: EventRecord
  ) => {
    if (!token) return;
    try {
      if (action === 'publish') await adminApi.publishEvent(token, ev._id);
      if (action === 'start') await adminApi.startEvent(token, ev._id);
      if (action === 'end') await adminApi.endEvent(token, ev._id);
      if (action === 'cancel') await adminApi.cancelEvent(token, ev._id);
      await loadDashboard();
    } catch (err: any) {
      Alert.alert('Action Failed', err?.message || 'Unable to update event state.');
    }
  };

  const handleConfirmDeleteEvent = async () => {
    if (!token || !deleteTargetEvent) return;
    const ev = deleteTargetEvent;
    setDeleteTargetEvent(null);
    try {
      await adminApi.deleteEvent(token, ev._id);
      Alert.alert('Deleted', `"${ev.title}" was deleted.`);
      await loadDashboard();
    } catch (err: any) {
      Alert.alert('Delete Blocked', err?.message || 'Could not delete event.');
    }
  };

  const openParticipantsModal = async (ev: EventRecord) => {
    if (!token) return;
    setParticipantsModalEvent(ev);
    setParticipantsLoading(true);
    try {
      const res = await adminApi.getParticipants(token, ev._id);
      setParticipantsList(res.participants);
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Failed to load participants.');
    } finally {
      setParticipantsLoading(false);
    }
  };

  const handleAdjustPoints = async () => {
    if (!token || !adjustUser) return;
    const rawDelta = adjustPointsVal.trim();
    if (!/^[+-]?\d+$/.test(rawDelta)) {
      Alert.alert(
        'Invalid Amount',
        'Enter a valid whole number (e.g. 100 or -50, without decimals or letters).'
      );
      return;
    }
    const pts = parseInt(rawDelta, 10);
    if (!Number.isFinite(pts) || pts === 0) {
      Alert.alert('Invalid Amount', 'Enter a non-zero positive or negative integer.');
      return;
    }
    if (pts < 0 && adjustUser.pointsBalance + pts < 0) {
      Alert.alert(
        'Negative Balance Not Allowed',
        `${adjustUser.fullName} currently has ${adjustUser.pointsBalance} pts. Deduction cannot make balance negative.`
      );
      return;
    }
    if (adjustReason.trim().length < 3) {
      Alert.alert('Reason Required', 'Provide an audit reason (min 3 characters).');
      return;
    }

    setAdjustSubmitting(true);
    try {
      const res = await adminApi.adjustPoints(token, {
        userId: adjustUser.id,
        points: pts,
        reason: adjustReason.trim(),
      });
      Alert.alert(
        'Points Adjusted',
        `${adjustUser.fullName}'s balance is now ${res.balance} points.`
      );
      setAdjustUser(null);
      setAdjustPointsVal('');
      setAdjustReason('');
      await loadDashboard();
    } catch (err: any) {
      Alert.alert('Adjustment Rejected', err?.message || 'Could not adjust points.');
    } finally {
      setAdjustSubmitting(false);
    }
  };

  if (!isAdmin) {
    return (
      <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
        <View style={styles.navBar}>
          <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
            <Ionicons name="arrow-back" size={22} color={colors.textPrimary} />
          </TouchableOpacity>
          <Text style={styles.navTitle}>Admin Access</Text>
          <View style={{ width: 38 }} />
        </View>
        <View style={styles.deniedBox}>
          <Ionicons name="lock-closed" size={44} color={colors.pink} />
          <Text style={styles.deniedTitle}>Administrator Access Required</Text>
          <Text style={styles.deniedSub}>
            This area is restricted strictly to verified RunWars administrators.
          </Text>
        </View>
      </SafeAreaView>
    );
  }

  const filteredEvents =
    statusFilter === 'all'
      ? events
      : events.filter((e) => e.status === statusFilter);

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
      <View style={styles.navBar}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backBtn}>
          <Ionicons name="arrow-back" size={22} color={colors.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.navTitle}>Admin Dashboard</Text>
        <TouchableOpacity
          onPress={() => {
            setRefreshing(true);
            loadDashboard();
          }}
          style={styles.backBtn}
        >
          <Ionicons name="refresh" size={19} color={colors.neonCyan} />
        </TouchableOpacity>
      </View>

      {/* Top Section Tabs */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.tabBar}
        style={styles.tabBarScroll}
      >
        {(
          [
            { key: 'overview', label: 'Overview', icon: 'stats-chart-outline' },
            { key: 'create', label: editingEventId ? 'Edit Event' : 'Create Event', icon: 'add-circle-outline' },
            { key: 'manage', label: `Manage (${events.length})`, icon: 'layers-outline' },
            { key: 'points', label: 'Points & Users', icon: 'star-outline' },
          ] as const
        ).map((tab) => {
          const active = activeTab === tab.key;
          return (
            <TouchableOpacity
              key={tab.key}
              style={[styles.tabBtn, active && styles.tabBtnActive]}
              onPress={() => setActiveTab(tab.key)}
            >
              <Ionicons
                name={tab.icon}
                size={15}
                color={active ? '#070B1B' : colors.textSecondary}
              />
              <Text style={[styles.tabBtnText, active && styles.tabBtnTextActive]}>
                {tab.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={colors.neonCyan} />
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.bodyContent}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                loadDashboard();
              }}
              tintColor={colors.neonCyan}
            />
          }
          showsVerticalScrollIndicator={false}
        >
          {activeTab === 'overview' && (
            <View style={styles.sectionStack}>
              <View style={styles.kpiGrid}>
                {[
                  { label: 'Live Events', val: overview?.live ?? 0, color: '#22C55E' },
                  { label: 'Upcoming', val: overview?.upcoming ?? 0, color: colors.electricBlue },
                  { label: 'Completed', val: overview?.completed ?? 0, color: colors.textSecondary },
                  { label: 'Drafts', val: overview?.draft ?? 0, color: colors.gold },
                  { label: 'Total Runners', val: overview?.totalUsers ?? 0, color: colors.neonCyan },
                  { label: 'Joined Entries', val: overview?.totalRegistrations ?? 0, color: colors.purple },
                  { label: 'Completed Goals', val: overview?.totalCompletedChallenges ?? 0, color: '#22C55E' },
                  { label: 'Points Issued', val: overview?.totalPointsDistributed ?? 0, color: colors.gold },
                ].map((kpi) => (
                  <GlowingCard key={kpi.label} style={styles.kpiCard}>
                    <Text style={[styles.kpiVal, { color: kpi.color }]}>{kpi.val}</Text>
                    <Text style={styles.kpiLabel}>{kpi.label}</Text>
                  </GlowingCard>
                ))}
              </View>

              <TouchableOpacity
                style={styles.quickCreateBtn}
                onPress={() => {
                  resetForm();
                  setActiveTab('create');
                }}
              >
                <Ionicons name="add-circle" size={18} color="#070B1B" />
                <Text style={styles.quickCreateText}>Create New Event / Challenge</Text>
              </TouchableOpacity>
            </View>
          )}

          {activeTab === 'create' && (
            <GlowingCard style={styles.formCard}>
              <View style={styles.formHeaderRow}>
                <Text style={styles.formTitle}>
                  {editingEventId ? 'Edit Event' : 'Create Challenge / Event'}
                </Text>
                {editingEventId && (
                  <TouchableOpacity onPress={resetForm}>
                    <Text style={styles.cancelEditText}>Cancel Edit</Text>
                  </TouchableOpacity>
                )}
              </View>

              <Text style={styles.fieldLabel}>Title *</Text>
              <TextInput
                style={styles.input}
                value={title}
                onChangeText={setTitle}
                placeholder="e.g. Weekend 10K Conquest"
                placeholderTextColor={colors.textMuted}
              />

              <Text style={styles.fieldLabel}>Description *</Text>
              <TextInput
                style={[styles.input, styles.textArea]}
                value={description}
                onChangeText={setDescription}
                placeholder="Explain rules, challenge goal, and rewards..."
                placeholderTextColor={colors.textMuted}
                multiline
              />

              <Text style={styles.fieldLabel}>Banner Image URL (Optional)</Text>
              <TextInput
                style={styles.input}
                value={bannerUrl}
                onChangeText={setBannerUrl}
                placeholder="https://..."
                placeholderTextColor={colors.textMuted}
                autoCapitalize="none"
              />

              <Text style={styles.fieldLabel}>Event Category</Text>
              <View style={styles.chipWrap}>
                {CATEGORIES.map((cat) => (
                  <TouchableOpacity
                    key={cat}
                    style={[styles.chip, category === cat && styles.chipActive]}
                    onPress={() => setCategory(cat)}
                  >
                    <Text style={[styles.chipText, category === cat && styles.chipTextActive]}>
                      {cat}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <Text style={styles.fieldLabel}>Challenge Type</Text>
              <View style={styles.chipWrap}>
                {CHALLENGE_TYPES.map((ct) => (
                  <TouchableOpacity
                    key={ct.key}
                    style={[styles.chip, challengeType === ct.key && styles.chipActive]}
                    onPress={() => setChallengeType(ct.key)}
                  >
                    <Text
                      style={[
                        styles.chipText,
                        challengeType === ct.key && styles.chipTextActive,
                      ]}
                    >
                      {ct.label}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <View style={styles.twoColRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.fieldLabel}>Target Distance (km)</Text>
                  <TextInput
                    style={styles.input}
                    value={targetDistanceKm}
                    onChangeText={setTargetDistanceKm}
                    keyboardType="decimal-pad"
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.fieldLabel}>Min Run Distance (km)</Text>
                  <TextInput
                    style={styles.input}
                    value={minActivityDistanceKm}
                    onChangeText={setMinActivityDistanceKm}
                    keyboardType="decimal-pad"
                  />
                </View>
              </View>

              <View style={styles.twoColRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.fieldLabel}>Target Days</Text>
                  <TextInput
                    style={styles.input}
                    value={targetDays}
                    onChangeText={setTargetDays}
                    keyboardType="number-pad"
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.fieldLabel}>Reward Points</Text>
                  <TextInput
                    style={styles.input}
                    value={rewardPoints}
                    onChangeText={setRewardPoints}
                    keyboardType="number-pad"
                  />
                </View>
              </View>

              <View style={styles.twoColRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.fieldLabel}>Max Participants (opt)</Text>
                  <TextInput
                    style={styles.input}
                    value={maxParticipants}
                    onChangeText={setMaxParticipants}
                    placeholder="Unlimited"
                    placeholderTextColor={colors.textMuted}
                    keyboardType="number-pad"
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.fieldLabel}>Visibility</Text>
                  <View style={styles.chipWrap}>
                    {(['public', 'private'] as const).map((vis) => (
                      <TouchableOpacity
                        key={vis}
                        style={[styles.chip, visibility === vis && styles.chipActive]}
                        onPress={() => setVisibility(vis)}
                      >
                        <Text
                          style={[
                            styles.chipText,
                            visibility === vis && styles.chipTextActive,
                          ]}
                        >
                          {vis.toUpperCase()}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>
              </View>

              <Text style={styles.fieldLabel}>Quick Schedule Presets</Text>
              <View style={styles.chipWrap}>
                <TouchableOpacity
                  style={styles.presetChip}
                  onPress={() => applySchedulePreset(0, 24)}
                >
                  <Text style={styles.presetText}>Live Now · 24h</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.presetChip}
                  onPress={() => applySchedulePreset(0, 7 * 24)}
                >
                  <Text style={styles.presetText}>Live Now · 7 Days</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.presetChip}
                  onPress={() => applySchedulePreset(24, 7 * 24)}
                >
                  <Text style={styles.presetText}>Starts Tomorrow · 7d</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.presetChip}
                  onPress={() => applySchedulePreset(0, 30 * 24)}
                >
                  <Text style={styles.presetText}>Monthly · 30d</Text>
                </TouchableOpacity>
              </View>

              <View style={styles.twoColRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.fieldLabel}>Start (YYYY-MM-DD HH:mm)</Text>
                  <TextInput style={styles.input} value={startStr} onChangeText={setStartStr} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.fieldLabel}>End (YYYY-MM-DD HH:mm)</Text>
                  <TextInput style={styles.input} value={endStr} onChangeText={setEndStr} />
                </View>
              </View>

              <View style={styles.twoColRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.fieldLabel}>Reg Open</Text>
                  <TextInput
                    style={styles.input}
                    value={regStartStr}
                    onChangeText={setRegStartStr}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.fieldLabel}>Reg Close</Text>
                  <TextInput
                    style={styles.input}
                    value={regEndStr}
                    onChangeText={setRegEndStr}
                  />
                </View>
              </View>

              <Text style={styles.fieldLabel}>Publish Status</Text>
              <View style={styles.chipWrap}>
                {(['published', 'draft'] as const).map((mode) => (
                  <TouchableOpacity
                    key={mode}
                    style={[styles.chip, lifecycleMode === mode && styles.chipActive]}
                    onPress={() => setLifecycleMode(mode)}
                  >
                    <Text
                      style={[
                        styles.chipText,
                        lifecycleMode === mode && styles.chipTextActive,
                      ]}
                    >
                      {mode === 'published' ? 'Publish Immediately' : 'Save as Draft'}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <View style={styles.formActionsRow}>
                <TouchableOpacity
                  style={styles.previewBtn}
                  onPress={() => setPreviewVisible(true)}
                >
                  <Ionicons name="eye-outline" size={16} color={colors.neonCyan} />
                  <Text style={styles.previewBtnText}>Preview</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.submitBtn}
                  onPress={handleSaveEvent}
                  disabled={submittingEvent}
                >
                  {submittingEvent ? (
                    <ActivityIndicator size="small" color="#070B1B" />
                  ) : (
                    <Text style={styles.submitBtnText}>
                      {editingEventId ? 'Save Changes' : 'Confirm & Create'}
                    </Text>
                  )}
                </TouchableOpacity>
              </View>
            </GlowingCard>
          )}

          {activeTab === 'manage' && (
            <View style={styles.sectionStack}>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.filterRow}
              >
                {['all', 'live', 'upcoming', 'draft', 'completed', 'cancelled'].map((f) => (
                  <TouchableOpacity
                    key={f}
                    style={[styles.chip, statusFilter === f && styles.chipActive]}
                    onPress={() => setStatusFilter(f)}
                  >
                    <Text style={[styles.chipText, statusFilter === f && styles.chipTextActive]}>
                      {f.toUpperCase()}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>

              {filteredEvents.map((ev) => (
                <GlowingCard key={ev._id} style={styles.manageCard}>
                  <View style={styles.manageHeader}>
                    <Text style={styles.manageStatus}>{ev.status.toUpperCase()}</Text>
                    <Text style={styles.manageCategory}>{ev.category}</Text>
                    <Text style={styles.managePts}>⭐ {ev.rewardPoints ?? 100} pts</Text>
                  </View>

                  <Text style={styles.manageTitle}>{ev.title}</Text>
                  <Text style={styles.manageMeta}>
                    {ev.participantCount ?? 0} joined · {ev.completedCount ?? 0} completed ·{' '}
                    {formatDateTime(ev.startDate)} → {formatDateTime(ev.endDate)}
                  </Text>

                  <View style={styles.manageActions}>
                    <TouchableOpacity
                      style={styles.miniBtn}
                      onPress={() => startEditingEvent(ev)}
                    >
                      <Text style={styles.miniBtnText}>Edit</Text>
                    </TouchableOpacity>

                    {ev.status === 'draft' && (
                      <TouchableOpacity
                        style={[styles.miniBtn, styles.miniBtnCyan]}
                        onPress={() => handleLifecycleAction('publish', ev)}
                      >
                        <Text style={styles.miniBtnDarkText}>Publish</Text>
                      </TouchableOpacity>
                    )}

                    {(ev.status === 'upcoming' || ev.status === 'draft') && (
                      <TouchableOpacity
                        style={[styles.miniBtn, styles.miniBtnGreen]}
                        onPress={() => handleLifecycleAction('start', ev)}
                      >
                        <Text style={styles.miniBtnDarkText}>Start Now</Text>
                      </TouchableOpacity>
                    )}

                    {ev.status === 'live' && (
                      <TouchableOpacity
                        style={[styles.miniBtn, styles.miniBtnGold]}
                        onPress={() => handleLifecycleAction('end', ev)}
                      >
                        <Text style={styles.miniBtnDarkText}>End Now</Text>
                      </TouchableOpacity>
                    )}

                    {(ev.status === 'live' || ev.status === 'upcoming') && (
                      <TouchableOpacity
                        style={styles.miniBtn}
                        onPress={() => handleLifecycleAction('cancel', ev)}
                      >
                        <Text style={styles.miniBtnText}>Cancel</Text>
                      </TouchableOpacity>
                    )}

                    <TouchableOpacity
                      style={styles.miniBtn}
                      onPress={() => openParticipantsModal(ev)}
                    >
                      <Text style={styles.miniBtnText}>Participants</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={styles.miniBtn}
                      onPress={() =>
                        navigation.navigate('EventLeaderboard', {
                          eventId: ev._id,
                          eventTitle: ev.title,
                        })
                      }
                    >
                      <Text style={styles.miniBtnText}>Leaderboard</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={[styles.miniBtn, styles.miniBtnDanger]}
                      onPress={() => setDeleteTargetEvent(ev)}
                    >
                      <Text style={[styles.miniBtnText, { color: colors.pink }]}>Delete</Text>
                    </TouchableOpacity>
                  </View>
                </GlowingCard>
              ))}
            </View>
          )}

          {activeTab === 'points' && (
            <View style={styles.sectionStack}>
              <View style={styles.searchRow}>
                <TextInput
                  style={[styles.input, { flex: 1, marginBottom: 0 }]}
                  value={userSearch}
                  onChangeText={setUserSearch}
                  placeholder="Search runners by name, username, email..."
                  placeholderTextColor={colors.textMuted}
                  returnKeyType="search"
                  onSubmitEditing={() => searchUsersOnly(userSearch)}
                />
                <TouchableOpacity
                  style={styles.searchBtn}
                  onPress={() => searchUsersOnly(userSearch)}
                  disabled={usersSearching}
                >
                  {usersSearching ? (
                    <ActivityIndicator size="small" color="#070B1B" />
                  ) : (
                    <Ionicons name="search" size={18} color="#070B1B" />
                  )}
                </TouchableOpacity>
              </View>

              <Text style={styles.subHeader}>Users & Points Balances (Tap to Adjust)</Text>
              {usersList.map((u) => (
                <TouchableOpacity
                  key={u.id}
                  onPress={() => {
                    setAdjustUser(u);
                    setAdjustPointsVal('');
                    setAdjustReason('');
                  }}
                >
                  <GlowingCard style={styles.userRowCard}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.userTitle}>
                        {u.fullName} {u.role === 'admin' ? '(Admin)' : ''}
                      </Text>
                      <Text style={styles.userSub}>
                        @{u.username} · {u.email}
                      </Text>
                      <Text style={styles.userStats}>
                        🔥 {u.currentStreak}d (Best {u.longestStreak}d) · Earned {u.totalEarned} pts
                      </Text>
                    </View>
                    <View style={styles.userPointsBadge}>
                      <Text style={styles.userPointsVal}>⭐ {u.pointsBalance}</Text>
                      <Text style={styles.adjustLink}>Adjust</Text>
                    </View>
                  </GlowingCard>
                </TouchableOpacity>
              ))}

              <Text style={[styles.subHeader, { marginTop: 10 }]}>
                Recent Points Transactions Ledger
              </Text>
              {ledger.map((tx) => (
                <GlowingCard key={tx.id} style={styles.ledgerRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.ledgerTitle}>
                      {tx.user?.fullName || 'Runner'} · {tx.description}
                    </Text>
                    <Text style={styles.ledgerMeta}>
                      {tx.transactionType} · Balance after: {tx.balanceAfter} pts ·{' '}
                      {formatDateTime(tx.createdAt)}
                    </Text>
                  </View>
                  <Text
                    style={[
                      styles.ledgerPts,
                      { color: tx.points >= 0 ? '#22C55E' : colors.pink },
                    ]}
                  >
                    {tx.points >= 0 ? `+${tx.points}` : tx.points}
                  </Text>
                </GlowingCard>
              ))}
            </View>
          )}
        </ScrollView>
      )}

      {/* Preview Event Modal */}
      <Modal visible={previewVisible} transparent animationType="fade">
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={styles.modalBackdrop}
        >
          <ScrollView
            contentContainerStyle={styles.modalScrollContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <GlowingCard glow="cyan" style={styles.modalCard}>
              <Text style={styles.modalTitle}>Event Preview</Text>
              <Text style={styles.previewBadge}>{category} · {challengeType}</Text>
              <Text style={styles.previewEventTitle}>{title || 'Untitled Event'}</Text>
              <Text style={styles.previewDesc}>{description || 'No description entered yet.'}</Text>
              <Text style={styles.previewDetail}>
                Goal: {targetDistanceKm} km ({targetDays} days, min {minActivityDistanceKm} km/run)
              </Text>
              <Text style={styles.previewDetail}>Reward: ⭐ +{rewardPoints} Points</Text>
              <Text style={styles.previewDetail}>
                Window: {startStr} → {endStr}
              </Text>
              <View style={styles.modalBtns}>
                <TouchableOpacity
                  style={styles.modalCancelBtn}
                  onPress={() => setPreviewVisible(false)}
                >
                  <Text style={styles.modalCancelText}>Back to Edit</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.modalConfirmBtn} onPress={handleSaveEvent}>
                  <Text style={styles.modalConfirmText}>Confirm & Save</Text>
                </TouchableOpacity>
              </View>
            </GlowingCard>
          </ScrollView>
        </KeyboardAvoidingView>
      </Modal>

      {/* Participants Modal */}
      <Modal visible={Boolean(participantsModalEvent)} transparent animationType="slide">
        <View style={styles.modalBackdrop}>
          <GlowingCard style={[styles.modalCard, { maxHeight: '80%' }]}>
            <View style={styles.formHeaderRow}>
              <Text style={styles.modalTitle}>
                Participants · {participantsModalEvent?.title}
              </Text>
              <TouchableOpacity onPress={() => setParticipantsModalEvent(null)}>
                <Ionicons name="close" size={22} color={colors.textPrimary} />
              </TouchableOpacity>
            </View>
            {participantsLoading ? (
              <ActivityIndicator size="large" color={colors.neonCyan} />
            ) : participantsList.length === 0 ? (
              <Text style={styles.emptyModalText}>No runners have joined yet.</Text>
            ) : (
              <ScrollView style={{ marginTop: 8 }}>
                {participantsList.map((p) => (
                  <View key={p.id} style={styles.partRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.partName}>
                        {p.fullName} (@{p.username})
                      </Text>
                      <Text style={styles.partMeta}>
                        {p.totalDistanceKm.toFixed(2)} km · {p.qualifyingRunsCount} runs ·{' '}
                        {p.progressPercentage}% ({p.completionStatus})
                      </Text>
                    </View>
                    {p.rewardAwarded && (
                      <Text style={{ color: colors.gold, fontWeight: '800', fontSize: 12 }}>
                        Paid
                      </Text>
                    )}
                  </View>
                ))}
              </ScrollView>
            )}
          </GlowingCard>
        </View>
      </Modal>

      {/* Adjust Points Modal */}
      <Modal visible={Boolean(adjustUser)} transparent animationType="fade">
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={styles.modalBackdrop}
        >
          <ScrollView
            contentContainerStyle={styles.modalScrollContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <GlowingCard glow="purple" style={styles.modalCard}>
              <Text style={styles.modalTitle}>Adjust Points</Text>
              <Text style={styles.modalSub}>
                {adjustUser?.fullName} (@{adjustUser?.username}) · Current Balance:{' '}
                {adjustUser?.pointsBalance} pts
              </Text>

              <Text style={styles.fieldLabel}>Quick Delta Presets</Text>
              <View style={styles.chipWrap}>
                {['+50', '+100', '+250', '-50', '-100'].map((preset) => (
                  <TouchableOpacity
                    key={preset}
                    style={[
                      styles.presetChip,
                      adjustPointsVal.trim() === preset && styles.chipActive,
                    ]}
                    onPress={() => setAdjustPointsVal(preset)}
                  >
                    <Text
                      style={[
                        styles.presetText,
                        adjustPointsVal.trim() === preset && styles.chipTextActive,
                      ]}
                    >
                      {preset}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <Text style={styles.fieldLabel}>Points Delta (+bonus or -deduction)</Text>
              <TextInput
                style={styles.input}
                value={adjustPointsVal}
                onChangeText={setAdjustPointsVal}
                placeholder="e.g. 100 or -50"
                placeholderTextColor={colors.textMuted}
                keyboardType={Platform.OS === 'ios' ? 'numbers-and-punctuation' : 'default'}
              />

              <Text style={styles.fieldLabel}>Audit Reason *</Text>
              <TextInput
                style={styles.input}
                value={adjustReason}
                onChangeText={setAdjustReason}
                placeholder="Required audit explanation..."
                placeholderTextColor={colors.textMuted}
              />

              <View style={styles.modalBtns}>
                <TouchableOpacity
                  style={styles.modalCancelBtn}
                  onPress={() => setAdjustUser(null)}
                >
                  <Text style={styles.modalCancelText}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.modalConfirmBtn}
                  onPress={handleAdjustPoints}
                  disabled={adjustSubmitting}
                >
                  {adjustSubmitting ? (
                    <ActivityIndicator size="small" color="#070B1B" />
                  ) : (
                    <Text style={styles.modalConfirmText}>Apply Adjustment</Text>
                  )}
                </TouchableOpacity>
              </View>
            </GlowingCard>
          </ScrollView>
        </KeyboardAvoidingView>
      </Modal>

      <ConfirmDialogModal
        visible={Boolean(deleteTargetEvent)}
        title="Delete Event?"
        message={`Permanently delete "${deleteTargetEvent?.title}"? Events with finalized rewards are protected from deletion.`}
        cancelLabel="Cancel"
        confirmLabel="Delete"
        destructive
        onCancel={() => setDeleteTargetEvent(null)}
        onConfirm={handleConfirmDeleteEvent}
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
    fontWeight: '900',
    color: colors.textPrimary,
  },
  deniedBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 28,
    gap: 10,
  },
  deniedTitle: {
    fontSize: 18,
    fontWeight: '900',
    color: colors.textPrimary,
  },
  deniedSub: {
    fontSize: 13.5,
    color: colors.textSecondary,
    textAlign: 'center',
  },
  tabBarScroll: {
    maxHeight: 54,
    borderBottomWidth: 1,
    borderBottomColor: colors.surfaceBorder,
  },
  tabBar: {
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
    gap: 8,
    alignItems: 'center',
  },
  tabBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: 16,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
  },
  tabBtnActive: {
    backgroundColor: colors.neonCyan,
    borderColor: colors.neonCyan,
  },
  tabBtnText: {
    fontSize: 12.5,
    fontWeight: '800',
    color: colors.textSecondary,
  },
  tabBtnTextActive: {
    color: '#070B1B',
  },
  center: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  bodyContent: {
    padding: spacing.md,
    paddingBottom: 42,
  },
  sectionStack: {
    gap: 12,
  },
  kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  kpiCard: {
    width: '48%',
    padding: 14,
    alignItems: 'center',
  },
  kpiVal: {
    fontSize: 22,
    fontWeight: '900',
  },
  kpiLabel: {
    fontSize: 11.5,
    fontWeight: '700',
    color: colors.textSecondary,
    marginTop: 4,
  },
  quickCreateBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.neonCyan,
    borderRadius: 14,
    paddingVertical: 14,
    marginTop: 4,
  },
  quickCreateText: {
    fontSize: 14.5,
    fontWeight: '900',
    color: '#070B1B',
  },
  formCard: {
    padding: 16,
  },
  formHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  formTitle: {
    fontSize: 16.5,
    fontWeight: '900',
    color: colors.textPrimary,
  },
  cancelEditText: {
    fontSize: 12.5,
    fontWeight: '800',
    color: colors.pink,
  },
  fieldLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textSecondary,
    marginBottom: 5,
    marginTop: 4,
  },
  input: {
    backgroundColor: colors.backgroundElevated,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    color: colors.textPrimary,
    fontSize: 13.5,
    marginBottom: 10,
  },
  textArea: {
    minHeight: 74,
    textAlignVertical: 'top',
  },
  twoColRow: {
    flexDirection: 'row',
    gap: 10,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
    marginBottom: 10,
  },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 12,
    backgroundColor: colors.backgroundElevated,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
  },
  chipActive: {
    backgroundColor: colors.neonCyan,
    borderColor: colors.neonCyan,
  },
  chipText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  chipTextActive: {
    color: '#070B1B',
    fontWeight: '900',
  },
  presetChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: 'rgba(167, 107, 255, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(167, 107, 255, 0.45)',
  },
  presetText: {
    fontSize: 11,
    fontWeight: '800',
    color: colors.purple,
  },
  formActionsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 8,
  },
  previewBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 16,
    paddingVertical: 13,
    borderRadius: 12,
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
  },
  previewBtnText: {
    fontSize: 13.5,
    fontWeight: '800',
    color: colors.neonCyan,
  },
  submitBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 13,
    borderRadius: 12,
    backgroundColor: colors.neonCyan,
  },
  submitBtnText: {
    fontSize: 14,
    fontWeight: '900',
    color: '#070B1B',
  },
  filterRow: {
    flexDirection: 'row',
    gap: 8,
    paddingVertical: 4,
  },
  manageCard: {
    padding: 14,
  },
  manageHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 6,
  },
  manageStatus: {
    fontSize: 10.5,
    fontWeight: '900',
    color: colors.neonCyan,
    backgroundColor: 'rgba(39, 232, 255, 0.14)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  manageCategory: {
    fontSize: 11,
    color: colors.purple,
    fontWeight: '700',
  },
  managePts: {
    fontSize: 11.5,
    fontWeight: '800',
    color: colors.gold,
    marginLeft: 'auto',
  },
  manageTitle: {
    fontSize: 16,
    fontWeight: '900',
    color: colors.textPrimary,
  },
  manageMeta: {
    fontSize: 11.5,
    color: colors.textSecondary,
    marginTop: 3,
    marginBottom: 10,
  },
  manageActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  miniBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 9,
    backgroundColor: colors.backgroundElevated,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
  },
  miniBtnCyan: {
    backgroundColor: colors.neonCyan,
    borderColor: colors.neonCyan,
  },
  miniBtnGreen: {
    backgroundColor: '#22C55E',
    borderColor: '#22C55E',
  },
  miniBtnGold: {
    backgroundColor: colors.gold,
    borderColor: colors.gold,
  },
  miniBtnDanger: {
    borderColor: 'rgba(255, 84, 126, 0.45)',
    backgroundColor: 'rgba(255, 84, 126, 0.12)',
  },
  miniBtnText: {
    fontSize: 11.5,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  miniBtnDarkText: {
    fontSize: 11.5,
    fontWeight: '900',
    color: '#070B1B',
  },
  searchRow: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
  },
  searchBtn: {
    width: 42,
    height: 40,
    borderRadius: 10,
    backgroundColor: colors.neonCyan,
    alignItems: 'center',
    justifyContent: 'center',
  },
  subHeader: {
    fontSize: 14,
    fontWeight: '900',
    color: colors.textPrimary,
    marginTop: 4,
  },
  userRowCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    gap: 10,
  },
  userTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  userSub: {
    fontSize: 11.5,
    color: colors.textSecondary,
    marginTop: 1,
  },
  userStats: {
    fontSize: 11.5,
    color: colors.neonCyan,
    marginTop: 3,
  },
  userPointsBadge: {
    alignItems: 'flex-end',
  },
  userPointsVal: {
    fontSize: 14,
    fontWeight: '900',
    color: colors.gold,
  },
  adjustLink: {
    fontSize: 11,
    fontWeight: '800',
    color: colors.neonCyan,
    marginTop: 2,
  },
  ledgerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    gap: 10,
  },
  ledgerTitle: {
    fontSize: 12.5,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  ledgerMeta: {
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 2,
  },
  ledgerPts: {
    fontSize: 14,
    fontWeight: '900',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(3, 6, 16, 0.78)',
    justifyContent: 'center',
    padding: 18,
  },
  modalScrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
  },
  modalCard: {
    padding: 18,
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: '900',
    color: colors.textPrimary,
    marginBottom: 6,
  },
  modalSub: {
    fontSize: 12.5,
    color: colors.textSecondary,
    marginBottom: 12,
  },
  previewBadge: {
    fontSize: 11,
    fontWeight: '800',
    color: colors.purple,
    marginBottom: 6,
  },
  previewEventTitle: {
    fontSize: 18,
    fontWeight: '900',
    color: colors.textPrimary,
    marginBottom: 6,
  },
  previewDesc: {
    fontSize: 13,
    color: colors.textSecondary,
    marginBottom: 10,
  },
  previewDetail: {
    fontSize: 12.5,
    fontWeight: '700',
    color: colors.textPrimary,
    marginBottom: 4,
  },
  modalBtns: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 14,
  },
  modalCancelBtn: {
    flex: 1,
    paddingVertical: 11,
    borderRadius: 11,
    backgroundColor: colors.surfaceElevated,
    alignItems: 'center',
  },
  modalCancelText: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  modalConfirmBtn: {
    flex: 1,
    paddingVertical: 11,
    borderRadius: 11,
    backgroundColor: colors.neonCyan,
    alignItems: 'center',
  },
  modalConfirmText: {
    fontSize: 13,
    fontWeight: '900',
    color: '#070B1B',
  },
  emptyModalText: {
    color: colors.textSecondary,
    fontSize: 13,
    paddingVertical: 16,
  },
  partRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.surfaceBorder,
  },
  partName: {
    fontSize: 13.5,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  partMeta: {
    fontSize: 11.5,
    color: colors.textSecondary,
    marginTop: 2,
  },
});
