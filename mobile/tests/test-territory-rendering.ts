import {
  DARK_GOOGLE_MAP_STYLE,
  TERRITORY_CAMERA_TRANSITION_DELAY_MS,
  buildArenaFrameCoordinates,
  buildOwnerFocusCoordinates,
  calculateTerritoryAreaKm2,
  computeArenaTerritoryLayouts,
  computeDisplayPinCoordinates,
  formatTerritoryArea,
  getTerritoryPolygonParts,
  planInitialArenaCameraSequence,
  resolveArenaScreenSpaceLabels,
  scheduleArenaCameraSequence,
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

console.log('--- RUNWARS MOBILE ARENA, CAMERA SEQUENCE & LEADERBOARD TESTS ---');
let passed = 0;

function check(name: string, fn: () => void | Promise<void>) {
  const res = fn();
  if (res && typeof (res as Promise<void>).then === 'function') {
    return (res as Promise<void>).then(() => {
      passed += 1;
      console.log(`✅ [PASS] ${name}`);
    });
  }
  passed += 1;
  console.log(`✅ [PASS] ${name}`);
  return Promise.resolve();
}

function approxMetersBox(coords: { latitude: number; longitude: number }[], refLat = 23.25) {
  const mPerLat = 111132.92;
  const mPerLng = 111412.84 * Math.cos((refLat * Math.PI) / 180);
  const xs = coords.map((p) => p.longitude * mPerLng);
  const ys = coords.map((p) => p.latitude * mPerLat);
  return {
    minX: Math.min(...xs),
    maxX: Math.max(...xs),
    minY: Math.min(...ys),
    maxY: Math.max(...ys),
  };
}

async function main() {
  await check('1. GeoJSON [lng, lat] converts accurately & preserves MultiPolygon parts and carved holes', () => {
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
    assert.strictEqual(organicParts[0].holes.length, 1);
    assert.strictEqual(
      organicParts[1].coordinates.length,
      4,
      'Must preserve exact unsmoothed original ring vertices (4 distinct corners)'
    );
    assert.strictEqual(organicParts[1].holes.length, 0);

    const area = calculateTerritoryAreaKm2(sampleTerritory);
    assert(area !== null && area > 0.15 && area < 0.25, `Unexpected MultiPolygon area: ${area}`);
  });

  await check('2. Out-of-bounds holes are dropped safely before Android <Polygon> render', () => {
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

  const prodSampleTerritories: any[] = [
    {
      _id: 'mohit',
      cellId: 'user_mohit',
      ownerId: 'u_mohit',
      ownerName: 'Mohit Pawar',
      center: { latitude: 23.255883, longitude: 77.43031 },
      boundary: [
        { latitude: 23.25266, longitude: 77.4283 },
        { latitude: 23.25905, longitude: 77.4283 },
        { latitude: 23.25905, longitude: 77.43244 },
        { latitude: 23.25266, longitude: 77.43244 },
      ],
      areaKm2: 0.230538,
    },
    {
      _id: 'yuvraj',
      cellId: 'user_yuvraj',
      ownerId: 'u_yuvraj',
      ownerName: 'Yuvraj Kumar',
      center: { latitude: 23.183017, longitude: 77.301385 },
      boundary: [
        { latitude: 23.18283, longitude: 77.30117 },
        { latitude: 23.18321, longitude: 77.30117 },
        { latitude: 23.18321, longitude: 77.30164 },
        { latitude: 23.18283, longitude: 77.30164 },
      ],
      areaKm2: 0.001455,
    },
    {
      _id: 'vansh',
      cellId: 'user_vansh',
      ownerId: 'u_vansh',
      ownerName: 'Vansh Patle',
      center: { latitude: 23.182836, longitude: 77.301406 },
      boundary: [
        { latitude: 23.18275, longitude: 77.30129 },
        { latitude: 23.18289, longitude: 77.30129 },
        { latitude: 23.18289, longitude: 77.30155 },
        { latitude: 23.18275, longitude: 77.30155 },
      ],
      areaKm2: 0.000189,
    },
    {
      _id: 'devesh',
      cellId: 'user_devesh',
      ownerId: 'u_devesh',
      ownerName: 'Devesh Kumar',
      center: { latitude: 23.262764, longitude: 77.435489 },
      boundary: [
        { latitude: 23.26267, longitude: 77.43542 },
        { latitude: 23.26289, longitude: 77.43542 },
        { latitude: 23.26289, longitude: 77.43554 },
        { latitude: 23.26267, longitude: 77.43554 },
      ],
      areaKm2: 0.000099,
    },
  ];

  await check('3. Common Arena places ALL 4 distant owners together, non-overlapping & mutates zero stored records', () => {
    const beforeSnapshot = JSON.stringify(prodSampleTerritories);
    const layouts = computeArenaTerritoryLayouts(prodSampleTerritories, 'u_devesh', 'u_mohit');

    assert.strictEqual(JSON.stringify(prodSampleTerritories), beforeSnapshot, 'Input backend territories must NEVER be mutated');
    assert.strictEqual(layouts.length, 4, 'All 4 eligible owners must appear together in one common arena');
    assert.strictEqual(layouts[0].territory.ownerId, 'u_mohit', '#1 ranked owner must anchor first');

    // Verify zero pairwise overlap across all transformed display polygon bounding boxes
    const boxes = layouts.map((l) => ({
      owner: l.territory.ownerName,
      box: approxMetersBox(l.displayPolygon),
    }));
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i].box;
        const b = boxes[j].box;
        const overlaps = !(a.maxX <= b.minX || b.maxX <= a.minX || a.maxY <= b.minY || b.maxY <= a.minY);
        assert(!overlaps, `Arena polygons must NOT overlap: ${boxes[i].owner} vs ${boxes[j].owner}`);
      }
    }

    // Verify all 4 fit into a compact common viewport (~< 3 km span even though Yuvraj/Vansh were 15.4 km away!)
    const arenaPts = buildArenaFrameCoordinates(layouts);
    const arenaBox = approxMetersBox(arenaPts);
    const widthM = arenaBox.maxX - arenaBox.minX;
    const heightM = arenaBox.maxY - arenaBox.minY;
    assert(widthM < 2500 && heightM < 2500, `Expected compact arena <2500m, got ${Math.round(widthM)}x${Math.round(heightM)}m`);

    // Verify collision-free label pins & tether anchor validity on a 360dp phone screen
    const screen360Layouts = resolveArenaScreenSpaceLabels(layouts, 'u_devesh', {
      widthDp: 360,
      heightDp: 560,
    });
    const rectOverlaps = (
      a: { left: number; right: number; top: number; bottom: number },
      b: { left: number; right: number; top: number; bottom: number }
    ) => !(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top);

    const checkScreenNoOverlap = (targetLayouts: typeof layouts, widthDp: number, heightDp: number, spanMul = 1) => {
      const pts = targetLayouts.flatMap((l) => l.displayPolygons.flatMap((p) => p.coordinates));
      const minLat = Math.min(...pts.map((p) => p.latitude));
      const maxLat = Math.max(...pts.map((p) => p.latitude));
      const minLng = Math.min(...pts.map((p) => p.longitude));
      const maxLng = Math.max(...pts.map((p) => p.longitude));
      const spanLatDeg = Math.max((maxLat - minLat) * 1.45, 0.0018 * 1.4) * spanMul;
      const spanLngDeg = Math.max((maxLng - minLng) * 1.45, 0.0018 * 1.4) * spanMul;
      const refLat = (minLat + maxLat) / 2;
      const refLng = (minLng + maxLng) / 2;
      const dpPerLat = heightDp / spanLatDeg;
      const dpPerLng = widthDp / spanLngDeg;

      const resolved = resolveArenaScreenSpaceLabels(targetLayouts, 'u_devesh', {
        widthDp,
        heightDp,
        spanLatDeg,
        spanLngDeg,
      });

      const rects = resolved.map((l) => {
        const rawName = l.territory.ownerName || 'Runner';
        const isMine = l.territory.ownerId === 'u_devesh';
        const shortName = isMine ? 'You' : rawName.trim().split(/\s+/)[0] || rawName;
        const w = Math.max(76, Math.ceil(shortName.length * 6.8 + 22) + 14);
        const h = l.territory.ownerId === 'u_mohit' ? 92 : 76;
        const cx = (l.displayCenter.longitude - refLng) * dpPerLng;
        const cy = -(l.displayCenter.latitude - refLat) * dpPerLat;
        return {
          owner: l.territory.ownerName,
          left: cx - w / 2,
          right: cx + w / 2,
          top: cy - h / 2,
          bottom: cy + h / 2,
        };
      });

      for (let i = 0; i < rects.length; i++) {
        for (let j = i + 1; j < rects.length; j++) {
          assert(
            !rectOverlaps(rects[i], rects[j]),
            `Screen (${widthDp}dp, spanMul=${spanMul}) labels overlapped: ${rects[i].owner} vs ${rects[j].owner}`
          );
        }
      }
      return resolved;
    };

    checkScreenNoOverlap(layouts, 360, 560, 1);
    const zoomedOut = checkScreenNoOverlap(layouts, 360, 560, 2.2);
    const zoomedIn = checkScreenNoOverlap(layouts, 360, 560, 0.55);

    // Recalculating labels for zoom/viewport must NEVER mutate polygon vertices
    assert.deepStrictEqual(
      zoomedOut.map((l) => l.displayPolygons),
      layouts.map((l) => l.displayPolygons),
      'Label recalculation must never alter polygon geometry'
    );
    assert.deepStrictEqual(
      zoomedIn.map((l) => l.displayPolygons),
      layouts.map((l) => l.displayPolygons),
      'Zoom-in label recalculation must never alter polygon geometry'
    );

    const pins = computeDisplayPinCoordinates(prodSampleTerritories, 'u_devesh');
    assert.strictEqual(pins.size, 4);
    assert.strictEqual(screen360Layouts.length, 4);
    screen360Layouts.forEach((l) => {
      assert.strictEqual(l.territory.areaKm2, prodSampleTerritories.find((x) => x.ownerId === l.territory.ownerId)?.areaKm2);
      assert(l.polygonAnchor && Number.isFinite(l.polygonAnchor.latitude));
      if (l.territory.ownerId !== 'u_mohit') {
        assert.strictEqual(l.isDisplaced, true, `Small polygon for ${l.territory.ownerName} must stay compact and displace badge with tether`);
      }
    });
  });

  await check('3b. Zero individual polygon upscaling & exact 1:1 visual relative area accuracy', () => {
    const rawAreasKm2 = prodSampleTerritories.map(
      (t) => calculateTerritoryAreaKm2({ boundary: t.boundary } as any)!
    );
    const layouts = computeArenaTerritoryLayouts(prodSampleTerritories, 'u_devesh', 'u_mohit');

    layouts.forEach((layout, i) => {
      const displayAreaKm2 = calculateTerritoryAreaKm2({ boundary: layout.displayPolygon } as any);
      assert(displayAreaKm2 !== null && rawAreasKm2[i] > 0);
      const scaleFactor = displayAreaKm2! / rawAreasKm2[i];
      // Rigid translation may cross <0.02° latitude, causing <0.2% spherical cos(lat) delta — ZERO artificial inflation!
      assert(
        Math.abs(scaleFactor - 1) < 0.005,
        `${layout.territory.ownerName} visual area distorted! Expected ~1.0x, got ${scaleFactor.toFixed(6)}x (raw=${rawAreasKm2[i]}, visual=${displayAreaKm2})`
      );
      // Confirm vertex count matches raw polygon strictly (no smoothing inflation)
      assert.strictEqual(
        layout.displayPolygon.length,
        prodSampleTerritories[i].boundary.length,
        `Original polygon vertices must be preserved 1:1 for ${layout.territory.ownerName}`
      );
    });

    // Check relative ratio between largest (#1) and smallest (#4) equals true raw area ratio (NOT compressed by ^0.25)
    const rawRatioLargestOverSmallest = rawAreasKm2[0] / rawAreasKm2[3];
    const visualLargest = calculateTerritoryAreaKm2({ boundary: layouts[0].displayPolygon } as any)!;
    const visualSmallest = calculateTerritoryAreaKm2({ boundary: layouts[3].displayPolygon } as any)!;
    const visualRatioLargestOverSmallest = visualLargest / visualSmallest;
    const ratioDrift = Math.abs(visualRatioLargestOverSmallest / rawRatioLargestOverSmallest - 1);
    assert(
      ratioDrift < 0.005,
      `Relative #1/#4 visual ratio must match raw ratio (${rawRatioLargestOverSmallest.toFixed(1)}), got ${visualRatioLargestOverSmallest.toFixed(1)}`
    );
  });

  await check('4. Empty territory state handled cleanly in arena & camera sequence', () => {
    const layouts = computeArenaTerritoryLayouts([]);
    assert.deepStrictEqual(layouts, []);
    const plan = planInitialArenaCameraSequence({ layouts, topRankedUserId: 'u_mohit', currentUserId: 'u_devesh' });
    assert.strictEqual(plan.empty, true);
    assert.strictEqual(plan.initialLayout, null);
    assert.strictEqual(plan.delayedTargetLayout, null);
  });

  await check('5. Camera sequence focuses #1 initially then transitions after 2s to logged-in user keeping arena visible', async () => {
    const layouts = computeArenaTerritoryLayouts(prodSampleTerritories, 'u_devesh', 'u_mohit');
    const plan = planInitialArenaCameraSequence({
      layouts,
      topRankedUserId: 'u_mohit',
      currentUserId: 'u_devesh',
    });

    assert.strictEqual(plan.empty, false);
    assert.strictEqual(plan.delayMs, TERRITORY_CAMERA_TRANSITION_DELAY_MS);
    assert.strictEqual(plan.initialLayout?.territory.ownerId, 'u_mohit');
    assert.strictEqual(plan.delayedTargetLayout?.territory.ownerId, 'u_devesh');
    assert.strictEqual(plan.isCurrentUserRankOne, false);

    // Override delay check logic via scheduleArenaCameraSequence using fast clock wait on real 2000ms timer
    // First test unmount/cancellation before 2s completes!
    let initialCalledWith = '';
    let delayedCalled = false;
    let cancelledFlag = false;
    const cancelPending = scheduleArenaCameraSequence({
      plan,
      isCancelled: () => cancelledFlag,
      onInitialFocus: (l) => {
        initialCalledWith = String(l.territory.ownerId);
        const ownerPts = buildOwnerFocusCoordinates(l);
        assert(ownerPts.length >= 4);
      },
      onDelayedTransition: () => {
        delayedCalled = true;
      },
    });
    assert.strictEqual(initialCalledWith, 'u_mohit');
    cancelledFlag = true;
    cancelPending();
    await new Promise((r) => setTimeout(r, 80));
    assert.strictEqual(delayedCalled, false, 'Cancelled/unmounted sequence must NEVER run delayed transition');

    // Now test normal ~2s execution when mounted & focused
    let delayedTargetId = '';
    const tStart = Date.now();
    await new Promise<void>((resolve) => {
      scheduleArenaCameraSequence({
        plan,
        isCancelled: () => false,
        onInitialFocus: () => {},
        onDelayedTransition: (target) => {
          delayedTargetId = String(target.territory.ownerId);
          // Confirm symmetric frame keeps Devesh centered AND encloses all 4 owners
          const transitionFrame = buildArenaFrameCoordinates(layouts, target);
          const lats = transitionFrame.map((p) => p.latitude);
          const lngs = transitionFrame.map((p) => p.longitude);
          for (const l of layouts) {
            assert(
              l.displayCenter.latitude >= Math.min(...lats) &&
                l.displayCenter.latitude <= Math.max(...lats) &&
                l.displayCenter.longitude >= Math.min(...lngs) &&
                l.displayCenter.longitude <= Math.max(...lngs),
              `All territories must stay visible after transition; missing ${l.territory.ownerName}`
            );
          }
          resolve();
        },
      });
    });
    const elapsed = Date.now() - tStart;
    assert.strictEqual(delayedTargetId, 'u_devesh');
    assert(elapsed >= 1900, `Expected ~2s delay before user focus, got ${elapsed}ms`);
  });

  await check('6. When logged-in user IS #1, avoids redundant 2s camera jump', () => {
    const layouts = computeArenaTerritoryLayouts(prodSampleTerritories, 'u_mohit', 'u_mohit');
    const plan = planInitialArenaCameraSequence({
      layouts,
      topRankedUserId: 'u_mohit',
      currentUserId: 'u_mohit',
    });
    assert.strictEqual(plan.isCurrentUserRankOne, true);
    assert.strictEqual(plan.delayedTargetLayout, null);
    let delayedFired = false;
    scheduleArenaCameraSequence({
      plan,
      isCancelled: () => false,
      onInitialFocus: (l, alreadyOne) => {
        assert.strictEqual(alreadyOne, true);
        assert.strictEqual(l.territory.ownerId, 'u_mohit');
      },
      onDelayedTransition: () => {
        delayedFired = true;
      },
    });
    assert.strictEqual(delayedFired, false);
  });

  await check('6b. Interactive marker tap, polygon tap, pan, zoom & blur each cancel pending 2s camera sequence', async () => {
    const layouts = computeArenaTerritoryLayouts(prodSampleTerritories, 'u_devesh', 'u_mohit');
    const plan = planInitialArenaCameraSequence({
      layouts,
      topRankedUserId: 'u_mohit',
      currentUserId: 'u_devesh',
    });

    for (const interactionType of ['marker_tap', 'polygon_tap', 'detail_interact', 'blur'] as const) {
      let interacted = false;
      let delayedFired = false;
      let cancelFn: (() => void) | null = null;
      cancelFn = scheduleArenaCameraSequence({
        plan: { ...plan, delayMs: 45 },
        isCancelled: () => interacted,
        onInitialFocus: () => {},
        onDelayedTransition: () => {
          delayedFired = true;
        },
      });
      interacted = true;
      cancelFn();
      await new Promise((r) => setTimeout(r, 70));
      assert.strictEqual(
        delayedFired,
        false,
        `${interactionType} before delayed transition must cancel timer permanently`
      );
    }
  });

  await check('7. Complete Territory Leaderboard includes ALL eligible users (positive + 0.000000 km² at bottom), exact precision & 1,2,2,4 competition ties', () => {
    const prodLeaderboardInput: any[] = [
      { userId: 'devesh', name: 'Devesh Kumar', areaKm2: 0.000099, dominanceScore: 100 },
      { userId: 'mohit', name: 'Mohit Pawar', areaKm2: 0.230538, dominanceScore: 425 },
      { userId: 'vansh', name: 'Vansh Patle', areaKm2: 0.000189, dominanceScore: 100 },
      { userId: 'yuvraj', name: 'Yuvraj Kumar', areaKm2: 0.001455, dominanceScore: 250 },
      { userId: 'zero1', name: 'Zero Runner A', areaKm2: 0, dominanceScore: 999 },
      { userId: 'zero2', name: 'Zero Runner B', areaKm2: 0, dominanceScore: 0 },
    ];
    const rankedProd = sortAndRankTerritoryLeaderboard(prodLeaderboardInput);
    assert.strictEqual(rankedProd.length, 6);
    assert.deepStrictEqual(
      rankedProd.map((r) => `${r.rank}. ${r.name} — ${formatTerritoryArea(r.areaKm2)}`),
      [
        '1. Mohit Pawar — 0.230538 km²',
        '2. Yuvraj Kumar — 0.001455 km²',
        '3. Vansh Patle — 0.000189 km²',
        '4. Devesh Kumar — 0.000099 km²',
        '5. Zero Runner A — 0.000000 km²',
        '5. Zero Runner B — 0.000000 km²',
      ]
    );

    const tieInput: any[] = [
      { userId: 'u4', name: 'Zero Runner', areaKm2: 0, dominanceScore: 900 },
      { userId: 'u2', name: 'Tie A', areaKm2: 0.25, dominanceScore: 100 },
      { userId: 'u1', name: 'Leader', areaKm2: 0.75, dominanceScore: 50 },
      { userId: 'u3', name: 'Tie B', areaKm2: 0.25, dominanceScore: 500 },
      { userId: 'u5', name: 'Fifth Runner', areaKm2: 0.12341, dominanceScore: 800 },
      { userId: 'u2', name: 'Tie A Dup', areaKm2: 0.2, dominanceScore: 100 },
      { userId: 'u6', name: 'Fourth Runner', areaKm2: 0.12344, dominanceScore: 10 },
      { userId: 'u7', name: 'Another Zero', areaKm2: 0, dominanceScore: 50 },
    ];

    const ranked = sortAndRankTerritoryLeaderboard(tieInput);
    assert.strictEqual(ranked.length, 7, 'Must keep zero-area users at bottom and deduplicate userIds');
    assert.strictEqual(ranked[0].rank, 1);
    assert.strictEqual(ranked[1].rank, 2);
    assert.strictEqual(ranked[2].rank, 2);
    assert.strictEqual(ranked[3].userId, 'u6');
    assert.strictEqual(ranked[3].rank, 4);
    assert.strictEqual(ranked[4].userId, 'u5');
    assert.strictEqual(ranked[4].rank, 5);
    assert.strictEqual(ranked[5].areaKm2, 0);
    assert.strictEqual(ranked[6].areaKm2, 0);
    assert.strictEqual(ranked[5].rank, 6);
    assert.strictEqual(ranked[6].rank, 6);
    assert.strictEqual(ranked[5].userId, 'u7'); // Alphabetical zero-area tie order, not XP!
    assert.strictEqual(formatTerritoryArea(0), '0.000000 km²');
    assert.strictEqual(formatTerritoryArea(null), 'Area unavailable');

    // Arena map MUST NOT generate fake polygons for empty/zero-area territories
    const arenaWithZero = computeArenaTerritoryLayouts([
      ...prodSampleTerritories,
      {
        _id: 'fake_zero',
        cellId: 'user_zero',
        ownerId: 'u_zero',
        ownerName: 'Zero Runner',
        center: { latitude: 23.25, longitude: 77.43 },
        boundary: [],
        areaKm2: 0,
      } as any,
    ]);
    assert.strictEqual(arenaWithZero.length, 4, 'Zero-area users must NOT appear as polygons on the Territory Arena map');
  });

  await check('8. Clean dark Google Maps style hides all text/POI/transit labels while retaining roads, parks, and water', () => {
    const findRule = (featureType?: string, elementType?: string) =>
      DARK_GOOGLE_MAP_STYLE.find(
        (rule: any) => rule.featureType === featureType && rule.elementType === elementType
      );
    const hasVisibilityOff = (rule: any) =>
      Boolean(rule && Array.isArray(rule.stylers) && rule.stylers.some((s: any) => s.visibility === 'off'));

    // Global & category-level label suppression
    assert(hasVisibilityOff(findRule(undefined, 'labels')), 'Global labels must be hidden');
    assert(hasVisibilityOff(findRule(undefined, 'labels.icon')), 'Global label icons must be hidden');
    assert(hasVisibilityOff(findRule(undefined, 'labels.text')), 'Global label text must be hidden');
    assert(hasVisibilityOff(findRule('road', 'labels')), 'Road-name labels must be hidden');
    assert(hasVisibilityOff(findRule('administrative.locality', 'labels')), 'Locality labels must be hidden');
    assert(hasVisibilityOff(findRule('administrative.neighborhood', 'labels')), 'Neighborhood labels must be hidden');
    assert(hasVisibilityOff(findRule('poi', 'labels')), 'POI labels must be hidden');
    assert(hasVisibilityOff(findRule('poi.park', 'labels')), 'Park text labels must be hidden');
    assert(hasVisibilityOff(findRule('transit', 'labels')), 'Transit labels must be hidden');
    assert(hasVisibilityOff(findRule('water', 'labels')), 'Water text labels must be hidden');
    assert(
      !DARK_GOOGLE_MAP_STYLE.some((r: any) => r.elementType === 'labels.text.fill' || r.elementType === 'labels.text.stroke'),
      'Must not leave visible labels.text.fill / labels.text.stroke styling rules'
    );

    const hasColor = (rule: any) =>
      Boolean(
        rule &&
          Array.isArray(rule.stylers) &&
          rule.stylers.some((s: any) => typeof s.color === 'string' && s.color.length > 0)
      );

    // Retained cartographic hierarchy (dark charcoal land, grey roads, dark green parks, dark blue/teal water)
    assert(hasColor(findRule(undefined, 'geometry')), 'Base dark geometry color required');
    assert(hasColor(findRule('road', 'geometry.fill')), 'Road geometry fill required');
    assert(hasColor(findRule('road.arterial', 'geometry.fill')), 'Arterial road contrast required');
    assert(hasColor(findRule('road.highway', 'geometry.fill')), 'Highway contrast required');
    assert(hasColor(findRule('poi.park', 'geometry')), 'Park geometry required');
    assert(hasColor(findRule('water', 'geometry')), 'Water geometry required');
  });

  console.log(`\n====================================`);
  console.log(`ALL MOBILE TERRITORY & LEADERBOARD TESTS PASSED (${passed}/${passed})!`);
}

main().catch((err) => {
  console.error('❌ Test failure:', err);
  process.exit(1);
});
