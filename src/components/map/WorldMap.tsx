import { useEffect, useRef, useState } from 'preact/hooks';
import maplibregl, { type GeoJSONSource, type Map as MapLibreMap } from 'maplibre-gl';
import type { HistoricalEvent } from '@/types/event';
import { resolveMapStyle, type MapProjection, type MapStyleId } from '@/lib/map-style';
import type { ThemeMode } from '@/lib/theme-mode';
import { formatSolarYearShort } from '@/lib/date-utils';
import { getWeatherEmoji } from '@/lib/theme';
import { isFiniteNumber } from '@/lib/safe-url';

export interface WorldMapProps {
  events: HistoricalEvent[];
  activeEventId: string | null;
  theme: ThemeMode;
  mapStyleId: MapStyleId;
  projection: MapProjection;
  onSelectEvent: (eventId: string) => void;
  onOpenEvent: (event: HistoricalEvent) => void;
}

function getSafeViewportPadding(): { top: number; bottom: number; left: number; right: number } {
  if (typeof window === 'undefined') {
    return { top: 88, bottom: 230, left: 48, right: 48 };
  }
  const isSmall = window.innerWidth < 640;
  return {
    top: isSmall ? 72 : 88,
    bottom: isSmall ? 186 : 240,
    left: isSmall ? 24 : 84,
    right: isSmall ? 24 : 84,
  };
}

function buildEventsGeoJson(events: HistoricalEvent[], activeEventId: string | null) {
  return {
    type: 'FeatureCollection' as const,
    features: events.map((ev) => ({
      type: 'Feature' as const,
      id: ev.id,
      properties: {
        id: ev.id,
        title: ev.title,
        grade: ev.weather.grade,
        region: ev.region,
        active: ev.id === activeEventId ? 1 : 0,
      },
      geometry: {
        type: 'Point' as const,
        coordinates: [ev.location.lng, ev.location.lat],
      },
    })),
  };
}

function attachEventLayers(
  map: MapLibreMap,
  events: HistoricalEvent[],
  activeEventId: string | null,
): void {
  if (!map.getSource('events')) {
    map.addSource('events', {
      type: 'geojson',
      data: buildEventsGeoJson(events, activeEventId),
    });
  } else {
    const src = map.getSource('events') as GeoJSONSource | undefined;
    src?.setData(buildEventsGeoJson(events, activeEventId));
  }

  if (!map.getLayer('events-base-glow')) {
    map.addLayer({
      id: 'events-base-glow',
      type: 'circle',
      source: 'events',
      paint: {
        'circle-radius': ['case', ['==', ['get', 'active'], 1], 16, 7],
        'circle-color': [
          'match',
          ['get', 'region'],
          'kr', 'rgba(224, 122, 95, 0.36)',
          'rgba(56, 189, 248, 0.34)',
        ],
        'circle-blur': 0.75,
      },
    });
  }
}

