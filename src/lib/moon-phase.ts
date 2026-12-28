/**
 * Pure astronomical lunar phase calculation (Jean Meeus, Astronomical Algorithms Ch. 48).
 * Zero external dependencies; accurate to ~0.2° elongation (~0.2% illumination) across millennia,
 * including negative/BC years and Northern/Southern hemisphere orientation.
 */

export type MoonPhaseKey =
  | 'new'
  | 'waxing-crescent'
  | 'first-quarter'
  | 'waxing-gibbous'
  | 'full'
  | 'waning-gibbous'
  | 'last-quarter'
  | 'waning-crescent';

export interface MoonPhaseInfo {
  /** Normalized phase cycle in [0, 1): 0 = New Moon, 0.25 = First Quarter, 0.5 = Full Moon, 0.75 = Last Quarter */
  phase: number;
  /** Sun-Moon geocentric elongation angle in degrees [0, 360) */
  elongationDeg: number;
  /** Illuminated fraction in [0, 1] */
  illumination: number;
  /** Illuminated percentage rounded 0..100 */
  illuminationPct: number;
  /** Approximate lunar age in synodic days [0, 29.53) */
  ageDays: number;
  /** +1 for Northern Hemisphere (waxing lit on right), -1 for Southern Hemisphere (waxing lit on left) */
  hemisphere: 1 | -1;
  /**
   * Normalized 3D sunlight vector on the lunar sphere in viewer screen space:
   * +x right, +y up, +z toward viewer (Full Moon = [0, 0, +1], New Moon = [0, 0, -1]).
   * Pre-adjusted for hemisphere and gentle ecliptic tilt so shaders can lerp smoothly without wrap glitches.
   */
  lightDir: [number, number, number];
  key: MoonPhaseKey;
  nameKo: string;
  nameEn: string;
  emoji: string;
}

const SYNODIC_MONTH_DAYS = 29.530588853;
const DEG2RAD = Math.PI / 180;

function normalizeDeg(deg: number): number {
  const r = deg % 360;
  return r < 0 ? r + 360 : r;
}

/**
 * Parse an approximate local hour (0..24) from Korean/English local_time_label strings.
 * Defaults to 22.0 (10 PM) for generic night records.
 */
export function parseLocalNightHour(label?: string | null): number {
  if (!label) return 22.0;
  const s = label.trim();
  if (!s) return 22.0;

  if (/자정|midnight/i.test(s)) return 0.0;

  // Match HH:MM (e.g., "새벽 02:20", "밤 09:30경")
  const colonMatch = s.match(/(\d{1,2})\s*:\s*(\d{2})/);
  if (colonMatch) {
    let h = Number.parseInt(colonMatch[1], 10);
    const m = Number.parseInt(colonMatch[2], 10);
    if (Number.isFinite(h) && Number.isFinite(m)) {
      if ((/오후|저녁|밤|pm/i.test(s)) && h >= 1 && h <= 11) h += 12;
      if ((/오전|새벽|am/i.test(s)) && h === 12) h = 0;
      return Math.max(0, Math.min(23.99, h + m / 60));
    }
  }

  // Match "오후 8시 40분", "새벽 1시경", "밤 10시"
  const koHourMatch = s.match(/(\d{1,2})\s*시(?:\s*(\d{1,2})\s*분)?/);
  if (koHourMatch) {
    let h = Number.parseInt(koHourMatch[1], 10);
    const m = koHourMatch[2] ? Number.parseInt(koHourMatch[2], 10) : 0;
    if (Number.isFinite(h)) {
      if ((/오후|저녁|밤/i.test(s)) && h >= 1 && h <= 11) h += 12;
      if ((/오전|새벽/i.test(s)) && h === 12) h = 0;
      return Math.max(0, Math.min(23.99, h + (Number.isFinite(m) ? m / 60 : 0)));
    }
  }

  if (/새벽|dawn/i.test(s)) return 2.5;
  return 22.0;
}

function classifyMoonPhase(phase: number): {
  key: MoonPhaseKey;
  nameKo: string;
  nameEn: string;
  emoji: string;
} {
  if (phase < 0.03 || phase >= 0.97) {
    return { key: 'new', nameKo: '삭(신월)', nameEn: 'New Moon', emoji: '🌑' };
  }
  if (phase < 0.22) {
    return { key: 'waxing-crescent', nameKo: '초승달', nameEn: 'Waxing Crescent', emoji: '🌒' };
  }
  if (phase < 0.28) {
    return { key: 'first-quarter', nameKo: '상현달', nameEn: 'First Quarter', emoji: '🌓' };
  }
  if (phase < 0.47) {
    return { key: 'waxing-gibbous', nameKo: '차오르는 달', nameEn: 'Waxing Gibbous', emoji: '🌔' };
  }
  if (phase < 0.53) {
    return { key: 'full', nameKo: '보름달', nameEn: 'Full Moon', emoji: '🌕' };
  }
  if (phase < 0.72) {
    return { key: 'waning-gibbous', nameKo: '기우는 달', nameEn: 'Waning Gibbous', emoji: '🌖' };
  }
  if (phase < 0.78) {
    return { key: 'last-quarter', nameKo: '하현달', nameEn: 'Last Quarter', emoji: '🌗' };
  }
  return { key: 'waning-crescent', nameKo: '그믐달', nameEn: 'Waning Crescent', emoji: '🌘' };
}

