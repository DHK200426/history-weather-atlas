import { useEffect, useRef, useState } from 'preact/hooks';
import type { GeoJSONSource, Map as MapLibreMap, Marker } from 'maplibre-gl';
import type { HistoricalEvent } from '@/types/event';
import { resolveMapStyle, type MapProjection, type MapStyleId } from '@/lib/map-style';
import type { ThemeMode } from '@/lib/theme-mode';
import { formatSolarYearShort } from '@/lib/date-utils';
import { getWeatherEmoji } from '@/lib/theme';
import { isFiniteNumber } from '@/lib/safe-url';
import { isMyDayEventId } from '@/lib/my-day-pins';

type MapLibreModule = typeof import('maplibre-gl');

export interface WorldMapProps {
  events: HistoricalEvent[];
  activeEventId: string | null;
  hoveredEventId: string | null;
  theme: ThemeMode;
  mapStyleId: MapStyleId;
  projection: MapProjection;
  onSelectEvent: (eventId: string) => void;
  onOpenEvent: (event: HistoricalEvent) => void;
  onHoverEvent: (eventId: string | null) => void;
}

interface CachedMarkerEntry {
  event: HistoricalEvent;
  marker: Marker;
  wrap: HTMLDivElement;
  card: HTMLButtonElement;
  stem: HTMLDivElement;
  anchor: HTMLDivElement;
  pulse: HTMLSpanElement;
}

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371.0088;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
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

const MAP_TILE_WORLD_SIZE = 512; // MapLibre world size in CSS px at zoom 0
const MIN_MAP_ZOOM = 0.6; // allows dense days (e.g. 01-21 Seoul↔London, 127° span) to fit even at 360px

