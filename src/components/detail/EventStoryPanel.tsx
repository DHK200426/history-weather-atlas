import type { HistoricalEvent, Locale } from '@/types/event';
import { buildEventPath, getMessages } from '@/i18n';
import { getSupportUrl } from '@/lib/support';
import type { ComparisonWeatherResult } from '@/lib/weather-compare';
import type { RelatedEvent } from '@/lib/related';
import { WeatherComparisonCard } from '@/components/detail/WeatherComparisonCard';
import { formatSolarYearShort } from '@/lib/date-utils';
import { isFiniteNumber, toSafeExternalUrl } from '@/lib/safe-url';

export interface EventStoryPanelProps {
  event: HistoricalEvent;
  locale?: Locale;
  comparison?: ComparisonWeatherResult | null;
  comparisonLoading?: boolean;
  relatedEvents?: RelatedEvent[];
  onShare: () => void;
  onDownloadCard: () => void;
  onFeedback?: () => void;
}

/**
 * Unified, single-surface Liquid Glass editorial sheet.
 * Styled 100% through CSS theme tokens so dark/light switching is instant and consistent.
 */
export function EventStoryPanel({
  event,
  locale = 'ko',
  comparison = null,
  comparisonLoading = false,
  relatedEvents = [],
  onShare,
  onDownloadCard,
  onFeedback,
}: EventStoryPanelProps) {
  const t = getMessages(locale);
  const supportUrl = toSafeExternalUrl(getSupportUrl(locale));
  const safeWeatherUrl = toSafeExternalUrl(event.weather.source_url);

  return (
    <div class="mx-auto max-w-3xl px-4 pt-3 pb-[max(3.5rem,env(safe-area-inset-bottom))] sm:px-8 sm:pt-4">
      <article class="hwa-liquid-sheet space-y-7 rounded-[28px] p-6 text-[var(--hwa-text)] sm:p-10">
        {/* Title & Date Header */}
        <header class="space-y-1.5">
          <p class="text-xs font-medium tabular-nums text-[var(--hwa-text-muted)]">
            {event.display_date} · {event.location.name}
          </p>
          <h2 class="break-keep text-xl font-bold tracking-[-0.02em] text-[var(--hwa-text)] sm:text-2xl">
            {event.title}
          </h2>
        </header>

        {/* Weather Comparison */}
        <div class="border-t border-[var(--hwa-border-subtle)] pt-6">
          <WeatherComparisonCard
            event={event}
            comparison={comparison}
            loading={comparisonLoading}
          />
        </div>

        {/* Summary */}
        <section class="space-y-2 border-t border-[var(--hwa-border-subtle)] pt-6">
          <h2 class="text-xs font-bold tracking-tight text-[var(--hwa-accent-text)]">
            {t.detail.summaryHeading}
          </h2>
          <p class="break-keep text-[15px] leading-[1.85] text-[var(--hwa-text-secondary)]">
            {event.editorial.summary}
          </p>
        </section>

        {/* Weather Context */}
        <section class="space-y-2 border-t border-[var(--hwa-border-subtle)] pt-6">
          <h2 class="text-xs font-bold tracking-tight text-[var(--hwa-accent-text)]">
            {t.detail.weatherContextHeading}
          </h2>
          <p class="break-keep text-[15px] leading-[1.85] text-[var(--hwa-text-secondary)]">
            {event.editorial.weather_context}
          </p>
          {event.weather.uncertainty && (
            <p class="break-keep pt-1 text-xs leading-relaxed text-[var(--hwa-text-muted)]">
              {event.weather.uncertainty}
            </p>
          )}
        </section>

        {/* Historical Significance */}
        <section class="space-y-2 border-t border-[var(--hwa-border-subtle)] pt-6">
          <h2 class="text-xs font-bold tracking-tight text-[var(--hwa-accent-text)]">
            {t.detail.significanceHeading}
          </h2>
          <p class="break-keep text-[15px] leading-[1.85] text-[var(--hwa-text-secondary)]">
            {event.editorial.significance}
          </p>
        </section>

        {/* Primary Chronicle Excerpt */}
        {event.weather.raw_text && (
          <section class="space-y-2 border-t border-[var(--hwa-border-subtle)] pt-6">
            <h2 class="text-xs font-bold tracking-tight text-[var(--hwa-accent-text)]">
              {t.weather.rawTextHeading}
            </h2>
            <p class="break-keep text-[15px] font-medium leading-[1.8] text-[var(--hwa-text)]">
              「{event.weather.raw_text}」
            </p>
          </section>
        )}

        {/* Calendar Conversion Note */}
        {event.calendar_note && (
          <section class="space-y-1.5 border-t border-[var(--hwa-border-subtle)] pt-6">
            <h2 class="text-xs font-bold tracking-tight text-[var(--hwa-accent-text)]">
              {t.weather.calendarNoteHeading}
            </h2>
            <p class="break-keep text-xs leading-relaxed text-[var(--hwa-text-muted)]">
              {event.calendar_note}
            </p>
          </section>
        )}

        {/* Related Historical Events */}
        {relatedEvents.length > 0 && (
          <section class="space-y-3 border-t border-[var(--hwa-border-subtle)] pt-6">
            <h2 class="text-xs font-bold tracking-tight text-[var(--hwa-accent-text)]">
              연관 사건
            </h2>
            <ul class="divide-y divide-[var(--hwa-border-subtle)] overflow-hidden rounded-2xl border border-[var(--hwa-border-subtle)] bg-[var(--hwa-surface-subtle)]">
              {relatedEvents.map((rel) => (
                <li key={rel.id}>
                  <a
                    href={buildEventPath(rel.mmdd, rel.slug, locale)}
                    class="group flex items-center justify-between gap-3 px-3.5 py-3 transition hover:bg-[var(--hwa-surface-hover)]"
                  >
                    <div class="min-w-0 flex-1 space-y-1">
                      <div class="flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span class="font-bold tabular-nums text-[var(--hwa-accent-text)]">
                          {formatSolarYearShort(rel.year)}
                        </span>
                        <span class="text-[var(--hwa-text-muted)]" aria-hidden="true">·</span>
                        <span class="rounded-full border border-[var(--hwa-border)] bg-[var(--hwa-surface-glass)] px-2 py-0.5 text-[11px] font-medium text-[var(--hwa-text-secondary)]">
                          {rel.relation}
                        </span>
                      </div>
                      <p class="break-keep text-sm font-semibold text-[var(--hwa-text)] group-hover:text-[var(--hwa-accent-text)]">
                        {rel.title_ko}
                      </p>
                    </div>
                    <span
                      class="shrink-0 text-xs font-semibold text-[var(--hwa-text-muted)] transition group-hover:translate-x-0.5 group-hover:text-[var(--hwa-accent-text)]"
                      aria-hidden="true"
                    >
                      →
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* Footer: Sources + Single Action Row */}
        <footer class="space-y-5 border-t border-[var(--hwa-border-subtle)] pt-6">
          <div class="space-y-2 text-xs">
            <h2 class="text-xs font-bold tracking-tight text-[var(--hwa-accent-text)]">
              {t.detail.sourcesHeading}
            </h2>
            <ul class="space-y-1.5">
              <li>
                {safeWeatherUrl ? (
                  <a
                    href={safeWeatherUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    class="font-medium text-[var(--hwa-accent-text)] underline underline-offset-4 hover:opacity-80"
                  >
                    {event.weather.source_name}
                    <span class="whitespace-nowrap" aria-hidden="true">&nbsp;↗</span>
                  </a>
                ) : (
                  <span class="text-[var(--hwa-text-secondary)]">{event.weather.source_name}</span>
                )}
              </li>
              {event.editorial.sources.map((src) => {
                const safeUrl = toSafeExternalUrl(src.url);
                return (
                  <li key={`${src.title}-${src.url}`}>
                    {safeUrl ? (
                      <a
                        href={safeUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        class="text-[var(--hwa-text-secondary)] underline underline-offset-4 hover:text-[var(--hwa-text)]"
                      >
                        {src.title}
                        <span class="whitespace-nowrap" aria-hidden="true">&nbsp;↗</span>
                      </a>
                    ) : (
                      <span class="text-[var(--hwa-text-secondary)]">{src.title}</span>
                    )}
                  </li>
                );
              })}
            </ul>
            <p class="pt-1 text-[11px] tabular-nums text-[var(--hwa-text-muted)]">
              {isFiniteNumber(event.location.lat) && isFiniteNumber(event.location.lng)
                ? `${event.location.lat.toFixed(4)}°N, ${event.location.lng.toFixed(4)}°E · `
                : ''}
              {event.verified_date}
            </p>
            {onFeedback && (
              <button
                type="button"
                onClick={onFeedback}
                class="inline-flex h-9 items-center text-xs font-medium text-[var(--hwa-text-muted)] underline underline-offset-4 transition hover:text-[var(--hwa-text)]"
              >
                이 사건 오류 제보 · 피드백
              </button>
            )}
          </div>

          <div class="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div class="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onShare}
                class="h-9 rounded-full border border-[var(--hwa-border)] bg-[var(--hwa-surface-subtle)] px-4 text-xs font-semibold text-[var(--hwa-text)] transition hover:border-[var(--hwa-border-strong)] hover:bg-[var(--hwa-surface-hover)]"
              >
                {t.detail.share}
              </button>
              <button
                type="button"
                onClick={onDownloadCard}
                class="h-9 rounded-full bg-[var(--hwa-chip-active-bg)] px-4 text-xs font-bold text-[var(--hwa-chip-active-text)] transition hover:opacity-90"
              >
                {t.detail.downloadCard}
              </button>
            </div>

            {supportUrl && (
              <a
                href={supportUrl}
                target="_blank"
                rel="noopener noreferrer"
                class="inline-flex h-9 items-center gap-1.5 rounded-full border border-[var(--hwa-border)] bg-[var(--hwa-surface-subtle)] px-3.5 text-xs font-semibold text-[var(--hwa-text-secondary)] transition hover:border-[var(--hwa-border-strong)] hover:text-[var(--hwa-text)]"
              >
                <span aria-hidden="true">☕</span>
                <span>{t.about.supportLabel}</span>
              </a>
            )}
          </div>
        </footer>
      </article>
    </div>
  );
}
