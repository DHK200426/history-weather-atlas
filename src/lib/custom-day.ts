import type { CardTone, ConditionCode, HistoricalEvent, TimeOfDay } from '@/types/event';
import { getKstTodayParts, wmoCodeToKoreanLabel } from '@/lib/weather-compare';
import { isFiniteNumber } from '@/lib/safe-url';

export const CUSTOM_DAYS_STORAGE_KEY = 'hwa-custom-days';
export const DEFAULT_CUSTOM_TITLE = '나의 특별한 날';
export const MIN_ARCHIVE_DATE = '1940-01-01';
const MAX_SAVED_CUSTOM_DAYS = 20;

export interface CitySearchResult {
  id: number;
  name: string;
  country: string;
  admin1?: string;
  latitude: number;
  longitude: number;
  countryCode?: string;
}

export type CustomTimeSlot = 'dawn' | 'day' | 'dusk' | 'night';

export interface CustomHourlySlotWeather {
  slot: CustomTimeSlot;
  timeLabel: string; // e.g. "05:44", "14:00", "18:52", "22:00"
  conditionCode: ConditionCode;
  label: string;
  wmoCode: number | null;
  tempC: number | null;
  cloudCoverPct: number | null;
  precipMm: number | null;
  windKmh: number | null;
}

export interface CustomDayWeather {
  conditionCode: ConditionCode;
  label: string;
  wmoCode: number | null;
  tempMeanC: number | null;
  tempMinC: number | null;
  tempMaxC: number | null;
  precipMm: number | null;
  windKmhMax: number | null;
  stationDistanceKm: number | null;
  sourceUrl: string;
  sourceName?: string | null;
  resolvedDate?: string | null;
  sunrise?: string | null;
  sunset?: string | null;
  hourlySlots?: Partial<Record<CustomTimeSlot, CustomHourlySlotWeather>>;
}

export interface CustomDayRecord {
  id: string;
  title: string;
  date: string; // YYYY-MM-DD
  city: string;
  country: string;
  lat: number;
  lon: number;
  weather: CustomDayWeather;
  createdAt: string;
}

export interface CustomShareParams {
  date: string;
  lat: number;
  lon: number;
  city: string;
  title: string;
}

/** Yesterday in KST (YYYY-MM-DD) — latest selectable date for Open-Meteo Archive API */
export function getYesterdayKstIso(now: Date = new Date()): string {
  const today = getKstTodayParts(now);
  const utc = new Date(Date.UTC(today.year, today.month - 1, today.day - 1));
  const y = utc.getUTCFullYear();
  const m = String(utc.getUTCMonth() + 1).padStart(2, '0');
  const d = String(utc.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Validate custom date strictly against 1940-01-01 .. yesterday(KST) */
export function validateCustomDate(
  dateIso: string,
  now: Date = new Date(),
): { ok: true } | { ok: false; message: string } {
  const trimmed = dateIso.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return { ok: false, message: '날짜를 선택해 주세요.' };
  }
  const [y, m, d] = trimmed.split('-').map((n) => Number.parseInt(n, 10));
  const check = new Date(Date.UTC(y, m - 1, d));
  if (
    check.getUTCFullYear() !== y ||
    check.getUTCMonth() + 1 !== m ||
    check.getUTCDate() !== d
  ) {
    return { ok: false, message: '존재하지 않는 날짜입니다.' };
  }
  if (y < 1940 || trimmed < MIN_ARCHIVE_DATE) {
    return { ok: false, message: '실측 지원은 1940년부터입니다.' };
  }
  const yesterdayIso = getYesterdayKstIso(now);
  if (trimmed > yesterdayIso) {
    return { ok: false, message: '오늘이나 미래 날짜는 선택할 수 없습니다. 어제까지 선택해 주세요.' };
  }
  return { ok: true };
}

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371.0088;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return Number((2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))).toFixed(1));
}

