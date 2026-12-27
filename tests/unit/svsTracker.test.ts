import { describe, expect, it } from 'vitest';
import { round2 } from '@/lib/money';
import { buildSvsTracker, insuredMonths, monthsElapsedInYear, svsDueDates, type TrackerInput } from '@/lib/svsTracker';

// „Lena“ aus dem Mockup: Grafikdesignerin, Gewerbe seit März 2025 (2. Jahr), Kleinunternehmerin, EÜR,
// erwarteter Umsatz 42.000 €, drei SVS-Quartale à 482,43 € bezahlt. Stichtag 4.10.2026.
const base: TrackerInput = {
  today: new Date(2026, 9, 4),
  registrationDate: new Date(2025, 2, 1),
  businessType: 'gewerbetreibend',
  exempt: false,
  isKleinunternehmer: true,
  profitMethod: 'euer',
  pauschType: null,
  industryType: null,
  quarterlyPrescription: null,
  revenueEstimate: 42000,
  current: { revenueNet: 31800, revenueGross: 31800, deductibleExpenses: 4900, pauschalExtras: { ku: 0, basis: 0 }, reimbursedTravel: 0, depreciation: 0, svsPaid: 1447.29 },
  previous: { revenueNet: 19800, revenueGross: 19800, deductibleExpenses: 3400, pauschalExtras: { ku: 0, basis: 0 }, reimbursedTravel: 0, depreciation: 0, svsPaid: 1608.1 },
};

describe('Hilfsfunktionen', () => {
  it('monthsElapsedInYear', () => {
    expect(monthsElapsedInYear(new Date(2026, 0, 1))).toBe(0);
    expect(monthsElapsedInYear(new Date(2026, 9, 4))).toBeCloseTo(9.07, 2);
  });

  it('insuredMonths: Anmeldemonat zählt voll', () => {
    expect(insuredMonths(new Date(2025, 2, 15), 2025)).toBe(10);
    expect(insuredMonths(new Date(2025, 2, 15), 2026)).toBe(12);
    expect(insuredMonths(new Date(2027, 0, 1), 2026)).toBe(0);
    expect(insuredMonths(null, 2026)).toBe(12);
  });

  it('svsDueDates: nur Fälligkeiten ab der Anmeldung', () => {
    expect(svsDueDates(2026, null).map((d) => d.getMonth())).toEqual([1, 4, 7, 10]);
    expect(svsDueDates(2026, new Date(2026, 5, 10)).map((d) => d.getMonth())).toEqual([7, 10]);
  });
});

