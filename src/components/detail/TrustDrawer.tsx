import { useEffect } from 'preact/hooks';
import type { HistoricalEvent, Locale } from '@/types/event';
import { getMessages } from '@/i18n';
import { getGradeToken } from '@/lib/theme';
import { isFiniteNumber, toSafeExternalUrl } from '@/lib/safe-url';

export interface TrustDrawerProps {
  event: HistoricalEvent | null;
  locale?: Locale;
  onClose: () => void;
}

export function TrustDrawer({ event, locale = 'ko', onClose }: TrustDrawerProps) {
  const t = getMessages(locale);

  useEffect(() => {
    if (!event) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [event, onClose]);

  if (!event) return null;

  const { weather } = event;
  const gradeToken = getGradeToken(weather.grade);
  const gradeCopy = t.weather.grades[weather.grade];
  const safeWeatherUrl = toSafeExternalUrl(weather.source_url);

  return (
    <div
      class="fixed inset-0 z-50 flex items-end justify-center bg-black/70 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="trust-drawer-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div class="max-h-[88dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-slate-700/80 bg-[#0d131f] p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] text-slate-100 shadow-2xl sm:rounded-3xl">
        <div class="mx-auto mb-4 h-1 w-10 rounded-full bg-slate-700 sm:hidden" />

        <div class="flex items-start justify-between gap-4">
          <div>
            <p class="text-[11px] font-medium tracking-[0.18em] text-slate-400 uppercase">
              {t.detail.trustDrawerTitle}
            </p>
            <h3 id="trust-drawer-title" class="font-editorial mt-1.5 text-lg font-semibold text-white">
              {gradeCopy.name}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            class="rounded-full border border-slate-700/80 bg-slate-900/80 px-3 py-1.5 text-xs text-slate-300 transition hover:border-slate-500 hover:text-white"
            aria-label={t.nav.close}
          >
            {t.nav.close}
          </button>
        </div>

        <div class="mt-4 flex flex-wrap items-center gap-2">
          <span
            class="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold"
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
          <span class="rounded-full border border-slate-700/80 bg-slate-900/70 px-2.5 py-1 font-mono text-[11px] text-slate-300">
            {weather.measurement}
          </span>
          {isFiniteNumber(weather.station_distance_km) && (
            <span class="rounded-full border border-slate-700/80 bg-slate-900/70 px-2.5 py-1 text-[11px] tabular-nums text-slate-300">
              {t.weather.stationDistance}: {weather.station_distance_km} km
            </span>
          )}
        </div>

        <p class="mt-4 break-keep text-sm leading-relaxed text-slate-300">{gradeCopy.detailDesc}</p>

        {weather.measurement === 'documentary' && (
          <div class="mt-4 rounded-2xl border border-amber-400/25 bg-amber-950/25 p-4">
            <div class="flex items-center gap-3">
              {weather.hanja_seal && (
                <div class="hanja-seal flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-xl font-bold">
                  {weather.hanja_seal}
                </div>
              )}
              <div>
                <p class="text-xs font-semibold text-amber-200">{t.weather.noNumericTemp}</p>
                <p class="mt-0.5 text-xs leading-relaxed text-amber-100/80">
                  {t.weather.documentaryNotice}
                </p>
              </div>
            </div>
            {weather.raw_text && (
              <div class="mt-3 border-t border-amber-400/20 pt-3">
                <p class="text-[11px] text-amber-300/80">{t.weather.rawTextHeading}</p>
                <p class="font-editorial mt-1 text-sm leading-relaxed text-amber-50">
                  「{weather.raw_text}」
                </p>
              </div>
            )}
          </div>
        )}

        {weather.uncertainty && (
          <div class="mt-4 rounded-2xl border border-slate-700/80 bg-slate-900/60 p-4">
            <p class="text-[11px] font-medium tracking-wider text-slate-400 uppercase">
              {t.weather.uncertaintyHeading}
            </p>
            <p class="mt-1 text-sm leading-relaxed text-slate-200">{weather.uncertainty}</p>
          </div>
        )}

        {event.calendar_note && (
          <div class="mt-4 rounded-2xl border border-sky-400/25 bg-sky-950/25 p-4">
            <p class="text-[11px] font-medium tracking-wider text-sky-300 uppercase">
              {t.weather.calendarNoteHeading}
            </p>
            <p class="mt-1 text-sm leading-relaxed text-sky-100/90">{event.calendar_note}</p>
          </div>
        )}

        {event.dateNeedsCheck && (
          <div class="mt-4 rounded-2xl border border-sky-400/25 bg-slate-900/60 p-4">
            <p class="text-[11px] font-medium tracking-wider text-sky-300 uppercase">
              날짜 교차 확인 안내
            </p>
            <p class="mt-1 text-xs leading-relaxed text-slate-300">
              사료 간 날짜 표기 차이가 있어 추가 교차 검증 대상으로 표시된 기록입니다.
            </p>
          </div>
        )}

        <div class="mt-5 space-y-2 border-t border-slate-800 pt-4 text-xs text-slate-400">
          <div>
            <span class="text-slate-500">{t.weather.sourceHeading}: </span>
            {safeWeatherUrl ? (
              <a
                href={safeWeatherUrl}
                target="_blank"
                rel="noopener noreferrer"
                class="text-sky-300 underline decoration-sky-300/40 underline-offset-4 hover:text-sky-200"
              >
                {weather.source_name} ↗
              </a>
            ) : (
              <span class="text-slate-300">{weather.source_name}</span>
            )}
          </div>
          <div>
            <span class="text-slate-500">{t.weather.verifiedDate}: </span>
            <span class="font-mono tabular-nums text-slate-300">{event.verified_date}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
