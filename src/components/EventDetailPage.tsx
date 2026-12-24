import type { HistoricalEvent, Locale } from '@/types/event';
import { EventDetailView } from '@/components/detail/EventDetailView';

export interface EventDetailPageProps {
  event: HistoricalEvent;
  locale?: Locale;
}

export function EventDetailPage({ event, locale = 'ko' }: EventDetailPageProps) {
  return <EventDetailView event={event} locale={locale} />;
}
