import type { StyleSpecification } from 'maplibre-gl';

/**
 * Tile source abstraction: defaults to OpenFreeMap free vector tiles,
 * designed for 1-line swap to self-hosted Protomaps PMTiles in the future.
 */
export const MAP_TILE_SOURCE_URL = 'https://tiles.openfreemap.org/planet';

/**
 * Custom dark editorial MapLibre style specification (verified against OpenFreeMap schema):
 * - Strips roads, buildings, POIs, and commercial clutter.
 * - Exposes only deep ocean, muted charcoal landmass, subtle national boundaries,
 *   and refined country / major city typography.
 */
export function createDarkEditorialStyle(tileUrl: string = MAP_TILE_SOURCE_URL): StyleSpecification {
  return {
    version: 8,
    name: 'History Weather Atlas — Dark Editorial',
    glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    sources: {
      openmaptiles: {
        type: 'vector',
        url: tileUrl,
      },
    },
    layers: [
      {
        id: 'background-land',
        type: 'background',
        paint: {
          'background-color': '#1d293b',
        },
      },
      {
        id: 'landcover-ice',
        type: 'fill',
        source: 'openmaptiles',
        'source-layer': 'landcover',
        filter: ['==', ['get', 'class'], 'ice'],
        paint: {
          'fill-color': '#26344a',
          'fill-opacity': 0.55,
        },
      },
      {
        id: 'water-ocean',
        type: 'fill',
        source: 'openmaptiles',
        'source-layer': 'water',
        paint: {
          'fill-color': '#070c14',
        },
      },
      {
        id: 'water-coastline-subtle',
        type: 'line',
        source: 'openmaptiles',
        'source-layer': 'water',
        paint: {
          'line-color': 'rgba(148, 163, 184, 0.28)',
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
          'line-color': 'rgba(148, 163, 184, 0.38)',
          'line-width': ['interpolate', ['linear'], ['zoom'], 1, 0.65, 5, 1.15, 9, 1.5],
        },
      },
      {
        id: 'place-country',
        type: 'symbol',
        source: 'openmaptiles',
        'source-layer': 'place',
        filter: ['==', ['get', 'class'], 'country'],
        minzoom: 1.5,
        maxzoom: 6,
        layout: {
          'text-field': ['coalesce', ['get', 'name:ko'], ['get', 'name:latin'], ['get', 'name']],
          'text-font': ['Noto Sans Regular'],
          'text-size': ['interpolate', ['linear'], ['zoom'], 2, 9.5, 5, 12],
          'text-letter-spacing': 0.14,
          'text-transform': 'uppercase',
          'text-max-width': 8,
        },
        paint: {
          'text-color': 'rgba(148, 163, 184, 0.48)',
          'text-halo-color': 'rgba(7, 11, 18, 0.9)',
          'text-halo-width': 1.2,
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
          ['any', ['==', ['get', 'capital'], 2], ['<=', ['coalesce', ['get', 'rank'], 10], 4]],
        ],
        minzoom: 3.2,
        layout: {
          'text-field': ['coalesce', ['get', 'name:ko'], ['get', 'name:latin'], ['get', 'name']],
          'text-font': ['Noto Sans Regular'],
          'text-size': ['interpolate', ['linear'], ['zoom'], 3.2, 10, 8, 13],
        },
        paint: {
          'text-color': 'rgba(203, 213, 225, 0.62)',
          'text-halo-color': 'rgba(7, 11, 18, 0.92)',
          'text-halo-width': 1.3,
        },
      },
    ],
  };
}
