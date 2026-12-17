#!/usr/bin/env node
/**
 * Smoke test for a deployed Clearway API Gateway backend.
 * Usage:
 *   node scripts/smoke-test.mjs https://<api-id>.execute-api.ap-south-1.amazonaws.com [origin]
 */

const baseUrl = (process.argv[2] || process.env.CLEARWAY_API_URL || '').replace(/\/$/, '');
const origin = (process.argv[3] || process.env.CLEARWAY_ORIGIN || 'http://localhost:5173').replace(/\/$/, '');

if (!baseUrl) {
  console.error('Usage: node scripts/smoke-test.mjs <API_BASE_URL> [ALLOWED_ORIGIN]');
  process.exit(1);
}

async function checkJson(path, expectedStatus = 200) {
  const res = await fetch(`${baseUrl}${path}`);
  if (res.status !== expectedStatus) {
    throw new Error(`GET ${path} returned HTTP ${res.status} (expected ${expectedStatus})`);
  }
  return res.json();
}

async function main() {
  const health = await checkJson('/api/health');
  if (health.status !== 'ok') {
    throw new Error(`/api/health unexpected status: ${JSON.stringify(health)}`);
  }
  console.log(`PASS /api/health (${health.runtime}, cacheMode=${health.cacheMode})`);

  const corridors = await checkJson('/api/corridors');
  if (!Array.isArray(corridors.corridors) || corridors.corridors.length !== 6) {
    throw new Error(`/api/corridors expected 6 checkpoints, got ${corridors.corridors?.length}`);
  }
  console.log(`PASS /api/corridors (${corridors.corridors.length} highway checkpoints)`);

  const reports = await checkJson('/api/reports');
  if (!Array.isArray(reports.reports)) {
    throw new Error(`/api/reports missing reports array`);
  }
  console.log(`PASS /api/reports (count=${reports.count ?? reports.reports.length})`);

  const suggest = await checkJson('/api/autosuggest?q=Delhi');
  if (!Array.isArray(suggest.suggestions) || suggest.suggestions.length === 0) {
    throw new Error(`/api/autosuggest returned no suggestions`);
  }
  console.log(`PASS /api/autosuggest (${suggest.suggestions.length} suggestions)`);

  const corsRes = await fetch(`${baseUrl}/api/route-analysis`, {
    method: 'OPTIONS',
    headers: {
      Origin: origin,
      'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'content-type',
    },
  });
  const allowOrigin = corsRes.headers.get('access-control-allow-origin');
  if (corsRes.status !== 204 || allowOrigin !== origin) {
    throw new Error(`CORS preflight failed: HTTP ${corsRes.status}, allow-origin=${allowOrigin}`);
  }
  console.log(`PASS CORS OPTIONS (${allowOrigin})`);
}

main().catch((err) => {
  console.error(`FAIL: ${err.message}`);
  process.exit(1);
});
