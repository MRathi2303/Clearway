import { useEffect, useMemo, useState } from 'react';
import { analyzeRoute, fetchCorridors, fetchReports, rerouteSector, submitReport } from './api.js';
import JourneyForm from './components/JourneyForm.jsx';
import MapplsMap, { preloadMapplsSdk } from './components/MapplsMap.jsx';
import CheckpointPanel from './components/CheckpointPanel.jsx';
import OutlookPanel from './components/OutlookPanel.jsx';
import ClearwayMark from './components/ClearwayMark.jsx';
import LandingPage from './components/LandingPage.jsx';

const RECENTS_KEY = 'clearway.recentDrives.v1';

const DELHI_TO_AGRA = {
  origin: { label: 'New Delhi', address: 'Delhi NCR', lat: 28.6139, lon: 77.209 },
  destination: { label: 'Agra', address: 'Uttar Pradesh', lat: 27.1767, lon: 78.0081 },
};

const DELHI_TO_CHANDIGARH = {
  origin: { label: 'New Delhi', address: 'NH-44', lat: 28.6139, lon: 77.209 },
  destination: { label: 'Chandigarh', address: 'Sector 17', lat: 30.7333, lon: 76.7794 },
};

const DEFAULT_HUB_CORRIDORS = {
  'delhi-ito': DELHI_TO_AGRA,
  jewar: DELHI_TO_AGRA,
  mathura: DELHI_TO_AGRA,
  agra: DELHI_TO_AGRA,
  panipat: DELHI_TO_CHANDIGARH,
  karnal: DELHI_TO_CHANDIGARH,
};

function sanitizePlaceLabel(rawLabel) {
  if (typeof rawLabel !== 'string') return '';
  const stripped = rawLabel.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
  if (!stripped || /[<>]|on\w+\s*=|javascript:/i.test(stripped)) return '';
  return stripped.slice(0, 80);
}

function isValidSavedPlace(place) {
  return (
    place &&
    typeof place === 'object' &&
    Number.isFinite(place.lat) &&
    Math.abs(place.lat) <= 90 &&
    Number.isFinite(place.lon) &&
    Math.abs(place.lon) <= 180 &&
    Boolean(sanitizePlaceLabel(place.label))
  );
}

function sanitizeRecentEntry(item) {
  if (!item || typeof item !== 'object') return null;
  if (!isValidSavedPlace(item.origin) || !isValidSavedPlace(item.destination)) return null;
  const originLabel = sanitizePlaceLabel(item.origin.label);
  const destLabel = sanitizePlaceLabel(item.destination.label);
  return {
    id: `${originLabel}::${destLabel}`,
    label: `${originLabel} → ${destLabel}`,
    origin: { ...item.origin, label: originLabel },
    destination: { ...item.destination, label: destLabel },
  };
}

function readRecentDrives() {
  try {
    const raw = localStorage.getItem(RECENTS_KEY);
    const parsed = JSON.parse(raw || '[]');
    if (!Array.isArray(parsed)) {
      localStorage.removeItem(RECENTS_KEY);
      return [];
    }
    const cleaned = parsed.map(sanitizeRecentEntry).filter(Boolean).slice(0, 3);
    if (cleaned.length !== parsed.length) {
      if (cleaned.length > 0) {
        localStorage.setItem(RECENTS_KEY, JSON.stringify(cleaned));
      } else {
        localStorage.removeItem(RECENTS_KEY);
      }
    }
    return cleaned;
  } catch {
    return [];
  }
}

