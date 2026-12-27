// SVS-Berechnungslogik (GSVG/FSVG). Alle Werte kommen je Kalenderjahr aus src/constants/yearValues.ts.
//
// Grundprinzip: Die SVS schreibt zunächst vorläufige Beiträge vor. Sobald der
// Einkommensteuerbescheid vorliegt, wird nachbemessen – die Differenz wird nachverrechnet.
// Neugründer zahlen in den ersten 3 Jahren vorläufig nur auf Basis der Mindestbeitragsgrundlage.
// Gewerbetreibende (WKO-Mitglieder): In den ersten 2 Jahren ist die Krankenversicherung endgültig
// auf Mindestbasis (keine KV-Nachbemessung). Bei Neuen Selbstständigen wird die KV ab Jahr 1
// nachbemessen (SVS). Die Selbständigenvorsorge wird nie nachbemessen (WKO).
// Endgültige Basis = Einkünfte laut Steuerbescheid (nach Grundfreibetrag)
//                    + im Jahr vorgeschriebene PV- und KV-Beiträge (Hinzurechnung).
import { hasValuesFor, LATEST_VALUES_YEAR, svsValues } from '@/constants/yearValues';
import type { AlertUrgency, AppAlert, BusinessType } from '@/types';
import { formatEuro, round2 } from './money';
import { calculateGrundfreibetrag } from './profit';
import { calculateAdditionalIncomeTax } from './tax';

export type SVSPhase = 'year1_2' | 'year3' | 'year4plus';

const minBasisAnnual = (year: number) => round2(svsValues(year).minBasisMonthly * 12);
const maxBasisAnnual = (year: number) => round2(svsValues(year).maxBasisMonthly * 12);

export interface SVSOptions {
  businessType?: BusinessType;
  exempt?: boolean; // Kleinstunternehmer-Ausnahme (nur UV-Beitrag)
}

// ─── Phase ──────────────────────────────────────────────────

/** Kalenderjahr der Pflichtversicherung (Anmeldejahr = Jahr 1). */
export function getSVSYear(registrationDate: Date, today: Date = new Date()): number {
  return Math.max(1, today.getFullYear() - registrationDate.getFullYear() + 1);
}

export function getSVSPhase(registrationDate: Date, today: Date = new Date()): SVSPhase {
  return phaseOfYear(getSVSYear(registrationDate, today));
}

/** Phase eines Versicherungsjahres (Anmeldejahr = 1). */
export function phaseOfYear(year: number): SVSPhase {
  if (year <= 2) return 'year1_2'; // Mindestbeiträge, KV-Nachbemessung nur bei Neuen Selbstständigen
  if (year === 3) return 'year3'; // Erste Nachbemessung (für Jahr 1) trifft ein
  return 'year4plus'; // Volle Nachbemessung KV + PV
}

/**
 * Bleibt die KV endgültig beim Mindestbeitrag?
 * Nur für Gewerbetreibende (WKO-Mitglieder) in Jahr 1–2 – Neue Selbstständige werden ab Jahr 1 nachbemessen.
 */
export function isKvFixed(phase: SVSPhase, businessType?: BusinessType): boolean {
  return phase === 'year1_2' && businessType !== 'neue_selbstaendige';
}

// ─── Beiträge ───────────────────────────────────────────────

/**
 * Beitragsgrundlage = steuerlicher Gewinn + im Jahr vorgeschriebene SVS-Beiträge (Hinzurechnung).
 * Die SVS-Beiträge mindern zwar den Gewinn, aber nicht die Berechnungsbasis der SVS.
 */
export function calculateBeitragsgrundlage(netProfit: number, prescribedSvsContributions: number): number {
  return round2(netProfit + prescribedSvsContributions);
}

function clampBasis(annualBasis: number, year: number): number {
  return Math.min(Math.max(annualBasis, minBasisAnnual(year)), maxBasisAnnual(year));
}

/**
 * Jahresbeiträge eines Kalenderjahres für eine Beitragsgrundlage (≈ Gewinn vor SVS).
 * Unterhalb der Mindestbasis gilt die Mindestbasis, oberhalb der Höchstbasis wird gedeckelt.
 */
