import { GpsCoordinate } from '../../utils/location';
import { TerritoryRecord } from '../../services/api';
import { EnrichedTerritoryRecord } from '../../utils/territory';

export interface TerritoryMapViewProps {
  currentLocation?: GpsCoordinate | null;
  territories: EnrichedTerritoryRecord[];
  selectedTerritory: EnrichedTerritoryRecord | null;
  currentUserId?: string;
  isLoadingData?: boolean;
  compact?: boolean;
  onSelectTerritory: (territory: EnrichedTerritoryRecord | null) => void;
  onLocatePress?: () => void;
}

export interface TerritoryMapViewRef {
  animateTo: (coords: { latitude: number; longitude: number }, zoom?: number) => void;
  fitTerritories: (territories: TerritoryRecord[]) => void;
  zoomIn: () => void;
  zoomOut: () => void;
  invalidateSize?: () => void;
}
