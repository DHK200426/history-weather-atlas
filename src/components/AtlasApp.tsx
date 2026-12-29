import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { lazy, Suspense } from 'preact/compat';
import type { AtlasIndex, HistoricalEvent, Locale } from '@/types/event';
import { getMessages, buildDataUrl, buildDayPath, buildEventPath } from '@/i18n';
import { ALL_366_MMDD, isValidMmdd, pickRandomActiveDay, stepMmdd } from '@/lib/date-utils';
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
import { PeekCarousel, type RegionFilter } from '@/components/map/PeekCarousel';
import { AboutModal } from '@/components/layout/AboutModal';
import { DatePickerModal } from '@/components/layout/DatePickerModal';
import { FeedbackModal } from '@/components/layout/FeedbackModal';
import {
  hasSeenOnboarding,
  markOnboardingSeen,
  OnboardingModal,
} from '@/components/layout/OnboardingModal';
import { CustomDayModal } from '@/components/custom/CustomDayModal';
import {
  buildCustomRecordId,
  fetchArchiveDayWeather,
  parseCustomShareParams,
  saveCustomDay,
  type CustomDayRecord,
} from '@/lib/custom-day';
import {
  buildMyDaySharePath,
  buildPinFromRecord,
  buildRecordFromPin,
  deleteMyDayPin,
  findSavedRecordForPin,
  isMyDayEventId,
  loadMyDayPins,
  myDayEventId,
  myDayPinIdFromEventId,
  myDayPinFromShareParams,
  myDayPinToEvent,
  parseMyDayShareParams,
  saveMyDayPin,
  summarizeMyDayWeather,
  type MyDayPin,
} from '@/lib/my-day-pins';
import { useAnimatedPresence, useAnimatedValue } from '@/lib/use-animated-presence';

export interface AtlasAppProps {
  initialMmdd: string;
  initialEvents?: HistoricalEvent[];
  atlasIndex?: AtlasIndex | null;
  activeDaysCount?: number;
  totalEvents?: number;
  locale?: Locale;
}

// EventDetailView (~36 KB wire) is split out of the initial map bundle and loaded on demand.
const EventDetailView = lazy(() =>
  import('@/components/detail/EventDetailView').then((m) => ({ default: m.EventDetailView })),
);

