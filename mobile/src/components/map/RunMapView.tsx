import React, { useRef, useEffect, forwardRef, useImperativeHandle, useState } from 'react';
import { View, StyleSheet, TouchableOpacity, Text, ActivityIndicator, Platform } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import MapView, { Marker, Polyline, Polygon, PROVIDER_GOOGLE, Region } from 'react-native-maps';
import { colors, shadows } from '../../theme/colors';
import { getTerritoryPolygonParts } from '../../utils/territory';
import { RunMapViewProps, RunMapViewRef } from './RunMapView.types';

export * from './RunMapView.types';

const DEFAULT_REGION: Region = {
  latitude: 37.7749,
  longitude: -122.4194,
  latitudeDelta: 0.008,
  longitudeDelta: 0.008,
};

/**
 * Normalizes any boundary representation (direct coordinate array or GeoJSON)
 * into a verified, numeric { latitude, longitude }[] array.
 * Strictly prevents invalid structures from being passed to native Fabric C++ codegen.
 */
function sanitizeBoundary(boundary: any): { latitude: number; longitude: number }[] {
  if (!boundary) return [];

  // 1. Array of points format: [{ latitude, longitude }]
  if (Array.isArray(boundary)) {
    return boundary
      .filter(
        (p) =>
          p &&
          typeof p.latitude === 'number' &&
          typeof p.longitude === 'number' &&
          !isNaN(p.latitude) &&
          !isNaN(p.longitude)
      )
      .map((p) => ({ latitude: Number(p.latitude), longitude: Number(p.longitude) }));
  }

  // 2. GeoJSON Polygon format: { type: 'Polygon', coordinates: [[[lng, lat], ...]] }
  if (
    boundary.type === 'Polygon' &&
    Array.isArray(boundary.coordinates) &&
    Array.isArray(boundary.coordinates[0])
  ) {
    return boundary.coordinates[0]
      .filter(
        (coord: any) =>
          Array.isArray(coord) &&
          typeof coord[1] === 'number' &&
          typeof coord[0] === 'number' &&
          !isNaN(coord[1]) &&
          !isNaN(coord[0])
      )
      .map((coord: any) => ({
        latitude: Number(coord[1]),
        longitude: Number(coord[0]),
      }));
  }

  return [];
}

