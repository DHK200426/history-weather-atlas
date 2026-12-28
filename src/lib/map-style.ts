import type {
  LayerSpecification,
  SkySpecification,
  SourceSpecification,
  StyleSpecification,
} from 'maplibre-gl';
import type { ThemeMode } from '@/lib/theme-mode';

/**
 * Tile source abstractions (100% free, zero-API-key, static-architecture friendly).
 * Swap MAP_TILE_SOURCE_URL to self-hosted Protomaps PMTiles or register custom presets via registerMapStylePreset().
 */
export const MAP_TILE_SOURCE_URL = 'https://tiles.openfreemap.org/planet';
export const ESRI_IMAGERY_TILES =
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
export const ESRI_PHYSICAL_TILES =
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Physical_Map/MapServer/tile/{z}/{y}/{x}';
export const ESRI_SHADED_RELIEF_TILES =
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Shaded_Relief/MapServer/tile/{z}/{y}/{x}';

export const MAP_STYLE_STORAGE_KEY = 'hwa-map-style';
export const MAP_PROJECTION_STORAGE_KEY = 'hwa-map-projection';

export type MapProjection = 'mercator' | 'globe';
export type BuiltinMapStyleId = 'editorial' | 'satellite' | 'relief' | 'street' | 'antique';
export type MapStyleId = BuiltinMapStyleId | (string & {});

export interface MapStylePreset {
  id: MapStyleId;
  labelKo: string;
  labelEn: string;
  descKo: string;
  descEn: string;
  /** Visual icon kind rendered in the style switcher */
  kind: 'editorial' | 'satellite' | 'relief' | 'street' | 'antique' | 'custom';
  /** Preview gradient [from, to] per theme */
  preview: Record<ThemeMode, [string, string]>;
  /** Build a MapLibre StyleSpecification or return an external style.json URL */
  buildStyle: (theme: ThemeMode, tileUrl: string) => StyleSpecification | string;
}

/** Generate clean GeoJSON graticule (latitude/longitude grid + equator/tropics) */
function createGraticuleGeoJson(stepDeg: number) {
  const features: Array<{
    type: 'Feature';
    properties: { special: number };
    geometry: { type: 'LineString'; coordinates: [number, number][] };
  }> = [];

  for (let lng = -180; lng <= 180; lng += stepDeg) {
    const coords: [number, number][] = [];
    for (let lat = -80; lat <= 80; lat += 10) coords.push([lng, lat]);
    features.push({
      type: 'Feature',
      properties: { special: lng === 0 ? 1 : 0 },
      geometry: { type: 'LineString', coordinates: coords },
    });
  }

  for (let lat = -60; lat <= 60; lat += stepDeg) {
    const coords: [number, number][] = [];
    for (let lng = -180; lng <= 180; lng += 10) coords.push([lng, lat]);
    features.push({
      type: 'Feature',
      properties: { special: lat === 0 ? 1 : 0 },
      geometry: { type: 'LineString', coordinates: coords },
    });
  }

  // Tropics of Cancer & Capricorn for nautical/antique feel
  for (const lat of [23.436, -23.436]) {
    const coords: [number, number][] = [];
    for (let lng = -180; lng <= 180; lng += 10) coords.push([lng, lat]);
    features.push({
      type: 'Feature',
      properties: { special: 2 },
      geometry: { type: 'LineString', coordinates: coords },
    });
  }

  return { type: 'FeatureCollection' as const, features };
}

const GRATICULE_30 = createGraticuleGeoJson(30);
const GRATICULE_15 = createGraticuleGeoJson(15);

function buildSky(theme: ThemeMode): SkySpecification {
  if (theme === 'dark') {
    return {
      'sky-color': '#040811',
      'horizon-color': '#183454',
      'fog-color': '#0b1526',
      'sky-horizon-blend': 0.55,
      'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 0.9, 5, 0.4, 7, 0],
    };
  }
  return {
    'sky-color': '#c7dcf2',
    'horizon-color': '#eef5fc',
    'fog-color': '#e8f0f8',
    'sky-horizon-blend': 0.5,
    'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 0.85, 5, 0.35, 7, 0],
  };
}

