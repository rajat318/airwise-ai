export type AqiLevelKey =
  | 'good'
  | 'moderate'
  | 'sensitive'
  | 'unhealthy'
  | 'very_unhealthy'
  | 'hazardous';

export interface AqiCategoryInfo {
  key: AqiLevelKey;
  label: string;
  rangeLabel: string;
  precaution: string;
  outdoorAdvice: string;
  maskAdvice: string;
  ventilationAdvice: string;
  textClass: string;
  surfaceClass: string;
  borderClass: string;
  indicatorHex: string;
}

export interface PollutantReading {
  code: 'pm2_5' | 'pm10' | 'no2' | 'o3' | 'so2' | 'co';
  label: string;
  value: number | null;
  unit: string;
  whoGuideline: string;
  description: string;
}

export interface HourlyAqiPoint {
  time: string;
  usAqi: number | null;
  pm25: number | null;
  pm10: number | null;
}

export interface OutdoorWeatherContext {
  temperatureC: number | null;
  humidityPct: number | null;
  windSpeedKmh: number | null;
  source: string;
}

export interface AirQualityData {
  locationName: string;
  regionLabel: string;
  latitude: number | null;
  longitude: number | null;
  timezone: string;
  timestamp: string;
  source: string;
  dataType?: 'modeled' | 'station_hybrid' | 'manual';
  isManualEntry: boolean;
  usAqi: number | null;
  europeanAqi: number | null;
  category: AqiCategoryInfo;
  pollutants: PollutantReading[];
  hourlyTrend: HourlyAqiPoint[];
  weather?: OutdoorWeatherContext | null;
}

export interface CitySearchResult {
  id: number;
  name: string;
  admin1?: string;
  country?: string;
  latitude: number;
  longitude: number;
  timezone?: string;
}

export type HouseholdGroup =
  | 'general'
  | 'children'
  | 'older_adults'
  | 'respiratory_sensitive'
  | 'outdoor_worker';

export type CommuteMode =
  | 'private_car_petrol'
  | 'private_car_diesel'
  | 'private_car_ev'
  | 'bus'
  | 'metro'
  | 'bicycle'
  | 'walking';

export interface HouseholdProfile {
  defaultCity: string;
  householdGroup: HouseholdGroup;
  householdSize: number;
  hasAsthmaOrSensitivity: boolean;
  primaryCommute: CommuteMode;
  dailyCommuteKm: number;
  notes: string;
}

export interface AssistantMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
}

export type PlannerCategory =
  | 'college_commute'
  | 'office_commute'
  | 'shopping'
  | 'exercise'
  | 'household';

export interface PlannerFocusOptions {
  commuteContext: 'both' | 'office' | 'college' | 'remote';
  includeShopping: boolean;
  includeExercise: boolean;
  includeHousehold: boolean;
}

export interface DailyPlanItem {
  timeWindow: string;
  category: PlannerCategory;
  title: string;
  recommendation: string;
  rationale: string;
}

export interface SmartDailyPlan {
  headline: string;
  riskSummary: string;
  items: DailyPlanItem[];
  generatedAt: string;
  locationUsed: string;
  aqiUsed: number | null;
}

export interface ModeImpactResult {
  mode: CommuteMode;
  label: string;
  annualCo2Kg: number;
  weeklyCo2Kg: number;
  annualPm25Mg: number;
  /** Annual CO₂e savings relative to the selected baselineMode (kg/yr). */
  co2SavedVsBaselineKg: number;
  /** Annual PM2.5 savings relative to the selected baselineMode (mg/yr). */
  pm25SavedVsBaselineMg: number;
  /** @deprecated Compatibility alias for co2SavedVsBaselineKg. */
  co2SavedVsPetrolCarKg: number;
  /** @deprecated Compatibility alias for pm25SavedVsBaselineMg. */
  pm25SavedVsPetrolCarMg: number;
  emissionFactorGCo2PerKm: number;
  pm25FactorMgPerKm: number;
  notes: string;
}

export interface ImpactCalculationResponse {
  oneWayKm: number;
  roundTripKm: number;
  daysPerWeek: number;
  annualKm: number;
  baselineMode: CommuteMode;
  modes: ModeImpactResult[];
  assumptions: string[];
}

export interface ReusableComparisonItem {
  id: string;
  label: string;
  disposableName: string;
  reusableName: string;
  weeklyItemsReplaced: number;
  annualDisposableCo2Kg: number;
  annualReusableCo2Kg: number;
  annualCo2SavedKg: number;
  annualWasteItemsAvoided: number;
  environmentalBenefit: string;
  assumptionNote: string;
}

export interface ReusableImpactResponse {
  items: ReusableComparisonItem[];
  totalAnnualCo2SavedKg: number;
  totalWasteItemsAvoided: number;
  assumptions: string[];
}
