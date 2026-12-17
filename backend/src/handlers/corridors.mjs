import { jsonResponse } from '../lib/http.mjs';
import { haversineKm, toGridKey } from '../lib/routeSampler.mjs';
import { getSecret } from '../lib/secrets.mjs';
import { classifyFogFormation, classifyVisibility } from '../lib/visibility.mjs';
import { resolveCheckpointsWeather, selectCheckpointReading } from '../lib/weather.mjs';

const DEFAULT_SCOPE_LABEL = 'North India highway watch';
const NEARBY_SCOPE_LABEL = 'Nearby highway watch';
const MAX_NEARBY_RADIUS_KM = 500;

const PRESET_CORRIDOR_POINTS = [
  { id: 'delhi-ito', name: 'Delhi NCR', highway: 'NH-44 / DND', lat: 28.6289, lon: 77.241 },
  { id: 'jewar', name: 'Jewar Expy', highway: 'Yamuna Expy', lat: 28.126, lon: 77.554 },
  { id: 'mathura', name: 'Mathura', highway: 'NH-19', lat: 27.4924, lon: 77.6737 },
  { id: 'agra', name: 'Agra Entry', highway: 'Taj / NH-19', lat: 27.1767, lon: 78.0081 },
  { id: 'panipat', name: 'Panipat', highway: 'NH-44', lat: 29.3909, lon: 76.9635 },
  { id: 'karnal', name: 'Karnal', highway: 'NH-44', lat: 29.6857, lon: 76.9905 },
];

