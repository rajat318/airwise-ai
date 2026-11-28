import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  fetchLiveAirQuality,
  sanitizeLocationQuery,
  searchCities,
  validateCoordinates,
} from './server/aqiService.ts';
import {
  calculateCommuteImpact,
  calculateReusableImpact,
} from './server/emissionsCalculator.ts';
import {
  askAirQualityAssistant,
  formatGeminiError,
  generateSmartDailyPlan,
  streamAirQualityAssistant,
} from './server/geminiService.ts';
import {
  createRateLimiter,
  isPlainObject,
  isValidCommuteMode,
  parseBoundedNumber,
  sanitizePlainText,
  validateAndNormalizeAqiContext,
  validateAndNormalizeHistory,
  validateAndNormalizeProfile,
  validatePlannerFocus,
} from './server/validation.ts';
import type {
  AirQualityData,
  AssistantMessage,
  HouseholdProfile,
} from './src/types.ts';
import { COMMUTE_LIMITS } from './src/utils/airQualityHelpers.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export function buildContentSecurityPolicy(isProduction: boolean): string {
  // Compatible with Google Fonts and AI Studio iframe preview (deliberately avoids
  // X-Frame-Options / frame-ancestors 'none' so embedded previews continue working).
  const scriptSrc = isProduction
    ? "script-src 'self'"
    : "script-src 'self' 'unsafe-inline'";
  const styleSrc = isProduction
    ? "style-src 'self' https://fonts.googleapis.com"
    : "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com";
  const connectSrc = isProduction
    ? "connect-src 'self'"
    : "connect-src 'self' ws: wss:";

  return [
    "default-src 'self'",
    scriptSrc,
    styleSrc,
    "font-src 'self' https://fonts.gstatic.com",
    "img-src 'self' data:",
    connectSrc,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; ');
}

function sendGeminiError(res: Response, err: unknown): Response {
  const formatted = formatGeminiError(err);
  if (formatted.retryAfterSeconds !== undefined) {
    res.setHeader('Retry-After', String(formatted.retryAfterSeconds));
  }
  return res.status(formatted.statusCode).json({ error: formatted.message });
}

function attachDisconnectAbort(res: Response): AbortController {
  const controller = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) {
      controller.abort();
    }
  });
  return controller;
}

function isAllowedOrigin(origin: string, req: Request): boolean {
  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return false;
  }

  const hostHeader = (req.get('x-forwarded-host') || req.get('host') || '').split(',')[0].trim();
  if (hostHeader && parsed.host === hostHeader) {
    return true;
  }

  const appUrl = process.env.APP_URL?.trim();
  if (appUrl && appUrl !== 'MY_APP_URL') {
    try {
      if (parsed.origin === new URL(appUrl).origin) {
        return true;
      }
    } catch {
      // Ignore malformed APP_URL
    }
  }

  return (
    process.env.NODE_ENV !== 'production' &&
    (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
  );
}

export async function resolveAuthoritativeAqiContext(raw: unknown): Promise<AirQualityData | null> {
  const clientAqi = validateAndNormalizeAqiContext(raw);
  if (!clientAqi) return null;
  if (clientAqi.isManualEntry) {
    return clientAqi;
  }

  try {
    if (clientAqi.latitude !== null && clientAqi.longitude !== null) {
      return await fetchLiveAirQuality({
        lat: clientAqi.latitude,
        lon: clientAqi.longitude,
        label: clientAqi.locationName,
      });
    }
    return await fetchLiveAirQuality({ city: clientAqi.locationName });
  } catch {
    // Do not trust arbitrary client-submitted live AQI values when server-side verification fails
    return null;
  }
}

interface ParsedAssistantRequest {
  message: string;
  profile: HouseholdProfile;
  history: AssistantMessage[];
  aqiContext: AirQualityData | null;
}

async function parseAssistantChatRequest(
  req: Request,
  res: Response
): Promise<ParsedAssistantRequest | null> {
  if (!isPlainObject(req.body)) {
    res.status(400).json({ error: 'Request body must be a JSON object.' });
    return null;
  }
  const cleanMessage = sanitizePlainText(req.body.message, 1500);
  if (!cleanMessage) {
    res.status(400).json({ error: 'A non-empty message string is required.' });
    return null;
  }

  const profile = validateAndNormalizeProfile(req.body.profile);
  if (!profile) {
    res.status(400).json({ error: 'Valid household profile context is required.' });
    return null;
  }

  const history = validateAndNormalizeHistory(req.body.history);
  const aqiContext = await resolveAuthoritativeAqiContext(req.body.aqiContext);
  return { message: cleanMessage, profile, history, aqiContext };
}

export interface CreateAppOptions {
  streamAssistant?: typeof streamAirQualityAssistant;
}

