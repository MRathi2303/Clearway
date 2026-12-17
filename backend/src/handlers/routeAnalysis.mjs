import { jsonResponse, parseDepartureWindow, parseJsonBody } from '../lib/http.mjs';
import { getDirections } from '../lib/mappls.mjs';
import { evaluateRoutes, isValidPoint } from '../lib/evaluateRoutes.mjs';

export async function handler(event) {
  const bodyRes = parseJsonBody(event);
  if (!bodyRes.ok) return bodyRes.response;
  const payload = bodyRes.payload;

  const { origin, destination } = payload ?? {};
  if (!isValidPoint(origin) || !isValidPoint(destination)) {
    return jsonResponse(400, { error: 'Select valid origin and destination suggestions first' });
  }

  const depRes = parseDepartureWindow(payload);
  if (!depRes.ok) return depRes.response;
  const { departureMode, departureAt } = depRes;

  try {
    const rawRoutes = await getDirections(origin, destination);
    const { routes, recommendedRouteIndex, weather } = await evaluateRoutes(rawRoutes, {
      origin,
      destination,
      departureAt,
      departureMode,
    });

    return jsonResponse(200, {
      departureAt,
      departureMode,
      recommendedRouteIndex,
      summary: {
        routeCount: routes.length,
        cacheHits: weather.cacheHits,
        cacheMisses: weather.cacheMisses,
        googleQuotaExceeded: Boolean(weather.googleQuotaExceeded),
        metarStationCount: weather.metarStationCount ?? 0,
        tafStationCount: weather.tafStationCount ?? 0,
        retrievedAtUtc: weather.retrievedAtUtc,
      },
      routes,
    });
  } catch (err) {
    console.error('Route analysis failed:', err.message);
    return jsonResponse(502, { error: 'Route visibility analysis unavailable' });
  }
}
