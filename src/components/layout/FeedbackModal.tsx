import { useEffect, useRef, useState } from 'preact/hooks';
import type { Locale } from '@/types/event';
import {
  FEEDBACK_COOLDOWN_MS,
  FEEDBACK_KINDS,
  FEEDBACK_MESSAGE_MAX,
  buildFeedbackPayload,
  getFeedbackCooldownRemainingMs,
  isFeedbackConfigured,
  submitFeedback,
  type FeedbackKind,
} from '@/lib/feedback';
import { useAnimatedPresence } from '@/lib/use-animated-presence';
import { useFocusTrap } from '@/lib/use-focus-trap';

export interface FeedbackContext {
  eventId: string;
  eventTitle: string;
  /** Human-readable date label shown in the quiet context line (e.g. "1949년 4월 4일"). */
  dateLabel?: string | null;
}

export interface FeedbackModalProps {
  open: boolean;
  locale?: Locale;
  defaultKind?: FeedbackKind;
  /** Present only when opened from an event detail screen. */
  context?: FeedbackContext | null;
  onClose: () => void;
}

type FeedbackStatus = 'idle' | 'sending' | 'success';

const RATING_VALUES = [1, 2, 3, 4, 5] as const;

export function FeedbackModal({
  open,
  defaultKind = 'other',
  context = null,
  onClose,
}: FeedbackModalProps) {
  const configured = isFeedbackConfigured();
  const { mounted, phase } = useAnimatedPresence(open, 160);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const sessionRef = useRef(0);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const [kind, setKind] = useState<FeedbackKind>(defaultKind);
  const [rating, setRating] = useState<number | null>(null);
  const [message, setMessage] = useState('');
  const [hp, setHp] = useState('');
  const [status, setStatus] = useState<FeedbackStatus>('idle');
  const [error, setError] = useState<string | null>(null);
  const [cooldownLeft, setCooldownLeft] = useState(0);

  useFocusTrap(mounted, panelRef);

  // Reset the form whenever the sheet opens, and invalidate any in-flight submission on close.
  useEffect(() => {
    sessionRef.current += 1;
    if (!open) return;
    setKind(defaultKind);
    setRating(null);
    setMessage('');
    setHp('');
    setStatus('idle');
    setError(null);
    setCooldownLeft(getFeedbackCooldownRemainingMs());
  }, [open, defaultKind]);

  // Close on Escape (capture phase so the detail view / map below never reacts) and keep arrow
  // keys from switching slides/cards behind the modal.
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        onCloseRef.current();
        return;
      }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === '[' || e.key === ']') {
        const target = e.target as HTMLElement | null;
        if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
          return;
        }
        e.stopPropagation();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open]);

  // Live cooldown countdown while the modal is open.
  useEffect(() => {
    if (!open) return;
    const tick = () => setCooldownLeft(getFeedbackCooldownRemainingMs());
    tick();
    const timer = window.setInterval(tick, 250);
    return () => window.clearInterval(timer);
  }, [open, status]);

  // Auto-dismiss after a successful submission.
  useEffect(() => {
    if (!open || status !== 'success') return;
    const timer = window.setTimeout(() => onCloseRef.current(), 2500);
    return () => window.clearTimeout(timer);
  }, [open, status]);

  if (!mounted) return null;

  const handleClose = () => {
    sessionRef.current += 1;
    onClose();
  };

  const sending = status === 'sending';
  const cooldownSeconds = Math.ceil(cooldownLeft / 1000);
  const inCooldown = cooldownLeft > 0;
  const canSubmit = rating !== null;
  const submitDisabled = !configured || sending || inCooldown || !canSubmit;
  const submitLabel = sending
    ? '보내는 중…'
    : inCooldown
      ? `잠시 후 다시 보내기 (${cooldownSeconds}초)`
      : '보내기';

  const handleSubmit = async (e: Event) => {
    e.preventDefault();
    if (sending) return;
    if (!configured) {
      setError('피드백 창구 연결 대기 중이에요. 지금은 의견을 보낼 수 없어요.');
      return;
    }
    if (!canSubmit) {
      setError('별점을 선택해 주세요.');
      return;
    }
    const remaining = getFeedbackCooldownRemainingMs();
    if (remaining > 0) {
      setCooldownLeft(remaining);
      return;
    }

    const payload = buildFeedbackPayload({
      hp,
      kind,
      rating,
      message,
      page: typeof window !== 'undefined' ? window.location.pathname : '',
      eventId: context?.eventId ?? null,
      eventTitle: context?.eventTitle ?? null,
    });

    const session = sessionRef.current;
    setStatus('sending');
    setError(null);
    const result = await submitFeedback(payload);
    if (sessionRef.current !== session) return;

    if (result.ok) {
      setStatus('success');
      setCooldownLeft(getFeedbackCooldownRemainingMs());
      return;
    }

    setStatus('idle');
    if (result.reason === 'cooldown') {
      setCooldownLeft(result.retryAfterMs ?? FEEDBACK_COOLDOWN_MS);
    } else if (result.reason === 'disabled') {
      setError('피드백 창구 연결 대기 중이에요. 지금은 의견을 보낼 수 없어요.');
    } else if (result.reason === 'empty') {
      setError('별점을 선택해 주세요.');
    } else {
      setError('전송하지 못했어요. 잠시 후 다시 시도해 주세요');
    }
  };

  const contextLine = context
    ? `대상: ${context.dateLabel ? `${context.dateLabel} · ` : ''}${context.eventTitle}`
    : null;

  return (
    <div
      class={`fixed inset-0 z-[90] flex items-end justify-center bg-[var(--hwa-scrim)] backdrop-blur-sm sm:items-center sm:p-4 ${
        phase === 'enter' ? 'hwa-scrim-in' : 'hwa-scrim-out'
      }`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="feedback-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div
        ref={panelRef}
        class={`hwa-liquid-popover relative max-h-[90dvh] w-full max-w-[400px] overflow-y-auto rounded-t-3xl p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-[var(--hwa-text)] sm:rounded-3xl sm:p-6 ${
          phase === 'enter' ? 'hwa-sheet-in' : 'hwa-sheet-out'
        }`}
      >
        <div class="mx-auto mb-3 h-1 w-10 rounded-full bg-[var(--hwa-border-strong)] sm:hidden" />

        <div class="flex items-center justify-between gap-2">
          <h2 id="feedback-modal-title" class="text-base font-bold tracking-[-0.02em] text-[var(--hwa-text)]">
            피드백 보내기
          </h2>
          <button
            type="button"
            onClick={handleClose}
            class="relative flex h-10 items-center justify-center rounded-full border border-[var(--hwa-border)] bg-[var(--hwa-surface-subtle)] px-3.5 text-xs font-medium text-[var(--hwa-text-secondary)] transition after:absolute after:-inset-1 hover:border-[var(--hwa-border-strong)] hover:text-[var(--hwa-text)]"
          >
            닫기
          </button>
        </div>

        {contextLine && (
          <p
            class="mt-2 truncate text-xs font-medium text-[var(--hwa-text-muted)]"
            title={contextLine}
            data-feedback-context
          >
            {contextLine}
          </p>
        )}

        {status === 'success' ? (
          <div
            class="mt-5 flex flex-col items-center rounded-2xl border border-[var(--hwa-border-subtle)] bg-[var(--hwa-surface-subtle)] px-4 py-7 text-center"
            role="status"
            aria-live="polite"
          >
            <span
              class="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--hwa-chip-active-bg)] text-base font-bold text-[var(--hwa-chip-active-text)]"
              aria-hidden="true"
            >
              ✓
            </span>
            <p class="mt-3 text-sm font-bold text-[var(--hwa-text)]">의견이 전달됐어요</p>
            <button
              type="button"
              onClick={handleClose}
              class="mt-4 inline-flex h-9 items-center justify-center rounded-full border border-[var(--hwa-border)] bg-[var(--hwa-surface-subtle)] px-4 text-xs font-semibold text-[var(--hwa-text)] transition hover:border-[var(--hwa-border-strong)] hover:bg-[var(--hwa-surface-hover)]"
            >
              닫기
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} class="mt-4" noValidate>
            <div aria-hidden="true" class="sr-only">
              <label>
                hp
                <input
                  type="text"
                  name="hp"
                  autoComplete="off"
                  tabIndex={-1}
                  value={hp}
                  onInput={(e) => setHp(e.currentTarget.value)}
                />
              </label>
            </div>

            {!configured && (
              <p
                id="feedback-disabled-note"
                class="mb-3 rounded-2xl border border-[var(--hwa-border)] bg-[var(--hwa-surface-subtle)] px-3 py-2.5 text-xs leading-relaxed text-[var(--hwa-text-secondary)]"
                role="status"
              >
                피드백 창구 연결 대기 중이에요. 지금은 의견을 보낼 수 없어요.
              </p>
            )}

            {/* Category chips */}
            <p class="text-[11px] font-bold text-[var(--hwa-text-muted)]">분류</p>
            <div class="mt-1.5 flex flex-wrap gap-1.5" role="group" aria-label="피드백 분류">
              {FEEDBACK_KINDS.map((option) => {
                const selected = kind === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setKind(option.id)}
                    class={`h-9 rounded-full border px-3 text-xs font-semibold transition ${
                      selected
                        ? 'border-transparent bg-[var(--hwa-chip-active-bg)] text-[var(--hwa-chip-active-text)]'
                        : 'border-[var(--hwa-border)] bg-[var(--hwa-surface-subtle)] text-[var(--hwa-text-secondary)] hover:border-[var(--hwa-border-strong)] hover:text-[var(--hwa-text)]'
                    }`}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>

            {/* Required star rating */}
            <div class="mt-4 flex items-center justify-between gap-2">
              <p class="text-[11px] font-bold text-[var(--hwa-text-muted)]">별점</p>
              {rating !== null && (
                <span class="text-[11px] font-medium tabular-nums text-[var(--hwa-text-muted)]" aria-live="polite">
                  {rating} / 5
                </span>
              )}
            </div>
            <div class="mt-0.5 flex items-center gap-1" role="group" aria-label="별점 선택">
              {RATING_VALUES.map((value) => {
                const active = rating !== null && value <= rating;
                const selected = rating === value;
                return (
                  <button
                    key={value}
                    type="button"
                    aria-label={`${value}점`}
                    aria-pressed={selected}
                    onClick={() => setRating(value)}
                    class={`flex h-10 w-10 items-center justify-center rounded-full transition ${
                      active
                        ? 'text-amber-500 dark:text-amber-300'
                        : 'text-[var(--hwa-text-muted)] hover:text-[var(--hwa-text-secondary)]'
                    } hover:bg-[var(--hwa-surface-subtle)] focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--hwa-accent)]`}
                  >
                    <svg
                      class="h-6 w-6"
                      viewBox="0 0 24 24"
                      fill={active ? 'currentColor' : 'none'}
                      stroke="currentColor"
                      stroke-width="1.8"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M12 2.75l2.85 5.78 6.38.93-4.62 4.5 1.09 6.36L12 17.32l-5.7 3 1.09-6.36-4.62-4.5 6.38-.93L12 2.75z" />
                    </svg>
                  </button>
                );
              })}
            </div>
            {rating === null && (
              <p class="mt-1 text-[11px] font-medium text-[var(--hwa-text-muted)]" role="status">
                별점을 선택해 주세요
              </p>
            )}

            {/* Message (optional) */}
            <div class="mt-4">
              <label for="feedback-message" class="text-[11px] font-bold text-[var(--hwa-text-muted)]">
                내용 (선택)
              </label>
              <textarea
                id="feedback-message"
                name="message"
                rows={4}
                maxLength={FEEDBACK_MESSAGE_MAX}
                value={message}
                onInput={(e) => setMessage(e.currentTarget.value.slice(0, FEEDBACK_MESSAGE_MAX))}
                placeholder="어떤 점이 아쉬웠는지 간단히 적어 주세요 (선택)"
                class="mt-1.5 block w-full resize-none rounded-2xl border border-[var(--hwa-border)] bg-[var(--hwa-surface-subtle)] px-3 py-2.5 text-sm leading-relaxed text-[var(--hwa-text)] placeholder:text-[var(--hwa-text-muted)] transition focus:border-[var(--hwa-accent)] focus:outline-none focus:ring-2 focus:ring-[var(--hwa-accent)]/30"
              />
              <div class="mt-1 flex items-center justify-end text-[11px] tabular-nums text-[var(--hwa-text-muted)]">
                <span>{message.length} / 1,000</span>
              </div>
            </div>

            {error && (
              <p class="mt-1 text-xs font-medium text-rose-500 dark:text-rose-300" role="alert">
                {error}
              </p>
            )}
            {!error && inCooldown && (
              <p class="mt-1 text-xs text-[var(--hwa-text-muted)]" role="status">
                10초에 한 번 보낼 수 있어요. {cooldownSeconds}초 후에 다시 보낼 수 있어요.
              </p>
            )}

            <p class="mt-3 text-[11px] leading-relaxed text-[var(--hwa-text-muted)]">
              연락처 같은 개인정보는 적지 마세요.
            </p>

            <button
              type="submit"
              disabled={submitDisabled}
              class="mt-3 flex h-10 w-full items-center justify-center rounded-xl bg-[var(--hwa-chip-active-bg)] px-4 text-xs font-bold tabular-nums text-[var(--hwa-chip-active-text)] transition hover:opacity-90 focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--hwa-accent)] disabled:cursor-not-allowed disabled:opacity-45"
            >
              {submitLabel}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