describe('buildSvsTracker – Lena', () => {
  const m = buildSvsTracker(base);
  // Ausgaben bis heute (4.900 €) aufs Jahr hochgerechnet: 6.480,07 € (in Kalendertagen, unabhängig von Zeitzone und Sommerzeit)
  const expenses = Math.round(((4900 * 12) / monthsElapsedInYear(base.today)) * 100) / 100;

  it('Jahr und Umsatz-Erwartung', () => {
    expect(m.svsYear).toBe(2);
    expect(m.revenue).toMatchObject({ expected: 42000, estimated: true });
  });

  it('1 Jahresrechnung ganzes Jahr: Umsatz − Ausgaben − SVS − Grundfreibetrag = Einkünfte, darauf ESt', () => {
    expect(m.full).toEqual({
      revenue: 42000,
      expenses: 6480.07,
      depreciation: 0,
      arbeitsplatzpauschale: 0,
      svs: 1929.72, // 4 Quartale à 482,43 €
      gewinn: 33590.21,
      grundfreibetrag: 4950,
      einkuenfte: 28640.21,
      incomeTax: 3685.06, // 1.690,60 + (28.640,21 − 21.992) × 30 %
    });
    expect(m.full.expenses).toBe(expenses);
  });

  it('1 Jahresrechnung bis heute: ESt anteilig mit dem Jahres-Durchschnittssteuersatz', () => {
    expect(m.ytd).toMatchObject({ revenue: 31800, expenses: 4900, svs: 1447.29, grundfreibetrag: 3817.91, einkuenfte: 21634.8 });
    expect(m.ytd.incomeTax).toBeCloseTo(21634.8 * (3685.06 / 28640.21), 0);
  });

  it('2 SVS: Basis = Einkünfte + PV/KV, KV und Selbständigenvorsorge bleiben vorläufig (Jahr 2)', () => {
    expect(m.svs.provisionalReason).toBe('minimum');
    expect(m.svs.quarterlyAmount).toBe(482.43);
    expect(m.svs.hinzurechnung).toBe(1673.14);
    expect(m.svs.basis).toBe(30313.35);
    expect(m.svs.final.total).toBe(6314.25); // PV 18,5 % von 30.313,35 + KV/SV vorläufig + UV
    expect(m.svs.provisional.total).toBe(1929.72);
    expect(m.svs.difference).toBe(4384.53);
    expect(m.svs.unrecorded).toBe(0);
  });

  it('3 Einkommensteuer ohne Vorauszahlungen: alles noch offen', () => {
    expect(m.incomeTax).toEqual({ total: 3685.06, prepaymentQuarterly: 0, prepaymentTotal: 0, prepaymentPaid: 0, open: 3685.06 });
  });

  it('Vorjahr 2025 noch offen: SVS-Nachzahlung (10 Monate, Mindestbasis vorläufig), keine ESt unter der Grenze', () => {
    expect(m.previous?.year).toBe(2025);
    expect(m.previous?.svs?.provisional.total).toBe(1608.1);
    expect(m.previous?.svs?.difference).toBeCloseTo(1564.4, 0);
    expect(m.previous?.incomeTax).toBe(0);
  });

  it('4 Rücklage getrennt nach SVS und Finanzamt', () => {
    expect(m.reserve.items.map((i) => [i.id, i.payee])).toEqual([
      ['svs-quarters', 'svs'],
      ['svs-previous', 'svs'],
      ['svs-current', 'svs'],
      ['est-current', 'finanzamt'],
    ]);
    expect(m.reserve.items[0]).toMatchObject({ label: '4. Quartal 2026', amount: 482.43 });
    expect(m.reserve.finanzamt).toBe(3685.06);
    expect(m.reserve.total).toBeCloseTo(482.43 + m.previous!.svs!.difference + 4384.53 + 3685.06, 2);
  });

  it('was bleibt: Umsatz − Ausgaben − SVS endgültig − ESt', () => {
    expect(m.remaining).toBe(Math.round((42000 - 6480.07 - 6314.25 - 3685.06) * 100) / 100);
  });

  it('5 Zeitplan: Quartale, nächster Termin, Vorjahr, Folgejahr', () => {
    const ids = m.timeline.map((e) => e.id);
    expect(ids.slice(0, 4)).toEqual(['svs-q0', 'svs-q1', 'svs-q2', 'svs-q3']);
    expect(m.timeline.filter((e) => e.status === 'paid')).toHaveLength(3);
    expect(m.timeline.find((e) => e.status === 'next')?.id).toBe('svs-q3');
    expect(ids).toContain('prev-svs');
    expect(ids.slice(-4)).toEqual(['tax-return', 'est-current', 'svs-current', 'outlook']);
    expect(m.timeline.at(-1)?.note).toContain('3. Jahr');
    expect(m.timeline.at(-1)?.note).toContain('Vorauszahlungen');
  });

  it('keine Phasen-Hinweise mehr (ersetzt durch den Zeitplan)', () => {
    expect(m.alerts.some((a) => a.id.startsWith('phase-'))).toBe(false);
  });
});