function buildMapPointCardEl(
  event: HistoricalEvent,
  isActive: boolean,
  onSelect: (id: string) => void,
  onOpen: (ev: HistoricalEvent) => void,
): HTMLDivElement {
  const regionColor = event.region === 'kr' ? '#e07a5f' : '#38bdf8';
  const isDoc = event.weather.measurement === 'documentary';

  const wrap = document.createElement('div');
  wrap.className = `hwa-point-card-wrap${isActive ? ' is-active' : ''}`;
  wrap.style.setProperty('--pin-color', regionColor);
  wrap.style.setProperty(
    '--pin-glow',
    event.region === 'kr' ? 'rgba(224, 122, 95, 0.38)' : 'rgba(56, 189, 248, 0.38)',
  );

  const card = document.createElement('button');
  card.type = 'button';
  card.className = `hwa-point-card${isActive ? ' is-active' : ''}`;
  card.setAttribute(
    'aria-label',
    `${event.title} (${event.location.name}) — ${isActive ? '상세 보기' : '선택'}`,
  );

  const topRow = document.createElement('div');
  topRow.className = 'hwa-point-card-top';

  const leftMeta = document.createElement('div');
  leftMeta.className = 'hwa-point-card-meta';

  const dotBadge = document.createElement('span');
  dotBadge.className = 'hwa-point-card-region-dot';
  dotBadge.style.background = regionColor;

  const yearSpan = document.createElement('span');
  yearSpan.className = 'hwa-point-card-year';
  yearSpan.textContent = formatSolarYearShort(event.solar_year);

  leftMeta.append(dotBadge, yearSpan);

  const metricSpan = document.createElement('span');
  metricSpan.className = `hwa-point-card-metric${isDoc ? ' is-doc' : ''}`;
  const emoji = getWeatherEmoji(event.weather.condition_code);
  if (isDoc) {
    metricSpan.textContent = `${emoji} ${event.weather.label}`;
  } else if (isFiniteNumber(event.weather.temp_c)) {
    metricSpan.textContent = `${emoji} ${event.weather.temp_c.toFixed(1)}°`;
  } else if (isFiniteNumber(event.weather.temp_min_c) && isFiniteNumber(event.weather.temp_max_c)) {
    metricSpan.textContent = `${emoji} ${event.weather.temp_min_c.toFixed(0)}°~${event.weather.temp_max_c.toFixed(0)}°`;
  } else if (isFiniteNumber(event.weather.temp_max_c)) {
    metricSpan.textContent = `${emoji} ${event.weather.temp_max_c.toFixed(1)}°`;
  } else if (isFiniteNumber(event.weather.temp_min_c)) {
    metricSpan.textContent = `${emoji} ${event.weather.temp_min_c.toFixed(1)}°`;
  } else {
    metricSpan.textContent = `${emoji} ${event.weather.label}`;
  }

  topRow.append(leftMeta, metricSpan);

  const titleEl = document.createElement('div');
  titleEl.className = 'hwa-point-card-title';
  titleEl.textContent = event.title;

  const foot = document.createElement('div');
  foot.className = 'hwa-point-card-foot';

  const placeTxt = document.createElement('span');
  placeTxt.className = 'hwa-point-card-place-text';
  placeTxt.textContent = event.location.name;
  foot.appendChild(placeTxt);

  if (isActive) {
    const cta = document.createElement('span');
    cta.className = 'hwa-point-card-cta';
    cta.textContent = '→';
    foot.appendChild(cta);
  }

  card.append(topRow, titleEl, foot);
  card.addEventListener('click', (e) => {
    e.stopPropagation();
    if (isActive) {
      onOpen(event);
    } else {
      onSelect(event.id);
    }
  });

  const stem = document.createElement('div');
  stem.className = 'hwa-point-stem';

  const anchor = document.createElement('div');
  anchor.className = `hwa-point-anchor${isActive ? ' is-active' : ''}`;
  if (isActive) {
    const pulse = document.createElement('span');
    pulse.className = 'hwa-point-anchor-pulse';
    anchor.appendChild(pulse);
  }
  const core = document.createElement('span');
  core.className = 'hwa-point-anchor-dot';
  anchor.appendChild(core);

  wrap.append(card, stem, anchor);
  return wrap;
}

