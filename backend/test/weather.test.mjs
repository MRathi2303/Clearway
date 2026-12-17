import test from 'node:test';
import assert from 'node:assert/strict';
import { applySmogCeiling, buildOpenMeteoUrl, matchClosestHour, selectCheckpointReading, toHourBucketUtc } from '../src/lib/weather.mjs';
import { getCachedForecast, putCachedForecast } from '../src/lib/cache.mjs';
import { matchNearestMetar, matchTafAtTime, normalizeMetarStations, normalizeTafStations, parseMetarVisibilityMeters } from '../src/lib/metar.mjs';
import { decodePolyline } from '../src/lib/mappls.mjs';
import { isValidPoint } from '../src/lib/evaluateRoutes.mjs';
import { handler as routeAnalysisHandler } from '../src/handlers/routeAnalysis.mjs';
import { handler as sectorRerouteHandler } from '../src/handlers/sectorReroute.mjs';
import { selectCorridorPoints } from '../src/handlers/corridors.mjs';
import { handler as reportsHandler } from '../src/handlers/reports.mjs';

test('matchClosestHour selects nearest hour within 90m and flags coarse/missing', () => {
  const entries = [
    { validTimeUtc: '2026-12-18T00:00:00Z', visibilityMeters: 300 },
    { validTimeUtc: '2026-12-18T01:00:00Z', visibilityMeters: 150 },
  ];

  const exact = matchClosestHour(entries, '2026-12-18T00:45:00Z');
  assert.equal(exact.status, 'ok');
  assert.equal(exact.visibilityMeters, 150);

  const coarse = matchClosestHour(entries, '2026-12-18T04:00:00Z');
  assert.equal(coarse.status, 'coarse');

  const missingVis = matchClosestHour(
    [{ validTimeUtc: '2026-12-18T01:00:00Z', visibilityMeters: null }],
    '2026-12-18T01:00:00Z',
  );
  assert.equal(missingVis.status, 'unavailable');
});

test('toHourBucketUtc normalizes ISO timestamp to UTC hour bucket', () => {
  assert.equal(toHourBucketUtc('2026-12-18T06:25:00+05:30'), '2026-12-18T00:00Z');
});

test('decodePolyline decodes precision-5 coordinates into GeoJSON LineString', () => {
  // Google/Mappls standard sample polyline "_p~iF~ps|U_ulLnnqC" -> [[-120.2, 38.5], [-120.95, 40.7]]
  const geo = decodePolyline('_p~iF~ps|U_ulLnnqC', 5);
  assert.equal(geo.type, 'LineString');
  assert.equal(geo.coordinates.length, 2);
  assert.ok(Math.abs(geo.coordinates[0][1] - 38.5) < 1e-4);
  assert.ok(Math.abs(geo.coordinates[0][0] - -120.2) < 1e-4);
});

test('routeAnalysis rejects unselected origin/destination or invalid departureAt with 400', async () => {
  const badOrigin = await routeAnalysisHandler({
    body: JSON.stringify({
      origin: { label: 'Delhi' },
      destination: { lat: 27.17, lon: 78.0 },
      departureAt: '2026-12-18T06:00:00+05:30',
    }),
  });
  assert.equal(badOrigin.statusCode, 400);

  const badTime = await routeAnalysisHandler({
    body: JSON.stringify({
      origin: { lat: 28.6, lon: 77.2 },
      destination: { lat: 27.17, lon: 78.0 },
      departureAt: 'not-a-date',
    }),
  });
  assert.equal(badTime.statusCode, 400);
});

test('buildOpenMeteoUrl preserves custom Open-Meteo query params like apikey', () => {
  const built = new URL(
    buildOpenMeteoUrl(
      [
        { lat: 28.61, lon: 77.2 },
        { lat: 27.17, lon: 78.0 },
      ],
      'https://api.open-meteo.com/v1/forecast?apikey=demo123&latitude=0&longitude=0',
    ),
  );
  assert.equal(built.searchParams.get('apikey'), 'demo123');
  assert.equal(built.searchParams.get('latitude'), '28.61,27.17');
  assert.equal(built.searchParams.get('longitude'), '77.2,78');
  assert.ok(built.searchParams.get('current').includes('visibility'));
  assert.ok(built.searchParams.get('hourly').includes('visibility'));
});

