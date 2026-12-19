import { jsonResponse } from '../lib/http.mjs';
import { searchPlaces } from '../lib/mappls.mjs';
import { getSecret } from '../lib/secrets.mjs';

export async function handler(event) {
  const params = event?.queryStringParameters ?? {};
  if (params.config === 'mappls-browser-key') {
    try {
      const browserKey = await getSecret('MAPPLS_STATIC_KEY', 'MAPPLS_STATIC_KEY_PARAM');
      if (!browserKey) {
        return jsonResponse(503, { error: 'Mappls browser key is not configured' });
      }
      return {
        ...jsonResponse(200, { browserKey }),
        headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
      };
    } catch (err) {
      console.error('Mappls browser key lookup failed:', err.message);
      return jsonResponse(503, { error: 'Mappls browser key is unavailable' });
    }
  }

  const q = params.q ?? '';
  if (String(q).trim().length < 3) {
    return jsonResponse(200, { suggestions: [] });
  }
  try {
    const suggestions = await searchPlaces(q);
    return jsonResponse(200, { suggestions });
  } catch (err) {
    console.error('Autosuggest error:', err.message);
    return jsonResponse(502, { error: 'Place search unavailable' });
  }
}
