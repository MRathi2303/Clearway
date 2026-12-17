import { buildCacheKey, getCachedForecast, putCachedForecast } from './cache.mjs';
import { fetchJson } from './http.mjs';
import { haversineKm } from './routeSampler.mjs';

const METAR_API_URL = 'https://aviationweather.gov/api/data/metar';
const TAF_API_URL = 'https://aviationweather.gov/api/data/taf';
const METAR_CACHE_TTL_SEC = 600;
const TAF_CACHE_TTL_SEC = 1800;
const METAR_MAX_AGE_MS = 3.5 * 3600 * 1000;

const WX_CODE_LABELS = {
  FG: 'Fog',
  MIFG: 'Shallow fog',
  BCFG: 'Patchy fog',
  PRFG: 'Partial fog',
  FZFG: 'Freezing fog',
  BR: 'Mist',
  HZ: 'Haze',
  FU: 'Smoke',
};

/**
 * Extract prevailing surface visibility in meters from ICAO raw METAR text,
 * falling back to aviationweather.gov's statute-mile visib field if needed.
 */
export function parseMetarVisibilityMeters(rawOb, visibStatuteMiles) {
  const raw = String(rawOb || '');
  const match = raw.match(
    /\b(?:\d{3}|VRB)\d{2,3}(?:G\d{2,3})?(?:KT|MPS)\s+(?:\d{3}V\d{3}\s+)?(\d{4}|CAVOK)\b/i,
  );
  if (match) {
    const token = match[1].toUpperCase();
    if (token === 'CAVOK' || token === '9999') return 10000;
    const parsed = Number.parseInt(token, 10);
    if (Number.isFinite(parsed) && parsed >= 0) return parsed;
  }

  if (typeof visibStatuteMiles === 'number' && Number.isFinite(visibStatuteMiles)) {
    return Math.max(0, Math.round(visibStatuteMiles * 1609.34));
  }
  const str = String(visibStatuteMiles || '').trim();
  if (/^(6|10)\+?$/.test(str) || str.endsWith('+')) return 10000;
  const num = Number.parseFloat(str);
  return Number.isFinite(num) && num >= 0 ? Math.round(num * 1609.34) : null;
}

