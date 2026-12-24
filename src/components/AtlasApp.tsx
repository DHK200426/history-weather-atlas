import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { AtlasIndex, HistoricalEvent, Locale, RegionCode, WeatherGrade } from '@/types/event';
import { getMessages, buildDataUrl, buildDayPath, buildEventPath } from '@/i18n';
import { pickRandomActiveDay, stepMmdd } from '@/lib/date-utils';
import { getGradeToken } from '@/lib/theme';
import {
  fetchComparisonWeather,
  getHistoricalNumericTemp,
  getKstTodayParts,
  type ComparisonWeatherResult,
} from '@/lib/weather-compare';
import { WorldMap } from '@/components/map/WorldMap';
import { PeekCarousel } from '@/components/map/PeekCarousel';
import { EventDetailView } from '@/components/detail/EventDetailView';
import { TrustDrawer } from '@/components/detail/TrustDrawer';
import { AboutModal } from '@/components/layout/AboutModal';
import { DatePickerModal } from '@/components/layout/DatePickerModal';

export interface AtlasAppProps {
  initialMmdd: string;
  initialEvents: HistoricalEvent[];
  atlasIndex: AtlasIndex;
  locale?: Locale;
}

function formatKoreanMmdd(mmdd: string): string {
  const [m, d] = mmdd.split('-').map((n) => Number.parseInt(n, 10));
  if (!m || !d) return mmdd;
  return `${m}월 ${d}일`;
}

