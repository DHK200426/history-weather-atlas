import type { Messages } from './ko';

/**
 * English UI stub synchronized strictly with ko.ts Messages type.
 * MVP launches in Korean ('ko'); '/en/...' routes will hydrate from this dictionary
 * alongside `scope === "global"` curated events.
 */
export const en: Messages = {
  site: {
    name: 'History Weather Atlas',
    englishName: 'History Weather Atlas',
    tagline: 'Pick a date on the calendar to explore world history and its verified sky.',
    description:
      'A zero-server static archive pairing historical events on a dark editorial world map with verified meteorological records—from Korean royal chronicles to ERA5 reanalysis.',
  },
  nav: {
    selectDate: 'Select Date',
    randomDate: 'Random Date',
    today: 'Today',
    prevDay: 'Previous Day',
    nextDay: 'Next Day',
    about: 'About',
    close: 'Close',
    backToMap: 'Map',
  },
  filters: {
    all: 'All',
    kr: 'Korea',
    world: 'World',
    gradePrefix: 'Grade',
  },
  map: {
    loading: 'Loading world atlas…',
    eventsOnDay: 'events',
    emptyTitle: 'No verified records on this date',
    emptyDescription: 'Explore another verified date below.',
    tryAvailableDate: 'Jump to a verified date',
    swipeHint: '',
    openDetail: 'Details',
    clusterCount: 'events',
  },
  weather: {
    noNumericTemp: 'No thermometer record',
    documentaryNotice:
      'Only qualitative historical chronicle records exist; temperature figures are never estimated.',
    tempMinMax: 'Low / High',
    precip: 'Precipitation',
    windMax: 'Max Wind',
    stationDistance: 'Station / Grid Distance',
    rawTextHeading: 'Primary Chronicle Excerpt',
    calendarNoteHeading: 'Calendar Conversion Note',
    uncertaintyHeading: 'Spatial Resolution & Uncertainty',
    sourceHeading: 'Weather Data Source',
    verifiedDate: 'Last Verified',
    gridAverageWarning: 'Grid average — local micro-weather may differ.',
    grades: {
      S: {
        badge: 'S · Observed / Chronicle',
        name: 'Grade S — Direct Station Observation or Royal Chronicle',
        shortDesc: 'Direct ground station (≤50km) or Hanyang Seungjeongwon Ilgi record',
        detailDesc:
          'Direct instrumental weather station records (KMA ASOS, Met Office HadCET) or daily court weather observations from Hanyang.',
      },
      A: {
        badge: 'A · ERA5 Reanalysis',
        name: 'Grade A — ERA5 Reanalysis (~25km grid)',
        shortDesc: 'Post-1940 Copernicus ERA5 ~25km gridded reanalysis estimate',
        detailDesc:
          'Daily Copernicus ERA5 reanalysis (~25km grid) with exact haversine distance to the nearest grid center.',
      },
      B: {
        badge: 'B · 20CRv3 Wide Grid',
        name: 'Grade B — 20CRv3 Reanalysis (~75km grid)',
        shortDesc: '1806–1939 NOAA 20CRv3 wide-grid estimate with wider uncertainty',
        detailDesc:
          'Historical reanalysis (~75km grid) reconstructed from surface pressure records; uncertainty bounds are always surfaced.',
      },
      C: {
        badge: 'C · Historical Text',
        name: 'Grade C — Qualitative Historical Chronicle',
        shortDesc: 'Qualitative text and traditional seal only; temperature is always null',
        detailDesc:
          'Pre-instrumental chronicles such as the Annals of the Joseon Dynasty or Samguk Sagi. Numeric temperatures are strictly omitted.',
      },
    },
  },
  detail: {
    scrollForStory: 'Scroll down for historical context',
    summaryHeading: 'The Event',
    weatherContextHeading: 'Sky & Atmosphere',
    significanceHeading: 'Historical Significance',
    sourcesHeading: 'Verified Sources',
    trustDrawerTitle: 'Data Reliability & Provenance',
    openTrustDrawer: 'Inspect data grade & sources',
    share: 'Share',
    downloadCard: 'Save Card PNG',
    copiedLink: 'Link copied',
    cardComingSoon: 'Card PNG coming soon',
  },
  eras: {
    'three-kingdoms': 'Korea · Three Kingdoms',
    goryeo: 'Korea · Goryeo',
    joseon: 'Korea · Joseon',
    'korean-modern': 'Korea · Modern',
    'world-ancient': 'World · Ancient',
    'world-medieval': 'World · Medieval',
    'world-modern': 'World · Modern',
  },
  about: {
    title: 'History Weather Atlas',
    intro:
      'An ad-free, zero-server static archive connecting world and Korean historical events to their verified weather records across 2,000 years.',
    principlesTitle: 'Data Honesty Principles',
    principles: [
      'Qualitative documentary records never include fabricated temperatures or rainfall numbers.',
      'Every event and weather value links directly to its verified primary source or API request URL.',
      'No invented weather causality—only documented conditions and seasonal atmosphere.',
      'Julian and Korean lunar calendar conversions are explicitly noted alongside Gregorian MM-DD keys.',
    ],
    stackTitle: '2,000-Year Multi-Tier Weather Stack',
    supportTitle: 'Support',
    supportDescription:
      'Help sustain archival research and historical weather data curation.',
    supportLabel: 'Help cover hosting',
    noAdsNote: '',
  },
  notFound: {
    code: '404 · Not Found',
    title: 'We could not find that historical sky',
    description:
      'This date or event URL is not yet in our verified archive. Return home or browse one of our verified dates below.',
    backHome: 'Back to Home',
    availableDatesHeading: 'Verified Dates in the Archive',
  },
  customDay: {
    title: 'My Day Sky',
    sameDayHistoryHeading: 'On this same date in other years',
    sameDayEmptyLink: 'Explore other dates on the map',
    timeSlots: {
      dawn: 'Dawn',
      day: 'Day',
      dusk: 'Sunset',
      night: 'Night',
    },
    basisDailyMean: 'Daily Avg',
    saveStoryCard: 'Save 9:16 Image',
    copyShareLink: 'Copy Share Link',
    registerAnother: 'Check Another Day',
    privacyCaution:
      'The share URL includes your title, date, and city. Please avoid real names or sensitive info.',
    generatingPostcard: 'Creating 9:16 postcard PNG…',
    savedPostcard: 'Saved 9:16 postcard PNG',
    sharedPostcard: 'Shared 9:16 postcard image',
    postcardError: 'Could not generate postcard image',
    copiedLink: 'Share link copied',
  },
};