function formatWxLabel(wxString) {
  const tokens = String(wxString || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  for (const t of tokens) {
    const cleaned = t.replace(/^[+-]/, '').toUpperCase();
    if (WX_CODE_LABELS[cleaned]) return WX_CODE_LABELS[cleaned];
  }
  return tokens[0] || null;
}

function buildMetarRegionBbox(checkpoints, padDeg = 1.2) {
  if (!Array.isArray(checkpoints) || checkpoints.length === 0) return null;
  let minLat = Infinity;
  let minLon = Infinity;
  let maxLat = -Infinity;
  let maxLon = -Infinity;

  for (const cp of checkpoints) {
    if (!Number.isFinite(cp?.lat) || !Number.isFinite(cp?.lon)) continue;
    minLat = Math.min(minLat, cp.lat);
    minLon = Math.min(minLon, cp.lon);
    maxLat = Math.max(maxLat, cp.lat);
    maxLon = Math.max(maxLon, cp.lon);
  }
  if (!Number.isFinite(minLat)) return null;

  const snapDown = (v) => (Math.floor((v - padDeg) * 2) / 2).toFixed(1);
  const snapUp = (v) => (Math.ceil((v + padDeg) * 2) / 2).toFixed(1);
  const sLat = Math.max(-90, Number(snapDown(minLat)));
  const sLon = Math.max(-180, Number(snapDown(minLon)));
  const nLat = Math.min(90, Number(snapUp(maxLat)));
  const nLon = Math.min(180, Number(snapUp(maxLon)));

  const bbox = `${sLat},${sLon},${nLat},${nLon}`;
  return { bbox, key: bbox };
}

/**
 * Deduplicate raw ICAO METAR rows, keeping only the newest valid report per station within maxAgeMs.
 */
export function normalizeMetarStations(rawList, maxAgeMs = METAR_MAX_AGE_MS, nowMs = Date.now()) {
  if (!Array.isArray(rawList)) return [];
  const latestByIcao = new Map();

  for (const row of rawList) {
    const icao = String(row?.icaoId || '').trim().toUpperCase();
    if (!icao || !Number.isFinite(row?.lat) || !Number.isFinite(row?.lon)) continue;

    const obsMs = Date.parse(row.reportTime || '');
    if (!Number.isFinite(obsMs) || nowMs - obsMs > maxAgeMs || obsMs - nowMs > 30 * 60 * 1000) continue;

    const visibilityMeters = parseMetarVisibilityMeters(row.rawOb, row.visib);
    if (visibilityMeters === null) continue;

    const existing = latestByIcao.get(icao);
    if (existing && existing._obsMs >= obsMs) continue;

    latestByIcao.set(icao, {
      _obsMs: obsMs,
      icao,
      name: row.name || icao,
      lat: Number(row.lat),
      lon: Number(row.lon),
      reportTimeUtc: new Date(obsMs).toISOString(),
      visibilityMeters,
      wxString: row.wxString || null,
      wxLabel: formatWxLabel(row.wxString),
      tempC: Number.isFinite(row.temp) ? Number(row.temp) : null,
      dewpC: Number.isFinite(row.dewp) ? Number(row.dewp) : null,
      windKmh: Number.isFinite(row.wspd) ? Math.round(Number(row.wspd) * 1.852) : null,
      rawOb: row.rawOb || null,
    });
  }

  return Array.from(latestByIcao.values()).map(({ _obsMs, ...station }) => station);
}

/**
 * Fetch and cache regional live METAR surface stations around the supplied route checkpoints.
 */
export async function fetchMetarStations(checkpoints) {
  const region = buildMetarRegionBbox(checkpoints);
  if (!region) return [];

  const cacheKey = buildCacheKey('metar-bbox', region.key, '3h');
  const cached = await getCachedForecast(cacheKey).catch(() => null);
  if (Array.isArray(cached?.stations)) return cached.stations;

  try {
    const url = `${METAR_API_URL}?bbox=${encodeURIComponent(region.bbox)}&hours=3&format=json`;
    const raw = await fetchJson(url, { noRetryOn429: true }, 4500);
    const stations = normalizeMetarStations(raw);
    await putCachedForecast(cacheKey, { stations }, METAR_CACHE_TTL_SEC).catch(() => {});
    return stations;
  } catch {
    return [];
  }
}

export function normalizeTafStations(rawList, metarStations = []) {
  if (!Array.isArray(rawList)) return [];
  const coordsByIcao = new Map(metarStations.map((s) => [s.icao, { lat: s.lat, lon: s.lon, name: s.name }]));
  const normalized = [];

  for (const row of rawList) {
    const icao = String(row?.icaoId || '').trim().toUpperCase();
    const ref = coordsByIcao.get(icao);
    const lat = Number.isFinite(row?.lat) ? Number(row.lat) : ref?.lat;
    const lon = Number.isFinite(row?.lon) ? Number(row.lon) : ref?.lon;
    if (!icao || !Number.isFinite(lat) || !Number.isFinite(lon) || !Array.isArray(row?.fcsts)) continue;

    const intervals = [];
    for (const f of row.fcsts) {
      if (!Number.isFinite(f?.timeFrom) || !Number.isFinite(f?.timeTo)) continue;
      const visMeters =
        f.visib !== '' && f.visib !== null && f.visib !== undefined
          ? parseMetarVisibilityMeters('', f.visib)
          : null;
      if (visMeters === null) continue;
      intervals.push({
        fromMs: f.timeFrom * 1000,
        toMs: f.timeTo * 1000,
        visibilityMeters: visMeters,
        wxString: f.wxString || null,
        wxLabel: formatWxLabel(f.wxString),
      });
    }
    if (intervals.length > 0) {
      normalized.push({ icao, name: row.name || ref?.name || icao, lat, lon, intervals });
    }
  }
  return normalized;
}

/**
 * Fetch and cache regional IMD/ICAO TAF terminal visibility forecasts alongside METARs.
 */
export async function fetchTafStations(checkpoints, metarStations = []) {
  const region = buildMetarRegionBbox(checkpoints);
  if (!region) return [];

  const cacheKey = buildCacheKey('taf-bbox', region.key, '24h');
  const cached = await getCachedForecast(cacheKey).catch(() => null);
  if (Array.isArray(cached?.stations)) return cached.stations;

  try {
    const url = `${TAF_API_URL}?bbox=${encodeURIComponent(region.bbox)}&format=json`;
    const raw = await fetchJson(url, { noRetryOn429: true }, 4500);
    const stations = normalizeTafStations(raw, metarStations);
    await putCachedForecast(cacheKey, { stations }, TAF_CACHE_TTL_SEC).catch(() => {});
    return stations;
  } catch {
    return [];
  }
}

/**
 * Match an airport TAF visibility forecast interval for a coordinate and target arrival timestamp.
 */
export function matchTafAtTime(tafStations, lat, lon, etaIso, maxDistanceKm = 80) {
  if (!Array.isArray(tafStations) || tafStations.length === 0) return null;
  const etaMs = Date.parse(etaIso);
  if (!Number.isFinite(etaMs)) return null;

  let nearest = null;
  let bestDist = Infinity;
  for (const st of tafStations) {
    const distKm = haversineKm([lon, lat], [st.lon, st.lat]);
    if (distKm <= maxDistanceKm && distKm < bestDist) {
      bestDist = distKm;
      nearest = st;
    }
  }
  if (!nearest) return null;

  const slot =
    nearest.intervals.find((iv) => etaMs >= iv.fromMs && etaMs <= iv.toMs) ?? null;
  if (!slot) return null;

  return {
    icao: nearest.icao,
    name: nearest.name,
    distanceKm: Number(bestDist.toFixed(1)),
    visibilityMeters: slot.visibilityMeters,
    wxString: slot.wxString,
    wxLabel: slot.wxLabel,
    validFromUtc: new Date(slot.fromMs).toISOString(),
    validToUtc: new Date(slot.toMs).toISOString(),
  };
}

/**
 * Find the closest METAR ground station within maxDistanceKm of a coordinate.
 */
export function matchNearestMetar(stations, lat, lon, maxDistanceKm = 80) {
  if (!Array.isArray(stations) || stations.length === 0) return null;
  let best = null;
  let bestDist = Infinity;

  for (const st of stations) {
    const distKm = haversineKm([lon, lat], [st.lon, st.lat]);
    if (distKm <= maxDistanceKm && distKm < bestDist) {
      bestDist = distKm;
      best = { ...st, distanceKm: Number(distKm.toFixed(1)) };
    }
  }
  return best;
}
