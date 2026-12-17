import { buildPresetCheckpoints } from './corridors.mjs';
import { getSecret } from '../lib/secrets.mjs';
import { resolveCheckpointsWeather } from '../lib/weather.mjs';

/**
 * Scheduled Lambda invoked by EventBridge to warm next-morning peak fog cache entries.
 */
export async function handler() {
  const startedAt = Date.now();
  const target = new Date(Date.now() + 6 * 3600 * 1000);
  target.setUTCMinutes(0, 0, 0);
  const etaUtc = target.toISOString();
  const checkpoints = buildPresetCheckpoints(etaUtc);

  const googleKey = await getSecret('GOOGLE_WEATHER_API_KEY', 'GOOGLE_WEATHER_KEY_PARAM');
  const res = await resolveCheckpointsWeather(checkpoints, googleKey);
  const okCount = res.primaryByCheckpoint.filter((p) => p?.status === 'ok').length;

  const summary = {
    corridorsRefreshed: checkpoints.length,
    googleOk: okCount,
    cacheHits: res.cacheHits,
    cacheMisses: res.cacheMisses,
    durationMs: Date.now() - startedAt,
    etaUtc,
  };
  console.log('Scheduled dataRefresh complete:', JSON.stringify(summary));
  return summary;
}
