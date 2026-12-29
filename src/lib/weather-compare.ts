import type { HistoricalEvent } from '@/types/event';
import { isFiniteNumber } from '@/lib/safe-url';

export type ComparisonMode = 'today' | 'this-year' | 'last-year' | 'recent-leap-year';

export interface ComparisonWeatherResult {
  mode: ComparisonMode;
  targetDate: string; // YYYY-MM-DD
  targetYear: number;
  labelKo: string; // e.g. "오늘 (2026년 12월 24일)" | "올해 같은 날 (2026년 3월 1일)" | "작년 같은 날 (2025년 12월 24일)"
  conditionLabel: string;
  wmoCode: number | null;
  tempMeanC: number | null;
  tempMinC: number | null;
  tempMaxC: number | null;
  precipMm: number | null;
  isCurrentLive: boolean;
  sourceName: string;
  sourceUrl: string;
}

const MEMORY_CACHE = new Map<string, ComparisonWeatherResult>();
const COMPARE_FETCH_TIMEOUT_MS = 9000;

async function fetchWithTimeout(
  url: string,
  signal?: AbortSignal,
  timeoutMs: number = COMPARE_FETCH_TIMEOUT_MS,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onUpstreamAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) {
      clearTimeout(timer);
      controller.abort();
    } else {
      signal.addEventListener('abort', onUpstreamAbort, { once: true });
    }
  }
  try {
    return await fetch(url, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onUpstreamAbort);
  }
}

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/** Return current KST date parts reliably in browser */
export function getKstTodayParts(now: Date = new Date()): {
  year: number;
  month: number;
  day: number;
  mmdd: string;
  iso: string;
} {
  const kst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  const year = kst.getUTCFullYear();
  const month = kst.getUTCMonth() + 1;
  const day = kst.getUTCDate();
  const mmdd = `${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const iso = `${year}-${mmdd}`;
  return { year, month, day, mmdd, iso };
}

export function wmoCodeToKoreanLabel(wmo: number | null | undefined): string {
  if (wmo === null || wmo === undefined) return '관측 확인';
  if (wmo === 0) return '맑음';
  if (wmo === 1 || wmo === 2) return '구름 조금';
  if (wmo === 3) return '흐림';
  if (wmo === 45 || wmo === 48) return '안개';
  if (wmo >= 51 && wmo <= 57) return '이슬비';
  if (wmo === 61 || wmo === 63 || wmo === 66) return '비';
  if (wmo === 65 || wmo === 67 || wmo === 82) return '폭우';
  if ((wmo >= 71 && wmo <= 77) || wmo === 85 || wmo === 86) return '눈';
  if (wmo === 80 || wmo === 81) return '소나기';
  if (wmo >= 95) return '뇌우';
  return '구름 많음';
}

/**
 * Determine the honest comparison date for a historical MM-DD:
 * - If forceToday = true OR mmdd === today's KST mmdd -> Today's live weather
 * - Else if mmdd has already passed this year -> This year's same date
 * - Else (future date this year) -> Last year's same date
 * - Handles Feb 29 cleanly by picking the most recent past leap year
 */
export function resolveComparisonTarget(
  mmdd: string,
  forceToday: boolean = false,
  now: Date = new Date(),
): {
  mode: ComparisonMode;
  targetYear: number;
  targetDate: string;
  labelKo: string;
  daysAgo: number;
} {
  const today = getKstTodayParts(now);
  const [m, d] = mmdd.split('-').map((n) => Number.parseInt(n, 10));

  if (forceToday || mmdd === today.mmdd) {
    return {
      mode: 'today',
      targetYear: today.year,
      targetDate: today.iso,
      labelKo: `오늘 (${today.year}년 ${today.month}월 ${today.day}일)`,
      daysAgo: 0,
    };
  }

  let targetYear = mmdd < today.mmdd ? today.year : today.year - 1;
  let mode: ComparisonMode = mmdd < today.mmdd ? 'this-year' : 'last-year';

  if (m === 2 && d === 29 && !isLeapYear(targetYear)) {
    while (!isLeapYear(targetYear) && targetYear > 1940) {
      targetYear -= 1;
    }
    mode = 'recent-leap-year';
  }

  const targetDate = `${targetYear}-${mmdd}`;
  const todayMs = Date.UTC(today.year, today.month - 1, today.day);
  const targetMs = Date.UTC(targetYear, m - 1, d);
  const daysAgo = Math.round((todayMs - targetMs) / (24 * 60 * 60 * 1000));

  const prefix =
    mode === 'this-year'
      ? '올해 같은 날'
      : mode === 'last-year'
        ? '작년 같은 날'
        : '최근 윤년 같은 날';

  return {
    mode,
    targetYear,
    targetDate,
    labelKo: `${prefix} (${targetYear}년 ${m}월 ${d}일)`,
    daysAgo,
  };
}

/** Extract single representative numeric °C for a historical event (null for documentary C/S-doc) */
export function getHistoricalNumericTemp(event: HistoricalEvent): number | null {
  const w = event.weather;
  if (!w || w.measurement === 'documentary') return null;
  if (isFiniteNumber(w.temp_c)) return w.temp_c;
  if (isFiniteNumber(w.temp_min_c) && isFiniteNumber(w.temp_max_c)) {
    return Number(((w.temp_min_c + w.temp_max_c) / 2).toFixed(1));
  }
  if (isFiniteNumber(w.temp_max_c)) return w.temp_max_c;
  if (isFiniteNumber(w.temp_min_c)) return w.temp_min_c;
  return null;
}

const VALID_COMPARISON_MODES = new Set<ComparisonMode>([
  'today',
  'this-year',
  'last-year',
  'recent-leap-year',
]);

function isNullableFiniteNumber(val: unknown): val is number | null {
  return val === null || isFiniteNumber(val);
}

function isValidComparisonResult(raw: unknown): raw is ComparisonWeatherResult {
  if (!raw || typeof raw !== 'object') return false;
  const r = raw as Record<string, unknown>;
  return (
    typeof r.mode === 'string' &&
    VALID_COMPARISON_MODES.has(r.mode as ComparisonMode) &&
    typeof r.targetDate === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(r.targetDate) &&
    isFiniteNumber(r.targetYear) &&
    typeof r.labelKo === 'string' &&
    typeof r.conditionLabel === 'string' &&
    isNullableFiniteNumber(r.wmoCode) &&
    isNullableFiniteNumber(r.tempMeanC) &&
    isNullableFiniteNumber(r.tempMinC) &&
    isNullableFiniteNumber(r.tempMaxC) &&
    isNullableFiniteNumber(r.precipMm) &&
    typeof r.isCurrentLive === 'boolean' &&
    typeof r.sourceName === 'string' &&
    typeof r.sourceUrl === 'string'
  );
}

function readSessionCache(key: string): ComparisonWeatherResult | null {
  if (MEMORY_CACHE.has(key)) return MEMORY_CACHE.get(key)!;
  try {
    const raw = window.sessionStorage.getItem(`hwa_cmp_${key}`);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isValidComparisonResult(parsed)) return null;
    MEMORY_CACHE.set(key, parsed);
    return parsed;
  } catch {
    return null;
  }
}

function writeSessionCache(key: string, value: ComparisonWeatherResult): void {
  MEMORY_CACHE.set(key, value);
  try {
    window.sessionStorage.setItem(`hwa_cmp_${key}`, JSON.stringify(value));
  } catch {
    // ignore storage quota errors
  }
}

function extractValidIsoDate(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? trimmed : null;
}

function formatIsoDateKo(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map((n) => Number.parseInt(n, 10));
  if (!y || !m || !d) return isoDate;
  return `${y}년 ${m}월 ${d}일`;
}

function buildComparisonLabel(
  mode: ComparisonMode,
  actualDate: string,
  expectedDate: string,
  isLocalToday: boolean = false,
): string {
  const dateKo = formatIsoDateKo(actualDate);
  if (mode === 'today') {
    return actualDate === expectedDate ? `오늘 (${dateKo})` : `현지 오늘 (${dateKo})`;
  }
  if (isLocalToday) {
    return `현지 오늘 (${dateKo})`;
  }
  const prefix =
    mode === 'this-year'
      ? '올해 같은 날'
      : mode === 'last-year'
        ? '작년 같은 날'
        : '최근 윤년 같은 날';
  return `${prefix} (${dateKo})`;
}

/**
 * Fetch real comparison weather from Open-Meteo (zero-server, keyless, CORS-enabled):
 * - Today or within last 7 days: Open-Meteo Forecast API (real-time / recent observed)
 * - Older dates (this year past / last year): Open-Meteo Historical Archive API (ERA5)
 * Always labels using the actual local date returned in `daily.time` to prevent KST/local mismatches.
 */
export async function fetchComparisonWeather(
  lat: number,
  lng: number,
  mmdd: string,
  options: { forceToday?: boolean; signal?: AbortSignal } = {},
): Promise<ComparisonWeatherResult | null> {
  const target = resolveComparisonTarget(mmdd, Boolean(options.forceToday));
  const latKey = lat.toFixed(2);
  const lngKey = lng.toFixed(2);
  const cacheKey = `${target.mode}_${target.targetDate}_${latKey}_${lngKey}`;

  const cached = readSessionCache(cacheKey);
  if (cached) return cached;

  try {
    if (target.mode === 'today') {
      const url =
        `https://api.open-meteo.com/v1/forecast` +
        `?latitude=${lat.toFixed(4)}&longitude=${lng.toFixed(4)}` +
        `&current=temperature_2m,weather_code` +
        `&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum` +
        `&timezone=auto&forecast_days=1`;
      const res = await fetchWithTimeout(url, options.signal);
      if (!res.ok) return null;
      const data = await res.json();
      const actualDate = extractValidIsoDate(data?.daily?.time?.[0]) ?? target.targetDate;
      const actualYear = Number.parseInt(actualDate.slice(0, 4), 10) || target.targetYear;
      const curTemp = typeof data?.current?.temperature_2m === 'number' && Number.isFinite(data.current.temperature_2m)
        ? data.current.temperature_2m
        : null;
      const curWmo =
        typeof data?.current?.weather_code === 'number' && Number.isFinite(data.current.weather_code)
          ? data.current.weather_code
          : typeof data?.daily?.weather_code?.[0] === 'number' && Number.isFinite(data.daily.weather_code[0])
            ? data.daily.weather_code[0]
            : null;
      const tMin = typeof data?.daily?.temperature_2m_min?.[0] === 'number' && Number.isFinite(data.daily.temperature_2m_min[0])
        ? data.daily.temperature_2m_min[0]
        : null;
      const tMax = typeof data?.daily?.temperature_2m_max?.[0] === 'number' && Number.isFinite(data.daily.temperature_2m_max[0])
        ? data.daily.temperature_2m_max[0]
        : null;
      const prcp = typeof data?.daily?.precipitation_sum?.[0] === 'number' && Number.isFinite(data.daily.precipitation_sum[0])
        ? data.daily.precipitation_sum[0]
        : null;

      const mean =
        curTemp !== null
          ? Number(curTemp.toFixed(1))
          : tMin !== null && tMax !== null
            ? Number(((tMin + tMax) / 2).toFixed(1))
            : null;
      if (mean === null && tMin === null && tMax === null && curWmo === null) return null;

      const result: ComparisonWeatherResult = {
        mode: 'today',
        targetDate: actualDate,
        targetYear: actualYear,
        labelKo: buildComparisonLabel('today', actualDate, target.targetDate, true),
        conditionLabel: wmoCodeToKoreanLabel(curWmo),
        wmoCode: curWmo,
        tempMeanC: mean,
        tempMinC: tMin !== null ? Number(tMin.toFixed(1)) : null,
        tempMaxC: tMax !== null ? Number(tMax.toFixed(1)) : null,
        precipMm: prcp !== null ? Number(Math.max(0, prcp).toFixed(1)) : null,
        isCurrentLive: true,
        sourceName: 'Open-Meteo 실시간 기상',
        sourceUrl: url,
      };
      writeSessionCache(cacheKey, result);
      return result;
    }

    // Recent past (1~7 days ago): ERA5 archive has ~5-day latency, so use Forecast API past_days
    if (target.daysAgo >= 1 && target.daysAgo <= 7) {
      const url =
        `https://api.open-meteo.com/v1/forecast` +
        `?latitude=${lat.toFixed(4)}&longitude=${lng.toFixed(4)}` +
        `&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum` +
        `&past_days=${Math.min(12, target.daysAgo + 2)}&forecast_days=1&timezone=auto`;
      const res = await fetchWithTimeout(url, options.signal);
      if (!res.ok) return null;
      const data = await res.json();
      const times: string[] = Array.isArray(data?.daily?.time) ? data.daily.time : [];
      const idx = times.indexOf(target.targetDate);
      if (idx === -1) return null;

      const actualDate = extractValidIsoDate(times[idx]) ?? target.targetDate;
      const actualYear = Number.parseInt(actualDate.slice(0, 4), 10) || target.targetYear;
      const isLocalToday = idx === times.length - 1;
      const wmo = typeof data.daily.weather_code?.[idx] === 'number' && Number.isFinite(data.daily.weather_code[idx])
        ? data.daily.weather_code[idx]
        : null;
      const tMin = typeof data.daily.temperature_2m_min?.[idx] === 'number' && Number.isFinite(data.daily.temperature_2m_min[idx])
        ? data.daily.temperature_2m_min[idx]
        : null;
      const tMax = typeof data.daily.temperature_2m_max?.[idx] === 'number' && Number.isFinite(data.daily.temperature_2m_max[idx])
        ? data.daily.temperature_2m_max[idx]
        : null;
      const prcp = typeof data.daily.precipitation_sum?.[idx] === 'number' && Number.isFinite(data.daily.precipitation_sum[idx])
        ? data.daily.precipitation_sum[idx]
        : null;
      const mean = tMin !== null && tMax !== null ? Number(((tMin + tMax) / 2).toFixed(1)) : null;
      if (mean === null && tMin === null && tMax === null && wmo === null) return null;

      const result: ComparisonWeatherResult = {
        mode: target.mode,
        targetDate: actualDate,
        targetYear: actualYear,
        labelKo: buildComparisonLabel(target.mode, actualDate, target.targetDate, isLocalToday),
        conditionLabel: wmoCodeToKoreanLabel(wmo),
        wmoCode: wmo,
        tempMeanC: mean,
        tempMinC: tMin !== null ? Number(tMin.toFixed(1)) : null,
        tempMaxC: tMax !== null ? Number(tMax.toFixed(1)) : null,
        precipMm: prcp !== null ? Number(Math.max(0, prcp).toFixed(1)) : null,
        isCurrentLive: false,
        sourceName: 'Open-Meteo 최근 기상 기록',
        sourceUrl: url,
      };
      writeSessionCache(cacheKey, result);
      return result;
    }

    // Standard archive lookup (this year past or last year)
    const url =
      `https://archive-api.open-meteo.com/v1/archive` +
      `?latitude=${lat.toFixed(4)}&longitude=${lng.toFixed(4)}` +
      `&start_date=${target.targetDate}&end_date=${target.targetDate}` +
      `&daily=weather_code,temperature_2m_mean,temperature_2m_max,temperature_2m_min,precipitation_sum` +
      `&timezone=auto`;
    const res = await fetchWithTimeout(url, options.signal);
    if (!res.ok) return null;
    const data = await res.json();
    const daily = data?.daily;
    if (!daily) return null;

    const actualDate = extractValidIsoDate(daily.time?.[0]) ?? target.targetDate;
    const actualYear = Number.parseInt(actualDate.slice(0, 4), 10) || target.targetYear;
    const wmo = typeof daily.weather_code?.[0] === 'number' && Number.isFinite(daily.weather_code[0])
      ? daily.weather_code[0]
      : null;
    const tMean = typeof daily.temperature_2m_mean?.[0] === 'number' && Number.isFinite(daily.temperature_2m_mean[0])
      ? daily.temperature_2m_mean[0]
      : null;
    const tMin = typeof daily.temperature_2m_min?.[0] === 'number' && Number.isFinite(daily.temperature_2m_min[0])
      ? daily.temperature_2m_min[0]
      : null;
    const tMax = typeof daily.temperature_2m_max?.[0] === 'number' && Number.isFinite(daily.temperature_2m_max[0])
      ? daily.temperature_2m_max[0]
      : null;
    const prcp = typeof daily.precipitation_sum?.[0] === 'number' && Number.isFinite(daily.precipitation_sum[0])
      ? daily.precipitation_sum[0]
      : null;

    const mean =
      tMean !== null
        ? Number(tMean.toFixed(1))
        : tMin !== null && tMax !== null
          ? Number(((tMin + tMax) / 2).toFixed(1))
          : null;
    if (mean === null && tMin === null && tMax === null && wmo === null) return null;

    const result: ComparisonWeatherResult = {
      mode: target.mode,
      targetDate: actualDate,
      targetYear: actualYear,
      labelKo: buildComparisonLabel(target.mode, actualDate, target.targetDate),
      conditionLabel: wmoCodeToKoreanLabel(wmo),
      wmoCode: wmo,
      tempMeanC: mean,
      tempMinC: tMin !== null ? Number(tMin.toFixed(1)) : null,
      tempMaxC: tMax !== null ? Number(tMax.toFixed(1)) : null,
      precipMm: prcp !== null ? Number(Math.max(0, prcp).toFixed(1)) : null,
      isCurrentLive: false,
      sourceName: 'Open-Meteo · ERA5 최근 기록',
      sourceUrl: url,
    };
    writeSessionCache(cacheKey, result);
    return result;
  } catch {
    return null;
  }
}
