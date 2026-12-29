/**
 * Feedback submission helper for 그날의 하늘.
 *
 * - Endpoint is configured at build time through `PUBLIC_FEEDBACK_URL` (an https Google Apps Script
 *   web-app URL or compatible endpoint). When it is empty or invalid, the UI stays intact and simply
 *   refuses to send with a gentle "연결 대기" notice.
 * - Requests are sent as `text/plain;charset=utf-8` JSON to avoid a CORS preflight on Google Apps
 *   Script, with a 10s AbortController timeout, a 1,000-char message cap, a hidden honeypot `hp`
 *   field, and a 10s localStorage cooldown (`hwa_feedback_last_at`).
 */

export type FeedbackKind =
  | 'missing_event'
  | 'wrong_event'
  | 'wrong_location'
  | 'wrong_weather'
  | 'other';

export interface FeedbackKindOption {
  id: FeedbackKind;
  label: string;
}

export const FEEDBACK_KINDS: readonly FeedbackKindOption[] = [
  { id: 'missing_event', label: '원하는 사건 없음' },
  { id: 'wrong_event', label: '사건 정보 이상' },
  { id: 'wrong_location', label: '위치 이상' },
  { id: 'wrong_weather', label: '날씨 이상' },
  { id: 'other', label: '기타 의견' },
] as const;

export const FEEDBACK_MESSAGE_MAX = 1000;
export const FEEDBACK_COOLDOWN_MS = 10_000;
export const FEEDBACK_TIMEOUT_MS = 10_000;
export const FEEDBACK_COOLDOWN_KEY = 'hwa_feedback_last_at';

function resolveFeedbackEndpoint(): string {
  const raw =
    typeof import.meta !== 'undefined' &&
    typeof import.meta.env?.PUBLIC_FEEDBACK_URL === 'string'
      ? import.meta.env.PUBLIC_FEEDBACK_URL.trim()
      : '';
  if (!raw) return '';
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'https:' && !parsed.username && !parsed.password) {
      return parsed.toString();
    }
  } catch {
    // Invalid URL — fall through to disabled state.
  }
  return '';
}

/** Validated https endpoint, or an empty string when `PUBLIC_FEEDBACK_URL` is unset/invalid. */
export const FEEDBACK_ENDPOINT = resolveFeedbackEndpoint();

export function isFeedbackConfigured(): boolean {
  return FEEDBACK_ENDPOINT.length > 0;
}

export function isFeedbackKind(value: unknown): value is FeedbackKind {
  return typeof value === 'string' && FEEDBACK_KINDS.some((k) => k.id === value);
}

export function getFeedbackKindLabel(kind: FeedbackKind): string {
  return FEEDBACK_KINDS.find((k) => k.id === kind)?.label ?? FEEDBACK_KINDS[FEEDBACK_KINDS.length - 1].label;
}

export function normalizeFeedbackRating(raw: number | null | undefined): number | null {
  return typeof raw === 'number' && Number.isInteger(raw) && raw >= 1 && raw <= 5 ? raw : null;
}

export function normalizeFeedbackMessage(raw: string | null | undefined): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().slice(0, FEEDBACK_MESSAGE_MAX);
}

export interface FeedbackPayload {
  hp: string;
  kind: FeedbackKind;
  kindLabel: string;
  rating: number | null;
  message: string;
  page: string;
  eventId: string | null;
  eventTitle: string | null;
}

export interface BuildFeedbackPayloadInput {
  hp?: string | null;
  kind: FeedbackKind;
  rating?: number | null;
  message?: string | null;
  page?: string | null;
  eventId?: string | null;
  eventTitle?: string | null;
}

export function buildFeedbackPayload(input: BuildFeedbackPayloadInput): FeedbackPayload {
  const kind = isFeedbackKind(input.kind) ? input.kind : 'other';
  const page =
    typeof input.page === 'string' && input.page.trim()
      ? input.page.trim()
      : typeof window !== 'undefined'
        ? window.location.pathname
        : '';
  const eventId = typeof input.eventId === 'string' && input.eventId.trim() ? input.eventId.trim() : null;
  const eventTitle =
    typeof input.eventTitle === 'string' && input.eventTitle.trim() ? input.eventTitle.trim() : null;
  return {
    hp: typeof input.hp === 'string' ? input.hp.slice(0, 200) : '',
    kind,
    kindLabel: getFeedbackKindLabel(kind),
    rating: normalizeFeedbackRating(input.rating),
    message: normalizeFeedbackMessage(input.message),
    page,
    eventId,
    eventTitle,
  };
}

function readFeedbackLastAt(): number {
  if (typeof window === 'undefined') return 0;
  try {
    const raw = window.localStorage.getItem(FEEDBACK_COOLDOWN_KEY);
    const parsed = raw ? Number.parseInt(raw, 10) : 0;
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

export function getFeedbackCooldownRemainingMs(now: number = Date.now()): number {
  const last = readFeedbackLastAt();
  if (!last) return 0;
  const elapsed = now - last;
  if (elapsed < 0) return FEEDBACK_COOLDOWN_MS;
  return Math.max(0, FEEDBACK_COOLDOWN_MS - elapsed);
}

export function markFeedbackSent(now: number = Date.now()): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(FEEDBACK_COOLDOWN_KEY, String(now));
  } catch {
    // Storage may be unavailable (private mode) — cooldown simply degrades.
  }
}

export type FeedbackSubmitFailure = 'disabled' | 'cooldown' | 'empty' | 'timeout' | 'network';

export type FeedbackSubmitResult =
  | { ok: true }
  | { ok: false; reason: FeedbackSubmitFailure; retryAfterMs?: number };

/**
 * Submit a feedback payload. Resolves to a result object and never throws.
 */
export async function submitFeedback(payload: FeedbackPayload): Promise<FeedbackSubmitResult> {
  if (!FEEDBACK_ENDPOINT) return { ok: false, reason: 'disabled' };

  // Honeypot was filled — silently pretend success without sending anything.
  if (payload.hp.trim()) return { ok: true };

  const remaining = getFeedbackCooldownRemainingMs();
  if (remaining > 0) return { ok: false, reason: 'cooldown', retryAfterMs: remaining };

  // Rating (1~5) is required; the written message is optional.
  if (normalizeFeedbackRating(payload.rating) === null) {
    return { ok: false, reason: 'empty' };
  }

  const controller = new AbortController();
  let timedOut = false;
  const timer = window.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, FEEDBACK_TIMEOUT_MS);

  try {
    const res = await fetch(FEEDBACK_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload),
      signal: controller.signal,
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'follow',
    });
    if (!res.ok) return { ok: false, reason: 'network' };
    markFeedbackSent();
    return { ok: true };
  } catch (err) {
    if (timedOut || (err instanceof Error && err.name === 'AbortError')) {
      return { ok: false, reason: 'timeout' };
    }
    return { ok: false, reason: 'network' };
  } finally {
    window.clearTimeout(timer);
  }
}
