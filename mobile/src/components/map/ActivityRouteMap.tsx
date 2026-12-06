import React, { useRef, useEffect } from 'react';
import { View, StyleSheet, Text, Platform } from 'react-native';
import MapView, { Marker, Polyline, PROVIDER_GOOGLE, Region } from 'react-native-maps';
import { Ionicons } from '@expo/vector-icons';
import { colors, shadows } from '../../theme/colors';

interface Coordinate {
  latitude: number;
  longitude: number;
}

export interface ActivityRouteMapProps {
  routeCoordinates?: Coordinate[];
  style?: any;
  sectorTag?: string;
}

const DARK_MAP_STYLE = [
  { elementType: 'geometry', stylers: [{ color: '#0d131f' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#0d131f' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#64748b' }] },
  { featureType: 'administrative.locality', elementType: 'labels.text.fill', stylers: [{ color: '#94a3b8' }] },
  { featureType: 'poi', stylers: [{ visibility: 'off' }] },
  { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#162032' }] },
  { featureType: 'road', elementType: 'geometry.stroke', stylers: [{ color: '#0f1724' }] },
  { featureType: 'road', elementType: 'labels.text.fill', stylers: [{ color: '#64748b' }] },
  { featureType: 'road.highway', elementType: 'geometry', stylers: [{ color: '#1e2c44' }] },
  { featureType: 'road.highway', elementType: 'geometry.stroke', stylers: [{ color: '#111b2b' }] },
  { featureType: 'transit', stylers: [{ visibility: 'off' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#080c14' }] },
];

export const ActivityRouteMap: React.FC<ActivityRouteMapProps> = ({
  routeCoordinates = [],
  style,
  sectorTag,
}) => {
  const mapRef = useRef<MapView | null>(null);

  const validCoords = Array.isArray(routeCoordinates)
    ? routeCoordinates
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
        }))
    : [];

  const hasRoute = validCoords.length >= 2;
  const startCoord = hasRoute ? validCoords[0] : null;
  const endCoord = hasRoute ? validCoords[validCoords.length - 1] : null;

  useEffect(() => {
    if (hasRoute && mapRef.current) {
      const timer = setTimeout(() => {
        mapRef.current?.fitToCoordinates(validCoords, {
          edgePadding: { top: 40, right: 40, bottom: 40, left: 40 },
          animated: true,
        });
      }, 350);
      return () => clearTimeout(timer);
    }
  }, [hasRoute, validCoords.length]);

  if (!hasRoute) {
    return (
      <View style={[styles.emptyContainer, style]}>
        <View style={styles.emptyIconCircle}>
          <Ionicons name="map-outline" size={28} color="#64748B" />
        </View>
        <Text style={styles.emptyTitle}>No Route Coordinates Saved</Text>
        <Text style={styles.emptySubtitle}>
          This activity does not contain recorded GPS coordinates.
        </Text>
      </View>
    );
  }

  const initialRegion: Region = {
    latitude: startCoord!.latitude,
    longitude: startCoord!.longitude,
    latitudeDelta: 0.015,
    longitudeDelta: 0.015,
  };

  return (
    <View style={[styles.container, style]}>
      <MapView
        ref={mapRef}
        style={StyleSheet.absoluteFill}
        provider={Platform.OS === 'android' ? PROVIDER_GOOGLE : undefined}
        initialRegion={initialRegion}
        customMapStyle={DARK_MAP_STYLE}
        showsCompass={false}
        rotateEnabled={false}
        scrollEnabled={false}
        zoomEnabled={false}
        pitchEnabled={false}
        loadingEnabled={true}
        loadingBackgroundColor="#0D131F"
      >
        {/* Glowing Neon Green Polyline */}
        <Polyline
          coordinates={validCoords}
          strokeColor={colors.primary}
          strokeWidth={4.5}
          lineCap="round"
          lineJoin="round"
        />

        {startCoord && (
          <Marker
            coordinate={startCoord}
            title="Start Point"
            anchor={{ x: 0.5, y: 0.5 }}
          >
            <View style={styles.startMarker}>
              <View style={styles.startMarkerDot} />
            </View>
          </Marker>
        )}

        {endCoord && (
          <Marker
            coordinate={endCoord}
            title="Finish Point"
            anchor={{ x: 0.5, y: 0.5 }}
          >
            <View style={styles.finishMarker}>
              <View style={styles.finishMarkerDot} />
            </View>
          </Marker>
        )}
      </MapView>

      {/* Floating Sector Captured Tag */}
      {sectorTag ? (
        <View style={styles.sectorOverlayBadge}>
          <Ionicons name="shield-checkmark" size={12} color={colors.primary} style={{ marginRight: 5 }} />
          <Text style={styles.sectorOverlayText}>{sectorTag}</Text>
        </View>
      ) : (
        <View style={styles.mapBadge}>
          <Ionicons name="git-commit-outline" size={13} color={colors.primary} />
          <Text style={styles.mapBadgeText}>{validCoords.length} GPS Points</Text>
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    height: 190,
    borderRadius: 18,
    overflow: 'hidden',
    backgroundColor: '#0D131F',
    position: 'relative',
    borderWidth: 1,
    borderColor: '#1E293B',
  },
  emptyContainer: {
    height: 160,
    borderRadius: 18,
    backgroundColor: '#111622',
    borderWidth: 1,
    borderColor: '#1E293B',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 20,
  },
  emptyIconCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: 'rgba(100, 116, 139, 0.15)',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 8,
  },
  emptyTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#FFFFFF',
    marginBottom: 4,
  },
  emptySubtitle: {
    fontSize: 12,
    color: '#64748B',
    textAlign: 'center',
  },
  startMarker: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: '#00B4D8',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 2,
    borderColor: '#FFFFFF',
    shadowColor: '#00B4D8',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.6,
    shadowRadius: 6,
    elevation: 4,
  },
  startMarkerDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#FFFFFF',
  },
  finishMarker: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: colors.primary,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 2.5,
    borderColor: '#FFFFFF',
    shadowColor: colors.primary,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.8,
    shadowRadius: 8,
    elevation: 5,
  },
  finishMarkerDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#070A0F',
  },
  sectorOverlayBadge: {
    position: 'absolute',
    bottom: 12,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(7, 10, 15, 0.92)',
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(0, 255, 135, 0.35)',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.6,
    shadowRadius: 4,
    elevation: 4,
  },
  sectorOverlayText: {
    color: colors.primary,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  mapBadge: {
    position: 'absolute',
    bottom: 10,
    right: 12,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(17, 22, 34, 0.88)',
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderWidth: 1,
    borderColor: '#1E293B',
  },
  mapBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#94A3B8',
    marginLeft: 5,
  },
});
