import { jsonResponse, parseDepartureWindow, parseJsonBody } from '../lib/http.mjs';
import { getDirections } from '../lib/mappls.mjs';
import { evaluateRoutes, isValidPoint } from '../lib/evaluateRoutes.mjs';
import {
  buildBypassWaypoints,
  extractCoordinates,
  minDistanceToRouteKm,
} from '../lib/routeSampler.mjs';

const MIN_BYPASS_CLEARANCE_KM = 2.5;

export async function handler(event) {
  const bodyRes = parseJsonBody(event);
  if (!bodyRes.ok) return bodyRes.response;
  const payload = bodyRes.payload;

  const { origin, destination, avoidCheckpoint, startCoord, endCoord, mode, excludeKeys = [] } = payload ?? {};
  if (!isValidPoint(origin) || !isValidPoint(destination)) {
    return jsonResponse(400, { error: 'Valid origin and destination are required' });
  }
  const isAlternateMode = mode === 'alternate';
  if (
    !isAlternateMode &&
    (!avoidCheckpoint ||
      !Number.isFinite(avoidCheckpoint.lat) ||
      !Number.isFinite(avoidCheckpoint.lon))
  ) {
    return jsonResponse(400, { error: 'Valid avoidCheckpoint coordinates are required' });
  }

  const depRes = parseDepartureWindow(payload);
  if (!depRes.ok) return depRes.response;
  const { departureMode, departureAt } = depRes;

  try {
    if (isAlternateMode) {
      const batches = await Promise.all([
        getDirections(origin, destination, { exclude: 'motorway', alternatives: true }).catch(() => []),
        getDirections(origin, destination, { exclude: 'toll', alternatives: true }).catch(() => []),
      ]);
      const seenKeys = new Set(Array.isArray(excludeKeys) ? excludeKeys : []);
      const candidates = [];

      for (const batch of batches) {
        for (const route of batch) {
          const key = `${Math.round(route.distanceMeters / 500)}#${route.via}`;
          if (seenKeys.has(key)) continue;
          seenKeys.add(key);
          candidates.push(route);
        }
      }

      if (candidates.length === 0) {
        return jsonResponse(200, { found: false });
      }

      const { routes, recommendedRouteIndex } = await evaluateRoutes(candidates.slice(0, 3), {
        origin,
        destination,
        departureAt,
        departureMode,
      });

      const best = routes[recommendedRouteIndex];
      return jsonResponse(200, {
        found: true,
        route: { ...best, isAlternate: true },
      });
    }

    const oLonLat =
      Number.isFinite(startCoord?.lon) && Number.isFinite(startCoord?.lat)
        ? [startCoord.lon, startCoord.lat]
        : [avoidCheckpoint.lon, avoidCheckpoint.lat];
    const dLonLat =
      Number.isFinite(endCoord?.lon) && Number.isFinite(endCoord?.lat)
        ? [endCoord.lon, endCoord.lat]
        : [avoidCheckpoint.lon, avoidCheckpoint.lat];

    const viaPoints = buildBypassWaypoints(
      oLonLat,
      [avoidCheckpoint.lon, avoidCheckpoint.lat],
      dLonLat,
      16,
    );

    const candidateJobs = [
      getDirections(origin, destination, { exclude: 'motorway', alternatives: true }).catch(() => []),
      getDirections(origin, destination, { exclude: 'toll', alternatives: true }).catch(() => []),
      ...viaPoints.map((viaPoint) =>
        getDirections(origin, destination, { viaPoint, alternatives: false }).catch(() => []),
      ),
    ];

    const batches = await Promise.all(candidateJobs);
    const targetLonLat = [avoidCheckpoint.lon, avoidCheckpoint.lat];
    const seenKeys = new Set();
    const bypassedRaw = [];

    for (const batch of batches) {
      for (const route of batch) {
        const coords = extractCoordinates(route.geometry);
        const clearanceKm = minDistanceToRouteKm(targetLonLat, coords);
        if (clearanceKm < MIN_BYPASS_CLEARANCE_KM) continue;

        const key = `${Math.round(route.distanceMeters / 500)}#${route.via}`;
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);
        bypassedRaw.push({ ...route, clearanceKm });
      }
    }

    if (bypassedRaw.length === 0) {
      return jsonResponse(200, {
        found: false,
        message: `No alternate road found bypassing CP ${(avoidCheckpoint.index ?? 0) + 1}.`,
      });
    }

    const { routes, recommendedRouteIndex } = await evaluateRoutes(bypassedRaw.slice(0, 3), {
      origin,
      destination,
      departureAt,
      departureMode,
    });

    const best = routes[recommendedRouteIndex];
    const cpNum = (avoidCheckpoint.index ?? 0) + 1;
    return jsonResponse(200, {
      found: true,
      avoidedCheckpointIndex: avoidCheckpoint.index ?? 0,
      clearanceKm: Number(bypassedRaw[best.index].clearanceKm.toFixed(1)),
      route: {
        ...best,
        via: `${best.via} (Detour around CP ${cpNum})`,
        isDetour: true,
      },
    });
  } catch (err) {
    console.error('Sector reroute failed:', err.message);
    return jsonResponse(502, { error: 'Detour lookup unavailable' });
  }
}
