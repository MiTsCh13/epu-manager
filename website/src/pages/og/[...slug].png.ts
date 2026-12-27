// /og/standard.png, /og/logo.png, /og/rechner.png, Landingpages (/og/fuer-djs.png …) und /og/blog/<slug>.png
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
    {
      params: { slug: 'rechner' },
      props: { eyebrow: 'Rechner für Selbstständige in Österreich', title: 'Wie viel für Steuer und SVS zurücklegen?' },
    },
    {
      params: { slug: 'fuer-djs' },
      props: { eyebrow: 'Klaro für DJs', title: 'Buchhaltung für DJs in Österreich' },
    },
    {
      params: { slug: 'fuer-fotografen' },
      props: { eyebrow: 'Klaro für Fotograf:innen', title: 'Buchhaltung für Fotografen in Österreich' },
    },
    {
      params: { slug: 'fuer-trainer' },
      props: { eyebrow: 'Klaro für Trainer:innen', title: 'Buchhaltung für Trainer in Österreich' },
    },
    {
      params: { slug: 'funktionen' },
      props: { eyebrow: 'Funktionen', title: 'Was Klaro kann und was nicht' },
    },
    {
      params: { slug: 'vergleich-freefinance' },
      props: { eyebrow: 'Vergleich', title: 'FreeFinance oder Klaro: Was passt zu dir?' },
    },
    {
      params: { slug: 'vorlage-rechnung' },
      props: { eyebrow: 'Kostenlose Vorlage', title: 'Rechnungsvorlage für Kleinunternehmer in Österreich' },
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
