const assert = require('assert');
const fs = require('fs');
const path = require('path');

console.log('--- RUNWARS SCREEN INVARIANT TESTS ---');
let passed = 0;

function check(name, fn) {
  fn();
  passed += 1;
  console.log(`✅ [PASS] ${name}`);
}

const territoryScreenSrc = fs.readFileSync(
  path.join(__dirname, '../src/screens/territory/TerritoryScreen.tsx'),
  'utf8'
);
const territoryUtilsSrc = fs.readFileSync(
  path.join(__dirname, '../src/utils/territory.ts'),
  'utf8'
);
const nativeMapSrc = fs.readFileSync(
  path.join(__dirname, '../src/components/territory/TerritoryMapView.tsx'),
  'utf8'
);
const webMapSrc = fs.readFileSync(
  path.join(__dirname, '../src/components/territory/TerritoryMapView.web.tsx'),
  'utf8'
);
const leaderboardScreenSrc = fs.readFileSync(
  path.join(__dirname, '../src/screens/leaderboard/LeaderboardScreen.tsx'),
  'utf8'
);
const profileScreenSrc = fs.readFileSync(
  path.join(__dirname, '../src/screens/profile/ProfileScreen.tsx'),
  'utf8'
);

check('1. Zero zone grouping or zone switcher UI remains in Territory screen or maps', () => {
  for (const [label, src] of [
    ['TerritoryScreen', territoryScreenSrc],
    ['utils/territory', territoryUtilsSrc],
    ['TerritoryMapView', nativeMapSrc],
    ['TerritoryMapView.web', webMapSrc],
  ]) {
    assert(!src.includes('clusterTerritoriesByProximity'), `${label} must not reference clusterTerritoriesByProximity`);
    assert(!src.includes('zoneChip'), `${label} must not reference zoneChip`);
    assert(!src.includes('Zone X'), `${label} must not render Zone X UI`);
    assert(!/Zone\s*\$\{/.test(src), `${label} must not render dynamic Zone labels`);
  }
});

check('2. Leaderboard & Profile remove zone count labels while Territory renders ALL owners from #1', () => {
  assert(!leaderboardScreenSrc.includes('zonesCount'), 'LeaderboardScreen must not display zone counts');
  assert(!/\bZones\b/.test(leaderboardScreenSrc), 'LeaderboardScreen must not display Zones text');
  assert(!profileScreenSrc.includes('zones)'), 'ProfileScreen must not display zones text');
  assert(
    leaderboardScreenSrc.includes("activeTab === 'territory' ? activeList : activeList.slice(3)"),
    'Territory tab must render the complete ranking list including top-3 owners, while Distance tabs preserve podium + slice(3)'
  );
  assert(
    leaderboardScreenSrc.includes("activeTab !== 'territory' && ("),
    'Territory tab must not show podium excluding top-3 users'
  );
});

check('3. TerritoryScreen fetches territory leaderboard and wires topRankedUserId & unmount-safe focus props', () => {
  assert(territoryScreenSrc.includes('territoryApi.getLeaderboard('));
  assert(territoryScreenSrc.includes('topRankedUserId={topRankedUserId}'));
  assert(territoryScreenSrc.includes('isScreenFocused={isScreenFocused}'));
  assert(territoryScreenSrc.includes('cameraSequenceTrigger={cameraSequenceTrigger}'));
  assert(territoryScreenSrc.includes('cancelAutoSequence?.()'));
});

check('4. Zero per-owner upscaling or smoothing helpers remain; screen-space dp layout recalc is active', () => {
  assert(!territoryUtilsSrc.includes('needsReadabilityBoost'), 'Must remove needsReadabilityBoost upscaling');
  assert(!territoryUtilsSrc.includes('desiredSpan'), 'Must remove per-owner desiredSpan upscaling');
  assert(!territoryUtilsSrc.includes('prevTargetSpan'), 'Must remove prevTargetSpan shrink logic');
  assert(!territoryUtilsSrc.includes('applySmoothPolygonRing'), 'Must remove Chaikin polygon smoothing');
  assert(!territoryUtilsSrc.includes('Math.pow('), 'Must not apply nonlinear power scaling to polygons');
  assert(
    territoryUtilsSrc.includes('export function resolveArenaScreenSpaceLabels'),
    'Must export resolveArenaScreenSpaceLabels for viewport/zoom dp collision resolution'
  );
  assert(
    nativeMapSrc.includes('resolveArenaScreenSpaceLabels(') &&
      nativeMapSrc.includes('onLayout') &&
      nativeMapSrc.includes('onRegionChangeComplete'),
    'Native MapView must recalculate screen-space labels on viewport and zoom changes'
  );
  assert(
    webMapSrc.includes('resolveArenaScreenSpaceLabels(') &&
      webMapSrc.includes('zoomend') &&
      webMapSrc.includes('ResizeObserver'),
    'Web MapView must recalculate screen-space labels on viewport and zoom changes'
  );
});

check('5. Native & web map views cancel 2s auto-camera on marker tap, polygon tap, anchor tap, pan, zoom & detail sheet', () => {
  for (const [label, src] of [
    ['TerritoryMapView', nativeMapSrc],
    ['TerritoryMapView.web', webMapSrc],
  ]) {
    assert(src.includes('cancelAutoSequence'), `${label} must define cancelAutoSequence`);
    assert(
      src.includes('baseArenaLayouts') && src.includes('userInteractedRef'),
      `${label} must isolate baseArenaLayouts from zoom-dependent label recalc`
    );
  }
  assert(
    nativeMapSrc.includes('styles.polygonAnchorHit') &&
      (nativeMapSrc.match(/cancelAutoSequence\(\)/g) || []).length >= 7,
    'Native MapView must wire cancelAutoSequence across Polygon, Anchor, Marker, Pan, Zoom, Fit, and Selected handlers'
  );
  assert(
    webMapSrc.includes('circleMarker') &&
      (webMapSrc.match(/cancelAutoSequence/g) || []).length >= 8,
    'Web MapView must wire cancelAutoSequence across polygon, anchor circleMarker, marker, drag/wheel/zoom, and Selected handlers'
  );
});

check('6. Leaderboard displays 0.000000 km² for zero-area registered users without filtering them out', () => {
  const apiSrc = fs.readFileSync(path.join(__dirname, '../src/services/api.ts'), 'utf8');
  assert(
    leaderboardScreenSrc.includes("'0.000000 km²'") &&
      leaderboardScreenSrc.includes("'No territory yet'"),
    'LeaderboardScreen must format zero-area users cleanly as 0.000000 km²'
  );
  assert(
    apiSrc.includes('/api/territories/leaderboard?page=1&limit='),
    'Mobile API must query paginated territory leaderboard and loop all pages'
  );
});

check('7. Mobile auth screens and API never display Development Mode cards or OTP codes', () => {
  const authFiles = [
    '../src/screens/auth/SignupScreen.tsx',
    '../src/screens/auth/VerifyEmailOtpScreen.tsx',
    '../src/screens/auth/ForgotPasswordScreen.tsx',
    '../src/screens/auth/ResetPasswordOtpScreen.tsx',
    '../src/types/navigation.ts',
    '../src/services/api.ts',
  ];
  for (const relPath of authFiles) {
    const src = fs.readFileSync(path.join(__dirname, relPath), 'utf8');
    assert(!src.includes('Development Mode'), `${relPath} must never display Development Mode UI`);
    assert(!src.includes('Gmail credentials'), `${relPath} must never display Gmail credentials message`);
    assert(!src.includes('devOtp'), `${relPath} must never forward or render devOtp`);
    assert(!src.includes('isDevMock'), `${relPath} must never use isDevMock`);
  }
  const verifyOtpSrc = fs.readFileSync(path.join(__dirname, '../src/screens/auth/VerifyEmailOtpScreen.tsx'), 'utf8');
  const resetOtpSrc = fs.readFileSync(path.join(__dirname, '../src/screens/auth/ResetPasswordOtpScreen.tsx'), 'utf8');
  const expectedHint = "If you don't see the email in your Inbox, check your Spam or Promotions folder.";
  assert(verifyOtpSrc.includes(expectedHint), 'VerifyEmailOtpScreen must include Spam/Promotions inbox hint');
  assert(resetOtpSrc.includes(expectedHint), 'ResetPasswordOtpScreen must include Spam/Promotions inbox hint');
});

check('8. Territory map shows owner name only by default; area appears only in tap-to-view detail card without blocking map taps', () => {
  assert(
    !nativeMapSrc.includes('formatTerritoryArea') &&
      !nativeMapSrc.includes('areaLabel') &&
      !nativeMapSrc.includes('calculateTerritoryAreaKm2'),
    'TerritoryMapView (native) must NOT display area values on default map labels'
  );
  assert(
    !webMapSrc.includes('formatTerritoryArea') &&
      !webMapSrc.includes('areaLabel') &&
      !webMapSrc.includes('areaPillText'),
    'TerritoryMapView.web must NOT display area values on default map labels'
  );
  assert(
    nativeMapSrc.includes('rankCornerBadge') && nativeMapSrc.includes('crownMarkerWrap') && nativeMapSrc.includes('playerAvatarRing'),
    'Native TerritoryMapView must preserve owner avatars, rank badges, and #1 crown'
  );
  assert(
    nativeMapSrc.includes('customMapStyle={DARK_GOOGLE_MAP_STYLE}') &&
      nativeMapSrc.includes('showsBuildings={false}') &&
      nativeMapSrc.includes('onSelectTerritory(null)'),
    'Native TerritoryMapView must apply clean dark map style, hide buildings, and dismiss selection on empty map tap'
  );
  assert(
    territoryScreenSrc.includes('if (!selectedTerritory) return null;') &&
      territoryScreenSrc.includes('formatTerritoryArea(areaKm2)') &&
      !territoryScreenSrc.includes('detailBackdrop'),
    'TerritoryScreen must gate area display on selectedTerritory and omit blocking backdrop so users can tap between territories'
  );
});

console.log(`\n====================================`);
console.log(`ALL SCREEN INVARIANT TESTS PASSED (${passed}/${passed})!`);
