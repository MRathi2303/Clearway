import { useState } from 'react';
import { formatDuration, formatIst, formatVisibility } from '../formatters.js';

const WMO_LABELS = {
  0: 'Clear sky',
  1: 'Mainly clear',
  2: 'Partly cloudy',
  3: 'Overcast',
  45: 'Fog',
  48: 'Rime fog',
};

function formatCondition(forecast) {
  if (forecast?.conditionLabel) return forecast.conditionLabel;
  const code = forecast?.wmoCode;
  if (typeof code !== 'number') return 'Updated forecast';
  if (WMO_LABELS[code]) return WMO_LABELS[code];
  if (code >= 51 && code <= 57) return 'Drizzle';
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return 'Rain';
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'Snow';
  if (code >= 95) return 'Thunderstorm';
  return 'Mixed clouds';
}

export default function CheckpointPanel({
  data,
  visibleRoutes = [],
  bestRouteVia = '',
  activePosition = 1,
  totalRoutes = 1,
  selectedRouteIndex,
  onSelectRoute,
  showCheckpoints,
  onToggleCheckpoints,
  selectedCheckpointIndex,
  onSelectCheckpoint,
  onToggleAlternate,
  searchingAlternate = false,
  alternateNotFound = false,
  onCopyShareLink,
  copiedShare,
  onReportFog,
  reportingCpIndex,
  pinnedCpIndex,
}) {
  const [reportTargetCp, setReportTargetCp] = useState(null);

  if (!data) {
    return null;
  }

  const routes = visibleRoutes.length > 0 ? visibleRoutes : data.routes ?? [];
  const activeRoute = routes.find((r) => r.index === selectedRouteIndex) ?? routes[0];
  if (!activeRoute) return null;

  const resultsKey = `${data.departureAt ?? data.departureMode ?? 'rt'}-${bestRouteVia}-${totalRoutes}`;

  return (
    <div key={resultsKey} className="results-panel">
      <div className="section-label-row">
        <span>
          {activeRoute.isRecommended ? 'Best route' : 'Alternate route'}
          {totalRoutes > 1 ? ` (${activePosition}/${totalRoutes})` : ''} ·{' '}
          {data.departureMode === 'realtime' ? 'Real-time' : formatIst(data.departureAt)}
        </span>
        {onCopyShareLink && (
          <button type="button" className="share-chip" onClick={onCopyShareLink}>
            {copiedShare ? 'Copied' : 'Copy link'}
          </button>
        )}
      </div>

      <ul className="route-list" role="listbox" aria-label="Available driving routes">
        {routes.map((route) => {
          const isSelected = route.index === activeRoute.index;
          const bandColor = route.worstBand?.color ?? '#64748b';
          const minVisText = formatVisibility(route.minVisibilityMeters);
          const sectorColors = (route.sectors ?? []).map((s) => s.band?.color ?? '#64748b');

          return (
            <li key={route.index}>
              <button
                type="button"
                className={`route-card ${isSelected ? 'is-selected' : ''}`}
                style={{ '--route-accent': bandColor }}
                aria-selected={isSelected}
                onClick={() => onSelectRoute(route.index)}
              >
                <div className="route-card-top">
                  <div className="route-stats">
                    <strong className="route-duration">{formatDuration(route.baseDurationMin)}</strong>
                    <span className="route-dist">{route.distanceKm} km</span>
                  </div>
                  <span
                    className="vis-pill"
                    style={{
                      backgroundColor: bandColor,
                      color: route.worstBand?.textColor ?? '#ffffff',
                    }}
                  >
                    {route.worstBand?.label ?? 'Unavailable'} · {minVisText}
                  </span>
                </div>

                <div className="route-via-row">
                  <span className="route-via" title={`via ${route.via}`}>
                    via {route.via}
                  </span>
                  {route.isRecommended && <span className="best-tag">Best</span>}
                </div>

                {sectorColors.length > 1 && (
                  <div className="sector-strip" aria-hidden="true">
                    {sectorColors.map((col, idx) => (
                      <span key={idx} style={{ backgroundColor: col }} />
                    ))}
                  </div>
                )}
              </button>
            </li>
          );
        })}
      </ul>

      {onToggleAlternate && (
        <button
          type="button"
          className={`alt-route-btn ${alternateNotFound ? 'is-not-found' : ''}`}
          disabled={searchingAlternate || alternateNotFound}
          onClick={onToggleAlternate}
        >
          {searchingAlternate
            ? 'Searching...'
            : alternateNotFound
              ? 'No alternate route'
              : 'Alternate route'}
        </button>
      )}

      <button
        type="button"
        className="checkpoints-toggle"
        aria-expanded={showCheckpoints}
        onClick={onToggleCheckpoints}
      >
        <span>
          {showCheckpoints
            ? `Hide checkpoints (${activeRoute.checkpointCount})`
            : `Show checkpoints (${activeRoute.checkpointCount})`}
        </span>
        <svg
          className={`chevron ${showCheckpoints ? 'is-open' : ''}`}
          width="16"
          height="16"
          viewBox="0 0 16 16"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M4 6l4 4 4-4"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>

      {showCheckpoints && (
        <div className="checkpoints-drawer">
          <div className="legend">
            <span><i style={{ background: '#15803d' }} /> &ge;1 km Clear</span>
            <span><i style={{ background: '#0369a1' }} /> 500–999 m Shallow</span>
            <span><i style={{ background: '#facc15' }} /> 200–499 m Moderate</span>
            <span><i style={{ background: '#c2410c' }} /> 50–199 m Dense</span>
            <span><i style={{ background: '#881337' }} /> &lt;50 m Severe</span>
          </div>

          <p className="disclaimer">
            Estimated arrival visibility by road sector; drive to conditions ahead
          </p>

          <ul className="checkpoint-list">
            {activeRoute.checkpoints.map((cp) => {
              const p = cp.primaryForecast;
              const x = cp.crossCheckForecast;
              const hasPrimary = p?.status === 'ok' || p?.status === 'coarse';
              const hasFallback = x?.status === 'ok' || x?.status === 'coarse';
              const forecast = cp.resolvedForecast ?? (hasPrimary ? p : hasFallback ? x : null);
              const active = cp.index === selectedCheckpointIndex;
              const timingLabel = forecast?.isGroundSensor || forecast?.isRealtime
                ? 'Current reading'
                : forecast?.status === 'coarse'
                  ? 'Approx window'
                  : forecast
                    ? 'Hourly forecast'
                    : 'Unavailable';

              return (
                <li
                  key={cp.index}
                  className={`checkpoint-card ${active ? 'selected' : ''}`}
                >
                  <button
                    type="button"
                    className="cp-select-btn"
                    aria-pressed={active}
                    onClick={() => onSelectCheckpoint(cp.index)}
                  >
                    <span className="cp-top">
                      <strong>
                        CP {cp.index + 1} · {cp.distanceKm} km
                      </strong>
                      <span
                        className="band-badge"
                        style={{
                          backgroundColor: cp.band.color,
                          color: cp.band.textColor ?? '#ffffff',
                        }}
                      >
                        {cp.band.label}
                      </span>
                    </span>

                    <span className="cp-meta">
                      <span>ETA {formatIst(cp.etaUtc)}</span>
                      <span>{timingLabel}</span>
                      {cp.condensationRisk && cp.condensationRisk.level !== 'low' && (
                        <span className={`spread-tag is-${cp.condensationRisk.level}`}>
                          T-Td {cp.condensationRisk.spreadC}°C · {cp.condensationRisk.label}
                        </span>
                      )}
                    </span>
                  </button>

                  <div className="provider-box">
                    {forecast ? (
                      <>
                        <div className="cp-forecast-main">
                          <span>
                            Visibility: <strong>{formatVisibility(forecast.visibilityMeters)}</strong>
                          </span>
                          <span>{formatCondition(forecast)}</span>
                        </div>
                        <div className="valid-time">
                          {forecast.temperatureC ?? '—'}°C · RH {forecast.humidityPct ?? '—'}%
                          {typeof forecast.pm2_5 === 'number' ? ` · PM2.5 ${forecast.pm2_5} µg/m³` : ''} ·{' '}
                          Valid {formatIst(forecast.validTimeUtc)}
                        </div>
                      </>
                    ) : (
                      <div className="muted">Forecast data unavailable for this point</div>
                    )}
                  </div>

                  {onReportFog && (
                    <div className="cp-actions-bar">
                      <button
                        type="button"
                        className="report-toggle-btn"
                        disabled={reportingCpIndex === cp.index}
                        onClick={(e) => {
                          e.stopPropagation();
                          setReportTargetCp((prev) => (prev === cp.index ? null : cp.index));
                        }}
                      >
                        {reportingCpIndex === cp.index
                          ? 'Saving pin...'
                          : pinnedCpIndex === cp.index
                            ? 'Pinned'
                            : 'Pin fog report'}
                      </button>
                    </div>
                  )}

                  {reportTargetCp === cp.index && onReportFog && (
                    <div
                      className="report-severity-row"
                      role="group"
                      aria-label="Choose road condition to report"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {[
                        { id: 'clear', label: 'Clear' },
                        { id: 'moderate', label: 'Moderate' },
                        { id: 'dense', label: 'Dense' },
                        { id: 'very_dense', label: 'Severe' },
                      ].map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          className="severity-chip"
                          onClick={() => {
                            setReportTargetCp(null);
                            onReportFog(cp, opt.id);
                          }}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
