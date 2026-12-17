import { jsonResponse } from '../lib/http.mjs';

export async function handler() {
  return jsonResponse(200, {
    status: 'ok',
    service: 'clearway-api',
    runtime: process.version,
    cacheMode: process.env.WEATHER_CACHE_TABLE ? 'dynamodb' : 'in-memory',
    timestampUtc: new Date().toISOString(),
  });
}
