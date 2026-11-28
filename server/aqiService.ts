import type {
  AirQualityData,
  AqiCategoryInfo,
  CitySearchResult,
  HourlyAqiPoint,
  OutdoorWeatherContext,
  PollutantReading,
} from '../src/types.ts';
import { clampNumber, WHO_GUIDELINES } from '../src/utils/airQualityHelpers.ts';
import { classifyUsAqi } from '../src/utils/aqiCategories.ts';

const GEOCODING_ENDPOINT = 'https://geocoding-api.open-meteo.com/v1/search';
const OPEN_METEO_AQI_ENDPOINT = 'https://air-quality-api.open-meteo.com/v1/air-quality';
const OPEN_METEO_WEATHER_ENDPOINT = 'https://api.open-meteo.com/v1/forecast';

const SEARCH_CACHE_TTL_MS = 30 * 60_000;
const AQI_CACHE_TTL_MS = 10 * 60_000;
const MAX_CACHE_ENTRIES = 200;

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const searchCache = new Map<string, CacheEntry<CitySearchResult[]>>();
const aqiCache = new Map<string, CacheEntry<AirQualityData>>();
const inflightAqi = new Map<string, Promise<AirQualityData>>();

export function clearAqiCache(): void {
  searchCache.clear();
  aqiCache.clear();
  inflightAqi.clear();
}

function getCached<T>(cache: Map<string, CacheEntry<T>>, key: string): T | null {
  const entry = cache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    cache.delete(key);
    return null;
  }
  return entry.value;
}

function setCached<T>(cache: Map<string, CacheEntry<T>>, key: string, value: T, ttlMs: number): void {
  if (cache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey !== undefined) {
      cache.delete(oldestKey);
    }
  }
  cache.set(key, { value, expiresAt: Date.now() + ttlMs });
}

function isPlainRecord(raw: unknown): raw is Record<string, unknown> {
  return Boolean(raw) && typeof raw === 'object' && !Array.isArray(raw);
}

async function parseJsonObject(
  response: Response,
  serviceName: string
): Promise<Record<string, unknown>> {
  let parsed: unknown;
  try {
    parsed = await response.json();
  } catch {
    throw new Error(`${serviceName} returned an unreadable non-JSON response.`);
  }
  if (!isPlainRecord(parsed)) {
    throw new Error(`${serviceName} returned an unexpected non-object JSON payload.`);
  }
  return parsed;
}

export function getAqiCategory(aqi: number | null): AqiCategoryInfo {
  return classifyUsAqi(aqi);
}

const ISO_TIMESTAMP_PATTERN =
  /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,6})?)?(?:Z|[+-]\d{2}:?\d{2})?$/;
const TIMEZONE_CHARS_PATTERN = /^[A-Za-z0-9_/+:-]{1,64}$/;

export function validateTimezone(raw: unknown, fallback = 'auto'): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (!trimmed || !TIMEZONE_CHARS_PATTERN.test(trimmed)) return fallback;
  if (trimmed === 'auto' || trimmed === 'UTC' || trimmed === 'GMT') return trimmed;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: trimmed });
    return trimmed;
  } catch {
    return fallback;
  }
}

export function validateUpstreamTimestamp(
  raw: unknown,
  fallbackIso: string = new Date().toISOString()
): string {
  if (typeof raw !== 'string') return fallbackIso;
  const trimmed = raw.trim().slice(0, 48);
  if (!ISO_TIMESTAMP_PATTERN.test(trimmed)) return fallbackIso;
  const parsedMs = Date.parse(trimmed);
  if (!Number.isFinite(parsedMs)) return fallbackIso;
  // Reject wildly implausible timestamps (before 2020 or >36h in future beyond tz offset variance)
  const minMs = Date.UTC(2020, 0, 1);
  const maxMs = Date.now() + 36 * 3_600_000;
  if (parsedMs < minMs || parsedMs > maxMs) return fallbackIso;
  return trimmed;
}

