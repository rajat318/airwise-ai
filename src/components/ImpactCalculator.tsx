import { useEffect, useMemo, useState } from 'react';
import {
  calculateCommuteImpact,
  calculateReusableImpact,
} from '../../server/emissionsCalculator.ts';
import type { AirQualityData, CommuteMode, HouseholdProfile } from '../types.ts';
import { COMMUTE_LIMITS } from '../utils/airQualityHelpers.ts';

interface ImpactCalculatorProps {
  aqiData?: AirQualityData | null;
  profile: HouseholdProfile;
}

function getDefaultBaseline(mode: CommuteMode): CommuteMode {
  if (
    mode === 'private_car_petrol' ||
    mode === 'private_car_diesel' ||
    mode === 'private_car_ev'
  ) {
    return mode;
  }
  return 'private_car_petrol';
}

export function ImpactCalculator({ aqiData = null, profile }: ImpactCalculatorProps) {
  const [calculatorMode, setCalculatorMode] = useState<'commute' | 'reusables'>('commute');

  // Commute calculator state
  const [oneWayKm, setOneWayKm] = useState<number>(() =>
    Number.isFinite(profile.dailyCommuteKm)
      ? Math.min(COMMUTE_LIMITS.MAX_KM, Math.max(COMMUTE_LIMITS.MIN_KM, profile.dailyCommuteKm))
      : 8
  );
  const [daysPerWeek, setDaysPerWeek] = useState<number>(5);
  const [baselineMode, setBaselineMode] = useState<CommuteMode>(() =>
    getDefaultBaseline(profile.primaryCommute)
  );

  // Reusable vs disposable state
  const [bagsPerWeek, setBagsPerWeek] = useState(4);
  const [cupsPerWeek, setCupsPerWeek] = useState(5);
  const [containersPerWeek, setContainersPerWeek] = useState(3);
  const [bottlesPerWeek, setBottlesPerWeek] = useState(6);

  // Sync defaults if user updates household profile
  useEffect(() => {
    setOneWayKm(
      Number.isFinite(profile.dailyCommuteKm)
        ? Math.min(COMMUTE_LIMITS.MAX_KM, Math.max(COMMUTE_LIMITS.MIN_KM, profile.dailyCommuteKm))
        : 8
    );
    setBaselineMode(getDefaultBaseline(profile.primaryCommute));
  }, [profile.dailyCommuteKm, profile.primaryCommute]);

  const result = useMemo(
    () => calculateCommuteImpact({ oneWayKm, daysPerWeek, baselineMode }),
    [oneWayKm, daysPerWeek, baselineMode]
  );

  const reusableResult = useMemo(
    () =>
      calculateReusableImpact({
        shoppingBagsPerWeek: bagsPerWeek,
        beverageCupsPerWeek: cupsPerWeek,
        takeoutContainersPerWeek: containersPerWeek,
        waterBottlesPerWeek: bottlesPerWeek,
      }),
    [bagsPerWeek, cupsPerWeek, containersPerWeek, bottlesPerWeek]
  );

  const maxCo2 = Math.max(...result.modes.map((m) => m.annualCo2Kg), 1);
  const currentAqi = aqiData?.usAqi ?? null;
  const showActiveTravelMaskReminder = currentAqi !== null && currentAqi > 100;

  return (
    <div className="space-y-6">
      {/* Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div
          role="group"
          aria-label="Impact calculator comparison type"
          className="inline-flex items-center p-1 rounded-lg bg-[#e8eeea]"
        >
          <button
            type="button"
            onClick={() => setCalculatorMode('commute')}
            aria-pressed={calculatorMode === 'commute'}
            className={`min-h-[44px] sm:min-h-[36px] px-4 py-2 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors ${
              calculatorMode === 'commute'
                ? 'bg-white text-[#143D2B] shadow-xs'
                : 'text-slate-700 hover:text-[#111c17]'
            }`}
          >
            Transport & Commute Modes
          </button>
          <button
            type="button"
            onClick={() => setCalculatorMode('reusables')}
            aria-pressed={calculatorMode === 'reusables'}
            className={`min-h-[44px] sm:min-h-[36px] px-4 py-2 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors ${
              calculatorMode === 'reusables'
                ? 'bg-white text-[#143D2B] shadow-xs'
                : 'text-slate-700 hover:text-[#111c17]'
            }`}
          >
            Reusable vs. Disposable
          </button>
        </div>

        <span className="text-xs text-slate-600">
          All figures are modeled estimates using transparent reference factors
        </span>
      </div>

      {calculatorMode === 'commute' ? (
        <>
          <section
            aria-label="Commute parameters"
            className="rounded-xl border border-[#dce4df] bg-white p-6"
          >
            <div className="max-w-2xl mb-5">
              <h2 className="text-lg font-semibold text-[#111c17]">
                Commute Emissions & Particulate Impact
              </h2>
              <p className="text-sm text-slate-600 mt-1">
                Compare private vehicles against public transport, cycling, and walking to see estimated annual CO₂e and urban PM2.5 savings.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label htmlFor="impact-km" className="text-xs font-medium text-slate-700">
                    One-Way Commute Distance
                  </label>
                  <div className="flex items-center gap-1">
                    <input
                      id="impact-km-number"
                      type="number"
                      aria-label="One-way commute distance in kilometers"
                      min={COMMUTE_LIMITS.MIN_KM}
                      max={COMMUTE_LIMITS.MAX_KM}
                      step={0.5}
                      value={oneWayKm}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        if (Number.isFinite(val)) {
                          setOneWayKm(
                            Math.max(COMMUTE_LIMITS.MIN_KM, Math.min(COMMUTE_LIMITS.MAX_KM, val))
                          );
                        }
                      }}
                      className="w-16 rounded border border-[#dce4df] bg-[#f9fbfa] px-1.5 py-0.5 text-right text-xs font-mono tabular-nums font-semibold text-[#143D2B]"
                    />
                    <span className="text-xs font-mono text-slate-600">km</span>
                  </div>
                </div>
                <input
                  id="impact-km"
                  type="range"
                  min={COMMUTE_LIMITS.MIN_KM}
                  max={COMMUTE_LIMITS.MAX_KM}
                  step={0.5}
                  value={oneWayKm}
                  aria-valuetext={`${oneWayKm} kilometers one-way`}
                  onChange={(e) => setOneWayKm(Number(e.target.value))}
                  className="w-full accent-[#143D2B]"
                />
                <div className="flex justify-between text-xs text-slate-600 font-mono mt-1">
                  <span>0 km</span>
                  <span>125 km</span>
                  <span>{COMMUTE_LIMITS.MAX_KM} km</span>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="impact-days" className="text-xs font-medium text-slate-700">
                    Commute Days per Week
                  </label>
                  <span className="text-xs font-mono tabular-nums font-semibold text-[#143D2B]">
                    {daysPerWeek} days
                  </span>
                </div>
                <input
                  id="impact-days"
                  type="range"
                  min={1}
                  max={7}
                  step={1}
                  value={daysPerWeek}
                  aria-valuetext={`${daysPerWeek} days per week`}
                  onChange={(e) => setDaysPerWeek(Number(e.target.value))}
                  className="w-full accent-[#143D2B]"
                />
                <div className="flex justify-between text-xs text-slate-600 font-mono mt-1">
                  <span>1 day</span>
                  <span>4 days</span>
                  <span>7 days</span>
                </div>
              </div>

              <div>
                <label
                  htmlFor="impact-baseline"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  Baseline Vehicle for Savings
                </label>
                <select
                  id="impact-baseline"
                  value={baselineMode}
                  onChange={(e) => setBaselineMode(e.target.value as CommuteMode)}
                  className="w-full rounded-lg border border-[#dce4df] bg-white px-3 py-2 text-sm text-[#111c17] focus:border-[#143D2B]"
                >
                  <option value="private_car_petrol">Private Car (Petrol)</option>
                  <option value="private_car_diesel">Private Car (Diesel)</option>
                  <option value="private_car_ev">Private Car (Electric)</option>
                </select>
                <p className="text-xs text-slate-600 font-mono tabular-nums mt-1.5">
                  Estimated annual distance: {result.annualKm.toLocaleString()} km/yr
                </p>
              </div>
            </div>
          </section>

          {showActiveTravelMaskReminder && aqiData && (
            <div
              role="note"
              aria-label="Active commute mask reminder"
              className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950 leading-relaxed"
            >
              <strong className="font-semibold">
                Walking &amp; Cycling Mask Reminder ({aqiData.locationName} · US AQI {currentAqi} — {aqiData.category.label}):
              </strong>{' '}
              Outdoor exertion increases particulate inhalation when US AQI exceeds 100. Wear a well-fitted N95/KF94 respirator when cycling or walking today, or choose enclosed public transit (Metro/Bus) during heavy smog peaks.
            </div>
          )}

          <section
            aria-label="Estimated annual CO2 emissions comparison chart"
            className="rounded-xl border border-[#dce4df] bg-white p-6"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2 mb-5">
              <h3 className="text-base font-semibold text-[#111c17]">
                Estimated Annual Commute Footprint (kg CO₂e / year)
              </h3>
              <span className="text-xs text-slate-600">
                {`${result.roundTripKm} km round-trip · ${result.daysPerWeek} days/wk`}
              </span>
            </div>

                <div className="space-y-3.5">
                  {result.modes.map((m) => {
                    const widthPct = Math.max(0, (m.annualCo2Kg / maxCo2) * 100);
                    const isZero = m.annualCo2Kg === 0;
                    const savedVsBaseline = m.co2SavedVsBaselineKg ?? m.co2SavedVsPetrolCarKg;
                    return (
                      <div key={m.mode} className="space-y-1">
                        <div className="flex items-baseline justify-between text-xs gap-2">
                          <span className="font-medium text-[#111c17]">{m.label}</span>
                          <span className="font-mono tabular-nums text-slate-700">
                            {m.annualCo2Kg.toLocaleString()} kg CO₂e
                            {savedVsBaseline > 0 && (
                              <span className="text-[#143D2B] ml-2">
                                (−{savedVsBaseline.toLocaleString()} kg vs baseline)
                              </span>
                            )}
                          </span>
                        </div>
                        <div
                          aria-hidden="true"
                          className="h-3 w-full rounded-full bg-[#eef2f0] overflow-hidden"
                        >
                          <div
                            className={`h-full rounded-full transition-all duration-200 ${
                              isZero
                                ? 'bg-[#16A34A]'
                                : m.mode.startsWith('private_car')
                                  ? 'bg-[#2E5E7A]'
                                  : 'bg-[#143D2B]'
                            }`}
                            style={{ width: `${isZero ? 2 : widthPct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>

              <section className="rounded-xl border border-[#dce4df] bg-white overflow-hidden">
                <div className="px-6 py-4 border-b border-[#eef2f0]">
                  <h3 className="text-base font-semibold text-[#111c17]">
                    Detailed Mode Comparison (Estimated CO₂e & Local PM2.5)
                  </h3>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-[#f6f8f7] text-xs text-slate-600 border-b border-[#dce4df]">
                      <tr>
                        <th scope="col" className="py-3 px-4 font-medium">Transport Mode</th>
                        <th scope="col" className="py-3 px-4 font-medium text-right">Weekly CO₂e (kg)</th>
                        <th scope="col" className="py-3 px-4 font-medium text-right">Annual CO₂e (kg)</th>
                        <th scope="col" className="py-3 px-4 font-medium text-right">Annual PM2.5 (g)</th>
                        <th scope="col" className="py-3 px-4 font-medium text-right">Est. Saved / Yr</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#eef2f0]">
                      {result.modes.map((m) => {
                        const savedVsBaseline = m.co2SavedVsBaselineKg ?? m.co2SavedVsPetrolCarKg;
                        return (
                          <tr key={m.mode} className="hover:bg-[#f9fbfa]">
                            <td className="py-3 px-4">
                              <div className="font-medium text-[#111c17]">{m.label}</div>
                              <div className="text-xs text-slate-600 mt-0.5">{m.notes}</div>
                            </td>
                            <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                              {m.weeklyCo2Kg.toFixed(1)}
                            </td>
                            <td className="py-3 px-4 text-right font-mono tabular-nums font-medium text-[#111c17]">
                              {m.annualCo2Kg.toLocaleString()}
                            </td>
                            <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                              {(m.annualPm25Mg / 1000).toFixed(1)}
                            </td>
                            <td className="py-3 px-4 text-right font-mono tabular-nums font-medium text-[#143D2B]">
                              {savedVsBaseline > 0
                                ? `−${savedVsBaseline.toLocaleString()} kg`
                                : savedVsBaseline === 0
                                  ? 'Baseline'
                                  : `+${Math.abs(savedVsBaseline).toLocaleString()} kg`}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>

              <section className="rounded-xl border border-[#dce4df] bg-[#EFF5F8] p-6">
                <h3 className="text-sm font-semibold text-[#111c17] mb-2">
                  Environmental Benefits & Calculation Assumptions
                </h3>
                <p className="text-xs text-slate-700 leading-relaxed mb-3">
                  Shifting regular car trips to rail, bus, cycling, or walking reduces cold-start tailpipe exhaust, nitrogen oxides (NOₓ), and brake/tire particulate resuspension that worsen winter urban smog.
                </p>
                <ul className="space-y-1.5 text-xs text-slate-700 leading-relaxed list-disc pl-5">
                  {result.assumptions.map((assumption, idx) => (
                    <li key={idx}>{assumption}</li>
                  ))}
                </ul>
              </section>
        </>
      ) : (
        <>
          {/* Reusable vs Disposable Section */}
          <section
            aria-label="Reusable vs disposable weekly habits"
            className="rounded-xl border border-[#dce4df] bg-white p-6 space-y-5"
          >
            <div className="max-w-2xl">
              <h2 className="text-lg font-semibold text-[#111c17]">
                Reusable vs. Disposable Alternatives
              </h2>
              <p className="text-sm text-slate-600 mt-1">
                Estimate how replacing everyday single-use items reduces lifecycle carbon emissions, plastic waste, and urban waste-burning smoke.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
              <div>
                <div className="flex justify-between text-xs mb-1.5">
                  <label htmlFor="reuse-bags" className="font-medium text-slate-700">
                    Shopping bags / wk
                  </label>
                  <span className="font-mono tabular-nums font-semibold text-[#143D2B]">
                    {bagsPerWeek}
                  </span>
                </div>
                <input
                  id="reuse-bags"
                  type="range"
                  min={0}
                  max={30}
                  value={bagsPerWeek}
                  aria-valuetext={`${bagsPerWeek} shopping bags per week`}
                  onChange={(e) => setBagsPerWeek(Number(e.target.value))}
                  className="w-full accent-[#143D2B]"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs mb-1.5">
                  <label htmlFor="reuse-cups" className="font-medium text-slate-700">
                    Disposable cups / wk
                  </label>
                  <span className="font-mono tabular-nums font-semibold text-[#143D2B]">
                    {cupsPerWeek}
                  </span>
                </div>
                <input
                  id="reuse-cups"
                  type="range"
                  min={0}
                  max={30}
                  value={cupsPerWeek}
                  aria-valuetext={`${cupsPerWeek} disposable cups per week`}
                  onChange={(e) => setCupsPerWeek(Number(e.target.value))}
                  className="w-full accent-[#143D2B]"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs mb-1.5">
                  <label htmlFor="reuse-containers" className="font-medium text-slate-700">
                    Takeout boxes / wk
                  </label>
                  <span className="font-mono tabular-nums font-semibold text-[#143D2B]">
                    {containersPerWeek}
                  </span>
                </div>
                <input
                  id="reuse-containers"
                  type="range"
                  min={0}
                  max={30}
                  value={containersPerWeek}
                  aria-valuetext={`${containersPerWeek} takeout boxes per week`}
                  onChange={(e) => setContainersPerWeek(Number(e.target.value))}
                  className="w-full accent-[#143D2B]"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs mb-1.5">
                  <label htmlFor="reuse-bottles" className="font-medium text-slate-700">
                    Plastic bottles / wk
                  </label>
                  <span className="font-mono tabular-nums font-semibold text-[#143D2B]">
                    {bottlesPerWeek}
                  </span>
                </div>
                <input
                  id="reuse-bottles"
                  type="range"
                  min={0}
                  max={40}
                  value={bottlesPerWeek}
                  aria-valuetext={`${bottlesPerWeek} plastic water bottles per week`}
                  onChange={(e) => setBottlesPerWeek(Number(e.target.value))}
                  className="w-full accent-[#143D2B]"
                />
              </div>
            </div>
          </section>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="rounded-xl border border-[#dce4df] bg-white p-5">
              <p className="text-xs text-slate-600">Estimated Annual CO₂e Saved</p>
              <p className="text-3xl font-bold font-mono tabular-nums text-[#143D2B] mt-1">
                {reusableResult.totalAnnualCo2SavedKg.toLocaleString()} kg
              </p>
              <p className="text-xs text-slate-600 mt-1">
                Across all 4 household swaps per year
              </p>
            </div>
                <div className="rounded-xl border border-[#dce4df] bg-white p-5">
                  <p className="text-xs text-slate-600">Estimated Single-Use Items Avoided</p>
                  <p className="text-3xl font-bold font-mono tabular-nums text-[#2E5E7A] mt-1">
                    {reusableResult.totalWasteItemsAvoided.toLocaleString()}
                  </p>
                  <p className="text-xs text-slate-600 mt-1">
                    Fewer disposable items entering landfills or urban waste incinerators
                  </p>
                </div>
              </div>

              <section className="rounded-xl border border-[#dce4df] bg-white overflow-hidden">
                <div className="px-6 py-4 border-b border-[#eef2f0]">
                  <h3 className="text-base font-semibold text-[#111c17]">
                    Estimated Annual Breakdown by Swap
                  </h3>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-[#f6f8f7] text-xs text-slate-600 border-b border-[#dce4df]">
                      <tr>
                        <th scope="col" className="py-3 px-4 font-medium">Swap Category</th>
                        <th scope="col" className="py-3 px-4 font-medium text-right">Disposable (kg CO₂e)</th>
                        <th scope="col" className="py-3 px-4 font-medium text-right">Reusable (kg CO₂e)</th>
                        <th scope="col" className="py-3 px-4 font-medium text-right">Est. Saved / Yr</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#eef2f0]">
                      {reusableResult.items.map((item) => (
                        <tr key={item.id} className="hover:bg-[#f9fbfa]">
                          <td className="py-3 px-4">
                            <div className="font-medium text-[#111c17]">
                              {item.reusableName} vs. {item.disposableName}
                            </div>
                            <div className="text-xs text-slate-600 mt-0.5">
                              {item.environmentalBenefit}
                            </div>
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                            {item.annualDisposableCo2Kg.toFixed(1)}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                            {item.annualReusableCo2Kg.toFixed(1)}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums font-medium text-[#143D2B]">
                            −{item.annualCo2SavedKg.toFixed(1)} kg
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              <section className="rounded-xl border border-[#dce4df] bg-[#EFF5F8] p-6">
                <h3 className="text-sm font-semibold text-[#111c17] mb-2">
                  Reusable Calculation Assumptions
                </h3>
                <ul className="space-y-1.5 text-xs text-slate-700 leading-relaxed list-disc pl-5">
                  {reusableResult.assumptions.map((assumption, idx) => (
                    <li key={idx}>{assumption}</li>
                  ))}
                </ul>
              </section>
        </>
      )}
    </div>
  );
}
