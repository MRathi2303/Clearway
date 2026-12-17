import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildProvenance,
  buildTravelRecommendation,
  classifyFogFormation,
  classifyVisibility,
  pickBestRouteIndex,
} from '../src/lib/visibility.mjs';

test('classifyVisibility checks exact threshold boundaries and Signal Contrast palette', () => {
  assert.equal(classifyVisibility(49).id, 'very_dense');
  assert.equal(classifyVisibility(49).color, '#881337');
  assert.equal(classifyVisibility(49).textColor, '#ffffff');
  assert.equal(classifyVisibility(50).id, 'dense');
  assert.equal(classifyVisibility(199).id, 'dense');
  assert.equal(classifyVisibility(199).color, '#c2410c');
  assert.equal(classifyVisibility(199).textColor, '#ffffff');
  assert.equal(classifyVisibility(200).id, 'moderate');
  assert.equal(classifyVisibility(499).id, 'moderate');
  assert.equal(classifyVisibility(499).color, '#facc15');
  assert.equal(classifyVisibility(499).textColor, '#111827');
  assert.equal(classifyVisibility(500).id, 'shallow');
  assert.equal(classifyVisibility(999).id, 'shallow');
  assert.equal(classifyVisibility(999).color, '#0369a1');
  assert.equal(classifyVisibility(999).textColor, '#ffffff');
  assert.equal(classifyVisibility(1000).id, 'none');
  assert.equal(classifyVisibility(1000).color, '#15803d');
});

test('pickBestRouteIndex picks lowest severity, then highest min visibility, then shortest duration', () => {
  const routes = [
    {
      worstBand: { severity: 2 },
      minVisibilityMeters: 300,
      reducedVisibilityCount: 2,
      baseDurationMin: 160,
    },
    {
      worstBand: { severity: 0 },
      minVisibilityMeters: 4500,
      reducedVisibilityCount: 0,
      baseDurationMin: 185,
    },
    {
      worstBand: { severity: 0 },
      minVisibilityMeters: 6200,
      reducedVisibilityCount: 0,
      baseDurationMin: 195,
    },
  ];
  assert.equal(pickBestRouteIndex(routes), 2);
});

test('classifyVisibility marks missing or invalid visibility as unavailable, never clear', () => {
  assert.equal(classifyVisibility(null).id, 'unavailable');
  assert.equal(classifyVisibility(undefined).id, 'unavailable');
  assert.equal(classifyVisibility(Number.NaN).id, 'unavailable');
  assert.equal(classifyVisibility(-5).id, 'unavailable');
});

test('buildProvenance reflects cache vs live vs secondary vs unavailable honestly', () => {
  assert.equal(
    buildProvenance({ primary: { status: 'ok', fromCache: true } }).qualityLabel,
    'cached forecast grid estimate',
  );
  assert.equal(
    buildProvenance({ primary: { status: 'ok', fromCache: false } }).qualityLabel,
    'forecast grid estimate',
  );
  assert.equal(
    buildProvenance({ primary: { status: 'coarse' } }).qualityLabel,
    'stale',
  );
  assert.equal(
    buildProvenance({ primary: { status: 'unavailable' }, crossCheck: { status: 'ok' } }).qualityLabel,
    'secondary forecast estimate',
  );
  assert.equal(
    buildProvenance({ primary: { status: 'unavailable' }, crossCheck: { status: 'unavailable' } }).qualityLabel,
    'unavailable',
  );
});

test('buildTravelRecommendation advises go on clear routes and caps delay suggestions at 8 hours', () => {
  const go = buildTravelRecommendation({
    departureAt: '2026-12-18T00:30:00Z',
    worstBand: classifyVisibility(4000),
    minVisibilityMeters: 4000,
  });
  assert.equal(go.decision, 'go');
  assert.equal(go.suggestedDelayHours, null);

  const foggy = classifyVisibility(140);
  const delayed = buildTravelRecommendation({
    departureAt: '2026-12-18T00:30:00Z',
    worstBand: foggy,
    minVisibilityMeters: 140,
    delayedWindows: [
      { delayHours: 1, departureUtc: '2026-12-18T01:30:00Z', worstBand: classifyVisibility(180), minVisibilityMeters: 180 },
      { delayHours: 3, departureUtc: '2026-12-18T03:30:00Z', worstBand: classifyVisibility(1500), minVisibilityMeters: 1500 },
      { delayHours: 10, departureUtc: '2026-12-18T10:30:00Z', worstBand: classifyVisibility(5000), minVisibilityMeters: 5000 },
    ],
  });
  assert.equal(delayed.decision, 'delay');
  assert.equal(delayed.suggestedDelayHours, 3);
  assert.equal(delayed.projectedMinVisibilityMeters, 1500);

  // Must never recommend delay > 8 hours
  const overEight = buildTravelRecommendation({
    departureAt: '2026-12-18T00:30:00Z',
    worstBand: foggy,
    minVisibilityMeters: 140,
    delayedWindows: [
      { delayHours: 9, departureUtc: '2026-12-18T09:30:00Z', worstBand: classifyVisibility(5000), minVisibilityMeters: 5000 },
    ],
  });
  assert.equal(overEight.decision, 'delay');
  assert.equal(overEight.suggestedDelayHours, null);
  assert.equal(delayed.timeline.length, 3);
  assert.equal(delayed.timeline[0].offsetHours, 0);
  assert.equal(delayed.timeline[2].offsetHours, 3);
});

test('classifyFogFormation flags narrow T-Td dew-point spread in calm air', () => {
  assert.equal(classifyFogFormation(11.0, 9.5, 4).level, 'high');
  assert.equal(classifyFogFormation(11.0, 9.5, 22).level, 'low');
  assert.equal(classifyFogFormation(12.0, 9.0, 8).level, 'watch');
  assert.equal(classifyFogFormation(18.0, 9.0, 5).level, 'low');
  assert.equal(classifyFogFormation(null, 9.0, 5), null);
});
