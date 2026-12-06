import React, {
  forwardRef,
  useImperativeHandle,
  useRef,
  useState,
  useEffect,
  useCallback,
} from 'react';
import {
  View,
  StyleSheet,
  Text,
  Image,
  ActivityIndicator,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import MapView, { Marker, Polygon, PROVIDER_GOOGLE, Region } from 'react-native-maps';
import { colors, shadows } from '../../theme/colors';
import { TerritoryRecord } from '../../services/api';
import {
  DARK_GOOGLE_MAP_STYLE,
  buildOpponentPaletteMap,
  calculatePolygonAreaKm2,
  clusterTerritoriesByProximity,
  computeDisplayPinCoordinates,
  formatTerritoryArea,
  getTerritoryVisualTheme,
  haversineDistanceKm,
  toOrganicTerritoryCoordinates,
} from '../../utils/territory';
import { getInitialsFromName } from '../PlayerAvatar';
import { TerritoryMapViewProps, TerritoryMapViewRef } from './TerritoryMapView.types';

export * from './TerritoryMapView.types';

const FALLBACK_REGION: Region = {
  latitude: 20.5937,
  longitude: 78.9629,
  latitudeDelta: 12.0,
  longitudeDelta: 12.0,
};

export const TerritoryMapView = forwardRef<TerritoryMapViewRef, TerritoryMapViewProps>(
  (
    {
      currentLocation,
      territories,
      selectedTerritory,
      currentUserId,
      isLoadingData = false,
      compact = false,
      onSelectTerritory,
    },
    ref
  ) => {
    const mapRef = useRef<MapView | null>(null);
    const regionRef = useRef<Region>(FALLBACK_REGION);
    const hasCenteredRef = useRef(false);
    const clusterCursorRef = useRef(0);
    const lastOverlayTapRef = useRef(0);

    const [isMapReady, setIsMapReady] = useState(false);
    const [loadedAvatars, setLoadedAvatars] = useState<Record<string, boolean>>({});
    const [markersSettled, setMarkersSettled] = useState(false);

    // Restrict displayed zones exclusively to genuine registered users' owned territories
    const ownedTerritories = React.useMemo(
      () =>
        territories.filter(
          (t) =>
            Boolean(t.ownerId && t.ownerId.trim().length > 0) &&
            t.status !== 'unclaimed' &&
            t.ownerUsername !== 'unclaimed'
        ),
      [territories]
    );

    // Allow native Android Marker bitmaps enough frames to measure & draw Text/Avatar glyphs
    useEffect(() => {
      setMarkersSettled(false);
      const t = setTimeout(() => setMarkersSettled(true), 850);
      return () => clearTimeout(t);
    }, [ownedTerritories, isMapReady]);

    const animateTo = useCallback(
      (coords: { latitude: number; longitude: number }, zoom = 15) => {
        if (!mapRef.current) return;
        mapRef.current.animateCamera({ center: coords, zoom }, { duration: 450 });
      },
      []
    );

    const fitClusterPoints = useCallback((clusterList: TerritoryRecord[]) => {
      if (!mapRef.current || clusterList.length === 0) return;

      const allPoints: { latitude: number; longitude: number }[] = [];
      clusterList.forEach((t) => {
        if (Array.isArray(t.boundary) && t.boundary.length >= 3) {
          t.boundary.forEach((p) => {
            if (
              p &&
              typeof p.latitude === 'number' &&
              typeof p.longitude === 'number' &&
              Number.isFinite(p.latitude) &&
              Number.isFinite(p.longitude)
            ) {
              allPoints.push({ latitude: p.latitude, longitude: p.longitude });
            }
          });
        } else if (
          t.center &&
          typeof t.center.latitude === 'number' &&
          typeof t.center.longitude === 'number'
        ) {
          allPoints.push({ latitude: t.center.latitude, longitude: t.center.longitude });
        }
      });

      if (allPoints.length === 0) return;
      if (allPoints.length === 1) {
        mapRef.current.animateCamera({ center: allPoints[0], zoom: 18 }, { duration: 450 });
        return;
      }

      mapRef.current.fitToCoordinates(allPoints, {
        edgePadding: { top: 72, right: 64, bottom: 86, left: 64 },
        animated: true,
      });
    }, []);

    const fitTerritories = useCallback(
      (list: TerritoryRecord[]) => {
        if (list.length === 0) return;
        const clusters = clusterTerritoriesByProximity(list, currentUserId, 45);
        if (clusters.length === 0) return;

        const targetCluster = clusters[clusterCursorRef.current % clusters.length];
        clusterCursorRef.current = (clusterCursorRef.current + 1) % clusters.length;
        fitClusterPoints(targetCluster.territories);
      },
      [currentUserId, fitClusterPoints]
    );

    const handleZoom = useCallback(async (delta: number) => {
      if (!mapRef.current) return;
      try {
        const cam = await mapRef.current.getCamera();
        if (typeof cam?.zoom === 'number' && !isNaN(cam.zoom)) {
          const nextZoom = Math.min(20, Math.max(3, cam.zoom + delta));
          mapRef.current.animateCamera({ zoom: nextZoom }, { duration: 220 });
          return;
        }
      } catch {
        // Fallback to region delta scaling if getCamera is unavailable
      }
      const factor = delta > 0 ? 0.5 : 2;
      const cur = regionRef.current;
      const nextRegion: Region = {
        ...cur,
        latitudeDelta: Math.min(60, Math.max(0.001, cur.latitudeDelta * factor)),
        longitudeDelta: Math.min(60, Math.max(0.001, cur.longitudeDelta * factor)),
      };
      regionRef.current = nextRegion;
      mapRef.current.animateToRegion(nextRegion, 220);
    }, []);

    useImperativeHandle(ref, () => ({
      animateTo,
      fitTerritories,
      zoomIn: () => handleZoom(1),
      zoomOut: () => handleZoom(-1),
      invalidateSize: () => {},
    }));

    // Auto-frame owned registered-user territories cleanly without manual zoom controls
    useEffect(() => {
      if (!isMapReady || hasCenteredRef.current) return;
      if (ownedTerritories.length > 0) {
        hasCenteredRef.current = true;
        const clusters = clusterTerritoriesByProximity(ownedTerritories, currentUserId, 45);
        if (currentLocation && clusters.length > 0) {
          const nearby = clusters.find(
            (c) => haversineDistanceKm(currentLocation, c.center) <= 35
          );
          if (nearby) {
            fitClusterPoints(nearby.territories);
            return;
          }
        }
        if (clusters.length > 0) {
          clusterCursorRef.current = clusters.length > 1 ? 1 : 0;
          fitClusterPoints(clusters[0].territories);
        }
      }
    }, [isMapReady, currentLocation, ownedTerritories, currentUserId, fitClusterPoints]);

    const initialRegion: Region = ownedTerritories.length > 0
      ? {
          latitude: ownedTerritories[0].center.latitude,
          longitude: ownedTerritories[0].center.longitude,
          latitudeDelta: 0.0014,
          longitudeDelta: 0.0014,
        }
      : FALLBACK_REGION;

    const paletteMap = buildOpponentPaletteMap(ownedTerritories, currentUserId);
    const pinPositions = computeDisplayPinCoordinates(ownedTerritories, currentUserId);
    const orderedPolygons = [...ownedTerritories].sort((a, b) => {
      const areaA =
        typeof a.areaKm2 === 'number' ? a.areaKm2 : calculatePolygonAreaKm2(a.boundary || []) || 0;
      const areaB =
        typeof b.areaKm2 === 'number' ? b.areaKm2 : calculatePolygonAreaKm2(b.boundary || []) || 0;
      return areaB - areaA;
    });

    return (
      <View style={styles.container}>
        <MapView
          ref={mapRef}
          style={StyleSheet.absoluteFill}
          provider={Platform.OS === 'android' ? PROVIDER_GOOGLE : undefined}
          customMapStyle={DARK_GOOGLE_MAP_STYLE}
          userInterfaceStyle="dark"
          initialRegion={initialRegion}
          onMapReady={() => setIsMapReady(true)}
          onRegionChangeComplete={(r) => {
            regionRef.current = r;
          }}
          onPress={() => {
            if (Date.now() - lastOverlayTapRef.current < 300) return;
            if (!compact) onSelectTerritory(null);
          }}
          toolbarEnabled={false}
          showsUserLocation={false}
          showsMyLocationButton={false}
          showsCompass={false}
          showsBuildings={false}
          showsTraffic={false}
          showsIndoors={false}
          rotateEnabled={!compact}
          scrollEnabled={!compact}
          zoomEnabled={!compact}
          pitchEnabled={false}
          loadingEnabled={true}
          loadingBackgroundColor="#070B1B"
          loadingIndicatorColor={colors.primary}
        >
          {/* Shared Battlefield Organic Polygons + Anchored Geographical Markers */}
          {orderedPolygons.map((t, idx) => {
            const theme = getTerritoryVisualTheme(t, currentUserId, paletteMap);
            if (theme.category === 'unclaimed') {
              return null;
            }
            const isSelected = Boolean(selectedTerritory && selectedTerritory._id === t._id);
            const isMine = theme.category === 'mine';
            const keyBase = t._id || t.cellId || `terr-${idx}`;

            const organicCoords = toOrganicTerritoryCoordinates(t);
            const computedArea =
              typeof t.areaKm2 === 'number'
                ? t.areaKm2
                : calculatePolygonAreaKm2(t.boundary || []);
            const areaLabel = computedArea !== null ? formatTerritoryArea(computedArea) : '';

            const rawName = t.ownerName || t.ownerUsername || 'Runner';
            const shortName = isMine ? 'You' : rawName.trim().split(/\s+/)[0] || rawName;
            const initials = getInitialsFromName(rawName);
            const normalizedRank =
              typeof t.ownerRank === 'string' && t.ownerRank.trim()
                ? t.ownerRank.trim().startsWith('#')
                  ? t.ownerRank.trim()
                  : `#${t.ownerRank.trim()}`
                : '';
            const pinCoord = pinPositions.get(String(t._id || t.cellId)) || t.center;
            const hasCenter =
              pinCoord &&
              typeof pinCoord.latitude === 'number' &&
              typeof pinCoord.longitude === 'number' &&
              Number.isFinite(pinCoord.latitude) &&
              Number.isFinite(pinCoord.longitude);

            const avatarTrackNeeded = Boolean(
              t.ownerAvatarUrl && !loadedAvatars[t.ownerAvatarUrl]
            );

            // Smaller polygons get slightly higher base zIndex so nested borders stay distinct
            const polygonLayerBase = idx * 2 + 1;

            return (
              <React.Fragment key={keyBase}>
                {/* Geographical Closed Polygon Boundaries */}
                {organicCoords.length >= 3 && (
                  <>
                    <Polygon
                      coordinates={organicCoords}
                      holes={[]}
                      strokeColor={isSelected ? 'rgba(255, 255, 255, 0.58)' : theme.glowColor}
                      fillColor="transparent"
                      strokeWidth={isSelected ? 10 : 8}
                      zIndex={isSelected ? 30 : polygonLayerBase}
                      tappable={false}
                    />

                    <Polygon
                      coordinates={organicCoords}
                      holes={[]}
                      strokeColor={isSelected ? '#FFFFFF' : theme.strokeColor}
                      fillColor={theme.fillColor}
                      strokeWidth={isSelected ? 3.5 : isMine ? 3 : 2.5}
                      zIndex={isSelected ? 31 : polygonLayerBase + 1}
                      tappable={!compact}
                      onPress={(ev: any) => {
                        ev?.stopPropagation?.();
                        lastOverlayTapRef.current = Date.now();
                        if (!compact) onSelectTerritory(t);
                      }}
                    />
                  </>
                )}

                {/* Minimal Geographical Player Avatar + Name & Area Badge */}
                {hasCenter && (
                  <Marker
                    coordinate={{
                      latitude: Number(pinCoord.latitude),
                      longitude: Number(pinCoord.longitude),
                    }}
                    anchor={{ x: 0.5, y: 0.45 }}
                    zIndex={isSelected ? 60 : isMine ? 50 : 40 + idx}
                    tracksViewChanges={Boolean(!markersSettled || isSelected || avatarTrackNeeded)}
                    onPress={(ev: any) => {
                      ev?.stopPropagation?.();
                      lastOverlayTapRef.current = Date.now();
                      if (!compact) onSelectTerritory(t);
                    }}
                  >
                    <View collapsable={false} style={styles.playerMarkerRoot}>
                      {normalizedRank === '#1' && !compact ? (
                        <View style={styles.crownMarkerWrap}>
                          <Ionicons name="trophy" size={14} color={colors.gold} />
                        </View>
                      ) : null}

                      <View
                        collapsable={false}
                        style={[
                          styles.playerAvatarRing,
                          {
                            width: compact ? 32 : isMine ? 44 : 38,
                            height: compact ? 32 : isMine ? 44 : 38,
                            borderRadius: compact ? 16 : isMine ? 22 : 19,
                            borderColor: isSelected ? '#FFFFFF' : theme.strokeColor,
                          },
                        ]}
                      >
                        {t.ownerAvatarUrl ? (
                          <Image
                            source={{ uri: t.ownerAvatarUrl }}
                            style={styles.playerAvatarImg}
                            onLoad={() =>
                              setLoadedAvatars((prev) => ({
                                ...prev,
                                [t.ownerAvatarUrl!]: true,
                              }))
                            }
                          />
                        ) : (
                          <Text
                            style={[
                              styles.playerAvatarInitials,
                              { color: isMine ? '#27E8FF' : theme.strokeColor },
                            ]}
                          >
                            {initials}
                          </Text>
                        )}

                        {!compact && normalizedRank ? (
                          <View
                            style={[
                              styles.rankCornerBadge,
                              { borderColor: theme.strokeColor },
                            ]}
                          >
                            <Text
                              style={[
                                styles.rankCornerText,
                                { color: theme.strokeColor },
                              ]}
                            >
                              {normalizedRank}
                            </Text>
                          </View>
                        ) : null}
                      </View>

                      <View
                        collapsable={false}
                        style={[
                          styles.playerLabelPill,
                          compact && styles.playerLabelPillCompact,
                          {
                            backgroundColor: theme.pillBgColor,
                            borderColor: isSelected ? '#FFFFFF' : theme.strokeColor,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.playerLabelText,
                            compact && styles.playerLabelTextCompact,
                            { color: theme.pillTextColor },
                          ]}
                        >
                          {compact
                            ? shortName
                            : areaLabel
                              ? `${shortName} • ${areaLabel}`
                              : shortName}
                        </Text>
                      </View>
                    </View>
                  </Marker>
                )}
              </React.Fragment>
            );
          })}

          {/* Genuine Current User GPS Location Marker (Independent from Territory Ownership Center) */}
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
                zIndex={60}
                title="Your Location"
                description={
                  currentLocation.accuracy
                    ? `GPS Accuracy ±${Math.round(currentLocation.accuracy)}m`
                    : 'Current position'
                }
              >
                <View style={styles.userMarkerWrap}>
                  <View style={styles.userMarkerHalo} />
                  <View style={styles.userMarkerDot}>
                    <Ionicons name="navigate" size={12} color="#FFFFFF" />
                  </View>
                </View>
              </Marker>
            )}
        </MapView>

        {/* Map Initializing / Backend Loading Overlay */}
        {(!isMapReady || isLoadingData) && (
          <View style={styles.loadingOverlay} pointerEvents="none">
            <View style={styles.loadingBadge}>
              <ActivityIndicator size="small" color={colors.primary} />
              <Text style={styles.loadingText}>
                {!isMapReady ? 'Initializing Territory Map...' : 'Syncing Territories...'}
              </Text>
            </View>
          </View>
        )}
      </View>
    );
  }
);