function saveRecentDrive(origin, destination) {
  const entry = sanitizeRecentEntry({ origin, destination });
  if (!entry) return readRecentDrives();
  const next = [entry, ...readRecentDrives().filter((item) => item.id !== entry.id)].slice(0, 3);
  try {
    localStorage.setItem(RECENTS_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota issues
  }
  return next;
}

function clearRecentDrivesStorage() {
  try {
    localStorage.removeItem(RECENTS_KEY);
  } catch {
    // Ignore storage access issues
  }
  return [];
}

function parsePointParam(coordStr, nameStr) {
  if (!coordStr) return null;
  const parts = coordStr.split(',').map(Number);
  if (parts.length !== 2 || !Number.isFinite(parts[0]) || !Number.isFinite(parts[1])) return null;
  const safeName = sanitizePlaceLabel(nameStr);
  return { label: safeName || `${parts[0].toFixed(2)}, ${parts[1].toFixed(2)}`, lat: parts[0], lon: parts[1] };
}

function parseInitialShareQuery() {
  try {
    const params = new URLSearchParams(window.location.search);
    const origin = parsePointParam(params.get('from'), params.get('fromName'));
    const destination = parsePointParam(params.get('to'), params.get('toName'));
    if (!origin || !destination) return null;
    const departureAt = params.get('dep') || '';
    return { origin, destination, departureAt };
  } catch {
    return null;
  }
}

function writeShareUrl({ origin, destination, departureAt }) {
  try {
    const params = new URLSearchParams();
    if (Number.isFinite(origin?.lat) && Number.isFinite(origin?.lon)) {
      params.set('from', `${origin.lat.toFixed(4)},${origin.lon.toFixed(4)}`);
      if (origin.label) params.set('fromName', origin.label);
    }
    if (Number.isFinite(destination?.lat) && Number.isFinite(destination?.lon)) {
      params.set('to', `${destination.lat.toFixed(4)},${destination.lon.toFixed(4)}`);
      if (destination.label) params.set('toName', destination.label);
    }
    if (departureAt) params.set('dep', departureAt);
    const qs = params.toString();
    const nextUrl = `${window.location.pathname}${qs ? `?${qs}` : ''}#planner`;
    window.history.replaceState(null, '', nextUrl);
  } catch {
    // Ignore history restrictions
  }
}

export default function App() {
  const [initialShare] = useState(parseInitialShareQuery);
  const [view, setView] = useState(() =>
    window.location.hash === '#planner' || initialShare ? 'planner' : 'landing',
  );
  const [hasMountedPlanner, setHasMountedPlanner] = useState(
    () => window.location.hash === '#planner' || Boolean(initialShare),
  );
  const [lastQuery, setLastQuery] = useState(null);
  const [presetJourney, setPresetJourney] = useState(initialShare);
  const [analysis, setAnalysis] = useState(null);
  const [returnAnalysis, setReturnAnalysis] = useState(null);
  const [returnHours, setReturnHours] = useState(6);
  const [returnLoading, setReturnLoading] = useState(false);
  const [loading, setLoading] = useState(false);
  const [searchingAlternate, setSearchingAlternate] = useState(false);
  const [alternateNotFound, setAlternateNotFound] = useState(false);
  const [pinnedCpIndex, setPinnedCpIndex] = useState(null);
  const [error, setError] = useState('');
  const [selectedRouteIndex, setSelectedRouteIndex] = useState(0);
  const [showCheckpoints, setShowCheckpoints] = useState(false);
  const [selectedCheckpointIndex, setSelectedCheckpointIndex] = useState(0);
  const [corridors, setCorridors] = useState([]);
  const [corridorMode, setCorridorMode] = useState('default');
  const [corridorScope, setCorridorScope] = useState('North India highway watch');
  const [userCoords, setUserCoords] = useState(null);
  const [showCorridors, setShowCorridors] = useState(true);
  const [recentDrives, setRecentDrives] = useState(readRecentDrives);
  const [reports, setReports] = useState([]);
  const [reportingCpIndex, setReportingCpIndex] = useState(null);
  const [copiedShare, setCopiedShare] = useState(false);

  useEffect(() => {
    const onHash = () => {
      const next = window.location.hash === '#planner' ? 'planner' : 'landing';
      setView(next);
      if (next === 'planner') setHasMountedPlanner(true);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  // Preload Mappls JS SDK on idle while reading the landing page so opening #planner is instant
  useEffect(() => {
    const key = import.meta.env.VITE_MAPPLS_BROWSER_KEY;
    if (!key) return;
    const run = () => preloadMapplsSdk(key).catch(() => {});
    if (typeof window.requestIdleCallback === 'function') {
      const id = window.requestIdleCallback(run, { timeout: 1200 });
      return () => window.cancelIdleCallback(id);
    }
    const timer = setTimeout(run, 400);
    return () => clearTimeout(timer);
  }, []);

  // Load default highway watch first, then refine with nearby fixed hubs if user grants location permission
  useEffect(() => {
    if (!hasMountedPlanner) return;
    let cancelled = false;
    setRecentDrives(readRecentDrives());

    fetchCorridors()
      .then((res) => {
        if (cancelled) return;
        setCorridors(res.corridors ?? []);
        if (res.scopeLabel) setCorridorScope(res.scopeLabel);
        if (res.mode) setCorridorMode(res.mode);
      })
      .catch(() => {});

    fetchReports()
      .then((res) => {
        if (!cancelled) setReports(res.reports ?? []);
      })
      .catch(() => {});

    if (typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          if (cancelled) return;
          const coords = {
            lat: Number(pos.coords.latitude.toFixed(5)),
            lon: Number(pos.coords.longitude.toFixed(5)),
          };
          setUserCoords(coords);
          fetchCorridors(coords)
            .then((res) => {
              if (cancelled) return;
              setCorridors(res.corridors ?? []);
              setCorridorMode(res.mode || 'default');
              setCorridorScope(res.scopeLabel || 'North India highway watch');
            })
            .catch(() => {});
        },
        () => {
          // Permission denied or unavailable: stick to North India default watch points
        },
        { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 },
      );
    }

    return () => {
      cancelled = true;
    };
  }, [hasMountedPlanner]);

  // Run shared URL journey automatically if loaded with ?from=...&to=...
  useEffect(() => {
    if (initialShare) {
      handleAnalyze(initialShare);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleAnalyze(payload) {
    setLoading(true);
    setError('');
    setSearchingAlternate(false);
    setAlternateNotFound(false);
    setPinnedCpIndex(null);
    setReturnAnalysis(null);
    setLastQuery(payload);

    try {
      const res = await analyzeRoute(payload);
      setAnalysis(res);
      const bestIdx = res.recommendedRouteIndex ?? 0;
      setSelectedRouteIndex(bestIdx);
      setShowCheckpoints(false);
      setShowCorridors(false);
      setSelectedCheckpointIndex(res.routes?.[bestIdx]?.worstCheckpointIndex ?? 0);
      setRecentDrives(saveRecentDrive(payload.origin, payload.destination));
      writeShareUrl(payload);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleCheckReturn(offsetHours = returnHours) {
    if (!lastQuery?.origin || !lastQuery?.destination) return;
    setReturnLoading(true);
    setError('');
    try {
      const baseMs = lastQuery.departureAt ? Date.parse(lastQuery.departureAt) : Date.now();
      const returnDepartureAt = new Date(baseMs + offsetHours * 3600 * 1000).toISOString();
      const retRes = await analyzeRoute({
        origin: lastQuery.destination,
        destination: lastQuery.origin,
        departureAt: returnDepartureAt,
      });
      setReturnAnalysis({
        ...retRes,
        origin: lastQuery.destination,
        destination: lastQuery.origin,
      });
    } catch (err) {
      setError(err.message);
    } finally {
      setReturnLoading(false);
    }
  }

  function handleViewReturnRoute() {
    if (!returnAnalysis) return;
    setAnalysis(returnAnalysis);
    setAlternateNotFound(false);
    const nextIdx = returnAnalysis.recommendedRouteIndex ?? 0;
    setSelectedRouteIndex(nextIdx);
    setSelectedCheckpointIndex(returnAnalysis.routes?.[nextIdx]?.worstCheckpointIndex ?? 0);
    const swappedQuery = {
      origin: returnAnalysis.origin,
      destination: returnAnalysis.destination,
      departureAt: returnAnalysis.departureAt,
    };
    setLastQuery(swappedQuery);
    setPresetJourney({ ...swappedQuery, _ts: Date.now() });
    setReturnAnalysis(null);
    writeShareUrl(swappedQuery);
  }

  function handleCopyShareLink() {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(window.location.href).catch(() => {});
      setCopiedShare(true);
      setTimeout(() => setCopiedShare(false), 2000);
    }
  }

  async function handleReportFog(cp, severity) {
    setReportingCpIndex(cp.index);
    setError('');
    try {
      const res = await submitReport({
        lat: cp.lat,
        lon: cp.lon,
        severity,
        note: `CP ${cp.index + 1} (${cp.distanceKm} km)`,
      });
      if (Array.isArray(res.reports)) setReports(res.reports);
      setPinnedCpIndex(cp.index);
    } catch (err) {
      setError(err.message);
    } finally {
      setReportingCpIndex(null);
    }
  }

  function handlePickCorridor(preset) {
    if (!preset) return;
    const next = { origin: preset.origin, destination: preset.destination, departureAt: '' };
    setPresetJourney({ ...next, _ts: Date.now() });
    handleAnalyze(next);
  }

  function handlePickHub(hub) {
    if (!hub) return;
    if (corridorMode === 'nearby' && userCoords) {
      handlePickCorridor({
        origin: {
          label: 'Current location',
          address: 'Browser GPS',
          lat: userCoords.lat,
          lon: userCoords.lon,
        },
        destination: {
          label: hub.name,
          address: hub.highway,
          lat: hub.lat,
          lon: hub.lon,
        },
      });
      return;
    }
    handlePickCorridor(DEFAULT_HUB_CORRIDORS[hub.id] || DELHI_TO_AGRA);
  }

  function handleApplyDelay(suggestedDepartureUtc) {
    if (!lastQuery?.origin || !lastQuery?.destination || !suggestedDepartureUtc) return;
    setPresetJourney({
      origin: lastQuery.origin,
      destination: lastQuery.destination,
      departureAt: suggestedDepartureUtc,
      _ts: Date.now(),
    });
    handleAnalyze({
      origin: lastQuery.origin,
      destination: lastQuery.destination,
      departureAt: suggestedDepartureUtc,
    });
  }

  const bestRoute = useMemo(() => {
    const routes = analysis?.routes;
    if (!Array.isArray(routes) || routes.length === 0) return null;
    return routes.find((r) => r.isRecommended) ?? routes[0];
  }, [analysis]);

  const alternateRoutes = useMemo(() => {
    const routes = analysis?.routes;
    if (!bestRoute || !Array.isArray(routes)) return [];
    return routes.filter((r) => r.index !== bestRoute.index);
  }, [analysis, bestRoute]);

  const orderedRoutes = useMemo(() => {
    if (!bestRoute) return [];
    return [bestRoute, ...alternateRoutes];
  }, [bestRoute, alternateRoutes]);

  const activeRoute = orderedRoutes.find((r) => r.index === selectedRouteIndex) ?? bestRoute ?? null;
  const activeRouteList = useMemo(() => (activeRoute ? [activeRoute] : []), [activeRoute]);
  const activePosition = Math.max(1, orderedRoutes.findIndex((r) => r.index === activeRoute?.index) + 1);

  async function handleToggleAlternateRoute() {
    if (orderedRoutes.length > 1) {
      const currentPos = orderedRoutes.findIndex((r) => r.index === activeRoute?.index);
      const nextRoute = orderedRoutes[(currentPos + 1) % orderedRoutes.length];
      setSelectedRouteIndex(nextRoute.index);
      setSelectedCheckpointIndex(nextRoute.worstCheckpointIndex ?? 0);
      return;
    }

    if (!lastQuery || !analysis || searchingAlternate) return;
    setSearchingAlternate(true);
    try {
      const res = await rerouteSector({
        mode: 'alternate',
        origin: lastQuery.origin,
        destination: lastQuery.destination,
        departureAt: lastQuery.departureAt,
        excludeKeys: bestRoute
          ? [`${Math.round((bestRoute.distanceKm * 1000) / 500)}#${bestRoute.via}`]
          : [],
      });

      if (!res.found || !res.route) {
        setAlternateNotFound(true);
        return;
      }

      const nextIndex = analysis.routes?.length ?? 1;
      const altRoute = { ...res.route, index: nextIndex };
      setAnalysis((prev) => ({
        ...prev,
        routes: [...(prev?.routes ?? []), altRoute],
      }));
      setSelectedRouteIndex(nextIndex);
      setSelectedCheckpointIndex(altRoute.worstCheckpointIndex ?? 0);
    } catch {
      setAlternateNotFound(true);
    } finally {
      setSearchingAlternate(false);
    }
  }

  function openPlanner(preset = null) {
    if (window.location.hash !== '#planner') {
      window.location.hash = 'planner';
    }
    setHasMountedPlanner(true);
    setView('planner');
    window.scrollTo(0, 0);
    if (preset?.origin && preset?.destination) {
      setPresetJourney({ ...preset, _ts: Date.now() });
      handleAnalyze({ origin: preset.origin, destination: preset.destination, departureAt: '' });
    }
  }

  function openLanding() {
    if (window.location.hash) {
      history.pushState(null, '', window.location.pathname + window.location.search);
    }
    setView('landing');
    window.scrollTo(0, 0);
  }

  function handleSelectRoute(routeIdx) {
    setSelectedRouteIndex(routeIdx);
    const route = analysis?.routes?.find((r) => r.index === routeIdx);
    setSelectedCheckpointIndex(route?.worstCheckpointIndex ?? 0);
  }

  return (
    <>
      <div hidden={view !== 'landing'}>
        <LandingPage onOpenPlanner={openPlanner} />
      </div>

      {hasMountedPlanner && (
        <div className="app-shell" hidden={view !== 'planner'}>
          <MapplsMap
            isVisible={view === 'planner'}
            routes={activeRouteList}
            selectedRouteIndex={selectedRouteIndex}
            onSelectRoute={handleSelectRoute}
            showCheckpoints={showCheckpoints}
            selectedCheckpointIndex={selectedCheckpointIndex}
            onSelectCheckpoint={setSelectedCheckpointIndex}
            reports={reports}
          />

          <div className="planner-panels">
            <aside className="floating-panel" aria-label="Route visibility planner">
              <header className="panel-header">
                <a
                  href="#top"
                  className="brand-home-link"
                  onClick={(e) => {
                    e.preventDefault();
                    openLanding();
                  }}
                  title="Back to landing page"
                >
                  <span className="back-link-btn" aria-hidden="true">
                    <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                      <path
                        d="M10 3.5 5.5 8 10 12.5"
                        stroke="currentColor"
                        strokeWidth="1.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  </span>
                  <ClearwayMark size={20} variant="light" />
                  <h1>Clearway</h1>
                </a>
                <button
                  type="button"
                  className={`hubs-toggle-btn ${showCorridors ? 'is-active' : ''}`}
                  onClick={() => setShowCorridors((prev) => !prev)}
                  aria-expanded={showCorridors}
                >
                  {showCorridors ? 'Hide corridors' : 'Corridors'}
                </button>
              </header>

              <JourneyForm
                onAnalyze={handleAnalyze}
                loading={loading}
                presetJourney={presetJourney}
              />
              {error && <div className="error-banner">{error}</div>}

              {showCorridors && (
                <section className="planner-discover" aria-label="Recent searches and highway watch">
                  {recentDrives.length > 0 && (
                    <div className="chips-group">
                      <div className="discover-head">
                        <span className="discover-label">Recent searches</span>
                        <button
                          type="button"
                          className="recent-clear-btn"
                          onClick={() => setRecentDrives(clearRecentDrivesStorage())}
                        >
                          Clear
                        </button>
                      </div>
                      <div className="chips-row">
                        {recentDrives.map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            className="corridor-chip is-recent"
                            onClick={() => handlePickCorridor(item)}
                          >
                            {item.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {corridors.length > 0 && (
                    <div className="chips-group">
                      <div className="discover-head">
                        <span className="discover-label">{corridorScope}</span>
                        <span className="meta-mono">{reports.length} live driver pins</span>
                      </div>
                      <div className="corridor-grid">
                        {corridors.map((hub) => {
                          const visText =
                            typeof hub.visibilityMeters === 'number'
                              ? hub.visibilityMeters >= 1000
                                ? `${(hub.visibilityMeters / 1000).toFixed(1)} km`
                                : `${hub.visibilityMeters} m`
                              : '—';
                          return (
                            <button
                              key={hub.id}
                              type="button"
                              className="hub-card"
                              onClick={() => handlePickHub(hub)}
                            >
                              <span className="hub-top">
                                <i style={{ backgroundColor: hub.band?.color ?? '#64748b' }} />
                                <strong>{hub.name}</strong>
                              </span>
                              <span className="hub-meta meta-mono">
                                {hub.highway}
                                {corridorMode === 'nearby' && typeof hub.distanceKm === 'number'
                                  ? ` · ${hub.distanceKm} km`
                                  : ''}
                                {' · '}
                                {visText}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </section>
              )}

              <CheckpointPanel
                data={analysis}
                visibleRoutes={activeRouteList}
                bestRouteVia={bestRoute?.via ?? ''}
                activePosition={activePosition}
                totalRoutes={orderedRoutes.length}
                selectedRouteIndex={selectedRouteIndex}
                onSelectRoute={handleSelectRoute}
                showCheckpoints={showCheckpoints}
                onToggleCheckpoints={() => setShowCheckpoints((prev) => !prev)}
                selectedCheckpointIndex={selectedCheckpointIndex}
                onSelectCheckpoint={setSelectedCheckpointIndex}
                onToggleAlternate={handleToggleAlternateRoute}
                searchingAlternate={searchingAlternate}
                alternateNotFound={alternateNotFound}
                onCopyShareLink={handleCopyShareLink}
                copiedShare={copiedShare}
                onReportFog={handleReportFog}
                reportingCpIndex={reportingCpIndex}
                pinnedCpIndex={pinnedCpIndex}
              />
            </aside>

            {analysis && activeRoute && (
              <OutlookPanel
                data={analysis}
                activeRoute={activeRoute}
                onApplyDelay={handleApplyDelay}
                returnHours={returnHours}
                onChangeReturnHours={(hrs) => {
                  setReturnHours(hrs);
                  if (returnAnalysis) handleCheckReturn(hrs);
                }}
                onCheckReturn={handleCheckReturn}
                returnLoading={returnLoading}
                returnAnalysis={returnAnalysis}
                onViewReturnRoute={handleViewReturnRoute}
              />
            )}
          </div>
        </div>
      )}
    </>
  );
}
