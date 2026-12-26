// Texte für die Ergebnisfelder – beim Build und im Browser dieselben, damit beides nie auseinanderläuft
import type { Eingabe, Ergebnis } from './berechnung.ts';
import { WERTE } from './werte.ts';

const rund = new Intl.NumberFormat('de-AT', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
const genau = new Intl.NumberFormat('de-AT', { style: 'currency', currency: 'EUR' });
/** € 1.235 */
export const euro = (n: number): string => rund.format(Math.round(n) || 0);
/** € 1.234,56 */
export const euroCent = (n: number): string => genau.format(n || 0);
export const prozent = (anteil: number): string => `${Math.round(anteil * 100)} %`;

/** Was zusätzlich zur laufenden SVS aufs Rücklagenkonto gehört */
export const nochZurueck = (r: Ergebnis): number => r.ruecklage - r.laufend.gesamt;

/** 0.185 → 18,5 % */
const satzText = (n: number): string => `${(n * 100).toLocaleString('de-AT', { maximumFractionDigits: 2 })} %`;

export function anzeige(e: Eingabe, r: Ergebnis) {
  const { svs, steuer } = WERTE[e.jahr]!;
  const { satz, bisGewinn } = steuer.grundfreibetrag;
  const spaeter =
    r.nachzahlung > 0.5
      ? 'Nachzahlung nach deinem Steuerbescheid'
      : r.nachzahlung < -0.5
        ? 'Gutschrift nach deinem Steuerbescheid'
        : 'Nachzahlung nach deinem Steuerbescheid';
  return {
    svs: euro(r.endgueltig.gesamt),
    steuer: euro(r.einkommensteuer),
    monat: euro(r.ruecklageMonat),
    bleibt: euro(r.bleibt),
    anteil: r.anteilUmsatz > 0 && r.anteilUmsatz <= 1 ? `Das sind rund ${prozent(r.anteilUmsatz)} deines Umsatzes.` : '',
    laufendSatz: r.versichert
      ? `Die SVS schreibt dir im laufenden Jahr rund ${euro(r.laufend.gesamt / 4)} pro Quartal vor. Rund ${euro(nochZurueck(r))} im Jahr kommen auf dein Rücklagenkonto: für die Einkommensteuer und eine mögliche SVS-Nachzahlung.`
      : 'Mit diesem Gewinn bist du als Neue:r Selbstständige:r nicht bei der SVS pflichtversichert. Zurücklegen musst du nur für die Einkommensteuer.',
    umsatz: euroCent(e.umsatz),
    ausgaben: `− ${euroCent(e.ausgaben)}`,
    gewinn: euroCent(r.gewinn),
    hinzurechnung: euroCent(r.hinzurechnung),
    basisText: r.versichert
      ? 'Betrag, von dem die SVS rechnet (Beitragsgrundlage, nach Mindest- und Höchstwert)'
      : 'Betrag, von dem die SVS rechnet (keine Pflichtversicherung)',
    basis: euroCent(r.basis),
    pvText: `Pensionsversicherung (${satzText(svs.pensionsversicherung)})`,
    vorsorgeText: `Selbständigenvorsorge (${satzText(svs.selbstaendigenvorsorge)} vom vorläufigen Betrag)`,
    freibetragText: `Grundfreibetrag (${satzText(satz)}, höchstens ${euro(satz * bisGewinn)})`,
    pv: euroCent(r.endgueltig.pv),
    kv: euroCent(r.endgueltig.kv),
    kvText: `Krankenversicherung (${satzText(svs.krankenversicherung)}${r.kvFix ? ', in den ersten zwei Jahren fix vom Mindestwert' : ''})`,
    vorsorge: euroCent(r.endgueltig.vorsorge),
    uv: euroCent(r.endgueltig.uv),
    svsGesamt: euroCent(r.endgueltig.gesamt),
    laufend: euroCent(r.laufend.gesamt),
    nachzahlungText: spaeter,
    nachzahlung: euroCent(Math.abs(r.nachzahlung)),
    svsAbzug: `− ${euroCent(r.laufend.gesamt)}`,
    freibetrag: `− ${euroCent(r.grundfreibetrag)}`,
    einkuenfte: euroCent(r.einkuenfte),
    gehalt: euroCent(e.gehalt),
    steuerGenau: euroCent(r.einkommensteuer),
    ruecklage: euroCent(r.ruecklage),
    bleibtGenau: euroCent(r.bleibt),
  };
}

export const hinweisSichtbar = (r: Ergebnis) => ({
  ausnahme: r.hinweise.ausnahmeMoeglich,
  hoechstbasis: r.hinweise.hoechstbasisMitGehalt,
  verlust: r.gewinn < 0,
  spaeter: r.nachzahlung > 0.5,
  gutschrift: r.nachzahlung < -0.5,
  annahme: r.versichert && r.svsJahr >= 4,
});
