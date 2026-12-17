import { fetchJson } from './http.mjs';
import { buildCacheKey, getCachedForecast, putCachedForecast } from './cache.mjs';
import { fetchMetarStations, fetchTafStations, matchNearestMetar, matchTafAtTime } from './metar.mjs';

const MAX_HOUR_DELTA_MS = 90 * 60 * 1000;
const REALTIME_WINDOW_MS = 45 * 60 * 1000;
const METAR_ANCHOR_WINDOW_MS = 120 * 60 * 1000;
const GOOGLE_QUOTA_COOLDOWN_MS = 10 * 60 * 1000;
const DEFAULT_OPEN_METEO_URL = 'https://api.open-meteo.com/v1/forecast';
const DEFAULT_AIR_QUALITY_URL = 'https://air-quality-api.open-meteo.com/v1/air-quality';

function toCoarseGridKey(lat, lon, step = 0.2) {
  return `${(Math.round(lat / step) * step).toFixed(1)},${(Math.round(lon / step) * step).toFixed(1)}`;
}

let googleHourlyCooldownUntil = 0;
let googleCurrentCooldownUntil = 0;

export function applySmogCeiling(visibilityMeters, pm2_5, humidityPct) {
  if (typeof pm2_5 !== 'number' || !Number.isFinite(pm2_5) || pm2_5 < 100) {
    return { visibilityMeters, smogAdjusted: false };
  }
  const rh = typeof humidityPct === 'number' && Number.isFinite(humidityPct) ? humidityPct : 70;
  const rhFactor = rh >= 90 ? 2.4 : rh >= 80 ? 1.8 : rh >= 70 ? 1.4 : 1.0;
  const rawSmog = Math.round((900 / (pm2_5 * rhFactor)) * 1000);
  const floor = rh >= 90 && pm2_5 >= 250 ? 900 : 1200;
  const smogMeters = Math.max(floor, rawSmog);
  if (typeof visibilityMeters !== 'number' || !Number.isFinite(visibilityMeters) || smogMeters < visibilityMeters) {
    return { visibilityMeters: smogMeters, smogAdjusted: true };
  }
  return { visibilityMeters, smogAdjusted: false };
}

export function toHourBucketUtc(isoString) {
  const d = new Date(isoString);
  d.setUTCMinutes(0, 0, 0);
  return d.toISOString().slice(0, 13) + ':00Z';
}

function toMeters(vis) {
  if (!vis) return null;
  if (typeof vis === 'number' && Number.isFinite(vis)) return Math.round(vis);
  const val = Number(vis.distance);
  if (!Number.isFinite(val)) return null;
  const unit = String(vis.unit ?? 'METERS').toUpperCase();
  if (unit === 'KILOMETERS' || unit === 'KM') return Math.round(val * 1000);
  if (unit === 'MILES' || unit === 'MI') return Math.round(val * 1609.34);
  return Math.round(val);
}

function findClosestEntryByTime(entries, targetIso) {
  if (!Array.isArray(entries) || entries.length === 0) return null;
  const targetMs = Date.parse(targetIso);
  let best = null;
  let bestDiff = Infinity;

  for (const entry of entries) {
    const tMs = Date.parse(entry.validTimeUtc);
    if (Number.isNaN(tMs)) continue;
    const diff = Math.abs(tMs - targetMs);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = entry;
    }
  }
  return best ? { best, bestDiff } : null;
}

/**
 * Find the closest hourly forecast entry to etaUtc within 90 minutes.
 */
export function matchClosestHour(entries, etaUtc) {
  if (!Array.isArray(entries) || entries.length === 0) {
    return { status: 'unavailable', reason: 'No forecast hours returned' };
  }
  const found = findClosestEntryByTime(entries, etaUtc);
  if (!found) {
    return { status: 'unavailable', reason: 'No valid forecast timestamps' };
  }
  const { best, bestDiff } = found;
  if (bestDiff > MAX_HOUR_DELTA_MS) {
    return { ...best, status: 'coarse', reason: 'Nearest forecast hour is >90 min from ETA' };
  }
  if (best.visibilityMeters === null || best.visibilityMeters === undefined) {
    return { ...best, status: 'unavailable', reason: 'Visibility missing in provider payload' };
  }
  return { ...best, status: 'ok' };
}