const REGIONAL_CORRIDOR_POINTS = [
  ...PRESET_CORRIDOR_POINTS,
  { id: 'gurugram', name: 'Gurugram', highway: 'NH-48', lat: 28.4595, lon: 77.0266 },
  { id: 'meerut', name: 'Meerut Expy', highway: 'NE-3', lat: 28.9845, lon: 77.7064 },
  { id: 'moradabad', name: 'Moradabad', highway: 'NH-9', lat: 28.8386, lon: 78.7733 },
  { id: 'aligarh', name: 'Aligarh', highway: 'NH-34', lat: 27.8974, lon: 78.088 },
  { id: 'ambala', name: 'Ambala', highway: 'NH-44', lat: 30.3782, lon: 76.7767 },
  { id: 'chandigarh', name: 'Chandigarh', highway: 'NH-5', lat: 30.7333, lon: 76.7794 },
  { id: 'ludhiana', name: 'Ludhiana', highway: 'NH-44', lat: 30.901, lon: 75.8573 },
  { id: 'jalandhar', name: 'Jalandhar', highway: 'NH-44', lat: 31.326, lon: 75.5762 },
  { id: 'amritsar', name: 'Amritsar', highway: 'NH-3', lat: 31.634, lon: 74.8723 },
  { id: 'lucknow', name: 'Lucknow', highway: 'NH-27', lat: 26.8467, lon: 80.9462 },
  { id: 'kanpur', name: 'Kanpur', highway: 'NH-19', lat: 26.4499, lon: 80.3319 },
  { id: 'prayagraj', name: 'Prayagraj', highway: 'NH-19', lat: 25.4358, lon: 81.8463 },
  { id: 'varanasi', name: 'Varanasi', highway: 'NH-19', lat: 25.3176, lon: 82.9739 },
  { id: 'jaipur', name: 'Jaipur', highway: 'NH-48', lat: 26.9124, lon: 75.7873 },
  { id: 'ajmer', name: 'Ajmer', highway: 'NH-48', lat: 26.4499, lon: 74.6399 },
  { id: 'udaipur', name: 'Udaipur', highway: 'NH-48', lat: 24.5854, lon: 73.7125 },
  { id: 'ahmedabad', name: 'Ahmedabad', highway: 'NE-1', lat: 23.0225, lon: 72.5714 },
  { id: 'vadodara', name: 'Vadodara', highway: 'NE-1', lat: 22.3072, lon: 73.1812 },
  { id: 'surat', name: 'Surat', highway: 'NH-48', lat: 21.1702, lon: 72.8311 },
  { id: 'rajkot', name: 'Rajkot', highway: 'NH-27', lat: 22.3039, lon: 70.8022 },
  { id: 'thane', name: 'Thane', highway: 'NH-48', lat: 19.2183, lon: 72.9781 },
  { id: 'navi-mumbai', name: 'Navi Mumbai', highway: 'MPEW', lat: 19.033, lon: 73.0297 },
  { id: 'lonavala', name: 'Lonavala', highway: 'Mumbai–Pune Expy', lat: 18.7557, lon: 73.4091 },
  { id: 'pune', name: 'Pune Entry', highway: 'NH-48', lat: 18.5204, lon: 73.8567 },
  { id: 'nashik', name: 'Nashik', highway: 'NH-160', lat: 19.9975, lon: 73.7898 },
  { id: 'aurangabad', name: 'Chh. Sambhajinagar', highway: 'Samruddhi Expy', lat: 19.8762, lon: 75.3433 },
  { id: 'nagpur', name: 'Nagpur', highway: 'NH-44', lat: 21.1458, lon: 79.0882 },
  { id: 'indore', name: 'Indore', highway: 'NH-52', lat: 22.7196, lon: 75.8577 },
  { id: 'bhopal', name: 'Bhopal', highway: 'NH-46', lat: 23.2599, lon: 77.4126 },
  { id: 'gwalior', name: 'Gwalior', highway: 'NH-44', lat: 26.2183, lon: 78.1828 },
  { id: 'bengaluru-ne', name: 'Bengaluru NE', highway: 'NH-44', lat: 13.1986, lon: 77.7066 },
  { id: 'tumakuru', name: 'Tumakuru', highway: 'NH-48', lat: 13.3379, lon: 77.1173 },
  { id: 'mysuru', name: 'Mysuru Expy', highway: 'NH-275', lat: 12.2958, lon: 76.6394 },
  { id: 'hosur', name: 'Hosur', highway: 'NH-44', lat: 12.7409, lon: 77.8253 },
  { id: 'hassan', name: 'Hassan', highway: 'NH-75', lat: 13.0033, lon: 76.1004 },
  { id: 'hubballi', name: 'Hubballi', highway: 'NH-48', lat: 15.3647, lon: 75.124 },
  { id: 'hyderabad', name: 'Hyderabad ORR', highway: 'NH-44', lat: 17.385, lon: 78.4867 },
  { id: 'vijayawada', name: 'Vijayawada', highway: 'NH-16', lat: 16.5062, lon: 80.648 },
  { id: 'warangal', name: 'Warangal', highway: 'NH-163', lat: 17.9689, lon: 79.5941 },
  { id: 'visakhapatnam', name: 'Visakhapatnam', highway: 'NH-16', lat: 17.6868, lon: 83.2185 },
  { id: 'chennai', name: 'Chennai Bypass', highway: 'NH-48', lat: 13.0827, lon: 80.2707 },
  { id: 'vellore', name: 'Vellore', highway: 'NH-48', lat: 12.9165, lon: 79.1325 },
  { id: 'salem', name: 'Salem', highway: 'NH-44', lat: 11.6643, lon: 78.146 },
  { id: 'coimbatore', name: 'Coimbatore', highway: 'NH-544', lat: 11.0168, lon: 76.9558 },
  { id: 'madurai', name: 'Madurai', highway: 'NH-44', lat: 9.9252, lon: 78.1198 },
  { id: 'kochi', name: 'Kochi', highway: 'NH-544', lat: 9.9312, lon: 76.2673 },
  { id: 'kolkata', name: 'Kolkata Dankuni', highway: 'NH-19', lat: 22.6713, lon: 88.2994 },
  { id: 'durgapur', name: 'Durgapur', highway: 'NH-19', lat: 23.5204, lon: 87.3119 },
  { id: 'kharagpur', name: 'Kharagpur', highway: 'NH-16', lat: 22.346, lon: 87.232 },
  { id: 'bhubaneswar', name: 'Bhubaneswar', highway: 'NH-16', lat: 20.2961, lon: 85.8245 },
  { id: 'patna', name: 'Patna', highway: 'NH-19', lat: 25.5941, lon: 85.1376 },
  { id: 'ranchi', name: 'Ranchi', highway: 'NH-33', lat: 23.3441, lon: 85.3096 },
  { id: 'siliguri', name: 'Siliguri', highway: 'NH-27', lat: 26.7271, lon: 88.3953 },
  { id: 'guwahati', name: 'Guwahati', highway: 'NH-27', lat: 26.1445, lon: 91.7362 },
];

