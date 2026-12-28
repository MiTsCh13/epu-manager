// Änderungsdatum der Blogbeiträge in der Sitemap (website/src/sitemap/lastmod.ts)
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { blogLastmod } from '../../website/src/sitemap/lastmod';

function ordner(dateien: Record<string, string>): URL {
  const dir = mkdtempSync(join(tmpdir(), 'blog-'));
  for (const [name, text] of Object.entries(dateien)) writeFileSync(join(dir, name), text);
  return pathToFileURL(`${dir}/`);
}

describe('blogLastmod', () => {
  it('nimmt „updated“, sonst „date“', () => {
    const map = blogLastmod(
      ordner({
        'neu.md': "---\ntitle: 'A'\ndate: 2026-12-20\n---\nupdated: 2030-01-01",
        'alt.md': "---\ntitle: 'B'\ndate: 2026-11-22\nupdated: 2026-12-27\n---\nText",
        'notiz.txt': 'kein Beitrag',
      })
    );
    expect(Object.fromEntries(map)).toEqual({ '/blog/neu': '2026-12-20', '/blog/alt': '2026-12-27' });
  });

  it('bricht ab, wenn das Datum fehlt', () => {
    expect(() => blogLastmod(ordner({ 'x.md': "---\ntitle: 'X'\n---\n" }))).toThrow('Kein Datum');
  });
});
