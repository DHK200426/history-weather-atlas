import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { AtlasIndex, Locale } from '@/types/event';
import { getMessages } from '@/i18n';
import {
  ALL_366_MMDD,
  DAYS_IN_MONTH,
  getTodayKstMmdd,
  pickRandomActiveDay,
} from '@/lib/date-utils';
import { useAnimatedPresence } from '@/lib/use-animated-presence';
import { useFocusTrap } from '@/lib/use-focus-trap';

export interface DatePickerModalProps {
  open: boolean;
  currentMmdd: string;
  atlasIndex: AtlasIndex | null;
  activeDaysCount?: number;
  locale?: Locale;
  onSelect: (mmdd: string) => void;
  onRandom?: () => void;
  onClose: () => void;
}

const WEEKDAYS_KO = ['일', '월', '화', '수', '목', '금', '토'];
const WEEKDAYS_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const REF_LEAP_YEAR = 2024;

export function DatePickerModal(props: DatePickerModalProps) {
  const { open } = props;
  const { mounted, phase } = useAnimatedPresence(open, 160);
  // Bump a session key on every closed -> open transition so the panel remounts with
  // state derived from the current date on the very first frame (no stale-frame reset).
  const sessionRef = useRef(0);
  const wasOpenRef = useRef(false);
  if (open && !wasOpenRef.current) sessionRef.current += 1;
  wasOpenRef.current = open;

  if (!mounted) return null;

  return <DatePickerPanel key={sessionRef.current} {...props} phase={phase} />;
}

interface DatePickerPanelProps extends DatePickerModalProps {
  phase: 'enter' | 'exit';
}

