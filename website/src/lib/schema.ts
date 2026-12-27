// Bausteine für JSON-LD. Nur belegbare Angaben – keine Bewertungen oder Nutzerzahlen.
import { AUTHOR_PATH, OPERATOR, SITE_NAME, SITE_URL } from '../consts';

export const abs = (path: string): string => new URL(path, SITE_URL).href;

export const ORG_ID = abs('/#organisation');
export const AUTHOR_ID = abs(`${AUTHOR_PATH}#michael`);

export const person = { '@type': 'Person', '@id': AUTHOR_ID, name: OPERATOR.name, url: abs(AUTHOR_PATH) };

export const organization = {
  '@type': 'Organization',
  '@id': ORG_ID,
  name: SITE_NAME,
  url: abs('/'),
  logo: { '@type': 'ImageObject', url: abs('/og/logo.png'), width: 512, height: 512 },
  email: OPERATOR.email,
  founder: person,
};
