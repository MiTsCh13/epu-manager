// Website alles-klaro.at (Landingpage, Blog, Rechtstexte) – rein statisch, ohne Cookies und Tracking.
// Die App selbst liegt im Hauptprojekt und läuft unter app.alles-klaro.at.
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

export default defineConfig({
  site: 'https://www.alles-klaro.at',
  trailingSlash: 'never',
  build: { format: 'file' },
  integrations: [sitemap()],
});
