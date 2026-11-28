import type { AirQualityData, PollutantReading } from '../types.ts';
import { classifyUsAqi } from './aqiCategories.ts';

export { classifyUsAqi };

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
  const cleanAqi = Math.max(0, Math.min(500, Math.round(params.usAqi)));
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