export function wmoCodeToConditionCode(wmo: number | null | undefined): ConditionCode {
  if (wmo === null || wmo === undefined || !Number.isFinite(wmo)) return 'unknown';
  if (wmo === 0) return 'clear';
  if (wmo === 1 || wmo === 2) return 'partly-cloudy';
  if (wmo === 3) return 'overcast';
  if (wmo === 45 || wmo === 48) return 'fog';
  if (wmo >= 51 && wmo <= 57) return 'drizzle';
  if (wmo === 61 || wmo === 63 || wmo === 66) return 'rain';
  if (wmo === 65 || wmo === 67 || wmo === 82) return 'heavy-rain';
  if ((wmo >= 71 && wmo <= 77) || wmo === 85 || wmo === 86) return 'snow';
  if (wmo === 80 || wmo === 81) return 'shower';
  if (wmo >= 95) return 'thunderstorm';
  return 'overcast';
}

function inferTone(condition: ConditionCode, tempMeanC: number | null): CardTone {
  const isCold = isFiniteNumber(tempMeanC) && tempMeanC <= 5;
  switch (condition) {
    case 'clear':
      return isCold ? 'clear-cold' : 'clear-mild';
    case 'partly-cloudy':
    case 'overcast':
    case 'fog':
      return isCold ? 'cloud-cold' : 'cloud-mild';
    case 'drizzle':
      return 'drizzle-night';
    case 'rain':
    case 'shower':
      return 'rain';
    case 'heavy-rain':
    case 'thunderstorm':
      return 'downpour';
    case 'snow':
    case 'sleet':
      return 'snow';
    case 'wind':
      return 'wind';
    case 'cold':
      return 'clear-cold';
    case 'hot':
      return 'clear-mild';
    default:
      return isCold ? 'cloud-cold' : 'cloud-mild';
  }
}

const EXTERNAL_FETCH_TIMEOUT_MS = 9000;

async function fetchWithTimeout(
  url: string,
  signal?: AbortSignal,
  timeoutMs: number = EXTERNAL_FETCH_TIMEOUT_MS,
): Promise<Response> {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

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
  } catch (err) {
    if (timedOut) {
      throw new Error('외부 기상 서버 응답이 지연되고 있습니다. 잠시 후 다시 시도해 주세요.');
    }
    throw err;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onUpstreamAbort);
  }
}

interface OpenMeteoGeocodingRow {
  id: number;
  name: string;
  country?: string;
  admin1?: string;
  latitude: number;
  longitude: number;
  country_code?: string;
  feature_code?: string;
  population?: number;
}

/**
 * Open-Meteo Geocoding(ko)는 한국의 주요 도시를 공식 전체 명칭(서울특별시, 부산광역시…)으로만
 * 등록해 두어 짧은 이름("서울", "부산")으로는 소규모 지명만 찾히거나 결과가 비어 버린다.
 * 짧은 이름·흔한 표기를 실제로 검색되는 공식 명칭으로 맞춰 준다(공백은 무시).
 */
const KOREAN_CITY_QUERY_ALIASES: Readonly<Record<string, string>> = {
  서울: '서울특별시',
  서울시: '서울특별시',
  서울특별시: '서울특별시',
  부산: '부산광역시',
  부산시: '부산광역시',
  부산광역시: '부산광역시',
  대구: '대구광역시',
  대구시: '대구광역시',
  대구광역시: '대구광역시',
  인천: '인천광역시',
  인천시: '인천광역시',
  인천광역시: '인천광역시',
  광주: '광주광역시',
  광주광역시: '광주광역시',
  대전: '대전광역시',
  대전시: '대전광역시',
  대전광역시: '대전광역시',
  울산: '울산광역시',
  울산시: '울산광역시',
  울산광역시: '울산광역시',
  세종: '세종',
  세종시: '세종',
  세종특별자치시: '세종',
  제주: '제주시',
  제주도: '제주시',
  제주시: '제주시',
  제주특별자치도: '제주시',
  수원: '수원시',
  수원시: '수원시',
  성남: '성남시',
  성남시: '성남시',
  고양: '고양시',
  고양시: '고양시',
  용인: 'Yongin-si',
  용인시: 'Yongin-si',
  창원: '창원시',
  창원시: '창원시',
  청주: '청주시',
  청주시: '청주시',
  전주: '전주시',
  전주시: '전주시',
  천안: '천안시',
  천안시: '천안시',
};

