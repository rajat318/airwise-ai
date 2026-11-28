import type { AqiCategoryInfo } from '../types.ts';

export function classifyUsAqi(aqi: number | null): AqiCategoryInfo {
  if (aqi === null || Number.isNaN(aqi)) {
    return {
      key: 'moderate',
      label: 'Unavailable',
      rangeLabel: 'No AQI',
      precaution:
        'Air quality index is unavailable for this reading. Review individual particulate values if shown.',
      outdoorAdvice:
        'Verify local monitoring station advisories before strenuous outdoor exercise.',
      maskAdvice: 'Carry a well-fitted N95/KF94 mask if winter haze is visible.',
      ventilationAdvice: 'Observe local visibility and odor before opening windows.',
      textClass: 'text-slate-700',
      surfaceClass: 'bg-slate-50',
      borderClass: 'border-slate-200',
      indicatorHex: '#64748B',
    };
  }

  if (aqi <= 50) {
    return {
      key: 'good',
      label: 'Good',
      rangeLabel: '0–50 US AQI',
      precaution: 'Air quality poses little or no health risk for most households.',
      outdoorAdvice:
        'Normal outdoor activity and commuting are safe for children and older adults.',
      maskAdvice: 'No respirator needed for general outdoor activity.',
      ventilationAdvice: 'Cross-ventilate rooms for 15–20 minutes to refresh indoor air.',
      textClass: 'text-emerald-900',
      surfaceClass: 'bg-emerald-50',
      borderClass: 'border-emerald-200',
      indicatorHex: '#16A34A',
    };
  }

  if (aqi <= 100) {
    return {
      key: 'moderate',
      label: 'Moderate',
      rangeLabel: '51–100 US AQI',
      precaution:
        'Acceptable air quality, though unusually sensitive individuals should monitor symptoms.',
      outdoorAdvice:
        'Outdoor play is fine; people with asthma should keep reliever medication handy.',
      maskAdvice: 'Optional for sensitive commuters near heavy traffic corridors.',
      ventilationAdvice:
        'Ventilate during midday hours when winter inversion typically weakens.',
      textClass: 'text-amber-900',
      surfaceClass: 'bg-amber-50',
      borderClass: 'border-amber-200',
      indicatorHex: '#CA8A04',
    };
  }

  if (aqi <= 150) {
    return {
      key: 'sensitive',
      label: 'Unhealthy for Sensitive Groups',
      rangeLabel: '101–150 US AQI',
      precaution:
        'Children, older adults, and anyone with asthma, COPD, or heart conditions may experience irritation.',
      outdoorAdvice:
        'Reduce prolonged or heavy outdoor exertion; prefer midday breaks over early-morning rush hours.',
      maskAdvice:
        'Sensitive groups and cyclists should wear a well-fitted N95/KF94 mask outdoors.',
      ventilationAdvice:
        'Limit open windows near busy roads; use kitchen exhaust and HEPA filtration indoors.',
      textClass: 'text-orange-950',
      surfaceClass: 'bg-orange-50',
      borderClass: 'border-orange-200',
      indicatorHex: '#D97706',
    };
  }

  if (aqi <= 200) {
    return {
      key: 'unhealthy',
      label: 'Unhealthy',
      rangeLabel: '151–200 US AQI',
      precaution:
        'Everyone may begin to experience respiratory irritation; sensitive groups face heightened risk.',
      outdoorAdvice:
        'Move vigorous exercise indoors. Keep children’s outdoor recess brief and low-intensity.',
      maskAdvice: 'Wear a certified N95/KN95/KF94 respirator for all outdoor commutes.',
      ventilationAdvice:
        'Keep windows closed during smog peaks; run indoor air filtration continuously.',
      textClass: 'text-red-950',
      surfaceClass: 'bg-red-50',
      borderClass: 'border-red-200',
      indicatorHex: '#DC2626',
    };
  }

  if (aqi <= 300) {
    return {
      key: 'very_unhealthy',
      label: 'Very Unhealthy',
      rangeLabel: '201–300 US AQI',
      precaution:
        'Health alert: significant risk of respiratory and cardiovascular strain across all age groups.',
      outdoorAdvice:
        'Avoid outdoor exertion. Defer non-essential errands and choose enclosed public transit if travel is mandatory.',
      maskAdvice:
        'Mandatory well-sealed N95/P2 respirator outdoors; check nose-bridge seal.',
      ventilationAdvice:
        'Seal window drafts with weatherstripping/towels and run HEPA or DIY box-fan filtration.',
      textClass: 'text-rose-950',
      surfaceClass: 'bg-rose-50',
      borderClass: 'border-rose-300',
      indicatorHex: '#991B1B',
    };
  }

  return {
    key: 'hazardous',
    label: 'Hazardous',
    rangeLabel: '301+ US AQI',
    precaution:
      'Emergency conditions of severe winter smog. Entire population is likely to be affected.',
    outdoorAdvice: 'Remain indoors with filtered air. Avoid all outdoor physical activity.',
    maskAdvice:
      'Fitted N95/FFP2 respirator required for any unavoidable brief exposure.',
    ventilationAdvice:
      'Keep all exterior doors and windows sealed; avoid frying, incense, or candle burning indoors.',
    textClass: 'text-rose-950',
    surfaceClass: 'bg-rose-100',
    borderClass: 'border-rose-400',
    indicatorHex: '#7F1D1D',
  };
}