export function sanitizeLocationQuery(input: unknown): string {
  if (typeof input !== 'string') {
    return '';
  }
  return input.trim().replace(/[^\p{L}\p{N}\s,.-]/gu, '').slice(0, 100);
}

export function validateCoordinates(
  latRaw: unknown,
  lonRaw: unknown
): { lat: number; lon: number } | null {
  if (
    latRaw === '' ||
    lonRaw === '' ||
    latRaw === null ||
    lonRaw === null ||
    typeof latRaw === 'boolean' ||
    typeof lonRaw === 'boolean'
  ) {
    return null;
  }
  const lat = typeof latRaw === 'number' ? latRaw : Number(latRaw);
  const lon = typeof lonRaw === 'number' ? lonRaw : Number(lonRaw);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    return null;
  }
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) {
    return null;
  }
  return { lat, lon };
}

export async function searchCities(query: string): Promise<CitySearchResult[]> {
  const cleanQuery = sanitizeLocationQuery(query);
  if (cleanQuery.length < 2) {
    throw new Error('Please enter at least 2 characters for a city name.');
  }

  const cacheKey = cleanQuery.toLowerCase();
  const cached = getCached(searchCache, cacheKey);
  if (cached) {
    return cached;
  }

  const url = new URL(GEOCODING_ENDPOINT);
  url.searchParams.set('name', cleanQuery);
  url.searchParams.set('count', '6');
  url.searchParams.set('language', 'en');
  url.searchParams.set('format', 'json');

  const response = await fetch(url.toString(), {
    signal: AbortSignal.timeout(8000),
    headers: { Accept: 'application/json' },
  });

  if (!response.ok) {
    throw new Error(`Location lookup service returned HTTP ${response.status}.`);
  }

  const data = await parseJsonObject(response, 'Location lookup service');
  const rawResults = Array.isArray(data.results) ? data.results : [];
  const results: CitySearchResult[] = [];
  for (let idx = 0; idx < rawResults.length; idx++) {
    const item = rawResults[idx];
    if (!isPlainRecord(item)) continue;
    const name = typeof item.name === 'string' ? item.name.trim().slice(0, 100) : '';
    const lat = item.latitude;
    const lon = item.longitude;
    if (
      !name ||
      typeof lat !== 'number' ||
      !Number.isFinite(lat) ||
      lat < -90 ||
      lat > 90 ||
      typeof lon !== 'number' ||
      !Number.isFinite(lon) ||
      lon < -180 ||
      lon > 180
    ) {
      continue;
    }
    results.push({
      id: typeof item.id === 'number' && Number.isFinite(item.id) ? item.id : idx + 1,
      name,
      admin1:
        typeof item.admin1 === 'string' && item.admin1.trim()
          ? item.admin1.trim().slice(0, 80)
          : undefined,
      country:
        typeof item.country === 'string' && item.country.trim()
          ? item.country.trim().slice(0, 80)
          : undefined,
      latitude: lat,
      longitude: lon,
      timezone:
        typeof item.timezone === 'string' ? validateTimezone(item.timezone, 'auto') : undefined,
    });
  }

  if (results.length > 0) {
    setCached(searchCache, cacheKey, results, SEARCH_CACHE_TTL_MS);
  }
  return results;
}

