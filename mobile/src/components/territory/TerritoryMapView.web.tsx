import React, {
  forwardRef,
  useImperativeHandle,
  useRef,
  useEffect,
  useState,
  useCallback,
} from 'react';
import {
  View,
  StyleSheet,
  Text,
  ActivityIndicator,
} from 'react-native';
import { colors, shadows } from '../../theme/colors';
import { TerritoryRecord } from '../../services/api';
import {
  EnrichedTerritoryRecord,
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
import { getGenderAvatarWebUri, getResolvedAvatarWebUri } from '../../utils/avatars';
import { getInitialsFromName } from '../PlayerAvatar';
import { TerritoryMapViewProps, TerritoryMapViewRef } from './TerritoryMapView.types';

export * from './TerritoryMapView.types';

const LEAFLET_CSS_URL = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
const LEAFLET_JS_URL = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';

// Verified public tile provider already used by ActivityRouteMap.web & RunMapView.web (0 API key, 0 watermarks)
const PRIMARY_TILE_URL =
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}';
const PRIMARY_ATTRIBUTION =
  'Tiles &copy; Esri &mdash; Source: Esri, DeLorme, NAVTEQ, USGS, TomTom';

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildTerritoryMarkerHtml(params: {
  territory: EnrichedTerritoryRecord;
  isMine: boolean;
  isUnclaimed: boolean;
  isSelected: boolean;
  strokeColor: string;
  glowColor: string;
  pillBgColor: string;
  pillTextColor: string;
  compact: boolean;
}): string {
  const {
    territory,
    isMine,
    isUnclaimed,
    isSelected,
    strokeColor,
    glowColor,
    pillBgColor,
    pillTextColor,
    compact,
  } = params;

  const computedArea =
    typeof territory.areaKm2 === 'number'
      ? territory.areaKm2
      : calculateTerritoryAreaKm2(territory);
  const areaLabel =
    computedArea !== null ? formatTerritoryArea(computedArea) : '';

  if (isUnclaimed || !territory.ownerId) {
    return '';
  }

  const rawName = territory.ownerName || territory.ownerUsername || 'Runner';
  const shortName = rawName.trim().split(/\s+/)[0] || rawName;
  const displayName = escapeHtml(isMine ? 'You' : shortName);
  const initials = escapeHtml(getInitialsFromName(rawName));
  const avatarSize = compact ? 30 : isMine ? 44 : 38;
  const normalizedRank =
    typeof territory.ownerRank === 'string' && territory.ownerRank.trim()
      ? territory.ownerRank.trim().startsWith('#')
        ? territory.ownerRank.trim()
        : `#${territory.ownerRank.trim()}`
      : '';
  const rankBadgeHtml =
    !compact && normalizedRank
      ? `<span class="rw-rank-badge" style="border-color:${strokeColor};color:${strokeColor};">${escapeHtml(
          normalizedRank
        )}</span>`
      : '';
  const crownHtml =
    !compact && normalizedRank === '#1'
      ? `<div class="rw-crown-badge" aria-hidden="true">👑</div>`
      : '';
  const resolvedAvatarUri = getResolvedAvatarWebUri(
    territory.ownerAvatarUrl,
    territory.ownerGender
  );
  const fallbackGenderUri = getGenderAvatarWebUri(territory.ownerGender);
  const avatarInner = resolvedAvatarUri
    ? `<img src="${escapeHtml(resolvedAvatarUri)}" alt="${displayName}" class="rw-avatar-img" ${
        fallbackGenderUri && fallbackGenderUri !== resolvedAvatarUri
          ? `onerror="this.onerror=null;this.src='${escapeHtml(fallbackGenderUri)}';"`
          : ''
      } />`
    : `<span class="rw-avatar-initials" style="color:${
        isMine ? '#5FF218' : strokeColor
      };">${initials}</span>`;

  const areaPillText = areaLabel ? ` • ${escapeHtml(areaLabel)}` : '';
  const pillHtml = compact
    ? `<div class="rw-label-pill rw-label-pill-compact" style="background:${pillBgColor};color:${pillTextColor};border-color:${strokeColor};">${displayName}</div>`
    : `<div class="rw-label-pill" style="background:${pillBgColor};color:${pillTextColor};border-color:${strokeColor};box-shadow:0 0 12px ${glowColor};">
         <span>${displayName}${areaPillText}</span>
       </div>`;

  return `
    <div class="rw-pin-wrap ${isSelected ? 'rw-pin-selected' : ''}">
      ${crownHtml}
      <div class="rw-avatar-ring" style="width:${avatarSize}px;height:${avatarSize}px;border-color:${
        isSelected ? '#FFFFFF' : strokeColor
      };box-shadow:0 0 ${isSelected ? 20 : 14}px ${glowColor};">
        ${avatarInner}
        ${rankBadgeHtml}
      </div>
      ${pillHtml}
    </div>
  `;
}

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
    const containerRef = useRef<HTMLDivElement | null>(null);
    const leafletMapRef = useRef<any>(null);
    const polygonsLayerRef = useRef<any>(null);
    const markersLayerRef = useRef<any>(null);
    const isMountedRef = useRef(true);
    const isFocusedRef = useRef(isScreenFocused);
    const userInteractedRef = useRef(false);
    const activeSequenceCancelRef = useRef<(() => void) | null>(null);
    const cancelAutoSequenceRef = useRef<() => void>(() => {});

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

    const [isLeafletReady, setIsLeafletReady] = useState(false);
    const [viewportSize, setViewportSize] = useState<{ width: number; height: number }>({
      width: 360,
      height: 560,
    });
    const [visibleSpan, setVisibleSpan] = useState<{
      latitudeDelta: number;
      longitudeDelta: number;
    } | null>(null);

    // Restrict displayed battlefield territories exclusively to genuine registered users' owned land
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

    const baseArenaLayouts = React.useMemo(
      () => computeArenaTerritoryLayouts(ownedTerritories, currentUserId, topRankedUserId),
      [ownedTerritories, currentUserId, topRankedUserId]
    );

    const territoryLayouts = React.useMemo(
      () =>
        resolveArenaScreenSpaceLabels(baseArenaLayouts, currentUserId, {
          widthDp: viewportSize.width,
          heightDp: viewportSize.height,
          spanLatDeg: visibleSpan?.latitudeDelta,
          spanLngDeg: visibleSpan?.longitudeDelta,
          compact,
        }),
      [
        baseArenaLayouts,
        currentUserId,
        viewportSize.width,
        viewportSize.height,
        visibleSpan?.latitudeDelta,
        visibleSpan?.longitudeDelta,
        compact,
      ]
    );

    const cancelAutoSequence = useCallback(() => {
      userInteractedRef.current = true;
      if (activeSequenceCancelRef.current) {
        activeSequenceCancelRef.current();
        activeSequenceCancelRef.current = null;
      }
    }, []);

    cancelAutoSequenceRef.current = cancelAutoSequence;

    useEffect(() => {
      if (selectedTerritory) {
        cancelAutoSequence();
      }
    }, [selectedTerritory, cancelAutoSequence]);

    const layoutByKey = React.useMemo(() => {
      const map = new Map<string, TerritoryDisplayLayout>();
      territoryLayouts.forEach((layout) => {
        map.set(String(layout.territory._id || layout.territory.cellId), layout);
      });
      return map;
    }, [territoryLayouts]);

    // 1. Inject Leaflet CSS, JS & Dark-themed Territory tile + geographical marker CSS
    useEffect(() => {
      if (typeof window === 'undefined' || typeof document === 'undefined') return;

      const STYLE_ID = 'runwars-territory-leaflet-styles';
      if (!document.getElementById(STYLE_ID)) {
        const style = document.createElement('style');
        style.id = STYLE_ID;
        style.textContent = `
          .runwars-territory-leaflet.leaflet-container {
            width: 100% !important;
            height: 100% !important;
            background: #050708 !important;
            font-family: inherit !important;
            z-index: 1 !important;
            isolation: isolate;
          }
          .runwars-territory-leaflet path.leaflet-interactive {
            cursor: pointer;
          }
          .runwars-territory-leaflet .leaflet-tile-pane {
            filter: invert(94%) hue-rotate(196deg) brightness(78%) contrast(94%) saturate(75%);
            opacity: 0.92 !important;
          }
          .runwars-territory-leaflet .leaflet-control-attribution {
            font-size: 8.5px !important;
            background: rgba(11, 17, 36, 0.72) !important;
            color: #94A3B8 !important;
            padding: 2px 6px !important;
            border-top-left-radius: 6px !important;
          }
          .runwars-territory-leaflet .leaflet-control-attribution a {
            color: #5FF218 !important;
          }
          .rw-territory-marker-root {
            background: transparent !important;
            border: none !important;
            pointer-events: none !important;
          }
          .rw-pin-wrap {
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            cursor: pointer;
            user-select: none;
            transform: translateY(-4px);
            pointer-events: none;
          }
          .rw-avatar-ring,
          .rw-label-pill {
            pointer-events: auto;
          }
          .rw-pin-selected .rw-label-pill,
          .rw-pin-selected .rw-unclaimed-pill {
            transform: scale(1.06);
          }
          .rw-crown-badge {
            font-size: 13px;
            line-height: 14px;
            margin-bottom: 2px;
            filter: drop-shadow(0 0 6px rgba(255, 212, 71, 0.9));
          }
          .rw-avatar-ring {
            position: relative;
            border-radius: 999px;
            border: 3px solid #5FF218;
            background: #0B1228;
            display: flex;
            align-items: center;
            justify-content: center;
            overflow: visible;
          }
          .rw-avatar-img {
            width: 100%;
            height: 100%;
            border-radius: 999px;
            object-fit: cover;
          }
          .rw-avatar-initials {
            font-size: 13px;
            font-weight: 900;
            letter-spacing: 0.4px;
          }
          .rw-rank-badge {
            position: absolute;
            top: -5px;
            right: -6px;
            min-width: 18px;
            height: 18px;
            border-radius: 9px;
            background: #050708;
            border: 1.5px solid #5FF218;
            font-size: 9px;
            font-weight: 900;
            display: flex;
            align-items: center;
            justify-content: center;
            padding: 0 3px;
          }
          .rw-label-pill {
            margin-top: 4px;
            padding: 2px 8px;
            border-radius: 10px;
            border: 1.5px solid #27E8FF;
            font-size: 10px;
            font-weight: 800;
            white-space: nowrap;
            box-shadow: 0 2px 8px rgba(0, 0, 0, 0.55);
          }
          .rw-label-pill-compact {
            margin-top: 2px;
            padding: 1px 6px;
            font-size: 9px;
          }
          @media (forced-colors: active) {
            .rw-avatar-ring,
            .rw-label-pill {
              border-color: CanvasText !important;
              background: Canvas !important;
              color: CanvasText !important;
            }
          }
          .rw-unclaimed-pill {
            display: flex;
            flex-direction: column;
            align-items: center;
            background: rgba(16, 22, 45, 0.88);
            border: 1px solid rgba(148, 163, 184, 0.55);
            border-radius: 10px;
            padding: 3px 8px;
            box-shadow: 0 2px 6px rgba(0, 0, 0, 0.45);
          }
          .rw-unclaimed-title {
            font-size: 9.5px;
            font-weight: 800;
            color: #CBD5E1;
            white-space: nowrap;
          }
          .rw-unclaimed-sub {
            font-size: 8.5px;
            font-weight: 700;
            color: #94A3B8;
            white-space: nowrap;
          }
        `;
        document.head.appendChild(style);
      }

      const CSS_ID = 'leaflet-css-cdn';
      if (!document.getElementById(CSS_ID)) {
        const link = document.createElement('link');
        link.id = CSS_ID;
        link.rel = 'stylesheet';
        link.href = LEAFLET_CSS_URL;
        link.crossOrigin = '';
        document.head.appendChild(link);
      }

      const JS_ID = 'leaflet-js-cdn';
      if ((window as any).L) {
        setIsLeafletReady(true);
      } else if (!document.getElementById(JS_ID)) {
        const script = document.createElement('script');
        script.id = JS_ID;
        script.src = LEAFLET_JS_URL;
        script.crossOrigin = '';
        script.async = true;
        script.onload = () => setIsLeafletReady(true);
        script.onerror = () => {
          console.error('[TerritoryMapView.web] Failed to load Leaflet JS from CDN');
        };
        document.head.appendChild(script);
      } else {
        const existing = document.getElementById(JS_ID) as HTMLScriptElement;
        if ((window as any).L) {
          setIsLeafletReady(true);
        } else {
          existing.addEventListener('load', () => setIsLeafletReady(true));
        }
      }
    }, []);

    // 2. Initialize Leaflet dark map + ResizeObserver for edge-to-edge layout
    useEffect(() => {
      if (!isLeafletReady || !containerRef.current) return;
      const L = (window as any).L;
      if (!L) return;

      if (leafletMapRef.current) {
        try {
          leafletMapRef.current.remove();
        } catch {}
        leafletMapRef.current = null;
      }
      try {
        delete (containerRef.current as any)._leaflet_id;
      } catch {}
      containerRef.current.innerHTML = '';

      const initialLat =
        ownedTerritories[0]?.center.latitude ?? currentLocation?.latitude ?? 20.5937;
      const initialLng =
        ownedTerritories[0]?.center.longitude ?? currentLocation?.longitude ?? 78.9629;
      const initialZoom = ownedTerritories.length > 0 ? 16 : 5;

      const map = L.map(containerRef.current, {
        center: [initialLat, initialLng],
        zoom: initialZoom,
        maxZoom: 20,
        zoomControl: false,
        attributionControl: !compact,
        dragging: !compact,
        scrollWheelZoom: !compact,
        doubleClickZoom: !compact,
        boxZoom: !compact,
        keyboard: !compact,
      });

      const primaryLayer = L.tileLayer(PRIMARY_TILE_URL, {
        maxNativeZoom: 17,
        maxZoom: 20,
        attribution: PRIMARY_ATTRIBUTION,
      });
      primaryLayer.addTo(map);

      const syncViewportMetrics = () => {
        const el = containerRef.current;
        const m = leafletMapRef.current;
        if (!m || !el) return;
        if (el.clientWidth > 0 && el.clientHeight > 0) {
          setViewportSize((prev) =>
            Math.abs(prev.width - el.clientWidth) < 2 && Math.abs(prev.height - el.clientHeight) < 2
              ? prev
              : { width: el.clientWidth, height: el.clientHeight }
          );
        }
        try {
          const b = m.getBounds();
          const latDelta = Math.abs(b.getNorth() - b.getSouth());
          const lngDelta = Math.abs(b.getEast() - b.getWest());
          if (latDelta > 0 && lngDelta > 0) {
            setVisibleSpan((prev) => {
              if (
                prev &&
                Math.abs(prev.latitudeDelta - latDelta) < latDelta * 0.04 &&
                Math.abs(prev.longitudeDelta - lngDelta) < lngDelta * 0.04
              ) {
                return prev;
              }
              return { latitudeDelta: latDelta, longitudeDelta: lngDelta };
            });
          }
        } catch {}
      };

      const markInteracted = () => {
        cancelAutoSequenceRef.current();
      };

      let domEl: HTMLDivElement | null = null;
      if (!compact) {
        map.on('click', () => {
          cancelAutoSequenceRef.current();
          onSelectTerritory(null);
        });
        map.on('dragstart', markInteracted);
        domEl = containerRef.current;
        domEl?.addEventListener('pointerdown', markInteracted, { passive: true });
        domEl?.addEventListener('wheel', markInteracted, { passive: true });
      }
      map.on('zoomend moveend', syncViewportMetrics);

      polygonsLayerRef.current = L.layerGroup().addTo(map);
      markersLayerRef.current = L.layerGroup().addTo(map);
      leafletMapRef.current = map;

      const invalidate = () => {
        const el = containerRef.current;
        if (!leafletMapRef.current || !el || el.clientWidth <= 0 || el.clientHeight <= 0) {
          return;
        }
        leafletMapRef.current.invalidateSize({ pan: true, animate: false });
        syncViewportMetrics();
      };

      const timers = [50, 150, 350, 750].map((ms) => setTimeout(invalidate, ms));

      let resizeObserver: ResizeObserver | null = null;
      if (typeof ResizeObserver !== 'undefined' && containerRef.current) {
        resizeObserver = new ResizeObserver(() => {
          invalidate();
        });
        resizeObserver.observe(containerRef.current);
      }

      window.addEventListener('resize', invalidate);

      return () => {
        timers.forEach(clearTimeout);
        window.removeEventListener('resize', invalidate);
        if (domEl) {
          domEl.removeEventListener('pointerdown', markInteracted);
          domEl.removeEventListener('wheel', markInteracted);
        }
        if (resizeObserver) {
          resizeObserver.disconnect();
        }
        try {
          map.remove();
        } catch {}
        leafletMapRef.current = null;
      };
    }, [isLeafletReady]);

    const invalidateSize = useCallback(() => {
      const el = containerRef.current;
      if (!leafletMapRef.current || !el || el.clientWidth <= 0 || el.clientHeight <= 0) {
        return;
      }
      leafletMapRef.current.invalidateSize({ pan: true, animate: false });
    }, []);

    const animateTo = useCallback(
      (coords: { latitude: number; longitude: number }, zoom = 15) => {
        cancelAutoSequence();
        if (leafletMapRef.current) {
          leafletMapRef.current.invalidateSize({ pan: true, animate: false });
          leafletMapRef.current.flyTo([coords.latitude, coords.longitude], zoom, { duration: 0.45 });
        }
      },
      [cancelAutoSequence]
    );

    const fitFrameBounds = useCallback(
      (framePoints: { latitude: number; longitude: number }[], animate = true) => {
        const L = (window as any).L;
        if (!L || !leafletMapRef.current || framePoints.length === 0) return;
        leafletMapRef.current.invalidateSize({ pan: true, animate: false });

        const allPts: [number, number][] = framePoints.map((p) => [p.latitude, p.longitude]);
        if (allPts.length === 1) {
          leafletMapRef.current.flyTo(allPts[0], 16.4, { duration: animate ? 0.55 : 0 });
        } else {
          leafletMapRef.current.fitBounds(L.latLngBounds(allPts), {
            padding: compact ? [24, 24] : [74, 74],
            maxZoom: 17.5,
            animate,
          });
        }
      },
      [compact]
    );

    const fitArena = useCallback(() => {
      cancelAutoSequence();
      fitFrameBounds(buildArenaFrameCoordinates(baseArenaLayouts), true);
    }, [baseArenaLayouts, fitFrameBounds, cancelAutoSequence]);

    useImperativeHandle(ref, () => ({
      animateTo,
      fitTerritories: fitArena,
      fitArena,
      zoomIn: () => {
        cancelAutoSequence();
        leafletMapRef.current?.zoomIn();
      },
      zoomOut: () => {
        cancelAutoSequence();
        leafletMapRef.current?.zoomOut();
      },
      cancelAutoSequence,
      invalidateSize,
    }));

    // Execute unified Arena initial camera sequence (#1 focus -> ~2s -> logged-in user in complete arena)
    useEffect(() => {
      if (!isLeafletReady || !leafletMapRef.current || baseArenaLayouts.length === 0) return;

      if (compact) {
        fitFrameBounds(buildArenaFrameCoordinates(baseArenaLayouts), false);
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
          fitFrameBounds(pts, true);
        },
        onDelayedTransition: (targetLayout) => {
          const pts = buildArenaFrameCoordinates(baseArenaLayouts, targetLayout);
          fitFrameBounds(pts, true);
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
      isLeafletReady,
      compact,
      isScreenFocused,
      cameraSequenceTrigger,
      baseArenaLayouts,
      topRankedUserId,
      currentUserId,
      fitFrameBounds,
    ]);

    // 3. Render smooth geographical polygons & player avatar markers
    useEffect(() => {
      const L = (window as any).L;
      if (
        !isLeafletReady ||
        !L ||
        !leafletMapRef.current ||
        !polygonsLayerRef.current ||
        !markersLayerRef.current
      ) {
        return;
      }

      polygonsLayerRef.current.clearLayers();
      markersLayerRef.current.clearLayers();

      const paletteMap = buildOpponentPaletteMap(ownedTerritories, currentUserId);
      const orderedLayouts = [...territoryLayouts].sort(
        (a, b) => (b.areaKm2 ?? 0) - (a.areaKm2 ?? 0)
      );

      orderedLayouts.forEach((layout) => {
        const t = layout.territory;
        const theme = getTerritoryVisualTheme(t, currentUserId, paletteMap);
        if (theme.category === 'unclaimed') {
          return;
        }
        const isSelected = Boolean(selectedTerritory && selectedTerritory._id === t._id);
        const isMine = theme.category === 'mine';

        const polygonParts =
          layout.displayPolygons && layout.displayPolygons.length > 0
            ? layout.displayPolygons
            : layout.displayPolygon.length >= 3
              ? [{ coordinates: layout.displayPolygon, holes: [] }]
              : [];

        polygonParts.forEach((polyPart) => {
          const outerLatLngs = polyPart.coordinates.map((p) => [p.latitude, p.longitude]);
          const holeLatLngs = polyPart.holes.map((h) => h.map((p) => [p.latitude, p.longitude]));
          const leafletRings = holeLatLngs.length > 0 ? [outerLatLngs, ...holeLatLngs] : outerLatLngs;

          // Outer glow halo polygon
          L.polygon(outerLatLngs, {
            color: isSelected ? '#FFFFFF' : theme.glowColor,
            weight: isSelected ? 12 : 9,
            opacity: isSelected ? 0.65 : 0.48,
            fill: false,
            lineJoin: 'round',
            interactive: false,
          }).addTo(polygonsLayerRef.current);

          // Primary bright stroke + translucent colored fill (supporting MultiPolygon islands & holes)
          const poly = L.polygon(leafletRings, {
            color: isSelected ? '#FFFFFF' : theme.strokeColor,
            weight: isSelected ? 4 : isMine ? 3.2 : 2.8,
            fillColor: theme.strokeColor,
            fillOpacity: isMine ? 0.28 : 0.25,
            lineJoin: 'round',
            interactive: !compact,
          });

          if (!compact) {
            poly.on('click', (ev: any) => {
              L.DomEvent.stopPropagation(ev);
              cancelAutoSequence();
              onSelectTerritory(t);
            });
          }

          poly.addTo(polygonsLayerRef.current);
        });

        // Player avatar + minimal name & area pill anchored inside territory (non-overlapping)
        const pinCoord = layout.displayCenter;
        if (
          pinCoord &&
          typeof pinCoord.latitude === 'number' &&
          typeof pinCoord.longitude === 'number'
        ) {
          if (
            !compact &&
            layout.isDisplaced &&
            layout.polygonAnchor
          ) {
            L.polyline(
              [
                [layout.polygonAnchor.latitude, layout.polygonAnchor.longitude],
                [pinCoord.latitude, pinCoord.longitude],
              ],
              {
                color: theme.strokeColor,
                weight: 1.75,
                dashArray: '4 4',
                opacity: 0.82,
                interactive: false,
              }
            ).addTo(polygonsLayerRef.current);

            const anchorDot = L.circleMarker(
              [layout.polygonAnchor.latitude, layout.polygonAnchor.longitude],
              {
                radius: 5.5,
                color: isSelected ? '#FFFFFF' : '#050708',
                weight: 2,
                fillColor: theme.strokeColor,
                fillOpacity: 1,
                interactive: true,
              }
            );
            anchorDot.on('click', (ev: any) => {
              L.DomEvent.stopPropagation(ev);
              cancelAutoSequence();
              onSelectTerritory(t);
            });
            anchorDot.addTo(markersLayerRef.current);
          }

          const markerHtml = buildTerritoryMarkerHtml({
            territory: t,
            isMine,
            isUnclaimed: false,
            isSelected,
            strokeColor: theme.strokeColor,
            glowColor: theme.glowColor,
            pillBgColor: theme.pillBgColor,
            pillTextColor: theme.pillTextColor,
            compact,
          });

          if (markerHtml) {
            const divIcon = L.divIcon({
              className: 'rw-territory-marker-root',
              html: markerHtml,
              iconSize: compact ? [90, 56] : [136, 78],
              iconAnchor: compact ? [45, 28] : [68, 39],
            });

            const marker = L.marker([pinCoord.latitude, pinCoord.longitude], {
              icon: divIcon,
              interactive: !compact,
              zIndexOffset: isMine ? 350 : 200,
            });

            if (!compact) {
              marker.on('click', (ev: any) => {
                L.DomEvent.stopPropagation(ev);
                cancelAutoSequence();
                onSelectTerritory(t);
              });
            }

            marker.addTo(markersLayerRef.current);
          }
        }
      });
    }, [
      isLeafletReady,
      ownedTerritories,
      territoryLayouts,
      selectedTerritory,
      currentUserId,
      compact,
      onSelectTerritory,
    ]);

    return (
      <View style={styles.container}>
        <div
          ref={containerRef}
          className="runwars-territory-leaflet"
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            width: '100%',
            height: '100%',
            backgroundColor: '#050708',
            zIndex: 1,
            isolation: 'isolate',
          }}
        />

        {(!isLeafletReady || isLoadingData) && (
          <View style={styles.loadingOverlay} pointerEvents="none">
            <View style={styles.loadingBadge}>
              <ActivityIndicator size="small" color={colors.primary} />
              <Text style={styles.loadingText}>
                {!isLeafletReady ? 'Initializing Territory Map...' : 'Syncing Territories...'}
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
    minHeight: 0,
    position: 'relative',
    backgroundColor: '#070B1B',
    overflow: 'hidden',
  },
  loadingOverlay: {
    ...StyleSheet.absoluteFill,
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 25,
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
});
