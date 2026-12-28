import type { APIRoute } from 'astro';
import { loadAllEventsSync, loadAtlasIndexSync } from '@/lib/data';

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export const GET: APIRoute = ({ site }) => {
  const base = (site ?? new URL('https://skyofthatday.dhkim200426.workers.dev'))
    .toString()
    .replace(/\/+$/, '');

  const index = loadAtlasIndexSync('ko');
  const events = loadAllEventsSync('ko');
  const indexLastMod =
    typeof index.generated_at === 'string' && /^\d{4}-\d{2}-\d{2}/.test(index.generated_at)
      ? index.generated_at.slice(0, 10)
      : null;

  const entries: string[] = [];

  // Root home page
  entries.push(
    `<url><loc>${escapeXml(`${base}/`)}</loc>${indexLastMod ? `<lastmod>${indexLastMod}</lastmod>` : ''}<changefreq>daily</changefreq><priority>1.0</priority></url>`,
  );

  // 366 day pages
  for (const mmdd of Object.keys(index.days).sort()) {
    entries.push(
      `<url><loc>${escapeXml(`${base}/${mmdd}/`)}</loc>${indexLastMod ? `<lastmod>${indexLastMod}</lastmod>` : ''}<changefreq>monthly</changefreq><priority>0.7</priority></url>`,
    );
  }

  // Event detail pages
  for (const ev of events) {
    const lastMod = /^\d{4}-\d{2}-\d{2}$/.test(ev.verified_date) ? ev.verified_date : indexLastMod;
    entries.push(
      `<url><loc>${escapeXml(`${base}/${ev.mmdd}/${ev.slug}/`)}</loc>${lastMod ? `<lastmod>${lastMod}</lastmod>` : ''}<changefreq>yearly</changefreq><priority>0.8</priority></url>`,
    );
  }

  const xml =
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    entries.join('\n') +
    `\n</urlset>\n`;

  return new Response(xml, {
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
    },
  });
};