function buildPollutantsList(current: Record<string, unknown>): PollutantReading[] {
  const roundVal = (v: unknown): number | null =>
    typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v * 10) / 10 : null;

  return [
    {
      code: 'pm2_5',
      label: 'PM2.5',
      value: roundVal(current.pm2_5),
      unit: 'µg/m³',
      whoGuideline: WHO_GUIDELINES.pm2_5.label,
      description:
        'Fine inhalable particles (<2.5 µm) that penetrate deep into lungs and bloodstream.',
    },
    {
      code: 'pm10',
      label: 'PM10',
      value: roundVal(current.pm10),
      unit: 'µg/m³',
      whoGuideline: WHO_GUIDELINES.pm10.label,
      description: 'Coarse dust, road resuspension, and smoke particles (<10 µm).',
    },
    {
      code: 'no2',
      label: 'NO₂',
      value: roundVal(current.nitrogen_dioxide),
      unit: 'µg/m³',
      whoGuideline: WHO_GUIDELINES.no2.label,
      description: 'Nitrogen dioxide from vehicle exhaust and combustion heating.',
    },
    {
      code: 'o3',
      label: 'O₃',
      value: roundVal(current.ozone),
      unit: 'µg/m³',
      whoGuideline: WHO_GUIDELINES.o3.label,
      description: 'Ground-level ozone formed by sunlight reacting with urban emissions.',
    },
    {
      code: 'so2',
      label: 'SO₂',
      value: roundVal(current.sulphur_dioxide),
      unit: 'µg/m³',
      whoGuideline: WHO_GUIDELINES.so2.label,
      description: 'Sulfur dioxide from coal/diesel combustion and industrial boilers.',
    },
    {
      code: 'co',
      label: 'CO',
      value: roundVal(current.carbon_monoxide),
      unit: 'µg/m³',
      whoGuideline: WHO_GUIDELINES.co.label,
      description: 'Carbon monoxide from incomplete fuel burning and traffic congestion.',
    },
  ];
}

