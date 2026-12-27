import { useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { useProfilePatch } from '@/hooks/useProfilePatch';
import { formatEuro } from '@/lib/money';
import { checkPrescriptionYear, prescriptionPatch } from '@/lib/prescription';
import type { SvsTrackerModel } from '@/lib/svsTracker';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Term } from '@/components/ui/Tooltip';
import { AmountForm } from './parts';

/** Nach dem Jahreswechsel: Gilt die eingetragene SVS-Vorschreibung noch? Verschwindet, sobald sie bestätigt oder geändert ist. */
export function PrescriptionReminder({ model }: { model: SvsTrackerModel }) {
  const { profile } = useAuth();
  const patch = useProfilePatch();
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const { svs, year } = model;

  const savedYear = profile?.svs_quarterly_prescription_year ?? null;
  const check = checkPrescriptionYear(savedYear, year);
  // Ohne Vorschreibung oder mit Ausnahme rechnet Klaro nicht mit dem Betrag (`prescriptionKnown` ist dann false)
  if (!check || !svs.prescriptionKnown) return null;

  const save = (value: number | null) => patch(prescriptionPatch(value, year), 'Vorschreibung gespeichert – Berechnung aktualisiert');

  async function confirm() {
    setSaving(true);
    await save(svs.quarterlyAmount);
    setSaving(false);
  }

  return (
    <div data-testid="prescription-reminder">
      <Alert type="warning" interactive title={`Stimmt deine SVS-Vorschreibung für ${year} noch?`}>
        <p>
          {check === 'outdated' ? (
            <>
              Klaro rechnet mit <strong>{formatEuro(svs.quarterlyAmount)}</strong> pro Quartal. Diese <Term k="vorschreibung" /> ist noch von{' '}
              {savedYear}.
            </>
          ) : (
            <>
              Klaro rechnet mit <strong>{formatEuro(svs.quarterlyAmount)}</strong> pro Quartal, weiß aber nicht, ob diese{' '}
              <Term k="vorschreibung" /> schon für {year} gilt.
            </>
          )}{' '}
          Der Betrag kann sich jedes Jahr ändern. Vergleiche ihn mit deinem ersten SVS-Brief für {year}. Noch kein Brief da? Dann warte
          einfach, Klaro rechnet so lange mit diesem Betrag.
        </p>
        <div className="mt-3">
          {editing ? (
            <AmountForm
              label={`Quartals-Vorschreibung für ${year} (€)`}
              hint={`Steht auf deinem SVS-Brief für ${year}.`}
              initial={svs.quarterlyAmount}
              onCancel={() => setEditing(false)}
              onSave={save}
            />
          ) : (
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" onClick={() => setEditing(true)} disabled={saving}>
                Neuen Betrag eintragen
              </Button>
              <Button variant="ghost" onClick={() => void confirm()} loading={saving}>
                Betrag gilt auch {year}
              </Button>
            </div>
          )}
        </div>
      </Alert>
    </div>
  );
}
