const BANDS = [
  { maxExclusive: 50, id: 'very_dense', label: 'Very dense fog', color: '#881337', textColor: '#ffffff', severity: 4 },
  { maxExclusive: 200, id: 'dense', label: 'Dense fog', color: '#c2410c', textColor: '#ffffff', severity: 3 },
  { maxExclusive: 500, id: 'moderate', label: 'Moderate fog', color: '#facc15', textColor: '#111827', severity: 2 },
  { maxExclusive: 1000, id: 'shallow', label: 'Shallow fog', color: '#0369a1', textColor: '#ffffff', severity: 1 },
];

const CLEAR_BAND = {
  id: 'none',
  label: 'Clear visibility',
  color: '#15803d',
  textColor: '#ffffff',
  severity: 0,
};

const UNAVAILABLE_BAND = {
  id: 'unavailable',
  label: 'Visibility unavailable',
  color: '#64748b',
  textColor: '#ffffff',
  severity: -1,
};

/**
 * Classify forecast visibility in metres from green (clear), sky blue (shallow),
 * yellow (moderate), burnt orange (dense) to deep crimson (very dense).
 */
export function classifyVisibility(visibilityMeters) {
  if (typeof visibilityMeters !== 'number' || !Number.isFinite(visibilityMeters) || visibilityMeters < 0) {
    return UNAVAILABLE_BAND;
  }
  for (const band of BANDS) {
    if (visibilityMeters < band.maxExclusive) {
      return {
        id: band.id,
        label: band.label,
        color: band.color,
        textColor: band.textColor,
        severity: band.severity,
      };
    }
  }
  return CLEAR_BAND;
}

/**
 * Build explicit provenance and freshness metadata for a checkpoint forecast.
 */
export function buildProvenance({ primary, crossCheck, retrievedAtUtc }) {
  let qualityLabel = 'unavailable';
  if (primary?.isGroundSensor) {
    qualityLabel = 'airport METAR ground sensor';
  } else if (primary?.isTafForecast) {
    qualityLabel = 'official airport TAF forecast';
  } else if (primary?.status === 'ok') {
    qualityLabel = primary.fromCache ? 'cached forecast grid estimate' : 'forecast grid estimate';
  } else if (primary?.status === 'coarse') {
    qualityLabel = 'stale';
  } else if (crossCheck?.status === 'ok') {
    qualityLabel = 'secondary forecast estimate';
  }

  return {
    evidenceType: 'forecast',
    qualityLabel,
    retrievedAtUtc: retrievedAtUtc ?? primary?.retrievedAtUtc ?? new Date().toISOString(),
    limitations: 'Model forecast grid estimate only; not a roadside sensor or safety guarantee.',
  };
}

/**
 * Pick the safest/clearest route index across comparably analysed routes.
 * Prefers known data over unavailable, lowest worst severity, highest minimum visibility,
 * fewest reduced-visibility checkpoints, and shortest base duration.
 */
export function pickBestRouteIndex(routes) {
  if (!Array.isArray(routes) || routes.length === 0) return 0;

  let bestIdx = 0;
  for (let i = 1; i < routes.length; i++) {
    const cur = routes[i];
    const best = routes[bestIdx];

    const curKnown = (cur.worstBand?.severity ?? -1) >= 0;
    const bestKnown = (best.worstBand?.severity ?? -1) >= 0;
    if (curKnown !== bestKnown) {
      if (curKnown) bestIdx = i;
      continue;
    }

    const sevDiff = (cur.worstBand?.severity ?? 99) - (best.worstBand?.severity ?? 99);
    if (sevDiff !== 0) {
      if (sevDiff < 0) bestIdx = i;
      continue;
    }

    const curMin = cur.minVisibilityMeters ?? -1;
    const bestMin = best.minVisibilityMeters ?? -1;
    if (curMin !== bestMin) {
      if (curMin > bestMin) bestIdx = i;
      continue;
    }

    if (cur.reducedVisibilityCount !== best.reducedVisibilityCount) {
      if (cur.reducedVisibilityCount < best.reducedVisibilityCount) bestIdx = i;
      continue;
    }

    if (cur.baseDurationMin < best.baseDurationMin) {
      bestIdx = i;
    }
  }
  return bestIdx;
}

