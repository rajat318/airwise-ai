import { useState } from 'react';
import {
  AlertTriangle,
  LocateFixed,
  MapPin,
  RefreshCw,
  Search,
  SlidersHorizontal,
  WifiOff,
} from 'lucide-react';
import type { AirQualityData, CitySearchResult } from '../types.ts';
import {
  buildManualAirQualityData,
  clampNumber,
  describeWhoRatio,
  formatReadableTimestamp,
} from '../utils/airQualityHelpers.ts';
import { AqiTrendChart } from './AqiTrendChart.tsx';

interface AqiDashboardProps {
  aqiData: AirQualityData | null;
  loading: boolean;
  error: string | null;
  isOffline: boolean;
  onSelectCity: (city: string) => void;
  onSelectCoordinates: (lat: number, lon: number, label: string) => void;
  onSetManualData: (manual: AirQualityData) => void;
  onRefresh: () => void;
  onOpenAssistant: () => void;
}

const QUICK_CITIES = ['New Delhi', 'Lahore', 'Beijing', 'London', 'Los Angeles', 'Jakarta'];

export function AqiDashboard({
  aqiData,
  loading,
  error,
  isOffline,
  onSelectCity,
  onSelectCoordinates,
  onSetManualData,
  onRefresh,
  onOpenAssistant,
}: AqiDashboardProps) {
  const [searchInput, setSearchInput] = useState('');
  const [searchResults, setSearchResults] = useState<CitySearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);
  const [geoError, setGeoError] = useState<string | null>(null);

  const [showManualForm, setShowManualForm] = useState(false);
  const [manualCity, setManualCity] = useState('');
  const [manualAqi, setManualAqi] = useState('165');
  const [manualPm25, setManualPm25] = useState('78');
  const [manualPm10, setManualPm10] = useState('142');
  const [manualError, setManualError] = useState<string | null>(null);

  const handleSearchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchInput.trim();
    if (q.length < 2) {
      setSearchError('Enter at least 2 characters to search a city.');
      return;
    }
    const controller = new AbortController();
    let timedOut = false;
    const timeoutId = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 10_000);

    setSearchError(null);
    setGeoError(null);
    setSearching(true);
    try {
      const res = await fetch(`/api/aqi/search?q=${encodeURIComponent(q)}`, {
        signal: controller.signal,
      });
      const json = (await res.json()) as { results?: CitySearchResult[]; error?: string };
      if (!res.ok) {
        throw new Error(json.error || 'City search failed.');
      }
      const list = json.results ?? [];
      setSearchResults(list);
      if (list.length === 0) {
        setSearchError(
          `No locations matched "${q}". You can still enter local readings manually below.`
        );
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError' && timedOut) {
        setSearchError('City search timed out. Please try again or use Manual Fallback.');
        return;
      }
      setSearchError(err instanceof Error ? err.message : 'Unable to search locations.');
    } finally {
      window.clearTimeout(timeoutId);
      setSearching(false);
    }
  };

  const handleUseMyLocation = () => {
    setGeoError(null);
    setSearchError(null);

    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGeoError(
        'Browser geolocation is not supported here. Search for your city or use Manual Entry.'
      );
      return;
    }

    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setLocating(false);
        const { latitude, longitude } = position.coords;
        setSearchResults([]);
        onSelectCoordinates(latitude, longitude, 'My Current Location');
      },
      (geoErr) => {
        setLocating(false);
        if (geoErr.code === geoErr.PERMISSION_DENIED) {
          setGeoError(
            'Location permission was denied. Please search for your city above or enter a local reading manually.'
          );
        } else if (geoErr.code === geoErr.TIMEOUT) {
          setGeoError(
            'Location detection timed out. Please search for your city above or try again.'
          );
        } else {
          setGeoError(
            'Current coordinates could not be determined. Please search for your city above.'
          );
        }
      },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 300_000 }
    );
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setManualError(null);
    const trimmedAqi = manualAqi.trim();
    const parsedAqi = trimmedAqi === '' ? Number.NaN : Number(trimmedAqi);
    if (!Number.isFinite(parsedAqi) || parsedAqi < 0 || parsedAqi > 500) {
      setManualError('Enter a valid US AQI between 0 and 500.');
      return;
    }
    const pm25Val = manualPm25.trim() === '' ? null : Number(manualPm25);
    const pm10Val = manualPm10.trim() === '' ? null : Number(manualPm10);

    if (pm25Val !== null && (!Number.isFinite(pm25Val) || pm25Val < 0 || pm25Val > 2000)) {
      setManualError('PM2.5 must be a number between 0 and 2000 µg/m³.');
      return;
    }
    if (pm10Val !== null && (!Number.isFinite(pm10Val) || pm10Val < 0 || pm10Val > 2000)) {
      setManualError('PM10 must be a number between 0 and 2000 µg/m³.');
      return;
    }

    const manual = buildManualAirQualityData({
      locationName: manualCity.trim().slice(0, 100) || aqiData?.locationName || 'Local Station',
      usAqi: parsedAqi,
      pm25: pm25Val,
      pm10: pm10Val,
    });
    onSetManualData(manual);
    setShowManualForm(false);
  };

  return (
    <div className="space-y-6">
      {/* Location Lookup & Quick Controls */}
      <section
        aria-label="Location selection"
        className="rounded-xl border border-[#dce4df] bg-white p-5 sm:p-6"
      >
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <form onSubmit={handleSearchSubmit} className="flex-1 max-w-xl">
            <label htmlFor="city-search-input" className="sr-only">
              Search city or urban district
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1">
                <Search
                  aria-hidden="true"
                  className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                />
                <input
                  id="city-search-input"
                  type="text"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  aria-invalid={Boolean(searchError)}
                  aria-describedby={searchError || geoError ? 'location-lookup-error' : undefined}
                  placeholder="Search city (e.g., New Delhi, Lahore, London, Chicago)"
                  className="w-full rounded-lg border border-[#dce4df] bg-[#f9fbfa] pl-10 pr-3 py-2.5 text-sm text-[#111c17] placeholder:text-slate-600 focus:border-[#143D2B] focus:bg-white"
                />
              </div>
              <button
                type="submit"
                disabled={searching || isOffline}
                className="px-4 py-2.5 text-sm font-medium text-white bg-[#143D2B] hover:bg-[#0f2f21] disabled:opacity-50 rounded-lg whitespace-nowrap shrink-0 transition-colors"
              >
                {searching ? 'Searching…' : 'Check Air Quality'}
              </button>
            </div>
          </form>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleUseMyLocation}
              disabled={locating || loading || isOffline}
              className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[40px] px-3.5 py-2.5 text-xs font-medium text-[#143D2B] bg-[#eaf2ee] hover:bg-[#dce9e2] disabled:opacity-50 rounded-lg whitespace-nowrap shrink-0 transition-colors"
            >
              <LocateFixed className="w-3.5 h-3.5" aria-hidden="true" />
              {locating ? 'Locating…' : 'Use My Location'}
            </button>
            <button
              type="button"
              onClick={onRefresh}
              disabled={loading || isOffline}
              aria-label="Refresh current air quality data"
              className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[40px] px-3.5 py-2.5 text-xs font-medium text-[#111c17] bg-[#f1f5f3] hover:bg-[#e5ece8] disabled:opacity-50 rounded-lg whitespace-nowrap shrink-0 transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
              Refresh
            </button>
            <button
              type="button"
              onClick={() => setShowManualForm((prev) => !prev)}
              aria-expanded={showManualForm}
              aria-controls="manual-reading-form"
              className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[40px] px-3.5 py-2.5 text-xs font-medium text-[#2E5E7A] bg-[#EFF5F8] hover:bg-[#e1edf3] rounded-lg whitespace-nowrap shrink-0 transition-colors"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
              {showManualForm ? 'Hide Manual Entry' : 'Manual Fallback'}
            </button>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-600">
          <span>Quick regions:</span>
          {QUICK_CITIES.map((city) => (
            <button
              key={city}
              type="button"
              onClick={() => {
                setSearchResults([]);
                setSearchError(null);
                setGeoError(null);
                onSelectCity(city);
              }}
              className="inline-flex items-center min-h-[44px] sm:min-h-[34px] text-[#143D2B] bg-[#f6f8f7] hover:bg-[#eaf2ee] hover:underline font-medium whitespace-nowrap shrink-0 px-3 py-2 sm:py-1.5 rounded-md transition-colors"
            >
              {city}
            </button>
          ))}
        </div>

        {(searchError || geoError) && (
          <p id="location-lookup-error" role="alert" className="mt-3 text-xs text-red-700 font-medium">
            {geoError ?? searchError}
          </p>
        )}

        {searchResults.length > 0 && (
          <div className="mt-4 pt-4 border-t border-[#eef2f0]">
            <p className="text-xs font-medium text-slate-600 mb-2">
              Select matching monitoring location:
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {searchResults.map((loc) => (
                <button
                  key={loc.id}
                  type="button"
                  onClick={() => {
                    setSearchResults([]);
                    const label = [loc.name, loc.admin1, loc.country].filter(Boolean).join(', ');
                    onSelectCoordinates(loc.latitude, loc.longitude, label);
                  }}
                  className="flex items-center justify-between gap-2 text-left rounded-lg border border-[#dce4df] bg-[#f9fbfa] hover:bg-[#eef4f0] px-3 py-2 text-xs transition-colors"
                >
                  <span className="font-medium text-[#111c17] truncate">
                    {loc.name}
                    {loc.admin1 ? `, ${loc.admin1}` : ''}
                    {loc.country ? ` (${loc.country})` : ''}
                  </span>
                  <span className="font-mono tabular-nums text-slate-600 shrink-0">
                    {loc.latitude.toFixed(2)}, {loc.longitude.toFixed(2)}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {showManualForm && (
          <form
            id="manual-reading-form"
            onSubmit={handleManualSubmit}
            className="mt-4 pt-4 border-t border-[#eef2f0] space-y-3"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
              <div>
                <label htmlFor="manual-city" className="block text-xs font-medium text-slate-700 mb-1">
                  Location Name
                </label>
                <input
                  id="manual-city"
                  type="text"
                  maxLength={100}
                  value={manualCity}
                  onChange={(e) => setManualCity(e.target.value)}
                  placeholder={aqiData?.locationName || 'Neighborhood / City'}
                  className="w-full rounded-lg border border-[#dce4df] px-3 py-2 text-sm text-[#111c17]"
                />
              </div>
              <div>
                <label htmlFor="manual-aqi" className="block text-xs font-medium text-slate-700 mb-1">
                  US AQI (0–500)
                </label>
                <input
                  id="manual-aqi"
                  type="number"
                  required
                  min={0}
                  max={500}
                  value={manualAqi}
                  onChange={(e) => setManualAqi(e.target.value)}
                  aria-invalid={Boolean(manualError)}
                  aria-describedby={manualError ? 'manual-form-error' : undefined}
                  className="w-full rounded-lg border border-[#dce4df] px-3 py-2 text-sm font-mono tabular-nums text-[#111c17]"
                />
              </div>
              <div>
                <label htmlFor="manual-pm25" className="block text-xs font-medium text-slate-700 mb-1">
                  PM2.5 (µg/m³)
                </label>
                <input
                  id="manual-pm25"
                  type="number"
                  min={0}
                  max={2000}
                  step="0.1"
                  value={manualPm25}
                  onChange={(e) => setManualPm25(e.target.value)}
                  aria-describedby={manualError ? 'manual-form-error' : undefined}
                  className="w-full rounded-lg border border-[#dce4df] px-3 py-2 text-sm font-mono tabular-nums text-[#111c17]"
                />
              </div>
              <div>
                <label htmlFor="manual-pm10" className="block text-xs font-medium text-slate-700 mb-1">
                  PM10 (µg/m³)
                </label>
                <input
                  id="manual-pm10"
                  type="number"
                  min={0}
                  max={2000}
                  step="0.1"
                  value={manualPm10}
                  onChange={(e) => setManualPm10(e.target.value)}
                  aria-describedby={manualError ? 'manual-form-error' : undefined}
                  className="w-full rounded-lg border border-[#dce4df] px-3 py-2 text-sm font-mono tabular-nums text-[#111c17]"
                />
              </div>
              <button
                type="submit"
                className="px-4 py-2.5 text-sm font-medium text-white bg-[#2E5E7A] hover:bg-[#234960] rounded-lg whitespace-nowrap shrink-0 transition-colors"
              >
                Apply Manual Reading
              </button>
            </div>
            {manualError && (
              <p id="manual-form-error" role="alert" className="text-xs text-red-700 font-medium">
                {manualError}
              </p>
            )}
          </form>
        )}
      </section>

      {/* Offline State Banner */}
      {isOffline && (
        <div
          role="status"
          className="rounded-xl border border-amber-300 bg-amber-50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-start gap-3">
            <WifiOff className="w-5 h-5 text-amber-800 shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <p className="text-sm font-semibold text-amber-950">You appear to be offline</p>
              <p className="text-xs text-amber-900 mt-0.5">
                Live telemetry cannot be fetched without connectivity. You can enter a local station or monitor reading manually.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowManualForm(true)}
            className="px-3.5 py-2 text-xs font-medium text-amber-950 bg-white border border-amber-300 rounded-lg whitespace-nowrap shrink-0"
          >
            Enter Local Reading
          </button>
        </div>
      )}

      {/* Error State */}
      {error && !loading && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-red-700 shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <h3 className="text-sm font-semibold text-red-950">Unable to load air quality reading</h3>
              <p className="text-xs text-red-800 mt-1">{error}</p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onRefresh}
              className="px-3.5 py-2 text-xs font-medium text-red-900 bg-white border border-red-200 hover:bg-red-100 rounded-lg"
            >
              Retry
            </button>
            <button
              type="button"
              onClick={() => setShowManualForm(true)}
              className="px-3.5 py-2 text-xs font-medium text-white bg-[#143D2B] rounded-lg"
            >
              Use Manual Entry
            </button>
          </div>
        </div>
      )}

      {/* Loading Skeleton */}
      {loading && (
        <div aria-busy="true" aria-label="Loading air quality telemetry" className="space-y-6">
          <div className="rounded-xl border border-[#dce4df] bg-white p-6 animate-pulse">
            <div className="h-5 w-48 bg-slate-200 rounded mb-3" />
            <div className="h-12 w-32 bg-slate-200 rounded mb-4" />
            <div className="h-4 w-full max-w-lg bg-slate-100 rounded" />
          </div>
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div key={idx} className="rounded-xl border border-[#dce4df] bg-white p-4 animate-pulse">
                <div className="h-3 w-12 bg-slate-200 rounded mb-3" />
                <div className="h-6 w-16 bg-slate-200 rounded mb-2" />
                <div className="h-3 w-20 bg-slate-100 rounded" />
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Empty State */}
      {!loading && !error && !aqiData && (
        <div className="rounded-xl border border-[#dce4df] bg-white p-8 text-center">
          <MapPin className="w-8 h-8 text-[#143D2B] mx-auto mb-3" aria-hidden="true" />
          <h2 className="text-lg font-semibold text-[#111c17]">Select a city to view air quality</h2>
          <p className="text-sm text-slate-600 max-w-md mx-auto mt-1.5">
            Search for your city above, use your current location, or enter a local monitor reading manually.
          </p>
        </div>
      )}

      {/* Populated State */}
      {!loading && aqiData && (
        <>
          <section
            aria-label="Current air quality summary"
            className="rounded-xl border border-[#dce4df] bg-white p-6"
          >
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Left primary readout */}
              <div className="lg:col-span-5 space-y-3">
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                  <span className="font-medium text-[#143D2B] inline-flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
                    {aqiData.locationName}
                  </span>
                  {aqiData.regionLabel && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{aqiData.regionLabel}</span>
                    </>
                  )}
                </div>

                <div className="flex items-baseline gap-4">
                  <span className="text-5xl sm:text-6xl font-bold font-mono tabular-nums tracking-tight text-[#111c17]">
                    {aqiData.usAqi ?? '—'}
                  </span>
                  <div>
                    <p className="text-xs font-medium text-slate-600">US AQI Index</p>
                    <p className={`text-base font-semibold ${aqiData.category.textClass}`}>
                      {aqiData.category.label}
                    </p>
                  </div>
                </div>

                {/* Accessible AQI Severity Scale Gauge */}
                {aqiData.usAqi !== null && (
                  <div
                    role="img"
                    className="pt-1"
                    aria-label={`US AQI scale position: ${aqiData.usAqi} out of 500 (${aqiData.category.label})`}
                  >
                    <div
                      aria-hidden="true"
                      className="relative h-2.5 w-full rounded-full overflow-hidden flex bg-slate-100"
                    >
                      <span className="h-full bg-[#16A34A]" style={{ width: '10%' }} title="Good (0–50)" />
                      <span className="h-full bg-[#CA8A04]" style={{ width: '10%' }} title="Moderate (51–100)" />
                      <span className="h-full bg-[#D97706]" style={{ width: '10%' }} title="Sensitive (101–150)" />
                      <span className="h-full bg-[#DC2626]" style={{ width: '10%' }} title="Unhealthy (151–200)" />
                      <span className="h-full bg-[#991B1B]" style={{ width: '20%' }} title="Very Unhealthy (201–300)" />
                      <span className="h-full bg-[#7F1D1D]" style={{ width: '40%' }} title="Hazardous (301–500)" />
                      <span
                        className="absolute top-0 bottom-0 w-1 bg-[#111c17] ring-2 ring-white"
                        style={{ left: `${clampNumber((aqiData.usAqi / 500) * 100, 1, 98.5)}%` }}
                      />
                    </div>
                    <div
                      aria-hidden="true"
                      className="flex justify-between text-xs text-slate-600 font-mono mt-1"
                    >
                      <span>0 Good</span>
                      <span>100</span>
                      <span>200</span>
                      <span>300+ Hazardous</span>
                    </div>
                  </div>
                )}

                <div className="text-xs font-medium text-[#2E5E7A]">
                  {aqiData.isManualEntry
                    ? 'User-Entered Local Reading · Not Live Station Telemetry'
                    : aqiData.dataType === 'station_hybrid'
                      ? 'Ground Station AQI (WAQI) + Modeled Pollutants (Open-Meteo CAMS)'
                      : 'Modeled Atmospheric Telemetry (Open-Meteo / Copernicus CAMS)'}
                </div>

                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-600 font-mono tabular-nums pt-1">
                  <span>{aqiData.category.rangeLabel}</span>
                  {aqiData.europeanAqi !== null && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>EU AQI {aqiData.europeanAqi}</span>
                    </>
                  )}
                  <span aria-hidden="true">·</span>
                  <span>{aqiData.source}</span>
                  <span aria-hidden="true">·</span>
                  <span>Updated {formatReadableTimestamp(aqiData.timestamp)}</span>
                </div>

                {aqiData.weather && (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 pt-1 border-t border-[#eef2f0] font-mono tabular-nums">
                    {aqiData.weather.temperatureC !== null && (
                      <span>Temp {aqiData.weather.temperatureC}°C</span>
                    )}
                    {aqiData.weather.humidityPct !== null && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>Humidity {aqiData.weather.humidityPct}%</span>
                      </>
                    )}
                    {aqiData.weather.windSpeedKmh !== null && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>Wind {aqiData.weather.windSpeedKmh} km/h</span>
                      </>
                    )}
                  </div>
                )}
              </div>

              {/* Right practical guidance */}
              <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 lg:pt-0 lg:pl-6 lg:border-l lg:border-[#eef2f0]">
                <div
                  className={`rounded-lg border p-4 ${aqiData.category.surfaceClass} ${aqiData.category.borderClass}`}
                >
                  <h3 className={`text-xs font-semibold ${aqiData.category.textClass}`}>
                    Health Precaution
                  </h3>
                  <p className="text-sm text-[#111c17] mt-1.5 leading-relaxed">
                    {aqiData.category.precaution}
                  </p>
                </div>

                <div className="rounded-lg border border-[#dce4df] bg-[#EFF5F8] p-4">
                  <h3 className="text-xs font-semibold text-[#2E5E7A]">Outdoor & Mask Guidance</h3>
                  <p className="text-sm text-[#111c17] mt-1.5 leading-relaxed">
                    {aqiData.category.outdoorAdvice}
                  </p>
                  <p className="text-xs text-slate-700 mt-2">
                    <strong>Respirator:</strong> {aqiData.category.maskAdvice}
                  </p>
                </div>

                <div className="sm:col-span-2 flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                  <p className="text-xs text-slate-700">
                    <strong className="text-[#143D2B]">Ventilation cue:</strong>{' '}
                    {aqiData.category.ventilationAdvice}
                  </p>
                  <button
                    type="button"
                    onClick={onOpenAssistant}
                    className="px-4 py-2 text-xs font-medium text-white bg-[#143D2B] hover:bg-[#0f2f21] rounded-lg whitespace-nowrap shrink-0 transition-colors"
                  >
                    Ask AI Advisor About Today
                  </button>
                </div>
              </div>
            </div>
          </section>

          {/* Pollutant Breakdown Grid */}
          <section aria-label="Pollutant measurements">
            <div className="flex flex-wrap items-baseline justify-between gap-2 mb-3">
              <h2 className="text-base font-semibold text-[#111c17]">Pollutant Breakdown</h2>
              <span className="text-xs text-slate-600">
                Hourly snapshot compared for reference against WHO 2021 guidelines (24h mean; 8h for O₃)
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
              {aqiData.pollutants.map((p) => {
                const whoStatus = describeWhoRatio(p.code, p.value);
                return (
                  <article
                    key={p.code}
                    className="rounded-xl border border-[#dce4df] bg-white p-4 flex flex-col justify-between"
                  >
                    <div>
                      <div className="flex items-baseline justify-between gap-2">
                        <h3 className="text-sm font-semibold text-[#111c17]">{p.label}</h3>
                        <span className="text-xs text-slate-600 font-mono">{p.unit}</span>
                      </div>
                      <p className="text-2xl font-bold font-mono tabular-nums text-[#143D2B] mt-2">
                        {p.value !== null ? p.value : '—'}
                      </p>
                      <p className="text-xs text-[#2E5E7A] font-medium mt-1">
                        WHO limit: {p.whoGuideline}
                      </p>
                      {whoStatus && (
                        <p
                          className={`text-xs font-medium mt-1 ${
                            whoStatus.isElevated ? 'text-amber-900' : 'text-emerald-900'
                          }`}
                        >
                          {whoStatus.text}
                        </p>
                      )}
                    </div>
                    <p className="text-xs text-slate-600 mt-3 leading-relaxed">{p.description}</p>
                  </article>
                );
              })}
            </div>
          </section>

          {/* 24-Hour Trajectory */}
          <AqiTrendChart points={aqiData.hourlyTrend} />
        </>
      )}
    </div>
  );
}
