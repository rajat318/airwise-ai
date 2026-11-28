import type {
  CommuteMode,
  ImpactCalculationResponse,
  ModeImpactResult,
  ReusableComparisonItem,
  ReusableImpactResponse,
} from '../src/types.ts';
import { COMMUTE_LIMITS } from '../src/utils/airQualityHelpers.ts';

interface ModeFactorSpec {
  mode: CommuteMode;
  label: string;
  emissionFactorGCo2PerKm: number;
  pm25FactorMgPerKm: number;
  notes: string;
}

const MODE_FACTORS: ModeFactorSpec[] = [
  {
    mode: 'private_car_petrol',
    label: 'Private Car (Petrol)',
    emissionFactorGCo2PerKm: 170,
    pm25FactorMgPerKm: 18,
    notes: 'Single-occupant urban driving including cold-start winter penalty and brake/tire wear.',
  },
  {
    mode: 'private_car_diesel',
    label: 'Private Car (Diesel)',
    emissionFactorGCo2PerKm: 168,
    pm25FactorMgPerKm: 32,
    notes: 'Higher fine particulate and NOₓ emission intensity in stop-and-go winter traffic.',
  },
  {
    mode: 'private_car_ev',
    label: 'Private Car (Electric)',
    emissionFactorGCo2PerKm: 52,
    pm25FactorMgPerKm: 9,
    notes: 'Zero tailpipe emissions; includes average electricity grid intensity and tire/brake particulate wear.',
  },
  {
    mode: 'bus',
    label: 'Public Bus',
    emissionFactorGCo2PerKm: 82,
    pm25FactorMgPerKm: 7,
    notes: 'Shared per-passenger footprint based on typical 20–25 rider urban occupancy.',
  },
  {
    mode: 'metro',
    label: 'Metro / Urban Rail',
    emissionFactorGCo2PerKm: 28,
    pm25FactorMgPerKm: 2,
    notes: 'High-capacity electric rail minimizes per-commuter urban smog contribution.',
  },
  {
    mode: 'bicycle',
    label: 'Bicycle',
    emissionFactorGCo2PerKm: 0,
    pm25FactorMgPerKm: 0,
    notes: 'Zero combustion emissions. Use N95/KF94 mask when US AQI exceeds 100.',
  },
  {
    mode: 'walking',
    label: 'Walking',
    emissionFactorGCo2PerKm: 0,
    pm25FactorMgPerKm: 0,
    notes: 'Zero emissions; choose tree-lined side streets away from arterial traffic.',
  },
];

export const TRANSPARENT_ASSUMPTIONS: string[] = [
  'All figures are indicative modeled estimates, not measured tailpipe totals; actual emissions depend on vehicle age, fuel, occupancy, and regional electricity mix.',
  'Working year assumed at 50 weeks × selected commute days per week (round-trip = 2 × one-way km).',
  'Petrol car reference: 170 g CO₂e/km and 18 mg PM2.5/km (exhaust + brake/tire wear, DEFRA/EPA urban single-occupant average).',
  'Diesel car reference: 168 g CO₂e/km and 32 mg PM2.5/km due to elevated fine particulate exhaust.',
  'Electric vehicle (EV): 52 g CO₂e/km (average electricity grid intensity—lower on renewable grids, higher on coal-heavy grids) and 9 mg PM2.5/km (tire/road abrasion, zero tailpipe).',
  'Public bus (82 g CO₂e/pkm) and Metro/Rail (28 g CO₂e/pkm) reflect average urban passenger load factors.',
  'Walking and cycling are modeled at 0 g tailpipe CO₂e/km and 0 mg combustion PM2.5/km.',
];

