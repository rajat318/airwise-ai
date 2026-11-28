import type { NextFunction, Request, Response } from 'express';
import type {
  AirQualityData,
  AssistantMessage,
  CommuteMode,
  HouseholdGroup,
  HouseholdProfile,
  PlannerFocusOptions,
} from '../src/types.ts';
import { COMMUTE_LIMITS } from '../src/utils/airQualityHelpers.ts';
import { classifyUsAqi } from '../src/utils/aqiCategories.ts';
import { validateTimezone, validateUpstreamTimestamp } from './aqiService.ts';

const VALID_HOUSEHOLD_GROUPS: ReadonlySet<HouseholdGroup> = new Set([
  'general',
  'children',
  'older_adults',
  'respiratory_sensitive',
  'outdoor_worker',
]);

const VALID_COMMUTE_MODES: ReadonlySet<CommuteMode> = new Set([
  'private_car_petrol',
  'private_car_diesel',
  'private_car_ev',
  'bus',
  'metro',
  'bicycle',
  'walking',
]);

const VALID_POLLUTANT_CODES = new Set(['pm2_5', 'pm10', 'no2', 'o3', 'so2', 'co']);

export function isPlainObject(raw: unknown): raw is Record<string, unknown> {
  return Boolean(raw) && typeof raw === 'object' && !Array.isArray(raw);
}

export function isValidCommuteMode(mode: unknown): mode is CommuteMode {
  return typeof mode === 'string' && VALID_COMMUTE_MODES.has(mode as CommuteMode);
}

export function parseBoundedNumber(
  raw: unknown,
  min: number,
  max: number,
  options: { integer?: boolean } = {}
): number | null {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) {
    return null;
  }
  if (options.integer && !Number.isInteger(raw)) {
    return null;
  }
  if (raw < min || raw > max) {
    return null;
  }
  return raw;
}

export function sanitizePlainText(input: unknown, maxLen: number): string {
  if (typeof input !== 'string') return '';
  return input.replace(/[\u0000-\u001F\u007F]/g, ' ').trim().slice(0, maxLen);
}

/**
 * Sanitizes free-form household notes for safe prompt inclusion:
 * strips control characters, collapses excessive whitespace, and neutralizes
 * XML-like delimiter tags so user notes cannot break out of their data wrapper.
 */
