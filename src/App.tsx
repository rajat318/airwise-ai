import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { Menu, X } from 'lucide-react';
import { AqiDashboard } from './components/AqiDashboard.tsx';

const AiAssistant = lazy(() =>
  import('./components/AiAssistant.tsx').then((m) => ({ default: m.AiAssistant }))
);
const SmartDailyPlanner = lazy(() =>
  import('./components/SmartDailyPlanner.tsx').then((m) => ({ default: m.SmartDailyPlanner }))
);
const IndoorAirGuide = lazy(() =>
  import('./components/IndoorAirGuide.tsx').then((m) => ({ default: m.IndoorAirGuide }))
);
const ImpactCalculator = lazy(() =>
  import('./components/ImpactCalculator.tsx').then((m) => ({ default: m.ImpactCalculator }))
);
const CommunityAwareness = lazy(() =>
  import('./components/CommunityAwareness.tsx').then((m) => ({ default: m.CommunityAwareness }))
);
const ProfileModal = lazy(() =>
  import('./components/ProfileModal.tsx').then((m) => ({ default: m.ProfileModal }))
);
import type {
  AirQualityData,
  AssistantMessage,
  HouseholdProfile,
  SmartDailyPlan,
} from './types.ts';
import {
  sanitizeStoredMessages,
  sanitizeStoredPlan,
  sanitizeStoredProfile,
} from './utils/airQualityHelpers.ts';

type ActiveTab = 'dashboard' | 'assistant' | 'planner' | 'indoor' | 'impact' | 'community';

const PROFILE_STORAGE_KEY = 'airwise_household_profile_v1';
const CHAT_STORAGE_KEY = 'airwise_chat_history_v1';
const PLAN_STORAGE_KEY = 'airwise_daily_plan_v1';

const DEFAULT_PROFILE: HouseholdProfile = {
  defaultCity: 'New Delhi',
  householdGroup: 'children',
  householdSize: 4,
  hasAsthmaOrSensitivity: false,
  primaryCommute: 'private_car_petrol',
  dailyCommuteKm: 10,
  notes: '',
};

function loadJsonStorage(key: string): unknown {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return undefined;
    return JSON.parse(raw) as unknown;
  } catch {
    return undefined;
  }
}

function loadStoredProfile(): HouseholdProfile {
  return sanitizeStoredProfile(loadJsonStorage(PROFILE_STORAGE_KEY), DEFAULT_PROFILE);
}

