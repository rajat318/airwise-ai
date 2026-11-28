import { useEffect, useMemo, useState } from 'react';
import type { AirQualityData, HouseholdProfile } from '../types.ts';
import { clampNumber } from '../utils/airQualityHelpers.ts';

interface IndoorAirGuideProps {
  aqiData: AirQualityData | null;
  profile: HouseholdProfile;
}

type GuideCategory =
  | 'all'
  | 'ventilation'
  | 'dust'
  | 'cooking'
  | 'purifier'
  | 'prevention';

interface IndoorRecommendation {
  id: string;
  category: Exclude<GuideCategory, 'all'>;
  categoryLabel: string;
  title: string;
  summary: string;
  steps: string[];
  costLevel: string;
  priorityForSensitive?: boolean;
  priorityForLargeHousehold?: boolean;
}

const GUIDE_ITEMS: IndoorRecommendation[] = [
  {
    id: 'ventilation-timing',
    category: 'ventilation',
    categoryLabel: 'Ventilation Timing',
    title: 'Align window opening with midday atmospheric mixing',
    summary:
      'During winter thermal inversions, PM2.5 concentrates near ground level between sunset and mid-morning. Opening windows at 07:00 can pull heavy smog indoors.',
    steps: [
      'Keep exterior windows and balcony doors latched from 19:00 to 11:00 when US AQI exceeds 100.',
      'If outdoor AQI dips below 100 between 13:00 and 16:00, cross-ventilate for 10–15 minutes to flush indoor CO₂.',
      'Place damp rolled towels or removable foam weatherstripping along leaky window sills facing arterial roads.',
    ],
    costLevel: 'Zero cost',
    priorityForLargeHousehold: true,
  },
  {
    id: 'cooking-smoke',
    category: 'cooking',
    categoryLabel: 'Cooking Smoke Reduction',
    title: 'Capture ultrafine cooking aerosols and NO₂ at the source',
    summary:
      'High-heat pan frying, searing, and gas burners generate indoor PM2.5 and NO₂ spikes that can rival outdoor smog if unvented.',
    steps: [
      'Run the range hood on medium-high 5 minutes before lighting burners and leave it on 10 minutes after cooking.',
      'Cook on rear burners whenever possible—capture efficiency of exhaust hoods is significantly higher over back elements.',
      'Use pot lids and prefer steaming, pressure-cooking, or induction/electric kettles over prolonged open-flame simmering.',
    ],
    costLevel: 'Zero cost',
    priorityForLargeHousehold: true,
  },
  {
    id: 'dust-control',
    category: 'dust',
    categoryLabel: 'Dust Reduction',
    title: 'Prevent settled fine particulates from re-entering room air',
    summary:
      'Dry sweeping and feather dusting lift settled PM2.5 and heavy-metal street dust right back into breathing height.',
    steps: [
      'Replace dry brooms with damp microfiber mopping and wet cloth wiping twice a week.',
      'Establish a strict shoe-free entryway mat zone and store outdoor winter coats in a closed hallway closet.',
      'Wash pillowcases and children’s soft bedding weekly during severe smog weeks to clear trapped particles.',
    ],
    costLevel: 'Low cost',
  },
  {
    id: 'air-purifier-guidance',
    category: 'purifier',
    categoryLabel: 'Air Purifier Guidance',
    title: 'Select and size a mechanical HEPA purifier correctly',
    summary:
      'Undersized purifiers or ionizer-only gadgets fail to clear winter PM2.5, and ozone-generating devices can irritate airways.',
    steps: [
      'Choose a true mechanical HEPA (H13/H14) purifier and verify it is ozone-free (avoid ionizers/plasma generators without CARB certification).',
      'Match CADR (Clean Air Delivery Rate) to room size: aim for at least 4–5 air changes per hour (roughly CADR in CFM ≥ 2/3 of room area in sq ft).',
      'Place the unit at least 30 cm away from walls and curtains, run continuously on medium/auto during smog peaks, and vacuum pre-filters monthly.',
    ],
    costLevel: 'Moderate investment',
    priorityForSensitive: true,
  },
  {
    id: 'corsi-rosenthal',
    category: 'purifier',
    categoryLabel: 'Affordable Filtration',
    title: 'Build a DIY MERV-13 box-fan air cleaner (Corsi-Rosenthal)',
    summary:
      'When commercial HEPA purifiers are unaffordable, taping MERV-13 HVAC filters to a standard box fan delivers high clean-air delivery rates for a fraction of the price.',
    steps: [
      'Pair a standard 20-inch box fan with four 20×20×1 inch MERV-13 pleated furnace filters arranged in a cube with a cardboard base.',
      'Seal all seams tightly with wide painter’s or duct tape so air passes through the filter media rather than bypassing gaps.',
      'Run on low or medium speed in the primary sleeping room with the door closed for quiet overnight particle reduction.',
    ],
    costLevel: 'Low budget (~$50–70 materials)',
  },
  {
    id: 'indoor-pollution-prevention',
    category: 'prevention',
    categoryLabel: 'Indoor Pollution Prevention',
    title: 'Eliminate indoor combustion, VOCs, and unvented heat',
    summary:
      'When windows are sealed against winter smog, indoor smoke and chemical vapors accumulate rapidly without outdoor dilution.',
    steps: [
      'Avoid paraffin candles, incense sticks, mosquito coils, and unvented kerosene/gas space heaters on Moderate-to-Hazardous AQI days.',
      'Switch aerosol air fresheners and spray cleaners to unscented liquid or damp-cloth alternatives.',
      'Verify gas stove flames burn crisp blue rather than yellow/orange, which signals incomplete combustion and elevated CO/NO₂.',
    ],
    costLevel: 'Zero cost',
    priorityForSensitive: true,
  },
  {
    id: 'clean-room-zone',
    category: 'prevention',
    categoryLabel: 'Affordable Improvement',
    title: 'Create one sealed “clean air bedroom” for vulnerable members',
    summary:
      'Protecting infants, older adults, or people with asthma does not require purifying the entire home at once.',
    steps: [
      'Choose an interior bedroom away from street-facing walls and seal window frame gaps with removable weatherstripping.',
      'Concentrate your single HEPA purifier or DIY box-fan filter inside this room with the door shut.',
      'Avoid vacuuming or bringing dusty laundry into the designated clean-air room during smog peaks.',
    ],
    costLevel: 'Zero to low cost',
    priorityForSensitive: true,
  },
];

