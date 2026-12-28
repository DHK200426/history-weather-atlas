import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { HistoricalEvent, Locale } from '@/types/event';
import { getMessages, buildDayPath, buildEventPath } from '@/i18n';
import { SkyBackdrop, getTimeOfDayBadge, resolveSkyPlate } from '@/components/sky/SkyBackdrop';
import { getWeatherEmoji } from '@/lib/theme';
import { useThemeMode } from '@/lib/theme-mode';
import { TrustDrawer } from '@/components/detail/TrustDrawer';
import { EventStoryPanel } from '@/components/detail/EventStoryPanel';
import { downloadEventCardPng } from '@/lib/card-export';
import { isFiniteNumber, toSafeExternalUrl, toSafeImageUrl } from '@/lib/safe-url';
import {
  fetchComparisonWeather,
  getHistoricalNumericTemp,
  type ComparisonWeatherResult,
} from '@/lib/weather-compare';

export interface EventDetailViewProps {
  event: HistoricalEvent;
  locale?: Locale;
  /** When rendered as an overlay on top of the map; omitted on standalone /{mmdd}/{slug} page */
  onClose?: () => void;
  /** Optional standalone navigation back link when onClose is absent */
  backHref?: string;
}

type SlideKey = 'weather' | 'photo' | 'story';

export function formatPrimaryTemp(event: HistoricalEvent): string | null {
  const { weather } = event;
  if (!weather || weather.measurement === 'documentary') return null;
  if (isFiniteNumber(weather.temp_c)) return `${weather.temp_c.toFixed(1)}°`;
  if (isFiniteNumber(weather.temp_min_c) && isFiniteNumber(weather.temp_max_c)) {
    return `${weather.temp_min_c.toFixed(1)}° / ${weather.temp_max_c.toFixed(1)}°`;
  }
  if (isFiniteNumber(weather.temp_max_c)) return `${weather.temp_max_c.toFixed(1)}°`;
  if (isFiniteNumber(weather.temp_min_c)) return `${weather.temp_min_c.toFixed(1)}°`;
  return null;
}