function buildLabelLayers(opts: {
  countryColor: string;
  cityColor: string;
  waterNameColor: string;
  haloColor: string;
  includeTowns?: boolean;
}): LayerSpecification[] {
  const layers: LayerSpecification[] = [
    {
      id: 'water-name-ocean',
      type: 'symbol',
      source: 'openmaptiles',
      'source-layer': 'water_name',
      filter: ['in', ['get', 'class'], ['literal', ['ocean', 'sea']]],
      minzoom: 1.5,
      maxzoom: 7,
      layout: {
        'text-field': ['coalesce', ['get', 'name:ko'], ['get', 'name:latin'], ['get', 'name']],
        'text-font': ['Noto Sans Italic'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 1.5, 9.5, 5, 13],
        'text-letter-spacing': 0.22,
        'text-max-width': 7,
      },
      paint: {
        'text-color': opts.waterNameColor,
        'text-halo-color': opts.haloColor,
        'text-halo-width': 1.1,
      },
    },
    {
      id: 'place-country',
      type: 'symbol',
      source: 'openmaptiles',
      'source-layer': 'place',
      filter: ['==', ['get', 'class'], 'country'],
      minzoom: 1.5,
      maxzoom: 6.5,
      layout: {
        'text-field': ['coalesce', ['get', 'name:ko'], ['get', 'name:latin'], ['get', 'name']],
        'text-font': ['Noto Sans Regular'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 2, 9.5, 5.5, 12.5],
        'text-letter-spacing': 0.12,
        'text-transform': 'uppercase',
        'text-max-width': 8,
      },
      paint: {
        'text-color': opts.countryColor,
        'text-halo-color': opts.haloColor,
        'text-halo-width': 1.4,
      },
    },
    {
      id: 'place-major-city',
      type: 'symbol',
      source: 'openmaptiles',
      'source-layer': 'place',
      filter: [
        'all',
        ['==', ['get', 'class'], 'city'],
        ['any', ['==', ['get', 'capital'], 2], ['<=', ['coalesce', ['get', 'rank'], 10], 5]],
      ],
      minzoom: 3.0,
      layout: {
        'text-field': ['coalesce', ['get', 'name:ko'], ['get', 'name:latin'], ['get', 'name']],
        'text-font': ['Noto Sans Regular'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 3, 10, 8, 13.5],
      },
      paint: {
        'text-color': opts.cityColor,
        'text-halo-color': opts.haloColor,
        'text-halo-width': 1.5,
      },
    },
  ];

  if (opts.includeTowns) {
    layers.push({
      id: 'place-town',
      type: 'symbol',
      source: 'openmaptiles',
      'source-layer': 'place',
      filter: ['in', ['get', 'class'], ['literal', ['town', 'village', 'suburb']]],
      minzoom: 7,
      layout: {
        'text-field': ['coalesce', ['get', 'name:ko'], ['get', 'name:latin'], ['get', 'name']],
        'text-font': ['Noto Sans Regular'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 7, 9.5, 12, 12],
      },
      paint: {
        'text-color': opts.cityColor,
        'text-halo-color': opts.haloColor,
        'text-halo-width': 1.2,
      },
    });
  }

  return layers;
}