export function calculateSVSContributions(
  annualProfit: number,
  options: SVSOptions & { year: number },
): {
  health: number; // KV-Beitrag
  pension: number; // PV-Beitrag
  provision: number; // Selbständigenvorsorge
  accident: number; // UV-Fixbetrag
  total: number; // Gesamt
  basisGrundlage: number; // Verwendete Beitragsgrundlage
} {
  const values = svsValues(options.year);
  const { health, pension, provision } = values.rates;
  // Neue Selbstständige unter der Versicherungsgrenze sind nicht pflichtversichert
  if (isBelowInsuranceThreshold(annualProfit, options.year, options.businessType)) {
    return { health: 0, pension: 0, provision: 0, accident: 0, total: 0, basisGrundlage: 0 };
  }
  // Kleinstunternehmer-Ausnahme: nur Unfallversicherung
  if (options.exempt) {
    const accident = values.accidentFixed;
    return { health: 0, pension: 0, provision: 0, accident, total: accident, basisGrundlage: 0 };
  }

  const basis = clampBasis(annualProfit, options.year);
  const h = round2(basis * health);
  const p = round2(basis * pension);
  const s = round2(basis * provision);
  const accident = values.accidentFixed;
  return {
    health: h,
    pension: p,
    provision: s,
    accident,
    total: round2(h + p + s + accident),
    basisGrundlage: round2(basis),
  };
}

// ─── Hochrechnung ───────────────────────────────────────────

export function projectAnnualProfit(params: {
  currentProfit: number; // Gewinn YTD
  monthsElapsed: number; // Vergangene Monate im Jahr (Bruchteile erlaubt)
}): {
  projected: number; // Hochgerechneter Jahresgewinn
  low: number; // Konservative Schätzung (×0.85)
  high: number; // Optimistische Schätzung (×1.15)
} {
  const months = Math.min(Math.max(params.monthsElapsed, 0), 12);
  // Ohne vergangene Zeit ist keine Hochrechnung möglich → aktueller Stand
  const projected = months === 0 ? params.currentProfit : (params.currentProfit / months) * 12;
  return {
    projected: round2(projected),
    low: round2(projected * 0.85),
    high: round2(projected * 1.15),
  };
}

// ─── Rücklagen-Empfehlung ───────────────────────────────────

/**
 * Wie viel für SVS + Einkommensteuer des Jahres zurückgelegt werden sollte.
 * `projectedProfit` = hochgerechneter Jahresgewinn vor SVS.
 * Die Einkommensteuer ist vereinfacht: Gewinn − SVS − Grundfreibetrag, Tarif des Jahres, ohne Absetzbeträge.
 * Andere Einkünfte (Gehalt/Pension) erhöhen den Steuersatz: gerechnet wird nur die zusätzliche Steuer.
 */
export function calculateReserveRecommendation(
  projectedProfit: number,
  options: SVSOptions & { year: number; projectedRevenue?: number; otherIncome?: number },
): {
  svsAmount: number; // Zurücklegen für SVS
  incomeTaxAmount: number; // Zurücklegen für Einkommensteuer (vereinfacht)
  totalReserve: number; // Gesamt empfohlene Rücklage
  perInvoiceRate: number; // Anteil pro Einnahme (0–1, auf ganze Prozent aufgerundet)
} {
  const svsAmount = calculateSVSContributions(projectedProfit, options).total;
  const profitAfterSvs = projectedProfit - svsAmount;
  const taxable = profitAfterSvs - calculateGrundfreibetrag(profitAfterSvs);
  const incomeTaxAmount = calculateAdditionalIncomeTax(taxable, options.otherIncome ?? 0, options.year);
  const totalReserve = round2(svsAmount + incomeTaxAmount);

  // Bezug: Einnahmen (falls bekannt), sonst Gewinn – beides auf ganze Prozent aufgerundet
  const base = options.projectedRevenue ?? projectedProfit;
  const perInvoiceRate = base > 0 ? Math.min(Math.ceil((totalReserve / base) * 100) / 100, 1) : 0;

  return { svsAmount, incomeTaxAmount, totalReserve, perInvoiceRate };
}

// ─── Nachzahlung ────────────────────────────────────────────

