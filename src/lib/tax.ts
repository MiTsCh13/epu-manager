// Österreichische Einkommensteuer- und Umsatzsteuer-Logik
import {
  KLEINBETRAGSRECHNUNG_LIMIT,
  RECIPIENT_UID_REQUIRED_ABOVE,
  VAT_RATES,
} from '@/constants/tax2026';
import { svsValues, taxValues } from '@/constants/yearValues';
import type { LineItem, VatRate } from '@/types';
import { round2 } from './money';

// ─── Einkommensteuer ────────────────────────────────────────

/** Einkommensteuer nach dem Tarif des Jahres (§ 33 EStG) auf das zu versteuernde Einkommen. */
export function calculateIncomeTax(taxableIncome: number, year: number): number {
  let tax = 0;
  let lower = 0;
  for (const { upTo, rate } of taxValues(year).incomeTaxBrackets) {
    if (taxableIncome <= lower) break;
    tax += (Math.min(taxableIncome, upTo) - lower) * rate;
    lower = upTo;
  }
  return round2(tax);
}

/**
 * Einkommensteuer, die durch die Selbstständigkeit dazukommt: Steuer auf alles minus Steuer auf die anderen
 * Einkünfte allein (Gehalt/Pension sind über die Lohnsteuer schon versteuert). Vereinfacht, ohne Absetzbeträge.
 */
export function calculateAdditionalIncomeTax(taxableIncome: number, otherIncome: number, year: number): number {
  const other = Math.max(otherIncome, 0);
  return round2(Math.max(0, calculateIncomeTax(taxableIncome + other, year) - calculateIncomeTax(other, year)));
}

// ─── Umsatzsteuer ───────────────────────────────────────────

export function isValidVatRate(rate: number): rate is VatRate {
  return (VAT_RATES as readonly number[]).includes(rate);
}

export function calculateVat(net: number, rate: VatRate): { net: number; vat: number; gross: number } {
  const vat = round2((net * rate) / 100);
  return { net: round2(net), vat, gross: round2(net + vat) };
}

export function calculateLineItemTotal(quantity: number, unitPrice: number): number {
  return round2(quantity * unitPrice);
}

export function calculateInvoiceTotals(params: {
  lineItems: Pick<LineItem, 'quantity' | 'unit_price'>[];
  vatRate: VatRate;
  isKleinunternehmer: boolean;
}): { subtotal: number; vatRate: VatRate; vatAmount: number; total: number } {
  const subtotal = round2(
    params.lineItems.reduce((sum, li) => sum + calculateLineItemTotal(li.quantity, li.unit_price), 0),
  );
  // Kleinunternehmer dürfen keine USt ausweisen
  const vatRate: VatRate = params.isKleinunternehmer ? 0 : params.vatRate;
  const { vat, gross } = calculateVat(subtotal, vatRate);
  return { subtotal, vatRate, vatAmount: vat, total: gross };
}

// ─── Kleinunternehmergrenze ─────────────────────────────────

export type KleinunternehmerStatus = 'ok' | 'approaching' | 'tolerance' | 'exceeded';

export function getKleinunternehmerStatus(annualRevenue: number, year: number): KleinunternehmerStatus {
  const values = svsValues(year);
  if (annualRevenue > values.kleinunternehmerToleranceLimit) return 'exceeded';
  if (annualRevenue > values.kleinunternehmerThreshold) return 'tolerance';
  if (annualRevenue > values.kleinunternehmerWarningThreshold) return 'approaching';
  return 'ok';
}

// ─── § 11 UStG Pflichtangaben ───────────────────────────────

export interface InvoiceParty {
  name?: string | null;
  address?: string | null;
  zip_code?: string | null;
  city?: string | null;
  uid_number?: string | null;
  country?: string | null; // ISO-Code, leer = Österreich
}

export interface UStG11Input {
  issuer: InvoiceParty & { iban?: string | null; isKleinunternehmer: boolean };
  recipient: InvoiceParty | null;
  invoiceNumber: string;
  invoiceDate: string | null;
  serviceDate: string | null; // Tag der Lieferung bzw. Beginn des Leistungszeitraums
  lineItems: Pick<LineItem, 'description' | 'quantity'>[];
  total: number;
}

const hasText = (v: string | null | undefined): boolean => !!v && v.trim().length > 0;
const hasAddress = (p: InvoiceParty): boolean => hasText(p.address) && hasText(p.zip_code) && hasText(p.city);

/**
 * Vereinfachte Rechnung für Kleinunternehmer bei jedem Betrag (§ 11 Abs. 6 UStG, seit 2025). Bei Kunden im Ausland
 * bleibt Klaro bei den vollen Angaben, weil die Vereinfachung im übrigen EU-Gebiet ausgeschlossen sein kann.
 */
export function isSimplifiedForKleinunternehmer(isKleinunternehmer: boolean, recipientCountry?: string | null): boolean {
  return isKleinunternehmer && (recipientCountry || 'AT') === 'AT';
}

/**
 * Prüft die Pflichtangaben nach § 11 UStG (plus IBAN als Klaro-Pflichtfeld).
 * Kleinbetragsrechnungen (≤ 400 € brutto) und Rechnungen von Kleinunternehmern brauchen keine Empfängerangaben und keine UID.
 */
export function validateInvoiceUStG11(input: UStG11Input): {
  valid: boolean;
  errors: string[];
  warnings: string[];
} {
  const errors: string[] = [];
  const warnings: string[] = [];
  const isSimplified =
    input.total <= KLEINBETRAGSRECHNUNG_LIMIT ||
    isSimplifiedForKleinunternehmer(input.issuer.isKleinunternehmer, input.recipient?.country);

  if (!hasText(input.issuer.name)) errors.push('Dein Name bzw. Firmenname fehlt.');
  if (!hasAddress(input.issuer)) errors.push('Deine vollständige Anschrift fehlt.');

  if (!isSimplified) {
    if (!input.recipient || !hasText(input.recipient.name)) errors.push('Name des Kunden fehlt.');
    if (!input.recipient || !hasAddress(input.recipient)) errors.push('Vollständige Anschrift des Kunden fehlt.');
    if (!input.issuer.isKleinunternehmer && !hasText(input.issuer.uid_number)) {
      errors.push('Deine UID-Nummer fehlt (Pflicht für USt-pflichtige Rechnungen über 400 €).');
    }
    if (input.total > RECIPIENT_UID_REQUIRED_ABOVE && !hasText(input.recipient?.uid_number)) {
      warnings.push('Bei Rechnungen über 10.000 € an Unternehmen ist die UID-Nummer des Kunden Pflicht.');
    }
  }

  if (!hasText(input.invoiceNumber)) errors.push('Rechnungsnummer fehlt.');
  if (!hasText(input.invoiceDate)) errors.push('Rechnungsdatum fehlt.');
  if (!hasText(input.serviceDate)) errors.push('Leistungsdatum bzw. Leistungszeitraum fehlt.');
  if (input.lineItems.length === 0) errors.push('Mindestens eine Position ist erforderlich.');
  if (input.lineItems.some((li) => !hasText(li.description))) errors.push('Jede Position braucht eine Bezeichnung.');
  if (input.lineItems.some((li) => !(li.quantity > 0))) errors.push('Jede Position braucht eine Menge größer 0.');
  if (!hasText(input.issuer.iban)) errors.push('IBAN fehlt – ohne sie kann dein Kunde nicht überweisen.');

  return { valid: errors.length === 0, errors, warnings };
}