function buildCheckpointRows(points, etaUtc) {
  return points.map((p, index) => ({
    index,
    lat: p.lat,
    lon: p.lon,
    distanceKm: 0,
    etaUtc,
    gridKey: toGridKey(p.lat, p.lon),
  }));
}

/**
 * Select 6 fixed highway watch points nearest the user, or fall back to North India defaults.
 */
export function selectCorridorPoints(lat, lon) {
  const validCoords =
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    Math.abs(lat) <= 90 &&
    Math.abs(lon) <= 180;
  if (!validCoords) {
    return { mode: 'default', scopeLabel: DEFAULT_SCOPE_LABEL, points: PRESET_CORRIDOR_POINTS };
  }

  const ranked = REGIONAL_CORRIDOR_POINTS.map((point) => ({
    ...point,
    distanceKm: Math.round(haversineKm([lon, lat], [point.lon, point.lat])),
  })).sort((a, b) => a.distanceKm - b.distanceKm);

  if (ranked[0].distanceKm > MAX_NEARBY_RADIUS_KM) {
    return { mode: 'default', scopeLabel: DEFAULT_SCOPE_LABEL, points: PRESET_CORRIDOR_POINTS };
  }

  return {
    mode: 'nearby',
    scopeLabel: NEARBY_SCOPE_LABEL,
    points: ranked.slice(0, 6),
  };
}

/**
 * Build weather-ready checkpoint objects for the 6 North India monitoring hubs.
 */
export function buildPresetCheckpoints(etaUtc = new Date().toISOString()) {
  return buildCheckpointRows(PRESET_CORRIDOR_POINTS, etaUtc);
}

/**
 * Return current cached or real-time visibility across highway watch hubs (location-aware when lat/lon sent).
 */
export async function handler(event = {}) {
  try {
    const qs = event.queryStringParameters ?? {};
    const lat = qs.lat !== undefined ? Number(qs.lat) : NaN;
    const lon = qs.lon !== undefined ? Number(qs.lon) : NaN;
    const selection = selectCorridorPoints(lat, lon);
    const checkpoints = buildCheckpointRows(selection.points, new Date().toISOString());

    const googleKey = await getSecret('GOOGLE_WEATHER_API_KEY', 'GOOGLE_WEATHER_KEY_PARAM');
    const weather = await resolveCheckpointsWeather(checkpoints, googleKey, {
      departureMode: 'realtime',
    });

    const corridors = selection.points.map((point, index) => {
      const active = selectCheckpointReading({
        primary: weather.primaryByCheckpoint[index],
        crossCheck: weather.crossByCheckpoint[index],
        metar: weather.metarByCheckpoint?.[index] ?? null,
        taf: weather.tafByCheckpoint?.[index] ?? null,
      });
      const band = classifyVisibility(active ? active.visibilityMeters : null);
      const condensationRisk = active
        ? classifyFogFormation(active.temperatureC, active.dewPointC, active.windSpeedKmh)
        : null;

      return {
        ...point,
        band,
        bandSource: active?.provider ?? 'Unavailable',
        condensationRisk,
        visibilityMeters: active?.visibilityMeters ?? null,
        temperatureC: active?.temperatureC ?? null,
        humidityPct: active?.humidityPct ?? null,
        windSpeedKmh: active?.windSpeedKmh ?? null,
        validTimeUtc: active?.validTimeUtc ?? null,
      };
    });

    return jsonResponse(200, {
      mode: selection.mode,
      scopeLabel: selection.scopeLabel,
      retrievedAtUtc: weather.retrievedAtUtc,
      cacheHits: weather.cacheHits,
      cacheMisses: weather.cacheMisses,
      googleQuotaExceeded: Boolean(weather.googleQuotaExceeded),
      metarStationCount: weather.metarStationCount ?? 0,
      corridors,
    });
  } catch (err) {
    console.error('Corridors handler failed:', err.message);
    return jsonResponse(502, { error: 'Corridor status unavailable' });
  }
}
