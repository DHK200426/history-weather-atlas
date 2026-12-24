export const SUPPORT_LINKS = {
  kofiUrl:
    (typeof import.meta !== 'undefined' && import.meta.env?.PUBLIC_KOFI_URL) ||
    'https://ko-fi.com/dhkim200426',
  domesticUrl:
    (typeof import.meta !== 'undefined' && import.meta.env?.PUBLIC_DOMESTIC_SUPPORT_URL) ||
    null,
} as const;
