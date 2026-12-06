// Unit test suite for RunWars GPS & Territory Capture Engine
const assert = require('assert');

// 1. Test Haversine formula
function toRadians(degrees) {
  return (degrees * Math.PI) / 180;
}

function calculateDistanceKm(coord1, coord2) {
  const EARTH_RADIUS_KM = 6371;
  const dLat = toRadians(coord2.latitude - coord1.latitude);
  const dLng = toRadians(coord2.longitude - coord1.longitude);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(coord1.latitude)) *
      Math.cos(toRadians(coord2.latitude)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_KM * c;
}

// 2. Test Geo Grid
const LAT_STEP = 0.002;
const LNG_STEP = 0.0025;

function latLngToCellId(lat, lng) {
  const latIndex = Math.floor(lat / LAT_STEP);
  const lngIndex = Math.floor(lng / LNG_STEP);
  return `cell_${latIndex}_${lngIndex}`;
}

function getCellDetails(cellId) {
  const parts = cellId.split('_');
  const latIndex = parseInt(parts[1], 10);
  const lngIndex = parseInt(parts[2], 10);

  const minLat = latIndex * LAT_STEP;
  const maxLat = (latIndex + 1) * LAT_STEP;
  const minLng = lngIndex * LNG_STEP;
  const maxLng = (lngIndex + 1) * LNG_STEP;

  return {
    cellId,
    center: {
      latitude: (minLat + maxLat) / 2,
      longitude: (minLng + maxLng) / 2,
    },
    boundary: [
      { latitude: minLat, longitude: minLng },
      { latitude: maxLat, longitude: minLng },
      { latitude: maxLat, longitude: maxLng },
      { latitude: minLat, longitude: maxLng },
      { latitude: minLat, longitude: minLng },
    ],
  };
}

console.log('--- RUNWARS TEST SUITE ---');

// Test 1: Distance Calculation
const p1 = { latitude: 28.6139, longitude: 77.2090 };
const p2 = { latitude: 28.6239, longitude: 77.2090 };
const dist = calculateDistanceKm(p1, p2);
console.log(`[Test 1] 0.01 deg Lat Distance: ${dist.toFixed(3)} km`);
assert(dist > 1.0 && dist < 1.2, 'Distance for 0.01 deg latitude should be ~1.11 km');
console.log('✔ Test 1 Passed: Haversine distance verified.');

// Test 2: Grid Cell Determinism
const cellA = latLngToCellId(28.6139, 77.2090);
const cellB = latLngToCellId(28.61395, 77.20905);
const cellC = latLngToCellId(28.6200, 77.2150);
console.log(`[Test 2] Point A Cell: ${cellA}`);
console.log(`[Test 2] Point B Cell: ${cellB}`);
console.log(`[Test 2] Point C Cell: ${cellC}`);
assert.strictEqual(cellA, cellB, 'Points within same block must resolve to identical cellId');
assert.notStrictEqual(cellA, cellC, 'Distant points must resolve to distinct cellIds');
console.log('✔ Test 2 Passed: Deterministic geospatial cell mapping verified.');

// Test 3: Cell Polygon Geometry
const cellDetails = getCellDetails(cellA);
assert.strictEqual(cellDetails.boundary.length, 5, 'Boundary polygon must have 5 coordinates (closed loop)');
assert(cellDetails.center.latitude > 28.0 && cellDetails.center.latitude < 29.0);
console.log('✔ Test 3 Passed: Cell polygon geometry verified.');

// Test 4: Traversed Cells Extraction
const route = [
  { latitude: 28.6139, longitude: 77.2090 },
  { latitude: 28.6150, longitude: 77.2095 },
  { latitude: 28.6170, longitude: 77.2110 },
  { latitude: 28.6190, longitude: 77.2125 },
];
const visitedCells = new Set();
route.forEach(pt => visitedCells.add(latLngToCellId(pt.latitude, pt.longitude)));
console.log(`[Test 4] Traversed Cells Count: ${visitedCells.size}`);
assert(visitedCells.size >= 2, 'Route should traverse multiple distinct sector cells');
console.log('✔ Test 4 Passed: Multi-cell traversal verified.');

console.log('====================================');
console.log('ALL RUNWARS UNIT TESTS PASSED (4/4)!');
console.log('====================================');
