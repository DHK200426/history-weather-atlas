import { useEffect, useRef, useState } from 'preact/hooks';
import type { HistoricalEvent, Locale } from '@/types/event';
import { getWeatherEmoji } from '@/lib/theme';
import { isFiniteNumber } from '@/lib/safe-url';

export interface PeekCarouselProps {
  events: HistoricalEvent[];
  activeEventId: string | null;
  loading?: boolean;
  locale?: Locale;
  onSelectEvent: (eventId: string) => void;
  onOpenEvent: (event: HistoricalEvent) => void;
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
  onSelectEvent,
  onOpenEvent,
}: PeekCarouselProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [dragX, setDragX] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [isDesktop, setIsDesktop] = useState(
    () => (typeof window !== 'undefined' ? window.innerWidth >= 640 : true),
  );

  const pointerStartRef = useRef<{ x: number; y: number; time: number; id: number } | null>(null);
  const draggingAxisRef = useRef<'none' | 'x' | 'y'>('none');
  const wasDraggedRef = useRef(false);
  const wheelCooldownRef = useRef(0);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(min-width: 640px)');
    const onChange = () => setIsDesktop(mq.matches);
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const activeIndex = Math.max(
    0,
    events.findIndex((e) => e.id === activeEventId),
  );
  const activeEvent = events[activeIndex] ?? events[0] ?? null;

  const stepCard = (delta: -1 | 1) => {
    if (events.length <= 1) return;
    const nextIdx = (activeIndex + delta + events.length) % events.length;
    onSelectEvent(events[nextIdx].id);
  };

  const handlePointerDown = (e: PointerEvent) => {
    if (events.length <= 1) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('button')) return;
    pointerStartRef.current = { x: e.clientX, y: e.clientY, time: Date.now(), id: e.pointerId };
    draggingAxisRef.current = 'none';
    wasDraggedRef.current = false;
  };

  const handlePointerMove = (e: PointerEvent) => {
    const start = pointerStartRef.current;
    if (!start || start.id !== e.pointerId) return;

    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;

    if (draggingAxisRef.current === 'none') {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      if (Math.abs(dx) >= Math.abs(dy)) {
        draggingAxisRef.current = 'x';
        setIsDragging(true);
        wasDraggedRef.current = true;
      } else {
        draggingAxisRef.current = 'y';
        return;
      }
    }

    if (draggingAxisRef.current !== 'x') return;

    const atStart = activeIndex === 0 && dx > 0;
    const atEnd = activeIndex === events.length - 1 && dx < 0;
    const damped = atStart || atEnd ? dx * 0.34 : dx;
    setDragX(Math.max(-240, Math.min(240, damped)));
  };

  const finishPointerDrag = (e: PointerEvent) => {
    const start = pointerStartRef.current;
    if (!start || start.id !== e.pointerId) return;

    const dx = e.clientX - start.x;
    const elapsed = Math.max(1, Date.now() - start.time);
    const velocity = dx / elapsed;

    if (draggingAxisRef.current === 'x') {
      const shouldAdvance = dx < -46 || (dx < -20 && velocity < -0.35);
      const shouldRetreat = dx > 46 || (dx > 20 && velocity > 0.35);

      if (shouldAdvance && activeIndex < events.length - 1) {
        onSelectEvent(events[activeIndex + 1].id);
      } else if (shouldRetreat && activeIndex > 0) {
        onSelectEvent(events[activeIndex - 1].id);
      }
      window.setTimeout(() => {
        wasDraggedRef.current = false;
      }, 60);
    }

    pointerStartRef.current = null;
    draggingAxisRef.current = 'none';
    setIsDragging(false);
    setDragX(0);
  };

  const handleWheel = (e: WheelEvent) => {
    if (events.length <= 1) return;
    if (Math.abs(e.deltaX) < 22 || Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
    const now = Date.now();
    if (now - wheelCooldownRef.current < 320) return;
    wheelCooldownRef.current = now;
    if (e.deltaX > 0 && activeIndex < events.length - 1) {
      onSelectEvent(events[activeIndex + 1].id);
    } else if (e.deltaX < 0 && activeIndex > 0) {
      onSelectEvent(events[activeIndex - 1].id);
    }
  };

  if (loading && events.length === 0) {
    return (
      <div class="pointer-events-none fixed inset-x-0 bottom-0 z-20 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-4 sm:pb-5">
        <div class="hwa-liquid-card-active mx-auto w-full max-w-[360px] animate-pulse rounded-[22px] p-4 sm:max-w-[420px] sm:p-5">
          <div class="h-3 w-32 rounded bg-[var(--hwa-surface-subtle)]" />
          <div class="mt-2.5 h-4 w-52 rounded bg-[var(--hwa-surface-subtle)]" />
          <div class="mt-3 flex items-center justify-between">
            <div class="h-6 w-20 rounded bg-[var(--hwa-surface-subtle)]" />
            <div class="h-8 w-16 rounded-full bg-[var(--hwa-surface-subtle)]" />
          </div>
        </div>
      </div>
    );
  }

  if (events.length === 0 || !activeEvent) return null;

  // Slim Liquid Glass collapsed bar
  if (collapsed) {
    const isDoc = activeEvent.weather.measurement === 'documentary';
    const compactTemp = formatCompactPeekTemp(activeEvent);
    return (
      <div class="pointer-events-none fixed inset-x-0 bottom-0 z-20 px-3 pb-[max(0.65rem,env(safe-area-inset-bottom))] sm:px-6 sm:pb-5">
        <div class="hwa-liquid-glass pointer-events-auto mx-auto flex max-w-[440px] items-center justify-between gap-2 rounded-full px-4 py-2">
          <button
            type="button"
            onClick={() => setCollapsed(false)}
            class="flex min-w-0 flex-1 items-center gap-2 text-left"
          >
            <span class="shrink-0 text-sm leading-none" aria-hidden="true">
              {getWeatherEmoji(activeEvent.weather.condition_code)}
            </span>
            <span class="min-w-0 flex-1 truncate text-xs font-bold text-[var(--hwa-text)]">
              {activeEvent.title}
            </span>
            <span class="shrink-0 whitespace-nowrap text-xs font-bold tabular-nums text-[var(--hwa-accent-text)]">
              {isDoc ? activeEvent.weather.label : (compactTemp ?? activeEvent.weather.label)}
            </span>
          </button>

          {events.length > 1 && (
            <div class="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={() => stepCard(-1)}
                class="flex h-8 w-8 items-center justify-center rounded-full text-base text-[var(--hwa-text-secondary)] transition hover:bg-[var(--hwa-surface-subtle)] hover:text-[var(--hwa-text)]"
                aria-label="이전 사건"
              >
                ‹
              </button>
              <span class="text-xs font-semibold tabular-nums text-[var(--hwa-text-muted)]">
                {activeIndex + 1}/{events.length}
              </span>
              <button
                type="button"
                onClick={() => stepCard(1)}
                class="flex h-8 w-8 items-center justify-center rounded-full text-base text-[var(--hwa-text-secondary)] transition hover:bg-[var(--hwa-surface-subtle)] hover:text-[var(--hwa-text)]"
                aria-label="다음 사건"
              >
                ›
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => setCollapsed(false)}
            class="shrink-0 whitespace-nowrap rounded-full border border-[var(--hwa-border)] bg-[var(--hwa-surface-subtle)] px-3 py-1 text-xs font-semibold text-[var(--hwa-text)] transition hover:border-[var(--hwa-border-strong)]"
            aria-label="카드 펼치기"
          >
            펼치기 ⌃
          </button>
        </div>
      </div>
    );
  }

  const cardStepX = isDesktop ? 290 : 216;
  const dragProgress = dragX / cardStepX;

  return (
    <div
      class={`pointer-events-none fixed inset-x-0 bottom-0 z-20 pb-[max(0.75rem,env(safe-area-inset-bottom))] transition-opacity duration-200 sm:pb-6 ${
        loading ? 'opacity-65' : 'opacity-100'
      }`}
    >
      {/* Slim Top Controls: Counter (with mobile tap arrows) & Collapse */}
      <div class="mx-auto mb-2.5 flex max-w-[420px] items-center justify-between gap-2 px-3 sm:max-w-[560px] sm:px-0">
        {events.length > 1 ? (
          <div class="pointer-events-auto flex items-center gap-1.5">
            {/* Mobile prev/next buttons (desktop uses large flanking arrows beside the deck) */}
            <button
              type="button"
              onClick={() => stepCard(-1)}
              class="hwa-liquid-glass flex h-9 w-9 items-center justify-center rounded-full text-base text-[var(--hwa-text)] transition hover:border-[var(--hwa-border-strong)] sm:hidden"
              aria-label="이전 사건 카드"
            >
              ‹
            </button>
            <span class="hwa-liquid-glass whitespace-nowrap rounded-full px-3 py-1 text-xs font-bold tabular-nums text-[var(--hwa-text)]">
              {activeIndex + 1} / {events.length}
            </span>
            <button
              type="button"
              onClick={() => stepCard(1)}
              class="hwa-liquid-glass flex h-9 w-9 items-center justify-center rounded-full text-base text-[var(--hwa-text)] transition hover:border-[var(--hwa-border-strong)] sm:hidden"
              aria-label="다음 사건 카드"
            >
              ›
            </button>
          </div>
        ) : (
          <span />
        )}

        <button
          type="button"
          onClick={() => setCollapsed(true)}
          class="hwa-liquid-glass pointer-events-auto flex h-8 items-center gap-1 whitespace-nowrap rounded-full px-3 text-xs font-semibold text-[var(--hwa-text-secondary)] transition hover:border-[var(--hwa-border-strong)] hover:text-[var(--hwa-text)]"
          aria-label="하단 카드 접기"
        >
          <span>접기</span>
          <span aria-hidden="true">⌄</span>
        </button>
      </div>

      {/* 3D Liquid Glass Coverflow Stage + Large Desktop Side Arrows */}
      <div class="relative mx-auto flex w-full max-w-5xl items-center justify-center">
        {/* Large Left Arrow (Desktop/Tablet) */}
        {events.length > 1 && (
          <button
            type="button"
            onClick={() => stepCard(-1)}
            class="hwa-liquid-glass pointer-events-auto absolute left-4 z-50 hidden h-12 w-12 items-center justify-center rounded-full text-[var(--hwa-text)] transition duration-200 hover:scale-105 hover:border-[var(--hwa-border-strong)] active:scale-95 sm:flex md:left-8"
            aria-label="이전 사건 카드"
            title="이전 카드"
          >
            <svg
              class="h-5 w-5"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2.4"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <polyline points="15 18 9 12 15 6" />
            </svg>
          </button>
        )}

        {/* 3D Coverflow Deck */}
        <div
          class="hwa-deck-stage pointer-events-auto relative flex h-[132px] w-full items-center justify-center overflow-visible select-none sm:h-[186px]"
          role="region"
          aria-label="날짜별 역사 사건 카드"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishPointerDrag}
          onPointerCancel={finishPointerDrag}
          onWheel={handleWheel}
        >
          {events.map((ev, idx) => {
            const offset = idx - activeIndex;
            const pos = offset + dragProgress;
            const absPos = Math.abs(pos);
            const isActive = idx === activeIndex;
            const isVisible = absPos <= 2.45;

            const sign = pos === 0 ? 0 : pos > 0 ? 1 : -1;
            const compressed =
              absPos <= 1
                ? pos * cardStepX
                : sign * (cardStepX + (absPos - 1) * (cardStepX * 0.52));

            const translateY = Math.min(absPos, 2.3) * 11;
            const translateZ = -Math.min(absPos, 2.5) * 96;
            const rotateY = Math.max(-26, Math.min(26, -pos * 15));
            const scale = Math.max(0.72, 1 - Math.min(absPos, 2.4) * 0.13);
            const opacity = !isVisible ? 0 : Math.max(0.24, 1 - Math.min(absPos, 2.2) * 0.42);
            const blurPx = absPos < 0.06 ? 0 : Math.min(4.8, absPos * 2.4);
            const zIndex = Math.max(1, Math.round(40 - absPos * 12));

            const regionColor = ev.region === 'kr' ? '#e07a5f' : '#38bdf8';
            const isDoc = ev.weather.measurement === 'documentary';
            const tempText = formatCompactPeekTemp(ev);

            return (
              <article
                key={ev.id}
                onClick={() => {
                  if (wasDraggedRef.current) return;
                  if (isActive) {
                    onOpenEvent(ev);
                  } else {
                    onSelectEvent(ev.id);
                  }
                }}
                aria-current={isActive ? 'true' : undefined}
                style={{
                  transform: `translate3d(${compressed.toFixed(1)}px, ${translateY.toFixed(1)}px, ${translateZ.toFixed(1)}px) rotateY(${rotateY.toFixed(2)}deg) scale(${scale.toFixed(3)})`,
                  opacity: opacity.toFixed(3),
                  filter: blurPx > 0.05 ? `blur(${blurPx.toFixed(2)}px)` : 'none',
                  zIndex,
                  pointerEvents: isVisible ? 'auto' : 'none',
                  transition: isDragging
                    ? 'border-color 0.2s ease, box-shadow 0.2s ease'
                    : 'transform 0.46s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.36s ease, filter 0.36s ease, border-color 0.24s ease, box-shadow 0.28s ease',
                }}
                class={`hwa-deck-card absolute w-[86vw] max-w-[356px] cursor-pointer rounded-[22px] p-4 sm:w-[420px] sm:max-w-[420px] sm:p-5 ${
                  isActive ? 'hwa-liquid-card-active' : 'hwa-liquid-card hover:border-[var(--hwa-border-strong)]'
                }`}
              >
                {/* Row 1: Date · Location + Title (clean, no confusing ⓘ button) */}
                <div class="min-w-0">
                  <p class="flex items-center gap-1.5 truncate text-[11px] font-semibold tabular-nums text-[var(--hwa-text-muted)]">
                    <span
                      class="h-1.5 w-1.5 shrink-0 rounded-full"
                      style={{ background: regionColor }}
                      aria-hidden="true"
                    />
                    <span class="truncate">{ev.display_date} · {ev.location.name}</span>
                  </p>
                  <h2 class="mt-1 line-clamp-1 text-[15px] font-bold tracking-[-0.02em] text-[var(--hwa-text)] sm:text-[17px]">
                    {ev.title}
                  </h2>
                </div>

                {/* Row 2: Weather Metric + Clean Open CTA */}
                <div class="mt-2.5 flex items-center justify-between gap-3 sm:mt-3.5">
                  <div class="flex min-w-0 flex-1 items-center gap-2.5 overflow-hidden">
                    {isDoc ? (
                      <>
                        {ev.weather.hanja_seal && (
                          <span class="hanja-seal flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-sm font-bold sm:h-9 sm:w-9 sm:text-base">
                            {ev.weather.hanja_seal}
                          </span>
                        )}
                        <span class="truncate text-sm font-bold text-[var(--hwa-text)]">
                          {getWeatherEmoji(ev.weather.condition_code)} {ev.weather.label}
                        </span>
                      </>
                    ) : (
                      <>
                        <span class="shrink-0 whitespace-nowrap text-xl font-bold tracking-tight tabular-nums text-[var(--hwa-text)] sm:text-2xl">
                          {tempText ?? '—'}
                        </span>
                        <span class="truncate text-xs font-semibold text-[var(--hwa-text-secondary)] sm:text-sm">
                          {getWeatherEmoji(ev.weather.condition_code)} {ev.weather.label}
                        </span>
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
                    class="flex h-8 shrink-0 items-center whitespace-nowrap rounded-full border border-[var(--hwa-glass-border)] bg-[var(--hwa-surface-subtle)] px-3.5 text-xs font-bold text-[var(--hwa-text)] transition hover:border-[var(--hwa-accent-border)] hover:bg-[var(--hwa-accent-soft)] hover:text-[var(--hwa-accent-text)] sm:h-9 sm:px-4"
                  >
                    상세 →
                  </button>
                </div>

                {/* Row 3: Concise one-liner on tablet/desktop */}
                <p class="mt-2.5 hidden line-clamp-2 break-keep text-xs font-medium leading-relaxed text-[var(--hwa-text-secondary)] sm:block">
                  {ev.one_liner}
                </p>
              </article>
            );
          })}
        </div>

        {/* Large Right Arrow (Desktop/Tablet) */}
        {events.length > 1 && (
          <button
            type="button"
            onClick={() => stepCard(1)}
            class="hwa-liquid-glass pointer-events-auto absolute right-4 z-50 hidden h-12 w-12 items-center justify-center rounded-full text-[var(--hwa-text)] transition duration-200 hover:scale-105 hover:border-[var(--hwa-border-strong)] active:scale-95 sm:flex md:right-8"
            aria-label="다음 사건 카드"
            title="다음 카드"
          >
            <svg
              class="h-5 w-5"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2.4"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <polyline points="9 18 15 12 9 6" />
            </svg>
          </button>
        )}
      </div>
    </div>
  );
}