/** 행정 중심지(feature_code)를 일반 취락보다 먼저 정렬하기 위한 순위 */
const FEATURE_CODE_RANK: Readonly<Record<string, number>> = {
  PPLC: 0,
  PPLA: 1,
  PPLA2: 2,
  PPLA3: 3,
  PPLA4: 4,
  PPL: 5,
};

const GEOCODING_RESULT_LIMIT = 5;
const GEOCODING_FETCH_COUNT = 10;

function resolveGeocodingQuery(rawQuery: string): string {
  const compact = rawQuery.replace(/\s+/g, '');
  return KOREAN_CITY_QUERY_ALIASES[compact] ?? rawQuery;
}

/** 한글 검색어에만 적용: 국내 결과를 앞에 두고 행정 중심지·인구 순으로 정렬한다. */
function sortGeocodingRows(rows: OpenMeteoGeocodingRow[]): OpenMeteoGeocodingRow[] {
  const ranked = rows.map((row, index) => ({ row, index }));
  ranked.sort((a, b) => {
    const krA = a.row.country_code === 'KR' ? 0 : 1;
    const krB = b.row.country_code === 'KR' ? 0 : 1;
    if (krA !== krB) return krA - krB;
    const rankA = FEATURE_CODE_RANK[a.row.feature_code ?? ''] ?? 6;
    const rankB = FEATURE_CODE_RANK[b.row.feature_code ?? ''] ?? 6;
    if (rankA !== rankB) return rankA - rankB;
    const popA = isFiniteNumber(a.row.population) ? a.row.population : 0;
    const popB = isFiniteNumber(b.row.population) ? b.row.population : 0;
    if (popA !== popB) return popB - popA;
    return a.index - b.index;
  });
  return ranked.map((entry) => entry.row);
}

function hasHangul(text: string): boolean {
  return /[\uAC00-\uD7A3]/.test(text);
}

/** 한국 행정중심지(광역시·도청 소재지·시청 소재지)인지 */
function isKoreanAdminCenter(row: OpenMeteoGeocodingRow): boolean {
  if (row.country_code !== 'KR') return false;
  const rank = FEATURE_CODE_RANK[row.feature_code ?? ''];
  return rank !== undefined && rank <= FEATURE_CODE_RANK.PPLA3;
}

function mergeGeocodingRows(
  first: OpenMeteoGeocodingRow[],
  second: OpenMeteoGeocodingRow[],
): OpenMeteoGeocodingRow[] {
  const seen = new Set<number>();
  const merged: OpenMeteoGeocodingRow[] = [];
  for (const row of [...first, ...second]) {
    if (seen.has(row.id)) continue;
    seen.add(row.id);
    merged.push(row);
  }
  return merged;
}

