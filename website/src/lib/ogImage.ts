// Vorschaubilder (og:image) und Logo als PNG – entstehen beim Build, Farben und Schrift wie auf der Website
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Resvg } from '@resvg/resvg-js';
import satori from 'satori';
import { OG_IMAGE } from '../consts';

type Node = { type: string; props: Record<string, unknown> };
const div = (style: Record<string, unknown>, children: string | Node[]): Node => ({
  type: 'div',
  props: { style: { display: 'flex', boxSizing: 'border-box', ...style }, children },
});

// Immer aus dem Ordner website/ gebaut (npm run build)
const font = (file: string) => readFile(join(process.cwd(), 'public/fonts', file));
const fonts = Promise.all([font('inter-400-normal.ttf'), font('inter-700-normal.ttf')]);

async function toPng(node: Node, width: number, height: number): Promise<Uint8Array<ArrayBuffer>> {
  const [regular, bold] = await fonts;
  const svg = await satori(node as unknown as Parameters<typeof satori>[0], {
    width,
    height,
    fonts: [
      { name: 'Inter', data: regular, weight: 400, style: 'normal' },
      { name: 'Inter', data: bold, weight: 700, style: 'normal' },
    ],
  });
  return new Uint8Array(new Resvg(svg).render().asPng());
}

const mark = (size: number): Node =>
  div(
    {
      width: size,
      height: size,
      borderRadius: size * 0.28,
      alignItems: 'center',
      justifyContent: 'center',
      background: '#0f766e',
      color: '#ffffff',
      fontSize: size * 0.56,
      fontWeight: 700,
    },
    'K',
  );

export const renderLogo = () => toPng(mark(512), 512, 512);

export function renderOgImage(params: { eyebrow: string; title: string }) {
  const { eyebrow, title } = params;
  return toPng(
    div(
      {
        width: '100%',
        height: '100%',
        flexDirection: 'column',
        justifyContent: 'space-between',
        padding: '64px 72px',
        background: 'linear-gradient(180deg, #f0fdfa, #ffffff)',
        borderBottom: '16px solid #0f766e',
        fontFamily: 'Inter',
        color: '#0f172a',
      },
      [
        div({ alignItems: 'center', gap: 20, fontSize: 40, fontWeight: 700 }, [mark(64), div({}, 'Klaro')]),
        div({ flexDirection: 'column' }, [
          div({ fontSize: 28, fontWeight: 700, color: '#0f766e', marginBottom: 20 }, eyebrow),
          div(
            { fontSize: title.length > 60 ? 60 : 72, fontWeight: 700, lineHeight: 1.15, letterSpacing: '-0.02em' },
            title,
          ),
        ]),
        div({ fontSize: 28, color: '#64748b' }, 'www.alles-klaro.at'),
      ],
    ),
    OG_IMAGE.width,
    OG_IMAGE.height,
  );
}
