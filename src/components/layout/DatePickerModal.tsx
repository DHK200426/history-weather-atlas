import { useEffect, useMemo, useState } from 'preact/hooks';
import type { AtlasIndex, Locale } from '@/types/event';
import { getMessages } from '@/i18n';
import { ALL_366_MMDD, DAYS_IN_MONTH, getTodayKstMmdd, pickRandomActiveDay } from '@/lib/date-utils';
import { getGradeToken } from '@/lib/theme';

export interface DatePickerModalProps {
  open: boolean;
  currentMmdd: string;
  atlasIndex: AtlasIndex | null;
  activeDaysCount?: number;
  locale?: Locale;
  onSelect: (mmdd: string) => void;
  onClose: () => void;
}

const WEEKDAYS_KO = ['일', '월', '화', '수', '목', '금', '토'];
const WEEKDAYS_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
/** Reference leap year (2024) so Feb 29 is validly positioned on a real 7-column calendar grid */
const REF_LEAP_YEAR = 2024;

export function DatePickerModal({
  open,
  currentMmdd,
  atlasIndex,
  activeDaysCount = 366,
  locale = 'ko',
  onSelect,
  onClose,
}: DatePickerModalProps) {
  const t = getMessages(locale);
  const initialMonth = Number.parseInt(currentMmdd.slice(0, 2), 10) || 3;
  const [viewMonth, setViewMonth] = useState(initialMonth);

  useEffect(() => {
    if (open) {
      setViewMonth(Number.parseInt(currentMmdd.slice(0, 2), 10) || 3);
    }
  }, [open, currentMmdd]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setViewMonth((m) => (m === 1 ? 12 : m - 1));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setViewMonth((m) => (m === 12 ? 1 : m + 1));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const activeDays = useMemo(
    () => (atlasIndex ? Object.keys(atlasIndex.days).sort() : [...ALL_366_MMDD]),
    [atlasIndex],
  );

  const monthActiveCount = useMemo(() => {
    const prefix = `${String(viewMonth).padStart(2, '0')}-`;
    return activeDays.filter((d) => d.startsWith(prefix)).length;
  }, [activeDays, viewMonth]);

  // Build fixed 42-cell (6 rows × 7 cols) calendar matrix so modal height NEVER shifts between months
  const calendarCells = useMemo(() => {
    const firstWeekday = new Date(REF_LEAP_YEAR, viewMonth - 1, 1).getDay(); // 0=Sun..6=Sat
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

  if (!open) return null;

  const weekdays = locale === 'ko' ? WEEKDAYS_KO : WEEKDAYS_EN;
  const todayMmdd = getTodayKstMmdd();
  const currentDayInfo = atlasIndex?.days[currentMmdd];

  const handlePick = (targetMmdd: string) => {
    onSelect(targetMmdd);
    onClose();
  };

  return (
    <div
      class="fixed inset-0 z-50 flex items-end justify-center bg-black/72 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={t.nav.selectDate}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div class="w-full max-w-[420px] rounded-t-3xl border border-slate-700/80 bg-[#0c121e]/98 p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-slate-100 shadow-[0_24px_80px_rgba(0,0,0,0.75)] sm:rounded-3xl sm:p-6">
        <div class="mx-auto mb-3 h-1 w-10 rounded-full bg-slate-700/90 sm:hidden" />

        {/* Header */}
        <div class="flex items-center justify-between gap-2">
          <div>
            <p class="text-[10px] font-semibold tracking-[0.2em] text-slate-400 uppercase">
              HISTORY CALENDAR
            </p>
            <h2 class="font-editorial mt-0.5 text-lg font-semibold text-white">
              {t.nav.selectDate}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            class="flex h-9 items-center justify-center rounded-full border border-slate-700/80 bg-slate-900/90 px-3.5 text-xs font-medium text-slate-300 transition hover:border-slate-500 hover:text-white"
          >
            {t.nav.close}
          </button>
        </div>

        {/* 12-Month Quick Jump Strip */}
        <div
          class="mt-4 grid grid-cols-6 gap-1 rounded-2xl border border-slate-800/90 bg-slate-950/60 p-1.5"
          role="tablist"
          aria-label="월 선택"
        >
          {Array.from({ length: 12 }, (_, idx) => idx + 1).map((m) => {
            const mPrefix = `${String(m).padStart(2, '0')}-`;
            const countInMonth = activeDays.filter((d) => d.startsWith(mPrefix)).length;
            const isActiveMonth = m === viewMonth;
            return (
              <button
                key={m}
                type="button"
                role="tab"
                aria-selected={isActiveMonth}
                onClick={() => setViewMonth(m)}
                class={`relative flex h-8 items-center justify-center rounded-xl text-xs font-medium tabular-nums transition ${
                  isActiveMonth
                    ? 'bg-sky-400/22 text-white ring-1 ring-sky-400/60'
                    : countInMonth > 0
                      ? 'text-slate-200 hover:bg-slate-800/80'
                      : 'text-slate-500 hover:bg-slate-900 hover:text-slate-300'
                }`}
              >
                <span>{m}월</span>
                {countInMonth > 0 && (
                  <span
                    class={`absolute top-1 right-1 h-1.5 w-1.5 rounded-full ${
                      isActiveMonth ? 'bg-sky-300' : 'bg-slate-400/80'
                    }`}
                    aria-hidden="true"
                  />
                )}
              </button>
            );
          })}
        </div>

        {/* Month Navigation Bar */}
        <div class="mt-4 flex items-center justify-between px-1">
          <button
            type="button"
            onClick={() => setViewMonth((m) => (m === 1 ? 12 : m - 1))}
            class="flex h-9 w-9 items-center justify-center rounded-full border border-slate-800 bg-slate-900/80 text-base text-slate-200 transition hover:border-slate-600 hover:text-white"
            aria-label="이전 달"
          >
            ‹
          </button>

          <div class="text-center">
            <p class="font-editorial text-lg font-semibold tracking-tight text-white tabular-nums">
              {viewMonth}월
            </p>
            <p class="text-[11px] text-slate-400 tabular-nums">
              {monthActiveCount > 0 ? `검증 기록 ${monthActiveCount}일` : '기록 수집 예정'}
            </p>
          </div>

          <button
            type="button"
            onClick={() => setViewMonth((m) => (m === 12 ? 1 : m + 1))}
            class="flex h-9 w-9 items-center justify-center rounded-full border border-slate-800 bg-slate-900/80 text-base text-slate-200 transition hover:border-slate-600 hover:text-white"
            aria-label="다음 달"
          >
            ›
          </button>
        </div>

        {/* Weekday Header */}
        <div class="mt-3 grid grid-cols-7 gap-1 text-center text-[11px] font-medium">
          {weekdays.map((wd, idx) => (
            <span
              key={wd}
              class={
                idx === 0
                  ? 'py-1 text-rose-300/80'
                  : idx === 6
                    ? 'py-1 text-sky-300/80'
                    : 'py-1 text-slate-400'
              }
            >
              {wd}
            </span>
          ))}
        </div>

        {/* Fixed 6-Row Calendar Matrix (Zero Layout Shift) */}
        <div class="mt-1 grid min-h-[268px] grid-cols-7 gap-1">
          {calendarCells.map((cell, idx) => {
            if (!cell.day || !cell.mmdd) {
              return <div key={`empty-${idx}`} class="h-[42px]" aria-hidden="true" />;
            }
            const dayInfo = atlasIndex?.days[cell.mmdd];
            const isSelected = cell.mmdd === currentMmdd;
            const isToday = cell.mmdd === todayMmdd;
            const gradeColor = dayInfo ? getGradeToken(dayInfo.featured_grade).color : undefined;

            return (
              <button
                key={cell.mmdd}
                type="button"
                onClick={() => handlePick(cell.mmdd!)}
                title={
                  dayInfo
                    ? `${viewMonth}월 ${cell.day}일 · ${dayInfo.count}건 — ${dayInfo.featured_title}`
                    : `${viewMonth}월 ${cell.day}일`
                }
                aria-label={`${viewMonth}월 ${cell.day}일${dayInfo ? ` (기록 ${dayInfo.count}건)` : ''}`}
                aria-current={isSelected ? 'date' : undefined}
                class={`group relative flex h-[42px] flex-col items-center justify-center rounded-xl text-[13px] tabular-nums transition ${
                  isSelected
                    ? 'bg-sky-400/24 font-semibold text-white ring-1.5 ring-sky-400 shadow-[0_0_16px_rgba(56,189,248,0.28)]'
                    : dayInfo
                      ? 'border border-white/10 bg-white/[0.05] font-medium text-slate-100 hover:border-sky-300/50 hover:bg-white/[0.10]'
                      : 'border border-transparent bg-slate-900/35 text-slate-500 hover:border-slate-700/80 hover:bg-slate-800/50 hover:text-slate-200'
                }`}
              >
                <span
                  class={
                    !isSelected && !dayInfo && cell.weekday === 0
                      ? 'text-rose-300/50'
                      : !isSelected && !dayInfo && cell.weekday === 6
                        ? 'text-sky-300/50'
                        : undefined
                  }
                >
                  {cell.day}
                </span>

                {/* Active event indicator dot (colored by featured weather grade) */}
                {dayInfo ? (
                  <span class="mt-0.5 flex items-center gap-0.5" aria-hidden="true">
                    <span
                      class="h-1.5 w-1.5 rounded-full"
                      style={{ background: gradeColor }}
                    />
                    {dayInfo.count >= 2 && (
                      <span class="h-1 w-1 rounded-full bg-slate-300/70" />
                    )}
                  </span>
                ) : isToday ? (
                  <span class="mt-0.5 h-1 w-1 rounded-full bg-sky-400/80" aria-hidden="true" />
                ) : (
                  <span class="mt-0.5 h-1.5" aria-hidden="true" />
                )}
              </button>
            );
          })}
        </div>

        {/* Selected Date Summary + Quick Actions Footer */}
        <div class="mt-4 flex flex-col gap-3 border-t border-slate-800/90 pt-3.5">
          <div class="flex items-center justify-between gap-2 text-xs">
            <span class="truncate text-slate-300">
              <strong class="font-semibold text-white tabular-nums">
                {Number(currentMmdd.slice(0, 2))}월 {Number(currentMmdd.slice(3, 5))}일
              </strong>
              {currentDayInfo
                ? ` · ${currentDayInfo.count}건 (${currentDayInfo.featured_title})`
                : ' · 기록 준비 중'}
            </span>
          </div>

          <div class="flex items-center justify-between gap-2">
            <div class="flex items-center gap-2 text-[11px] text-slate-400">
              <span class="inline-flex items-center gap-1.5">
                <span class="h-1.5 w-1.5 rounded-full bg-sky-300/85" />
                검증 기록 {atlasIndex ? activeDays.length : activeDaysCount}일
              </span>
            </div>

            <div class="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => handlePick(todayMmdd)}
                class="rounded-full border border-slate-700/80 bg-slate-900/90 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-slate-500 hover:text-white"
              >
                {t.nav.today}
              </button>
              <button
                type="button"
                onClick={() => handlePick(pickRandomActiveDay(activeDays, currentMmdd))}
                class="rounded-full border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-medium text-white transition hover:border-white/40 hover:bg-white/20"
              >
                {t.nav.randomDate}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
