import { useEffect, useRef, useState } from 'preact/hooks';
import type { HistoricalEvent, Locale } from '@/types/event';
import { getMessages } from '@/i18n';
import { getWeatherEmoji } from '@/lib/theme';
import { isFiniteNumber } from '@/lib/safe-url';

export interface PeekCarouselProps {
  events: HistoricalEvent[];
  activeEventId: string | null;
  loading?: boolean;
  locale?: Locale;
  onSelectEvent: (eventId: string) => void;
  onOpenEvent: (event: HistoricalEvent) => void;
  onOpenTrust: (event: HistoricalEvent) => void;
}

function formatCompactPeekTemp(ev: HistoricalEvent): string | null {
  const { weather } = ev;
  if (!weather || weather.measurement === 'documentary') return null;
  if (isFiniteNumber(weather.temp_c)) return `${weather.temp_c.toFixed(1)}°`;
  if (isFiniteNumber(weather.temp_min_c) && isFiniteNumber(weather.temp_max_c)) {
    return `${weather.temp_min_c.toFixed(0)}°~${weather.temp_max_c.toFixed(0)}°`;
  }
  if (isFiniteNumber(weather.temp_max_c)) return `${weather.temp_max_c.toFixed(1)}°`;
  if (isFiniteNumber(weather.temp_min_c)) return `${weather.temp_min_c.toFixed(1)}°`;
  return null;
}

