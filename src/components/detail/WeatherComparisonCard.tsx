import type { HistoricalEvent } from '@/types/event';
import type { ThemeMode } from '@/lib/theme-mode';
import {
  getHistoricalNumericTemp,
  type ComparisonWeatherResult,
} from '@/lib/weather-compare';
import { formatSolarYearKo } from '@/lib/date-utils';
import { isFiniteNumber, toSafeExternalUrl } from '@/lib/safe-url';

export interface WeatherComparisonCardProps {
  event: HistoricalEvent;
  theme?: ThemeMode;
  accentColor?: string;
  comparison: ComparisonWeatherResult | null;
  loading: boolean;
}

/**
 * Flat, box-free editorial comparison section ("그날 vs 오늘/올해/작년")
 * matching the exact typography and divider hierarchy of surrounding story sections.
 */
export function WeatherComparisonCard({
  event,
  theme = 'dark',
  accentColor,
  comparison,
  loading,
}: WeatherComparisonCardProps) {
  const isLight = theme === 'light';
  const isDoc = event.weather.measurement === 'documentary';
  const histTemp = getHistoricalNumericTemp(event);

  const deltaC =
    !isDoc && isFiniteNumber(histTemp) && comparison && isFiniteNumber(comparison.tempMeanC)
      ? Number((comparison.tempMeanC - histTemp).toFixed(1))
      : null;

  const safeCompareUrl = toSafeExternalUrl(comparison?.sourceUrl);
  const yearGap = comparison ? comparison.targetYear - event.solar_year : null;

  const comparisonShortLabel = comparison
    ? comparison.mode === 'today'
      ? '오늘'
      : comparison.mode === 'this-year'
        ? '올해'
        : comparison.mode === 'last-year'
          ? '작년'
          : `${comparison.targetYear}년`
    : '최근';

  const headingColor = accentColor ?? (isLight ? 'var(--hwa-accent)' : '#bae6fd');

  return (
    <section class="space-y-4">
      <div class="flex items-baseline justify-between gap-2">
        <h2 class="text-xs font-bold tracking-tight" style={{ color: headingColor }}>
          그날 vs {comparisonShortLabel}
        </h2>
        {yearGap !== null && yearGap > 0 && (
          <span class={`text-xs font-medium tabular-nums ${isLight ? 'text-slate-500' : 'text-white/55'}`}>
            {yearGap}년 차이
          </span>
        )}
      </div>

      {/* Box-free 2-column typographic comparison */}
      <div
        class={`grid grid-cols-1 gap-5 sm:grid-cols-2 sm:gap-8 sm:divide-x ${
          isLight ? 'sm:divide-slate-200' : 'sm:divide-white/12'
        }`}
      >
        {/* Left: Historical Day */}
        <div class="space-y-1.5">
          <p class={`text-xs font-medium tabular-nums ${isLight ? 'text-slate-500' : 'text-white/60'}`}>
            {formatSolarYearKo(event.solar_year)} {Number(event.mmdd.slice(0, 2))}월 {Number(event.mmdd.slice(3, 5))}일
          </p>

          {isDoc ? (
            <div class="flex items-center gap-2.5 pt-0.5">
              {event.weather.hanja_seal && (
                <span class="hanja-seal flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-sm font-bold">
                  {event.weather.hanja_seal}
                </span>
              )}
              <div>
                <p class={`text-lg font-bold ${isLight ? 'text-slate-900' : 'text-white'}`}>
                  {event.weather.label}
                </p>
                <p class={`text-xs ${isLight ? 'text-slate-500' : 'text-white/55'}`}>기온 미측정</p>
              </div>
            </div>
          ) : (
            <div>
              <div class="flex items-baseline gap-2.5">
                <span class={`text-2xl font-bold tracking-tight tabular-nums ${isLight ? 'text-slate-900' : 'text-white'}`}>
                  {isFiniteNumber(histTemp) ? `${histTemp.toFixed(1)}°C` : '—'}
                </span>
                <span class={`text-sm font-semibold ${isLight ? 'text-slate-700' : 'text-white/85'}`}>
                  {event.weather.label}
                </span>
              </div>
              <p class={`mt-1 text-xs tabular-nums ${isLight ? 'text-slate-500' : 'text-white/60'}`}>
                {isFiniteNumber(event.weather.temp_min_c) && isFiniteNumber(event.weather.temp_max_c)
                  ? `${event.weather.temp_min_c.toFixed(1)}° ~ ${event.weather.temp_max_c.toFixed(1)}°`
                  : event.weather.source_name}
                {isFiniteNumber(event.weather.precip_mm) ? ` · 강수 ${event.weather.precip_mm.toFixed(1)}mm` : ''}
              </p>
            </div>
          )}
        </div>

        {/* Right: Today / Recent Same Day */}
        <div class="space-y-1.5 sm:pl-8">
          {loading ? (
            <div class="animate-pulse space-y-2">
              <div class={`h-3 w-24 rounded ${isLight ? 'bg-slate-200' : 'bg-white/15'}`} />
              <div class={`h-7 w-20 rounded ${isLight ? 'bg-slate-200' : 'bg-white/20'}`} />
              <div class={`h-3 w-32 rounded ${isLight ? 'bg-slate-200' : 'bg-white/15'}`} />
            </div>
          ) : comparison ? (
            <>
              <div class="flex items-center gap-2">
                <span class={`text-xs font-medium tabular-nums ${isLight ? 'text-slate-500' : 'text-white/60'}`}>
                  {comparison.labelKo}
                </span>
                {comparison.isCurrentLive && (
                  <span class="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-600 dark:text-emerald-300">
                    <span class="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                    LIVE
                  </span>
                )}
              </div>

              <div>
                <div class="flex items-baseline gap-2.5">
                  <span class={`text-2xl font-bold tracking-tight tabular-nums ${isLight ? 'text-slate-900' : 'text-white'}`}>
                    {isFiniteNumber(comparison.tempMeanC) ? `${comparison.tempMeanC.toFixed(1)}°C` : '—'}
                  </span>
                  <span class={`text-sm font-semibold ${isLight ? 'text-slate-700' : 'text-white/85'}`}>
                    {comparison.conditionLabel}
                  </span>
                </div>
                <p class={`mt-1 text-xs tabular-nums ${isLight ? 'text-slate-500' : 'text-white/60'}`}>
                  {isFiniteNumber(comparison.tempMinC) && isFiniteNumber(comparison.tempMaxC)
                    ? `${comparison.tempMinC.toFixed(1)}° ~ ${comparison.tempMaxC.toFixed(1)}°`
                    : ''}
                  {isFiniteNumber(comparison.precipMm) ? ` · 강수 ${comparison.precipMm.toFixed(1)}mm` : ''}
                </p>
              </div>
            </>
          ) : (
            <p class={`text-xs ${isLight ? 'text-slate-500' : 'text-white/55'}`}>
              비교 기상 정보를 불러오지 못했습니다.
            </p>
          )}
        </div>
      </div>

      {/* Inline delta note */}
      {!loading && comparison && (
        <div class="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-xs">
          {deltaC !== null ? (
            <p class={`break-keep ${isLight ? 'text-slate-700' : 'text-white/80'}`}>
              {Math.abs(deltaC) < 0.2 ? (
                <span>그날과 {comparisonShortLabel}의 기온이 비슷합니다.</span>
              ) : deltaC > 0 ? (
                <span>
                  그날보다{' '}
                  <strong class="font-bold tabular-nums text-rose-600 dark:text-rose-300">
                    +{deltaC.toFixed(1)}°C 따뜻
                  </strong>
                  합니다.
                </span>
              ) : (
                <span>
                  그날보다{' '}
                  <strong class="font-bold tabular-nums text-sky-700 dark:text-sky-300">
                    {deltaC.toFixed(1)}°C 쌀쌀
                  </strong>
                  합니다.
                </span>
              )}
            </p>
          ) : (
            <p class={`break-keep ${isLight ? 'text-slate-500' : 'text-white/60'}`}>
              기온 계측 이전 사료 기록으로 기온 차이는 산출하지 않습니다.
            </p>
          )}

          {safeCompareUrl ? (
            <a
              href={safeCompareUrl}
              target="_blank"
              rel="noopener noreferrer"
              class={`shrink-0 text-[11px] underline underline-offset-4 ${
                isLight ? 'text-slate-500 hover:text-sky-700' : 'text-white/55 hover:text-white'
              }`}
            >
              {comparison.sourceName} ↗
            </a>
          ) : (
            <span class={`shrink-0 text-[11px] ${isLight ? 'text-slate-500' : 'text-white/55'}`}>
              {comparison.sourceName}
            </span>
          )}
        </div>
      )}
    </section>
  );
}
