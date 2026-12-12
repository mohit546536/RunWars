import {
  DEFAULT_TERRITORY_CLUSTER_GAP_KM,
  buildClusterFrameCoordinates,
  calculateTerritoryAreaKm2,
  clusterTerritoriesByProximity,
  computeDisplayPinCoordinates,
  computeNonOverlappingTerritoryLayouts,
  formatTerritoryArea,
  getTerritoryPolygonParts,
  sortAndRankTerritoryLeaderboard,
  toOrganicPolygonParts,
} from '../src/utils/territory';

const assert = Object.assign(
  (condition: unknown, message?: string) => {
    if (!condition) {
      throw new Error(message || 'Assertion failed');
    }
  },
  {
    strictEqual(actual: unknown, expected: unknown, message?: string) {
      if (actual !== expected) {
        throw new Error(
          `${message ? `${message}: ` : ''}Expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`
        );
      }
    },
    deepStrictEqual(actual: unknown, expected: unknown, message?: string) {
      if (JSON.stringify(actual) !== JSON.stringify(expected)) {
        throw new Error(
          `${message ? `${message}: ` : ''}Expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`
        );
      }
    },
  }
);

console.log('--- RUNWARS MOBILE TERRITORY & LEADERBOARD TESTS ---');
let passed = 0;

function check(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`✅ [PASS] ${name}`);
}

check('1. GeoJSON [lng, lat] converts accurately to Google Maps/Leaflet { latitude, longitude } & preserves MultiPolygon parts', () => {
  const sampleTerritory: any = {
    _id: 't_multi',
    cellId: 'user_multi',
    ownerId: 'u_multi',
    ownerName: 'Mohit Pawar',
    center: { latitude: 23.2558, longitude: 77.4303 },
    boundary: [],
    geometry: {
      type: 'MultiPolygon',
      coordinates: [
        [
          [
            [77.428, 23.254],
            [77.432, 23.254],
            [77.432, 23.258],
            [77.428, 23.258],
            [77.428, 23.254],
          ],
          [
            [77.4295, 23.2555],
            [77.4305, 23.2555],
            [77.4305, 23.2565],
            [77.4295, 23.2565],
            [77.4295, 23.2555],
          ],
        ],
        [
          [
            [77.435, 23.262],
            [77.436, 23.262],
            [77.436, 23.263],
            [77.435, 23.263],
            [77.435, 23.262],
          ],
        ],
      ],
    },
  };

  const parts = getTerritoryPolygonParts(sampleTerritory);
  assert.strictEqual(parts.length, 2, 'Must extract both disconnected MultiPolygon islands');
  assert.strictEqual(parts[0].coordinates[0].latitude, 23.254);
  assert.strictEqual(parts[0].coordinates[0].longitude, 77.428);
  assert.strictEqual(parts[0].holes.length, 1, 'Interior conquered hole must be extracted cleanly');

  const organicParts = toOrganicPolygonParts(sampleTerritory);
  assert.strictEqual(organicParts.length, 2);
  // Part 0 has an interior hole -> preserves un-shrunk carved rings so hole never crosses outer boundary on Android
  assert.strictEqual(organicParts[0].holes.length, 1);
  // Part 1 has no hole -> gets smoothed outline with valid finite coords & empty holes array
  assert(organicParts[1].coordinates.length >= 6);
  assert.strictEqual(organicParts[1].holes.length, 0);

  const area = calculateTerritoryAreaKm2(sampleTerritory);
  assert(area !== null && area > 0.15 && area < 0.25, `Unexpected MultiPolygon area: ${area}`);
  assert(formatTerritoryArea(area).includes('km²'));
});

check('2. Out-of-bounds or invalid holes are dropped safely before Android <Polygon> render', () => {
  const dirtyHoleTerritory: any = {
    _id: 't_bad_hole',
    cellId: 'user_bad',
    ownerId: 'u_bad',
    center: { latitude: 23.255, longitude: 77.43 },
    boundary: [],
    geometry: {
      type: 'MultiPolygon',
      coordinates: [
        [
          [
            [77.429, 23.254],
            [77.431, 23.254],
            [77.431, 23.256],
            [77.429, 23.256],
            [77.429, 23.254],
          ],
          // Hole located completely OUTSIDE outer polygon (must be discarded safely)
          [
            [77.450, 23.280],
            [77.452, 23.280],
            [77.452, 23.282],
            [77.450, 23.282],
            [77.450, 23.280],
          ],
        ],
      ],
    },
  };

  const safeParts = toOrganicPolygonParts(dirtyHoleTerritory);
  assert.strictEqual(safeParts.length, 1);
  assert.strictEqual(safeParts[0].holes.length, 0, 'Invalid hole outside outer ring must be dropped');
});