export function sanitizeHouseholdNotes(input: unknown, maxLen = 300): string {
  const base = sanitizePlainText(input, maxLen * 2);
  if (!base) return '';
  return base
    .replace(/[<>]/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .slice(0, maxLen);
}

export function validateAndNormalizeProfile(raw: unknown): HouseholdProfile | null {
  if (!isPlainObject(raw)) {
    return null;
  }
  const obj = raw;

  const householdGroup = VALID_HOUSEHOLD_GROUPS.has(obj.householdGroup as HouseholdGroup)
    ? (obj.householdGroup as HouseholdGroup)
    : 'general';

  const primaryCommute = VALID_COMMUTE_MODES.has(obj.primaryCommute as CommuteMode)
    ? (obj.primaryCommute as CommuteMode)
    : 'private_car_petrol';

  const rawSize = Number(obj.householdSize);
  const householdSize = Number.isFinite(rawSize)
    ? Math.max(
        COMMUTE_LIMITS.MIN_HOUSEHOLD_SIZE,
        Math.min(COMMUTE_LIMITS.MAX_HOUSEHOLD_SIZE, Math.round(rawSize))
      )
    : 2;

  const rawDist = Number(obj.dailyCommuteKm);
  const dailyCommuteKm = Number.isFinite(rawDist)
    ? Math.max(
        COMMUTE_LIMITS.MIN_KM,
        Math.min(COMMUTE_LIMITS.MAX_KM, Math.round(rawDist * 10) / 10)
      )
    : 8;

  return {
    defaultCity: sanitizePlainText(obj.defaultCity, 80) || 'New Delhi',
    householdGroup,
    householdSize,
    hasAsthmaOrSensitivity: Boolean(obj.hasAsthmaOrSensitivity),
    primaryCommute,
    dailyCommuteKm,
    notes: sanitizeHouseholdNotes(obj.notes, 300),
  };
}

export function validateAndNormalizeHistory(raw: unknown): AssistantMessage[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(-10)
    .filter((item): item is Record<string, unknown> => isPlainObject(item))
    .map((item, idx) => ({
      id: sanitizePlainText(item.id, 40) || `msg-${idx}`,
      role: (item.role === 'assistant' ? 'assistant' : 'user') as 'user' | 'assistant',
      content: sanitizePlainText(item.content, 1500),
      timestamp: sanitizePlainText(item.timestamp, 40),
    }))
    .filter((m) => m.content.length > 0);
}

export function validateAndNormalizeAqiContext(raw: unknown): AirQualityData | null {
  if (!isPlainObject(raw)) {
    return null;
  }
  const obj = raw;
  const locationName = sanitizePlainText(obj.locationName, 100);
  if (!locationName) return null;

  const isManualEntry = Boolean(obj.isManualEntry);

  const usAqi =
    typeof obj.usAqi === 'number' && Number.isFinite(obj.usAqi)
      ? Math.max(0, Math.min(500, Math.round(obj.usAqi)))
      : null;

  const europeanAqi =
    !isManualEntry && typeof obj.europeanAqi === 'number' && Number.isFinite(obj.europeanAqi)
      ? Math.max(0, Math.min(500, Math.round(obj.europeanAqi)))
      : null;

  const pollutants = Array.isArray(obj.pollutants)
    ? obj.pollutants
        .slice(0, 8)
        .filter((p): p is Record<string, unknown> => isPlainObject(p))
        .map((p) => {
          const rawCode = sanitizePlainText(p.code, 16);
          const code = (
            VALID_POLLUTANT_CODES.has(rawCode) ? rawCode : 'pm2_5'
          ) as AirQualityData['pollutants'][number]['code'];
          const value =
            typeof p.value === 'number' && Number.isFinite(p.value)
              ? Math.max(0, Math.min(100_000, Math.round(p.value * 10) / 10))
              : null;
          return {
            code,
            label: sanitizePlainText(p.label, 20) || 'Pollutant',
            value,
            unit: sanitizePlainText(p.unit, 16) || 'µg/m³',
            whoGuideline: sanitizePlainText(p.whoGuideline, 32),
            description: sanitizePlainText(p.description, 160),
          };
        })
    : [];

  const weatherRaw = !isManualEntry && isPlainObject(obj.weather) ? obj.weather : null;

  const latitude =
    !isManualEntry &&
    typeof obj.latitude === 'number' &&
    Number.isFinite(obj.latitude) &&
    obj.latitude >= -90 &&
    obj.latitude <= 90
      ? obj.latitude
      : null;

  const longitude =
    !isManualEntry &&
    typeof obj.longitude === 'number' &&
    Number.isFinite(obj.longitude) &&
    obj.longitude >= -180 &&
    obj.longitude <= 180
      ? obj.longitude
      : null;

  return {
    locationName,
    regionLabel: isManualEntry
      ? 'User-Entered Reading (Not Live Station Telemetry)'
      : sanitizePlainText(obj.regionLabel, 100),
    latitude,
    longitude,
    timezone: validateTimezone(obj.timezone, 'auto'),
    timestamp: validateUpstreamTimestamp(obj.timestamp),
    source: isManualEntry
      ? 'Manual user input'
      : sanitizePlainText(obj.source, 100) || 'Unknown source',
    dataType: isManualEntry
      ? 'manual'
      : obj.dataType === 'station_hybrid'
        ? 'station_hybrid'
        : 'modeled',
    isManualEntry,
    usAqi,
    europeanAqi,
    category: classifyUsAqi(usAqi),
    pollutants,
    hourlyTrend: [],
    weather: weatherRaw
      ? {
          temperatureC:
            typeof weatherRaw.temperatureC === 'number' && Number.isFinite(weatherRaw.temperatureC)
              ? Math.max(-70, Math.min(70, Math.round(weatherRaw.temperatureC * 10) / 10))
              : null,
          humidityPct:
            typeof weatherRaw.humidityPct === 'number' && Number.isFinite(weatherRaw.humidityPct)
              ? Math.max(0, Math.min(100, Math.round(weatherRaw.humidityPct)))
              : null,
          windSpeedKmh:
            typeof weatherRaw.windSpeedKmh === 'number' && Number.isFinite(weatherRaw.windSpeedKmh)
              ? Math.max(0, Math.min(400, Math.round(weatherRaw.windSpeedKmh * 10) / 10))
              : null,
          source: sanitizePlainText(weatherRaw.source, 80) || 'Open-Meteo Weather',
        }
      : null,
  };
}

export function validatePlannerFocus(raw: unknown): PlannerFocusOptions {
  if (!isPlainObject(raw)) {
    return {
      commuteContext: 'both',
      includeShopping: true,
      includeExercise: true,
      includeHousehold: true,
    };
  }
  const obj = raw;
  const validContexts = new Set(['both', 'office', 'college', 'remote']);
  return {
    commuteContext: validContexts.has(String(obj.commuteContext))
      ? (obj.commuteContext as PlannerFocusOptions['commuteContext'])
      : 'both',
    includeShopping: obj.includeShopping !== false,
    includeExercise: obj.includeExercise !== false,
    includeHousehold: obj.includeHousehold !== false,
  };
}

/**
 * Pluggable store interface for rate limiting.
 * Default implementation uses a bounded in-memory sliding window suitable for single-instance
 * deployments; multi-instance Cloud Run / Kubernetes deployments can inject a shared Redis
 * or Memorystore adapter implementing this contract.
 */
export interface RateLimitStore {
  hit(
    key: string,
    windowMs: number,
    maxRequests: number
  ): { allowed: boolean; retryAfterSeconds: number; remaining: number };
}

class InMemoryRateLimitStore implements RateLimitStore {
  private readonly hits = new Map<string, number[]>();

  hit(key: string, windowMs: number, maxRequests: number) {
    const now = Date.now();
    const cutoff = now - windowMs;
    const timestamps = (this.hits.get(key) ?? []).filter((ts) => ts > cutoff);

    if (timestamps.length >= maxRequests) {
      const oldestInWindow = timestamps[0] ?? now;
      const retryAfterSeconds = Math.max(1, Math.ceil((oldestInWindow + windowMs - now) / 1000));
      return { allowed: false, retryAfterSeconds, remaining: 0 };
    }

    timestamps.push(now);
    this.hits.set(key, timestamps);

    // Opportunistic cleanup so memory stays bounded
    if (this.hits.size > 500) {
      for (const [ip, list] of this.hits.entries()) {
        if (list.every((ts) => ts <= cutoff)) {
          this.hits.delete(ip);
        }
      }
    }

    return {
      allowed: true,
      retryAfterSeconds: Math.ceil(windowMs / 1000),
      remaining: Math.max(0, maxRequests - timestamps.length),
    };
  }
}

export function createRateLimiter(options: {
  windowMs: number;
  maxRequests: number;
  errorMessage?: string;
  store?: RateLimitStore;
}) {
  const store = options.store ?? new InMemoryRateLimitStore();
  const errorMessage =
    options.errorMessage ??
    'Too many requests in a short window. Please wait a few seconds and try again.';

  return function rateLimitMiddleware(req: Request, res: Response, next: NextFunction) {
    const key = req.ip || req.socket.remoteAddress || 'unknown';
    const result = store.hit(key, options.windowMs, options.maxRequests);

    res.setHeader('X-RateLimit-Limit', String(options.maxRequests));
    res.setHeader('X-RateLimit-Remaining', String(result.remaining));

    if (!result.allowed) {
      res.setHeader('Retry-After', String(result.retryAfterSeconds));
      return res.status(429).json({ error: errorMessage });
    }

    return next();
  };
}
