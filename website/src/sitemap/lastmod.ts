import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * Letzte inhaltliche Änderung je Blogbeitrag für die Sitemap: `updated`, sonst `date` aus dem Frontmatter.
 * Bewusst kein Build- oder Dateidatum – Google wertet lastmod nur, wenn es echte Änderungen zeigt.
 * (astro:content gibt es in astro.config.mjs noch nicht, deshalb werden die Dateien direkt gelesen.)
 */
export function blogLastmod(dir: URL): Map<string, string> {
  const result = new Map<string, string>();
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.md'))) {
    const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---/.exec(readFileSync(new URL(file, dir), 'utf8'))?.[1] ?? '';
    const day = (key: string) => new RegExp(`^${key}:\\s*['"]?(\\d{4}-\\d{2}-\\d{2})`, 'm').exec(frontmatter)?.[1];
    const lastmod = day('updated') ?? day('date');
    if (!lastmod) throw new Error(`Kein Datum im Frontmatter: ${fileURLToPath(new URL(file, dir))}`);
    result.set(`/blog/${file.replace(/\.md$/, '')}`, lastmod);
  }
  return result;
}
