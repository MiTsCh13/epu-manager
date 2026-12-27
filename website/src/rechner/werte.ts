// Zentrale Werte für den Rechner „Steuer & SVS zurücklegen“ – ein Eintrag pro Kalenderjahr.
// Neues Jahr: Eintrag ergänzen, jeden Wert mit offizieller Quelle belegen, Testfälle freigeben, dann `freigegeben: true`.
// Die App hat eigene Werte (src/constants/svs20XX.ts, tax20XX.ts); tests/unit/rechner.test.ts vergleicht beide für jedes freigegebene Jahr.

export interface Quelle {
  titel: string;
  url: string;
  /** Welche Werte damit belegt sind */
  belegt: string;
  /** Tag des Abrufs (JJJJ-MM-TT) */
  abgerufen: string;
}

export interface Jahreswerte {
  jahr: number;
  /** false: im Rechner nicht auswählbar */
  freigegeben: boolean;
  svs: {
    /** Mindest- und Höchstbeitragsgrundlage pro Monat (KV und PV) */
    mindestbasisMonat: number;
    hoechstbasisMonat: number;
    /** Neue Selbstständige: Pflichtversicherung, wenn die Einkünfte im Jahr darüber liegen */
    versicherungsgrenze: number;
    /** Umsatzgrenze für die Ausnahme auf Antrag (Kleinunternehmerregelung GSVG) */
    ausnahmeUmsatzgrenze: number;
    pensionsversicherung: number;
    krankenversicherung: number;
    selbstaendigenvorsorge: number;
    /** Unfallversicherung: fixer Betrag pro Monat */
    unfallversicherungMonat: number;
  };
  steuer: {
    /** Tarifstufen: Obergrenze und Steuersatz */
    tarif: readonly { bis: number; satz: number }[];
    grundfreibetrag: { satz: number; bisGewinn: number };
  };
  quellen: readonly Quelle[];
}

const USP_GFB =
  'https://www.usp.gv.at/themen/steuern-finanzen/steuerliche-gewinnermittlung/weitere-informationen-zur-steuerlichen-gewinnermittlung/betriebseinnahmen-und-ausgaben/gewinnfreibetrag.html';

