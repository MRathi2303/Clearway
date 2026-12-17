import { buildRouteSectors, sampleCheckpoints } from './routeSampler.mjs';
import { getSecret } from './secrets.mjs';
import { resolveCheckpointsWeather, selectCheckpointReading } from './weather.mjs';
import {
  buildProvenance,
  buildTravelRecommendation,
  classifyFogFormation,
  classifyVisibility,
  pickBestRouteIndex,
} from './visibility.mjs';

/**
 * Sample checkpoints, resolve comparable weather forecasts, build per-sector coloring slices,
 * and score the cleanest recommended route across an array of raw Mappls route objects.
 */
export async function evaluateRoutes(rawRoutes, { origin, destination, departureAt, departureMode }) {
  const sampledPerRoute = rawRoutes.map((dir) => ({
    dir,
    sampled: sampleCheckpoints(dir.geometry, departureAt, dir.durationSeconds, dir.steps),
  }));

  const flatCheckpoints = [];
  const routeSlices = sampledPerRoute.map(({ sampled }) => {
    const start = flatCheckpoints.length;
    flatCheckpoints.push(...sampled.checkpoints);
    return { start };
  });

  const googleKey = await getSecret('GOOGLE_WEATHER_API_KEY', 'GOOGLE_WEATHER_KEY_PARAM');
  const weather = await resolveCheckpointsWeather(flatCheckpoints, googleKey, { departureMode });

  const evaluatedRoutes = sampledPerRoute.map(({ dir, sampled }, routeIdx) => {
    const { start } = routeSlices[routeIdx];
    let worstBand = null;
    let worstCheckpointIndex = 0;
    let minVisibilityMeters = null;
    let reducedVisibilityCount = 0;
    let fogFormationAlertCount = 0;

    const checkpoints = sampled.checkpoints.map((cp, localIdx) => {
      const flatIdx = start + localIdx;
      const primary = weather.primaryByCheckpoint[flatIdx];
      const crossCheck = weather.crossByCheckpoint[flatIdx];
      const metar = weather.metarByCheckpoint?.[flatIdx] ?? null;
      const taf = weather.tafByCheckpoint?.[flatIdx] ?? null;

      const activeForecast = selectCheckpointReading({ primary, crossCheck, metar, taf });
      const activeVis = activeForecast ? activeForecast.visibilityMeters : null;
      const band = classifyVisibility(activeVis);
      const condensationRisk = activeForecast
        ? classifyFogFormation(activeForecast.temperatureC, activeForecast.dewPointC, activeForecast.windSpeedKmh)
        : null;
      const bandSource = activeForecast?.provider ?? 'Unavailable';

      if (typeof activeVis === 'number' && Number.isFinite(activeVis)) {
        minVisibilityMeters = minVisibilityMeters === null ? activeVis : Math.min(minVisibilityMeters, activeVis);
      }
      if (band.severity >= 1) reducedVisibilityCount++;
      if (condensationRisk?.level === 'high') fogFormationAlertCount++;
      if (!worstBand || band.severity > worstBand.severity) {
        worstBand = band;
        worstCheckpointIndex = cp.index;
      }

      return {
        ...cp,
        band,
        bandSource,
        metarObservation: activeForecast?.metarObservation ?? null,
        tafForecast: activeForecast?.tafForecast ?? null,
        resolvedForecast: activeForecast,
        condensationRisk,
        primaryForecast: primary,
        crossCheckForecast: crossCheck,
        provenance: buildProvenance({
          primary: activeForecast?.isGroundSensor || activeForecast?.isTafForecast ? { status: 'ok', isGroundSensor: activeForecast.isGroundSensor, isTafForecast: activeForecast.isTafForecast } : primary,
          crossCheck,
          retrievedAtUtc: weather.retrievedAtUtc,
        }),
      };
    });

    const sectors = buildRouteSectors(sampled.coords, checkpoints);

    const delayedWindows = [];
    if (typeof weather.evaluateAtOffsetHours === 'function') {
      const baseDepMs = Date.parse(departureAt);
      for (let h = 1; h <= 8; h++) {
        const visList = weather.evaluateAtOffsetHours(sampled.checkpoints, h);
        let wWorst = null;
        let wMinVis = null;
        for (const v of visList) {
          const b = classifyVisibility(v);
          if (typeof v === 'number' && Number.isFinite(v)) {
            wMinVis = wMinVis === null ? v : Math.min(wMinVis, v);
          }
          if (!wWorst || b.severity > wWorst.severity) wWorst = b;
        }
        delayedWindows.push({
          delayHours: h,
          departureUtc: new Date(baseDepMs + h * 3600 * 1000).toISOString(),
          worstBand: wWorst,
          minVisibilityMeters: wMinVis,
        });
      }
    }

    const travelRecommendation = buildTravelRecommendation({
      departureAt,
      worstBand,
      minVisibilityMeters,
      delayedWindows,
      maxWindowHours: 8,
    });

    return {
      index: routeIdx,
      via: dir.via,
      originLabel: origin.label || 'Origin',
      destinationLabel: destination.label || 'Destination',
      distanceKm: Number((dir.distanceMeters / 1000).toFixed(2)) || sampled.totalKm,
      baseDurationMin: Math.round(dir.durationSeconds / 60),
      etaBasis: sampled.etaBasis,
      durationNote: 'Base route duration (not a future predictive traffic forecast)',
      geometry: dir.geometry,
      worstBand,
      worstCheckpointIndex,
      minVisibilityMeters,
      reducedVisibilityCount,
      fogFormationAlertCount,
      checkpointCount: checkpoints.length,
      checkpoints,
      sectors,
      travelRecommendation,
    };
  });

  const recommendedRouteIndex = pickBestRouteIndex(evaluatedRoutes);
  const routes = evaluatedRoutes.map((r, idx) => ({
    ...r,
    isRecommended: idx === recommendedRouteIndex,
  }));

  return { routes, recommendedRouteIndex, weather };
}

export function isValidPoint(pt) {
  if (!pt || typeof pt !== 'object') return false;
  const hasCoords =
    typeof pt.lat === 'number' &&
    typeof pt.lon === 'number' &&
    pt.lat >= -90 &&
    pt.lat <= 90 &&
    pt.lon >= -180 &&
    pt.lon <= 180;
  const hasEloc = typeof pt.eLoc === 'string' && pt.eLoc.trim().length > 0;
  return hasCoords || hasEloc;
}
