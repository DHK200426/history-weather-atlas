import { useEffect, useRef } from 'preact/hooks';
import type { HistoricalEvent, Locale } from '@/types/event';
import { getMessages } from '@/i18n';
import { getGradeToken } from '@/lib/theme';
import { formatPrimaryTemp } from '@/components/detail/EventDetailView';

export interface PeekCarouselProps {
  events: HistoricalEvent[];
  activeEventId: string | null;
  loading?: boolean;
  locale?: Locale;
  onSelectEvent: (eventId: string) => void;
  onOpenEvent: (event: HistoricalEvent) => void;
  onOpenTrust: (event: HistoricalEvent) => void;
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

  const activeIndex = Math.max(
    0,
    events.findIndex((e) => e.id === activeEventId),
  );

  useEffect(() => {
    if (!activeEventId) return;
    const card = cardRefs.current[activeEventId];
    if (!card) return;
    programmaticRef.current = true;
    card.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    const timer = window.setTimeout(() => {
      programmaticRef.current = false;
    }, 480);
    return () => window.clearTimeout(timer);
  }, [activeEventId, events.length]);

  const handleScroll = () => {
    if (programmaticRef.current) return;
    if (scrollTimerRef.current) window.clearTimeout(scrollTimerRef.current);

    // Smooth debounce so rapid horizontal swiping picks the settled snap card cleanly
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
      <div class="pointer-events-none fixed inset-x-0 bottom-0 z-20 px-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <div class="mx-auto w-full max-w-[400px] animate-pulse rounded-2xl border border-slate-700/60 bg-[#0b101b]/88 p-4 backdrop-blur-xl">
          <div class="h-3 w-36 rounded bg-slate-800" />
          <div class="mt-2 h-5 w-56 rounded bg-slate-700/80" />
          <div class="mt-3 flex items-center justify-between">
            <div class="h-7 w-24 rounded bg-slate-800" />
            <div class="h-8 w-20 rounded-full bg-slate-800" />
          </div>
          <div class="mt-3 h-3 w-full rounded bg-slate-800/80" />
        </div>
      </div>
    );
  }

  if (events.length === 0) return null;

