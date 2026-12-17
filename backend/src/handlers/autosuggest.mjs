import { jsonResponse } from '../lib/http.mjs';
import { searchPlaces } from '../lib/mappls.mjs';

export async function handler(event) {
  const q = event?.queryStringParameters?.q ?? '';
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