/**
 * Fetch real-time current conditions from Google Weather API (currentConditions:lookup).
 */
async function fetchGoogleCurrent(lat, lon, apiKey) {
  const params = new URLSearchParams({
    key: apiKey,
    'location.latitude': String(lat),
    'location.longitude': String(lon),
  });
  const row = await fetchJson(
    `https://weather.googleapis.com/v1/currentConditions:lookup?${params.toString()}`,
    { noRetryOn429: true },
    4500,
  );
  const visibilityMeters = toMeters(row?.visibility);
  return {
    provider: 'Google Weather (real-time)',
    isRealtime: true,
    validTimeUtc: row?.currentTime ?? new Date().toISOString(),
    visibilityMeters,
    conditionLabel: row?.weatherCondition?.description?.text ?? row?.weatherCondition?.type ?? null,
    conditionCode: row?.weatherCondition?.type ?? null,
    temperatureC: row?.temperature?.degrees ?? null,
    humidityPct: row?.relativeHumidity ?? null,
    dewPointC: row?.dewPoint?.degrees ?? null,
    windSpeedKmh: row?.wind?.speed?.value ?? null,
    cloudCoverPct: row?.cloudCover ?? null,
    status: visibilityMeters !== null ? 'ok' : 'unavailable',
  };
}

/**
 * Fetch hourly forecast array from Google Maps Platform Weather API for one coarse grid cell.
 */
async function fetchGoogleHours(lat, lon, apiKey, hoursNeeded = 24) {
  const clampedHours = Math.min(240, Math.max(24, hoursNeeded));
  const maxPages = clampedHours <= 24 ? 1 : 3;
  const collected = [];
  let pageToken = '';

  for (let page = 0; page < maxPages; page++) {
    const params = new URLSearchParams({
      key: apiKey,
      'location.latitude': String(lat),
      'location.longitude': String(lon),
      hours: String(clampedHours),
    });
    if (pageToken) params.set('pageToken', pageToken);

    const data = await fetchJson(
      `https://weather.googleapis.com/v1/forecast/hours:lookup?${params.toString()}`,
      { noRetryOn429: true },
      5500,
    );
    const rows = Array.isArray(data?.forecastHours) ? data.forecastHours : [];
    for (const row of rows) {
      collected.push({
        provider: 'Google Weather API',
        validTimeUtc: row.interval?.startTime ?? null,
        visibilityMeters: toMeters(row.visibility),
        conditionLabel: row.weatherCondition?.description?.text ?? row.weatherCondition?.type ?? null,
        conditionCode: row.weatherCondition?.type ?? null,
        temperatureC: row.temperature?.degrees ?? null,
        humidityPct: row.relativeHumidity ?? null,
        dewPointC: row.dewPoint?.degrees ?? null,
        windSpeedKmh: row.wind?.speed?.value ?? null,
        cloudCoverPct: row.cloudCover ?? null,
      });
    }
    if (!data?.nextPageToken || collected.length >= clampedHours) break;
    pageToken = data.nextPageToken;
  }

  return collected;
}

/**
 * Fetch optional high-quota WeatherAPI.com forecast hours when WEATHERAPI_KEY is configured.
 */
async function fetchWeatherApiHours(lat, lon, apiKey, days = 3) {
  const params = new URLSearchParams({
    key: apiKey,
    q: `${lat},${lon}`,
    days: String(Math.min(3, Math.max(1, days))),
    aqi: 'no',
    alerts: 'no',
  });
  const data = await fetchJson(
    `https://api.weatherapi.com/v1/forecast.json?${params.toString()}`,
    { noRetryOn429: true },
    4500,
  );
  const daysList = data?.forecast?.forecastday ?? [];
  const entries = [];
  for (const day of daysList) {
    for (const hr of day?.hour ?? []) {
      const validTimeUtc = Number.isFinite(hr.time_epoch) ? new Date(hr.time_epoch * 1000).toISOString() : null;
      const visKm = Number(hr.vis_km);
      entries.push({
        provider: 'WeatherAPI.com',
        validTimeUtc,
        visibilityMeters: Number.isFinite(visKm) ? Math.round(visKm * 1000) : null,
        conditionLabel: hr.condition?.text ?? null,
        temperatureC: Number.isFinite(hr.temp_c) ? Number(hr.temp_c) : null,
        humidityPct: Number.isFinite(hr.humidity) ? Number(hr.humidity) : null,
        dewPointC: Number.isFinite(hr.dewpoint_c) ? Number(hr.dewpoint_c) : null,
        windSpeedKmh: Number.isFinite(hr.wind_kph) ? Number(hr.wind_kph) : null,
      });
    }
  }
  return entries;
}