  return (
    <div
      class={`pointer-events-none fixed inset-x-0 bottom-0 z-20 pb-[max(1rem,env(safe-area-inset-bottom))] transition-opacity duration-200 ${
        loading ? 'opacity-65' : 'opacity-100'
      }`}
    >
      {/* Desktop arrows + swipe hint */}
      <div class="mx-auto mb-2 flex max-w-5xl items-center justify-between px-4 sm:px-6">
        <span class="pointer-events-auto rounded-full border border-slate-700/70 bg-slate-950/78 px-3 py-1 text-[11px] text-slate-300 backdrop-blur-md">
          {t.map.swipeHint}
        </span>

        {events.length > 1 && (
          <div class="pointer-events-auto hidden items-center gap-1.5 sm:flex">
            <button
              type="button"
              onClick={() => stepCard(-1)}
              class="flex h-9 w-9 items-center justify-center rounded-full border border-slate-700/80 bg-slate-950/85 text-sm text-slate-200 backdrop-blur-md transition hover:border-slate-500 hover:text-white"
              aria-label="이전 사건 카드"
            >
              ‹
            </button>
            <span class="rounded-full border border-slate-800 bg-slate-950/85 px-3 py-1.5 font-mono text-[11px] tabular-nums text-slate-200 backdrop-blur-md">
              {activeIndex + 1} / {events.length}
            </span>
            <button
              type="button"
              onClick={() => stepCard(1)}
              class="flex h-9 w-9 items-center justify-center rounded-full border border-slate-700/80 bg-slate-950/85 text-sm text-slate-200 backdrop-blur-md transition hover:border-slate-500 hover:text-white"
              aria-label="다음 사건 카드"
            >
              ›
            </button>
          </div>
        )}
      </div>

      {/* Horizontal scroll-snap Peek deck */}
      <div
        ref={scrollerRef}
        onScroll={handleScroll}
        class="no-scrollbar pointer-events-auto flex snap-x snap-mandatory gap-3 overflow-x-auto scroll-smooth px-4 pb-1 sm:px-[max(1.5rem,calc(50vw-215px))]"
        role="region"
        aria-label="날짜별 역사 사건 카드 목록"
      >
        {events.map((ev) => {
          const isActive = ev.id === activeEventId;
          const gt = getGradeToken(ev.weather.grade);
          const isDoc = ev.weather.measurement === 'documentary';
          const tempText = formatPrimaryTemp(ev);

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
              class={`w-[86vw] max-w-[410px] shrink-0 cursor-pointer snap-center rounded-2xl border p-4 backdrop-blur-xl transition-all duration-200 sm:w-[400px] ${
                isActive
                  ? 'border-sky-400/55 bg-[#0c1322]/94 shadow-[0_14px_42px_rgba(0,0,0,0.68)]'
                  : 'border-slate-700/60 bg-[#0b101b]/82 opacity-80 hover:border-slate-500/80 hover:opacity-100'
              }`}
            >
              <div class="flex items-start justify-between gap-2.5">
                <div class="min-w-0">
                  <p class="truncate text-[11px] tabular-nums text-slate-400">
                    {ev.display_date} · {ev.location.name}
                  </p>
                  <h2 class="font-editorial mt-1 line-clamp-1 text-[16px] font-semibold tracking-tight text-white">
                    {ev.title}
                  </h2>
                </div>

                {/* Clickable grade badge -> opens TrustDrawer directly */}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenTrust(ev);
                  }}
                  class="flex h-7 shrink-0 items-center gap-1 rounded-full px-2.5 text-[11px] font-semibold transition hover:brightness-110"
                  style={{
                    color: gt.color,
                    background: gt.bg,
                    border: `1px solid ${gt.border}`,
                  }}
                  title={t.detail.openTrustDrawer}
                >
                  <span>{ev.weather.grade}</span>
                  <span class="opacity-80" aria-hidden="true">ⓘ</span>
                </button>
              </div>

              <div class="mt-3 flex items-center justify-between gap-3">
                <div class="flex min-w-0 items-center gap-2.5">
                  {isDoc ? (
                    <>
                      {ev.weather.hanja_seal && (
                        <span class="hanja-seal flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-base font-bold">
                          {ev.weather.hanja_seal}
                        </span>
                      )}
                      <div class="min-w-0">
                        <p class="truncate text-sm font-medium text-amber-100">{ev.weather.label}</p>
                        <p class="truncate text-[11px] text-amber-200/70">{t.weather.noNumericTemp}</p>
                      </div>
                    </>
                  ) : (
                    <>
                      <span class="whitespace-nowrap font-mono text-xl font-light tracking-tight tabular-nums text-white">
                        {tempText ?? '—'}
                      </span>
                      <div class="min-w-0">
                        <span class="block truncate text-xs font-medium text-slate-200">
                          {ev.weather.label}
                        </span>
                        {ev.weather.grade === 'B' && (
                          <span class="block text-[10px] text-amber-300/80 tabular-nums">
                            ~75km 격자 (± 오차)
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
                  class="flex h-9 shrink-0 items-center rounded-full border border-white/15 bg-white/10 px-3.5 text-xs font-medium text-slate-100 transition hover:bg-white/20"
                >
                  {t.map.openDetail} →
                </button>
              </div>

              <p class="mt-2.5 line-clamp-2 break-keep text-xs leading-relaxed text-slate-300">
                {ev.one_liner}
              </p>
            </article>
          );
        })}
      </div>

      {/* Pagination dots on mobile */}
      {events.length > 1 && (
        <div class="pointer-events-auto mt-2 flex justify-center gap-1.5 sm:hidden">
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