check('3. Neighborhood clustering separates distant zones (~15 km) instead of zooming out city-wide', () => {
  const bhopalTerritories: any[] = [
    {
      _id: 'mohit',
      cellId: 'user_mohit',
      ownerId: 'mohit',
      ownerName: 'Mohit Pawar',
      center: { latitude: 23.2558, longitude: 77.4303 },
      boundary: [
        { latitude: 23.253, longitude: 77.428 },
        { latitude: 23.258, longitude: 77.428 },
        { latitude: 23.258, longitude: 77.432 },
      ],
      areaKm2: 0.2305,
    },
    {
      _id: 'devesh',
      cellId: 'user_devesh',
      ownerId: 'devesh',
      ownerName: 'Devesh Kumar',
      center: { latitude: 23.2627, longitude: 77.4354 },
      boundary: [
        { latitude: 23.2626, longitude: 77.4353 },
        { latitude: 23.2629, longitude: 77.4353 },
        { latitude: 23.2629, longitude: 77.4355 },
      ],
      areaKm2: 0.0001,
    },
    {
      _id: 'yuvraj',
      cellId: 'user_yuvraj',
      ownerId: 'yuvraj',
      ownerName: 'Yuvraj Kumar',
      center: { latitude: 23.1830, longitude: 77.3014 },
      boundary: [
        { latitude: 23.1829, longitude: 77.3012 },
        { latitude: 23.1832, longitude: 77.3012 },
        { latitude: 23.1832, longitude: 77.3016 },
      ],
      areaKm2: 0.0015,
    },
    {
      _id: 'vansh',
      cellId: 'user_vansh',
      ownerId: 'vansh',
      ownerName: 'Vansh Patle',
      center: { latitude: 23.1828, longitude: 77.3014 },
      boundary: [
        { latitude: 23.1827, longitude: 77.3013 },
        { latitude: 23.1829, longitude: 77.3013 },
        { latitude: 23.1829, longitude: 77.3015 },
      ],
      areaKm2: 0.0002,
    },
  ];

  assert.strictEqual(DEFAULT_TERRITORY_CLUSTER_GAP_KM, 3.5);
  const clusters = clusterTerritoriesByProximity(bhopalTerritories, 'mohit');
  assert.strictEqual(clusters.length, 2, '15.4 km apart zones must form 2 distinct battle-zone clusters');
  assert(clusters[0].hasMine, 'Current user cluster must prioritize first');
  assert.strictEqual(clusters[0].territories.length, 2);
  assert.strictEqual(clusters[1].territories.length, 2);

  // Verify collision separation between adjacent street markers (Yuvraj & Vansh 22m apart)
  const pins = computeDisplayPinCoordinates(clusters[1].territories);
  const pYuvraj = pins.get('yuvraj')!;
  const pVansh = pins.get('vansh')!;
  const sepLat = Math.abs(pYuvraj.latitude - pVansh.latitude);
  const sepLng = Math.abs(pYuvraj.longitude - pVansh.longitude);
  assert(
    sepLat >= 0.00035 || sepLng >= 0.00055,
    `Adjacent avatar pills must separate cleanly (got dLat=${sepLat}, dLng=${sepLng})`
  );

  // Verify frame bounding box maintains minimum readable angular span for tiny street clusters
  const layouts = computeNonOverlappingTerritoryLayouts(bhopalTerritories, 'mohit');
  const layoutMap = new Map(layouts.map((l) => [l.key, l]));
  const framePts = buildClusterFrameCoordinates(clusters[1].territories, layoutMap);
  const lats = framePts.map((p) => p.latitude);
  const lngs = framePts.map((p) => p.longitude);
  assert(Math.max(...lats) - Math.min(...lats) >= 0.0021);
  assert(Math.max(...lngs) - Math.min(...lngs) >= 0.0021);
});

check('4. Empty territory list yields empty cluster & layout arrays safely', () => {
  assert.deepStrictEqual(clusterTerritoriesByProximity([]), []);
  assert.deepStrictEqual(computeNonOverlappingTerritoryLayouts([]), []);
});

check('5. Mobile Territory Leaderboard ranking sorts strictly by area, deduplicates & computes 1,2,2,4 competition ranks', () => {
  const input: any[] = [
    { userId: 'u4', name: 'Zero Runner', areaKm2: 0, dominanceScore: 900 },
    { userId: 'u2', name: 'Tie A', areaKm2: 0.25, dominanceScore: 100 },
    { userId: 'u1', name: 'Leader', areaKm2: 0.75, dominanceScore: 50 },
    { userId: 'u3', name: 'Tie B', areaKm2: 0.25, dominanceScore: 500 },
    { userId: 'u5', name: 'Fourth Runner', areaKm2: 0.12341, dominanceScore: 800 },
    { userId: 'u2', name: 'Tie A Dup', areaKm2: 0.20, dominanceScore: 100 },
    { userId: 'u6', name: 'Close Fifth vs Fourth', areaKm2: 0.12344, dominanceScore: 10 },
  ];

  const ranked = sortAndRankTerritoryLeaderboard(input);
  assert.strictEqual(ranked.length, 5, 'Must exclude zero-area and deduplicate userIds');
  assert.strictEqual(ranked[0].userId, 'u1');
  assert.strictEqual(ranked[0].rank, 1);

  assert.strictEqual(ranked[1].rank, 2);
  assert.strictEqual(ranked[2].rank, 2);
  assert.strictEqual(ranked[3].userId, 'u6');
  assert.strictEqual(ranked[3].rank, 4);
  assert.strictEqual(ranked[4].userId, 'u5');
  assert.strictEqual(ranked[4].rank, 5);
});

console.log(`\n====================================`);
console.log(`ALL MOBILE TERRITORY & LEADERBOARD TESTS PASSED (${passed}/${passed})!`);
