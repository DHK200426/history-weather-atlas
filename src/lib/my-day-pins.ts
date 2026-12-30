import type { ConditionCode, HistoricalEvent } from '@/types/event';
import { buildDayPath } from '@/i18n';
import {
  DEFAULT_CUSTOM_TITLE,
  buildCustomRecordId,
  inferCustomTone,
  loadCustomDays,
  validateCustomDate,
  type CustomDayRecord,
  type CustomDayWeather,
} from '@/lib/custom-day';
import { isFiniteNumber } from '@/lib/safe-url';

/**
 * "내 날" 지도 핀 — localStorage 저장 + 공유 URL(?my=1&...) — DB 0원 / 서버 0원.
 *
 * - 핀 목록은 `hwa_my_days_v1` 에만 저장한다 (최대 20개).
 * - 공유 URL 은 날짜·좌표·장소·제목만 담고, 날씨는 수신 측에서 기존
 *   Open-Meteo Archive API 로 다시 조회한다(URL 에 지어낸 수치를 싣지 않음).
 */

export const MY_DAYS_STORAGE_KEY = 'hwa_my_days_v1';
export const MY_DAYS_MAX_PINS = 20;
export const MY_DAY_EVENT_PREFIX = 'mypin--';
export const MY_DAY_TITLE_MAX = 40;
export const MY_DAY_PLACE_MAX = 48;
export const MY_DAY_LABEL_MAX = 20;
const MY_DAY_SHARE_MAX_SEARCH_LENGTH = 2048;
const MY_DAY_SHARE_MAX_PARAMS = 8;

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

export interface MyDayWeatherCache {
  conditionCode: ConditionCode;
  label: string;
  wmoCode: number | null;
  tempMeanC: number | null;
  tempMinC: number | null;
  tempMaxC: number | null;
  precipMm: number | null;
  windKmhMax: number | null;
}

export interface MyDayPin {
  id: string;
  date: string; // YYYY-MM-DD
  title: string;
  place: string;
  country: string;
  lat: number;
  lon: number;
  weather: MyDayWeatherCache | null;
  addedAt: string; // ISO
}

export interface MyDayShareParams {
  date: string;
  lat: number;
  lon: number;
  place: string;
  title: string;
}

/**
 * Strip control characters and angle brackets, collapse whitespace, cap code-point length.
 * JSX text rendering escapes anyway — this keeps shared text clean and bounded.
 */
export function sanitizeMyDayText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  const cleaned = raw
    .replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, ' ')
    // Bidi controls, directional marks and zero-width characters (visual spoofing in shared text)
    .replace(/[\u202a-\u202e\u2066-\u2069\u200e\u200f\u200b-\u200d\ufeff]/g, '')
    .replace(/[<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return Array.from(cleaned).slice(0, maxLen).join('').trim();
}

/** Up to 4 decimals, no trailing zeros, never "-0". */
export function formatMyDayCoord(n: number): string {
  if (!isFiniteNumber(n)) return '0';
  const rounded = Math.round(n * 10000) / 10000;
  let s = rounded.toFixed(4).replace(/0+$/, '').replace(/\.$/, '');
  if (s === '-0') s = '0';
  return s;
}

function roundCoord(n: number): number {
  const r = Math.round(n * 10000) / 10000;
  return Object.is(r, -0) ? 0 : r;
}

export function buildMyDayPinId(date: string, lat: number, lon: number): string {
  return `my-${date}-${formatMyDayCoord(lat)}-${formatMyDayCoord(lon)}`;
}

export function myDayEventId(pinId: string): string {
  return `${MY_DAY_EVENT_PREFIX}${pinId}`;
}

export function isMyDayEventId(id: string | null | undefined): boolean {
  return typeof id === 'string' && id.startsWith(MY_DAY_EVENT_PREFIX);
}

export function myDayPinIdFromEventId(id: string): string | null {
  return isMyDayEventId(id) ? id.slice(MY_DAY_EVENT_PREFIX.length) : null;
}

function nullableRounded(val: unknown, min: number, max: number, digits = 1): number | null {
  if (!isFiniteNumber(val) || val < min || val > max) return null;
  return Number(val.toFixed(digits));
}

export function summarizeMyDayWeather(weather: CustomDayWeather): MyDayWeatherCache {
  const conditionCode = ALLOWED_CONDITION_CODES.has(weather.conditionCode)
    ? weather.conditionCode
    : 'unknown';
  return {
    conditionCode,
    label: sanitizeMyDayText(weather.label, MY_DAY_LABEL_MAX) || '날씨',
    wmoCode: isFiniteNumber(weather.wmoCode) ? Math.round(weather.wmoCode) : null,
    tempMeanC: nullableRounded(weather.tempMeanC, -100, 100),
    tempMinC: nullableRounded(weather.tempMinC, -100, 100),
    tempMaxC: nullableRounded(weather.tempMaxC, -100, 100),
    precipMm: nullableRounded(weather.precipMm, 0, 2000),
    windKmhMax: nullableRounded(weather.windKmhMax, 0, 500),
  };
}

function coerceWeatherCache(raw: unknown): MyDayWeatherCache | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.conditionCode !== 'string' || !ALLOWED_CONDITION_CODES.has(r.conditionCode)) {
    return null;
  }
  const label = sanitizeMyDayText(r.label, MY_DAY_LABEL_MAX);
  if (!label) return null;
  return {
    conditionCode: r.conditionCode as ConditionCode,
    label,
    wmoCode: isFiniteNumber(r.wmoCode) ? Math.round(r.wmoCode) : null,
    tempMeanC: nullableRounded(r.tempMeanC, -100, 100),
    tempMinC: nullableRounded(r.tempMinC, -100, 100),
    tempMaxC: nullableRounded(r.tempMaxC, -100, 100),
    precipMm: nullableRounded(r.precipMm, 0, 2000),
    windKmhMax: nullableRounded(r.windKmhMax, 0, 500),
  };
}

