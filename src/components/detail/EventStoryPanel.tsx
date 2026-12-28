import type { HistoricalEvent, Locale } from '@/types/event';
import type { ThemeMode } from '@/lib/theme-mode';
import { getMessages } from '@/i18n';
import { resolveSkyPlate } from '@/components/sky/SkyBackdrop';
import { getSupportUrl } from '@/lib/support';
import type { ComparisonWeatherResult } from '@/lib/weather-compare';
import { WeatherComparisonCard } from '@/components/detail/WeatherComparisonCard';
import { isFiniteNumber, toSafeExternalUrl } from '@/lib/safe-url';

export interface EventStoryPanelProps {
  event: HistoricalEvent;
  locale?: Locale;
  theme?: ThemeMode;
  comparison?: ComparisonWeatherResult | null;
  comparisonLoading?: boolean;
  onShare: () => void;
  onDownloadCard: () => void;
}

/**
 * Unified, single-surface Liquid Glass editorial sheet.
 * Every section shares the exact same flat typographic rhythm separated by thin dividers
 * (zero nested boxes, zero duplicated action buttons).
 */
export function EventStoryPanel({
  event,
  locale = 'ko',
  theme = 'dark',
  comparison = null,
  comparisonLoading = false,
  onShare,
  onDownloadCard,
}: EventStoryPanelProps) {
  const t = getMessages(locale);
  const supportUrl = toSafeExternalUrl(getSupportUrl(locale));
  const safeWeatherUrl = toSafeExternalUrl(event.weather.source_url);
  const sensitive = Boolean(event.sensitive);
  const isLight = theme === 'light';
  const plate = resolveSkyPlate(
    sensitive ? 'cloud-cold' : event.card_tone,
    event.weather.condition_code,
    event.era,
  );

  const panelStyle = isLight
    ? {
        background: 'rgba(255, 255, 255, 0.86)',
        border: '1px solid rgba(255, 255, 255, 0.72)',
        backdropFilter: 'blur(22px) saturate(185%)',
        boxShadow: '0 22px 60px rgba(15, 23, 42, 0.16), inset 0 1px 1px rgba(255, 255, 255, 0.9)',
      }
    : {
        background: `linear-gradient(rgba(${plate.panelTintRgb}, 0.05), rgba(${plate.panelTintRgb}, 0.05)), rgba(6, 12, 22, 0.72)`,
        border: '1px solid rgba(255, 255, 255, 0.18)',
        backdropFilter: 'blur(22px) saturate(185%)',
        boxShadow: '0 20px 58px rgba(0, 0, 0, 0.46), inset 0 1px 0.5px rgba(255, 255, 255, 0.22)',
      };

  const accentColor = isLight ? 'var(--hwa-accent)' : plate.accent;
  const dividerClass = isLight ? 'border-slate-200/90' : 'border-white/12';
  const bodyClass = isLight ? 'text-slate-800' : 'text-white/92';
  const mutedClass = isLight ? 'text-slate-500' : 'text-white/60';

  return (
    <div class="mx-auto max-w-3xl px-4 pt-3 pb-[max(3.5rem,env(safe-area-inset-bottom))] sm:px-8 sm:pt-4">
      <article class="space-y-7 rounded-[28px] p-6 sm:p-10" style={panelStyle}>
        {/* Title & Date Header (unified editorial lead) */}
        <header class="space-y-1.5">
          <p class={`text-xs font-medium tabular-nums ${mutedClass}`}>
            {event.display_date} · {event.location.name}
          </p>
          <h1
            class={`break-keep text-xl font-bold tracking-[-0.02em] sm:text-2xl ${
              isLight ? 'text-slate-950' : 'text-white'
            }`}
          >
            {event.title}
          </h1>
        </header>

        {/* Weather Comparison (same flat typographic style, separated by thin line) */}
        <div class={`border-t pt-6 ${dividerClass}`}>
          <WeatherComparisonCard
            event={event}
            theme={theme}
            accentColor={accentColor}
            comparison={comparison}
            loading={comparisonLoading}
          />
        </div>

        {/* Summary */}
        <section class={`space-y-2 border-t pt-6 ${dividerClass}`}>
          <h2 class="text-xs font-bold tracking-tight" style={{ color: accentColor }}>
            {t.detail.summaryHeading}
          </h2>
          <p class={`break-keep text-[15px] leading-[1.85] ${bodyClass}`}>
            {event.editorial.summary}
          </p>
        </section>

        {/* Weather Context */}
        <section class={`space-y-2 border-t pt-6 ${dividerClass}`}>
          <h2 class="text-xs font-bold tracking-tight" style={{ color: accentColor }}>
            {t.detail.weatherContextHeading}
          </h2>
          <p class={`break-keep text-[15px] leading-[1.85] ${bodyClass}`}>
            {event.editorial.weather_context}
          </p>
          {event.weather.uncertainty && (
            <p class={`break-keep pt-1 text-xs leading-relaxed ${mutedClass}`}>
              {event.weather.uncertainty}
            </p>
          )}
        </section>

        {/* Historical Significance */}
        <section class={`space-y-2 border-t pt-6 ${dividerClass}`}>
          <h2 class="text-xs font-bold tracking-tight" style={{ color: accentColor }}>
            {t.detail.significanceHeading}
          </h2>
          <p class={`break-keep text-[15px] leading-[1.85] ${bodyClass}`}>
            {event.editorial.significance}
          </p>
        </section>

        {/* Primary Chronicle Excerpt (same flat typographic hierarchy, no separate colored box) */}
        {event.weather.raw_text && (
          <section class={`space-y-2 border-t pt-6 ${dividerClass}`}>
            <h2 class="text-xs font-bold tracking-tight" style={{ color: accentColor }}>
              {t.weather.rawTextHeading}
            </h2>
            <p class={`break-keep text-[15px] font-medium leading-[1.8] ${isLight ? 'text-slate-900' : 'text-[#F7EFE2]'}`}>
              「{event.weather.raw_text}」
            </p>
          </section>
        )}

        {/* Calendar Conversion Note (same flat typographic hierarchy) */}
        {event.calendar_note && (
          <section class={`space-y-1.5 border-t pt-6 ${dividerClass}`}>
            <h2 class="text-xs font-bold tracking-tight" style={{ color: accentColor }}>
              {t.weather.calendarNoteHeading}
            </h2>
            <p class={`break-keep text-xs leading-relaxed ${mutedClass}`}>
              {event.calendar_note}
            </p>
          </section>
        )}

        {/* Footer: Sources + Single Share / Save / Support Actions (zero duplicate source buttons) */}
        <footer class={`space-y-5 border-t pt-6 ${dividerClass}`}>
          <div class="space-y-2 text-xs">
            <h2 class="text-xs font-bold tracking-tight" style={{ color: accentColor }}>
              {t.detail.sourcesHeading}
            </h2>
            <ul class="space-y-1.5">
              <li>
                {safeWeatherUrl ? (
                  <a
                    href={safeWeatherUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    class={`font-medium underline underline-offset-4 ${
                      isLight ? 'text-sky-700 hover:text-sky-900' : 'text-sky-200 hover:text-white'
                    }`}
                  >
                    {event.weather.source_name} ↗
                  </a>
                ) : (
                  <span class={bodyClass}>{event.weather.source_name}</span>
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
                        class={`underline underline-offset-4 ${
                          isLight ? 'text-slate-700 hover:text-slate-950' : 'text-white/80 hover:text-white'
                        }`}
                      >
                        {src.title} ↗
                      </a>
                    ) : (
                      <span class={bodyClass}>{src.title}</span>
                    )}
                  </li>
                );
              })}
            </ul>
            <p class={`pt-1 text-[11px] tabular-nums ${mutedClass}`}>
              {isFiniteNumber(event.location.lat) && isFiniteNumber(event.location.lng)
                ? `${event.location.lat.toFixed(4)}°N, ${event.location.lng.toFixed(4)}°E · `
                : ''}
              {event.verified_date}
            </p>
          </div>

          <div class="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div class="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onShare}
                class={`h-9 rounded-full border px-4 text-xs font-semibold transition ${
                  isLight
                    ? 'border-slate-300 bg-white/80 text-slate-800 hover:bg-slate-100'
                    : 'border-white/20 bg-white/10 text-white hover:bg-white/20'
                }`}
              >
                {t.detail.share}
              </button>
              <button
                type="button"
                onClick={onDownloadCard}
                class={`h-9 rounded-full border px-4 text-xs font-semibold transition ${
                  isLight
                    ? 'border-slate-900 bg-slate-900 text-white hover:bg-slate-800'
                    : 'border-white/25 bg-white/18 text-white hover:bg-white/28'
                }`}
              >
                {t.detail.downloadCard}
              </button>
            </div>

            {supportUrl && (
              <a
                href={supportUrl}
                target="_blank"
                rel="noopener noreferrer"
                class={`inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold transition ${
                  isLight
                    ? 'border-slate-300 bg-white/70 text-slate-700 hover:bg-slate-100'
                    : 'border-white/18 bg-white/8 text-white/85 hover:bg-white/16 hover:text-white'
                }`}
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