/**
 * Vorläufige Beitragsgrundlage, nach der die SVS aktuell vorschreibt.
 * Neugründer (Jahr 1–3): Mindestbasis. Danach vereinfacht: Gewinn des Vorjahres
 * (tatsächlich: letzter Einkommensteuerbescheid, aufgewertet).
 */
export function getVorlaeufigeBeitragsgrundlage(phase: SVSPhase, previousYearProfit: number | undefined, year: number): number {
  if (phase !== 'year4plus' || previousYearProfit === undefined) return minBasisAnnual(year);
  return round2(clampBasis(previousYearProfit, year));
}

/**
 * Vorläufige Beitragsgrundlage aus dem Betrag der aktuellen SVS-Quartalsvorschreibung zurückrechnen
 * (Quartal × 4 − UV) / Beitragssatz. Genauer als jede Schätzung, weil es die echte Vorschreibung ist.
 */
export function basisFromQuarterlyPrescription(quarterlyAmount: number, year: number): number {
  const { accidentFixed, rates } = svsValues(year);
  const annual = Math.max(quarterlyAmount * 4 - accidentFixed, 0);
  return round2(clampBasis(annual / (rates.health + rates.pension + rates.provision), year));
}

/** Vorläufige Quartalsvorschreibung (inkl. UV). */
export function calculateQuarterlyPrescription(
  phase: SVSPhase,
  previousYearProfit: number | undefined,
  options: SVSOptions & { year: number },
): number {
  const basis = getVorlaeufigeBeitragsgrundlage(phase, previousYearProfit, options.year);
  return round2(calculateSVSContributions(basis, options).total / 4);
}

export function getNachzahlungsWarning(params: {
  year: number; // Kalenderjahr, dessen Werte gelten
  phase: SVSPhase;
  projectedProfit: number;
  previousYearProfit?: number; // Gewinn aus Vorjahr (für Nachbemessungs-Schätzung)
  provisionalBasis?: number; // bekannte vorläufige Basis (z. B. aus der Vorschreibung) – hat Vorrang
  businessType?: BusinessType;
}): {
  hasWarning: boolean;
  estimatedNachzahlung: number;
  message: string;
  urgency: AlertUrgency;
} {
  const { phase, projectedProfit } = params;
  const values = svsValues(params.year);
  const { health, pension } = values.rates;
  const finalBasis = clampBasis(projectedProfit, params.year);
  const provisionalBasis = params.provisionalBasis ?? getVorlaeufigeBeitragsgrundlage(phase, params.previousYearProfit, params.year);
  // Selbständigenvorsorge wird nie nachbemessen; Gewerbetreibende Jahr 1–2: auch KV bleibt auf Mindestbasis
  const rate = isKvFixed(phase, params.businessType) ? pension : pension + health;
  const estimatedNachzahlung = round2(Math.max(0, finalBasis - provisionalBasis) * rate);

  if (estimatedNachzahlung === 0) {
    return {
      hasWarning: false,
      estimatedNachzahlung: 0,
      message: 'Nach aktuellem Stand ist keine SVS-Nachzahlung für dieses Jahr zu erwarten.',
      urgency: 'info',
    };
  }

  const amount = formatEuro(estimatedNachzahlung, true);
  const profit = formatEuro(projectedProfit, true);
  const basis = formatEuro(finalBasis, true);
  const base = `Dein Jahresgewinn liegt voraussichtlich bei ${profit}. Die SVS wird deinen Beitrag auf Basis ${basis} nachbemessen. Erwartete Nachzahlung: ${amount}.`;

  const urgency: AlertUrgency =
    estimatedNachzahlung >= values.nachzahlungCriticalAmount ? 'critical' : phase === 'year1_2' ? 'info' : 'warning';
  const timing =
    phase === 'year1_2'
      ? ' Die Nachzahlung kommt erst, wenn dein Einkommensteuerbescheid vorliegt – meist 2 bis 3 Jahre später. Leg das Geld jetzt schon zur Seite.'
      : ' Stelle sicher, dass du genug zurückgelegt hast.';

  return { hasWarning: true, estimatedNachzahlung, message: base + timing, urgency };
}

// ─── Vorläufig vs. endgültig (ein Kalenderjahr) ─────────────