function toMercator(lng: number, lat: number): [number, number] {
  const clampedLat = Math.max(-85.0511, Math.min(85.0511, lat));
  const x = (lng + 180) / 360;
  const latRad = (clampedLat * Math.PI) / 180;
  const y = (1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2;
  return [x, y];
}

function fromMercator(x: number, y: number): [number, number] {
  const lng = x * 360 - 180;
  const n = Math.PI - 2 * Math.PI * y;
  const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
  return [lng, lat];
}

interface InitialCamera {
  center: [number, number];
  zoom: number;
  sig: string;
  projection: MapProjection;
}

/**
 * Mirrors the first camera move the map would otherwise perform after mount (fitBounds for
 * multi-event 2D days, flyTo target for single event / globe), so the map can be created
 * directly at its final zoom and never request a throwaway higher-zoom tile set.
 */
function computeInitialCamera(
  events: HistoricalEvent[],
  projection: MapProjection,
): InitialCamera {
  const sig = events.map((e) => e.id).join('|');
  const isSmall = typeof window !== 'undefined' ? window.innerWidth < 640 : false;
  const padding = getSafeViewportPadding();
  const activeEvent = events[0] ?? null;

  if (!activeEvent) {
    return { center: [127.0, 37.5], zoom: 2.1, sig, projection };
  }

  if (projection === 'mercator' && events.length >= 2) {
    const lngs = events.map((e) => e.location.lng);
    const lngSpan = Math.max(...lngs) - Math.min(...lngs);
    if (lngSpan <= 135) {
      const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
      const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
      const pts = events.map((e) => toMercator(e.location.lng, e.location.lat));
      const minX = Math.min(...pts.map((p) => p[0]));
      const maxX = Math.max(...pts.map((p) => p[0]));
      const minY = Math.min(...pts.map((p) => p[1]));
      const maxY = Math.max(...pts.map((p) => p[1]));
      const availW = Math.max(48, vw - padding.left - padding.right);
      const availH = Math.max(48, vh - padding.top - padding.bottom);
      const spanX = Math.max(1e-9, maxX - minX);
      const spanY = Math.max(1e-9, maxY - minY);
      const maxZoom = isSmall ? 4.0 : 4.8;
      let worldSize = Math.min(availW / spanX, availH / spanY);
      let zoom = Math.log2(worldSize / MAP_TILE_WORLD_SIZE);
      zoom = Math.max(MIN_MAP_ZOOM, Math.min(maxZoom, zoom));
      worldSize = MAP_TILE_WORLD_SIZE * Math.pow(2, zoom);
      const bx = (minX + maxX) / 2;
      const by = (minY + maxY) / 2;
      const cx = bx + (padding.right - padding.left) / (2 * worldSize);
      const cy = by + (padding.bottom - padding.top) / (2 * worldSize);
      return { center: fromMercator(cx, cy), zoom, sig, projection };
    }
  }

  const targetZoom =
    projection === 'globe' ? (isSmall ? 2.0 : 2.5) : isSmall ? 3.2 : 3.9;
  const [ax, ay] = toMercator(activeEvent.location.lng, activeEvent.location.lat);
  const worldSize = MAP_TILE_WORLD_SIZE * Math.pow(2, targetZoom);
  const cy = ay + (padding.bottom - padding.top) / (2 * worldSize);
  // Keep the event's own longitude (no wrap penalty); only shift the Mercator latitude so the
  // pin lands inside the padded (unobstructed) viewport box, matching flyTo({ center, padding }).
  const centerLat = fromMercator(ax, cy)[1];
  return {
    center: [activeEvent.location.lng, centerLat],
    zoom: targetZoom,
    sig,
    projection,
  };
}

/**
 * Clamp each marker pill horizontally inside the viewport (screen-space), shifting only the
 * label pill via the `--hwa-label-shift-x` CSS variable so the stem/anchor dot stays on the exact
 * map point. Prevents edge labels (e.g. Prague on 12-29, Seoul/London on 01-21) from being clipped.
 */
function updateLabelClamps(
  map: MapLibreMap,
  entries: Map<string, CachedMarkerEntry>,
  containerWidth: number,
): void {
  if (containerWidth <= 0) return;
  const MARGIN = 10;
  const containerHeight = map.getContainer().clientHeight;
  for (const entry of entries.values()) {
    const pt = map.project([entry.event.location.lng, entry.event.location.lat]);
    const card = entry.card;
    const width = card.offsetWidth;
    let shift = 0;
    if (
      width > 0 &&
      pt.x >= 0 &&
      pt.x <= containerWidth &&
      pt.y >= -40 &&
      pt.y <= containerHeight + 400
    ) {
      const half = width / 2;
      const minShift = MARGIN + half - pt.x;
      const maxShift = containerWidth - MARGIN - half - pt.x;
      if (minShift > 0) shift = minShift;
      else if (maxShift < 0) shift = maxShift;
      // Keep the anchor point horizontally under the pill (never detach the label from its pin)
      const limit = Math.max(0, half - 6);
      shift = Math.max(-limit, Math.min(limit, shift));
    }
    card.style.setProperty('--hwa-label-shift-x', `${shift.toFixed(1)}px`);
  }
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
        myday: isMyDayEventId(ev.id) ? 1 : 0,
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
          'case',
          ['==', ['get', 'myday'], 1],
          'rgba(242, 184, 75, 0.42)',
          [
            'match',
            ['get', 'region'],
            'kr', 'rgba(224, 122, 95, 0.36)',
            'rgba(56, 189, 248, 0.34)',
          ],
        ],
        'circle-blur': 0.75,
      },
    });
  }
}

/**
 * Compact pill marker (year · metric, plus place name on active) to prevent overlap & deck duplication.
 * Cached once per event list so active/hover transitions toggle CSS classes smoothly without DOM recreation.
 */
