const EARTH_RADIUS_KM = 6371;
const toRad = (deg) => (deg * Math.PI) / 180;

/**
 * Compute great-circle distance in km between two [lon, lat] coordinates.
 */
export function haversineKm([lon1, lat1], [lon2, lat2]) {
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(a)));
}

/**
 * Compute minimum distance in km from a [lon, lat] point to a route's coordinate array.
 */
export function minDistanceToRouteKm(pointLonLat, coords) {
  if (!Array.isArray(coords) || coords.length === 0) return Infinity;
  let minKm = Infinity;
  const step = Math.max(1, Math.floor(coords.length / 250));
  for (let i = 0; i < coords.length; i += step) {
    const d = haversineKm(pointLonLat, coords[i]);
    if (d < minKm) minKm = d;
  }
  const last = coords[coords.length - 1];
  return Math.min(minKm, haversineKm(pointLonLat, last));
}

/**
 * Compute left and right detour waypoints perpendicular to origin->destination around target point.
 */
export function buildBypassWaypoints(originLonLat, targetLonLat, destLonLat, offsetKm = 16) {
  const dLat = destLonLat[1] - originLonLat[1];
  const dLon = destLonLat[0] - originLonLat[0];
  const len = Math.hypot(dLat, dLon) || 1;
  // ~1 deg lat = 111 km; adjust lon scale by cos(lat)
  const cosLat = Math.max(0.2, Math.cos(toRad(targetLonLat[1])));
  const perpLat = (-dLon / len) * (offsetKm / 111);
  const perpLon = (dLat / len) * (offsetKm / (111 * cosLat));
  return [
    { lat: Number((targetLonLat[1] + perpLat).toFixed(5)), lon: Number((targetLonLat[0] + perpLon).toFixed(5)) },
    { lat: Number((targetLonLat[1] - perpLat).toFixed(5)), lon: Number((targetLonLat[0] - perpLon).toFixed(5)) },
  ];
}

/**
 * Extract ordered [lon, lat] pairs from GeoJSON LineString or MultiLineString.
 */
export function extractCoordinates(geometry) {
  if (!geometry || !Array.isArray(geometry.coordinates)) {
    throw new Error('Route geometry missing coordinates');
  }
  if (geometry.type === 'LineString') {
    return geometry.coordinates;
  }
  if (geometry.type === 'MultiLineString') {
    return geometry.coordinates.flat();
  }
  throw new Error(`Unsupported geometry type: ${geometry.type}`);
}

/**
 * Round lat/lon to 0.04 degrees (~4.4 km) to align nearby checkpoints onto shared weather grid cells.
 */
export function toGridKey(lat, lon) {
  const rLat = (Math.round(lat / 0.04) * 0.04).toFixed(2);
  const rLon = (Math.round(lon / 0.04) * 0.04).toFixed(2);
  return `${rLat},${rLon}`;
}

function buildCumulativeStepTable(steps) {
  if (!Array.isArray(steps) || steps.length === 0) return null;
  let cumDistKm = 0;
  let cumDurSec = 0;
  const table = [{ distKm: 0, durSec: 0 }];

  for (const step of steps) {
    const dist = Number(step?.distance);
    const dur = Number(step?.duration);
    if (!Number.isFinite(dist) || !Number.isFinite(dur) || dist < 0 || dur < 0) return null;
    cumDistKm += dist / 1000;
    cumDurSec += dur;
    table.push({ distKm: cumDistKm, durSec: cumDurSec });
  }
  return cumDurSec > 0 && cumDistKm > 0 ? table : null;
}

function interpolateStepDurationSec(stepTable, targetKm, routeTotalKm) {
  const stepTotalKm = stepTable[stepTable.length - 1].distKm;
  if (Math.abs(stepTotalKm - routeTotalKm) > Math.max(2, routeTotalKm * 0.1)) {
    return null;
  }
  const scaledTarget = (targetKm / (routeTotalKm || 1)) * stepTotalKm;
  for (let i = 1; i < stepTable.length; i++) {
    const prev = stepTable[i - 1];
    const curr = stepTable[i];
    if (scaledTarget <= curr.distKm || i === stepTable.length - 1) {
      const span = curr.distKm - prev.distKm;
      const ratio = span > 0 ? (scaledTarget - prev.distKm) / span : 0;
      return prev.durSec + ratio * (curr.durSec - prev.durSec);
    }
  }
  return stepTable[stepTable.length - 1].durSec;
}

