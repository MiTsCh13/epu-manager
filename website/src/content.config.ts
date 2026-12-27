import { defineCollection, reference } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

// Blogbeiträge: Markdown-Dateien in src/content/blog
const blog = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/blog' }),
  schema: z.object({
    title: z.string(),
    description: z.string(),
    date: z.coerce.date(),
    // Nur setzen, wenn sich der Inhalt geändert hat (nicht bei Tippfehlern oder neuen Links)
    updated: z.coerce.date().optional(),
    // Stand der rechtlichen/steuerlichen Angaben – wird im Beitrag angezeigt
    checked: z.string(),
    // „Weiterlesen“: passende Beiträge (Dateiname ohne .md); fehlende Plätze füllen die neuesten Beiträge
    related: z.array(reference('blog')).max(3).default([]),
  }),
});

export const collections = { blog };
