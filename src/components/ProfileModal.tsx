import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import type { CommuteMode, HouseholdGroup, HouseholdProfile } from '../types.ts';
import { clampNumber, COMMUTE_LIMITS } from '../utils/airQualityHelpers.ts';

interface ProfileModalProps {
  isOpen: boolean;
  profile: HouseholdProfile;
  onSave: (next: HouseholdProfile) => void;
  onClose: () => void;
}

export function ProfileModal({ isOpen, profile, onSave, onClose }: ProfileModalProps) {
  const [draft, setDraft] = useState<HouseholdProfile>(profile);
  const [sizeInput, setSizeInput] = useState<string>(String(profile.householdSize));
  const [distanceInput, setDistanceInput] = useState<string>(String(profile.dailyCommuteKm));
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    setDraft(profile);
    setSizeInput(String(profile.householdSize));
    setDistanceInput(String(profile.dailyCommuteKm));
  }, [profile, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    previousFocusRef.current = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const focusTimer = window.setTimeout(() => {
      const firstInput = dialogRef.current?.querySelector<HTMLElement>('input, select, button');
      firstInput?.focus();
    }, 0);

    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
        return;
      }
      if (e.key === 'Tab' && dialogRef.current) {
        const focusables = dialogRef.current.querySelectorAll<HTMLElement>(
          'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', handleKey);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener('keydown', handleKey);
      document.body.style.overflow = prevOverflow;
      previousFocusRef.current?.focus();
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsedSize = sizeInput.trim() === '' ? 1 : Number(sizeInput);
    const parsedDist = distanceInput.trim() === '' ? 0 : Number(distanceInput);
    onSave({
      ...draft,
      defaultCity: draft.defaultCity.trim() || 'New Delhi',
      householdSize: Number.isFinite(parsedSize)
        ? clampNumber(
            Math.round(parsedSize),
            COMMUTE_LIMITS.MIN_HOUSEHOLD_SIZE,
            COMMUTE_LIMITS.MAX_HOUSEHOLD_SIZE
          )
        : COMMUTE_LIMITS.MIN_HOUSEHOLD_SIZE,
      dailyCommuteKm: Number.isFinite(parsedDist)
        ? clampNumber(Math.round(parsedDist * 10) / 10, COMMUTE_LIMITS.MIN_KM, COMMUTE_LIMITS.MAX_KM)
        : 0,
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="profile-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={dialogRef}
        className="w-full max-w-lg rounded-xl border border-[#dce4df] bg-white p-6 shadow-xl max-h-[90vh] overflow-y-auto"
      >
        <div className="flex items-start justify-between gap-4 pb-4 border-b border-[#eef2f0]">
          <div>
            <h2 id="profile-modal-title" className="text-lg font-semibold text-[#111c17]">
              Household & Lifestyle Profile
            </h2>
            <p className="text-xs text-slate-600 mt-1">
              Personalizes AI guidance, daily planner schedules, and commute defaults. Stored locally in your browser.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close household profile modal"
            className="p-2 rounded-lg text-slate-600 hover:text-[#111c17] hover:bg-slate-100 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#143D2B]"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="profile-city" className="block text-xs font-medium text-slate-700 mb-1.5">
                Default City
              </label>
              <input
                id="profile-city"
                type="text"
                maxLength={80}
                value={draft.defaultCity}
                onChange={(e) => setDraft((prev) => ({ ...prev, defaultCity: e.target.value }))}
                placeholder="e.g., New Delhi, Lahore, London"
                className="w-full rounded-lg border border-[#dce4df] bg-white px-3 py-2 text-sm text-[#111c17] focus:border-[#143D2B]"
              />
            </div>

            <div>
              <label htmlFor="profile-size" className="block text-xs font-medium text-slate-700 mb-1.5">
                Household Members
              </label>
              <input
                id="profile-size"
                type="number"
                min={1}
                max={20}
                value={sizeInput}
                onChange={(e) => setSizeInput(e.target.value)}
                className="w-full rounded-lg border border-[#dce4df] bg-white px-3 py-2 text-sm font-mono tabular-nums text-[#111c17] focus:border-[#143D2B]"
              />
            </div>
          </div>

          <div>
            <label htmlFor="profile-group" className="block text-xs font-medium text-slate-700 mb-1.5">
              Primary Vulnerability Focus
            </label>
            <select
              id="profile-group"
              value={draft.householdGroup}
              onChange={(e) =>
                setDraft((prev) => ({ ...prev, householdGroup: e.target.value as HouseholdGroup }))
              }
              className="w-full rounded-lg border border-[#dce4df] bg-white px-3 py-2 text-sm text-[#111c17] focus:border-[#143D2B]"
            >
              <option value="general">General Urban Household</option>
              <option value="children">Family with Infants / School-Age Children</option>
              <option value="older_adults">Household with Older Adults (65+)</option>
              <option value="respiratory_sensitive">Asthma / COPD / Cardiac Sensitivity</option>
              <option value="outdoor_worker">Frequent Outdoor Commuter or Worker</option>
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="profile-commute" className="block text-xs font-medium text-slate-700 mb-1.5">
                Current Primary Commute
              </label>
              <select
                id="profile-commute"
                value={draft.primaryCommute}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, primaryCommute: e.target.value as CommuteMode }))
                }
                className="w-full rounded-lg border border-[#dce4df] bg-white px-3 py-2 text-sm text-[#111c17] focus:border-[#143D2B]"
              >
                <option value="private_car_petrol">Private Car (Petrol)</option>
                <option value="private_car_diesel">Private Car (Diesel)</option>
                <option value="private_car_ev">Private Car (Electric)</option>
                <option value="bus">Public Bus</option>
                <option value="metro">Metro / Urban Rail</option>
                <option value="bicycle">Bicycle</option>
                <option value="walking">Walking</option>
              </select>
            </div>

            <div>
              <label htmlFor="profile-distance" className="block text-xs font-medium text-slate-700 mb-1.5">
                One-Way Commute (km)
              </label>
              <input
                id="profile-distance"
                type="number"
                min={COMMUTE_LIMITS.MIN_KM}
                max={COMMUTE_LIMITS.MAX_KM}
                step={0.5}
                value={distanceInput}
                onChange={(e) => setDistanceInput(e.target.value)}
                className="w-full rounded-lg border border-[#dce4df] bg-white px-3 py-2 text-sm font-mono tabular-nums text-[#111c17] focus:border-[#143D2B]"
              />
            </div>
          </div>

          <label className="flex items-start gap-3 rounded-lg border border-[#dce4df] bg-[#f6f8f7] p-3 cursor-pointer">
            <input
              type="checkbox"
              checked={draft.hasAsthmaOrSensitivity}
              onChange={(e) =>
                setDraft((prev) => ({ ...prev, hasAsthmaOrSensitivity: e.target.checked }))
              }
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#143D2B] focus:ring-[#143D2B]"
            />
            <span className="text-xs text-slate-700 leading-relaxed">
              Include heightened precautions for asthma, allergies, pregnancy, or cardiovascular sensitivity in AI advice.
            </span>
          </label>

          <div>
            <label htmlFor="profile-notes" className="block text-xs font-medium text-slate-700 mb-1.5">
              Home & Routine Notes (optional)
            </label>
            <textarea
              id="profile-notes"
              rows={2}
              maxLength={300}
              value={draft.notes}
              onChange={(e) => setDraft((prev) => ({ ...prev, notes: e.target.value }))}
              placeholder="e.g., School drop-off at 8 AM, ground-floor apartment near highway, gas stove."
              className="w-full rounded-lg border border-[#dce4df] bg-white px-3 py-2 text-sm text-[#111c17] focus:border-[#143D2B]"
            />
          </div>

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-[#eef2f0]">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 rounded-lg transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-5 py-2 text-sm font-medium text-white bg-[#143D2B] hover:bg-[#0f2f21] rounded-lg transition-colors"
            >
              Save Profile
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