export function EventDetailView({
  event,
  locale = 'ko',
  onClose,
  backHref,
}: EventDetailViewProps) {
  const t = getMessages(locale);
  const { theme, toggleTheme } = useThemeMode();

  const [slideIndex, setSlideIndex] = useState(0);
  const [dragX, setDragX] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [trustOpen, setTrustOpen] = useState(false);
  const [photoStage, setPhotoStage] = useState<'thumb' | 'full' | 'failed'>('thumb');
  const [toast, setToast] = useState<string | null>(null);
  const [comparison, setComparison] = useState<ComparisonWeatherResult | null>(null);
  const [comparisonLoading, setComparisonLoading] = useState(true);

  const pointerStartRef = useRef<{ x: number; y: number; time: number; id: number } | null>(null);
  const axisRef = useRef<'none' | 'x' | 'y'>('none');

  const sensitive = Boolean(event.sensitive);
  const plate = resolveSkyPlate(
    sensitive ? 'cloud-cold' : event.card_tone,
    event.weather.condition_code,
    event.era,
    event.time_of_day,
  );
  const timeBadge = getTimeOfDayBadge(event.time_of_day);
  const isDocumentary = event.weather.measurement === 'documentary';
  const primaryTemp = formatPrimaryTemp(event);
  const resolvedBackHref = backHref ?? buildDayPath(event.mmdd, locale);

  const photo = event.archivalPhoto ?? null;
  const safeThumbUrl = toSafeImageUrl(photo?.thumbUrl);
  const safeFullUrl = toSafeImageUrl(photo?.url);
  const safePhotoPageUrl = toSafeExternalUrl(photo?.pageUrl);
  const activePhotoSrc =
    photoStage === 'thumb'
      ? (safeThumbUrl ?? safeFullUrl)
      : photoStage === 'full'
        ? safeFullUrl
        : null;
  const hasPhotoSlide = Boolean(
    photo &&
      photo.verified === true &&
      photoStage !== 'failed' &&
      activePhotoSrc,
  );

  const slides = useMemo<Array<{ key: SlideKey; label: string }>>(() => {
    const list: Array<{ key: SlideKey; label: string }> = [
      { key: 'weather', label: '날씨' },
    ];
    if (hasPhotoSlide) {
      list.push({ key: 'photo', label: '기록 사진' });
    }
    list.push({ key: 'story', label: '해설' });
    return list;
  }, [hasPhotoSlide]);

  const totalSlides = slides.length;
  const safeIndex = Math.min(slideIndex, totalSlides - 1);

  useEffect(() => {
    setPhotoStage('thumb');
    setSlideIndex(0);
    setDragX(0);
    setIsDragging(false);
  }, [event.id, event.archivalPhoto?.thumbUrl, event.archivalPhoto?.url]);

  useEffect(() => {
    if (slideIndex >= totalSlides) {
      setSlideIndex(Math.max(0, totalSlides - 1));
    }
  }, [slideIndex, totalSlides]);

  const handlePhotoError = () => {
    if (photoStage === 'thumb' && safeFullUrl && safeFullUrl !== safeThumbUrl) {
      setPhotoStage('full');
    } else {
      setPhotoStage('failed');
    }
  };

  useEffect(() => {
    const controller = new AbortController();
    setComparisonLoading(true);
    setComparison(null);
    fetchComparisonWeather(event.location.lat, event.location.lng, event.mmdd, {
      signal: controller.signal,
    }).then((res) => {
      if (!controller.signal.aborted) {
        setComparison(res);
        setComparisonLoading(false);
      }
    });
    return () => controller.abort();
  }, [event.id, event.location.lat, event.location.lng, event.mmdd]);

  const goToSlide = (next: number) => {
    setSlideIndex(Math.max(0, Math.min(totalSlides - 1, next)));
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (trustOpen) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }
      if (e.key === 'Escape' && onClose) {
        onClose();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setSlideIndex((i) => Math.min(totalSlides - 1, i + 1));
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setSlideIndex((i) => Math.max(0, i - 1));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, trustOpen, totalSlides]);

  const handlePointerDown = (e: PointerEvent) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, a, input, textarea')) return;
    pointerStartRef.current = { x: e.clientX, y: e.clientY, time: Date.now(), id: e.pointerId };
    axisRef.current = 'none';
  };

  const handlePointerMove = (e: PointerEvent) => {
    const start = pointerStartRef.current;
    if (!start || start.id !== e.pointerId) return;

    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;

    if (axisRef.current === 'none') {
      if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
      if (Math.abs(dx) > Math.abs(dy) * 1.15) {
        axisRef.current = 'x';
        setIsDragging(true);
      } else {
        axisRef.current = 'y';
        return;
      }
    }

    if (axisRef.current !== 'x') return;

    const atStart = safeIndex === 0 && dx > 0;
    const atEnd = safeIndex === totalSlides - 1 && dx < 0;
    const damped = atStart || atEnd ? dx * 0.28 : dx;
    setDragX(damped);
  };

  const finishPointerDrag = (e: PointerEvent) => {
    const start = pointerStartRef.current;
    if (!start || start.id !== e.pointerId) return;

    if (axisRef.current === 'x') {
      const dx = e.clientX - start.x;
      const elapsed = Math.max(1, Date.now() - start.time);
      const velocity = dx / elapsed;
      const shouldNext = dx < -56 || (dx < -24 && velocity < -0.35);
      const shouldPrev = dx > 56 || (dx > 24 && velocity > 0.35);

      if (shouldNext && safeIndex < totalSlides - 1) {
        setSlideIndex(safeIndex + 1);
      } else if (shouldPrev && safeIndex > 0) {
        setSlideIndex(safeIndex - 1);
      }
    }

    pointerStartRef.current = null;
    axisRef.current = 'none';
    setIsDragging(false);
    setDragX(0);
  };

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 2500);
  };

  const handleShare = async () => {
    const shareUrl = new URL(
      buildEventPath(event.mmdd, event.slug, locale),
      window.location.origin,
    ).toString();
    const shareData = {
      title: `${event.title} (${event.display_date}) — ${t.site.name}`,
      text: event.whyThisDaySky || event.one_liner,
      url: shareUrl,
    };
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share(shareData);
        return;
      } catch {
        // Fallback to clipboard copy
      }
    }
    try {
      await navigator.clipboard.writeText(shareUrl);
      showToast('링크를 복사했어요');
    } catch {
      showToast(shareUrl);
    }
  };

  const handleDownloadCard = async () => {
    try {
      showToast('공유 카드를 생성하는 중…');
      await downloadEventCardPng(event);
      showToast('공유 카드 PNG를 저장했어요');
    } catch {
      showToast('카드 이미지를 생성하지 못했습니다');
    }
  };

  const isLight = theme === 'light';
  const viewportW = typeof window !== 'undefined' ? Math.max(320, window.innerWidth) : 1000;
  const liveSlidePos = Math.max(0, Math.min(totalSlides - 1, safeIndex - dragX / viewportW));
  const blurProgress = Math.max(0, Math.min(1, liveSlidePos));

  const galleryGlassStyle = isLight
    ? {
        background: 'rgba(255, 255, 255, 0.88)',
        border: '1px solid rgba(255, 255, 255, 0.72)',
        backdropFilter: 'blur(20px) saturate(185%)',
        boxShadow: '0 20px 52px rgba(15, 23, 42, 0.16), inset 0 1px 1px rgba(255, 255, 255, 0.9)',
      }
    : {
        background: `linear-gradient(rgba(${plate.panelTintRgb}, 0.055), rgba(${plate.panelTintRgb}, 0.055)), rgba(6, 12, 22, 0.66)`,
        border: '1px solid rgba(255, 255, 255, 0.18)',
        backdropFilter: 'blur(20px) saturate(185%)',
        boxShadow: '0 18px 48px rgba(0, 0, 0, 0.38), inset 0 1px 0.5px rgba(255, 255, 255, 0.2)',
      };

  const storySlideIdx = slides.findIndex((s) => s.key === 'story');

  return (
    <div
      class={
        onClose
          ? 'fixed inset-0 z-[70] flex flex-col overflow-hidden bg-[#060b14]'
          : 'relative flex h-dvh flex-col overflow-hidden bg-[#060b14]'
      }
      role={onClose ? 'dialog' : undefined}
      aria-modal={onClose ? 'true' : undefined}
      aria-label={event.title}
    >
      {/* GLSL atmospheric sky backdrop */}
      <SkyBackdrop
        tone={event.card_tone}
        conditionCode={event.weather.condition_code}
        era={event.era}
        timeOfDay={event.time_of_day}
        blurProgress={blurProgress}
      />

      {/* Single Top Header: Back | Slide Tabs | Single Source Button + Theme Toggle */}
      <header class="relative z-20 mx-auto flex w-full max-w-4xl shrink-0 items-center justify-between gap-2 px-4 pt-[max(0.85rem,env(safe-area-inset-top))] pb-2 sm:px-8 sm:pt-4">
        {onClose ? (
          <button
            type="button"
            onClick={onClose}
            class="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-white/22 bg-slate-950/50 px-3.5 text-xs font-semibold text-white backdrop-blur-xl transition hover:border-white/40 hover:bg-slate-950/75 sm:h-10 sm:px-4"
          >
            <span aria-hidden="true">←</span>
            <span>지도</span>
          </button>
        ) : (
          <a
            href={resolvedBackHref}
            class="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-white/22 bg-slate-950/50 px-3.5 text-xs font-semibold text-white backdrop-blur-xl transition hover:border-white/40 hover:bg-slate-950/75 sm:h-10 sm:px-4"
          >
            <span aria-hidden="true">←</span>
            <span>지도</span>
          </a>
        )}

        {/* Clickable Slide Tabs */}
        <nav
          class="flex items-center rounded-full border border-white/20 bg-slate-950/50 p-1 backdrop-blur-xl"
          role="tablist"
          aria-label="상세 슬라이드 전환"
        >
          {slides.map((s, idx) => {
            const active = idx === safeIndex;
            return (
              <button
                key={s.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => goToSlide(idx)}
                class={`whitespace-nowrap rounded-full px-3 py-1 text-xs font-semibold transition sm:px-3.5 ${
                  active
                    ? 'bg-white text-slate-950 shadow-sm'
                    : 'text-white/75 hover:text-white'
                }`}
              >
                {s.label}
              </button>
            );
          })}
        </nav>

        <div class="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => setTrustOpen(true)}
            class="inline-flex h-9 items-center gap-1 rounded-full border border-white/20 bg-slate-950/50 px-3 text-xs font-semibold text-slate-100 backdrop-blur-xl transition hover:border-white/40 hover:bg-slate-950/75 sm:h-10 sm:px-3.5"
            title={t.detail.openTrustDrawer}
          >
            <span>출처</span>
            <span class="text-white/60" aria-hidden="true">ⓘ</span>
          </button>

          <button
            type="button"
            onClick={(e) => toggleTheme(e)}
            class="flex h-9 w-9 items-center justify-center rounded-full border border-white/20 bg-slate-950/50 text-white backdrop-blur-xl transition hover:border-white/40 hover:bg-slate-950/75 sm:h-10 sm:w-10"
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

      {/* Horizontal Slide Viewport */}
      <div
        class="relative z-10 min-h-0 flex-1 overflow-hidden"
        style={{ touchAction: 'pan-y' }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishPointerDrag}
        onPointerCancel={finishPointerDrag}
      >
        {/* Flanking Prev/Next Slide Arrows (Desktop/Tablet) */}
        {safeIndex > 0 && (
          <button
            type="button"
            onClick={() => goToSlide(safeIndex - 1)}
            class="fixed top-1/2 left-4 z-30 hidden h-12 w-12 -translate-y-1/2 items-center justify-center rounded-full border border-white/24 bg-slate-950/50 text-white backdrop-blur-xl transition hover:scale-105 hover:border-white/45 hover:bg-slate-950/75 md:flex lg:left-6"
            aria-label="이전 슬라이드"
          >
            <svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <polyline points="15 18 9 12 15 6" />
            </svg>
          </button>
        )}
        {safeIndex < totalSlides - 1 && (
          <button
            type="button"
            onClick={() => goToSlide(safeIndex + 1)}
            class="fixed top-1/2 right-4 z-30 hidden h-12 w-12 -translate-y-1/2 items-center justify-center rounded-full border border-white/24 bg-slate-950/50 text-white backdrop-blur-xl transition hover:scale-105 hover:border-white/45 hover:bg-slate-950/75 md:flex lg:right-6"
            aria-label="다음 슬라이드"
          >
            <svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <polyline points="9 18 15 12 9 6" />
            </svg>
          </button>
        )}

        {/* Horizontal Track */}
        <div
          class="flex h-full w-full"
          style={{
            transform: `translate3d(calc(${-safeIndex * 100}% + ${dragX.toFixed(1)}px), 0, 0)`,
            transition: isDragging ? 'none' : 'transform 0.44s cubic-bezier(0.22, 1, 0.36, 1)',
            willChange: 'transform',
          }}
        >
          {/* SLIDE 1: Weather Cover (clean, box-free metrics row) */}
          <section
            class="h-full w-full shrink-0 overflow-y-auto overscroll-contain"
            aria-hidden={safeIndex !== 0}
          >
            <div class="mx-auto flex min-h-full max-w-3xl flex-col justify-center px-5 py-6 pb-[max(2rem,env(safe-area-inset-bottom))] sm:px-8">
              <div class="space-y-6">
                <p class="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-semibold tabular-nums text-white/85 drop-shadow-[0_2px_8px_rgba(0,0,0,0.45)]">
                  <span>{event.display_date}</span>
                  {(event.local_time_label || timeBadge) && (
                    <>
                      <span class="text-white/40">·</span>
                      <span>{event.local_time_label ?? timeBadge?.label}</span>
                    </>
                  )}
                  <span class="text-white/40">·</span>
                  <span>{event.location.name}</span>
                </p>

                {isDocumentary ? (
                  <div class="flex flex-col gap-4 pt-1 sm:flex-row sm:items-center sm:gap-6">
                    {event.weather.hanja_seal && (
                      <div
                        class="hanja-seal flex h-24 w-24 shrink-0 -rotate-2 items-center justify-center rounded-2xl text-5xl font-bold select-none sm:h-28 sm:w-28 sm:text-6xl"
                        aria-label={event.weather.hanja_seal}
                      >
                        {event.weather.hanja_seal}
                      </div>
                    )}
                    <div class="space-y-2">
                      <p
                        class="text-4xl font-bold tracking-[-0.03em] drop-shadow-[0_6px_18px_rgba(0,0,0,0.55)] sm:text-5xl"
                        style={{ color: plate.text }}
                      >
                        {event.weather.label}
                      </p>
                      <p class="text-xs font-semibold" style={{ color: plate.accent }}>
                        {t.weather.noNumericTemp} · {event.weather.source_name}
                      </p>
                      {event.weather.raw_text && (
                        <p class="line-clamp-2 max-w-md break-keep text-sm font-medium leading-relaxed text-[#F7EFE2]">
                          「{event.weather.raw_text}」
                        </p>
                      )}
                    </div>
                  </div>
                ) : (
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
                        <span class="mr-1.5" aria-hidden="true">{getWeatherEmoji(event.weather.condition_code)}</span>
                        {event.weather.label}
                      </p>
                      {isFiniteNumber(event.weather.temp_min_c) && isFiniteNumber(event.weather.temp_max_c) && (
                        <p class="text-xs font-medium tabular-nums text-white/80">
                          {event.weather.temp_min_c.toFixed(1)}° ~ {event.weather.temp_max_c.toFixed(1)}°C
                        </p>
                      )}
                    </div>
                  </div>
                )}

                <div class="relative h-px w-full bg-white/22">
                  <div class="h-[2px] w-14 rounded-full" style={{ background: plate.accent }} />
                </div>

                <div class="space-y-2.5">
                  <h1
                    class="break-keep text-[1.85rem] font-bold leading-[1.26] tracking-[-0.03em] drop-shadow-[0_5px_14px_rgba(0,0,0,0.55)] sm:text-[2.45rem]"
                    style={{ color: plate.text }}
                  >
                    {event.title}
                  </h1>
                  <p class="max-w-2xl break-keep text-[15px] font-normal leading-[1.68] text-white/90 drop-shadow-[0_3px_10px_rgba(0,0,0,0.5)] sm:text-[17px]">
                    {event.whyThisDaySky || event.one_liner}
                  </p>
                </div>

                {/* Flat 3-column typographic metric strip (no nested boxes) */}
                <div class="grid grid-cols-3 divide-x divide-white/18 border-t border-white/18 pt-5">
                  {isDocumentary ? (
                    <>
                      <div class="min-w-0 pr-3 sm:pr-5">
                        <p class="truncate text-[11px] font-medium text-white/65">유형</p>
                        <p class="mt-1 truncate text-sm font-bold text-white sm:text-base">
                          {event.weather.grade === 'S' ? '직접 관측' : '정성 사료'}
                        </p>
                      </div>
                      <div class="min-w-0 px-3 sm:px-5">
                        <p class="truncate text-[11px] font-medium text-white/65">기록</p>
                        <p class="mt-1 truncate text-sm font-bold text-white sm:text-base">
                          {event.weather.hanja_seal ? `${event.weather.hanja_seal} · ` : ''}{event.weather.label}
                        </p>
                      </div>
                      <div class="min-w-0 pl-3 sm:pl-5">
                        <p class="truncate text-[11px] font-medium text-white/65">오늘 비교</p>
                        <p class="mt-1 truncate text-sm font-bold tabular-nums text-sky-200 sm:text-base">
                          {comparison && isFiniteNumber(comparison.tempMeanC)
                            ? `${comparison.tempMeanC.toFixed(1)}°C`
                            : '계측 이전'}
                        </p>
                      </div>
                    </>
                  ) : (
                    <>
                      <div class="min-w-0 pr-3 sm:pr-5">
                        <p class="truncate text-[11px] font-medium text-white/65">{t.weather.precip}</p>
                        <p class="mt-1 truncate text-base font-bold tabular-nums text-white sm:text-lg">
                          {isFiniteNumber(event.weather.precip_mm) ? `${event.weather.precip_mm.toFixed(1)}mm` : '—'}
                        </p>
                      </div>
                      <div class="min-w-0 px-3 sm:px-5">
                        <p class="truncate text-[11px] font-medium text-white/65">
                          {isFiniteNumber(event.weather.wind_kmh_max) ? t.weather.windMax : '거리'}
                        </p>
                        <p class="mt-1 truncate text-base font-bold tabular-nums text-white sm:text-lg">
                          {isFiniteNumber(event.weather.wind_kmh_max)
                            ? `${event.weather.wind_kmh_max.toFixed(1)}km/h`
                            : isFiniteNumber(event.weather.station_distance_km)
                              ? `${event.weather.station_distance_km}km`
                              : '—'}
                        </p>
                      </div>
                      <div class="min-w-0 pl-3 sm:pl-5">
                        <p class="truncate text-[11px] font-medium text-sky-200/85">
                          {comparison?.mode === 'today'
                            ? '오늘'
                            : comparison?.mode === 'this-year'
                              ? '올해'
                              : comparison?.mode === 'last-year'
                                ? '작년'
                                : '비교'}
                        </p>
                        {comparison && isFiniteNumber(comparison.tempMeanC) ? (() => {
                          const histTemp = getHistoricalNumericTemp(event);
                          const diff = isFiniteNumber(histTemp) ? Number((comparison.tempMeanC - histTemp).toFixed(1)) : null;
                          return (
                            <p class="mt-1 truncate text-base font-bold tabular-nums text-white sm:text-lg">
                              {comparison.tempMeanC.toFixed(1)}°
                              {isFiniteNumber(diff) && Math.abs(diff) >= 0.2 && (
                                <span
                                  class={`ml-1 text-xs font-semibold ${diff > 0 ? 'text-rose-300' : 'text-sky-300'}`}
                                >
                                  {diff > 0 ? `+${diff.toFixed(1)}` : diff.toFixed(1)}
                                </span>
                              )}
                            </p>
                          );
                        })() : (
                          <p class="mt-1 truncate text-sm text-white/60">
                            {comparisonLoading ? '…' : '—'}
                          </p>
                        )}
                      </div>
                    </>
                  )}
                </div>
              </div>
            </div>
          </section>

          {/* SLIDE 2 (Optional): Archival Photograph Gallery */}
          {hasPhotoSlide && photo && activePhotoSrc && (
            <section
              class="h-full w-full shrink-0 overflow-y-auto overscroll-contain"
              aria-hidden={safeIndex !== 1}
            >
              <div class="mx-auto flex min-h-full max-w-3xl flex-col justify-center px-4 py-6 pb-[max(2rem,env(safe-area-inset-bottom))] sm:px-8">
                <figure class="rounded-[28px] p-4 sm:p-5" style={galleryGlassStyle}>
                  {safePhotoPageUrl ? (
                    <a
                      href={safePhotoPageUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      class="block overflow-hidden rounded-[18px] bg-slate-950/60"
                    >
                      <img
                        src={activePhotoSrc}
                        alt={photo.captionKo || event.title}
                        loading="lazy"
                        decoding="async"
                        referrerPolicy="no-referrer"
                        onError={handlePhotoError}
                        class="max-h-[60dvh] w-full bg-slate-950/50 object-contain"
                      />
                    </a>
                  ) : (
                    <div class="overflow-hidden rounded-[18px] bg-slate-950/60">
                      <img
                        src={activePhotoSrc}
                        alt={photo.captionKo || event.title}
                        loading="lazy"
                        decoding="async"
                        referrerPolicy="no-referrer"
                        onError={handlePhotoError}
                        class="max-h-[60dvh] w-full bg-slate-950/50 object-contain"
                      />
                    </div>
                  )}

                  <figcaption class="mt-4 space-y-1.5 px-1">
                    <div class="flex flex-wrap items-center gap-2 text-xs">
                      {photo.dateLabel && (
                        <span class="font-bold tabular-nums text-[var(--hwa-accent-text)]">
                          {photo.dateLabel}
                        </span>
                      )}
                      <span
                        class={`break-keep font-medium ${isLight ? 'text-slate-900' : 'text-white/95'}`}
                      >
                        {photo.captionKo || event.title}
                      </span>
                    </div>
                    <p class={`text-[11px] ${isLight ? 'text-slate-500' : 'text-white/65'}`}>
                      {safePhotoPageUrl ? (
                        <a
                          href={safePhotoPageUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          class="underline underline-offset-4 hover:opacity-80"
                        >
                          {photo.credit || 'Wikimedia Commons'} · {photo.license || 'Public Domain'} ↗
                        </a>
                      ) : (
                        <span>
                          {photo.credit || 'Wikimedia Commons'} · {photo.license || 'Public Domain'}
                        </span>
                      )}
                    </p>
                  </figcaption>
                </figure>
              </div>
            </section>
          )}

          {/* LAST SLIDE: Unified Editorial Story Sheet */}
          <section
            class="h-full w-full shrink-0 overflow-y-auto overscroll-contain"
            aria-hidden={safeIndex !== storySlideIdx}
          >
            <EventStoryPanel
              event={event}
              locale={locale}
              theme={theme}
              comparison={comparison}
              comparisonLoading={comparisonLoading}
              onShare={handleShare}
              onDownloadCard={handleDownloadCard}
            />
          </section>
        </div>
      </div>

      {/* Toast */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          class="pointer-events-none fixed inset-x-0 bottom-[max(1.25rem,env(safe-area-inset-bottom))] z-[80] flex justify-center px-4"
        >
          <div class="hwa-liquid-popover rounded-full px-4 py-2 text-xs font-semibold text-[var(--hwa-text)]">
            ✓ {toast}
          </div>
        </div>
      )}

      <TrustDrawer
        event={trustOpen ? event : null}
        locale={locale}
        onClose={() => setTrustOpen(false)}
      />
    </div>
  );
}