export function buildOpenMeteoUrl(gridPoints, baseUrl = process.env.OPEN_METEO_URL || DEFAULT_OPEN_METEO_URL) {
  const url = new URL(baseUrl);
  url.searchParams.set('latitude', gridPoints.map((p) => p.lat).join(','));
  url.searchParams.set('longitude', gridPoints.map((p) => p.lon).join(','));
  url.searchParams.set(
    'current',
    'visibility,weather_code,temperature_2m,relative_humidity_2m,dew_point_2m,wind_speed_10m',
  );
  url.searchParams.set(
    'hourly',
    'visibility,weather_code,temperature_2m,relative_humidity_2m,dew_point_2m,wind_speed_10m',
  );
  url.searchParams.set('forecast_days', '7');
  url.searchParams.set('timezone', 'UTC');
  return url.toString();
}

/**
 * Fetch batched current + hourly forecasts from Open-Meteo for multiple grid points in one call.
 */
async function fetchOpenMeteoBatch(gridPoints) {
  if (gridPoints.length === 0) return new Map();

  const raw = await fetchJson(buildOpenMeteoUrl(gridPoints));
  const list = Array.isArray(raw) ? raw : [raw];
  const byGrid = new Map();

  gridPoints.forEach((pt, idx) => {
    const item = list[idx];
    const h = item?.hourly;
    const c = item?.current;
    const current =
      c && c.visibility !== undefined
        ? {
            provider: 'Open-Meteo (real-time)',
            isRealtime: true,
            validTimeUtc: c.time?.endsWith('Z') ? c.time : `${c.time}:00Z`.replace(':00:00Z', ':00Z'),
            visibilityMeters: c.visibility !== null ? Math.round(Number(c.visibility)) : null,
            wmoCode: c.weather_code ?? null,
            temperatureC: c.temperature_2m ?? null,
            humidityPct: c.relative_humidity_2m ?? null,
            dewPointC: c.dew_point_2m ?? null,
            windSpeedKmh: c.wind_speed_10m ?? null,
            modelGrid: item.latitude !== undefined ? `${item.latitude},${item.longitude}` : null,
            status: c.visibility !== null ? 'ok' : 'unavailable',
          }
        : null;

    const entries =
      h && Array.isArray(h.time)
        ? h.time.map((t, i) => ({
            provider: 'Open-Meteo',
            validTimeUtc: t.endsWith('Z') ? t : `${t}:00Z`.replace(':00:00Z', ':00Z'),
            visibilityMeters:
              h.visibility?.[i] !== null && h.visibility?.[i] !== undefined
                ? Math.round(Number(h.visibility[i]))
                : null,
            wmoCode: h.weather_code?.[i] ?? null,
            temperatureC: h.temperature_2m?.[i] ?? null,
            humidityPct: h.relative_humidity_2m?.[i] ?? null,
            dewPointC: h.dew_point_2m?.[i] ?? null,
            windSpeedKmh: h.wind_speed_10m?.[i] ?? null,
            modelGrid: item.latitude !== undefined ? `${item.latitude},${item.longitude}` : null,
          }))
        : [];

    byGrid.set(pt.gridKey, { current, entries });
  });

  return byGrid;
}

/**
 * Fetch batched hourly PM2.5 air quality from Open-Meteo to anchor radiation haze bounds.
 */