test('sectorReroute rejects missing avoidCheckpoint with 400 and validates alternate mode', async () => {
  const res = await sectorRerouteHandler({
    body: JSON.stringify({
      origin: { lat: 28.6, lon: 77.2 },
      destination: { lat: 27.17, lon: 78.0 },
    }),
  });
  assert.equal(res.statusCode, 400);

  const badAlt = await sectorRerouteHandler({
    body: JSON.stringify({ mode: 'alternate', origin: { lat: 28.6, lon: 77.2 } }),
  });
  assert.equal(badAlt.statusCode, 400);
});

test('isValidPoint accepts browser GPS coordinate origins without eLoc', () => {
  assert.equal(isValidPoint({ label: 'My current location', eLoc: null, lat: 28.6139, lon: 77.209 }), true);
  assert.equal(isValidPoint({ label: 'Bad', lat: 95, lon: 77.209 }), false);
});

test('reportsHandler validates inputs and stores 2-hour TTL driver fog reports', async () => {
  const bad = await reportsHandler({ httpMethod: 'POST', body: JSON.stringify({ lat: 99, lon: 77, severity: 'dense' }) });
  assert.equal(bad.statusCode, 400);

  const created = await reportsHandler({
    httpMethod: 'POST',
    body: JSON.stringify({ lat: 28.126, lon: 77.554, severity: 'dense', note: 'Jewar toll fog' }),
  });
  assert.equal(created.statusCode, 201);
  const body = JSON.parse(created.body);
  assert.equal(body.report.band.id, 'dense');
  assert.equal(body.report.verified, false);

  const list = await reportsHandler({ httpMethod: 'GET' });
  assert.equal(list.statusCode, 200);
  const listed = JSON.parse(list.body);
  assert.ok(listed.count >= 1);
});

test('parseMetarVisibilityMeters parses ICAO 4-digit metric codes and CAVOK accurately', () => {
  assert.equal(
    parseMetarVisibilityMeters('METAR VIDP 170400Z VRB02KT 0700 R28/1900 MIFG 14/11 Q1019', 0.43),
    700,
  );
  assert.equal(
    parseMetarVisibilityMeters('METAR VIAG 170330Z 36003KT 0400 R05/0525 FG VV/// 10/10 Q1018', 0.25),
    400,
  );
  assert.equal(parseMetarVisibilityMeters('METAR VIDP 171000Z 27006KT CAVOK 24/08 Q1015', '6+'), 10000);
  assert.equal(parseMetarVisibilityMeters('', 0.12), 193);
});

test('normalizeMetarStations deduplicates ICAO keeping newest fresh report and drops stale rows', () => {
  const nowMs = Date.parse('2026-12-17T04:15:00Z');
  const stations = normalizeMetarStations(
    [
      {
        icaoId: 'VIAG',
        lat: 27.156,
        lon: 77.961,
        reportTime: '2026-12-17T01:30:00Z',
        rawOb: 'METAR VIAG 170130Z 30003KT 0200 FG 10/10 Q1016',
      },
      {
        icaoId: 'VIAG',
        lat: 27.156,
        lon: 77.961,
        reportTime: '2026-12-17T03:30:00Z',
        rawOb: 'METAR VIAG 170330Z 36003KT 0400 FG 10/10 Q1018',
      },
      {
        icaoId: 'OLDX',
        lat: 28.0,
        lon: 77.0,
        reportTime: '2026-12-16T22:00:00Z',
        rawOb: 'METAR OLDX 162200Z 00000KT 0100 FG',
      },
    ],
    3.5 * 3600 * 1000,
    nowMs,
  );
  assert.equal(stations.length, 1);
  assert.equal(stations[0].icao, 'VIAG');
  assert.equal(stations[0].visibilityMeters, 400);

  const match = matchNearestMetar(stations, 27.1767, 78.0081, 80);
  assert.equal(match?.icao, 'VIAG');
});