export const RunMapView = forwardRef<RunMapViewRef, RunMapViewProps>(
  (
    {
      currentLocation,
      routeCoordinates,
      isRunning,
      isPaused,
      gpsStatus,
      isFollowingUser,
      onFollowModeChange,
      onRecenter,
      territories = [],
      currentUserId,
      onSelectTerritory,
      nearbyRunners = [],
      discoveryEnabled,
      onToggleDiscovery,
    },
    ref
  ) => {
    const mapRef = useRef<MapView | null>(null);
    const [isMapReady, setIsMapReady] = useState(false);
    const hasInitialCenteredRef = useRef(false);

    useImperativeHandle(ref, () => ({
      recenter: () => {
        if (currentLocation && mapRef.current) {
          mapRef.current.animateCamera(
            {
              center: {
                latitude: currentLocation.latitude,
                longitude: currentLocation.longitude,
              },
              zoom: 17,
            },
            { duration: 500 }
          );
        }
      },
      animateTo: (coords, zoom = 17) => {
        if (mapRef.current) {
          mapRef.current.animateCamera(
            {
              center: coords,
              zoom,
            },
            { duration: 500 }
          );
        }
      },
    }));

    // Follow camera when location updates while follow-mode is active
    useEffect(() => {
      if (currentLocation && isFollowingUser && mapRef.current && isMapReady) {
        mapRef.current.animateCamera(
          {
            center: {
              latitude: currentLocation.latitude,
              longitude: currentLocation.longitude,
            },
          },
          { duration: 500 }
        );
      }
    }, [currentLocation, isFollowingUser, isMapReady]);

    // Initial center on mount
    useEffect(() => {
      if (currentLocation && isMapReady && !hasInitialCenteredRef.current) {
        hasInitialCenteredRef.current = true;
        mapRef.current?.animateToRegion(
          {
            latitude: currentLocation.latitude,
            longitude: currentLocation.longitude,
            latitudeDelta: 0.005,
            longitudeDelta: 0.005,
          },
          500
        );
      }
    }, [currentLocation, isMapReady]);

    const initialRegion: Region = currentLocation
      ? {
          latitude: currentLocation.latitude,
          longitude: currentLocation.longitude,
          latitudeDelta: 0.005,
          longitudeDelta: 0.005,
        }
      : DEFAULT_REGION;

    return (
      <View style={styles.container}>
        <MapView
          ref={mapRef}
          style={StyleSheet.absoluteFill}
          provider={Platform.OS === 'android' ? PROVIDER_GOOGLE : undefined}
          initialRegion={initialRegion}
          onMapReady={() => setIsMapReady(true)}
          onPanDrag={() => {
            if (isFollowingUser) {
              onFollowModeChange(false);
            }
          }}
          showsUserLocation={false}
          showsMyLocationButton={false}
          showsCompass={true}
          rotateEnabled={true}
          scrollEnabled={true}
          zoomEnabled={true}
          pitchEnabled={false}
          loadingEnabled={true}
        >
          {/* Real Captured Territory Zones (Supports Single Polygon & MultiPolygon) */}
          {Array.isArray(territories) &&
            territories.map((t, idx) => {
              if (!t) return null;
              const parts = getTerritoryPolygonParts(t as any);
              const fallbackCoords = parts.length === 0 ? sanitizeBoundary(t.boundary) : [];
              const renderParts =
                parts.length > 0
                  ? parts
                  : fallbackCoords.length >= 3
                    ? [{ coordinates: fallbackCoords, holes: [] }]
                    : [];
              if (renderParts.length === 0) return null;
              const isMine = currentUserId && t.ownerId === currentUserId;
              const stroke = isMine ? colors.primary : '#EA580C';
              const fill = isMine ? 'rgba(22, 137, 232, 0.32)' : 'rgba(234, 88, 12, 0.32)';
              const key = t.cellId || t._id || `territory-${idx}`;

              return (
                <React.Fragment key={key}>
                  {renderParts.map((part, pIdx) => (
                    <Polygon
                      key={`${key}-p-${pIdx}`}
                      coordinates={part.coordinates}
                      holes={part.holes}
                      strokeColor={stroke}
                      fillColor={fill}
                      strokeWidth={2}
                      tappable
                      onPress={() => onSelectTerritory && onSelectTerritory(t)}
                    />
                  ))}
                </React.Fragment>
              );
            })}

          {/* Opt-In Nearby Runners */}
          {Array.isArray(nearbyRunners) &&
            nearbyRunners.map((runner) => {
              if (
                !runner ||
                !runner.coarseLocation ||
                typeof runner.coarseLocation.latitude !== 'number' ||
                typeof runner.coarseLocation.longitude !== 'number' ||
                isNaN(runner.coarseLocation.latitude) ||
                isNaN(runner.coarseLocation.longitude)
              ) {
                return null;
              }
              return (
                <Marker
                  key={runner.userId}
                  coordinate={{
                    latitude: Number(runner.coarseLocation.latitude),
                    longitude: Number(runner.coarseLocation.longitude),
                  }}
                  title={runner.name || 'Nearby Runner'}
                  description={`@${runner.username || 'runner'} • ${runner.distanceKm !== undefined ? runner.distanceKm : 0}km away`}
                  anchor={{ x: 0.5, y: 0.5 }}
                >
                  <View style={styles.nearbyMarker}>
                    <Ionicons name="person" size={12} color="#FFFFFF" />
                  </View>
                </Marker>
              );
            })}

          {/* Real GPS Route Polyline */}
          {Array.isArray(routeCoordinates) && routeCoordinates.length > 1 && (
            <Polyline
              coordinates={routeCoordinates
                .filter(
                  (c) =>
                    c &&
                    typeof c.latitude === 'number' &&
                    typeof c.longitude === 'number' &&
                    !isNaN(c.latitude) &&
                    !isNaN(c.longitude)
                )
                .map((c) => ({
                  latitude: Number(c.latitude),
                  longitude: Number(c.longitude),
                }))}
              strokeColor={colors.primary}
              strokeWidth={5}
              lineCap="round"
              lineJoin="round"
            />
          )}

          {/* Live GPS Runner Marker */}
          {currentLocation &&
            typeof currentLocation.latitude === 'number' &&
            typeof currentLocation.longitude === 'number' &&
            !isNaN(currentLocation.latitude) &&
            !isNaN(currentLocation.longitude) && (
              <Marker
                coordinate={{
                  latitude: Number(currentLocation.latitude),
                  longitude: Number(currentLocation.longitude),
                }}
                anchor={{ x: 0.5, y: 0.5 }}
                flat
                title="Current Position"
                description={
                  currentLocation.accuracy
                    ? `Accuracy: ±${Math.round(currentLocation.accuracy)}m`
                    : undefined
                }
              >
                <View style={styles.markerContainer}>
                  {isRunning && !isPaused && <View style={styles.markerPulseRing} />}
                  <View
                    style={[
                      styles.markerTargetDot,
                      isPaused && styles.markerTargetDotPaused,
                      gpsStatus === 'error' && styles.markerTargetDotError,
                    ]}
                  >
                    <Ionicons
                      name={isPaused ? 'pause' : 'navigate'}
                      size={14}
                      color="#FFFFFF"
                    />
                  </View>
                </View>
              </Marker>
            )}
        </MapView>

        {/* Map Loading State Overlay */}
        {!isMapReady && (
          <View style={styles.mapLoadingOverlay}>
            <ActivityIndicator size="large" color={colors.primary} />
            <Text style={styles.mapLoadingText}>Initializing Google Maps...</Text>
          </View>
        )}

        {/* Floating Map Controls - Recenter & Follow Toggle */}
        <View style={styles.mapFloatingControls}>
          <TouchableOpacity
            style={[styles.recenterBtn, isFollowingUser && styles.recenterBtnActive]}
            onPress={onRecenter}
            activeOpacity={0.8}
            accessibilityLabel="Recenter map to runner"
          >
            <Ionicons
              name={isFollowingUser ? 'locate' : 'locate-outline'}
              size={22}
              color={isFollowingUser ? colors.primary : '#475569'}
            />
          </TouchableOpacity>
        </View>

        {/* Manual Map Exploration Banner (Tap to resume Follow Mode) */}
        {!isFollowingUser && isRunning && (
          <TouchableOpacity
            style={styles.followResumePill}
            onPress={onRecenter}
            activeOpacity={0.85}
          >
            <Ionicons name="refresh" size={13} color="#FFFFFF" />
            <Text style={styles.followResumeText}>
              Follow Mode Paused • Tap to Recenter
            </Text>
          </TouchableOpacity>
        )}

        {/* Live GPS Coordinates Info Badge */}
        <View style={styles.mapBadgeBottom}>
          <Ionicons
            name={isRunning ? 'navigate-circle' : 'location'}
            size={14}
            color={colors.primary}
          />
          <Text style={styles.mapBadgeText}>
            {isRunning
              ? `${routeCoordinates.length} GPS points | ${currentLocation ? `${currentLocation.latitude.toFixed(5)}, ${currentLocation.longitude.toFixed(5)}` : 'Fixing position...'}`
              : currentLocation
                ? `GPS Fix: ${currentLocation.latitude.toFixed(5)}, ${currentLocation.longitude.toFixed(5)}`
                : 'Google Maps Ready'}
          </Text>
        </View>
      </View>
    );
  }
);