export function WorldMap({
  events,
  activeEventId,
  theme,
  mapStyleId,
  projection,
  onSelectEvent,
  onOpenEvent,
}: WorldMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const pointMarkersRef = useRef<maplibregl.Marker[]>([]);
  const flyTimerRef = useRef<number | null>(null);
  const prevEventsSigRef = useRef<string>('');
  const appliedStyleKeyRef = useRef<string>('');
  const eventsRef = useRef<HistoricalEvent[]>(events);
  const activeIdRef = useRef<string | null>(activeEventId);
  const projectionRef = useRef<MapProjection>(projection);
  const onSelectRef = useRef(onSelectEvent);
  const onOpenRef = useRef(onOpenEvent);
  const [mapReady, setMapReady] = useState(false);
  const [mapError, setMapError] = useState<string | null>(null);

  eventsRef.current = events;
  activeIdRef.current = activeEventId;
  projectionRef.current = projection;
  onSelectRef.current = onSelectEvent;
  onOpenRef.current = onOpenEvent;

  // 1. Initialize MapLibre GL JS once
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const first = eventsRef.current[0];
    const initialCenter: [number, number] = first
      ? [first.location.lng, first.location.lat]
      : [127.0, 37.5];

    appliedStyleKeyRef.current = `${mapStyleId}:${theme}`;

    let map: MapLibreMap;
    try {
      map = new maplibregl.Map({
        container,
        style: resolveMapStyle(mapStyleId, theme),
        center: initialCenter,
        zoom: first ? 3.2 : 2.1,
        minZoom: 1.0,
        maxZoom: 16,
        pitchWithRotate: true,
        dragRotate: true,
        attributionControl: false,
        canvasContextAttributes: {
          preserveDrawingBuffer: true,
        },
      });
    } catch (err) {
      setMapError(err instanceof Error ? err.message : 'WebGL map initialization failed');
      return;
    }

    mapRef.current = map;

    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    map.addControl(
      new maplibregl.AttributionControl({
        compact: true,
        customAttribution: 'OpenFreeMap · OpenMapTiles · Esri',
      }),
      'bottom-right',
    );

    const handleStyleLoad = () => {
      try {
        map.setProjection({ type: projectionRef.current });
      } catch {
        // Fallback silently on older WebGL drivers
      }
      attachEventLayers(map, eventsRef.current, activeIdRef.current);
      setMapReady(true);
    };

    map.on('style.load', handleStyleLoad);
    map.on('load', handleStyleLoad);

    map.on('error', (ev) => {
      if (!ev.error) return;
      console.warn('[MapLibre]', ev.error.message);
    });

    return () => {
      if (flyTimerRef.current) window.clearTimeout(flyTimerRef.current);
      for (const m of pointMarkersRef.current) m.remove();
      pointMarkersRef.current = [];
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // 2. Switch map style when dark/light theme or map preset changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const nextKey = `${mapStyleId}:${theme}`;
    if (appliedStyleKeyRef.current === nextKey) return;
    appliedStyleKeyRef.current = nextKey;
    map.setStyle(resolveMapStyle(mapStyleId, theme));
  }, [theme, mapStyleId]);

  // 3. Switch 2D Mercator <-> 3D Globe projection cleanly
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    try {
      map.setProjection({ type: projection });
      if (projection === 'globe' && map.getZoom() > 3.2) {
        map.easeTo({ zoom: 2.3, pitch: 0, bearing: 0, duration: 650 });
      }
    } catch {
      // Ignore if projection switch is unsupported
    }
  }, [projection, mapReady]);

  // 4. Render event cards at EVERY event coordinate + sync safe-area camera
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    if (map.isStyleLoaded()) {
      attachEventLayers(map, events, activeEventId);
    }

    for (const m of pointMarkersRef.current) m.remove();
    pointMarkersRef.current = [];

    const activeEvent = events.find((e) => e.id === activeEventId) ?? events[0] ?? null;
    if (!activeEvent) return;

    const ordered = [...events].sort((a, b) =>
      a.id === activeEvent.id ? 1 : b.id === activeEvent.id ? -1 : 0,
    );

    for (const ev of ordered) {
      const isActive = ev.id === activeEvent.id;
      const el = buildMapPointCardEl(
        ev,
        isActive,
        (id) => onSelectRef.current(id),
        (item) => onOpenRef.current(item),
      );
      const marker = new maplibregl.Marker({
        element: el,
        anchor: 'bottom',
        offset: [0, 6],
      })
        .setLngLat([ev.location.lng, ev.location.lat])
        .addTo(map);
      pointMarkersRef.current.push(marker);
    }

    const eventsSig = events.map((e) => e.id).join('|');
    const isDateOrFilterChange = eventsSig !== prevEventsSigRef.current;
    prevEventsSigRef.current = eventsSig;

    if (flyTimerRef.current) window.clearTimeout(flyTimerRef.current);

    flyTimerRef.current = window.setTimeout(() => {
      const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const padding = getSafeViewportPadding();
      const isSmallScreen = window.innerWidth < 640;

      if (projectionRef.current === 'mercator' && isDateOrFilterChange && events.length >= 2) {
        const lngs = events.map((e) => e.location.lng);
        const lats = events.map((e) => e.location.lat);
        const lngSpan = Math.max(...lngs) - Math.min(...lngs);
        if (lngSpan <= 135) {
          const bounds = new maplibregl.LngLatBounds(
            [Math.min(...lngs), Math.min(...lats)],
            [Math.max(...lngs), Math.max(...lats)],
          );
          map.fitBounds(bounds, {
            padding,
            maxZoom: isSmallScreen ? 4.0 : 4.8,
            duration: prefersReducedMotion ? 0 : 820,
            essential: true,
          });
          return;
        }
      }

      const targetZoom =
        projectionRef.current === 'globe'
          ? isSmallScreen
            ? 2.0
            : 2.5
          : isSmallScreen
            ? 3.2
            : 3.9;

      map.flyTo({
        center: [activeEvent.location.lng, activeEvent.location.lat],
        zoom: targetZoom,
        padding,
        speed: 1.25,
        curve: 1.32,
        duration: prefersReducedMotion ? 0 : 860,
        essential: true,
      });
    }, isDateOrFilterChange ? 20 : 150);

    return () => {
      if (flyTimerRef.current) window.clearTimeout(flyTimerRef.current);
    };
  }, [events, activeEventId, mapReady]);

  return (
    <div class="relative h-dvh w-full overflow-hidden bg-[var(--hwa-bg)]">
      <div
        ref={containerRef}
        id="hwa-map"
        class="h-dvh w-full"
        aria-label="역사 날씨 세계지도"
      />
      {!mapReady && !mapError && (
        <div class="pointer-events-none absolute inset-0 flex items-center justify-center bg-[var(--hwa-bg)]/60 backdrop-blur-[2px]">
          <p class="rounded-full border border-[var(--hwa-border)] bg-[var(--hwa-surface-glass)] px-4 py-2 text-xs font-medium text-[var(--hwa-text-secondary)]">
            지도를 불러오는 중…
          </p>
        </div>
      )}
      {mapError && (
        <div class="absolute inset-0 flex items-center justify-center bg-[var(--hwa-bg)] p-6 text-center">
          <div class="max-w-sm space-y-2 rounded-2xl border border-[var(--hwa-border)] bg-[var(--hwa-surface)] p-5 shadow-[var(--hwa-shadow-soft)]">
            <p class="text-sm font-semibold text-[var(--hwa-text)]">WebGL 지도를 초기화할 수 없습니다</p>
            <p class="text-xs text-[var(--hwa-text-muted)]">{mapError}</p>
          </div>
        </div>
      )}
    </div>
  );
}