function buildMapPillMarker(
  event: HistoricalEvent,
  getActiveId: () => string | null,
  onSelect: (id: string) => void,
  onOpen: (ev: HistoricalEvent) => void,
  onHover: (id: string | null) => void,
): Omit<CachedMarkerEntry, 'marker'> {
  const regionColor = event.region === 'kr' ? '#e07a5f' : '#38bdf8';
  const isDoc = event.weather.measurement === 'documentary';
  const isMyDay = isMyDayEventId(event.id);

  const wrap = document.createElement('div');
  wrap.className = `hwa-point-card-wrap${isMyDay ? ' is-myday' : ''}`;
  if (!isMyDay) {
    wrap.style.setProperty('--pin-color', regionColor);
    wrap.style.setProperty(
      '--pin-glow',
      event.region === 'kr' ? 'rgba(224, 122, 95, 0.38)' : 'rgba(56, 189, 248, 0.38)',
    );
  }

  const card = document.createElement('button');
  card.type = 'button';
  card.className = `hwa-point-card${isMyDay ? ' is-myday' : ''}`;
  card.title = isMyDay
    ? `${event.title} (${event.location.name}) — 내 날 상세 보기`
    : `${event.title} (${event.location.name}) — 상세 보기`;
  card.setAttribute(
    'aria-label',
    isMyDay
      ? `내 날 핀: ${event.title} (${event.location.name})`
      : `${event.title} (${event.location.name})`,
  );

  const emoji = getWeatherEmoji(event.weather.condition_code);

  const placeSpan = document.createElement('span');
  placeSpan.className = 'hwa-point-card-place';
  placeSpan.textContent = event.location.name;

  if (isMyDay) {
    // Warm "내 날" marker: small tag + optional temp/label (no year, no grade badge)
    const tag = document.createElement('span');
    tag.className = 'hwa-myday-tag';
    tag.textContent = '내 날';
    card.appendChild(tag);

    let metricText = '';
    if (isFiniteNumber(event.weather.temp_c)) {
      metricText = `${emoji} ${event.weather.temp_c.toFixed(1)}°`;
    } else if (
      event.weather.condition_code !== 'unknown' ||
      isFiniteNumber(event.weather.temp_min_c) ||
      isFiniteNumber(event.weather.temp_max_c)
    ) {
      metricText = `${emoji} ${event.weather.label}`;
    }
    if (metricText) {
      const metricSpan = document.createElement('span');
      metricSpan.className = 'hwa-point-card-metric';
      metricSpan.textContent = metricText;
      card.appendChild(metricSpan);
    }
    card.appendChild(placeSpan);
  } else {
    const yearSpan = document.createElement('span');
    yearSpan.className = 'hwa-point-card-year';
    yearSpan.textContent = formatSolarYearShort(event.solar_year);

    const metricSpan = document.createElement('span');
    metricSpan.className = `hwa-point-card-metric${isDoc ? ' is-doc' : ''}`;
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

    card.append(yearSpan, metricSpan, placeSpan);
  }

  card.addEventListener('click', (e) => {
    e.stopPropagation();
    if (getActiveId() === event.id) {
      onOpen(event);
    } else {
      onSelect(event.id);
    }
  });
  card.addEventListener('pointerenter', () => onHover(event.id));
  card.addEventListener('pointerleave', () => onHover(null));

  const stem = document.createElement('div');
  stem.className = 'hwa-point-stem';

  const anchor = document.createElement('div');
  anchor.className = 'hwa-point-anchor';

  const pulse = document.createElement('span');
  pulse.className = 'hwa-point-anchor-pulse';
  pulse.style.display = 'none';
  anchor.appendChild(pulse);

  const core = document.createElement('span');
  core.className = 'hwa-point-anchor-dot';
  anchor.appendChild(core);

  wrap.append(card, stem, anchor);
  return { event, wrap, card, stem, anchor, pulse };
}

/**
 * Stagger overlapping pills by extending `.hwa-point-stem` height while keeping
 * `marker.setOffset([0, 6])` fixed so `.hwa-point-anchor-dot` stays locked to exact coordinates.
 */
function staggerOverlappingMarkers(
  map: MapLibreMap,
  entries: Map<string, CachedMarkerEntry>,
  activeId: string | null,
): void {
  const items = Array.from(entries.values()).map((entry) => ({
    entry,
    pt: map.project([entry.event.location.lng, entry.event.location.lat]),
  }));

  // Keep active event at base slot (0) when staggering a cluster
  items.sort((a, b) => {
    if (a.entry.event.id === activeId) return -1;
    if (b.entry.event.id === activeId) return 1;
    return a.entry.event.id.localeCompare(b.entry.event.id);
  });

  const placed: Array<{ x: number; y: number; count: number }> = [];
  for (const { entry, pt } of items) {
    let stackIdx = 0;
    let matchedGroup: { x: number; y: number; count: number } | null = null;
    for (const grp of placed) {
      if (Math.hypot(pt.x - grp.x, pt.y - grp.y) < 36) {
        matchedGroup = grp;
        break;
      }
    }
    if (matchedGroup) {
      stackIdx = matchedGroup.count;
      matchedGroup.count += 1;
    } else {
      placed.push({ x: pt.x, y: pt.y, count: 1 });
    }
    entry.marker.setOffset([0, 6]);
    entry.stem.style.height = `${8 + stackIdx * 32}px`;
  }
}