async function fetchGeocodingRows(
  name: string,
  signal?: AbortSignal,
): Promise<OpenMeteoGeocodingRow[]> {
  const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(name)}&count=${GEOCODING_FETCH_COUNT}&language=ko&format=json`;
  const res = await fetchWithTimeout(url, signal);
  if (!res.ok) throw new Error(`도시 검색 실패 (HTTP ${res.status})`);
  const data = (await res.json()) as { results?: OpenMeteoGeocodingRow[] };
  return (data.results ?? []).filter(
    (r) => isFiniteNumber(r.latitude) && isFiniteNumber(r.longitude),
  );
}

/** Open-Meteo Geocoding API (free, keyless, CORS open) */
export async function searchCities(
  query: string,
  signal?: AbortSignal,
): Promise<CitySearchResult[]> {
  const q = query.trim();
  if (q.length < 1) return [];

  const aliased = resolveGeocodingQuery(q);
  let rows = await fetchGeocodingRows(aliased, signal);
  if (rows.length === 0 && aliased !== q) {
    rows = await fetchGeocodingRows(q, signal);
  }

  // Open-Meteo 한국 지명은 "춘천시"처럼 행정 접미사가 붙은 이름으로만 등록된 도시가 많다.
  // 짧은 한글 지명으로 행정중심지가 안 잡히면 "~시" 검색을 합쳐 후보에 올린다.
  if (
    hasHangul(aliased) &&
    aliased.length >= 2 &&
    !/[시군구]$/.test(aliased) &&
    !rows.some(isKoreanAdminCenter)
  ) {
    const suffixed = await fetchGeocodingRows(`${aliased}시`, signal);
    if (suffixed.length > 0) rows = mergeGeocodingRows(rows, suffixed);
  }

  // 영문·해외 검색은 Open-Meteo 자체 관련도 순서를 그대로 두고, 한글 검색만 정렬한다.
  const ordered = hasHangul(aliased) ? sortGeocodingRows(rows) : rows;

  return ordered
    .slice(0, GEOCODING_RESULT_LIMIT)
    .map((r) => ({
      id: r.id,
      name: r.name,
      country: r.country ?? '',
      admin1: r.admin1,
      latitude: r.latitude,
      longitude: r.longitude,
      countryCode: r.country_code,
    }));
}

function toNullableNumber(val: unknown): number | null {
  return typeof val === 'number' && Number.isFinite(val) ? Number(val.toFixed(1)) : null;
}

function extractHm(isoDateTime: unknown): { hour: number; hm: string } | null {
  if (typeof isoDateTime !== 'string') return null;
  const match = isoDateTime.match(/T(\d{2}):(\d{2})/);
  if (!match) return null;
  const hour = Number.parseInt(match[1], 10);
  if (!Number.isFinite(hour) || hour < 0 || hour > 23) return null;
  return { hour, hm: `${match[1]}:${match[2]}` };
}

/** Map a CustomTimeSlot chip to SkyBackdrop TimeOfDay */
export function customSlotToSkyTime(slot: CustomTimeSlot | null): TimeOfDay {
  switch (slot) {
    case 'dawn':
      return 'dawn';
    case 'dusk':
      return 'dusk';
    case 'night':
      return 'night';
    case 'day':
    default:
      return 'afternoon';
  }
}

export function inferCustomTone(condition: ConditionCode, tempC: number | null): CardTone {
  return inferTone(condition, tempC);
}

interface OpenMeteoDayPayload {
  latitude?: number;
  longitude?: number;
  daily?: {
    time?: string[];
    weather_code?: Array<number | null>;
    temperature_2m_max?: Array<number | null>;
    temperature_2m_min?: Array<number | null>;
    temperature_2m_mean?: Array<number | null>;
    precipitation_sum?: Array<number | null>;
    wind_speed_10m_max?: Array<number | null>;
    sunrise?: Array<string | null>;
    sunset?: Array<string | null>;
  };
  hourly?: {
    time?: string[];
    temperature_2m?: Array<number | null>;
    weather_code?: Array<number | null>;
    cloud_cover?: Array<number | null>;
    precipitation?: Array<number | null>;
    wind_speed_10m?: Array<number | null>;
  };
}

function diffDaysFromKstToday(dateIso: string, now: Date = new Date()): number {
  const today = getKstTodayParts(now);
  const [y, m, d] = dateIso.split('-').map((n) => Number.parseInt(n, 10));
  const todayMs = Date.UTC(today.year, today.month - 1, today.day);
  const targetMs = Date.UTC(y, m - 1, d);
  return Math.round((todayMs - targetMs) / (24 * 60 * 60 * 1000));
}

function parseOpenMeteoDayPayload(
  data: OpenMeteoDayPayload,
  lat: number,
  lon: number,
  expectedDateIso: string,
  sourceUrl: string,
  sourceName: string,
  dayIndex: number,
): CustomDayWeather | null {
  const daily = data.daily;
  if (!daily) return null;

  const rawTime = daily.time?.[dayIndex];
  const resolvedDate =
    typeof rawTime === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(rawTime.trim())
      ? rawTime.trim()
      : expectedDateIso;

  const rawWmo = daily.weather_code?.[dayIndex];
  const wmoCode = typeof rawWmo === 'number' && Number.isFinite(rawWmo) ? Math.round(rawWmo) : null;
  const tempMinC = toNullableNumber(daily.temperature_2m_min?.[dayIndex]);
  const tempMaxC = toNullableNumber(daily.temperature_2m_max?.[dayIndex]);
  let tempMeanC = toNullableNumber(daily.temperature_2m_mean?.[dayIndex]);
  if (tempMeanC === null && tempMinC !== null && tempMaxC !== null) {
    tempMeanC = Number(((tempMinC + tempMaxC) / 2).toFixed(1));
  }

  // Reject empty / unpopulated daily temperature payloads so callers can fall back or surface an error
  if (tempMeanC === null && tempMinC === null && tempMaxC === null) {
    return null;
  }

  const precipMm = toNullableNumber(daily.precipitation_sum?.[dayIndex]);
  const windKmhMax = toNullableNumber(daily.wind_speed_10m_max?.[dayIndex]);

  const conditionCode = wmoCodeToConditionCode(wmoCode);
  const label = wmoCode !== null ? wmoCodeToKoreanLabel(wmoCode) : '관측 기록';

  const stationDistanceKm =
    isFiniteNumber(data.latitude) && isFiniteNumber(data.longitude)
      ? haversineKm(lat, lon, data.latitude, data.longitude)
      : null;

  const sunriseParsed = extractHm(daily.sunrise?.[dayIndex]);
  const sunsetParsed = extractHm(daily.sunset?.[dayIndex]);

  // Extract representative hourly records strictly for resolvedDate (avoids mixing multi-day past_days responses)
  const hourlySlots: Partial<Record<CustomTimeSlot, CustomHourlySlotWeather>> = {};
  const hourly = data.hourly;
  if (hourly && Array.isArray(hourly.time) && hourly.time.length > 0) {
    const byHour = new Map<number, number>();
    const datePrefix = `${resolvedDate}T`;
    hourly.time.forEach((iso, idx) => {
      if (typeof iso !== 'string' || !iso.startsWith(datePrefix)) return;
      const hm = extractHm(iso);
      if (hm && !byHour.has(hm.hour)) byHour.set(hm.hour, idx);
    });

    const pickSlot = (
      slot: CustomTimeSlot,
      preferredHours: number[],
      preferredHm: string | null,
    ): void => {
      let pickedHour: number | undefined;
      let idx: number | undefined;
      for (const h of preferredHours) {
        if (byHour.has(h)) {
          pickedHour = h;
          idx = byHour.get(h);
          break;
        }
      }
      if (idx === undefined || pickedHour === undefined) return;

      const tC = toNullableNumber(hourly.temperature_2m?.[idx]);
      const hRawWmo = hourly.weather_code?.[idx];
      const hWmo = typeof hRawWmo === 'number' && Number.isFinite(hRawWmo) ? Math.round(hRawWmo) : null;
      const cloudPct = toNullableNumber(hourly.cloud_cover?.[idx]);
      const hPrecip = toNullableNumber(hourly.precipitation?.[idx]);
      const hWind = toNullableNumber(hourly.wind_speed_10m?.[idx]);

      if (tC === null && hWmo === null && cloudPct === null && hPrecip === null && hWind === null) {
        return;
      }

      const hCond = hWmo !== null ? wmoCodeToConditionCode(hWmo) : conditionCode;
      const hLabel = hWmo !== null ? wmoCodeToKoreanLabel(hWmo) : label;
      const displayHm =
        preferredHm && pickedHour === preferredHours[0]
          ? preferredHm
          : `${String(pickedHour).padStart(2, '0')}:00`;

      hourlySlots[slot] = {
        slot,
        timeLabel: displayHm,
        conditionCode: hCond,
        label: hLabel,
        wmoCode: hWmo,
        tempC: tC,
        cloudCoverPct: cloudPct,
        precipMm: hPrecip,
        windKmh: hWind,
      };
    };

    const validSunrise = sunriseParsed && sunriseParsed.hour >= 3 && sunriseParsed.hour <= 10 ? sunriseParsed : null;
    const validSunset = sunsetParsed && sunsetParsed.hour >= 15 && sunsetParsed.hour <= 22 ? sunsetParsed : null;
    pickSlot('dawn', [validSunrise ? validSunrise.hour : 5, 5, 6], validSunrise?.hm ?? '05:00');
    pickSlot('day', [14, 13, 12], '14:00');
    pickSlot('dusk', [validSunset ? validSunset.hour : 18, 18, 19], validSunset?.hm ?? '18:00');
    pickSlot('night', [22, 21, 23], '22:00');
  }

  return {
    conditionCode,
    label,
    wmoCode,
    tempMeanC,
    tempMinC,
    tempMaxC,
    precipMm,
    windKmhMax,
    stationDistanceKm,
    sourceUrl,
    sourceName,
    resolvedDate,
    sunrise: sunriseParsed?.hm ?? null,
    sunset: sunsetParsed?.hm ?? null,
    hourlySlots: Object.keys(hourlySlots).length > 0 ? hourlySlots : undefined,
  };
}

/**
 * Open-Meteo Archive API (1940-01-01 ~ yesterday, ERA5 daily + hourly + sunrise/sunset)
 * with automatic Forecast API (`past_days`) fallback for recent 7-day latency or null daily temperatures.
 */
export async function fetchArchiveDayWeather(
  lat: number,
  lon: number,
  dateIso: string,
  signal?: AbortSignal,
): Promise<CustomDayWeather> {
  const daysAgo = diffDaysFromKstToday(dateIso);

  const tryForecastPastDays = async (): Promise<CustomDayWeather | null> => {
    const pastDays = Math.min(14, Math.max(2, daysAgo + 2));
    const url =
      `https://api.open-meteo.com/v1/forecast` +
      `?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}` +
      `&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,wind_speed_10m_max,sunrise,sunset` +
      `&hourly=temperature_2m,weather_code,cloud_cover,precipitation,wind_speed_10m` +
      `&past_days=${pastDays}&forecast_days=1&timezone=auto`;
    const res = await fetchWithTimeout(url, signal);
    if (!res.ok) return null;
    const data = (await res.json()) as OpenMeteoDayPayload;
    const times = Array.isArray(data.daily?.time) ? data.daily!.time! : [];
    const idx = times.indexOf(dateIso);
    if (idx === -1) return null;
    return parseOpenMeteoDayPayload(data, lat, lon, dateIso, url, 'Open-Meteo 최근 기상 기록', idx);
  };

  const tryArchive = async (): Promise<CustomDayWeather | null> => {
    const sourceUrl =
      `https://archive-api.open-meteo.com/v1/archive` +
      `?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}` +
      `&start_date=${dateIso}&end_date=${dateIso}` +
      `&daily=weather_code,temperature_2m_max,temperature_2m_min,temperature_2m_mean,precipitation_sum,wind_speed_10m_max,sunrise,sunset` +
      `&hourly=temperature_2m,weather_code,cloud_cover,precipitation,wind_speed_10m` +
      `&timezone=auto`;
    const res = await fetchWithTimeout(sourceUrl, signal);
    if (!res.ok) {
      throw new Error(`기상 데이터를 불러오지 못했습니다 (HTTP ${res.status})`);
    }
    const data = (await res.json()) as OpenMeteoDayPayload;
    const times = Array.isArray(data.daily?.time) ? data.daily!.time! : [];
    const idx = times.length > 0 ? Math.max(0, times.indexOf(dateIso)) : 0;
    return parseOpenMeteoDayPayload(data, lat, lon, dateIso, sourceUrl, 'Open-Meteo · ERA5 재분석', idx);
  };

  const isRecentWindow = daysAgo >= 0 && daysAgo <= 7;

  if (isRecentWindow) {
    try {
      const recent = await tryForecastPastDays();
      if (recent) return recent;
    } catch (err) {
      if (signal?.aborted) throw err;
    }
    const archived = await tryArchive();
    if (archived) return archived;
    throw new Error('해당 날짜의 기상 데이터가 아직 집계되지 않았습니다. 잠시 후 다시 시도하거나 다른 날짜를 선택해 주세요.');
  }

  let archived: CustomDayWeather | null = null;
  let archiveErr: unknown = null;
  try {
    archived = await tryArchive();
  } catch (err) {
    if (signal?.aborted) throw err;
    archiveErr = err;
  }
  if (archived) return archived;

  // Fallback to Forecast API past_days if Archive daily temperatures are null (e.g., delayed ERA5 backfill within ~14 days)
  if (daysAgo >= 0 && daysAgo <= 14) {
    try {
      const recent = await tryForecastPastDays();
      if (recent) return recent;
    } catch (err) {
      if (signal?.aborted) throw err;
    }
  }

  if (archiveErr instanceof Error) {
    throw archiveErr;
  }
  throw new Error('해당 날짜의 기온·기상 데이터가 비어 있어 기록을 생성할 수 없습니다. 다른 날짜를 선택해 주세요.');
}

