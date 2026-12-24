import type { HistoricalEvent, Locale } from '@/types/event';
import { getMessages } from '@/i18n';
import { getGradeToken } from '@/lib/theme';
import { resolveSkyPlate } from '@/components/sky/SkyBackdrop';
import { SUPPORT_LINKS } from '@/lib/support';
import type { ComparisonWeatherResult } from '@/lib/weather-compare';
import { WeatherComparisonCard } from '@/components/detail/WeatherComparisonCard';

export interface EventStoryPanelProps {
  event: HistoricalEvent;
  locale?: Locale;
  toast: string | null;
  slideNumber?: number;
  totalSlides?: number;
  comparison?: ComparisonWeatherResult | null;
  comparisonLoading?: boolean;
  onOpenTrust: () => void;
  onShare: () => void;
  onDownloadCard: () => void;
}

/**
 * Step 03 (or 02 in 2-step fallback) Frosted-Glass Editorial Panel (docs/DESIGN.md §5, §6.3, §12.2).
 * Uses locked per-plate tint + smoke darkening ensuring >=4.5:1 body text contrast over blurred sky plates.
 */
export function EventStoryPanel({
  event,
  locale = 'ko',
  slideNumber = 2,
  totalSlides = 2,
  comparison = null,
  comparisonLoading = false,
  onOpenTrust,
  onShare,
  onDownloadCard,
}: EventStoryPanelProps) {
  const t = getMessages(locale);
  const gradeToken = getGradeToken(event.weather.grade);
  const gradeCopy = t.weather.grades[event.weather.grade];
  const plate = resolveSkyPlate(event.card_tone, event.weather.condition_code, event.era);
  const isDoc = event.weather.measurement === 'documentary';

  // docs/DESIGN.md §12.2 frosted story glass with guaranteed >=4.5:1 contrast
  const panelStyle = {
    background: `linear-gradient(rgba(${plate.panelTintRgb}, 0.063), rgba(${plate.panelTintRgb}, 0.063)), rgba(4, 10, 20, ${Math.max(0.76, plate.storyDarkAlpha + 0.34).toFixed(3)})`,
    border: '1.4px solid rgba(255, 255, 255, 0.21)',
    backdropFilter: 'blur(14px)',
    boxShadow: '0 18px 54px rgba(0, 0, 0, 0.48)',
  };

  const weatherRibbonSummary = isDoc
    ? `${event.weather.label} · ${event.weather.raw_text ? `「${event.weather.raw_text}」` : '사료 원문'}`
    : [
        event.weather.label,
        event.weather.temp_min_c !== null && event.weather.temp_max_c !== null
          ? `${event.weather.temp_min_c.toFixed(1)}° ~ ${event.weather.temp_max_c.toFixed(1)}°C`
          : event.weather.temp_c !== null
            ? `${event.weather.temp_c.toFixed(1)}°C`
            : null,
        event.weather.precip_mm !== null ? `강수 ${event.weather.precip_mm.toFixed(1)}mm` : null,
      ]
        .filter(Boolean)
        .join(' · ');

  return (
    <div class="mx-auto max-w-3xl px-4 pt-4 pb-[max(4rem,env(safe-area-inset-bottom))] sm:px-8">
      <div class="space-y-7 rounded-[30px] p-6 sm:p-9" style={panelStyle}>
        {/* Top Weather Ribbon Inset (docs/DESIGN.md §6.3) */}
        <div class="relative flex flex-wrap items-center justify-between gap-3 rounded-[20px] border border-white/20 bg-white/[0.05] px-4 py-3.5 pl-5">
          <span
            class="absolute top-3.5 bottom-3.5 left-2.5 w-1 rounded-full"
            style={{ background: plate.accent }}
            aria-hidden="true"
          />
          <div class="min-w-0">
            <p
              class="text-[10px] font-semibold tracking-[0.16em] uppercase"
              style={{ color: plate.accent }}
            >
              당일 날씨 · DAY&apos;S WEATHER
            </p>
            <p class="mt-1 break-keep text-sm font-semibold tabular-nums text-white">
              {weatherRibbonSummary}
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenTrust}
            class="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-[11px] font-bold transition hover:brightness-110"
            style={{
              color: gradeToken.color,
              background: gradeToken.bg,
              border: `1px solid ${gradeToken.border}`,
            }}
          >
            <span>✓ {gradeCopy.badge}</span>
          </button>
        </div>

        {/* docs/CURATION.md §5 — whyThisDaySky highlight */}
        {event.whyThisDaySky && (
          <div class="rounded-2xl border border-white/14 bg-white/[0.04] px-4 py-3.5">
            <p
              class="text-[10px] font-semibold tracking-[0.16em] uppercase"
              style={{ color: plate.accent }}
            >
              왜 이날의 하늘인가
            </p>
            <p class="font-editorial mt-1.5 break-keep text-[15px] leading-relaxed text-white">
              {event.whyThisDaySky}
            </p>
          </div>
        )}

        {/* Today / This Year / Last Year Same-Location Weather Comparison */}
        <WeatherComparisonCard
          event={event}
          comparison={comparison}
          loading={comparisonLoading}
        />

        {/* Section 01: Summary */}
        <div class="space-y-2.5 border-t border-white/14 pt-6">
          <div class="flex items-center justify-between gap-2">
            <h2 class="flex items-center gap-2 text-xs font-bold tracking-[0.14em] uppercase" style={{ color: plate.accent }}>
              <span class="h-3.5 w-1 rounded-full" style={{ background: plate.accent }} aria-hidden="true" />
              <span>{t.detail.summaryHeading}</span>
            </h2>
            <span class="font-mono text-[11px] font-bold text-white/35">01</span>
          </div>
          <p class="break-keep text-[15px] leading-[1.8] text-white/95">{event.editorial.summary}</p>
        </div>

        {/* Section 02: Weather Context */}
        <div class="space-y-2.5 border-t border-white/14 pt-6">
          <div class="flex items-center justify-between gap-2">
            <h2 class="flex items-center gap-2 text-xs font-bold tracking-[0.14em] uppercase" style={{ color: plate.accent }}>
              <span class="h-3.5 w-1 rounded-full" style={{ background: plate.accent }} aria-hidden="true" />
              <span>{t.detail.weatherContextHeading}</span>
            </h2>
            <span class="font-mono text-[11px] font-bold text-white/35">02</span>
          </div>
          <p class="break-keep text-[15px] leading-[1.8] text-white/92">
            {event.editorial.weather_context}
          </p>
          {event.weather.uncertainty && (
            <p class="break-keep rounded-xl border border-amber-300/25 bg-slate-950/65 px-3.5 py-2.5 text-xs leading-relaxed text-slate-200">
              {event.weather.grade === 'B' ? '± ' : 'ⓘ '}
              {event.weather.uncertainty}
            </p>
          )}
        </div>

        {/* Section 03: Historical Significance */}
        <div class="space-y-2.5 border-t border-white/14 pt-6">
          <div class="flex items-center justify-between gap-2">
            <h2 class="flex items-center gap-2 text-xs font-bold tracking-[0.14em] uppercase" style={{ color: plate.accent }}>
              <span class="h-3.5 w-1 rounded-full" style={{ background: plate.accent }} aria-hidden="true" />
              <span>{t.detail.significanceHeading}</span>
            </h2>
            <span class="font-mono text-[11px] font-bold text-white/35">03</span>
          </div>
          <p class="break-keep text-[15px] leading-[1.8] text-white/92">
            {event.editorial.significance}
          </p>
        </div>

        {event.weather.raw_text && (
          <div class="rounded-2xl border border-amber-300/30 bg-amber-950/38 p-5">
            <p class="text-[11px] font-medium tracking-[0.14em] text-amber-200 uppercase">
              {t.weather.rawTextHeading}
            </p>
            <p class="font-editorial mt-2 break-keep text-base leading-relaxed text-[#F7EFE2]">
              「{event.weather.raw_text}」
            </p>
          </div>
        )}

        {event.calendar_note && (
          <div class="rounded-2xl border border-sky-300/30 bg-sky-950/35 px-4 py-3.5 text-xs leading-relaxed text-sky-100">
            <span class="font-semibold text-sky-200">{t.weather.calendarNoteHeading} · </span>
            <span class="break-keep">{event.calendar_note}</span>
          </div>
        )}

        {/* Provenance + Share / Card Download */}
        <div class="flex flex-wrap items-center justify-between gap-3 border-t border-white/14 pt-6">
          <button
            type="button"
            onClick={onOpenTrust}
            class="inline-flex h-10 items-center gap-2 rounded-full border border-white/20 bg-slate-950/65 px-4 text-xs font-medium text-white transition hover:border-white/40"
          >
            <span
              class="h-2 w-2 rounded-full"
              style={{ background: gradeToken.color }}
              aria-hidden="true"
            />
            <span>{t.detail.openTrustDrawer}</span>
          </button>

          <div class="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onShare}
              class="h-10 rounded-full border border-white/20 bg-white/12 px-4 text-xs font-medium text-white transition hover:bg-white/22"
            >
              {t.detail.share}
            </button>
            <button
              type="button"
              onClick={onDownloadCard}
              class="h-10 rounded-full border border-amber-300/40 bg-amber-400/18 px-4 text-xs font-medium text-amber-100 transition hover:bg-amber-400/28"
            >
              {t.detail.downloadCard}
            </button>
          </div>
        </div>

        {/* Footer: Sources + Understated Ko-fi Link */}
        <footer class="grid gap-5 border-t border-white/14 pt-6 sm:grid-cols-2">
          <div class="space-y-2 text-xs text-slate-300">
            <p class="font-semibold tracking-[0.14em] text-white/85 uppercase">
              {t.detail.sourcesHeading} · 0{slideNumber}/0{totalSlides}
            </p>
            <ul class="space-y-1.5">
              <li>
                <a
                  href={event.weather.source_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  class="text-sky-200 underline decoration-sky-300/40 underline-offset-4 hover:text-white"
                >
                  {event.weather.source_name} ↗
                </a>
              </li>
              {event.editorial.sources.map((src) => (
                <li key={src.url}>
                  <a
                    href={src.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    class="text-slate-200 underline decoration-slate-400/50 underline-offset-4 hover:text-white"
                  >
                    {src.title} ↗
                  </a>
                </li>
              ))}
            </ul>
            <p class="pt-1 font-mono text-[11px] tabular-nums text-slate-400">
              {event.location.lat.toFixed(4)}°N, {event.location.lng.toFixed(4)}°E ·{' '}
              {t.weather.verifiedDate} {event.verified_date}
            </p>
          </div>

          <div class="flex flex-col items-start justify-end gap-2 sm:items-end">
            <a
              href={SUPPORT_LINKS.kofiUrl}
              target="_blank"
              rel="noopener noreferrer"
              class="inline-flex h-9 items-center gap-1.5 rounded-full border border-white/18 bg-slate-950/60 px-3.5 text-xs font-medium text-slate-200 transition hover:border-amber-300/55 hover:bg-amber-400/15 hover:text-amber-100"
            >
              <span aria-hidden="true">☕</span>
              <span>{t.about.supportGlobalLabel}</span>
            </a>
            {SUPPORT_LINKS.domesticUrl && (
              <a
                href={SUPPORT_LINKS.domesticUrl}
                target="_blank"
                rel="noopener noreferrer"
                class="inline-flex h-9 items-center rounded-full border border-white/18 bg-slate-950/60 px-3.5 text-xs text-slate-200 hover:border-white/40"
              >
                {t.about.supportDomesticLabel}
              </a>
            )}
          </div>
        </footer>
      </div>
    </div>
  );
}
