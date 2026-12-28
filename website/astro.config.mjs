// Website alles-klaro.at (Landingpage, Blog, Rechtstexte) – rein statisch, ohne Cookies und Tracking.
// Die App selbst liegt im Hauptprojekt und läuft unter app.alles-klaro.at.
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import { SITE_URL } from './src/consts.ts';
import { blogLastmod } from './src/sitemap/lastmod.ts';

const lastmod = blogLastmod(new URL('./src/content/blog/', import.meta.url));

export default defineConfig({
  site: SITE_URL,
  trailingSlash: 'never',
  build: { format: 'file' },
  integrations: [
    sitemap({
      // Nur Blogbeiträge haben ein verlässliches Änderungsdatum, andere Seiten bleiben ohne
      serialize: (item) => ({ ...item, lastmod: lastmod.get(new URL(item.url).pathname) }),
    }),
  ],
});
