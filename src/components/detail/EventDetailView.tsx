import { useEffect, useRef, useState } from 'preact/hooks';
import type { HistoricalEvent, Locale } from '@/types/event';
import { getMessages, buildDayPath, buildEventPath } from '@/i18n';
import { SkyBackdrop, getTimeOfDayBadge, resolveSkyPlate } from '@/components/sky/SkyBackdrop';
import { getWeatherEmoji } from '@/lib/theme';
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

/**
 * 3-Step Rhythm aligned with docs/DESIGN.md (§1-2, §6, §12.3):
 *   01 날씨 커버 (실사 하늘 플레이트 + 기온/낙관 + 3칸 프로스트 지표)
 *   02 그날의 기록 (검증된 PD 기록 사진 단독 갤러리 — 사진 없으면 자동 생략 → 2단 폴백)
 *   03 사건 해설 (블러 22px + 다크닝 ×0.40 + 쿨톤 + 프로스트 글래스 패널, 대비 >=4.5:1)
 */
export function EventDetailView({
  event,
  locale = 'ko',
  onClose,
  backHref,
}: EventDetailViewProps) {
  const t = getMessages(locale);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const photoSectionRef = useRef<HTMLElement | null>(null);
  const storySectionRef = useRef<HTMLElement | null>(null);

  const [blurProgress, setBlurProgress] = useState(0);
  const [activeSlide, setActiveSlide] = useState(1);
  const [trustOpen, setTrustOpen] = useState(false);
  const [calendarTipOpen, setCalendarTipOpen] = useState(false);
  const [photoStage, setPhotoStage] = useState<'thumb' | 'full' | 'failed'>('thumb');
  const [toast, setToast] = useState<string | null>(null);
  const [comparison, setComparison] = useState<ComparisonWeatherResult | null>(null);
  const [comparisonLoading, setComparisonLoading] = useState(true);

  const sensitive = Boolean(event.sensitive);
  const plate = resolveSkyPlate(
    sensitive ? 'cloud-cold' : event.card_tone,
    event.weather.condition_code,
    event.era,
    event.time_of_day,
  );
  const timeBadge = getTimeOfDayBadge(event.time_of_day);
  const isDocumentary = event.weather.measurement === 'documentary';
  const sourceKindLabel =
    event.weather.measurement === 'documentary'
      ? '사료 원문'
      : event.weather.measurement === 'instrumental'
        ? '기상 관측'
        : '역사 기상';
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
  // Strictly expose ONLY verified archival photos with a safe https image URL; hide cleanly on error
  const hasPhotoSlide = Boolean(
    photo &&
      photo.verified === true &&
      photoStage !== 'failed' &&
      activePhotoSrc,
  );
  const totalSlides = hasPhotoSlide ? 3 : 2;

  useEffect(() => {
    setPhotoStage('thumb');
  }, [event.id, event.archivalPhoto?.thumbUrl, event.archivalPhoto?.url]);

  const handlePhotoError = () => {
    if (photoStage === 'thumb' && safeFullUrl && safeFullUrl !== safeThumbUrl) {
      setPhotoStage('full');
    } else {
      setPhotoStage('failed');
    }
  };

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTop = 0;
    setBlurProgress(0);
    setActiveSlide(1);
    setCalendarTipOpen(false);

    const onScroll = () => {
      const vh = window.innerHeight || 800;
      const ratio = Math.max(0, Math.min(1, el.scrollTop / (vh * 0.56)));
      setBlurProgress(ratio);

      if (hasPhotoSlide && storySectionRef.current) {
        const storyTop = storySectionRef.current.offsetTop;
        if (el.scrollTop >= storyTop - vh * 0.45) {
          setActiveSlide(3);
        } else if (el.scrollTop >= vh * 0.45) {
          setActiveSlide(2);
        } else {
          setActiveSlide(1);
        }
      } else {
        setActiveSlide(el.scrollTop >= vh * 0.45 ? 2 : 1);
      }
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => el.removeEventListener('scroll', onScroll);
  }, [event.id, hasPhotoSlide]);

  // Fetch Today / This Year / Last Year comparison weather for the exact same location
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

  useEffect(() => {
    if (!onClose) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !trustOpen) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, trustOpen]);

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
      showToast('고화질 공유 카드를 생성하는 중…');
      await downloadEventCardPng(event);
      showToast('1080×1350 공유 카드 PNG를 저장했어요');
    } catch {
      showToast('카드 이미지를 생성하지 못했습니다');
    }
  };

  const scrollToNext = () => {
    if (hasPhotoSlide && photoSectionRef.current) {
      photoSectionRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else if (storySectionRef.current) {
      storySectionRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const scrollToStory = () => {
    if (storySectionRef.current) {
      storySectionRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  // docs/DESIGN.md §12.2 Frosted Glass CSS formula
  const metricGlassStyle = {
    background: `linear-gradient(rgba(${plate.panelTintRgb}, 0.06), rgba(${plate.panelTintRgb}, 0.06)), rgba(4, 10, 20, ${Math.max(0.42, plate.panelDarkAlpha + 0.14).toFixed(3)})`,
    border: '1.3px solid rgba(255, 255, 255, 0.20)',
    backdropFilter: 'blur(12px)',
    boxShadow: '0 10px 28px rgba(0, 0, 0, 0.28)',
  };

  const galleryGlassStyle = {
    background: `linear-gradient(rgba(${plate.panelTintRgb}, 0.065), rgba(${plate.panelTintRgb}, 0.065)), rgba(4, 10, 20, ${Math.max(0.54, plate.storyDarkAlpha + 0.18).toFixed(3)})`,
    border: '1.4px solid rgba(255, 255, 255, 0.21)',
    backdropFilter: 'blur(14px)',
    boxShadow: '0 16px 48px rgba(0, 0, 0, 0.36)',
  };

  const scrollCueOpacity = Math.max(0, 1 - blurProgress * 2.5);

  return (
    <div
      class={
        onClose
          ? 'fixed inset-0 z-40 overflow-hidden bg-[#060b14]'
          : 'relative min-h-dvh overflow-hidden bg-[#060b14]'
      }
      role={onClose ? 'dialog' : undefined}
      aria-modal={onClose ? 'true' : undefined}
      aria-label={event.title}
    >
      {/* Time-of-day aware GLSL volumetric cloud & celestial sky backdrop */}
      <SkyBackdrop
        tone={event.card_tone}
        conditionCode={event.weather.condition_code}
        era={event.era}
        timeOfDay={event.time_of_day}
        blurProgress={blurProgress}
      />

      {/* Scroll container housing 3-Step Rhythm: 01 Weather Cover -> [02 Archival Photo] -> 03 Story */}
      <div
        ref={scrollRef}
        class="relative z-10 h-dvh w-full overflow-y-auto overscroll-contain scroll-smooth"
      >
        {/* Sticky floating top bar (safe-area aware + 01/03 slide counter) */}
        <header class="sticky top-0 z-20 mx-auto flex max-w-3xl items-center justify-between gap-2 px-5 pt-[max(1rem,env(safe-area-inset-top))] pb-3 sm:px-8">
          {onClose ? (
            <button
              type="button"
              onClick={onClose}
              class="inline-flex h-10 items-center gap-1.5 rounded-full border border-white/22 bg-slate-950/65 px-4 text-xs font-medium text-white backdrop-blur-md transition hover:border-white/40 hover:bg-slate-950/85"
            >
              <span aria-hidden="true">←</span>
              <span>{t.nav.backToMap}</span>
            </button>
          ) : (
            <a
              href={resolvedBackHref}
              class="inline-flex h-10 items-center gap-1.5 rounded-full border border-white/22 bg-slate-950/65 px-4 text-xs font-medium text-white backdrop-blur-md transition hover:border-white/40 hover:bg-slate-950/85"
            >
              <span aria-hidden="true">←</span>
              <span>{t.nav.backToMap}</span>
            </a>
          )}

          <div class="flex items-center gap-2">
            {/* docs/DESIGN.md §6.1 slide counter (01 / 03 or 01 / 02 fallback) */}
            <span
              class="hidden rounded-full border border-white/18 bg-slate-950/55 px-3 py-1.5 font-mono text-xs tabular-nums backdrop-blur-md sm:inline-flex"
              aria-label={`슬라이드 ${activeSlide} / ${totalSlides}`}
            >
              <strong class="font-bold text-white">0{activeSlide}</strong>
              <span class="mx-1 text-white/45">/</span>
              <span class="text-white/60">0{totalSlides}</span>
            </span>

            <button
              type="button"
              onClick={() => setTrustOpen(true)}
              class="inline-flex h-10 items-center gap-1.5 rounded-full border border-white/20 bg-slate-950/60 px-3.5 text-xs font-medium text-slate-100 backdrop-blur-md transition hover:border-white/40 hover:bg-slate-950/80"
              title={t.detail.openTrustDrawer}
            >
              <span>{sourceKindLabel} 출처</span>
              <span class="text-slate-400" aria-hidden="true">ⓘ</span>
            </button>
          </div>
        </header>

        {/* STEP 01: Weather Cover Hero */}
        <section class="mx-auto flex min-h-[calc(100dvh-76px)] max-w-3xl flex-col justify-between px-5 pt-2 pb-[max(1.75rem,env(safe-area-inset-bottom))] sm:px-8">
          <div class="my-auto space-y-5">
            {/* Meta pills row */}
            <div class="flex flex-wrap items-center gap-2 text-xs text-white/95">
              <span class="rounded-full border border-white/25 bg-slate-950/50 px-3 py-1 font-semibold tabular-nums backdrop-blur-md">
                {event.display_date}
              </span>
              {(event.local_time_label || timeBadge) && (
                <span
                  class="inline-flex items-center gap-1 rounded-full border border-white/20 bg-slate-950/52 px-3 py-1 font-medium tabular-nums text-slate-100 backdrop-blur-md"
                >
                  {timeBadge && <span aria-hidden="true">{timeBadge.icon}</span>}
                  <span>{event.local_time_label ?? timeBadge?.label}</span>
                </span>
              )}
              <span class="rounded-full border border-white/18 bg-slate-950/42 px-3 py-1 backdrop-blur-md">
                {event.location.name}
              </span>
              <span class="rounded-full border border-white/15 bg-slate-950/38 px-2.5 py-1 text-[11px] text-white/85 backdrop-blur-md">
                {t.eras[event.era]}
              </span>
              {sensitive && (
                <span class="rounded-full border border-slate-400/35 bg-slate-900/75 px-2.5 py-1 text-[11px] font-medium text-slate-200 backdrop-blur-md">
                  추모 · 기록
                </span>
              )}
              {event.dateNeedsCheck && (
                <span class="rounded-full border border-sky-300/35 bg-slate-950/65 px-2.5 py-1 text-[11px] text-sky-200 backdrop-blur-md">
                  날짜 교차 확인 중
                </span>
              )}
              {event.calendar_note && (
                <button
                  type="button"
                  onClick={() => setCalendarTipOpen((prev) => !prev)}
                  class="rounded-full border border-sky-300/45 bg-sky-950/65 px-2.5 py-1 text-[11px] font-medium text-sky-100 backdrop-blur-md transition hover:border-sky-300/80"
                  aria-expanded={calendarTipOpen}
                >
                  {event.calendar_type === 'lunar' ? '음력 변환' : '율리우스력 변환'} ⓘ
                </button>
              )}
            </div>

            {event.calendar_note && calendarTipOpen && (
              <div class="max-w-lg rounded-2xl border border-sky-300/35 bg-slate-950/88 px-4 py-3 text-xs leading-relaxed text-sky-100 shadow-lg backdrop-blur-xl">
                <p class="break-keep">{event.calendar_note}</p>
                <button
                  type="button"
                  onClick={() => setTrustOpen(true)}
                  class="mt-1.5 text-[11px] font-medium text-sky-300 underline decoration-sky-300/40 underline-offset-4 hover:text-sky-200"
                >
                  신뢰도 및 출처 자세히 보기 →
                </button>
              </div>
            )}

            {/* Primary weather hero: Giant temperature OR Joseon vermilion seal */}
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
                    class="font-editorial text-4xl font-semibold tracking-tight drop-shadow-[0_6px_18px_rgba(0,0,0,0.55)] sm:text-5xl"
                    style={{ color: plate.text }}
                  >
                    {event.weather.label}
                  </p>
                  <p class="text-xs font-semibold tracking-wide" style={{ color: plate.accent }}>
                    {t.weather.noNumericTemp} ·{' '}
                    {event.weather.grade === 'S' ? '승정원일기 당일 원문' : '사료 원문 기록'}
                  </p>
                  {event.weather.raw_text && (
                    <p class="font-editorial line-clamp-2 max-w-md break-keep text-sm leading-relaxed text-[#F7EFE2]">
                      「{event.weather.raw_text}」
                    </p>
                  )}
                </div>
              </div>
            ) : (
              <div class="space-y-2.5 pt-1">
                <div class="flex flex-wrap items-baseline gap-x-5 gap-y-2">
                  <p
                    class={`whitespace-nowrap font-light leading-none tracking-tighter tabular-nums drop-shadow-[0_8px_20px_rgba(0,0,0,0.55)] ${
                      primaryTemp?.includes('/')
                        ? 'text-[2.75rem] sm:text-[4rem]'
                        : 'text-[4.5rem] sm:text-[5.5rem]'
                    }`}
                    style={{ color: plate.text }}
                  >
                    {primaryTemp ?? '—'}
                  </p>
                  <div class="space-y-1">
                    <p class="text-xl font-semibold text-white drop-shadow-[0_4px_12px_rgba(0,0,0,0.5)] sm:text-2xl">
                      <span class="mr-1.5" aria-hidden="true">{getWeatherEmoji(event.weather.condition_code)}</span>
                      {event.weather.label}
                    </p>
                    {isFiniteNumber(event.weather.temp_min_c) && isFiniteNumber(event.weather.temp_max_c) && (
                      <p class="font-mono text-xs tabular-nums text-white/85">
                        {t.weather.tempMinMax} {event.weather.temp_min_c.toFixed(1)}° /{' '}
                        {event.weather.temp_max_c.toFixed(1)}°C
                      </p>
                    )}
                    {event.weather.grade === 'B' && (
                      <button
                        type="button"
                        onClick={() => setTrustOpen(true)}
                        class="inline-flex items-center gap-1 rounded-full border border-white/20 bg-slate-950/60 px-2.5 py-0.5 text-[11px] font-medium text-slate-200 backdrop-blur-sm transition hover:border-white/40"
                      >
                        <span>± 광역 재분석(~75km 격자 오차)</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* Divider line with accent highlight (docs/DESIGN.md §6.2) */}
            <div class="relative h-px w-full bg-white/20">
              <div class="h-[2px] w-14 rounded-full" style={{ background: plate.accent }} />
            </div>

            {/* Event Title + whyThisDaySky / One-liner */}
            <div class="space-y-2.5">
              <h1
                class="font-editorial break-keep text-[1.85rem] font-bold leading-[1.28] tracking-tight drop-shadow-[0_5px_14px_rgba(0,0,0,0.55)] sm:text-[2.4rem]"
                style={{ color: plate.text }}
              >
                {event.title}
              </h1>
              <p class="max-w-2xl break-keep text-[15px] leading-[1.6] text-white/95 drop-shadow-[0_3px_10px_rgba(0,0,0,0.5)] sm:text-[17px]">
                {event.whyThisDaySky || event.one_liner}
              </p>
            </div>

            {/* 3 Frosted-Glass Metric Cards (docs/DESIGN.md §5 & §6.2) */}
            <div class="grid grid-cols-3 gap-2 pt-1 sm:gap-3">
              {isDocumentary ? (
                <>
                  <div class="min-w-0 rounded-2xl p-2.5 sm:p-4" style={metricGlassStyle}>
                    <p class="truncate text-[10px] font-semibold tracking-wider text-white/65 uppercase">
                      기록 유형
                    </p>
                    <p class="mt-1 truncate text-xs font-bold text-white sm:mt-1.5 sm:text-base">
                      {event.weather.grade === 'S' ? '직접 관측 사료' : '정성 기상 사료'}
                    </p>
                  </div>
                  <div class="min-w-0 rounded-2xl p-2.5 sm:p-4" style={metricGlassStyle}>
                    <p class="truncate text-[10px] font-semibold tracking-wider text-white/65 uppercase">
                      원문 낙관
                    </p>
                    <p class="font-editorial mt-1 truncate text-xs font-bold text-slate-100 sm:mt-1.5 sm:text-base">
                      {event.weather.hanja_seal ?? '史'} · {event.weather.label}
                    </p>
                  </div>
                  <div class="min-w-0 rounded-2xl p-2.5 sm:p-4" style={metricGlassStyle}>
                    <p class="truncate text-[10px] font-semibold tracking-wider text-white/65 uppercase">
                      비교 기준
                    </p>
                    <p class="mt-1 truncate font-mono text-[11px] font-semibold tabular-nums text-sky-200 sm:mt-1.5 sm:text-sm">
                      {comparison && isFiniteNumber(comparison.tempMeanC)
                        ? `${comparison.mode === 'today' ? '오늘' : `${comparison.targetYear}년`} ${comparison.tempMeanC.toFixed(1)}°C`
                        : '계측 이전'}
                    </p>
                  </div>
                </>
              ) : (
                <>
                  <div class="min-w-0 rounded-2xl p-2.5 sm:p-4" style={metricGlassStyle}>
                    <p class="truncate text-[10px] font-semibold tracking-wider text-white/65 uppercase">
                      {t.weather.precip}
                    </p>
                    <p class="mt-1 truncate font-mono text-sm font-bold tabular-nums text-white sm:mt-1.5 sm:text-lg">
                      {isFiniteNumber(event.weather.precip_mm) ? `${event.weather.precip_mm.toFixed(1)}mm` : '—'}
                    </p>
                  </div>
                  <div class="min-w-0 rounded-2xl p-2.5 sm:p-4" style={metricGlassStyle}>
                    <p class="truncate text-[10px] font-semibold tracking-wider text-white/65 uppercase">
                      {isFiniteNumber(event.weather.wind_kmh_max) ? t.weather.windMax : t.weather.stationDistance}
                    </p>
                    <p class="mt-1 truncate font-mono text-sm font-bold tabular-nums text-white sm:mt-1.5 sm:text-lg">
                      {isFiniteNumber(event.weather.wind_kmh_max)
                        ? `${event.weather.wind_kmh_max.toFixed(1)}km/h`
                        : isFiniteNumber(event.weather.station_distance_km)
                          ? `${event.weather.station_distance_km}km`
                          : '—'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={scrollToStory}
                    class="min-w-0 rounded-2xl p-2.5 text-left transition hover:brightness-110 sm:p-4"
                    style={metricGlassStyle}
                  >
                    <p class="truncate text-[10px] font-semibold tracking-wider text-sky-200/80 uppercase">
                      {comparison?.mode === 'today'
                        ? '오늘 같은 곳'
                        : comparison?.mode === 'this-year'
                          ? '올해 같은 날'
                          : comparison?.mode === 'last-year'
                            ? '작년 같은 날'
                            : '최근 비교'}
                    </p>
                    {comparison && isFiniteNumber(comparison.tempMeanC) ? (() => {
                      const histTemp = getHistoricalNumericTemp(event);
                      const diff = isFiniteNumber(histTemp) ? Number((comparison.tempMeanC - histTemp).toFixed(1)) : null;
                      return (
                        <p class="mt-1 truncate font-mono text-sm font-bold tabular-nums text-white sm:mt-1.5 sm:text-lg">
                          {comparison.tempMeanC.toFixed(1)}°
                          {isFiniteNumber(diff) && Math.abs(diff) >= 0.2 && (
                            <span
                              class={`ml-1 text-[10px] sm:text-[11px] ${diff > 0 ? 'text-rose-300' : 'text-sky-300'}`}
                            >
                              {diff > 0 ? `+${diff.toFixed(1)}` : diff.toFixed(1)}
                            </span>
                          )}
                        </p>
                      );
                    })() : (
                      <p class="mt-1 truncate font-mono text-xs text-white/60 sm:mt-1.5">
                        {comparisonLoading ? '조회 중…' : '—'}
                      </p>
                    )}
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Bottom Step Dots + Scroll Cue (docs/DESIGN.md §10) */}
          <div
            class="flex items-center justify-between pt-5 transition-opacity duration-200"
            style={{ opacity: scrollCueOpacity }}
          >
            <div class="flex items-center gap-1.5" aria-hidden="true">
              {Array.from({ length: totalSlides }, (_, idx) => (
                <span
                  key={idx}
                  class={`rounded-full transition-all ${
                    idx === 0 ? 'h-2.5 w-2.5' : 'h-2 w-2 bg-white/35'
                  }`}
                  style={idx === 0 ? { background: plate.accent } : undefined}
                />
              ))}
            </div>

            <button
              type="button"
              onClick={scrollToNext}
              class="group inline-flex items-center gap-2 rounded-full border border-white/20 bg-slate-950/45 px-4 py-2 text-xs font-semibold text-white backdrop-blur-md transition hover:border-white/45"
            >
              <span>{hasPhotoSlide ? '그날의 기록 사진 보기' : t.detail.scrollForStory}</span>
              <span class="hwa-scroll-chevron" aria-hidden="true">↓</span>
            </button>
          </div>
        </section>

        {/* STEP 02: Archival Photograph Gallery Slide (docs/DESIGN.md §6.4 — ONLY when verified photo exists & loads!) */}
        {hasPhotoSlide && photo && activePhotoSrc && (
          <section
            ref={photoSectionRef}
            class="mx-auto flex min-h-[88dvh] max-w-3xl flex-col justify-center px-4 py-10 sm:px-8"
          >
            <div class="space-y-4">
              <div class="flex items-center justify-between gap-2 px-1">
                <div class="flex items-center gap-2">
                  <span
                    class="h-2 w-2 rounded-full"
                    style={{ background: plate.accent }}
                    aria-hidden="true"
                  />
                  <span
                    class="text-xs font-semibold tracking-[0.2em] uppercase"
                    style={{ color: plate.accent }}
                  >
                    {sensitive ? '그날의 기록 · 추모 아카이브' : '그날의 기록 · ARCHIVAL PHOTO'}
                  </span>
                </div>
                <span class="font-mono text-xs tabular-nums text-white/65">02 / 03</span>
              </div>

              {/* Frosted Gallery Frame (radius 30px, inner padding 16px, inner photo radius 20px — zero crop distortion) */}
              <figure class="rounded-[30px] p-4" style={galleryGlassStyle}>
                {safePhotoPageUrl ? (
                  <a
                    href={safePhotoPageUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    class="group relative block overflow-hidden rounded-[20px] border border-white/20 bg-slate-950/70 shadow-[0_8px_24px_rgba(0,0,0,0.42)]"
                  >
                    <img
                      src={activePhotoSrc}
                      alt={photo.captionKo || event.title}
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                      onError={handlePhotoError}
                      class="max-h-[60dvh] w-full bg-slate-950/60 object-contain"
                    />
                  </a>
                ) : (
                  <div class="relative overflow-hidden rounded-[20px] border border-white/20 bg-slate-950/70 shadow-[0_8px_24px_rgba(0,0,0,0.42)]">
                    <img
                      src={activePhotoSrc}
                      alt={photo.captionKo || event.title}
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                      onError={handlePhotoError}
                      class="max-h-[60dvh] w-full bg-slate-950/60 object-contain"
                    />
                  </div>
                )}

                <figcaption class="mt-4 space-y-1.5 px-1">
                  <div class="flex flex-wrap items-center gap-2 text-xs">
                    <span
                      class="h-1.5 w-1.5 shrink-0 rounded-full"
                      style={{ background: plate.accent }}
                      aria-hidden="true"
                    />
                    {photo.dateLabel && (
                      <>
                        <span class="font-mono font-semibold tabular-nums" style={{ color: plate.accent }}>
                          {photo.dateLabel}
                        </span>
                        <span class="text-white/50">·</span>
                      </>
                    )}
                    <span class="break-keep font-medium text-white/95">
                      {photo.captionKo || event.title}
                    </span>
                  </div>
                  <p class="pl-3.5 text-[11px] leading-relaxed text-white/70">
                    출처:{' '}
                    {safePhotoPageUrl ? (
                      <a
                        href={safePhotoPageUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        class="text-white/85 underline decoration-white/35 underline-offset-4 transition hover:text-white"
                      >
                        {photo.credit || 'Wikimedia Commons'} · {photo.license || 'Public Domain'} ↗
                      </a>
                    ) : (
                      <span class="text-white/85">
                        {photo.credit || 'Wikimedia Commons'} · {photo.license || 'Public Domain'}
                      </span>
                    )}
                  </p>
                </figcaption>
              </figure>

              <div class="flex items-center justify-between px-1 pt-1">
                <div class="flex items-center gap-1.5" aria-hidden="true">
                  <span class="h-2 w-2 rounded-full bg-white/35" />
                  <span class="h-2.5 w-2.5 rounded-full" style={{ background: plate.accent }} />
                  <span class="h-2 w-2 rounded-full bg-white/35" />
                </div>
                <button
                  type="button"
                  onClick={scrollToStory}
                  class="inline-flex items-center gap-2 rounded-full border border-white/20 bg-slate-950/50 px-4 py-2 text-xs font-semibold text-white backdrop-blur-md transition hover:border-white/45"
                >
                  <span>사건 해설 읽기</span>
                  <span aria-hidden="true">↓</span>
                </button>
              </div>
            </div>
          </section>
        )}

        {/* STEP 03 (or 02 in 2-step fallback): Frosted Glass Editorial Story Panel */}
        <section ref={storySectionRef}>
          <EventStoryPanel
            event={event}
            locale={locale}
            toast={toast}
            slideNumber={totalSlides}
            totalSlides={totalSlides}
            comparison={comparison}
            comparisonLoading={comparisonLoading}
            onOpenTrust={() => setTrustOpen(true)}
            onShare={handleShare}
            onDownloadCard={handleDownloadCard}
          />
        </section>
      </div>

      {/* Floating Toast Notification */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          class="pointer-events-none fixed inset-x-0 bottom-[max(1.25rem,env(safe-area-inset-bottom))] z-50 flex justify-center px-4"
        >
          <div class="rounded-full border border-emerald-400/40 bg-slate-950/92 px-4 py-2 text-xs font-medium text-emerald-200 shadow-2xl backdrop-blur-xl">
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
