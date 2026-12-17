# Clearway

Clearway checks winter road visibility along Indian highway journeys before you depart. It fetches up to three Mappls driving routes, samples ordered checkpoints aligned to arrival times, compares hourly forecasts from Google Weather API and Open-Meteo, scores per-sector visibility from green clear roads to severe red fog, and flags clearer departure windows up to 8 hours ahead.

## Features

- **Per-sector visibility map & 2D view**: Segments each route around up to 8 highway checkpoints and colors every leg independently.
- **0h–8h travel advisory**: Recommends departing now, using caution, or shifting departure up to 8 hours via a clickable 9-hour bar.
- **Dew-point formation warning**: Highlights sectors where temperature sits within 2°C of dew point in calm air.
- **Sector detour discovery**: Finds bypass routes clearing reduced-visibility sectors (`POST /api/sector-reroute`).
- **Live North India corridors & 2h driver pins**: Monitors 6 highway checkpoints (`GET /api/corridors`) alongside 2-hour TTL driver fog pins (`GET/POST /api/reports`), preset routes, GPS origin lookup, return-trip previews, and shareable links.

## Architecture

- **Frontend (`frontend/`)**: React + Vite single-page app running Mappls Web Maps JS v3, debounced Mappls Autosuggest inputs, and responsive route panels.
- **Backend (`backend/`)**: Node.js 24.x ESM Lambda handlers (`health`, `autosuggest`, `routeAnalysis`, `sectorReroute`, `corridors`, `reports`, `dataRefresh`) with a local HTTP adapter (`src/local.mjs`).
- **AWS Infrastructure (`template.yaml`)**: API Gateway HTTP API, `nodejs24.x` Lambda functions in `ap-south-1`, DynamoDB `WeatherCache` with TTL, SSM Parameter Store `SecureString` secrets, and an hourly EventBridge `ScheduleV2` warm-up job.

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

## AWS Deployment

1. Store backend secrets in `ap-south-1` SSM Parameter Store (`SecureString`):
   - `/clearway/mappls-static-key`
   - `/clearway/google-weather-key`
2. Deploy `template.yaml` with AWS SAM (`--region ap-south-1`) passing your frontend URL as `AllowedOrigin`, then deploy `frontend/` to AWS Amplify with `VITE_API_BASE_URL` and `VITE_MAPPLS_BROWSER_KEY`.

## Boundaries & Attributions

- Forecast visibility comes from gridded weather models (Google Weather API and Open-Meteo), not roadside sensors.
- `baseDurationMin` reflects Mappls base road duration rather than future live traffic forecasts.
- Driver fog pins expire after 2 hours and are unverified user reports.
- Map data and routing: Mappls. Weather cross-check: Open-Meteo (CC BY 4.0).