export function calculateCommuteImpact(params: {
  oneWayKm: number;
  daysPerWeek: number;
  baselineMode?: CommuteMode;
}): ImpactCalculationResponse {
  const oneWayKm = Number.isFinite(params.oneWayKm)
    ? Math.max(COMMUTE_LIMITS.MIN_KM, Math.min(COMMUTE_LIMITS.MAX_KM, params.oneWayKm))
    : 8;
  const daysPerWeek = Number.isFinite(params.daysPerWeek)
    ? Math.max(COMMUTE_LIMITS.MIN_DAYS, Math.min(COMMUTE_LIMITS.MAX_DAYS, Math.round(params.daysPerWeek)))
    : 5;
  const baselineMode: CommuteMode =
    MODE_FACTORS.some((m) => m.mode === params.baselineMode)
      ? (params.baselineMode as CommuteMode)
      : 'private_car_petrol';

  const roundTripKm = Math.round(oneWayKm * 2 * 10) / 10;
  const weeklyKm = roundTripKm * daysPerWeek;
  const annualKm = Math.round(weeklyKm * 50 * 10) / 10;

  const baselineSpec = MODE_FACTORS.find((m) => m.mode === baselineMode) ?? MODE_FACTORS[0];
  const baselineAnnualCo2Kg = (annualKm * baselineSpec.emissionFactorGCo2PerKm) / 1000;
  const baselineAnnualPm25Mg = annualKm * baselineSpec.pm25FactorMgPerKm;

  const modes: ModeImpactResult[] = MODE_FACTORS.map((spec) => {
    const weeklyCo2Kg = Math.round(((weeklyKm * spec.emissionFactorGCo2PerKm) / 1000) * 100) / 100;
    const annualCo2Kg = Math.round(((annualKm * spec.emissionFactorGCo2PerKm) / 1000) * 10) / 10;
    const annualPm25Mg = Math.round(annualKm * spec.pm25FactorMgPerKm);
    const co2SavedVsBaselineKg = Math.round((baselineAnnualCo2Kg - annualCo2Kg) * 10) / 10;
    const pm25SavedVsBaselineMg = Math.round(baselineAnnualPm25Mg - annualPm25Mg);

    return {
      mode: spec.mode,
      label: spec.label,
      annualCo2Kg,
      weeklyCo2Kg,
      annualPm25Mg,
      co2SavedVsBaselineKg,
      pm25SavedVsBaselineMg,
      co2SavedVsPetrolCarKg: co2SavedVsBaselineKg,
      pm25SavedVsPetrolCarMg: pm25SavedVsBaselineMg,
      emissionFactorGCo2PerKm: spec.emissionFactorGCo2PerKm,
      pm25FactorMgPerKm: spec.pm25FactorMgPerKm,
      notes: spec.notes,
    };
  });

  return {
    oneWayKm,
    roundTripKm,
    daysPerWeek,
    annualKm,
    baselineMode,
    modes,
    assumptions: TRANSPARENT_ASSUMPTIONS,
  };
}

export interface ReusableInputCounts {
  shoppingBagsPerWeek: number;
  beverageCupsPerWeek: number;
  takeoutContainersPerWeek: number;
  waterBottlesPerWeek: number;
}

export const REUSABLE_ASSUMPTIONS: string[] = [
  'All figures are indicative lifecycle estimates over a 52-week year based on published packaging LCA averages.',
  'Single-use HDPE grocery bag: ~33 g CO₂e each; reusable woven PP/cotton tote amortized over 100+ uses (~12 g CO₂e/use equivalent).',
  'Disposable paper/plastic-lined coffee cup + lid: ~110 g CO₂e; reusable insulated mug including warm-water washing (~18 g CO₂e/use).',
  'Single-use plastic/foam takeaway box: ~140 g CO₂e; reusable stainless/glass food container including washing (~22 g CO₂e/use).',
  '500 ml PET bottled water: ~160 g CO₂e (resin + bottling + transport); municipal tap water in a reusable steel bottle (~3 g CO₂e/use).',
  'Reducing single-use plastic waste lowers downstream waste transport and open/incineration burning that contribute to winter PM2.5.',
];