/** 1. Editorial — refined vector atlas with subtle graticule & rivers */
function buildEditorialStyle(theme: ThemeMode, tileUrl: string): StyleSpecification {
  const isDark = theme === 'dark';
  return {
    version: 8,
    name: `History Weather Atlas — Editorial (${theme})`,
    glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    sky: buildSky(theme),
    sources: {
      openmaptiles: { type: 'vector', url: tileUrl },
      graticule: { type: 'geojson', data: GRATICULE_30 },
    },
    layers: [
      {
        id: 'background-land',
        type: 'background',
        paint: { 'background-color': isDark ? '#1a2536' : '#f5f7fb' },
      },
      {
        id: 'landcover-ice',
        type: 'fill',
        source: 'openmaptiles',
        'source-layer': 'landcover',
        filter: ['==', ['get', 'class'], 'ice'],
        paint: { 'fill-color': isDark ? '#243349' : '#e6eef7', 'fill-opacity': 0.55 },
      },
      {
        id: 'water-ocean',
        type: 'fill',
        source: 'openmaptiles',
        'source-layer': 'water',
        paint: { 'fill-color': isDark ? '#070c14' : '#d5e3f1' },
      },
      {
        id: 'graticule-lines',
        type: 'line',
        source: 'graticule',
        filter: ['==', ['get', 'special'], 0],
        paint: {
          'line-color': isDark ? 'rgba(148, 163, 184, 0.11)' : 'rgba(51, 65, 85, 0.10)',
          'line-width': 0.65,
        },
      },
      {
        id: 'graticule-equator',
        type: 'line',
        source: 'graticule',
        filter: ['==', ['get', 'special'], 1],
        paint: {
          'line-color': isDark ? 'rgba(125, 211, 252, 0.18)' : 'rgba(2, 132, 199, 0.18)',
          'line-width': 0.9,
          'line-dasharray': [4, 4],
        },
      },
      {
        id: 'waterway-rivers',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'waterway',
        minzoom: 4,
        paint: {
          'line-color': isDark ? 'rgba(56, 130, 180, 0.34)' : 'rgba(110, 166, 212, 0.55)',
          'line-width': ['interpolate', ['linear'], ['zoom'], 4, 0.5, 9, 1.3],
        },
      },
      {
        id: 'water-coastline',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'water',
        paint: {
          'line-color': isDark ? 'rgba(148, 163, 184, 0.30)' : 'rgba(71, 85, 105, 0.30)',
          'line-width': ['interpolate', ['linear'], ['zoom'], 1, 0.65, 6, 1.1],
        },
      },
      {
        id: 'boundary-country',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'boundary',
        filter: ['all', ['==', ['get', 'admin_level'], 2], ['!=', ['get', 'maritime'], 1]],
        paint: {
          'line-color': isDark ? 'rgba(148, 163, 184, 0.36)' : 'rgba(100, 116, 139, 0.36)',
          'line-width': ['interpolate', ['linear'], ['zoom'], 1, 0.65, 5, 1.15, 9, 1.5],
        },
      },
      ...buildLabelLayers({
        countryColor: isDark ? 'rgba(148, 163, 184, 0.54)' : 'rgba(71, 85, 105, 0.68)',
        cityColor: isDark ? 'rgba(203, 213, 225, 0.68)' : 'rgba(30, 41, 59, 0.80)',
        waterNameColor: isDark ? 'rgba(125, 211, 252, 0.28)' : 'rgba(56, 104, 148, 0.44)',
        haloColor: isDark ? 'rgba(7, 11, 18, 0.90)' : 'rgba(245, 247, 251, 0.92)',
      }),
    ],
  };
}

/** 2. Satellite Hybrid — real Esri World Imagery aerial photography + Korean labels & borders */
function buildSatelliteStyle(theme: ThemeMode, tileUrl: string): StyleSpecification {
  const isDark = theme === 'dark';
  return {
    version: 8,
    name: `History Weather Atlas — Satellite (${theme})`,
    glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    sky: buildSky(theme),
    sources: {
      'esri-imagery': {
        type: 'raster',
        tiles: [ESRI_IMAGERY_TILES],
        tileSize: 256,
        maxzoom: 17,
        attribution: 'Esri, Maxar, Earthstar Geographics',
      },
      openmaptiles: { type: 'vector', url: tileUrl },
    },
    layers: [
      {
        id: 'background-space',
        type: 'background',
        paint: { 'background-color': isDark ? '#050a14' : '#0f233b' },
      },
      {
        id: 'satellite-imagery',
        type: 'raster',
        source: 'esri-imagery',
        paint: {
          'raster-brightness-min': isDark ? 0.0 : 0.04,
          'raster-brightness-max': isDark ? 0.78 : 1.0,
          'raster-contrast': isDark ? 0.14 : 0.06,
          'raster-saturation': isDark ? -0.10 : 0.08,
        },
      },
      {
        id: 'boundary-country',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'boundary',
        filter: ['all', ['==', ['get', 'admin_level'], 2], ['!=', ['get', 'maritime'], 1]],
        paint: {
          'line-color': 'rgba(248, 250, 252, 0.46)',
          'line-width': ['interpolate', ['linear'], ['zoom'], 1, 0.7, 5, 1.2, 9, 1.6],
          'line-dasharray': [3, 2],
        },
      },
      ...buildLabelLayers({
        countryColor: 'rgba(248, 250, 252, 0.88)',
        cityColor: 'rgba(255, 255, 255, 0.94)',
        waterNameColor: 'rgba(186, 230, 253, 0.68)',
        haloColor: 'rgba(3, 7, 18, 0.88)',
        includeTowns: true,
      }),
    ],
  };
}

