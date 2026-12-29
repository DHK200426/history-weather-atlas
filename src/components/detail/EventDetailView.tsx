import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { HistoricalEvent, Locale } from '@/types/event';
import { getMessages, buildDayPath, buildEventPath } from '@/i18n';
import { SkyBackdrop, getTimeOfDayBadge, resolveSkyPlate } from '@/components/sky/SkyBackdrop';
import { getWeatherEmoji } from '@/lib/theme';
import { useThemeMode } from '@/lib/theme-mode';
import { TrustDrawer } from '@/components/detail/TrustDrawer';
import { EventStoryPanel } from '@/components/detail/EventStoryPanel';
import { FeedbackModal } from '@/components/layout/FeedbackModal';
import { downloadEventCardPng } from '@/lib/card-export';
import { computeMoonPhase, parseLocalNightHour } from '@/lib/moon-phase';
import { isFiniteNumber, toSafeExternalUrl, toSafeImageUrl } from '@/lib/safe-url';
import { useFocusTrap } from '@/lib/use-focus-trap';
import {
  fetchComparisonWeather,
  getHistoricalNumericTemp,
  type ComparisonWeatherResult,
} from '@/lib/weather-compare';
import { getRelatedEvents, type RelatedEvent } from '@/lib/related';

export interface EventDetailViewProps {
  event: HistoricalEvent;
  locale?: Locale;
  transitionPhase?: 'enter' | 'exit';
  onClose?: () => void;
  onTrustOpenChange?: (open: boolean) => void;
  backHref?: string;
}

type SlideKey = 'weather' | 'photo' | 'story';

interface MetricItem {
  key: string;
  label: string;
  value: string;
  accent?: boolean;
  delta?: number | null;
}

