// Jahr der SVS-Vorschreibung: Der eingetragene Betrag gilt weiter, bis er geändert wird. Nach dem Jahreswechsel
// fragt Klaro deshalb nach, ob er noch stimmt.
import type { ProfileUpdate } from '@/types';

/** Seit diesem Jahr speichert Klaro das Jahr mit. Bis einschließlich dieses Jahres ist ein fehlendes Jahr unauffällig. */
const YEAR_STORED_SINCE = 2026;

/** Betrag immer zusammen mit dem Jahr speichern, für das er gilt. */
export const prescriptionPatch = (amount: number | null, year: number) =>
  ({
    svs_quarterly_prescription: amount,
    svs_quarterly_prescription_year: amount === null ? null : year,
  }) satisfies ProfileUpdate;

/** `outdated`: Betrag ist von einem früheren Jahr · `unknown`: eingetragen, bevor Klaro das Jahr gespeichert hat */
export type PrescriptionCheck = 'outdated' | 'unknown' | null;

export function checkPrescriptionYear(savedYear: number | null | undefined, year: number): PrescriptionCheck {
  if (savedYear == null) return year > YEAR_STORED_SINCE ? 'unknown' : null;
  return savedYear < year ? 'outdated' : null;
}
