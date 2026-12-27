import type { HistoricalEvent } from '@/types/event';
import {
  getHistoricalNumericTemp,
  type ComparisonWeatherResult,
} from '@/lib/weather-compare';
import { formatSolarYearKo } from '@/lib/date-utils';
import { isFiniteNumber, toSafeExternalUrl } from '@/lib/safe-url';

export interface WeatherComparisonCardProps {
  event: HistoricalEvent;
  comparison: ComparisonWeatherResult | null;
  loading: boolean;
}

/**
 * Side-by-side "그날 vs 오늘/올해/작년 같은 날" comparison card.
 * - Compares the exact same location (lat, lng).
 * - Strictly honors AGENTS.md Hard Rule #1: never computes a fake numeric delta for documentary (C/S-doc) events.
 */
export function WeatherComparisonCard({
  event,
  comparison,
  loading,
}: WeatherComparisonCardProps) {
  const isDoc = event.weather.measurement === 'documentary';
  const histTemp = getHistoricalNumericTemp(event);
  const histKindLabel =
    event.weather.measurement === 'documentary'
      ? '사료 기록'
      : event.weather.measurement === 'instrumental'
        ? '관측 실측'
        : '기상 재분석';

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
        ? '올해 같은 날'
        : comparison.mode === 'last-year'
          ? '작년 같은 날'
          : `${comparison.targetYear}년 같은 날`
    : '최근 같은 날';

  return (
    <div class="rounded-2xl border border-white/12 bg-slate-950/62 p-4 sm:p-5">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex items-center gap-2">
          <span class="h-1.5 w-1.5 rounded-full bg-sky-300" aria-hidden="true" />
          <h2 class="text-xs font-semibold tracking-[0.16em] text-sky-200/90 uppercase">
            그날 vs {comparisonShortLabel} · 같은 장소 비교
          </h2>
        </div>
        {yearGap !== null && yearGap > 0 && (
          <span class="rounded-full border border-slate-700/80 bg-slate-900/80 px-2.5 py-0.5 font-mono text-[10px] tabular-nums text-slate-300">
            {yearGap}년 차이
          </span>
        )}
      </div>

      <div class="mt-3.5 grid grid-cols-1 gap-3 sm:grid-cols-2">
        {/* Left: Historical Day */}
        <div class="rounded-xl border border-white/10 bg-white/[0.03] p-3.5">
          <div class="flex items-center justify-between gap-2">
            <span class="text-[11px] font-medium tabular-nums text-slate-400">
              {formatSolarYearKo(event.solar_year)} {Number(event.mmdd.slice(0, 2))}월 {Number(event.mmdd.slice(3, 5))}일
            </span>
            <span class="rounded-full border border-white/15 bg-white/[0.06] px-2 py-0.5 text-[10px] font-medium text-slate-300">
              {histKindLabel}
            </span>
          </div>

          {isDoc ? (
            <div class="mt-2.5 flex items-center gap-2.5">
              {event.weather.hanja_seal && (
                <span class="hanja-seal flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-base font-bold">
                  {event.weather.hanja_seal}
                </span>
              )}
              <div>
                <p class="text-base font-semibold text-white">{event.weather.label}</p>
                <p class="text-[11px] text-slate-400">기온 미측정 (사료 원문)</p>
              </div>
            </div>
          ) : (
            <div class="mt-2">
              <div class="flex items-baseline gap-2">
                <span class="font-mono text-2xl font-light tabular-nums text-white">
                  {isFiniteNumber(histTemp) ? `${histTemp.toFixed(1)}°C` : '—'}
                </span>
                <span class="text-xs text-slate-300">{event.weather.label}</span>
              </div>
              <p class="mt-1 font-mono text-[11px] tabular-nums text-slate-400">
                {isFiniteNumber(event.weather.temp_min_c) && isFiniteNumber(event.weather.temp_max_c)
                  ? `최저 ${event.weather.temp_min_c.toFixed(1)}° · 최고 ${event.weather.temp_max_c.toFixed(1)}°`
                  : event.weather.source_name}
                {isFiniteNumber(event.weather.precip_mm) ? ` · 강수 ${event.weather.precip_mm.toFixed(1)}mm` : ''}
              </p>
            </div>
          )}
        </div>

        {/* Right: Today / This Year / Last Year */}
        <div class="rounded-xl border border-sky-400/20 bg-sky-950/22 p-3.5">
          {loading ? (
            <div class="animate-pulse space-y-2.5">
              <div class="h-3 w-32 rounded bg-slate-800" />
              <div class="h-7 w-24 rounded bg-slate-700/70" />
              <div class="h-3 w-40 rounded bg-slate-800" />
            </div>
          ) : comparison ? (
            <>
              <div class="flex items-center justify-between gap-2">
                <span class="text-[11px] font-medium tabular-nums text-sky-200/90">
                  {comparison.labelKo}
                </span>
                {comparison.isCurrentLive && (
                  <span class="inline-flex items-center gap-1 rounded-full border border-emerald-400/40 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-200">
                    <span class="h-1.5 w-1.5 rounded-full bg-emerald-300" />
                    LIVE
                  </span>
                )}
              </div>

              <div class="mt-2">
                <div class="flex items-baseline gap-2">
                  <span class="font-mono text-2xl font-light tabular-nums text-white">
                    {isFiniteNumber(comparison.tempMeanC) ? `${comparison.tempMeanC.toFixed(1)}°C` : '—'}
                  </span>
                  <span class="text-xs text-sky-100/90">{comparison.conditionLabel}</span>
                </div>
                <p class="mt-1 font-mono text-[11px] tabular-nums text-slate-300/80">
                  {isFiniteNumber(comparison.tempMinC) && isFiniteNumber(comparison.tempMaxC)
                    ? `최저 ${comparison.tempMinC.toFixed(1)}° · 최고 ${comparison.tempMaxC.toFixed(1)}°`
                    : ''}
                  {isFiniteNumber(comparison.precipMm) ? ` · 강수 ${comparison.precipMm.toFixed(1)}mm` : ''}
                </p>
              </div>
            </>
          ) : (
            <div class="flex h-full flex-col justify-center py-2 text-xs text-slate-400">
              <p class="break-keep">비교 기상 데이터를 불러오지 못했습니다.</p>
              <p class="mt-0.5 text-[11px] text-slate-500">네트워크 연결 시 자동으로 대조합니다.</p>
            </div>
          )}
        </div>
      </div>

      {/* Honest Temperature Delta Summary (or non-numeric documentary note) */}
      {!loading && comparison && (
        <div class="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-3 text-xs">
          {deltaC !== null ? (
            <p class="break-keep text-slate-200">
              {Math.abs(deltaC) < 0.2 ? (
                <span>
                  <strong class="font-semibold text-white">{formatSolarYearKo(event.solar_year)} 그날</strong>과{' '}
                  <strong class="font-semibold text-sky-200">{comparisonShortLabel}</strong>의 기온이 거의 같습니다.
                </span>
              ) : deltaC > 0 ? (
                <span>
                  {formatSolarYearKo(event.solar_year)} 그날보다 {comparisonShortLabel}이{' '}
                  <strong class="rounded-md bg-rose-400/18 px-1.5 py-0.5 font-mono font-semibold tabular-nums text-rose-200">
                    +{deltaC.toFixed(1)}°C 더 따뜻
                  </strong>
                  합니다.
                </span>
              ) : (
                <span>
                  {formatSolarYearKo(event.solar_year)} 그날보다 {comparisonShortLabel}이{' '}
                  <strong class="rounded-md bg-sky-400/18 px-1.5 py-0.5 font-mono font-semibold tabular-nums text-sky-200">
                    {deltaC.toFixed(1)}°C 더 쌀쌀
                  </strong>
                  합니다.
                </span>
              )}
            </p>
          ) : (
            <p class="break-keep text-[11px] text-slate-400">
              당시는 기온 계측 이전 사료 기록이므로 기온 차이는 산출하지 않고 {comparisonShortLabel} 관측값만 나란히 대조합니다.
            </p>
          )}

          {safeCompareUrl ? (
            <a
              href={safeCompareUrl}
              target="_blank"
              rel="noopener noreferrer"
              class="shrink-0 text-[11px] text-slate-400 underline decoration-slate-600 underline-offset-4 transition hover:text-sky-200"
            >
              {comparison.sourceName} ↗
            </a>
          ) : (
            <span class="shrink-0 text-[11px] text-slate-400">{comparison.sourceName}</span>
          )}
        </div>
      )}
    </div>
  );
}