/** 3. Physical Relief — Esri World Physical Map (real shaded mountains, deserts & ocean trenches) */
function buildReliefStyle(theme: ThemeMode, tileUrl: string): StyleSpecification {
  const isDark = theme === 'dark';
  return {
    version: 8,
    name: `History Weather Atlas — Physical Relief (${theme})`,
    glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    sky: buildSky(theme),
    sources: {
      'esri-physical': {
        type: 'raster',
        tiles: [ESRI_PHYSICAL_TILES],
        tileSize: 256,
        maxzoom: 8,
        attribution: 'Esri, US National Park Service',
      },
      'esri-shaded': {
        type: 'raster',
        tiles: [ESRI_SHADED_RELIEF_TILES],
        tileSize: 256,
        maxzoom: 13,
        attribution: 'Esri',
      },
      openmaptiles: { type: 'vector', url: tileUrl },
    },
    layers: [
      {
        id: 'background-relief',
        type: 'background',
        paint: { 'background-color': isDark ? '#0c1824' : '#b7d4e8' },
      },
      {
        id: 'physical-base',
        type: 'raster',
        source: 'esri-physical',
        maxzoom: 9,
        paint: {
          'raster-brightness-min': 0,
          'raster-brightness-max': isDark ? 0.56 : 0.98,
          'raster-contrast': isDark ? 0.24 : 0.08,
          'raster-saturation': isDark ? -0.22 : 0.06,
        },
      },
      {
        id: 'shaded-detail',
        type: 'raster',
        source: 'esri-shaded',
        minzoom: 6,
        paint: {
          'raster-opacity': ['interpolate', ['linear'], ['zoom'], 6, 0, 8, 0.92],
          'raster-brightness-max': isDark ? 0.55 : 0.98,
          'raster-contrast': isDark ? 0.25 : 0.08,
        },
      },
      {
        id: 'waterway-rivers',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'waterway',
        minzoom: 4,
        paint: {
          'line-color': isDark ? 'rgba(96, 165, 250, 0.42)' : 'rgba(59, 130, 200, 0.58)',
          'line-width': ['interpolate', ['linear'], ['zoom'], 4, 0.6, 9, 1.4],
        },
      },
      {
        id: 'boundary-country',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'boundary',
        filter: ['all', ['==', ['get', 'admin_level'], 2], ['!=', ['get', 'maritime'], 1]],
        paint: {
          'line-color': isDark ? 'rgba(226, 232, 240, 0.44)' : 'rgba(51, 65, 85, 0.48)',
          'line-width': ['interpolate', ['linear'], ['zoom'], 1, 0.7, 5, 1.15, 9, 1.5],
        },
      },
      ...buildLabelLayers({
        countryColor: isDark ? 'rgba(241, 245, 249, 0.78)' : 'rgba(30, 41, 59, 0.80)',
        cityColor: isDark ? 'rgba(255, 255, 255, 0.90)' : 'rgba(15, 23, 42, 0.90)',
        waterNameColor: isDark ? 'rgba(186, 230, 253, 0.52)' : 'rgba(30, 78, 122, 0.62)',
        haloColor: isDark ? 'rgba(7, 13, 22, 0.88)' : 'rgba(255, 255, 255, 0.85)',
        includeTowns: true,
      }),
    ],
  };
}