async function fetchOpenMeteoAirQualityBatch(gridPoints) {
  if (gridPoints.length === 0) return new Map();
  const url = new URL(DEFAULT_AIR_QUALITY_URL);
  url.searchParams.set('latitude', gridPoints.map((p) => p.lat).join(','));
  url.searchParams.set('longitude', gridPoints.map((p) => p.lon).join(','));
  url.searchParams.set('hourly', 'pm2_5');
  url.searchParams.set('forecast_days', '3');
  url.searchParams.set('timezone', 'UTC');

  const raw = await fetchJson(url.toString(), { noRetryOn429: true }, 4500);
  const list = Array.isArray(raw) ? raw : [raw];
  const byGrid = new Map();

  gridPoints.forEach((pt, idx) => {
    const h = list[idx]?.hourly;
    const entries =
      h && Array.isArray(h.time)
        ? h.time.map((t, i) => ({
            validTimeUtc: t.endsWith('Z') ? t : `${t}:00Z`.replace(':00:00Z', ':00Z'),
            pm2_5: h.pm2_5?.[i] !== null && h.pm2_5?.[i] !== undefined ? Number(h.pm2_5[i]) : null,
          }))
        : [];
    byGrid.set(pt.gridKey, entries);
  });

  return byGrid;
}

function enrichEntryWithAq(entry, aqEntries, targetIso) {
  if (!entry || entry.status === 'unavailable' || !Array.isArray(aqEntries) || aqEntries.length === 0) {
    return entry;
  }
  const found = findClosestEntryByTime(aqEntries, targetIso);
  const pm2_5 = found && found.bestDiff <= MAX_HOUR_DELTA_MS ? found.best.pm2_5 : null;
  if (pm2_5 === null) return entry;

  const { visibilityMeters, smogAdjusted } = applySmogCeiling(
    entry.visibilityMeters,
    pm2_5,
    entry.humidityPct,
  );
  return {
    ...entry,
    pm2_5: Math.round(pm2_5),
    smogAdjusted,
    visibilityMeters,
  };
}

function estimateRelativeHumidity(tempC, dewpC) {
  if (!Number.isFinite(tempC) || !Number.isFinite(dewpC)) return null;
  const es = Math.exp((17.625 * tempC) / (243.04 + tempC));
  const e = Math.exp((17.625 * dewpC) / (243.04 + dewpC));
  return Math.max(1, Math.min(100, Math.round((e / es) * 100)));
}

/**
 * Select the safest grounded visibility reading for one checkpoint across primary forecast,
 * Open-Meteo / WeatherAPI fallback, IMD TAF terminal forecasts, and live METAR sensors.
 */
export function selectCheckpointReading({ primary, crossCheck, metar, taf }) {
  const usingFallback = primary?.status !== 'ok' && crossCheck?.status === 'ok';
  const modelPick = usingFallback ? crossCheck : primary?.status === 'ok' ? primary : null;

  if (metar && (!modelPick || modelPick.visibilityMeters == null || metar.visibilityMeters < modelPick.visibilityMeters)) {
    const temperatureC = metar.tempC ?? modelPick?.temperatureC ?? null;
    const dewPointC = metar.dewpC ?? modelPick?.dewPointC ?? null;
    return {
      provider: `METAR ${metar.icao} (${metar.distanceKm} km)`,
      isRealtime: true,
      isGroundSensor: true,
      status: 'ok',
      validTimeUtc: metar.reportTimeUtc,
      visibilityMeters: metar.visibilityMeters,
      conditionLabel: metar.wxLabel ?? modelPick?.conditionLabel ?? null,
      wmoCode: modelPick?.wmoCode ?? null,
      temperatureC,
      dewPointC,
      humidityPct: modelPick?.humidityPct ?? estimateRelativeHumidity(temperatureC, dewPointC),
      windSpeedKmh: metar.windKmh ?? modelPick?.windSpeedKmh ?? null,
      pm2_5: modelPick?.pm2_5 ?? null,
      smogAdjusted: false,
      modelVisibilityMeters: modelPick?.visibilityMeters ?? null,
      metarObservation: metar,
    };
  }

  if (taf && (!modelPick || modelPick.visibilityMeters == null || taf.visibilityMeters < modelPick.visibilityMeters)) {
    return {
      provider: `IMD TAF ${taf.icao} (${taf.distanceKm} km)`,
      isRealtime: false,
      isTafForecast: true,
      status: 'ok',
      validTimeUtc: taf.validFromUtc,
      visibilityMeters: taf.visibilityMeters,
      conditionLabel: taf.wxLabel ?? modelPick?.conditionLabel ?? null,
      wmoCode: modelPick?.wmoCode ?? null,
      temperatureC: modelPick?.temperatureC ?? null,
      dewPointC: modelPick?.dewPointC ?? null,
      humidityPct: modelPick?.humidityPct ?? null,
      windSpeedKmh: modelPick?.windSpeedKmh ?? null,
      pm2_5: modelPick?.pm2_5 ?? null,
      smogAdjusted: false,
      modelVisibilityMeters: modelPick?.visibilityMeters ?? null,
      tafForecast: taf,
    };
  }

  return modelPick;
}

