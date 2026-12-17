import { formatIst, formatRange, formatVisibility } from '../formatters.js';

const DECISION_LABELS = {
  go: 'Clear to depart',
  caution: 'Caution',
  delay: 'Delay advised',
  uncertain: 'Check locally',
};

const RETURN_OFFSETS = [3, 6, 12];

export default function OutlookPanel({
  data,
  activeRoute,
  onApplyDelay,
  returnHours,
  onChangeReturnHours,
  onCheckReturn,
  returnLoading,
  returnAnalysis,
  onViewReturnRoute,
}) {
  if (!data || !activeRoute) return null;

  const advisory = activeRoute.travelRecommendation;
  const timeline = advisory?.timeline ?? [];
  const checkpoints = activeRoute.checkpoints ?? [];
  const forecasts = checkpoints.map((cp) => cp.resolvedForecast ?? cp.primaryForecast ?? cp.crossCheckForecast);

  const visSummary = formatRange(
    forecasts.map((f) => f?.visibilityMeters),
    formatVisibility,
  );
  const tempSummary = formatRange(
    forecasts.map((f) => f?.temperatureC),
    (v) => `${Math.round(v)}°C`,
  );
  const rhSummary = formatRange(
    forecasts.map((f) => f?.humidityPct),
    (v) => `${Math.round(v)}%`,
  );
  const windSummary = formatRange(
    forecasts.map((f) => f?.windSpeedKmh),
    (v) => `${Math.round(v)}`,
    ' km/h',
  );
  const pm25Values = forecasts.map((f) => f?.pm2_5).filter((v) => typeof v === 'number' && Number.isFinite(v));
  const peakPm25 = pm25Values.length > 0 ? Math.max(...pm25Values) : null;
  const spreads = checkpoints
    .map((cp) => cp.condensationRisk?.spreadC)
    .filter((v) => typeof v === 'number' && Number.isFinite(v));
  const minSpread = spreads.length > 0 ? Math.min(...spreads) : null;

  const bestReturnRoute =
    returnAnalysis?.routes?.[returnAnalysis.recommendedRouteIndex ?? 0] ?? returnAnalysis?.routes?.[0] ?? null;

  return (
    <aside className="floating-panel outlook-panel" aria-label="Delay advice and route outlook">
      <div className="outlook-head">
        <strong>Route outlook</strong>
        <span className="meta-mono outlook-via" title={activeRoute.via}>
          {activeRoute.via}
        </span>
      </div>

      {advisory && (
        <section
          className="advisory-card"
          style={{ '--advisory-accent': advisory.color ?? '#64748b' }}
          aria-label="Travel recommendation"
        >
          <div className="advisory-top">
            <span
              className="advisory-badge"
              style={{
                backgroundColor: advisory.color ?? '#64748b',
                color: advisory.textColor ?? '#ffffff',
              }}
            >
              {DECISION_LABELS[advisory.decision] ?? 'Advisory'}
            </span>
            {advisory.decision !== 'go' && (
              <span className="advisory-cap meta-mono">Max {advisory.maxWindowHours ?? 8}h window</span>
            )}
          </div>
          <strong className="advisory-headline">{advisory.headline}</strong>
          <p className="advisory-detail">{advisory.detail}</p>
          {activeRoute.fogFormationAlertCount > 0 && (
            <p className="advisory-spread-note">
              Within 2°C of dew point on {activeRoute.fogFormationAlertCount}{' '}
              {activeRoute.fogFormationAlertCount === 1 ? 'sector' : 'sectors'}; mist may thicken
            </p>
          )}
          {timeline.length > 1 && (
            <div className="timeline-strip" role="group" aria-label="Hourly visibility timeline (0 to 8 hours)">
              {timeline.map((slot) => {
                const isNow = slot.offsetHours === 0;
                const slotLabel = isNow ? 'Now' : `+${slot.offsetHours}h`;
                const slotVis = formatVisibility(slot.minVisibilityMeters);
                return (
                  <button
                    key={slot.offsetHours}
                    type="button"
                    className={`timeline-slot ${isNow ? 'is-now' : ''}`}
                    disabled={isNow || !slot.departureUtc || !onApplyDelay}
                    onClick={() => slot.departureUtc && onApplyDelay?.(slot.departureUtc)}
                    title={`${slotLabel} (${formatIst(slot.departureUtc)}): ${slot.worstBand?.label}, min ${slotVis}`}
                    aria-label={`${slotLabel}: ${slot.worstBand?.label}, min ${slotVis}`}
                  >
                    <span
                      className="timeline-bar"
                      style={{ backgroundColor: slot.worstBand?.color ?? '#64748b' }}
                    />
                    <span className="timeline-hr meta-mono">{slotLabel}</span>
                  </button>
                );
              })}
            </div>
          )}
          {advisory.suggestedDelayHours && advisory.suggestedDepartureUtc && onApplyDelay && (
            <button
              type="button"
              className="advisory-action-btn"
              onClick={() => onApplyDelay(advisory.suggestedDepartureUtc)}
            >
              Use +{advisory.suggestedDelayHours} {advisory.suggestedDelayHours === 1 ? 'hr' : 'hrs'} departure (
              {formatIst(advisory.suggestedDepartureUtc)})
            </button>
          )}
        </section>
      )}

      <section className="outlook-grid" aria-label="Expected corridor conditions">
        <div className="outlook-stat">
          <span className="outlook-stat-label">Expected visibility</span>
          <strong className="meta-mono">{visSummary}</strong>
        </div>
        <div className="outlook-stat">
          <span className="outlook-stat-label">Temperature</span>
          <strong className="meta-mono">{tempSummary}</strong>
        </div>
        <div className="outlook-stat">
          <span className="outlook-stat-label">Humidity{minSpread !== null ? ` · T-Td ${minSpread}°C` : ''}</span>
          <strong className="meta-mono">{rhSummary}</strong>
        </div>
        <div className="outlook-stat">
          <span className="outlook-stat-label">{peakPm25 !== null ? 'Peak PM2.5 · Wind' : 'Wind speed'}</span>
          <strong className="meta-mono">
            {peakPm25 !== null ? `${peakPm25} µg/m³ · ${windSummary}` : windSummary}
          </strong>
        </div>
      </section>

      <section className="return-card" aria-label="Return drive check">
        <div className="return-card-head">
          <div>
            <span className="return-label">Return drive</span>
            <span className="return-hint">Return leg forecast</span>
          </div>
          <div className="return-offsets" role="group" aria-label="Return delay hours">
            {RETURN_OFFSETS.map((hrs) => (
              <button
                key={hrs}
                type="button"
                className={`severity-chip ${returnHours === hrs ? 'is-active' : ''}`}
                onClick={() => onChangeReturnHours(hrs)}
              >
                +{hrs}h
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          className="return-check-btn"
          disabled={returnLoading}
          onClick={() => onCheckReturn(returnHours)}
        >
          {returnLoading ? 'Checking return...' : `Check return (+${returnHours} hr)`}
        </button>

        {bestReturnRoute && (
          <div className="return-result">
            <div className="return-card-row">
              <span className="meta-mono">
                {formatIst(returnAnalysis.departureAt)} · Min {formatVisibility(bestReturnRoute.minVisibilityMeters)}
              </span>
              <span
                className="vis-pill"
                style={{
                  backgroundColor: bestReturnRoute.worstBand?.color ?? '#64748b',
                  color: bestReturnRoute.worstBand?.textColor ?? '#ffffff',
                }}
              >
                {bestReturnRoute.worstBand?.label}
              </span>
            </div>
            {onViewReturnRoute && (
              <button type="button" className="share-chip" onClick={onViewReturnRoute}>
                Inspect return route
              </button>
            )}
          </div>
        )}
      </section>
    </aside>
  );
}
