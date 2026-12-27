// Adressen und Betreiber – Betreiber wie im Impressum der App (src/constants/legal.ts im Hauptprojekt)
export const SITE_NAME = 'Klaro';
export const SITE_URL = 'https://www.alles-klaro.at';
export const APP_URL = 'https://app.alles-klaro.at';
export const REGISTER_URL = `${APP_URL}/registrieren`;
export const LOGIN_URL = `${APP_URL}/login`;

export const OPERATOR = {
  name: 'Michael Ahrer',
  street: 'Hirschgasse 9',
  city: '4020 Linz',
  country: 'Österreich',
  email: 'hallo@alles-klaro.at',
} as const;

/** Seite über Betreiber und Autor der Blogbeiträge */
export const AUTHOR_PATH = '/ueber';

/** Rechner „Wie viel für Steuer und SVS zurücklegen?“ */
export const RECHNER_PATH = '/rechner/steuer-svs-ruecklage';

/** Größe der Vorschaubilder für soziale Netzwerke */
export const OG_IMAGE = { width: 1200, height: 630 } as const;

export const LEGAL_UPDATED = 'November 2026';
