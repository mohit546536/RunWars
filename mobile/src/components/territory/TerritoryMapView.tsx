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
import MapView, { Marker, Polygon, Polyline, PROVIDER_GOOGLE, Region } from 'react-native-maps';
import { colors, shadows } from '../../theme/colors';
import { TerritoryRecord } from '../../services/api';
import {
  DARK_GOOGLE_MAP_STYLE,
  TerritoryDisplayLayout,
  buildArenaFrameCoordinates,
  buildOpponentPaletteMap,
  buildOwnerFocusCoordinates,
  calculateTerritoryAreaKm2,
  computeArenaTerritoryLayouts,
  formatTerritoryArea,
  getTerritoryVisualTheme,
  planInitialArenaCameraSequence,
  resolveArenaScreenSpaceLabels,
  scheduleArenaCameraSequence,
} from '../../utils/territory';
import { getGenderAvatarAsset, getResolvedAvatarSource, isUploadedImageAvatar } from '../../utils/avatars';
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
      topRankedUserId,
      isScreenFocused = true,
      cameraSequenceTrigger = 0,
      isLoadingData = false,
      compact = false,
      onSelectTerritory,
    },
    ref
  ) => {
    const mapRef = useRef<MapView | null>(null);
    const regionRef = useRef<Region>(FALLBACK_REGION);
    const isMountedRef = useRef(true);
    const isFocusedRef = useRef(isScreenFocused);
    const userInteractedRef = useRef(false);
    const activeSequenceCancelRef = useRef<(() => void) | null>(null);
    const lastOverlayTapRef = useRef(0);

    isFocusedRef.current = isScreenFocused;

    useEffect(() => {
      isMountedRef.current = true;
      return () => {
        isMountedRef.current = false;
        activeSequenceCancelRef.current?.();
        activeSequenceCancelRef.current = null;
      };
    }, []);

    useEffect(() => {
      userInteractedRef.current = false;
    }, [cameraSequenceTrigger]);

    const [isMapReady, setIsMapReady] = useState(false);
    const [loadedAvatars, setLoadedAvatars] = useState<Record<string, boolean>>({});
    const [failedAvatars, setFailedAvatars] = useState<Record<string, boolean>>({});
    const [markersSettled, setMarkersSettled] = useState(false);
    const [viewportSize, setViewportSize] = useState<{ width: number; height: number }>({
      width: 360,
      height: 560,
    });
    const [visibleSpan, setVisibleSpan] = useState<{
      latitudeDelta: number;
      longitudeDelta: number;
    } | null>(null);
    const [measuredLabelSizes, setMeasuredLabelSizes] = useState<
      Record<string, { width: number; height: number }>
    >({});

    // Restrict displayed territories exclusively to genuine registered users' owned land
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

    // Rigid 1:1 polygon arena geometry independent of zoom/viewport so pan/zoom never retriggers camera sequence
    const baseArenaLayouts = React.useMemo(
      () => computeArenaTerritoryLayouts(ownedTerritories, currentUserId, topRankedUserId),
      [ownedTerritories, currentUserId, topRankedUserId]
    );

    // Recalculate screen-space dp label positions dynamically when viewport dimensions or zoom change
    const territoryLayouts = React.useMemo(
      () =>
        resolveArenaScreenSpaceLabels(baseArenaLayouts, currentUserId, {
          widthDp: viewportSize.width,
          heightDp: viewportSize.height,
          spanLatDeg: visibleSpan?.latitudeDelta,
          spanLngDeg: visibleSpan?.longitudeDelta,
          compact,
          measuredLabelSizes,
        }),
      [
        baseArenaLayouts,
        currentUserId,
        viewportSize.width,
        viewportSize.height,
        visibleSpan?.latitudeDelta,
        visibleSpan?.longitudeDelta,
        compact,
        measuredLabelSizes,
      ]
    );

    const layoutByKey = React.useMemo(() => {
      const map = new Map<string, TerritoryDisplayLayout>();
      territoryLayouts.forEach((layout) => {
        map.set(String(layout.territory._id || layout.territory.cellId), layout);
      });
      return map;
    }, [territoryLayouts]);

    // Allow native Android Marker bitmaps enough frames to measure & draw Text/Avatar glyphs
    useEffect(() => {
      setMarkersSettled(false);
      const t = setTimeout(() => setMarkersSettled(true), 1300);
      return () => clearTimeout(t);
    }, [baseArenaLayouts, isMapReady, compact]);

    const cancelAutoSequence = useCallback(() => {
      userInteractedRef.current = true;
      if (activeSequenceCancelRef.current) {
        activeSequenceCancelRef.current();
        activeSequenceCancelRef.current = null;
      }
    }, []);

    useEffect(() => {
      if (selectedTerritory) {
        cancelAutoSequence();
      }
    }, [selectedTerritory, cancelAutoSequence]);

    const animateTo = useCallback(
      (coords: { latitude: number; longitude: number }, zoom = 15) => {
        if (!mapRef.current) return;
        cancelAutoSequence();
        mapRef.current.animateCamera({ center: coords, zoom }, { duration: 450 });
      },
      [cancelAutoSequence]
    );

    const fitFramePoints = useCallback(
      (allPoints: { latitude: number; longitude: number }[], animated = true) => {
        if (!mapRef.current || allPoints.length === 0) return;
        if (allPoints.length === 1) {
          mapRef.current.animateCamera({ center: allPoints[0], zoom: 16.4 }, { duration: animated ? 550 : 0 });
          return;
        }
        mapRef.current.fitToCoordinates(allPoints, {
          edgePadding: compact
            ? { top: 28, right: 24, bottom: 28, left: 24 }
            : { top: 82, right: 64, bottom: 92, left: 64 },
          animated,
        });
      },
      [compact]
    );

    const fitArena = useCallback(() => {
      cancelAutoSequence();
      const pts = buildArenaFrameCoordinates(baseArenaLayouts);
      fitFramePoints(pts, true);
    }, [baseArenaLayouts, fitFramePoints, cancelAutoSequence]);

    const handleZoom = useCallback(
      async (delta: number) => {
        cancelAutoSequence();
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
      },
      [cancelAutoSequence]
    );

    useImperativeHandle(ref, () => ({
      animateTo,
      fitTerritories: fitArena,
      fitArena,
      zoomIn: () => handleZoom(1),
      zoomOut: () => handleZoom(-1),
      cancelAutoSequence,
      invalidateSize: () => {},
    }));

    // Execute unified Arena initial camera sequence (#1 focus -> ~2s -> logged-in user in complete arena)
    useEffect(() => {
      if (!isMapReady || baseArenaLayouts.length === 0) return;

      if (compact) {
        fitFramePoints(buildArenaFrameCoordinates(baseArenaLayouts), false);
        return;
      }

      if (!isScreenFocused) {
        activeSequenceCancelRef.current?.();
        activeSequenceCancelRef.current = null;
        return;
      }

      if (userInteractedRef.current) {
        return;
      }

      let localCancelled = false;
      const plan = planInitialArenaCameraSequence({
        layouts: baseArenaLayouts,
        topRankedUserId,
        currentUserId,
      });

      const cancelTimer = scheduleArenaCameraSequence({
        plan,
        isCancelled: () =>
          localCancelled || !isMountedRef.current || !isFocusedRef.current || userInteractedRef.current,
        onInitialFocus: (initialLayout, isAlreadyRankOne) => {
          const pts = isAlreadyRankOne
            ? buildArenaFrameCoordinates(baseArenaLayouts, initialLayout)
            : buildOwnerFocusCoordinates(initialLayout);
          fitFramePoints(pts, true);
        },
        onDelayedTransition: (targetLayout) => {
          const pts = buildArenaFrameCoordinates(baseArenaLayouts, targetLayout);
          fitFramePoints(pts, true);
        },
      });
      activeSequenceCancelRef.current = cancelTimer;

      return () => {
        localCancelled = true;
        cancelTimer();
        if (activeSequenceCancelRef.current === cancelTimer) {
          activeSequenceCancelRef.current = null;
        }
      };
    }, [
      isMapReady,
      compact,
      isScreenFocused,
      cameraSequenceTrigger,
      baseArenaLayouts,
      topRankedUserId,
      currentUserId,
      fitFramePoints,
    ]);

    const initialRegion: Region =
      baseArenaLayouts.length > 0
        ? {
            latitude: baseArenaLayouts[0].displayCenter.latitude,
            longitude: baseArenaLayouts[0].displayCenter.longitude,
            latitudeDelta: 0.0045,
            longitudeDelta: 0.0045,
          }
        : ownedTerritories.length > 0
          ? {
              latitude: ownedTerritories[0].center.latitude,
              longitude: ownedTerritories[0].center.longitude,
              latitudeDelta: 0.0045,
              longitudeDelta: 0.0045,
            }
          : FALLBACK_REGION;

    const paletteMap = buildOpponentPaletteMap(ownedTerritories, currentUserId);
    const orderedLayouts = [...territoryLayouts].sort(
      (a, b) => (b.areaKm2 ?? 0) - (a.areaKm2 ?? 0)
    );

    return (
      <View
        style={styles.container}
        onLayout={(ev) => {
          const { width, height } = ev.nativeEvent.layout;
          if (width > 0 && height > 0) {
            setViewportSize((prev) =>
              Math.abs(prev.width - width) < 2 && Math.abs(prev.height - height) < 2
                ? prev
                : { width, height }
            );
          }
        }}
      >
        <MapView
          ref={mapRef}
          style={StyleSheet.absoluteFill}
          provider={Platform.OS === 'android' ? PROVIDER_GOOGLE : undefined}
          customMapStyle={DARK_GOOGLE_MAP_STYLE}
          userInterfaceStyle="dark"
          initialRegion={initialRegion}
          onMapReady={() => setIsMapReady(true)}
          onPanDrag={cancelAutoSequence}
          onRegionChangeComplete={(r) => {
            regionRef.current = r;
            if (
              typeof r.latitudeDelta === 'number' &&
              typeof r.longitudeDelta === 'number' &&
              r.latitudeDelta > 0 &&
              r.longitudeDelta > 0
            ) {
              setVisibleSpan((prev) => {
                if (
                  prev &&
                  Math.abs(prev.latitudeDelta - r.latitudeDelta) < r.latitudeDelta * 0.04 &&
                  Math.abs(prev.longitudeDelta - r.longitudeDelta) < r.longitudeDelta * 0.04
                ) {
                  return prev;
                }
                return { latitudeDelta: r.latitudeDelta, longitudeDelta: r.longitudeDelta };
              });
            }
          }}
          onPress={() => {
            if (Date.now() - lastOverlayTapRef.current < 300) return;
            cancelAutoSequence();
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
          {/* Shared Battlefield Non-Overlapping Organic Polygons + Avatar Markers */}
          {orderedLayouts.map((layout, idx) => {
            const t = layout.territory;
            const theme = getTerritoryVisualTheme(t, currentUserId, paletteMap);
            if (theme.category === 'unclaimed') {
              return null;
            }
            const isSelected = Boolean(selectedTerritory && selectedTerritory._id === t._id);
            const isMine = theme.category === 'mine';
            const keyBase = t._id || t.cellId || `terr-${idx}`;

            const polygonParts =
              layout.displayPolygons && layout.displayPolygons.length > 0
                ? layout.displayPolygons
                : layout.displayPolygon.length >= 3
                  ? [{ coordinates: layout.displayPolygon, holes: [] }]
                  : [];
            const computedArea =
              typeof layout.areaKm2 === 'number'
                ? layout.areaKm2
                : calculateTerritoryAreaKm2(t);
            const areaLabel = computedArea !== null ? formatTerritoryArea(computedArea) : '';

            const rawName = t.ownerName || t.ownerUsername || 'Runner';
            const shortName = isMine ? 'You' : rawName.trim().split(/\s+/)[0] || rawName;
            const normalizedRank =
              typeof t.ownerRank === 'string' && t.ownerRank.trim()
                ? t.ownerRank.trim().startsWith('#')
                  ? t.ownerRank.trim()
                  : `#${t.ownerRank.trim()}`
                : '';
            const pinCoord = layout.displayCenter;
            const hasCenter =
              pinCoord &&
              typeof pinCoord.latitude === 'number' &&
              typeof pinCoord.longitude === 'number' &&
              Number.isFinite(pinCoord.latitude) &&
              Number.isFinite(pinCoord.longitude);

            const hasValidRemote =
              isUploadedImageAvatar(t.ownerAvatarUrl) && !failedAvatars[t.ownerAvatarUrl!];
            const avatarSource = hasValidRemote
              ? getResolvedAvatarSource(t.ownerAvatarUrl, t.ownerGender)
              : getGenderAvatarAsset(t.ownerGender);

            const avatarTrackNeeded = Boolean(
              hasValidRemote && t.ownerAvatarUrl && !loadedAvatars[t.ownerAvatarUrl]
            );

            // Smaller polygons get slightly higher base zIndex so nested borders stay distinct
            const polygonLayerBase = idx * 2 + 1;

            return (
              <React.Fragment key={keyBase}>
                {/* Geographical Closed MultiPolygon Boundaries */}
                {polygonParts.map((polyPart, partIdx) => (
                  <React.Fragment key={`${keyBase}-part-${partIdx}`}>
                    <Polygon
                      coordinates={polyPart.coordinates}
                      holes={polyPart.holes.length > 0 ? polyPart.holes : undefined}
                      strokeColor={isSelected ? 'rgba(255, 255, 255, 0.72)' : theme.glowColor}
                      fillColor="rgba(0, 0, 0, 0)"
                      strokeWidth={isSelected ? 11 : 8.5}
                      zIndex={isSelected ? 30 : polygonLayerBase}
                      tappable={false}
                    />

                    <Polygon
                      coordinates={polyPart.coordinates}
                      holes={polyPart.holes.length > 0 ? polyPart.holes : undefined}
                      strokeColor={isSelected ? '#FFFFFF' : theme.strokeColor}
                      fillColor={theme.fillColor}
                      strokeWidth={isSelected ? 4 : isMine ? 3.2 : 2.8}
                      zIndex={isSelected ? 31 : polygonLayerBase + 1}
                      tappable={!compact}
                      onPress={(ev: any) => {
                        ev?.stopPropagation?.();
                        lastOverlayTapRef.current = Date.now();
                        cancelAutoSequence();
                        if (!compact) onSelectTerritory(t);
                      }}
                    />
                  </React.Fragment>
                ))}

                {/* Dashed tether + clickable polygon anchor dot when badge was placed outside a small polygon */}
                {hasCenter &&
                  !compact &&
                  layout.isDisplaced &&
                  layout.polygonAnchor && (
                    <>
                      <Polyline
                        coordinates={[
                          {
                            latitude: Number(layout.polygonAnchor.latitude),
                            longitude: Number(layout.polygonAnchor.longitude),
                          },
                          { latitude: Number(pinCoord.latitude), longitude: Number(pinCoord.longitude) },
                        ]}
                        strokeColor={theme.strokeColor}
                        strokeWidth={1.75}
                        lineDashPattern={[4, 4]}
                        zIndex={38}
                      />
                      <Marker
                        coordinate={{
                          latitude: Number(layout.polygonAnchor.latitude),
                          longitude: Number(layout.polygonAnchor.longitude),
                        }}
                        anchor={{ x: 0.5, y: 0.5 }}
                        zIndex={isSelected ? 58 : 39}
                        tracksViewChanges={!markersSettled || isSelected}
                        onPress={(ev: any) => {
                          ev?.stopPropagation?.();
                          lastOverlayTapRef.current = Date.now();
                          cancelAutoSequence();
                          onSelectTerritory(t);
                        }}
                      >
                        <View collapsable={false} style={styles.polygonAnchorHit}>
                          <View
                            style={[
                              styles.polygonAnchorGlow,
                              { backgroundColor: theme.glowColor },
                            ]}
                          />
                          <View
                            style={[
                              styles.polygonAnchorDot,
                              {
                                backgroundColor: theme.strokeColor,
                                borderColor: isSelected ? '#FFFFFF' : '#070B1B',
                              },
                            ]}
                          />
                        </View>
                      </Marker>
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
                      cancelAutoSequence();
                      if (!compact) onSelectTerritory(t);
                    }}
                  >
                    <View
                      collapsable={false}
                      style={styles.playerMarkerRoot}
                      onLayout={(ev) => {
                        const w = Math.round(ev.nativeEvent.layout.width);
                        const h = Math.round(ev.nativeEvent.layout.height);
                        if (w > 20 && h > 20) {
                          setMeasuredLabelSizes((prev) => {
                            const existing = prev[layout.key];
                            if (
                              existing &&
                              Math.abs(existing.width - w) < 2 &&
                              Math.abs(existing.height - h) < 2
                            ) {
                              return prev;
                            }
                            return { ...prev, [layout.key]: { width: w, height: h } };
                          });
                        }
                      }}
                    >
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
                        <Image
                          source={avatarSource}
                          style={styles.playerAvatarImg}
                          onLoad={() => {
                            if (t.ownerAvatarUrl) {
                              setLoadedAvatars((prev) => ({
                                ...prev,
                                [t.ownerAvatarUrl!]: true,
                              }));
                            }
                          }}
                          onError={() => {
                            if (t.ownerAvatarUrl) {
                              setFailedAvatars((prev) => ({
                                ...prev,
                                [t.ownerAvatarUrl!]: true,
                              }));
                            }
                          }}
                        />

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
                          numberOfLines={1}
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
  polygonAnchorHit: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  polygonAnchorGlow: {
    position: 'absolute',
    width: 20,
    height: 20,
    borderRadius: 10,
    opacity: 0.5,
  },
  polygonAnchorDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    borderWidth: 2,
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
