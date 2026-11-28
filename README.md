# AirWise AI — Urban Air Quality Assistant

AirWise AI is a full-stack React, TypeScript, Node.js, Express, and Google Gemini web application helping families and urban communities navigate severe winter smog and urban air pollution with live air quality telemetry, personalized AI guidance, daily activity planning, indoor air mitigation, commute/reusable impact modeling, and community awareness checklists.

## Architecture Overview

- **Frontend**: React 19, TypeScript, Vite 8, Tailwind CSS v4 (`src/`)
- **Backend**: Express 4 on Node.js 22 (`server.ts`, `server/`)
- **AI Integration**: `@google/genai` server-side only using `gemini-3.1-flash-lite` (supports both JSON and Server-Sent Events streaming via `POST /api/assistant/chat/stream`)
- **Environmental Data**:
  - **Open-Meteo / Copernicus CAMS** (real-time modeled air quality, hourly 24-hour historical trend, geocoding, and weather — no API key required)
  - **Optional WAQI (`aqicn.org`)** hybrid ground-station enrichment when `WAQI_API_TOKEN` is configured server-side
  - **Manual Local Reading Fallback** when users have a local sensor or upstream feeds are unavailable

## Prerequisites

- **Node.js 22.18+** (or Node.js 22+ with `tsx` for development)
- A **Google Gemini API Key** (`GEMINI_API_KEY`) for AI Assistant and Smart Daily Planner features

## Environment Variables

Copy `.env.example` to `.env` (never commit `.env` files):

| Variable | Required | Description |
|---|---|---|
| `GEMINI_API_KEY` | Yes (for AI features) | Server-side Google Gemini API key. Never exposed to the browser. |
| `APP_URL` | Recommended in production | Public origin URL of the deployed app (used by API origin validation). |
| `WAQI_API_TOKEN` | Optional | World Air Quality Index (`aqicn.org`) token for ground-station AQI enrichment. Falls back automatically to Open-Meteo/CAMS when unset. |
| `PORT` | Optional (default `3000`) | HTTP listen port for the Express server. |

## Scripts

```bash
# Install dependencies
npm install

# Run development server (Express + Vite middleware on port 3000)
npm run dev

# Type-check TypeScript
npm run lint

# Run automated unit, security, API integration, and React component tests
npm test

# Build production frontend bundle to dist/
npm run build

# Start production server (serves dist/ + /api/* on PORT)
NODE_ENV=production npm start
```

## API Endpoints

- `GET /api/health` — Service health, configuration flags (`geminiConfigured`, `waqiConfigured`), and active model name.
- `GET /api/aqi?city=...` or `?lat=...&lon=...` (`&refresh=1`) — Live air quality telemetry (10-minute TTL cache, 60 req/min per IP).
- `GET /api/aqi/search?q=...` — City geocoding autocomplete (60 req/min per IP).
- `POST /api/assistant/chat` — Non-streaming AI Assistant reply grounded in server-authoritative AQI context (20 req/min per IP).
- `POST /api/assistant/chat/stream` — SSE streaming AI Assistant reply for low time-to-first-token (20 req/min per IP).
- `POST /api/planner/generate` — Structured JSON Smart Daily Planner tailored to household profile and active telemetry (20 req/min per IP).
- `POST /api/impact/calculate` — Modeled annual CO₂e and local PM2.5 commute comparisons (0–250 km, 120 req/min per IP).
- `POST /api/impact/reusables` — Modeled annual single-use waste and CO₂e savings calculator (120 req/min per IP).

## Deployment Notes (Google Cloud Run / Node.js)

1. Build the static frontend bundle with `npm run build` (outputs to `dist/`).
2. Configure `NODE_ENV=production`, `GEMINI_API_KEY`, and `APP_URL` (plus optional `WAQI_API_TOKEN`) as runtime secrets/environment variables.
3. Start the server with `npm start` (`node server.ts`). Node 22 executes `server.ts` directly and serves `dist/` alongside `/api/*` with `trust proxy` enabled for Cloud Run per-client rate limiting.
4. **Rate limiting scope (Single-Instance Default)**: Built-in route limiters use `InMemoryRateLimitStore` (`server/validation.ts`), which enforces quotas per Node.js process and resets on restart. No Redis package is bundled by default; for horizontally scaled multi-instance deployments, inject an external shared store (e.g., Redis / Cloud Memorystore) implementing `RateLimitStore` into `createRateLimiter()`.