function DatePickerPanel({
  open,
  currentMmdd,
  atlasIndex,
  locale = 'ko',
  onSelect,
  onRandom,
  onClose,
  phase,
}: DatePickerPanelProps) {
  const t = getMessages(locale);
  const initialMonth = Number.parseInt(currentMmdd.slice(0, 2), 10) || 1;
  const initialDay = Number.parseInt(currentMmdd.slice(3, 5), 10) || 1;
  const [viewMonth, setViewMonth] = useState(initialMonth);
  const [pickMonth, setPickMonth] = useState(initialMonth);
  const [pickDay, setPickDay] = useState(initialDay);
  const [monthGridOpen, setMonthGridOpen] = useState(false);
  const panelRef = useRef<HTMLDivElement | null>(null);

  useFocusTrap(open, panelRef);

  const shiftMonth = (delta: -1 | 1) => {
    const next =
      delta === -1
        ? (viewMonth === 1 ? 12 : viewMonth - 1)
        : (viewMonth === 12 ? 1 : viewMonth + 1);
    setMonthGridOpen(false);
    setViewMonth(next);
    setPickMonth(next);
    setPickDay((d) => Math.min(d, DAYS_IN_MONTH[next - 1] ?? 31));
  };

  const selectMonth = (month: number) => {
    if (!Number.isFinite(month) || month < 1 || month > 12) return;
    setMonthGridOpen(false);
    setViewMonth(month);
    setPickMonth(month);
    setPickDay((d) => Math.min(d, DAYS_IN_MONTH[month - 1] ?? 31));
  };

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inField = target && (target.tagName === 'INPUT' || target.tagName === 'SELECT');
      if (e.key === 'Escape') {
        if (e.defaultPrevented) return;
        e.preventDefault();
        if (monthGridOpen) {
          setMonthGridOpen(false);
        } else {
          onClose();
        }
      } else if (e.altKey || e.ctrlKey || e.metaKey) {
        return;
      } else if (!inField && !monthGridOpen && e.key === 'ArrowLeft') {
        e.preventDefault();
        shiftMonth(-1);
      } else if (!inField && !monthGridOpen && e.key === 'ArrowRight') {
        e.preventDefault();
        shiftMonth(1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose, monthGridOpen, viewMonth]);

  const activeDays = useMemo(
    () => (atlasIndex ? Object.keys(atlasIndex.days).sort() : [...ALL_366_MMDD]),
    [atlasIndex],
  );

  const calendarCells = useMemo(() => {
    const firstWeekday = new Date(REF_LEAP_YEAR, viewMonth - 1, 1).getDay();
    const daysInMonth = DAYS_IN_MONTH[viewMonth - 1] ?? 31;
    const cells: Array<{ day: number | null; mmdd: string | null; weekday: number }> = [];

    for (let i = 0; i < 42; i++) {
      const dayNum = i - firstWeekday + 1;
      const weekday = i % 7;
      if (dayNum < 1 || dayNum > daysInMonth) {
        cells.push({ day: null, mmdd: null, weekday });
      } else {
        const mmdd = `${String(viewMonth).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
        cells.push({ day: dayNum, mmdd, weekday });
      }
    }
    return cells;
  }, [viewMonth]);

  const weekdays = locale === 'ko' ? WEEKDAYS_KO : WEEKDAYS_EN;
  const todayMmdd = getTodayKstMmdd();

  const handlePick = (targetMmdd: string) => {
    onSelect(targetMmdd);
    onClose();
  };

  const maxDay = DAYS_IN_MONTH[pickMonth - 1] ?? 31;
  const clampedDay = Math.min(Math.max(pickDay, 1), maxDay);
  const selectedMmdd = `${String(pickMonth).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
  const submitLabel = `${pickMonth}/${clampedDay} 이동`;

  const handleDaySelect = (day: number) => {
    if (!Number.isFinite(day)) return;
    setPickDay(Math.min(Math.max(day, 1), maxDay));
  };

  const handleDirectSubmit = (e: Event) => {
    e.preventDefault();
    handlePick(selectedMmdd);
  };

  return (
    <div
      class={`fixed inset-0 z-[60] flex items-end justify-center bg-[var(--hwa-scrim)] backdrop-blur-sm sm:items-center sm:p-4 ${
        phase === 'enter' ? 'hwa-scrim-in' : 'hwa-scrim-out'
      }`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="date-picker-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        class={`hwa-liquid-popover max-h-[90dvh] w-full max-w-[400px] overflow-y-auto rounded-t-3xl p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-[var(--hwa-text)] sm:rounded-3xl sm:p-6 ${
          phase === 'enter' ? 'hwa-sheet-in' : 'hwa-sheet-out'
        }`}
      >
        <div class="mx-auto mb-3 h-1 w-10 rounded-full bg-[var(--hwa-border-strong)] sm:hidden" />

        {/* Header */}
        <div class="flex items-center justify-between gap-2">
          <h2 id="date-picker-title" class="text-base font-bold tracking-[-0.02em] text-[var(--hwa-text)]">
            {t.nav.selectDate}
          </h2>
          <button
            type="button"
            onClick={onClose}
            class="relative flex h-10 items-center justify-center rounded-full border border-[var(--hwa-border)] bg-[var(--hwa-surface-subtle)] px-3.5 text-xs font-medium text-[var(--hwa-text-secondary)] transition after:absolute after:-inset-1 hover:border-[var(--hwa-border-strong)] hover:text-[var(--hwa-text)]"
          >
            {t.nav.close}
          </button>
        </div>

        {/* Month + Day Picker (MM-DD only, no year; February allows 29) */}
        <form onSubmit={handleDirectSubmit} class="mt-3.5">
          <div class="flex items-center gap-1.5">
            <div class="relative min-w-0 flex-1">
              <select
                value={pickMonth}
                onChange={(e) => selectMonth(Number.parseInt((e.currentTarget as HTMLSelectElement).value, 10))}
                aria-label="월 선택"
                class="h-10 w-full appearance-none rounded-xl border border-[var(--hwa-border)] bg-[var(--hwa-surface-subtle)] pl-3 pr-8 text-sm font-semibold tabular-nums text-[var(--hwa-text)] transition hover:border-[var(--hwa-border-strong)] focus:border-[var(--hwa-accent)] focus:outline-none focus:ring-2 focus:ring-[var(--hwa-accent)]/30"
              >
                {Array.from({ length: 12 }, (_, idx) => idx + 1).map((m) => (
                  <option key={m} value={m}>
                    {m}월
                  </option>
                ))}
              </select>
              <svg
                class="pointer-events-none absolute top-1/2 right-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--hwa-text-muted)]"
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
            </div>
            <div class="relative min-w-0 flex-1">
              <select
                value={clampedDay}
                onChange={(e) => handleDaySelect(Number.parseInt((e.currentTarget as HTMLSelectElement).value, 10))}
                aria-label="일 선택"
                class="h-10 w-full appearance-none rounded-xl border border-[var(--hwa-border)] bg-[var(--hwa-surface-subtle)] pl-3 pr-8 text-sm font-semibold tabular-nums text-[var(--hwa-text)] transition hover:border-[var(--hwa-border-strong)] focus:border-[var(--hwa-accent)] focus:outline-none focus:ring-2 focus:ring-[var(--hwa-accent)]/30"
              >
                {Array.from({ length: maxDay }, (_, idx) => idx + 1).map((d) => (
                  <option key={d} value={d}>
                    {d}일
                  </option>
                ))}
              </select>
              <svg
                class="pointer-events-none absolute top-1/2 right-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--hwa-text-muted)]"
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
            </div>
            <button
              type="submit"
              class="h-10 shrink-0 rounded-xl bg-[var(--hwa-chip-active-bg)] px-3.5 text-xs font-bold tabular-nums text-[var(--hwa-chip-active-text)] transition hover:opacity-90 focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--hwa-accent)]"
            >
              {submitLabel}
            </button>
          </div>
        </form>

        {/* Month Navigation Bar (Click Month to Toggle 1~12 Picker) */}
        <div class="mt-4 flex items-center justify-between px-0.5">
          <button
            type="button"
            onClick={() => shiftMonth(-1)}
            class="relative flex h-10 w-10 items-center justify-center rounded-full border border-[var(--hwa-border)] bg-[var(--hwa-surface-subtle)] text-base text-[var(--hwa-text-secondary)] transition after:absolute after:-inset-1 hover:border-[var(--hwa-border-strong)] hover:text-[var(--hwa-text)]"
            aria-label="이전 달"
          >
            ‹
          </button>

          <button
            type="button"
            onClick={() => setMonthGridOpen((prev) => !prev)}
            class={`inline-flex h-10 items-center gap-1.5 rounded-full px-4 text-base font-bold tracking-[-0.02em] tabular-nums transition ${
              monthGridOpen
                ? 'bg-[var(--hwa-accent-soft)] text-[var(--hwa-accent-text)] ring-2 ring-inset ring-[var(--hwa-accent)]'
                : 'text-[var(--hwa-text)] hover:bg-[var(--hwa-surface-subtle)]'
            }`}
            aria-expanded={monthGridOpen}
            aria-label="월 선택 열기"
          >
            <span>{viewMonth}월</span>
            <svg
              class={`h-3.5 w-3.5 shrink-0 transition-transform duration-200 ${monthGridOpen ? 'rotate-180' : ''}`}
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

          <button
            type="button"
            onClick={() => shiftMonth(1)}
            class="relative flex h-10 w-10 items-center justify-center rounded-full border border-[var(--hwa-border)] bg-[var(--hwa-surface-subtle)] text-base text-[var(--hwa-text-secondary)] transition after:absolute after:-inset-1 hover:border-[var(--hwa-border-strong)] hover:text-[var(--hwa-text)]"
            aria-label="다음 달"
          >
            ›
          </button>
        </div>

        {/* Toggleable Body: 1~12 Month Grid OR 6-Row Calendar Grid */}
        {monthGridOpen ? (
          <div
            key="months-grid"
            class="hwa-panel-swap mt-4 grid min-h-[296px] grid-cols-3 content-center gap-2"
            role="listbox"
            aria-label="1월에서 12월 선택"
          >
            {Array.from({ length: 12 }, (_, idx) => idx + 1).map((m) => {
              const isCurrentView = m === viewMonth;
              const isTodayMonth = Number.parseInt(todayMmdd.slice(0, 2), 10) === m;
              return (
                <button
                  key={m}
                  type="button"
                  role="option"
                  aria-selected={isCurrentView}
                  onClick={() => selectMonth(m)}
                  class={`relative flex h-14 flex-col items-center justify-center rounded-2xl text-sm font-bold tabular-nums transition ${
                    isCurrentView
                      ? 'bg-[var(--hwa-accent-soft)] text-[var(--hwa-accent-text)] ring-2 ring-inset ring-[var(--hwa-accent)]'
                      : 'border border-[var(--hwa-border-subtle)] bg-[var(--hwa-surface-subtle)] text-[var(--hwa-text)] hover:border-[var(--hwa-border-strong)] hover:bg-[var(--hwa-surface-hover)]'
                  }`}
                >
                  <span>{m}월</span>
                  {isTodayMonth && (
                    <span class="mt-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                      이번 달
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        ) : (
          <div key={`cal-${viewMonth}`} class="hwa-panel-swap">
            {/* Weekday Header */}
            <div class="mt-3 grid grid-cols-7 gap-1 text-center text-[11px] font-semibold">
              {weekdays.map((wd, idx) => (
                <span
                  key={wd}
                  class={
                    idx === 0
                      ? 'py-1 text-rose-500/85 dark:text-rose-300/85'
                      : idx === 6
                        ? 'py-1 text-sky-600/85 dark:text-sky-300/85'
                        : 'py-1 text-[var(--hwa-text-muted)]'
                  }
                >
                  {wd}
                </span>
              ))}
            </div>

            {/* Fixed 6-Row Calendar Matrix */}
            <div class="mt-1 grid min-h-[284px] grid-cols-7 gap-1">
              {calendarCells.map((cell, idx) => {
                if (!cell.day || !cell.mmdd) {
                  return <div key={`empty-${idx}`} class="h-11" aria-hidden="true" />;
                }
                const dayInfo = atlasIndex?.days[cell.mmdd];
                const isSelected = cell.mmdd === currentMmdd;
                const isToday = cell.mmdd === todayMmdd;

                return (
                  <button
                    key={cell.mmdd}
                    type="button"
                    onClick={() => handlePick(cell.mmdd!)}
                    title={
                      dayInfo
                        ? `${viewMonth}월 ${cell.day}일 · ${dayInfo.featured_title} (${dayInfo.featured_grade}등급)`
                        : isToday
                          ? `오늘 (${viewMonth}월 ${cell.day}일)`
                          : `${viewMonth}월 ${cell.day}일`
                    }
                    aria-label={`${viewMonth}월 ${cell.day}일${isToday ? ' (오늘)' : ''}`}
                    aria-current={isSelected ? 'date' : undefined}
                    class={`relative flex h-11 flex-col items-center justify-center rounded-xl text-[13px] tabular-nums transition ${
                      isSelected
                        ? 'bg-[var(--hwa-chip-active-bg)] font-bold text-[var(--hwa-chip-active-text)] shadow-sm'
                        : isToday
                          ? 'bg-emerald-500/18 font-bold text-emerald-700 ring-2 ring-inset ring-emerald-500/85 dark:bg-emerald-400/20 dark:text-emerald-200 dark:ring-emerald-400/85'
                          : dayInfo
                            ? 'border border-[var(--hwa-border-subtle)] bg-[var(--hwa-surface-subtle)] font-medium text-[var(--hwa-text)] hover:border-[var(--hwa-border-strong)] hover:bg-[var(--hwa-surface-hover)]'
                            : 'text-[var(--hwa-text-muted)] hover:bg-[var(--hwa-surface-subtle)] hover:text-[var(--hwa-text)]'
                    }`}
                  >
                    <span class="leading-none">{cell.day}</span>
                    {isToday && (
                      <span
                        class={`mt-0.5 text-[11px] font-bold leading-none ${
                          isSelected
                            ? 'opacity-85'
                            : 'text-emerald-700 dark:text-emerald-300'
                        }`}
                      >
                        오늘
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Quick Actions Footer */}
        <div class="mt-4 flex items-center justify-between gap-2 border-t border-[var(--hwa-border-subtle)] pt-3.5">
          <button
            type="button"
            onClick={() => handlePick(todayMmdd)}
            class="inline-flex h-10 items-center rounded-full border border-emerald-500/40 bg-emerald-500/14 px-4 text-xs font-bold text-emerald-700 transition hover:bg-emerald-500/22 active:scale-95 dark:text-emerald-200"
          >
            <span>오늘 ({Number(todayMmdd.slice(0, 2))}/{Number(todayMmdd.slice(3, 5))})</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (onRandom) {
                onClose();
                onRandom();
              } else {
                handlePick(pickRandomActiveDay(activeDays, currentMmdd));
              }
            }}
            class="inline-flex h-10 items-center rounded-full border border-[var(--hwa-border)] bg-[var(--hwa-surface-subtle)] px-4 text-xs font-semibold text-[var(--hwa-text)] transition hover:border-[var(--hwa-border-strong)] hover:bg-[var(--hwa-surface-hover)] active:scale-95"
          >
            랜덤
          </button>
        </div>
      </div>
    </div>
  );
}