function isValidCalendarDate(date: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const [y, m, d] = date.split('-').map((n) => Number.parseInt(n, 10));
  const probe = new Date(Date.UTC(y, m - 1, d));
  return (
    probe.getUTCFullYear() === y && probe.getUTCMonth() + 1 === m && probe.getUTCDate() === d
  );
}

/** Re-validate & normalize any pin (from localStorage or internal callers). */
function coercePin(raw: unknown): MyDayPin | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const date = typeof r.date === 'string' ? r.date.trim() : '';
  if (!isValidCalendarDate(date)) return null;
  const year = Number.parseInt(date.slice(0, 4), 10);
  if (year < 1940 || year > 2100) return null;
  if (!isFiniteNumber(r.lat) || r.lat < -90 || r.lat > 90) return null;
  if (!isFiniteNumber(r.lon) || r.lon < -180 || r.lon > 180) return null;
  const lat = roundCoord(r.lat);
  const lon = roundCoord(r.lon);
  const place = sanitizeMyDayText(r.place, MY_DAY_PLACE_MAX);
  if (!place) return null;
  const title = sanitizeMyDayText(r.title, MY_DAY_TITLE_MAX) || DEFAULT_CUSTOM_TITLE;
  const country = sanitizeMyDayText(r.country, MY_DAY_PLACE_MAX);
  const weather = coerceWeatherCache(r.weather);
  const addedAt =
    typeof r.addedAt === 'string' && !Number.isNaN(Date.parse(r.addedAt))
      ? r.addedAt
      : new Date(0).toISOString();
  return {
    id: buildMyDayPinId(date, lat, lon),
    date,
    title,
    place,
    country,
    lat,
    lon,
    weather,
    addedAt,
  };
}

export function loadMyDayPins(): MyDayPin[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(MY_DAYS_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const pins: MyDayPin[] = [];
    const seen = new Set<string>();
    for (const item of parsed) {
      const pin = coercePin(item);
      if (!pin || seen.has(pin.id)) continue;
      seen.add(pin.id);
      pins.push(pin);
      if (pins.length >= MY_DAYS_MAX_PINS) break;
    }
    return pins;
  } catch {
    return [];
  }
}

function persistMyDayPins(pins: MyDayPin[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      MY_DAYS_STORAGE_KEY,
      JSON.stringify(pins.slice(0, MY_DAYS_MAX_PINS)),
    );
  } catch {
    // Ignore quota / privacy mode errors
  }
}

export function saveMyDayPin(pin: MyDayPin): MyDayPin[] {
  const normalized = coercePin(pin);
  const current = loadMyDayPins();
  if (!normalized) return current;
  const next = [normalized, ...current.filter((item) => item.id !== normalized.id)].slice(
    0,
    MY_DAYS_MAX_PINS,
  );
  persistMyDayPins(next);
  return next;
}

export function deleteMyDayPin(id: string): MyDayPin[] {
  const next = loadMyDayPins().filter((item) => item.id !== id);
  persistMyDayPins(next);
  return next;
}

