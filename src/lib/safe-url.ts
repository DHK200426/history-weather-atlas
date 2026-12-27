/**
 * Security & defensive formatting helpers:
 * - Strict URL scheme allowlist (blocks javascript:, data:, vbscript:, file:, etc.)
 * - Finite-number guards preventing NaN / null / undefined display or .toFixed() crashes
 */

export function toSafeExternalUrl(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function toSafeImageUrl(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  // Allow same-origin absolute paths like /og-default.png (reject protocol-relative //evil.com)
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed;
  }
  return toSafeExternalUrl(trimmed);
}

export function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export function formatFiniteFixed(value: unknown, digits = 1): string | null {
  if (!isFiniteNumber(value)) return null;
  return value.toFixed(digits);
}