export function buildCustomRecordId(dateIso: string, lat: number, lon: number): string {
  return `custom-${dateIso}-${lat.toFixed(2)}-${lon.toFixed(2)}`;
}

export function formatKoreanIsoDate(dateIso: string): string {
  const [y, m, d] = dateIso.split('-').map((n) => Number.parseInt(n, 10));
  if (!y || !m || !d) return dateIso;
  return `${y}년 ${m}월 ${d}일`;
}

const ALLOWED_CONDITION_CODES: ReadonlySet<string> = new Set<ConditionCode>([
  'clear',
  'partly-cloudy',
  'overcast',
  'fog',
  'drizzle',
  'rain',
  'heavy-rain',
  'shower',
  'snow',
  'sleet',
  'wind',
  'thunderstorm',
  'hot',
  'cold',
  'unknown',
]);

function isNullableFinite(val: unknown): val is number | null {
  return val === null || isFiniteNumber(val);
}

function isValidCustomDayRecord(item: unknown): item is CustomDayRecord {
  if (!item || typeof item !== 'object') return false;
  const r = item as Record<string, unknown>;
  if (
    typeof r.id !== 'string' ||
    r.id.length === 0 ||
    typeof r.title !== 'string' ||
    typeof r.date !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(r.date) ||
    typeof r.city !== 'string' ||
    r.city.length === 0 ||
    typeof r.country !== 'string' ||
    !isFiniteNumber(r.lat) ||
    r.lat < -90 ||
    r.lat > 90 ||
    !isFiniteNumber(r.lon) ||
    r.lon < -180 ||
    r.lon > 180 ||
    typeof r.createdAt !== 'string'
  ) {
    return false;
  }
  const w = r.weather;
  if (!w || typeof w !== 'object') return false;
  const wo = w as Record<string, unknown>;
  return (
    typeof wo.conditionCode === 'string' &&
    ALLOWED_CONDITION_CODES.has(wo.conditionCode) &&
    typeof wo.label === 'string' &&
    isNullableFinite(wo.wmoCode) &&
    isNullableFinite(wo.tempMeanC) &&
    isNullableFinite(wo.tempMinC) &&
    isNullableFinite(wo.tempMaxC) &&
    isNullableFinite(wo.precipMm) &&
    isNullableFinite(wo.windKmhMax) &&
    isNullableFinite(wo.stationDistanceKm) &&
    typeof wo.sourceUrl === 'string'
  );
}