export function calculateReusableImpact(input: ReusableInputCounts): ReusableImpactResponse {
  const clamp = (val: number) =>
    Number.isFinite(val) ? Math.max(0, Math.min(100, Math.round(val))) : 0;

  const bags = clamp(input.shoppingBagsPerWeek);
  const cups = clamp(input.beverageCupsPerWeek);
  const containers = clamp(input.takeoutContainersPerWeek);
  const bottles = clamp(input.waterBottlesPerWeek);

  const specs: Array<{
    id: string;
    label: string;
    disposableName: string;
    reusableName: string;
    weeklyCount: number;
    disposableG: number;
    reusableG: number;
    environmentalBenefit: string;
    assumptionNote: string;
  }> = [
    {
      id: 'shopping_bags',
      label: 'Grocery & Errand Bags',
      disposableName: 'Single-use plastic bags',
      reusableName: 'Reusable cloth / woven tote',
      weeklyCount: bags,
      disposableG: 33,
      reusableG: 12,
      environmentalBenefit:
        'Cuts petrochemical plastic demand and prevents lightweight bags from entering waste incinerators or open burning.',
      assumptionNote: '33 g CO₂e per disposable bag vs. 12 g amortized per use for reusable tote.',
    },
    {
      id: 'beverage_cups',
      label: 'Coffee & Tea Cups',
      disposableName: 'Disposable lined cups + lids',
      reusableName: 'Reusable insulated mug',
      weeklyCount: cups,
      disposableG: 110,
      reusableG: 18,
      environmentalBenefit:
        'Eliminates plastic-lined paper cups that are rarely recycled and commonly incinerated in urban waste streams.',
      assumptionNote: '110 g CO₂e per disposable cup/lid vs. 18 g per use (amortized + washing).',
    },
    {
      id: 'takeout_containers',
      label: 'Lunch & Takeout Packaging',
      disposableName: 'Single-use plastic/foam boxes',
      reusableName: 'Reusable steel / glass container',
      weeklyCount: containers,
      disposableG: 140,
      reusableG: 22,
      environmentalBenefit:
        'Avoids high-volume polymer packaging and reduces refuse collection truck trips in dense neighborhoods.',
      assumptionNote: '140 g CO₂e per disposable box vs. 22 g per use (amortized + washing).',
    },
    {
      id: 'water_bottles',
      label: 'Drinking Water Bottles',
      disposableName: 'Single-use 500 ml PET bottles',
      reusableName: 'Refillable bottle + home filter',
      weeklyCount: bottles,
      disposableG: 160,
      reusableG: 3,
      environmentalBenefit:
        'Removes bottle manufacturing and freight diesel emissions while lowering household plastic waste.',
      assumptionNote: '160 g CO₂e per PET bottle vs. 3 g per tap/filtered refill.',
    },
  ];

  const items: ReusableComparisonItem[] = specs.map((s) => {
    const annualCount = s.weeklyCount * 52;
    const annualDisposableCo2Kg = Math.round(((annualCount * s.disposableG) / 1000) * 10) / 10;
    const annualReusableCo2Kg = Math.round(((annualCount * s.reusableG) / 1000) * 10) / 10;
    const annualCo2SavedKg =
      Math.round((annualDisposableCo2Kg - annualReusableCo2Kg) * 10) / 10;

    return {
      id: s.id,
      label: s.label,
      disposableName: s.disposableName,
      reusableName: s.reusableName,
      weeklyItemsReplaced: s.weeklyCount,
      annualDisposableCo2Kg,
      annualReusableCo2Kg,
      annualCo2SavedKg,
      annualWasteItemsAvoided: annualCount,
      environmentalBenefit: s.environmentalBenefit,
      assumptionNote: s.assumptionNote,
    };
  });

  const totalAnnualCo2SavedKg =
    Math.round(items.reduce((sum, item) => sum + item.annualCo2SavedKg, 0) * 10) / 10;
  const totalWasteItemsAvoided = items.reduce(
    (sum, item) => sum + item.annualWasteItemsAvoided,
    0
  );

  return {
    items,
    totalAnnualCo2SavedKg,
    totalWasteItemsAvoided,
    assumptions: REUSABLE_ASSUMPTIONS,
  };
}
