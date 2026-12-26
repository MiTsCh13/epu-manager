import { describe, expect, it } from 'vitest';
import { countsUnder, findCategoryById, isCategoryOffered } from '@/constants/expenseCategories';
import { glossaryText } from '@/constants/glossary';
import { hasValuesFor, LATEST_VALUES_YEAR, svsValues, taxValues } from '@/constants/yearValues';
import { categoryContextFor, expenseTotals } from '@/lib/expenses';
import { buildReviewRows, catTarget, type SourceRow } from '@/lib/importMapping';
import { projectExpenseTotals } from '@/lib/recurring';
import { yearOfDate } from '@/lib/taxYears';
import { calculateArbeitsplatzpauschale, calculateGrundfreibetrag, kilometergeldRate } from '@/lib/profit';
import {
  basisFromQuarterlyPrescription,
  calculateQuarterlyPrescription,
  calculateReserveRecommendation,
  calculateSVSContributions,
  calculateSvsYear,
  getNachzahlungsWarning,
  getSVSAlerts,
  getVorlaeufigeBeitragsgrundlage,
} from '@/lib/svs';
import { buildSvsTracker, type TrackerInput } from '@/lib/svsTracker';
import { calculateAdditionalIncomeTax, calculateIncomeTax, getKleinunternehmerStatus } from '@/lib/tax';

describe('Werte je Kalenderjahr', () => {
  it('2026 und 2027 haben eigene Werte', () => {
    expect(svsValues(2026)).toMatchObject({ year: 2026, minBasisMonthly: 551.1, maxBasisMonthly: 8085, accidentFixed: 155.4 });
    expect(svsValues(2027)).toMatchObject({ year: 2027, minBasisMonthly: 551.1, maxBasisMonthly: 8645, accidentFixed: 162.6 });
    expect(svsValues(2027).accidentFixed / 12).toBeCloseTo(13.55, 2); // BGBl. II Nr. 386/2026
  });

  it.each([2026, 2027])('%i ist in sich stimmig', (year) => {
    const s = svsValues(year);
    expect(s.rates.health + s.rates.pension + s.rates.provision).toBeCloseTo(s.reserveRate, 6);
    expect(s.reserveFixed).toBe(s.accidentFixed);
    expect(s.minBasisMonthly * 12).toBeCloseTo(s.registrationThreshold, 2);
    expect(s.incomeTaxThreshold).toBe(taxValues(year).incomeTaxBrackets[0]!.upTo);
    expect(taxValues(year).year).toBe(year);
  });

  it('frühere Jahre rechnen wie bisher mit 2026, spätere mit den letzten bekannten Werten', () => {
    expect(svsValues(2024)).toBe(svsValues(2026));
    expect(taxValues(2025)).toBe(taxValues(2026));
    expect(svsValues(LATEST_VALUES_YEAR + 3)).toBe(svsValues(LATEST_VALUES_YEAR));
    expect(hasValuesFor(LATEST_VALUES_YEAR)).toBe(true);
    expect(hasValuesFor(LATEST_VALUES_YEAR + 1)).toBe(false);
  });
});

describe('Einkommensteuer 2027', () => {
  it.each([
    [13846, 0],
    [13847, 0.2],
    [22491, 1729],
    [37285, 6167.2],
    [40000, 7253.2],
    [71960, 20037.2],
    [107236, 36969.68],
    [1000000, 483351.68],
    [1200000, 593351.68],
  ])('%f € → %f €', (income, tax) => expect(calculateIncomeTax(income, 2027)).toBe(tax));

  it('40.000 €: 194 € weniger als 2026 (Beispiel der WKO)', () => {
    expect(calculateIncomeTax(40000, 2026) - calculateIncomeTax(40000, 2027)).toBeCloseTo(194, 2);
  });

  it('mit Gehalt', () => {
    // Steuer(26.000) − Steuer(18.000) = 2.781,70 − 830,80
    expect(calculateAdditionalIncomeTax(8000, 18000, 2027)).toBe(1950.9);
  });
});