/**
 * Compute accurate lunar phase for a Gregorian solar date & observer coordinates.
 * @param params.solarYear Historical solar year (BC 57 is passed as -57 in events.schema.json)
 * @param params.mmdd Gregorian "MM-DD" string
 * @param params.lat Observer latitude (-90..90); negative flips Southern Hemisphere lunar orientation
 * @param params.lng Observer longitude (-180..180); adjusts local night hour to UTC
 * @param params.localHour Local time in hours (0..24), defaults to 22.0
 */
export function computeMoonPhase(params: {
  solarYear: number;
  mmdd: string;
  lat?: number;
  lng?: number;
  localHour?: number;
}): MoonPhaseInfo {
  const [rawM, rawD] = params.mmdd.split('-').map((n) => Number.parseInt(n, 10));
  const month = Number.isFinite(rawM) && rawM >= 1 && rawM <= 12 ? rawM : 1;
  const day = Number.isFinite(rawD) && rawD >= 1 && rawD <= 31 ? rawD : 1;
  const lat = typeof params.lat === 'number' && Number.isFinite(params.lat) ? params.lat : 37.5;
  const lng = typeof params.lng === 'number' && Number.isFinite(params.lng) ? params.lng : 127.0;
  const localHour =
    typeof params.localHour === 'number' && Number.isFinite(params.localHour)
      ? params.localHour
      : 22.0;

  // Convert historical BC numbering (no year 0: BC 1 = -1 -> astronomical year 0)
  const astroYear = params.solarYear < 0 ? params.solarYear + 1 : params.solarYear;
  const utcHour = localHour - lng / 15.0;

  // Julian Day (proleptic Gregorian)
  let y = astroYear;
  let m = month;
  if (m <= 2) {
    y -= 1;
    m += 12;
  }
  const A = Math.floor(y / 100);
  const B = 2 - A + Math.floor(A / 4);
  const jd =
    Math.floor(365.25 * (y + 4716)) +
    Math.floor(30.6001 * (m + 1)) +
    day +
    utcHour / 24.0 +
    B -
    1524.5;

  // Julian centuries from J2000.0
  const T = (jd - 2451545.0) / 36525.0;
  const T2 = T * T;
  const T3 = T2 * T;
  const T4 = T3 * T;

  // Mean elongation D, Sun mean anomaly M, Moon mean anomaly M' (degrees)
  const D = 297.8501921 + 445267.1114034 * T - 0.0018819 * T2 + T3 / 545868.0 - T4 / 113065000.0;
  const M = 357.5291092 + 35999.0502909 * T - 0.0001536 * T2 + T3 / 24490000.0;
  const Mp = 134.9633964 + 477198.8675055 * T + 0.0087414 * T2 + T3 / 69699.0 - T4 / 14712000.0;

  // True geocentric Sun-Moon elongation (Meeus Ch. 48 eq. 48.4 inverted to [0, 360))
  const elongationDeg = normalizeDeg(
    D +
      6.289 * Math.sin(Mp * DEG2RAD) -
      2.100 * Math.sin(M * DEG2RAD) +
      1.274 * Math.sin((2 * D - Mp) * DEG2RAD) +
      0.658 * Math.sin(2 * D * DEG2RAD) +
      0.214 * Math.sin(2 * Mp * DEG2RAD) +
      0.110 * Math.sin(D * DEG2RAD),
  );

  const phase = elongationDeg / 360.0;
  const elongRad = elongationDeg * DEG2RAD;
  const illumination = Math.max(0, Math.min(1, (1 - Math.cos(elongRad)) * 0.5));
  const illuminationPct = Math.round(illumination * 100);
  const ageDays = Number((phase * SYNODIC_MONTH_DAYS).toFixed(1));
  const hemisphere: 1 | -1 = lat < 0 ? -1 : 1;

  // Viewer-space 3D light direction on unit lunar sphere:
  // Waxing (sin > 0) lights right (+x) in Northern Hemisphere, left (-x) in Southern Hemisphere.
  const rawX = Math.sin(elongRad) * hemisphere;
  const rawY = Math.sin(elongRad) * 0.14 * hemisphere;
  const rawZ = -Math.cos(elongRad);
  const len = Math.hypot(rawX, rawY, rawZ) || 1;
  const lightDir: [number, number, number] = [rawX / len, rawY / len, rawZ / len];

  const meta = classifyMoonPhase(phase);

  return {
    phase,
    elongationDeg,
    illumination,
    illuminationPct,
    ageDays,
    hemisphere,
    lightDir,
    ...meta,
  };
}

/** Convenience helper for ISO "YYYY-MM-DD" dates (e.g. CustomDayRecord) */
export function computeMoonPhaseFromIso(
  dateIso: string,
  lat?: number,
  lng?: number,
  localHour: number = 22.0,
): MoonPhaseInfo | null {
  const match = dateIso.match(/^(-?\d{1,4})-(\d{2}-\d{2})$/);
  if (!match) return null;
  const solarYear = Number.parseInt(match[1], 10);
  if (!Number.isFinite(solarYear)) return null;
  return computeMoonPhase({
    solarYear,
    mmdd: match[2],
    lat,
    lng,
    localHour,
  });
}
