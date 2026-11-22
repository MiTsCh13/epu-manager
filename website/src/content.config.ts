import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

// Blogbeiträge: Markdown-Dateien in src/content/blog
const blog = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/blog' }),
  schema: z.object({
    title: z.string(),
    description: z.string(),
    date: z.coerce.date(),
    // Stand der rechtlichen/steuerlichen Angaben – wird im Beitrag angezeigt
    checked: z.string(),
  }),
});

export const collections = { blog };
