// Website-Rechner „Steuer & SVS zurücklegen“ (website/src/rechner)
import { describe, expect, it } from 'vitest';
import { svsValues, taxValues } from '@/constants/yearValues';
import { calculateGrundfreibetrag } from '@/lib/profit';
import { calculateSvsYear } from '@/lib/svs';
import { calculateAdditionalIncomeTax } from '@/lib/tax';
import { berechne, einkommensteuer, liesBetrag, type Eingabe } from '../../website/src/rechner/berechnung';
import { WERTE, freigegebeneJahre } from '../../website/src/rechner/werte';

const fall = (e: Partial<Eingabe>) =>
  berechne({ jahr: 2026, umsatz: 0, ausgaben: 0, gruendungsjahr: 2015, taetigkeit: 'gewerbe', gehalt: 0, ...e });

describe('Vergleich mit dem SVS-Beitragsrechner (svs.at, Beitragsjahr 2026, abgefragt am 26.12.2026)', () => {
  // Eingegeben: einkuenfte (Verlust als 0) und hinzurechnung aus unserem Ergebnis, 12 Monate. Ergebnis: Monatsbeiträge.
  it.each([
    { name: 'A Neu, 2. Jahr', umsatz: 30000, ausgaben: 4000, gruendungsjahr: 2025, taetigkeit: 'neu', einkuenfte: 20459.74, hinzu: 1673.14, pv: 341.22, kv: 125.42 },
    { name: 'B Gewerbe, 1. Jahr (KV fix)', umsatz: 30000, ausgaben: 4000, gruendungsjahr: 2026, taetigkeit: 'gewerbe', einkuenfte: 20459.74, hinzu: 1673.14, pv: 341.22, kv: 37.47 },
    { name: 'C Gewerbe, 3. Jahr', umsatz: 50000, ausgaben: 10000, gruendungsjahr: 2024, taetigkeit: 'gewerbe', einkuenfte: 33120.28, hinzu: 1673.14, pv: 536.4, kv: 197.17 },
    { name: 'D Gewerbe, länger selbstständig', umsatz: 60000, ausgaben: 12000, gruendungsjahr: 2018, taetigkeit: 'gewerbe', einkuenfte: 31559.4, hinzu: 10688.8, pv: 651.33, kv: 239.4 },
    { name: 'E Neu, länger selbstständig', umsatz: 85000, ausgaben: 15000, gruendungsjahr: 2015, taetigkeit: 'neu', einkuenfte: 47745.76, hinzu: 16170.91, pv: 985.38, kv: 362.19 },
    { name: 'F Höchstbeitragsgrundlage', umsatz: 170000, ausgaben: 20000, gruendungsjahr: 2015, taetigkeit: 'gewerbe', einkuenfte: 118864.13, hinzu: 24546.06, pv: 1495.73, kv: 549.79 },
    { name: 'G Mindestbeitragsgrundlage', umsatz: 9000, ausgaben: 3000, gruendungsjahr: 2015, taetigkeit: 'gewerbe', einkuenfte: 3459.74, hinzu: 1673.14, pv: 101.95, kv: 37.48 },
    { name: 'H Verlust', umsatz: 5000, ausgaben: 8000, gruendungsjahr: 2026, taetigkeit: 'gewerbe', einkuenfte: -4929.72, hinzu: 1673.14, pv: 101.95, kv: 37.47 },
  ] as const)('$name', ({ umsatz, ausgaben, gruendungsjahr, taetigkeit, einkuenfte, hinzu, pv, kv }) => {
    const r = fall({ umsatz, ausgaben, gruendungsjahr, taetigkeit });
    expect(r.einkuenfte).toBe(einkuenfte);
    expect(r.hinzurechnung).toBe(hinzu);
    // Die SVS rundet pro Monat – Abweichung höchstens 1 Cent
    expect(Math.abs(r.endgueltig.pv / 12 - pv)).toBeLessThan(0.0101);
    expect(Math.abs(r.endgueltig.kv / 12 - kv)).toBeLessThan(0.0101);
  });
});

