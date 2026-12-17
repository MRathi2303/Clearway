/**
 * Fetch JSON with an explicit timeout and one retry on transient 429/5xx/network errors.
 */
export async function fetchJson(url, options = {}, timeoutMs = 6000) {
  const { noRetryOn429 = false, ...fetchOpts } = options ?? {};
  let lastError;
  for (let attempt = 0; attempt < 2; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, { ...fetchOpts, signal: controller.signal });
      clearTimeout(timer);
      if (res.ok) {
        return await res.json();
      }
      const bodyText = await res.text().catch(() => '');
      const err = new Error(`HTTP ${res.status} from ${new URL(url).hostname}: ${bodyText.slice(0, 180)}`);
      err.status = res.status;
      if (attempt === 0 && ((res.status === 429 && !noRetryOn429) || res.status >= 500)) {
        lastError = err;
        await new Promise((r) => setTimeout(r, 350));
        continue;
      }
      throw err;
    } catch (err) {
      clearTimeout(timer);
      lastError = err;
      if (attempt === 0 && err.name === 'AbortError') {
        await new Promise((r) => setTimeout(r, 250));
        continue;
      }
      if (attempt === 1 || (err.status && err.status < 500 && (err.status !== 429 || noRetryOn429))) {
        throw err;
      }
    }
  }
  throw lastError;
}

export function jsonResponse(statusCode, body) {
  return {
    statusCode,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  };
}

/**
 * Parse JSON request body safely, returning a 400 jsonResponse on syntax errors.
 */
export function parseJsonBody(event) {
  try {
    const payload = typeof event?.body === 'string' ? JSON.parse(event.body) : event?.body;
    return { ok: true, payload };
  } catch {
    return { ok: false, response: jsonResponse(400, { error: 'Invalid JSON request body' }) };
  }
}

/**
 * Normalize optional departureAt string to { departureMode, departureAt } or a 400 error.
 */
export function parseDepartureWindow(payload) {
  const rawDeparture = typeof payload?.departureAt === 'string' ? payload.departureAt.trim() : '';
  const departureMode = rawDeparture ? 'scheduled' : 'realtime';
  const departureAt = rawDeparture || new Date().toISOString();
  if (Number.isNaN(Date.parse(departureAt))) {
    return {
      ok: false,
      response: jsonResponse(400, { error: 'Valid ISO departureAt timestamp is required' }),
    };
  }
  return { ok: true, departureMode, departureAt };
}