// Custom-day result overlay is also on-demand (it pulls SkyBackdrop / postcard export with it).
const CustomDayResultView = lazy(() =>
  import('@/components/custom/CustomDayResultView').then((m) => ({ default: m.CustomDayResultView })),
);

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
  initialEvents = [],
  atlasIndex: initialAtlasIndex = null,
  activeDaysCount = 366,
  locale = 'ko',
}: AtlasAppProps) {
  const t = getMessages(locale);
  const { theme, toggleTheme } = useThemeMode();
  const mapPresets = useMemo(() => getMapStylePresets(), []);
  const [mapStyleId, setMapStyleId] = useState<MapStyleId>(() => readStoredMapStyle());
  const [mapProjection, setMapProjection] = useState<MapProjection>(() => readStoredMapProjection());

  const [openMenu, setOpenMenu] = useState<'none' | 'map' | 'about'>('none');
  const rightControlsRef = useRef<HTMLDivElement | null>(null);
  const aboutTriggerRef = useRef<HTMLButtonElement | null>(null);
  const mainBgRef = useRef<HTMLDivElement | null>(null);

  const todayKst = useMemo(() => getKstTodayParts(), []);
  const isRootOnBoot =
    typeof window !== 'undefined' &&
    (window.location.pathname === '/' || window.location.pathname === '');
  const initialResolvedMmdd = isRootOnBoot ? todayKst.mmdd : initialMmdd;
  const hasInitialEvents = initialEvents.length > 0 && initialResolvedMmdd === initialMmdd;
  const initialResolvedEvents = hasInitialEvents ? initialEvents : [];

  const cacheRef = useRef<Record<string, HistoricalEvent[]>>(
    initialEvents.length > 0 ? { [initialMmdd]: initialEvents } : {},
  );
  const loadRequestIdRef = useRef(0);
  const loadAbortRef = useRef<AbortController | null>(null);

  const [atlasIndex, setAtlasIndex] = useState<AtlasIndex | null>(initialAtlasIndex);
  const [mmdd, setMmdd] = useState(initialResolvedMmdd);
  const [dayEvents, setDayEvents] = useState<HistoricalEvent[]>(initialResolvedEvents);
  const [regionFilter, setRegionFilter] = useState<RegionFilter>('all');
  const [loadingDay, setLoadingDay] = useState(!hasInitialEvents);
  const [fetchError, setFetchError] = useState<string | null>(null);

  const [activeEventId, setActiveEventId] = useState<string | null>(
    initialResolvedEvents[0]?.id ?? null,
  );
  const [hoveredEventId, setHoveredEventId] = useState<string | null>(null);
  const [openEvent, setOpenEvent] = useState<HistoricalEvent | null>(null);
  const [trustOpen, setTrustOpen] = useState(false);
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [customModalOpen, setCustomModalOpen] = useState(false);
  const [customRecord, setCustomRecord] = useState<CustomDayRecord | null>(null);
  const [customLoading, setCustomLoading] = useState(false);
  const [customNotice, setCustomNotice] = useState<string | null>(null);
  const [customViewSource, setCustomViewSource] = useState<'own' | 'shared' | null>(null);

  // Local "내 날" map pins (hwa_my_days_v1) + optional shared pin received via ?my=...
  const [myPins, setMyPins] = useState<MyDayPin[]>(() => loadMyDayPins());
  const [sharedPin, setSharedPin] = useState<MyDayPin | null>(null);

  const openEventRef = useRef<HistoricalEvent | null>(openEvent);
  openEventRef.current = openEvent;
  const customRecordRef = useRef<CustomDayRecord | null>(customRecord);
  customRecordRef.current = customRecord;
  const mmddRef = useRef(mmdd);
  mmddRef.current = mmdd;
  const myPinsRef = useRef<MyDayPin[]>(myPins);
  myPinsRef.current = myPins;
  const sharedPinRef = useRef<MyDayPin | null>(sharedPin);
  sharedPinRef.current = sharedPin;
  const sharedRecordRef = useRef<CustomDayRecord | null>(null);
  const customViewSourceRef = useRef<'own' | 'shared' | null>(customViewSource);
  customViewSourceRef.current = customViewSource;

  // Rolling random date reel + directional date step transition state
  const [rollingMmdd, setRollingMmdd] = useState<string | null>(null);
  const [dateMotion, setDateMotion] = useState<'idle' | 'roll' | 'land' | 'next' | 'prev'>('idle');
  const [dateAnimKey, setDateAnimKey] = useState(0);
  const [shuffleSpinKey, setShuffleSpinKey] = useState(0);
  const rollTimersRef = useRef<number[]>([]);

  const mapMenuAnim = useAnimatedPresence(openMenu === 'map', 130);
  const detailOverlay = useAnimatedValue(openEvent, 180);
  const customOverlay = useAnimatedValue(customRecord, 180);
  const modalOpen =
    onboardingOpen || pickerOpen || customModalOpen || Boolean(customRecord) || Boolean(openEvent);

  useEffect(() => {
    const el = mainBgRef.current as (HTMLDivElement & { inert?: boolean }) | null;
    if (!el) return;
    el.inert = modalOpen;
    if (modalOpen) {
      el.setAttribute('inert', '');
      el.setAttribute('aria-hidden', 'true');
    } else {
      el.removeAttribute('inert');
      el.removeAttribute('aria-hidden');
    }
  }, [modalOpen]);

  const clearRollTimers = () => {
    for (const id of rollTimersRef.current) {
      window.clearTimeout(id);
    }
    rollTimersRef.current = [];
  };

  useEffect(() => () => {
    clearRollTimers();
    loadAbortRef.current?.abort();
  }, []);

  const activeDays = useMemo(
    () => (atlasIndex ? Object.keys(atlasIndex.days).sort() : [...ALL_366_MMDD]),
    [atlasIndex],
  );

  const regionCounts = useMemo(() => {
    let kr = 0;
    let world = 0;
    for (const ev of dayEvents) {
      if (ev.region === 'kr') kr += 1;
      else world += 1;
    }
    return { all: dayEvents.length, kr, world };
  }, [dayEvents]);

  const filteredEvents = useMemo(
    () => (regionFilter === 'all' ? dayEvents : dayEvents.filter((ev) => ev.region === regionFilter)),
    [dayEvents, regionFilter],
  );

  // "내 날" pins for the visible MM-DD (own list + received shared pin) join the map & bottom deck
  const myDayDeckEvents = useMemo(() => {
    const byId = new Map<string, MyDayPin>();
    for (const pin of myPins) {
      if (pin.date.slice(5, 10) === mmdd) byId.set(pin.id, pin);
    }
    if (sharedPin && sharedPin.date.slice(5, 10) === mmdd && !byId.has(sharedPin.id)) {
      byId.set(sharedPin.id, sharedPin);
    }
    return Array.from(byId.values()).map(myDayPinToEvent);
  }, [myPins, sharedPin, mmdd]);

  const deckEvents = useMemo(
    () => [...filteredEvents, ...myDayDeckEvents],
    [filteredEvents, myDayDeckEvents],
  );

  useEffect(() => {
    // While the About popover is open, hide the map attribution ⓘ (and its render layer) so nothing
    // bleeds through or peeks out behind the popover.
    const mapEl = typeof document !== 'undefined' ? document.getElementById('hwa-map') : null;
    mapEl?.classList.toggle('hwa-menu-open', openMenu === 'about');
  }, [openMenu]);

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

  // index.json (366-day summary) is only needed when the date picker opens — no idle auto-prefetch.
  useEffect(() => {
    if (atlasIndex || !pickerOpen) return;
    void fetchAtlasIndexOnce(locale).then((idx) => {
      if (idx) setAtlasIndex(idx);
    });
  }, [atlasIndex, pickerOpen, locale]);

  useEffect(() => {
    if (deckEvents.length === 0) {
      setActiveEventId(null);
      return;
    }
    if (!deckEvents.some((e) => e.id === activeEventId)) {
      setActiveEventId(deckEvents[0].id);
    }
  }, [deckEvents, activeEventId]);

  const flashNotice = (message: string, ms: number = 3000) => {
    setCustomNotice(message);
    window.setTimeout(() => {
      setCustomNotice((cur) => (cur === message ? null : cur));
    }, ms);
  };

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const isRoot = window.location.pathname === '/' || window.location.pathname === '';
    const search = window.location.search;
    const params = search ? new URLSearchParams(search) : null;

    // Shared "내 날" pin URL: ?my=1&date=YYYY-MM-DD&lat=..&lng=..&place=..&title=..
    if (params?.has('my')) {
      const parsedMy = parseMyDayShareParams(search);
      if (!parsedMy) {
        flashNotice(t.customDay.invalidMyDayLink, 3500);
        // Strip the malformed query and fall back to the normal map view
        window.history.replaceState({}, '', window.location.pathname);
        if (isRoot && !hasInitialEvents) {
          void loadDate(todayKst.mmdd, false);
        }
        return;
      }

      const targetMmdd = parsedMy.date.slice(5, 10);
      const parsedPin = myDayPinFromShareParams(parsedMy);
      const ownExisting = myPinsRef.current.find((p) => p.id === parsedPin.id) ?? null;
      const activePin = ownExisting ?? parsedPin;
      if (!ownExisting) {
        sharedPinRef.current = parsedPin;
        setSharedPin(parsedPin);
      }

      // Reload-safe deep link: /MM-DD/?my=1&date=...
      const canonicalPath = buildMyDaySharePath(parsedMy);
      if (`${window.location.pathname}${window.location.search}` !== canonicalPath) {
        window.history.replaceState({ mmdd: targetMmdd }, '', canonicalPath);
      }
      setActiveEventId(myDayEventId(activePin.id));

      if (mmddRef.current !== targetMmdd || !hasInitialEvents) {
        void loadDate(targetMmdd, false).then((loaded) => {
          if (loaded) setActiveEventId(myDayEventId(activePin.id));
        });
      }

      if (!ownExisting) {
        // Recipient side re-fetches the day's real weather via the existing Open-Meteo Archive API
        // (no weather numbers ride inside the share URL).
        const controller = new AbortController();
        setCustomLoading(true);
        fetchArchiveDayWeather(parsedMy.lat, parsedMy.lon, parsedMy.date, controller.signal)
          .then((weather) => {
            if (controller.signal.aborted) return;
            const rec = buildRecordFromPin(parsedPin, weather);
            sharedRecordRef.current = rec;
            const summary = summarizeMyDayWeather(weather);
            setSharedPin((prev) => {
              if (!prev || prev.id !== parsedPin.id) return prev;
              const next = { ...prev, weather: summary };
              sharedPinRef.current = next;
              return next;
            });
          })
          .catch(() => {
            // Pin still shows on the map; opening its detail view retries the fetch.
          })
          .finally(() => {
            if (!controller.signal.aborted) setCustomLoading(false);
          });
        return () => controller.abort();
      }
      return;
    }

    if (isRoot && !hasInitialEvents) {
      void loadDate(todayKst.mmdd, false);
    }

    // Legacy shared custom day URL (?custom=1&d=...&lat=...&lon=...&city=...&t=...)
    if (params?.get('custom') !== '1') {
      if (!hasSeenOnboarding()) {
        setOnboardingOpen(true);
      }
      return;
    }

    const parsed = parseCustomShareParams(search);
    if (!parsed) {
      flashNotice('유효하지 않은 공유 링크입니다 (1940년~어제 날짜만 지원).', 3500);
      return;
    }

    const controller = new AbortController();
    setCustomLoading(true);
    fetchArchiveDayWeather(parsed.lat, parsed.lon, parsed.date, controller.signal)
      .then((weather) => {
        if (controller.signal.aborted) return;
        const effectiveDate = weather.resolvedDate ?? parsed.date;
        const rec: CustomDayRecord = {
          id: buildCustomRecordId(effectiveDate, parsed.lat, parsed.lon),
          title: parsed.title,
          date: effectiveDate,
          city: parsed.city,
          country: '',
          lat: parsed.lat,
          lon: parsed.lon,
          weather,
          createdAt: new Date().toISOString(),
        };
        customRecordRef.current = rec;
        customViewSourceRef.current = 'own';
        setCustomViewSource('own');
        setCustomRecord(rec);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setCustomNotice('공유된 날의 기상 정보를 불러오지 못했습니다.');
          window.setTimeout(() => setCustomNotice(null), 3500);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setCustomLoading(false);
      });

    return () => controller.abort();
  }, [initialMmdd, todayKst.mmdd]);

  const loadDate = async (
    targetMmdd: string,
    pushUrl: boolean = true,
  ): Promise<HistoricalEvent[] | null> => {
    clearRollTimers();
    loadAbortRef.current?.abort();
    loadAbortRef.current = null;
    const reqId = ++loadRequestIdRef.current;

    setRollingMmdd(null);
    setMmdd(targetMmdd);
    openEventRef.current = null;
    setOpenEvent(null);
    setHoveredEventId(null);
    setFetchError(null);
    // Reset the region filter when the date changes so a previous filter never hides the new day's records
    setRegionFilter('all');

    if (!isValidMmdd(targetMmdd)) {
      setDayEvents([]);
      setActiveEventId(null);
      setLoadingDay(false);
      return [];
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
      setLoadingDay(false);
      return cached;
    }

    if (atlasIndex && !atlasIndex.days[targetMmdd]) {
      cacheRef.current[targetMmdd] = [];
      setDayEvents([]);
      setActiveEventId(null);
      setLoadingDay(false);
      return [];
    }

    const controller = new AbortController();
    loadAbortRef.current = controller;
    setLoadingDay(true);
    try {
      const res = await fetch(buildDataUrl(`days/${targetMmdd}.json`, locale), {
        signal: controller.signal,
      });
      if (reqId !== loadRequestIdRef.current) return null;
      if (res.status === 404) {
        cacheRef.current[targetMmdd] = [];
        setDayEvents([]);
        setActiveEventId(null);
        return [];
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as HistoricalEvent[];
      if (reqId !== loadRequestIdRef.current) return null;
      cacheRef.current[targetMmdd] = data;
      setDayEvents(data);
      setActiveEventId(data[0]?.id ?? null);
      return data;
    } catch (err) {
      if (controller.signal.aborted || reqId !== loadRequestIdRef.current) return null;
      console.warn('[AtlasApp] failed to load day snapshot:', targetMmdd, err);
      setFetchError('날씨 기록을 불러오지 못했습니다. 네트워크 확인 후 다시 시도해 주세요.');
      setDayEvents([]);
      setActiveEventId(null);
      return null;
    } finally {
      if (reqId === loadRequestIdRef.current) {
        setLoadingDay(false);
      }
    }
  };

  // Keyboard shortcuts: ←/→ switches event cards; Shift+←/→ (or [/]) switches date
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }

      if (e.key === 'Escape') {
        if (onboardingOpen) {
          e.preventDefault();
          handleCloseOnboarding();
          return;
        }
        if (feedbackOpen) {
          e.preventDefault();
          setFeedbackOpen(false);
          return;
        }
        if (openMenu !== 'none') {
          e.preventDefault();
          setOpenMenu('none');
          return;
        }
        if (pickerOpen) {
          e.preventDefault();
          setPickerOpen(false);
          return;
        }
        if (customModalOpen) {
          e.preventDefault();
          setCustomModalOpen(false);
          return;
        }
        if (customRecord) {
          e.preventDefault();
          handleCloseCustomRecord();
          return;
        }
        if (trustOpen) {
          return;
        }
        if (openEvent) {
          e.preventDefault();
          handleCloseEvent();
          return;
        }
        return;
      }

      if (e.altKey || e.ctrlKey || e.metaKey) return;
      if (onboardingOpen || feedbackOpen || openEvent || pickerOpen || customModalOpen || customRecord || openMenu !== 'none') return;

      if ((e.shiftKey && e.key === 'ArrowLeft') || e.key === '[') {
        e.preventDefault();
        stepDateWithMotion(-1);
      } else if ((e.shiftKey && e.key === 'ArrowRight') || e.key === ']') {
        e.preventDefault();
        stepDateWithMotion(1);
      } else if (e.key === 'ArrowLeft' && filteredEvents.length > 1) {
        e.preventDefault();
        const idx = Math.max(0, filteredEvents.findIndex((ev) => ev.id === activeEventId));
        setActiveEventId(filteredEvents[(idx - 1 + filteredEvents.length) % filteredEvents.length].id);
      } else if (e.key === 'ArrowRight' && filteredEvents.length > 1) {
        e.preventDefault();
        const idx = Math.max(0, filteredEvents.findIndex((ev) => ev.id === activeEventId));
        setActiveEventId(filteredEvents[(idx + 1) % filteredEvents.length].id);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mmdd, filteredEvents, activeEventId, onboardingOpen, feedbackOpen, openEvent, trustOpen, pickerOpen, customModalOpen, customRecord, openMenu]);

  useEffect(() => {
    const onPopState = () => {
      if (customRecordRef.current && !window.history.state?.customOverlay) {
        customRecordRef.current = null;
        setCustomRecord(null);
      }

      const segs = window.location.pathname.split('/').filter(Boolean);
      if (segs.length === 0) {
        openEventRef.current = null;
        setOpenEvent(null);
        setTrustOpen(false);
        if (mmddRef.current !== todayKst.mmdd) {
          void loadDate(todayKst.mmdd, false);
        }
      } else if (segs.length === 1 && /^\d{2}-\d{2}$/.test(segs[0])) {
        openEventRef.current = null;
        setOpenEvent(null);
        setTrustOpen(false);
        if (segs[0] !== mmddRef.current) {
          void loadDate(segs[0], false);
        }
      } else if (segs.length === 2 && /^\d{2}-\d{2}$/.test(segs[0])) {
        const targetMmdd = segs[0];
        const targetSlug = segs[1];
        setTrustOpen(false);
        void (async () => {
          let list = cacheRef.current[targetMmdd];
          if (!list) {
            const loaded = await loadDate(targetMmdd, false);
            if (!loaded) return;
            const curSegs = window.location.pathname.split('/').filter(Boolean);
            if (curSegs.length !== 2 || curSegs[0] !== targetMmdd || curSegs[1] !== targetSlug) return;
            list = loaded;
          } else if (mmddRef.current !== targetMmdd) {
            setMmdd(targetMmdd);
            setDayEvents(list);
            setRegionFilter('all');
            setFetchError(null);
            setLoadingDay(false);
          }
          const target = list.find((e) => e.slug === targetSlug) ?? null;
          if (target) {
            setActiveEventId(target.id);
          }
          openEventRef.current = target;
          setOpenEvent(target);
        })();
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [todayKst.mmdd]);

  const handleOpenEvent = (ev: HistoricalEvent) => {
    if (isMyDayEventId(ev.id)) {
      const pinId = myDayPinIdFromEventId(ev.id);
      if (!pinId) return;
      setActiveEventId(ev.id);
      setHoveredEventId(null);
      setOpenMenu('none');
      const own = myPinsRef.current.find((p) => p.id === pinId);
      if (own) {
        void openMyDayPinResult(own, 'own');
        return;
      }
      const shared = sharedPinRef.current;
      if (shared && shared.id === pinId) {
        void openMyDayPinResult(shared, 'shared');
      }
      return;
    }
    const alreadyInOverlay = Boolean(openEventRef.current);
    setActiveEventId(ev.id);
    setHoveredEventId(null);
    setOpenMenu('none');
    openEventRef.current = ev;
    setOpenEvent(ev);
    if (typeof window !== 'undefined') {
      const eventUrl = buildEventPath(ev.mmdd, ev.slug, locale);
      if (window.location.pathname !== eventUrl) {
        if (alreadyInOverlay && window.history.state?.openedFromOverlay) {
          window.history.replaceState(
            { mmdd: ev.mmdd, slug: ev.slug, openedFromOverlay: true },
            '',
            eventUrl,
          );
        } else {
          window.history.pushState(
            { mmdd: ev.mmdd, slug: ev.slug, openedFromOverlay: true },
            '',
            eventUrl,
          );
        }
      }
    }
  };

  const handleCloseEvent = () => {
    if (!openEventRef.current) return;
    openEventRef.current = null;
    setOpenEvent(null);
    setTrustOpen(false);
    if (typeof window !== 'undefined') {
      if (window.history.state?.openedFromOverlay) {
        window.history.back();
      } else {
        const dayUrl = buildDayPath(mmddRef.current, locale);
        if (window.location.pathname !== dayUrl) {
          window.history.replaceState({ mmdd: mmddRef.current }, '', dayUrl);
        }
      }
    }
  };

  const handleOpenCustomRecord = (rec: CustomDayRecord, source: 'own' | 'shared' = 'own') => {
    const alreadyOpen = Boolean(customRecordRef.current);
    customRecordRef.current = rec;
    customViewSourceRef.current = source;
    setCustomViewSource(source);
    setCustomModalOpen(false);
    setCustomRecord(rec);
    if (typeof window !== 'undefined') {
      const prevState =
        window.history.state && typeof window.history.state === 'object'
          ? (window.history.state as Record<string, unknown>)
          : {};
      const nextState = { ...prevState, customOverlay: true, customRecordId: rec.id };
      const url = `${window.location.pathname}${window.location.search}`;
      if (alreadyOpen && window.history.state?.customOverlay) {
        window.history.replaceState(nextState, '', url);
      } else {
        window.history.pushState(nextState, '', url);
      }
    }
  };

  const handleCloseCustomRecord = () => {
    if (!customRecordRef.current) return;
    customRecordRef.current = null;
    setCustomRecord(null);
    if (typeof window !== 'undefined') {
      if (window.history.state?.customOverlay) {
        window.history.back();
      } else if (window.location.search.includes('custom=1')) {
        window.history.replaceState({}, '', window.location.pathname);
      }
    }
  };

  const handleCloseOnboarding = () => {
    markOnboardingSeen();
    setOnboardingOpen(false);
  };

  const stepDateWithMotion = (delta: -1 | 1) => {
    clearRollTimers();
    setRollingMmdd(null);
    setDateMotion(delta > 0 ? 'next' : 'prev');
    setDateAnimKey((k) => k + 1);
    void loadDate(stepMmdd(mmdd, delta));
  };

  const selectDateWithMotion = (targetMmdd: string) => {
    clearRollTimers();
    setRollingMmdd(null);
    setDateMotion(targetMmdd >= mmdd ? 'next' : 'prev');
    setDateAnimKey((k) => k + 1);
    void loadDate(targetMmdd, true);
  };

  /**
   * Decelerating vertical slot-reel cascade ("촤르륵") for random date selection.
   * Prefetches the final target date's JSON in parallel so events appear immediately on landing.
   */
  const triggerRandomDate = () => {
    clearRollTimers();
    setOpenMenu('none');
    setPickerOpen(false);
    const targetMmdd = pickRandomActiveDay(activeDays, rollingMmdd ?? mmdd);

    // Prefetch target snapshot while the reel spins
    if (!cacheRef.current[targetMmdd] && (!atlasIndex || atlasIndex.days[targetMmdd])) {
      void fetch(buildDataUrl(`days/${targetMmdd}.json`, locale))
        .then((res) => (res.ok ? (res.json() as Promise<HistoricalEvent[]>) : null))
        .then((data) => {
          if (data) cacheRef.current[targetMmdd] = data;
        })
        .catch(() => {});
    }

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion || activeDays.length < 3) {
      setDateMotion('land');
      setDateAnimKey((k) => k + 1);
      void loadDate(targetMmdd, true);
      return;
    }

    setShuffleSpinKey((k) => k + 1);

    // Build 10 decelerating intermediate dates before landing on targetMmdd
    const intervals = [32, 36, 40, 46, 54, 64, 78, 96, 120, 150];
    const frames: string[] = [];
    let prev = rollingMmdd ?? mmdd;
    for (let i = 0; i < intervals.length; i++) {
      let pick = pickRandomActiveDay(activeDays, prev);
      if (pick === targetMmdd && activeDays.length > 2) {
        pick = pickRandomActiveDay(activeDays, targetMmdd);
      }
      frames.push(pick);
      prev = pick;
    }

    let elapsed = 0;
    frames.forEach((frameMmdd, idx) => {
      const id = window.setTimeout(() => {
        setRollingMmdd(frameMmdd);
        setDateMotion('roll');
        setDateAnimKey((k) => k + 1);
      }, elapsed);
      rollTimersRef.current.push(id);
      elapsed += intervals[idx];
    });

    const landId = window.setTimeout(() => {
      setRollingMmdd(null);
      setDateMotion('land');
      setDateAnimKey((k) => k + 1);
      void loadDate(targetMmdd, true);
    }, elapsed);
    rollTimersRef.current.push(landId);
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

  /** Open the existing CustomDayResultView for a map pin (own list or received shared pin). */
  const openMyDayPinResult = async (pin: MyDayPin, source: 'own' | 'shared') => {
    if (source === 'shared' && sharedRecordRef.current && sharedRecordRef.current.date === pin.date) {
      handleOpenCustomRecord(sharedRecordRef.current, 'shared');
      return;
    }
    const saved = findSavedRecordForPin(pin);
    if (saved) {
      handleOpenCustomRecord({ ...saved, title: pin.title, city: pin.place }, source);
      return;
    }
    setCustomLoading(true);
    try {
      const weather = await fetchArchiveDayWeather(pin.lat, pin.lon, pin.date);
      const rec = buildRecordFromPin(pin, weather);
      const summary = summarizeMyDayWeather(weather);
      if (source === 'shared') {
        sharedRecordRef.current = rec;
        const nextPin: MyDayPin = { ...pin, weather: summary };
        sharedPinRef.current = nextPin;
        setSharedPin((prev) => (prev && prev.id === pin.id ? nextPin : prev));
      } else {
        const next = saveMyDayPin({ ...pin, weather: summary });
        myPinsRef.current = next;
        setMyPins(next);
        saveCustomDay(rec);
      }
      handleOpenCustomRecord(rec, source);
    } catch {
      flashNotice(t.customDay.sharedPinLoadError);
    } finally {
      setCustomLoading(false);
    }
  };

  /** "지도에서 보기" — pin the viewed day (if needed), close the result view, land on its map with the pin selected. */
  const handleShowMyDayOnMap = () => {
    const rec = customRecordRef.current;
    if (!rec) return;
    if (customViewSourceRef.current === 'shared') {
      handleCloseCustomRecord();
      return;
    }
    const basePin = buildPinFromRecord(rec);
    const existing = myPinsRef.current.find((p) => p.id === basePin.id) ?? null;
    const pin = buildPinFromRecord(rec, existing);
    const next = saveMyDayPin(pin);
    myPinsRef.current = next;
    setMyPins(next);

    customRecordRef.current = null;
    setCustomRecord(null);
    const targetMmdd = pin.date.slice(5, 10);
    if (typeof window !== 'undefined') {
      window.history.replaceState({ mmdd: targetMmdd }, '', buildDayPath(targetMmdd, locale));
    }
    if (mmddRef.current !== targetMmdd) {
      void loadDate(targetMmdd, false).then(() => {
        setActiveEventId(myDayEventId(pin.id));
      });
    } else {
      setActiveEventId(myDayEventId(pin.id));
    }
  };

  const handleUnpinMyDay = () => {
    const rec = customRecordRef.current;
    if (!rec) return;
    const pinId = buildPinFromRecord(rec).id;
    const next = deleteMyDayPin(pinId);
    myPinsRef.current = next;
    setMyPins(next);
    flashNotice(t.customDay.removedPin);
  };

  const handleRemoveMyDayPin = (pinId: string) => {
    const next = deleteMyDayPin(pinId);
    myPinsRef.current = next;
    setMyPins(next);
    flashNotice(t.customDay.removedPin);
  };

  const handleSaveSharedMyDay = (pinId?: string) => {
    const shared = sharedPinRef.current;
    if (!shared || (pinId && shared.id !== pinId)) return;
    const full = sharedRecordRef.current;
    const pinToSave: MyDayPin = full
      ? { ...shared, weather: summarizeMyDayWeather(full.weather) }
      : shared;
    const next = saveMyDayPin(pinToSave);
    myPinsRef.current = next;
    setMyPins(next);
    if (full) saveCustomDay(full);
    sharedPinRef.current = null;
    setSharedPin(null);
    sharedRecordRef.current = null;
    if (customViewSourceRef.current === 'shared') {
      customViewSourceRef.current = 'own';
      setCustomViewSource('own');
    }
    flashNotice(t.customDay.savedSharedPin);
  };

  const handleDismissSharedMyDay = (pinId?: string) => {
    const shared = sharedPinRef.current;
    if (!shared || (pinId && shared.id !== pinId)) return;
    sharedPinRef.current = null;
    setSharedPin(null);
    sharedRecordRef.current = null;
    if (typeof window !== 'undefined' && window.location.search.includes('my=')) {
      window.history.replaceState({ mmdd: mmddRef.current }, '', buildDayPath(mmddRef.current, locale));
    }
    if (customRecordRef.current && customViewSourceRef.current === 'shared') {
      handleCloseCustomRecord();
    }
    flashNotice(t.customDay.dismissedSharedPin);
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
  const resultRecord = customOverlay.displayValue;
  const resultOwnPin = resultRecord
    ? (myPins.find((p) => p.id === buildPinFromRecord(resultRecord).id) ?? null)
    : null;

  return (
    <div class="relative h-dvh w-full overflow-hidden bg-[var(--hwa-bg)]">
      {/* Background stage made inert while any modal or fullscreen overlay is open */}
      <div ref={mainBgRef} id="hwa-main" class="relative h-dvh w-full overflow-hidden">
        <h1 class="sr-only">{t.site.name} — {formatKoreanMmdd(mmdd)}</h1>
        <div class="sr-only" role="status" aria-live="polite" aria-atomic="true">
          {loadingDay ? '기록을 불러오는 중' : `${formatKoreanMmdd(mmdd)} 기록 ${filteredEvents.length}건`}
        </div>

        {/* Layer 0: World Map */}
        <WorldMap
          events={deckEvents}
          activeEventId={activeEventId}
          hoveredEventId={hoveredEventId}
          theme={theme}
          mapStyleId={mapStyleId}
          projection={mapProjection}
          onSelectEvent={(id) => setActiveEventId(id)}
          onOpenEvent={handleOpenEvent}
          onHoverEvent={(id) => setHoveredEventId(id)}
        />

        {/* Layer 40: Compact 320px/360px-safe Single-Row Liquid Glass Header */}
        <header class="pointer-events-none fixed inset-x-0 top-0 z-40 px-1 pt-[max(0.6rem,env(safe-area-inset-top))] min-[390px]:px-2 md:px-5 md:pt-4">
          <div class="mx-auto flex max-w-6xl flex-nowrap items-center justify-between gap-0.5 min-[390px]:gap-1 md:gap-2">
            {/* Left Group: Fixed Brand Mark + Always-Visible Date Stepper + Random + Inline Today (lg+) */}
            <div class="pointer-events-auto flex shrink-0 items-center gap-0.5 min-[390px]:gap-1 md:gap-2">
              <a
                href="/"
                onClick={(e) => {
                  e.preventDefault();
                  selectDateWithMotion(todayKst.mmdd);
                }}
                class="hwa-liquid-glass relative flex h-9 w-9 shrink-0 items-center justify-center gap-1.5 rounded-full transition after:absolute after:-inset-1 max-[359px]:after:-inset-1.5 hover:border-[var(--hwa-border-strong)] active:scale-95 max-[359px]:h-8 max-[359px]:w-8 md:h-10 md:w-auto md:gap-2 md:px-3.5"
                title={`${t.site.name} — 오늘(${todayKst.month}/${todayKst.day})로 이동`}
                aria-label={`${t.site.name} — 오늘로 이동`}
              >
                <svg
                  class="h-4 w-4 shrink-0 text-[var(--hwa-accent)]"
                  viewBox="0 0 24 20"
                  fill="none"
                  aria-hidden="true"
                >
                  <path d="M5 13 A7 7 0 0 1 19 13 Z" fill="currentColor" fill-opacity="0.92" />
                  <line x1="2" y1="14" x2="22" y2="14" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
                  <line x1="6.5" y1="17.8" x2="17.5" y2="17.8" stroke="currentColor" stroke-opacity="0.55" stroke-width="1.4" stroke-linecap="round" />
                </svg>
                <span class="hidden whitespace-nowrap text-sm font-bold tracking-[-0.02em] text-[var(--hwa-text)] md:inline">
                  {t.site.name}
                </span>
              </a>

              {/* Compact 360px-safe Date Stepper with always-visible prev/next buttons */}
              <div class="hwa-liquid-glass flex h-9 shrink-0 items-center rounded-full p-0.5 max-[359px]:h-8 md:h-10 md:p-1">
                <button
                  type="button"
                  onClick={() => stepDateWithMotion(-1)}
                  class="relative flex h-[30px] w-[30px] items-center justify-center rounded-full text-sm text-[var(--hwa-text-secondary)] transition after:absolute after:-inset-y-2 after:-inset-x-1.5 hover:bg-[var(--hwa-surface-subtle)] hover:text-[var(--hwa-text)] active:scale-90 max-[359px]:h-[26px] max-[359px]:w-[26px] md:text-base"
                  aria-label={t.nav.prevDay}
                  title="이전 날 (Shift+←)"
                >
                  ‹
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOpenMenu('none');
                    setPickerOpen(true);
                  }}
                  class="relative flex h-[30px] items-center gap-1 rounded-full px-1 text-[11px] font-bold tabular-nums text-[var(--hwa-text)] transition after:absolute after:-inset-y-2 after:-inset-x-0.5 hover:bg-[var(--hwa-surface-subtle)] active:scale-95 max-[359px]:h-[26px] max-[359px]:px-0.5 max-[389px]:text-[10.5px] min-[420px]:px-1.5 min-[420px]:text-xs md:h-[30px] md:gap-1.5 md:px-3 md:text-sm"
                  aria-label={t.nav.selectDate}
                >
                  <svg
                    class="hidden h-3.5 w-3.5 shrink-0 text-[var(--hwa-text-muted)] md:block"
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
                  <span class="relative inline-flex h-5 min-w-[2.7rem] items-center justify-center overflow-hidden min-[390px]:min-w-[2.95rem] min-[420px]:min-w-[3.3rem] md:min-w-[4.5rem]">
                    <span
                      key={dateAnimKey}
                      class={`whitespace-nowrap ${
                        dateMotion === 'roll'
                          ? 'hwa-date-roll-tick text-[var(--hwa-accent-text)]'
                          : dateMotion === 'land'
                            ? 'hwa-date-roll-land text-[var(--hwa-accent-text)]'
                            : dateMotion === 'next'
                              ? 'hwa-date-step-next'
                              : dateMotion === 'prev'
                                ? 'hwa-date-step-prev'
                                : ''
                      }`}
                    >
                      {formatKoreanMmdd(rollingMmdd ?? mmdd)}
                    </span>
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => stepDateWithMotion(1)}
                  class="relative flex h-[30px] w-[30px] items-center justify-center rounded-full text-sm text-[var(--hwa-text-secondary)] transition after:absolute after:-inset-y-2 after:-inset-x-1.5 hover:bg-[var(--hwa-surface-subtle)] hover:text-[var(--hwa-text)] active:scale-90 max-[359px]:h-[26px] max-[359px]:w-[26px] md:text-base"
                  aria-label={t.nav.nextDay}
                  title="다음 날 (Shift+→)"
                >
                  ›
                </button>
              </div>

              {/* Random Date (triggers decelerating slot-reel cascade) */}
              <button
                type="button"
                onClick={triggerRandomDate}
                class={`hwa-liquid-glass relative flex h-9 w-9 shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-full text-xs font-semibold transition after:absolute after:-inset-1 max-[359px]:after:-inset-1.5 active:scale-95 max-[359px]:h-8 max-[359px]:w-8 md:h-10 md:w-auto md:px-3.5 ${
                  rollingMmdd
                    ? 'border-[var(--hwa-accent-border)] text-[var(--hwa-accent-text)]'
                    : 'text-[var(--hwa-text-secondary)] hover:border-[var(--hwa-border-strong)] hover:text-[var(--hwa-text)]'
                }`}
                title={t.nav.randomDate}
                aria-label={t.nav.randomDate}
              >
                <svg
                  key={shuffleSpinKey}
                  class={`h-3.5 w-3.5 shrink-0 ${shuffleSpinKey > 0 ? 'hwa-shuffle-spin' : ''}`}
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
                <span class="hidden md:inline">랜덤</span>
              </button>

              {/* Inline Today return chip on desktop (lg+) when viewing a non-today date */}
              {mmdd !== todayKst.mmdd && (
                <button
                  type="button"
                  onClick={() => selectDateWithMotion(todayKst.mmdd)}
                  class="hwa-liquid-glass hidden h-10 shrink-0 items-center gap-1 whitespace-nowrap rounded-full border-emerald-500/40 px-3 text-xs font-bold tabular-nums text-emerald-700 transition hover:border-emerald-400/70 active:scale-95 dark:text-emerald-200 lg:inline-flex"
                  aria-label={`오늘(${todayKst.month}월 ${todayKst.day}일)로 돌아가기`}
                  title={`오늘(${todayKst.month}/${todayKst.day})로 돌아가기`}
                >
                  <span aria-hidden="true">↺</span>
                  <span>{t.nav.today}</span>
                </button>
              )}
            </div>

            {/* Right Group: My Day (🎂), Map Style, About, Theme Toggle (far right edge) */}
            <div ref={rightControlsRef} class="pointer-events-auto relative flex shrink-0 items-center gap-0.5 min-[390px]:gap-1 md:gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setOpenMenu('none');
                  setCustomModalOpen(true);
                }}
                class="hwa-liquid-glass relative flex h-9 w-9 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full text-xs font-semibold text-[var(--hwa-text)] transition after:absolute after:-inset-1 max-[359px]:after:-inset-1.5 hover:border-[var(--hwa-accent-border)] hover:text-[var(--hwa-accent-text)] max-[359px]:h-8 max-[359px]:w-8 md:h-10 md:w-auto md:px-3.5"
                title="내 날의 하늘 등록"
                aria-label="내 날의 하늘 등록"
              >
                <span class="text-sm leading-none" aria-hidden="true">🎂</span>
                <span class="hidden md:inline">내 날</span>
              </button>
              <div class="relative">
                <button
                  type="button"
                  onClick={() => setOpenMenu((m) => (m === 'map' ? 'none' : 'map'))}
                  class={`hwa-liquid-glass relative flex h-9 w-9 shrink-0 items-center justify-center gap-1.5 rounded-full text-xs font-semibold transition after:absolute after:-inset-1 max-[359px]:after:-inset-1.5 max-[359px]:h-8 max-[359px]:w-8 md:h-10 md:w-auto md:px-3.5 ${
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
                <span class="hidden whitespace-nowrap md:inline">
                  {locale === 'ko' ? activePreset.labelKo : activePreset.labelEn}
                </span>
              </button>

              {mapMenuAnim.mounted && (
                <div
                  class={`hwa-liquid-popover absolute right-0 z-50 mt-2 w-52 rounded-2xl p-2 ${
                    mapMenuAnim.phase === 'enter' ? 'hwa-popover-in' : 'hwa-popover-out'
                  }`}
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
                          class={`flex w-full items-center justify-between gap-2.5 rounded-xl px-2 py-2 text-left transition ${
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

            {/* About Trigger (popover anchored to rightControlsRef right edge to prevent mobile clipping) */}
            <button
              ref={aboutTriggerRef}
              type="button"
              onClick={() => setOpenMenu((m) => (m === 'about' ? 'none' : 'about'))}
              class={`hwa-liquid-glass relative flex h-9 w-9 shrink-0 items-center justify-center whitespace-nowrap rounded-full text-xs font-semibold transition after:absolute after:-inset-1 max-[359px]:after:-inset-1.5 max-[359px]:h-8 max-[359px]:w-8 md:h-10 md:w-auto md:px-3.5 ${
                openMenu === 'about'
                  ? 'border-[var(--hwa-accent-border)] text-[var(--hwa-accent-text)]'
                  : 'text-[var(--hwa-text-secondary)] hover:border-[var(--hwa-border-strong)] hover:text-[var(--hwa-text)]'
              }`}
              aria-label="소개"
              aria-expanded={openMenu === 'about'}
              aria-controls="about-modal-popover"
              title="소개"
            >
              <svg
                class="h-4 w-4 md:hidden"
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
              <span class="hidden md:inline">소개</span>
            </button>

            {/* Dark / Light Circular Reveal Toggle (far right edge) */}
            <button
              type="button"
              onClick={(e) => toggleTheme(e)}
              class="hwa-liquid-glass relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[var(--hwa-text-secondary)] transition after:absolute after:-inset-1 max-[359px]:after:-inset-1.5 hover:border-[var(--hwa-border-strong)] hover:text-[var(--hwa-text)] max-[359px]:h-8 max-[359px]:w-8 md:h-10 md:w-10"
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

            <AboutModal
              open={openMenu === 'about'}
              locale={locale}
              onClose={() => setOpenMenu('none')}
              onOpenOnboarding={() => {
                setOpenMenu('none');
                aboutTriggerRef.current?.focus({ preventScroll: true });
                setOnboardingOpen(true);
              }}
              onOpenFeedback={() => {
                setOpenMenu('none');
                aboutTriggerRef.current?.focus({ preventScroll: true });
                setFeedbackOpen(true);
              }}
            />
          </div>
        </div>

        {/* Compact mobile/tablet Today return chip beneath left controls when viewing another date */}
        {mmdd !== todayKst.mmdd && (
          <div class="mx-auto mt-1.5 flex max-w-6xl justify-start lg:hidden">
            <button
              type="button"
              onClick={() => selectDateWithMotion(todayKst.mmdd)}
              class="hwa-liquid-glass pointer-events-auto relative inline-flex h-9 items-center gap-1 whitespace-nowrap rounded-full border-emerald-500/40 px-3 text-[11px] font-bold tabular-nums text-emerald-700 transition after:absolute after:-inset-1 hover:border-emerald-400/70 active:scale-95 dark:text-emerald-200 max-[359px]:h-8 max-[359px]:px-2.5 md:h-10"
              aria-label={`오늘(${todayKst.month}월 ${todayKst.day}일)로 돌아가기`}
            >
              <span aria-hidden="true">↺</span>
              <span>
                {t.nav.today} ({todayKst.month}/{todayKst.day})
              </span>
            </button>
          </div>
        )}
      </header>

      {/* Layer 20: Bottom Liquid Glass 3D Coverflow Deck */}
      {deckEvents.length > 0 || loadingDay ? (
        <PeekCarousel
          events={deckEvents}
          activeEventId={activeEventId}
          hoveredEventId={hoveredEventId}
          dateKey={`${mmdd}-${regionFilter}`}
          loading={loadingDay}
          locale={locale}
          regionFilter={regionFilter}
          regionCounts={regionCounts}
          onRegionFilterChange={setRegionFilter}
          onSelectEvent={(id) => setActiveEventId(id)}
          onOpenEvent={handleOpenEvent}
          onHoverEvent={(id) => setHoveredEventId(id)}
          sharedMyDayPinId={sharedPin?.id ?? null}
          onRemoveMyDay={handleRemoveMyDayPin}
          onSaveSharedMyDay={handleSaveSharedMyDay}
          onDismissSharedMyDay={handleDismissSharedMyDay}
        />
      ) : dayEvents.length > 0 && regionFilter !== 'all' ? (
        <div class="hwa-panel-swap pointer-events-none fixed inset-x-0 bottom-0 z-20 flex justify-center px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-4 sm:pb-5">
          <div class="hwa-liquid-popover pointer-events-auto w-full max-w-sm rounded-2xl p-5 text-center">
            <p class="break-keep text-sm font-bold text-[var(--hwa-text)]">
              이 날짜에는 {regionFilter === 'kr' ? '한국사' : '세계사'} 기록이 없습니다
            </p>
            <p class="mt-1 break-keep text-xs text-[var(--hwa-text-muted)]">
              전체 기록 {dayEvents.length}건을 보거나 다른 날짜로 이동해 보세요.
            </p>
            <div class="mt-3.5 flex items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => setRegionFilter('all')}
                class="rounded-full bg-[var(--hwa-chip-active-bg)] px-4 py-2 text-xs font-bold text-[var(--hwa-chip-active-text)] transition hover:opacity-90 active:scale-95"
              >
                전체 보기 ({dayEvents.length})
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div class="hwa-panel-swap pointer-events-none fixed inset-x-0 bottom-0 z-20 flex justify-center px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-4 sm:pb-5">
          <div class="hwa-liquid-popover pointer-events-auto w-full max-w-sm rounded-2xl p-5 text-center">
            <p class="break-keep text-sm font-bold text-[var(--hwa-text)]">
              {fetchError ? '날씨 기록을 불러오지 못했습니다' : t.map.emptyTitle}
            </p>
            {fetchError && (
              <p class="mt-1 break-keep text-xs text-[var(--hwa-text-muted)]" role="alert">
                {fetchError}
              </p>
            )}
            <div class="mt-3.5 flex items-center justify-center gap-2">
              {fetchError && (
                <button
                  type="button"
                  onClick={() => void loadDate(mmdd, false)}
                  class="rounded-full bg-[var(--hwa-chip-active-bg)] px-4 py-2 text-xs font-bold text-[var(--hwa-chip-active-text)] transition hover:opacity-90 active:scale-95"
                >
                  다시 시도
                </button>
              )}
              <button
                type="button"
                onClick={() => setPickerOpen(true)}
                class={`rounded-full px-4 py-2 text-xs transition active:scale-95 ${
                  fetchError
                    ? 'border border-[var(--hwa-border)] bg-[var(--hwa-surface-subtle)] font-semibold text-[var(--hwa-text)] hover:border-[var(--hwa-border-strong)]'
                    : 'bg-[var(--hwa-chip-active-bg)] font-bold text-[var(--hwa-chip-active-text)] hover:opacity-90'
                }`}
              >
                날짜 선택
              </button>
              <button
                type="button"
                onClick={triggerRandomDate}
                class="rounded-full border border-[var(--hwa-border)] bg-[var(--hwa-surface-subtle)] px-4 py-2 text-xs font-semibold text-[var(--hwa-text)] transition hover:border-[var(--hwa-border-strong)] active:scale-95"
              >
                랜덤
              </button>
            </div>
          </div>
        </div>
      )}
      </div>

      {/* Layer 70: Fullscreen Detail View Overlay (chunk is lazy-loaded on first detail open) */}
      {detailOverlay.displayValue && (
        <Suspense fallback={null}>
          <EventDetailView
            event={detailOverlay.displayValue}
            locale={locale}
            transitionPhase={detailOverlay.phase}
            onClose={handleCloseEvent}
            onTrustOpenChange={setTrustOpen}
          />
        </Suspense>
      )}

      {/* Layer 90: Feedback Sheet (opened from the About popover) */}
      <FeedbackModal
        open={feedbackOpen}
        locale={locale}
        defaultKind="other"
        onClose={() => setFeedbackOpen(false)}
      />

      {/* Layer 75: Minimal First-Visit Onboarding Overlay */}
      <OnboardingModal
        open={onboardingOpen}
        locale={locale}
        onClose={handleCloseOnboarding}
      />

      {/* Layer 60: Date Picker Modal */}
      <DatePickerModal
        open={pickerOpen}
        currentMmdd={mmdd}
        atlasIndex={atlasIndex}
        activeDaysCount={activeDaysCount}
        locale={locale}
        onSelect={selectDateWithMotion}
        onRandom={triggerRandomDate}
        onClose={() => setPickerOpen(false)}
      />

      {/* Layer 60: Custom "내 날의 하늘" Registration & Local Saved List Modal */}
      <CustomDayModal
        open={customModalOpen}
        onSelectRecord={handleOpenCustomRecord}
        onClose={() => setCustomModalOpen(false)}
      />

      {/* Layer 70: Custom "내 날의 하늘" Result Overlay (chunk is lazy-loaded on first open) */}
      {customOverlay.displayValue && (
        <Suspense fallback={null}>
          <CustomDayResultView
            record={customOverlay.displayValue}
            locale={locale}
            transitionPhase={customOverlay.phase}
            onClose={handleCloseCustomRecord}
            onRegisterAnother={() => {
              handleCloseCustomRecord();
              setCustomModalOpen(true);
            }}
            myDayPin={resultOwnPin}
            isSharedPin={customViewSource === 'shared'}
            onShowOnMap={handleShowMyDayOnMap}
            onUnpin={handleUnpinMyDay}
            onSaveSharedPin={() => handleSaveSharedMyDay()}
          />
        </Suspense>
      )}

      {/* Shared Custom Day Loading / Notice Toast */}
      {(customLoading || customNotice) && (
        <div
          role="status"
          aria-live="polite"
          class="pointer-events-none fixed inset-x-0 bottom-[max(1.25rem,env(safe-area-inset-bottom))] z-[80] flex justify-center px-4"
        >
          <div class="hwa-liquid-popover rounded-full px-4 py-2 text-xs font-semibold text-[var(--hwa-text)]">
            {customLoading ? '공유된 날의 하늘을 불러오는 중…' : customNotice}
          </div>
        </div>
      )}
    </div>
  );
}