/**
 * Sample ordered checkpoints along a route geometry (every ~18 km, capped at 8 points)
 * and attach estimated arrival times and coordinate indices for per-sector slicing.
 */
export function sampleCheckpoints(geometry, departureAtIso, baseDurationSec, steps = []) {
  const coords = extractCoordinates(geometry);
  if (coords.length < 2) {
    throw new Error('Route must contain at least 2 coordinates');
  }

  const departureMs = Date.parse(departureAtIso);
  if (Number.isNaN(departureMs)) {
    throw new Error('Invalid departureAt timestamp');
  }

  const cumDistances = [0];
  for (let i = 1; i < coords.length; i++) {
    cumDistances.push(cumDistances[i - 1] + haversineKm(coords[i - 1], coords[i]));
  }
  const totalKm = cumDistances[cumDistances.length - 1];
  const targetIntervalKm = Math.max(18, totalKm / 7);

  const selectedIndices = [0];
  let nextTargetKm = targetIntervalKm;
  for (let i = 1; i < coords.length - 1; i++) {
    if (cumDistances[i] >= nextTargetKm && totalKm - cumDistances[i] >= targetIntervalKm * 0.45) {
      selectedIndices.push(i);
      nextTargetKm = cumDistances[i] + targetIntervalKm;
    }
    if (selectedIndices.length >= 7) break;
  }
  selectedIndices.push(coords.length - 1);

  const stepTable = buildCumulativeStepTable(steps);
  const safeDurationSec = Number.isFinite(baseDurationSec) && baseDurationSec > 0 ? baseDurationSec : 0;
  let etaBasis = 'proportional-base-duration';

  const checkpoints = selectedIndices.map((coordIdx, index) => {
    const [lon, lat] = coords[coordIdx];
    const distanceKm = Number(cumDistances[coordIdx].toFixed(2));
    let elapsedSec = totalKm > 0 ? safeDurationSec * (cumDistances[coordIdx] / totalKm) : 0;

    if (stepTable) {
      const stepSec = interpolateStepDurationSec(stepTable, cumDistances[coordIdx], totalKm);
      if (stepSec !== null) {
        elapsedSec = stepSec;
        etaBasis = 'route-step-duration';
      }
    }

    const etaUtc = new Date(departureMs + elapsedSec * 1000).toISOString();
    return {
      index,
      coordIndex: coordIdx,
      lat: Number(lat.toFixed(6)),
      lon: Number(lon.toFixed(6)),
      distanceKm,
      etaUtc,
      gridKey: toGridKey(lat, lon),
    };
  });

  return {
    totalKm: Number(totalKm.toFixed(2)),
    etaBasis,
    coords,
    checkpoints,
  };
}

/**
 * Partition route coordinates into per-checkpoint sectors so each road stretch takes its own visibility band.
 */
export function buildRouteSectors(coords, checkpoints) {
  if (!Array.isArray(coords) || coords.length < 2 || !Array.isArray(checkpoints) || checkpoints.length === 0) {
    return [];
  }

  return checkpoints.map((cp, i) => {
    const startIdx =
      i === 0 ? 0 : Math.floor((checkpoints[i - 1].coordIndex + cp.coordIndex) / 2);
    const endIdx =
      i === checkpoints.length - 1
        ? coords.length - 1
        : Math.floor((cp.coordIndex + checkpoints[i + 1].coordIndex) / 2);

    const safeStart = Math.max(0, Math.min(startIdx, coords.length - 2));
    const safeEnd = Math.max(safeStart + 1, Math.min(endIdx, coords.length - 1));

    return {
      index: i,
      checkpointIndex: cp.index,
      distanceKm: cp.distanceKm,
      lat: cp.lat,
      lon: cp.lon,
      band: cp.band,
      coordinates: coords.slice(safeStart, safeEnd + 1),
    };
  });
}
