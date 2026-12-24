import fs from 'node:fs';
import path from 'node:path';
import type { AtlasIndex, HistoricalEvent, Locale } from '@/types/event';

const PUBLIC_DATA_ROOT = path.resolve(process.cwd(), 'public', 'data');

export function loadAtlasIndexSync(locale: Locale = 'ko'): AtlasIndex {
  const indexPath = path.join(PUBLIC_DATA_ROOT, locale, 'index.json');
  const raw = fs.readFileSync(indexPath, 'utf-8');
  return JSON.parse(raw) as AtlasIndex;
}

export function loadDayEventsSync(mmdd: string, locale: Locale = 'ko'): HistoricalEvent[] {
  const dayPath = path.join(PUBLIC_DATA_ROOT, locale, 'days', `${mmdd}.json`);
  if (!fs.existsSync(dayPath)) {
    return [];
  }
  const raw = fs.readFileSync(dayPath, 'utf-8');
  return JSON.parse(raw) as HistoricalEvent[];
}

export function loadAllEventsSync(locale: Locale = 'ko'): HistoricalEvent[] {
  const index = loadAtlasIndexSync(locale);
  const all: HistoricalEvent[] = [];
  for (const mmdd of Object.keys(index.days).sort()) {
    all.push(...loadDayEventsSync(mmdd, locale));
  }
  return all;
}

export function formatMmddKo(mmdd: string): string {
  const [m, d] = mmdd.split('-').map((n) => Number.parseInt(n, 10));
  if (!m || !d) return mmdd;
  return `${m}월 ${d}일`;
}