/** 4. Detailed Street & 3D Buildings — full OpenMapTiles road, rail, park, water & 3D building extrusion */
function buildStreetStyle(theme: ThemeMode, tileUrl: string): StyleSpecification {
  const isDark = theme === 'dark';
  return {
    version: 8,
    name: `History Weather Atlas — Street & 3D (${theme})`,
    glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    sky: buildSky(theme),
    sources: {
      openmaptiles: { type: 'vector', url: tileUrl },
    },
    layers: [
      {
        id: 'background-land',
        type: 'background',
        paint: { 'background-color': isDark ? '#12161f' : '#f2f3f5' },
      },
      {
        id: 'landuse-residential',
        type: 'fill',
        source: 'openmaptiles',
        'source-layer': 'landuse',
        filter: ['in', ['get', 'class'], ['literal', ['residential', 'suburb', 'neighbourhood']]],
        minzoom: 6,
        paint: { 'fill-color': isDark ? '#181e2a' : '#e9ecf0', 'fill-opacity': 0.75 },
      },
      {
        id: 'landcover-green',
        type: 'fill',
        source: 'openmaptiles',
        'source-layer': 'landcover',
        filter: ['in', ['get', 'class'], ['literal', ['wood', 'forest', 'grass', 'park']]],
        paint: { 'fill-color': isDark ? '#14261f' : '#d8ead3', 'fill-opacity': 0.72 },
      },
      {
        id: 'landuse-park',
        type: 'fill',
        source: 'openmaptiles',
        'source-layer': 'park',
        paint: { 'fill-color': isDark ? '#152b22' : '#cfe6c8', 'fill-opacity': 0.68 },
      },
      {
        id: 'water-ocean',
        type: 'fill',
        source: 'openmaptiles',
        'source-layer': 'water',
        paint: { 'fill-color': isDark ? '#09111d' : '#bad8f2' },
      },
      {
        id: 'waterway-rivers',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'waterway',
        minzoom: 4,
        paint: {
          'line-color': isDark ? '#142b44' : '#9cc7ec',
          'line-width': ['interpolate', ['linear'], ['zoom'], 4, 0.7, 10, 2.2],
        },
      },
      {
        id: 'road-minor',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        filter: ['in', ['get', 'class'], ['literal', ['minor', 'service', 'tertiary']]],
        minzoom: 9,
        paint: {
          'line-color': isDark ? '#242d3d' : '#ffffff',
          'line-width': ['interpolate', ['linear'], ['zoom'], 9, 0.5, 14, 2.6],
        },
      },
      {
        id: 'road-secondary',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        filter: ['in', ['get', 'class'], ['literal', ['secondary', 'primary']]],
        minzoom: 6,
        paint: {
          'line-color': isDark ? '#334155' : '#fef3c7',
          'line-width': ['interpolate', ['linear'], ['zoom'], 6, 0.6, 12, 3.2],
        },
      },
      {
        id: 'road-motorway',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        filter: ['in', ['get', 'class'], ['literal', ['motorway', 'trunk']]],
        minzoom: 4,
        paint: {
          'line-color': isDark ? '#4b5e7a' : '#f59e0b',
          'line-width': ['interpolate', ['linear'], ['zoom'], 4, 0.7, 10, 2.8, 14, 5.2],
        },
      },
      {
        id: 'rail-lines',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'transportation',
        filter: ['==', ['get', 'class'], 'rail'],
        minzoom: 7,
        paint: {
          'line-color': isDark ? 'rgba(148, 163, 184, 0.38)' : 'rgba(100, 116, 139, 0.50)',
          'line-width': ['interpolate', ['linear'], ['zoom'], 7, 0.5, 13, 1.4],
          'line-dasharray': [4, 3],
        },
      },
      {
        id: 'buildings-3d',
        type: 'fill-extrusion',
        source: 'openmaptiles',
        'source-layer': 'building',
        minzoom: 11,
        paint: {
          'fill-extrusion-color': isDark ? '#253145' : '#dbe2ec',
          'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 12],
          'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
          'fill-extrusion-opacity': 0.78,
        },
      },
      {
        id: 'boundary-country',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'boundary',
        filter: ['all', ['==', ['get', 'admin_level'], 2], ['!=', ['get', 'maritime'], 1]],
        paint: {
          'line-color': isDark ? 'rgba(148, 163, 184, 0.45)' : 'rgba(100, 116, 139, 0.55)',
          'line-width': ['interpolate', ['linear'], ['zoom'], 1, 0.7, 6, 1.4],
        },
      },
      ...buildLabelLayers({
        countryColor: isDark ? 'rgba(148, 163, 184, 0.65)' : 'rgba(71, 85, 105, 0.78)',
        cityColor: isDark ? 'rgba(241, 245, 249, 0.88)' : 'rgba(15, 23, 42, 0.88)',
        waterNameColor: isDark ? 'rgba(125, 211, 252, 0.42)' : 'rgba(37, 99, 158, 0.56)',
        haloColor: isDark ? 'rgba(10, 14, 22, 0.92)' : 'rgba(255, 255, 255, 0.92)',
        includeTowns: true,
      }),
    ],
  };
}