async function fetchOutdoorWeather(
  lat: number,
  lon: number,
  timezone: string
): Promise<OutdoorWeatherContext | null> {
  try {
    const weatherUrl = new URL(OPEN_METEO_WEATHER_ENDPOINT);
    weatherUrl.searchParams.set('latitude', String(lat));
    weatherUrl.searchParams.set('longitude', String(lon));
    weatherUrl.searchParams.set('current', 'temperature_2m,relative_humidity_2m,wind_speed_10m');
    weatherUrl.searchParams.set('timezone', timezone);

    const res = await fetch(weatherUrl.toString(), {
      signal: AbortSignal.timeout(5000),
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;

    const json = await parseJsonObject(res, 'Open-Meteo Weather');
    if (!isPlainRecord(json.current)) return null;
    const current = json.current;

    return {
      temperatureC:
        typeof current.temperature_2m === 'number' && Number.isFinite(current.temperature_2m)
          ? Math.round(current.temperature_2m * 10) / 10
          : null,
      humidityPct:
        typeof current.relative_humidity_2m === 'number' &&
        Number.isFinite(current.relative_humidity_2m)
          ? clampNumber(Math.round(current.relative_humidity_2m), 0, 100)
          : null,
      windSpeedKmh:
        typeof current.wind_speed_10m === 'number' && Number.isFinite(current.wind_speed_10m)
          ? Math.max(0, Math.round(current.wind_speed_10m * 10) / 10)
          : null,
      source: 'Open-Meteo Weather',
    };
  } catch {
    return null;
  }
}

export async function fetchLiveAirQuality(params: {
  city?: string;
  lat?: number;
  lon?: number;
  label?: string;
  bypassCache?: boolean;
}): Promise<AirQualityData> {
  const hasCoords = params.lat !== undefined && params.lon !== undefined;
  const validCoords = hasCoords ? validateCoordinates(params.lat, params.lon) : null;
  let cacheKey = '';

  if (hasCoords) {
    if (!validCoords) {
      throw new Error('Coordinates must be between -90..90 latitude and -180..180 longitude.');
    }
    const cleanLabel = params.label ? sanitizeLocationQuery(params.label) : '';
    cacheKey = `geo:${validCoords.lat.toFixed(2)},${validCoords.lon.toFixed(2)}:${cleanLabel.toLowerCase()}`;
  } else {
    const cleanCity = sanitizeLocationQuery(params.city);
    if (!cleanCity) {
      throw new Error('Provide either a city name or valid latitude/longitude coordinates.');
    }
    cacheKey = `city:${cleanCity.toLowerCase()}`;
  }

  if (!params.bypassCache) {
    const cached = getCached(aqiCache, cacheKey);
    if (cached) {
      return cached;
    }
    const existingFlight = inflightAqi.get(cacheKey);
    if (existingFlight) {
      return existingFlight;
    }
  }

  const work = (async (): Promise<AirQualityData> => {
    let targetLat: number;
    let targetLon: number;
    let locationName = params.label ? sanitizeLocationQuery(params.label) : '';
    let regionLabel = '';
    let timezone = 'auto';

    if (!validCoords) {
      const cleanCity = sanitizeLocationQuery(params.city);
      const matches = await searchCities(cleanCity);
      if (matches.length === 0) {
        throw new Error(
          `No matching location found for "${cleanCity}". Try another city or enter coordinates.`
        );
      }
      const best = matches[0];
      targetLat = best.latitude;
      targetLon = best.longitude;
      locationName = best.name;
      regionLabel = [best.admin1, best.country].filter(Boolean).join(', ');
      timezone = best.timezone ?? 'auto';
    } else {
      targetLat = validCoords.lat;
      targetLon = validCoords.lon;
      if (!locationName) {
        locationName = `${targetLat.toFixed(2)}, ${targetLon.toFixed(2)}`;
      }
      regionLabel = 'GPS / Coordinate Telemetry';
    }

    const waqiToken = process.env.WAQI_API_TOKEN?.trim();
    const fetchOptionalWaqi = async (): Promise<{
      aqi: number;
      stationName: string;
      timeIso: string;
    } | null> => {
      if (!waqiToken) return null;
      try {
        const waqiUrl = `https://api.waqi.info/feed/geo:${targetLat.toFixed(4)};${targetLon.toFixed(4)}/?token=${encodeURIComponent(waqiToken)}`;
        const waqiRes = await fetch(waqiUrl, { signal: AbortSignal.timeout(5000) });
        if (waqiRes.ok) {
          const waqiJson = await parseJsonObject(waqiRes, 'WAQI');
          const waqiData = isPlainRecord(waqiJson.data) ? waqiJson.data : null;
          const waqiCity = waqiData && isPlainRecord(waqiData.city) ? waqiData.city : null;
          const waqiTime = waqiData && isPlainRecord(waqiData.time) ? waqiData.time : null;
          if (
            waqiJson.status === 'ok' &&
            waqiData &&
            typeof waqiData.aqi === 'number' &&
            Number.isFinite(waqiData.aqi) &&
            waqiData.aqi >= 0 &&
            waqiData.aqi <= 500
          ) {
            return {
              aqi: Math.round(waqiData.aqi),
              stationName: sanitizeLocationQuery(waqiCity?.name) || locationName,
              timeIso: validateUpstreamTimestamp(waqiTime?.iso),
            };
          }
        }
      } catch {
        // Never log raw URL or error details that could include WAQI_API_TOKEN
        console.warn('WAQI enrichment unavailable, using Open-Meteo/CAMS telemetry.');
      }
      return null;
    };

    const aqiUrl = new URL(OPEN_METEO_AQI_ENDPOINT);
    aqiUrl.searchParams.set('latitude', String(targetLat));
    aqiUrl.searchParams.set('longitude', String(targetLon));
    aqiUrl.searchParams.set(
      'current',
      'us_aqi,european_aqi,pm10,pm2_5,carbon_monoxide,nitrogen_dioxide,sulphur_dioxide,ozone'
    );
    aqiUrl.searchParams.set('hourly', 'us_aqi,pm2_5,pm10');
    aqiUrl.searchParams.set('past_days', '1');
    aqiUrl.searchParams.set('forecast_days', '1');
    aqiUrl.searchParams.set('timezone', timezone);

    const [response, weather, waqiReading] = await Promise.all([
      fetch(aqiUrl.toString(), {
        signal: AbortSignal.timeout(8000),
        headers: { Accept: 'application/json' },
      }),
      fetchOutdoorWeather(targetLat, targetLon, timezone),
      fetchOptionalWaqi(),
    ]);

    if (!response.ok) {
      throw new Error(`Air quality telemetry service returned HTTP ${response.status}.`);
    }

    const payload = await parseJsonObject(response, 'Air quality telemetry service');

    if (!isPlainRecord(payload.current)) {
      throw new Error('Upstream air quality provider returned no current measurements.');
    }
    const current = payload.current;

    const openMeteoUsAqi =
      typeof current.us_aqi === 'number' && Number.isFinite(current.us_aqi)
        ? clampNumber(Math.round(current.us_aqi), 0, 500)
        : null;
    const europeanAqi =
      typeof current.european_aqi === 'number' && Number.isFinite(current.european_aqi)
        ? clampNumber(Math.round(current.european_aqi), 0, 500)
        : null;

    const effectiveUsAqi = waqiReading ? waqiReading.aqi : openMeteoUsAqi;
    const validatedOpenMeteoCurrentTime = validateUpstreamTimestamp(current.time);
    const currentIso = waqiReading?.timeIso ?? validatedOpenMeteoCurrentTime;
    const validatedTimezone = validateTimezone(payload.timezone, validateTimezone(timezone, 'UTC'));

    const hourlyObj = isPlainRecord(payload.hourly) ? payload.hourly : null;
    const hourlyTimes = Array.isArray(hourlyObj?.time) ? hourlyObj.time : [];
    const hourlyUsAqi = Array.isArray(hourlyObj?.us_aqi) ? hourlyObj.us_aqi : [];
    const hourlyPm25 = Array.isArray(hourlyObj?.pm2_5) ? hourlyObj.pm2_5 : [];
    const hourlyPm10 = Array.isArray(hourlyObj?.pm10) ? hourlyObj.pm10 : [];

    const currentTimePrefix =
      typeof current.time === 'string' && ISO_TIMESTAMP_PATTERN.test(current.time.trim())
        ? current.time.trim().slice(0, 13)
        : '';
    let endIndex = currentTimePrefix
      ? hourlyTimes.findIndex((t) => typeof t === 'string' && t.startsWith(currentTimePrefix))
      : -1;
    if (endIndex < 0) {
      endIndex = Math.min(23, hourlyTimes.length - 1);
    }
    const startIndex = Math.max(0, endIndex - 23);

    const hourlyTrend: HourlyAqiPoint[] = [];
    for (let i = startIndex; i <= endIndex && i < hourlyTimes.length; i++) {
      const timeStr = hourlyTimes[i];
      if (typeof timeStr !== 'string' || !ISO_TIMESTAMP_PATTERN.test(timeStr.trim())) continue;
      const uAqi = hourlyUsAqi[i];
      const uPm25 = hourlyPm25[i];
      const uPm10 = hourlyPm10[i];
      hourlyTrend.push({
        time: timeStr.trim().slice(0, 32),
        usAqi:
          typeof uAqi === 'number' && Number.isFinite(uAqi)
            ? clampNumber(Math.round(uAqi), 0, 500)
            : null,
        pm25:
          typeof uPm25 === 'number' && Number.isFinite(uPm25) && uPm25 >= 0
            ? Math.round(uPm25 * 10) / 10
            : null,
        pm10:
          typeof uPm10 === 'number' && Number.isFinite(uPm10) && uPm10 >= 0
            ? Math.round(uPm10 * 10) / 10
            : null,
      });
    }

    const sourceLabel = waqiReading
      ? `WAQI Ground Station (${waqiReading.stationName}) + Open-Meteo CAMS (Modeled)`
      : 'Open-Meteo / Copernicus CAMS (Modeled)';

    const result: AirQualityData = {
      locationName,
      regionLabel,
      latitude: targetLat,
      longitude: targetLon,
      timezone: validatedTimezone,
      timestamp: currentIso,
      source: sourceLabel,
      dataType: waqiReading ? 'station_hybrid' : 'modeled',
      isManualEntry: false,
      usAqi: effectiveUsAqi,
      europeanAqi,
      category: classifyUsAqi(effectiveUsAqi),
      pollutants: buildPollutantsList(current),
      hourlyTrend,
      weather,
    };

    setCached(aqiCache, cacheKey, result, AQI_CACHE_TTL_MS);
    return result;
  })();

  inflightAqi.set(cacheKey, work);
  try {
    return await work;
  } finally {
    inflightAqi.delete(cacheKey);
  }
}