/**
 * Neue Selbstständige: Liegen die Einkünfte unter der Versicherungsgrenze?
 * Dann besteht keine Pflichtversicherung – außer mit Überschreitungserklärung (§ 4 Abs 1 Z 5 GSVG).
 * Die Grenze ist ein Jahresbetrag und wird im Anmeldejahr nicht gekürzt.
 * `einkuenfteBeforeSvs`: Einkünfte ohne SVS-Abzug – sonst hinge das Ergebnis von sich selbst ab.
 */
export function isBelowInsuranceThreshold(einkuenfteBeforeSvs: number, year: number, businessType?: BusinessType | null): boolean {
  return businessType === 'neue_selbstaendige' && einkuenfteBeforeSvs <= svsValues(year).registrationThreshold;
}

export interface SvsAmounts {
  pv: number;
  kv: number;
  sv: number; // Selbständigenvorsorge
  uv: number; // Unfallversicherung
  total: number;
}

export interface SvsYearResult {
  provisional: SvsAmounts; // vorläufig verrechnet (Quartalsvorschreibungen)
  final: SvsAmounts; // endgültig nach dem Steuerbescheid
  hinzurechnung: number; // wieder dazugezählte PV- und KV-Beiträge
  basisRaw: number; // Einkünfte + Hinzurechnung, vor Mindest-/Höchstgrenze
  basis: number; // endgültige Beitragsgrundlage (Jahr)
  minBasis: number;
  maxBasis: number;
  difference: number; // > 0 Nachzahlung, < 0 Gutschrift
  notInsured: boolean; // nicht pflichtversichert: Neue Selbstständige unter der Versicherungsgrenze bzw. Ausnahme
  kvFixed: boolean; // KV bleibt beim Mindestbeitrag (Gewerbetreibende Jahr 1–2)
}

const amounts = (pv: number, kv: number, sv: number, uv: number): SvsAmounts => ({
  pv: round2(pv),
  kv: round2(kv),
  sv: round2(sv),
  uv: round2(uv),
  total: round2(pv + kv + sv + uv),
});

/**
 * SVS eines Kalenderjahres: vorläufig verrechnet vs. endgültig nach dem Steuerbescheid.
 * - `year`: Kalenderjahr, dessen Beitragssätze und Grenzen gelten
 * - `einkuenfte`: Einkünfte laut Steuerbescheid (Gewinn nach SVS und Grundfreibetrag)
 * - `provisionalBasis`: vorläufige Beitragsgrundlage fürs ganze Jahr (bzw. die versicherten Monate)
 * - `extraPrescribed`: im Jahr zusätzlich vorgeschriebene Nachzahlungen für Vorjahre (zählen zur Hinzurechnung)
 * - `prescribed`: tatsächlich vorgeschrieben, wenn weniger als die vollen vorläufigen Beiträge – z. B. nur die
 *   Unfallversicherung, wenn die Kleinstunternehmer-Ausnahme im Nachhinein wegfällt (§ 4 Abs. 1 Z 7 GSVG).
 *   0 = gar nichts vorgeschrieben (Versicherung erst im Nachhinein festgestellt): Der ganze Beitrag ist offen.
 * - `months`: versicherte Monate im Jahr (Anmeldejahr anteilig)
 * - `svsYear`: Kalenderjahr der Versicherung (Anmeldejahr = 1) – Gewerbetreibende: in Jahr 1–2 bleibt die KV beim Mindestbeitrag
 * - `insured`: nur Neue Selbstständige – steht schon fest, ob die Person versichert ist (siehe `isBelowInsuranceThreshold`)?
 *   Bei `false` schreibt die SVS nichts vor. Ohne Angabe entscheidet die Basis inkl. Hinzurechnung.
 */