const NAV_ITEMS: Array<{ id: ActiveTab; label: string }> = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'assistant', label: 'AI Assistant' },
  { id: 'planner', label: 'Daily Planner' },
  { id: 'indoor', label: 'Indoor Guide' },
  { id: 'impact', label: 'Impact' },
  { id: 'community', label: 'Community' },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [profileModalOpen, setProfileModalOpen] = useState(false);

  const [profile, setProfile] = useState<HouseholdProfile>(loadStoredProfile);
  const [aqiData, setAqiData] = useState<AirQualityData | null>(null);
  const [aqiLoading, setAqiLoading] = useState<boolean>(false);
  const [aqiError, setAqiError] = useState<string | null>(null);
  const [isOffline, setIsOffline] = useState<boolean>(
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );

  const [lastQuery, setLastQuery] = useState<{
    city?: string;
    lat?: number;
    lon?: number;
    label?: string;
  }>(() => ({ city: profile.defaultCity }));

  const [assistantMessages, setAssistantMessages] = useState<AssistantMessage[]>(() =>
    sanitizeStoredMessages(loadJsonStorage(CHAT_STORAGE_KEY))
  );
  const [dailyPlan, setDailyPlan] = useState<SmartDailyPlan | null>(() =>
    sanitizeStoredPlan(loadJsonStorage(PLAN_STORAGE_KEY))
  );

  useEffect(() => {
    try {
      if (assistantMessages.length > 0) {
        window.localStorage.setItem(CHAT_STORAGE_KEY, JSON.stringify(assistantMessages.slice(-30)));
      } else {
        window.localStorage.removeItem(CHAT_STORAGE_KEY);
      }
    } catch {
      // Ignore storage quota errors cleanly
    }
  }, [assistantMessages]);

  useEffect(() => {
    try {
      if (dailyPlan) {
        window.localStorage.setItem(PLAN_STORAGE_KEY, JSON.stringify(dailyPlan));
      } else {
        window.localStorage.removeItem(PLAN_STORAGE_KEY);
      }
    } catch {
      // Ignore storage quota errors cleanly
    }
  }, [dailyPlan]);

  useEffect(() => {
    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const aqiAbortRef = useRef<AbortController | null>(null);
  const aqiRequestSeqRef = useRef(0);

  const fetchAqi = useCallback(
    async (
      query: { city?: string; lat?: number; lon?: number; label?: string },
      bypassCache = false
    ) => {
      aqiAbortRef.current?.abort();
      const controller = new AbortController();
      aqiAbortRef.current = controller;
      const requestId = ++aqiRequestSeqRef.current;

      let timedOut = false;
      const timeoutId = window.setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, 12_000);

      setLastQuery(query);
      setAqiLoading(true);
      setAqiError(null);
      try {
        const params = new URLSearchParams();
        if (query.lat !== undefined && query.lon !== undefined) {
          params.set('lat', String(query.lat));
          params.set('lon', String(query.lon));
          if (query.label) params.set('label', query.label);
        } else if (query.city) {
          params.set('city', query.city);
        }
        if (bypassCache) {
          params.set('refresh', '1');
        }

        const res = await fetch(`/api/aqi?${params.toString()}`, {
          signal: controller.signal,
        });
        const json = (await res.json()) as AirQualityData & { error?: string };
        if (!res.ok) {
          throw new Error(json.error || `Failed to load air quality data (HTTP ${res.status}).`);
        }
        if (requestId === aqiRequestSeqRef.current) {
          setAqiData(json);
        }
      } catch (err) {
        if (requestId !== aqiRequestSeqRef.current) {
          return;
        }
        if (err instanceof DOMException && err.name === 'AbortError') {
          if (timedOut) {
            setAqiError('Air quality telemetry request timed out. Please retry or use Manual Entry.');
          }
          return;
        }
        setAqiError(
          err instanceof Error ? err.message : 'Unable to reach air quality telemetry service.'
        );
      } finally {
        window.clearTimeout(timeoutId);
        if (requestId === aqiRequestSeqRef.current) {
          setAqiLoading(false);
        }
      }
    },
    []
  );

  useEffect(() => {
    void fetchAqi({ city: profile.defaultCity || 'New Delhi' });
    // Fetch initial telemetry once on mount for the configured default city
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSaveProfile = (next: HouseholdProfile) => {
    const cityChanged = next.defaultCity.trim() !== profile.defaultCity.trim();
    setProfile(next);
    try {
      window.localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors cleanly
    }
    if (cityChanged && next.defaultCity.trim()) {
      void fetchAqi({ city: next.defaultCity.trim() });
    }
  };

  const handleTabSelect = (tab: ActiveTab) => {
    setActiveTab(tab);
    setMobileMenuOpen(false);
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#f6f8f7] text-[#111c17]">
      <div
        aria-hidden={profileModalOpen ? true : undefined}
        inert={profileModalOpen ? true : undefined}
        className="flex-1 flex flex-col"
      >
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:px-4 focus:py-2 focus:rounded-lg focus:bg-[#143D2B] focus:text-white focus:text-sm"
        >
          Skip to main content
        </a>

        {/* Top Bar: strict 3-zone contract */}
        <header className="bg-white border-b border-[#dce4df]">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 h-16 flex items-center justify-between gap-3 sm:gap-6 lg:gap-8">
          {/* Zone 1: Single-line Wordmark */}
          <button
            type="button"
            onClick={() => handleTabSelect('dashboard')}
            className="text-base sm:text-lg font-bold tracking-tight text-[#143D2B] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#143D2B]"
          >
            AirWise AI
          </button>

          {/* Zone 2: Concise single-line navigation links */}
          <nav
            aria-label="Primary navigation"
            className="hidden lg:flex items-center gap-6 text-sm font-medium"
          >
            {NAV_ITEMS.map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleTabSelect(item.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`py-5 border-b-2 whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#143D2B] ${
                    isActive
                      ? 'border-[#143D2B] text-[#143D2B] font-semibold'
                      : 'border-transparent text-slate-600 hover:text-[#111c17]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 primary action + mobile/tablet menu trigger */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setProfileModalOpen(true)}
              className="px-3 sm:px-4 py-2.5 text-xs font-medium text-white bg-[#143D2B] hover:bg-[#0f2f21] rounded-lg whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#143D2B]"
            >
              Household Profile
            </button>

            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-expanded={mobileMenuOpen}
              aria-controls="mobile-navigation-drawer"
              aria-label="Toggle navigation menu"
              className="lg:hidden p-2.5 rounded-lg text-slate-700 hover:bg-slate-100"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Mobile & Tablet Navigation Drawer */}
        {mobileMenuOpen && (
          <nav
            id="mobile-navigation-drawer"
            aria-label="Mobile navigation"
            className="lg:hidden border-t border-[#eef2f0] bg-white px-4 py-3 grid grid-cols-2 sm:grid-cols-3 gap-2"
          >
            {NAV_ITEMS.map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleTabSelect(item.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`px-3 py-3 text-left text-sm font-medium rounded-lg ${
                    isActive
                      ? 'bg-[#143D2B] text-white'
                      : 'bg-[#f6f8f7] text-slate-700 hover:bg-[#eef2f0]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>
        )}
      </header>

      {/* Main Content Viewport */}
      <main
        id="main-content"
        tabIndex={-1}
        className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8 focus:outline-none"
      >
        <div className="mb-6 flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#111c17] text-balance">
              {activeTab === 'dashboard' && 'Urban Air Quality Dashboard'}
              {activeTab === 'assistant' && 'AI Air Quality Assistant'}
              {activeTab === 'planner' && 'Smart Daily Planner'}
              {activeTab === 'indoor' && 'Indoor Air Quality Guide'}
              {activeTab === 'impact' && 'Sustainable Impact Calculator'}
              {activeTab === 'community' && 'Community Awareness'}
            </h1>
            <p className="text-sm text-slate-600 mt-1">
              Practical, personalized guidance to help families navigate winter smog and urban air pollution.
            </p>
          </div>

          <div className="text-xs text-slate-600 flex flex-wrap items-center gap-2 shrink-0">
            <span>
              Profile:{' '}
              <strong className="text-[#111c17] capitalize">
                {profile.householdGroup.replace(/_/g, ' ')}
              </strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Location:{' '}
              <strong className="text-[#111c17]">
                {aqiData?.locationName ?? profile.defaultCity}
              </strong>
            </span>
          </div>
        </div>

        {activeTab === 'dashboard' && (
          <AqiDashboard
            aqiData={aqiData}
            loading={aqiLoading}
            error={aqiError}
            isOffline={isOffline}
            onSelectCity={(city) => void fetchAqi({ city })}
            onSelectCoordinates={(lat, lon, label) => void fetchAqi({ lat, lon, label })}
            onSetManualData={(manual) => {
              setAqiError(null);
              setAqiData(manual);
            }}
            onRefresh={() => void fetchAqi(lastQuery, true)}
            onOpenAssistant={() => setActiveTab('assistant')}
          />
        )}

        <Suspense
          fallback={
            <div className="rounded-xl border border-[#dce4df] bg-white p-8 text-center text-sm text-slate-600">
              Loading module…
            </div>
          }
        >
          {activeTab === 'assistant' && (
            <AiAssistant
              aqiData={aqiData}
              profile={profile}
              messages={assistantMessages}
              onMessagesChange={setAssistantMessages}
              onEditProfile={() => setProfileModalOpen(true)}
            />
          )}

          {activeTab === 'planner' && (
            <SmartDailyPlanner
              aqiData={aqiData}
              profile={profile}
              plan={dailyPlan}
              onPlanGenerated={setDailyPlan}
            />
          )}

          {activeTab === 'indoor' && <IndoorAirGuide aqiData={aqiData} profile={profile} />}

          {activeTab === 'impact' && <ImpactCalculator aqiData={aqiData} profile={profile} />}

          {activeTab === 'community' && <CommunityAwareness />}
        </Suspense>
      </main>

      {/* Clean Minimal Footer */}
      <footer className="border-t border-[#dce4df] bg-white mt-12">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-600">
          <span>AirWise AI — Urban Air Quality Assistant</span>
          <span>
            Modeled atmospheric telemetry via Open-Meteo / Copernicus CAMS (optional WAQI station enrichment) · Guidance is informational, not medical diagnosis.
          </span>
        </div>
      </footer>
      </div>

      {profileModalOpen && (
        <Suspense fallback={null}>
          <ProfileModal
            isOpen={profileModalOpen}
            profile={profile}
            onSave={handleSaveProfile}
            onClose={() => setProfileModalOpen(false)}
          />
        </Suspense>
      )}
    </div>
  );
}
