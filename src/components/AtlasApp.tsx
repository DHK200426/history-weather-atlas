import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { AtlasIndex, HistoricalEvent, Locale } from '@/types/event';
import { getMessages, buildDataUrl, buildDayPath, buildEventPath } from '@/i18n';
import { ALL_366_MMDD, isValidMmdd, pickRandomActiveDay, stepMmdd } from '@/lib/date-utils';
import { getWeatherEmoji } from '@/lib/theme';
import { useThemeMode } from '@/lib/theme-mode';
import {
  getMapStylePresets,
  readStoredMapProjection,
  readStoredMapStyle,
  saveStoredMapProjection,
  saveStoredMapStyle,
  type MapProjection,
  type MapStyleId,
  type MapStylePreset,
} from '@/lib/map-style';
import { getKstTodayParts } from '@/lib/weather-compare';
import { WorldMap } from '@/components/map/WorldMap';
import { PeekCarousel } from '@/components/map/PeekCarousel';
import { EventDetailView } from '@/components/detail/EventDetailView';
import { AboutModal } from '@/components/layout/AboutModal';
import { DatePickerModal } from '@/components/layout/DatePickerModal';

export interface AtlasAppProps {
  initialMmdd: string;
  initialEvents: HistoricalEvent[];
  /** Optional preloaded index; omitted in SSG HTML to keep pages light & lazy-load index.json once */
  atlasIndex?: AtlasIndex | null;
  activeDaysCount?: number;
  totalEvents?: number;
  locale?: Locale;
}

const indexPromiseCache: Partial<Record<Locale, Promise<AtlasIndex | null>>> = {};

function fetchAtlasIndexOnce(locale: Locale): Promise<AtlasIndex | null> {
  if (!indexPromiseCache[locale]) {
    indexPromiseCache[locale] = fetch(buildDataUrl('index.json', locale))
      .then((res) => (res.ok ? (res.json() as Promise<AtlasIndex>) : null))
      .catch(() => null);
  }
  return indexPromiseCache[locale]!;
}

function formatKoreanMmdd(mmdd: string): string {
  const [m, d] = mmdd.split('-').map((n) => Number.parseInt(n, 10));
  if (!m || !d) return mmdd;
  return `${m}월 ${d}일`;
}

