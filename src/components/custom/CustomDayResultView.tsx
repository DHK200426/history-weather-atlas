import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { HistoricalEvent, Locale } from '@/types/event';
import { buildDataUrl, buildDayPath, buildEventPath, getMessages } from '@/i18n';
import {
  customSlotToSkyTime,
  formatKoreanIsoDate,
  inferCustomTone,
  type CustomDayRecord,
  type CustomTimeSlot,
} from '@/lib/custom-day';
import { buildMyDayShareUrl, buildPinFromRecord, type MyDayPin } from '@/lib/my-day-pins';
import { exportStoryPostcardPng } from '@/lib/postcard-export';
import { computeMoonPhaseFromIso } from '@/lib/moon-phase';
import { SkyBackdrop, resolveSkyPlate, type SkyCaptureResult } from '@/components/sky/SkyBackdrop';
import { getWeatherEmoji } from '@/lib/theme';
import { useThemeMode } from '@/lib/theme-mode';
import { formatSolarYearShort } from '@/lib/date-utils';
import { isFiniteNumber, toSafeExternalUrl } from '@/lib/safe-url';
import { useFocusTrap } from '@/lib/use-focus-trap';

export interface CustomDayResultViewProps {
  record: CustomDayRecord;
  locale?: Locale;
  transitionPhase?: 'enter' | 'exit';
  onClose: () => void;
  onRegisterAnother: () => void;
  /** Local my-day pin matching this record (null if not pinned to the map yet) */
  myDayPin?: MyDayPin | null;
  /** Opened from a shared link (?my=...) that is not saved to the local list yet */
  isSharedPin?: boolean;
  onShowOnMap?: () => void;
  onUnpin?: () => void;
  onSaveSharedPin?: () => void;
}

const TIME_SLOT_ORDER: CustomTimeSlot[] = ['dawn', 'day', 'dusk', 'night'];

function formatHistoryCardTemp(ev: HistoricalEvent): string | null {
  const { weather } = ev;
  if (!weather || weather.measurement === 'documentary' || weather.grade === 'C') return null;
  if (isFiniteNumber(weather.temp_c)) return `${weather.temp_c.toFixed(1)}°C`;
  if (isFiniteNumber(weather.temp_min_c) && isFiniteNumber(weather.temp_max_c)) {
    return `${weather.temp_min_c.toFixed(0)}°~${weather.temp_max_c.toFixed(0)}°C`;
  }
  if (isFiniteNumber(weather.temp_max_c)) return `${weather.temp_max_c.toFixed(1)}°C`;
  if (isFiniteNumber(weather.temp_min_c)) return `${weather.temp_min_c.toFixed(1)}°C`;
  return null;
}