function isQuotaError(err) {
  return err?.status === 429 || /\b429\b|RESOURCE_EXHAUSTED|RATE_LIMIT_EXCEEDED/i.test(err?.message || '');
}

async function mapBounded(items, limit, fn) {
  const results = new Array(items.length);
  let cursor = 0;
  async function worker() {
    while (cursor < items.length) {
      const i = cursor++;
      results[i] = await fn(items[i], i);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

/**
 * Resolve primary (Google Weather real-time/hourly) + secondary (Open-Meteo) conditions for
 * sampled checkpoints, caching full grid payloads so overlapping routes avoid redundant quota calls.
 */
export async function resolveCheckpointsWeather(checkpoints, googleApiKey, options = {}) {
  const retrievedAtUtc = new Date().toISOString();
  const nowMs = Date.now();
  const isRealtimeDeparture = options.departureMode === 'realtime';

  const primaryByCheckpoint = new Array(checkpoints.length);
  const crossByCheckpoint = new Array(checkpoints.length);
  const metarByCheckpoint = new Array(checkpoints.length);
  const tafByCheckpoint = new Array(checkpoints.length);
  const weatherApiKey = options.weatherApiKey || process.env.WEATHERAPI_KEY || '';

  const uniqueGrids = new Map();
  const coarseGrids = new Map();
  checkpoints.forEach((cp) => {
    if (!uniqueGrids.has(cp.gridKey)) {
      uniqueGrids.set(cp.gridKey, { gridKey: cp.gridKey, lat: cp.lat, lon: cp.lon });
    }
    const cKey = toCoarseGridKey(cp.lat, cp.lon, 0.2);
    if (!coarseGrids.has(cKey)) {
      coarseGrids.set(cKey, { gridKey: cKey, lat: cp.lat, lon: cp.lon });
    }
  });

  const maxEtaMs = Math.max(...checkpoints.map((c) => Date.parse(c.etaUtc)));
  const rawHoursNeeded = Math.ceil(Math.max(12, (maxEtaMs - nowMs) / 3600000) + 9);
  const hoursNeeded = rawHoursNeeded <= 24 ? 24 : Math.min(240, rawHoursNeeded);
  const horizonTier = hoursNeeded <= 24 ? '24h' : hoursNeeded <= 48 ? '48h' : '240h';

  const googleGridHours = new Map();
  const googleGridCurrent = new Map();
  const meteoGridData = new Map();
  const weatherApiHours = new Map();
  const aqGridEntries = new Map();
  let cacheHits = 0;
  let cacheMisses = 0;
  let googleQuotaExceeded = nowMs < googleHourlyCooldownUntil;

  // Check grid-level cache first (fine 0.04° for Open-Meteo/AQ, coarse 0.2° to conserve Google quota)
  const googleHourMisses = [];
  const googleCurMisses = [];
  const meteoMisses = [];
  const weatherApiMisses = [];
  const aqMisses = [];

  const nearTermGrids = new Set();
  const hasNearTermMetarWindow = checkpoints.some(
    (cp) => Math.abs(Date.parse(cp.etaUtc) - nowMs) <= METAR_ANCHOR_WINDOW_MS,
  );
  if (isRealtimeDeparture) {
    checkpoints.forEach((cp) => {
      if (Math.abs(Date.parse(cp.etaUtc) - nowMs) <= REALTIME_WINDOW_MS) {
        nearTermGrids.add(toCoarseGridKey(cp.lat, cp.lon, 0.2));
      }
    });
  }

  const [metarStations] = await Promise.all([
    hasNearTermMetarWindow ? fetchMetarStations(checkpoints) : Promise.resolve([]),
    Promise.all([
      ...Array.from(coarseGrids.values()).map(async (cg) => {
        const [ghCached, gcCached, waCached] = await Promise.all([
          getCachedForecast(buildCacheKey('google-grid', cg.gridKey, horizonTier)).catch(() => null),
          nearTermGrids.has(cg.gridKey)
            ? getCachedForecast(buildCacheKey('google-cur', cg.gridKey, 'now')).catch(() => null)
            : Promise.resolve(null),
          weatherApiKey
            ? getCachedForecast(buildCacheKey('weatherapi-grid', cg.gridKey, '3d')).catch(() => null)
            : Promise.resolve(null),
        ]);
        if (ghCached?.hours) {
          googleGridHours.set(cg.gridKey, { ok: true, hours: ghCached.hours, fromCache: true });
        } else {
          googleHourMisses.push(cg);
        }
        if (nearTermGrids.has(cg.gridKey)) {
          if (gcCached?.current) {
            googleGridCurrent.set(cg.gridKey, { ok: true, current: gcCached.current, fromCache: true });
          } else {
            googleCurMisses.push(cg);
          }
        }
        if (weatherApiKey) {
          if (waCached?.hours) {
            weatherApiHours.set(cg.gridKey, waCached.hours);
          } else {
            weatherApiMisses.push(cg);
          }
        }
      }),
      ...Array.from(uniqueGrids.values()).map(async (g) => {
        const [mCached, aqCached] = await Promise.all([
          getCachedForecast(buildCacheKey('openmeteo-grid', g.gridKey, '7d')).catch(() => null),
          getCachedForecast(buildCacheKey('openmeteo-aq', g.gridKey, '3d')).catch(() => null),
        ]);
        if (mCached?.data) {
          meteoGridData.set(g.gridKey, { ...mCached.data, fromCache: true });
        } else {
          meteoMisses.push(g);
        }
        if (aqCached?.entries) {
          aqGridEntries.set(g.gridKey, aqCached.entries);
        } else {
          aqMisses.push(g);
        }
      }),
    ]),
  ]);

  const cacheWrites = [];
  const tafStationsPromise = fetchTafStations(checkpoints, metarStations);

  if (googleApiKey && googleCurMisses.length > 0 && nowMs >= googleCurrentCooldownUntil) {
    let abortCurrentQuota = false;
    await mapBounded(googleCurMisses, 3, async (cg) => {
      if (abortCurrentQuota) return;
      try {
        const current = await fetchGoogleCurrent(cg.lat, cg.lon, googleApiKey);
        googleGridCurrent.set(cg.gridKey, { ok: true, current, fromCache: false });
        if (current.status === 'ok') {
          cacheWrites.push(
            putCachedForecast(buildCacheKey('google-cur', cg.gridKey, 'now'), { current }, 600).catch(() => {}),
          );
        }
      } catch (err) {
        if (isQuotaError(err)) {
          abortCurrentQuota = true;
          googleCurrentCooldownUntil = Date.now() + GOOGLE_QUOTA_COOLDOWN_MS;
          googleQuotaExceeded = true;
        }
        googleGridCurrent.set(cg.gridKey, { ok: false, error: err.message });
      }
    });
  }

  if (googleApiKey && googleHourMisses.length > 0 && !googleQuotaExceeded) {
    await mapBounded(googleHourMisses, 3, async (cg) => {
      if (googleQuotaExceeded) return;
      try {
        const hours = await fetchGoogleHours(cg.lat, cg.lon, googleApiKey, hoursNeeded);
        googleGridHours.set(cg.gridKey, { ok: true, hours, fromCache: false });
        if (hours.length > 0) {
          cacheWrites.push(
            putCachedForecast(
              buildCacheKey('google-grid', cg.gridKey, horizonTier),
              { hours },
              1800,
            ).catch(() => {}),
          );
        }
      } catch (err) {
        if (isQuotaError(err)) {
          googleHourlyCooldownUntil = Date.now() + GOOGLE_QUOTA_COOLDOWN_MS;
          googleQuotaExceeded = true;
        }
        googleGridHours.set(cg.gridKey, { ok: false, error: err.message });
      }
    });
  }

  const [tafStations] = await Promise.all([
    tafStationsPromise,
    meteoMisses.length > 0
      ? fetchOpenMeteoBatch(meteoMisses)
          .then((batch) => {
            batch.forEach((data, gridKey) => {
              meteoGridData.set(gridKey, { ...data, fromCache: false });
              cacheWrites.push(
                putCachedForecast(buildCacheKey('openmeteo-grid', gridKey, '7d'), { data }, 1800).catch(() => {}),
              );
            });
          })
          .catch(() => {})
      : Promise.resolve(),
    aqMisses.length > 0
      ? fetchOpenMeteoAirQualityBatch(aqMisses)
          .then((aqBatch) => {
            aqBatch.forEach((entries, gridKey) => {
              aqGridEntries.set(gridKey, entries);
              cacheWrites.push(
                putCachedForecast(buildCacheKey('openmeteo-aq', gridKey, '3d'), { entries }, 1800).catch(() => {}),
              );
            });
          })
          .catch(() => {})
      : Promise.resolve(),
    weatherApiKey && weatherApiMisses.length > 0
      ? mapBounded(weatherApiMisses, 3, async (cg) => {
          try {
            const hours = await fetchWeatherApiHours(cg.lat, cg.lon, weatherApiKey, 3);
            weatherApiHours.set(cg.gridKey, hours);
            if (hours.length > 0) {
              cacheWrites.push(
                putCachedForecast(buildCacheKey('weatherapi-grid', cg.gridKey, '3d'), { hours }, 1800).catch(() => {}),
              );
            }
          } catch {
            // Optional secondary API failure leaves Open-Meteo active
          }
        })
      : Promise.resolve(),
  ]);

  await Promise.all(cacheWrites);

  checkpoints.forEach((cp, idx) => {
    const cKey = toCoarseGridKey(cp.lat, cp.lon, 0.2);
    const isNearRealtime =
      isRealtimeDeparture && Math.abs(Date.parse(cp.etaUtc) - nowMs) <= REALTIME_WINDOW_MS;
    const isWithinMetarWindow = Math.abs(Date.parse(cp.etaUtc) - nowMs) <= METAR_ANCHOR_WINDOW_MS;
    const aqEntries = aqGridEntries.get(cp.gridKey);

    metarByCheckpoint[idx] = isWithinMetarWindow
      ? matchNearestMetar(metarStations, cp.lat, cp.lon, 80)
      : null;
    tafByCheckpoint[idx] = matchTafAtTime(tafStations, cp.lat, cp.lon, cp.etaUtc, 80);

    // Resolve Google Weather (prefer real-time currentConditions for immediate road segments)
    if (!googleApiKey) {
      cacheMisses++;
      primaryByCheckpoint[idx] = {
        provider: 'Google Weather API',
        status: 'unavailable',
        reason: 'Google Weather API key not configured',
        retrievedAtUtc,
      };
    } else {
      const curRes = isNearRealtime ? googleGridCurrent.get(cKey) : null;
      if (curRes?.ok && curRes.current?.status === 'ok') {
        if (curRes.fromCache) cacheHits++;
        else cacheMisses++;
        primaryByCheckpoint[idx] = enrichEntryWithAq(
          { ...curRes.current, retrievedAtUtc, fromCache: curRes.fromCache },
          aqEntries,
          cp.etaUtc,
        );
      } else {
        const hrsRes = googleGridHours.get(cKey);
        if (!hrsRes?.ok) {
          cacheMisses++;
          primaryByCheckpoint[idx] = {
            provider: 'Google Weather API',
            status: 'unavailable',
            reason:
              hrsRes?.error ??
              curRes?.error ??
              (googleQuotaExceeded ? 'Google hourly quota exceeded (429)' : 'Provider fetch failed'),
            retrievedAtUtc,
          };
        } else {
          if (hrsRes.fromCache) cacheHits++;
          else cacheMisses++;
          primaryByCheckpoint[idx] = enrichEntryWithAq(
            {
              ...matchClosestHour(hrsRes.hours, cp.etaUtc),
              retrievedAtUtc,
              fromCache: hrsRes.fromCache,
            },
            aqEntries,
            cp.etaUtc,
          );
        }
      }
    }

    // Resolve secondary fallback (prefer WeatherAPI.com if configured and lower visibility, else Open-Meteo)
    const waEntries = weatherApiHours.get(cKey);
    const waMatch = waEntries ? enrichEntryWithAq(matchClosestHour(waEntries, cp.etaUtc), aqEntries, cp.etaUtc) : null;
    const mData = meteoGridData.get(cp.gridKey);
    const omEntry = !mData
      ? null
      : isNearRealtime && mData.current?.status === 'ok'
        ? enrichEntryWithAq({ ...mData.current, retrievedAtUtc, fromCache: mData.fromCache }, aqEntries, cp.etaUtc)
        : enrichEntryWithAq(
            { ...matchClosestHour(mData.entries, cp.etaUtc), retrievedAtUtc, fromCache: mData.fromCache },
            aqEntries,
            cp.etaUtc,
          );

    if (
      waMatch?.status === 'ok' &&
      (omEntry?.status !== 'ok' || waMatch.visibilityMeters < omEntry.visibilityMeters)
    ) {
      crossByCheckpoint[idx] = { ...waMatch, retrievedAtUtc };
    } else if (omEntry) {
      crossByCheckpoint[idx] = omEntry;
    } else {
      crossByCheckpoint[idx] = {
        provider: 'Open-Meteo',
        status: 'unavailable',
        reason: 'Open-Meteo fetch failed',
        retrievedAtUtc,
      };
    }
  });

  return {
    retrievedAtUtc,
    cacheHits,
    cacheMisses,
    googleQuotaExceeded,
    metarStationCount: metarStations.length,
    tafStationCount: tafStations.length,
    primaryByCheckpoint,
    crossByCheckpoint,
    metarByCheckpoint,
    tafByCheckpoint,
    evaluateAtOffsetHours(checkpointList, offsetHours) {
      const shiftMs = offsetHours * 3600 * 1000;
      return checkpointList.map((cp) => {
        const shiftedEta = new Date(Date.parse(cp.etaUtc) + shiftMs).toISOString();
        const cKey = toCoarseGridKey(cp.lat, cp.lon, 0.2);
        const gHrs = googleGridHours.get(cKey);
        const waHrs = weatherApiHours.get(cKey);
        const mData = meteoGridData.get(cp.gridKey);
        const aqEntries = aqGridEntries.get(cp.gridKey);
        const tafSlot = matchTafAtTime(tafStations, cp.lat, cp.lon, shiftedEta, 80);

        const gMatch = gHrs?.ok ? enrichEntryWithAq(matchClosestHour(gHrs.hours, shiftedEta), aqEntries, shiftedEta) : null;
        const waMatch = waHrs ? enrichEntryWithAq(matchClosestHour(waHrs, shiftedEta), aqEntries, shiftedEta) : null;
        const mMatch = mData?.entries
          ? enrichEntryWithAq(matchClosestHour(mData.entries, shiftedEta), aqEntries, shiftedEta)
          : null;
        const modelVis =
          gMatch?.status === 'ok'
            ? gMatch.visibilityMeters
            : waMatch?.status === 'ok' && (mMatch?.status !== 'ok' || waMatch.visibilityMeters < mMatch.visibilityMeters)
              ? waMatch.visibilityMeters
              : mMatch?.status === 'ok'
                ? mMatch.visibilityMeters
                : null;
        if (tafSlot && (modelVis === null || tafSlot.visibilityMeters < modelVis)) {
          return tafSlot.visibilityMeters;
        }
        return modelVis;
      });
    },
  };
}
