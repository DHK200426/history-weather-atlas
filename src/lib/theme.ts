import tokens from '@shared/theme-tokens.json';
import type { CardTone, ConditionCode, WeatherGrade } from '@/types/event';

export const themeTokens = tokens;

export type GradeToken = (typeof tokens.grades)[WeatherGrade];
export type CardToneToken = (typeof tokens.cardTones)[CardTone];
export type ConditionToken = (typeof tokens.conditions)[ConditionCode];

export function getGradeToken(grade: WeatherGrade): GradeToken {
  return tokens.grades[grade];
}

export function getCardToneToken(tone: CardTone): CardToneToken {
  return tokens.cardTones[tone] ?? tokens.cardTones['cloud-cold'];
}

export function getConditionToken(code: ConditionCode): ConditionToken {
  return tokens.conditions[code] ?? tokens.conditions.unknown;
}

const WEATHER_EMOJI_MAP: Record<ConditionCode, string> = {
  clear: '☀️',
  'partly-cloudy': '⛅',
  overcast: '☁️',
  fog: '🌫️',
  drizzle: '🌦️',
  rain: '🌧️',
  'heavy-rain': '🌧️',
  shower: '🌦️',
  snow: '❄️',
  sleet: '🌨️',
  wind: '💨',
  thunderstorm: '⛈️',
  hot: '🌡️',
  cold: '❄️',
  unknown: '☁️',
};

export function getWeatherEmoji(code?: ConditionCode | null): string {
  if (!code) return '⛅';
  return WEATHER_EMOJI_MAP[code] ?? '⛅';
}

export function buildSkyGradientCss(tone: CardTone): string {
  const { gradient } = getCardToneToken(tone);
  return `linear-gradient(170deg, ${gradient[0]} 0%, ${gradient[1]} 52%, ${gradient[2]} 100%)`;
}