export function createApp(options: CreateAppOptions = {}) {
  const app = express();
  const isProduction = process.env.NODE_ENV === 'production';
  const cspHeader = buildContentSecurityPolicy(isProduction);
  const streamAssistant = options.streamAssistant ?? streamAirQualityAssistant;

  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '256kb' }));

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), payment=(), geolocation=(self)');
    res.setHeader('Content-Security-Policy', cspHeader);
    next();
  });

  // Strict same-origin / allowlisted Origin check for /api/* (no wildcard CORS)
  app.use('/api', (req: Request, res: Response, next: NextFunction) => {
    const origin = req.get('origin');
    if (origin) {
      if (!isAllowedOrigin(origin, req)) {
        return res.status(403).json({ error: 'Cross-origin API request denied.' });
      }
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    }
    if (req.method === 'OPTIONS') {
      return res.status(204).end();
    }
    return next();
  });

  // Default in-memory rate limiters are single-instance only (quotas live per Node.js process).
  // For multi-instance deployments, pass a shared external RateLimitStore adapter.
  const aiRateLimiter = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 20,
    errorMessage:
      'Too many AI requests in a short window. Please wait a few seconds and try again.',
  });
  const aqiRateLimiter = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 60,
    errorMessage:
      'Too many air quality lookups in a short window. Please wait a moment and try again.',
  });
  const impactRateLimiter = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 120,
    errorMessage:
      'Too many calculator requests in a short window. Please wait a moment and try again.',
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      status: 'ok',
      timestamp: new Date().toISOString(),
      geminiConfigured: Boolean(
        process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
      ),
      waqiConfigured: Boolean(process.env.WAQI_API_TOKEN),
    });
  });

  app.get('/api/aqi/search', aqiRateLimiter, async (req: Request, res: Response) => {
    try {
      const q = sanitizeLocationQuery(req.query.q);
      if (q.length < 2) {
        return res
          .status(400)
          .json({ error: 'Query parameter "q" must be at least 2 characters.' });
      }
      const results = await searchCities(q);
      return res.json({ results });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to search locations.';
      return res.status(502).json({ error: message });
    }
  });

  app.get('/api/aqi', aqiRateLimiter, async (req: Request, res: Response) => {
    try {
      const city = sanitizeLocationQuery(req.query.city);
      const label = sanitizeLocationQuery(req.query.label);
      const bypassCache = req.query.refresh === '1';
      const hasCoords = req.query.lat !== undefined && req.query.lon !== undefined;

      if (hasCoords) {
        const coords = validateCoordinates(req.query.lat, req.query.lon);
        if (!coords) {
          return res.status(400).json({ error: 'Invalid latitude or longitude coordinates.' });
        }
        const data = await fetchLiveAirQuality({
          lat: coords.lat,
          lon: coords.lon,
          label: label || city || undefined,
          bypassCache,
        });
        return res.json(data);
      }

      if (!city) {
        return res
          .status(400)
          .json({ error: 'Provide either a city name or valid lat/lon coordinates.' });
      }

      const data = await fetchLiveAirQuality({ city, bypassCache });
      return res.json(data);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Failed to fetch live air quality data.';
      const status = message.includes('No matching location') ? 404 : 503;
      return res.status(status).json({ error: message });
    }
  });

  app.post('/api/assistant/chat', aiRateLimiter, async (req: Request, res: Response) => {
    try {
      const parsed = await parseAssistantChatRequest(req, res);
      if (!parsed) return res;

      const disconnectController = attachDisconnectAbort(res);
      const reply = await askAirQualityAssistant({
        ...parsed,
        signal: disconnectController.signal,
      });

      if (res.writableEnded) return res;
      return res.json({
        reply,
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      if (res.writableEnded) return res;
      return sendGeminiError(res, err);
    }
  });

  app.post('/api/assistant/chat/stream', aiRateLimiter, async (req: Request, res: Response) => {
    const parsed = await parseAssistantChatRequest(req, res);
    if (!parsed) return res;

    const disconnectController = attachDisconnectAbort(res);

    let headersFlushed = false;
    const ensureSseHeaders = () => {
      if (headersFlushed) return;
      headersFlushed = true;
      res.status(200);
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      res.flushHeaders?.();
    };

    try {
      const { reply } = await streamAssistant({
        ...parsed,
        signal: disconnectController.signal,
        onChunk: (chunkText) => {
          if (res.writableEnded) return;
          ensureSseHeaders();
          res.write(`event: chunk\ndata: ${JSON.stringify({ text: chunkText })}\n\n`);
        },
      });

      if (!res.writableEnded) {
        ensureSseHeaders();
        res.write(
          `event: done\ndata: ${JSON.stringify({ reply, timestamp: new Date().toISOString() })}\n\n`
        );
        res.end();
      }
      return res;
    } catch (err) {
      if (res.writableEnded) return res;
      if (!headersFlushed) {
        return sendGeminiError(res, err);
      }
      const formatted = formatGeminiError(err);
      res.write(`event: error\ndata: ${JSON.stringify({ error: formatted.message })}\n\n`);
      res.end();
      return res;
    }
  });

  app.post('/api/planner/generate', aiRateLimiter, async (req: Request, res: Response) => {
    try {
      if (!isPlainObject(req.body)) {
        return res.status(400).json({ error: 'Request body must be a JSON object.' });
      }
      const profile = validateAndNormalizeProfile(req.body.profile);
      if (!profile) {
        return res
          .status(400)
          .json({ error: 'Valid household profile is required to generate a daily plan.' });
      }

      const aqiContext = await resolveAuthoritativeAqiContext(req.body.aqiContext);
      const focus = validatePlannerFocus(req.body.focus);
      const disconnectController = attachDisconnectAbort(res);

      const plan = await generateSmartDailyPlan({
        profile,
        aqiContext,
        focus,
        signal: disconnectController.signal,
      });

      if (res.writableEnded) return res;
      return res.json(plan);
    } catch (err) {
      if (res.writableEnded) return res;
      return sendGeminiError(res, err);
    }
  });

  app.post('/api/impact/calculate', impactRateLimiter, (req: Request, res: Response) => {
    if (!isPlainObject(req.body)) {
      return res.status(400).json({ error: 'Request body must be a JSON object.' });
    }
    const oneWayKm = parseBoundedNumber(
      req.body.oneWayKm,
      COMMUTE_LIMITS.MIN_KM,
      COMMUTE_LIMITS.MAX_KM
    );
    const daysPerWeek = parseBoundedNumber(
      req.body.daysPerWeek,
      COMMUTE_LIMITS.MIN_DAYS,
      COMMUTE_LIMITS.MAX_DAYS,
      { integer: true }
    );

    if (oneWayKm === null) {
      return res.status(400).json({
        error: `oneWayKm must be a number between ${COMMUTE_LIMITS.MIN_KM} and ${COMMUTE_LIMITS.MAX_KM}.`,
      });
    }
    if (daysPerWeek === null) {
      return res.status(400).json({
        error: `daysPerWeek must be a whole number between ${COMMUTE_LIMITS.MIN_DAYS} and ${COMMUTE_LIMITS.MAX_DAYS}.`,
      });
    }

    const rawMode = req.body.baselineMode;
    if (rawMode !== undefined && !isValidCommuteMode(rawMode)) {
      return res.status(400).json({ error: 'baselineMode must be a supported commute mode.' });
    }

    const result = calculateCommuteImpact({
      oneWayKm,
      daysPerWeek,
      baselineMode: rawMode,
    });
    return res.json(result);
  });

  app.post('/api/impact/reusables', impactRateLimiter, (req: Request, res: Response) => {
    if (!isPlainObject(req.body)) {
      return res.status(400).json({ error: 'Request body must be a JSON object.' });
    }
    const shoppingBagsPerWeek = parseBoundedNumber(req.body.shoppingBagsPerWeek ?? 4, 0, 100, {
      integer: true,
    });
    const beverageCupsPerWeek = parseBoundedNumber(req.body.beverageCupsPerWeek ?? 5, 0, 100, {
      integer: true,
    });
    const takeoutContainersPerWeek = parseBoundedNumber(
      req.body.takeoutContainersPerWeek ?? 3,
      0,
      100,
      { integer: true }
    );
    const waterBottlesPerWeek = parseBoundedNumber(req.body.waterBottlesPerWeek ?? 6, 0, 100, {
      integer: true,
    });

    if (
      shoppingBagsPerWeek === null ||
      beverageCupsPerWeek === null ||
      takeoutContainersPerWeek === null ||
      waterBottlesPerWeek === null
    ) {
      return res
        .status(400)
        .json({ error: 'Weekly item counts must be whole numbers between 0 and 100.' });
    }

    const result = calculateReusableImpact({
      shoppingBagsPerWeek,
      beverageCupsPerWeek,
      takeoutContainersPerWeek,
      waterBottlesPerWeek,
    });
    return res.json(result);
  });

  // Safe JSON error handler prevents Express from emitting HTML stack traces
  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    const e = err as { type?: string; status?: number; name?: string; message?: string };
    if (e?.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'Invalid JSON request payload.' });
    }
    if (e?.type === 'entity.too.large' || e?.status === 413) {
      return res.status(413).json({ error: 'Request payload exceeds 256 KB limit.' });
    }
    const safeMethod = sanitizePlainText(req.method, 12) || 'UNKNOWN';
    const safePath = sanitizePlainText(req.path, 120) || '/';
    const rawMsg =
      err instanceof Error
        ? err.message
        : typeof e?.message === 'string'
          ? e.message
          : 'Unexpected server error';
    const sanitizedMsg = sanitizePlainText(rawMsg, 240)
      .replace(/(token|key|secret|password|authorization)=[^&\s]+/gi, '$1=[REDACTED]')
      .replace(/AIza[0-9A-Za-z_-]{20,}/g, '[REDACTED_API_KEY]');
    console.error(
      `[server] Unexpected error on ${safeMethod} ${safePath} (${sanitizePlainText(e?.name, 40) || 'Error'}): ${sanitizedMsg}`
    );
    return res.status(500).json({ error: 'Internal server error.' });
  });

  return app;
}

async function startServer() {
  const app = createApp();
  const port = Number(process.env.PORT) || 3000;

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`AirWise AI server listening on http://0.0.0.0:${port}`);
  });
}

const isDirectExecution =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isDirectExecution) {
  startServer().catch((err) => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}
