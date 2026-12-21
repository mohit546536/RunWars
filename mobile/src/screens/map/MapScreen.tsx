import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Alert,
  Modal,
  useWindowDimensions,
  ActivityIndicator,
  Linking,
  Platform,
  AppState,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as Location from 'expo-location';

import { colors, shadows } from '../../theme/colors';
import { Button } from '../../components/Button';
import { useAuth } from '../../context/AuthContext';
import { useRunning, FinishedRunResult } from '../../context/RunningContext';
import {
  territoryApi,
  runnersApi,
  authApi,
  TerritoryRecord,
  NearbyRunner,
} from '../../services/api';
import {
  GPS_CONFIG,
  calculatePace,
  estimateCalories,
  evaluatePermissionPrecision,
  formatDuration,
} from '../../utils/location';
import { RunMapView, RunMapViewRef } from '../../components/map/RunMapView';
import { calculateTerritoryAreaKm2, formatTerritoryArea } from '../../utils/territory';
import { SectorConqueredModal } from '../../components/SectorConqueredModal';
import { ConfirmDialogModal } from '../../components/ConfirmDialogModal';

interface MapScreenProps {
  navigation?: any;
}

export const MapScreen: React.FC<MapScreenProps> = ({ navigation }) => {
  const { user, token, updateUser } = useAuth();
  const { width: windowWidth } = useWindowDimensions();
  const isDesktop = windowWidth >= 768;

  // Shared Running Session State Machine from RunningContext
  const {
    isRunning,
    isPaused,
    elapsedSeconds,
    distanceKm,
    routeCoordinates,
    currentLocation,
    gpsStatus,
    gpsError,
    gpsDiagnostics,
    isSaving,
    startRun,
    pauseRun,
    resumeRun,
    finishRun,
    discardRun,
  } = useRunning();

  // Location Permission & Territory State
  const [permissionStatus, setPermissionStatus] = useState<
    'undetermined' | 'granted' | 'approximate' | 'denied'
  >('undetermined');
  const [showDiagnostics, setShowDiagnostics] = useState(true);
  const [territories, setTerritories] = useState<TerritoryRecord[]>([]);
  const [selectedTerritory, setSelectedTerritory] = useState<TerritoryRecord | null>(null);
  const [nearbyRunners, setNearbyRunners] = useState<NearbyRunner[]>([]);
  const [discoveryEnabled, setDiscoveryEnabled] = useState(
    user?.privacySettings?.discoveryEnabled ?? false
  );

  // Camera & Follow State
  const [isFollowingUser, setIsFollowingUser] = useState(true);

  // Sector Conquered Post-Run Modal State
  const [conqueredModalVisible, setConqueredModalVisible] = useState(false);
  const [conqueredResult, setConqueredResult] = useState<FinishedRunResult | null>(null);
  const [finishModalVisible, setFinishModalVisible] = useState(false);
  const [discardConfirmVisible, setDiscardConfirmVisible] = useState(false);
  const [finishNotice, setFinishNotice] = useState<string | null>(null);

  const mapRef = useRef<RunMapViewRef | null>(null);
  const isFollowingUserRef = useRef(isFollowingUser);
  const lastBroadcastTimeRef = useRef<number>(0);

  useEffect(() => {
    isFollowingUserRef.current = isFollowingUser;
  }, [isFollowingUser]);

  useEffect(() => {
    if (user?.privacySettings?.discoveryEnabled !== undefined) {
      setDiscoveryEnabled(user.privacySettings.discoveryEnabled);
    }
  }, [user?.privacySettings?.discoveryEnabled]);

  /**
   * Check permission status and Android 12+ Precise vs Approximate accuracy
   */
  const refreshPermissionStatus = useCallback(async () => {
    try {
      const permission = await Location.getForegroundPermissionsAsync();
      const precision = evaluatePermissionPrecision(permission);
      if (precision.granted) {
        setPermissionStatus(precision.precise ? 'granted' : 'approximate');
      } else if (permission.status === 'denied') {
        setPermissionStatus('denied');
      } else {
        setPermissionStatus('undetermined');
      }
    } catch (err) {
      console.warn('[MapScreen] Permission check error:', err);
    }
  }, []);

  useEffect(() => {
    refreshPermissionStatus();
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        refreshPermissionStatus();
      }
    });
    return () => {
      sub.remove();
    };
  }, [refreshPermissionStatus]);

  /**
   * Follow user position if camera follow mode is active
   */
  useEffect(() => {
    if (currentLocation && isFollowingUserRef.current && mapRef.current) {
      mapRef.current.animateTo(currentLocation);
    }
  }, [currentLocation]);

  /**
   * Load real territories from backend
   */
  const loadTerritories = useCallback(async () => {
    try {
      const data = await territoryApi.getTerritories();
      setTerritories(data);
    } catch (err) {
      console.warn('[MapScreen] Failed to load territories:', err);
    }
  }, []);

  useEffect(() => {
    loadTerritories();
  }, [loadTerritories]);

  /**
   * Periodically poll nearby runners if discovery radar is enabled
   */
  useEffect(() => {
    if (!discoveryEnabled || !token || !currentLocation) return;

    const fetchRunners = async () => {
      try {
        const runners = await runnersApi.getNearbyRunners(
          token,
          {
            latitude: currentLocation.latitude,
            longitude: currentLocation.longitude,
          },
          5
        );
        setNearbyRunners(runners);
      } catch (err) {
        console.warn('[MapScreen] Nearby runners fetch error:', err);
      }
    };

    fetchRunners();
    const interval = setInterval(fetchRunners, 20000);
    return () => clearInterval(interval);
  }, [discoveryEnabled, token, currentLocation?.latitude, currentLocation?.longitude]);

  /**
   * Toggle nearby runner discovery radar
   */
  const handleToggleDiscovery = async () => {
    if (!token) return;
    const nextVal = !discoveryEnabled;
    setDiscoveryEnabled(nextVal);

    try {
      await authApi.updateProfile(token, {
        discoveryEnabled: nextVal,
        showInLeaderboards: user?.privacySettings?.showInLeaderboards ?? true,
      });
      await updateUser({
        privacySettings: {
          discoveryEnabled: nextVal,
          showInLeaderboards: user?.privacySettings?.showInLeaderboards ?? true,
        },
      });

      if (nextVal && currentLocation) {
        runnersApi
          .broadcastLocation(token, {
            latitude: currentLocation.latitude,
            longitude: currentLocation.longitude,
          })
          .catch(() => {});
      }
    } catch (err: any) {
      console.warn('[MapScreen] Failed to toggle discovery radar:', err);
    }
  };

  /**
   * Recenter camera on user's current GPS location and re-enable follow mode
   */
  const handleRecenter = useCallback(() => {
    setIsFollowingUser(true);
    isFollowingUserRef.current = true;
    mapRef.current?.recenter();
  }, []);

  /**
   * Open system app settings so user can grant Precise Location
   */
  const openAppSettings = useCallback(() => {
    if (Platform.OS === 'ios') {
      Linking.openURL('app-settings:');
    } else {
      Linking.openSettings();
    }
  }, []);

  /**
   * Request foreground location permission and verify Precise Location access
   */
  const handleRequestPermission = async () => {
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      const precision = evaluatePermissionPrecision(permission);
      if (precision.granted && precision.precise) {
        setPermissionStatus('granted');
      } else if (precision.granted && !precision.precise) {
        setPermissionStatus('approximate');
        Alert.alert(
          'Precise Location Required',
          'RunWars only has Approximate Location access, which cannot measure walking or running distance accurately. Open Settings → Permissions → Location and turn on "Use precise location".',
          [
            { text: 'Cancel', style: 'cancel' },
            {
              text: 'Open Settings',
              onPress: openAppSettings,
            },
          ]
        );
      } else {
        setPermissionStatus('denied');
        Alert.alert(
          'Location Permission Required',
          'RunWars needs precise location access to map your route and calculate real distance. Please enable GPS in app settings.',
          [
            { text: 'Cancel', style: 'cancel' },
            {
              text: 'Open Settings',
              onPress: openAppSettings,
            },
          ]
        );
      }
    } catch (err: any) {
      console.warn('[MapScreen] Permission request error:', err);
    }
  };

  /**
   * Start Run handler
   */
  const handleStartPress = async () => {
    const success = await startRun();
    if (success) {
      setPermissionStatus('granted');
      setIsFollowingUser(true);
      isFollowingUserRef.current = true;
      mapRef.current?.recenter();
    } else {
      await refreshPermissionStatus();
    }
  };

  /**
   * Finish Run handler: pauses tracking and presents Keep Going / Save Activity / Delete Activity
   */
  const handleFinishPress = () => {
    if (isSaving) return;

    // Pause tracking while options are displayed
    pauseRun();
    setFinishNotice(null);
    setFinishModalVisible(true);
  };

  const handleKeepGoingFromModal = () => {
    setFinishModalVisible(false);
    setFinishNotice(null);
    resumeRun();
  };

  const handleSaveFromModal = async () => {
    if (isSaving) return;
    setFinishNotice(null);
    const res = await finishRun();
    if (res.success && res.result) {
      setFinishModalVisible(false);
      setConqueredResult(res.result);
      setConqueredModalVisible(true);
      loadTerritories();
    } else if (res.isShortRun) {
      setFinishNotice(
        'Session is under 50 meters and 10 seconds. Choose Keep Going to continue running or Delete Activity to discard it.'
      );
    } else if (res.error) {
      setFinishNotice(res.error);
    }
  };

  const handleRequestDeleteActivity = () => {
    setFinishModalVisible(false);
    setDiscardConfirmVisible(true);
  };

  const handleCancelDeleteActivity = () => {
    // Return cleanly to the paused finish state
    setDiscardConfirmVisible(false);
    setFinishModalVisible(true);
  };

  const handleConfirmDeleteActivity = () => {
    setDiscardConfirmVisible(false);
    setFinishModalVisible(false);
    setFinishNotice(null);
    setSelectedTerritory(null);
    discardRun();
  };

  const handleCloseConqueredModal = () => {
    setConqueredModalVisible(false);
    setConqueredResult(null);
    loadTerritories();
  };

  const handleBackToHome = () => {
    if (navigation?.canGoBack && navigation.canGoBack()) {
      navigation.goBack();
    } else if (navigation?.navigate) {
      navigation.navigate('Main', { screen: 'HomeTab' });
    }
  };

  // Formatted display values
  const caloriesBurned = estimateCalories(distanceKm);
  const livePace = calculatePace(distanceKm, elapsedSeconds);
  const formattedTime = formatDuration(elapsedSeconds);

  // Status Pill labels & colors
  const getGpsStatusDetails = () => {
    if (!isRunning) {
      if (permissionStatus === 'denied') {
        return { label: 'GPS Denied', active: false, color: '#DC2626', dot: '#DC2626' };
      }
      if (permissionStatus === 'approximate') {
        return { label: 'Approx. Location', active: false, color: '#F59E0B', dot: '#F59E0B' };
      }
      return { label: 'GPS Standby', active: false, color: '#64748B', dot: '#94A3B8' };
    }
    if (isPaused) {
      return { label: 'GPS Paused', active: false, color: colors.accentOrange, dot: colors.accentOrange };
    }
    if (gpsStatus === 'searching') {
      const poorAccuracy =
        gpsDiagnostics.currentAccuracyMeters !== null &&
        gpsDiagnostics.currentAccuracyMeters > GPS_CONFIG.MAX_ACCURACY_METERS;
      return {
        label: poorAccuracy ? 'Poor GPS Signal' : 'Acquiring GPS...',
        active: true,
        color: poorAccuracy ? '#F59E0B' : colors.primary,
        dot: poorAccuracy ? '#F59E0B' : colors.primary,
      };
    }
    if (gpsStatus === 'error') {
      return { label: 'GPS Error', active: false, color: '#DC2626', dot: '#DC2626' };
    }
    return { label: 'GPS Active (Locked)', active: true, color: '#16A34A', dot: '#16A34A' };
  };

  const statusInfo = getGpsStatusDetails();
  const displayAccuracyMeters =
    typeof gpsDiagnostics.currentAccuracyMeters === 'number'
      ? gpsDiagnostics.currentAccuracyMeters
      : typeof currentLocation?.accuracy === 'number'
        ? currentLocation.accuracy
        : null;
  const isAccuracyPoor =
    displayAccuracyMeters !== null && displayAccuracyMeters > GPS_CONFIG.MAX_ACCURACY_METERS;
  const currentUserId = user?.id || user?._id;

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={[styles.mainLayout, isDesktop && styles.mainLayoutDesktop]}>
        {/* Top HUD with Clear Back Button & Status */}
        <View style={styles.topHud}>
          <TouchableOpacity
            style={styles.backBtn}
            onPress={handleBackToHome}
            activeOpacity={0.8}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <Ionicons name="chevron-back" size={22} color="#FFFFFF" />
            <Text style={styles.backBtnText}>Home</Text>
          </TouchableOpacity>

          <View style={[styles.statusPill, statusInfo.active && styles.statusPillActive]}>
            <View style={[styles.statusDot, { backgroundColor: statusInfo.dot }]} />
            <Text style={[styles.statusText, { color: statusInfo.color }]}>
              {statusInfo.label}
            </Text>
          </View>

          <View style={styles.accuracyPill}>
            <Ionicons
              name="navigate-outline"
              size={13}
              color={isAccuracyPoor ? '#F59E0B' : displayAccuracyMeters !== null ? '#16A34A' : colors.primary}
            />
            <Text
              style={[
                styles.accuracyText,
                isAccuracyPoor && styles.accuracyTextPoor,
              ]}
            >
              {displayAccuracyMeters !== null
                ? `±${Math.round(displayAccuracyMeters)}m`
                : 'GPS Ready'}
            </Text>
          </View>
        </View>

        {/* Permission Denied Alert Banner */}
        {permissionStatus === 'denied' && (
          <View style={styles.permissionBanner}>
            <Ionicons name="warning-outline" size={18} color="#DC2626" />
            <Text style={styles.permissionBannerText}>
              Location permission denied. Real GPS tracking requires precise location access.
            </Text>
            <TouchableOpacity
              style={styles.permissionActionBtn}
              onPress={handleRequestPermission}
            >
              <Text style={styles.permissionActionText}>Allow</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Approximate Location Warning Banner (Android 12+ / iOS reduced accuracy) */}
        {permissionStatus === 'approximate' && (
          <View style={[styles.permissionBanner, styles.approximateBanner]}>
            <Ionicons name="locate-outline" size={18} color="#F59E0B" />
            <Text style={[styles.permissionBannerText, styles.approximateBannerText]}>
              Approximate location enabled. Enable Precise Location in App Settings to track running distance.
            </Text>
            <TouchableOpacity
              style={[styles.permissionActionBtn, styles.approximateActionBtn]}
              onPress={handleRequestPermission}
            >
              <Text style={[styles.permissionActionText, { color: '#070A0F' }]}>Fix</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Live GPS Error / Rejection Alert Banner */}
        {gpsError &&
          !(permissionStatus === 'denied' && !isRunning) &&
          !(permissionStatus === 'approximate' && !isRunning) && (
            <View
              style={[
                styles.permissionBanner,
                gpsStatus === 'error' ? styles.gpsErrorBanner : styles.approximateBanner,
              ]}
            >
              <Ionicons
                name={gpsStatus === 'error' ? 'alert-circle-outline' : 'radio-outline'}
                size={18}
                color={gpsStatus === 'error' ? '#FCA5A5' : '#F59E0B'}
              />
              <Text
                style={[
                  styles.permissionBannerText,
                  gpsStatus === 'error' ? undefined : styles.approximateBannerText,
                ]}
              >
                {gpsError}
              </Text>
            </View>
          )}

        {/* Center Map Viewport */}
        <View style={styles.mapContainer}>
          <RunMapView
            ref={mapRef}
            currentLocation={currentLocation}
            routeCoordinates={routeCoordinates}
            isRunning={isRunning}
            isPaused={isPaused}
            gpsStatus={gpsStatus}
            isFollowingUser={isFollowingUser}
            onFollowModeChange={(following) => {
              setIsFollowingUser(following);
              isFollowingUserRef.current = following;
            }}
            onRecenter={handleRecenter}
            territories={territories}
            currentUserId={currentUserId}
            onSelectTerritory={(t) => setSelectedTerritory(t)}
            nearbyRunners={nearbyRunners}
            discoveryEnabled={discoveryEnabled}
            onToggleDiscovery={handleToggleDiscovery}
          />

          {/* Temporary GPS Diagnostics Overlay (No raw coordinates exposed) */}
          <View style={styles.diagnosticsContainer}>
            <TouchableOpacity
              style={styles.diagnosticsToggle}
              onPress={() => setShowDiagnostics((prev) => !prev)}
              activeOpacity={0.85}
            >
              <Ionicons name="pulse-outline" size={12} color={colors.primary} />
              <Text style={styles.diagnosticsToggleText}>
                {showDiagnostics ? 'Hide GPS Debug' : 'GPS Debug'}
              </Text>
            </TouchableOpacity>

            {showDiagnostics && (
              <View style={styles.diagnosticsPanel}>
                <Text style={styles.diagnosticsLine}>
                  Status: <Text style={styles.diagnosticsValue}>{gpsStatus.toUpperCase()}</Text>
                </Text>
                <Text style={styles.diagnosticsLine}>
                  Points:{' '}
                  <Text style={styles.diagnosticsValue}>
                    {gpsDiagnostics.receivedPoints} recv / {gpsDiagnostics.acceptedPoints} ok /{' '}
                    {gpsDiagnostics.stationarySkips} skip / {gpsDiagnostics.rejectedPoints} rej
                  </Text>
                </Text>
                <Text style={styles.diagnosticsLine}>
                  Accuracy:{' '}
                  <Text
                    style={[
                      styles.diagnosticsValue,
                      isAccuracyPoor && { color: '#FBBF24' },
                    ]}
                  >
                    {gpsDiagnostics.currentAccuracyMeters !== null
                      ? `±${gpsDiagnostics.currentAccuracyMeters.toFixed(1)} m`
                      : '--'}
                  </Text>
                </Text>
                <Text style={styles.diagnosticsLine}>
                  Last step:{' '}
                  <Text style={styles.diagnosticsValue}>
                    +{gpsDiagnostics.lastSegmentMeters.toFixed(2)} m
                  </Text>
                </Text>
                <Text style={styles.diagnosticsLine}>
                  Total:{' '}
                  <Text style={styles.diagnosticsValue}>
                    {(gpsDiagnostics.totalDistanceKm * 1000).toFixed(1)} m (
                    {gpsDiagnostics.totalDistanceKm.toFixed(3)} km)
                  </Text>
                </Text>
                <Text style={styles.diagnosticsLine} numberOfLines={2}>
                  Rejected:{' '}
                  <Text
                    style={[
                      styles.diagnosticsValue,
                      gpsDiagnostics.lastRejectedReason && { color: '#FCA5A5' },
                    ]}
                  >
                    {gpsDiagnostics.lastRejectedReason || 'None'}
                  </Text>
                </Text>
              </View>
            )}
          </View>

          {/* Selected Territory Interactive Floating Card */}
          {selectedTerritory && (
            <View style={styles.territoryCard}>
              <View style={styles.territoryHeader}>
                <View style={styles.territoryTitleGroup}>
                  <View
                    style={[
                      styles.territoryPill,
                      selectedTerritory.ownerId === currentUserId
                        ? styles.territoryPillMine
                        : styles.territoryPillRival,
                    ]}
                  >
                    <Ionicons
                      name={
                        selectedTerritory.ownerId === currentUserId
                          ? 'shield-checkmark'
                          : 'flame'
                      }
                      size={12}
                      color="#FFFFFF"
                    />
                    <Text style={styles.territoryPillText}>
                      {selectedTerritory.ownerId === currentUserId
                        ? 'Your Territory'
                        : 'Rival Territory'}
                    </Text>
                  </View>
                  <Text style={styles.territoryCellText}>
                    {(() => {
                      const a = calculateTerritoryAreaKm2(selectedTerritory);
                      return a !== null ? formatTerritoryArea(a) : 'Unified Territory';
                    })()}
                  </Text>
                </View>
                <TouchableOpacity
                  style={styles.closeCardBtn}
                  onPress={() => setSelectedTerritory(null)}
                >
                  <Ionicons name="close-circle" size={22} color="#94A3B8" />
                </TouchableOpacity>
              </View>

              <Text style={styles.territoryOwnerText}>
                Held by{' '}
                <Text style={{ fontWeight: '800', color: '#0F172A' }}>
                  {selectedTerritory.ownerName || selectedTerritory.ownerUsername}
                </Text>{' '}
                (@{selectedTerritory.ownerUsername})
              </Text>

              <View style={styles.territoryMetaRow}>
                <View style={styles.territoryMetaItem}>
                  <Ionicons name="trophy" size={13} color="#EAB308" />
                  <Text style={styles.territoryMetaValue}>
                    {selectedTerritory.score} Pts
                  </Text>
                </View>
                <View style={styles.territoryMetaItem}>
                  <Ionicons name="shield" size={13} color={colors.primary} />
                  <Text style={styles.territoryMetaValue}>
                    {selectedTerritory.defenseCount} Defenses
                  </Text>
                </View>
                <View style={styles.territoryMetaItem}>
                  <Ionicons name="time-outline" size={13} color="#64748B" />
                  <Text style={styles.territoryMetaValue}>
                    {selectedTerritory.capturedAt
                      ? new Date(selectedTerritory.capturedAt).toLocaleDateString()
                      : '--'}
                  </Text>
                </View>
              </View>
            </View>
          )}
        </View>

        {/* Telemetry Dashboard Card */}
        <View style={[styles.telemetryCard, isDesktop && styles.telemetryCardDesktop]}>
          {/* Main Distance Readout */}
          <View style={styles.primaryMetric}>
            <Text style={styles.distanceValue}>{distanceKm.toFixed(2)}</Text>
            <Text style={styles.distanceUnit}>KILOMETERS</Text>
          </View>

          <View style={styles.divider} />

          {/* Secondary Metrics */}
          <View style={styles.secondaryMetricsRow}>
            <View style={styles.metricBlock}>
              <Text style={styles.metricLabel}>PACE</Text>
              <Text style={styles.metricValue}>{livePace}</Text>
              <Text style={styles.metricUnit}>/km</Text>
            </View>

            <View style={styles.metricSeparator} />

            <View style={styles.metricBlock}>
              <Text style={styles.metricLabel}>TIME</Text>
              <Text style={styles.metricValue}>{formattedTime}</Text>
              <Text style={styles.metricUnit}>elapsed</Text>
            </View>

            <View style={styles.metricSeparator} />

            <View style={styles.metricBlock}>
              <Text style={styles.metricLabel}>CALORIES</Text>
              <Text style={styles.metricValue}>{caloriesBurned}</Text>
              <Text style={styles.metricUnit}>kcal</Text>
            </View>
          </View>

          {/* Run Control State Machine */}
          <View style={styles.controlContainer}>
            {!isRunning ? (
              /* State 1: Initial / Standby -> Single "Start Run" button */
              <Button
                title={
                  permissionStatus === 'denied'
                    ? 'Grant GPS & Start Run'
                    : permissionStatus === 'approximate'
                      ? 'Enable Precise Location'
                      : 'Start Run'
                }
                onPress={
                  permissionStatus === 'denied' || permissionStatus === 'approximate'
                    ? handleRequestPermission
                    : handleStartPress
                }
                variant="primary"
                size="lg"
                leftIcon={<Ionicons name="play" size={18} color="#070A0F" />}
              />
            ) : (
              /* State 2 & 3: Active Running / Paused -> Dual Controls */
              <View style={styles.activeControlsRow}>
                {isPaused ? (
                  /* Paused: Left Button is Resume */
                  <TouchableOpacity
                    style={[styles.controlBtn, styles.resumeBtn]}
                    onPress={resumeRun}
                    activeOpacity={0.8}
                  >
                    <Ionicons name="play" size={20} color="#070A0F" />
                    <Text style={[styles.controlBtnText, { color: '#070A0F' }]}>Resume</Text>
                  </TouchableOpacity>
                ) : (
                  /* Running: Left Button is Pause */
                  <TouchableOpacity
                    style={[styles.controlBtn, styles.pauseBtn]}
                    onPress={pauseRun}
                    activeOpacity={0.8}
                  >
                    <Ionicons name="pause" size={20} color="#070A0F" />
                    <Text style={[styles.controlBtnText, { color: '#070A0F' }]}>Pause</Text>
                  </TouchableOpacity>
                )}

                {/* Right Button is always Finish */}
                <TouchableOpacity
                  style={[styles.controlBtn, styles.finishBtn]}
                  onPress={handleFinishPress}
                  disabled={isSaving}
                  activeOpacity={0.8}
                >
                  {isSaving ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <>
                      <Ionicons name="stop" size={20} color="#FFFFFF" />
                      <Text style={styles.controlBtnText}>Finish</Text>
                    </>
                  )}
                </TouchableOpacity>
              </View>
            )}
          </View>
        </View>
      </View>

      {/* Finish Workout 3-Option Modal */}
      <Modal
        visible={finishModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setFinishModalVisible(false)}
      >
        <View style={styles.finishModalBackdrop}>
          <View style={styles.finishModalCard}>
            <View style={styles.finishModalBadge}>
              <Ionicons name="flag-outline" size={20} color="#00FF87" />
            </View>
            <Text style={styles.finishModalTitle}>Finish Workout</Text>
            <Text style={styles.finishModalSubtitle}>
              {distanceKm.toFixed(2)} km • {formattedTime} elapsed
            </Text>

            {finishNotice ? (
              <View style={styles.finishNoticeBox}>
                <Ionicons name="alert-circle-outline" size={16} color="#FCA5A5" />
                <Text style={styles.finishNoticeText}>{finishNotice}</Text>
              </View>
            ) : null}

            <View style={styles.finishModalActions}>
              <TouchableOpacity
                style={styles.finishKeepGoingBtn}
                onPress={handleKeepGoingFromModal}
                disabled={isSaving}
                activeOpacity={0.85}
              >
                <Ionicons name="play" size={16} color="#FFFFFF" />
                <Text style={styles.finishKeepGoingText}>Keep Going</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.finishSaveBtn}
                onPress={handleSaveFromModal}
                disabled={isSaving}
                activeOpacity={0.85}
              >
                {isSaving ? (
                  <ActivityIndicator size="small" color="#070A0F" />
                ) : (
                  <>
                    <Ionicons name="checkmark-circle" size={17} color="#070A0F" />
                    <Text style={styles.finishSaveText}>Save Activity</Text>
                  </>
                )}
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.finishDeleteBtn}
                onPress={handleRequestDeleteActivity}
                disabled={isSaving}
                activeOpacity={0.85}
              >
                <Ionicons name="trash-outline" size={16} color="#FCA5A5" />
                <Text style={styles.finishDeleteText}>Delete Activity</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Discard Active Run Confirmation */}
      <ConfirmDialogModal
        visible={discardConfirmVisible}
        title="Discard Running Activity?"
        message="Are you sure you want to discard this running activity?"
        cancelLabel="Cancel"
        confirmLabel="Delete"
        destructive
        onCancel={handleCancelDeleteActivity}
        onConfirm={handleConfirmDeleteActivity}
      />

      {/* Cyberpunk Sector Conquered Post-Run Modal */}
      {conqueredResult && (
        <SectorConqueredModal
          visible={conqueredModalVisible}
          onClose={handleCloseConqueredModal}
          onViewMap={handleCloseConqueredModal}
          activityId={conqueredResult.activityId}
          distanceKm={conqueredResult.distanceKm}
          durationSeconds={conqueredResult.durationSeconds}
          avgPace={conqueredResult.avgPace}
          calories={conqueredResult.calories}
          routeCoordinates={conqueredResult.routeCoordinates}
          scoreGained={conqueredResult.scoreGained}
          territorySector={conqueredResult.territorySector}
          breakdown={conqueredResult.breakdown}
        />
      )}
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#070A0F',
    height: '100%',
  },
  mainLayout: {
    flex: 1,
    display: 'flex',
    flexDirection: 'column',
    height: '100%',
    backgroundColor: '#070A0F',
  },
  mainLayoutDesktop: {
    maxWidth: 680,
    width: '100%',
    alignSelf: 'center',
    marginVertical: 16,
    borderRadius: 20,
    overflow: 'hidden',
    borderColor: '#1E293B',
    borderWidth: 1,
  },
  topHud: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#090D14',
    borderBottomWidth: 1,
    borderBottomColor: '#161D2B',
    zIndex: 10,
  },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#121926',
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#1E293B',
  },
  backBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
    marginLeft: 2,
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#121926',
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#1E293B',
  },
  statusPillActive: {
    borderColor: colors.primary,
    backgroundColor: 'rgba(0, 240, 255, 0.08)',
  },
  statusDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    marginRight: 6,
  },
  statusText: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  accuracyPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#121926',
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#1E293B',
  },
  accuracyText: {
    fontSize: 11,
    color: '#94A3B8',
    marginLeft: 4,
    fontWeight: '600',
  },
  accuracyTextPoor: {
    color: '#FBBF24',
  },
  permissionBanner: {
    backgroundColor: '#450A0A',
    borderColor: '#DC2626',
    borderWidth: 1,
    marginHorizontal: 12,
    marginTop: 8,
    borderRadius: 12,
    padding: 10,
    flexDirection: 'row',
    alignItems: 'center',
  },
  approximateBanner: {
    backgroundColor: '#451A03',
    borderColor: '#D97706',
  },
  approximateBannerText: {
    color: '#FDE68A',
  },
  approximateActionBtn: {
    backgroundColor: '#F59E0B',
  },
  gpsErrorBanner: {
    backgroundColor: '#450A0A',
    borderColor: '#EF4444',
  },
  diagnosticsContainer: {
    position: 'absolute',
    top: 12,
    left: 12,
    maxWidth: 255,
    zIndex: 14,
  },
  diagnosticsToggle: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(9, 13, 20, 0.88)',
    borderWidth: 1,
    borderColor: 'rgba(0, 240, 255, 0.35)',
    borderRadius: 12,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  diagnosticsToggleText: {
    color: '#E2E8F0',
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  diagnosticsPanel: {
    marginTop: 6,
    backgroundColor: 'rgba(9, 13, 20, 0.90)',
    borderWidth: 1,
    borderColor: '#1E293B',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 2,
  },
  diagnosticsLine: {
    color: '#94A3B8',
    fontSize: 10,
    lineHeight: 14,
    fontVariant: ['tabular-nums'],
  },
  diagnosticsValue: {
    color: '#F8FAFC',
    fontWeight: '700',
  },
  permissionBannerText: {
    flex: 1,
    color: '#FECACA',
    fontSize: 12,
    marginHorizontal: 8,
    fontWeight: '500',
  },
  permissionActionBtn: {
    backgroundColor: '#DC2626',
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: 6,
  },
  permissionActionText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700',
  },
  mapContainer: {
    flex: 1,
    position: 'relative',
    backgroundColor: '#070A0F',
  },
  territoryCard: {
    position: 'absolute',
    bottom: 16,
    left: 16,
    right: 16,
    backgroundColor: 'rgba(255, 255, 255, 0.96)',
    borderRadius: 16,
    padding: 14,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 10,
    elevation: 8,
  },
  territoryHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  territoryTitleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  territoryPill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 12,
    marginRight: 8,
  },
  territoryPillMine: {
    backgroundColor: '#059669',
  },
  territoryPillRival: {
    backgroundColor: '#DC2626',
  },
  territoryPillText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '700',
    marginLeft: 3,
  },
  territoryCellText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#475569',
  },
  closeCardBtn: {
    padding: 2,
  },
  territoryOwnerText: {
    fontSize: 13,
    color: '#334155',
    marginBottom: 8,
  },
  territoryMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  territoryMetaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    marginRight: 14,
  },
  territoryMetaValue: {
    fontSize: 11,
    color: '#64748B',
    fontWeight: '600',
    marginLeft: 4,
  },
  telemetryCard: {
    backgroundColor: '#090D14',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: 1,
    borderColor: '#161D2B',
    borderBottomWidth: 0,
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: Platform.OS === 'ios' ? 24 : 16,
    zIndex: 10,
  },
  telemetryCardDesktop: {
    borderBottomLeftRadius: 20,
    borderBottomRightRadius: 20,
    borderBottomWidth: 1,
  },
  primaryMetric: {
    alignItems: 'center',
    marginBottom: 12,
  },
  distanceValue: {
    fontSize: 48,
    fontWeight: '900',
    color: '#FFFFFF',
    letterSpacing: -1,
    lineHeight: 52,
    fontVariant: ['tabular-nums'],
  },
  distanceUnit: {
    fontSize: 11,
    fontWeight: '800',
    color: colors.primary,
    letterSpacing: 2.5,
    marginTop: 2,
  },
  divider: {
    height: 1,
    backgroundColor: '#161D2B',
    marginVertical: 10,
  },
  secondaryMetricsRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    alignItems: 'center',
    marginBottom: 16,
  },
  metricBlock: {
    alignItems: 'center',
    flex: 1,
  },
  metricLabel: {
    fontSize: 9,
    fontWeight: '700',
    color: '#64748B',
    letterSpacing: 1,
    marginBottom: 2,
  },
  metricValue: {
    fontSize: 18,
    fontWeight: '800',
    color: '#FFFFFF',
    fontVariant: ['tabular-nums'],
  },
  metricUnit: {
    fontSize: 10,
    color: '#94A3B8',
    marginTop: 1,
  },
  metricSeparator: {
    width: 1,
    height: 28,
    backgroundColor: '#161D2B',
  },
  controlContainer: {
    width: '100%',
  },
  activeControlsRow: {
    flexDirection: 'row',
    gap: 12,
    width: '100%',
  },
  controlBtn: {
    flex: 1,
    height: 52,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  pauseBtn: {
    backgroundColor: '#F59E0B',
  },
  resumeBtn: {
    backgroundColor: colors.primary,
    ...shadows.primaryGlow,
  },
  finishBtn: {
    backgroundColor: '#DC2626',
  },
  controlBtnText: {
    fontSize: 15,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: 0.3,
  },
  finishModalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(3, 6, 12, 0.78)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  finishModalCard: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: '#111622',
    borderRadius: 22,
    padding: 22,
    borderWidth: 1,
    borderColor: '#1E293B',
    alignItems: 'center',
    ...shadows.md,
  },
  finishModalBadge: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(0, 255, 135, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(0, 255, 135, 0.32)',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 12,
  },
  finishModalTitle: {
    fontSize: 19,
    fontWeight: '800',
    color: '#FFFFFF',
    textAlign: 'center',
  },
  finishModalSubtitle: {
    fontSize: 13,
    fontWeight: '600',
    color: '#94A3B8',
    marginTop: 4,
    marginBottom: 16,
    textAlign: 'center',
  },
  finishNoticeBox: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: 'rgba(220, 38, 38, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(220, 38, 38, 0.45)',
    borderRadius: 12,
    padding: 10,
    marginBottom: 14,
  },
  finishNoticeText: {
    flex: 1,
    color: '#FECACA',
    fontSize: 12,
    lineHeight: 17,
    fontWeight: '600',
  },
  finishModalActions: {
    width: '100%',
    gap: 10,
  },
  finishKeepGoingBtn: {
    width: '100%',
    height: 46,
    borderRadius: 12,
    backgroundColor: '#161F2E',
    borderWidth: 1,
    borderColor: '#2B364E',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  finishKeepGoingText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  finishSaveBtn: {
    width: '100%',
    height: 48,
    borderRadius: 12,
    backgroundColor: '#00FF87',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  finishSaveText: {
    color: '#070A0F',
    fontSize: 15,
    fontWeight: '800',
  },
  finishDeleteBtn: {
    width: '100%',
    height: 46,
    borderRadius: 12,
    backgroundColor: 'rgba(220, 38, 38, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.5)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  finishDeleteText: {
    color: '#FCA5A5',
    fontSize: 14,
    fontWeight: '700',
  },
});