export function calculateSvsYear(params: {
  year: number;
  einkuenfte: number;
  provisionalBasis: number;
  extraPrescribed?: number;
  prescribed?: number;
  months?: number;
  svsYear: number;
  insured?: boolean;
  options?: SVSOptions;
}): SvsYearResult {
  const values = svsValues(params.year);
  const { health, pension, provision } = values.rates;
  const months = params.months ?? 12;
  const minBasis = round2(values.minBasisMonthly * months);
  const maxBasis = round2(values.maxBasisMonthly * months);
  const uv = (values.accidentFixed * months) / 12;
  const B0 = Math.min(Math.max(params.provisionalBasis, minBasis), maxBasis);
  const kvFixed = isKvFixed(phaseOfYear(params.svsYear), params.options?.businessType);

  if (params.options?.exempt) {
    const onlyUv = amounts(0, 0, 0, uv);
    return { provisional: onlyUv, final: onlyUv, hinzurechnung: 0, basisRaw: 0, basis: 0, minBasis, maxBasis, difference: 0, notInsured: true, kvFixed };
  }

  const none = amounts(0, 0, 0, 0);
  const isNs = params.options?.businessType === 'neue_selbstaendige';
  if (isNs && params.insured === false) {
    const extra = round2(params.extraPrescribed ?? 0);
    return { provisional: none, final: none, hinzurechnung: extra, basisRaw: round2(params.einkuenfte + extra), basis: 0, minBasis, maxBasis, difference: 0, notInsured: true, kvFixed };
  }

  const regular = amounts(B0 * pension, B0 * health, B0 * provision, uv);
  // Anteil der Beiträge über der Unfallversicherung, der schon vorgeschrieben ist (1 = alles)
  const aboveUv = regular.total - regular.uv;
  const share = params.prescribed === undefined || aboveUv <= 0 ? 1 : Math.min(Math.max((params.prescribed - regular.uv) / aboveUv, 0), 1);
  const provisional =
    params.prescribed === 0 ? none : share === 1 ? regular : amounts(B0 * pension * share, B0 * health * share, B0 * provision * share, uv);
  const hinzurechnung = round2(provisional.pv + provisional.kv + (params.extraPrescribed ?? 0));
  const basisRaw = round2(params.einkuenfte + hinzurechnung);
  const notInsured = isNs && !(params.insured ?? basisRaw > values.registrationThreshold);
  const basis = round2(Math.min(Math.max(basisRaw, minBasis), maxBasis));
  const final = notInsured ? none : amounts(basis * pension, kvFixed ? regular.kv : basis * health, regular.sv, uv);

  return {
    provisional,
    final,
    hinzurechnung,
    basisRaw,
    basis: notInsured ? 0 : basis,
    minBasis,
    maxBasis,
    difference: round2(final.total - provisional.total),
    notInsured,
    kvFixed,
  };
}

// ─── Fälligkeiten & Alerts ──────────────────────────────────

/** Nächste Quartalsfälligkeit (letzter Tag von Feb/Mai/Aug/Nov) ab `today` (inklusive). */
export function getNextSVSDueDate(today: Date = new Date()): Date {
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  for (const year of [start.getFullYear(), start.getFullYear() + 1]) {
    for (const month of svsValues(year).quarterlyDueMonths) {
      const due = new Date(year, month, 0); // Tag 0 des Folgemonats = letzter Tag des Monats
      if (due >= start) return due;
    }
  }
  /* v8 ignore next */
  throw new Error('Keine SVS-Fälligkeit gefunden');
}

const DAY_MS = 24 * 60 * 60 * 1000;