describe('buildSvsTracker – Varianten', () => {
  it('ohne eigene Schätzung: lineare Hochrechnung', () => {
    const m = buildSvsTracker({ ...base, revenueEstimate: null });
    expect(m.revenue.estimated).toBe(false);
    expect(m.revenue.expected).toBeCloseTo((31800 / monthsElapsedInYear(base.today)) * 12, 1);
  });

  it('nicht erfasste SVS-Zahlungen: Klaro rechnet mit den fälligen Quartalen', () => {
    const m = buildSvsTracker({ ...base, current: { ...base.current, svsPaid: 0 } });
    expect(m.svs.unrecorded).toBe(1447.29);
    expect(m.ytd.svs).toBe(1447.29);
  });

  it('bezahlte Nachzahlung für Vorjahre: steuerlich abzugsfähig und Teil der Hinzurechnung', () => {
    const m = buildSvsTracker({ ...base, current: { ...base.current, svsPaid: 2447.29 } });
    expect(m.svs.extraPaid).toBe(1000);
    expect(m.full.svs).toBe(2929.72);
    expect(m.svs.hinzurechnung).toBe(2673.14);
  });

  it('Vorschreibung laut SVS-Brief hat Vorrang', () => {
    const m = buildSvsTracker({ ...base, quarterlyPrescription: 900 });
    expect(m.svs).toMatchObject({ provisionalReason: 'prescription', quarterlyAmount: 900, prescriptionKnown: true });
  });

  it('ab Jahr 4: vorläufige Basis aus dem Vorjahr', () => {
    const m = buildSvsTracker({ ...base, registrationDate: new Date(2021, 4, 1) });
    expect(m.svs.provisionalReason).toBe('previous');
    expect(m.previous?.svs).toBeNull(); // vorläufige Basis des Vorjahres unbekannt
  });

  it('Vorauszahlungen: bezahlte, offene und Rest-Steuer; Termine nach Datum sortiert', () => {
    const m = buildSvsTracker({ ...base, estPrepaymentQuarterly: 800 });
    expect(m.incomeTax).toMatchObject({ prepaymentTotal: 3200, prepaymentPaid: 2400, open: 485.06 });
    expect(m.reserve.items.find((i) => i.id === 'est-prepayments')?.amount).toBe(800);
    expect(m.previous?.incomeTax).toBeNull();
    // 15.11. (Vorauszahlung) kommt vor 30.11. (SVS)
    expect(m.timeline.find((e) => e.status === 'next')?.id).toBe('est-q3');
  });

  it('Vorjahr als erledigt markiert: keine offenen Vorjahresbeträge', () => {
    const m = buildSvsTracker({ ...base, assessedThroughYear: 2025 });
    expect(m.previous).toBeNull();
    expect(m.reserve.items.some((i) => i.id.endsWith('previous'))).toBe(false);
  });

  it('Arbeitsplatzpauschale und andere Einkünfte', () => {
    const m = buildSvsTracker({ ...base, arbeitsplatzpauschale: 1200, otherIncome: 18000 });
    expect(m.full.arbeitsplatzpauschale).toBe(1200);
    // Gewinn 32.389,23 € liegt jetzt unter 33.000 € → Grundfreibetrag 15 % = 4.858,38 €
    expect(m.full.einkuenfte).toBe(27531.68);
    expect(m.incomeTax.total).toBeGreaterThan(buildSvsTracker(base).incomeTax.total);
    expect(m.ytd.arbeitsplatzpauschale).toBeCloseTo((1200 * monthsElapsedInYear(base.today)) / 12, 1);
  });

  it('Abschreibung: fürs ganze Jahr fest (nicht hochgerechnet), bis heute anteilig, bei Pauschalierung enthalten', () => {
    const withAsset = { ...base, current: { ...base.current, depreciation: 500 } };
    const m = buildSvsTracker(withAsset);
    expect(m.full.depreciation).toBe(500);
    // Gewinn 33.590,21 − 500 = 33.090,21 € → Grundfreibetrag bleibt 4.950 €
    expect(m.full.einkuenfte).toBe(28140.21);
    expect(m.ytd.depreciation).toBeCloseTo((500 * monthsElapsedInYear(base.today)) / 12, 1);
    // Vorjahr: Abschreibung senkt die offenen Vorjahresbeträge
    const prev = buildSvsTracker({ ...base, previous: { ...base.previous!, depreciation: 1000 } });
    expect(prev.previous!.column.depreciation).toBe(1000);
    expect(prev.previous!.column.gewinn).toBe(round2(buildSvsTracker(base).previous!.column.gewinn - 1000));
    const pausch = buildSvsTracker({ ...withAsset, profitMethod: 'pauschal', pauschType: 'ku', industryType: 'service' });
    expect(pausch.full.depreciation).toBe(0);
  });

  it('Pauschalierung: Ausgaben = Satz × Umsatz, kein „was bleibt“', () => {
    const m = buildSvsTracker({ ...base, profitMethod: 'pauschal', pauschType: 'ku', industryType: 'service' });
    // Dienstleistungsbetrieb: 20 % (§ 17 Abs. 3a EStG)
    expect(m.full.expenses).toBe(8400);
    expect(m.ytd.expenses).toBe(6360);
    expect(m.remaining).toBeNull();
  });

  it('Pauschalierung: zusätzlich erlaubte Ausgaben, weiterverrechnete Reisekosten mindern die Basis', () => {
    const current = { ...base.current, revenueNet: 30000, pauschalExtras: { ku: 1500, basis: 4000 }, reimbursedTravel: 1000 };
    const ku = buildSvsTracker({ ...base, revenueEstimate: null, current, profitMethod: 'pauschal', pauschType: 'ku', industryType: 'service' });
    expect(ku.ytd.expenses).toBe(7300); // 20 % von 29.000 € + 1.500 €
    const basis = buildSvsTracker({ ...base, revenueEstimate: null, current, profitMethod: 'pauschal', pauschType: 'basis_15' });
    expect(basis.ytd.expenses).toBe(8350); // 15 % von 29.000 € + 4.000 €
  });

  it('Neue Selbstständige unter der Versicherungsgrenze: nicht versichert, keine SVS-Nachzahlung in der Rücklage', () => {
    const m = buildSvsTracker({
      ...base,
      businessType: 'neue_selbstaendige',
      revenueEstimate: 4000,
      current: { revenueNet: 3000, revenueGross: 3000, deductibleExpenses: 0, pauschalExtras: { ku: 0, basis: 0 }, reimbursedTravel: 0, depreciation: 0, svsPaid: 0 },
      previous: null,
    });
    expect(m.svs.notInsured).toBe(true);
    expect(m.reserve.items.some((i) => i.id === 'svs-current')).toBe(false);
  });

  describe('Versicherungsgrenze Neue Selbstständige (6.613,20 € Einkünfte im Kalenderjahr, § 4 Abs. 1 Z 5 GSVG)', () => {
    const figures = (revenueNet: number, deductibleExpenses: number, svsPaid = 0) => ({
      revenueNet, revenueGross: revenueNet, deductibleExpenses, pauschalExtras: { ku: 0, basis: 0 }, reimbursedTravel: 0, depreciation: 0, svsPaid,
    });
    // Stichtag 31.12.: Ausgaben praktisch nicht mehr hochgerechnet
    const dj = (revenue: number, expenses: number, over: Partial<TrackerInput> = {}) =>
      buildSvsTracker({
        ...base,
        today: new Date(2026, 11, 31, 23, 59, 59),
        businessType: 'neue_selbstaendige',
        otherIncome: 20000,
        revenueEstimate: revenue,
        current: figures(revenue, expenses),
        previous: null,
        ...over,
      });

    it('darunter: keine Quartale, keine SVS in Rücklage, Zeitplan und Hinweisen', () => {
      const m = dj(9000, 2500, { today: new Date(2026, 10, 20), current: figures(9000, 0), revenueEstimate: 7000 });
      expect(m.svs).toMatchObject({ notInsured: true, quarterlyAmount: 0, quartersDue: 0, quartersOpen: 0, unrecorded: 0, insuredBelowThreshold: false });
      expect(m.full.svs).toBe(0);
      expect(m.full.einkuenfte).toBe(5950); // 7.000 − 15 %
      expect(m.reserve.svs).toBe(0);
      expect(m.timeline.some((e) => e.payee === 'svs')).toBe(false);
      expect(m.alerts.some((a) => a.id === 'svs-due')).toBe(false);
      expect(m.timeline.find((e) => e.id === 'outlook')!.note).toMatch(/6.?613,20/);
    });

    it('darunter: Steuer auf die vollen Einkünfte (ohne SVS-Abzug), „was bleibt“ ohne SVS', () => {
      const m = dj(9000, 2500);
      expect(m.full.einkuenfte).toBeCloseTo(5525, 1); // (9.000 − 2.500) − 15 %
      expect(m.reserve.total).toBe(m.incomeTax.total);
      expect(m.remaining).toBeCloseTo(6500 - m.incomeTax.total, 1);
    });

    it('genau an der Grenze nicht versichert, knapp darüber versichert', () => {
      // 85 % von 7.780,24 = 6.613,20
      expect(dj(7780.24, 0).svs.notInsured).toBe(true);
      const over = dj(7790, 0);
      expect(over.svs.notInsured).toBe(false);
      expect(over.svs.unbilled).toBe(true);
      expect(over.svs.final.total).toBe(1931.82); // PV 1.224,98 + KV 450,26 + Vorsorge 101,18 + UV 155,40
    });

    it('mit Vorschreibung oder Zahlung: versichert, mindestens Mindestbeitrag, keine Rückzahlung', () => {
      for (const m of [dj(5000, 0, { quarterlyPrescription: 482.43 }), dj(5000, 0, { current: figures(5000, 0, 482.43) }), dj(5000, 0, { previous: figures(5000, 0, 1929.72) })]) {
        expect(m.svs).toMatchObject({ notInsured: false, insuredBelowThreshold: true, quartersDue: 4 });
        expect(m.svs.final.total).toBe(1929.72);
        expect(Math.abs(m.svs.difference)).toBeLessThan(1);
        expect(m.full.svs).toBe(1929.72);
      }
    });

    it('Anmeldejahr: Grenze wird nicht gekürzt', () => {
      const m = dj(6000, 0, { registrationDate: new Date(2026, 6, 1) }); // 5.100 € Einkünfte in 6 Monaten
      expect(m.svs.notInsured).toBe(true);
    });

    it('Vorjahr darunter: weder Nachzahlung noch Gutschrift; darüber: Nachzahlung', () => {
      const below = dj(9000, 2500, { previous: figures(6000, 0) });
      expect(below.previous!.svs).toMatchObject({ notInsured: true, difference: 0 });
      expect(below.reserve.items.some((i) => i.id === 'svs-previous')).toBe(false);
      const above = dj(9000, 2500, { previous: figures(30000, 0) });
      // 10 Monate, 25.500 €: PV 4.717,50 + KV 1.734,00 + Vorsorge 84,32 + UV 129,50
      expect(above.previous!.svs!.difference).toBe(6665.32);
      expect(above.reserve.items.find((i) => i.id === 'svs-previous')!.label).toBe('SVS-Beiträge 2025');
      expect(above.timeline.find((e) => e.id === 'prev-svs')!.title).toBe('SVS-Beiträge 2025');
      // Mit erfassten Zahlungen bleibt es bei der Differenz zum Mindestbeitrag
      const paid = dj(9000, 2500, { previous: figures(30000, 0, 1608.1) });
      expect(paid.previous!.svs!.provisional.total).toBeGreaterThan(1600);
      expect(paid.reserve.items.find((i) => i.id === 'svs-previous')!.label).toBe('Nachzahlung 2025');
    });

    it('Vorjahr ab dem 4. Jahr ohne Zahlung: ganzer Jahresbeitrag offen', () => {
      const m = dj(9000, 2500, { registrationDate: new Date(2020, 0, 1), previous: figures(30000, 0) });
      expect(m.previous!.svs!.difference).toBe(6708.08); // 6.451,50 + Vorsorge 101,18 + UV 155,40
    });

    it('darüber ohne Vorschreibung und Zahlung: ganzer Jahresbeitrag offen, nichts als bezahlt unterstellt', () => {
      const m = dj(30000, 0);
      expect(m.svs).toMatchObject({ unbilled: true, notInsured: false, quartersDue: 0, quartersOpen: 0, quarterlyAmount: 0, unrecorded: 0, hinzurechnung: 0 });
      expect(m.full).toMatchObject({ svs: 0, einkuenfte: 25500 });
      expect(m.svs.final.total).toBe(6708.08);
      expect(m.svs.difference).toBe(6708.08);
      expect(m.reserve.svs).toBe(6708.08);
      expect(m.reserve.items.find((i) => i.id === 'svs-current')!.label).toBe('SVS-Beiträge 2026');
      expect(m.timeline.filter((e) => e.payee === 'svs').map((e) => e.title)).toEqual(['SVS-Beiträge 2026']);
      expect(m.timeline.find((e) => e.id === 'outlook')!.note).toContain('Trag den Betrag in Klaro ein');
      const nov = dj(30000, 0, { today: new Date(2026, 10, 20) });
      expect(nov.alerts.some((a) => a.id === 'svs-due')).toBe(false);
    });

    it('ab dem 4. Jahr ohne Vorschreibung: Vorsorge von der Mindestbasis, in beiden Jahren gleich', () => {
      const m = dj(30000, 0, { registrationDate: new Date(2020, 0, 1), previous: figures(30000, 0) });
      expect(m.svs.difference).toBe(6708.08);
      expect(m.previous!.svsOpen).toBe(6708.08);
    });

    it('Vorjahresbeiträge erst heuer bezahlt: nicht doppelt offen', () => {
      const m = dj(30000, 0, { quarterlyPrescription: 482.43, current: figures(30000, 0, 1929.72 + 5000), previous: figures(30000, 0) });
      expect(m.svs.extraPaid).toBe(5000);
      expect(m.previous!.svsOpen).toBe(1665.32); // 6.665,32 − 5.000
      const all = dj(30000, 0, { quarterlyPrescription: 482.43, current: figures(30000, 0, 1929.72 + 6665.32), previous: figures(30000, 0) });
      expect(all.reserve.items.some((i) => i.id === 'svs-previous')).toBe(false);
      expect(all.timeline.some((e) => e.id === 'prev-svs')).toBe(false);
    });

    it('darüber mit Vorschreibung oder Zahlung: Quartale wie bisher', () => {
      for (const m of [dj(30000, 0, { quarterlyPrescription: 482.43 }), dj(30000, 0, { current: figures(30000, 0, 482.43) })]) {
        expect(m.svs).toMatchObject({ unbilled: false, quartersDue: 4 });
        expect(m.full.svs).toBe(1929.72);
      }
    });

    it('Gewerbetreibende ohne erfasste Zahlung: Quartale bleiben unterstellt (Pflichtversicherung ab Anmeldung)', () => {
      expect(dj(30000, 0, { businessType: 'gewerbetreibend' }).svs).toMatchObject({ unbilled: false, quartersDue: 4 });
    });

    it('Gewerbetreibende: Mindestbeitrag bleibt auch unter der Grenze', () => {
      const m = dj(5000, 0, { businessType: 'gewerbetreibend' });
      expect(m.svs).toMatchObject({ notInsured: false, insuredBelowThreshold: false, quartersDue: 4 });
    });
  });

  it('Neue Selbstständige Jahr 2 über der Grenze: KV wird nachbemessen', () => {
    const gt = buildSvsTracker(base);
    const ns = buildSvsTracker({ ...base, businessType: 'neue_selbstaendige' });
    expect(gt.svs.kvFixed).toBe(true);
    expect(ns.svs.kvFixed).toBe(false);
    expect(ns.svs.final.kv).toBe(round2(ns.svs.basis * 0.068));
    expect(ns.svs.difference).toBe(round2(gt.svs.difference + ns.svs.final.kv - gt.svs.final.kv));
    expect(ns.svs.difference).toBeGreaterThan(gt.svs.difference);
  });

  it('Kleinstunternehmer-Ausnahme: nur UV; fällt weg, wenn die Grenze überschritten wird', () => {
    const small = { revenueNet: 3000, revenueGross: 3000, deductibleExpenses: 0, pauschalExtras: { ku: 0, basis: 0 }, reimbursedTravel: 0, depreciation: 0, svsPaid: 0 };
    const exempt = buildSvsTracker({ ...base, exempt: true, revenueEstimate: 4000, current: small });
    expect(exempt.svs.exempt).toBe(true);
    expect(exempt.svs.final.total).toBe(155.4);
    const lost = buildSvsTracker({ ...base, exempt: true });
    expect(lost.exemptionLost).toBe(true);
    expect(lost.svs.exempt).toBe(false);
    expect(lost.alerts.map((a) => a.id)).toContain('exemption-lost');
  });

  it('Anmeldung im laufenden Jahr: Quartale ab Anmeldung, kein Vorjahr', () => {
    const m = buildSvsTracker({ ...base, registrationDate: new Date(2026, 5, 10), previous: null });
    expect(m.insuredMonths).toBe(7);
    expect(m.svs.quartersDue + m.svs.quartersOpen).toBe(2);
    expect(m.previous).toBeNull();
  });

  it('Umsatzgrenze: Hinweis ab 45.000 € brutto (nur Kleinunternehmer)', () => {
    const m = buildSvsTracker({ ...base, current: { ...base.current, revenueGross: 47000 } });
    expect(m.alerts.map((a) => a.id)).toContain('ku-approaching');
  });
});

describe('buildSvsTracker – Einstellungen pro Jahr', () => {
  it('Vorjahr mit eigener Gewinnermittlung (Pauschalierung), laufendes Jahr EÜR', () => {
    const m = buildSvsTracker({
      ...base,
      previous: { ...base.previous!, depreciation: 1000 },
      previousSettings: { exempt: false, profitMethod: 'pauschal', pauschType: 'ku', industryType: 'service', otherIncome: 0 },
    });
    // Vorjahr: 20 % von 19.800 €, Abschreibung steckt im Pauschalsatz
    expect(m.previous!.column.expenses).toBe(3960);
    expect(m.previous!.column.depreciation).toBe(0);
    // Laufendes Jahr bleibt bei den einzeln erfassten Ausgaben
    expect(m.full.expenses).toBe(buildSvsTracker(base).full.expenses);
  });

  it('ohne previousSettings gelten die Einstellungen des laufenden Jahres auch fürs Vorjahr', () => {
    const m = buildSvsTracker(base);
    expect(m.previous!.column.expenses).toBe(3400);
  });
});
