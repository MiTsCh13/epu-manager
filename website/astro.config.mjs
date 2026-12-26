// Website alles-klaro.at (Landingpage, Blog, Rechtstexte) – rein statisch, ohne Cookies und Tracking.
// Die App selbst liegt im Hauptprojekt und läuft unter app.alles-klaro.at.
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import { SITE_URL } from './src/consts.ts';

export default defineConfig({
  site: SITE_URL,
  trailingSlash: 'never',
  build: { format: 'file' },
  integrations: [sitemap()],
});