function formatMetersText(meters) {
  if (typeof meters !== 'number' || !Number.isFinite(meters)) return 'unknown';
  return meters >= 1000 ? `${(meters / 1000).toFixed(1)} km` : `${Math.round(meters)} m`;
}

/**
 * Assess near-term radiation fog formation likelihood using T - Td spread and calm wind.
 */
export function classifyFogFormation(temperatureC, dewPointC, windSpeedKmh = null) {
  if (
    typeof temperatureC !== 'number' ||
    !Number.isFinite(temperatureC) ||
    typeof dewPointC !== 'number' ||
    !Number.isFinite(dewPointC)
  ) {
    return null;
  }

  const spreadC = Number((temperatureC - dewPointC).toFixed(1));
  const breezy = typeof windSpeedKmh === 'number' && Number.isFinite(windSpeedKmh) && windSpeedKmh > 18;
  const calm = typeof windSpeedKmh === 'number' && Number.isFinite(windSpeedKmh) ? windSpeedKmh <= 12 : true;

  if (spreadC <= 2.0 && calm && !breezy) {
    return { level: 'high', label: 'Fog forming risk', spreadC };
  }
  if (spreadC <= 3.5 && !breezy) {
    return { level: 'watch', label: 'Moisture watch', spreadC };
  }
  return { level: 'low', label: 'Dry air margin', spreadC };
}

/**
 * Derive a travel advisory and 0-8h timeline for a route, capping delay suggestions at 8 hours.
 */