test('applySmogCeiling and selectCheckpointReading anchor optimistic models to live METAR and haze', () => {
  const clearAir = applySmogCeiling(16000, 45, 50);
  assert.equal(clearAir.smogAdjusted, false);
  assert.equal(clearAir.visibilityMeters, 16000);

  const smog = applySmogCeiling(16000, 233, 81);
  assert.equal(smog.smogAdjusted, true);
  assert.ok(smog.visibilityMeters >= 1200 && smog.visibilityMeters < 3000);

  const chosen = selectCheckpointReading({
    primary: { status: 'ok', provider: 'Google Weather (real-time)', visibilityMeters: 16000, humidityPct: 74 },
    crossCheck: { status: 'ok', provider: 'Open-Meteo', visibilityMeters: 6140, humidityPct: 77 },
    metar: {
      icao: 'VIDP',
      distanceKm: 10.3,
      reportTimeUtc: '2026-12-17T04:00:00Z',
      visibilityMeters: 700,
      wxLabel: 'Shallow fog',
      tempC: 14,
      dewpC: 11,
      windKmh: 4,
    },
  });
  assert.equal(chosen.visibilityMeters, 700);
  assert.equal(chosen.isGroundSensor, true);
  assert.ok(chosen.provider.includes('VIDP'));
});

test('normalizeTafStations and matchTafAtTime anchor future intervals when IMD TAF predicts fog', () => {
  const fromSec = Math.floor(Date.parse('2026-12-17T20:00:00Z') / 1000);
  const toSec = Math.floor(Date.parse('2026-12-17T22:00:00Z') / 1000);
  const tafStations = normalizeTafStations(
    [{ icaoId: 'VIAG', fcsts: [{ timeFrom: fromSec, timeTo: toSec, visib: 0.5, wxString: 'FG' }] }],
    [{ icao: 'VIAG', name: 'Agra Intl', lat: 27.156, lon: 77.961 }],
  );
  assert.equal(tafStations.length, 1);

  const matched = matchTafAtTime(tafStations, 27.1767, 78.0081, '2026-12-17T21:00:00Z', 80);
  assert.ok(matched);
  assert.equal(matched.icao, 'VIAG');
  assert.ok(matched.visibilityMeters <= 810);

  const selected = selectCheckpointReading({
    primary: null,
    crossCheck: { status: 'ok', provider: 'Open-Meteo', visibilityMeters: 6000, temperatureC: 11, humidityPct: 88 },
    metar: null,
    taf: matched,
  });
  assert.equal(selected.isTafForecast, true);
  assert.equal(selected.visibilityMeters, matched.visibilityMeters);
  assert.equal(selected.temperatureC, 11);
});

test('putCachedForecast enforces optimistic lock version check and reports preserve concurrent writes', async () => {
  await putCachedForecast('cas-test#v1', { items: ['a'], version: 1 }, 60, { expectedVersion: 0 });
  await assert.rejects(
    () => putCachedForecast('cas-test#v1', { items: ['b'], version: 2 }, 60, { expectedVersion: 0 }),
    (err) => err.name === 'ConditionalCheckFailedException',
  );
  await putCachedForecast('cas-test#v1', { items: ['b'], version: 2 }, 60, { expectedVersion: 1 });
  const stored = await getCachedForecast('cas-test#v1');
  assert.equal(stored.version, 2);

  await Promise.all([
    reportsHandler({
      httpMethod: 'POST',
      body: JSON.stringify({ lat: 28.5, lon: 77.3, severity: 'moderate', note: 'Pin A' }),
    }),
    reportsHandler({
      httpMethod: 'POST',
      body: JSON.stringify({ lat: 27.6, lon: 77.7, severity: 'dense', note: 'Pin B' }),
    }),
  ]);
  const res = JSON.parse((await reportsHandler({ httpMethod: 'GET' })).body);
  const notes = new Set((res.reports || []).map((r) => r.note));
  assert.ok(notes.has('Pin A') && notes.has('Pin B'));
});

test('selectCorridorPoints picks nearby fixed hubs for Indian coordinates and falls back outside range', () => {
  const missing = selectCorridorPoints(NaN, NaN);
  assert.equal(missing.mode, 'default');
  assert.equal(missing.points[0].id, 'delhi-ito');

  const mumbai = selectCorridorPoints(19.076, 72.8777);
  assert.equal(mumbai.mode, 'nearby');
  assert.equal(mumbai.points.length, 6);
  assert.ok(mumbai.points.some((p) => p.id === 'navi-mumbai' || p.id === 'thane'));

  const london = selectCorridorPoints(51.5074, -0.1278);
  assert.equal(london.mode, 'default');
  assert.equal(london.points[0].id, 'delhi-ito');
});
