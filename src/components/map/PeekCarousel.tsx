import { useEffect, useRef, useState } from 'preact/hooks';
import type { HistoricalEvent, Locale } from '@/types/event';
import { getWeatherEmoji } from '@/lib/theme';
import { formatSolarYearKo } from '@/lib/date-utils';
import { isFiniteNumber } from '@/lib/safe-url';
import { myDayPinIdFromEventId } from '@/lib/my-day-pins';

export type RegionFilter = 'all' | 'kr' | 'world';

export interface PeekCarouselProps {
  events: HistoricalEvent[];
  activeEventId: string | null;
  hoveredEventId: string | null;
  dateKey?: string;
  loading?: boolean;
  locale?: Locale;
  regionFilter?: RegionFilter;
  regionCounts?: { all: number; kr: number; world: number };
  onRegionFilterChange?: (filter: RegionFilter) => void;
  onSelectEvent: (eventId: string) => void;
  onOpenEvent: (event: HistoricalEvent) => void;
  onHoverEvent: (eventId: string | null) => void;
  /** Shared (received) my-day pin id — not yet saved in the local list */
  sharedMyDayPinId?: string | null;
  onRemoveMyDay?: (pinId: string) => void;
  onSaveSharedMyDay?: (pinId: string) => void;
  onDismissSharedMyDay?: (pinId: string) => void;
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
  hoveredEventId,
  dateKey,
  loading = false,
  regionFilter = 'all',
  regionCounts,
  onRegionFilterChange,
  onSelectEvent,
  onOpenEvent,
  onHoverEvent,
  sharedMyDayPinId = null,
  onRemoveMyDay,
  onSaveSharedMyDay,
  onDismissSharedMyDay,
}: PeekCarouselProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [dragX, setDragX] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [pulsingId, setPulsingId] = useState<string | null>(null);
  const [isDesktop, setIsDesktop] = useState(
    () => (typeof window !== 'undefined' ? window.innerWidth >= 640 : true),
  );

  const pointerStartRef = useRef<{ x: number; y: number; time: number; id: number } | null>(null);
  const capturedElRef = useRef<HTMLElement | null>(null);
  const draggingAxisRef = useRef<'none' | 'x' | 'y'>('none');
  const wasDraggedRef = useRef(false);
  const wheelCooldownRef = useRef(0);
  const prevActiveRef = useRef<string | null>(activeEventId);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(min-width: 640px)');
    const onChange = () => setIsDesktop(mq.matches);
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Trigger subtle 280ms accent ring pulse when active card switches
  useEffect(() => {
    if (!activeEventId || prevActiveRef.current === activeEventId) {
      prevActiveRef.current = activeEventId;
      return;
    }
    prevActiveRef.current = activeEventId;
    setPulsingId(activeEventId);
    const timer = window.setTimeout(() => {
      setPulsingId((cur) => (cur === activeEventId ? null : cur));
    }, 300);
    return () => window.clearTimeout(timer);
  }, [activeEventId]);

  const activeIndex = Math.max(
    0,
    events.findIndex((e) => e.id === activeEventId),
  );
  const activeEvent = events[activeIndex] ?? events[0] ?? null;
  // A region filter (한국사 / 세계사) is active and matched nothing, but the day itself has records:
  // keep the control bar (filter chips + 접기) visible and show only a quiet empty note below it.
  const isEmptyFilter =
    events.length === 0 && regionFilter !== 'all' && !!regionCounts && regionCounts.all > 0;

  useEffect(() => {
    if (isEmptyFilter && collapsed) setCollapsed(false);
  }, [isEmptyFilter, collapsed]);

  const stepCard = (delta: -1 | 1) => {
    if (events.length <= 1) return;
    const nextIdx = (activeIndex + delta + events.length) % events.length;
    onSelectEvent(events[nextIdx].id);
  };

  const handleCardPointerDown = (e: PointerEvent) => {
    if (events.length <= 1) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('button')) return;
    pointerStartRef.current = { x: e.clientX, y: e.clientY, time: Date.now(), id: e.pointerId };
    capturedElRef.current = null;
    draggingAxisRef.current = 'none';
    wasDraggedRef.current = false;
  };

  const handleCardPointerMove = (e: PointerEvent) => {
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

  const finishCardPointerDrag = (e: PointerEvent) => {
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

  if (!isEmptyFilter && (events.length === 0 || !activeEvent)) return null;

  // Slim Liquid Glass collapsed bar (enlarged h-9 w-9 tap targets)
  if (collapsed && activeEvent) {
    const isDoc = activeEvent.weather.measurement === 'documentary';
    const compactTemp = formatCompactPeekTemp(activeEvent);
    return (
      <div
        key="peek-collapsed"
        class="hwa-panel-swap pointer-events-none fixed inset-x-0 bottom-0 z-20 px-3 pb-[max(0.65rem,env(safe-area-inset-bottom))] sm:px-6 sm:pb-5"
      >
        <div class="hwa-liquid-glass pointer-events-auto mx-auto flex max-w-[440px] items-center justify-between gap-2 rounded-full px-3.5 py-1.5">
          <button
            type="button"
            onClick={() => setCollapsed(false)}
            class="relative flex min-w-0 flex-1 items-center gap-2 py-1 text-left after:absolute after:inset-x-0 after:-inset-y-3"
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
            <div class="flex shrink-0 items-center gap-0.5">
              <button
                type="button"
                onClick={() => stepCard(-1)}
                class="relative flex h-9 w-9 items-center justify-center rounded-full text-base text-[var(--hwa-text-secondary)] transition after:absolute after:-inset-1 hover:bg-[var(--hwa-surface-subtle)] hover:text-[var(--hwa-text)]"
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
                class="relative flex h-9 w-9 items-center justify-center rounded-full text-base text-[var(--hwa-text-secondary)] transition after:absolute after:-inset-1 hover:bg-[var(--hwa-surface-subtle)] hover:text-[var(--hwa-text)]"
                aria-label="다음 사건"
              >
                ›
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => setCollapsed(false)}
            class="relative inline-flex h-9 shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-[var(--hwa-border)] bg-[var(--hwa-surface-subtle)] px-3 text-xs font-semibold text-[var(--hwa-text)] transition after:absolute after:inset-x-0 after:-inset-y-1.5 hover:border-[var(--hwa-border-strong)]"
            aria-label="카드 펼치기"
          >
            <span>펼치기</span>
            <svg
              class="h-3.5 w-3.5 shrink-0"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2.4"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <polyline points="18 15 12 9 6 15" />
            </svg>
          </button>
        </div>
      </div>
    );
  }

  const cardStepX = isDesktop ? 290 : 216;
  const dragProgress = dragX / cardStepX;

  return (
    <div
      key={`peek-expanded-${dateKey ?? ''}`}
      class={`hwa-panel-swap pointer-events-none fixed inset-x-0 bottom-0 z-20 pb-[max(0.75rem,env(safe-area-inset-bottom))] transition-opacity duration-200 sm:pb-6 ${
        loading ? 'opacity-65' : 'opacity-100'
      }`}
    >
      {/* Slim Top Controls: Counter + Region Filter Chips + Collapse */}
      <div class="mx-auto mb-2.5 flex max-w-[420px] items-center justify-between gap-1.5 px-3 max-[359px]:gap-1 max-[359px]:px-2 sm:max-w-[560px] sm:px-0">
        {events.length > 1 ? (
          <div class="pointer-events-auto flex shrink-0 items-center gap-1 max-[359px]:gap-0">
            <button
              type="button"
              onClick={() => stepCard(-1)}
              class="hwa-liquid-glass relative flex h-9 w-9 items-center justify-center rounded-full text-base text-[var(--hwa-text)] transition after:absolute after:-inset-1.5 hover:border-[var(--hwa-border-strong)] max-[359px]:hidden sm:hidden"
              aria-label="이전 사건 카드"
            >
              ‹
            </button>
            <span class="hwa-liquid-glass inline-flex h-9 items-center whitespace-nowrap rounded-full px-2.5 text-xs font-bold tabular-nums text-[var(--hwa-text)] max-[359px]:px-2 sm:h-10 sm:px-3">
              {activeIndex + 1} / {events.length}
            </span>
            <button
              type="button"
              onClick={() => stepCard(1)}
              class="hwa-liquid-glass relative flex h-9 w-9 items-center justify-center rounded-full text-base text-[var(--hwa-text)] transition after:absolute after:-inset-1.5 hover:border-[var(--hwa-border-strong)] max-[359px]:hidden sm:hidden"
              aria-label="다음 사건 카드"
            >
              ›
            </button>
          </div>
        ) : (
          <span />
        )}

        {onRegionFilterChange && regionCounts && regionCounts.all > 1 && (
          <div
            class="hwa-liquid-glass pointer-events-auto flex shrink-0 items-center gap-0.5 rounded-full p-0.5 sm:p-1"
            role="group"
            aria-label="지역 필터"
          >
            {(
              [
                { key: 'all', label: '전체' },
                { key: 'kr', label: '한국사' },
                { key: 'world', label: '세계사' },
              ] as const
            ).map((chip) => {
              const selected = regionFilter === chip.key;
              return (
                <button
                  key={chip.key}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => onRegionFilterChange(chip.key)}
                  class={`relative inline-flex h-[30px] items-center justify-center rounded-full px-2 text-[11px] font-semibold whitespace-nowrap transition after:absolute after:-inset-x-0.5 after:-inset-y-3 max-[389px]:px-1.5 max-[389px]:text-[10px] min-[390px]:min-w-[44px] sm:px-2.5 ${
                    selected
                      ? 'bg-[var(--hwa-chip-active-bg)] text-[var(--hwa-chip-active-text)] shadow-sm'
                      : 'text-[var(--hwa-text-secondary)] hover:text-[var(--hwa-text)]'
                  }`}
                >
                  {chip.label}
                </button>
              );
            })}
          </div>
        )}

        <button
          type="button"
          onClick={() => setCollapsed(true)}
          class="hwa-liquid-glass pointer-events-auto relative inline-flex h-9 shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-3 text-xs font-semibold text-[var(--hwa-text-secondary)] transition after:absolute after:-inset-1.5 sm:h-10 sm:after:inset-x-0 hover:border-[var(--hwa-border-strong)] hover:text-[var(--hwa-text)]"
          aria-label="하단 카드 접기"
        >
          <span>접기</span>
          <svg
            class="h-3.5 w-3.5 shrink-0"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2.4"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <polyline points="6 9 12 15 18 9" />
          </svg>
        </button>
      </div>

      {/* 3D Liquid Glass Coverflow Stage + Large Desktop Side Arrows */}
      <div class="relative mx-auto flex w-full max-w-5xl items-center justify-center">
        {events.length > 1 && (
          <button
            type="button"
            onClick={() => stepCard(-1)}
            class="hwa-liquid-glass pointer-events-auto absolute left-4 z-50 hidden h-12 w-12 items-center justify-center rounded-full text-[var(--hwa-text)] transition duration-200 hover:scale-105 hover:border-[var(--hwa-border-strong)] active:scale-95 sm:flex md:left-8"
            aria-label="이전 사건 카드"
            title="이전 카드 (←)"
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

        {/* Stage is pointer-events-none so empty flanking space passes drag/zoom straight to the map */}
        <div
          class="hwa-deck-stage pointer-events-none relative flex h-[132px] w-full items-center justify-center overflow-visible select-none sm:h-[186px]"
          role="region"
          aria-label="날짜별 역사 사건 카드"
        >
          {isEmptyFilter && (
            <div
              class="pointer-events-auto mx-auto flex h-full w-full max-w-[420px] items-center justify-center px-5"
              role="status"
            >
              <p class="hwa-liquid-glass break-keep rounded-2xl px-5 py-3.5 text-center text-sm font-bold text-[var(--hwa-text)]">
                이 날짜에는 {regionFilter === 'kr' ? '한국사' : '세계사'} 기록이 없습니다
              </p>
            </div>
          )}
          {events.map((ev, idx) => {
            const offset = idx - activeIndex;
            const pos = offset + dragProgress;
            const absPos = Math.abs(pos);
            const isActive = idx === activeIndex;
            const isMapHovered = ev.id === hoveredEventId && !isActive;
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
            const opacity = !isVisible ? 0 : Math.max(0.28, 1 - Math.min(absPos, 2.2) * 0.40);
            // Capped at 2.5px to reduce GPU compositing overhead while keeping crisp focus separation
            const blurPx = absPos < 0.06 || isMapHovered ? 0 : Math.min(2.5, absPos * 1.5);
            const zIndex = Math.max(1, Math.round(40 - absPos * 12));

            const isDoc = ev.weather.measurement === 'documentary';
            const tempText = formatCompactPeekTemp(ev);
            const myDayPinId = myDayPinIdFromEventId(ev.id);
            const isMyDay = myDayPinId !== null;
            const isSharedMyDay = isMyDay && myDayPinId === sharedMyDayPinId;

            return (
              <article
                key={ev.id}
                tabIndex={isVisible ? 0 : -1}
                ref={(el) => {
                  const node = el as (HTMLElement & { inert?: boolean }) | null;
                  if (!node) return;
                  node.inert = !isVisible;
                  if (!isVisible) node.setAttribute('inert', '');
                  else node.removeAttribute('inert');
                }}
                onKeyDown={(e) => {
                  if (e.target !== e.currentTarget) return;
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    if (isActive) onOpenEvent(ev);
                    else onSelectEvent(ev.id);
                  }
                }}
                onPointerDown={handleCardPointerDown}
                onPointerMove={handleCardPointerMove}
                onPointerUp={finishCardPointerDrag}
                onPointerCancel={finishCardPointerDrag}
                onWheel={handleWheel}
                onPointerEnter={() => onHoverEvent(ev.id)}
                onPointerLeave={() => onHoverEvent(null)}
                onClick={() => {
                  if (wasDraggedRef.current) return;
                  if (isActive) {
                    onOpenEvent(ev);
                  } else {
                    onSelectEvent(ev.id);
                  }
                }}
                aria-current={isActive ? 'true' : undefined}
                aria-hidden={!isVisible}
                style={{
                  transform: `translate3d(${compressed.toFixed(1)}px, ${translateY.toFixed(1)}px, ${translateZ.toFixed(1)}px) rotateY(${rotateY.toFixed(2)}deg) scale(${scale.toFixed(3)})`,
                  opacity: isMapHovered ? '0.95' : opacity.toFixed(3),
                  filter: blurPx > 0.05 ? `blur(${blurPx.toFixed(2)}px)` : 'none',
                  zIndex,
                  pointerEvents: isVisible ? 'auto' : 'none',
                  transition: isDragging
                    ? 'border-color 0.2s ease, box-shadow 0.2s ease'
                    : 'transform 0.24s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.18s ease, filter 0.18s ease, border-color 0.18s ease, box-shadow 0.2s ease',
                }}
                class={`hwa-deck-card absolute w-[86vw] max-w-[356px] rounded-[22px] p-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--hwa-accent)] sm:w-[420px] sm:max-w-[420px] sm:p-5 ${
                  isDragging ? 'cursor-grabbing' : 'cursor-pointer'
                } ${isMyDay ? 'is-myday' : ''} ${
                  isActive
                    ? `hwa-liquid-card-active${pulsingId === ev.id ? ' hwa-card-pulse' : ''}`
                    : isMapHovered
                      ? 'hwa-liquid-card !border-[var(--hwa-accent)]'
                      : 'hwa-liquid-card hover:border-[var(--hwa-border-strong)]'
                }`}
              >
                {isMyDay && myDayPinId && (isSharedMyDay ? onDismissSharedMyDay : onRemoveMyDay) && (
                  <button
                    type="button"
                    tabIndex={isVisible ? 0 : -1}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (isSharedMyDay) onDismissSharedMyDay?.(myDayPinId);
                      else onRemoveMyDay?.(myDayPinId);
                    }}
                    class="absolute top-3 right-3 flex h-8 w-8 items-center justify-center rounded-full border border-[var(--hwa-border)] bg-[var(--hwa-surface-subtle)] text-[11px] text-[var(--hwa-text-secondary)] transition after:absolute after:-inset-1.5 hover:border-[var(--hwa-myday-border)] hover:text-[var(--hwa-myday-text)] sm:top-4 sm:right-4 sm:h-9 sm:w-9"
                    aria-label={isSharedMyDay ? '공유받은 핀 닫기' : '내 날 핀 삭제'}
                    title={isSharedMyDay ? '공유받은 핀 닫기' : '핀 삭제'}
                  >
                    ✕
                  </button>
                )}
                <div class="min-w-0">
                  {isMyDay ? (
                    <p class="flex items-center gap-2 truncate pr-9">
                      <span class="hwa-myday-chip">내 날</span>
                      <span class="truncate text-xs font-medium text-[var(--hwa-text-muted)]">
                        {ev.location.name}
                      </span>
                      {isSharedMyDay && (
                        <span class="shrink-0 whitespace-nowrap text-[10px] font-semibold text-[var(--hwa-text-muted)]">
                          공유받음
                        </span>
                      )}
                    </p>
                  ) : (
                    <p class="flex items-center gap-2 truncate">
                      <span class="shrink-0 rounded-md border border-[var(--hwa-accent-border)] bg-[var(--hwa-accent-soft)] px-1.5 py-0.5 text-xs font-extrabold tracking-tight tabular-nums text-[var(--hwa-accent-text)]">
                        {formatSolarYearKo(ev.solar_year)}
                      </span>
                      <span class="truncate text-xs font-medium text-[var(--hwa-text-muted)]">
                        {ev.location.name}
                      </span>
                    </p>
                  )}
                  <h2 class="mt-1.5 line-clamp-1 text-[15px] font-bold tracking-[-0.02em] text-[var(--hwa-text)] sm:text-[17px]">
                    {ev.title}
                  </h2>
                </div>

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

                  <div class="flex shrink-0 items-center gap-1.5">
                    {isSharedMyDay && myDayPinId && onSaveSharedMyDay && (
                      <button
                        type="button"
                        tabIndex={isVisible ? 0 : -1}
                        onClick={(e) => {
                          e.stopPropagation();
                          onSaveSharedMyDay(myDayPinId);
                        }}
                        class="relative flex h-8 shrink-0 items-center whitespace-nowrap rounded-full border border-[var(--hwa-myday-border)] bg-[var(--hwa-myday-soft)] px-3 text-xs font-bold text-[var(--hwa-myday-text)] transition after:absolute after:-inset-1.5 hover:brightness-110 sm:h-9 sm:px-3.5"
                      >
                        저장
                      </button>
                    )}
                    <button
                      type="button"
                      tabIndex={isVisible ? 0 : -1}
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectEvent(ev.id);
                        onOpenEvent(ev);
                      }}
                      class="relative flex h-8 shrink-0 items-center whitespace-nowrap rounded-full border border-[var(--hwa-glass-border)] bg-[var(--hwa-surface-subtle)] px-3.5 text-xs font-bold text-[var(--hwa-text)] transition after:absolute after:-inset-1.5 hover:border-[var(--hwa-accent-border)] hover:bg-[var(--hwa-accent-soft)] hover:text-[var(--hwa-accent-text)] sm:h-9 sm:px-4"
                    >
                      상세 →
                    </button>
                  </div>
                </div>

                <p class="mt-2.5 hidden line-clamp-2 break-keep text-xs font-medium leading-relaxed text-[var(--hwa-text-secondary)] sm:block">
                  {ev.one_liner}
                </p>
              </article>
            );
          })}
        </div>

        {events.length > 1 && (
          <button
            type="button"
            onClick={() => stepCard(1)}
            class="hwa-liquid-glass pointer-events-auto absolute right-4 z-50 hidden h-12 w-12 items-center justify-center rounded-full text-[var(--hwa-text)] transition duration-200 hover:scale-105 hover:border-[var(--hwa-border-strong)] active:scale-95 sm:flex md:right-8"
            aria-label="다음 사건 카드"
            title="다음 카드 (→)"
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
