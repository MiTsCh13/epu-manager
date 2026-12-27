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