export function PeekCarousel({
  events,
  activeEventId,
  loading = false,
  locale = 'ko',
  onSelectEvent,
  onOpenEvent,
  onOpenTrust,
}: PeekCarouselProps) {
  const t = getMessages(locale);
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const cardRefs = useRef<Record<string, HTMLElement | null>>({});
  const scrollTimerRef = useRef<number | null>(null);
  const programmaticRef = useRef(false);
  const [collapsed, setCollapsed] = useState(false);

  const activeIndex = Math.max(
    0,
    events.findIndex((e) => e.id === activeEventId),
  );
  const activeEvent = events[activeIndex] ?? events[0] ?? null;

  useEffect(() => {
    if (!activeEventId || collapsed) return;
    const card = cardRefs.current[activeEventId];
    if (!card) return;
    programmaticRef.current = true;
    card.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    const timer = window.setTimeout(() => {
      programmaticRef.current = false;
    }, 480);
    return () => window.clearTimeout(timer);
  }, [activeEventId, events.length, collapsed]);

  const handleScroll = () => {
    if (programmaticRef.current) return;
    if (scrollTimerRef.current) window.clearTimeout(scrollTimerRef.current);

    scrollTimerRef.current = window.setTimeout(() => {
      const scroller = scrollerRef.current;
      if (!scroller) return;
      const centerX = scroller.scrollLeft + scroller.clientWidth / 2;

      let closestId: string | null = null;
      let minDist = Number.POSITIVE_INFINITY;
      for (const ev of events) {
        const el = cardRefs.current[ev.id];
        if (!el) continue;
        const cardCenter = el.offsetLeft + el.offsetWidth / 2;
        const dist = Math.abs(cardCenter - centerX);
        if (dist < minDist) {
          minDist = dist;
          closestId = ev.id;
        }
      }
      if (closestId && closestId !== activeEventId) {
        onSelectEvent(closestId);
      }
    }, 120);
  };

  const stepCard = (delta: -1 | 1) => {
    if (events.length === 0) return;
    const nextIdx = (activeIndex + delta + events.length) % events.length;
    onSelectEvent(events[nextIdx].id);
  };

  if (loading && events.length === 0) {
    return (
      <div class="pointer-events-none fixed inset-x-0 bottom-0 z-20 px-3 pb-[max(0.65rem,env(safe-area-inset-bottom))] sm:px-4 sm:pb-4">
        <div class="mx-auto w-full max-w-[360px] animate-pulse rounded-2xl border border-slate-700/60 bg-[#0b101b]/88 p-3 backdrop-blur-xl sm:max-w-[400px] sm:p-4">
          <div class="h-3 w-32 rounded bg-slate-800" />
          <div class="mt-2 h-4 w-48 rounded bg-slate-700/80" />
          <div class="mt-2.5 flex items-center justify-between">
            <div class="h-6 w-20 rounded bg-slate-800" />
            <div class="h-7 w-16 rounded-full bg-slate-800" />
          </div>
        </div>
      </div>
    );
  }

  if (events.length === 0 || !activeEvent) return null;

  // Ultra-slim collapsed bar so mobile users can inspect almost 100% of the map freely
  if (collapsed) {
    const isDoc = activeEvent.weather.measurement === 'documentary';
    const compactTemp = formatCompactPeekTemp(activeEvent);
    return (
      <div class="pointer-events-none fixed inset-x-0 bottom-0 z-20 px-3 pb-[max(0.6rem,env(safe-area-inset-bottom))] sm:px-6 sm:pb-4">
        <div class="pointer-events-auto mx-auto flex max-w-[420px] items-center justify-between gap-2 rounded-full border border-slate-700/80 bg-[#0c1322]/94 px-3.5 py-2 shadow-[0_10px_30px_rgba(0,0,0,0.65)] backdrop-blur-xl">
          <button
            type="button"
            onClick={() => setCollapsed(false)}
            class="flex min-w-0 flex-1 items-center gap-2 text-left"
          >
            <span class="shrink-0 text-sm leading-none" aria-hidden="true">
              {getWeatherEmoji(activeEvent.weather.condition_code)}
            </span>
            <span class="min-w-0 flex-1 truncate text-xs font-medium text-white">
              {activeEvent.title}
            </span>
            <span class="shrink-0 whitespace-nowrap font-mono text-xs tabular-nums text-sky-200">
              {isDoc ? activeEvent.weather.label : (compactTemp ?? activeEvent.weather.label)}
            </span>
          </button>

          {events.length > 1 && (
            <div class="flex shrink-0 items-center gap-0.5">
              <button
                type="button"
                onClick={() => stepCard(-1)}
                class="flex h-7 w-7 items-center justify-center rounded-full text-sm text-slate-300 hover:bg-slate-800 hover:text-white"
                aria-label="이전 사건"
              >
                ‹
              </button>
              <span class="font-mono text-[10px] tabular-nums text-slate-400">
                {activeIndex + 1}/{events.length}
              </span>
              <button
                type="button"
                onClick={() => stepCard(1)}
                class="flex h-7 w-7 items-center justify-center rounded-full text-sm text-slate-300 hover:bg-slate-800 hover:text-white"
                aria-label="다음 사건"
              >
                ›
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => setCollapsed(false)}
            class="shrink-0 whitespace-nowrap rounded-full border border-slate-600/80 bg-slate-900/90 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:text-white"
            aria-label="카드 펼치기"
          >
            펼치기 ⌃
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      class={`pointer-events-none fixed inset-x-0 bottom-0 z-20 pb-[max(0.55rem,env(safe-area-inset-bottom))] transition-opacity duration-200 sm:pb-4 ${
        loading ? 'opacity-65' : 'opacity-100'
      }`}
    >
      {/* Compact controls bar: event switcher (visible on mobile + desktop) & collapse toggle */}
      <div class="mx-auto mb-1.5 flex max-w-5xl items-center justify-between gap-2 px-3 sm:mb-2 sm:px-6">
        <span class="pointer-events-auto hidden rounded-full border border-slate-700/70 bg-slate-950/78 px-3 py-1 text-[11px] text-slate-300 backdrop-blur-md sm:inline-flex">
          {t.map.swipeHint}
        </span>

        {events.length > 1 ? (
          <div class="pointer-events-auto flex items-center gap-1">
            <button
              type="button"
              onClick={() => stepCard(-1)}
              class="flex h-7 w-7 items-center justify-center rounded-full border border-slate-700/80 bg-slate-950/88 text-sm text-slate-200 backdrop-blur-md transition hover:border-slate-500 hover:text-white sm:h-8 sm:w-8"
              aria-label="이전 사건 카드"
            >
              ‹
            </button>
            <span class="whitespace-nowrap rounded-full border border-slate-800 bg-slate-950/88 px-2.5 py-1 font-mono text-[11px] tabular-nums text-slate-200 backdrop-blur-md">
              {activeIndex + 1} / {events.length}
            </span>
            <button
              type="button"
              onClick={() => stepCard(1)}
              class="flex h-7 w-7 items-center justify-center rounded-full border border-slate-700/80 bg-slate-950/88 text-sm text-slate-200 backdrop-blur-md transition hover:border-slate-500 hover:text-white sm:h-8 sm:w-8"
              aria-label="다음 사건 카드"
            >
              ›
            </button>
          </div>
        ) : (
          <span class="sm:hidden" />
        )}

        <button
          type="button"
          onClick={() => setCollapsed(true)}
          class="pointer-events-auto flex h-7 items-center gap-1 whitespace-nowrap rounded-full border border-slate-700/80 bg-slate-950/88 px-2.5 text-[11px] font-medium text-slate-300 backdrop-blur-md transition hover:border-slate-500 hover:text-white sm:h-8 sm:px-3"
          aria-label="하단 카드 접기"
        >
          <span>지도 보기</span>
          <span aria-hidden="true">⌄</span>
        </button>
      </div>

      {/* Horizontal scroll-snap Peek deck (slim & crisp on mobile so map stays open) */}
      <div
        ref={scrollerRef}
        onScroll={handleScroll}
        class="no-scrollbar pointer-events-auto flex snap-x snap-mandatory gap-2.5 overflow-x-auto scroll-smooth px-3 pb-0.5 sm:gap-3 sm:px-[max(1.5rem,calc(50vw-215px))]"
        role="region"
        aria-label="날짜별 역사 사건 카드 목록"
      >
        {events.map((ev) => {
          const isActive = ev.id === activeEventId;
          const regionColor = ev.region === 'kr' ? '#e07a5f' : '#60a5fa';
          const isDoc = ev.weather.measurement === 'documentary';
          const tempText = formatCompactPeekTemp(ev);

          return (
            <article
              key={ev.id}
              ref={(node) => {
                cardRefs.current[ev.id] = node;
              }}
              onClick={() => {
                if (isActive) {
                  onOpenEvent(ev);
                } else {
                  onSelectEvent(ev.id);
                }
              }}
              class={`w-[88vw] max-w-[360px] shrink-0 cursor-pointer snap-center rounded-2xl border p-3 backdrop-blur-xl transition-all duration-200 sm:w-[400px] sm:max-w-[410px] sm:p-4 ${
                isActive
                  ? 'border-sky-400/55 bg-[#0c1322]/94 shadow-[0_12px_36px_rgba(0,0,0,0.68)]'
                  : 'border-slate-700/60 bg-[#0b101b]/82 opacity-80 hover:border-slate-500/80 hover:opacity-100'
              }`}
            >
              {/* Row 1: Date & Location + subtle info button */}
              <div class="flex items-start justify-between gap-2">
                <div class="min-w-0 flex-1">
                  <p class="flex items-center gap-1.5 truncate text-[11px] tabular-nums text-slate-400">
                    <span
                      class="h-1.5 w-1.5 shrink-0 rounded-full"
                      style={{ background: regionColor }}
                      aria-hidden="true"
                    />
                    <span class="truncate">{ev.display_date} · {ev.location.name}</span>
                  </p>
                  <h2 class="font-editorial mt-0.5 line-clamp-1 text-[14.5px] font-semibold tracking-tight text-white sm:mt-1 sm:text-[16px]">
                    {ev.title}
                  </h2>
                </div>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenTrust(ev);
                  }}
                  class="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-slate-700/80 bg-slate-900/70 text-[11px] text-slate-400 transition hover:border-slate-500 hover:text-white"
                  title={t.detail.openTrustDrawer}
                  aria-label={t.detail.openTrustDrawer}
                >
                  ⓘ
                </button>
              </div>

              {/* Row 2: Weather summary + Open CTA (strictly non-colliding on 360px mobile) */}
              <div class="mt-2 flex items-center justify-between gap-2 sm:mt-3 sm:gap-3">
                <div class="flex min-w-0 flex-1 items-center gap-2 overflow-hidden sm:gap-2.5">
                  {isDoc ? (
                    <>
                      {ev.weather.hanja_seal && (
                        <span class="hanja-seal flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-sm font-bold sm:h-9 sm:w-9 sm:text-base">
                          {ev.weather.hanja_seal}
                        </span>
                      )}
                      <div class="min-w-0 flex-1">
                        <p class="truncate text-xs font-medium text-slate-100 sm:text-sm">
                          {getWeatherEmoji(ev.weather.condition_code)} {ev.weather.label}
                        </p>
                        <p class="truncate text-[10px] text-slate-400 sm:text-[11px]">
                          {t.weather.noNumericTemp}
                        </p>
                      </div>
                    </>
                  ) : (
                    <>
                      <span class="shrink-0 whitespace-nowrap font-mono text-[17px] font-medium tracking-tight tabular-nums text-white sm:text-xl sm:font-light">
                        {tempText ?? '—'}
                      </span>
                      <div class="min-w-0 flex-1">
                        <span class="block truncate text-xs font-medium text-slate-200">
                          {getWeatherEmoji(ev.weather.condition_code)} {ev.weather.label}
                        </span>
                        {ev.weather.grade === 'B' && (
                          <span class="hidden truncate text-[10px] text-slate-400 tabular-nums sm:block">
                            광역 재분석
                          </span>
                        )}
                      </div>
                    </>
                  )}
                </div>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectEvent(ev.id);
                    onOpenEvent(ev);
                  }}
                  class="flex h-8 shrink-0 items-center whitespace-nowrap rounded-full border border-white/15 bg-white/12 px-3 text-[11px] font-medium text-slate-100 transition hover:bg-white/22 sm:h-9 sm:px-3.5 sm:text-xs"
                >
                  <span class="sm:hidden">상세 →</span>
                  <span class="hidden sm:inline">{t.map.openDetail} →</span>
                </button>
              </div>

              {/* Row 3: One-liner shown on tablet/desktop only so mobile keeps the map wide open */}
              <p class="mt-2 hidden line-clamp-2 break-keep text-xs leading-relaxed text-slate-300 sm:block">
                {ev.one_liner}
              </p>
            </article>
          );
        })}
      </div>

      {/* Subtle mobile pagination dots */}
      {events.length > 1 && (
        <div class="pointer-events-auto mt-1.5 flex justify-center gap-1.5 sm:hidden">
          {events.map((ev) => (
            <button
              key={ev.id}
              type="button"
              onClick={() => onSelectEvent(ev.id)}
              class={`h-1.5 rounded-full transition-all ${
                ev.id === activeEventId ? 'w-5 bg-sky-300' : 'w-1.5 bg-slate-600'
              }`}
              aria-label={ev.title}
            />
          ))}
        </div>
      )}
    </div>
  );
}
