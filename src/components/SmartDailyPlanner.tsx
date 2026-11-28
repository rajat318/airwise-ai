import { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarClock, Check, CheckSquare, Copy, Square } from 'lucide-react';
import type {
  AirQualityData,
  HouseholdProfile,
  PlannerCategory,
  PlannerFocusOptions,
  SmartDailyPlan,
} from '../types.ts';
import { formatReadableTimestamp } from '../utils/airQualityHelpers.ts';

interface SmartDailyPlannerProps {
  aqiData: AirQualityData | null;
  profile: HouseholdProfile;
  plan: SmartDailyPlan | null;
  onPlanGenerated: (plan: SmartDailyPlan) => void;
}

const CATEGORY_LABELS: Record<PlannerCategory, string> = {
  college_commute: 'College Commute',
  office_commute: 'Office Commute',
  shopping: 'Shopping',
  exercise: 'Walking & Exercise',
  household: 'Household Activities',
};

const PLAN_COMPLETED_STORAGE_KEY = 'airwise_daily_plan_completed_v1';
const FRONTEND_PLANNER_TIMEOUT_MS = 38_000;

export function getPlanIdentityKey(plan: SmartDailyPlan | null): string | null {
  if (!plan) return null;
  return `${plan.generatedAt}|${plan.locationUsed}|${plan.items.length}`;
}