export function AtlasApp({
  initialMmdd,
  initialEvents,
  atlasIndex,
  locale = 'ko',
}: AtlasAppProps) {
  const t = getMessages(locale);
  const cacheRef = useRef<Record<string, HistoricalEvent[]>>({
    [initialMmdd]: initialEvents,
  });

  const [mmdd, setMmdd] = useState(initialMmdd);
  const [dayEvents, setDayEvents] = useState<HistoricalEvent[]>(initialEvents);
  const [loadingDay, setLoadingDay] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);

  const [regionFilter, setRegionFilter] = useState<'all' | RegionCode>('all');
  const [gradeFilter, setGradeFilter] = useState<'all' | WeatherGrade>('all');

  const [activeEventId, setActiveEventId] = useState<string | null>(initialEvents[0]?.id ?? null);
  const [openEvent, setOpenEvent] = useState<HistoricalEvent | null>(null);
  const [trustEvent, setTrustEvent] = useState<HistoricalEvent | null>(null);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [isHomeMode, setIsHomeMode] = useState(true);
  const [liveCompare, setLiveCompare] = useState<ComparisonWeatherResult | null>(null);

  const todayKst = useMemo(() => getKstTodayParts(), []);
  const activeDays = useMemo(() => Object.keys(atlasIndex.days).sort(), [atlasIndex]);

  const filteredEvents = useMemo(() => {
    return dayEvents.filter((ev) => {
      if (regionFilter !== 'all' && ev.region !== regionFilter) return false;
      if (gradeFilter !== 'all' && ev.weather.grade !== gradeFilter) return false;
      return true;
    });
  }, [dayEvents, regionFilter, gradeFilter]);

  useEffect(() => {
    if (filteredEvents.length === 0) {
      setActiveEventId(null);
      return;
    }
    if (!filteredEvents.some((e) => e.id === activeEventId)) {
      setActiveEventId(filteredEvents[0].id);
    }
  }, [filteredEvents, activeEventId]);

  // Determine if user is on the default landing page ("/") vs browsing a specific date
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const isRoot = window.location.pathname === '/' || window.location.pathname === '';
    setIsHomeMode(isRoot);
    // On root landing page, if today's actual KST date has events and differs from static initialMmdd, switch to today
    if (isRoot && atlasIndex.days[todayKst.mmdd] && todayKst.mmdd !== initialMmdd) {
      void loadDate(todayKst.mmdd, false);
    }
  }, [atlasIndex, initialMmdd, todayKst.mmdd]);

  const activeEvent = useMemo(
    () => filteredEvents.find((e) => e.id === activeEventId) ?? filteredEvents[0] ?? null,
    [filteredEvents, activeEventId],
  );

  // Fetch live Today weather on home landing, or This Year / Last Year weather for a specific date
  useEffect(() => {
    if (!activeEvent) {
      setLiveCompare(null);
      return;
    }
    const controller = new AbortController();
    fetchComparisonWeather(
      activeEvent.location.lat,
      activeEvent.location.lng,
      activeEvent.mmdd,
      { forceToday: isHomeMode, signal: controller.signal },
    ).then((res) => {
      if (!controller.signal.aborted) {
        setLiveCompare(res);
      }
    });
    return () => controller.abort();
  }, [activeEvent?.id, isHomeMode]);

  const loadDate = async (targetMmdd: string, pushUrl: boolean = true) => {
    setMmdd(targetMmdd);
    setOpenEvent(null);
    setFetchError(null);
    if (pushUrl) {
      setIsHomeMode(false);
    }

    if (pushUrl && typeof window !== 'undefined') {
      const nextUrl = buildDayPath(targetMmdd, locale);
      if (window.location.pathname !== nextUrl) {
        window.history.pushState({ mmdd: targetMmdd }, '', nextUrl);
      }
    }

    if (cacheRef.current[targetMmdd]) {
      const cached = cacheRef.current[targetMmdd];
      setDayEvents(cached);
      setActiveEventId(cached[0]?.id ?? null);
      return;
    }

    if (!atlasIndex.days[targetMmdd]) {
      cacheRef.current[targetMmdd] = [];
      setDayEvents([]);
      setActiveEventId(null);
      return;
    }

    setLoadingDay(true);
    try {
      const res = await fetch(buildDataUrl(`days/${targetMmdd}.json`, locale));
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as HistoricalEvent[];
      cacheRef.current[targetMmdd] = data;
      setDayEvents(data);
      setActiveEventId(data[0]?.id ?? null);
    } catch (err) {
      setFetchError(err instanceof Error ? err.message : '데이터를 불러오지 못했습니다');
      setDayEvents([]);
      setActiveEventId(null);
    } finally {
      setLoadingDay(false);
    }
  };

  // Desktop keyboard navigation: ArrowLeft / ArrowRight for prev/next day, Escape to dismiss
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }

      if (e.key === 'Escape') {
        if (trustEvent) {
          setTrustEvent(null);
          return;
        }
        if (aboutOpen) {
          setAboutOpen(false);
          return;
        }
        if (pickerOpen) {
          setPickerOpen(false);
          return;
        }
        if (openEvent) {
          handleCloseEvent();
          return;
        }
        return;
      }

      // Only step days via arrow keys when exploring the map (no modal/detail open)
      if (openEvent || pickerOpen || aboutOpen || trustEvent) return;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        void loadDate(stepMmdd(mmdd, -1));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        void loadDate(stepMmdd(mmdd, 1));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mmdd, openEvent, pickerOpen, aboutOpen, trustEvent]);

  // Sync browser back/forward buttons cleanly
  useEffect(() => {
    const onPopState = () => {
      const segs = window.location.pathname.split('/').filter(Boolean);
      if (segs.length === 0) {
        setOpenEvent(null);
        void loadDate(initialMmdd, false);
      } else if (segs.length === 1 && /^\d{2}-\d{2}$/.test(segs[0])) {
        setOpenEvent(null);
        void loadDate(segs[0], false);
      } else if (segs.length === 2 && /^\d{2}-\d{2}$/.test(segs[0])) {
        const target = cacheRef.current[segs[0]]?.find((e) => e.slug === segs[1]) ?? null;
        setOpenEvent(target);
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [initialMmdd]);

  const handleOpenEvent = (ev: HistoricalEvent) => {
    setActiveEventId(ev.id);
    setOpenEvent(ev);
    if (typeof window !== 'undefined') {
      const eventUrl = buildEventPath(ev.mmdd, ev.slug, locale);
      if (window.location.pathname !== eventUrl) {
        window.history.pushState({ mmdd: ev.mmdd, slug: ev.slug }, '', eventUrl);
      }
    }
  };

  const handleCloseEvent = () => {
    setOpenEvent(null);
    if (typeof window !== 'undefined') {
      const dayUrl = buildDayPath(mmdd, locale);
      if (window.location.pathname !== dayUrl) {
        window.history.pushState({ mmdd }, '', dayUrl);
      }
    }
  };

  return (
    <div class="relative h-dvh w-full overflow-hidden bg-[#070b12]">
      {/* Full-screen MapLibre GL JS Dark Editorial World Map */}
      <WorldMap
        events={filteredEvents}
        activeEventId={activeEventId}
        onSelectEvent={(id) => setActiveEventId(id)}
        onOpenEvent={handleOpenEvent}
      />

      {/* Minimal Floating Top Header (safe-area aware) */}
      <header class="pointer-events-none fixed inset-x-0 top-0 z-20 px-3 pt-[max(0.75rem,env(safe-area-inset-top))] sm:px-5 sm:pt-4">
        <div class="mx-auto flex max-w-6xl flex-col gap-2">
          <div class="flex flex-wrap items-center justify-between gap-2">
            {/* Brand + Calendar Date Switcher */}
            <div class="pointer-events-auto flex flex-wrap items-center gap-2">
              <a
                href="/"
                onClick={(e) => {
                  e.preventDefault();
                  void loadDate(initialMmdd, true);
                }}
                class="flex h-10 items-center gap-2 rounded-full border border-slate-700/70 bg-[#0b101b]/90 px-3.5 backdrop-blur-xl transition hover:border-slate-500"
              >
                <span class="h-2 w-2 rounded-full bg-amber-300 shadow-[0_0_8px_rgba(216,180,108,0.85)]" />
                <span class="font-editorial text-sm font-semibold tracking-tight text-white">
                  {t.site.name}
                </span>
              </a>

              {/* Prev / Calendar Picker / Next Day Stepper */}
              <div class="flex h-10 items-center rounded-full border border-slate-700/75 bg-[#0b101b]/90 p-1 backdrop-blur-xl">
                <button
                  type="button"
                  onClick={() => void loadDate(stepMmdd(mmdd, -1))}
                  class="flex h-8 w-8 items-center justify-center rounded-full text-base text-slate-300 transition hover:bg-slate-800 hover:text-white"
                  aria-label={t.nav.prevDay}
                  title="이전 날 (←)"
                >
                  ‹
                </button>
                <button
                  type="button"
                  onClick={() => setPickerOpen(true)}
                  class="flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-semibold text-white transition hover:bg-slate-800/80"
                  aria-label={t.nav.selectDate}
                >
                  <svg
                    class="h-3.5 w-3.5 text-amber-300/90"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    aria-hidden="true"
                  >
                    <rect x="3" y="4" width="18" height="18" rx="2" />
                    <line x1="16" y1="2" x2="16" y2="6" />
                    <line x1="8" y1="2" x2="8" y2="6" />
                    <line x1="3" y1="10" x2="21" y2="10" />
                  </svg>
                  <span class="font-editorial text-sm tabular-nums">{formatKoreanMmdd(mmdd)}</span>
                  <span class="hidden font-mono text-[10px] tabular-nums text-slate-400 sm:inline">
                    {mmdd}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => void loadDate(stepMmdd(mmdd, 1))}
                  class="flex h-8 w-8 items-center justify-center rounded-full text-base text-slate-300 transition hover:bg-slate-800 hover:text-white"
                  aria-label={t.nav.nextDay}
                  title="다음 날 (→)"
                >
                  ›
                </button>
              </div>
            </div>

            {/* Right action buttons: Random Date & About/Sources */}
            <div class="pointer-events-auto flex items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                onClick={() => void loadDate(pickRandomActiveDay(activeDays, mmdd))}
                class="flex h-10 items-center gap-1 rounded-full border border-slate-700/75 bg-[#0b101b]/90 px-3.5 text-xs font-medium text-slate-200 backdrop-blur-xl transition hover:border-amber-300/60 hover:text-amber-100"
              >
                <span aria-hidden="true">✦</span>
                <span>{t.nav.randomDate}</span>
              </button>
              <button
                type="button"
                onClick={() => setAboutOpen(true)}
                class="flex h-10 items-center rounded-full border border-slate-700/75 bg-[#0b101b]/90 px-3.5 text-xs font-medium text-slate-300 backdrop-blur-xl transition hover:border-slate-500 hover:text-white"
              >
                {t.nav.about}
              </button>
            </div>
          </div>

          {/* Compact Filter & Live Event Counter Strip */}
          <div class="pointer-events-auto flex flex-wrap items-center gap-1.5">
            <div class="flex items-center rounded-full border border-slate-800/90 bg-[#0b101b]/84 p-0.5 text-[11px] backdrop-blur-xl">
              {(['all', 'kr', 'world'] as const).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setRegionFilter(r)}
                  class={`rounded-full px-2.5 py-1 font-medium transition ${
                    regionFilter === r
                      ? 'bg-slate-200 text-slate-950'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {r === 'all' ? t.filters.all : r === 'kr' ? t.filters.kr : t.filters.world}
                </button>
              ))}
            </div>

            <div class="flex items-center gap-1 rounded-full border border-slate-800/90 bg-[#0b101b]/84 px-1.5 py-0.5 text-[11px] backdrop-blur-xl">
              <button
                type="button"
                onClick={() => setGradeFilter('all')}
                class={`rounded-full px-2 py-0.5 font-medium transition ${
                  gradeFilter === 'all' ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {t.filters.gradePrefix} {t.filters.all}
              </button>
              {(['S', 'A', 'B', 'C'] as const).map((g) => {
                const gt = getGradeToken(g);
                const selected = gradeFilter === g;
                return (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setGradeFilter(selected ? 'all' : g)}
                    class="rounded-full px-2 py-0.5 font-semibold transition"
                    style={
                      selected
                        ? { color: gt.color, background: gt.bg, border: `1px solid ${gt.border}` }
                        : { color: '#94a3b8', border: '1px solid transparent' }
                    }
                  >
                    {g}
                  </button>
                );
              })}
            </div>

            <span
              class="rounded-full border border-slate-800/80 bg-[#0b101b]/78 px-2.5 py-1 text-[11px] tabular-nums text-slate-300 backdrop-blur-md"
              aria-live="polite"
            >
              {loadingDay ? '불러오는 중…' : `${filteredEvents.length}${t.map.eventsOnDay}`}
            </span>

            {/* Live Today (on home) or This-Year/Last-Year comparison pill for active pin */}
            {activeEvent && liveCompare && liveCompare.tempMeanC !== null && (() => {
              const histTemp = getHistoricalNumericTemp(activeEvent);
              const diff = histTemp !== null ? Number((liveCompare.tempMeanC - histTemp).toFixed(1)) : null;
              const prefix =
                liveCompare.mode === 'today'
                  ? `오늘 ${activeEvent.location.name}`
                  : liveCompare.mode === 'this-year'
                    ? `올해 같은 날`
                    : liveCompare.mode === 'last-year'
                      ? `작년 같은 날`
                      : `${liveCompare.targetYear}년`;
              return (
                <button
                  type="button"
                  onClick={() => handleOpenEvent(activeEvent)}
                  class="inline-flex items-center gap-1.5 rounded-full border border-sky-400/30 bg-sky-950/70 px-2.5 py-1 text-[11px] tabular-nums text-sky-100 backdrop-blur-md transition hover:border-sky-300/60"
                  title={`${liveCompare.labelKo} · ${activeEvent.location.name} 기상 비교`}
                >
                  <span
                    class={`h-1.5 w-1.5 rounded-full ${
                      liveCompare.isCurrentLive ? 'bg-emerald-300' : 'bg-sky-300'
                    }`}
                  />
                  <span class="max-w-[110px] truncate text-sky-200/90">{prefix}</span>
                  <strong class="font-mono font-semibold text-white">
                    {liveCompare.tempMeanC.toFixed(1)}°C
                  </strong>
                  <span class="hidden text-slate-300 sm:inline">{liveCompare.conditionLabel}</span>
                  {diff !== null && Math.abs(diff) >= 0.2 && (
                    <span class={`font-mono text-[10px] ${diff > 0 ? 'text-amber-300' : 'text-sky-300'}`}>
                      ({diff > 0 ? `+${diff.toFixed(1)}°` : `${diff.toFixed(1)}°`})
                    </span>
                  )}
                </button>
              );
            })()}
          </div>
        </div>
      </header>

      {/* Bottom Swipe Peek Cards OR Honest Empty-Date Fallback */}
      {filteredEvents.length > 0 || loadingDay ? (
        <PeekCarousel
          events={filteredEvents}
          activeEventId={activeEventId}
          loading={loadingDay}
          locale={locale}
          onSelectEvent={(id) => setActiveEventId(id)}
          onOpenEvent={handleOpenEvent}
          onOpenTrust={(ev) => setTrustEvent(ev)}
        />
      ) : (
        <div class="pointer-events-none fixed inset-x-0 bottom-0 z-20 flex justify-center px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
          <div class="pointer-events-auto w-full max-w-md rounded-2xl border border-slate-700/80 bg-[#0b101b]/94 p-5 text-center shadow-2xl backdrop-blur-xl">
            <p class="font-editorial break-keep text-base font-semibold text-white">
              {fetchError ? '날짜 스냅샷을 불러오지 못했습니다' : t.map.emptyTitle}
            </p>
            <p class="mt-1.5 break-keep text-xs leading-relaxed text-slate-400">
              {fetchError ?? t.map.emptyDescription}
            </p>
            {dayEvents.length > 0 && (regionFilter !== 'all' || gradeFilter !== 'all') ? (
              <button
                type="button"
                onClick={() => {
                  setRegionFilter('all');
                  setGradeFilter('all');
                }}
                class="mt-3.5 rounded-full border border-sky-400/50 bg-sky-400/15 px-4 py-2 text-xs font-medium text-sky-100 transition hover:bg-sky-400/25"
              >
                필터 초기화 ({dayEvents.length}건 보기)
              </button>
            ) : (
              <div class="mt-4 flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => setPickerOpen(true)}
                  class="rounded-full border border-sky-400/45 bg-sky-400/15 px-4 py-2 text-xs font-medium text-sky-100 transition hover:bg-sky-400/25"
                >
                  달력에서 기록일 보기
                </button>
                <button
                  type="button"
                  onClick={() => void loadDate(pickRandomActiveDay(activeDays, mmdd))}
                  class="rounded-full border border-amber-300/40 bg-amber-400/15 px-4 py-2 text-xs font-medium text-amber-100 transition hover:bg-amber-400/25"
                >
                  ✦ {t.nav.randomDate}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Immersive 1-Slide -> 2-Slide Detail View Overlay */}
      {openEvent && (
        <EventDetailView
          event={openEvent}
          locale={locale}
          onClose={handleCloseEvent}
        />
      )}

      {/* Provenance & Trust Drawer (accessible directly from Peek cards) */}
      <TrustDrawer
        event={trustEvent}
        locale={locale}
        onClose={() => setTrustEvent(null)}
      />

      {/* Calendar Date Picker Modal */}
      <DatePickerModal
        open={pickerOpen}
        currentMmdd={mmdd}
        atlasIndex={atlasIndex}
        locale={locale}
        onSelect={(target) => void loadDate(target)}
        onClose={() => setPickerOpen(false)}
      />

      {/* About / Data Stack / Support Modal */}
      <AboutModal
        open={aboutOpen}
        locale={locale}
        onClose={() => setAboutOpen(false)}
      />
    </div>
  );
}
