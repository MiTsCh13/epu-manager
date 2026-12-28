// Rechenmodell für „Gewinn & Rücklagen“:
// 1 Jahresrechnung (Umsatz → Einkünfte) → 2 SVS (vorläufig vs. endgültig) → 3 Einkommensteuer (inkl. Vorauszahlungen)
// → 4 Rücklage (was noch offen ist, getrennt nach SVS und Finanzamt) → 5 Zeitplan.
import { svsValues } from '@/constants/yearValues';
import { EST_PREPAYMENT_DUE_DAY, EST_PREPAYMENT_DUE_MONTHS, TAX_RETURN_DEADLINE } from '@/constants/tax2026';
import type { AppAlert, BusinessType, IndustryType, PauschType, ProfitMethod } from '@/types';
import { round2 } from './money';
import { pauschalExtrasFor, type ExpenseTotals } from './expenses';
import { projectExpenseTotals, type RecurringYear } from './recurring';
import { calculateGrundfreibetrag, calculatePauschaleExpenses, getPauschRate } from './profit';
import {
  basisFromQuarterlyPrescription,
  calculateQuarterlyPrescription,
  calculateSVSContributions,
  calculateSvsYear,
  getSVSAlerts,
  getSVSPhase,
  getSVSYear,
  getVorlaeufigeBeitragsgrundlage,
  isBelowInsuranceThreshold,
  projectAnnualProfit,
  type SVSOptions,
  type SVSPhase,
  type SvsYearResult,
} from './svs';
import { calculateAdditionalIncomeTax } from './tax';

export interface YearFigures {
  revenueNet: number; // bezahlte Rechnungen netto
  revenueGross: number; // bezahlte Rechnungen brutto (für die Kleinunternehmergrenze)
  deductibleExpenses: number; // Einnahmen-Ausgaben-Rechnung: alle absetzbaren Ausgaben
  officeFurniture?: ExpenseTotals['officeFurniture']; // Büromöbel ab 2027 (in deductibleExpenses enthalten)
  pauschalExtras: { ku: number; basis: number }; // Pauschalierung: zusätzlich absetzbare Ausgaben (§ 17 EStG)
  reimbursedTravel: number; // weiterverrechnete Reisekosten (mindern bei Pauschalierung die Basis)
  depreciation: number; // Abschreibung der Anlagen im ganzen Jahr (KZ 9130)
  svsPaid: number; // erfasste SVS-Zahlungen im Jahr
  /** Erfasste SVS-Zahlungen für Quartale dieses Jahres, egal wann bezahlt. Ohne Angabe gilt `svsPaid`. */
  svsPaidForYear?: number;
  /** Davon als Nachzahlung erfasst: ohne Quartal und erst in einem späteren Jahr bezahlt. */
  svsBackPaidForYear?: number;
  /** Von `svsPaid`: in diesem Jahr bezahlte Nachzahlungen für frühere Jahre (ohne Quartal erfasst). */
  svsBackPaidInYear?: number;
  /** Wiederkehrende Ausgaben: zählen in der Hochrechnung genau statt hochgerechnet */
  recurring?: RecurringYear | null;
}

export interface TrackerInput {
  today: Date;
  registrationDate: Date | null;
  businessType: BusinessType | null;
  exempt: boolean;
  isKleinunternehmer: boolean;
  profitMethod: ProfitMethod;
  pauschType: PauschType | null;
  industryType: IndustryType | null;
  quarterlyPrescription: number | null; // SVS-Vorschreibung pro Quartal laut Brief
  /** Arbeitsplatzpauschale fürs ganze laufende Jahr bzw. das Vorjahr */
  arbeitsplatzpauschale?: number;
  arbeitsplatzpauschalePrevious?: number;
  /** Zu versteuerndes Einkommen aus Gehalt/Pension (für die Einkommensteuer) */
  otherIncome?: number;
  /** Einkommensteuer-Vorauszahlung pro Quartal laut Bescheid */
  estPrepaymentQuarterly?: number | null;
  /** Vom Nutzer geschätzter Jahresumsatz (netto) – ersetzt die Hochrechnung */
  revenueEstimate?: number | null;
  /** Steuerbescheid und SVS-Nachbemessung erledigt bis einschließlich dieses Jahres */
  assessedThroughYear?: number | null;
  current: YearFigures;
  previous: YearFigures | null;
  /** Steuer-Einstellungen des Vorjahres, falls sie sich geändert haben (sonst gelten die oben) */
  previousSettings?: PreviousYearSettings;
}

export interface PreviousYearSettings {
  exempt: boolean;
  profitMethod: ProfitMethod;
  pauschType: PauschType | null;
  industryType: IndustryType | null;
  otherIncome?: number;
}