describe.each(freigegebeneJahre)('Vergleich mit der App (%i)', (jahr) => {
  it('verwendet dieselben Werte', () => {
    const { svs, steuer } = WERTE[jahr]!;
    const app = svsValues(jahr);
    expect(svs.mindestbasisMonat).toBe(app.minBasisMonthly);
    expect(svs.hoechstbasisMonat).toBe(app.maxBasisMonthly);
    expect(svs.versicherungsgrenze).toBe(app.registrationThreshold);
    expect(svs.ausnahmeUmsatzgrenze).toBe(app.exemptionRevenueLimit);
    expect(svs.pensionsversicherung).toBe(app.rates.pension);
    expect(svs.krankenversicherung).toBe(app.rates.health);
    expect(svs.selbstaendigenvorsorge).toBe(app.rates.provision);
    expect(svs.unfallversicherungMonat * 12).toBeCloseTo(app.accidentFixed, 6);
    expect(steuer.tarif.map((t) => [t.bis, t.satz])).toEqual(taxValues(jahr).incomeTaxBrackets.map((t) => [t.upTo, t.rate]));
  });

  it('rechnet SVS und Einkommensteuer gleich', () => {
    for (const taetigkeit of ['gewerbe', 'neu'] as const)
      for (const gruendungsjahr of [jahr, jahr - 1, jahr - 2, 2015])
        for (const umsatz of [12000, 26000, 45000, 90000, 160000]) {
          const r = fall({ jahr, taetigkeit, gruendungsjahr, umsatz });
          const provisionalBasis = r.svsJahr <= 3 ? 6613.2 : r.basis;
          const nachSvs = umsatz - r.laufend.gesamt;
          const app = calculateSvsYear({
            year: jahr,
            einkuenfte: nachSvs - calculateGrundfreibetrag(nachSvs),
            provisionalBasis,
            svsYear: r.svsJahr,
            options: { businessType: taetigkeit === 'gewerbe' ? 'gewerbetreibend' : 'neue_selbstaendige' },
          });
          expect(r.laufend.gesamt).toBeCloseTo(app.provisional.total, 1);
          expect(r.endgueltig.gesamt).toBeCloseTo(app.final.total, 1);
          expect(r.einkommensteuer).toBeCloseTo(calculateAdditionalIncomeTax(r.einkuenfte, 0, jahr), 2);
        }
  });
});

describe('SVS', () => {
  it('Verlust: Gewerbe zahlt trotzdem die Mindestbeiträge (1.929,72 € laut WKO)', () => {
    const r = fall({ umsatz: 5000, ausgaben: 8000 });
    expect(r.endgueltig.gesamt).toBeCloseTo(1929.72, 1);
    expect(r.einkommensteuer).toBe(0);
    expect(r.bleibt).toBeCloseTo(-4929.72, 1);
  });

  it('Verlust: Neue Selbstständige sind nicht versichert', () => {
    const r = fall({ umsatz: 5000, ausgaben: 8000, taetigkeit: 'neu' });
    expect(r.versichert).toBe(false);
    expect(r.ruecklage).toBe(0);
    expect(r.bleibt).toBe(-3000);
  });

  it('Neue Selbstständige: Versicherungsgrenze zählt für die Einkünfte nach Grundfreibetrag', () => {
    const grenze = 6613.2 / 0.85;
    expect(fall({ umsatz: Math.floor(grenze), taetigkeit: 'neu' }).versichert).toBe(false);
    expect(fall({ umsatz: Math.ceil(grenze) + 1, taetigkeit: 'neu' }).versichert).toBe(true);
  });

  it('Höchstbeitragsgrundlage deckelt', () => {
    expect(fall({ umsatz: 150000 }).endgueltig).toEqual(fall({ umsatz: 300000 }).endgueltig);
    expect(fall({ umsatz: 300000 }).basis).toBe(97020);
  });

  it('erste drei Jahre: laufend nur Mindestbeiträge, Rest kommt als Nachzahlung', () => {
    for (const gruendungsjahr of [2026, 2025, 2024]) {
      const r = fall({ umsatz: 50000, gruendungsjahr });
      expect(r.laufend.gesamt).toBeCloseTo(1929.72, 1);
      expect(r.nachzahlung).toBeCloseTo(r.endgueltig.gesamt - r.laufend.gesamt, 2);
      expect(r.nachzahlung).toBeGreaterThan(5000);
    }
    expect(fall({ umsatz: 50000, gruendungsjahr: 2023 }).nachzahlung).toBe(0);
  });

  it('Krankenversicherung: nur Gewerbe in Jahr 1–2 fix', () => {
    const kv = (gruendungsjahr: number, taetigkeit: 'gewerbe' | 'neu') => fall({ umsatz: 40000, gruendungsjahr, taetigkeit }).endgueltig.kv;
    expect(kv(2026, 'gewerbe')).toBeCloseTo(449.7, 1);
    expect(kv(2025, 'gewerbe')).toBeCloseTo(449.7, 1);
    expect(kv(2024, 'gewerbe')).toBeGreaterThan(2000);
    expect(kv(2026, 'neu')).toBeGreaterThan(2000);
  });

  it('Vorsorge und Unfallversicherung werden nicht nachbemessen', () => {
    const r = fall({ umsatz: 60000, gruendungsjahr: 2025 });
    expect(r.endgueltig.vorsorge).toBe(r.laufend.vorsorge);
    expect(r.endgueltig.uv).toBe(155.4);
  });

  it('neben einer Anstellung gilt keine Mindestbeitragsgrundlage', () => {
    const r = fall({ umsatz: 2000, ausgaben: 4000, gehalt: 28000 });
    expect(r.basis).toBe(0);
    expect(r.endgueltig.pv + r.endgueltig.kv).toBe(0);
    // Sehr kleines Gehalt: nur die Differenz bis zur Mindestbasis
    expect(fall({ umsatz: 0, gehalt: 2613.2 }).basis).toBe(4000);
  });
});