export function calculateCadrEstimate(params: {
  areaSqFt: number;
  ceilingHeightFt: number;
  targetAch: number;
}): { volumeCubicFt: number; volumeCubicM: number; cadrCfm: number; cadrM3h: number } {
  const safeAreaSqFt = clampNumber(params.areaSqFt, 50, 1200);
  const safeHeightFt = clampNumber(params.ceilingHeightFt, 7, 14);
  const safeAch = clampNumber(params.targetAch, 3, 6);

  const volumeCubicFt = safeAreaSqFt * safeHeightFt;
  const volumeCubicM = volumeCubicFt * 0.0283168466;
  const cadrCfm = Math.round((volumeCubicFt * safeAch) / 60);
  const cadrM3h = Math.round(volumeCubicM * safeAch);

  return {
    volumeCubicFt: Math.round(volumeCubicFt),
    volumeCubicM: Math.round(volumeCubicM * 10) / 10,
    cadrCfm,
    cadrM3h,
  };
}

export function IndoorAirGuide({ aqiData, profile }: IndoorAirGuideProps) {
  const [selectedCategory, setSelectedCategory] = useState<GuideCategory>('all');
  const [unit, setUnit] = useState<'sqft' | 'sqm'>('sqft');

  const currentAqi = aqiData?.usAqi ?? null;
  const shouldSealWindows = currentAqi !== null && currentAqi > 100;
  const hasHeightenedSensitivity =
    profile.hasAsthmaOrSensitivity ||
    profile.householdGroup === 'respiratory_sensitive' ||
    profile.householdGroup === 'children' ||
    profile.householdGroup === 'older_adults';
  const isLargerHousehold = profile.householdSize >= 4;

  const recommendedAreaSqFt = isLargerHousehold ? 260 : 180;
  const recommendedAch =
    profile.hasAsthmaOrSensitivity ||
    profile.householdGroup === 'respiratory_sensitive' ||
    (currentAqi ?? 0) > 150
      ? 5
      : 4;

  const [areaSqFt, setAreaSqFt] = useState<number>(() => recommendedAreaSqFt);
  const [hasEditedArea, setHasEditedArea] = useState(false);
  const [ceilingHeightFt, setCeilingHeightFt] = useState<number>(8);
  const [targetAch, setTargetAch] = useState<number>(() => recommendedAch);
  const [hasEditedAch, setHasEditedAch] = useState(false);

  useEffect(() => {
    if (!hasEditedArea) {
      setAreaSqFt(recommendedAreaSqFt);
    }
  }, [hasEditedArea, recommendedAreaSqFt]);

  useEffect(() => {
    if (!hasEditedAch) {
      setTargetAch(recommendedAch);
    }
  }, [hasEditedAch, recommendedAch]);

  const prioritizedItems = useMemo(() => {
    const score = (item: IndoorRecommendation): number => {
      let s = 0;
      if (hasHeightenedSensitivity && item.priorityForSensitive) s += 3;
      if (isLargerHousehold && item.priorityForLargeHousehold) s += 2;
      if (shouldSealWindows && item.id === 'clean-room-zone') s += 2;
      if (shouldSealWindows && item.id === 'ventilation-timing') s += 1;
      return s;
    };
    return [...GUIDE_ITEMS].sort((a, b) => score(b) - score(a));
  }, [hasHeightenedSensitivity, isLargerHousehold, shouldSealWindows]);

  const filteredItems =
    selectedCategory === 'all'
      ? prioritizedItems
      : prioritizedItems.filter((item) => item.category === selectedCategory);

  const cadrEstimate = useMemo(
    () => calculateCadrEstimate({ areaSqFt, ceilingHeightFt, targetAch }),
    [areaSqFt, ceilingHeightFt, targetAch]
  );

  const displayArea = unit === 'sqft' ? Math.round(areaSqFt) : Math.round(areaSqFt * 0.092903);
  const handleAreaChange = (val: number) => {
    if (!Number.isFinite(val)) return;
    setHasEditedArea(true);
    if (unit === 'sqft') {
      setAreaSqFt(clampNumber(Math.round(val), 50, 1000));
    } else {
      setAreaSqFt(clampNumber(Math.round(val / 0.092903), 50, 1000));
    }
  };

  return (
    <div className="space-y-6">
      {/* Live Ventilation Decision Banner */}
      <section
        aria-label="Live indoor ventilation guidance"
        className={`rounded-xl border p-6 space-y-4 ${
          shouldSealWindows
            ? 'border-amber-200 bg-amber-50'
            : 'border-[#dce4df] bg-[#EFF5F8]'
        }`}
      >
        <div className="max-w-3xl">
          <p className="text-xs font-medium text-slate-600">
            {aqiData
              ? `${aqiData.locationName} · ${aqiData.isManualEntry ? 'Manual Reading' : aqiData.dataType === 'station_hybrid' ? 'Station + Modeled' : 'Modeled Telemetry'} · US AQI ${aqiData.usAqi ?? 'Unavailable'} (${aqiData.category.label})`
              : 'General Winter Smog Guidance · Load a city on Dashboard for current window timing'}
          </p>
          <h2 className="text-lg font-semibold text-[#111c17] mt-1">
            {shouldSealWindows
              ? 'Keep exterior windows closed and filter indoor air'
              : currentAqi !== null
                ? 'Short midday cross-ventilation is safe right now'
                : 'Indoor Air Protection & Low-Cost Mitigation Guide'}
          </h2>
          <p className="text-sm text-slate-700 mt-1.5 leading-relaxed">
            {aqiData
              ? aqiData.category.ventilationAdvice
              : 'Practical, evidence-based methods to cut indoor PM2.5, cooking smoke, and settled dust without expensive equipment.'}
          </p>
        </div>

        {/* Household-Personalized Educational Priority Summary */}
        <div className="rounded-lg border border-[#dce4df] bg-white/85 p-4 text-xs text-slate-700 leading-relaxed space-y-1.5">
          <p className="font-semibold text-[#143D2B]">
            Tailored Priorities for Your Household ({profile.householdSize}{' '}
            {profile.householdSize === 1 ? 'member' : 'members'} ·{' '}
            <span className="capitalize">{profile.householdGroup.replace(/_/g, ' ')}</span>)
          </p>
          <ul className="list-disc pl-4 space-y-1">
            {hasHeightenedSensitivity ? (
              <li>
                <strong>Heightened respiratory care enabled:</strong> Prioritize setting up one sealed, ozone-free HEPA “clean air bedroom” and targeting 5 air changes per hour during smog episodes. This guidance is educational only—follow your clinician’s written action plan for asthma or respiratory symptoms.
              </li>
            ) : (
              <li>
                <strong>General prevention focus:</strong> Prioritize midday ventilation timing, kitchen exhaust use, and damp dust control during winter inversion peaks.
              </li>
            )}
            {isLargerHousehold && (
              <li>
                <strong>Multi-person household ({profile.householdSize} people):</strong> Indoor CO₂ and cooking aerosols build up faster when windows stay shut—run range hoods consistently and use brief 10-minute midday cross-ventilation whenever outdoor AQI dips below 100.
              </li>
            )}
          </ul>
        </div>
      </section>

      {/* Interactive Room-Size & CADR Helper */}
      <section
        aria-label="Room size and air purifier CADR sizing helper"
        className="rounded-xl border border-[#dce4df] bg-white p-6 space-y-5"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[#111c17]">
              Room-Size &amp; Purifier CADR Sizing Helper
            </h2>
            <p className="text-xs text-slate-600 mt-1">
              Estimate the Clean Air Delivery Rate (CADR) needed to clear fine PM2.5 effectively in your bedroom or living space.
            </p>
          </div>
          <div
            role="group"
            aria-label="Room area unit selector"
            className="inline-flex items-center p-1 rounded-lg bg-[#e8eeea] w-fit shrink-0"
          >
            <button
              type="button"
              onClick={() => setUnit('sqft')}
              aria-pressed={unit === 'sqft'}
              className={`min-h-[44px] sm:min-h-[34px] px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                unit === 'sqft' ? 'bg-white text-[#143D2B] shadow-xs' : 'text-slate-700'
              }`}
            >
              sq ft
            </button>
            <button
              type="button"
              onClick={() => setUnit('sqm')}
              aria-pressed={unit === 'sqm'}
              className={`min-h-[44px] sm:min-h-[34px] px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                unit === 'sqm' ? 'bg-white text-[#143D2B] shadow-xs' : 'text-slate-700'
              }`}
            >
              m²
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-3">
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="cadr-room-area" className="text-xs font-medium text-slate-700">
                  Room Floor Area ({unit === 'sqft' ? 'sq ft' : 'm²'})
                </label>
                <span className="text-xs font-mono tabular-nums font-semibold text-[#143D2B]">
                  {displayArea} {unit === 'sqft' ? 'sq ft' : 'm²'}
                </span>
              </div>
              <input
                id="cadr-room-area"
                type="range"
                min={unit === 'sqft' ? 50 : 5}
                max={unit === 'sqft' ? 1000 : 93}
                step={unit === 'sqft' ? 10 : 1}
                value={displayArea}
                aria-valuetext={`${displayArea} ${unit === 'sqft' ? 'square feet' : 'square meters'}`}
                onChange={(e) => handleAreaChange(Number(e.target.value))}
                className="w-full accent-[#143D2B]"
              />
              <div className="flex justify-between text-xs text-slate-600 font-mono mt-1">
                <span>{unit === 'sqft' ? '50 sq ft' : '5 m²'}</span>
                <span>{unit === 'sqft' ? '500 sq ft' : '46 m²'}</span>
                <span>{unit === 'sqft' ? '1,000 sq ft' : '93 m²'}</span>
              </div>
            </div>

            <div className="sm:col-span-1">
              <label htmlFor="cadr-ceiling" className="block text-xs font-medium text-slate-700 mb-1.5">
                Ceiling Height
              </label>
              <select
                id="cadr-ceiling"
                value={ceilingHeightFt}
                onChange={(e) => setCeilingHeightFt(Number(e.target.value))}
                className="w-full rounded-lg border border-[#dce4df] bg-white px-3 py-2 text-xs text-[#111c17] focus:border-[#143D2B]"
              >
                <option value={8}>Standard (8 ft / 2.4 m)</option>
                <option value={9}>Medium (9 ft / 2.7 m)</option>
                <option value={10}>High (10 ft / 3.0 m)</option>
                <option value={12}>Loft (12 ft / 3.7 m)</option>
              </select>
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="cadr-ach" className="block text-xs font-medium text-slate-700 mb-1.5">
                Target Air Changes per Hour (ACH)
              </label>
              <select
                id="cadr-ach"
                value={targetAch}
                onChange={(e) => {
                  setHasEditedAch(true);
                  setTargetAch(Number(e.target.value));
                }}
                className="w-full rounded-lg border border-[#dce4df] bg-white px-3 py-2 text-xs text-[#111c17] focus:border-[#143D2B]"
              >
                <option value={4}>4 ACH — Standard everyday filtration</option>
                <option value={5}>5 ACH — Severe winter smog or sensitive household</option>
                <option value={6}>6 ACH — Rapid clearing for smoky corridors</option>
              </select>
            </div>
          </div>

          <div className="lg:col-span-5 rounded-lg border border-[#dce4df] bg-[#f6f8f7] p-4 space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <p className="text-xs text-slate-600">Minimum Smoke CADR</p>
                <p className="text-2xl font-bold font-mono tabular-nums text-[#143D2B] mt-0.5">
                  {cadrEstimate.cadrM3h} <span className="text-xs font-medium">m³/h</span>
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-600">US Equivalent</p>
                <p className="text-2xl font-bold font-mono tabular-nums text-[#2E5E7A] mt-0.5">
                  {cadrEstimate.cadrCfm} <span className="text-xs font-medium">CFM</span>
                </p>
              </div>
            </div>
            <p className="text-xs text-slate-700 leading-relaxed border-t border-[#dce4df] pt-2.5">
              Room volume ≈{' '}
              <span className="font-mono tabular-nums font-medium">
                {cadrEstimate.volumeCubicM} m³ ({cadrEstimate.volumeCubicFt} ft³)
              </span>{' '}
              at {targetAch} ACH.{' '}
              {cadrEstimate.cadrM3h >= 400
                ? 'For larger spaces, two mid-sized ozone-free HEPA units on medium speed are often quieter and circulate air more evenly than one unit on turbo.'
                : 'Choose a mechanical HEPA purifier (or MERV-13 box-fan filter) rated at or above this CADR on a comfortable noise setting.'}
            </p>
            <p className="text-xs text-slate-600">
              Educational sizing estimate (CADR = Room Volume × Target ACH). Always verify true mechanical HEPA and zero-ozone certification.
            </p>
          </div>
        </div>
      </section>

      {/* Filter Bar */}
      <div
        role="group"
        aria-label="Filter indoor air recommendations"
        className="flex flex-wrap items-center gap-1.5 p-1 rounded-lg bg-[#e8eeea] w-fit max-w-full"
      >
        {(
          [
            ['all', 'All Guides'],
            ['ventilation', 'Ventilation'],
            ['dust', 'Dust Reduction'],
            ['cooking', 'Cooking Smoke'],
            ['purifier', 'Air Purifiers & DIY'],
            ['prevention', 'Pollution Prevention'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setSelectedCategory(key)}
            aria-pressed={selectedCategory === key}
            className={`min-h-[44px] sm:min-h-[36px] px-3.5 py-2 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors ${
              selectedCategory === key
                ? 'bg-white text-[#143D2B] shadow-xs'
                : 'text-slate-700 hover:text-[#111c17]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Recommendations Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {filteredItems.map((item) => {
          const isPriority =
            (hasHeightenedSensitivity && item.priorityForSensitive) ||
            (isLargerHousehold && item.priorityForLargeHousehold);
          return (
            <article
              key={item.id}
              className={`rounded-xl border bg-white p-6 flex flex-col justify-between space-y-4 ${
                isPriority ? 'border-[#143D2B]/35' : 'border-[#dce4df]'
              }`}
            >
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                  <span className="font-medium text-[#2E5E7A]">{item.categoryLabel}</span>
                  <span aria-hidden="true">·</span>
                  <span>{item.costLevel}</span>
                  {isPriority && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-semibold text-[#143D2B]">Priority for your profile</span>
                    </>
                  )}
                </div>
                <h3 className="text-base font-semibold text-[#111c17]">{item.title}</h3>
                <p className="text-sm text-slate-600 leading-relaxed">{item.summary}</p>
              </div>

              <ul className="space-y-2 pt-3 border-t border-[#eef2f0] text-sm text-slate-700">
                {item.steps.map((step, i) => (
                  <li key={i} className="flex items-start gap-2.5">
                    <span className="font-mono text-xs text-[#143D2B] font-semibold mt-0.5 shrink-0">
                      0{i + 1}.
                    </span>
                    <span className="leading-relaxed">{step}</span>
                  </li>
                ))}
              </ul>
            </article>
          );
        })}
      </div>
    </div>
  );
}
