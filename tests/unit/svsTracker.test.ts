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

  describe('Ausnahme weggefallen: volle Beiträge, vorgeschrieben war nur die Unfallversicherung', () => {
    const paid = (svsPaid: number) => ({ revenueNet: 40000, revenueGross: 40000, deductibleExpenses: 5000, pauschalExtras: { ku: 0, basis: 0 }, reimbursedTravel: 0, depreciation: 0, svsPaid });
    const input: TrackerInput = { ...base, exempt: true, revenueEstimate: null, current: paid(155.4), previous: null };
    const next = { ...input, today: new Date(2027, 0, 1), current: { ...paid(0), revenueNet: 0, revenueGross: 0, deductibleExpenses: 0 } };

    it('offenes Vorjahr: Nachzahlung statt 0 €', () => {
      const p = buildSvsTracker({ ...next, previous: paid(155.4) }).previous!;
      // Gewinn 34.844,60 − Grundfreibetrag 4.950 = 29.894,60 €; nichts dazuzuzählen, weil nur UV vorgeschrieben war
      // PV 5.530,50 + KV (Jahr 2: Mindestbeitrag) 449,70 + Vorsorge 101,18
      expect(p.exemptionLost).toBe(true);
      expect(p.svs).toMatchObject({ basis: 29894.6, hinzurechnung: 0, difference: 6081.38 });
      expect(p.svs!.final.total).toBe(6236.78);
    });

    it('nicht erfasste Unfallversicherung gilt als bezahlt, was darüber liegt als Nachzahlung für frühere Jahre', () => {
      expect(buildSvsTracker({ ...next, previous: paid(0) }).previous!.svs!.provisional.total).toBe(155.4);
      const full = buildSvsTracker({ ...next, previous: paid(1929.72) }).previous!.svs!;
      expect(full.provisional.total).toBe(155.4);
      expect(full.hinzurechnung).toBe(1774.32);
    });

    it('Nachzahlung fürs Vorjahr im selben Jahr senkt die offene Nachzahlung nicht', () => {
      const m = buildSvsTracker({ ...input, current: paid(3116.55) }); // 3 × 38,85 € + 3.000 €
      expect(m.svs.extraPaid).toBe(3000);
      expect(m.svs.provisional.total).toBe(155.4);
      expect(m.svs.hinzurechnung).toBe(3000);
      expect(m.reserve.items.find((i) => i.id === 'svs-current')!.amount).toBe(m.svs.difference);
    });

    it('zweites Jahr über der Grenze: 2027 mit bezahlter Nachzahlung für 2026', () => {
      // Einkünfte 24.442,62 + 6.081,38 dazugezählt = 30.524 €; PV 5.646,94 + KV (Jahr 3) 2.075,63 + Vorsorge 101,18
      const m = buildSvsTracker({ ...next, today: new Date(2028, 0, 1), previous: paid(6243.98) }); // bezahlt: 162,60 € + 6.081,38 €
      expect(m.previous!.svs!.difference).toBe(7823.75);
    });

    it('SVS schreibt schon volle Beiträge vor (laut Brief): nur der Rest ist offen', () => {
      const m = buildSvsTracker({ ...input, quarterlyPrescription: 482.43, today: new Date(2026, 11, 31, 23, 59), current: paid(1929.72) });
      expect(m.svs.provisional.total).toBe(1929.72);
      expect(m.svs.extraPaid).toBe(0);
      const p = buildSvsTracker({ ...next, quarterlyPrescription: 482.43, previous: paid(1929.72) }).previous!.svs!;
      expect(Math.abs(p.difference - m.svs.difference)).toBeLessThan(5);
    });

    it('steht in Rücklage und Zeitplan', () => {
      const m = buildSvsTracker({ ...next, previous: paid(155.4) });
      expect(m.reserve.items.find((i) => i.id === 'svs-previous')!.amount).toBe(6081.38);
      expect(m.timeline.find((e) => e.id === 'prev-svs')).toMatchObject({ amount: 6081.38, note: expect.stringContaining('Ausnahme') });
    });

    it('Anmeldung erst im nächsten Jahr: keine ungültigen Zahlen', () => {
      const m = buildSvsTracker({ ...input, registrationDate: new Date(2027, 0, 1), current: paid(0) });
      expect(m.exemptionLost).toBe(false);
      expect(Number.isFinite(m.svs.difference)).toBe(true);
    });

    it('auch ab dem 4. Jahr', () => {
      const p = buildSvsTracker({ ...next, registrationDate: new Date(2020, 0, 1), previous: paid(155.4) }).previous!;
      expect(p.svs!.final.kv).toBe(round2(29894.6 * 0.068));
      expect(p.svs!.difference).toBeGreaterThan(7000);
    });

    it('kein Sprung zum Jahreswechsel', () => {
      const dec = buildSvsTracker({ ...input, today: new Date(2026, 11, 31, 23, 59) });
      expect(dec.svs.quarterlyAmount).toBe(38.85);
      expect(dec.svs.nextDueAmount).toBe(40.65);
      for (const registrationDate of [new Date(2025, 2, 1), new Date(2020, 0, 1)]) {
        const d = buildSvsTracker({ ...input, registrationDate, today: new Date(2026, 11, 31, 23, 59), previous: paid(155.4) });
        const j = buildSvsTracker({ ...next, registrationDate, previous: paid(155.4) });
        expect(Math.abs(d.svs.difference - j.previous!.svs!.difference)).toBeLessThan(5);
      }
    });

    it('unter den Grenzen: weiterhin keine Nachzahlung', () => {
      const p = buildSvsTracker({ ...next, previous: { ...paid(155.4), revenueNet: 4000, revenueGross: 4000, deductibleExpenses: 0 } }).previous!;
      expect(p.exemptionLost).toBe(false);
      expect(p.svs!.difference).toBe(0);
    });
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

describe('buildSvsTracker – Nachzahlung fürs Vorjahr schon (teilweise) bezahlt', () => {
  const open = buildSvsTracker(base).previous!.svs!.difference;
  const withPrevious = (svsPaidForYear: number, svsBackPaidForYear: number) =>
    buildSvsTracker({ ...base, previous: { ...base.previous!, svsPaidForYear, svsBackPaidForYear } });
  const item = (m: ReturnType<typeof buildSvsTracker>) => m.reserve.items.find((i) => i.id === 'svs-previous');
  const event = (m: ReturnType<typeof buildSvsTracker>) => m.timeline.find((e) => e.id === 'prev-svs');

  it('ganz bezahlt: weder in der Rücklage noch im Zeitplan', () => {
    for (const paid of [open, open + 50]) {
      const m = withPrevious(1608.1 + paid, paid);
      expect(m.previous!.svsOpen).toBe(0);
      expect(item(m)).toBeUndefined();
      expect(event(m)).toBeUndefined();
    }
  });

  it('teilweise bezahlt: nur der Rest bleibt offen', () => {
    const m = withPrevious(1608.1 + 1000, 1000);
    expect(item(m)).toMatchObject({ label: 'Nachzahlung 2025', note: 'Rest nach deinen Zahlungen', amount: round2(open - 1000) });
    expect(event(m)).toMatchObject({ title: 'SVS-Nachzahlung 2025 (Rest)', amount: round2(open - 1000) });
    expect(buildSvsTracker(base).reserve.total - m.reserve.total).toBeCloseTo(1000, 2);
  });

  it('Quartale nicht erfasst, aber die Nachzahlung schon: zählt voll', () => {
    expect(withPrevious(open, open).previous!.svsOpen).toBe(0);
  });

  it('letztes Quartal erst im Jänner bezahlt: ist keine Nachzahlung', () => {
    expect(withPrevious(1608.1, 0).previous!.svsOpen).toBe(open);
  });

  it('Nachzahlung unter einem Quartal erfasst: zählt, soweit sie über den Mindestbeitrag hinausgeht', () => {
    const provisional = buildSvsTracker(base).previous!.svs!.provisional.total;
    expect(withPrevious(provisional + 500, 0).previous!.svsOpen).toBeCloseTo(open - 500, 2);
  });

  it('Gutschrift: bleibt unverändert', () => {
    const previous = { ...base.previous!, revenueNet: 0, revenueGross: 0, deductibleExpenses: 0, svsPaidForYear: 3000, svsBackPaidForYear: 500 };
    const m = buildSvsTracker({ ...base, previous });
    expect(m.previous!.svsOpen).toBe(m.previous!.svs!.difference);
  });

  it('Neue Selbstständige, alles erst nach dem Bescheid bezahlt', () => {
    const previous = { ...base.previous!, revenueNet: 30000, revenueGross: 30000, deductibleExpenses: 0, svsPaid: 0, svsPaidForYear: 6665.32, svsBackPaidForYear: 6665.32 };
    const m = buildSvsTracker({ ...base, businessType: 'neue_selbstaendige', previous });
    expect(m.previous!.svsOpen).toBe(0);
  });

  it('Neue Selbstständige, erst ein Teil nachgezahlt: der Rest vom ganzen Jahresbeitrag bleibt offen, auch ab dem 4. Jahr', () => {
    const previous = { ...base.previous!, revenueNet: 30000, revenueGross: 30000, deductibleExpenses: 0, svsPaid: 0, svsPaidForYear: 1000, svsBackPaidForYear: 1000 };
    const input: TrackerInput = { ...base, businessType: 'neue_selbstaendige', previous, current: { ...base.current, svsPaid: 1000, svsPaidForYear: 0, svsBackPaidInYear: 1000 } };
    const m = buildSvsTracker(input);
    expect(m.previous!.svsOpen).toBe(5665.32); // 6.665,32 − 1.000
    expect(event(m)).toMatchObject({ title: 'SVS-Beiträge 2025 (Rest)', note: 'Rest nach deinen Zahlungen.' });
    expect(buildSvsTracker({ ...input, registrationDate: new Date(2020, 0, 1) }).previous!.svsOpen).toBe(5708.08); // 6.708,08 − 1.000
  });

  it('Nachzahlung ersetzt kein nicht erfasstes Quartal', () => {
    const m = buildSvsTracker({ ...base, current: { ...base.current, svsPaid: 1000, svsPaidForYear: 0, svsBackPaidInYear: 1000 } });
    expect(m.svs).toMatchObject({ paidYtd: 2447.29, unrecorded: 1447.29, extraPaid: 1000 });
    expect(m.full.svs).toBe(2929.72);
  });
});

describe('buildSvsTracker – Neue Selbstständige unter der Versicherungsgrenze', () => {
  // 2. Jahr, 9.000 € Umsatz, 2.500 € Ausgaben, 28.000 € Gehalt. Einkünfte ohne SVS: 6.500 − 15 % = 5.525 € (< 6.613,20 €)
  const figures = { revenueNet: 7000, revenueGross: 7000, pauschalExtras: { ku: 0, basis: 0 }, reimbursedTravel: 0, depreciation: 0, svsPaid: 0 };
  const small: TrackerInput = {
    ...base,
    businessType: 'neue_selbstaendige',
    otherIncome: 28000,
    revenueEstimate: 9000,
    current: { ...figures, deductibleExpenses: round2((2500 * monthsElapsedInYear(base.today)) / 12) },
    previous: null,
  };
  const svsItems = (m: ReturnType<typeof buildSvsTracker>) => m.reserve.items.filter((i) => i.payee === 'svs');

  it('nichts vorgeschrieben, nichts bezahlt: keine SVS in Rechnung, Rücklage, Zeitplan und Hinweisen', () => {
    const m = buildSvsTracker({ ...small, today: new Date(2026, 10, 10), current: { ...small.current, deductibleExpenses: round2((2500 * monthsElapsedInYear(new Date(2026, 10, 10))) / 12) } });
    expect(m.svs.notInsured).toBe(true);
    expect(m.full.svs).toBe(0);
    expect(m.ytd.svs).toBe(0);
    expect(m.full.einkuenfte).toBeCloseTo(5525, 1);
    expect(m.incomeTax.total).toBeCloseTo(1657.5, 1);
    expect(svsItems(m)).toEqual([]);
    expect(m.reserve.total).toBeCloseTo(1657.5, 1);
    expect(m.remaining).toBeCloseTo(6500 - 1657.5, 1);
    expect(m.timeline.filter((e) => e.payee === 'svs')).toEqual([]);
    expect(m.timeline.at(-1)?.note).not.toContain('Mindestbeitrag');
    expect(m.alerts.some((a) => a.id === 'svs-due')).toBe(false);
    expect(m.svs).toMatchObject({ quarterlyAmount: 0, quartersDue: 0, quartersOpen: 0, unrecorded: 0, difference: 0, nextDue: null });
    expect(m.svs.provisional.total).toBe(0);
  });

  it('Vorschreibung eingetragen (Überschreitungserklärung): versichert, Beiträge zählen, keine Rückzahlung', () => {
    const m = buildSvsTracker({ ...small, quarterlyPrescription: 482.43 });
    expect(m.svs.notInsured).toBe(false);
    expect(m.full.svs).toBe(1929.72);
    expect(m.svs.final.total).toBe(1929.72); // mindestens Mindestbeitrag
    expect(svsItems(m)).toMatchObject([{ id: 'svs-quarters', amount: 482.43 }]);
    expect(m.timeline.filter((e) => e.id.startsWith('svs-q'))).toHaveLength(4);
    expect(m.svs.nextDue).toEqual(new Date(2026, 10, 30));
  });

  it('freiwillige Versicherung (Opting-in, KV + UV): genau die Vorschreibung, keine Nachbemessung', () => {
    // (6.613,20 × 6,8 % + 155,40) / 4
    const m = buildSvsTracker({ ...small, quarterlyPrescription: 151.27 });
    expect(m.svs).toMatchObject({ notInsured: false, belowMinimum: true, difference: 0 });
    expect(m.svs.final.total).toBe(605.08);
    expect(m.full.svs).toBe(605.08);
    expect(svsItems(m)).toMatchObject([{ id: 'svs-quarters', amount: 151.27 }]);
  });

  it('SVS für heuer schon bezahlt: gilt als versichert', () => {
    const m = buildSvsTracker({ ...small, current: { ...small.current, svsPaid: 482.43, svsPaidForYear: 482.43 } });
    expect(m.svs.notInsured).toBe(false);
    expect(m.full.svs).toBe(1929.72);
    expect(m.svs.unrecorded).toBe(964.86);
  });

  it('heuer nur eine Nachzahlung für Vorjahre bezahlt: zählt als Abzug, aber keine Quartale für heuer', () => {
    const m = buildSvsTracker({ ...small, current: { ...small.current, svsPaid: 700, svsPaidForYear: 0 } });
    expect(m.svs).toMatchObject({ notInsured: true, extraPaid: 700, quartersOpen: 0 });
    expect(m.full.svs).toBe(700);
    expect(svsItems(m)).toEqual([]);
  });

  it('nächste Fälligkeit im Folgejahr: Mindestbeitrag mit dessen Werten (nicht 0)', () => {
    const m = buildSvsTracker({ ...small, today: new Date(2026, 11, 27), current: { ...small.current, svsPaid: 1929.72, svsPaidForYear: 1929.72 } });
    expect(m.svs.nextDue).toEqual(new Date(2027, 1, 28));
    expect(m.svs.nextDueAmount).toBe(484.23);
    expect(buildSvsTracker(small).svs.nextDueAmount).toBeNull();
  });

  it('Jänner 2027 mit Mindestbeitrag aus dem Brief 2026: gilt nicht als freiwillige Versicherung', () => {
    const m = buildSvsTracker({ ...small, today: new Date(2027, 0, 10), revenueEstimate: null, quarterlyPrescription: 482.43, current: { ...figures, revenueNet: 0, revenueGross: 0, deductibleExpenses: 0 } });
    expect(m.svs).toMatchObject({ notInsured: false, belowMinimum: false });
  });

  it('Vorjahr nicht gemeldet, aber Nachzahlung für frühere Jahre bezahlt: wird wieder dazugezählt', () => {
    const previous = { ...figures, revenueNet: 20000, revenueGross: 20000, deductibleExpenses: 0, svsPaid: 700, svsPaidForYear: 0 };
    const m = buildSvsTracker({ ...small, previous });
    expect(m.previous?.svs?.hinzurechnung).toBe(700);
  });

  it('2027: Beitrag mit den Werten 2027, offenes Vorjahr mit den Werten 2026', () => {
    const year = { ...figures, revenueNet: 20000, revenueGross: 20000, deductibleExpenses: 0 };
    const m = buildSvsTracker({ ...small, today: new Date(2027, 11, 27), revenueEstimate: 20000, current: year, previous: year });
    // 17.000 × 25,3 % + 101,18 + Unfallversicherung 162,60 bzw. 155,40
    expect(m.svs.final.total).toBeCloseTo(4564.78, 1);
    expect(m.previous?.svs?.difference).toBeCloseTo(4557.58, 1);
  });

  it('kein Zirkelbezug: über der Grenze ohne SVS-Abzug bleibt versichert, auch wenn SVS die Einkünfte darunter drückt', () => {
    // (8.500 − 0) × 85 % = 7.225 € > 6.613,20 €; nach SVS nur noch 5.584,74 €
    const m = buildSvsTracker({ ...small, revenueEstimate: 11000, current: { ...small.current, svsPaid: 1447.29, svsPaidForYear: 1447.29 } });
    expect(m.full.einkuenfte).toBeLessThan(6613.2);
    expect(m.svs.notInsured).toBe(false);
    expect(m.full.svs).toBe(1929.72);
  });

  it('die Grenze ist ein Jahresbetrag und wird im Anmeldejahr nicht gekürzt (§ 4 Abs 1 Z 5 GSVG)', () => {
    const m = buildSvsTracker({ ...small, registrationDate: new Date(2026, 6, 1) });
    expect(m.svs.notInsured).toBe(true);
    expect(m.reserve.svs).toBe(0);
  });

  it('Vorjahr unter der Grenze: ohne Zahlung keine Gutschrift, mit Zahlung bleibt der Mindestbeitrag', () => {
    const previous = { ...figures, revenueNet: 5000, revenueGross: 5000, deductibleExpenses: 1000 };
    const none = buildSvsTracker({ ...small, previous });
    expect(none.previous?.svs).toMatchObject({ notInsured: true, difference: 0 });
    expect(svsItems(none)).toEqual([]);
    expect(none.timeline.some((e) => e.id === 'prev-svs')).toBe(false);
    const paid = buildSvsTracker({ ...small, previous: { ...previous, svsPaid: 1608.1, svsPaidForYear: 1608.1 } });
    expect(paid.previous?.svs).toMatchObject({ notInsured: false, difference: 0 });
  });

  it('Vorjahr SVS bezahlt: Versicherung läuft weiter (Erklärung gilt bis auf Widerruf)', () => {
    const m = buildSvsTracker({ ...small, previous: { ...figures, deductibleExpenses: 1000, svsPaid: 1608.1, svsPaidForYear: 1608.1 } });
    expect(m.svs.notInsured).toBe(false);
    expect(m.full.svs).toBe(1929.72);
  });

  it('Jänner ohne Umsatz: Vorjahr über der Grenze → weiter versichert; mit eigener niedriger Schätzung nicht', () => {
    const january: TrackerInput = {
      ...small,
      today: new Date(2026, 0, 10),
      revenueEstimate: null,
      current: { ...figures, revenueNet: 0, revenueGross: 0, deductibleExpenses: 0 },
      previous: { ...figures, revenueNet: 50000, revenueGross: 50000, deductibleExpenses: 5000 },
    };
    const m = buildSvsTracker(january);
    expect(m.svs).toMatchObject({ notInsured: false, quartersOpen: 4, nextDue: new Date(2026, 1, 28) });
    expect(buildSvsTracker({ ...january, revenueEstimate: 5000 }).svs.notInsured).toBe(true);
    expect(buildSvsTracker({ ...january, today: new Date(2026, 2, 1) }).svs.notInsured).toBe(true);
  });

  it('Gewerbetreibende unter der Grenze zahlen weiter den Mindestbeitrag', () => {
    const m = buildSvsTracker({ ...small, businessType: 'gewerbetreibend' });
    expect(m.svs.notInsured).toBe(false);
    expect(m.full.svs).toBe(1929.72);
  });

  describe('über der Grenze, aber nichts eingetragen oder bezahlt', () => {
    // 11.000 − 2.500 = 8.500 €, Einkünfte 7.225 €. PV + KV: 7.225 × 25,3 %, Vorsorge vom Mindestbetrag, UV 155,40 €
    const over: TrackerInput = { ...small, revenueEstimate: 11000 };
    const expected = round2(round2(7225 * 0.185) + round2(7225 * 0.068) + round2(6613.2 * 0.0153) + 155.4);

    it('vergangene Quartale gelten nicht als bezahlt: ganzer Jahresbeitrag in der Rücklage', () => {
      const m = buildSvsTracker(over);
      expect(m.svs).toMatchObject({ notInsured: false, undeclared: true, unrecorded: 0, quartersOpen: 0, nextDue: null });
      expect(m.full.svs).toBe(0); // steuerlich zählt erst die Zahlung
      expect(m.svs.final.total).toBeCloseTo(expected, 0);
      expect(svsItems(m)).toMatchObject([{ id: 'svs-current', label: 'SVS-Beiträge 2026' }]);
      expect(m.reserve.svs).toBeCloseTo(expected, 0);
      expect(m.incomeTax.total).toBeCloseTo(7225 * 0.3, 0);
      expect(m.timeline.some((e) => e.id.startsWith('svs-q'))).toBe(false);
      expect(m.timeline.find((e) => e.id === 'svs-current')?.amount).toBe(m.reserve.svs);
    });

    it('vor der ersten Fälligkeit: normale Quartale, alles noch offen', () => {
      const m = buildSvsTracker({ ...over, today: new Date(2026, 1, 10), current: { ...over.current, deductibleExpenses: 0 } });
      expect(m.svs).toMatchObject({ undeclared: false, quartersOpen: 4 });
    });

    it('mit Vorschreibung oder Zahlung bleibt alles wie bisher', () => {
      for (const extra of [{ quarterlyPrescription: 482.43 }, { current: { ...over.current, svsPaid: 482.43 } }]) {
        const m = buildSvsTracker({ ...over, ...extra });
        expect(m.svs).toMatchObject({ undeclared: false, quartersDue: 3, quartersOpen: 1 });
        expect(m.full.svs).toBe(1929.72);
      }
    });

    it('Vorjahr über der Grenze ohne Zahlung: ganzer Jahresbeitrag offen, auch ab Jahr 4', () => {
      const previous = { ...figures, revenueNet: 20000, revenueGross: 20000, deductibleExpenses: 0 };
      for (const registrationDate of [new Date(2025, 0, 1), new Date(2020, 0, 1)]) {
        const m = buildSvsTracker({ ...over, registrationDate, previous });
        // 17.000 × 25,3 % + 101,18 + 155,40
        expect(m.previous?.svs?.difference).toBeCloseTo(4557.58, 1);
        expect(m.reserve.items.find((i) => i.id === 'svs-previous')?.label).toBe('SVS-Beiträge 2025');
        expect(m.timeline.find((e) => e.id === 'prev-svs')?.note).toContain('8 Wochen');
      }
      // SVS heuer bekannt: Zahlungen vom Vorjahr sind vermutlich nur nicht erfasst
      const known = buildSvsTracker({ ...over, registrationDate: new Date(2025, 0, 1), quarterlyPrescription: 482.43, previous });
      expect(known.previous?.svs?.provisional.total).toBe(1929.72);
    });

    it('Gewerbetreibende: weiter Annahme, dass fällige Quartale bezahlt sind', () => {
      const m = buildSvsTracker({ ...over, businessType: 'gewerbetreibend' });
      expect(m.svs).toMatchObject({ undeclared: false, unrecorded: 1447.29 });
    });
  });
});

describe('buildSvsTracker – Ausnahme mit alter Vorschreibung', () => {
  const small: TrackerInput = { ...base, exempt: true, previous: null, revenueEstimate: 5000, current: { ...base.current, revenueNet: 4000, revenueGross: 4000, deductibleExpenses: 500, svsPaid: 0 } };

  it('wirksame Ausnahme: Betrag zählt nicht, nur die Unfallversicherung', () => {
    const m = buildSvsTracker({ ...small, quarterlyPrescription: 482.43 });
    expect(m.svs.exempt).toBe(true);
    expect(m.svs.prescriptionKnown).toBe(false);
    expect(m).toEqual(buildSvsTracker(small));
  });

  it('Ausnahme verloren: Die eingetragene Vorschreibung zählt weiter', () => {
    const m = buildSvsTracker({ ...base, exempt: true, quarterlyPrescription: 482.43 });
    expect(m.exemptionLost).toBe(true);
    expect(m.svs.quarterlyAmount).toBe(482.43);
  });

  it('Ausblick: „nur die Unfallversicherung“ nur, solange die SVS nicht schon volle Beiträge vorschreibt', () => {
    const outlook = (quarterlyPrescription: number | null) =>
      buildSvsTracker({ ...base, exempt: true, quarterlyPrescription }).timeline.find((e) => e.id === 'outlook')!.note;
    expect(outlook(null)).toContain('nur die Unfallversicherung');
    expect(outlook(38.85)).toContain('nur die Unfallversicherung');
    expect(outlook(482.43)).not.toContain('Unfallversicherung');
    expect(outlook(482.43)).toContain('2027 ist dein 3. Jahr');
  });

  it('Hinweis: bei vollen Beiträgen laut Brief an die Einstellungen erinnern statt eine Nachverrechnung ankündigen', () => {
    const alert = (quarterlyPrescription: number | null) =>
      buildSvsTracker({ ...base, exempt: true, quarterlyPrescription }).alerts.filter((a) => a.id === 'exemption-lost');
    expect(alert(null)).toMatchObject([{ urgency: 'critical', message: expect.stringContaining('verrechnet die vollen Beiträge nach') }]);
    expect(alert(38.85)).toEqual(alert(null));
    expect(alert(482.43)).toMatchObject([{ urgency: 'warning', message: expect.stringContaining('Hat die SVS die Ausnahme beendet, stell das in den Einstellungen') }]);
  });
});

describe('Zeitplan: wann die Nachzahlung fällig ist (§ 35 Abs. 3 und 4a GSVG)', () => {
  const event = (input: TrackerInput, id: string) => buildSvsTracker(input).timeline.find((e) => e.id === id)!;
  const seitLangem = { ...base, registrationDate: new Date(2015, 0, 1) };

  it('erste drei Jahre: vier Teilbeträge, auf Antrag über drei Jahre', () => {
    for (const id of ['prev-svs', 'svs-current']) {
      const e = event(base, id);
      expect(e.amount).toBeGreaterThan(0);
      expect(e.note).toContain('vier Teilbeträgen');
      expect(e.note).toContain('31. März');
    }
  });

  it('ab dem vierten Jahr: vier Teilbeträge ohne Hinweis auf den Antrag', () => {
    const e = event({ ...seitLangem, quarterlyPrescription: 482.43 }, 'svs-current');
    expect(e.amount).toBeGreaterThan(0);
    expect(e.note).toContain('vier Teilbeträgen');
    expect(e.note).not.toContain('Antrag');
  });

  it('Gutschrift: wird mit den nächsten Beiträgen verrechnet', () => {
    const e = event({ ...seitLangem, quarterlyPrescription: 4000 }, 'svs-current');
    expect(e.title).toContain('Gutschrift');
    expect(e.note).toContain('von deinen nächsten Beiträgen');
    expect(e.note).not.toContain('Teilbeträgen');
  });
});
