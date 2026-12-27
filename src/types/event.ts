export type Locale = 'ko' | 'en';

export type CalendarType = 'gregorian' | 'julian' | 'lunar';

export type EraCode =
  | 'three-kingdoms'
  | 'goryeo'
  | 'joseon'
  | 'korean-modern'
  | 'world-ancient'
  | 'world-medieval'
  | 'world-modern';

export type RegionCode = 'kr' | 'world';

export type CurationScope = 'global' | 'kr_only';

export type TimeOfDay = 'dawn' | 'morning' | 'afternoon' | 'dusk' | 'night';

export type WeatherGrade = 'S' | 'A' | 'B' | 'C';

export type WeatherMeasurement = 'instrumental' | 'reanalysis' | 'documentary';

export type ConditionCode =
  | 'clear'
  | 'partly-cloudy'
  | 'overcast'
  | 'fog'
  | 'drizzle'
  | 'rain'
  | 'heavy-rain'
  | 'shower'
  | 'snow'
  | 'sleet'
  | 'wind'
  | 'thunderstorm'
  | 'hot'
  | 'cold'
  | 'unknown';

export type CardTone =
  | 'clear-cold'
  | 'clear-mild'
  | 'cloud-cold'
  | 'cloud-mild'
  | 'rain'
  | 'downpour'
  | 'drizzle-night'
  | 'snow'
  | 'wind'
  | 'joseon-ink';

export interface EventLocation {
  name: string;
  country: string;
  lat: number;
  lng: number;
}

export interface EventWeather {
  grade: WeatherGrade;
  measurement: WeatherMeasurement;
  condition_code: ConditionCode;
  label: string;
  wmo_code: number | null;
  temp_c: number | null;
  temp_min_c: number | null;
  temp_max_c: number | null;
  precip_mm: number | null;
  wind_kmh_max: number | null;
  station_distance_km: number | null;
  uncertainty: string | null;
  raw_text: string | null;
  hanja_seal: string | null;
  source_name: string;
  source_url: string;
}

export interface EditorialSource {
  title: string;
  url: string;
}

export interface EventEditorial {
  summary: string;
  weather_context: string;
  significance: string;
  sources: EditorialSource[];
}

export interface EventAssets {
  card_slide1: string | null;
  card_slide2: string | null;
}

export interface ArchivalPhoto {
  url: string;
  thumbUrl: string;
  pageUrl: string;
  title: string;
  dateLabel: string;
  credit: string;
  license: string;
  captionKo: string;
  verified: boolean;
}

export interface HistoricalEvent {
  id: string;
  slug: string;
  mmdd: string;
  year: number;
  solar_year: number;
  display_date: string;
  calendar_type: CalendarType;
  calendar_note: string | null;
  era: EraCode;
  region: RegionCode;
  scope: CurationScope;
  title: string;
  one_liner: string;
  location: EventLocation;
  weather: EventWeather;
  editorial: EventEditorial;
  card_tone: CardTone;
  tags: string[];
  assets: EventAssets;
  sensitive: boolean;
  verified_date: string;
  archivalPhoto?: ArchivalPhoto | null;
  whyThisDaySky?: string | null;
  time_of_day?: TimeOfDay | null;
  local_time_label?: string | null;
  dateNeedsCheck?: boolean;
}

export interface DayIndexSummary {
  mmdd: string;
  count: number;
  featured_condition: ConditionCode;
  featured_grade: WeatherGrade;
  featured_title: string;
  grades: Record<WeatherGrade, number>;
}

export interface AtlasIndex {
  lang: Locale;
  generated_at: string;
  total_events: number;
  active_days: number;
  days: Record<string, DayIndexSummary>;
}