export function loadCustomDays(): CustomDayRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(CUSTOM_DAYS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isValidCustomDayRecord).slice(0, MAX_SAVED_CUSTOM_DAYS);
  } catch {
    return [];
  }
}

export function saveCustomDay(record: CustomDayRecord): CustomDayRecord[] {
  const list = loadCustomDays().filter((item) => item.id !== record.id);
  const next = [record, ...list].slice(0, MAX_SAVED_CUSTOM_DAYS);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(CUSTOM_DAYS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore quota errors
    }
  }
  return next;
}

export function deleteCustomDay(id: string): CustomDayRecord[] {
  const next = loadCustomDays().filter((item) => item.id !== id);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(CUSTOM_DAYS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage errors
    }
  }
  return next;
}

/** Build shareable query URL: ?custom=1&d=2004-04-26&lat=37.57&lon=126.98&city=서울&t=내+생일 */
export function buildCustomShareUrl(record: CustomDayRecord): string {
  const base =
    typeof window !== 'undefined'
      ? `${window.location.origin}/`
      : 'https://skyofthatday.wayvedev.workers.dev/';
  const params = new URLSearchParams();
  params.set('custom', '1');
  params.set('d', record.date);
  params.set('lat', record.lat.toFixed(2));
  params.set('lon', record.lon.toFixed(2));
  params.set('city', record.city);
  params.set('t', record.title || DEFAULT_CUSTOM_TITLE);
  return `${base}?${params.toString()}`;
}

