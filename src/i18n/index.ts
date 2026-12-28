import type { Locale } from '@/types/event';
import { ko, type Messages } from './ko';

export const DEFAULT_LOCALE: Locale = 'ko';
/** Only Korean routes are currently generated; keep locale helpers consistent until /en/ routes ship. */
export const SUPPORTED_LOCALES: readonly Locale[] = ['ko'] as const;

export function getMessages(_locale: Locale = DEFAULT_LOCALE): Messages {
  return ko;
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
