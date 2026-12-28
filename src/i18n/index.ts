import type { Locale } from '@/types/event';
import { ko, type Messages } from './ko';

export const DEFAULT_LOCALE: Locale = 'ko';
/** Only Korean routes are currently generated; keep locale helpers consistent until /en/ routes ship. */
export const SUPPORTED_LOCALES: readonly Locale[] = ['ko'] as const;

const ONBOARDING_EN: Messages['onboarding'] = {
  title: 'Sky of That Day',
  subtitle: 'Records the real sky where and when history unfolded.',
  steps: [
    'Pick a date or event on the map',
    'Swipe left or right to browse same-day events',
    'Save a birthday or anniversary sky in My Day',
  ],
  start: 'Start',
  reopenLabel: 'How to use',
};

export function getMessages(_locale: Locale = DEFAULT_LOCALE): Messages {
  return ko;
}

export function getOnboardingMessages(locale: Locale = DEFAULT_LOCALE): Messages['onboarding'] {
  return locale === 'en' ? ONBOARDING_EN : ko.onboarding;
}

export function localePrefix(_locale: Locale = DEFAULT_LOCALE): string {
  return '';
}

export function buildDayPath(mmdd: string, locale: Locale = DEFAULT_LOCALE): string {
  return `${localePrefix(locale)}/${mmdd}/`;
}

export function buildEventPath(mmdd: string, slug: string, locale: Locale = DEFAULT_LOCALE): string {
  return `${localePrefix(locale)}/${mmdd}/${slug}/`;
}

export function buildDataUrl(path: string, locale: Locale = DEFAULT_LOCALE): string {
  const clean = path.replace(/^\/+/, '');
  const activeLocale = SUPPORTED_LOCALES.includes(locale) ? locale : DEFAULT_LOCALE;
  return `/data/${activeLocale}/${clean}`;
}
