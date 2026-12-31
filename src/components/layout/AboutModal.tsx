import { useRef } from 'preact/hooks';
import type { Locale } from '@/types/event';
import { getMessages, getOnboardingMessages } from '@/i18n';
import { getGradeToken } from '@/lib/theme';
import { getSupportUrl } from '@/lib/support';
import { toSafeExternalUrl } from '@/lib/safe-url';
import { useAnimatedPresence } from '@/lib/use-animated-presence';
import { useFocusTrap } from '@/lib/use-focus-trap';

export interface AboutModalProps {
  open: boolean;
  locale?: Locale;
  onClose: () => void;
  onOpenOnboarding?: () => void;
  onOpenFeedback?: () => void;
}

const WEATHER_STACK = [
  { era: '1940~현재', source: 'ERA5 (~25km)', grade: 'A' as const },
  { era: '1904~현재', source: '기상청 ASOS · GHCN', grade: 'S' as const },
  { era: '1806~1939', source: 'NOAA 20CRv3 (~75km)', grade: 'B' as const },
  { era: '1772~현재', source: 'Met Office HadCET', grade: 'S' as const },
  { era: '1623~1910', source: '승정원일기', grade: 'S' as const },
  { era: 'BC 57~1494', source: '실록 · 삼국사기 사료', grade: 'C' as const },
];

const DREAMBOAT_ARTICLE_URL =
  'https://dreamboat.kr/discover/sky-of-that-day-past-weather-history-map';

/**
 * Compact Liquid Glass popover panel anchored under the About button,
 * sharing the exact same top layer (z-50) as the map style popover.
 */
export function AboutModal({ open, locale = 'ko', onClose, onOpenOnboarding, onOpenFeedback }: AboutModalProps) {
  const t = getMessages(locale);
  const onboardingCopy = getOnboardingMessages(locale);
  const supportUrl = toSafeExternalUrl(getSupportUrl(locale));
  const { mounted, phase } = useAnimatedPresence(open, 130);
  const panelRef = useRef<HTMLDivElement | null>(null);

  useFocusTrap(open, panelRef);

  if (!mounted) return null;

  return (
    <div
      id="about-modal-popover"
      ref={panelRef}
      class={`hwa-liquid-popover hwa-about-popover absolute top-full right-0 z-[60] mt-2 max-h-[72dvh] w-[min(320px,calc(100vw-1.5rem))] overflow-y-auto rounded-2xl p-4 text-[var(--hwa-text)] ${
        phase === 'enter' ? 'hwa-popover-in' : 'hwa-popover-out'
      }`}
      role="region"
      aria-labelledby="about-modal-title"
    >
      <div class="flex items-center justify-between gap-2">
        <h2 id="about-modal-title" class="text-sm font-bold tracking-[-0.02em] text-[var(--hwa-text)]">
          {t.site.name}
        </h2>
        <button
          type="button"
          onClick={onClose}
          class="relative -mr-1.5 flex h-10 w-10 items-center justify-center rounded-full text-xs text-[var(--hwa-text-muted)] transition after:absolute after:-inset-0.5 hover:bg-[var(--hwa-surface-subtle)] hover:text-[var(--hwa-text)]"
          aria-label={t.nav.close}
        >
          ✕
        </button>
      </div>

      <p class="mt-2 break-keep text-xs leading-relaxed text-[var(--hwa-text-secondary)]">
        날짜별 역사 사건과 그날의 실제 기상 기록을 지도 위에서 탐색하는 정적 아카이브입니다. 사료 기록에는 기온을 추정하지 않습니다.
      </p>

      <div class="mt-3.5 space-y-1.5">
        <p class="text-[11px] font-bold text-[var(--hwa-text-muted)]">기상 데이터 출처</p>
        <div class="divide-y divide-[var(--hwa-border-subtle)] overflow-hidden rounded-xl border border-[var(--hwa-border-subtle)] bg-[var(--hwa-surface-subtle)]">
          {WEATHER_STACK.map((row) => {
            const gt = getGradeToken(row.grade);
            return (
              <div key={row.era} class="flex items-center justify-between gap-2 px-2.5 py-1.5 text-[11px]">
                <span class="min-w-0 truncate text-[var(--hwa-text-secondary)]">
                  <strong class="font-semibold text-[var(--hwa-text)]">{row.era}</strong> · {row.source}
                </span>
                <span
                  class="shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none"
                  style={{ color: gt.color, background: gt.bg, border: `1px solid ${gt.border}` }}
                >
                  {row.grade}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {(onOpenOnboarding || onOpenFeedback || supportUrl) && (
        <div class="mt-3.5 space-y-2 border-t border-[var(--hwa-border-subtle)] pt-3">
          {onOpenOnboarding && (
            <button
              type="button"
              onClick={onOpenOnboarding}
              class="flex h-9 w-full items-center justify-center rounded-full border border-[var(--hwa-border)] bg-[var(--hwa-surface-subtle)] text-xs font-semibold text-[var(--hwa-text)] transition hover:border-[var(--hwa-border-strong)] hover:bg-[var(--hwa-surface-hover)]"
            >
              {onboardingCopy.reopenLabel}
            </button>
          )}
          {onOpenFeedback && (
            <button
              type="button"
              onClick={onOpenFeedback}
              class="flex h-9 w-full items-center justify-center rounded-full border border-[var(--hwa-border)] bg-[var(--hwa-surface-subtle)] text-xs font-semibold text-[var(--hwa-text)] transition hover:border-[var(--hwa-border-strong)] hover:bg-[var(--hwa-surface-hover)]"
            >
              피드백 보내기
            </button>
          )}
          {supportUrl && (
            <a
              href={supportUrl}
              target="_blank"
              rel="noopener noreferrer"
              class="flex h-9 w-full items-center justify-center gap-1.5 rounded-full border border-[var(--hwa-border)] bg-[var(--hwa-surface-subtle)] text-xs font-semibold text-[var(--hwa-text)] transition hover:border-[var(--hwa-border-strong)] hover:bg-[var(--hwa-surface-hover)]"
            >
              <span aria-hidden="true">☕</span>
              <span>{t.about.supportLabel}</span>
            </a>
          )}
        </div>
      )}

      <div class="mt-3.5 border-t border-[var(--hwa-border-subtle)] pt-3">
        <a
          href={DREAMBOAT_ARTICLE_URL}
          target="_blank"
          rel="noopener noreferrer"
          class="inline-flex items-center gap-1 text-[11px] text-[var(--hwa-text-muted)] underline underline-offset-2 transition hover:text-[var(--hwa-text)]"
        >
          드림보트 소개 글 보기
          <span aria-hidden="true">↗</span>
        </a>
      </div>
    </div>
  );
}