export function parseCustomShareParams(search: string): CustomShareParams | null {
  const params = new URLSearchParams(search);
  if (params.get('custom') !== '1') return null;

  const date = (params.get('d') ?? '').trim();
  const latRaw = (params.get('lat') ?? '').trim();
  const lonRaw = (params.get('lon') ?? '').trim();
  const lat = latRaw === '' ? Number.NaN : Number(latRaw);
  const lon = lonRaw === '' ? Number.NaN : Number(lonRaw);
  const city = (params.get('city') ?? '').trim().slice(0, 48);
  const title = (params.get('t') ?? '').trim().slice(0, 48) || DEFAULT_CUSTOM_TITLE;

  if (!city || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;
  const dateCheck = validateCustomDate(date);
  if (!dateCheck.ok) return null;

  return { date, lat, lon, city, title };
}

/** Adapt a CustomDayRecord to HistoricalEvent for 1080×1350 PNG card export */
export function toHistoricalEventForCard(record: CustomDayRecord): HistoricalEvent {
  const year = Number.parseInt(record.date.slice(0, 4), 10) || 2000;
  const mmdd = record.date.slice(5, 10);
  const { weather } = record;
  const tone = inferTone(weather.conditionCode, weather.tempMeanC);

  const summaryParts = [
    `${formatKoreanIsoDate(record.date)} ${record.city}의 하늘은 ${weather.label}이었습니다.`,
  ];
  if (isFiniteNumber(weather.tempMinC) && isFiniteNumber(weather.tempMaxC)) {
    summaryParts.push(
      `ERA5 재분석 기준 최저 ${weather.tempMinC.toFixed(1)}°C, 최고 ${weather.tempMaxC.toFixed(1)}°C였습니다.`,
    );
  } else if (isFiniteNumber(weather.tempMeanC)) {
    summaryParts.push(`ERA5 재분석 기준 일평균 ${weather.tempMeanC.toFixed(1)}°C였습니다.`);
  }
  const oneLiner = summaryParts.join(' ');

  return {
    id: record.id,
    slug: 'my-day',
    mmdd,
    year,
    solar_year: year,
    display_date: formatKoreanIsoDate(record.date),
    calendar_type: 'gregorian',
    calendar_note: null,
    era: record.country === '대한민국' ? 'korean-modern' : 'world-modern',
    region: record.country === '대한민국' ? 'kr' : 'world',
    scope: 'kr_only',
    title: record.title || DEFAULT_CUSTOM_TITLE,
    one_liner: oneLiner,
    location: {
      name: record.city,
      country: record.country || record.city,
      lat: record.lat,
      lng: record.lon,
    },
    weather: {
      grade: 'A',
      measurement: 'reanalysis',
      condition_code: weather.conditionCode,
      label: weather.label,
      wmo_code: weather.wmoCode,
      temp_c: weather.tempMeanC,
      temp_min_c: weather.tempMinC,
      temp_max_c: weather.tempMaxC,
      precip_mm: weather.precipMm,
      wind_kmh_max: weather.windKmhMax,
      station_distance_km: weather.stationDistanceKm,
      uncertainty: 'ERA5 ~25km 격자 재분석 값입니다.',
      raw_text: null,
      hanja_seal: null,
      source_name: 'Open-Meteo · Copernicus ERA5 재분석',
      source_url: weather.sourceUrl,
    },
    editorial: {
      summary: oneLiner,
      weather_context: oneLiner,
      significance: oneLiner,
      sources: [
        {
          title: 'Open-Meteo Historical Weather API (ERA5)',
          url: weather.sourceUrl,
        },
      ],
    },
    card_tone: tone,
    tags: ['custom-day'],
    assets: { card_slide1: null, card_slide2: null },
    sensitive: false,
    verified_date: getKstTodayParts().iso,
    whyThisDaySky: oneLiner,
  };
}
