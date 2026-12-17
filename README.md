# Clearway

Clearway checks winter road visibility along Indian highway journeys before you depart. It fetches up to three Mappls driving routes, samples ordered checkpoints aligned to arrival times, compares hourly forecasts from Google Weather API and Open-Meteo (with METAR observations), scores per-sector visibility from green clear roads to severe red fog, and flags clearer departure windows up to 8 hours ahead.

**Live App:** [main.d3bw4jq23u826s.amplifyapp.com](https://main.d3bw4jq23u826s.amplifyapp.com)

## Screenshots

### Landing Experience
![Clearway landing page showing live highway comparison preview](./docs/screenshots/clearway-landing.png)

### Route Visibility Planner (New Delhi → Agra)
![Clearway route planner with Mappls map, 9-hour outlook, and sector visibility](./docs/screenshots/clearway-route.png)

## Features

- **Per-sector visibility map & 2D view**: Segments each route around up to 8 highway checkpoints and colors every leg independently.
- **0h–8h travel advisory**: Recommends departing now, using caution, or shifting departure up to 8 hours via a clickable 9-hour bar.
- **Dew-point formation warning**: Highlights sectors where temperature sits within 2°C of dew point in calm air.
- **Sector detour discovery**: Finds bypass routes clearing reduced-visibility sectors (`POST /api/sector-reroute`).
- **Live North India corridors & 2h driver pins**: Monitors 6 highway checkpoints (`GET /api/corridors`) alongside 2-hour TTL driver fog pins (`GET/POST /api/reports`), preset routes, GPS origin lookup, return-trip previews, and shareable links.

## Architecture

| Layer | Technology | Details |
| --- | --- | --- |
| **Frontend (`frontend/`)** | React 19 + Vite + Mappls Web Maps JS v3 | Single-page app with debounced Mappls Autosuggest, interactive 9-hour outlook, return-trip checker, and responsive route panels |
| **Backend (`backend/`)** | Node.js 24.x ESM (`arm64` Lambda + local HTTP adapter) | Handlers: `health`, `autosuggest`, `routeAnalysis`, `sectorReroute`, `corridors`, `reports`, `dataRefresh` |
| **AWS Infrastructure (`template.yaml`)** | AWS SAM (`ap-south-1`) | API Gateway HTTP API v2 (`ClearwayApi`), DynamoDB (`WeatherCacheTable` with TTL `ttl`), SSM Parameter Store (`SecureString`), EventBridge `ScheduleV2` (`rate(60 minutes)`), Amplify Hosting |
| **CI & Verification (`.github/`, `scripts/`)** | GitHub Actions + Node.js ESM | Validates SAM/Docker Compose YAML, JSON manifests, and runs automated API + CORS smoke tests |

## API Endpoints

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/health` | Service health, Node runtime, and cache mode (`dynamodb`) |
| `GET` | `/api/autosuggest?q=...` | Mappls place search suggestions |
| `POST` | `/api/route-analysis` | Multi-route visibility scoring, checkpoints, and 0h–8h departure outlook |
| `POST` | `/api/sector-reroute` | Alternate / bypass route lookup excluding foggy sectors |
| `GET` | `/api/corridors` | Live visibility across 6 North India highway watch points (or nearby GPS hubs) |
| `GET` / `POST` | `/api/reports` | Read and submit 2-hour TTL driver fog pins |

## Local Setup

1. Install dependencies:
   ```bash
   npm --prefix backend install
   npm --prefix frontend install
   ```
2. Copy `.env.example` to `.env` and fill in your keys (`MAPPLS_STATIC_KEY`, `GOOGLE_WEATHER_API_KEY`, `OPEN_METEO_URL`, `VITE_MAPPLS_BROWSER_KEY`). Keep `.env` untracked.
3. Start the backend and frontend in two terminals:
   ```bash
   npm run dev:backend
   npm run dev:frontend
   ```
4. Run unit tests and build checks:
   ```bash
   npm test
   npm run build:frontend
   ```

## Docker Setup

1. Copy `.env.example` to `.env` and fill in your runtime keys (never commit `.env`).
2. Build and start both services with Docker Compose:
   ```bash
   docker compose up --build
   ```
   - Frontend: `http://localhost:8080` (Nginx serves SPA and proxies `/api/` to `backend:3001`)
   - Backend: `http://localhost:3001`

## AWS Deployment

1. Store backend secrets in `ap-south-1` SSM Parameter Store (`SecureString`):
   - `/clearway/mappls-static-key`
   - `/clearway/google-weather-key`
2. Follow [AWS_SETUP.md](./AWS_SETUP.md) to deploy `template.yaml` with AWS SAM (`--region ap-south-1`) passing your frontend URL as `AllowedOrigin`, then deploy `frontend/` to AWS Amplify with `VITE_API_BASE_URL` and `VITE_MAPPLS_BROWSER_KEY`.
3. Run the post-deployment smoke test against your API Gateway URL and Amplify origin:
   ```bash
   node scripts/smoke-test.mjs https://<api-id>.execute-api.ap-south-1.amazonaws.com https://<your-app>.amplifyapp.com
   ```

## Contributors

- **Moon Rathi** ([@MRathi2303](https://github.com/MRathi2303)) — Application architecture, frontend UI, Mappls integration, and serverless backend implementation.
- **Pawan Dubey** ([@Pawandubey11](https://github.com/Pawandubey11)) — AWS infrastructure template (`template.yaml`), AWS setup & security documentation (`AWS_SETUP.md`), Docker containerization (`Dockerfile`, `docker-compose.yml`), CI validation, and deployment smoke verification.

## Boundaries & Attributions

- Forecast visibility comes from gridded weather models (Google Weather API and Open-Meteo), not roadside sensors.
- `baseDurationMin` reflects Mappls base road duration rather than future live traffic forecasts.
- Driver fog pins expire after 2 hours and are unverified user reports.
- Map data and routing: Mappls. Weather cross-check: Open-Meteo (CC BY 4.0).