export const WERTE: Readonly<Record<number, Jahreswerte>> = {
  2026: {
    jahr: 2026,
    freigegeben: true,
    svs: {
      mindestbasisMonat: 551.1,
      hoechstbasisMonat: 8085,
      versicherungsgrenze: 6613.2,
      ausnahmeUmsatzgrenze: 55000,
      pensionsversicherung: 0.185,
      krankenversicherung: 0.068,
      selbstaendigenvorsorge: 0.0153,
      unfallversicherungMonat: 12.95, // WKO; die SVS nennt gerundet 12,96
    },
    steuer: {
      tarif: [
        { bis: 13539, satz: 0 },
        { bis: 21992, satz: 0.2 },
        { bis: 36458, satz: 0.3 },
        { bis: 70365, satz: 0.4 },
        { bis: 104859, satz: 0.48 },
        { bis: 1000000, satz: 0.5 },
        { bis: Infinity, satz: 0.55 },
      ],
      grundfreibetrag: { satz: 0.15, bisGewinn: 33000 },
    },
    quellen: [
      {
        titel: 'WKO – Beitragswesen Selbständige 2026',
        url: 'https://www.wko.at/entlohnung/beitragswesen-selbstaendige-2026',
        belegt: 'Beitragssätze, Mindest- und Höchstbeitragsgrundlage, Unfallversicherung, Versicherungsgrenze',
        abgerufen: '2026-12-26',
      },
      {
        titel: 'SVS – Aktuelle Werte',
        url: 'https://www.svs.at/cdscontent/?contentid=10007.816718&portal=svsportal',
        belegt: 'Versicherungsgrenze, Einkommens- und Umsatzgrenze für die Ausnahme auf Antrag',
        abgerufen: '2026-12-26',
      },
      {
        titel: 'USP – Tarifstufen der Einkommensteuer',
        url: 'https://www.usp.gv.at/themen/steuern-finanzen/einkommensteuer-ueberblick/weitere-informationen-est/tarifstufen.html',
        belegt: 'Tarifstufen und Steuersätze',
        abgerufen: '2026-12-25',
      },
      { titel: 'USP – Gewinnfreibetrag', url: USP_GFB, belegt: 'Grundfreibetrag', abgerufen: '2026-12-26' },
    ],
  },
  2027: {
    jahr: 2027,
    freigegeben: true,
    svs: {
      mindestbasisMonat: 551.1,
      hoechstbasisMonat: 8645,
      versicherungsgrenze: 6613.2,
      ausnahmeUmsatzgrenze: 55000,
      pensionsversicherung: 0.185,
      krankenversicherung: 0.068,
      selbstaendigenvorsorge: 0.0153,
      unfallversicherungMonat: 13.55, // § 74 Abs. 1 Z 1 ASVG
    },
    steuer: {
      tarif: [
        { bis: 13846, satz: 0 },
        { bis: 22491, satz: 0.2 },
        { bis: 37285, satz: 0.3 },
        { bis: 71960, satz: 0.4 },
        { bis: 107236, satz: 0.48 },
        { bis: 1000000, satz: 0.5 },
        { bis: Infinity, satz: 0.55 },
      ],
      grundfreibetrag: { satz: 0.15, bisGewinn: 33000 },
    },
    quellen: [
      {
        titel: 'RIS – Kundmachung der Sozialversicherungswerte 2027 (BGBl. II Nr. 386/2026)',
        url: 'https://ris.bka.gv.at/Dokumente/BgblAuth/BGBLA_2026_II_386/BGBLA_2026_II_386.html',
        belegt: 'Höchstbeitragsgrundlage, Unfallversicherung',
        abgerufen: '2026-12-27',
      },
      {
        titel: 'WKO – Neuerungen für EPU 2027',
        url: 'https://www.wko.at/epu/neuerungen',
        belegt: 'Beitragssätze, Mindestbeiträge, Tarifstufen, Grundfreibetrag, Grenzen für die Ausnahme',
        abgerufen: '2026-12-27',
      },
      {
        titel: 'SVS – Neuerungen zum 1. Jänner 2027',
        url: 'https://www.svs.at/cdscontent/?contentid=10007.914499&portal=svsportal',
        belegt: 'Höchstbeitragsgrundlage, Geringfügigkeitsgrenze (daraus folgen Mindestbeitragsgrundlage und Versicherungsgrenze)',
        abgerufen: '2026-12-25',
      },
      {
        titel: 'RIS – Inflationsanpassungsverordnung 2027 (BGBl. II Nr. 260/2026)',
        url: 'https://ris.bka.gv.at/Dokumente/BgblAuth/BGBLA_2026_II_260/BGBLA_2026_II_260.html',
        belegt: 'Tarifstufen 2027',
        abgerufen: '2026-12-27',
      },
      {
        titel: 'RIS – Einkommensteuergesetz, § 33 (Tarif)',
        url: 'https://ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=10004570&Paragraf=33',
        belegt: 'Tarifstufen 2027',
        abgerufen: '2026-12-26',
      },
    ],
  },
};

/** Regeln, die in jedem Jahr gleich gelten (kein Jahreswert) */
export const REGEL_QUELLEN: readonly Quelle[] = [
  {
    titel: 'SVS – Vorläufige Berechnung in den ersten drei Jahren',
    url: 'https://www.svs.at/cdscontent/?contentid=10007.816638&portal=svsportal',
    belegt: 'Mindestbeitragsgrundlage als vorläufige Basis',
    abgerufen: '2026-12-26',
  },
  {
    titel: 'SVS – Endgültige Berechnung und Nachbemessung',
    url: 'https://www.svs.at/cdscontent/?contentid=10007.816635&portal=svsportal',
    belegt: 'Hinzurechnung der Beiträge, Nachbemessung, fixe Krankenversicherung für Gewerbetreibende in den ersten zwei Jahren',
    abgerufen: '2026-12-26',
  },
  {
    titel: 'SVS – Mehrfachversicherung in der Pensionsversicherung',
    url: 'https://www.svs.at/cdscontent/?contentid=10007.816720&portal=svsportal',
    belegt: 'Anstellung neben der Selbstständigkeit: Mindest- und Höchstbeitragsgrundlage',
    abgerufen: '2026-12-26',
  },
  {
    titel: 'WKO – Neue Selbständige',
    url: 'https://www.wko.at/sozialversicherung/neue-selbstaendige',
    belegt: 'Pflichtversicherung erst über der Versicherungsgrenze',
    abgerufen: '2026-12-26',
  },
];

export const freigegebeneJahre: number[] = Object.values(WERTE)
  .filter((w) => w.freigegeben)
  .map((w) => w.jahr)
  .sort((a, b) => a - b);