/** 5. Nautical Antique — engraved double-coastlines, 15° graticule, tropics, & shaded mountain overlay */
function buildAntiqueStyle(theme: ThemeMode, tileUrl: string): StyleSpecification {
  const isDark = theme === 'dark';
  const sources: Record<string, SourceSpecification> = {
    openmaptiles: { type: 'vector', url: tileUrl },
    graticule: { type: 'geojson', data: GRATICULE_15 },
    'esri-shaded': {
      type: 'raster',
      tiles: [ESRI_SHADED_RELIEF_TILES],
      tileSize: 256,
      maxzoom: 13,
      attribution: 'Esri',
    },
  };

  return {
    version: 8,
    name: `History Weather Atlas — Nautical Antique (${theme})`,
    glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    sky: buildSky(theme),
    sources,
    layers: [
      {
        id: 'background-parchment',
        type: 'background',
        paint: { 'background-color': isDark ? '#1e1b16' : '#efe6d4' },
      },
      {
        id: 'antique-hillshade',
        type: 'raster',
        source: 'esri-shaded',
        paint: {
          'raster-opacity': isDark ? 0.16 : 0.24,
          'raster-saturation': -1,
          'raster-contrast': 0.22,
          'raster-brightness-max': isDark ? 0.65 : 0.96,
        },
      },
      {
        id: 'water-ocean',
        type: 'fill',
        source: 'openmaptiles',
        'source-layer': 'water',
        paint: { 'fill-color': isDark ? '#0d131a' : '#d2dfe2' },
      },
      {
        id: 'graticule-grid',
        type: 'line',
        source: 'graticule',
        filter: ['==', ['get', 'special'], 0],
        paint: {
          'line-color': isDark ? 'rgba(216, 180, 108, 0.14)' : 'rgba(120, 92, 58, 0.15)',
          'line-width': 0.6,
        },
      },
      {
        id: 'graticule-equator',
        type: 'line',
        source: 'graticule',
        filter: ['==', ['get', 'special'], 1],
        paint: {
          'line-color': isDark ? 'rgba(216, 180, 108, 0.36)' : 'rgba(138, 90, 44, 0.38)',
          'line-width': 1.1,
        },
      },
      {
        id: 'graticule-tropics',
        type: 'line',
        source: 'graticule',
        filter: ['==', ['get', 'special'], 2],
        paint: {
          'line-color': isDark ? 'rgba(216, 180, 108, 0.28)' : 'rgba(154, 104, 52, 0.34)',
          'line-width': 0.9,
          'line-dasharray': [5, 4],
        },
      },
      {
        id: 'waterway-rivers',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'waterway',
        minzoom: 3.5,
        paint: {
          'line-color': isDark ? 'rgba(120, 160, 178, 0.40)' : 'rgba(104, 146, 162, 0.65)',
          'line-width': ['interpolate', ['linear'], ['zoom'], 3.5, 0.6, 9, 1.5],
        },
      },
      // Engraved double-coastline halo + crisp ink stroke
      {
        id: 'water-coastline-outer',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'water',
        paint: {
          'line-color': isDark ? 'rgba(216, 180, 108, 0.16)' : 'rgba(116, 92, 62, 0.22)',
          'line-width': ['interpolate', ['linear'], ['zoom'], 1, 3.2, 6, 5.2],
          'line-blur': 1.5,
        },
      },
      {
        id: 'water-coastline-ink',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'water',
        paint: {
          'line-color': isDark ? 'rgba(216, 180, 108, 0.56)' : 'rgba(92, 68, 42, 0.62)',
          'line-width': ['interpolate', ['linear'], ['zoom'], 1, 0.85, 6, 1.3],
        },
      },
      {
        id: 'boundary-country',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'boundary',
        filter: ['all', ['==', ['get', 'admin_level'], 2], ['!=', ['get', 'maritime'], 1]],
        paint: {
          'line-color': isDark ? 'rgba(216, 180, 108, 0.36)' : 'rgba(130, 82, 54, 0.42)',
          'line-width': ['interpolate', ['linear'], ['zoom'], 1, 0.7, 6, 1.25],
          'line-dasharray': [3, 2],
        },
      },
      ...buildLabelLayers({
        countryColor: isDark ? 'rgba(236, 212, 164, 0.68)' : 'rgba(84, 58, 34, 0.78)',
        cityColor: isDark ? 'rgba(248, 236, 210, 0.82)' : 'rgba(54, 38, 22, 0.88)',
        waterNameColor: isDark ? 'rgba(216, 180, 108, 0.40)' : 'rgba(72, 102, 114, 0.65)',
        haloColor: isDark ? 'rgba(15, 18, 22, 0.90)' : 'rgba(239, 230, 212, 0.92)',
      }),
    ],
  };
}