export function AtlasApp({
  initialMmdd,
  initialEvents,
  atlasIndex: initialAtlasIndex = null,
  activeDaysCount = 366,
  locale = 'ko',
}: AtlasAppProps) {
  const t = getMessages(locale);
  const { theme, toggleTheme } = useThemeMode();
  const mapPresets = useMemo(() => getMapStylePresets(), []);
  const [mapStyleId, setMapStyleId] = useState<MapStyleId>(() => readStoredMapStyle());
  const [mapProjection, setMapProjection] = useState<MapProjection>(() => readStoredMapProjection());

  // Mutual-exclusive header popovers sharing the same top layer (z-50)
  const [openMenu, setOpenMenu] = useState<'none' | 'map' | 'about'>('none');
  const rightControlsRef = useRef<HTMLDivElement | null>(null);

  const cacheRef = useRef<Record<string, HistoricalEvent[]>>({
    [initialMmdd]: initialEvents,
  });

  const [atlasIndex, setAtlasIndex] = useState<AtlasIndex | null>(initialAtlasIndex);
  const [mmdd, setMmdd] = useState(initialMmdd);
  const [dayEvents, setDayEvents] = useState<HistoricalEvent[]>(initialEvents);
  const [loadingDay, setLoadingDay] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);

  const [activeEventId, setActiveEventId] = useState<string | null>(initialEvents[0]?.id ?? null);
  const [openEvent, setOpenEvent] = useState<HistoricalEvent | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);

  const todayKst = useMemo(() => getKstTodayParts(), []);
  const activeDays = useMemo(
    () => (atlasIndex ? Object.keys(atlasIndex.days).sort() : [...ALL_366_MMDD]),
    [atlasIndex],
  );

  // Close open header popover on outside pointerdown
  useEffect(() => {
    if (openMenu === 'none') return;
    const onPointerDown = (e: PointerEvent) => {
      if (rightControlsRef.current && !rightControlsRef.current.contains(e.target as Node)) {
        setOpenMenu('none');
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, [openMenu]);

  // Lazy-fetch index.json once when DatePicker opens or during idle time
  useEffect(() => {
    if (atlasIndex) return;
    if (pickerOpen) {
      void fetchAtlasIndexOnce(locale).then((idx) => {
        if (idx) setAtlasIndex(idx);
      });
      return;
    }
    const timer = window.setTimeout(() => {
      void fetchAtlasIndexOnce(locale).then((idx) => {
        if (idx) setAtlasIndex(idx);
      });
    }, 900);
    return () => window.clearTimeout(timer);
  }, [atlasIndex, pickerOpen, locale]);

  useEffect(() => {
    if (dayEvents.length === 0) {
      setActiveEventId(null);
      return;
    }
    if (!dayEvents.some((e) => e.id === activeEventId)) {
      setActiveEventId(dayEvents[0].id);
    }
  }, [dayEvents, activeEventId]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const isRoot = window.location.pathname === '/' || window.location.pathname === '';
    if (isRoot && todayKst.mmdd !== initialMmdd) {
      void loadDate(todayKst.mmdd, false);
    }
  }, [initialMmdd, todayKst.mmdd]);

  const activeEvent = useMemo(
    () => dayEvents.find((e) => e.id === activeEventId) ?? dayEvents[0] ?? null,
    [dayEvents, activeEventId],
  );

  const loadDate = async (targetMmdd: string, pushUrl: boolean = true) => {
    setMmdd(targetMmdd);
    setOpenEvent(null);
    setFetchError(null);

    if (!isValidMmdd(targetMmdd)) {
      setDayEvents([]);
      setActiveEventId(null);
      return;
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

    if (atlasIndex && !atlasIndex.days[targetMmdd]) {
      cacheRef.current[targetMmdd] = [];
      setDayEvents([]);
      setActiveEventId(null);
      return;
    }

    setLoadingDay(true);
    try {
      const res = await fetch(buildDataUrl(`days/${targetMmdd}.json`, locale));
      if (res.status === 404) {
        cacheRef.current[targetMmdd] = [];
        setDayEvents([]);
        setActiveEventId(null);
        return;
      }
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

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }

      if (e.key === 'Escape') {
        if (openMenu !== 'none') {
          setOpenMenu('none');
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

      if (openEvent || pickerOpen || openMenu !== 'none') return;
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
  }, [mmdd, openEvent, pickerOpen, openMenu]);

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
    setOpenMenu('none');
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

  const handleSelectMapStyle = (nextId: MapStyleId) => {
    setMapStyleId(nextId);
    saveStoredMapStyle(nextId);
    setOpenMenu('none');
  };

  const handleSelectProjection = (next: MapProjection) => {
    setMapProjection(next);
    saveStoredMapProjection(next);
  };

  const renderPresetIcon = (kind: MapStylePreset['kind']) => {
    switch (kind) {
      case 'satellite':
        return (
          <svg class="h-3.5 w-3.5 text-white" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="9" />
            <path d="M3.6 9h16.8" />
            <path d="M3.6 15h16.8" />
            <path d="M12 3a14 14 0 0 1 0 18" />
          </svg>
        );
      case 'relief':
        return (
          <svg class="h-3.5 w-3.5 text-white" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="m8 3 4 8 5-5 5 15H2L8 3z" />
          </svg>
        );
      case 'street':
        return (
          <svg class="h-3.5 w-3.5 text-white" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3V6z" />
            <path d="M9 3v15" />
            <path d="M15 6v15" />
          </svg>
        );
      case 'antique':
        return (
          <svg class="h-3.5 w-3.5 text-white" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="9" />
            <polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76" />
          </svg>
        );
      default:
        return (
          <svg class="h-3.5 w-3.5 text-white" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <polygon points="12 2 2 7 12 12 22 7 12 2" />
            <polyline points="2 17 12 22 22 17" />
            <polyline points="2 12 12 17 22 12" />
          </svg>
        );
    }
  };

  const activePreset = mapPresets.find((p) => p.id === mapStyleId) ?? mapPresets[0];

  return (
    <div class="relative h-dvh w-full overflow-hidden bg-[var(--hwa-bg)]">
      {/* Layer 0: World Map */}
      <WorldMap
        events={dayEvents}
        activeEventId={activeEventId}
        theme={theme}
        mapStyleId={mapStyleId}
        projection={mapProjection}
        onSelectEvent={(id) => setActiveEventId(id)}
        onOpenEvent={handleOpenEvent}
      />

      {/* Layer 40: Single-row Liquid Glass Top Header (Popovers at z-50 above all map markers) */}
      <header class="pointer-events-none fixed inset-x-0 top-0 z-40 px-2.5 pt-[max(0.6rem,env(safe-area-inset-top))] sm:px-5 sm:pt-4">
        <div class="mx-auto flex max-w-6xl flex-nowrap items-center justify-between gap-1.5 sm:gap-2">
          {/* Left Group: Brand + Date Navigation (Prev / Picker / Next) + Random Date */}
          <div class="pointer-events-auto flex min-w-0 items-center gap-1.5 sm:gap-2">
            <a
              href="/"
              onClick={(e) => {
                e.preventDefault();
                void loadDate(todayKst.mmdd, true);
              }}
              class="hwa-liquid-glass flex h-9 shrink-0 items-center gap-1.5 rounded-full px-2.5 transition hover:border-[var(--hwa-border-strong)] sm:h-10 sm:gap-2 sm:px-3.5"
              title={t.site.name}
            >
              <span class="shrink-0 text-sm leading-none" aria-hidden="true">
                {getWeatherEmoji(activeEvent?.weather.condition_code)}
              </span>
              <span class="whitespace-nowrap text-xs font-bold tracking-[-0.02em] text-[var(--hwa-text)] sm:text-sm">
                {t.site.name}
              </span>
            </a>

            {/* Date Stepper + Direct Date Picker Trigger */}
            <div class="hwa-liquid-glass flex h-9 shrink-0 items-center rounded-full p-0.5 sm:h-10 sm:p-1">
              <button
                type="button"
                onClick={() => void loadDate(stepMmdd(mmdd, -1))}
                class="flex h-7 w-7 items-center justify-center rounded-full text-sm text-[var(--hwa-text-secondary)] transition hover:bg-[var(--hwa-surface-subtle)] hover:text-[var(--hwa-text)] sm:h-8 sm:w-8 sm:text-base"
                aria-label={t.nav.prevDay}
                title="이전 날 (←)"
              >
                ‹
              </button>
              <button
                type="button"
                onClick={() => {
                  setOpenMenu('none');
                  setPickerOpen(true);
                }}
                class="flex h-7 items-center gap-1.5 rounded-full px-2 text-xs font-bold tabular-nums text-[var(--hwa-text)] transition hover:bg-[var(--hwa-surface-subtle)] sm:h-8 sm:px-3 sm:text-sm"
                aria-label={t.nav.selectDate}
              >
                <svg
                  class="hidden h-3.5 w-3.5 shrink-0 text-[var(--hwa-text-muted)] sm:block"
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
                <span class="whitespace-nowrap">{formatKoreanMmdd(mmdd)}</span>
              </button>
              <button
                type="button"
                onClick={() => void loadDate(stepMmdd(mmdd, 1))}
                class="flex h-7 w-7 items-center justify-center rounded-full text-sm text-[var(--hwa-text-secondary)] transition hover:bg-[var(--hwa-surface-subtle)] hover:text-[var(--hwa-text)] sm:h-8 sm:w-8 sm:text-base"
                aria-label={t.nav.nextDay}
                title="다음 날 (→)"
              >
                ›
              </button>
            </div>

            {/* Random Date — grouped logically right next to Date Stepper */}
            <button
              type="button"
              onClick={() => void loadDate(pickRandomActiveDay(activeDays, mmdd))}
              class="hwa-liquid-glass flex h-9 shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2.5 text-xs font-semibold text-[var(--hwa-text-secondary)] transition hover:border-[var(--hwa-border-strong)] hover:text-[var(--hwa-text)] sm:h-10 sm:px-3.5"
              title={t.nav.randomDate}
              aria-label={t.nav.randomDate}
            >
              <svg
                class="h-3.5 w-3.5 shrink-0"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <polyline points="16 3 21 3 21 8" />
                <line x1="4" y1="20" x2="21" y2="3" />
                <polyline points="21 16 21 21 16 21" />
                <line x1="15" y1="15" x2="21" y2="21" />
                <line x1="4" y1="4" x2="9" y2="9" />
              </svg>
              <span class="hidden sm:inline">랜덤</span>
            </button>
          </div>

          {/* Right Group: Map Style Popover, Theme Toggle, About Popover (same top z-50 layer) */}
          <div ref={rightControlsRef} class="pointer-events-auto relative flex shrink-0 items-center gap-1 sm:gap-1.5">
            {/* Map Style Button */}
            <div class="relative">
              <button
                type="button"
                onClick={() => setOpenMenu((m) => (m === 'map' ? 'none' : 'map'))}
                class={`hwa-liquid-glass flex h-9 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-xs font-semibold transition sm:h-10 sm:px-3.5 ${
                  openMenu === 'map'
                    ? 'border-[var(--hwa-accent-border)] text-[var(--hwa-accent-text)]'
                    : 'text-[var(--hwa-text-secondary)] hover:border-[var(--hwa-border-strong)] hover:text-[var(--hwa-text)]'
                }`}
                aria-label="지도 선택"
                aria-expanded={openMenu === 'map'}
                title="지도"
              >
                <svg
                  class="h-3.5 w-3.5 shrink-0"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  aria-hidden="true"
                >
                  <polygon points="12 2 2 7 12 12 22 7 12 2" />
                  <polyline points="2 17 12 22 22 17" />
                  <polyline points="2 12 12 17 22 12" />
                </svg>
                <span class="hidden whitespace-nowrap sm:inline">
                  {locale === 'ko' ? activePreset.labelKo : activePreset.labelEn}
                </span>
              </button>

              {openMenu === 'map' && (
                <div
                  class="hwa-liquid-popover absolute right-0 z-50 mt-2 w-52 rounded-2xl p-2"
                  role="menu"
                  aria-label="지도 선택"
                >
                  <div class="mb-2 grid grid-cols-2 gap-1 rounded-xl border border-[var(--hwa-border-subtle)] bg-[var(--hwa-surface-subtle)] p-1">
                    <button
                      type="button"
                      onClick={() => handleSelectProjection('mercator')}
                      class={`rounded-lg py-1.5 text-xs font-bold transition ${
                        mapProjection === 'mercator'
                          ? 'bg-[var(--hwa-chip-active-bg)] text-[var(--hwa-chip-active-text)] shadow-sm'
                          : 'text-[var(--hwa-text-secondary)] hover:text-[var(--hwa-text)]'
                      }`}
                    >
                      2D
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSelectProjection('globe')}
                      class={`rounded-lg py-1.5 text-xs font-bold transition ${
                        mapProjection === 'globe'
                          ? 'bg-[var(--hwa-chip-active-bg)] text-[var(--hwa-chip-active-text)] shadow-sm'
                          : 'text-[var(--hwa-text-secondary)] hover:text-[var(--hwa-text)]'
                      }`}
                    >
                      3D 지구본
                    </button>
                  </div>

                  <div class="space-y-1">
                    {mapPresets.map((preset) => {
                      const selected = preset.id === mapStyleId;
                      const [c1, c2] = preset.preview[theme];
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          role="menuitemradio"
                          aria-checked={selected}
                          onClick={() => handleSelectMapStyle(preset.id)}
                          class={`flex w-full items-center justify-between gap-2.5 rounded-xl px-2 py-1.5 text-left transition ${
                            selected
                              ? 'bg-[var(--hwa-accent-soft)] ring-1 ring-[var(--hwa-accent-border)]'
                              : 'hover:bg-[var(--hwa-surface-subtle)]'
                          }`}
                        >
                          <span class="flex items-center gap-2.5">
                            <span
                              class="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-black/15 dark:border-white/15"
                              style={{ background: `linear-gradient(135deg, ${c1} 0%, ${c2} 100%)` }}
                            >
                              {renderPresetIcon(preset.kind)}
                            </span>
                            <span
                              class={`text-xs font-semibold ${
                                selected ? 'text-[var(--hwa-accent-text)]' : 'text-[var(--hwa-text)]'
                              }`}
                            >
                              {locale === 'ko' ? preset.labelKo : preset.labelEn}
                            </span>
                          </span>
                          {selected && (
                            <span class="text-xs font-bold text-[var(--hwa-accent-text)]" aria-hidden="true">
                              ✓
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Dark / Light Circular Reveal Toggle */}
            <button
              type="button"
              onClick={(e) => toggleTheme(e)}
              class="hwa-liquid-glass flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[var(--hwa-text-secondary)] transition hover:border-[var(--hwa-border-strong)] hover:text-[var(--hwa-text)] sm:h-10 sm:w-10"
              aria-label={theme === 'dark' ? '라이트 모드로 전환' : '다크 모드로 전환'}
              title={theme === 'dark' ? '라이트 모드' : '다크 모드'}
            >
              {theme === 'dark' ? (
                <svg
                  class="h-4 w-4"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  aria-hidden="true"
                >
                  <circle cx="12" cy="12" r="4" />
                  <path d="M12 2v2" />
                  <path d="M12 20v2" />
                  <path d="m4.93 4.93 1.41 1.41" />
                  <path d="m17.66 17.66 1.41 1.41" />
                  <path d="M2 12h2" />
                  <path d="M20 12h2" />
                  <path d="m6.34 17.66-1.41 1.41" />
                  <path d="m19.07 4.93-1.41 1.41" />
                </svg>
              ) : (
                <svg
                  class="h-4 w-4"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  aria-hidden="true"
                >
                  <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
                </svg>
              )}
            </button>

            {/* About Popover (same layer & pattern as Map Style Popover) */}
            <div class="relative">
              <button
                type="button"
                onClick={() => setOpenMenu((m) => (m === 'about' ? 'none' : 'about'))}
                class={`hwa-liquid-glass flex h-9 shrink-0 items-center whitespace-nowrap rounded-full px-2.5 text-xs font-semibold transition sm:h-10 sm:px-3.5 ${
                  openMenu === 'about'
                    ? 'border-[var(--hwa-accent-border)] text-[var(--hwa-accent-text)]'
                    : 'text-[var(--hwa-text-secondary)] hover:border-[var(--hwa-border-strong)] hover:text-[var(--hwa-text)]'
                }`}
                aria-expanded={openMenu === 'about'}
              >
                소개
              </button>

              <AboutModal
                open={openMenu === 'about'}
                locale={locale}
                onClose={() => setOpenMenu('none')}
              />
            </div>
          </div>
        </div>
      </header>

      {/* Layer 20: Bottom Liquid Glass 3D Coverflow Deck */}
      {dayEvents.length > 0 || loadingDay ? (
        <PeekCarousel
          events={dayEvents}
          activeEventId={activeEventId}
          loading={loadingDay}
          locale={locale}
          onSelectEvent={(id) => setActiveEventId(id)}
          onOpenEvent={handleOpenEvent}
        />
      ) : (
        <div class="pointer-events-none fixed inset-x-0 bottom-0 z-20 flex justify-center px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-4 sm:pb-5">
          <div class="hwa-liquid-popover pointer-events-auto w-full max-w-sm rounded-2xl p-5 text-center">
            <p class="break-keep text-sm font-bold text-[var(--hwa-text)]">
              {fetchError ? '데이터를 불러오지 못했습니다' : t.map.emptyTitle}
            </p>
            {fetchError && (
              <p class="mt-1 break-keep text-xs text-[var(--hwa-text-muted)]">{fetchError}</p>
            )}
            <div class="mt-3.5 flex items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => setPickerOpen(true)}
                class="rounded-full bg-[var(--hwa-chip-active-bg)] px-4 py-2 text-xs font-bold text-[var(--hwa-chip-active-text)] transition hover:opacity-90"
              >
                날짜 선택
              </button>
              <button
                type="button"
                onClick={() => void loadDate(pickRandomActiveDay(activeDays, mmdd))}
                class="rounded-full border border-[var(--hwa-border)] bg-[var(--hwa-surface-subtle)] px-4 py-2 text-xs font-semibold text-[var(--hwa-text)] transition hover:border-[var(--hwa-border-strong)]"
              >
                랜덤
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Layer 70: Fullscreen Detail View Overlay */}
      {openEvent && (
        <EventDetailView
          event={openEvent}
          locale={locale}
          onClose={handleCloseEvent}
        />
      )}

      {/* Layer 60: Date Picker Modal */}
      <DatePickerModal
        open={pickerOpen}
        currentMmdd={mmdd}
        atlasIndex={atlasIndex}
        activeDaysCount={activeDaysCount}
        locale={locale}
        onSelect={(target) => void loadDate(target)}
        onClose={() => setPickerOpen(false)}
      />
    </div>
  );
}