/** Eine Spalte der Jahresrechnung: Umsatz − Ausgaben − Abschreibung − Arbeitsplatzpauschale − SVS − Grundfreibetrag = Einkünfte. */
export interface YearColumn {
  revenue: number;
  expenses: number; // absetzbar bzw. pauschal
  depreciation: number; // Abschreibung der Anlagen (nur Einnahmen-Ausgaben-Rechnung)
  arbeitsplatzpauschale: number;
  svs: number; // im Jahr bezahlt (steuerlich zählt die Zahlung)
  gewinn: number;
  grundfreibetrag: number;
  einkuenfte: number; // Einkünfte aus Gewerbebetrieb bzw. selbstständiger Arbeit
  incomeTax: number; // bis heute: anteilig mit dem Jahres-Durchschnittssteuersatz
}

export type Payee = 'svs' | 'finanzamt';

export interface ReserveItem {
  id: string;
  payee: Payee;
  label: string;
  note: string;
  amount: number; // negativ = Gutschrift
}

export type TimelineStatus = 'paid' | 'next' | 'open' | 'estimate' | 'info';

export interface TimelineEvent {
  id: string;
  payee: Payee | null;
  group: string; // Überschrift, z. B. „2026“, „Offen aus 2025“
  date: Date | null; // konkretes Fälligkeitsdatum, falls bekannt
  dateLabel: string;
  title: string;
  amount: number | null;
  status: TimelineStatus;
  note: string;
}

const DAY = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const fmt = (d: Date) => d.toLocaleDateString('de-AT');

/** Anteil des Jahres in Monaten (z. B. 3. Oktober ≈ 9,07). */
export function monthsElapsedInYear(today: Date): number {
  // Mit der Uhrzeit laut Kalender rechnen (als wäre sie UTC) – sonst kürzt die Sommerzeit das Jahr je nach
  // Zeitzone um eine Stunde und das Ergebnis hinge davon ab, wo der Code läuft (Browser in Wien vs. Server in UTC)
  const y = today.getFullYear();
  const now = Date.UTC(y, today.getMonth(), today.getDate(), today.getHours(), today.getMinutes(), today.getSeconds(), today.getMilliseconds());
  return ((now - Date.UTC(y, 0, 1)) / (Date.UTC(y + 1, 0, 1) - Date.UTC(y, 0, 1))) * 12;
}

/** Versicherte Monate im Kalenderjahr (Anmeldemonat zählt voll). */
export function insuredMonths(registrationDate: Date | null, year: number): number {
  if (!registrationDate || registrationDate.getFullYear() < year) return 12;
  if (registrationDate.getFullYear() > year) return 0;
  return 12 - registrationDate.getMonth();
}

/** SVS-Fälligkeiten eines Jahres (letzter Tag im Feb/Mai/Aug/Nov), ab der Anmeldung. */
export function svsDueDates(year: number, registrationDate: Date | null): Date[] {
  return svsValues(year).quarterlyDueMonths
    .map((m) => new Date(year, m, 0))
    .filter((d) => !registrationDate || d >= DAY(registrationDate));
}

/** Fälligkeiten der Einkommensteuer-Vorauszahlungen eines Jahres. */
export function estPrepaymentDueDates(year: number): Date[] {
  return EST_PREPAYMENT_DUE_MONTHS.map((m) => new Date(year, m - 1, EST_PREPAYMENT_DUE_DAY));
}

function column(
  revenue: number,
  expenses: number,
  depreciation: number,
  arbeitsplatzpauschale: number,
  svs: number,
): Omit<YearColumn, 'incomeTax'> {
  const gewinn = round2(revenue - expenses - depreciation - arbeitsplatzpauschale - svs);
  const grundfreibetrag = calculateGrundfreibetrag(gewinn);
  return {
    revenue: round2(revenue),
    expenses: round2(expenses),
    depreciation: round2(depreciation),
    arbeitsplatzpauschale: round2(arbeitsplatzpauschale),
    svs: round2(svs),
    gewinn,
    grundfreibetrag,
    einkuenfte: round2(gewinn - grundfreibetrag),
  };
}

/** Beiträge genau laut Vorschreibung, ohne Nachbemessung (Pensionsversicherung und Vorsorge sind nicht dabei). */
function asPrescribed(svs: SvsYearResult, total: number): SvsYearResult {
  const uv = Math.min(svs.provisional.uv, total);
  const prescribed = { pv: 0, kv: round2(total - uv), sv: 0, uv: round2(uv), total: round2(total) };
  return { ...svs, provisional: prescribed, final: prescribed, difference: 0 };
}

/**
 * Wann eine Nachzahlung fällig ist bzw. was mit einer Gutschrift passiert (§ 35 Abs. 3 und 4a GSVG):
 * vier Teilbeträge im Kalenderjahr nach der Nachberechnung. Für die ersten drei Kalenderjahre auf Antrag zwölf
 * Teilbeträge in drei Jahren, Antrag bis 31. März des ersten dieser Jahre.
 */
function settlementNote(amount: number, svsYear: number): string {
  if (amount < 0) return 'Das Guthaben zieht die SVS von deinen nächsten Beiträgen ab. Bleibt etwas übrig, zahlt sie es dir auf Antrag aus.';
  const installments = 'Die Nachzahlung zahlst du in vier Teilbeträgen, und zwar im Jahr, nachdem die SVS nachgerechnet hat.';
  return svsYear <= 3
    ? `${installments} Auf Antrag kannst du sie auf drei Jahre verteilen. Den Antrag stellst du bis 31. März des ersten Zahlungsjahres.`
    : installments;
}

