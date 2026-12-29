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
    if (parsed.protocol === 'https:' && !parsed.username && !parsed.password) {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

const ALLOWED_IMAGE_HOSTS: ReadonlySet<string> = new Set(['upload.wikimedia.org']);

export function toSafeImageUrl(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  // Allow same-origin absolute paths like /og-default.png while blocking //evil.com and /\evil.com
  if (/^\/(?![/\\])/.test(trimmed) && !trimmed.includes('\\') && !/[\u0000-\u001f\u007f]/.test(trimmed)) {
    try {
      const resolved = new URL(trimmed, 'https://example.invalid');
      if (resolved.origin === 'https://example.invalid') {
        return trimmed;
      }
    } catch {
      return null;
    }
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    if (
      parsed.protocol === 'https:' &&
      ALLOWED_IMAGE_HOSTS.has(parsed.hostname) &&
      !parsed.username &&
      !parsed.password
    ) {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export function formatFiniteFixed(value: unknown, digits = 1): string | null {
  if (!isFiniteNumber(value)) return null;
  return value.toFixed(digits);
}
