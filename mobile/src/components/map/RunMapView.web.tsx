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
  TouchableOpacity,
  Text,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, shadows } from '../../theme/colors';
import { RunMapViewProps, RunMapViewRef } from './RunMapView.types';

export * from './RunMapView.types';

// Default initial location if no GPS fix yet (fallback)
const DEFAULT_LAT = 28.6139;
const DEFAULT_LNG = 77.2090;

const LEAFLET_CSS_URL = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
const LEAFLET_JS_URL = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';

export type MapStyleKey = 'streets' | 'osm' | 'topo';

interface TileProviderDef {
  name: string;
  icon: string;
  url: string;
  options: {
    maxZoom: number;
    subdomains?: string[];
    attribution: string;
  };
}

/**
 * Verified public tile providers that render real roads, streets, and trails
 * with 0 watermarks, 0 blocks, and 100% compliance.
 */
const TILE_PROVIDERS: Record<MapStyleKey, TileProviderDef> = {
  streets: {
    name: 'World Streets',
    icon: 'map',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
    options: {
      maxZoom: 19,
      attribution:
        'Tiles &copy; Esri &mdash; Source: Esri, DeLorme, NAVTEQ, USGS, TomTom',
    },
  },
  osm: {
    name: 'OSM Trails',
    icon: 'trail-sign',
    url: 'https://{s}.tile.openstreetmap.fr/osmfr/{z}/{x}/{y}.png',
    options: {
      maxZoom: 19,
      subdomains: ['a', 'b', 'c'],
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; OSM France',
    },
  },
  topo: {
    name: 'Topographic',
    icon: 'earth',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}',
    options: {
      maxZoom: 19,
      attribution:
        'Tiles &copy; Esri &mdash; Source: Esri, USGS, NOAA',
    },
  },
};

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
      discoveryEnabled = false,
      onToggleDiscovery,
    },
    ref
  ) => {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const leafletMapRef = useRef<any>(null);
    const activeTileLayerRef = useRef<any>(null);
    const runnerMarkerRef = useRef<any>(null);
    const accuracyCircleRef = useRef<any>(null);
    const polylineRef = useRef<any>(null);
    const territoriesLayerRef = useRef<any>(null);
    const nearbyRunnersLayerRef = useRef<any>(null);

    const [selectedStyle, setSelectedStyle] = useState<MapStyleKey>('streets');
    const [isLeafletReady, setIsLeafletReady] = useState(false);
    const [statusToast, setStatusToast] = useState<string | null>(null);

    const activeLat = currentLocation?.latitude ?? DEFAULT_LAT;
    const activeLng = currentLocation?.longitude ?? DEFAULT_LNG;

    // Show temporary toast message
    const showToast = useCallback((msg: string) => {
      setStatusToast(msg);
      setTimeout(() => {
        setStatusToast(null);
      }, 5000);
    }, []);

    // 1. Inject Leaflet CSS & JS and custom runner marker styling
    useEffect(() => {
      if (typeof window === 'undefined' || typeof document === 'undefined') return;

      // Inject custom marker animations
      const STYLE_ID = 'runwars-map-custom-styles';
      if (!document.getElementById(STYLE_ID)) {
        const style = document.createElement('style');
        style.id = STYLE_ID;
        style.textContent = `
          @keyframes runwars-radar {
            0% { transform: scale(0.6); opacity: 0.95; }
            70% { transform: scale(2.4); opacity: 0; }
            100% { transform: scale(2.4); opacity: 0; }
          }
          .runwars-marker-wrap {
            position: relative;
            width: 34px;
            height: 34px;
            display: flex;
            align-items: center;
            justify-content: center;
          }
          .runwars-marker-pulse {
            position: absolute;
            width: 32px;
            height: 32px;
            border-radius: 50%;
            background-color: rgba(22, 137, 232, 0.45);
            animation: runwars-radar 2s infinite ease-out;
          }
          .runwars-marker-dot {
            position: relative;
            width: 15px;
            height: 15px;
            border-radius: 50%;
            background-color: #1689E8;
            border: 2.5px solid #FFFFFF;
            box-shadow: 0 2px 8px rgba(0, 0, 0, 0.35);
            z-index: 2;
          }
          .leaflet-container {
            width: 100% !important;
            height: 100% !important;
            background: #E8EEF5 !important;
            font-family: inherit !important;
          }
          .leaflet-control-attribution {
            font-size: 9px !important;
            background: rgba(255, 255, 255, 0.85) !important;
            padding: 2px 6px !important;
            border-top-left-radius: 4px !important;
          }
          .leaflet-tile-pane {
            opacity: 1 !important;
          }
          .runwars-territory-tooltip {
            background-color: #0F172A !important;
            color: #FFFFFF !important;
            border: none !important;
            border-radius: 6px !important;
            padding: 4px 8px !important;
            font-size: 11px !important;
            box-shadow: 0 4px 12px rgba(0,0,0,0.25) !important;
          }
          .runwars-territory-tooltip:before {
            border-top-color: #0F172A !important;
          }
        `;
        document.head.appendChild(style);
      }

      // Inject Leaflet CSS
      const CSS_ID = 'leaflet-css-cdn';
      if (!document.getElementById(CSS_ID)) {
        const link = document.createElement('link');
        link.id = CSS_ID;
        link.rel = 'stylesheet';
        link.href = LEAFLET_CSS_URL;
        link.crossOrigin = '';
        document.head.appendChild(link);
      }

      // Inject Leaflet JS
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
          console.error('[RunWars] Failed to load Leaflet from CDN');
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

    // 2. Initialize Leaflet Map
    useEffect(() => {
      if (!isLeafletReady || !containerRef.current) {
        return;
      }

      const L = (window as any).L;
      if (!L) return;

      // Clean up previous Leaflet instance and reset leaflet container ID
      if (containerRef.current) {
        if (leafletMapRef.current) {
          try {
            leafletMapRef.current.remove();
          } catch (e) {
            // ignore
          }
          leafletMapRef.current = null;
        }
        try {
          delete (containerRef.current as any)._leaflet_id;
          (containerRef.current as any)._leaflet_id = null;
        } catch (e) {}
        containerRef.current.innerHTML = '';
      }

      try {
        const map = L.map(containerRef.current, {
          center: [activeLat, activeLng],
          zoom: 16,
          zoomControl: false,
          attributionControl: true,
        });

        // Add initial verified tile layer (ESRI World Streets default)
        const provider = TILE_PROVIDERS[selectedStyle] || TILE_PROVIDERS.streets;
        const tileLayer = L.tileLayer(provider.url, provider.options);
        tileLayer.addTo(map);
        activeTileLayerRef.current = tileLayer;

        tileLayer.on('tileerror', (err: any) => {
          console.warn('[RunWars] Tile loading issue on provider:', provider.name, err);
        });

        // Add user drag listener to pause follow mode
        map.on('dragstart', () => {
          onFollowModeChange(false);
        });

        // Create LayerGroups for territories and nearby runners
        territoriesLayerRef.current = L.layerGroup().addTo(map);
        nearbyRunnersLayerRef.current = L.layerGroup().addTo(map);

        // Runner pulsing radar marker
        const runnerIcon = L.divIcon({
          className: 'runwars-custom-marker-icon',
          html: `
            <div class="runwars-marker-wrap">
              <div class="runwars-marker-pulse"></div>
              <div class="runwars-marker-dot"></div>
            </div>
          `,
          iconSize: [34, 34],
          iconAnchor: [17, 17],
        });

        const marker = L.marker([activeLat, activeLng], {
          icon: runnerIcon,
          zIndexOffset: 1000,
        }).addTo(map);

        // Accuracy circle
        const accuracyCircle = L.circle([activeLat, activeLng], {
          radius: currentLocation?.accuracy ?? 15,
          color: '#1689E8',
          fillColor: '#1689E8',
          fillOpacity: 0.12,
          weight: 1,
        }).addTo(map);

        // Route Polyline
        const polyline = L.polyline(
          routeCoordinates.map((c) => [c.latitude, c.longitude]),
          {
            color: '#1689E8',
            weight: 5,
            opacity: 0.92,
            lineJoin: 'round',
            lineCap: 'round',
          }
        ).addTo(map);

        leafletMapRef.current = map;
        runnerMarkerRef.current = marker;
        accuracyCircleRef.current = accuracyCircle;
        polylineRef.current = polyline;

        // Invalidate size repeatedly to guarantee edge-to-edge tile rendering
        const resizeTimers = [50, 150, 300, 600, 1000].map((delay) =>
          setTimeout(() => {
            if (leafletMapRef.current) {
              leafletMapRef.current.invalidateSize();
            }
          }, delay)
        );

        const handleResize = () => {
          if (leafletMapRef.current) {
            leafletMapRef.current.invalidateSize();
          }
        };
        window.addEventListener('resize', handleResize);

        let resizeObserver: any = null;
        if (typeof ResizeObserver !== 'undefined' && containerRef.current) {
          resizeObserver = new ResizeObserver(() => {
            if (leafletMapRef.current) {
              leafletMapRef.current.invalidateSize();
            }
          });
          resizeObserver.observe(containerRef.current);
        }

        // Warm-center map with browser geolocation if no position yet
        if (!currentLocation && typeof navigator !== 'undefined' && navigator.geolocation) {
          navigator.geolocation.getCurrentPosition(
            (pos) => {
              if (leafletMapRef.current) {
                leafletMapRef.current.setView(
                  [pos.coords.latitude, pos.coords.longitude],
                  16
                );
                if (runnerMarkerRef.current) {
                  runnerMarkerRef.current.setLatLng([
                    pos.coords.latitude,
                    pos.coords.longitude,
                  ]);
                }
                if (accuracyCircleRef.current) {
                  accuracyCircleRef.current.setLatLng([
                    pos.coords.latitude,
                    pos.coords.longitude,
                  ]);
                  accuracyCircleRef.current.setRadius(pos.coords.accuracy || 20);
                }
              }
            },
            () => {},
            { timeout: 6000, enableHighAccuracy: true }
          );
        }

        return () => {
          resizeTimers.forEach(clearTimeout);
          window.removeEventListener('resize', handleResize);
          if (resizeObserver) {
            resizeObserver.disconnect();
          }
        };
      } catch (err) {
        console.error('[RunMapView.web] Failed to init Leaflet:', err);
      }

      return () => {
        if (leafletMapRef.current) {
          try {
            leafletMapRef.current.remove();
          } catch (e) {
            // ignore
          }
          leafletMapRef.current = null;
        }
        if (containerRef.current) {
          try {
            delete (containerRef.current as any)._leaflet_id;
            (containerRef.current as any)._leaflet_id = null;
          } catch (e) {}
        }
      };
    }, [isLeafletReady]);

    // 3. Switch Tile Layer dynamically when style changes
    const changeMapStyle = useCallback(
      (newStyle: MapStyleKey) => {
        setSelectedStyle(newStyle);
        const L = (window as any).L;
        if (!L || !leafletMapRef.current) return;

        const map = leafletMapRef.current;
        if (activeTileLayerRef.current) {
          map.removeLayer(activeTileLayerRef.current);
        }

        const provider = TILE_PROVIDERS[newStyle];
        const newLayer = L.tileLayer(provider.url, provider.options);
        newLayer.addTo(map);
        activeTileLayerRef.current = newLayer;

        showToast(`Map Style: ${provider.name}`);
      },
      [showToast]
    );

    // 4. Update Leaflet marker and polyline on GPS updates
    useEffect(() => {
      if (currentLocation) {
        const latLng = [currentLocation.latitude, currentLocation.longitude];

        if (runnerMarkerRef.current) {
          runnerMarkerRef.current.setLatLng(latLng);
        }

        if (accuracyCircleRef.current) {
          accuracyCircleRef.current.setLatLng(latLng);
          if (currentLocation.accuracy) {
            accuracyCircleRef.current.setRadius(currentLocation.accuracy);
          }
        }

        if (isFollowingUser && leafletMapRef.current) {
          leafletMapRef.current.panTo(latLng, { animate: true, duration: 0.5 });
        }
      }

      if (polylineRef.current) {
        polylineRef.current.setLatLngs(
          routeCoordinates.map((c) => [c.latitude, c.longitude])
        );
      }
    }, [currentLocation, routeCoordinates, isFollowingUser]);

    // 5. Render Real Captured Territory Polygons onto Leaflet Map
    useEffect(() => {
      if (!leafletMapRef.current || !territoriesLayerRef.current) {
        return;
      }
      const L = (window as any).L;
      if (!L) return;

      territoriesLayerRef.current.clearLayers();

      (territories || []).forEach((t) => {
        if (!t || !t.boundary) return;
        const isMine = currentUserId && t.ownerId === currentUserId;
        const strokeColor = isMine ? '#1689E8' : '#EA580C';
        const fillColor = isMine ? 'rgba(22, 137, 232, 0.35)' : 'rgba(234, 88, 12, 0.35)';

        let latLngs: [number, number][] = [];
        const rawBoundary: any = t.boundary;
        if (Array.isArray(rawBoundary)) {
          latLngs = rawBoundary
            .filter((b: any) => b && typeof b.latitude === 'number' && typeof b.longitude === 'number' && !isNaN(b.latitude) && !isNaN(b.longitude))
            .map((b: any) => [Number(b.latitude), Number(b.longitude)]);
        } else if (
          rawBoundary &&
          rawBoundary.type === 'Polygon' &&
          Array.isArray(rawBoundary.coordinates) &&
          Array.isArray(rawBoundary.coordinates[0])
        ) {
          latLngs = rawBoundary.coordinates[0]
            .filter((pt: any) => Array.isArray(pt) && typeof pt[1] === 'number' && typeof pt[0] === 'number')
            .map((pt: any) => [Number(pt[1]), Number(pt[0])]);
        }

        if (latLngs.length < 3) return;

        const polygon = L.polygon(latLngs, {
          color: strokeColor,
          fillColor: fillColor,
          fillOpacity: 0.35,
          weight: 2,
        });

        polygon.bindTooltip(
          `<strong>${t.ownerName || t.ownerUsername || 'Runner'}</strong><br/>Score: ${t.score || 0} pts • Defenses: ${t.defenseCount || 0}`,
          { className: 'runwars-territory-tooltip', direction: 'top', sticky: true }
        );

        polygon.on('click', () => {
          if (onSelectTerritory) {
            onSelectTerritory(t);
          }
        });

        polygon.addTo(territoriesLayerRef.current);
      });
    }, [territories, currentUserId, onSelectTerritory]);

    // 6. Render Opt-in Nearby Runners onto Leaflet Map
    useEffect(() => {
      if (!leafletMapRef.current || !nearbyRunnersLayerRef.current) {
        return;
      }
      const L = (window as any).L;
      if (!L) return;

      nearbyRunnersLayerRef.current.clearLayers();

      (nearbyRunners || []).forEach((runner) => {
        if (
          !runner ||
          !runner.coarseLocation ||
          typeof runner.coarseLocation.latitude !== 'number' ||
          typeof runner.coarseLocation.longitude !== 'number'
        ) {
          return;
        }

        const runnerDivIcon = L.divIcon({
          className: 'runwars-nearby-runner-marker',
          html: `
            <div style="background-color: #8B5CF6; width: 30px; height: 30px; border-radius: 15px; border: 2.5px solid #FFFFFF; display: flex; align-items: center; justify-content: center; box-shadow: 0 3px 8px rgba(0,0,0,0.3); color: white; font-size: 14px;">
              🏃
            </div>
          `,
          iconSize: [30, 30],
          iconAnchor: [15, 15],
        });

        const runnerMarker = L.marker(
          [runner.coarseLocation.latitude, runner.coarseLocation.longitude],
          { icon: runnerDivIcon }
        );

        runnerMarker.bindPopup(
          `<strong>${runner.name || 'Runner'}</strong> (@${runner.username || 'runner'})<br/><small style="color: #64748B;">Active nearby • ${runner.distanceKm !== undefined ? Math.round(runner.distanceKm * 1000) + 'm away' : 'in radar'}</small>`
        );

        runnerMarker.addTo(nearbyRunnersLayerRef.current);
      });
    }, [nearbyRunners]);

    // Imperative ref methods (recenter & animateTo)
    useImperativeHandle(ref, () => ({
      recenter: () => {
        if (currentLocation && leafletMapRef.current) {
          leafletMapRef.current.flyTo(
            [currentLocation.latitude, currentLocation.longitude],
            17,
            { duration: 0.6 }
          );
        }
        onRecenter();
      },
      animateTo: (coords, zoom = 17) => {
        if (leafletMapRef.current) {
          leafletMapRef.current.flyTo([coords.latitude, coords.longitude], zoom, {
            duration: 0.6,
          });
        }
      },
    }));

    const handleRecenterClick = () => {
      if (currentLocation && leafletMapRef.current) {
        leafletMapRef.current.flyTo(
          [currentLocation.latitude, currentLocation.longitude],
          17,
          { duration: 0.6 }
        );
      }
      onRecenter();
    };

    return (
      <View style={styles.container}>
        {/* Real Interactive Map Canvas (Leaflet Streets / Google Maps) */}
        <div
          ref={containerRef}
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            width: '100%',
            height: '100%',
            minHeight: '340px',
            zIndex: 1,
          }}
        />

        {/* Loading Overlay */}
        {!isLeafletReady && (
          <View style={styles.loadingOverlay}>
            <ActivityIndicator size="large" color={colors.primary} />
            <Text style={styles.loadingText}>Loading Real Street Tiles...</Text>
          </View>
        )}

        {/* Dynamic Toast / Notice */}
        {statusToast && (
          <View style={styles.toastBanner}>
            <Ionicons name="information-circle" size={16} color="#0369A1" />
            <Text style={styles.toastText}>{statusToast}</Text>
          </View>
        )}

        {/* Top HUD: Style Selector & Info Pill */}
        <View style={styles.topHudBar}>
          <View style={styles.styleSelectorWrap}>
            {(['streets', 'osm', 'topo'] as MapStyleKey[]).map((styleKey) => {
              const item = TILE_PROVIDERS[styleKey];
              const isActive = selectedStyle === styleKey;
              return (
                <TouchableOpacity
                  key={styleKey}
                  style={[styles.styleBtn, isActive && styles.styleBtnActive]}
                  onPress={() => changeMapStyle(styleKey)}
                  activeOpacity={0.8}
                >
                  <Ionicons
                    name={item.icon as any}
                    size={12}
                    color={isActive ? '#FFFFFF' : '#475569'}
                  />
                  <Text
                    style={[
                      styles.styleBtnText,
                      isActive && styles.styleBtnTextActive,
                    ]}
                  >
                    {item.name}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {/* Radar / Nearby Runner Discovery Toggle */}
          {onToggleDiscovery && (
            <TouchableOpacity
              style={[
                styles.discoveryPill,
                discoveryEnabled && styles.discoveryPillActive,
              ]}
              onPress={onToggleDiscovery}
              activeOpacity={0.8}
            >
              <Ionicons
                name={discoveryEnabled ? 'radio' : 'radio-outline'}
                size={12}
                color={discoveryEnabled ? '#FFFFFF' : '#64748B'}
              />
              <Text
                style={[
                  styles.discoveryText,
                  discoveryEnabled && styles.discoveryTextActive,
                ]}
              >
                {discoveryEnabled ? 'Radar On' : 'Radar Off'}
              </Text>
            </TouchableOpacity>
          )}

          {/* Map Info Pill */}
          <TouchableOpacity
            style={styles.engineToggleBtn}
            onPress={() => {
              showToast('Live Street Map active on Web • Native Google Maps active in Android APK');
            }}
            activeOpacity={0.8}
          >
            <Ionicons name="map-outline" size={11} color="#475569" style={{ marginRight: 3 }} />
            <Text style={styles.engineToggleText}>Live Street Map</Text>
          </TouchableOpacity>
        </View>

        {/* Compass Badge (Top Left) */}
        <View style={styles.compassBadge}>
          <Ionicons name="compass-outline" size={18} color="#64748B" />
          <Text style={styles.compassText}>N</Text>
        </View>

        {/* Floating Controls: Recenter & Zoom (Top Right) */}
        <View style={styles.mapFloatingControls}>
          <TouchableOpacity
            style={[styles.floatingBtn, isFollowingUser && styles.floatingBtnActive]}
            onPress={handleRecenterClick}
            activeOpacity={0.8}
            accessibilityLabel="Recenter map"
          >
            <Ionicons
              name={isFollowingUser ? 'locate' : 'locate-outline'}
              size={22}
              color={isFollowingUser ? colors.primary : '#475569'}
            />
          </TouchableOpacity>

          {/* Quick Zoom Buttons for Web */}
          <TouchableOpacity
            style={[styles.floatingBtn, { marginTop: 8 }]}
            onPress={() => {
              leafletMapRef.current?.zoomIn();
            }}
            activeOpacity={0.8}
          >
            <Ionicons name="add" size={20} color="#475569" />
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.floatingBtn, { marginTop: 4 }]}
            onPress={() => {
              leafletMapRef.current?.zoomOut();
            }}
            activeOpacity={0.8}
          >
            <Ionicons name="remove" size={20} color="#475569" />
          </TouchableOpacity>
        </View>

        {/* Follow Mode Paused Banner */}
        {!isFollowingUser && isRunning && (
          <TouchableOpacity
            style={styles.followResumePill}
            onPress={handleRecenterClick}
            activeOpacity={0.85}
          >
            <Ionicons name="refresh" size={13} color="#FFFFFF" />
            <Text style={styles.followResumeText}>
              Follow Mode Paused • Tap to Recenter
            </Text>
          </TouchableOpacity>
        )}

        {/* Live GPS Coordinates & Territory Status Bottom Badge */}
        <View style={styles.mapBadgeBottom}>
          <Ionicons
            name={isRunning ? 'navigate-circle' : 'location'}
            size={14}
            color={colors.primary}
          />
          <Text style={styles.mapBadgeText}>
            {isRunning
              ? `${routeCoordinates.length} GPS points | ${currentLocation ? `${currentLocation.latitude.toFixed(5)}, ${currentLocation.longitude.toFixed(5)}` : 'Fixing position...'}`
              : `${territories.length} Territories in Sector | ${currentLocation ? `${currentLocation.latitude.toFixed(4)}, ${currentLocation.longitude.toFixed(4)}` : 'Map Ready'}`}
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
    minHeight: 340,
    width: '100%',
    height: '100%',
    overflow: 'hidden',
  },
  loadingOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: '#F8FAFC',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 20,
  },
  loadingText: {
    marginTop: 10,
    fontSize: 13,
    fontWeight: '600',
    color: '#64748B',
  },
  topHudBar: {
    position: 'absolute',
    top: 14,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    zIndex: 15,
  },
  styleSelectorWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 3,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    ...shadows.sm,
  },
  styleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 14,
    marginHorizontal: 1,
  },
  styleBtnActive: {
    backgroundColor: colors.primary,
  },
  styleBtnText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#475569',
    marginLeft: 4,
  },
  styleBtnTextActive: {
    color: '#FFFFFF',
  },
  discoveryPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    paddingHorizontal: 9,
    paddingVertical: 6,
    marginLeft: 6,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    ...shadows.sm,
  },
  discoveryPillActive: {
    backgroundColor: '#7C3AED',
    borderColor: '#6D28D9',
  },
  discoveryText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#475569',
    marginLeft: 4,
  },
  discoveryTextActive: {
    color: '#FFFFFF',
  },
  engineBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    ...shadows.sm,
  },
  engineText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#334155',
    marginLeft: 6,
  },
  engineToggleBtn: {
    backgroundColor: '#0F172A',
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 14,
    marginLeft: 6,
    ...shadows.sm,
  },
  engineToggleText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  toastBanner: {
    position: 'absolute',
    top: 52,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#E0F2FE',
    borderWidth: 1,
    borderColor: '#BAE6FD',
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 7,
    zIndex: 25,
    maxWidth: '90%',
    ...shadows.md,
  },
  toastText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#0369A1',
    marginLeft: 6,
  },
  compassBadge: {
    position: 'absolute',
    top: 14,
    left: 14,
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#FFFFFF',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 10,
    ...shadows.sm,
  },
  compassText: {
    fontSize: 8,
    fontWeight: '900',
    color: colors.primary,
    position: 'absolute',
    top: 3,
  },
  mapFloatingControls: {
    position: 'absolute',
    top: 14,
    right: 14,
    zIndex: 15,
  },
  floatingBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: '#FFFFFF',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    ...shadows.md,
  },
  floatingBtnActive: {
    borderColor: colors.primary,
    backgroundColor: '#F0F9FF',
  },
  followResumePill: {
    position: 'absolute',
    top: 86,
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
