import { useEffect, useState } from 'react';
import { CheckSquare, Square } from 'lucide-react';

const ACTION_PLAN_STORAGE_KEY = 'airwise_household_action_plan_v1';

const FAMILY_TIPS = [
  {
    title: 'Verify respirator fit, not just filter rating',
    detail:
      'An N95, KN95, or KF94 mask only blocks fine PM2.5 particles when air flows through the filter instead of gaps around the nose bridge and cheeks. Press the metal nose clip firmly with both hands and check for warm air leaks.',
  },
  {
    title: 'Use a “smog check” before morning school runs',
    detail:
      'Cold winter mornings frequently record the highest PM2.5 readings of the day. When US AQI is above 150, skip roadside waiting, ask schools to move morning assemblies indoors, and carry reliever inhalers for children with asthma.',
  },
  {
    title: 'Hydration and nasal saline rinses after heavy commutes',
    detail:
      'Warm water hydration helps clear mucus traps in the upper airway, and simple isotonic saline nasal sprays help rinse trapped coarse dust after commuting along busy corridors.',
  },
  {
    title: 'Never burn leaves, cardboard, or backyard waste',
    detail:
      'Open biomass and trash burning releases concentrated black carbon, dioxins, and PM2.5 directly at breathing height across an entire block. Compost organic garden waste instead.',
  },
];

const COMMUNITY_IDEAS = [
  {
    scope: 'School Zones',
    title: 'No-Idling Drop-Off Pledge',
    impact:
      'Cuts immediate curb-side NO₂ and diesel PM2.5 exposure for children waiting outside school gates.',
    action:
      'Organize parents and crossing guards to ask drivers to switch engines off whenever parked for more than 30 seconds.',
  },
  {
    scope: 'Neighborhoods',
    title: 'Shared School & Work Carpool Rotas',
    impact:
      'Every 3-family carpool removes two cold-start morning vehicle trips from residential streets.',
    action:
      'Coordinate weekly rotating drop-offs among neighbors living along the same corridor.',
  },
  {
    scope: 'Apartment Buildings',
    title: 'Shared DIY Filter Co-Op Purchasing',
    impact:
      'Bulk-buying MERV-13 filters and box fans lowers per-household cost by 25–35% for lower-income families.',
    action:
      'Pool a single bulk order through a residents’ association before peak winter smog months.',
  },
  {
    scope: 'Civic & Greening',
    title: 'Dust-Trapping Roadside Native Plantings',
    impact:
      'Dense evergreen shrubs and ground cover reduce resuspended road dust along sidewalks and playgrounds.',
    action:
      'Partner with municipal parks teams to cover bare soil strips and medians before dry winter winds.',
  },
];

const HOUSEHOLD_ACTION_STEPS = [
  {
    id: 'prep-masks',
    phase: 'Before Smog Peak',
    text: 'Stock properly sized N95/KF94 respirators for every family member (including child-sized masks).',
  },
  {
    id: 'prep-seals',
    phase: 'Before Smog Peak',
    text: 'Inspect window gaps and install inexpensive foam weatherstripping in bedrooms.',
  },
  {
    id: 'prep-filters',
    phase: 'Before Smog Peak',
    text: 'Replace HVAC / purifier HEPA filters or gather MERV-13 filters for a box-fan cleaner.',
  },
  {
    id: 'daily-hood',
    phase: 'Daily Habit',
    text: 'Run kitchen exhaust hood 5 minutes before cooking and mop floors damp instead of dry sweeping.',
  },
  {
    id: 'daily-transit',
    phase: 'Daily Habit',
    text: 'Combine errands into one trip and swap short solo car rides for metro, bus, or carpooling.',
  },
  {
    id: 'alert-sanctuary',
    phase: 'During AQI > 150',
    text: 'Move children’s active play indoors and keep one interior bedroom sealed and filtered overnight.',
  },
];

