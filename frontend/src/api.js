const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '');
let mapplsBrowserKeyPromise;

async function requestJson(path, options = {}) {
  const res = await fetch(`${API_BASE}${path}`, options);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.detail || data.error || `Request failed (${res.status})`);
  }
  return data;
}

export function fetchSuggestions(query, signal) {
  return requestJson(`/api/autosuggest?q=${encodeURIComponent(query)}`, { signal });
}

export function fetchMapplsBrowserKey() {
  if (!mapplsBrowserKeyPromise) {
    mapplsBrowserKeyPromise = requestJson('/api/autosuggest?config=mappls-browser-key', {
      cache: 'no-store',
    })
      .then(({ browserKey }) => {
        if (typeof browserKey !== 'string' || !browserKey.trim()) {
          throw new Error('Mappls browser key is not configured');
        }
        return browserKey.trim();
      })
      .catch((err) => {
        mapplsBrowserKeyPromise = null;
        throw err;
      });
  }
  return mapplsBrowserKeyPromise;
}

export function analyzeRoute(payload) {
  return requestJson('/api/route-analysis', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function rerouteSector(payload) {
  return requestJson('/api/sector-reroute', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function fetchCorridors(coords) {
  if (coords && Number.isFinite(coords.lat) && Number.isFinite(coords.lon)) {
    const qs = new URLSearchParams({
      lat: String(coords.lat),
      lon: String(coords.lon),
    });
    return requestJson(`/api/corridors?${qs.toString()}`);
  }
  return requestJson('/api/corridors');
}

export function fetchReports() {
  return requestJson('/api/reports');
}

export function submitReport(payload) {
  return requestJson('/api/reports', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  });
}