function stripPhotoConfirmTag(text?: string | null): string {
  if (!text) return '';
  return text
    .replace(/\(\s*확정\s*,\s*/g, '(')
    .replace(/\s*,\s*확정\s*\)/g, ')')
    .replace(/\s*\(\s*확정\s*\)/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/**
 * Convert a Wikimedia Commons original/thumb URL into a safely-sized /thumb/ URL (e.g. 960px)
 * so the photo slide doesn't download a multi-MB original. Returns null when the URL is not a
 * recognizable Wikimedia upload URL (caller then falls back to the original safe URL).
 */
function toWikimediaThumbUrl(
  raw: string | null | undefined,
  width = 960,
): string | null {
  const safe = toSafeImageUrl(raw);
  if (!safe) return null;
  let url: URL;
  try {
    url = new URL(safe);
  } catch {
    return null;
  }
  if (url.hostname !== 'upload.wikimedia.org') return null;

  const thumbMatch = url.pathname.match(
    /^(\/wikipedia\/[^/]+\/thumb\/[0-9a-f]\/[0-9a-f]{2}\/[^/]+)\/\d+px-([^/]+)$/,
  );
  if (thumbMatch) {
    const existing = Number(url.pathname.match(/\/(\d+)px-/)?.[1] ?? '0');
    if (existing > 0 && existing <= width) return `https://${url.hostname}${url.pathname}`;
    return `https://${url.hostname}${thumbMatch[1]}/${width}px-${thumbMatch[2]}`;
  }

  const origMatch = url.pathname.match(
    /^(\/wikipedia\/[^/]+)\/([0-9a-f])\/([0-9a-f]{2})\/([^/]+)$/,
  );
  if (origMatch) {
    const [, prefix, h1, h2, fileName] = origMatch;
    const ext = (fileName.split('.').pop() || '').toLowerCase();
    const thumbName =
      ext === 'tif' || ext === 'tiff'
        ? `${fileName}.jpg`
        : ext === 'svg'
          ? `${fileName}.png`
          : fileName;
    return `https://${url.hostname}${prefix}/thumb/${h1}/${h2}/${fileName}/${width}px-${thumbName}`;
  }

  return null;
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

export function EventDetailView({
  event,
  locale = 'ko',
  transitionPhase = 'enter',
  onClose,
  onTrustOpenChange,
  backHref,
}: EventDetailViewProps) {
  const t = getMessages(locale);
  const { theme, toggleTheme } = useThemeMode();

  const [slideIndex, setSlideIndex] = useState(0);
  const [dragX, setDragX] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [trustOpen, setTrustOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [photoStage, setPhotoStage] = useState<'thumb' | 'full' | 'failed'>('thumb');
  const [toast, setToast] = useState<{
    message: string;
    kind: 'success' | 'loading' | 'error';
  } | null>(null);
  const [comparison, setComparison] = useState<ComparisonWeatherResult | null>(null);
  const [comparisonLoading, setComparisonLoading] = useState(true);
  const [relatedEvents, setRelatedEvents] = useState<RelatedEvent[]>([]);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const pointerStartRef = useRef<{ x: number; y: number; time: number; id: number } | null>(null);
  const lastPointerXRef = useRef(0);
  const wasDraggedRef = useRef(false);
  const capturedElRef = useRef<HTMLElement | null>(null);
  const axisRef = useRef<'none' | 'x' | 'y'>('none');
  const slideRefs = useRef<Record<string, HTMLElement | null>>({});
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const didMountRef = useRef(false);
  const focusFromTabRef = useRef(false);

  useFocusTrap(Boolean(onClose) && transitionPhase === 'enter', rootRef);

  useEffect(() => {
    onTrustOpenChange?.(trustOpen);
  }, [trustOpen, onTrustOpenChange]);

  useEffect(() => () => {
    onTrustOpenChange?.(false);
  }, [onTrustOpenChange]);

  const sensitive = Boolean(event.sensitive);
  const plate = resolveSkyPlate(
    sensitive ? 'cloud-cold' : event.card_tone,
    event.weather.condition_code,
    event.era,
    event.time_of_day,
  );
  const timeBadge = getTimeOfDayBadge(event.time_of_day);
  const isNightSky =
    event.time_of_day === 'night' || (!event.time_of_day && event.card_tone === 'drizzle-night');
  const moonPhase = useMemo(() => {
    if (!isNightSky) return null;
    return computeMoonPhase({
      solarYear: event.solar_year,
      mmdd: event.mmdd,
      lat: event.location.lat,
      lng: event.location.lng,
      localHour: parseLocalNightHour(event.local_time_label),
    });
  }, [
    isNightSky,
    event.solar_year,
    event.mmdd,
    event.location.lat,
    event.location.lng,
    event.local_time_label,
  ]);
  const isDocumentary = event.weather.measurement === 'documentary';
  const primaryTemp = formatPrimaryTemp(event);
  const resolvedBackHref = backHref ?? buildDayPath(event.mmdd, locale);

  const photo = event.archivalPhoto ?? null;
  const safeFullUrl = toSafeImageUrl(photo?.url);
  // Prefer a 960px-class Wikimedia thumbnail (derived from the stored thumb/original URL);
  // on error we escalate to the original `url`, then give up.
  const safeThumbUrl =
    toWikimediaThumbUrl(photo?.thumbUrl, 960) ??
    toWikimediaThumbUrl(photo?.url, 960) ??
    toSafeImageUrl(photo?.thumbUrl) ??
    safeFullUrl;
  const safePhotoPageUrl = toSafeExternalUrl(photo?.pageUrl);
  const activePhotoSrc =
    photoStage === 'thumb'
      ? safeThumbUrl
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
  const storySlideIdx = slides.findIndex((s) => s.key === 'story');
  const photoSlideIdx = slides.findIndex((s) => s.key === 'photo');
  const storyActive = safeIndex === storySlideIdx;

  useEffect(() => {
    setPhotoStage('thumb');
    setSlideIndex(0);
    setDragX(0);
    setIsDragging(false);
    setTrustOpen(false);
    setFeedbackOpen(false);
  }, [event.id, event.archivalPhoto?.thumbUrl, event.archivalPhoto?.url]);

  useEffect(() => {
    if (slideIndex >= totalSlides) {
      setSlideIndex(Math.max(0, totalSlides - 1));
    }
  }, [slideIndex, totalSlides]);

  // Synchronize `inert` on off-screen slides & move focus cleanly on slide change
  useEffect(() => {
    slides.forEach((s, idx) => {
      const el = slideRefs.current[s.key] as (HTMLElement & { inert?: boolean }) | null;
      if (!el) return;
      const inactive = idx !== safeIndex;
      el.inert = inactive;
      if (inactive) {
        el.setAttribute('inert', '');
      } else {
        el.removeAttribute('inert');
      }
    });

    if (didMountRef.current) {
      if (focusFromTabRef.current) {
        // Keyboard tab switch (ArrowLeft/Right/Home/End): keep focus on the new tab button
        focusFromTabRef.current = false;
      } else {
        const activeKey = slides[safeIndex]?.key;
        const activeEl = activeKey ? slideRefs.current[activeKey] : null;
        activeEl?.focus({ preventScroll: true });
      }
    } else {
      didMountRef.current = true;
      focusFromTabRef.current = false;
    }
  }, [safeIndex, slides]);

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

  // Related events are only needed on the (last) story slide — load the tiny per-event
  // related file lazily when the user actually opens it instead of on every detail open.
  useEffect(() => {
    setRelatedEvents([]);
  }, [event.id]);

  useEffect(() => {
    if (!storyActive) return;
    let cancelled = false;
    void getRelatedEvents(event.id, locale).then((items) => {
      if (!cancelled) setRelatedEvents(items);
    });
    return () => {
      cancelled = true;
    };
  }, [event.id, locale, storyActive]);

  const goToSlide = (next: number) => {
    setSlideIndex(Math.max(0, Math.min(totalSlides - 1, next)));
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (trustOpen || feedbackOpen) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }
      if (e.key === 'Escape' && onClose) {
        if (e.defaultPrevented) return;
        e.preventDefault();
        onClose();
      } else if (e.altKey || e.ctrlKey || e.metaKey) {
        return;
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
  }, [onClose, trustOpen, feedbackOpen, totalSlides]);

  // iOS Safari 보강: 수평 스와이프 의도 감지 시 네이티브 팬 억제(수직 스크롤 유지)
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;

    let touchStart: { x: number; y: number; axis: 'none' | 'x' | 'y' } | null = null;

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) {
        touchStart = null;
        return;
      }
      const target = e.target as HTMLElement | null;
      if (target?.closest('button, input, textarea, select, [contenteditable="true"]')) {
        touchStart = null;
        return;
      }
      const t0 = e.touches[0];
      touchStart = { x: t0.clientX, y: t0.clientY, axis: 'none' };
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!touchStart || e.touches.length !== 1) return;
      const t0 = e.touches[0];
      const dx = t0.clientX - touchStart.x;
      const dy = t0.clientY - touchStart.y;

      if (touchStart.axis === 'none') {
        if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
        touchStart.axis = Math.abs(dx) > Math.abs(dy) * 1.15 ? 'x' : 'y';
      }

      if (touchStart.axis === 'x' && e.cancelable) {
        e.preventDefault();
      }
    };

    const onTouchEnd = () => {
      touchStart = null;
    };

    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchEnd, { passive: true });
    el.addEventListener('touchcancel', onTouchEnd, { passive: true });
    return () => {
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('touchcancel', onTouchEnd);
    };
  }, []);

  const handlePointerDown = (e: PointerEvent) => {
    // Enable swipe navigation only for touch pointers so desktop mouse drags select/copy editorial text cleanly
    if (e.pointerType !== 'touch') return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, input, textarea, select, [contenteditable="true"]')) return;
    pointerStartRef.current = { x: e.clientX, y: e.clientY, time: Date.now(), id: e.pointerId };
    lastPointerXRef.current = e.clientX;
    wasDraggedRef.current = false;
    capturedElRef.current = null;
    axisRef.current = 'none';
  };

  const handlePointerMove = (e: PointerEvent) => {
    const start = pointerStartRef.current;
    if (!start || start.id !== e.pointerId) return;

    lastPointerXRef.current = e.clientX;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;

    if (axisRef.current === 'none') {
      if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
      if (Math.abs(dx) > Math.abs(dy) * 1.15) {
        axisRef.current = 'x';
        wasDraggedRef.current = true;
        setIsDragging(true);
        const el = e.currentTarget as HTMLElement | null;
        if (el && typeof el.setPointerCapture === 'function') {
          try {
            el.setPointerCapture(e.pointerId);
            capturedElRef.current = el;
          } catch {
            // Ignore capture failure on synthetic events
          }
        }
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

    if (capturedElRef.current && typeof capturedElRef.current.releasePointerCapture === 'function') {
      try {
        if (capturedElRef.current.hasPointerCapture(e.pointerId)) {
          capturedElRef.current.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore release errors
      }
    }
    capturedElRef.current = null;

    const dragged = wasDraggedRef.current;

    if (e.type === 'pointercancel') {
      pointerStartRef.current = null;
      axisRef.current = 'none';
      setIsDragging(false);
      setDragX(0);
      if (dragged) {
        window.setTimeout(() => {
          wasDraggedRef.current = false;
        }, 60);
      }
      return;
    }

    if (axisRef.current === 'x') {
      const dx = lastPointerXRef.current - start.x;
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
    if (dragged) {
      window.setTimeout(() => {
        wasDraggedRef.current = false;
      }, 60);
    }
  };

  const showToast = (message: string, kind: 'success' | 'loading' | 'error' = 'success') => {
    setToast({ message, kind });
    window.setTimeout(
      () => setToast((cur) => (cur && cur.message === message && cur.kind === kind ? null : cur)),
      kind === 'error' ? 3200 : 2500,
    );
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
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') return;
        // Fallback to clipboard copy
      }
    }
    try {
      await navigator.clipboard.writeText(shareUrl);
      showToast('링크를 복사했어요', 'success');
    } catch {
      showToast('클립보드 복사를 지원하지 않는 환경입니다', 'error');
    }
  };

  const handleDownloadCard = async () => {
    try {
      showToast('공유 카드를 생성하는 중…', 'loading');
      await downloadEventCardPng(event);
      showToast('공유 카드 PNG를 저장했어요', 'success');
    } catch {
      showToast('카드 이미지를 생성하지 못했습니다', 'error');
    }
  };

  // Dynamic 1/2/3-column metric items (omits empty/missing fields instead of showing giant "—")
  const metricItems = useMemo<MetricItem[]>(() => {
    const list: MetricItem[] = [];
    if (isDocumentary) {
      list.push({
        key: 'type',
        label: '유형',
        value: event.weather.grade === 'S' ? '직접 관측' : '정성 사료',
      });
      list.push({
        key: 'record',
        label: '기록',
        value: `${event.weather.hanja_seal ? `${event.weather.hanja_seal} · ` : ''}${event.weather.label}`,
      });
      if (comparison && isFiniteNumber(comparison.tempMeanC)) {
        list.push({
          key: 'compare',
          label: '오늘 비교',
          value: `${comparison.tempMeanC.toFixed(1)}°C`,
          accent: true,
        });
      }
      return list;
    }

    if (isFiniteNumber(event.weather.precip_mm)) {
      list.push({
        key: 'precip',
        label: t.weather.precip,
        value: `${event.weather.precip_mm.toFixed(1)}mm`,
      });
    }
    if (isFiniteNumber(event.weather.wind_kmh_max)) {
      list.push({
        key: 'wind',
        label: t.weather.windMax,
        value: `${event.weather.wind_kmh_max.toFixed(1)}km/h`,
      });
    } else if (isFiniteNumber(event.weather.station_distance_km)) {
      list.push({
        key: 'dist',
        label: '관측 거리',
        value: `${event.weather.station_distance_km}km`,
      });
    }

    const compareLabel =
      comparison?.mode === 'today'
        ? '오늘'
        : comparison?.mode === 'this-year'
          ? '올해'
          : comparison?.mode === 'last-year'
            ? '작년'
            : '비교';
    if (comparison && isFiniteNumber(comparison.tempMeanC)) {
      const histTemp = getHistoricalNumericTemp(event);
      const diff = isFiniteNumber(histTemp)
        ? Number((comparison.tempMeanC - histTemp).toFixed(1))
        : null;
      list.push({
        key: 'compare',
        label: compareLabel,
        value: `${comparison.tempMeanC.toFixed(1)}°`,
        accent: true,
        delta: diff,
      });
    } else if (comparisonLoading) {
      list.push({
        key: 'compare',
        label: compareLabel,
        value: '…',
        accent: true,
      });
    }

    return list;
  }, [event, isDocumentary, comparison, comparisonLoading, t.weather.precip, t.weather.windMax]);

  const viewportW = typeof window !== 'undefined' ? Math.max(320, window.innerWidth) : 1000;
  const liveSlidePos = Math.max(0, Math.min(totalSlides - 1, safeIndex - dragX / viewportW));
  const blurProgress = Math.max(0, Math.min(1, liveSlidePos));
  // Mount the photo <img> only when the photo slide is active (or the user is dragging toward it),
  // so hidden off-screen slides never trigger full-size Wikimedia downloads on detail open.
  const photoNeedsImage =
    hasPhotoSlide &&
    photoSlideIdx >= 0 &&
    (safeIndex === photoSlideIdx ||
      (safeIndex === photoSlideIdx - 1 && dragX < -Math.min(96, viewportW * 0.14)));

  const metricsGridClass =
    metricItems.length >= 3
      ? 'grid-cols-3'
      : metricItems.length === 2
        ? 'grid-cols-2'
        : 'grid-cols-1';

  return (
    <div
      ref={rootRef}
      class={`${
        onClose
          ? 'fixed inset-0 z-[70] flex flex-col overflow-hidden bg-[var(--hwa-bg)] text-[var(--hwa-text)]'
          : 'relative flex h-dvh flex-col overflow-hidden bg-[var(--hwa-bg)] text-[var(--hwa-text)]'
      } ${transitionPhase === 'exit' ? 'hwa-page-out' : 'hwa-page-in'}`}
      role={onClose ? 'dialog' : undefined}
      aria-modal={onClose ? 'true' : undefined}
      aria-label={event.title}
    >
      {/* Crisp atmospheric sky backdrop */}
      <SkyBackdrop
        tone={event.card_tone}
        conditionCode={event.weather.condition_code}
        era={event.era}
        timeOfDay={event.time_of_day}
        moonPhase={moonPhase}
        blurProgress={blurProgress}
        paused={trustOpen}
      />

      {/* 360px-safe Liquid Glass Top Header with Sliding Segmented Tabs */}
      <header class="relative z-20 mx-auto flex w-full max-w-4xl shrink-0 items-center justify-between gap-2 px-3 pt-[max(0.85rem,env(safe-area-inset-top))] pb-2 sm:px-8 sm:pt-4">
        {onClose ? (
          <button
            type="button"
            onClick={onClose}
            class="hwa-liquid-glass relative inline-flex h-9 w-9 shrink-0 items-center justify-center gap-1.5 rounded-full text-xs font-semibold text-[var(--hwa-text)] transition after:absolute after:-inset-1 hover:border-[var(--hwa-border-strong)] sm:h-10 sm:w-auto sm:px-4"
            aria-label="지도로 돌아가기"
            title="지도"
          >
            <span aria-hidden="true">←</span>
            <span class="hidden sm:inline">지도</span>
          </button>
        ) : (
          <a
            href={resolvedBackHref}
            class="hwa-liquid-glass relative inline-flex h-9 w-9 shrink-0 items-center justify-center gap-1.5 rounded-full text-xs font-semibold text-[var(--hwa-text)] transition after:absolute after:-inset-1 hover:border-[var(--hwa-border-strong)] sm:h-10 sm:w-auto sm:px-4"
            aria-label="지도로 돌아가기"
            title="지도"
          >
            <span aria-hidden="true">←</span>
            <span class="hidden sm:inline">지도</span>
          </a>
        )}

        {/* Sliding Segmented Control Tabs */}
        <nav
          class="hwa-liquid-glass relative flex h-9 flex-1 items-center justify-center rounded-full sm:h-10 sm:flex-none"
          role="tablist"
          aria-label="상세 슬라이드 전환"
        >
          <div
            class="relative grid w-full sm:w-auto"
            style={{ gridTemplateColumns: `repeat(${totalSlides}, minmax(0, 1fr))` }}
          >
            {/* Sliding active pill indicator */}
            <span
              aria-hidden="true"
              class="pointer-events-none absolute inset-y-0 left-0 rounded-full bg-[var(--hwa-chip-active-bg)] shadow-sm transition-transform duration-[180ms] ease-[cubic-bezier(0.22,1,0.36,1)]"
              style={{
                width: `${100 / totalSlides}%`,
                transform: `translate3d(${safeIndex * 100}%, 0, 0)`,
              }}
            />
            {slides.map((s, idx) => {
              const active = idx === safeIndex;
              return (
                <button
                  key={s.key}
                  ref={(el) => {
                    tabRefs.current[idx] = el;
                  }}
                  id={`hwa-tab-${s.key}`}
                  type="button"
                  role="tab"
                  tabIndex={active ? 0 : -1}
                  aria-selected={active}
                  aria-controls={`hwa-panel-${s.key}`}
                  onClick={() => goToSlide(idx)}
                  onKeyDown={(e) => {
                    let nextIdx: number | null = null;
                    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % totalSlides;
                    else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + totalSlides) % totalSlides;
                    else if (e.key === 'Home') nextIdx = 0;
                    else if (e.key === 'End') nextIdx = totalSlides - 1;
                    if (nextIdx !== null) {
                      e.preventDefault();
                      e.stopPropagation();
                      if (nextIdx !== safeIndex) {
                        focusFromTabRef.current = true;
                      }
                      goToSlide(nextIdx);
                      tabRefs.current[nextIdx]?.focus({ preventScroll: true });
                    }
                  }}
                  class={`relative z-10 inline-flex h-9 items-center justify-center whitespace-nowrap rounded-full px-2.5 text-xs font-semibold transition-colors duration-200 after:absolute after:-inset-y-1 after:inset-x-0 sm:h-10 sm:px-4 ${
                    active
                      ? 'text-[var(--hwa-chip-active-text)]'
                      : 'text-[var(--hwa-text-secondary)] hover:text-[var(--hwa-text)]'
                  }`}
                >
                  {s.label}
                </button>
              );
            })}
          </div>
        </nav>

        <div class="flex shrink-0 items-center gap-1 sm:gap-1.5">
          <button
            type="button"
            onClick={() => setTrustOpen(true)}
            class="hwa-liquid-glass relative inline-flex h-9 w-9 items-center justify-center gap-1 rounded-full text-xs font-semibold text-[var(--hwa-text)] transition after:absolute after:-inset-1 hover:border-[var(--hwa-border-strong)] sm:h-10 sm:w-auto sm:px-3.5"
            title={t.detail.openTrustDrawer}
            aria-label={t.detail.openTrustDrawer}
          >
            <span class="hidden sm:inline">출처</span>
            <svg
              class="h-4 w-4 sm:hidden"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <circle cx="12" cy="12" r="9" />
              <line x1="12" y1="16" x2="12" y2="12" />
              <line x1="12" y1="8" x2="12.01" y2="8" />
            </svg>
            <span class="hidden text-[var(--hwa-text-muted)] sm:inline" aria-hidden="true">ⓘ</span>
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

      {/* Screen reader live announcement for active slide */}
      <div class="sr-only" aria-live="polite" aria-atomic="true">
        {slides[safeIndex]?.label} ({safeIndex + 1}/{totalSlides})
      </div>

      {/* Horizontal Slide Viewport */}
      <div
        ref={viewportRef}
        class={`relative z-10 min-h-0 flex-1 overflow-hidden ${isDragging ? 'cursor-grabbing' : ''}`}
        style={{ touchAction: 'pan-y' }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishPointerDrag}
        onPointerCancel={finishPointerDrag}
        onClickCapture={(e) => {
          if (wasDraggedRef.current) {
            e.preventDefault();
            e.stopPropagation();
            wasDraggedRef.current = false;
          }
        }}
      >
        {/* Flanking Prev/Next Slide Arrows (Desktop/Tablet) */}
        {safeIndex > 0 && (
          <button
            type="button"
            onClick={() => goToSlide(safeIndex - 1)}
            class="hwa-liquid-glass fixed top-1/2 left-4 z-30 hidden h-12 w-12 -translate-y-1/2 items-center justify-center rounded-full text-[var(--hwa-text)] transition hover:scale-105 hover:border-[var(--hwa-border-strong)] md:flex lg:left-6"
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
            class="hwa-liquid-glass fixed top-1/2 right-4 z-30 hidden h-12 w-12 -translate-y-1/2 items-center justify-center rounded-full text-[var(--hwa-text)] transition hover:scale-105 hover:border-[var(--hwa-border-strong)] md:flex lg:right-6"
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
            transition: isDragging ? 'none' : 'transform 0.24s cubic-bezier(0.22, 1, 0.36, 1)',
            willChange: 'transform',
          }}
        >
          {/* SLIDE 1: Weather Cover */}
          <section
            id="hwa-panel-weather"
            role="tabpanel"
            aria-labelledby="hwa-tab-weather"
            ref={(el) => {
              slideRefs.current.weather = el;
            }}
            tabIndex={-1}
            class="hwa-detail-slide h-full w-full shrink-0 overflow-y-auto overscroll-contain focus:outline-none"
            aria-hidden={safeIndex !== 0}
          >
            <div class="mx-auto flex min-h-full max-w-3xl flex-col justify-center px-5 py-6 pb-[max(2rem,env(safe-area-inset-bottom))] sm:px-8">
              <div class="space-y-6">
                <p class="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-semibold tabular-nums text-white/95 drop-shadow-[0_1px_3px_rgba(0,0,0,0.65)]">
                  <span>{event.display_date}</span>
                  {(event.local_time_label || timeBadge) && (
                    <>
                      <span class="text-white/60">·</span>
                      <span>{event.local_time_label ?? timeBadge?.label}</span>
                    </>
                  )}
                  <span class="text-white/60">·</span>
                  <span>{event.location.name}</span>
                  {moonPhase && (
                    <>
                      <span class="text-white/60">·</span>
                      <span title={`월령 ${moonPhase.ageDays}일 · 밝기 ${moonPhase.illuminationPct}%`}>
                        {moonPhase.emoji} {moonPhase.nameKo} ({moonPhase.illuminationPct}%)
                      </span>
                    </>
                  )}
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
                        <p class="text-xs font-medium tabular-nums text-white/95 drop-shadow-[0_1px_3px_rgba(0,0,0,0.55)]">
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
                  <p class="max-w-2xl break-keep text-[15px] font-normal leading-[1.68] text-white drop-shadow-[0_2px_8px_rgba(0,0,0,0.6)] sm:text-[17px]">
                    {event.whyThisDaySky || event.one_liner}
                  </p>
                </div>

                {/* Dynamic 1/2/3-column metric strip (only renders populated metrics) */}
                {metricItems.length > 0 && (
                  <div class={`grid ${metricsGridClass} divide-x divide-white/18 border-t border-white/18 pt-5`}>
                    {metricItems.map((item, idx) => (
                      <div
                        key={item.key}
                        class={`min-w-0 ${
                          idx === 0
                            ? 'pr-3 sm:pr-5'
                            : idx === metricItems.length - 1
                              ? 'pl-3 sm:pl-5'
                              : 'px-3 sm:px-5'
                        }`}
                      >
                        <p
                          class={`truncate text-[11px] font-medium drop-shadow-[0_1px_3px_rgba(0,0,0,0.5)] ${
                            item.accent ? 'text-sky-100' : 'text-white/85'
                          }`}
                        >
                          {item.label}
                        </p>
                        <p class="mt-1 truncate text-base font-bold tabular-nums text-white sm:text-lg">
                          {item.value}
                          {isFiniteNumber(item.delta) && Math.abs(item.delta) >= 0.2 && (
                            <span
                              class={`ml-1 text-xs font-bold drop-shadow-[0_1px_3px_rgba(0,0,0,0.6)] ${
                                item.delta > 0 ? 'text-amber-200' : 'text-sky-100'
                              }`}
                            >
                              {item.delta > 0 ? `+${item.delta.toFixed(1)}` : item.delta.toFixed(1)}
                            </span>
                          )}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </section>

          {/* SLIDE 2 (Optional): Archival Photograph Gallery */}
          {hasPhotoSlide && photo && activePhotoSrc && (
            <section
              id="hwa-panel-photo"
              role="tabpanel"
              aria-labelledby="hwa-tab-photo"
              ref={(el) => {
                slideRefs.current.photo = el;
              }}
              tabIndex={-1}
              class="hwa-detail-slide h-full w-full shrink-0 overflow-y-auto overscroll-contain focus:outline-none"
              aria-hidden={safeIndex !== photoSlideIdx}
            >
              <div class="mx-auto flex min-h-full max-w-3xl flex-col justify-center px-4 py-6 pb-[max(2rem,env(safe-area-inset-bottom))] sm:px-8">
                <figure class="hwa-liquid-sheet rounded-[28px] p-4 sm:p-5">
                  {photoNeedsImage ? (
                    safePhotoPageUrl ? (
                      <a
                        href={safePhotoPageUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        draggable={false}
                        class="block min-h-[38dvh] overflow-hidden rounded-[18px] bg-slate-950/50"
                      >
                        <img
                          src={activePhotoSrc}
                          alt={photo.captionKo || event.title}
                          loading="eager"
                          decoding="async"
                          draggable={false}
                          referrerPolicy="no-referrer"
                          onError={handlePhotoError}
                          class="max-h-[60dvh] w-full bg-slate-950/40 object-contain"
                        />
                      </a>
                    ) : (
                      <div class="min-h-[38dvh] overflow-hidden rounded-[18px] bg-slate-950/50">
                        <img
                          src={activePhotoSrc}
                          alt={photo.captionKo || event.title}
                          loading="eager"
                          decoding="async"
                          draggable={false}
                          referrerPolicy="no-referrer"
                          onError={handlePhotoError}
                          class="max-h-[60dvh] w-full bg-slate-950/40 object-contain"
                        />
                      </div>
                    )
                  ) : (
                    <div
                      aria-hidden="true"
                      class="h-[38dvh] w-full rounded-[18px] bg-slate-950/25"
                    />
                  )}

                  <figcaption class="mt-4 space-y-1.5 px-1">
                    <div class="flex flex-wrap items-center gap-2 text-xs">
                      {photo.dateLabel && stripPhotoConfirmTag(photo.dateLabel) && (
                        <span class="font-bold tabular-nums text-[var(--hwa-accent-text)]">
                          {stripPhotoConfirmTag(photo.dateLabel)}
                        </span>
                      )}
                      <span class="break-keep font-medium text-[var(--hwa-text)]">
                        {stripPhotoConfirmTag(photo.captionKo) || event.title}
                      </span>
                    </div>
                    <p class="text-[11px] text-[var(--hwa-text-muted)]">
                      {safePhotoPageUrl ? (
                        <a
                          href={safePhotoPageUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          class="underline underline-offset-4 hover:text-[var(--hwa-text)]"
                        >
                          {photo.credit || 'Wikimedia Commons'} · {photo.license || 'Public Domain'}
                          <span class="whitespace-nowrap" aria-hidden="true">&nbsp;↗</span>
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
            id="hwa-panel-story"
            role="tabpanel"
            aria-labelledby="hwa-tab-story"
            ref={(el) => {
              slideRefs.current.story = el;
            }}
            tabIndex={-1}
            class="hwa-detail-slide h-full w-full shrink-0 overflow-y-auto overscroll-contain focus:outline-none"
            aria-hidden={safeIndex !== storySlideIdx}
          >
            <EventStoryPanel
              event={event}
              locale={locale}
              comparison={comparison}
              comparisonLoading={comparisonLoading}
              relatedEvents={relatedEvents}
              onShare={handleShare}
              onDownloadCard={handleDownloadCard}
              onFeedback={() => setFeedbackOpen(true)}
            />
          </section>
        </div>
      </div>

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

      <TrustDrawer
        event={trustOpen ? event : null}
        locale={locale}
        onClose={() => setTrustOpen(false)}
      />

      <FeedbackModal
        open={feedbackOpen}
        locale={locale}
        defaultKind="wrong_event"
        context={{
          eventId: event.id,
          eventTitle: event.title,
          dateLabel: event.display_date,
        }}
        onClose={() => setFeedbackOpen(false)}
      />
    </div>
  );
}
