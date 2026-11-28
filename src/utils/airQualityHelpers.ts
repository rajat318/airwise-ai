import type {
  AirQualityData,
  AssistantMessage,
  CommuteMode,
  HouseholdGroup,
  HouseholdProfile,
  PlannerCategory,
  PollutantReading,
  SmartDailyPlan,
} from '../types.ts';
import { classifyUsAqi } from './aqiCategories.ts';

export { classifyUsAqi };

export const VALID_HOUSEHOLD_GROUPS: ReadonlySet<HouseholdGroup> = new Set([
  'general',
  'children',
  'older_adults',
  'respiratory_sensitive',
  'outdoor_worker',
]);

export const VALID_COMMUTE_MODES: ReadonlySet<CommuteMode> = new Set([
  'private_car_petrol',
  'private_car_diesel',
  'private_car_ev',
  'bus',
  'metro',
  'bicycle',
  'walking',
]);

const VALID_PLANNER_CATEGORIES: ReadonlySet<PlannerCategory> = new Set([
  'college_commute',
  'office_commute',
  'shopping',
  'exercise',
  'household',
]);

export function clampNumber(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export const WHO_GUIDELINES: Record<
  PollutantReading['code'],
  { limit: number; label: string }
> = {
  pm2_5: { limit: 15, label: '15 µg/m³ (24h)' },
  pm10: { limit: 45, label: '45 µg/m³ (24h)' },
  no2: { limit: 25, label: '25 µg/m³ (24h)' },
  o3: { limit: 100, label: '100 µg/m³ (8h)' },
  so2: { limit: 40, label: '40 µg/m³ (24h)' },
  co: { limit: 4000, label: '4,000 µg/m³ (24h)' },
};

export function describeWhoRatio(
  code: string,
  value: number | null
): { text: string; isElevated: boolean } | null {
  if (value === null) return null;
  const spec = WHO_GUIDELINES[code as PollutantReading['code']];
  if (!spec) return null;
  const ratio = value / spec.limit;
  if (ratio <= 1) {
    return { text: 'Within WHO guideline', isElevated: false };
  }
  return {
    text: `${ratio >= 10 ? Math.round(ratio) : ratio.toFixed(1)}× WHO guideline`,
    isElevated: true,
  };
}

export const COMMUTE_LIMITS = {
  MIN_KM: 0,
  MAX_KM: 250,
  MIN_DAYS: 1,
  MAX_DAYS: 7,
  MIN_HOUSEHOLD_SIZE: 1,
  MAX_HOUSEHOLD_SIZE: 20,
} as const;

export function buildManualAirQualityData(params: {
  locationName: string;
  usAqi: number;
  pm25: number | null;
  pm10: number | null;
}): AirQualityData {
  const cleanAqi = clampNumber(Math.round(params.usAqi), 0, 500);
  const category = classifyUsAqi(cleanAqi);

  return {
    locationName: params.locationName.trim() || 'Manual Location',
    regionLabel: 'User-Entered Reading (Not Live Station Telemetry)',
    latitude: null,
    longitude: null,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Local',
    timestamp: new Date().toISOString(),
    source: 'Manual user input',
    dataType: 'manual',
    isManualEntry: true,
    usAqi: cleanAqi,
    europeanAqi: null,
    category,
    pollutants: [
      {
        code: 'pm2_5',
        label: 'PM2.5',
        value: params.pm25,
        unit: 'µg/m³',
        whoGuideline: WHO_GUIDELINES.pm2_5.label,
        description:
          'Fine inhalable particles (<2.5 µm) that penetrate deep into lungs and bloodstream.',
      },
      {
        code: 'pm10',
        label: 'PM10',
        value: params.pm10,
        unit: 'µg/m³',
        whoGuideline: WHO_GUIDELINES.pm10.label,
        description: 'Coarse dust, road resuspension, and smoke particles (<10 µm).',
      },
    ],
    hourlyTrend: [],
    weather: null,
  };
}

export function sanitizeStoredProfile(
  raw: unknown,
  fallback: HouseholdProfile
): HouseholdProfile {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return fallback;
  }
  const obj = raw as Record<string, unknown>;
  const householdGroup = VALID_HOUSEHOLD_GROUPS.has(obj.householdGroup as HouseholdGroup)
    ? (obj.householdGroup as HouseholdGroup)
    : fallback.householdGroup;
  const primaryCommute = VALID_COMMUTE_MODES.has(obj.primaryCommute as CommuteMode)
    ? (obj.primaryCommute as CommuteMode)
    : fallback.primaryCommute;
  const parsedSize =
    typeof obj.householdSize === 'number' ? obj.householdSize : Number(obj.householdSize);
  const parsedKm =
    typeof obj.dailyCommuteKm === 'number' ? obj.dailyCommuteKm : Number(obj.dailyCommuteKm);

  return {
    defaultCity:
      typeof obj.defaultCity === 'string' && obj.defaultCity.trim()
        ? obj.defaultCity.trim().slice(0, 80)
        : fallback.defaultCity,
    householdGroup,
    householdSize: Number.isFinite(parsedSize)
      ? clampNumber(
          Math.round(parsedSize),
          COMMUTE_LIMITS.MIN_HOUSEHOLD_SIZE,
          COMMUTE_LIMITS.MAX_HOUSEHOLD_SIZE
        )
      : fallback.householdSize,
    hasAsthmaOrSensitivity:
      typeof obj.hasAsthmaOrSensitivity === 'boolean'
        ? obj.hasAsthmaOrSensitivity
        : fallback.hasAsthmaOrSensitivity,
    primaryCommute,
    dailyCommuteKm: Number.isFinite(parsedKm)
      ? clampNumber(Math.round(parsedKm * 10) / 10, COMMUTE_LIMITS.MIN_KM, COMMUTE_LIMITS.MAX_KM)
      : fallback.dailyCommuteKm,
    notes: typeof obj.notes === 'string' ? obj.notes.slice(0, 300) : fallback.notes,
  };
}

