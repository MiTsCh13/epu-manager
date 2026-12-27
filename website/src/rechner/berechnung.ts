// Rechner „Wie viel für Steuer und SVS zurücklegen?“ – reine Funktionen, laufen im Browser und beim Build.
//
// Rechenweg für ein volles Kalenderjahr:
//  1. Gewinn vor SVS = Umsatz − Ausgaben
//  2. Vorläufige SVS: Jahr 1–3 von der Mindestbeitragsgrundlage; ab Jahr 4 nehmen wir an, dass der Gewinn der letzten
//     Jahre ähnlich war – dann ist die vorläufige Basis gleich der endgültigen.
//  3. Einkünfte = Gewinn − im Jahr bezahlte SVS − Grundfreibetrag
//  4. Endgültige SVS-Basis = Einkünfte + vorgeschriebene PV- und KV-Beiträge, zwischen Mindest- und Höchstbasis.
//     Selbständigenvorsorge und Unfallversicherung werden nicht nachbemessen.
//  5. Einkommensteuer = Steuer auf alles − Steuer auf das Gehalt allein, ohne Absetzbeträge.
import { WERTE, type Jahreswerte } from './werte.ts';

export type Taetigkeit = 'gewerbe' | 'neu';

export interface Eingabe {
  jahr: number;
  umsatz: number;
  ausgaben: number;
  gruendungsjahr: number;
  taetigkeit: Taetigkeit;
  /** Steuerpflichtiges Jahreseinkommen aus Anstellung (Lohnzettel, Kennzahl 245) */
  gehalt: number;
}

export interface Beitraege {
  pv: number;
  kv: number;
  vorsorge: number;
  uv: number;
  gesamt: number;
}

export interface Ergebnis {
  gewinn: number;
  /** Kalenderjahr der Selbstständigkeit (Gründungsjahr = 1) */
  svsJahr: number;
  versichert: boolean;
  /** Was die SVS im laufenden Jahr vorschreibt */
  laufend: Beitraege;
  /** Was für dieses Jahr endgültig anfällt */
  endgueltig: Beitraege;
  /** > 0 Nachzahlung, < 0 Gutschrift – kommt nach dem Steuerbescheid */
  nachzahlung: number;
  /** KV bleibt beim Mindestbeitrag (Gewerbe, Jahr 1–2) */
  kvFix: boolean;
  hinzurechnung: number;
  basisVorGrenzen: number;
  basis: number;
  grundfreibetrag: number;
  einkuenfte: number;
  einkommensteuer: number;
  /** SVS (das Höhere aus laufend und endgültig) + Einkommensteuer */
  ruecklage: number;
  ruecklageMonat: number;
  /** Rücklage im Verhältnis zum Umsatz (0–1) */
  anteilUmsatz: number;
  bleibt: number;
  hinweise: {
    /** Gewerbe, sehr klein: Ausnahme von PV und KV auf Antrag möglich */
    ausnahmeMoeglich: boolean;
    /** Mit dem Gehalt zusammen über der Höchstbasis: SVS tatsächlich niedriger */
    hoechstbasisMitGehalt: boolean;
  };
}

const cent = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;
const begrenzen = (n: number, min: number, max: number): number => Math.min(Math.max(n, min), max);

export function einkommensteuer(einkommen: number, tarif: Jahreswerte['steuer']['tarif']): number {
  let steuer = 0;
  let von = 0;
  for (const { bis, satz } of tarif) {
    if (einkommen <= von) break;
    steuer += (Math.min(einkommen, bis) - von) * satz;
    von = bis;
  }
  return cent(steuer);
}

// Für die Höchstbasis zählt das Bruttogehalt mit 13. und 14. Gehalt. Umkehrung der Faustformel „Monatsbrutto × 12 × 0,8“.
const BRUTTO_JE_GEHALT = 14 / (12 * 0.8);

const NICHTS: Beitraege = { pv: 0, kv: 0, vorsorge: 0, uv: 0, gesamt: 0 };

