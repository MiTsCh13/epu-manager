import { describe, expect, it } from 'vitest';
import { checkPrescriptionYear, prescriptionPatch } from '@/lib/prescription';

describe('SVS-Vorschreibung: Jahr', () => {
  it('fragt nach, wenn der Betrag von einem früheren Jahr ist', () => {
    expect(checkPrescriptionYear(2026, 2026)).toBeNull();
    expect(checkPrescriptionYear(2026, 2027)).toBe('outdated');
    expect(checkPrescriptionYear(2027, 2027)).toBeNull();
    expect(checkPrescriptionYear(2027, 2028)).toBe('outdated');
  });

  it('fehlendes Jahr: 2026 kein Hinweis, ab 2027 nachfragen', () => {
    expect(checkPrescriptionYear(null, 2026)).toBeNull();
    expect(checkPrescriptionYear(null, 2027)).toBe('unknown');
    expect(checkPrescriptionYear(undefined, 2027)).toBe('unknown');
  });

  it('speichert Betrag und Jahr gemeinsam, beim Löschen beides leer', () => {
    expect(prescriptionPatch(482.43, 2027)).toEqual({ svs_quarterly_prescription: 482.43, svs_quarterly_prescription_year: 2027 });
    expect(prescriptionPatch(null, 2027)).toEqual({ svs_quarterly_prescription: null, svs_quarterly_prescription_year: null });
  });
});