function loadCompletedForPlan(planKey: string | null): Record<number, boolean> {
  if (!planKey) return {};
  try {
    const raw = window.localStorage.getItem(PLAN_COMPLETED_STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const record = parsed as { planKey?: unknown; completed?: unknown };
    if (record.planKey !== planKey) return {};
    if (!record.completed || typeof record.completed !== 'object' || Array.isArray(record.completed)) {
      return {};
    }
    const clean: Record<number, boolean> = {};
    for (const [k, v] of Object.entries(record.completed as Record<string, unknown>)) {
      const idx = Number(k);
      if (Number.isInteger(idx) && idx >= 0 && v === true) {
        clean[idx] = true;
      }
    }
    return clean;
  } catch {
    return {};
  }
}

function saveCompletedForPlan(planKey: string | null, completed: Record<number, boolean>): void {
  try {
    if (!planKey) {
      window.localStorage.removeItem(PLAN_COMPLETED_STORAGE_KEY);
      return;
    }
    window.localStorage.setItem(
      PLAN_COMPLETED_STORAGE_KEY,
      JSON.stringify({ planKey, completed })
    );
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function SmartDailyPlanner({
  aqiData,
  profile,
  plan,
  onPlanGenerated,
}: SmartDailyPlannerProps) {
  const planKey = getPlanIdentityKey(plan);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | PlannerCategory>('all');
  const [completedIndices, setCompletedIndices] = useState<Record<number, boolean>>(() =>
    loadCompletedForPlan(planKey)
  );
  const [copied, setCopied] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const inFlightRef = useRef(false);
  const copyTimerRef = useRef<number | null>(null);
  const activePlanKeyRef = useRef<string | null>(planKey);

  const [focus, setFocus] = useState<PlannerFocusOptions>({
    commuteContext: 'both',
    includeShopping: true,
    includeExercise: true,
    includeHousehold: true,
  });

  // Restore or reset completion states whenever the active plan identity changes
  useEffect(() => {
    if (activePlanKeyRef.current !== planKey) {
      activePlanKeyRef.current = planKey;
      setCompletedIndices(loadCompletedForPlan(planKey));
    }
  }, [planKey]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      inFlightRef.current = false;
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const handleGenerate = async () => {
    if (loading || inFlightRef.current) return;
    inFlightRef.current = true;

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    let timedOut = false;
    const timeoutId = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, FRONTEND_PLANNER_TIMEOUT_MS);

    setLoading(true);
    setError(null);
    setCopied(false);
    try {
      const compactAqiContext = aqiData ? { ...aqiData, hourlyTrend: [] } : null;
      const res = await fetch('/api/planner/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ profile, aqiContext: compactAqiContext, focus }),
        signal: controller.signal,
      });
      const json = (await res.json()) as SmartDailyPlan & { error?: string };
      if (!res.ok || !json.headline) {
        throw new Error(json.error || 'Could not generate daily plan.');
      }
      const nextPlanKey = getPlanIdentityKey(json);
      activePlanKeyRef.current = nextPlanKey;
      setCompletedIndices({});
      saveCompletedForPlan(nextPlanKey, {});
      onPlanGenerated(json);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        if (timedOut) {
          setError(
            'Daily plan generation took longer than 38 seconds and timed out. Please retry.'
          );
        }
        return;
      }
      setError(err instanceof Error ? err.message : 'Failed to generate Smart Daily Planner.');
    } finally {
      window.clearTimeout(timeoutId);
      inFlightRef.current = false;
      setLoading(false);
    }
  };

  const toggleItem = (idx: number) => {
    setCompletedIndices((prev) => {
      const next = { ...prev, [idx]: !prev[idx] };
      if (!next[idx]) {
        delete next[idx];
      }
      saveCompletedForPlan(planKey, next);
      return next;
    });
  };

  const handleCopyPlan = async () => {
    if (!plan) return;
    const summaryText = [
      `${plan.headline} (${plan.locationUsed}, AQI: ${plan.aqiUsed ?? 'Unavailable'})`,
      plan.riskSummary,
      '',
      ...plan.items.map(
        (item) =>
          `[${item.timeWindow}] (${CATEGORY_LABELS[item.category] ?? item.category}) ${item.title}: ${item.recommendation}`
      ),
    ].join('\n');

    try {
      await navigator.clipboard.writeText(summaryText);
      setCopied(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        copyTimerRef.current = null;
        setCopied(false);
      }, 2000);
    } catch {
      // Ignore clipboard permission denials cleanly
    }
  };

  const visibleItems = useMemo(
    () =>
      plan?.items
        .map((item, originalIndex) => ({ item, originalIndex }))
        .filter(({ item }) => filter === 'all' || item.category === filter) ?? [],
    [plan, filter]
  );

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-[#dce4df] bg-white p-6 space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="max-w-2xl">
            <h2 className="text-lg font-semibold text-[#111c17]">Smart Daily Planner</h2>
            <p className="text-sm text-slate-600 mt-1 leading-relaxed">
              Builds a tailored schedule for{' '}
              <strong className="text-[#111c17]">
                {aqiData ? aqiData.locationName : profile.defaultCity || 'your city'}
              </strong>{' '}
              grounded in AQI telemetry, transport choices, and live outdoor conditions.
            </p>
          </div>

          <button
            type="button"
            onClick={handleGenerate}
            disabled={loading}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-[#143D2B] hover:bg-[#0f2f21] disabled:opacity-50 rounded-lg whitespace-nowrap shrink-0 transition-colors"
          >
            <CalendarClock className="w-4 h-4" aria-hidden="true" />
            <span>
              {loading ? 'Building Plan…' : plan ? 'Regenerate Daily Plan' : 'Generate Today’s Plan'}
            </span>
          </button>
        </div>

        {/* Planner Focus Controls */}
        <div className="pt-4 border-t border-[#eef2f0] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="planner-commute-role" className="text-xs font-medium text-slate-700">
              Commute focus:
            </label>
            <select
              id="planner-commute-role"
              value={focus.commuteContext}
              onChange={(e) =>
                setFocus((prev) => ({
                  ...prev,
                  commuteContext: e.target.value as PlannerFocusOptions['commuteContext'],
                }))
              }
              className="rounded-lg border border-[#dce4df] bg-[#f9fbfa] px-3 py-1.5 text-xs text-[#111c17] focus:border-[#143D2B]"
            >
              <option value="both">College & Office Commuting</option>
              <option value="office">Office Commuting Only</option>
              <option value="college">College / Campus Commuting Only</option>
              <option value="remote">Work / Study from Home</option>
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs text-slate-700">
            <label className="inline-flex items-center gap-2 min-h-[44px] sm:min-h-0 cursor-pointer">
              <input
                type="checkbox"
                checked={focus.includeShopping}
                onChange={(e) => setFocus((prev) => ({ ...prev, includeShopping: e.target.checked }))}
                className="h-4 w-4 rounded border-slate-300 text-[#143D2B]"
              />
              <span>Shopping & Errands</span>
            </label>
            <label className="inline-flex items-center gap-2 min-h-[44px] sm:min-h-0 cursor-pointer">
              <input
                type="checkbox"
                checked={focus.includeExercise}
                onChange={(e) => setFocus((prev) => ({ ...prev, includeExercise: e.target.checked }))}
                className="h-4 w-4 rounded border-slate-300 text-[#143D2B]"
              />
              <span>Walking & Exercise</span>
            </label>
            <label className="inline-flex items-center gap-2 min-h-[44px] sm:min-h-0 cursor-pointer">
              <input
                type="checkbox"
                checked={focus.includeHousehold}
                onChange={(e) => setFocus((prev) => ({ ...prev, includeHousehold: e.target.checked }))}
                className="h-4 w-4 rounded border-slate-300 text-[#143D2B]"
              />
              <span>Household Activities</span>
            </label>
          </div>
        </div>
      </section>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm text-red-800"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void handleGenerate()}
            disabled={loading}
            className="px-3.5 py-1.5 text-xs font-medium text-red-900 bg-white border border-red-200 hover:bg-red-100 rounded-lg whitespace-nowrap shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      {loading && (
        <div aria-busy="true" role="status" className="space-y-4">
          <div className="rounded-xl border border-[#dce4df] bg-[#EFF5F8] px-5 py-3 text-xs text-slate-700">
            Building your smog-aware daily schedule… This usually completes in a few seconds.
          </div>
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="rounded-xl border border-[#dce4df] bg-white p-5 animate-pulse">
              <div className="h-4 w-40 bg-slate-200 rounded mb-2" />
              <div className="h-5 w-72 bg-slate-200 rounded mb-2" />
              <div className="h-3 w-full bg-slate-100 rounded" />
            </div>
          ))}
        </div>
      )}

      {!loading && !plan && !error && (
        <div className="rounded-xl border border-[#dce4df] bg-white p-8 text-center">
          <CalendarClock className="w-8 h-8 text-[#143D2B] mx-auto mb-3" aria-hidden="true" />
          <h3 className="text-base font-semibold text-[#111c17]">No plan generated yet</h3>
          <p className="text-sm text-slate-600 max-w-md mx-auto mt-1.5">
            Select your commute and routine focus above, then click “Generate Today’s Plan” for personalized schedules across commuting, shopping, exercise, and household tasks.
          </p>
        </div>
      )}

      {!loading && plan && (
        <div className="space-y-5">
          <div className="rounded-xl border border-[#dce4df] bg-[#EFF5F8] p-5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-base font-semibold text-[#111c17]">{plan.headline}</h3>
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="text-xs font-mono tabular-nums text-slate-700">
                  {plan.locationUsed} · {plan.aqiUsed !== null ? `AQI ${plan.aqiUsed}` : 'No AQI'} ·{' '}
                  {formatReadableTimestamp(plan.generatedAt)} ·{' '}
                  {plan.items.filter((_, idx) => completedIndices[idx]).length}/{plan.items.length} done
                </span>
                <button
                  type="button"
                  onClick={() => void handleCopyPlan()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#143D2B] bg-white border border-[#dce4df] hover:bg-slate-50 rounded-lg whitespace-nowrap shrink-0 transition-colors"
                >
                  {copied ? <Check className="w-3.5 h-3.5" aria-hidden="true" /> : <Copy className="w-3.5 h-3.5" aria-hidden="true" />}
                  <span>{copied ? 'Copied' : 'Copy Plan'}</span>
                </button>
              </div>
            </div>
            <p className="text-sm text-slate-700 leading-relaxed">{plan.riskSummary}</p>
          </div>

          <div
            role="group"
            aria-label="Filter daily plan by category"
            className="flex flex-wrap items-center gap-1.5 p-1 rounded-lg bg-[#e8eeea] w-fit max-w-full"
          >
            {(
              [
                'all',
                'college_commute',
                'office_commute',
                'shopping',
                'exercise',
                'household',
              ] as const
            ).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setFilter(cat)}
                  aria-pressed={filter === cat}
                  className={`min-h-[44px] sm:min-h-[36px] px-3 py-2 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors ${
                    filter === cat
                      ? 'bg-white text-[#143D2B] shadow-xs'
                      : 'text-slate-700 hover:text-[#111c17]'
                  }`}
                >
                  {cat === 'all' ? 'All Activities' : CATEGORY_LABELS[cat]}
                </button>
              ))}
          </div>

          <div className="space-y-3">
            {visibleItems.length === 0 ? (
              <div className="rounded-xl border border-[#dce4df] bg-white p-6 text-center text-sm text-slate-600">
                <p>No activities in this category for the current plan configuration.</p>
                <button
                  type="button"
                  onClick={() => setFilter('all')}
                  className="mt-2 min-h-[44px] sm:min-h-[36px] px-3 text-xs font-medium text-[#143D2B] hover:underline"
                >
                  Show All Activities
                </button>
              </div>
            ) : (
              visibleItems.map(({ item, originalIndex }) => {
                const checked = Boolean(completedIndices[originalIndex]);
                return (
                  <article
                    key={`${originalIndex}-${item.title}`}
                    className={`rounded-xl border p-5 transition-colors ${
                      checked
                        ? 'border-[#cfe0d7] bg-[#f4f8f6]'
                        : 'border-[#dce4df] bg-white'
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <button
                        type="button"
                        onClick={() => toggleItem(originalIndex)}
                        aria-pressed={checked}
                        aria-label={`Mark "${item.title}" as ${checked ? 'incomplete' : 'complete'}`}
                        className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center -m-2 text-[#143D2B] hover:text-[#0f2f21] rounded-lg shrink-0"
                      >
                        {checked ? (
                          <CheckSquare className="w-5 h-5" aria-hidden="true" />
                        ) : (
                          <Square className="w-5 h-5 text-slate-600" aria-hidden="true" />
                        )}
                      </button>

                      <div className="flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-700">
                          <span className="font-mono tabular-nums font-medium text-[#2E5E7A]">
                            {item.timeWindow}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{CATEGORY_LABELS[item.category] ?? item.category}</span>
                        </div>
                        <h4
                          className={`text-sm font-semibold ${
                            checked ? 'line-through text-slate-700' : 'text-[#111c17]'
                          }`}
                        >
                          {item.title}
                        </h4>
                        <p className="text-sm text-slate-700 leading-relaxed">{item.recommendation}</p>
                        <p className="text-xs text-slate-600 leading-relaxed">
                          Why it helps: {item.rationale}
                        </p>
                      </div>
                    </div>
                  </article>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
