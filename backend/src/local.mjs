import http from 'node:http';
import { handler as healthHandler } from './handlers/health.mjs';
import { handler as autosuggestHandler } from './handlers/autosuggest.mjs';
import { handler as routeHandler } from './handlers/routeAnalysis.mjs';
import { handler as sectorRerouteHandler } from './handlers/sectorReroute.mjs';
import { handler as corridorsHandler } from './handlers/corridors.mjs';
import { handler as reportsHandler } from './handlers/reports.mjs';

const PORT = Number(process.env.PORT ?? 3001);

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    let settled = false;
    req.on('data', (chunk) => {
      if (settled) return;
      data += chunk;
      if (data.length > 1e6) {
        settled = true;
        req.destroy();
        const err = new Error('Payload too large');
        err.status = 413;
        reject(err);
      }
    });
    req.on('end', () => {
      if (!settled) {
        settled = true;
        resolve(data);
      }
    });
    req.on('error', (err) => {
      if (!settled) {
        settled = true;
        reject(err);
      }
    });
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  let result;

  try {
    if (req.method === 'GET' && url.pathname === '/api/health') {
      result = await healthHandler({});
    } else if (req.method === 'GET' && url.pathname === '/api/autosuggest') {
      result = await autosuggestHandler({
        queryStringParameters: Object.fromEntries(url.searchParams.entries()),
      });
    } else if (req.method === 'POST' && url.pathname === '/api/route-analysis') {
      const body = await readBody(req);
      result = await routeHandler({ body });
    } else if (req.method === 'POST' && url.pathname === '/api/sector-reroute') {
      const body = await readBody(req);
      result = await sectorRerouteHandler({ body });
    } else if (req.method === 'GET' && url.pathname === '/api/corridors') {
      result = await corridorsHandler({
        queryStringParameters: Object.fromEntries(url.searchParams.entries()),
      });
    } else if ((req.method === 'GET' || req.method === 'POST') && url.pathname === '/api/reports') {
      const body = req.method === 'POST' ? await readBody(req) : undefined;
      result = await reportsHandler({ httpMethod: req.method, body });
    } else {
      result = {
        statusCode: 404,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ error: 'Not found' }),
      };
    }
  } catch (err) {
    console.error('Local API error:', err);
    const statusCode = err?.status === 413 ? 413 : 500;
    result = {
      statusCode,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ error: statusCode === 413 ? 'Payload too large' : 'Internal server error' }),
    };
  }

  res.writeHead(result.statusCode, result.headers);
  res.end(result.body);
});

server.listen(PORT, () => {
  console.log(`Clearway local API listening on http://localhost:${PORT}`);
});