describe('SVS 2027', () => {
  it.each([
    [0, 1936.92],
    [20000, 5528.6],
    [40000, 10894.6],
    [97020, 26193.07], // 2026 schon gedeckelt, 2027 noch nicht
    [103740, 27996.04],
    [250000, 27996.04],
  ])('Gewinn %f € → %f €', (profit, total) => expect(calculateSVSContributions(profit, { year: 2027 }).total).toBe(total));

  it('Ausnahme: nur Unfallversicherung', () => {
    expect(calculateSVSContributions(4000, { year: 2027, exempt: true }).total).toBe(162.6);
  });

  it('Quartalsvorschreibung und Rückrechnung', () => {
    expect(calculateQuarterlyPrescription('year3', undefined, { year: 2027 })).toBe(484.23);
    expect(basisFromQuarterlyPrescription(484.23, 2027)).toBe(6613.2);
    expect(basisFromQuarterlyPrescription(100000, 2027)).toBe(103740);
    expect(getVorlaeufigeBeitragsgrundlage('year4plus', 200000, 2027)).toBe(103740);
  });

  it('Höchstbeitragsgrundlage und Unfallversicherung im Jahresvergleich', () => {
    const r = calculateSvsYear({ year: 2027, einkuenfte: 200000, provisionalBasis: 50000, svsYear: 6 });
    expect(r.basis).toBe(103740);
    expect(r.final.uv).toBe(162.6);
    // (103.740 − 97.020) × 25,3 %
    const w = (year: number) => getNachzahlungsWarning({ year, phase: 'year4plus', projectedProfit: 200000, provisionalBasis: 50000 }).estimatedNachzahlung;
    expect(w(2027) - w(2026)).toBeCloseTo(1700.16, 2);
  });

  it('Rücklage 40.000 €', () => {
    // 40.000 − 10.894,60 = 29.105,40; GFB 4.365,81 → 24.739,59 zu versteuern
    expect(calculateReserveRecommendation(40000, { year: 2027 })).toMatchObject({ svsAmount: 10894.6, incomeTaxAmount: 2403.58 });
  });
});

describe('2027 unverändert', () => {
  it('Kleinunternehmergrenze, Grundfreibetrag, Kilometergeld', () => {
    expect([45001, 55001, 60501].map((r) => getKleinunternehmerStatus(r, 2027))).toEqual(['approaching', 'tolerance', 'exceeded']);
    expect(calculateGrundfreibetrag(50000)).toBe(4950);
    expect(kilometergeldRate('car', '2027-03-01')).toBe(0.5);
    expect(kilometergeldRate('bike', '2027-03-01')).toBe(0.25);
  });
});

