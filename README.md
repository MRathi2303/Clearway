# Clearway

Clearway checks winter road visibility along Indian highway journeys before you depart.

Live app: https://main.d3bw4jq23u826s.amplifyapp.com

## Why Clearway exists

City weather forecasts average conditions over wide areas and miss sudden fog banks on open highways. A driver leaving Delhi or Lucknow in the morning can see 1 km visibility in the city, then run into 300 m whiteout conditions on an expressway 40 km later. Standard maps sort routes by travel time alone and do not warn which corridor is fogged in or whether delaying departure clears the road.

## How Clearway solves it

1. Fetches up to three driving routes between your origin and destination from Mappls.
2. Samples up to eight ordered highway checkpoints along each route, aligned to when your vehicle will actually reach each stretch.
3. Fuses live airport METAR/TAF visibility observations from NOAA Aviation Weather with hourly forecasts from Google Weather and Open-Meteo (plus PM2.5 smog levels).
4. Colors every road sector independently on a five-tier scale from green clear visibility (`>= 1,000 m`) down to crimson very dense fog (`< 50 m`).
5. Scans an 8-hour departure window when fog appears and recommends how many hours to wait for clearer roads.

## Features

- Sector-by-sector route map: Splits each Mappls polyline into ordered segments and colors every leg by its arrival-time visibility band.
- Alternate route cycling: Starts on the clearest route and cycles through available alternatives or toll/motorway-excluded detours.
- Departure delay advisor: Recommends leaving now, using caution, or delaying 1 to 8 hours via an interactive 9-hour timeline bar.
- Dew-point mist warning: Flags segments where air temperature sits within 2°C of dew point in calm wind.
- Location-aware highway watch: Shows six North India highway hubs by default and switches to the six nearest Indian highway points within 500 km when browser location access is granted.
- Return-trip visibility check: Previews the return leg at +3h, +6h, or +12h with one click.
- Crowd-sourced driver fog pins: Lets drivers pin live fog severity on any checkpoint, stored in DynamoDB with a 2-hour TTL.
- Recent searches and shareable links: Saves the last three valid routes locally and writes shareable `?from=...&to=...` URLs.
- Browser GPS origin and real-time default: Supports current browser location for starting points and defaults to real-time departure if no future time is set.

## Visibility scale

| Band | Visibility range | Map color |
| --- | --- | --- |
| Clear visibility | `>= 1,000 m` | `#15803d` (Green) |
| Shallow fog | `500 m – 999 m` | `#0369a1` (Blue) |
| Moderate fog | `200 m – 499 m` | `#facc15` (Yellow) |
| Dense fog | `50 m – 199 m` | `#c2410c` (Orange) |
| Very dense fog | `< 50 m` | `#881337` (Crimson) |

## Architecture

| Layer | Stack | Purpose |
| --- | --- | --- |
| Frontend (`frontend/`) | React 19, Vite, Mappls Web Maps JS, Canvas 2D | Landing page with `FogDriveScene`, debounced autosuggest, interactive map, 0h–8h outlook, and checkpoint breakdown |
| Backend (`backend/`) | Node.js 24 ESM (`arm64` Lambda + local HTTP server) | Route sampling, METAR/TAF anchoring, weather fusion, departure recommendations, and driver pin APIs |
| AWS Infrastructure (`ap-south-1`) | Amplify, API Gateway HTTP API v2, 7 Lambdas, DynamoDB, SSM, EventBridge | Serverless hosting, throttled routing (`ClearwayApi`), forecast cache (`WeatherCacheTable`), encrypted keys, and 60-minute cache warming |

## API endpoints

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/health` | Service health, Node runtime, and cache mode (`dynamodb` or `memory`) |
| `GET` | `/api/autosuggest?q=...` | Mappls place search suggestions |
| `POST` | `/api/route-analysis` | Multi-route visibility scoring, checkpoints, and 0h–8h departure outlook |
| `POST` | `/api/sector-reroute` | Alternate route lookup excluding motorways or tolls |
| `GET` | `/api/corridors` | Live visibility for 6 North India hubs, or 6 nearby hubs when `lat` and `lon` are passed |
| `GET` / `POST` | `/api/reports` | Read and submit 2-hour TTL driver fog pins |

## Local setup

1. Install backend and frontend dependencies:
   ```bash
   npm --prefix backend install
   npm --prefix frontend install
   ```
2. Copy `.env.example` to `.env` and add your keys (`MAPPLS_STATIC_KEY`, `GOOGLE_WEATHER_API_KEY`, `OPEN_METEO_URL`, `VITE_API_BASE_URL`). Keep `.env` untracked. The local API serves the Mappls browser key from `MAPPLS_STATIC_KEY` at runtime.
3. Start the local API (`http://localhost:3001`) and Vite frontend (`http://localhost:5173`):
   ```bash
   npm run dev:backend
   npm run dev:frontend
   ```
4. Run the test suite (`26` unit tests) and production frontend build:
   ```bash
   npm test
   npm run build:frontend
   ```

## AWS deployment (`ap-south-1`)

1. Store backend keys in AWS Systems Manager Parameter Store as `SecureString`:
   - `/clearway/mappls-static-key`
   - `/clearway/google-weather-key`
2. Provision `WeatherCacheTable`, `ClearwayApi` (HTTP API v2), the 7 Node.js 24 (`arm64`) Lambda functions from `backend/`, and the `ClearwayHourlyRefresh` EventBridge schedule (`rate(60 minutes)`).
3. Build and host `frontend/` on AWS Amplify with `VITE_API_BASE_URL` pointing to `ClearwayApi`. The autosuggest Lambda serves the Mappls browser key from `/clearway/mappls-static-key` at runtime, so rotating that SSM parameter does not require rebuilding the frontend. The browser key is public; restrict it to the app's domains.

## Team

Team `Blaze_Builds` (`HT5GMA`): Moon Rathi, Shakshi Kumari Maurya, Eshika Mathur, and Pawan Dubey.

## Tools and attributions

- Built with assistance from Antigravity (Google Gemini).
- Map data and routing: Mappls.
- Hourly forecast data: Google Weather API.
- Secondary weather and PM2.5 air quality: Open-Meteo (CC BY 4.0).
- Airport surface visibility observations and terminal forecasts: NOAA Aviation Weather Center (METAR/TAF).
- Forecast visibility comes from gridded weather models and nearby airport stations rather than roadside cameras; always follow local highway police and road signs.