const PRESET_REGISTRY: MapStylePreset[] = [
  {
    id: 'editorial',
    labelKo: '에디토리얼',
    labelEn: 'Editorial',
    descKo: '',
    descEn: '',
    kind: 'editorial',
    preview: {
      dark: ['#070c14', '#1d293b'],
      light: ['#d5e3f1', '#f5f7fb'],
    },
    buildStyle: buildEditorialStyle,
  },
  {
    id: 'satellite',
    labelKo: '위성',
    labelEn: 'Satellite',
    descKo: '',
    descEn: '',
    kind: 'satellite',
    preview: {
      dark: ['#0a2538', '#1f442b'],
      light: ['#1b4d72', '#3d7244'],
    },
    buildStyle: buildSatelliteStyle,
  },
  {
    id: 'relief',
    labelKo: '지형',
    labelEn: 'Relief',
    descKo: '',
    descEn: '',
    kind: 'relief',
    preview: {
      dark: ['#132d42', '#3a4a3a'],
      light: ['#8dbcd8', '#b7cca2'],
    },
    buildStyle: buildReliefStyle,
  },
  {
    id: 'street',
    labelKo: '도로',
    labelEn: 'Street',
    descKo: '',
    descEn: '',
    kind: 'street',
    preview: {
      dark: ['#12161f', '#3b4f6e'],
      light: ['#bad8f2', '#f5c26b'],
    },
    buildStyle: buildStreetStyle,
  },
  {
    id: 'antique',
    labelKo: '고지도',
    labelEn: 'Antique',
    descKo: '',
    descEn: '',
    kind: 'antique',
    preview: {
      dark: ['#0d131a', '#4a3d28'],
      light: ['#d2dfe2', '#e5d3b3'],
    },
    buildStyle: buildAntiqueStyle,
  },
];

export function getMapStylePresets(): readonly MapStylePreset[] {
  return PRESET_REGISTRY;
}

/**
 * Extensibility hook: register a custom MapLibre StyleSpecification builder or external style.json URL.
 */
export function registerMapStylePreset(preset: MapStylePreset): void {
  const idx = PRESET_REGISTRY.findIndex((p) => p.id === preset.id);
  if (idx >= 0) {
    PRESET_REGISTRY[idx] = preset;
  } else {
    PRESET_REGISTRY.push(preset);
  }
}

export function resolveMapStyle(
  presetId: MapStyleId = 'editorial',
  theme: ThemeMode = 'dark',
  tileUrl: string = MAP_TILE_SOURCE_URL,
): StyleSpecification | string {
  const preset = PRESET_REGISTRY.find((p) => p.id === presetId) ?? PRESET_REGISTRY[0];
  return preset.buildStyle(theme, tileUrl);
}

export function readStoredMapStyle(): MapStyleId {
  if (typeof window === 'undefined') return 'editorial';
  try {
    const saved = window.localStorage.getItem(MAP_STYLE_STORAGE_KEY);
    if (saved && PRESET_REGISTRY.some((p) => p.id === saved)) {
      return saved;
    }
  } catch {
    // Ignore storage restriction
  }
  return 'editorial';
}

export function saveStoredMapStyle(presetId: MapStyleId): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(MAP_STYLE_STORAGE_KEY, presetId);
  } catch {
    // Ignore storage restriction
  }
}

export function readStoredMapProjection(): MapProjection {
  if (typeof window === 'undefined') return 'mercator';
  try {
    const saved = window.localStorage.getItem(MAP_PROJECTION_STORAGE_KEY);
    if (saved === 'globe' || saved === 'mercator') return saved;
  } catch {
    // Ignore storage restriction
  }
  return 'mercator';
}

export function saveStoredMapProjection(projection: MapProjection): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(MAP_PROJECTION_STORAGE_KEY, projection);
  } catch {
    // Ignore storage restriction
  }
}

/** Backwards-compatible alias */
export function createDarkEditorialStyle(tileUrl: string = MAP_TILE_SOURCE_URL): StyleSpecification {
  return resolveMapStyle('editorial', 'dark', tileUrl) as StyleSpecification;
}
