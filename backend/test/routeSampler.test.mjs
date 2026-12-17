import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildBypassWaypoints,
  buildRouteSectors,
  haversineKm,
  minDistanceToRouteKm,
  sampleCheckpoints,
  toGridKey,
} from '../src/lib/routeSampler.mjs';

test('haversineKm calculates Delhi-Agra straight distance reasonably', () => {
  const km = haversineKm([77.209, 28.6139], [78.0081, 27.1767]);
  assert.ok(km > 170 && km < 190, `expected ~178 km, got ${km}`);
});

test('sampleCheckpoints preserves start/end order, caps at 8, and computes proportional ETA', () => {
  // Build ~140 km synthetic route north-south along 77.2 lon
  const coords = Array.from({ length: 20 }, (_, i) => [77.2, 28.6 - i * 0.065]);
  const res = sampleCheckpoints(
    { type: 'LineString', coordinates: coords },
    '2026-12-18T00:30:00.000Z',
    7200, // 2 hours
  );

  assert.equal(res.etaBasis, 'proportional-base-duration');
  assert.ok(res.checkpoints.length >= 2 && res.checkpoints.length <= 8);
  assert.equal(res.checkpoints[0].distanceKm, 0);
  assert.equal(res.checkpoints[0].etaUtc, '2026-12-18T00:30:00.000Z');
  const last = res.checkpoints[res.checkpoints.length - 1];
  assert.equal(last.etaUtc, '2026-12-18T02:30:00.000Z');

  for (let i = 1; i < res.checkpoints.length; i++) {
    assert.ok(res.checkpoints[i].distanceKm > res.checkpoints[i - 1].distanceKm);
  }
});

test('sampleCheckpoints uses step durations when step distances match route length', () => {
  const coords = [
    [77.2, 28.6],
    [77.2, 28.5],
    [77.2, 28.4],
  ];
  const distEach = haversineKm(coords[0], coords[1]) * 1000;
  const steps = [
    { distance: distEach, duration: 600 },
    { distance: distEach, duration: 1800 },
  ];
  const res = sampleCheckpoints(
    { type: 'LineString', coordinates: coords },
    '2026-12-18T00:00:00.000Z',
    2400,
    steps,
  );
  assert.equal(res.etaBasis, 'route-step-duration');
  assert.equal(res.checkpoints[res.checkpoints.length - 1].etaUtc, '2026-12-18T00:40:00.000Z');
});

test('toGridKey deduplicates nearby coordinates onto 0.04-deg grid', () => {
  assert.equal(toGridKey(28.613, 77.209), toGridKey(28.618, 77.202));
});

test('buildRouteSectors partitions route coordinates across all checkpoints', () => {
  const coords = Array.from({ length: 12 }, (_, i) => [77.2, 28.6 - i * 0.05]);
  const sampled = sampleCheckpoints(
    { type: 'LineString', coordinates: coords },
    '2026-12-18T00:30:00.000Z',
    3600,
  );
  const withBands = sampled.checkpoints.map((cp, i) => ({
    ...cp,
    band: { id: i === 1 ? 'moderate' : 'none', color: i === 1 ? '#facc15' : '#15803d', severity: i === 1 ? 2 : 0 },
  }));
  const sectors = buildRouteSectors(sampled.coords, withBands);
  assert.equal(sectors.length, withBands.length);
  assert.equal(sectors[0].coordinates[0][1], coords[0][1]);
  assert.equal(sectors[sectors.length - 1].coordinates.at(-1)[1], coords.at(-1)[1]);
});

test('minDistanceToRouteKm and buildBypassWaypoints compute clearance and perpendicular offsets', () => {
  const route = [
    [77.2, 28.6],
    [77.6, 27.9],
    [78.0, 27.2],
  ];
  assert.ok(minDistanceToRouteKm([77.6, 27.9], route) < 0.1);
  assert.ok(minDistanceToRouteKm([77.9, 27.9], route) > 20);
  const [left, right] = buildBypassWaypoints([77.2, 28.6], [77.6, 27.9], [78.0, 27.2], 16);
  assert.ok(haversineKm([77.6, 27.9], [left.lon, left.lat]) > 12);
  assert.ok(haversineKm([77.6, 27.9], [right.lon, right.lat]) > 12);
});