export function buildPinFromRecord(record: CustomDayRecord, existing?: MyDayPin | null): MyDayPin {
  const date = record.weather.resolvedDate ?? record.date;
  const lat = roundCoord(record.lat);
  const lon = roundCoord(record.lon);
  return {
    id: buildMyDayPinId(date, lat, lon),
    date,
    title: sanitizeMyDayText(record.title, MY_DAY_TITLE_MAX) || DEFAULT_CUSTOM_TITLE,
    place: sanitizeMyDayText(record.city, MY_DAY_PLACE_MAX) || record.city,
    country: sanitizeMyDayText(record.country, MY_DAY_PLACE_MAX),
    lat,
    lon,
    weather: summarizeMyDayWeather(record.weather),
    addedAt: existing?.addedAt ?? new Date().toISOString(),
  };
}

export function buildRecordFromPin(pin: MyDayPin, weather: CustomDayWeather): CustomDayRecord {
  const effectiveDate = weather.resolvedDate ?? pin.date;
  return {
    id: buildCustomRecordId(effectiveDate, pin.lat, pin.lon),
    title: pin.title,
    date: effectiveDate,
    city: pin.place,
    country: pin.country,
    lat: pin.lat,
    lon: pin.lon,
    weather,
    createdAt: pin.addedAt,
  };
}

export function findSavedRecordForPin(pin: MyDayPin): CustomDayRecord | null {
  const recordId = buildCustomRecordId(pin.date, pin.lat, pin.lon);
  return loadCustomDays().find((item) => item.id === recordId) ?? null;
}

/** Synthetic HistoricalEvent so map markers & the bottom deck reuse the existing selection/swipe flow. */
export function myDayPinToEvent(pin: MyDayPin): HistoricalEvent {
  const year = Number.parseInt(pin.date.slice(0, 4), 10) || 1940;
  const mmdd = pin.date.slice(5, 10);
  const w = pin.weather;
  const conditionCode: ConditionCode = w?.conditionCode ?? 'unknown';
  const label = w?.label ?? '날씨';
  const parts = [`${pin.place}의 하늘: ${label}`];
  if (isFiniteNumber(w?.tempMeanC)) parts.push(`일평균 ${w!.tempMeanC!.toFixed(1)}°C`);
  const oneLiner = parts.join(' · ').slice(0, 160);

  return {
    id: myDayEventId(pin.id),
    slug: 'my-day',
    mmdd,
    year,
    solar_year: year,
    display_date: pin.date,
    calendar_type: 'gregorian',
    calendar_note: null,
    era: pin.country === '대한민국' ? 'korean-modern' : 'world-modern',
    region: pin.country === '대한민국' ? 'kr' : 'world',
    scope: 'kr_only',
    title: pin.title,
    one_liner: oneLiner,
    location: {
      name: pin.place,
      country: pin.country || pin.place,
      lat: pin.lat,
      lng: pin.lon,
    },
    weather: {
      grade: 'A',
      measurement: 'reanalysis',
      condition_code: conditionCode,
      label,
      wmo_code: w?.wmoCode ?? null,
      temp_c: w?.tempMeanC ?? null,
      temp_min_c: w?.tempMinC ?? null,
      temp_max_c: w?.tempMaxC ?? null,
      precip_mm: w?.precipMm ?? null,
      wind_kmh_max: w?.windKmhMax ?? null,
      station_distance_km: null,
      uncertainty: null,
      raw_text: null,
      hanja_seal: null,
      source_name: 'Open-Meteo · ERA5 재분석',
      source_url: 'https://archive-api.open-meteo.com/v1/archive',
    },
    editorial: {
      summary: oneLiner,
      weather_context: oneLiner,
      significance: oneLiner,
      sources: [],
    },
    card_tone: inferCustomTone(conditionCode, w?.tempMeanC ?? null),
    tags: ['my-day'],
    assets: { card_slide1: null, card_slide2: null },
    sensitive: false,
    verified_date: pin.date,
    whyThisDaySky: oneLiner,
  };
}

/** Shared URL query: ?my=1&date=YYYY-MM-DD&lat=..&lng=..&place=..&title=.. */
export function buildMyDayShareParams(pin: MyDayPin): MyDayShareParams {
  return {
    date: pin.date,
    lat: roundCoord(pin.lat),
    lon: roundCoord(pin.lon),
    place: sanitizeMyDayText(pin.place, MY_DAY_PLACE_MAX) || '어딘가',
    title: sanitizeMyDayText(pin.title, MY_DAY_TITLE_MAX) || DEFAULT_CUSTOM_TITLE,
  };
}