export function buildTravelRecommendation({
  departureAt,
  worstBand,
  minVisibilityMeters,
  delayedWindows = [],
  maxWindowHours = 8,
}) {
  const capHours = Math.min(8, Math.max(1, Math.floor(Number(maxWindowHours) || 8)));
  const baseMs = Date.parse(departureAt);
  const resolveDepartureUtc = (win) => {
    if (!win) return null;
    if (win.departureUtc) return win.departureUtc;
    return Number.isFinite(baseMs) ? new Date(baseMs + win.delayHours * 3600 * 1000).toISOString() : null;
  };

  const validWindows = (Array.isArray(delayedWindows) ? delayedWindows : [])
    .filter(
      (w) =>
        w &&
        typeof w.delayHours === 'number' &&
        w.delayHours >= 1 &&
        w.delayHours <= capHours &&
        w.worstBand &&
        w.worstBand.severity >= 0,
    )
    .sort((a, b) => a.delayHours - b.delayHours);

  const timeline = [
    {
      offsetHours: 0,
      departureUtc: departureAt || null,
      worstBand: worstBand ?? UNAVAILABLE_BAND,
      minVisibilityMeters: minVisibilityMeters ?? null,
    },
    ...validWindows.map((w) => ({
      offsetHours: w.delayHours,
      departureUtc: resolveDepartureUtc(w),
      worstBand: w.worstBand,
      minVisibilityMeters: w.minVisibilityMeters ?? null,
    })),
  ];

  if (!worstBand || worstBand.severity < 0) {
    return {
      decision: 'uncertain',
      color: UNAVAILABLE_BAND.color,
      textColor: UNAVAILABLE_BAND.textColor,
      headline: 'Forecast visibility incomplete',
      detail: 'Visibility data is missing on one or more sectors. Check local road advisories before departing.',
      suggestedDelayHours: null,
      suggestedDepartureUtc: null,
      projectedWorstBand: null,
      projectedMinVisibilityMeters: null,
      maxWindowHours: capHours,
      timeline,
    };
  }

  const minText = formatMetersText(minVisibilityMeters);
  const upcomingDrop = validWindows.find((w) => w.worstBand.severity >= 2);

  if (worstBand.severity === 0) {
    const dropNote = upcomingDrop
      ? ` Visibility dips to ${formatMetersText(upcomingDrop.minVisibilityMeters)} around +${upcomingDrop.delayHours} ${upcomingDrop.delayHours === 1 ? 'hr' : 'hrs'}.`
      : '';
    return {
      decision: 'go',
      color: CLEAR_BAND.color,
      textColor: CLEAR_BAND.textColor,
      headline: 'Conditions favour departure',
      detail: upcomingDrop
        ? `Minimum forecast visibility is ${minText} across sampled sectors.${dropNote}`
        : `Minimum forecast visibility is ${minText} across sampled sectors`,
      suggestedDelayHours: null,
      suggestedDepartureUtc: null,
      projectedWorstBand: worstBand,
      projectedMinVisibilityMeters: minVisibilityMeters ?? null,
      maxWindowHours: capHours,
      timeline,
    };
  }

  const clearWindow = validWindows.find((w) => w.worstBand.severity === 0) ?? null;
  const partialWindow =
    !clearWindow && worstBand.severity >= 3
      ? validWindows.find((w) => w.worstBand.severity <= 1) ?? null
      : null;
  const bestWindow = clearWindow || partialWindow;

  if (worstBand.severity === 1) {
    const delayHint = clearWindow
      ? ` Clearer visibility (${formatMetersText(clearWindow.minVisibilityMeters)}) is forecast in +${clearWindow.delayHours} ${clearWindow.delayHours === 1 ? 'hr' : 'hrs'}.`
      : '';
    return {
      decision: 'caution',
      color: worstBand.color,
      textColor: worstBand.textColor,
      headline: 'Proceed with extra caution',
      detail: `Shallow fog (min ${minText}) on sampled sectors.${delayHint}`,
      suggestedDelayHours: clearWindow ? clearWindow.delayHours : null,
      suggestedDepartureUtc: resolveDepartureUtc(clearWindow),
      projectedWorstBand: clearWindow ? clearWindow.worstBand : null,
      projectedMinVisibilityMeters: clearWindow ? clearWindow.minVisibilityMeters ?? null : null,
      maxWindowHours: capHours,
      timeline,
    };
  }

  if (bestWindow) {
    const unit = bestWindow.delayHours === 1 ? 'hr' : 'hrs';
    const projText = formatMetersText(bestWindow.minVisibilityMeters);
    return {
      decision: 'delay',
      color: worstBand.color,
      textColor: worstBand.textColor,
      headline: clearWindow
        ? `Delay ${bestWindow.delayHours} ${unit} for clearer visibility`
        : `Delay ${bestWindow.delayHours} ${unit} for partial clearing`,
      detail: `Worst sector drops to ${minText} (${worstBand.label.toLowerCase()}). Leaving +${bestWindow.delayHours} ${unit} later reaches ${projText} (${bestWindow.worstBand.label.toLowerCase()}) within the ${capHours}-hour window.`,
      suggestedDelayHours: bestWindow.delayHours,
      suggestedDepartureUtc: resolveDepartureUtc(bestWindow),
      projectedWorstBand: bestWindow.worstBand,
      projectedMinVisibilityMeters: bestWindow.minVisibilityMeters ?? null,
      maxWindowHours: capHours,
      timeline,
    };
  }

  return {
    decision: 'delay',
    color: worstBand.color,
    textColor: worstBand.textColor,
    headline: 'Consider postponing travel',
    detail: `Worst sector drops to ${minText} (${worstBand.label.toLowerCase()}). No clearer window appears within ${capHours} hours.`,
    suggestedDelayHours: null,
    suggestedDepartureUtc: null,
    projectedWorstBand: null,
    projectedMinVisibilityMeters: null,
    maxWindowHours: capHours,
    timeline,
  };
}