export function WorldMap({
  events,
  activeEventId,
  hoveredEventId,
  theme,
  mapStyleId,
  projection,
  onSelectEvent,
  onOpenEvent,
  onHoverEvent,
}: WorldMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const maplibreModRef = useRef<MapLibreModule | null>(null);
  const markerMapRef = useRef<Map<string, CachedMarkerEntry>>(new Map());
  const flyTimerRef = useRef<number | null>(null);
  const prevEventsSigRef = useRef<string>('');
  const appliedStyleKeyRef = useRef<string>('');
  const initialViewRef = useRef<{ sig: string; projection: MapProjection } | null>(null);
  const firstCameraEffectRef = useRef(false);
  const clampRafRef = useRef(0);
  const clampDelayRef = useRef<number | null>(null);

  const eventsRef = useRef<HistoricalEvent[]>(events);
  const activeIdRef = useRef<string | null>(activeEventId);
  const hoveredIdRef = useRef<string | null>(hoveredEventId);
  const projectionRef = useRef<MapProjection>(projection);
  const onSelectRef = useRef(onSelectEvent);
  const onOpenRef = useRef(onOpenEvent);
  const onHoverRef = useRef(onHoverEvent);

  const [mapReady, setMapReady] = useState(false);
  const [mapError, setMapError] = useState<string | null>(null);

  eventsRef.current = events;
  activeIdRef.current = activeEventId;
  hoveredIdRef.current = hoveredEventId;
  projectionRef.current = projection;
  onSelectRef.current = onSelectEvent;
  onOpenRef.current = onOpenEvent;
  onHoverRef.current = onHoverEvent;

  // rAF-throttled screen-space label clamp (keeps pills inside the viewport on every pan/zoom)
  const scheduleClamp = () => {
    if (clampRafRef.current) return;
    clampRafRef.current = window.requestAnimationFrame(() => {
      clampRafRef.current = 0;
      const currentMap = mapRef.current;
      const el = containerRef.current;
      if (!currentMap || !el) return;
      updateLabelClamps(currentMap, markerMapRef.current, el.clientWidth);
    });
  };

  // 1. Dynamically import maplibre-gl (code-split) and initialize once
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let cancelled = false;
    let map: MapLibreMap | null = null;

    void (async () => {
      try {
        const mod = await import('maplibre-gl');
        if (cancelled) return;
        maplibreModRef.current = mod;

        // If this is the root route, today's events may still be in flight: wait briefly so the
        // map is created directly at the fitted (low) zoom instead of a throwaway default zoom.
        if (eventsRef.current.length === 0) {
          await new Promise<void>((resolve) => {
            const started = Date.now();
            const tick = () => {
              if (cancelled || eventsRef.current.length > 0 || Date.now() - started > 1500) {
                resolve();
                return;
              }
              window.setTimeout(tick, 40);
            };
            tick();
          });
          if (cancelled) return;
        }

        const camera = computeInitialCamera(eventsRef.current, projectionRef.current);
        initialViewRef.current = eventsRef.current.length > 0
          ? { sig: camera.sig, projection: camera.projection }
          : null;
        prevEventsSigRef.current = camera.sig;

        appliedStyleKeyRef.current = `${mapStyleId}:${theme}`;

        map = new mod.Map({
          container,
          style: resolveMapStyle(mapStyleId, theme),
          center: camera.center,
          zoom: camera.zoom,
          minZoom: MIN_MAP_ZOOM,
          maxZoom: 16,
          pitchWithRotate: true,
          dragRotate: true,
          attributionControl: false,
        });

        mapRef.current = map;

        map.addControl(new mod.NavigationControl({ showCompass: false }), 'top-right');
        map.addControl(
          new mod.AttributionControl({
            compact: true,
            customAttribution: 'OpenFreeMap · OpenMapTiles · Esri',
          }),
          'bottom-right',
        );

        // MapLibre 5: compact 컨트롤은 처음 추가될 때 maplibregl-compact-show가 붙어 펼쳐진 채로 시작한다.
        // 기본은 접힌 ⓘ 버튼만 보이도록 즉시 접고, 지도 load 시점에 한 번 더 보장한다.
        // MapLibre 자신의 접힘 상태와 같게: open 속성은 유지하고 compact-show만 제거한다.
        const collapseAttribution = () => {
          const attrib = container.querySelector<HTMLElement>('.maplibregl-ctrl-attrib');
          if (!attrib) return;
          attrib.classList.remove('maplibregl-compact-show');
          attrib.setAttribute('open', '');
        };
        collapseAttribution();
        map.once('load', collapseAttribution);

        const handleStyleLoad = () => {
          if (!map || cancelled) return;
          try {
            map.setProjection({ type: projectionRef.current });
          } catch {
            // Fallback silently on older WebGL drivers
          }
          attachEventLayers(map, eventsRef.current, activeIdRef.current);
          setMapReady(true);
        };

        const handleViewportChange = () => {
          if (!map || cancelled) return;
          staggerOverlappingMarkers(map, markerMapRef.current, activeIdRef.current);
          scheduleClamp();
        };

        const handleMoveStart = () => container.classList.add('hwa-map-moving');
        const handleMoveEnd = () => {
          container.classList.remove('hwa-map-moving');
          handleViewportChange();
        };

        map.on('style.load', handleStyleLoad);
        map.on('load', handleStyleLoad);
        // Upstream (P0-P2): re-stagger on every viewport settle; ours: also re-clamp labels on pan/zoom/resize.
        map.on('zoomend', handleViewportChange);
        map.on('moveend', handleMoveEnd);
        map.on('rotateend', handleViewportChange);
        map.on('pitchend', handleViewportChange);
        map.on('movestart', handleMoveStart);
        map.on('move', scheduleClamp);
        map.on('resize', scheduleClamp);

        map.on('error', (ev) => {
          if (!ev.error) return;
          console.warn('[MapLibre]', ev.error.message);
        });
      } catch (err) {
        if (!cancelled) {
          setMapError(err instanceof Error ? err.message : 'WebGL map initialization failed');
        }
      }
    })();

    return () => {
      cancelled = true;
      if (flyTimerRef.current) window.clearTimeout(flyTimerRef.current);
      if (clampRafRef.current) window.cancelAnimationFrame(clampRafRef.current);
      if (clampDelayRef.current) window.clearTimeout(clampDelayRef.current);
      clampRafRef.current = 0;
      clampDelayRef.current = null;
      container.classList.remove('hwa-map-moving');
      for (const entry of markerMapRef.current.values()) entry.marker.remove();
      markerMapRef.current.clear();
      map?.remove();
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
        map.easeTo({ zoom: 2.3, pitch: 0, bearing: 0, duration: 380 });
      }
    } catch {
      // Ignore if projection switch is unsupported
    }
  }, [projection, mapReady]);

  // 4. Build & cache markers ONLY when `events` changes (zero DOM rebuild on active/hover change)
  useEffect(() => {
    const map = mapRef.current;
    const mod = maplibreModRef.current;
    if (!map || !mod || !mapReady) return;

    for (const entry of markerMapRef.current.values()) entry.marker.remove();
    markerMapRef.current.clear();

    for (const ev of events) {
      const built = buildMapPillMarker(
        ev,
        () => activeIdRef.current,
        (id) => onSelectRef.current(id),
        (item) => onOpenRef.current(item),
        (id) => onHoverRef.current(id),
      );
      const marker = new mod.Marker({
        element: built.wrap,
        anchor: 'bottom',
        offset: [0, 6],
      })
        .setLngLat([ev.location.lng, ev.location.lat])
        .addTo(map);
      markerMapRef.current.set(ev.id, { ...built, marker });
    }

    staggerOverlappingMarkers(map, markerMapRef.current, activeIdRef.current);
    scheduleClamp();

    if (map.isStyleLoaded()) {
      attachEventLayers(map, events, activeIdRef.current);
    }
  }, [events, mapReady]);

  // 5. Lightweight class/zIndex toggle when activeEventId or hoveredEventId changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    const resolvedActiveId =
      events.some((e) => e.id === activeEventId) ? activeEventId : (events[0]?.id ?? null);

    for (const [id, entry] of markerMapRef.current.entries()) {
      const isActive = id === resolvedActiveId;
      const isHover = id === hoveredEventId && !isActive;

      entry.wrap.classList.toggle('is-active', isActive);
      entry.wrap.classList.toggle('is-hover', isHover);
      entry.card.classList.toggle('is-active', isActive);
      entry.card.classList.toggle('is-hover', isHover);
      entry.anchor.classList.toggle('is-active', isActive);
      entry.pulse.style.display = isActive ? 'block' : 'none';
      entry.marker.getElement().style.zIndex = isActive ? '15' : isHover ? '14' : '5';
    }

    staggerOverlappingMarkers(map, markerMapRef.current, resolvedActiveId);
    scheduleClamp();
    // The active pill widens with a 240ms max-width transition: re-clamp after it settles.
    if (clampDelayRef.current) window.clearTimeout(clampDelayRef.current);
    clampDelayRef.current = window.setTimeout(() => {
      clampDelayRef.current = null;
      scheduleClamp();
    }, 240);

    if (map.isStyleLoaded()) {
      const src = map.getSource('events') as GeoJSONSource | undefined;
      src?.setData(buildEventsGeoJson(events, resolvedActiveId));
    }
  }, [events, activeEventId, hoveredEventId, mapReady]);

  // 6. Smooth camera navigation (easeTo for <1,500km, flyTo for long distance, stop before move, 220ms debounce)
  useEffect(() => {
    const map = mapRef.current;
    const mod = maplibreModRef.current;
    if (!map || !mod || !mapReady) return;

    const activeEvent = events.find((e) => e.id === activeEventId) ?? events[0] ?? null;
    if (!activeEvent) return;

    const eventsSig = events.map((e) => e.id).join('|');
    const isDateChange = eventsSig !== prevEventsSigRef.current;
    prevEventsSigRef.current = eventsSig;

    // First camera pass after map ready: if the map was already created at this exact view
    // (computeInitialCamera), skip the duplicate fitBounds/flyTo so no extra tile zoom is fetched.
    const isFirstCameraEffect = !firstCameraEffectRef.current;
    firstCameraEffectRef.current = true;
    if (
      isFirstCameraEffect &&
      initialViewRef.current &&
      initialViewRef.current.sig === eventsSig &&
      initialViewRef.current.projection === projectionRef.current
    ) {
      return;
    }

    if (flyTimerRef.current) window.clearTimeout(flyTimerRef.current);

    flyTimerRef.current = window.setTimeout(() => {
      const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const padding = getSafeViewportPadding();
      const isSmallScreen = window.innerWidth < 640;

      map.stop();

      if (projectionRef.current === 'mercator' && isDateChange && events.length >= 2) {
        const lngs = events.map((e) => e.location.lng);
        const lats = events.map((e) => e.location.lat);
        const lngSpan = Math.max(...lngs) - Math.min(...lngs);
        if (lngSpan <= 135) {
          const bounds = new mod.LngLatBounds(
            [Math.min(...lngs), Math.min(...lats)],
            [Math.max(...lngs), Math.max(...lats)],
          );
          map.fitBounds(bounds, {
            padding,
            maxZoom: isSmallScreen ? 4.0 : 4.8,
            duration: prefersReducedMotion ? 0 : 440,
            essential: true,
          });
          return;
        }
      }

      const center = map.getCenter();
      const distKm = haversineKm(center.lat, center.lng, activeEvent.location.lat, activeEvent.location.lng);

      if (distKm < 1500 && !isDateChange) {
        map.easeTo({
          center: [activeEvent.location.lng, activeEvent.location.lat],
          padding,
          duration: prefersReducedMotion ? 0 : 300,
          essential: true,
        });
        return;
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
        duration: prefersReducedMotion ? 0 : 480,
        essential: true,
      });
    }, isDateChange ? 20 : 220);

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
        <div
          role="status"
          aria-live="polite"
          class="pointer-events-none absolute inset-0 flex items-center justify-center bg-[var(--hwa-bg)]/60 backdrop-blur-[2px]"
        >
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
