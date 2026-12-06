import React, { useRef, useEffect, useState } from 'react';
import { View, StyleSheet, Text, ActivityIndicator } from 'react-native';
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

export const ActivityRouteMap: React.FC<ActivityRouteMapProps> = ({
  routeCoordinates = [],
  style,
  sectorTag,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const leafletMapRef = useRef<any>(null);
  const [isLeafletReady, setIsLeafletReady] = useState(false);

  const hasRoute = Array.isArray(routeCoordinates) && routeCoordinates.length >= 2;
  const startCoord = hasRoute ? routeCoordinates[0] : null;
  const endCoord = hasRoute ? routeCoordinates[routeCoordinates.length - 1] : null;

  // Load Leaflet JS & CSS dynamically if needed
  useEffect(() => {
    if (typeof window === 'undefined') return;

    if ((window as any).L) {
      setIsLeafletReady(true);
      return;
    }

    const CSS_ID = 'leaflet-css-cdn';
    if (!document.getElementById(CSS_ID)) {
      const link = document.createElement('link');
      link.id = CSS_ID;
      link.rel = 'stylesheet';
      link.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
      document.head.appendChild(link);
    }

    const JS_ID = 'leaflet-js-cdn';
    if (!document.getElementById(JS_ID)) {
      const script = document.createElement('script');
      script.id = JS_ID;
      script.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
      script.onload = () => setIsLeafletReady(true);
      document.head.appendChild(script);
    } else {
      const existing = document.getElementById(JS_ID) as HTMLScriptElement;
      existing.addEventListener('load', () => setIsLeafletReady(true));
    }
  }, []);

  useEffect(() => {
    if (!hasRoute || !isLeafletReady || !containerRef.current) return;
    const L = (window as any).L;
    if (!L) return;

    if (leafletMapRef.current) {
      try {
        leafletMapRef.current.remove();
      } catch (e) {
        // ignore
      }
      leafletMapRef.current = null;
    }

    containerRef.current.innerHTML = '';

    try {
      const map = L.map(containerRef.current, {
        center: [startCoord!.latitude, startCoord!.longitude],
        zoom: 15,
        zoomControl: true,
        attributionControl: true,
      });

      // Use verified ESRI World Street Map (0 watermarks!)
      L.tileLayer(
        'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
        {
          maxZoom: 19,
          attribution: 'Tiles &copy; Esri &mdash; Esri, DeLorme, TomTom',
        }
      ).addTo(map);

      const latLngs = routeCoordinates.map((c) => [c.latitude, c.longitude]);
      const polyline = L.polyline(latLngs, {
        color: '#1689E8',
        weight: 5,
        opacity: 0.95,
        lineCap: 'round',
        lineJoin: 'round',
      }).addTo(map);

      // Start Marker
      const startIcon = L.divIcon({
        className: 'runwars-start-pin',
        html: `<div style="background-color: #16A34A; width: 24px; height: 24px; border-radius: 12px; display: flex; align-items: center; justify-content: center; border: 2px solid #FFFFFF; box-shadow: 0 2px 6px rgba(0,0,0,0.35); color: #FFF; font-weight: 800; font-size: 10px;">S</div>`,
        iconSize: [24, 24],
        iconAnchor: [12, 12],
      });
      L.marker([startCoord!.latitude, startCoord!.longitude], {
        icon: startIcon,
        title: 'Start Point',
      }).addTo(map);

      // Finish Marker
      const finishIcon = L.divIcon({
        className: 'runwars-finish-pin',
        html: `<div style="background-color: #DC2626; width: 24px; height: 24px; border-radius: 12px; display: flex; align-items: center; justify-content: center; border: 2px solid #FFFFFF; box-shadow: 0 2px 6px rgba(0,0,0,0.35); color: #FFF; font-weight: 800; font-size: 10px;">F</div>`,
        iconSize: [24, 24],
        iconAnchor: [12, 12],
      });
      L.marker([endCoord!.latitude, endCoord!.longitude], {
        icon: finishIcon,
        title: 'Finish Point',
      }).addTo(map);

      // Fit bounds with padding so complete route is framed
      try {
        const bounds = polyline.getBounds();
        map.fitBounds(bounds, { padding: [35, 35] });
      } catch (e) {
        // ignore
      }

      setTimeout(() => {
        map.invalidateSize();
      }, 150);

      leafletMapRef.current = map;
    } catch (err) {
      console.error('[ActivityRouteMap.web] Init error:', err);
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
    };
  }, [hasRoute, isLeafletReady, routeCoordinates]);

  if (!hasRoute) {
    return (
      <View style={[styles.emptyContainer, style]}>
        <View style={styles.emptyIconCircle}>
          <Ionicons name="map-outline" size={28} color="#94A3B8" />
        </View>
        <Text style={styles.emptyTitle}>No Route Coordinates Saved</Text>
        <Text style={styles.emptySubtitle}>
          This activity does not contain recorded GPS coordinates.
        </Text>
      </View>
    );
  }

  return (
    <View style={[styles.container, style]}>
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
        }}
      />
      {!isLeafletReady && (
        <View style={styles.loadingOverlay}>
          <ActivityIndicator size="small" color={colors.primary} />
        </View>
      )}
      {sectorTag ? (
        <View style={styles.sectorOverlayBadge}>
          <Ionicons name="shield-checkmark" size={12} color={colors.primary} style={{ marginRight: 5 }} />
          <Text style={styles.sectorOverlayText}>{sectorTag}</Text>
        </View>
      ) : (
        <View style={styles.mapBadge}>
          <Ionicons name="git-commit-outline" size={13} color={colors.primary} />
          <Text style={styles.mapBadgeText}>{routeCoordinates.length} GPS Points</Text>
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
  loadingOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: '#0D131F',
    justifyContent: 'center',
    alignItems: 'center',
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
    zIndex: 10,
  },
  sectorOverlayText: {
    color: colors.primary,
    fontSize: 11,
    fontWeight: '800',
  },
  mapBadge: {
    position: 'absolute',
    bottom: 10,
    right: 10,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(17, 22, 34, 0.9)',
    borderRadius: 12,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderWidth: 1,
    borderColor: '#1E293B',
    zIndex: 10,
  },
  mapBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#94A3B8',
    marginLeft: 4,
  },
});
