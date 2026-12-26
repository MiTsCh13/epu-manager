// /og/standard.png, /og/logo.png und /og/blog/<slug>.png
import type { APIRoute, GetStaticPaths } from 'astro';
import { getCollection } from 'astro:content';
import { renderLogo, renderOgImage } from '../../lib/ogImage';

export const getStaticPaths = (async () => {
  const posts = await getCollection('blog');
  return [
    { params: { slug: 'logo' }, props: { logo: true } },
    {
      params: { slug: 'standard' },
      props: { eyebrow: 'Buchhaltung für EPU in Österreich', title: 'Wie viel bleibt dir wirklich?' },
    },
    ...posts.map((p) => ({
      params: { slug: `blog/${p.id}` },
      props: { eyebrow: 'Verständlich erklärt', title: p.data.title },
    })),
  ];
}) satisfies GetStaticPaths;

export const GET: APIRoute = async ({ props }) => {
  const png = props.logo ? await renderLogo() : await renderOgImage({ eyebrow: props.eyebrow, title: props.title });
  return new Response(png, { headers: { 'Content-Type': 'image/png' } });
};