export function CustomDayResultView({
  record,
  locale = 'ko',
  transitionPhase = 'enter',
  onClose,
  onRegisterAnother,
  myDayPin = null,
  isSharedPin = false,
  onShowOnMap,
  onUnpin,
  onSaveSharedPin,
}: CustomDayResultViewProps) {
  const t = getMessages(locale);
  const { theme, toggleTheme } = useThemeMode();

  const [selectedSlot, setSelectedSlot] = useState<CustomTimeSlot | null>(null);
  const [sameDayEvents, setSameDayEvents] = useState<HistoricalEvent[]>([]);
  const [historyLoaded, setHistoryLoaded] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [toast, setToast] = useState<{
    message: string;
    kind: 'success' | 'loading' | 'error';
  } | null>(null);

  const skyCaptureRef = useRef<(() => SkyCaptureResult | null) | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useFocusTrap(transitionPhase === 'enter', rootRef);

  const effectiveDate = record.weather.resolvedDate ?? record.date;
  const mmdd = effectiveDate.slice(5, 10);
  const { weather } = record;
  const safeSourceUrl = toSafeExternalUrl(weather.sourceUrl);
  const sourceLabel = weather.sourceName ?? 'Open-Meteo · ERA5 재분석';

  // Reset selected slot when record changes
  useEffect(() => {
    setSelectedSlot(null);
  }, [record.id]);

  // Fetch static same-day historical events snapshot (handles 02-29 and missing/empty dates gracefully)
  useEffect(() => {
    const controller = new AbortController();
    setHistoryLoaded(false);
    setSameDayEvents([]);

    if (!/^\d{2}-\d{2}$/.test(mmdd)) {
      setHistoryLoaded(true);
      return;
    }

    fetch(buildDataUrl(`days/${mmdd}.json`, locale), { signal: controller.signal })
      .then((res) => (res.ok ? (res.json() as Promise<HistoricalEvent[]>) : []))
      .then((list) => {
        if (!controller.signal.aborted) {
          setSameDayEvents(Array.isArray(list) ? list : []);
          setHistoryLoaded(true);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setSameDayEvents([]);
          setHistoryLoaded(true);
        }
      });

    return () => controller.abort();
  }, [mmdd, locale]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (e.defaultPrevented) return;
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  // Resolve displayed weather & WebGL sky from selected time slot (with graceful daily fallback)
  const activeSlotData = selectedSlot ? weather.hourlySlots?.[selectedSlot] ?? null : null;

  const displayTempC = activeSlotData?.tempC ?? weather.tempMeanC;
  const displayConditionCode = activeSlotData?.conditionCode ?? weather.conditionCode;
  const displayConditionLabel = activeSlotData?.label ?? weather.label;
  const displayPrecipMm = activeSlotData ? activeSlotData.precipMm : weather.precipMm;
  const displayWindKmh = activeSlotData ? activeSlotData.windKmh : weather.windKmhMax;
  const displayCloudPct = activeSlotData?.cloudCoverPct ?? null;

  const skyTimeOfDay = customSlotToSkyTime(selectedSlot);
  const moonPhase = useMemo(() => {
    if (skyTimeOfDay !== 'night') return null;
    return computeMoonPhaseFromIso(effectiveDate, record.lat, record.lon, 22.0);
  }, [skyTimeOfDay, effectiveDate, record.lat, record.lon]);
  const activeTone = useMemo(
    () => inferCustomTone(displayConditionCode, displayTempC),
    [displayConditionCode, displayTempC],
  );
  const plate = resolveSkyPlate(
    activeTone,
    displayConditionCode,
    record.country === '대한민국' ? 'korean-modern' : 'world-modern',
    skyTimeOfDay,
  );

  // Honest basis label showing whether temperature is hourly or daily mean
  const basisLabel = selectedSlot
    ? activeSlotData?.tempC !== null && activeSlotData?.tempC !== undefined
      ? t.customDay.timeSlots[selectedSlot]
      : `${t.customDay.basisDailyMean} · ${t.customDay.timeSlots[selectedSlot]}`
    : t.customDay.basisDailyMean;

  const slotTimeHint = activeSlotData?.timeLabel ?? null;

  const showToast = (message: string, kind: 'success' | 'loading' | 'error' = 'success') => {
    setToast({ message, kind });
    window.setTimeout(
      () => setToast((cur) => (cur && cur.message === message && cur.kind === kind ? null : cur)),
      kind === 'error' ? 3200 : 2500,
    );
  };

  const handleSaveStoryPostcard = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      showToast(t.customDay.generatingPostcard, 'loading');
      const outcome = await exportStoryPostcardPng({
        dateIso: effectiveDate,
        city: record.city,
        country: record.country,
        title: record.title,
        conditionCode: displayConditionCode,
        conditionLabel: displayConditionLabel,
        tone: activeTone,
        tempC: displayTempC,
        tempMinC: weather.tempMinC,
        tempMaxC: weather.tempMaxC,
        basisLabel,
        timeLabel: slotTimeHint,
        captureSky: () => skyCaptureRef.current?.() ?? null,
      });
      if (outcome === 'shared') {
        showToast(t.customDay.sharedPostcard, 'success');
      } else if (outcome === 'downloaded') {
        showToast(t.customDay.savedPostcard, 'success');
      } else {
        setToast(null);
      }
    } catch {
      showToast(t.customDay.postcardError, 'error');
    } finally {
      setExporting(false);
    }
  };

  const handleShareUrl = async () => {
    const pinForShare = myDayPin ?? buildPinFromRecord({ ...record, date: effectiveDate });
    const shareUrl = buildMyDayShareUrl(pinForShare);
    const shareData = {
      title: `${record.title} (${formatKoreanIsoDate(effectiveDate)}) — ${t.site.name}`,
      text: `${formatKoreanIsoDate(effectiveDate)} ${record.city}의 하늘: ${displayConditionLabel}`,
      url: shareUrl,
    };
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share(shareData);
        return;
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') return;
        // Fallback to clipboard copy
      }
    }
    try {
      await navigator.clipboard.writeText(shareUrl);
      showToast(t.customDay.copiedLink, 'success');
    } catch {
      showToast('클립보드 복사를 지원하지 않는 환경입니다', 'error');
    }
  };

  const primaryTemp = isFiniteNumber(displayTempC)
    ? `${displayTempC.toFixed(1)}°`
    : isFiniteNumber(weather.tempMinC) && isFiniteNumber(weather.tempMaxC)
      ? `${weather.tempMinC.toFixed(1)}° / ${weather.tempMaxC.toFixed(1)}°`
      : null;

  return (
    <div
      ref={rootRef}
      class={`hwa-sky-overlay fixed inset-x-0 top-0 z-[70] flex h-dvh w-full flex-col overflow-hidden bg-[#060b14] ${
        transitionPhase === 'exit' ? 'hwa-page-out' : 'hwa-page-in'
      }`}
      role="dialog"
      aria-modal="true"
      aria-label={record.title}
    >
      {/* Live WebGL Sky Backdrop with smooth lerp across Dawn / Day / Dusk / Night */}
      <SkyBackdrop
        tone={activeTone}
        conditionCode={displayConditionCode}
        era={record.country === '대한민국' ? 'korean-modern' : 'world-modern'}
        timeOfDay={skyTimeOfDay}
        moonPhase={moonPhase}
        cloudCoverPct={displayCloudPct}
        blurProgress={0}
        preserveDrawingBuffer={true}
        captureRef={skyCaptureRef}
        positioning="absolute"
      />

      {/* Top Liquid Glass Bar */}
      <header class="relative z-20 mx-auto flex w-full max-w-4xl shrink-0 items-center justify-between gap-2 px-3 pt-[max(0.85rem,env(safe-area-inset-top))] pb-2 sm:px-8 sm:pt-4">
        <button
          type="button"
          onClick={onClose}
          class="hwa-liquid-glass relative inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold text-[var(--hwa-text)] transition after:absolute after:-inset-y-1 after:-inset-x-1 hover:border-[var(--hwa-border-strong)] sm:h-10 sm:px-4"
        >
          <span aria-hidden="true">←</span>
          <span>{t.nav.backToMap}</span>
        </button>

        <div class="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={onRegisterAnother}
            class="hwa-liquid-glass relative inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold text-[var(--hwa-text)] transition after:absolute after:-inset-y-1 after:-inset-x-1 hover:border-[var(--hwa-border-strong)] sm:h-10 sm:px-4"
          >
            <span aria-hidden="true">🎂</span>
            <span>{t.customDay.registerAnother}</span>
          </button>

          <button
            type="button"
            onClick={(e) => toggleTheme(e)}
            class="hwa-liquid-glass relative flex h-9 w-9 items-center justify-center rounded-full text-[var(--hwa-text)] transition after:absolute after:-inset-1 hover:border-[var(--hwa-border-strong)] sm:h-10 sm:w-10"
            aria-label={theme === 'dark' ? '라이트 모드로 전환' : '다크 모드로 전환'}
            title={theme === 'dark' ? '라이트 모드' : '다크 모드'}
          >
            {theme === 'dark' ? (
              <svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="4" />
                <path d="M12 2v2" /><path d="M12 20v2" />
                <path d="m4.93 4.93 1.41 1.41" /><path d="m17.66 17.66 1.41 1.41" />
                <path d="M2 12h2" /><path d="M20 12h2" />
                <path d="m6.34 17.66-1.41 1.41" /><path d="m19.07 4.93-1.41 1.41" />
              </svg>
            ) : (
              <svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
              </svg>
            )}
          </button>
        </div>
      </header>

      {/* Main Scrollable Content: Sky Hero + Time-Slot Chips + Same-Day Historical Events */}
      <main class="relative z-10 min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div class="mx-auto max-w-4xl space-y-10 px-5 pt-4 pb-[max(3.5rem,env(safe-area-inset-bottom))] sm:px-8 sm:pt-8">
          {/* Section 1: Sky Hero + Time-of-Day Chips + Postcard/Share Actions */}
          <section class="max-w-3xl space-y-6">
            <p class="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-semibold tabular-nums text-white/85 drop-shadow-[0_2px_8px_rgba(0,0,0,0.45)]">
              <span>{formatKoreanIsoDate(effectiveDate)}</span>
              <span class="text-white/40">·</span>
              <span>
                {record.city}
                {record.country ? `, ${record.country}` : ''}
              </span>
              {isSharedPin && <span class="hwa-myday-chip">{t.customDay.sharedPinTag}</span>}
            </p>

            {/* Primary Temperature + Basis Indicator */}
            <div class="flex flex-wrap items-baseline gap-x-5 gap-y-2 pt-1">
              <p
                class={`whitespace-nowrap font-bold leading-none tracking-[-0.04em] tabular-nums drop-shadow-[0_8px_20px_rgba(0,0,0,0.55)] ${
                  primaryTemp?.includes('/')
                    ? 'text-[2.75rem] sm:text-[4rem]'
                    : 'text-[4.5rem] sm:text-[5.5rem]'
                }`}
                style={{ color: plate.text }}
              >
                {primaryTemp ?? '—'}
              </p>
              <div class="space-y-1">
                <p class="text-xl font-bold text-white drop-shadow-[0_4px_12px_rgba(0,0,0,0.5)] sm:text-2xl">
                  <span class="mr-1.5" aria-hidden="true">
                    {getWeatherEmoji(displayConditionCode)}
                  </span>
                  {displayConditionLabel}
                </p>
                <p class="text-xs font-semibold tabular-nums text-white/85">
                  {isFiniteNumber(displayTempC) ? `${displayTempC.toFixed(1)}°C · ` : ''}
                  {basisLabel}
                  {slotTimeHint ? ` (${slotTimeHint})` : ''}
                  {moonPhase ? ` · ${moonPhase.emoji} ${moonPhase.nameKo} (${moonPhase.illuminationPct}%)` : ''}
                </p>
              </div>
            </div>

            {/* 4 Time-of-Day Chips (새벽 · 낮 · 노을 · 밤) */}
            <div
              class="flex flex-wrap items-center gap-2"
              role="group"
              aria-label="시간대별 하늘 전환"
            >
              {TIME_SLOT_ORDER.map((slot) => {
                const isSelected = selectedSlot === slot;
                const slotRecord = weather.hourlySlots?.[slot];
                return (
                  <button
                    key={slot}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => setSelectedSlot((cur) => (cur === slot ? null : slot))}
                    class={`inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold tabular-nums backdrop-blur-xl transition ${
                      isSelected
                        ? 'border-white/75 bg-white text-slate-950 shadow-md'
                        : 'border-white/24 bg-slate-950/38 text-white/90 hover:border-white/50 hover:bg-slate-950/58'
                    }`}
                  >
                    <span>{t.customDay.timeSlots[slot]}</span>
                    {slotRecord && isFiniteNumber(slotRecord.tempC) && (
                      <span class={isSelected ? 'text-slate-600' : 'text-white/65'}>
                        {slotRecord.tempC.toFixed(0)}°
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <div class="relative h-px w-full bg-white/22">
              <div class="h-[2px] w-14 rounded-full" style={{ background: plate.accent }} />
            </div>

            <div class="space-y-2">
              <h1
                class="break-keep text-[1.85rem] font-bold leading-[1.26] tracking-[-0.03em] drop-shadow-[0_5px_14px_rgba(0,0,0,0.55)] sm:text-[2.45rem]"
                style={{ color: plate.text }}
              >
                {record.title}
              </h1>
              <p class="text-xs font-medium text-white/75">
                {safeSourceUrl ? (
                  <a
                    href={safeSourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    class="underline decoration-white/35 underline-offset-4 hover:text-white"
                  >
                    {sourceLabel} ↗
                  </a>
                ) : (
                  <span>{sourceLabel}</span>
                )}
                {isFiniteNumber(weather.stationDistanceKm)
                  ? ` · 격자 거리 ${weather.stationDistanceKm}km`
                  : ''}
              </p>
            </div>

            {/* Flat 3-column metrics strip */}
            <div class="grid grid-cols-3 divide-x divide-white/18 border-t border-white/18 pt-5">
              <div class="min-w-0 pr-3 sm:pr-5">
                <p class="truncate text-[11px] font-medium text-white/65">최저 / 최고</p>
                <p class="mt-1 truncate text-base font-bold tabular-nums text-white sm:text-lg">
                  {isFiniteNumber(weather.tempMinC) && isFiniteNumber(weather.tempMaxC)
                    ? `${weather.tempMinC.toFixed(1)}° / ${weather.tempMaxC.toFixed(1)}°`
                    : '기록 없음'}
                </p>
              </div>
              <div class="min-w-0 px-3 sm:px-5">
                <p class="truncate text-[11px] font-medium text-white/65">
                  {activeSlotData ? '시간 강수' : '일 강수량'}
                </p>
                <p class="mt-1 truncate text-base font-bold tabular-nums text-white sm:text-lg">
                  {isFiniteNumber(displayPrecipMm) ? `${displayPrecipMm.toFixed(1)}mm` : '기록 없음'}
                </p>
              </div>
              <div class="min-w-0 pl-3 sm:pl-5">
                <p class="truncate text-[11px] font-medium text-white/65">
                  {activeSlotData ? '풍속' : '최대 풍속'}
                </p>
                <p class="mt-1 truncate text-base font-bold tabular-nums text-white sm:text-lg">
                  {isFiniteNumber(displayWindKmh) ? `${displayWindKmh.toFixed(1)}km/h` : '기록 없음'}
                </p>
              </div>
            </div>

            {/* 9:16 Story Postcard PNG + Share URL + Privacy Caution */}
            <div class="space-y-3 border-t border-white/18 pt-5">
              <div class="flex flex-wrap items-center gap-2.5">
                {isSharedPin && onSaveSharedPin && (
                  <button
                    type="button"
                    onClick={onSaveSharedPin}
                    class="hwa-myday-cta inline-flex h-9 items-center gap-1.5 rounded-full px-5 text-xs font-bold transition active:scale-95 sm:h-10"
                  >
                    <span>{t.customDay.saveSharedPin}</span>
                  </button>
                )}
                {!isSharedPin && onShowOnMap && (
                  <button
                    type="button"
                    onClick={onShowOnMap}
                    class="hwa-myday-cta inline-flex h-9 items-center gap-1.5 rounded-full px-5 text-xs font-bold transition active:scale-95 sm:h-10"
                  >
                    <svg class="h-3.5 w-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                      <path d="M12 21s7-5.5 7-11a7 7 0 1 0-14 0c0 5.5 7 11 7 11Z" />
                      <circle cx="12" cy="10" r="2.4" />
                    </svg>
                    <span>{myDayPin ? t.customDay.showOnMap : t.customDay.pinOnMap}</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={exporting}
                  onClick={handleSaveStoryPostcard}
                  class="hwa-liquid-glass inline-flex h-9 items-center gap-1.5 rounded-full px-5 text-xs font-bold text-[var(--hwa-text)] transition hover:border-[var(--hwa-border-strong)] disabled:opacity-60 sm:h-10"
                >
                  <span>{t.customDay.saveStoryCard}</span>
                </button>
                <button
                  type="button"
                  onClick={handleShareUrl}
                  class="hwa-liquid-glass inline-flex h-9 items-center gap-1.5 rounded-full px-5 text-xs font-semibold text-[var(--hwa-text)] transition hover:border-[var(--hwa-border-strong)] sm:h-10"
                >
                  <span>{t.customDay.copyShareLink}</span>
                </button>
                {!isSharedPin && myDayPin && onUnpin && (
                  <button
                    type="button"
                    onClick={onUnpin}
                    class="relative inline-flex h-9 items-center rounded-full px-2 text-xs font-semibold text-white/75 underline decoration-white/30 underline-offset-4 transition after:absolute after:-inset-1 hover:text-white sm:h-10"
                  >
                    {t.customDay.unpinPin}
                  </button>
                )}
              </div>
              {!isSharedPin && myDayPin && (
                <p class="flex items-center gap-1.5 text-[11px] font-medium text-white/75">
                  <span class="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: 'var(--hwa-myday)' }} aria-hidden="true" />
                  <span>{t.customDay.pinnedNote}</span>
                </p>
              )}
              <p class="break-keep text-[11px] leading-relaxed text-white/75">
                {t.customDay.privacyCaution}
              </p>
            </div>
          </section>

          {/* Section 2: Same-Day Historical Events ("같은 날 다른 해에는 이런 하늘이었어요") */}
          {historyLoaded && (
            <section class="space-y-4 border-t border-white/18 pt-8">
              <div class="flex items-center justify-between gap-3">
                <h2 class="text-sm font-bold tracking-[-0.02em] text-white drop-shadow-[0_2px_8px_rgba(0,0,0,0.45)] sm:text-base">
                  {t.customDay.sameDayHistoryHeading}
                </h2>
                {sameDayEvents.length > 0 && (
                  <a
                    href={buildDayPath(mmdd, locale)}
                    class="shrink-0 text-xs font-semibold text-white/80 underline decoration-white/35 underline-offset-4 transition hover:text-white"
                  >
                    지도에서 보기 →
                  </a>
                )}
              </div>

              {sameDayEvents.length > 0 ? (
                <div class="no-scrollbar -mx-5 flex snap-x snap-mandatory gap-3 overflow-x-auto px-5 pb-1 sm:mx-0 sm:grid sm:grid-cols-2 sm:overflow-visible sm:px-0 lg:grid-cols-3">
                  {sameDayEvents.map((ev) => {
                    const isDoc = ev.weather.measurement === 'documentary' || ev.weather.grade === 'C';
                    const tempText = formatHistoryCardTemp(ev);

                    return (
                      <a
                        key={ev.id}
                        href={buildEventPath(ev.mmdd, ev.slug, locale)}
                        class="hwa-liquid-sheet group flex w-[78vw] max-w-[300px] shrink-0 snap-start flex-col justify-between rounded-2xl p-4 text-[var(--hwa-text)] transition hover:-translate-y-0.5 hover:border-[var(--hwa-accent-border)] sm:w-auto sm:max-w-none"
                      >
                        <div class="space-y-2">
                          {/* Top row: Year · Location (grade stays in the 출처 drawer only) */}
                          <div class="flex items-center justify-between gap-2">
                            <p class="min-w-0 truncate text-[11px] font-semibold tabular-nums text-[var(--hwa-text-muted)]">
                              {formatSolarYearShort(ev.solar_year)} · {ev.location.name}
                            </p>
                          </div>

                          {/* Event Title */}
                          <h3 class="line-clamp-2 break-keep text-sm font-bold leading-snug tracking-[-0.02em] text-[var(--hwa-text)] group-hover:text-[var(--hwa-accent-text)]">
                            {ev.title}
                          </h3>
                        </div>

                        {/* Weather Footer: Documentary Hanja Seal OR Numeric Temp */}
                        <div class="mt-3.5 flex items-center justify-between gap-2 border-t border-[var(--hwa-border-subtle)] pt-3">
                          {isDoc ? (
                            <div class="flex min-w-0 items-center gap-2">
                              {ev.weather.hanja_seal && (
                                <span class="hanja-seal flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-xs font-bold">
                                  {ev.weather.hanja_seal}
                                </span>
                              )}
                              <span class="truncate text-xs font-semibold text-[var(--hwa-text-secondary)]">
                                {getWeatherEmoji(ev.weather.condition_code)} {ev.weather.label}
                              </span>
                            </div>
                          ) : (
                            <div class="flex min-w-0 items-baseline gap-2">
                              <span class="shrink-0 text-base font-bold tabular-nums text-[var(--hwa-text)]">
                                {tempText ?? '—'}
                              </span>
                              <span class="truncate text-xs font-medium text-[var(--hwa-text-secondary)]">
                                {getWeatherEmoji(ev.weather.condition_code)} {ev.weather.label}
                              </span>
                            </div>
                          )}
                          <span class="shrink-0 text-xs font-semibold text-[var(--hwa-text-muted)] transition group-hover:translate-x-0.5 group-hover:text-[var(--hwa-accent-text)]" aria-hidden="true">
                            →
                          </span>
                        </div>
                      </a>
                    );
                  })}
                </div>
              ) : (
                <div class="flex items-center justify-start">
                  <a
                    href="/"
                    onClick={(e) => {
                      e.preventDefault();
                      onClose();
                    }}
                    class="hwa-liquid-glass inline-flex h-10 items-center gap-1.5 rounded-full px-4 text-xs font-semibold text-[var(--hwa-text)] transition hover:border-[var(--hwa-border-strong)]"
                  >
                    <span>{t.customDay.sameDayEmptyLink}</span>
                    <span aria-hidden="true">→</span>
                  </a>
                </div>
              )}
            </section>
          )}
        </div>
      </main>

      {/* Toast */}
      {toast && (
        <div
          role={toast.kind === 'error' ? 'alert' : 'status'}
          aria-live={toast.kind === 'error' ? 'assertive' : 'polite'}
          class="pointer-events-none fixed inset-x-0 bottom-[max(1.25rem,env(safe-area-inset-bottom))] z-[80] flex justify-center px-4"
        >
          <div
            class={`hwa-liquid-popover rounded-full px-4 py-2 text-xs font-semibold ${
              toast.kind === 'error'
                ? 'border-rose-400/50 text-rose-600 dark:text-rose-200'
                : 'text-[var(--hwa-text)]'
            }`}
          >
            {toast.kind === 'success' ? '✓ ' : toast.kind === 'error' ? '⚠ ' : ''}
            {toast.message}
          </div>
        </div>
      )}
    </div>
  );
}
