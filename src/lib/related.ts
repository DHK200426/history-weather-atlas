import type { Locale } from '@/types/event';
import { buildDataUrl } from '@/i18n';

export interface RelatedEvent {
  id: string;
  slug: string;
  mmdd: string;
  title_ko: string;
  year: number;
  relation: string;
}

type RelatedMap = Record<string, RelatedEvent[]>;

const relatedPromiseCache: Partial<Record<Locale, Promise<RelatedMap | null>>> = {};

function isValidRelatedItem(item: unknown): item is RelatedEvent {
  if (!item || typeof item !== 'object') return false;
  const r = item as Record<string, unknown>;
  return (
    typeof r.id === 'string' &&
    r.id.length > 0 &&
    typeof r.slug === 'string' &&
    r.slug.length > 0 &&
    typeof r.mmdd === 'string' &&
    /^\d{2}-\d{2}$/.test(r.mmdd) &&
    typeof r.title_ko === 'string' &&
    r.title_ko.length > 0 &&
    typeof r.year === 'number' &&
    Number.isFinite(r.year) &&
    typeof r.relation === 'string'
  );
}

function validateRelatedMap(raw: unknown): RelatedMap | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const out: RelatedMap = {};
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    if (!Array.isArray(val)) continue;
    const validItems = val.filter(isValidRelatedItem);
    if (validItems.length > 0) {
      out[key] = validItems;
    }
  }
  return out;
}

export function fetchRelatedMapOnce(locale: Locale = 'ko'): Promise<RelatedMap | null> {
  if (!relatedPromiseCache[locale]) {
    relatedPromiseCache[locale] = fetch(buildDataUrl('related.json', locale))
      .then((res) => (res.ok ? res.json() : null))
      .then((raw) => validateRelatedMap(raw))
      .catch(() => null);
  }
  return relatedPromiseCache[locale]!;
}

export async function getRelatedEvents(
  eventId: string,
  locale: Locale = 'ko',
): Promise<RelatedEvent[]> {
  if (!eventId) return [];
  const map = await fetchRelatedMapOnce(locale);
  if (!map) return [];
  return map[eventId] ?? [];
}