export function buildMyDayShareQuery(params: MyDayShareParams): string {
  const place = sanitizeMyDayText(params.place, MY_DAY_PLACE_MAX) || '어딘가';
  const title = sanitizeMyDayText(params.title, MY_DAY_TITLE_MAX) || DEFAULT_CUSTOM_TITLE;

  const compose = (p: string, t: string): string => {
    const sp = new URLSearchParams();
    sp.set('my', '1');
    sp.set('date', params.date);
    sp.set('lat', formatMyDayCoord(params.lat));
    sp.set('lng', formatMyDayCoord(params.lon));
    sp.set('place', p);
    sp.set('title', t);
    return sp.toString();
  };

  const placeChars = Array.from(place);
  const titleChars = Array.from(title);
  let query = compose(placeChars.join(''), titleChars.join(''));
  // Keep published links within what the receiver accepts (1 leading '?' included).
  // Emoji cost 12 percent-encoded chars each, so trim code points from the title first,
  // then from the place, should the worst-case combination ever exceed the limit.
  while (query.length + 1 > MY_DAY_SHARE_MAX_SEARCH_LENGTH && titleChars.length > 0) {
    titleChars.pop();
    query = compose(placeChars.join(''), titleChars.join('').trim());
  }
  while (query.length + 1 > MY_DAY_SHARE_MAX_SEARCH_LENGTH && placeChars.length > 0) {
    placeChars.pop();
    query = compose(placeChars.join('').trim(), titleChars.join('').trim());
  }
  return query;
}

export function buildMyDaySharePath(params: MyDayShareParams): string {
  const mmdd = params.date.slice(5, 10);
  return `${buildDayPath(mmdd)}?${buildMyDayShareQuery(params)}`;
}

export function buildMyDayShareUrl(pin: MyDayPin): string {
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://skyofthatday.wayvedev.workers.dev';
  return `${origin}${buildMyDaySharePath(buildMyDayShareParams(pin))}`;
}

function parseCoordinate(raw: string, min: number, max: number, maxIntDigits: number): number | null {
  const pattern = new RegExp(`^-?\\d{1,${maxIntDigits}}(?:\\.\\d{1,4})?$`);
  if (!pattern.test(raw)) return null;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < min || value > max) return null;
  return roundCoord(value);
}

/**
 * Strict parse of a shared my-day link. Rejects oversized queries, invalid dates
 * (outside 1940-01-01 .. yesterday KST), out-of-range/non-numeric coordinates and empty places.
 * Text values are stripped of control chars/angle brackets and length-capped.
 */
export function parseMyDayShareParams(
  search: string,
  now: Date = new Date(),
): MyDayShareParams | null {
  if (typeof search !== 'string') return null;
  const normalized = search.startsWith('?') ? search : `?${search}`;
  if (normalized.length > MY_DAY_SHARE_MAX_SEARCH_LENGTH) return null;

  let params: URLSearchParams;
  try {
    params = new URLSearchParams(normalized);
  } catch {
    return null;
  }
  let paramCount = 0;
  for (const _ of params.keys()) {
    paramCount += 1;
    if (paramCount > MY_DAY_SHARE_MAX_PARAMS) return null;
  }
  if (params.get('my') !== '1') return null;

  const date = (params.get('date') ?? '').trim();
  if (!isValidCalendarDate(date)) return null;
  const dateCheck = validateCustomDate(date, now);
  if (!dateCheck.ok) return null;

  const lat = parseCoordinate((params.get('lat') ?? '').trim(), -90, 90, 2);
  const lon = parseCoordinate((params.get('lng') ?? '').trim(), -180, 180, 3);
  if (lat === null || lon === null) return null;

  const place = sanitizeMyDayText(params.get('place'), MY_DAY_PLACE_MAX);
  if (!place) return null;

  const title = sanitizeMyDayText(params.get('title'), MY_DAY_TITLE_MAX) || DEFAULT_CUSTOM_TITLE;

  return { date, lat, lon, place, title };
}

export function myDayPinFromShareParams(params: MyDayShareParams): MyDayPin {
  return {
    id: buildMyDayPinId(params.date, params.lat, params.lon),
    date: params.date,
    title: params.title,
    place: params.place,
    country: '',
    lat: params.lat,
    lon: params.lon,
    weather: null,
    addedAt: new Date().toISOString(),
  };
}
