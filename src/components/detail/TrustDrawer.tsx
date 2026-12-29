import { useEffect, useRef } from 'preact/hooks';
import type { HistoricalEvent, Locale } from '@/types/event';
import { getMessages } from '@/i18n';
import { getGradeToken } from '@/lib/theme';
import { isFiniteNumber, toSafeExternalUrl } from '@/lib/safe-url';
import { useAnimatedValue } from '@/lib/use-animated-presence';
import { useFocusTrap } from '@/lib/use-focus-trap';

export interface TrustDrawerProps {
  event: HistoricalEvent | null;
  locale?: Locale;
  onClose: () => void;
}

export function TrustDrawer({ event, locale = 'ko', onClose }: TrustDrawerProps) {
  const t = getMessages(locale);
  const { displayValue: activeEvent, phase } = useAnimatedValue(event, 160);
  const panelRef = useRef<HTMLDivElement | null>(null);

  useFocusTrap(Boolean(event), panelRef);

  useEffect(() => {
    if (!event) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [event, onClose]);

  if (!activeEvent) return null;

  const { weather } = activeEvent;
  const gradeToken = getGradeToken(weather.grade);
  const gradeCopy = t.weather.grades[weather.grade];
  const safeWeatherUrl = toSafeExternalUrl(weather.source_url);

  return (
    <div
      class={`fixed inset-0 z-[80] flex items-end justify-center bg-[var(--hwa-scrim)] backdrop-blur-sm sm:items-center sm:p-4 ${
        phase === 'enter' ? 'hwa-scrim-in' : 'hwa-scrim-out'
      }`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="trust-drawer-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        class={`max-h-[88dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-[var(--hwa-border)] bg-[var(--hwa-surface)] p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] text-[var(--hwa-text)] shadow-[var(--hwa-shadow-card)] sm:rounded-3xl ${
          phase === 'enter' ? 'hwa-sheet-in' : 'hwa-sheet-out'
        }`}
      >
        <div class="mx-auto mb-4 h-1 w-10 rounded-full bg-[var(--hwa-border-strong)] sm:hidden" />

        <div class="flex items-start justify-between gap-4">
          <div>
            <p class="text-xs font-semibold text-[var(--hwa-text-muted)]">
              {t.detail.trustDrawerTitle}
            </p>
            <h3 id="trust-drawer-title" class="mt-1 text-lg font-bold tracking-[-0.02em] text-[var(--hwa-text)]">
              {gradeCopy.name}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            class="rounded-full border border-[var(--hwa-border)] bg-[var(--hwa-surface-subtle)] px-3 py-1.5 text-xs font-medium text-[var(--hwa-text-secondary)] transition hover:border-[var(--hwa-border-strong)] hover:text-[var(--hwa-text)]"
            aria-label={t.nav.close}
          >
            {t.nav.close}
          </button>
        </div>

        <div class="mt-4 flex flex-wrap items-center gap-2">
          <span
            class="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold"
            style={{
              color: gradeToken.color,
              background: gradeToken.bg,
              border: `1px solid ${gradeToken.border}`,
            }}
          >
            <span
              class="h-2 w-2 rounded-full"
              style={{ background: gradeToken.color, boxShadow: `0 0 8px ${gradeToken.glow}` }}
            />
            {gradeCopy.badge}
          </span>
          {isFiniteNumber(weather.station_distance_km) && (
            <span class="rounded-full border border-[var(--hwa-border)] bg-[var(--hwa-surface-subtle)] px-2.5 py-1 text-[11px] font-medium tabular-nums text-[var(--hwa-text-secondary)]">
              {t.weather.stationDistance} {weather.station_distance_km} km
            </span>
          )}
        </div>

        <p class="mt-4 break-keep text-sm leading-relaxed text-[var(--hwa-text-secondary)]">{gradeCopy.detailDesc}</p>

        {weather.measurement === 'documentary' && (
          <div class="mt-4 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4">
            <div class="flex items-center gap-3">
              {weather.hanja_seal && (
                <div class="hanja-seal flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-xl font-bold">
                  {weather.hanja_seal}
                </div>
              )}
              <div>
                <p class="text-xs font-bold text-amber-700 dark:text-amber-200">{t.weather.noNumericTemp}</p>
                <p class="mt-0.5 text-xs leading-relaxed text-amber-900/80 dark:text-amber-100/80">
                  {t.weather.documentaryNotice}
                </p>
              </div>
            </div>
            {weather.raw_text && (
              <div class="mt-3 border-t border-amber-500/20 pt-3">
                <p class="text-[11px] font-semibold text-amber-700 dark:text-amber-300/80">{t.weather.rawTextHeading}</p>
                <p class="mt-1 text-sm font-medium leading-relaxed text-[var(--hwa-text)]">
                  「{weather.raw_text}」
                </p>
              </div>
            )}
          </div>
        )}

        {weather.uncertainty && (
          <div class="mt-4 rounded-2xl border border-[var(--hwa-border)] bg-[var(--hwa-surface-subtle)] p-4">
            <p class="text-[11px] font-bold text-[var(--hwa-text-muted)]">
              {t.weather.uncertaintyHeading}
            </p>
            <p class="mt-1 text-sm leading-relaxed text-[var(--hwa-text-secondary)]">{weather.uncertainty}</p>
          </div>
        )}

        {activeEvent.calendar_note && (
          <div class="mt-4 rounded-2xl border border-[var(--hwa-accent-border)] bg-[var(--hwa-accent-soft)] p-4">
            <p class="text-[11px] font-bold text-[var(--hwa-accent-text)]">
              {t.weather.calendarNoteHeading}
            </p>
            <p class="mt-1 text-sm leading-relaxed text-[var(--hwa-text)]">{activeEvent.calendar_note}</p>
          </div>
        )}

        {activeEvent.dateNeedsCheck && (
          <div class="mt-4 rounded-2xl border border-[var(--hwa-accent-border)] bg-[var(--hwa-surface-subtle)] p-4">
            <p class="text-[11px] font-bold text-[var(--hwa-accent-text)]">날짜 교차 확인 중</p>
            <p class="mt-1 text-xs leading-relaxed text-[var(--hwa-text-secondary)]">
              사료 간 날짜 표기 차이가 있어 추가 검증 대상으로 표시된 기록입니다.
            </p>
          </div>
        )}

        <div class="mt-5 space-y-2 border-t border-[var(--hwa-border-subtle)] pt-4 text-xs text-[var(--hwa-text-muted)]">
          <div>
            <span>{t.weather.sourceHeading}: </span>
            {safeWeatherUrl ? (
              <a
                href={safeWeatherUrl}
                target="_blank"
                rel="noopener noreferrer"
                class="font-medium text-[var(--hwa-accent-text)] underline underline-offset-4 hover:opacity-80"
              >
                {weather.source_name}
                <span class="whitespace-nowrap" aria-hidden="true">&nbsp;↗</span>
              </a>
            ) : (
              <span class="font-medium text-[var(--hwa-text)]">{weather.source_name}</span>
            )}
          </div>
          <div>
            <span>{t.weather.verifiedDate}: </span>
            <span class="font-medium tabular-nums text-[var(--hwa-text-secondary)]">{activeEvent.verified_date}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