export function berechne(e: Eingabe): Ergebnis {
  const werte = WERTE[e.jahr];
  if (!werte) throw new Error(`Keine Werte für ${e.jahr}`);
  const { svs, steuer } = werte;
  const minBasis = cent(svs.mindestbasisMonat * 12);
  const maxBasis = cent(svs.hoechstbasisMonat * 12);
  const gehalt = Math.max(e.gehalt, 0);
  const gewinn = cent(e.umsatz - e.ausgaben);
  const svsJahr = Math.max(1, e.jahr - e.gruendungsjahr + 1);

  const freibetrag = (g: number) => Math.min(Math.max(g, 0), steuer.grundfreibetrag.bisGewinn) * steuer.grundfreibetrag.satz;
  const einkuenfteNach = (bezahlteSvs: number) => gewinn - bezahlteSvs - freibetrag(gewinn - bezahlteSvs);
  const beitraege = (basisPv: number, basisKv: number, basisVorsorge: number): Beitraege => {
    const pv = cent(basisPv * svs.pensionsversicherung);
    const kv = cent(basisKv * svs.krankenversicherung);
    const vorsorge = cent(basisVorsorge * svs.selbstaendigenvorsorge);
    const uv = cent(svs.unfallversicherungMonat * 12);
    return { pv, kv, vorsorge, uv, gesamt: cent(pv + kv + vorsorge + uv) };
  };

  // Neue Selbstständige: Pflichtversicherung erst, wenn die Einkünfte über der Grenze liegen
  const versichert = e.taetigkeit === 'gewerbe' || einkuenfteNach(0) > svs.versicherungsgrenze;
  // Neben einer Anstellung (ASVG) darf die Mindestbasis unterschritten werden, soweit das Gehalt sie schon abdeckt
  const untergrenze = Math.max(0, minBasis - gehalt);
  const kvFix = versichert && e.taetigkeit === 'gewerbe' && svsJahr <= 2;

  let laufend = NICHTS;
  let endgueltig = NICHTS;
  let basisVorGrenzen = 0;
  let basis = 0;

  if (versichert && svsJahr <= 3) {
    laufend = beitraege(minBasis, minBasis, minBasis);
    basisVorGrenzen = cent(einkuenfteNach(laufend.gesamt) + laufend.pv + laufend.kv);
    basis = cent(begrenzen(basisVorGrenzen, untergrenze, maxBasis));
    endgueltig = beitraege(basis, kvFix ? minBasis : basis, minBasis);
  } else if (versichert) {
    // Vorläufige = endgültige Basis: Fixpunkt suchen (jeder Schritt verkleinert den Fehler auf höchstens 1/4)
    basis = begrenzen(gewinn, untergrenze, maxBasis);
    for (let i = 0; i < 40; i++) {
      const b = beitraege(basis, basis, basis);
      basisVorGrenzen = cent(einkuenfteNach(b.gesamt) + b.pv + b.kv);
      basis = begrenzen(basisVorGrenzen, untergrenze, maxBasis);
    }
    laufend = beitraege(basis, basis, basis);
    endgueltig = laufend;
  }

  const gewinnNachSvs = gewinn - laufend.gesamt;
  const einkuenfte = cent(einkuenfteNach(laufend.gesamt));
  const selbststaendig = Math.max(einkuenfte, 0);
  const steuerbetrag = cent(einkommensteuer(gehalt + selbststaendig, steuer.tarif) - einkommensteuer(gehalt, steuer.tarif));
  // Eine Gutschrift kommt erst später – bis dahin muss die laufende Vorschreibung bezahlt werden
  const ruecklage = cent(Math.max(laufend.gesamt, endgueltig.gesamt) + steuerbetrag);

  return {
    gewinn,
    svsJahr,
    versichert,
    laufend,
    endgueltig,
    nachzahlung: cent(endgueltig.gesamt - laufend.gesamt),
    kvFix,
    hinzurechnung: cent(laufend.pv + laufend.kv),
    basisVorGrenzen,
    basis,
    grundfreibetrag: cent(freibetrag(gewinnNachSvs)),
    einkuenfte,
    einkommensteuer: steuerbetrag,
    ruecklage,
    ruecklageMonat: cent(ruecklage / 12),
    anteilUmsatz: e.umsatz > 0 ? ruecklage / e.umsatz : 0,
    bleibt: cent(gewinn - endgueltig.gesamt - steuerbetrag),
    hinweise: {
      ausnahmeMoeglich: e.taetigkeit === 'gewerbe' && einkuenfteNach(0) <= svs.versicherungsgrenze && e.umsatz <= svs.ausnahmeUmsatzgrenze,
      hoechstbasisMitGehalt: versichert && basis + gehalt * BRUTTO_JE_GEHALT > maxBasis,
    },
  };
}

/** „1.234,50“, „1234,5“, „40.000,-“, „€ 95“ → Zahl; leer → 0; negativ, mehr als zwei Nachkommastellen oder kein Betrag → NaN */
export function liesBetrag(eingabe: string): number {
  let s = eingabe.replace(/€|EUR|\s/gi, '').replace(/,[-–]+$/, '');
  if (s === '') return 0;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  return /^\d+(\.\d{1,2})?$/.test(s) ? Number(s) : NaN;
}