describe('Arbeitsplatzpauschale und Büromöbel', () => {
  const profile = {
    business_type: 'neue_selbstaendige',
    profit_method: 'euer',
    pausch_type: null,
    home_office: true,
    other_income_kind: 'none',
    other_income_amount: null,
  };
  const salary = { other_income_kind: 'employment', other_income_amount: 18000 };
  const furniture = findCategoryById('bueromoebel')!;
  const offered = (p: Partial<typeof profile> | typeof salary, year: number) =>
    isCategoryOffered(furniture, categoryContextFor({ ...profile, ...p } as Parameters<typeof categoryContextFor>[0], year));

  it('Pauschale: 2026 letztmals, ab 2027 keine', () => {
    const params = { homeOffice: true, otherIncomeKind: 'none' as const, otherIncomeAmount: null };
    expect(calculateArbeitsplatzpauschale({ ...params, year: 2026 }).amount).toBe(1200);
    for (const year of [2027, 2028]) {
      expect(calculateArbeitsplatzpauschale({ ...params, year })).toEqual({ amount: 0, size: null, kz: null, months: 0 });
    }
  });

  it('Büromöbel: 2026 nur mit kleiner Pauschale, 2027 bei jedem Arbeitsplatz zu Hause', () => {
    expect(offered({}, 2026)).toBe(false);
    expect(offered(salary, 2026)).toBe(true);
    expect(offered({}, 2027)).toBe(true);
    expect(offered(salary, 2027)).toBe(true);
    expect(offered({ home_office: false }, 2027)).toBe(false);
  });

  const desk = (amount: number) => ({ category_label: furniture.label, amount, deductible_amount: amount, is_bewirtung: false, reimbursed: false });
  const other = { ...desk(1000), category_label: 'Büro & Software' };

  it('Büromöbel ab 2027: zusammen höchstens 300 € im Jahr, 2026 unverändert', () => {
    expect(expenseTotals([other, desk(250), desk(250)], 2027)).toMatchObject({ deductible: 1300, officeFurniture: { counted: 300, excess: 200 } });
    expect(expenseTotals([other, desk(200)], 2027)).toMatchObject({ deductible: 1200, officeFurniture: { counted: 200, excess: 0 } });
    expect(expenseTotals([other, desk(250), desk(250)], 2026).deductible).toBe(1500);
    expect(expenseTotals([other], 2027).officeFurniture).toBeUndefined();
  });

  it('Hochrechnung: Büromöbel werden nicht vervielfacht', () => {
    const total = expenseTotals([other, desk(800)], 2027);
    expect(projectExpenseTotals(total, null, 6).deductible).toBe(6300);
    // 200 € gekauft, eine Serie bringt noch 250 € → zusammen 300 €
    const recurring = { booked: expenseTotals([], 2027), upcoming: expenseTotals([desk(250)], 2027), upcomingCount: 1, upcomingAmount: 250 };
    expect(projectExpenseTotals(expenseTotals([other, desk(200)], 2027), recurring, 2).deductible).toBe(2300);
  });

  it('Import mit Zeilen aus 2026 und 2027: Büromöbel je nach Jahr der Zeile', () => {
    const row = (iso: string): SourceRow => ({
      line: 1, date: { iso, yearMissing: false }, dateText: iso, description: 'Drehstuhl', amount: 200, direction: 'out', category: 'Möbel', vatRate: null, reference: '', problem: null,
    });
    const ctx = (date: string | null) => categoryContextFor(profile as Parameters<typeof categoryContextFor>[0], yearOfDate(date));
    const [old, now] = buildReviewRows([row('2026-12-15'), row('2027-01-10')], { Möbel: catTarget('bueromoebel') }, ctx, { isKU: true, defaultVat: 0 });
    expect(old!.target).toBe(catTarget('sonstiges'));
    expect(old!.note).toContain('nicht absetzbar');
    expect(now).toMatchObject({ target: catTarget('bueromoebel'), note: null });
  });

  it('Büromöbel zählen nicht neben einer Pauschalierung', () => {
    expect(countsUnder(furniture, 'pauschal', 'ku')).toBe(false);
    expect(countsUnder(furniture, 'pauschal', 'basis_15')).toBe(false);
  });
});

