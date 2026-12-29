import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { AtlasIndex, Locale } from '@/types/event';
import { getMessages } from '@/i18n';
import {
  ALL_366_MMDD,
  DAYS_IN_MONTH,
  getTodayKstMmdd,
  isValidMmdd,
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

/** Extract MM-DD from native YYYY-MM-DD (ignoring any entered year) or fallback formats */
function parseDateToMmdd(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Native <input type="date"> or full date with year (e.g. "1995-03-01", "2024/02/29", "1950.12.24")
  const fullMatch = trimmed.match(/^\d{1,4}\s*[-/.\s]\s*(\d{1,2})\s*[-/.\s]\s*(\d{1,2})$/);
  if (fullMatch) {
    const m = Number.parseInt(fullMatch[1], 10);
    const d = Number.parseInt(fullMatch[2], 10);
    const mmdd = `${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    return isValidMmdd(mmdd) ? mmdd : null;
  }

  // 8-digit YYYYMMDD -> extract MMDD
  if (/^\d{8}$/.test(trimmed)) {
    const mmdd = `${trimmed.slice(4, 6)}-${trimmed.slice(6, 8)}`;
    return isValidMmdd(mmdd) ? mmdd : null;
  }

  // 4-digit MMDD
  if (/^\d{4}$/.test(trimmed)) {
    const mmdd = `${trimmed.slice(0, 2)}-${trimmed.slice(2, 4)}`;
    return isValidMmdd(mmdd) ? mmdd : null;
  }

  const shortMatch = trimmed.match(/^(\d{1,2})\s*(?:월|[-/.\s])\s*(\d{1,2})\s*일?$/);
  if (!shortMatch) return null;
  const m = Number.parseInt(shortMatch[1], 10);
  const d = Number.parseInt(shortMatch[2], 10);
  if (!Number.isFinite(m) || !Number.isFinite(d)) return null;
  const mmdd = `${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  return isValidMmdd(mmdd) ? mmdd : null;
}

export function DatePickerModal({
  open,
  currentMmdd,
  atlasIndex,
  locale = 'ko',
  onSelect,
  onRandom,
  onClose,
}: DatePickerModalProps) {
  const t = getMessages(locale);
  const { mounted, phase } = useAnimatedPresence(open, 210);
  const initialMonth = Number.parseInt(currentMmdd.slice(0, 2), 10) || 1;
  const [viewMonth, setViewMonth] = useState(initialMonth);
  const [monthGridOpen, setMonthGridOpen] = useState(false);
  const [inputValue, setInputValue] = useState(`${REF_LEAP_YEAR}-${currentMmdd}`);
  const [inputError, setInputError] = useState<string | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const dateInputRef = useRef<HTMLInputElement | null>(null);

  useFocusTrap(open, panelRef, dateInputRef);

  useEffect(() => {
    if (open) {
      setViewMonth(Number.parseInt(currentMmdd.slice(0, 2), 10) || 1);
      setMonthGridOpen(false);
      setInputValue(`${REF_LEAP_YEAR}-${currentMmdd}`);
      setInputError(null);
    }
  }, [open, currentMmdd]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput = target && target.tagName === 'INPUT';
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
      } else if (!inInput && !monthGridOpen && e.key === 'ArrowLeft') {
        e.preventDefault();
        setViewMonth((m) => (m === 1 ? 12 : m - 1));
      } else if (!inInput && !monthGridOpen && e.key === 'ArrowRight') {
        e.preventDefault();
        setViewMonth((m) => (m === 12 ? 1 : m + 1));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose, monthGridOpen]);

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

  if (!mounted) return null;

  const weekdays = locale === 'ko' ? WEEKDAYS_KO : WEEKDAYS_EN;
  const todayMmdd = getTodayKstMmdd();

  const handlePick = (targetMmdd: string) => {
    onSelect(targetMmdd);
    onClose();
  };

  const parsedInputMmdd = parseDateToMmdd(inputValue);
  const submitLabel = parsedInputMmdd
    ? `${Number.parseInt(parsedInputMmdd.slice(0, 2), 10)}/${Number.parseInt(parsedInputMmdd.slice(3, 5), 10)} 이동`
    : '이동';

  const handleInputChange = (val: string) => {
    setInputValue(val);
    if (inputError) setInputError(null);

    const parsed = parseDateToMmdd(val);
    if (parsed) {
      const nextMonth = Number.parseInt(parsed.slice(0, 2), 10);
      if (nextMonth >= 1 && nextMonth <= 12) {
        setViewMonth(nextMonth);
        setMonthGridOpen(false);
      }
    }
  };

  const handleDirectSubmit = (e: Event) => {
    e.preventDefault();
    const parsed = parseDateToMmdd(inputValue);
    if (!parsed) {
      setInputError('유효한 날짜를 선택해 주세요');
      return;
    }
    setInputError(null);
    handlePick(parsed);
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
            class="relative flex h-9 items-center justify-center rounded-full border border-[var(--hwa-border)] bg-[var(--hwa-surface-subtle)] px-3.5 text-xs font-medium text-[var(--hwa-text-secondary)] transition after:absolute after:-inset-1 hover:border-[var(--hwa-border-strong)] hover:text-[var(--hwa-text)]"
          >
            {t.nav.close}
          </button>
        </div>

        {/* Native Date Picker (extracts MM-DD regardless of entered year) */}
        <form onSubmit={handleDirectSubmit} class="mt-3.5">
          <div class="flex items-center gap-1.5">
            <input
              ref={dateInputRef}
              type="date"
              value={inputValue}
              onInput={(e) => handleInputChange((e.currentTarget as HTMLInputElement).value)}
              onChange={(e) => handleInputChange((e.currentTarget as HTMLInputElement).value)}
              aria-label="날짜 선택 (연도와 무관하게 월·일만 반영)"
              class="h-10 min-w-0 flex-1 rounded-xl border border-[var(--hwa-border)] bg-[var(--hwa-surface-subtle)] px-3 text-sm font-medium tabular-nums text-[var(--hwa-text)] focus:border-[var(--hwa-accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--hwa-accent)]"
            />
            <button
              type="submit"
              class="h-10 shrink-0 rounded-xl bg-[var(--hwa-chip-active-bg)] px-3.5 text-xs font-bold tabular-nums text-[var(--hwa-chip-active-text)] transition hover:opacity-90"
            >
              {submitLabel}
            </button>
          </div>
          {inputError && (
            <p class="mt-1.5 text-[11px] font-medium text-rose-500 dark:text-rose-300" role="alert">
              {inputError}
            </p>
          )}
        </form>

        {/* Month Navigation Bar (Click Month to Toggle 1~12 Picker) */}
        <div class="mt-4 flex items-center justify-between px-0.5">
          <button
            type="button"
            onClick={() => {
              setMonthGridOpen(false);
              setViewMonth((m) => (m === 1 ? 12 : m - 1));
            }}
            class="relative flex h-9 w-9 items-center justify-center rounded-full border border-[var(--hwa-border)] bg-[var(--hwa-surface-subtle)] text-base text-[var(--hwa-text-secondary)] transition after:absolute after:-inset-1 hover:border-[var(--hwa-border-strong)] hover:text-[var(--hwa-text)]"
            aria-label="이전 달"
          >
            ‹
          </button>

          <button
            type="button"
            onClick={() => setMonthGridOpen((prev) => !prev)}
            class={`inline-flex h-9 items-center gap-1.5 rounded-full px-4 text-base font-bold tracking-[-0.02em] tabular-nums transition ${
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
            onClick={() => {
              setMonthGridOpen(false);
              setViewMonth((m) => (m === 12 ? 1 : m + 1));
            }}
            class="relative flex h-9 w-9 items-center justify-center rounded-full border border-[var(--hwa-border)] bg-[var(--hwa-surface-subtle)] text-base text-[var(--hwa-text-secondary)] transition after:absolute after:-inset-1 hover:border-[var(--hwa-border-strong)] hover:text-[var(--hwa-text)]"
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
                  onClick={() => {
                    setViewMonth(m);
                    setMonthGridOpen(false);
                  }}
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
            class="inline-flex items-center rounded-full border border-emerald-500/40 bg-emerald-500/14 px-3.5 py-1.5 text-xs font-bold text-emerald-700 transition hover:bg-emerald-500/22 active:scale-95 dark:text-emerald-200"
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
            class="rounded-full border border-[var(--hwa-border)] bg-[var(--hwa-surface-subtle)] px-3.5 py-1.5 text-xs font-semibold text-[var(--hwa-text)] transition hover:border-[var(--hwa-border-strong)] hover:bg-[var(--hwa-surface-hover)] active:scale-95"
          >
            랜덤
          </button>
        </div>
      </div>
    </div>
  );
}
