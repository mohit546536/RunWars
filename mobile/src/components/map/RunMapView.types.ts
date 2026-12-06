import { GpsCoordinate } from '../../utils/location';
import { TerritoryRecord, NearbyRunner } from '../../services/api';

export interface RunMapViewProps {
  currentLocation: GpsCoordinate | null;
  routeCoordinates: GpsCoordinate[];
  isRunning: boolean;
  isPaused: boolean;
  gpsStatus: 'standby' | 'searching' | 'locked' | 'paused' | 'error';
  isFollowingUser: boolean;
  onFollowModeChange: (following: boolean) => void;
  onRecenter: () => void;
  territories?: TerritoryRecord[];
  currentUserId?: string;
  onSelectTerritory?: (territory: TerritoryRecord) => void;
  nearbyRunners?: NearbyRunner[];
  discoveryEnabled?: boolean;
  onToggleDiscovery?: () => void;
}

export interface RunMapViewRef {
  recenter: () => void;
  animateTo: (coords: { latitude: number; longitude: number }, zoom?: number) => void;
}