function loadCheckedSteps(): Record<string, boolean> {
  try {
    const raw = window.localStorage.getItem(ACTION_PLAN_STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const clean: Record<string, boolean> = {};
    for (const [id, checked] of Object.entries(parsed as Record<string, unknown>)) {
      if (checked === true) {
        clean[id] = true;
      }
    }
    return clean;
  } catch {
    return {};
  }
}

export function CommunityAwareness() {
  const [topic, setTopic] = useState<'inversion' | 'particulates' | 'masks'>('inversion');
  const [checkedSteps, setCheckedSteps] = useState<Record<string, boolean>>(loadCheckedSteps);

  useEffect(() => {
    try {
      window.localStorage.setItem(ACTION_PLAN_STORAGE_KEY, JSON.stringify(checkedSteps));
    } catch {
      // Ignore storage errors cleanly
    }
  }, [checkedSteps]);

  const toggleStep = (id: string) => {
    setCheckedSteps((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const completedCount = HOUSEHOLD_ACTION_STEPS.filter((s) => checkedSteps[s.id]).length;

  return (
    <div className="space-y-6">
      {/* Educational Interactive Module */}
      <section className="rounded-xl border border-[#dce4df] bg-white p-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-5 border-b border-[#eef2f0]">
          <div>
            <h2 className="text-lg font-semibold text-[#111c17]">
              Understanding Urban Winter Smog
            </h2>
            <p className="text-sm text-slate-600 mt-1">
              Plain-language science to help families and neighborhood groups make informed daily choices.
            </p>
          </div>

          <div
            role="group"
            aria-label="Educational topic selector"
            className="flex flex-wrap gap-1 p-1 rounded-lg bg-[#f1f5f3] border border-[#dce4df]"
          >
            {(
              [
                ['inversion', 'Thermal Inversion'],
                ['particulates', 'PM2.5 vs PM10'],
                ['masks', 'Respirator Guide'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setTopic(key)}
                aria-pressed={topic === key}
                className={`min-h-[44px] sm:min-h-[36px] px-3 py-2 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors ${
                  topic === key
                    ? 'bg-white text-[#143D2B] shadow-xs'
                    : 'text-slate-700 hover:text-[#111c17]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {topic === 'inversion' && (
          <div className="mt-5 grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
            <div className="lg:col-span-6 space-y-3 text-sm text-slate-700 leading-relaxed">
              <h3 className="text-base font-semibold text-[#111c17]">
                Why winter nights and mornings trap urban pollution
              </h3>
              <p>
                Normally, air near the ground is warmer than the air above it, so vehicle exhaust and heating smoke rise and disperse upward.
              </p>
              <p>
                On calm, clear winter nights, the ground cools rapidly, chilling the bottom layer of air beneath a warmer layer aloft—a <strong>thermal inversion</strong>. This warm layer acts like an invisible lid, trapping PM2.5 and NO₂ at street level until midday sunlight warms the ground enough to break the lid.
              </p>
            </div>

            <figure className="lg:col-span-6">
              <svg
                viewBox="0 0 460 210"
                role="img"
                aria-label="Diagram comparing normal atmospheric dispersion versus winter thermal inversion trapping pollution near ground"
                className="w-full h-auto rounded-lg border border-[#dce4df] bg-[#f9fbfa]"
              >
                <rect x="12" y="12" width="210" height="186" rx="8" fill="#ffffff" stroke="#dce4df" />
                <text x="24" y="34" className="fill-[#143D2B] text-[12px] font-semibold">
                  Normal Dispersion (Midday)
                </text>
                <rect x="24" y="152" width="186" height="32" rx="4" fill="#e5ece8" />
                <text x="117" y="172" textAnchor="middle" className="fill-slate-700 text-[11px]">
                  Warm surface air rises freely
                </text>
                <path d="M80 145 L80 65 M80 65 L73 74 M80 65 L87 74" stroke="#2E5E7A" strokeWidth="2" fill="none" />
                <path d="M150 145 L150 65 M150 65 L143 74 M150 65 L157 74" stroke="#2E5E7A" strokeWidth="2" fill="none" />
                <text x="117" y="54" textAnchor="middle" className="fill-[#2E5E7A] text-[11px]">
                  Emissions dilute upward
                </text>

                <rect x="238" y="12" width="210" height="186" rx="8" fill="#ffffff" stroke="#dce4df" />
                <text x="250" y="34" className="fill-amber-900 text-[12px] font-semibold">
                  Winter Inversion (Night / AM)
                </text>
                <rect x="250" y="72" width="186" height="24" rx="4" fill="#fef3c7" stroke="#f59e0b" strokeDasharray="3 3" />
                <text x="343" y="88" textAnchor="middle" className="fill-amber-950 text-[11px] font-medium">
                  Warm air lid traps layer below
                </text>
                <rect x="250" y="112" width="186" height="72" rx="4" fill="#f1f5f3" />
                <circle cx="285" cy="142" r="4" fill="#64748B" />
                <circle cx="315" cy="154" r="5" fill="#475569" />
                <circle cx="348" cy="136" r="4" fill="#64748B" />
                <circle cx="382" cy="150" r="5" fill="#475569" />
                <circle cx="410" cy="138" r="4" fill="#64748B" />
                <text x="343" y="175" textAnchor="middle" className="fill-[#111c17] text-[10.5px] font-medium">
                  Cold air &amp; PM2.5 trapped low
                </text>
              </svg>
              <figcaption className="text-xs text-slate-600 mt-2">
                Midday warmth lets emissions rise and dilute; overnight cooling traps smog beneath a warm air lid.
              </figcaption>
            </figure>
          </div>
        )}

        {topic === 'particulates' && (
          <div className="mt-5 grid grid-cols-1 md:grid-cols-2 gap-5 text-sm">
            <div className="rounded-lg border border-[#dce4df] bg-[#f9fbfa] p-4 space-y-2">
              <h3 className="font-semibold text-[#111c17]">PM2.5 (Fine Particles ≤ 2.5 µm)</h3>
              <p className="text-slate-700 leading-relaxed">
                About 30 times smaller than the width of a human hair. Generated mainly by vehicle exhaust, wood/coal burning, industrial boilers, and secondary atmospheric reactions.
              </p>
              <p className="text-xs text-[#2E5E7A] font-medium">
                Health relevance: Bypasses nasal hairs, reaches deep lung alveoli, and enters systemic circulation.
              </p>
            </div>
            <div className="rounded-lg border border-[#dce4df] bg-[#f9fbfa] p-4 space-y-2">
              <h3 className="font-semibold text-[#111c17]">PM10 (Coarse Particles ≤ 10 µm)</h3>
              <p className="text-slate-700 leading-relaxed">
                Includes road dust stirred up by traffic, construction grit, pollen fragments, and ash.
              </p>
              <p className="text-xs text-[#2E5E7A] font-medium">
                Health relevance: Irritates eyes, throat, and upper airways; damp street cleaning and cloth wiping reduce exposure.
              </p>
            </div>
          </div>
        )}

        {topic === 'masks' && (
          <div className="mt-5 overflow-x-auto border border-[#dce4df] rounded-lg">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#f6f8f7] text-xs text-slate-600 border-b border-[#dce4df]">
                <tr>
                  <th scope="col" className="py-2.5 px-4 font-medium">Mask Type</th>
                  <th scope="col" className="py-2.5 px-4 font-medium">PM2.5 Filtration</th>
                  <th scope="col" className="py-2.5 px-4 font-medium">Best Use During Smog</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#eef2f0]">
                <tr>
                  <td className="py-3 px-4 font-medium text-[#111c17]">N95 / FFP2 (headband)</td>
                  <td className="py-3 px-4 font-mono tabular-nums text-[#143D2B]">≥ 95% (tight seal)</td>
                  <td className="py-3 px-4 text-slate-700">AQI &gt; 150, prolonged cycling or roadside commuting</td>
                </tr>
                <tr>
                  <td className="py-3 px-4 font-medium text-[#111c17]">KN95 / KF94 (earloop)</td>
                  <td className="py-3 px-4 font-mono tabular-nums text-[#143D2B]">94–95% (if snug)</td>
                  <td className="py-3 px-4 text-slate-700">Daily errands, school transit, and sensitive groups at AQI 101–200</td>
                </tr>
                <tr>
                  <td className="py-3 px-4 font-medium text-slate-700">Surgical / Cloth Mask</td>
                  <td className="py-3 px-4 font-mono tabular-nums text-slate-600">Low for PM2.5</td>
                  <td className="py-3 px-4 text-slate-600">Blocks large dust/droplets only; gaps let fine winter smoke bypass</td>
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Practical Household Action Plan */}
      <section
        aria-label="Practical household winter smog action plan"
        className="rounded-xl border border-[#dce4df] bg-white p-6 space-y-4"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-[#111c17]">
              Practical Household Smog Action Plan
            </h2>
            <p className="text-xs text-slate-600 mt-1">
              Track your family’s readiness before and during winter smog episodes (saved locally).
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums font-medium text-[#143D2B]">
            {completedCount} / {HOUSEHOLD_ACTION_STEPS.length} completed
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {HOUSEHOLD_ACTION_STEPS.map((step) => {
            const checked = Boolean(checkedSteps[step.id]);
            return (
              <button
                key={step.id}
                type="button"
                onClick={() => toggleStep(step.id)}
                aria-pressed={checked}
                className={`flex items-start gap-3 text-left rounded-lg border p-3.5 transition-colors ${
                  checked
                    ? 'border-[#cfe0d7] bg-[#f4f8f6]'
                    : 'border-[#dce4df] bg-white hover:bg-[#f9fbfa]'
                }`}
              >
                {checked ? (
                  <CheckSquare className="w-4 h-4 text-[#143D2B] mt-0.5 shrink-0" aria-hidden="true" />
                ) : (
                  <Square className="w-4 h-4 text-slate-500 mt-0.5 shrink-0" aria-hidden="true" />
                )}
                <div>
                  <span className="block text-xs font-medium text-[#2E5E7A]">
                    {step.phase}
                  </span>
                  <span
                    className={`text-sm leading-snug ${
                      checked ? 'line-through text-slate-700' : 'text-[#111c17]'
                    }`}
                  >
                    {step.text}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Family Prevention & Community Action Split */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="rounded-xl border border-[#dce4df] bg-white p-6 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-[#111c17]">
              Family Pollution-Prevention Habits
            </h2>
            <p className="text-xs text-slate-600 mt-1">
              Everyday protective steps households can adopt immediately
            </p>
          </div>
          <div className="space-y-4 divide-y divide-[#eef2f0]">
            {FAMILY_TIPS.map((tip, idx) => (
              <div key={tip.title} className={idx > 0 ? 'pt-4' : ''}>
                <h3 className="text-sm font-semibold text-[#111c17]">
                  0{idx + 1}. {tip.title}
                </h3>
                <p className="text-sm text-slate-600 mt-1 leading-relaxed">{tip.detail}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-xl border border-[#dce4df] bg-white p-6 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-[#111c17]">
              Community Sustainability Initiatives
            </h2>
            <p className="text-xs text-slate-600 mt-1">
              Collective actions that lower neighborhood emissions at the source
            </p>
          </div>
          <div className="space-y-4 divide-y divide-[#eef2f0]">
            {COMMUNITY_IDEAS.map((idea, idx) => (
              <div key={idea.title} className={idx > 0 ? 'pt-4' : ''}>
                <p className="text-xs font-medium text-[#2E5E7A]">{idea.scope}</p>
                <h3 className="text-sm font-semibold text-[#111c17] mt-0.5">{idea.title}</h3>
                <p className="text-sm text-slate-700 mt-1 leading-relaxed">{idea.impact}</p>
                <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
                  How to start: {idea.action}
                </p>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
