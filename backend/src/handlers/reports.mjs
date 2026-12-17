import { randomUUID } from 'node:crypto';
import { getCachedForecast, putCachedForecast } from '../lib/cache.mjs';
import { jsonResponse, parseJsonBody } from '../lib/http.mjs';
import { classifyVisibility } from '../lib/visibility.mjs';

const REPORTS_CACHE_KEY = 'reports#north-india#active';
const REPORT_TTL_SECONDS = 7200;
const MAX_ACTIVE_REPORTS = 30;

const SEVERITY_METERS = {
  clear: 2000,
  shallow: 700,
  moderate: 350,
  dense: 120,
  very_dense: 35,
};

function sanitizeNote(raw) {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\r\n<>]/g, ' ').trim().slice(0, 80);
}

async function readReportsState(nowMs = Date.now()) {
  const stored = await getCachedForecast(REPORTS_CACHE_KEY);
  const raw = Array.isArray(stored?.items) ? stored.items : [];
  return {
    items: raw.filter((item) => Date.parse(item.expiresAtUtc) > nowMs),
    version: typeof stored?.version === 'number' ? stored.version : 0,
  };
}

/**
 * List active 2-hour TTL driver fog pins or record a new unverified driver observation.
 */
export async function handler(event) {
  const method = String(event?.requestContext?.http?.method || event?.httpMethod || 'GET').toUpperCase();

  try {
    if (method === 'GET') {
      const { items } = await readReportsState();
      return jsonResponse(200, { reports: items, count: items.length });
    }

    if (method === 'POST') {
      const bodyRes = parseJsonBody(event);
      if (!bodyRes.ok) return bodyRes.response;
      const payload = bodyRes.payload;

      const lat = Number(payload?.lat);
      const lon = Number(payload?.lon);
      const severity = typeof payload?.severity === 'string' ? payload.severity.trim() : '';

      if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lon) || lon < -180 || lon > 180) {
        return jsonResponse(400, { error: 'Valid lat and lon coordinates are required' });
      }
      if (!Object.hasOwn(SEVERITY_METERS, severity)) {
        return jsonResponse(400, {
          error: 'severity must be clear, shallow, moderate, dense, or very_dense',
        });
      }

      const nowMs = Date.now();
      const band = classifyVisibility(SEVERITY_METERS[severity]);
      const entry = {
        id: randomUUID(),
        lat: Number(lat.toFixed(5)),
        lon: Number(lon.toFixed(5)),
        severity,
        band,
        note: sanitizeNote(payload?.note) || band.label,
        source: 'user-report',
        verified: false,
        reportedAtUtc: new Date(nowMs).toISOString(),
        expiresAtUtc: new Date(nowMs + REPORT_TTL_SECONDS * 1000).toISOString(),
      };

      let next = [];
      for (let attempt = 0; attempt < 3; attempt++) {
        const { items, version } = await readReportsState(nowMs);
        next = [entry, ...items].slice(0, MAX_ACTIVE_REPORTS);
        try {
          await putCachedForecast(
            REPORTS_CACHE_KEY,
            { items: next, version: version + 1 },
            REPORT_TTL_SECONDS,
            { expectedVersion: version },
          );
          break;
        } catch (err) {
          if (err?.name !== 'ConditionalCheckFailedException' || attempt === 2) throw err;
        }
      }

      return jsonResponse(201, { report: entry, reports: next });
    }

    return jsonResponse(405, { error: 'Method not allowed' });
  } catch (err) {
    console.error('Reports handler failed:', err.message);
    return jsonResponse(502, { error: 'Driver reports unavailable' });
  }
}
