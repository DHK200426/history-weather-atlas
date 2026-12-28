import { defineConfig } from 'astro/config';
import preact from '@astrojs/preact';
import tailwindcss from '@tailwindcss/vite';

function resolveSiteUrl() {
  const raw =
    process.env.PUBLIC_SITE_URL?.trim() ||
    process.env.CF_PAGES_URL?.trim() ||
    'https://skyofthatday.dhkim200426.workers.dev';
  try {
    return new URL(raw).toString().replace(/\/+$/, '');
  } catch {
    return 'https://skyofthatday.dhkim200426.workers.dev';
  }
}

export default defineConfig({
  site: resolveSiteUrl(),
  output: 'static',
  outDir: './dist',
  trailingSlash: 'ignore',
  server: {
    host: true,
  },
  integrations: [preact({ compat: true })],
  vite: {
    plugins: [tailwindcss()],
    server: {
      allowedHosts: ['.app.github.dev'],
    },
    resolve: {
      alias: {
        '@shared': new URL('./shared', import.meta.url).pathname,
      },
    },
  },
});