describe('Jahreswechsel in „Gewinn & Rücklagen“', () => {
  const figures = { revenueNet: 40000, revenueGross: 40000, deductibleExpenses: 5000, pauschalExtras: { ku: 0, basis: 0 }, reimbursedTravel: 0, depreciation: 0, svsPaid: 1929.72 };
  const input: TrackerInput = {
    today: new Date(2026, 11, 31, 23, 59),
    registrationDate: new Date(2025, 2, 1),
    businessType: 'gewerbetreibend',
    exempt: false,
    isKleinunternehmer: true,
    profitMethod: 'euer',
    pauschType: null,
    industryType: null,
    quarterlyPrescription: null,
    revenueEstimate: 40000,
    current: figures,
    previous: figures,
  };

  it('31.12.2026: Werte 2026', () => {
    const m = buildSvsTracker(input);
    expect(m.year).toBe(2026);
    expect(m.svs.final.uv).toBe(155.4);
    expect(m.svs.maxBasis).toBe(97020);
    expect(m.svs.quarterlyAmount).toBe(482.43);
    expect(m.full.incomeTax).toBe(calculateIncomeTax(m.full.einkuenfte, 2026));
  });

  it('Dezember 2026: die nächste Vorschreibung im Februar 2027 rechnet schon mit 2027', () => {
    const m = buildSvsTracker(input);
    expect(m.svs.nextDue).toEqual(new Date(2027, 1, 28));
    expect(m.svs.nextDueAmount).toBe(484.23);
    expect(buildSvsTracker({ ...input, exempt: true, revenueEstimate: 5000, current: { ...figures, revenueNet: 5000, revenueGross: 5000 } }).svs.nextDueAmount).toBe(40.65);
    expect(buildSvsTracker({ ...input, quarterlyPrescription: 1400 }).svs.nextDueAmount).toBe(1400);
    // Vor dem 30.11. liegt sie noch im laufenden Jahr
    expect(buildSvsTracker({ ...input, today: new Date(2026, 10, 1) }).svs.nextDueAmount).toBe(482.43);
  });

  it('1.1.2027: laufendes Jahr mit 2027, offenes Vorjahr weiter mit 2026', () => {
    const m = buildSvsTracker({ ...input, today: new Date(2027, 0, 1), current: { ...figures, revenueNet: 0, revenueGross: 0, deductibleExpenses: 0, svsPaid: 0 } });
    expect(m.year).toBe(2027);
    expect(m.svs.final.uv).toBe(162.6);
    expect(m.svs.maxBasis).toBe(103740);
    expect(m.svs.quarterlyAmount).toBe(484.23);
    expect(m.full.incomeTax).toBe(calculateIncomeTax(m.full.einkuenfte, 2027));
    expect(m.previous!.year).toBe(2026);
    expect(m.previous!.svs!.final.uv).toBe(155.4);
    expect(m.previous!.svs!.maxBasis).toBe(97020);
    expect(m.previous!.incomeTax).toBe(calculateIncomeTax(m.previous!.column.einkuenfte, 2026));
    expect(m.previous!.incomeTax).not.toBe(calculateIncomeTax(m.previous!.column.einkuenfte, 2027));
  });

  it('Jahr ohne eigene Werte: sichtbarer Hinweis', () => {
    const ids = (today: Date) =>
      getSVSAlerts({ annualRevenue: 0, isKleinunternehmer: true, phase: 'year1_2', quarterlyAmount: 484.23, today }).map((a) => a.id);
    expect(ids(new Date(2027, 11, 31))).not.toContain('values-outdated');
    expect(ids(new Date(LATEST_VALUES_YEAR + 1, 0, 1))).toContain('values-outdated');
  });
});

describe('Glossar je Jahr', () => {
  it('Höchstbasis', () => {
    expect(glossaryText('berechnungsbasis', 2026)).toContain('97.020');
    expect(glossaryText('berechnungsbasis', 2027)).toContain('103.740');
  });
  it('Arbeitsplatzpauschale', () => {
    expect(glossaryText('arbeitsplatzpauschale', 2026)).toMatch(/1\.200.*13\.539.*300/);
    expect(glossaryText('arbeitsplatzpauschale', 2027)).toContain('abgeschafft');
    expect(glossaryText('gesamtAbsetzbar', 2026)).toContain('Arbeitsplatzpauschale');
    expect(glossaryText('gesamtAbsetzbar', 2027)).not.toContain('Arbeitsplatzpauschale');
  });
  it('Texte ohne Jahreswerte bleiben gleich', () => {
    expect(glossaryText('svs', 2026)).toBe(glossaryText('svs', 2027));
  });
});
