import { fetchJson } from './http.mjs';
import { getSecret } from './secrets.mjs';

const DEFAULT_AUTOSUGGEST_URL = 'https://search.mappls.com/search/places/autosuggest/json';
const DEFAULT_DIRECTIONS_BASE = 'https://route.mappls.com/route/direction/route_adv/driving';

/**
 * Decode an encoded polyline string (precision 5 or 6) into GeoJSON [lon, lat] pairs.
 */
export function decodePolyline(encoded, precision = 5) {
  const factor = 10 ** precision;
  const coordinates = [];
  let index = 0;
  let lat = 0;
  let lon = 0;

  while (index < encoded.length) {
    let result = 0;
    let shift = 0;
    let byte;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    lat += result & 1 ? ~(result >> 1) : result >> 1;

    result = 0;
    shift = 0;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    lon += result & 1 ? ~(result >> 1) : result >> 1;

    coordinates.push([lon / factor, lat / factor]);
  }
  return { type: 'LineString', coordinates };
}

async function getStaticKey() {
  const key = await getSecret('MAPPLS_STATIC_KEY', 'MAPPLS_STATIC_KEY_PARAM');
  if (!key) {
    throw new Error('MAPPLS_STATIC_KEY is not configured');
  }
  return key;
}

/**
 * Search Indian places using Mappls Autosuggest with static key auth.
 */
export async function searchPlaces(query) {
  const clean = String(query ?? '').trim();
  if (clean.length < 3 || clean.length > 45) {
    return [];
  }

  const staticKey = await getStaticKey();
  const baseUrl = process.env.MAPPLS_AUTOSUGGEST_URL || DEFAULT_AUTOSUGGEST_URL;
  const url = new URL(baseUrl);
  url.searchParams.set('query', clean);
  url.searchParams.set('access_token', staticKey);

  const data = await fetchJson(url.toString());
  const items = Array.isArray(data?.suggestedLocations) ? data.suggestedLocations : [];

  return items
    .map((item) => {
      const lat = item.latitude !== undefined ? Number(item.latitude) : null;
      const lon = item.longitude !== undefined ? Number(item.longitude) : null;
      return {
        label: item.placeName || item.placeAddress || item.eLoc,
        address: item.placeAddress || '',
        eLoc: item.eLoc || null,
        lat: Number.isFinite(lat) ? lat : null,
        lon: Number.isFinite(lon) ? lon : null,
      };
    })
    .filter((item) => (item.lat !== null && item.lon !== null) || Boolean(item.eLoc))
    .slice(0, 8);
}

function formatEndpointCoord(point) {
  if (Number.isFinite(point?.lon) && Number.isFinite(point?.lat)) {
    return `${point.lon},${point.lat}`;
  }
  if (point?.eLoc) {
    return encodeURIComponent(point.eLoc);
  }
  throw new Error('Location must include valid lat/lon or eLoc');
}

/**
 * Request driving directions (including available alternatives, optional via waypoint or exclude classes)
 * from Mappls using static key auth, GeoJSON geometry, and step durations.
 */
export async function getDirections(origin, destination, options = {}) {
  const staticKey = await getStaticKey();
  const points = [formatEndpointCoord(origin)];
  if (options.viaPoint) {
    points.push(formatEndpointCoord(options.viaPoint));
  }
  points.push(formatEndpointCoord(destination));

  const base = (process.env.MAPPLS_DIRECTIONS_BASE || DEFAULT_DIRECTIONS_BASE).replace(/\/$/, '');
  const url = new URL(`${base}/${points.join(';')}`);
  if (options.alternatives !== false) {
    url.searchParams.set('alternatives', 'true');
  }
  if (options.exclude) {
    url.searchParams.set('exclude', options.exclude);
  }
  url.searchParams.set('geometries', 'geojson');
  url.searchParams.set('steps', 'true');
  url.searchParams.set('overview', 'full');
  url.searchParams.set('access_token', staticKey);

  const data = await fetchJson(url.toString());
  const rawRoutes = Array.isArray(data?.routes) ? data.routes : [];
  if (rawRoutes.length === 0) {
    throw new Error('Mappls returned no route between the selected locations');
  }

  return rawRoutes.slice(0, 3).map((route, index) => {
    let geometry = route.geometry;
    if (typeof geometry === 'string') {
      const precision = data.geometry === 'polyline6' || route.geometry_precision === 6 ? 6 : 5;
      geometry = decodePolyline(geometry, precision);
    }

    const legs = Array.isArray(route.legs) ? route.legs : [];
    const steps = legs.flatMap((leg) => (Array.isArray(leg.steps) ? leg.steps : []));
    const via = legs.map((leg) => leg?.summary).filter(Boolean).join(' · ');

    return {
      index,
      via: via || `Route ${index + 1}`,
      distanceMeters: Number(route.distance ?? 0),
      durationSeconds: Number(route.duration ?? 0),
      geometry,
      steps,
    };
  });
}
