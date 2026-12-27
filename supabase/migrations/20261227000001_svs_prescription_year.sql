-- Jahr, für das die eingetragene SVS-Quartalsvorschreibung gilt.
-- Damit kann Klaro nach dem Jahreswechsel darauf hinweisen, dass der Betrag noch vom Vorjahr ist.
-- NULL = Jahr unbekannt (Betrag vor diesem Feld eingetragen) oder keine Vorschreibung. Bestehende Zeilen bleiben unverändert.
ALTER TABLE public.profiles
  ADD COLUMN svs_quarterly_prescription_year INTEGER
  CHECK (svs_quarterly_prescription_year IS NULL OR svs_quarterly_prescription_year BETWEEN 2000 AND 2100);

COMMENT ON COLUMN public.profiles.svs_quarterly_prescription_year IS
  'Kalenderjahr, für das svs_quarterly_prescription gilt. NULL = Jahr unbekannt.';