describe('Einkommensteuer', () => {
  it.each([
    [2026, 13539, 0],
    [2026, 21992, 1690.6],
    [2026, 36458, 6030.4],
    [2026, 40000, 7447.2], // Rechenbeispiel USP
    [2026, 70365, 19593.2],
    [2026, 104859, 36150.32],
    [2026, 1000000, 483720.82],
    [2026, 1100000, 538720.82],
    [2027, 13846, 0],
    [2027, 40000, 7253.2],
  ])('Tarif %i bei %i €', (jahr, einkommen, steuer) => {
    expect(einkommensteuer(einkommen, WERTE[jahr]!.steuer.tarif)).toBeCloseTo(steuer, 2);
  });

  it('Gehalt: nur die zusätzliche Steuer, zum höheren Satz', () => {
    const ohne = fall({ umsatz: 15000, taetigkeit: 'neu' });
    const mit = fall({ umsatz: 15000, taetigkeit: 'neu', gehalt: 40000 });
    expect(ohne.einkommensteuer).toBe(0);
    expect(mit.einkommensteuer).toBeCloseTo(mit.einkuenfte * 0.4, 1);
  });

  it('Grundfreibetrag höchstens 4.950 €', () => {
    expect(fall({ umsatz: 100000 }).grundfreibetrag).toBe(4950);
  });
});

describe('Ergebnis und Hinweise', () => {
  it('Rücklage, Monat und Rest passen zusammen', () => {
    const r = fall({ umsatz: 60000, ausgaben: 12000 });
    expect(r.ruecklage).toBeCloseTo(r.endgueltig.gesamt + r.einkommensteuer, 2);
    expect(r.ruecklageMonat).toBeCloseTo(r.ruecklage / 12, 2);
    expect(r.bleibt).toBeCloseTo(48000 - r.ruecklage, 2);
  });

  it('kleiner Gewinn neben Anstellung im 1. Jahr: Rücklage deckt die laufende SVS, der Rest ist Gutschrift', () => {
    const r = fall({ umsatz: 8000, ausgaben: 4000, gruendungsjahr: 2026, gehalt: 28000 });
    expect(r.nachzahlung).toBeLessThan(0);
    expect(r.endgueltig.kv).toBe(r.laufend.kv); // KV fix, wie in der App
    expect(r.ruecklage).toBeCloseTo(r.laufend.gesamt + r.einkommensteuer, 2);
    expect(r.bleibt).toBeCloseTo(4000 - r.endgueltig.gesamt - r.einkommensteuer, 2);
  });

  it('Neue Selbstständige: Sprung an der Versicherungsgrenze, weil die SVS dort auf einmal anfällt', () => {
    const unter = fall({ umsatz: 7780, taetigkeit: 'neu' });
    const ueber = fall({ umsatz: 7781, taetigkeit: 'neu' });
    expect(unter.ruecklage).toBe(0);
    expect(ueber.ruecklage).toBeGreaterThan(1900);
  });

  it('Gewerbe: mehr Gewinn heißt immer mehr übrig', () => {
    for (const gruendungsjahr of [2026, 2024, 2015]) {
      let vorher = -Infinity;
      for (let umsatz = 0; umsatz <= 200000; umsatz += 500) {
        const { bleibt } = fall({ umsatz, gruendungsjahr });
        expect(bleibt).toBeGreaterThan(vorher);
        vorher = bleibt;
      }
    }
  });

  it('weist auf Ausnahme und Höchstbeitragsgrundlage hin', () => {
    expect(fall({ umsatz: 6000 }).hinweise.ausnahmeMoeglich).toBe(true);
    expect(fall({ umsatz: 7500 }).hinweise.ausnahmeMoeglich).toBe(true);
    expect(fall({ umsatz: 9000 }).hinweise.ausnahmeMoeglich).toBe(false);
    expect(fall({ umsatz: 55000, gehalt: 48000 }).hinweise.hoechstbasisMitGehalt).toBe(true);
    expect(fall({ umsatz: 6000, taetigkeit: 'neu' }).hinweise.ausnahmeMoeglich).toBe(false);
    expect(fall({ umsatz: 60000, gehalt: 70000 }).hinweise.hoechstbasisMitGehalt).toBe(true);
    expect(fall({ umsatz: 20000, gehalt: 30000 }).hinweise.hoechstbasisMitGehalt).toBe(false);
  });
});

