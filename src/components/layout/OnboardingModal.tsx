import { useEffect, useRef } from 'preact/hooks';
import type { Locale } from '@/types/event';
import { getOnboardingMessages } from '@/i18n';
import { useAnimatedPresence } from '@/lib/use-animated-presence';
import { useFocusTrap } from '@/lib/use-focus-trap';

export const ONBOARDING_STORAGE_KEY = 'hwa_onboarding_seen_v1';

export function hasSeenOnboarding(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    return window.localStorage.getItem(ONBOARDING_STORAGE_KEY) === '1';
  } catch {
    return true;
  }
}

export function markOnboardingSeen(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(ONBOARDING_STORAGE_KEY, '1');
  } catch {
    // Ignore private mode / quota errors
  }
}

export interface OnboardingModalProps {
  open: boolean;
  locale?: Locale;
  onClose: () => void;
}

/**
 * Minimal one-time first-visit onboarding card.
 * Dismisses via Start button, backdrop click, or Escape and immediately persists to localStorage.
 */
export function OnboardingModal({ open, locale = 'ko', onClose }: OnboardingModalProps) {
  const copy = getOnboardingMessages(locale);
  const { mounted, phase } = useAnimatedPresence(open, 150);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const startBtnRef = useRef<HTMLButtonElement | null>(null);

  useFocusTrap(open, panelRef, startBtnRef);

  const handleDismiss = () => {
    markOnboardingSeen();
    onClose();
  };

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (e.defaultPrevented) return;
        e.preventDefault();
        markOnboardingSeen();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!mounted) return null;

  return (
    <div
      class={`fixed inset-0 z-[75] flex items-center justify-center bg-[var(--hwa-scrim)] p-4 backdrop-blur-sm ${
        phase === 'enter' ? 'hwa-scrim-in' : 'hwa-scrim-out'
      }`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="onboarding-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleDismiss();
      }}
    >
      <div
        ref={panelRef}
        class={`hwa-liquid-popover w-full max-w-[356px] rounded-2xl border border-[var(--hwa-border)] p-6 text-[var(--hwa-text)] sm:max-w-[380px] sm:p-7 ${
          phase === 'enter' ? 'hwa-sheet-in' : 'hwa-sheet-out'
        }`}
      >
        <h2
          id="onboarding-title"
          class="text-lg font-bold tracking-[-0.02em] text-[var(--hwa-text)]"
        >
          {copy.title}
        </h2>
        <p class="mt-2 break-keep text-[13px] leading-relaxed text-[var(--hwa-text-secondary)]">
          {copy.subtitle}
        </p>

        <ol class="mt-5 space-y-2.5 border-t border-[var(--hwa-border-subtle)] pt-4">
          {copy.steps.map((step, idx) => (
            <li key={idx} class="flex items-baseline gap-3 text-[13px] leading-snug">
              <span class="w-3 shrink-0 text-xs font-semibold tabular-nums text-[var(--hwa-text-muted)]">
                {idx + 1}
              </span>
              <span class="break-keep text-[var(--hwa-text)]">{step}</span>
            </li>
          ))}
        </ol>

        <button
          ref={startBtnRef}
          type="button"
          onClick={handleDismiss}
          class="mt-6 flex h-11 w-full items-center justify-center rounded-full bg-[var(--hwa-chip-active-bg)] text-sm font-bold text-[var(--hwa-chip-active-text)] transition hover:opacity-90 active:scale-[0.98]"
        >
          {copy.start}
        </button>
      </div>
    </div>
  );
}