export function getSVSAlerts(params: {
  annualRevenue: number;
  isKleinunternehmer: boolean;
  phase: SVSPhase;
  quarterlyAmount: number;
  /** Ausnahme beantragt, aber Gewinn oder Umsatz liegen voraussichtlich über der Grenze */
  exemptionLost?: boolean;
  /** … und die SVS schreibt laut eingetragenem Brief schon volle Beiträge vor */
  billedInFull?: boolean;
  today?: Date;
}): AppAlert[] {
  const alerts: AppAlert[] = [];
  const today = params.today ?? new Date();
  const year = today.getFullYear();
  const values = svsValues(year);

  if (!hasValuesFor(year)) {
    alerts.push({
      id: 'values-outdated',
      urgency: 'warning',
      message: `Klaro kennt die SVS- und Steuerwerte für ${year} noch nicht und rechnet vorläufig mit den Werten von ${LATEST_VALUES_YEAR}. Die Beträge können sich noch ändern.`,
    });
  }

  if (params.exemptionLost && params.billedInFull) {
    alerts.push({
      id: 'exemption-lost',
      urgency: 'warning',
      message:
        'In den Einstellungen steht noch, dass du von der SVS-Pflichtversicherung ausgenommen bist. Die Vorschreibung, die du eingetragen hast, enthält aber schon volle Beiträge, und damit rechnet Klaro. Hat die SVS die Ausnahme beendet, stell das in den Einstellungen unter „Über dich & SVS“ um. Zahlst du weiterhin nur die Unfallversicherung, ändere den Betrag unter „Gewinn & Rücklagen“.',
    });
  } else if (params.exemptionLost) {
    alerts.push({
      id: 'exemption-lost',
      urgency: 'critical',
      message: `Du bist von der SVS-Pflichtversicherung ausgenommen – dein Gewinn (über ${formatEuro(values.registrationThreshold, true)}) oder Umsatz (über ${formatEuro(values.exemptionRevenueLimit, true)}) liegt aber voraussichtlich über der Grenze. Dann fällt die Ausnahme für das ganze Jahr weg und die SVS verrechnet die vollen Beiträge nach. Klaro rechnet deshalb mit vollen Beiträgen.`,
    });
  }

  if (params.isKleinunternehmer) {
    if (params.annualRevenue > values.kleinunternehmerToleranceLimit) {
      alerts.push({
        id: 'ku-exceeded',
        urgency: 'critical',
        message: `Dein Umsatz liegt über ${formatEuro(values.kleinunternehmerToleranceLimit, true)} (Kleinunternehmergrenze plus 10 % Toleranz). Ab der Rechnung, mit der du diese Grenze überschritten hast, musst du Umsatzsteuer verrechnen – auch für den Rest des Jahres. Diesen Wechsel mitten im Jahr bildet Klaro nicht ab, es rechnet weiter das ganze Jahr als Kleinunternehmer. Wende dich bitte an deine Steuerberatung: Du brauchst eine UID-Nummer, gibst ab dann Umsatzsteuer-Voranmeldungen ab, und die Rechnung, mit der du die Grenze überschritten hast, muss eventuell korrigiert werden.`,
      });
    } else if (params.annualRevenue > values.kleinunternehmerThreshold) {
      alerts.push({
        id: 'ku-tolerance',
        urgency: 'warning',
        message: `Du hast die Kleinunternehmergrenze (${formatEuro(values.kleinunternehmerThreshold, true)}) überschritten, liegst aber noch in der Toleranz von 10 %. Heuer bleibst du Kleinunternehmer, solange dein Umsatz nicht über ${formatEuro(values.kleinunternehmerToleranceLimit, true)} steigt. Ab nächstem Jahr musst du Umsatzsteuer verrechnen – stell das in den Einstellungen bei „Ab ${year + 1}“ um.`,
      });
    } else if (params.annualRevenue > values.kleinunternehmerWarningThreshold) {
      alerts.push({
        id: 'ku-approaching',
        urgency: 'warning',
        message: `Du näherst dich der Kleinunternehmergrenze (${formatEuro(values.kleinunternehmerThreshold, true)}). Überschreitest du sie um höchstens 10 % (bis ${formatEuro(values.kleinunternehmerToleranceLimit, true)}), bleibst du heuer noch Kleinunternehmer – ab nächstem Jahr müsstest du dann Umsatzsteuer verrechnen.`,
      });
    }
  }

  if (params.phase === 'year3') {
    alerts.push({
      id: 'phase-year3',
      urgency: 'warning',
      message:
        'Dieses Jahr kommt deine erste PV-Nachbemessung. Stelle sicher, dass du genug zurückgelegt hast.',
    });
  } else if (params.phase === 'year4plus') {
    alerts.push({
      id: 'phase-year4plus',
      urgency: 'warning',
      message: 'Du bist in der vollen Nachbemessungsphase. Prüfe deinen Rücklagentopf.',
    });
  }

  const due = getNextSVSDueDate(today);
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const daysUntilDue = Math.round((due.getTime() - start.getTime()) / DAY_MS);
  if (daysUntilDue <= values.dueReminderDays) {
    alerts.push({
      id: 'svs-due',
      urgency: 'info',
      message: `Deine SVS-Quartalsvorschreibung (ca. ${formatEuro(params.quarterlyAmount, true)}) ist am ${due.toLocaleDateString('de-AT')} fällig.`,
    });
  }

  return alerts;
}