describe('Beispiele im Blogbeitrag „SVS-Nachzahlung“', () => {
  const erstesJahr = (gewinn: number, taetigkeit: Eingabe['taetigkeit']) =>
    fall({ jahr: 2027, umsatz: gewinn, gruendungsjahr: 2027, taetigkeit });

  it('Lena: 40.000 € Gewinn, Neue Selbstständige, 1. Jahr', () => {
    const r = erstesJahr(40000, 'neu');
    const gerundet = (b: typeof r.laufend) => [b.pv, b.kv, b.vorsorge, b.uv, b.gesamt].map(Math.round);
    expect(gerundet(r.laufend)).toEqual([1223, 450, 101, 163, 1937]);
    expect(gerundet(r.endgueltig)).toEqual([6435, 2365, 101, 163, 9065]);
    expect([r.einkuenfte, r.hinzurechnung, r.basis].map(Math.round)).toEqual([33113, 1673, 34786]);
    expect([r.nachzahlung / 4, r.nachzahlung / 12].map((n) => Math.round(n / 10) * 10)).toEqual([1780, 590]);
  });

  it.each([
    [20000, 2630, 1930],
    [40000, 7130, 5210],
    [60000, 12190, 8910],
  ])('Nachzahlung bei %i € Gewinn', (gewinn, neu, gewerbe) => {
    const auf10 = (n: number) => Math.round(n / 10) * 10;
    expect(auf10(erstesJahr(gewinn, 'neu').nachzahlung)).toBe(neu);
    expect(auf10(erstesJahr(gewinn, 'gewerbe').nachzahlung)).toBe(gewerbe);
    // Im dritten Jahr wird auch mit Gewerbeschein die Krankenversicherung nachbemessen
    expect(auf10(fall({ jahr: 2027, umsatz: gewinn, gruendungsjahr: 2025 }).nachzahlung)).toBe(neu);
  });
});

describe('Werte', () => {
  it('2026 und 2027 sind freigegeben (Mindestbeiträge 1.936,80 € laut WKO)', () => {
    expect(freigegebeneJahre).toEqual([2026, 2027]);
    // Die WKO rundet jeden Monatsbeitrag auf Cent und rechnet dann mal 12
    expect(Math.abs(fall({ jahr: 2027, umsatz: 0 }).endgueltig.gesamt - 1936.8)).toBeLessThan(0.13);
  });

  it('jede Quelle ist https und hat ein Abrufdatum', () => {
    for (const w of Object.values(WERTE))
      for (const q of w.quellen) {
        expect(q.url).toMatch(/^https:\/\/(www\.)?(svs|wko|usp\.gv|bmf\.gv|ris\.bka\.gv)\.at\//);
        expect(q.abgerufen).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      }
  });

  it('unbekanntes Jahr wird abgelehnt', () => {
    expect(() => fall({ jahr: 2020 })).toThrow('Keine Werte für 2020');
  });
});

describe('liesBetrag', () => {
  it.each([
    ['', 0],
    ['40.000', 40000],
    ['40000', 40000],
    ['€ 1.234,50', 1234.5],
    ['1234.5', 1234.5],
    ['40.000,-', 40000],
    ['40.000 EUR', 40000],
    ['40,000', NaN],
    ['1,234.50', NaN],
    ['-5', NaN],
    ['abc', NaN],
  ])('„%s“', (text, wert) => {
    expect(liesBetrag(text)).toBe(wert);
  });
});