RunMapView.displayName = 'RunMapView';

const styles = StyleSheet.create({
  container: {
    flex: 1,
    position: 'relative',
    backgroundColor: '#E2E8F0',
    minHeight: 240,
  },
  mapLoadingOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(241, 245, 249, 0.85)',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 5,
  },
  mapLoadingText: {
    marginTop: 10,
    fontSize: 13,
    fontWeight: '600',
    color: '#475569',
  },
  mapFloatingControls: {
    position: 'absolute',
    top: 14,
    right: 14,
    zIndex: 15,
  },
  recenterBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#FFFFFF',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    ...shadows.md,
  },
  recenterBtnActive: {
    borderColor: colors.primary,
    backgroundColor: '#F0F9FF',
  },
  followResumePill: {
    position: 'absolute',
    top: 14,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#1E293B',
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 20,
    zIndex: 15,
    ...shadows.md,
  },
  followResumeText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#FFFFFF',
    marginLeft: 6,
  },
  markerContainer: {
    width: 44,
    height: 44,
    justifyContent: 'center',
    alignItems: 'center',
  },
  markerPulseRing: {
    position: 'absolute',
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(22, 137, 232, 0.25)',
  },
  markerTargetDot: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: colors.primary,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 2.5,
    borderColor: '#FFFFFF',
    ...shadows.md,
  },
  markerTargetDotPaused: {
    backgroundColor: colors.accentOrange,
  },
  markerTargetDotError: {
    backgroundColor: '#DC2626',
  },
  nearbyMarker: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: '#8B5CF6',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 2,
    borderColor: '#FFFFFF',
    ...shadows.sm,
  },
  mapBadgeBottom: {
    position: 'absolute',
    bottom: 14,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.95)',
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: '#E8EDF3',
    zIndex: 10,
    ...shadows.sm,
  },
  mapBadgeText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#17212F',
    marginLeft: 6,
  },
});
