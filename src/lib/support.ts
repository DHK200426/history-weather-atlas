import type { Locale } from '@/types/event';

/**
 * 후원 링크: 한국어(KO)는 리틀리, 영어(EN)는 Ko-fi.
 * 환경 변수(PUBLIC_LITTLY_URL / PUBLIC_KOFI_URL)로 덮어쓸 수 있습니다.
 */
export const SUPPORT_LINKS = {
  ko:
    (typeof import.meta !== 'undefined' && import.meta.env?.PUBLIC_LITTLY_URL) ||
    'https://litt.ly/_dhkim200426',
  en:
    (typeof import.meta !== 'undefined' && import.meta.env?.PUBLIC_KOFI_URL) ||
    'https://ko-fi.com/dhkim200426',
} as const;

export function getSupportUrl(locale: Locale = 'ko'): string {
  return locale === 'en' ? SUPPORT_LINKS.en : SUPPORT_LINKS.ko;
}
