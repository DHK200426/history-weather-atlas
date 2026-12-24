import type { Locale } from '@/types/event';
import { ko, type Messages } from './ko';
import { en } from './en';

export const DEFAULT_LOCALE: Locale = 'ko';
export const SUPPORTED_LOCALES: readonly Locale[] = ['ko', 'en'] as const;

const DICTIONARIES: Record<Locale, Messages> = { ko, en };

export function getMessages(locale: Locale = DEFAULT_LOCALE): Messages {
  return DICTIONARIES[locale] ?? ko;
}

/**
 * MVP serves Korean at root ('/'), while preserving clean prefix expansion
 * for '/en/...' without rewriting component link builders.
 */
export function localePrefix(locale: Locale = DEFAULT_LOCALE): string {
  return locale === DEFAULT_LOCALE ? '' : `/${locale}`;
}

export function buildDayPath(mmdd: string, locale: Locale = DEFAULT_LOCALE): string {
  return `${localePrefix(locale)}/${mmdd}/`;
}

export function buildEventPath(mmdd: string, slug: string, locale: Locale = DEFAULT_LOCALE): string {
  return `${localePrefix(locale)}/${mmdd}/${slug}/`;
}

export function buildDataUrl(path: string, locale: Locale = DEFAULT_LOCALE): string {
  const clean = path.replace(/^\/+/, '');
  return `/data/${locale}/${clean}`;
}