export function buildSvsTracker(input: TrackerInput) {
  const { today, current } = input;
  const year = today.getFullYear();
  const values = svsValues(year);
  const todayStart = DAY(today);
  const reg = input.registrationDate;
  const svsYear = reg ? getSVSYear(reg, today) : 1;
  const phase: SVSPhase = reg ? getSVSPhase(reg, today) : 'year1_2';
  const months = monthsElapsedInYear(today);
  const insured = insuredMonths(reg, year);
  const otherIncome = input.otherIncome ?? 0;
  const app = input.arbeitsplatzpauschale ?? 0;
  const prevSettings: PreviousYearSettings = input.previousSettings ?? {
    exempt: input.exempt,
    profitMethod: input.profitMethod,
    pauschType: input.pauschType,
    industryType: input.industryType,
    otherIncome,
  };
  const rateOf = (s: Pick<PreviousYearSettings, 'profitMethod' | 'pauschType' | 'industryType'>) =>
    s.profitMethod === 'pauschal' ? getPauschRate(s.pauschType ?? 'ku', s.industryType ?? undefined) : null;
  const pauschRate = rateOf(input);
  const prevPauschRate = rateOf(prevSettings);
  // Pauschalierung: Satz × Umsatz (ohne weiterverrechnete Reisekosten) + zusätzlich erlaubte Ausgaben
  const expensesWith = (
    rate: number | null,
    pauschType: PauschType | null,
    revenue: number,
    figures: Pick<YearFigures, 'deductibleExpenses' | 'pauschalExtras' | 'reimbursedTravel'>,
  ) =>
    rate !== null
      ? round2(calculatePauschaleExpenses(revenue, rate, figures.reimbursedTravel) + pauschalExtrasFor(figures, pauschType))
      : round2(figures.deductibleExpenses);
  const expensesFor = (revenue: number, figures: Pick<YearFigures, 'deductibleExpenses' | 'pauschalExtras' | 'reimbursedTravel'>) =>
    expensesWith(pauschRate, input.pauschType, revenue, figures);
  // Abschreibung steht fürs ganze Jahr fest (keine Hochrechnung); bei Pauschalierung im Pauschalsatz enthalten
  const depreciationFor = (figures: YearFigures, rate: number | null = pauschRate) => (rate !== null ? 0 : figures.depreciation);
  const depreciationFull = depreciationFor(current);

  // ─── Umsatz bis Jahresende ───
  const revenueProjected = projectAnnualProfit({ currentProfit: current.revenueNet, monthsElapsed: months }).projected;
  const revenueEstimated = input.revenueEstimate != null;
  const revenueExpected = revenueEstimated ? round2(input.revenueEstimate!) : revenueProjected;
  const factor = months > 0 ? 12 / months : 1;
  // Einmaliges hochrechnen, wiederkehrende Ausgaben genau zählen (gebucht + was bis Jahresende noch kommt)
  const projectedTotals = projectExpenseTotals(
    { deductible: current.deductibleExpenses, pauschalExtras: current.pauschalExtras, reimbursedTravel: current.reimbursedTravel, officeFurniture: current.officeFurniture },
    current.recurring,
    factor,
  );
  const expensesExpected = expensesFor(revenueExpected, { ...projectedTotals, deductibleExpenses: projectedTotals.deductible });

  // ─── Vorjahr (für die vorläufige Basis ab Jahr 4 und für offene Beträge) ───
  const prevYear = year - 1;
  const prevSvsYear = svsYear - 1;
  const hasPrevious = !!input.previous && !!reg && reg.getFullYear() <= prevYear;
  const prevColumn = hasPrevious
    ? column(
        input.previous!.revenueNet,
        expensesWith(prevPauschRate, prevSettings.pauschType, input.previous!.revenueNet, input.previous!),
        depreciationFor(input.previous!, prevPauschRate),
        input.arbeitsplatzpauschalePrevious ?? 0,
        input.previous!.svsPaid,
      )
    : null;

  // ─── Kleinstunternehmer-Ausnahme: nur GSVG und nur unter den Grenzen ───
  const exemptRequested = input.exempt && input.businessType === 'gewerbetreibend';
  const overExemptionLimits = (y: number, revenue: number, profitBeforeSvs: number) =>
    profitBeforeSvs > svsValues(y).registrationThreshold || revenue > svsValues(y).exemptionRevenueLimit;
  const exemptionLost =
    exemptRequested &&
    insured > 0 &&
    overExemptionLimits(year, revenueExpected, revenueExpected - expensesExpected - depreciationFull - app);
  const options: SVSOptions = { businessType: input.businessType ?? undefined, exempt: exemptRequested && !exemptionLost };

  // ─── Vorläufige SVS (Quartalsvorschreibungen) ───
  const enteredPrescription = input.quarterlyPrescription !== null && input.quarterlyPrescription > 0 ? input.quarterlyPrescription : null;
  // Mit Ausnahme schreibt die SVS heuer nur die Unfallversicherung vor – ein früher eingetragener Betrag zählt dann nur noch fürs Vorjahr
  const prescription = options.exempt ? null : enteredPrescription;
  const previousBasis = prevColumn ? round2(prevColumn.einkuenfte + prevColumn.svs) : undefined;
  // Neue Selbstständige unter der Versicherungsgrenze: Die SVS schreibt nur etwas vor, wenn sie davon weiß – per
  // Überschreitungserklärung oder freiwilliger Versicherung. Das erkennt Klaro an der eingetragenen Vorschreibung oder
  // an Zahlungen für dieses Jahr oder das Vorjahr (die Erklärung gilt bis auf Widerruf auch für die Folgejahre);
  // dann bleibt die Versicherung auch unter der Grenze aufrecht.
  const belowThreshold = isBelowInsuranceThreshold(
    column(revenueExpected, expensesExpected, depreciationFull, app, 0).einkuenfte,
    year,
    input.businessType,
  );
  const paidForYear = (f: YearFigures) => f.svsPaidForYear ?? f.svsPaid;
  const prevBelowThreshold =
    !!prevColumn &&
    isBelowInsuranceThreshold(
      column(prevColumn.revenue, prevColumn.expenses, prevColumn.depreciation, prevColumn.arbeitsplatzpauschale, 0).einkuenfte,
      prevYear,
      input.businessType,
    );
  const prevInsured = !!prevColumn && (!prevBelowThreshold || paidForYear(input.previous!) > 0);
  // Bis zur ersten Fälligkeit sagt die Hochrechnung noch wenig (am 1.1. ist sie 0 €) – ohne eigene Schätzung zählt das Vorjahr
  const tooEarly = !revenueEstimated && todayStart <= svsDueDates(year, null)[0]!;
  const svsKnown = prescription !== null || paidForYear(current) > 0 || (!!prevColumn && paidForYear(input.previous!) > 0);
  const isInsured = !belowThreshold || svsKnown || (tooEarly && prevInsured);
  // Unter der Grenze und weniger als der Mindestbeitrag vorgeschrieben (z. B. freiwillig nur Kranken- und
  // Unfallversicherung): Es bleibt bei der Vorschreibung, nachbemessen wird nicht. 10 % Spielraum,
  // damit ein Mindestbeitrag aus dem Brief vom Vorjahr (etwas niedriger) nicht als freiwillige Versicherung gilt.
  const belowMinimum = belowThreshold && prescription !== null && prescription < calculateQuarterlyPrescription('year1_2', undefined, { year }) * 0.9;
  const provisionalBasisAnnual = prescription
    ? basisFromQuarterlyPrescription(prescription, year)
    : exemptionLost
      ? round2(values.minBasisMonthly * 12) // frühere Einkünfte lagen unter der Ausnahme-Grenze → Mindestbasis, wie beim offenen Vorjahr
      : getVorlaeufigeBeitragsgrundlage(phase, previousBasis, year);
  const provisionalReason: 'prescription' | 'minimum' | 'previous' = prescription
    ? 'prescription'
    : phase === 'year4plus' && previousBasis !== undefined
      ? 'previous'
      : 'minimum';
  const provisionalBasis = round2((provisionalBasisAnnual * insured) / 12);
  // Neue Selbstständige über der Grenze, aber trotz verstrichener Fälligkeit ist nichts eingetragen oder bezahlt: Ohne
  // Überschreitungserklärung schreibt die SVS nichts vor, sondern verlangt nach dem Steuerbescheid alles auf einmal
  // (§ 2 Abs 1 Z 4 GSVG). Klaro nimmt deshalb nichts als bezahlt an; der ganze Jahresbeitrag bleibt offen.
  const undeclared =
    input.businessType === 'neue_selbstaendige' && !belowThreshold && !svsKnown && svsDueDates(year, reg).some((d) => d < todayStart);
  const dueDates = isInsured && !undeclared ? svsDueDates(year, reg) : [];
  const provisionalOnly = calculateSvsYear({ year, einkuenfte: 0, provisionalBasis, months: insured, svsYear, options });
  // Ausnahme fällt erst im Nachhinein weg: Bis dahin schreibt die SVS nur die Unfallversicherung vor
  const provisionalTotal = exemptionLost ? provisionalOnly.provisional.uv : provisionalOnly.provisional.total;
  const quarterlyAmount = prescription ?? (dueDates.length ? round2(provisionalTotal / dueDates.length) : 0);
  const quartersDue = dueDates.filter((d) => d < todayStart).length;
  const quartersOpen = dueDates.length - quartersDue;

  // SVS, die im Jahr bezahlt wird: erfasste Zahlungen, mindestens aber die fälligen Quartale (falls nicht erfasst)
  const dueSoFar = round2(quartersDue * quarterlyAmount);
  // Erfasste Nachzahlungen für frühere Jahre kommen dazu, sie ersetzen kein Quartal
  const backPaidNow = current.svsBackPaidInYear ?? 0;
  const paidQuarters = round2(current.svsPaid - backPaidNow);
  const svsPaidYtd = round2(backPaidNow + Math.max(paidQuarters, dueSoFar));
  const svsUnrecorded = round2(Math.max(0, dueSoFar - paidQuarters));
  const svsPaidFull = round2(svsPaidYtd + quartersOpen * quarterlyAmount);
  const extraPaid = round2(backPaidNow + Math.max(0, paidQuarters - dueSoFar)); // Nachzahlungen für Vorjahre

  // ─── 1 Jahresrechnung ───
  const fullBase = column(revenueExpected, expensesExpected, depreciationFull, app, svsPaidFull);
  const incomeTaxFull = calculateAdditionalIncomeTax(fullBase.einkuenfte, otherIncome, year);
  const averageTaxRate = fullBase.einkuenfte > 0 ? incomeTaxFull / fullBase.einkuenfte : 0;
  // Bis heute: Abschreibung und Arbeitsplatzpauschale anteilig nach Monaten
  const ytdShare = Math.min(months, 12) / 12;
  const ytdBase = column(
    current.revenueNet,
    expensesFor(current.revenueNet, current),
    round2(depreciationFull * ytdShare),
    round2(app * ytdShare),
    svsPaidYtd,
  );
  const full: YearColumn = { ...fullBase, incomeTax: incomeTaxFull };
  const ytd: YearColumn = { ...ytdBase, incomeTax: round2(Math.max(0, ytdBase.einkuenfte) * averageTaxRate) };

  // ─── 2 SVS ───
  const svsCalculated: SvsYearResult = calculateSvsYear({
    year,
    einkuenfte: full.einkuenfte,
    provisionalBasis,
    extraPrescribed: extraPaid,
    prescribed: exemptionLost ? round2(dueDates.length * quarterlyAmount) : undeclared ? 0 : undefined,
    months: insured,
    svsYear,
    insured: isInsured,
    options,
  });
  const svs: SvsYearResult = belowMinimum ? asPrescribed(svsCalculated, quarterlyAmount * dueDates.length) : svsCalculated;

  // ─── 3 Einkommensteuer ───
  const prepaymentQuarterly = input.estPrepaymentQuarterly && input.estPrepaymentQuarterly > 0 ? input.estPrepaymentQuarterly : 0;
  const prepaymentDates = estPrepaymentDueDates(year);
  const prepaymentTotal = round2(prepaymentQuarterly * prepaymentDates.length);
  const prepaymentPaid = round2(prepaymentQuarterly * prepaymentDates.filter((d) => d < todayStart).length);
  const incomeTax = {
    total: incomeTaxFull,
    prepaymentQuarterly,
    prepaymentTotal,
    prepaymentPaid,
    open: round2(incomeTaxFull - prepaymentTotal),
  };

  // ─── Offen aus dem Vorjahr (bis der Steuerbescheid als erledigt markiert ist) ───
  const previousOpen = hasPrevious && (input.assessedThroughYear ?? 0) < prevYear;
  const previous = previousOpen
    ? (() => {
        const col = prevColumn!;
        // Das Vorjahr wird mit den Werten des Vorjahres abgerechnet
        // Vorläufige Basis des Vorjahres kennt Klaro nur in der Gründungsphase sicher (Mindestbasis)
        const prevMonths = insuredMonths(reg, prevYear);
        // Neue Selbstständige über der Grenze ohne Hinweis, dass die SVS davon weiß: alles offen. Ist die SVS heuer bekannt,
        // fehlen die Zahlungen des Vorjahres vermutlich nur in Klaro.
        // Eine Nachzahlung allein heißt nicht, dass im Vorjahr Quartale vorgeschrieben waren.
        const backPaid = input.previous!.svsBackPaidForYear ?? 0;
        const billedKnown = enteredPrescription !== null || paidForYear(current) > 0 || round2(paidForYear(input.previous!) - backPaid) > 0;
        const prevUndeclared = input.businessType === 'neue_selbstaendige' && !prevBelowThreshold && !billedKnown;
        // Ausnahme im Vorjahr, aber über den Grenzen: volle Beiträge, bezahlt ist meist nur die Unfallversicherung
        const prevExempt = prevSettings.exempt && input.businessType === 'gewerbetreibend';
        const prevExemptionLost =
          prevExempt && overExemptionLimits(prevYear, col.revenue, col.revenue - col.expenses - col.depreciation - col.arbeitsplatzpauschale);
        const prevUv = round2((svsValues(prevYear).accidentFixed * prevMonths) / 12);
        // Volle Quartale laut Brief zählen, soweit sie bezahlt sind
        const prevPrescribed = Math.max(prevUv, Math.min(col.svs, (enteredPrescription ?? 0) * svsDueDates(prevYear, reg).length));
        const svsResult =
          prevSvsYear <= 3 || prevExempt || prevUndeclared
            ? calculateSvsYear({
                year: prevYear,
                einkuenfte: col.einkuenfte,
                provisionalBasis: svsValues(prevYear).minBasisMonthly * prevMonths,
                months: prevMonths,
                svsYear: prevSvsYear,
                insured: prevInsured,
                ...(prevUndeclared && { prescribed: 0, extraPrescribed: col.svs }), // bezahlt wurden dann nur Nachzahlungen für frühere Jahre
                options: { businessType: options.businessType, exempt: prevExempt && !prevExemptionLost },
                // Vorgeschrieben war (ohne anderen Brief) nur die Unfallversicherung; was darüber bezahlt wurde, gilt wie im laufenden Jahr als Nachzahlung für frühere Jahre
                ...(prevExemptionLost && { prescribed: prevPrescribed, extraPrescribed: Math.max(0, round2(col.svs - prevPrescribed)) }),
              })
            : null;
        // Wer Vorauszahlungen zahlt, hat die Vorjahressteuer meist schon großteils vorausbezahlt
        const tax = prepaymentQuarterly > 0 ? null : calculateAdditionalIncomeTax(col.einkuenfte, prevSettings.otherIncome ?? 0, prevYear);
        // Schon bezahlte Nachzahlungen sind nicht mehr offen: ausdrücklich als Nachzahlung erfasst oder bei den Quartalen mehr
        // bezahlt als vorläufig vorgeschrieben (z. B. Q4 im Jänner bezahlt zählt zu den Quartalen, nicht zur Nachzahlung)
        const difference = svsResult?.difference ?? 0;
        const settled = round2(backPaid + Math.max(0, paidForYear(input.previous!) - backPaid - (svsResult?.provisional.total ?? 0)));
        const svsSettled = difference > 0 ? Math.min(difference, settled) : 0;
        const svsOpen = round2(difference - svsSettled);
        return { year: prevYear, column: col, svs: svsResult, svsOpen, svsSettled, undeclared: prevUndeclared, incomeTax: tax, exemptionLost: prevExemptionLost };
      })()
    : null;

  // ─── 4 Rücklage ───
  const items: ReserveItem[] = [];
  if (quartersOpen > 0) {
    const next = dueDates[quartersDue]!; // quartersOpen > 0
    items.push({
      id: 'svs-quarters',
      payee: 'svs',
      label: quartersOpen === 1 ? `${dueDates.length === 4 ? '4.' : 'Letztes'} Quartal ${year}` : `Restliche ${quartersOpen} Quartale ${year}`,
      note: `nächste fällig am ${fmt(next)}`,
      amount: round2(quartersOpen * quarterlyAmount),
    });
  }
  if (previous && Math.abs(previous.svsOpen) >= 1) {
    items.push({
      id: 'svs-previous',
      payee: 'svs',
      label: previous.undeclared ? `SVS-Beiträge ${prevYear}` : previous.svsOpen > 0 ? `Nachzahlung ${prevYear}` : `Gutschrift ${prevYear}`,
      note: previous.exemptionLost ? `SVS-Ausnahme fällt für ${prevYear} voraussichtlich weg${previous.svsSettled > 0 ? ', Rest nach deinen Zahlungen' : ''}` : previous.svsSettled > 0 ? 'Rest nach deinen Zahlungen' : `nach deinem Steuerbescheid ${prevYear}`,
      amount: previous.svsOpen,
    });
  }
  if (!svs.notInsured && Math.abs(svs.difference) >= 1) {
    items.push({
      id: 'svs-current',
      payee: 'svs',
      label: undeclared ? `SVS-Beiträge ${year}` : svs.difference > 0 ? `Nachzahlung ${year}` : `Gutschrift ${year}`,
      note: `nach deinem Steuerbescheid ${year}`,
      amount: svs.difference,
    });
  }
  const prepaymentsOpen = round2(prepaymentTotal - prepaymentPaid);
  if (prepaymentsOpen > 0) {
    items.push({
      id: 'est-prepayments',
      payee: 'finanzamt',
      label: `Vorauszahlungen ${year}`,
      note: `noch ${Math.round(prepaymentsOpen / prepaymentQuarterly)} × ${prepaymentQuarterly.toLocaleString('de-AT')} €`,
      amount: prepaymentsOpen,
    });
  }
  if (previous?.incomeTax && previous.incomeTax >= 1) {
    items.push({ id: 'est-previous', payee: 'finanzamt', label: `Einkommensteuer ${prevYear}`, note: `nach deinem Steuerbescheid ${prevYear}`, amount: previous.incomeTax });
  }
  items.push({
    id: 'est-current',
    payee: 'finanzamt',
    label: `Einkommensteuer ${year}`,
    note: prepaymentTotal > 0 ? 'Rest nach Vorauszahlungen' : `nach deinem Steuerbescheid ${year}`,
    amount: incomeTax.open,
  });
  const sumOf = (payee: Payee) => round2(items.filter((i) => i.payee === payee).reduce((s, i) => s + i.amount, 0));
  const reserve = { items, svs: sumOf('svs'), finanzamt: sumOf('finanzamt'), total: round2(sumOf('svs') + sumOf('finanzamt')) };

  // Was nach SVS und Steuer bleibt – nur mit echten Ausgaben aussagekräftig (nicht bei Pauschalierung)
  const remaining = pauschRate === null ? round2(full.revenue - full.expenses - svs.final.total - incomeTaxFull) : null;

  // ─── 5 Zeitplan ───
  const events: TimelineEvent[] = [];
  const g = String(year);
  dueDates.forEach((d, i) =>
    events.push({
      id: `svs-q${i}`,
      payee: 'svs',
      group: g,
      date: d,
      dateLabel: fmt(d),
      title: `SVS-Vorschreibung ${i + 1}. Quartal`,
      amount: quarterlyAmount,
      status: d < todayStart ? 'paid' : 'open',
      note: '',
    }),
  );
  if (prepaymentQuarterly > 0) {
    prepaymentDates.forEach((d, i) =>
      events.push({
        id: `est-q${i}`,
        payee: 'finanzamt',
        group: g,
        date: d,
        dateLabel: fmt(d),
        title: `Einkommensteuer-Vorauszahlung ${i + 1}. Quartal`,
        amount: prepaymentQuarterly,
        status: d < todayStart ? 'paid' : 'open',
        note: '',
      }),
    );
  }
  // innerhalb des Jahres nach Datum sortieren und den nächsten offenen Termin markieren
  events.sort((a, b) => (a.date?.getTime() ?? 0) - (b.date?.getTime() ?? 0));
  const nextOpen = events.find((e) => e.status === 'open');
  if (nextOpen) nextOpen.status = 'next';

  if (previous) {
    const gp = `Offen aus ${prevYear}`;
    events.push({
      id: 'prev-assessment',
      payee: 'finanzamt',
      group: gp,
      date: null,
      dateLabel: 'demnächst',
      title: `Steuerbescheid ${prevYear}`,
      amount: null,
      status: 'info',
      note: `Kommt nach deiner Steuererklärung ${prevYear}. Danach meldet das Finanzamt deine Einkünfte automatisch an die SVS.`,
    });
    if (previous.incomeTax && previous.incomeTax >= 1) {
      events.push({ id: 'prev-est', payee: 'finanzamt', group: gp, date: null, dateLabel: '1 Monat danach', title: `Einkommensteuer ${prevYear}`, amount: previous.incomeTax, status: 'estimate', note: 'Fällig einen Monat nach dem Bescheid.' });
    }
    if (Math.abs(previous.svsOpen) >= 1) {
      events.push({
        id: 'prev-svs',
        payee: 'svs',
        group: gp,
        date: null,
        dateLabel: 'danach',
        title: previous.undeclared ? `SVS-Beiträge ${prevYear}${previous.svsSettled > 0 ? ' (Rest)' : ''}` : previous.svsOpen > 0 ? `SVS-Nachzahlung ${prevYear}${previous.svsSettled > 0 ? ' (Rest)' : ''}` : `SVS-Gutschrift ${prevYear}`,
        amount: previous.svsOpen,
        status: 'estimate',
        note: previous.undeclared && previous.svsSettled > 0
          ? 'Rest nach deinen Zahlungen.'
          : previous.undeclared
          ? `Der ganze Jahresbeitrag, weil für ${prevYear} keine Zahlung erfasst ist. Melde dich spätestens 8 Wochen nach dem Bescheid bei der SVS, sonst kommt ein Zuschlag dazu.`
          : `${previous.exemptionLost ? `Dein Gewinn oder Umsatz ${prevYear} lag über der Grenze für die SVS-Ausnahme. Die SVS verrechnet dann die vollen Beiträge nach. ` : ''}${settlementNote(previous.svsOpen, prevSvsYear)}`,
      });
    }
  }

  const gn = String(year + 1);
  events.push({
    id: 'tax-return',
    payee: 'finanzamt',
    group: gn,
    date: new Date(year + 1, TAX_RETURN_DEADLINE.month - 1, TAX_RETURN_DEADLINE.day),
    dateLabel: fmt(new Date(year + 1, TAX_RETURN_DEADLINE.month - 1, TAX_RETURN_DEADLINE.day)),
    title: `Steuererklärung ${year} abgeben`,
    amount: null,
    status: 'info',
    note: 'Frist über FinanzOnline. Mit Steuerberatung gilt meist eine längere Frist.',
  });
  events.push({
    id: 'est-current',
    payee: 'finanzamt',
    group: gn,
    date: null,
    dateLabel: `ca. Sommer ${year + 1}`,
    title: prepaymentTotal > 0 ? `Einkommensteuer ${year} (Rest)` : `Einkommensteuer ${year}`,
    amount: incomeTax.open,
    status: 'estimate',
    note: 'Fällig einen Monat nach deinem Steuerbescheid.',
  });
  if (!svs.notInsured && Math.abs(svs.difference) >= 1) {
    events.push({
      id: 'svs-current',
      payee: 'svs',
      group: gn,
      date: null,
      dateLabel: 'danach',
      title: undeclared ? `SVS-Beiträge ${year}` : svs.difference > 0 ? `SVS-Nachzahlung ${year}` : `SVS-Gutschrift ${year}`,
      amount: svs.difference,
      status: 'estimate',
      note: undeclared
        ? 'Der ganze Jahresbeitrag, weil noch nichts eingetragen oder bezahlt ist. Meldest du dich vorher bei der SVS, zahlst du in Quartalen.'
        : `Die SVS rechnet ${year} mit deinen echten Einkünften nach. ${settlementNote(svs.difference, svsYear)}`,
    });
  }
  const nextSvsYear = svsYear + 1;
  // Ausnahme weggefallen und laut Brief schon volle Beiträge: deutlich mehr als die Unfallversicherung allein
  const billedInFull = exemptionLost && prescription !== null && prescription > (svsValues(year).accidentFixed / 4) * 1.5;
  const outlook =
    svs.notInsured && !options.exempt
      ? `Liegen deine Einkünfte ${year + 1} über der Versicherungsgrenze, melde das der SVS. Dann bist du versichert und zahlst Beiträge.`
      : undeclared
        ? 'Sobald die SVS von deinen Einkünften weiß, schreibt sie dir jedes Quartal Beiträge vor.'
        : exemptRequested && !billedInFull
          ? `Solange die SVS dich als ausgenommen führt, zahlst du auch ${year + 1} nur die Unfallversicherung.${exemptionLost ? ' Die vollen Beiträge kommen erst im Nachhinein.' : ''}`
          : nextSvsYear <= 3
            ? `${year + 1} ist dein ${nextSvsYear}. Jahr: Die SVS verrechnet vorläufig weiter den Mindestbeitrag.`
            : nextSvsYear === 4
              ? `${year + 1} ist dein 4. Jahr: Ab jetzt rechnet die SVS vorläufig mit deinen Einkünften von vor drei Jahren statt mit dem Mindestbeitrag. Die Quartale werden höher, Nachzahlungen dafür kleiner.`
              : `Die SVS rechnet ${year + 1} vorläufig mit deinen Einkünften ${year - 2}.`;
  const prepaymentOutlook =
    prepaymentQuarterly === 0 && incomeTaxFull >= 1
      ? ` Nach deinem Steuerbescheid ${year} verlangt das Finanzamt Einkommensteuer-Vorauszahlungen, ca. ${Math.round(incomeTaxFull / 4).toLocaleString('de-AT')} € pro Quartal.`
      : prepaymentQuarterly > 0
        ? ' Die Vorauszahlungen passt das Finanzamt nach jedem Bescheid an.'
        : '';
  events.push({ id: 'outlook', payee: null, group: gn, date: null, dateLabel: `${year + 1} laufend`, title: `Was sich ${year + 1} ändert`, amount: null, status: 'info', note: outlook + prepaymentOutlook });

  // ─── Hinweise (Umsatzgrenze, Fälligkeit, Ausnahme). Phasen-Hinweise ersetzt der Zeitplan. ───
  const alerts: AppAlert[] = getSVSAlerts({
    annualRevenue: current.revenueGross,
    isKleinunternehmer: input.isKleinunternehmer,
    phase,
    quarterlyAmount,
    exemptionLost,
    billedInFull,
    today,
  }).filter((a) => !a.id.startsWith('phase-') && ((isInsured && !undeclared) || a.id !== 'svs-due'));

  // Im Folgejahr gibt es immer vier Fälligkeiten (ohne Anmeldedatum wird nichts gefiltert)
  // Nicht versichert oder der SVS nicht bekannt: Es kommt keine Vorschreibung
  const nextDue = !isInsured || undeclared ? null : dueDates.find((d) => d >= todayStart) ?? svsDueDates(year + 1, null)[0]!;
  // Liegt sie im Folgejahr, gelten dessen Werte (z. B. Unfallversicherung) – außer die Vorschreibung ist bekannt
  // Ohne businessType: Wer hier ankommt, ist versichert – die Versicherungsgrenze darf den Mindestbeitrag nicht auf 0 setzen
  const nextDueAmount =
    nextDue === null
      ? null
      : (prescription ??
        (nextDue.getFullYear() === year
          ? quarterlyAmount
          : round2(calculateSVSContributions(provisionalBasisAnnual, { exempt: exemptRequested, year: year + 1 }).total / 4)));

  return {
    year,
    svsYear,
    phase,
    monthsElapsed: months,
    insuredMonths: insured,
    pauschRate,
    revenue: { projected: revenueProjected, expected: revenueExpected, estimated: revenueEstimated },
    recurring: { upcomingCount: current.recurring?.upcomingCount ?? 0, upcomingAmount: current.recurring?.upcomingAmount ?? 0 },
    ytd,
    full,
    averageTaxRate,
    svs: {
      ...svs,
      exempt: !!options.exempt,
      quarterlyAmount,
      prescriptionKnown: prescription !== null,
      belowMinimum,
      undeclared,
      provisionalReason,
      quartersDue,
      quartersOpen,
      paidYtd: svsPaidYtd,
      unrecorded: svsUnrecorded,
      extraPaid,
      nextDue,
      nextDueAmount,
    },
    incomeTax,
    previous,
    reserve,
    remaining,
    timeline: events,
    alerts,
    exemptionLost,
    billedInFull,
  };
}

export type SvsTrackerModel = ReturnType<typeof buildSvsTracker>;