export function sanitizeStoredMessages(raw: unknown): AssistantMessage[] {
  if (!Array.isArray(raw)) return [];
  const clean: AssistantMessage[] = [];
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const obj = item as Record<string, unknown>;
    if (typeof obj.content !== 'string' || !obj.content.trim()) continue;
    clean.push({
      id: typeof obj.id === 'string' && obj.id ? obj.id : `restored-${i}`,
      role: obj.role === 'assistant' ? 'assistant' : 'user',
      content: obj.content,
      timestamp: typeof obj.timestamp === 'string' ? obj.timestamp : '',
    });
  }
  return clean.slice(-30);
}

export function sanitizeStoredPlan(raw: unknown): SmartDailyPlan | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.headline !== 'string' || !obj.headline.trim() || !Array.isArray(obj.items)) {
    return null;
  }
  const items = obj.items
    .filter((entry): entry is Record<string, unknown> => Boolean(entry) && typeof entry === 'object' && !Array.isArray(entry))
    .filter(
      (entry) =>
        typeof entry.title === 'string' &&
        typeof entry.recommendation === 'string' &&
        typeof entry.timeWindow === 'string' &&
        typeof entry.rationale === 'string'
    )
    .map((entry) => ({
      timeWindow: String(entry.timeWindow),
      category: VALID_PLANNER_CATEGORIES.has(entry.category as PlannerCategory)
        ? (entry.category as PlannerCategory)
        : 'household',
      title: String(entry.title),
      recommendation: String(entry.recommendation),
      rationale: String(entry.rationale),
    }));

  return {
    headline: obj.headline,
    riskSummary: typeof obj.riskSummary === 'string' ? obj.riskSummary : '',
    items,
    generatedAt: typeof obj.generatedAt === 'string' ? obj.generatedAt : '',
    locationUsed: typeof obj.locationUsed === 'string' ? obj.locationUsed : '',
    aqiUsed: typeof obj.aqiUsed === 'number' && Number.isFinite(obj.aqiUsed) ? obj.aqiUsed : null,
  };
}

export interface SsePayload {
  text?: string;
  reply?: string;
  timestamp?: string;
  error?: string;
}

export interface ParsedSseEvent {
  event: string;
  payload: SsePayload;
}

export function parseSseFrames(
  buffer: string,
  flush = false
): { events: ParsedSseEvent[]; rest: string } {
  const blocks = buffer.split(/\r?\n\r?\n/);
  const rest = flush ? '' : (blocks.pop() ?? '');
  const events: ParsedSseEvent[] = [];

  for (const rawEvent of blocks) {
    if (!rawEvent.trim()) continue;
    const lines = rawEvent.split(/\r?\n/);
    let eventType = 'message';
    const dataLines: string[] = [];

    for (const line of lines) {
      if (line.startsWith('event:')) {
        eventType = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trimStart());
      }
    }

    if (dataLines.length === 0) continue;
    const dataStr = dataLines.join('\n').trim();
    if (!dataStr) continue;

    let payload: unknown;
    try {
      payload = JSON.parse(dataStr);
    } catch {
      throw new Error('Received malformed streaming response from AirWise AI.');
    }

    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      throw new Error('Received invalid streaming event format from AirWise AI.');
    }

    events.push({
      event: eventType,
      payload: payload as SsePayload,
    });
  }

  return { events, rest };
}

export function formatReadableTimestamp(isoOrLocal: string): string {
  const parsed = new Date(isoOrLocal);
  if (Number.isNaN(parsed.getTime())) {
    return isoOrLocal;
  }
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(parsed);
}

export function formatHourLabel(isoOrLocal: string): string {
  if (isoOrLocal.includes('T')) {
    return isoOrLocal.slice(11, 16);
  }
  return isoOrLocal;
}