TerritoryMapView.displayName = 'TerritoryMapView';

const styles = StyleSheet.create({
  container: {
    flex: 1,
    width: '100%',
    height: '100%',
    position: 'relative',
    backgroundColor: '#070B1B',
  },
  loadingOverlay: {
    ...StyleSheet.absoluteFill,
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 12,
  },
  loadingBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(16, 22, 45, 0.94)',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#24315E',
    gap: 8,
    ...shadows.md,
  },
  loadingText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#E2E8F0',
  },
  playerMarkerRoot: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
    paddingVertical: 4,
    minWidth: 110,
  },
  crownMarkerWrap: {
    marginBottom: 2,
  },
  playerAvatarRing: {
    borderWidth: 2.5,
    backgroundColor: '#0B1228',
    justifyContent: 'center',
    alignItems: 'center',
    position: 'relative',
  },
  playerAvatarImg: {
    width: '100%',
    height: '100%',
    borderRadius: 999,
  },
  playerAvatarInitials: {
    fontSize: 13,
    fontWeight: '900',
    textAlign: 'center',
    includeFontPadding: false,
  },
  rankCornerBadge: {
    position: 'absolute',
    top: -5,
    right: -5,
    minWidth: 17,
    height: 17,
    borderRadius: 8.5,
    backgroundColor: '#070B1B',
    borderWidth: 1.5,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 3,
  },
  rankCornerText: {
    fontSize: 8.5,
    fontWeight: '900',
    includeFontPadding: false,
  },
  playerLabelPill: {
    marginTop: 4,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 10,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playerLabelPillCompact: {
    marginTop: 2,
    paddingHorizontal: 6,
    paddingVertical: 1.5,
  },
  playerLabelText: {
    fontSize: 10.5,
    fontWeight: '800',
    includeFontPadding: false,
    textAlign: 'center',
  },
  playerLabelTextCompact: {
    fontSize: 9,
  },
  unclaimedMarkerPill: {
    backgroundColor: 'rgba(16, 22, 45, 0.90)',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.55)',
    borderRadius: 10,
    paddingHorizontal: 9,
    paddingVertical: 4,
    alignItems: 'center',
    minWidth: 74,
  },
  unclaimedMarkerTitle: {
    fontSize: 9.5,
    fontWeight: '800',
    color: '#CBD5E1',
    includeFontPadding: false,
  },
  unclaimedMarkerSub: {
    fontSize: 8.5,
    fontWeight: '700',
    color: '#94A3B8',
    marginTop: 1,
    includeFontPadding: false,
  },
  userMarkerWrap: {
    width: 36,
    height: 36,
    justifyContent: 'center',
    alignItems: 'center',
  },
  userMarkerHalo: {
    position: 'absolute',
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(39, 232, 255, 0.24)',
    borderWidth: 1,
    borderColor: 'rgba(39, 232, 255, 0.55)',
  },
  userMarkerDot: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: '#398CFF',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 2,
    borderColor: '#FFFFFF',
  },
});
